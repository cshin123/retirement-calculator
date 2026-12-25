import { smooth, track } from './math.js';

/** When things happen on the way in, in seconds after the gate starts to open. */
export const ARRIVAL = {
  doorsOpen: [0.3, 2.9],
  /** Out of the gate, just before the island rises. */
  welcome: 3.1,
  islandRises: 3.3,
  riseSeconds: 2.7,
  sunrise: [2.4, 6.2],
  fireworks: 5.6,
  settles: [5.6, 8.6],
  controlsReturn: 7.6,
  end: 8.6,
};

/** Returning visitors start here, already through the gate with the island about to rise. */
export const SHORT_ARRIVAL_START = 3.2;

/** How far the gate stands behind the spot where the camera ends up, so it never blocks the view. */
export const GATE_BEHIND = 70;

/**
 * Where the camera is on the way in, measured from the middle of the island.
 *
 * @param {number} time Seconds since the gate started to open.
 * @param {number} home How far back the camera ends up.
 * @param {number} approach How far in front of the gate it starts.
 * @returns {{distance: number, height: number, turn: number}} `turn` is the angle away from
 *   the line through the gate, which is nothing until the camera is well past it.
 */
export function cameraOnArrival(time, home, approach) {
  const gate = home + GATE_BEHIND;
  return {
    distance: track(time, [
      [0, gate + approach],
      [1.4, gate + approach * 0.8],
      [3.1, gate - 6],
      [5.2, home * 0.66],
      [7, home * 0.7],
      [ARRIVAL.end, home],
    ]),
    height: track(time, [
      [0, 6],
      [3.1, 7],
      [5.2, 9],
      [7, 34],
      [ARRIVAL.end, 70],
    ]),
    turn: -0.55 * smooth(3.4, 5.8, time) * (1 - smooth(5.8, ARRIVAL.end, time)),
  };
}
