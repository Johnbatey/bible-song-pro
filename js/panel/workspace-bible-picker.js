// Bible picker — a three-step Books → Chapters → Verses grid that opens over
// the verse list.
//
// The layout and behaviour are a port of the Bible Song Pro Studio dock's
// BibleGridPicker: breadcrumb header, a searchable book grid split into Old and
// New Testament cards, then green chapter numbers and blue verse numbers.
// The trigger stays where it has always been, the "Genesis 3 • KJV" pill in the
// workspace banner; the picker itself covers the verse list area.
//
// It drives the panel's existing selects (#bible-book-select / #bible-chap-select)
// so choosing a passage runs the same code the sidebar used, and a verse click
// clicks the matching row in the verse list.
(function () {
  'use strict';

  const PICKER_ID = 'workspace-bible-picker';
  const SUBTITLE_ID = 'focused-editor-banner-subtitle';

  const OT_BOOKS = [
    'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth',
    '1 Samuel', '2 Samuel', '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra',
    'Nehemiah', 'Esther', 'Job', 'Psalms', 'Psalm', 'Proverbs', 'Ecclesiastes',
    'Song of Solomon', 'Song of Songs', 'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel',
    'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk',
    'Zephaniah', 'Haggai', 'Zechariah', 'Malachi'
  ];

  const ABBREVIATIONS = {
    genesis: 'GEN', exodus: 'EXO', leviticus: 'LEV', numbers: 'NUM', deuteronomy: 'DEU',
    joshua: 'JOS', judges: 'JDG', ruth: 'RTH', '1 samuel': '1SA', '2 samuel': '2SA',
    '1 kings': '1KI', '2 kings': '2KI', '1 chronicles': '1CH', '2 chronicles': '2CH',
    ezra: 'EZR', nehemiah: 'NEH', esther: 'EST', job: 'JOB', psalms: 'PSA', psalm: 'PSA',
    proverbs: 'PRO', ecclesiastes: 'ECC', 'song of solomon': 'SNG', 'song of songs': 'SNG',
    isaiah: 'ISA', jeremiah: 'JER', lamentations: 'LAM', ezekiel: 'EZK', daniel: 'DAN',
    hosea: 'HOS', joel: 'JOL', amos: 'AMO', obadiah: 'OBD', jonah: 'JON', micah: 'MIC',
    nahum: 'NAH', habakkuk: 'HAB', zephaniah: 'ZEP', haggai: 'HAG', zechariah: 'ZEC',
    malachi: 'MAL', matthew: 'MAT', mark: 'MRK', luke: 'LUK', john: 'JHN', acts: 'ACT',
    romans: 'ROM', '1 corinthians': '1CO', '2 corinthians': '2CO', galatians: 'GAL',
    ephesians: 'EPH', philippians: 'PHP', colossians: 'COL', '1 thessalonians': '1TH',
    '2 thessalonians': '2TH', '1 timothy': '1TI', '2 timothy': '2TI', titus: 'TIT',
    philemon: 'PHM', hebrews: 'HEB', james: 'JAS', '1 peter': '1PE', '2 peter': '2PE',
    '1 john': '1JN', '2 john': '2JN', '3 john': '3JN', jude: 'JUD', revelation: 'REV'
  };

  const otSet = new Set(OT_BOOKS.map((name) => name.toLowerCase()));

  let step = 'books';
  let selectedBook = '';
  let selectedChapter = 0;
  let selectedVerse = 0;
  let filter = '';
  let testamentTab = 'all';

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function picker() {
    return document.getElementById(PICKER_ID);
  }

  function subtitle() {
    return document.getElementById(SUBTITLE_ID);
  }

  function abbreviation(name) {
    return ABBREVIATIONS[String(name || '').toLowerCase()] || String(name || '').slice(0, 3).toUpperCase();
  }

  // The panel keeps its state in top-level bindings of other classic scripts
  // (bibles, activeBibleVersion, currentItem), not on window, so reach them by
  // name behind a typeof guard.
  function allBibles() {
    return typeof bibles === 'undefined' ? null : bibles;
  }

  function activeVersion() {
    return typeof activeBibleVersion === 'undefined' ? null : activeBibleVersion;
  }

  function currentItemValue() {
    return typeof currentItem === 'undefined' ? null : currentItem;
  }

  function isBibleItem(item) {
    if (typeof getIsBibleItem === 'function') return getIsBibleItem(item);
    return !!(item && item.book);
  }

  function chaptersForVersion() {
    const store = allBibles();
    const version = activeVersion();
    if (!store || !version || !store[version]) return [];
    return store[version];
  }

  // [{ name, chapters }] in canon order, from the loaded version's chapter list.
  function bookList() {
    const chapters = chaptersForVersion();
    const order = [];
    const counts = new Map();
    chapters.forEach((entry) => {
      const title = String(entry && entry.title || '').trim();
      const parts = title.split(' ');
      const chapNum = parseInt(parts[parts.length - 1], 10);
      const book = parts.slice(0, -1).join(' ');
      if (!book) return;
      if (!counts.has(book)) {
        counts.set(book, 0);
        order.push(book);
      }
      if (Number.isFinite(chapNum)) counts.set(book, Math.max(counts.get(book) || 0, chapNum));
    });
    return order.map((name) => ({ name, chapters: counts.get(name) || 1 }));
  }

  function isOldTestament(name) {
    return otSet.has(String(name || '').toLowerCase());
  }

  function currentPosition() {
    const item = currentItemValue();
    if (!item || !isBibleItem(item)) return null;
    const title = String(item.title || '');
    const parts = title.split(' ');
    const chap = parseInt(parts[parts.length - 1], 10);
    const book = parts.slice(0, -1).join(' ');
    return book ? { book, chapter: Number.isFinite(chap) ? chap : 1 } : null;
  }

  /* ── rendering ─────────────────────────────────────────────────────── */

  function renderCrumbs(header) {
    const crumbs = el('div', 'bgp-breadcrumbs');

    const booksBtn = el('button', 'bgp-crumb' + (step === 'books' ? ' bgp-crumb-active' : ''));
    booksBtn.type = 'button';
    booksBtn.title = 'Select book';
    booksBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg><span>Books</span>';
    booksBtn.addEventListener('click', () => { step = 'books'; render(); });
    crumbs.appendChild(booksBtn);

    if (selectedBook) {
      crumbs.appendChild(el('span', 'bgp-sep', '›'));
      const bookBtn = el('button', 'bgp-crumb' + (step === 'chapters' ? ' bgp-crumb-green' : ''));
      bookBtn.type = 'button';
      bookBtn.title = 'Select chapter';
      const abbr = el('span', 'bgp-crumb-abbrev', abbreviation(selectedBook));
      bookBtn.appendChild(abbr);
      bookBtn.appendChild(el('span', 'bgp-crumb-label', selectedBook));
      bookBtn.addEventListener('click', () => { step = 'chapters'; render(); });
      crumbs.appendChild(bookBtn);
    }

    if (selectedBook && step === 'verses') {
      crumbs.appendChild(el('span', 'bgp-sep', '›'));
      const verseBtn = el('button', 'bgp-crumb bgp-crumb-blue');
      verseBtn.type = 'button';
      verseBtn.title = 'Select verse';
      verseBtn.appendChild(el('span', null, 'Chapter ' + selectedChapter));
      crumbs.appendChild(verseBtn);
    }

    header.appendChild(crumbs);

    const close = el('button', 'bgp-close');
    close.type = 'button';
    close.title = 'Close';
    close.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    close.addEventListener('click', closePicker);
    header.appendChild(close);
  }

  function renderBookCard(book) {
    const nt = !isOldTestament(book.name);
    const card = el('button', 'bgp-card ' + (nt ? 'bgp-card-nt' : 'bgp-card-ot') + (book.name === selectedBook ? ' bgp-card-selected' : ''));
    card.type = 'button';
    card.title = book.name + ' (' + book.chapters + ' chapter' + (book.chapters > 1 ? 's' : '') + ')';
    card.appendChild(el('div', 'bgp-abbrev ' + (nt ? 'bgp-abbrev-nt' : 'bgp-abbrev-ot'), abbreviation(book.name)));
    card.appendChild(el('div', 'bgp-name', book.name));
    card.addEventListener('click', () => chooseBook(book.name));
    return card;
  }

  function renderBooks(body) {
    const filterBar = el('div', 'bgp-filterbar');

    const searchWrap = el('div', 'bgp-search');
    searchWrap.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Filter books…';
    input.value = filter;
    input.addEventListener('input', () => { filter = input.value; render(); focusFilter(); });
    searchWrap.appendChild(input);
    if (filter) {
      const clear = el('button', 'bgp-clear', '✕');
      clear.type = 'button';
      clear.addEventListener('click', () => { filter = ''; render(); focusFilter(); });
      searchWrap.appendChild(clear);
    }
    filterBar.appendChild(searchWrap);

    const tabs = el('div', 'bgp-tabs');
    [['all', 'All Books'], ['ot', 'Old Testament'], ['nt', 'New Testament']].forEach(([key, label]) => {
      const tab = el('button', 'bgp-tab' + (testamentTab === key ? ' bgp-tab-active' : ''), label);
      tab.type = 'button';
      tab.addEventListener('click', () => { testamentTab = key; render(); });
      tabs.appendChild(tab);
    });
    filterBar.appendChild(tabs);
    body.appendChild(filterBar);

    const all = bookList();
    const needle = filter.trim().toLowerCase();
    const matches = (book) => !needle
      || book.name.toLowerCase().includes(needle)
      || abbreviation(book.name).toLowerCase().includes(needle);
    const ot = all.filter((b) => isOldTestament(b.name) && matches(b));
    const nt = all.filter((b) => !isOldTestament(b.name) && matches(b));

    const addSection = (title, items, kind) => {
      if (!items.length) return;
      const section = el('div', 'bgp-section');
      if (testamentTab === 'all') {
        const head = el('div', 'bgp-section-title bgp-section-title-' + kind);
        head.appendChild(el('span', null, title));
        head.appendChild(el('span', 'bgp-section-badge bgp-section-badge-' + kind, String(items.length)));
        section.appendChild(head);
      }
      const grid = el('div', 'bgp-grid');
      items.forEach((book) => grid.appendChild(renderBookCard(book)));
      section.appendChild(grid);
      body.appendChild(section);
    };

    if (testamentTab === 'all' || testamentTab === 'ot') addSection('Old Testament', ot, 'ot');
    if (testamentTab === 'all' || testamentTab === 'nt') addSection('New Testament', nt, 'nt');

    if (!ot.length && !nt.length) {
      body.appendChild(el('div', 'bgp-empty', 'No book matches "' + filter + '"'));
    }
  }

  function renderChapters(body) {
    const books = bookList();
    const book = books.find((b) => b.name === selectedBook);
    const count = book ? book.chapters : 1;

    const head = el('div', 'bgp-subheader');
    const left = el('div', 'bgp-subheader-left');
    left.appendChild(el('span', 'bgp-subheader-title', selectedBook));
    left.appendChild(el('span', 'bgp-pill bgp-pill-green', count + ' chapter' + (count > 1 ? 's' : '')));
    head.appendChild(left);
    head.appendChild(el('span', 'bgp-hint', 'Select chapter'));
    body.appendChild(head);

    const grid = el('div', 'bgp-nums');
    for (let chap = 1; chap <= count; chap += 1) {
      const btn = el('button', 'bgp-num bgp-num-green' + (chap === selectedChapter ? ' bgp-num-selected' : ''), String(chap));
      btn.type = 'button';
      btn.title = selectedBook + ' chapter ' + chap;
      btn.addEventListener('click', () => chooseChapter(chap));
      grid.appendChild(btn);
    }
    body.appendChild(grid);
  }

  function renderVerses(body) {
    const rows = verseRows();
    const head = el('div', 'bgp-subheader');
    const left = el('div', 'bgp-subheader-left');
    left.appendChild(el('span', 'bgp-subheader-title', selectedBook + ' ' + selectedChapter));
    left.appendChild(el('span', 'bgp-pill bgp-pill-blue', rows.length + ' verse' + (rows.length === 1 ? '' : 's')));
    head.appendChild(left);
    head.appendChild(el('span', 'bgp-hint', 'Select verse'));
    body.appendChild(head);

    const grid = el('div', 'bgp-nums');
    rows.forEach(({ verse }) => {
      const btn = el('button', 'bgp-num bgp-num-blue' + (verse === selectedVerse ? ' bgp-num-selected-blue' : ''), String(verse));
      btn.type = 'button';
      btn.title = selectedBook + ' ' + selectedChapter + ':' + verse;
      btn.addEventListener('click', () => chooseVerse(verse));
      grid.appendChild(btn);
    });
    if (!rows.length) body.appendChild(el('div', 'bgp-empty', 'No verses found in this chapter'));
    body.appendChild(grid);
  }

  function render() {
    const el_ = picker();
    if (!el_) return;
    el_.innerHTML = '';

    const header = el('div', 'bgp-header');
    renderCrumbs(header);
    el_.appendChild(header);

    const body = el('div', 'bgp-body');
    if (step === 'books') renderBooks(body);
    else if (step === 'chapters') renderChapters(body);
    else renderVerses(body);
    el_.appendChild(body);
  }

  function focusFilter() {
    const input = picker() && picker().querySelector('.bgp-search input');
    if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  }

  /* ── actions ───────────────────────────────────────────────────────── */

  function chooseBook(name) {
    selectedBook = name;
    selectedChapter = 0;
    selectedVerse = 0;
    const bookSelect = document.getElementById('bible-book-select');
    if (bookSelect) {
      bookSelect.value = name;
      if (typeof handleBookSelect === 'function') handleBookSelect();
    }
    step = 'chapters';
    render();
  }

  function chooseChapter(chap) {
    selectedChapter = chap;
    const chapSelect = document.getElementById('bible-chap-select');
    if (chapSelect) {
      if (![...chapSelect.options].some((o) => o.value === String(chap))) {
        const opt = document.createElement('option');
        opt.value = String(chap);
        opt.textContent = String(chap);
        chapSelect.appendChild(opt);
      }
      chapSelect.value = String(chap);
    }
    step = 'verses';
    render();
    // Let the verse list render before reading it back.
    setTimeout(() => { if (step === 'verses') render(); }, 120);
  }

  function chooseVerse(verse) {
    selectedVerse = verse;
    const chapSelect = document.getElementById('bible-chap-select');
    if (chapSelect) chapSelect.value = String(selectedChapter);
    if (typeof handleChapterSelect === 'function') handleChapterSelect();
    setTimeout(() => {
      const row = verseRows().find((entry) => entry.verse === verse);
      if (row && row.node) row.node.click();
      closePicker();
    }, 160);
  }

  // Verse rows currently in the list, with the verse number each one starts on.
  function verseRows() {
    const container = document.getElementById('lyric-buttons');
    if (!container) return [];
    return [...container.querySelectorAll('.lyric-btn')].map((node) => {
      const sup = node.querySelector('.jo-verse-sup');
      const verse = sup ? parseInt(String(sup.textContent).trim(), 10) : NaN;
      return { node, verse };
    }).filter((entry) => Number.isFinite(entry.verse));
  }

  /* ── open / close ──────────────────────────────────────────────────── */

  function place() {
    const el_ = picker();
    const host = document.getElementById('editor-container');
    const list = document.getElementById('lyric-buttons');
    if (!el_ || !host || !list) return;
    const hostRect = host.getBoundingClientRect();
    const listRect = list.getBoundingClientRect();
    el_.style.top = Math.max(0, Math.round(listRect.top - hostRect.top)) + 'px';
    el_.style.height = Math.round(listRect.height) + 'px';
  }

  function isOpen() {
    const el_ = picker();
    return !!el_ && el_.classList.contains('open');
  }

  function openPicker() {
    const el_ = picker();
    if (!el_) return;
    const position = currentPosition();
    selectedBook = position ? position.book : (selectedBook || '');
    selectedChapter = position ? position.chapter : 0;
    selectedVerse = 0;
    step = 'books';
    filter = '';
    testamentTab = 'all';
    el_.classList.add('open');
    el_.setAttribute('aria-hidden', 'false');
    render();
    place();
    focusFilter();
  }

  function closePicker() {
    const el_ = picker();
    if (!el_) return;
    el_.classList.remove('open');
    el_.setAttribute('aria-hidden', 'true');
  }

  function toggle() {
    if (isOpen()) closePicker();
    else openPicker();
  }

  function bind() {
    const anchor = subtitle();
    const el_ = picker();
    if (!anchor || !el_ || el_.dataset.bound === '1') return;
    el_.dataset.bound = '1';

    anchor.addEventListener('click', (event) => {
      if (!anchor.classList.contains('is-pickable')) return;
      event.stopPropagation();
      toggle();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isOpen()) closePicker();
    });

    window.addEventListener('resize', () => { if (isOpen()) place(); });
  }

  window.toggleWorkspaceBiblePicker = toggle;
  window.openWorkspaceBiblePicker = openPicker;
  window.closeWorkspaceBiblePicker = closePicker;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})();
