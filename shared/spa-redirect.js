/* GitHub Pages SPA route forwarder for clean paths (/about, /projects, /gallery, /extras). */
(function () {
  'use strict';

  const VALID_SECTIONS = ['about', 'projects', 'gallery', 'extras'];
  const cleaned = (window.location.pathname || '')
    .replace(/^\//, '')
    .replace(/\.html$/i, '')
    .replace(/\/$/, '')
    .toLowerCase();

  if (VALID_SECTIONS.indexOf(cleaned) === -1) {
    return;
  }

  let nextSearch = '?_route=' + encodeURIComponent(cleaned);
  try {
    const params = new URLSearchParams(window.location.search || '');
    params.set('_route', cleaned);
    nextSearch = '?' + params.toString();
  } catch (_) {
    // Fallback when URLSearchParams is unavailable.
  }

  document.documentElement.classList.add('is-redirecting');
  window.location.replace('/' + nextSearch);
})();
