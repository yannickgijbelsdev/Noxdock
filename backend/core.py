"""Noxdock core: database, settings, time/ids, encryption, sessions and the audit log.

Noxdock is Koodh Support's own platform. Staff use it only over KOODH AUTH VPN (Traefik
puts a secret gateway header on those requests); Clara, Clara Campaigns and VDC reach a
small public part of it with keys of their own (see integrations.py and widget.py).
"""
import hashlib
import hmac
import logging
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt
from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, Request
from motor.motor_asyncio import AsyncIOMotorClient

logger = logging.getLogger("noxdock")

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
_state = {"db": client[os.environ.get("DB_NAME", "noxdock")]}


def db():
    return _state["db"]


def set_db(database):  # tests
    _state["db"] = database


def env(name: str, default: str = "") -> str:
    """Noxdock's own settings are all called NOXDOCK_<name>. VDC injects its global secrets into every app
    (Clara's JWT_SECRET among them), so Noxdock never reads an unprefixed name."""
    return (os.environ.get(f"NOXDOCK_{name}") or default).strip()


JWT_SECRET = env("JWT_SECRET")
if len(JWT_SECRET) < 32:
    raise RuntimeError("NOXDOCK_JWT_SECRET must be set (at least 32 characters)")
try:
    _fernet = Fernet(env("ENCRYPTION_KEY").encode())
except ValueError:
    raise RuntimeError("NOXDOCK_ENCRYPTION_KEY must be set to a Fernet key (Fernet.generate_key())")
GATEWAY_SECRET = env("GATEWAY_SECRET")      # set by Traefik on VPN requests
# Without GATEWAY_SECRET nothing for staff is reachable (fail closed). Only a local preview may switch the VPN check
# off, explicitly, with NOXDOCK_NO_VPN=1 — never set that on a server.
NO_VPN = os.environ.get("NOXDOCK_NO_VPN") == "1"


def through_vpn(headers) -> bool:
    if NO_VPN:
        return True
    return bool(GATEWAY_SECRET) and same(headers.get("x-noxdock-gateway", ""), GATEWAY_SECRET)
PUBLIC_URL = env("PUBLIC_URL", "https://noxdock.com").rstrip("/")
SESSION_HOURS = 12
COOKIE = "nx_session"


def now() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: Optional[datetime] = None) -> str:
    return (dt or now()).isoformat()


def new_id(n: int = 12) -> str:
    return uuid.uuid4().hex[:n]


def encrypt(value: str) -> str:
    return _fernet.encrypt(value.encode()).decode() if value else ""


def decrypt(value: str) -> str:
    if not value:
        return ""
    try:
        return _fernet.decrypt(value.encode()).decode()
    except InvalidToken:
        return ""


def same(a: str, b: str) -> bool:
    return bool(a) and bool(b) and hmac.compare_digest(a.encode(), b.encode())


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


# ── staff sessions ────────────────────────────────────────────────────────
def make_jwt(claims: dict, minutes: int) -> str:
    return jwt.encode({**claims, "iat": int(now().timestamp()), "exp": now() + timedelta(minutes=minutes)}, JWT_SECRET, "HS256")


def read_jwt(value: str, typ: str) -> dict:
    try:
        claims = jwt.decode(value or "", JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Not signed in")
    if claims.get("typ") != typ:
        raise HTTPException(401, "Not signed in")
    return claims


async def staff_from_session(raw: str) -> dict:
    claims = read_jwt(raw, "session")
    sess = await db().sessions.find_one({"sid": claims.get("sid"), "active": True})
    if not sess:
        raise HTTPException(401, "Your session ended — sign in again")
    staff = await db().staff.find_one({"id": claims.get("sub"), "disabled": {"$ne": True}}, {"_id": 0, "password_hash": 0, "totp_secret": 0})
    if not staff:
        raise HTTPException(401, "Not signed in")
    staff["sid"] = claims["sid"]
    if sess.get("seen_at", "") < iso(now() - timedelta(minutes=5)):
        await db().sessions.update_one({"sid": claims["sid"]}, {"$set": {"seen_at": iso()}})
    return staff


# Nobody works in Noxdock, or looks something up in it, without being clocked in. Always open: signing in and out, and
# clocking in itself. Admins can also always open the time clock's own pages (hours, corrections, badges, settings):
# if clocking in ever doesn't work anymore, that is where it is put right.
_CLOCK_FREE = re.compile(r"^/api/(auth/.+|clock/(me|me/fix|tap))$")
_CLOCK_ADMIN = re.compile(r"^/api/(clock/.+|staff|avatar/[^/]+)$")


async def current_staff(request: Request) -> dict:
    staff = await staff_from_session(request.cookies.get(COOKIE, ""))
    path = request.scope["path"]
    if _CLOCK_FREE.match(path) or (is_admin(staff) and _CLOCK_ADMIN.match(path) and (path.startswith("/api/clock/") or request.method == "GET")):
        return staff
    import clock
    if not await clock.clocked_in(staff["id"]):
        raise HTTPException(403, "Clock in first", headers={"X-Noxdock-Clock": "out"})
    return staff


# The Manager account: always owner, can always do everything, and nobody else can demote, block or reset it.
MANAGER_EMAIL = env("MANAGER_EMAIL", "yannick.gijbels@koodh.com").lower()


def is_manager(s: dict) -> bool:
    return bool(s) and (s.get("email") or "").lower() == MANAGER_EMAIL


async def require_admin(request: Request) -> dict:
    staff = await current_staff(request)
    if is_manager(staff):
        return staff
    if staff.get("role") not in ("owner", "admin"):
        raise HTTPException(403, "Noxdock admins only")
    return staff


# Pages a colleague can be given or refused. Queue (the dashboard) is always there; the admin pages
# (staff, platforms, audit, settings) stay with admins. Admins and the Manager always see everything.
PAGES = ("tickets", "orders", "live", "tasks", "agent", "flows", "vault", "customers", "billing", "announcements")
ADMIN_PAGES = ("staff", "platforms", "audit", "settings")


def is_admin(s: dict) -> bool:
    return is_manager(s) or s.get("role") in ("owner", "admin")


def pages_of(s: dict) -> list:
    if is_admin(s):
        return ["queue", *PAGES, *ADMIN_PAGES]
    chosen = s.get("pages")
    return ["queue", *(PAGES if chosen is None else [p for p in PAGES if p in chosen])]


def can(s: dict, page: str) -> bool:
    return page in pages_of(s)


async def require_page(request: Request, *pages: str) -> dict:
    """Signed in and allowed on at least one of these pages."""
    staff = await current_staff(request)
    if not any(can(staff, p) for p in pages):
        raise HTTPException(403, "You don't have access to this page")
    return staff


async def require_manager(request: Request) -> dict:
    """Manager settings (Microsoft 365, Odoo connection, Claude, connectors): only the Manager account."""
    staff = await current_staff(request)
    if not is_manager(staff):
        raise HTTPException(403, "Only the Manager can open these settings")
    return staff


def public_staff(s: dict) -> dict:
    return {"id": s["id"], "name": s.get("name", ""), "email": s.get("email", ""), "role": s.get("role", "agent"),
            "avatar_color": s.get("avatar_color", "#7380b6"), "presence": presence_of(s), "disabled": bool(s.get("disabled")),
            "totp_enabled": bool(s.get("totp_enabled")), "created_at": s.get("created_at"),
            "platforms": s.get("platforms") or [], "links": s.get("links") or {}, "dev_mode": bool(s.get("dev_mode")),
            "manager": is_manager(s), "pages": pages_of(s), "pages_custom": s.get("pages") is not None and not is_admin(s),
            "avatar": f"/api/avatar/{s['id']}?v={s['avatar_hash']}" if s.get("avatar_file") and s.get("avatar_hash") else None, "calendar_email": s.get("calendar_email") or "", "calendar_off": bool(s.get("calendar_off"))}


# Same statuses as Clara: what you choose. "In a call" and "Signed in, not active" go on top automatically,
# and you are offline when Noxdock isn't open anywhere.
STATUSES = ("online", "away", "focus", "dnd")
_OLD_STATUS = {"available": "online", "busy": "dnd", "offline": "away"}
CHANNELS = ("tickets", "chat", "calls")
DEFAULT_PRESENCE = {"status": "online", "tickets": True, "chat": True, "calls": True, "since": None,
                    "focus": {"until": None, "tickets": False, "chat": False, "calls": False}}


def presence_of(s: dict) -> dict:
    p = {**DEFAULT_PRESENCE, **(s.get("presence") or {})}
    p["focus"] = {**DEFAULT_PRESENCE["focus"], **(p.get("focus") or {})}
    p["status"] = _OLD_STATUS.get(p["status"], p["status"])
    if p["status"] not in STATUSES:
        p["status"] = "online"
    if p["status"] == "focus" and p["focus"].get("until") and p["focus"]["until"] <= iso():
        p["status"] = "online"          # focus time is up
    return p


def takes(p: dict, channel: str) -> bool:
    """Does this colleague take new work on this channel right now? Online: the channels they turned on.
    Focus: only what they let through. Away and Do not disturb: nothing new."""
    if p["status"] == "online":
        return p.get(channel) is not False
    if p["status"] == "focus":
        return bool(p["focus"].get(channel))
    return False


# ── audit log: everything that touches a customer or a right ──────────────
async def audit(actor: dict, action: str, target: str = "", **detail):
    await db().audit.insert_one({"id": new_id(), "at": iso(), "actor_id": actor.get("id", ""), "actor": actor.get("name") or actor.get("email") or actor.get("kind", ""),
                                 "action": action, "target": target, "detail": detail})
    logger.info(f"[audit] {actor.get('email') or actor.get('name')} {action} {target}")
