"""Koodh Support staff: who works in Noxdock, their role, and their place in the queue.

A colleague is invited with a one-time link (48 hours); they choose a password and set up 2FA.
Presence: offline · available · busy · away, plus which channels they take (tickets, chat, calls).
"""
from datetime import timedelta
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C
from auth_routes import hash_password, strong_enough

router = APIRouter(prefix="/api", tags=["staff"])

ROLES = ("owner", "admin", "agent")
STATUSES = ("offline", "available", "busy", "away")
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


@router.patch("/staff/{staff_id}")
async def update_staff(staff_id: str, body: StaffUpdate, request: Request):
    admin = await C.require_admin(request)
    target = await C.db().staff.find_one({"id": staff_id})
    if not target:
        raise HTTPException(404, "Not found")
    if target["role"] == "owner" and admin["role"] != "owner":
        raise HTTPException(403, "Only an owner can change an owner")
    upd = {}
    if body.name is not None:
        upd["name"] = body.name.strip()
    if body.role is not None:
        if body.role not in ROLES or (body.role == "owner" and admin["role"] != "owner"):
            raise HTTPException(400, "Pick a valid role")
        upd["role"] = body.role
    if body.platforms is not None:
        upd["platforms"] = [p for p in body.platforms if isinstance(p, str)][:10]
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
        await C.db().staff.update_one({"id": staff_id}, {"$set": {"presence.status": "offline"}})
    await C.audit(admin, "staff.updated", target["email"], **{k: v for k, v in upd.items()})
    from realtime import hub
    await hub.presence_changed(staff_id)
    return {"ok": True}


@router.post("/staff/{staff_id}/reset-2fa")
async def reset_2fa(staff_id: str, request: Request):
    admin = await C.require_admin(request)
    target = await C.db().staff.find_one({"id": staff_id})
    if not target:
        raise HTTPException(404, "Not found")
    await C.db().staff.update_one({"id": staff_id}, {"$set": {"totp_enabled": False}, "$unset": {"totp_secret": "", "totp_pending": ""}})
    await C.db().sessions.update_many({"staff_id": staff_id}, {"$set": {"active": False}})
    await C.audit(admin, "staff.2fa_reset", target["email"])
    return {"ok": True}


class PresenceIn(BaseModel):
    status: Optional[str] = None
    tickets: Optional[bool] = None
    chat: Optional[bool] = None
    calls: Optional[bool] = None


@router.put("/me/presence")
async def set_presence(body: PresenceIn, request: Request):
    staff = await C.current_staff(request)
    cur = C.presence_of(staff)
    if body.status is not None:
        if body.status not in STATUSES:
            raise HTTPException(400, "Unknown status")
        if body.status != cur["status"]:
            cur["since"] = C.iso()
        cur["status"] = body.status
    for ch in ("tickets", "chat", "calls"):
        v = getattr(body, ch)
        if v is not None:
            cur[ch] = v
    await C.db().staff.update_one({"id": staff["id"]}, {"$set": {"presence": cur}})
    from realtime import hub
    await hub.presence_changed(staff["id"])
    return {"presence": cur}


@router.get("/me/sessions")
async def my_sessions(request: Request):
    staff = await C.current_staff(request)
    rows = await C.db().sessions.find({"staff_id": staff["id"], "active": True}, {"_id": 0, "sid": 1, "created_at": 1, "seen_at": 1, "ip": 1, "ua": 1}).to_list(50)
    for r in rows:
        r["current"] = r["sid"] == staff["sid"]
        r["sid"] = r["sid"][:6]
    return {"sessions": rows}


@router.get("/audit")
async def audit_log(request: Request, q: str = "", limit: int = 200):
    await C.require_admin(request)
    query = {}
    if q:
        import re
        rx = {"$regex": re.escape(q[:80]), "$options": "i"}
        query = {"$or": [{"action": rx}, {"target": rx}, {"actor": rx}]}
    rows = await C.db().audit.find(query, {"_id": 0}).sort("at", -1).to_list(min(max(limit, 1), 1000))
    return {"entries": rows}
