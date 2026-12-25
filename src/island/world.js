import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import {
  ARRIVAL,
  cameraOnShortArrival,
  gateDistance,
  planFlight,
  risenBy,
  SHORT_ARRIVAL,
} from './arrival.js';
import {
  boulderShape,
  createGrass,
  createTrees,
  FINISH_SKY,
  finishLand,
  finishPaint,
  noiseUniform,
  SEA_FRAGMENT,
  shadeLand,
  SKY_FRAGMENT,
  skyLight,
  trailMaterial,
} from './finish.js';
import { createGate } from './gate.js';
import { makeHiker, makePet } from './hiker.js';
import { centerZ, clamp, fbm, mix, noise, ridged, seeded, smooth } from './math.js';
import { createSheet } from './sheet.js';
import { blankSky, blendSky, C, SKIES } from './skies.js';

/* The 3D island. Height above the sea is money: the ridge is your savings at
   each age, x runs through your life, and sea level is nothing left.
   `finish` is what loadFinish gives, for the painted-film look. */
export function createWorld(canvas, { still = false, small = false, finish = null } = {}) {
  const TAU = Math.PI * 2;
  const X0 = -85,
    X1 = 85; // where the first and last ages sit
  const GX = small ? 230 : 300,
    GZ = small ? 116 : 150;
  const MINX = -190,
    MAXX = 190,
    MINZ = -95,
    MAXZ = 80;
  const PEAK = 45,
    SHORE = 1.4; // units above the sea for the most money, and for $0.01
  const CURVE = 300;
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  if (finish) {
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
  }
  const heroSky = finish ? FINISH_SKY : SKIES.hero;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(38, 1, 0.8, 3200);
  scene.fog = new T.Fog(0xffffff, 170, 760);

  const LIGHT_X = X1 + 9,
    LIGHT_Z = centerZ(X1 + 9);

  const skyNow = blankSky(),
    skyGoal = blankSky(),
    skyTemp = blankSky();
  blendSky(skyNow, heroSky, heroSky, 0);

  const GLSL_NOISE = `
    float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
    float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
    float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.;a*=.5;}return s;}`;

  const shared = {
    uTime: { value: 0 },
    uTop: { value: skyNow.top },
    uLow: { value: skyNow.low },
    uSunColor: { value: skyNow.sun },
    uSea: { value: skyNow.sea },
    uStars: { value: 0 },
    uStorm: { value: 0 },
    uLift: { value: 0 },
    uFlash: { value: 0 },
    uSunDir: { value: new T.Vector3(0.8, 0.2, -0.6).normalize() },
    ...(finish && { tSky: { value: finish.sky } }),
  };

  const sky = new T.Mesh(
    new T.SphereGeometry(900, 32, 20),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: shared,
      vertexShader:
        'varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: finish
        ? SKY_FRAGMENT
        : `precision highp float;varying vec3 vD;uniform float uTime,uStars,uStorm,uFlash;
        uniform vec3 uTop,uLow,uSunColor,uSunDir;${GLSL_NOISE}
        void main(){
          vec3 d=normalize(vD);float y=max(d.y,0.);
          vec3 c=mix(uLow,uTop,pow(smoothstep(0.,.62,y),.72));
          float s=max(dot(d,uSunDir),0.);
          float calm=1.-uStorm;
          c+=uSunColor*(pow(s,7.)*.16+pow(s,60.)*.28)*calm;
          c=mix(c,mix(uSunColor,vec3(1.),.65),smoothstep(.99795,.99835,s)*calm);
          vec2 q=d.xz/(y+.16);
          float n=fb(q*1.15+vec2(uTime*.006,0.));
          float cover=smoothstep(mix(.52,.22,uStorm),mix(.86,.7,uStorm),n)*smoothstep(.015,.2,d.y);
          vec3 cloud=mix(mix(uLow,vec3(1.),.45),uTop*.75,max(uStorm*.8,uStars*.85));
          c=mix(c,cloud,cover*mix(.6,.9,uStorm)*(1.-uStars*.55));
          if(uStars>.02){
            vec2 g=vec2(atan(d.z,d.x)*58.,d.y*80.);vec2 id=floor(g);float r=h21(id);
            vec2 o=fract(g)-.5-(vec2(h21(id+7.),h21(id+3.))-.5)*.7;
            c+=vec3(.9,.95,1.)*step(.82,r)*smoothstep(.13,.0,length(o))*(.5+.5*sin(uTime*(.6+r)+r*40.)*.6)*uStars*smoothstep(.04,.25,d.y)*(1.-cover);
            float a=atan(d.z,d.x);float band=fb(vec2(a*3.+uTime*.02,uTime*.03));
            float cur=smoothstep(.1,.2+band*.25,d.y)*smoothstep(.62,.22,d.y);
            c+=mix(vec3(.05,.55,.42),vec3(.35,.2,.6),smoothstep(.15,.5,d.y))*cur*pow(vn(vec2(a*16.+band*5.,uTime*.08)),1.6)*.55*smoothstep(.6,1.,uStars);
          }
          c+=vec3(.6,.7,.8)*uFlash*(.25+cover);
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  const sun = new T.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  const shadowSize = small && !finish ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, {
    left: -118,
    right: 118,
    top: 78,
    bottom: -78,
    near: 20,
    far: 420,
  });
  sun.shadow.normalBias = 0.7;
  sun.shadow.bias = -0.0006;
  scene.add(sun, sun.target);
  const fill = new T.HemisphereLight(0xffffff, 0xffffff, 1.4);
  scene.add(fill);
  if (finish) scene.add(skyLight());

  // ---------- the island ----------
  // Everything on the island is in one group, so all of it can rise from the sea at once.
  const isle = new T.Group();
  scene.add(isle);
  const count = (GX + 1) * (GZ + 1);
  const pos = new Float32Array(count * 3),
    nor = new Float32Array(count * 3);
  const slopeOf = new Float32Array(count),
    baseOf = new Float32Array(count),
    curveAt = new Float32Array(count);
  const heights = new Float32Array(count);
  const DX = (MAXX - MINX) / GX,
    DZ = (MAXZ - MINZ) / GZ;
  const curveIndex = (x) => clamp(((x - MINX) / (MAXX - MINX)) * CURVE, 0, CURVE - 0.001);
  for (let j = 0, i = 0; j <= GZ; j++) {
    for (let k = 0; k <= GX; k++, i++) {
      const x = MINX + k * DX,
        z = MINZ + j * DZ;
      const n = fbm(x * 0.028 + 40, z * 0.028 + 7) * 2 - 1;
      const back = z < centerZ(x) ? 1.25 : 1;
      let d = Math.max(0, Math.abs(z - centerZ(x)) - 1.7) / ((33 + 10 * n) * back);
      d = Math.max(0, d + (fbm(x * 0.06, z * 0.06 + 30) - 0.47) * 0.5 * smooth(0, 0.3, d));
      const spur = ridged(x * 0.05 + 3, z * 0.035 + 8);
      const g =
        Math.pow(Math.max(0, 1 - d), 1.75) * (1 - 0.95 * (0.92 - spur) * smooth(0.02, 0.26, d));
      const r = Math.hypot(x - LIGHT_X, z - LIGHT_Z);
      slopeOf[i] = g;
      baseOf[i] =
        -7 * smooth(0.5, 1.15, d) +
        (fbm(x * 0.12, z * 0.12) - 0.45) * 1.6 * smooth(0.05, 0.4, d) +
        7.5 * Math.exp(-((r / 7.5) ** 2)) -
        11 * smooth(18, 60, Math.max(X0 - x, x - X1));
      curveAt[i] = curveIndex(x + (fbm(x * 0.04 + 90, z * 0.04) - 0.47) * 34 * smooth(0, 0.55, d));
      pos[i * 3] = x;
      pos[i * 3 + 2] = z;
    }
  }
  const triangles = new Uint32Array(GX * GZ * 6);
  for (let j = 0, q = 0; j < GZ; j++)
    for (let k = 0; k < GX; k++) {
      const a = j * (GX + 1) + k,
        b = a + 1,
        c = a + GX + 1,
        d = c + 1;
      if ((j + k) % 2) triangles.set([a, c, b, b, c, d], q);
      else triangles.set([a, c, d, a, d, b], q);
      q += 6;
    }
  const ground = new T.BufferGeometry();
  ground.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
  ground.setAttribute('normal', new T.BufferAttribute(nor, 3).setUsage(T.DynamicDrawUsage));
  const shade = new Float32Array(finish ? count : 0).fill(1);
  if (finish)
    ground.setAttribute('aShade', new T.BufferAttribute(shade, 1).setUsage(T.DynamicDrawUsage));
  ground.setIndex(new T.BufferAttribute(triangles, 1));
  const landUniforms = { uStep: { value: 9 }, uNight: { value: 0 }, uStormL: shared.uStorm };
  const landMaterial = new T.MeshLambertMaterial({ color: 0xffffff });
  landMaterial.onBeforeCompile = (s) => {
    if (finish) {
      Object.assign(s.uniforms, landUniforms);
      finishLand(s, finish, { shore: SHORE, isSmall: small });
      return;
    }
    Object.assign(s.uniforms, landUniforms, {
      cSand: { value: C('#f2cf9b') },
      cLow: { value: C('#4f9a78') },
      cHigh: { value: C('#17655f') },
      cRock: { value: C('#b08a80') },
      cDark: { value: C('#6a5f70') },
      cSnow: { value: C('#fff6ec') },
      cLine: { value: C('#ffe3b8') },
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;varying vec3 vNw;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvW=transformed;vNw=objectNormal;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vW;varying vec3 vNw;uniform float uStep,uNight,uStormL;uniform vec3 cSand,cLow,cHigh,cRock,cDark,cSnow,cLine;
        float gLine;vec3 gN;${GLSL_NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `
        vec3 wn=normalize(vNw);
        float n1=vn(vec2(vW.x+vW.z*.6,vW.y*1.1+vW.z*.8)*.34),n2=vn(vec2(vW.x-vW.z*.5,vW.y*1.2+vW.z*.9)*1.15),n3=vn(vec2(vW.x*.09+vW.z*.07,vW.y*.55+n1*.8));
        float steep=1.-wn.y;
        float rock=smoothstep(.31,.47,steep+(n1-.5)*.16+smoothstep(16.,34.,vW.y)*.12);
        vec3 col=mix(cLow,cHigh,smoothstep(3.,22.,vW.y+(n1-.5)*9.));
        col*=.9+.2*n2;
        vec3 stone=mix(cDark,cRock,smoothstep(.2,.8,n3*.85+n2*.15));
        col=mix(col,stone,rock);
        col=mix(cSand*(.92+.14*n2),col,smoothstep(1.3,3.,vW.y+(n1-.5)*1.6));
        float snow=smoothstep(25.,33.,vW.y+(n1-.5)*8.)*smoothstep(.62,.36,steep+(n2-.5)*.2);
        col=mix(col,cSnow,snow);
        col*=mix(.62,1.,smoothstep(-.4,.9,vW.y));
        float lv=(vW.y-${SHORE.toFixed(2)})/uStep;
        gLine=(1.-smoothstep(.5,1.5,abs(fract(lv+.5)-.5)/max(fwidth(lv),1e-4)))*step(.5,lv)*smoothstep(.5,.12,fwidth(lv));
        col=mix(col,cLine,gLine*.5);
        vec3 face=normalize(cross(dFdx(vW),dFdy(vW)));if(face.y<0.)face=-face;
        gN=normalize(mix(wn,face,.35+.5*max(rock,snow)));
        diffuseColor.rgb=col;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal=normalize((viewMatrix*vec4(gN,0.)).xyz);',
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=cLine*gLine*uNight*.75;',
      );
  };
  const land = new T.Mesh(ground, landMaterial);
  land.castShadow = land.receiveShadow = true;
  land.frustumCulled = false;
  isle.add(land);

  const depthData = new Uint8Array(count);
  const depthMap = new T.DataTexture(depthData, GX + 1, GZ + 1, T.RedFormat);
  depthMap.minFilter = depthMap.magFilter = T.LinearFilter;
  depthMap.unpackAlignment = 1;

  let houseX = 30;
  const curve = new Float32Array(CURVE + 1).fill(-4),
    curveFrom = new Float32Array(CURVE + 1),
    curveTo = new Float32Array(CURVE + 1);

  function shapeLand() {
    for (let i = 0; i < count; i++) {
      const c = curveAt[i],
        a = c | 0;
      const h = mix(curve[a], curve[a + 1], c - a) * slopeOf[i] + baseOf[i];
      heights[i] = h;
    }
    // Level spots for the house and for the hiker to set out from.
    const startY = heightAt(X0, centerZ(X0));
    const hx = houseX,
      hz = centerZ(hx) + 17,
      pad = Math.max(2.6, heightAt(hx, hz));
    for (let i = 0; i < count; i++) {
      const r = Math.hypot(pos[i * 3] - hx, pos[i * 3 + 2] - hz);
      if (r < 13) heights[i] = mix(pad, heights[i], smooth(6.5, 13, r));
      const near = Math.hypot(pos[i * 3] - X0, pos[i * 3 + 2] - centerZ(X0));
      if (near < 9) heights[i] = mix(startY, heights[i], smooth(3.6, 9, near));
      pos[i * 3 + 1] = heights[i];
      depthData[i] = clamp((heights[i] + 6) * 21.25, 0, 255);
    }
    const row = GX + 1;
    for (let j = 0, i = 0; j <= GZ; j++)
      for (let k = 0; k <= GX; k++, i++) {
        const nx = (heights[k ? i - 1 : i] - heights[k < GX ? i + 1 : i]) / (2 * DX);
        const nz = (heights[j ? i - row : i] - heights[j < GZ ? i + row : i]) / (2 * DZ);
        const l = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
        nor[i * 3] = nx * l;
        nor[i * 3 + 1] = l;
        nor[i * 3 + 2] = nz * l;
      }
    ground.attributes.position.needsUpdate =
      ground.attributes.normal.needsUpdate =
      depthMap.needsUpdate =
        true;
  }
  /** Darkens the ground around a point, for the soft shade under things. */
  function shadeAround(x, z, radius, amount) {
    const reach = radius * 1.6;
    const [k0, k1] = [x - reach, x + reach].map((v) => clamp(Math.round((v - MINX) / DX), 0, GX));
    const [j0, j1] = [z - reach, z + reach].map((v) => clamp(Math.round((v - MINZ) / DZ), 0, GZ));
    for (let j = j0; j <= j1; j++)
      for (let k = k0; k <= k1; k++) {
        const far = Math.hypot(MINX + k * DX - x, MINZ + j * DZ - z);
        shade[j * (GX + 1) + k] *= 1 - amount * smooth(reach, radius * 0.4, far);
      }
  }
  function heightAt(x, z) {
    const u = clamp((x - MINX) / DX, 0, GX - 0.001),
      v = clamp((z - MINZ) / DZ, 0, GZ - 0.001);
    const k = u | 0,
      j = v | 0,
      fx = u - k,
      fz = v - j,
      i = j * (GX + 1) + k;
    return mix(
      mix(heights[i], heights[i + 1], fx),
      mix(heights[i + GX + 1], heights[i + GX + 2], fx),
      fz,
    );
  }

  // ---------- far ranges, so the world doesn't end at the water ----------
  const ranges = [
    [430, 46, 3, 0.55],
    [540, 78, 9, 0.72],
    [680, 118, 21, 0.86],
  ].map(([far, tall, seed, haze]) => {
    const steps = 260,
      v = [],
      ix = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * TAU,
        cx = Math.cos(a),
        cz = Math.sin(a);
      const h =
        ridged(cx * 3.4 + seed, cz * 3.4 + seed) ** 2 *
        tall *
        smooth(0.28, 0.7, noise(cx * 1.7 + seed * 2, cz * 1.7 + 5));
      v.push(cx * far, -2, cz * far, cx * far, h - 1, cz * far);
      if (i < steps) {
        const k = i * 2;
        ix.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    g.setIndex(ix);
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ fog: false, side: T.DoubleSide }));
    m.userData.haze = haze;
    m.frustumCulled = false;
    scene.add(m);
    return m;
  });

  // ---------- the sea ----------
  const mirror = new T.WebGLRenderTarget(small ? 420 : 720, small ? 420 : 720, { samples: 0 });
  const mirrorCamera = new T.PerspectiveCamera();
  const mirrorMatrix = new T.Matrix4();
  /** Things a phone leaves out of the reflection. */
  const tiny = [];
  const cut = new T.Plane(new T.Vector3(0, 1, 0), 0.05);
  const seaUniforms = {
    ...shared,
    ...(finish && noiseUniform()),
    tMirror: { value: mirror.texture },
    uMirror: { value: mirrorMatrix },
    uUseMirror: { value: 1 },
    tDepth: { value: depthMap },
    uBox: { value: new T.Vector4(MINX, MINZ, MAXX - MINX, MAXZ - MINZ) },
    uCam: { value: camera.position },
    uFog: { value: new T.Vector2(170, 760) },
  };
  const sea = new T.Mesh(
    new T.PlaneGeometry(5200, 5200).rotateX(-Math.PI / 2),
    new T.ShaderMaterial({
      uniforms: seaUniforms,
      vertexShader:
        'uniform mat4 uMirror;varying vec4 vM;varying vec3 vP;void main(){vP=position;vM=uMirror*vec4(position,1.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: finish
        ? SEA_FRAGMENT
        : `precision highp float;varying vec4 vM;varying vec3 vP;
        uniform sampler2D tMirror,tDepth;uniform vec4 uBox;uniform vec3 uCam,uTop,uLow,uSunColor,uSunDir,uSea;uniform vec2 uFog;uniform float uTime,uUseMirror,uLift,uStorm,uStars,uFlash;${GLSL_NOISE}
        void main(){
          vec3 view=uCam-vP;float dist=length(view);view/=dist;
          float t=uTime*(1.+uStorm*1.4);vec2 p=vP.xz;float far=exp(-dist*.9/uFog.x);
          vec2 g=(vec2(vn(p*.22+vec2(t*.35,t*.1)),vn(p*.22+vec2(40.-t*.2,t*.3)))-.5)
                +(vec2(vn(p*.7+vec2(-t*.5,t*.4)),vn(p*.7+vec2(t*.45,20.-t*.3)))-.5)*.7;
          g*=mix(.1,.26,uStorm)*(.35+.65*far);
          vec3 n=normalize(vec3(g.x,1.,g.y));
          float fres=.06+.94*pow(1.-max(dot(n,view),0.),4.);
          vec3 r=reflect(-view,n);
          vec3 refl=mix(uLow,uTop,pow(smoothstep(0.,.62,abs(r.y)),.72));
          if(uUseMirror>.5){vec2 uv=vM.xy/vM.w+g*vec2(.16,.3);refl=mix(refl,texture2D(tMirror,clamp(uv,.002,.998)).rgb,.92);}
          vec2 duv=(p-uBox.xy)/uBox.zw;
          float inside=step(0.,duv.x)*step(duv.x,1.)*step(0.,duv.y)*step(duv.y,1.);
          float h=max(-6.,mix(-6.,texture2D(tDepth,duv).r*12.-6.,inside)+uLift);
          float shallow=smoothstep(-5.5,-.2,h);
          vec3 water=mix(uSea,mix(uSea,vec3(.32,.82,.74),.62)*(1.-.62*uStars),shallow*shallow);
          vec3 c=mix(water,refl,clamp(fres*.8,0.,.8));
          float foam=smoothstep(-1.5,-.15,h+(vn(p*.8+t*.2)-.5)*.9);
          foam*=smoothstep(.35,.8,.5+.5*sin(h*5.5+t*1.3+vn(p*.5)*5.))*.75+smoothstep(-.55,-.1,h)*.7;
          foam+=uStorm*smoothstep(.74,.86,vn(p*.35+t*.4)*.6+vn(p*1.3-t*.3)*.4)*.5*far;
          c=mix(c,mix(uLow,vec3(1.),.7)*(1.-.55*uStars),clamp(foam,0.,.85));
          float spec=pow(max(dot(r,uSunDir),0.),260.)*1.1+pow(max(dot(r,uSunDir),0.),24.)*.09;
          c+=uSunColor*spec*(1.-uStorm);
          c=mix(c,uLow,smoothstep(uFog.x*1.2,uFog.y*1.1,dist));
          c+=vec3(.5,.6,.7)*uFlash*.3;
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sea.frustumCulled = false;
  scene.add(sea);

  // ---------- small builders ----------
  const paint = (hex, extra) =>
    new T.MeshLambertMaterial({ color: hex, flatShading: true, ...extra });
  const mesh = (g, m, x = 0, y = 0, z = 0) => {
    const o = new T.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    return o;
  };
  const box = (w, h, d, m, x, y, z) => mesh(new T.BoxGeometry(w, h, d), m, x, y, z);
  const tube = (a, b, h, m, x, y, z, n = 12) =>
    mesh(new T.CylinderGeometry(a, b, h, n), m, x, y, z);
  function gable(w, h, d, m, x, y, z) {
    const s = new T.Shape([new T.Vector2(-w / 2, 0), new T.Vector2(w / 2, 0), new T.Vector2(0, h)]);
    return mesh(new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }), m, x, y, z - d / 2);
  }
  const M = {
    wall: paint('#fff3e4'),
    shade: paint('#ecd3bb'),
    roof: paint('#d0431f'),
    wood: paint('#8a5a3c'),
    stone: paint('#c9b3a2'),
    dark: paint('#17434a'),
    coral: paint('#e2502b'),
    cream: paint('#fff6e8'),
    skin: paint('#d99a72'),
    brick: paint('#c9745a'),
    rail: paint('#23484f'),
    window: new T.MeshLambertMaterial({
      color: '#8fc4cf',
      emissive: '#ffc766',
      emissiveIntensity: 0.25,
    }),
  };
  if (finish) {
    // Lit by a real sky and drawn as film, these need deeper paint.
    for (const [name, color] of Object.entries({
      wall: '#e9d9c0',
      shade: '#d9bd98',
      roof: '#a4472c',
      wood: '#7a4a2c',
      stone: '#a8927f',
      coral: '#d23f1e',
      cream: '#efe2cc',
    }))
      M[name].color.set(color);
    for (const m of [M.wall, M.shade, M.wood]) finishPaint(m, finish, 'wood');
    finishPaint(M.stone, finish, 'rock');
    finishPaint(M.roof, finish, 'roof');
  }
  const glowTexture = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d'),
      r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.25, 'rgba(255,255,255,.55)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return new T.CanvasTexture(c);
  })();
  const glow = (color, size, x, y, z) => {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: glowTexture,
        color,
        blending: T.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    s.scale.setScalar(size);
    s.position.set(x, y, z);
    return s;
  };

  // ---------- trees ----------
  const random = seeded(4242);
  const treeCount = small ? 1500 : 2600;
  const treeShape = (() => {
    const parts = [
        [0, 1.9, 2.5, 1.05],
        [0, 3.4, 2.1, 0.82],
        [0, 4.7, 1.7, 0.56],
      ],
      v = [];
    for (const [, y, h, r] of parts)
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU,
          b = ((i + 1) / 6) * TAU;
        v.push(
          0,
          y + h / 2,
          0,
          Math.sin(a) * r,
          y - h / 2,
          Math.cos(a) * r,
          Math.sin(b) * r,
          y - h / 2,
          Math.cos(b) * r,
        );
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    return g;
  })();
  const trees = new T.InstancedMesh(
    treeShape,
    new T.MeshLambertMaterial({ side: T.DoubleSide }),
    treeCount,
  );
  trees.castShadow = true;
  trees.receiveShadow = true;
  trees.frustumCulled = false;
  const treeAt = [],
    treeColors = ['#1f6b5c', '#2a7d62', '#175a57', '#3b8c66', '#e07b3e', '#f0a04b'].map(C);
  for (let guard = 0; treeAt.length < treeCount && guard < 60000; guard++) {
    const x = -130 + random() * 245,
      z = -60 + random() * 115;
    const d = Math.abs(z - centerZ(x));
    if (
      d < (z > centerZ(x) ? 6 : 3.4) ||
      d > 38 ||
      noise(x * 0.07 + 3, z * 0.07) + random() * 0.35 < 0.52
    )
      continue;
    if (Math.hypot(x - LIGHT_X, z - LIGHT_Z) < 9) continue;
    const warm = noise(x * 0.05 + 50, z * 0.05 + 8) > 0.68;
    trees.setColorAt(
      treeAt.length,
      treeColors[warm ? 4 + ((random() * 2) | 0) : (random() * 4) | 0],
    );
    treeAt.push({
      x,
      z,
      size: 0.55 + random() * 0.6,
      isWarm: warm,
      turn: random() * TAU,
      limit: 21 + random() * 8,
    });
  }
  trees.count = treeAt.length;
  const forest = finish && createTrees(treeAt, finish, small);
  isle.add(forest ? forest.group : trees);
  const grass =
    finish &&
    createGrass({
      time: shared.uTime,
      isSmall: small,
      // More of it on the side that faces the camera.
      spots: (next) => {
        const x = -112 + next() * 222,
          side = next() < 0.75 ? 1 : -1;
        return { x, z: centerZ(x) + side * (1.6 + next() * (side > 0 ? 32 : 22)) };
      },
    });
  if (grass) isle.add(grass.mesh);
  const mat4 = new T.Matrix4();
  function plantTrees() {
    const hx = house.position.x,
      hz = house.position.z;
    treeAt.forEach((t, i) => {
      const y = heightAt(t.x, t.z);
      const lean =
        Math.abs(heightAt(t.x + 1, t.z) - heightAt(t.x - 1, t.z)) +
        Math.abs(heightAt(t.x, t.z + 1) - heightAt(t.x, t.z - 1));
      const clear = smooth(8, 11, Math.hypot(t.x - hx, t.z - hz));
      const s =
        t.size *
        smooth(2.2, 3.6, y) *
        smooth(t.limit, t.limit - 5, y) *
        smooth(4.2, 2.6, lean) *
        clear *
        smooth(7, 10, Math.hypot(t.x - X0 - 1, t.z - centerZ(X0) - 9));
      const c = Math.cos(t.turn) * s,
        n = Math.sin(t.turn) * s;
      mat4.set(c, 0, n, t.x, 0, s, 0, y - 0.6 * s, -n, 0, c, t.z, 0, 0, 0, 1);
      (forest ?? trees).setMatrixAt(i, mat4);
      if (finish && s > 0.1) shadeAround(t.x, t.z, 1.7 * s, 0.42);
    });
    if (!finish) trees.instanceMatrix.needsUpdate = true;
    else {
      forest.update();
      grass.plant(heightAt, (x, z) => smooth(6.2, 7.6, Math.hypot(x - hx, z - hz)));
    }
  }

  // ---------- the house ----------
  const house = new T.Group();
  isle.add(house);
  const homes = {};
  {
    const keep = new T.Group();
    keep.add(
      box(11, 1.4, 9, M.stone, 0, -0.3, 0),
      box(7, 4.6, 5.4, M.wall, -0.8, 2.7, 0),
      box(4, 3.2, 4.4, M.shade, 4, 2, 0.8),
    );
    const roof = gable(6.6, 2.8, 8, M.roof, -0.8, 5, 0);
    roof.rotation.y = Math.PI / 2;
    roof.position.set(-4.8, 5, 0);
    const wing = gable(4.9, 1.9, 5.2, M.roof, 4, 3.6, 0.8);
    keep.add(
      roof,
      wing,
      box(0.9, 2.6, 0.9, M.brick, 1.2, 7, -0.9),
      box(1.2, 2.2, 0.15, M.dark, -0.8, 1.5, 2.74),
    );
    for (const [x, y] of [
      [-3, 1.8],
      [-3, 3.9],
      [-0.8, 3.9],
      [1.4, 3.9],
    ])
      keep.add(box(1.1, 1.1, 0.14, M.window, x, y, 2.75));
    keep.add(
      box(1.3, 1.2, 0.14, M.window, 4, 2, 3.04),
      box(0.14, 1.2, 1.2, M.window, -4.33, 3.7, 0),
    );
    for (let i = -4; i <= 4; i++) keep.add(box(0.16, 0.9, 0.16, M.cream, i * 1.35, 0.8, 4.6));
    keep.add(box(11, 0.14, 0.1, M.cream, 0, 1, 4.6));
    homes.keep = keep;

    const down = new T.Group();
    down.add(
      box(7.4, 1.4, 6.8, M.stone, 0, -0.3, 0),
      box(4.8, 2.8, 4, M.wall, 0, 1.8, 0),
      gable(5.7, 2.2, 5, M.roof, 0, 3.2, 0),
    );
    down.add(
      box(0.7, 1.8, 0.7, M.brick, 1.5, 4.6, -1),
      box(1, 1.8, 0.14, M.dark, 0.9, 1.3, 2.04),
      box(1.1, 1, 0.14, M.window, -1.1, 1.8, 2.04),
    );
    down.add(
      tube(0.45, 0.35, 0.6, M.coral, -2.2, 0.7, 2.6, 8),
      tube(0.45, 0.35, 0.6, M.coral, 2.2, 0.7, 2.6, 8),
    );
    homes.down = down;

    const rent = new T.Group();
    rent.add(
      box(9, 1.4, 8, M.stone, 0, -0.3, 0),
      box(6.4, 11.6, 5.4, M.brick, 0, 6.2, 0),
      box(6.9, 0.5, 5.9, M.cream, 0, 12.2, 0),
      box(1.8, 1.3, 1.8, M.dark, 1.4, 13, -0.6),
    );
    for (let f = 0; f < 5; f++)
      for (let c = -1; c <= 1; c++) {
        if (f === 0 && c === 0) {
          rent.add(box(1.3, 1.7, 0.16, M.dark, 0, 1.3, 2.76));
          continue;
        }
        rent.add(box(1.1, 1.2, 0.14, M.window, c * 2, 1.7 + f * 2.2, 2.75));
        if (f && c) rent.add(box(1.6, 0.5, 0.7, M.cream, c * 2, 0.9 + f * 2.2, 3));
      }
    homes.rent = rent;
    for (const h of Object.values(homes)) {
      h.visible = false;
      house.add(h);
    }
    house.rotation.y = -0.32;
    if (finish) {
      const panes = [];
      house.traverse((o) => o.material === M.window && panes.push(o));
      for (const pane of panes) {
        const { width: w, height: h, depth: d } = pane.geometry.parameters;
        const isSide = w < d,
          across = isSide ? d : w;
        const frame = new T.Group();
        for (const y of [-h / 2, 0, h / 2])
          frame.add(box(across + 0.2, 0.09, 0.2, M.cream, 0, y, 0));
        for (const x of [-across / 2, 0, across / 2])
          frame.add(box(0.09, h, 0.2, M.cream, x, 0, 0));
        if (isSide) frame.rotation.y = Math.PI / 2;
        pane.add(frame);
      }
    }
  }
  const smoke = [0, 1, 2, 3].map(() => {
    const s = glow('#ffffff', 2, 0, 0, 0);
    s.material.blending = T.NormalBlending;
    house.add(s);
    return s;
  });

  // ---------- the lighthouse at the end of the plan ----------
  const lighthouse = new T.Group();
  const beam = new T.Group();
  {
    lighthouse.add(tube(2.6, 3.4, 1.6, M.stone, 0, 0.4, 0));
    for (let i = 0; i < 5; i++)
      lighthouse.add(
        tube(
          2 - (i + 1) * 0.17,
          2 - i * 0.17,
          2.2,
          i % 2 ? M.cream : M.coral,
          0,
          2.2 + i * 2.2,
          0,
          16,
        ),
      );
    lighthouse.add(
      tube(1.75, 1.75, 0.3, M.dark, 0, 12.3, 0, 16),
      tube(0.85, 0.85, 1.6, M.window, 0, 13.2, 0, 10),
      mesh(new T.ConeGeometry(1.35, 1.3, 14), M.coral, 0, 14.6, 0),
    );
    const cone = new T.ConeGeometry(5.5, 60, 20, 1, true).translate(0, -30, 0).rotateZ(Math.PI / 2);
    const ray = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      uniforms: { uOn: { value: 0.4 } },
      vertexShader:
        'varying float vX;void main(){vX=abs(position.x)/60.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying float vX;uniform float uOn;void main(){gl_FragColor=vec4(1.,.86,.58,pow(1.-vX,2.)*.2*uOn);}',
    });
    beam.add(new T.Mesh(cone, ray), new T.Mesh(cone.clone().rotateY(Math.PI), ray));
    beam.position.y = 13.2;
    beam.userData.ray = ray;
    lighthouse.add(beam);
    lighthouse.position.set(LIGHT_X, 0, LIGHT_Z);
    isle.add(lighthouse);
  }
  const lamp = glow('#ffdf9c', 9, 0, 13.2, 0);
  lighthouse.add(lamp);

  // ---------- the path, its lanterns, the flag and the ring ----------
  const PATH = 420;
  const pathGeometry = new T.BufferGeometry();
  const pathPos = new Float32Array((PATH + 1) * 6),
    pathAge = new Float32Array((PATH + 1) * 2),
    pathIndex = [];
  for (let i = 0; i < PATH; i++) {
    const a = i * 2;
    pathIndex.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  for (let i = 0; i <= PATH; i++) pathAge[i * 2] = pathAge[i * 2 + 1] = i / PATH;
  pathGeometry.setAttribute('position', new T.BufferAttribute(pathPos, 3));
  pathGeometry.setAttribute('aT', new T.BufferAttribute(pathAge, 1));
  pathGeometry.setAttribute(
    'aSide',
    new T.BufferAttribute(
      Float32Array.from({ length: (PATH + 1) * 2 }, (_, i) => (i % 2 ? -1 : 1)),
      1,
    ),
  );
  pathGeometry.setIndex(pathIndex);
  const pathUniforms = {
    uAt: { value: 0 },
    uWork: { value: 0.4 },
    uNightP: { value: 0 },
    uLit: { value: 1 },
  };
  const path = new T.Mesh(
    pathGeometry,
    finish
      ? trailMaterial(finish, pathUniforms)
      : new T.ShaderMaterial({
          side: T.DoubleSide,
          uniforms: pathUniforms,
          vertexShader:
            'attribute float aT;attribute float aSide;varying float vT;varying float vY;varying float vS;varying vec2 vP;void main(){vT=aT;vS=aSide;vP=position.xz;vY=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
          fragmentShader: `varying float vT;varying float vY;varying float vS;varying vec2 vP;uniform float uAt,uWork,uNightP,uLit;${GLSL_NOISE}void main(){if(vY<.15)discard;
      float e=abs(vS)+(vn(vP*2.3)-.5)*.5;if(e>.96)discard;
      vec3 a=vec3(1.,.78,.42),b=vec3(1.,.96,.86);vec3 c=mix(a,b,step(uWork,vT));
      float cell=vn(vP*3.4);c*=mix(1.,.8,smoothstep(.55,.95,e))*(.84+.16*smoothstep(.3,.42,cell))*(.93+.14*vn(vP*9.));
      c*=uLit*mix(1.,.8,uNightP*step(uAt,vT));gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
        }),
  );
  path.frustumCulled = false;
  path.receiveShadow = Boolean(finish);
  isle.add(path);

  const MAX_LAMPS = 90;
  const lampGeometry = new T.BufferGeometry();
  const lampPos = new Float32Array(MAX_LAMPS * 3),
    lampSize = new Float32Array(MAX_LAMPS);
  lampGeometry.setAttribute('position', new T.BufferAttribute(lampPos, 3));
  lampGeometry.setAttribute('aSize', new T.BufferAttribute(lampSize, 1));
  const lampUniforms = {
    map: { value: glowTexture },
    uScale: { value: 400 },
    uGlow: { value: 0.5 },
  };
  const lamps = new T.Points(
    lampGeometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: lampUniforms,
      vertexShader:
        'attribute float aSize;uniform float uScale;void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=min(90.,aSize*uScale/-p.z);gl_Position=projectionMatrix*p;}',
      fragmentShader:
        'uniform sampler2D map;uniform float uGlow;void main(){float a=texture2D(map,gl_PointCoord).a;gl_FragColor=vec4(1.,.78,.42,a*uGlow);}',
    }),
  );
  lamps.frustumCulled = false;
  isle.add(lamps);

  const flag = new T.Group();
  const cloth = new T.Mesh(
    new T.PlaneGeometry(4.6, 2.6, 14, 4).translate(2.3, 0, 0),
    new T.MeshLambertMaterial({
      color: '#e2502b',
      side: T.DoubleSide,
      emissive: '#e2502b',
      emissiveIntensity: 0.25,
    }),
  );
  cloth.position.y = 7.2;
  cloth.castShadow = true;
  const clothRest = cloth.geometry.attributes.position.array.slice();
  flag.add(tube(0.13, 0.17, 8.8, M.cream, 0, 4.2, 0, 8), cloth);
  flag.scale.setScalar(0.85);
  isle.add(flag);

  const ring = new T.Group();
  const ringMaterial = new T.MeshBasicMaterial({ color: '#ffb547', fog: false });
  const hoop = new T.Mesh(new T.TorusGeometry(10, 0.24, 10, 96).rotateX(Math.PI / 2), ringMaterial);
  const haloMaterial = new T.MeshBasicMaterial({
    color: '#ffb547',
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  });
  ring.add(
    hoop,
    new T.Mesh(new T.TorusGeometry(10, 0.6, 8, 96).rotateX(Math.PI / 2), haloMaterial),
  );
  for (const turn of [0, TAU / 3, (TAU * 2) / 3]) {
    ring.add(glow('#ffd28a', 2.2, Math.cos(turn) * 10, 0, Math.sin(turn) * 10));
  }
  isle.add(ring);
  const gapLine = tube(
    0.12,
    0.12,
    1,
    new T.MeshBasicMaterial({ color: '#ff6a45', fog: false }),
    0,
    0,
    0,
    6,
  );
  gapLine.castShadow = false;
  isle.add(gapLine);

  // ---------- walkers ----------
  const walkers = new T.Group();
  const people = [null, null];
  let pet = null,
    editing = null,
    spin = 0;
  // It stays in the scene and on, even when dark: adding or removing a light makes the graphics
  // chip rebuild the look of everything it shines on, which freezes a phone.
  const lantern = new T.PointLight('#ffc46b', 0, 26, 1.4);
  const lanternGlow = glow('#ffc46b', 2.4, 0, 1.3, 1.1);
  scene.add(lantern);
  walkers.add(lanternGlow);
  walkers.scale.setScalar(0.95);
  isle.add(walkers);
  /** Dresses the hikers. Whoever changed gives a wave. */
  function setLooks(looks, changed = null) {
    looks.forEach((look, i) => {
      if (people[i]) {
        walkers.remove(people[i].group);
        people[i].dispose();
      }
      people[i] = makeHiker(look);
      if (changed === i && !still) people[i].wave = 1.5;
      walkers.add(people[i].group);
    });
    if (pet) {
      walkers.remove(pet.group);
      pet.dispose();
      pet = null;
    }
    if (looks[0].pet !== 'none') {
      pet = makePet(looks[0].pet, looks[0].petColor);
      walkers.add(pet.group);
    }
    shadowDirty = true;
    wake();
  }

  // ---------- signs at the moments that matter ----------
  const signs = new T.Group();
  isle.add(signs);
  let signList = [];
  function setSigns(list) {
    for (const s of signs.children) {
      s.traverse((o) => o.geometry?.dispose());
      s.userData.face.map.dispose();
      s.userData.face.dispose();
    }
    signs.clear();
    signList = list;
    for (const { title, note } of list) {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 224;
      const x = c.getContext('2d');
      x.fillStyle = '#fff3e4';
      x.fillRect(0, 0, 512, 224);
      x.fillStyle = '#0d383f';
      x.textAlign = 'center';
      x.font = '600 104px Gabarito, Figtree, sans-serif';
      x.fillText(title, 256, 104);
      let size = 52;
      do {
        x.font = `600 ${size}px Figtree, sans-serif`;
        size -= 2;
      } while (x.measureText(note).width > 470 && size > 24);
      x.fillText(note, 256, 178);
      const map = new T.CanvasTexture(c);
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = 4;
      const s = new T.Group(),
        face = new T.MeshLambertMaterial({
          map,
          emissive: '#fff3e4',
          emissiveMap: map,
          emissiveIntensity: 0.15,
        });
      const front = new T.Mesh(new T.PlaneGeometry(4.5, 1.97), face);
      front.position.set(0, 4, 0.18);
      const rear = front.clone();
      rear.position.z = -0.1;
      rear.rotation.y = Math.PI;
      s.add(
        tube(0.14, 0.18, 9, M.wood, 0, -0.1, 0, 8),
        box(4.9, 2.35, 0.22, M.wood, 0, 4, 0.04),
        front,
        rear,
      );
      s.rotation.y = -0.45;
      s.userData.face = face;
      s.scale.setScalar(1.15);
      signs.add(s);
    }
    landDirty = true;
  }

  // ---------- lantern posts, boulders and flowers along the path ----------
  const posts = new T.InstancedMesh(
    new T.CylinderGeometry(0.09, 0.13, 3, 7).translate(0, 1.5, 0),
    M.dark,
    40,
  );
  const heads = new T.InstancedMesh(
    new T.CylinderGeometry(0.3, 0.22, 0.6, 6).translate(0, 3.2, 0),
    new T.MeshLambertMaterial({ color: '#ffd68a', emissive: '#ffb84d', emissiveIntensity: 0.7 }),
    40,
  );
  const roofs = new T.InstancedMesh(
    new T.ConeGeometry(0.46, 0.35, 6).translate(0, 3.65, 0),
    M.coral,
    40,
  );
  const rockMaterial = new T.MeshLambertMaterial({ flatShading: !finish });
  if (finish) finishPaint(rockMaterial, finish, 'rock');
  const rocks = new T.InstancedMesh(
    finish ? boulderShape(small) : new T.IcosahedronGeometry(1, 0),
    rockMaterial,
    small ? 260 : 420,
  );
  const flowers = new T.InstancedMesh(
    new T.IcosahedronGeometry(0.2, 0),
    new T.MeshLambertMaterial(),
    small ? 420 : 760,
  );
  const strew = (m, near, far, colors) => {
    m.userData.spots = Array.from({ length: m.count }, (_, i) => {
      const x = mix(X0 - 6, X1 + 4, random()),
        side = random() < 0.62 ? 1 : -1,
        size = random();
      m.setColorAt(i, C(colors[(random() * colors.length) | 0]));
      return {
        x,
        z: centerZ(x) + side * (near + random() ** 1.8 * far),
        size,
        turn: random() * TAU,
      };
    });
  };
  strew(
    rocks,
    1.9,
    finish ? 30 : 22,
    finish
      ? ['#a88468', '#8d7363', '#c09a78', '#94806f']
      : ['#a58a86', '#8a7681', '#c4a596', '#77697a'],
  );
  strew(flowers, 1.4, 10, ['#ffd25e', '#ff8f6b', '#fff3e4', '#f0a3c0', '#ffd25e']);
  for (const m of [posts, heads, roofs, rocks, flowers]) {
    m.frustumCulled = false;
    m.castShadow = m !== flowers;
    m.receiveShadow = true;
    isle.add(m);
  }
  tiny.push(posts, heads, roofs, rocks, flowers, walkers, signs);
  if (finish) tiny.push(grass.mesh, forest.group);
  const spin4 = new T.Quaternion(),
    skyward = new T.Vector3(0, 1, 0),
    at3 = new T.Vector3(),
    size3 = new T.Vector3();
  const place = (m, i, x, y, z, turn, sx, sy) =>
    m.setMatrixAt(
      i,
      mat4.compose(at3.set(x, y, z), spin4.setFromAxisAngle(skyward, turn), size3.set(sx, sy, sx)),
    );
  function dressPath() {
    const ages = plan.lastAge - plan.firstAge,
      every = ages > 24 ? 5 : 2;
    let n = 0;
    for (let a = every; a <= ages && n < 40; a += every, n++) {
      const x = xOf(plan.firstAge + a),
        z = centerZ(x) - 1.5,
        y = heightAt(x, z),
        s = y < 1 || signList.some((q) => Math.abs(q.age - plan.firstAge - a) < 1) ? 0.001 : 1;
      for (const m of [posts, heads, roofs]) place(m, n, x, y - 0.2, z, 0, s, s);
    }
    for (const m of [posts, heads, roofs]) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }
    for (const m of [rocks, flowers]) {
      m.userData.spots.forEach((p, i) => {
        const y = heightAt(p.x, p.z),
          ok = m === rocks ? smooth(0.6, 1.4, y) : smooth(1.9, 2.6, y) * smooth(27, 22, y);
        const s = ok * (m === rocks ? 0.22 + p.size ** 3 * 0.95 : 0.38 + p.size * 0.4) || 0.0001;
        place(
          m,
          i,
          p.x,
          y + (m === rocks ? 0 : 0.18 * s),
          p.z,
          p.turn,
          s,
          s * (m === rocks ? 0.75 : 0.9),
        );
      });
      m.instanceMatrix.needsUpdate = true;
    }
    signs.children.forEach((s, i) => {
      const x = xOf(signList[i].age),
        z = centerZ(x) - 3.1,
        y = heightAt(x, centerZ(x));
      s.position.set(x, y + 0.5, z);
      s.visible = y > 0.9;
    });
  }

  // ---------- fireworks for a plan that lasts ----------
  const BURSTS = 7,
    SPARKS = small ? 90 : 130;
  const fireGeometry = new T.BufferGeometry();
  {
    const v = [],
      b = [];
    for (let i = 0; i < BURSTS; i++)
      for (let j = 0; j < SPARKS; j++) {
        const y = 1 - (2 * (j + 0.5)) / SPARKS,
          q = Math.sqrt(1 - y * y),
          a = j * 2.39996,
          k = 0.85 + random() * 0.3;
        v.push(Math.cos(a) * q * k, y * k, Math.sin(a) * q * k);
        b.push(i);
      }
    fireGeometry.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    fireGeometry.setAttribute('aBurst', new T.Float32BufferAttribute(b, 1));
  }
  const fireUniforms = {
    uT: { value: 99 },
    uHome: { value: new T.Vector3() },
    uScale: lampUniforms.uScale,
    map: { value: glowTexture },
  };
  const fire = new T.Points(
    fireGeometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: fireUniforms,
      vertexShader: `attribute float aBurst;uniform float uT,uScale;uniform vec3 uHome;varying vec4 vC;
      float r1(float n){return fract(sin(n*91.7+3.1)*437.5);}
      void main(){float round=floor(uT/5.6);float t=uT-round*5.6-aBurst*.72;float s=aBurst+round*7.;
        vec3 o=uHome+vec3(26.+(r1(s)-.5)*52.,9.+r1(s+9.)*13.,-52.-r1(s+4.)*26.);
        float e=1.-exp(-max(t,0.)*2.4);vec3 p=o+position*(8.+5.*r1(s+2.))*e;p.y-=max(t,0.)*max(t,0.)*.9;
        vec3 c=mix(vec3(1.,.72,.3),mix(vec3(1.,.36,.24),vec3(.35,.95,.85),step(.5,r1(s+6.))),step(.34,r1(s+5.)));
        float a=step(0.,t)*smoothstep(2.6,.7,t)*step(uT,17.);
        vC=vec4(mix(c,vec3(1.),exp(-max(t,0.)*7.)*.7),a);vec4 m=modelViewMatrix*vec4(p,1.);
        gl_PointSize=a<=0.?0.:min(40.,1.9*uScale/-m.z);gl_Position=projectionMatrix*m;}`,
      fragmentShader:
        'uniform sampler2D map;varying vec4 vC;void main(){gl_FragColor=vec4(vC.rgb*1.5,texture2D(map,gl_PointCoord).a*vC.a);}',
    }),
  );
  fire.frustumCulled = false;
  fire.visible = false;
  scene.add(fire);

  // ---------- clouds, birds, boat, rain ----------
  const puff = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const g = c.getContext('2d'),
      r = seeded(77);
    for (let i = 0; i < 34; i++) {
      const x = 48 + r() * 160,
        s = 16 + r() * 26 * (1 - Math.abs(x - 128) / 130),
        y = 78 - r() * 32 * (1 - Math.abs(x - 128) / 110);
      const f = g.createRadialGradient(x, y, 0, x, y, s);
      f.addColorStop(0, 'rgba(255,255,255,.34)');
      f.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = f;
      g.fillRect(0, 0, 256, 128);
    }
    return new T.CanvasTexture(c);
  })();
  const clouds = Array.from({ length: small ? 16 : 26 }, (_, i) => {
    const s = new T.Sprite(
      new T.SpriteMaterial({ map: puff, transparent: true, depthWrite: false, opacity: 0.75 }),
    );
    const r = random();
    s.position.set(
      -170 + random() * 340,
      20 + random() * 26,
      i % 5 ? -46 - random() * 80 : 34 + random() * 14,
    );
    s.scale.set(44 + r * 40, 20 + r * 16, 1);
    s.userData.speed = 0.5 + random() * 0.9;
    s.userData.near = i % 5 === 0;
    scene.add(s);
    return s;
  });
  const wing = new T.BufferGeometry();
  wing.setAttribute(
    'position',
    new T.Float32BufferAttribute([0, 0, 0.35, 0, 0, -0.35, 1.7, 0, -0.25], 3),
  );
  wing.computeVertexNormals();
  const birdMaterial = new T.MeshBasicMaterial({ color: '#17434a', side: T.DoubleSide });
  const birds = Array.from({ length: 9 }, (_, i) => {
    const b = new T.Group(),
      l = new T.Mesh(wing, birdMaterial),
      r = new T.Mesh(wing, birdMaterial);
    r.scale.x = -1;
    b.add(l, r);
    b.userData = { l, r, row: Math.ceil(i / 2), side: i % 2 ? 1 : -1, phase: random() * 6 };
    scene.add(b);
    return b;
  });
  const boat = new T.Group();
  {
    const hull = mesh(
      new T.CylinderGeometry(1.1, 0.7, 5, 8, 1, false, 0, Math.PI)
        .rotateZ(Math.PI / 2)
        .rotateX(Math.PI),
      M.coral,
      0,
      1,
      0,
    );
    const sail = new T.Mesh(
      new T.ShapeGeometry(
        new T.Shape([new T.Vector2(0, 0), new T.Vector2(2.6, 0), new T.Vector2(0, 5.4)]),
      ),
      new T.MeshLambertMaterial({
        color: '#fff6e8',
        side: T.DoubleSide,
        emissive: '#fff6e8',
        emissiveIntensity: 0.2,
      }),
    );
    sail.position.set(0.15, 1.7, 0);
    const jib = sail.clone();
    jib.scale.set(-0.62, 0.8, 1);
    jib.position.x = -0.15;
    boat.add(hull, sail, jib, tube(0.07, 0.07, 6.4, M.wood, 0, 4, 0, 6));
    boat.scale.setScalar(1.15);
    scene.add(boat);
  }
  const drops = small ? 700 : 1300;
  const rainGeometry = new T.BufferGeometry();
  {
    const v = [],
      e = [];
    for (let i = 0; i < drops; i++) {
      const x = random(),
        y = random(),
        z = random();
      v.push(x, y, z, x, y, z);
      e.push(0, 1);
    }
    rainGeometry.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    rainGeometry.setAttribute('aEnd', new T.Float32BufferAttribute(e, 1));
  }
  const rain = new T.LineSegments(
    rainGeometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: shared.uTime, uStorm: shared.uStorm, uEye: { value: camera.position } },
      vertexShader: `attribute float aEnd;uniform float uTime;uniform vec3 uEye;void main(){vec3 s=vec3(130.,80.,130.);
      vec3 o=position*s;o.y-=uTime*62.;o.x-=uTime*14.;vec3 p=mod(o-uEye,s)-s*.5+uEye;p+=vec3(.55,2.4,0.)*aEnd;
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader: 'uniform float uStorm;void main(){gl_FragColor=vec4(.82,.9,.93,.34*uStorm);}',
    }),
  );
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);

  // ---------- putting a plan on the island ----------
  let plan = null,
    morph = 1,
    morphFrom = {},
    morphNow = { retireX: 0, haveY: 1, needY: 1 },
    morphTo = {};
  let topMoney = 1,
    homeShown = null,
    homePop = 1,
    landDirty = true,
    shadowDirty = true;
  const xOf = (age) =>
    mix(X0, X1, clamp((age - plan.firstAge) / (plan.lastAge - plan.firstAge), 0, 1));
  const yOf = (money) => (money > 0 ? SHORE + (PEAK * money) / topMoney : -4.5);
  function moneyAt(age) {
    const p = plan.points,
      i = clamp(age - plan.firstAge, 0, p.length - 1),
      a = Math.floor(i),
      b = Math.min(p.length - 1, a + 1);
    return mix(p[a].balance, p[b].balance, i - a);
  }
  function landAt(age) {
    if (plan.shortAge !== null && age > plan.shortAge)
      return mix(
        SHORE,
        -4.5,
        clamp((age - plan.shortAge) / Math.max(1, (plan.lastAge - plan.firstAge) * 0.03), 0, 1),
      );
    return Math.max(SHORE, yOf(Math.max(1, moneyAt(age))));
  }
  const NICE = [1, 2.5, 5, 10];
  function lineStep(top) {
    const raw = Math.max(1, top) / 5,
      unit = 10 ** Math.floor(Math.log10(raw));
    return unit * NICE.find((n) => n * unit >= raw * 0.999);
  }

  /** Reshapes the island. `instant` keeps up with a slider that is moving. */
  function setPlan(next, instant = false) {
    const first = !plan;
    plan = next;
    const most = Math.max(1000, plan.need, ...plan.points.map((p) => p.balance));
    topMoney = most;
    const start = landAt(plan.firstAge),
      end = landAt(plan.lastAge);
    for (let i = 0; i <= CURVE; i++) {
      const x = mix(MINX, MAXX, i / CURVE);
      if (x < X0) {
        const u = clamp((X0 - x) / (26 + start * 0.7), 0, 1);
        curveTo[i] = mix(start, -10, u ** 0.85);
      } else if (x > X1) {
        const u = clamp((x - X1 - 6) / (16 + Math.max(0, end) * 0.8), 0, 1);
        curveTo[i] = mix(end, -10, u);
      } else curveTo[i] = landAt(mix(plan.firstAge, plan.lastAge, (x - X0) / (X1 - X0)));
    }
    curveFrom.set(first ? curveTo.map((v) => v * 0.02 - 3) : curve);
    morphFrom = first
      ? { retireX: xOf(plan.retireAge), haveY: 0, needY: 0, step: 9 }
      : { ...morphNow };
    const lineEvery = lineStep(topMoney);
    morphTo = {
      retireX: xOf(plan.retireAge),
      haveY: plan.have > 0 ? yOf(plan.have) : SHORE,
      needY: SHORE + (PEAK * plan.need) / topMoney,
      step: (PEAK * lineEvery) / topMoney,
    };
    morph = still ? 1 : instant ? 0.55 : 0;
    if (still) finishMorph();
    if (homeShown !== plan.house) {
      homeShown = plan.house;
      homePop = still ? 1 : 0;
      for (const [k, h] of Object.entries(homes)) h.visible = k === homeShown;
    }
    pathUniforms.uWork.value = clamp(
      (plan.retireAge - plan.firstAge) / (plan.lastAge - plan.firstAge),
      0,
      1,
    );
    placeHouse();
    landDirty = true;
    wake();
    fitView();
    return lineEvery;
  }
  function finishMorph() {
    curve.set(curveTo);
    morphNow = { ...morphTo };
    landDirty = true;
  }
  function placeHouse() {
    houseX = clamp(mix(xOf(plan.retireAge), X1, 0.36), X0 + 14, X1 - 26);
  }

  const terrace = new T.Group();
  terrace.add(
    tube(2.9, 3.1, 0.5, M.stone, 0, 0, 0, 28),
    tube(2.45, 2.45, 0.06, M.shade, 0, 0.26, 0, 28),
  );
  isle.add(terrace);
  function layObjects() {
    shapeLand();
    terrace.position.set(X0, heightAt(X0, centerZ(X0)) + 0.12, centerZ(X0));
    const hz = centerZ(houseX) + 17;
    house.position.set(houseX, heightAt(houseX, hz) + 0.05, hz);
    const isMoving = small && morph < 1 && frames % 3 !== 0;
    if (finish && !isMoving) {
      shadeLand(shade, heights, GX, GZ, DX, DZ);
      shadeAround(houseX, hz, 6.6, 0.45);
      shadeAround(LIGHT_X, LIGHT_Z, 3.4, 0.4);
      ground.attributes.aShade.needsUpdate = true;
    }
    if (!isMoving) plantTrees();
    for (let i = 0; i <= PATH; i++) {
      const x = mix(X0, X1 + 5, i / PATH),
        z = centerZ(x),
        dz = centerZ(x + 0.5) - centerZ(x - 0.5);
      const l = Math.hypot(1, dz),
        nx = (-dz / l) * 0.95,
        nz = (1 / l) * 0.95;
      const y = Math.max(heightAt(x, z), heightAt(x + nx, z + nz), heightAt(x - nx, z - nz)) + 0.22;
      pathPos.set([x + nx, y, z + nz, x - nx, y, z - nz], i * 6);
    }
    pathGeometry.attributes.position.needsUpdate = true;
    const ages = plan.lastAge - plan.firstAge;
    lampGeometry.setDrawRange(0, Math.min(MAX_LAMPS, ages + 1));
    for (let i = 0; i <= ages && i < MAX_LAMPS; i++) {
      const x = xOf(plan.firstAge + i),
        z = centerZ(x) - 1.2,
        y = heightAt(x, z) + 0.35;
      lampPos.set([x, y < 1.4 ? -50 : y, z], i * 3);
      lampSize[i] = 0.9;
    }
    lampGeometry.attributes.position.needsUpdate = lampGeometry.attributes.aSize.needsUpdate = true;
    const { retireX, needY } = morphNow,
      rz = centerZ(retireX),
      peak = heightAt(retireX, rz);
    flag.position.set(retireX, peak, rz);
    ring.position.set(retireX, Math.max(0.6, needY), rz);
    const isShort = plan.gap < 0,
      room = needY - peak;
    gapLine.visible = isShort && room > 0.6;
    if (gapLine.visible) {
      gapLine.scale.y = room;
      gapLine.position.set(retireX, peak + room / 2, rz);
    }
    ringMaterial.color.set(isShort ? '#ff6a45' : '#ffb547');
    haloMaterial.color.copy(ringMaterial.color);
    lighthouse.position.y = Math.max(2.5, heightAt(LIGHT_X, LIGHT_Z)) - 0.6;
    landUniforms.uStep.value = morphNow.step;
    if (!isMoving) dressPath();
    shadowDirty = true;
  }

  // ---------- the way in ----------
  const gate = createGate(glow);
  gate.group.visible = false;
  const sheet = createSheet();
  scene.add(gate.group, sheet.mesh);
  /** Seconds since the gate started to open, or 0 while it waits. Null once inside. */
  let arrival = null,
    timing = ARRIVAL,
    arrivalPace = 1 / 60,
    isGateWaiting = false,
    wantsFireworks = false,
    needsShadowsAtHome = false;
  /** How far down the island starts, which is just enough to hide the flag. */
  let sunkenBy = 66;
  const shadowsAtHome = new T.Matrix4();
  const spray = Array.from({ length: 8 }, (_, i) => {
    const mist = new T.Sprite(
      new T.SpriteMaterial({ map: puff, transparent: true, depthWrite: false, opacity: 0 }),
    );
    mist.visible = false;
    mist.userData.x = mix(X0, X1, (i + 0.5) / 8);
    scene.add(mist);
    return mist;
  });

  /**
   * Puts the island under the sea, and the camera in front of the gate or just inside it.
   *
   * @param {{isShort: boolean, page?: HTMLImageElement}} options `page` is pulled into the
   *   scene first.
   */
  function startArrival({ isShort, page }) {
    arrival = 0;
    timing = isShort ? SHORT_ARRIVAL : ARRIVAL;
    isGateWaiting = !isShort;
    wantsFireworks = !isShort && plan.shortAge === null;
    if (page) sheet.show(page);
    morph = homePop = 1;
    finishMorph();
    sunkenBy = Math.max(40, morphTo.haveY + 14, morphTo.needY + 14);
    glide = userAngle = userTilt = 0;
    userZoom = 1;
    fire.visible = false;
    snapNext = needsShadowsAtHome = true;
    // Nobody misses a little sharpness while everything is moving.
    if (small) resizeBuffer();
    fitView();
  }

  function moveArrival(dt) {
    if (!isGateWaiting && !sheet.isShowing) {
      // Frames come at uneven times, and following each one exactly would make the camera shiver.
      arrivalPace = mix(arrivalPace, dt, 0.12);
      arrival += arrivalPace;
    }
    if (wantsFireworks && arrival > timing.fireworks) {
      wantsFireworks = false;
      api.celebrate();
    }
    if (arrival >= timing.end) {
      arrival = null;
      intro = 1;
      shadowDirty = true;
      if (small) resizeBuffer();
    }
    const risen = arrival === null ? 1 : risenBy(arrival, timing);
    isle.position.y = shared.uLift.value = -sunkenBy * (1 - risen);
    isle.visible = risen > 0;
    for (const mist of spray) {
      const { x } = mist.userData,
        burst = Math.sin(risen * Math.PI);
      mist.visible = burst > 0.01;
      mist.position.set(x, 3 + risen * 5, centerZ(x) + 24);
      mist.scale.set(34 + risen * 26, 14 + burst * 12, 1);
      mist.material.opacity = burst * 0.5;
      mist.material.color.copy(skyNow.low);
    }
    gate.group.visible = timing === ARRIVAL && arrival !== null && arrival < 4.4;
    if (!gate.group.visible) return;
    const a = baseAngle,
      d = gateDistance(fitDistance);
    gate.group.position.set(HOME.x - Math.sin(a) * d, 0, HOME.z + Math.cos(a) * d);
    gate.group.rotation.y = -a;
  }

  /** The hiker's lantern lights the gate until the camera is through, then goes back. */
  function lightArrival() {
    const atGate = gate.group.visible;
    if (atGate) {
      lantern.intensity = gate.update(
        smooth(...ARRIVAL.doorsOpen, arrival),
        time,
        eye.distanceTo(gate.group.position),
      );
      lantern.position.set(0, 12, 16).applyMatrix4(gate.group.matrixWorld);
    }
    lantern.distance = atGate ? 90 : 26;
    lantern.decay = atGate ? 1.1 : 1.4;
  }

  function moveSheet(dt) {
    if (!sheet.isShowing) return;
    // Into the doors if they're there, or else out to the horizon.
    if (gate.group.visible && isGateWaiting) {
      tmp.set(0, 9, 0).applyMatrix4(gate.group.matrixWorld).project(camera);
    } else tmp.set(0, -0.12, 0);
    sheet.move(dt, tmp, width / height);
  }

  /** Shadows are drawn once, with the island in place, and then rise along with it. */
  function drawShadowsAtHome() {
    const { y } = isle.position,
      { visible } = isle;
    isle.position.y = 0;
    isle.visible = true;
    renderer.shadowMap.needsUpdate = true;
    drawMirror();
    shadowsAtHome.copy(sun.shadow.matrix);
    isle.position.y = y;
    isle.visible = visible;
    needsShadowsAtHome = false;
  }

  /**
   * Draws everything there is once, out of sight. The first time a graphics chip draws something
   * it stops to prepare, and it's better to wait for that before the way in than during it.
   */
  function warmUp() {
    const changed = [];
    scene.traverse((thing) => {
      changed.push([thing, thing.visible, thing.frustumCulled]);
      thing.visible = true;
      thing.frustumCulled = false;
    });
    renderer.shadowMap.needsUpdate = true;
    drawMirror();
    renderer.render(scene, camera);
    for (const [thing, visible, frustumCulled] of changed)
      Object.assign(thing, { visible, frustumCulled });
    shadowDirty = true;
  }

  /** The full flight, planned again whenever the screen or what's on the island changes. */
  let flight = null;
  function getFlight() {
    const { retireX, haveY } = morphTo;
    const key = [width, height, fitDistance, baseAngle, retireX, haveY, walkerAt.x].join();
    if (flight?.key !== key) {
      const point = ({ x, y, z }, up) => [x, y + up, z];
      const view = {
        home: fitDistance,
        angle: baseAngle,
        // Far enough back to fit the gate on a narrow screen, with sky above it for the title.
        approach: Math.max(
          155,
          52 / (2 * Math.tan((camera.fov * Math.PI) / 360) * (width / height)),
        ),
        sunkenBy,
      };
      const at = planFlight(view, {
        middle: point(HOME, 0),
        flag: [retireX, haveY + 4, centerZ(retireX)],
        hiker: point(walkerAt, 2.5),
        lighthouse: point(lighthouse.position, 11),
        house: point(house.position, 4),
      });
      flight = { key, at };
    }
    return flight.at;
  }

  /** Takes over from the usual camera, and hands back to it at the end. */
  function placeArrivalCamera(offX, offY) {
    if (timing === ARRIVAL) {
      const spot = getFlight()(arrival);
      eye.set(...spot.eye);
      look.set(...spot.look);
    } else {
      const { distance, height: up, turn, aim } = cameraOnShortArrival(arrival, fitDistance);
      const a = baseAngle + turn;
      eye.set(HOME.x - Math.sin(a) * distance, up, HOME.z + Math.cos(a) * distance);
      look.copy(HOME).setY(aim);
    }
    const settled = smooth(...timing.settles, arrival);
    eye.y += Math.sin(time * 0.9) * 0.35 * (1 - settled);
    eye.lerp(eyeGoal, settled);
    look.lerp(lookGoal, settled);
    offset[0] = offX * settled;
    offset[1] = offY * settled;
  }

  // ---------- camera ----------
  let width = 1,
    height = 1,
    free = { x: 0, y: 0, w: 1, h: 1 };
  let baseAngle = 0.5,
    fitDistance = 220,
    fitOffset = [0, 0],
    userAngle = 0,
    userTilt = 0,
    userZoom = 1;
  let walkAge = null,
    intro = still ? 1 : 0;
  const eye = new T.Vector3(),
    look = new T.Vector3(),
    eyeGoal = new T.Vector3(),
    lookGoal = new T.Vector3(),
    offset = [0, 0],
    tmp = new T.Vector3(),
    tmpColor = new T.Color();
  const HOME = new T.Vector3(4, 13, 0);
  let focus = null; // what a card is about: { kind, index }
  let snapNext = true,
    jumpNext = false; // to go straight there, not fly in

  function overview(out, angle, tilt, distance) {
    return out.set(
      HOME.x - Math.sin(angle) * Math.cos(tilt) * distance,
      HOME.y + Math.sin(tilt) * distance,
      HOME.z + Math.cos(angle) * Math.cos(tilt) * distance,
    );
  }
  const probe = new T.PerspectiveCamera(38, 1, 0.8, 3200);
  let fitAngle = 0;
  function fitView() {
    if (!plan) return;
    fitAngle = userAngle;
    const wide = free.w / Math.max(1, free.h);
    baseAngle = clamp(1.12 - wide * 0.5, 0.3, 0.98);
    probe.aspect = width / height;
    probe.fov = camera.fov;
    probe.updateProjectionMatrix();
    const peakY = Math.max(morphTo.haveY + 9, morphTo.needY + 3),
      hz = centerZ(houseX) + 17;
    const pts = [
      [X0, landAt(plan.firstAge) + 6, centerZ(X0)],
      [X0 - 8, 0, 6],
      [morphTo.retireX, peakY, centerZ(morphTo.retireX)],
      [morphTo.retireX - 11, morphTo.needY, 0],
      [morphTo.retireX + 11, morphTo.needY, 0],
      [LIGHT_X + 3, 17, LIGHT_Z],
      [houseX, 8, hz + 12],
      [20, 0, 44],
      [-20, 0, 40],
    ];
    const boundsFrom = (d) => {
      overview(probe.position, baseAngle - userAngle, 0.27, d);
      probe.lookAt(HOME);
      probe.updateMatrixWorld();
      let bounds = [1e9, 1e9, -1e9, -1e9];
      for (const p of pts) {
        tmp.set(...p).project(probe);
        const x = (tmp.x * 0.5 + 0.5) * width,
          y = (0.5 - tmp.y * 0.5) * height;
        bounds = [
          Math.min(bounds[0], x),
          Math.min(bounds[1], y),
          Math.max(bounds[2], x),
          Math.max(bounds[3], y),
        ];
      }
      return bounds;
    };
    let low = 60,
      high = 900,
      bounds;
    for (let i = 0; i < 18; i++) {
      const d = (low + high) / 2;
      bounds = boundsFrom(d);
      if (
        tmp.z < 1 &&
        bounds[2] - bounds[0] < free.w * 0.93 &&
        bounds[3] - bounds[1] < free.h * 0.9
      )
        high = d;
      else low = d;
    }
    // End on, the island is narrow. Stay back far enough to see the shape of it.
    fitDistance = Math.max(high, 215);
    bounds = boundsFrom(fitDistance);
    fitOffset = [
      (bounds[0] + bounds[2]) / 2 - (free.x + free.w / 2),
      (bounds[1] + bounds[3]) / 2 - (free.y + free.h / 2),
    ];
  }
  const spot = new T.Vector3();
  function focusSpot() {
    const { kind, index } = focus;
    if (kind === 'house') return [spot.copy(house.position).setY(house.position.y + 5), 44];
    if (kind === 'sign' && signs.children[index])
      return [
        spot.copy(signs.children[index].position).setY(signs.children[index].position.y + 2.4),
        30,
      ];
    if (kind === 'out') {
      const x = xOf(plan.shortAge ?? plan.lastAge);
      return [spot.set(x, 3, centerZ(x)), 58];
    }
    if (kind === 'end') return [spot.copy(lighthouse.position).setY(lighthouse.position.y + 7), 56];
    if (kind === 'ring')
      return [
        spot.set(flag.position.x, (ring.position.y + flag.position.y) / 2, flag.position.z),
        74 + Math.abs(ring.position.y - flag.position.y) * 1.6,
      ];
    return [spot.copy(flag.position).setY(flag.position.y + 2), 52];
  }
  const walkerAt = new T.Vector3();
  const looksLikeDog = () => pet.group.scale.x === 1;
  function placeWalkers(time, dt) {
    const age = walkAge ?? plan.firstAge,
      x = xOf(age),
      z = centerZ(x);
    const y = Math.max(-0.4, heightAt(x, z)) + mix(0.41, 0.2, smooth(2.4, 3.4, x - X0));
    walkerAt.set(x, y, z);
    walkers.position.copy(walkerAt);
    lantern.position.set(x + 1.1, y + 3, z);
    const isEditing = editing !== null,
      isMoving = walkAge !== null && api.isPlaying && !still;
    walkers.rotation.y = isEditing
      ? 0.25 + spin
      : Math.PI / 2 - Math.atan(centerZ(x + 1) - centerZ(x));
    people.forEach((p, i) => {
      if (!p) return;
      p.group.visible = i === 0 || plan.couple;
      p.group.position.set(plan.couple ? (i ? 0.85 : -0.85) : 0, 0, i ? -0.25 : 0);
      p.setAge(age);
      const s = isMoving ? Math.sin(time * 9 + i * 1.7) : 0,
        breath = still ? 0 : Math.sin(time * 1.9 + i) * 0.5 + 0.5;
      p.wave = Math.max(0, p.wave - dt);
      const up = smooth(0, 0.3, p.wave) * smooth(1.5, 1.25, p.wave);
      p.legs[0].rotation.x = s * 0.65;
      p.legs[1].rotation.x = -s * 0.65;
      p.arms[0].rotation.set(-s * 0.55, 0, -0.16 - breath * 0.03);
      p.arms[1].rotation.set(
        s * 0.55,
        0,
        0.16 + breath * 0.03 + up * (1.95 + Math.sin(time * 13) * 0.28),
      );
      p.head.rotation.set(
        0,
        isEditing || isMoving ? 0 : Math.sin(time * 0.5 + i * 2) * 0.35,
        up * -0.12,
      );
      p.body.position.y = breath * 0.012;
      p.group.position.y =
        Math.abs(s) * 0.1 +
        Math.sin(clamp((1.5 - p.wave) / 0.42, 0, 1) * Math.PI) * 0.4 * (p.wave > 0 ? 1 : 0);
    });
    if (pet) {
      const s = isMoving ? Math.sin(time * 13) : 0;
      pet.group.position.set(plan.couple ? 2 : 1.25, Math.abs(s) * 0.07, isEditing ? 0.3 : -0.4);
      pet.legs.forEach((l, i) => {
        l.rotation.x = (i === 0 || i === 3 ? s : -s) * 0.6;
      });
      pet.tail.rotation.z = still ? 0 : Math.sin(time * (looksLikeDog() ? 11 : 2.4)) * 0.45;
      pet.head.rotation.y = isMoving ? 0 : Math.sin(time * 0.7) * 0.3;
    }
    pathUniforms.uAt.value = (age - plan.firstAge) / Math.max(1, plan.lastAge - plan.firstAge);
  }

  // ---------- drag, pinch and wheel ----------
  const fingers = new Map();
  let pinch = 0,
    pressed = null,
    glide = 0,
    movedAt = 0;
  let isTurning = false;
  canvas.addEventListener('pointerdown', (e) => {
    isTurning = false;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    pinch = 0;
    glide = 0;
    movedAt = e.timeStamp;
    pressed = [e.clientX, e.clientY];
  });
  canvas.addEventListener('pointermove', (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    // A tap that wobbles isn't a turn.
    if (!isTurning && fingers.size === 1) {
      if (Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) < 7) return;
      isTurning =
        Math.abs(e.clientX - pressed[0]) > Math.abs(e.clientY - pressed[1]) * 0.8
          ? 'round'
          : 'over';
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      return;
    }
    if (fingers.size === 1 && isTurning === 'round') {
      if (editing !== null) spin += ((e.clientX - was[0]) / Math.min(width, 700)) * 3.2;
      else {
        const turn = ((e.clientX - was[0]) / Math.min(width, 700)) * 1.7,
          gap = Math.max(8, e.timeStamp - movedAt);
        userAngle += turn;
        glide = still ? 0 : clamp(mix(glide, (turn / gap) * 1000, 0.4), -1.6, 1.6);
      }
      movedAt = e.timeStamp;
    } else if (fingers.size === 1)
      userTilt = clamp(userTilt + ((e.clientY - was[1]) / height) * 0.9, -0.2, 0.85);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()],
        d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) userZoom = clamp((userZoom * pinch) / d, 0.4, 1.5);
      pinch = d;
    }
    wake();
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!pressed || isTurning || fingers.size !== 1 || editing !== null) return;
    const h = api.hit(e.clientX, e.clientY);
    if (h) api.onTap?.(h);
  });
  for (const type of ['pointerup', 'pointercancel'])
    canvas.addEventListener(type, (e) => {
      fingers.delete(e.pointerId);
      pinch = 0;
      if (e.timeStamp - movedAt > 90) glide = 0;
    });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      userZoom = clamp(userZoom * Math.exp(e.deltaY * 0.0012), 0.4, 1.5);
      wake();
    },
    { passive: false },
  );
  canvas.addEventListener('keydown', (e) => {
    const moves = {
      ArrowLeft: [-0.12, 0],
      ArrowRight: [0.12, 0],
      ArrowUp: [0, 0.07],
      ArrowDown: [0, -0.07],
    };
    if (e.key === '+' || e.key === '=') userZoom = clamp(userZoom * 0.9, 0.4, 1.5);
    else if (e.key === '-') userZoom = clamp(userZoom * 1.1, 0.4, 1.5);
    else if (moves[e.key] && editing !== null) spin += moves[e.key][0] * 3;
    else if (moves[e.key]) {
      userAngle += moves[e.key][0];
      userTilt = clamp(userTilt + moves[e.key][1], -0.2, 0.85);
    } else return;
    e.preventDefault();
    wake();
  });

  // ---------- each frame ----------
  let time = 0,
    storm = 0,
    stormGoal = 0,
    nextFlash = 3,
    level = 0,
    slow = 0,
    frames = 0,
    dprCap = small ? 1.5 : 2;
  const sunGoal = new T.Vector3(),
    sunFrom = new T.Vector3(),
    lightFrom = new T.Vector3(0.62, 0.62, 0.48);
  let wakeUntil = 0;
  function wake() {
    wakeUntil = performance.now() + 400;
  }

  function chooseSky() {
    if (arrival !== null) {
      const dawn = smooth(...timing.sunrise, arrival);
      blendSky(skyGoal, SKIES.night, SKIES.hero, dawn);
      sunGoal.set(0.72, mix(-0.06, 0.17, dawn), -0.66);
      lightFrom.set(0.66, 0.55, 0.42);
    } else if (walkAge === null) {
      blendSky(skyGoal, heroSky, heroSky, 0);
      sunGoal.set(0.72, 0.17, -0.66);
      lightFrom.set(...(finish ? [0.72, 0.52, 0.5] : [0.66, 0.55, 0.42]));
    } else {
      const span = Math.max(1, plan.retireAge - plan.firstAge),
        rest = Math.max(1, plan.lastAge - plan.retireAge);
      const isWorking = walkAge < plan.retireAge;
      const t = isWorking ? (walkAge - plan.firstAge) / span : (walkAge - plan.retireAge) / rest;
      if (isWorking) blendSky(skyGoal, SKIES.dawn, SKIES.day, smooth(0, 0.8, t));
      else if (t < 0.6) blendSky(skyGoal, SKIES.day, SKIES.sunset, smooth(0.1, 0.6, t));
      else blendSky(skyGoal, SKIES.sunset, SKIES.night, smooth(0.62, 0.92, t));
      const arc = isWorking ? t * 0.45 : 0.45 + t * 0.55;
      const high = Math.sin(clamp(arc * 1.25 + 0.08, 0, 1) * Math.PI);
      sunGoal.set(mix(0.5, 1, arc), Math.max(high * 0.42 + 0.02, -0.1), -0.55);
      if (arc > 0.86) sunGoal.set(0.8, 0.34, -0.5);
      lightFrom.set(mix(-0.5, 0.75, arc), 0.35 + high * 0.6, 0.5);
    }
    sunGoal.normalize();
    if (storm > 0.001 || stormGoal)
      blendSky(skyGoal, blendSky(skyTemp, skyGoal, skyGoal, 0), SKIES.storm, storm);
  }

  function drawMirror() {
    const e = camera.matrixWorld.elements;
    mirrorCamera.position.set(camera.position.x, -camera.position.y, camera.position.z);
    mirrorCamera.up.set(e[4], -e[5], e[6]);
    mirrorCamera.lookAt(
      camera.position.x - e[8],
      -(camera.position.y - e[9]),
      camera.position.z - e[10],
    );
    mirrorCamera.near = camera.near;
    mirrorCamera.far = camera.far;
    mirrorCamera.updateMatrixWorld();
    mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirrorMatrix
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(mirrorCamera.projectionMatrix)
      .multiply(mirrorCamera.matrixWorldInverse);
    const isRaining = rain.visible,
      hasSheet = sheet.mesh.visible;
    // Too small to miss in a phone's reflection. Shadows are drawn along with it, and need them.
    const left = small && !renderer.shadowMap.needsUpdate ? tiny.filter((m) => m.visible) : [];
    for (const m of left) m.visible = false;
    sea.visible = rain.visible = sheet.mesh.visible = false;
    sky.position.copy(mirrorCamera.position);
    renderer.clippingPlanes = [cut];
    renderer.setRenderTarget(mirror);
    renderer.render(scene, mirrorCamera);
    renderer.setRenderTarget(null);
    renderer.clippingPlanes = [];
    sea.visible = true;
    rain.visible = isRaining;
    sheet.mesh.visible = hasSheet;
    for (const m of left) m.visible = true;
  }

  function step(dt) {
    if (!plan) return;
    if (!still) time += dt;
    shared.uTime.value = time;
    const ease = (rate) => (still ? 1 : 1 - Math.exp(-dt * rate));

    if (arrival !== null) moveArrival(dt);
    if (morph < 1) {
      morph = Math.min(1, morph + dt / 1.3);
      const t = 1 - (1 - morph) ** 3;
      for (let i = 0; i <= CURVE; i++) curve[i] = mix(curveFrom[i], curveTo[i], t);
      for (const k of ['retireX', 'haveY', 'needY', 'step'])
        morphNow[k] = mix(morphFrom[k], morphTo[k], t);
      if (morph === 1) finishMorph();
      landDirty = true;
    }
    if (landDirty) {
      layObjects();
      landDirty = false;
    }
    if (homePop < 1) {
      homePop = Math.min(1, homePop + dt / 0.7);
      shadowDirty = true;
    }
    const pop = homePop - 1;
    house.scale.setScalar(Math.max(0.001, 1 + 2.7 * pop ** 3 + 1.7 * pop ** 2));

    storm = Math.abs(stormGoal - storm) < 0.004 ? stormGoal : mix(storm, stormGoal, ease(1.8));
    chooseSky();
    blendSky(skyNow, blendSky(skyTemp, skyNow, skyNow, 0), skyGoal, ease(2.6));
    sunFrom.copy(shared.uSunDir.value);
    shared.uSunDir.value.lerp(sunGoal, ease(1.6)).normalize();
    shared.uStars.value = skyNow.stars;
    shared.uStorm.value = storm;
    if (storm > 0.7 && !still && time > nextFlash) {
      shared.uFlash.value = 1;
      nextFlash = time + 6 + Math.random() * 7;
    }
    shared.uFlash.value *= Math.exp(-dt * 3.2);
    const night = skyNow.stars;
    sun.color.copy(skyNow.sun);
    sun.intensity = skyNow.power * (1 - storm * 0.3) + shared.uFlash.value * 1.6;
    fill.color.copy(skyNow.fill);
    fill.groundColor.copy(skyNow.ground);
    fill.intensity = skyNow.soft;
    tmp.copy(lightFrom).normalize().multiplyScalar(210);
    if (snapNext) sun.position.copy(tmp);
    else if (sun.position.distanceTo(tmp) > 1.5) {
      sun.position.lerp(tmp, ease(2));
      shadowDirty = true;
    }
    scene.fog.color.copy(skyNow.low);
    const reach = Math.max(1, eye.distanceTo(look) / 190);
    scene.fog.near = mix(200, 130, storm) * reach;
    scene.fog.far = mix(900, 560, storm) * reach;
    seaUniforms.uFog.value.set(scene.fog.near, scene.fog.far);
    for (const m of ranges) {
      m.scale.setScalar(Math.max(1, reach));
      // Low on the horizon, so the sky photo shows.
      if (finish) m.scale.y *= 0.3;
      m.position.set(eye.x, 0, eye.z);
    }
    landUniforms.uNight.value = night;
    pathUniforms.uNightP.value = night;
    lampUniforms.uGlow.value = mix(0.5, 1, night);
    M.window.emissiveIntensity = mix(0.18, 1.5, Math.max(night, storm * 0.6));
    for (const r of ranges) r.material.color.copy(skyNow.ground).lerp(skyNow.low, r.userData.haze);
    if (finish) for (const r of ranges) r.material.color.lerp(tmpColor.set('#8f7394'), 0.55);
    birdMaterial.color.copy(skyNow.ground);
    for (const c of clouds) {
      c.position.x += c.userData.speed * dt * (still ? 0 : 1 + storm * 5);
      if (c.position.x > 190) c.position.x = -190;
      c.material.color
        .copy(skyNow.low)
        .lerp(SKIES.day.sun, 0.5 * (1 - night) * (1 - storm))
        .multiplyScalar(mix(1, 0.62, storm));
      // Clouds between the camera and the island thin out.
      const side =
        (c.position.x * (eye.x - look.x) + c.position.z * (eye.z - look.z)) /
        Math.max(1, Math.hypot(eye.x - look.x, eye.z - look.z));
      c.material.opacity =
        mix(0.6, walkAge === null ? 0.14 : 0.1, smooth(-12, 28, side)) *
        mix(1, 1.35, storm) *
        mix(1, 0.5, night) *
        (finish ? 0.55 * smooth(10, -20, side) : 1);
    }

    const lasts = plan.shortAge === null;
    beam.rotation.y = time * 0.7;
    beam.visible = lasts;
    beam.userData.ray.uniforms.uOn.value = mix(0.7, 2.2, Math.max(night, storm));
    lamp.material.color.set(lasts ? '#ffdf9c' : '#ff4a2a');
    lamp.scale.setScalar((lasts ? 9 : 5) * (1 + 0.15 * Math.sin(time * 2)));
    const c = cloth.geometry.attributes.position;
    for (let i = 0; i < c.count; i++) {
      const x = clothRest[i * 3];
      c.array[i * 3 + 2] = Math.sin(x * 1.5 - time * (4 + storm * 6)) * 0.11 * x;
    }
    c.needsUpdate = true;
    cloth.geometry.computeVertexNormals();
    ring.rotation.y = time * 0.35;
    flag.scale.setScalar(mix(flag.scale.x, 0.95, ease(10)));
    hoop.scale.y = mix(hoop.scale.y, 1, ease(10));
    haloMaterial.opacity = 0.16 + 0.05 * Math.sin(time * 1.6);
    birds.forEach((b) => {
      const u = b.userData,
        a = time * 0.11 + 1,
        r = 58,
        k = a - u.row * 0.055;
      b.position.set(
        6 + Math.cos(k) * (r + u.side * u.row * 2.4),
        44 + Math.sin(k * 2) * 4 + u.row * 0.4,
        Math.sin(k) * (r * 0.55 + u.side * u.row * 2.4),
      );
      b.rotation.y = -k + Math.PI;
      const f = Math.sin(time * 6 + u.phase) * 0.5 + 0.1;
      u.l.rotation.z = f;
      u.r.rotation.z = -f;
      b.visible = storm < 0.5 && night < 0.6;
    });
    const bt = time * 0.02 + 0.4;
    boat.position.set(
      -30 + Math.sin(bt * 2) * 46,
      Math.sin(time * 1.1) * 0.25 * (1 + storm * 2) - 0.2,
      62 + Math.cos(bt * 3) * 5,
    );
    boat.rotation.set(
      Math.sin(time * 0.9) * 0.05 * (1 + storm * 3),
      Math.cos(bt * 2) > 0 ? 0.1 : Math.PI + 0.1,
      Math.sin(time * 1.2) * 0.04,
    );
    smoke.forEach((s, i) => {
      const u = (time * 0.22 + i / 4) % 1;
      s.visible = homeShown !== 'rent';
      s.position.set(
        (homeShown === 'keep' ? 1.2 : 1.5) + u * 2.4,
        (homeShown === 'keep' ? 8.6 : 5.8) + u * 5.5,
        -0.9,
      );
      s.scale.setScalar(0.8 + u * 2.6);
      s.material.opacity = 0.5 * (1 - u) * Math.min(1, u * 6);
    });
    rain.visible = storm > 0.05 && !still;

    placeWalkers(time, dt);
    lantern.intensity = mix(0, 70, Math.max(night, storm * 0.5));
    lightArrival();
    lanternGlow.material.opacity = mix(0, 0.75, night);
    heads.material.emissiveIntensity = mix(0.45, 1.6, Math.max(night, storm * 0.7));
    pathUniforms.uLit.value = mix(1, 0.6, Math.max(night, storm * 0.8));
    if (fire.visible) {
      fireUniforms.uT.value += dt;
      if (fireUniforms.uT.value > 17) fire.visible = false;
    }

    // A flick keeps the island turning for a moment.
    if (!fingers.size && Math.abs(glide) > 0.01) {
      userAngle += glide * dt;
      glide *= Math.exp(-dt * 5.5);
    }
    // Where the camera wants to be.
    let offX, offY;
    if (editing !== null) {
      const t = 0.1 + clamp(userTilt, -0.1, 0.5),
        d =
          clamp(
            ((plan.couple ? 4.9 : 4.3) * height) /
              (free.h * 0.74) /
              (2 * Math.tan((camera.fov * Math.PI) / 360)),
            7,
            30,
          ) * clamp(userZoom, 0.5, 1.3);
      lookGoal.set(
        walkerAt.x + (plan.couple ? (editing ? 0.7 : pet ? 0 : -0.7) : pet ? 0.35 : 0),
        walkerAt.y + 1.75,
        walkerAt.z,
      );
      eyeGoal.set(lookGoal.x, lookGoal.y + Math.sin(t) * d, lookGoal.z + Math.cos(t) * d);
      offX = width / 2 - (free.x + free.w / 2);
      offY = height / 2 - (free.y + free.h / 2);
    } else if (focus) {
      const [p, d] = focusSpot(),
        a = -0.32 + userAngle,
        t = 0.24 + userTilt * 0.8,
        far = d * clamp(userZoom, 0.5, 1.5) * Math.max(1, (0.62 * height) / free.h);
      lookGoal.copy(p);
      eyeGoal.set(
        p.x + Math.sin(a) * Math.cos(t) * far,
        p.y + Math.sin(t) * far,
        p.z + Math.cos(a) * Math.cos(t) * far,
      );
      offX = width / 2 - (free.x + free.w / 2);
      offY = height / 2 - (free.y + free.h / 2);
    } else if (walkAge === null) {
      const drift = still || focus || fingers.size ? 0 : Math.sin(time * 0.13) * 0.05;
      if (Math.abs(userAngle - fitAngle) > 0.02) fitView();
      overview(eyeGoal, baseAngle - userAngle + drift, 0.27 + userTilt, fitDistance * userZoom);
      lookGoal.copy(HOME);
      [offX, offY] = fitOffset;
    } else {
      const life = (walkAge - plan.firstAge) / Math.max(1, plan.lastAge - plan.firstAge),
        summit = Math.exp(-(((walkAge - plan.retireAge) / 1.6) ** 2));
      const a = -0.62 + 0.3 * Math.sin(life * 7) + userAngle,
        d =
          (27 + 20 * summit + 14 * smooth(0.93, 1, life)) *
          clamp(userZoom, 0.55, 1.5) *
          (free.w < free.h ? 1.4 : 1),
        t = 0.3 + 0.06 * summit + userTilt * 0.8;
      eyeGoal.set(
        walkerAt.x + Math.sin(a) * Math.cos(t) * d,
        walkerAt.y + 2 + Math.sin(t) * d,
        walkerAt.z + Math.cos(a) * Math.cos(t) * d,
      );
      lookGoal.set(walkerAt.x + 5, walkerAt.y + 3, walkerAt.z - 1);
      offX = width / 2 - (free.x + free.w / 2);
      offY = height / 2 - (free.y + free.h * 0.58);
    }
    eyeGoal.y = Math.max(eyeGoal.y, heightAt(eyeGoal.x, eyeGoal.z) + 3.5, 2.5);
    if (snapNext) {
      if (still || jumpNext) {
        eye.copy(eyeGoal);
        look.copy(lookGoal);
      } else {
        eye.set(LIGHT_X + 34, 11, LIGHT_Z + 52);
        look.set(LIGHT_X - 20, 12, 0);
      }
      offset[0] = offX;
      offset[1] = offY;
      blendSky(skyNow, blendSky(skyTemp, skyGoal, skyGoal, 0), skyGoal, 1);
      shared.uSunDir.value.copy(sunGoal);
      snapNext = jumpNext = false;
    }
    if (arrival !== null) placeArrivalCamera(offX, offY);
    intro = Math.min(1, intro + dt / 4);
    const pace = still ? 1 : 1 - Math.exp(-dt * mix(0.5, 3.4, smooth(0, 1, intro)));
    if (arrival === null) {
      eye.lerp(eyeGoal, pace);
      look.lerp(lookGoal, pace);
      offset[0] = mix(offset[0], offX, pace);
      offset[1] = mix(offset[1], offY, pace);
    }
    eye.y = Math.max(eye.y, heightAt(eye.x, eye.z) + isle.position.y + 2.5);
    camera.position.copy(eye);
    camera.lookAt(look);
    camera.setViewOffset(width, height, offset[0], offset[1], width, height);
    camera.updateMatrixWorld();
    moveSheet(dt);
  }

  function draw() {
    if (!plan) return;
    if (needsShadowsAtHome) drawShadowsAtHome();
    if (arrival !== null) {
      sun.shadow.matrix.copy(shadowsAtHome).multiply(mat4.makeTranslation(0, -isle.position.y, 0));
    } else if (
      shadowDirty ||
      (((walkAge !== null && api.isPlaying) || editing !== null) && frames % 2 === 0)
    ) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    // A phone can redraw the reflection every other frame. On the way in, that would make every
    // other frame late.
    if (level < 2 && (!small || arrival !== null || frames % 2 === 0)) drawMirror();
    seaUniforms.uUseMirror.value = level < 2 ? 1 : 0;
    sky.position.copy(camera.position);
    renderer.render(scene, camera);
    frames++;
  }

  /** Drops detail on phones that can't keep up. */
  function watchSpeed(dt) {
    if (frames < 45 || level > 2 || dt > 0.4) return;
    slow = mix(slow, dt > 0.027 ? 1 : 0, 0.05);
    if (slow < 0.62) return;
    level++;
    slow = 0;
    frames = 10;
    dprCap = [2, 1.3, 1.1, 0.85][level];
    resizeBuffer();
  }
  let bufferSize = '';
  function resizeBuffer() {
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      dprCap,
      small && arrival !== null ? 1.25 : 2,
    );
    // Setting it again would stop everything for a moment, even at the same size.
    const size = [width, height, ratio].join();
    if (size === bufferSize) return;
    bufferSize = size;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    lampUniforms.uScale.value =
      (renderer.getPixelRatio() * height) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  const onScreen = (x, y, z) => {
    tmp.set(x, y, z).project(camera);
    return { x: (tmp.x * 0.5 + 0.5) * width, y: (0.5 - tmp.y * 0.5) * height, seen: tmp.z < 1 };
  };
  const onPath = (age, up) => {
    const x = xOf(age),
      z = centerZ(x);
    return onScreen(x, Math.max(0, heightAt(x, z)) + up, z);
  };

  let isSimple = false;
  const api = {
    isPlaying: false,
    /** Fewer things to tap, for small screens. */
    setSimple(on) {
      isSimple = on;
    },
    /** Where someone has moved the camera to, so that a second drawing can match the first. */
    get view() {
      return { angle: userAngle, tilt: userTilt, zoom: userZoom, time };
    },
    set view(next) {
      ({ angle: userAngle, tilt: userTilt, zoom: userZoom, time } = next);
      glide = 0;
      morph = homePop = intro = 1;
      finishMorph();
      snapNext = jumpNext = true;
      wake();
    },
    /** How much detail has been dropped to keep up, from 0 to 3. */
    get detailDropped() {
      return level;
    },
    /** How far the island and the hiker have been turned, in radians. */
    get turned() {
      return { island: userAngle, hiker: spin };
    },
    setPlan,
    setLooks,
    setSigns,
    step,
    draw,
    /** Moves in close on one hiker, or back out with null. */
    edit(who) {
      if ((editing === null) !== (who === null)) {
        glide = spin = userTilt = userAngle = 0;
        userZoom = 1;
        intro = Math.max(intro, 0.6);
      }
      editing = who;
      wake();
    },
    /** Waits outside the gate, or for a short arrival, starts just inside it. */
    arrive: startArrival,
    warmUp,
    openGate() {
      isGateWaiting = false;
    },
    /** Cuts to the end of the way in, as the camera settles. */
    skipArrival() {
      isGateWaiting = false;
      arrival = Math.max(arrival, timing.controlsReturn - 1);
      wantsFireworks = false;
    },
    /** Seconds since the gate started to open, or null once inside. */
    get arrivalSeconds() {
      return arrival;
    },
    /** True until the way in is far enough along to bring back the controls. */
    get isArriving() {
      return arrival !== null && arrival < timing.controlsReturn;
    },
    celebrate() {
      if (still) return;
      fireUniforms.uHome.value.copy(lighthouse.position);
      fireUniforms.uT.value = 0;
      fire.visible = true;
    },
    calm() {
      fire.visible = false;
    },
    /** Moves in on the thing a card is about, or back out with null. */
    focus(target) {
      if (
        Boolean(target) !== Boolean(focus) ||
        target?.kind !== focus?.kind ||
        target?.index !== focus?.index
      ) {
        glide = userAngle = userTilt = 0;
        userZoom = 1;
        intro = Math.max(intro, 0.55);
      }
      focus = target;
      wake();
    },
    /** What's under a point on the screen. */
    hit(px, py) {
      if (!plan || editing !== null || arrival !== null) return null;
      const size = (p) => onScreen(p.x, p.y, p.z).y - onScreen(p.x, p.y + 1, p.z).y;
      const near = (x, y, z, reach) => {
        const p = onScreen(x, y, z);
        return p.seen && Math.hypot(p.x - px, p.y - py) < reach;
      };
      const f = flag.position,
        k = size(f);
      for (const h of [2, 5, 7])
        if (near(f.x, f.y + h, f.z, Math.max(isSimple ? 34 : 20, 1.6 * k))) return { kind: 'flag' };
      if (!isSimple && (walkAge === null || focus))
        for (let i = 0; i < 40; i++) {
          const a = (i / 40) * TAU;
          if (near(f.x + Math.cos(a) * 10, ring.position.y, f.z + Math.sin(a) * 10, 15))
            return { kind: 'ring' };
        }
      for (let i = 0; i < signs.children.length; i++) {
        const p = signs.children[i].position;
        if (signs.children[i].visible && near(p.x, p.y + 4, p.z, Math.max(15, 2.3 * size(p))))
          return { kind: 'sign', index: i };
      }
      const w = walkerAt;
      if (near(w.x, w.y + 1.7, w.z, Math.max(24, 2 * size(w)))) return { kind: 'hiker' };
      const h = house.position;
      if (near(h.x, h.y + 4, h.z, Math.max(26, 6 * size(h)))) return { kind: 'house' };
      const l = lighthouse.position;
      for (const y of [2, 8, 14])
        if (near(l.x, l.y + y, l.z, Math.max(20, 3.5 * size(l))))
          return { kind: plan.shortAge === null ? 'end' : 'out' };
      return null;
    },
    watchSpeed,
    wake,
    /** `area` is the part of the screen that no panel covers. */
    resize(w, h, area) {
      const changed = w !== width || h !== height;
      width = w;
      height = h;
      free = area;
      if (changed) resizeBuffer();
      fitView();
      wake();
    },
    setStorm(isOn) {
      stormGoal = isOn ? 1 : 0;
      wake();
    },
    walkTo(age) {
      if ((age === null) !== (walkAge === null)) {
        glide = userAngle = userTilt = 0;
        userZoom = 1;
        intro = Math.max(intro, 0.45);
        if (age === null) intro = 0.5;
      }
      walkAge = age;
      wake();
    },
    get needsFrame() {
      return !still || performance.now() < wakeUntil;
    },
    get isDark() {
      return skyNow.ink > 0.5;
    },
    get skyColor() {
      return `#${skyNow.top.getHexString()}`;
    },
    /** Screen positions for the labels. */
    anchors(earliest) {
      if (!plan) return {};
      const at = onScreen;
      const ages = [];
      for (let a = Math.ceil((plan.firstAge + 4) / 10) * 10; a < plan.lastAge - 3; a += 10) {
        const x = xOf(a),
          z = centerZ(x),
          y = heightAt(x, z);
        if (Math.abs(a - plan.retireAge) > 3)
          ages.push({ age: a, ...at(x, Math.max(y, 0) + 2.4, z) });
      }
      const { x, z } = flag.position,
        e = camera.matrixWorld.elements; // e[0], e[2]: the way that's right on screen
      return {
        out: onPath(plan.shortAge ?? plan.lastAge, 2.6),
        works: earliest ? onPath(earliest, 2.4) : null,
        house: at(
          house.position.x,
          house.position.y + (homeShown === 'rent' ? 14 : 9.5),
          house.position.z,
        ),
        signs: signList.map((q) => onPath(q.age, 6.6)),
        you: at(walkerAt.x, walkerAt.y + 4.6, walkerAt.z),
        top: at(x, flag.position.y + 8.4, z),
        ringTop: at(x, ring.position.y + 2, z),
        flagLeft: at(x - 1.5 * e[0], flag.position.y + 5, z - 1.5 * e[2]),
        ringLeft: at(x - 10.5 * e[0], ring.position.y, z - 10.5 * e[2]),
        end: at(LIGHT_X, lighthouse.position.y + 17.5, LIGHT_Z),
        ages,
      };
    },
  };
  return api;
}
