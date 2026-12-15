"""The Koodh Support password manager.

* Secrets (password, notes, an account's 2FA secret) are encrypted with VAULT_KEY — a key of their own, apart
  from ENCRYPTION_KEY — and bound to their item (a ciphertext copied onto another item won't open).
* Lists never contain secrets. Showing or copying one needs your 2FA code; after that, 5 minutes without asking
  again in this session. Every time a secret is shown it is written to the audit log.
* An item is yours, shared with chosen colleagues, or with all of Koodh Support. The Manager account can open
  everything (also logged). Old versions of a password stay stored, encrypted; nothing is ever deleted —
  an item can only be archived.
* The Noxdock agent has no access to the vault at all.
"""
import os
import re
from datetime import timedelta
from typing import List, Optional

import pyotp
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api/vault", tags=["vault"])
UNLOCK_MINUTES = 5
FIELDS = ("password", "notes", "totp")
_tries: dict = {}


def _fernet() -> Fernet:
    key = os.environ.get("VAULT_KEY", "")
    if not key:
        raise HTTPException(503, "The password manager is not set up (VAULT_KEY)")
    try:
        return Fernet(key.encode())
    except (ValueError, TypeError):
        raise HTTPException(503, "VAULT_KEY is not a valid key")


def seal(item_id: str, field: str, value: str) -> Optional[str]:
    if not value:
        return None
    return _fernet().encrypt(f"{item_id}|{field}|{value}".encode()).decode()


def unseal(item_id: str, field: str, token: Optional[str]) -> str:
    if not token:
        return ""
    try:
        raw = _fernet().decrypt(token.encode()).decode()
    except InvalidToken:
        raise HTTPException(500, "This secret can't be opened with the current VAULT_KEY")
    want = f"{item_id}|{field}|"
    if not raw.startswith(want):
        raise HTTPException(500, "This secret doesn't belong to this item")
    return raw[len(want):]


def _can_see(item: dict, staff: dict) -> bool:
    return (item.get("owner_id") == staff["id"] or item.get("scope") == "team" or staff["id"] in (item.get("shared_with") or [])
            or C.is_manager(staff))


def _can_edit(item: dict, staff: dict) -> bool:
    return item.get("owner_id") == staff["id"] or C.is_manager(staff) or (item.get("scope") == "team" and staff.get("role") in ("owner", "admin"))


def _public(item: dict, staff: dict) -> dict:
    out = {k: item.get(k) for k in ("id", "title", "username", "url", "folder", "scope", "shared_with", "owner_id", "owner_name",
                                     "created_at", "updated_at", "password_changed_at", "archived", "last_shown_at", "last_shown_by")}
    out["has"] = {f: bool(item.get(f"{f}_enc")) for f in FIELDS}
    out["can_edit"] = _can_edit(item, staff)
    out["versions"] = len(item.get("history") or [])
    return out


async def _item(iid: str, staff: dict) -> dict:
    item = await C.db().vault.find_one({"id": iid}, {"_id": 0})
    if not item or not _can_see(item, staff):
        raise HTTPException(404, "Not found")
    return item


class ItemIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    username: str = Field("", max_length=200)
    url: str = Field("", max_length=400)
    folder: str = Field("", max_length=60)
    scope: str = "private"                       # private · shared (chosen colleagues) · team (all of Koodh Support)
    shared_with: List[str] = Field(default_factory=list, max_length=50)
    password: Optional[str] = Field(None, max_length=2000)
    notes: Optional[str] = Field(None, max_length=10000)
    totp: Optional[str] = Field(None, max_length=200)     # an account's 2FA secret (base32) — Noxdock shows the code


def _clean_totp(v: str) -> str:
    v = re.sub(r"\s+", "", v or "").upper()
    if v.startswith("OTPAUTH://"):
        m = re.search(r"SECRET=([A-Z2-7]+)", v)
        v = m.group(1) if m else ""
    if v and not re.fullmatch(r"[A-Z2-7]{16,128}=*", v):
        raise HTTPException(400, "That 2FA secret isn't valid (base32, or an otpauth:// link)")
    return v


@router.get("")
async def list_items(request: Request, q: str = "", archived: bool = False):
    staff = await C.require_page(request, "vault")
    query: dict = {"archived": {"$ne": True}} if not archived else {"archived": True}
    if not C.is_manager(staff):
        query["$or"] = [{"owner_id": staff["id"]}, {"scope": "team"}, {"shared_with": staff["id"]}]
    rows = await C.db().vault.find(query, {"_id": 0}).sort("title", 1).to_list(1000)
    if q:
        ql = q.lower()
        rows = [r for r in rows if ql in (r.get("title", "") + " " + r.get("username", "") + " " + r.get("url", "") + " " + r.get("folder", "")).lower()]
    unlocked = await _unlocked_until(staff)
    return {"items": [_public(r, staff) for r in rows], "unlocked_until": unlocked}


async def _shared(scope: str, ids: List[str]) -> List[str]:
    if scope != "shared":
        return []
    known = {s["id"] for s in await C.db().staff.find({"id": {"$in": ids}, "disabled": {"$ne": True}}, {"_id": 0, "id": 1}).to_list(100)}
    return [i for i in ids if i in known]


@router.post("")
async def add_item(body: ItemIn, request: Request):
    staff = await C.require_page(request, "vault")
    if body.scope not in ("private", "shared", "team"):
        raise HTTPException(400, "Unknown sharing")
    iid = C.new_id()
    item = {"id": iid, "title": body.title.strip(), "username": body.username.strip(), "url": body.url.strip(), "folder": body.folder.strip(),
            "scope": body.scope, "shared_with": await _shared(body.scope, body.shared_with), "owner_id": staff["id"], "owner_name": staff["name"],
            "password_enc": seal(iid, "password", body.password or ""), "notes_enc": seal(iid, "notes", body.notes or ""),
            "totp_enc": seal(iid, "totp", _clean_totp(body.totp or "")), "history": [], "created_at": C.iso(), "updated_at": C.iso(),
            "password_changed_at": C.iso() if body.password else None}
    await C.db().vault.insert_one(dict(item))
    await C.audit(staff, "vault.added", item["title"], scope=item["scope"])
    return _public(item, staff)


@router.put("/{iid}")
async def update_item(iid: str, body: ItemIn, request: Request):
    staff = await C.require_page(request, "vault")
    item = await _item(iid, staff)
    if not _can_edit(item, staff):
        raise HTTPException(403, "Only the owner (or the Manager) changes this item")
    if body.scope not in ("private", "shared", "team"):
        raise HTTPException(400, "Unknown sharing")
    upd = {"title": body.title.strip(), "username": body.username.strip(), "url": body.url.strip(), "folder": body.folder.strip(),
           "scope": body.scope, "shared_with": await _shared(body.scope, body.shared_with), "updated_at": C.iso()}
    push = {}
    if body.password is not None and body.password != unseal(iid, "password", item.get("password_enc")):
        upd["password_enc"] = seal(iid, "password", body.password)
        upd["password_changed_at"] = C.iso()
        if item.get("password_enc"):
            push["history"] = {"password_enc": item["password_enc"], "until": C.iso(), "by": staff["name"]}
    if body.notes is not None:
        upd["notes_enc"] = seal(iid, "notes", body.notes)
    if body.totp is not None:
        upd["totp_enc"] = seal(iid, "totp", _clean_totp(body.totp))
    await C.db().vault.update_one({"id": iid}, {"$set": upd, **({"$push": push} if push else {})})
    await C.audit(staff, "vault.changed", upd["title"], password_changed="password_enc" in upd, scope=upd["scope"])
    return _public(await C.db().vault.find_one({"id": iid}, {"_id": 0}), staff)


@router.post("/{iid}/archive")
async def archive(iid: str, request: Request):
    staff = await C.require_page(request, "vault")
    item = await _item(iid, staff)
    if not _can_edit(item, staff):
        raise HTTPException(403, "Only the owner (or the Manager) archives this item")
    await C.db().vault.update_one({"id": iid}, {"$set": {"archived": not item.get("archived"), "updated_at": C.iso()}})
    await C.audit(staff, "vault.archived" if not item.get("archived") else "vault.restored", item["title"])
    return {"archived": not item.get("archived")}


# ── unlocking with your 2FA code ──────────────────────────────────────────
async def _unlocked_until(staff: dict) -> Optional[str]:
    sess = await C.db().sessions.find_one({"sid": staff.get("sid")}, {"_id": 0, "vault_until": 1}) or {}
    until = sess.get("vault_until")
    return until if until and until > C.iso() else None


class UnlockIn(BaseModel):
    code: str = Field(min_length=6, max_length=8)


@router.post("/unlock")
async def unlock(body: UnlockIn, request: Request):
    staff = await C.require_page(request, "vault")
    import time
    key, now = staff["id"], time.time()
    _tries[key] = [t for t in _tries.get(key, []) if now - t < 900]
    if len(_tries[key]) >= 6:
        raise HTTPException(429, "Too many wrong codes — try again in 15 minutes")
    full = await C.db().staff.find_one({"id": staff["id"]}, {"_id": 0, "totp_secret": 1, "last_totp": 1})
    secret = C.decrypt((full or {}).get("totp_secret", ""))
    code = body.code.strip()
    if not secret or not pyotp.TOTP(secret).verify(code, valid_window=1) or (full or {}).get("last_totp") == code:
        _tries[key].append(now)
        await C.audit(staff, "vault.unlock_failed", "")
        raise HTTPException(401, "Wrong code")
    until = C.iso(C.now() + timedelta(minutes=UNLOCK_MINUTES))
    await C.db().staff.update_one({"id": staff["id"]}, {"$set": {"last_totp": code}})
    await C.db().sessions.update_one({"sid": staff["sid"]}, {"$set": {"vault_until": until}})
    await C.audit(staff, "vault.unlocked", "")
    return {"unlocked_until": until}


@router.post("/lock")
async def lock(request: Request):
    staff = await C.require_page(request, "vault")
    await C.db().sessions.update_one({"sid": staff["sid"]}, {"$set": {"vault_until": None}})
    return {"ok": True}


class RevealIn(BaseModel):
    field: str = "password"
    version: Optional[int] = None     # an older password (0 = the one before the current)


@router.post("/{iid}/reveal")
async def reveal(iid: str, body: RevealIn, request: Request):
    staff = await C.require_page(request, "vault")
    if not await _unlocked_until(staff):
        raise HTTPException(423, "Enter your 2FA code to open the password manager")
    item = await _item(iid, staff)
    if body.field not in FIELDS:
        raise HTTPException(400, "Unknown field")
    if body.version is not None:
        hist = list(reversed(item.get("history") or []))
        if body.field != "password" or not 0 <= body.version < len(hist):
            raise HTTPException(404, "No such version")
        value = unseal(iid, "password", hist[body.version]["password_enc"])
    else:
        value = unseal(iid, body.field, item.get(f"{body.field}_enc"))
    out = {"value": value}
    if body.field == "totp" and value:
        t = pyotp.TOTP(value)
        out = {"code": t.now(), "expires_in": 30 - int(C.now().timestamp()) % 30}
    await C.db().vault.update_one({"id": iid}, {"$set": {"last_shown_at": C.iso(), "last_shown_by": staff["name"]}})
    await C.audit(staff, "vault.shown", item["title"], field=body.field, version=body.version)
    return out
