"""Time clock: clock in and out, breaks, and the hours per colleague.

Three ways to clock, all giving the same entries:
* web    the Time clock page in Noxdock (signed in).
* badge  an NFC badge on a time clock device: a tablet or PC that shows /kiosk. The device has its own token
         and no staff session; it can only pass on badges. The badge is read by a USB reader (which types the
         number) or by Chrome on Android (Web NFC).
* tag    an NFC tag on the wall that opens /clock/tap#<token> on the colleague's own phone. They must be signed in:
         the tag says where, the session says who.
An admin chooses which of the three are allowed (all of them by default), and per time clock device whether it reads
with a USB reader, with the tablet's own NFC, or both. Everything stays behind the VPN gateway, like the rest of Noxdock.

Noxdock itself only opens for who is clocked in (core.current_staff asks clocked_in here; a break counts as clocked in).

An entry is one stretch of work with its breaks. It counts on the (Brussels) day it started. Someone who forgets to
clock out doesn't get a 20-hour day: the next day (or after MAX_HOURS) the entry is closed as "missing" and counts for
nothing until the end is filled in. They do that themselves, and only then can they clock in again: in Noxdock, on their
phone, or on the time clock right after holding their badge. Entries are never really deleted, and every correction is kept on the entry and in the audit log.
"""
import asyncio
import csv
import io
import logging
import os
import re
import time
from collections import defaultdict, deque
from datetime import date, datetime, timedelta, timezone
from typing import List, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api/clock", tags=["clock"])
BRUSSELS = ZoneInfo("Europe/Brussels")
MAX_HOURS = 16              # open longer than this: forgotten to clock out
NEXT_DAY_HOURS = 12         # … or longer than this and started on an earlier day (a normal night shift is shorter)
DOUBLE_TAP = 30             # seconds in which a second tap of the same person does nothing
MAX_RANGE = 370             # days in one overview
UNKNOWN_LIMIT = 20          # unknown badges per device per 5 minutes
logger = logging.getLogger("noxdock.clock")
_lock = asyncio.Lock()      # one change at a time: two quick taps can't open two entries (Noxdock runs as one process)
_unknown: dict = defaultdict(deque)


# ── time ──────────────────────────────────────────────────────────────────
def _now() -> datetime:
    return C.now().replace(microsecond=0)


def _dt(value: str) -> datetime:
    return datetime.fromisoformat(value)


def _parse(value: str) -> datetime:
    """A time from the browser → UTC. It must say its time zone."""
    try:
        d = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(400, "Not a valid time")
    if d.tzinfo is None:
        raise HTTPException(400, "Not a valid time")
    return d.astimezone(timezone.utc).replace(microsecond=0)


def _day(value: str) -> str:
    return _dt(value).astimezone(BRUSSELS).date().isoformat()


def _midnight(d: date) -> str:
    return C.iso(datetime(d.year, d.month, d.day, tzinfo=BRUSSELS).astimezone(timezone.utc))


def seconds(e: dict, at: Optional[datetime] = None) -> dict:
    """Worked and break time. A running entry counts until now; a missing end counts for nothing."""
    if e.get("missing"):
        return {"work": 0, "break": 0}
    at = at or _now()
    end = _dt(e["end"]) if e.get("end") else at
    pause = sum(max(0, ((_dt(b["end"]) if b.get("end") else end) - _dt(b["start"])).total_seconds()) for b in e.get("breaks") or [])
    return {"work": int(max(0, (end - _dt(e["start"])).total_seconds() - pause)), "break": int(pause)}


def view(e: dict) -> dict:
    s = seconds(e)
    return {**{k: e.get(k) for k in ("id", "staff_id", "staff_name", "start", "end", "note", "place")}, "breaks": e.get("breaks") or [],
            "open": bool(e.get("open")), "missing": bool(e.get("missing")), "corrected": bool(e.get("corrected")), "corrected_by": e.get("corrected_by"),
            "via": e.get("via"), "day": _day(e["start"]), "work": s["work"], "break": s["break"], "events": e.get("events") or []}


# ── clocking ──────────────────────────────────────────────────────────────
def _event(by: str, text: str, via: str = "", place: str = "") -> dict:
    return {"at": C.iso(_now()), "by": by, "text": text, "via": via, "place": place}


def _limit() -> str:
    """An open entry that started before this is a forgotten clock-out."""
    now = _now()
    midnight = _dt(_midnight(now.astimezone(BRUSSELS).date()))
    return C.iso(max(now - timedelta(hours=MAX_HOURS), min(now - timedelta(hours=NEXT_DAY_HOURS), midnight)))


async def _settle(q: dict):
    """Entries that are open for too long: someone forgot to clock out."""
    limit = _limit()
    await C.db().clock_entries.update_many({**q, "open": True, "start": {"$lt": limit}},
                                           {"$set": {"open": False, "missing": True}, "$push": {"events": _event("Noxdock", "No clock-out: the end is missing")}})


async def current(staff_id: str) -> Optional[dict]:
    await _settle({"staff_id": staff_id})
    return await C.db().clock_entries.find_one({"staff_id": staff_id, "open": True}, {"_id": 0})


async def clocked_in(staff_id: str) -> bool:
    """Asked on every staff request, so it only reads: an entry that is open for too long doesn't count anymore."""
    limit = _limit()
    return await C.db().clock_entries.find_one({"staff_id": staff_id, "open": True, "start": {"$gte": limit}}, {"_id": 1}) is not None


def state_of(e: Optional[dict]) -> str:
    if not e:
        return "out"
    return "break" if (e.get("breaks") or []) and not e["breaks"][-1].get("end") else "in"


async def _changed(staff_id: str):
    from realtime import hub
    admins = await C.db().staff.find({"disabled": {"$ne": True}}, {"_id": 0, "id": 1, "email": 1, "role": 1}).to_list(500)
    for s in admins:
        if s["id"] == staff_id or C.is_admin(s):
            await hub.to_staff(s["id"], {"t": "clock.changed"})
    if not await clocked_in(staff_id):
        await hub.close_staff(staff_id)          # clocked out: no more live chats, calls and queue either


async def sweep():
    """A shift that is open for too long doesn't count anymore: that colleague leaves the queue too, without a tap."""
    from realtime import hub
    for sid in list(hub.staff):
        if not await clocked_in(sid):
            await hub.close_staff(sid)


async def loop():
    while True:
        await asyncio.sleep(60)
        try:
            await sweep()
        except Exception:  # noqa: BLE001
            logger.exception("clock loop")


def start_loop():
    if os.environ.get("NOXDOCK_CLOCK_LOOP", "1") != "0":
        asyncio.get_event_loop().create_task(loop())


async def clock(staff: dict, action: str, via: str, place: str = "") -> dict:
    """in · out · break_start · break_end, or a tap: "tap" (in ↔ out, and back from a break) and "tap_break"."""
    async with _lock:
        d = C.db().clock_entries
        e = await current(staff["id"])
        state, now = state_of(e), C.iso(_now())
        if action in ("tap", "tap_break"):
            last = await d.find_one({"staff_id": staff["id"], "deleted": {"$ne": True}}, {"_id": 0}, sort=[("last_at", -1)])
            if last and last.get("last_at") and (_now() - _dt(last["last_at"])).total_seconds() < DOUBLE_TAP:
                return {"done": "already", "state": state, "at": last["last_at"]}
            if action == "tap":
                action = {"out": "in", "in": "out", "break": "break_end"}[state]
            else:
                action = "break_end" if state == "break" else "break_start"
        allowed = {"in": ("out",), "out": ("in", "break"), "break_start": ("in",), "break_end": ("break",)}
        if action not in allowed:
            raise HTTPException(400, "Unknown action")
        if state not in allowed[action]:
            raise HTTPException(409, {"in": "You are already clocked in", "out": "You are not clocked in",
                                      "break_start": "Clock in first" if state == "out" else "You are already on a break",
                                      "break_end": "You are not on a break"}[action])
        forgot = await missing(staff["id"]) if action == "in" else None
        if forgot:                               # first the end of the previous shift
            if via == "web":
                raise HTTPException(409, "First fill in when you stopped last time")
            return {"done": "fix", "state": "out", "fix": await fix_view(forgot)}
        text = {"in": "Clocked in", "out": "Clocked out", "break_start": "Break started", "break_end": "Back from break"}[action]
        ev = _event(staff["name"], text, via, place)
        if action == "in":
            await d.insert_one({"id": C.new_id(), "staff_id": staff["id"], "staff_name": staff["name"], "start": now, "end": None, "breaks": [],
                                "open": True, "missing": False, "via": via, "place": place, "note": "", "last_at": now, "events": [ev]})
        else:
            breaks = e.get("breaks") or []
            if action == "break_start":
                breaks = [*breaks, {"start": now, "end": None}]
            elif state == "break":                       # back from a break, or going home from it
                breaks = [*breaks[:-1], {**breaks[-1], "end": now}]
            upd = {"breaks": breaks, "last_at": now}
            if action == "out":
                upd.update(end=now, open=False)
            await d.update_one({"id": e["id"]}, {"$set": upd, "$push": {"events": ev}})
    await _changed(staff["id"])
    return {"done": action, "state": state_of(await current(staff["id"])), "at": now}


# ── a forgotten clock-out, filled in by the colleague ─────────────────────
async def missing(staff_id: str) -> Optional[dict]:
    return await C.db().clock_entries.find_one({"staff_id": staff_id, "missing": True, "deleted": {"$ne": True}}, {"_id": 0}, sort=[("start", 1)])


def _open_break(e: dict) -> Optional[str]:
    b = (e.get("breaks") or [{}])[-1]
    return b["start"] if b.get("start") and not b.get("end") else None


def _hm(value: str) -> str:
    return _dt(value).astimezone(BRUSSELS).strftime("%H:%M")


async def fix_view(e: dict) -> dict:
    """What to ask, with a first guess: the usual end of the day, and half an hour of break."""
    usual, br = (await reminders())["end"], _open_break(e)
    after = br or e["start"]
    return {"id": e["id"], "day": _day(e["start"]), "start": e["start"], "break_start": br,
            "end": usual if usual > _hm(after) else _hm(C.iso(_dt(after) + timedelta(hours=1))),
            "break_end": _hm(C.iso(_dt(br) + timedelta(minutes=30))) if br else None}


def _after(ref: str, hm: str) -> str:
    """The first moment after ref that the clock in Brussels shows this time: 01:30 after an evening shift is the next day."""
    h, m = map(int, hm.split(":"))
    start = _dt(ref).astimezone(BRUSSELS)
    t = start.replace(hour=h, minute=m, second=0)
    if t <= start:
        t += timedelta(days=1)
    return C.iso(t.astimezone(timezone.utc))


HM = r"^([01]\d|2[0-3]):[0-5]\d$"


class FixIn(BaseModel):
    end: str = Field(pattern=HM)
    break_end: Optional[str] = Field(None, pattern=HM)      # only when the shift stopped during a break


async def fix(staff: dict, eid: str, body: FixIn, via: str, place: str = ""):
    async with _lock:
        old = await missing(staff["id"])
        if not old or old["id"] != eid:
            raise HTTPException(409, "This shift was already corrected")
        breaks, br = [b for b in old.get("breaks") or [] if b.get("end")], _open_break(old)
        if br:
            if not body.break_end:
                raise HTTPException(400, "Fill in when your break ended")
            breaks.append({"start": br, "end": _after(br, body.break_end)})
        end = _after(old["start"], body.end)
        if breaks and end < breaks[-1]["end"]:
            raise HTTPException(400, f"You can't have stopped before your break ended ({_hm(breaks[-1]['end'])})")
        if _dt(end) - _dt(old["start"]) > timedelta(hours=MAX_HOURS):
            raise HTTPException(400, f"That would be a shift of more than {MAX_HOURS} hours. You clocked in at {_hm(old['start'])}.")
        new = await _checked(EntryIn(start=old["start"], end=end, breaks=breaks, note=old.get("note") or ""), staff["id"], old)
        new["corrected_by"] = staff["name"]
        await C.db().clock_entries.update_one({"id": eid}, {"$set": new, "$push": {"events": _event(
            staff["name"], f"Clock-out filled in afterwards: {_hm(end)}", via, place)}})
    await C.audit(staff, "clock.entry_filled_in", staff["name"], after=_span(new), via=via)
    await _changed(staff["id"])


async def _entries(start: date, end: date, staff_id: str = "") -> List[dict]:
    q = {"deleted": {"$ne": True}, "start": {"$gte": _midnight(start), "$lt": _midnight(end + timedelta(days=1))}}
    if staff_id:
        q["staff_id"] = staff_id
    await _settle({"staff_id": staff_id} if staff_id else {})
    rows = await C.db().clock_entries.find(q, {"_id": 0}).sort("start", 1).to_list(20000)
    return [view(e) for e in rows]


async def _today(staff_id: str) -> int:
    """Seconds worked today, for the message after a tap."""
    today = _now().astimezone(BRUSSELS).date()
    return sum(e["work"] for e in await _entries(today, today, staff_id))


# ── which ways of clocking are allowed ────────────────────────────────────
WAYS = {"web": True, "badge": True, "tag": True}
OFF = {"web": "Clocking with the buttons is switched off — use your badge or the tag", "badge": "Clocking with a badge is switched off",
       "tag": "Clocking with your own phone is switched off"}
READERS = ("both", "usb", "nfc")


async def ways() -> dict:
    s = await C.db().settings.find_one({"_id": "clock"}, {"_id": 0}) or {}
    return {k: bool(s.get(k, v)) for k, v in WAYS.items()}


async def _allowed(way: str):
    if not (await ways())[way]:
        raise HTTPException(403, OFF[way])


class WaysIn(BaseModel):
    web: bool
    badge: bool
    tag: bool


@router.put("/ways")
async def set_ways(body: WaysIn, request: Request):
    admin = await C.require_admin(request)
    new = body.model_dump()
    if not any(new.values()):
        raise HTTPException(400, "Leave at least one way to clock in")
    await C.db().settings.update_one({"_id": "clock"}, {"$set": new}, upsert=True)
    await C.audit(admin, "clock.ways", ", ".join(k for k, v in new.items() if v))
    return new


# ── reminders to clock out ────────────────────────────────────────────────
REMIND = {"on": True, "end": "17:30", "hours": 9, "every": 30}


async def reminders() -> dict:
    s = await C.db().settings.find_one({"_id": "clock"}, {"_id": 0}) or {}
    return {**REMIND, **(s.get("remind") or {})}


def due(e: Optional[dict], r: dict) -> Optional[str]:
    """Time for a popup? "end": the usual end of the day has passed (for who started before it), "hours": in for long."""
    if not e or not r["on"]:
        return None
    start, now = _dt(e["start"]), _now()
    h, m = map(int, r["end"].split(":"))
    end = start.astimezone(BRUSSELS).replace(hour=h, minute=m, second=0)
    if start < end <= now:
        return "end"
    return "hours" if now - start >= timedelta(hours=r["hours"]) else None


class RemindIn(BaseModel):
    on: bool
    end: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")      # Brussels time
    hours: int = Field(ge=1, le=MAX_HOURS - 1)
    every: int = Field(ge=5, le=240)                             # minutes between two popups


@router.put("/reminders")
async def set_reminders(body: RemindIn, request: Request):
    admin = await C.require_admin(request)
    r = body.model_dump()
    await C.db().settings.update_one({"_id": "clock"}, {"$set": {"remind": r}}, upsert=True)
    await C.audit(admin, "clock.reminders", "on" if r["on"] else "off", end=r["end"], hours=r["hours"], every=r["every"])
    return r


# ── your own clock ────────────────────────────────────────────────────────
class ActionIn(BaseModel):
    action: str = Field(max_length=20)


@router.get("/me")
async def me(request: Request):
    staff = await C.current_staff(request)
    e = await current(staff["id"])
    today = _now().astimezone(BRUSSELS).date()
    monday = today - timedelta(days=today.weekday())
    week = await _entries(monday, today, staff["id"])
    # an entry that is still running can have started yesterday
    running = view(e) if e else None
    r, forgot = await reminders(), None if e else await missing(staff["id"])
    return {"state": state_of(e), "fix": await fix_view(forgot) if forgot else None, "entry": running, "remind": {"due": due(e, r), "every": r["every"]}, "today": sum(x["work"] for x in week if x["day"] == today.isoformat()),
            "week": sum(x["work"] for x in week), "server_now": C.iso(_now()), "ways": await ways()}


@router.post("/me")
async def me_clock(body: ActionIn, request: Request):
    staff = await C.current_staff(request)
    if body.action not in ("in", "out", "break_start", "break_end"):
        raise HTTPException(400, "Unknown action")
    await _allowed("web")
    return await clock(staff, body.action, "web")


class MyFixIn(FixIn):
    id: str = Field(max_length=40)


@router.post("/me/fix")
async def me_fix(body: MyFixIn, request: Request):
    """Forgotten to clock out: when did you stop? Needed before clocking in again, whichever way you clock."""
    staff = await C.current_staff(request)
    await fix(staff, body.id, body, "web")
    return {"ok": True}


class TapIn(BaseModel):
    token: str = Field(min_length=10, max_length=100)


@router.post("/tap")
async def tap(body: TapIn, request: Request):
    """The tag on the wall, opened on the colleague's own phone."""
    staff = await C.current_staff(request)
    tag = await C.db().clock_devices.find_one({"kind": "tag", "token_hash": C.sha256(body.token.encode())}, {"_id": 0})
    if not tag:
        raise HTTPException(404, "This tag is no longer in use")
    await _allowed("tag")
    r = await clock(staff, "tap", "tag", tag["name"])
    await C.db().clock_devices.update_one({"id": tag["id"]}, {"$set": {"last_used": C.iso(_now())}})
    return {**r, "place": tag["name"], "today": await _today(staff["id"])}


# ── hours ─────────────────────────────────────────────────────────────────
def _range(start: str, end: str):
    try:
        a, b = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError:
        raise HTTPException(400, "Not a valid date")
    if b < a or (b - a).days > MAX_RANGE or not 2000 <= a.year <= 2200:
        raise HTTPException(400, "Pick a period of at most a year")
    return a, b


async def _hours(request: Request, start: str, end: str, staff_id: str):
    """Admins see everyone; everyone else sees only their own hours."""
    staff = await C.current_staff(request)
    if not C.is_admin(staff):
        if staff_id and staff_id != staff["id"]:
            raise HTTPException(403, "You can only see your own hours")
        staff_id = staff["id"]
    a, b = _range(start, end)
    return await _entries(a, b, staff_id)


@router.get("/hours")
async def hours(request: Request, start: str, end: str, staff_id: str = ""):
    rows = await _hours(request, start, end, staff_id)
    people: dict = {}
    for e in rows:
        p = people.setdefault(e["staff_id"], {"staff_id": e["staff_id"], "name": e["staff_name"], "work": 0, "break": 0, "days": set(), "missing": 0})
        p["work"] += e["work"]
        p["break"] += e["break"]
        p["days"].add(e["day"])
        p["missing"] += e["missing"]
    return {"entries": rows[::-1], "people": sorted([{**p, "days": len(p["days"])} for p in people.values()], key=lambda p: p["name"].lower())}


def _cell(v) -> str:
    """Excel runs a cell that starts with = + - @ as a formula; names and notes must stay text."""
    v = str(v if v is not None else "")
    return "'" + v if v[:1] in ("=", "+", "-", "@", "\t", "\r") else v


@router.get("/hours.csv")
async def hours_csv(request: Request, start: str, end: str, staff_id: str = ""):
    rows = await _hours(request, start, end, staff_id)
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")       # Excel in Belgium and the Netherlands splits on ;
    w.writerow(["Name", "Date", "In", "Out", "Break (min)", "Worked (h:mm)", "Worked (hours)", "Remark", "Note"])
    hm = lambda x: _dt(x).astimezone(BRUSSELS).strftime("%H:%M") if x else ""  # noqa: E731
    for e in rows:
        m = e["work"] // 60
        remark = "Clock-out missing" if e["missing"] else "Still running" if e["open"] else f"Corrected by {e['corrected_by']}" if e["corrected"] else "Added by hand" if e["via"] == "admin" else ""
        w.writerow([_cell(e["staff_name"]), e["day"], hm(e["start"]), hm(e["end"]), e["break"] // 60, f"{m // 60}:{m % 60:02d}",
                    f"{e['work'] / 3600:.2f}".replace(".", ","), _cell(remark), _cell(e["note"])])
    return Response("\ufeff" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="noxdock-hours-{start}-{end}.csv"'})


@router.get("/now")
async def who_is_in(request: Request):
    await C.require_admin(request)
    await _settle({})
    rows = await C.db().clock_entries.find({"open": True}, {"_id": 0}).sort("start", 1).to_list(500)
    return {"people": [{**view(e), "state": state_of(e)} for e in rows]}


# ── corrections (admins) ──────────────────────────────────────────────────
class BreakIn(BaseModel):
    start: str = Field(max_length=40)
    end: str = Field(max_length=40)


class EntryIn(BaseModel):
    staff_id: Optional[str] = Field(None, max_length=40)       # only for a new entry
    start: str = Field(max_length=40)
    end: Optional[str] = Field(None, max_length=40)            # empty: still working (only for an entry that is running)
    breaks: List[BreakIn] = Field(default_factory=list, max_length=20)
    note: str = Field("", max_length=300)


async def _checked(body: EntryIn, staff_id: str, entry: Optional[dict]) -> dict:
    a, now = _parse(body.start), _now()
    running = body.end is None
    if running and not (entry and entry.get("open")):
        raise HTTPException(400, "Fill in when the work ended")
    b = now if running else _parse(body.end)
    if a > now or b > now + timedelta(minutes=1):
        raise HTTPException(400, "Hours can't be in the future")
    if b <= a:
        raise HTTPException(400, "The end must be after the start")
    if b - a > timedelta(hours=24):
        raise HTTPException(400, "One entry can't be longer than 24 hours")
    breaks, last = [], a
    for x in sorted(({"start": _parse(p.start), "end": _parse(p.end)} for p in body.breaks), key=lambda p: p["start"]):
        if x["end"] <= x["start"] or x["start"] < last or x["end"] > b:
            raise HTTPException(400, "Breaks must lie within the work time and not overlap")
        breaks.append({"start": C.iso(x["start"]), "end": C.iso(x["end"])})
        last = x["end"]
    if running and state_of(entry) == "break":       # the break they are on right now stays
        if _dt(entry["breaks"][-1]["start"]) < last:
            raise HTTPException(400, "Breaks must lie within the work time and not overlap")
        breaks.append(entry["breaks"][-1])
    others = await C.db().clock_entries.find({"staff_id": staff_id, "deleted": {"$ne": True}, "missing": {"$ne": True}, "id": {"$ne": (entry or {}).get("id")},
                                              "start": {"$lt": C.iso(b)}}, {"_id": 0}).sort("start", -1).to_list(50)
    if any(o.get("open") or o["end"] > C.iso(a) for o in others):
        raise HTTPException(409, "These hours overlap with another entry of this colleague")
    return {"start": C.iso(a), "end": None if running else C.iso(b), "breaks": breaks, "note": body.note.strip(),
            "open": running, "missing": False, "corrected": True}


def _span(e: dict) -> str:
    f = lambda x: _dt(x).astimezone(BRUSSELS).strftime("%d/%m %H:%M") if x else "…"  # noqa: E731
    return f"{f(e['start'])} – {f(e.get('end'))}, {sum(1 for _ in e.get('breaks') or [])} break(s)"


@router.post("/entries")
async def add_entry(body: EntryIn, request: Request):
    admin = await C.require_admin(request)
    who = await C.db().staff.find_one({"id": body.staff_id or ""}, {"_id": 0, "id": 1, "name": 1, "email": 1})
    if not who:
        raise HTTPException(400, "Pick a colleague")
    async with _lock:
        await _settle({"staff_id": who["id"]})
        e = await _checked(body, who["id"], None)
        e.update(id=C.new_id(), staff_id=who["id"], staff_name=who["name"], via="admin", place="", corrected=False,
                 events=[_event(admin["name"], f"Added by hand: {_span(e)}", "admin")])
        await C.db().clock_entries.insert_one(dict(e))
    await C.audit(admin, "clock.entry_added", who["email"], entry=_span(e), note=e["note"])
    await _changed(who["id"])
    return view(e)


async def _entry(eid: str) -> dict:
    e = await C.db().clock_entries.find_one({"id": eid, "deleted": {"$ne": True}}, {"_id": 0})
    if not e:
        raise HTTPException(404, "Not found")
    return e


@router.put("/entries/{eid}")
async def change_entry(eid: str, body: EntryIn, request: Request):
    admin = await C.require_admin(request)
    async with _lock:
        await _settle({"id": eid})
        old = await _entry(eid)
        new = {**await _checked(body, old["staff_id"], old), "corrected_by": admin["name"]}
        await C.db().clock_entries.update_one({"id": eid}, {"$set": new, "$push": {"events": _event(
            admin["name"], f"Corrected: {_span(old)} → {_span(new)}", "admin")}})
    await C.audit(admin, "clock.entry_corrected", old["staff_name"], before=_span(old), after=_span(new), note=new["note"])
    await _changed(old["staff_id"])
    return view(await _entry(eid))


@router.delete("/entries/{eid}")
async def remove_entry(eid: str, request: Request):
    admin = await C.require_admin(request)
    async with _lock:
        e = await _entry(eid)
        await C.db().clock_entries.update_one({"id": eid}, {"$set": {"deleted": True, "open": False}, "$push": {"events": _event(admin["name"], "Removed", "admin")}})
    await C.audit(admin, "clock.entry_removed", e["staff_name"], entry=_span(e))
    await _changed(e["staff_id"])
    return {"ok": True}


# ── badges, devices and tags (admins) ─────────────────────────────────────
def uids(raw: str) -> List[str]:
    """The ways one badge can be written. Phones give hex with colons; many USB readers type a 10-digit decimal
    number, and some turn the bytes around. Kept in both orders, so a badge works on another reader too."""
    v = re.sub(r"[\s:.\-]", "", raw or "").upper()
    if re.fullmatch(r"\d{10}", v) and int(v) < 2 ** 32:
        v = f"{int(v):08X}"
    if not re.fullmatch(r"[0-9A-F]{6,32}", v):
        return []
    out = [v]
    if len(v) % 2 == 0:
        out.append(bytes.fromhex(v)[::-1].hex().upper())
    return list(dict.fromkeys(out))


def _tail(uid: str) -> str:
    return f"…{uid[-4:]}"


@router.get("/setup")
async def setup(request: Request):
    await C.require_admin(request)
    since = C.iso(_now() - timedelta(hours=24))
    badges = await C.db().clock_badges.find({}, {"_id": 0}).sort("staff_name", 1).to_list(1000)
    devices = await C.db().clock_devices.find({}, {"_id": 0, "token_hash": 0}).sort("name", 1).to_list(200)
    unknown = await C.db().clock_unknown.find({"at": {"$gte": since}}, {"_id": 0}).sort("at", -1).to_list(10)
    return {"ways": await ways(), "remind": await reminders(), "badges": [{**{k: b.get(k) for k in ("id", "staff_id", "staff_name", "label", "last_used", "created_at")}, "tail": _tail(b["uids"][0])} for b in badges],
            "devices": devices, "unknown": [{"id": u["id"], "tail": _tail(u["uids"][0]), "device": u["device"], "at": u["at"]} for u in unknown]}


class BadgeIn(BaseModel):
    staff_id: str = Field(max_length=40)
    label: str = Field("", max_length=60)
    uid: Optional[str] = Field(None, max_length=80)            # scanned here
    unknown_id: Optional[str] = Field(None, max_length=40)     # or just held against a time clock


@router.post("/badges")
async def add_badge(body: BadgeIn, request: Request):
    admin = await C.require_admin(request)
    who = await C.db().staff.find_one({"id": body.staff_id, "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "email": 1})
    if not who:
        raise HTTPException(400, "Pick a colleague")
    if body.unknown_id:
        u = await C.db().clock_unknown.find_one({"id": body.unknown_id}, {"_id": 0})
        ids = u["uids"] if u else []
    else:
        ids = uids(body.uid or "")
    if not ids:
        raise HTTPException(400, "That is not a badge number — scan the badge again")
    if len(ids[0]) == 8 and ids[0].startswith("08"):
        raise HTTPException(400, "This card or phone gives another number every time, so it can't be a badge. Use a plain NFC badge.")
    taken = await C.db().clock_badges.find_one({"uids": {"$in": ids}}, {"_id": 0, "staff_name": 1})
    if taken:
        raise HTTPException(409, f"This badge already belongs to {taken['staff_name']}")
    b = {"id": C.new_id(), "staff_id": who["id"], "staff_name": who["name"], "label": body.label.strip(), "uids": ids, "created_at": C.iso(_now()), "last_used": None}
    await C.db().clock_badges.insert_one(dict(b))
    await C.db().clock_unknown.delete_many({"uids": {"$in": ids}})
    await C.audit(admin, "clock.badge_added", who["email"], badge=_tail(ids[0]))
    return {"id": b["id"], "staff_name": b["staff_name"], "tail": _tail(ids[0])}


@router.delete("/badges/{bid}")
async def remove_badge(bid: str, request: Request):
    admin = await C.require_admin(request)
    b = await C.db().clock_badges.find_one({"id": bid}, {"_id": 0})
    if not b:
        raise HTTPException(404, "Not found")
    await C.db().clock_badges.delete_one({"id": bid})
    await C.audit(admin, "clock.badge_removed", b["staff_name"], badge=_tail(b["uids"][0]))
    return {"ok": True}


class DeviceIn(BaseModel):
    kind: str
    name: str = Field(min_length=2, max_length=60)
    reader: str = "both"          # a time clock: USB reader, the tablet's own NFC, or both


@router.post("/devices")
async def add_device(body: DeviceIn, request: Request):
    """A time clock (kiosk) or a tag for on the wall. The link with the token is shown once."""
    admin = await C.require_admin(request)
    if body.kind not in ("kiosk", "tag"):
        raise HTTPException(400, "Unknown kind")
    if body.reader not in READERS:
        raise HTTPException(400, "Unknown reader")
    tok = C.token(18)
    dev = {"id": C.new_id(), "kind": body.kind, "name": body.name.strip(), "created_at": C.iso(_now()), "last_used": None}
    if body.kind == "kiosk":
        dev["reader"] = body.reader
    await C.db().clock_devices.insert_one({**dev, "token_hash": C.sha256(tok.encode())})
    await C.audit(admin, f"clock.{body.kind}_added", dev["name"])
    # after the #: the token never reaches a server log
    return {**dev, "url": f"{C.PUBLIC_URL}/{'kiosk' if body.kind == 'kiosk' else 'clock/tap'}#{tok}"}


class ReaderIn(BaseModel):
    reader: str


@router.patch("/devices/{did}")
async def change_reader(did: str, body: ReaderIn, request: Request):
    """The time clock picks this up by itself within a minute."""
    admin = await C.require_admin(request)
    if body.reader not in READERS:
        raise HTTPException(400, "Unknown reader")
    dev = await C.db().clock_devices.find_one({"id": did, "kind": "kiosk"}, {"_id": 0})
    if not dev:
        raise HTTPException(404, "Not found")
    await C.db().clock_devices.update_one({"id": did}, {"$set": {"reader": body.reader}})
    await C.audit(admin, "clock.kiosk_reader", dev["name"], reader=body.reader)
    return {"ok": True}


@router.delete("/devices/{did}")
async def remove_device(did: str, request: Request):
    admin = await C.require_admin(request)
    dev = await C.db().clock_devices.find_one({"id": did}, {"_id": 0})
    if not dev:
        raise HTTPException(404, "Not found")
    await C.db().clock_devices.delete_one({"id": did})
    await C.audit(admin, f"clock.{dev['kind']}_removed", dev["name"])
    return {"ok": True}


# ── the time clock device itself (no staff session, only its own token) ───
async def _kiosk(request: Request) -> dict:
    scheme, _, tok = request.headers.get("authorization", "").partition(" ")
    dev = await C.db().clock_devices.find_one({"kind": "kiosk", "token_hash": C.sha256(tok.strip().encode())}, {"_id": 0}) if scheme == "Kiosk" and tok else None
    if not dev:
        raise HTTPException(401, "This time clock is not set up (anymore) — make a new link in Noxdock")
    return dev


@router.get("/kiosk")
async def kiosk(request: Request):
    dev = await _kiosk(request)
    return {"name": dev["name"], "reader": dev.get("reader") or "both", "on": (await ways())["badge"], "server_now": C.iso(_now())}


class ScanIn(BaseModel):
    uid: str = Field(max_length=80)
    take_break: bool = False


@router.post("/kiosk/scan")
async def scan(body: ScanIn, request: Request):
    dev = await _kiosk(request)
    await _allowed("badge")
    q = _unknown[dev["id"]]
    while q and q[0] < time.time() - 300:
        q.popleft()
    if len(q) >= UNKNOWN_LIMIT:
        raise HTTPException(429, "Too many unknown badges — wait 5 minutes")
    ids = uids(body.uid)
    if not ids:
        raise HTTPException(400, "Couldn't read that badge — try again")
    b = await C.db().clock_badges.find_one({"uids": {"$in": ids}}, {"_id": 0})
    if not b:
        q.append(time.time())
        await C.db().clock_unknown.delete_many({"$or": [{"uids": {"$in": ids}}, {"at": {"$lt": C.iso(_now() - timedelta(hours=24))}}]})
        await C.db().clock_unknown.insert_one({"id": C.new_id(), "uids": ids, "device": dev["name"], "at": C.iso(_now())})
        raise HTTPException(404, f"Unknown badge ({_tail(ids[0])}) — an admin can link it in Noxdock")
    staff = await C.db().staff.find_one({"id": b["staff_id"], "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "email": 1})
    if not staff:
        raise HTTPException(403, "This badge is blocked")
    r = await clock(staff, "tap_break" if body.take_break else "tap", "badge", dev["name"])
    return await _scanned(r, staff, b, dev)


async def _scanned(r: dict, staff: dict, b: dict, dev: dict) -> dict:
    if r["done"] == "fix":        # the badge was just here: this device may fill in that one shift, for a few minutes
        r["fix"]["token"] = C.make_jwt({"typ": "clock_fix", "sub": staff["id"], "entry": r["fix"]["id"], "badge": b["id"], "dev": dev["id"]}, 3)
    now = C.iso(_now())
    await C.db().clock_badges.update_one({"id": b["id"]}, {"$set": {"last_used": now}})
    await C.db().clock_devices.update_one({"id": dev["id"]}, {"$set": {"last_used": now}})
    return {**r, "name": staff["name"].split(" ")[0], "today": await _today(staff["id"])}


class KioskFixIn(FixIn):
    token: str = Field(max_length=1000)


@router.post("/kiosk/fix")
async def kiosk_fix(body: KioskFixIn, request: Request):
    """On the time clock, right after the badge: fill in when the previous shift ended, and clock in."""
    dev = await _kiosk(request)
    await _allowed("badge")
    try:
        t = C.read_jwt(body.token, "clock_fix")
    except HTTPException:
        t = {}
    b = await C.db().clock_badges.find_one({"id": t.get("badge") or "", "staff_id": t.get("sub")}, {"_id": 0}) if t.get("dev") == dev["id"] else None
    staff = await C.db().staff.find_one({"id": b["staff_id"], "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "email": 1}) if b else None
    if not staff:
        raise HTTPException(410, "That took too long. Hold your badge against the reader again")
    await fix(staff, t["entry"], body, "badge", dev["name"])
    return await _scanned(await clock(staff, "tap", "badge", dev["name"]), staff, b, dev)


async def indexes():
    d = C.db()
    await d.clock_entries.create_index("id", unique=True)
    await d.clock_entries.create_index([("staff_id", 1), ("start", -1)])
    await d.clock_entries.create_index([("open", 1), ("start", 1)])
    await d.clock_badges.create_index("uids", unique=True)
