import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { FIELDS } from '../src/fields.js';
import { QUESTIONS } from '../src/ui/guide.js';
import { placeCard, Tour, TIPS } from '../src/ui/tour.js';
import { GATE_FILMS } from '../src/gate-films.js';
import { LOADED_AHEAD } from '../src/ui/wipe.js';
import { memoryStorage } from './support/household.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const html = await read('index.html');
const islandHtml = await read('3d/index.html');

/** Both pages, and the code that looks things up in each. */
const PAGES = [
  {
    name: 'page',
    path: 'index.html',
    markup: html,
    files: [
      'main.js',
      'ui/form.js',
      'ui/guide.js',
      'ui/hill.js',
      'ui/opening.js',
      'ui/picture.js',
      'ui/render.js',
      'ui/tour.js',
      'ui/wipe.js',
      'ui/chest-sound.js',
    ],
    madeByCode: ['hill-pointer'],
  },
  {
    name: '3D page',
    path: '3d/index.html',
    markup: islandHtml,
    files: ['main.js', 'dials.js', 'editor.js', 'entrance.js', 'form.js', 'player.js'].map(
      (f) => `island/${f}`,
    ),
    madeByCode: [],
  },
];

for (const { name, path, markup, files, madeByCode } of PAGES) {
  describe(name, () => {
    it('has every element the code looks up', async () => {
      const code = (await Promise.all(files.map((file) => read(`src/${file}`)))).join('\n');
      const ids = [...code.matchAll(/(?:byId|setText)\(\s*'([\w-]+)'/g)].map(([, id]) => id);
      assert.ok(ids.length > 30);
      for (const id of new Set(ids)) {
        assert.ok(madeByCode.includes(id) || markup.includes(`id="${id}"`), `Missing #${id}`);
      }
    });

    it('uses each id once', () => {
      const ids = [...markup.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
      assert.equal(new Set(ids).size, ids.length);
    });

    it('has every file it asks for', async () => {
      const links = [...markup.matchAll(/(?:href|src)="([^"#]+)"/g)].map(([, link]) => link);
      const local = links.filter((link) => !link.startsWith('https:'));
      assert.ok(local.length >= 4);
      for (const link of local) {
        const file = link.endsWith('/') ? `${link}index.html` : link;
        await access(new URL(file, new URL(`../${path}`, import.meta.url)));
      }
    });
  });
}

describe('page', () => {
  it('shows the financial disclosure, with a link to it near the answer', () => {
    assert.match(html, /id="disclosure"/);
    assert.match(html, /href="#disclosure"/);
    assert.match(html, /not financial advice/);
  });

  it('gives the same disclosure in 3D', () => {
    const disclosure = (markup) => {
      const [, text] = markup.split(/Financial disclosure\s*<\/h\d>/);
      return [...text.matchAll(/<p>([^<]+)<\/p>/g)]
        .slice(0, 4)
        .map(([, words]) => words.replace(/\s+/g, ' ').trim());
    };
    assert.equal(disclosure(html).length, 4);
    assert.deepEqual(disclosure(islandHtml), disclosure(html));
  });

  it('leaves the heavy 3D code to the 3D page', async () => {
    const code = (await Promise.all(PAGES[0].files.map((file) => read(`src/${file}`)))).join('\n');
    assert.doesNotMatch(html, /vendor|island\//);
    assert.doesNotMatch(code, /(import|from)\s*\(?\s*['"][^'"]*(vendor|island\/)/);
  });

  it('only loads files ahead that the 3D page has', async () => {
    for (const file of LOADED_AHEAD) assert.ok(await read(`3d/${file}`), file);
    for (const { wait, open } of Object.values(GATE_FILMS))
      for (const name of [wait, open]) assert.ok(await read(`assets/gate/${name}`), name);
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
