"""What the API keys of the AIs use: tokens and an estimate of the cost, per AI, day and model.

Every answer is counted where it comes in (ai.py), so work of agents, planned tasks and flows all count. The cost is our own sum with
the list prices below; the bill of the maker is what counts. Microsoft 365 Copilot has a licence per person and no key.

What is left of the credit: neither Anthropic nor OpenAI lets a program ask for it. So the Manager fills in what their page says, and
we take off what Noxdock uses from then on. Use of the same key elsewhere isn't in it.
"""
import logging
from datetime import datetime, timedelta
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
    """Never in the way of the work itself."""
    try:
        inp, cached, out = tokens(ai, u or {})
        usd = cost(model, inp, cached, out)
        await C.db().ai_usage.update_one({"day": today(), "ai": ai, "model": model}, {"$inc": {
            "calls": 1, "input": inp, "output": out, "usd": usd or 0.0, "unpriced": 1 if usd is None else 0}}, upsert=True)
    except Exception:  # noqa: BLE001
        logger.exception("counting what an AI used")


def level(usd: float, limit: float) -> str:
    return "over" if usd >= limit else "near" if usd >= limit * .8 else ""


async def settings() -> dict:
    s = await C.db().settings.find_one({"_id": "agent"}, {"_id": 0, "warn_at": 1, "credit": 1}) or {}
    return {"warn_at": float(s.get("warn_at") or WARN_AT), "credit": s.get("credit") or {}}


async def spent(ai: str) -> float:
    """Ever, with this AI."""
    return sum(r["usd"] for r in await C.db().ai_usage.find({"ai": ai}, {"_id": 0, "usd": 1}).to_list(50000))


async def credit(s: dict) -> dict:
    """{ai: {filled, at, left, level}} for the AIs whose credit was filled in."""
    out = {}
    for ai, x in s["credit"].items():
        used = await spent(ai) - x["spent"]
        out[ai] = {"filled": x["usd"], "at": x["at"], "left": max(0.0, x["usd"] - used), "level": "over" if used >= x["usd"] else "near" if used >= x["usd"] * .85 else ""}
    return out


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
    return {**await short(), "ais": out, "since": first[0]["day"] if first else None, "prices_of": CHECKED, "manager": C.is_manager(staff),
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
    usd: float = Field(ge=0, le=1000000)          # 0: don't keep track


@router.put("/credit/{ai}")
async def set_credit(ai: str, body: CreditIn, request: Request):
    boss = await C.require_manager(request)
    if ai not in BILLING:
        raise HTTPException(404, "Unknown AI")
    key = f"credit.{ai}"
    await C.db().settings.update_one({"_id": "agent"}, {"$set": {key: {"usd": body.usd, "spent": await spent(ai), "at": C.iso()}}} if body.usd else {"$unset": {key: ""}}, upsert=True)
    await C.audit(boss, "ai.credit", ai, usd=body.usd)
    return await short()
