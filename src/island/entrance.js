import { byId } from '../ui/dom.js';
import { ARRIVAL } from './arrival.js';

const STORAGE_KEY = 'island-entered';
/** Time to take in the gate when it opens by itself. */
const LOOK_AT_GATE_MS = 1_900;
/** Time for the light they came through to open first. */
const LIGHT_MS = 1_400;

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
 * on a first visit and for anyone coming from the main page. Opening or reloading the 3D page
 * later gets a short one.
 */
export class Entrance {
  #world;
  #film;
  #player;
  #storage;
  #getTour;
  #onEnd;
  #timer = 0;
  /** What's still to come on the flight, and when. */
  #cues = [];
  /** 'gate', 'flight', or null once the controls are back. */
  #stage = null;

  /**
   * @param {object} parts
   * @param {object} parts.world
   * @param {object} [parts.film] The gate, filmed. Without it the world draws one.
   * @param {object} parts.player
   * @param {Storage} [parts.storage]
   * @param {() => import('./tour.js').TourLine[]} parts.getTour What to say on the way around.
   * @param {() => void} parts.onEnd
   */
  constructor({ world, film = null, player, storage, getTour, onEnd }) {
    this.#world = world;
    this.#film = film;
    this.#player = player;
    this.#storage = storage;
    this.#getTour = getTour;
    this.#onEnd = onEnd;
    byId('enter').addEventListener('click', () => this.#openGate());
    byId('enter-quietly').addEventListener('click', () => {
      this.#player.turnOff();
      this.#openGate();
    });
    byId('skip-entrance').addEventListener('click', () => this.#skip());
    window.addEventListener('keydown', ({ key }) => {
      if (key === 'Escape') this.#skip();
    });
  }

  get isPlaying() {
    return this.#stage !== null;
  }

  /** @param {{byChest: boolean}} options Whether they came through the chest on the main page. */
  async start({ byChest }) {
    // Tapping "See it in 3D" asks for the whole thing, gate and all.
    if (!byChest && hasEntered(this.#storage)) {
      this.#world.arrive({ isShort: true });
      this.#player.stopFanfare();
      this.#show('flight');
      return;
    }
    this.#world.arrive({ isShort: false, film: this.#film });
    this.#film?.wait({ byChest });
    this.#player.waitAtGate();
    this.#show('gate');
    // The tap to go in is also what lets the browser play music. Without that need, or for
    // someone who just tapped "See it in 3D", the gate opens by itself.
    const needsTap = await this.#player.needsTap();
    if (this.#stage !== 'gate') return;
    const wait = byChest ? LIGHT_MS : 0;
    if (needsTap) {
      this.#timer = setTimeout(() => this.#offerToEnter(), wait);
    } else {
      this.#timer = setTimeout(() => this.#openGate(), wait + LOOK_AT_GATE_MS);
    }
  }

  /** @param {object} [film] The gate, filmed, if it wasn't there at the start. */
  replay(film = this.#film) {
    this.#film = film;
    this.#world.arrive({ isShort: false, film });
    film?.wait();
    this.#player.waitAtGate();
    this.#show('gate');
    this.#timer = setTimeout(() => this.#openGate(), LOOK_AT_GATE_MS);
  }

  /** Call on every frame. Brings the controls back when the flight is nearly done. */
  update() {
    while (this.#cues.length && this.#world.arrivalSeconds > this.#cues[0].at) {
      this.#cues.shift().play();
    }
    if (this.#stage === 'flight' && !this.#world.isArriving) {
      this.#show(null);
      document.documentElement.classList.remove('from-page');
      this.#onEnd();
    }
  }

  #welcome() {
    this.#player.say('welcome');
    document.body.classList.add('welcoming');
  }

  #cuesFor({ at, seconds, id, text }) {
    const caption = byId('tour-line');
    const begin = () => {
      this.#player.say(id);
      caption.textContent = text;
      caption.classList.add('on');
    };
    return [
      { at, play: begin },
      { at: at + seconds, play: () => caption.classList.remove('on') },
    ];
  }

  #offerToEnter() {
    byId('enter-choices').hidden = false;
    byId('enter').focus({ preventScroll: true });
  }

  #openGate() {
    if (this.#stage !== 'gate') return;
    clearTimeout(this.#timer);
    rememberEntering(this.#storage);
    this.#cues = [
      { at: ARRIVAL.welcome, play: () => this.#welcome() },
      ...this.#getTour().flatMap((line) => this.#cuesFor(line)),
    ];
    this.#film?.open();
    this.#world.openGate();
    this.#player.playFanfare(ARRIVAL.fanfare);
    this.#show('flight');
  }

  #skip() {
    if (!this.isPlaying) return;
    this.#openGate();
    this.#cues = [];
    this.#player.stopFanfare();
    this.#player.stopTalking();
    this.#world.skipArrival();
  }

  #show(stage) {
    this.#stage = stage;
    const { classList } = document.body;
    classList.toggle('arriving', stage !== null);
    classList.toggle('at-gate', stage === 'gate');
    classList.remove('welcoming');
    byId('tour-line').classList.remove('on');
    byId('entrance').hidden = stage === null;
    byId('enter-choices').hidden = true;
    byId('skip-entrance').hidden = stage !== 'flight';
    byId('ui').inert = stage !== null;
  }
}
