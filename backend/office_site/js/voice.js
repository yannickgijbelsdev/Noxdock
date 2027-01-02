// Speaking instead of typing. Off until you switch it on. What you say becomes text in the field, and nothing is sent until you press
// the button there yourself. The browser turns speech into text: on this computer if it can, otherwise with a service of its maker.
const $ = (i) => document.getElementById(i),
  KEY = 'agent-office.voice',
  API = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3.500" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v2.500"/></svg>';
/** 'here': on this computer. 'get': it could be after a download. 'away': through the browser's maker. '': not at all. */
export async function where(lang = navigator.language) {
  const R = API();
  if (!R) return '';
  try {
    const s = await R.available({ langs: [lang], processLocally: true });
    return s === 'available' ? 'here' : ['downloadable', 'downloading'].includes(s) ? 'get' : 'away';
  } catch {
    return 'away'; // older browsers only have their maker's service
  }
}
/** Puts words where the cursor is, with a space where one is missing. */
export const insert = (text, from, to, words) => {
  const a = text.slice(0, from),
    b = text.slice(to),
    w = words.trim(),
    left = a + (a && !/\s$/.test(a) ? ' ' : '') + w;
  return { text: left + (b && !/^[\s.,!?]/.test(b) ? ' ' : '') + b, at: left.length };
};
export class Voice {
  /** page: { say }. fields: the text fields that get a button. */
  constructor(page, fields) {
    this.page = page;
    let on = '';
    try {
      on = localStorage.getItem(KEY) || '';
    } catch {
      // off then
    }
    this.mode = ['here', 'away'].includes(on) ? on : ''; // what you agreed to
    this.buttons = fields.map((f) => this.button($(f)));
    $('yvoice').onchange = (e) => this.set(e.target.checked);
    $('yvoiceg').onclick = () => this.get();
    $('yoursb').addEventListener('click', () => this.draw());
    this.draw();
  }
  button(field) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mic';
    b.innerHTML = ICON;
    b.onclick = () => (this.field === field ? this.stop() : this.start(field, b));
    field.after(b);
    this.name(b, false);
    return b;
  }
  name(b, on) {
    b.setAttribute('aria-pressed', on);
    b.title = on ? 'Stop listening' : 'Speak';
    b.setAttribute('aria-label', b.title);
  }
  keep(mode) {
    this.mode = mode;
    try {
      mode ? localStorage.setItem(KEY, mode) : localStorage.removeItem(KEY);
    } catch {
      // it lasts until the page closes
    }
    this.draw();
  }
  async set(on) {
    if (!on) {
      this.stop();
      return this.keep('');
    }
    const w = await where();
    this.keep(w === 'here' ? 'here' : w ? 'away' : '');
  }
  /** The browser fetches what it needs to understand you on this computer. */
  async get() {
    const b = $('yvoiceg');
    b.disabled = true;
    b.textContent = 'Getting it…';
    const ok = await API().install({ langs: [navigator.language], processLocally: true }).catch(() => false);
    b.disabled = false;
    b.textContent = 'Understand me on this computer';
    if (!ok) return this.page.say('The browser couldn’t get it.');
    this.keep('here');
  }
  /** The browser is asked only once this is on: some small ones break on the question alone. */
  async draw() {
    const w = !API() ? '' : this.mode ? await where() : 'ask';
    $('yvoice').disabled = !w;
    $('yvoice').checked = !!this.mode;
    $('yvoicen').textContent = !w
      ? 'This browser can’t do it. Chrome and Edge can'
      : w === 'here'
        ? 'A microphone beside the text fields. What you say stays on this computer'
        : w === 'ask'
        ? 'A microphone beside the text fields. Switch it on to see whether your browser can do it on this computer'
        : 'A microphone beside the text fields. Your browser sends what you say to its maker, Google or Microsoft, to turn it into text';
    $('yvoiceg').hidden = w !== 'get';
    for (const b of this.buttons) b.hidden = !this.mode || !w;
  }
  async start(field, b) {
    this.stop();
    const local = (await where()) === 'here';
    // you agreed to one that stays here. Another one needs a new yes
    if (this.mode === 'here' && !local) {
      this.keep('');
      return this.page.say('Speech can’t be understood on this computer any more. Look under Settings, Office.', 8000);
    }
    const r = new (API())();
    r.lang = navigator.language;
    r.interimResults = false;
    r.continuous = true;
    if (local) r.processLocally = true;
    r.onresult = (e) => {
      if (this.now !== r) return;
      for (let i = e.resultIndex; i < e.results.length; i++)
        if (e.results[i].isFinal) {
          const x = insert(field.value, field.selectionStart, field.selectionEnd, e.results[i][0].transcript);
          field.value = x.text;
          field.setSelectionRange(x.at, x.at);
          field.dispatchEvent(new Event('input', { bubbles: true }));
        }
    };
    r.onerror = (e) => {
      const t = { 'not-allowed': 'The browser doesn’t allow the microphone here.', 'audio-capture': 'There’s no microphone.', network: 'The browser couldn’t reach its speech service.', 'language-not-supported': 'The browser doesn’t understand your language.' }[e.error];
      if (t) this.page.say(t);
    };
    r.onend = () => this.now === r && this.stop();
    this.now = r;
    this.field = field;
    this.b = b;
    this.name(b, true);
    // it never listens longer than you can see it
    this.see = setInterval(() => (!field.checkVisibility() || document.hidden) && this.stop(), 500);
    try {
      r.start();
    } catch {
      this.stop();
    }
  }
  stop() {
    const r = this.now;
    if (!r) return;
    clearInterval(this.see);
    this.name(this.b, false);
    this.now = this.field = this.b = null;
    r.onend = null;
    r.stop();
  }
}
