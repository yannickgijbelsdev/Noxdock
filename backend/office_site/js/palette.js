// Search (Ctrl+K): sessions, terminals, folders, places in the office, settings, and what the buttons do.
const $ = (i) => document.getElementById(i);
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x !== undefined) e.textContent = x;
  return e;
};

/** How well a text fits: higher is better, -1 is not at all. loose: letters in the right order are enough, as in "nt" for "New task". */
export function fuzzyMatch(query, text, loose = true) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return 1;
  const s = (text || '').toLowerCase();
  if (!s) return -1;
  if (s === q) return 1000;
  if (s.startsWith(q)) return 600 - (s.length - q.length);
  const idx = s.indexOf(q);
  if (idx !== -1) {
    const boundary = idx === 0 || /[\s\-_/.:]/.test(s[idx - 1]) ? 120 : 0;
    return 350 + boundary - idx;
  }
  if (!loose) return -1;
  let qi = 0,
    score = 0,
    streak = 0;
  for (let i = 0; i < s.length && qi < q.length; i++) {
    if (s[i] === q[qi]) {
      const boundary = i === 0 || /[\s\-_/.:]/.test(s[i - 1]);
      streak++;
      score += 12 + streak * 6 + (boundary ? 18 : 0);
      qi++;
    } else streak = 0;
  }
  return qi === q.length ? score - s.length * 0.1 : -1;
}

const VIEWS_META = [
  ['overview', 'Overview', 'The whole floor from above'],
  ['desks', 'Desks', 'Where sessions work'],
  ['meeting', 'Meeting room', 'The table and the screen'],
  ['kitchen', 'Kitchen', 'Coffee and the coffee robot'],
  ['lounge', 'Lounge', 'Sofas and games'],
  ['board', 'Board', 'The board on the wall'],
  ['lobby', 'Lobby', 'The lift'],
  ['lab', 'Lab', 'The electronics lab'],
  ['outside', 'Outside', 'Street and terrace'],
  ['ground', 'Ground floor', 'Café downstairs'],
  ['robots', 'Robots', 'Robot dock and fleet screen'],
  ['cctv', 'CCTV', 'All cameras'],
];

export class Palette {
  constructor(api) {
    this.api = api;
    this.items = [];
    this.at = 0;
    this.wire();
  }
  wire() {
    const d = $('cmdp'),
      inp = $('cmdi'),
      list = $('cmdl');
    if (!d || !inp || !list) return;
    $('cmdb')?.addEventListener('click', () => this.open());
    $('cmdx')?.addEventListener('click', () => d.close());
    inp.addEventListener('input', () => {
      this.at = 0;
      this.render();
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (this.items.length) this.move((this.at + 1) % this.items.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (this.items.length) this.move((this.at - 1 + this.items.length) % this.items.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.run(this.at);
      }
    });
    d.addEventListener('close', () => {
      inp.value = '';
    });
    addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.defaultPrevented || e.target.closest?.('.xterm')) return; // Ctrl+K in a terminal belongs to the terminal
      if (document.body.classList.contains('playing') || $('lockd')?.open) return;
      e.preventDefault();
      if (d.open) d.close();
      else this.open();
    });
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
    const hint = $('cmdb');
    if (hint) hint.title = `Search (${isMac ? 'Cmd' : 'Ctrl'}+K)`;
  }
  open() {
    const d = $('cmdp'),
      inp = $('cmdi');
    if (!d || !inp) return;
    if (document.body.classList.contains('playing') || $('lockd')?.open) return;
    // close any other open modal cleanly so the palette is always unobstructed
    for (const o of document.querySelectorAll('dialog[open]')) if (o !== d && o.id !== 'lockd') o.close();
    inp.value = '';
    this.at = 0;
    this.render();
    if (!d.open) d.showModal();
    inp.focus();
  }
  build() {
    const a = this.api,
      present = a.present(),
      hasKey = a.hasKey(),
      out = [];
    // 1. Agents waiting on you first, then active agents
    const agents = a.agents() || [];
    const need = agents.filter((x) => !x.off && x.state === 'need');
    const active = agents.filter((x) => !x.off && x.state !== 'need');
    for (const x of need) {
      out.push({
        group: 'Needs you',
        title: x.name,
        sub: x.doing || 'Waiting for your answer',
        badge: 'Needs you',
        need: true,
        keywords: `${x.name} ${x.role || ''} ${x.doing || ''} need waiting question`,
        go: () => a.select(x),
      });
    }
    for (const x of active) {
      out.push({
        group: 'Sessions',
        title: x.name,
        sub: x.doing || x.role || x.state,
        badge: x.d?.term ? 'Terminal' : x.state === 'work' ? 'Working' : x.state === 'think' ? 'Thinking' : x.state === 'failed' ? 'Error' : 'Idle',
        keywords: `${x.name} ${x.role || ''} ${x.doing || ''} ${x.state}`,
        go: () => a.select(x),
      });
    }
    // 2. Quick actions
    const act = (title, sub, keywords, go, badge = '') => out.push({ group: 'Actions', title, sub, badge, keywords: `${title} ${sub} ${keywords}`, go });
    // 1b. Open terminal tabs (direct jump)
    if (hasKey && !present) {
      for (const t of a.tabs?.() || []) {
        out.push({
          group: 'Open terminals',
          title: t.name,
          sub: t.folder || 'Terminal session',
          badge: t.status,
          need: t.need,
          keywords: `terminal tab ${t.name} ${t.folder} ${t.status}`,
          go: () => a.openTab(t.id),
        });
      }
    }
    if (hasKey && !present) {
      act('New task', 'Start an AI tool or a shell in a folder', 'terminal start claude codex task', () => a.newTask());
      act('Tasks', 'What is to do, runs and is done', 'board queue overnight', () => a.openBoard());
    }
    if (!present) {
      act('Activity feed', 'What sessions did since you opened this page', 'feed log history flow', () => a.openFeed());
    }
    act('Focus timer', 'Start it, or see what is left', 'pomodoro timer sprint break', () => a.openFocus());
    if (!present) {
      act('Brief', 'What happened while you were away', 'summary recap', () => $('briefb')?.click());
      act('Work', 'Hours and requests for each project', 'work report invoice csv', () => $('workv')?.click());
      act('Usage', 'Limits of your plans, and tokens', 'tokens limits plan', () => $('use')?.click());
    }
    act('Sidebar', 'Show or hide the list at the left', 'side fold roster', () => a.toggleSide(), 'B');
    act('Walk', 'Stroll through the office yourself', 'avatar first person move', () => $('youb')?.click());
    act('Sound', 'On or off', 'audio mute ambience soundscape', () => $('sndq')?.click());
    act('Off duty', 'Music, radio, background sounds and games', 'fun rain cafe ambient', () => a.openFun());
    act('Names', 'Show or hide the names over people', 'tags labels hide', () => a.toggleTags(), 'H');
    act(present ? 'Stop presenting' : 'Presenting', 'Hides names of projects while others see your screen', 'privacy mask share screen', () => a.togglePresent());
    if (document.body.classList.contains('canlock')) {
      act('Lock the office', 'Until you type your password', 'security password', () => $('lockb')?.click(), 'Ctrl+Shift+L');
    }
    act('Keyboard shortcuts', 'All keys of the office', 'help keys hotkeys cheatsheet ?', () => a.openKeys(), '?');
    // 2b. 2-keystroke atmosphere & look controls
    const atmo = (title, sub, keywords, go, badge = 'Look') => out.push({ group: 'Look and sound', title, sub, badge, keywords: `${title} ${sub} ${keywords}`, go });
    atmo('Mood: Focus', 'Clear daylight', 'mood focus preset', () => document.querySelector('#moods [data-m="focus"]')?.click(), 'Mood');
    atmo('Mood: Cozy', 'A warm afternoon', 'mood cozy preset', () => document.querySelector('#moods [data-m="cozy"]')?.click(), 'Mood');
    atmo('Mood: Night', 'Evening light', 'mood night dark preset', () => document.querySelector('#moods [data-m="night"]')?.click(), 'Mood');
    atmo('Appearance: Light', 'Light panels', 'theme light appearance', () => document.querySelector('#yappear [data-a="light"]')?.click(), 'Theme');
    atmo('Appearance: Dark', 'Dark panels', 'theme dark appearance', () => document.querySelector('#yappear [data-a="dark"]')?.click(), 'Theme');
    atmo('Appearance: Match room', 'Dark panels when it’s evening in the office', 'theme match room appearance', () => document.querySelector('#yappear [data-a="room"]')?.click(), 'Theme');
    atmo('Weather: Clear', 'Sunshine', 'weather sun clear', () => document.querySelector('#picw [data-w="clear"]')?.click(), 'Weather');
    atmo('Weather: Overcast', 'Soft light', 'weather clouds overcast', () => document.querySelector('#picw [data-w="overcast"]')?.click(), 'Weather');
    atmo('Weather: Rain', 'Drops on the windows', 'weather rain storm', () => document.querySelector('#picw [data-w="rain"]')?.click(), 'Weather');
    atmo('Style: Studio HQ', 'Warm wood', 'style hq studio floor', () => document.querySelector('#picf [data-f="hq"]')?.click(), 'Style');
    atmo('Style: Robotics R&D', 'Cool light', 'style lab robotics floor', () => document.querySelector('#picf [data-f="lab"]')?.click(), 'Style');
    atmo('Style: Operations NOC', 'Dark, with bright screens', 'style noc operations dark floor', () => document.querySelector('#picf [data-f="noc"]')?.click(), 'Style');
    atmo('Sounds: Rainy desk', 'Rain and a soft keyboard', 'soundscape audio focus rain', () => document.querySelector('#mixpre [data-p="rain"]')?.click(), 'Audio');
    atmo('Sounds: Café', 'Voices, a little rain and keys', 'soundscape audio focus cafe', () => document.querySelector('#mixpre [data-p="cafe"]')?.click(), 'Audio');
    atmo('Sounds: Quiet', 'Background sounds off', 'soundscape audio off quiet mute', () => document.querySelector('#mixpre [data-p="off"]')?.click(), 'Audio');
    // 3. Pinned & recent folders (launch New Task directly in that folder)
    if (hasKey && !present) {
      const pins = a.pinnedFolders?.() || [];
      const rec = (a.recentFolders?.() || []).filter((p) => !pins.includes(p)).slice(0, 6);
      for (const p of pins) {
        const name = p === '~' ? 'Home' : p.split(/[\\/]/).filter(Boolean).pop() || p;
        out.push({
          group: 'Pinned folders',
          title: name,
          sub: p,
          badge: 'Pinned',
          keywords: `folder pin ${name} ${p}`,
          go: () => a.newTaskAt(p),
        });
      }
      for (const p of rec) {
        const name = p === '~' ? 'Home' : p.split(/[\\/]/).filter(Boolean).pop() || p;
        out.push({
          group: 'Recent folders',
          title: name,
          sub: p,
          badge: 'Folder',
          keywords: `folder recent ${name} ${p}`,
          go: () => a.newTaskAt(p),
        });
      }
    }
    // 4. Camera views
    const noCity = document.body.classList.contains('nocity');
    for (const [id, title, sub] of VIEWS_META) {
      if (id === 'outside' && noCity) continue;
      out.push({
        group: 'Views',
        title,
        sub,
        badge: 'View',
        keywords: `camera view room ${title} ${sub}`,
        go: () => a.view(id),
      });
    }
    // 5. Settings sections
    const sets = [
      ['setupb', 'Settings: Set up', 'AI tools, your phone and other computers', !present],
      ['yoursb', 'Settings: Office', 'Mood, light or dark, presenting, walls', true],
      ['termsetb', 'Settings: Terminal', 'Letters, colours and cursor', true],
      ['locksetb', 'Settings: Lock', 'Password, and when it locks by itself', true],
      ['alertsb', 'Settings: Alerts', 'What tells you something, and when it’s quiet', true],
      ['pic', 'Settings: Picture', 'Quality, weather and style', true],
      ['about', 'Settings: About', 'Version and credits', true],
    ];
    for (const [btnId, title, sub, allow] of sets) {
      if (!allow) continue;
      out.push({
        group: 'Settings',
        title,
        sub,
        badge: 'Settings',
        keywords: `settings preferences ${title} ${sub}`,
        go: () => $(btnId)?.click(),
      });
    }
    return out;
  }
  render() {
    const q = $('cmdi').value.trim(),
      list = $('cmdl'),
      all = this.build();
    let scored;
    if (!q) {
      scored = all;
    } else {
      scored = all
        .map((item) => {
          const s1 = fuzzyMatch(q, item.title);
          const s2 = fuzzyMatch(q, item.sub, false);
          const s3 = fuzzyMatch(q, item.keywords, false);
          const score = Math.max(s1 >= 0 ? s1 + 100 : -1, s2 >= 0 ? s2 + 20 : -1, s3);
          return score >= 0 ? { item, score } : null;
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.item);
    }
    this.items = scored;
    if (this.at >= scored.length) this.at = 0;
    list.replaceChildren();
    if (!scored.length) {
      list.append(el('p', 'cmdempty', `Nothing found for “${q}”.`));
      return;
    }
    let lastGroup = '';
    scored.forEach((item, i) => {
      if (!q && item.group !== lastGroup) {
        lastGroup = item.group;
        list.append(el('h3', 'cmdg', item.group));
      }
      const b = el('button', `cmditem${item.need ? ' need' : ''}${i === this.at ? ' on' : ''}`);
      b.type = 'button';
      b.dataset.idx = String(i);
      const main = el('span', 'cmdm');
      main.append(el('b', '', item.title));
      if (item.sub) main.append(el('small', '', item.sub));
      b.append(main);
      if (item.badge) b.append(el('em', '', item.badge));
      b.onmouseenter = () => this.move(i, false);
      b.onclick = () => this.run(i);
      list.append(b);
    });
  }
  move(idx, scroll = true) {
    this.at = idx;
    const list = $('cmdl');
    for (const b of list.querySelectorAll('.cmditem')) {
      const on = +b.dataset.idx === idx;
      b.classList.toggle('on', on);
      if (on && scroll) b.scrollIntoView({ block: 'nearest' });
    }
  }
  run(idx) {
    const item = this.items[idx];
    if (!item) return;
    $('cmdp').close();
    item.go?.();
  }
}
