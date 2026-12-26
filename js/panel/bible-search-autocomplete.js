// Reference-box search for the Bible tab, matching the desktop studio's search
// bar: book names complete as you type, Space or Tab accepts the completion, a
// prefix that fits several books lists them instead of guessing, and keyboard
// search keeps its words.
//
// It only owns the typing aids (preview, list, accepting). Enter on a finished
// reference is still handled by the existing search handler, so nothing that works
// today changes.
(function (root) {
  'use strict';

  const MIN_COMPLETE = 3;       // shorter than this is a keyword, not a book
  const MIN_PICKER = 2;         // "jo" lists books, "j" does not
  const GHOST_CLASS = 'bsp-book-ghost';
  const PICKER_CLASS = 'bsp-book-picker';

  // Abbreviations an operator actually types. The completion still ends in the
  // full book name, so the reference that goes live is always unambiguous.
  const ALIASES = [
    ['gen', 'Genesis'], ['ge', 'Genesis'], ['exo', 'Exodus'], ['ex', 'Exodus'],
    ['lev', 'Leviticus'], ['levi', 'Leviticus'], ['num', 'Numbers'], ['nu', 'Numbers'],
    ['deut', 'Deuteronomy'], ['deu', 'Deuteronomy'], ['josh', 'Joshua'], ['jos', 'Joshua'],
    ['judg', 'Judges'], ['jdg', 'Judges'], ['ruth', 'Ruth'], ['ru', 'Ruth'],
    ['1sa', '1 Samuel'], ['1sam', '1 Samuel'], ['2sa', '2 Samuel'], ['2sam', '2 Samuel'],
    ['1ki', '1 Kings'], ['1kg', '1 Kings'], ['2ki', '2 Kings'], ['2kg', '2 Kings'],
    ['1ch', '1 Chronicles'], ['1chr', '1 Chronicles'], ['2ch', '2 Chronicles'], ['2chr', '2 Chronicles'],
    ['ezr', 'Ezra'], ['neh', 'Nehemiah'], ['esth', 'Esther'], ['est', 'Esther'],
    ['job', 'Job'], ['ps', 'Psalms'], ['psa', 'Psalms'], ['psalm', 'Psalms'], ['psm', 'Psalms'],
    ['prov', 'Proverbs'], ['pro', 'Proverbs'], ['prv', 'Proverbs'],
    ['ecc', 'Ecclesiastes'], ['eccl', 'Ecclesiastes'], ['eccles', 'Ecclesiastes'], ['eccle', 'Ecclesiastes'],
    ['song', 'Song of Solomon'], ['sos', 'Song of Solomon'], ['songofsolomon', 'Song of Solomon'],
    ['isa', 'Isaiah'], ['jer', 'Jeremiah'], ['lam', 'Lamentations'], ['ezek', 'Ezekiel'], ['eze', 'Ezekiel'],
    ['dan', 'Daniel'], ['da', 'Daniel'], ['hos', 'Hosea'], ['joel', 'Joel'], ['amos', 'Amos'],
    ['obad', 'Obadiah'], ['oba', 'Obadiah'], ['jonah', 'Jonah'], ['jon', 'Jonah'],
    ['mic', 'Micah'], ['nah', 'Nahum'], ['hab', 'Habakkuk'], ['zeph', 'Zephaniah'], ['zep', 'Zephaniah'],
    ['hag', 'Haggai'], ['zech', 'Zechariah'], ['zec', 'Zechariah'], ['mal', 'Malachi'],
    ['matt', 'Matthew'], ['mat', 'Matthew'], ['mt', 'Matthew'], ['mark', 'Mark'], ['mk', 'Mark'],
    ['luke', 'Luke'], ['luk', 'Luke'], ['lk', 'Luke'], ['john', 'John'], ['jn', 'John'],
    ['acts', 'Acts'], ['act', 'Acts'], ['rom', 'Romans'], ['ro', 'Romans'],
    ['1cor', '1 Corinthians'], ['1co', '1 Corinthians'], ['2cor', '2 Corinthians'], ['2co', '2 Corinthians'],
    ['gal', 'Galatians'], ['eph', 'Ephesians'], ['phil', 'Philippians'], ['php', 'Philippians'],
    ['col', 'Colossians'], ['1thess', '1 Thessalonians'], ['1th', '1 Thessalonians'],
    ['2thess', '2 Thessalonians'], ['2th', '2 Thessalonians'],
    ['1tim', '1 Timothy'], ['1ti', '1 Timothy'], ['2tim', '2 Timothy'], ['2ti', '2 Timothy'],
    ['tit', 'Titus'], ['philem', 'Philemon'], ['phm', 'Philemon'], ['heb', 'Hebrews'],
    ['jas', 'James'], ['jam', 'James'], ['1pet', '1 Peter'], ['1pe', '1 Peter'],
    ['2pet', '2 Peter'], ['2pe', '2 Peter'],
    ['1john', '1 John'], ['1jn', '1 John'], ['2john', '2 John'], ['2jn', '2 John'],
    ['3john', '3 John'], ['3jn', '3 John'], ['jude', 'Jude'], ['rev', 'Revelation'], ['re', 'Revelation']
  ];

  let input = null;
  let boundInputs = [];
  let ghost = null;
  let picker = null;
  let pickerBooks = [];
  let pickerIndex = -1;

  function normalize(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      /* Combining marks stay: Sinhala 'මාක්' (Mark) and 'මීකා' (Micah) differ
         only in their vowel signs, and an ASCII-only filter erased both. */
      .replace(/[^\p{L}\p{N}\p{M} ]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function compact(value) {
    return normalize(value).replace(/\s+/g, '');
  }

  /* Fold a string to the same letters `normalize` compares, keeping each
     folded character's offset in the original so the ghost preview can cut
     the completion at the right place even when the typed text differs in
     accents, case or punctuation ("1. Joh" → "1. Johannes"). */
  function foldedCharsWithOffsets(value) {
    const source = String(value || '');
    const chars = [];
    let offset = 0;
    for (const cp of source) {
      const folded = cp.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      for (const ch of folded) {
        if (/[\p{L}\p{N}\p{M} ]/u.test(ch)) chars.push({ ch, start: offset, end: offset + cp.length });
      }
      offset += cp.length;
    }
    const out = [];
    chars.forEach((entry) => {
      if (entry.ch === ' ') {
        if (!out.length || out[out.length - 1].ch === ' ') return;
      }
      out.push(entry);
    });
    while (out.length && out[out.length - 1].ch === ' ') out.pop();
    return out;
  }

  function completionRest(typed, completion) {
    const a = foldedCharsWithOffsets(typed);
    const b = foldedCharsWithOffsets(completion);
    let common = 0;
    while (common < a.length && common < b.length && a[common].ch === b[common].ch) common += 1;
    if (common <= 0) return '';
    if (common >= b.length) return '';
    return String(completion || '').slice(b[common - 1].end);
  }

  // Canonical order. The panel's own list is used when it is reachable, so the
  // order always follows the panel; this is only the fallback.
  const FALLBACK_BOOKS = [
    'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth',
    '1 Samuel', '2 Samuel', '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra', 'Nehemiah',
    'Esther', 'Job', 'Psalms', 'Proverbs', 'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah',
    'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah',
    'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah', 'Malachi',
    'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans', '1 Corinthians', '2 Corinthians',
    'Galatians', 'Ephesians', 'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians',
    '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James', '1 Peter', '2 Peter',
    '1 John', '2 John', '3 John', 'Jude', 'Revelation'
  ];

  /* A translation that names its books its own way completes in those names, so
     the reference that goes live is the one that version can resolve. */
  function versionBookNames() {
    try {
      if (typeof activeBibleVersion !== 'string' || !activeBibleVersion) return [];
      if (typeof bibles !== 'object' || !bibles) return [];
      const list = bibles[activeBibleVersion];
      if (!Array.isArray(list) || !list.length) return [];
      const names = [];
      list.forEach((item) => {
        const name = String((item && item.book) || '').trim();
        if (name && !names.includes(name)) names.push(name);
      });
      return names;
    } catch (_) {
      return [];
    }
  }

  function bookNames() {
    const localized = versionBookNames();
    // A whole Bible's worth of names, not a fragment of one book.
    if (localized.length >= 20) return localized;
    try {
      // The panel declares its book list in an earlier script, in the shared
      // top-level scope, so it is looked up by name at call time.
      if (typeof BIBLE_BOOKS === 'object' && BIBLE_BOOKS) {
        const names = Object.keys(BIBLE_BOOKS)
          .map((key) => Number(key))
          .sort((a, b) => a - b)
          .map((key) => String(BIBLE_BOOKS[key] || '').trim())
          .filter(Boolean);
        if (names.length) return names;
      }
    } catch (_) {}
    return FALLBACK_BOOKS.slice();
  }

  function aliasMap() {
    const map = new Map();
    ALIASES.forEach(([alias, book]) => map.set(compact(alias), book));
    return map;
  }

  /* What the typed words could still become. A full book name is not completed:
     "mark" and "grace" are far more often keyword searches, so the completion
     only runs while the word is still short of a whole name. */
  function bookMatches(typed) {
    const key = compact(typed);
    if (!key) return [];
    const books = bookNames();
    const aliases = aliasMap();
    const out = [];
    books.forEach((book) => {
      const bookKey = compact(book);
      if (bookKey === key) {
        // Already a whole name: leave it as the keyword it probably is.
        out.push({ book, exact: true });
        return;
      }
      if (bookKey.startsWith(key)) { out.push({ book, exact: false }); return; }
      const aliasHit = aliases.get(key);
      if (aliasHit === book) { out.push({ book, exact: false, alias: true }); }
    });
    const unique = [];
    const seen = new Set();
    out.forEach((item) => {
      if (seen.has(item.book)) return;
      seen.add(item.book);
      unique.push(item);
    });
    return unique;
  }

  /* The part of the box the current book word is, so the rest of the reference
     ("Ecc 3:16", "1 The 4") is left exactly as typed. */
  function typedBookPart(value) {
    const text = String(value || '');
    const match = text.match(/^\s*((?:[1-3]\s*\.?\s*)?[\p{L}\p{M}][\p{L}\p{M} .'’-]*)$/u);
    if (!match) return null;
    return { typed: match[1], tail: '' };
  }

  function replaceBookPart(value, completion) {
    return String(completion || '') + ' ';
  }

  function ensureGhost() {
    if (ghost && document.body.contains(ghost)) return ghost;
    ghost = document.createElement('div');
    ghost.className = GHOST_CLASS;
    ghost.innerHTML = '<span class="bsp-book-ghost-typed" aria-hidden="true"></span>'
      + '<span class="bsp-book-ghost-rest" aria-hidden="true"></span>';
    document.body.appendChild(ghost);
    return ghost;
  }

  function hideGhost() {
    if (ghost) ghost.style.display = 'none';
    syncPanelResults();
  }

  /* The preview is drawn over the box in the box's own font, with the typed text
     invisible in front: that puts the faint letters exactly where the typing ends,
     whatever the font, zoom or dock width. */
  function showGhost(typed, completion) {
    if (!input || !completion) { hideGhost(); return; }
    const node = ensureGhost();
    const style = getComputedStyle(input);
    const rect = input.getBoundingClientRect();
    const rest = completionRest(typed, completion);
    if (!rest) { hideGhost(); return; }

    // The box centres its single line of text vertically; a block-level copy
    // would set that line at the top edge and read as a superscript, so the
    // preview is a flex line centred in the box instead.
    node.style.display = 'flex';
    node.style.alignItems = 'center';
    node.style.left = rect.left + 'px';
    node.style.top = rect.top + 'px';
    node.style.width = Math.max(0, Math.min(rect.width, input.clientWidth || rect.width)) + 'px';
    node.style.height = rect.height + 'px';
    node.style.font = style.font || (style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily);
    node.style.paddingTop = '0';
    node.style.paddingLeft = style.paddingLeft;
    node.style.paddingRight = style.paddingRight;
    node.style.lineHeight = style.lineHeight;
    node.querySelector('.bsp-book-ghost-typed').textContent = typed;
    node.querySelector('.bsp-book-ghost-rest').textContent = rest;
    syncPanelResults();
  }

  function currentCompletion() {
    if (!input) return null;
    const part = typedBookPart(input.value);
    if (!part) return null;
    const typed = part.typed;
    if (compact(typed).length < MIN_COMPLETE) return null;
    const matches = bookMatches(typed).filter((item) => !item.exact);
    if (matches.length !== 1) return null;
    return { typed, completion: matches[0].book };
  }

  /* The list of books a prefix could still become, as the studio shows it above
     the box. It takes over from the preview, so an ambiguous prefix never looks
     like a finished answer. */
  function ensurePicker() {
    if (picker && document.body.contains(picker)) return picker;
    picker = document.createElement('div');
    picker.className = PICKER_CLASS;
    picker.setAttribute('role', 'listbox');
    document.body.appendChild(picker);
    picker.addEventListener('mousedown', (event) => event.preventDefault());
    picker.addEventListener('click', (event) => {
      const row = event.target.closest('[data-bsp-book]');
      if (!row) return;
      takeBook(row.getAttribute('data-bsp-book'));
    });
    return picker;
  }

  function hidePicker() {
    if (picker) { picker.style.display = 'none'; picker.replaceChildren(); }
    pickerBooks = [];
    pickerIndex = -1;
    syncPanelResults();
  }

  /* The panel has its own results popup, which shows chapters for whatever it last
     searched; while a book name is being completed it reads as a second, wrong
     answer. It is kept hidden while the preview or the list is up, and restored
     as soon as neither is. The panel can show it again a moment later (its own
     refresh is delayed), so it is held hidden for as long as it matters. */
  let resultsGuardTimer = 0;

  function suppressPanelResults() {
    if (resultsGuardTimer) return;
    const apply = () => {
      const node = document.getElementById('nav-mirror-results');
      if (!node) return;
      if (node.style.display !== 'none') {
        node.dataset.bookPickerWas = node.style.display || '';
        node.style.display = 'none';
      }
    };
    apply();
    resultsGuardTimer = setInterval(apply, 120);
  }

  function releasePanelResults() {
    if (!resultsGuardTimer) return;
    clearInterval(resultsGuardTimer);
    resultsGuardTimer = 0;
    const node = document.getElementById('nav-mirror-results');
    if (!node) return;
    if (node.dataset.bookPickerWas !== undefined) {
      node.style.display = node.dataset.bookPickerWas;
      delete node.dataset.bookPickerWas;
    }
  }

  function syncPanelResults() {
    const ghostVisible = !!(ghost && ghost.style.display !== 'none');
    if (ghostVisible || pickerOpen()) suppressPanelResults();
    else releasePanelResults();
  }

  function showPicker(books) {
    if (!input || !books.length) { hidePicker(); return; }
    const node = ensurePicker();
    const rect = input.getBoundingClientRect();
    pickerBooks = books;
    pickerIndex = pickerIndex < 0 ? 0 : Math.min(pickerIndex, books.length - 1);
    syncPanelResults();
    node.replaceChildren(...books.map((book, index) => {
      const row = document.createElement('div');
      row.className = 'bsp-book-picker-row' + (index === pickerIndex ? ' is-current' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('data-bsp-book', book);
      row.setAttribute('aria-selected', index === pickerIndex ? 'true' : 'false');
      row.textContent = book;
      return row;
    }));
    node.style.display = 'block';
    node.style.left = rect.left + 'px';
    node.style.width = rect.width + 'px';
    node.style.top = Math.max(4, rect.top - node.offsetHeight - 4) + 'px';
  }

  function updatePickerHighlight() {
    if (!picker) return;
    Array.from(picker.querySelectorAll('[data-bsp-book]')).forEach((row, index) => {
      row.classList.toggle('is-current', index === pickerIndex);
      row.setAttribute('aria-selected', index === pickerIndex ? 'true' : 'false');
    });
  }

  function pickerOpen() {
    return !!(picker && picker.style.display !== 'none' && pickerBooks.length);
  }

  /* The dock layout shows a mirror of the panel's own search box (#nav-mirror-
     search) while #song-search stays in the markup, and either can be the one in
     front depending on the host. Both are bound, and the one being typed in is
     the one the preview is drawn over. */
  function searchInputs() {
    return ['nav-mirror-search', 'song-search']
      .map((id) => document.getElementById(id))
      .filter(Boolean);
  }

  function visibleInput() {
    const list = searchInputs();
    return list.find((element) => element.offsetParent !== null) || list[0] || null;
  }

  function bindInputElement(box) {
    if (!box || box.dataset.bookCompleteBound) return;
    box.dataset.bookCompleteBound = '1';
    box.addEventListener('focus', (event) => { input = event.currentTarget; });
    box.addEventListener('keydown', (event) => {
      input = event.currentTarget;
      onKeyDown(event);
    }, true);
    box.addEventListener('input', (event) => {
      input = event.currentTarget;
      update();
    });
    box.addEventListener('blur', () => {
      // A click on the list keeps the focus: the picker takes its mousedown.
      setTimeout(() => {
        if (!boundInputs.includes(document.activeElement)) {
          hideGhost();
          hidePicker();
        }
      }, 120);
    });
  }

  /* The panel already listens to the visible box for references, keyword searches
     and Enter, so accepting only has to put the finished text in the box and let
     those existing handlers run. That keeps one place that decides what a
     reference means. */
  function primeInput() {
    if (!input) return;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function pressEnter() {
    if (!input) return;
    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true
    }));
  }

  function takeBook(book) {
    if (!input || !book) return false;
    input.value = replaceBookPart(input.value, book);
    input.setSelectionRange(input.value.length, input.value.length);
    hidePicker();
    hideGhost();
    primeInput();
    input.focus();
    return true;
  }

  function acceptCompletion() {
    const completion = currentCompletion();
    if (!completion) return false;
    input.value = replaceBookPart(input.value, completion.completion);
    input.setSelectionRange(input.value.length, input.value.length);
    hideGhost();
    hidePicker();
    primeInput();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  /* Numbered books stay in canon order (1 Samuel, 1 Kings, 1 Chronicles …), which
     is how an operator looks for them; every other list is alphabetical, so the
     most likely book of a prefix is the one at the top ("jo" → Job). */
  function sortForPicker(books) {
    if (books.every((book) => /^[1-3] /.test(book))) return books;
    return books.slice().sort((a, b) => a.localeCompare(b));
  }

  function update() {
    if (!input || document.activeElement !== input) { hideGhost(); hidePicker(); return; }
    const text = String(input.value || '');

    // "1 " / "2 " / "3 ": the numbered books, in canon order.
    const bare = text.match(/^\s*([1-3])\s*$/);
    if (bare) {
      const numbered = bookNames().filter((book) => book.startsWith(bare[1] + ' '));
      hideGhost();
      if (numbered.length >= MIN_PICKER) {
        pickerIndex = -1;
        showPicker(numbered);
      } else {
        hidePicker();
      }
      return;
    }

    // A reference already under way ("Ecc 3:16", "Ps 23") is done being typed:
    // chapters and verses are numbers, not book names. typedBookPart rejects
    // digits after the book word while still allowing a numbered book's own
    // leading digit ("1. Joh" completes "1. Johannes").
    const part = typedBookPart(text);
    if (!part) { hideGhost(); hidePicker(); return; }
    const typed = part.typed;
    const key = compact(typed);
    if (!key) { hideGhost(); hidePicker(); return; }

    const matches = bookMatches(typed);
    const completing = matches.filter((item) => !item.exact);
    if (matches.length > 1 && key.length >= MIN_PICKER) {
      hideGhost();
      showPicker(sortForPicker(matches.map((item) => item.book)));
      return;
    }
    hidePicker();
    if (key.length >= MIN_COMPLETE && completing.length === 1) {
      showGhost(typed, completing[0].book);
      return;
    }
    hideGhost();
  }

  function onKeyDown(event) {
    if (!input || event.target !== input) return;
    const key = event.key;

    if (key === 'Escape') {
      if (pickerOpen() || (ghost && ghost.style.display !== 'none')) {
        hidePicker();
        hideGhost();
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if (pickerOpen()) {
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault();
        const step = key === 'ArrowDown' ? 1 : -1;
        pickerIndex = (pickerIndex + step + pickerBooks.length) % pickerBooks.length;
        updatePickerHighlight();
        return;
      }
      if (key === 'Enter' || key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        takeBook(pickerBooks[Math.max(0, pickerIndex)]);
        return;
      }
    }

    if (key === ' ' || key === 'Spacebar' || key === 'Tab') {
      const completion = currentCompletion();
      if (completion) {
        // Space accepts the preview instead of a space or a colon, exactly as the
        // studio's reference box does.
        event.preventDefault();
        event.stopPropagation();
        acceptCompletion();
        return;
      }
      if (key !== 'Tab') {
        // "Ecclesiastes 3" + Space opens the verse after the chapter, the way
        // the studio's box does.
        const text = String(input.value || '');
        const spaced = text.match(/^((?:[1-3]\s*)?[\p{L}][\p{L} ]*?)\s+(\d{1,3})$/u);
        if (spaced) {
          event.preventDefault();
          event.stopPropagation();
          const next = spaced[1].trim() + ' ' + spaced[2] + ':';
          input.value = next;
          input.setSelectionRange(next.length, next.length);
          hideGhost();
          hidePicker();
          primeInput();
        }
      }
      return;
    }

    if (key === 'Enter') {
      const typed = String(input.value || '').trim();
      if (!typed) return;

      /* Every branch below only rewrites the box into the form the panel already
         understands, then lets this same Enter through: one Enter both puts the
         reference in the box and takes it live. */
      const normalize = (value) => {
        input.value = value;
        input.setSelectionRange(input.value.length, input.value.length);
        hideGhost();
        hidePicker();
        primeInput();
      };

      // "Psalms 23:1-6" keeps the chapter it starts on.
      const verseRange = typed.match(/^((?:[1-3]\s*)?[\p{L}][\p{L} ]*?)\s+(\d{1,3}):(\d{1,3})\s*-\s*\d{1,3}$/u);
      if (verseRange) {
        normalize(verseRange[1].trim() + ' ' + verseRange[2] + ':' + verseRange[3]);
        return;
      }

      // "Psalms 23-24": a chapter range opens at its first chapter. The panel
      // projects one chapter at a time, so that is the passage it can show.
      const chapterRange = typed.match(/^((?:[1-3]\s*)?[\p{L}][\p{L} ]*?)\s+(\d{1,3})\s*-\s*(\d{1,3})$/u);
      if (chapterRange) {
        normalize(chapterRange[1].trim() + ' ' + chapterRange[2] + ':1');
        return;
      }

      // "Book 3 16" is the same reference as "Book 3:16".
      const spaced = typed.match(/^((?:[1-3]\s*)?[\p{L}][\p{L} ]*?)\s+(\d{1,3})\s+(\d{1,3}(?:\s*-\s*\d{1,3})?)$/u);
      if (spaced) {
        normalize(spaced[1].trim() + ' ' + spaced[2] + ':' + spaced[3]);
        return;
      }

      if (/[:\d]/.test(typed)) return;

      const matches = bookMatches(typed);
      const exact = matches.find((item) => item.exact);
      // A whole book name on its own opens its first chapter.
      if (!exact) return;
      normalize(exact.book + ' 1:1');
    }
  }

  function reposition() {
    const target = visibleInput();
    if (!target) return;
    input = target;
    if (ghost && ghost.style.display !== 'none') update();
    if (pickerOpen()) {
      const rect = input.getBoundingClientRect();
      picker.style.left = rect.left + 'px';
      picker.style.width = rect.width + 'px';
      picker.style.top = Math.max(4, rect.top - picker.offsetHeight - 4) + 'px';
    }
  }

  function init() {
    boundInputs = searchInputs();
    if (!boundInputs.length) return;
    input = visibleInput();
    boundInputs.forEach(bindInputElement);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    hideGhost();
    hidePicker();
  }

  root.bspInitBibleSearchComplete = init;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
