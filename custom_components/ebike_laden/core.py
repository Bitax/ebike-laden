"""Ladelogik ohne Home-Assistant-Abhängigkeit. Alle Zeiten in Millisekunden, Energie in Wh."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
import math
import re
from typing import Any
import uuid

MINUTE = 60_000
HOUR = 60 * MINUTE

BUCKETS = 20  # Ladekurve in 5-%-Schritten
DEFAULT_WATTS = 165.0
IDLE_WATTS = 10  # darunter gilt: es fließt kein Ladestrom
IDLE_TIME = 5 * MINUTE
OFFLINE_TIME = 10 * MINUTE
SWITCH_GRACE = MINUTE  # so lange darf die Steckdose zum Einschalten brauchen
OFF_WARN_TIME = 3 * MINUTE
MAX_HISTORY = 1000
MAX_WITH_POINTS = 60

BIKE_TYPES = ("mtb", "trekking", "tief", "holland", "kinder", "lasten")
BATTERY_SPOTS = ("unterrohr", "rahmen", "gepaeck", "sitzrohr", "doppel")
THEMES = ("auto", "hell", "dunkel")

DEFAULT_SETTINGS: dict[str, Any] = {
    "price": 0.35,
    "max_hours": 8,
    "notify": "",
    "default_target": 80,
    "default_battery": None,
    "theme": "auto",
    "advanced": False,  # Hauptschalter der Erweiterten Anzeige
    "curve": True,  # Ladekurve, nur bei Erweiterter Anzeige
    "images": True,  # eigene Fahrradbilder, nur bei Erweiterter Anzeige
}


class ChargeError(Exception):
    """Fehler mit einem Text, der direkt in der Oberfläche steht."""


@dataclass
class Reading:
    """Momentaufnahme einer Steckdose."""

    online: bool
    on: bool
    watts: float | None
    energy: float | None  # Zählerstand in Wh


def _new_id() -> str:
    return uuid.uuid4().hex[:12]


def _bucket(soc: float) -> int:
    return min(BUCKETS - 1, max(0, int(soc / 5)))


def _shape(i: int) -> float:
    """Typischer Verlauf: bis 85 % gleichmäßig, danach fallend."""
    mid = i * 5 + 2.5
    return 1.0 if mid < 85 else max(0.2, 1 - (mid - 85) / 15 * 0.8)


def new_state() -> dict[str, Any]:
    return {"settings": dict(DEFAULT_SETTINGS), "batteries": [], "sockets": [], "sessions": [], "history": [], "pending_off": {}}


class ChargeCore:
    """Verwaltet Akkus, Steckdosen und laufende Ladungen."""

    def __init__(
        self,
        state: dict[str, Any] | None,
        read: Callable[[dict], Reading],
        switch_off: Callable[[dict], None],
        notify: Callable[[str], None],
    ) -> None:
        base = new_state()
        if state:
            base.update({k: v for k, v in state.items() if k in base})
            base["settings"] = {**DEFAULT_SETTINGS, **base["settings"]}
        self.state = base
        self._read = read
        self._switch_off = switch_off
        self._notify = notify
        self.history_rev = 0

    # ── Nachschlagen ──

    def battery(self, item: str) -> dict:
        for b in self.state["batteries"]:
            if b["id"] == item:
                return b
        raise ChargeError("Diesen Akku gibt es nicht mehr.")

    def socket(self, item: str) -> dict:
        for s in self.state["sockets"]:
            if s["id"] == item:
                return s
        raise ChargeError("Diese Steckdose gibt es nicht mehr.")

    def entry(self, item: str) -> dict:
        for h in self.state["history"]:
            if h["id"] == item:
                return h
        raise ChargeError("Diese Ladung gibt es nicht mehr.")

    def _busy(self, key: str, item: str) -> bool:
        return any(s[key] == item for s in self.state["sessions"])

    # ── Ladekurve und Restzeit ──

    def curve(self, battery_id: str) -> tuple[list[float], int]:
        """Gelernte Leistung je 5 %. Neuere Ladungen zählen mehr, Lücken füllt der typische Verlauf."""
        total = [0.0] * BUCKETS
        weight = [0.0] * BUCKETS
        factor, used = 1.0, 0
        for h in self.state["history"]:
            points = h.get("pts") or []
            if h["battery"] != battery_id or len(points) < 4:
                continue
            end = h["real_soc"] if h["real_soc"] is not None else h["end_soc"]
            whole = points[-1][1] or 1
            summed, count = [0.0] * BUCKETS, [0] * BUCKETS
            for _, wh, watts in points:
                i = _bucket(h["start_soc"] + (end - h["start_soc"]) * wh / whole)
                summed[i] += watts
                count[i] += 1
            for i in range(BUCKETS):
                if count[i]:
                    total[i] += factor * summed[i] / count[i]
                    weight[i] += factor
            factor *= 0.6
            used += 1
            if used == 5:
                break
        known = [total[i] / weight[i] if weight[i] else None for i in range(BUCKETS)]
        rel = [k / _shape(i) for i, k in enumerate(known) if k]
        base = sum(rel) / len(rel) if rel else DEFAULT_WATTS
        return [k if k else base * _shape(i) for i, k in enumerate(known)], used

    def predict(self, battery: dict, start: float, target: float, ratio: float = 1.0) -> float:
        """Voraussichtliche Ladedauer in Millisekunden."""
        curve, _ = self.curve(battery["id"])
        time, pos = 0.0, float(start)
        while pos < target - 1e-6:
            i = _bucket(pos)
            nxt = min(target, (i + 1) * 5)
            time += (nxt - pos) / 100 * battery["wh"] / battery["eff"] / (curve[i] * ratio) * HOUR
            pos = nxt
        return time

    # ── Laden ──

    def check_start(self, battery: str, socket: str, soc: float, target: float) -> None:
        b, k = self.battery(battery), self.socket(socket)
        if not (0 <= soc <= 100 and 0 < target <= 100):
            raise ChargeError("Akkustand und Ziel müssen zwischen 0 und 100 % liegen.")
        if soc >= target:
            raise ChargeError(f"Der Akku ist schon bei {soc:.0f} %. Wähl ein höheres Ladeziel.")
        if self._busy("battery", battery):
            raise ChargeError(f"{b['name']} lädt schon.")
        if self._busy("socket", socket):
            raise ChargeError(f"An „{k['name']}“ lädt schon ein anderer Akku.")
        if not self._read(k).online:
            raise ChargeError(f"Die Steckdose „{k['name']}“ antwortet nicht.")

    def start(self, battery: str, socket: str, soc: float, target: float, now: float) -> dict:
        self.check_start(battery, socket, soc, target)
        b, k = self.battery(battery), self.socket(socket)
        self.state["pending_off"].pop(socket, None)
        session = {
            "id": _new_id(), "battery": battery, "socket": socket,
            "start": now, "last": now, "seen": now, "low": None, "confirmed": False, "offline": False,
            "start_soc": soc, "soc": float(soc), "target": target,
            "wh": 0.0, "wh_meter": 0.0, "wh_since": 0.0, "synced": False,
            "meter": self._read(k).energy, "watts": 0.0, "avg": 0.0, "ratio": 1.0,
            "pts": [], "pred": self.predict(b, soc, target),
        }
        self.state["sessions"].append(session)
        return session

    def _session(self, item: str) -> dict:
        for s in self.state["sessions"]:
            if s["id"] == item:
                return s
        raise ChargeError("Diese Ladung ist schon beendet.")

    def set_target(self, session: str, target: float) -> None:
        s = self._session(session)
        if not 0 < target <= 100:
            raise ChargeError("Das Ladeziel muss zwischen 1 und 100 % liegen.")
        if target <= s["soc"]:
            raise ChargeError(f"Der Akku ist schon bei {int(s['soc'])} %. Wähl ein höheres Ziel oder stopp das Laden.")
        s["target"], s["pred"] = target, None

    def stop(self, session: str, now: float) -> None:
        s = self._session(session)
        self._measure(s, now)
        self._end(s, "hand", now)

    def resume(self, now: float) -> None:
        """Nach einem Neustart: Geräte dürfen sich erst wieder melden, bevor sie als verschwunden gelten."""
        for s in self.state["sessions"]:
            s["seen"], s["low"] = now, None
        for item in self.state["pending_off"]:
            self.state["pending_off"][item] = {"since": now, "warned": False}

    def _measure(self, s: dict, now: float) -> Reading:
        k, b = self.socket(s["socket"]), self.battery(s["battery"])
        r = self._read(k)
        usable = r.online and (r.watts is not None or not r.on)
        s["offline"] = not usable
        if not usable:
            return r
        watts = r.watts or 0.0
        gap = max(0.0, now - s["last"])
        # Zwischen zwei Zählerschritten wird mit den Watt-Werten weitergerechnet. So stoppt das Laden
        # auch dann rechtzeitig, wenn der kWh-Zähler nur grob oder selten zählt.
        s["wh_since"] += (s["watts"] or watts) * gap / HOUR
        if r.energy is not None:
            if s["meter"] is None:
                s["meter"] = r.energy
                s["wh_meter"], s["wh_since"], s["synced"] = s["wh_meter"] + s["wh_since"], 0.0, False
            elif r.energy != s["meter"]:
                delta = r.energy - s["meter"]
                if delta < 0:  # Zähler wurde zurückgesetzt
                    s["synced"], delta = True, max(r.energy, s["wh_since"])
                # Der erste Schritt enthält Strom von vor dem Start und zählt deshalb nicht voll
                s["wh_meter"] += delta if s["synced"] else min(delta, s["wh_since"])
                s["meter"], s["wh_since"], s["synced"] = r.energy, 0.0, True
        s["wh"] = s["wh_meter"] + s["wh_since"]
        s["watts"], s["last"], s["seen"] = watts, now, now
        estimate = s["start_soc"] + s["wh"] * b["eff"] / b["wh"] * 100
        s["soc"] = min(99.0 if s["target"] >= 100 else 100.0, estimate)
        if watts >= IDLE_WATTS:
            s["avg"] = s["avg"] + (watts - s["avg"]) * (1 - math.exp(-gap / (10 * MINUTE))) if s["avg"] else watts
            if s["soc"] < 85 or not s["pts"]:
                s["ratio"] = min(4.0, max(0.2, s["avg"] / self.curve(b["id"])[0][_bucket(s["soc"])]))
            minute = (now - s["start"]) / MINUTE
            if not s["pts"] or minute - s["pts"][-1][0] >= 2:
                s["pts"].append([round(minute, 1), round(s["wh"], 1), round(watts)])
                if len(s["pts"]) > 400:
                    s["pts"] = s["pts"][::2]
        return r

    def tick(self, now: float) -> bool:
        """Alle Ladungen prüfen. Gibt zurück, ob sich etwas Dauerhaftes geändert hat."""
        changed = self._check_off(now)
        for s in list(self.state["sessions"]):
            r = self._measure(s, now)
            if now - s["start"] >= self.state["settings"]["max_hours"] * HOUR:
                reason = "zeit"
            elif s["offline"]:
                reason = "offline" if now - s["seen"] >= OFFLINE_TIME else None
            elif s["target"] < 100 and s["soc"] >= s["target"]:
                reason = "ziel"
            elif not r.on:
                reason = "aus" if s["confirmed"] or now - s["start"] >= SWITCH_GRACE else None
            else:
                s["confirmed"] = True
                reason = None
                if s["watts"] >= IDLE_WATTS:
                    s["low"] = None
                elif s["low"] is None:
                    s["low"] = now
                elif now - s["low"] >= IDLE_TIME:
                    reason = "voll" if s["soc"] >= 90 else "strom"
            if reason:
                self._end(s, reason, now)
                changed = True
        return changed

    def _check_off(self, now: float) -> bool:
        """Nachfassen, bis die Steckdose wirklich aus ist."""
        changed = False
        for item, info in list(self.state["pending_off"].items()):
            try:
                k = self.socket(item)
            except ChargeError:
                del self.state["pending_off"][item]
                changed = True
                continue
            r = self._read(k)
            if r.online and not r.on:
                del self.state["pending_off"][item]
                changed = True
                continue
            if r.online:
                self._switch_off(k)
                if not info["warned"] and now - info["since"] >= OFF_WARN_TIME:
                    info["warned"] = changed = True
                    self._notify(f"„{k['name']}“ lässt sich nicht ausschalten. Zieh das Ladegerät bitte selbst ab.")
        return changed

    def _end(self, s: dict, reason: str, now: float) -> None:
        k, b = self.socket(s["socket"]), self.battery(s["battery"])
        soc = s["soc"]
        if reason == "voll":
            # Voll ist sicher 100 %, daraus lernt der Wirkungsgrad von selbst
            soc, now = 100.0, s["low"]
            self._learn_efficiency(b, 100 - s["start_soc"], s["wh"])
        r = self._read(k)
        if r.online and r.on:
            self._switch_off(k)
        if not (r.online and not r.on):
            self.state["pending_off"][k["id"]] = {"since": now, "warned": reason == "offline"}
        self.state["sessions"].remove(s)
        b["soc"] = round(soc, 1)
        self.state["history"].insert(0, {
            "id": s["id"], "battery": b["id"], "battery_name": b["name"], "socket": k["id"],
            "start": s["start"], "end": now, "start_soc": s["start_soc"], "end_soc": round(soc, 1), "target": s["target"],
            "wh": round(s["wh"], 1), "cost": round(s["wh"] / 1000 * self.state["settings"]["price"], 4),
            "reason": reason, "real_soc": None, "pts": s["pts"],
            "pred": s["pred"] if reason in ("ziel", "voll") else None,
        })
        del self.state["history"][MAX_HISTORY:]
        for old in self.state["history"][MAX_WITH_POINTS:]:
            old["pts"] = []
        self.history_rev += 1
        about = f"{b['name']} steht bei etwa {soc:.0f} %."
        text = {
            "ziel": f"{b['name']} ist bei {soc:.0f} %. Die Steckdose wird ausgeschaltet.",
            "voll": f"{b['name']} ist voll. Die Steckdose wird ausgeschaltet.",
            "aus": f"Die Steckdose „{k['name']}“ wurde ausgeschaltet. {about}",
            "strom": f"Es fließt kein Strom mehr. {about} Prüf das Ladegerät.",
            "zeit": f"Höchstzeit erreicht, die Steckdose wird ausgeschaltet. {about}",
            "offline": f"„{k['name']}“ antwortet nicht. Zieh das Ladegerät bitte selbst ab. {about}",
        }.get(reason)
        if text:
            self._notify(text)

    @staticmethod
    def _learn_efficiency(b: dict, percent: float, wh: float, strict: bool = False) -> None:
        if wh <= 0:
            return
        eff = percent / 100 * b["wh"] / wh
        if strict and wh >= 100 and not 0.5 <= eff <= 1.2:
            raise ChargeError("Das passt nicht zum gemessenen Strom. Stimmen Kapazität, Startwert und die Zahl?")
        # Nur längere Ladungen sind aussagekräftig genug zum Lernen
        if percent >= 15 and 0.6 <= eff <= 1.05:
            b["eff"] = min(1.0, round((b["eff"] + eff) / 2, 3))

    def calibrate(self, item: str, soc: float) -> None:
        h = self.entry(item)
        b = self.battery(h["battery"])
        if self._busy("battery", b["id"]):
            raise ChargeError("Der Akku lädt gerade. Trag den Stand nach dem Laden ein.")
        if not 0 <= soc <= 100:
            raise ChargeError("Trag eine Zahl zwischen 0 und 100 ein.")
        if soc < h["start_soc"]:
            raise ChargeError(f"Das ist weniger als beim Start ({h['start_soc']:.0f} %). Prüf die Zahl noch mal.")
        if soc < 100:
            self._learn_efficiency(b, soc - h["start_soc"], h["wh"], strict=True)
        h["real_soc"] = b["soc"] = soc
        self.history_rev += 1

    def delete_entry(self, item: str) -> None:
        self.state["history"].remove(self.entry(item))
        self.history_rev += 1

    # ── Verwalten ──

    def save_battery(
        self, item: str | None, name: str, bike: str, bike_type: str, color: str, wh: float, eff: float, standard: bool,
        spot: str | None = None,
    ) -> str:
        name, bike = name.strip()[:40], bike.strip()[:40]
        if not name:
            raise ChargeError("Gib dem Akku einen Namen.")
        if not 100 <= wh <= 3000:
            raise ChargeError("Trag die Kapazität in Wh ein, zwischen 100 und 3000.")
        if not 0.6 <= eff <= 1:
            raise ChargeError("Der Wirkungsgrad muss zwischen 60 und 100 % liegen.")
        if bike_type not in BIKE_TYPES or not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
            raise ChargeError("Dieses Bild oder diese Farbe kenne ich nicht.")
        if spot is not None and spot not in BATTERY_SPOTS:
            raise ChargeError("Diese Akku-Position kenne ich nicht.")
        values = {"name": name, "bike": bike, "type": bike_type, "color": color.lower(), "wh": wh, "spot": spot}
        if item:
            b = self.battery(item)
            new_eff = round(b["eff"] * 100) != round(eff * 100)
            if (b["wh"] != wh or new_eff) and self._busy("battery", item):
                raise ChargeError("Der Akku lädt gerade. Stopp das Laden, bevor du Kapazität oder Wirkungsgrad änderst.")
            b.update(values)
            if new_eff:  # sonst bliebe der genauer gelernte Wert nicht erhalten
                b["eff"] = eff
        else:
            item = _new_id()
            self.state["batteries"].append({"id": item, **values, "eff": eff, "soc": 50.0, "img": None})
        if standard or self.state["settings"]["default_battery"] is None:
            self.state["settings"]["default_battery"] = item
        return item

    # ── Eigenes Fahrradbild ──

    def set_image(
        self, item: str, width: int, height: int, points: list, size: float, alpha: float, show: bool, ext: str | None
    ) -> dict:
        """Lage des Akkus im Bild merken. ext ist gesetzt, wenn eine neue Bilddatei dazukommt."""
        b = self.battery(item)
        old = b.get("img")
        if ext is None and not old:
            raise ChargeError("Wähl zuerst ein Bild aus.")
        if not (16 <= width <= 4000 and 16 <= height <= 4000):
            raise ChargeError("Das Bild hat eine ungewöhnliche Größe. Versuch ein anderes.")
        if len(points) != 4 or any(len(p) != 2 or not all(0 <= c <= 1 for c in p) for p in points):
            raise ChargeError("Markier den Akku mit vier Punkten auf dem Bild.")
        if not (0.4 <= size <= 1 and 0.1 <= alpha <= 1):
            raise ChargeError("Größe oder Deckkraft liegt außerhalb des Bereichs.")
        b["img"] = {
            "v": (old or {}).get("v", 0) + (1 if ext else 0), "ext": ext or old["ext"], "w": int(width), "h": int(height),
            "pts": [[round(float(x), 4), round(float(y), 4)] for x, y in points],
            "size": round(size, 3), "alpha": round(alpha, 3), "show": bool(show),
        }
        return b["img"]

    def drop_image(self, item: str) -> dict | None:
        b = self.battery(item)
        old, b["img"] = b.get("img"), None
        return old

    def delete_battery(self, item: str) -> None:
        b = self.battery(item)
        if self._busy("battery", item):
            raise ChargeError("Der Akku lädt gerade. Stopp zuerst das Laden.")
        self.state["batteries"].remove(b)
        if self.state["settings"]["default_battery"] == item:
            rest = self.state["batteries"]
            self.state["settings"]["default_battery"] = rest[0]["id"] if rest else None

    def save_socket(self, item: str | None, name: str, switch: str, power: str, energy: str | None) -> None:
        name = name.strip()[:40]
        if not name:
            raise ChargeError("Gib der Steckdose einen Namen.")
        if not switch:
            raise ChargeError("Wähl den Schalter der Steckdose aus.")
        if not power:
            raise ChargeError("Wähl den Sensor für die Leistung aus.")
        if any(k["switch"] == switch and k["id"] != item for k in self.state["sockets"]):
            raise ChargeError("Diese Steckdose ist schon angelegt.")
        values = {"name": name, "switch": switch, "power": power, "energy": energy or None}
        if item:
            k = self.socket(item)
            if self._busy("socket", item):
                raise ChargeError("Hier lädt gerade ein Akku. Stopp zuerst das Laden.")
            k.update(values)
        else:
            self.state["sockets"].append({"id": _new_id(), **values})

    def delete_socket(self, item: str) -> None:
        k = self.socket(item)
        if self._busy("socket", item):
            raise ChargeError("Hier lädt gerade ein Akku. Stopp zuerst das Laden.")
        self.state["sockets"].remove(k)

    def update_settings(self, values: dict[str, Any]) -> None:
        self.state["settings"].update({k: v for k, v in values.items() if k in DEFAULT_SETTINGS and k != "default_battery"})
