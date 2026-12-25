import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { comparePlans, RISKS, risksFor } from '../src/analysis.js';
import {
  ARRIVAL,
  cameraOnArrival,
  cameraOnShortArrival,
  GATE_BEHIND,
  risenBy,
  SHORT_ARRIVAL,
} from '../src/island/arrival.js';
import { cardFor } from '../src/island/cards.js';
import { hasEntered } from '../src/island/entrance.js';
import { FIRST_LOOKS, loadLooks, randomizeLook, saveLooks } from '../src/island/looks.js';
import { analyzeMoving, milestones, planOnIsland } from '../src/island/plans.js';
import { track } from '../src/island/math.js';
import { loadTune, saveTune } from '../src/island/player.js';
import { FANFARE, pitch, TUNES } from '../src/island/tunes.js';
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
  const home = 260;
  const gate = home + GATE_BEHIND;
  const cameraAt = (time) => cameraOnArrival(time, home, 150);

  it('goes straight through the gate once the doors are open', () => {
    assert.ok(cameraAt(0).distance > gate);
    let time = 0;
    while (cameraAt(time).distance > gate) time += 0.05;
    const [, doorsAreOpen] = ARRIVAL.doorsOpen;
    assert.ok(time > doorsAreOpen - 0.4 && time < ARRIVAL.cuts[0], `passes at ${time}`);
    assert.equal(Math.abs(cameraAt(time).turn), 0);
    assert.ok(cameraAt(time).height < 14);
  });

  it('ends where the usual camera takes over', () => {
    // The usual camera fades in while this one settles, so only the direction has to match.
    for (const { turn } of [cameraAt(ARRIVAL.end), cameraOnShortArrival(SHORT_ARRIVAL.end, home)]) {
      assert.ok(Math.abs(Math.sin(turn)) < 1e-9);
    }
  });

  it('moves without jumps, apart from the two cuts', () => {
    const step = 0.05;
    for (let time = 0; time < ARRIVAL.end; time += step) {
      if (ARRIVAL.cuts.some((cut) => time < cut && time + step >= cut)) continue;
      const [before, after] = [cameraAt(time), cameraAt(time + step)];
      assert.ok(Math.abs(after.distance - before.distance) < 10);
      assert.ok(Math.abs(after.height - before.height) < 1);
      assert.ok(Math.abs(after.turn - before.turn) < 0.03);
    }
  });

  it('goes all the way around the island once, slowly', () => {
    const [from, to] = ARRIVAL.turns;
    assert.equal(cameraAt(from).turn, 0);
    assert.ok(Math.abs(cameraAt((from + to) / 2).turn - Math.PI) < 1e-9);
    assert.ok(Math.abs(cameraAt(to).turn - Math.PI * 2) < 1e-9);
    assert.ok(to - from >= 18);
  });

  it('has the island fully risen before the welcome', () => {
    assert.equal(risenBy(ARRIVAL.islandRises, ARRIVAL), 0);
    assert.equal(risenBy(ARRIVAL.welcome, ARRIVAL), 1);
    assert.equal(risenBy(SHORT_ARRIVAL.settles[1], SHORT_ARRIVAL), 1);
  });

  it('cuts on the big chords of the fanfare, and speaks once it is over', () => {
    const beat = 60 / FANFARE.bpm;
    const firstChord = ARRIVAL.fanfare + FANFARE.pickup * beat;
    const chords = FANFARE.horns.map(([at]) => firstChord + at * beat);
    for (const cut of ARRIVAL.cuts) {
      assert.ok(chords.some((time) => Math.abs(time - cut) < 0.1));
    }
    assert.ok(ARRIVAL.welcome > firstChord + 12 * beat);
  });

  it('is short only for people who have been before', () => {
    assert.equal(hasEntered(memoryStorage()), false);
    assert.equal(hasEntered(undefined), false);
    assert.equal(hasEntered(memoryStorage({ 'island-entered': '1' })), true);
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
