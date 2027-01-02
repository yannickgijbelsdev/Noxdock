// What every window has in common, and the settings: one window with sections. Each section is a dialog of its own, so the code
// that fills it stays where it was. The list of sections moves into whichever is open.
const $ = (i) => document.getElementById(i);
const SECTIONS = { setup: 'setupb', yours: 'yoursb', termset: 'termsetb', lockset: 'locksetb', alertd: 'alertsb', plugs: 'plugsb', picd: 'pic', info: 'about' };
/** bell: the button that turns alerts on. */
export function startWindows({ bell }) {
  const rail = $('rail'),
    parts = Object.keys(SECTIONS).map($);
  let last = '';
  $('gear').onclick = () => {
    const may = !document.body.classList.contains('present'); // it shows names
    $(SECTIONS[last === 'setup' || !last ? (may ? 'setup' : 'yours') : last]).click();
  };
  rail.addEventListener('click', (e) => e.target.closest('dialog[open] [aria-current=true]') && e.stopPropagation(), true); // it's open already
  $('alertsb').onclick = () => $('alertd').open || $('alertd').showModal();
  $('alertx').onclick = () => $('alertd').close();
  const tell = () => ($('abell').checked = bell.getAttribute('aria-pressed') === 'true');
  $('abell').onchange = () => bell.click();
  new MutationObserver(tell).observe(bell, { attributes: true, attributeFilter: ['aria-pressed'] });
  tell();
  /** A section has opened: the list goes along, and the one before closes. */
  const opened = (d) => {
    const from = parts.find((x) => x !== d && x.open);
    d.classList.toggle('still', !!from);
    from?.close();
    d.prepend(rail);
    rail.hidden = false;
    last = d.id === 'info' ? last : d.id;
    for (const [id, b] of Object.entries(SECTIONS)) $(b).setAttribute('aria-current', id === d.id);
  };
  for (const d of parts) new MutationObserver(() => d.open && opened(d)).observe(d, { attributes: true, attributeFilter: ['open'] });
  // a click beside a window closes it, but not when it began inside, for example while marking text. The game stays
  let began = null;
  addEventListener('pointerdown', (e) => (began = e.target), true);
  for (const d of document.querySelectorAll('dialog.win:not(#arcd)'))
    d.addEventListener('click', (e) => {
      if (e.target !== d || began !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
    });
}
