"""Examples of work for an agent, next to the prompt. Only what it can really do: a tip shows when every tool it needs is connected
for that agent and not switched off. [Words in brackets] are for you to fill in."""
import core as C

# title, prompt, the tools it needs
WITH_TOOLS = [
    ("The last paid invoice", "Which invoice was paid last, by whom, and when?", ("latest_payments",)),
    ("Who still has to pay?", "Which invoices are past their due date? Longest overdue first, with the total.", ("find_invoices",)),
    ("Everything about a customer", "Tell me about [customer]: services, open invoices, quotes and the last tickets.", ("find_customers", "find_invoices", "find_tickets")),
    ("Tickets that wait", "Which tickets are not solved yet, and which one has been waiting longest?", ("find_tickets",)),
    ("Something every week", "Every Monday at 08:00, give me a task with the invoices that are past their due date.", ("make_flow", "find_invoices")),
    ("Gaps in tonight's schedule", "Check every site in Clara and list which ones have no show planned tonight.", ("list_sites", "get_schedule")),
    ("Drafts that were forgotten", "List per site in Clara which articles are still a draft, with the title and the date.", ("list_sites", "search_content")),
    ("Write a news article", "Write a short news article in Dutch for [site] about [subject] and save it as a draft in Clara.", ("list_sites", "create_draft")),
    ("Correct an article", "Find the article about [subject] on [site], correct the spelling mistakes and tell me what you changed.", ("search_content", "get_article", "update_article")),
    ("Prepare a show", "Read the rundown of [show] on [site] tomorrow and tell me what is still missing.", ("get_schedule", "get_rundown")),
    ("Fill a rundown", "Add these items to the rundown of [show] on [site] tomorrow: [items].", ("get_schedule", "add_rundown_items")),
    ("Publish an article", "Publish the article [title] on [site], if it has a photo with a credit.", ("search_content", "publish_article")),
    ("Is everything up?", "Check all applications and servers in VDC and tell me which ones need attention.", ("list_applications", "list_servers")),
    ("Did the backups work?", "Check the backups in VDC and list what failed or is too old.", ("get_backup_status",)),
    ("Certificates that expire", "Which SSL certificates in VDC expire within 30 days?", ("list_ssl_certificates",)),
    ("Why did it go wrong?", "Read the last deployment log of [application] and explain in plain words what went wrong.", ("get_deployment_logs",)),
    ("How did the newsletter do?", "Look up the last newsletter of [workspace] in Clara Campaigns and tell me how many people opened it and what they clicked.", ("list_workspaces", "list_campaigns", "get_campaign_stats")),
    ("Write a newsletter", "Write a newsletter for [workspace] about [subject] and save it as a draft in Clara Campaigns.", ("list_workspaces", "create_draft")),
    ("Plan a newsletter", "Send the draft [name] of [workspace] on [date and time], and tell me first how many people it reaches.", ("list_campaigns", "get_audience", "schedule_campaign")),
    ("What is on air?", "Tell me which shows and broadcasts are running in Clara Frames now, and which ones have a problem.", ("list_shows", "list_broadcasts")),
    ("Messages from listeners", "Read the newest messages in Clara Frames for [project] and choose the five nicest ones for on screen.", ("list_projects", "list_messages")),
    ("Put a message on screen", "Find the message of [name] in Clara Frames and show it on screen.", ("list_messages", "show_message")),
    ("Rehearse a show", "Start a rehearsal of the show [name] in Clara Frames and tell me what happens.", ("list_shows", "start_show", "get_show")),
    ("Put a new version online", "Deploy [application] and show me the last lines of its log.", ("deploy_application", "get_deployment_logs")),
]
WRITING = [
    ("Answer a customer", "Write a friendly, short answer in Dutch to this message of a customer: [message]"),
    ("Make a text shorter", "Make this text half as long and keep all facts: [text]"),
    ("Translate", "Translate this to French and English, in a natural way: [text]"),
    ("Explain it simply", "Explain this to a customer without technical words: [text]"),
]
COPILOT = [
    ("What needs an answer?", "Which mails of the last two days still need an answer from me? List who, what and how urgent."),
    ("Catch up with Teams", "Summarise what was said in my Teams chats and channels since yesterday, and what is expected of me."),
    ("Everything about a customer", "Gather what my mails, chats and files say about [customer], with the latest news first."),
    ("Find a file", "Find the file about [subject] in SharePoint or OneDrive and summarise it in five lines."),
    ("After a meeting", "List what was agreed in the meeting about [subject], and who does what."),
    ("Write a mail", "Write a mail to [name] about [subject], based on our earlier mails."),
]


def for_agent(a: dict, connectors: list) -> dict:
    """{"with": names of what it is linked to, "tips": [{title, prompt, on, asks}]}"""
    if a["ai"] == "copilot":
        return {"with": [], "tips": [{"title": t, "prompt": p, "on": "Microsoft 365", "asks": False} for t, p in COPILOT]}
    ids, tips, used = a.get("connector_ids") or [], [], set()
    mine = [c for c in connectors if not ids or c["id"] in ids]
    for c in mine:
        policy = {t["name"]: t.get("policy") for t in c.get("tools") or [] if t.get("policy") in ("ask", "auto")}
        for title, prompt, needs in WITH_TOOLS:
            if title not in used and all(n in policy for n in needs):
                used.add(title)
                tips.append({"title": title, "prompt": prompt, "on": c["name"], "asks": any(policy[n] == "ask" for n in needs)})
        if policy and not any(t["on"] == c["name"] for t in tips):      # something we have no examples for
            tips.append({"title": f"What is possible in {c['name']}?", "prompt": f"List in plain words what you can look up and change in {c['name']}, with an example of each.", "on": c["name"], "asks": False})
    return {"with": [c["name"] for c in mine if any(t.get("policy") in ("ask", "auto") for t in c.get("tools") or [])],
            "tips": tips + [{"title": t, "prompt": p, "on": "Writing", "asks": False} for t, p in WRITING]}


async def connectors() -> list:
    return await C.db().connectors.find({"enabled": True}, {"_id": 0, "id": 1, "name": 1, "program": 1, "tools.name": 1, "tools.policy": 1}).sort("name", 1).to_list(50)
