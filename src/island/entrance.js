import { byId } from '../ui/dom.js';

const STORAGE_KEY = 'island-entered';
/** Time to take in the gate when it opens by itself. */
const LOOK_AT_GATE_MS = 1_900;

export function hasEntered(storage) {
  try {
    return Boolean(storage?.getItem(STORAGE_KEY));
  } catch {
    return false;
  }
}

function rememberEntering(storage) {
  try {
    storage?.setItem(STORAGE_KEY, '1');
  } catch {
    // Storage is full or blocked, so the full entrance plays next time too.
  }
}

/**
 * The way onto the island: a gate in the sea, then a flight through it. The full version plays
 * on a first visit, and a short one after that.
 */
export class Entrance {
  #world;
  #player;
  #storage;
  #onEnd;
  #timer = 0;
  /** 'gate', 'flight', or null once the controls are back. */
  #stage = null;

  /** @param {{world: object, player: object, storage?: Storage, onEnd: () => void}} parts */
  constructor({ world, player, storage, onEnd }) {
    this.#world = world;
    this.#player = player;
    this.#storage = storage;
    this.#onEnd = onEnd;
    byId('enter').addEventListener('click', () => this.#openGate());
    byId('enter-quietly').addEventListener('click', () => {
      this.#player.turnOff();
      this.#openGate();
    });
    byId('entrance').addEventListener('click', ({ target }) => {
      // The tap that opens the gate shouldn't also rush through it.
      if (this.#stage === 'flight' && !target.closest('#enter-choices')) this.#world.hurry();
    });
    window.addEventListener('keydown', ({ key }) => {
      if (key === 'Escape') this.#skip();
    });
  }

  get isPlaying() {
    return this.#stage !== null;
  }

  async start() {
    if (hasEntered(this.#storage)) {
      this.#world.arrive({ isShort: true });
      this.#show('flight');
      return;
    }
    this.#world.arrive({ isShort: false });
    this.#show('gate');
    // The tap to go in is also what lets the browser play music. Without that need, or for
    // someone who just tapped "See it in 3D", the gate opens by itself.
    const needsTap = await this.#player.needsTap();
    if (this.#stage !== 'gate') return;
    if (needsTap) {
      this.#offerToEnter();
    } else {
      this.#timer = setTimeout(() => this.#openGate(), LOOK_AT_GATE_MS);
    }
  }

  replay() {
    this.#world.arrive({ isShort: false });
    this.#show('gate');
    this.#timer = setTimeout(() => this.#openGate(), LOOK_AT_GATE_MS);
  }

  /** Call on every frame. Brings the controls back when the flight is nearly done. */
  update() {
    if (this.#stage === 'flight' && !this.#world.isArriving) {
      this.#show(null);
      this.#onEnd();
    }
  }

  #offerToEnter() {
    byId('enter-choices').hidden = false;
    byId('enter').focus({ preventScroll: true });
  }

  #openGate() {
    if (this.#stage !== 'gate') return;
    clearTimeout(this.#timer);
    rememberEntering(this.#storage);
    this.#world.openGate();
    this.#player.swell();
    this.#show('flight');
  }

  #skip() {
    if (!this.isPlaying) return;
    this.#openGate();
    this.#world.hurry();
  }

  #show(stage) {
    this.#stage = stage;
    const { classList } = document.body;
    classList.toggle('arriving', stage !== null);
    classList.toggle('at-gate', stage === 'gate');
    byId('entrance').hidden = stage === null;
    byId('enter-choices').hidden = true;
    byId('skip-entrance').hidden = stage !== 'flight';
    byId('ui').inert = stage !== null;
  }
}
