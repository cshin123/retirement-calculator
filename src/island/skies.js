import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { mix } from './math.js';

// Light and sky for each part of life.
export const C = (hex) => new T.Color(hex);
export const SKIES = {
  hero: {
    top: C('#ffe0bd'),
    low: C('#ff9c73'),
    sun: C('#ffe2b8'),
    fill: C('#ffd9c4'),
    ground: C('#1c5a62'),
    sea: C('#0c5f6c'),
    power: 3.3,
    soft: 1.5,
    stars: 0,
    ink: 0,
  },
  dawn: {
    top: C('#ffd3bd'),
    low: C('#ffb491'),
    sun: C('#ffd0a6'),
    fill: C('#ffd6cc'),
    ground: C('#28616b'),
    sea: C('#1a6170'),
    power: 2.7,
    soft: 1.6,
    stars: 0,
    ink: 0,
  },
  day: {
    top: C('#86cfe6'),
    low: C('#fdf0d2'),
    sun: C('#fff3d8'),
    fill: C('#d8f0fa'),
    ground: C('#3f7a6d'),
    sea: C('#0f6f82'),
    power: 3.4,
    soft: 1.7,
    stars: 0,
    ink: 0,
  },
  sunset: {
    top: C('#4a3a6b'),
    low: C('#ff7a48'),
    sun: C('#ff9a5c'),
    fill: C('#b98fb5'),
    ground: C('#1b3d55'),
    sea: C('#173f5c'),
    power: 2.6,
    soft: 1.3,
    stars: 0.25,
    ink: 1,
  },
  night: {
    top: C('#0a1733'),
    low: C('#2f5a7a'),
    sun: C('#a9c8ff'),
    fill: C('#5f86b8'),
    ground: C('#10283f'),
    sea: C('#0b2a45'),
    power: 1.25,
    soft: 1.15,
    stars: 1,
    ink: 1,
  },
  storm: {
    top: C('#37464f'),
    low: C('#87928f'),
    sun: C('#c9d6d6'),
    fill: C('#8fa3a8'),
    ground: C('#22383d'),
    sea: C('#1b3d45'),
    power: 0.9,
    soft: 1.5,
    stars: 0,
    ink: 1,
  },
};
const COLOR_KEYS = ['top', 'low', 'sun', 'fill', 'ground', 'sea'];
// The last two are only for the painted-film look.
const NUMBER_KEYS = ['power', 'soft', 'stars', 'ink', 'photo', 'daylight'];
export const blankSky = () => ({
  ...Object.fromEntries(COLOR_KEYS.map((k) => [k, new T.Color()])),
  ...Object.fromEntries(NUMBER_KEYS.map((k) => [k, 0])),
});
export const blendSky = (out, a, b, t) => {
  for (const k of COLOR_KEYS) out[k].copy(a[k]).lerp(b[k], t);
  for (const k of NUMBER_KEYS) out[k] = mix(a[k] ?? 0, b[k] ?? 0, t);
  return out;
};
