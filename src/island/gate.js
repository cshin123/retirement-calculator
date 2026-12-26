import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { mix, seeded, smooth } from './math.js';

/* The sea gate at the start of the way in. It stands at sea level, facing +z.

   Its shapes, colors and light were made ahead of time in Blender by the scripts in art/gate. The
   light comes from three places, kept apart so each can change here: the moon, the lanterns, and
   the dawn that waits behind the doors. */

const ASSETS = new URL('../../assets/gate/', import.meta.url);
const LANTERN = new T.Vector3(11.7, 12.6, 6.3);
const DOOR_X = 9;
/** How far the doors swing, in radians. */
const SWING = 1.5;

async function loadTexture(file, { isColor = false, repeats = false, sharp = 4 } = {}) {
  const texture = await new T.TextureLoader().loadAsync(new URL(file, ASSETS).href);
  // The pictures' first row is at the bottom of the shapes.
  texture.flipY = false;
  texture.anisotropy = sharp;
  if (isColor) texture.colorSpace = T.SRGBColorSpace;
  if (repeats) texture.wrapS = texture.wrapT = T.RepeatWrapping;
  return texture;
}

/** Everything the gate and its sea and sky need, or null if any of it is missing. */
export async function loadGate({ isSmall = false } = {}) {
  const sharp = isSmall ? 2 : 8,
    // A phone only sees a little of the cliffs.
    sizeOf = (name) => (isSmall && name === 'cliff' ? '-small' : '');
  try {
    const [about, points, ...textures] = await Promise.all([
      fetch(new URL('shapes.json', ASSETS)).then((r) => r.json()),
      fetch(new URL('shapes.bin', ASSETS)).then((r) => r.arrayBuffer()),
      ...['gate', 'cliff'].flatMap((name) => [
        loadTexture(`${name}-color${sizeOf(name)}.webp`, { sharp }),
        loadTexture(`${name}-light${sizeOf(name)}.jpg`, { sharp }),
        loadTexture(`${name}-bump${sizeOf(name)}.jpg`, { sharp }),
      ]),
      loadTexture('shore.webp'),
      loadTexture('pines.webp'),
    ]);
    const [gateColor, gateLight, gateBump, cliffColor, cliffLight, cliffBump, shore, pines] =
      textures;
    return {
      about,
      points: new Uint16Array(points),
      gate: { color: gateColor, light: gateLight, bump: gateBump },
      cliff: { color: cliffColor, light: cliffLight, bump: cliffBump },
      shore,
      pines,
    };
  } catch (error) {
    console.warn(error);
    return null;
  }
}

/** Joins parts that share a picture and move together. Each one is a grid of points. */
function shapeOf(parts, points) {
  const total = parts.reduce((sum, { across, down }) => sum + across * down, 0);
  const position = new Float32Array(total * 3),
    uv = new Float32Array(total * 2),
    index = [];
  let n = 0;
  for (const { across, down, at, low, high, uv: box } of parts) {
    const first = n;
    for (let j = 0; j < down; j++)
      for (let i = 0; i < across; i++, n++) {
        for (let axis = 0; axis < 3; axis++) {
          const share = points[at + (j * across + i) * 3 + axis] / 65535;
          position[n * 3 + axis] = mix(low[axis], high[axis], share);
        }
        uv[n * 2] = box[0] + (box[2] * i) / (across - 1);
        uv[n * 2 + 1] = box[1] + (box[3] * j) / (down - 1);
        if (i === across - 1 || j === down - 1) continue;
        const a = first + j * across + i,
          c = a + across;
        index.push(a, a + 1, c + 1, a, c + 1, c);
      }
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.BufferAttribute(position, 3));
  shape.setAttribute('uv', new T.BufferAttribute(uv, 2));
  shape.setIndex(index);
  return shape;
}

const HAZE = `
  uniform vec3 uHaze;uniform float uHazePer;
  vec3 inHaze(vec3 c,vec3 world){float far=length(world-cameraPosition);
    return mix(c,uHaze,(1.-exp(-far*uHazePer))*exp(-max(world.y,0.)*.018));}`;

const STONE_VERTEX = `
  uniform float uTurn;varying vec2 vUv;varying vec3 vP,vWorld;
  void main(){vUv=uv;float c=cos(uTurn),s=sin(uTurn);
    vP=vec3(position.x*c+position.z*s,position.y,position.z*c-position.x*s);
    vec4 world=modelMatrix*vec4(position,1.);vWorld=world.xyz;
    gl_Position=projectionMatrix*viewMatrix*world;}`;

const STONE_FRAGMENT = `
  uniform sampler2D tColor,tLight,tBump,tWaves,tRock;
  uniform vec3 uTop,uMoon,uLamp,uDawn,uEye,uLantern,uShift;
  uniform float uTurn,uTime,uFlicker,uOpen,uGrain;
  varying vec2 vUv;varying vec3 vP,vWorld;${HAZE}
  void main(){
    // Seen from under the sea, for the reflection, nothing below the surface counts.
    if(cameraPosition.y<0.&&vWorld.y<-.1)discard;
    vec3 color=pow(texture2D(tColor,vUv).rgb,vec3(2.2))/1.6;
    vec3 light=texture2D(tLight,vUv).rgb;light*=light*uTop;
    vec3 bump=texture2D(tBump,vUv).rgb;
    vec3 at=vP+uShift;
    vec3 n=vec3(bump.xy*2.-1.,0.);n.z=sqrt(max(0.,1.-dot(n.xy,n.xy)));
    float c=cos(uTurn),s=sin(uTurn);n=vec3(n.x*c+n.z*s,n.y,n.z*c-n.x*s);
    if(uGrain>0.){
      vec3 w=abs(n);vec3 rock=mix(texture2D(tRock,at.xy*.085).rgb,texture2D(tRock,at.zy*.085).rgb,smoothstep(.35,.65,w.x/(w.x+w.z+.01)));
      color*=mix(vec3(1.),rock*2.,uGrain);}
    float shine=min(bump.z/.8,1.);
    float window=smoothstep(.88,.97,bump.z);
    // The swell wets the stone as it goes up and down.
    float swell=.55*sin(uTime*.8+at.x*.09)+.3*sin(uTime*1.3+at.x*.21);
    float wet=smoothstep(1.7,.3,at.y-swell*.7+n.x*.3);
    color*=1.-.45*wet;shine=max(shine,wet*.7);
    vec3 lamp=uLamp*uFlicker,dawn=uDawn*uOpen;
    // A door that has swung open has turned away from the lanterns.
    light.rg*=1.-.72*abs(uTurn)/${SWING.toFixed(1)};
    vec3 lit=uMoon*light.r+lamp*light.g+dawn*light.b;
    vec3 c3=color*lit;
    // Light thrown up from the ripples, moving over the stone.
    vec2 q=vec2(at.x+at.z*.7,at.y*.8+at.z*.5)*.034;
    float web=texture2D(tWaves,q+vec2(uTime*.012,uTime*.009)).b+texture2D(tWaves,q*1.37-vec2(uTime*.010,-uTime*.013)).b-1.;
    web=pow(max(0.,1.-abs(web)*5.5),5.);
    c3+=color*web*(lamp*light.g*.8+dawn*light.b*.5+uMoon*light.r*.35)*smoothstep(17.,1.,at.y)*1.5;
    // Shine, mostly on the gold and the wet stone.
    vec3 view=normalize(uEye-at);
    vec3 metal=mix(vec3(.05),color*2.2+.02,smoothstep(.55,.8,shine)*(1.-wet));
    float power=mix(10.,60.,shine);
    for(int i=0;i<2;i++){vec3 to=normalize(uLantern*vec3(i==0?1.:-1.,1.,1.)-at);
      c3+=metal*lamp*light.g*pow(max(dot(n,normalize(to+view)),0.),power)*shine*5.;}
    vec3 moonward=normalize(vec3(-.8,.52,.3));
    c3+=metal*uMoon*light.r*pow(max(dot(n,normalize(moonward+view)),0.),power)*shine*5.;
    float edge=pow(1.-max(dot(n,view),0.),4.);
    c3+=metal*(uHaze*2.+dawn*.05)*(edge+.15)*shine;
    c3+=vec3(1.,.46,.13)*window*2.2*(.8+.2*uFlicker);
    gl_FragColor=vec4(inHaze(c3,vWorld),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Two hexagonal lanterns on iron arms. Their glass is bright enough to glow on film. */
function createLantern(iron, glass) {
  const group = new T.Group();
  const add = (geometry, material, x = 0, y = 0, z = 0) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  add(new T.CylinderGeometry(0.62, 0.42, 1.7, 6, 1, true), glass);
  add(new T.CylinderGeometry(0.5, 0.36, 0.22, 6), iron, 0, -0.95);
  add(new T.CylinderGeometry(0.78, 0.7, 0.14, 6), iron, 0, 0.92);
  add(new T.ConeGeometry(0.82, 0.75, 6), iron, 0, 1.34);
  add(new T.SphereGeometry(0.14, 8, 6), iron, 0, 1.78);
  add(new T.ConeGeometry(0.16, 0.4, 6).rotateX(Math.PI), iron, 0, -1.22);
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2 + Math.PI / 6;
    const bar = add(new T.CylinderGeometry(0.05, 0.05, 1.76, 5), iron);
    bar.position.set(Math.sin(a) * 0.53, 0, Math.cos(a) * 0.53);
    bar.rotation.set(Math.cos(a) * 0.115, 0, -Math.sin(a) * 0.115);
  }
  add(new T.TorusGeometry(0.2, 0.05, 6, 14), iron, 0, 2.05);
  // The arm, back to the wall, with a curl under it.
  add(new T.CylinderGeometry(0.1, 0.13, 4.2, 7).rotateX(Math.PI / 2), iron, 0, 2.25, -1.8);
  const curl = new T.CatmullRomCurve3(
    [
      [0, 2.2, -0.6],
      [0, 1.5, -1.3],
      [0, 1.1, -2.4],
      [0, -0.2, -3.2],
    ].map((p) => new T.Vector3(...p)),
  );
  add(new T.TubeGeometry(curl, 16, 0.075, 6), iron);
  return group;
}

/**
 * @param {object} assets What loadGate gives.
 * @param {object} shared The clock, the noise and the ripples that the sea uses too.
 */
export function createGate(assets, shared, { isSmall = false } = {}) {
  const { about, points } = assets;
  const group = new T.Group();
  const light = {
    uMoon: { value: new T.Color(0.3, 0.46, 0.8) },
    uLamp: { value: new T.Color(1.0, 0.44, 0.13).multiplyScalar(0.5) },
    uDawn: { value: new T.Color(1.0, 0.56, 0.22).multiplyScalar(0.42) },
    uEye: { value: new T.Vector3() },
    uLantern: { value: LANTERN },
    uFlicker: { value: 1 },
    uOpen: { value: 0 },
    uHaze: { value: new T.Color(0.03, 0.075, 0.13) },
    uHazePer: { value: 0.0016 },
    uTime: shared.uTime,
    tWaves: shared.tWaves,
    tRock: shared.tRock,
  };
  const stone = (atlas, { grain = 0, shift = [0, 0, 0] } = {}) =>
    new T.ShaderMaterial({
      vertexShader: STONE_VERTEX,
      fragmentShader: STONE_FRAGMENT,
      uniforms: {
        ...light,
        tColor: { value: assets[atlas].color },
        tLight: { value: assets[atlas].light },
        tBump: { value: assets[atlas].bump },
        uTop: { value: new T.Vector3(...about.light[atlas]) },
        uTurn: { value: 0 },
        uGrain: { value: grain },
        uShift: { value: new T.Vector3(...shift) },
      },
    });
  const partsOf = (test) => shapeOf(about.parts.filter(test), points);
  const gateStone = stone('gate'),
    cliffStone = stone('cliff', { grain: 0.75 });
  // Farther from the lanterns, the cliffs need more of the moon to be seen at all.
  cliffStone.uniforms.uMoon = { value: new T.Color(0.42, 0.62, 1.02) };
  const isFixed = (atlas) => (part) => part.atlas === atlas && part.group === 'gate';
  group.add(new T.Mesh(partsOf(isFixed('gate')), gateStone));
  group.add(new T.Mesh(partsOf(isFixed('cliff')), cliffStone));

  const doors = [-1, 1].map((side) => {
    const material = stone('gate', { shift: [side * DOOR_X, 0, 0.4] });
    const leaf = new T.Mesh(
      partsOf((part) => part.group === `door${side}`),
      material,
    );
    leaf.position.set(side * DOOR_X, 0, 0.4);
    leaf.rotation.order = 'YXZ';
    group.add(leaf);
    return { leaf, side, material };
  });

  // Lone pillars past the gate, for something to fly by.
  const pillars = new T.Group();
  const pillarStone = stone('cliff', { grain: 0.9 });
  Object.assign(pillarStone.uniforms, {
    uMoon: { value: new T.Color(0.4, 0.34, 0.52) },
    uDawn: { value: new T.Color(2.6, 1.15, 0.5) },
    uOpen: { value: 0 },
  });
  for (const [which, x, z, size, turn] of about.pillars) {
    const pillar = new T.Mesh(
      partsOf((part) => part.group === `stack${which}`),
      pillarStone,
    );
    pillar.position.set(x, 0, z);
    pillar.scale.setScalar(size);
    pillar.rotation.y = turn;
    pillars.add(pillar);
  }
  group.add(pillars);

  // ---------- lanterns ----------
  const iron = new T.ShaderMaterial({
    uniforms: light,
    vertexShader:
      'varying vec3 vN,vP;void main(){vN=normalize(mat3(modelMatrix)*normal);vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform vec3 uMoon,uLamp;uniform float uFlicker;varying vec3 vN,vP;void main(){
      vec3 c=vec3(.03,.028,.03)*(uMoon*(1.2+vN.y)+uLamp*uFlicker*(2.5-vN.y*1.5));gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const glass = new T.ShaderMaterial({
    uniforms: light,
    side: T.DoubleSide,
    vertexShader:
      'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform float uFlicker,uTime;varying vec3 vP;void main(){
      float flame=exp(-pow((vP.y+.25+.05*sin(uTime*7.))*1.5,2.));
      gl_FragColor=vec4(mix(vec3(1.,.36,.07),vec3(1.,.72,.34),flame)*(2.2+11.*flame)*uFlicker,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const lanterns = [-1, 1].map((side) => {
    const lantern = createLantern(iron, glass);
    lantern.position.set(side * LANTERN.x, LANTERN.y, LANTERN.z);
    lantern.rotation.y = side * -0.12;
    lantern.scale.setScalar(1.35);
    group.add(lantern);
    return lantern;
  });

  // ---------- the dawn behind the doors ----------
  const veil = new T.Mesh(
    new T.PlaneGeometry(23, 29).translate(0, 11, -12.6),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...light, ...shared.noise, uThrough: { value: 1 } },
      vertexShader:
        'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform float uOpen,uTime,uThrough;varying vec3 vP;${shared.GLSL_NOISE}
        void main(){
          if(cameraPosition.y<0.&&vP.y<0.)discard;
          vec2 p=vec2(vP.x,vP.y-7.);float r=length(p*vec2(1.,.8));
          float cloud=vn(vec2(p.x*.16+uTime*.05,p.y*.22-uTime*.16))*.6+vn(p*.42+vec2(-uTime*.12,-uTime*.3))*.4;
          vec3 c=mix(vec3(1.,.36,.08),vec3(1.,.64,.28),exp(-r*r*.014));
          c*=(.55+2.3*exp(-r*r*.02))*(.45+1.1*cloud);
          gl_FragColor=vec4(c*(.12+.88*uOpen),uThrough);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  veil.renderOrder = 1;
  group.add(veil);

  // ---------- mist over the water ----------
  const mist = [
    [46, 230, 9, 0.2, 1],
    [19, 200, 12, 0.3, -1],
    [8.5, 170, 9, 0.26, 1],
    [-30, 240, 18, 0.36, -1],
    [-68, 280, 24, 0.42, 1],
  ]
    // Each sheet covers much of the screen, so a phone gets fewer.
    .filter((_, i) => !isSmall || i % 2)
    .map(([z, across, tall, much, way], i) => {
      const sheet = new T.Mesh(
        new T.PlaneGeometry(across, tall).translate(0, tall / 2 - 0.5, 0),
        new T.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          uniforms: {
            ...light,
            ...shared.noise,
            uSize: { value: new T.Vector4(across, tall, much, way) },
            uSeed: { value: i * 17.3 },
            uIsBehind: { value: z < 0 ? 1 : 0 },
          },
          vertexShader:
            'varying vec3 vP;varying float vNear;void main(){vP=position;vec4 m=modelViewMatrix*vec4(position,1.);vNear=-m.z;gl_Position=projectionMatrix*m;}',
          fragmentShader: `uniform vec4 uSize;uniform vec3 uHaze,uLamp,uDawn,uMoon;
          uniform float uSeed,uTime,uFlicker,uOpen,uIsBehind;varying vec3 vP;varying float vNear;${shared.GLSL_NOISE}
          void main(){
            if(cameraPosition.y<0.)discard;
            float t=uTime*uSize.w;
            vec2 p=vec2(vP.x*.045+uSeed+t*.03,vP.y*.16-uTime*.012);
            float n=vn(p)*.5+vn(p*2.1+vec2(t*.05,3.))*.27+vn(p*4.3-vec2(t*.03,7.))*.23;
            float up=clamp((vP.y+.5)/uSize.y,0.,1.);
            float a=smoothstep(.34,.78,n+.22*(1.-up))*pow(1.-up,1.4)*smoothstep(.4,4.5,vP.y);
            a*=smoothstep(.5,.36,abs(vP.x)/uSize.x)*uSize.z*smoothstep(4.,26.,vNear);
            float lamp=exp(-pow((abs(vP.x)-11.7)/9.,2.)-pow((vP.y-12.)/11.,2.));
            float door=exp(-pow(vP.x/11.,2.)-pow((vP.y-6.)/14.,2.))*uOpen;
            vec3 c=uHaze*1.7+uMoon*.05+uLamp*lamp*uFlicker*.7*(1.-uIsBehind)+uDawn*door*(1.6+uIsBehind*2.);
            gl_FragColor=vec4(c,a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        }),
      );
      sheet.position.z = z;
      sheet.renderOrder = 2 + (z > 0 ? 3 - i : 0);
      group.add(sheet);
      return sheet;
    });

  // ---------- pines along the tops of the cliffs ----------
  const pines = createPines(assets, light);
  group.add(pines);

  // ---------- sparks from the lanterns ----------
  const sparks = (() => {
    const random = seeded(31),
      count = 70,
      home = [],
      seed = [];
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      home.push(side * LANTERN.x, LANTERN.y + 1.2, LANTERN.z);
      seed.push(random(), random(), random());
    }
    const shape = new T.BufferGeometry();
    shape.setAttribute('position', new T.Float32BufferAttribute(home, 3));
    shape.setAttribute('aSeed', new T.Float32BufferAttribute(seed, 3));
    const dots = new T.Points(
      shape,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        uniforms: { ...light, uScale: { value: 900 } },
        vertexShader: `attribute vec3 aSeed;uniform float uTime,uScale;varying float vA;void main(){
          float t=fract(uTime*(.10+.09*aSeed.x)+aSeed.y);
          vec3 p=position+vec3(sin(t*7.+aSeed.z*20.)*(.3+t*2.2)+t*(aSeed.x-.5)*6.,t*(7.+9.*aSeed.z),cos(t*6.+aSeed.y*20.)*(.3+t*1.5)+t*2.);
          vA=smoothstep(0.,.08,t)*pow(1.-t,1.6)*(.6+.4*sin(uTime*13.+aSeed.x*40.));
          vec4 m=modelViewMatrix*vec4(p,1.);gl_PointSize=clamp(uScale*.10/-m.z,1.2,9.);gl_Position=projectionMatrix*m;}`,
        fragmentShader: `varying float vA;void main(){float r=length(gl_PointCoord-.5)*2.;
          gl_FragColor=vec4(vec3(1.,.42,.1)*6.*vA*smoothstep(1.,.1,r),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
    );
    dots.renderOrder = 8;
    dots.frustumCulled = false;
    group.add(dots);
    return dots;
  })();

  const inverse = new T.Matrix4();
  return {
    group,
    /** Where the light comes from, for the beams. */
    heart: new T.Vector3(0, 10, -12),
    /**
     * @param {number} open From 0, shut, to 1, wide open.
     * @param {number} time For the flicker of the lanterns.
     * @param {T.Camera} camera
     * @param {number} scale How many dots tall something 1 high looks from 1 away.
     */
    update(open, time, camera, scale) {
      for (const { leaf, side, material } of doors) {
        leaf.rotation.y = side * -SWING * open;
        material.uniforms.uTurn.value = leaf.rotation.y;
      }
      light.uFlicker.value =
        1 +
        0.07 * Math.sin(time * 9.1) +
        0.05 * Math.sin(time * 23.7) +
        0.06 * Math.sin(time * 3.3 + 2);
      light.uOpen.value = smooth(0, 0.75, open);
      group.updateMatrixWorld();
      inverse.copy(group.matrixWorld).invert();
      const eye = light.uEye.value.copy(camera.position).applyMatrix4(inverse);
      veil.material.uniforms.uThrough.value = smooth(-11, 6, eye.z);
      veil.visible = eye.z > -11;
      sparks.material.uniforms.uScale.value = scale;
      lanterns.forEach((lantern, i) => {
        lantern.rotation.z = Math.sin(time * 1.1 + i * 2) * 0.025;
      });
      for (const sheet of mist) sheet.visible = eye.z > sheet.position.z + 3;
      return eye;
    },
    /** Lets the sunrise reach the pillars, from 0 to 1. */
    setSunrise(amount, haze) {
      pillarStone.uniforms.uOpen.value = amount;
      light.uHaze.value.copy(haze);
    },
  };
}

function createPines({ about, points, pines: map }, light) {
  const random = seeded(8);
  const position = [],
    uv = [],
    lit = [],
    index = [];
  for (const part of about.parts.filter(({ name }) => name.startsWith('cliff'))) {
    const { across, down, at, low, high } = part;
    const point = (i, j) =>
      [0, 1, 2].map((axis) =>
        mix(low[axis], high[axis], points[at + (j * across + i) * 3 + axis] / 65535),
      );
    for (let n = 0; n < 95; n++) {
      const i = Math.floor(random() ** 0.9 * (across - 8)) + 4;
      const j = Math.floor(mix(0.79, 0.97, random() ** 1.5) * down);
      const [x, y, z] = point(i, j);
      const tall = mix(5.5, 12.5, random() ** 1.4) * (y > 24 ? 1 : 0.7);
      const wide = tall * 0.5;
      const which = Math.floor(random() * 4),
        flip = random() < 0.5 ? 1 : 0,
        first = position.length / 3;
      for (const [cx, cy] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        position.push(x + (cx - 0.5) * wide, y - 0.7 + cy * tall, z);
        uv.push((which + (flip ? 1 - cx : cx) * 0.98 + 0.01) / 4, 1 - cy);
        lit.push(0.6 + 0.6 * random());
      }
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  shape.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  shape.setAttribute('aLit', new T.Float32BufferAttribute(lit, 1));
  shape.setIndex(index);
  return new T.Mesh(
    shape,
    new T.ShaderMaterial({
      uniforms: { ...light, map: { value: map } },
      side: T.DoubleSide,
      alphaToCoverage: true,
      vertexShader: `attribute float aLit;uniform float uTime;varying vec2 vUv;varying vec3 vWorld;varying float vLit;
        void main(){vUv=uv;vLit=aLit;vec3 p=position;float up=1.-uv.y;
          p.x+=up*up*.35*sin(uTime*1.1+position.z*.3+aLit*9.);
          vec4 w=modelMatrix*vec4(p,1.);vWorld=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader: `uniform sampler2D map;uniform vec3 uMoon;varying vec2 vUv;varying vec3 vWorld;varying float vLit;${HAZE}
        void main(){vec4 t=texture2D(map,vUv);if(t.a<.4)discard;
          vec3 c=mix(vec3(.010,.018,.014),vec3(.13,.19,.12),t.g)*uMoon*1.05*vLit*(.25+t.g*1.6);
          gl_FragColor=vec4(inHaze(c,vWorld),smoothstep(.4,.6,t.a));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
}
