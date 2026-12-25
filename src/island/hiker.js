import * as T from '../../vendor/three-0.160.0/three.module.min.js';

export function makeHiker(look) {
  const g = new T.Group();
  const made = [];
  const paint = (c, extra) => {
    const m = new T.MeshLambertMaterial({ color: c, ...extra });
    made.push(m);
    return m;
  };
  const skin = paint(look.skin),
    top = paint(look.top),
    bottom = paint(look.bottom),
    bag = paint(look.bagColor),
    hat = paint(look.hatColor);
  const shoe = paint(new T.Color(look.bottom).multiplyScalar(0.45)),
    dark = paint('#241d20'),
    white = paint('#fffaf2'),
    trim = paint(new T.Color(look.top).lerp(new T.Color('#fff'), 0.55)),
    strap = paint(new T.Color(look.bagColor).multiplyScalar(0.6));
  const blush = paint(new T.Color(look.skin).lerp(new T.Color('#e2503b'), 0.35));
  const hair = paint(look.hairColor, { side: T.DoubleSide });
  const add = (to, geometry, material, x = 0, y = 0, z = 0) => {
    const m = new T.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    to.add(m);
    return m;
  };
  const ball = (r, w = 20, h = 14) => new T.SphereGeometry(r, w, h);
  const pill = (r, l) => new T.CapsuleGeometry(r, l, 5, 12);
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
    } else add(l, pill(0.165, 0.62), bottom, 0, -0.4, 0);
    const s = add(l, pill(0.145, 0.2), shoe, 0, -0.93, 0.08);
    s.rotation.x = Math.PI / 2;
    s.scale.set(1.05, 1, 0.9);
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
  const torso = add(
    body,
    new T.LatheGeometry(new T.SplineCurve(shape).getPoints(18), 22),
    top,
    0,
    1.02,
    0,
  );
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
    add(body, new T.BoxGeometry(0.05, 0.9, 0.03), trim, 0, 1.6, 0.318);
    add(body, new T.TorusGeometry(0.22, 0.075, 8, 20).rotateX(Math.PI / 2), trim, 0, 2.17, 0);
    for (const x of [-0.2, 0.2])
      add(body, new T.BoxGeometry(0.17, 0.045, 0.04), trim, x, 1.42, 0.28).rotation.y = x;
  }
  const arms = [-1, 1].map((side) => {
    const a = new T.Group();
    a.position.set(side * 0.43, 2, 0);
    a.rotation.z = side * 0.16;
    body.add(a);
    if (look.outfit === 'jacket') {
      add(a, pill(0.125, 0.62), top, 0, -0.36, 0);
      add(a, new T.CylinderGeometry(0.135, 0.135, 0.09, 12), trim, 0, -0.74, 0);
    } else {
      add(a, pill(0.15, 0.16), top, 0, -0.1, 0);
      add(a, pill(0.095, 0.62), skin, 0, -0.4, 0);
    }
    add(a, ball(0.135, 14, 10), skin, 0, -0.86, 0.01);
    return a;
  });

  // Head
  const head = new T.Group();
  head.position.y = 2.7;
  body.add(head);
  add(body, new T.CylinderGeometry(0.13, 0.15, 0.25, 12), skin, 0, 2.22, 0);
  add(head, ball(0.48, 28, 20), skin).scale.set(0.96, 1, 0.94);
  for (const x of [-1, 1]) {
    add(head, ball(0.1, 10, 8), skin, x * 0.46, -0.04, 0).scale.x = 0.6;
    if (look.glasses !== 'shades') {
      add(head, ball(0.062, 12, 10), dark, x * 0.17, 0.03, 0.42).scale.set(0.9, 1.25, 0.5);
      add(head, ball(0.02, 8, 6), white, x * 0.17 + 0.02, 0.065, 0.452);
    }
    const brow = add(head, pill(0.02, 0.1), hair, x * 0.17, 0.18, 0.41);
    brow.rotation.z = Math.PI / 2 - x * 0.12;
    add(head, ball(0.07, 10, 8), blush, x * 0.28, -0.11, 0.345).scale.set(1, 0.65, 0.4);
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
  add(head, ball(0.055, 12, 8), blush, 0, -0.05, 0.46).scale.set(1, 0.85, 0.8);
  add(
    head,
    new T.TorusGeometry(0.11, 0.019, 8, 16, Math.PI).rotateZ(Math.PI),
    look.beard === 'none' ? dark : white,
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
  const paint = (c) => {
    const m = new T.MeshLambertMaterial({ color: c });
    made.push(m);
    return m;
  };
  const fur = paint(color),
    pale = paint(new T.Color(color).lerp(new T.Color('#fff'), 0.6)),
    ink = paint('#201b1d'),
    red = paint('#e2502b');
  const add = (to, geo, m, x, y, z) => {
    const o = new T.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    to.add(o);
    return o;
  };
  const pill = (r, l) => new T.CapsuleGeometry(r, l, 5, 12),
    ball = (r) => new T.SphereGeometry(r, 16, 12);
  add(g, pill(isDog ? 0.24 : 0.2, 0.62).rotateX(Math.PI / 2), fur, 0, 0.68, 0);
  add(g, ball(0.2), pale, 0, 0.64, 0.34);
  const legs = [
    [-0.14, 0.32],
    [0.14, 0.32],
    [-0.14, -0.32],
    [0.14, -0.32],
  ].map(([x, z]) => {
    const l = new T.Group();
    l.position.set(x, 0.56, z);
    add(l, pill(0.07, 0.36), fur, 0, -0.24, 0);
    add(l, ball(0.085), pale, 0, -0.47, 0.03);
    g.add(l);
    return l;
  });
  const head = new T.Group();
  head.position.set(0, 1.08, 0.55);
  g.add(head);
  add(head, ball(0.27), fur, 0, 0, 0);
  add(
    head,
    isDog ? pill(0.12, 0.14).rotateX(Math.PI / 2) : ball(0.11),
    pale,
    0,
    -0.07,
    isDog ? 0.28 : 0.2,
  );
  add(head, ball(isDog ? 0.055 : 0.032), ink, 0, isDog ? -0.03 : -0.04, isDog ? 0.44 : 0.31);
  for (const x of [-1, 1]) {
    add(head, ball(0.036), ink, x * 0.11, 0.06, 0.235);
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
  add(g, new T.TorusGeometry(0.19, 0.04, 8, 18), red, 0, 0.9, 0.42).rotation.x = 0.8;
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
