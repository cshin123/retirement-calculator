import { clamp, smooth, track } from './math.js';

/** When things happen on the way in, in seconds after the gate starts to open. */
export const ARRIVAL = {
  doorsOpen: [0.5, 4.7],
  /** The fanfare's first big chord, in the gateway. The music builds up to it from the start. */
  fanfare: 5.3,
  /** Going through the dawn behind the doors: when it fills the view, and when it has cleared. */
  throughLight: [4.8, 5.3, 5.35, 6.3],
  islandRises: 5.4,
  riseSeconds: 10,
  sunrise: [5.6, 16.6],
  fireworks: 15.8,
  /** As the fanfare melts into the tune. */
  welcome: 16.2,
  settles: [41.4, 46.1],
  controlsReturn: 45.1,
  end: 46.1,
};

/** For anyone who opens the 3D page again: no gate, just the island rising. */
export const SHORT_ARRIVAL = {
  islandRises: 0.1,
  riseSeconds: 2.3,
  sunrise: [-0.7, 2.5],
  settles: [2, 4.5],
  controlsReturn: 3.7,
  end: 4.5,
};

/** How much of the island's rise is done, from 0 to 1. It starts briskly and comes to a slow stop. */
export function risenBy(time, { islandRises, riseSeconds }) {
  return 1 - (1 - clamp((time - islandRises) / riseSeconds, 0, 1)) ** 1.4;
}

/**
 * How far out the gate stands. A narrow screen ends up far back, and a gate out there would make
 * for a rush to the island.
 *
 * @param {number} home How far back the camera ends up.
 */
export const gateDistance = (home) => Math.min(home, 290) + 70;

/** The camera's place is averaged over this long, which rounds off every change of pace. */
const SOFTENED_OVER = 0.6;
const SOFTENING_STEPS = [-0.5, -0.25, 0, 0.25, 0.5];

/**
 * @typedef {[number, number, number]} Point x, y and z.
 *
 * @typedef {object} Sights What the camera visits, where it stands once the island is up.
 * @property {Point} middle The middle of the island.
 * @property {Point} flag
 * @property {Point} hiker
 * @property {Point} lighthouse
 * @property {Point} house
 */

/**
 * The full way in, as one unbroken move: through the gate, close to the flag as it breaks the
 * water, back to see the island rise, then once around it with a close look at the hiker, the
 * lighthouse and the house.
 *
 * @param {object} view
 * @param {number} view.home How far back the camera ends up.
 * @param {number} view.angle Which side of the island it ends up on.
 * @param {number} view.approach How far in front of the gate it starts.
 * @param {number} view.sunkenBy How far down the island starts.
 * @param {Sights} sights
 * @returns {(time: number) => {eye: Point, look: Point}}
 */
export function planFlight({ home, angle, approach, sunkenBy }, sights) {
  const { middle, flag, hiker, lighthouse, house } = sights;
  const gate = gateDistance(home);
  // A narrow screen ends up far back. Going around from there would be a rush.
  const wide = Math.min(home * 0.88, 270);
  const sunkenAt = (time) => sunkenBy * (1 - risenBy(time, ARRIVAL));

  /** Around the island: `turn` is the angle from where the camera ends up. */
  const around = (time, distance, turn, height, aim) => ({
    time,
    distance,
    turn,
    height,
    look: [middle[0], aim, middle[2]],
  });
  /** Close to something, on its `turn` side. */
  const closeTo = (time, [x, y, z], distance, turn, above) => {
    const side = angle + turn;
    const dx = x - Math.sin(side) * distance - middle[0];
    const dz = z + Math.cos(side) * distance - middle[2];
    const seen = Math.atan2(-dx, dz) - angle;
    const level = y - sunkenAt(time);
    return {
      time,
      distance: Math.hypot(dx, dz),
      // The same angle, counted on from the turns before it.
      turn: seen + Math.round((turn - seen) / (Math.PI * 2)) * Math.PI * 2,
      height: Math.max(4, level + above),
      look: [x, level, z],
    };
  };

  const stops = [
    // Low over the water, slow at first, then faster and through.
    around(0, gate + approach, 0, 5.4, 28),
    around(2.4, gate + approach * 0.66, 0, 4.4, 22),
    around(5.7, gate - 6, 0, 6.5, 17),
    around(7.4, gate - 74, 0, 8, 17),
    closeTo(10.6, flag, 58, -0.12, 0),
    closeTo(12.4, flag, 50, 0.12, 3),
    around(16, wide, 0.3, 12, 22),
    around(18.2, wide * 0.94, 0.62, 16, 22),
    closeTo(22, hiker, 27, 1.25, 4),
    closeTo(24, hiker, 24, 1.6, 5),
    around(28.4, wide * 0.8, 2.95, 38, 18),
    closeTo(32.8, lighthouse, 46, 4.0, 3),
    closeTo(34.8, lighthouse, 42, 4.4, 4),
    closeTo(37.8, house, 40, 5.75, 9),
    closeTo(41, house, 38, 6.05, 11),
    around(ARRIVAL.end, home, Math.PI * 2, 70, 17),
  ];
  const line = (pick) => stops.map((stop) => [stop.time, pick(stop)]);
  const lines = [
    line(({ distance }) => distance),
    line(({ turn }) => turn),
    line(({ height }) => height),
    ...[0, 1, 2].map((axis) => line(({ look }) => look[axis])),
  ];

  return (time) => {
    const [distance, turn, height, ...look] = lines.map(
      (points) =>
        SOFTENING_STEPS.reduce((sum, step) => sum + track(time + step * SOFTENED_OVER, points), 0) /
        SOFTENING_STEPS.length,
    );
    const side = angle + turn;
    return {
      eye: [middle[0] - Math.sin(side) * distance, height, middle[2] + Math.cos(side) * distance],
      look,
    };
  };
}

/**
 * @param {number} time Seconds since the island started to rise.
 * @param {number} home How far back the camera ends up.
 * @returns {{distance: number, height: number, turn: number, aim: number}} `turn` is the angle
 *   away from where the camera ends up, and `aim` is how high up it looks.
 */
export function cameraOnShortArrival(time, home) {
  const { settles, end } = SHORT_ARRIVAL;
  return {
    distance: track(time, [
      [0, home + 60],
      [settles[0], home * 0.7],
      [end, home],
    ]),
    height: track(time, [
      [0, 7],
      [settles[0], 12],
      [end, 70],
    ]),
    turn: -0.5 * smooth(0.2, 2, time) * (1 - smooth(settles[0], end, time)),
    aim: 17,
  };
}
