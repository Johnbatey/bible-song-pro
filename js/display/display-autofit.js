// Measured auto-fit for the display, matching the desktop studio's program
// surface: the verse shrinks until it fits the frame in both directions, down to
// a readable floor, instead of trusting a line count.
//
// It only adjusts the drawn size; the configured size the panel sends is kept as
// the starting point, so changing a theme still takes effect. Nothing here is
// measured against a hidden frame: a container with no size (an inactive tab, a
// hidden stage pane) is skipped until it is really on screen, which is the case
// a line count cannot see and that leaves a long verse too large.
(function (root) {
  'use strict';

  // The studio's readable floors, as a share of the configured size: 20px of a
  // 140px full-screen theme, 14px of an 80px lower third, never below 10px.
  const FLOOR_SHARE = { full: 0.15, lt: 0.18 };
  const MIN_PX = 10;
  const SEARCH_STEPS = 7;

  const frames = new Map();
  let scheduled = 0;

  function registeredFrames() {
    return [
      { element: document.getElementById('text-container'), mode: 'full' },
      { element: document.getElementById('custom-lt-main-bar'), mode: 'lt' }
    ].filter((entry) => !!entry.element);
  }

  /* An element that is not laid out yet (display: none, zero height) has nothing
     to measure against; leaving it alone is what keeps a verse from being shrunk
     to the floor and left there. */
  function measurable(element) {
    return !!element && element.offsetWidth > 0 && element.offsetHeight > 0;
  }

  function overflows(element) {
    return element.scrollWidth > element.clientWidth + 1
      || element.scrollHeight > element.clientHeight + 1;
  }

  /* The configured size is the panel's own, in pt for full screen and px for
     the lower third; our fitted size is written back as px and must never be
     mistaken for it. */
  function captureBase(entry) {
    const element = entry.element;
    const applied = element.dataset.bspFitApplied || '';
    const inline = String(element.style.fontSize || '');
    if (applied && inline === applied + 'px') return;
    const px = parseFloat(getComputedStyle(element).fontSize);
    if (px > 0) element.dataset.bspFitBase = String(px);
  }

  function fitFrame(entry) {
    const element = entry.element;
    if (!measurable(element)) return;
    captureBase(entry);
    const basePx = Number(element.dataset.bspFitBase) || parseFloat(getComputedStyle(element).fontSize) || 0;
    if (!basePx) return;

    const floor = Math.max(MIN_PX, basePx * (FLOOR_SHARE[entry.mode] || 0.16));
    let low = floor;
    let high = basePx;
    let best = 0;
    for (let step = 0; step < SEARCH_STEPS; step += 1) {
      const middle = (low + high) / 2;
      element.style.fontSize = middle + 'px';
      if (overflows(element)) {
        high = middle;
      } else {
        best = middle;
        low = middle;
      }
    }

    // The smallest size still had to shrink: it is as readable as it can be and
    // the passage is simply too long for the frame.
    const atFloor = best === 0 || overflows(element);
    const size = best > 0 ? best : floor;
    element.style.fontSize = size + 'px';
    element.dataset.bspFitApplied = String(Math.round(size * 100) / 100);
    element.dataset.bspFitFloor = atFloor ? '1' : '';
    element.dataset.bspFitBase = String(basePx);
  }

  function scheduleFit() {
    if (scheduled) return;
    scheduled = root.requestAnimationFrame(() => {
      scheduled = 0;
      frames.forEach((entry) => fitFrame(entry));
    });
  }

  function watch(entry) {
    const element = entry.element;
    // Text arrives with a scene change, either as new nodes or as new words in
    // the same node.
    const contentObserver = new MutationObserver(() => scheduleFit());
    contentObserver.observe(element, { childList: true, characterData: true, subtree: true });
    // The configured size is written onto the element by the panel.
    const styleObserver = new MutationObserver(() => {
      if (!measurable(element)) return;
      captureBase(entry);
      scheduleFit();
    });
    styleObserver.observe(element, { attributes: true, attributeFilter: ['style'] });
    // The frame changes with the window, a mode switch, or being shown again
    // after its tab was inactive.
    const sizeObserver = new ResizeObserver(() => scheduleFit());
    sizeObserver.observe(element);
    entry.observers = [contentObserver, styleObserver, sizeObserver];
  }

  function init() {
    registeredFrames().forEach((entry) => {
      if (frames.has(entry.element)) return;
      frames.set(entry.element, entry);
      watch(entry);
    });
    if (frames.size) {
      window.addEventListener('resize', scheduleFit);
      scheduleFit();
    }
  }

  root.bspDisplayAutoFit = {
    refit: scheduleFit,
    // What the operator can inspect in the display's own debug overlay.
    state: () => Array.from(frames.values()).map((entry) => ({
      mode: entry.mode,
      base: Number(entry.element.dataset.bspFitBase) || 0,
      fitted: Number(entry.element.dataset.bspFitApplied) || 0,
      atFloor: entry.element.dataset.bspFitFloor === '1'
    }))
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
