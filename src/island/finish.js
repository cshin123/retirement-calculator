import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { clamp, noise, seeded, smooth } from './math.js';
import { C } from './skies.js';

/* The painted-film finish for the island: light from a photo of a real sunset, photo textures,
   soft shade in the corners, fuller trees, grass and surf. world.js puts them all together. */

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
const HAS_SMALL = new Set(['clouds']);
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
  photos.waves.anisotropy = isSmall ? 2 : 8;
  await Promise.race([
    Promise.all(loading),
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

const GLSL_ROCK = `
  uniform sampler2D tRock,tRockN,tGround;
  vec3 rockPhoto(vec3 p,vec2 w,float s){
    return (texture2D(tRock,p.zy*s).rgb*w.x+texture2D(tRock,p.xy*s).rgb*w.y)*2.;}
  vec3 rockBump(vec3 p,vec2 w,float s){
    vec2 a=texture2D(tRockN,p.zy*s).xy*2.-1.,b=texture2D(tRockN,p.xy*s).xy*2.-1.;
    return vec3(b.x*w.y,a.y*w.x+b.y*w.y,a.x*w.x);}`;

export const SHADE = 'attribute float aShade;varying float vShade;';

/** What replaces the colors of the land. Heights and the money lines stay where they were. */
export function finishLand(shader, photos, { shore, isSmall }) {
  Object.assign(shader.uniforms, noiseUniform(), {
    tRock: { value: photos.rock },
    tRockN: { value: photos.rockNormal },
    tGround: { value: photos.ground },
  });
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vW;varying vec3 vNw;${SHADE}`)
    .replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvW=transformed;vNw=objectNormal;vShade=aShade;',
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vW;varying vec3 vNw;varying float vShade;uniform float uStep,uNight;
      float gLine;vec3 gN;${GLSL_NOISE}${GLSL_ROCK}`,
    )
    .replace(
      '#include <color_fragment>',
      `
      vec3 wn=normalize(vNw);
      float n1=vn(vW.xz*.16+vW.y*.05),n2=vn(vW.xz*.6+vec2(vW.y*.3)),n4=vn(vW.xz*.045+9.);
      vec2 w=pow(abs(wn.xz)+.02,vec2(3.));w/=w.x+w.y;
      float steep=1.-wn.y;
      vec3 photo=rockPhoto(vW,w,.075);
      vec3 broad=${isSmall ? 'vec3(.8+.4*n1)' : 'rockPhoto(vW,w,.021)'};
      float rough=dot(photo,vec3(.33));
      vec3 turf=texture2D(tGround,vW.xz*.11).rgb*2.;
      vec3 turf2=texture2D(tGround,vW.xz*.031+.37).rgb*2.;

      float rock=smoothstep(.29,.42,steep+(rough-1.)*.1+(n1-.5)*.16+smoothstep(15.,34.,vW.y)*.16);
      // Grass: deep in the hollows, sunlit and drier on the rises.
      vec3 grass=mix(vec3(.052,.13,.032),vec3(.17,.255,.045),smoothstep(.25,.8,n1*.6+n4*.5));
      grass=mix(grass,vec3(.30,.25,.07),smoothstep(.62,.9,n2*.5+n4*.6)*.5);
      grass=mix(grass,vec3(.075,.135,.06),smoothstep(12.,26.,vW.y)*.6);
      grass*=mix(1.,turf.r,.75)*mix(1.,turf2.r,.55);
      // Rock: slanted beds of warm and cool stone.
      float bed=vW.y*.42+vW.x*.035+(n1-.5)*1.5+(rough-1.)*.5;
      float layer=vn(vec2(bed*1.6,3.)),thin=vn(vec2(bed*6.,8.));
      vec3 stone=mix(vec3(.19,.12,.095),vec3(.47,.285,.18),smoothstep(.2,.8,layer));
      stone=mix(stone,vec3(.60,.43,.29),smoothstep(.6,.95,thin)*.45);
      stone*=pow(max(photo,vec3(.02)),vec3(1.15))*mix(vec3(1.),broad,.8);
      stone=mix(stone,grass*.9,smoothstep(.62,.3,steep)*smoothstep(.9,1.25,turf2.r+n2*.3)*smoothstep(26.,12.,vW.y)*.7);
      vec3 col=mix(grass,stone,rock);
      // Sand, darker where the waves reach.
      float beach=smoothstep(3.1,1.7,vW.y+(n1-.5)*1.7+(turf.r-1.)*.5);
      vec3 sand=vec3(.78,.52,.27)*mix(1.,turf.g,.55)*(.9+.2*n2);
      float ripple=sin(vW.y*7.+n1*9.+n2*2.);
      sand*=1.+.035*ripple;
      float wet=smoothstep(.95,.25,vW.y+(n2-.5)*.35);
      sand=mix(sand,vec3(.30,.20,.13),wet*.72);
      col=mix(col,sand,beach*(1.-rock*.75));
      float snow=smoothstep(27.,33.5,vW.y+(n1-.5)*9.+(rough-1.)*3.)*smoothstep(.66,.4,steep+(rough-1.)*.16);
      col=mix(col,vec3(.86,.87,.95),snow);
      col*=mix(.5,1.,smoothstep(-2.5,.4,vW.y));

      float lv=(vW.y-${shore.toFixed(2)})/uStep;
      gLine=(1.-smoothstep(.4,1.35,abs(fract(lv+.5)-.5)/max(fwidth(lv),1e-4)))*step(.5,lv)*smoothstep(.5,.12,fwidth(lv));
      col=mix(col,vec3(1.,.80,.52),gLine*.42);

      // Shade settles in the corners, a little blue, as it does outdoors.
      col*=mix(vec3(.24,.235,.34),vec3(1.),smoothstep(.0,1.,vShade));
      vec3 bump=${isSmall ? 'rockBump(vW,w,.034)*1.35' : 'rockBump(vW,w,.075)*.75+rockBump(vW,w,.021)*.9'};
      float bumpy=rock*(1.-snow*.75);
      gN=normalize(wn+bump*bumpy+vec3(turf.r-1.,0.,turf2.r-1.)*.32*(1.-rock)*(1.-beach)
        +vec3(.05,0.,.12)*ripple*beach);
      diffuseColor.rgb=col;`,
    )
    .replace(
      '#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\nnormal=normalize((viewMatrix*vec4(gN,0.)).xyz);',
    )
    .replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.8,.5)*gLine*uNight*.75;',
    );
}

/**
 * Photo grain for painted things, laid on from three sides so nothing needs unwrapping.
 *
 * @param {T.Material} material
 * @param {'wood'|'rock'|'roof'} kind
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
      // Rows of tiles, each a slightly different clay.
      roof: `vec2 q=abs(vON.x)>.35&&abs(vON.z)<.9?vec2(vO.z,vO.y*1.25):vO.xy;
        vec2 t=q*vec2(1.7,2.6);t.x+=.5*mod(floor(t.y),2.);vec2 f=fract(t);
        float r=fract(sin(dot(floor(t),vec2(12.99,78.23)))*43758.5);
        diffuseColor.rgb*=(.68+.5*r)*mix(.45,1.,smoothstep(0.,.3,f.y))*mix(.7,1.,smoothstep(0.,.12,f.x));`,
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

/** Leaves that catch the light unevenly. For trees, whose colors come from each tree. */
function leafMaterial(photos) {
  const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tGround = { value: photos.ground };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvO=position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO;uniform sampler2D tGround;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float leaf=texture2D(tGround,vec2(vO.x+vO.z*.8,vO.y*.9+vO.z*.3)*.21).r*2.;
        diffuseColor.rgb*=mix(1.,leaf,.8);`,
      )
      // Both sides of a leaf take light the way the crown faces.
      .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);');
  };
  return material;
}

function buildGeometry({ position, normal, color }) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3));
  return g;
}

/** A fir with drooping, ragged tiers, dark near the trunk and light at the tips. */
function firShape(isSmall) {
  const out = { position: [], normal: [], color: [] };
  const random = seeded(91);
  const tiers = isSmall ? 5 : 7,
    points = isSmall ? 7 : 9;
  const add = (x, y, z, up, light) => {
    const flat = Math.hypot(x, z) || 1,
      l = Math.hypot(1, up);
    out.position.push(x, y, z);
    out.normal.push(x / flat / l, up / l, z / flat / l);
    out.color.push(light, light, light);
  };
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1),
      top = 2.5 + t * 3.6,
      low = 0.75 + t * 4.35,
      reach = 1.22 * (1 - t) ** 0.8 + 0.2,
      twist = random() * 6;
    const tips = Array.from({ length: points * 2 }, (_, k) => {
      const isTip = k % 2 === 0,
        a = twist + (k / (points * 2)) * Math.PI * 2;
      const r = reach * (isTip ? 0.88 + random() * 0.3 : 0.58);
      return [
        Math.sin(a) * r,
        low + (isTip ? -0.12 : 0.3) + random() * 0.1,
        Math.cos(a) * r,
        isTip,
      ];
    });
    tips.forEach((p, k) => {
      const q = tips[(k + 1) % tips.length];
      add((p[0] + q[0]) * 0.02, top, (p[2] + q[2]) * 0.02, 1.4, 0.42 + t * 0.3);
      for (const [x, y, z, isTip] of [p, q]) add(x, y, z, 0.55, isTip ? 1.3 : 0.6);
    });
  }
  return buildGeometry(out);
}

/** A round tree: a few soft clumps of leaves on a trunk. */
function roundShape(isSmall) {
  const out = { position: [], normal: [], color: [] };
  const clumps = [
    [0, 3.3, 0, 1.35],
    [0.85, 2.7, 0.35, 0.95],
    [-0.75, 2.6, 0.5, 0.95],
    [0.05, 2.7, -0.85, 0.95],
  ].slice(0, isSmall ? 3 : 4);
  for (const [cx, cy, cz, r] of clumps) {
    const ball = new T.IcosahedronGeometry(1, isSmall ? 1 : 2),
      p = ball.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const lump = r * (0.82 + 0.42 * noise(x * 2.1 + cx * 9 + 20, y * 2.1 + z * 1.7 + 20));
      const px = cx + x * lump,
        py = cy + y * lump * 0.92,
        pz = cz + z * lump;
      out.position.push(px, py, pz);
      // Halfway between the clump and the whole crown, so clumps show without looking like balls.
      const n = new T.Vector3(x + px * 0.35, y + (py - 2.6) * 0.35, z + pz * 0.35).normalize();
      out.normal.push(n.x, n.y, n.z);
      const light = 0.5 + 0.75 * smooth(1.5, 4.4, py);
      out.color.push(light, light, light);
    }
  }
  const trunk = new T.CylinderGeometry(0.13, 0.24, 2.4, 5, 1, true).toNonIndexed();
  for (let i = 0; i < trunk.attributes.position.count; i++) {
    const { position: p, normal: n } = trunk.attributes;
    out.position.push(p.getX(i), p.getY(i) + 1.2, p.getZ(i));
    out.normal.push(n.getX(i), n.getY(i), n.getZ(i));
    out.color.push(0.3, 0.24, 0.3);
  }
  return buildGeometry(out);
}

const FIR_COLORS = ['#2f6238', '#3b7440', '#28563c', '#4d7f3d'].map((c) => C(c));
const ROUND_COLORS = ['#5d9440', '#7ba544', '#e08a35', '#d96a2c', '#ecae48'].map((c) => C(c));

/** Two kinds of trees, standing where the island already had its trees. */
export function createTrees(spots, photos, isSmall) {
  const random = seeded(733),
    material = leafMaterial(photos);
  const isRound = spots.map(({ x, z, isWarm }) => isWarm || noise(x * 0.09 + 70, z * 0.09) > 0.66);
  const countOf = (round) => isRound.filter((r) => r === round).length;
  const firs = new T.InstancedMesh(firShape(isSmall), material, Math.max(1, countOf(false)));
  const rounds = new T.InstancedMesh(roundShape(isSmall), material, Math.max(1, countOf(true)));
  const slots = spots.map(({ isWarm }, i) => {
    const mesh = isRound[i] ? rounds : firs,
      slot = (mesh.userData.used = (mesh.userData.used ?? -1) + 1);
    const color = isRound[i]
      ? ROUND_COLORS[isWarm ? 2 + ((random() * 3) | 0) : (random() * 2) | 0]
      : FIR_COLORS[(random() * 4) | 0];
    mesh.setColorAt(slot, color.clone().multiplyScalar(0.8 + random() * 0.45));
    return [mesh, slot];
  });
  const group = new T.Group();
  for (const mesh of [firs, rounds]) {
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return {
    group,
    setMatrixAt: (i, matrix) => slots[i][0].setMatrixAt(slots[i][1], matrix),
    update() {
      firs.instanceMatrix.needsUpdate = rounds.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Tufts of grass that sway. They thin out by themselves where it's steep, high or sandy. */
export function createGrass({ time, isSmall, spots }) {
  const position = [],
    normal = [],
    color = [];
  const random = seeded(17);
  for (let i = 0; i < 7; i++) {
    const a = random() * 6.28,
      x = (random() - 0.5) * 0.9,
      z = (random() - 0.5) * 0.9,
      tall = 0.5 + random() * 0.6,
      lean = (random() - 0.5) * 0.5;
    const cx = Math.cos(a) * 0.085,
      cz = Math.sin(a) * 0.085;
    position.push(x - cx, 0, z - cz, x + cx, 0, z + cz, x + lean, tall, z + lean * 0.6);
    normal.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    color.push(0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 1.7, 1.65, 1.35);
  }
  const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, noiseUniform(), { uTime: time });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;${GLSL_NOISE}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 root=instanceMatrix[3].xyz;
        transformed.xz+=position.y*vec2(.3,.16)*(vn(root.xz*.09-uTime*vec2(.7,.35))-.35)*(1.+.3*sin(uTime*3.+root.x*2.));
        float n1=vn(root.xz*.16+root.y*.05),n4=vn(root.xz*.045+9.);
        vec3 blade=mix(vec3(.052,.13,.032),vec3(.17,.255,.045),smoothstep(.25,.8,n1*.6+n4*.5));
        vColor*=mix(blade,vec3(.075,.135,.06),smoothstep(12.,26.,root.y)*.6);`,
      )
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);');
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      'vec3 normal=normalize(vNormal);',
    );
  };
  const mesh = new T.InstancedMesh(
    buildGeometry({ position, normal, color }),
    material,
    isSmall ? 9000 : 18000,
  );
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const places = Array.from({ length: mesh.count }, () => ({
    ...spots(random),
    turn: random() * 6.28,
    size: 0.6 + random() * 0.75,
  }));
  const matrix = new T.Matrix4();
  return {
    mesh,
    /**
     * @param {(x: number, z: number) => number} heightAt
     * @param {(x: number, z: number) => number} isClear From 0, nothing grows here, to 1.
     * @param {number|null} [third] Plants only every third tuft, starting from this one.
     */
    plant(heightAt, isClear, third = null) {
      for (let i = third ?? 0; i < places.length; i += third === null ? 1 : 3) {
        const { x, z, turn, size } = places[i];
        const y = heightAt(x, z);
        const steep =
          Math.abs(heightAt(x + 0.8, z) - heightAt(x - 0.8, z)) +
          Math.abs(heightAt(x, z + 0.8) - heightAt(x, z - 0.8));
        const s =
          size * smooth(2.4, 3.4, y) * smooth(26, 19, y) * smooth(2, 1.2, steep) * isClear(x, z) ||
          0;
        const c = Math.cos(turn) * s,
          n = Math.sin(turn) * s;
        matrix.set(c, 0, n, x, 0, s, 0, y - 0.05, -n, 0, c, z, 0, 0, 0, 1);
        mesh.setMatrixAt(i, matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** A lumpy boulder, wrapped in the same rock photo as the cliffs. */
export function boulderShape(isSmall) {
  const g = new T.IcosahedronGeometry(1, isSmall ? 1 : 2),
    p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const r = 0.7 + 0.55 * noise(x * 1.5 + 30, y * 1.5 + z * 1.2 + 30);
    p.setXYZ(i, x * r, y * r, z * r);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * How open to the sky each point of the land is, from 0 to 1. This is the soft shade in corners,
 * done once each time the island changes rather than for every frame.
 */
export function shadeLand(shade, heights, across, down, dx, dz) {
  const steps = [1, 3, 7, 13],
    ways = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [0.7, 0.7],
      [-0.7, 0.7],
      [0.7, -0.7],
      [-0.7, -0.7],
    ];
  const row = across + 1;
  const looks = ways.map(([wx, wz]) =>
    steps.map((s) => {
      const k = Math.round(wx * s),
        j = Math.round(wz * s);
      return [k, j, 1 / Math.hypot(k * dx, j * dz)];
    }),
  );
  for (let j = 0, i = 0; j <= down; j++)
    for (let k = 0; k <= across; k++, i++) {
      const h = heights[i];
      if (h < -3) {
        shade[i] = 1;
        continue;
      }
      let hidden = 0;
      for (const way of looks) {
        let rise = 0;
        for (const [ak, aj, per] of way) {
          const kk = clamp(k + ak, 0, across),
            jj = clamp(j + aj, 0, down);
          const slope = (heights[jj * row + kk] - h) * per;
          if (slope > rise) rise = slope;
        }
        hidden += rise / Math.sqrt(1 + rise * rise);
      }
      shade[i] = Math.max(0, 1 - (hidden / 8) * 1.25);
    }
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
  uniform sampler2D tMirror,tDepth,tWaves,tShore;uniform vec4 uBox,uShoreBox;uniform vec3 uCam,uGateAt;uniform vec2 uFog;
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
    float h=max(-6.,mix(-6.,texture2D(tDepth,duv).b,inside)+uLift);
    // Clear over the sand, turquoise on the shelf, then deep.
    vec3 deep=vec3(.004,.12,.165),shelf=vec3(.01,.36,.37),clear=vec3(.34,.50,.36);
    refl*=mix(vec3(.72,.92,1.02),vec3(.92,.97,1.),uGateNear);
    vec3 water=mix(deep,shelf,smoothstep(-5.8,-1.9,h));
    water=mix(water,clear,smoothstep(-2.1,-.1,h));
    bool isShore=h>-5.;
    if(isShore){
    vec2 cp=p*.75+g*6.;
    float web=1.-abs(vn(cp+t*.35)-vn(cp*1.13-t*.3+7.))*3.6;
    water*=1.+.5*smoothstep(.55,1.,web)*smoothstep(-5.,-1.,h);
    }
    // Light comes through the tops of the swell.
    water*=1.+max(vSwell.x,0.)*1.1;
    water*=uDaylight*mix(vec3(1.),vec3(.8,.95,.95),uStorm);
    // Surf: a bright edge, and two lines of foam rolling in, broken into lace.
    float foam=uStorm*smoothstep(.6,.8,vn(p*.45+t*.35)*.5+vn(p*2.2-t*.3)*.5)*.6*close;
    vec3 foamColor=mix(vec3(.95,1.,1.),vec3(1.,.90,.84),uGold)*min(1.05,uDaylight*1.15);
    float lace=0.;
    if(isShore||uGateNear>.01)lace=vn(p*1.5+t*.1)*.55+vn(p*3.7-t*.16)*.45;
    if(isShore){
    float wobble=(vn(p*.22+t*.06)-.5)*1.5;
    float roll=fract(h*.42+wobble*.5-t*.075);
    float wave=smoothstep(.62,.97,roll)*smoothstep(1.,.97,roll)*smoothstep(-3.4,-.5,h);
    float edge=smoothstep(-.75,-.08,h+(vn(p*.9+t*.25)-.5)*.6);
    foam=max(foam,max(edge*(.55+.45*smoothstep(.3,.6,lace)),wave*smoothstep(.38,.62,lace)*.9));
    }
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
    c=mix(water,refl,clamp(fres*.9,0.,mix(.72,.96,uGateNear)));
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

/** The trail: packed earth with worn edges, lit and shaded like the ground it's on. */
export function trailMaterial(photos, uniforms) {
  const material = new T.MeshLambertMaterial({ side: T.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, noiseUniform(), uniforms, { tGround: { value: photos.ground } });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aT,aSide;varying float vT,vS;varying vec3 vP;',
      )
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvT=aT;vS=aSide;vP=position;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying float vT,vS;varying vec3 vP;uniform float uWork;uniform sampler2D tGround;${GLSL_NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `if(vP.y<.15)discard;
        float e=abs(vS)+(vn(vP.xz*2.1)-.5)*.55+(vn(vP.xz*6.)-.5)*.2;if(e>.93)discard;
        vec3 earth=mix(vec3(.80,.50,.24),vec3(.86,.74,.57),step(uWork,vT));
        earth*=mix(1.,texture2D(tGround,vP.xz*.22).g*2.,.8)*mix(1.,.62,smoothstep(.45,.95,e));
        diffuseColor.rgb=earth;`,
      )
      .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);');
  };
  return material;
}
