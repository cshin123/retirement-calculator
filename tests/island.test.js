import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { comparePlans, RISKS, risksFor } from '../src/analysis.js';
import {
  ARRIVAL,
  cameraOnShortArrival,
  gateDistance,
  planFlight,
  risenBy,
  SHORT_ARRIVAL,
} from '../src/island/arrival.js';
import { BIRDS, flyBird, wingPose } from '../src/island/flock.js';
import { createScreenKeeper } from '../src/island/awake.js';
import { cardFor } from '../src/island/cards.js';
import { hasEntered } from '../src/island/entrance.js';
import { FIRST_LOOKS, loadLooks, randomizeLook, saveLooks } from '../src/island/looks.js';
import { analyzeMoving, milestones, planOnIsland } from '../src/island/plans.js';
import { track } from '../src/island/math.js';
import { pickLook, rememberSlow, settledLook } from '../src/island/look-choice.js';
import { courseAt, sailBoat } from '../src/island/sail.js';
import { blankSky, SKIES } from '../src/island/skies.js';
import { FINISH_SKIES } from '../src/island/finish.js';
import { loadTune, RECORDINGS, saveTune } from '../src/island/player.js';
import { FANFARE, pitch, TUNES } from '../src/island/tunes.js';
import { tourLines } from '../src/island/tour.js';
import { walkInWords } from '../src/island/walk.js';
import { waysToAdjust } from '../src/suggestions.js';
import { analyzeWith, memoryStorage } from './support/household.js';

function contextFor(analysis, storm = null) {
  const plan = planOnIsland(analysis, storm);
  return {
    analysis,
    plan,
    storm,
    signs: milestones(plan, analysis),
    getSteps: () => waysToAdjust(analysis, comparePlans(analysis)),
    getComparison: () => comparePlans(analysis),
  };
}

const stormNamed = (word) => RISKS.find(({ name }) => name.includes(word));

describe('planOnIsland', () => {
  it('draws the same result the calculator gives', () => {
    const analysis = analyzeWith({ retire: 60 });
    const { result, scene } = planOnIsland(analysis, null);
    assert.equal(result, analysis.result);
    assert.equal(scene.need, analysis.result.need);
    assert.equal(scene.points.length, analysis.result.years.length);
  });

  it('puts a storm in the plan without changing the numbers underneath', () => {
    const analysis = analyzeWith();
    const { household, result } = planOnIsland(analysis, stormNamed('Returns'));
    assert.equal(household.pre, analysis.household.pre - 1);
    assert.ok(result.gap < analysis.result.gap);
    assert.equal(analysis.result.shortAge, null);
  });

  it('shows a rental to people with no home', () => {
    const { scene } = planOnIsland(analyzeWith({ home: 0, mbal: 0, mpay: 0 }), null);
    assert.equal(scene.house, 'rent');
  });
});

describe('milestones', () => {
  const topics = (changes) => {
    const analysis = analyzeWith(changes);
    return milestones(planOnIsland(analysis, null), analysis).map(({ topic }) => topic);
  };

  it('puts up signs in order of age', () => {
    const analysis = analyzeWith({ retire: 55 });
    const ages = milestones(planOnIsland(analysis, null), analysis).map(({ age }) => age);
    assert.deepEqual(
      ages,
      ages.toSorted((a, b) => a - b),
    );
  });

  it('warns about early withdrawals only for people who retire before 60', () => {
    assert.ok(topics({ retire: 55 }).includes('penalty'));
    assert.ok(!topics({ retire: 62 }).includes('penalty'));
  });

  it('leaves out what has already happened', () => {
    assert.ok(!topics({ age: 70, retire: 70 }).includes('medicare'));
  });

  it('marks the mortgage only when there is one', () => {
    assert.ok(topics({}).includes('mortgage'));
    assert.ok(!topics({ mbal: 0, mpay: 0 }).includes('mortgage'));
  });
});

describe('analyzeMoving', () => {
  for (const [id, value] of [
    ['retire', 58],
    ['spend', 5_200],
  ]) {
    it(`matches the full analysis when ${id} moves`, () => {
      const quick = analyzeMoving(analyzeWith(), id, value);
      const full = analyzeWith({ [id]: value });
      assert.deepEqual(quick.result, full.result);
      for (const key of ['earliest', 'saferAge', 'picksEarliest', 'canRetireNow']) {
        assert.equal(quick[key], full[key], key);
      }
      assert.equal(quick.ifReturnsLower.gap >= 0, full.ifReturnsLower.gap >= 0);
    });
  }
});

describe('cardFor', () => {
  it('explains every sign, with and without a storm', () => {
    const analysis = analyzeWith({ retire: 55, pension: 500, penage: 62, part: 800, partend: 63 });
    for (const storm of [null, ...risksFor(analysis.household)]) {
      const context = contextFor(analysis, storm);
      assert.equal(context.signs.length, 6);
      for (const { topic } of context.signs) {
        const { title, text } = cardFor({ kind: 'sign', topic }, context);
        assert.ok(title && text);
        assert.doesNotMatch(`${title} ${text}`, /undefined|NaN|null/);
      }
    }
  });

  it('gives nothing for a sign that is gone', () => {
    assert.equal(cardFor({ kind: 'sign', topic: 'pension' }, contextFor(analyzeWith())), null);
  });

  it('shows what a change would do', () => {
    const { list } = cardFor({ kind: 'flag' }, contextFor(analyzeWith({ retire: 60 })));
    const sooner = list.find(({ title }) => title.includes('sooner'));
    assert.deepEqual(sooner.change, { retire: 59 });
    assert.match(sooner.side, /short/);
  });

  it('suggests ways to fix a plan that runs out', () => {
    const { title, list } = cardFor({ kind: 'out' }, contextFor(analyzeWith({ retire: 58 })));
    assert.match(title, /runs out at \d+/);
    assert.ok(list.length > 0 && list.length <= 4);
  });

  it('marks the house plan in use', () => {
    const { list } = cardFor({ kind: 'house' }, contextFor(analyzeWith({}, 'down')));
    assert.deepEqual(
      list.filter(({ isOn }) => isOn).map(({ housePlan }) => housePlan),
      ['down'],
    );
  });
});

describe('walkInWords', () => {
  const wordsAt = (changes, age) => {
    const { plan, signs } = contextFor(analyzeWith(changes));
    return walkInWords(plan, signs, age);
  };

  it('follows a plan from work to the lighthouse', () => {
    assert.match(wordsAt({}, 46).text, /Still working/);
    assert.match(wordsAt({ retire: 63 }, 63).text, /Retirement day/);
    assert.match(wordsAt({}, 95).text, /the money lasted/);
  });

  it('says so when the savings are gone', () => {
    const { balance, text } = wordsAt({ retire: 55 }, 94);
    assert.equal(balance, '$0');
    assert.match(text, /savings are gone/);
  });
});

describe('looks', () => {
  it('come back the way they were saved', () => {
    const storage = memoryStorage();
    const looks = loadLooks(storage);
    looks[0].hat = 'beanie';
    saveLooks(storage, looks);
    assert.deepEqual(loadLooks(storage), looks);
  });

  it('ignore anything that is not a choice', () => {
    const saved = JSON.stringify([{ hat: 'crown', top: 'red"><script>' }]);
    assert.deepEqual(loadLooks(memoryStorage({ 'island-look': saved })), FIRST_LOOKS);
    assert.deepEqual(loadLooks(memoryStorage({ 'island-look': '{oops' })), FIRST_LOOKS);
    assert.deepEqual(loadLooks(undefined), FIRST_LOOKS);
  });

  it('leave the shared pet alone when the partner is shuffled', () => {
    const looks = loadLooks(undefined);
    randomizeLook(looks, 1, () => 0.99);
    assert.deepEqual(looks[0], FIRST_LOOKS[0]);
    assert.equal(looks[1].pet, FIRST_LOOKS[1].pet);
    assert.notDeepEqual(looks[1], FIRST_LOOKS[1]);
  });
});

describe('the way in', () => {
  const sights = {
    middle: [4, 13, 0],
    flag: [6, 48, 4],
    hiker: [-85, 22, 0],
    lighthouse: [94, 14, 3],
    house: [50, 18, 19],
  };
  /** Where the camera is on a wide screen, and on a narrow one, which ends up further back. */
  const flights = [220, 520].map((home) => ({
    gate: gateDistance(home),
    at: planFlight({ home, angle: 0.6, approach: 155, sunkenBy: 60 }, sights),
  }));
  const apart = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]));
  const outBy = ([x, , z]) => Math.hypot(x - sights.middle[0], z - sights.middle[2]);
  const FRAME = 1 / 60;

  it('goes straight through the gate, between the doors, as the fanfare strikes', () => {
    for (const { gate, at } of flights) {
      let time = 0;
      while (outBy(at(time).eye) > gate) time += FRAME;
      assert.ok(Math.abs(time - ARRIVAL.fanfare) < 0.5, `passes at ${time}`);
      const { eye, look } = at(time);
      const sideways = Math.atan2(eye[0] - look[0], eye[2] - look[2]) + 0.6;
      assert.ok(Math.abs(sideways * gate) < 5);
    }
  });

  it('is one smooth move, with no cuts or jolts', () => {
    for (const { at } of flights) {
      let [before, now] = [at(0), at(FRAME)];
      for (let time = 2 * FRAME; time < ARRIVAL.end; time += FRAME) {
        const next = at(time);
        assert.ok(apart(next.eye, now.eye) < 4, `jumps at ${time}`);
        const jolt = next.eye.map((value, i) => value - 2 * now.eye[i] + before.eye[i]);
        assert.ok(Math.hypot(...jolt) < 0.12, `jolts at ${time}`);
        [before, now] = [now, next];
      }
    }
  });

  it('gets close to everything worth seeing once, and goes once around', () => {
    for (const { at } of flights) {
      const times = Array.from({ length: ARRIVAL.end * 4 }, (_, i) => i / 4);
      const nearest = (spot) => {
        const distances = times
          .filter((time) => time > 13)
          .map((time) => apart(at(time).eye, spot));
        return Math.min(...distances);
      };
      assert.ok(nearest(sights.hiker) < 30);
      assert.ok(nearest(sights.lighthouse) < 50);
      assert.ok(nearest(sights.house) < 45);
      let turned = 0;
      const angleAt = (time) => {
        const [x, , z] = at(time).eye;
        return Math.atan2(-(x - sights.middle[0]), z - sights.middle[2]);
      };
      for (const time of times) {
        const step = angleAt(time + 0.25) - angleAt(time);
        turned += Math.atan2(Math.sin(step), Math.cos(step));
      }
      assert.ok(Math.abs(turned - Math.PI * 2) < 0.01);
    }
  });

  it('ends the short way in where the usual camera takes over', () => {
    const { distance, turn } = cameraOnShortArrival(SHORT_ARRIVAL.end, 220);
    assert.equal(distance, 220);
    assert.equal(Math.abs(turn), 0);
  });

  it('has the island fully risen before the welcome', () => {
    assert.equal(risenBy(ARRIVAL.islandRises, ARRIVAL), 0);
    assert.equal(risenBy(ARRIVAL.welcome, ARRIVAL), 1);
    assert.equal(risenBy(SHORT_ARRIVAL.settles[1], SHORT_ARRIVAL), 1);
  });

  it('speaks once the tune has taken over from the fanfare', () => {
    assert.ok(ARRIVAL.welcome > ARRIVAL.fanfare + (FANFARE.beats * 60) / FANFARE.bpm);
  });

  it('is short only for people who have been before', () => {
    assert.equal(hasEntered(memoryStorage()), false);
    assert.equal(hasEntered(undefined), false);
    assert.equal(hasEntered(memoryStorage({ 'island-entered': '1' })), true);
  });
});

describe('keeping the screen on', () => {
  const settle = () =>
    new Promise((resolve) => {
      setImmediate(resolve);
    });
  function fakeDevice() {
    const locks = [];
    const request = async () => {
      const lock = {
        released: false,
        async release() {
          lock.released = true;
        },
      };
      locks.push(lock);
      return lock;
    };
    return { locks, wakeLock: { request } };
  }

  it('asks once while something plays, and lets go after', async () => {
    const device = fakeDevice();
    const keepScreenOn = createScreenKeeper(device);
    for (let frame = 0; frame < 5; frame++) keepScreenOn(true);
    await settle();
    keepScreenOn(true);
    assert.equal(device.locks.length, 1);
    assert.equal(device.locks[0].released, false);
    keepScreenOn(false);
    assert.equal(device.locks[0].released, true);
  });

  it('asks again after the page was hidden, and lets go of an answer that comes late', async () => {
    const device = fakeDevice();
    const keepScreenOn = createScreenKeeper(device);
    keepScreenOn(true);
    await settle();
    device.locks[0].released = true;
    keepScreenOn(true);
    keepScreenOn(false);
    await settle();
    assert.equal(device.locks.length, 2);
    assert.equal(device.locks[1].released, true);
  });

  it('stops asking where it is refused, and does nothing where it is missing', async () => {
    let asked = 0;
    const request = async () => {
      asked++;
      throw new Error('Low battery');
    };
    const keepScreenOn = createScreenKeeper({ wakeLock: { request } });
    keepScreenOn(true);
    await settle();
    keepScreenOn(true);
    await settle();
    assert.equal(asked, 1);
    createScreenKeeper({})(true);
  });
});

describe('the narrator', () => {
  const plans = [true, false].flatMap((lasts) =>
    [true, false].map((ownsHome) => ({ lasts, ownsHome })),
  );

  it('has one thing to say at a time, between the welcome and the controls', () => {
    for (const plan of plans) {
      let quietFrom = ARRIVAL.welcome + 3.5;
      for (const { at, seconds } of tourLines(plan)) {
        assert.ok(at >= quietFrom);
        quietFrom = at + seconds;
      }
      assert.ok(quietFrom < ARRIVAL.controlsReturn);
    }
  });

  it('has a recording for every line, which fits the time it gets', () => {
    for (const { id, seconds } of plans.flatMap(tourLines)) {
      assert.ok(RECORDINGS.includes(id));
      // The recordings are 64 kilobits a second.
      const { size } = statSync(new URL(`../assets/${id}.mp3`, import.meta.url));
      assert.ok(size / 8_000 + 0.25 < seconds, id);
    }
  });

  it('only says the money makes it when it does', () => {
    const textFor = (plan) =>
      tourLines(plan)
        .map(({ text }) => text)
        .join(' ');
    assert.match(textFor({ lasts: true, ownsHome: true }), /makes it all the way/);
    assert.match(textFor({ lasts: false, ownsHome: true }), /runs out before/);
    assert.doesNotMatch(textFor({ lasts: false, ownsHome: true }), /makes it all the way/);
    assert.doesNotMatch(textFor({ lasts: true, ownsHome: false }), /sell/);
  });
});

describe('track', () => {
  it('goes through every point and rests at the ends', () => {
    const points = [
      [0, 10],
      [1, 4],
      [3, 20],
    ];
    for (const [time, value] of points) assert.equal(track(time, points), value);
    assert.equal(track(-5, points), 10);
    assert.equal(track(9, points), 20);
  });
});

describe('the first tune', () => {
  it('plays for new visitors, even when nothing can be saved', () => {
    assert.ok(TUNES[loadTune(memoryStorage())]);
    assert.ok(TUNES[loadTune(undefined)]);
    assert.ok(TUNES[loadTune(memoryStorage({ 'island-tune': 'polka' }))]);
  });

  it('is the one picked last time, and stays off once turned off', () => {
    const storage = memoryStorage();
    saveTune(storage, 'night');
    assert.equal(loadTune(storage), 'night');
    saveTune(storage, '');
    assert.equal(loadTune(storage), '');
  });
});

describe('tunes', () => {
  const tunes = Object.values(TUNES).filter(({ chords }) => chords);

  it('are tuned to A at 440', () => {
    assert.equal(Math.round(pitch('A4')), 440);
    assert.equal(Math.round(pitch('A5')), 880);
    assert.equal(Math.round(pitch('C4')), 262);
  });

  it('have a melody that fits the chords and stays inside each bar', () => {
    assert.ok(tunes.length >= 3);
    for (const { name, chords, melody } of tunes) {
      assert.equal(melody.length, chords.length, name);
      for (const note of chords.flatMap((chord) => chord.split(' '))) assert.ok(pitch(note) > 20);
      for (const [beat, note, length] of melody.flat()) {
        assert.ok(pitch(note) > 20, `${name}: ${note}`);
        assert.ok(beat >= 0 && beat + length <= 4, `${name}: ${note} at ${beat}`);
      }
    }
  });
});

describe('the birds', () => {
  const places = { lighthouse: { x: 94, y: 6, z: 0 }, boat: { x: -30, y: 0, z: 62 } };
  const everySecond = Array.from({ length: 240 }, (_, i) => i);

  it('face the way they are going, without sliding sideways', () => {
    for (const bird of BIRDS)
      for (const time of everySecond) {
        const now = flyBird(bird, time, places),
          next = flyBird(bird, time + 0.05, places);
        const x = next.x - now.x,
          z = next.z - now.z;
        const along = (Math.sin(now.heading) * x + Math.cos(now.heading) * z) / Math.hypot(x, z);
        assert.ok(along > 0.99, `${along} at ${time} s`);
      }
  });

  it('lean into their turns', () => {
    for (const bird of BIRDS) {
      const now = flyBird(bird, 5, places),
        next = flyBird(bird, 5.1, places);
      const turn = Math.sin(next.heading - now.heading);
      assert.ok(turn * now.lean < 0);
    }
  });

  it('fold their wings on the way up and open them on the way down', () => {
    const rising = wingPose(-Math.PI / 2, 1),
      falling = wingPose(Math.PI / 2, 1);
    assert.ok(rising.wrist < -0.5);
    assert.ok(falling.wrist > 0);
    assert.deepEqual(wingPose(1, 0), wingPose(2, 0)); // gliding is still
  });

  it('never fly into each other', () => {
    for (const time of everySecond) {
      const spots = BIRDS.map((bird) => flyBird(bird, time, places));
      spots.forEach((a, i) => {
        for (const b of spots.slice(i + 1))
          assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 1.5, `at ${time} s`);
      });
    }
  });
});

describe('the boat', () => {
  it('sails one smooth loop, without jumps or sudden turns', () => {
    for (let time = 0; time < 120; time += 0.1) {
      const [now, next] = [courseAt(time), courseAt(time + 0.1)];
      const moved = Math.hypot(next.x - now.x, next.z - now.z);
      assert.ok(moved > 0.2 && moved < 0.25, `moved ${moved} at ${time}`);
      const turned = Math.cos(next.heading - now.heading);
      assert.ok(turned > 0.999, `turned at ${time}`);
    }
  });

  it('points the way it goes', () => {
    for (let time = 0; time < 120; time += 1.7) {
      const [now, next] = [courseAt(time), courseAt(time + 0.01)];
      const along =
        (next.x - now.x) * Math.cos(now.heading) - (next.z - now.z) * Math.sin(now.heading);
      assert.ok(along > 0.022);
    }
  });

  it('stays in deep water, and rocks more in a storm', () => {
    const times = Array.from({ length: 300 }, (_, i) => i * 0.4);
    assert.ok(times.every((time) => courseAt(time).z > 58));
    const roll = (storm) => Math.max(...times.map((time) => Math.abs(sailBoat(time, storm).pitch)));
    assert.ok(roll(1) > roll(0) * 1.5);
    assert.ok(roll(1) < 0.3);
  });
});

describe('which look the island gets', () => {
  const from = { storage: memoryStorage(), search: '', now: 1e12 };

  it('tests the device when nothing else decides it', () => {
    assert.equal(settledLook(from), null);
    assert.equal(settledLook({ ...from, storage: undefined }), null);
    assert.equal(settledLook({ ...from, search: '?look=else' }), null);
  });

  it('remembers a slow device for a week', () => {
    const storage = memoryStorage();
    rememberSlow(storage, from.now);
    assert.equal(settledLook({ ...from, storage }), 'simple');
    assert.equal(settledLook({ ...from, storage, now: from.now + 8 * 864e5 }), null);
    assert.equal(settledLook({ ...from, storage, search: '?look=full' }), 'full');
  });

  it('goes with the look someone picked, for good', () => {
    const storage = memoryStorage();
    pickLook(storage, 'full');
    assert.equal(settledLook({ ...from, storage, now: from.now * 2 }), 'full');
    pickLook(storage, 'simple');
    assert.equal(settledLook({ ...from, storage }), 'simple');
    assert.equal(settledLook({ ...from, storage, search: '?look=full' }), 'full');
  });

  it("leaves the hiker's look alone, and ignores a test result once saved over it", () => {
    const storage = memoryStorage();
    const looks = loadLooks(storage);
    looks[0].hat = 'beanie';
    saveLooks(storage, looks);
    rememberSlow(storage, from.now);
    pickLook(storage, 'full');
    assert.deepEqual(loadLooks(storage), looks);
    const old = memoryStorage({ 'island-look': String(from.now) });
    assert.equal(settledLook({ ...from, storage: old }), null);
    assert.deepEqual(loadLooks(old), FIRST_LOOKS);
  });

  it('has a sky for every moment, with nothing missing', () => {
    assert.deepEqual(Object.keys(FINISH_SKIES), Object.keys(SKIES));
    for (const sky of Object.values(FINISH_SKIES)) {
      for (const key of Object.keys(blankSky())) assert.ok(sky[key] !== undefined, key);
    }
  });
});
