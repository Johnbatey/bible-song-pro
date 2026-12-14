// Measured auto-fit for the display, ported from the desktop studio's program
// surface. Scripture is fitted to its box on both axes in full screen and in the
// lower third: the configured size is the starting point, and only the scale the
// content actually needs is taken off it.
//
// The studio measures the real text nodes and searches for the largest scale
// that still fits instead of trusting a line count, which is what keeps a long
// verse, a long word and a dual-version passage inside the frame. The winning
// size is left on the element it measured.
//
// The configured size the panel sends is the only base this file ever uses. Its
// own fitted size is written back as a px value, and that value must never be
// mistaken for a new configured size: doing so shrank the text a little on every
// frame until it disappeared.
(function (root) {
  'use strict';

  /* The studio's floor: text is never fitted below this, so a pathological
     passage stops shrinking at an unreadable size rather than vanishing. */
  const MIN_FIT_PX = 6;
  /* Same search tolerance as fitScaleForVerse: 0.2% of the configured size. */
  const TOLERANCE = 0.002;
  /* Sub-pixel slack so a rounded fraction of a pixel is not called overflow. */
  const EPSILON_PX = 0.5;

  let element = null;
  let basePx = 0;
  let appliedInline = '';
  let writing = false;
  let scale = 1;
  let scheduled = 0;
  let observers = [];

  function container() {
    return document.getElementById('display-container');
  }

  /* The surface mode is read off its container: the display sets the classes
     there (elements.cont.className = `mode-${mode} …`). A word-study card is laid
     out by its own theme rather than by a single verse size, so it is left alone. */
  function mode() {
    const box = container();
    const classes = box ? String(box.className || '') : '';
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

  function apply(next) {
    if (!element || !(basePx > 0)) return;
    writing = true;
    try {
      element.style.fontSize = `${basePx * next}px`;
    } finally {
      writing = false;
    }
    appliedInline = String(element.style.fontSize || '');
    scale = next;
    element.dataset.bspFitBase = String(Math.round(basePx * 100) / 100);
    element.dataset.bspFitApplied = String(Math.round(basePx * next * 100) / 100);
  }

  /* Content extent from layout offsets rather than getBoundingClientRect: the
     surface carries translate/scale transitions, and offsets are the layout that
     the fit actually has to satisfy. A centred column overflows on both sides,
     so both edges are checked. */
  function overflow() {
    const cs = getComputedStyle(element);
    const padTop = parseFloat(cs.paddingTop) || 0;
    const padBottom = parseFloat(cs.paddingBottom) || 0;
    const padLeft = parseFloat(cs.paddingLeft) || 0;
    const padRight = parseFloat(cs.paddingRight) || 0;
    const boxWidth = element.clientWidth;
    const boxHeight = element.clientHeight;

    let top = Infinity;
    let bottom = -Infinity;
    let left = Infinity;
    let right = -Infinity;

    for (const child of element.children) {
      const h = child.offsetHeight;
      const w = child.offsetWidth;
      if (!h && !w) continue;
      const childTop = child.offsetTop;
      const childLeft = child.offsetLeft;
      if (childTop < top) top = childTop;
      if (childTop + h > bottom) bottom = childTop + h;
      if (childLeft < left) left = childLeft;
      if (childLeft + w > right) right = childLeft + w;
    }

    if (top === Infinity) return { x: 0, y: 0 };
    return {
      x: Math.max(0, padLeft - left, right - (boxWidth - padRight)),
      y: Math.max(0, padTop - top, bottom - (boxHeight - padBottom))
    };
  }

  function fits() {
    const over = overflow();
    return over.x <= EPSILON_PX && over.y <= EPSILON_PX;
  }

  /* The verse carries a font-size transition (it is what makes a theme change
     ease in), and a transition returns its old size to getComputedStyle until it
     finishes. Every candidate would then be measured against the previous one and
     the search would chase its own tail, so transitions are switched off for the
     duration of the search and the fitted size lands in one frame. */
  function withoutTransitions(run) {
    const guard = document.createElement('style');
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

  /* The studio's search: measure at the configured size first (a lower third is
     only as tall as its text once the text is at its fullest), then binary-search
     the largest scale that fits, keeping the size that was measured on the nodes. */
  function fitNow() {
    if (!measurable()) return scale;
    if (mode() === 'custom') return scale;
    captureBase();
    if (!(basePx > 0)) return scale;

    return withoutTransitions(() => {
      apply(1);
      if (fits()) return 1;

      const floor = Math.min(1, MIN_FIT_PX / basePx);
      let low = floor;
      apply(low);
      if (!fits()) {
        apply(floor);
        return floor;
      }

      let high = 1;
      while (high - low > TOLERANCE) {
        const middle = (low + high) / 2;
        apply(middle);
        if (fits()) low = middle;
        else high = middle;
      }

      const best = Math.floor(low * 1000) / 1000;
      apply(best);
      return best;
    });
  }

  function scheduleFit() {
    if (scheduled) return;
    scheduled = root.requestAnimationFrame(() => {
      scheduled = 0;
      fitNow();
    });
  }

  function bind() {
    element = document.getElementById('text-container');
    if (!element) return false;
    basePx = 0;
    appliedInline = '';
    writing = false;
    scale = 1;
    captureBase();

    /* Text arrives with a scene change, either as new nodes or as new words in
       the same node. */
    const contentObserver = new MutationObserver(() => {
      appliedInline = '';
      captureBase();
      scheduleFit();
    });
    contentObserver.observe(element, { childList: true, characterData: true, subtree: true });

    /* The configured size is written onto the element by the panel. */
    const styleObserver = new MutationObserver(() => {
      if (writing) return;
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
      fitted: element ? Number(element.dataset.bspFitApplied) || 0 : 0
    }]
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
