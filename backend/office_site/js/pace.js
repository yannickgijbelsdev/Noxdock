// How often the room is drawn. The graphics card does nearly all the work here, so a picture that nobody needs is heat and battery.
export const FULL = 0,
  SMOOTH = 11, // at most 60 to 90 a second: on a screen with 120 or more it draws every second one
  HALF = 30; // about 30 a second
/** The least time between two pictures, in ms. idle: ms since somebody did something here, focus: whether you work in this window,
    active: you walk or play, so that every picture counts. */
export function pace({ idle, focus, active }) {
  if (active) return FULL;
  if (!focus) return idle > 4e3 ? HALF : SMOOTH;
  if (idle > 60e3) return HALF; // the window is open, but you only have it in view
  return idle > 2e3 ? SMOOTH : FULL;
}
