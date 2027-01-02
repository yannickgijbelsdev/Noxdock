"""Which services does a customer have? Read from its invoices in Odoo.

The latest invoice decides: every product on it is a service the customer has now. Earlier invoices tell how often it
comes back (the period) and since when (the start date). Products that came back on earlier invoices of the past
13 months but are not on the latest one are shown too, unticked — a separate yearly invoice, say.
Nothing is stored here: the proposals are read live and staff confirm them (POST /customers/{cid}/services, existing)."""
import logging
import re
from datetime import date, datetime, timedelta
from statistics import median

from fastapi import APIRouter, HTTPException, Request

import core as C

logger = logging.getLogger("noxdock.detect")
router = APIRouter(prefix="/api")

MAX_INVOICES = 60
_WORDS = (("monthly", r"\b(maand|maandelijks|month|monthly|per maand|/\s*m(nd)?)\b"),
          ("quarterly", r"\b(kwartaal|driemaandelijks|quarter|quarterly|q[1-4])\b"),
          ("yearly", r"\b(jaar|jaarlijks|year|yearly|annual|annually|jaarabonnement)\b"))


def _day(v) -> date | None:
    try:
        return datetime.strptime((v or "")[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def _period_from_gaps(days: list) -> str | None:
    if not days:
        return None
    gaps = [(b - a).days for a, b in zip(days, days[1:]) if (b - a).days > 0]
    if not gaps:
        return None
    g = median(gaps)
    return "monthly" if g <= 45 else "quarterly" if g <= 135 else "yearly" if g <= 450 else None


def _period_from_text(text: str) -> str | None:
    t = (text or "").lower()
    for period, rx in _WORDS:
        if re.search(rx, t):
            return period
    return None


MONTHS = {"monthly": 1, "quarterly": 3, "yearly": 12}
_sale_fields: dict = {}


def add_period(d: date, period: str) -> date | None:
    m = MONTHS.get(period)
    if not m or not d:
        return None
    y, mo = divmod(d.month - 1 + m, 12)
    year, month = d.year + y, mo + 1
    last = (date(year + (month // 12), month % 12 + 1, 1) - timedelta(days=1)).day
    return date(year, month, min(d.day, last))


def _plan_period(plan: dict) -> str | None:
    unit, n = (plan.get("billing_period_unit") or plan.get("recurring_rule_type") or ""), plan.get("billing_period_value") or plan.get("recurring_interval") or 1
    months = {"month": n, "year": 12 * n}.get(unit)
    return {1: "monthly", 3: "quarterly", 12: "yearly"}.get(months)


async def subscriptions(s: dict, partner_id: int) -> dict:
    """The customer's running subscriptions in Odoo, per product: next invoice date, plan and order. Empty when this
    Odoo has no subscriptions app."""
    import odoo
    if "f" not in _sale_fields:
        try:
            _sale_fields["f"] = set(await odoo.call(s, "sale.order", "fields_get", [], {"attributes": ["type"]}) or {})
        except Exception:  # noqa: BLE001
            _sale_fields["f"] = set()
    have = _sale_fields["f"]
    if not {"is_subscription", "next_invoice_date"} <= have:
        return {}
    dom = [["is_subscription", "=", True], ["partner_id", "child_of", partner_id]]
    if "subscription_state" in have:
        dom.append(["subscription_state", "in", ["3_progress", "4_paused"]])
    fields = ["name", "next_invoice_date", "plan_id", "start_date"] + (["subscription_state"] if "subscription_state" in have else [])
    orders = await odoo.call(s, "sale.order", "search_read", [dom], {"fields": [f for f in fields if f in have or f == "name"], "limit": 500}) or []
    if not orders:
        return {}
    plans = {}
    plan_ids = sorted({o["plan_id"][0] for o in orders if o.get("plan_id")})
    if plan_ids:
        try:
            for pl in await odoo.call(s, "sale.subscription.plan", "read", [plan_ids], {"fields": ["name", "billing_period_value", "billing_period_unit"]}) or []:
                plans[pl["id"]] = pl
        except Exception:  # noqa: BLE001 — the period then comes from the invoices
            pass
    by_order = {o["id"]: o for o in orders}
    out = {}
    for ln in await odoo.call(s, "sale.order.line", "search_read", [[["order_id", "in", list(by_order)], ["product_id", "!=", False]]],
                              {"fields": ["order_id", "product_id", "price_subtotal"], "limit": 5000}) or []:
        o = by_order.get(ln["order_id"][0])
        if not o or not o.get("next_invoice_date"):
            continue
        plan = plans.get((o.get("plan_id") or [None])[0]) or {}
        cur = out.get(ln["product_id"][0])
        if cur and cur["next"] <= o["next_invoice_date"]:
            continue
        out[ln["product_id"][0]] = {"next": o["next_invoice_date"][:10], "order": o["name"], "plan": (o.get("plan_id") or [None, ""])[1] or plan.get("name", ""),
                                    "period": _plan_period(plan), "price": ln.get("price_subtotal"), "start": (o.get("start_date") or "")[:10] or None}
    return out


async def proposals(c: dict) -> dict:
    import odoo
    invoices = await C.db().invoices.find({"customer_id": c["id"], "kind": "invoice"}, {"_id": 0}).sort("date", -1).to_list(MAX_INVOICES)
    if not invoices:
        return {"invoice": None, "services": [], "note": "No invoices in Odoo for this customer yet."}
    s = await odoo.odoo_settings()
    if not odoo.ready(s):
        raise HTTPException(400, "Odoo is not connected")
    by_id = {i["odoo_id"]: i for i in invoices}
    try:
        lines = await odoo.call(s, "account.move.line", "search_read",
                                [[["move_id", "in", list(by_id)], ["display_type", "=", "product"], ["product_id", "!=", False]]],
                                {"fields": ["move_id", "product_id", "name", "quantity", "price_unit", "discount"], "limit": 5000})
    except odoo.OdooError as e:
        raise HTTPException(502, str(e))
    try:
        subs = await subscriptions(s, c["odoo_partner_id"]) if c.get("odoo_partner_id") else {}
    except Exception as e:  # noqa: BLE001 — without subscriptions the dates come from the invoices
        logger.warning("subscriptions %s: %s", c.get("name"), e)
        subs = {}
    latest = invoices[0]
    cutoff = (_day(latest["date"]) or date.today()) - timedelta(days=400)
    seen: dict = {}
    for ln in lines or []:
        inv = by_id.get((ln.get("move_id") or [None])[0])
        pid = (ln.get("product_id") or [None])[0]
        if not inv or not pid:
            continue
        seen.setdefault(pid, []).append((inv, ln))
    products = {p["odoo_id"]: p for p in await C.db().products.find({"odoo_id": {"$in": list(seen)}}, {"_id": 0}).to_list(2000)}
    running = {x.get("product_id") for x in c.get("services") or [] if x.get("status") != "stopped"}
    ignored = set(c.get("ignored_products") or [])          # lines staff removed: "not a service"
    single_platform = (c.get("platforms") or [None])[0] if len(c.get("platforms") or []) == 1 else None
    out = []
    for pid, hits in seen.items():
        hits.sort(key=lambda h: h[0]["date"] or "")
        last_inv, last_ln = hits[-1]
        on_latest = any(inv["odoo_id"] == latest["odoo_id"] for inv, _ in hits)
        recent = [inv for inv, _ in hits if (_day(inv["date"]) or date.min) >= cutoff]
        if not on_latest and len(recent) < 2:
            continue                                  # once, long ago: not something the customer has now
        days = sorted({_day(inv["date"]) for inv, _ in hits if _day(inv["date"])})
        prod = products.get(pid) or {}
        name = (last_ln.get("product_id") or [None, ""])[1] or prod.get("name") or str(pid)
        period = _period_from_gaps(days) or _period_from_text(f"{last_ln.get('name')} {name}")
        guessed = period is None
        if guessed:
            period = "once" if prod.get("type") and prod.get("type") != "service" else "quarterly"
        sub = subs.get(pid)
        if sub and sub.get("period"):
            period, guessed = sub["period"], False
        qty = last_ln.get("quantity") or 1
        price = round((last_ln.get("price_unit") or 0) * qty * (1 - (last_ln.get("discount") or 0) / 100), 2)
        why = [f"on {last_inv['number']} ({last_inv['date']})" if on_latest else f"on {len(recent)} invoices this past year, not on the latest"]
        if len(days) > 1:
            why.append(f"billed {len(days)}× since {days[0].isoformat()}")
        out.append({
            "product_id": pid, "product_name": prod.get("name") or name, "known_product": bool(prod), "code": prod.get("code") or "",
            "price": price, "qty": qty, "period": period, "period_guessed": guessed, "start_date": days[0].isoformat() if days else latest["date"],
            "last_invoice": last_inv["number"], "last_invoice_date": last_inv["date"], "invoices": len(days),
            **_next(sub, last_inv["date"], period), "on_latest": on_latest, "already": pid in running,
            "suggest": on_latest and pid not in running and pid not in ignored and bool(prod) and period != "once",
            "ignored": pid in ignored,
            "platform": (single_platform or {}).get("platform", ""), "tenant_id": (single_platform or {}).get("tenant_id", ""),
            "tenant_name": (single_platform or {}).get("tenant_name", ""), "why": " · ".join(why)})
    out.sort(key=lambda x: (not x["on_latest"], x["already"], x["product_name"].lower()))
    return {"invoice": {"number": latest["number"], "date": latest["date"], "total": latest.get("total"), "odoo_id": latest["odoo_id"]},
            "services": out, "note": ""}


def _next(sub: dict | None, last_day: str, period: str) -> dict:
    """When the next invoice comes: Odoo's subscription says it; otherwise the last invoice plus the period."""
    if sub:
        return {"next_invoice": sub["next"], "next_source": "subscription", "subscription": sub["order"], "plan": sub["plan"]}
    nxt = add_period(_day(last_day), period)
    return {"next_invoice": nxt.isoformat() if nxt else None, "next_source": "invoices" if nxt else None, "subscription": None, "plan": ""}


async def refresh_dates(cid: str | None = None) -> dict:
    """Every running service of an Odoo customer gets its recurring date, refreshed on every sync."""
    n = 0
    q = {"odoo_partner_id": {"$ne": None}, "services.status": {"$in": ["active", "paused"]}, **({"id": cid} if cid else {})}
    for c in await C.db().customers.find(q, {"_id": 0}).to_list(5000):
        try:
            found = {p["product_id"]: p for p in (await proposals(c))["services"]}
        except Exception as e:  # noqa: BLE001 — one customer never blocks the rest
            logger.warning("dates %s: %s", c.get("name"), e)
            continue
        services, changed = c.get("services") or [], False
        for x in services:
            p = found.get(x.get("product_id"))
            if x.get("status") not in ("active", "paused") or not p or x.get("noxdock_sub"):   # a subscription of Noxdock knows its own date
                continue
            fresh = {"next_invoice": p["next_invoice"], "next_source": p["next_source"], "subscription": p["subscription"], "plan": p["plan"],
                     "last_invoice": p["last_invoice"], "last_invoice_date": p["last_invoice_date"]}
            if p["next_source"] != "subscription" and x.get("period") != p["period"]:   # staff set another period: count with theirs
                nxt = add_period(_day(p["last_invoice_date"]), x.get("period"))
                fresh.update(next_invoice=nxt.isoformat() if nxt else None, next_source="invoices" if nxt else None)
            if x.get("detected") and p["next_source"] == "subscription" and p["period"] != x.get("period"):
                fresh.update(period=p["period"], period_guessed=False)                     # the subscription knows the period
            if any(x.get(k) != v for k, v in fresh.items()):
                x.update(fresh)
                changed = True
                n += 1
        if changed:
            await C.db().customers.update_one({"id": c["id"]}, {"$set": {"services": services}})
    return {"services": n}


@router.get("/customers/{cid}/detect-services")
async def detect_services(cid: str, request: Request):
    await C.require_page(request, "customers")
    c = await C.db().customers.find_one({"id": cid}, {"_id": 0})
    if not c:
        raise HTTPException(404, "Not found")
    return await proposals(c)


async def auto_fill() -> dict:
    """Customers in Odoo with no services yet get the services their latest invoice shows — once per customer, so a
    service you remove later is not added again. Marked 'detected' so staff can check them; nothing on a platform changes."""
    done, added = 0, 0
    rows = await C.db().customers.find({"odoo_partner_id": {"$ne": None}, "services_detected_at": None}, {"_id": 0}).to_list(5000)
    for c in rows:
        if c.get("services"):
            await C.db().customers.update_one({"id": c["id"]}, {"$set": {"services_detected_at": C.iso(), "services_detected": 0}})
            continue
        try:
            found = await proposals(c)
        except Exception as e:  # noqa: BLE001 — one customer never blocks the rest
            logger.warning("detect %s: %s", c.get("name"), e)
            continue
        if not found["invoice"]:
            continue                                   # no invoices yet: look again on a later sync
        new = []
        for p in [x for x in found["services"] if x["suggest"]]:
            since = datetime.strptime(p["start_date"], "%Y-%m-%d")
            new.append({"id": C.new_id(), "product_id": p["product_id"], "product_name": p["product_name"], "code": p["code"], "platform": p["platform"],
                        "tenant_id": p["tenant_id"], "tenant_name": p["tenant_name"], "price": p["price"], "period": p["period"],
                        "note": f"Detected from {p['last_invoice']}", "logins": [], "status": "active", "existing": True, "detected": True,
                        "period_guessed": p["period_guessed"], "starts_on": p["start_date"], "next_invoice": p["next_invoice"], "next_source": p["next_source"],
                        "subscription": p["subscription"], "plan": p["plan"], "last_invoice": p["last_invoice"], "last_invoice_date": p["last_invoice_date"], "since": since.strftime("%Y-%m-%dT00:00:00+00:00"),
                        "history": [{"at": C.iso(), "status": "active", "by": "Noxdock",
                                     "reason": f"Detected from invoice {found['invoice']['number']} — runs since {p['start_date']}, no quote"}]})
        upd = {"$set": {"services_detected_at": C.iso(), "services_detected": len(new), "updated_at": C.iso()}}
        if new:
            upd["$push"] = {"services": {"$each": new}}
        await C.db().customers.update_one({"id": c["id"], "services.0": {"$exists": False}}, upd)
        await C.audit({"name": "Noxdock", "kind": "system"}, "service.detected", c["name"], customer=c["id"], services=[x["product_name"] for x in new])
        done += 1
        added += len(new)
    return {"customers": done, "services": added}


@router.post("/customers/{cid}/services/{sid}/checked")
async def mark_checked(cid: str, sid: str, request: Request):
    """Staff looked at a detected service and it is right."""
    staff = await C.require_page(request, "customers")
    r = await C.db().customers.update_one({"id": cid, "services.id": sid}, {"$unset": {"services.$.detected": "", "services.$.period_guessed": ""}})
    if not r.matched_count:
        raise HTTPException(404, "Service not found")
    await C.audit(staff, "service.checked", sid, customer=cid)
    return {"ok": True}
