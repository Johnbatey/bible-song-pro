// Highlight text — the docked bar above the live display.
//
// One mode, two ways to paint: drag across the live display (the display reports
// a character range) or select text in the verse list and click a colour. Both
// end in the same place: the item's content gains a mark tag and the panel
// re-renders, so the list, the preview and the projected output agree.
(function (root) {
  'use strict';

  const MODE_MESSAGE = 'BSP_HIGHLIGHT_MODE';
  const STROKE_MESSAGE = 'BSP_HIGHLIGHT_STROKE';
  const DEFAULT_TOOL = 'hl';
  const DEFAULT_COLOR = '#FF9F43';
  const UNDO_LIMIT = 40;

  const PALETTE_KEY = 'bsp-highlight-palette-v1';
  const DEFAULT_PALETTE = ['#FFD166', '#5BC8D8', '#7BD88F', '#FF9F43', '#F0617D'];

  let active = false;
  let tool = DEFAULT_TOOL;
  let color = DEFAULT_COLOR;
  let palette = DEFAULT_PALETTE.slice();
  let customColor = '';
  let dragOrigin = null;
  let pendingSlot = 'custom';
  let lastRange = null;
  const undoStack = [];

  function loadPalette() {
    try {
      const saved = JSON.parse(localStorage.getItem(PALETTE_KEY) || 'null');
      if (saved && Array.isArray(saved.presets) && saved.presets.length === DEFAULT_PALETTE.length) {
        palette = saved.presets.map((c) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : ''));
      }
      if (saved && typeof saved.custom === 'string' && /^#[0-9a-fA-F]{6}$/.test(saved.custom)) {
        customColor = saved.custom;
      }
    } catch (e) {}
  }

  function savePalette() {
    try { localStorage.setItem(PALETTE_KEY, JSON.stringify({ presets: palette, custom: customColor })); } catch (e) {}
  }

  function swatchFor(slot) {
    return slot === 'custom'
      ? el('hl-custom')
      : document.querySelector(`.hl-swatch[data-slot="${slot}"]`);
  }

  /* One empty circle sits at the end: the colour picked from the picker fills
     it, and any colour can be dragged onto any circle to replace it. */
  function paintPalette() {
    palette.forEach((hex, index) => {
      const swatch = swatchFor(index);
      if (!swatch) return;
      const filled = !!hex;
      swatch.dataset.color = hex || '';
      if (filled) swatch.style.setProperty('--sw', hex);
      else swatch.style.removeProperty('--sw');
      swatch.title = filled ? hex.toUpperCase() : 'Empty — pick a colour or drop one here';
      swatch.setAttribute('aria-label', filled ? `Highlight colour ${hex.toUpperCase()}` : 'Empty highlight colour');
      swatch.classList.toggle('is-empty', !filled);
      swatch.setAttribute('aria-disabled', filled ? 'false' : 'true');
      swatch.classList.toggle('active', filled && hex.toLowerCase() === String(color).toLowerCase());
    });
    const custom = swatchFor('custom');
    if (custom) {
      custom.classList.toggle('is-empty', !customColor);
      custom.style.setProperty('--sw', customColor || 'transparent');
      custom.dataset.color = customColor || '';
      custom.classList.toggle('active', !!customColor && customColor.toLowerCase() === String(color).toLowerCase());
    }
  }

  const el = (id) => document.getElementById(id);

  function frame() {
    return el('program-display-frame');
  }

  function postMode() {
    const node = frame();
    if (!node || !node.contentWindow) return;
    try {
      node.contentWindow.postMessage({ type: MODE_MESSAGE, enabled: active, color, tool }, '*');
    } catch (e) {}
  }

  function paneVisible() {
    const pane = el('program-display-panel');
    if (!pane || !pane.getClientRects().length) return false;
    const rect = pane.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  /* In the OBS-isolated layout the Program Display pane is hidden, so the bar
     floats over the verse list instead of docking into a pane nobody can see. */
  function placeBar() {
    const bar = el('highlight-bar');
    if (!bar || !active) return;
    if (bar.parentElement !== document.body) document.body.appendChild(bar);
    bar.hidden = false;
    const showPane = paneVisible();
    bar.classList.add('hl-bar--floating');
    document.body.classList.toggle('hl-bar-floating', !showPane);
    const hint = el('hl-stage-hint');
    if (hint) hint.hidden = !showPane;
    const label = el('hl-bar-hint');
    if (label) label.hidden = showPane;
    const anchor = showPane
      ? (document.querySelector('.program-display-header') || el('program-display-panel'))
      : (el('lyric-buttons') || el('main'));
    const rect = anchor ? anchor.getBoundingClientRect() : { left: 12, top: 120, right: 540, bottom: 160 };
    const width = Math.max(300, Math.min((rect.width || 540) - 16, 620));
    const left = Math.max(8, Math.round(rect.left + 8));
    const top = showPane
      ? Math.round(rect.bottom + 4)
      : Math.round(Math.max(56, rect.top + 4));
    bar.style.left = left + 'px';
    bar.style.top = top + 'px';
    bar.style.width = Math.round(width) + 'px';
  }

  function currentPageIndex() {
    if (typeof isLive !== 'undefined' && isLive && typeof liveLineCursor === 'number') return liveLineCursor;
    return (typeof lineCursor === 'number') ? lineCursor : 0;
  }

  /* The output push serialises the whole payload, which takes long enough to
     stall the frame the stroke is drawn on. It waits until the stroke has
     landed, and a run of quick strokes only pushes once. */
  let pushTimer = null;

  function pushLiveSoon() {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      if (typeof isLive !== 'undefined' && isLive && typeof pushLiveUpdate === 'function') {
        pushLiveUpdate();
      } else if (typeof refreshEmbeddedProgramDisplay === 'function') {
        refreshEmbeddedProgramDisplay();
      }
    }, 380);
  }

  function refreshAfterChange() {
    if (typeof updateButtonView === 'function') updateButtonView({ preserveScroll: true });
    pushLiveSoon();
  }

  function pushUndo(snapshot) {
    undoStack.push(snapshot);
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    syncUndoButton();
  }

  function syncUndoButton() {
    const button = el('hl-undo');
    if (button) button.disabled = undoStack.length === 0;
  }

  function snapshotCurrent() {
    if (typeof currentItem === 'undefined' || !currentItem) return null;
    return { key: currentItem.id || currentItem.title || '', content: currentItem.content || '', text: currentItem.text || '' };
  }

  function itemKey() {
    if (typeof currentItem === 'undefined' || !currentItem) return '';
    return currentItem.id || currentItem.title || '';
  }

  /* Marks are re-created whenever the list re-renders, so the stroke is drawn
     on the marks that were not there before the render and on nothing else: a
     recolour leaves the mark alone, a style change redraws it. */
  function markKindOf(markEl) {
    if (markEl.classList.contains('jo-mark-ul')) return 'ul';
    if (markEl.classList.contains('jo-mark-box')) return 'box';
    return 'hl';
  }

  function markCounts(rootEl) {
    const counts = new Map();
    if (!rootEl || !rootEl.querySelectorAll) return counts;
    const pre = document.createRange();
    pre.selectNodeContents(rootEl);
    rootEl.querySelectorAll('.jo-mark').forEach((markEl) => {
      try { pre.setEndBefore(markEl); } catch (e) { return; }
      const signature = `${pre.toString().length}|${markKindOf(markEl)}`;
      counts.set(signature, (counts.get(signature) || 0) + 1);
    });
    return counts;
  }

  /* Only the decoration is animated: the band or the line is drawn along the
     text, and the box ring grows in place. The words never move or clip. */
  function drawStroke(markEl) {
    if (!markEl || typeof markEl.animate !== 'function') return;
    const timing = { duration: 700, easing: 'cubic-bezier(0.45, 0.05, 0.3, 1)' };
    if (markKindOf(markEl) === 'box') {
      const colour = (/(#[0-9a-fA-F]{6})/.exec(markEl.getAttribute('style') || '') || ['', '#ffffff'])[1];
      markEl.animate(
        [{ boxShadow: `inset 0 0 0 0 ${colour}` }, { boxShadow: `inset 0 0 0 2px ${colour}` }],
        timing
      );
      return;
    }
    const thickness = markKindOf(markEl) === 'ul' ? '2px' : '76%';
    markEl.animate(
      [{ backgroundSize: `0% ${thickness}` }, { backgroundSize: `100% ${thickness}` }],
      timing
    );
  }

  function drawNewMarks(before) {
    const listEl = document.getElementById('lyric-buttons');
    if (!listEl) return;
    const previous = before || new Map();
    const seen = new Map();
    const pre = document.createRange();
    pre.selectNodeContents(listEl);
    listEl.querySelectorAll('.jo-mark').forEach((markEl) => {
      try { pre.setEndBefore(markEl); } catch (e) { return; }
      const signature = `${pre.toString().length}|${markKindOf(markEl)}`;
      const index = (seen.get(signature) || 0) + 1;
      seen.set(signature, index);
      if (index <= (previous.get(signature) || 0)) return;
      drawStroke(markEl);
    });
  }

  function applyRange(start, end, pageIndexOverride) {
    if (typeof currentItem === 'undefined' || !currentItem) return false;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return false;
    if (typeof applyHighlightToCurrentPage !== 'function') return false;
    const before = snapshotCurrent();
    const marksBefore = markCounts(document.getElementById('lyric-buttons'));
    if (typeof setAnnotateMark === 'function') setAnnotateMark(tool, color);
    const targetPage = Number.isFinite(pageIndexOverride) ? pageIndexOverride : currentPageIndex();
    const applied = applyHighlightToCurrentPage('', color, targetPage, { start, end }, tool);
    if (!applied) return false;
    lastRange = { page: targetPage, start, end, at: Date.now() };
    if (before) pushUndo(before);
    refreshAfterChange();
    postMode();
    drawNewMarks(marksBefore);
    return true;
  }

  function undo() {
    const snapshot = undoStack.pop();
    syncUndoButton();
    if (!snapshot) return false;
    if (typeof currentItem === 'undefined' || !currentItem) return false;
    currentItem.content = snapshot.content;
    currentItem.text = snapshot.text || snapshot.content;
    currentItem.updatedAt = Date.now();
    if (typeof persistCurrentItem === 'function') persistCurrentItem();
    else {
      if (typeof persistBibleVersion === 'function' && typeof activeBibleVersion !== 'undefined' && activeBibleVersion && typeof getIsBibleItem === 'function' && getIsBibleItem(currentItem)) {
        persistBibleVersion(activeBibleVersion, { quiet: true }).catch(() => {});
      }
      if (typeof saveState === 'function') saveState();
      if (typeof saveToStorageDebounced === 'function') saveToStorageDebounced();
    }
    refreshAfterChange();
    postMode();
    return true;
  }

  function selectTool(next) {
    const previous = tool;
    tool = ['hl', 'ul', 'box'].includes(next) ? next : DEFAULT_TOOL;
    document.querySelectorAll('.hl-tool').forEach((button) => {
      const on = button.dataset.hlTool === tool;
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (typeof setAnnotateMark === 'function') setAnnotateMark(tool, color);
    postMode();
    if (previous === tool || !active) return;
    // Switching style updates whatever is selected: a live text selection
    // first, otherwise the mark you last painted. Marks painted earlier keep
    // their style, which is what lets a verse carry a mix of all three.
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && typeof applyHighlightFromSelection === 'function') {
      applyHighlightFromSelection(color);
      return;
    }
    if (lastRange) applyRange(lastRange.start, lastRange.end, lastRange.page);
  }

  function openPickerFor(slot) {
    const input = el('hl-custom-input');
    if (!input) return;
    pendingSlot = slot;
    input.value = (swatchFor(slot)?.dataset.color) || color || '#FF9F43';
    input.click();
  }

  function selectColor(next) {
    if (!next) return;
    color = String(next);
    const input = el('hl-custom-input');
    if (input && /^#[0-9a-fA-F]{6}$/.test(color)) input.value = color;
    if (typeof setAnnotateMark === 'function') setAnnotateMark(tool, color);
    paintPalette();
    postMode();
    if (!active) return;
    // Choosing a colour repaints the text you just marked, the same way a
    // style switch does, so a colour pick is visible without repainting.
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && typeof applyHighlightFromSelection === 'function') {
      applyHighlightFromSelection(color);
      return;
    }
    if (lastRange) {
      applyRange(lastRange.start, lastRange.end, lastRange.page);
    }
  }

  /* Picking a colour puts it in the empty circle as well as selecting it. */
  function pickCustom(next) {
    if (!/^#[0-9a-fA-F]{6}$/.test(String(next || ''))) return;
    const hex = String(next).toUpperCase();
    const slot = pendingSlot || 'custom';
    if (slot === 'custom') {
      customColor = hex;
    } else {
      const index = Number(slot);
      if (Number.isFinite(index) && index >= 0 && index < palette.length) palette[index] = hex;
      else customColor = hex;
    }
    savePalette();
    selectColor(hex);
  }

  function dropColorOn(slot, hex) {
    if (!/^#[0-9a-fA-F]{6}$/.test(String(hex || ''))) return;
    if (slot === 'custom') {
      customColor = String(hex).toUpperCase();
    } else {
      const index = Number(slot);
      if (!Number.isFinite(index) || index < 0 || index >= palette.length) return;
      palette[index] = String(hex).toUpperCase();
    }
    savePalette();
    paintPalette();
  }

  /* Dragging a colour out of a circle and letting go anywhere that is not
     another circle empties that circle. */
  function clearSlot(slot) {
    if (slot === 'custom') {
      if (!customColor) return;
      const wasActive = customColor.toLowerCase() === String(color).toLowerCase();
      customColor = '';
      if (wasActive) color = palette.find(Boolean) || DEFAULT_COLOR;
    } else {
      const index = Number(slot);
      if (!Number.isFinite(index) || index < 0 || index >= palette.length) return;
      if (!palette[index]) return;
      const wasActive = palette[index].toLowerCase() === String(color).toLowerCase();
      palette[index] = '';
      if (wasActive) color = palette.find(Boolean) || customColor || DEFAULT_COLOR;
    }
    savePalette();
    paintPalette();
    if (typeof setAnnotateMark === 'function') setAnnotateMark(tool, color);
    postMode();
  }

  /* Clearing takes off every mark on the verse being projected, and undo can
     put them back. */
  function clearVerseHighlights() {
    if (typeof currentItem === 'undefined' || !currentItem) return false;
    if (typeof getPagesFromItem !== 'function' || typeof updateItemContentFromPage !== 'function') return false;
    const isBible = typeof getIsBibleItem === 'function' ? getIsBibleItem(currentItem) : false;
    const pages = getPagesFromItem(currentItem, isBible);
    const page = pages[currentPageIndex()];
    if (!page || !page.raw) return false;
    const pageLines = page.raw.split('\n').map((line) => line.trim()).filter(Boolean);
    if (!pageLines.length) return false;
    const strip = (typeof stripHighlightTags === 'function') ? stripHighlightTags : (t) => t;
    const updatedLines = pageLines.map((line) => {
      if (isBible) {
        const match = line.match(/^(\d+)\s+([\s\S]*)$/);
        if (match) return `${match[1]} ${strip(match[2])}`;
      }
      return strip(line);
    });
    const before = snapshotCurrent();
    const applied = updateItemContentFromPage(currentItem, pageLines, updatedLines, isBible);
    if (!applied) return false;
    if (before) pushUndo(before);
    refreshAfterChange();
    return true;
  }

  function setActive(next) {
    active = !!next;
    const bar = el('highlight-bar');
    const toggle = el('btn-highlight-text');
    const hint = el('hl-stage-hint');
    if (bar) bar.hidden = !active;
    if (hint) hint.hidden = !active;
    const barHint = el('hl-bar-hint');
    if (barHint && !active) barHint.hidden = true;
    if (toggle) {
      toggle.classList.toggle('active', active);
      toggle.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    const annotateBtn = el('btn-annotate');
    if (annotateBtn) annotateBtn.classList.toggle('active', active);
    document.body.classList.toggle('hl-mode', active);
    if (!active) {
      const bar = el('highlight-bar');
      if (bar) { bar.classList.remove('hl-bar--floating'); bar.style.left = ''; bar.style.top = ''; bar.style.width = ''; }
      document.body.classList.remove('hl-bar-floating');
      clearListOverlay();
    }
    if (typeof setAnnotateMode === 'function') setAnnotateMode(active, { silent: true });
    if (typeof setAnnotateMark === 'function') setAnnotateMark(tool, color);
    if (!active) {
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) selection.removeAllRanges();
    }
    syncUndoButton();
    placeBar();
    postMode();
  }

  function toggle() {
    setActive(!active);
  }

  /* ---- Verse-list surface ------------------------------------------------
     The panel's own list is the surface that is visible in every layout, so a
     drag across a verse paints there too. Offsets use the same measurement the
     highlight tags were built for (verse numbers skipped, a line break counted
     as one character), so both surfaces agree. */
  let listOverlay = null;
  let listDrag = null;

  function ensureListOverlay() {
    if (listOverlay && listOverlay.isConnected) return listOverlay;
    listOverlay = document.createElement('div');
    listOverlay.id = 'hl-list-overlay';
    listOverlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9400;';
    document.body.appendChild(listOverlay);
    return listOverlay;
  }

  function clearListOverlay() {
    if (listOverlay) listOverlay.replaceChildren();
    listDrag = null;
  }

  function paintListOverlay(rects) {
    const box = ensureListOverlay();
    box.replaceChildren();
    Array.from(rects || []).forEach((rect) => {
      if (!rect || (!rect.width && !rect.height)) return;
      const chip = document.createElement('div');
      chip.style.cssText = `position:absolute;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;background:${color};opacity:0.42;border-radius:3px;`;
      box.appendChild(chip);
    });
  }

  function caretRange(x, y) {
    if (typeof document.caretRangeFromPoint === 'function') return document.caretRangeFromPoint(x, y);
    if (typeof document.caretPositionFromPoint === 'function') {
      const pos = document.caretPositionFromPoint(x, y);
      if (!pos) return null;
      const range = document.createRange();
      range.setStart(pos.offsetNode, pos.offset);
      range.collapse(true);
      return range;
    }
    return null;
  }

  function rowAt(x, y) {
    const hit = document.elementFromPoint(x, y);
    return hit ? hit.closest('.lyric-btn') : null;
  }

  function onListPointerDown(event) {
    if (!active || event.button !== 0) return;
    const row = rowAt(event.clientX, event.clientY);
    if (!row) return;
    const range = caretRange(event.clientX, event.clientY);
    if (!range) return;
    if (typeof getRangeOffsetInButton !== 'function') return;
    const start = getRangeOffsetInButton(row, range, false);
    if (!Number.isFinite(start)) return;
    event.preventDefault();
    event.stopPropagation();
    clearListOverlay();
    listDrag = { row, start, moved: false, pageIndex: Number(row.dataset.pageIndex), anchor: range };
  }

  function onListPointerMove(event) {
    if (!active || !listDrag) return;
    event.preventDefault();
    const range = caretRange(event.clientX, event.clientY);
    if (!range) return;
    listDrag.moved = true;
    const selection = document.createRange();
    try {
      const anchor = listDrag.anchor;
      const cmp = anchor.compareBoundaryPoints(Range.START_TO_START, range);
      if (cmp <= 0) {
        selection.setStart(anchor.startContainer, anchor.startOffset);
        selection.setEnd(range.startContainer, range.startOffset);
      } else {
        selection.setStart(range.startContainer, range.startOffset);
        selection.setEnd(anchor.startContainer, anchor.startOffset);
      }
      paintListOverlay(selection.getClientRects());
    } catch (e) {}
  }

  function onListPointerUp(event) {
    if (!active || !listDrag) return;
    const drag = listDrag;
    listDrag = null;
    clearListOverlay();
    const range = caretRange(event.clientX, event.clientY);
    if (!range || typeof getRangeOffsetInButton !== 'function') return;
    let start = drag.start;
    let end = getRangeOffsetInButton(drag.row, range, true);
    if (!Number.isFinite(end)) end = start;
    if (start > end) [start, end] = [end, start];
    if (!drag.moved || end <= start) {
      const text = (drag.row.textContent || '');
      const digits = /[A-Za-z0-9'’\-]/;
      let s = start;
      let e = start;
      while (s > 0 && digits.test(text[s - 1])) s -= 1;
      while (e < text.length && digits.test(text[e])) e += 1;
      start = s; end = e;
    }
    if (end > start) applyRange(start, end, drag.pageIndex);
  }

  function bind() {
    const toggleBtn = el('btn-highlight-text');
    if (toggleBtn) toggleBtn.addEventListener('click', (event) => { event.preventDefault(); toggle(); });

    const annotateBtn = el('btn-annotate');
    if (annotateBtn) {
      // Replace the old popover toggle: both buttons now open the same bar.
      annotateBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        toggle();
      }, true);
    }

    const closeBtn = el('hl-close');
    if (closeBtn) closeBtn.addEventListener('click', () => clearVerseHighlights());

    const undoBtn = el('hl-undo');
    if (undoBtn) undoBtn.addEventListener('click', () => undo());

    document.querySelectorAll('.hl-tool').forEach((button) => {
      button.addEventListener('click', () => selectTool(button.dataset.hlTool));
    });

    document.querySelectorAll('.hl-swatch').forEach((swatch) => {
      const slot = swatch.dataset.slot;
      swatch.addEventListener('click', (event) => {
        const hex = swatch.dataset.color || '';
        if (!hex || event.detail > 1) {
          // An empty circle (or a double click) asks for a new colour and fills
          // that circle with it.
          openPickerFor(slot);
          return;
        }
        selectColor(hex);
      });

      swatch.addEventListener('dragstart', (event) => {
        const hex = swatch.dataset.color || '';
        if (!hex) { event.preventDefault(); return; }
        event.dataTransfer.setData('text/plain', hex);
        event.dataTransfer.setData('application/x-bsp-colour', hex);
        event.dataTransfer.effectAllowed = 'copy';
        swatch.classList.add('is-dragging');
        dragOrigin = { slot, dropped: false };
      });
      swatch.addEventListener('dragend', () => {
        swatch.classList.remove('is-dragging');
        const origin = dragOrigin;
        dragOrigin = null;
        if (origin && !origin.dropped) clearSlot(origin.slot);
      });
      swatch.addEventListener('dragover', (event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        swatch.classList.add('is-drop-target');
      });
      swatch.addEventListener('dragleave', () => swatch.classList.remove('is-drop-target'));
      swatch.addEventListener('drop', (event) => {
        event.preventDefault();
        swatch.classList.remove('is-drop-target');
        if (dragOrigin) dragOrigin.dropped = true;
        const hex = event.dataTransfer.getData('application/x-bsp-colour') || event.dataTransfer.getData('text/plain');
        dropColorOn(slot, hex);
      });
    });

    const custom = el('hl-custom-input');
    if (custom) {
      custom.addEventListener('click', (event) => event.stopPropagation());
      custom.addEventListener('input', () => pickCustom(custom.value));
      custom.addEventListener('change', () => pickCustom(custom.value));
    }

    window.addEventListener('message', (event) => {
      const data = event && event.data ? event.data : {};
      if (!data || data.type !== STROKE_MESSAGE) return;
      const source = frame();
      if (source && event.source && event.source !== source.contentWindow) return;
      applyRange(Number(data.start), Number(data.end));
    });

    const displayFrame = frame();
    if (displayFrame) {
      displayFrame.addEventListener('load', () => { postMode(); });
    }

    const listHost = el('lyric-buttons');
    if (listHost) {
      listHost.addEventListener('pointerdown', onListPointerDown, true);
      listHost.addEventListener('pointermove', onListPointerMove, true);
      listHost.addEventListener('pointerup', onListPointerUp, true);
      listHost.addEventListener('pointercancel', () => clearListOverlay(), true);
      // A drag must never project a verse on release.
      listHost.addEventListener('click', (event) => {
        if (!active) return;
        if (event.target && event.target.closest && event.target.closest('.quick-add')) return;
        event.preventDefault();
        event.stopPropagation();
      }, true);
    }

    window.addEventListener('resize', () => { if (active) placeBar(); });

    window.addEventListener('keydown', (event) => {
      if (!active) return;
      const tag = (event.target && event.target.tagName) ? event.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea') return;
      if ((event.key === 'z' || event.key === 'Z') && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        undo();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setActive(false);
      }
    });

    loadPalette();
    syncUndoButton();
    selectTool(tool);
    paintPalette();
    selectColor(color);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }

  root.bspHighlight = {
    toggle,
    isActive: () => active,
    setActive,
    applyRange,
    undo,
    selectColor,
    selectTool,
    clearVerseHighlights,
    clearSlot,
    pickCustom,
    dropColorOn,
    getPalette: () => ({ presets: palette.slice(), custom: customColor }),
    drawNewMarks,
    getState: () => ({ active, tool, color, custom: customColor, undo: undoStack.length, item: itemKey() })
  };
})(window);
