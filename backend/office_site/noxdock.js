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
  var sun = given.sun || null;   // { rise, set } of today in ms, or { polar }
  document.addEventListener('DOMContentLoaded', function () {
    var b = document.getElementById('nxfull');
    b.hidden = !given.full;
    b.onclick = function () { tell({ t: 'full' }); };
  });
  var last = null, lost = false, ears = [];
  window.addEventListener('message', function (e) {
    if (!up || e.source !== up || !e.data || e.data.noxdock !== 'office') return;
    if (e.data.t === 'theme') return theme(e.data.theme);
    if (e.data.t === 'edges') return edges(e.data.edges);
    if (e.data.t === 'picture' && e.data.sun) sun = e.data.sun;
    if (e.data.t === 'lost') lost = true;
    if (e.data.t === 'picture') { lost = false; last = e.data.picture; }
    ears.forEach(function (f) { f(last, lost); });
  });
  window.noxdock = {
    sun: function () { return sun; },
    hear: function (f) { ears.push(f); if (last) f(last, lost); },
    first: function () { return new Promise(function (ok) { window.noxdock.hear(function (p) { if (p) ok(p); }); }); },
    open: function (d) { if (d && d.open) tell({ t: 'open', what: d.open }); },
  };
  tell({ t: 'ready' });
})();
