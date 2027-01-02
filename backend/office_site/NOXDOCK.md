# Agent office in Noxdock

This folder is the page of [Agent office](https://github.com/iskandarputra/agents_office) by Iskandar Putra, MIT License (`LICENSE.txt`).
Commit `970ccca`. The licences of the parts made by others are in `LICENSES.md`; keep all of these files and the credits under Settings → About.

Changed for Noxdock:

* `noxdock.js`, `noxdock.css`: new. The connection with Noxdock, and what is hidden (terminals, usage, costs, plugins, lock …).
* `js/feed.js`, `js/office.js`: the agents come from Noxdock (`backend/office.py`) through `OfficePage.js`; there is no office program.
* `js/control.js`, `js/session.js`: approving and looking at a run happen in Noxdock's own windows.
* `js/main.js`, `js/opening.js`, `js/entrance.js`, `js/screens.js`, `index.html`: words, and light or dark as Noxdock.
* `js/cast.js`, `people/`: 30 of the 65 people, to keep the repository small.
* `js/mark.js`, `brand/`, `icon.svg`: the real Noxdock logo on the walls, screens and entrance (`agent-office.svg` is the project's own, under About).
* The page fills the window; `noxdock.css` keeps its panels clear of Noxdock's menu, bar and profile button. Daylight follows sunrise and sunset.
* Left out: `phone/`, `plugin/`, `vendor/xterm/`, the terminal's font.

The page runs sandboxed (see `backend/office.py`). Don't serve it from `frontend/public`: there it would share the staff session.
