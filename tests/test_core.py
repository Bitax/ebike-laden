"""Prüft die Ladelogik mit einem simulierten Ladegerät."""

import pytest

from custom_components.ebike_laden.core import HOUR, MINUTE, ChargeCore, ChargeError, Reading

REAL_EFF = 0.85


class Plug:
    def __init__(self, step=1.0, energy=True, watts=True):
        self.on = self.online = False
        self.online = True
        self.cable = True
        self.step, self.energy, self.watts = step, energy, watts
        self.total = 12345.6
        self.soc, self.cap = 0.0, 800
        self.stuck = False

    @property
    def power(self):
        if not (self.on and self.cable):
            return 0.0
        if self.soc >= 100:
            return 2.0
        return 172 * max(0.12, (100 - self.soc) / 12) if self.soc > 88 else 150 + 22 * self.soc / 88

    def run(self, ms):
        wh = self.power * ms / HOUR
        self.total += wh
        if self.power > 5:
            self.soc = min(100, self.soc + wh * REAL_EFF / self.cap * 100)


class World:
    def __init__(self, state=None, plug=None):
        self.now = 1_800_000_000_000.0
        self.plugs = {"switch.a": plug or Plug(), "switch.b": Plug(energy=False)}
        self.messages = []
        self.core = ChargeCore(state, self.read, self.off, self.messages.append)
        if not state:
            self.core.save_battery(None, "Haupt", "Cube", "mtb", "#2b7d6b", 800, 0.88, True)
            self.core.save_battery(None, "Zweit", "", "tief", "#d1242b", 625, 0.88, False)
            self.core.save_socket(None, "Garage", "switch.a", "sensor.a", "sensor.ae")
            self.core.save_socket(None, "Keller", "switch.b", "sensor.b", None)

    def read(self, k):
        p = self.plugs[k["switch"]]
        if not p.online:
            return Reading(False, False, None, None)
        return Reading(True, p.on, p.power if p.watts else None, p.total // p.step * p.step if p.energy else None)

    def off(self, k):
        p = self.plugs[k["switch"]]
        if not p.stuck:
            p.on = False

    def start(self, b=0, k=0, soc=30, target=80):
        st = self.core.state
        s = self.core.start(st["batteries"][b]["id"], st["sockets"][k]["id"], soc, target, self.now)
        p = self.plugs[st["sockets"][k]["switch"]]
        p.on, p.soc, p.cap = True, soc, st["batteries"][b]["wh"]
        return s

    def run(self, ms, engine=True):
        for _ in range(int(ms // 10_000)):
            self.now += 10_000
            for p in self.plugs.values():
                p.run(10_000)
            if engine:
                self.core.tick(self.now)

    @property
    def last(self):
        return self.core.state["history"][0]


@pytest.mark.parametrize("step", [1, 10, 100, 1000])
def test_stops_at_target_even_with_coarse_meter(step):
    w = World(plug=Plug(step=step))
    w.start()
    w.run(6 * HOUR)
    assert w.last["reason"] == "ziel"
    assert not w.plugs["switch.a"].on
    assert w.last["wh"] == pytest.approx(454.5, abs=max(3, step * 0.02))
    assert len(w.messages) == 1 and not w.core.state["sessions"] and not w.core.state["pending_off"]


def test_watts_only_socket():
    w = World()
    w.start(k=1)
    w.run(6 * HOUR)
    assert w.last["reason"] == "ziel" and w.last["wh"] == pytest.approx(454.5, abs=2)


def test_two_batteries_at_once():
    w = World()
    w.start()
    w.run(20 * MINUTE)
    w.start(b=1, k=1, soc=45)
    w.run(6 * HOUR)
    assert [h["reason"] for h in w.core.state["history"]] == ["ziel", "ziel"]


def test_full_charge_learns():
    w = World()
    w.core.state["settings"]["max_hours"] = 24
    errors = []
    for _ in range(4):
        s = w.start(soc=20, target=100)
        predicted = s["pred"]
        w.run(10 * HOUR)
        assert w.last["reason"] == "voll" and w.last["end_soc"] == 100
        assert w.plugs["switch.a"].soc == pytest.approx(100, abs=0.2)
        errors.append(abs(w.last["end"] - w.last["start"] - predicted) / MINUTE)
    assert errors[0] > 30 and errors[-1] < 6
    assert w.core.state["batteries"][0]["eff"] == pytest.approx(REAL_EFF, abs=0.01)


def test_unplugged_charger():
    w = World()
    w.start()
    w.run(HOUR)
    w.plugs["switch.a"].cable = False
    w.run(6 * MINUTE)
    assert w.last["reason"] == "strom" and not w.plugs["switch.a"].on


def test_offline_then_switched_off_when_back():
    w = World()
    w.start()
    w.run(HOUR)
    w.plugs["switch.a"].online = False
    w.run(9 * MINUTE)
    assert w.core.state["sessions"]
    w.run(2 * MINUTE)
    assert w.last["reason"] == "offline" and w.plugs["switch.a"].on
    w.plugs["switch.a"].online = True
    w.run(MINUTE)
    assert not w.plugs["switch.a"].on and not w.core.state["pending_off"]


def test_short_offline_is_caught_up():
    for k in (0, 1):
        w = World()
        w.start(k=k)
        w.run(HOUR)
        p = w.plugs[f"switch.{'ab'[k]}"]
        p.online = False
        w.run(8 * MINUTE)
        p.online = True
        w.run(5 * HOUR)
        assert w.last["reason"] == "ziel" and w.last["wh"] == pytest.approx(454.5, abs=3)


def test_stuck_relay_retries_and_warns():
    w = World()
    w.start()
    w.plugs["switch.a"].stuck = True
    w.run(5 * HOUR)
    assert w.last["reason"] == "ziel" and any("nicht ausschalten" in m for m in w.messages)
    assert sum("nicht ausschalten" in m for m in w.messages) == 1
    w.plugs["switch.a"].stuck = False
    w.run(MINUTE)
    assert not w.plugs["switch.a"].on and not w.core.state["pending_off"]


def test_restart_continues():
    import json

    w = World()
    w.start()
    w.run(HOUR)
    w.run(30 * MINUTE, engine=False)
    n = World(json.loads(json.dumps(w.core.state)))
    n.now, n.plugs = w.now, w.plugs
    n.core.resume(n.now)
    n.run(5 * HOUR)
    assert n.last["reason"] == "ziel" and n.last["wh"] == pytest.approx(454.5, abs=3)


def test_long_downtime_stops_immediately():
    w = World()
    w.start()
    w.run(5 * MINUTE)
    w.run(5 * HOUR, engine=False)
    w.core.resume(w.now)
    w.run(10_000)
    assert w.last["reason"] == "ziel" and not w.plugs["switch.a"].on


def test_meter_reset():
    w = World()
    w.start()
    w.run(HOUR)
    w.plugs["switch.a"].total = 0
    w.run(5 * HOUR)
    assert w.last["reason"] == "ziel" and w.last["wh"] == pytest.approx(454.5, abs=3)


def test_max_time_and_manual_off():
    w = World()
    w.core.state["settings"]["max_hours"] = 1
    w.start()
    w.run(2 * HOUR)
    assert w.last["reason"] == "zeit"
    w.core.state["settings"]["max_hours"] = 8
    w.start()
    w.run(HOUR)
    w.plugs["switch.a"].on = False
    w.run(MINUTE)
    assert w.last["reason"] == "aus"


def test_slow_switch_gets_time():
    w = World()
    w.start()
    w.plugs["switch.a"].on = False
    w.run(30_000)
    assert w.core.state["sessions"]
    w.plugs["switch.a"].on = True
    w.run(5 * HOUR)
    assert w.last["reason"] == "ziel"


def test_rules():
    w = World()
    s = w.start()
    st = w.core.state
    for args in ({"b": 1}, {"k": 1}, {"b": 1, "k": 1, "soc": 85}):
        with pytest.raises(ChargeError):
            w.start(**args)
    for call in (
        lambda: w.core.delete_battery(st["batteries"][0]["id"]),
        lambda: w.core.delete_socket(st["sockets"][0]["id"]),
        lambda: w.core.set_target(s["id"], 20),
        lambda: w.core.save_battery(None, "X", "", "mtb", "red;}", 500, 0.9, False),
        lambda: w.core.save_battery(None, "X", "", "mtb", "#ffffff", 5, 0.9, False),
        lambda: w.core.save_socket(None, "X", "switch.a", "sensor.x", None),
    ):
        with pytest.raises(ChargeError):
            call()


def test_calibrate():
    w = World()
    w.start()
    w.run(6 * HOUR)
    item = w.last["id"]
    with pytest.raises(ChargeError):
        w.core.calibrate(item, 40)
    w.core.calibrate(item, 78)
    b = w.core.state["batteries"][0]
    assert b["soc"] == 78 and 0.85 < b["eff"] < 0.88


def test_data_from_1_0_0_is_kept():
    """Gespeicherter Stand der Version 1.0.0 ohne Akku-Position, Bild und neue Einstellungen."""
    old = {
        "settings": {"price": 0.3, "max_hours": 6, "notify": "", "default_target": 90, "default_battery": "a1", "theme": "hell", "advanced": True},
        "batteries": [{"id": "a1", "name": "Haupt", "bike": "Cube", "type": "mtb", "color": "#2b7d6b", "wh": 750, "eff": 0.9, "soc": 40.0}],
        "sockets": [], "sessions": [], "history": [{"id": "h1"}], "pending_off": {},
    }
    core = ChargeCore(old, lambda k: None, lambda k: None, lambda t: None)
    st = core.state
    assert st["settings"]["advanced"] and st["settings"]["curve"] and st["settings"]["images"]
    assert st["settings"]["price"] == 0.3 and st["history"] == [{"id": "h1"}]
    assert st["batteries"][0]["wh"] == 750 and st["batteries"][0].get("img") is None
    core.save_battery("a1", "Haupt", "Cube", "mtb", "#2b7d6b", 750, 0.9, False, "doppel")
    assert st["batteries"][0]["spot"] == "doppel" and st["batteries"][0]["eff"] == 0.9


def test_battery_spot_and_image():
    w = World()
    core = w.core
    item = core.save_battery(None, "Drei", "", "trekking", "#2b7d6b", 500, 0.88, False, "gepaeck")
    assert core.battery(item)["spot"] == "gepaeck" and core.battery(item)["img"] is None
    with pytest.raises(ChargeError):
        core.save_battery(item, "Drei", "", "trekking", "#2b7d6b", 500, 0.88, False, "lenker")
    pts = [[0.4, 0.3], [0.6, 0.3], [0.6, 0.7], [0.4, 0.7]]
    with pytest.raises(ChargeError, match="zuerst ein Bild"):
        core.set_image(item, 800, 500, pts, 1, 0.6, True, None)
    img = core.set_image(item, 800, 500, pts, 0.9, 0.6, True, "webp")
    assert img["v"] == 1 and img["ext"] == "webp" and img["show"]
    img = core.set_image(item, 800, 500, pts, 0.9, 0.3, False, None)
    assert img["v"] == 1 and img["ext"] == "webp" and img["alpha"] == 0.3 and not img["show"]
    for bad in ([[0.4, 0.3]] * 3, [[0.4, 1.3]] * 4):
        with pytest.raises(ChargeError):
            core.set_image(item, 800, 500, bad, 1, 0.6, True, None)
    with pytest.raises(ChargeError):
        core.set_image(item, 800, 500, pts, 0.2, 0.6, True, None)
    assert core.drop_image(item)["ext"] == "webp" and core.battery(item)["img"] is None
