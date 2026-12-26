import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { noiseUniform } from './finish.js';
import { centerZ, clamp, mix } from './math.js';

/* The island's ground, carved on the graphics chip each time someone's numbers change it.
   The savings curve gives the ridge its height. Then rain-cut gullies are worked out from which
   way each slope really runs, and hard beds of rock are left standing as cliffs and ledges. */

/** The part of the sea floor that's worked out: where it starts, and how far it goes. */
export const LAND_BOX = { x: -132, z: -64, w: 256, d: 128 };
/** Heights are kept as whole numbers across three color channels, which every phone can do. */
const LOWEST = -24;
const HEIGHT_RANGE = 96;

export const GLSL_LAND = `
  uniform highp sampler2D tLand;uniform vec4 uLandBox;
  float landTexel(ivec2 at){
    return dot(texelFetch(tLand,at,0).rgb,vec3(16711680.,65280.,255.)/16777215.)*${HEIGHT_RANGE}.+(${LOWEST}.);}`;

const PASS_VERTEX = 'void main(){gl_Position=vec4(position.xy,0.,1.);}';

const carveFragment = () => `precision highp float;
  uniform highp sampler2D tNoise,tCurve;uniform vec4 uLandBox,uCurveBox;uniform vec2 uSize;
  uniform vec4 uHouse,uStart,uLight;
  // Exact, where the usual reading of a picture is only good to one part in 256.
  float n0(ivec2 p){return texelFetch(tNoise,p&127,0).r;}
  float nz(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);ivec2 k=ivec2(i);
    return mix(mix(n0(k),n0(k+ivec2(1,0)),f.x),mix(n0(k+ivec2(0,1)),n0(k+ivec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*nz(p);p=p*2.03+vec2(17.,9.);a*=.5;}return s;}
  float ridged(vec2 p){float s=0.,a=.55;for(int i=0;i<4;i++){s+=a*(1.-abs(nz(p)*2.-1.));p=p*2.1+vec2(5.,11.);a*=.5;}return s;}
  float middle(float x){return 10.*sin(x*.035)+4.*sin(x*.08+1.);}
  float ridge(float x){float i=clamp((x-uCurveBox.x)/uCurveBox.y,0.,1.)*uCurveBox.z;float a=min(floor(i),uCurveBox.z-1.);
    return mix(texelFetch(tCurve,ivec2(int(a),0),0).r,texelFetch(tCurve,ivec2(int(a)+1,0),0).r,i-a);}
  ${PACK}
  float gone; // how far down the side, from 0 on the ridge to 1 at the water
  float shape(vec2 p){
    float side=p.y-middle(p.x),n=fbm(p*.028+vec2(40.,7.))*2.-1.;
    float d=max(0.,abs(side)-1.9)/((39.+9.*n)*(side<0.?1.1:1.));
    d=max(0.,d+(fbm(p*.06+vec2(0.,30.))-.47)*.5*smoothstep(0.,.3,d));gone=d;
    float spur=ridged(p*vec2(.05,.035)+vec2(3.,8.));
    float g=pow(max(0.,1.-d),1.7)*(1.-.9*(.92-spur)*smoothstep(.02,.26,d));
    float x=p.x+(fbm(p*.04+vec2(90.,0.))-.47)*30.*smoothstep(0.,.55,d);
    return ridge(x)*g-7.*smoothstep(.5,1.15,d)+(fbm(p*.12)-.45)*1.6*smoothstep(.05,.4,d)
      -11.*smoothstep(18.,60.,max(uLight.z-p.x,p.x-uLight.w));}
  // Stripes that run downhill, joined where they meet: how high, and which way they lean.
  vec3 gully(vec2 p,vec2 across){
    ivec2 ip=ivec2(floor(p));vec2 fp=fract(p);vec3 s=vec3(0.);float all=0.;
    for(int i=-1;i<=2;i++)for(int j=-1;j<=2;j++){
      ivec2 o=ivec2(i,j),k=ip+o;vec2 h=vec2(n0(k),n0(k+ivec2(37,71)))*.6-.3;
      vec2 q=fp-vec2(o)-h+.5;q-=.5;float w=exp(-dot(q,q)*2.);float m=dot(q,across)*6.28318;
      s+=vec3(cos(m),-sin(m)*across)*w;all+=w;}
    return s/all;}
  float cells(vec2 p){ivec2 ip=ivec2(floor(p));vec2 fp=fract(p);float a=9.,b=9.;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){ivec2 o=ivec2(i,j),k=ip+o;
      vec2 q=vec2(o)+vec2(n0(k+ivec2(5,90)),n0(k+ivec2(60,20)))-fp;float d=dot(q,q);
      if(d<a){b=a;a=d;}else b=min(b,d);}
    return sqrt(b)-sqrt(a);}
  void main(){
    vec2 p=uLandBox.xy+gl_FragCoord.xy/uSize*uLandBox.zw;
    const float e=.6;
    float h=shape(p);float down=gone;
    vec2 lean=vec2(shape(p+vec2(e,0.))-h,shape(p+vec2(0.,e))-h)/e;
    // The path and the peak stay exactly where the numbers put them.
    float cut=smoothstep(.0,.2,down)*smoothstep(1.5,9.,h);
    float fade=1.;
    float relief=smoothstep(2.,26.,h);
    if(cut>0.){
      vec2 slope=lean;float amp=5.2*mix(.3,1.,relief),freq=1./21.;
      for(int i=0;i<5;i++){
        vec2 way=vec2(-slope.y,slope.x);float l=length(way);way*=min(1.15,l*1.3)/max(l,1e-3);
        vec3 r=gully(p*freq+float(i)*vec2(13.7,5.3),way);
        // Smaller gullies gather in the sides of the bigger ones, and leave the crests sharp.
        float pick=fade;
        h+=amp*(r.x-.35)*pick*cut;slope+=amp*r.yz*freq*6.28318*pick*cut*.6;
        fade*=mix(1.,smoothstep(1.,-.6,r.x)*.6+.45,.7);
        amp*=.33;freq*=2.03;}
      // Hard beds stand out as cliffs with ledges on top. They tilt a little, and come and go.
      float steep=length(slope),tilt=p.x*.05-p.y*.03+(fbm(p*.045+vec2(20.,60.))-.5)*7.;
      float bed=7.5,b=(h+tilt)/bed,f=fract(b);
      float hard=smoothstep(.42,.62,nz(p*.05+floor(b)*3.7))*smoothstep(.45,1.1,steep)*cut*smoothstep(5.,14.,h);
      float cliff=smoothstep(.20,.46,f)*.8+f*.2;
      h+=(cliff-f)*bed*hard*1.05;
      float fine=2.3;b=(h+tilt*1.3)/fine;f=fract(b);
      h+=(smoothstep(.15,.6,f)-f)*fine*.6*smoothstep(.55,1.2,steep)*cut*smoothstep(.35,.6,nz(p*.11+floor(b)*5.1));
      // Broken blocks on the steep parts.
      float block=cells(p*vec2(.42,.34)+vec2(h*.16,h*.1));
      h-=smoothstep(.16,.0,block)*.75*smoothstep(.7,1.5,steep)*cut;
      h+=(fbm(p*.75)-.47)*1.1*smoothstep(.4,1.2,steep)*cut;
    }
    h+=(nz(p*.55)-.5)*.35*smoothstep(.08,.2,down)*smoothstep(1.2,2.6,h);
    h+=7.5*exp(-dot(p-uLight.xy,p-uLight.xy)/56.);
    // Rocks at the waterline in places, sand in the rest.
    float reef=smoothstep(.60,.74,nz(p*.045+vec2(31.,3.)))*smoothstep(-3.5,-.3,h)*smoothstep(3.6,.8,h);
    h+=reef*(smoothstep(.45,.75,nz(p*.34+vec2(5.,5.)))*3.4+smoothstep(.5,.8,nz(p*.8))*1.);
    h=mix(uHouse.z,h,smoothstep(7.,13.5,distance(p,uHouse.xy)));
    h=mix(uStart.z,h,smoothstep(3.6,9.,distance(p,uStart.xy)));
    gl_FragColor=vec4(pack(h),1.);
  }`;

const PACK = `vec3 pack(float h){
    float v=floor(clamp((h-(${LOWEST}.))/${HEIGHT_RANGE}.,0.,1.)*16777215.+.5);
    float hi=floor(v/65536.),mid=floor((v-hi*65536.)/256.);
    return vec3(hi,mid,v-hi*65536.-mid*256.)/255.;}`;

/** Thin fins and needles of rock wouldn't stand for long, so they've already come down. */
const SETTLE_FRAGMENT = `precision highp float;
  uniform vec2 uSize;${GLSL_LAND}${PACK}
  float at(ivec2 p){return landTexel(clamp(p,ivec2(0),ivec2(uSize)-1));}
  void main(){
    ivec2 p=ivec2(gl_FragCoord.xy);float h=at(p),near=0.,wide=0.;
    for(int i=0;i<8;i++){float a=float(i)*.7854;vec2 way=vec2(cos(a),sin(a))*uSize.x/uLandBox.z;
      near+=at(p+ivec2(round(way*.75)));wide+=at(p+ivec2(round(way*1.9)));}
    h=min(h,min(near/8.+.35,wide/8.+1.5));
    gl_FragColor=vec4(pack(h),1.);
  }`;

/** Which way the ground faces, how high it is, and how much of the sky it can see. */
const FACE_FRAGMENT = `precision highp float;
  uniform vec2 uSize;${GLSL_LAND}
  float at(ivec2 p){return landTexel(clamp(p,ivec2(0),ivec2(uSize)-1));}
  void main(){
    ivec2 p=ivec2(gl_FragCoord.xy);vec2 cell=uLandBox.zw/uSize;float h=at(p);
    vec2 g=vec2(at(p-ivec2(1,0))-at(p+ivec2(1,0)),at(p-ivec2(0,1))-at(p+ivec2(0,1)))/(2.*cell);
    vec3 n=normalize(vec3(g.x,1.,g.y));
    float open=1.;
    if(h>-3.){float hidden=0.;
      for(int i=0;i<8;i++){float a=(float(i)+.5)*.7854,best=0.;vec2 way=vec2(cos(a),sin(a));
        for(int k=0;k<5;k++){float far=.55*pow(2.05,float(k));
          best=max(best,(at(p+ivec2(way*far/cell))-h)/far);}
        // The sky is hidden from the ground's own tilt up to the highest thing that way.
        float up=atan(best);hidden+=sin(max(up,0.));}
      open=clamp(1.-hidden/8.*1.12,0.,1.);}
    gl_FragColor=vec4(n.x,n.z,h,open);
  }`;

/**
 * @param {T.WebGLRenderer} renderer
 * @param {object} options
 * @param {boolean} options.isSmall Carves less finely, for phones.
 * @param {{from: number, length: number, steps: number}} options.curve What the ridge covers.
 * @param {{light: [number, number], ends: [number, number]}} options.places
 */
export function createTerrain(renderer, { isSmall, curve, places }) {
  const wide = isSmall ? 768 : 1280,
    deep = wide / 2;
  const box = new T.Vector4(LAND_BOX.x, LAND_BOX.z, LAND_BOX.w, LAND_BOX.d);
  const size = new T.Vector2(wide, deep);
  const plain = { depthBuffer: false, stencilBuffer: false, generateMipmaps: false };
  const [rough, land] = [0, 1].map(
    () =>
      new T.WebGLRenderTarget(wide, deep, {
        ...plain,
        minFilter: T.NearestFilter,
        magFilter: T.NearestFilter,
      }),
  );
  const face = new T.WebGLRenderTarget(wide, deep, {
    ...plain,
    type: T.HalfFloatType,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  face.texture.anisotropy = isSmall ? 2 : 8;
  const curveMap = new T.DataTexture(
    new Float32Array(curve.steps + 1),
    curve.steps + 1,
    1,
    T.RedFormat,
    T.FloatType,
  );
  const carve = {
    ...noiseUniform(),
    tCurve: { value: curveMap },
    uCurveBox: { value: new T.Vector4(curve.from, curve.length, curve.steps, 0) },
    uLandBox: { value: box },
    uSize: { value: size },
    uHouse: { value: new T.Vector4() },
    uStart: { value: new T.Vector4() },
    uLight: { value: new T.Vector4(...places.light, ...places.ends) },
  };
  const shared = { tLand: { value: land.texture }, uLandBox: { value: box } };
  const pass = (uniforms, fragmentShader) =>
    new T.ShaderMaterial({
      uniforms,
      vertexShader: PASS_VERTEX,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      blending: T.NoBlending,
    });
  const carving = pass(carve, carveFragment());
  const settling = pass(
    { ...shared, tLand: { value: rough.texture }, uSize: { value: size } },
    SETTLE_FRAGMENT,
  );
  const facing = pass({ ...shared, uSize: { value: size } }, FACE_FRAGMENT);
  const triangle = new T.BufferGeometry();
  triangle.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  );
  const screen = new T.Mesh(triangle, carving);
  screen.frustumCulled = false;
  const stage = new T.Scene();
  stage.add(screen);
  const camera = new T.Camera();

  /** A grid with its corners on the carved points, so nothing is guessed in between. */
  const step = 2;
  const across = wide / step - 1,
    along = deep / step - 1;
  const ground = new T.BufferGeometry();
  {
    const spots = new Float32Array((across + 1) * (along + 1) * 3);
    const cell = LAND_BOX.w / wide;
    for (let j = 0, q = 0; j <= along; j++)
      for (let i = 0; i <= across; i++) {
        spots[q++] = LAND_BOX.x + (i * step + 0.5) * cell;
        spots[q++] = 0;
        spots[q++] = LAND_BOX.z + (j * step + 0.5) * cell;
      }
    const corners = [];
    for (let j = 0; j < along; j++)
      for (let i = 0; i < across; i++) {
        const a = j * (across + 1) + i,
          b = a + 1,
          c = a + across + 1,
          d = c + 1;
        // Far out it's always under water, and nobody sees it.
        const x = spots[a * 3],
          z = spots[a * 3 + 2];
        if (Math.abs(z - centerZ(x)) > 58) continue;
        if ((i + j) % 2) corners.push(a, c, b, b, c, d);
        else corners.push(a, c, d, a, d, b);
      }
    ground.setAttribute('position', new T.BufferAttribute(spots, 3));
    ground.setIndex(new T.BufferAttribute(new Uint32Array(corners), 1));
  }

  // Soft shade under trees and buildings, drawn from above as one blurry dot for each.
  const MOST_SPOTS = 4000;
  const shade = new T.WebGLRenderTarget(wide / 2, deep / 2, { ...plain });
  const spots = new T.BufferGeometry();
  spots.setAttribute('position', new T.BufferAttribute(new Float32Array(MOST_SPOTS * 3), 3));
  spots.setAttribute('aDark', new T.BufferAttribute(new Float32Array(MOST_SPOTS), 1));
  const dots = new T.Points(
    spots,
    new T.ShaderMaterial({
      uniforms: { uLandBox: { value: box }, uDots: { value: wide / 2 / LAND_BOX.w } },
      vertexShader: `attribute float aDark;uniform vec4 uLandBox;uniform float uDots;varying float vDark;
        void main(){vDark=aDark;gl_PointSize=position.z*2.*uDots;
          gl_Position=vec4((position.xy-uLandBox.xy)/uLandBox.zw*2.-1.,0.,1.);}`,
      fragmentShader: `varying float vDark;void main(){float r=length(gl_PointCoord-.5)*2.;
        gl_FragColor=vec4(vec3(vDark*smoothstep(1.,.25,r)),1.);}`,
      transparent: true,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcColorFactor,
      depthTest: false,
      depthWrite: false,
    }),
  );
  dots.frustumCulled = false;
  const above = new T.Scene();
  above.add(dots);

  /** Draws to pictures without disturbing anything else that's being drawn. */
  function offScreen(work) {
    const before = renderer.getRenderTarget(),
      { autoUpdate, needsUpdate } = renderer.shadowMap,
      { clippingPlanes } = renderer;
    renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
    renderer.clippingPlanes = [];
    work();
    renderer.setRenderTarget(before);
    renderer.clippingPlanes = clippingPlanes;
    Object.assign(renderer.shadowMap, { autoUpdate, needsUpdate });
  }

  const bytes = new Uint8Array(wide * deep * 4);
  const read = (i) => {
    const at = i * 4;
    return (
      ((bytes[at] * 65536 + bytes[at + 1] * 256 + bytes[at + 2]) / 16777215) * HEIGHT_RANGE + LOWEST
    );
  };
  function heightAt(x, z) {
    const u = clamp(((x - LAND_BOX.x) / LAND_BOX.w) * wide - 0.5, 0, wide - 1.001),
      v = clamp(((z - LAND_BOX.z) / LAND_BOX.d) * deep - 0.5, 0, deep - 1.001);
    const i = u | 0,
      j = v | 0,
      a = j * wide + i;
    return mix(
      mix(read(a), read(a + 1), u - i),
      mix(read(a + wide), read(a + wide + 1), u - i),
      v - j,
    );
  }

  return {
    ground,
    heightAt,
    /** Heights for other shaders: exact ones, and smooth ones with the way the ground faces. */
    uniforms: { ...shared, tFace: { value: face.texture }, tShade: { value: shade.texture } },
    /** @param {[x: number, z: number, radius: number, dark: number][]} list */
    shadeUnder(list) {
      const many = Math.min(MOST_SPOTS, list.length);
      for (let i = 0; i < many; i++) {
        const [x, z, radius, dark] = list[i];
        spots.attributes.position.setXYZ(i, x, z, radius);
        spots.attributes.aDark.setX(i, dark);
      }
      spots.setDrawRange(0, many);
      spots.attributes.position.needsUpdate = spots.attributes.aDark.needsUpdate = true;
      offScreen(() => {
        renderer.setRenderTarget(shade);
        renderer.setClearColor(0x000000, 1);
        renderer.clear();
        renderer.render(above, camera);
      });
    },
    /**
     * @param {Float32Array} heights Of the ridge.
     * @param {{house: [number, number, number], start: [number, number, number]}} level Spots to
     *   flatten: x, z and how high.
     */
    carve(heights, { house, start }) {
      curveMap.image.data.set(heights);
      curveMap.needsUpdate = true;
      carve.uHouse.value.set(...house, 0);
      carve.uStart.value.set(...start, 0);
      offScreen(() => {
        for (const [target, material] of [
          [rough, carving],
          [land, settling],
          [face, facing],
        ]) {
          screen.material = material;
          renderer.setRenderTarget(target);
          renderer.render(stage, camera);
        }
        renderer.readRenderTargetPixels(land, 0, 0, wide, deep, bytes);
      });
    },
  };
}
