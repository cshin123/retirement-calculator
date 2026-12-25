/** Where each bird is and what its wings are doing. No drawing here: see birds.js. */
import { clamp, mix, smooth } from './math.js';

const TAU = Math.PI * 2;
const MOMENT = 0.05; // seconds either side of now, to see which way a bird is going

const FLOCK = { x: 6, y: 50, z: 14, wide: 62, deep: 46, speed: 0.15 };

/** The lead bird's way around the island, and the birds behind it in a loose V. */
function inFlock(row, side) {
  const wander = row * 2.1 + side;
  return (time) => {
    const turn = (time - row * 0.55) * FLOCK.speed + 1;
    const aside = side * row * 4 + (row && Math.sin(time * 0.43 + wander) * 0.8);
    return [
      FLOCK.x + Math.cos(turn) * (FLOCK.wide + aside),
      FLOCK.y + Math.sin(turn * 2) * 3 + Math.sin(time * 0.6 + wander) * 0.7,
      FLOCK.z + Math.sin(turn) * (FLOCK.deep + aside),
    ];
  };
}

/** Wheeling around a place, rising and sinking as gulls do. */
function around(place, { radius, height, seconds, start }) {
  return (time, places) => {
    const turn = start + (time * TAU) / seconds;
    const reach = radius + Math.sin(time * 0.31 + start) * 1.6;
    const { x, y, z } = places[place];
    return [
      x + Math.cos(turn) * reach,
      y + height + Math.sin(time * 0.47 + start * 2) * 1.4,
      z + Math.sin(turn) * reach,
    ];
  };
}

/** A negative number of seconds goes around the other way. */
export const BIRDS = [
  { size: 1.2, at: inFlock(0, 0) },
  ...[1, 2, 3].flatMap((row) => [-1, 1].map((side) => ({ size: 1.1, at: inFlock(row, side) }))),
  { size: 0.95, at: around('lighthouse', { radius: 13, height: 17, seconds: 11, start: 0 }) },
  { size: 0.9, at: around('lighthouse', { radius: 17, height: 21, seconds: 14, start: 2.4 }) },
  { size: 0.95, at: around('lighthouse', { radius: 15, height: 12, seconds: -13, start: 4.3 }) },
  { size: 0.9, at: around('boat', { radius: 8, height: 12, seconds: 8, start: 1 }) },
  { size: 0.85, at: around('boat', { radius: 10, height: 14.5, seconds: 10, start: 3.6 }) },
].map((bird, i) => ({ ...bird, phase: i * 2.4, beat: 9.5 + (i % 4) * 0.7 }));

/**
 * The bend at the shoulder and at the wrist, in radians above level. `effort` runs from
 * 0, gliding, to 1, flapping hard. The wingtips trail behind, so the wing folds on its way up.
 */
export function wingPose(stroke, effort) {
  return {
    shoulder: mix(0.16, 0.12 + 0.62 * Math.cos(stroke), effort),
    wrist: mix(-0.24, -0.26 + 0.42 * Math.sin(stroke), effort),
  };
}

/** Birds far from the camera are drawn larger, or they'd be specks on a phone. */
export const sizeFrom = (distance) => mix(1, 2, smooth(60, 260, distance));

/** Birds flap in bursts and glide in between, and work harder when they climb. */
function effortOf({ phase }, time, climb) {
  const mood = Math.sin(time * 0.7 + phase) + 0.5 * Math.sin(time * 1.13 + phase * 2);
  return smooth(-0.3, 0.6, mood + climb * 2);
}

/** Everything needed to draw one bird: its place, the way it faces and leans, and its wings. */
export function flyBird(bird, time, places) {
  const [x0, y0, z0] = bird.at(time - MOMENT, places),
    [x, y, z] = bird.at(time, places),
    [x1, y1, z1] = bird.at(time + MOMENT, places);
  const heading = Math.atan2(x1 - x0, z1 - z0);
  const climb = (y1 - y0) / Math.hypot(x1 - x0, z1 - z0);
  const before = Math.atan2(x - x0, z - z0),
    after = Math.atan2(x1 - x, z1 - z);
  const turned = Math.atan2(Math.sin(after - before), Math.cos(after - before)) / MOMENT;
  const effort = effortOf(bird, time, climb);
  const stroke = time * bird.beat + bird.phase;
  return {
    x,
    // Each push of the wings lifts the body a little.
    y: y - Math.cos(stroke) * 0.14 * effort * bird.size,
    z,
    heading,
    pitch: -Math.atan(climb) - 0.06 * effort,
    lean: -clamp(turned * 1.1, -0.75, 0.75),
    ...wingPose(stroke, effort),
  };
}
