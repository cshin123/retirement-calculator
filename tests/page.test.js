import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { FIELDS } from '../src/fields.js';
import { QUESTIONS } from '../src/ui/guide.js';
import { placeCard, Tour, TIPS } from '../src/ui/tour.js';
import { memoryStorage } from './support/household.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const html = await read('index.html');

describe('page', () => {
  it('has every element the code looks up', async () => {
    const files = [
      'main.js',
      'ui/form.js',
      'ui/guide.js',
      'ui/hill.js',
      'ui/render.js',
      'ui/tour.js',
    ];
    const code = (await Promise.all(files.map((file) => read(`src/${file}`)))).join('\n');
    const ids = [...code.matchAll(/(?:byId|setText)\(\s*'([\w-]+)'/g)].map(([, id]) => id);
    assert.ok(ids.length > 30);
    const madeByCode = ['hill-pointer'];
    for (const id of new Set(ids)) {
      assert.ok(madeByCode.includes(id) || html.includes(`id="${id}"`), `Missing #${id}`);
    }
  });

  it('uses each id once', () => {
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    assert.equal(new Set(ids).size, ids.length);
  });

  it('shows the financial disclosure, with a link to it near the answer', () => {
    assert.match(html, /id="disclosure"/);
    assert.match(html, /href="#disclosure"/);
    assert.match(html, /not financial advice/);
  });

  it('asks only about boxes that exist', () => {
    for (const { id } of QUESTIONS) assert.ok(FIELDS[id], id);
  });

  it('points each tip at something on the page', () => {
    for (const { targets } of TIPS) {
      for (const id of targets) assert.ok(html.includes(`id="${id}"`), `Missing #${id}`);
    }
  });
});

describe('placeCard', () => {
  const screen = 700;
  const card = 250;

  it('goes below the highlighted part when there is room', () => {
    assert.equal(placeCard({ top: 50, bottom: 200 }, card, screen), 212);
  });

  it('goes above it otherwise', () => {
    assert.equal(placeCard({ top: 400, bottom: 600 }, card, screen), 138);
  });

  it('stays on the screen when neither side has room', () => {
    assert.equal(placeCard({ top: 100, bottom: 650 }, card, screen), 438);
  });
});

describe('Tour', () => {
  it('counts as seen only once it has been opened', () => {
    const storage = memoryStorage();
    assert.equal(Tour.wasSeen(storage), false);
    Tour.markSeen(storage);
    assert.equal(Tour.wasSeen(storage), true);
  });

  it('does not open by itself when the browser cannot remember it', () => {
    assert.equal(Tour.wasSeen(undefined), true);
  });
});
