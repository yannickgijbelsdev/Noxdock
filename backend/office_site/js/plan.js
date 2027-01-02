// Noxdock: what stands where on the two storeys above the office. They have the same walls, windows, lift and kitchen as the office and
// use the same metres, so a place on a map is a place on every storey. Plan metres: x along the front, y away from the street.
/** From floor to floor. */
export const HIGH = 4;
/** What you look at: 1 the office, 2 the office above it, 3 the restaurant. out: you are down in the street. */
export const view = { n: 1, out: false };
export const shown = () => (view.out ? 1 : view.n);
export const NAMES = { 1: 'Office', 2: 'Second office', 3: 'Restaurant' };

/** The two blocks of four desks that the model has, and how far the copies on the second floor are from them. */
export const COPIES = [
  { from: [6.3, 1.5, 10.7, 5.1], by: [-5.9, 0], desks: [0, 1, 2, 3] }, // where the sofas are downstairs
  { from: [11.1, 1.5, 15.5, 5.1], by: [7.35, -0.3], desks: [4, 5, 6, 7] }, // where the servers are downstairs
];
export const MORE_DESKS = COPIES.map(({ by }, i) => [[6.9, 2.5, 10.1, 4.1], [11.7, 2.5, 14.9, 4.1]][i].map((v, k) => v + by[k % 2]));
/** The desks that only the second floor has, made from the seats and screens of the model. Their numbers go on after the 14 seats. */
export function moreDesks(layout) {
  const seats = [],
    screens = [];
  for (const { by, desks } of COPIES)
    for (const d of desks) {
      const s = layout.seats[d],
        n = 14 + seats.length,
        move = (p) => [p[0] + by[0], p[1] + by[1]];
      seats.push({ ...s, id: n, n, like: d, p: move(s.p), origin: move(s.origin) });
      for (const q of layout.screens) if (q.desk === d) screens.push({ ...q, desk: n, id: q.id.replace(/^d\d+/, `d${n}`) });
    }
  return { seats, screens };
}

/** The tables of the restaurant: middle, length and width. Chairs stand along the two long sides. */
export const DINING = [
  ...[2.1, 7.2, 10.7, 14.2].flatMap((x) => [{ x, y: 1.75, l: 1.3, w: 0.8, n: 2 }, { x, y: 4.25, l: 1.3, w: 0.8, n: 2 }]),
  { x: 20.55, y: 2.35, l: 2.9, w: 0.9, n: 4 },
];
export const TABLES = DINING.map(({ x, y, l, w }) => [x - l / 2, y - w / 2, x + l / 2, y + w / 2]);
/** A chair: plan x and y, and the way it faces. The last ones are around the table in the glass room. */
export const CHAIRS = [
  ...DINING.flatMap(({ x, y, l, w, n }, t) =>
    Array.from({ length: n }, (_, i) => x - l / 2 + ((i + 0.5) * l) / n).flatMap((cx) => [[cx, y - w / 2 - 0.2, 0, 1, t], [cx, y + w / 2 + 0.2, 0, -1, t]]),
  ),
  ...[7.6, 8.5, 9.4].flatMap((y) => [[1.72, y, 1, 0, -1], [3.48, y, -1, 0, -1]]),
];
/** Where you order, in front of the counter. */
export const COUNTER = [7.2, 8.7, 10.3].map((x) => ({ x, z: -7.42, yaw: Math.PI }));
