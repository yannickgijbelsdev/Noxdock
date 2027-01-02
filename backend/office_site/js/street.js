// Where things are outside, in the page's metres: x along the front of the building, z away from it, y up. The office is on the
// second storey, so the ground is below its floor. No imports here: nav.js and the shaders both need it.
export const GROUND = -4.2;
/** The lift on the ground floor, under the one in the lobby upstairs, and the entrance. */
export const LIFT = { x: 18.95, z: -8.045, w: 1, h: 2.12 };
export const DOOR = { x: 18.95, z: -0.05, w: 1.9, h: 2.5 };
/** The paved terrace: x0, z0, x1, z1. Then the street: from kerb to kerb, the streets that cross it, and the crossing on foot. */
export const TERRACE = [-3.6, 0, 26.5, 7.2];
export const ROAD = [10.2, 18.6];
export const CROSS = [[-33, -24], [40, 49]];
export const ZEBRA = [21.6, 24.8];
/**
 * Noxdock: bus stops. x: the middle of the shelter, back: its back wall, face: which way it opens, along z. bus: where the middle of the
 * bus stands, dir: which way it drives. Its front door is 4.7 m ahead of the middle.
 */
export const SHELTERS = [
  { x: -9.6, back: 8.0, face: 1, bus: -6.2, dir: -1 },
  { x: 0, back: 20.9, face: -1, bus: -3.2, dir: 1 },
];
/** Benches: places to sit like the sofas indoors, two to a bench. Then where each bench stands. */
export const SEAT = 0.43;
export const STANDS = [[4.85, 3.35], [12.35, 3.35]];
export const BENCHES = STANDS.flatMap(([x, z]) => [-0.5, 0.5].map((d) => ({ x: x + d, z, yaw: 0, y: GROUND })));
/** Lamps along the street, every so many metres, and the trees on both sides of it. */
export const POLE_STEP = 22;
export const POLES = [-5.5, 16.5, 38.5, -49.5, -71.5, -93.5, 60.5, 82.5, 104.5].map((x) => [x, ROAD[0] - 0.5]);
export const STREET_TREES = [
  ...[-15, 0.8, 27.2, 32.8, -44, -56, -80, 55, 70, 92].map((x) => [x, ROAD[0] - 1.15]),
  ...[-17, -5.5, 6.5, 13.6, 29.5, -42, -60, -84, 54, 72, 90].map((x) => [x, ROAD[1] + 1.15]),
];
/** Planters with tall grass: middle x, z, length, depth. Low lamps: x, z. */
export const PLANTERS = [
  [1.3, 1.15, 2.6, 0.8],
  [8.6, 1.15, 5.2, 0.8],
  [15.0, 1.15, 2.6, 0.8],
  [22.3, 1.15, 1.7, 0.8],
  [8.6, 4.1, 1.9, 0.9],
];
export const LAMPS = [
  [16.6, 6.4],
  [21.3, 6.4],
];
/** What stands in the way, for nav.js: x0, y0, x1, y1 in plan metres, where outside is at negative y. */
export const BLOCKS = [
  ...PLANTERS.map(([x, z, w, d]) => [x - w / 2, -z - d / 2, x + w / 2, -z + d / 2]),
  ...STANDS.map(([x, z]) => [x - 1.1, -z - 0.27, x + 1.1, -z + 0.27]),
  ...LAMPS.map(([x, z]) => [x - 0.08, -z - 0.08, x + 0.08, -z + 0.08]),
  ...STREET_TREES.map(([x, z]) => [x - 0.6, -z - 0.6, x + 0.6, -z + 0.6]),
  ...POLES.map(([x, z]) => [x - 0.1, -z - 0.1, x + 0.1, -z + 0.1]),
];
/** Whether somebody can walk there: the terrace and the pavement in front of it, not the road. */
export const outsideFloor = (x, z) => x > TERRACE[0] + 0.5 && x < TERRACE[2] - 0.5 && z > 0.7 && z < ROAD[0] - 0.35;
