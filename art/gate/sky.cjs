// Paints the night sky over the gate: clouds lit from behind by the moon, and a faint aurora.
// Each dot is worked out by walking through the clouds, which is far too slow for the page.
//   node sky.cjs <night.raw> [width], then python pack_sky.py <night.raw> <night.webp>
const { chromium } = require('playwright');
const fs = require('fs');

const FRAGMENT = `#version 300 es
precision highp float;out vec4 o;uniform vec2 uSize;uniform vec3 uMoon;
float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p,int n){float a=.5,s=0.;for(int i=0;i<n;i++){s+=a*n3(p);p=p*2.03+vec3(7.1,3.3,5.7);a*=.5;}return s;}
const float LOW=1.2,HIGH=5.6;
float density(vec3 p,int n){
  float y=(p.y-LOW)/(HIGH-LOW);if(y<0.||y>1.)return 0.;
  float where=fbm(vec3(p.x*.085+OX,0.,p.z*.085+OZ),4);
  float cover=smoothstep(.40,.60,where);
  // Flat below, heaped above.
  float shape=smoothstep(0.,.06,y)*smoothstep(1.,.25,y/max(cover,.05));
  float d=cover*shape*1.25-(1.-fbm(p*vec3(.95,1.1,.95)+vec3(2.,0.,5.),n))*.98;
  return clamp(d*2.6,0.,1.);}
vec3 aurora(vec3 d){
  vec3 sum=vec3(0.);float a=atan(d.x,-d.z);
  for(int i=0;i<2;i++){float k=float(i);
    float line=.30+.13*k+.09*sin(a*2.1+k*2.6+.6)+.05*sin(a*5.3+k);
    float up=(asin(d.y)-line);
    float ray=.35+.65*pow(fbm(vec3(a*(26.+k*9.),k*7.,1.),3),1.6)*1.8;
    float body=smoothstep(-.012,.03,up)*exp(-max(up,0.)*(7.-2.*k));
    float on=smoothstep(.25,.75,fbm(vec3(a*1.7+k*5.,2.,k),3)*1.3);
    sum+=mix(vec3(.05,.75,.5),vec3(.28,.16,.62),smoothstep(.02,.3,up))*body*ray*on;}
  return sum;}
void main(){
  vec2 q=vec2(gl_FragCoord.x/uSize.x,gl_FragCoord.y/uSize.y);
  float az=(q.x-.5)*3.14159265,el=q.y*1.0471976;
  vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));
  float m=max(dot(d,uMoon),0.);
  vec3 sky=mix(vec3(.030,.085,.155),vec3(.0045,.0125,.042),pow(smoothstep(0.,.75,d.y),.55));
  sky+=vec3(.10,.17,.25)*(pow(m,40.)*.30+pow(m,7.)*.10);
  sky+=aurora(d)*.13;
  // Thin, high cloud.
  vec2 c=d.xz/(d.y+.10);float thin=fbm(vec3(c.x*1.1+fbm(vec3(c*.7,3.),3)*2.,c.y*2.6,4.),6);
  thin=smoothstep(.48,.85,thin)*smoothstep(.05,.25,d.y)*.5;
  sky=mix(sky,vec3(.05,.085,.13)+vec3(.5,.62,.75)*(pow(m,30.)*.5+pow(m,300.)),thin);
  // The heaped clouds, on a round earth so that they sink toward the horizon.
  float R=420.;float b=R*d.y;
  float t0=-b+sqrt(b*b+2.*R*LOW+LOW*LOW),t1=-b+sqrt(b*b+2.*R*HIGH+HIGH*HIGH);
  t1=min(t1,t0+26.);float far=smoothstep(95.,30.,t0);
  float through=1.;vec3 lit=vec3(0.);const int N=110;float dt=(t1-t0)/float(N);
  float t=t0+dt*h3(vec3(gl_FragCoord.xy,1.));
  float g=.72;float phase=.35+1.5*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5)*.25;
  for(int i=0;i<N;i++){
    vec3 p=d*t;float y=length(p+vec3(0.,R,0.))-R;vec3 at=vec3(p.x,y,p.z);
    float s=density(at,8);
    if(s>.004){
      float deep=0.;for(int j=1;j<=6;j++){float l=.09*float(j*j)*.45;deep+=density(at+uMoon*l,4)*.09*float(j)*.9;}
      float high=(y-LOW)/(HIGH-LOW);
      vec3 light=vec3(.62,.78,1.)*(exp(-deep*7.)*phase+exp(-deep*1.6)*.10)*1.05;
      vec3 soft=mix(vec3(.007,.018,.042),vec3(.022,.045,.085),high);
      float a=1.-exp(-s*dt*3.4);
      lit+=through*a*(light*(1.-exp(-s*6.))*.8+soft);through*=1.-a;
      if(through<.01)break;}
    t+=dt;}
  lit=mix(lit,vec3(.030,.085,.155)*(1.-through),1.-far*.85);
  vec3 color=sky*through+lit;
  // Haze on the horizon.
  color=mix(color,vec3(.032,.088,.155),exp(-d.y*22.)*.8);
  o=vec4(pow(clamp(color/1.6,0.,1.),vec3(1./2.4)),through*(1.-thin)*(1.-exp(-d.y*14.)));}`;

(async () => {
  const [file, width = '2048', ox = '3.2', oz = '8.0'] = process.argv.slice(2);
  const w = Number(width),
    h = Math.round(w * 0.375);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  page.on('console', (m) => /ERROR/.test(m.text()) && console.log(m.text().slice(0, 600)));
  const rows = await page.evaluate(
    async ([source, w, h]) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = 32;
      const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: false });
      const program = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, source]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, text.replace('gl_FragCoord.y/uSize.y', '(gl_FragCoord.y+uRow)/uSize.y').replace('uniform vec2 uSize;', 'uniform vec2 uSize;uniform float uRow;'));
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.log(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(gl.getUniformLocation(program, 'uSize'), w, h);
      const [az, el] = [-6.6, 13.6].map((v) => (v * Math.PI) / 180);
      gl.uniform3f(gl.getUniformLocation(program, 'uMoon'), Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
      const all = new Uint8Array(w * h * 4);
      const strip = new Uint8Array(w * 32 * 4);
      for (let y = 0; y < h; y += 32) {
        gl.uniform1f(gl.getUniformLocation(program, 'uRow'), y);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, w, 32, gl.RGBA, gl.UNSIGNED_BYTE, strip);
        const take = Math.min(32, h - y);
        for (let r = 0; r < take; r++) all.set(strip.subarray(r * w * 4, (r + 1) * w * 4), (h - 1 - y - r) * w * 4);
        await new Promise((k) => setTimeout(k));
      }
      let text = '';
      for (let i = 0; i < all.length; i += 32768) text += String.fromCharCode(...all.subarray(i, i + 32768));
      return btoa(text);
    },
    [FRAGMENT.replace('OX', Number(ox).toFixed(2)).replace('OZ', Number(oz).toFixed(2)), w, h],
  );
  fs.writeFileSync(file, Buffer.from(rows, 'base64'));
  console.log(w, h);
  await browser.close();
})();
