"""Odoo (koodh.odoo.com): customers, products, invoices — and services that follow the payments.

* Connection: Odoo's external API (JSON-RPC, execute_kw) with a dedicated Odoo user and its API key
  (Settings → Odoo; the key is stored encrypted and never shown again).
* Customers are made in Noxdock and appear in Odoo as a contact (res.partner) — or an existing Odoo contact is linked.
  A customer gets platforms (a Clara site, a Campaigns workspace, a VDC application) and services, each service
  an Odoo product with its price and period.
* Products (product.product that can be sold) and invoices (account.move, out_invoice/out_refund) are read from
  Odoo every 15 minutes; Billing in Noxdock shows them per customer, open and overdue.
* Payment rules: X days past the due date → remind (task for Payments), pause or stop the customer's services.
  A rule proposes by default — an admin approves the action — or, when an admin set it to automatic, acts by itself.
  Paid again: services paused by a rule are switched back on automatically. A customer can be excluded.
  The service action goes to the platform (signed POST {platform}/api/noxdock/service); a platform that can't do
  it yet gets a task for a colleague instead, so nothing is ever left half-done.
"""
import asyncio
import json
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from typing import List, Optional

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, model_validator

import core as C


def _psecret(p):
    from integrations import platform_secret
    return platform_secret(p)

router = APIRouter(prefix="/api", tags=["odoo"])
logger = logging.getLogger("noxdock.odoo")
EVERY = 15 * 60
PERIODS = ("monthly", "quarterly", "yearly", "once")
SERVICE_STATES = ("active", "paused", "stopped")
RULE_ACTIONS = ("remind", "pause", "stop")
DEFAULT_RULES = [
    {"id": "r-remind", "days": 7, "action": "remind", "mode": "auto", "enabled": True},
    {"id": "r-pause", "days": 30, "action": "pause", "mode": "propose", "enabled": True},
    {"id": "r-stop", "days": 60, "action": "stop", "mode": "propose", "enabled": True},
]


# ── settings & client ─────────────────────────────────────────────────────
async def odoo_settings() -> dict:
    s = await C.db().settings.find_one({"_id": "odoo"}, {"_id": 0}) or {}
    s.setdefault("rules", [dict(r) for r in DEFAULT_RULES])
    return s


def public_settings(s: dict) -> dict:
    return {"url": s.get("url", ""), "db": s.get("db", ""), "login": s.get("login", ""), "has_key": bool(s.get("api_key")),
            "enabled": bool(s.get("enabled")), "uid": s.get("uid"), "version": s.get("version"), "last_sync_at": s.get("last_sync_at"),
            "last_error": s.get("last_error"), "rules": s.get("rules"), "products": s.get("product_count", 0)}


def ready(s: dict) -> bool:
    return bool(s.get("enabled") and s.get("url") and s.get("db") and s.get("login") and s.get("api_key"))


class OdooError(RuntimeError):
    pass


async def _rpc(url: str, service: str, method: str, args: list):
    body = {"jsonrpc": "2.0", "method": "call", "params": {"service": service, "method": method, "args": args}, "id": 1}
    try:
        async with httpx.AsyncClient(timeout=40, follow_redirects=False) as c:
            r = await c.post(url.rstrip("/") + "/jsonrpc", json=body)
    except httpx.HTTPError as e:
        raise OdooError(f"Odoo not reachable ({type(e).__name__})")
    if r.status_code != 200:
        raise OdooError(f"Odoo HTTP {r.status_code}")
    data = r.json()
    if data.get("error"):
        err = data["error"].get("data", {}).get("message") or data["error"].get("message") or "error"
        raise OdooError(str(err)[:300])
    return data.get("result")


async def uid_for(s: dict) -> int:
    if s.get("uid"):
        return s["uid"]
    uid = await _rpc(s["url"], "common", "authenticate", [s["db"], s["login"], C.decrypt(s["api_key"]), {}])
    if not uid:
        raise OdooError("Odoo refused the login or API key")
    await C.db().settings.update_one({"_id": "odoo"}, {"$set": {"uid": uid}})
    return uid


async def call(s: dict, model: str, method: str, args: list, kw: Optional[dict] = None):
    uid = await uid_for(s)
    return await _rpc(s["url"], "object", "execute_kw", [s["db"], uid, C.decrypt(s["api_key"]), model, method, args, kw or {}])


# ── settings routes ───────────────────────────────────────────────────────
class OdooSettingsIn(BaseModel):
    url: Optional[str] = Field(None, max_length=200)
    db: Optional[str] = Field(None, max_length=100)
    login: Optional[str] = Field(None, max_length=200)
    api_key: Optional[str] = Field(None, max_length=200)     # write-only
    enabled: Optional[bool] = None


@router.get("/odoo/settings")
async def get_settings(request: Request):
    await C.require_manager(request)
    return public_settings(await odoo_settings())


@router.put("/odoo/settings")
async def put_settings(body: OdooSettingsIn, request: Request):
    admin = await C.require_manager(request)
    upd = {}
    if body.url is not None:
        url = body.url.strip().rstrip("/")
        if url and not re.match(r"^https://[a-z0-9.-]+$", url):
            raise HTTPException(400, "Use the address of your Odoo, like https://koodh.odoo.com")
        upd["url"] = url
    for k in ("db", "login"):
        v = getattr(body, k)
        if v is not None:
            upd[k] = v.strip()
    if body.api_key:
        upd["api_key"] = C.encrypt(body.api_key.strip())
    if body.enabled is not None:
        upd["enabled"] = body.enabled
    if {"url", "db", "login", "api_key"} & set(upd):
        upd["uid"] = None           # sign in again with the new details
    await C.db().settings.update_one({"_id": "odoo"}, {"$set": upd}, upsert=True)
    await C.audit(admin, "odoo.settings", "", **{k: ("(set)" if k == "api_key" else v) for k, v in upd.items()})
    return public_settings(await odoo_settings())


@router.post("/odoo/test")
async def test(request: Request):
    await C.require_manager(request)
    s = await odoo_settings()
    if not (s.get("url") and s.get("db") and s.get("login") and s.get("api_key")):
        raise HTTPException(400, "Fill in the address, database, login and API key first")
    try:
        ver = await _rpc(s["url"], "common", "version", [])
        s["uid"] = None
        uid = await uid_for(s)
        me = await call(s, "res.users", "read", [[uid]], {"fields": ["name", "company_id"]})
    except OdooError as e:
        raise HTTPException(400, str(e))
    version = (ver or {}).get("server_version")
    await C.db().settings.update_one({"_id": "odoo"}, {"$set": {"version": version}})
    return {"ok": True, "version": version, "user": me[0]["name"] if me else None, "company": (me[0].get("company_id") or [None, None])[1] if me else None}


# ── sync from Odoo ────────────────────────────────────────────────────────
PRODUCT_FIELDS = ["id", "display_name", "default_code", "list_price", "type", "active", "uom_id", "categ_id", "description_sale"]
INVOICE_FIELDS = ["id", "name", "partner_id", "commercial_partner_id", "invoice_date", "invoice_date_due", "amount_total", "amount_residual",
                  "payment_state", "state", "move_type", "currency_id", "invoice_origin", "ref"]


async def sync_products(s: dict) -> int:
    rows = await call(s, "product.product", "search_read", [[["sale_ok", "=", True]]], {"fields": PRODUCT_FIELDS, "limit": 2000})
    for p in rows:
        doc = {"odoo_id": p["id"], "name": p.get("display_name"), "code": p.get("default_code") or "", "price": p.get("list_price") or 0,
               "type": p.get("type"), "active": p.get("active", True), "category": (p.get("categ_id") or [None, ""])[1],
               "uom": (p.get("uom_id") or [None, ""])[1], "description": (p.get("description_sale") or "")[:1000], "synced_at": C.iso()}
        await C.db().products.update_one({"odoo_id": p["id"]}, {"$set": doc}, upsert=True)
    await C.db().settings.update_one({"_id": "odoo"}, {"$set": {"product_count": len(rows)}})
    return len(rows)


PARTNER_FIELDS = ["id", "name", "is_company", "email", "phone", "vat", "street", "zip", "city", "country_id", "customer_rank", "active", "category_id"]

# Every customer is either a private or a business customer. In Odoo this is a contact tag (res.partner.category);
# Noxdock makes both tags when they are missing and never saves a customer without one.
KIND_TAGS = {"private": "Particulier", "business": "Zakelijk"}
_kind_tag_ids: dict = {}


async def kind_tag_ids(s: dict) -> dict:
    """{"private": id, "business": id} — the two Odoo tags, made once if they don't exist yet."""
    key = f"{s.get('url')}|{s.get('db')}"
    have = _kind_tag_ids.get(key) or {}
    if len(have) == 2:
        return dict(have)
    for kind, name in KIND_TAGS.items():
        found = await call(s, "res.partner.category", "search", [[["name", "=ilike", name]]], {"limit": 1})
        have[kind] = found[0] if found else await call(s, "res.partner.category", "create", [{"name": name}])
    _kind_tag_ids[key] = have
    return dict(have)


def kind_from_tags(tag_ids: list, ids: dict) -> Optional[str]:
    have = set(tag_ids or [])
    kinds = [k for k, tid in ids.items() if tid in have]
    return kinds[0] if len(kinds) == 1 else None


async def kind_tag_commands(s: dict, kind: Optional[str]) -> list:
    """Odoo x2many commands that leave exactly one kind tag on a contact (other tags stay)."""
    if kind not in KIND_TAGS:
        return []
    try:
        ids = await kind_tag_ids(s)
    except Exception as e:  # noqa: BLE001 — the contact is still saved; the tag can be set again by saving once more
        logger.warning("Odoo tags for private/business: %s", e)
        return []
    return [[4, ids[kind]]] + [[3, tid] for k, tid in ids.items() if k != kind]
_SYNCED = ("name", "company", "email", "phone", "vat", "street", "zip", "city", "country")


async def sync_customers(s: dict) -> dict:
    """Odoo's customers appear in Noxdock: companies and private customers with a confirmed sale or a posted invoice
    (Odoo's customer_rank), and also everyone with a quote, even one in draft, sent or cancelled — Odoo only raises
    customer_rank once a quote is confirmed, so prospects with an open quote would otherwise be missing.
    Noxdock never fires flows for them — they are existing customers, not new ones. Odoo is leading for the
    contact data it syncs; Noxdock's own fields (platforms, services, payment, …) are never touched."""
    quoted = await quoted_partners(s)
    try:
        tags = await kind_tag_ids(s)
    except Exception:  # noqa: BLE001
        tags = {}
    who = ["|", ["customer_rank", ">", 0], ["id", "in", quoted]] if quoted else [["customer_rank", ">", 0]]
    rows = await call(s, "res.partner", "search_read", [[["parent_id", "=", False], *who]],
                      {"fields": PARTNER_FIELDS, "limit": 5000})
    import accounts
    existing = {c["odoo_partner_id"]: c for c in await C.db().customers.find({"odoo_partner_id": {"$ne": None}}, {"_id": 0}).to_list(10000)}
    added = updated = 0
    for p in rows or []:
        country = (p.get("country_id") or [None, ""])
        data = {"name": p.get("name") or f"Odoo #{p['id']}", "company": bool(p.get("is_company")), "email": p.get("email") or "",
                "phone": p.get("phone") or "", "vat": (p.get("vat") or "").replace(" ", "").upper() or None,
                "street": p.get("street") or "", "zip": p.get("zip") or "", "city": p.get("city") or "",
                "country": await _country_code(s, country[0]) if country[0] else "",
                "kind": kind_from_tags(p.get("category_id"), tags) if tags else None}
        c = existing.get(p["id"])
        if c:
            if not data["kind"]:
                data.pop("kind")          # no tag in Odoo (yet): keep what Noxdock knows
            changes = {k: v for k, v in data.items() if (c.get(k) or "") != (v or "")}
            if changes:
                await C.db().customers.update_one({"id": c["id"]}, {"$set": {**changes, "updated_at": C.iso()}})
                await accounts.index({**c, **changes})
                updated += 1
            continue
        c = {"id": C.new_id(), **data, "platforms": [], "services": [], "quote_products": [], "odoo_partner_id": p["id"],
             "odoo_error": None, "payment": None, "from_odoo": True, "created_at": C.iso(), "updated_at": C.iso(), "created_by": "Odoo"}
        await C.db().customers.insert_one(dict(c))
        await accounts.index(c)
        added += 1
    return {"added": added, "updated": updated, "in_odoo": len(rows or [])}


async def quoted_partners(s: dict) -> list:
    """The companies (or private customers) behind every quote and sales order in Odoo, cancelled ones included."""
    orders = await call(s, "sale.order", "search_read", [[]], {"fields": ["partner_id"], "limit": 10000}) or []
    pids = sorted({o["partner_id"][0] for o in orders if o.get("partner_id")})
    if not pids:
        return []
    rows = await call(s, "res.partner", "read", [pids], {"fields": ["commercial_partner_id"]}) or []
    return sorted({(r.get("commercial_partner_id") or [r["id"]])[0] for r in rows})


_country_cache: dict = {}


async def _country_code(s: dict, country_id: int) -> str:
    if country_id not in _country_cache:
        r = await call(s, "res.country", "read", [[country_id]], {"fields": ["code"]})
        _country_cache[country_id] = ((r or [{}])[0].get("code") or "").upper()
    return _country_cache[country_id]


def _day(v) -> Optional[str]:
    return v if isinstance(v, str) and v else None


async def sync_invoices(s: dict) -> int:
    domain = [["move_type", "in", ["out_invoice", "out_refund"]], ["state", "=", "posted"]]   # all of them: the customer's full history
    rows = await call(s, "account.move", "search_read", [domain], {"fields": INVOICE_FIELDS, "limit": 5000, "order": "invoice_date desc"})
    customers = {c["odoo_partner_id"]: c for c in await C.db().customers.find({"odoo_partner_id": {"$ne": None}}, {"_id": 0, "id": 1, "odoo_partner_id": 1}).to_list(5000)}
    before = {i["odoo_id"]: i.get("payment_state") for i in await C.db().invoices.find({"odoo_id": {"$in": [m["id"] for m in rows]}}, {"_id": 0, "odoo_id": 1, "payment_state": 1}).to_list(10000)}
    paid_now = []
    for m in rows:
        partner = (m.get("commercial_partner_id") or m.get("partner_id") or [None, ""])
        cust = customers.get(partner[0]) or customers.get((m.get("partner_id") or [None])[0])
        doc = {"odoo_id": m["id"], "number": m.get("name"), "partner_id": partner[0], "partner_name": partner[1], "customer_id": cust["id"] if cust else None,
               "date": _day(m.get("invoice_date")), "due": _day(m.get("invoice_date_due")), "total": m.get("amount_total") or 0,
               "open": m.get("amount_residual") or 0, "payment_state": m.get("payment_state"), "kind": "refund" if m.get("move_type") == "out_refund" else "invoice",
               "currency": (m.get("currency_id") or [None, "EUR"])[1], "origin": m.get("invoice_origin") or m.get("ref") or "", "synced_at": C.iso()}
        await C.db().invoices.update_one({"odoo_id": m["id"]}, {"$set": doc}, upsert=True)
        if m["id"] in before and before[m["id"]] not in ("paid", "in_payment") and doc["payment_state"] in ("paid", "in_payment") and doc["customer_id"]:
            paid_now.append(doc)
    if 0 < len(rows) < 5000:          # cancelled, deleted or back to draft in Odoo: no longer an invoice here, so it can't stay "late" for ever
        await C.db().invoices.update_many({"odoo_id": {"$nin": [m["id"] for m in rows]}, "open": {"$gt": 0}}, {"$set": {"open": 0, "payment_state": "cancelled"}})
    if paid_now:
        import flows
        for inv in paid_now:
            c = await C.db().customers.find_one({"id": inv["customer_id"]}, {"_id": 0}) or {}
            await flows.fire("invoice_paid", {"invoice": {k: v for k, v in inv.items() if k != "synced_at"}, "customer": _public_customer(c) if c else {}})
    return len(rows)


SYNC_STEPS = [("products", "Products"), ("customers", "Customers"), ("people", "Contacts"), ("contacts", "Contact persons"),
              ("invoices", "Invoices"), ("quotes", "Quotes"), ("detected", "Services from the latest invoice"), ("dates", "Next invoice dates"),
              ("actions", "Payment rules"), ("linked", "Linking e-mails and tickets"), ("platforms", "Accounts on Clara, Campaigns, VDC")]
progress: dict = {"running": False, "steps": [], "started_at": None, "finished_at": None, "error": None, "reason": ""}


def _summary(v) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "done" if v else ""
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, (list, tuple)):
        return f"{len(v)}"
    if isinstance(v, dict):
        return ", ".join(f"{x} {k.replace('_', ' ')}" for k, x in v.items() if isinstance(x, (int, float)) and not isinstance(x, bool))[:120]
    return str(v)[:120]


async def _tell():
    try:
        from realtime import hub
        await hub.to_all_staff({"t": "odoo.sync", **progress})
    except Exception:  # noqa: BLE001 — the bubble then catches up via /odoo/sync-status
        pass


async def sync_once(reason: str = "") -> dict:
    s = await odoo_settings()
    if not ready(s):
        return {"skipped": "Odoo is not set up"}
    progress.update(running=True, started_at=C.iso(), finished_at=None, error=None, reason=reason,
                    steps=[{"key": k, "label": l, "state": "waiting", "result": ""} for k, l in SYNC_STEPS])
    await _tell()
    out, err = {}, None
    import accounts
    import contacts
    import quotes
    import detect

    async def step(key, fn, required=False):
        st = next(x for x in progress["steps"] if x["key"] == key)
        st["state"] = "running"
        await _tell()
        try:
            out[key] = await fn()
            st.update(state="done", result=_summary(out[key]))
        except OdooError as e:
            st.update(state="failed", result=str(e)[:160])
            if required:
                raise
            logger.warning("odoo %s: %s", key, e)
            out[key] = None
        except Exception as e:  # noqa: BLE001 — the extras never block invoices and payment rules
            st.update(state="failed", result=str(e)[:160])
            if required:
                raise
            logger.warning("odoo %s: %s", key, e)
            out[key] = None
        await _tell()

    try:
        await step("products", lambda: sync_products(s), required=True)
        await step("customers", lambda: sync_customers(s))
        await step("people", lambda: contacts.sync_mirror(s))
        await step("contacts", lambda: accounts.sync_contacts(s))
        await step("invoices", lambda: sync_invoices(s), required=True)
        await step("quotes", lambda: quotes.import_from_odoo(s))
        await step("detected", detect.auto_fill)
        await step("dates", detect.refresh_dates)
        await step("actions", apply_rules, required=True)
        await step("linked", accounts.link_open, required=True)
        await step("platforms", contacts.link_all)
    except OdooError as e:
        err = str(e)
        if "refused" in err:
            await C.db().settings.update_one({"_id": "odoo"}, {"$set": {"uid": None}})
    finally:
        for x in progress["steps"]:
            if x["state"] in ("waiting", "running"):
                x["state"] = "skipped"
        progress.update(running=False, finished_at=C.iso(), error=err)
        await _tell()
    await C.db().settings.update_one({"_id": "odoo"}, {"$set": {"last_sync_at": C.iso(), "last_error": err}})
    return {**out, "error": err}


@router.get("/odoo/sync-status")
async def sync_status(request: Request):
    await C.current_staff(request)
    s = await odoo_settings()
    return {**progress, "connected": ready(s), "last_sync_at": s.get("last_sync_at"), "last_error": s.get("last_error")}


_lock = asyncio.Lock()
REFRESH_AFTER = 60          # seconds: a page refresh within a minute of the last sync doesn't sync again


async def sync_locked(reason: str = "") -> dict:
    """One sync at a time — the loop every 15 minutes, the Sync button and page refreshes share it."""
    async with _lock:
        out = await sync_once(reason)
    try:
        from realtime import hub
        await hub.to_all_staff({"t": "odoo.synced", "at": C.iso(), "error": out.get("error")})
    except Exception:  # noqa: BLE001 — the pages then pick it up on their next load
        logger.exception("odoo.synced")
    return out


@router.post("/odoo/sync")
async def sync_now(request: Request):
    staff = await C.require_admin(request)
    return await sync_locked(f"Sync button — {staff.get('name') or staff.get('email')}")


@router.post("/odoo/refresh")
async def refresh(request: Request):
    """Opening or refreshing Noxdock: sync Odoo in the background when the last sync is over a minute old.
    The pages reload themselves when the 'odoo.synced' message arrives."""
    await C.current_staff(request)
    s = await odoo_settings()
    if not ready(s):
        return {"started": False, "reason": "Odoo is not set up"}
    if _lock.locked():
        return {"started": False, "reason": "running", "last_sync_at": s.get("last_sync_at")}
    last = s.get("last_sync_at")
    try:
        age = (C.now() - datetime.fromisoformat(last)).total_seconds() if last else None
    except ValueError:
        age = None
    if age is not None and age < REFRESH_AFTER:
        return {"started": False, "reason": "fresh", "last_sync_at": last}
    staff = await C.current_staff(request)
    asyncio.create_task(_bg(f"Page opened — {staff.get('name') or staff.get('email')}"))
    return {"started": True, "last_sync_at": last}


async def _bg(reason: str):
    try:
        await sync_locked(reason)
    except Exception:  # noqa: BLE001
        logger.exception("odoo refresh")


async def loop():
    await asyncio.sleep(40)
    while True:
        try:
            await sync_locked("Every 15 minutes")
        except Exception:  # noqa: BLE001
            logger.exception("odoo sync")
        await asyncio.sleep(EVERY)


async def quotes_loop():
    """Quotes are followed more often than the rest: a signature or a reply should show up within minutes."""
    await asyncio.sleep(70)
    import quotes
    while True:
        try:
            if ready(await odoo_settings()):
                try:
                    await quotes.follow_all()
                except Exception:  # noqa: BLE001 — a broken quote must never stop customers' replies from coming in
                    logger.exception("quotes")
                import conversations
                await conversations.follow_all()
        except Exception:  # noqa: BLE001
            logger.exception("conversations")
        await asyncio.sleep(QUOTES_EVERY)


QUOTES_EVERY = 3 * 60


def start_loop():
    if os.environ.get("NOXDOCK_ODOO_LOOP", "1") != "0":
        asyncio.get_event_loop().create_task(loop())
        asyncio.get_event_loop().create_task(quotes_loop())


# ── customers ─────────────────────────────────────────────────────────────
class PlatformLink(BaseModel):
    platform: str = Field(max_length=20)
    tenant_id: str = Field("", max_length=80)
    tenant_name: str = Field(max_length=120)


class ChosenProduct(BaseModel):
    odoo_id: int
    qty: float = Field(1, gt=0, le=100000)


class CustomerIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    kind: Optional[str] = Field(None, pattern="^(private|business)$")   # required: checked in the routes with a clear message
    company: bool = True
    email: str = Field("", max_length=200)
    phone: str = Field("", max_length=60)
    vat: str = Field("", max_length=40)
    street: str = Field("", max_length=200)
    zip: str = Field("", max_length=20)
    city: str = Field("", max_length=100)
    country: str = Field("BE", max_length=2)
    platforms: List[PlatformLink] = Field(default_factory=list, max_length=30)
    no_auto_actions: bool = False      # never pause/stop this customer automatically
    odoo_partner_id: Optional[int] = None   # link an existing Odoo contact instead of making one
    products: List[ChosenProduct] = Field(default_factory=list, max_length=50)   # for the first quote (a flow uses them)

    @model_validator(mode="before")
    @classmethod
    def _null_is_empty(cls, data):
        """Customers imported from Odoo have null for what Odoo doesn't know (VAT, …); the edit form sends that back as is."""
        return {k: v for k, v in data.items() if v is not None} if isinstance(data, dict) else data


async def _country_id(s: dict, code: str) -> Optional[int]:
    if not code:
        return None
    ids = await call(s, "res.country", "search", [[["code", "=", code.upper()]]], {"limit": 1})
    return ids[0] if ids else None


async def _partner_vals(s: dict, c: dict) -> dict:
    vals = {"name": c["name"], "is_company": bool(c.get("company")), "email": c.get("email") or False, "phone": c.get("phone") or False,
            "vat": c.get("vat") or False, "street": c.get("street") or False, "zip": c.get("zip") or False, "city": c.get("city") or False,
            "comment": "Made in Noxdock (Koodh Support)"}
    tags = await kind_tag_commands(s, c.get("kind"))
    if tags:
        vals["category_id"] = tags
    cid = await _country_id(s, c.get("country") or "")
    if cid:
        vals["country_id"] = cid
    return vals


def _public_customer(c: dict) -> dict:
    return {k: c.get(k) for k in ("id", "name", "kind", "company", "email", "phone", "vat", "street", "zip", "city", "country", "platforms", "services",
                                   "odoo_partner_id", "odoo_error", "no_auto_actions", "payment", "created_at", "updated_at", "created_by", "quote_products")}


@router.get("/customers")
async def list_customers(request: Request, q: str = ""):
    await C.require_page(request, "customers")
    query = {}
    if q:
        rx = {"$regex": re.escape(q[:80]), "$options": "i"}
        query["$or"] = [{"name": rx}, {"email": rx}, {"vat": rx}, {"platforms.tenant_name": rx}]
        if len(q.strip()) >= 3:             # also by the number of an invoice or a quote, or a domain name
            found = set()
            for coll, key in ((C.db().invoices, "number"), (C.db().quotes, "name"), (C.db().domains, "name")):
                found |= {x.get("customer_id") for x in await coll.find({key: rx, "customer_id": {"$ne": None}}, {"_id": 0, "customer_id": 1}).to_list(500)}
            query["$or"].append({"id": {"$in": sorted(found)}})
    rows = await C.db().customers.find(query, {"_id": 0}).sort("name", 1).to_list(2000)
    return {"customers": [_public_customer(c) for c in rows]}


@router.get("/customers/{cid}")
async def get_customer(cid: str, request: Request):
    await C.require_page(request, "customers")
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Not found")
    inv = await C.db().invoices.find({"customer_id": cid}, {"_id": 0}).sort("date", -1).to_list(1000)
    for i in inv:
        i["days_late"] = _days_late(i)
    tickets = await C.db().tickets.find({"$or": [{"tenant_id": {"$in": [p["tenant_id"] for p in c.get("platforms") or [] if p.get("tenant_id")] or ["-"]}},
                                                 {"customer_email": c.get("email") or "-"}]},
                                        {"_id": 0, "id": 1, "number": 1, "subject": 1, "status": 1, "updated_at": 1}).sort("updated_at", -1).to_list(20)
    actions = await C.db().billing_actions.find({"customer_id": cid}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return {**_public_customer(c), "invoices": inv, "tickets": tickets, "actions": actions}


def _need_kind(body: CustomerIn):
    if body.kind not in KIND_TAGS:
        raise HTTPException(400, "Choose whether this is a private or a business customer")
    body.company = body.kind == "business"


@router.post("/customers")
async def add_customer(body: CustomerIn, request: Request):
    staff = await C.require_page(request, "customers")
    _need_kind(body)
    s = await odoo_settings()
    chosen = []
    for p in body.products:
        prod = await C.db().products.find_one({"odoo_id": p.odoo_id}, {"_id": 0})
        if not prod:
            raise HTTPException(400, f"Product {p.odoo_id} is not in Odoo's product list")
        chosen.append({"odoo_id": p.odoo_id, "name": prod["name"], "qty": p.qty, "price": prod.get("price")})
    c = {"id": C.new_id(), **body.model_dump(exclude={"odoo_partner_id", "products"}), "quote_products": chosen, "platforms": [p.model_dump() for p in body.platforms],
         "services": [], "odoo_partner_id": None, "odoo_error": None, "payment": None, "created_at": C.iso(), "updated_at": C.iso(),
         "created_by": staff["name"]}
    if body.vat:
        import accounts
        cc, num = accounts.split_vat(body.vat, body.country)
        vat_norm = ("GR" if cc == "EL" else cc) + num
        dup = await C.db().customers.find_one({"vat_norm": vat_norm}, {"_id": 0, "id": 1, "name": 1})
        if dup:
            raise HTTPException(409, f"{dup['name']} already has VAT number {vat_norm} in Noxdock")
        c["vat"] = vat_norm
    if ready(s):
        try:
            if not body.odoo_partner_id and c.get("vat"):
                same = await call(s, "res.partner", "search_read", [[["vat", "in", list({c["vat"], c["vat"][:2] + " " + c["vat"][2:]})], ["parent_id", "=", False]]],
                                  {"fields": ["id"], "limit": 2})
                if len(same or []) == 1:
                    body.odoo_partner_id = same[0]["id"]     # already in Odoo: link it, don't make a second one
                    c["odoo_linked_by_vat"] = True
            if body.odoo_partner_id:
                found = await call(s, "res.partner", "read", [[body.odoo_partner_id]], {"fields": ["id", "name"]})
                if not found:
                    raise HTTPException(400, "That Odoo contact doesn't exist")
                c["odoo_partner_id"] = body.odoo_partner_id
                tags = await kind_tag_commands(s, c["kind"])
                if tags:
                    await call(s, "res.partner", "write", [[body.odoo_partner_id], {"category_id": tags}])
            else:
                c["odoo_partner_id"] = await call(s, "res.partner", "create", [await _partner_vals(s, c)])
        except OdooError as e:
            c["odoo_error"] = str(e)       # the customer is kept; "Send to Odoo" tries again
    await C.db().customers.insert_one(dict(c))
    import accounts
    await accounts.index(c)
    await accounts.link_open()
    await C.audit(staff, "customer.added", c["name"], odoo_partner_id=c["odoo_partner_id"])
    import flows
    flows.fire_later("customer_created", {"customer": _public_customer(c), "products": chosen, "by": staff["name"]})
    return _public_customer(c)


@router.put("/customers/{cid}")
async def update_customer(cid: str, body: CustomerIn, request: Request):
    staff = await C.require_page(request, "customers")
    _need_kind(body)
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Not found")
    upd = {**body.model_dump(exclude={"odoo_partner_id", "products"}), "platforms": [p.model_dump() for p in body.platforms], "updated_at": C.iso(), "odoo_error": None}
    if body.no_auto_actions != bool(c.get("no_auto_actions")) and staff.get("role") not in ("owner", "admin") and not C.is_manager(staff):
        raise HTTPException(403, "Only admins change the automatic actions for a customer")
    s = await odoo_settings()
    if ready(s):
        try:
            if c.get("odoo_partner_id"):
                await call(s, "res.partner", "write", [[c["odoo_partner_id"]], await _partner_vals(s, {**c, **upd})])
            else:
                upd["odoo_partner_id"] = await call(s, "res.partner", "create", [await _partner_vals(s, {**c, **upd})])
        except OdooError as e:
            upd["odoo_error"] = str(e)
    await C.db().customers.update_one({"id": cid}, {"$set": upd})
    import accounts
    await accounts.index(await C.db().customers.find_one({"id": cid}, {"_id": 0}))
    await accounts.link_open()
    await C.audit(staff, "customer.changed", upd["name"])
    return _public_customer(await C.db().customers.find_one({"id": cid}, {"_id": 0}))


@router.get("/odoo/partners")
async def search_partners(request: Request, q: str = ""):
    """Find an existing Odoo contact to link (customers that were already in Odoo)."""
    await C.require_page(request, "customers")
    s = await odoo_settings()
    if not ready(s):
        raise HTTPException(409, "Odoo is not set up")
    try:
        rows = await call(s, "res.partner", "search_read", [["|", ["name", "ilike", q[:80]], ["email", "ilike", q[:80]]]],
                          {"fields": ["id", "name", "email", "vat", "city"], "limit": 20})
    except OdooError as e:
        raise HTTPException(400, str(e))
    return {"partners": rows}


@router.get("/products")
async def list_products(request: Request, q: str = ""):
    await C.require_page(request, "customers")
    query = {"active": {"$ne": False}}
    if q:
        query["name"] = {"$regex": re.escape(q[:80]), "$options": "i"}
    rows = await C.db().products.find(query, {"_id": 0}).sort("name", 1).to_list(2000)
    return {"products": rows}


# ── one invoice: lines, payments, PDF (live from Odoo) ───────────────────
async def _known_invoice(odoo_id: int) -> dict:
    inv = await C.db().invoices.find_one({"odoo_id": odoo_id}, {"_id": 0})
    if not inv:
        raise HTTPException(404, "Not found")
    return inv


async def _move_fields(s: dict) -> set:
    cached = getattr(_move_fields, "cache", None)
    if cached is None:
        f = await call(s, "account.move", "fields_get", [], {"attributes": ["type"]})
        cached = _move_fields.cache = set(f or {})
    return cached


@router.get("/invoices/{odoo_id}")
async def invoice_detail(odoo_id: int, request: Request):
    """What was on the invoice and how it was paid — read live from Odoo (never stored)."""
    await C.require_page(request, "billing", "customers")
    return await detail(await _known_invoice(odoo_id))


async def detail(inv: dict) -> dict:
    s, odoo_id = await odoo_settings(), inv["odoo_id"]
    if not ready(s):
        raise HTTPException(400, "Odoo is not connected")
    try:
        have = await _move_fields(s)
        want = [f for f in ("name", "invoice_date", "invoice_date_due", "amount_untaxed", "amount_tax", "amount_total", "amount_residual",
                            "payment_state", "invoice_payments_widget", "ref", "invoice_origin", "narration", "currency_id") if f in have]
        move = (await call(s, "account.move", "read", [[odoo_id]], {"fields": want}) or [{}])[0]
        lines = await call(s, "account.move.line", "search_read",
                           [[["move_id", "=", odoo_id], ["display_type", "in", ["product", "line_section", "line_note"]]]],
                           {"fields": ["name", "product_id", "quantity", "price_unit", "discount", "price_subtotal", "price_total", "tax_ids", "display_type"],
                            "order": "sequence, id"})
        tax_ids = sorted({t for l in lines for t in (l.get("tax_ids") or [])})
        taxes = {t["id"]: t["name"] for t in (await call(s, "account.tax", "read", [tax_ids], {"fields": ["name"]}) if tax_ids else [])}
    except OdooError as e:
        raise HTTPException(502, str(e))
    pay = move.get("invoice_payments_widget") or {}
    if isinstance(pay, str):
        try:
            pay = json.loads(pay)
        except ValueError:
            pay = {}
    payments = [{"date": p.get("date"), "amount": p.get("amount"), "journal": p.get("journal_name") or "", "ref": p.get("ref") or "",
                 "method": p.get("payment_method_name") or ""} for p in ((pay or {}).get("content") or []) if isinstance(p, dict)]
    return {
        **{k: v for k, v in inv.items() if k != "synced_at"}, "days_late": _days_late(inv),
        "untaxed": move.get("amount_untaxed"), "tax": move.get("amount_tax"), "ref": move.get("ref") or "", "note": move.get("narration") or "",
        "lines": [{"kind": l.get("display_type"), "name": l.get("name") or "", "product": (l.get("product_id") or [None, ""])[1],
                   "qty": l.get("quantity"), "price": l.get("price_unit"), "discount": l.get("discount") or 0,
                   "subtotal": l.get("price_subtotal"), "total": l.get("price_total"),
                   "taxes": [taxes.get(t, "") for t in (l.get("tax_ids") or [])]} for l in lines],
        "payments": payments,
    }


_att_field: dict = {}


async def _attachment_content_field(s: dict):
    """Which ir.attachment field holds the file: 'datas' (older Odoo) or 'raw' (newer); None if neither."""
    if "f" not in _att_field:
        try:
            have = set(await call(s, "ir.attachment", "fields_get", [], {"attributes": ["type"]}) or {})
        except OdooError:
            have = set()
        _att_field["f"] = next((f for f in ("datas", "raw", "db_datas") if f in have), None)
    return _att_field["f"]


@router.get("/invoices/{odoo_id}/pdf")
async def invoice_pdf(odoo_id: int, request: Request):
    """The invoice PDF as Odoo made it (the one sent to the customer); otherwise Odoo renders it via the portal link."""
    import base64
    from fastapi import Response
    await C.require_page(request, "billing", "customers")
    inv = await _known_invoice(odoo_id)
    s = await odoo_settings()
    if not ready(s):
        raise HTTPException(400, "Odoo is not connected")
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", inv.get("number") or f"invoice-{odoo_id}") + ".pdf"
    try:
        have = await _move_fields(s)
        fields = [f for f in ("invoice_pdf_report_id", "message_main_attachment_id", "access_token", "access_url") if f in have]
        move = (await call(s, "account.move", "read", [[odoo_id]], {"fields": fields}) or [{}])[0]
        for f in ("invoice_pdf_report_id", "message_main_attachment_id"):
            aid = (move.get(f) or [None])[0] if move.get(f) else None
            if aid:
                try:
                    content_field = await _attachment_content_field(s)
                    att = await call(s, "ir.attachment", "read", [[aid]], {"fields": [content_field, "mimetype"]}) if content_field else None
                except OdooError as e:      # this Odoo won't hand out the file this way: the portal link below still works
                    logger.info("invoice pdf via attachment: %s", e)
                    att = None
                data = att and att[0].get(content_field)
                if data and "pdf" in (att[0].get("mimetype") or ""):
                    raw = base64.b64decode(data) if isinstance(data, str) else bytes(data)
                    if raw[:4] == b"%PDF":
                        return Response(raw, media_type="application/pdf",
                                        headers={"Content-Disposition": f'inline; filename="{name}"', "Cache-Control": "no-store"})
        token = move.get("access_token")
        if not token and "access_token" in have:
            import secrets as _s
            token = str(_s.token_hex(16))
            await call(s, "account.move", "write", [[odoo_id], {"access_token": token}])
        if token:
            url = f"{s['url'].rstrip('/')}/my/invoices/{odoo_id}?access_token={token}&report_type=pdf"
            async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
                r = await client.get(url)
            if r.status_code == 200 and r.content[:4] == b"%PDF":
                return Response(r.content, media_type="application/pdf",
                                headers={"Content-Disposition": f'inline; filename="{name}"', "Cache-Control": "no-store"})
    except OdooError as e:
        raise HTTPException(502, str(e))
    raise HTTPException(404, "Odoo has no PDF for this invoice yet")


# ── services ──────────────────────────────────────────────────────────────
class ServiceLogin(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    name: str = Field("", max_length=160)
    platform: str = Field("", max_length=20)
    tenant_id: str = Field("", max_length=80)
    tenant_name: str = Field("", max_length=160)


class ServiceIn(BaseModel):
    product_id: int                                  # Odoo product.product id
    platform: str = Field("", max_length=20)
    tenant_id: str = Field("", max_length=80)
    tenant_name: str = Field("", max_length=120)
    price: Optional[float] = Field(None, ge=0)
    period: str = "quarterly"
    note: str = Field("", max_length=500)
    existing: bool = False                           # the customer already has it: no quote, it runs from start_date
    start_date: Optional[str] = Field(None, max_length=10)   # YYYY-MM-DD
    logins: List[ServiceLogin] = Field(default_factory=list, max_length=40)


def _start(day: Optional[str]) -> datetime:
    try:
        d = datetime.strptime(day or "", "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError:
        raise HTTPException(400, "Fill in the date the service started (or starts)")
    if not (datetime(2000, 1, 1, tzinfo=timezone.utc) <= d <= datetime.now(timezone.utc) + timedelta(days=366)):
        raise HTTPException(400, "That start date is out of range")
    return d


async def _check_logins(c: dict, logins: list) -> list:
    """Only the customer's own people: its Odoo contacts, its e-mail and the accounts found on Clara, Campaigns and VDC."""
    known = {(c.get("email") or "").lower(), *(e.lower() for e in c.get("contact_emails") or []),
             *((a.get("email") or "").lower() for a in c.get("platform_accounts") or [])}
    if c.get("odoo_partner_id"):
        known |= {r["email"].lower() for r in await C.db().contacts.find({"company_odoo_id": c["odoo_partner_id"]}, {"_id": 0, "email": 1}).to_list(500) if r.get("email")}
    out, seen = [], set()
    for x in logins:
        e = x.email.strip().lower()
        if e not in known:
            raise HTTPException(400, f"{x.email} is not one of {c['name']}'s contacts")
        key = (e, x.platform, x.tenant_id)
        if key in seen:
            continue
        seen.add(key)
        out.append({"email": e, "name": x.name.strip(), "platform": x.platform, "tenant_id": x.tenant_id, "tenant_name": x.tenant_name})
    return out


@router.post("/customers/{cid}/services")
async def add_service(cid: str, body: ServiceIn, request: Request):
    """New service → it goes on a quote (Manager approval, as every quote) and switches on once the customer signs.
    A service the customer already has → no quote; it runs from the start date given."""
    staff = await C.require_page(request, "customers")
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Not found")
    p = await C.db().products.find_one({"odoo_id": body.product_id}, {"_id": 0})
    if not p:
        raise HTTPException(400, "Unknown product — sync the products from Odoo first")
    if body.period not in PERIODS:
        raise HTTPException(400, "Unknown period")
    logins = await _check_logins(c, body.logins)
    price = body.price if body.price is not None else p.get("price")
    svc = {"id": C.new_id(), "product_id": p["odoo_id"], "product_name": p["name"], "code": p.get("code"), "platform": body.platform,
           "tenant_id": body.tenant_id, "tenant_name": body.tenant_name, "price": price, "period": body.period, "note": body.note, "logins": logins}
    if body.existing:
        start = _start(body.start_date)
        svc.update(status="active", existing=True, starts_on=start.strftime("%Y-%m-%d"), since=C.iso(start),
                   history=[{"at": C.iso(), "status": "active", "by": staff["name"], "reason": f"Customer already has it — runs since {start.strftime('%d/%m/%Y')}, no quote"}])
    else:
        if body.start_date:
            svc["starts_on"] = _start(body.start_date).strftime("%Y-%m-%d")
        import quotes
        try:
            q = await quotes.create_quote(cid, [{"odoo_id": p["odoo_id"], "qty": 1, "price": price}], staff["name"],
                                          note=f"{p['name']}{' — ' + body.tenant_name if body.tenant_name else ''}{(' — ' + body.note) if body.note else ''}")
        except quotes.QuoteError as e:
            raise HTTPException(400, f"Couldn't make the quote: {e}")
        svc.update(status="quoted", quote_id=q["id"], quote_name=q["name"], since=C.iso(),
                   history=[{"at": C.iso(), "status": "quoted", "by": staff["name"], "reason": f"On quote {q['name']} — switches on when the customer signs"}])
    await C.db().customers.update_one({"id": cid}, {"$push": {"services": svc}, "$set": {"updated_at": C.iso()}})
    await C.audit(staff, "service.added", svc["product_name"], customer=cid, existing=body.existing, quote=svc.get("quote_name"))
    if body.existing and c.get("odoo_partner_id"):
        import detect
        try:
            await detect.refresh_dates(cid)                 # the recurring date right away, from the invoices / subscription
            svc = next((x for x in (await C.db().customers.find_one({"id": cid}, {"_id": 0, "services": 1}))["services"] if x["id"] == svc["id"]), svc)
        except Exception as e:  # noqa: BLE001 — the next sync fills it in
            logger.warning("dates after add: %s", e)
    return svc


class BatchItem(BaseModel):
    product_id: int
    price: Optional[float] = Field(None, ge=-1_000_000, le=1_000_000)


class ServiceBatchIn(ServiceIn):
    product_id: int = 0                               # not used: the products are in items
    items: List[BatchItem] = Field(default_factory=list, min_length=1, max_length=30)


@router.post("/customers/{cid}/services/batch")
async def add_services(cid: str, body: ServiceBatchIn, request: Request):
    """Several services at once, with the same platform, period, date and logins. New ones go on ONE quote together."""
    staff = await C.require_page(request, "customers")
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Not found")
    if body.period not in PERIODS:
        raise HTTPException(400, "Unknown period")
    prods = {p["odoo_id"]: p for p in await C.db().products.find({"odoo_id": {"$in": [i.product_id for i in body.items]}}, {"_id": 0}).to_list(100)}
    missing = [i.product_id for i in body.items if i.product_id not in prods]
    if missing:
        raise HTTPException(400, "Unknown product — sync the products from Odoo first")
    logins = await _check_logins(c, body.logins)
    base = {"platform": body.platform, "tenant_id": body.tenant_id, "tenant_name": body.tenant_name, "period": body.period, "note": body.note, "logins": logins}
    out = []
    if body.existing:
        start = _start(body.start_date)
        for i in body.items:
            p = prods[i.product_id]
            out.append({"id": C.new_id(), "product_id": p["odoo_id"], "product_name": p["name"], "code": p.get("code"), **base,
                        "price": i.price if i.price is not None else p.get("price"), "status": "active", "existing": True,
                        "starts_on": start.strftime("%Y-%m-%d"), "since": C.iso(start),
                        "history": [{"at": C.iso(), "status": "active", "by": staff["name"], "reason": f"Customer already has it — runs since {start.strftime('%d/%m/%Y')}, no quote"}]})
    else:
        starts = _start(body.start_date).strftime("%Y-%m-%d") if body.start_date else None
        import quotes
        try:
            q = await quotes.create_quote(cid, [{"odoo_id": i.product_id, "qty": 1, "price": i.price if i.price is not None else prods[i.product_id].get("price")}
                                               for i in body.items], staff["name"],
                                          note=", ".join(prods[i.product_id]["name"] for i in body.items)[:400] + (f" — {body.tenant_name}" if body.tenant_name else ""))
        except quotes.QuoteError as e:
            raise HTTPException(400, f"Couldn't make the quote: {e}")
        for i in body.items:
            p = prods[i.product_id]
            out.append({"id": C.new_id(), "product_id": p["odoo_id"], "product_name": p["name"], "code": p.get("code"), **base,
                        "price": i.price if i.price is not None else p.get("price"), "status": "quoted", "quote_id": q["id"], "quote_name": q["name"],
                        "since": C.iso(), **({"starts_on": starts} if starts else {}),
                        "history": [{"at": C.iso(), "status": "quoted", "by": staff["name"], "reason": f"On quote {q['name']} — switches on when the customer signs"}]})
    await C.db().customers.update_one({"id": cid}, {"$push": {"services": {"$each": out}}, "$set": {"updated_at": C.iso()}})
    await C.audit(staff, "service.added", ", ".join(x["product_name"] for x in out), customer=cid, existing=body.existing, quote=out[0].get("quote_name"))
    if body.existing and c.get("odoo_partner_id"):
        import detect
        try:
            await detect.refresh_dates(cid)
        except Exception as e:  # noqa: BLE001 — the next sync fills it in
            logger.warning("dates after add: %s", e)
    return {"services": out, "quote_name": out[0].get("quote_name")}


class LoginsIn(BaseModel):
    logins: List[ServiceLogin] = Field(default_factory=list, max_length=40)


@router.put("/customers/{cid}/services/{sid}/logins")
async def service_logins(cid: str, sid: str, body: LoginsIn, request: Request):
    staff = await C.require_page(request, "customers")
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c or not any(x["id"] == sid for x in c.get("services") or []):
        raise HTTPException(404, "Service not found")
    logins = await _check_logins(c, body.logins)
    await _mark(cid, sid, logins=logins)
    await C.audit(staff, "service.logins", sid, customer=cid, logins=[x["email"] for x in logins])
    return {"logins": logins}


async def quote_decided(q: dict, signed: bool):
    """A quote with services on it was signed (they switch on) or cancelled (they stop)."""
    c = await C.db().customers.find_one({"id": q["customer_id"]}, {"_id": 0}) or {}
    for s in [x for x in c.get("services") or [] if x.get("quote_id") == q["id"] and x.get("status") == "quoted"]:
        if signed:
            await set_service(c["id"], s["id"], "active", "Noxdock", f"Quote {q['name']} signed")
            since = s.get("starts_on") and _start(s["starts_on"])
            await _mark(c["id"], s["id"], since=C.iso(since) if since and since > C.now() else C.iso())
        else:
            await _mark(c["id"], s["id"], status="stopped", since=C.iso())
            c2 = await C.db().customers.find_one({"id": c["id"]}, {"_id": 0, "services": 1})
            services = c2.get("services") or []
            for x in services:
                if x["id"] == s["id"]:
                    x.setdefault("history", []).append({"at": C.iso(), "status": "stopped", "by": "Noxdock", "reason": f"Quote {q['name']} cancelled"})
            await C.db().customers.update_one({"id": c["id"]}, {"$set": {"services": services}})


class ServiceStateIn(BaseModel):
    status: str
    reason: str = Field("", max_length=300)


async def set_service(cid: str, sid: str, status: str, by: str, reason: str = "") -> dict:
    """Change a service and tell its platform. A platform that can't do it yet → a task for a colleague."""
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    svc = next((x for x in (c or {}).get("services") or [] if x["id"] == sid), None)
    if not svc:
        raise HTTPException(404, "Service not found")
    if status not in SERVICE_STATES:
        raise HTTPException(400, "Unknown state")
    result = await tell_platform(c, svc, status, reason)
    services = c.get("services") or []
    for x in services:
        if x["id"] == sid:
            x.update(status=status, since=C.iso(), platform_result=result)
            x.setdefault("history", []).append({"at": C.iso(), "status": status, "by": by, "reason": reason, "platform": result})
    await C.db().customers.update_one({"id": cid}, {"$set": {"services": services, "updated_at": C.iso()}})
    if result != "done" and status != svc["status"]:
        await _task(f"{status.capitalize()}: {svc['product_name']} for {c['name']}",
                    f"Noxdock couldn't do this on {svc.get('platform') or 'the platform'} itself ({result}). {reason}".strip())
    return {"status": status, "platform": result}


async def _mark(cid: str, sid: str, **fields):
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0, "services": 1}) or {}
    services = c.get("services") or []
    for x in services:
        if x["id"] == sid:
            x.update(fields)
    await C.db().customers.update_one({"id": cid}, {"$set": {"services": services}})


async def _task(title: str, notes: str):
    """A task for whoever handles payments: the person of a category about payments/invoices, else unassigned."""
    owner, cat = None, None
    for cat in await C.db().categories.find({"active": {"$ne": False}, "assignee_id": {"$ne": None}}, {"_id": 0}).to_list(200):
        if re.search(r"pay|invoice|factu|betal|billing", cat["name"], re.I):
            owner = {"id": cat["assignee_id"], "name": cat["assignee_name"]}
            break
    else:
        cat = None
    t = {"id": C.new_id(), "title": title[:200], "notes": notes[:5000], "status": "todo", "assignee_id": owner["id"] if owner else None,
         "assignee_name": owner["name"] if owner else "Payments", "category_id": cat["id"] if cat else None, "category_name": cat["name"] if cat else None,
         "category_color": cat["color"] if cat else None, "due_at": None, "ticket_id": None, "created_by_id": "noxdock", "created_by": "Noxdock billing",
         "created_at": C.iso(), "updated_at": C.iso()}
    await C.db().tasks.insert_one(dict(t))
    if owner:
        from realtime import hub
        await hub.to_staff(owner["id"], {"t": "task.assigned", "task": t, "by": "Noxdock billing"})


async def tell_platform(c: dict, svc: dict, status: str, reason: str) -> str:
    pid = svc.get("platform")
    if not pid or not svc.get("tenant_id"):
        return "no platform linked"
    p = await C.db().platforms.find_one({"id": pid, "enabled": {"$ne": False}}, {"_id": 0})
    if not p:
        return "platform not connected"
    import time
    from integrations import sign
    body = json.dumps({"action": {"active": "resume", "paused": "pause", "stopped": "stop"}[status], "tenant_id": svc["tenant_id"],
                       "service": svc["product_name"], "customer": c["name"], "reason": reason}).encode()
    path = "/api/noxdock/service"
    ts = int(time.time())
    base = (C.env(f"SYNC_URL_{pid.upper()}") or p.get("base_url") or "").rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=20) as cl:
            r = await cl.post(base + path, content=body, headers={"Content-Type": "application/json",
                                                                 "Authorization": f"Noxdock noxdock:{ts}:{sign(_psecret(p), ts, 'POST', path, body)}"})
    except httpx.HTTPError:
        return "platform not reachable"
    if r.status_code == 200:
        return "done"
    if r.status_code == 404:
        return "the platform can't do this yet"
    return f"platform said HTTP {r.status_code}"


@router.put("/customers/{cid}/services/{sid}")
async def change_service(cid: str, sid: str, body: ServiceStateIn, request: Request):
    staff = await C.require_page(request, "customers")
    if body.status in ("paused", "stopped") and staff.get("role") not in ("owner", "admin") and not C.is_manager(staff):
        raise HTTPException(403, "Only admins pause or stop a customer's service")
    out = await set_service(cid, sid, body.status, staff["name"], body.reason)
    await C.audit(staff, "service.changed", sid, customer=cid, status=body.status, platform=out["platform"])
    return out


@router.post("/customers/{cid}/platforms")
async def link_environment(cid: str, body: PlatformLink, request: Request):
    """Link a customer to an environment on a platform (a Clara site, a Campaigns workspace, a VDC website)."""
    staff = await C.require_page(request, "customers")
    if body.platform not in ("clara", "campaigns", "vdc", "frames") or not body.tenant_id.strip():
        raise HTTPException(400, "Pick an environment")
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0, "platforms": 1, "name": 1})
    if not c:
        raise HTTPException(404, "Not found")
    if any(x.get("platform") == body.platform and x.get("tenant_id") == body.tenant_id for x in c.get("platforms") or []):
        return {"platforms": c.get("platforms") or []}
    other = await C.db().customers.find_one({"id": {"$ne": cid}, "platforms": {"$elemMatch": {"platform": body.platform, "tenant_id": body.tenant_id}}},
                                            {"_id": 0, "name": 1})
    if other:
        raise HTTPException(409, f"{body.tenant_name or body.tenant_id} is already linked to {other['name']}")
    link = {"platform": body.platform, "tenant_id": body.tenant_id.strip(), "tenant_name": body.tenant_name.strip() or body.tenant_id.strip()}
    await C.db().customers.update_one({"id": cid}, {"$push": {"platforms": link}, "$set": {"updated_at": C.iso()}})
    await C.audit(staff, "customer.platform_linked", c["name"], customer=cid, **link)
    return {"platforms": (c.get("platforms") or []) + [link]}


@router.delete("/customers/{cid}/platforms/{platform}/{tenant_id}")
async def unlink_environment(cid: str, platform: str, tenant_id: str, request: Request):
    staff = await C.require_page(request, "customers")
    r = await C.db().customers.update_one({"id": cid}, {"$pull": {"platforms": {"platform": platform, "tenant_id": tenant_id}}, "$set": {"updated_at": C.iso()}})
    if not r.matched_count:
        raise HTTPException(404, "Not found")
    await C.audit(staff, "customer.platform_unlinked", cid, platform=platform, tenant_id=tenant_id)
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0, "platforms": 1})
    return {"platforms": c.get("platforms") or []}


class ServiceEditIn(BaseModel):
    period: Optional[str] = None
    price: Optional[float] = Field(None, ge=-1_000_000, le=1_000_000)
    start_date: Optional[str] = Field(None, max_length=10)
    note: Optional[str] = Field(None, max_length=500)


def _can_change(staff: dict) -> bool:
    return staff.get("role") in ("owner", "admin") or C.is_manager(staff)


@router.patch("/customers/{cid}/services/{sid}")
async def edit_service(cid: str, sid: str, body: ServiceEditIn, request: Request):
    """Correct a service: its period, price, start date or note. Editing it also counts as checked."""
    staff = await C.require_page(request, "customers")
    if not _can_change(staff):
        raise HTTPException(403, "Only admins change a customer's service")
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0, "services": 1, "name": 1})
    services = (c or {}).get("services") or []
    s = next((x for x in services if x["id"] == sid), None)
    if not s:
        raise HTTPException(404, "Service not found")
    changes = []
    if body.period is not None and body.period != s.get("period"):
        if body.period not in PERIODS:
            raise HTTPException(400, "Unknown period")
        changes.append(f"period {s.get('period')} → {body.period}")
        s["period"] = body.period
        if s.get("next_source") != "subscription":
            import detect
            nxt = detect.add_period(detect._day(s.get("last_invoice_date") or s.get("starts_on") or ""), body.period)
            s.update(next_invoice=nxt.isoformat() if nxt else None, next_source="invoices" if nxt else None)
    if body.price is not None and round(body.price, 2) != s.get("price"):
        changes.append(f"price {s.get('price')} → {round(body.price, 2)}")
        s["price"] = round(body.price, 2)
    if body.start_date:
        d = _start(body.start_date)
        if d.strftime("%Y-%m-%d") != s.get("starts_on"):
            changes.append(f"since {s.get('starts_on') or '?'} → {d.strftime('%Y-%m-%d')}")
            s.update(starts_on=d.strftime("%Y-%m-%d"), since=C.iso(d))
    if body.note is not None and body.note != s.get("note", ""):
        s["note"] = body.note
        changes.append("note")
    s.pop("detected", None)
    s.pop("period_guessed", None)
    if changes:
        s.setdefault("history", []).append({"at": C.iso(), "status": s.get("status"), "by": staff["name"], "reason": "Changed: " + ", ".join(changes)})
    await C.db().customers.update_one({"id": cid}, {"$set": {"services": services, "updated_at": C.iso()}})
    await C.audit(staff, "service.edited", s.get("product_name"), customer=cid, changes=changes)
    return s


@router.delete("/customers/{cid}/services/{sid}")
async def delete_service(cid: str, sid: str, request: Request, ignore: bool = True):
    """Remove a line that isn't a service (a discount, a one-off cost…). Nothing changes in Odoo or on a platform.
    With ignore (the default) the product isn't proposed again from this customer's invoices."""
    staff = await C.require_page(request, "customers")
    if not _can_change(staff):
        raise HTTPException(403, "Only admins remove a customer's service")
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0, "services": 1})
    s = next((x for x in (c or {}).get("services") or [] if x["id"] == sid), None)
    if not s:
        raise HTTPException(404, "Service not found")
    upd: dict = {"$pull": {"services": {"id": sid}}, "$set": {"updated_at": C.iso()}}
    if ignore and s.get("product_id") is not None:
        upd["$addToSet"] = {"ignored_products": s["product_id"]}
    await C.db().customers.update_one({"id": cid}, upd)
    await C.audit(staff, "service.deleted", s.get("product_name"), customer=cid, status=s.get("status"), ignored=ignore)
    return {"ok": True}


# ── billing & payment rules ───────────────────────────────────────────────
def _days_late(inv: dict) -> int:
    if not inv.get("due") or inv.get("open", 0) <= 0 or inv.get("kind") == "refund":
        return 0
    return max(0, (datetime.now(timezone.utc).date() - datetime.strptime(inv["due"], "%Y-%m-%d").date()).days)


@router.get("/billing")
async def billing(request: Request, view: str = "open", customer: str = "", q: str = ""):
    await C.require_page(request, "billing", "customers")
    query: dict = {}
    if view == "open":
        query["open"] = {"$gt": 0}
    elif view == "paid":
        query["payment_state"] = {"$in": ["paid", "in_payment"]}
    if customer:
        query["customer_id"] = customer
    if q:
        rx = {"$regex": re.escape(q[:80]), "$options": "i"}
        query["$or"] = [{"number": rx}, {"partner_name": rx}, {"origin": rx}]
    rows = await C.db().invoices.find(query, {"_id": 0}).sort([("due", 1), ("date", -1)]).to_list(1000)
    for r in rows:
        r["days_late"] = _days_late(r)
    if view == "overdue":
        rows = [r for r in rows if r["days_late"] > 0]
    allopen = await C.db().invoices.find({"open": {"$gt": 0}, "kind": "invoice"}, {"_id": 0, "open": 1, "due": 1, "kind": 1}).to_list(5000)
    totals = {"open": round(sum(i["open"] for i in allopen), 2), "overdue": round(sum(i["open"] for i in allopen if _days_late(i) > 0), 2),
              "overdue_count": sum(1 for i in allopen if _days_late(i) > 0)}
    pending = await C.db().billing_actions.find({"status": "proposed"}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return {"invoices": rows, "totals": totals, "proposed": pending}


class RulesIn(BaseModel):
    rules: List[dict] = Field(max_length=10)


@router.get("/odoo/rules")
async def get_rules(request: Request):
    """Payment rules stay with the admins (Settings); the Odoo connection itself is on the Manager's page."""
    await C.require_admin(request)
    s = await odoo_settings()
    return {"rules": s.get("rules") or [], "enabled": ready(s)}


@router.put("/odoo/rules")
async def put_rules(body: RulesIn, request: Request):
    admin = await C.require_admin(request)
    rules = []
    for r in body.rules:
        days, action, mode = int(r.get("days", 0)), r.get("action"), r.get("mode", "propose")
        if not 1 <= days <= 365 or action not in RULE_ACTIONS or mode not in ("propose", "auto"):
            raise HTTPException(400, "A rule needs 1–365 days, an action (remind/pause/stop) and a mode (propose/auto)")
        tpl = r.get("template_id") or None
        if tpl and not await C.db().templates.find_one({"id": tpl, "active": True}):
            raise HTTPException(400, "Unknown template")
        rules.append({"id": r.get("id") or C.new_id(8), "days": days, "action": action, "mode": mode, "enabled": bool(r.get("enabled", True)), "template_id": tpl})
    await C.db().settings.update_one({"_id": "odoo"}, {"$set": {"rules": sorted(rules, key=lambda x: x["days"])}}, upsert=True)
    await C.audit(admin, "odoo.rules", "", rules=rules)
    return {"rules": rules}


async def apply_rules() -> dict:
    """Payment state per customer, rules for late invoices, and paused services back on once paid."""
    s = await odoo_settings()
    rules = [r for r in s.get("rules") or [] if r.get("enabled")]
    made = {"proposed": 0, "done": 0, "resumed": 0}
    for c in await C.db().customers.find({}, {"_id": 0}).to_list(5000):
        inv = await C.db().invoices.find({"customer_id": c["id"], "open": {"$gt": 0}, "kind": "invoice"}, {"_id": 0}).to_list(500)
        late = [i for i in inv if _days_late(i) > 0]
        worst = max((_days_late(i) for i in late), default=0)
        payment = {"state": "late" if late else "open" if inv else "paid", "open": round(sum(i["open"] for i in inv), 2),
                   "late": round(sum(i["open"] for i in late), 2), "days_late": worst, "checked_at": C.iso()}
        await C.db().customers.update_one({"id": c["id"]}, {"$set": {"payment": payment}})
        if not late:
            # paid again: what a rule paused comes back on its own
            for svc in c.get("services") or []:
                if svc["status"] == "paused" and svc.get("paused_by_rule"):
                    await set_service(c["id"], svc["id"], "active", "Noxdock billing", "Paid — switched back on")
                    await _mark(c["id"], svc["id"], paused_by_rule=False)
                    made["resumed"] += 1
            continue
        oldest = min(late, key=lambda i: i.get("due") or "")
        if not await C.db().flow_events.find_one({"_id": f"late:{c['id']}:{oldest['odoo_id']}"}):
            await C.db().flow_events.insert_one({"_id": f"late:{c['id']}:{oldest['odoo_id']}", "at": C.iso()})
            import flows
            flows.fire_later("invoice_late", {"customer": _public_customer(c), "invoice": {k: oldest.get(k) for k in ("odoo_id", "number", "date", "due", "total", "open")},
                                              "days_late": worst, "late_total": payment["late"]})
        for rule in [r for r in rules if worst >= r["days"]]:
            key = f"{c['id']}:{rule['id']}:{min(i['odoo_id'] for i in late)}"
            if await C.db().billing_actions.find_one({"key": key}):
                continue
            targets = [x for x in c.get("services") or [] if (rule["action"] == "pause" and x["status"] == "active")
                       or (rule["action"] == "stop" and x["status"] in ("active", "paused"))]
            if rule["action"] != "remind" and not targets:
                continue
            act = {"id": C.new_id(), "key": key, "customer_id": c["id"], "customer_name": c["name"], "action": rule["action"], "days_late": worst,
                   "amount": payment["late"], "invoices": [i["number"] for i in late], "oldest_invoice": oldest["odoo_id"], "services": [x["id"] for x in targets],
                   "service_names": [x["product_name"] for x in targets], "rule": rule, "created_at": C.iso(), "status": "proposed"}
            auto = rule["mode"] == "auto" and (rule["action"] == "remind" or not c.get("no_auto_actions"))
            await C.db().billing_actions.insert_one(dict(act))
            if auto:
                await carry_out(act["id"], "Noxdock billing (automatic rule)")
                made["done"] += 1
            else:
                made["proposed"] += 1
    return made


async def carry_out(aid: str, by: str) -> dict:
    act = await C.db().billing_actions.find_one({"id": aid}, {"_id": 0})
    r = await C.db().billing_actions.update_one({"id": aid, "status": "proposed"}, {"$set": {"status": "running", "decided_by": by, "decided_at": C.iso()}})
    if not act or not r.modified_count:
        raise HTTPException(409, "Already handled")
    results = []
    tpl = (act.get("rule") or {}).get("template_id")
    if tpl:
        # the customer gets the template, through Odoo, on the oldest late invoice (so it is in Odoo's chatter too)
        results.append(await _send_template(act, tpl))
    if act["action"] == "remind" and not tpl:
        await _task(f"Payment reminder: {act['customer_name']} ({act['days_late']} days late)",
                    f"Open: € {act['amount']:.2f} — invoices {', '.join(act['invoices'])}")
        results.append("reminder task made")
    else:
        status = "paused" if act["action"] == "pause" else "stopped"
        for sid in act["services"]:
            out = await set_service(act["customer_id"], sid, status, by, f"{act['days_late']} days late — invoices {', '.join(act['invoices'])}")
            if status == "paused":
                await _mark(act["customer_id"], sid, paused_by_rule=True)
            results.append(out["platform"])
    await C.db().billing_actions.update_one({"id": aid}, {"$set": {"status": "done", "results": results}})
    await C.audit({"name": by}, f"billing.{act['action']}", act["customer_name"], results=results)
    return {"ok": True, "results": results}


async def _send_template(act: dict, tpl_id: str) -> str:
    import conversations
    import templates
    t = await C.db().templates.find_one({"id": tpl_id}, {"_id": 0})
    c = await C.db().customers.find_one({"id": act["customer_id"]}, {"_id": 0})
    if not t or not c:
        await _task(f"Payment reminder: {act['customer_name']}", "The template of the payment rule is gone — send the reminder by hand.")
        return "template missing — task made"
    ctx = await templates.context({"name": "Koodh"}, customer_id=c["id"], invoice_id=act.get("oldest_invoice"))
    text, _ = templates.fill(t["body"], ctx)
    subject, _ = templates.fill(t.get("subject") or "", ctx)
    thread = f"invoice:{act['oldest_invoice']}" if act.get("oldest_invoice") else "customer"
    try:
        await conversations.post(c, thread=thread, text=text, by={"name": "Koodh", "email": ""}, subject=subject)
        return f"“{t['name']}” sent to {c.get('email') or c['name']}"
    except Exception as e:  # noqa: BLE001
        await _task(f"Payment reminder for {c['name']} not sent", f"Noxdock could not send “{t['name']}”: {getattr(e, 'detail', e)}")
        return "not sent — task made"


class DecideIn(BaseModel):
    approve: bool


@router.post("/billing/actions/{aid}")
async def decide_action(aid: str, body: DecideIn, request: Request):
    admin = await C.require_admin(request)
    if not body.approve:
        r = await C.db().billing_actions.update_one({"id": aid, "status": "proposed"}, {"$set": {"status": "declined", "decided_by": admin["name"], "decided_at": C.iso()}})
        if not r.modified_count:
            raise HTTPException(409, "Already handled")
        await C.audit(admin, "billing.declined", aid)
        return {"ok": True}
    return await carry_out(aid, admin["name"])
