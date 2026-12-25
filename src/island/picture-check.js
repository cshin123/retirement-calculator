/* Shows the picture of the main page, before anything else is drawn, to people who tapped "See
   it in 3D". It isn't a module because modules run after the first paint. */
(function checkPicture() {
  try {
    const picture = window.sessionStorage.getItem('page-picture');
    if (!picture?.startsWith('data:image/')) return;
    document.documentElement.classList.add('from-page');
    document.documentElement.style.setProperty('--page', `url("${picture}")`);
  } catch {
    // Storage is blocked, so the usual loading screen shows.
  }
})();
