"""Koodh Support staff: who works in Noxdock, their role, and their place in the queue.

A colleague is invited with a one-time link (48 hours); they choose a password and set up 2FA.
Presence: the same statuses as Clara (online · away · focus · do not disturb), which channels they take
(tickets, chat, calls), and in focus what still comes through. It follows them to every linked platform (sync.py).
"""
from datetime import timedelta
from typing import Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C
from auth_routes import hash_password, strong_enough
from integrations import KNOWN as KNOWN_PLATFORMS

router = APIRouter(prefix="/api", tags=["staff"])

ROLES = ("owner", "admin", "agent")
COLORS = ["#7380b6", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6"]


@router.get("/staff")
async def list_staff(request: Request):
    await C.current_staff(request)
    rows = await C.db().staff.find({}, {"_id": 0, "password_hash": 0, "totp_secret": 0, "totp_pending": 0}).sort("name", 1).to_list(500)
    return {"staff": [C.public_staff(s) for s in rows]}


class InviteIn(BaseModel):
    email: str = Field(..., max_length=200)
    name: str = Field(..., min_length=2, max_length=80)
    role: str = "agent"


@router.post("/staff/invite")
async def invite(body: InviteIn, request: Request):
    admin = await C.require_admin(request)
    if body.role not in ROLES or (body.role == "owner" and admin["role"] != "owner"):
        raise HTTPException(400, "Pick a valid role")
    email = body.email.strip().lower()
    if "@" not in email:
        raise HTTPException(400, "Not an email address")
    if await C.db().staff.find_one({"email": email}):
        raise HTTPException(409, "There is already an account with that email")
    n = await C.db().staff.count_documents({})
    invite_token = C.token(24)
    staff = {"id": C.new_id(), "email": email, "name": body.name.strip(), "role": body.role, "password_hash": "",
             "totp_enabled": False, "created_at": C.iso(), "avatar_color": COLORS[n % len(COLORS)],
             "invite": {"hash": C.sha256(invite_token.encode()), "expires_at": C.iso(C.now() + timedelta(hours=48)), "by": admin["id"]}}
    await C.db().staff.insert_one(staff)
    await C.audit(admin, "staff.invited", email, role=body.role)
    return {"id": staff["id"], "invite_url": f"{C.PUBLIC_URL}/invite/{invite_token}", "expires_in_hours": 48}


class AcceptIn(BaseModel):
    token: str
    password: str = Field(..., max_length=200)


@router.post("/staff/invite/accept")
async def accept_invite(body: AcceptIn):
    staff = await C.db().staff.find_one({"invite.hash": C.sha256(body.token.encode())})
    if not staff or staff["invite"]["expires_at"] < C.iso():
        raise HTTPException(410, "This invite link is no longer valid — ask for a new one")
    strong_enough(body.password)
    await C.db().staff.update_one({"id": staff["id"]}, {"$set": {"password_hash": hash_password(body.password)}, "$unset": {"invite": ""}})
    await C.audit(staff, "staff.invite_accepted", staff["email"])
    return {"ok": True, "email": staff["email"]}


class StaffUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=80)
    role: Optional[str] = None
    disabled: Optional[bool] = None
    platforms: Optional[List[str]] = None   # which platforms' customers this colleague serves ([] = all)
    links: Optional[Dict[str, str]] = None  # their own account on each platform: {platform: email}
    dev_mode: Optional[bool] = None         # Clara's dev mode for their linked accounts
    calendar_email: Optional[str] = Field(None, max_length=254)   # Outlook calendar (empty: their Noxdock address)
    calendar_off: Optional[bool] = None
    pages: Optional[List[str]] = None       # which pages this colleague may open (admins always see everything)
    pages_default: Optional[bool] = None    # back to the default: every page


@router.patch("/staff/{staff_id}")
async def update_staff(staff_id: str, body: StaffUpdate, request: Request):
    admin = await C.require_admin(request)
    target = await C.db().staff.find_one({"id": staff_id})
    if not target:
        raise HTTPException(404, "Not found")
    if target["role"] == "owner" and admin["role"] != "owner" and not C.is_manager(admin):
        raise HTTPException(403, "Only an owner can change an owner")
    if C.is_manager(target) and (body.disabled or (body.role and body.role != "owner")):
        raise HTTPException(403, "The Manager account always stays owner and can't be blocked")
    if C.is_manager(target) and not C.is_manager(admin) and (body.links is not None or body.dev_mode is not None or body.platforms is not None
                                                             or body.calendar_email is not None or body.calendar_off is not None):
        raise HTTPException(403, "Only the Manager changes the Manager account")
    upd = {}
    if body.name is not None:
        upd["name"] = body.name.strip()
    if body.role is not None:
        if body.role not in ROLES or (body.role == "owner" and admin["role"] != "owner"):
            raise HTTPException(400, "Pick a valid role")
        upd["role"] = body.role
    if body.platforms is not None:
        upd["platforms"] = [p for p in body.platforms if isinstance(p, str)][:10]
    removed = []
    if body.links is not None:
        import sync
        known = {p["id"] for p in await C.db().platforms.find({}, {"_id": 0, "id": 1}).to_list(20)} | set(KNOWN_PLATFORMS)
        links = sync.clean_links(body.links, known)
        for pid, email in links.items():
            other = await C.db().staff.find_one({f"links.{pid}": email, "id": {"$ne": staff_id}}, {"_id": 0, "name": 1})
            if other:
                raise HTTPException(400, f"{email} is already linked to {other['name']}")
        removed = [(pid, e) for pid, e in (target.get("links") or {}).items() if links.get(pid) != e]
        upd["links"] = links
        # taken away on purpose: the sync doesn't link the account with the same address again
        off = (set(target.get("links_off") or []) | {pid for pid in (target.get("links") or {}) if pid not in links}) - set(links)
        upd["links_off"] = sorted(off)
    if body.dev_mode is not None:
        upd["dev_mode"] = body.dev_mode
    if body.calendar_email is not None:
        import sync
        ce = body.calendar_email.strip().lower()
        if ce and not sync.EMAIL.match(ce):
            raise HTTPException(400, f"That is not an email address: {ce}")
        upd["calendar_email"] = ce or None
    if body.calendar_off is not None:
        upd["calendar_off"] = body.calendar_off
    if body.pages_default:
        upd["pages"] = None
    elif body.pages is not None:
        unknown = [p for p in body.pages if p not in C.PAGES]
        if unknown:
            raise HTTPException(400, f"Unknown page: {', '.join(unknown)}")
        upd["pages"] = [p for p in C.PAGES if p in body.pages]
    if body.disabled is not None:
        if staff_id == admin["id"]:
            raise HTTPException(400, "You cannot block yourself")
        upd["disabled"] = body.disabled
    if upd.get("role") != "owner" and target["role"] == "owner" and "role" in upd:
        if await C.db().staff.count_documents({"role": "owner", "disabled": {"$ne": True}}) <= 1:
            raise HTTPException(400, "Noxdock needs at least one owner")
    await C.db().staff.update_one({"id": staff_id}, {"$set": upd})
    if upd.get("disabled"):
        await C.db().sessions.update_many({"staff_id": staff_id}, {"$set": {"active": False}})
    await C.audit(admin, "staff.updated", target["email"], **{k: v for k, v in upd.items()})
    from realtime import hub
    await hub.presence_changed(staff_id)
    if "pages" in upd or "role" in upd:  # their menu changes right away, without signing in again
        fresh = await C.db().staff.find_one({"id": staff_id}, {"_id": 0})
        await hub.to_staff(staff_id, {"t": "me.pages", "pages": C.pages_of(fresh)})
    if {"links", "dev_mode", "disabled", "name"} & set(upd):
        import sync
        sync.push_later([staff_id], removed=removed)
    return {"ok": True}


@router.post("/staff/{staff_id}/reset-2fa")
async def reset_2fa(staff_id: str, request: Request):
    admin = await C.require_admin(request)
    target = await C.db().staff.find_one({"id": staff_id})
    if not target:
        raise HTTPException(404, "Not found")
    if C.is_manager(target) and not C.is_manager(admin):
        raise HTTPException(403, "Only the Manager can reset the Manager's 2FA")
    if target.get("role") == "owner" and admin.get("role") != "owner":
        raise HTTPException(403, "Only an owner can reset an owner's 2FA")
    await C.db().staff.update_one({"id": staff_id}, {"$set": {"totp_enabled": False}, "$unset": {"totp_secret": "", "totp_pending": ""}})
    await C.db().sessions.update_many({"staff_id": staff_id}, {"$set": {"active": False}})
    await C.audit(admin, "staff.2fa_reset", target["email"])
    return {"ok": True}


class PresenceIn(BaseModel):
    status: Optional[str] = None
    tickets: Optional[bool] = None
    chat: Optional[bool] = None
    calls: Optional[bool] = None
    focus_minutes: Optional[int] = Field(None, ge=5, le=24 * 60)   # empty with focus: until you turn it off
    focus: Optional[Dict[str, bool]] = None                          # in focus: which channels still come through


@router.put("/me/presence")
async def set_presence(body: PresenceIn, request: Request):
    staff = await C.current_staff(request)
    cur = C.presence_of(staff)
    before = cur["status"]
    if body.status is not None:
        if body.status not in C.STATUSES:
            raise HTTPException(400, "Unknown status")
        if body.status != cur["status"]:
            cur["since"] = C.iso()
        cur["status"] = body.status
        if body.status == "focus":
            cur["focus"]["until"] = C.iso(C.now() + timedelta(minutes=body.focus_minutes)) if body.focus_minutes else None
        else:
            cur["focus"]["until"] = None
    for ch in C.CHANNELS:
        v = getattr(body, ch)
        if v is not None:
            cur[ch] = v
        if body.focus and isinstance(body.focus.get(ch), bool):
            cur["focus"][ch] = body.focus[ch]
    await C.db().staff.update_one({"id": staff["id"]}, {"$set": {"presence": cur}})
    from realtime import hub
    await hub.presence_changed(staff["id"])
    if body.status is not None or before != cur["status"]:
        import sync
        sync.push_later([staff["id"]])
    return {"presence": C.presence_of({**staff, "presence": cur})}


@router.get("/audit")
async def audit_log(request: Request, q: str = "", limit: int = 300):
    """Everything that touched a customer, a right, a secret or a setting — newest first. Admins only."""
    await C.require_admin(request)
    import re as _re
    query = {}
    if q:
        rx = {"$regex": _re.escape(q[:80]), "$options": "i"}
        query["$or"] = [{"actor": rx}, {"action": rx}, {"target": rx}]
    rows = await C.db().audit.find(query, {"_id": 0}).sort("at", -1).to_list(max(1, min(limit, 1000)))
    return {"entries": rows}
