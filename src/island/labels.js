import { dollars } from '../format.js';

/** Labels this close to the walker's age give way to the walker. */
const NEAR_WALKER_YEARS = 3;
const GAP = 3;
const MOST_MOVES = 5;

/**
 * The labels that follow things on the island. The ones with a target can be tapped.
 *
 * @param {HTMLElement} container
 */
export function createLabels(container) {
  const pins = new Map();
  let taken = [];

  /** Adds a label, or updates the one that's there. */
  function pin(key, text, className = '', target = null) {
    let element = pins.get(key);
    if (!element) {
      element = document.createElement(target ? 'button' : 'span');
      element.style.visibility = 'hidden';
      element.append(document.createElement('b'));
      container.append(element);
      pins.set(key, element);
    }
    element.target = target;
    if (element.className !== className) element.className = className;
    if (element.lastChild.textContent !== text) {
      element.lastChild.textContent = text;
      element.size = null;
    }
    return key;
  }

  function hide(key) {
    const element = pins.get(key);
    if (element) element.style.visibility = 'hidden';
  }

  /**
   * Puts a label by a point, moving it clear of the ones already placed.
   *
   * @param {{isLeft?: boolean, isOptional?: boolean}} [options] An optional label hides instead
   *   of moving.
   */
  function put(area, key, point, { isLeft = false, isOptional = false } = {}) {
    const element = pins.get(key);
    if (!element || !point) return;
    element.size ??= [element.offsetWidth, element.offsetHeight];
    const [width, height] = element.size;
    const right = area.x + area.w;
    const isOff =
      !point.seen ||
      point.x < area.x - 10 ||
      point.x > right + 10 ||
      point.y < area.y - 10 ||
      point.y > area.y + area.h + 10;
    const wantedX = point.x - (isLeft ? width + 4 : width / 2);
    const x = Math.min(Math.max(wantedX, area.x + 6), right - width - 6);
    let y = Math.max(point.y - (isLeft ? height / 2 : height), area.y + 2);
    const findHit = () =>
      taken.find(
        (box) =>
          x < box.x + box.width + GAP &&
          x + width + GAP > box.x &&
          y < box.y + box.height + GAP &&
          y + height + GAP > box.y,
      );
    let hit = isOff ? undefined : findHit();
    for (let moves = 0; hit && !isOptional && moves < MOST_MOVES; moves += 1) {
      y = isLeft ? hit.y + hit.height + 4 : hit.y - height - 4;
      hit = findHit();
    }
    const isShown = !isOff && !hit && y >= area.y - 4;
    element.style.visibility = isShown ? '' : 'hidden';
    if (!isShown) return;
    element.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    taken.push({ x, y, width, height });
  }

  return {
    /** Decides which labels there are. Small screens get only the main ones. */
    update({ plan, analysis, signs, storm, isSmall }) {
      const { scene, result, household } = plan;
      const { firstAge, lastAge, retireAge, gap } = scene;
      const wanted = new Set();
      const add = (...label) => wanted.add(pin(...label));

      const doesLast = result.shortAge === null;
      const end = doesLast ? `Lasts to ${household.end}` : `Out of money at ${result.shortAge}`;
      add('end', end, doesLast ? '' : 'short', { kind: doesLast ? 'end' : 'out' });
      add('you', `You, ${firstAge}`, '', { kind: 'hiker' });
      const retire = result.yearsToRetirement ? `Retire at ${retireAge}` : 'Retire now';
      add('flag', retire, 'main', { kind: 'flag' });

      if (!isSmall) {
        for (let age = Math.ceil((firstAge + 4) / 10) * 10; age < lastAge - 3; age += 10) {
          add(`age${age}`, String(age), 'age');
        }
        signs.forEach(({ title }, index) => {
          add(`sign${index}`, title, 'sign', { kind: 'sign', index });
        });
        add('house', analysis.ownsHome ? 'Your house' : 'Your place', 'sign', { kind: 'house' });
        const ring = `main need${gap < 0 ? ' short' : ''}`;
        add('ring', `Spend ${dollars(household.spend)}`, ring, { kind: 'ring' });
        const { earliest } = analysis;
        if (!storm && earliest !== null && earliest !== retireAge) {
          add('works', `Works from ${earliest}`, 'works');
        }
      }

      for (const [key, element] of pins) {
        if (wanted.has(key)) {
          element.size ??= [element.offsetWidth, element.offsetHeight];
        } else {
          element.remove();
          pins.delete(key);
        }
      }
    },

    hideAll() {
      for (const key of pins.keys()) hide(key);
    },

    /**
     * Moves the labels to where things are on the screen now.
     *
     * @param {object} at Screen positions, from the world.
     * @param {{area: object, plan: object, walk: number|null}} view
     */
    place(at, { area, plan, walk }) {
      if (!at.top) return;
      taken = [];
      const isWalking = walk !== null;
      const placeAt = (key, point, options) => put(area, key, point, options);
      if (isWalking) {
        for (const key of pins.keys()) if (key !== 'end' && !key.startsWith('age')) hide(key);
      } else {
        // The higher of the flag and the ring keeps the spot above it.
        const isShort = plan.scene.gap < 0;
        placeAt(isShort ? 'ring' : 'flag', isShort ? at.ringTop : at.top);
        placeAt(isShort ? 'flag' : 'ring', isShort ? at.flagLeft : at.ringLeft, { isLeft: true });
        placeAt('works', at.works, { isLeft: true });
        placeAt('you', at.you);
      }
      placeAt('end', plan.result.shortAge === null ? at.end : at.out, { isOptional: isWalking });
      if (!isWalking) {
        placeAt('house', at.house, { isOptional: true });
        at.signs.forEach((point, i) => placeAt(`sign${i}`, point, { isOptional: true }));
      }
      for (const point of at.ages) {
        const key = `age${point.age}`;
        if (isWalking && Math.abs(point.age - walk) < NEAR_WALKER_YEARS) hide(key);
        else placeAt(key, point, { isOptional: true });
      }
    },
  };
}
