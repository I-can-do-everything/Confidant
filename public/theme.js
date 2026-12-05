/*
  Runs synchronously in <head>, before first paint, so the page never flashes
  the wrong theme. With no saved choice the CSS follows prefers-color-scheme on
  its own; a saved "light" or "dark" is stamped on <html> as data-theme.
  Kept as an external file because the Content-Security-Policy allows only
  script-src 'self' (no inline scripts).
*/
(function () {
  var pref = 'system';
  try {
    var saved = localStorage.getItem('confidant:theme');
    if (saved === 'light' || saved === 'dark') pref = saved;
  } catch (e) {
    /* storage blocked: follow the system */
  }
  var root = document.documentElement;
  root.setAttribute('data-theme-pref', pref);
  if (pref !== 'system') root.setAttribute('data-theme', pref);
})();
