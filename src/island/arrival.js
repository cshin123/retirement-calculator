import { clamp, mix, smooth, track } from './math.js';

/**
 * When things happen on the way in, in seconds after the gate starts to open. The two cuts land
 * on beats of the fanfare, which has its first big chord 0.6 seconds after it starts.
 */
export const ARRIVAL = {
  doorsOpen: [0.3, 2.9],
  fanfare: 2.4,
  islandRises: 2.8,
  riseSeconds: 9.6,
  /** The camera cuts to a close shot from the side, then to a wide one. */
  cuts: [6, 9],
  sunrise: [3, 13],
  fireworks: 12.4,
  /** Once the fanfare's last chord has died down. */
  welcome: 12.6,
  /** One full turn around the island. */
  turns: [10, 31],
  settles: [29.5, 33],
  controlsReturn: 32,
  end: 33,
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

/** From 0 to 1 at a steady speed, apart from a soft start and stop. */
function glide(from, to, time) {
  const soft = 3 / (to - from);
  const t = clamp((time - from) / (to - from), 0, 1);
  const eased = (u) => (u < soft ? u ** 2 / (2 * soft) : u - soft / 2);
  const speed = 1 / (1 - soft);
  return t < 0.5 ? eased(t) * speed : 1 - eased(1 - t) * speed;
}

/** How far the gate stands behind the spot where the camera ends up, so it never blocks the view. */
export const GATE_BEHIND = 70;

/**
 * @typedef {object} CameraSpot Where the camera is on the way in.
 * @property {number} distance How far from the middle of the island.
 * @property {number} height
 * @property {number} turn The angle away from the line through the gate.
 * @property {number} aim How high up it looks.
 */

/**
 * The full way in: through the gate, two slow shots of the island rising, then a wide one that
 * goes all the way around it.
 *
 * @param {number} time Seconds since the gate started to open.
 * @param {number} home How far back the camera ends up.
 * @param {number} approach How far in front of the gate it starts.
 * @returns {CameraSpot}
 */
export function cameraOnArrival(time, home, approach) {
  const gate = home + GATE_BEHIND;
  const [toSide, toWide] = ARRIVAL.cuts;
  if (time < toSide) {
    return {
      distance: track(time, [
        [0, gate + approach],
        [1.4, gate + approach * 0.8],
        [3.1, gate - 6],
        [toSide + 1, home * 0.72],
      ]),
      height: 6 + smooth(0, toSide, time) * 2,
      turn: 0,
      aim: mix(29, 17, smooth(1, 4, time)),
    };
  }
  if (time < toWide) {
    const along = (time - toSide) / (toWide - toSide);
    return {
      distance: home * mix(0.56, 0.5, along),
      height: mix(4, 6, along),
      turn: mix(0.62, 0.86, along),
      aim: mix(14, 22, along),
    };
  }
  // End-on the island looks smaller, so the camera comes closer there.
  const turn = Math.PI * 2 * glide(...ARRIVAL.turns, time);
  const start = ARRIVAL.turns[0] + 3;
  return {
    distance: home * (0.9 - 0.2 * Math.sin(turn) ** 2),
    height: track(time, [
      [toWide, 9],
      [start, 15],
      [22, 42],
      [ARRIVAL.end, 70],
    ]),
    turn,
    // Leaves sky above the peak for the welcome.
    aim: track(time, [
      [toWide, 17],
      [ARRIVAL.welcome, 25],
      [ARRIVAL.welcome + 4, 25],
      [ARRIVAL.welcome + 8, 16],
    ]),
  };
}

/** @returns {CameraSpot} */
export function cameraOnShortArrival(time, home) {
  const { settles, end } = SHORT_ARRIVAL;
  return {
    distance: track(time, [
      [0, home + GATE_BEHIND - 10],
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
