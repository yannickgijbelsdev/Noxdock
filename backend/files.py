"""Attachments (screenshots, screen recordings, files) stored in MongoDB in 255 KB chunks, so they
survive redeploys (VDC keeps only the Mongo volume) and get backed up with it."""
import re
from urllib.parse import quote
from fastapi import HTTPException, UploadFile
from fastapi.responses import Response

import core as C

CHUNK = 255 * 1024
MAX_FILE = 50 * 1024 * 1024
ALLOWED = {
    "image/png", "image/jpeg", "image/webp", "image/gif", "video/webm", "video/mp4", "audio/webm", "audio/ogg",
    "application/pdf", "text/plain", "text/csv", "application/zip", "application/json",
    # invoices and statements that come in by e-mail
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/msword", "application/vnd.ms-excel", "message/rfc822",
}


async def save_upload(up: UploadFile, owner: dict) -> dict:
    ctype = (up.content_type or "").split(";")[0].strip().lower()
    if ctype not in ALLOWED:
        raise HTTPException(415, f"Files of type {ctype or 'unknown'} are not accepted")
    fid = C.new_id(16)
    size, n = 0, 0
    while True:
        part = await up.read(CHUNK)
        if not part:
            break
        size += len(part)
        if size > MAX_FILE:
            await C.db().file_chunks.delete_many({"file_id": fid})
            raise HTTPException(413, "That file is larger than 50 MB")
        await C.db().file_chunks.insert_one({"file_id": fid, "n": n, "data": part})
        n += 1
    if size == 0:
        raise HTTPException(400, "Empty file")
    name = clean_name(up.filename or "file")
    meta = {"id": fid, "name": name, "type": ctype, "size": size, "chunks": n, "at": C.iso(),
            "by_kind": owner.get("kind", "staff"), "by_id": owner.get("id", "")}
    await C.db().files.insert_one(dict(meta))
    return {k: meta[k] for k in ("id", "name", "type", "size")}


async def save_bytes(data: bytes, name: str, ctype: str, owner: dict) -> dict:
    """Same as an upload, for bytes that came from elsewhere (e-mail attachments)."""
    if ctype not in ALLOWED or not data or len(data) > MAX_FILE:
        raise HTTPException(415, "Not accepted")
    fid = C.new_id(16)
    n = 0
    for i in range(0, len(data), CHUNK):
        await C.db().file_chunks.insert_one({"file_id": fid, "n": n, "data": data[i:i + CHUNK]})
        n += 1
    name = clean_name(name)
    meta = {"id": fid, "name": name, "type": ctype, "size": len(data), "chunks": n, "at": C.iso(),
            "by_kind": owner.get("kind", "customer"), "by_id": owner.get("id", "")}
    await C.db().files.insert_one(dict(meta))
    return {k: meta[k] for k in ("id", "name", "type", "size")}


async def read_bytes(fid: str) -> bytes:
    meta = await C.db().files.find_one({"id": fid}, {"_id": 0, "chunks": 1})
    if not meta:
        return b""
    parts = await C.db().file_chunks.find({"file_id": fid}, {"_id": 0, "data": 1}).sort("n", 1).to_list(meta["chunks"] + 1)
    return b"".join(p["data"] for p in parts)


def clean_name(name: str) -> str:
    """No path parts and no control characters (a CR/LF in a header name would break the download)."""
    name = re.sub(r"[\x00-\x1f\x7f]", "", (name or "file").replace("/", "_").replace("\\", "_")).strip()
    return name[-120:] or "file"


def disposition(name: str, inline: bool) -> str:
    """RFC 6266/5987: a plain ASCII name for old clients and the real UTF-8 name (€, emoji, accents) for the rest."""
    name = clean_name(name)
    ascii_name = re.sub(r'[^\x20-\x7e]', "_", name).replace('"', "").replace("\\", "_")
    return f'{"inline" if inline else "attachment"}; filename="{ascii_name}"; filename*=UTF-8\'\'{quote(name, safe="")}'


async def file_response(fid: str) -> Response:
    meta = await C.db().files.find_one({"id": fid}, {"_id": 0})
    if not meta:
        raise HTTPException(404, "File not found")
    parts = await C.db().file_chunks.find({"file_id": fid}, {"_id": 0, "n": 1, "data": 1}).sort("n", 1).to_list(meta["chunks"] + 1)
    data = b"".join(bytes(p["data"]) for p in parts)
    inline = meta["type"].startswith(("image/", "video/", "audio/")) or meta["type"] == "application/pdf"
    return Response(data, media_type=meta["type"], headers={
        "Content-Disposition": disposition(meta["name"], inline),
        "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'"})
