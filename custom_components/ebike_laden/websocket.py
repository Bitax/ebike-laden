"""Websocket-Befehle für App und Karte."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .const import DOMAIN, SIGNAL_UPDATE
from .core import BATTERY_SPOTS, THEMES, ChargeError
from .manager import ChargeManager, now_ms

PERCENT = vol.All(vol.Coerce(float), vol.Range(min=0, max=100))
NUMBER = vol.Any(None, vol.Coerce(float))


def _manager(hass: HomeAssistant) -> ChargeManager | None:
    return hass.data.get(DOMAIN, {}).get("manager")


@callback
def async_register_websocket(hass: HomeAssistant) -> None:
    """Alle Befehle anmelden. Kennungen heißen „item“, weil „id“ zum Websocket gehört."""

    def command(name: str, schema: dict, action: Callable[[ChargeManager, dict], Any], sockets: bool = False, changes: bool = True) -> None:
        async def handler(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
            manager = _manager(hass)
            if manager is None:
                connection.send_error(msg["id"], "not_ready", "E-Bike Laden ist noch nicht bereit.")
                return
            try:
                result = action(manager, msg)
                if result is not None and hasattr(result, "__await__"):
                    result = await result
            except ChargeError as err:
                connection.send_error(msg["id"], "invalid", str(err))
                return
            if changes:
                manager.changed(sockets)
            connection.send_result(msg["id"], result)

        websocket_api.async_register_command(
            hass,
            websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/{name}", **schema})(
                websocket_api.async_response(handler)
            ),
        )

    item = {vol.Required("item"): cv.string}
    maybe_item = {vol.Optional("item"): vol.Any(None, cv.string)}

    command(
        "start",
        {vol.Required("battery"): cv.string, vol.Required("socket"): cv.string, vol.Required("soc"): PERCENT, vol.Required("target"): PERCENT},
        lambda m, d: m.async_start_charge(d["battery"], d["socket"], d["soc"], d["target"]),
        changes=False,
    )
    command("stop", {vol.Required("session"): cv.string}, lambda m, d: m.core.stop(d["session"], now_ms()))
    command(
        "set_target",
        {vol.Required("session"): cv.string, vol.Required("target"): PERCENT},
        lambda m, d: m.core.set_target(d["session"], d["target"]),
    )
    command("calibrate", {**item, vol.Required("soc"): PERCENT}, lambda m, d: m.core.calibrate(d["item"], d["soc"]))
    command("delete_entry", item, lambda m, d: m.core.delete_entry(d["item"]))
    command(
        "save_battery",
        {
            **maybe_item,
            vol.Required("name"): cv.string,
            vol.Optional("bike", default=""): cv.string,
            vol.Optional("bike_type", default="mtb"): cv.string,
            vol.Optional("color", default="#2b7d6b"): cv.string,
            vol.Required("wh"): NUMBER,
            vol.Required("eff"): NUMBER,
            vol.Optional("standard", default=False): cv.boolean,
            vol.Optional("spot", default=None): vol.Any(None, vol.In(BATTERY_SPOTS)),
        },
        lambda m, d: m.core.save_battery(
            d.get("item"), d["name"], d["bike"], d["bike_type"], d["color"], d["wh"] or 0, d["eff"] or 0, d["standard"], d["spot"]
        ),
    )
    command("delete_battery", item, lambda m, d: m.async_delete_battery(d["item"]))
    point = vol.All(vol.ExactSequence([vol.Coerce(float), vol.Coerce(float)]))
    command(
        "save_image",
        {
            **item,
            vol.Optional("data"): vol.Any(None, vol.All(str, vol.Length(max=4_200_000))),
            vol.Required("w"): vol.Coerce(int),
            vol.Required("h"): vol.Coerce(int),
            vol.Required("pts"): vol.All([point], vol.Length(min=4, max=4)),
            vol.Required("size"): vol.Coerce(float),
            vol.Required("alpha"): vol.Coerce(float),
            vol.Optional("show", default=True): cv.boolean,
            # Werte, die der Server selbst vergibt. Schickt die Oberfläche sie mit, werden sie ignoriert
            vol.Optional("v"): object,
            vol.Optional("ext"): object,
        },
        lambda m, d: m.async_save_image(d["item"], d.get("data"), d),
    )
    command("delete_image", item, lambda m, d: m.async_delete_image(d["item"]))
    command("image", item, lambda m, d: m.async_image(d["item"]), changes=False)
    command(
        "save_socket",
        {
            **maybe_item,
            vol.Required("name"): cv.string,
            vol.Optional("switch", default=""): vol.Any("", cv.entity_domain("switch")),
            vol.Optional("power", default=""): vol.Any("", cv.entity_domain("sensor")),
            vol.Optional("energy"): vol.Any(None, "", cv.entity_domain("sensor")),
        },
        lambda m, d: m.core.save_socket(d.get("item"), d["name"], d["switch"], d["power"], d.get("energy")),
        sockets=True,
    )
    command("delete_socket", item, lambda m, d: m.core.delete_socket(d["item"]), sockets=True)
    command(
        "settings",
        {
            vol.Optional("price"): vol.All(vol.Coerce(float), vol.Range(min=0, max=5)),
            vol.Optional("max_hours"): vol.All(vol.Coerce(float), vol.Range(min=1, max=24)),
            vol.Optional("default_target"): vol.All(vol.Coerce(int), vol.Range(min=10, max=100)),
            vol.Optional("notify"): cv.string,
            vol.Optional("theme"): vol.In(THEMES),
            vol.Optional("advanced"): cv.boolean,
            vol.Optional("curve"): cv.boolean,
            vol.Optional("images"): cv.boolean,
        },
        lambda m, d: m.core.update_settings(d),
    )
    command("entities", {}, lambda m, d: m.entities(), changes=False)
    command("points", item, lambda m, d: m.core.entry(d["item"])["pts"], changes=False)
    websocket_api.async_register_command(hass, ws_subscribe)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe"})
@callback
def ws_subscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    if _manager(hass) is None:
        connection.send_error(msg["id"], "not_ready", "E-Bike Laden ist noch nicht bereit.")
        return
    sent: list[Any] = [None]

    @callback
    def send() -> None:
        manager = _manager(hass)
        if manager is None:
            return
        # Den Verlauf nur mitschicken, wenn er sich geändert hat
        version = (id(manager), manager.core.history_rev)
        connection.send_message(websocket_api.event_message(msg["id"], manager.view(sent[0] != version)))
        sent[0] = version

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_UPDATE, send)
    connection.send_result(msg["id"])
    send()
