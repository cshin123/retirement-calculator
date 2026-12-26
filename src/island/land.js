import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { GLSL_NOISE, noiseUniform } from './finish.js';
import { GLSL_LAND } from './terrain.js';

/* What the carved ground is made of: rock, scree, snow, grass, sand and the trail. */

const LIFT = `
  vec2 landAt=(position.xz-uLandBox.xy)/uLandBox.zw;
  vec3 transformed=vec3(position.x,landTexel(ivec2(landAt*vec2(textureSize(tLand,0)))),position.z);`;

const VERTEX_COMMON = `${GLSL_LAND}
  uniform sampler2D tFace;varying vec3 vW;`;

const FRAGMENT_COMMON = `
  varying vec3 vW;uniform sampler2D tFace,tRock,tCliff,tGround,tShade;uniform vec4 uLandBox;
  uniform float uStep,uNight,uWork,uStormy,uClock,uWarm;uniform vec4 uTrail;uniform vec3 uTowardSun;
  float gLine,gOpen,gSnow,gWet;vec3 gN;${GLSL_NOISE}
  // The bigger of two sides wins, so the pattern stays crisp where they meet.
  vec4 cliffAt(vec3 p,vec2 w,float s,out vec3 bump){
    vec4 a=texture2D(tCliff,p.zy*s),b=texture2D(tCliff,p.xy*s+.37);
    vec2 k=max(vec2(a.z,b.z)*.35+w-max(a.z*.35+w.x,b.z*.35+w.y)+.18,0.);k/=k.x+k.y;
    vec2 m=a.xy*2.-1.,n=b.xy*2.-1.;
    bump=vec3(n.x*k.y,m.y*k.x+n.y*k.y,m.x*k.x);return a*k.x+b*k.y;}`;

const colors = (isSmall) => `
  vec2 at=(vW.xz-uLandBox.xy)/uLandBox.zw;
  vec4 face=texture2D(tFace,at);
  vec3 wn=normalize(vec3(face.x,sqrt(max(.02,1.-dot(face.xy,face.xy))),face.y));
  gOpen=face.w;
  float n1=vn(vW.xz*.16+vW.y*.05),n2=vn(vW.xz*.6+vec2(vW.y*.3)),n4=vn(vW.xz*.045+9.);
  vec2 w=pow(abs(wn.xz)+.02,vec2(4.));w/=w.x+w.y;
  float steep=1.-wn.y;
  vec3 bump,bump2;
  vec4 cliff=cliffAt(vW,w,.052,bump);
  ${isSmall ? 'vec4 far=vec4(.5);bump2=vec3(0.);' : 'vec4 far=cliffAt(vW+3.,w,.0135,bump2);'}
  ${
    isSmall
      ? `vec3 photo=texture2D(tRock,vec2(vW.x+vW.z,vW.y)*.09).rgb*2.;
  vec3 turf=texture2D(tGround,vW.xz*.11).rgb*2.,turf2=vec3(.8+.4*n4);`
      : `vec3 photo=(texture2D(tRock,vW.zy*.11).rgb*w.x+texture2D(tRock,vW.xy*.11).rgb*w.y)*2.;
  vec3 turf=texture2D(tGround,vW.xz*.11).rgb*2.,turf2=texture2D(tGround,vW.xz*.031+.37).rgb*2.;`
  }
  vec4 pebbles=texture2D(tCliff,vW.xz*.16);
  float grain=dot(photo,vec3(.33))-1.;

  // Rock: grey and warm beds, darker in the cracks, stained where water runs down.
  float bed=vW.y*.30+vW.x*.018-vW.z*.01+(n1-.5)*1.1+(cliff.z-.5)*.35;
  float layer=vn(vec2(bed*1.5,3.)),thin=vn(vec2(bed*5.,8.));
  vec3 stone=mix(vec3(.205,.165,.15),vec3(.44,.335,.255),smoothstep(.15,.85,layer));
  stone=mix(stone,vec3(.52,.43,.35),smoothstep(.62,.95,thin)*.5);
  stone=mix(stone,vec3(.27,.255,.265),smoothstep(.45,.8,n4)*.55);
  stone*=mix(vec3(1.),photo,.55)*(.55+.75*cliff.z)*(.5+.85*cliff.w)*(.72+.56*far.z);
  float streak=vn(vec2(dot(vW.xz,vec2(wn.z,-wn.x))*.9+n1*2.,vW.y*.05));
  stone*=1.-.35*smoothstep(.55,.85,streak)*smoothstep(.35,.6,steep);

  // Grass: deep in the hollows, sunlit and drier on the rises.
  float lush=n1*.55+n4*.5;
  vec3 grass=mix(vec3(.040,.085,.022),vec3(.125,.165,.035),smoothstep(.25,.8,lush));
  grass=mix(grass,vec3(.24,.20,.065),smoothstep(.6,.95,n2*.45+n4*.65)*.6);
  grass=mix(grass,vec3(.115,.125,.06),smoothstep(12.,26.,vW.y)*.7);
  grass*=mix(1.,turf.r,.8)*mix(1.,turf2.r,.6);
  float rock=smoothstep(.20,.32,steep+(cliff.z-.5)*.14+(n1-.5)*.16+grain*.06+smoothstep(13.,30.,vW.y)*.17);
  // Loose stones gather below the cliffs, on slopes too steep for grass.
  float scree=smoothstep(.14,.22,steep+(n2-.5)*.1)*(1.-smoothstep(.27,.36,steep+(cliff.z-.5)*.1))
    *smoothstep(4.,9.,vW.y+(n1-.5)*6.)*smoothstep(.35,.6,n1*.5+n4*.6);
  vec3 stones=vec3(.33,.275,.23)*(.45+1.1*pebbles.z)*mix(vec3(1.),turf,.5);
  vec3 col=mix(mix(grass,stones,scree),stone,rock);
  float moss=smoothstep(.62,.4,steep)*smoothstep(.48,.68,cliff.z*.5+n2*.35+turf2.r*.15)*smoothstep(24.,9.,vW.y)*rock;
  col=mix(col,grass*1.1,moss*.75);

  // Sand, darker and shining where the waves reach.
  float beach=smoothstep(2.7,1.5,vW.y+(n1-.5)*1.5+(turf.r-1.)*.4)*(1.-smoothstep(.30,.48,steep));
  vec3 sand=vec3(.62,.455,.285)*mix(1.,turf.g,.5)*(.88+.24*n2);
  float ripple=sin(vW.y*8.+n1*9.+n2*2.);
  sand*=1.+.03*ripple;
  float swash=.42+.22*sin(uClock*.55+n4*9.);
  gWet=smoothstep(swash+.35,swash-.2,vW.y+(n2-.5)*.25);
  sand*=mix(1.,.8,smoothstep(1.3,.6,vW.y+(n2-.5)*.3));
  sand=mix(sand,vec3(.225,.16,.105),gWet*.8);
  col=mix(col,sand,beach);
  // Rocks by the water are dark and wet, with a green edge.
  float tide=smoothstep(1.5,.5,vW.y+(n2-.5)*.8)*(1.-beach);
  col=mix(col,col*vec3(.36,.38,.36)+vec3(.004,.01,.004),tide);

  // Snow lies on the ledges and in the hollows, and slides off what's steep or in the wind.
  float cold=smoothstep(22.,33.,vW.y+(n1-.5)*8.+(1.-gOpen)*7.+(n4-.5)*6.);
  gSnow=cold*smoothstep(.60,.40,steep+(cliff.z-.5)*.24+grain*.05-smoothstep(32.,44.,vW.y)*.06);
  col=mix(col,vec3(.80,.835,.90)*(.96+.06*turf.r),gSnow);

  // The trail follows the ridge.
  float tx=vW.x,mid=10.*sin(tx*.035)+4.*sin(tx*.08+1.),lean=.35*cos(tx*.035)+.32*cos(tx*.08+1.);
  float off=abs(vW.z-mid)/sqrt(1.+lean*lean);
  float edge=off+(vn(vW.xz*2.1)-.5)*.42+(vn(vW.xz*6.)-.5)*.16;
  float trail=smoothstep(.98,.80,edge)*step(uTrail.x,tx)*step(tx,uTrail.y)*smoothstep(.1,.4,vW.y);
  vec3 earth=mix(vec3(.47,.30,.165),vec3(.60,.52,.41),step(uWork,(tx-uTrail.x)/(uTrail.y-uTrail.x)));
  earth*=mix(1.,${isSmall ? 'turf.g' : 'texture2D(tGround,vW.xz*.22).g*2.'},.85)*mix(1.,.68,smoothstep(.45,.95,edge))*(.8+.4*n2);
  col=mix(col,earth,trail);
  rock*=1.-trail;gSnow*=1.-trail;

  col*=mix(.5,1.,smoothstep(-2.5,.4,vW.y));
  float shade=texture2D(tShade,at).r;
  gOpen*=1.-.62*shade;col*=1.-.38*shade*(1.-gSnow);

  // Lines of equal money.
  float lv=(vW.y-SHORE_LINE)/uStep;
  gLine=(1.-smoothstep(.3,1.25,abs(fract(lv+.5)-.5)/max(fwidth(lv),1e-4)))*step(.5,lv)*smoothstep(.5,.12,fwidth(lv));
  col=mix(col,vec3(1.,.80,.52),gLine*.30);

  float bumpy=rock*(1.-gSnow*.8);
  gN=normalize(wn+(bump*.75+bump2*.6)*bumpy
    +vec3(turf.r-1.,0.,turf2.r-1.)*.3*(1.-rock)*(1.-beach)*(1.-gSnow)
    +(pebbles.xzy*2.-1.)*vec3(.6,0.,.6)*scree*(1.-rock)
    +vec3(.05,0.,.12)*ripple*beach*(1.-gWet));
  diffuseColor.rgb=col;`;

/** Light that bounces, and the shine on wet sand and snow. */
const LIGHTS = `
  #include <lights_fragment_end>
  float drift=vn(vW.xz*.021+vec2(uClock*.035,uClock*.012))*.65+vn(vW.xz*.06+vec2(uClock*.05,0.))*.35;
  float sunny=mix(1.,smoothstep(.28,.62,drift)*.55+.45,1.-uNight);
  reflectedLight.directDiffuse*=sunny*mix(.75,1.,smoothstep(.15,.6,gOpen));
  // In the corners, light arrives after bouncing off warm ground.
  reflectedLight.indirectDiffuse*=mix(vec3(.13,.10,.10),vec3(1.),gOpen*gOpen);
  reflectedLight.indirectDiffuse+=diffuseColor.rgb*reflectedLight.directDiffuse*(1.-gOpen)*.5;
  {
    vec3 toEye=normalize(cameraPosition-vWorld);
    vec3 h=normalize(toEye+uTowardSun);
    float glint=pow(max(dot(gN,h),0.),42.)*(gWet*.5+gSnow*.10);
    float fres=pow(1.-max(dot(normalize(mix(vec3(0.,1.,0.),gN,.4)),toEye),0.),4.)*gWet;
    reflectedLight.directSpecular+=directLight.color*glint*sunny;
    reflectedLight.indirectSpecular+=ambientLightColor*fres*.22;
  }`;

/** The same land for the reflection in the water, where nobody can make out more than this. */
const PLAIN = `
  vec4 face=texture2D(tFace,(vW.xz-uLandBox.xy)/uLandBox.zw);
  vec3 wn=normalize(vec3(face.x,sqrt(max(.02,1.-dot(face.xy,face.xy))),face.y));
  float n1=vn(vW.xz*.16+vW.y*.05),steep=1.-wn.y;
  vec3 col=mix(vec3(.085,.125,.03),vec3(.27,.21,.17)*(.7+.6*vn(vec2(vW.y*.45,3.))),smoothstep(.2,.32,steep+(n1-.5)*.2));
  col=mix(col,vec3(.55,.41,.26),smoothstep(2.7,1.5,vW.y)*smoothstep(.48,.3,steep));
  col=mix(col,vec3(.8,.83,.9),smoothstep(22.,33.,vW.y+(n1-.5)*8.)*smoothstep(.6,.4,steep));
  diffuseColor.rgb=col*(.3+.7*face.w);`;

/**
 * @param {object} options
 * @param {object} options.photos
 * @param {ReturnType<import('./terrain.js').createTerrain>} options.terrain
 * @param {Record<string, {value: unknown}>} options.uniforms
 */
export function createLand({ photos, terrain, uniforms, shore, isSmall }) {
  const lift = (shader) => {
    Object.assign(shader.uniforms, terrain.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_COMMON}varying vec3 vWorld;`)
      .replace('#include <begin_vertex>', LIFT)
      .replace(
        '#include <beginnormal_vertex>',
        `vec2 tilt=textureLod(tFace,(position.xz-uLandBox.xy)/uLandBox.zw,1.).xy;
         vec3 objectNormal=vec3(tilt.x,sqrt(max(.02,1.-dot(tilt,tilt))),tilt.y);`,
      );
  };
  const material = new T.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    lift(shader);
    Object.assign(shader.uniforms, noiseUniform(), uniforms, {
      tRock: { value: photos.rock },
      tCliff: { value: photos.cliff },
      tGround: { value: photos.ground },
    });
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvW=transformed;vWorld=(modelMatrix*vec4(transformed,1.)).xyz;',
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;${FRAGMENT_COMMON}`)
      .replace('#include <color_fragment>', colors(isSmall).replace('SHORE_LINE', shore.toFixed(2)))
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal=normalize((viewMatrix*vec4(gN,0.)).xyz);',
      )
      .replace('#include <lights_fragment_end>', LIGHTS)
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.8,.5)*gLine*uNight*.6;',
      );
  };
  const land = new T.Mesh(terrain.ground, material);
  land.castShadow = land.receiveShadow = true;
  land.frustumCulled = false;
  const plain = new T.MeshLambertMaterial();
  plain.onBeforeCompile = (shader) => {
    lift(shader);
    Object.assign(shader.uniforms, noiseUniform());
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvW=transformed;',
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vW;uniform sampler2D tFace;uniform vec4 uLandBox;${GLSL_NOISE}`,
      )
      .replace('#include <color_fragment>', PLAIN);
  };
  // Made by the same steps, so the two need telling apart.
  plain.customProgramCacheKey = () => 'plain-land';
  land.userData = { full: material, plain };
  land.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
  land.customDepthMaterial.onBeforeCompile = lift;
  return land;
}
