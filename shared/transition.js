/* ==========================================================================
   Shared Interactive Transition & Routing Engine
   - Locked Candidate 4: Balanced 420ms FLIP header glide + strictly binary
     Mauve center-ripple dot exit/return on home <-> section clicks.
   - Locked 2E Full-Column Horizontal Directional Page Swipe (carousel):
     * Sections sit left-to-right: about (0), projects (1), gallery (2), extras (3).
     * Moving rightward (e.g. about -> gallery): current page slides out left
       while the incoming page slides in from the right.
     * Moving leftward (e.g. extras -> projects, or Extras "take pictures" -> gallery):
       current page slides out right while the incoming page slides in from the left.
     * Strictly desktop-only (> 1024px, hover: hover, pointer: fine). Mobile,
       tablet, direct URL loads, home transitions, browser Back/Forward, and
       reduced-motion never play horizontal swipes.
   - Emits CustomEvent('portfolio:sectionchange', { detail: { section } })
     whenever a section becomes active (including initial path or hash load) so gallery
     layouts can measure and lay out cleanly once visible.
   - Drag-away safety: focus previews are guarded by keyboard modality and
     :focus-visible across dir links, social links, and prompt reset.
   - Security: uses ONLY safe DOM APIs (textContent, createElement,
     setAttribute, replaceChildren, classList). Zero innerHTML or inline code.
   ========================================================================== */

(function () {
  'use strict';


  const VALID_SECTIONS = ['about', 'projects', 'gallery', 'extras'];

  const MOTION_PROFILE = {
    headerMs: 420,
    headerEase: 'cubic-bezier(0.22, 1, 0.36, 1)',
    exitEase: 'cubic-bezier(0.4, 0, 1, 1)',
    dirStaggerMs: 18,
    contentMs: 320,
    contentDelayMs: 110,
    contentShiftY: 16,
    mobileSwitchMs: 180,
    subtleSwipeInMs: 280,
    subtleSwipeOutMs: 200,
    subtleSwipePx: 52,
    carouselSwipeMs: 380,
    dotExitMs: 440,
    dotEnterMs: 460
  };

  const DESKTOP_HOVER_QUERY = '(min-width: 1024.02px) and (hover: hover) and (pointer: fine)';

  let onClearanceDirty = null;
  let isFlipActive = function () { return false; };
  let dotController = null;
  let desktopHoverMedia = null;
  let reducedMotionMedia = null;

  function canUsePathRouting() {
    return window.location.protocol === 'http:' || window.location.protocol === 'https:';
  }

  function parseHashSection(hash) {
    if (!hash) {
      return '';
    }
    const cleaned = hash.replace(/^#\/?/, '').replace(/\/$/, '').toLowerCase();
    return VALID_SECTIONS.indexOf(cleaned) !== -1 ? cleaned : '';
  }

  function parsePathSection(pathname) {
    if (!pathname) {
      return '';
    }
    const cleaned = pathname.replace(/^\//, '').replace(/\.html$/i, '').replace(/\/$/, '').toLowerCase();
    return VALID_SECTIONS.indexOf(cleaned) !== -1 ? cleaned : '';
  }

  function parseRedirectParam(search) {
    if (!search) {
      return '';
    }
    try {
      const params = new URLSearchParams(search);
      const raw = (params.get('_route') || '').toLowerCase();
      return VALID_SECTIONS.indexOf(raw) !== -1 ? raw : '';
    } catch (_) {
      return '';
    }
  }

  function buildCleanSearch(search) {
    if (!search) {
      return '';
    }
    try {
      const params = new URLSearchParams(search);
      params.delete('_route');
      const remaining = params.toString();
      return remaining ? ('?' + remaining) : '';
    } catch (_) {
      return search;
    }
  }

  function resolveLocationSection() {
    const fromParam = parseRedirectParam(window.location.search);
    if (fromParam) {
      return fromParam;
    }
    const fromHash = parseHashSection(window.location.hash);
    if (fromHash) {
      return fromHash;
    }
    if (canUsePathRouting()) {
      return parsePathSection(window.location.pathname);
    }
    return '';
  }

  function buildTargetUrl(section) {
    const cleanSearch = buildCleanSearch(window.location.search);
    if (canUsePathRouting()) {
      const nextPath = section ? ('/' + section) : '/';
      return nextPath + cleanSearch;
    }
    const nextHash = section ? ('#' + section) : '';
    const base = window.location.pathname + cleanSearch;
    return nextHash ? (base + nextHash) : base;
  }

  function isEmbedded() {
    try {
      return window.self !== window.top;
    } catch (_) {
      return true;
    }
  }



  function isLightboxOpen() {
    if (document.body && document.body.classList.contains('is-lightbox-open')) {
      return true;
    }
    return Boolean(
      window.PortfolioLightbox &&
      typeof window.PortfolioLightbox.isOpen === 'function' &&
      window.PortfolioLightbox.isOpen()
    );
  }

  function closeLightboxSilently() {
    if (
      window.PortfolioLightbox &&
      typeof window.PortfolioLightbox.close === 'function' &&
      isLightboxOpen()
    ) {
      window.PortfolioLightbox.close({ restoreFocus: false });
    }
  }

  function emitSectionChange(section) {
    window.dispatchEvent(new CustomEvent('portfolio:sectionchange', {
      detail: { section: section || '' }
    }));
  }

  function notifyClearanceChange() {
    if (typeof onClearanceDirty === 'function') {
      onClearanceDirty();
    }
  }

  function getDesktopHoverMedia() {
    if (typeof window.matchMedia !== 'function') {
      return null;
    }
    if (!desktopHoverMedia) {
      desktopHoverMedia = window.matchMedia(DESKTOP_HOVER_QUERY);
    }
    return desktopHoverMedia;
  }

  function isDesktopHoverMode() {
    const mq = getDesktopHoverMedia();
    if (mq) {
      return mq.matches;
    }
    return window.innerWidth > 1024;
  }

  function getReducedMotionMedia() {
    if (typeof window.matchMedia !== 'function') {
      return null;
    }
    if (!reducedMotionMedia) {
      reducedMotionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
    }
    return reducedMotionMedia;
  }

  function prefersReducedMotion() {
    const mq = getReducedMotionMedia();
    return Boolean(mq && mq.matches);
  }

  function parseRgb(str, fallback) {
    if (!str) {
      return fallback;
    }
    const parts = str.split(',').map(function (s) {
      return Number(s.trim());
    });
    if (parts.length === 3 && parts.every(function (n) { return !Number.isNaN(n); })) {
      return parts;
    }
    return fallback;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpRgb(c1, c2, t) {
    return [
      Math.round(lerp(c1[0], c2[0], t)),
      Math.round(lerp(c1[1], c2[1], t)),
      Math.round(lerp(c1[2], c2[2], t))
    ];
  }

  function rgbaStr(rgb, alpha) {
    return 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', ' + alpha.toFixed(3) + ')';
  }

  function easeOutQuad(t) {
    return 1 - (1 - t) * (1 - t);
  }

  function inverseEaseOutQuad(eased) {
    const clamped = Math.min(1, Math.max(0, eased));
    return 1 - Math.sqrt(1 - clamped);
  }

  function isPointInsideElement(el, clientX, clientY) {
    if (!el || typeof el.getBoundingClientRect !== 'function') {
      return false;
    }
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return (
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    );
  }

  /* ------------------------------------------------------------------------
     Accessible Live Region
     ------------------------------------------------------------------------ */
  let liveRegionRafId = null;

  function ensureLiveRegion() {
    let region = document.getElementById('landing-live-region');
    if (region) {
      return region;
    }
    region = document.createElement('div');
    region.id = 'landing-live-region';
    region.className = 'sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    document.body.appendChild(region);
    return region;
  }

  function announce(message) {
    const live = ensureLiveRegion();
    if (liveRegionRafId !== null) {
      window.cancelAnimationFrame(liveRegionRafId);
      liveRegionRafId = null;
    }
    live.textContent = '';
    liveRegionRafId = window.requestAnimationFrame(function () {
      liveRegionRafId = null;
      live.textContent = message;
    });
  }

  /* ------------------------------------------------------------------------
     Background Diamond Dot Field Engine (Candidate 4: Center-Origin Ripple)
     Supports instant snapHome() / snapHidden() with ZERO ripple.
     ------------------------------------------------------------------------ */
  function initBackgroundCanvas(initialHidden) {
    const canvas = document.querySelector('.bg-canvas');
    if (!canvas || typeof canvas.getContext !== 'function') {
      return null;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }

    const style = window.getComputedStyle(document.documentElement);
    const baseRgb = parseRgb(style.getPropertyValue('--bg-base-rgb'), [228, 228, 228]);
    const accentRgb = parseRgb(style.getPropertyValue('--bg-accent-rgb'), [203, 166, 247]);

    function parseNumAttr(name, fallback, min) {
      const raw = document.body.getAttribute(name);
      if (raw === null || raw.trim() === '') {
        return fallback;
      }
      const val = Number(raw);
      return Number.isFinite(val) && val >= min ? val : fallback;
    }

    const spacing = parseNumAttr('data-dot-spacing', 32, 8);
    const baseSize = parseNumAttr('data-dot-size', 2, 0.2);
    const sizeGain = parseNumAttr('data-dot-size-gain', 0.4, 0);
    const restAlpha = parseNumAttr('data-bg-rest-alpha', 0.22, 0);
    const peakAlpha = parseNumAttr('data-bg-peak-alpha', 0.88, 0);
    const influenceRadius = parseNumAttr('data-bg-radius', 180, 0);
    const restTint = parseNumAttr('data-dot-rest-tint', 0.25, 0);
    const iconBasePadX = parseNumAttr('data-icon-pad-x', 4, 0);
    const iconBasePadY = parseNumAttr('data-icon-pad-y', 4, 0);

    const clampedTint = restTint > 1 ? 1 : restTint;
    const restingRgb = clampedTint > 0 ? lerpRgb(baseRgb, accentRgb, clampedTint) : baseRgb;
    const restingFill = rgbaStr(restingRgb, restAlpha);
    const accentFlashFill = rgbaStr(accentRgb, Math.min(0.92, peakAlpha));
    const restDiamondR = baseSize * 1.38;
    const radiusSq = influenceRadius * influenceRadius;
    const maxDiamondR = Math.ceil(baseSize * (1 + sizeGain) * 1.38);

    const pointer = { x: -9999, y: -9999, active: false };
    const smooth = { x: -9999, y: -9999, strength: 0 };

    let width = 0;
    let height = 0;
    let rafId = null;
    let clearanceRects = [];

    let mode = initialHidden ? 'hidden' : 'home';
    let transStart = 0;
    let transDuration = MOTION_PROFILE.dotExitMs;
    let transOriginX = 0;
    let transOriginY = 0;
    let transMaxRadius = 1000;
    let rippleRunCount = 0;

    function syncDebugAttrs() {
      document.body.setAttribute('data-dot-mode', mode);
      document.body.setAttribute('data-ripple-count', String(rippleRunCount));
    }

    function addClearRect(list, left, top, right, bottom, padX, padY) {
      if (right <= left || bottom <= top) {
        return;
      }
      list.push({
        left: left - padX,
        top: top - padY,
        right: right + padX,
        bottom: bottom + padY
      });
    }

    function updateClearanceRects() {
      if (mode === 'hidden') {
        clearanceRects = [];
        return;
      }
      const rects = [];
      const compact = width <= 600 || height <= 600;
      const promptPadX = (compact ? 16 : 20) + maxDiamondR;
      const promptPadY = (compact ? 12 : 16) + maxDiamondR;
      const dirPadX = (compact ? 12 : 16) + maxDiamondR;
      const dirPadY = 8 + maxDiamondR;
      const iconPadX = iconBasePadX + maxDiamondR;
      const iconPadY = iconBasePadY + maxDiamondR;

      const prefixEl = document.querySelector('.prompt__prefix');
      const cmdEl = document.querySelector('[data-prompt-cmd]');
      const cursorEl = document.querySelector('.cursor');
      if (prefixEl) {
        const pRect = prefixEl.getBoundingClientRect();
        let left = pRect.left;
        let top = pRect.top;
        let right = pRect.right;
        let bottom = pRect.bottom;

        if (cmdEl && isDesktopHoverMode()) {
          const cRect = cmdEl.getBoundingClientRect();
          if (cRect.width > 0.5) {
            left = Math.min(left, cRect.left);
            top = Math.min(top, cRect.top);
            right = Math.max(right, cRect.right);
            bottom = Math.max(bottom, cRect.bottom);
          }
        }
        if (cursorEl) {
          const curRect = cursorEl.getBoundingClientRect();
          if (curRect.width > 0) {
            left = Math.min(left, curRect.left);
            top = Math.min(top, curRect.top);
            right = Math.max(right, curRect.right);
            bottom = Math.max(bottom, curRect.bottom);
          }
        }
        addClearRect(rects, left, top, right, bottom, promptPadX, promptPadY);
      }

      const dirLinks = document.querySelectorAll('.dir-link');
      for (let i = 0; i < dirLinks.length; i += 1) {
        const r = dirLinks[i].getBoundingClientRect();
        addClearRect(rects, r.left, r.top, r.right, r.bottom, dirPadX, dirPadY);
      }

      const socialNav = document.querySelector('.social-nav--pinned');
      const socialList = socialNav ? socialNav.querySelector('.social-list') : null;
      if (socialList) {
        const sRect = socialList.getBoundingClientRect();
        addClearRect(rects, sRect.left, sRect.top, sRect.right, sRect.bottom, iconPadX, iconPadY);
      }


      clearanceRects = rects;
    }

    function isDotCleared(x, y) {
      for (let i = 0; i < clearanceRects.length; i += 1) {
        const r = clearanceRects[i];
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          return true;
        }
      }
      return false;
    }

    function traceDiamond(x, y, r) {
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
    }

    function drawDiamond(x, y, size, rgb, alpha) {
      ctx.fillStyle = rgbaStr(rgb, alpha);
      ctx.beginPath();
      traceDiamond(x, y, size * 1.38);
      ctx.fill();
    }

    function computeCenterMaxRadius() {
      return Math.hypot(width / 2, height / 2) + 32;
    }

    function drawFrame(now) {
      ctx.clearRect(0, 0, width, height);
      if (mode === 'hidden') {
        return;
      }

      const reduced = prefersReducedMotion();
      const desktopMode = isDesktopHoverMode();
      const cols = Math.ceil(width / spacing) + 1;
      const rows = Math.ceil(height / spacing) + 1;

      const offsetX = (width - (cols - 1) * spacing) / 2;
      const offsetY = (height - (rows - 1) * spacing) / 2;

      const raw = (mode === 'exiting' || mode === 'entering')
        ? Math.min(1, Math.max(0, (now - transStart) / Math.max(1, transDuration)))
        : 0;

      const isTransitioning = mode === 'exiting' || mode === 'entering';
      const hasPointer = !isTransitioning && !reduced && desktopMode && smooth.strength > 0.008 && radiusSq > 0;
      const activeDots = hasPointer ? [] : null;
      const flashDots = isTransitioning ? [] : null;

      const rippleR = mode === 'entering'
        ? transMaxRadius * (1 - easeOutQuad(raw))
        : transMaxRadius * easeOutQuad(raw);
      const rippleBand = 32;
      const rippleRSq = rippleR * rippleR;
      const rippleOuterSq = (rippleR + rippleBand) * (rippleR + rippleBand);

      ctx.beginPath();
      for (let r = 0; r < rows; r += 1) {
        const baseY = offsetY + r * spacing;
        for (let c = 0; c < cols; c += 1) {
          const baseX = offsetX + c * spacing;
          if (isDotCleared(baseX, baseY)) {
            continue;
          }

          if (isTransitioning) {
            const rdx = baseX - transOriginX;
            const rdy = baseY - transOriginY;
            const distSq = rdx * rdx + rdy * rdy;
            if (distSq < rippleRSq) {
              continue;
            }
            if (distSq < rippleOuterSq) {
              flashDots.push(baseX, baseY);
              continue;
            }
          }

          if (hasPointer) {
            const dx = baseX - smooth.x;
            const dy = baseY - smooth.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < radiusSq) {
              activeDots.push(baseX, baseY, distSq);
              continue;
            }
          }

          traceDiamond(baseX, baseY, restDiamondR);
        }
      }

      ctx.fillStyle = restingFill;
      ctx.fill();

      if (flashDots !== null && flashDots.length > 0) {
        ctx.beginPath();
        const flashR = baseSize * 1.65;
        for (let i = 0; i < flashDots.length; i += 2) {
          traceDiamond(flashDots[i], flashDots[i + 1], flashR);
        }
        ctx.fillStyle = accentFlashFill;
        ctx.fill();
      }

      if (activeDots !== null && activeDots.length > 0) {
        for (let i = 0; i < activeDots.length; i += 3) {
          const baseX = activeDots[i];
          const baseY = activeDots[i + 1];
          const dist = Math.sqrt(activeDots[i + 2]);
          const t = (1 - dist / influenceRadius) * smooth.strength;
          const ease = t * t * (3 - 2 * t);
          const rgb = lerpRgb(restingRgb, accentRgb, ease);
          const alpha = lerp(restAlpha, peakAlpha, ease);
          const size = baseSize * (1 + ease * sizeGain);
          drawDiamond(baseX, baseY, size, rgb, alpha);
        }
      }
    }

    function stopLoop() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function stopPointerAnimation() {
      pointer.active = false;
      smooth.strength = 0;
      if (mode === 'home') {
        stopLoop();
      }
    }

    function tick(now) {
      if (mode === 'exiting') {
        if (now - transStart >= transDuration) {
          mode = 'hidden';
          syncDebugAttrs();
          ctx.clearRect(0, 0, width, height);
          rafId = null;
          return;
        }
        drawFrame(now);
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (mode === 'entering') {
        if (now - transStart >= transDuration) {
          mode = 'home';
          syncDebugAttrs();
          if (!isFlipActive()) {
            updateClearanceRects();
          }
          drawFrame(now);
          rafId = null;
          return;
        }
        drawFrame(now);
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (mode === 'hidden') {
        rafId = null;
        return;
      }

      if (!isDesktopHoverMode() || prefersReducedMotion()) {
        stopPointerAnimation();
        drawFrame(now);
        return;
      }

      const targetStrength = pointer.active ? 1 : 0;
      smooth.strength += (targetStrength - smooth.strength) * 0.18;
      if (pointer.active) {
        smooth.x += (pointer.x - smooth.x) * 0.24;
        smooth.y += (pointer.y - smooth.y) * 0.24;
      }

      drawFrame(now);

      const dx = Math.abs(pointer.x - smooth.x);
      const dy = Math.abs(pointer.y - smooth.y);
      const ds = Math.abs(targetStrength - smooth.strength);

      if (pointer.active ? (dx > 0.4 || dy > 0.4 || ds > 0.008) : smooth.strength > 0.008) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        if (!pointer.active) {
          smooth.strength = 0;
        }
        rafId = null;
      }
    }

    function wake() {
      if (mode === 'hidden') {
        return;
      }
      if (mode === 'home' && (prefersReducedMotion() || !isDesktopHoverMode())) {
        return;
      }
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    }

    function getCurrentRippleFraction(now) {
      if (mode === 'hidden') {
        return 1;
      }
      if (mode === 'exiting') {
        const raw = Math.min(1, Math.max(0, (now - transStart) / Math.max(1, transDuration)));
        return easeOutQuad(raw);
      }
      if (mode === 'entering') {
        const raw = Math.min(1, Math.max(0, (now - transStart) / Math.max(1, transDuration)));
        return 1 - easeOutQuad(raw);
      }
      return 0;
    }

    function snapHidden() {
      pointer.active = false;
      smooth.strength = 0;
      stopLoop();
      mode = 'hidden';
      clearanceRects = [];
      ctx.clearRect(0, 0, width, height);
      syncDebugAttrs();
    }

    function snapHome() {
      pointer.active = false;
      smooth.strength = 0;
      stopLoop();
      mode = 'home';
      updateClearanceRects();
      drawFrame(window.performance.now());
      syncDebugAttrs();
    }

    function exitField() {
      pointer.active = false;
      smooth.strength = 0;

      if (prefersReducedMotion()) {
        snapHidden();
        return;
      }

      const now = window.performance.now();
      const currentFraction = getCurrentRippleFraction(now);
      const resumeRaw = inverseEaseOutQuad(currentFraction);

      transOriginX = width / 2;
      transOriginY = height / 2;
      transMaxRadius = computeCenterMaxRadius();
      transDuration = MOTION_PROFILE.dotExitMs;
      transStart = now - resumeRaw * transDuration;
      mode = 'exiting';
      rippleRunCount += 1;
      syncDebugAttrs();
      drawFrame(now);
      stopLoop();
      rafId = window.requestAnimationFrame(tick);
    }

    function enterField() {
      pointer.active = false;
      smooth.strength = 0;

      if (prefersReducedMotion()) {
        snapHome();
        return;
      }

      const now = window.performance.now();
      const currentFraction = getCurrentRippleFraction(now);
      const resumeRaw = inverseEaseOutQuad(1 - currentFraction);

      transOriginX = width / 2;
      transOriginY = height / 2;
      transMaxRadius = computeCenterMaxRadius();
      transDuration = MOTION_PROFILE.dotEnterMs;
      transStart = now - resumeRaw * transDuration;
      mode = 'entering';
      rippleRunCount += 1;
      syncDebugAttrs();
      updateClearanceRects();
      drawFrame(now);
      stopLoop();
      rafId = window.requestAnimationFrame(tick);
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      width = rect.width > 0 ? rect.width : window.innerWidth;
      height = rect.height > 0 ? rect.height : window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (mode === 'exiting' || mode === 'entering') {
        transOriginX = width / 2;
        transOriginY = height / 2;
        transMaxRadius = computeCenterMaxRadius();
      }
      if (!isDesktopHoverMode() && mode === 'home') {
        stopPointerAnimation();
      }
      if (mode === 'home' && !isFlipActive()) {
        updateClearanceRects();
      } else if (mode === 'hidden') {
        clearanceRects = [];
      }
      drawFrame(window.performance.now());
    }

    onClearanceDirty = function () {
      if (mode === 'home' && !isFlipActive()) {
        updateClearanceRects();
        drawFrame(window.performance.now());
      }
    };

    document.addEventListener('pointermove', function (event) {
      if (mode !== 'home' || !isDesktopHoverMode() || event.pointerType === 'touch') {
        return;
      }
      if (!pointer.active) {
        smooth.x = event.clientX;
        smooth.y = event.clientY;
      }
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.active = true;
      wake();
    }, { passive: true });

    document.addEventListener('mouseleave', function () {
      if (mode !== 'home' || !isDesktopHoverMode()) {
        return;
      }
      pointer.active = false;
      wake();
    });

    window.addEventListener('blur', function () {
      if (mode !== 'home') {
        return;
      }
      if (!isDesktopHoverMode()) {
        stopPointerAnimation();
        return;
      }
      pointer.active = false;
      wake();
    });

    if (typeof window.matchMedia === 'function') {
      const motionQuery = getReducedMotionMedia();
      if (motionQuery && typeof motionQuery.addEventListener === 'function') {
        motionQuery.addEventListener('change', function () {
          if (motionQuery.matches && mode === 'home') {
            stopPointerAnimation();
          }
          drawFrame(window.performance.now());
        });
      }

      const hoverQuery = getDesktopHoverMedia();
      if (hoverQuery && typeof hoverQuery.addEventListener === 'function') {
        hoverQuery.addEventListener('change', function () {
          if (!hoverQuery.matches && mode === 'home') {
            stopPointerAnimation();
          }
          if (mode === 'home' && !isFlipActive()) {
            updateClearanceRects();
          }
          drawFrame(window.performance.now());
        });
      }
    }

    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(function () {
        if (mode === 'home' && !isFlipActive()) {
          updateClearanceRects();
          drawFrame(window.performance.now());
        }
      });
    }

    let resizeRafId = null;
    function scheduleResize() {
      if (resizeRafId !== null) {
        return;
      }
      resizeRafId = window.requestAnimationFrame(function () {
        resizeRafId = null;
        resize();
      });
    }

    window.addEventListener('resize', scheduleResize, { passive: true });
    syncDebugAttrs();
    resize();

    return {
      exitField: exitField,
      enterField: enterField,
      snapHidden: snapHidden,
      snapHome: snapHome,
      getMode: function () { return mode; },
      getRippleCount: function () { return rippleRunCount; }
    };
  }

  /* ------------------------------------------------------------------------
     Zero-Lag FLIP Transition, Directional Desktop Swipe & History Controller
     ------------------------------------------------------------------------ */
  function initNavigation(initialSection) {
    const siteHeader = document.querySelector('[data-site-header]');
    const headerInner = siteHeader ? siteHeader.querySelector('.site-header__inner') : null;
    const promptHeading = document.querySelector('.prompt-heading');
    const promptBtn = document.querySelector('[data-prompt-reset]');
    const promptSubdirEl = document.querySelector('[data-prompt-subdir]');
    const cmdEl = document.querySelector('[data-prompt-cmd]');
    const dirListEl = document.querySelector('.dir-list');
    const dirLinks = Array.from(document.querySelectorAll('.dir-link[data-section]'));
    const mobileLinks = Array.from(document.querySelectorAll('.mobile-menu__link[data-section]'));
    const inSiteNavLinks = Array.from(document.querySelectorAll('[data-in-site-nav]'));
    const socialNavPinned = document.querySelector('.social-nav--pinned');
    const socialLinks = Array.from(document.querySelectorAll('.social-link[data-cmd]'));
    const sectionStage = document.querySelector('[data-section-stage]');
    const panels = Array.from(document.querySelectorAll('.section-panel[data-panel]'));
    const contentFooter = document.querySelector('.content-footer');
    const menuToggle = document.querySelector('[data-menu-toggle]');
    const mobileMenu = document.getElementById('mobile-nav-drawer');
    const mobileBackdrop = document.querySelector('[data-mobile-backdrop]');

    if (!siteHeader || !promptHeading || !promptBtn || !promptSubdirEl || !cmdEl || dirLinks.length === 0) {
      return;
    }

    ensureLiveRegion();

    let currentView = 'home'; // 'home' | 'section'
    let currentSection = '';  // '' | 'about' | 'projects' | 'gallery' | 'extras'
    let hoveredTarget = null;
    let focusedTarget = null;
    let lastInteractionWasKeyboard = false;
    let pointerDownPreviewTarget = null;
    let isDraggingPreview = false;
    let suppressProgrammaticFocusPreview = false;
    let mobileMenuOpen = false;
    let instantSwitchRafId = null;
    let swipeToken = 0;
    let activeAnimations = [];
    const activeFlipAnims = new Set();

    function getPanelBySection(section) {
      for (let i = 0; i < panels.length; i += 1) {
        if (panels[i].getAttribute('data-panel') === section) {
          return panels[i];
        }
      }
      return null;
    }

    function isKeyboardFocusVisible(el) {
      if (!el || !lastInteractionWasKeyboard || pointerDownPreviewTarget === el) {
        return false;
      }
      if (typeof el.matches === 'function') {
        try {
          return el.matches(':focus-visible');
        } catch (_) {
          return true;
        }
      }
      return true;
    }

    function blurIfMouseFocused(el) {
      if (!el || document.activeElement !== el) {
        return;
      }
      if (!isKeyboardFocusVisible(el) && typeof el.blur === 'function') {
        el.blur();
      }
    }

    function clearPointerPreviewState(el, shouldBlur) {
      if (hoveredTarget === el || !el) {
        hoveredTarget = null;
      }
      if ((focusedTarget === el || !el) && (!focusedTarget || !isKeyboardFocusVisible(focusedTarget))) {
        focusedTarget = null;
      }
      if (shouldBlur && el) {
        blurIfMouseFocused(el);
      }
      syncPreview();
    }

    function focusSilently(el) {
      if (!el || typeof el.focus !== 'function') {
        return;
      }
      suppressProgrammaticFocusPreview = true;
      try {
        el.focus({ preventScroll: true });
      } finally {
        suppressProgrammaticFocusPreview = false;
      }
    }

    isFlipActive = function () {
      return activeFlipAnims.size > 0;
    };

    function pushHistoryState(section) {
      if (isEmbedded()) {
        replaceHistoryState(section);
        return;
      }
      if (!window.history || typeof window.history.pushState !== 'function') {
        return;
      }
      const nextUrl = buildTargetUrl(section);
      const currentUrl = window.location.pathname + window.location.search + (window.location.hash || '');
      if (currentUrl === nextUrl) {
        return;
      }
      try {
        window.history.pushState({ section: section }, '', nextUrl);
      } catch (_) {
        // Fallback for restricted opaque origins.
      }
    }

    function replaceHistoryState(section) {
      if (!window.history || typeof window.history.replaceState !== 'function') {
        return;
      }
      const nextUrl = buildTargetUrl(section);
      const currentUrl = window.location.pathname + window.location.search + (window.location.hash || '');
      if (currentUrl === nextUrl) {
        return;
      }
      try {
        window.history.replaceState({ section: section }, '', nextUrl);
      } catch (_) {
        // Ignore restricted origin errors.
      }
    }

    function cancelPanelAnimations(panel) {
      if (!panel || typeof panel.getAnimations !== 'function') {
        return;
      }
      const anims = panel.getAnimations();
      for (let i = 0; i < anims.length; i += 1) {
        try {
          anims[i].cancel();
        } catch (_) {
          // Ignore already-cancelled animations.
        }
      }
    }

    function cleanupSectionSwipe() {
      swipeToken += 1;
      if (sectionStage) {
        sectionStage.classList.remove('is-swiping');
      }
      panels.forEach(function (panel) {
        cancelPanelAnimations(panel);
        panel.classList.remove('is-swiping-in', 'is-swiping-out');
        panel.removeAttribute('aria-hidden');
        panel.inert = false;
        const sec = panel.getAttribute('data-panel');
        const active = currentView === 'section' && sec === currentSection;
        panel.classList.toggle('is-visible', active);
        if (active) {
          panel.removeAttribute('hidden');
        } else {
          panel.setAttribute('hidden', '');
        }
      });
    }

    function cancelActiveAnimations() {
      for (let i = 0; i < activeAnimations.length; i += 1) {
        try {
          activeAnimations[i].cancel();
        } catch (_) {
          // Ignore already-finished animations.
        }
      }
      activeAnimations = [];
      activeFlipAnims.clear();
    }

    function runWebAnimation(el, keyframes, options, isFlip) {
      if (!el || typeof el.animate !== 'function') {
        return null;
      }
      try {
        const anim = el.animate(keyframes, options);
        activeAnimations.push(anim);
        if (isFlip) {
          activeFlipAnims.add(anim);
        }
        function cleanupAnim() {
          const idx = activeAnimations.indexOf(anim);
          if (idx !== -1) {
            activeAnimations.splice(idx, 1);
          }
          if (activeFlipAnims.delete(anim) && activeFlipAnims.size === 0) {
            notifyClearanceChange();
          }
        }
        anim.addEventListener('finish', cleanupAnim);
        anim.addEventListener('cancel', cleanupAnim);
        return anim;
      } catch (_) {
        return null;
      }
    }

    function writeTokens(text, skipClearance) {
      cmdEl.replaceChildren();
      if (text && isDesktopHoverMode()) {
        const spaceIdx = text.indexOf(' ');
        const verbText = spaceIdx === -1 ? text : text.slice(0, spaceIdx);
        const argText = spaceIdx === -1 ? '' : text.slice(spaceIdx);

        const verbSpan = document.createElement('span');
        verbSpan.className = 'prompt__verb';
        verbSpan.textContent = verbText;
        cmdEl.appendChild(verbSpan);

        if (argText) {
          const argSpan = document.createElement('span');
          argSpan.className = 'prompt__arg';
          argSpan.textContent = argText;
          cmdEl.appendChild(argSpan);
        }
      }
      if (!skipClearance) {
        notifyClearanceChange();
      }
    }

    function computeHoverCommand(el) {
      if (!el || !isDesktopHoverMode()) {
        return '';
      }
      if (el === promptBtn) {
        return currentView === 'section' ? 'cd ..' : '';
      }
      const section = el.getAttribute('data-section');
      if (section) {
        if (currentView === 'section' && section === currentSection) {
          return '';
        }
        return currentView === 'home' ? ('cd ' + section + '/') : ('cd ../' + section + '/');
      }
      return el.getAttribute('data-cmd') || '';
    }

    function syncPreview() {
      if (!isDesktopHoverMode()) {
        writeTokens('');
        return;
      }
      if (focusedTarget && !isKeyboardFocusVisible(focusedTarget)) {
        focusedTarget = null;
      }
      const target = hoveredTarget || focusedTarget;
      writeTokens(computeHoverCommand(target));
    }

    function setBackgroundInert(isInert) {
      const targets = [
        document.getElementById('main-content')
      ];
      for (let i = 0; i < targets.length; i += 1) {
        if (targets[i]) {
          targets[i].inert = Boolean(isInert);
        }
      }
      if (socialNavPinned) {
        socialNavPinned.inert = Boolean(isInert || currentView === 'section');
      }
    }

    function setMobileMenuOpen(open, restoreFocus) {
      if (!mobileMenu || !menuToggle) {
        return;
      }
      mobileMenuOpen = Boolean(open);
      siteHeader.classList.toggle('is-menu-open', mobileMenuOpen);
      mobileMenu.classList.toggle('is-open', mobileMenuOpen);
      mobileMenu.setAttribute('aria-hidden', mobileMenuOpen ? 'false' : 'true');
      mobileMenu.inert = !mobileMenuOpen;
      setBackgroundInert(mobileMenuOpen);
      if (mobileBackdrop) {
        mobileBackdrop.classList.toggle('is-open', mobileMenuOpen);
      }
      menuToggle.setAttribute('aria-expanded', mobileMenuOpen ? 'true' : 'false');
      menuToggle.setAttribute('aria-label', mobileMenuOpen ? 'Close directory menu' : 'Open directory menu');
      if (mobileMenuOpen) {
        mobileMenu.focus({ preventScroll: true });
      } else if (!mobileMenuOpen && restoreFocus && menuToggle.offsetParent !== null) {
        menuToggle.focus({ preventScroll: true });
      }
    }

    function updateNavActiveState() {
      dirLinks.forEach(function (link) {
        const sec = link.getAttribute('data-section');
        const active = currentView === 'section' && sec === currentSection;
        link.classList.toggle('is-active', active);
        if (active) {
          link.setAttribute('aria-current', 'page');
        } else {
          link.removeAttribute('aria-current');
        }
      });

      mobileLinks.forEach(function (link) {
        const sec = link.getAttribute('data-section');
        const active = currentView === 'section' && sec === currentSection;
        link.classList.toggle('is-active', active);
        if (active) {
          link.setAttribute('aria-current', 'page');
        } else {
          link.removeAttribute('aria-current');
        }
      });

      if (currentView === 'home') {
        promptSubdirEl.textContent = '';
        promptBtn.setAttribute('aria-label', 'terencezeng home prompt');
        promptBtn.tabIndex = -1;
        promptBtn.setAttribute('aria-disabled', 'true');
        promptHeading.setAttribute('tabindex', '-1');
        if (socialNavPinned) {
          socialNavPinned.inert = Boolean(mobileMenuOpen);
          socialNavPinned.removeAttribute('aria-hidden');
        }
      } else {
        promptSubdirEl.textContent = '/' + currentSection;
        promptBtn.setAttribute('aria-label', 'Return to home from ~/' + currentSection);
        promptBtn.tabIndex = 0;
        promptBtn.removeAttribute('aria-disabled');
        if (socialNavPinned) {
          socialNavPinned.inert = true;
          socialNavPinned.setAttribute('aria-hidden', 'true');
        }
      }

    }

    function showSectionPanel(section, animateEntry, comingFromHome, prevSection) {
      const prevIdx = prevSection ? VALID_SECTIONS.indexOf(prevSection) : -1;
      const nextIdx = VALID_SECTIONS.indexOf(section);
      const canHorizontalSwipe = Boolean(
        animateEntry &&
        !comingFromHome &&
        prevIdx !== -1 &&
        nextIdx !== -1 &&
        prevIdx !== nextIdx &&
        isDesktopHoverMode() &&
        !prefersReducedMotion()
      );

      if (canHorizontalSwipe) {
        const prevPanel = getPanelBySection(prevSection);
        const nextPanel = getPanelBySection(section);
        if (prevPanel && nextPanel) {
          const dir = nextIdx > prevIdx ? 1 : -1;
          // Locked 2E full-column horizontal carousel swipe across all candidates
          const swipeStyle = 'carousel';
          const token = ++swipeToken;

          document.body.setAttribute('data-last-swipe-dir', dir > 0 ? 'right' : 'left');
          document.body.setAttribute('data-last-swipe-style', swipeStyle);

          panels.forEach(function (panel) {
            panel.classList.remove('is-swiping-in', 'is-swiping-out');
            if (panel === nextPanel) {
              panel.removeAttribute('hidden');
              panel.removeAttribute('aria-hidden');
              panel.inert = false;
              panel.classList.add('is-visible', 'is-swiping-in');
            } else if (panel === prevPanel) {
              panel.removeAttribute('hidden');
              panel.setAttribute('aria-hidden', 'true');
              panel.inert = true;
              panel.classList.remove('is-visible');
              panel.classList.add('is-swiping-out');
            } else {
              panel.classList.remove('is-visible');
              panel.removeAttribute('aria-hidden');
              panel.inert = false;
              panel.setAttribute('hidden', '');
            }
          });

          if (sectionStage) {
            sectionStage.classList.add('is-swiping');
          }

          const inFrames = [
            { opacity: 0.15, transform: 'translate3d(' + (dir * 100) + '%, 0, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' }
          ];
          const outFrames = [
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            { opacity: 0.15, transform: 'translate3d(' + (-dir * 100) + '%, 0, 0)' }
          ];
          const inDur = MOTION_PROFILE.carouselSwipeMs;
          const outDur = MOTION_PROFILE.carouselSwipeMs;
          const outEase = MOTION_PROFILE.headerEase;

          const inAnim = runWebAnimation(nextPanel, inFrames, {
            duration: inDur,
            easing: MOTION_PROFILE.headerEase,
            fill: 'backwards'
          });
          const outAnim = runWebAnimation(prevPanel, outFrames, {
            duration: outDur,
            easing: outEase,
            fill: 'forwards'
          });

          let pending = (inAnim ? 1 : 0) + (outAnim ? 1 : 0);

          function finishSwipe() {
            if (token !== swipeToken) {
              return;
            }
            prevPanel.setAttribute('hidden', '');
            prevPanel.classList.remove('is-swiping-out');
            prevPanel.removeAttribute('aria-hidden');
            prevPanel.inert = false;
            nextPanel.classList.remove('is-swiping-in');
            if (sectionStage) {
              sectionStage.classList.remove('is-swiping');
            }
            if (outAnim) {
              try { outAnim.cancel(); } catch (_) { /* ignore */ }
            }
            if (inAnim) {
              try { inAnim.cancel(); } catch (_) { /* ignore */ }
            }
            cancelPanelAnimations(prevPanel);
          }

          function onPartDone() {
            pending -= 1;
            if (pending <= 0) {
              finishSwipe();
            }
          }

          if (pending === 0) {
            finishSwipe();
          } else {
            if (inAnim) {
              inAnim.addEventListener('finish', onPartDone);
            }
            if (outAnim) {
              outAnim.addEventListener('finish', onPartDone);
            }
          }
          return;
        }
      }

      document.body.setAttribute('data-last-swipe-dir', 'none');
      document.body.setAttribute('data-last-swipe-style', 'none');

      panels.forEach(function (panel) {
        const match = panel.getAttribute('data-panel') === section;
        panel.classList.remove('is-swiping-in', 'is-swiping-out');
        panel.removeAttribute('aria-hidden');
        panel.inert = false;
        panel.classList.toggle('is-visible', match);
        if (match) {
          panel.removeAttribute('hidden');
          if (animateEntry && !prefersReducedMotion()) {
            if (comingFromHome) {
              const shiftY = MOTION_PROFILE.contentShiftY;
              runWebAnimation(
                panel,
                [
                  { opacity: 0, transform: 'translate3d(0, ' + shiftY + 'px, 0)' },
                  { opacity: 1, transform: 'translate3d(0, 0, 0)' }
                ],
                {
                  duration: MOTION_PROFILE.contentMs,
                  delay: MOTION_PROFILE.contentDelayMs,
                  easing: MOTION_PROFILE.headerEase,
                  fill: 'backwards'
                }
              );
            } else {
              /* Mobile/tablet section switch: clean non-horizontal fade */
              runWebAnimation(
                panel,
                [
                  { opacity: 0 },
                  { opacity: 1 }
                ],
                {
                  duration: MOTION_PROFILE.mobileSwitchMs,
                  easing: MOTION_PROFILE.headerEase,
                  fill: 'backwards'
                }
              );
            }
          }
        } else {
          panel.setAttribute('hidden', '');
        }
      });

      if (contentFooter && animateEntry && comingFromHome && !prefersReducedMotion()) {
        runWebAnimation(
          contentFooter,
          [
            { opacity: 0 },
            { opacity: 1 }
          ],
          {
            duration: MOTION_PROFILE.contentMs,
            delay: MOTION_PROFILE.contentDelayMs,
            easing: MOTION_PROFILE.headerEase,
            fill: 'backwards'
          }
        );
      }
    }

    function getComputedScaleX(computedTransform) {
      if (!computedTransform || computedTransform === 'none') {
        return 1;
      }
      const match2d = computedTransform.match(/^matrix\(([^)]+)\)$/);
      if (match2d) {
        const vals = match2d[1].split(',').map(Number);
        if (vals.length >= 2 && Number.isFinite(vals[0]) && Number.isFinite(vals[1])) {
          const s = Math.hypot(vals[0], vals[1]);
          return s > 0.01 ? s : 1;
        }
      }
      const match3d = computedTransform.match(/^matrix3d\(([^)]+)\)$/);
      if (match3d) {
        const vals = match3d[1].split(',').map(Number);
        if (vals.length >= 2 && Number.isFinite(vals[0]) && Number.isFinite(vals[1])) {
          const s = Math.hypot(vals[0], vals[1]);
          return s > 0.01 ? s : 1;
        }
      }
      return 1;
    }

    function captureFlipRects() {
      const map = new Map();
      const targets = [promptHeading].concat(dirLinks);
      for (let i = 0; i < targets.length; i += 1) {
        const el = targets[i];
        const rect = el.getBoundingClientRect();
        const cs = window.getComputedStyle(el);
        const fontSize = parseFloat(cs.fontSize) || 16;
        const activeScale = getComputedScaleX(cs.transform);
        map.set(el, {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          fontSize: fontSize,
          visualFontSize: fontSize * activeScale
        });
      }
      return map;
    }

    function playFlipFrom(firstMap, clickedSection) {
      if (prefersReducedMotion()) {
        return;
      }
      const targets = [promptHeading].concat(dirLinks);
      let staggerStep = 0;
      let anyDirSkippedFromHidden = false;

      for (let i = 0; i < targets.length; i += 1) {
        const el = targets[i];
        const first = firstMap.get(el);
        if (!first || first.width <= 0 || first.height <= 0) {
          if (el !== promptHeading) {
            anyDirSkippedFromHidden = true;
          }
          continue;
        }
        const last = el.getBoundingClientRect();
        if (last.width <= 0 || last.height <= 0) {
          continue;
        }
        const lastFontSize = parseFloat(window.getComputedStyle(el).fontSize) || first.fontSize;
        const dx = first.left - last.left;
        const dy = Math.max(0, first.top) - last.top;
        const scale = (first.visualFontSize || first.fontSize) / lastFontSize;

        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(scale - 1) < 0.01) {
          continue;
        }

        const sec = el.getAttribute('data-section');
        let delay = 0;
        if (el !== promptHeading && sec !== clickedSection && MOTION_PROFILE.dirStaggerMs > 0) {
          staggerStep += 1;
          delay = staggerStep * MOTION_PROFILE.dirStaggerMs;
        }

        runWebAnimation(
          el,
          [
            { transform: 'translate3d(' + dx + 'px, ' + dy + 'px, 0) scale(' + scale + ')' },
            { transform: 'translate3d(0, 0, 0) scale(1)' }
          ],
          {
            duration: MOTION_PROFILE.headerMs,
            delay: delay,
            easing: MOTION_PROFILE.headerEase,
            fill: 'backwards'
          },
          true
        );
      }

      if (anyDirSkippedFromHidden && currentView === 'home' && dirListEl) {
        runWebAnimation(
          dirListEl,
          [
            { opacity: 0, transform: 'translate3d(0, 10px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' }
          ],
          {
            duration: MOTION_PROFILE.headerMs,
            delay: 0,
            easing: MOTION_PROFILE.headerEase,
            fill: 'backwards'
          },
          true
        );
      }
    }

    function playScrolledHomeArrival() {
      if (prefersReducedMotion() || !headerInner) {
        return;
      }
      runWebAnimation(
        headerInner,
        [
          { opacity: 0, transform: 'translate3d(0, -12px, 0)' },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' }
        ],
        {
          duration: MOTION_PROFILE.headerMs,
          delay: 0,
          easing: MOTION_PROFILE.headerEase,
          fill: 'backwards'
        },
        true
      );
    }

    /* Instant, zero-ripple, zero-swipe, zero-fly-in view snap for direct URL load & Back/Forward */
    function snapToTarget(targetSection, isInitialLoad) {
      const wasMenuOpen = mobileMenuOpen;
      const activeBeforeSnap = document.activeElement;
      const mainEl = document.getElementById('main-content');
      const focusWasInPinnedSocial = Boolean(
        activeBeforeSnap && socialNavPinned && socialNavPinned.contains(activeBeforeSnap)
      );
      const focusWasInMain = Boolean(
        activeBeforeSnap && mainEl && mainEl.contains(activeBeforeSnap)
      );
      const focusWasInMobileMenu = Boolean(
        activeBeforeSnap && mobileMenu && mobileMenu.contains(activeBeforeSnap)
      );

      closeLightboxSilently();
      setMobileMenuOpen(false, false);
      cancelActiveAnimations();

      document.body.classList.add('is-instant-switch');
      document.body.setAttribute('data-last-nav-mode', 'instant');
      document.body.setAttribute('data-last-swipe-dir', 'none');
      document.body.setAttribute('data-last-swipe-style', 'none');
      writeTokens('', true);
      hoveredTarget = null;
      focusedTarget = null;
      pointerDownPreviewTarget = null;
      isDraggingPreview = false;

      if (targetSection && VALID_SECTIONS.indexOf(targetSection) !== -1) {
        currentView = 'section';
        currentSection = targetSection;
        document.body.setAttribute('data-view', 'section');
        updateNavActiveState();
        cleanupSectionSwipe();
        showSectionPanel(targetSection, false, false, '');
        emitSectionChange(targetSection);
        window.scrollTo(0, 0);
        if (dotController) {
          dotController.snapHidden();
        }
        if (!isInitialLoad) {
          const activeAfterSnap = document.activeElement;
          const focusNowHidden = Boolean(
            focusWasInPinnedSocial ||
            focusWasInMain ||
            focusWasInMobileMenu ||
            (activeBeforeSnap && activeBeforeSnap === promptHeading) ||
            (activeBeforeSnap && activeBeforeSnap !== document.body && activeBeforeSnap.offsetParent === null) ||
            (activeAfterSnap && activeAfterSnap !== document.body && activeAfterSnap.offsetParent === null)
          );
          if (wasMenuOpen && menuToggle && menuToggle.offsetParent !== null) {
            menuToggle.focus({ preventScroll: true });
          } else if (focusNowHidden) {
            if (promptBtn && promptBtn.offsetParent !== null) {
              focusedTarget = null;
              focusSilently(promptBtn);
            }
          } else if (
            activeAfterSnap &&
            activeAfterSnap.classList &&
            activeAfterSnap.classList.contains('dir-link') &&
            activeAfterSnap.getAttribute('data-section') !== targetSection
          ) {
            if (typeof activeAfterSnap.blur === 'function') {
              activeAfterSnap.blur();
            }
          }
          announce('Opened ' + targetSection + ' directory');
        }
      } else {
        currentView = 'home';
        currentSection = '';
        document.body.setAttribute('data-view', 'home');
        updateNavActiveState();
        cleanupSectionSwipe();
        emitSectionChange('');
        window.scrollTo(0, 0);
        if (dotController) {
          dotController.snapHome();
        }
        if (!isInitialLoad) {
          const activeAfterSnap = document.activeElement;
          const focusWasInHidden = Boolean(
            wasMenuOpen ||
            focusWasInMain ||
            focusWasInMobileMenu ||
            (activeBeforeSnap && menuToggle && activeBeforeSnap === menuToggle) ||
            (activeBeforeSnap && promptBtn && activeBeforeSnap === promptBtn) ||
            (activeBeforeSnap && activeBeforeSnap !== document.body && activeBeforeSnap.offsetParent === null) ||
            (activeAfterSnap && activeAfterSnap !== document.body && activeAfterSnap.offsetParent === null)
          );
          if (focusWasInHidden && promptHeading && promptHeading.offsetParent !== null) {
            promptHeading.focus({ preventScroll: true });
          }
          announce('Returned to home prompt');
        }
      }

      void document.body.offsetHeight;
      if (instantSwitchRafId !== null) {
        window.cancelAnimationFrame(instantSwitchRafId);
      }
      instantSwitchRafId = window.requestAnimationFrame(function () {
        instantSwitchRafId = null;
        document.body.classList.remove('is-instant-switch');
      });
    }

    function navigateToSection(section, opts) {
      if (VALID_SECTIONS.indexOf(section) === -1) {
        return;
      }
      if (instantSwitchRafId !== null) {
        window.cancelAnimationFrame(instantSwitchRafId);
        instantSwitchRafId = null;
      }
      document.body.classList.remove('is-instant-switch');
      const options = opts || {};
      const wasMenuOpen = mobileMenuOpen;
      const activeBeforeNav = document.activeElement;
      const focusWasInPinnedSocial = Boolean(
        activeBeforeNav && socialNavPinned && socialNavPinned.contains(activeBeforeNav)
      );

      if (currentView === 'section' && currentSection === section) {
        setMobileMenuOpen(false, wasMenuOpen);
        return;
      }

      closeLightboxSilently();
      setMobileMenuOpen(false, false);
      document.body.setAttribute('data-last-nav-mode', 'interactive');
      pointerDownPreviewTarget = null;
      isDraggingPreview = false;

      const comingFromHome = currentView === 'home';
      const prevSection = comingFromHome ? '' : currentSection;
      const firstMap = comingFromHome ? captureFlipRects() : null;
      cancelActiveAnimations();
      cleanupSectionSwipe();

      writeTokens('', comingFromHome);

      currentView = 'section';
      currentSection = section;
      document.body.setAttribute('data-view', 'section');
      updateNavActiveState();

      if (!comingFromHome) {
        window.scrollTo(0, 0);
      }
      showSectionPanel(section, true, comingFromHome, prevSection);
      emitSectionChange(section);

      if (options.updateHistory !== false) {
        pushHistoryState(section);
      }

      if (comingFromHome) {
        window.scrollTo(0, 0);
        playFlipFrom(firstMap, section);
        if (dotController) {
          dotController.exitField();
        }
      }

      const mainEl = document.getElementById('main-content');
      const focusWasInMain = Boolean(
        activeBeforeNav && mainEl && mainEl.contains(activeBeforeNav)
      );
      const activeEl = document.activeElement;
      const focusInPinnedSocial = Boolean(
        focusWasInPinnedSocial ||
        (activeEl && socialNavPinned && socialNavPinned.contains(activeEl))
      );
      const focusHidden = Boolean(
        focusInPinnedSocial ||
        focusWasInMain ||
        (activeBeforeNav && activeBeforeNav !== document.body && activeBeforeNav.offsetParent === null) ||
        (activeEl && activeEl !== document.body && activeEl.offsetParent === null)
      );
      if (wasMenuOpen && menuToggle && menuToggle.offsetParent !== null) {
        menuToggle.focus({ preventScroll: true });
      } else if (options.fromKeyboard) {
        const nextLink = dirLinks.find(function (l) {
          return l.getAttribute('data-section') === section;
        });
        if (nextLink && nextLink.offsetParent !== null) {
          focusedTarget = null;
          focusSilently(nextLink);
        } else if (promptBtn && promptBtn.offsetParent !== null) {
          focusedTarget = null;
          focusSilently(promptBtn);
        }
      } else if (focusHidden) {
        if (promptBtn && promptBtn.offsetParent !== null) {
          focusedTarget = null;
          focusSilently(promptBtn);
        }
      } else if (activeEl && activeEl.classList && activeEl.classList.contains('dir-link') && activeEl.getAttribute('data-section') !== section) {
        if (typeof activeEl.blur === 'function') {
          activeEl.blur();
        }
      }

      if (comingFromHome) {
        hoveredTarget = null;
      } else if (hoveredTarget && hoveredTarget.getAttribute('data-section') === section) {
        hoveredTarget = null;
      }
      if (focusedTarget && focusedTarget.getAttribute('data-section') === section) {
        focusedTarget = null;
      }
      syncPreview();
      announce('Opened ' + section + ' directory');
    }

    function navigateHome(opts) {
      const options = opts || {};
      const wasMenuOpen = mobileMenuOpen;
      closeLightboxSilently();
      setMobileMenuOpen(false, false);
      if (instantSwitchRafId !== null) {
        window.cancelAnimationFrame(instantSwitchRafId);
        instantSwitchRafId = null;
      }
      document.body.classList.remove('is-instant-switch');
      pointerDownPreviewTarget = null;
      isDraggingPreview = false;

      if (currentView === 'home') {
        hoveredTarget = null;
        focusedTarget = null;
        syncPreview();
        return;
      }

      document.body.setAttribute('data-last-nav-mode', 'interactive');
      document.body.setAttribute('data-last-swipe-dir', 'none');
      document.body.setAttribute('data-last-swipe-style', 'none');
      const headerRect = siteHeader.getBoundingClientRect();
      const headerVisible = headerRect.top >= -4 && headerRect.bottom > 0;
      const firstMap = headerVisible ? captureFlipRects() : null;
      cancelActiveAnimations();

      const activeBeforeHome = document.activeElement;
      const mainEl = document.getElementById('main-content');
      const focusWasInHidden = Boolean(
        wasMenuOpen ||
        (activeBeforeHome && mainEl && mainEl.contains(activeBeforeHome)) ||
        (activeBeforeHome && menuToggle && activeBeforeHome === menuToggle) ||
        (activeBeforeHome && promptBtn && activeBeforeHome === promptBtn)
      );

      writeTokens('', true);
      hoveredTarget = null;
      focusedTarget = null;
      currentView = 'home';
      currentSection = '';
      document.body.setAttribute('data-view', 'home');
      updateNavActiveState();
      cleanupSectionSwipe();
      emitSectionChange('');
      window.scrollTo(0, 0);

      if (options.updateHistory !== false) {
        pushHistoryState('');
      }

      if (dotController) {
        dotController.enterField();
      }

      if (headerVisible && firstMap) {
        playFlipFrom(firstMap, '');
      } else {
        playScrolledHomeArrival();
      }

      if (focusWasInHidden && promptHeading && promptHeading.offsetParent !== null) {
        promptHeading.focus({ preventScroll: true });
      }

      announce('Returned to home prompt');
    }

    // Track input modality globally so mouse focus never activates keyboard-only previews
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
      pointerDownPreviewTarget = null;
      isDraggingPreview = false;
    }, true);

    function markPointerModality() {
      lastInteractionWasKeyboard = false;
    }
    document.addEventListener('pointerdown', markPointerModality, true);
    document.addEventListener('mousedown', markPointerModality, true);

    function handleGlobalPointerRelease(event) {
      const pressed = pointerDownPreviewTarget;
      pointerDownPreviewTarget = null;
      isDraggingPreview = false;
      if (!pressed) {
        return;
      }
      const targetNode = event.target;
      const insideByTarget = Boolean(targetNode && pressed.contains(targetNode));
      const insideByPoint = isPointInsideElement(pressed, event.clientX, event.clientY);
      if (!insideByTarget || !insideByPoint) {
        clearPointerPreviewState(pressed, true);
      }
    }

    window.addEventListener('pointerup', handleGlobalPointerRelease, true);
    window.addEventListener('mouseup', handleGlobalPointerRelease, true);
    window.addEventListener('pointercancel', function () {
      const pressed = pointerDownPreviewTarget;
      pointerDownPreviewTarget = null;
      isDraggingPreview = false;
      if (pressed) {
        clearPointerPreviewState(pressed, true);
      }
    }, true);
    window.addEventListener('blur', function () {
      const pressed = pointerDownPreviewTarget;
      pointerDownPreviewTarget = null;
      isDraggingPreview = false;
      hoveredTarget = null;
      if (pressed) {
        blurIfMouseFocused(pressed);
      }
      if (focusedTarget && !isKeyboardFocusVisible(focusedTarget)) {
        focusedTarget = null;
      }
      syncPreview();
    });
    document.addEventListener('pointermove', function (event) {
      if (pointerDownPreviewTarget && event.buttons === 0) {
        const pressed = pointerDownPreviewTarget;
        pointerDownPreviewTarget = null;
        isDraggingPreview = false;
        if (!isPointInsideElement(pressed, event.clientX, event.clientY)) {
          clearPointerPreviewState(pressed, true);
        }
      }
    }, { passive: true });

    function bindPreviewTarget(el) {
      el.addEventListener('mouseenter', function () {
        if (!isDesktopHoverMode() || isDraggingPreview) {
          return;
        }
        hoveredTarget = el;
        syncPreview();
      });
      el.addEventListener('mouseleave', function () {
        if (hoveredTarget === el) {
          hoveredTarget = null;
        }
        if (focusedTarget === el && !isKeyboardFocusVisible(el)) {
          focusedTarget = null;
        }
        syncPreview();
      });
      function onPressStart() {
        lastInteractionWasKeyboard = false;
        pointerDownPreviewTarget = el;
        if (focusedTarget === el) {
          focusedTarget = null;
        }
      }
      el.addEventListener('pointerdown', onPressStart);
      el.addEventListener('mousedown', onPressStart);
      el.addEventListener('dragstart', function () {
        isDraggingPreview = true;
        clearPointerPreviewState(el, true);
      });
      el.addEventListener('dragend', function () {
        isDraggingPreview = false;
        if (pointerDownPreviewTarget === el) {
          pointerDownPreviewTarget = null;
        }
        clearPointerPreviewState(el, true);
      });
      el.addEventListener('pointercancel', function () {
        isDraggingPreview = false;
        if (pointerDownPreviewTarget === el) {
          pointerDownPreviewTarget = null;
        }
        clearPointerPreviewState(el, true);
      });
      el.addEventListener('focus', function () {
        if (suppressProgrammaticFocusPreview || !isDesktopHoverMode()) {
          return;
        }
        if (!isKeyboardFocusVisible(el)) {
          if (focusedTarget === el) {
            focusedTarget = null;
            syncPreview();
          }
          return;
        }
        focusedTarget = el;
        syncPreview();
      });
      el.addEventListener('blur', function () {
        if (focusedTarget === el) {
          focusedTarget = null;
          syncPreview();
        }
      });
    }

    dirLinks.forEach(function (link) {
      const section = link.getAttribute('data-section');
      bindPreviewTarget(link);
      link.addEventListener('click', function (event) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
          return;
        }
        event.preventDefault();
        navigateToSection(section);
      });
    });

    mobileLinks.forEach(function (link) {
      const section = link.getAttribute('data-section');
      link.addEventListener('click', function (event) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
          return;
        }
        event.preventDefault();
        navigateToSection(section);
      });
    });

    inSiteNavLinks.forEach(function (link) {
      const targetSec = link.getAttribute('data-in-site-nav');
      link.addEventListener('click', function (event) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
          return;
        }
        if (targetSec && VALID_SECTIONS.indexOf(targetSec) !== -1) {
          event.preventDefault();
          navigateToSection(targetSec);
        }
      });
    });

    bindPreviewTarget(promptBtn);
    promptBtn.addEventListener('click', function () {
      if (currentView === 'section') {
        navigateHome();
      }
    });

    socialLinks.forEach(function (link) {
      bindPreviewTarget(link);
    });

    if (menuToggle) {
      menuToggle.addEventListener('click', function () {
        setMobileMenuOpen(!mobileMenuOpen, false);
      });
    }
    if (mobileBackdrop) {
      mobileBackdrop.addEventListener('click', function () {
        setMobileMenuOpen(false, true);
      });
    }

    const mq = getDesktopHoverMedia();
    if (mq && typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', function () {
        if (mq.matches) {
          setMobileMenuOpen(false, false);
        } else {
          hoveredTarget = null;
          focusedTarget = null;
          pointerDownPreviewTarget = null;
          isDraggingPreview = false;
          writeTokens('');
        }
      });
    }

    function handleHistoryNavigation() {
      const hadSectionHash = Boolean(parseHashSection(window.location.hash));
      const hadRedirectParam = Boolean(parseRedirectParam(window.location.search));
      const targetSection = resolveLocationSection();
      if (canUsePathRouting() && (hadSectionHash || hadRedirectParam)) {
        replaceHistoryState(targetSection);
      }
      if ((targetSection && currentView === 'section' && currentSection === targetSection) ||
          (!targetSection && currentView === 'home')) {
        return;
      }
      snapToTarget(targetSection, false);
    }

    window.addEventListener('popstate', handleHistoryNavigation);
    window.addEventListener('hashchange', handleHistoryNavigation);

    document.addEventListener('keydown', function (event) {
      if (isLightboxOpen()) {
        return;
      }
      const tag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
      const isEditable = tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(event.target && event.target.isContentEditable);

      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (isEditable) {
          return;
        }
        let idx = -1;
        if (event.key >= '1' && event.key <= '4') {
          idx = Number(event.key) - 1;
        } else if (event.code === 'Digit1' || event.code === 'Digit2' || event.code === 'Digit3' || event.code === 'Digit4') {
          idx = Number(event.code.charAt(5)) - 1;
        }
        if (idx !== -1) {
          const section = VALID_SECTIONS[idx];
          if (section) {
            event.preventDefault();
            navigateToSection(section, { fromKeyboard: true });
          }
        }
        return;
      }

      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }

      if (event.key === 'Escape') {
        if (mobileMenuOpen) {
          event.preventDefault();
          setMobileMenuOpen(false, true);
          return;
        }
        if (currentView === 'section') {
          event.preventDefault();
          navigateHome();
          return;
        }
        return;
      }

    });

    if (mobileMenu) {
      mobileMenu.inert = true;
    }

    if (initialSection) {
      replaceHistoryState(initialSection);
      snapToTarget(initialSection, true);
    } else {
      if (parseRedirectParam(window.location.search) || (canUsePathRouting() && window.location.pathname !== '/')) {
        replaceHistoryState('');
      }
      updateNavActiveState();
      document.body.setAttribute('data-last-nav-mode', 'instant');
      document.body.setAttribute('data-last-swipe-dir', 'none');
      document.body.setAttribute('data-last-swipe-style', 'none');
    }
  }


  document.addEventListener('DOMContentLoaded', function () {
    const initialSection = resolveLocationSection();
    if (initialSection) {
      document.body.classList.add('is-instant-switch');
      document.body.setAttribute('data-view', 'section');
    }
    dotController = initBackgroundCanvas(Boolean(initialSection));
    initNavigation(initialSection);
  });
})();
