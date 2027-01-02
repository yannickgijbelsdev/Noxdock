"""Overdue invoices that stop the agents, and subscriptions with their invoices and domain names. Odoo is faked; nothing is ever sent."""
import asyncio
from datetime import date, timedelta

import pytest
from fastapi import HTTPException

import billing
import core
import odoo
import quotes
import subscriptions as S
from test_noxdock import _second_colleague, setup_owner, staff_client

def run(x):
    return asyncio.run(x)


def day(n):
    return (S.today() + timedelta(days=n)).isoformat()


class Odoo:
    """Just enough of Odoo: invoices, the mail composer, and its own subscriptions."""
    def __init__(self):
        self.moves, self.mails, self.fail, self.own, self.total_off = {}, [], None, [], 0

    async def rpc(self, url, service, method, args):
        if service == "common":
            return 7
        model, meth, a, kw = args[3], args[4], args[5], args[6]
        if self.fail == (model, meth):
            self.fail = None
            raise odoo.OdooError("Odoo is not reachable (ReadTimeout)")
        if model == "account.move" and meth == "create":
            mid = 500 + len(self.moves)
            v = a[0]
            total = sum(x[2]["quantity"] * x[2]["price_unit"] for x in v["invoice_line_ids"]) + self.total_off
            self.moves[mid] = {"id": mid, "name": False, "state": "draft", "move_type": "out_invoice", "invoice_origin": v["invoice_origin"], "amount_untaxed": total, "amount_total": round(total * 1.21, 2), "vals": v}
            return mid
        if model == "account.move" and meth == "search_read":
            dom = {x[0]: x[2] for x in a[0]}
            if "invoice_origin" in dom:
                return [m for m in self.moves.values() if m["invoice_origin"] == dom["invoice_origin"] and m["state"] != "cancel"]
            return [m for m in self.moves.values() if m["id"] in dom["id"] and m["state"] == "posted"]
        if model == "account.move" and meth == "read":
            return [self.moves[i] for i in a[0]]
        if model == "account.move" and meth == "action_post":
            for i in a[0]:
                self.moves[i].update(state="posted", name=f"INV/{i}")
            return True
        if model == "account.move" and meth == "write":
            return True
        if model == "ir.model.data":
            return [{"res_id": 45}]
        if model == "mail.compose.message":
            if meth == "action_send_mail":
                self.mails.append(kw["context"]["default_res_id"])
            return 1
        if model == "sale.order" and meth == "fields_get":
            return {"is_subscription": {}, "next_invoice_date": {}, "name": {}}
        if model == "sale.order" and meth == "search_read":
            return [{"id": 1, "name": "S00001", "next_invoice_date": "2027-02-01"}] if self.own else []
        if model == "sale.order.line":
            return [{"order_id": [1, "S00001"], "product_id": [p, "x"], "price_subtotal": 10} for p in self.own]
        raise AssertionError((model, meth))


@pytest.fixture
def o(monkeypatch):
    import detect
    detect._sale_fields.clear()
    billing._asked.clear()
    x = Odoo()
    monkeypatch.setattr(odoo, "_rpc", x.rpc)

    async def nothing(_name):
        return {}
    monkeypatch.setattr(S, "registry", nothing)
    yield x
    detect._sale_fields.clear()


@pytest.fixture
def c(o):
    c = setup_owner()
    assert c.put("/api/odoo/settings", json={"url": "https://odoo.test", "db": "t", "login": "a@b.be", "api_key": "k", "enabled": True}).status_code == 200

    async def seed():
        await core.db().products.insert_many([
            {"odoo_id": 11, "name": "Clara Site", "price": 120.0, "active": True}, {"odoo_id": 12, "name": "Clara Campaigns", "price": 75.0, "active": True},
            {"odoo_id": 13, "name": "Clara Frames", "price": 50.0, "active": True}, {"odoo_id": 14, "name": "Domeinnaam", "price": 20.0, "active": True}])
        await core.db().customers.insert_one({"id": "k1", "name": "Bakkerij Smets BV", "email": "info@smets.test", "odoo_partner_id": 900, "services": [], "created_at": core.iso(),
                                              "platforms": [{"platform": "clara", "tenant_id": "s1", "tenant_name": "Smets site"}, {"platform": "frames", "tenant_id": "f1", "tenant_name": "Smets tv"}]})
    run(seed())
    return c


def invoice(oid, due, open_=100.0, cid="k1", o=None):
    run(core.db().invoices.insert_one({"id": f"i{oid}", "odoo_id": oid, "number": f"F{oid}", "kind": "invoice", "customer_id": cid, "open": open_, "total": 100.0, "due": due, "date": due,
                                       "payment_state": "not_paid", "partner_name": "Smets"}))
    if o:
        o.moves[oid] = {"id": oid, "state": "posted", "amount_residual": open_, "payment_state": "not_paid", "invoice_date_due": due, "invoice_origin": "", "name": f"F{oid}"}


def sub(c, **kw):
    lines = kw.pop("lines", [{"product_id": 11, "price": 120, "platform": "clara", "tenant_id": "s1", "tenant_name": "Smets site"}])
    return c.post("/api/customers/k1/subscriptions", json={"period": "monthly", "next_date": day(0), "lines": lines, **kw})


def invs():
    return run(core.db().subscription_invoices.find({}, {"_id": 0}).sort("from", 1).to_list(100))


# ── overdue ───────────────────────────────────────────────────────────────
def test_only_an_invoice_past_its_due_date_blocks(c, o):
    invoice(1, day(5), o=o)
    invoice(2, day(0), o=o)            # due today: still in time
    run(billing.guard("k1"))
    assert c.get("/api/billing/late").json()["customers"] == []
    invoice(3, day(-3), o=o)
    with pytest.raises(HTTPException) as e:
        run(billing.guard("k1"))
    assert e.value.status_code == 402 and "Bakkerij Smets BV" in e.value.detail and "3 days" in e.value.detail
    run(billing.guard(None))
    run(billing.guard("somebody-else"))
    b = c.get("/api/billing/late").json()["customers"]
    assert b[0]["count"] == 1 and b[0]["amount"] == 100 and b[0]["days_late"] == 3


def test_a_payment_of_a_minute_ago_counts(c, o):
    invoice(3, day(-3), o=o)
    o.moves[3]["amount_residual"] = 0
    run(billing.guard("k1"))
    assert run(billing.blocked("k1")) is None


def test_cancelled_in_odoo_no_longer_blocks_and_odoo_away_keeps_blocking(c, o):
    invoice(3, day(-3), o=o)
    o.fail = ("account.move", "search_read")
    with pytest.raises(HTTPException):
        run(billing.guard("k1"))
    o.moves[3]["state"] = "cancel"
    assert c.post("/api/customers/k1/recheck-payment").json() == {"blocked": False}


def test_task_of_a_ticket_and_a_name_in_the_prompt(c, o):
    invoice(3, day(-3), o=o)
    run(core.db().tickets.insert_one({"id": "t1", "account": {"id": "k1"}}))
    assert run(billing.customer_of({"ticket_id": "t1"})) == "k1"
    assert run(billing.customer_of({"agent": {"customer_id": "k2"}, "ticket_id": "t1"})) == "k2"
    with pytest.raises(HTTPException):
        run(billing.guard_task({"ticket_id": "t1"}))
    assert run(billing.mentioned("Pas de site van Bakkerij Smets aan"))["customer_id"] == "k1"
    assert run(billing.mentioned("Pas de site van de bakker aan")) is None


def test_no_agent_starts_by_any_way_until_it_is_paid(c, o, monkeypatch):
    import agent as A

    async def ok(*_a):
        return None
    started = []

    async def advance(run_id):
        started.append(run_id)
    monkeypatch.setattr(A, "ready", ok)
    monkeypatch.setattr(A, "advance", advance)
    run(core.db().tasks.insert_one({"id": "w1", "title": "Site aanpassen", "status": "todo", "created_by_id": None, "agent": {"enabled": True, "customer_id": "k1", "bill_id": "b1"}}))
    run(core.db().office_bills.insert_one({"id": "b1", "status": "ready", "customer_id": "k1", "customer_name": "Bakkerij Smets", "doc": {"name": "S1"}}))      # its quote is signed
    invoice(3, day(-3), o=o)
    r = c.post("/api/tasks/w1/run")
    assert r.status_code == 402 and "overdue" in r.json()["detail"] and started == []
    assert run(core.db().agent_runs.count_documents({})) == 0
    o.moves[3]["amount_residual"] = 0
    billing._asked.clear()
    assert c.post("/api/tasks/w1/run").status_code == 200 and len(started) == 1


def _colleague(c, pages):
    sid, _ws = _second_colleague(c)
    run(core.db().staff.update_one({"id": sid}, {"$set": {"pages": pages}}))
    lotte = staff_client()
    lotte.cookies.set(core.COOKIE, core.make_jwt({"typ": "session", "sub": sid, "sid": "s-" + sid}, 600))
    return lotte


def test_who_may_not_see_money_sees_that_it_is_late_without_the_amount(c, o, monkeypatch):
    invoice(3, day(-3), o=o)
    lotte = _colleague(c, ["tickets"])
    real = core.can
    monkeypatch.setattr(core, "can", lambda s, p: p == "tickets" if s["name"].startswith("Lotte") else real(s, p))
    got = lotte.get("/api/billing/late").json()
    assert got["money"] is False and got["customers"] == [{"customer_id": "k1", "name": "Bakkerij Smets BV", "count": 1, "days_late": 3}]


# ── subscriptions ─────────────────────────────────────────────────────────
def test_suggest_then_one_subscription_with_the_environments(c, o):
    s = c.get("/api/customers/k1/subscriptions/suggest").json()
    assert [(x["platform"], x["product_id"], x["price"]) for x in s["lines"]] == [("clara", 11, 120.0), ("frames", 13, 50.0)]
    r = sub(c, next_date=day(10), lines=[{k: x[k] for k in ("product_id", "price", "platform", "tenant_id", "tenant_name")} for x in s["lines"]])
    assert r.status_code == 200, r.text
    assert r.json()["auto_send"] is False                       # never by itself unless somebody switched it on
    svcs = c.get("/api/customers/k1").json()["services"]
    assert {(x["platform"], x["price"], x["period"], x["next_invoice"]) for x in svcs} == {("clara", 120.0, "monthly", day(10)), ("frames", 50.0, "monthly", day(10))}
    assert c.get("/api/customers/k1/subscriptions/suggest").json()["lines"] == []
    assert sub(c).status_code == 409                            # the same thing isn't charged twice
    got = c.get("/api/customers/k1/subscriptions").json()["subscriptions"][0]
    assert got["upcoming"]["total"] == 170 and got["per_month"] == 170
    assert c.get("/api/billing/subscriptions").json()["per_month"] == 170


def test_waits_for_an_ok_then_makes_posts_and_mails_once(c, o):
    sub(c)
    assert run(S.tick(force=True))["ready"] == 1
    assert run(S.tick(force=True))["ready"] == 0                # not twice
    assert o.moves == {} and o.mails == []                      # nothing in Odoo before the OK
    i = invs()[0]
    assert i["status"] == "waiting" and i["total"] == 120
    r = c.post(f"/api/subscription-invoices/{i['id']}", json={"action": "send"})
    assert r.status_code == 200 and r.json()["status"] == "sent" and r.json()["number"] == "INV/500"
    assert o.mails == [500] and "Smets site" in o.moves[500]["vals"]["invoice_line_ids"][0][2]["name"]
    assert c.post(f"/api/subscription-invoices/{i['id']}", json={"action": "send"}).status_code == 409
    assert o.mails == [500]
    s = c.get("/api/customers/k1/subscriptions").json()["subscriptions"][0]
    assert s["next_date"] == S.after(S.today(), 1).isoformat()


def test_auto_send_only_where_it_is_on(c, o):
    s = sub(c, auto_send=True).json()
    assert run(S.tick(force=True))["sent"] == 1
    assert o.mails == [500] and invs()[0]["by"] == "Noxdock (automatic)"
    assert run(S.tick(force=True))["sent"] == 0
    # switched off after it was put ready: a person decides
    run(core.db().subscriptions.update_one({"id": s["id"]}, {"$set": {"next_date": day(0), "auto_send": False}}))
    run(core.db().subscription_invoices.update_one({}, {"$set": {"status": "waiting", "auto": True}}))
    assert run(S.tick(force=True))["sent"] == 0 and o.mails == [500]


def test_no_invoice_at_night(c, o, monkeypatch):
    from datetime import datetime
    sub(c, auto_send=True)
    night = datetime.combine(S.today(), datetime.min.time()).replace(hour=3)
    monkeypatch.setattr(S, "now_be", lambda: night)
    assert run(S.tick())["sent"] == 0 and invs() == []


def test_retry_goes_on_with_the_same_invoice(c, o):
    sub(c)
    run(S.tick(force=True))
    i = invs()[0]
    o.fail = ("account.move", "action_post")
    assert c.post(f"/api/subscription-invoices/{i['id']}", json={"action": "send"}).status_code == 502
    assert invs()[0]["status"] == "failed" and len(o.moves) == 1
    run(core.db().subscription_invoices.update_one({}, {"$set": {"odoo_id": None}}))      # even when Noxdock never heard the number back
    assert c.post(f"/api/subscription-invoices/{i['id']}", json={"action": "send"}).status_code == 200
    assert len(o.moves) == 1 and o.mails == [500]


def test_unsure_mail_is_never_sent_again_by_itself(c, o):
    sub(c, auto_send=True)
    o.fail = ("mail.compose.message", "action_send_mail")
    assert run(S.tick(force=True))["failed"] == 1
    i = invs()[0]
    assert i["status"] == "check"
    run(S.tick(force=True))
    assert o.mails == []
    assert c.post(f"/api/subscription-invoices/{i['id']}", json={"action": "send"}).status_code == 409
    assert c.post(f"/api/subscription-invoices/{i['id']}", json={"action": "skip"}).status_code == 409
    assert c.post(f"/api/subscription-invoices/{i['id']}", json={"action": "again"}).json()["status"] == "sent"
    assert o.mails == [500] and len(o.moves) == 1


def test_a_different_total_in_odoo_is_not_posted(c, o):
    sub(c)
    run(S.tick(force=True))
    o.total_off = 30
    assert c.post(f"/api/subscription-invoices/{invs()[0]['id']}", json={"action": "send"}).status_code == 502
    assert o.moves[500]["state"] == "draft" and o.mails == []


def test_what_odoo_invoices_itself_is_refused(c, o):
    o.own = [11]
    assert sub(c).status_code == 409
    o.own = []
    assert sub(c).status_code == 200
    run(S.tick(force=True))
    o.own = [11]                                                # somebody made it in Odoo afterwards
    r = c.post(f"/api/subscription-invoices/{invs()[0]['id']}", json={"action": "send"})
    assert r.status_code == 502 and "S00001" in r.json()["detail"] and o.moves == {}


def test_skip_pause_and_stop(c, o):
    s = sub(c).json()
    run(S.tick(force=True))
    i = invs()[0]
    assert c.post(f"/api/subscription-invoices/{i['id']}", json={"action": "skip"}).json()["status"] == "skipped"
    assert c.put(f"/api/subscriptions/{s['id']}/state", json={"status": "paused"}).status_code == 200
    run(core.db().subscriptions.update_one({}, {"$set": {"next_date": day(-40)}}))
    assert run(S.tick(force=True))["ready"] == 0
    back = c.put(f"/api/subscriptions/{s['id']}/state", json={"status": "active"}).json()
    assert back["next_date"] >= day(0)                          # the time it was paused isn't charged afterwards
    c.put(f"/api/subscriptions/{s['id']}/state", json={"status": "stopped"})
    assert c.get("/api/customers/k1").json()["services"][0].get("noxdock_sub") is None
    assert c.put(f"/api/subscriptions/{s['id']}/state", json={"status": "active"}).status_code == 409


def test_the_31st_comes_back_after_a_short_month():
    assert S.after(date(2027, 1, 31), 1, 31) == date(2027, 2, 28)
    assert S.after(date(2027, 2, 28), 1, 31) == date(2027, 3, 31)
    assert S.after(date(2027, 11, 30), 3, 31) == date(2028, 2, 29)


def test_a_domain_that_nearly_expires_comes_on_the_invoice_once(c, o):
    assert c.put("/api/customers/k1/domains/smets.be/renewal", json={"expires": day(40)}).status_code == 200
    c.put("/api/customers/k1/domains/later.be/renewal", json={"expires": day(200)})
    c.put("/api/customers/k1/domains/free.be/renewal", json={"expires": day(20), "bill": False})
    s = sub(c).json()
    up = c.get("/api/customers/k1/subscriptions").json()["subscriptions"][0]["upcoming"]
    assert [x.get("domain") for x in up["lines"]] == [None, "smets.be"] and up["total"] == 140
    run(S.tick(force=True))
    assert [x.get("domain") for x in invs()[0]["lines"]] == [None, "smets.be"]
    run(core.db().subscriptions.update_one({"id": s["id"]}, {"$set": {"next_date": day(0)}}))
    run(S.tick(force=True))
    assert sum(x.get("domain") == "smets.be" for i in invs() for x in i["lines"]) == 1


def test_a_domain_that_cant_wait_gets_its_own_invoice(c, o):
    c.put("/api/customers/k1/domains/smets.be/renewal", json={"expires": day(40), "price": 25})
    sub(c, period="yearly", next_date=day(300))
    assert run(S.tick(force=True))["ready"] == 1
    i = invs()[0]
    assert i["kind"] == "domains" and i["total"] == 25 and i["lines"][0]["domain"] == "smets.be"
    assert run(S.tick(force=True))["ready"] == 0


def test_domain_of_another_customer_and_strange_names(c, o):
    run(core.db().domains.insert_one({"id": "d", "name": "ander.be", "customer_id": "k2"}))
    run(core.db().customers.insert_one({"id": "k2", "name": "Ander"}))
    assert c.put("/api/customers/k1/domains/ander.be/renewal", json={}).status_code == 409
    assert c.put("/api/customers/k1/domains/nodomain/renewal", json={}).status_code == 400
    # Cloudflare knows it better than what somebody filled in
    run(core.db().domains.insert_one({"id": "e", "name": "cf.com", "customer_id": "k1", "cloudflare": {"expires_at": day(90) + "T00:00:00Z"}, "renewal": {"expires": day(10)}}))
    d = c.get("/api/customers/k1/subscriptions").json()["domains"][0]
    assert d["expires"] == day(90) and d["source"] == "cloudflare"


def test_only_admins_change_or_send(c, o):
    s = sub(c).json()
    run(S.tick(force=True))
    lotte = _colleague(c, None)
    assert lotte.put(f"/api/subscriptions/{s['id']}/auto", json={"auto_send": True}).status_code == 403
    assert lotte.post(f"/api/subscription-invoices/{invs()[0]['id']}", json={"action": "send"}).status_code == 403
    assert lotte.post("/api/customers/k1/subscriptions", json={"period": "monthly", "next_date": day(0), "lines": [{"product_id": 12, "price": 1}]}).status_code == 403
    assert staff_client().get("/api/billing/late").status_code in (401, 403)


def test_restart_while_sending(c, o):
    sub(c)
    run(S.tick(force=True))
    run(core.db().subscription_invoices.update_one({}, {"$set": {"status": "running", "step": "mailing"}}))
    run(S.on_startup())
    assert invs()[0]["status"] == "check"


def test_a_domain_that_was_only_guessed_waits_for_a_colleague(c, o):
    run(core.db().domains.insert_one({"id": "e", "name": "mail.be", "customer_id": "k1", "cloudflare": {"match": "e-mail"}, "renewal": {"expires": day(20)}}))
    sub(c)
    up = lambda: [x.get("domain") for x in c.get("/api/customers/k1/subscriptions").json()["subscriptions"][0]["upcoming"]["lines"]]  # noqa: E731
    assert up() == [None]
    c.put("/api/customers/k1/domains/mail.be/renewal", json={"bill": True})
    assert up() == [None, "mail.be"]


def test_customers_are_found_by_invoice_quote_and_domain(c, o):
    invoice(77, day(5))
    run(core.db().quotes.insert_one({"id": "q", "name": "S00955", "customer_id": "k1"}))
    run(core.db().domains.insert_one({"id": "e", "name": "iets-anders.be", "customer_id": "k1"}))
    for q in ("F77", "S00955", "iets-anders"):
        assert [x["id"] for x in c.get("/api/customers", params={"q": q}).json()["customers"]] == ["k1"]
    assert c.get("/api/customers", params={"q": "S9999"}).json()["customers"] == []
