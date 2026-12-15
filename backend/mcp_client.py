"""A small MCP client (Streamable HTTP, JSON-RPC 2.0) — Noxdock talks to Koodh's MCP servers itself, so every tool call
passes through Noxdock: allowed or not, asked or automatic, logged. Nothing goes from Anthropic to our platforms.
"""
import itertools
import json
from typing import Optional

import httpx

PROTOCOL = "2025-06-18"
_ids = itertools.count(1)


class MCPError(RuntimeError):
    pass


def _parse(r: httpx.Response) -> dict:
    ctype = r.headers.get("content-type", "")
    if "text/event-stream" in ctype:
        last = None
        for line in r.text.splitlines():
            if line.startswith("data:"):
                try:
                    msg = json.loads(line[5:].strip())
                except ValueError:
                    continue
                if "result" in msg or "error" in msg:
                    last = msg
        if last is None:
            raise MCPError("No answer in the event stream")
        return last
    try:
        return r.json()
    except ValueError:
        raise MCPError(f"Not JSON (HTTP {r.status_code})")


class Session:
    def __init__(self, url: str, token: str = "", timeout: float = 60):
        self.url, self.token, self.timeout = url, token, timeout
        self.sid: Optional[str] = None

    def _headers(self) -> dict:
        h = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream", "MCP-Protocol-Version": PROTOCOL}
        if self.token:
            h["Authorization"] = f"Bearer {self.token}"
        if self.sid:
            h["Mcp-Session-Id"] = self.sid
        return h

    async def _rpc(self, method: str, params: Optional[dict] = None, notify: bool = False):
        body = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            body["params"] = params
        if not notify:
            body["id"] = next(_ids)
        async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=False) as c:
            r = await c.post(self.url, json=body, headers=self._headers())
        if r.headers.get("mcp-session-id"):
            self.sid = r.headers["mcp-session-id"]
        if notify:
            return None
        if r.status_code in (401, 403):
            raise MCPError("The connector refused the token")
        if r.status_code >= 400:
            raise MCPError(f"HTTP {r.status_code}")
        msg = _parse(r)
        if "error" in msg:
            raise MCPError(str(msg["error"].get("message", msg["error"]))[:300])
        return msg.get("result") or {}

    async def open(self) -> dict:
        info = await self._rpc("initialize", {"protocolVersion": PROTOCOL, "capabilities": {},
                                              "clientInfo": {"name": "Noxdock", "version": "1.0"}})
        await self._rpc("notifications/initialized", notify=True)
        return info

    async def tools(self) -> list:
        out, cursor = [], None
        for _ in range(10):
            res = await self._rpc("tools/list", {"cursor": cursor} if cursor else {})
            out += res.get("tools") or []
            cursor = res.get("nextCursor")
            if not cursor:
                break
        return out

    async def call(self, name: str, args: dict) -> dict:
        return await self._rpc("tools/call", {"name": name, "arguments": args or {}})


def result_text(res: dict, limit: int = 20000) -> str:
    parts = []
    for c in res.get("content") or []:
        if c.get("type") == "text":
            parts.append(c.get("text", ""))
        else:
            parts.append(f"[{c.get('type')} content]")
    if not parts and res.get("structuredContent") is not None:
        parts.append(json.dumps(res["structuredContent"])[:limit])
    text = "\n".join(parts)
    return text[:limit] + ("\n[cut off]" if len(text) > limit else "")
