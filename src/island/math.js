/** Small math helpers for drawing the island. */
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Random numbers that come out the same on every visit. */
export const seeded = (seed) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
};

// ---------- noise, for shapes worked out once at the start ----------
const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
export const noise = (x, y) => {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy;
  const u = fx * fx * (3 - 2 * fx),
    v = fy * fy * (3 - 2 * fy);
  return mix(
    mix(hash(ix, iy), hash(ix + 1, iy), u),
    mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), u),
    v,
  );
};
export const fbm = (startX, startY, layers = 4) => {
  let x = startX,
    y = startY,
    a = 0.5,
    s = 0;
  for (let i = 0; i < layers; i++) {
    s += a * noise(x, y);
    x = x * 2.03 + 17;
    y = y * 2.03 + 9;
    a /= 2;
  }
  return s;
};
export const ridged = (startX, startY) => {
  let x = startX,
    y = startY,
    a = 0.55,
    s = 0;
  for (let i = 0; i < 4; i++) {
    s += a * (1 - Math.abs(noise(x, y) * 2 - 1));
    x = x * 2.1 + 5;
    y = y * 2.1 + 11;
    a /= 2;
  }
  return s;
};

/** The path's middle, which winds a little from side to side. */
export const centerZ = (x) => 10 * Math.sin(x * 0.035) + 4 * Math.sin(x * 0.08 + 1);

/**
 * A smooth ride through points in time.
 *
 * @param {number} time
 * @param {[time: number, value: number][]} points In order. The ends are at rest.
 */
export function track(time, points) {
  const last = points.length - 1;
  if (time <= points[0][0]) return points[0][1];
  if (time >= points[last][0]) return points[last][1];
  const i = points.findIndex(([at]) => at > time) - 1;
  const pace = (k) => (points[k + 1][1] - points[k][1]) / (points[k + 1][0] - points[k][0]);
  // Rests wherever it turns back, so it never swings past a point.
  const slope = (k) => {
    if (k === 0 || k === last) return 0;
    const [before, after] = [pace(k - 1), pace(k)];
    return before * after > 0 ? (2 * before * after) / (before + after) : 0;
  };
  const [[start, from], [end, to]] = [points[i], points[i + 1]];
  const length = end - start;
  const t = (time - start) / length;
  return (
    (2 * t ** 3 - 3 * t ** 2 + 1) * from +
    (t ** 3 - 2 * t ** 2 + t) * length * slope(i) +
    (3 * t ** 2 - 2 * t ** 3) * to +
    (t ** 3 - t ** 2) * length * slope(i + 1)
  );
}
