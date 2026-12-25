import { byId } from '../ui/dom.js';
import { createMusic } from './music.js';
import { pickHtml, tappedValue } from './pick.js';
import { TUNES } from './tunes.js';

/** Long enough for the last notes to fade. */
const FADE_MS = 2_500;
const OFF = { name: 'Off', about: 'No sound' };

/**
 * The music button and its list. Nothing plays until someone picks a tune, and the sound is
 * worked out on the device, so there's nothing to download.
 *
 * @returns {{setStorm: (isOn: boolean) => void}}
 */
export function createPlayer() {
  const Sound = window.AudioContext ?? window.webkitAudioContext;
  let music = null;
  let speaker = null;
  let isStormy = false;
  if (!Sound) return { setStorm() {} };

  const button = byId('music');
  const dialog = byId('tunes');
  const list = byId('tune-list');

  function show() {
    const playing = music?.playing ?? '';
    const label = playing ? `Music, playing ${TUNES[playing].name}` : 'Music, off';
    button.classList.toggle('on', Boolean(playing));
    button.setAttribute('aria-label', label);
    list.innerHTML = [['', OFF], ...Object.entries(TUNES)]
      .map(([id, { name, about }]) =>
        pickHtml({
          attributes: `data-tune="${id}" aria-pressed="${id === playing}"`,
          title: name,
          side: id && id === playing ? 'Playing' : '',
          text: about,
        }),
      )
      .join('');
  }

  function start() {
    speaker = new Sound();
    music = createMusic(speaker);
    if (isStormy) music.storm(true);
  }

  function play(id) {
    try {
      if (id && !music) start();
      if (id) speaker.resume();
      music?.play(id);
      if (music && !id) {
        setTimeout(() => {
          if (!music.playing) speaker.suspend();
        }, FADE_MS);
      }
    } catch {
      // The browser won't make sound, so take the button away.
      button.hidden = true;
    }
    show();
  }

  button.hidden = false;
  show();
  button.addEventListener('click', () => dialog.showModal());
  dialog.addEventListener('click', ({ target }) => {
    if (target === dialog) dialog.close();
  });
  list.addEventListener('click', (event) => {
    const id = tappedValue(event, 'tune');
    if (id === undefined) return;
    play(id);
    list.querySelector(`[data-tune="${id}"]`).focus();
  });
  // Leaving the page stops the sound, and coming back picks it up.
  document.addEventListener('visibilitychange', () => {
    if (!music?.playing) return;
    if (document.hidden) speaker.suspend();
    else speaker.resume();
  });

  return {
    setStorm(isOn) {
      isStormy = isOn;
      music?.storm(isOn);
    },
  };
}
