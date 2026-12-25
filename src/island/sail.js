/** Where the boat is and how it sits on the water. No drawing here: see boat.js. */

import { mix } from './math.js';

/** Two straight runs along the shore, joined by wide turns, like a racetrack. */
const COURSE = { x: -28, z: 70, run: 62, turn: 11 };
const SPEED = 2.3;
const ARC = Math.PI * COURSE.turn;
const LAP = 2 * COURSE.run + 2 * ARC;
/** The way the wind blows, toward the island and a little along it. */
const WIND = { x: 0.45, z: -0.89 };

/** @returns {{x: number, z: number, heading: number}} A heading of 0 points along x. */
export function courseAt(time) {
  const { x, z, run, turn } = COURSE;
  const far = (((time * SPEED + 58) % LAP) + LAP) % LAP;
  if (far < run) return { x: x - run / 2 + far, z: z + turn, heading: 0 };
  if (far < run + ARC) {
    const a = (far - run) / turn;
    return { x: x + run / 2 + Math.sin(a) * turn, z: z + Math.cos(a) * turn, heading: a };
  }
  if (far < 2 * run + ARC) {
    return { x: x + run / 2 - (far - run - ARC), z: z - turn, heading: Math.PI };
  }
  const a = (far - 2 * run - ARC) / turn;
  return { x: x - run / 2 - Math.sin(a) * turn, z: z - Math.cos(a) * turn, heading: Math.PI + a };
}

/**
 * How the boat sits: it rides up and over the waves, bow first, and leans away from the wind.
 *
 * @param {number} time
 * @param {number} storm From 0, calm, to 1.
 */
export function sailBoat(time, storm = 0) {
  const { x, z, heading } = courseAt(time);
  const rough = 1 + storm * 1.8;
  // Its own right-hand side is (sin h, cos h). A positive number is wind from its left.
  const across = WIND.x * Math.sin(heading) + WIND.z * Math.cos(heading);
  const along = WIND.x * Math.cos(heading) - WIND.z * Math.sin(heading);
  const swell = time * 1.25;
  return {
    x,
    z,
    heading,
    y: (Math.sin(swell) * 0.17 + Math.sin(swell * 0.53 + 1) * 0.1) * rough,
    // A quarter turn behind the swell, so the bow lifts as the wave comes up under it.
    pitch: (Math.cos(swell) * 0.055 + Math.sin(swell * 1.7) * 0.012) * rough,
    lean: across * mix(0.13, 0.24, storm) + Math.sin(swell * 0.8 + 2) * 0.03 * rough,
    /** How far the boom swings out to the side away from the wind. */
    boom: across * mix(0.45, 0.95, (along + 1) / 2),
    /** How full the sails are, and on which side. */
    fill: across,
  };
}
