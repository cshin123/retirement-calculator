// Real clouds for the island's sky: light marched through a volume of cloud, all the way around.
// Writes three grey layers: how much cloud there is, how much sun reaches it, and how much sky.
// The page colors them, so one picture serves for dawn, noon, sunset, night and storms.
//
//   g++ -O3 -march=native -fopenmp clouds.cpp -o /tmp/clouds && /tmp/clouds 8192 2048 /tmp/clouds.ppm
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <vector>
using std::max; using std::min;
struct V { float x, y, z; };
static V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static float clamp01(float v) { return min(1.f, max(0.f, v)); }
static float smooth(float a, float b, float v) { v = clamp01((v - a) / (b - a)); return v * v * (3 - 2 * v); }
static uint32_t mixBits(uint32_t h) { h ^= h >> 16; h *= 0x7feb352d; h ^= h >> 15; h *= 0x846ca68b; return h ^ (h >> 16); }
static float rnd(int x, int y, int z, int s) { return mixBits(x * 73856093u ^ y * 19349663u ^ z * 83492791u ^ s * 2654435761u) / 4294967296.f; }

const int N = 128;
static std::vector<float> shapeMap, detailMap;
static int wrap(int a, int n) { a %= n; return a < 0 ? a + n : a; }
static float valueNoise(V p, int period, int s) {
  int ix = floorf(p.x), iy = floorf(p.y), iz = floorf(p.z);
  float fx = p.x - ix, fy = p.y - iy, fz = p.z - iz;
  auto g = [&](int a, int b, int c) {  // gradient noise
    uint32_t h = mixBits(wrap(ix + a, period) * 73856093u ^ wrap(iy + b, period) * 19349663u ^ wrap(iz + c, period) * 83492791u ^ s * 2654435761u);
    float gx = (h & 1023) / 511.5f - 1, gy = ((h >> 10) & 1023) / 511.5f - 1, gz = ((h >> 20) & 1023) / 511.5f - 1;
    return gx * (fx - a) + gy * (fy - b) + gz * (fz - c); };
  auto q = [](float t) { return t * t * t * (t * (t * 6 - 15) + 10); };
  float u = q(fx), v = q(fy), w = q(fz);
  auto l = [](float a, float b, float t) { return a + (b - a) * t; };
  return l(l(l(g(0,0,0), g(1,0,0), u), l(g(0,1,0), g(1,1,0), u), v), l(l(g(0,0,1), g(1,0,1), u), l(g(0,1,1), g(1,1,1), u), v), w);
}
static float worley(V p, int period, int s) {
  int ix = floorf(p.x), iy = floorf(p.y), iz = floorf(p.z); float best = 9;
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
    int x = wrap(ix + a, period), y = wrap(iy + b, period), z = wrap(iz + c, period);
    float dx = ix + a + rnd(x, y, z, s) - p.x, dy = iy + b + rnd(x, y, z, s + 1) - p.y, dz = iz + c + rnd(x, y, z, s + 2) - p.z;
    best = min(best, dx * dx + dy * dy + dz * dz); }
  return 1 - min(1.f, sqrtf(best));
}
static float look(const std::vector<float>& m, V p) {
  p = p * N; int ix = floorf(p.x), iy = floorf(p.y), iz = floorf(p.z);
  float fx = p.x - ix, fy = p.y - iy, fz = p.z - iz; const int k = N - 1;
  auto g = [&](int a, int b, int c) { return m[(((iz + c) & k) * N + ((iy + b) & k)) * N + ((ix + a) & k)]; };
  auto l = [](float a, float b, float t) { return a + (b - a) * t; };
  return l(l(l(g(0,0,0), g(1,0,0), fx), l(g(0,1,0), g(1,1,0), fx), fy), l(l(g(0,0,1), g(1,0,1), fx), l(g(0,1,1), g(1,1,1), fx), fy), fz);
}
// Kilometers. Flat bases, and tops that billow, some of them into towers.
const float BASE = 1.0f, TOP = 5.4f;
static float density(V p, bool fine) {
  if (p.y < BASE || p.y > TOP) return 0;
  V q = p * (1 / 30.f); q.y = .37f;
  float where = look(shapeMap, q), tower = look(shapeMap, V{p.x / 41 + .31f, .77f, p.z / 41 + .12f});
  float far = sqrtf(p.x * p.x + p.z * p.z);
  float cover = smooth(.505f, .70f, where - .035f * smooth(26, 60, far) - .16f * smooth(17, 8, far) + .06f * (look(detailMap, V{p.x / 9, .2f, p.z / 9}) - .5f));
  float tall = .55f + 3.1f * cover * cover * smooth(.45f, .68f, tower);
  float h = (p.y - BASE) / tall; if (h > 1 || cover <= 0) return 0;
  float round = smooth(0, .07f, h) * powf(1 - h, .55f);
  float body = look(shapeMap, V{p.x / 7.4f, p.y / 5.2f, p.z / 7.4f});
  float d = body - (1 - cover * round) * .80f;
  if (d <= 0) return 0;
  d = d / .22f;
  if (fine) { float e = look(detailMap, p * (1 / 2.9f)) * .5f + look(detailMap, p * (1 / 1.1f)) * .32f + look(detailMap, p * (1 / .4f)) * .18f; d -= (1 - e) * 1.25f * (1 - .7f * clamp01(d * .8f)); }
  return clamp01(d);
}
static float hg(float c, float g) { return (1 - g * g) / powf(1 + g * g - 2 * g * c, 1.5f) * .25f; }

int main(int n, char** arg) {
  int W = atoi(arg[1]), H = atoi(arg[2]);
  shapeMap.resize(N * N * N); detailMap.resize(N * N * N);
#pragma omp parallel for
  for (int z = 0; z < N; z++) for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) {
    V p = V{(float)x, (float)y, (float)z} * (1.f / N);
    float f = 0, a = 1, all = 0; for (int o = 0; o < 4; o++) { int k = 4 << o; f += a * valueNoise(p * k, k, o); all += a; a *= .5f; }
    f = f / all * .9f + .5f;
    float w = worley(p * 6, 6, 9) * .6f + worley(p * 12, 12, 19) * .27f + worley(p * 24, 24, 29) * .13f;
    shapeMap[(z * N + y) * N + x] = clamp01(f * .45f + w * .62f);
    detailMap[(z * N + y) * N + x] = worley(p * 8, 8, 39) * .55f + worley(p * 16, 16, 49) * .3f + worley(p * 32, 32, 59) * .15f;
  }
  const float up = .19f; V sun = {cosf(up), sinf(up), 0};  // toward the middle of the picture
  std::vector<uint8_t> out(W * H * 3);
#pragma omp parallel for schedule(dynamic, 8)
  for (int j = 0; j < H; j++) for (int i = 0; i < W; i++) {
    float v = 1 - (j + .5f) / H, el = v * v * 1.5708f, az = ((i + .5f) / W * 2 - 1) * 3.14159265f;
    V ray = {cosf(el) * cosf(az), sinf(el), cosf(el) * sinf(az)};
    float c = dot(ray, sun), lit = 0, sky = 0, clear = 1;
    // The ground curves away, so far clouds sink toward the horizon.
    float t0 = BASE / max(.012f, ray.y), t1 = min(TOP / max(.012f, ray.y), 75.f);
    if (t0 < t1) {
      const int STEPS = 200; float dt = (t1 - t0) / STEPS, t = t0 + dt * rnd(i, j, 0, 7);
      float phase = .55f * hg(c, .55f) + .3f * hg(c, .86f) * .5f + .45f * hg(c, -.35f) + .055f;
      for (int s = 0; s < STEPS && clear > .01f; s++, t += dt) {
        V p = ray * t; float d = density(p, true); if (d <= 0) continue;
        float thick = 0, l = .09f, at = 0;
        for (int k = 0; k < 7; k++) { at += l; thick += density(p + sun * at, k < 3) * l; l *= 1.7f; }
        // Light bounces around in there, so the far side is never black.
        float sunny = expf(-thick * 7) * .75f + expf(-thick * 1.7f) * .28f;
        sunny *= 1 - .6f * expf(-d * 6);
        float h = clamp01((p.y - BASE) / 2.6f);
        float open = .35f + .65f * powf(h, .7f);
        open *= .45f + .55f * expf(-density(p + V{0, .22f, 0}, false) * 1.6f);
        float a = 1 - expf(-d * dt * 11), haze = expf(-t / 60);
        lit += clear * a * sunny * phase * haze; sky += clear * a * open; clear *= 1 - a;
      }
    }
    // Thin ice clouds, high up, combed out by the wind.
    float th = 9.5f / max(.03f, ray.y); float cu = ray.x * th, cw = ray.z * th;
    if (ray.y > .05f) {
      float bend = look(shapeMap, V{cu / 60, .2f, cw / 60}) - .5f;
      V q = {(cu * .82f + cw * .57f) / 95 + bend * .06f, .6f, (-cu * .57f + cw * .82f) / 21 + bend * .3f};
      float f = look(shapeMap, q) * .5f + look(shapeMap, V{q.x * 2.3f, .1f, q.z * 3.1f}) * .3f + look(detailMap, V{q.x * 4, .4f, q.z * 7}) * .2f;
      float a = smooth(.50f, .80f, f) * .62f * smooth(.05f, .2f, ray.y) * smooth(.40f, .62f, look(shapeMap, V{cu / 130 + .4f, .5f, cw / 130}));
      float ph = .5f * hg(c, .6f) + .5f * hg(c, 0);
      lit += clear * a * ph * .95f; sky += clear * a; clear *= 1 - a;
    }
    float cover = (1 - clear) * smooth(.012f, .07f, ray.y); if (cover > .002f) { lit /= 1 - clear; sky /= 1 - clear; }
    uint8_t* o = &out[(j * W + i) * 3];
    o[0] = 255 * clamp01(powf(lit / 1.1f, .5f)); o[1] = 255 * clamp01(cover); o[2] = 255 * clamp01(sky);
  }
  FILE* f = fopen(arg[3], "wb"); fprintf(f, "P6\n%d %d\n255\n", W, H); fwrite(out.data(), 1, out.size(), f); fclose(f);
}
