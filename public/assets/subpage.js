(function () {
  'use strict';
  try {
    var saved = localStorage.getItem('mesum_theme_v4');
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (saved === 'light') {
      document.documentElement.removeAttribute('data-theme');
      if (meta) meta.setAttribute('content', 'light');
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
      if (meta) meta.setAttribute('content', 'dark');
    }
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
})();
