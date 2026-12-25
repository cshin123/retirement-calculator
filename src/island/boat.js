import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { finishPaint } from './finish.js';
import { mix, smooth } from './math.js';
import { courseAt, sailBoat } from './sail.js';

const HALF = 3.1; // from the middle to the bow or the stern
const WAKE_STEPS = 26;
const WAKE_SECONDS = 8;

/** Half the width of the deck, and how high its edge is, from -1 at the stern to 1 at the bow. */
const widthAt = (t) => 1.02 * (t < 0 ? 1 - 0.28 * t * t : Math.sqrt(Math.max(0, 1 - t ** 2.3)));
const edgeAt = (t) => 0.62 + 0.3 * smooth(0, 1, t) * t + 0.08 * t * t;
const keelAt = (t) => -0.62 + 0.75 * Math.max(0, t) ** 3.2 + 0.32 * Math.max(0, -t) ** 2;

function shapeFrom(positions, faces) {
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  return shape;
}

/** A strip of the hull between two depths, from 0 at the edge of the deck to 1 at the keel. */
function hullBand(from, to, puff = 0) {
  const along = 22,
    around = 5,
    positions = [],
    faces = [];
  for (const side of [-1, 1]) {
    const start = positions.length / 3;
    for (let i = 0; i <= along; i++) {
      const t = -1 + (2 * i) / along;
      for (let j = 0; j <= around; j++) {
        const deep = mix(from, to, j / around);
        const round = Math.sqrt(Math.max(0, 1 - deep ** 2.4));
        positions.push(
          t * HALF + (1 - deep) * 0.22 * Math.max(0, t) ** 3,
          mix(edgeAt(t), keelAt(t), deep),
          side * (widthAt(t) * round + puff),
        );
        if (i === along || j === around) continue;
        const a = start + i * (around + 1) + j,
          b = a + around + 1;
        faces.push(...(side > 0 ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1]));
      }
    }
  }
  return shapeFrom(positions, faces);
}

/** The deck, or the flat stern. */
function deckShape() {
  const positions = [],
    faces = [],
    along = 22;
  for (let i = 0; i <= along; i++) {
    const t = -1 + (2 * i) / along;
    const x = t * HALF + 0.22 * Math.max(0, t) ** 3;
    for (const side of [-1, 1]) positions.push(x, edgeAt(t) - 0.08, side * widthAt(t));
    if (i < along) {
      const a = i * 2;
      faces.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  return shapeFrom(positions, faces);
}
function sternShape() {
  const positions = [-HALF, (edgeAt(-1) + keelAt(-1)) / 2, 0],
    faces = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const s = -1 + (2 * i) / steps,
      deep = 1 - Math.abs(s);
    const round = Math.sqrt(Math.max(0, 1 - deep ** 2.4));
    positions.push(-HALF, mix(edgeAt(-1), keelAt(-1), deep), Math.sign(s) * widthAt(-1) * round);
    if (i < steps) faces.push(0, i + 1, i + 2);
  }
  faces.push(0, steps + 1, 1);
  return shapeFrom(positions, faces);
}

/**
 * A sail with three corners. It keeps its flat shape in `rest`, and bellies out when filled.
 *
 * @param {number[]} tack The low corner by the mast or the bow: x, y.
 * @param {number[]} head The top.
 * @param {number[]} clew The low corner at the back.
 */
function makeSail(tack, head, clew, material) {
  const steps = 9,
    positions = [],
    depths = [],
    faces = [],
    uvs = [];
  for (let i = 0; i <= steps; i++) {
    const up = i / steps;
    for (let j = 0; j <= steps; j++) {
      const back = j / steps;
      const front = [mix(tack[0], head[0], up), mix(tack[1], head[1], up)];
      const rear = [mix(clew[0], head[0], up), mix(clew[1], head[1], up)];
      // The back edge curves out, as a sail's does.
      const roach = Math.sin(up * Math.PI) * 0.22 * back * Math.sign(clew[0] - tack[0]);
      positions.push(mix(front[0], rear[0], back) + roach, mix(front[1], rear[1], back), 0);
      depths.push(Math.sin(Math.PI * back ** 0.75) * (1 - up) ** 0.6 * (0.35 + 0.65 * up ** 0.4));
      uvs.push(back, up);
      if (i === steps || j === steps) continue;
      const a = i * (steps + 1) + j,
        b = a + steps + 1;
      faces.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const shape = shapeFrom(positions, faces);
  shape.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  const mesh = new T.Mesh(shape, material);
  mesh.castShadow = true;
  const { position } = shape.attributes;
  return {
    mesh,
    fill(amount, time) {
      for (let i = 0; i < depths.length; i++) {
        const shiver = 0.035 * Math.sin(time * 7 + positions[i * 3] * 3 + positions[i * 3 + 1]);
        position.setZ(i, depths[i] * (amount * 0.85 + shiver));
      }
      position.needsUpdate = true;
      shape.computeVertexNormals();
    },
  };
}

/** Panels, seams and a stripe, drawn small because the boat is. */
function sailCloth(stripe) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff4e2';
  pen.fillRect(0, 0, 64, 256);
  pen.fillStyle = stripe;
  pen.fillRect(0, 176, 64, 30);
  pen.fillStyle = 'rgba(120,84,60,.32)';
  for (let y = 0; y < 256; y += 32) pen.fillRect(0, y, 64, 2);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

/** Foam spreading behind the boat, along the way it came. */
function makeWake({ uTime, isFilm }) {
  const positions = new Float32Array((WAKE_STEPS + 1) * 6);
  const place = [],
    faces = [];
  for (let i = 0; i <= WAKE_STEPS; i++) {
    place.push(i / WAKE_STEPS, -1, i / WAKE_STEPS, 1);
    const a = i * 2;
    if (i < WAKE_STEPS) faces.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage));
  shape.setAttribute('aPlace', new T.Float32BufferAttribute(place, 2));
  shape.setIndex(faces);
  const uniforms = { uTime, uBright: { value: 1 } };
  const mesh = new T.Mesh(
    shape,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      uniforms,
      vertexShader: `attribute vec2 aPlace;varying vec2 vPlace;varying vec2 vW;
        void main(){vPlace=aPlace;vW=position.xz;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 vPlace;varying vec2 vW;uniform float uTime,uBright;
        float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
        void main(){
          float back=vPlace.x,side=abs(vPlace.y);
          float lace=n(vW*2.6)*.6+n(vW*6.+uTime*.3)*.4;
          float arms=smoothstep(.45,.82,side)*smoothstep(1.,.86,side);
          float churn=smoothstep(.55,0.,side)*exp(-back*5.);
          float a=(arms*.75+churn*1.1)*smoothstep(back*.45+.12,back*.45+.42,lace)*(1.-back)*(1.-back);
          gl_FragColor=vec4(vec3(1.,.95,.9)*uBright,a);
          ${isFilm ? '#include <tonemapping_fragment>' : ''}
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.frustumCulled = false;
  return {
    mesh,
    update(time, bright) {
      uniforms.uBright.value = bright;
      for (let i = 0; i <= WAKE_STEPS; i++) {
        const back = i / WAKE_STEPS;
        // It starts under the bow, a little ahead of the middle.
        const { x, z, heading } = courseAt(time + 1.1 - back * WAKE_SECONDS);
        const wide = 0.35 + back * 4.2;
        const [nx, nz] = [Math.sin(heading) * wide, Math.cos(heading) * wide];
        positions.set([x - nx, 0.07, z - nz, x + nx, 0.07, z + nz], i * 6);
      }
      shape.attributes.position.needsUpdate = true;
    },
  };
}

/**
 * A little wooden sloop that sails up and down in front of the island.
 *
 * @param {object} options
 * @param {{value: number}} options.uTime
 * @param {object|null} options.photos What loadFinish gives, for photo grain on the wood.
 */
export function createBoat({ uTime, photos }) {
  const group = new T.Group(),
    hull = new T.Group();
  const paint = (color, extra) =>
    new T.MeshLambertMaterial({ color, side: T.DoubleSide, ...extra });
  const red = paint(photos ? '#a93220' : '#c8472a'),
    cream = paint('#f4e6cf'),
    wood = paint(photos ? '#b07a48' : '#a8733f'),
    dark = paint('#5b3a26'),
    glass = paint('#2c5561', { emissive: '#ffc766', emissiveIntensity: 0.1 }),
    rope = new T.MeshBasicMaterial({ color: '#6b5646' });
  if (photos) for (const m of [red, wood]) finishPaint(m, photos, 'wood');

  const add = (shape, material, x = 0, y = 0, z = 0, parent = hull) => {
    const mesh = new T.Mesh(shape, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  add(hullBand(0, 0.16, 0.05), wood);
  add(hullBand(0.14, 0.3, 0.02), cream);
  add(hullBand(0.28, 1), red);
  add(sternShape(), red);
  add(deckShape(), wood);
  // The cabin, with a curved roof and round windows.
  add(new T.BoxGeometry(1.75, 0.55, 1.05), cream, 0.1, 0.85, 0);
  add(new T.BoxGeometry(2, 0.1, 1.28), wood, 0.1, 1.16, 0);
  for (const x of [-0.4, 0.1, 0.6]) {
    add(new T.CylinderGeometry(0.13, 0.13, 1.1, 12).rotateX(Math.PI / 2), glass, x, 0.88, 0);
  }
  // Where the sailor sits, with the tiller and rudder behind.
  add(new T.BoxGeometry(1.15, 0.06, 0.95), dark, -1.75, 0.63, 0);
  add(new T.BoxGeometry(0.95, 0.07, 0.07), wood, -2.35, 0.95, 0).rotation.z = -0.12;
  add(new T.BoxGeometry(0.42, 1.25, 0.09), wood, -HALF - 0.16, 0.05, 0);
  // Mast, bowsprit and lines.
  const mast = 7.4,
    mastX = 0.85;
  add(new T.CylinderGeometry(0.055, 0.1, mast, 8), wood, mastX, mast / 2 + 0.4, 0);
  add(new T.CylinderGeometry(0.05, 0.08, 1.5, 7).rotateZ(-Math.PI / 2 + 0.16), wood, 3.75, 1.12, 0);
  const line = (from, to) => {
    const [a, b] = [new T.Vector3(...from), new T.Vector3(...to)];
    const mesh = new T.Mesh(new T.CylinderGeometry(0.018, 0.018, a.distanceTo(b), 4), rope);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize());
    hull.add(mesh);
  };
  const top = [mastX, mast + 0.25, 0];
  line(top, [4.42, 1.24, 0]);
  line(top, [-HALF, 0.78, 0]);
  for (const side of [-1, 1]) line(top, [mastX - 0.25, 0.68, side * 0.95]);

  // The main sail swings on its boom, and the jib hangs from the line to the bow.
  const cloth = (stripe) =>
    new T.MeshLambertMaterial({
      map: sailCloth(stripe),
      side: T.DoubleSide,
      emissive: '#fff0dc',
      emissiveIntensity: photos ? 0.09 : 0.2,
    });
  const boom = new T.Group();
  boom.position.set(mastX, 1.72, 0);
  hull.add(boom);
  add(new T.CylinderGeometry(0.045, 0.06, 3.5, 7).rotateZ(Math.PI / 2), wood, -1.78, 0, 0, boom);
  const main = makeSail([-0.1, 0.12], [-0.1, 5.75], [-3.4, 0.12], cloth('#d2452a'));
  boom.add(main.mesh);
  const jib = makeSail([4.2, 1.45], [1.05, 6.6], [1.15, 1.5], cloth('#fff4e2'));
  hull.add(jib.mesh);
  const pennant = new T.Mesh(
    new T.PlaneGeometry(0.95, 0.3, 6, 1).translate(-0.475, 0, 0),
    paint('#ffb547', { emissive: '#ffb547', emissiveIntensity: 0.2 }),
  );
  pennant.position.set(mastX, mast + 0.32, 0);
  hull.add(pennant);
  const pennantRest = pennant.geometry.attributes.position.array.slice();

  hull.rotation.order = 'YZX';
  hull.scale.setScalar(1.3);
  const wake = makeWake({ uTime, isFilm: Boolean(photos) });
  group.add(hull, wake.mesh);

  return {
    group,
    hull,
    wake: wake.mesh,
    get position() {
      return hull.position;
    },
    /** `bright` is how much daylight there is, from 0 to 1. */
    update(time, storm, bright) {
      const now = sailBoat(time, storm);
      hull.position.set(now.x, now.y - 0.05, now.z);
      hull.rotation.set(now.lean, now.heading, now.pitch);
      boom.rotation.y = now.boom;
      main.fill(now.fill, time);
      jib.fill(now.fill, time + 1);
      const flying = pennant.geometry.attributes.position;
      for (let i = 0; i < flying.count; i++) {
        const x = pennantRest[i * 3];
        flying.setZ(i, Math.sin(x * 6 + time * 9) * 0.12 * -x);
      }
      flying.needsUpdate = true;
      glass.emissiveIntensity = mix(1.6, 0.1, smooth(0.2, 0.7, bright));
      wake.update(time, mix(0.16, 1, bright));
    },
  };
}
