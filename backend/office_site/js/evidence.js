// A picture explicitly shared on a live session's desk. Only decoded pixels in this page, never a file name, call or event.
// 4K and long page screenshots fit without unbounded decoded or GPU allocations.
export const FILE_LIMIT = 12 * 1024 * 1024, SIDE_LIMIT = 16384, PIXEL_LIMIT = 16e6, TOTAL_LIMIT = 24e6, RECONNECT_MS = 10000;
const within = (w, h) => Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= SIDE_LIMIT && h <= SIDE_LIMIT && w * h <= PIXEL_LIMIT;

/** Check PNG/JPEG dimensions before asking the browser to decode, not an unbounded image or SVG. */
export function imageBounds(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 33 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a && v.getUint32(8) === 13 && v.getUint32(12) === 0x49484452)
    return { width: v.getUint32(16), height: v.getUint32(20), type: 'image/png' };
  if (bytes.length < 4 || v.getUint16(0) !== 0xffd8) return null;
  for (let i = 2; i < bytes.length; ) {
    if (bytes[i++] !== 0xff) return null;
    while (bytes[i] === 0xff) i++;
    const m = bytes[i++];
    if (m === 0xd9 || m === 0xda || i + 2 > bytes.length) return null;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue;
    const n = v.getUint16(i);
    if (n < 2 || i + n > bytes.length) return null;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(m) && n >= 8)
      return { width: v.getUint16(i + 5), height: v.getUint16(i + 3), type: 'image/jpeg' };
    i += n;
  }
  return null;
}
const same = (x, y) => !!x && !!y && x.id === y.id && x.first === y.first && x.desk === y.desk && x.key === y.key;
const released = 'This session or desk has changed. Choose it again.';

/** locate(a) gives the current, authorized local session and its reserved desk; never trust a stale file picker. */
export class EvidenceStore {
  #items = new Map();
  #ticket = 0;
  #busy = false;
  #deadline = null;
  #timer = null;
  constructor(locate, changed = () => {}, decode = (f) => createImageBitmap(f)) {
    this.locate = locate;
    this.changed = changed;
    this.decode = decode;
  }
  get suspended() {
    return this.#deadline !== null;
  }
  get(a) {
    if (this.suspended) return null;
    const r = this.#items.get(a);
    return r && same(r.where, this.locate(a)) ? r : null;
  }
  cancel() { this.#ticket++; }
  /** A broken link hides pictures at once; a reconnect never extends this grace period. */
  suspend() {
    if (this.suspended) return;
    this.cancel();
    this.#deadline = Date.now() + RECONNECT_MS;
    this.#timer = setTimeout(() => this.all(), RECONNECT_MS);
    this.changed();
  }
  #stopTimer() {
    clearTimeout(this.#timer);
    this.#timer = null;
    this.#deadline = null;
  }
  /** Called only after a fresh feed and a successful check of the same local control key. */
  resume() {
    if (!this.suspended) return;
    if (Date.now() >= this.#deadline) return this.all();
    this.#stopTimer();
    this.prune();
    this.changed();
  }
  clear(a) {
    const r = this.#items.get(a);
    if (!r) return;
    this.#items.delete(a);
    r.image.close();
    this.changed();
  }
  all() {
    this.cancel();
    const had = this.#items.size || this.suspended;
    this.#stopTimer();
    for (const r of this.#items.values()) r.image.close();
    this.#items.clear();
    if (had) this.changed();
  }
  prune() {
    if (this.suspended) {
      if (Date.now() >= this.#deadline) this.all();
      return;
    }
    for (const [a, r] of this.#items) if (!same(r.where, this.locate(a))) this.clear(a);
  }
  async put(a, file, label) {
    if (this.#busy) throw Error('Wait for the other picture to finish.');
    const where = this.locate(a), ticket = ++this.#ticket;
    if (this.suspended || !where) throw Error(released);
    label = String(label).trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!label) throw Error('Give the picture a short label.');
    if (!file || file.size <= 0 || file.size > FILE_LIMIT) throw Error('Choose a PNG or JPEG no larger than 12 MiB.');
    this.#busy = true;
    let image;
    const still = () => ticket === this.#ticket && same(where, this.locate(a));
    const total = () => [...this.#items.entries()].reduce((n, [owner, r]) => n + (owner === a ? 0 : r.image.width * r.image.height), 0);
    try {
      const b = imageBounds(new Uint8Array(await file.arrayBuffer()));
      if (!b || (file.type && file.type !== b.type)) throw Error('Choose a PNG or JPEG picture.');
      if (!within(b.width, b.height)) throw Error('Use a picture up to 16384 pixels on either side and 16 megapixels.');
      if (total() + b.width * b.height > TOTAL_LIMIT) throw Error('Remove another shared picture first.');
      if (!still()) throw Error(released);
      try {
        image = await this.decode(file);
      } catch {
        throw Error('The browser could not open that picture.');
      }
      if (!within(image.width, image.height) || total() + image.width * image.height > TOTAL_LIMIT) throw Error('That picture is too large.');
      if (!still()) throw Error(released);
      this.#items.get(a)?.image.close(); // keep the old picture until the new one is ready
      this.#items.set(a, { where, image, label, at: Date.now() });
      image = null;
      this.changed();
    } finally {
      image?.close();
      this.#busy = false;
    }
  }
}

/** The session card and the same kind of window used elsewhere in the office. No image URL or stored form data. */
export class EvidencePanel {
  constructor(locate, changed) {
    this.store = new EvidenceStore(locate, () => {
      this.card(this.a);
      changed();
    });
    this.locate = (a) => this.store.suspended ? null : locate(a);
    this.$ = (id) => document.getElementById(id);
    const $ = this.$;
    $('evattach').onclick = () => this.open(true);
    $('evview').onclick = () => this.open(false);
    $('evclear').onclick = () => this.store.clear(this.a);
    $('evclose').onclick = () => this.close();
    $('evdialog').addEventListener('cancel', () => this.reset());
    $('evdialog').addEventListener('close', () => { if (!$('evdialog').open) this.reset(); });
    $('evform').onsubmit = async (e) => {
      e.preventDefault();
      if (!this.pick || !$('evdialog').open || this.pick !== this.a || !$('evfile').files[0]) return;
      const a = this.pick, f = $('evfile').files[0], label = $('evlabel').value, version = this.version;
      $('evfile').value = '';
      $('evsubmit').disabled = true;
      $('evsaid').textContent = 'Opening the picture…';
      try {
        await this.store.put(a, f, label);
        if (version === this.version && this.pick === a && $('evdialog').open) this.close();
      } catch (err) {
        if (version === this.version && this.pick === a && $('evdialog').open) $('evsaid').textContent = err.message;
      } finally {
        if (version === this.version) $('evsubmit').disabled = false;
      }
    };
    addEventListener('pagehide', () => this.clear());
  }
  card(a) {
    if (a !== this.a && this.pick) this.close();
    this.a = a;
    const $ = this.$, may = !!this.locate(a), item = may && this.store.get(a);
    $('evidence').hidden = !may;
    $('evattach').textContent = item ? 'Replace image' : 'Share an image';
    $('evview').hidden = $('evclear').hidden = !item;
    if ((!may || (!$('evpicture').hidden && !item)) && this.pick) this.close();
  }
  refresh() {
    this.store.prune();
    this.card(this.a);
  }
  suspend() {
    this.close();
    this.store.suspend();
    this.card(this.a);
  }
  resume() {
    this.store.resume();
    this.card(this.a);
  }
  clear() {
    this.close();
    this.store.all();
    this.card(null);
  }
  reset() {
    const $ = this.$, canvas = $('evcanvas');
    this.version = (this.version || 0) + 1;
    this.pick = null;
    this.store.cancel();
    $('evfile').value = $('evlabel').value = $('evsaid').textContent = $('evcaption').textContent = '';
    $('evsubmit').disabled = false;
    canvas.width = canvas.height = 0;
    for (const tile of $('evpicture').querySelectorAll('.evtile')) {
      tile.width = tile.height = 0;
      tile.remove();
    } // release all preview copies
  }
  close() {
    this.reset();
    if (this.$('evdialog').open) this.$('evdialog').close();
  }
  open(attach) {
    if (!this.locate(this.a)) return;
    const $ = this.$, r = this.store.get(this.a);
    if (!attach && !r) return;
    this.reset();
    this.pick = this.a;
    $('evform').hidden = !attach;
    $('evpicture').hidden = attach;
    if (!attach) {
      // Keep the original bitmap local; split tall views into bounded canvases instead of
      // allocating a huge single canvas (or a full-size monitor texture).
      const scale = Math.min(1, 4096 / r.image.width),
        w = Math.max(1, Math.floor(r.image.width * scale)),
        h = Math.max(1, Math.floor(r.image.height * scale)),
        maxH = Math.min(4096, Math.floor(8.5e6 / w));
      for (let y = 0; y < h; y += maxH) {
        const c = y === 0 ? $('evcanvas') : document.createElement('canvas');
        if (y) {
          c.className = 'evtile';
          c.setAttribute('aria-hidden', 'true');
          $('evpicture').append(c);
        }
        c.width = w;
        c.height = Math.min(maxH, h - y);
        c.getContext('2d').drawImage(r.image, 0, y * r.image.height / h, r.image.width, c.height * r.image.height / h, 0, 0, w, c.height);
      }
      $('evcaption').textContent = r.label + ' · Shared at ' + new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    $('evdialog').showModal();
  }
}
