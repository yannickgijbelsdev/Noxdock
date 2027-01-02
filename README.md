# Noxdock

Koodh Support's platform: one queue for tickets, live chats and browser calls from Clara,
Clara Campaigns and VDC, plus per-ticket support rights on those platforms.

* `backend/` — FastAPI (`server:app`, port 8001), MongoDB. Tests: `pytest backend/tests`.
* `frontend/` — React (CRA + craco), same shell and design as Clara/VDC. `/widget` is the customer widget.

## Environment (backend)

Every Noxdock setting is called `NOXDOCK_<name>`. VDC injects its global secrets into every app (Clara's
`JWT_SECRET` among them); Noxdock never reads an unprefixed name, so they can't mix.

| Variable | |
|---|---|
| `MONGO_URL`, `DB_NAME` | database — VDC sets these itself to the app's own MongoDB |
| `NOXDOCK_JWT_SECRET` | ≥ 32 random characters, Noxdock's own |
| `NOXDOCK_ENCRYPTION_KEY` | Fernet key (platform secrets, 2FA secrets) |
| `NOXDOCK_VAULT_KEY` | a second, separate Fernet key (password manager) |
| `NOXDOCK_SETUP_TOKEN` | needed once, to make the first owner account |
| `NOXDOCK_GATEWAY_SECRET` | Traefik adds `X-Noxdock-Gateway` with this on the KOODH AUTH VPN route; requests without it answer 403. Not set: everything for staff stays closed (503). `NOXDOCK_NO_VPN=1` switches the check off for a local preview only — never on a server |
| `NOXDOCK_PUBLIC_URL` | `https://noxdock.com` |
| `NOXDOCK_MANAGER_EMAIL` | the Manager account (default `yannick.gijbels@koodh.com`) |
| `NOXDOCK_SYNC_URL_<PLATFORM>` | optional server-to-server address of a platform (e.g. `NOXDOCK_SYNC_URL_VDC`) |
| `NOXDOCK_TURN_URL`, `NOXDOCK_TURN_USER`, `NOXDOCK_TURN_PASSWORD` | optional TURN relay for calls behind strict firewalls |

## Reachability

* Staff UI and API: only over KOODH AUTH VPN (gateway header) + own account + mandatory 2FA.
* Public: `/widget`, `/static/*`, `/api/widget/*` (customer token signed by a platform),
  `/api/integrations/*` (HMAC-signed platform requests), `/api/health`.

## Platform integration

Each platform gets a secret in Noxdock → Platforms (`NOXDOCK_SECRET` on the platform).

* Customer token: HS256 JWT `{iss: <platform>, aud: "noxdock-widget", sub, name, email, tenant: {id, name}, iat, exp ≤ 30 min}`;
  the platform shows `https://noxdock.com/widget#token=…` in an iframe (`allow="microphone"`) and answers
  `postMessage({type: 'noxdock:need-token'})` with `{type: 'noxdock:token', token}`.
* Signed calls: `Authorization: Noxdock <platform>:<unix ts>:<hex HMAC-SHA256(secret, "ts\nMETHOD\npath\nsha256(body)")>`.
* Support rights: the agent opens `<platform>/api/noxdock/sso?token=<JWT aud "noxdock-sso", 60 s>`; the platform
  checks `GET /api/integrations/grants/{id}` while the agent works and reports actions to
  `POST /api/integrations/grants/{id}/events`.
* One-time import of old tickets: `POST /api/integrations/import`.
* Quote requests from koodh.com's price calculator: platform id `website`, signed `POST /api/integrations/quote-requests`
  → a ticket in the **Quotes** queue (channel `website`). The first answer goes out as a new e-mail from info@koodh.com;
  the customer's reply comes back on the same ticket.

## Customers: private or business

Every customer is a private (`private`) or a business (`business`) customer — Noxdock refuses to save one without it.
In Odoo this is a contact tag, **Particulier** or **Zakelijk**; Noxdock makes both tags when they are missing, puts
exactly one on the customer's contact (and on people made under it), and reads it back when it syncs from Odoo.

## Domains and DNS

On a customer's page: their domains, DNS records and the link of their websites with the VDC (`backend/customer_dns.py`,
`frontend/src/components/CustomerDomains.js`). The domains are in Koodh's Cloudflare. Noxdock has no Cloudflare token: VDC does
the work (signed `POST /api/noxdock/dns`), checks it, keeps the history and keeps linked websites right. Changing needs a Noxdock
admin with a linked VDC admin account.

## Time clock

`/clock`: clock in and out, breaks, hours (CSV) and corrections; every colleague can use it and sees their own hours, admins see everyone's.
An admin chooses the ways to clock in under *NFC and settings*:

* **Own phone** — an NFC tag on the wall with the link `/clock/tap#<token>`; the phone must be signed in to Noxdock.
* **Badge** — a tablet or PC that shows `/kiosk` (opened once with its own link). It reads badges with a USB reader that types the
  number, or with the tablet's own NFC (Web NFC: only Chrome on Android, NTAG badges).
* **Buttons** on the page itself.

Noxdock only opens for who is clocked in: `core.current_staff` answers 403 with `X-Noxdock-Clock: out`, and the live socket
closes. Signing in and out and clocking in always work, and admins can always open the time clock's own pages.

Whoever forgot to clock out fills in the end of that shift before clocking in again, also on the time clock or phone; admins see
which hours were corrected afterwards and by whom. Whoever is still clocked in gets a popup from the usual end of the day, or after many hours, and again every so often (adjustable
in the same settings), and a question when they sign out.

All of it stays behind the VPNs, so phones and time clock devices must be in them too.

## Printers

`/printers`: print invoices, quotes, delivery slips, files and uploads straight on a printer in the office. The server can't reach that
printer, so a Windows PC in the office does: an admin adds the PC (*Computer*), runs the downloaded `.cmd` there once
(`backend/noxdock_print.ps1`, no admin rights needed) and picks which of its printers, network or USB, Noxdock may use.

* The PC only makes outgoing calls to `/api/print/agent/*` with its own token (encrypted for that Windows user), so it must be in both VPNs.
  The program runs while that Windows user is signed in and starts by itself at sign-in. Removed in Noxdock → it stops and removes its autostart.
* Noxdock turns each page into a 300 dpi image, so any printer works. A job is handed out once, expires after 10 minutes, and its
  document is deleted as soon as it is over. "Sent to printer" means Windows accepted it.

## Office

`/office`: a 3D office where everyone at a desk is an agent, a planned task or a flow. Someone who waves needs approval; clicking them
opens the run in Noxdock's own window. Type what has to be done, choose which agent does it, or pin it / plan it daily or weekly. *History*
has every run (this was the page Agent; `/agent` still leads there). For everyone with the Agent or Flows page, each seeing only their part.
It fills the window and is as light as it is outside (sunrise and sunset). `backend/office.py` makes the picture (names, steps, states; no
tool input or results). The page itself is the open project Agent office (MIT), changed for Noxdock, in `backend/office_site` (see
`NOXDOCK.md` there). It is served under `/api/office/app` with a sandbox, so it can't reach the session.

Agents and their AI are in `backend/ai.py`: Claude and ChatGPT with one API key for everyone (the Manager connects them under *Agents*), with
the same connectors, tool policies and approvals. Microsoft 365 Copilot (`backend/copilot.py`) is personal: everyone signs in with their own
Microsoft account and licence, it only answers with text, and only the person who asked sees the answer. It needs an Entra app; the steps are
in the office under *Agents*.

- **Who is there**: colleagues who are signed in, agents your team made, planned tasks and flows. Nobody is made up.
- **Flows** open at `/office/flows`; old links to `/flows` and `/agent` keep working.
- **Location and weather** (`backend/places.py`): everyone picks a town once (GeoNames, in `places.tsv.gz`). The weather is of the
  Deutscher Wetterdienst through api.brightsky.dev (no key); only coordinates rounded to 0.1 degree are sent.
- **Private work**: colleagues see prompts and answers, unless it is marked private. Then only who gave it, also not an admin.
- **Tips** (`backend/tips.py`): examples next to the prompt, only for tools the chosen agent has.
- **API use** (`backend/usage.py`): tokens and estimated cost per AI, a warning near the monthly amount, and the credit left, counted from
  what the Manager filled in. Prices are in `PRICES` there: check them when a model is added.