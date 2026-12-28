"""Your Noxdock account on every platform: status (with focus) and dev mode follow you everywhere.

Noxdock is the source. Each colleague can be linked to an account on Clara, Clara Campaigns, Clara Frames and VDC
(staff.links = {platform: email}). Noxdock pushes to each platform:

    POST {base_url}/api/noxdock/sync
    Authorization: Noxdock noxdock:<unix ts>:<HMAC-SHA256(platform secret, ts\\nPOST\\n/api/noxdock/sync\\nsha256(body))>
    {"full": bool, "staff": [{"email", "name", "linked", "status", "since", "focus_until", "dev_mode"}]}

— whenever a status, link or dev-mode setting changes, and every 10 minutes for everyone (full=true:
linked accounts that are not in the list are no longer linked).

The full round also asks, with "lookup": [emails], which colleagues without a link have an ADMIN account there with
the same address. The platform answers "found": [emails] and Noxdock links them: such accounts can only sign in
through Noxdock, so nobody has to be linked by hand first. A link an admin took away (links_off) is not made again.

When a linked person changes their status on a platform, the platform tells Noxdock with a signed
POST /api/integrations/presence; Noxdock stores it and passes it on to the other platforms.
"""
import asyncio
import json
import logging
import os
import re
import time
from typing import Optional

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C


def _psecret(p):
    from integrations import platform_secret
    return platform_secret(p)

router = APIRouter(prefix="/api", tags=["sync"])
logger = logging.getLogger("noxdock.sync")
SYNC_PATH = "/api/noxdock/sync"
EVERY = 600
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,24}$")


def entry(s: dict, pid: str) -> dict:
    p = C.presence_of(s)
    return {"email": (s.get("links") or {}).get(pid, ""), "name": s.get("name", ""), "linked": not s.get("disabled"),
            "status": p["status"], "since": p.get("since"), "focus_until": p["focus"].get("until") if p["status"] == "focus" else None,
            "dev_mode": bool(s.get("dev_mode")) and not s.get("disabled"),
            "avatar_hash": s.get("avatar_hash") if s.get("avatar_file") else None}


async def _post(p: dict, payload: dict, answer: Optional[dict] = None) -> Optional[str]:
    """Send one sync to one platform. Returns an error text, or None when it worked (answer gets what it said)."""
    from integrations import sign
    # Server-to-server address: SYNC_URL_<PLATFORM> (e.g. SYNC_URL_VDC=http://vdc-backend:8001 — a container on the
    # same Docker host, for platforms behind the VPN/Cloudflare Access), else the platform's public web address.
    base = (C.env(f"SYNC_URL_{p['id'].upper()}") or p.get("base_url") or "").rstrip("/")
    host = (re.match(r"^https?://([^/:]+)", base) or [None, ""])[1]
    if not (base.startswith("https://") or (base.startswith("http://") and (host in ("localhost", "127.0.0.1") or "." not in host))):
        return "This platform has no web address"
    body = json.dumps(payload, default=str).encode()
    ts = int(time.time())
    auth = f"Noxdock noxdock:{ts}:{sign(_psecret(p), ts, 'POST', SYNC_PATH, body)}"
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
            r = await client.post(base + SYNC_PATH, content=body, headers={"Authorization": auth, "Content-Type": "application/json"})
        err = None if r.status_code == 200 else (
            "The platform doesn't know Noxdock yet (NOXDOCK_URL/NOXDOCK_SECRET not set)" if r.status_code in (404, 503)
            else "The platform did not accept the signature — check the secret" if r.status_code == 401 else f"HTTP {r.status_code}")
        if err is None and answer is not None:
            try:
                answer.update(r.json())
            except ValueError:
                pass
    except httpx.HTTPError as e:
        err = f"Not reachable ({type(e).__name__})"
    await C.db().platforms.update_one({"id": p["id"]}, {"$set": {"last_sync_at": C.iso(), "last_sync_error": err}})
    return err


async def push(staff_ids: Optional[list] = None, *, skip: str = "", removed: Optional[list] = None, full: bool = False) -> dict:
    """Send the current state of these colleagues (or everyone) to every platform they are linked to.
    removed: [(platform, email)] for links that were just taken away."""
    q = {} if staff_ids is None else {"id": {"$in": staff_ids}}
    staff = await C.db().staff.find(q, {"_id": 0, "password_hash": 0, "totp_secret": 0, "totp_pending": 0}).to_list(500)
    out = {}
    for p in await C.db().platforms.find({"enabled": {"$ne": False}}, {"_id": 0}).to_list(20):
        if p["id"] == skip:
            continue
        rows = [entry(s, p["id"]) for s in staff if (s.get("links") or {}).get(p["id"])]
        rows += [{"email": e, "linked": False, "dev_mode": False} for pid, e in (removed or []) if pid == p["id"]]
        if not rows and not full:
            continue
        ask = lookup(staff, p["id"]) if full and staff_ids is None else []
        answer: dict = {}
        out[p["id"]] = await _post(p, {"full": full, "staff": rows, **({"lookup": ask} if ask else {})}, answer)
        if ask:
            await link_found(p["id"], ask, answer.get("found"))
    return out


def lookup(staff: list, pid: str) -> list:
    """The addresses to ask this platform about: colleagues who can sign in here and have no link there."""
    from integrations import APP_LOGIN
    if pid not in APP_LOGIN:
        return []
    return [s["email"].lower() for s in staff if s.get("email") and not s.get("disabled") and not (s.get("links") or {}).get(pid)
            and pid not in (s.get("links_off") or [])]


async def link_found(pid: str, asked: list, found) -> int:
    """Link colleagues to the admin account with their own address. Only addresses we asked about."""
    n = 0
    for email in {str(e).strip().lower() for e in (found if isinstance(found, list) else [])} & set(asked):
        if await C.db().staff.find_one({f"links.{pid}": email}, {"_id": 1}):
            continue
        s = await C.db().staff.find_one({"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}, "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1})
        if not s:
            continue
        await C.db().staff.update_one({"id": s["id"]}, {"$set": {f"links.{pid}": email}})
        await C.audit({"id": s["id"], "name": s.get("name")}, "staff.linked", email, platform=pid, how="same address")
        push_later([s["id"]])
        n += 1
    return n


def push_later(staff_ids: Optional[list] = None, **kw):
    """Don't keep the person waiting for the platforms."""
    async def run():
        try:
            await push(staff_ids, **kw)
        except Exception:  # noqa: BLE001
            logger.exception("sync failed")
    asyncio.get_event_loop().create_task(run())


async def loop():
    await asyncio.sleep(30)
    while True:
        try:
            await push(full=True)
        except Exception:  # noqa: BLE001
            logger.exception("sync loop")
        await asyncio.sleep(EVERY)


def start_loop():
    if os.environ.get("NOXDOCK_SYNC_LOOP", "1") != "0":
        asyncio.get_event_loop().create_task(loop())


# ── from the platforms ────────────────────────────────────────────────────
class PresenceIn(BaseModel):
    email: str = Field(max_length=254)
    status: str
    focus_until: Optional[str] = Field(None, max_length=40)


async def staff_for(pid: str, email: str) -> Optional[dict]:
    email = (email or "").strip().lower()
    if not email:
        return None
    return await C.db().staff.find_one({f"links.{pid}": email, "disabled": {"$ne": True}}, {"_id": 0, "password_hash": 0, "totp_secret": 0})


@router.post("/integrations/presence")
async def presence_from_platform(body: PresenceIn, request: Request):
    from integrations import platform_from_request
    p = await platform_from_request(request)
    if body.status not in C.STATUSES:
        raise HTTPException(400, "Unknown status")
    s = await staff_for(p["id"], body.email)
    if not s:
        return {"linked": False}
    cur = C.presence_of(s)
    if body.status != cur["status"]:
        cur["since"] = C.iso()
    cur["status"] = body.status
    cur["focus"]["until"] = body.focus_until if body.status == "focus" else None
    await C.db().staff.update_one({"id": s["id"]}, {"$set": {"presence": cur}})
    await C.audit({"id": s["id"], "name": s.get("name")}, "presence.changed", body.status, via=p["id"])
    from realtime import hub
    await hub.presence_changed(s["id"])
    push_later([s["id"]], skip=p["id"])
    return {"linked": True, "status": C.presence_of({**s, "presence": cur})["status"]}


@router.get("/integrations/staff")
async def staff_lookup(email: str, request: Request):
    """A platform asks: is this one of its accounts linked to a Noxdock colleague? (e.g. right after sign-in)"""
    from integrations import platform_from_request
    p = await platform_from_request(request)
    s = await staff_for(p["id"], email)
    return entry(s, p["id"]) if s else {"email": email, "linked": False, "dev_mode": False}


@router.post("/platforms/{pid}/sync")
async def sync_now(pid: str, request: Request):
    admin = await C.require_admin(request)
    if not await C.db().platforms.find_one({"id": pid}):
        raise HTTPException(404, "Not found")
    staff = await C.db().staff.find({f"links.{pid}": {"$exists": True}}, {"_id": 0, "id": 1}).to_list(500)
    p = await C.db().platforms.find_one({"id": pid}, {"_id": 0})
    rows = [entry(s, pid) for s in await C.db().staff.find({"id": {"$in": [x["id"] for x in staff]}}, {"_id": 0}).to_list(500)]
    err = await _post(p, {"full": True, "staff": rows})
    await C.audit(admin, "platform.synced", pid, error=err)
    return {"ok": err is None, "error": err, "linked": len(rows)}


def clean_links(links: dict, known: set) -> dict:
    out = {}
    for pid, email in (links or {}).items():
        email = str(email or "").strip().lower()
        if pid not in known or not email:
            continue
        if not EMAIL.match(email):
            raise HTTPException(400, f"That is not an email address: {email}")
        out[pid] = email
    return out



# ── the Koodh Support Queue bar, on every platform and in Noxdock ─────────
ACTIVE = ["open", "in_progress", "waiting"]
TICKET_FIELDS = {"_id": 0, "id": 1, "number": 1, "subject": 1, "status": 1, "priority": 1, "platform": 1, "platform_name": 1,
                 "tenant_name": 1, "customer_name": 1, "account": 1, "assigned_to": 1, "assigned_name": 1, "unread_staff": 1, "updated_at": 1, "created_at": 1}


async def queue_bar(staff: dict) -> dict:
    """What the bar shows: your status and time in it, open tickets (waiting for a reply first), yours,
    chats waiting and calls ringing, and the colleagues who are on."""
    from realtime import hub
    import clock
    p = C.presence_of(staff)
    d = C.db()
    shift = await clock.current(staff["id"])
    # the queue runs from clocking in, or from your last change of status during this shift
    since = max(p.get("since") or "", shift["start"]) if shift else p.get("since")
    see_tickets, see_live = C.can(staff, "tickets"), C.can(staff, "live")
    tickets = await d.tickets.find({"status": {"$in": ACTIVE}}, TICKET_FIELDS).sort([("unread_staff", -1), ("updated_at", -1)]).to_list(30) if see_tickets else []
    colleagues = []
    for s in await d.staff.find({"disabled": {"$ne": True}, "id": {"$ne": staff["id"]}}, {"_id": 0, "id": 1, "name": 1, "avatar_color": 1, "presence": 1,
                                                                                         "avatar_file": 1, "avatar_hash": 1}).to_list(100):
        sp = C.presence_of(s)
        colleagues.append({"id": s["id"], "name": s.get("name", ""), "avatar_color": s.get("avatar_color"), "status": sp["status"],
                           "avatar": f"/api/avatar/{s['id']}?v={s['avatar_hash']}" if s.get("avatar_file") and s.get("avatar_hash") else None,
                           "since": sp.get("since"), "connected": bool(hub.staff.get(s["id"]))})
    return {
        "me": {"id": staff["id"], "name": staff.get("name", ""), "status": p["status"], "since": since,
               "focus_until": p["focus"].get("until") if p["status"] == "focus" else None,
               "takes": [ch for ch in C.CHANNELS if C.takes(p, ch)]},
        "stats": {"open": await d.tickets.count_documents({"status": {"$in": ACTIVE}}) if see_tickets else 0,
                  "waiting": await d.tickets.count_documents({"status": {"$in": ACTIVE}, "unread_staff": True}) if see_tickets else 0,
                  "unassigned": await d.tickets.count_documents({"status": {"$in": ACTIVE}, "assigned_to": None}) if see_tickets else 0,
                  "mine": await d.tickets.count_documents({"status": {"$in": ACTIVE}, "assigned_to": staff["id"]}) if see_tickets else 0,
                  "chats": await d.chats.count_documents({"status": "waiting"}) if see_live else 0,
                  "calls": await d.calls.count_documents({"status": "ringing"}) if see_live else 0},
        "pages": C.pages_of(staff),
        "tickets": tickets,
        "colleagues": colleagues,
        "noxdock_url": C.PUBLIC_URL,
    }


class QueueIn(BaseModel):
    email: str = Field(max_length=254)


@router.post("/integrations/queue")
async def queue_for_platform(body: QueueIn, request: Request):
    """A platform asks for the bar of one of its accounts — only when that account is linked to a colleague."""
    from integrations import platform_from_request
    p = await platform_from_request(request)
    s = await staff_for(p["id"], body.email)
    if not s:
        return {"linked": False}
    import clock
    if not await clock.clocked_in(s["id"]):
        return {"linked": True, "clocked_in": False}      # no "me": the platforms then show no bar
    return {"linked": True, "clocked_in": True, **await queue_bar(s)}


@router.get("/queue-bar")
async def my_queue_bar(request: Request):
    return await queue_bar(await C.current_staff(request))
