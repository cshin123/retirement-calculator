import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { loadHomes } from './homes.js';
import { clamp, seeded } from './math.js';

/* The painted-film finish for the island: its pictures, the light from a real sunset, the sky, the
   stars and the sea. world.js puts it together with the land, the trees and the houses. */

const ASSETS = new URL('../../assets/island/', import.meta.url);

/** Light from every side of the sky photo, worked out ahead of time as spherical harmonics. */
const SKY_LIGHT = [
  [3.117, 2.221, 3.185],
  [1.876, 1.341, 2.289],
  [-1.277, -0.413, -0.245],
  [0.627, 0.101, -0.169],
  [0.08, -0.051, -0.153],
  [-0.666, -0.282, -0.284],
  [0.675, 0.071, -0.111],
  [-0.769, 0.046, 0.337],
  [-0.263, -0.012, -0.019],
];

/** Each photo, and the plain color that stands in for it. */
const PHOTOS = {
  rock: ['rock.webp', '#808080'],
  cliff: ['cliff.webp', '#808080'],
  ground: ['ground.webp', '#808080'],
  clouds: ['clouds.webp', '#000000'],
  ranges: ['ranges.webp', '#800080'],
  trees: ['trees.webp', '#40603000'],
  treesNormal: ['trees-normal.webp', '#8080ff'],
  foam: ['foam.webp', '#000000'],
  waves: ['../gate/waves.jpg', '#808080'],
  night: ['../gate/night.webp', '#0c2036'],
};
/** Photos that are really heights, and how deep they go. */
const RELIEFS = { cliff: 9 };

/** Works out which way a surface faces from a picture of its heights: x, y, height, openness. */
function readRelief(image, depth) {
  const { width, height } = image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  const out = new Uint8Array(width * height * 4);
  const at = (x, y) => data[(((y + height) % height) * width + ((x + width) % width)) * 4];
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++, i += 4) {
      const dx = ((at(x - 1, y) - at(x + 1, y)) / 255) * depth,
        dy = ((at(x, y + 1) - at(x, y - 1)) / 255) * depth,
        l = 127 / Math.hypot(dx, dy, 1);
      const around = (at(x - 9, y) + at(x + 9, y) + at(x, y - 9) + at(x, y + 9)) / 4;
      out[i] = 128 + dx * l;
      out[i + 1] = 128 + dy * l;
      out[i + 2] = data[i];
      out[i + 3] = clamp(150 + (data[i] - around) * 1.6, 0, 255);
    }
  return {
    image: { data: out, width, height },
    isDataTexture: true,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
    flipY: false,
    unpackAlignment: 1,
  };
}

/** Phones get a smaller one of these. */
const HAS_SMALL = new Set(['clouds', 'trees', 'treesNormal']);
/** How long to hold the island back for the photos. */
const PHOTOS_WAIT_MS = 8_000;

function plainTexture(color) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d');
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  return new T.CanvasTexture(canvas);
}

/**
 * The photos for the land and the sky. One that's late or missing starts as a plain color, and
 * the photo takes its place if it comes.
 */
export async function loadPhotos({ isSmall = false } = {}) {
  const loader = new T.ImageLoader();
  const photos = {};
  const loading = Object.entries(PHOTOS).map(async ([name, [file, color]]) => {
    const texture = (photos[name] = plainTexture(color));
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    // Sharper at a slant, but each step up is more reading for the graphics chip.
    texture.anisotropy = isSmall ? 1 : 4;
    try {
      const image = await loader.loadAsync(
        new URL(isSmall && HAS_SMALL.has(name) ? file.replace('.', '-small.') : file, ASSETS).href,
      );
      // The graphics chip can't change a picture's size, so it has to start over.
      texture.dispose();
      if (RELIEFS[name]) photos[name] = Object.assign(texture, readRelief(image, RELIEFS[name]));
      else texture.image = image;
      texture.needsUpdate = true;
    } catch {
      // It stays plain.
    }
  });
  photos.clouds.wrapT = photos.night.wrapT = T.ClampToEdgeWrapping;
  photos.ranges.wrapS = photos.ranges.wrapT = T.ClampToEdgeWrapping;
  photos.night.wrapS = T.MirroredRepeatWrapping;
  photos.foam.anisotropy = photos.waves.anisotropy = isSmall ? 2 : 8;
  const building = loadHomes().then((homes) => {
    photos.homes = homes;
  });
  await Promise.race([
    Promise.all([...loading, building]),
    new Promise((resolve) => {
      setTimeout(resolve, PHOTOS_WAIT_MS);
    }),
  ]);
  return photos;
}

/** The same soft noise as elsewhere, read from a small picture because that's far less work. */
const NOISE_SIZE = 128;
export const GLSL_NOISE = `
  uniform sampler2D tNoise;
  float vn(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);
    return textureLod(tNoise,(i+f+.5)/${NOISE_SIZE}.,0.).r;}`;
const noiseMap = (() => {
  let texture = null;
  return () => {
    if (texture) return texture;
    const random = seeded(2027);
    const dots = Uint8Array.from({ length: NOISE_SIZE ** 2 }, () => random() * 255);
    texture = new T.DataTexture(dots, NOISE_SIZE, NOISE_SIZE, T.RedFormat);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.minFilter = texture.magFilter = T.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  };
})();
/** For shaders that use the noise. */
export const noiseUniform = () => ({ tNoise: { value: noiseMap() } });

/**
 * The sky in a direction: a painted glow with real clouds in it, lit ahead of time by
 * art/island/clouds.cpp for a sun in the middle of the picture, and colored here. With a `blur` of
 * 4 or more, it's only the glow of that part of the sky.
 */
export const GLSL_SKY = `
  uniform sampler2D tClouds,tNight;
  uniform vec2 uAhead,uNightAhead;uniform vec3 uMoonDir;
  uniform float uGateNight,uGold,uStorm,uStars,uDaylight,uFlash,uTime;
  uniform vec3 uTop,uLow,uSunColor,uSunDir;
  float puffs(vec2 p){return vn(p)*.52+vn(p*2.03+17.)*.27+vn(p*4.1+5.)*.14+vn(p*8.3+9.)*.07;}
  float dots(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  vec3 paintedSky(vec3 d,float blur){
    float y=max(d.y,0.),calm=1.-uStorm;
    vec2 flat_=normalize(d.xz+1e-5),sunward=normalize(uSunDir.xz);
    float toward=dot(flat_,sunward)*.5+.5,s=max(dot(d,uSunDir),0.);
    // Gold by the sun, and rose and violet across from it.
    vec3 low=mix(mix(uLow,uLow*vec3(.80,.66,1.02)+uTop*.12,uGold),mix(uLow,uSunColor*vec3(1.05,.74,.46),uGold*.75),toward*toward*toward);
    vec3 c=mix(low,uTop,pow(smoothstep(-.02,.58,y),.72));
    c+=uSunColor*mix(vec3(.5),vec3(1.,.55,.26),uGold)*(pow(s,6.)*.10+pow(s,42.)*.26+pow(s,420.)*.7)*calm*(1.-.75*uStars);
    if(blur>3.9)return c;
    float side=atan(sunward.x*flat_.y-sunward.y*flat_.x,dot(flat_,sunward));
    vec3 t=textureLod(tClouds,vec2(side/6.28318+.5+uTime*.00012,sqrt(asin(y)/1.5708)),blur).rgb;
    float disc=smoothstep(.99925,.99955,s)*calm*(1.-uStars);
    c+=uSunColor*vec3(9.,7.,4.6)*disc;
    float cover=t.g*mix(1.,.8,uStars);
    vec3 ambient=mix(uTop,low,.42)*mix(1.,.75,uGold)*(.35+.85*t.b);
    vec3 cloud=ambient+uSunColor*mix(vec3(1.),vec3(1.12,.70,.44),uGold)*t.r*t.r*mix(3.1,.35,uStars);
    c=mix(c,cloud,cover*(1.-.6*uStorm));
    if(uStorm>.01){
      // A low, dark ceiling rolls in under all of that.
      vec2 at=d.xz/(y+.16)*1.35+vec2(uTime*.03,0.);float n=puffs(at);
      float lit=clamp((n-puffs(at+sunward*.16))*3.+.5,0.,1.);
      vec3 dark=mix(mix(uTop,uLow,.5)*.42,uLow*.95,lit*.8);
      c=mix(c,dark,smoothstep(.12,.5,n)*smoothstep(.0,.13,y)*uStorm*.95);
      c+=vec3(.6,.7,.85)*uFlash*(.15+n*.9);
    }
    if(uStars>.02){
      vec2 g=vec2(atan(d.z,d.x)*58.,d.y*80.);vec2 id=floor(g);float r=dots(id);
      vec2 o=fract(g)-.5-(vec2(dots(id+7.),dots(id+3.))-.5)*.7;
      float star=step(.72,r)*smoothstep(.11*(.4+r*.8),.0,length(o))*(.6+.4*sin(uTime*(.6+r)+r*40.));
      c+=mix(vec3(.75,.86,1.),vec3(1.,.86,.7),dots(id+11.))*2.2*pow(dots(id+5.),3.)*star*uStars*smoothstep(.02,.2,d.y)*(1.-cover)*calm;
      float a=atan(d.z,d.x),band=puffs(vec2(a*3.+uTime*.02,uTime*.03));
      float curtain=smoothstep(.06,.16+band*.25,d.y)*smoothstep(.62,.22,d.y);
      c+=mix(vec3(.05,.55,.42),vec3(.35,.2,.6),smoothstep(.15,.5,d.y))*curtain*pow(vn(vec2(a*16.+band*5.,uTime*.08)),1.6)*.32*smoothstep(.6,1.,uStars)*(1.-cover*.8)*calm;
    }
    return c;
  }
  // The night over the gate: a painting made ahead of time, with the moon behind its clouds.
  vec3 nightSky(vec3 d,float blur){
    float a=atan(d.z*uNightAhead.x-d.x*uNightAhead.y,dot(d.xz,uNightAhead));
    vec4 t=textureLod(tNight,vec2(a/3.14159+.5,min(asin(clamp(d.y,0.,1.))/1.0472,.995)),blur);
    vec3 c=pow(t.rgb,vec3(2.4))*1.6;
    float m=dot(d,uMoonDir);
    if(m>.9){
      vec2 spot=vec2(dot(d.xz,vec2(-uMoonDir.z,uMoonDir.x)),d.y-uMoonDir.y)*36.;
      float seas=vn(spot*1.3+4.)*.6+vn(spot*3.1+9.)*.4;
      float disc=smoothstep(.99962,.99968,m);
      c+=(vec3(.93,.96,1.)*(.8-.52*smoothstep(.42,.72,seas))*disc*(blur<1.?1.:1.6)
        +vec3(.30,.42,.60)*(exp((m-1.)*900.)*.34+exp((m-1.)*90.)*.13))*(.25+.75*t.a);}
    return c;}
  vec3 skyAt(vec3 d,float blur){
    if(uGateNight>.995)return nightSky(d,blur>3.9?3.:blur>1.?1.:0.);
    vec3 c=paintedSky(d,blur);
    return uGateNight>.005?mix(c,nightSky(d,blur>1.?2.:0.),uGateNight):c;
  }`;

/**
 * Photo grain for painted things, laid on from three sides so nothing needs unwrapping.
 *
 * @param {T.Material} material
 * @param {'wood'|'rock'} kind
 */
export function finishPaint(material, photos, kind) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      tGround: { value: photos.ground },
      tRock: { value: photos.rock },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO,vON;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvO=transformed;vON=normal;',
      );
    const grain = {
      wood: `vec2 q=abs(vON.x)>.6?vO.zy:abs(vON.y)>.6?vO.xz:vO.xy;
        diffuseColor.rgb*=mix(1.,texture2D(tGround,q*.24).b*2.,.85);`,
      rock: `vec2 q=abs(vON.x)>.6?vO.zy:abs(vON.y)>.6?vO.xz:vO.xy;
        diffuseColor.rgb*=texture2D(tRock,q*.16).rgb*2.;`,
    }[kind];
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vO,vON;uniform sampler2D tGround,tRock;',
      )
      .replace('#include <color_fragment>', `#include <color_fragment>\n{${grain}}`);
  };
  material.customProgramCacheKey = () => `finish-${kind}`;
}

export const skyLight = () =>
  new T.LightProbe(new T.SphericalHarmonics3().set(SKY_LIGHT.map((c) => new T.Vector3(...c))), 0.5);

export const SKY_FRAGMENT = `precision highp float;varying vec3 vD;${GLSL_NOISE}${GLSL_SKY}
  void main(){
    vec3 d=normalize(vD);
    vec3 c=skyAt(vec3(d.x,max(d.y,0.),d.z),0.);
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Long, slow waves. Gives how high the sea is at a point, and how it slopes. */
export const GLSL_SWELL = `
  uniform float uSwell,uTime;
  vec3 swell(vec2 p){
    vec3 s=vec3(0.);
    vec2 k1=vec2(.082,.055),k2=vec2(-.061,.128),k3=vec2(.212,.118),k4=vec2(-.27,.21);
    float a=dot(p,k1)-uTime*.95,b=dot(p,k2)-uTime*1.12,c=dot(p,k3)-uTime*1.5,d=dot(p,k4)-uTime*1.8;
    s+=vec3(sin(a),k1*cos(a))*.34;s+=vec3(sin(b),k2*cos(b))*.22;
    s+=vec3(sin(c),k3*cos(c))*.10;s+=vec3(sin(d),k4*cos(d))*.06;
    return s*uSwell;}`;

/** The sea: rings of points around the camera, close together near it and far apart far away. */
export function seaShape(isSmall) {
  const rings = isSmall ? 90 : 130,
    spokes = isSmall ? 120 : 180;
  const position = [0, 0, 0],
    index = [];
  const farthest = 2900,
    nearest = 1.2;
  for (let i = 0; i < rings; i++) {
    const r = nearest * (farthest / nearest) ** (i / (rings - 1));
    for (let j = 0; j < spokes; j++) {
      const t = (j / spokes) * 2 - 1;
      // Most of the spokes point the way the camera looks.
      const a = Math.PI * (t * 0.42 + t ** 3 * 0.58);
      position.push(Math.sin(a) * r, 0, -Math.cos(a) * r);
      const next = (j + 1) % spokes,
        here = 1 + i * spokes;
      if (i === 0) index.push(0, 1 + next, 1 + j);
      else {
        const before = here - spokes;
        index.push(before + j, before + next, here + j, before + next, here + next, here + j);
      }
    }
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  shape.setIndex(index);
  return shape;
}

export const SEA_VERTEX = `uniform mat4 uMirror;uniform vec3 uCam;uniform vec2 uFacing;
  varying vec4 vM;varying vec3 vP;varying vec3 vSwell;${GLSL_SWELL}
  void main(){
    vec3 p=vec3(position.z*-uFacing.x-position.x*uFacing.y,0.,position.z*-uFacing.y+position.x*uFacing.x);
    float far=length(position.xz);p.xz+=uCam.xz;
    vM=uMirror*vec4(p,1.);
    vSwell=swell(p.xz)*exp(-far/260.);p.y=vSwell.x;vP=p;
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;

export const SEA_FRAGMENT = `precision highp float;varying vec4 vM;varying vec3 vP,vSwell;
  uniform sampler2D tMirror,tDepth,tWaves,tShore,tFoam;uniform vec4 uBox,uShoreBox;uniform vec3 uCam,uGateAt;uniform vec2 uFog;
  uniform float uUseMirror,uLift,uGateNear,uLampOn,uDoor;${GLSL_NOISE}${GLSL_SKY}
  vec2 ripple(vec2 p){return (texture2D(tWaves,p).xy-.5)*7.;}
  void main(){
    vec3 view=uCam-vP;float dist=length(view);view/=dist;
    float t=uTime*(1.+uStorm*.8);vec2 p=vP.xz;float close=exp(-dist*.9/uFog.x);
    // Three sizes of the same waves, turned and moving apart, so that no pattern shows.
    vec2 q=mat2(.80,.60,-.60,.80)*p,r3=mat2(.28,-.96,.96,.28)*p;
    vec2 g1=ripple(p/83.+vec2(t*.013,t*.008)),g2=ripple(q/31.+vec2(-t*.026,t*.021)),g3=ripple(r3/9.7+vec2(t*.055,-t*.047));
    g2=vec2(g2.x*.80+g2.y*.60,-g2.x*.60+g2.y*.80);g3=vec2(g3.x*.28-g3.y*.96,g3.x*.96+g3.y*.28);
    vec2 g=g1*.040+g2*.028+g3*.021*(.25+.75*exp(-dist/70.));
    g*=(.55+.45*close)*(1.+uStorm*1.1);
    g+=vSwell.yz;
    vec3 n=normalize(vec3(-g.x,1.,-g.y));
    float fres=.03+.97*pow(1.-max(dot(n,view),0.),4.5);
    vec3 r=reflect(-view,n);r.y=abs(r.y);
    // By the gate, almost all that the water shows is in the mirror.
    bool isMirrorOnly=uUseMirror>.5&&uGateNear>.99;
    vec3 refl=isMirrorOnly?vec3(.02,.05,.09):skyAt(r,uGold>.5?2.5:4.);
    if(uUseMirror>.5){
      vec2 uv=vM.xy/vM.w+vec2(-g.x,-g.y)*vec2(.40,.48);
      // Ripples stretch a reflection up and down more than sideways.
      vec2 tall=vec2(0.,.010+.026*exp(-dist/60.)),wide=vec2(tall.y*.5,tall.y*.3);
      vec3 m=texture2D(tMirror,clamp(uv,.002,.998)).rgb;
      if(uGateNear>.01)m=m*.32
        +(texture2D(tMirror,clamp(uv+tall,.002,.998)).rgb+texture2D(tMirror,clamp(uv-tall,.002,.998)).rgb)*.2
        +(texture2D(tMirror,clamp(uv+wide,.002,.998)).rgb+texture2D(tMirror,clamp(uv-wide,.002,.998)).rgb)*.14;
      refl=mix(refl,m,mix(.62,.94,uGateNear));}
    vec2 duv=(p-uBox.xy)/uBox.zw;
    float inside=step(0.,duv.x)*step(duv.x,1.)*step(0.,duv.y)*step(duv.y,1.);
    vec4 bed=mix(vec4(0.,0.,-6.,1.),texture2D(tDepth,duv),inside);
    float h=max(-6.,bed.b+uLift);bool isShore=h>-5.;
    refl*=mix(vec3(.72,.92,1.02),vec3(.92,.97,1.),uGateNear);
    // Surf. Waves come in one after another, stand up as it gets shallow, break, and leave lace.
    float foam=uStorm*smoothstep(.6,.8,vn(p*.45+t*.35)*.5+vn(p*2.2-t*.3)*.5)*.6*close;
    vec3 foamColor=mix(vec3(.92,.97,.98),vec3(1.,.91,.85),uGold)*min(1.,uDaylight*1.1);
    float lace=0.;
    if(uGateNear>.01)lace=vn(p*1.5+t*.1)*.55+vn(p*3.7-t*.16)*.45;
    vec3 sand=vec3(0.);float caustic=0.,standing=0.;
    if(isShore){
      vec2 inland=-bed.xy/(length(bed.xy)+.02);
      float wobble=vn(p*.13+t*.03)*1.1+vn(p*.5)*.28;
      float run=h*.36+wobble-t*.075,roll=fract(run),set=.55+.45*sin(floor(run)*2.4+p.x*.05);
      // The lace drifts in with each wave and slides back a little.
      vec2 fp=p/13.+inland*(-.05*roll);
      vec4 f1=texture2D(tFoam,fp+g*.12),f2=texture2D(tFoam,fp.yx*2.3+.4-g*.1);
      float web=max(f1.r*.75,f2.g*.55)+f1.b*.25;
      float shallow=smoothstep(-3.2,-.9,h);
      float crest=smoothstep(.74,.95,roll)*smoothstep(1.,.965,roll);
      standing=shallow*set*smoothstep(.45,.93,roll)*smoothstep(1.,.95,roll);
      float broken=smoothstep(-2.3,-1.1,h+set*.6);
      float age=1.-roll;
      float trail=smoothstep(.28+age*.62,.62+age*.55,web)*smoothstep(-2.6,-.7,h+set*.5)*(1.-age*.55);
      float edge=smoothstep(-.8,-.10,h+(f1.b-.5)*.9+(wobble-.7)*.3);
      float lip=smoothstep(-.32,-.02,h+(f2.b-.5)*.35);
      foam=max(foam,max(crest*broken*set*(.72+.4*web),max(trail,max(edge*smoothstep(.36,.7,web),lip*.85))));
      // The steep front of the wave, turned to the beach.
      g+=inland*shallow*set*(crest*.55-smoothstep(.4,.8,roll)*(1.-crest)*.16);
      // Light through the ripples, dancing on the sand.
      vec2 cp=p/7.+g*.5;
      caustic=min(texture2D(tFoam,cp+t*vec2(.013,.009)).r,texture2D(tFoam,cp.yx*1.17-t*vec2(.011,.014)).r);
      caustic=caustic*caustic*1.7*smoothstep(-4.6,-1.2,h)*smoothstep(-.05,-.6,h);
      sand=mix(vec3(.225,.16,.105),vec3(.60,.47,.31),smoothstep(-.1,-1.1,h))*(.72+.5*f1.b);
    }
    // Red light goes first, so the water turns from clear to turquoise to deep blue.
    float depth=max(-h,0.)*(1.+.5*(1.-view.y));
    vec3 through=exp(-depth*vec3(1.25,.34,.36));
    vec3 body=mix(vec3(.012,.36,.36),vec3(.004,.115,.165),smoothstep(1.4,5.6,-h));
    vec3 water=mix(body,sand*(.8+caustic*1.5),through*smoothstep(-5.,-3.,h));
    // It comes through the tops of the swell and the backs of breaking waves too.
    water*=1.+max(vSwell.x,0.)*1.1;
    water+=vec3(.03,.24,.20)*standing*.8*(1.-through.g*.5);
    water*=uDaylight*mix(vec3(1.),vec3(.8,.95,.95),uStorm);
    vec3 c;
    if(uGateNear>.01){
      // Around the feet of the gate and its cliffs.
      vec2 l=p-uGateAt.xy;vec2 ahead=uAhead;
      vec2 at=vec2(-l.x*ahead.y+l.y*ahead.x,-dot(l,ahead));
      vec2 su=(at-uShoreBox.xy)/uShoreBox.zw;
      float isNear=step(0.,su.x)*step(su.x,1.)*step(0.,su.y)*step(su.y,1.)*uGateNear;
      float rock=mix(9.,texture2D(tShore,su).r*9.,isNear);
      float wash=.9+.9*sin(vSwell.x*4.+rock*.8-t*.7+vn(p*.2)*4.);
      float lip=smoothstep(.95+wash*.4,.0,rock+(lace-.5)*1.4);
      float trail=smoothstep(4.6,1.2,rock)*smoothstep(.56,.78,lace+.12*sin(rock*2.6-t*1.1));
      float f=clamp(lip*(.45+.55*smoothstep(.3,.6,lace))+trail*.5,0.,1.);
      vec2 a=vec2(abs(at.x)-11.7,at.y-6.3);
      vec3 lamp=vec3(1.,.44,.13)*uLampOn/(1.+dot(a,a)*.02+5.);
      vec3 dawn=vec3(1.,.58,.25)*uDoor*exp(-at.x*at.x*.006-max(at.y,0.)*.03)*step(-12.,at.y);
      vec3 gateFoam=vec3(.12,.18,.28)+lamp*1.6+dawn*.8;
      foamColor=mix(foamColor,gateFoam,uGateNight);
      foam=max(foam,f*.8*uGateNear);
      water*=mix(1.,.55,uGateNight);
      water+=(vec3(.02,.10,.09)*lamp.r*.5+vec3(.10,.07,.03)*dawn.r*.5)*uGateNight;
    }
    c=mix(water,refl,clamp(fres*.9,0.,mix(.72,.96,uGateNear))*(isShore?smoothstep(.05,-.8,h)*.75+.25:1.));
    c=mix(c,foamColor,clamp(foam,0.,.95));
    vec3 low=normalize(vec3(uSunDir.x,mix(max(uSunDir.y,.05),.075,uGold),uSunDir.z));
    vec2 sp=g*1.25;vec3 rs=reflect(-view,normalize(vec3(-sp.x,1.,-sp.y)));
    float shine=pow(max(dot(rs,low),0.),180.)*1.7+pow(max(dot(rs,low),0.),22.)*.07;
    c+=mix(uSunColor*.6,vec3(1.,.60,.30),uGold)*shine*(1.-foam)*(1.-uStorm)*(1.-uGateNight);
    if(uGateNight>.01){
      // Moonlight on the water. The mirror already knows where the gate is in its way.
      float moon=pow(max(dot(rs,uMoonDir),0.),260.)*.7+pow(max(dot(rs,uMoonDir),0.),40.)*.035;
      c+=vec3(.62,.78,1.)*moon*(1.-foam)*uGateNight*smoothstep(.02,.10,dot(refl,vec3(.33)));}
    if(dist>uFog.x*.9){
      vec3 haze=skyAt(normalize(vec3(-view.x,0.,-view.z)),5.);
      c=mix(c,haze,smoothstep(uFog.x*.9,uFog.y*1.25,dist));}
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Pinpricks of light behind the painted night clouds. */
export function createStars(uniforms, isSmall) {
  const random = seeded(404),
    position = [],
    about = [];
  for (let i = 0; i < (isSmall ? 1100 : 1900); i++) {
    const a = (random() - 0.5) * Math.PI,
      up = Math.asin(0.03 + 0.95 * random());
    position.push(Math.sin(a) * Math.cos(up), Math.sin(up), -Math.cos(a) * Math.cos(up));
    about.push(random() ** 7, random(), random());
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  shape.setAttribute('aStar', new T.Float32BufferAttribute(about, 3));
  const stars = new T.Points(
    shape,
    new T.ShaderMaterial({
      uniforms: { ...uniforms, uDots: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `attribute vec3 aStar;uniform sampler2D tNight;uniform vec2 uNightAhead;uniform vec3 uMoonDir;
        uniform float uTime,uDots,uGateNight;varying vec3 vC;void main(){
          vec3 d=vec3(-position.z*uNightAhead.x-position.x*uNightAhead.y,position.y,-position.z*uNightAhead.y+position.x*uNightAhead.x);
          float clear=textureLod(tNight,vec2(atan(position.x,-position.z)/3.14159+.5,min(asin(position.y)/1.0472,.995)),1.).a;
          clear=smoothstep(.55,1.,clear)*(1.-smoothstep(.985,.999,dot(d,uMoonDir)));
          float twinkle=.75+.25*sin(uTime*(1.5+aStar.y*4.)+aStar.z*40.);
          vC=mix(vec3(.72,.84,1.),vec3(1.,.86,.70),step(.8,aStar.y))*(.16+1.9*aStar.x)*clear*twinkle*uGateNight;
          gl_PointSize=(1.25+2.3*aStar.x)*uDots;
          gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+d*880.,1.);}`,
      fragmentShader: `varying vec3 vC;void main(){float r=length(gl_PointCoord-.5)*2.;
        gl_FragColor=vec4(vC*smoothstep(1.,.2,r),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
  );
  stars.frustumCulled = false;
  stars.renderOrder = -9;
  return stars;
}
