/**
 * The picture at the top: savings at each age drawn as a hill, with a flag at
 * the amount needed on retirement day. The sun climbs as savings near it.
 */
import { roundForDisplay, shortDollars } from '../format.js';
import { byId, prefersLessMotion } from './dom.js';

const SAMPLES = 120;
const RISE_MS = 1_300;
const CHANGE_MS = 550;
const SKY_ABOVE_HILL = 44;
const GROUND_BELOW = 38;
const MAX_CONTENT_WIDTH = 1_160;
const NARROW = 560;
const LABEL_WIDTH = 140;

const label = (amount) => shortDollars(roundForDisplay(amount));

/** Savings at any age, reading between the yearly points. */
export function balanceAt(points, age) {
  const after = points.findIndex((point) => point.age > age);
  if (after === 0) return points[0].balance;
  if (after === -1) return points.at(-1).balance;
  const from = points[after - 1];
  const to = points[after];
  const share = (age - from.age) / (to.age - from.age);
  return from.balance + (to.balance - from.balance) * share;
}

const sampleAges = (firstAge, lastAge) =>
  Array.from({ length: SAMPLES + 1 }, (_, i) => firstAge + ((lastAge - firstAge) * i) / SAMPLES);

/**
 * @typedef {object} Scene
 * @property {number} firstAge
 * @property {number} lastAge
 * @property {number} retireAge
 * @property {number} need
 * @property {number} have
 * @property {number|null} shortAge
 * @property {{age: number, balance: number}[]} points
 * @property {'keep'|'down'|null} house Which house to draw, if any.
 * @property {number} [ceiling] Fixed top of the scale while the hill rises.
 * @property {boolean} [isMoving]
 */

/** The scene part of the way from one to another. */
export function blendScenes(from, to, share) {
  const mix = (a, b) => a + (b - a) * share;
  const firstAge = mix(from.firstAge, to.firstAge);
  const lastAge = mix(from.lastAge, to.lastAge);
  const before = sampleAges(from.firstAge, from.lastAge).map((age) => balanceAt(from.points, age));
  const after = sampleAges(to.firstAge, to.lastAge).map((age) => balanceAt(to.points, age));
  return {
    ...to,
    firstAge,
    lastAge,
    retireAge: mix(from.retireAge, to.retireAge),
    need: mix(from.need, to.need),
    have: mix(from.have, to.have),
    points: sampleAges(firstAge, lastAge).map((age, i) => ({
      age,
      balance: mix(before[i], after[i]),
    })),
    isMoving: true,
  };
}

const houseSvg = (x, y, scale) => {
  const width = 36 * scale;
  const height = 22 * scale;
  const footing = height + width * 0.32;
  return `<g transform="translate(${x} ${y})">
    <rect x="${width * 0.18}" y="${-height * 1.75}" width="${5 * scale}" height="${height * 0.7}" fill="#8f2a12"/>
    <rect x="${-width / 2}" y="${-height}" width="${width}" height="${footing}" fill="#fff7ec"/>
    <rect x="${width * 0.12}" y="${-height}" width="${width * 0.38}" height="${footing}" fill="#e9d3bd"/>
    <path d="M${-width * 0.64} ${-height}L0 ${-height * 1.9}L${width * 0.64} ${-height}Z" fill="#c43a1a"/>
    <rect x="${-width * 0.32}" y="${-height * 0.68}" width="${width * 0.26}" height="${height * 0.4}" fill="#ffc46b"/>
  </g>`;
};

const textSvg = (x, y, text, { anchor = 'start', style = '' } = {}) =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${style}">${text}</text>`;

/** Keeps a centered label from running off either edge. */
function edgeAnchor(x, width, margin) {
  if (x < margin) return 'start';
  return x > width - margin ? 'end' : 'middle';
}

/** Turns ages and dollars into positions. */
function measure(scene, width, height) {
  const { firstAge, lastAge, points, need, ceiling } = scene;
  const gutter = Math.max(16, width * 0.04, (width - MAX_CONTENT_WIDTH) / 2);
  const ground = height - GROUND_BELOW;
  const top = ceiling || Math.max(10_000, need, ...points.map((point) => point.balance));
  const inner = width - 2 * gutter;
  return {
    width,
    height,
    gutter,
    ground,
    isNarrow: width < NARROW,
    x: (age) => gutter + ((age - firstAge) / (lastAge - firstAge)) * inner,
    y: (balance) => ground - (balance / top) * (ground - SKY_ABOVE_HILL),
    ageAt: (x) => firstAge + ((x - gutter) / inner) * (lastAge - firstAge),
  };
}

function sunSvg({ need, have }, { width, gutter, ground }) {
  const radius = Math.min(46, width * 0.085);
  const progress = need > 0 ? Math.min(1.1, have / need) : 1.1;
  const highest = SKY_ABOVE_HILL + radius * 0.5;
  const x = width - gutter - radius;
  const y = highest + (ground - highest) * Math.max(0, 1.1 - progress) * 1.05;
  return `<circle cx="${x}" cy="${y}" r="${radius * 1.55}" fill="var(--sun)" opacity=".25"/>
    <circle cx="${x}" cy="${y}" r="${radius}" fill="var(--sun)"/>`;
}

function hillSvg({ points }, { x, y, width, height }) {
  const line = points
    .map((point) => `L${x(point.age).toFixed(1)} ${y(point.balance).toFixed(1)}`)
    .join('');
  return `<path d="M0 ${y(points[0].balance)}${line}L${width} ${y(points.at(-1).balance)}V${height + 1}H0Z" fill="var(--hill)"/>`;
}

/** Where the house stands: partway down the hill, or on the flat once money is gone. */
function placeHouse(scene, { x, y, isNarrow }) {
  const { house, retireAge, firstAge, lastAge, shortAge, points } = scene;
  if (!house) return null;
  const runsOutSoon = shortAge !== null && (shortAge - retireAge) / (lastAge - firstAge) < 0.35;
  const age = runsOutSoon
    ? shortAge + (lastAge - shortAge) * 0.55
    : retireAge + (lastAge - retireAge) * 0.36;
  return {
    x: x(age),
    y: y(balanceAt(points, age)),
    scale: (house === 'down' ? 0.72 : 1) * (isNarrow ? 1 : 1.35),
  };
}

/** The pole and label for the amount needed, and the label for savings. */
function flagSvg(scene, view, house) {
  const { need, have, retireAge, points } = scene;
  const { x, y, ground, width } = view;
  const poleX = x(retireAge);
  const needY = y(need);
  const haveY = y(have);
  const isCovered = need < have;
  const hasRoomRight = poleX < width * 0.6;
  const parts = [];

  if (need > 0) {
    const foot = isCovered ? ground : Math.max(haveY, needY + 20);
    parts.push(
      `<line x1="${poleX}" x2="${poleX}" y1="${needY}" y2="${foot}" stroke="${isCovered ? '#fff' : 'var(--ink)'}" stroke-width="2.5" stroke-linecap="round"/>`,
      isCovered
        ? `<circle cx="${poleX}" cy="${needY}" r="5" fill="#fff"/>`
        : `<path d="M${poleX} ${needY}l30 9l-30 9z" fill="var(--hot)"/>`,
    );

    const textX = hasRoomRight ? poleX + (isCovered ? 12 : 40) : poleX - 10;
    const [from, to] = hasRoomRight
      ? [poleX - 2, textX + LABEL_WIDTH + 10]
      : [textX - LABEL_WIDTH, poleX + 2];
    const hillBehind = points
      .filter((point) => x(point.age) >= from && x(point.age) <= to)
      .map((point) => y(point.balance));
    const text = `Your number ${label(need)}`;
    const anchor = hasRoomRight ? 'start' : 'end';

    if (isCovered) {
      const overlapsHouse = house && house.x - 40 < textX + LABEL_WIDTH && house.x + 40 > textX;
      const textY = Math.max(
        needY + 5,
        haveY + 44,
        overlapsHouse ? house.y + 34 : 0,
        ...hillBehind.map((hillY) => hillY + 22),
      );
      if (textY < ground - 4) parts.push(textSvg(textX, textY, text, { anchor, style: 'on-hill' }));
    } else {
      const beside = needY + 14;
      const textY = Math.min(beside, ...hillBehind.map((hillY) => hillY - 10));
      const goesLeft = hasRoomRight && textY < beside && poleX > 160;
      parts.push(
        goesLeft
          ? textSvg(poleX - 10, beside, text, { anchor: 'end' })
          : textSvg(textX, textY, text, { anchor }),
      );
    }
  }

  const saved = `${label(have)} at ${Math.round(retireAge)}`;
  if (isCovered) {
    // A home sale can lift the hill just after retiring, so clear the peak too.
    const nearby = points.filter((point) => Math.abs(x(point.age) - poleX) < LABEL_WIDTH / 2);
    const peakY = Math.min(haveY, ...nearby.map((point) => y(point.balance)));
    parts.push(textSvg(poleX, peakY - 12, saved, { anchor: edgeAnchor(poleX, width, 90) }));
  } else if (ground - haveY > 74 && poleX > 70) {
    parts.push(textSvg(poleX, haveY + 54, saved, { anchor: 'middle', style: 'on-hill' }));
  }
  return parts.join('');
}

/** Marks the age at which the money runs out. */
function runsOutSvg({ shortAge, retireAge, points, isMoving }, view) {
  if (isMoving || shortAge === null) return '';
  const { x, y, ground, width, gutter, ageAt } = view;
  const markX = x(shortAge);
  const textX = Math.min(markX - 14, width - gutter - 128);
  const hillY = y(balanceAt(points, Math.max(retireAge, ageAt(textX))));
  const textY = Math.min(ground - 16, hillY - 12);
  return `<line x1="${markX}" x2="${markX}" y1="${ground}" y2="${textY + 6}" stroke="var(--ink)" stroke-width="2"/>
    <circle cx="${markX}" cy="${ground}" r="6" fill="var(--hot)" stroke="#fff" stroke-width="2"/>
    ${textSvg(textX, textY, `Runs out at ${shortAge}`)}`;
}

function ageLabelsSvg({ firstAge, lastAge, retireAge, isMoving }, view) {
  const { x, width, height, gutter, isNarrow } = view;
  const textY = height - 12;
  const retireX = x(retireAge);
  const step = isNarrow ? 10 : 5;
  const parts = [];
  const isBetweenAges = isMoving && !Number.isInteger(firstAge);
  for (let age = Math.ceil(firstAge / step) * step; age <= lastAge && !isBetweenAges; age += step) {
    if (Math.abs(x(age) - retireX) <= (isNarrow ? 44 : 52)) continue;
    let anchor = 'middle';
    if (age === firstAge) anchor = 'start';
    if (age === lastAge) anchor = 'end';
    parts.push(textSvg(x(age), textY, age, { anchor, style: 'age' }));
  }
  const anchor = edgeAnchor(retireX, width, gutter + 30);
  parts.push(
    textSvg(retireX, textY, `Retire ${Math.round(retireAge)}`, { anchor, style: 'on-hill' }),
  );
  return parts.join('');
}

export class Hill {
  /** @type {Scene|null} */
  #scene = null;
  #view = null;
  #frame = 0;
  #pointedAge = null;
  #svg = byId('hill');
  #tip = byId('hill-tip');
  #onFrame;

  /** @param {(scene: Scene) => void} onFrame Called with each scene drawn. */
  constructor(onFrame) {
    this.#onFrame = onFrame;
    new ResizeObserver(() => this.#draw()).observe(this.#svg);
    this.#listen();
  }

  /**
   * Moves the hill to a new scene.
   *
   * @param {Scene} scene
   * @param {'jump'|'glide'|'rise'} how `rise` grows the hill from the ground.
   */
  show(scene, how) {
    cancelAnimationFrame(this.#frame);
    const hasStart = how === 'rise' || (how === 'glide' && this.#scene);
    if (!hasStart || prefersLessMotion() || document.hidden) {
      this.#set(scene);
      return;
    }

    const flat = {
      ...scene,
      need: 0,
      have: 0,
      points: scene.points.map((point) => ({ ...point, balance: 0 })),
    };
    const from = how === 'rise' ? flat : this.#scene;
    const highest = Math.max(10_000, scene.need, ...scene.points.map((point) => point.balance));
    const target = how === 'rise' ? { ...scene, ceiling: highest } : scene;
    const duration = how === 'rise' ? RISE_MS : CHANGE_MS;
    const startedAt = performance.now();

    const step = (now) => {
      const progress = Math.min(1, Math.max(0, (now - startedAt) / duration));
      if (progress === 1) {
        this.#set(scene);
        return;
      }
      this.#set(blendScenes(from, target, 1 - (1 - progress) ** 3));
      this.#frame = requestAnimationFrame(step);
    };
    this.#frame = requestAnimationFrame(step);
  }

  #set(scene) {
    this.#scene = scene;
    this.#onFrame(scene);
    this.#draw();
  }

  #draw() {
    const scene = this.#scene;
    const { clientWidth: width, clientHeight: height } = this.#svg;
    if (!scene?.points.length || !width) return;
    const view = measure(scene, width, height);
    const house = placeHouse(scene, view);
    this.#view = view;
    this.#svg.innerHTML = [
      sunSvg(scene, view),
      hillSvg(scene, view),
      house ? houseSvg(house.x, house.y + 3, house.scale) : '',
      flagSvg(scene, view, house),
      runsOutSvg(scene, view),
      ageLabelsSvg(scene, view),
      '<g id="hill-pointer"></g>',
    ].join('');
    this.#drawPointer();
  }

  #drawPointer() {
    const pointer = byId('hill-pointer');
    if (!pointer) return;
    if (this.#pointedAge === null || this.#scene.isMoving) {
      pointer.innerHTML = '';
      this.#tip.hidden = true;
      return;
    }
    const { firstAge, lastAge, points } = this.#scene;
    const age = Math.round(Math.max(firstAge, Math.min(lastAge, this.#pointedAge)));
    this.#pointedAge = age;
    const balance = balanceAt(points, age);
    const x = this.#view.x(age);
    const y = this.#view.y(balance);
    pointer.innerHTML = `<circle cx="${x}" cy="${y}" r="7" fill="#fff" stroke="var(--hot)" stroke-width="3"/>`;
    this.#tip.innerHTML = `At ${age}: <b>${label(balance)}</b>`;
    this.#tip.hidden = false;
    const tipWidth = this.#tip.offsetWidth;
    const left = Math.min(this.#view.width - tipWidth - 8, x - tipWidth / 2);
    this.#tip.style.left = `${Math.max(8, left)}px`;
    this.#tip.style.top = `${Math.max(0, y - 56)}px`;
  }

  #point(age) {
    this.#pointedAge = age;
    this.#drawPointer();
  }

  #listen() {
    const follow = (event) => {
      if (!this.#view) return;
      this.#point(this.#view.ageAt(event.clientX - this.#svg.getBoundingClientRect().left));
    };
    this.#svg.addEventListener('pointermove', follow);
    this.#svg.addEventListener('pointerdown', follow);
    this.#svg.addEventListener('pointerleave', () => this.#point(null));
    this.#svg.addEventListener('blur', () => this.#point(null));
    this.#svg.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step || !this.#scene) return;
      event.preventDefault();
      this.#point(this.#pointedAge === null ? this.#scene.firstAge : this.#pointedAge + step);
    });
  }
}

/** A small hill for a house plan card. */
export function miniHillSvg(points, highest) {
  const steps = points.length - 1 || 1;
  const line = points
    .map(({ balance }, i) => {
      const x = ((i / steps) * 100).toFixed(1);
      return `L${x} ${(28.5 - (balance / highest) * 28).toFixed(1)}`;
    })
    .join('');
  return `<svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="M0 30${line}L100 30Z"/></svg>`;
}
