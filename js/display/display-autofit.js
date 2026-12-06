// Measured auto-fit for the display, matching the desktop studio's program
// surface: the verse shrinks until it fits the frame in both directions, down to
// a readable floor, instead of trusting a line count.
//
// The configured size the panel sends is the only starting point it ever uses.
// Its own fitted size is written back as a px value, and that value must never
// be mistaken for a new configured size: doing so shrank the text a little on
// every frame until it disappeared.
(function (root) {
  'use strict';

  // The studio's readable floors, as a share of the configured size: 20px of a
  // 140px full-screen theme, 14px of an 80px lower third. They are an indicator
  // only: a church may choose a size of its own, and nothing is left to overflow
  // because of a floor.
  const FLOOR_SHARE = { full: 0.15, lt: 0.18 };
  const ABSOLUTE_MIN_PX = 6;
  const SEARCH_STEPS = 8;

  const frames = new Map();
  let scheduled = 0;

  function registeredFrames() {
    // Only a full-screen verse is fitted. The studio's lower third keeps the size
    // that was chosen and grows its bar with the text (Auto Adjust Height), and
    // wrapping handles a long line, so shrinking it there was wrong: the bar was
    // shorter than one line at the chosen size, so it always "overflowed" and the
    // verse collapsed to an unreadable size.
    return [
      { element: document.getElementById('text-container'), mode: 'full' }
    ].filter((entry) => !!entry.element);
  }

  /* An element that is not laid out yet (display: none, zero height) has nothing
     to measure against; leaving it alone is what keeps a verse from being shrunk
     to the floor and left there. */
  function measurable(element) {
    return !!element && element.offsetWidth > 0 && element.offsetHeight > 0;
  }

  /* A lower third grows taller with its text (Auto Adjust Height), so only a
     line too wide for the frame is a reason to shrink there. Measuring its
     height as well always overflowed — the bar is shorter than one line at the
     chosen size — and the verse collapsed to the minimum. A full-screen verse
     has a fixed frame, so it must fit both directions. */
  function overflows(entry) {
    const element = entry.element;
    if (element.scrollWidth > element.clientWidth + 1) return true;
    if (entry.mode === 'lt') return false;
    return element.scrollHeight > element.clientHeight + 1;
  }

  /* The configured size is the panel's own, in pt for full screen and px for the
     lower third. Only it can become the base: the size written by this file is
     recorded exactly, and every write here is flagged while it happens. */
  function captureBase(entry) {
    const element = entry.element;
    if (entry.writing) return;
    const inline = String(element.style.fontSize || '');
    if (inline && inline === entry.appliedInline) return;
    const px = parseFloat(getComputedStyle(element).fontSize);
    if (px > 0) entry.basePx = px;
  }

  function writeSize(entry, px) {
    const element = entry.element;
    entry.writing = true;
    try {
      element.style.fontSize = px + 'px';
    } finally {
      entry.writing = false;
    }
    entry.appliedInline = String(element.style.fontSize || '');
    element.dataset.bspFitApplied = String(Math.round(px * 100) / 100);
  }

  /* The mode the display is in, read off its container: the script sets the
     classes there (elements.cont.className = `mode-${mode} …`). Only a
     full-screen verse is fitted — fitting the lower third, whose card is
     narrower than the frame, shrank every verse to the floor. */
  function displayMode() {
    const container = document.getElementById('display-container');
    const classes = container ? String(container.className || '') : '';
    if (classes.indexOf('mode-lt') !== -1) return 'lt';
    if (classes.indexOf('mode-custom') !== -1) return 'custom';
    return 'full';
  }

  function fitFrame(entry) {
    const element = entry.element;
    if (!measurable(element)) return;
    if (displayMode() !== entry.mode) return;

    const basePx = entry.basePx;
    if (!basePx) return;

    const frameKey = element.clientWidth + 'x' + element.clientHeight;
    const textKey = element.textContent || '';
    if (entry.lastFrameKey === frameKey && entry.lastTextKey === textKey && entry.lastBasePx === basePx) {
      // Nothing changed: fitting again could only re-measure its own result.
      return;
    }
    entry.lastFrameKey = frameKey;
    entry.lastTextKey = textKey;
    entry.lastBasePx = basePx;

    // The chosen size is a starting point, not a ceiling and not a floor: the text
    // comes down from it as far as it must, so nothing is ever left overflowing.
    const readableFloor = basePx * (FLOOR_SHARE[entry.mode] || 0.16);
    let low = Math.min(ABSOLUTE_MIN_PX, basePx);
    let high = basePx;
    let best = 0;
    for (let step = 0; step < SEARCH_STEPS; step += 1) {
      const middle = (low + high) / 2;
      writeSize(entry, middle);
      if (overflows(entry)) {
        high = middle;
      } else {
        best = middle;
        low = middle;
      }
    }

    const size = best > 0 ? best : low;
    writeSize(entry, size);
    // Under the size that is comfortable to read: shown for the operator, never a
    // reason to leave the verse overflowing the frame.
    element.dataset.bspFitFloor = (size < readableFloor) ? '1' : '';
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
    const contentObserver = new MutationObserver(() => {
      entry.appliedInline = '';
      scheduleFit();
    });
    contentObserver.observe(element, { childList: true, characterData: true, subtree: true });
    // The configured size is written onto the element by the panel.
    const styleObserver = new MutationObserver(() => {
      if (entry.writing) return;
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
      entry.basePx = 0;
      entry.appliedInline = '';
      entry.writing = false;
      captureBase(entry);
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
      base: Math.round(entry.basePx || 0),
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
