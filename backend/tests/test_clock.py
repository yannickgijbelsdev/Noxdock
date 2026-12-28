"""The time clock: web, badge on a time clock device, tag on the wall, hours and corrections."""
import asyncio
import json
from datetime import datetime, timedelta, timezone

import pytest
from starlette.websockets import WebSocketDisconnect

import clock
import core
import server
from fastapi.testclient import TestClient
from test_noxdock import GW, _until, add_platform, setup_owner, sign_in, signed, staff_client, staff_ws


@pytest.fixture
def at(monkeypatch):
    """Set the clock: at(10, 30) is 10:30 UTC on Tuesday 1 December 2026 (11:30 in Brussels)."""
    t = {"now": datetime(2026, 12, 1, 8, 0, tzinfo=timezone.utc)}
    monkeypatch.setattr(clock, "_now", lambda: t["now"])
    clock._unknown.clear()

    def go(hour, minute=0, day=1):
        t["now"] = datetime(2026, 12, day, hour, minute, tzinfo=timezone.utc)
        return core.iso(t["now"])
    return go


def colleague(c, email="chiel@koodh.com", name="Chiel Test"):
    inv = c.post("/api/staff/invite", json={"email": email, "name": name, "role": "agent"}).json()
    staff_client().post("/api/staff/invite/accept", json={"token": inv["invite_url"].rsplit("/", 1)[1], "password": "Nog-Een-Sterk-1"})
    return sign_in(staff_client(), email, "Nog-Een-Sterk-1"), inv["id"]


def device(c, kind, name="Desk"):
    return c.post("/api/clock/devices", json={"kind": kind, "name": name}).json()["url"].split("#")[1]


def kiosk(token):
    k = TestClient(server.app, base_url="https://testserver")
    k.headers.update({**GW, "Authorization": f"Kiosk {token}"})
    return k


def do(c, action):
    return c.post("/api/clock/me", json={"action": action})


def day(c, start="2026-12-01", end="2026-12-01", **p):
    return c.get("/api/clock/hours", params={"start": start, "end": end, **p})


def test_web_clock_with_break(at):
    c = setup_owner()
    at(8); assert do(c, "in").json()["state"] == "in"
    assert do(c, "in").status_code == 409
    at(11); assert do(c, "break_start").json()["state"] == "break"
    at(11, 30); assert do(c, "break_end").json()["state"] == "in"
    at(16); me = c.get("/api/clock/me").json()
    assert me["today"] == me["week"] == 7.5 * 3600
    assert do(c, "out").json()["state"] == "out"
    assert do(c, "out").status_code == 409 and do(c, "break_start").status_code == 409 and do(c, "tap").status_code == 400
    e = day(c).json()["entries"][0]
    assert e["work"] == 7.5 * 3600 and e["break"] == 1800 and e["day"] == "2026-12-01" and not e["open"]


def test_going_home_from_a_break_ends_the_break(at):
    c = setup_owner()
    at(8); do(c, "in"); at(12); do(c, "break_start"); at(13); do(c, "out")
    e = day(c).json()["entries"][0]
    assert e["work"] == 4 * 3600 and e["breaks"][0]["end"] == e["end"]


def test_badge_on_a_time_clock(at):
    c = setup_owner()
    _, sid = colleague(c)
    k = kiosk(device(c, "kiosk"))
    assert k.get("/api/clock/kiosk").json()["name"] == "Desk"
    at(8)
    assert k.post("/api/clock/kiosk/scan", json={"uid": "04:A2:3B:1C"}).status_code == 404
    u = c.get("/api/clock/setup").json()["unknown"]
    assert u[0]["tail"] == "…3B1C" and u[0]["device"] == "Desk"
    assert c.post("/api/clock/badges", json={"staff_id": sid, "unknown_id": u[0]["id"]}).status_code == 200
    assert c.get("/api/clock/setup").json()["unknown"] == []
    assert c.post("/api/clock/badges", json={"staff_id": sid, "uid": "04a23b1c"}).status_code == 409
    r = k.post("/api/clock/kiosk/scan", json={"uid": "04:a2:3b:1c"}).json()
    assert r["done"] == "in" and r["name"] == "Chiel"
    assert k.post("/api/clock/kiosk/scan", json={"uid": "04:a2:3b:1c"}).json()["done"] == "already"
    # the same badge on USB readers that type a decimal number, in either byte order
    at(12); assert k.post("/api/clock/kiosk/scan", json={"uid": f"{0x04A23B1C:010d}", "take_break": True}).json()["done"] == "break_start"
    at(12, 30); assert k.post("/api/clock/kiosk/scan", json={"uid": f"{0x1C3BA204:010d}"}).json()["done"] == "break_end"
    at(16); r = k.post("/api/clock/kiosk/scan", json={"uid": "04A23B1C"}).json()
    assert r["done"] == "out" and r["today"] == 7.5 * 3600
    at(17); assert k.post("/api/clock/kiosk/scan", json={"uid": "04A23B1C", "take_break": True}).status_code == 409
    c.patch(f"/api/staff/{sid}", json={"disabled": True})
    assert k.post("/api/clock/kiosk/scan", json={"uid": "04A23B1C"}).status_code == 403


def test_a_time_clock_can_only_scan(at):
    c = setup_owner()
    tok = device(c, "kiosk")
    k = kiosk(tok)
    for path in ("/api/clock/me", "/api/clock/setup", "/api/clock/now", "/api/clock/hours?start=2026-12-01&end=2026-12-01", "/api/staff"):
        assert k.get(path).status_code == 401
    assert kiosk("wrong").get("/api/clock/kiosk").status_code == 401
    assert kiosk(device(c, "tag")).get("/api/clock/kiosk").status_code == 401       # a tag's token is not a time clock
    off = TestClient(server.app, base_url="https://testserver", headers={"Authorization": f"Kiosk {tok}"})
    assert off.get("/api/clock/kiosk").status_code == 403                             # not over the VPN
    for i in range(clock.UNKNOWN_LIMIT):
        assert k.post("/api/clock/kiosk/scan", json={"uid": f"04A200{i:02X}"}).status_code == 404
    assert k.post("/api/clock/kiosk/scan", json={"uid": "04A200FF"}).status_code == 429
    did = [d for d in c.get("/api/clock/setup").json()["devices"] if d["kind"] == "kiosk"][0]
    assert "token_hash" not in did
    c.delete(f"/api/clock/devices/{did['id']}")
    assert k.get("/api/clock/kiosk").status_code == 401


def test_tag_on_the_wall_needs_your_own_session(at):
    c = setup_owner()
    tok = device(c, "tag", "Front door")
    assert staff_client().post("/api/clock/tap", json={"token": tok}).status_code == 401
    at(8); r = c.post("/api/clock/tap", json={"token": tok}).json()
    assert r["done"] == "in" and r["place"] == "Front door"
    assert c.post("/api/clock/tap", json={"token": tok}).json()["done"] == "already"
    at(9); assert c.post("/api/clock/tap", json={"token": tok}).json()["done"] == "out"
    assert c.post("/api/clock/tap", json={"token": "x" * 24}).status_code == 404


def test_admin_chooses_the_ways_to_clock(at):
    c = setup_owner()
    agent, sid = colleague(c)
    tag, k = device(c, "tag"), kiosk(device(c, "kiosk"))
    c.post("/api/clock/badges", json={"staff_id": sid, "uid": "04A23B1C"})
    assert c.get("/api/clock/me").json()["ways"] == {"web": True, "badge": True, "tag": True}
    assert agent.put("/api/clock/ways", json={"web": True, "badge": True, "tag": True}).status_code == 403
    assert c.put("/api/clock/ways", json={"web": False, "badge": False, "tag": False}).status_code == 400
    c.put("/api/clock/ways", json={"web": False, "badge": False, "tag": True})
    assert do(agent, "in").status_code == 403
    assert k.post("/api/clock/kiosk/scan", json={"uid": "04A23B1C"}).status_code == 403 and k.get("/api/clock/kiosk").json()["on"] is False
    assert agent.post("/api/clock/tap", json={"token": tag}).json()["done"] == "in"
    c.put("/api/clock/ways", json={"web": True, "badge": True, "tag": False})
    at(9)
    assert agent.post("/api/clock/tap", json={"token": tag}).status_code == 403
    assert k.post("/api/clock/kiosk/scan", json={"uid": "04A23B1C"}).json()["done"] == "out"
    did = [d for d in c.get("/api/clock/setup").json()["devices"] if d["kind"] == "kiosk"][0]["id"]
    assert k.get("/api/clock/kiosk").json()["reader"] == "both"
    assert c.patch(f"/api/clock/devices/{did}", json={"reader": "usb"}).status_code == 200
    assert k.get("/api/clock/kiosk").json()["reader"] == "usb"
    assert c.patch(f"/api/clock/devices/{did}", json={"reader": "x"}).status_code == 400


@pytest.mark.clock_gate
def test_nothing_opens_before_clocking_in(at):
    c = setup_owner()
    do(c, "in")
    agent, sid = colleague(c)
    r = agent.get("/api/tickets")
    assert r.status_code == 403 and r.headers["x-noxdock-clock"] == "out"
    today = "?start=2026-12-01&end=2026-12-01"
    for path in ("/api/customers", "/api/staff", "/api/queue-bar", "/api/vault", "/api/avatar/x", f"/api/clock/hours{today}", f"/api/clock/hours.csv{today}"):
        assert agent.get(path).status_code == 403, path
    with pytest.raises(WebSocketDisconnect) as closed:
        with staff_ws(agent) as w:
            w.receive_text()
    assert closed.value.code == 4409
    # signing in and clocking in keep working
    assert agent.get("/api/auth/me").status_code == 200 and agent.get("/api/clock/me").json()["state"] == "out"
    do(agent, "in")
    assert agent.get("/api/tickets").status_code == 200
    do(agent, "break_start")
    assert agent.get("/api/tickets").status_code == 200                # a break is still clocked in
    with staff_ws(agent) as w:
        assert w.receive_json()["t"] == "queue"
        do(agent, "out")                                               # clocking out ends the live connection too
        with pytest.raises(WebSocketDisconnect):
            for _ in range(10):
                w.receive_text()
    assert agent.get("/api/tickets").status_code == 403
    assert agent.post("/api/auth/logout").status_code == 200


@pytest.mark.clock_gate
def test_admin_can_always_put_the_time_clock_right(at):
    c = setup_owner()
    at(8); do(c, "in")
    c.put("/api/clock/ways", json={"web": False, "badge": True, "tag": False})
    at(9, day=2)                                                       # forgot to clock out, and no badge at hand
    assert c.get("/api/tickets").status_code == 403 and do(c, "in").status_code == 403
    assert c.get("/api/staff").status_code == 200 and c.post("/api/staff/invite", json={"email": "x@koodh.com", "name": "Xx"}).status_code == 403
    c.get("/api/clock/me")
    e = day(c).json()["entries"][0]
    assert e["missing"]
    assert c.put(f"/api/clock/entries/{e['id']}", json={"start": e["start"], "end": "2026-12-01T16:00:00Z"}).status_code == 200
    assert c.put("/api/clock/ways", json={"web": True, "badge": True, "tag": False}).status_code == 200
    assert do(c, "in").status_code == 200 and c.get("/api/tickets").status_code == 200


@pytest.mark.clock_gate
def test_you_fill_in_a_forgotten_clock_out_yourself(at):
    c = setup_owner()
    do(c, "in"); agent, sid = colleague(c)
    at(8); do(agent, "in")
    at(8, day=2)
    f = agent.get("/api/clock/me").json()["fix"]
    assert f["day"] == "2026-12-01" and f["end"] == "17:30" and f["break_start"] is None
    fill = lambda **k: agent.post("/api/clock/me/fix", json={"id": f["id"], "end": "16:45", **k})  # noqa: E731
    assert do(agent, "in").status_code == 409 and agent.get("/api/tickets").status_code == 403
    assert fill(end="25:00").status_code == 422
    assert fill(end="08:30").status_code == 400                   # before 09:00 is the next morning: 23.5 hours
    assert c.post("/api/clock/me/fix", json={"id": f["id"], "end": "16:45"}).status_code == 409      # someone else's shift
    assert fill().status_code == 200 and fill().status_code == 409
    assert agent.get("/api/clock/me").json()["fix"] is None and do(agent, "in").status_code == 200
    e = day(c, staff_id=sid).json()["entries"][0]
    assert e["work"] == 7.75 * 3600 and e["corrected_by"] == "Chiel Test" and "filled in afterwards: 16:45" in e["events"][-1]["text"]
    assert "Corrected by Chiel Test" in c.get("/api/clock/hours.csv", params={"start": "2026-12-01", "end": "2026-12-01"}).text


def test_forgotten_during_a_break_and_after_midnight(at):
    c = setup_owner()
    at(17); do(c, "in"); at(20); do(c, "break_start")
    at(6, day=2)                                                  # 13 hours later, the next day: not a clock-out at 7:00
    f = c.get("/api/clock/me").json()["fix"]
    assert f["break_start"] and f["break_end"] == "21:30"
    fill = lambda **k: c.post("/api/clock/me/fix", json={"id": f["id"], **k}).status_code  # noqa: E731
    assert fill(end="00:30") == 400 and fill(end="21:15", break_end="21:30") == 400
    assert fill(end="00:30", break_end="21:30") == 200
    e = day(c).json()["entries"][0]
    assert e["work"] == 6 * 3600 and e["break"] == 1800


def test_a_night_shift_still_clocks_out(at):
    c = setup_owner()
    at(21); do(c, "in"); at(6, day=2)
    assert do(c, "out").json()["state"] == "out" and day(c).json()["entries"][0]["work"] == 9 * 3600


def test_forgotten_clock_out_with_a_badge_or_the_tag(at):
    c = setup_owner()
    agent, sid = colleague(c)
    k, k2, tag = kiosk(device(c, "kiosk")), kiosk(device(c, "kiosk", "Other")), device(c, "tag")
    c.post("/api/clock/badges", json={"staff_id": sid, "uid": "04A23B1C"})
    tap = lambda: k.post("/api/clock/kiosk/scan", json={"uid": "04A23B1C"}).json()  # noqa: E731
    at(8); tap(); at(8, day=2)
    r = tap()
    assert r["done"] == "fix" and r["name"] == "Chiel" and r["state"] == "out"
    body = {"token": r["fix"]["token"], "end": "17:00"}
    assert k2.post("/api/clock/kiosk/fix", json=body).status_code == 410          # only on the time clock with the badge
    assert k.post("/api/clock/kiosk/fix", json={**body, "token": "x"}).status_code == 410
    assert k.post("/api/clock/kiosk/fix", json={**body, "end": "08:00"}).status_code == 400
    assert k.post("/api/clock/kiosk/fix", json=body).json()["done"] == "in"
    assert k.post("/api/clock/kiosk/fix", json=body).status_code == 409           # once
    at(8, day=3)
    r = agent.post("/api/clock/tap", json={"token": tag}).json()
    assert r["done"] == "fix" and "token" not in r["fix"]
    agent.post("/api/clock/me/fix", json={"id": r["fix"]["id"], "end": "16:00"})
    assert agent.post("/api/clock/tap", json={"token": tag}).json()["done"] == "in"


def test_reminders_to_clock_out(at):
    c = setup_owner()
    agent, _ = colleague(c)
    due = lambda: c.get("/api/clock/me").json()["remind"]["due"]  # noqa: E731
    at(8); assert due() is None
    do(c, "in"); at(16, 29); assert due() is None
    at(16, 30); assert due() == "end"                              # 17:30 in Brussels
    do(c, "break_start"); assert due() == "end"                    # forgotten during a break as well
    do(c, "out"); assert due() is None
    at(18); do(c, "in"); assert due() is None                      # an evening shift: only after many hours
    at(2, 59, day=2); assert due() is None
    at(3, day=2); assert due() == "hours"
    new = {"on": True, "end": "16:00", "hours": 4, "every": 15}
    assert agent.put("/api/clock/reminders", json=new).status_code == 403
    for bad in ({"end": "25:00"}, {"end": "9:00"}, {"hours": 0}, {"every": 1}):
        assert c.put("/api/clock/reminders", json={**new, **bad}).status_code == 422
    assert c.put("/api/clock/reminders", json=new).json() == new
    assert c.get("/api/clock/setup").json()["remind"] == new and c.get("/api/clock/me").json()["remind"]["every"] == 15
    c.put("/api/clock/ways", json={"web": True, "badge": True, "tag": False})
    assert c.get("/api/clock/setup").json()["remind"] == new       # the other settings leave it alone
    c.put("/api/clock/reminders", json={**new, "on": False}); assert due() is None


def test_badge_numbers():
    assert clock.uids("04:a2:3b:1c:5d:60:80")[0] == "04A23B1C5D6080"
    assert clock.uids("hello") == [] and clock.uids("") == []
    assert set(clock.uids("0077740828")) == {"04A23B1C", "1C3BA204"}


def test_phone_with_changing_number_is_refused(at):
    c = setup_owner()
    me = c.get("/api/auth/me").json()["staff"]["id"]
    assert c.post("/api/clock/badges", json={"staff_id": me, "uid": "08:12:34:56"}).status_code == 400


def test_forgotten_clock_out_counts_for_nothing_until_corrected(at):
    c = setup_owner()
    at(8); do(c, "in")
    at(8, day=2)
    assert c.get("/api/clock/me").json()["state"] == "out"
    assert do(c, "in").status_code == 409                         # first the end of yesterday
    r = day(c).json()
    assert r["entries"][0]["missing"] and r["people"][0]["work"] == 0 and r["people"][0]["missing"] == 1
    eid = r["entries"][0]["id"]
    fix = {"start": "2026-12-01T09:00:00+01:00", "end": "2026-12-01T17:00:00+01:00", "breaks": [{"start": "2026-12-01T12:00:00+01:00", "end": "2026-12-01T12:30:00+01:00"}]}
    e = c.put(f"/api/clock/entries/{eid}", json=fix).json()
    assert e["work"] == 7.5 * 3600 and not e["missing"] and e["corrected"] and "Corrected" in e["events"][-1]["text"]
    assert e["corrected_by"] == "Yannick Gijbels" and do(c, "in").status_code == 200
    assert c.get("/api/clock/me").json()["state"] == "in"


def test_corrections_are_checked_and_only_for_admins(at):
    c = setup_owner()
    agent, sid = colleague(c)
    at(18)
    ok = {"staff_id": sid, "start": "2026-12-01T09:00:00Z", "end": "2026-12-01T12:00:00Z"}
    assert agent.post("/api/clock/entries", json=ok).status_code == 403
    e = c.post("/api/clock/entries", json=ok).json()
    assert e["work"] == 3 * 3600
    bad = lambda **k: c.post("/api/clock/entries", json={**ok, "start": "2026-12-01T13:00:00Z", "end": "2026-12-01T14:00:00Z", **k}).status_code  # noqa: E731
    assert bad(start="2026-12-01T11:00:00Z") == 409                # overlaps
    assert bad(end="2026-12-01T12:30:00Z") == 400                  # ends before it starts
    assert bad(end="2026-12-01T20:00:00Z") == 400                  # future
    assert bad(end=None) == 400
    assert bad(start="2026-12-01T13:00:00") == 400                 # no time zone
    assert bad(breaks=[{"start": "2026-12-01T13:30:00Z", "end": "2026-12-01T15:00:00Z"}]) == 400
    assert agent.put(f"/api/clock/entries/{e['id']}", json=ok).status_code == 403
    assert agent.delete(f"/api/clock/entries/{e['id']}").status_code == 403
    assert c.delete(f"/api/clock/entries/{e['id']}").status_code == 200
    assert day(c).json()["entries"] == []
    assert {"clock.entry_added", "clock.entry_removed"} <= {a["action"] for a in c.get("/api/audit").json()["entries"]}


def test_correcting_a_running_entry_keeps_it_running(at):
    c = setup_owner()
    at(9); do(c, "in"); at(11); do(c, "break_start"); at(11, 10)
    eid = c.get("/api/clock/me").json()["entry"]["id"]
    r = c.put(f"/api/clock/entries/{eid}", json={"start": "2026-12-01T08:00:00Z", "end": None})
    assert r.status_code == 200
    me = c.get("/api/clock/me").json()
    assert me["state"] == "break" and me["today"] == 3 * 3600


def test_you_only_see_your_own_hours(at):
    c = setup_owner()
    owner = c.get("/api/auth/me").json()["staff"]["id"]
    agent, sid = colleague(c)
    at(8); do(c, "in"); do(agent, "in"); at(9)
    assert {p["staff_id"] for p in day(c).json()["people"]} == {owner, sid}
    assert [p["staff_id"] for p in day(agent).json()["people"]] == [sid]
    assert day(agent, staff_id=owner).status_code == 403
    assert agent.get("/api/clock/now").status_code == 403 and agent.get("/api/clock/setup").status_code == 403
    assert len(c.get("/api/clock/now").json()["people"]) == 2


def test_csv_and_days_follow_brussels_time(at):
    c = setup_owner()
    me = c.get("/api/auth/me").json()["staff"]["id"]
    at(12, day=2)
    # 23:30 UTC on 1 December is already 2 December in Brussels
    c.post("/api/clock/entries", json={"staff_id": me, "start": "2026-12-01T23:30:00Z", "end": "2026-12-02T01:00:00Z", "note": "=1+1"})
    assert day(c).json()["entries"] == []
    r = c.get("/api/clock/hours.csv", params={"start": "2026-12-02", "end": "2026-12-02"})
    assert r.headers["content-type"].startswith("text/csv")
    assert "Yannick Gijbels;2026-12-02;00:30;02:00;0;1:30;1,50;Added by hand;'=1+1" in r.text
    assert day(c, end="2020-01-01").status_code == 400


def test_two_taps_at_the_same_moment_open_one_entry():
    async def run():
        core.set_db(core.client["t_race"])
        s = {"id": "s1", "name": "Yannick", "email": "yannick@koodh.com"}
        r = await asyncio.gather(*(clock.clock(s, "tap", "badge") for _ in range(5)))
        assert sorted(x["done"] for x in r) == ["already"] * 4 + ["in"]
        assert await core.db().clock_entries.count_documents({}) == 1
    clock._lock = asyncio.Lock()
    asyncio.run(run())
    clock._lock = asyncio.Lock()


@pytest.mark.clock_gate
def test_the_support_queue_runs_only_while_you_are_clocked_in(at):
    from realtime import hub
    import tickets
    c = setup_owner()
    do(c, "in")
    secret = add_platform(c)
    agent, sid = colleague(c)
    c.patch(f"/api/staff/{sid}", json={"links": {"clara": "chiel@koodh.com"}})
    asyncio.run(core.db().staff.update_one({"id": sid}, {"$set": {"presence": {"status": "online", "since": "2026-11-20T08:00:00+00:00"}}}))
    body = json.dumps({"email": "chiel@koodh.com"}).encode()
    bar = lambda: signed(c, secret, "POST", "/api/integrations/queue", body=body).json()  # noqa: E731
    assert bar() == {"linked": True, "clocked_in": False}              # not clocked in: no bar on Clara either

    start = at(9)
    do(agent, "in")
    assert bar()["me"]["since"] == start == agent.get("/api/queue-bar").json()["me"]["since"]   # counts from clocking in, not from days ago
    do(agent, "break_start")
    assert bar()["me"]["status"] == "online"                           # a break is still clocked in

    on = lambda m: next(s for s in m["staff"] if s["id"] == sid)["connected"]  # noqa: E731
    with staff_ws(c) as boss:
        with staff_ws(agent) as w:
            w.receive_json()
            _until(boss, "queue", where=on)                            # the others see you come ...
            assert asyncio.run(tickets.pick_agent("clara")) is not None
            at(17)
            do(agent, "out")
            assert sid not in hub.staff                                # ... nothing comes to you anymore ...
            _until(boss, "queue", where=lambda m: not on(m))           # ... and they see you go
    assert bar() == {"linked": True, "clocked_in": False}


@pytest.mark.clock_gate
def test_a_shift_that_is_open_too_long_leaves_the_queue(at):
    from realtime import hub
    c = setup_owner()
    do(c, "in")

    class Socket:
        closed = None

        async def send_text(self, _):
            pass

        async def close(self, code):
            self.closed = code
    ws, sid = Socket(), c.get("/api/auth/me").json()["staff"]["id"]
    hub.staff[sid].add(ws)
    at(12)
    asyncio.run(clock.sweep())
    assert ws.closed is None and sid in hub.staff
    at(9, day=2)
    asyncio.run(clock.sweep())
    assert ws.closed == 4409 and sid not in hub.staff
