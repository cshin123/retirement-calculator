import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { mix } from './math.js';

export const C = (hex) => new T.Color(hex);
/**
 * Light and sky for each part of life. `photo` is how much of the sunset photo shows in the sky.
 */
export const SKIES = {
  hero: {
    top: C('#b9b3d6'),
    low: C('#f3b7a0'),
    sun: C('#ffd3a0'),
    fill: C('#ffd9c4'),
    ground: C('#3d5470'),
    power: 4.3,
    soft: 0.1,
    photo: 1,
    daylight: 1,
    stars: 0,
    ink: 0,
  },
  dawn: {
    top: C('#a9b4dd'),
    low: C('#ffc9a8'),
    sun: C('#ffcf9e'),
    fill: C('#ffd6cc'),
    ground: C('#28616b'),
    power: 3.9,
    soft: 0.5,
    photo: 0.7,
    daylight: 0.95,
    stars: 0,
    ink: 0,
  },
  day: {
    top: C('#4a9ad6'),
    low: C('#b5dcef'),
    sun: C('#fff0d2'),
    fill: C('#bcdcff'),
    ground: C('#6d8060'),
    power: 4.6,
    soft: 1.25,
    photo: 0,
    daylight: 1.1,
    stars: 0,
    ink: 0,
  },
  sunset: {
    top: C('#54407c'),
    low: C('#ff7d4d'),
    sun: C('#ff9d62'),
    fill: C('#b98fb5'),
    ground: C('#1b3d55'),
    power: 3.6,
    soft: 0.6,
    photo: 0.55,
    daylight: 0.6,
    stars: 0.25,
    ink: 1,
  },
  night: {
    top: C('#07102a'),
    low: C('#24497a'),
    sun: C('#a9c8ff'),
    fill: C('#5479b5'),
    ground: C('#10283f'),
    power: 1.9,
    soft: 1.6,
    photo: 0,
    daylight: 0.16,
    stars: 1,
    ink: 1,
  },
  storm: {
    top: C('#27323a'),
    low: C('#76858a'),
    sun: C('#c9d6d6'),
    fill: C('#93a8b2'),
    ground: C('#22383d'),
    power: 1.2,
    soft: 1.5,
    photo: 0,
    daylight: 0.36,
    stars: 0,
    ink: 1,
  },
};
const COLOR_KEYS = ['top', 'low', 'sun', 'fill', 'ground'];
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
