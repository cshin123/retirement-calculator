import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { GLSL_NOISE, noiseUniform } from './finish.js';
import { clamp, noise, seeded, smooth } from './math.js';

/* The small things that grow and lie about on the island: grass, flowers and boulders. */

const SWAY = `transformed.xz+=position.y*vec2(.3,.16)*(vn(root.xz*.09-uTime*vec2(.7,.35))-.35)
  *(1.+.3*sin(uTime*3.+root.x*2.));`;
const EVEN_NORMAL = 'vec3 objectNormal=vec3(0.,1.,0.);';

function buildGeometry(parts) {
  const g = new T.BufferGeometry();
  for (const [name, values] of Object.entries(parts))
    g.setAttribute(name, new T.Float32BufferAttribute(values, 3));
  return g;
}

/** One tuft: thin blades in a clump, each bending over more towards its tip. */
function tuftShape(blades, joints) {
  const position = [],
    color = [];
  const random = seeded(17);
  for (let i = 0; i < blades; i++) {
    const turn = random() * 6.28,
      out = Math.sqrt(random()) * 0.62,
      around = random() * 6.28,
      tall = 0.3 + random() * 0.42,
      bend = 0.12 + random() * 0.3,
      width = 0.032 + random() * 0.02;
    const [c, s] = [Math.cos(turn), Math.sin(turn)],
      [x, z] = [Math.cos(around) * out, Math.sin(around) * out];
    const at = (u, side) => {
      const w = side * width * (1 - u * u);
      const lean = bend * u * u;
      return [x + c * w - s * lean, tall * (u - 0.18 * u * u), z + s * w + c * lean];
    };
    for (let j = 0; j < joints; j++) {
      const a = j / joints,
        b = (j + 1) / joints;
      const corners = [
        [a, -1],
        [a, 1],
        [b, -1],
        [b, -1],
        [a, 1],
        [b, 1],
      ];
      // The tip comes to a point, so it needs only half as much.
      for (const [u, side] of j === joints - 1 ? corners.slice(0, 3) : corners) {
        position.push(...at(u, side));
        color.push(0.5 + 1.1 * u, 0.5 + 1.05 * u, 0.55 + 0.6 * u);
      }
    }
  }
  return buildGeometry({ position, color });
}

/** Tufts of grass that sway. They thin out by themselves where it's steep, high or sandy. */
export function createGrass({ time, isSmall, spots }) {
  const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, noiseUniform(), { uTime: time });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;${GLSL_NOISE}`)
      .replace(
        '#include <begin_vertex>',
        // The same greens as the ground it stands on.
        `#include <begin_vertex>
        vec3 root=instanceMatrix[3].xyz;${SWAY}
        float n1=vn(root.xz*.16+root.y*.05),n4=vn(root.xz*.045+9.),n2=vn(root.xz*.6+vec2(root.y*.3));
        vec3 blade=mix(vec3(.048,.10,.024),vec3(.14,.19,.038),smoothstep(.25,.8,n1*.55+n4*.5));
        blade=mix(blade,vec3(.27,.225,.075),smoothstep(.6,.95,n2*.45+n4*.65)*.6);
        vColor*=mix(blade,vec3(.115,.125,.06),smoothstep(12.,26.,root.y)*.7);`,
      )
      .replace('#include <beginnormal_vertex>', EVEN_NORMAL);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      'vec3 normal=normalize(vNormal);',
    );
  };
  const mesh = new T.InstancedMesh(
    isSmall ? tuftShape(7, 2) : tuftShape(14, 3),
    material,
    isSmall ? 9000 : 20000,
  );
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const places = Array.from({ length: mesh.count }, () => ({
    ...spots(seededSpot),
    turn: seededSpot() * 6.28,
    size: 0.7 + seededSpot() * 0.75,
  }));
  const matrix = new T.Matrix4();
  return {
    mesh,
    /** From far away there's no telling half of it apart, so only half is drawn. */
    thin: (isFar) => {
      mesh.count = isFar ? places.length >> 1 : places.length;
    },
    /**
     * @param {(x: number, z: number) => number} heightAt
     * @param {(x: number, z: number) => number} isClear From 0, nothing grows here, to 1.
     * @param {number|null} [third] Plants only every third tuft, starting from this one.
     */
    plant(heightAt, isClear, third = null) {
      for (let i = third ?? 0; i < places.length; i += third === null ? 1 : 3) {
        const { x, z, turn, size } = places[i];
        const y = heightAt(x, z);
        const dx = heightAt(x + 0.8, z) - heightAt(x - 0.8, z),
          dz = heightAt(x, z + 0.8) - heightAt(x, z - 0.8);
        const steep = Math.abs(dx) + Math.abs(dz);
        const s =
          size * smooth(2.4, 3.4, y) * smooth(26, 19, y) * smooth(2, 1.2, steep) * isClear(x, z) ||
          0;
        const c = Math.cos(turn) * s,
          n = Math.sin(turn) * s,
          [sx, sz] = [dx / 1.6, dz / 1.6];
        // Each tuft leans with the ground, so none of it floats.
        matrix.set(
          c,
          0,
          n,
          x,
          c * sx - n * sz,
          s,
          n * sx + c * sz,
          y - 0.05,
          -n,
          0,
          c,
          z,
          0,
          0,
          0,
          1,
        );
        mesh.setMatrixAt(i, matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
const seededSpot = seeded(23);

/** A few wild flowers on their stems. The petals take each clump's own color. */
export function flowerShape() {
  const position = [],
    color = [],
    random = seeded(31);
  const add = (points, paint) => {
    for (const p of points) {
      position.push(...p);
      color.push(...paint);
    }
  };
  const STEM = [-0.07, -0.16, -0.035], // below nothing means its own color, not the clump's
    HEART = [-0.75, -0.42, -0.06];
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + random(),
      r = 0.08 + random() * 0.34,
      h = 0.42 + random() * 0.4,
      size = 0.085 + random() * 0.045;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r],
      [tx, tz] = [x * 1.35, z * 1.35 + 0.05];
    add(
      [
        [x - 0.012, 0, z],
        [x + 0.012, 0, z],
        [tx, h, tz],
      ],
      STEM,
    );
    for (let k = 0; k < 6; k++) {
      const p = (k / 6) * 6.28 + a,
        at = (turn, far, up) => [
          tx + Math.cos(p + turn) * far,
          h + up,
          tz + Math.sin(p + turn) * far + up * 0.5,
        ];
      const tone = [0.85 + random() * 0.3, 0.85 + random() * 0.3, 0.9];
      add(
        [[tx, h, tz], at(-0.42, size, 0.02), at(0, size * 1.35, 0.045)].concat([
          [tx, h, tz],
          at(0, size * 1.35, 0.045),
          at(0.42, size, 0.02),
        ]),
        tone,
      );
      add([[tx, h + 0.03, tz], at(0, 0.035, 0.022), at(1.05, 0.035, 0.022)], HEART);
    }
  }
  return buildGeometry({ position, color });
}

export function flowerPaint(time) {
  const material = new T.MeshLambertMaterial({ side: T.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, noiseUniform(), { uTime: time });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute vec3 color;uniform float uTime;${GLSL_NOISE}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 root=instanceMatrix[3].xyz;${SWAY}
        vColor=color.r<0.?-color:instanceColor*color;`,
      )
      .replace('#include <beginnormal_vertex>', EVEN_NORMAL);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      'vec3 normal=normalize(vNormal);',
    );
  };
  return material;
}

/** A boulder with flat broken faces and worn corners. */
export function boulderShape(isSmall) {
  const g = new T.IcosahedronGeometry(1, isSmall ? 2 : 4),
    p = g.attributes.position,
    random = seeded(12);
  // Slices off a ball leave flat sides that meet at an angle.
  const cuts = Array.from({ length: 15 }, () => {
    const y = random() * 2 - 1,
      a = random() * 6.28,
      r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r, 0.6 + random() * 0.26];
  });
  const cut = (x, y, z) => {
    let far = 1;
    for (const [a, b, c, d] of cuts) {
      const along = a * x + b * y + c * z;
      if (along > 0) far = Math.min(far, d / along);
    }
    return far;
  };
  const sizeAt = (x, y, z) =>
    cut(x, y, z) * (0.94 + 0.13 * noise(x * 3 + 30, y * 3 + z * 2.4 + 30));
  const normal = new T.Vector3(),
    [a, b, c] = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  const surface = (out, x, y, z) => {
    out.set(x, y, z).normalize();
    return out.multiplyScalar(sizeAt(out.x, out.y, out.z));
  };
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    // The way it faces, from three points close together.
    const side = Math.abs(y) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = b
        .set(...side)
        .cross(a.set(x, y, z))
        .normalize()
        .toArray(),
      v = c
        .set(...u)
        .cross(a)
        .toArray(),
      e = 0.07;
    surface(a, x, y, z);
    surface(b, x + u[0] * e, y + u[1] * e, z + u[2] * e).sub(a);
    surface(c, x + v[0] * e, y + v[1] * e, z + v[2] * e).sub(a);
    normal.crossVectors(b, c).normalize();
    if (normal.dot(a) < 0) normal.negate();
    p.setXYZ(i, a.x, a.y, a.z);
    g.attributes.normal.setXYZ(i, normal.x, normal.y, normal.z);
  }
  return g;
}

/** Boulders of the same stone as the cliffs, with moss on top and a wet foot by the sea. */
export function boulderPaint(photos) {
  const material = new T.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, noiseUniform(), {
      tCliff: { value: photos.cliff },
      tRock: { value: photos.rock },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vR,vRN;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        mat3 turned=mat3(instanceMatrix);vR=(instanceMatrix*vec4(transformed,1.)).xyz;
        vRN=normalize(turned*(normal/vec3(dot(turned[0],turned[0]),dot(turned[1],turned[1]),dot(turned[2],turned[2]))));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vR,vRN;uniform sampler2D tCliff,tRock;vec3 rN;${GLSL_NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 n=normalize(vRN),w=pow(abs(n),vec3(4.));w/=w.x+w.y+w.z;
        vec4 a=texture2D(tCliff,vR.zy*.21),b=texture2D(tCliff,vR.xz*.21+.3),c=texture2D(tCliff,vR.xy*.21+.6);
        float high=a.z*w.x+b.z*w.y+c.z*w.z;
        vec3 photo=(texture2D(tRock,vR.zy*.3).rgb*w.x+texture2D(tRock,vR.xz*.3).rgb*w.y+texture2D(tRock,vR.xy*.3).rgb*w.z)*2.;
        diffuseColor.rgb*=photo*(.5+.9*high);
        float n1=vn(vR.xz*1.7+vR.y),up=n.y+(n1-.5)*.7+(high-.5)*.5;
        float moss=smoothstep(.62,1.05,up)*smoothstep(2.,3.6,vR.y)*smoothstep(24.,14.,vR.y);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.075,.10,.028)*(.6+.8*high),moss*.85);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.82,.88),smoothstep(.45,.75,up)*smoothstep(26.,31.,vR.y));
        diffuseColor.rgb*=mix(vec3(.34,.35,.33),vec3(1.),smoothstep(.35,1.1,vR.y+(n1-.5)*.5));
        rN=normalize(n+(vec3(0.,a.y*2.-1.,a.x*2.-1.)*w.x+vec3(b.x*2.-1.,0.,b.y*2.-1.)*w.y+vec3(c.xy*2.-1.,0.)*w.z)*.7*(1.-moss));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal=normalize((viewMatrix*vec4(rN,0.)).xyz);',
      );
  };
  return material;
}

/** How a boulder lies at a spot: how big, and how deep it has sunk in. Nothing on the cliffs. */
export function boulderAt(heightAt, { x, z, size }) {
  const y = heightAt(x, z),
    steep =
      Math.hypot(heightAt(x + 1, z) - heightAt(x - 1, z), heightAt(x, z + 1) - heightAt(x, z - 1)) /
      2;
  const s =
    (0.25 + size ** 3 * 1.35) * smooth(0.1, 0.9, y) * smooth(1.15, 0.7, steep) * smooth(34, 26, y);
  return { y: y - s * (0.12 + 0.3 * clamp(steep, 0, 1)), s };
}
