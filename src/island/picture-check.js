/* Shows the light inside the chest, before anything else is drawn, to people who came through it.
   It isn't a module because modules run after the first paint. */
(function checkChest() {
  try {
    const cameByChest = window.sessionStorage.getItem('came-by-chest');
    window.sessionStorage.removeItem('came-by-chest');
    if (cameByChest) document.documentElement.classList.add('from-page');
  } catch {
    // Storage is blocked, so the usual loading screen shows.
  }
})();
