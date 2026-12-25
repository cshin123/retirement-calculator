/**
 * Keeps the screen from dimming while there's something to watch. Browsers let go of it whenever
 * the page is hidden, and some can't do it at all.
 *
 * @param {Navigator} device
 * @returns {(isNeeded: boolean) => void} Call it as often as you like.
 */
export function createScreenKeeper(device) {
  let isWanted = false;
  let isAsking = false;
  let lock = null;

  async function ask() {
    isAsking = true;
    try {
      lock = await device.wakeLock.request('screen');
    } catch {
      // Refused, such as when the battery is low. Asking on every frame wouldn't help.
      isWanted = null;
    }
    isAsking = false;
    if (lock && !isWanted) letGo();
  }

  function letGo() {
    lock?.release().catch(() => {});
    lock = null;
  }

  return (isNeeded) => {
    if (!device.wakeLock) return;
    if (!isNeeded) {
      isWanted = false;
      letGo();
      return;
    }
    if (isWanted === null || isAsking || (lock && !lock.released)) return;
    isWanted = true;
    ask();
  };
}
