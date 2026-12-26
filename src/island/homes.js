import * as T from '../../vendor/three-0.160.0/three.module.min.js';

/* The house, the lighthouse and the lamp posts, built board by board by art/island/homes.py. */

const FILE = new URL('../../assets/island/homes.bin.gz', import.meta.url);

/** The shapes by name, or null if they can't be had. */
export async function loadHomes() {
  try {
    const response = await fetch(FILE);
    if (!response.ok) throw new Error(`${response.status} for ${FILE}`);
    const open = response.body.pipeThrough(new DecompressionStream('gzip'));
    return unpack(await new Response(open).arrayBuffer());
  } catch (error) {
    console.warn(error);
    return null;
  }
}

/** Reads what homes.py wrote: a note about each shape, then its numbers. */
function unpack(buffer) {
  const noteLength = new DataView(buffer).getUint32(0, true);
  const notes = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, noteLength)));
  let at = 4 + noteLength;
  const take = (length) => new Uint8Array(buffer, (at += length) - length, length);
  const shapes = {};
  for (const { name, faces, low, high } of notes) {
    const corners = faces * 4;
    const places = new Uint16Array(take(corners * 6).slice().buffer),
      colors = take(corners * 4),
      ways = new Int8Array(take(faces * 3).slice().buffer),
      kinds = take(faces);
    const position = new Float32Array(corners * 3),
      normal = new Int8Array(corners * 4),
      color = new Uint8Array(corners * 4),
      kind = new Uint8Array(corners),
      index = new Uint32Array(faces * 6);
    for (let i = 0; i < corners; i++) {
      const face = i >> 2;
      for (let axis = 0; axis < 3; axis++) {
        const share = places[axis * corners + i] / 65535;
        position[i * 3 + axis] = low[axis] + (high[axis] - low[axis]) * share;
        normal[i * 4 + axis] = ways[axis * faces + face];
      }
      for (let c = 0; c < 4; c++) color[i * 4 + c] = colors[c * corners + i];
      kind[i] = kinds[face];
    }
    for (let i = 0; i < faces; i++) {
      const a = i * 4;
      index.set([a, a + 1, a + 2, a, a + 2, a + 3], i * 6);
    }
    const shape = new T.BufferGeometry();
    shape.setAttribute('position', new T.BufferAttribute(position, 3));
    shape.setAttribute('normal', new T.BufferAttribute(normal, 4, true));
    shape.setAttribute('aPaint', new T.BufferAttribute(color, 4, true));
    shape.setAttribute('aKind', new T.BufferAttribute(kind, 1));
    shape.setIndex(new T.BufferAttribute(index, 1));
    shapes[name] = shape;
  }
  // Padding keeps everything on whole numbers of bytes, so there's nothing left over to read.
  return shapes;
}

/**
 * Paint, wood, brick, iron and glass, all in one material.
 *
 * @param {object} photos
 * @param {Record<string, {value: unknown}>} uniforms The sky's colors, and `uLit`, how brightly
 *   the windows shine.
 */
export function homeMaterial(photos, uniforms) {
  const material = new T.MeshLambertMaterial({ side: T.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      tGround: { value: photos.ground },
      tRock: { value: photos.rock },
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aPaint;attribute float aKind;
        varying vec4 vPaint;varying vec3 vO,vON,vToEye,vWay;flat varying float vKind;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vPaint=aPaint;vKind=aKind;vO=transformed;vON=normal;
        mat3 turn=mat3(modelMatrix);
        #ifdef USE_INSTANCING
          turn=turn*mat3(instanceMatrix);
        #endif
        vWay=turn*normal;
        vToEye=(viewMatrix*vec4(0.,0.,0.,1.)).xyz-mvPosition.xyz;
        vToEye=cameraPosition-(inverse(viewMatrix)*mvPosition).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vPaint;varying vec3 vO,vON,vToEye,vWay;flat varying float vKind;
        uniform sampler2D tGround,tRock;uniform float uLit;uniform vec3 uTop,uLow,uTowardSun;`,
      )
      .replace(
        '#include <color_fragment>',
        `diffuseColor.rgb=pow(vPaint.rgb,vec3(2.2));
        bool isLit=vKind>3.5;
        vec2 q=abs(vON.x)>.6?vO.zy:abs(vON.y)>.6?vO.xz:vO.xy;
        if(vKind>.5&&vKind<1.5)diffuseColor.rgb*=mix(1.,texture2D(tGround,q*vec2(.21,.6)).r*1.1+.45,.38);
        else if(vKind>1.5&&vKind<2.5)diffuseColor.rgb*=mix(vec3(1.),texture2D(tRock,q*.31).rgb*2.1,.55);
        else if(vKind<.5)diffuseColor.rgb*=mix(1.,texture2D(tGround,q*.4).r*2.,.3);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 way=normalize(vWay),eyeward=normalize(vToEye);if(dot(way,eyeward)<0.)way=-way;
        if(isLit){
          // Glass: the room inside, and the sky on the outside of it.
          vec3 back=reflect(-eyeward,way);
          float edge=.10+.9*pow(1.-max(dot(way,eyeward),0.),4.);
          vec3 sky=mix(uLow,uTop,smoothstep(-.1,.6,back.y))+vec3(1.,.72,.45)*pow(max(dot(back,uTowardSun),0.),60.)*4.;
          bool isLamp=vPaint.r>vPaint.b*1.4;
          vec3 room=vec3(1.,.55,.20)*(isLamp?1.7:.75+.5*smoothstep(1.,-.6,fract(vO.y*.45)))*uLit;
          diffuseColor.rgb=isLamp?vec3(.6,.4,.2):vec3(.02,.03,.035);
          totalEmissiveRadiance+=room*(isLamp?2.2:1.)+sky*edge*(isLamp?.2:.8);
        }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float open=smoothstep(.0,.85,vPaint.a);
        reflectedLight.directDiffuse*=mix(.45,1.,smoothstep(.02,.3,vPaint.a));
        reflectedLight.indirectDiffuse*=mix(vec3(.20,.16,.16),vec3(1.08),open);
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*reflectedLight.directDiffuse*(1.-open)*.4;
        if(vKind>2.5&&vKind<3.5){
          vec3 h=normalize(eyeward+uTowardSun);
          reflectedLight.directDiffuse+=directLight.color*pow(max(dot(way,h),0.),30.)*.10;
          reflectedLight.indirectDiffuse+=uLow*pow(1.-max(dot(way,eyeward),0.),3.)*.18;
        }`,
      );
  };
  return material;
}
