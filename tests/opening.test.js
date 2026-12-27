import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { saveTune } from '../src/island/player.js';
import { isSoundOff } from '../src/ui/chest-sound.js';
import { fontsWithin } from '../src/ui/picture.js';
import { filmPlace, mouthAt, WARP_SECONDS } from '../src/ui/warp.js';
import { growingCircle, HINTS } from '../src/ui/wipe.js';
import { memoryStorage } from './support/household.js';

const check = await readFile(new URL('../src/ui/opening-check.js', import.meta.url), 'utf8');

/** Runs the check the way a page would, and says whether the opening would play. */
function wouldPlay({
  storage = memoryStorage(),
  hash = '',
  hidden = false,
  wantsLessMotion = false,
}) {
  const classes = new Set();
  runInNewContext(check, {
    window: {
      localStorage: storage,
      location: { hash },
      matchMedia: () => ({ matches: wantsLessMotion }),
    },
    document: { hidden, documentElement: { classList: classes } },
  });
  return classes.has('opening');
}

describe('the opening', () => {
  it('plays on a first visit and not again', () => {
    const storage = memoryStorage();
    assert.equal(wouldPlay({ storage }), true);
    assert.equal(wouldPlay({ storage }), false);
  });

  it('stays away from people who asked for less motion', () => {
    assert.equal(wouldPlay({ wantsLessMotion: true }), false);
  });

  it('waits for a visit where it can be seen from the top of the page', () => {
    const storage = memoryStorage();
    assert.equal(wouldPlay({ storage, hidden: true }), false);
    assert.equal(wouldPlay({ storage, hash: '#disclosure' }), false);
    assert.equal(wouldPlay({ storage }), true);
  });

  it('does not play when the browser cannot remember it', () => {
    const storage = {
      getItem() {
        throw new Error('blocked');
      },
    };
    assert.equal(wouldPlay({ storage }), false);
  });
});

describe('fontsWithin', () => {
  const face = (weight, url, range) =>
    `@font-face { font-weight: ${weight}; src: url(${url}) format('woff2'); unicode-range: ${range}; }`;

  it('puts the fonts the page needs inside the styles, and loads each file once', async () => {
    const css = [
      face(400, 'https://fonts.test/a.woff2', 'U+0000-00FF, U+0131'),
      face(600, 'https://fonts.test/a.woff2', 'U+0000-00FF'),
      face(400, 'https://fonts.test/greek.woff2', 'U+0370-03FF'),
    ].join('\n');
    const loaded = [];
    const styles = await fontsWithin(css, async (url) => {
      loaded.push(url);
      return 'data:font/woff2;base64,AAAA';
    });
    assert.deepEqual(loaded, ['https://fonts.test/a.woff2']);
    assert.equal(styles.match(/@font-face/g).length, 2);
    assert.doesNotMatch(styles, /https:/);
  });
});

describe('the chest', () => {
  it('says how many taps are left, and starts with what the page says', async () => {
    const page = await readFile(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(page, new RegExp(`id="chest-hint">${HINTS[0]}<`));
    assert.deepEqual(
      HINTS.map((hint) => Number.parseInt(hint.match(/\d/)?.[0] ?? 0, 10)),
      [3, 2, 1, 0],
    );
  });
});

describe('isSoundOff', () => {
  it('follows the music button on the 3D page', () => {
    const storage = memoryStorage();
    assert.equal(isSoundOff(storage), false);
    saveTune(storage, '');
    assert.equal(isSoundOff(storage), true);
    saveTune(storage, 'night');
    assert.equal(isSoundOff(storage), false);
  });

  it('leaves sound on where storage is blocked', () => {
    assert.equal(isSoundOff(undefined), false);
  });
});

describe('growingCircle', () => {
  it('reaches the farthest corner', () => {
    const [from, to] = growingCircle({ x: 100, y: 200 }, { width: 400, height: 600 });
    assert.equal(from, 'circle(0px at 100px 200px)');
    assert.equal(to, 'circle(500px at 100px 200px)');
  });
});

describe('the chest film', () => {
  const chest = { x: 60, y: 170, size: 178 };
  const screens = [
    { width: 360, height: 740 },
    { width: 1440, height: 800 },
  ];

  it('starts on the chest and ends over the whole screen', () => {
    for (const screen of screens) {
      assert.deepEqual(filmPlace(0, chest, screen), chest);
      const { x, y, size } = filmPlace(WARP_SECONDS, chest, screen);
      assert.deepEqual([x, y], [screen.width / 2, screen.height / 2]);
      assert.ok(size >= Math.max(screen.width, screen.height));
    }
  });

  it('ends inside the light, with its middle in the middle', () => {
    const [across, down, half] = mouthAt(WARP_SECONDS);
    assert.ok(Math.abs(across - 0.5) < 0.02 && Math.abs(down - 0.5) < 0.02);
    assert.ok(half > 0.45);
  });
});
