"""Categories and tasks.

Categories (e.g. "MFA resets", "Passwords") have a colour, keywords and optionally a fixed person.
A new ticket whose subject or text contains one of the keywords gets that category, and goes straight to that
person — even when someone else would have been next in line. On a ticket the category can be changed by hand;
the person then takes over when nobody had it yet. Tasks use the same categories.

Tasks: assign work to a colleague (or yourself) — title, notes, due date, category, optionally linked to a
ticket. To do → doing → done (or cancelled). Nothing is ever deleted; the assignee is told right away.
"""
import re
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api", tags=["work"])
COLORS = ("#7380b6", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6", "#64748b")
TASK_STATUSES = ("todo", "doing", "done", "cancelled")


# ── categories ────────────────────────────────────────────────────────────
class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    color: str = "#7380b6"
    assignee_id: Optional[str] = Field(None, max_length=40)
    keywords: List[str] = Field(default_factory=list, max_length=40)
    active: bool = True


def _public_cat(c: dict) -> dict:
    return {k: c.get(k) for k in ("id", "name", "color", "assignee_id", "assignee_name", "keywords", "active", "created_at")}


async def _clean_cat(body: CategoryIn) -> dict:
    kws = []
    for k in body.keywords:
        k = re.sub(r"\s+", " ", str(k)).strip().lower()[:40]
        if len(k) >= 2 and k not in kws:
            kws.append(k)
    out = {"name": body.name.strip(), "color": body.color if body.color in COLORS else COLORS[0], "keywords": kws,
           "active": body.active, "assignee_id": None, "assignee_name": None}
    if body.assignee_id:
        s = await C.db().staff.find_one({"id": body.assignee_id, "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1})
        if not s:
            raise HTTPException(400, "That colleague doesn't exist")
        out.update(assignee_id=s["id"], assignee_name=s["name"])
    return out


@router.get("/categories")
async def list_categories(request: Request):
    await C.current_staff(request)
    rows = await C.db().categories.find({}, {"_id": 0}).sort("name", 1).to_list(200)
    return {"categories": [_public_cat(c) for c in rows], "colors": COLORS}


@router.post("/categories")
async def add_category(body: CategoryIn, request: Request):
    admin = await C.require_admin(request)
    doc = {"id": C.new_id(), **await _clean_cat(body), "created_at": C.iso()}
    if await C.db().categories.find_one({"name": {"$regex": f"^{re.escape(doc['name'])}$", "$options": "i"}}):
        raise HTTPException(400, "There is already a category with that name")
    await C.db().categories.insert_one(dict(doc))
    await C.audit(admin, "category.added", doc["name"], assignee=doc["assignee_name"], keywords=doc["keywords"])
    return _public_cat(doc)


@router.put("/categories/{cid}")
async def update_category(cid: str, body: CategoryIn, request: Request):
    admin = await C.require_admin(request)
    if not await C.db().categories.find_one({"id": cid}):
        raise HTTPException(404, "Not found")
    doc = await _clean_cat(body)
    await C.db().categories.update_one({"id": cid}, {"$set": doc})
    await C.audit(admin, "category.updated", doc["name"], assignee=doc["assignee_name"], keywords=doc["keywords"], active=doc["active"])
    return _public_cat({"id": cid, **doc})


async def match_category(*texts: str) -> Optional[dict]:
    """The first active category with a keyword in the subject or text (whole words, any case)."""
    hay = " ".join(t or "" for t in texts).lower()
    for c in await C.db().categories.find({"active": {"$ne": False}}, {"_id": 0}).sort("name", 1).to_list(200):
        for k in c.get("keywords") or []:
            if re.search(rf"(?<!\w){re.escape(k)}(?!\w)", hay):
                return c
    return None


async def category(cid: Optional[str]) -> Optional[dict]:
    return await C.db().categories.find_one({"id": cid}, {"_id": 0}) if cid else None


async def owner_of(cat: Optional[dict], page: str = "tickets") -> Optional[dict]:
    """The colleague a category goes to — only if they can open that page."""
    if not cat or not cat.get("assignee_id"):
        return None
    s = await C.db().staff.find_one({"id": cat["assignee_id"], "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "role": 1, "email": 1, "pages": 1})
    return {"id": s["id"], "name": s["name"]} if s and C.can(s, page) else None


class TicketCategoryIn(BaseModel):
    category_id: Optional[str] = Field(None, max_length=40)


@router.put("/tickets/{tid}/category")
async def set_ticket_category(tid: str, body: TicketCategoryIn, request: Request):
    staff = await C.require_page(request, "tickets")
    t = await C.db().tickets.find_one({"id": tid}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Ticket not found")
    cat = await category(body.category_id)
    if body.category_id and not cat:
        raise HTTPException(400, "Unknown category")
    upd = {"category_id": cat["id"] if cat else None, "category_name": cat["name"] if cat else None,
           "category_color": cat["color"] if cat else None, "updated_at": C.iso()}
    events = [{"at": C.iso(), "by": staff.get("name", ""), "text": f"Category → {cat['name'] if cat else 'none'}"}]
    owner = await owner_of(cat)
    if owner and not t.get("assigned_to"):
        upd.update(assigned_to=owner["id"], assigned_name=owner["name"])
        events.append({"at": C.iso(), "by": "Noxdock", "text": f"Assigned to {owner['name']} ({cat['name']})"})
    await C.db().tickets.update_one({"id": tid}, {"$set": upd, "$push": {"events": {"$each": events}}})
    t = await C.db().tickets.find_one({"id": tid}, {"_id": 0})
    from realtime import hub
    await hub.ticket_changed(t, "ticket.updated")
    return {"ok": True, "assigned_to": t.get("assigned_to")}


# ── tasks ─────────────────────────────────────────────────────────────────
class TaskIn(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    notes: str = Field("", max_length=5000)
    assignee_id: Optional[str] = Field(None, max_length=40)
    category_id: Optional[str] = Field(None, max_length=40)
    due_at: Optional[str] = Field(None, max_length=40)
    ticket_id: Optional[str] = Field(None, max_length=40)


class TaskPatch(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=200)
    notes: Optional[str] = Field(None, max_length=5000)
    assignee_id: Optional[str] = Field(None, max_length=40)
    category_id: Optional[str] = Field(None, max_length=40)
    due_at: Optional[str] = Field(None, max_length=40)
    status: Optional[str] = None


async def _assignee(sid: Optional[str]) -> Optional[dict]:
    if not sid:
        return None
    s = await C.db().staff.find_one({"id": sid, "disabled": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "role": 1, "email": 1, "pages": 1})
    if not s:
        raise HTTPException(400, "That colleague doesn't exist")
    if not C.can(s, "tasks"):
        raise HTTPException(400, f"{s['name']} can't open Tasks")
    return {"id": s["id"], "name": s["name"]}


async def _tell(task: dict, by: dict):
    if task.get("assignee_id") and task["assignee_id"] != by.get("id"):
        from realtime import hub
        await hub.to_staff(task["assignee_id"], {"t": "task.assigned", "task": task, "by": by.get("name", "")})


@router.get("/tasks")
async def list_tasks(request: Request, view: str = "mine", category: str = "", ticket: str = ""):
    staff = await C.require_page(request, "tasks")
    q: dict = {}
    if ticket:
        q["ticket_id"] = ticket
    elif view == "mine":
        q.update(assignee_id=staff["id"], status={"$in": ["todo", "doing"]})
    elif view == "given":
        q.update(created_by_id=staff["id"], assignee_id={"$ne": staff["id"]}, status={"$in": ["todo", "doing"]})
    elif view == "open":
        q["status"] = {"$in": ["todo", "doing"]}
    elif view == "done":
        q["status"] = {"$in": ["done", "cancelled"]}
    if category:
        q["category_id"] = category
    mine = {"$or": [{"agent.hidden": {"$ne": True}}, {"created_by_id": staff["id"]}]}      # private work for an agent
    q.update(mine)
    rows = await C.db().tasks.find(q, {"_id": 0}).sort([("due_at", 1), ("created_at", -1)]).to_list(500)
    counts = {"mine": await C.db().tasks.count_documents({"assignee_id": staff["id"], "status": {"$in": ["todo", "doing"]}}),
              "open": await C.db().tasks.count_documents({"status": {"$in": ["todo", "doing"]}, **mine})}
    return {"tasks": rows, "counts": counts}


@router.post("/tasks")
async def add_task(body: TaskIn, request: Request):
    staff = await C.require_page(request, "tasks")
    cat = await category(body.category_id)
    if body.category_id and not cat:
        raise HTTPException(400, "Unknown category")
    who = await _assignee(body.assignee_id) or await owner_of(cat, "tasks") or {"id": staff["id"], "name": staff["name"]}
    t = None
    if body.ticket_id:
        t = await C.db().tickets.find_one({"id": body.ticket_id}, {"_id": 0, "id": 1, "number": 1, "subject": 1})
        if not t:
            raise HTTPException(400, "Unknown ticket")
    task = {"id": C.new_id(), "title": body.title.strip(), "notes": body.notes.strip(), "status": "todo",
            "assignee_id": who["id"], "assignee_name": who["name"], "category_id": cat["id"] if cat else None,
            "category_name": cat["name"] if cat else None, "category_color": cat["color"] if cat else None,
            "due_at": body.due_at or None, "ticket_id": t["id"] if t else None, "ticket_number": t["number"] if t else None,
            "ticket_subject": t["subject"] if t else None, "created_by_id": staff["id"], "created_by": staff["name"],
            "created_at": C.iso(), "updated_at": C.iso()}
    await C.db().tasks.insert_one(dict(task))
    if t:
        await C.db().tickets.update_one({"id": t["id"]}, {"$push": {"events": {"at": C.iso(), "by": staff["name"], "text": f"Task for {who['name']}: {task['title']}"}}})
    await _tell(task, staff)
    return task


@router.patch("/tasks/{task_id}")
async def update_task(task_id: str, body: TaskPatch, request: Request):
    staff = await C.require_page(request, "tasks")
    task = await C.db().tasks.find_one({"id": task_id}, {"_id": 0})
    from ai import hidden
    if not task or hidden(task, staff["id"]):
        raise HTTPException(404, "Task not found")
    if body.title is not None or body.notes is not None:
        from ai import owner_only
        await owner_only(task, staff["id"])
    upd: dict = {"updated_at": C.iso()}
    for k in ("title", "notes", "due_at"):
        v = getattr(body, k)
        if v is not None:
            upd[k] = v.strip() or None if k == "due_at" else v.strip()
    if task.get("agent") and any(k in upd and upd[k] != task.get(k) for k in ("title", "notes")):
        upd["agent.as_id"] = staff["id"]      # other words: from now on the agent does it with the account of who wrote them
    if body.status is not None:
        if body.status not in TASK_STATUSES:
            raise HTTPException(400, "Unknown status")
        upd["status"] = body.status
        upd["done_at"] = C.iso() if body.status in ("done", "cancelled") else None
    if body.category_id is not None:
        cat = await category(body.category_id or None)
        upd.update(category_id=cat["id"] if cat else None, category_name=cat["name"] if cat else None, category_color=cat["color"] if cat else None)
    reassigned = False
    if body.assignee_id is not None and body.assignee_id != task.get("assignee_id"):
        who = await _assignee(body.assignee_id)
        upd.update(assignee_id=who["id"], assignee_name=who["name"])
        reassigned = True
    await C.db().tasks.update_one({"id": task_id}, {"$set": upd})
    task = await C.db().tasks.find_one({"id": task_id}, {"_id": 0})
    if reassigned:
        await _tell(task, staff)
    return task
