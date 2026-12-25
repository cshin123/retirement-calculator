/* Decides, before anything is drawn, whether to play the opening. It isn't a module because
   modules run after the first paint, and the page would flash before the opening covered it.
   It plays once in each browser, and never for people who asked for less motion. */
(function checkOpening() {
  const STORAGE_KEY = 'retnum1-opening-seen';
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // A link to one part of the page should go straight there.
    if (document.hidden || window.location.hash) return;
    if (window.localStorage.getItem(STORAGE_KEY)) return;
    window.localStorage.setItem(STORAGE_KEY, '1');
    document.documentElement.classList.add('opening');
  } catch {
    // Storage is blocked, so it would play on every visit. Skip it.
  }
})();
