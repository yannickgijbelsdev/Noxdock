// Noxdock: what connects this page to Noxdock. It runs sandboxed, without an origin: no storage, no cookies, no API. OfficePage.js in
// Noxdock sends what everyone is doing, opens its own windows when somebody has to decide, and keeps the choices you make here.
(function () {
  var given = {};
  try { given = JSON.parse(decodeURIComponent(location.hash.slice(1))) || {}; } catch (e) { /* opened by itself */ }
  var up = window.parent !== window ? window.parent : null,
    tell = function (m) { if (up) up.postMessage(Object.assign({ noxdock: 'office' }, m), '*'); },
    later = 0;
  // the page keeps its settings in localStorage, which a page without an origin doesn't have
  var box = function (start, keep) {
    var m = new Map(Object.entries(start || {})),
      save = function () {
        if (!keep) return;
        clearTimeout(later);
        later = setTimeout(function () { tell({ t: 'keep', choices: Object.fromEntries(m) }); }, 400);
      };
    return {
      getItem: function (k) { return m.has(String(k)) ? m.get(String(k)) : null; },
      setItem: function (k, v) { m.set(String(k), String(v)); save(); },
      removeItem: function (k) { m.delete(String(k)); save(); },
      clear: function () { m.clear(); save(); },
      key: function (i) { return Array.from(m.keys())[i] || null; },
      get length() { return m.size; },
    };
  };
  var choices = Object.assign({}, given.choices, { 'agent-office.hello': '1' });
  Object.defineProperty(window, 'localStorage', { value: box(choices, true), configurable: true });
  Object.defineProperty(window, 'sessionStorage', { value: box({}, false), configurable: true });
  var theme = function (t) { if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; };
  theme(given.theme);
  // the page fills the whole window under Noxdock's own menu, bar and profile button: this is how much room they take at each side
  var edges = function (e) { ['left', 'top', 'mid', 'right', 'bottom'].forEach(function (k) { document.documentElement.style.setProperty('--nx-' + k, (Number(e && e[k]) || 0) + 'px'); }); };
  edges(given.edges);
  var weather = given.weather || null;   // of your own town
  var town = '', asked = false;   // asked: Noxdock has said whether you chose a town
  var sun = given.sun || null;   // { rise, set } of today in ms, or { polar }
  // Noxdock's own bar (OfficePage.js) has the buttons; here they are pressed. Only these, and nothing that decides something.
  var press = function (id) { var b = document.getElementById(id); if (b) b.click(); },
    does = { walk: 'youb', sound: 'sndq', settings: 'gear', people: 'people', offduty: 'funb', activity: 'feedb', next: 'need', order: 'ordb' };
  var act = function (d) {
    dispatchEvent(new Event('noxdock'));
    if (d.what === 'view' && /^[a-z]+$/.test(d.v)) { var b = document.querySelector('#views [data-v="' + d.v + '"]'); if (b) b.click(); }
    else if (Object.prototype.hasOwnProperty.call(does, d.what)) press(does[d.what]);
  };
  document.addEventListener('DOMContentLoaded', function () {
    var on = function (id) { return document.getElementById(id).getAttribute('aria-pressed') === 'true'; }, was = '';
    var look = function () {
      var v = document.querySelector('#views [aria-pressed=true]'),
        now = { view: v ? v.dataset.v : '', walk: on('youb'), sound: on('sndq'), ready: document.body.classList.contains('ready') };
      if (JSON.stringify(now) !== was) { was = JSON.stringify(now); tell({ t: 'state', state: now }); }
    };
    new MutationObserver(look).observe(document.getElementById('dock'), { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
    new MutationObserver(look).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    look();
  });
  var plays = '', station = { id: '', here: false, song: null };   // the station that plays in your browser
  var last = null, lost = false, ears = [], dress = null, onDress = null;   // dress: the character that is being made, see js/dress.js
  window.addEventListener('message', function (e) {
    if (!up || e.source !== up || !e.data || e.data.noxdock !== 'office') return;
    if (e.data.t === 'theme') return theme(e.data.theme);
    if (e.data.t === 'do') return act(e.data);
    if (e.data.t === 'radio') { plays = String(e.data.name || '').slice(0, 40); station = { id: String(e.data.id || ''), here: !!e.data.here, song: e.data.song || null }; return; }
    if (e.data.t === 'dress') { dress = e.data; if (onDress) onDress(dress); return; }
    if (e.data.t === 'edges') return edges(e.data.edges);
    if (e.data.t === 'picture' && e.data.sun) sun = e.data.sun;
    if (e.data.t === 'sky') { sun = e.data.sun || sun; weather = e.data.weather || null; town = String(e.data.town || '').slice(0, 60); asked = !!e.data.known; return; }
    if (e.data.t === 'lost') lost = true;
    if (e.data.t === 'picture') { lost = false; last = e.data.picture; }
    ears.forEach(function (f) { f(last, lost); });
  });
  window.noxdock = {
    name: String(given.name || '').slice(0, 40),
    sun: function () { return sun; },
    weather: function () { return weather; },
    town: function () { return { name: town, known: asked }; },
    tell: tell,
    look: function (id) { tell({ t: 'look', who: id || 'agent' }); },      // Noxdock's window to change how somebody looks
    dress: function (f) { onDress = f; if (dress) f(dress); },
    place: function () { tell({ t: 'place' }); },
    radio: function () { return plays; },
    station: function () { return station; },      // which one, and whether it plays here or on the real speakers
    sonos: function () { tell({ t: 'sonos' }); },
    silence: function () { tell({ t: 'silence' }); },
    hear: function (f) { ears.push(f); if (last) f(last, lost); },
    first: function () { return new Promise(function (ok) { window.noxdock.hear(function (p) { if (p) ok(p); }); }); },
    work: function (d) { if (d && d.work) tell({ t: 'work', agent: d.work }); },
    open: function (d) { if (d && d.open) tell({ t: 'open', what: d.open }); },
  };
  tell({ t: 'ready' });
})();
