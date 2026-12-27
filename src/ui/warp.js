import { FRAMES_PER_SECOND, MOUTH_TRACK } from './chest-track.js';

/* The moment the chest opens. The chest is a film made in Blender, with how solid it is packed
   beside the color. Everything around it is drawn here: the page, as a sheet that bends in the
   blast and is then dragged into the chest, the dark behind it, and the sparks. */

/** How long the film is. */
export const WARP_SECONDS = MOUTH_TRACK.length / FRAMES_PER_SECOND;
/** When the lid flies open. */
const BURST = 0.42;
/** When the page starts to go in. */
const LEAVES = 0.9;
/** When there's none of it left. */
const GONE = 2.3;
/** The sheet's grid is fine enough to bend smoothly. */
const [COLUMNS, ROWS] = [72, 128];
const SPARKS = 320;
const MAX_SCALE = 2;

const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (from, to, x) => {
  const t = clamp((x - from) / (to - from));
  return t * t * t * (t * (6 * t - 15) + 10);
};
const mix = (a, b, t) => a + (b - a) * t;

/**
 * Where the film's square goes: over the chest on the page at first, then to the middle of the
 * screen, then past the edges.
 *
 * @param {number} t Seconds since the last tap.
 * @param {{x: number, y: number, size: number}} from The chest on the page, by its middle.
 * @param {{width: number, height: number}} screen
 */
export function filmPlace(t, from, { width, height }) {
  const arrive = smooth(0.05, 0.85, t);
  const grow = smooth(0.85, 2.15, t);
  const middle = Math.min(width * 1.42, height * 0.94);
  // A little over, so the edge never shows.
  const cover = Math.max(width, height) * 1.02;
  return {
    x: mix(from.x, width / 2, arrive),
    y: mix(from.y, height / 2, arrive) - Math.sin(arrive * Math.PI) * height * 0.03,
    size: mix(mix(from.size, middle, arrive), Math.max(middle, cover), grow),
  };
}

/** The chest's mouth, between frames too: across and down the film, and half its width. */
export function mouthAt(t) {
  const at = Math.min(MOUTH_TRACK.length - 1, Math.max(0, t * FRAMES_PER_SECOND));
  const before = MOUTH_TRACK[Math.floor(at)];
  const after = MOUTH_TRACK[Math.ceil(at)];
  return before.map((value, i) => mix(value, after[i], at % 1));
}

const SHARED = `#version 300 es
precision highp float;
uniform vec2 uScreen,uMouth,uShake;uniform vec3 uFilm,uHole;uniform float uTime,uReach,uBlast,uDark;
uniform sampler2D tFilm,tPage;uniform bool uHasPage;
float ease(float a,float b,float x){return smoothstep(a,b,x);}
vec4 clip(vec2 p,float z){p+=uShake;return vec4(p.x/uScreen.x*2.-1.,1.-p.y/uScreen.y*2.,z,1.);}`;

/** Color, how solid, and the chest's front, from a place on the screen. */
const TAKE_FILM = `
struct Shot{vec3 color;float solid,front;};
/** 1 inside the film, and less near an edge that's on the screen. */
vec2 inFrom(vec2 edge,vec2 past){return mix(smoothstep(0.,.16,edge),vec2(1.),smoothstep(0.,.008,past));}
Shot takeFilm(vec2 p){
  vec2 at=(p-uFilm.xy)/uFilm.z+.5;
  vec2 edge=min(at,1.-at);
  if(min(edge.x,edge.y)<.001)return Shot(vec3(0.),0.,0.);
  vec3 color=texture(tFilm,vec2(at.x*.6666,at.y)).rgb;
  // Half a dot in from the seams, so nothing leaks across them.
  vec2 half_=clamp(at,.0015,.9985)*vec2(.3333,.5)+vec2(.6667,0.);
  float solid=ease(.03,.97,texture(tFilm,half_).r),front=texture(tFilm,half_+vec2(0.,.5)).r;
  // It fades into the dark at the film's edge, until the edge is off the screen.
  vec2 past=max(vec2(0.),(uFilm.z-uScreen)/uFilm.z*.5);
  vec2 inside=inFrom(edge,past);float fade=min(inside.x,inside.y);
  color*=fade;solid*=fade;front*=fade;
  return Shot(color,solid,front);
}
vec3 over(vec3 under,Shot shot){return 1.-(1.-under*(1.-shot.solid))*(1.-shot.color*(1.-shot.solid*step(.999,shot.solid)))
  +shot.color*shot.solid*step(.999,shot.solid);}`;

const BACK_VERTEX = `${SHARED}
out vec2 vAt;
void main(){vec2 p=vec2(gl_VertexID%2*2-1,gl_VertexID/2*2-1);gl_Position=vec4(p,.999,1.);
  vAt=vec2(p.x*.5+.5,.5-p.y*.5)*uScreen-uShake;}`;
const BACK_FRAGMENT = `${SHARED}${TAKE_FILM}
in vec2 vAt;out vec4 color;
float hash(float n){return fract(sin(n*91.7)*43758.5);}
float wave(float x){float i=floor(x),f=fract(x);return mix(hash(i),hash(i+1.),f*f*(3.-2.*f));}
void main(){
  Shot shot=takeFilm(vAt);
  if(!uHasPage){
    // The glow is pale, so it brightens the page itself behind it.
    float light=max(shot.color.r,max(shot.color.g,shot.color.b))*(1.-shot.solid);
    color=vec4(shot.color*shot.solid+vec3(1.,.9,.62)*light,shot.solid+light);return;}
  vec2 d=(vAt-uMouth)/uScreen.y;float r=length(d),a=atan(d.y,d.x);
  // Dusk behind the page, with beams from the chest that turn slowly.
  vec3 c=mix(vec3(.21,.075,.06),vec3(.022,.016,.036),ease(0.,.75,r));
  float turn=a+uTime*.22;
  float beam=pow(.5+.5*sin(turn*7.+3.*sin(turn*3.)),3.)*.6+pow(.5+.5*sin(turn*13.-uTime*.7),6.)*.5;
  c+=vec3(1.,.5,.17)*(beam*.34*exp(-r*2.4)+.3*exp(-r*4.6))*uBlast;
  color=vec4(over(c,shot),1.);
}`;

const PAGE_VERTEX = `${SHARED}
layout(location=0) in vec2 aAt;
out vec2 vUv,vAt;out vec3 vPlace,vNormal;out float vPull;
/** Where a point of the page has gone: across, down, and toward the viewer. */
vec4 bend(vec2 p){
  vec2 away=p-uMouth;
  float r=length(away)+.001;
  float started=(uTime-.56)/1.62;
  // What's nearest goes first, and the corners are dragged in after it.
  float pull=clamp(started*1.95-.95*r/uReach,0.,1.);
  pull=pull*pull*(3.-2.*pull);
  // The blast runs across the page as a wave.
  float since=uTime-${BURST};
  float front=since*uScreen.y*1.5;
  float ring=since>0.?exp(-pow((r-front)/(uScreen.y*.17),2.))*exp(-since*2.2):0.;
  float flutter=sin(r/uScreen.y*22.-uTime*15.+atan(away.y,away.x)*2.)*pull*(1.-pull);
  float near=r*pow(1.-pull,1.15);
  float turn=2.7*pull*pull;
  vec2 way=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*away/r;
  // It narrows to go in between the sides of the chest.
  vec2 place=uMouth+way*near*mix(vec2(1.),vec2(1.,.72),pull);
  float lift=uScreen.y*(.075*ring+.21*sin(3.14159*pull)+.03*flutter);
  return vec4(place,lift,pull);
}
void main(){
  vec2 p=aAt*uScreen;
  vec4 at=bend(p),right=bend(p+vec2(6.,0.)),down=bend(p+vec2(0.,6.));
  vNormal=cross(right.xyz-at.xyz,down.xyz-at.xyz);
  vUv=aAt;vPlace=at.xyz;vPull=at.w;
  float zoom=1./(1.-at.z/(uScreen.y*1.7));
  vAt=uScreen*.5+(at.xy-uScreen*.5)*zoom;
  gl_Position=clip(vAt,clamp(.5-at.z/uScreen.y+at.w*.2,0.,.99));
}`;
const PAGE_FRAGMENT = `${SHARED}${TAKE_FILM}
in vec2 vUv,vAt;in vec3 vPlace,vNormal;in float vPull;out vec4 color;
void main(){
  if(vPull>.985)discard;
  vec3 c=texture(tPage,vUv).rgb;
  vec3 n=normalize(vNormal+vec3(0.,0.,1e-5));
  if(n.z<0.){n=-n;c=mix(c,vec3(1.,.9,.78),.8);}
  vec3 toLight=vec3(uMouth,uScreen.y*.34)-vPlace;
  float far=length(toLight)/uScreen.y;
  float lit=max(dot(n,toLight/(far*uScreen.y)),0.);
  // As the page darkens, the chest becomes the only light on it.
  vec3 gold=vec3(1.,.60,.24);
  float shade=.12+.88*n.z*n.z;
  vec3 room=mix(vec3(1.),vec3(.42,.34,.40)*shade,uDark);
  vec3 glow=gold*uBlast*(lit*.95/(.35+far*far*3.2)+.34*exp(-far*3.));
  c=c*(room+glow);
  c+=gold*uBlast*.35*pow(max(dot(n,normalize(toLight/(far*uScreen.y)+vec3(0.,0.,1.))),0.),40.);
  // It heats up as it goes in.
  c=mix(c,vec3(1.5,.62,.16),ease(.5,.95,vPull)*.85);
  c=c/(1.+max(max(c.r,max(c.g,c.b))-1.,0.)*.6);
  Shot shot=takeFilm(vAt);
  // The chest is in front of the page, until the page comes over its edge and drops in.
  // What was behind it is never seen again, so the page comes in with a hole the chest's shape.
  vec2 apart=abs((vUv*uScreen-uHole.xy)/uHole.z-vec2(-.01,.0))-vec2(.31,.27);
  float edge=length(max(apart,0.))+min(max(apart.x,apart.y),0.)-.06;
  float behind_=1.-ease(-.004,.004,edge);
  if(behind_>.5&&vPull>.06&&shot.solid<.5)discard;
  float over_=(1.-behind_)*ease(.015,.05,vPull);
  float hidden=max(shot.front*(1.-over_*(1.-ease(.72,.85,vPull))),shot.solid*(1.-over_));
  vec3 behind=over(c,shot);
  vec3 ahead=1.-(1.-c)*(1.-shot.color*(1.-shot.solid)*(1.-over_));
  color=vec4(mix(ahead,behind,hidden),1.);
}`;

const SPARK_VERTEX = `${SHARED}
uniform float uDots;out float vBright;
float hash(float n){return fract(sin(n*12.9898)*43758.5453);}
void main(){
  float i=float(gl_VertexID);
  float since=uTime-${BURST}-hash(i)*.25;
  float angle=hash(i+400.)*6.2832,far=(.12+.75*pow(hash(i+800.),.7))*uScreen.y;
  float back=clamp((uTime-1.05-hash(i+1200.)*.75)/.65,0.,1.);
  float r=far*(1.-exp(-4.2*max(since,0.)))*pow(1.-back,1.5);
  angle+=back*back*3.+since*.35;
  vec2 p=uMouth+vec2(cos(angle),sin(angle)*.85)*r;
  p.y-=since*(1.-back)*uScreen.y*.03;
  float alive=step(0.,since)*step(back,.98);
  vBright=alive*(.55+.45*sin(uTime*(14.+hash(i+50.)*22.)+i));
  gl_Position=clip(p,0.);
  gl_PointSize=uDots*(2.2+15.*pow(hash(i+1600.),6.))*alive;
}`;
const SPARK_FRAGMENT = `${SHARED}
in float vBright;out vec4 color;
void main(){vec2 p=gl_PointCoord*2.-1.;float d=exp(-dot(p,p)*3.5)*vBright;color=vec4(vec3(1.,.72,.34)*d*1.3,0.);}`;

function makeProgram(gl, vertex, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
    throw new Error([gl.getProgramInfoLog(program), ...logs].join('\n'));
  }
  const places = new Map();
  return {
    use: () => gl.useProgram(program),
    at(name) {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
      return places.get(name);
    },
  };
}

function makeTexture(gl, unit, { isShrunk = false } = {}) {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const [name, value] of [
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_MIN_FILTER, isShrunk ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
  ])
    gl.texParameteri(gl.TEXTURE_2D, name, value);
  return (source) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (isShrunk) gl.generateMipmap(gl.TEXTURE_2D);
  };
}

function makeSheet(gl) {
  const points = [];
  const corners = [];
  for (let j = 0; j <= ROWS; j++)
    for (let i = 0; i <= COLUMNS; i++) {
      points.push(i / COLUMNS, j / ROWS);
      if (i === COLUMNS || j === ROWS) continue;
      const a = j * (COLUMNS + 1) + i;
      const b = a + COLUMNS + 1;
      corners.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const sheet = gl.createVertexArray();
  gl.bindVertexArray(sheet);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(corners), gl.STATIC_DRAW);
  const nothing = gl.createVertexArray();
  return {
    draw() {
      gl.bindVertexArray(sheet);
      gl.drawElements(gl.TRIANGLES, corners.length, gl.UNSIGNED_SHORT, 0);
      gl.bindVertexArray(nothing);
    },
  };
}

/**
 * Gets everything ready to draw, out of sight, so there's no wait when the chest opens. Throws if
 * the browser can't.
 */
export function createWarp() {
  const canvas = document.createElement('canvas');
  canvas.id = 'warp';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL isn’t available');
  const back = makeProgram(gl, BACK_VERTEX, BACK_FRAGMENT);
  const page = makeProgram(gl, PAGE_VERTEX, PAGE_FRAGMENT);
  const sparks = makeProgram(gl, SPARK_VERTEX, SPARK_FRAGMENT);
  const sheet = makeSheet(gl);
  const showFilm = makeTexture(gl, 0);
  const showPage = makeTexture(gl, 1, { isShrunk: true });
  let hasPage = false;
  let scale = 1;

  function fit({ width, height }, sharpness = window.devicePixelRatio || 1) {
    scale = Math.min(MAX_SCALE, sharpness);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }

  /**
   * The way things are some seconds after the last tap. The film's picture can be a moment older,
   * and the page goes into the chest where that shows it.
   */
  function draw({ seconds: t, filmSeconds }, from, screen) {
    const film = filmPlace(t, from, screen);
    const [across, down] = mouthAt(filmSeconds);
    const mouth = {
      x: film.x + (across - 0.5) * film.size,
      y: film.y + (down - 0.5) * film.size,
    };
    const hole = filmPlace(LEAVES, from, screen);
    const since = t - BURST;
    const jolt = since > 0 ? Math.exp(-since * 5.5) * screen.height * 0.013 : 0;
    const blast = 0.5 * smooth(0, 0.3, t) + (since > 0 ? 0.52 + 1.35 * Math.exp(-since * 4.5) : 0);
    const reach = Math.hypot(
      Math.max(mouth.x, screen.width - mouth.x),
      Math.max(mouth.y, screen.height - mouth.y),
    );
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const set = (program) => {
      program.use();
      gl.uniform2f(program.at('uScreen'), screen.width, screen.height);
      gl.uniform2f(program.at('uMouth'), mouth.x, mouth.y);
      gl.uniform2f(program.at('uShake'), jolt * Math.sin(t * 71), jolt * Math.cos(t * 83));
      gl.uniform3f(program.at('uFilm'), film.x, film.y, film.size);
      gl.uniform3f(program.at('uHole'), hole.x, hole.y, hole.size);
      gl.uniform1f(program.at('uTime'), t);
      gl.uniform1f(program.at('uReach'), reach);
      gl.uniform1f(program.at('uBlast'), blast);
      gl.uniform1f(program.at('uDark'), smooth(0, 0.42, t));
      gl.uniform1f(program.at('uDots'), scale * (screen.height / 800));
      gl.uniform1i(program.at('tFilm'), 0);
      gl.uniform1i(program.at('tPage'), 1);
      gl.uniform1i(program.at('uHasPage'), hasPage ? 1 : 0);
    };
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    set(back);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (hasPage && t < GONE) {
      gl.enable(gl.DEPTH_TEST);
      set(page);
      sheet.draw();
      gl.disable(gl.DEPTH_TEST);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    set(sparks);
    gl.drawArrays(gl.POINTS, 0, SPARKS);
  }

  return {
    canvas,
    /** Dots of the picture for each dot of the page's layout. */
    get scale() {
      return scale;
    },
    /** @param {HTMLCanvasElement|null} picture The page, or null to leave the real one showing. */
    setPage(picture) {
      hasPage = Boolean(picture);
      if (picture) showPage(picture);
    },
    showFilm,
    fit,
    draw,
    /** Draws one and waits for it. @returns {number} How many milliseconds it took. */
    time(seconds, from, screen) {
      const startedAt = performance.now();
      draw({ seconds, filmSeconds: seconds }, from, screen);
      // Asking for a dot back is what makes it wait.
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      return performance.now() - startedAt;
    },
  };
}
