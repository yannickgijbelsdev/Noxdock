"""Staff sign-in: own Noxdock account, password + authenticator (2FA is not optional).

1. POST /auth/login {email, password} → a 5-minute "mfa" token
2a. 2FA set up:      POST /auth/mfa {token, code}              → session cookie
2b. not set up yet:  GET  /auth/mfa/setup?token= (QR)  then  POST /auth/mfa/enable {token, code} → session cookie
The first account is made with POST /setup and the SETUP_TOKEN from the server's environment,
and only while there is no account at all.
"""
import io
import os
import time
from collections import defaultdict, deque

import bcrypt
import pyotp
import qrcode
import qrcode.image.svg
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api", tags=["auth"])

_attempts: dict = defaultdict(deque)   # (account, ip) → timestamps of failed tries (fast, per process)
MAX_FAILS, WINDOW = 8, 15 * 60         # per account and address
ACCOUNT_FAILS = 20                     # per account from any address — stored, so it survives restarts and IP hopping


def _ip(request: Request) -> str:
    """The address Traefik saw (first X-Forwarded-For hop; Traefik drops what clients send themselves).
    Never X-Real-IP: a client can set that header and get a fresh limit on every try."""
    import zerotier
    return zerotier.client_ip(request.headers, request.client.host if request.client else "")[:64]


async def _throttle(key: tuple):
    q = _attempts[key]
    while q and q[0] < time.time() - WINDOW:
        q.popleft()
    if len(q) >= MAX_FAILS:
        raise HTTPException(429, "Too many attempts — wait 15 minutes")
    since = time.time() - WINDOW
    if await C.db().login_fails.count_documents({"account": key[0], "at": {"$gte": since}}) >= ACCOUNT_FAILS:
        raise HTTPException(429, "Too many wrong attempts on this account — wait 15 minutes")


async def _fail(key: tuple):
    _attempts[key].append(time.time())
    await C.db().login_fails.insert_one({"account": key[0], "ip": key[1], "at": time.time()})
    await C.db().login_fails.delete_many({"at": {"$lt": time.time() - 2 * WINDOW}})


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt(12)).decode()


def check_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), (hashed or "").encode())
    except ValueError:
        return False


def strong_enough(pw: str):
    if len(pw) < 12 or pw.lower() == pw or pw.upper() == pw or not any(c.isdigit() for c in pw):
        raise HTTPException(400, "Use at least 12 characters with upper and lower case letters and a digit")


class SetupIn(BaseModel):
    token: str
    email: str = Field(..., max_length=200)
    name: str = Field(..., min_length=2, max_length=80)
    password: str = Field(..., max_length=200)


@router.get("/setup")
async def setup_needed():
    return {"needed": await C.db().staff.count_documents({}) == 0}


@router.post("/setup")
async def setup_first_owner(body: SetupIn, request: Request):
    if await C.db().staff.count_documents({}) > 0:
        raise HTTPException(409, "Noxdock is already set up")
    key = ("setup", _ip(request))
    await _throttle(key)
    if not C.env("SETUP_TOKEN") or not C.same(body.token, C.env("SETUP_TOKEN")):
        await _fail(key)
        raise HTTPException(403, "Wrong setup token")
    if C.MANAGER_EMAIL and body.email.strip().lower() != C.MANAGER_EMAIL:
        raise HTTPException(400, f"The first account is the Manager account: {C.MANAGER_EMAIL}")
    strong_enough(body.password)
    staff = {"id": C.new_id(), "email": body.email.strip().lower(), "name": body.name.strip(), "role": "owner",
             "password_hash": hash_password(body.password), "totp_enabled": False, "created_at": C.iso()}
    await C.db().staff.insert_one(staff)
    await C.audit(staff, "setup.owner_created", staff["email"])
    return {"ok": True}


class LoginIn(BaseModel):
    email: str = Field(..., max_length=200)
    password: str = Field(..., max_length=200)


@router.post("/auth/login")
async def login(body: LoginIn, request: Request):
    email = body.email.strip().lower()
    key = (email, _ip(request))
    await _throttle(key)
    staff = await C.db().staff.find_one({"email": email})
    if not staff or staff.get("disabled") or not check_password(body.password, staff.get("password_hash", "")):
        await _fail(key)
        raise HTTPException(401, "Wrong email or password")
    mfa = C.make_jwt({"typ": "mfa", "sub": staff["id"]}, 5)
    return {"mfa_token": mfa, "setup_required": not staff.get("totp_enabled")}


async def _staff_for_mfa(tok: str) -> dict:
    claims = C.read_jwt(tok, "mfa")
    staff = await C.db().staff.find_one({"id": claims["sub"], "disabled": {"$ne": True}})
    if not staff:
        raise HTTPException(401, "Sign in again")
    return staff


async def _start_session(staff: dict, request: Request, response: Response) -> dict:
    sid = C.token(18)
    await C.db().sessions.insert_one({"sid": sid, "staff_id": staff["id"], "active": True, "created_at": C.iso(), "seen_at": C.iso(),
                                      "ip": _ip(request), "ua": (request.headers.get("user-agent") or "")[:200]})
    jwt_ = C.make_jwt({"typ": "session", "sub": staff["id"], "sid": sid}, C.SESSION_HOURS * 60)
    response.set_cookie(C.COOKIE, jwt_, max_age=C.SESSION_HOURS * 3600, httponly=True, secure=True, samesite="strict", path="/")
    await C.audit(staff, "auth.signed_in", staff["email"], ip=_ip(request))
    return {"ok": True, "staff": C.public_staff(staff)}


@router.get("/auth/mfa/setup")
async def mfa_setup(token: str):
    staff = await _staff_for_mfa(token)
    if staff.get("totp_enabled"):
        raise HTTPException(409, "2FA is already set up")
    secret = C.decrypt(staff.get("totp_pending", "")) or pyotp.random_base32()
    await C.db().staff.update_one({"id": staff["id"]}, {"$set": {"totp_pending": C.encrypt(secret)}})
    uri = pyotp.TOTP(secret).provisioning_uri(name=staff["email"], issuer_name="Noxdock")
    buf = io.BytesIO()
    qrcode.make(uri, image_factory=qrcode.image.svg.SvgPathImage, box_size=8, border=2).save(buf)
    return {"secret": secret, "uri": uri, "qr_svg": buf.getvalue().decode()}


class MfaIn(BaseModel):
    token: str
    code: str = Field(..., min_length=6, max_length=8)


@router.post("/auth/mfa/enable")
async def mfa_enable(body: MfaIn, request: Request, response: Response):
    staff = await _staff_for_mfa(body.token)
    key = (staff["email"], _ip(request))
    await _throttle(key)
    secret = C.decrypt(staff.get("totp_pending", ""))
    if not secret or not pyotp.TOTP(secret).verify(body.code.strip(), valid_window=1):
        await _fail(key)
        raise HTTPException(401, "Wrong code")
    await C.db().staff.update_one({"id": staff["id"]}, {"$set": {"totp_secret": C.encrypt(secret), "totp_enabled": True},
                                                        "$unset": {"totp_pending": ""}})
    await C.audit(staff, "auth.2fa_enabled", staff["email"])
    return await _start_session(staff, request, response)


@router.post("/auth/mfa")
async def mfa_verify(body: MfaIn, request: Request, response: Response):
    staff = await _staff_for_mfa(body.token)
    key = (staff["email"], _ip(request))
    await _throttle(key)
    secret = C.decrypt(staff.get("totp_secret", ""))
    code = body.code.strip()
    if not secret or not pyotp.TOTP(secret).verify(code, valid_window=1) or staff.get("last_totp") == code:
        await _fail(key)
        raise HTTPException(401, "Wrong code")
    await C.db().staff.update_one({"id": staff["id"]}, {"$set": {"last_totp": code}})  # a code works once
    return await _start_session(staff, request, response)


@router.get("/auth/me")
async def me(request: Request):
    return {"staff": C.public_staff(await C.current_staff(request))}


@router.post("/auth/logout")
async def logout(request: Request, response: Response):
    try:
        staff = await C.current_staff(request)
        await C.db().sessions.update_one({"sid": staff["sid"]}, {"$set": {"active": False, "ended_at": C.iso()}})
    except HTTPException:
        pass
    response.delete_cookie(C.COOKIE, path="/")
    return {"ok": True}


class PasswordIn(BaseModel):
    current: str = Field(..., max_length=200)
    new: str = Field(..., max_length=200)


@router.post("/auth/password")
async def change_password(body: PasswordIn, request: Request):
    staff = await C.current_staff(request)
    full = await C.db().staff.find_one({"id": staff["id"]})
    if not check_password(body.current, full.get("password_hash", "")):
        raise HTTPException(401, "Current password is wrong")
    strong_enough(body.new)
    await C.db().staff.update_one({"id": staff["id"]}, {"$set": {"password_hash": hash_password(body.new)}})
    await C.db().sessions.update_many({"staff_id": staff["id"], "sid": {"$ne": staff["sid"]}}, {"$set": {"active": False}})
    await C.audit(staff, "auth.password_changed", staff["email"])
    return {"ok": True}
