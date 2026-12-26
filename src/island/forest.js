import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { noise, seeded } from './math.js';
import { C } from './skies.js';

/* Trees and bushes. Each is a flat picture that keeps facing the camera, taken from the nearest of
   eight sides by art/island/trees.py. The pictures know which way every leaf faces, so the page's
   own sun lights them, and shines through the thin parts from behind. */

const VIEWS = 8;
const KINDS = 4;
/** Half the width and the height that a picture of each kind covers. */
const BOX = [
  [1.75, 6.8],
  [1.75, 6.8],
  [2.45, 5],
  [2.45, 5],
];
const FIR_COLORS = ['#ffffff', '#e6f2d8', '#cfe3e0', '#f4eec4'].map(C);
const ROUND_COLORS = ['#86a052', '#9db04c', '#6f9150'].map(C);
const WARM_COLORS = ['#e0812b', '#d1562a', '#e8a63c', '#c98f33'].map(C);

const TURN = `
  attribute vec3 aTree;uniform float uTime,uWind;
  varying vec2 vLeafA,vLeafB;varying float vBlend;varying vec3 vRight,vUp,vBack,vRoot;varying float vTall;`;

/** Puts the picture's corners in place, facing `toEye`. */
const FACE_CAMERA = (toEye) => `
  vec3 root=(modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xyz;
  float size=instanceMatrix[1].y;
  vec3 toEye=${toEye};
  vec2 flat_=normalize(toEye.xz+1e-5);
  float rise=clamp(toEye.y,-.1,.92);
  vRight=vec3(flat_.y,0.,-flat_.x);
  // It leans back as the camera climbs, but never lies down.
  float lean=clamp(rise,.0,.62)*.8;
  vUp=normalize(vec3(-flat_.x*lean,1.,-flat_.y*lean));
  vBack=cross(vRight,vUp);
  float side=atan(flat_.x,flat_.y)/6.28318*${VIEWS}.+aTree.y+${VIEWS * 2}.;
  float first=floor(side);vBlend=side-first;
  vec2 box=aTree.x<1.5?vec2(${BOX[0]}):vec2(${BOX[2]});
  vec2 cell=vec2(position.x+.5,1.-position.y);
  cell=clamp(cell,.004,.996);
  vLeafA=vec2((mod(first,${VIEWS}.)+cell.x)/${VIEWS}.,1.-(aTree.x+cell.y)/${KINDS}.);
  vLeafB=vec2((mod(first+1.,${VIEWS}.)+cell.x)/${VIEWS}.,vLeafA.y);
  float up=position.y*box.y-.25;vTall=up/box.y;
  vec3 at=vRight*position.x*2.*box.x+vUp*up;
  float gust=sin(uTime*1.1+root.x*.09+root.z*.13)*.6+sin(uTime*2.3+root.x*.21+aTree.y*3.)*.4;
  at+=vec3(.8,0.,.45)*(gust*.022+.012)*(1.+uWind*5.)*up*max(up,0.)*.4;
  vRoot=root;
  vec3 transformed=at;`;

const PICK = `
  // Both photos are the same size here, whichever this dot takes.
  vec2 leafX=dFdx(vLeafA),leafY=dFdy(vLeafA);
  // Swaps between two photos a few dots at a time, which looks like a turn.
  float pick=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  vec2 leafAt=smoothstep(.43,.57,vBlend)>pick?vLeafB:vLeafA;`;

/**
 * @param {{x: number, z: number, isWarm: boolean, isBush?: boolean}[]} spots
 * @param {object} options
 */
export function createForest(spots, { photos, uniforms, isSmall }) {
  const random = seeded(733);
  const card = new T.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const trees = new Float32Array(spots.length * 3);
  const material = new T.MeshLambertMaterial();
  const dress = (shader, toEye) => {
    Object.assign(shader.uniforms, uniforms, {
      tTrees: { value: photos.trees },
      tTreesN: { value: photos.treesNormal },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TURN}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);')
      .replace('#include <begin_vertex>', FACE_CAMERA(toEye))
      // The matrix would turn it away from the camera, so it only gives the place and size.
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition=viewMatrix*vec4(root+transformed*size,1.);
         gl_Position=projectionMatrix*mvPosition;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        'vec4 worldPosition=vec4(root+transformed*size*vec3(.6,1.,.6)+vBack*size*.5,1.);',
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform sampler2D tTrees,tTreesN;uniform float uGold;uniform vec3 uTowardSun;
      varying vec2 vLeafA,vLeafB;varying float vBlend;varying vec3 vRight,vUp,vBack,vRoot;varying float vTall;
      vec3 leafWay;`,
    );
  };
  material.onBeforeCompile = (shader) => {
    dress(shader, 'normalize(cameraPosition-root)');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `${PICK}
        vec4 leaf=textureGrad(tTrees,leafAt,leafX,leafY);
        float a=(leaf.a-.40)*2.6+.5;if(a<.08)discard;
        diffuseColor.a=min(a,1.);
        diffuseColor.rgb=pow(leaf.rgb,vec3(2.2))*1.25;
        // Trunks keep their own color.
        float bark=smoothstep(.02,.07,diffuseColor.r-diffuseColor.g)*step(vTall,.45);
        #ifdef USE_COLOR
        #endif
        diffuseColor.rgb*=mix(vColor*mix(1.9,1.15,step(.8,min(vColor.r,vColor.g))),vec3(1.),bark);
        diffuseColor.rgb*=mix(.55,1.,smoothstep(-.02,.35,vTall));
        vec3 t=textureGrad(tTreesN,leafAt,leafX,leafY).xyz*2.-1.;
        leafWay=normalize(vRight*t.x+vUp*t.y+vBack*max(t.z,.05));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal=normalize((viewMatrix*vec4(leafWay,0.)).xyz);',
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          vec3 eyeward=normalize(cameraPosition-vRoot);
          float through=pow(max(dot(-eyeward,uTowardSun),0.),2.)*.5+.16;
          reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.25,1.1,.5)*directLight.color*through*max(.25-dot(leafWay,uTowardSun)*.5,0.)*RECIPROCAL_PI*1.6;
          reflectedLight.indirectDiffuse*=.55+.6*smoothstep(0.,.8,vTall);
        }`,
      );
  };
  material.alphaToCoverage = true;
  const mesh = new T.InstancedMesh(card, material, spots.length);
  mesh.geometry.setAttribute('aTree', new T.InstancedBufferAttribute(trees, 3));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  // Seen from the sun, for shadows.
  const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide });
  depth.onBeforeCompile = (shader) => {
    dress(shader, 'normalize(vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]))');
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `${PICK}\nif(textureGrad(tTrees,leafAt,leafX,leafY).a<.4)discard;`,
    );
  };
  mesh.customDepthMaterial = depth;
  material.side = T.DoubleSide;

  spots.forEach(({ x, z, isWarm, isBush }, i) => {
    const isRound = isBush || isWarm || noise(x * 0.09 + 70, z * 0.09) > 0.66;
    const kind = isRound ? (isBush || random() < 0.62 ? 2 : 3) : random() < 0.6 ? 0 : 1;
    trees.set([kind, random() * VIEWS, 0], i * 3);
    const colors = isRound ? (isWarm ? WARM_COLORS : ROUND_COLORS) : FIR_COLORS;
    const color = colors[(random() * colors.length) | 0].clone();
    if (!isRound) color.lerp(C('#ffffff'), 0.5);
    mesh.setColorAt(i, color.multiplyScalar(0.8 + random() * 0.4));
  });
  void isSmall;
  const matrix = new T.Matrix4();
  return {
    mesh,
    set(i, x, y, z, size) {
      matrix.makeScale(size, size, size).setPosition(x, y, z);
      mesh.setMatrixAt(i, matrix);
    },
    update() {
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
