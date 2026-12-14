// Book and chapter picker for the Bible workspace.
//
// The book and chapter selects used to live in the left sidebar. With the
// sidebar resting hidden they need a home, so the selects themselves moved
// into a popover anchored to the banner subtitle ("Genesis 1 • KJV") and this
// file only owns opening and closing it. The selects keep their ids and their
// existing onchange handlers, so choosing a book or chapter still runs the
// same code it always did.
(function () {
  'use strict';

  const PICKER_ID = 'workspace-bible-picker';
  const SUBTITLE_ID = 'focused-editor-banner-subtitle';

  function picker() {
    return document.getElementById(PICKER_ID);
  }

  function subtitle() {
    return document.getElementById(SUBTITLE_ID);
  }

  function isOpen() {
    const el = picker();
    return !!el && el.classList.contains('open');
  }

  function position(el) {
    const anchor = subtitle();
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = Math.max(260, Math.min(360, window.innerWidth - 24));
    el.style.width = width + 'px';
    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(rect.bottom + 8) + 'px';
  }

  function open() {
    const el = picker();
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    position(el);
    const bookSelect = document.getElementById('bible-book-select');
    if (bookSelect) bookSelect.focus({ preventScroll: true });
  }

  function close() {
    const el = picker();
    if (!el) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
  }

  function toggle() {
    if (isOpen()) close();
    else open();
  }

  function bind() {
    const anchor = subtitle();
    const el = picker();
    if (!anchor || !el || el.dataset.bound === '1') return;
    el.dataset.bound = '1';

    anchor.addEventListener('click', (event) => {
      if (!anchor.classList.contains('is-pickable')) return;
      event.stopPropagation();
      toggle();
    });

    // A click anywhere outside the popover closes it; clicks inside, including
    // on the selects themselves, are left alone.
    document.addEventListener('click', (event) => {
      if (!isOpen()) return;
      if (el.contains(event.target) || anchor.contains(event.target)) return;
      close();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isOpen()) close();
    });

    window.addEventListener('resize', () => {
      if (isOpen()) position(el);
    });
  }

  window.toggleWorkspaceBiblePicker = toggle;
  window.closeWorkspaceBiblePicker = close;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})();
