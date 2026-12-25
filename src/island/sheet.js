import * as T from '../../vendor/three-0.160.0/three.module.min.js';

/** Seconds for the page to be pulled through the gate. */
export const SWALLOW_SECONDS = 2;

/**
 * The page the visitor came from, as a sheet in front of the camera that twists and drains away
 * into one point on the screen.
 */
export function createSheet() {
  const uniforms = {
    map: { value: null },
    uProgress: { value: 0 },
    uPoint: { value: new T.Vector2() },
    uAspect: { value: 1 },
  };
  const mesh = new T.Mesh(
    new T.PlaneGeometry(2, 2, 40, 64),
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: `uniform float uProgress,uAspect;uniform vec2 uPoint;varying vec2 vUv;varying float vPull;
        void main(){
          vUv=uv;
          vec2 away=(position.xy-uPoint)*vec2(uAspect,1.);
          float reach=length(away),farthest=length((abs(uPoint)+1.)*vec2(uAspect,1.));
          // What's nearest the point goes first, and the corners are dragged in after it.
          float pull=clamp(uProgress*1.75-.75*reach/farthest,0.,1.);
          pull=pull*pull*(3.-2.*pull);
          float ripple=sin(reach*11.-uProgress*22.)*.035*smoothstep(0.,.12,uProgress)*(1.-pull);
          float turn=pull*pull*3.6;
          vec2 bent=away*(1.+ripple)*pow(1.-pull,1.35);
          bent=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*bent;
          vPull=pull;
          gl_Position=vec4(uPoint+bent/vec2(uAspect,1.),0.,1.);
        }`,
      fragmentShader: `uniform sampler2D map;varying vec2 vUv;varying float vPull;
        void main(){
          vec3 c=texture2D(map,vUv).rgb;
          c=mix(c,vec3(1.,.62,.24),smoothstep(.25,.95,vPull)*.75);
          gl_FragColor=vec4(c,1.-smoothstep(.9,1.,vPull));
          #include <colorspace_fragment>
        }`,
      side: T.DoubleSide,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.visible = false;
  let seconds = 0;

  return {
    mesh,
    get isShowing() {
      return mesh.visible;
    },
    /** @param {HTMLImageElement} image */
    show(image) {
      const texture = new T.Texture(image);
      texture.colorSpace = T.SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = T.LinearFilter;
      texture.needsUpdate = true;
      uniforms.map.value = texture;
      uniforms.uProgress.value = 0;
      seconds = 0;
      mesh.visible = true;
    },
    /** Pulls the sheet a little further in, to a point from -1 to 1 across the screen. */
    move(dt, point, aspect) {
      seconds += dt;
      uniforms.uProgress.value = Math.min(1, seconds / SWALLOW_SECONDS);
      uniforms.uPoint.value.set(point.x, point.y);
      uniforms.uAspect.value = aspect;
      if (seconds < SWALLOW_SECONDS) return;
      mesh.visible = false;
      uniforms.map.value.dispose();
      uniforms.map.value = null;
    },
  };
}
