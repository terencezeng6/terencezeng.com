/* ==========================================================================
   Gallery Layout Engine: Three-Column Shortest-Column Masonry
   - Balanced 3 columns on desktop (>820px), 2 columns on tablet (<=820px),
     1 column on mobile (<=520px), flat chronological order with no year
     separation and exact natural aspect ratio (zero cropping).
   - Loads crisp 800px WebP thumbnails on demand via IntersectionObserver
     (rootMargin: 200px) so initial page load fetches only visible + imminent
     tiles, with fetchpriority="high" for above-the-fold photos and zero
     gallery network requests while the gallery section is hidden.
   - Preloads full-resolution original on desktop mouse hover intent (debounced),
     primary mouse pointerdown, or keyboard focus so clicking into the lightbox
     feels instant without downloading originals during touch scrolling.
   - Safe DOM construction via createElement/textContent/setAttribute only.
   ========================================================================== */

(function () {
  'use strict';

  function isSafeImageUrl(url) {
    if (typeof url !== 'string') {
      return false;
    }
    if (/[\u0000-\u001f\u007f]/.test(url)) {
      return false;
    }
    const trimmed = url.trim();
    if (!trimmed || trimmed.indexOf('//') === 0) {
      return false;
    }
    try {
      const parsed = new URL(trimmed, window.location.href);
      if (parsed.protocol === 'https:') {
        return true;
      }
      return (
        parsed.origin === window.location.origin &&
        (parsed.protocol === 'http:' || parsed.protocol === 'https:')
      );
    } catch (_) {
      return false;
    }
  }

  function initMasonryGallery() {
    const container = document.querySelector('[data-gallery-grid]');
    const photos = Array.isArray(window.GALLERY_PHOTOS) ? window.GALLERY_PHOTOS : [];
    if (!container || photos.length === 0) {
      return;
    }

    const galleryPanel = typeof container.closest === 'function'
      ? container.closest('[data-panel="gallery"]')
      : null;

    function isGalleryVisible() {
      if (galleryPanel && galleryPanel.hidden) {
        return false;
      }
      const rect = container.getBoundingClientRect();
      return rect.width >= 100 || container.clientWidth >= 100;
    }

    function activateImage(img, highPriority) {
      if (!img) {
        return;
      }
      const pendingSrc = img.getAttribute('data-src');
      if (!pendingSrc) {
        return;
      }
      img.removeAttribute('data-src');
      const wrap = typeof img.closest === 'function' ? img.closest('.gal-img-wrap') : null;
      if (wrap && !wrap.classList.contains('is-loaded')) {
        wrap.classList.add('is-loading');
      }
      if (highPriority) {
        try {
          img.fetchPriority = 'high';
        } catch (_) {}
        img.setAttribute('fetchpriority', 'high');
      }
      img.src = pendingSrc;
    }

    const supportsIO = typeof window.IntersectionObserver === 'function';
    let observer = null;

    function ensureObserver() {
      if (!supportsIO || observer) {
        return observer;
      }
      observer = new window.IntersectionObserver(
        function (ioEntries, obs) {
          if (!isGalleryVisible()) {
            return;
          }
          const vh = window.innerHeight || 900;
          for (let i = 0; i < ioEntries.length; i += 1) {
            const entry = ioEntries[i];
            if (!entry.isIntersecting) {
              continue;
            }
            const img = entry.target;
            const inInitialViewport =
              entry.boundingClientRect &&
              entry.boundingClientRect.top < vh &&
              entry.boundingClientRect.bottom > 0;
            activateImage(img, inInitialViewport);
            obs.unobserve(img);
          }
        },
        {
          root: null,
          rootMargin: '200px 0px',
          threshold: 0.01
        }
      );
      return observer;
    }

    const entries = photos.map(function (photo, index) {
      const rawW = Number(photo.w);
      const rawH = Number(photo.h);
      const w = Number.isFinite(rawW) && rawW > 0 ? Math.round(rawW) : 4;
      const h = Number.isFinite(rawH) && rawH > 0 ? Math.round(rawH) : 3;
      const invRatio = h / w;
      const dateText = typeof photo.date === 'string' ? photo.date.trim() : '';
      const descText = typeof photo.desc === 'string' ? photo.desc.trim() : '';
      const thumbUrl = isSafeImageUrl(photo.thumb) ? photo.thumb.trim() : '';
      const origUrl = isSafeImageUrl(photo.orig) ? photo.orig.trim() : '';
      const gridUrl = thumbUrl || origUrl;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gal-tile gal-img-wrap';
      btn.style.aspectRatio = w + ' / ' + h;

      const labelParts = ['Open photo'];
      if (descText) {
        labelParts.push(descText);
      }
      if (dateText) {
        labelParts.push(dateText);
      }
      btn.setAttribute('aria-label', labelParts.join(' — '));

      let hoverPreloadTimer = null;
      let focusPreloadTimer = null;

      function triggerOrigPreload() {
        if (window.PortfolioLightbox && typeof window.PortfolioLightbox.preload === 'function') {
          window.PortfolioLightbox.preload(index);
        }
      }

      btn.addEventListener('pointerenter', function (event) {
        if (!event || event.pointerType !== 'mouse') {
          return;
        }
        if (hoverPreloadTimer !== null) {
          window.clearTimeout(hoverPreloadTimer);
        }
        hoverPreloadTimer = window.setTimeout(function () {
          hoverPreloadTimer = null;
          triggerOrigPreload();
        }, 75);
      });

      btn.addEventListener('pointerleave', function () {
        if (hoverPreloadTimer !== null) {
          window.clearTimeout(hoverPreloadTimer);
          hoverPreloadTimer = null;
        }
      });

      btn.addEventListener('pointerdown', function (event) {
        if (!event || event.pointerType !== 'mouse' || event.button !== 0) {
          return;
        }
        triggerOrigPreload();
      }, { passive: true });

      btn.addEventListener('focus', function () {
        if (focusPreloadTimer !== null) {
          window.clearTimeout(focusPreloadTimer);
        }
        focusPreloadTimer = window.setTimeout(function () {
          focusPreloadTimer = null;
          triggerOrigPreload();
        }, 75);
      });

      btn.addEventListener('blur', function () {
        if (focusPreloadTimer !== null) {
          window.clearTimeout(focusPreloadTimer);
          focusPreloadTimer = null;
        }
      });

      btn.addEventListener('click', function (event) {
        if (hoverPreloadTimer !== null) {
          window.clearTimeout(hoverPreloadTimer);
          hoverPreloadTimer = null;
        }
        if (focusPreloadTimer !== null) {
          window.clearTimeout(focusPreloadTimer);
          focusPreloadTimer = null;
        }
        if (window.PortfolioLightbox && typeof window.PortfolioLightbox.open === 'function') {
          window.PortfolioLightbox.open(index, btn, { event: event });
        }
      });

      const img = document.createElement('img');
      img.className = 'gal-tile__img';
      img.setAttribute('width', String(w));
      img.setAttribute('height', String(h));
      img.setAttribute('decoding', 'async');
      img.alt = descText || (dateText ? 'Photo from ' + dateText : 'Gallery photo');
      if (gridUrl) {
        if (supportsIO) {
          img.setAttribute('data-src', gridUrl);
        } else {
          img.setAttribute('loading', 'lazy');
          img.src = gridUrl;
        }
      }

      btn.appendChild(img);

      if (window.PortfolioGalleryFade && typeof window.PortfolioGalleryFade.register === 'function') {
        window.PortfolioGalleryFade.register(img);
      }

      if (dateText || descText) {
        const overlay = document.createElement('span');
        overlay.className = 'gal-overlay';
        overlay.setAttribute('aria-hidden', 'true');

        if (dateText) {
          const dateEl = document.createElement('span');
          dateEl.className = 'gal-overlay__date';
          dateEl.textContent = dateText;
          overlay.appendChild(dateEl);
        }

        if (descText) {
          const descEl = document.createElement('span');
          descEl.className = 'gal-overlay__desc';
          descEl.textContent = descText;
          overlay.appendChild(descEl);
        }

        btn.appendChild(overlay);
      }

      return {
        index: index,
        invRatio: invRatio,
        el: btn,
        img: img
      };
    });

    function observePendingImages() {
      if (!supportsIO || !isGalleryVisible()) {
        return;
      }
      const obs = ensureObserver();
      if (!obs) {
        return;
      }
      const vh = window.innerHeight || 900;
      const lookahead = 200;
      for (let i = 0; i < entries.length; i += 1) {
        const img = entries[i].img;
        if (!img.hasAttribute('data-src')) {
          continue;
        }
        const rect = entries[i].el.getBoundingClientRect();
        if (rect.width > 0 && rect.bottom > -lookahead && rect.top < vh + lookahead) {
          obs.unobserve(img);
          activateImage(img, rect.top < vh && rect.bottom > 0);
        } else {
          obs.observe(img);
        }
      }
    }

    const mobileMq = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 520px)') : null;
    const tabletMq = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 820px)') : null;

    function getColumnCount() {
      if (mobileMq ? mobileMq.matches : window.innerWidth <= 520) {
        return 1;
      }
      if (tabletMq ? tabletMq.matches : window.innerWidth <= 820) {
        return 2;
      }
      return 3;
    }

    function measureColumnWidth(colCount, gap) {
      const rect = container.getBoundingClientRect();
      let totalW = rect.width >= 100 ? rect.width : container.clientWidth;
      if (totalW < 100) {
        const vw = window.innerWidth || 960;
        const gutter = vw <= 360 ? 24 : vw <= 600 ? 32 : vw <= 1279.98 ? 48 : 64;
        totalW = Math.max(240, Math.min(960, vw - gutter));
      }
      return Math.max(80, (totalW - (colCount - 1) * gap) / colCount);
    }

    let currentCols = 0;
    let measuredWhileVisible = false;
    let rafId = null;
    let resizeTimer = null;

    function render(force, rescanImages) {
      const colCount = getColumnCount();
      const visible = isGalleryVisible();
      if (!force && colCount === currentCols && (!visible || measuredWhileVisible)) {
        if (rescanImages && visible) {
          observePendingImages();
        }
        return;
      }
      currentCols = colCount;
      measuredWhileVisible = visible;

      const activeEl = document.activeElement;
      const restoreFocus = Boolean(activeEl && container.contains(activeEl));

      const gap = colCount === 3 ? 16 : 12;
      const colWidth = measureColumnWidth(colCount, gap);
      const colHeights = [];
      const colNodes = [];

      for (let c = 0; c < colCount; c += 1) {
        colHeights.push(0);
        const colEl = document.createElement('div');
        colEl.className = 'gal-col';
        colNodes.push(colEl);
      }

      for (let i = 0; i < entries.length; i += 1) {
        const item = entries[i];
        let shortest = 0;
        for (let c = 1; c < colCount; c += 1) {
          if (colHeights[c] < colHeights[shortest]) {
            shortest = c;
          }
        }
        colNodes[shortest].appendChild(item.el);
        colHeights[shortest] += colWidth * item.invRatio + gap;
      }

      const frag = document.createDocumentFragment();
      for (let c = 0; c < colCount; c += 1) {
        frag.appendChild(colNodes[c]);
      }

      container.replaceChildren(frag);

      if (restoreFocus && typeof activeEl.focus === 'function') {
        try {
          activeEl.focus({ preventScroll: true });
        } catch (_) {
          activeEl.focus();
        }
      }

      if (visible) {
        observePendingImages();
      }
    }

    function scheduleRender(force) {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = window.requestAnimationFrame(function () {
        rafId = null;
        render(Boolean(force));
      });
    }

    render(true);

    if (mobileMq && typeof mobileMq.addEventListener === 'function') {
      mobileMq.addEventListener('change', function () {
        scheduleRender(false);
      });
    }
    if (tabletMq && typeof tabletMq.addEventListener === 'function') {
      tabletMq.addEventListener('change', function () {
        scheduleRender(false);
      });
    }

    window.addEventListener('resize', function () {
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      resizeTimer = window.setTimeout(function () {
        resizeTimer = null;
        scheduleRender(false);
      }, 90);
    }, { passive: true });

    window.addEventListener('portfolio:sectionchange', function (event) {
      const section = event && event.detail ? event.detail.section : '';
      if (section === 'gallery') {
        render(false, true);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMasonryGallery, { once: true });
  } else {
    initMasonryGallery();
  }
})();
