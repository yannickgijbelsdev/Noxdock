"""Calls between colleagues in Noxdock (audio, and screen sharing), 1-to-1, in the browser.

Noxdock only passes the connection set-up (offer/answer/candidates) between the two colleagues — over the
staff websocket, which is behind the VPN and the sign-in. Sound and screen go straight from browser to browser,
encrypted by WebRTC (DTLS-SRTP); with a TURN relay (TURN_URL) only when a firewall needs it.
Someone on Do not disturb is not rung; the caller hears that right away. Unanswered after 45 s: missed.
"""
import asyncio
import json
from typing import Optional

import core as C

RING_SECONDS = 45


async def _staff(sid: str) -> Optional[dict]:
    return await C.db().staff.find_one({"id": sid, "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "presence": 1, "avatar_hash": 1, "avatar_file": 1})


def _brief(c: dict) -> dict:
    return {k: c.get(k) for k in ("id", "from_id", "from_name", "to_id", "to_name", "status", "created_at", "answered_at")}


async def handle(hub, staff: dict, msg: dict):
    t = msg.get("t")
    cid = str(msg.get("call_id", ""))
    if t == "icall.start":
        to = await _staff(str(msg.get("to", "")))
        if not to or to["id"] == staff["id"]:
            return await hub.to_staff(staff["id"], {"t": "icall.failed", "reason": "That colleague doesn't exist"})
        if not hub.staff.get(to["id"]):
            return await hub.to_staff(staff["id"], {"t": "icall.failed", "reason": f"{to['name']} doesn't have Noxdock open"})
        if C.presence_of(to)["status"] == "dnd":
            return await hub.to_staff(staff["id"], {"t": "icall.failed", "reason": f"{to['name']} is on Do not disturb"})
        busy = await C.db().team_calls.find_one({"status": {"$in": ["ringing", "active"]},
                                                 "$or": [{"from_id": {"$in": [staff["id"], to["id"]]}}, {"to_id": {"$in": [staff["id"], to["id"]]}}]})
        if busy:
            return await hub.to_staff(staff["id"], {"t": "icall.failed", "reason": "One of you is already in a call"})
        call = {"id": C.new_id(), "from_id": staff["id"], "from_name": staff["name"], "to_id": to["id"], "to_name": to["name"],
                "status": "ringing", "created_at": C.iso(), "answered_at": None, "ended_at": None}
        await C.db().team_calls.insert_one(dict(call))
        ice = (await _ice())
        await hub.to_staff(staff["id"], {"t": "icall.calling", "call": _brief(call), "ice_servers": ice})
        await hub.to_staff(to["id"], {"t": "icall.ringing", "call": _brief(call), "ice_servers": ice})
        asyncio.get_event_loop().create_task(_timeout(hub, call["id"]))
        return
    call = await C.db().team_calls.find_one({"id": cid}, {"_id": 0})
    if not call or staff["id"] not in (call["from_id"], call["to_id"]):
        return
    other = call["to_id"] if staff["id"] == call["from_id"] else call["from_id"]
    if t == "icall.accept" and call["status"] == "ringing" and staff["id"] == call["to_id"]:
        r = await C.db().team_calls.update_one({"id": cid, "status": "ringing"}, {"$set": {"status": "active", "answered_at": C.iso()}})
        if r.modified_count:
            call.update(status="active", answered_at=C.iso())
            await hub.to_staff(call["from_id"], {"t": "icall.accepted", "call": _brief(call)})
            await hub.to_staff(call["to_id"], {"t": "icall.accepted", "call": _brief(call)})   # stops the ring in other tabs
            await hub.to_all_staff(await hub.queue_snapshot())
    elif t == "icall.signal" and call["status"] in ("ringing", "active"):
        data = msg.get("data")
        if isinstance(data, dict) and len(json.dumps(data)) <= 60000:
            await hub.to_staff(other, {"t": "icall.signal", "call_id": cid, "data": data})
    elif t == "icall.share" and call["status"] == "active":
        await hub.to_staff(other, {"t": "icall.share", "call_id": cid, "on": bool(msg.get("on"))})
    elif t in ("icall.end", "icall.decline") and call["status"] in ("ringing", "active"):
        status = "declined" if t == "icall.decline" and call["status"] == "ringing" else "ended"
        await _end(hub, call, status, by=staff["name"])


async def _end(hub, call: dict, status: str, by: str = ""):
    r = await C.db().team_calls.update_one({"id": call["id"], "status": {"$in": ["ringing", "active"]}},
                                          {"$set": {"status": status, "ended_at": C.iso(), "ended_by": by}})
    if not r.modified_count:
        return
    msg = {"t": "icall.ended", "call_id": call["id"], "status": status, "by": by}
    await hub.to_staff(call["from_id"], msg)
    await hub.to_staff(call["to_id"], msg)
    await hub.to_all_staff(await hub.queue_snapshot())


async def _timeout(hub, cid: str):
    await asyncio.sleep(RING_SECONDS)
    call = await C.db().team_calls.find_one({"id": cid, "status": "ringing"}, {"_id": 0})
    if call:
        await _end(hub, call, "missed")


async def _ice() -> list:
    from realtime import ring_settings
    return (await ring_settings())["ice_servers"]


async def active_ids() -> set:
    rows = await C.db().team_calls.find({"status": "active"}, {"_id": 0, "from_id": 1, "to_id": 1}).to_list(200)
    return {x for r in rows for x in (r["from_id"], r["to_id"])}


async def drop(hub, staff_id: str):
    """A colleague closed their last Noxdock tab: their calls end."""
    for call in await C.db().team_calls.find({"status": {"$in": ["ringing", "active"]},
                                              "$or": [{"from_id": staff_id}, {"to_id": staff_id}]}, {"_id": 0}).to_list(10):
        await _end(hub, call, "ended", by="(connection lost)")
