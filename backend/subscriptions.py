"""Subscriptions: what a customer pays for every month, quarter or year, made into an invoice in Odoo on the right day.

* A subscription has lines (Odoo products, each with the environment on Clara, Clara Frames, Clara Campaigns or VDC it belongs to), a period and
  the day of the next invoice. Its lines are the customer's services too, so the payment rules can pause them.
* On that day Noxdock puts an invoice ready. An admin sends it with one click, or it goes out by itself when an admin switched that on for this
  subscription (off for every new one). Nothing is made in Odoo before that.
* Domain names of the customer (collection `domains`, shared with the DNS of customers: this file only writes `renewal`) come on the next invoice
  when they nearly expire, or on an invoice of their own when the next one would be too late.
* Never twice: one document per subscription and day (its _id), the invoice in Odoo carries that document in its origin and is looked up before one
  is made, and a mail of which nobody knows whether it left is never sent again without a person.
* What Odoo already invoices itself with a subscription of its own is refused here.
"""
import asyncio
import logging
import os
import re
from datetime import date, datetime, timedelta
from typing import List, Optional
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

import core as C

router = APIRouter(prefix="/api", tags=["subscriptions"])
logger = logging.getLogger("noxdock.subscriptions")
MONTHS = {"monthly": 1, "quarterly": 3, "yearly": 12}
PLATFORMS = ("clara", "frames", "campaigns", "vdc")
DOMAIN = re.compile(r"^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$")
TOO_LATE = 14             # days before it expires that a domain must have been on an invoice
FROM_HOUR = 8             # nobody gets an invoice in the middle of the night
EVERY = 30 * 60
OPEN = ("waiting", "running", "failed", "check")


def now_be() -> datetime:
    return datetime.now(ZoneInfo("Europe/Brussels"))


def today() -> date:
    return now_be().date()


def _date(v) -> Optional[date]:
    try:
        return date.fromisoformat(str(v or "")[:10])
    except ValueError:
        return None


def after(d: date, months: int, day: Optional[int] = None) -> date:
    """The same day so many months later; the 31st becomes the last day of a shorter month and comes back after it."""
    y, m = divmod(d.year * 12 + d.month - 1 + months, 12)
    last = (date(y + (m + 1) // 12, (m + 1) % 12 + 1, 1) - timedelta(days=1)).day
    return date(y, m + 1, min(day or d.day, last))


def nl(d: date) -> str:
    return d.strftime("%d-%m-%Y")


# ── domain names ──────────────────────────────────────────────────────────
def yearly(d: date) -> date:
    """The first time this day comes round, from today on."""
    t, n = today(), 0
    while after(d, 12 * n, d.day) < t:
        n += 1
    return after(d, 12 * n, d.day)


def expiry(doc: dict) -> tuple:
    """(day, where it comes from). The registries of .be and .nl don't publish it: then it's what a colleague filled in, or the day it was registered."""
    r = doc.get("renewal") or {}
    if d := _date((doc.get("cloudflare") or {}).get("expires_at")):
        return d, "cloudflare"
    if d := _date(r.get("registry_expires")):
        return d, "registry"
    if d := _date(r.get("expires")):
        return yearly(d), "manual"
    if d := _date(r.get("registered")):
        return yearly(d), "estimated"
    return None, None


def invoiced(doc: dict, e: date) -> bool:
    """Has the renewal on this day been invoiced? The day may move a little when it comes from somewhere else, so not only the very same day."""
    was = _date((doc.get("renewal") or {}).get("invoiced_for"))
    return bool(was) and e <= was + timedelta(days=300)


async def chosen_products() -> dict:
    return await C.db().settings.find_one({"_id": "subscription_products"}, {"_id": 0}) or {}


GUESS = {"campaigns": r"campaigns", "frames": r"frames", "clara": r"clara(?!.*(campaigns|frames|studio))", "domain": r"\bdomein|\bdomain", "vdc": r"hosting"}


def guess(kind: str, products: list, chosen: dict) -> Optional[dict]:
    """The product for an environment or a domain: the one chosen last time, else the only one with that name. Never a gamble between several."""
    if p := next((p for p in products if p["odoo_id"] == chosen.get(kind)), None):
        return p
    hits = [p for p in products if re.search(GUESS[kind], f"{p.get('code')} {p['name']}", re.I)]
    return hits[0] if len(hits) == 1 else None


async def _products() -> list:
    return await C.db().products.find({"active": {"$ne": False}}, {"_id": 0}).sort("name", 1).to_list(2000)


def _guessed(doc: dict) -> bool:
    """Linked to this customer only because their e-mail addresses are on it (customer_dns): a colleague says first that it may be charged."""
    cf = doc.get("cloudflare") or {}
    return cf.get("match") == "e-mail" and not cf.get("by_hand")


async def domains_of(cid: str) -> list:
    prods = await _products()
    chosen, out = await chosen_products(), []
    for d in await C.db().domains.find({"customer_id": cid}, {"_id": 0}).sort("name", 1).to_list(500):
        e, src = expiry(d)
        r = d.get("renewal") or {}
        p = next((p for p in prods if p["odoo_id"] == r.get("product_id")), None) or guess("domain", prods, chosen)
        price = r.get("price") if r.get("price") is not None else (p or {}).get("price")
        out.append({"name": d["name"], "expires": e.isoformat() if e else None, "source": src, "days": (e - today()).days if e else None, "bill": r["bill"] if r.get("bill") is not None else not _guessed(d), "unsure": r.get("bill") is None and _guessed(d),
                    "product_id": (p or {}).get("odoo_id"), "product_name": (p or {}).get("name"), "price": price, "own_price": r.get("price") is not None,
                    "invoiced": bool(e) and invoiced(d, e), "checked_at": r.get("checked_at")})
    return out


def _dom_line(d: dict) -> dict:
    e = _date(d["expires"])
    return {"product_id": d["product_id"], "product_name": d["product_name"], "qty": 1, "price": d["price"], "domain": d["name"], "expires": d["expires"],
            "text": f"{d['name']}, verlenging {nl(e)} t/m {nl(after(e, 12) - timedelta(days=1))}"}


async def due_domains(sub: dict, on: Optional[date] = None) -> list:
    """What has to be on an invoice that is made on this day."""
    if not sub.get("domains"):
        return []
    on = on or today()
    return [d for d in await domains_of(sub["customer_id"]) if d["expires"] and d["bill"] and not d["invoiced"] and d["product_id"] and (d["price"] or 0) > 0
            and -30 <= (_date(d["expires"]) - on).days <= sub.get("domain_days", 60)]


_rdap: dict = {}


async def registry(name: str) -> dict:
    """What the registry says about a domain name (RDAP, public): the day it expires and the day it was registered, as far as it publishes those."""
    async with httpx.AsyncClient(timeout=12, follow_redirects=True) as c:
        if not _rdap:
            r = await c.get("https://data.iana.org/rdap/dns.json")
            r.raise_for_status()
            _rdap.update({tld: urls[0] for tlds, urls in r.json()["services"] for tld in tlds if urls})
        base = _rdap.get(name.rsplit(".", 1)[-1])
        if not base:
            return {}
        r = await c.get(f"{base.rstrip('/')}/domain/{name}", headers={"Accept": "application/rdap+json"})
    if r.status_code != 200:
        return {}
    ev = {e.get("eventAction"): str(e.get("eventDate") or "")[:10] for e in r.json().get("events") or [] if isinstance(e, dict)}
    return {k: v for k, v in (("registry_expires", ev.get("expiration")), ("registered", ev.get("registration"))) if _date(v)}


async def refresh_domains(cid: Optional[str] = None, force: bool = False) -> int:
    """Once a week, and every day in the last two months before it expires."""
    n = 0
    for d in await C.db().domains.find({"customer_id": cid or {"$ne": None}}, {"_id": 0}).to_list(5000):
        r = d.get("renewal") or {}
        e, _ = expiry(d)
        fresh = timedelta(hours=20) if e and (e - today()).days < 62 else timedelta(days=7)
        if not force and r.get("checked_at") and C.now() - datetime.fromisoformat(r["checked_at"]) < fresh:
            continue
        try:
            found = await registry(d["name"])
        except Exception as x:  # noqa: BLE001 — what was known stays
            logger.info("registry %s: %s", d["name"], x)
            found = {}
        await C.db().domains.update_one({"name": d["name"]}, {"$set": {"renewal.checked_at": C.iso(), **{f"renewal.{k}": v for k, v in found.items()}}})
        n += 1
    return n


# ── what is on the next invoice ───────────────────────────────────────────
def _total(lines: list) -> float:
    return round(sum(float(x["price"] or 0) * float(x.get("qty") or 1) for x in lines), 2)


def _period_lines(sub: dict, start: date) -> tuple:
    end = after(start, MONTHS[sub["period"]], sub.get("day")) - timedelta(days=1)
    return [{k: x.get(k) for k in ("product_id", "product_name", "qty", "price", "platform", "tenant_id", "tenant_name")}
            | {"text": f"{x['tenant_name'] + ', ' if x.get('tenant_name') else ''}{nl(start)} t/m {nl(end)}"} for x in sub["lines"]], end


async def upcoming(sub: dict) -> dict:
    start = _date(sub["next_date"])
    lines, end = _period_lines(sub, start)
    doms = [_dom_line(d) for d in await due_domains(sub, max(start, today())) if (_date(d["expires"]) - timedelta(days=TOO_LATE)) >= start]
    return {"date": sub["next_date"], "to": end.isoformat(), "lines": lines + doms, "total": _total(lines + doms)}


def per_month(sub: dict) -> float:
    return round(_total(sub["lines"]) / MONTHS[sub["period"]], 2)


async def odoo_bills(c: dict) -> dict:
    """Products Odoo invoices by itself for this customer: {product_id: order}. Raises when Odoo can't be asked."""
    import detect
    import odoo
    s = await odoo.odoo_settings()
    if not odoo.ready(s) or not c.get("odoo_partner_id"):
        return {}
    return {pid: x["order"] for pid, x in (await detect.subscriptions(s, c["odoo_partner_id"])).items()}


# ── making and sending the invoice ────────────────────────────────────────
async def _put_ready(sub: dict, key: str, kind: str, start: date, end: date, lines: list) -> Optional[dict]:
    """The invoice of this period, once. None when it was there already."""
    inv = {"_id": key, "id": C.new_id(), "subscription_id": sub["id"], "customer_id": sub["customer_id"], "customer_name": sub["customer_name"], "name": sub["name"], "kind": kind,
           "from": start.isoformat(), "to": end.isoformat(), "lines": lines, "total": _total(lines), "status": "waiting", "step": None, "odoo_id": None, "number": None, "note": None,
           "auto": bool(sub.get("auto_send")), "created_at": C.iso(), "updated_at": C.iso()}
    new = True
    try:
        await C.db().subscription_invoices.insert_one(dict(inv))
    except DuplicateKeyError:
        inv, new = await C.db().subscription_invoices.find_one({"_id": key}), False
    for x in inv["lines"]:
        if x.get("domain"):
            await C.db().domains.update_one({"name": x["domain"]}, {"$set": {"renewal.invoiced_for": x["expires"]}})
    return inv if new else None


async def prepare(sub: dict) -> list:
    """Put ready what has to be invoiced today."""
    made, t = [], today()
    start = _date(sub["next_date"])
    while sub["status"] == "active" and sub["lines"] and start <= t:
        lines, end = _period_lines(sub, start)
        doms = [_dom_line(d) for d in await due_domains(sub)]
        inv = await _put_ready(sub, f"{sub['id']}:{start}", "period", start, end, lines + doms)
        nxt = end + timedelta(days=1)
        await C.db().subscriptions.update_one({"id": sub["id"], "next_date": start.isoformat()}, {"$set": {"next_date": nxt.isoformat(), "last_date": start.isoformat()}})
        if inv:
            made.append(inv)
        start = nxt
    if sub["status"] == "active":
        soon = [_dom_line(d) for d in await due_domains(sub) if _date(d["expires"]) - timedelta(days=TOO_LATE) < start]
        if soon:
            inv = await _put_ready(sub, f"{sub['id']}:domains:{','.join(sorted(x['domain'] + '@' + x['expires'] for x in soon))}", "domains",
                                   min(_date(x["expires"]) for x in soon), max(after(_date(x["expires"]), 12) for x in soon) - timedelta(days=1), soon)
            if inv:
                made.append(inv)
    return made


async def _set(iid: str, **kw):
    await C.db().subscription_invoices.update_one({"id": iid}, {"$set": {**kw, "updated_at": C.iso()}})


async def _tell(inv: dict, what: str, **kw):
    from realtime import hub
    await hub.to_all_staff({"t": "subscription.invoice", "id": inv["id"], "what": what, "customer": inv["customer_name"], "customer_id": inv["customer_id"], "number": inv.get("number"), **kw},
                           only=[s["id"] for s in await C.db().staff.find({"disabled": {"$ne": True}}, {"_id": 0}).to_list(500) if _may_change(s)])


async def deliver(iid: str, by: str) -> dict:
    """Make the invoice in Odoo, post it and mail it. Goes on where it stopped; only one at a time."""
    import quotes as Q
    r = await C.db().subscription_invoices.update_one({"id": iid, "status": {"$in": ["waiting", "failed"]}}, {"$set": {"status": "running", "by": by, "note": None, "updated_at": C.iso()}})
    if not r.modified_count:
        raise HTTPException(409, "Already handled, or somebody is sending it now")
    inv = await C.db().subscription_invoices.find_one({"id": iid}, {"_id": 0})
    step = "check"
    try:
        c = await Q._customer(inv["customer_id"])
        if not (c.get("email") or "").strip():
            raise Q.QuoteError(f"{c['name']} has no e-mail address. Fill it in, then send again")
        twice = await odoo_bills(c)
        if hit := next((x for x in inv["lines"] if x["product_id"] in twice), None):
            raise Q.QuoteError(f"Odoo already invoices {hit['product_name']} itself, with subscription {twice[hit['product_id']]}. Stop it there, or take it off this subscription")
        origin, mid = f"Noxdock {inv['id']}", inv.get("odoo_id")
        if not mid:
            step = "make"
            there = await Q._call("account.move", "search_read", [[["invoice_origin", "=", origin], ["move_type", "=", "out_invoice"], ["state", "!=", "cancel"]]], {"fields": ["id"], "limit": 1})
            mid = there[0]["id"] if there else Q._id(await Q._call("account.move", "create", [{
                "move_type": "out_invoice", "partner_id": c["odoo_partner_id"], "invoice_origin": origin,
                "invoice_line_ids": [[0, 0, {"product_id": x["product_id"], "quantity": x["qty"], "price_unit": float(x["price"]), "name": f"{x['product_name']}\n{x['text']}"}] for x in inv["lines"]]}]))
            await _set(iid, odoo_id=mid, step="made")
        m = (await Q._call("account.move", "read", [[mid]], {"fields": ["name", "state", "amount_untaxed", "amount_total"]}))[0]
        if m.get("state") == "cancel":
            raise Q.QuoteError("This invoice was cancelled in Odoo")
        if m.get("state") == "draft":
            if not any(abs(float(m.get(k) or 0) - inv["total"]) < 0.02 for k in ("amount_untaxed", "amount_total")):
                raise Q.QuoteError(f"Odoo comes to {m.get('amount_untaxed')} without VAT instead of {inv['total']}. The draft is in Odoo; look at it there")
            step = "post"
            await Q._call("account.move", "action_post", [[mid]])
            m = (await Q._call("account.move", "read", [[mid]], {"fields": ["name", "state", "amount_untaxed", "amount_total"]}))[0]
        await _set(iid, number=m.get("name"), step="posted", amount=m.get("amount_total"))
        await C.db().made_invoices.update_one({"odoo_id": mid}, {"$set": {"odoo_id": mid, "number": m.get("name"), "customer_id": c["id"], "customer_name": c["name"], "by": by,
                                                                       "quote_id": None, "subscription_id": inv["subscription_id"], "at": C.iso()}}, upsert=True)
        step = "mail"
        await _set(iid, step="mailing")
        await Q.send_invoice(mid, by)
    except Exception as e:  # noqa: BLE001
        why = str(getattr(e, "detail", None) or e)[:300] or type(e).__name__
        unsure = step == "mail" and ("not reachable" in why or "Odoo HTTP" in why or not isinstance(e, Q.QuoteError))        # the mail may have left before the line broke
        await _set(iid, status="check" if unsure else "failed", note=("It isn't sure whether the customer got the mail. Look at the invoice in Odoo. " if unsure else "") + why)
        logger.warning("subscription invoice %s (%s): %s", iid, step, why)
        await _tell(inv, "failed", text=why)
        raise HTTPException(502, why)
    await _set(iid, status="sent", step="sent", sent_at=C.iso())
    done = await C.db().subscription_invoices.find_one({"id": iid}, {"_id": 0})
    await C.audit({"name": by}, "subscription.invoiced", inv["customer_name"], number=done.get("number"), total=inv["total"], customer=inv["customer_id"])
    await _tell(done, "sent")
    return done


_busy = asyncio.Lock()


async def tick(force: bool = False) -> dict:
    """Every half hour: put ready what is due, and send it where that may happen by itself."""
    import odoo
    if not odoo.ready(await odoo.odoo_settings()):
        return {"skipped": "Odoo is not connected"}
    out = {"ready": 0, "sent": 0, "failed": 0}
    async with _busy:
        await refresh_domains()
        if now_be().hour < FROM_HOUR and not force:
            return out
        for sub in await C.db().subscriptions.find({"status": "active"}, {"_id": 0}).to_list(5000):
            try:
                made = await prepare(sub)
            except Exception:  # noqa: BLE001 — one customer never blocks the others
                logger.exception("subscription %s", sub["id"])
                continue
            for inv in made:
                if not inv["auto"]:
                    out["ready"] += 1
                    await _tell(inv, "ready")
            if made:
                await _stamp(sub["id"])
        # also what was put ready just before a restart
        for inv in await C.db().subscription_invoices.find({"status": "waiting", "auto": True}, {"_id": 0}).to_list(500):
            s = await C.db().subscriptions.find_one({"id": inv["subscription_id"]}, {"_id": 0, "auto_send": 1, "status": 1}) or {}
            if not s.get("auto_send") or s.get("status") != "active":             # switched off in the meantime: a person decides
                continue
            try:
                await deliver(inv["id"], "Noxdock (automatic)")
                out["sent"] += 1
            except HTTPException:
                out["failed"] += 1
    return out


async def loop():
    await asyncio.sleep(120)
    while True:
        try:
            await tick()
        except Exception:  # noqa: BLE001
            logger.exception("subscriptions")
        await asyncio.sleep(EVERY)


async def on_startup():
    try:
        await C.db().subscriptions.create_index("customer_id")
        await C.db().subscription_invoices.create_index("subscription_id")
        await C.db().domains.create_index("name", unique=True)
    except Exception as e:  # noqa: BLE001
        logger.warning("indexes: %s", e)
    # Noxdock was restarted while one was being sent
    await C.db().subscription_invoices.update_many({"status": "running", "step": "mailing"}, {"$set": {
        "status": "check", "note": "Noxdock was updated while it was being mailed. Look in Odoo whether the customer got it."}})
    await C.db().subscription_invoices.update_many({"status": "running"}, {"$set": {"status": "failed", "note": "Noxdock was updated while it was at work. Send it again."}})
    if os.environ.get("NOXDOCK_ODOO_LOOP", "1") != "0":
        asyncio.get_event_loop().create_task(loop())


# ── routes ────────────────────────────────────────────────────────────────
def _may_change(staff: dict) -> bool:
    return C.is_admin(staff) or C.is_manager(staff)


async def _admin(request: Request) -> dict:
    staff = await C.require_page(request, "customers", "billing")
    if not _may_change(staff):
        raise HTTPException(403, "Only admins change subscriptions and send their invoices")
    return staff


async def _customer(cid: str) -> dict:
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Customer not found")
    return c


class Line(BaseModel):
    id: Optional[str] = Field(None, max_length=40)
    product_id: int
    qty: float = Field(1, gt=0, le=10000)
    price: float = Field(ge=-1_000_000, le=1_000_000)
    platform: str = Field("", max_length=20)
    tenant_id: str = Field("", max_length=80)
    tenant_name: str = Field("", max_length=160)
    service_id: Optional[str] = Field(None, max_length=40)


class SubIn(BaseModel):
    name: str = Field("", max_length=120)
    period: str
    next_date: str = Field(max_length=10)
    lines: List[Line] = Field(min_length=1, max_length=60)
    domains: bool = True
    domain_days: int = Field(60, ge=15, le=120)
    auto_send: bool = False


async def _check(c: dict, body: SubIn, old: Optional[dict] = None) -> dict:
    if body.period not in MONTHS:
        raise HTTPException(400, "Choose per month, per quarter or per year")
    d = _date(body.next_date)
    if not d or d > today() + timedelta(days=732) or (d < today() and body.next_date != (old or {}).get("next_date")):
        raise HTTPException(400, "The next invoice is today or later")
    prods = {p["odoo_id"]: p for p in await _products()}
    lines, seen = [], set()
    for x in body.lines:
        if x.product_id not in prods:
            raise HTTPException(400, "Unknown product. Fetch the products from Odoo first")
        if x.platform and x.platform not in PLATFORMS:
            raise HTTPException(400, "Unknown platform")
        key = (x.product_id, x.platform, x.tenant_id)
        if key in seen:
            raise HTTPException(400, f"{prods[x.product_id]['name']} is on it twice. Change the number instead")
        seen.add(key)
        lines.append({**x.model_dump(), "id": x.id or C.new_id(8), "price": round(x.price, 2), "product_name": prods[x.product_id]["name"]})
    if _total(lines) <= 0:
        raise HTTPException(400, "The total has to be more than zero")
    for o in await C.db().subscriptions.find({"customer_id": c["id"], "status": {"$ne": "stopped"}, "id": {"$ne": (old or {}).get("id")}}, {"_id": 0}).to_list(100):
        if hit := next((x for x in o["lines"] if (x["product_id"], x.get("platform"), x.get("tenant_id")) in seen), None):
            raise HTTPException(409, f"{hit['product_name']} is already on the subscription “{o['name']}”")
    try:
        twice = await odoo_bills(c)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Odoo can't be asked whether it invoices this already: {e}")
    if hit := next((x for x in lines if x["product_id"] in twice), None):
        raise HTTPException(409, f"Odoo already invoices {hit['product_name']} itself, with subscription {twice[hit['product_id']]}. Leave it off here, or stop it in Odoo first")
    if body.auto_send and not (c.get("email") or "").strip():
        raise HTTPException(400, f"{c['name']} has no e-mail address, so nothing can be sent by itself")
    return {"name": body.name.strip() or f"{body.period.capitalize()} subscription", "period": body.period, "next_date": d.isoformat(),
            "day": d.day if body.next_date != (old or {}).get("next_date") else old.get("day") or d.day, "lines": lines, "domains": body.domains, "domain_days": body.domain_days, "auto_send": body.auto_send}


async def _stamp(sid: str):
    """The lines are services of the customer too: the same one when it is there, else a new one. Services that left the subscription stay."""
    sub = await C.db().subscriptions.find_one({"id": sid}, {"_id": 0})
    c = await _customer(sub["customer_id"])
    services, live, mine = c.get("services") or [], sub["status"] != "stopped", set()
    for x in sub["lines"] if live else []:
        s = next((s for s in services if s.get("status") != "stopped" and s["id"] not in mine and s.get("product_id") == x["product_id"]
                  and (s["id"] == x.get("service_id") or not s.get("tenant_id") or (s.get("platform"), s.get("tenant_id")) == (x.get("platform"), x.get("tenant_id")))), None)
        if not s:
            s = {"id": C.new_id(), "product_id": x["product_id"], "product_name": x["product_name"], "note": "", "logins": [], "status": "active", "existing": True, "since": C.iso(),
                 "starts_on": sub["next_date"], "history": [{"at": C.iso(), "status": "active", "by": sub.get("created_by"), "reason": f"On subscription “{sub['name']}”"}]}
            services.append(s)
        if x.get("tenant_id"):
            s.update(platform=x["platform"], tenant_id=x["tenant_id"], tenant_name=x["tenant_name"])
        s.update(price=round(x["price"] * x["qty"], 2), period=sub["period"], next_invoice=sub["next_date"], next_source="noxdock", noxdock_sub=sid)
        for k in ("platform", "tenant_id", "tenant_name"):
            s.setdefault(k, "")
        s.pop("detected", None)
        s.pop("period_guessed", None)
        x["service_id"] = s["id"]
        mine.add(s["id"])
    for s in services:
        if s.get("noxdock_sub") == sid and s["id"] not in mine:
            s.pop("noxdock_sub")
            s.update(next_invoice=None, next_source=None)
    await C.db().customers.update_one({"id": c["id"]}, {"$set": {"services": services, "updated_at": C.iso()}})
    await C.db().subscriptions.update_one({"id": sid}, {"$set": {"lines": sub["lines"]}})


async def _remember(lines: list):
    got = {x["platform"]: x["product_id"] for x in lines if x.get("platform") in PLATFORMS}
    if got:
        await C.db().settings.update_one({"_id": "subscription_products"}, {"$set": got}, upsert=True)


@router.get("/customers/{cid}/subscriptions")
async def of_customer(cid: str, request: Request):
    staff = await C.require_page(request, "customers", "billing")
    await _customer(cid)
    subs = await C.db().subscriptions.find({"customer_id": cid}, {"_id": 0}).sort("created_at", -1).to_list(100)
    for s in subs:
        s["upcoming"] = await upcoming(s) if s["status"] != "stopped" else None
        s["per_month"] = per_month(s)
    subs.sort(key=lambda s: ("active", "paused", "stopped").index(s["status"]))
    invs = await C.db().subscription_invoices.find({"customer_id": cid}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return {"subscriptions": subs, "invoices": invs, "domains": await domains_of(cid), "may_change": _may_change(staff)}


@router.get("/customers/{cid}/subscriptions/suggest")
async def suggest(cid: str, request: Request):
    """What can go on a new subscription: the services that run without one, and the environments nothing is paid for yet."""
    await _admin(request)
    c = await _customer(cid)
    prods, chosen = await _products(), await chosen_products()
    try:
        twice = await odoo_bills(c)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Odoo didn't answer: {e}")
    known, out, have = {p["odoo_id"] for p in prods}, [], set()
    for s in c.get("services") or []:
        if s.get("status") not in ("active", "paused"):
            continue
        if s.get("tenant_id"):
            have.add((s.get("platform"), s["tenant_id"]))
        if s.get("noxdock_sub") or s.get("period") not in MONTHS or s.get("product_id") not in known or s["product_id"] in twice:
            continue
        out.append({"product_id": s["product_id"], "product_name": s["product_name"], "qty": 1, "price": s.get("price") or 0, "platform": s.get("platform") or "", "tenant_id": s.get("tenant_id") or "",
                    "tenant_name": s.get("tenant_name") or "", "service_id": s["id"], "period": s["period"], "next_invoice": s.get("next_invoice"), "why": "service"})
    for p in c.get("platforms") or []:
        if p.get("platform") not in PLATFORMS or (p["platform"], p.get("tenant_id")) in have:
            continue
        g = guess(p["platform"], prods, chosen)
        if g and g["odoo_id"] in twice:
            continue
        out.append({"product_id": (g or {}).get("odoo_id"), "product_name": (g or {}).get("name"), "qty": 1, "price": (g or {}).get("price"), "platform": p["platform"], "tenant_id": p.get("tenant_id") or "",
                    "tenant_name": p.get("tenant_name") or "", "service_id": None, "period": None, "next_invoice": None, "why": "environment"})
    return {"lines": out, "odoo": [{"product_id": k, "order": v, "product_name": next((p["name"] for p in prods if p["odoo_id"] == k), str(k))} for k, v in twice.items()],
            "today": today().isoformat(), "email": c.get("email") or "", "in_odoo": bool(c.get("odoo_partner_id"))}


@router.post("/customers/{cid}/subscriptions")
async def add(cid: str, body: SubIn, request: Request):
    staff = await _admin(request)
    c = await _customer(cid)
    if not c.get("odoo_partner_id"):
        raise HTTPException(400, f"{c['name']} is not in Odoo yet")
    sub = {"id": C.new_id(), "customer_id": cid, "customer_name": c["name"], **await _check(c, body), "status": "active", "created_at": C.iso(), "created_by": staff["name"], "updated_at": C.iso()}
    await C.db().subscriptions.insert_one(dict(sub))
    await _stamp(sub["id"])
    await _remember(sub["lines"])
    await C.audit(staff, "subscription.added", sub["name"], customer=cid, total=_total(sub["lines"]), period=sub["period"], auto_send=sub["auto_send"])
    return await C.db().subscriptions.find_one({"id": sub["id"]}, {"_id": 0})


async def _sub(sid: str) -> dict:
    s = await C.db().subscriptions.find_one({"id": sid}, {"_id": 0})
    if not s:
        raise HTTPException(404, "Subscription not found")
    return s


@router.put("/subscriptions/{sid}")
async def change(sid: str, body: SubIn, request: Request):
    staff, old = await _admin(request), await _sub(sid)
    if old["status"] == "stopped":
        raise HTTPException(409, "This subscription was stopped. Make a new one")
    upd = await _check(await _customer(old["customer_id"]), body, old)
    await C.db().subscriptions.update_one({"id": sid}, {"$set": {**upd, "updated_at": C.iso()}})
    await _stamp(sid)
    await _remember(upd["lines"])
    await C.audit(staff, "subscription.changed", upd["name"], customer=old["customer_id"], total=_total(upd["lines"]), period=upd["period"], next_date=upd["next_date"], auto_send=upd["auto_send"])
    return await _sub(sid)


class AutoIn(BaseModel):
    auto_send: bool


@router.put("/subscriptions/{sid}/auto")
async def set_auto(sid: str, body: AutoIn, request: Request):
    """Send by itself, or only after somebody's OK. What already waits keeps waiting for a person."""
    staff, sub = await _admin(request), await _sub(sid)
    if body.auto_send and not ((await _customer(sub["customer_id"])).get("email") or "").strip():
        raise HTTPException(400, f"{sub['customer_name']} has no e-mail address, so nothing can be sent by itself")
    await C.db().subscriptions.update_one({"id": sid}, {"$set": {"auto_send": body.auto_send, "updated_at": C.iso()}})
    await C.audit(staff, "subscription.auto_send", sub["name"], customer=sub["customer_id"], on=body.auto_send)
    return await _sub(sid)


class StateIn(BaseModel):
    status: str = Field(pattern="^(active|paused|stopped)$")


@router.put("/subscriptions/{sid}/state")
async def set_state(sid: str, body: StateIn, request: Request):
    """Only the invoices pause or stop. The services themselves go on until somebody stops those."""
    staff, sub = await _admin(request), await _sub(sid)
    if sub["status"] == "stopped":
        raise HTTPException(409, "This subscription was stopped. Make a new one")
    upd = {"status": body.status, "updated_at": C.iso()}
    if body.status == "active":
        d = _date(sub["next_date"])
        while d < today():             # what passed while it was paused isn't invoiced afterwards
            d = after(d, MONTHS[sub["period"]], sub.get("day"))
        upd["next_date"] = d.isoformat()
    await C.db().subscriptions.update_one({"id": sid}, {"$set": upd})
    await _stamp(sid)
    await C.audit(staff, "subscription.state", sub["name"], customer=sub["customer_id"], status=body.status)
    return await _sub(sid)


class ActIn(BaseModel):
    action: str = Field(pattern="^(send|skip|sent|again)$")


@router.post("/subscription-invoices/{iid}")
async def act(iid: str, body: ActIn, request: Request):
    """send: make it in Odoo and mail it. skip: don't invoice this. For one that may have been mailed: sent (it was) or again (it wasn't)."""
    staff = await _admin(request)
    inv = await C.db().subscription_invoices.find_one({"id": iid}, {"_id": 0})
    if not inv:
        raise HTTPException(404, "Not found")
    if body.action == "send":
        return await deliver(iid, staff["name"])
    if body.action == "again":
        r = await C.db().subscription_invoices.update_one({"id": iid, "status": "check"}, {"$set": {"status": "failed", "updated_at": C.iso()}})
        if not r.modified_count:
            raise HTTPException(409, "Already handled")
        return await deliver(iid, staff["name"])
    if body.action == "skip" and inv.get("odoo_id"):
        raise HTTPException(409, "This invoice is in Odoo already. Cancel it there, or send it")
    was = ["waiting", "failed"] if body.action == "skip" else ["check"]
    r = await C.db().subscription_invoices.update_one({"id": iid, "status": {"$in": was}}, {"$set": {"status": "skipped" if body.action == "skip" else "sent", "by": staff["name"], "updated_at": C.iso()}})
    if not r.modified_count:
        raise HTTPException(409, "Already handled")
    await C.audit(staff, f"subscription.invoice_{body.action}", inv["customer_name"], customer=inv["customer_id"], total=inv["total"])
    return await C.db().subscription_invoices.find_one({"id": iid}, {"_id": 0})


@router.get("/billing/subscriptions")
async def overview(request: Request):
    """For the page Billing: what waits for somebody, and all subscriptions."""
    staff = await C.require_page(request, "billing", "customers")
    subs = await C.db().subscriptions.find({"status": {"$ne": "stopped"}}, {"_id": 0}).sort("next_date", 1).to_list(5000)
    rows = [{**{k: s.get(k) for k in ("id", "customer_id", "customer_name", "name", "period", "next_date", "status", "auto_send")}, "total": _total(s["lines"]), "per_month": per_month(s),
             "platforms": sorted({x["platform"] for x in s["lines"] if x.get("platform")})} for s in subs]
    waiting = await C.db().subscription_invoices.find({"status": {"$in": list(OPEN)}}, {"_id": 0}).sort("created_at", 1).to_list(500)
    return {"subscriptions": rows, "waiting": waiting, "per_month": round(sum(r["per_month"] for r in rows if r["status"] == "active"), 2), "may_change": _may_change(staff)}


class DomainIn(BaseModel):
    expires: Optional[str] = Field(None, max_length=10)
    price: Optional[float] = Field(None, ge=0, le=100000)
    product_id: Optional[int] = None
    bill: Optional[bool] = None


@router.put("/customers/{cid}/domains/{name}/renewal")
async def set_domain(cid: str, name: str, body: DomainIn, request: Request):
    """Add a domain name to this customer, or change when it expires, what it costs and whether it's invoiced. Only fields that are sent change."""
    staff = await _admin(request)
    c, name = await _customer(cid), name.strip().lower().rstrip(".")
    if not DOMAIN.match(name):
        raise HTTPException(400, "That is not a domain name, like koodh.com")
    sent, upd = body.model_dump(exclude_unset=True), {}
    if sent.get("expires") and not _date(sent["expires"]):
        raise HTTPException(400, "Fill in the day it expires")
    if sent.get("product_id") is not None and not await C.db().products.find_one({"odoo_id": sent["product_id"]}):
        raise HTTPException(400, "Unknown product. Fetch the products from Odoo first")
    for k, v in sent.items():
        upd[f"renewal.{k}"] = (v or None) if k == "expires" else v
    old = await C.db().domains.find_one({"name": name}, {"_id": 0})
    if old and old.get("customer_id") not in (None, cid):
        other = await C.db().customers.find_one({"id": old["customer_id"]}, {"_id": 0, "name": 1}) or {}
        raise HTTPException(409, f"{name} belongs to {other.get('name') or 'another customer'}")
    await C.db().domains.update_one({"name": name}, {"$set": {"customer_id": cid, **upd}, "$setOnInsert": {"id": C.new_id(), "created_at": C.iso()}}, upsert=True)
    if sent.get("product_id"):
        await C.db().settings.update_one({"_id": "subscription_products"}, {"$set": {"domain": sent["product_id"]}}, upsert=True)
    if not old:
        try:
            found = await registry(name)
            await C.db().domains.update_one({"name": name}, {"$set": {"renewal.checked_at": C.iso(), **{f"renewal.{k}": v for k, v in found.items()}}})
        except Exception as e:  # noqa: BLE001
            logger.info("registry %s: %s", name, e)
    await C.audit(staff, "domain.renewal", name, customer=cid, **sent)
    return {"domains": await domains_of(c["id"])}
