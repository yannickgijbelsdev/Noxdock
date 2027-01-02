// Noxdock: the picture of the agents comes from the page around this one, see noxdock.js.
export function officeFeed() {
  return {
    start({ onData, onStatus }) {
      let on = true;
      window.noxdock.hear((picture, lost) => {
        if (!on) return;
        onStatus(lost ? 'lost' : 'live');
        if (!lost && picture) onData(picture);
      });
      return () => (on = false);
    },
  };
}
/** Who is there, from the first picture. */
export async function hasFeed() {
  return (await window.noxdock.first()).agents;
}
