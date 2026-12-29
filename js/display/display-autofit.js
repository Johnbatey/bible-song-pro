// Measured auto-fit for the display. Scripture is fitted to its box on both axes
// in full screen and in the lower third: the configured size is the starting
// point, and only the scale the content actually needs is taken off it.
//
// The real text nodes are measured and the largest scale that still fits is
// searched for, instead of trusting a line count, which is what keeps a long
// verse, a long word and a dual-version passage inside the frame. The winning
// size is left on the element it measured.
//
// The configured size the panel sends is the only base this file ever uses. Its
// own fitted size is written back as a px value, and that value must never be
// mistaken for a new configured size: doing so shrank the text a little on every
// frame until it disappeared.
(function (root) {
  'use strict';

  /* The floor: text is never fitted below this, so a pathological
     passage stops shrinking at an unreadable size rather than vanishing. */
  const MIN_FIT_PX = 6;
  /* The search stops inside 2% of the configured size: a difference no one can
     see on screen, and half the measures of a tighter one. */
  const TOLERANCE = 0.02;
  /* Sub-pixel slack so a rounded fraction of a pixel is not called overflow. */
  const EPSILON_PX = 0.5;

  let element = null;
  let basePx = 0;
  let appliedInline = '';
  let writing = false;
  let scale = 1;
  let fitTimer = 0;
  let retryTimer = 0;
  let retryCount = 0;
  let observers = [];

  /* The reference lines scale with the verse, not just the verse:
     their font sizes are set on the nodes themselves, so fitting only the
     container would leave a long passage's reference at full size and the
     measurement would call the frame full while the label still overflows. */
  let refNodes = [];
  let refBasePx = [];

  function container() {
    return document.getElementById('display-container');
  }

  /* The surface mode is read off its container: the display sets the classes
     there (elements.cont.className = `mode-${mode} …`). A word-study card is laid
     out by its own theme rather than by a single verse size, so it is left alone. */
  function mode() {
    const box = container();
    const classes = box ? String(box.className || '') : '';
    if (classes.indexOf('word-study-mode') !== -1) return 'word-study';
    if (classes.indexOf('mode-lt') !== -1) return 'lt';
    if (classes.indexOf('mode-custom') !== -1) return 'custom';
    return 'full';
  }

  /* An element that is not laid out yet (display: none, zero height) has nothing
     to measure against; leaving it alone is what keeps a verse from being shrunk
     to the floor and left there. */
  function measurable() {
    return !!element && element.clientWidth > 0 && element.clientHeight > 0;
  }

  /* The sizes the panel wrote are the only source of a base: the value this file
     wrote itself is recorded exactly, so re-reading it never becomes a new base. */
  function captureBase() {
    if (!element || writing) return;
    const inline = String(element.style.fontSize || '');
    if (inline && inline === appliedInline) return;
    const px = parseFloat(getComputedStyle(element).fontSize);
    if (px > 0) basePx = px;
  }

  function collectRefs() {
    refNodes = element ? Array.from(element.querySelectorAll('[data-bsp-ref]')) : [];
    refBasePx = refNodes.map((node) => parseFloat(getComputedStyle(node).fontSize) || 0);
  }

  function apply(next) {
    if (!element || !(basePx > 0)) return;
    writing = true;
    try {
      element.style.fontSize = `${basePx * next}px`;
      for (let i = 0; i < refNodes.length; i++) {
        const base = refBasePx[i];
        if (base > 0) refNodes[i].style.fontSize = `${base * next}px`;
      }
    } finally {
      writing = false;
    }
    appliedInline = String(element.style.fontSize || '');
    scale = next;
    element.dataset.bspFitBase = String(Math.round(basePx * 100) / 100);
    element.dataset.bspFitApplied = String(Math.round(basePx * next * 100) / 100);
  }

  /* The scroll box of the inner wrapper, measured against the frame's content
     box, rather than the frame's own scroll box. Overflow a descendant paints
     outside its parent counts — exactly what a pane of two translations produces
     when its reference label is wider than its share of the frame. A clipping
     frame's own scroll box reports none of it. */
  function inner() {
    return element ? element.querySelector('.text-anim-content') : null;
  }

  /* The carousel column is deliberately taller than the frame: only the active
     row has to fit vertically, while every row has to fit horizontally. These
     helpers let the same search measure that instead of the whole column. */
  function carouselRoot() {
    return element ? element.querySelector('.carousel-content') : null;
  }

  function carouselRows() {
    const root = carouselRoot();
    return root ? Array.from(root.querySelectorAll('.carousel-row')) : [];
  }

  function carouselActiveRow() {
    const rows = carouselRows();
    return rows.find((row) => row.classList.contains('is-active')) || rows[0] || null;
  }

  function isCarousel() {
    return !!carouselRoot();
  }

  function overflow() {
    if (!element) return { x: 0, y: 0 };
    const styles = getComputedStyle(element);
    const padX = (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
    const padY = (parseFloat(styles.paddingTop) || 0) + (parseFloat(styles.paddingBottom) || 0);
    const boxWidth = element.clientWidth - padX;
    const boxHeight = element.clientHeight - padY;
    if (!(boxWidth > 0) || !(boxHeight > 0)) return { x: 0, y: 0 };
    if (isCarousel()) {
      const rows = carouselRows();
      if (!rows.length) return { x: 0, y: 0 };
      let maxRowWidth = 0;
      rows.forEach((row) => { maxRowWidth = Math.max(maxRowWidth, row.scrollWidth); });
      const active = carouselActiveRow();
      const activeHeight = active ? active.offsetHeight : 0;
      return {
        x: Math.max(0, maxRowWidth - boxWidth),
        y: Math.max(0, activeHeight - boxHeight)
      };
    }
    const target = inner() || element;
    return {
      x: Math.max(0, target.scrollWidth - boxWidth),
      y: Math.max(0, target.scrollHeight - boxHeight)
    };
  }

  function fits() {
    const over = overflow();
    return over.x <= EPSILON_PX && over.y <= EPSILON_PX;
  }

  /* The box and the painted text of any host, used by the guarantees below:
     the frame the text is actually in is measured, not assumed. */
  function contentOf(host) {
    return host ? (host.querySelector('.text-anim-content') || host) : null;
  }

  function contentBox(host) {
    const styles = getComputedStyle(host);
    const padX = (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
    const padY = (parseFloat(styles.paddingTop) || 0) + (parseFloat(styles.paddingBottom) || 0);
    return { w: host.clientWidth - padX, h: host.clientHeight - padY };
  }

  function contentOverflows(host, content) {
    if (!host || !content) return false;
    const box = contentBox(host);
    if (!(box.w > 0) || !(box.h > 0)) return false;
    return content.scrollWidth - box.w > EPSILON_PX || content.scrollHeight - box.h > EPSILON_PX;
  }

  /* The last resort, and the one that keeps a passage whole: when the frame
     cannot take the text at any size the fit is allowed to use, the content is
     scaled rather than quietly sliced by the frame's own clipping. */
  function scaleContentToFit(host, content) {
    if (!host || !content) return 1;
    const box = contentBox(host);
    if (!(box.w > 0) || !(box.h > 0)) return 1;
    let needed;
    if (isCarousel()) {
      const rows = carouselRows();
      if (!rows.length) return 1;
      let maxRowWidth = 0;
      rows.forEach((row) => { maxRowWidth = Math.max(maxRowWidth, row.scrollWidth); });
      const active = carouselActiveRow();
      const activeHeight = active ? active.offsetHeight : 0;
      needed = Math.min(1, box.w / Math.max(1, maxRowWidth), box.h / Math.max(1, activeHeight));
    } else {
      needed = Math.min(1, box.w / Math.max(1, content.scrollWidth), box.h / Math.max(1, content.scrollHeight));
    }
    const rounded = Math.floor(needed * 1000) / 1000;
    if (!(rounded > 0)) return 1;
    content.style.transformOrigin = 'center center';
    content.style.transform = `scale(${rounded})`;
    host.dataset.bspFitScaled = String(rounded);
    return rounded;
  }

  function clearContentScale(host, content) {
    if (!host) return;
    if (host.dataset.bspFitScaled) delete host.dataset.bspFitScaled;
    if (content && content.style.transform) content.style.transform = '';
  }

  /* Where the frame's content box is, and where the painted text actually lands.
     The measurement above works on scroll boxes; this works on the glyphs' own
     line rects, so text that reaches past the padding the settings ask for is
     caught even when no scroll box admits to it. */
  function paintedBounds(host, content) {
    if (!host || !content) return null;
    const box = contentBox(host);
    if (!(box.w > 0) || !(box.h > 0)) return null;
    if (isCarousel()) {
      const active = carouselActiveRow();
      const viewport = element ? element.querySelector('.carousel-viewport') : null;
      if (!active || !viewport) return null;
      const hostRect = host.getBoundingClientRect();
      const styles = getComputedStyle(host);
      const contentLeft = hostRect.left + (parseFloat(styles.paddingLeft) || 0);
      const contentTop = hostRect.top + (parseFloat(styles.paddingTop) || 0);
      const viewportRect = viewport.getBoundingClientRect();
      const rowRect = active.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(active);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
      if (!rects.length) return null;
      let minL = Infinity, maxR = -Infinity, minT = Infinity, maxB = -Infinity;
      for (const r of rects) {
        if (r.left < minL) minL = r.left;
        if (r.right > maxR) maxR = r.right;
        if (r.top < minT) minT = r.top;
        if (r.bottom > maxB) maxB = r.bottom;
      }
      /* The active row is centred in the viewport at rest, whatever the track
         is doing mid-slide, so measure where it will sit rather than where it
         happens to be while the fit runs. */
      const centeredRowTop = viewportRect.top + viewportRect.height / 2 - rowRect.height / 2;
      const centeredRowLeft = viewportRect.left + (viewportRect.width - rowRect.width) / 2;
      const paintedLeft = centeredRowLeft + (minL - rowRect.left);
      const paintedRight = centeredRowLeft + (maxR - rowRect.left);
      const paintedTop = centeredRowTop + (minT - rowRect.top);
      const paintedBottom = centeredRowTop + (maxB - rowRect.top);
      return {
        w: box.w,
        h: box.h,
        overLeft: contentLeft - paintedLeft,
        overRight: paintedRight - (contentLeft + box.w),
        overTop: contentTop - paintedTop,
        overBottom: paintedBottom - (contentTop + box.h),
        paintedW: paintedRight - paintedLeft,
        paintedH: paintedBottom - paintedTop
      };
    }
    const range = document.createRange();
    range.selectNodeContents(content);
    const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
    if (!rects.length) return null;
    const hostRect = host.getBoundingClientRect();
    const styles = getComputedStyle(host);
    const left = hostRect.left + (parseFloat(styles.paddingLeft) || 0);
    const top = hostRect.top + (parseFloat(styles.paddingTop) || 0);
    let minL = Infinity, maxR = -Infinity, minT = Infinity, maxB = -Infinity;
    for (const r of rects) {
      if (r.left < minL) minL = r.left;
      if (r.right > maxR) maxR = r.right;
      if (r.top < minT) minT = r.top;
      if (r.bottom > maxB) maxB = r.bottom;
    }
    return {
      w: box.w,
      h: box.h,
      overLeft: left - minL,
      overRight: maxR - (left + box.w),
      overTop: top - minT,
      overBottom: maxB - (top + box.h),
      paintedW: maxR - minL,
      paintedH: maxB - minT
    };
  }

  function crossesInset(host, content) {
    const bounds = paintedBounds(host, content);
    if (!bounds) return false;
    return bounds.overLeft > EPSILON_PX || bounds.overRight > EPSILON_PX
      || bounds.overTop > EPSILON_PX || bounds.overBottom > EPSILON_PX;
  }

  /* The belt over the measurement's braces: whatever the fit decided, if the
     glyphs still cross the content box on either axis the content is scaled
     until they do not. Costs nothing when nothing is wrong. */
  function clampPaintedToInset(host, content) {
    const bounds = paintedBounds(host, content);
    if (!bounds) return 1;
    const crossing = bounds.overLeft > EPSILON_PX || bounds.overRight > EPSILON_PX
      || bounds.overTop > EPSILON_PX || bounds.overBottom > EPSILON_PX;
    if (!crossing) return 1;
    const needed = Math.min(
      1,
      bounds.w / Math.max(1, bounds.paintedW + Math.max(0, bounds.overLeft) + Math.max(0, bounds.overRight)),
      bounds.h / Math.max(1, bounds.paintedH + Math.max(0, bounds.overTop) + Math.max(0, bounds.overBottom))
    );
    const rounded = Math.floor(needed * 1000) / 1000;
    if (!(rounded > 0) || rounded >= 1) return 1;
    content.style.transformOrigin = 'center center';
    content.style.transform = `scale(${rounded})`;
    host.dataset.bspFitScaled = String(rounded);
    return rounded;
  }

  /* A designer style lays the verse out in its own bar, which the standard fit
     never measured: it returned early and the verse kept being clipped by the
     bar's own overflow. The bar is the frame the text is in, so it is the one
     that has to fit. */
  function customHost() {
    const ids = ['custom-lt-main-bar', 'custom-lt-main-text'];
    for (let i = 0; i < ids.length; i++) {
      const host = document.getElementById(ids[i]);
      if (host && host.clientHeight > 0 && host.clientWidth > 0 && String(host.textContent || '').trim()) return host;
    }
    return null;
  }

  let customSignature = '';

  function fitCustomHost() {
    const host = customHost();
    if (!host) return scale;
    const content = contentOf(host);
    const signature = [host.clientWidth, host.clientHeight, String(host.textContent || '').length].join('|');
    if (signature === customSignature && !contentOverflows(host, content)) return scale;
    clearContentScale(host, content);
    if (contentOverflows(host, content)) scaleContentToFit(host, content);
    clampPaintedToInset(host, content);
    customSignature = signature;
    return scale;
  }

  /* A frame written before the surface has a size (a dock that is still being
     laid out, a source OBS has not sized yet) measures 0x0 and used to be left
     alone for good. Timers keep running where animation frames do not, so the
     fit is retried on one until the frame can be measured. */
  function retryFit() {
    if (retryTimer || retryCount >= 60) return;
    retryTimer = root.setTimeout(() => {
      retryTimer = 0;
      retryCount += 1;
      fitNow();
    }, 120);
  }

  /* The verse carries a font-size transition (it is what makes a theme change
     ease in), and a transition returns its old size to getComputedStyle until it
     finishes. Every candidate would then be measured against the previous one and
     the search would chase its own tail, so transitions are switched off for the
     duration of the search and the fitted size lands in one frame. */
  function withoutTransitions(run) {
    const guard = document.createElement('style');
    /* The carousel's slide is a Web Animations API animation on transform and
       opacity, so this guard (which only stops CSS transitions and CSS
       animations) does not touch it. */
    guard.textContent = '*, *::before, *::after { transition: none !important; animation-duration: 0s !important; }';
    document.head.appendChild(guard);
    void element.offsetHeight;
    try {
      return run();
    } finally {
      guard.remove();
      void element.offsetHeight;
    }
  }

  /* The search: measure at the configured size first (a lower third is
     only as tall as its text once the text is at its fullest), then binary-search
     the largest scale that fits, keeping the size that was measured on the nodes. */
  /* What a fit depends on. A fit writes style attributes onto the very element
     whose observer schedules the next fit, and a timer now delivers that
     schedule even in a window that is not being composited - so a fit that
     keeps finding the same frame must cost nothing at all rather than measure
     again. */
  let fittedSignature = '';

  function textHash(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function frameSignature() {
    if (!element) return '';
    const text = String(element.textContent || '');
    const styles = getComputedStyle(element);
    let carouselSig = '';
    if (isCarousel()) {
      const rows = carouselRows();
      const activeIndex = rows.findIndex((row) => row.classList.contains('is-active'));
      const activeRow = rows[activeIndex] || null;
      const activeText = activeRow ? String(activeRow.textContent || '') : '';
      let maxRowWidth = 0;
      rows.forEach((row) => { maxRowWidth = Math.max(maxRowWidth, row.scrollWidth); });
      carouselSig = `|c:${rows.length}:${activeIndex}:${textHash(activeText)}:${activeRow ? activeRow.offsetHeight : 0}:${maxRowWidth}`;
    }
    return [
      mode(),
      element.clientWidth,
      element.clientHeight,
      Math.round((basePx || 0) * 100) / 100,
      Math.round((parseFloat(styles.paddingLeft) || 0) * 10) / 10,
      Math.round((parseFloat(styles.paddingTop) || 0) * 10) / 10,
      text.length,
      textHash(text),
      carouselSig
    ].join('|');
  }

  function fitNow() {
    if (mode() === 'word-study') return scale;
    if (mode() === 'custom') return fitCustomHost();
    if (!measurable()) {
      retryFit();
      return scale;
    }
    retryCount = 0;
    captureBase();
    if (!(basePx > 0)) return scale;

    const signature = frameSignature();
    if (signature === fittedSignature) {
      /* A web font landing changes row heights without changing the text or
         the frame, so the carousel still needs its track re-centred. */
      if (typeof root.bspCarouselReflow === 'function') root.bspCarouselReflow();
      /* The lower third resets the text to its configured size before it
         measures its band, and that reset is not a new frame: the fit that
         already ran for this frame still stands, so put its size back rather
         than leaving the text at the configured size, overflowing the card. */
      if (basePx > 0 && Math.abs(scale - 1) > 0.0005) {
        const current = parseFloat(getComputedStyle(element).fontSize) || 0;
        if (Math.abs(current - basePx * scale) > 0.05) apply(scale);
      }
      return scale;
    }

    const result = withoutTransitions(() => {
      apply(1);
      /* Read the reference bases at the configured size, before any candidate
         has been written onto them. */
      collectRefs();
      if (fits()) {
        fittedSignature = frameSignature();
        return 1;
      }

      const floor = Math.min(1, MIN_FIT_PX / basePx);

      /* One measurement of the passage at the configured size is enough to aim
         the search: text height grows roughly with the square of the scale
         (smaller type both shortens the lines and fits more of them on each),
         so the square root of the frame's share of that height lands within a
         few percent of the answer. Two measures here instead of eleven. */
      const innerEl0 = inner();
      const styles0 = getComputedStyle(element);
      const padY0 = (parseFloat(styles0.paddingTop) || 0) + (parseFloat(styles0.paddingBottom) || 0);
      const boxH0 = element.clientHeight - padY0;
      const activeRow0 = isCarousel() ? carouselActiveRow() : null;
      const contentH0 = activeRow0 ? activeRow0.offsetHeight : (innerEl0 ? innerEl0.scrollHeight : 0);
      let seed = boxH0 > 0 && contentH0 > 0 ? Math.sqrt(boxH0 / contentH0) : 1;
      seed = Math.max(floor, Math.min(1, Math.round(seed * 1000) / 1000));

      apply(seed);
      let low = floor;
      let high = 1;
      if (fits()) {
        low = seed;
      } else {
        high = seed;
      }

      while (high - low > TOLERANCE) {
        const middle = Math.round(((low + high) / 2) * 1000) / 1000;
        if (middle === low || middle === high) break;
        apply(middle);
        if (fits()) low = middle;
        else high = middle;
      }

      let best = Math.floor(low * 1000) / 1000;
      apply(best);

      /* A candidate that was measured as fitting can still overflow once it is
         the resting size: a rounding of a fractional pixel, a web font that
         lands a moment later, a reference that grew on its own. The size left on
         the element is therefore verified and walked down until the content
         really fits, and if the floor still does not fit, the passage is scaled
         whole instead of being clipped by the frame. */
      for (let step = 0; step < 16 && !fits(); step += 1) {
        const next = Math.max(floor, Math.round(best * 0.97 * 1000) / 1000);
        if (next === best) break;
        best = next;
        apply(best);
      }

      /* A walk that ran out of steps is not the same as a frame that cannot
         take the text: finish it in the bracket between the floor and the size
         that failed, and only scale when the floor itself does not fit. */
      if (!fits() && best > floor + 0.0005) {
        let lo = floor;
        let hi = best;
        for (let i = 0; i < 6 && hi - lo > TOLERANCE; i += 1) {
          const middle = Math.round(((lo + hi) / 2) * 1000) / 1000;
          if (middle <= lo || middle >= hi) break;
          apply(middle);
          if (fits()) lo = middle;
          else hi = middle;
        }
        best = Math.floor(lo * 1000) / 1000;
        apply(best);
      }

      const innerEl = inner();
      /* Only the content is ever scaled, and only when it is there: scaling the
         frame itself would move the padding with it, and a frame measured before
         the display had written its content must not leave a scale behind. */
      if (innerEl) {
        if (isCarousel()) {
          clearContentScale(element, innerEl);
          /* Belt and braces: the glyphs themselves must sit inside the inset. */
          clampPaintedToInset(element, innerEl);
          if (!fits() && best <= floor + 0.0005) scaleContentToFit(element, innerEl);
        } else {
          if (!fits() && best <= floor + 0.0005) scaleContentToFit(element, innerEl);
          else clearContentScale(element, innerEl);
          /* Belt and braces: the glyphs themselves must sit inside the inset. */
          clampPaintedToInset(element, innerEl);
        }
      }
      fittedSignature = frameSignature();

      return best;
    });
    /* The carousel's track is positioned from the row heights the fit has just
       settled on, so it is re-centred after every fit rather than before it. */
    if (typeof root.bspCarouselReflow === 'function') root.bspCarouselReflow();
    return result;
  }

  /* Every change that can move the text schedules a fit, and a typed-on verse
     writes its words one at a time: scheduling each of those separately fitted
     the same passage dozens of times for a single projection. The scheduler is
     therefore a debounce - the fit runs once, a moment after the last change -
     and it runs on a timer rather than an animation frame, because a window
     that is not being composited (an OBS source that is not on the program
     scene) stops frames but keeps timers. The display's own frame path still
     calls fitNow directly, so the first paint is fitted before it happens. */
  const DEBOUNCE_MS = 120;

  function scheduleFit() {
    if (fitTimer) root.clearTimeout(fitTimer);
    fitTimer = root.setTimeout(() => {
      fitTimer = 0;
      fitNow();
    }, DEBOUNCE_MS);
  }

  function bind() {
    element = document.getElementById('text-container');
    if (!element) return false;
    /* A scale left on the content by an earlier frame is state the fit did not
       just choose; it must not survive into this one. */
    if (element.dataset.bspFitScaled) delete element.dataset.bspFitScaled;
    const staleContent = element.querySelector('.text-anim-content');
    if (staleContent && staleContent.style.transform) staleContent.style.transform = '';
    basePx = 0;
    appliedInline = '';
    writing = false;
    scale = 1;
    captureBase();
    collectRefs();

    /* Text arrives with a scene change, either as new nodes or as new words in
       the same node. */
    const contentObserver = new MutationObserver(() => {
      captureBase();
      scheduleFit();
    });
    contentObserver.observe(element, { childList: true, characterData: true, subtree: true });

    /* The configured size is written onto the element by the panel. The fit
       writes onto the same attribute, and the observer runs after `writing` has
       been reset, so the fitted value has to be recognised by its own string or
       every fit would schedule the next one. */
    const styleObserver = new MutationObserver(() => {
      if (writing) return;
      if (String(element.style.fontSize || '') === appliedInline) return;
      captureBase();
      scheduleFit();
    });
    styleObserver.observe(element, { attributes: true, attributeFilter: ['style'] });

    /* A mode switch rewrites the container's classes, and the frame changes when
       the window is resized or the surface is shown again after its tab slept. */
    const surfaceObserver = new MutationObserver(() => scheduleFit());
    const surface = container();
    if (surface) surfaceObserver.observe(surface, { attributes: true, attributeFilter: ['class'] });

    observers = [contentObserver, styleObserver, surfaceObserver];

    if (typeof ResizeObserver === 'function') {
      const sizeObserver = new ResizeObserver(() => {
        captureBase();
        scheduleFit();
      });
      sizeObserver.observe(element);
      if (surface) sizeObserver.observe(surface);
      observers.push(sizeObserver);
    }

    root.addEventListener('resize', scheduleFit);
    /* Web fonts land after the first paint and change every metric in the frame. */
    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(() => scheduleFit()).catch(() => {});
    }
    if (document.fonts && typeof document.fonts.addEventListener === 'function') {
      document.fonts.addEventListener('loadingdone', () => scheduleFit());
    }
    scheduleFit();
    return true;
  }

  function init() {
    if (!bind()) {
      /* The display builds its nodes early, but never assume it: retry once the
         document has parsed. */
      document.addEventListener('DOMContentLoaded', () => { bind(); }, { once: true });
      return;
    }
  }

  root.bspDisplayAutoFit = {
    refit: scheduleFit,
    /* Called by the display right after it writes a frame, so the fitted size is
       in place before that frame is painted. */
    refitNow: fitNow,
    /* The lower third is only as tall as its text, and that band is measured
       from the text at the size the operator configured. Reading it from a
       fitted size instead would shrink the band, which would shrink the type
       into it, which would shrink the band again — frame after frame, until
       the verse disappeared. */
    sizeAtBase: () => {
      if (!element) return;
      /* Read the size the panel has just written before overwriting it: the
         inline value is the only record of the configured size, and resetting
         to the previous base first would throw the new one away. */
      captureBase();
      if (basePx > 0) apply(1);
      /* The text is back at its configured size, so the frame the last fit
         settled is no longer the frame on screen: the next fit must run. */
      fittedSignature = '';
    },
    /* The lower third measures its band from the text, and the verse carries a
       font-size transition: measured mid-flight the band comes out the size of
       whatever size the text happened to be passing through. The display takes
       the same guard the fit uses. */
    measureWithoutTransitions: (run) => withoutTransitions(run),
    // What the operator can inspect in the display's own debug overlay.
    state: () => [{
      mode: mode(),
      base: Math.round(basePx || 0),
      scale: Math.round(scale * 1000) / 1000,
      fitted: element ? Number(element.dataset.bspFitApplied) || 0 : 0,
      scaled: element && element.dataset.bspFitScaled ? Number(element.dataset.bspFitScaled) : 1
    }]
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
