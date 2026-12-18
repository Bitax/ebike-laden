"""Verbindet die Ladelogik mit Home Assistant."""

from __future__ import annotations

import asyncio
import base64
import binascii
from datetime import timedelta
import logging
import math
from pathlib import Path
from typing import Any

from homeassistant.components import persistent_notification
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import DOMAIN, SIGNAL_UPDATE, STORAGE_KEY, STORAGE_VERSION, TICK_SECONDS
from .core import ChargeCore, ChargeError, Reading

_LOGGER = logging.getLogger(__name__)

IMAGE_FOLDER = "ebike_laden_bilder"
MAX_IMAGE_BYTES = 3_000_000
# Erkennungsmerkmal am Dateianfang, damit nur echte Bilder gespeichert werden
IMAGE_TYPES = {"png": (b"\x89PNG\r\n\x1a\n", "image/png"), "webp": (b"RIFF", "image/webp"), "jpg": (b"\xff\xd8\xff", "image/jpeg")}

POWER_UNITS = {"mW": 0.001, "W": 1.0, "kW": 1000.0}
ENERGY_UNITS = {"Wh": 1.0, "kWh": 1000.0, "MWh": 1_000_000.0}


def now_ms() -> float:
    return dt_util.utcnow().timestamp() * 1000


def image_folder(hass: HomeAssistant) -> Path:
    """Liegt neben den übrigen Daten und kommt so auch mit in jede Sicherung von Home Assistant."""
    return Path(hass.config.path(".storage", IMAGE_FOLDER))


def decode_image(data: str) -> tuple[bytes, str]:
    """Bild aus der Oberfläche (data:image/…;base64,…) prüfen. Gibt Inhalt und Dateiendung zurück."""
    head, _, body = data.partition(",")
    try:
        raw = base64.b64decode(body, validate=True)
    except (binascii.Error, ValueError):
        raise ChargeError("Das Bild ließ sich nicht lesen. Versuch ein anderes.") from None
    if len(raw) > MAX_IMAGE_BYTES:
        raise ChargeError("Das Bild ist zu groß. Nimm bitte ein kleineres.")
    for ext, (magic, mime) in IMAGE_TYPES.items():
        if head == f"data:{mime};base64" and raw.startswith(magic) and (ext != "webp" or raw[8:12] == b"WEBP"):
            return raw, ext
    raise ChargeError("Nur PNG-, JPG- oder WebP-Bilder gehen.")


class ChargeManager:
    """Liest die Steckdosen, schaltet sie und speichert den Stand."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self.core: ChargeCore
        self._unsub_timer = None
        self._unsub_states = None
        self._last_push = 0.0
        self._last_save = 0.0
        self._lock = asyncio.Lock()

    async def async_start(self) -> None:
        self.core = ChargeCore(await self._store.async_load(), self._read, self._switch_off, self._notify)
        self.core.resume(now_ms())
        self._unsub_timer = async_track_time_interval(self.hass, self._on_timer, timedelta(seconds=TICK_SECONDS))
        self._watch()

    async def async_stop(self, switch_off: bool = False) -> None:
        if switch_off:
            for s in list(self.core.state["sessions"]):
                self.core.stop(s["id"], now_ms())
        if self._unsub_timer:
            self._unsub_timer()
        if self._unsub_states:
            self._unsub_states()
        await self._store.async_save(self.core.state)

    # ── Messen und schalten ──

    def _number(self, entity_id: str | None, units: dict[str, float], default: str) -> float | None:
        state = self.hass.states.get(entity_id) if entity_id else None
        if state is None:
            return None
        try:
            value = float(state.state)
        except ValueError:
            return None
        if not math.isfinite(value):
            return None
        return value * units.get(state.attributes.get("unit_of_measurement", default), 1.0)

    def _read(self, socket: dict) -> Reading:
        state = self.hass.states.get(socket["switch"])
        return Reading(
            online=state is not None and state.state in ("on", "off"),
            on=state is not None and state.state == "on",
            watts=self._number(socket["power"], POWER_UNITS, "W"),
            energy=self._number(socket["energy"], ENERGY_UNITS, "kWh"),
        )

    def _switch_off(self, socket: dict) -> None:
        self.hass.async_create_task(self._async_switch(socket, False), f"{DOMAIN} aus")

    async def _async_switch(self, socket: dict, on: bool) -> bool:
        try:
            async with asyncio.timeout(20):
                await self.hass.services.async_call(
                    "switch", "turn_on" if on else "turn_off", {"entity_id": socket["switch"]}, blocking=True
                )
        except Exception as err:  # noqa: BLE001 - jede Steckdose meldet Fehler anders
            _LOGGER.warning("%s ließ sich nicht schalten: %s", socket["switch"], err)
            return False
        return True

    def _notify(self, message: str) -> None:
        target = self.core.state["settings"]["notify"]
        if target and self.hass.services.has_service("notify", target):
            self.hass.async_create_task(self._async_notify(target, message), f"{DOMAIN} Nachricht")
        else:
            persistent_notification.async_create(self.hass, message, "E-Bike Laden", DOMAIN)

    async def _async_notify(self, target: str, message: str) -> None:
        try:
            await self.hass.services.async_call("notify", target, {"title": "E-Bike Laden", "message": message}, blocking=True)
        except Exception as err:  # noqa: BLE001
            _LOGGER.warning("Nachricht an %s fehlgeschlagen: %s", target, err)
            persistent_notification.async_create(self.hass, message, "E-Bike Laden", DOMAIN)

    # ── Takt ──

    @callback
    def _watch(self) -> None:
        if self._unsub_states:
            self._unsub_states()
            self._unsub_states = None
        ids = {e for k in self.core.state["sockets"] for e in (k["switch"], k["power"], k["energy"]) if e}
        if ids:
            self._unsub_states = async_track_state_change_event(self.hass, list(ids), self._on_state)

    @callback
    def _on_timer(self, _now) -> None:
        active = bool(self.core.state["sessions"])
        self._tick(push=active)

    @callback
    def _on_state(self, _event: Event) -> None:
        self._tick(push=now_ms() - self._last_push >= 2000)

    @callback
    def _tick(self, push: bool) -> None:
        if self.core.tick(now_ms()):
            self._save(0)
            push = True
        elif self.core.state["sessions"]:
            self._save(30)
        if push:
            self.push()

    @callback
    def _save(self, delay: float) -> None:
        # Beim Laden reicht alle 30 Sekunden, der kWh-Zähler gleicht den Rest nach einem Neustart aus
        if delay and now_ms() - self._last_save < delay * 1000:
            return
        self._last_save = now_ms()
        self._store.async_delay_save(lambda: self.core.state, 0)

    @callback
    def push(self) -> None:
        self._last_push = now_ms()
        async_dispatcher_send(self.hass, SIGNAL_UPDATE)

    # ── Befehle aus der Oberfläche ──

    async def async_start_charge(self, battery: str, socket: str, soc: float, target: float) -> None:
        async with self._lock:
            self.core.check_start(battery, socket, soc, target)
            k = self.core.socket(socket)
            if not await self._async_switch(k, True):
                # Nicht sicher, ob der Befehl doch noch ankommt: vorsichtshalber ausschalten
                self._switch_off(k)
                raise ChargeError(f"„{k['name']}“ ließ sich nicht einschalten.")
            try:
                self.core.start(battery, socket, soc, target, now_ms())
            except ChargeError:
                self._switch_off(k)
                raise
        self.changed()

    @callback
    def changed(self, sockets: bool = False) -> None:
        if sockets:
            self._watch()
        self._save(0)
        self.push()

    # ── Eigenes Fahrradbild ──

    def _image_path(self, item: str, ext: str) -> Path:
        return image_folder(self.hass) / f"{item}.{ext}"

    async def async_save_image(self, item: str, data: str | None, meta: dict) -> dict:
        self.core.battery(item)
        raw, ext = decode_image(data) if data else (None, None)
        old = (self.core.battery(item).get("img") or {}).get("ext")
        img = self.core.set_image(item, meta["w"], meta["h"], meta["pts"], meta["size"], meta["alpha"], meta["show"], ext)
        if raw is not None:
            path = self._image_path(item, ext)

            def write() -> None:
                path.parent.mkdir(parents=True, exist_ok=True)
                tmp = path.with_suffix(".tmp")
                tmp.write_bytes(raw)
                tmp.replace(path)
                if old and old != ext:
                    self._image_path(item, old).unlink(missing_ok=True)

            await self.hass.async_add_executor_job(write)
        return img

    async def async_image(self, item: str) -> dict[str, Any]:
        img = self.core.battery(item).get("img")
        if not img:
            raise ChargeError("Für diesen Akku ist kein Bild gespeichert.")
        path = self._image_path(item, img["ext"])
        try:
            raw = await self.hass.async_add_executor_job(path.read_bytes)
        except OSError:
            raise ChargeError("Das Bild fehlt. Füg es bitte neu ein.") from None
        return {"v": img["v"], "data": f"data:{IMAGE_TYPES[img['ext']][1]};base64,{base64.b64encode(raw).decode()}"}

    async def async_delete_image(self, item: str) -> None:
        old = self.core.drop_image(item)
        if old:
            await self.hass.async_add_executor_job(self._image_path(item, old["ext"]).unlink, True)

    async def async_delete_battery(self, item: str) -> None:
        img = self.core.battery(item).get("img")
        self.core.delete_battery(item)
        if img:
            await self.hass.async_add_executor_job(self._image_path(item, img["ext"]).unlink, True)

    # ── Daten für die Oberfläche ──

    @callback
    def view(self, with_history: bool) -> dict[str, Any]:
        st = self.core.state
        batteries = []
        for b in st["batteries"]:
            curve, learned = self.core.curve(b["id"])
            batteries.append({**b, "curve": [round(w, 1) for w in curve], "learned": learned})
        out = {
            "now": now_ms(),
            "settings": st["settings"],
            "batteries": batteries,
            "sockets": [{**k, "online": self._read(k).online} for k in st["sockets"]],
            "sessions": st["sessions"],
            "notifiers": self._notifiers(),
        }
        if with_history:
            # Messpunkte nur für die jeweils letzte Ladung mitschicken, der Rest kommt auf Anfrage
            seen: set[str] = set()
            history = []
            for h in st["history"]:
                first = h["battery"] not in seen
                seen.add(h["battery"])
                history.append({**h, "pts": h["pts"] if first else None, "has_pts": len(h["pts"]) > 1})
            out["history"] = history
        return out

    def _notifiers(self) -> list[dict[str, str]]:
        names = {}
        for entry in self.hass.config_entries.async_entries("mobile_app"):
            names[f"mobile_app_{entry.data.get('device_name', '').lower()}"] = entry.title
        found = [s for s in self.hass.services.async_services_for_domain("notify") if s.startswith("mobile_app_")]
        return [{"id": s, "name": names.get(s) or s.removeprefix("mobile_app_").replace("_", " ").title()} for s in sorted(found)]

    @callback
    def entities(self) -> list[dict[str, str]]:
        """Schalter sowie Leistungs- und Energiesensoren. Schalter mit Leistungsmessung zuerst."""
        registry, devices = er.async_get(self.hass), dr.async_get(self.hass)
        found = []
        for state in self.hass.states.async_all(("switch", "sensor")):
            unit = state.attributes.get("unit_of_measurement")
            if state.domain == "switch":
                kind = "switch"
            elif unit in POWER_UNITS:
                kind = "power"
            elif unit in ENERGY_UNITS:
                kind = "energy"
            else:
                continue
            entry = registry.async_get(state.entity_id)
            device = devices.async_get(entry.device_id) if entry and entry.device_id else None
            found.append({
                "id": state.entity_id, "name": state.name, "kind": kind,
                "group": device.id if device else state.entity_id,
                "device": (device.name_by_user or device.name or "") if device else "",
            })
        measuring = {e["group"] for e in found if e["kind"] == "power"}
        return sorted(found, key=lambda e: (e["group"] not in measuring, e["name"].lower()))
