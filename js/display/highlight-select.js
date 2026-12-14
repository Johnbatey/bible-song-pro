// Tap-or-drag highlighting on the display surface.
//
// The panel opens highlight mode with a message, then a press-and-drag over the
// verse picks characters with the caret API and reports the character range back
// in the same offset space the panel uses for its pages (verse numbers are
// skipped, a line break counts as one character). The panel decides what to do
// with the range and re-renders, so the preview and the real output always agree.
(function (root) {
  'use strict';

  const MODE_MESSAGE = 'BSP_HIGHLIGHT_MODE';
  const STROKE_MESSAGE = 'BSP_HIGHLIGHT_STROKE';

  let enabled = false;
  let colour = '#FF9F43';
  let overlay = null;
  let anchorPoint = null;
  let anchorOffset = null;
  let dragging = false;
  let moved = false;

  function textRoot() {
    const container = document.getElementById('text-container');
    if (!container) return null;
    return container.querySelector('.text-anim-content') || container;
  }

  function isVerseNumber(node) {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    return !!(el && el.closest && el.closest('.jo-verse-sup'));
  }

  /* Text nodes in reading order, a <br> counting as the one character the
     panel's own line joins use. */
  function collectParts(rootNode) {
    const parts = [];
    if (!rootNode) return parts;
    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (node.classList && node.classList.contains('jo-verse-sup')) return NodeFilter.FILTER_REJECT;
          if (node.tagName === 'BR') return NodeFilter.FILTER_ACCEPT;
          return NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node = walker.nextNode();
    while (node) {
      if (node.nodeType === 1) {
        parts.push({ node, breakNode: true, length: 1 });
      } else if (!isVerseNumber(node)) {
        parts.push({ node, breakNode: false, length: (node.nodeValue || '').length });
      }
      node = walker.nextNode();
    }
    return parts;
  }

  function offsetForPoint(parts, node, nodeOffset) {
    if (!node) return null;
    let total = 0;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (part.node === node) {
        if (part.breakNode) return total;
        return total + Math.max(0, Math.min(nodeOffset, part.length));
      }
      total += part.length;
    }
    // A point on an element (a wrapper) sits at the start of the next text run.
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (el && el.contains) {
      for (let i = 0; i < parts.length; i += 1) {
        if (el.contains(parts[i].node)) {
          let before = 0;
          for (let k = 0; k < i; k += 1) before += parts[k].length;
          return before;
        }
      }
    }
    return null;
  }

  function flatText(parts) {
    return parts.map((part) => (part.breakNode ? '\n' : (part.node.nodeValue || ''))).join('');
  }

  function caretAt(x, y) {
    if (typeof document.caretRangeFromPoint === 'function') {
      return document.caretRangeFromPoint(x, y);
    }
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

  /* A plain tap marks the word under the finger, matching the studio's hint. */
  function wordRangeAt(text, offset) {
    if (offset == null) return null;
    const isWord = (ch) => !!ch && /[A-Za-z0-9'’\-]/.test(ch);
    let start = offset;
    let end = offset;
    while (start > 0 && isWord(text[start - 1])) start -= 1;
    while (end < text.length && isWord(text[end])) end += 1;
    if (end <= start) return null;
    return { start, end };
  }

  function ensureOverlay() {
    if (overlay && overlay.isConnected) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'bsp-hl-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000;';
    document.body.appendChild(overlay);
    return overlay;
  }

  function clearOverlay() {
    if (overlay) overlay.replaceChildren();
  }

  function paintRects(rects) {
    const box = ensureOverlay();
    box.replaceChildren();
    Array.from(rects || []).forEach((rect) => {
      if (!rect || (!rect.width && !rect.height)) return;
      const chip = document.createElement('div');
      chip.style.cssText = `position:absolute;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;background:${colour};opacity:0.45;border-radius:3px;`;
      box.appendChild(chip);
    });
  }

  function rangeBetween(a, b) {
    if (!a || !b) return null;
    const range = document.createRange();
    try {
      const cmp = a.compareBoundaryPoints(Range.START_TO_START, b);
      if (cmp <= 0) {
        range.setStart(a.startContainer, a.startOffset);
        range.setEnd(b.startContainer, b.startOffset);
      } else {
        range.setStart(b.startContainer, b.startOffset);
        range.setEnd(a.startContainer, a.startOffset);
      }
    } catch (e) {
      return null;
    }
    return range;
  }

  function post(message) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(message, '*');
    }
  }

  function onPointerDown(event) {
    if (!enabled || event.button !== 0) return;
    const rootNode = textRoot();
    if (!rootNode || !rootNode.contains(event.target)) return;
    const range = caretAt(event.clientX, event.clientY);
    if (!range) return;
    event.preventDefault();
    event.stopPropagation();
    anchorPoint = range;
    anchorOffset = offsetForPoint(collectParts(rootNode), range.startContainer, range.startOffset);
    dragging = true;
    moved = false;
    clearOverlay();
  }

  function onPointerMove(event) {
    if (!enabled || !dragging || !anchorPoint) return;
    const range = caretAt(event.clientX, event.clientY);
    if (!range) return;
    moved = moved || Math.abs((range.startOffset || 0) - (anchorPoint.startOffset || 0)) > 0 ||
      range.startContainer !== anchorPoint.startContainer;
    const selection = rangeBetween(anchorPoint, range);
    if (selection) paintRects(selection.getClientRects());
  }

  function onPointerUp(event) {
    if (!enabled || !dragging) return;
    dragging = false;
    clearOverlay();
    const rootNode = textRoot();
    if (!rootNode) return;
    const parts = collectParts(rootNode);
    let start = anchorOffset;
    let end = anchorOffset;
    const range = caretAt(event.clientX, event.clientY);
    if (range) {
      end = offsetForPoint(parts, range.startContainer, range.startOffset);
    }
    if (start == null || end == null) { anchorPoint = null; anchorOffset = null; return; }
    if (start > end) [start, end] = [end, start];
    if (!moved || end <= start) {
      const word = wordRangeAt(flatText(parts), start);
      if (!word) { anchorPoint = null; anchorOffset = null; return; }
      start = word.start;
      end = word.end;
    }
    anchorPoint = null;
    anchorOffset = null;
    post({ type: STROKE_MESSAGE, start, end });
  }

  function setEnabled(next) {
    enabled = !!next;
    document.documentElement.classList.toggle('bsp-hl-mode', enabled);
    if (!enabled) {
      dragging = false;
      anchorPoint = null;
      anchorOffset = null;
      clearOverlay();
    }
  }

  let styleInjected = false;
  function injectStyle() {
    if (styleInjected) return;
    styleInjected = true;
    const style = document.createElement('style');
    style.textContent = `
      html.bsp-hl-mode, html.bsp-hl-mode body { cursor: crosshair; }
      html.bsp-hl-mode .text-anim-content { user-select: none; -webkit-user-select: none; }
    `;
    document.head.appendChild(style);
  }

  window.addEventListener('message', (event) => {
    const data = event && event.data ? event.data : {};
    if (!data || data.type !== MODE_MESSAGE) return;
    injectStyle();
    if (data.color) colour = String(data.color);
    setEnabled(!!data.enabled);
  });

  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('pointercancel', () => {
    dragging = false;
    anchorPoint = null;
    anchorOffset = null;
    clearOverlay();
  }, true);

  /* The display has to render marks whatever path delivered the text: the
     panel's canvas payload, the standalone window over IPC, or a relay state
     push, which can all carry the raw tags. */
function markCssFor(kind, color) {
  if (kind === 'ul') {
    return `background-image:linear-gradient(${color},${color});background-size:100% 2px;background-position:0 88%;background-repeat:no-repeat;`;
  }
  if (kind === 'box') {
    return `box-shadow:inset 0 0 0 2px ${color};border-radius:6px;`;
  }
  const r = parseInt(String(color).slice(1, 3), 16) || 255;
  const g = parseInt(String(color).slice(3, 5), 16) || 255;
  const b = parseInt(String(color).slice(5, 7), 16) || 255;
  const ink = `rgba(${r},${g},${b},0.85)`;
  const clear = `rgba(${r},${g},${b},0)`;
  return `background-image:linear-gradient(to right,${clear},${ink} 6%,${ink} 94%,${clear});background-size:100% 76%;background-position:0 50%;background-repeat:no-repeat;`;
}

  function bspMarkTags(html) {
    return String(html || '').replace(/\[(hl|ul|box)=(#[0-9a-fA-F]{6})\]|\[\/(hl|ul|box)\]/g, (m, kind, colour) => {
      if (kind && colour) {
        return `<span class="jo-mark jo-mark-${kind}" style="${markCssFor(kind, colour)}">`;
      }
      return '</span>';
    });
  }

  function kindOf(markEl) {
    if (markEl.classList.contains('jo-mark-ul')) return 'ul';
    if (markEl.classList.contains('jo-mark-box')) return 'box';
    return 'hl';
  }

  /* Counts the marks by where they sit and what they are, so a render can tell
     which marks it has just created. */
  function markCounts(rootEl) {
    const counts = new Map();
    if (!rootEl || !rootEl.querySelectorAll) return counts;
    const pre = document.createRange();
    pre.selectNodeContents(rootEl);
    rootEl.querySelectorAll('.jo-mark').forEach((markEl) => {
      try { pre.setEndBefore(markEl); } catch (e) { return; }
      const signature = `${pre.toString().length}|${kindOf(markEl)}`;
      counts.set(signature, (counts.get(signature) || 0) + 1);
    });
    return counts;
  }

  /* Only the decoration is animated: the band or the line is drawn along the
     text, and the box ring grows in place. The words never move or clip. */
  function drawStroke(markEl) {
    if (!markEl || typeof markEl.animate !== 'function') return;
    const timing = { duration: 700, easing: 'cubic-bezier(0.45, 0.05, 0.3, 1)' };
    if (kindOf(markEl) === 'box') {
      const colour = (/(#[0-9a-fA-F]{6})/.exec(markEl.getAttribute('style') || '') || ['', '#ffffff'])[1];
      markEl.animate(
        [{ boxShadow: `inset 0 0 0 0 ${colour}` }, { boxShadow: `inset 0 0 0 2px ${colour}` }],
        timing
      );
      return;
    }
    const thickness = kindOf(markEl) === 'ul' ? '2px' : '76%';
    markEl.animate(
      [{ backgroundSize: `0% ${thickness}` }, { backgroundSize: `100% ${thickness}` }],
      timing
    );
  }

  function animateMarks(rootEl, before) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    const previous = before || new Map();
    const seen = new Map();
    const pre = document.createRange();
    pre.selectNodeContents(rootEl);
    rootEl.querySelectorAll('.jo-mark').forEach((markEl) => {
      try { pre.setEndBefore(markEl); } catch (e) { return; }
      const signature = `${pre.toString().length}|${kindOf(markEl)}`;
      const index = (seen.get(signature) || 0) + 1;
      seen.set(signature, index);
      if (index <= (previous.get(signature) || 0)) return;
      drawStroke(markEl);
    });
  }

  root.bspMarkCounts = markCounts;
  root.bspAnimateMarks = animateMarks;  root.bspAnimateMarks = animateMarks;
  root.bspMarkTags = bspMarkTags;
  root.bspHighlightSelect = { setEnabled, isEnabled: () => enabled };
})(window);
