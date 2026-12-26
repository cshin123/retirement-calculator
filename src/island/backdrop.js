import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { GLSL_NOISE } from './finish.js';

/* The mountains across the water. Two of them, worn down by rain ahead of time by
   art/island/ranges.cpp, stand all around at different sizes and turns. The film's haze does the
   rest. */

/** Which mountain, how far, in what direction (degrees), how wide, how tall, and its turn. */
const PLACES = [
  [0, 760, 40, 520, 104, 0.3],
  [1, 1180, 14, 900, 205, 2.6],
  [0, 1500, 62, 1150, 250, 1.1],
  [1, 900, 92, 620, 118, 0.2],
  [0, 1350, 125, 1050, 190, 2.9],
  [1, 820, 165, 560, 92, 1.4],
  [0, 1250, 205, 980, 210, 0.7],
  [1, 940, 246, 640, 120, 2.2],
  [0, 1420, 285, 1100, 236, 1.9],
  [1, 800, 322, 540, 96, 0.9],
];

export function createBackdrop({ photos, uniforms, isSmall }) {
  const steps = isSmall ? 72 : 128;
  const sheet = new T.PlaneGeometry(1, 1, steps, steps).rotateX(-Math.PI / 2);
  const shape = new T.InstancedBufferGeometry();
  shape.setIndex(sheet.index);
  shape.setAttribute('position', sheet.attributes.position);
  const place = [],
    size = [];
  for (const [which, far, way, wide, tall, turn] of PLACES) {
    const a = (way / 180) * Math.PI;
    place.push(Math.sin(a) * far, -Math.cos(a) * far, turn, which);
    size.push(wide, tall);
  }
  shape.setAttribute('aPlace', new T.InstancedBufferAttribute(new Float32Array(place), 4));
  shape.setAttribute('aSize', new T.InstancedBufferAttribute(new Float32Array(size), 2));
  const mesh = new T.Mesh(
    shape,
    new T.ShaderMaterial({
      uniforms: {
        ...uniforms,
        tRanges: { value: photos.ranges },
        tCliff: { value: photos.cliff },
        uFill: { value: new T.Color() },
        uSun: { value: new T.Color() },
      },
      vertexShader: `attribute vec4 aPlace;attribute vec2 aSize;uniform sampler2D tRanges;
        varying vec2 vUv;varying vec3 vP;varying vec4 vTurn;varying float vH;
        void main(){
          vec2 at=position.xz+.5;vUv=vec2((at.x*.98+.01+aPlace.w)*.5,1.-at.y*.98-.01);
          vH=textureLod(tRanges,vUv,${isSmall ? '1.5' : '.5'}).g;float c=cos(aPlace.z),s=sin(aPlace.z);
          vTurn=vec4(c,s,aSize.y/aSize.x*2.94,aSize.y);
          vec2 p=position.xz*aSize.x;p=vec2(p.x*c+p.y*s,p.y*c-p.x*s)+aPlace.xy;
          vP=vec3(p.x,(vH-.085)*aSize.y,p.y);
          gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
      fragmentShader: `precision highp float;varying vec2 vUv;varying vec3 vP;varying vec4 vTurn;varying float vH;
        uniform sampler2D tRanges,tCliff;uniform vec3 uFill,uSun,uSunDir;uniform float uStorm;${GLSL_NOISE}
        void main(){
          if(vP.y<-.4)discard;
          vec3 t=texture2D(tRanges,vUv).rgb;vec2 g=(t.rb*2.-1.);
          vec3 n=vec3(g.x,sqrt(max(.03,1.-dot(g,g))),g.y);n.xz*=vTurn.z;n=normalize(n);
          n.xz=vec2(n.x*vTurn.x+n.z*vTurn.y,n.z*vTurn.x-n.x*vTurn.y);
          vec4 cliff=texture2D(tCliff,vP.xz*.012+vP.y*.009);
          float rough=vn(vP.xz*.05)*.6+vn(vP.xz*.17)*.4;
          float steep=1.-n.y+(cliff.z-.5)*.12;
          vec3 wood=mix(vec3(.030,.058,.028),vec3(.075,.095,.038),rough);
          vec3 stone=mix(vec3(.13,.115,.11),vec3(.27,.235,.21),cliff.z);
          float high=vP.y/vTurn.w;
          vec3 c=mix(wood,stone,smoothstep(.20,.36,steep+high*.35-.08));
          float snow=smoothstep(.40,.62,high+(rough-.5)*.25)*smoothstep(.56,.34,steep);
          c=mix(c,vec3(.78,.81,.88),snow);
          c=mix(c,vec3(.36,.29,.2),smoothstep(3.,.6,vP.y));
          n=normalize(n+vec3(cliff.x-.5,0.,cliff.y-.5)*.5);
          vec3 to=normalize(vec3(uSunDir.x,max(uSunDir.y,.18),uSunDir.z));
          float lit=max(dot(n,to),0.);
          c*=uSun*lit*.32+uFill*(.45+.55*n.y)*(.6+.4*t.g);
          gl_FragColor=vec4(c,1.);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  return {
    mesh,
    /** Light from the same sun and sky as the island. */
    light(sun, fill, power) {
      mesh.material.uniforms.uSun.value.copy(sun).multiplyScalar(power);
      mesh.material.uniforms.uFill.value.copy(fill);
    },
  };
}
