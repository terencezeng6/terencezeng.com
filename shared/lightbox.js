/* ==========================================================================
   Gallery Dark In-Page Lightbox Viewer
   Exposes window.PortfolioLightbox = { open(index, triggerEl, opts), close(opts), isOpen(), preload(index) }.
   - Instant zero-delay open: displays the already-cached 800px WebP thumbnail
     on frame 1 at the exact fitted aspect ratio, while upgrading seamlessly in
     place to the full-resolution original once loaded and decoded.
   - Supports intent preloading via preload(index) (hover/pointerdown on tiles)
     and quietly preloads adjacent next and previous originals (and thumbs)
     whenever the viewer is open.
   - Builds all DOM strictly with createElement / createElementNS / textContent /
     setAttribute (ZERO innerHTML, outerHTML, insertAdjacentHTML).
   - No photo numbering/counter UI.
   - Tracks pointer vs. keyboard opening modality so clicking a photo with a
     pointer and pressing Escape never leaves the tile focused or stuck-hovered,
     while keyboard-opened sessions still restore focus to the trigger tile.
   ========================================================================== */

(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  const state = {
    open: false,
    index: 0,
    renderSeq: 0,
    adjacentPreloadTimer: null,
    triggerEl: null,
    openedByKeyboard: false,
    backdropPointerDown: false,
    inertSnapshots: []
  };

  let lastInteractionWasKeyboard = false;
  const preloadedUrls = new Set();
  const activePreloads = new Map();
  let ui = null;

  document.addEventListener('pointerdown', function () {
    lastInteractionWasKeyboard = false;
  }, true);

  document.addEventListener('mousedown', function () {
    lastInteractionWasKeyboard = false;
  }, true);

  document.addEventListener('touchstart', function () {
    lastInteractionWasKeyboard = false;
  }, { capture: true, passive: true });

  document.addEventListener('keydown', function (event) {
    if (
      event.key === 'Shift' ||
      event.key === 'Control' ||
      event.key === 'Alt' ||
      event.key === 'Meta'
    ) {
      return;
    }
    lastInteractionWasKeyboard = true;
  }, true);

  function getPhotos() {
    return Array.isArray(window.GALLERY_PHOTOS) ? window.GALLERY_PHOTOS : [];
  }

  function isSafeUrl(url) {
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

  function preloadUrl(url, highPriority, onReady) {
    if (!url || !isSafeUrl(url)) {
      return;
    }
    if (preloadedUrls.has(url)) {
      if (typeof onReady === 'function') {
        onReady();
      }
      return;
    }

    const existing = activePreloads.get(url);
    if (existing) {
      if (typeof onReady === 'function') {
        existing.callbacks.push(onReady);
      }
      return;
    }

    const preloader = new Image();
    preloader.decoding = 'async';
    if (highPriority) {
      try {
        preloader.fetchPriority = 'high';
      } catch (_) {}
    }

    const record = {
      img: preloader,
      callbacks: typeof onReady === 'function' ? [onReady] : []
    };
    activePreloads.set(url, record);

    function finish(success) {
      preloader.onload = null;
      preloader.onerror = null;
      activePreloads.delete(url);
      if (success) {
        preloadedUrls.add(url);
        for (let i = 0; i < record.callbacks.length; i += 1) {
          record.callbacks[i]();
        }
      }
      record.callbacks = [];
    }

    preloader.onload = function () {
      if (typeof preloader.decode === 'function') {
        preloader.decode().then(
          function () { finish(true); },
          function () { finish(false); }
        );
      } else {
        finish(true);
      }
    };
    preloader.onerror = function () {
      finish(false);
    };
    preloader.src = url;
  }

  function preloadIndex(rawIndex) {
    const photos = getPhotos();
    if (photos.length === 0) {
      return;
    }
    const total = photos.length;
    const idx = ((Number(rawIndex) || 0) % total + total) % total;
    const photo = photos[idx];
    if (!photo) {
      return;
    }
    if (isSafeUrl(photo.orig)) {
      preloadUrl(photo.orig.trim(), false);
    }
  }

  function preloadAdjacent(photos, currentIdx) {
    const total = photos.length;
    if (total <= 1) {
      return;
    }
    const nextPhoto = photos[(currentIdx + 1) % total];
    if (nextPhoto) {
      if (isSafeUrl(nextPhoto.thumb)) {
        preloadUrl(nextPhoto.thumb.trim(), false);
      }
      if (isSafeUrl(nextPhoto.orig)) {
        preloadUrl(nextPhoto.orig.trim(), false);
      }
    }
    if (total > 2) {
      const prevPhoto = photos[(currentIdx - 1 + total) % total];
      if (prevPhoto) {
        if (isSafeUrl(prevPhoto.thumb)) {
          preloadUrl(prevPhoto.thumb.trim(), false);
        }
        if (isSafeUrl(prevPhoto.orig)) {
          preloadUrl(prevPhoto.orig.trim(), false);
        }
      }
    }
  }

  function createSvgIcon(viewBox, shapes) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'icon-svg icon-svg--outline');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    for (let i = 0; i < shapes.length; i += 1) {
      const def = shapes[i];
      const el = document.createElementNS(SVG_NS, def.tag);
      const keys = Object.keys(def.attrs);
      for (let k = 0; k < keys.length; k += 1) {
        el.setAttribute(keys[k], def.attrs[keys[k]]);
      }
      svg.appendChild(el);
    }
    return svg;
  }

  function createOpenLinkIcon() {
    return createSvgIcon('0 0 24 24', [
      { tag: 'path', attrs: { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' } },
      { tag: 'polyline', attrs: { points: '15 3 21 3 21 9' } },
      { tag: 'line', attrs: { x1: '10', y1: '14', x2: '21', y2: '3' } }
    ]);
  }

  function createCloseIcon() {
    return createSvgIcon('0 0 24 24', [
      { tag: 'line', attrs: { x1: '18', y1: '6', x2: '6', y2: '18' } },
      { tag: 'line', attrs: { x1: '6', y1: '6', x2: '18', y2: '18' } }
    ]);
  }

  function createChevronLeftIcon() {
    return createSvgIcon('0 0 24 24', [
      { tag: 'polyline', attrs: { points: '15 18 9 12 15 6' } }
    ]);
  }

  function createChevronRightIcon() {
    return createSvgIcon('0 0 24 24', [
      { tag: 'polyline', attrs: { points: '9 18 15 12 9 6' } }
    ]);
  }

  function isBackdropTarget(target) {
    if (!ui || !target) {
      return false;
    }
    return (
      target === ui.root ||
      target === ui.topbar ||
      target === ui.stage ||
      target === ui.figure
    );
  }

  function buildLightbox() {
    if (ui) {
      return ui;
    }

    const root = document.createElement('div');
    root.className = 'gal-lightbox';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Photo viewer');
    root.setAttribute('hidden', '');
    root.setAttribute('tabindex', '-1');

    const topbar = document.createElement('div');
    topbar.className = 'gal-lightbox__topbar';

    const fullresLink = document.createElement('a');
    fullresLink.className = 'gal-lightbox__action gal-lightbox__fullres';
    fullresLink.setAttribute('target', '_blank');
    fullresLink.setAttribute('rel', 'noopener noreferrer');
    fullresLink.setAttribute('title', 'Open full resolution');
    fullresLink.setAttribute('aria-label', 'Open full resolution');
    fullresLink.appendChild(createOpenLinkIcon());

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'gal-lightbox__action gal-lightbox__close';
    closeBtn.setAttribute('title', 'Close (Esc)');
    closeBtn.setAttribute('aria-label', 'Close photo viewer');
    closeBtn.appendChild(createCloseIcon());

    topbar.appendChild(fullresLink);
    topbar.appendChild(closeBtn);

    const stage = document.createElement('div');
    stage.className = 'gal-lightbox__stage';

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'gal-lightbox__nav gal-lightbox__nav--prev';
    prevBtn.setAttribute('title', 'Previous photo');
    prevBtn.setAttribute('aria-label', 'Previous photo');
    prevBtn.appendChild(createChevronLeftIcon());

    const figure = document.createElement('div');
    figure.className = 'gal-lightbox__figure';

    const img = document.createElement('img');
    img.className = 'gal-lightbox__img';
    img.setAttribute('decoding', 'async');
    img.setAttribute('alt', '');

    figure.appendChild(img);

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'gal-lightbox__nav gal-lightbox__nav--next';
    nextBtn.setAttribute('title', 'Next photo');
    nextBtn.setAttribute('aria-label', 'Next photo');
    nextBtn.appendChild(createChevronRightIcon());

    stage.appendChild(prevBtn);
    stage.appendChild(figure);
    stage.appendChild(nextBtn);

    const footer = document.createElement('div');
    footer.className = 'gal-lightbox__footer';

    const meta = document.createElement('div');
    meta.className = 'gal-lightbox__meta';

    const dateEl = document.createElement('span');
    dateEl.className = 'gal-lightbox__date';

    const descEl = document.createElement('p');
    descEl.className = 'gal-lightbox__desc';

    meta.appendChild(dateEl);
    meta.appendChild(descEl);

    footer.appendChild(meta);

    const liveEl = document.createElement('span');
    liveEl.className = 'sr-only';
    liveEl.setAttribute('aria-live', 'polite');
    liveEl.setAttribute('aria-atomic', 'true');

    root.appendChild(liveEl);
    root.appendChild(topbar);
    root.appendChild(stage);
    root.appendChild(footer);

    closeBtn.addEventListener('click', function () {
      close();
    });

    prevBtn.addEventListener('click', function () {
      step(-1);
    });

    nextBtn.addEventListener('click', function () {
      step(1);
    });

    root.addEventListener('pointerdown', function (event) {
      state.backdropPointerDown = isBackdropTarget(event.target);
    });

    root.addEventListener('click', function (event) {
      if (state.backdropPointerDown && isBackdropTarget(event.target)) {
        close();
      }
      state.backdropPointerDown = false;
    });

    img.addEventListener('load', function () {
      const currentSrc = img.getAttribute('src');
      if (currentSrc) {
        preloadedUrls.add(currentSrc);
      }
    });

    img.addEventListener('error', function () {
      const photos = getPhotos();
      const photo = photos[state.index];
      const fallbackThumb = photo && isSafeUrl(photo.thumb) ? photo.thumb.trim() : '';
      if (fallbackThumb && img.getAttribute('src') !== fallbackThumb) {
        img.src = fallbackThumb;
      }
    });

    document.body.appendChild(root);

    ui = {
      root: root,
      liveEl: liveEl,
      topbar: topbar,
      fullresLink: fullresLink,
      closeBtn: closeBtn,
      stage: stage,
      prevBtn: prevBtn,
      figure: figure,
      img: img,
      nextBtn: nextBtn,
      footer: footer,
      dateEl: dateEl,
      descEl: descEl
    };

    return ui;
  }

  function getFocusableControls() {
    if (!ui) {
      return [];
    }
    const candidates = [ui.fullresLink, ui.closeBtn, ui.prevBtn, ui.nextBtn];
    const result = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const el = candidates[i];
      if (!el || el.hidden || el.disabled) {
        continue;
      }
      if (el.tagName === 'A' && !el.hasAttribute('href')) {
        continue;
      }
      result.push(el);
    }
    return result;
  }

  function setBackgroundInert(inert) {
    if (inert) {
      state.inertSnapshots = [];
      const appShell = document.querySelector('.app-shell');
      if (appShell) {
        state.inertSnapshots.push({ el: appShell, prevInert: Boolean(appShell.inert) });
        appShell.inert = true;
      }
    } else {
      for (let i = 0; i < state.inertSnapshots.length; i += 1) {
        const entry = state.inertSnapshots[i];
        if (entry && entry.el) {
          entry.el.inert = entry.prevInert;
        }
      }
      state.inertSnapshots = [];
    }
  }

  function renderPhoto(rawIndex) {
    const photos = getPhotos();
    if (photos.length === 0 || !ui) {
      return;
    }

    const total = photos.length;
    const idx = ((Number(rawIndex) || 0) % total + total) % total;
    const photo = photos[idx];
    if (!photo) {
      return;
    }

    state.index = idx;
    state.renderSeq += 1;
    const seq = state.renderSeq;
    if (state.adjacentPreloadTimer !== null) {
      window.clearTimeout(state.adjacentPreloadTimer);
      state.adjacentPreloadTimer = null;
    }

    const thumbUrl = isSafeUrl(photo.thumb) ? photo.thumb.trim() : '';
    const origUrl = isSafeUrl(photo.orig) ? photo.orig.trim() : '';
    const dateText = typeof photo.date === 'string' ? photo.date.trim() : '';
    const descText = typeof photo.desc === 'string' ? photo.desc.trim() : '';
    const rawW = Number(photo.w);
    const rawH = Number(photo.h);
    const w = Number.isFinite(rawW) && rawW > 0 ? rawW : 4;
    const h = Number.isFinite(rawH) && rawH > 0 ? rawH : 3;

    ui.img.alt = descText || (dateText ? ('Photograph from ' + dateText) : 'Gallery photo');
    ui.img.style.setProperty('--lb-ratio', String(w / h));

    if (origUrl) {
      if (preloadedUrls.has(origUrl) || !thumbUrl) {
        if (!preloadedUrls.has(origUrl)) {
          ui.img.removeAttribute('src');
        }
        ui.img.src = origUrl;
        ui.img.dataset.fullresLoaded = '1';
      } else {
        // Clear any stale previous photo if the next thumbnail is not yet cached,
        // then paint the 800px WebP thumbnail and upgrade cleanly to full-res.
        if (!preloadedUrls.has(thumbUrl)) {
          ui.img.removeAttribute('src');
        }
        ui.img.dataset.fullresLoaded = '0';
        ui.img.src = thumbUrl;
        preloadUrl(origUrl, true, function () {
          if (state.open && state.renderSeq === seq && state.index === idx && ui) {
            ui.img.src = origUrl;
            ui.img.dataset.fullresLoaded = '1';
          }
        });
      }
      ui.fullresLink.href = origUrl;
      ui.fullresLink.hidden = false;
      ui.fullresLink.setAttribute(
        'aria-label',
        'Open full resolution' + (descText ? (' — ' + descText) : '')
      );
    } else if (thumbUrl) {
      if (!preloadedUrls.has(thumbUrl)) {
        ui.img.removeAttribute('src');
      }
      ui.img.src = thumbUrl;
      ui.img.dataset.fullresLoaded = '1';
      ui.fullresLink.href = thumbUrl;
      ui.fullresLink.hidden = false;
      ui.fullresLink.setAttribute(
        'aria-label',
        'Open full resolution' + (descText ? (' — ' + descText) : '')
      );
    } else {
      ui.img.removeAttribute('src');
      ui.img.dataset.fullresLoaded = '0';
      ui.fullresLink.removeAttribute('href');
      ui.fullresLink.hidden = true;
    }

    ui.dateEl.textContent = dateText;
    ui.dateEl.hidden = !dateText;

    ui.descEl.textContent = descText;
    ui.descEl.hidden = !descText;

    ui.footer.hidden = !dateText && !descText;

    const dialogLabel = descText
      ? ('Photo viewer: ' + descText)
      : (dateText ? ('Photo viewer: ' + dateText) : 'Photo viewer');
    ui.root.setAttribute('aria-label', dialogLabel);
    if (ui.liveEl) {
      const announceParts = [];
      if (descText) {
        announceParts.push(descText);
      }
      if (dateText) {
        announceParts.push(dateText);
      }
      ui.liveEl.textContent = announceParts.join(', ') || 'Gallery photo';
    }

    const hasMultiple = total > 1;
    ui.prevBtn.hidden = !hasMultiple;
    ui.nextBtn.hidden = !hasMultiple;

    state.adjacentPreloadTimer = window.setTimeout(function () {
      state.adjacentPreloadTimer = null;
      if (state.open && state.renderSeq === seq && state.index === idx) {
        preloadAdjacent(photos, idx);
      }
    }, 150);
  }

  function step(delta) {
    if (!state.open) {
      return;
    }
    const photos = getPhotos();
    if (photos.length <= 1) {
      return;
    }
    renderPhoto(state.index + delta);
  }

  function onKeyDown(event) {
    if (!state.open || !ui) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
      return;
    }

    if (event.key === 'ArrowLeft' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      step(-1);
      return;
    }

    if (event.key === 'ArrowRight' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      step(1);
      return;
    }

    if (event.key === 'Tab') {
      const focusables = getFocusableControls();
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      const inside = Boolean(active && ui.root.contains(active));

      if (event.shiftKey) {
        if (!inside || active === first || active === ui.root) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    }
  }

  function open(index, triggerEl, opts) {
    const photos = getPhotos();
    if (photos.length === 0) {
      return;
    }

    const options = opts || {};
    const elements = buildLightbox();
    const wasOpen = state.open;

    if (!wasOpen) {
      state.triggerEl = triggerEl || document.activeElement || null;

      if (typeof options.openedByKeyboard === 'boolean') {
        state.openedByKeyboard = options.openedByKeyboard;
      } else {
        const ev = options.event || null;
        const isZeroDetailClick = Boolean(ev && ev.type === 'click' && ev.detail === 0);
        const isPointerEvent = Boolean(ev && typeof ev.detail === 'number' && ev.detail > 0);
        state.openedByKeyboard = isZeroDetailClick || (!isPointerEvent && lastInteractionWasKeyboard);
      }

      state.open = true;
      document.documentElement.classList.add('is-lightbox-open');
      document.body.classList.add('is-lightbox-open');
      setBackgroundInert(true);
      elements.root.removeAttribute('hidden');
      elements.root.classList.add('is-open');
      document.addEventListener('keydown', onKeyDown, true);
    }

    renderPhoto(index);

    if (!wasOpen) {
      if (state.openedByKeyboard) {
        elements.closeBtn.focus({ preventScroll: true });
      } else {
        elements.root.focus({ preventScroll: true });
      }
    }
  }

  function close(opts) {
    if (!state.open || !ui) {
      return;
    }

    const options = opts || {};
    const openedByKeyboard = state.openedByKeyboard;
    state.open = false;
    state.openedByKeyboard = false;
    state.backdropPointerDown = false;
    state.renderSeq += 1;
    if (state.adjacentPreloadTimer !== null) {
      window.clearTimeout(state.adjacentPreloadTimer);
      state.adjacentPreloadTimer = null;
    }

    document.removeEventListener('keydown', onKeyDown, true);
    ui.root.classList.remove('is-open');
    ui.root.setAttribute('hidden', '');
    ui.img.removeAttribute('src');
    ui.img.dataset.fullresLoaded = '0';

    document.documentElement.classList.remove('is-lightbox-open');
    document.body.classList.remove('is-lightbox-open');
    setBackgroundInert(false);

    const targetFocus = state.triggerEl;
    state.triggerEl = null;

    const shouldRestoreFocus =
      options.restoreFocus === true ||
      (options.restoreFocus !== false && openedByKeyboard);

    if (
      shouldRestoreFocus &&
      targetFocus &&
      targetFocus.isConnected &&
      typeof targetFocus.focus === 'function'
    ) {
      targetFocus.focus({ preventScroll: true });
    } else {
      if (targetFocus && typeof targetFocus.blur === 'function') {
        targetFocus.blur();
      }
      if (
        document.activeElement &&
        document.activeElement !== document.body &&
        typeof document.activeElement.blur === 'function'
      ) {
        document.activeElement.blur();
      }
    }
  }

  window.PortfolioLightbox = {
    open: open,
    close: close,
    isOpen: function () {
      return state.open;
    },
    preload: preloadIndex
  };
})();
