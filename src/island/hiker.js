import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { GLSL_NOISE, noiseUniform } from './finish.js';

/**
 * Cloth, skin or fur: its own small texture, light that wraps around soft edges, and a rim of sky
 * light so that whoever wears it stands out from the hill behind.
 */
const FEEL = {
  skin: 'float bumps=0.;vec3 soft=vec3(.30,.10,.06);',
  cloth: `vec3 q=vO*70.;float fade=smoothstep(.5,.1,fwidth(q.y));
    float bumps=(sin(q.x+q.z)*sin(q.y*1.3)*.5)*fade*.07+(vn(vO.xy*vec2(5.,3.)+vO.z*3.)-.5)*.55;vec3 soft=vec3(.08);`,
  fur: `float bumps=((vn(vO.xy*vec2(23.,9.)+vO.z*vec2(17.,13.))-.5)*.16+(vn(vO.xy*vec2(9.,7.)+vO.z*7.)-.5)*.22)*smoothstep(.6,.1,fwidth(vO.y*12.));vec3 soft=vec3(.14,.10,.06);`,
  hard: 'float bumps=0.;vec3 soft=vec3(0.);',
};
function dress(material, feel) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, noiseUniform());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO,vWN,vToEye;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vO=transformed;vToEye=-mvPosition.xyz;vWN=normalize(mat3(modelMatrix)*objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vO,vWN,vToEye;${GLSL_NOISE}`)
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        ${FEEL[feel]}
        vec3 px=dFdx(-vToEye),py=dFdy(-vToEye);float area=dot(px,cross(py,normal));
        if(abs(area)>1e-9)normal=normalize(normal-(dFdx(bumps)*cross(py,normal)+dFdy(bumps)*cross(normal,px))/area*.05);
        diffuseColor.rgb*=1.+bumps*.35;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec3 toEye=normalize(vToEye);
        float rim=pow(1.-max(dot(normal,toEye),0.),3.);
        #if NUM_DIR_LIGHTS>0
          float turned=dot(normal,directionalLights[0].direction);
          reflectedLight.directDiffuse+=diffuseColor.rgb*soft*directionalLights[0].color*.32
            *smoothstep(-.5,.0,turned)*smoothstep(.5,.0,turned);
          float glint=pow(max(dot(normal,normalize(toEye+directionalLights[0].direction)),0.),${feel === 'hard' ? '60.' : '18.'});
          reflectedLight.directSpecular+=directionalLights[0].color*glint*${{ skin: '.045', cloth: '.012', fur: '.03', hard: '.20' }[feel]};
        #endif
        reflectedLight.indirectDiffuse*=.62+.38*smoothstep(-1.,.4,vWN.y);
        reflectedLight.indirectSpecular+=(ambientLightColor*.32+diffuseColor.rgb*.5)*rim*(.6+.4*vWN.y)*.55;`,
      );
  };
  material.customProgramCacheKey = () => `feel-${feel}`;
  return material;
}

export function makeHiker(look) {
  const g = new T.Group();
  const made = [];
  const paint = (c, extra, feel = 'cloth') => {
    const m = dress(new T.MeshLambertMaterial({ color: c, ...extra }), feel);
    made.push(m);
    return m;
  };
  const skin = paint(look.skin, {}, 'skin'),
    top = paint(look.top),
    bottom = paint(look.bottom),
    bag = paint(look.bagColor),
    hat = paint(look.hatColor);
  const shoe = paint(new T.Color(look.bottom).multiplyScalar(0.45)),
    dark = paint('#241d20', {}, 'hard'),
    white = paint('#fffaf2'),
    eyeWhite = paint('#fbf6ee', {}, 'hard'),
    iris = paint('#5a3520', {}, 'hard'),
    shine = new T.MeshBasicMaterial({ color: '#ffffff' }),
    sole = paint('#e9ddc8'),
    metal = paint('#c9a45c', {}, 'hard'),
    trim = paint(new T.Color(look.top).lerp(new T.Color('#fff'), 0.55)),
    strap = paint(new T.Color(look.bagColor).multiplyScalar(0.6));
  made.push(shine);
  const blush = paint(new T.Color(look.skin).lerp(new T.Color('#e2503b'), 0.24), {}, 'skin'),
    lip = paint(
      new T.Color(look.skin).multiplyScalar(0.42).lerp(new T.Color('#7a1f1c'), 0.45),
      {},
      'skin',
    );
  const hair = paint(look.hairColor, { side: T.DoubleSide }, 'fur');
  const add = (to, geometry, material, x = 0, y = 0, z = 0) => {
    const m = new T.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    to.add(m);
    return m;
  };
  const ball = (r, w = 28, h = 20) => new T.SphereGeometry(r, w, h);
  const pill = (r, l) => new T.CapsuleGeometry(r, l, 8, 20);
  /** A soft tube through a few points, thicker or thinner along the way. */
  const limb = (points, sizes) => {
    const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
    const tube = new T.TubeGeometry(path, 26, 1, 18, false),
      p = tube.attributes.position,
      ring = new T.Vector3();
    for (let i = 0; i <= 26; i++) {
      const at = (i / 26) * (sizes.length - 1),
        k = Math.min(sizes.length - 2, Math.floor(at)),
        size = sizes[k] + (sizes[k + 1] - sizes[k]) * (at - k) ** 2 * (3 - 2 * (at - k));
      path.getPointAt(i / 26, ring);
      for (let j = 0; j <= 18; j++) {
        const n = i * 19 + j;
        p.setXYZ(
          n,
          ring.x + (p.getX(n) - ring.x) * size,
          ring.y + (p.getY(n) - ring.y) * size,
          ring.z + (p.getZ(n) - ring.z) * size,
        );
      }
    }
    tube.computeVertexNormals();
    return tube;
  };
  const TAU = Math.PI * 2;
  const isTee = look.outfit === 'tee',
    isDress = look.outfit === 'dress';

  const body = new T.Group();
  g.add(body);
  const legs = [-0.2, 0.2].map((x) => {
    const l = new T.Group();
    l.position.set(x, 1.08, 0);
    g.add(l);
    if (isTee || isDress) {
      add(l, pill(0.115, 0.66), skin, 0, -0.45, 0);
      if (isTee) add(l, new T.CylinderGeometry(0.2, 0.21, 0.46, 14), bottom, 0, -0.16, 0);
      add(l, new T.CylinderGeometry(0.135, 0.13, 0.2, 12), white, 0, -0.76, 0);
    } else {
      // Trousers that crease at the knee and bunch up over the boots.
      add(
        l,
        limb(
          [
            [0, 0.06, 0],
            [0, -0.2, 0.01],
            [0, -0.42, 0.035],
            [0, -0.6, 0.0],
            [0, -0.8, 0],
          ],
          [0.2, 0.2, 0.175, 0.185, 0.16, 0.175, 0.165, 0.185, 0.17],
        ),
        bottom,
      );
      add(l, new T.TorusGeometry(0.165, 0.028, 8, 22).rotateX(Math.PI / 2), bottom, 0, -0.79, 0);
    }
    // Hiking boots, with a thick sole, a padded collar and laces.
    const boot = add(l, pill(0.15, 0.2), shoe, 0, -0.93, 0.08);
    boot.rotation.x = Math.PI / 2;
    boot.scale.set(1.06, 1, 0.92);
    add(l, new T.CylinderGeometry(0.15, 0.155, 0.2, 18), shoe, 0, -0.86, 0);
    const under = add(l, pill(0.165, 0.2), sole, 0, -1.035, 0.08);
    under.rotation.x = Math.PI / 2;
    under.scale.set(1.04, 1.02, 0.3);
    for (const [y, z] of [
      [-0.8, 0.152],
      [-0.835, 0.185],
      [-0.85, 0.225],
    ]) {
      const lace = add(l, pill(0.012, 0.1), trim, 0, y, z);
      lace.rotation.z = Math.PI / 2;
    }
    return l;
  });
  // Torso, tapered a little at the waist.
  const shape = [
    [0, 0],
    [0.36, 0.02],
    [0.39, 0.2],
    [0.36, 0.5],
    [0.42, 0.85],
    [0.4, 1.02],
    [0.26, 1.15],
    [0, 1.18],
  ].map(([x, y]) => new T.Vector2(x, y));
  const outline = new T.SplineCurve(shape).getPoints(36);
  /** How far out the chest is at a height. */
  const chest = (y) => {
    const i = Math.max(
      1,
      outline.findIndex((p) => p.y >= y),
    );
    const [a, b] = [outline[i - 1], outline[i]];
    return a.x + ((b.x - a.x) * (y - a.y)) / Math.max(1e-6, b.y - a.y);
  };
  const torso = add(body, new T.LatheGeometry(outline, 40), top, 0, 1.02, 0);
  torso.scale.z = 0.78;
  if (isDress) {
    const s = add(
      body,
      new T.LatheGeometry(
        [
          [0.34, 0.62],
          [0.5, 0.35],
          [0.66, -0.02],
          [0.7, -0.22],
          [0.62, -0.2],
        ].map(([x, y]) => new T.Vector2(x, y)),
        24,
      ),
      paint(look.top, { side: T.DoubleSide }),
      0,
      1,
      0,
    );
    s.scale.z = 0.86;
    add(
      body,
      new T.TorusGeometry(0.36, 0.045, 8, 24).rotateX(Math.PI / 2),
      trim,
      0,
      1.55,
      0,
    ).scale.z = 0.8;
  } else add(body, new T.CylinderGeometry(0.375, 0.37, 0.16, 20), bottom, 0, 1.09, 0).scale.z = 0.8;
  if (look.outfit === 'jacket') {
    // A zip that follows the chest, a stand-up collar, a hem and two pockets.
    const front = (y) => 0.78 * chest(y) + 0.008;
    const zip = [0.12, 0.35, 0.6, 0.85, 1.0].map((y) => [0, 1.02 + y, front(y)]);
    add(body, limb(zip, [0.014, 0.014]), trim);
    add(body, ball(0.026), metal, 0, 1.98, front(0.96) + 0.012);
    const collar = add(
      body,
      new T.LatheGeometry(
        [
          [0.235, -0.09],
          [0.275, -0.02],
          [0.265, 0.1],
          [0.235, 0.12],
          [0.215, 0.08],
          [0.205, -0.02],
        ].map(([x, y]) => new T.Vector2(x, y)),
        30,
      ),
      trim,
      0,
      2.17,
      0,
    );
    collar.rotation.x = 0.1;
    add(
      body,
      new T.TorusGeometry(0.385, 0.05, 10, 34).rotateX(Math.PI / 2),
      top,
      0,
      1.13,
      0,
    ).scale.z = 0.79;
    for (const x of [-1, 1]) {
      const y = 0.36,
        r = chest(y),
        a = x * 0.62;
      const flap = add(
        body,
        new T.CapsuleGeometry(0.022, 0.15, 6, 12).rotateZ(Math.PI / 2 - x * 0.25),
        trim,
        Math.sin(a) * r,
        1.02 + y,
        Math.cos(a) * r * 0.78 + 0.006,
      );
      flap.rotation.y = a * 1.1;
    }
  }
  const arms = [-1, 1].map((side) => {
    const a = new T.Group();
    a.position.set(side * 0.43, 2, 0);
    a.rotation.z = side * 0.16;
    body.add(a);
    if (look.outfit === 'jacket') {
      add(
        a,
        limb(
          [
            [side * -0.03, 0.06, 0],
            [0, -0.12, 0],
            [side * 0.02, -0.4, 0.0],
            [side * 0.01, -0.72, 0.06],
          ],
          [0.12, 0.175, 0.16, 0.15, 0.132, 0.142, 0.125, 0.13],
        ),
        top,
      );
      add(a, ball(0.15), top, side * -0.03, 0.02, 0);
      add(a, new T.CylinderGeometry(0.135, 0.13, 0.09, 20), trim, side * 0.01, -0.73, 0.06);
    } else {
      add(a, pill(0.15, 0.16), top, 0, -0.1, 0);
      add(
        a,
        limb(
          [
            [0, -0.05, 0],
            [side * 0.02, -0.4, 0],
            [side * 0.01, -0.78, 0.06],
          ],
          [0.11, 0.105, 0.092, 0.1, 0.075],
        ),
        skin,
      );
    }
    // A palm, four fingers curled in, and a thumb.
    const hand = new T.Group();
    hand.position.set(side * 0.01, -0.85, 0.07);
    hand.rotation.set(-0.15, side * -0.35, 0);
    a.add(hand);
    add(hand, ball(0.1), skin).scale.set(0.72, 1, 1);
    for (let k = 0; k < 4; k++) {
      const z = 0.066 - k * 0.044;
      const finger = add(
        hand,
        pill(0.028, 0.075),
        skin,
        side * -0.012,
        -0.11 + Math.abs(k - 1.4) * 0.012,
        z,
      );
      finger.rotation.set(-z * 1.2, 0, side * -0.3);
    }
    const thumb = add(hand, pill(0.03, 0.065), skin, side * -0.03, -0.045, 0.1);
    thumb.rotation.set(-0.6, 0, side * -0.25);
    return a;
  });

  // Head
  const head = new T.Group();
  head.position.y = 2.7;
  body.add(head);
  add(body, new T.CylinderGeometry(0.13, 0.15, 0.25, 12), skin, 0, 2.22, 0);
  add(head, ball(0.48, 28, 20), skin).scale.set(0.96, 1, 0.94);
  for (const x of [-1, 1]) {
    add(head, ball(0.105), skin, x * 0.465, -0.03, 0).scale.set(0.5, 1, 0.75);
    add(head, ball(0.06), blush, x * 0.492, -0.03, 0.02).scale.set(0.42, 1, 0.75);
    if (look.glasses !== 'shades') {
      const eye = new T.Group();
      eye.position.set(x * 0.172, 0.035, 0.375);
      eye.rotation.y = x * 0.2;
      head.add(eye);
      add(eye, ball(0.092), eyeWhite).scale.set(0.95, 1.12, 0.72);
      add(eye, ball(0.058), iris, x * -0.012, 0, 0.034).scale.set(1, 1.08, 0.62);
      add(eye, ball(0.036), dark, x * -0.012, 0, 0.05).scale.set(1, 1.08, 0.62);
      add(eye, ball(0.0135, 10, 8), shine, 0.014, 0.027, 0.07);
      const lid = add(eye, new T.SphereGeometry(0.099, 26, 12, 0, TAU, 0, Math.PI * 0.33), skin);
      lid.scale.set(0.99, 1.13, 0.8);
      lid.rotation.x = -0.05;
      const lash = add(
        eye,
        new T.TorusGeometry(0.093, 0.0085, 6, 24, Math.PI * 0.86).rotateZ(Math.PI * 0.07),
        dark,
        0,
        0.022,
        0.024,
      );
      lash.rotation.x = -0.4;
    }
    const brow = add(head, pill(0.021, 0.105), hair, x * 0.175, 0.205, 0.418);
    brow.rotation.z = Math.PI / 2 - x * 0.12;
    add(head, ball(0.1), blush, x * 0.262, -0.12, 0.335).scale.set(1, 0.72, 0.3);
    if (look.glasses !== 'none') {
      const isRound = look.glasses === 'round';
      add(
        head,
        isRound ? new T.TorusGeometry(0.115, 0.017, 8, 24) : ball(0.13, 16, 10),
        dark,
        x * 0.17,
        0.03,
        0.455,
      ).scale.set(1, isRound ? 1 : 0.8, isRound ? 1 : 0.35);
      const arm = add(head, new T.BoxGeometry(0.02, 0.025, 0.42), dark, x * 0.375, 0.05, 0.25);
      arm.rotation.y = x * -0.42;
    }
  }
  if (look.glasses !== 'none') add(head, new T.BoxGeometry(0.12, 0.022, 0.02), dark, 0, 0.05, 0.47);
  add(head, ball(0.06), skin, 0, -0.055, 0.455).scale.set(1, 0.86, 0.9);
  add(head, ball(0.045), blush, 0, -0.058, 0.475).scale.set(1, 0.8, 0.8);
  add(
    head,
    new T.TorusGeometry(0.11, 0.0135, 8, 24, Math.PI * 0.86).rotateZ(Math.PI * 1.07),
    look.beard === 'none' ? lip : white,
    0,
    -0.155,
    look.beard === 'none' ? 0.425 : 0.46,
  ).rotation.x = 0.28;
  if (look.beard !== 'none') {
    const isFull = look.beard === 'full';
    // The lower front of the head, worn a little larger. Phi π/2 faces forward.
    const b = add(
      head,
      new T.SphereGeometry(
        isFull ? 0.525 : 0.495,
        24,
        12,
        -0.12,
        Math.PI + 0.24,
        Math.PI * 0.56,
        Math.PI * 0.44,
      ),
      hair,
    );
    b.rotation.x = 0.3;
    b.scale.set(0.98, isFull ? 1.18 : 1.02, isFull ? 1 : 0.95);
    if (isFull) {
      const m = add(head, pill(0.045, 0.22), hair, 0, -0.115, 0.47);
      m.rotation.z = Math.PI / 2;
    }
  }

  const covered = look.hat !== 'none',
    style = look.hair;
  if (style !== 'bald') {
    const cap = add(
      head,
      new T.SphereGeometry(0.515, 28, 14, 0, TAU, 0, Math.PI * 0.53),
      hair,
      0,
      0.02,
      -0.025,
    );
    cap.rotation.x = -0.5;
    if (!covered && style !== 'curly') {
      const f = add(head, ball(0.2, 14, 10), hair, 0.15, 0.36, 0.26);
      f.scale.set(1.35, 0.62, 0.75);
      f.rotation.z = -0.35;
    }
    if (style === 'long') {
      const b = add(head, pill(0.36, 0.55), hair, 0, -0.32, -0.21);
      b.scale.set(1.18, 1, 0.55);
      for (const x of [-1, 1]) add(head, pill(0.11, 0.55), hair, x * 0.43, -0.25, -0.04);
    }
    if (style === 'ponytail') {
      add(head, new T.TorusGeometry(0.09, 0.04, 8, 14), top, 0, 0.12, -0.55);
      const p = add(head, pill(0.15, 0.55), hair, 0, -0.22, -0.68);
      p.rotation.x = 0.25;
    }
    if (style === 'bun')
      add(head, ball(0.22, 16, 12), hair, 0, covered ? 0 : 0.42, covered ? -0.58 : -0.34);
    if (style === 'curly')
      for (let i = 0; i < 46; i++) {
        const u = (i + 0.5) / 46,
          y = 1 - u * 1.35,
          r = Math.sqrt(Math.max(0, 1 - y * y)),
          a = i * 2.39996,
          x = Math.cos(a) * r,
          z = Math.sin(a) * r;
        if ((z > 0.35 && y < 0.5) || (covered && y > 0.25)) continue;
        add(head, ball(0.155, 9, 7), hair, x * 0.47, y * 0.47 + 0.03, z * 0.45 - 0.03);
      }
  }
  if (look.hat === 'sun') {
    const h = new T.Group();
    h.position.set(0, 0.24, -0.03);
    h.rotation.x = -0.12;
    head.add(h);
    add(
      h,
      new T.LatheGeometry(
        [
          [0.47, 0.04],
          [0.7, 0],
          [0.88, -0.05],
          [0.9, -0.03],
          [0.7, 0.05],
          [0.49, 0.1],
          [0.45, 0.32],
          [0.32, 0.42],
          [0, 0.44],
        ].map(([x, y]) => new T.Vector2(x, y)),
        30,
      ),
      paint(look.hatColor, { side: T.DoubleSide }),
    );
    add(h, new T.CylinderGeometry(0.485, 0.505, 0.1, 28, 1, true), white, 0, 0.14, 0);
  }
  if (look.hat === 'cap') {
    add(head, new T.SphereGeometry(0.545, 26, 12, 0, TAU, 0, Math.PI * 0.46), hat, 0, 0.07, -0.02);
    const v = add(
      head,
      new T.CylinderGeometry(0.36, 0.36, 0.045, 24, 1, false, -Math.PI / 2, Math.PI),
      hat,
      0,
      0.145,
      0.44,
    );
    v.rotation.x = 0.12;
    add(head, ball(0.05, 8, 6), white, 0, 0.62, -0.02);
  }
  if (look.hat === 'beanie') {
    add(
      head,
      new T.SphereGeometry(0.55, 26, 12, 0, TAU, 0, Math.PI * 0.44),
      hat,
      0,
      0.09,
      -0.03,
    ).scale.y = 1.12;
    add(head, new T.TorusGeometry(0.505, 0.085, 10, 28).rotateX(Math.PI / 2), hat, 0, 0.2, -0.03);
    add(head, ball(0.15, 12, 10), white, 0, 0.78, -0.03);
  }

  if (look.bag === 'pack') {
    const p = add(body, pill(0.3, 0.45), bag, 0, 1.68, -0.46);
    p.scale.set(1.12, 1, 0.68);
    add(body, pill(0.19, 0.2), strap, 0, 1.48, -0.68).scale.z = 0.55;
    const roll = add(body, pill(0.13, 0.5), trim, 0, 2.2, -0.44);
    roll.rotation.z = Math.PI / 2;
    for (const x of [-0.24, 0.24]) {
      const s = add(
        body,
        new T.TorusGeometry(0.4, 0.04, 6, 20, Math.PI).rotateY(Math.PI / 2).rotateX(0),
        strap,
        x,
        1.72,
        -0.05,
      );
      s.rotation.x = (Math.PI / 2) * 0;
      s.scale.set(1, 1.02, 0.9);
    }
  }
  if (look.bag === 'guitar') {
    const p = new T.Group();
    p.position.set(0, 1.6, -0.46);
    p.rotation.z = -0.5;
    body.add(p);
    for (const [r, y] of [
      [0.36, -0.28],
      [0.27, 0.16],
    ])
      add(p, new T.CylinderGeometry(r, r, 0.2, 24).rotateX(Math.PI / 2), bag, 0, y, 0);
    add(p, new T.CylinderGeometry(0.1, 0.1, 0.03, 16).rotateX(Math.PI / 2), dark, 0, 0, -0.11);
    add(p, new T.BoxGeometry(0.1, 0.95, 0.07), strap, 0, 0.8, 0);
    add(p, new T.BoxGeometry(0.17, 0.22, 0.08), strap, 0, 1.32, 0);
    const s = add(
      body,
      new T.TorusGeometry(0.42, 0.04, 6, 36).rotateX(Math.PI / 2),
      strap,
      0,
      1.68,
      0,
    );
    s.rotation.z = 0.75;
    s.scale.set(1.35, 1, 0.84);
  }
  const base = new T.Color(look.hairColor),
    grey = new T.Color('#e2e2e0');
  return {
    group: g,
    body,
    legs,
    arms,
    head,
    wave: 0,
    setAge(age) {
      hair.color
        .copy(base)
        .lerp(grey, look.greys === 'yes' ? Math.min(1, Math.max(0, (age - 50) / 24)) * 0.94 : 0);
    },
    dispose() {
      g.traverse((o) => o.geometry?.dispose());
      made.forEach((m) => m.dispose());
    },
  };
}

export function makePet(kind, color) {
  const g = new T.Group(),
    isDog = kind === 'dog',
    made = [];
  const paint = (c, feel = 'fur') => {
    const m = dress(new T.MeshLambertMaterial({ color: c }), feel);
    made.push(m);
    return m;
  };
  const fur = paint(color),
    pale = paint(new T.Color(color).lerp(new T.Color('#fff'), 0.6)),
    ink = paint('#201b1d', 'hard'),
    red = paint('#e2502b', 'cloth'),
    gold = paint('#d9a94e', 'hard'),
    shine = new T.MeshBasicMaterial({ color: '#ffffff' });
  made.push(shine);
  const add = (to, geo, m, x, y, z) => {
    const o = new T.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    to.add(o);
    return o;
  };
  const pill = (r, l) => new T.CapsuleGeometry(r, l, 8, 20),
    ball = (r) => new T.SphereGeometry(r, 24, 18);
  /** Rounds that run into one another, from tail to neck. */
  const frame = (list) => {
    const line = new T.SplineCurve(list.map(([z, r]) => new T.Vector2(r, z))).getPoints(30);
    return new T.LatheGeometry(
      line.map((p) => new T.Vector2(Math.max(0, p.x), p.y)),
      26,
    ).rotateX(Math.PI / 2);
  };
  const plump = isDog ? 1 : 0.86;
  add(
    g,
    frame([
      [-0.56, 0],
      [-0.5, 0.15 * plump],
      [-0.34, 0.225 * plump],
      [-0.05, 0.205 * plump],
      [0.24, 0.262 * plump],
      [0.45, 0.19 * plump],
      [0.53, 0],
    ]),
    fur,
    0,
    0.69,
    0,
  );
  // The neck, a pale chest, and round haunches.
  add(g, pill(0.15 * plump, 0.26), fur, 0, 0.88, 0.42).rotation.x = 0.55;
  add(g, ball(0.2 * plump), pale, 0, 0.7, 0.365).scale.set(0.85, 1.1, 0.8);
  for (const x of [-1, 1]) {
    add(g, ball(0.17), fur, x * 0.1, 0.6, -0.33).scale.set(0.72, 1.12, 1.05);
    add(g, ball(0.14), fur, x * 0.12, 0.62, 0.3).scale.set(0.7, 1.2, 0.95);
  }
  const legs = [
    [-0.14, 0.32],
    [0.14, 0.32],
    [-0.14, -0.32],
    [0.14, -0.32],
  ].map(([x, z]) => {
    const l = new T.Group();
    l.position.set(x, 0.56, z);
    add(l, new T.CylinderGeometry(0.095, 0.058, 0.4, 18), fur, 0, -0.2, 0);
    add(l, pill(0.06, 0.05), pale, 0, -0.43, 0.005);
    add(l, ball(0.085), pale, 0, -0.485, 0.045).scale.set(0.9, 0.72, 1.2);
    g.add(l);
    return l;
  });
  const head = new T.Group();
  head.position.set(0, 1.08, 0.55);
  g.add(head);
  add(head, ball(0.27), fur, 0, 0, 0);
  add(
    head,
    isDog ? pill(0.115, 0.13).rotateX(Math.PI / 2) : ball(0.11),
    pale,
    0,
    -0.08,
    isDog ? 0.26 : 0.2,
  ).scale.y = 0.86;
  if (isDog) {
    add(head, ball(0.16), pale, 0, 0.09, 0.16).scale.set(0.42, 1.1, 0.85);
    add(head, pill(0.045, 0.05), paint('#d9707a', 'skin'), 0, -0.175, 0.3).rotation.x = 1.1;
  }
  add(head, ball(isDog ? 0.055 : 0.032), ink, 0, isDog ? -0.03 : -0.04, isDog ? 0.44 : 0.31);
  for (const x of [-1, 1]) {
    add(head, ball(0.043), ink, x * 0.112, 0.055, 0.226).scale.z = 0.7;
    add(head, ball(0.011), shine, x * 0.112 + 0.012, 0.074, 0.256);
    if (isDog) {
      const e = add(
        head,
        pill(0.075, 0.18),
        paint(new T.Color(color).multiplyScalar(0.6)),
        x * 0.26,
        -0.02,
        -0.02,
      );
      e.rotation.z = x * 0.25;
      e.scale.z = 0.6;
    } else add(head, new T.ConeGeometry(0.1, 0.2, 4), fur, x * 0.15, 0.27, 0);
  }
  add(g, new T.TorusGeometry(0.19, 0.04, 8, 18), red, 0, 0.9, 0.42).rotation.x = 1.02;
  add(g, ball(0.045), gold, 0, 0.76, 0.6);
  const tail = new T.Group();
  tail.position.set(0, 0.8, -0.5);
  g.add(tail);
  add(
    tail,
    pill(isDog ? 0.07 : 0.05, isDog ? 0.35 : 0.65),
    fur,
    0,
    isDog ? 0.2 : 0.36,
    isDog ? -0.12 : -0.1,
  ).rotation.x = -0.5;
  g.scale.setScalar(isDog ? 1 : 0.8);
  return {
    group: g,
    legs,
    tail,
    head,
    dispose() {
      g.traverse((o) => o.geometry?.dispose());
      made.forEach((m) => m.dispose());
    },
  };
}
