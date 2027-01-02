// How the page talks to the office program. The demo puts an invented one in its place (demo.js), so everything else on the page is
// the same code in both, and nothing the demo does can reach the real program.
/** The office on a website, for looking around: always the demo, and it never asks for an office program. tools/preview.mjs sets it. */
export const PREVIEW = typeof document !== 'undefined' && document.documentElement.hasAttribute('data-preview');
let made = null;
// Noxdock: there is no office program behind this page. Whatever asks for one hears that, and stays away
const nothing = async () => new Response('{"error":"Not in Noxdock"}', { status: 404, headers: { 'content-type': 'application/json' } });
export const call = (url, init) => (made ? made.fetch(url, init) : nothing());
export const pretendWith = (x) => (made = x);
/** Where something is kept in this browser. What you do in the demo never mixes with your own office. */
export const place = (key) => (made ? `${key}.demo` : key);
