/*
 * Non-blocking brand font loader.
 *
 * Google Fonts' stylesheet was a render-blocking <link> (~1s on slow mobile).
 * The fonts use display=optional, so they never swap in late anyway; loading the
 * stylesheet after first paint costs nothing visually and removes it from the
 * critical path. A same-origin script is used (not an inline onload handler)
 * because the production CSP omits 'unsafe-inline' from script-src.
 */
(function () {
  var href =
    'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Cairo:wght@400;600;700;800;900&family=Tajawal:wght@400;500;700;800;900&display=optional';
  function load() {
    if (document.querySelector('link[data-wasel-fonts]')) { return; }
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute('data-wasel-fonts', '');
    document.head.appendChild(link);
  }
  load();
})();
