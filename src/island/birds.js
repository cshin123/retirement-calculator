import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { BIRDS, flyBird, sizeFrom } from './flock.js';
import { C } from './skies.js';

const SHOULDER = 0.12,
  WRIST = 0.8; // how far out along the wing each joint is

const WHITE = C('#fffaf2'),
  GRAY = C('#7d929f'),
  DARK = C('#26343d'),
  BEAK = C('#f2a12e');

/** The body from tail to beak: how far along, how wide, how high its middle is, and its color. */
const BODY = [
  [-0.62, 0, 0.03, WHITE],
  [-0.5, 0.06, 0.03, WHITE],
  [-0.2, 0.14, 0.01, WHITE],
  [0.12, 0.18, 0, WHITE],
  [0.36, 0.15, 0.02, WHITE],
  [0.5, 0.11, 0.06, WHITE],
  [0.63, 0.12, 0.09, WHITE],
  [0.74, 0.08, 0.08, WHITE],
  [0.76, 0.045, 0.07, BEAK],
  [0.94, 0.02, 0.045, BEAK],
  [0.97, 0, 0.03, BEAK],
];
const SIDES = 8;

/** The wing from shoulder to tip: how far out, its front edge, its back edge, and its color. */
const WING = [
  [SHOULDER, 0.34, -0.24, GRAY],
  [0.45, 0.42, -0.24, GRAY],
  [WRIST, 0.52, -0.16, GRAY],
  [1.15, 0.42, -0.14, GRAY],
  [1.45, 0.24, -0.16, GRAY],
  [1.6, 0.13, -0.19, DARK],
  [1.86, -0.1, -0.25, DARK],
  [1.94, -0.21, -0.25, DARK],
];

const TAIL = [
  [0.05, -0.42],
  [0.22, -0.88],
  [0, -0.94],
];

/** One gull with level wings, facing along z. The shader bends the wings. */
function makeShape() {
  const points = [],
    colors = [],
    faces = [];
  const point = (x, y, z, color) => {
    points.push(x, y, z);
    colors.push(color.r, color.g, color.b);
    return points.length / 3 - 1;
  };
  const patch = (a, b, c, d) => faces.push(a, b, c, b, d, c);

  const rings = BODY.map(([z, wide, middle, color]) =>
    Array.from({ length: SIDES }, (_, i) => {
      const a = (i / SIDES) * Math.PI * 2;
      return point(Math.cos(a) * wide, middle + Math.sin(a) * wide * 0.92, z, color);
    }),
  );
  for (let i = 1; i < rings.length; i++)
    for (let k = 0; k < SIDES; k++) {
      const next = (k + 1) % SIDES;
      patch(rings[i - 1][k], rings[i - 1][next], rings[i][k], rings[i][next]);
    }

  for (const side of [-1, 1]) {
    for (const up of [1, -1]) {
      const strips = WING.map(([out, front, back, color]) => {
        const thick = 0.05 * (1 - out / 2.4);
        const shown = up > 0 || color === DARK ? color : WHITE;
        return [
          point(side * out, 0.05, front, shown),
          point(side * out, 0.05 + thick * (up > 0 ? 1 : -0.3), mixEdge(front, back), shown),
          point(side * out, 0.05, back, color === DARK ? DARK : WHITE),
        ];
      });
      for (let i = 1; i < strips.length; i++)
        for (let k = 0; k < 2; k++) {
          const [a, b, c, d] = [
            strips[i - 1][k],
            strips[i][k],
            strips[i - 1][k + 1],
            strips[i][k + 1],
          ];
          if (side * up > 0) patch(a, b, c, d);
          else patch(b, a, d, c);
        }
    }
    const eye = [
      point(side * 0.1, 0.13, 0.69, DARK),
      point(side * 0.125, 0.1, 0.665, DARK),
      point(side * 0.115, 0.13, 0.635, DARK),
    ];
    faces.push(...(side > 0 ? eye : eye.reverse()));
  }

  for (const up of [1, -1]) {
    const y = 0.03 + up * 0.012;
    const [root, corner, middle] = TAIL;
    const fan = [
      point(-root[0], y, root[1], WHITE),
      point(-corner[0], y, corner[1], WHITE),
      point(middle[0], y, middle[1], WHITE),
      point(corner[0], y, corner[1], WHITE),
      point(root[0], y, root[1], WHITE),
    ];
    for (let i = 1; i < 4; i++)
      faces.push(...(up > 0 ? [fan[0], fan[i + 1], fan[i]] : [fan[0], fan[i], fan[i + 1]]));
  }

  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  shape.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  return shape;
}

/** The thickest part of a wing is a third of the way back from its front edge. */
const mixEdge = (front, back) => front + (back - front) / 3;

/** Bends everything past the shoulder, and again past the wrist. */
const BEND = `
  attribute vec2 aWings;
  vec3 bendWing(vec3 p){
    float d=abs(p.x)-${SHOULDER.toFixed(2)};
    if(d<=0.||p.z>.6) return p;
    float inner=min(d,${(WRIST - SHOULDER).toFixed(2)}),outer=d-inner,a=aWings.x,b=a+aWings.y;
    return vec3(sign(p.x)*(${SHOULDER.toFixed(2)}+inner*cos(a)+outer*cos(b)),
      p.y+inner*sin(a)+outer*sin(b),p.z-outer*max(-aWings.y,0.)*.45);
  }
  vec3 bendNormal(vec3 n,vec3 p){
    float d=abs(p.x)-${SHOULDER.toFixed(2)};
    if(d<=0.||p.z>.6) return n;
    float a=sign(p.x)*(aWings.x+(d>${(WRIST - SHOULDER).toFixed(2)}?aWings.y:0.)),c=cos(a),s=sin(a);
    return vec3(n.x*c-n.y*s,n.x*s+n.y*c,n.z);
  }`;

/** All the gulls, drawn together in one go so they cost a phone almost nothing. */
export function createBirds() {
  const shape = makeShape();
  const wings = new T.InstancedBufferAttribute(new Float32Array(BIRDS.length * 2), 2);
  wings.setUsage(T.DynamicDrawUsage);
  shape.setAttribute('aWings', wings);
  const material = new T.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND}`)
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nobjectNormal=bendNormal(objectNormal,position);',
      )
      .replace('#include <begin_vertex>', 'vec3 transformed=bendWing(position);');
  };
  const flock = new T.InstancedMesh(shape, material, BIRDS.length);
  flock.instanceMatrix.setUsage(T.DynamicDrawUsage);
  flock.frustumCulled = false;

  const stand = new T.Object3D();
  stand.rotation.order = 'YXZ';

  /** `out` runs from 0, all gone for the night or a storm, to 1, all flying. */
  function update(time, places, eye, out) {
    flock.visible = out > 0.01;
    if (!flock.visible) return;
    BIRDS.forEach((bird, i) => {
      const now = flyBird(bird, time, places);
      stand.position.set(now.x, now.y + (1 - out) * 20, now.z);
      stand.rotation.set(now.pitch, now.heading, now.lean);
      stand.scale.setScalar(bird.size * out * sizeFrom(eye.distanceTo(stand.position)));
      stand.updateMatrix();
      flock.setMatrixAt(i, stand.matrix);
      wings.setXY(i, now.shoulder, now.wrist);
    });
    flock.instanceMatrix.needsUpdate = wings.needsUpdate = true;
  }

  return { flock, update };
}
