"""Prüft die Integration in einem echten Home-Assistant-Kern."""

import base64
from datetime import timedelta
import os

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed, async_mock_service

from homeassistant.components import frontend
from homeassistant.config_entries import ConfigEntryDisabler, ConfigEntryState
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util

from custom_components.ebike_laden.const import DOMAIN, PANEL_URL


@pytest.fixture
async def ha(hass, hass_ws_client, freezer):
    assert await async_setup_component(hass, "frontend", {})
    calls = {"notify": async_mock_service(hass, "notify", "mobile_app_iphone"), "switch": []}

    async def switch(call):
        calls["switch"].append(call.service)
        hass.states.async_set("switch.garage", "on" if call.service == "turn_on" else "off")

    hass.services.async_register("switch", "turn_on", switch)
    hass.services.async_register("switch", "turn_off", switch)
    plug(hass, "off", 0, 12.0)
    entry = MockConfigEntry(domain=DOMAIN, title="E-Bike Laden", unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)

    async def ws(name, /, **data):
        await client.send_json_auto_id({"type": f"{DOMAIN}/{name}", **data})
        while True:
            msg = await client.receive_json()
            if msg["type"] == "result":
                return msg

    async def later(minutes):
        freezer.tick(timedelta(minutes=minutes))
        async_fire_time_changed(hass, dt_util.utcnow())
        await hass.async_block_till_done()

    return hass, entry, ws, calls, later


def plug(hass, state, watts, kwh):
    hass.states.async_set("switch.garage", state, {"friendly_name": "Garage"})
    hass.states.async_set("sensor.garage_leistung", watts, {"unit_of_measurement": "W", "device_class": "power"})
    hass.states.async_set("sensor.garage_energie", kwh, {"unit_of_measurement": "kWh", "device_class": "energy"})


async def setup_devices(hass, ws):
    assert (await ws("save_battery", name="Haupt", wh=800, eff=0.88, bike_type="mtb", color="#d1242b"))["success"]
    assert (await ws("save_socket", name="Garage", switch="switch.garage", power="sensor.garage_leistung", energy="sensor.garage_energie"))["success"]
    assert (await ws("settings", notify="mobile_app_iphone", price=0.4, advanced=True))["success"]
    st = hass.data[DOMAIN]["manager"].core.state
    return st, st["batteries"][0]["id"], st["sockets"][0]["id"]


async def test_whole_charge(ha, hass_storage):
    hass, entry, ws, calls, later = ha
    assert PANEL_URL in hass.data[frontend.DATA_PANELS]
    st, battery, socket = await setup_devices(hass, ws)
    assert (await ws("start", battery=battery, socket=socket, soc=30, target=80))["success"]
    assert calls["switch"] == ["turn_on"] and len(st["sessions"]) == 1
    plug(hass, "on", 160, 12.0)
    for kwh in (12.15, 12.30, 12.44):
        await later(55)
        plug(hass, "on", 160, kwh)
        await hass.async_block_till_done()
    assert st["sessions"][0]["wh"] == pytest.approx(440, abs=10)
    plug(hass, "on", 160, 12.46)
    await later(1)
    assert not st["sessions"] and st["history"][0]["reason"] == "ziel"
    assert hass.states.get("switch.garage").state == "off"
    assert len(calls["notify"]) == 1 and "Haupt ist bei 80 %" in calls["notify"][0].data["message"]
    await later(1)
    assert hass_storage[DOMAIN]["data"]["history"][0]["reason"] == "ziel"
    assert len(st["history"][0]["pts"]) >= 2


async def test_errors_and_lists(ha):
    hass, entry, ws, calls, later = ha
    st, battery, socket = await setup_devices(hass, ws)
    bad = await ws("start", battery=battery, socket=socket, soc=85, target=80)
    assert not bad["success"] and "höheres Ladeziel" in bad["error"]["message"] and calls["switch"] == []
    assert not (await ws("save_battery", name="X", wh=None, eff=0.9))["success"]
    hass.states.async_set("switch.garage", "unavailable")
    assert "antwortet nicht" in (await ws("start", battery=battery, socket=socket, soc=30, target=80))["error"]["message"]
    kinds = {e["id"]: e["kind"] for e in (await ws("entities"))["result"]}
    assert kinds == {"switch.garage": "switch", "sensor.garage_leistung": "power", "sensor.garage_energie": "energy"}


async def test_failed_switch_creates_no_session(ha):
    hass, entry, ws, calls, later = ha
    st, battery, socket = await setup_devices(hass, ws)

    async def broken(call):
        raise RuntimeError("weg")

    hass.services.async_register("switch", "turn_on", broken)
    res = await ws("start", battery=battery, socket=socket, soc=30, target=80)
    assert "nicht einschalten" in res["error"]["message"] and not st["sessions"]


async def test_reload_keeps_disable_stops(ha):
    hass, entry, ws, calls, later = ha
    st, battery, socket = await setup_devices(hass, ws)
    await ws("start", battery=battery, socket=socket, soc=30, target=80)
    assert await hass.config_entries.async_reload(entry.entry_id)
    assert len(hass.data[DOMAIN]["manager"].core.state["sessions"]) == 1
    assert hass.states.get("switch.garage").state == "on"
    await hass.config_entries.async_set_disabled_by(entry.entry_id, ConfigEntryDisabler.USER)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.NOT_LOADED and hass.states.get("switch.garage").state == "off"
    assert PANEL_URL not in hass.data[frontend.DATA_PANELS]
    assert (await ws("settings", price=1))["error"]["code"] == "not_ready"


async def test_remove_switches_off(ha):
    hass, entry, ws, calls, later = ha
    st, battery, socket = await setup_devices(hass, ws)
    await ws("start", battery=battery, socket=socket, soc=30, target=80)
    await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get("switch.garage").state == "off"


async def test_config_flow(hass):
    flow = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert flow["type"] == "form"


async def test_subscription_sends_history_once(ha, hass_ws_client):
    hass, entry, ws, calls, later = ha
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/subscribe"})
    assert (await client.receive_json())["success"]
    assert "history" in (await client.receive_json())["event"]
    await setup_devices(hass, ws)
    event = (await client.receive_json())["event"]
    assert "history" not in event and event["batteries"][0]["name"] == "Haupt" and len(event["batteries"][0]["curve"]) == 20


PNG = "data:image/png;base64," + base64.b64encode(
    bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                  "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")
).decode()
SPOT = {"w": 800, "h": 500, "pts": [[0.4, 0.3], [0.6, 0.3], [0.6, 0.7], [0.4, 0.7]], "size": 1, "alpha": 0.6}


async def test_own_image(ha):
    hass, entry, ws, calls, later = ha
    st, battery, socket = await setup_devices(hass, ws)
    folder = hass.config.path(".storage", "ebike_laden_bilder")
    res = await ws("save_image", item=battery, data=PNG, **SPOT)
    assert res["success"] and res["result"]["v"] == 1
    assert os.path.exists(f"{folder}/{battery}.png")
    got = (await ws("image", item=battery))["result"]
    assert got == {"v": 1, "data": PNG}
    # Gespeichertes Bild bearbeiten: die Oberfläche von 1.1.0 schickte dabei auch v und ext mit
    res = await ws("save_image", item=battery, **{**SPOT, "size": 0.8}, v=1, ext="png")
    assert res["success"] and st["batteries"][0]["img"]["size"] == 0.8 and st["batteries"][0]["img"]["ext"] == "png"
    # Nur die Lage ändern, ohne neues Bild
    res = await ws("save_image", item=battery, **{**SPOT, "alpha": 0.3}, show=False)
    assert res["result"]["v"] == 1 and st["batteries"][0]["img"]["alpha"] == 0.3
    bad = await ws("save_image", item=battery, data="data:image/png;base64,aGFsbG8=", **SPOT)
    assert not bad["success"] and "PNG" in bad["error"]["message"]
    fake = await ws("save_image", item=battery, data="data:image/png;base64,!!", **SPOT)
    assert not fake["success"]
    # Akku-Position wird mit dem Akku gespeichert
    assert (await ws("save_battery", item=battery, name="Haupt", wh=800, eff=0.88, bike_type="mtb", color="#d1242b", spot="sitzrohr"))["success"]
    assert st["batteries"][0]["spot"] == "sitzrohr" and st["batteries"][0]["img"]["v"] == 1
    assert (await ws("delete_battery", item=battery))["success"]
    await hass.async_block_till_done()
    assert not os.path.exists(f"{folder}/{battery}.png")


async def test_new_settings_and_remove_deletes_images(ha):
    hass, entry, ws, calls, later = ha
    st, battery, socket = await setup_devices(hass, ws)
    assert (await ws("settings", curve=False, images=True))["success"]
    assert st["settings"]["curve"] is False and st["settings"]["advanced"] is True
    new = (await ws("save_battery", name="Zwei", wh=500, eff=0.88))["result"]
    assert isinstance(new, str) and (await ws("save_image", item=new, data=PNG, **SPOT))["success"]
    folder = hass.config.path(".storage", "ebike_laden_bilder")
    await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert not os.path.exists(folder)
