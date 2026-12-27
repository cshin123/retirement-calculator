import { createWarp, WARP_SECONDS } from './warp.js';

const FILM = new URL('../../assets/chest/open.mp4', import.meta.url);
/** Drawing slower than this for a while makes the picture a little less sharp. */
const SLOW_FRAME_MS = 26;
const SLOW_FRAMES = 8;
const LEAST_SCALE = 1;
/** If the film stops for this long, the rest goes on without it. */
const STALLED_MS = 700;

async function loadFilm() {
  const response = await fetch(FILM);
  if (!response.ok) throw new Error(`The chest film: ${response.status}`);
  const video = document.createElement('video');
  Object.assign(video, { muted: true, playsInline: true, preload: 'auto' });
  video.disableRemotePlayback = true;
  // Kept whole, so it can't stop halfway to load more.
  video.src = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: 'video/mp4' }));
  await new Promise((resolve, reject) => {
    video.addEventListener('canplaythrough', resolve, { once: true });
    video.addEventListener('error', () => reject(video.error), { once: true });
    video.load();
  });
  return video;
}

/** Twists the page itself into the chest, for browsers that can't draw a picture of it. */
function pullIn(page, { x, y }) {
  const box = page.getBoundingClientRect();
  page.style.transformOrigin = `${x - box.x}px ${y - box.y}px`;
  return page.animate(
    [
      { transform: 'none' },
      { transform: 'scale(0.4) rotate(35deg)' },
      { transform: 'scale(0) rotate(150deg)' },
    ],
    { delay: 700, duration: 1_100, easing: 'cubic-bezier(0.6, 0, 0.8, 0.6)', fill: 'forwards' },
  );
}

/** The chest opening and taking the page with it, over everything else on the screen. */
export class ChestOpening {
  #film = null;
  #warp = null;
  #frame = 0;
  #hasPicture = false;
  /** The page itself being pulled in, if there's no picture of it. */
  #pull = null;

  /** Starts loading the film. */
  prepare() {
    this.#film ??= loadFilm();
    // Whoever needs it deals with it failing.
    this.#film.catch(() => {});
  }

  /** Gets the drawing ready. It takes a moment, so do it while nothing is moving. */
  warmUp() {
    this.#warp ??= createWarp();
    this.#warp.fit({ width: window.innerWidth, height: window.innerHeight });
  }

  /**
   * Resolves once everything it takes is here. Without a picture of the page, the page itself
   * stays behind the chest.
   *
   * @param {Promise<HTMLCanvasElement>} picture
   */
  async load(picture) {
    this.prepare();
    this.warmUp();
    const [film, page] = await Promise.all([this.#film, picture.catch(() => null)]);
    try {
      this.#warp.setPage(page);
      this.#hasPicture = page !== null;
    } catch {
      // Some browsers don't let a picture of a page be used here.
      this.#hasPicture = false;
      this.#warp.setPage(null);
    }
    this.#warp.showFilm(film);
  }

  /**
   * Plays it. Resolves at the end, with the light still filling the screen.
   *
   * @param {{x: number, y: number, size: number}} from Where the chest is on the page.
   */
  async play(from) {
    const warp = this.#warp;
    const film = await this.#film;
    const screen = { width: window.innerWidth, height: window.innerHeight };
    warp.fit(screen);
    warp.draw(0, from, screen);
    document.body.append(warp.canvas);
    document.documentElement.classList.add('warping');
    film.currentTime = 0;
    await film.play();
    if (!this.#hasPicture) {
      const middle = { x: screen.width / 2, y: screen.height / 2 };
      this.#pull = pullIn(document.querySelector('main'), middle);
    }
    await new Promise((resolve) => {
      let seconds = 0;
      let last = performance.now();
      let movedAt = last;
      let filmSeconds = 0;
      let slowFrames = 0;
      const draw = (now) => {
        const passed = Math.max(0, now - last);
        last = now;
        if (film.currentTime !== filmSeconds) movedAt = now;
        filmSeconds = film.currentTime;
        // The film's own clock moves in steps, so this one runs evenly and stays close to it.
        seconds += passed / 1_000;
        if (now - movedAt < STALLED_MS) seconds += (filmSeconds - seconds) * 0.12;
        slowFrames = passed > SLOW_FRAME_MS ? slowFrames + 1 : 0;
        if (slowFrames === SLOW_FRAMES) {
          slowFrames = 0;
          warp.fit(screen, Math.max(LEAST_SCALE, warp.scale * 0.75));
        }
        if (film.readyState >= film.HAVE_CURRENT_DATA) warp.showFilm(film);
        warp.draw(Math.min(seconds, WARP_SECONDS), from, screen);
        if (film.ended || seconds >= WARP_SECONDS) resolve();
        else this.#frame = requestAnimationFrame(draw);
      };
      this.#frame = requestAnimationFrame(draw);
    });
  }

  /** Clears the screen again. */
  async stop() {
    cancelAnimationFrame(this.#frame);
    this.#warp?.canvas.remove();
    this.#pull?.cancel();
    document.documentElement.classList.remove('warping');
    try {
      (await this.#film)?.pause();
    } catch {
      // It never loaded.
    }
  }
}
