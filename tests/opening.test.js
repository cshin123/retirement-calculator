import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { growingCircle } from '../src/ui/wipe.js';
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

describe('growingCircle', () => {
  it('reaches the farthest corner', () => {
    const [from, to] = growingCircle({ x: 100, y: 200 }, { width: 400, height: 600 });
    assert.equal(from, 'circle(0px at 100px 200px)');
    assert.equal(to, 'circle(500px at 100px 200px)');
  });
});
