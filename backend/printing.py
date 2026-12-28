"""Printers: print straight from Noxdock, without the browser's print window.

Noxdock runs in a data centre and can't reach a printer in the office. So a small program (noxdock_print.ps1) runs on a
Windows PC in the office and asks Noxdock for work. It prints on every printer that is installed on that PC, so network
and USB printers of any make work the same way.

* station  that PC. It has a token of its own and no staff session (like a time clock) and can only fetch its own jobs.
* printer  a printer of a station that an admin added, with the name colleagues see.
* job      one document. Noxdock turns the PDF into page images, so the PC needs no PDF program. A job is handed out
           once: rather a print that must be sent again than the same invoice printed twice. The document is removed
           as soon as the job is over.

"done" means Windows took the job. Whether paper came out (empty tray, printer off) is something Windows shows, not us.
"""
import asyncio
import io
import json
import logging
import re
from datetime import timedelta
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

import core as C
import files as F

router = APIRouter(prefix="/api/print", tags=["print"])
logger = logging.getLogger("noxdock.print")
AGENT = Path(__file__).with_name("noxdock_print.ps1")
WAIT = 20                       # seconds a station's question stays open when there is nothing to print
ONLINE = 90                     # a station that asked for work this recently is on
EXPIRE = 10 * 60                # seconds: not fetched, or no answer, by then → failed
DPI = 300
MAX_PIXELS = 40_000_000
MAX_PAGES = 200
SIDES = ("default", "one", "two")
IMAGES = ("image/png", "image/jpeg", "image/webp", "image/gif")
# "printers" that make a file or ask where to save it: nobody sits at that PC to answer
VIRTUAL = re.compile(r"^(portprompt:|file:|nul:?$|shrfax:|xpsport:|onenote|microsoft\.office\.onenote)", re.I)
_wake: dict = {}                # station id → event: there is a job
_pdf = asyncio.Lock()           # PDFium handles one document at a time


# ── documents ─────────────────────────────────────────────────────────────
def _count(pdf: bytes) -> int:
    import pypdfium2 as pdfium
    try:
        doc = pdfium.PdfDocument(pdf)
    except pdfium.PdfiumError:
        raise HTTPException(400, "This PDF can't be opened (damaged, or locked with a password)")
    try:
        return len(doc)
    finally:
        doc.close()


def _render(pdf: bytes, n: int) -> bytes:
    """One page as a PNG that knows its real size (through its dpi)."""
    import pypdfium2 as pdfium
    doc = pdfium.PdfDocument(pdf)
    try:
        page = doc[n]
        w, h = page.get_size()                       # points: 72 to the inch
        dpi = min(DPI, (MAX_PIXELS / max(1.0, w * h)) ** 0.5 * 72)
        img = page.render(scale=dpi / 72, may_draw_forms=True).to_pil().convert("RGB")
        out = io.BytesIO()
        img.save(out, "PNG", dpi=(dpi, dpi), compress_level=3)
        return out.getvalue()
    finally:
        doc.close()


def _image_pdf(data: bytes) -> bytes:
    """A photo or screenshot on an A4 page, turned the way it fits best, never blown up past 150 dpi."""
    from PIL import Image, ImageOps
    try:
        img = Image.open(io.BytesIO(data))
        if img.width * img.height > MAX_PIXELS * 2:
            raise HTTPException(413, "This picture is too large to print")
        img = ImageOps.exif_transpose(img).convert("RGBA")
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001 — Pillow has many ways to say "not a picture"
        raise HTTPException(400, "This picture can't be opened")
    dpi, a4 = 200, (1654, 2339)
    size = a4[::-1] if img.width > img.height else a4
    margin = 80
    k = min((size[0] - 2 * margin) / img.width, (size[1] - 2 * margin) / img.height, dpi / 150 * 2)
    img = img.resize((max(1, int(img.width * k)), max(1, int(img.height * k))), Image.LANCZOS)
    page = Image.new("RGB", size, "white")
    page.paste(img, ((size[0] - img.width) // 2, (size[1] - img.height) // 2), img)
    out = io.BytesIO()
    page.save(out, "PDF", resolution=dpi, quality=92)
    return out.getvalue()


async def _source(kind: str, ref: str, request: Request) -> tuple:
    """(bytes, type, name) of a document in Noxdock. The page's own route fetches it, so the same rights apply."""
    import odoo
    import quotes
    import tickets
    if kind in ("invoice", "delivery") and not re.fullmatch(r"\d{1,12}", ref):
        raise HTTPException(404, "Not found")
    if kind == "invoice":
        r = await odoo.invoice_pdf(int(ref), request)
    elif kind == "delivery":
        r = await quotes.delivery_pdf(int(ref), request)
    elif kind == "quote":
        r = await quotes.quote_pdf(ref, request)
    elif kind == "file":
        r = await tickets.staff_file(ref, request)
    elif kind == "customer-file":
        r = await quotes.customer_file(ref, request)
    else:
        raise HTTPException(400, "Unknown document")
    meta = await C.db().files.find_one({"id": ref}, {"_id": 0, "name": 1}) if kind.endswith("file") else None
    m = re.search(r'filename="([^"]+)"', r.headers.get("content-disposition", ""))
    return bytes(r.body), r.media_type, (meta or {}).get("name") or (m.group(1) if m else "document.pdf")


# ── stations and printers ─────────────────────────────────────────────────
def _online(st: dict) -> bool:
    return (st.get("last_seen") or "") > C.iso(C.now() - timedelta(seconds=ONLINE))


async def _printers() -> List[dict]:
    stations = {s["id"]: s for s in await C.db().print_stations.find({}, {"_id": 0, "token_hash": 0}).to_list(200)}
    out = []
    for p in await C.db().printers.find({}, {"_id": 0}).sort("name", 1).to_list(500):
        st = stations.get(p["station_id"])
        if not st:
            continue
        here = p["system_name"] in [x["name"] for x in st.get("found") or []]
        why = "" if _online(st) and here else f"{st['name']} is off or not connected" if not _online(st) else f"No longer installed on {st['name']}"
        out.append({**{k: p.get(k) for k in ("id", "name", "system_name", "station_id", "sides", "default")}, "station": st["name"], "ready": not why, "why": why})
    return out


@router.get("/printers")
async def list_printers(request: Request):
    await C.current_staff(request)
    return {"printers": await _printers()}


@router.get("/setup")
async def setup(request: Request):
    await C.require_admin(request)
    used = {(p["station_id"], p["system_name"]) for p in await C.db().printers.find({}, {"_id": 0}).to_list(500)}
    out = []
    for s in await C.db().print_stations.find({}, {"_id": 0, "token_hash": 0}).sort("name", 1).to_list(200):
        out.append({**{k: s.get(k) for k in ("id", "name", "host", "last_seen", "created_at")}, "online": _online(s),
                    "found": [{**x, "added": (s["id"], x["name"]) in used} for x in s.get("found") or [] if not VIRTUAL.match(x.get("port") or "")]})
    return {"stations": out, "printers": await _printers()}


class StationIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)


def _installer(token: str) -> str:
    """One .cmd to double-click: it puts the program next to its settings and starts its setup. Windows lines, plain ASCII."""
    head = ("@echo off\nsetlocal\ntitle Noxdock Print\nset \"PSModulePath=\"\n"        # started from PowerShell 7, that would break PowerShell 5
            f'set "NOXDOCK_PRINT_URL={C.PUBLIC_URL}"\nset "NOXDOCK_PRINT_TOKEN={token}"\nset "NOXDOCK_PRINT_SELF=%~f0"\n'
            'set "NOXDOCK_PRINT_DIR=%LOCALAPPDATA%\\NoxdockPrint"\nif not exist "%NOXDOCK_PRINT_DIR%" mkdir "%NOXDOCK_PRINT_DIR%"\n'
            "powershell -NoProfile -ExecutionPolicy RemoteSigned -Command \"$s = [IO.File]::ReadAllText($env:NOXDOCK_PRINT_SELF); "
            "$m = '#### noxdock ' + 'print ####'; [IO.File]::WriteAllText($env:NOXDOCK_PRINT_DIR + '\\NoxdockPrint.ps1', $s.Substring($s.IndexOf($m)))\"\n"
            'powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%NOXDOCK_PRINT_DIR%\\NoxdockPrint.ps1" -Setup\n'
            "echo.\npause\nexit /b\n")
    return (head + AGENT.read_text("ascii")).replace("\r\n", "\n").replace("\n", "\r\n")


@router.post("/stations")
async def add_station(body: StationIn, request: Request):
    """A PC with printers. Its program, with the token inside, is given once."""
    admin = await C.require_admin(request)
    tok = C.token(24)
    st = {"id": C.new_id(), "name": body.name.strip(), "created_at": C.iso(), "last_seen": None, "host": "", "found": []}
    await C.db().print_stations.insert_one({**st, "token_hash": C.sha256(tok.encode())})
    await C.audit(admin, "print.station_added", st["name"])
    return {"id": st["id"], "name": st["name"], "filename": "Noxdock Print.cmd", "installer": _installer(tok)}


@router.post("/stations/{sid}/installer")
async def new_installer(sid: str, request: Request):
    """The program again (lost, or another PC takes over): the old token stops working."""
    admin = await C.require_admin(request)
    st = await _station(sid)
    tok = C.token(24)
    await C.db().print_stations.update_one({"id": sid}, {"$set": {"token_hash": C.sha256(tok.encode()), "last_seen": None}})
    await C.audit(admin, "print.station_renewed", st["name"])
    return {"id": sid, "name": st["name"], "filename": "Noxdock Print.cmd", "installer": _installer(tok)}


async def _station(sid: str) -> dict:
    st = await C.db().print_stations.find_one({"id": sid}, {"_id": 0})
    if not st:
        raise HTTPException(404, "Not found")
    return st


@router.delete("/stations/{sid}")
async def remove_station(sid: str, request: Request):
    admin = await C.require_admin(request)
    st = await _station(sid)
    await C.db().print_stations.delete_one({"id": sid})
    await C.db().printers.delete_many({"station_id": sid})
    for j in await C.db().print_jobs.find({"station_id": sid, "status": {"$in": ["queued", "printing"]}}, {"_id": 0}).to_list(500):
        await _finish(j, False, f"{st['name']} was removed")
    await C.audit(admin, "print.station_removed", st["name"])
    return {"ok": True}


class PrinterIn(BaseModel):
    station_id: str = Field(max_length=40)
    system_name: str = Field(max_length=300)
    name: str = Field(min_length=2, max_length=60)
    sides: str = "default"


class PrinterEdit(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=60)
    sides: Optional[str] = None
    default: Optional[bool] = None


def _sides(v: str) -> str:
    if v not in SIDES:
        raise HTTPException(400, "Unknown choice for the sides")
    return v


@router.post("/printers")
async def add_printer(body: PrinterIn, request: Request):
    admin = await C.require_admin(request)
    st = await _station(body.station_id)
    found = next((x for x in st.get("found") or [] if x["name"] == body.system_name and not VIRTUAL.match(x.get("port") or "")), None)
    if not found:
        raise HTTPException(400, f"{st['name']} doesn't have that printer")
    if await C.db().printers.find_one({"station_id": st["id"], "system_name": found["name"]}):
        raise HTTPException(409, "This printer is already in Noxdock")
    p = {"id": C.new_id(), "station_id": st["id"], "system_name": found["name"], "name": body.name.strip(), "sides": _sides(body.sides),
         "default": not await C.db().printers.count_documents({}), "created_at": C.iso()}
    await C.db().printers.insert_one(dict(p))
    await C.audit(admin, "print.printer_added", p["name"], station=st["name"], printer=found["name"])
    return p


@router.patch("/printers/{pid}")
async def edit_printer(pid: str, body: PrinterEdit, request: Request):
    admin = await C.require_admin(request)
    p = await C.db().printers.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(404, "Not found")
    upd = {k: v for k, v in body.model_dump().items() if v is not None}
    if "sides" in upd:
        _sides(upd["sides"])
    if upd.get("default"):
        await C.db().printers.update_many({}, {"$set": {"default": False}})
    if upd:
        await C.db().printers.update_one({"id": pid}, {"$set": upd})
        await C.audit(admin, "print.printer_changed", p["name"], **upd)
    return {**p, **upd}


@router.delete("/printers/{pid}")
async def remove_printer(pid: str, request: Request):
    admin = await C.require_admin(request)
    p = await C.db().printers.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(404, "Not found")
    await C.db().printers.delete_one({"id": pid})
    await C.audit(admin, "print.printer_removed", p["name"])
    return {"ok": True}


# ── jobs ──────────────────────────────────────────────────────────────────
def _job(j: dict) -> dict:
    return {k: j.get(k) for k in ("id", "title", "printer", "copies", "pages", "status", "error", "by", "created_at", "finished_at")}


async def _finish(j: dict, ok: bool, error: str = ""):
    r = await C.db().print_jobs.update_one({"id": j["id"], "status": {"$in": ["queued", "printing"]}},
                                           {"$set": {"status": "done" if ok else "failed", "error": error[:300], "finished_at": C.iso()}})
    if not r.modified_count:
        return
    await C.db().file_chunks.delete_many({"file_id": j["file_id"]})
    await C.db().files.delete_one({"id": j["file_id"]})
    from realtime import hub
    await hub.to_staff(j["staff_id"], {"t": "print.job", "job": _job(await C.db().print_jobs.find_one({"id": j["id"]}, {"_id": 0}))})


async def _expire():
    old = C.iso(C.now() - timedelta(seconds=EXPIRE))
    for j in await C.db().print_jobs.find({"status": "queued", "created_at": {"$lt": old}}, {"_id": 0}).to_list(200):
        await _finish(j, False, "Not printed: the computer with the printer didn't answer")
    for j in await C.db().print_jobs.find({"status": "printing", "claimed_at": {"$lt": old}}, {"_id": 0}).to_list(200):
        await _finish(j, False, "The computer with the printer stopped answering. Look at the printer before you print it again.")


async def _expire_later():
    await asyncio.sleep(EXPIRE + 5)
    try:
        await _expire()
    except Exception:  # noqa: BLE001 — the next look at the jobs does it
        logger.exception("print expire")


_tasks: set = set()


async def _send(staff: dict, printer_id: str, copies: int, sides: str, data: bytes, ctype: str, name: str) -> dict:
    _sides(sides)
    p = next((x for x in await _printers() if x["id"] == printer_id), None)
    if not p:
        raise HTTPException(404, "That printer is no longer in Noxdock")
    if not p["ready"]:
        raise HTTPException(409, f"{p['name']} can't print now: {p['why']}")
    if len(data) > F.MAX_FILE:
        raise HTTPException(413, "That file is larger than 50 MB")
    if data[:5] == b"%PDF-":
        pdf = data
    elif ctype in IMAGES:
        async with _pdf:
            pdf = await asyncio.to_thread(_image_pdf, data)
    else:
        raise HTTPException(415, "Noxdock prints PDFs and pictures")
    async with _pdf:
        pages = await asyncio.to_thread(_count, pdf)
    if not 1 <= pages <= MAX_PAGES:
        raise HTTPException(413, f"Noxdock prints at most {MAX_PAGES} pages at once")
    f = await F.save_bytes(pdf, name, "application/pdf", {"kind": "print", "id": staff["id"]})
    j = {"id": C.new_id(), "title": f["name"], "printer_id": p["id"], "printer": p["name"], "system_name": p["system_name"], "station_id": p["station_id"],
         "copies": copies, "sides": p["sides"] if sides == "default" else sides, "pages": pages, "file_id": f["id"], "status": "queued", "error": "",
         "staff_id": staff["id"], "by": staff["name"], "created_at": C.iso(), "finished_at": None}
    await C.db().print_jobs.insert_one(dict(j))
    await C.audit(staff, "print.sent", j["title"], printer=p["name"], pages=pages, copies=copies)
    if p["station_id"] in _wake:
        _wake[p["station_id"]].set()
    t = asyncio.create_task(_expire_later())
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)
    return _job(j)


class JobIn(BaseModel):
    printer_id: str = Field(max_length=40)
    kind: str = Field(max_length=20)            # invoice · quote · delivery · file · customer-file
    ref: str = Field(min_length=1, max_length=40)
    copies: int = Field(1, ge=1, le=50)
    sides: str = "default"


@router.post("/jobs")
async def print_document(body: JobIn, request: Request):
    staff = await C.current_staff(request)
    data, ctype, name = await _source(body.kind, body.ref, request)
    return await _send(staff, body.printer_id, body.copies, body.sides, data, ctype, name)


@router.post("/upload")
async def print_upload(request: Request, file: UploadFile = File(...), printer_id: str = Form(..., max_length=40),
                       copies: int = Form(1, ge=1, le=50), sides: str = Form("default")):
    """A PDF or picture from the colleague's own computer."""
    staff = await C.current_staff(request)
    data = await file.read(F.MAX_FILE + 1)
    return await _send(staff, printer_id, copies, sides, data, (file.content_type or "").split(";")[0].strip().lower(), file.filename or "document")


@router.post("/printers/{pid}/test")
async def test_page(pid: str, request: Request):
    staff = await C.require_admin(request)
    return await _send(staff, pid, 1, "one", await asyncio.to_thread(_test_pdf), "application/pdf", "Noxdock test page.pdf")


def _test_pdf() -> bytes:
    """A frame 1 cm from the edge of an A4: shows at once whether size and margins are right."""
    from PIL import Image, ImageDraw, ImageFont
    img = Image.new("RGB", (1654, 2339), "white")
    d = ImageDraw.Draw(img)
    cm = 200 / 2.54
    d.rectangle([cm, cm, 1654 - cm, 2339 - cm], outline="#7380b6", width=6)
    d.text((827, 1050), "Noxdock", fill="#18181b", font=ImageFont.load_default(120), anchor="mm")
    d.text((827, 1190), "This printer works.", fill="#52525b", font=ImageFont.load_default(54), anchor="mm")
    d.text((827, 1270), "The frame is 1 cm from the edge of an A4.", fill="#52525b", font=ImageFont.load_default(36), anchor="mm")
    out = io.BytesIO()
    img.save(out, "PDF", resolution=200)
    return out.getvalue()


@router.get("/jobs")
async def list_jobs(request: Request):
    """The latest prints: your own, and for admins everyone's."""
    staff = await C.current_staff(request)
    await _expire()
    q = {} if C.is_admin(staff) else {"staff_id": staff["id"]}
    return {"jobs": [_job(j) for j in await C.db().print_jobs.find(q, {"_id": 0}).sort("created_at", -1).to_list(50)]}


@router.delete("/jobs/{jid}")
async def cancel(jid: str, request: Request):
    staff = await C.current_staff(request)
    j = await C.db().print_jobs.find_one({"id": jid}, {"_id": 0})
    if not j or (j["staff_id"] != staff["id"] and not C.is_admin(staff)):
        raise HTTPException(404, "Not found")
    r = await C.db().print_jobs.update_one({"id": jid, "status": "queued"}, {"$set": {"status": "printing", "claimed_at": C.iso()}})   # the station can't take it anymore
    if not r.modified_count:
        raise HTTPException(409, "Too late: it already went to the printer")
    await _finish(j, False, f"Cancelled by {staff['name']}")
    return {"ok": True}


# ── the program on the PC (no staff session, only its own token) ──────────
def _ascii(data: dict) -> Response:
    """Windows PowerShell 5 reads JSON without a charset as Latin-1; escaped to ASCII, printer names keep their accents."""
    return Response(json.dumps(data, ensure_ascii=True), media_type="application/json")


async def _agent(request: Request) -> dict:
    scheme, _, tok = request.headers.get("authorization", "").partition(" ")
    st = await C.db().print_stations.find_one({"token_hash": C.sha256(tok.strip().encode())}, {"_id": 0}) if scheme == "Print" and tok else None
    if not st:
        raise HTTPException(410, "This computer is no longer linked to Noxdock")     # 410: the program removes itself
    return st


class FoundPrinter(BaseModel):
    name: str = Field(max_length=300)
    driver: str = Field("", max_length=300)
    port: str = Field("", max_length=500)


class PollIn(BaseModel):
    host: str = Field("", max_length=100)
    version: int = 0
    printers: List[FoundPrinter] = Field(default_factory=list, max_length=200)
    wait: bool = True


@router.post("/agent/poll")
async def poll(body: PollIn, request: Request):
    """The program asks for work and says which printers the PC has. Stays open for WAIT seconds, so a print starts at once."""
    st = await _agent(request)
    await C.db().print_stations.update_one({"id": st["id"]}, {"$set": {"last_seen": C.iso(), "host": body.host, "version": body.version,
                                                                       "found": [p.model_dump() for p in body.printers]}})
    await _expire()
    if not body.wait:                        # the setup only says hello: the running program takes the jobs
        return _ascii({"station": st["name"], "job": None})
    ev = _wake.setdefault(st["id"], asyncio.Event())
    for last in (False, True):
        ev.clear()
        if await request.is_disconnected():
            break
        j = await C.db().print_jobs.find_one_and_update({"station_id": st["id"], "status": "queued"}, {"$set": {"status": "printing", "claimed_at": C.iso()}},
                                                        sort=[("created_at", 1)])
        if j:
            ev.set()                         # maybe more: the next question looks right away
            return _ascii({"station": st["name"], "job": {k: j[k] for k in ("id", "title", "copies", "sides", "pages")} | {"printer": j["system_name"]}})
        if last or not WAIT:
            break
        try:
            await asyncio.wait_for(ev.wait(), WAIT)
        except asyncio.TimeoutError:
            pass
    return _ascii({"station": st["name"], "job": None})


async def _own(jid: str, request: Request) -> dict:
    st = await _agent(request)
    j = await C.db().print_jobs.find_one({"id": jid, "station_id": st["id"], "status": "printing"}, {"_id": 0})
    if not j:
        raise HTTPException(404, "Not found")
    return j


@router.get("/agent/jobs/{jid}/pages/{n}")
async def page(jid: str, n: int, request: Request):
    j = await _own(jid, request)
    if not 0 <= n < j["pages"]:
        raise HTTPException(404, "Not found")
    pdf = await F.read_bytes(j["file_id"])
    async with _pdf:
        png = await asyncio.to_thread(_render, pdf, n)
    await C.db().print_jobs.update_one({"id": jid}, {"$set": {"claimed_at": C.iso()}})      # still busy
    await C.db().print_stations.update_one({"id": j["station_id"]}, {"$set": {"last_seen": C.iso()}})
    return Response(png, media_type="image/png")


class DoneIn(BaseModel):
    ok: bool
    error: str = Field("", max_length=2000)


@router.post("/agent/jobs/{jid}/done")
async def done(jid: str, body: DoneIn, request: Request):
    await _finish(await _own(jid, request), body.ok, "" if body.ok else body.error or "Windows couldn't print it")
    return {"ok": True}


async def indexes():
    d = C.db()
    await d.print_jobs.create_index("id", unique=True)
    await d.print_jobs.create_index([("station_id", 1), ("status", 1), ("created_at", 1)])
    await d.print_jobs.create_index([("created_at", -1)])
    await d.print_stations.create_index("token_hash", unique=True)
