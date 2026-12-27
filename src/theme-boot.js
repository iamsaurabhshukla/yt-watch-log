// Runs before the page paints (classic script, so there is no flash of the wrong theme).
(function () {
  try {
    var p = localStorage.getItem('ywl-theme');
    var dark = p === 'dark' || (p !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  } catch (e) { document.documentElement.setAttribute('data-theme', 'light'); }
})();
