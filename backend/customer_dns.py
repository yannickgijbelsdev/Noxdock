"""Domains and DNS of a customer (Customers → a customer → Domains & DNS).

The domains are in Koodh's Cloudflare. Noxdock has no Cloudflare token: it asks VDC, which already has one for its
failover, with signed calls to /api/noxdock/dns. VDC checks every change, keeps the history and puts changes back; it also
keeps the DNS of linked websites right (see customer_dns.py in the VDC repository).

Everybody with the page Customers can look. Changing is for admins of Noxdock who also have a linked VDC admin account.

Collection `domains`, one document per domain, shared with the subscriptions:
  {id, name, customer_id, created_at, cloudflare: {status, expires_at, expires_source, auto_renew, match, auto_customer, by_hand, seen_at}}
Whose a domain is: a website of the customer in VDC runs on it and nobody else's does; else the domain of their e-mail
addresses; else a colleague chooses it. What a colleague chose (by_hand) is never changed by itself."""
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

router = APIRouter(prefix="/api", tags=["dns"])
logger = logging.getLogger("noxdock.dns")
PATH = "/api/noxdock/dns"
EVERY = 6 * 3600
ZONE = re.compile(r"^(?=.{3,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$")


async def vdc(op: str, staff: Optional[dict] = None, **kw) -> dict:
    """Ask VDC. What it says to a colleague (not allowed, changed meanwhile, …) is passed on as it is."""
    from contacts import _base
    from integrations import platform_secret, sign
    p = await C.db().platforms.find_one({"id": "vdc", "enabled": {"$ne": False}}, {"_id": 0})
    base = _base(p) if p else None
    if not base:
        raise HTTPException(409, "The VDC isn't linked to Noxdock yet (Platforms)")
    who = {"account": (staff.get("links") or {}).get("vdc") or "", "by": staff.get("name") or staff.get("email")} if staff else {}
    body = json.dumps({**kw, **who, "op": op}).encode()
    ts = int(time.time())
    auth = f"Noxdock noxdock:{ts}:{sign(platform_secret(p), ts, 'POST', PATH, body)}"
    try:
        async with httpx.AsyncClient(timeout=60, follow_redirects=False) as cl:
            r = await cl.post(base + PATH, content=body, headers={"Authorization": auth, "Content-Type": "application/json"})
    except httpx.HTTPError as e:
        raise HTTPException(502, f"The VDC didn't answer ({type(e).__name__})")
    try:
        d = r.json()
    except ValueError:
        d = {}
    if r.status_code == 200:
        return d
    said = d.get("detail") if isinstance(d, dict) and isinstance(d.get("detail"), str) else ""
    if r.status_code == 401:
        raise HTTPException(502, "The VDC did not accept Noxdock's signature. Link them again in VDC → Settings → Noxdock")
    if r.status_code == 404 and said in ("", "Not Found"):
        raise HTTPException(502, "The VDC doesn't know DNS for Noxdock yet: it needs an update")
    raise HTTPException(r.status_code if r.status_code in (400, 403, 404, 409, 428) else 502, said or f"The VDC answered with an error (HTTP {r.status_code})")


def zone_name(v: str) -> str:
    v = (v or "").strip().lower()
    if not ZONE.match(v):
        raise HTTPException(400, "Unknown domain")
    return v


async def can_change(staff: dict) -> tuple:
    if not C.is_admin(staff):
        return False, "Only admins of Noxdock can change DNS"
    if not (staff.get("links") or {}).get("vdc"):
        return False, "Link your own VDC account first (Koodh Support staff → your name) to change DNS"
    return True, ""


async def changer(request: Request) -> dict:
    staff = await C.require_page(request, "customers")
    ok, why = await can_change(staff)
    if not ok:
        raise HTTPException(403, why)
    return staff


# ── which domain belongs to which customer ────────────────────────────────
def owner_of(zone: dict, by_site: dict, by_mail: dict) -> tuple:
    """(customer id, how we know) or (None, ''). Koodh's own domain carries websites of many customers: only by hand."""
    if zone["name"] == "koodh.com":
        return None, ""
    sites = [by_site.get(s.get("tenant_id")) for s in zone.get("sites") or []]
    if any(sites):   # websites nobody is linked to say nothing: then the e-mail addresses decide
        return (sites[0], "website") if sites[0] and len(set(sites)) == 1 else (None, "")
    mail = by_mail.get(zone["name"]) or set()
    return (next(iter(mail)), "e-mail") if len(mail) == 1 else (None, "")


async def refresh() -> list:
    """Read the domains from Cloudflare (through VDC) and write who they belong to. Returns VDC's list."""
    d = C.db()
    zones = (await vdc("zones")).get("zones") or []
    by_site, by_mail = {}, {}
    for c in await d.customers.find({}, {"_id": 0, "id": 1, "platforms": 1, "domains": 1}).to_list(10000):
        for p in c.get("platforms") or []:
            if p.get("platform") == "vdc":
                by_site[p.get("tenant_id")] = c["id"]
        for m in c.get("domains") or []:
            by_mail.setdefault(m, set()).add(c["id"])
    have = {x["name"]: x for x in await d.domains.find({}, {"_id": 0}).to_list(10000)}
    for z in zones:
        old = have.get(z["name"]) or {}
        cf = old.get("cloudflare") or {}
        upd = {"cloudflare.status": z.get("status"), "cloudflare.seen_at": C.iso(), "cloudflare.auto_renew": z.get("auto_renew")}
        if z.get("expires_at"):
            upd.update({"cloudflare.expires_at": z["expires_at"], "cloudflare.expires_source": z.get("expires_source")})
        # another customer than the one chosen here came from another place (a subscription): also by hand
        if not cf.get("by_hand") and old.get("customer_id") == cf.get("auto_customer"):
            cid, how = owner_of(z, by_site, by_mail)
            if cid != old.get("customer_id") or how != cf.get("match"):
                upd.update({"customer_id": cid, "cloudflare.match": how, "cloudflare.auto_customer": cid})
        await d.domains.update_one({"name": z["name"]}, {"$set": upd, "$setOnInsert": {"id": C.new_id(), "created_at": C.iso()}}, upsert=True)
    if zones:       # no longer in Cloudflare: the domain itself stays, a subscription may still use it
        await d.domains.update_many({"name": {"$nin": [z["name"] for z in zones]}, "cloudflare.status": {"$exists": True}}, {"$set": {"cloudflare.status": "gone"}})
    return zones


def public(x: dict) -> dict:
    cf = x.get("cloudflare") or {}
    return {"name": x["name"], "customer_id": x.get("customer_id"), "status": cf.get("status"), "match": "by hand" if cf.get("by_hand") else cf.get("match") or "",
            "expires_at": cf.get("expires_at"), "expires_source": cf.get("expires_source"), "auto_renew": cf.get("auto_renew")}


async def _customer(cid: str) -> dict:
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Not found")
    return c


@router.get("/customers/{cid}/domains")
async def customer_domains(cid: str, request: Request):
    staff = await C.require_page(request, "customers")
    c = await _customer(cid)
    error, sites = None, []
    tenants = [p["tenant_id"] for p in c.get("platforms") or [] if p.get("platform") == "vdc" and p.get("tenant_id")]
    try:
        await refresh()
        if tenants:
            sites = (await vdc("sites", tenants=tenants)).get("sites") or []
    except HTTPException as e:
        error = e.detail
    rows = await C.db().domains.find({"customer_id": cid}, {"_id": 0}).sort("name", 1).to_list(200)
    ok, why = await can_change(staff)
    return {"domains": [public(x) for x in rows], "sites": sites, "error": error, "can_change": ok, "why_not": why}


@router.get("/domains")
async def all_domains(request: Request, q: str = ""):
    """Every domain in Cloudflare with its customer, to give one to a customer."""
    await C.require_page(request, "customers")
    rows = await C.db().domains.find({"name": {"$regex": re.escape(q.strip().lower()[:80])}, "cloudflare.status": {"$exists": True, "$ne": "gone"}},
                                     {"_id": 0}).sort("name", 1).to_list(300)
    names = {c["id"]: c["name"] for c in await C.db().customers.find({"id": {"$in": [x["customer_id"] for x in rows if x.get("customer_id")]}},
                                                                    {"_id": 0, "id": 1, "name": 1}).to_list(1000)}
    return {"domains": [{**public(x), "customer_name": names.get(x.get("customer_id"))} for x in rows]}


class DomainIn(BaseModel):
    name: str = Field(..., max_length=253)


@router.post("/customers/{cid}/domains")
async def give(cid: str, body: DomainIn, request: Request):
    """This domain is this customer's (moves it when it was somebody else's). Changes nothing in Cloudflare."""
    staff = await C.require_admin(request)
    c, name = await _customer(cid), zone_name(body.name)
    r = await C.db().domains.update_one({"name": name, "cloudflare.status": {"$exists": True}}, {"$set": {"customer_id": cid, "cloudflare.by_hand": True}})
    if not r.matched_count:
        raise HTTPException(404, f"{name} is not in Koodh's Cloudflare")
    await C.audit(staff, "domain.linked", name, customer=c["name"])
    return {"ok": True}


@router.delete("/customers/{cid}/domains/{name}")
async def take(cid: str, name: str, request: Request):
    staff = await C.require_admin(request)
    r = await C.db().domains.update_one({"name": zone_name(name), "customer_id": cid}, {"$set": {"customer_id": None, "cloudflare.by_hand": True}})
    if not r.matched_count:
        raise HTTPException(404, "Not found")
    await C.audit(staff, "domain.unlinked", name, customer=cid)
    return {"ok": True}


# ── records ───────────────────────────────────────────────────────────────
async def of_a_customer(name: str) -> dict:
    """Only the DNS of a domain that belongs to a customer opens here."""
    x = await C.db().domains.find_one({"name": zone_name(name), "customer_id": {"$ne": None}}, {"_id": 0})
    if not x:
        raise HTTPException(404, "This domain doesn't belong to a customer")
    return x


@router.get("/domains/{name}/records")
async def records(name: str, request: Request):
    await C.require_page(request, "customers")
    return await vdc("records", zone=(await of_a_customer(name))["name"])


@router.get("/domains/{name}/history")
async def history(name: str, request: Request):
    await C.require_page(request, "customers")
    return await vdc("history", zone=(await of_a_customer(name))["name"])


class Record(BaseModel):
    type: str = Field(..., max_length=10)
    name: str = Field("", max_length=253)
    content: str = Field("", max_length=4096)
    ttl: int = Field(1, ge=1, le=86400)
    proxied: bool = False
    priority: Optional[int] = Field(None, ge=0, le=65535)
    comment: str = Field("", max_length=500)


class ChangeIn(BaseModel):
    action: str = Field(..., pattern="^(add|change|delete)$")
    record_id: Optional[str] = Field(None, max_length=64)
    record: Optional[Record] = None
    seen: Optional[Record] = None          # what the colleague had in front of them
    confirmed: bool = False


def _rec(r: Optional[Record]) -> Optional[dict]:
    return r.model_dump(exclude_none=True) if r else None


@router.post("/domains/{name}/preview")
async def preview(name: str, body: ChangeIn, request: Request):
    """The old and the new value, and what to watch out for. Changes nothing."""
    staff = await changer(request)
    return await vdc("preview", staff, zone=(await of_a_customer(name))["name"], action=body.action, record_id=body.record_id, record=_rec(body.record))


@router.post("/domains/{name}/change")
async def change(name: str, body: ChangeIn, request: Request):
    staff = await changer(request)
    x = await of_a_customer(name)
    out = await vdc("change", staff, zone=x["name"], action=body.action, record_id=body.record_id, record=_rec(body.record), seen=_rec(body.seen), confirmed=body.confirmed)
    await _log(staff, x, out)
    return out


async def _log(staff: dict, x: dict, out: dict):
    ch = out.get("change") or {}
    b, a = ch.get("before") or {}, ch.get("after") or {}
    r = a or b
    await C.audit(staff, f"dns.{ch.get('action', 'changed')}", f"{r.get('type')} {r.get('name')}", domain=x["name"], customer=x.get("customer_id"),
                  before=b.get("content"), after=a.get("content"), note=ch.get("note") or "")


class UndoIn(BaseModel):
    id: str = Field(..., max_length=64)
    confirmed: bool = False


@router.post("/domains/{name}/undo")
async def undo(name: str, body: UndoIn, request: Request):
    staff = await changer(request)
    x = await of_a_customer(name)
    out = await vdc("undo", staff, zone=x["name"], id=body.id, confirmed=body.confirmed)
    await _log(staff, x, out)
    return out


class FollowIn(BaseModel):
    on: bool
    seen: dict = Field(default_factory=dict)      # {name: value} as shown, so that nothing else is changed than was looked at


@router.put("/customers/{cid}/sites/{tenant_id}/dns")
async def follow(cid: str, tenant_id: str, body: FollowIn, request: Request):
    """The link between a website of this customer in VDC and its DNS: on or off."""
    staff = await changer(request)
    c = await _customer(cid)
    if not any(p.get("platform") == "vdc" and p.get("tenant_id") == tenant_id for p in c.get("platforms") or []):
        raise HTTPException(404, "This website isn't linked to this customer")
    out = await vdc("follow", staff, tenant_id=tenant_id, on=body.on, seen=body.seen)
    await C.audit(staff, "dns.link_on" if body.on else "dns.link_off", tenant_id, customer=c["name"], done=out.get("done"))
    return out


async def loop():
    await asyncio.sleep(120)
    while True:
        try:
            await refresh()
        except HTTPException as e:
            logger.info("domains: %s", e.detail)
        except Exception:  # noqa: BLE001 — the next round tries again
            logger.exception("domains")
        await asyncio.sleep(EVERY)


def start_loop():
    if os.environ.get("NOXDOCK_SYNC_LOOP", "1") != "0":
        asyncio.get_event_loop().create_task(loop())
