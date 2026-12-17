"""Xink e-mail signatures: the colleague's own Xink signature under every e-mail Noxdock sends for them.

Xink's API (client credentials of an API user, Xink admin → Preferences → Admins) hands out each employee's
signatures as HTML. Noxdock asks for the one marked "default for new mails" (or "for replies" when it is a reply)
and keeps it for an hour. Only the scope `employeesignaturesread` is needed. The client secret is write-only
and stored encrypted; env NOXDOCK_XINK_CLIENT_ID / NOXDOCK_XINK_CLIENT_SECRET win over the settings.
"""
import logging
import os
import re
import time
from typing import Optional
from urllib.parse import quote

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api", tags=["xink"])
logger = logging.getLogger("noxdock.xink")
AUTH = "https://auth.xink.io"
SCOPE = "employeesignaturesread"
_token: dict = {"value": None, "until": 0.0, "root": None}
_cache: dict = {}            # email → (until, {"new": html, "reply": html})
TTL = 3600


async def settings() -> dict:
    s = await C.db().settings.find_one({"_id": "xink"}, {"_id": 0}) or {}
    cid = os.environ.get("NOXDOCK_XINK_CLIENT_ID") or s.get("client_id") or ""
    sec = os.environ.get("NOXDOCK_XINK_CLIENT_SECRET") or (C.decrypt(s["client_secret"]) if s.get("client_secret") else "")
    return {"client_id": cid, "client_secret": sec, "enabled": bool(s.get("enabled", True)), "checked_at": s.get("checked_at"), "error": s.get("error"),
            "auto_from": s.get("auto_from", C.MANAGER_EMAIL)}


def ready(s: dict) -> bool:
    return bool(s["enabled"] and s["client_id"] and s["client_secret"])


async def _auth(s: dict, client: httpx.AsyncClient) -> tuple:
    if _token["value"] and _token["until"] > time.time() + 60 and _token["root"]:
        return _token["value"], _token["root"]
    r = await client.post(f"{AUTH}/OAuth/Token", data={"grant_type": "client_credentials", "client_id": s["client_id"],
                                                       "client_secret": s["client_secret"], "scope": SCOPE})
    if r.status_code != 200:
        raise RuntimeError(f"Xink refused the API user ({r.status_code})")
    tok = r.json()
    root = _token["root"]
    if not root:
        d = await client.get(f"{AUTH}/Discovery", headers={"Authorization": f"Bearer {tok['access_token']}"})
        root = (d.json() or {}).get("APIRoot") if d.status_code == 200 else None
        if not root or not re.fullmatch(r"https://[a-z0-9-]+\.xink\.io/?", root):
            raise RuntimeError("Xink didn't say where your account lives")
    _token.update(value=tok["access_token"], until=time.time() + int(tok.get("expires_in") or 600), root=root.rstrip("/"))
    return _token["value"], _token["root"]


_last_shape: dict = {}
_URL_KEYS = ("Url", "URL", "ImageUrl", "RelativeImageUrl", "PublicUrl", "Src", "Link")
_NAME_KEYS = ("Name", "FileName", "Id", "ID", "ImageId", "Key")


def _image_urls(data) -> dict:
    """Xink names images in the HTML by file name/id; any list in the answer that pairs such a name with a URL fills them in."""
    found = {}

    def walk(v):
        if isinstance(v, dict):
            url = next((v[k] for k in _URL_KEYS if isinstance(v.get(k), str) and v[k].startswith("http")), None)
            if url:
                for k in _NAME_KEYS:
                    if v.get(k) not in (None, ""):
                        found[str(v[k])] = url
            for x in v.values():
                walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)
    walk(data)
    return found


def _fix_images(htm: str, urls: dict, root: str) -> str:
    def one(m):
        src = m.group(2)
        if re.match(r"(?i)(https?:|data:|cid:)", src):
            return m.group(0)
        key = src.split("/")[-1]
        if key in urls or src in urls:
            return f'{m.group(1)}{urls.get(src) or urls[key]}{m.group(3)}'
        return m.group(0)
    return re.sub(r'(?i)(<img\b[^>]*?\bsrc\s*=\s*["\'])([^"\']+)(["\'])', one, htm or "")


def _shape(data, sig) -> dict:
    """What Xink's answer looks like (field names, and how images are referenced) — never personal values."""
    srcs = re.findall(r'(?i)<img\b[^>]*?\bsrc\s*=\s*["\']([^"\']+)', (sig or {}).get("HTML") or "")

    def keys(v, depth=0):
        if depth > 6:
            return "…"
        if isinstance(v, dict):
            return {k: keys(x, depth + 1) for k, x in v.items() if k not in ("HTML", "Text")}
        if isinstance(v, list):
            return [keys(v[0], depth + 1)] if v else []
        return type(v).__name__
    return {"fields": keys(data), "img_src": [s[:80] for s in srcs][:10]}


def _clean(htm: str) -> str:
    """Xink's HTML minus anything that could run or load beyond images and links."""
    htm = re.sub(r"(?is)<(script|style|iframe|object|embed|form)\b.*?</\1\s*>", "", htm or "")
    htm = re.sub(r"(?is)<(script|iframe|object|embed|form|meta|link|base)\b[^>]*>", "", htm)
    htm = re.sub(r"(?i)\son\w+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", "", htm)
    htm = re.sub(r"(?i)(href|src)\s*=\s*([\"'])\s*javascript:[^\"']*\2", r"\1=\2#\2", htm)
    return htm.strip()


async def signatures(email: str, *, fresh: bool = False) -> dict:
    """{"new": html, "reply": html} for this colleague ({} when Xink isn't set up or has none)."""
    email = (email or "").strip().lower()
    hit = _cache.get(email)
    if hit and hit[0] > time.time() and not fresh:
        return hit[1]
    s = await settings()
    if not ready(s) or not email:
        return {}
    async with httpx.AsyncClient(timeout=15) as client:
        tok, root = await _auth(s, client)
        r = await client.get(f"{root}/api/1.0/employee/{quote(email)}/signatures", headers={"Authorization": f"Bearer {tok}"})
    if r.status_code == 404:
        out = {}
    elif r.status_code != 200:
        raise RuntimeError(f"Xink answered {r.status_code}")
    else:
        data = r.json() or {}
        sigs = [x for x in data.get("Signatures") or [] if x.get("HTML")]
        new = next((x for x in sigs if x.get("DefaultNew")), sigs[0] if sigs else None)
        reply = next((x for x in sigs if x.get("DefaultReply")), new)
        urls = _image_urls(data)
        out = {"new": _clean(_fix_images(new["HTML"], urls, root)), "reply": _clean(_fix_images(reply["HTML"], urls, root))} if new else {}
        _last_shape.clear()
        _last_shape.update(_shape(data, new))
    _cache[email] = (time.time() + TTL, out)
    return out


async def signature_html(email: str, reply: bool = False) -> Optional[str]:
    """The signature to put under a mail, or None (then the caller signs with name + Koodh Support)."""
    try:
        sig = await signatures(email)
    except Exception as e:  # noqa: BLE001 — a signature never stops a mail
        logger.warning("xink: %s", e)
        return None
    return sig.get("reply" if reply else "new") or None


async def auto_signature_html() -> Optional[str]:
    """For mails Noxdock sends by itself (payment reminders, flows): the Xink signature of the colleague set for that
    (Manager by default). None when that's switched off."""
    s = await C.db().settings.find_one({"_id": "xink"}, {"_id": 0, "auto_from": 1}) or {}
    who = s.get("auto_from", C.MANAGER_EMAIL)
    return await signature_html(who) if who else None


# ── settings ──────────────────────────────────────────────────────────────
class XinkIn(BaseModel):
    client_id: Optional[str] = Field(None, max_length=200)
    client_secret: Optional[str] = Field(None, max_length=500)      # write-only
    enabled: Optional[bool] = None
    auto_from: Optional[str] = Field(None, max_length=200)          # "" = no signature under automatic mails


def _public(s: dict) -> dict:
    return {"client_id": s["client_id"], "has_secret": bool(s["client_secret"]), "auto_from": s.get("auto_from", C.MANAGER_EMAIL), "enabled": s["enabled"], "ready": ready(s),
            "checked_at": s.get("checked_at"), "error": s.get("error"),
            "from_env": bool(os.environ.get("NOXDOCK_XINK_CLIENT_ID") or os.environ.get("NOXDOCK_XINK_CLIENT_SECRET"))}


@router.get("/xink/settings")
async def get_settings(request: Request):
    await C.require_manager(request)
    return _public(await settings())


@router.put("/xink/settings")
async def put_settings(body: XinkIn, request: Request):
    admin = await C.require_manager(request)
    upd = {}
    if body.client_id is not None:
        upd["client_id"] = body.client_id.strip()
    if body.client_secret:
        upd["client_secret"] = C.encrypt(body.client_secret.strip())
    if body.enabled is not None:
        upd["enabled"] = body.enabled
    if body.auto_from is not None:
        who = body.auto_from.strip().lower()
        if who and not await C.db().staff.find_one({"email": who, "disabled": {"$ne": True}}, {"_id": 1}):
            raise HTTPException(400, "Pick a colleague of Koodh Support")
        upd["auto_from"] = who
    await C.db().settings.update_one({"_id": "xink"}, {"$set": upd}, upsert=True)
    _token.update(value=None, until=0.0, root=None)
    _cache.clear()
    await C.audit(admin, "xink.settings", "", **{k: ("(set)" if k == "client_secret" else v) for k, v in upd.items()})
    return _public(await settings())


@router.post("/xink/test")
async def test(request: Request):
    """Fetch your own signature from Xink: shows whether it works, and what goes under your mails."""
    staff = await C.require_manager(request)
    s = await settings()
    if not ready(s):
        raise HTTPException(400, "Fill in the client id and secret of the Xink API user first")
    _token.update(value=None, until=0.0, root=None)
    try:
        sig = await signatures(staff["email"], fresh=True)
        await C.db().settings.update_one({"_id": "xink"}, {"$set": {"checked_at": C.iso(), "error": None}}, upsert=True)
    except Exception as e:  # noqa: BLE001
        await C.db().settings.update_one({"_id": "xink"}, {"$set": {"checked_at": C.iso(), "error": str(e)[:200]}}, upsert=True)
        raise HTTPException(502, str(e)[:200])
    return {"ok": True, "found": bool(sig), "html": sig.get("new", ""), "email": staff["email"], "shape": dict(_last_shape)}
