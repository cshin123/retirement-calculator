/* Which look the island gets: the painted-film one, or the simple one for phones that would lag. */

/** Holds the look someone picked, 'full' or 'simple', or else the time it proved too slow. */
const STORAGE_KEY = 'island-style';
/** A phone can be slow for a day, on low battery say, so it gets another try after this. */
const TRY_AGAIN_MS = 7 * 24 * 60 * 60 * 1_000;
/**
 * The longest one frame may take in the test behind the loading screen. The test makes a phone
 * finish each frame before it starts the next, from a standing start, so one that runs smoothly
 * can still take 50. This only rules out those with no hope. The rest are watched as they go.
 */
export const FRAME_LIMIT_MS = 90;

function read(storage) {
  try {
    return storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function write(storage, value) {
  try {
    storage?.setItem(STORAGE_KEY, value);
  } catch {
    // Storage is full or blocked, so it's worked out again next time.
  }
}

/**
 * The look to use without any test, or null to find out what this device can do.
 *
 * @param {object} from
 * @param {Pick<Storage, 'getItem'>} [from.storage]
 * @param {string} from.search The page's address after the "?". `look=simple` or `look=full` decides it.
 * @param {number} from.now
 * @returns {'full' | 'simple' | null}
 */
export function settledLook({ storage, search, now }) {
  const saved = read(storage);
  for (const look of [new URLSearchParams(search).get('look'), saved]) {
    if (look === 'full' || look === 'simple') return look;
  }
  const slowAt = Number(saved);
  return slowAt > 0 && now - slowAt < TRY_AGAIN_MS ? 'simple' : null;
}

/** Keeps the look someone picked, whatever the tests say. */
export const pickLook = (storage, look) => write(storage, look);

export const rememberSlow = (storage, now) => write(storage, String(now));
