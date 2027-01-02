// Folds the sidebar away and back. A small button stays and says when somebody needs you, so nothing is missed.
// Also how wide the panels at the right are: you drag their edge.
import { place } from './office.js';
const $ = (i) => document.getElementById(i),
  KEY = 'agent-office.side',
  WIDE = 'agent-office.wide',
  C = document.body.classList;
export function startSide() {
  let folded = false;
  try {
    folded = JSON.parse(localStorage.getItem(KEY))?.folded === true;
  } catch {
    // private windows may refuse storage: it's open then
  }
  const draw = () => {
    C.toggle('folded', folded);
    $('rosterb').setAttribute('aria-expanded', innerWidth > 820 ? !folded : C.contains('roster'));
  };
  function fold(on, by) {
    folded = on;
    try {
      localStorage.setItem(KEY, JSON.stringify({ folded }));
    } catch {
      // see above
    }
    draw();
    if (by) $(on ? 'rosterb' : 'sidex').focus({ preventScroll: true });
  }
  $('sidex').onclick = () => fold(true, true);
  $('rosterb').onclick = () => {
    if (innerWidth > 820) return fold(false, true);
    C.toggle('roster'); // on a small screen the list opens over the room and closes with the same button
    draw();
  };
  addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'b' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || innerWidth <= 820) return;
    if (e.target.closest?.('input,textarea,select,#term') || document.querySelector('dialog[open]') || C.contains('playing')) return;
    fold(!folded);
  });
  addEventListener('resize', draw);
  draw();
}
/** The edge of whichever panel is open at the right. The limits are in the styles (--pwide), so a small window never loses what you chose. */
export function startEdge() {
  const grip = $('pgrip'),
    all = ['panel', 'fun', 'brief'].map($),
    root = document.documentElement.style,
    open = () => all.find((x) => x.offsetHeight);
  let wide = 0; // 0: the usual width
  const set = (w) => {
      wide = Math.round(w) || 0;
      wide ? root.setProperty('--pw', `${wide}px`) : root.removeProperty('--pw');
    },
    keep = () => {
      try {
        wide ? localStorage.setItem(place(WIDE), wide) : localStorage.removeItem(place(WIDE));
      } catch {
        // private windows may refuse storage
      }
    },
    // what you drag past a limit isn't kept: the next drag starts at the edge you see
    drop = () => {
      if (wide && open()) set(open().offsetWidth);
      keep();
    };
  try {
    set(Number(localStorage.getItem(place(WIDE))));
  } catch {
    // see above
  }
  const draw = () => {
      const p = open();
      grip.hidden = !p;
      if (!p) return;
      root.setProperty('--ph', `${p.offsetHeight}px`);
      grip.setAttribute('aria-valuenow', p.offsetWidth);
    },
    see = new ResizeObserver(draw);
  for (const x of all) see.observe(x, { box: 'border-box' });
  grip.onpointerdown = (e) => {
    if (e.button || !open()) return;
    e.preventDefault(); // or it would select the text that it passes
    const from = open().offsetWidth,
      x = e.clientX;
    grip.setPointerCapture(e.pointerId);
    grip.classList.add('on');
    grip.onpointermove = (m) => set(from + x - m.clientX);
    grip.onpointerup = grip.onpointercancel = () => {
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
      grip.classList.remove('on');
      drop();
    };
  };
  grip.ondblclick = () => (set(0), keep());
  grip.onkeydown = (e) => {
    const d = { ArrowLeft: 40, ArrowRight: -40 }[e.key];
    if (!d || !open()) return;
    e.preventDefault();
    e.stopPropagation(); // the room listens to arrows
    set(open().offsetWidth + d);
    drop();
  };
}
