import { call, pretendWith, PREVIEW } from './office.js';
import { Orders } from './orders.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { LightPass, MotionPass } from './fx.js';
import { Air } from './air.js';
import { U } from './core.js';
import { loadRoom } from './room.js';
import { Staff } from './ground.js';
import { closed } from './hours.js';
import { loadPeople, addClips, lendClips, damp, wrap } from './people.js';
import { STATE } from './sim.js';
import { Live } from './live.js';
import { GROUND } from './street.js';
import { Floors } from './floors.js';
import { Lift, STOPS } from './lift.js';
import { on as mapOf } from './nav.js';
import { view as level, shown } from './plan.js';
import { officeFeed, hasFeed } from './feed.js';
import { DemoOffice } from './demo.js';
import { Screens } from './screens.js';
import { Falling } from './falling.js';
import { EvidencePanel } from './evidence.js';
import { free } from './nav.js';
import { PEOPLE, cast, face, keyOf, lookId, known as isLook } from './cast.js';
import { sexOf } from './look.js';
import { Dresser } from './dress.js';
import { Who } from './who.js';
import { startWork, openWork } from './work.js';
import { startCosts } from './costs.js';
import { Setup } from './setup.js';
import { Terminal } from './terminal.js';
import { kinds, rows, sum } from './team.js';
import { Looked } from './turn.js';
import { Teams } from './teamsign.js';
import { TermSettings } from './termset.js';
import { Lock } from './lock.js';
import { Session } from './session.js';
import { Board } from './board.js';
import { Plugins } from './plugins.js';
import { Voice } from './voice.js';
import { startWindows } from './windows.js';
import { Opening } from './opening.js';
import { startMachine } from './machine.js';
import { startClock } from './clock.js';
import { startSide, startEdge } from './side.js';
import { Palette } from './palette.js';
import { ActivityFeed, formatDuration } from './activity.js';
import { FocusSprint } from './focus.js';
import { startUpdates } from './update.js';
import { startPulls } from './pulls.js';
import { Brief } from './brief.js';
import { Replay } from './replay.js';
import { Yours, ITEMS } from './yours.js';
import { Alerts } from './alerts.js';
import { Control } from './control.js';
import { You } from './you.js';
import { pace, HALF } from './pace.js';
import { startUsage, tokensOf, short } from './usage.js';
import { Things, HIFI } from './fun/things.js';
import { Fun } from './fun/fun.js';
import { FunUI } from './fun/ui.js';
import { Sound } from './fun/sound.js';
import { getPack, again } from './core.js';
import { Body } from './robot/body.js';
import { Gear } from './robot/gear.js';
import { Coffee } from './robot/coffee.js';
import { Tray } from './robot/tray.js';
import { roleName } from './roles.js';

const $ = (i) => document.getElementById(i),
  T = window.__test || {},
  calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TOTAL = +document.body.dataset.bytes;
const intro = new Opening();
let got = 0;
const progress = (n) => {
  got += n;
  if (got > TOTAL * 0.4) intro.step(1);
};

// ---------------------------------------------------------------- renderer
const canvas = $('view');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  failed('This browser could not start 3D graphics. Turn on hardware acceleration, or open the page in Chrome, Edge or Firefox on a computer.');
  throw e;
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap; // core.js makes the shadows soft, and fx.js needs to read the plain depth
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.NoToneMapping;
renderer.info.autoReset = false;
const scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(50, 1, 0.06, 330);
scene.background = new THREE.Color(0.62, 0.62, 0.6);
const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: T.samples ?? 4 }),
);
composer.addPass(new RenderPass(scene, camera));
// soft contact shadows where people, chairs and small things touch; only at full quality and inside the room
const AO = T.ao ?? 0.5,
  ao = new GTAOPass(scene, camera, 256, 256);
ao.updateGtaoMaterial({
  radius: 0.22,
  distanceExponent: 1.4,
  thickness: 0.6,
  scale: 1.15,
  samples: 14,
  distanceFallOff: 0.6,
  screenSpaceRadius: false,
});
ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1.4, rings: 2, samples: 14 });
ao.blendIntensity = 0.72;
ao.enabled = false;
{
  // at half size: these shadows are soft anyway, and at full size they took almost half of the time for a picture
  const set = ao.setSize.bind(ao);
  ao.setSize = (w, h) => set(Math.ceil(w * AO), Math.ceil(h * AO));
}
composer.addPass(ao);
{
  const draw = ao.render.bind(ao);
  ao.render = (...x) => {
    const off = [];
    const hide = (o) => {
      if (o?.visible) {
        o.visible = false;
        off.push(o);
      }
    };
    room.panes.forEach(hide);
    hide(room.view);
    hide(room.country.group);
    hide(sim.blob);
    hide(ring);
    hide(needRing);
    caps.forEach(hide);
    room.thin.forEach(hide);
    air.all.forEach(hide);
    gear?.micro?.forEach(hide);
    for (const a of sim.agents) for (const m of a.p.meshes) if (m.material.alphaTest) hide(m);
    draw(...x);
    off.forEach((o) => {
      o.visible = true;
    });
  };
}
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.05, 0.55, 1.6);
{
  // a glint on metal can be thousands of times brighter than a lamp in one single pixel. It must not glow like one
  const m = bloom.materialHighPassFilter;
  m.fragmentShader = m.fragmentShader.replace('texture2D( tDiffuse, vUv );', 'min( texture2D( tDiffuse, vUv ), vec4( 24.0 ) );');
}
composer.addPass(bloom);
const grade = new ShaderPass(
  new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      toneMappingExposure: { value: 1.2 },
      time: { value: 0 },
      asp: { value: 1 },
      day: { value: 1 },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float time,asp,day; varying vec2 vUv;
    #include <tonemapping_pars_fragment>
    float h(vec2 p){ p=fract(p*vec2(443.897,441.423)); p+=dot(p,p.yx+19.19); return fract((p.x+p.y)*p.x); }
    void main(){ vec3 c=texture2D(tDiffuse,vUv).rgb; vec2 d=(vUv-.5)*vec2(min(asp,1.6),1.); c*=1.-dot(d,d)*.34; c=AgXToneMapping(max(c,0.));
      c=clamp(c,0.,1.); float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.16); c=pow(max(c,0.),vec3(1.13))*1.07;
      // shadows a little cooler, lights a little warmer; after dark more of both
      float sh=1.-smoothstep(0.,.45,l), hi=smoothstep(.35,.95,l), k=mix(1.6,1.,day); c+=vec3(-.006,.0005,.010)*sh*k*min(1.,l*9.)+vec3(.014,.004,-.014)*hi*k; c=max(c,0.);
      c=mix(c*12.92, 1.055*pow(max(c,vec3(.0031308)),vec3(1./2.4))-.055, step(.0031308,c)); c+=(h(vUv*vec2(1920.,1080.)+fract(time)*61.)-.5)*mix(.024,.012,smoothstep(.05,.8,l)); gl_FragColor=vec4(c,1.); }`,
    toneMapped: false,
  }),
);
grade.renderToScreen = true;
composer.addPass(grade);

// ---------------------------------------------------------------- quality: defaults to Light, steps down in Automatic only if frames are slow
const Q = { level: T.q ?? 1, auto: false, res: 1, mirror: true, fx: true };
let staff = null; // the people on the ground floor (ground.js)
/** What the person chose under Picture. */
const LOOK = {
  quality: 'light',
  shafts: true,
  mirrors: true,
  motion: true,
  air: true,
  soft: true,
  drops: true,
  tags: true,
  ambience: true,
  weather: 'clear',
  theme: 'hq',
  realtime: true,
  director: false,
  outside: true, // the city, the street and the terrace. Off, they aren't made at all, which saves memory and graphics
  brand: '',
};
try {
  Object.assign(LOOK, JSON.parse(localStorage.getItem('agent-office.picture')));
} catch {
  // private windows may refuse storage
}
Object.defineProperty(LOOK, 'weather', { get: () => ((w) => (w.rain > 0 ? 'rain' : w.cloud > 0.4 || w.fog ? 'overcast' : 'clear'))(skyNow()), set() {}, enumerable: true }); // Noxdock: the weather of your own town
Object.defineProperty(LOOK, 'realtime', { get: () => true, set() {}, enumerable: true }); // Noxdock: always as light as it is outside, nobody chooses
const mir = new THREE.WebGLRenderTarget(8, 8, {
  type: THREE.HalfFloatType,
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
});
U.tMir.value = mir.texture;
let you = null; // your own character, see you.js
function size() {
  const cap = [0, 1.0, 1.5, 2.0][Q.level];
  if (air) air.h.value = innerHeight * Q.res * (T.dpr ?? Math.min(devicePixelRatio || 1, cap));
  const w = innerWidth,
    h = innerHeight;
  const pr = (T.dpr ?? Math.min(devicePixelRatio || 1, cap)) * Q.res,
    wantS = T.samples ?? [0, 0, 2, 4][Q.level];
  if (composer.renderTarget1.samples !== wantS) {
    composer.renderTarget1.samples = composer.renderTarget2.samples = wantS;
    composer.renderTarget1.dispose();
    composer.renderTarget2.dispose();
  }
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.fov = you?.first ? (w < h ? 78 : 66) : w < h ? 68 : 50;
  camera.updateProjectionMatrix();
  grade.uniforms.asp.value = w / h;
  // the floor blurs what it mirrors over 30 pixels, so a small picture is enough
  const maxMir = Q.level > 2 ? 640 : 512,
    s = Math.min(1, maxMir / Math.max(1, w * pr));
  mir.setSize(Math.max(4, Math.round(w * pr * s)), Math.max(4, Math.round(h * pr * s)));
  Q.mirror = Q.level > 1;
  bloom.enabled = Q.level > 1;
  U.uSoft.value = Q.level > 2 && LOOK.soft ? 1 : 0;
  U.uMirLod.value = 5.0 + Math.log2(Math.max(0.4, mir.width / 1024));
}
addEventListener('resize', size);

// ---------------------------------------------------------------- camera: goals set by input, eased every frame
const cam = { t: new THREE.Vector3(8.2, 1.15, -5.6), az: 0.95, po: 1.36, d: 6.2, k: 3 },
  goal = { t: new THREE.Vector3(8.2, 1.15, -5.6), az: 0.95, po: 1.36, d: 6.2 };
let follow = null,
  tour = 0;
// eye and target in floor-plan metres (x, height, y)
const VIEWS = {
  overview: { e: [10.9, 17.6, -11], t: [10.9, 0, 5.1] },
  desks: { e: [16.5, 1.8, 5.75], t: [9.6, 0.95, 3.5] },
  meeting: { e: [5.0, 1.72, 7.0], t: [2.7, 1.1, 9.5] },
  kitchen: { e: [11.9, 1.75, 7.2], t: [8.1, 1.05, 10.1] },
  lounge: { e: [6.7, 1.6, 4.9], t: [2.1, 0.72, 2.4] },
  board: { e: [13.0, 1.72, 6.75], t: [17.6, 1.35, 7.9] },
  robots: { e: [8.35, 1.62, 7.35], t: [5.75, 1.22, 8.75] },
  ground: { e: [16.2, -2.55, 1.3], t: [7.4, -3.25, 4.6] },
  lobby: { e: [18.35, 1.66, 5.05], t: [20.35, 1.2, 7.3] },
  lab: { e: [18.42, 1.78, 0.62], t: [20.95, 1.12, 3.6] },
  bench: { e: [19.25, 1.62, 3.0], t: [19.7, 1.1, 4.05] },
  probe: { e: [19.5, 1.7, 0.62], t: [20.3, 1.15, 1.75] },
  hood: { e: [19.3, 1.7, 2.6], t: [22.2, 1.15, 3.4] },
  fleet: { e: [7.35, 1.5, 8.15], t: [5.7, 1.45, 8.15] },
  outside: { e: [-1, -2.2, -16.5], t: [12.6, -0.9, -1] },
  cctv: { e: [17.45, 3.05, 10.45], t: [9.0, 0.92, 3.3] },
  // Noxdock: the storeys above, see floors.js
  second: { e: [16.5, 1.8, 5.75], t: [9.6, 0.95, 3.5], f: 2 },
  restaurant: { e: [16.6, 1.85, 6.1], t: [9.2, 0.95, 4.3], f: 3 },
  // on the storey you are on (f: 0). box: where the camera may be there
  lift: { e: [18.42, 1.68, 9.28], t: [19.42, 1.32, 8.42], f: 0, box: [[18.38, 0.3, -9.32], [19.52, 2.25, -8.0]] },
  stairs: { e: [20.05, 2.05, 8.2], t: [21.0, 1.25, 9.65], f: 0, box: [[19.84, 0.3, -11.4], [22.1, 3.3, -8.18]] },
  hall: { e: [18.7, -2.55, 4.3], t: [19.25, -2.95, 7.7] },
};
/** Noxdock: looks at another storey. A short dark moment, like going down to the street. */
function toFloor(n) {
  if (n === level.n) return;
  level.n = n;
  if (!level.out) relevel();
}
function relevel() {
  floors.show();
  mapOf(shown());
  scr?.redrawAll(sim);
  things.light();
  for (const q of sim.seats) q.lit = 0;
  envDirty = 1;
  reflect.ready = false;
  renderer.shadowMap.needsUpdate = true;
  if (!quiet) blink();
}
/** Noxdock: a button in the lift was pressed. The doors are closed when this storey makes way for the other. */
function press(n) {
  room.lift.call(n, (to) => {
    if (sim.watchAt !== 'lift') return;
    if (to === 1) return view('hall');
    quiet = true;
    toFloor(to - 1);
    quiet = false;
  }, sim.sound);
}
let quiet = false;
function blink() {
  if (T.manual || !document.body.classList.contains('ready')) return;
  document.body.classList.add('cut');
  setTimeout(() => document.body.classList.remove('cut'), 120);
}
function look(e, t, k = 2.4) {
  const d = new THREE.Vector3(e[0] - t[0], e[1] - t[1], -(e[2] - t[2]));
  goal.t.set(t[0], t[1], -t[2]);
  goal.d = d.length();
  goal.po = Math.acos(d.y / goal.d);
  goal.az = cam.az + wrap(Math.atan2(d.x, d.z) - cam.az);
  cam.k = k;
  if (sim) sim.watchAt = null;
  cam.box = null;
}
function view(n) {
  ui.setFollow(false);
  follow = null;
  tour = 0;
  const v = VIEWS[n];
  if (!['overview', 'outside', 'ground', 'hall'].includes(n)) toFloor(v.f === 0 ? level.n : v.f || 1);
  let e = v.e;
  if (n === 'overview' && innerWidth < innerHeight) e = [11.4, 26, -15];
  look(e, v.t);
  sim.watchAt = n;
  cam.box = v.box;
  mark(n);
}
const mark = (n) => {
  document.querySelectorAll('#views button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === n));
  $('cctv').hidden = n !== 'cctv';
};
const keys = {},
  drag = { on: 0, moved: 0 },
  ptr = new Map();
let pinch = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (you.aiming) return ui.thing(null);
  drag.took = you.on && e.pointerType === 'mouse' && e.button === 0 && !you.busy() && you.grab(); // this click only gives the room the mouse
  canvas.setPointerCapture(e.pointerId);
  ptr.set(e.pointerId, [e.clientX, e.clientY]);
  drag.on = 1;
  drag.moved = 0;
  drag.pan = e.button === 2 || e.shiftKey;
  if (ui.follow) ui.setFollow(false);
  ui.thing(null);
  cam.k = 11;
  tour = 0;
  canvas.focus({ preventScroll: true });
});
canvas.addEventListener('pointermove', (e) => {
  if (you.aiming) {
    for (const x of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) you.aim(x.movementX, x.movementY);
    hover.x = innerWidth / 2;
    hover.y = innerHeight / 2;
    return;
  }
  hover.x = e.clientX;
  hover.y = e.clientY;
  if (!ptr.has(e.pointerId)) return;
  const p = ptr.get(e.pointerId),
    dx = e.clientX - p[0],
    dy = e.clientY - p[1];
  ptr.set(e.pointerId, [e.clientX, e.clientY]);
  drag.moved += Math.abs(dx) + Math.abs(dy);
  cam.k = 11;
  if (ptr.size === 2) {
    const [a, b] = [...ptr.values()],
      q = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) zoom(pinch / q);
    pinch = q;
    pan(dx / 2, dy / 2);
    return;
  }
  if (you.on && you.first) you.turn(dx, dy);
  else if (you.on && drag.pan) return;
  else if (drag.pan) pan(dx, dy);
  else {
    goal.az -= dx * 0.0052;
    goal.po = THREE.MathUtils.clamp(goal.po - dy * 0.0045, 0.18, 1.72);
  }
  if (drag.moved > 6) mark('');
});
const up = (e) => {
  if (you.aiming && !ptr.has(e.pointerId)) return void (e.type === 'pointerup' && e.button === 0 && pickAt(innerWidth / 2, innerHeight / 2));
  ptr.delete(e.pointerId);
  if (ptr.size < 2) pinch = 0;
  if (!ptr.size) {
    drag.on = 0;
    if (drag.moved < 7 && e.type === 'pointerup' && !drag.took) pickAt(e.clientX, e.clientY);
  }
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (ui.follow) ui.setFollow(false);
    zoom(Math.exp(THREE.MathUtils.clamp(e.deltaY, -120, 120) * 0.0013));
    cam.k = 9;
    tour = 0;
    mark('');
  },
  { passive: false },
);
const zoom = (f) => {
  if (you.on) {
    you.zoom(f);
    if (you.first) return;
  }
  goal.d = THREE.MathUtils.clamp(goal.d * f, 0.9, 24);
};
const pan = (dx, dy) => {
  if (you.on) return;
  follow = null;
  const s = goal.d * 0.0014,
    a = goal.az;
  goal.t.x += (-dx * Math.cos(a) - dy * Math.sin(a)) * s;
  goal.t.z += (dx * Math.sin(a) - dy * Math.cos(a)) * s;
  bound();
};
/** Down in the street, or upstairs in the office. The camera is where it looks. */
const outdoors = () => goal.t.y < -0.6;
const bound = () => {
  if (outdoors()) {
    goal.t.x = THREE.MathUtils.clamp(goal.t.x, -2, 25);
    goal.t.z = THREE.MathUtils.clamp(goal.t.z, goal.t.x > 0.4 && goal.t.x < 16.8 ? -6 : 0, LOOK.outside ? 10 : 0);
    goal.t.y = THREE.MathUtils.clamp(goal.t.y, GROUND, -0.7);
    return;
  }
  goal.t.x = THREE.MathUtils.clamp(goal.t.x, 0.5, 22.4);
  goal.t.z = THREE.MathUtils.clamp(goal.t.z, goal.t.x > 17.5 ? -7.8 : -10.5, -0.5);
  goal.t.y = THREE.MathUtils.clamp(goal.t.y, 0, 2.6);
};
addEventListener('keydown', (e) => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.key !== 'Escape') return;
  if (/BUTTON|SUMMARY/.test(e.target.tagName) && e.key !== 'Escape' && e.key !== '?' && !/^n$/i.test(e.key) && !(you.on && /^([a-z]|Arrow.*|Shift)$/i.test(e.key))) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (sim?.fun?.my || document.querySelector('dialog[open]')) return;
  keys[e.key.toLowerCase()] = 1;
  if (you.on && !e.repeat && /^m$/i.test(e.key)) you.steerBy(!you.set.mouse);
  if (you.on && !e.repeat && /^[ev]$/i.test(e.key)) e.key.toLowerCase() === 'e' ? you.use() : you.see(!you.first);
  if (!e.repeat && e.key.toLowerCase() === 'h') {
    LOOK.tags = !LOOK.tags;
    picked();
    ui.say(LOOK.tags ? 'Floating names on' : 'Floating names hidden');
  }
  if (!e.repeat && e.key === '?' && !e.target.closest?.('#term')) {
    e.preventDefault();
    $('keysd')?.showModal();
  }
  if (!e.repeat && e.key.toLowerCase() === 'n' && !you.on && !e.target.closest?.('#term')) {
    if (!nextOne()) ui.say('Nobody is waiting on you.', 2200);
  }
  if (e.key === 'Escape') {
    if (performance.now() - (you.freed || -1e3) < 300) return; // this Esc gave the mouse back
    if (you.on && !sel && $('thing').hidden && $('fun').hidden) return you.leave();
    if (!$('fun').hidden) ui.open(false);
    if (brief.open) brief.close();
    ui.thing(null);
    select(null);
  }
  if (/^Arrow/.test(e.key)) e.preventDefault();
});
addEventListener('keyup', (e) => {
  delete keys[e.key.toLowerCase()];
});
addEventListener('blur', () => {
  for (const k in keys) delete keys[k];
});
const eye = new THREE.Vector3(),
  LO = new THREE.Vector3(0.35, 0.25, -10.7),
  HI = new THREE.Vector3(17.7, 3.05, -0.45);
// the lab is a room of its own, so the camera stays on the side of the glass it looks at
const LAB0 = new THREE.Vector3(18.3, 0.25, -4.5),
  LAB1 = new THREE.Vector3(22.6, 2.95, -0.45),
  LOB0 = new THREE.Vector3(18.25, 0.25, -7.8),
  LOB1 = new THREE.Vector3(21.1, 2.8, -5.0);
// out in the street, and in the hall on the ground floor on the way there
const OUT0 = new THREE.Vector3(-9, GROUND + 0.35, 0.6),
  OUT1 = new THREE.Vector3(32, 7, 18),
  HALL0 = new THREE.Vector3(17.75, GROUND + 0.35, -7.8),
  HALL1 = new THREE.Vector3(20.2, -0.75, 18),
  GROUND0 = new THREE.Vector3(0.2, GROUND + 0.35, -6.4),
  GROUND1 = new THREE.Vector3(17.1, -0.8, -0.45);
/** Going down to the street or back up is a short dark moment, not a flight through the floor. */
function storey() {
  const was = shown();
  cam.out = level.out = outdoors();
  Object.assign(cam, { az: goal.az, po: goal.po, d: goal.d, sd: undefined });
  cam.t.copy(goal.t);
  room.setSun(cam.out);
  room.out.shell.visible = cam.out;
  renderer.shadowMap.needsUpdate = true;
  shown() === was ? blink() : relevel();
}
let held = null; // a camera held by a game: { e, t, side }
function moveCamera(dt) {
  if (held) {
    // the way there is eased, then the view stays put and only leans a little with the bat
    held.k = Math.min(1, held.k + dt / 1.1);
    const e = held.k * held.k * (3 - 2 * held.k);
    camera.position.lerpVectors(held.p0, held.e, e).z += held.side * 0.32 * e;
    cam.t.lerpVectors(held.t0, held.t, e);
    camera.lookAt(cam.t);
    camera.updateMatrixWorld();
    return;
  }
  if (dresser.camera(dt)) return;
  if (you.on && you.camera(dt)) return;
  const f = you.on ? 0 : (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0),
    r = you.on ? 0 : (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
  if (f || r) {
    if (ui.follow) ui.setFollow(false);
    follow = null;
    tour = 0;
    cam.k = 8;
    sim.watchAt = cam.box = null;
    const s = 3.2 * dt,
      a = cam.az;
    goal.t.x += (-Math.sin(a) * f + Math.cos(a) * r) * s;
    goal.t.z += (-Math.cos(a) * f - Math.sin(a) * r) * s;
    bound();
    mark('');
  }
  if (tour && !calm) goal.az += dt * 0.035;
  if (follow) {
    const f = follow.floor || 1;
    if (f !== level.n && !(follow.p.pos.y < -1)) toFloor(f); // they took the lift
    if (follow.robot) goal.t.set(follow.p.pos.x, 1.05, follow.p.pos.z);
    else {
      follow.p.B.Spine2.getWorldPosition(goal.t);
      goal.t.y = follow.p.pos.y + (follow.seat ? 1.0 : 1.18);
    }
  }
  if (outdoors() !== !!cam.out) storey();
  const k = cam.k;
  cam.t.x = damp(cam.t.x, goal.t.x, k, dt);
  cam.t.y = damp(cam.t.y, goal.t.y, k, dt);
  cam.t.z = damp(cam.t.z, goal.t.z, k, dt);
  cam.az = damp(cam.az, goal.az, k, dt);
  cam.po = damp(cam.po, goal.po, k, dt);
  cam.d = damp(cam.d, goal.d, k, dt);
  // from far away nothing else holds the camera, so here it is kept from going under the floor
  const po = cam.out ? cam.po : Math.min(cam.po, Math.acos(Math.min(1, (0.25 - cam.t.y) / cam.d)));
  eye.set(Math.sin(po) * Math.sin(cam.az), Math.cos(po), Math.sin(po) * Math.cos(cam.az));
  let d = cam.d;
  const east = cam.t.x > 18.1,
    lobby = cam.t.z < -4.82,
    hall = cam.out && cam.t.z < 0.4,
    low = hall && cam.t.x < 17.3,
    L0 = cam.out ? (low ? GROUND0 : hall ? HALL0 : OUT0) : east ? (lobby ? LOB0 : LAB0) : LO,
    L1 = cam.out ? (low ? GROUND1 : hall ? HALL1 : OUT1) : east ? (lobby ? LOB1 : LAB1) : HI;
  if (goal.d < 8.2 || cam.out)
    for (const [i, a] of ['x', 'y', 'z'].entries()) {
      const v = eye[a],
        lo = { [a]: cam.box ? cam.box[0][i] : L0[a] },
        hi = { [a]: cam.box ? cam.box[1][i] : L1[a] };
      if (v > 1e-4) d = Math.min(d, Math.max(0.4, (hi[a] - cam.t[a]) / v));
      else if (v < -1e-4) d = Math.min(d, Math.max(0.4, (lo[a] - cam.t[a]) / v));
    }
  cam.sd = cam.sd === undefined ? d : d < cam.sd ? damp(cam.sd, d, 14, dt) : damp(cam.sd, d, 6, dt);
  camera.position.copy(cam.t).addScaledVector(eye, cam.sd);
  if (!cam.out) camera.position.y = Math.max(0.2, camera.position.y);
  camera.lookAt(cam.t);
  camera.updateMatrixWorld();
}

/** Goes to another view. Across the room it cuts through a short dark moment instead of flying through walls and people. */
function cut(e, t) {
  const from = camera.position,
    far = Math.hypot(from.x - e[0], from.z + e[2]);
  follow = null;
  tour = 0;
  mark('');
  const jump = () => {
    look(e, t, 1.5);
    Object.assign(cam, { az: goal.az - (calm ? 0 : 0.06), po: goal.po, d: goal.d, sd: undefined });
    cam.t.copy(goal.t);
    cam.k = 0.25;
  };
  if (far < 2.2 && !calm) return look(e, t, 1.2);
  if (T.manual) return jump();
  document.body.classList.add('cut');
  setTimeout(() => {
    jump();
    document.body.classList.remove('cut');
  }, 260);
}
/** A photo of the room from one place to another, as a small print with a white edge. */
function snap(e, t) {
  const keep = [camera.position.clone(), camera.quaternion.clone(), camera.fov, cam.t.clone()];
  camera.position.set(e[0], e[1], -e[2]);
  cam.t.set(t[0], t[1], -t[2]);
  camera.fov = 2 * Math.atan(Math.tan((27 * Math.PI) / 180) * Math.max(1, 1.5 / camera.aspect)) * (180 / Math.PI) * 0.92;
  camera.updateProjectionMatrix();
  camera.lookAt(cam.t);
  camera.updateMatrixWorld();
  const privateLayer = scr.evidenceLayer, privateWas = privateLayer.visible;
  privateLayer.visible = false; // pictures taken by the office never include shared evidence
  reflect(true);
  ring.visible = false;
  composer.render(0);
  const w = canvas.width,
    h = canvas.height,
    k = Math.min(w / 1.5, h),
    c = document.createElement('canvas');
  c.width = 1200;
  c.height = 860;
  const x = c.getContext('2d');
  x.fillStyle = '#f8f6f0';
  x.fillRect(0, 0, 1200, 860);
  x.drawImage(canvas, (w - k * 1.5) / 2, (h - k) / 2, k * 1.5, k, 36, 36, 1128, 752);
  privateLayer.visible = privateWas;
  x.fillStyle = '#4c5452';
  x.font = '500 30px "Instrument Sans", system-ui, sans-serif';
  x.fillText('Off duty', 40, 833);
  x.textAlign = 'right';
  x.fillText(new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }), 1160, 833);
  camera.position.copy(keep[0]);
  camera.quaternion.copy(keep[1]);
  camera.fov = keep[2];
  cam.t.copy(keep[3]);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  ring.visible = !!sel;
  return c;
}

// ---------------------------------------------------------------- floor reflection
const vc = new THREE.PerspectiveCamera(),
  pl = new THREE.Plane(),
  cp = new THREE.Vector4(),
  qv = new THREE.Vector4(),
  bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
function reflect(force = false) {
  const on = Q.mirror && !cam.out && camera.position.y > 0.1 && camera.position.y < 3.4;
  U.uMirOn.value = on ? 1 : 0;
  if (!on) return;
  const step = Q.level > 2 ? 2 : 3;
  if (!force && reflect.ready && fc % step !== 0) return;
  reflect.ready = true;
  const p = camera.position,
    tg = cam.t;
  vc.position.set(p.x, -p.y, p.z);
  vc.up.set(0, 1, 0);
  const f = new THREE.Vector3(tg.x - p.x, -(tg.y - p.y), tg.z - p.z).add(vc.position);
  vc.lookAt(f);
  vc.updateMatrixWorld();
  vc.projectionMatrix.copy(camera.projectionMatrix);
  U.uMirM.value.copy(bias).multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
  pl.set(new THREE.Vector3(0, 1, 0), -0.03).applyMatrix4(vc.matrixWorldInverse);
  cp.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant);
  const m = vc.projectionMatrix,
    e = m.elements;
  qv.set((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  cp.multiplyScalar(2 / cp.dot(qv));
  e[2] = cp.x;
  e[6] = cp.y;
  e[10] = cp.z + 1;
  e[14] = cp.w;
  const off = [];
  const hide = (o) => {
    if (o?.visible) {
      o.visible = false;
      off.push(o);
    }
  };
  room.country.fine.forEach(hide);
  hide(room.room.userData.floor);
  hide(sim.blob);
  for (const g of room.panes) hide(g);
  hide(ring);
  hide(needRing);
  hide(scr?.evidenceLayer); // do not bake private pictures into reflection targets
  air.all.forEach(hide);
  gear?.micro?.forEach(hide);
  renderer.setRenderTarget(mir);
  renderer.clear();
  if (room.view.visible) peek(vc); // the mirror picture looks up, and sees more of the towers
  renderer.render(scene, vc);
  renderer.setRenderTarget(null);
  if (room.view.visible) peek(camera);
  off.forEach((o) => {
    o.visible = true;
  });
}

// ---------------------------------------------------------------- time of day and reflections of the room
let room,
  sim,
  scr,
  falling,
  env,
  pm,
  cube,
  cubeCam,
  tod = 1,
  envDirty = 0;
let teams;
const ring = new THREE.Mesh(
  new THREE.RingGeometry(0.36, 0.395, 64).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x35c7a5, transparent: true, opacity: 0.9, depthWrite: false }),
);
ring.renderOrder = 2;
ring.visible = false;
scene.add(ring);
const needRing = new THREE.Mesh(
  new THREE.RingGeometry(0.42, 0.48, 48).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.72, depthWrite: false }),
);
needRing.renderOrder = 2;
needRing.visible = false;
scene.add(needRing);
/** Noxdock: the icon of the AI somebody works with, in front of the name. */
const AIS = { claude: 'claude.png', openai: 'openai.svg', copilot: 'copilot.svg' };
function named(e, a) {
  const d = a.d || a,
    f = Object.hasOwn(AIS, d.ai || '') ? AIS[d.ai] : '';
  e.textContent = a.name;
  if (!f) return;
  const im = el('img', 'nxai');
  im.src = `brand/${f}`;
  im.alt = d.provider || '';
  e.prepend(im);
}
/** The weather outside, from Noxdock: each from 0 to 1. Clear when it isn't known. */
const CLEAR = { cloud: 0, rain: 0, snow: 0, fog: 0, white: false };
function skyNow() {
  return window.noxdock?.weather() || CLEAR;
}
let skyWas = '';
const skyKey = () => JSON.stringify(skyNow()) + closed();
const clockTod = () => {
  // Noxdock: as light as it is outside. Dark until 35 minutes before sunrise and from 35 minutes after sunset, full daylight 90 minutes inside.
  const sun = window.noxdock?.sun();
  if (sun) {
    if (sun.polar) return sun.polar === 'day' ? 1 : 0;
    const min = Math.min(Date.now() - sun.rise, sun.set - Date.now()) / 60000;
    return Math.max(0, Math.min(1, (min + 35) / 125));
  }
  const d = new Date(),
    h = d.getHours() + d.getMinutes() / 60;
  // smooth daylight curve: dark before 5:30 / after 20:30, full brightness 9:30–16:30
  if (h <= 5.5 || h >= 20.5) return 0;
  if (h < 9.5) return (h - 5.5) / 4;
  if (h <= 16.5) return 1;
  return (20.5 - h) / 4;
};
function applyAppearance() {
  const a = typeof yours !== 'undefined' ? yours.set.appearance : 'system',
    r = document.documentElement;
  if (a === 'system') return; // Noxdock: light or dark as Noxdock is, see noxdock.js
  if (a === 'light' || a === 'dark') r.dataset.theme = a;
  else if (a === 'room') r.dataset.theme = tod < 0.45 || LOOK.theme === 'noc' ? 'dark' : 'light';
  else delete r.dataset.theme;
}
function light(v) {
  // v: 1 = mid-morning, 0 = after dark
  tod = v;
  applyAppearance();
  const sky = skyNow(),
    th = LOOK.theme || 'hq',
    cloud = Math.min(0.97, sky.cloud * (sky.rain || sky.snow || sky.fog ? 0.95 : 0.72)), // thin clouds let more light through than rain clouds
    d = Math.pow(v, 1.7),
    low = closed() ? 0.32 : 1, // Noxdock: closed, so only some of the lamps are on
    dayMul = th === 'noc' ? 0.42 : th === 'lab' ? 0.94 : 1;
  U.uDay.value = (0.012 + d * 0.988) * (1 - cloud * 0.36) * dayMul;
  U.uDayCol.value.setRGB(1, 1, 1).lerp(new THREE.Color(0.62, 0.78, 1.25), 1 - v);
  if (v > 0.25 && v < 0.8 && cloud < 0.5 && th === 'hq') U.uDayCol.value.multiply(new THREE.Color(1.08, 0.97, 0.86));
  if (cloud > 0) U.uDayCol.value.lerp(new THREE.Color(0.84, 0.91, 1.02), cloud * 0.65);
  if (th === 'noc') U.uDayCol.value.multiply(new THREE.Color(0.76, 0.88, 1.14));
  else if (th === 'lab') U.uDayCol.value.multiply(new THREE.Color(0.93, 1.01, 1.06));
  U.uLamp.value = (1.12 - 0.3 * v + cloud * 0.24) * (th === 'noc' ? 1.18 : th === 'lab' ? 1.08 : 1) * low;
  const s = Math.max(0, (v - 0.22) / 0.78);
  room.sun.intensity = 8.5 * s * s * (1 - Math.min(1, cloud / 0.95) * 0.86) * (1 - sky.fog * 0.8) * (th === 'noc' ? 0.22 : th === 'lab' ? 0.82 : 1);
  room.sun.color.setRGB(1, 0.72 + 0.17 * s, 0.44 + 0.3 * s);
  if (th === 'lab') room.sun.color.lerp(new THREE.Color(0.94, 0.98, 1.04), 0.35);
  else if (th === 'noc') room.sun.color.lerp(new THREE.Color(0.75, 0.86, 1.02), 0.45);
  room.view.material.uniforms.day.value = d;
  room.view.material.uniforms.bare.value = LOOK.outside ? 0 : 1;
  room.view.material.uniforms.cloud.value = cloud;
  room.out.light(v, cloud);
  room.country.light(v, cloud, Math.min(1, room.sun.intensity / 8.5), sky);
  room.view.material.uniforms.fog.value = sky.fog * 0.97 + sky.snow * 0.45 + sky.rain * 0.25;
  room.view.material.uniforms.hazeC.value.copy(room.country.share.hazeC.value);
  room.out.wet = sky.rain > 0 || sky.snow > 0 || !LOOK.outside; // nobody goes out then
  if (room.facade) room.facade.uniforms.rain.value = sky.rain && 0.45 + 0.55 * sky.rain;
  sound.rainLevel = sky.rain;
  grade.uniforms.day.value = v * (1 - cloud * 0.35) * (th === 'noc' ? 0.35 : 1);
  grade.uniforms.toneMappingExposure.value = 1.14 + (1 - v) * 0.2 + cloud * 0.08 + (th === 'noc' ? 0.08 : 0);
  for (const m of room.glow) m.emissiveIntensity = m.userData.e * (m.userData.e < 1 ? 1.4 - 0.6 * v : 1) * (th === 'noc' ? 0.85 : 1) * (low < 1 ? 0.3 : 1);
  scr.dm.emissiveIntensity = (0.72 + 0.5 * v) * (th === 'noc' ? 1.38 : th === 'lab' ? 1.16 : 1);
  scr.board.m.material.emissiveIntensity = th === 'noc' ? 1.32 : th === 'lab' ? 1.12 : 1.0;
  scr.meet.m.material.emissiveIntensity = th === 'noc' ? 1.28 : th === 'lab' ? 1.12 : 1.0;
  envDirty = 1;
  scr.light(room.probes);
  room.door?.light(v);
  for (const q of sim.seats) q.lit = 0;
}
/** A small picture of the outside in all directions, for drops on the windows and for what the glass shows from outside. */
const outCube = new THREE.CubeCamera(0.5, 320, new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
function around() {
  const L = room.country,
    off = [...scene.children.filter((o) => o !== room.view && o !== L.group), ...L.fine].filter((o) => o.visible),
    was = L.group.visible;
  for (const o of off) o.visible = false;
  L.group.visible = true;
  room.view.material.uniforms.disc.value = 0;
  outCube.position.set(11.4, 0.4, 3);
  outCube.update(renderer, scene);
  room.facade.uniforms.outT.value = outCube.renderTarget.texture;
  room.view.material.uniforms.disc.value = 1;
  L.group.visible = was;
  for (const o of off) o.visible = true;
}
/**
 * What is outside is drawn only where it can be seen: from the street, or from inside while a window is in the picture.
 * With the roof off, seen from above, there's only the building, with its terrace if it has one: no city, not even the sky.
 */
const PANES = [3.4, -3.4].map((y) => [[0, 0], [22.9, 0], [22.9, y], [0, y]].map(([x, h]) => new THREE.Vector3(x, h, 0))), // also upside down, for the mirror picture in the floor
  frustum = new THREE.Frustum(),
  viewM = new THREE.Matrix4();
/** Whether any bit of the windows is in the picture: what is left of them after cutting along each side of the view. */
function windowSeen() {
  frustum.setFromProjectionMatrix(viewM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return PANES.some((P) => {
    for (const plane of frustum.planes) {
      const next = [];
      P.forEach((a, i) => {
        const b = P[(i + 1) % P.length],
          da = plane.distanceToPoint(a),
          db = plane.distanceToPoint(b);
        if (da >= 0) next.push(a);
        if (da * db < 0) next.push(a.clone().lerp(b, da / (da - db)));
      });
      if (!(P = next).length) return false;
    }
    return true;
  });
}
/** Whether the camera is in one of the rooms upstairs. Behind the walls it isn't, however low it is. */
const indoors = ({ x, y, z }) => y > 0 && y < 3.3 && z < -0.3 && z > -11 && x > 0 && x < 22.9;
function beyond(roofless) {
  camera.updateMatrixWorld();
  const on = cam.out || (!roofless && windowSeen());
  show(on, cam.out || roofless, on || roofless);
  if (on) peek(camera);
}
/** Of the city, only what this camera sees through the windows of its floor. From the street, what it looks at. */
const peek = (c) => {
  const hole = c.position.z < -0.1 && (cam.out ? [-0.42, 23.32, GROUND, -0.4] : [-0.1, 23, -0.1, 3.5]);
  room.country.cull(c, hole);
  room.view.material.uniforms.hole.value.set(...(hole || [0, 0, 0, 0]));
};
function show(far, house, yard) {
  room.view.visible = room.country.group.visible = far;
  room.out.group.visible = house;
  if (room.out.yard) room.out.yard.visible = yard;
}
function captureEnv() {
  envDirty = 0;
  room.country.cull();
  room.view.material.uniforms.hole.value.set(0, 0, 0, 0);
  show(true, true, true); // light and reflections don't depend on where you look
  around();
  const old = env,
    h = [...sim.agents.map((a) => a.p.root), ...(body ? [body.root] : []), ...gear.cups.map((c) => c.g)].filter((o) => o.visible);
  h.push(...air.all.filter((o) => o.visible));
  if (scr.evidenceLayer.visible) h.push(scr.evidenceLayer);
  h.forEach((o) => {
    o.visible = false;
  });
  room.view.material.uniforms.disc.value = 0; // the sun itself would sparkle in every reflection
  for (const g of room.panes) g.visible = false;
  ring.visible = false;
  needRing.visible = false;
  const c = ceilHidden;
  showCeil(true);
  const mo = U.uMirOn.value;
  U.uMirOn.value = 0;
  cubeCam.position.copy(U.uEnvPos.value);
  cubeCam.update(renderer, scene);
  env = pm.fromCubemap(cube.texture);
  scene.environment = env.texture;
  old?.dispose();
  room.glass.uniforms.env.value = cube.texture;
  if (room.facade) room.facade.uniforms.env.value = cube.texture;
  U.uMirOn.value = mo;
  if (c) showCeil(false);
  room.view.material.uniforms.disc.value = 1;
  h.forEach((o) => {
    o.visible = true;
  });
  for (const g of room.panes) g.visible = true;
  ring.visible = !!sel;
  beyond(ceilHidden);
}
let ceilHidden = false;
function showCeil(on) {
  ceilHidden = !on;
  room.lift?.lid(!on);
  for (const m of room.ceil) {
    m.material.colorWrite = on;
    m.material.depthWrite = on;
  }
}

// ---------------------------------------------------------------- picking, selection and panels
const hover = { x: -1, y: -1, a: null },
  ray = new THREE.Raycaster(),
  caps = [];
let sel = null;
const WORK = new Set(['music', 'coffee', 'robot', 'fleet', 'bench', 'hood', 'probe']); // what can be clicked on a working day too
function hit(x, y) {
  ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
  let h = ray.intersectObjects([...caps.filter((o) => sim.seen(o.userData.a)), ...things.picks.filter((o) => !cam.out && (level.n === 1 || (o.userData.thing === 'coffee' && sim.coffee?.there)) && (sim.fun || WORK.has(o.userData.thing)))], false)[0];
  const near = sim.watchAt === 'lift' || cam.out || (camera.position.x > 18.1 && camera.position.z < -4.8) || !indoors(camera.position);
  hover.lift = !you.on && near ? room.lift.hit(ray, sim.watchAt === 'lift', h?.distance) : null;
  if (hover.lift) h = null;
  const g = cam.out ? ray.intersectObjects(staff.guests.filter((o) => o.cap).map((o) => o.cap), false)[0] : null;
  hover.guest = (g && (!h || g.distance < h.distance) && g.object.userData.guest) || null;
  if (hover.guest) return (hover.thing = null);
  hover.thing = h?.object.userData.thing || null;
  return h?.object.userData.a || null;
}
let tapped = 0;
function pickAt(x, y) {
  const a = hit(x, y);
  if (you.on) return you.click(a, hover.thing, ray.ray, x, y);
  if (hover.guest) return window.noxdock.tell({ t: 'guest', kind: hover.guest.ticket.kind, id: hover.guest.ticket.id });
  if (a) return select(a);
  if (hover.lift) return hover.lift > 0 ? press(hover.lift) : view(hover.lift);
  if (hover.thing) return ui.thing(hover.thing, x, y);
  // two quick clicks on the floor call the robot there
  const now = performance.now(),
    o = ray.ray.origin,
    d = ray.ray.direction;
  if (!cam.out && level.n === 1 && now - tapped < 420 && d.y < -0.01) {
    const k = -o.y / d.y,
      px = o.x + d.x * k,
      pz = o.z + d.z * k;
    if (px > 0.3 && px < 22.6 && pz < -0.3 && pz > -10.7 && free(px, pz)) sim.tray.call(px, pz);
  }
  tapped = now;
}
function select(a) {
  if (a) {
    if (brief.open) brief.close();
    ui.setFollow(false);
    ui.open(false);
  }
  sel = a;
  follow = you.on ? null : a;
  ring.visible = !!a;
  document.body.classList.toggle('open', !!a);
  $('panel').hidden = !a;
  if (!a) {
    control.show(null);
    session.card(null);
    evidence.card(null);
    followed();
    return;
  }
  tour = 0;
  if (you.on) {
    // you're walking: the camera stays with you
    panel(true);
    if (innerWidth < 760) document.body.classList.remove('roster');
    return;
  }
  mark('');
  if (!sim.below(a)) toFloor(a.floor);
  cam.k = 2.6;
  const seated = !!a.seat,
    off = seated ? (a.state === 'meet' || a.home?.kind === 'meet' ? 0.9 : 2.45) : 0.55;
  let best = null;
  for (const s of [1, -1])
    for (const o of [off, off + 0.5, off - 0.5, 1.6]) {
      const az = a.p.yaw + o * s,
        d = seated ? 2.5 : 3.0,
        x = a.p.pos.x + Math.sin(az) * d,
        z = a.p.pos.z + Math.cos(az) * d,
        lab = a.p.pos.x > 18 && a.p.pos.z > -4.8,
        out = lab ? Math.max(0, 18.3 - x, x - 22.5) + Math.max(0, z + 0.6, -4.4 - z) : Math.max(0, 0.5 - x, x - 17.5) + Math.max(0, z + 0.6, -10.5 - z),
        wall = (a.p.pos.x < 5.4 && a.p.pos.z < -6) !== (x < 5.4 && z < -6) ? 2 : 0,
        c = out * 3 + wall + Math.abs(wrap(az - cam.az)) * 0.12 + Math.abs(o - off) * 0.4;
      if (!best || c < best.c) best = { c, az, d };
    }
  goal.az = cam.az + wrap(best.az - cam.az);
  goal.d = best.d;
  goal.po = seated ? 1.18 : 1.36;
  followed();
  $('list')
    .querySelectorAll('button')
    .forEach((b) => b.setAttribute('aria-current', b.dataset.i == a.i));
  panel(true);
  if (innerWidth < 760) document.body.classList.remove('roster');
}
const followed = () => {
  const b = $('follow'),
    on = follow && follow === sel;
  b.setAttribute('aria-pressed', !!on);
  b.textContent = on ? 'Following' : 'Follow';
};
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x !== undefined) e.textContent = x;
  return e;
};
let last = '';
function panel(force) {
  const a = sel;
  if (!a) return;
  followed();
  $('pface').style.backgroundImage = `url(${face(a.want || a.av)})`;
  $('plook').textContent = a.off ? 'Choose who is here' : 'Change character';
  $('pitemr').hidden = !!a.off || !!a.d?.parent;
  if (document.activeElement !== $('pitem')) $('pitem').value = a.off ? '' : yours.item(keyOf(a));
  $('offp').hidden = !a.off;
  evidence.card(a);
  document.body.classList.toggle('offsel', !!a.off);
  if (a.off) {
    session.card(null);
    return offPanel(a);
  }
  livePanel(a);
}
/** Someone off duty: a name, what they're enjoying, and what you can ask for. Nothing here comes from a session. */
function offPanel(a) {
  delete $('pname').dataset.k;
  $('pname').textContent = a.name;
  $('prole').textContent = 'Off duty, not a session';
  $('pstate').textContent = a.says || 'Relaxing';
  $('pstate').style.setProperty('--c', STATE.off[1]);
  $('ptt').textContent = `Play table tennis with ${a.name}`;
}
function roster() {
  header();
  const offs = sim.agents.filter((a) => a.off);
  $('offs').hidden = !offs.length;
  $('offh').textContent = `Off duty (${offs.length})`;
  const need = sim.agents.filter(asks).length + (sim.waiting || []).filter((x) => x.state === 'need').length;
  if (need > (roster.wasNeed ?? need) && sound.ambienceOn) sound.fx('need', null, 0.7);
  roster.wasNeed = need;
  seen();
  const done = sim.stats.agents.filter((d) => isNew(d)).length;
  $('need').textContent = need ? (need > 1 ? `${need} agents need you` : '1 agent needs you') : done ? `${done} finished, your turn` : 'Nobody is waiting on you';
  $('need').classList.toggle('on', !!need);
  $('rosterb').classList.toggle('on', !!need);
  const short = need ? (need > 1 ? `${need} need you` : '1 needs you') : 'Agents';
  if ($('rosterb').lastChild.textContent !== short) $('rosterb').lastChild.textContent = short;
  team();
  people($('offlist'), offs.sort((a, b) => a.i - b.i));
}
const looked = new Looked(),
  isNew = (d) => !replay.on && looked.fresh(d),
  isYours = (d) => !replay.on && looked.yours(d);
/** A finished session counts as looked at when its panel or its terminal is in front of you. */
function seen() {
  const chosen = sel?.d?.id;
  looked.let(chosen);
  if (document.hidden || !document.hasFocus()) return;
  for (const d of sim.stats.agents)
    if (isNew(d) && (d.id === chosen || (d.term && terminal.open && terminal.at === d.term))) looked.look(d, d.id === chosen);
}
/** Goes to the next one who waits for you: questions first, then who has finished, the longest first. */
function nextOne() {
  const done = sim.stats.agents.filter(isYours).sort((x, y) => x.since - y.since),
    // a helper without a seat is answered at its session's desk
    a = [...new Set([...sim.agents.filter(asks), ...(sim.waiting || []).filter((d) => d.state === 'need').map((d) => sim.ids.get(d.parent)), ...done.map((d) => sim.ids.get(d.id))])].filter(Boolean),
    b = a[(a.indexOf(sel) + 1) % a.length];
  if (b) select(b);
  return !!b;
}
const unfolded = new Set(), // sessions whose helpers all show
  extra = new Map(); // rows that stand for nobody in the room: a team, or somebody without a seat
/** The list: who needs you first, then in the order they came, helpers right under their session. A big team is folded into one row. */
function team() {
  const seen = new Set(),
    own = (key, d) => {
      seen.add(key);
      if (extra.has(key)) return extra.get(key);
      const li = el('li'),
        b = el('button');
      b.type = 'button';
      b.append(el('i'), el('b'), el('span'), el('time', 'age'));
      b.children[0].setAttribute('aria-hidden', true);
      if (key.startsWith('team ')) {
        b.className = 'team';
        b.onclick = () => {
          unfolded.delete(d.id) || unfolded.add(d.id);
          team();
        };
      } else {
        b.className = 'away';
        b.onclick = () => {
          const boss = sim.ids.get(d.parent);
          if (boss) select(boss);
          else ui.say('There’s no free seat for this one. It works all the same.');
        };
      }
      li.append(b);
      extra.set(key, li);
      return li;
    };
  const order = [],
    shows = new Set();
  for (const r of rows(sim.stats.agents, unfolded, sel?.d?.id, isYours)) {
    if (r.fold) {
      const li = own(`team ${r.fold.id}`, r.fold),
        b = li.firstChild,
        [i, t, s] = b.children,
        n = String(r.kids.length);
      b.setAttribute('aria-expanded', r.open);
      if (i.textContent !== n) i.textContent = n;
      if (t.textContent !== `${n} helpers`) t.textContent = `${n} helpers`;
      const x = sum(r.fold, r.kids);
      if (s.textContent !== x) s.textContent = x;
      b.classList.toggle('need', r.kids.some((k) => k.state === 'need'));
      order.push(li);
      continue;
    }
    const a = sim.ids.get(r.d.id);
    if (a) {
      shows.add(a);
      order.push(a.btn.parentNode);
      people(null, [a]);
      continue;
    }
    const li = own(r.d.id, r.d),
      b = li.firstChild,
      need = r.d.state === 'need',
      turn = isNew(r.d),
      text = need ? 'Needs you' : turn && r.d.state === 'idle' ? 'Finished, your turn' : r.d.text || 'Working';
    if (b.children[1].textContent !== r.d.name) {
      b.children[1].textContent = r.d.name;
      b.children[0].textContent = r.d.name[0]?.toUpperCase() || '';
    }
    if (b.children[2].textContent !== text) b.children[2].textContent = text;
    const ageEl = b.children[3];
    if (ageEl) {
      const ms = r.d.since ? Math.max(0, Date.now() - offset - r.d.since) : 0;
      const showAge = ms >= 5000 && (need || turn || r.d.state === 'work' || r.d.state === 'think');
      const txt = showAge ? formatDuration(ms) : '';
      if (ageEl.textContent !== txt) ageEl.textContent = txt;
      ageEl.classList.toggle('hot', need || (showAge && !turn && ms >= 120000));
    }
    b.classList.toggle('turn', turn);
    b.classList.toggle('sub', !!r.sub);
    b.classList.toggle('need', need);
    b.children[0].style.setProperty('--c', STATE[need ? 'need' : r.d.state === 'think' ? 'think' : ['idle', 'failed'].includes(r.d.state) ? (r.d.state === 'idle' ? 'rest' : 'failed') : 'work'][1]);
    order.push(li);
  }
  for (const [k, li] of extra)
    if (!seen.has(k)) {
      li.remove();
      extra.delete(k);
    }
  // somebody who is just leaving has no session any more. In a folded team nobody sees them go
  for (const a of sim.agents)
    if (!a.off && !shows.has(a)) {
      const folded = sim.stats.agents.some((d) => d.id === a.d?.id) || extra.has(`team ${a.d?.parent}`);
      a.btn.parentNode.hidden = folded;
      order.push(a.btn.parentNode);
      people(null, [a]);
    } else if (!a.off) a.btn.parentNode.hidden = false;
  order.forEach((li, i) => $('list').children[i] !== li && $('list').insertBefore(li, $('list').children[i] || null));
  const all = (sim.waiting || []).length;
  $('more').hidden = !all;
  if (all) $('more').textContent = `${all} ${all > 1 ? 'work' : 'works'} without a seat in the room.`;
}
function people(L, order) {
  order.forEach((a, i) => {
    const b = a.btn,
      s = STATE[a.state],
      turn = !a.off && !!a.d?.id && isNew(a.d),
      key = a.state + a.doing + a.name + a.says + turn + (a.d?.ai || '');
    if (L && L.children[i] !== b.parentNode) L.insertBefore(b.parentNode, L.children[i]);
    if (b._s !== key) {
      b._s = key;
      named(b.children[1], a);
      b.classList.toggle('sub', !!a.d?.parent);
      b.children[0].style.setProperty('--c', s[1]);
      b.children[2].textContent = a.off
        ? a.says || 'Relaxing'
        : asks(a)
          ? 'Needs you'
          : turn && a.d.state === 'idle'
          ? 'Finished, your turn'
          : a.state === 'work' || a.real
            ? a.doing[0].toUpperCase() + a.doing.slice(1)
            : s[0];
      b.classList.toggle('need', asks(a));
      b.classList.toggle('turn', turn);
    }
    const ageEl = b.children[3];
    if (ageEl) {
      const d = a.d;
      const ms = !a.off && d?.since ? Math.max(0, Date.now() - offset - d.since) : 0;
      const active = !a.off && (asks(a) || a.state === 'work' || a.state === 'think');
      const txt = (active || turn) && ms >= 5000 ? formatDuration(ms) : '';
      if (ageEl.textContent !== txt) ageEl.textContent = txt;
      ageEl.classList.toggle('hot', asks(a) || (active && ms >= 120000));
    }
  });
}
const asks = (a) => a.state === 'need',
  tv = new THREE.Vector3();
const boxes = [];
function tags() {
  boxes.length = 0;
  for (const o of staff.guests) {
    if (!o.tag) continue;
    o.p.B.Head.getWorldPosition(tv).y += 0.28;
    const near = tv.distanceTo(camera.position) < 11;
    tv.project(camera);
    const on = cam.out && near && staff.on && LOOK.tags && tv.z < 1 && Math.abs(tv.x) < 1.05 && Math.abs(tv.y) < 1.05,
      big = hover.guest === o,
      X = ((tv.x + 1) / 2) * innerWidth,
      Y = ((1 - tv.y) / 2) * innerHeight,
      w = o.tag.offsetWidth / 2 + 2,
      vis = on && (big || !boxes.some((b) => Math.abs(b[0] - X) < b[2] + w && Math.abs(b[1] - Y) < 27));
    o.tag.style.visibility = vis ? 'visible' : 'hidden';
    if (!vis) continue;
    boxes.push([X, Y, w]);
    o.tag.style.opacity = 1;
    o.tag.style.zIndex = big ? 5 : 1;
    o.tag.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px) translate(-50%,-100%)`;
    o.tag.classList.toggle('full', big);
    if (o.tag.children[2].textContent !== o.ticket.text) o.tag.children[2].textContent = o.ticket.text;
  }
  const working = sim.agents.some((a) => !a.off);
  for (const a of sim.agents) {
    a.p.B.Head.getWorldPosition(tv);
    a.far = (a === sel ? -9 : asks(a) ? -5 : a === hover.a ? -7 : 0) + tv.distanceTo(camera.position) - (a.shown ? 0.35 : 0);
  }
  for (const a of [...sim.agents].sort((x, y) => x.far - y.far)) {
    a.p.B.Head.getWorldPosition(tv);
    tv.y += a.seat ? 0.27 : 0.29;
    const d = tv.distanceTo(camera.position);
    tv.project(camera);
    const on = sim.seen(a) && tv.z < 1 && Math.abs(tv.x) < 1.05 && Math.abs(tv.y) < 1.05,
      t = a.tag;
    const big = a === sel || a === hover.a || asks(a);
    // people with a session keep their tags; someone off duty shows theirs only up close
    const o = !on
      ? 0
      : big
        ? 1
        : !LOOK.tags
          ? 0
          : a.off && d > (working ? 4.2 : 6.5)
            ? 0
            : d < 7
              ? 1
              : d > 13 && camera.position.y < 3.4 && !cam.out
                ? 0.0
                : 0.85;
    const X = ((tv.x + 1) / 2) * innerWidth,
      Y = ((1 - tv.y) / 2) * innerHeight,
      w = (a.tw || 90) / 2 + 2,
      vis = o && (big || !boxes.some((b) => Math.abs(b[0] - X) < b[2] + w && Math.abs(b[1] - Y) < 27));
    a.shown = !!vis;
    t.style.opacity = vis ? o : 0;
    t.style.visibility = vis ? 'visible' : 'hidden';
    if (!vis) continue;
    boxes.push([X, Y, w]);
    t.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px) translate(-50%,-100%)`;
    t.style.zIndex = big ? 5 : 1;
    t.classList.toggle('full', !!big);
    const c = STATE[a.state],
      key = a.state + a.name + (a.d?.ai || '') + (a.off ? a.says : a.real ? a.doing : '');
    if (t._s !== key) {
      t._s = key;
      named(t.children[1], a);
      t.style.setProperty('--c', c[1]);
      t.children[2].textContent = a.off ? a.says || c[0] : a.real ? a.doing : c[0];
      t.classList.toggle('off', !!a.off);
      t.classList.toggle('need', a.state === 'need');
      a.tw = 0;
    }
    if (!a.tw || a.tb !== big) {
      a.tb = big;
      a.tw = t.offsetWidth;
    }
  }
}

// ---------------------------------------------------------------- start
/** Gets all materials ready before the first picture. The driver works on many at once, and the page goes on meanwhile. Asked for as
    they'll be used: into a picture in memory, not onto the screen, and with reflections of the room. Otherwise each is made again. */
async function prepare() {
  const e = pm.fromScene(new THREE.Scene());
  scene.environment = e.texture;
  renderer.setRenderTarget(composer.renderTarget1);
  const done = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  await done;
  env = e;
}
/** The preview: what comes after the office has opened. Without it there is no coffee robot, and people off duty are calmer. */
async function followUp() {
  await addClips(lib, 'play.bin').catch(() => {});
  const rb = await getPack('robot.bin').catch(() => null);
  if (!rb) return;
  const b = new Body(rb, scene);
  b.root.visible = false;
  renderer.setRenderTarget(composer.renderTarget1);
  const done = renderer.compileAsync(b.root, camera, scene);
  renderer.setRenderTarget(null);
  await done;
  b.root.visible = true;
  body = b;
  serve();
}
let updates = null;
async function start() {
  if (PREVIEW) await intro.ask();
  const now = !PREVIEW && !T.demo && !/[?&]demo\b/.test(location.search) && (await hasFeed());
  live = !!now;
  intro.known(now); // only numbers, so also while presenting
  day = live ? 'live' : /[?&]demo=work\b/.test(location.search) || (PREVIEW && !/[?&]demo=off\b/.test(location.search)) ? 'work' : 'off';
  document.body.classList.toggle('live', live);
  if (!live) {
    demo = new DemoOffice(day);
    pretendWith(demo);
    await control.pretend();
    alerts.pretend();
  }
  await lock.start(); // before anything of a session is on the page
  header();
  // what these ask for comes only when it isn't locked
  lock.clear().then(() => {
    startUsage(live);
    startWork(live);
    startCosts(live, () => sim && scr && (scr.drawBoard(sim), scr.drawMeet(sim)));
    startPulls(live, () => sim && scr && (scr.drawBoard(sim), scr.drawMeet(sim)), () => yours.set.present);
  });
  const all = firstLooks(now || demo.list);
  // on a website the office opens before these two are there
  const late = PREVIEW && day === 'work';
  const [r, l, rb] = await Promise.all([loadRoom(scene, progress, '', LOOK.outside), loadPeople(all, progress), late ? null : getPack('robot.bin', progress)]);
  if (late) lendClips(l);
  else await addClips(l, 'play.bin', progress);
  // pictures of somebody who comes in later go to the graphics card one at a time, so that nothing stutters
  l.warm = async (L) => {
    for (const t of L) {
      await new Promise((ok) => {
        const x = setTimeout(ok, 80); // a hidden page draws no frames
        requestAnimationFrame(() => (clearTimeout(x), ok()));
      });
      renderer.initTexture(t);
    }
  };
  room = r;
  lib = l;
  await intro.step(2);
  floors = new Floors(scene, room);
  room.lift = new Lift(scene, room, room.door.steel);
  things = new Things(room, floors.office);
  gear = new Gear(things);
  Object.assign(floors, { things, lib });
  if (rb) body = new Body(rb, scene);
  const floating = new THREE.Group();
  scene.add(floating);
  air = new Air(floating, room.probes, room.sun);
  fx = new LightPass(camera, ao, room.sun);
  motion = new MotionPass(camera, ao);
  composer.insertPass(fx, 2);
  composer.insertPass(motion, 3);
  falling = new Falling(scene);
  scr = new Screens(room, floors.desks);
  scr.walls = yours.set;
  scr.hang(yours.set.art);
  gear.itemOf = (a) => yours.item(keyOf(a));
  pm = new THREE.PMREMGenerator(renderer);
  cube = new THREE.WebGLCubeRenderTarget(T.cube ?? 256, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  cubeCam = new THREE.CubeCamera(0.05, 330, cube);
  const cg = new THREE.CapsuleGeometry(0.3, 1.15, 3, 8),
    cm = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  join = (a) => {
    const c = new THREE.Mesh(cg, cm);
    c.userData.a = a;
    c.layers.set(3);
    scene.add(c);
    caps.push(c);
    a.cap = c;
    const t = el('div', 'tag');
    t.append(el('i'), el('b', '', a.name), el('span', '', ''));
    $('tags').append(t);
    a.tag = t;
    const li = el('li'),
      b = el('button');
    b.type = 'button';
    b.dataset.i = a.i;
    b.append(el('i'), el('b', '', a.name), el('span', '', a.role), el('time', 'age'));
    b.children[0].style.backgroundImage = `url(${face(a.av)})`;
    b.onclick = () => select(a);
    li.append(b);
    $('list').append(li);
    a.btn = b;
  };
  // Noxdock: a customer in the waiting room has a name tag, and a click opens the ticket
  guest = (o) => {
    const c = (o.cap = new THREE.Mesh(cg.clone(), cm));
    c.userData.guest = o;
    c.layers.set(3);
    o.p.root.add(c);
    c.position.y = 0.75;
    o.tag = el('div', 'tag');
    o.tag.style.setProperty('--c', '#e0a03c');
    o.tag.append(el('i'), el('b', '', o.ticket.name), el('span', '', o.ticket.text));
    $('tags').append(o.tag);
  };
  gone = (a) => {
    if (sel === a) {
      select(null);
      if (!you.on) view(['desks', 'second', 'restaurant'][level.n - 1]); // don't leave the camera staring at the door
    }
    if (hover.a === a) hover.a = null;
    a.cap.removeFromParent();
    caps.splice(caps.indexOf(a.cap), 1);
    a.tag.remove();
    a.btn.parentNode.remove();
  };
  ray.layers.set(3);
  open();
  size();
  const initTod = LOOK.realtime && !window.__test ? clockTod() : 1;
  $('tod').value = Math.round(initTod * 100);
  light(initTod);
  sim.update(1 / 60, camera.position);
  renderer.shadowMap.needsUpdate = true;
  await prepare();
  captureEnv();
  captureEnv();
  moveCamera(1);
  look(...Object.values(T.view || VIEWS.desks), 1.5);
  if (!T.view) {
    cam.az = goal.az - 0.5;
    cam.po = goal.po - 0.1;
    cam.d = goal.d + 1.5;
    cam.t.copy(goal.t);
  } else {
    Object.assign(cam, { az: goal.az, po: goal.po, d: goal.d, sd: undefined });
    cam.t.copy(goal.t);
  }
  await intro.step(3);
  tour = T.view ? 0 : 1;
  await lock.clear();
  {
    const first = new Promise((ok) => {
      stopFeed = (live ? officeFeed() : demo).start({
        onStatus: (x) => {
          if (x !== link) {
            const wasLive = link === 'live';
            link = x;
            if (x !== 'live') {
              evidenceReady = false;
              if (wasLive && live) {
                // Retain only the original control key across retries. Never restore on EventSource.onopen alone.
                evidenceReconnect = { key: evidenceReconnect ? evidenceReconnect.key : control.key, checking: false };
                evidence.suspend();
              }
            }
            header();
          }
        },
        onData: (d) => {
          if (lock.take(d)) return ok();
          newest = d;
          const m = shownAs(d);
          alerts.take(m.agents);
          terminal.agents(m.agents);
          $('taskb').hidden = !control.key;
          session.news();
          board.take(d.tasks);
          plugins.take(d);
          replay.real(m.agents);
          if (!replay.on) {
            if (!evidenceReconnect) evidenceReady = link === 'live';
            offset = Date.now() - d.now;
            looked.take(m.agents);
            activity.take(m.agents, d.now);
            take(m);
          }
          const attempt = evidenceReconnect;
          if (!attempt) control.take(d.control);
          else if (!attempt.checking) {
            attempt.checking = true;
            // The first fresh picture is in sim now; validate the same key even if its revision is unchanged.
            control.take(d.control, true).then((authorized) => {
              if (evidenceReconnect !== attempt || link !== 'live') return;
              evidenceReconnect = null;
              evidenceReady = true;
              if (authorized && attempt.key && control.key === attempt.key && !lock.locked && !replay.on && !yours.set.present)
                evidence.resume();
              else evidence.clear();
              control.take(newest?.control);
            });
          }
          ok();
        },
      });
    });
    await Promise.race([first, new Promise((ok) => setTimeout(ok, 3000))]);
  }
  sim.fun?.fill();
  // an office with nobody at work opens on whatever is going on
  if (sim.fun && !T.view && !sim.real.length && sim.fun.off().length) {
    for (let i = 0; i < 40; i++) sim.update(0.05, camera.position);
    // the opening picture fades into this same view first
    const visit = () => tour && !sim.real.length && ui.setFollow(true);
    if (!calm) window.__test && !T.slow ? visit() : setTimeout(visit, 2600);
  }
  window.office = {
    get sim() {
      return sim;
    },
    get fun() {
      return sim.fun;
    },
    ui,
    things,
    gear,
    who,
    alerts,
    control,
    lock,
    yours,
    brief,
    setup,
    terminal,
    activity,
    palette,
    get focus() {
      return focus;
    },
    replay,
    get updates() {
      return updates;
    },
    told,
    you,
    cast,
    take,
    openDay,
    room,
    scene,
    camera,
    renderer,
    bloom,
    air,
    fx,
    motion,
    staff,
    floors,
    level,
    toFloor,
    LOOK,
    cam,
    goal,
    view,
    look,
    select,
    light,
    Q,
    size,
    frame,
    scr,
    get agents() {
      return sim.agents;
    },
    get sel() {
      return sel;
    },
    U,
  };
  frame(0, true);
  frame(16);
  intro.done();
  document.body.classList.add('ready');
  const machine = startMachine({ on: () => yours.set.machine });
  focus = new FocusSprint({
    say: (t, ms) => ui.say(t, ms),
    chime: () => sound.ambienceOn && sound.fx('done', null, 0.75),
    fit: () => machine.fit(),
  });
  startClock({ on: () => yours.set.clock && innerWidth > 820, changed: machine.fit }); // a phone shows its own
  updates = startUpdates({ live: () => true, key: () => control.key, opening: () => control.opening, say: (t) => ui.say(t) });
  setTimeout(hello, window.__test ? 0 : 1900); // the room first
  // their pictures are fetched only once somebody sees the ground floor
  setTimeout(() => (staff.may = true), window.__test ? 0 : 5000);
  if (live) {
    control.opening.then(() => control.key && plugins.load());
    setInterval(() => alerts.tick(), 15e3);
    setInterval(told, 60e3);
    setTimeout(told, 6000);
  }
  ready = true;
  if (late) setTimeout(followUp, window.__test ? 0 : 2500); // the first look around stays smooth
  if (!T.manual) raf = requestAnimationFrame(loop);
}
let lib,
  floors,
  air,
  fx,
  motion,
  things,
  gear,
  body,
  join,
  guest,
  gone,
  demo = null, // the invented office program, only in the demo
  day = 'live', // live: real agents; work: the demo's working day; off: the demo off duty
  known = new Map();
/** The looks to load before the office opens: for the sessions that run now, then for whoever is around. */
function firstLooks(agents) {
  const n = innerWidth < 760 ? 7 : 10,
    out = [],
    add = (id) => id && isLook(id) && !out.includes(id) && out.push(id);
  for (const d of agents) add(lookId(d) || cast.wanted(keyOf({ d, real: true }), new Set(out)));
  for (const id of cast.order(cast.day)) if (out.length < Math.max(n, Math.min(14, agents.length + 1))) add(id);
  return out;
}
/** The coffee robot begins its day. */
function serve() {
  sim.coffee = new Coffee(sim, body, gear, { on: ui.set.coffee });
  sim.coffee.onServed = (o, c) => sim.fun?.treat(o.who, c);
}
/** Fills the room with people. */
function open() {
  sim = new Live(lib, room, scene);
  staff ||= new Staff(lib, room, scene, () => sim.looks(), sim);
  staff.sim = sim;
  sim.visitors = () => (staff.on ? staff.guests.filter((o) => o.p) : []);
  staff.onGuest = guest;
  window.noxdock?.hear((p) => staff.expect(p?.lobby?.waiting));
  teams = new Teams(scene);
  teams.floors = floors;
  sim.onJoin = join;
  sim.onLeave = gone;
  sim.onEvent = () => {};
  sim.onChange = (a) => {
    a.btn._s = a.tag._s = '';
    if (sel === a) panel(true);
  };
  sim.onLook = (a) => {
    if (a.you) return who.show();
    if (a.off) a.name = a.person = sim.fun.nameOf(a);
    else if (a.person) a.person = sim.fun.nameOf(a);
    a.btn.children[0].style.backgroundImage = `url(${face(a.av)})`;
    a.btn._s = a.tag._s = '';
    if (sel === a) panel(true);
    who.show();
  };
  sim.agents.forEach(join);
  sim.gear = gear;
  sim.sound = sound;
  sim.tray = new Tray(sim, things, sound);
  sim.tray.onOffer = (who, tray) => sim.fun?.snack(who, tray);
  if (body) serve();
  else for (const c of gear.cups) c.g.visible = false; // it brings them along
  sim.fun = new Fun(sim, things, sound);
  sim.fun.cam = camera;
  sim.fun.cap = innerWidth < 760 ? 7 : 10;
  ui.attach(sim.fun || null, sim);
  marks();
}
/** The demo's switch between a working day and the office off duty: sessions start or end, and people do what they do in the live office. */
function openDay(kind) {
  if (live || kind === day) return;
  if (replay.on) replay.stop();
  day = kind;
  select(null);
  ui.setFollow(false);
  activity.reset();
  marks();
  demo.day(kind);
  if (kind === 'work') view('desks');
  else if (!calm) ui.setFollow(true);
}
const marks = () => {
  document.body.dataset.day = day;
  $('dayw').setAttribute('aria-pressed', day === 'work');
  $('dayo').setAttribute('aria-pressed', day === 'off');
};
/** The last real picture, also while a replay shows an older one. */
let newest = null;
/** While you present, nothing that could name a client gets any further than this. */
const shownAs = (d) => (yours.set.present ? yours.mask.picture(d) : d);
/** Budgets, unusual costs and limits that the office program noticed. */
async function told() {
  try {
    const r = await call('api/notices', { cache: 'no-store' });
    if (r.ok) alerts.notices(await r.json());
  } catch {
    // the header already says when the office is closed
  }
}
/** The newest picture of the agents, real or pretended. */
function take(d) {
  sim.feed(d);
  evidence.refresh(); // a departed or re-assigned session loses its picture immediately
  syncEvidence();
  // say who is getting up for a new session, unless this is the first look
  if (sim.fun) {
    for (const x of d.agents)
      if (!known.has(x.id) && known.ready && !replay.on && sim.ids.get(x.id)?.person && !x.parent)
        ui.say(`${x.name} has started. ${sim.ids.get(x.id).person} is heading to a desk.`);
    known = new Map(d.agents.map((x) => [x.id, 1]));
    known.ready = true;
  }
  header();
}
let live = false,
  link = 'lost',
  evidenceReady = false,
  evidenceReconnect = null,
  offset = 0,
  stopFeed = null;
const TOOLS = { noxdock: '', 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'OpenCode', gemini: 'Gemini CLI', copilot: 'Copilot CLI', qwen: 'Qwen Code', antigravity: 'Antigravity' };
const sound = new Sound();
function header() {
  const n = sim?.stats?.agents?.length || 0,
    h = $('mode'),
    e = $('empty');
  $('dot').className = !live || replay?.on ? 'demo' : link === 'live' ? 'on' : 'off';
  h.textContent = !live && replay?.on
    ? 'Replay of a made-up day'
    : !live
    ? n ? `Demo, ${n} invented agents` : 'Demo, no session is running'
    : replay?.on
      ? 'Replay of earlier, not live'
    : link !== 'live'
      ? 'No connection with Noxdock. Trying again'
      : n
        ? `Live, ${n} agent${n > 1 ? 's' : ''}`
        : sim?.fun && sim.fun.mode !== 'off'
          ? 'Live, nobody is at work'
          : 'Live, nobody is here yet';
  $('need').hidden = !n;
  $('pend').disabled = !n;
  e.hidden = !(live && link === 'live' && !n);
  const s = sim?.stats;
  $('emptyt').textContent =
    sim?.fun && sim.fun.mode !== 'off'
      ? ''
      : s?.events
        ? ''
        : '';
  $('hook').hidden = !!s?.events;
}
const ago = (ms) => {
    const s = Math.max(0, ms / 1000);
    return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`;
  },
  lasted = (ms) => {
    const s = Math.max(0, ms / 1000);
    return s < 60
      ? `${Math.round(s)} s`
      : s < 3600
        ? `${Math.floor(s / 60)} min`
        : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  };
let factsWere = '';
function livePanel(a) {
  // what a real agent's card says; every word comes from the feed
  const d = a.d,
    st = STATE[a.state],
    now = Date.now() - offset,
    boss = d.parent && sim.stats.agents.find((x) => x.id === d.parent),
    kids = sim.stats.agents.filter((x) => x.parent === d.id),
    used = tokensOf(d.id);
  if ($('pname').dataset.k !== `${d.ai}${d.name}`) {
    $('pname').dataset.k = `${d.ai}${d.name}`;
    named($('pname'), d);
  }
  $('prole').textContent = [
    TOOLS[d.source] || d.role,
    boss ? `helper of ${boss.name}` : d.account !== 'default' ? d.account : '',
    d.provider &&
    !(d.source === 'claude-code' && d.provider === 'Anthropic') &&
    !(d.source === 'codex' && d.provider === 'OpenAI')
      ? d.provider
      : '',
  ]
    .filter(Boolean)
    .join(', ');
  $('pstate').textContent = `${st[0]} for ${lasted(now - d.since)}`;
  $('pstate').style.setProperty('--c', st[1]);
  $('pth').textContent = 'Now';
  const asker = (!d.need && (sim.waiting || []).find((k) => k.parent === d.id && k.state === 'need')) || d; // a helper without a seat
  $('ptask').textContent = asker === d ? d.text : `${asker.name}: ${asker.text}`;
  $('pdoing').textContent = d.ask && $('pdid').hidden ? `You asked: ${d.ask}` : '';
  $('prog').hidden = !d.tasks;
  if (d.tasks) {
    const v = Math.min(1, d.done / d.tasks);
    $('pbar').style.width = v * 100 + '%';
    $('ppc').textContent = `${d.done} of ${d.tasks}`;
  }
  const mine = !replay.on && !yours.set.present; // answering needs the real session and the whole request on screen
  control.show(mine ? asker : null);
  session.card(mine ? d : null);
  if (!mine) $('ask').hidden = true;
  const f = [
    ['Role', roleName(d.job)],
    ['Stuck?', d.stuck === 'failing' && 'The same kind of step keeps failing'],
    ['Folder', d.project],
    ['Computer', d.computer],
    ['Model', d.model],
    ['AI service', d.provider],
    ['Tokens', used && `${short(used.in + used.write)} in, ${short(used.out)} out`],
    ['Steps taken', d.tools],
    ['Failed steps', d.errors],
    ['Helpers', kinds(kids)],
  ].filter((x) => x[1]);
  $('facts').hidden = false;
  const told = JSON.stringify([f, yours.set.present]);
  // only when something is new: a button that is made again under the mouse loses its click
  if (told !== factsWere || !$('facts').childElementCount) $('facts').replaceChildren(
    ...f.flatMap(([k, v]) => {
      const dd = el('dd');
      if (k === 'Folder' && !yours.set.present) {
        const b = el('button', 'copyf', String(v));
        b.type = 'button';
        b.title = 'Click to copy folder name';
        b.onclick = () => navigator.clipboard?.writeText(String(v)).then(() => ui.say('Copied folder name.', 2000), () => {});
        dd.append(b);
      } else dd.textContent = String(v);
      return [el('dt', '', k), dd];
    }),
  );
  factsWere = told;
  // the last 12 minutes, one bar each, from the times in the feed
  const sp = $('pspark');
  if (sp) {
    const logs = d.log || [];
    sp.hidden = !logs.length;
    if (logs.length) {
      const bins = new Array(12).fill(0);
      for (const l of logs) {
        const minsAgo = Math.floor((now - l.ts) / 60000);
        if (minsAgo >= 0 && minsAgo < 12) bins[11 - minsAgo]++;
      }
      const peak = Math.max(1, ...bins);
      sp.replaceChildren(
        ...bins.map((n) => {
          const i = el('i', n ? 'on' : '');
          i.style.height = `${Math.max(14, Math.round((n / peak) * 100))}%`;
          return i;
        }),
      );
    }
  }
  $('plogh').textContent = 'Recent activity';
  $('plog').replaceChildren(
    ...d.log.slice(0, 8).map((l) => {
      const li = el('li');
      li.append(el('span', '', l.text), el('time', '', ago(now - l.ts)));
      return li;
    }),
  );
}
let touched = 0;
for (const e of ['pointermove', 'wheel', 'keydown', 'focus', 'noxdock']) addEventListener(e, () => (touched = performance.now()), { passive: true }); // noxdock: its bar around this page was used
let prev = 0,
  ft = [],
  fn = 0;
const stats = { fps: 0, ms: 0 };
let raf = 0,
  ready = false, // the room has loaded
  resting = 0;
const covers = new Set(); // what hides the room now
/** Saver: a large terminal or the lock covers the room. Nothing is drawn and nobody moves, only the list at the left goes on. */
function rest(cover, by = 'terminal') {
  cover ? covers.add(by) : covers.delete(by);
  const on = covers.size > 0;
  if (on === !!resting) return;
  document.body.classList.toggle('saving', on);
  clearInterval(resting);
  resting = on ? setInterval(aside, 500) : 0;
  cancelAnimationFrame(raf);
  if (on || !ready) return;
  prev = 0;
  ft = [];
  if (!T.manual) loop(performance.now());
}
function aside() {
  if (!ready || document.hidden) return;
  // whoever's session has ended is in the list until they're out of the door, so they go on, unseen and a little faster
  for (let i = 0; i < 20 && sim.agents.some((a) => a.leaving); i++) sim.update(0.05, camera.position);
  roster();
  panel();
}
// The graphics card can forget everything, for example after the computer slept. three.js sends it all again, but tex() let go of the pictures
let lost = false;
$('view').addEventListener('webglcontextlost', () => (lost = true));
$('view').addEventListener('webglcontextrestored', async () => {
  await again();
  lost = renderer.getContext().isContextLost();
  envDirty = 1;
  if (renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
});
function loop(now) {
  if (resting) return;
  raf = requestAnimationFrame(loop);
  if (document.hidden || lost) {
    prev = now;
    return;
  }
  const raw = now - (prev || now - 16),
    least = T.slow || window.__test ? 0 : pace({ idle: now - touched, focus: true, active: !!(you.on || sim.fun?.my || drag.on) });
  if (raw < least) return;
  prev = now;
  if (least < HALF) tune(raw);
  let r = Math.min(raw, 500);
  while (r > 60) {
    frame(50, false, true);
    r -= 50;
  }
  frame(r);
}
function tune(ms) {
  if (fc < 60) return; // let initial shader & texture uploads settle before judging speed
  ft.push(ms);
  if (ft.length < 40 && !(ft.length > 8 && ft.reduce((a, b) => a + b) > 2200)) return;
  const s = [...ft].sort((a, b) => a - b),
    med = s[s.length >> 1];
  stats.ms = med;
  stats.fps = 1000 / med;
  ft = [];
  $('fps').textContent = `${Math.round(stats.fps)} frames a second, ${['', 'light', 'balanced', 'full'][Q.level]} quality`;
  if (!Q.auto || ++fn < 2) return;
  // almost smooth: a slightly smaller picture does it, and every effect stays
  if (med > 18.5 && Q.level > 2 && Q.res === 1) {
    Q.res = 0.85;
    fn = 0;
    size();
  } else if (med > 26) {
    // step down gently one notch at a time so crisp Balanced look is preserved whenever possible
    if (Q.fx && Q.level > 2) Q.fx = false;
    else if (Q.level > 2) Q.level = 2;
    else if (sim.fun && sim.fun.cap > 7) sim.fun.cap = 7;
    else if (Q.level > 1 && med > 52) Q.level = 1;
    else if (Q.res > 0.75 && med > 52) Q.res = Math.max(0.75, Q.res - 0.15);
    else {
      $('slow').hidden = med < 90;
      return;
    }
    fn = 0;
    size();
    document.body.classList.toggle('plain', Q.level < 2);
  }
}
let acc = 0,
  tidy = 0,
  fc = 0;
function frame(ms, first, dry) {
  const dt = ms / 1000;
  fc++;
  renderer.info.reset();
  you.update(dt);
  if (you.a && !sim.below(you.a) && you.a.floor !== level.n) toFloor(you.a.floor);
  // a replay goes faster than life, in steps small enough to walk around things
  for (let i = replay.on ? 3 : 1; i--; ) sim.update(first ? 1 / 60 : dt, camera.position);
  // the ground floor is seen from outside only
  const seen = cam.out || camera.position.z > 0.2;
  room.out.within.visible = seen;
  if (seen && staff.may) {
    staff.may = false;
    staff.come();
  }
  staff.update(first ? 1 / 60 : Math.min(dt, 0.1), seen && shown() === 1, camera.position);
  room.lift.update(Math.min(dt, 0.1));
  floors.update(first ? 1 / 60 : Math.min(dt, 0.1), camera.position, sim);
  dresser.update(dt);
  ui.update(dt);
  sound.office(dt, camera.position, sim);
  if (sim.fun) sound.update(camera.position, HIFI);
  moveCamera(dt);
  gear.theme = LOOK.theme || 'hq';
  gear.update(dt, sim, camera);
  air.puffs.parent.visible = LOOK.air;
  if (LOOK.air) air.update(dt, camera.position, gear.air(sim));
  if ((tidy += dt) > 20) {
    tidy = 0;
    const used = sim.looks();
    for (const a of sim.agents) used.add(a.av);
    if (sim.you) used.add(sim.you.av);
    if (floors.cook) used.add(floors.cook.av);
    for (const o of [...staff.people, ...staff.guests]) used.add(o.av).add(o.want); // Noxdock: or their pictures go while they are there
    if (dresser.on) used.add(dresser.id).add(dresser.want);
    if (sim.fun?.next) used.add(sim.fun.next);
    lib.trim(used);
  }
  room.view.material.uniforms.t.value = calm ? 0 : air.clock = (air.clock || 0) + dt;
  room.country.update(camera, calm ? 0 : air.clock, Q.level, renderer.domElement.height, room.facade ? room.facade.uniforms.rain.value : 0);
  falling.update(calm ? 0 : air.clock, skyNow(), tod, renderer.domElement.height, LOOK.outside && room.country.group.visible);
  if (room.facade) {
    room.facade.uniforms.time.value = calm ? 0 : air.clock;
    room.facade.uniforms.fine.value = Q.level > 2 && LOOK.drops ? 1 : 0;
  }
  room.setBlinds?.(LOOK.theme === 'noc' ? 1 : LOOK.weather === 'clear' && tod > 0.75 ? 0.22 : 0, dt);
  if (!$('cctv').hidden && fc % 15 === 0) {
    const now = new Date();
    $('cctvt').textContent = `CAM-01 · FL-0${level.n + 1} · ${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 8)}`;
  }
  if (LOOK.director && !you.on && !sel && !drag.on && !sim.fun?.my) {
    frame.dirT = (frame.dirT || 0) - dt;
    const urgent = sim.agents.find(asks);
    if (urgent && frame.dirWho !== urgent) {
      frame.dirWho = urgent;
      frame.dirT = 14;
      look([urgent.p.pos.x + 2.4, 1.72, -urgent.p.pos.z + 2.2], [urgent.p.pos.x, 1.15, -urgent.p.pos.z], 1.8);
      mark('');
    } else if (frame.dirT <= 0) {
      frame.dirT = 16;
      const pool = sim.agents.filter((a) => !a.off && (a.state === 'work' || a.state === 'think' || a.state === 'meet'));
      const pickA = pool[(frame.dirN = ((frame.dirN || 0) + 1) % Math.max(1, pool.length))];
      if (pickA) {
        frame.dirWho = pickA;
        const side = pickA.i % 2 ? 2.5 : -2.5;
        look([THREE.MathUtils.clamp(pickA.p.pos.x + side, 1.2, 17.2), 1.75, THREE.MathUtils.clamp(-pickA.p.pos.z + 2.4, 1.2, 9.8)], [pickA.p.pos.x, 1.05, -pickA.p.pos.z], 1.3);
        mark('');
      }
    }
  }
  if (LOOK.realtime && !window.__test && fc % 120 === 0) {
    const ct = clockTod();
    if (Math.abs(ct - tod) > 0.01 || skyKey() !== skyWas) {
      skyWas = skyKey();
      $('tod').value = Math.round(ct * 100);
      light(ct);
    }
  }
  scr.theme = LOOK.theme || 'hq';
  scr.update(first ? 1 : dt, sim);
  evidence.store.prune();
  syncEvidence();
  teams.update(sim, sel, first ? 1 : dt);
  const hi = !cam.out && !indoors(camera.position);
  if (hi !== ceilHidden) showCeil(!hi);
  beyond(hi);
  scene.background.setRGB(0.6 * tod + 0.05, 0.6 * tod + 0.055, 0.59 * tod + 0.07);
  for (const a of sim.agents) {
    a.cap.position.set(a.p.pos.x, a.p.pos.y + (a.seat ? 0.7 : 0.88), a.p.pos.z);
    a.cap.updateMatrixWorld();
  }
  ring.visible = !!sel && sim.seen(sel);
  if (sel) {
    ring.position.set(sel.p.pos.x, sel.p.pos.y + 0.022, sel.p.pos.z);
    ring.material.color.set(asks(sel) ? 0xf09020 : 0x35c7a5);
  }
  const wave = sim.agents.find((a) => asks(a) && a !== sel && sim.seen(a));
  needRing.visible = !!wave;
  if (wave) {
    needRing.position.set(wave.p.pos.x, wave.p.pos.y + 0.024, wave.p.pos.z);
    const pulse = calm ? 1 : 0.96 + 0.14 * (0.5 + 0.5 * Math.sin(performance.now() * 0.0055));
    needRing.scale.set(pulse, 1, pulse);
    needRing.material.opacity = calm ? 0.72 : 0.42 + 0.42 * (0.5 + 0.5 * Math.sin(performance.now() * 0.0055));
  }
  const sunOn = room.sun.intensity > 0.05,
    shEvery = Q.level > 2 ? 2 : Q.level > 1 ? 3 : 4;
  if (first || (sunOn && fc % shEvery === 0)) renderer.shadowMap.needsUpdate = true;
  if (envDirty && performance.now() - (captureEnv.t || 0) > 140) {
    captureEnv.t = performance.now();
    captureEnv();
  }
  if (!dry) {
    const near = Q.level > 2 && !ceilHidden,
      fine = near && Q.fx;
    ao.enabled = Q.ao !== false && near;
    fx.haze = LOOK.shafts ? 1 : 0;
    fx.mirror = LOOK.mirrors ? 1 : 0;
    fx.time = calm ? 0 : air.clock;
    fx.enabled = ao.enabled && fine && !cam.out && (LOOK.shafts || LOOK.mirrors);
    // the next pass puts the contact shadows into the picture as well, which saves two passes over the whole screen
    ao.output = fx.enabled ? GTAOPass.OUTPUT.Off : GTAOPass.OUTPUT.Default;
    ao.needsSwap = !fx.enabled;
    motion.check(dt, ao.enabled && fine && LOOK.motion && !calm);
    reflect(first);
    grade.uniforms.time.value = calm ? 0 : (performance.now() / 1000) % 10;
    composer.render(dt);
    canvas.classList.remove('evidence-flush'); // only show the canvas after a fresh scene is drawn
  }
  acc += ms;
  tags();
  if (acc > 240 || first) {
    acc = 0;
    roster();
    panel();
    if (hover.x >= 0 && !drag.on) {
      hover.a = hit(hover.x, hover.y);
      if (sim.fun?.my) hover.a = hover.thing = null;
      canvas.style.cursor = hover.a || hover.thing || hover.guest || hover.lift ? 'pointer' : 'grab';
      const h = $('hint'),
        o = you.on && !hover.a && !hover.thing && !sim.fun?.my ? you.hover(ray.ray) : null;
      if (you.on && !hover.a && !hover.thing) canvas.style.cursor = o ? 'pointer' : 'default';
      room.lift.lightUp(hover.lift > 0 ? hover.lift : null);
      h.hidden = (!hover.thing && !hover.lift && !o?.name) || !$('thing').hidden;
      $('aim').classList.toggle('on', !!(hover.a || hover.thing || o?.name));
      if (!h.hidden) {
        h.textContent = hover.thing ? ui.label(hover.thing) : hover.lift ? (hover.lift > 0 ? STOPS.find((s) => s[0] === hover.lift)[1] : hover.lift === 'lift' ? 'Lift' : 'Stairs') : o.name;
        h.style.transform = `translate(${hover.x + 14}px,${hover.y + 16}px)`;
      }
    }
  }
}
const ui = new FunUI(
  {
    look: (...a) => you?.on || look(...a),
    cut: (...a) => you?.on || cut(...a),
    snap,
    you: () => you,
    select: (a) => select(a),
    key: () => control.key,
    calm,
    coarse: matchMedia('(pointer: coarse)').matches,
    day: () => tod,
    setDay: (v) => {
      $('tod').value = Math.round(v * 100);
      light(v);
    },
    view: (n) => you?.on || view(n),
    followRobot: () => {
      if (!sim.coffee) return ui.say('The coffee robot is on its way.');
      select(null);
      follow = sim.coffee.as;
      goal.d = Math.min(goal.d, 3.6);
      goal.po = 1.3;
      cam.k = 2.6;
      mark('');
    },
    followTray: () => {
      select(null);
      follow = sim.tray.as;
      goal.d = Math.min(goal.d, 2.8);
      goal.po = 1.25;
      cam.k = 2.6;
      mark('');
    },
    spot: () => ({ x: THREE.MathUtils.clamp(cam.t.x, 0.6, 17.4), z: THREE.MathUtils.clamp(cam.t.z, -10.4, -0.6) }),
    hold: (e, t, side) => {
      held ??= {
        k: calm ? 1 : 0,
        p0: camera.position.clone(),
        t0: cam.t.clone(),
        e: new THREE.Vector3(...e),
        t: new THREE.Vector3(...t),
        side: 0,
      };
      held.side = damp(held.side, side, 5, 1 / 60);
    },
    release: () => {
      if (!held) return;
      held = null;
      const d = camera.position.clone().sub(cam.t);
      cam.d = cam.sd = d.length();
      cam.po = Math.acos(d.y / cam.d);
      cam.az = Math.atan2(d.x, d.z);
    },
  },
  sound,
);
for (const [id, w] of [
  ['pwave', 'wave'],
  ['pcheer', 'cheer'],
  ['pdance', 'dance'],
])
  $(id).onclick = () => sel?.off && sim.fun.ask(sel, w);
const orders = new Orders({ sim: () => sim });
$('pcofb').onclick = () => orders.open(true, sel);
$('ordb').onclick = () => orders.open($('order').hidden, sel);
ui.onOrder = () => orders.open(true);
$('spk').onclick = () => window.noxdock?.sonos();
$('plook').onclick = () => sel && !sel.off && window.noxdock.look(sel.d.id);
$('people').onclick = () => window.noxdock.look();
$('ptt').onclick = () => sel?.off && ui.tennis(sel);
$('offset').onclick = () => ui.open(true);
$('offh').onclick = () => {
  const on = $('offs').classList.toggle('shut');
  $('offh').setAttribute('aria-expanded', !on);
};
$('dayw').onclick = () => openDay('work');
$('dayo').onclick = () => openDay('off');
$('pstart').onclick = () => {
  if (day === 'off') demo.add();
};
$('pend').onclick = () => demo?.end();
document.querySelectorAll('#views button').forEach((b) => (b.onclick = () => view(b.dataset.v)));
$('close').onclick = () => select(null);
$('follow').onclick = () => {
  follow = follow ? null : sel;
  followed();
};
$('need').onclick = nextOne;
startSide();
startEdge();
$('tod').oninput = (e) => {
  if (LOOK.realtime) {
    LOOK.realtime = false;
    picked();
  }
  light(+e.target.value / 100);
};
$('about').onclick = () => {
  $('info').showModal();
  contributors();
};
/** Everybody in contributors.json, which tools/contributors.mjs writes. Names only: a picture would have to come from GitHub. */
async function contributors() {
  if ($('infoc').children.length) return;
  const l = await fetch('contributors.json').then((r) => r.json()).catch(() => []);
  $('infoc').replaceChildren(...l.map((n) => Object.assign(el('a', '', n), { href: `https://github.com/${encodeURIComponent(n)}`, target: '_blank', rel: 'noopener' })));
}
$('pic').onclick = () => {
  picture(); // Automatic may have stepped down since
  $('picd').showModal();
};
$('picx').onclick = () => $('picd').close();
/** Applies the choices under Picture. */
function picture(fresh) {
  if (fresh && T.q === undefined) {
    Q.auto = LOOK.quality === 'auto';
    Q.level = { light: 1, balanced: 2 }[LOOK.quality] || 3;
    Q.res = 1;
    Q.fx = true;
    ft = [];
    fn = 0;
  }
  for (const b of $('picq').children) b.setAttribute('aria-pressed', b.dataset.q === LOOK.quality);
  for (const b of $('picw').children) b.setAttribute('aria-pressed', b.dataset.w === (LOOK.weather || 'clear'));
  for (const b of $('picf').children) b.setAttribute('aria-pressed', b.dataset.f === (LOOK.theme || 'hq'));
  for (const b of $('pico').querySelectorAll('input')) {
    b.checked = LOOK[b.name];
    b.disabled = Q.level < 3 && !['air', 'tags', 'ambience', 'realtime', 'director', 'outside'].includes(b.name);
  }
  if ($('picbrand').value !== (LOOK.brand || '')) $('picbrand').value = LOOK.brand || '';
  const brand = (LOOK.brand || '').trim() || 'Noxdock office';
  document.querySelector('#side header h2').textContent = brand;
  sound.ambienceOn = LOOK.ambience !== false;
  if (room && sim && room.country.full !== LOOK.outside) {
    if (!LOOK.outside) {
      // the terrace goes too, so everybody comes in first
      room.out.wet = true;
      sim.onIn = () => you.run(you.ride('up'));
      sim.callIn();
      if (cam.out || outdoors()) view('overview');
    }
    // off: all of it is taken out of memory, not only hidden
    room.country.dispose();
    room.country = room.city(LOOK.outside);
    const was = room.out.thin;
    room.out.front(LOOK.outside);
    floors.show();
    room.thin = [...room.thin.filter((o) => !was.includes(o)), ...room.out.thin];
    envDirty = 1;
  }
  if (room && sim) {
    const v = LOOK.realtime && !window.__test ? clockTod() : tod;
    if (LOOK.realtime && !window.__test) $('tod').value = Math.round(v * 100);
    light(v);
    room.door?.setBrand?.(brand);
    scr.brand = brand;
    scr.theme = gear.theme = LOOK.theme || 'hq';
    scr.redrawAll(sim);
    gear.drawWorldClocks?.();
  }
  document.body.classList.toggle('plain', Q.level < 2);
  document.body.classList.toggle('nocity', !LOOK.outside);
  size();
}
const who = new Who(() => sim);
const dresser = new Dresser({ lib: () => lib, sim: () => sim, camera, goal, renderer: () => renderer, composer: () => composer });
you = new You({ sim: () => sim, cam, goal, camera, keys, ui, select, who, calm, coarse: matchMedia('(pointer: coarse)').matches, size, sound });
window.noxdock.dress((m) => sim && dresser.show(m));
window.noxdock.tell({ t: 'cast', people: PEOPLE.map((p) => ({ id: p.id, name: p.name, wears: p.wears, sex: sexOf(p.id) })) });
cast.onChange = () => sim && who.show();
const picked = (fresh) => {
  picture(fresh);
  try {
    localStorage.setItem('agent-office.picture', JSON.stringify(LOOK));
  } catch {
    // see LOOK
  }
};
$('picq').onclick = (e) => {
  if (!e.target.dataset.q) return;
  LOOK.quality = e.target.dataset.q;
  picked(true);
};
$('picw').onclick = (e) => {
  if (!e.target.dataset.w) return;
  LOOK.weather = e.target.dataset.w;
  picked();
};
$('picf').onclick = (e) => {
  if (!e.target.dataset.f) return;
  LOOK.theme = e.target.dataset.f;
  picked();
};
$('picbrand').oninput = (e) => {
  LOOK.brand = e.target.value;
  picked();
};
$('pico').onchange = (e) => {
  LOOK[e.target.name] = e.target.checked;
  picked();
};
picture(true);
const control = new Control({ say: (t) => ui.say(t) });
control.onChange = () => {
  if (!control.key) evidence.clear();
  $('taskb').hidden = !control.key;
  board.take(newest?.tasks);
  if (sel) panel(true);
};
const setup = new Setup({ key: () => control.key, opening: () => control.opening, say: (t, ms) => ui.say(t, ms) });
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href]');
  if (a && /^https?:$/.test(a.protocol) && a.origin !== location.origin && control.web(a.href)) e.preventDefault();
});
const terminal = new Terminal({ rest, web: (url) => control.web(url), key: () => control.key, lost: () => control.load(), opening: () => control.opening, say: (t, ms) => ui.say(t, ms), came: (id) => sim?.ids?.get(id) && select(sim.ids.get(id)), add: (x) => board.ask('add', x), board: () => board.show() });
new TermSettings(terminal);
const lock = new Lock({
  key: () => control.key,
  say: (t) => ui.say(t),
  shut() {
    evidence.clear();
    session.recap(null);
    rest(true, 'lock');
    you.release();
    terminal.last = terminal.at;
    terminal.clear();
    alerts.hush(true);
  },
  need: () => alerts.nameless(),
  opened() {
    rest(false, 'lock');
    alerts.hush(false);
    if (control.key) control.load();
    terminal.again();
  },
});
$('termwho').onclick = () => {
  const a = terminal.who.get(terminal.at);
  if (a && sim?.ids?.get(a.id)) select(sim.ids.get(a.id));
};
$('pterm').onclick = () => sel?.d?.term && terminal.show(sel.d.term);
const session = new Session({ control, say: (t, ms) => ui.say(t, ms), find: (id) => sim?.ids?.get(id)?.d, locked: () => lock.locked });
$('taskb').onclick = () => terminal.task();
const board = new Board({
  key: () => control.key,
  see: (id) => sim?.ids?.get(id) && select(sim.ids.get(id)),
  terminal: (id) => terminal.show(id),
  task: () => terminal.task(),
  changes: (t) => session.changes(t),
  reuse: async (t) => {
    await terminal.taskAt(t.dir || '');
    if ($('termask')) {
      $('termask').value = t.text || '';
      $('termask').focus();
    }
  },
});
const plugins = new Plugins({ key: () => control.key, opening: () => control.opening, present: () => yours.set.present });
let focus = null;
const activity = new ActivityFeed({
  select: (id) => sim?.ids?.get(id) && select(sim.ids.get(id)),
  present: () => yours.set.present,
  sprints: () => focus?.sprintsToday || 0,
  say: (t, ms) => ui.say(t, ms),
  onDone: (d, elapsedMs) => {
    focus?.turnDone();
    if (replay?.on || elapsedMs < 20000) return;
    const a = sim?.ids?.get(d.id);
    if (sound.ambienceOn) sound.fx('done', a?.p?.pos || null, 0.65);
    if (!calm && a && things) things.burst(a.p.pos.x, 1.85, a.p.pos.z, 0.35);
  },
});
const palette = new Palette({
  agents: () => sim?.agents || [],
  select: (a) => select(a),
  present: () => yours.set.present,
  hasKey: () => !!control.key,
  tabs: () => terminal.getTabs(),
  openTab: (id) => terminal.show(id),
  newTask: () => terminal.task(),
  newTaskAt: (p) => terminal.taskAt(p),
  openBoard: () => board.show(),
  openFeed: () => activity.open(),
  openFocus: () => focus?.open(),
  openFun: () => ui.open(true),
  openKeys: () => $('keysd')?.showModal(),
  toggleSide: () => {
    const folded = document.body.classList.contains('folded');
    $(folded ? 'rosterb' : 'sidex')?.click();
  },
  toggleTags: () => {
    LOOK.tags = !LOOK.tags;
    picked();
    ui.say(LOOK.tags ? 'Floating names on' : 'Floating names hidden');
  },
  togglePresent: () => {
    $('ypresent').checked = !yours.set.present;
    $('ypresent').dispatchEvent(new Event('change'));
  },
  view: (id) => view(id),
  pinnedFolders: () => terminal.getPinned(),
  recentFolders: () => terminal.getRecent(),
});
$('keysx')?.addEventListener('click', () => $('keysd')?.close());
new Voice({ say: (t, ms) => ui.say(t, ms) }, ['sayt', 'talkt', 'termask']);
const alerts = new Alerts({
  button: $('alert'),
  open: (id) => sim?.ids?.get(id) && select(sim.ids.get(id)),
  say: (t, ms) => ui.say(t, ms),
  rules: () => yours.set.rules,
});
const yours = new Yours({
  say: (t) => ui.say(t),
  mood(m) {
    Object.assign(LOOK, m.look);
    picked();
    ui.set.mode = m.fun;
    if (ui.fun) ui.fun.mode = m.fun;
    ui.save();
    ui.show();
  },
  changed(what) {
    if (what === 'appearance') applyAppearance();
    if (!sim || !scr) return;
    if (what === 'art') scr.hang(yours.set.art);
    if (what === 'present') {
      evidence.clear();
      setTimeout(() => terminal.save()); // a hidden terminal covers nothing
      if (brief.open) brief.close();
      activity.close();
      activity.reset();
      select(null);
      if (newest) {
        const m = shownAs(newest);
        alerts.take(m.agents);
        replay.stop();
        take(m);
        // whoever is on the way out isn't in the feed any more, but still has a name over their head
        if (yours.set.present)
          for (const a of sim.real)
            if (!m.agents.some((x) => x.id === a.d.id)) a.sync(yours.mask.picture({ agents: [a.d] }).agents[0]);
      }
      ui.say(yours.set.present ? 'Names are hidden. Alerts, the lists and the walls show none.' : 'Names show again.');
    }
    scr.redrawAll(sim);
  },
});
startWindows({ bell: $('alert') });
applyAppearance();
$('pitem').replaceChildren(...Object.entries(ITEMS).map(([k, n]) => new Option(n, k)));
$('pitem').onchange = (e) => sel && !sel.off && yours.setItem(keyOf(sel), e.target.value);
const brief = new Brief({
  demo: () => !live,
  week: () => openWork('weeks'),
  sim: () => sim,
  say: (t) => ui.say(t),
  set: () => yours.set,
  free: () => !sel && !you.on && $('fun').hidden && !replay.on,
  clear() {
    select(null);
    ui.open(false);
    ui.setFollow(false);
  },
  changed: () => {},
  party(text) {
    ui.say(text, 8000);
    if (!sim?.fun || calm) return;
    things.burst(9, 1.7, -5, 1);
    for (const a of sim.fun.off().slice(0, 4)) if (!a.seat) sim.fun.ask(a, 'cheer');
  },
});
const replay = new Replay({
  demo: () => !live,
  say: (t, ms) => ui.say(t, ms),
  async clear() {
    evidence.clear();
    if (brief.open) brief.close();
    select(null);
    ui.open(false);
    ui.setFollow(false);
    if (!you.on) view('desks');
  },
  now: () => newest?.agents || [],
  show(f) {
    offset = Date.now() - f.ts;
    sim.replay = true;
    take({ ...shownAs(f), now: f.ts, events: 1 });
  },
  back() {
    select(null);
    sim.replay = false;
    if (live) {
      offset = Date.now() - newest.now;
      return take(shownAs(newest));
    }
    offset = 0;
    take({ now: Date.now(), events: 1, agents: [] });
    if (replay.home) openDay(replay.home);
    replay.home = null;
  },
});
// Only a local, current root session with its reserved desk. Idle breaks do not release the reservation.
const evidence = new EvidencePanel((a) => {
  const d = a?.d, desk = a?.home;
  return live && evidenceReady && link === 'live' && !!control.key && !lock.locked && !replay.on && !yours.set.present && d && !a.off && !a.leaving &&
    !d.parent && !d.computer && desk?.kind === 'desk' && sim?.ids.get(d.id) === a && sim.stats.agents.some((x) => x.id === d.id && x.first === d.first) &&
    (!desk.who || desk.who === a) && !sim.real.some((other) => other !== a && other.home === desk) &&
    scr?.evidenceSurfaces.has(desk.id) ? { id: d.id, first: d.first, desk, key: control.key } : null;
}, syncEvidence);
function syncEvidence() {
  // A previously drawn frame may still show the removed picture, even after releasing its texture.
  if (scr?.shared(evidence.store, sim)) canvas.classList.add('evidence-flush');
}
/** Says once what this is for. About shows it again. */
function hello() {
  if (window.__test) return;
  try {
    if (localStorage.getItem('agent-office.hello')) return;
    localStorage.setItem('agent-office.hello', '1');
  } catch {
    // then it shows each time
  }
  $('hello').showModal();
}
$('why').onclick = () => {
  $('info').close();
  $('hello').showModal();
};
$('hellox').onclick = () => $('hello').close();
$('helloa').onclick = () => {
  $('hello').close();
  if (!alerts.on) alerts.set(true);
};
$('infox').onclick = () => $('info').close();
start().catch((e) => {
  console.error(e);
  if (!document.body.classList.contains('failed')) failed('The office could not load.');
});
