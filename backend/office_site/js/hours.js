// Noxdock: at night the office is closed. The chef, the desk downstairs and visitors are gone and the lights are low; the agents work on,
// and so do colleagues who really are signed in. Noxdock has no opening hours, so these are fixed.
export const OPEN = 7,
  SHUT = 22;
/** The time where the viewer is. __hour: for trying it out. */
export const hour = () => window.__hour ?? new Date().getHours() + new Date().getMinutes() / 60;
/** Noxdock: how busy the street is, 1 by day. */
export const crowd = (h = hour()) => (h >= 22 || h < 6 ? 0.25 : h < 7 ? 0.5 : h >= 19 ? 0.65 : 1);
export const closed = () => hour() >= SHUT || hour() < OPEN;
