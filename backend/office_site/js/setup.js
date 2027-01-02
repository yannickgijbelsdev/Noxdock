// Set up: connect the AI tools on this computer and switch on what you want, without any command. The server does it
// (server/setup.mjs). Everything it can change is also a command, see docs/SETTINGS.md.
import { call } from './office.js';
import { picture } from './qr.js';
const $ = (i) => document.getElementById(i);
const el = (t, c, ...x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  e.append(...x.filter((y) => y !== null && y !== undefined && y !== ''));
  return e;
};
const button = (text, fn, main) => {
  const b = el('button', main ? 'btn main' : 'btn', text);
  b.type = 'button';
  b.onclick = fn;
  return b;
};
const AFTER = {
  claude: 'Connected. Start Claude Code, and someone will head to a desk. Sessions that are open already need a restart.',
  codex: 'Connected. Codex asks once if you trust the new hooks: open Codex, type /hooks and trust the ones that end in office-hook.mjs.',
  opencode: 'Connected. Start OpenCode, and someone will head to a desk. If it’s open already, restart it.',
  gemini: 'Connected. Start Gemini CLI, and someone will head to a desk.',
  copilot: 'Connected. Start Copilot CLI, and someone will head to a desk.',
  qwen: 'Connected. Start Qwen Code, and someone will head to a desk.',
  agy: 'Connected. Start agy, and someone will head to a desk.',
};
const what = (t) => (t.broken ? 'Its settings file can’t be read, so the office leaves it alone' : t.connected ? (t.accounts > 1 ? `Connected, ${t.accounts} accounts` : 'Connected') : t.found ? 'Found on this computer' : 'Not found on this computer');
export class Setup {
  /** page: what main.js lends: { key(), opening(), say } */
  constructor(page) {
    this.page = page;
    this.now = null;
    $('setupb').onclick = $('hook').onclick = () => this.show();
    $('setupx').onclick = () => $('setup').close();
    const flag = (id, k, tool = 'claude') =>
      ($(id).onchange = (e) => this.send('options', { tool, [k]: e.target.checked }, k === 'control' && e.target.checked ? 'On, for sessions you start from now on.' : 'Saved. It counts for sessions you start from now on.'));
    flag('sanswer', 'control');
    flag('soanswer', 'control', 'opencode');
    flag('susage', 'usage');
    flag('sdetail', 'detail');
    $('sterm').onchange = (e) => this.send('terminal', { on: e.target.checked }, e.target.checked ? 'Terminals are on.' : 'No new terminals. Those that are open go on.');
    $('sphone').onchange = (e) => this.send('phone', { on: e.target.checked });
    $('sauto').onchange = (e) => this.send('autostart', { on: e.target.checked }, e.target.checked ? 'The office starts when you sign in, without a window.' : 'It doesn’t start by itself any more.');
    $('stray').onchange = (e) => this.send('tray', { on: e.target.checked });
    $('sremote').onchange = (e) => this.remote(e.target.checked);
    $('sremoten').onclick = () => this.remote(true);
    $('sremotew').onchange = (e) => this.remote(true, e.target.value);
    $('sphonet').onclick = () => this.send('phone-test', {}, 'Sent. Look at your phone.');
    $('sphonec').onclick = async () => {
      try {
        await navigator.clipboard.writeText(this.now.phone.url);
        this.said('Copied.');
      } catch {
        this.said("The browser didn't allow copying.");
      }
    };
    $('sgit').onsubmit = (e) => {
      e.preventDefault();
      const repos = $('srepos').value.split(/[\s,]+/).map((x) => x.replace(/^https:\/\/github\.com\//, '').replace(/(\.git|\/)$/, '')).filter(Boolean);
      this.send('github', { repos }, repos.length ? 'Saved.' : 'Off.');
    };
    $('spc').onsubmit = async (e) => {
      e.preventDefault();
      const name = $('spcn').value.trim(),
        r = await this.send('computer-add', { name }, `Added ${name}.`);
      if (!r) return;
      $('spcn').value = '';
      $('spcs').replaceChildren(el('p', 'soft', `On ${name}, in its own copy of the office folder:`), el('code', '', r.there.join('\n')), el('p', 'soft', 'Here, and leave it open:'), el('code', '', r.here), el('p', 'soft', 'The key shows only now. Add only computers you trust: while the tunnel is open, they can look at this office.'));
      $('spcs').scrollIntoView({ block: 'center' });
    };
    $('setupq').onclick = async () => {
      const no = !this.sure && !(await this.load()) && this.now.terminals;
      if (no) {
        this.sure = true;
        setTimeout(() => (this.sure = false), 6000);
        return this.said(`${no === 1 ? 'Something is' : `${no} things are`} running in a terminal here and will stop. You can open ${no === 1 ? 'it' : 'them'} again next time. Click again to quit.`);
      }
      if (!(await this.send('quit', {}))) return;
      $('setup').close();
      window.close(); // works in the office's own window
      this.page.say('The office is closed. You can close this page.', 60e3);
    };
  }
  said(t) {
    $('setupsaid').textContent = t;
  }
  /** Returns why it didn't work, or nothing. */
  async load() {
    await this.page.opening();
    try {
      const r = await call('api/setup', { headers: { 'x-office-key': this.page.key() || '' }, cache: 'no-store' }),
        j = await r.json();
      if (!r.ok) return r.status === 401 ? j.error : 'This office can’t be set up from the page. Restart the office program.';
      this.now = j;
      return '';
    } catch {
      return 'The office program isn’t running. Open the office again.';
    }
  }
  /** The page for a phone. The code shows once and is good for five minutes. */
  async remote(on, ip) {
    clearInterval(this.pairing);
    const r = await this.send('remote', { on, ip });
    if (!r) return;
    $('sremoteq').replaceChildren(...(r.url ? [picture(r.url)] : []));
    this.until = r.url ? Date.now() + 5 * 60e3 : 0;
    this.draw();
    let n = 0;
    if (r.url)
      this.pairing = setInterval(() => {
        if (!$('setup').open) return clearInterval(this.pairing);
        this.left();
        if (++n % 2 === 0) this.load().then(() => this.draw());
      }, 1000);
  }
  /** How long the code can still be scanned. */
  left() {
    const s = Math.max(0, Math.ceil(((this.until || 0) - Date.now()) / 1000)),
      there = !!$('sremoteq').firstChild;
    $('sremoteq').classList.toggle('old', there && !s);
    $('sremotec').textContent = !there ? '' : s ? `The code works once, for another ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'This code is too old. Show a new one.';
  }
  async show() {
    $('sremoteq').replaceChildren();
    $('spcs').replaceChildren();
    this.said('');
    const no = await this.load();
    $('setupno').textContent = no;
    $('setupno').hidden = !no;
    $('setupok').hidden = !!no;
    $('setupq').hidden = !!no;
    if (!no) this.draw();
    if (!no && this.now.lost) this.said(`The office couldn’t read its settings, so it began with new ones. The old ones are kept as ${this.now.lost}. Connect your tools again.`);
    if (!$('setup').open) $('setup').showModal();
  }
  /** Opens by itself while nothing is connected. */
  async first() {
    if (!(await this.load()) && (this.now.lost || !this.now.tools.some((t) => t.connected)) && !document.querySelector('dialog[open]')) this.show();
  }
  /** Returns what the server had to say, or null when it didn't work. */
  async send(path, body, done = '') {
    this.said('One moment.');
    for (const b of document.querySelectorAll('#setup :is(button,input):not(#setupx)')) b.disabled = true;
    let j = null;
    try {
      const r = await call(`api/setup/${path}`, { method: 'POST', headers: { 'x-office-key': this.page.key() || '', 'content-type': 'application/json' }, body: JSON.stringify(body) });
      j = await r.json();
      if (!r.ok) {
        this.said(j.error);
        j = null;
      } else this.said(j.got?.skipped?.length ? `${done} Left out ${j.got.skipped.join(' and ')}.` : done);
    } catch {
      this.said("That didn't work. Is the office program still running?");
    }
    if (j?.tools || j?.remote) this.now = { ...this.now, ...j };
    this.draw();
    return j && (j.got || j);
  }
  draw() {
    const s = this.now,
      claude = s.tools.find((t) => t.id === 'claude'),
      open = s.tools.find((t) => t.id === 'opencode');
    for (const b of document.querySelectorAll('#setup :is(button,input)')) b.disabled = false;
    $('stools').replaceChildren(
      ...s.tools.flatMap((t) => (t.list.length ? t.list.map((x) => ({ ...t, ...x, id: t.id, name: `${t.name}, ${x.name}`, found: true, accounts: 1, where: x.dir })) : [t])).map((t) => {
        const b = t.connected
          ? button('Disconnect', () => this.send('disconnect', { tool: t.id, dir: t.where }, `${t.name} is disconnected. Its own settings stay as they are.`))
          : button('Connect', () => this.send('connect', { tool: t.id, dir: t.where }, AFTER[t.id]), t.found);
        b.disabled = !t.connected && (!t.found || !!t.broken);
        b.setAttribute('aria-label', `${b.textContent} ${t.name}`);
        const li = el('li', t.connected ? 'on' : '', el('b', '', t.name), el('small', '', t.where ? `${what(t)}, ${t.where}` : what(t)), b);
        return li;
      }),
    );
    $('sclaude').hidden = !claude.connected;
    $('sopen').hidden = !open.connected;
    $('soanswer').checked = open.control;
    $('sanswer').checked = claude.control;
    $('susage').checked = claude.usage;
    $('sdetail').checked = claude.detail;
    $('sterm').checked = s.terminal;
    $('sauto').checked = !!s.autostart?.on;
    $('sauto').disabled = !!s.autostart?.no;
    $('sauton').textContent = s.autostart?.no || 'Without a window, so that no session is missed';
    $('strayl').hidden = !s.hasTray;
    $('stray').checked = s.tray;
    const m = s.remote || {};
    $('sremote').checked = m.on;
    $('sremoteo').hidden = !m.on;
    if (!m.on || m.paired) $('sremoteq').replaceChildren();
    $('sremotes').textContent = m.paired ? 'Your phone is connected. For another one, show a new code.' : $('sremoteq').firstChild ? 'Scan this with your phone' : `Switched on at ${m.at}.`;
    $('sremotep').classList.toggle('paired', !!m.paired);
    $('sremotel').hidden = !$('sremoteq').firstChild;
    this.left();
    // a computer can be in several networks, and only one of them is the phone's
    const nets = m.networks || [];
    $('sremotei').hidden = nets.length < 2 || !!m.paired;
    if (document.activeElement !== $('sremotew')) {
      $('sremotew').replaceChildren(...nets.map((x) => new Option(x, x)));
      $('sremotew').value = (m.at || '').split(':')[0];
    }
    $('sphone').checked = !!s.phone;
    $('sphoneo').hidden = !s.phone;
    if (s.phone && $('sphoneu').textContent !== s.phone.url) {
      $('sphoneu').textContent = s.phone.url;
      $('sphoneq').replaceChildren(...(s.phone.url.length <= 106 ? [picture(s.phone.url)] : [])); // more doesn't fit into the code
    }
    if (document.activeElement !== $('srepos')) $('srepos').value = s.github.repos.join(', ');
    $('sgitn').textContent = s.github.gh === 'missing' ? "This needs GitHub's own program, gh. Get it from cli.github.com, sign in with it once, then open this again." : s.github.gh === 'signin' ? 'gh is installed but not signed in. In a terminal, run: gh auth login' : '';
    $('spcl').replaceChildren(...s.computers.map((n) => el('li', '', el('b', '', n), el('small', '', 'May report here'), button('Remove', () => this.send('computer-remove', { name: n }, `${n} can't report here any more.`)))));
    $('setupq').hidden = !s.quit;
  }
}
