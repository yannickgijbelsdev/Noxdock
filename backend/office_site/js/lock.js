// The screen lock: the screen that covers everything, the button for it, and Settings, Lock. The office program keeps the password
// and refuses a locked page everything else (server/lock.mjs), so this is only what you see of it. It's off until you set a password.
import { call } from './office.js';
const $ = (i) => document.getElementById(i),
  LEAST = 4,
  WARN = 30, // seconds before it locks
  EVERY = 5e3; // the office hears of you at once, and then this often while you go on
export class Lock {
  /** key(): the page's key, say(text): a line on the page, shut(): it was locked, opened(): it's open again. */
  constructor(page) {
    this.page = page;
    this.locked = false;
    this.need = null;
    this.on = false;
    this.used = false; // since the office heard of it the last time
    this.last = Date.now(); // when somebody did something here
    this.spot = '';
    this.set = {};
    this.after = []; // who waits until it's open
    for (const e of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchstart']) addEventListener(e, (x) => this.use(x), { passive: true, capture: true });
    addEventListener(
      'keydown',
      (e) => {
        if (!this.on || this.locked || !e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey || e.code !== 'KeyL') return;
        e.preventDefault();
        e.stopPropagation(); // also in a terminal
        this.now();
      },
      true,
    );
    this.screen();
    this.settings();
  }
  async ask(what = '', body) {
    try {
      const r = await call(`api/lock${what && '/' + what}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-office-key': this.page.key() || '', ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        cache: 'no-store',
      });
      return await r.json();
    } catch {
      return { error: 'The office program isn’t running. Open the office again.', gone: true };
    }
  }
  /** Before anything of a session is on the page. */
  async start() {
    this.hear(await this.ask());
    setInterval(() => this.watch(), 1000);
    $('lockstay').onclick = () => this.use();
  }
  /** Somebody moves, clicks or types: the time until it locks starts again, right now. */
  use(e) {
    if (e?.type === 'pointermove') {
      const at = `${e.screenX} ${e.screenY}`; // something that moves under a mouse that lies still isn't you
      if (at === this.spot && !document.pointerLockElement) return; // while you walk, only its movement counts
      this.spot = at;
    }
    this.last = Date.now();
    this.used = true;
    this.warn(null);
    this.tell();
  }
  async tell() {
    if (this.telling || !this.used || !this.on || this.locked || !this.page.key()) return;
    this.telling = true;
    this.used = false;
    const r = await this.ask('here', {});
    if (r.error) this.used = true; // say it again
    setTimeout(() => {
      this.telling = false;
      this.tell();
    }, EVERY);
  }
  /** Once a second. Close to the end it asks how long is left, because you may be busy in another window of the office. */
  async watch() {
    const m = this.set.minutes;
    if (!this.on || this.locked || !m || Date.now() - this.last < (m * 60 - WARN) * 1000) return this.warn(null);
    const last = this.last,
      v = await this.ask();
    if (v.error || this.last !== last) return;
    if (v.locked) return this.hear(v);
    this.warn(v.left <= WARN ? v.left : null);
  }
  warn(left) {
    const b = $('lockwarn'),
      on = typeof left === 'number';
    if (on) $('lockleft').textContent = `${left} s`;
    if (on !== b.hidden) return;
    b.hidden = !on;
    // above open windows
    if (on) b.showPopover();
    else b.hidePopover();
  }
  /** Waits until it's open. */
  clear() {
    return this.locked ? new Promise((ok) => this.after.push(ok)) : Promise.resolve();
  }
  /** From the feed. true: it's locked, and there is nothing else in this message. */
  take(d) {
    if (!!d.locked !== this.locked || !!d.lock !== this.on) this.hear({ on: !!d.lock, locked: !!d.locked });
    return this.locked;
  }
  hear(v) {
    if (v.error) return;
    this.on = v.on;
    if ('minutes' in v) this.set = v;
    $('lockb').hidden = !v.on || !this.page.key();
    document.body.classList.toggle('canlock', !$('lockb').hidden);
    if (v.locked) this.shut(v);
    else if (this.locked) this.open();
    if ($('lockset').open) this.draw();
  }
  async now() {
    const r = await this.ask('now', {});
    if (r.error) return this.page.say(r.error);
    this.hear({ on: true, locked: true });
  }
  // ---- the lock screen
  screen() {
    const d = $('lockd');
    d.addEventListener('cancel', (e) => e.preventDefault());
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') e.preventDefault();
      e.stopPropagation(); // the room listens to letters
    });
    // a browser closes any window at the second Esc, and a window that opens later would lie on top
    const back = () => {
      if (!this.locked) return;
      if (d.open) d.close();
      d.showModal();
      $('lockp').focus();
    };
    d.addEventListener('close', () => this.locked && !d.open && back());
    new MutationObserver((l) => this.locked && l.some((m) => m.target !== d && m.target.open) && back()).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    $('lockp').onkeyup = (e) => ($('lockcaps').hidden = !e.getModifierState?.('CapsLock'));
    $('lockf').onsubmit = async (e) => {
      e.preventDefault();
      if (!$('lockp').value) return $('lockp').focus();
      $('lockgo').disabled = true;
      $('locksaid').textContent = '';
      const r = await this.ask('open', { password: $('lockp').value });
      $('lockgo').disabled = false;
      $('lockp').value = '';
      if (!r.error) return this.hear(r);
      $('locksaid').textContent = r.error;
      $('lockp').focus();
    };
  }
  shut(v) {
    if (!this.locked) {
      this.locked = true;
      this.warn(null);
      this.title = document.title;
      this.page.shut();
      $('lockp').value = $('locksaid').textContent = '';
      $('lockcaps').hidden = true;
      $('lockforgot').open = false;
      document.body.classList.add('locked');
      $('lockd').showModal();
      $('lockp').focus();
      this.timer = setInterval(async () => this.locked && this.show(await this.ask()), 2000);
      this.ask().then((x) => this.show(x));
    }
    this.show(v);
  }
  show(v) {
    const now = new Date();
    $('lockt').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    $('lockday').textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    if (v.gone) return ($('locksaid').textContent = v.error);
    if (v.error) return;
    if (v.locked === false) return this.hear(v); // opened in another window
    if (!('need' in v)) return;
    const n = v.need;
    $('lockn').textContent = n ? (n > 1 ? `${n} sessions need you` : '1 session needs you') : '';
    if (this.need !== null && n > this.need) this.page.need();
    this.need = n;
    document.title = n ? `(${n}) Agent office, locked` : 'Agent office, locked';
    $('lockhint').textContent = v.hint ? `Your reminder: ${v.hint}` : '';
    if (v.broken) $('locksaid').textContent = 'The file with the password can’t be read. Reset the lock, as described below.';
  }
  open() {
    this.locked = false;
    this.last = Date.now();
    this.need = null;
    clearInterval(this.timer);
    document.body.classList.remove('locked');
    document.title = this.title;
    $('lockd').close();
    this.page.opened();
    for (const ok of this.after.splice(0)) ok();
  }
  // ---- Settings, Lock
  settings() {
    const said = (t) => ($('lssaid').textContent = t),
      change = async (body, done) => {
        said('');
        const r = await this.ask('set', body);
        if (r.error) {
          said(r.error);
          return this.draw();
        }
        this.hear(r);
        this.draw();
        said(done);
        return true;
      },
      empty = () => document.querySelectorAll('#lockset input[type=password]').forEach((i) => (i.value = '')),
      /** A new password, written twice. */
      twice = (a, b) => {
        if (a.value.length < LEAST) said(`Use at least ${LEAST} letters or numbers.`);
        else if (a.value !== b.value) said('The two passwords aren’t the same.');
        else return a.value;
        return null;
      };
    $('locksetb').onclick = async () => {
      said('');
      empty();
      this.draw();
      if (!$('lockset').open) $('lockset').showModal();
      this.hear(await this.ask());
    };
    $('locksetx').onclick = () => $('lockset').close();
    $('lockset').addEventListener('close', empty);
    $('lockb').onclick = $('lsnow').onclick = () => this.now();
    $('lsnew').onsubmit = async (e) => {
      e.preventDefault();
      const password = twice($('lsp1'), $('lsp2'));
      if (password && (await change({ password, hint: $('lshint0').value }, 'The lock is on. Lock now with the button in the sidebar, or with Ctrl+Shift+L.'))) empty();
    };
    $('lsother').onsubmit = async (e) => {
      e.preventDefault();
      const password = twice($('lsq1'), $('lsq2'));
      if (password && (await change({ password, current: $('lscur').value }, 'Your password is changed.'))) empty();
    };
    $('lsoff').onsubmit = async (e) => {
      e.preventDefault();
      if (await change({ on: false, current: $('lsoffp').value }, 'The lock is off, and its password is gone.')) {
        $('lshint0').value = '';
        empty();
      }
    };
    $('lsmin').onchange = (e) => change({ minutes: Number(e.target.value) }, 'Saved.');
    $('lsstart').onchange = (e) => change({ start: e.target.checked }, 'Saved.');
    $('lscount').onchange = (e) => change({ count: e.target.checked }, 'Saved.');
    $('lshint').onchange = (e) => change({ hint: e.target.value }, 'Saved.');
  }
  draw() {
    const may = !!this.page.key(),
      s = this.set;
    $('lsno').hidden = may;
    $('lsfirst').hidden = !may || this.on;
    $('lsset').hidden = !may || !this.on;
    if (!('minutes' in s)) return;
    $('lsmin').value = s.minutes;
    $('lsstart').checked = s.start;
    $('lscount').checked = s.count;
    if (document.activeElement !== $('lshint')) $('lshint').value = s.hint;
  }
}
