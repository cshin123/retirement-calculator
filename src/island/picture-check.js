/* Shows the picture of the main page, before anything else is drawn, to people who tapped "See
   it in 3D". It isn't a module because modules run after the first paint. */
(function checkPicture() {
  try {
    const picture = window.sessionStorage.getItem('page-picture');
    if (!picture?.startsWith('data:image/')) return;
    const { classList, style } = document.documentElement;
    classList.add('from-page');
    style.setProperty('--page', `url("${picture}")`);
    // Where the chest was, which keeps sending out light.
    const light = /^(\d+) (\d+)$/.exec(window.sessionStorage.getItem('page-light'));
    if (!light) return;
    style.setProperty('--light-x', `${light[1]}px`);
    style.setProperty('--light-y', `${light[2]}px`);
  } catch {
    // Storage is blocked, so the usual loading screen shows.
  }
})();
