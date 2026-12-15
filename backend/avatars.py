"""Profile photos: kept in Noxdock and the same on Clara, Clara Campaigns and VDC.

A colleague uploads a photo here (or an admin does it for them). Noxdock stores it (512 px, in MongoDB like
every other file) and tells the linked platforms its fingerprint in the status sync; a platform whose copy is
different fetches it with a signed POST /api/integrations/avatar and puts it in its own photo storage.
"""
import base64
import hashlib
from io import BytesIO

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

import core as C
import files as F

router = APIRouter(prefix="/api", tags=["avatars"])
MAX_UPLOAD = 8 * 1024 * 1024
IMAGE_TYPES = ("image/png", "image/jpeg", "image/webp", "image/gif", "image/heic", "image/heif")


def shrink(data: bytes, box: int = 512, quality: int = 85) -> tuple:
    """Square-ish photo for a profile: at most box × box, PNG when transparent, else JPEG."""
    from PIL import Image, ImageOps
    try:
        import pillow_heif  # type: ignore
        pillow_heif.register_heif_opener()
    except Exception:  # noqa: BLE001
        pass
    try:
        img = Image.open(BytesIO(data))
        img.load()
    except Exception:  # noqa: BLE001
        raise HTTPException(400, "That isn't a picture we can read (PNG, JPG, WebP, GIF or HEIC)")
    img = ImageOps.exif_transpose(img)
    w, h = img.size
    side = min(w, h)
    img = img.crop(((w - side) // 2, (h - side) // 2, (w - side) // 2 + side, (h - side) // 2 + side))
    img.thumbnail((box, box), Image.LANCZOS)
    out = BytesIO()
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        img.convert("RGBA").save(out, format="PNG", optimize=True)
        return out.getvalue(), "image/png"
    img.convert("RGB").save(out, format="JPEG", quality=quality, optimize=True, progressive=True)
    return out.getvalue(), "image/jpeg"


async def _set(staff_id: str, up: UploadFile, by: dict) -> dict:
    data = await up.read(MAX_UPLOAD + 1)
    if not data or len(data) > MAX_UPLOAD:
        raise HTTPException(400, "Pick a photo up to 8 MB")
    if (up.content_type or "").split(";")[0].lower() not in IMAGE_TYPES:
        raise HTTPException(415, "Pick a PNG, JPG, WebP, GIF or HEIC photo")
    small, ctype = shrink(data)
    f = await F.save_bytes(small, f"avatar-{staff_id}.{'png' if ctype == 'image/png' else 'jpg'}", ctype, {"kind": "staff", "id": staff_id})
    digest = hashlib.sha256(small).hexdigest()[:16]
    await C.db().staff.update_one({"id": staff_id}, {"$set": {"avatar_file": f["id"], "avatar_hash": digest, "avatar_at": C.iso()}})
    await C.audit(by, "avatar.changed", staff_id)
    import sync
    sync.push_later([staff_id])
    from realtime import hub
    await hub.presence_changed(staff_id)
    return {"avatar": f"/api/avatar/{staff_id}?v={digest}"}


@router.post("/me/avatar")
async def my_avatar(request: Request, file: UploadFile = File(...)):
    staff = await C.current_staff(request)
    return await _set(staff["id"], file, staff)


@router.post("/staff/{staff_id}/avatar")
async def staff_avatar(staff_id: str, request: Request, file: UploadFile = File(...)):
    admin = await C.require_admin(request)
    target = await C.db().staff.find_one({"id": staff_id}, {"_id": 0, "email": 1})
    if not target:
        raise HTTPException(404, "Not found")
    if C.is_manager(target) and not C.is_manager(admin):
        raise HTTPException(403, "Only the Manager changes the Manager account")
    return await _set(staff_id, file, admin)


@router.delete("/me/avatar")
async def remove_my_avatar(request: Request):
    """Back to initials everywhere. The old picture stays stored (nothing is deleted)."""
    staff = await C.current_staff(request)
    await C.db().staff.update_one({"id": staff["id"]}, {"$set": {"avatar_file": None, "avatar_hash": None, "avatar_at": C.iso()}})
    import sync
    sync.push_later([staff["id"]])
    from realtime import hub
    await hub.presence_changed(staff["id"])
    return {"avatar": None}


@router.get("/avatar/{staff_id}")
async def avatar(staff_id: str, request: Request):
    await C.current_staff(request)
    s = await C.db().staff.find_one({"id": staff_id}, {"_id": 0, "avatar_file": 1})
    if not s or not s.get("avatar_file"):
        raise HTTPException(404, "No photo")
    r = await F.file_response(s["avatar_file"])
    r.headers["Cache-Control"] = "private, max-age=86400"
    r.headers["Content-Disposition"] = "inline"
    return r


class AvatarIn(BaseModel):
    email: str = Field(max_length=254)
    size: int = Field(512, ge=64, le=512)


@router.post("/integrations/avatar")
async def avatar_for_platform(body: AvatarIn, request: Request):
    """A platform fetches the photo of one of its linked accounts (size: VDC keeps small photos)."""
    from integrations import platform_from_request
    import sync
    p = await platform_from_request(request)
    s = await sync.staff_for(p["id"], body.email)
    if not s or not s.get("avatar_file"):
        return {"avatar": None}
    data = await F.read_bytes(s["avatar_file"])
    ctype = (await C.db().files.find_one({"id": s["avatar_file"]}, {"_id": 0, "type": 1}) or {}).get("type", "image/jpeg")
    if body.size < 512:
        data, ctype = shrink(data, body.size, 80)
    return {"avatar": {"type": ctype, "data": base64.b64encode(data).decode(), "hash": s.get("avatar_hash")}}


def url_for(s: dict):
    return f"/api/avatar/{s['id']}?v={s['avatar_hash']}" if s.get("avatar_file") and s.get("avatar_hash") else None
