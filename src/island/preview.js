import { analyze } from '../analysis.js';
import { Store } from '../store.js';
import { byId, prefersLessMotion } from '../ui/dom.js';
import { loadFinish } from './finish.js';
import { FIRST_LOOKS } from './looks.js';
import { milestones, planOnIsland } from './plans.js';
import { createWorld } from './world.js';

/* Two drawings of the same island, today's look and the new one, with a switch between them.
   Only the one on show is drawn, so the speed shown is what that look would run at. */

const NAMES = { before: 'Today', after: 'New look' };
const isSmall = window.matchMedia('(max-width: 859px)').matches;

const worlds = {};
const speeds = {};
let showing = 'after';
let last = 0;
let frames = 0;
let countedSince = 0;

function makeWorld(name, finish) {
  const world = createWorld(byId(name), { still: prefersLessMotion(), small: isSmall, finish });
  const analysis = analyze(new Store());
  const plan = planOnIsland(analysis, null);
  world.setSimple(true);
  world.setPlan(plan.scene);
  world.setLooks(FIRST_LOOKS);
  world.setSigns(milestones(plan, analysis));
  worlds[name] = world;
}

function layout() {
  const { innerWidth: width, innerHeight: height } = window;
  const bottom = byId('panel').getBoundingClientRect().top - 8;
  for (const world of Object.values(worlds)) {
    world.resize(width, height, { x: 0, y: 70, w: width, h: Math.max(120, bottom - 70) });
  }
}

function press(group, key, value) {
  for (const button of byId(group).children) {
    button.setAttribute('aria-pressed', button.dataset[key] === value);
  }
}

function startCounting() {
  frames = 0;
  countedSince = performance.now();
}

function showLook(name) {
  worlds[name].view = worlds[showing].view;
  showing = name;
  worlds[name].step(0);
  worlds[name].draw();
  for (const id of Object.keys(worlds)) byId(id).classList.toggle('away', id !== name);
  byId('name').textContent = NAMES[name];
  press('looks', 'look', name);
  startCounting();
}

function showPlace(place) {
  for (const world of Object.values(worlds)) {
    world.focus(place === 'house' ? { kind: 'house' } : null);
  }
  press('places', 'place', place);
}

function showSpeed(now) {
  const seconds = (now - countedSince) / 1000;
  if (seconds < 2) return;
  speeds[showing] = Math.round(frames / seconds);
  startCounting();
  byId('speed').textContent = `Frames a second here: ${Object.entries(NAMES)
    .map(([id, name]) => `${name} ${speeds[id] ?? '–'}`)
    .join(', ')}. 30 or more feels smooth.${
    worlds[showing].detailDropped ? ' It’s drawing less sharply to keep up.' : ''
  }`;
}

function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const world = worlds[showing];
  world.step(dt);
  world.draw();
  world.watchSpeed(dt);
  frames += 1;
  showSpeed(now);
  requestAnimationFrame(tick);
}

async function start() {
  const finish = await loadFinish({ isSmall });
  await document.fonts?.ready;
  makeWorld('before', null);
  makeWorld('after', finish);
  layout();
  const { view } = worlds.after;
  worlds.after.view = worlds.before.view = view;
  showLook('after');
  byId('loading').hidden = true;
  window.addEventListener('resize', layout);
  document.addEventListener('visibilitychange', startCounting);
  byId('looks').addEventListener('click', ({ target }) => {
    if (target.dataset.look && target.dataset.look !== showing) showLook(target.dataset.look);
  });
  byId('places').addEventListener('click', ({ target }) => {
    if (target.dataset.place) showPlace(target.dataset.place);
  });
  // For taking pictures of it.
  window.preview = { worlds, showLook, showPlace };
  if (window.location.hash !== '#paused') requestAnimationFrame(tick);
}

start().catch((error) => {
  console.error(error);
  byId('loading').hidden = false;
  byId('loading').textContent = 'This browser couldn’t draw the 3D island. Try it in Chrome.';
});
