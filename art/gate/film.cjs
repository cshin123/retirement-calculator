/* Films the gate, one frame at a time, with the same code that draws it on the page but with far
   more detail than a phone could manage. It needs Playwright and ffmpeg, and takes about an hour.
   Use it after changing the gate, from the top folder:

     node art/gate/film.cjs /tmp/film

   It writes the four films to assets/gate/. The names are in src/gate-films.js. */
const { chromium } = require('playwright');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const frames = process.argv[2] ?? '/tmp/film';
const root = path.join(__dirname, '../..');
const SHAPES = { tall: [1080, 1920], wide: [1920, 1080] };
const FPS = 60;
const OPEN_FRAMES = 5.4 * FPS;
/** The gate waits on a loop. The extra at the end is mixed into the start, which hides the join. */
const LOOP_SECONDS = 6;
const MIX_SECONDS = 0.7;

/** What has to be different for filming: [file, from, to]. */
const CHANGES = [
  // Always drawn here, never played from the last film.
  ['src/island/main.js', 'await loadGateFilm()', 'null'],
  // The narrowest phones see the middle of an upright film, so the whole gate has to fit there.
  [
    'src/island/world.js',
    '* (width / height)),',
    '* Math.min(width / height, width < height ? 0.46 : 9)),',
  ],
  ['src/island/world.js', 'isShort = smooth(0.46, 0.56, width / height)', 'isShort = 1'],
  ['src/island/world.js', 'arrivalPace = mix(arrivalPace, dt, 0.12);', 'arrivalPace = dt;'],
  // The boat rocks in time with the loop.
  ['src/island/world.js', 'Math.exp(-waited * 0.16) *', '0 *'],
  ['src/island/world.js', 'Math.sin(time * 0.9) * 0.3', 'Math.sin((time * Math.PI) / 3) * 0.3'],
  [
    'src/island/world.js',
    'Math.sin(time * 0.55) * 0.006',
    'Math.sin((time * Math.PI) / 3 + 1) * 0.006',
  ],
  // Four dots are drawn for each one kept, which is smoother than smoothing only the edges.
  ['src/island/film.js', 'isSmall ? 2 : 4', '0'],
  ['src/island/film.js', 'depthBuffer: samples > 0', 'depthBuffer: true'],
  // The glow is as wide as it looks on a phone.
  ['src/island/film.js', '[4, 8, 16, 32]', '[12, 24, 48, 96]'],
  ['src/island/film.js', 't.setSize(...shrink(4))', 't.setSize(...shrink(12))'],
  [
    'src/island/film.js',
    /void main\(\)\{gl_FragColor=vec4\(\(take\(vUv\+uDot\*vec2\(-1\.,-1\.\)\)[^`]*/,
    'void main(){vec3 c=vec3(0.);for(int y=0;y<6;y++)for(int x=0;x<6;x++)c+=take(vUv+uDot*(vec2(x,y)*2.-5.));gl_FragColor=vec4(c/36.,1.);}',
  ],
];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
function serve(request, response) {
  const name = decodeURIComponent(request.url.split('?')[0]).replace(/\/$/, '/index.html').slice(1);
  let body;
  try {
    body = fs.readFileSync(path.join(root, name));
  } catch {
    response.writeHead(404).end();
    return;
  }
  for (const [file, from, to] of CHANGES) {
    if (file !== name) continue;
    const changed = body.toString().replace(from, () => to);
    if (changed === body.toString()) throw new Error(`${file} has changed: ${from}`);
    body = changed;
  }
  response.writeHead(200, {
    'content-type': TYPES[path.extname(name)] ?? 'application/octet-stream',
  });
  response.end(body);
}

/** Runs in the page: takes over the clock, so that each frame can take as long as it needs. */
function takeOverClock() {
  let waiting = [];
  let now = 1000;
  window.requestAnimationFrame = (draw) => waiting.push(draw);
  window.cancelAnimationFrame = () => {};
  window.isDrawing = true;
  for (const name of [
    'drawElements',
    'drawArrays',
    'drawElementsInstanced',
    'drawArraysInstanced',
  ]) {
    const draw = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function (...values) {
      if (window.isDrawing) draw.apply(this, values);
    };
  }
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (type, options) {
    const isGl = type.startsWith('webgl');
    return getContext.call(this, type, isGl ? { ...options, preserveDrawingBuffer: true } : options);
  };
  window.isReady = () => waiting.length > 0;
  window.next = (seconds) => {
    now += seconds * 1000;
    const due = waiting;
    waiting = [];
    for (const draw of due) draw(now);
  };
  let photo;
  window.takePhoto = (width, height) => {
    photo ??= Object.assign(document.createElement('canvas'), { width, height });
    const context = photo.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(document.getElementById('view'), 0, 0, width, height);
    return photo.toDataURL('image/jpeg', 1).split(',')[1];
  };
}

async function shoot(browser, port, shape) {
  const [width, height] = SHAPES[shape];
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  await page.addInitScript(takeOverClock);
  page.setDefaultTimeout(600_000);
  await page.route(/fonts\.g/, (route) => route.abort());
  await page.goto(`http://localhost:${port}/3d/`);
  await page.waitForFunction(() => window.isReady(), null, { polling: 200 });
  const skip = (count) =>
    page.evaluate((n) => {
      window.isDrawing = false;
      for (let i = 0; i < n; i++) window.next(1 / 60);
      window.isDrawing = true;
    }, count);
  const take = async (name, count, every) => {
    for (let i = 0; i < count; i++) {
      if (every > 1) await skip(every - 1);
      const photo = await page.evaluate(
        ([w, h]) => {
          window.next(1 / 60);
          return window.takePhoto(w, h);
        },
        [width, height],
      );
      const file = `${shape}-${name}-${String(i).padStart(4, '0')}.jpg`;
      fs.writeFileSync(path.join(frames, file), Buffer.from(photo, 'base64'));
    }
  };
  await skip(600);
  await take('wait', Math.round((LOOP_SECONDS + MIX_SECONDS) * 30), 2);
  await page.evaluate(() => document.getElementById('enter').click());
  await take('open', OPEN_FRAMES, 1);
  await page.close();
}

function encode(shape, name) {
  const isLoop = name === 'wait';
  const rate = isLoop ? 30 : FPS;
  const mix = `[0]split[a][b];[a]trim=start=${MIX_SECONDS},setpts=PTS-STARTPTS[rest];[b]trim=end=${MIX_SECONDS},setpts=PTS-STARTPTS[start];[rest][start]xfade=duration=${MIX_SECONDS}:offset=${LOOP_SECONDS - MIX_SECONDS},`;
  const color =
    'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p';
  const input = ['-framerate', rate, '-i', path.join(frames, `${shape}-${name}-%04d.jpg`)];
  const look = ['-crf', isLoop ? 28 : 27, '-preset', 'veryslow', '-tune', 'film'];
  // Phones' video chips stop at level 4.2.
  const tags =
    '-level 4.2 -refs 4 -color_primaries bt709 -color_trc bt709 -colorspace bt709 -movflags +faststart';
  const { status } = spawnSync(
    'ffmpeg',
    [
      '-y',
      ...input,
      '-filter_complex',
      (isLoop ? mix : '[0]') + color,
      '-c:v',
      'libx264',
      ...look,
      ...tags.split(' '),
      path.join(root, `assets/gate/gate-${shape}-${name}.mp4`),
    ].map(String),
    { stdio: 'inherit' },
  );
  if (status !== 0) throw new Error(`ffmpeg stopped with ${status}`);
}

async function main() {
  fs.mkdirSync(frames, { recursive: true });
  const server = http.createServer(serve);
  await new Promise((resolve) => {
    server.listen(0, resolve);
  });
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  await Promise.all(
    Object.keys(SHAPES).map((shape) => shoot(browser, server.address().port, shape)),
  );
  await browser.close();
  server.close();
  for (const shape of Object.keys(SHAPES)) for (const name of ['wait', 'open']) encode(shape, name);
}

main();
