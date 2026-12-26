// The far mountains: two islands of rough ridges, worn down by 420,000 drops of rain each.
//   g++ -O3 -march=native -fopenmp ranges.cpp -o /tmp/ranges && /tmp/ranges /tmp/ranges.ppm
// Writes which way the ground faces in red and blue, and how high it is in green.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <random>
#include <vector>
using namespace std;
const int N = 768;
static float hashAt(int x, int y, int s) { uint32_t h = x * 374761393u + y * 668265263u + s * 1274126177u; h = (h ^ (h >> 13)) * 1274126177u; return ((h ^ (h >> 16)) & 0xffffff) / 16777216.f; }
static float noise(float x, float y, int s) {
  int i = floorf(x), j = floorf(y); float u = x - i, v = y - j; u = u*u*u*(u*(u*6-15)+10); v = v*v*v*(v*(v*6-15)+10);
  float a = hashAt(i,j,s), b = hashAt(i+1,j,s), c = hashAt(i,j+1,s), d = hashAt(i+1,j+1,s);
  return a + (b-a)*u + (c-a)*v + (a-b-c+d)*u*v; }
static float smooth(float a, float b, float v) { v = min(1.f, max(0.f, (v-a)/(b-a))); return v*v*(3-2*v); }
static vector<float> make(int seed) {
  vector<float> h(N*N);
  for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) {
    float x = i/(float)N, y = j/(float)N;
    float wx = x + .10f*(noise(x*4,y*4,seed+90)-.5f), wy = y + .10f*(noise(x*4,y*4,seed+91)-.5f);
    float s = 0, a = .5f, f = 3.2f, w = 1;
    for (int o = 0; o < 8; o++) { float n = 1 - fabsf(noise(wx*f, wy*f, seed+o)*2-1); n *= n; s += a*n*w; w = min(1.f, n*1.6f); a *= .5f; f *= 2.03f; }
    float dx = (x-.5f)*2.1f, dy = (y-.5f)*2.9f, r = sqrtf(dx*dx+dy*dy) + .55f*(noise(x*3.4f,y*3.4f,seed+50)-.5f);
    float mass = smooth(1.02f, .05f, r);
    h[j*N+i] = (s*1.5f*powf(mass,1.05f) + .12f*mass) - .06f*(1-mass);
  }
  mt19937 g(seed); uniform_real_distribution<float> U(0,1);
  const int R = 3;
  for (int d = 0; d < 420000; d++) {
    float x = U(g)*(N-3)+1, y = U(g)*(N-3)+1, dx = 0, dy = 0, v = 1, water = 1, mud = 0;
    for (int k = 0; k < 64; k++) {
      int i = x, j = y; float u = x-i, w = y-j; int p = j*N+i;
      float a = h[p], b = h[p+1], c = h[p+N], e = h[p+N+1];
      float gx = (b-a)*(1-w)+(e-c)*w, gy = (c-a)*(1-u)+(e-b)*u, at = a*(1-u)*(1-w)+b*u*(1-w)+c*(1-u)*w+e*u*w;
      if (at < -.03f) break;
      dx = dx*.08f - gx*.92f; dy = dy*.08f - gy*.92f; float l = sqrtf(dx*dx+dy*dy); if (l < 1e-9f) break; dx /= l; dy /= l;
      float nx = x+dx, ny = y+dy; if (nx < R+1 || ny < R+1 || nx > N-R-3 || ny > N-R-3) break;
      int q = (int)ny*N+(int)nx; float s = nx-(int)nx, t = ny-(int)ny;
      float now = h[q]*(1-s)*(1-t)+h[q+1]*s*(1-t)+h[q+N]*(1-s)*t+h[q+N+1]*s*t, fall = now-at;
      float room = max(-fall, .0006f)*v*water*5;
      if (mud > room || fall > 0) {
        float drop = fall > 0 ? min(fall, mud) : (mud-room)*.25f; mud -= drop;
        h[p] += drop*(1-u)*(1-w); h[p+1] += drop*u*(1-w); h[p+N] += drop*(1-u)*w; h[p+N+1] += drop*u*w;
      } else {
        float take = min((room-mud)*.35f, -fall); float all = 0;
        for (int b2 = -2; b2 <= 2; b2++) for (int a2 = -2; a2 <= 2; a2++) all += max(0.f, 2.4f-sqrtf(a2*a2+b2*b2));
        for (int b2 = -2; b2 <= 2; b2++) for (int a2 = -2; a2 <= 2; a2++) h[p+b2*N+a2] -= take*max(0.f, 2.4f-sqrtf(a2*a2+b2*b2))/all;
        mud += take;
      }
      v = sqrtf(max(0.f, v*v - fall*12)); water *= .985f; x = nx; y = ny;
    }
  }
  return h;
}
int main(int, char** arg) {
  vector<uint8_t> out(N*2*N*3);
#pragma omp parallel for
  for (int which = 0; which < 2; which++) {
    auto h = make(which ? 311 : 47); float top = *max_element(h.begin(), h.end());
    for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) {
      auto at = [&](int x, int y) { return h[min(N-1,max(0,y))*N+min(N-1,max(0,x))]/top; };
      // As if the mountain were a third as tall as it is wide.
      float k = N*.34f/2, nx = (at(i-1,j)-at(i+1,j))*k, nz = (at(i,j-1)-at(i,j+1))*k, l = 1/sqrtf(nx*nx+nz*nz+1);
      uint8_t* o = &out[(j*N*2+which*N+i)*3];
      o[0] = 127.5f+127*nx*l; o[1] = 255*min(1.f,max(0.f,at(i,j)*.95f+.05f)); o[2] = 127.5f+127*nz*l;
    }
  }
  FILE* f = fopen(arg[1],"wb"); fprintf(f,"P6\n%d %d\n255\n",N*2,N); fwrite(out.data(),1,out.size(),f); fclose(f);
}
