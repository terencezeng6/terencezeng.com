/* ==========================================================================
   Gallery Lazy-Load & Smooth Fade-In Controller
   Exposes window.PortfolioGalleryFade = { register(img) }.
   - Applies .gal-img and decoding="async".
   - Supports both immediate src images and IntersectionObserver data-src images
     (never fires false error state while waiting for data-src activation).
   - Waits for load + img.decode() (catching decode rejections cleanly),
     then toggles .is-loaded on the next animation frame so images fade in
     smoothly without blur lag and never get stuck invisible on cached reloads.
   ========================================================================== */

(function () {
  'use strict';

  const registered = typeof WeakSet === 'function' ? new WeakSet() : null;
  let reducedMotionQuery = null;

  function prefersReducedMotion() {
    if (typeof window.matchMedia !== 'function') {
      return false;
    }
    if (!reducedMotionQuery) {
      reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    }
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function markLoaded(img, isError) {
    img.classList.add('is-loaded');
    if (isError) {
      img.classList.add('is-error');
    }
    const wrap = typeof img.closest === 'function' ? img.closest('.gal-img-wrap') : null;
    if (wrap) {
      wrap.classList.remove('is-loading');
      wrap.classList.add('is-loaded');
    }
  }

  function register(img) {
    if (!img || img.nodeType !== 1) {
      return img;
    }

    img.classList.add('gal-img');
    img.decoding = 'async';
    img.setAttribute('decoding', 'async');

    if (registered && registered.has(img)) {
      if (img.hasAttribute('src') && img.complete && img.naturalWidth > 0 && !img.classList.contains('is-loaded')) {
        markLoaded(img, false);
      }
      return img;
    }
    if (registered) {
      registered.add(img);
    }

    let revealed = false;

    function reveal(isError) {
      if (revealed) {
        return;
      }
      revealed = true;
      img.removeEventListener('load', onLoadReady);
      img.removeEventListener('error', onError);

      if (prefersReducedMotion() || typeof window.requestAnimationFrame !== 'function') {
        markLoaded(img, isError);
        return;
      }

      window.requestAnimationFrame(function () {
        markLoaded(img, isError);
      });
    }

    function onLoadReady() {
      if (revealed) {
        return;
      }
      if (typeof img.decode === 'function') {
        img.decode().then(
          function () {
            reveal(false);
          },
          function () {
            reveal(false);
          }
        );
      } else {
        reveal(false);
      }
    }

    function onError() {
      if (!img.hasAttribute('src')) {
        return;
      }
      reveal(true);
    }

    const hasSrc = img.hasAttribute('src') && Boolean(img.getAttribute('src'));
    const hasDeferredSrc = Boolean(img.getAttribute('data-src'));

    if (hasSrc && img.complete && img.naturalWidth > 0) {
      onLoadReady();
    } else if (hasSrc && img.complete) {
      onError();
    } else {
      img.addEventListener('load', onLoadReady);
      img.addEventListener('error', onError);
      if (!hasSrc && !hasDeferredSrc) {
        reveal(true);
      }
    }

    return img;
  }

  window.PortfolioGalleryFade = {
    register: register
  };
})();
