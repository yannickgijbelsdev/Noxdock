// Noxdock: the figure you dress. The window with the choices is Noxdock's own (OfficeLook.js); this shows what you choose, on a person who
// stands in the office, and takes the small picture for the lists. Written for Noxdock.
import { Person } from './people.js';
import { lookId } from './cast.js';

const SPOT = [16.4, -5.5, 0.1]; // x, z and the way it looks
export class Dresser {
  /** page: { lib, sim, room, camera, goal, renderer, composer } as functions or things of main.js */
  constructor(page) {
    this.page = page;
    this.p = null;
    this.id = '';
    this.on = false;
    this.d = 3;
    this.y = 0.95;
  }
  /** m: { look, close, right, bottom, photo }. Without a look it ends. */
  show(m) {
    if (!m.look) return this.end();
    if (!this.on) {
      this.on = true;
      this.az = this.page.goal.az;
      document.exitPointerLock?.();
      document.body.classList.add('dressing');
    }
    this.close = !!m.close;
    this.room = [Number(m.right) || 0, Number(m.bottom) || 0];
    const id = lookId({ look: { ...m.look, face: undefined } });
    if (!id) return;
    this.want = id;
    const { lib } = this.page;
    lib().load(id).then((ok) => {
      if (!this.on || this.want !== id) return;
      if (!ok) return window.noxdock.tell({ t: 'dressed', ok: false });
      const S = this.page.sim();
      if (this.p && !this.p.can(id)) this.gone();
      if (!this.p) {
        this.p = new Person(lib(), id, S.scene, S.R.probes);
        this.p.pos.set(SPOT[0], 0, SPOT[1]);
        this.p.setYaw(SPOT[2]);
        this.p.play('idle', { fade: 0 });
      } else if (this.id !== id) this.p.wear(id);
      this.id = id;
      this.p.update(0.001);
      window.noxdock.tell({ t: 'dressed', ok: true, photo: m.photo ? this.photo() : undefined });
    });
  }
  gone() {
    const p = this.p;
    if (!p) return;
    p.hook = null;
    p.root.removeFromParent();
    p.mixer.stopAllAction();
    p.bare();
    for (const m of p.meshes) m.material.dispose();
    this.p = null;
    this.id = '';
  }
  end() {
    if (!this.on) return;
    this.on = false;
    this.gone();
    const { camera, goal } = this.page;
    camera.clearViewOffset();
    goal.az = this.az;
    document.body.classList.remove('dressing');
  }
  update(dt) {
    if (!this.p) return;
    this.p.update(dt);
    this.p.post(dt, true);
    this.p.light();
  }
  /** The camera while you dress somebody. Dragging turns it around the person. */
  camera(dt) {
    if (!this.on) return false;
    const { camera, goal } = this.page,
      k = 1 - Math.exp(-dt * 7),
      [w, h] = [innerWidth, innerHeight],
      free = [Math.max(0.3, 1 - this.room[0] / w), Math.max(0.3, 1 - this.room[1] / h)],
      fit = Math.max(1, (0.62 * free[1]) / ((w / h) * free[0])) / free[1],
      tall = this.p?.B.Head ? this.p.B.Head.getWorldPosition(camera.position.clone()).y : 1.62;
    this.d += ((this.close ? 0.95 : 3.5) * Math.min(1.9, fit) - this.d) * k;
    this.y += ((this.close ? tall + 0.05 : 0.93) - this.y) * k;
    const az = SPOT[2] + (goal.az - this.az);
    camera.position.set(SPOT[0] + Math.sin(az) * this.d, this.y + this.d * 0.05, SPOT[1] + Math.cos(az) * this.d);
    camera.lookAt(SPOT[0], this.y, SPOT[1]);
    camera.setViewOffset(w, h, this.room[0] / 2, this.room[1] / 2, w, h);
    camera.updateMatrixWorld();
    return true;
  }
  /** A small picture of the face, as a data address. */
  photo() {
    try {
      const { camera, composer, renderer } = this.page,
        at = camera.position.clone(),
        q = camera.quaternion.clone(),
        fov = camera.fov,
        c = document.createElement('canvas');
      this.p.light();
      this.p.root.updateMatrixWorld(true);
      const head = this.p.B.Head.getWorldPosition(camera.position.clone());
      head.y += 0.055;
      camera.clearViewOffset();
      camera.fov = 20;
      camera.updateProjectionMatrix();
      camera.position.set(head.x + Math.sin(SPOT[2] + 0.25) * 1.25, head.y + 0.03, head.z + Math.cos(SPOT[2] + 0.25) * 1.25);
      camera.lookAt(head);
      camera.updateMatrixWorld();
      composer().render(0);
      const v = renderer().domElement,
        s = Math.min(v.width, v.height) * 0.9;
      c.width = c.height = 96;
      c.getContext('2d').drawImage(v, (v.width - s) / 2, (v.height - s) / 2, s, s, 0, 0, 96, 96);
      camera.fov = fov;
      camera.position.copy(at);
      camera.quaternion.copy(q);
      camera.updateProjectionMatrix();
      this.camera(0);
      composer().render(0);
      return c.toDataURL('image/webp', 0.82);
    } catch {
      return undefined; // then the lists show the face of the person it was made from
    }
  }
}
