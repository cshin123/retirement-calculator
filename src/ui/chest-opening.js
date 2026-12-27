import { createWarp, WARP_SECONDS } from './warp.js';

const FILM = new URL('../../assets/chest/open.mp4', import.meta.url);
const LIGHT = new URL('../../assets/chest/light.webp', import.meta.url);
/** The still of the light fades in over the end of the film, and keeps moving after it. */
const LIGHT_FROM = 2.74;
/** The busiest moment, which tells how sharp this device can draw it. */
const BUSIEST = 1.25;
/** Leaves time in each frame for the film and the rest of the page. */
const FRAME_BUDGET_MS = 7;
const LEAST_SCALE = 1;
/** If the film stops for this long, the rest goes on without it. */
const STALLED_MS = 700;

async function loadLight() {
  const light = new Image();
  light.src = LIGHT.href;
  light.alt = '';
  light.className = 'chest-end';
  await light.decode();
  return light;
}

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
  // Starting it once now, out of sight, makes it start at once later.
  await video.play();
  video.pause();
  video.currentTime = 0;
  return video;
}

/** Tells when there's a new picture in the film, and which moment it's of. */
function followFilm(film) {
  if (!film.requestVideoFrameCallback) {
    return { seconds: null, take: () => film.currentTime, stop() {} };
  }
  let isNew = false;
  let handle = 0;
  const frames = {
    seconds: 0,
    /** The moment of a picture that hasn't been taken yet, or null. */
    take() {
      if (!isNew) return null;
      isNew = false;
      return frames.seconds;
    },
    stop: () => film.cancelVideoFrameCallback(handle),
  };
  const note = (_, { mediaTime }) => {
    isNew = true;
    frames.seconds = mediaTime;
    handle = film.requestVideoFrameCallback(note);
  };
  handle = film.requestVideoFrameCallback(note);
  return frames;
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
  #light = null;
  /** Holds the light over the end of the film. */
  #end = null;
  #page = null;
  #hasPicture = false;
  #sharpness = 1;
  /** The page itself being pulled in, if there's no picture of it. */
  #pull = null;

  /** Starts loading the film. */
  prepare() {
    this.#film ??= loadFilm();
    this.#light ??= loadLight();
    // Whoever needs them deals with them failing.
    this.#film.catch(() => {});
    this.#light.catch(() => {});
  }

  /**
   * Gets the drawing ready, and finds how sharp it can be. It takes a moment, so do it while
   * nothing is moving.
   *
   * @param {Promise<HTMLCanvasElement>} picture
   */
  async warmUp(picture) {
    this.#warp ??= createWarp();
    this.prepare();
    const warp = this.#warp;
    const [film, page] = await Promise.all([this.#film, picture.catch(() => null)]);
    if (page && page === this.#page) return;
    this.#page = page;
    try {
      warp.setPage(page);
      this.#hasPicture = page !== null;
    } catch {
      // Some browsers don't let a picture of a page be used here.
      this.#hasPicture = false;
      warp.setPage(null);
    }
    warp.showFilm(film);
    const screen = { width: window.innerWidth, height: window.innerHeight };
    warp.fit(screen);
    const from = { x: screen.width / 2, y: screen.height / 2, size: 178 };
    // The first ones include getting the graphics chip ready.
    for (const moment of [0, BUSIEST, BUSIEST]) warp.time(moment, from, screen);
    const took = Math.min(...[0, 1, 2].map(() => warp.time(BUSIEST, from, screen)));
    if (took > FRAME_BUDGET_MS) {
      warp.fit(screen, Math.max(LEAST_SCALE, warp.scale * Math.sqrt(FRAME_BUDGET_MS / took)));
    }
    this.#sharpness = warp.scale;
  }

  /**
   * Resolves once everything it takes is here. Without a picture of the page, the page itself
   * stays behind the chest.
   *
   * @param {Promise<HTMLCanvasElement>} picture
   */
  async load(picture) {
    await Promise.all([this.warmUp(picture), this.#light]);
  }

  /**
   * Plays it. Resolves at the end, with the light still filling the screen and turning.
   *
   * @param {{x: number, y: number, size: number}} from Where the chest is on the page.
   * @returns {Promise<number>} When the light started to turn, on the computer's clock.
   */
  async play(from) {
    const warp = this.#warp;
    const [film, light] = await Promise.all([this.#film, this.#light]);
    const screen = { width: window.innerWidth, height: window.innerHeight };
    warp.fit(screen, this.#sharpness);
    warp.draw({ seconds: 0, filmSeconds: 0 }, from, screen);
    const end = this.#makeEnd();
    document.body.append(warp.canvas, end);
    const { classList } = document.documentElement;
    classList.add('warping');
    classList.toggle('has-picture', this.#hasPicture);
    const frames = followFilm(film);
    await film.play();
    if (!this.#hasPicture) {
      const middle = { x: screen.width / 2, y: screen.height / 2 };
      this.#pull = pullIn(document.querySelector('main'), middle);
    }
    let lightSince = 0;
    await new Promise((resolve) => {
      let seconds = 0;
      let last = performance.now();
      let movedAt = last;
      let before = 0;
      const draw = (now) => {
        const passed = Math.max(0, now - last) / 1_000;
        last = now;
        const { currentTime } = film;
        if (currentTime !== before) movedAt = now;
        before = currentTime;
        // The film's own clock moves in steps, so this one runs evenly and stays close to it. It
        // waits for the film to start.
        const isStalled = now - movedAt > STALLED_MS;
        if (currentTime > 0 || isStalled) seconds += passed;
        if (!isStalled) seconds += (currentTime - seconds) * (seconds < 0.2 ? 0.3 : 0.06);
        const shown = frames.take();
        if (shown !== null) warp.showFilm(film);
        warp.draw(
          { seconds: Math.min(seconds, WARP_SECONDS), filmSeconds: frames.seconds ?? seconds },
          from,
          screen,
        );
        if (!lightSince && seconds > LIGHT_FROM) {
          lightSince = Date.now();
          end.append(light);
          end.classList.add('on');
        }
        if (film.ended || seconds >= WARP_SECONDS) resolve();
        else this.#frame = requestAnimationFrame(draw);
      };
      this.#frame = requestAnimationFrame(draw);
    });
    frames.stop();
    return lightSince;
  }

  #makeEnd() {
    this.#end?.remove();
    this.#end = document.createElement('div');
    this.#end.id = 'chest-end';
    this.#end.setAttribute('aria-hidden', 'true');
    return this.#end;
  }

  /** Clears the screen again. */
  async stop() {
    cancelAnimationFrame(this.#frame);
    this.#warp?.canvas.remove();
    this.#end?.remove();
    this.#pull?.cancel();
    document.documentElement.classList.remove('warping', 'has-picture');
    try {
      (await this.#film)?.pause();
    } catch {
      // It never loaded.
    }
  }
}
