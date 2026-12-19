"""Odoo contacts are Noxdock's people.

* Every Odoo contact with an e-mail address is mirrored here (refreshed with the Odoo sync). Searching for a person
  in Noxdock searches these contacts; a new person is made in Odoo, under the customer, never only in Noxdock.
* A ticket from an address that is not an Odoo contact yet gets a proposal (name, e-mail, the customer found by
  domain or by the ticket) — a colleague confirms it; Noxdock never makes contacts on its own.
* For each customer Noxdock asks Clara, Clara Campaigns and VDC which of their accounts belong to the customer's
  contacts and on which sites / workspaces / websites they work, and links those to the customer — so tickets,
  calls, chats, services and invoices of one customer all hang together.
"""
import json
import logging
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

logger = logging.getLogger("noxdock.contacts")
router = APIRouter(prefix="/api", tags=["contacts"])

FIELDS = ["id", "name", "email", "phone", "mobile", "function", "is_company", "commercial_partner_id", "parent_id", "active"]
_have: dict = {}


async def _fields(s: dict) -> list:
    """Only the fields this Odoo has (Odoo 18+ dropped 'mobile' from contacts)."""
    if "f" not in _have:
        import odoo
        try:
            known = await odoo.call(s, "res.partner", "fields_get", [], {"attributes": ["type"]})
            _have["f"] = [f for f in FIELDS if f in (known or {})] or FIELDS
        except Exception:  # noqa: BLE001 — fall back to the fields every version has
            return [f for f in FIELDS if f != "mobile"]
    return _have["f"]
ACCOUNTS_PATH = "/api/noxdock/accounts"
PLATFORMS = ("clara", "campaigns", "vdc")


def _public(c: dict, customer: Optional[dict] = None) -> dict:
    out = {k: c.get(k) for k in ("odoo_id", "name", "email", "phone", "function", "is_company", "company_odoo_id", "company_name")}
    if customer:
        out["customer"] = {"id": customer["id"], "name": customer["name"]}
    return out


async def _customers_by_partner() -> dict:
    return {c["odoo_partner_id"]: c for c in await C.db().customers.find({"odoo_partner_id": {"$ne": None}},
                                                                          {"_id": 0, "id": 1, "name": 1, "odoo_partner_id": 1}).to_list(10000)}


# ── mirror of Odoo contacts ───────────────────────────────────────────────
async def sync_mirror(s: dict) -> int:
    import odoo
    rows = await odoo.call(s, "res.partner", "search_read", [[["email", "!=", False]]], {"fields": await _fields(s), "limit": 20000})
    seen = []
    for p in rows or []:
        email = str(p.get("email") or "").strip().lower()
        if "@" not in email:
            continue
        comp = p.get("commercial_partner_id") or [p["id"], p.get("name")]
        doc = {"odoo_id": p["id"], "name": p.get("name") or email, "email": email, "phone": p.get("phone") or p.get("mobile") or "",
               "function": p.get("function") or "", "is_company": bool(p.get("is_company")), "company_odoo_id": comp[0],
               "company_name": comp[1] if comp[0] != p["id"] else (p.get("name") or ""), "synced_at": C.iso()}
        await C.db().contacts.update_one({"odoo_id": p["id"]}, {"$set": doc}, upsert=True)
        seen.append(p["id"])
    if rows is not None:
        await C.db().contacts.delete_many({"odoo_id": {"$nin": seen}})     # archived or deleted in Odoo
    return len(seen)


async def contact_for(email: str) -> Optional[dict]:
    email = (email or "").strip().lower()
    if "@" not in email:
        return None
    rows = await C.db().contacts.find({"email": email}, {"_id": 0}).sort("is_company", 1).to_list(5)
    return rows[0] if rows else None


@router.get("/contacts")
async def search_contacts(request: Request, q: str = "", customer_id: str = ""):
    """Search the Odoo contacts (name, e-mail, company)."""
    await C.require_page(request, "tickets", "customers", "live")
    query: dict = {}
    if customer_id:
        cu = await C.db().customers.find_one({"id": customer_id}, {"_id": 0, "odoo_partner_id": 1})
        query["company_odoo_id"] = (cu or {}).get("odoo_partner_id") or -1
    words = [w for w in re.split(r"\s+", q.strip())[:5] if w]
    if words:
        query["$and"] = [{"$or": [{f: {"$regex": re.escape(w[:60]), "$options": "i"}} for f in ("name", "email", "company_name")]} for w in words]
    rows = await C.db().contacts.find(query, {"_id": 0}).sort([("company_name", 1), ("name", 1)]).to_list(40)
    by_p = await _customers_by_partner()
    return {"contacts": [_public(r, by_p.get(r.get("company_odoo_id"))) for r in rows],
            "total": await C.db().contacts.count_documents({})}


class ContactIn(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=254)
    phone: str = Field("", max_length=40)
    function: str = Field("", max_length=80)
    customer_id: str = Field(..., min_length=1, max_length=64)


@router.post("/contacts")
async def create_contact(body: ContactIn, request: Request):
    """A new person — made in Odoo under the customer, then mirrored and linked here."""
    import accounts
    import odoo
    staff = await C.require_page(request, "tickets", "customers", "live")
    email = body.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(400, "That is not an e-mail address")
    c = await C.db().customers.find_one({"id": body.customer_id}, {"_id": 0})
    if not c or not c.get("odoo_partner_id"):
        raise HTTPException(400, "This customer is not in Odoo yet")
    existing = await contact_for(email)
    if existing:
        raise HTTPException(409, f"{existing['name']} already has this address in Odoo ({existing.get('company_name') or 'no company'})")
    s = await odoo.odoo_settings()
    if not odoo.ready(s):
        raise HTTPException(400, "Odoo is not connected")
    try:
        vals = {"name": body.name.strip(), "email": email, "phone": body.phone or False, "function": body.function or False,
                "parent_id": c["odoo_partner_id"], "type": "contact", "comment": f"Made in Noxdock by {staff['name']}"}
        tags = await odoo.kind_tag_commands(s, c.get("kind"))      # a person gets the same tag as their customer
        if tags:
            vals["category_id"] = tags
        pid = await odoo.call(s, "res.partner", "create", [vals])
    except odoo.OdooError as e:
        raise HTTPException(502, str(e))
    doc = {"odoo_id": pid, "name": body.name.strip(), "email": email, "phone": body.phone, "function": body.function, "is_company": False,
           "company_odoo_id": c["odoo_partner_id"], "company_name": c["name"], "synced_at": C.iso()}
    await C.db().contacts.update_one({"odoo_id": pid}, {"$set": doc}, upsert=True)
    await C.db().customers.update_one({"id": c["id"]}, {"$addToSet": {"contact_emails": email}})
    await accounts.index({**c, "contact_emails": [*(c.get("contact_emails") or []), email]})
    await accounts.link_open()
    await C.audit(staff, "contact.created", body.name, customer=c["name"], odoo_id=pid)
    link_later(c["id"])
    return _public(doc, c)


# ── a ticket's person ─────────────────────────────────────────────────────
@router.get("/tickets/{tid}/contact")
async def ticket_contact(tid: str, request: Request):
    """The Odoo contact behind the ticket's e-mail address, or a proposal to make one."""
    await C.require_page(request, "tickets")
    t = await C.db().tickets.find_one({"id": tid}, {"_id": 0, "id": 1, "customer_email": 1, "customer_name": 1, "account": 1, "contact_odoo_id": 1,
                                                    "sender_unverified": 1, "sender_check": 1})
    if not t:
        raise HTTPException(404, "Not found")
    if t.get("sender_unverified") and not t.get("contact_odoo_id"):
        # never show (or propose) a customer's contact for a sender who could be anyone
        return {"contact": None, "suggest": None, "unverified": (t.get("sender_check") or {}).get("detail") or True}
    by_p = await _customers_by_partner()
    if t.get("contact_odoo_id"):
        c = await C.db().contacts.find_one({"odoo_id": t["contact_odoo_id"]}, {"_id": 0})
        if c:
            return {"contact": _public(c, by_p.get(c.get("company_odoo_id"))), "suggest": None}
    c = await contact_for(t.get("customer_email", ""))
    if c:
        return {"contact": _public(c, by_p.get(c.get("company_odoo_id"))), "suggest": None}
    email = (t.get("customer_email") or "").strip().lower()
    if "@" not in email:
        return {"contact": None, "suggest": None}
    acc = (t.get("account") or {})
    customer = {"id": acc["id"], "name": acc.get("name")} if acc.get("id") else None
    return {"contact": None, "suggest": {"email": email, "name": (t.get("customer_name") or "").strip() or email.split("@")[0].replace(".", " ").title(),
                                          "customer": customer}}


class TicketContactIn(BaseModel):
    odoo_id: Optional[int] = None


@router.post("/tickets/{tid}/sender-verified")
async def sender_verified(tid: str, request: Request):
    """A colleague checked (by phone, say) that this e-mail really came from that sender: link it like any other."""
    staff = await C.require_page(request, "tickets")
    t = await C.db().tickets.find_one({"id": tid}, {"_id": 0})
    if not t or not t.get("sender_unverified"):
        raise HTTPException(404, "Not found")
    import accounts
    acc = await accounts.match(platform=t.get("platform", ""), tenant_id=t.get("tenant_id", ""), email=t.get("customer_email", ""))
    ev = {"at": C.iso(), "by": staff["name"], "text": f"Sender confirmed by {staff['name']}" + (f" — customer: {acc['name']}" if acc else "")}
    await C.db().tickets.update_one({"id": tid}, {"$set": {"sender_unverified": False, "account": acc or t.get("account"), "updated_at": C.iso()}, "$push": {"events": ev}})
    await C.audit(staff, "ticket.sender_confirmed", tid, email=t.get("customer_email"))
    t = await C.db().tickets.find_one({"id": tid}, {"_id": 0})
    from realtime import hub
    await hub.ticket_changed(t, "ticket.updated")
    return {"ok": True, "account": acc}


@router.put("/tickets/{tid}/contact")
async def set_ticket_contact(tid: str, body: TicketContactIn, request: Request):
    """Pick the Odoo contact this ticket is about; the ticket follows that contact's customer."""
    staff = await C.require_page(request, "tickets")
    t = await C.db().tickets.find_one({"id": tid}, {"_id": 0, "id": 1, "number": 1})
    if not t:
        raise HTTPException(404, "Not found")
    if not body.odoo_id:
        await C.db().tickets.update_one({"id": tid}, {"$unset": {"contact_odoo_id": ""}})
        return {"contact": None}
    c = await C.db().contacts.find_one({"odoo_id": body.odoo_id}, {"_id": 0})
    if not c:
        raise HTTPException(400, "Unknown Odoo contact")
    cust = (await _customers_by_partner()).get(c.get("company_odoo_id"))
    upd = {"contact_odoo_id": c["odoo_id"]}
    if cust:
        upd["account"] = {"id": cust["id"], "name": cust["name"], "match": "contact"}
    await C.db().tickets.update_one({"id": tid}, {"$set": upd, "$push": {"events": {"at": C.iso(), "by": staff["name"],
                                                                                    "text": f"Contact: {c['name']}" + (f" ({cust['name']})" if cust else "")}}})
    await C.audit(staff, "ticket.contact", f"#{t['number']}", contact=c["name"])
    return {"contact": _public(c, cust), "account": upd.get("account")}


# ── the customer's accounts on Clara, Campaigns and VDC ───────────────────
def _base(p: dict) -> Optional[str]:
    base = (C.env(f"SYNC_URL_{p['id'].upper()}") or p.get("base_url") or "").rstrip("/")
    host = (re.match(r"^https?://([^/:]+)", base) or [None, ""])[1]
    if not (base.startswith("https://") or (base.startswith("http://") and (host in ("localhost", "127.0.0.1") or "." not in host))):
        return None
    return base


async def _signed(p: dict, path: str, payload: dict) -> Optional[dict]:
    """A signed POST to one of Clara, Campaigns, VDC (the same HMAC the platforms check with verify_from_noxdock)."""
    from integrations import sign
    base = _base(p)
    if not base:
        return None
    body = json.dumps(payload).encode()
    ts = int(time.time())
    auth = f"Noxdock noxdock:{ts}:{sign(_psecret(p), ts, 'POST', path, body)}"
    async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
        r = await client.post(base + path, content=body, headers={"Authorization": auth, "Content-Type": "application/json"})
    if r.status_code != 200:
        raise RuntimeError(f"{p['id']}: HTTP {r.status_code}")
    return r.json() or {}


async def _ask(p: dict, emails: list) -> Optional[list]:
    out = await _signed(p, ACCOUNTS_PATH, {"emails": emails})
    return None if out is None else (out.get("accounts") or [])


@router.get("/platforms/{pid}/tenants")
async def platform_tenants(pid: str, request: Request, q: str = ""):
    """The environments on one platform (Clara sites, Campaigns workspaces, VDC websites), to link a customer to."""
    await C.require_page(request, "customers")
    p = await C.db().platforms.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(404, "Unknown platform")
    try:
        out = await _signed(p, "/api/noxdock/tenants", {"q": q.strip()[:80]})
    except (httpx.HTTPError, RuntimeError) as e:
        raise HTTPException(502, f"{p.get('name') or pid} didn't answer ({e}) — is it linked to Noxdock and deployed?")
    if out is None:
        raise HTTPException(400, f"{p.get('name') or pid} has no address set in Noxdock")
    return {"platform": pid, "name": p.get("name") or pid, "tenants": out.get("tenants") or []}


async def link_platforms(cid: str) -> dict:
    """Ask every platform which accounts belong to this customer's people; link the sites they work on."""
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        return {"skipped": "unknown customer"}
    emails = sorted({e for e in [(c.get("email") or "").lower(), *(c.get("contact_emails") or []), *(c.get("manual_emails") or [])] if "@" in e})
    if not emails:
        return {"accounts": 0}
    found, errors = [], []
    for p in await C.db().platforms.find({"id": {"$in": list(PLATFORMS)}, "enabled": {"$ne": False}}, {"_id": 0}).to_list(10):
        try:
            rows = await _ask(p, emails)
        except Exception as e:  # noqa: BLE001 — one platform down must not stop the others
            errors.append(str(e)[:120])
            continue
        for a in rows or []:
            for t in a.get("tenants") or [{}]:
                found.append({"platform": p["id"], "email": a.get("email"), "name": a.get("name") or "", "tenant_id": t.get("tenant_id") or "",
                              "tenant_name": t.get("tenant_name") or "", "role": t.get("role") or ""})
    platforms = list(c.get("platforms") or [])
    added = 0
    for f in found:
        if f["tenant_id"] and not any(x.get("platform") == f["platform"] and x.get("tenant_id") == f["tenant_id"] for x in platforms):
            platforms.append({"platform": f["platform"], "tenant_id": f["tenant_id"], "tenant_name": f["tenant_name"], "auto": True})
            added += 1
    await C.db().customers.update_one({"id": cid}, {"$set": {"platform_accounts": found, "platforms": platforms,
                                                             "platforms_checked_at": C.iso(), "platforms_error": "; ".join(errors) or None}})
    if added:
        import accounts
        await accounts.link_open()
    return {"accounts": len(found), "added": added, "errors": errors}


async def link_all() -> dict:
    n = 0
    for c in await C.db().customers.find({}, {"_id": 0, "id": 1}).to_list(5000):
        await link_platforms(c["id"])
        n += 1
    return {"customers": n}


def link_later(cid: str):
    import asyncio

    async def run():
        try:
            await link_platforms(cid)
        except Exception as e:  # noqa: BLE001
            logger.warning("link platforms %s: %s", cid, e)
    asyncio.get_event_loop().create_task(run())


@router.post("/customers/{cid}/link-platforms")
async def relink(cid: str, request: Request):
    await C.require_page(request, "customers")
    return await link_platforms(cid)


@router.get("/customers/{cid}/people")
async def customer_people(cid: str, request: Request):
    """The customer's Odoo contacts, each with their accounts on Clara, Campaigns and VDC."""
    await C.require_page(request, "customers", "tickets")
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Not found")
    rows = await C.db().contacts.find({"company_odoo_id": c.get("odoo_partner_id") or -1}, {"_id": 0}).sort([("is_company", -1), ("name", 1)]).to_list(200)
    acc = c.get("platform_accounts") or []
    people = []
    for r in rows:
        people.append({**_public(r), "accounts": [{k: a[k] for k in ("platform", "tenant_id", "tenant_name", "role")} for a in acc if a.get("email") == r["email"]]})
    known = {r["email"] for r in rows}
    others = [a for a in acc if a.get("email") not in known]
    return {"people": people, "other_accounts": others, "checked_at": c.get("platforms_checked_at"), "error": c.get("platforms_error")}
