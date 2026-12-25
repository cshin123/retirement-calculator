/* Which look the island gets: the painted-film one, or the simple one for phones that would lag. */

const STORAGE_KEY = 'island-look';
/** A phone can be slow for a day, on low battery say, so it gets another try after this. */
const TRY_AGAIN_MS = 7 * 24 * 60 * 60 * 1_000;
/** The longest one frame may take to draw. 30 a second leaves 33. */
export const FRAME_LIMIT_MS = 30;

/**
 * Whether to go straight to the simple look, without trying the other one.
 *
 * @param {object} from
 * @param {Pick<Storage, 'getItem'>} [from.storage]
 * @param {{deviceMemory?: number, connection?: {saveData?: boolean}}} from.device The navigator.
 * @param {string} from.search The page's address after the "?". `look=simple` or `look=full` decides it.
 * @param {number} from.now
 */
export function wantsSimple({ storage, device, search, now }) {
  const asked = new URLSearchParams(search).get('look');
  if (asked) return asked === 'simple';
  if (device.connection?.saveData || device.deviceMemory <= 2) return true;
  try {
    const slowAt = Number(storage?.getItem(STORAGE_KEY));
    return slowAt > 0 && now - slowAt < TRY_AGAIN_MS;
  } catch {
    return false;
  }
}

export function rememberSlow(storage, now) {
  try {
    storage?.setItem(STORAGE_KEY, String(now));
  } catch {
    // Storage is full or blocked, so it's measured again next time.
  }
}
