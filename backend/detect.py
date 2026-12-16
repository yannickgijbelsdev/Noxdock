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
        qty = last_ln.get("quantity") or 1
        price = round((last_ln.get("price_unit") or 0) * qty * (1 - (last_ln.get("discount") or 0) / 100), 2)
        why = [f"on {last_inv['number']} ({last_inv['date']})" if on_latest else f"on {len(recent)} invoices this past year, not on the latest"]
        if len(days) > 1:
            why.append(f"billed {len(days)}× since {days[0].isoformat()}")
        out.append({
            "product_id": pid, "product_name": prod.get("name") or name, "known_product": bool(prod), "code": prod.get("code") or "",
            "price": price, "qty": qty, "period": period, "period_guessed": guessed, "start_date": days[0].isoformat() if days else latest["date"],
            "last_invoice": last_inv["number"], "invoices": len(days), "on_latest": on_latest, "already": pid in running,
            "suggest": on_latest and pid not in running and bool(prod) and period != "once",
            "platform": (single_platform or {}).get("platform", ""), "tenant_id": (single_platform or {}).get("tenant_id", ""),
            "tenant_name": (single_platform or {}).get("tenant_name", ""), "why": " · ".join(why)})
    out.sort(key=lambda x: (not x["on_latest"], x["already"], x["product_name"].lower()))
    return {"invoice": {"number": latest["number"], "date": latest["date"], "total": latest.get("total"), "odoo_id": latest["odoo_id"]},
            "services": out, "note": ""}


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
                        "period_guessed": p["period_guessed"], "starts_on": p["start_date"], "since": since.strftime("%Y-%m-%dT00:00:00+00:00"),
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
