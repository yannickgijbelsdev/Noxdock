"""Printers: a PC as print station, printers, jobs from invoices/files/uploads, and what a station may (not) do."""
import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

import core
import printing
import server
from test_clock import colleague
from test_noxdock import GW, setup_owner

HP = {"name": "HP Bureau é", "driver": "HP", "port": "IP_192.168.1.20"}
USB = {"name": "Label", "driver": "Brother", "port": "USB001"}
TO_PDF = {"name": "Microsoft Print to PDF", "driver": "x", "port": "PORTPROMPT:"}


@pytest.fixture(autouse=True)
def _no_waiting(monkeypatch):
    monkeypatch.setattr(printing, "WAIT", 0)
    printing._wake.clear()


def pdf(pages=1, size=(827, 1169)):
    out = io.BytesIO()
    first, *rest = [Image.new("RGB", size, "white") for _ in range(pages)]
    first.save(out, "PDF", resolution=100, save_all=True, append_images=rest)
    return out.getvalue()


def station(c, name="Balie"):
    r = c.post("/api/print/stations", json={"name": name}).json()
    tok = r["installer"].split("NOXDOCK_PRINT_TOKEN=")[1].split('"')[0]
    pc = TestClient(server.app, base_url="https://testserver")
    pc.headers.update({**GW, "Authorization": f"Print {tok}"})
    return r, pc


def poll(pc, printers=(HP, USB, TO_PDF), **kw):
    return pc.post("/api/print/agent/poll", json={"host": "PC1", "version": 1, "printers": list(printers), **kw})


def ready(c):
    st, pc = station(c)
    assert poll(pc).status_code == 200
    p = c.post("/api/print/printers", json={"station_id": st["id"], "system_name": HP["name"], "name": "Bureau", "sides": "two"}).json()
    return st, pc, p


def upload(c, pid, data=None, ctype="application/pdf", **form):
    return c.post("/api/print/upload", files={"file": ("brief.pdf", data or pdf(), ctype)}, data={"printer_id": pid, **form})


def test_station_reports_printers_and_admin_adds_them():
    c = setup_owner()
    st, pc, p = ready(c)
    s = c.get("/api/print/setup").json()
    assert s["stations"][0]["online"] and s["stations"][0]["host"] == "PC1"
    assert {x["name"]: x["added"] for x in s["stations"][0]["found"]} == {HP["name"]: True, USB["name"]: False}     # no "print to PDF"
    assert p["default"] and "token_hash" not in str(s)
    add = lambda n: c.post("/api/print/printers", json={"station_id": st["id"], "system_name": n, "name": "Nog een"}).status_code
    assert add(HP["name"]) == 409 and add("Bestaat niet") == 400 and add(TO_PDF["name"]) == 400
    second = c.post("/api/print/printers", json={"station_id": st["id"], "system_name": USB["name"], "name": "Labels"}).json()
    c.patch(f"/api/print/printers/{second['id']}", json={"default": True})
    assert {x["name"]: x["default"] for x in c.get("/api/print/printers").json()["printers"]} == {"Bureau": False, "Labels": True}


def test_installer_is_a_plain_windows_file():
    c = setup_owner()
    r, _ = station(c)
    text = r["installer"]
    text.encode("ascii")
    assert "\n" not in text.replace("\r\n", "") and text.startswith("@echo off")
    assert text.count("#### noxdock print ####") == 1       # the .cmd looks for this mark


def test_print_goes_once_to_the_pc_and_is_removed():
    c = setup_owner()
    _, pc, p = ready(c)
    j = upload(c, p["id"], pdf(2), copies=3).json()
    assert j["status"] == "queued" and j["pages"] == 2
    raw = poll(pc)
    raw.content.decode("ascii")                             # accents are escaped, for PowerShell 5
    job = raw.json()["job"]
    assert (job["printer"], job["copies"], job["sides"], job["pages"]) == (HP["name"], 3, "two", 2)
    assert poll(pc).json()["job"] is None                   # never handed out twice
    r = pc.get(f"/api/print/agent/jobs/{j['id']}/pages/1")
    img = Image.open(io.BytesIO(r.content))
    assert abs(img.width / img.info["dpi"][0] - 8.27) < 0.02 and round(img.info["dpi"][0]) == 300
    assert pc.get(f"/api/print/agent/jobs/{j['id']}/pages/2").status_code == 404
    assert pc.post(f"/api/print/agent/jobs/{j['id']}/done", json={"ok": True}).status_code == 200
    assert c.get("/api/print/jobs").json()["jobs"][0]["status"] == "done"
    assert pc.get(f"/api/print/agent/jobs/{j['id']}/pages/0").status_code == 404

    async def left():
        return await core.db().files.count_documents({}) + await core.db().file_chunks.count_documents({})
    import asyncio
    assert asyncio.run(left()) == 0


def test_error_of_the_printer_is_shown():
    c = setup_owner()
    _, pc, p = ready(c)
    j = upload(c, p["id"]).json()
    poll(pc)
    pc.post(f"/api/print/agent/jobs/{j['id']}/done", json={"ok": False, "error": "The RPC server is unavailable"})
    last = c.get("/api/print/jobs").json()["jobs"][0]
    assert last["status"] == "failed" and "RPC" in last["error"]


def test_pictures_print_and_other_files_do_not():
    c = setup_owner()
    _, pc, p = ready(c)
    png = io.BytesIO(); Image.new("RGBA", (400, 200), (255, 0, 0, 128)).save(png, "PNG")
    assert upload(c, p["id"], png.getvalue(), "image/png").json()["pages"] == 1
    j = poll(pc).json()["job"]
    img = Image.open(io.BytesIO(pc.get(f"/api/print/agent/jobs/{j['id']}/pages/0").content))
    assert img.width > img.height
    assert upload(c, p["id"], b"PK\x03\x04", "application/zip").status_code == 415
    assert upload(c, p["id"], b"%PDF-1.4 kapot").status_code == 400
    assert upload(c, p["id"], b"geen foto", "image/png").status_code == 400
    assert upload(c, p["id"], copies=51).status_code == 422 and upload(c, p["id"], sides="three").status_code == 400


def test_pc_that_is_off(monkeypatch):
    c = setup_owner()
    _, pc, p = ready(c)
    j = upload(c, p["id"]).json()
    monkeypatch.setattr(printing, "ONLINE", -5)
    r = upload(c, p["id"])
    assert r.status_code == 409 and "Balie" in r.json()["detail"]
    monkeypatch.setattr(printing, "EXPIRE", -5)              # waited too long: it doesn't come out hours later
    assert c.get("/api/print/jobs").json()["jobs"][0]["status"] == "failed"
    monkeypatch.setattr(printing, "EXPIRE", 600)
    assert poll(pc).json()["job"] is None and j["status"] == "queued"


def test_printer_gone_from_windows():
    c = setup_owner()
    _, pc, p = ready(c)
    poll(pc, printers=[USB])
    assert upload(c, p["id"]).status_code == 409


def test_colleagues_print_but_do_not_manage_or_see_others():
    c = setup_owner()
    st, pc, p = ready(c)
    k, _ = colleague(c)
    upload(c, p["id"])
    mine = upload(k, p["id"]).json()
    assert [j["id"] for j in k.get("/api/print/jobs").json()["jobs"]] == [mine["id"]]
    assert len(c.get("/api/print/jobs").json()["jobs"]) == 2
    other = next(j["id"] for j in c.get("/api/print/jobs").json()["jobs"] if j["id"] != mine["id"])
    assert k.delete(f"/api/print/jobs/{other}").status_code == 404 and k.delete(f"/api/print/jobs/{mine['id']}").status_code == 200
    assert k.get("/api/print/setup").status_code == k.post("/api/print/stations", json={"name": "Mijn"}).status_code == 403
    assert k.post(f"/api/print/printers/{p['id']}/test").status_code == 403 and c.post(f"/api/print/printers/{p['id']}/test").status_code == 200
    assert TestClient(server.app, base_url="https://testserver", headers=GW).get("/api/print/printers").status_code == 401


def test_document_rights_are_those_of_the_page():
    c = setup_owner()
    _, pc, p = ready(c)
    k, kid = colleague(c)
    f = c.post("/api/files", files={"file": ("contract.pdf", pdf(), "application/pdf")}).json()
    body = {"printer_id": p["id"], "kind": "file", "ref": f["id"]}
    assert c.post("/api/print/jobs", json=body).json()["title"] == "contract.pdf"
    c.patch(f"/api/staff/{kid}", json={"pages": ["vault"]})
    assert k.post("/api/print/jobs", json=body).status_code == 403
    assert c.post("/api/print/jobs", json={**body, "kind": "customer-file"}).status_code == 404
    assert c.post("/api/print/jobs", json={**body, "kind": "vault"}).status_code == 400
    assert c.post("/api/print/jobs", json={**body, "kind": "invoice"}).status_code == 404


def test_stations_only_see_their_own_jobs_and_stop_when_removed():
    c = setup_owner()
    st, pc, p = ready(c)
    _, other = station(c, "Magazijn")
    j = upload(c, p["id"]).json()
    assert poll(other).json()["job"] is None
    poll(pc)
    assert other.get(f"/api/print/agent/jobs/{j['id']}/pages/0").status_code == 404
    assert pc.get("/api/print/jobs").status_code == 401                      # a station is no colleague
    new = c.post(f"/api/print/stations/{st['id']}/installer").json()["installer"]
    assert poll(pc).status_code == 410 and "NOXDOCK_PRINT_TOKEN" in new       # the old program stops
    c.delete(f"/api/print/stations/{st['id']}")
    assert c.get("/api/print/printers").json()["printers"] == []
    assert c.get("/api/print/jobs").json()["jobs"][0]["status"] == "failed"


def test_delivery_slip_of_a_known_order(monkeypatch):
    import asyncio
    import httpx
    import quotes
    c = setup_owner()
    _, pc, p = ready(c)
    asyncio.run(core.db().quotes.insert_one({"id": "q1", "odoo_id": 300, "name": "S00300"}))

    async def call(model, method, args, kw=None):
        if model == "stock.picking":
            return [{"id": args[0][0], "name": "WH/OUT/00012", "sale_id": [300 if args[0][0] == 12 else 999, "S"]}]
        return [{"access_token": "tok"}]

    async def s():
        return {"url": "https://koodh.odoo.com"}
    seen = []

    async def get(self, url, **kw):
        seen.append(url)
        return httpx.Response(200, content=pdf())
    monkeypatch.setattr(quotes, "_call", call); monkeypatch.setattr(quotes, "_s", s); monkeypatch.setattr(httpx.AsyncClient, "get", get)
    r = c.post("/api/print/jobs", json={"printer_id": p["id"], "kind": "delivery", "ref": "12"})
    assert r.status_code == 200 and r.json()["title"] == "WH_OUT_00012.pdf"
    assert seen == ["https://koodh.odoo.com/my/picking/pdf/12?access_token=tok&report_type=pdf"]
    assert c.post("/api/print/jobs", json={"printer_id": p["id"], "kind": "delivery", "ref": "13"}).status_code == 404
