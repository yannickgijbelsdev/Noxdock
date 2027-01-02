// The radio under Off duty. One station with free music comes along, and you can add the address of another. It plays only after a
// click. Stations that haven't said that others may play them are links to their own pages: see docs/DECISIONS.md.
const $ = (i) => document.getElementById(i);
export const FREE = { name: 'TheRadio.CC', url: 'https://mp3.theradio.cc/' };
export const MALAYSIA = [
  ['RTM, all stations', 'https://radio.rtm.gov.my/'],
  ['BFM 89.9', 'https://www.bfm.my/'],
  ['Sinar', 'https://sinar.my/'],
  ['Era', 'https://era.je/'],
  ['Hitz', 'https://hitz.com.my/'],
  ['MY FM', 'https://my.com.my/'],
  ['Raaga', 'https://raaga.my/'],
  ['988', 'https://www.988.com.my/'],
  ['Suria', 'https://suria.my/'],
  ['Hot FM', 'https://hotfm.audio/'],
  ['IKIM', 'https://ikimhub.my/'],
];
/** An address to play, or ''. */
export const address = (t) => {
  const s = String(t || '').trim();
  return s.length <= 500 && /^https?:\/\//i.test(s) && URL.canParse(s) ? s : '';
};
export class Radio {
  /** page: { key(), set: the choices of Off duty, save(), sound, show() } */
  constructor(page) {
    this.page = page;
    this.on = '';
    const a = (this.a = new Audio());
    a.preload = 'none';
    a.onplaying = () => this.on && this.say(`${this.name} is playing.`);
    a.onwaiting = () => this.on && this.say('Loading…');
    a.onerror = a.onended = () => this.on && this.stop('The station stopped. Press Play to try again.');
    page.set.radio = address(page.set.radio);
    $('radw').value = page.set.radio ? 'own' : 'free';
    $('rada').value = page.set.radio;
    $('radw').onchange = () => (this.stop(), this.draw());
    $('radf').onsubmit = (e) => (e.preventDefault(), this.on ? this.stop() : this.play());
    $('radl').replaceChildren(...MALAYSIA.map(([name, href]) => Object.assign(document.createElement('a'), { href, textContent: name, target: '_blank', rel: 'noopener noreferrer' })));
    this.draw();
  }
  say(t) {
    $('radn').textContent = t;
  }
  volume(v) {
    this.a.volume = v;
  }
  async play() {
    const own = $('radw').value === 'own',
      url = own ? address($('rada').value) : FREE.url;
    if (!url) return this.say('Paste the address of a stream. It starts with https:// or http://.');
    if (!this.page.key()) return this.say('The radio plays only in the office’s own window.');
    if (own) (this.page.set.radio = url), this.page.save();
    this.name = own ? new URL(url).hostname : FREE.name;
    const turn = (this.on = {});
    this.draw();
    this.say('Connecting…');
    let j;
    try {
      const r = await fetch('api/setup/radio', { method: 'POST', headers: { 'content-type': 'application/json', 'x-office-key': this.page.key() }, body: JSON.stringify({ url }) });
      j = await r.json();
    } catch {
      j = { error: 'The office program isn’t running. Open the office again.' };
    }
    if (this.on !== turn) return;
    if (!j.id) return this.stop(j.error || 'That didn’t work.');
    this.page.start(); // sound goes on, and the record player makes room
    this.a.src = `api/radio/${j.id}`;
    this.a.play().catch((e) => this.on === turn && e.name !== 'AbortError' && this.stop('Your browser can’t play this station.'));
  }
  stop(why = '') {
    const was = this.on;
    this.on = '';
    if (was) {
      this.a.removeAttribute('src');
      this.a.load();
      this.page.stopped();
    }
    this.say(why);
    this.draw();
  }
  draw() {
    const own = $('radw').value === 'own';
    $('rada').hidden = !own;
    $('radfree').hidden = own;
    $('radp').textContent = this.on ? 'Stop' : 'Play';
  }
}
