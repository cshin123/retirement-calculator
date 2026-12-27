import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { GLSL_NOISE, GLSL_SKY } from './finish.js';

/* What a film camera adds: bright things glow, light streams past the edges of what blocks it, and
   the corners fall off a little. Air gets in the way of what's far off, and in a close-up what's
   behind goes soft. It draws the scene to a picture first, and then develops that. */

const VERTEX = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';

/** How much smaller each round of the glow is than the screen. */
const GLOW_SIZES = [4, 8, 16, 32];

export function createFilm(renderer, { isSmall, sky }) {
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const page = new T.Mesh(new T.PlaneGeometry(2, 2));
  page.frustumCulled = false;
  const target = (samples = 0) =>
    new T.WebGLRenderTarget(4, 4, {
      type: T.HalfFloatType,
      samples,
      depthBuffer: samples > 0,
      minFilter: T.LinearFilter,
    });
  const material = (fragmentShader, uniforms) =>
    new T.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: `varying vec2 vUv;${fragmentShader}`,
      uniforms,
      depthTest: false,
      depthWrite: false,
      blending: T.NoBlending,
    });

  const scenePicture = target(isSmall ? 2 : 4);
  scenePicture.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType);
  const softs = [target(), target()];
  const glows = GLOW_SIZES.map(() => [target(), target()]);
  const beams = [target(), target()];

  const bright = material(
    `uniform sampler2D map;uniform vec2 uDot;
    vec3 take(vec2 p){vec3 c=min(texture2D(map,p).rgb,vec3(24.));float l=max(c.r,max(c.g,c.b));
      return c*smoothstep(.55,1.7,l)/(1.+l*.06);}
    void main(){gl_FragColor=vec4((take(vUv+uDot*vec2(-1.,-1.))+take(vUv+uDot*vec2(1.,-1.))
      +take(vUv+uDot*vec2(-1.,1.))+take(vUv+uDot*vec2(1.,1.)))*.25,1.);}`,
    { map: { value: null }, uDot: { value: new T.Vector2() } },
  );
  const blur = material(
    `uniform sampler2D map;uniform vec2 uStep;
    void main(){vec3 c=texture2D(map,vUv).rgb*.227;
      c+=(texture2D(map,vUv+uStep*1.3846).rgb+texture2D(map,vUv-uStep*1.3846).rgb)*.3162;
      c+=(texture2D(map,vUv+uStep*3.2308).rgb+texture2D(map,vUv-uStep*3.2308).rgb)*.0703;
      gl_FragColor=vec4(c,1.);}`,
    { map: { value: null }, uStep: { value: new T.Vector2() } },
  );
  // Smears the bright parts away from the light, twice, for beams that go around what's in the way.
  const smear = material(
    `uniform sampler2D map;uniform vec2 uFrom,uSpread;uniform float uReach;
    void main(){vec2 step=(uFrom-vUv)*uReach/10.;vec2 p=vUv;vec3 c=vec3(0.);float w=1.,all=0.;
      for(int i=0;i<10;i++){vec2 o=(p-uFrom)*uSpread;c+=texture2D(map,p).rgb*w*exp(-dot(o,o));all+=w;w*=.93;p+=step;}
      gl_FragColor=vec4(c/all,1.);}`,
    {
      map: { value: null },
      uFrom: { value: new T.Vector2() },
      uReach: { value: 0.6 },
      uSpread: { value: new T.Vector2() },
    },
  );
  const lens = {
    tDepth: { value: scenePicture.depthTexture },
    uNear: { value: 1 },
    uFar: { value: 1 },
    /** How far away is sharp, how quickly it goes soft from there, and the most it can. */
    uSharp: { value: new T.Vector3(100, 0, 0) },
  };
  const GLSL_LENS = `uniform highp sampler2D tDepth;uniform float uNear,uFar;uniform vec3 uSharp;
    float awayAt(vec2 p){float z=texture2D(tDepth,p).r;return uNear*uFar/(uFar-z*(uFar-uNear));}
    float softAt(float away){float d=(away-uSharp.x)/away*uSharp.y;
      return d>0.?min(d,uSharp.z):-min(-d*.35,uSharp.z*.5);}`;
  const haze = {
    ...sky,
    uAir: { value: 0 },
    uAirLow: { value: 0 },
    uEye: { value: new T.Vector3() },
    uUnview: { value: new T.Matrix4() },
  };
  // Air: thickest over the water, and it takes on the color of the sky behind it.
  const GLSL_HAZE = `uniform float uAir,uAirLow;uniform vec3 uEye;uniform mat4 uUnview;${GLSL_NOISE}${GLSL_SKY}
    vec3 airOver(vec3 c,vec2 p){
      float z=texture2D(tDepth,p).r;if(z>=1.)return c;
      vec4 at=uUnview*vec4(vec3(p,z)*2.-1.,1.);vec3 ray=at.xyz/at.w-uEye;float far=length(ray);ray/=far;
      float rise=ray.y*far*.011;float thin=exp(-max(uEye.y,0.)*.011)*(abs(rise)>.001?(1.-exp(-rise))/rise:1.);
      float veil=1.-exp(-pow(far*(uAir*.55+uAirLow*clamp(thin,0.,1.)),1.4));
      vec3 air=skyAt(normalize(vec3(ray.x,max(ray.y,0.),ray.z)),5.);
      // Blue scatters first, so shadows in the distance go blue before anything goes pale.
      return c*(1.-veil)*mix(vec3(1.),vec3(.93,.97,1.),veil)+air*veil*mix(vec3(.74,.88,1.1),vec3(1.),smoothstep(.0,.6,veil));}`;
  /** A smaller copy that remembers how soft each part should be. The air is already in it. */
  const soften = material(
    `${GLSL_LENS}${GLSL_HAZE}uniform sampler2D map;uniform vec2 uDot;
    void main(){vec3 c=vec3(0.);for(int i=0;i<4;i++){vec2 p=vUv+uDot*vec2(i<2?-.5:.5,(i&1)==0?-.5:.5);
        vec3 k=min(texture2D(map,p).rgb,vec3(9.));c+=uAir>0.?airOver(k,p):k;}
      gl_FragColor=vec4(c*.25,softAt(awayAt(vUv)));}`,
    { ...lens, ...haze, map: { value: null }, uDot: { value: new T.Vector2() } },
  );
  /** Points of light open up into discs, as they do through a real lens. */
  const disc = material(
    `uniform sampler2D map;uniform vec2 uDot;
    void main(){vec4 here=texture2D(map,vUv);vec3 c=here.rgb;float all=1.,r=.6;
      for(int i=0;i<${isSmall ? 22 : 40};i++){float a=float(i)*2.39996;r+=${isSmall ? '.62' : '.46'}/r;
        vec4 t=texture2D(map,vUv+vec2(cos(a),sin(a))*uDot*r*${isSmall ? '2.' : '1.9'});
        float reach=r*${isSmall ? '2.' : '1.9'};
        // Something sharp in front doesn't smear over what's behind it.
        float w=smoothstep(reach-1.,reach+1.,t.a>here.a?min(abs(t.a),abs(here.a)*2.):abs(t.a));
        w*=1.+dot(t.rgb,vec3(.25));c+=t.rgb*w;all+=w;}
      gl_FragColor=vec4(c/all,here.a);}`,
    { map: { value: null }, uDot: { value: new T.Vector2() } },
  );
  const print = new T.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: `precision highp float;varying vec2 vUv;
      uniform sampler2D map,tG0,tG1,tG2,tG3,tBeams,tSoft;
      uniform float uGlow,uBeams,uWash,uEdges,uGrade;uniform vec3 uWashColor;${GLSL_LENS}${GLSL_HAZE}
      float grain(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
      void main(){
        vec3 c=texture2D(map,vUv).rgb;
        if(uAir>0.)c=airOver(c,vUv);
        if(uSharp.z>.05){vec4 s=texture2D(tSoft,vUv);
          c=mix(c,s.rgb,smoothstep(.5,2.2,max(abs(softAt(awayAt(vUv))),s.a<0.?-s.a:0.)));}
        vec3 g=texture2D(tG0,vUv).rgb*.30+texture2D(tG1,vUv).rgb*.27+texture2D(tG2,vUv).rgb*.25+texture2D(tG3,vUv).rgb*.24;
        c+=g*uGlow+texture2D(tBeams,vUv).rgb*uBeams;
        vec2 e=vUv-.5;
        c*=1.-uEdges*smoothstep(.12,.62,dot(e,e)*1.25);
        c=mix(c,uWashColor*(1.6-dot(e,e)),uWash);
        if(uGrade>0.){
          // Cool shadows, warm lights, and a little more color in between.
          float l=dot(c,vec3(.25,.6,.15));
          c=mix(vec3(l),c,1.+.10*uGrade);
          c*=mix(vec3(1.),mix(vec3(.93,.985,1.09),vec3(1.035,1.,.955),smoothstep(.02,.55,l)),uGrade);
        }
        gl_FragColor=vec4(max(c,0.),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb+=(grain(gl_FragCoord.xy+fract(uTime)*61.)-.5)*.018;
      }`,
    uniforms: {
      ...lens,
      ...haze,
      tSoft: { value: softs[1].texture },
      uGrade: { value: 0 },
      map: { value: null },
      tG0: { value: null },
      tG1: { value: null },
      tG2: { value: null },
      tG3: { value: null },
      tBeams: { value: null },
      uGlow: { value: 0 },
      uBeams: { value: 0 },
      uWash: { value: 0 },
      uWashColor: { value: new T.Color(1.5, 0.72, 0.27) },
      uEdges: { value: 0.35 },
    },
    depthTest: false,
    depthWrite: false,
  });

  const stage = new T.Scene();
  stage.add(page);
  function pass(material_, to) {
    page.material = material_;
    renderer.setRenderTarget(to);
    renderer.render(stage, camera);
  }

  const size = new T.Vector2();
  function fit() {
    renderer.getDrawingBufferSize(size);
    if (scenePicture.width === size.x && scenePicture.height === size.y) return;
    scenePicture.setSize(size.x, size.y);
    const shrink = (by) => [
      Math.max(2, Math.ceil(size.x / by)),
      Math.max(2, Math.ceil(size.y / by)),
    ];
    glows.forEach((pair, i) => pair.forEach((t) => t.setSize(...shrink(GLOW_SIZES[i]))));
    for (const t of beams) t.setSize(...shrink(4));
    for (const t of softs) t.setSize(...shrink(2));
  }

  return {
    /** Gets the graphics chip ready for what's in the scene, without developing the picture. */
    prepare(scene, view) {
      fit();
      renderer.setRenderTarget(scenePicture);
      renderer.render(scene, view);
      renderer.setRenderTarget(null);
    },
    /**
     * Draws the scene through the camera.
     *
     * @param {object} look
     * @param {number} look.glow
     * @param {number} look.beams
     * @param {T.Vector2} look.from Where the beams come from, from 0 to 1 across the screen.
     * @param {number} look.spread How much of the screen's height is bright enough to make them.
     * @param {number} look.flash From 0 to 1, how far the light has taken over.
     * @param {number} look.edges How dark the corners get.
     * @param {number} [look.air] How much haze there is everywhere, and by the water.
     * @param {number} [look.airLow]
     * @param {number} [look.grade] How far to push the colors, as in a finished film.
     * @param {{far: number, amount: number}} [look.focus] How far away is sharp, and how soft the
     *   rest gets, from 0 to 1.
     */
    draw(scene, view, look) {
      const { glow, beams: beamPower = 0, from, spread, flash = 0, edges } = look;
      const { air = 0, airLow = 0, grade = 0, focus } = look;
      fit();
      renderer.setRenderTarget(scenePicture);
      renderer.render(scene, view);
      lens.uNear.value = view.near;
      lens.uFar.value = view.far;
      haze.uAir.value = air;
      haze.uAirLow.value = airLow;
      haze.uEye.value.copy(view.position);
      haze.uUnview.value.multiplyMatrices(view.matrixWorld, view.projectionMatrixInverse);
      const most = focus ? focus.amount * size.y * (isSmall ? 0.006 : 0.0085) : 0;
      lens.uSharp.value.set(focus?.far ?? 100, most * 3.4, most);
      if (most > 0.05) {
        soften.uniforms.map.value = scenePicture.texture;
        soften.uniforms.uDot.value.set(1 / size.x, 1 / size.y);
        pass(soften, softs[0]);
        disc.uniforms.map.value = softs[0].texture;
        disc.uniforms.uDot.value.set(1 / softs[0].width, 1 / softs[0].height);
        pass(disc, softs[1]);
      }
      bright.uniforms.map.value = scenePicture.texture;
      bright.uniforms.uDot.value.set(1 / size.x, 1 / size.y);
      pass(bright, glows[0][0]);
      if (beamPower > 0.01) {
        smear.uniforms.uFrom.value.copy(from);
        smear.uniforms.map.value = glows[0][0].texture;
        smear.uniforms.uReach.value = 0.7;
        smear.uniforms.uSpread.value.set(size.x / size.y / spread, 1 / spread);
        pass(smear, beams[0]);
        smear.uniforms.map.value = beams[0].texture;
        smear.uniforms.uReach.value = 0.12;
        smear.uniforms.uSpread.value.set(0, 0);
        pass(smear, beams[1]);
      }
      let source = glows[0][0];
      glows.forEach(([a, b], i) => {
        blur.uniforms.map.value = source.texture;
        blur.uniforms.uStep.value.set(1 / a.width, 0);
        pass(blur, b);
        blur.uniforms.map.value = b.texture;
        blur.uniforms.uStep.value.set(0, 1 / a.height);
        pass(blur, a);
        source = glows[i][0];
      });
      const { uniforms: u } = print;
      u.map.value = scenePicture.texture;
      glows.forEach(([a], i) => {
        u[`tG${i}`].value = a.texture;
      });
      u.tBeams.value = beams[1].texture;
      u.uGlow.value = glow;
      u.uBeams.value = beamPower;
      u.uWash.value = flash;
      u.uEdges.value = edges;
      u.uGrade.value = grade;
      pass(print, null);
    },
  };
}
