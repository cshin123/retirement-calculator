/* Shows the light inside the chest, before anything else is drawn, to people who came through it.
   It isn't a module because modules run after the first paint. */
(function checkChest() {
  /** Longer ago than this, they got here some other way. */
  const RECENT_MS = 20_000;
  const LIGHT = '../assets/chest/light.webp';
  const root = document.documentElement;

  /** The light goes in as soon as there's a place for it, turned as far as it was. */
  function addLight(startedAt) {
    const watcher = new MutationObserver(() => {
      const loading = document.getElementById('loading');
      if (!loading) return;
      watcher.disconnect();
      const light = new Image();
      light.className = 'chest-end';
      light.alt = '';
      light.decoding = 'sync';
      light.src = LIGHT;
      light.style.setProperty('--light-age', `${Date.now() - startedAt}ms`);
      loading.prepend(light);
    });
    watcher.observe(root, { childList: true, subtree: true });
  }

  try {
    const startedAt = Number(window.sessionStorage.getItem('came-by-chest'));
    window.sessionStorage.removeItem('came-by-chest');
    if (!startedAt || Date.now() - startedAt > RECENT_MS) return;
    root.classList.add('from-page');
    addLight(startedAt);
  } catch {
    // Storage is blocked, so the usual loading screen shows.
  }
})();
