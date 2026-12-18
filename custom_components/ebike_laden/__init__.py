"""E-Bike Laden: Akku über eine messende Steckdose bis zum Ladeziel laden."""

from __future__ import annotations

from pathlib import Path
import shutil

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import DOMAIN, PANEL_COMPONENT, PANEL_URL, STATIC_URL, STORAGE_KEY, STORAGE_VERSION, VERSION
from .manager import ChargeManager, image_folder
from .websocket import async_register_websocket

MODULE_URL = f"{STATIC_URL}/ebike-laden.js?v={VERSION}"


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    data = hass.data.setdefault(DOMAIN, {})
    manager = ChargeManager(hass)
    await manager.async_start()
    data["manager"] = manager

    if not data.get("registered"):
        folder = Path(__file__).parent / "frontend"
        await hass.http.async_register_static_paths([StaticPathConfig(STATIC_URL, str(folder), False)])
        async_register_websocket(hass)
        data["registered"] = True
    # Lädt die Karte auf jeder Seite, damit sie in der Kartenauswahl steht
    frontend.add_extra_js_url(hass, MODULE_URL)
    await panel_custom.async_register_panel(
        hass,
        webcomponent_name=PANEL_COMPONENT,
        frontend_url_path=PANEL_URL,
        module_url=MODULE_URL,
        sidebar_title="E-Bike Laden",
        sidebar_icon="mdi:bicycle-electric",
        require_admin=False,
    )
    manager.push()
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    manager: ChargeManager = hass.data[DOMAIN].pop("manager")
    # Beim Deaktivieren würde niemand mehr abschalten, deshalb laufende Ladungen beenden
    await manager.async_stop(switch_off=entry.disabled_by is not None)
    frontend.async_remove_panel(hass, PANEL_URL)
    frontend.remove_extra_js_url(hass, MODULE_URL)
    return True


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Beim Löschen laufende Steckdosen ausschalten und die Daten entfernen."""
    store: Store = Store(hass, STORAGE_VERSION, STORAGE_KEY)
    state = await store.async_load() or {}
    sockets = {k["id"]: k["switch"] for k in state.get("sockets", [])}
    active = {s["socket"] for s in state.get("sessions", [])} | set(state.get("pending_off", {}))
    for item in active:
        if item in sockets and hass.services.has_service("switch", "turn_off"):
            await hass.services.async_call("switch", "turn_off", {"entity_id": sockets[item]}, blocking=False)
    await store.async_remove()
    await hass.async_add_executor_job(shutil.rmtree, image_folder(hass), True)
