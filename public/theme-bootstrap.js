// Theme bootstrap: apply the persisted color scheme before first paint so a
// light-mode user never sees a dark flash (or vice versa).
// Loaded as an external script from index.html because the production CSP
// (script-src 'self') blocks inline scripts.
(function () {
  try {
    var stored = localStorage.getItem('wasel-theme');
    var light = stored === 'light' ||
      ((!stored || stored === 'system') &&
        window.matchMedia('(prefers-color-scheme: light)').matches);
    if (light) { document.documentElement.setAttribute('data-theme', 'light'); }
  } catch (e) { /* default dark */ }
})();
