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

## Noxdock's own bar and AIs

- The page's own dock, mood and light choice are hidden (`noxdock.css`); the bar and prompt around it are in `frontend/src/pages/OfficePage.js`
  and `components/OfficeWork.js`. They talk by postMessage: `do` (an action), `state` (what is on), `work` (give work), `edges`, `sun`.
- Every name has the mark of its AI in front (`brand/claude.png`, `openai.svg`, `copilot.svg`); the agent and the AI come from `GET /api/office`.
- `js/pace.js` is told the window always has focus, because the bar around the frame takes it.

## Changed later
- `js/falling.js`: snow and rain outside; weather and daylight come from Noxdock (`sky` message in `noxdock.js`).
- `js/live.js`, `js/fun/fun.js`, `js/ground.js`: nobody made up any more, flows go to the meeting room.
- `js/screens.js`: the weather, koodh.com on some screens, the flow on the screen of the meeting room.
- `index.html`: opening with the whole Noxdock logo and the name of who comes in.
- `js/orders.js`: new. Coffee and food, and a break downstairs while the work goes on.
- `js/traffic.js`: new. Cars, vans, buses, cyclists, people on the pavement and traffic lights.
- `js/fun/things.js`: Sonos speakers instead of a record player. The music itself plays in Noxdock (`components/OfficeSonos.js`), never in this frame. While it plays, `playing()` shows the station and waves of sound at the speakers.
- `js/station.js`: new. The screen with the weather takes turns with the station that plays and its song (`backend/radio.py`). `brand/radio-*.png` are the logos of the stations.
- `js/core.js` (`vein`, `veins`): leaves with ribs and their own shade of green. `js/room.js`: the pot on the kitchen island is a new one (`flowerpot`), with an inside, and no leaves through its rim.
- `js/ground.js`: sofas, coffee machine, cups and cakes downstairs made anew.

## Characters, and sitting down first

- `js/look.js`: a body with the head of somebody else, each part in a colour you choose, a beard and glasses. One id holds the whole look. The masks (`people/*_part.webp`, `parts.json`) come from `tools/office_masks.py`, the small pictures of the clothes from `tools/office_wear.mjs`.
- `js/dress.js` shows the figure while you choose. The window is Noxdock's own (`OfficeLook.js`), the look is kept in `office_looks` (`PUT /api/office/look`), so everybody sees the same.
- Work given in the office waits until its agent sits at the desk and has signed in on the computer (`hold` in the picture, `/api/office/seated/{run}`), 15 seconds at most. The sign-in screen is a drawing in `js/screens.js`.
- The electronics lab is a server room (`js/robot/lab.js`): `emptied()` in `js/room.js` leaves the baked benches out, racks stand on the same places. What they show is decoration.
- Koodh's pattern and logo as frosted film on the glass of the meeting room and the server room (`film()` in `js/robot/lab.js`).
- At night (`js/hours.js`, 22:00 to 7:00) the office is closed: no chef, no food, no strolls outside, fewer lamps. Agents work on.
- Nobody starts table tennis when nobody else is free to play.
- The street: `js/stops.js` (bus shelters, and one picture with number plates, bus signs and the poster), `js/traffic.js` (the crossing with lights, buses that stop, people who get on and off, umbrellas and wipers in the rain, less traffic at night: `crowd()` in `js/hours.js`).
- `js/ground.js` (`lobby` in `GET /api/office`): a receptionist downstairs, and a customer in the waiting room for each open ticket or chat that waits for an answer. Nobody is made up. Empty from 22:00 to 7:00.
- `js/plan.js`, `js/floors.js`: a second floor with sixteen desks and a restaurant for the staff above it. All storeys share the metres of the office; only what and who is visible changes, and the outside moves down. `view.n` is the storey you look at, `a.floor` the one somebody is on. The office fills first, then the second floor. Breaks are in the restaurant, by lift.
- `js/town.js` (`person`, `pane`): people at work behind the windows of the other buildings and in the shops, drawn in the shader of the walls, fewer in the evening (`crowd()`). Our own storeys show nobody there, because only real people count.
- `js/lift.js`: the panel, mirror and rail of the lift, its cabin on the ground floor, and the stairwell behind the lobby. Buttons of the panel work in the view `lift` (`sim.watchAt`); the doors stay shut while the storey changes. The stairwell is the same on every storey, only signs and the flight up differ; its light is worked out per corner, as the baked light doesn't reach it. `Office.stairs` walks people up and down (`a.climb` gives the height); agents take the stairs now and then for one storey. What can be clicked must be on layer 3.
- `js/moss.js`: the wall behind the front desk, moss with the lit logo. The pattern and logo of Koodh on the glass are on every storey; dark blue on the meeting room, white before the racks.
