"""What the API keys of the AIs use: tokens and an estimate of the cost, per AI, day and model.

Every answer is counted where it comes in (ai.py), so work of agents, planned tasks and flows all count. The cost is our own sum with
the list prices below; the bill of the maker is what counts. Microsoft 365 Copilot has a licence per person and no key.

What is left of the credit: neither Anthropic nor OpenAI lets a program ask for it. So the Manager says how it is paid (bought credit,
or a subscription that comes with credit for the API) and what their page says is left, and we take off what Noxdock uses from then on.
Credit of a subscription goes first, ends with its period and then starts again. Use of the same key elsewhere isn't in it.
"""
import logging
from calendar import monthrange
from datetime import datetime, timedelta
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import core as C

router = APIRouter(prefix="/api/ai/usage", tags=["ai"])
logger = logging.getLogger("usage")
WARN_AT = 25.0       # dollars a month, all keys together, until the Manager chooses another amount
# Dollars per million tokens: input, input from the cache, output. With a second row for questions longer than `over` tokens.
# platform.claude.com/docs/en/about-claude/pricing and developers.openai.com/api/docs/pricing, 2 January 2027
CHECKED = "2027-01-02"
PRICES = {
    "claude-sonnet-5-6": [(2, .10, 10)], "claude-sonnet-5-5": [(2, .10, 10)],
    "claude-opus-5-6": [(4, .20, 20)], "claude-opus-5-5": [(4, .20, 20)], "claude-fable-5-2": [(8, .20, 40)],
    "claude-haiku-5-5": [(.10, .01, .50), (.50, .05, 2.50), 100_000],
    "gpt-6.3-astra": [(8, .40, 40), (16, .80, 60), 272_000], "gpt-6.2-sol": [(2, .10, 10), (4, .20, 15), 272_000],
    "gpt-6.1-terra": [(1, .05, 5), (2, .10, 7.5), 272_000], "gpt-6-luna": [(.10, .01, .50), (.20, .02, .75), 272_000],
}
# What comes with a subscription, in dollars a month for the API. Seats: per standard and premium seat together, up to `most`.
# It has to be claimed once, by linking the subscription to the organization of the key. Checked 2 January 2027:
# platform.claude.com/docs/en/about-claude/api-credits-for-subscribers and help.openai.com/en/articles/20001626
PLANS = {
    "claude": {"where": "claude.ai, Settings, Billing, API credits", "url": "https://claude.ai/settings/billing", "list": [
        {"id": "prepaid", "name": "No subscription, only bought credit", "usd": 0}, {"id": "pro", "name": "Claude Pro", "usd": 0}, {"id": "max", "name": "Claude Max", "usd": 100},
        {"id": "ultra", "name": "Claude Ultra", "usd": 200}, {"id": "team", "name": "Claude Team", "seats": [20, 100], "most": 500}, {"id": "enterprise", "name": "Claude Enterprise", "usd": 0}]},
    "openai": {"where": "ChatGPT, Settings, Billing, API credits", "url": "https://chatgpt.com/#settings/Billing", "list": [
        {"id": "prepaid", "name": "No subscription, only bought credit", "usd": 0}, {"id": "plus", "name": "ChatGPT Go or Plus", "usd": 0}, {"id": "pro100", "name": "ChatGPT Pro 100", "usd": 100},
        {"id": "pro200", "name": "ChatGPT Pro 200", "usd": 200}, {"id": "pro500", "name": "ChatGPT Pro 500", "usd": 500},
        {"id": "business", "name": "ChatGPT Business", "seats": [20, 100], "most": 500, "yearly": True}, {"id": "enterprise", "name": "ChatGPT Enterprise or Edu", "usd": 0}]},
}
PAGES = {"claude": "https://platform.claude.com/usage", "openai": "https://platform.openai.com/usage"}
BILLING = {"claude": "https://platform.claude.com/settings/billing", "openai": "https://platform.openai.com/settings/organization/billing/overview"}


def tokens(ai: str, u: dict) -> tuple:
    """(input, of which from the cache, output). Claude counts what came from the cache apart, OpenAI counts it with the input."""
    n = lambda v: int(v or 0)  # noqa: E731
    if ai == "openai":
        return n(u.get("input_tokens")), n((u.get("input_tokens_details") or {}).get("cached_tokens")), n(u.get("output_tokens"))
    cached = n(u.get("cache_read_input_tokens"))
    return n(u.get("input_tokens")) + n(u.get("cache_creation_input_tokens")) + cached, cached, n(u.get("output_tokens"))


def cost(model: str, inp: int, cached: int, out: int):
    """In dollars. None: a model we have no price for."""
    p = PRICES.get(model)
    if not p:
        return None
    a, b, c = p[1] if len(p) == 3 and inp > p[2] else p[0]
    return ((inp - cached) * a + cached * b + out * c) / 1e6


def today() -> str:
    return datetime.now(ZoneInfo("Europe/Brussels")).strftime("%Y-%m-%d")


async def count(ai: str, model: str, u: dict):
    """What this answer cost, in dollars (None: not known). Never in the way of the work itself."""
    try:
        inp, cached, out = tokens(ai, u or {})
        usd = cost(model, inp, cached, out)
        await C.db().ai_usage.update_one({"day": today(), "ai": ai, "model": model}, {"$inc": {
            "calls": 1, "input": inp, "output": out, "usd": usd or 0.0, "unpriced": 1 if usd is None else 0}}, upsert=True)
        return usd
    except Exception:  # noqa: BLE001
        logger.exception("counting what an AI used")


def level(usd: float, limit: float) -> str:
    return "over" if usd >= limit else "near" if usd >= limit * .8 else ""


async def settings() -> dict:
    s = await C.db().settings.find_one({"_id": "agent"}, {"_id": 0, "warn_at": 1, "credit": 1}) or {}
    return {"warn_at": float(s.get("warn_at") or WARN_AT), "credit": s.get("credit") or {}}


async def spent(ai: str, before: str = "9") -> float:
    """Ever with this AI, up to a day (YYYY-MM-DD, not that day itself)."""
    return sum(r["usd"] for r in await C.db().ai_usage.find({"ai": ai, "day": {"$lt": before}}, {"_id": 0, "usd": 1}).to_list(50000))


def plan_of(ai: str, pid: str) -> Optional[dict]:
    return next((p for p in PLANS.get(ai, {"list": []})["list"] if p["id"] == pid), None)


def included(p: dict, standard: int = 0, premium: int = 0, yearly: bool = False) -> float:
    """The credit that comes with a period of this subscription."""
    usd = min(p["most"], standard * p["seats"][0] + premium * p["seats"][1]) if p.get("seats") else p["usd"]
    return float(usd * (12 if yearly and p.get("yearly") else 1))


def later(day: str, months: int) -> str:
    """The same day of the month, or the last one when that month is shorter."""
    y, m, d = map(int, day.split("-"))
    y, m = y + (m - 1 + months) // 12, (m - 1 + months) % 12 + 1
    return f"{y:04d}-{m:02d}-{min(d, monthrange(y, m)[1]):02d}"


async def left(ai: str, x: dict) -> dict:
    """Follows the credit from the moment it was filled in, one period after the other, until today."""
    p = plan_of(ai, x.get("plan") or "prepaid") or PLANS[ai]["list"][0]
    bought, per, now = float(x.get("usd") or 0), float(x.get("per") or 0), today()
    had, mark, renews, n = float(x.get("included") or 0) if per else 0.0, x["spent"], x.get("renews") if per else None, 0
    while renews and later(x["renews"], n * x["months"]) <= now and n < 600:
        renews = later(x["renews"], n * x["months"])
        upto = await spent(ai, renews)                 # days are counted whole: the day it renews belongs to the new period
        bought -= max(0.0, max(0.0, upto - mark) - had)
        had, mark, n = per, max(upto, mark), n + 1
    used = max(0.0, await spent(ai) - mark)
    inc, bought = max(0.0, had - used), max(0.0, bought - max(0.0, used - had))
    total, whole = inc + bought, per + float(x.get("usd") or 0)
    return {"plan": p["id"], "plan_name": None if p["id"] == "prepaid" else p["name"], "per": per, "included": inc, "bought": bought, "left": total, "whole": whole, "at": x["at"],
            "renews": later(x["renews"], n * x["months"]) if renews else None, "months": x.get("months") or 1, "standard": x.get("standard") or 0, "premium": x.get("premium") or 0,
            "level": "over" if total <= 0 else "near" if total <= whole * .15 else ""}


async def credit(s: dict) -> dict:
    """For the AIs of which the Manager filled in how they are paid."""
    return {ai: await left(ai, x) for ai, x in s["credit"].items() if ai in PLANS}


async def short() -> dict:
    """For the bar in the office."""
    day, s = today(), await settings()
    rows = await C.db().ai_usage.find({"day": {"$gte": day[:7]}}, {"_id": 0, "day": 1, "usd": 1}).to_list(2000)
    month = sum(r["usd"] for r in rows)
    return {"today": sum(r["usd"] for r in rows if r["day"] == day), "month": month, "warn_at": s["warn_at"], "level": level(month, s["warn_at"]), "credit": await credit(s)}


@router.get("")
async def usage(request: Request):
    from agent import agent_settings
    from ai import AIS, KEYED, key_of
    staff = await C.require_page(request, "agent")
    day, s = today(), await agent_settings()
    from_day = min(day[:7] + "-01", (datetime.fromisoformat(day) - timedelta(days=13)).strftime("%Y-%m-%d"))
    rows = await C.db().ai_usage.find({"day": {"$gte": from_day}}, {"_id": 0}).to_list(5000)
    first = await C.db().ai_usage.find({}, {"_id": 0, "day": 1}).sort("day", 1).to_list(1)

    def total(rs):
        return {k: sum(r.get(k) or 0 for r in rs) for k in ("calls", "input", "output", "usd", "unpriced")}
    out = []
    for k in KEYED:
        mine = [r for r in rows if r["ai"] == k]
        month = [r for r in mine if r["day"] >= day[:7]]
        out.append({"id": k, "name": AIS[k]["name"], "maker": AIS[k]["maker"], "connected": bool(key_of(s, k)), "page": PAGES[k], "billing": BILLING[k],
                    "today": total([r for r in mine if r["day"] == day]), "month": total(month),
                    "models": sorted(({"name": dict(AIS[k]["models"]).get(m, m), **total([r for r in month if r["model"] == m])} for m in {r["model"] for r in month}), key=lambda x: -x["usd"])})
    days = [(datetime.fromisoformat(day) - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(13, -1, -1)]
    return {**await short(), "ais": out, "since": first[0]["day"] if first else None, "prices_of": CHECKED, "plans": PLANS, "manager": C.is_manager(staff),
            "days": [{"day": d, **{k: sum(r["usd"] for r in rows if r["day"] == d and r["ai"] == k) for k in KEYED}} for d in days]}


class LimitIn(BaseModel):
    usd: float = Field(ge=1, le=100000)


@router.put("/limit")
async def set_limit(body: LimitIn, request: Request):
    boss = await C.require_manager(request)
    await C.db().settings.update_one({"_id": "agent"}, {"$set": {"warn_at": body.usd}}, upsert=True)
    await C.audit(boss, "ai.warn_at", "", usd=body.usd)
    return await short()


class CreditIn(BaseModel):
    plan: str = Field("prepaid", max_length=20)
    usd: float = Field(0, ge=0, le=1000000)               # bought credit that is left now
    included: Optional[float] = Field(None, ge=0, le=1000000)      # of the credit of the subscription, left now. None: all of it
    standard: int = Field(0, ge=0, le=5000)
    premium: int = Field(0, ge=0, le=5000)
    yearly: bool = False
    renews: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")


@router.put("/credit/{ai}")
async def set_credit(ai: str, body: CreditIn, request: Request):
    boss = await C.require_manager(request)
    if ai not in PLANS:
        raise HTTPException(404, "Unknown AI")
    p = plan_of(ai, body.plan)
    if not p:
        raise HTTPException(400, "Unknown subscription")
    per = included(p, body.standard, body.premium, body.yearly)
    x = {"plan": p["id"], "usd": body.usd, "per": per, "spent": await spent(ai), "at": C.iso()}
    if p.get("seats") and not per:
        raise HTTPException(400, "Fill in how many seats you have")
    if per:
        try:
            ok = today() < datetime.fromisoformat(body.renews or "").strftime("%Y-%m-%d") <= later(today(), 12 if body.yearly else 1)
        except ValueError:
            ok = False
        if not ok:
            raise HTTPException(400, f"Fill in when the subscription is paid next: a day within {'a year' if body.yearly else 'a month'} from now")
        x.update(included=per if body.included is None else min(per, body.included), renews=body.renews, months=12 if body.yearly and p.get("yearly") else 1, standard=body.standard, premium=body.premium)
    await C.db().settings.update_one({"_id": "agent"}, {"$set": {f"credit.{ai}": x}}, upsert=True)
    await C.audit(boss, "ai.credit", ai, plan=p["name"], usd=body.usd)
    return await short()


@router.delete("/credit/{ai}")
async def forget_credit(ai: str, request: Request):
    boss = await C.require_manager(request)
    if ai not in PLANS:
        raise HTTPException(404, "Unknown AI")
    await C.db().settings.update_one({"_id": "agent"}, {"$unset": {f"credit.{ai}": ""}})
    await C.audit(boss, "ai.credit", ai, plan="not kept track of")
    return await short()
