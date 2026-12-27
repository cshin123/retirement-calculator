import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import {
  ARRIVAL,
  cameraOnShortArrival,
  gateDistance,
  planFlight,
  risenBy,
  SHORT_ARRIVAL,
} from './arrival.js';
import { createBackdrop } from './backdrop.js';
import { createBirds } from './birds.js';
import { createBoat } from './boat.js';
import {
  createStars,
  finishPaint,
  GLSL_NOISE,
  noiseUniform,
  SEA_FRAGMENT,
  SEA_VERTEX,
  seaShape,
  SKY_FRAGMENT,
  skyLight,
} from './finish.js';
import { createFilm } from './film.js';
import { createForest } from './forest.js';
import { createGate } from './gate.js';
import { makeHiker, makePet } from './hiker.js';
import { homeMaterial } from './homes.js';
import { createLand } from './land.js';
import { centerZ, clamp, mix, noise, seeded, smooth } from './math.js';
import {
  boulderAt,
  boulderPaint,
  boulderShape,
  createGrass,
  flowerPaint,
  flowerShape,
} from './nature.js';
import { blankSky, blendSky, C, SKIES } from './skies.js';
import { createTerrain } from './terrain.js';

/* The 3D island. Height above the sea is money: the ridge is your savings at
   each age, x runs through your life, and sea level is nothing left.
   `photos` is what loadPhotos gives. */
export function createWorld(canvas, { still = false, small = false, photos }) {
  const TAU = Math.PI * 2;
  const X0 = -85,
    X1 = 85; // where the first and last ages sit
  const MINX = -190,
    MAXX = 190;
  const PEAK = 45,
    SHORE = 1.4; // units above the sea for the most money, and for $0.01
  const CURVE = 300;
  const renderer = new T.WebGLRenderer({
    canvas,
    // The film does its own smoothing.
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(38, 1, 0.8, 3200);

  const LIGHT_X = X1 + 9,
    LIGHT_Z = centerZ(X1 + 9);

  const skyNow = blankSky(),
    skyGoal = blankSky(),
    skyTemp = blankSky();
  blendSky(skyNow, SKIES.hero, SKIES.hero, 0);

  const shared = {
    uTime: { value: 0 },
    uTop: { value: skyNow.top },
    uLow: { value: skyNow.low },
    uSunColor: { value: skyNow.sun },
    uStars: { value: 0 },
    uStorm: { value: 0 },
    uLift: { value: 0 },
    uFlash: { value: 0 },
    uSunDir: { value: new T.Vector3(0.8, 0.2, -0.6).normalize() },
    uGold: { value: 1 },
    uDaylight: { value: 1 },
    ...noiseUniform(),
    tClouds: { value: photos.clouds },
    // The night over the gate, and which way the gate is.
    tNight: { value: photos.night },
    uGateNight: { value: 0 },
    uAhead: { value: new T.Vector2(0, -1) },
    uNightAhead: { value: new T.Vector2(0, -1) },
    uMoonDir: { value: new T.Vector3(0, 0.24, -1).normalize() },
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
      fragmentShader: SKY_FRAGMENT,
    }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
  const stars = createStars(shared, small);
  stars.visible = false;
  scene.add(stars);

  const sun = new T.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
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
  const probe = skyLight();
  scene.add(probe);

  // ---------- the island ----------
  // Everything on the island is in one group, so all of it can rise from the sea at once.
  const isle = new T.Group();
  scene.add(isle);
  let houseX = 30;
  const curve = new Float32Array(CURVE + 1).fill(-4),
    curveFrom = new Float32Array(CURVE + 1),
    curveTo = new Float32Array(CURVE + 1);
  const terrain = createTerrain(renderer, {
    isSmall: small,
    curve: { from: MINX, length: MAXX - MINX, steps: CURVE },
    places: { light: [LIGHT_X, LIGHT_Z], ends: [X0, X1] },
  });
  const { heightAt } = terrain;
  const landUniforms = {
    uStep: { value: 9 },
    uNight: { value: 0 },
    uStormy: shared.uStorm,
    uClock: shared.uTime,
    uTowardSun: { value: new T.Vector3(0, 1, 0) },
    uTrail: { value: new T.Vector4(X0, X1 + 5, 0, 0) },
    uWork: { value: 0.4 },
  };
  const land = createLand({
    photos,
    terrain,
    uniforms: landUniforms,
    shore: SHORE,
    isSmall: small,
  });
  isle.add(land);

  /** How high the ridge is at a point along the island. */
  const ridgeAt = (x) => {
    const c = clamp(((x - MINX) / (MAXX - MINX)) * CURVE, 0, CURVE - 0.001);
    return mix(curve[c | 0], curve[(c | 0) + 1], c % 1);
  };
  function shapeLand() {
    // Level spots for the house and for the hiker to set out from.
    terrain.carve(curve, {
      house: [houseX, centerZ(houseX) + 17, Math.max(2.6, ridgeAt(houseX) * 0.3 + 0.6)],
      start: [X0, centerZ(X0), ridgeAt(X0)],
    });
  }

  // ---------- far mountains, so the world doesn't end at the water ----------
  const backdrop = createBackdrop({ photos, uniforms: shared, isSmall: small });
  scene.add(backdrop.mesh);

  // ---------- the sea ----------
  const mirror = new T.WebGLRenderTarget(small ? 512 : 900, small ? 512 : 900, {
    samples: 0,
    // Finer steps, so the dark water has no bands and bright things stay bright in it.
    type: T.HalfFloatType,
  });
  const mirrorCamera = new T.PerspectiveCamera();
  const mirrorMatrix = new T.Matrix4();
  /** Things a phone leaves out of the reflection. */
  const tiny = [];
  const cut = new T.Plane(new T.Vector3(0, 1, 0), 0.05);
  const seaUniforms = {
    ...shared,
    tMirror: { value: mirror.texture },
    uMirror: { value: mirrorMatrix },
    uUseMirror: { value: 1 },
    tDepth: terrain.uniforms.tFace,
    uBox: terrain.uniforms.uLandBox,
    uCam: { value: camera.position },
    uFog: { value: new T.Vector2(170, 760) },
    tWaves: { value: photos.waves },
    tFoam: { value: photos.foam },
    uFacing: { value: new T.Vector2(0, -1) },
    uSwell: { value: 0 },
    tShore: { value: null },
    uShoreBox: { value: new T.Vector4(0, 0, 1, 1) },
    uGateAt: { value: new T.Vector3() },
    uGateNear: { value: 0 },
    uLampOn: { value: 0 },
    uDoor: { value: 0 },
  };
  const sea = new T.Mesh(
    seaShape(small),
    new T.ShaderMaterial({
      uniforms: seaUniforms,
      vertexShader: SEA_VERTEX,
      fragmentShader: SEA_FRAGMENT,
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
  const M = {
    shade: paint('#d9bd98'),
    wood: paint('#7a4a2c'),
    stone: paint('#a8927f'),
    cream: paint('#efe2cc'),
  };
  for (const m of [M.shade, M.wood]) finishPaint(m, photos, 'wood');
  finishPaint(M.stone, photos, 'rock');
  const glowTexture = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d'),
      r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    // Falls off like light does, so it has no edge.
    for (let i = 1; i < 12; i++)
      r.addColorStop(i / 12, `rgba(255,255,255,${(0.9 * (1 - i / 12) ** 3.2).toFixed(3)})`);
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
  const treeCount = small ? 1700 : 3000;
  const treeAt = [];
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
    // One number goes unused, so that everything planted after this stays where it was.
    random();
    treeAt.push({
      x,
      z,
      size: 0.55 + random() * 0.6,
      isWarm: warm,
      limit: 21 + random() * 8,
    });
  }
  for (let i = 0; i < (small ? 900 : 1700); i++) {
    const x = -122 + random() * 236,
      side = random() < 0.7 ? 1 : -1;
    treeAt.push({
      x,
      z: centerZ(x) + side * (2.6 + random() ** 0.8 * 40),
      size: 0.13 + random() ** 2 * 0.24,
      isWarm: noise(x * 0.05 + 50, 3) > 0.7 && random() < 0.6,
      isBush: true,
      limit: 25 + random() * 9,
    });
  }
  const forest = createForest(treeAt, {
    photos,
    uniforms: {
      uTime: shared.uTime,
      uWind: shared.uStorm,
      uGold: shared.uGold,
      uTowardSun: landUniforms.uTowardSun,
    },
    isSmall: small,
  });
  isle.add(forest.mesh);
  /** Nothing grows through the terrace that the hiker sets out from. */
  const offTerrace = (x, z) => smooth(4.4, 5.4, Math.hypot(x - X0, z - centerZ(X0)));
  const grass = createGrass({
    time: shared.uTime,
    isSmall: small,
    // More of it on the side that faces the camera.
    spots: (next) => {
      const x = -112 + next() * 222,
        side = next() < 0.75 ? 1 : -1;
      return { x, z: centerZ(x) + side * (1.6 + next() * (side > 0 ? 32 : 22)) };
    },
  });
  isle.add(grass.mesh);
  const mat4 = new T.Matrix4();
  function plantTrees(withShade) {
    const dark = [
      [houseX, centerZ(houseX) + 17, 9, 0.8],
      [LIGHT_X, LIGHT_Z, 5.2, 0.7],
    ];
    const hx = house.position.x,
      hz = house.position.z;
    treeAt.forEach((t, i) => {
      const y = heightAt(t.x, t.z);
      const lean =
        Math.abs(heightAt(t.x + 1, t.z) - heightAt(t.x - 1, t.z)) +
        Math.abs(heightAt(t.x, t.z + 1) - heightAt(t.x, t.z - 1));
      const clear = smooth(8, 11, Math.hypot(t.x - hx, t.z - hz));
      let s =
        t.size *
        smooth(2.2, 3.6, y) *
        smooth(t.limit, t.limit - 5, y) *
        (t.isBush ? smooth(7, 4, lean) : smooth(4.4, 2.8, lean)) *
        clear *
        smooth(7, 10, Math.hypot(t.x - X0 - 1, t.z - centerZ(X0) - 9));
      // One that can hardly grow somewhere doesn't grow there at all.
      if (s < 0.4 * t.size) s = 0;
      forest.set(i, t.x, y - (t.isBush ? 0.35 : 0.1) * s, t.z, s);
      if (withShade && s > 0.1) dark.push([t.x, t.z, 2.9 * s, 0.55]);
    });
    if (withShade) terrain.shadeUnder(dark);
    forest.update();
  }

  // ---------- the house ----------
  const house = new T.Group();
  isle.add(house);
  const homes = {};
  const homeUniforms = {
    uLit: { value: 0.3 },
    uTop: shared.uTop,
    uLow: shared.uLow,
    uTowardSun: landUniforms.uTowardSun,
  };
  const paintwork = homeMaterial(photos, homeUniforms);
  /** Something built ahead of time, or nothing if it didn't load. */
  const built = (name) => mesh(photos.homes?.[name] ?? new T.BufferGeometry(), paintwork);
  for (const kind of ['keep', 'down', 'rent']) {
    homes[kind] = built(kind);
    homes[kind].visible = false;
    house.add(homes[kind]);
  }
  house.rotation.y = -0.32;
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
    lighthouse.add(built('lighthouse'));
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
    beam.position.y = 13.3;
    beam.userData.ray = ray;
    lighthouse.add(beam);
    lighthouse.position.set(LIGHT_X, 0, LIGHT_Z);
    isle.add(lighthouse);
  }
  const lamp = glow('#ffdf9c', 9, 0, 13.3, 0);
  lighthouse.add(lamp);

  // ---------- the path, its lanterns, the flag and the ring ----------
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

  const RING = 10; // how far the ring is from the flag
  const ring = new T.Group();
  const ringMaterial = new T.MeshBasicMaterial({ color: '#ffb547', fog: false });
  const hoop = new T.Mesh(
    new T.TorusGeometry(RING, 0.24, 10, 96).rotateX(Math.PI / 2),
    ringMaterial,
  );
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
    new T.Mesh(new T.TorusGeometry(RING, 0.6, 8, 96).rotateX(Math.PI / 2), haloMaterial),
  );
  for (const turn of [0, TAU / 3, (TAU * 2) / 3]) {
    ring.add(glow('#ffd28a', 2.2, Math.cos(turn) * RING, 0, Math.sin(turn) * RING));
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
  /** The soft dark patch right under someone's feet. */
  const footing = (wide, long) => {
    const patch = new T.Mesh(
      new T.PlaneGeometry(wide, long).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({
        map: glowTexture,
        color: '#1b0f14',
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      }),
    );
    patch.position.y = 0.035;
    patch.renderOrder = 1;
    return patch;
  };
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
      people[i].group.add(footing(3, 2.6));
      walkers.add(people[i].group);
    });
    if (pet) {
      walkers.remove(pet.group);
      pet.dispose();
      pet = null;
    }
    if (looks[0].pet !== 'none') {
      pet = makePet(looks[0].pet, looks[0].petColor);
      pet.group.add(footing(1.8, 2.8));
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
  const posts = new T.InstancedMesh(photos.homes?.lamp ?? new T.BufferGeometry(), paintwork, 40);
  const rocks = new T.InstancedMesh(boulderShape(small), boulderPaint(photos), small ? 260 : 420);
  const flowers = new T.InstancedMesh(flowerShape(), flowerPaint(shared.uTime), small ? 420 : 900);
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
  strew(rocks, 2.4, 40, ['#a08672', '#8a7a70', '#b59a80', '#91867e']);
  strew(flowers, 1.4, 10, ['#ffd25e', '#ff8f6b', '#fff3e4', '#f0a3c0', '#ffd25e']);
  for (const m of [posts, rocks, flowers]) {
    m.frustumCulled = false;
    m.castShadow = m !== flowers;
    m.receiveShadow = true;
    isle.add(m);
  }
  tiny.push(posts, rocks, flowers, walkers, signs, grass.mesh, forest.mesh);
  const spin4 = new T.Quaternion(),
    skyward = new T.Vector3(0, 1, 0),
    at3 = new T.Vector3(),
    size3 = new T.Vector3(),
    tumble = new T.Euler();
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
      place(posts, n, x, y - 0.1, z, n * 1.3, s, s);
    }
    posts.count = n;
    posts.instanceMatrix.needsUpdate = true;
    rocks.userData.spots.forEach((p, i) => {
      const { y, s } = boulderAt(heightAt, p);
      // Each lies on a different side, so no two look the same.
      spin4.setFromEuler(tumble.set(p.turn, p.turn * 7, p.turn * 13));
      size3
        .set(1 + 0.25 * Math.sin(p.turn * 5), 0.85, 1)
        .multiplyScalar(Math.max(s * offTerrace(p.x, p.z), 1e-4));
      rocks.setMatrixAt(i, mat4.compose(at3.set(p.x, y, p.z), spin4, size3));
    });
    flowers.userData.spots.forEach((p, i) => {
      const y = heightAt(p.x, p.z);
      const steep = Math.hypot(
        heightAt(p.x + 0.8, p.z) - heightAt(p.x - 0.8, p.z),
        heightAt(p.x, p.z + 0.8) - heightAt(p.x, p.z - 0.8),
      );
      const s =
        smooth(1.9, 2.6, y) *
          smooth(27, 22, y) *
          smooth(1.7, 1, steep) *
          offTerrace(p.x, p.z) *
          (0.55 + p.size * 0.45) || 1e-4;
      place(flowers, i, p.x, y - 0.03, p.z, p.turn, s, s);
    });
    rocks.instanceMatrix.needsUpdate = flowers.instanceMatrix.needsUpdate = true;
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
  const clouds = Array.from({ length: small ? 8 : 12 }, (_, i) => {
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
  const birds = createBirds();
  let birdsOut = 1; // fades as they leave for the night or a storm
  scene.add(birds.flock);
  const boat = createBoat({ uTime: shared.uTime, photos });
  scene.add(boat.group);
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
    landUniforms.uWork.value = clamp(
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
    // While it's still changing shape, a phone keeps the soft shade it had, and moves a third of
    // the grass at a time.
    const isRough = small && morph < 1;
    grass.plant(
      heightAt,
      (x, z) => smooth(6.2, 7.6, Math.hypot(x - houseX, z - hz)) * offTerrace(x, z),
      isRough ? frames % 3 : null,
    );
    if (!isMoving) plantTrees(!isRough);
    const ages = plan.lastAge - plan.firstAge;
    lampGeometry.setDrawRange(0, Math.min(MAX_LAMPS, ages + 1));
    for (let i = 0; i <= ages && i < MAX_LAMPS; i++) {
      const x = xOf(plan.firstAge + i),
        z = centerZ(x) - 1.2,
        y = heightAt(x, z) + 0.35;
      lampPos.set([x, y < 1.4 ? -50 : y, z], i * 3);
      lampSize[i] = 0.42;
    }
    lampGeometry.attributes.position.needsUpdate = lampGeometry.attributes.aSize.needsUpdate = true;
    const { retireX, needY } = morphNow,
      rz = centerZ(retireX),
      peak = heightAt(retireX, rz);
    flag.position.set(retireX, peak, rz);
    // It floats at the amount needed, unless that's inside the mountain. Then it circles the flag.
    let clear = peak + 3;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * TAU;
      for (const reach of [RING - 1, RING + 1]) {
        const y = heightAt(retireX + Math.cos(a) * reach, rz + Math.sin(a) * reach);
        clear = Math.max(clear, y + 1.5);
      }
    }
    ring.position.set(retireX, Math.max(clear, needY), rz);
    const isShort = plan.gap < 0,
      room = ring.position.y - peak;
    gapLine.visible = isShort;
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
  /** The gate, or null until its pictures are here. */
  let gate = null;
  const film = createFilm(renderer, { isSmall: small, sky: shared });
  const beamsFrom = new T.Vector2();
  function setGate(assets) {
    if (!assets || gate) return;
    gate = createGate(
      assets,
      {
        uTime: shared.uTime,
        tWaves: seaUniforms.tWaves,
        tRock: { value: photos.rock },
        noise: noiseUniform(),
        GLSL_NOISE,
      },
      { isSmall: small },
    );
    gate.group.visible = false;
    const { x, z, w, d } = assets.about.shore;
    seaUniforms.tShore.value = assets.shore;
    seaUniforms.uShoreBox.value.set(x, z, w, d);
    scene.add(gate.group);
  }
  /** Seconds since the gate started to open, or 0 while it waits. Null once inside. */
  let arrival = null,
    timing = ARRIVAL,
    arrivalPace = 1 / 60,
    isGateWaiting = false,
    wantsFireworks = false,
    needsShadowsAtHome = false;
  /** Where the moon is, in radians right of the gate. The painted night has it here too. */
  const MOON = -0.113;
  /** The film that plays over the way in, if there is one. */
  let playing = null;
  const arrivalIsFilmed = () => playing !== null;
  /** Seconds spent looking at the gate, while the camera slowly drifts in. */
  let waited = 0;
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
   * @param {{isShort: boolean, film?: object}} options `film` plays over the way in until the
   *   light behind the doors.
   */
  function startArrival({ isShort, film: gateFilm = null }) {
    arrival = 0;
    playing = gateFilm;
    timing = isShort ? SHORT_ARRIVAL : ARRIVAL;
    isGateWaiting = !isShort;
    waited = 0;
    wantsFireworks = !isShort && plan.shortAge === null;
    morph = homePop = 1;
    finishMorph();
    sunkenBy = Math.max(40, morphTo.haveY + 14, morphTo.needY + 14);
    glide = tipGlide = userAngle = userTilt = 0;
    userZoom = 1;
    fire.visible = false;
    snapNext = needsShadowsAtHome = true;
    // Nobody misses a little sharpness while everything is moving.
    arrivalIsHeavy = isShort || playing !== null;
    if (small) resizeBuffer();
    fitView();
  }

  function moveArrival(dt) {
    if (isGateWaiting) waited += dt;
    const filmed = playing?.follow() ?? null;
    if (filmed !== null) {
      arrival = Math.max(arrival, filmed);
      arrivalPace = dt;
    } else if (!isGateWaiting) {
      // Frames come at uneven times, and following each one exactly would make the camera shiver.
      arrivalPace = mix(arrivalPace, dt, 0.12);
      arrival += arrivalPace;
    }
    playing?.clear(arrival);
    if (wantsFireworks && arrival > timing.fireworks) {
      wantsFireworks = false;
      api.celebrate();
    }
    const isHeavy = arrivalIsFilmed() || timing !== ARRIVAL || arrival > ARRIVAL.throughLight[1];
    if (small && isHeavy !== arrivalIsHeavy) {
      // Nobody sees it change inside the light.
      arrivalIsHeavy = isHeavy;
      resizeBuffer();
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
    if (!gate) return;
    // Until the last of its pillars are behind the camera.
    gate.group.visible =
      timing === ARRIVAL && arrival !== null && arrival < 8.4 && !arrivalIsFilmed();
    if (!gate.group.visible) return;
    const a = baseAngle,
      d = gateDistance(fitDistance);
    shared.uAhead.value.set(Math.sin(a), -Math.cos(a));
    // A wide screen has room for the moon beside the title. A narrow one has it over a tower.
    const isWide = smooth(0.7, 1.4, width / height),
      aside = a - 0.31 * isWide,
      // The title comes further down a shorter screen, so the moon sets behind the tower a little.
      isShort = smooth(0.46, 0.56, width / height),
      up = mix(mix(0.2, 0.158, isShort), 0.285, isWide);
    shared.uNightAhead.value.set(Math.sin(aside), -Math.cos(aside));
    shared.uMoonDir.value
      .set(
        Math.sin(aside + MOON) * Math.cos(up),
        Math.sin(up),
        -Math.cos(aside + MOON) * Math.cos(up),
      )
      .normalize();
    gate.group.position.set(HOME.x - Math.sin(a) * d, 0, HOME.z + Math.cos(a) * d);
    gate.group.rotation.y = -a;
  }

  /** The hiker's lantern lights the gate until the camera is through, then goes back. */
  function lightArrival() {
    const atGate = Boolean(gate?.group.visible);
    const night = atGate ? nightAtGate() : 0;
    shared.uGateNight.value = night;
    stars.visible = night > 0.01;
    stars.material.uniforms.uDots.value = renderer.getPixelRatio();
    seaUniforms.uGateNear.value = atGate ? 1 - smooth(6.4, 8.2, arrival) : 0;
    seaUniforms.uSwell.value =
      arrival === null || timing !== ARRIVAL ? 0 : 1 - smooth(7, 12, arrival);
    if (!atGate) return;
    lantern.intensity = 0;
    const open = smooth(...ARRIVAL.doorsOpen, arrival);
    const { uGateAt, uLampOn, uDoor } = seaUniforms;
    uGateAt.value.set(gate.group.position.x, gate.group.position.z, 0);
    uLampOn.value = 1;
    uDoor.value = open;
    gate.update(open, time, camera, lampUniforms.uScale.value);
    gate.setSunrise(
      1 - night,
      tmpColor.setRGB(0.028, 0.07, 0.125).lerp(skyNow.low, (1 - night) * 0.6),
    );
  }

  /** The painted night gives way to the sunrise while the light fills the view. */
  const nightAtGate = () =>
    1 - smooth(ARRIVAL.throughLight[1] - 0.25, ARRIVAL.throughLight[1] + 0.25, arrival);

  function flashNow() {
    const [begins, full, holds, clears] = ARRIVAL.throughLight;
    return 0.86 * smooth(begins, full, arrival) ** 1.6 * (1 - smooth(holds, clears, arrival));
  }

  const GLOW = 0.34,
    EDGES = 0.3;
  /** How the air and the colors look, once the camera is `settled` on the island. */
  const airNow = (settled) => {
    const thick = (1 / airReach) * settled;
    return {
      air: mix(0.0006, 0.0026, storm) * thick,
      airLow: mix(0.0009, 0.0019, storm) * thick,
      grade: settled,
    };
  };
  let airReach = 1,
    softness = 0;

  /** The way in, as a film camera would see it. */
  function drawOnFilm() {
    const open = smooth(...ARRIVAL.doorsOpen, arrival);
    tmp.copy(gate.heart).applyMatrix4(gate.group.matrixWorld).project(camera);
    beamsFrom.set(tmp.x * 0.5 + 0.5, tmp.y * 0.5 + 0.5);
    const isAhead = tmp.z < 1 ? 1 : 0;
    const settled = smooth(6.4, 8.4, arrival);
    film.draw(scene, camera, {
      glow: mix(0.85, GLOW, settled),
      beams: open * 0.75 * isAhead,
      from: beamsFrom,
      // About as wide as the doorway looks from here.
      spread: clamp(11 / (0.69 * Math.max(8, eye.distanceTo(gate.group.position))), 0.05, 1.2),
      flash: flashNow(),
      edges: mix(0.42, EDGES, settled),
      // The air changes while the light hides it.
      ...airNow(smooth(5.2, 5.35, arrival)),
    });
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
   *
   * @param {{rest?: () => Promise<void>}} [options] Waits a moment between things. The chip can't
   *   move anything else on the page while it prepares, so this keeps the page moving.
   */
  async function warmUp({ rest } = {}) {
    const changed = [];
    const things = [];
    const prepared = new Set();
    scene.traverse((thing) => {
      changed.push([thing, thing.visible, thing.frustumCulled]);
      thing.visible = true;
      thing.frustumCulled = false;
      if (thing.material) things.push(thing);
    });
    if (rest) {
      for (const thing of things) thing.visible = false;
      for (const thing of things) {
        const materials = [thing.material].flat().filter((material) => !prepared.has(material));
        if (materials.length === 0) continue;
        for (const material of materials) prepared.add(material);
        thing.visible = true;
        drawMirror();
        film.prepare(scene, camera);
        thing.visible = false;
        await rest();
      }
      for (const thing of things) thing.visible = true;
    }
    renderer.shadowMap.needsUpdate = true;
    drawMirror();
    film.draw(scene, camera, {
      glow: 1,
      beams: 1,
      from: beamsFrom,
      spread: 1,
      flash: 0,
      edges: 0,
      ...airNow(1),
      focus: { far: 50, amount: 1 },
    });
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
      // Drifting in while it waits, and rocking a little with the swell.
      const back = 13 * Math.exp(-waited * 0.16) * (1 - smooth(0, 3, arrival));
      eye.x -= shared.uAhead.value.x * back;
      eye.z -= shared.uAhead.value.y * back;
    } else {
      const { distance, height: up, turn, aim } = cameraOnShortArrival(arrival, fitDistance);
      const a = baseAngle + turn;
      eye.set(HOME.x - Math.sin(a) * distance, up, HOME.z + Math.cos(a) * distance);
      look.copy(HOME).setY(aim);
    }
    const settled = smooth(...timing.settles, arrival);
    eye.y += Math.sin(time * 0.9) * 0.3 * (1 - settled);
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
    sharpAt = new T.Vector3(),
    look = new T.Vector3(),
    eyeGoal = new T.Vector3(),
    lookGoal = new T.Vector3(),
    offset = [0, 0],
    tmp = new T.Vector3(),
    tmpColor = new T.Color();
  const HOME = new T.Vector3(4, 13, 0);
  const eyeSpeed = new T.Vector3(),
    lookSpeed = new T.Vector3();
  let shotTime = 0; // how long the camera has been on what `focus` says
  /** Moves `at` to `goal` in about `weight` seconds, as a spring that never overshoots. */
  function glideTo(at, goal, speed, weight, dt) {
    const w = 2 / weight,
      keep = Math.exp(-w * dt);
    for (const k of ['x', 'y', 'z']) {
      const off = at[k] - goal[k],
        push = (speed[k] + w * off) * dt;
      speed[k] = (speed[k] - w * push) * keep;
      at[k] = goal[k] + (off + push) * keep;
    }
  }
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
  const fitCamera = new T.PerspectiveCamera(38, 1, 0.8, 3200);
  let fitAngle = 0;
  function fitView() {
    if (!plan) return;
    fitAngle = userAngle;
    const wide = free.w / Math.max(1, free.h);
    baseAngle = clamp(1.12 - wide * 0.5, 0.3, 0.98);
    fitCamera.aspect = width / height;
    fitCamera.fov = camera.fov;
    fitCamera.updateProjectionMatrix();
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
      overview(fitCamera.position, baseAngle - userAngle, 0.27, d);
      fitCamera.lookAt(HOME);
      fitCamera.updateMatrixWorld();
      let bounds = [1e9, 1e9, -1e9, -1e9];
      for (const p of pts) {
        tmp.set(...p).project(fitCamera);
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
    const y = Math.max(-0.4, heightAt(x, z)) + mix(0.41, 0.03, smooth(2.4, 3.4, x - X0));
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
  }

  // ---------- drag, pinch and wheel ----------
  const fingers = new Map();
  let pinch = 0,
    pressed = null,
    twisted = 0,
    glide = 0,
    tipGlide = 0,
    movedAt = 0;
  /** From just above the water to almost straight down. */
  const TILTS = [-0.2, 1.05];
  let isTurning = false;
  canvas.addEventListener('pointerdown', (e) => {
    isTurning = false;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    pinch = 0;
    glide = tipGlide = 0;
    movedAt = e.timeStamp;
    pressed = [e.clientX, e.clientY];
  });
  canvas.addEventListener('pointermove', (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    // A tap that wobbles isn't a turn.
    if (!isTurning && fingers.size === 1) {
      if (Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) < 7) return;
      isTurning = true;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      return;
    }
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) {
      // Across turns it and up or down tips it, both at once, so a slanted drag does both.
      const across = (e.clientX - was[0]) / Math.min(width, 700),
        tip = ((e.clientY - was[1]) / height) * 1.1,
        gap = Math.max(8, e.timeStamp - movedAt);
      userTilt = clamp(userTilt + tip, ...TILTS);
      if (editing !== null) spin += across * 3.2;
      else {
        const turn = across * 2.6;
        userAngle += turn;
        if (!still) {
          glide = clamp(mix(glide, (turn / gap) * 1000, 0.4), -2.6, 2.6);
          tipGlide = clamp(mix(tipGlide, (tip / gap) * 1000, 0.4), -1.2, 1.2);
        }
      }
      movedAt = e.timeStamp;
    } else if (fingers.size === 2) {
      const [a, b] = [...fingers.values()],
        d = Math.hypot(a[0] - b[0], a[1] - b[1]),
        way = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (pinch) {
        userZoom = clamp((userZoom * pinch) / d, 0.4, 1.5);
        // Two fingers twisting turn it like a dial.
        const twist = way - twisted,
          turn = Math.atan2(Math.sin(twist), Math.cos(twist));
        if (editing !== null) spin -= turn;
        else userAngle -= turn;
      }
      pinch = d;
      twisted = way;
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
      if (e.timeStamp - movedAt > 90) glide = tipGlide = 0;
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
      userTilt = clamp(userTilt + moves[e.key][1], ...TILTS);
    } else return;
    e.preventDefault();
    wake();
  });

  // ---------- each frame ----------
  /** The most dots to draw for each point of the screen, at each step down in detail. */
  const SHARPNESS = [2, 1.3, 1.1, 0.85, 0.6];
  let time = 0,
    storm = 0,
    stormGoal = 0,
    nextFlash = 3,
    level = 0,
    levelBeforeWalk = 0,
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
      const isFull = timing === ARRIVAL;
      // The first of the dawn comes all at once, inside the light.
      const dawn = isFull
        ? 0.45 * smooth(4.7, 5.4, arrival) + 0.55 * smooth(...timing.sunrise, arrival)
        : smooth(...timing.sunrise, arrival);
      blendSky(skyGoal, SKIES.night, SKIES.hero, dawn);
      if (isFull && arrival > 5) skyGoal.stars *= 0.2;
      sunGoal.set(0.72, mix(-0.06, 0.17, dawn), -0.66);
      lightFrom.set(0.9, 0.42, 0.26);
    } else if (walkAge === null) {
      blendSky(skyGoal, SKIES.hero, SKIES.hero, 0);
      sunGoal.set(0.72, 0.17, -0.66);
      lightFrom.set(0.9, 0.42, 0.26);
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
    const isRaining = rain.visible;
    // Too small to miss in a phone's reflection. Shadows are drawn along with it, and need them.
    const left = small && !renderer.shadowMap.needsUpdate ? tiny.filter((m) => m.visible) : [];
    for (const m of left) m.visible = false;
    const hasStars = stars.visible;
    sea.visible = boat.wake.visible = rain.visible = stars.visible = false;
    sky.position.copy(mirrorCamera.position);
    renderer.clippingPlanes = [cut];
    renderer.setRenderTarget(mirror);
    land.material = land.userData.plain;
    renderer.render(scene, mirrorCamera);
    land.material = land.userData.full;
    renderer.setRenderTarget(null);
    renderer.clippingPlanes = [];
    sea.visible = boat.wake.visible = true;
    rain.visible = isRaining;
    stars.visible = hasStars;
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
    const isInLight = arrival !== null && timing === ARRIVAL && arrival > 4.5 && arrival < 6.5;
    blendSky(skyNow, blendSky(skyTemp, skyNow, skyNow, 0), skyGoal, ease(isInLight ? 9 : 2.6));
    sunFrom.copy(shared.uSunDir.value);
    shared.uSunDir.value.lerp(sunGoal, ease(isInLight ? 6 : 1.6)).normalize();
    shared.uStars.value = skyNow.stars;
    shared.uStorm.value = storm;
    shared.uGold.value = skyNow.gold;
    shared.uDaylight.value = skyNow.daylight;
    probe.intensity = 0.5 * skyNow.gold;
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
    const reach = Math.max(1, eye.distanceTo(look) / 190);
    airReach = reach;
    seaUniforms.uFog.value.set(200 * reach, 900 * reach);
    landUniforms.uNight.value = night;
    landUniforms.uTowardSun.value.copy(sun.position).normalize();
    lampUniforms.uGlow.value = mix(0, 0.8, night);
    lamps.visible = night > 0.02;
    homeUniforms.uLit.value = mix(0.5 * skyNow.gold + 0.05, 1.5, Math.max(night, storm * 0.7));
    backdrop.light(skyNow.sun, skyNow.fill, sun.intensity);
    if (shared.uGateNight.value > 0)
      backdrop.mesh.material.uniforms.uFill.value.lerp(
        tmpColor.setRGB(0.1, 0.22, 0.42),
        shared.uGateNight.value,
      );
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
        0.55 *
        (1 - shared.uGateNight.value) *
        smooth(10, -20, side);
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
    boat.update(time, storm, Math.max(0.1, 1 - night * 0.9 - storm * 0.45));
    birdsOut = mix(birdsOut, storm < 0.5 && night < 0.6 ? 1 : 0, ease(1.5));
    birds.update(time, { lighthouse: lighthouse.position, boat: boat.position }, eye, birdsOut);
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
    lantern.intensity = mix(0, 38, Math.max(night, storm * 0.5));
    lightArrival();
    lanternGlow.material.opacity = mix(0, 0.75, night);
    if (fire.visible) {
      fireUniforms.uT.value += dt;
      if (fireUniforms.uT.value > 17) fire.visible = false;
    }

    // A flick keeps the island turning for a moment.
    if (!fingers.size && Math.abs(glide) > 0.01) {
      userAngle += glide * dt;
      glide *= Math.exp(-dt * 3);
    }
    if (!fingers.size && Math.abs(tipGlide) > 0.01) {
      userTilt = clamp(userTilt + tipGlide * dt, ...TILTS);
      tipGlide *= Math.exp(-dt * 5.5);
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
        // A slow push in that goes on for as long as you look.
        held = still ? 1 : 1 - Math.exp(-(shotTime += dt) / 7),
        a = -0.32 + 0.16 * (held - 0.6) + 0.05 * held * Math.sin(time * 0.16) + userAngle,
        t = 0.24 - 0.05 * held + userTilt * 0.8,
        far =
          d *
          mix(1.1, 0.93, held) *
          clamp(userZoom, 0.5, 1.5) *
          Math.max(1, (0.62 * height) / free.h);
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
    // In close-ups, what's behind goes soft. The walk stays sharp all over: it's for looking around.
    const isClose = editing !== null ? 0.9 : focus ? 0.4 : 0;
    softness = level > 0 ? 0 : mix(softness, arrival === null ? isClose : 0, ease(2.2));
    sharpAt.copy(walkAge !== null || editing !== null ? walkerAt : lookGoal);
    intro = Math.min(1, intro + dt / 4);
    if (still && arrival === null) {
      eye.copy(eyeGoal);
      look.copy(lookGoal);
      offset[0] = offX;
      offset[1] = offY;
    } else if (arrival === null) {
      // Like a camera on a crane: it's heavy, so it starts gently as well as stopping gently.
      const weight = fingers.size ? 0.16 : mix(1.7, 0.5, smooth(0, 1, intro));
      glideTo(eye, eyeGoal, eyeSpeed, weight, dt);
      glideTo(look, lookGoal, lookSpeed, weight * 0.9, dt);
      const pace = 1 - Math.exp(-dt / (weight * 0.7));
      offset[0] = mix(offset[0], offX, pace);
      offset[1] = mix(offset[1], offY, pace);
    } else {
      eyeSpeed.set(0, 0, 0);
      lookSpeed.set(0, 0, 0);
    }
    eye.y = Math.max(eye.y, heightAt(eye.x, eye.z) + isle.position.y + 2.5);
    camera.position.copy(eye);
    camera.lookAt(look);
    if (!still && arrival === null) {
      // Nobody holds a camera perfectly still.
      camera.rotateX(0.0011 * (Math.sin(time * 0.61) + 0.6 * Math.sin(time * 1.07 + 2)));
      camera.rotateY(0.0011 * (Math.sin(time * 0.47 + 1) + 0.6 * Math.sin(time * 0.93)));
    }
    if (arrival !== null && timing === ARRIVAL)
      camera.rotateZ(Math.sin(time * 0.55) * 0.006 * (1 - smooth(5, 9, arrival)));
    camera.setViewOffset(width, height, offset[0], offset[1], width, height);
    camera.updateMatrixWorld();
    grass.thin(level > 0 || eye.distanceTo(look) > 110);
    const e = camera.matrixWorld.elements,
      flat = Math.hypot(e[8], e[10]) || 1;
    seaUniforms.uFacing.value.set(-e[8] / flat, -e[10] / flat);
  }

  /**
   * On the walk, the sun and the hiker move all the time. A phone keeps up by drawing the shadows
   * less often, and never in the same frame as the reflection.
   */
  function needsShadows() {
    const isWalking = walkAge !== null && api.isPlaying;
    if (isWalking && small) return frames % 6 === 3;
    return shadowDirty || ((isWalking || editing !== null) && frames % 2 === 0);
  }

  function draw() {
    if (!plan) return;
    // Nobody can see it yet. It starts a little early, so the first slow frames are hidden too.
    if (arrival !== null && arrival < ARRIVAL.throughLight[0] && playing?.isCovering) return;
    if (needsShadowsAtHome) drawShadowsAtHome();
    if (arrival !== null) {
      sun.shadow.matrix.copy(shadowsAtHome).multiply(mat4.makeTranslation(0, -isle.position.y, 0));
    } else if (needsShadows()) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    // A phone can redraw the reflection every other frame. On the way in, that would make every
    // other frame late.
    if (level < 2 && (!small || arrival !== null || frames % 2 === 0)) drawMirror();
    seaUniforms.uUseMirror.value = level < 2 ? 1 : 0;
    sky.position.copy(camera.position);
    if (gate?.group.visible) drawOnFilm();
    else
      film.draw(scene, camera, {
        glow: mix(GLOW, 0.6, skyNow.stars),
        edges: EDGES,
        ...airNow(1),
        focus: { far: eye.distanceTo(sharpAt), amount: softness },
      });
    frames++;
  }

  /** Drops detail a step at a time on phones that can't keep up, and faster the slower they are. */
  function watchSpeed(dt) {
    if (frames < 45 || level === SHARPNESS.length - 1) return;
    const isFarBehind = dt > 0.06;
    slow = mix(slow, dt > 0.027 ? 1 : 0, isFarBehind ? 0.15 : 0.05);
    if (slow < 0.62) return;
    frames = isFarBehind ? 35 : 10;
    setLevel(level + 1);
  }
  function setLevel(next) {
    level = next;
    slow = 0;
    dprCap = level > 0 || !small ? SHARPNESS[level] : 1.5;
    // What would be missed the least goes first.
    flowers.visible = level < 2;
    grass.mesh.visible = level < 3;
    resizeBuffer();
  }
  let bufferSize = '';
  /** On the way in, a phone draws the gate sharply and then the island, which is more work, less so. */
  let arrivalIsHeavy = false;
  function resizeBuffer() {
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      dprCap,
      small && arrival !== null ? (arrivalIsHeavy ? 1.25 : 1.5) : 2,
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
    /** Skips to the end of any changes under way. */
    settle() {
      morph = homePop = intro = 1;
      finishMorph();
      snapNext = jumpNext = true;
      wake();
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
        glide = tipGlide = spin = userTilt = userAngle = 0;
        userZoom = 1;
        intro = Math.max(intro, 0.6);
      }
      editing = who;
      wake();
    },
    /** Waits outside the gate, or for a short arrival, starts just inside it. */
    arrive: startArrival,
    warmUp,
    setGate,
    get hasGate() {
      return gate !== null;
    },
    openGate() {
      isGateWaiting = false;
    },
    /** Cuts to the end of the way in, as the camera settles. */
    skipArrival() {
      isGateWaiting = false;
      playing?.stop();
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
        glide = tipGlide = userAngle = userTilt = 0;
        userZoom = 1;
        intro = Math.max(intro, 0.55);
        shotTime = 0;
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
          if (near(f.x + Math.cos(a) * RING, ring.position.y, f.z + Math.sin(a) * RING, 15))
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
        glide = tipGlide = userAngle = userTilt = 0;
        userZoom = 1;
        intro = Math.max(intro, 0.45);
        if (age === null) {
          intro = 0.5;
          // Whatever sharpness the walk cost comes back once it's over.
          if (level > levelBeforeWalk) setLevel(levelBeforeWalk);
        } else levelBeforeWalk = level;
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
