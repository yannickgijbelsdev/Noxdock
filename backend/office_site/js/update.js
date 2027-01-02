// Tells you when there's a newer version, and how to get it. The server looks (server/update.mjs), the page only asks the server.
import { call } from './office.js';
const $ = (i) => document.getElementById(i),
  KEY = 'agent-office.later';
/** The version of this page. After an update the page is new already, while the program that runs can still be the old one. */
export const VERSION = '1.21.0';
const newer = (a, b) => !!a && !!b && a.localeCompare(b, 'en', { numeric: true }) > 0;
/** The version that is installed but doesn't run yet, or ''. */
export const waiting = (now) => (now?.installed ? now.installed : newer(VERSION, now?.version) ? VERSION : '');
/** What to say then. */
export function wait(now) {
  const v = waiting(now),
    n = now.running;
  return `Version ${v} is installed, but ${now.version} still runs.${n ? ` ${n === 1 ? 'A terminal is' : `${n} terminals are`} open in it. Restarting stops ${n === 1 ? 'it' : 'them'}, and you can open ${n === 1 ? 'it' : 'them'} again afterwards.` : ''}${
    now.restart ? '' : now.kind ? ' Choose Settings, Set up, Quit the office. Then open Agent Office again.' : ' Close the office where you started it, and start it again.'
  }`;
}
const el = (t, c, x) => Object.assign(document.createElement(t), { className: c || '', textContent: x ?? '' });
/** What to do with the file, for each way the office was installed. */
export function how({ kind, next: n }) {
  if (!kind) return ['In the office’s folder, run this and start the office again:', 'git pull'];
  if (!n.file) return ['Get the file for your computer from the page of this version.', ''];
  return {
    deb: ['When it’s downloaded, open a terminal in that folder and run this. Then open the office again:', `sudo apt install ./${n.file}`],
    win: ['Quit the office, then open the file. It replaces this version and keeps your settings.', ''],
    mac: ['Quit the office, open the file and drag Agent Office to Applications. Choose Replace.', ''],
    appimage: ['Quit the office and use this file in place of the old one. Allow it to run as a program first.', ''],
  }[kind];
}
export const ago = (ms) => (ms < 90e3 ? 'just now' : ms < 90 * 60e3 ? `${Math.round(ms / 60e3)} minutes ago` : `${Math.round(ms / 3600e3)} hours ago`);
/** page: what main.js lends: { live(), key(), opening(), say } */
export function startUpdates(page) {
  let now = null,
    sure = 0;
  const later = () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return '';
    }
  };
  function draw() {
    const w = waiting(now),
      n = now?.next && newer(now.next.version, w || now.version) ? now.next : null;
    $('upd').hidden = !page.live() || (!w && (!n || later() === n.version)); // “with the next one” is about getting it, not about a restart
    $('updw').textContent = w ? `Restart for version ${w}` : n ? `Version ${n.version} is here` : '';
    $('updre').hidden = !w;
    if (w) {
      $('updrt').textContent = wait(now);
      $('updrb').hidden = !now.restart || !page.key();
    }
    $('updbox').hidden = !now?.version;
    if (!now?.version) return;
    $('infov').textContent = `Version ${now.version}`;
    $('updt').textContent = n ? `Version ${n.version} is here` : w ? 'Nearly there' : 'New versions';
    $('updn').textContent = n
      ? `You have ${w || now.version}.`
      : w
        ? 'Restart the office to use the new version.'
      : now.error
        ? 'I couldn’t reach GitHub to look for a newer one.'
        : now.at
          ? `This is the newest. Checked ${ago(Date.now() - now.at)}.`
          : now.on
            ? 'The first look for a newer one comes soon.'
            : '';
    $('updnew').hidden = !n;
    if (n) {
      $('updl').replaceChildren(...n.news.map((x) => el('li', '', x)));
      $('updg').href = n.get || n.page;
      $('updg').textContent = n.get ? 'Download' : 'Open its page';
      $('updp').hidden = !n.get;
      $('updp').href = n.page;
      const [words, line] = how(now);
      $('updh').textContent = words;
      $('updc').textContent = line;
      $('updc').hidden = $('updcc').hidden = !line;
      $('upds').hidden = later() === n.version;
    }
    $('updo').checked = now.on;
    $('updo').disabled = $('updk').disabled = !page.key();
  }
  /** asked: you opened About, which shows the version in the demo too. */
  async function load(asked) {
    if (!page.live() && !asked) return;
    try {
      const r = await call('api/update', { cache: 'no-store' });
      if (r.ok) now = await r.json();
    } catch {
      return; // the office is closed
    }
    draw();
  }
  async function send(what, body, again = true) {
    let ok = false;
    try {
      const r = await call(`api/setup/${what}`, { method: 'POST', headers: { 'x-office-key': page.key() || '', 'content-type': 'application/json' }, body: JSON.stringify(body) });
      ok = r.ok;
      if (!ok) page.say((await r.json()).error);
    } catch {
      page.say('The office program isn’t running. Open the office again.');
    }
    if (again) await load();
    return ok;
  }
  $('upd').onclick = () => $('about').click();
  $('upds').onclick = () => {
    try {
      localStorage.setItem(KEY, now.next.version);
    } catch {
      // then it shows again
    }
    draw();
  };
  $('updrb').onclick = async () => {
    await load(true);
    if (now.running && Date.now() - sure > 6000) {
      sure = Date.now();
      return page.say('What runs in the office’s terminals will stop. You can open it again afterwards. Click again to restart.');
    }
    if (!(await send('restart', {}, false))) return;
    page.say('The office starts again in a new window. You can close this one.', 60e3);
    window.close(); // works in the office's own window
  };
  $('updcc').onclick = () => navigator.clipboard.writeText($('updc').textContent).then(() => page.say('Copied.'), () => page.say("The browser didn't allow copying."));
  $('updk').onclick = async () => {
    $('updk').disabled = true;
    $('updn').textContent = 'Looking…';
    await send('update-check', {});
  };
  $('updo').onchange = (e) => send('updates', { on: e.target.checked });
  $('about').addEventListener('click', () => load(true));
  setInterval(() => load(), 5 * 60e3);
  setTimeout(() => load(), 25e3); // the server's first look comes after 20 seconds
  load();
  page.opening().then(draw);
  return { load };
}
