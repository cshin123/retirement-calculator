import * as T from '../../vendor/three-0.160.0/three.module.min.js';

/* What a film camera adds: bright things glow, light streams past the edges of what blocks it, and
   the corners fall off a little. It draws the scene to a picture first, so it's only used on the
   way in, where there's little else to draw. */

const VERTEX = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';

/** How much smaller each round of the glow is than the screen. */
const GLOW_SIZES = [4, 8, 16, 32];

export function createFilm(renderer, { isSmall }) {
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
  const print = new T.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: `varying vec2 vUv;uniform sampler2D map,tG0,tG1,tG2,tG3,tBeams;
      uniform float uGlow,uBeams,uFlash,uEdges,uTime;uniform vec3 uFlashColor;
      float grain(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
      void main(){
        vec3 c=texture2D(map,vUv).rgb;
        vec3 g=texture2D(tG0,vUv).rgb*.30+texture2D(tG1,vUv).rgb*.27+texture2D(tG2,vUv).rgb*.25+texture2D(tG3,vUv).rgb*.24;
        c+=g*uGlow+texture2D(tBeams,vUv).rgb*uBeams;
        vec2 e=vUv-.5;
        c*=1.-uEdges*smoothstep(.12,.62,dot(e,e)*1.25);
        c=mix(c,uFlashColor*(1.6-dot(e,e)),uFlash);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb+=(grain(gl_FragCoord.xy+fract(uTime)*61.)-.5)*.018;
      }`,
    uniforms: {
      map: { value: null },
      tG0: { value: null },
      tG1: { value: null },
      tG2: { value: null },
      tG3: { value: null },
      tBeams: { value: null },
      uGlow: { value: 0 },
      uBeams: { value: 0 },
      uFlash: { value: 0 },
      uFlashColor: { value: new T.Color(1.5, 0.72, 0.27) },
      uEdges: { value: 0.35 },
      uTime: { value: 0 },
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
  }

  return {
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
     */
    draw(scene, view, { glow, beams: beamPower, from, spread, flash, edges, time }) {
      fit();
      renderer.setRenderTarget(scenePicture);
      renderer.render(scene, view);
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
      u.uFlash.value = flash;
      u.uEdges.value = edges;
      u.uTime.value = time;
      pass(print, null);
    },
    /** Lets go of the pictures, which are large. They come back if it's needed again. */
    rest() {
      for (const t of [scenePicture, ...glows.flat(), ...beams]) t.setSize(4, 4);
    },
  };
}
