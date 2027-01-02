"""Domains and DNS of a customer: whose domain it is, who may look and change, and what VDC says is passed on."""
import json

import httpx
import pytest

import contacts
import core as C
import customer_dns as D
from test_noxdock import add_platform, asyncio_run, setup_owner, sign_in, staff_client


@pytest.fixture
def vdc(monkeypatch):
    got = []
    answers = {"zones": {"zones": [
        {"name": "grk.fm", "status": "active", "expires_at": "2027-02-01", "expires_source": "rdap", "sites": [{"tenant_id": "root-grk-fm"}]},
        {"name": "koodh.com", "status": "active", "sites": [{"tenant_id": "clr"}, {"tenant_id": "ascit"}]},
        {"name": "autosoft.be", "status": "active", "sites": [{"tenant_id": "linked-to-nobody"}]}, {"name": "loose.be", "status": "active", "sites": []}]},
        "sites": {"sites": [{"tenant_id": "root-grk-fm"}]}, "records": {"records": []},
        "change": {"ok": True, "change": {"action": "changed", "before": {"type": "A", "name": "grk.fm", "content": "1.1.1.1"}, "after": {"type": "A", "name": "grk.fm", "content": "2.2.2.2"}}}}

    class Client:
        def __init__(self, **kw): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False

        async def post(self, url, content=None, headers=None):
            d = json.loads(content)
            got.append({**d, "url": url, "auth": headers["Authorization"]})
            a = answers.get(d["op"], {"ok": True})
            return httpx.Response(a[0], json=a[1]) if isinstance(a, tuple) else httpx.Response(200, json=a)
    monkeypatch.setattr(D.httpx, "AsyncClient", Client)
    return got, answers


def _customers():
    asyncio_run(C.db().customers.insert_many([
        {"id": "c1", "name": "GRK", "platforms": [{"platform": "vdc", "tenant_id": "root-grk-fm", "tenant_name": "grk.fm"}], "domains": ["gmail-like.com"]},
        {"id": "c2", "name": "Autosoft", "platforms": [{"platform": "vdc", "tenant_id": "ascit", "tenant_name": "ascit.koodh.com"}], "domains": ["autosoft.be"]}]))


def _owner():
    c = staff_client()
    got = setup_owner()
    c = got if hasattr(got, "get") else c
    add_platform(c, "vdc", "https://vdc.koodh.com")
    return c


def test_domains_find_their_customer_and_choices_stay(vdc):
    got, _ = vdc
    c = _owner(); _customers()
    d = c.get("/api/customers/c1/domains").json()
    assert [x["name"] for x in d["domains"]] == ["grk.fm"] and d["domains"][0]["expires_at"] == "2027-02-01" and d["sites"]
    assert got[0]["url"] == "https://vdc.koodh.com/api/noxdock/dns" and got[0]["auth"].startswith("Noxdock noxdock:")
    assert [x["name"] for x in c.get("/api/customers/c2/domains").json()["domains"]] == ["autosoft.be"]      # never koodh.com
    assert c.get("/api/domains/koodh.com/records").status_code == 404
    assert c.post("/api/customers/c2/domains", json={"name": "loose.be"}).status_code == 200
    assert c.delete("/api/customers/c2/domains/autosoft.be").status_code == 200
    assert [x["name"] for x in c.get("/api/customers/c2/domains").json()["domains"]] == ["loose.be"]
    assert c.post("/api/customers/c2/domains", json={"name": "not-there.be"}).status_code == 404
    # a domain that the subscriptions gave to a customer stays there
    asyncio_run(C.db().domains.update_one({"name": "grk.fm"}, {"$set": {"customer_id": "c2"}}))
    asyncio_run(D.refresh())
    assert asyncio_run(C.db().domains.find_one({"name": "grk.fm"}))["customer_id"] == "c2"


def test_changing_needs_a_linked_admin(vdc):
    got, answers = vdc
    c = _owner(); _customers()
    c.get("/api/customers/c1/domains")
    body = {"action": "change", "record_id": "r1", "record": {"type": "A", "name": "grk.fm", "content": "2.2.2.2"}, "seen": {"type": "A", "name": "grk.fm", "content": "1.1.1.1"}}
    n = len(got)
    assert c.post("/api/domains/grk.fm/change", json=body).status_code == 403 and len(got) == n       # no VDC account linked
    asyncio_run(C.db().staff.update_many({}, {"$set": {"links": {"vdc": "y@koodh.com"}}}))
    r = c.post("/api/domains/grk.fm/change", json=body)
    assert r.status_code == 200, r.text
    assert got[-1]["account"] == "y@koodh.com" and got[-1]["seen"]["content"] == "1.1.1.1" and got[-1]["confirmed"] is False
    log = asyncio_run(C.db().audit.find_one({"action": "dns.changed"}))
    assert log["detail"]["before"] == "1.1.1.1" and log["detail"]["after"] == "2.2.2.2"
    answers["change"] = (428, {"detail": "This belongs to e-mail."})
    r = c.post("/api/domains/grk.fm/change", json=body)
    assert r.status_code == 428 and r.json()["detail"] == "This belongs to e-mail."
    assert c.put("/api/customers/c2/sites/root-grk-fm/dns", json={"on": True}).status_code == 404       # somebody else's website
    assert c.put("/api/customers/c1/sites/root-grk-fm/dns", json={"on": True, "seen": {"grk.fm": "1.1.1.1"}}).status_code == 200
    asyncio_run(C.db().staff.update_many({}, {"$set": {"role": "agent", "email": "x@koodh.com"}}))
    assert c.get("/api/domains/grk.fm/records").status_code == 200
    assert c.post("/api/domains/grk.fm/change", json=body).status_code == 403


def test_the_page_opens_when_vdc_is_old_or_away(vdc):
    _, answers = vdc
    c = _owner(); _customers()
    answers["zones"] = (404, {"detail": "Not Found"})
    d = c.get("/api/customers/c1/domains").json()
    assert d["domains"] == [] and "needs an update" in d["error"]
