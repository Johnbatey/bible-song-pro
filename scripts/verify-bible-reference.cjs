'use strict';

// Verifies js/panel/bible-reference.js and the panel's reference resolution
// against the real bundled KJV data in bibles/KJV.js.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const MODULE_PATH = path.join(ROOT, 'js/panel/bible-reference.js');
const BOOK_TABLES_PATH = path.join(ROOT, 'js/shared/bible-book-translations.js');
const IMPORT_MODULE_PATH = path.join(ROOT, 'js/shared/bible-import.js');
const KJV_PATH = path.join(ROOT, 'bibles/KJV.js');
const PANEL_STATE_PATH = path.join(ROOT, 'js/panel/state-and-storage.js');
const PANEL_RENDER_PATH = path.join(ROOT, 'js/panel/render-and-selection.js');

function loadReferenceModule() {
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(BOOK_TABLES_PATH, 'utf8'), sandbox, { filename: BOOK_TABLES_PATH });
  vm.runInContext(fs.readFileSync(MODULE_PATH, 'utf8'), sandbox, { filename: MODULE_PATH });
  if (!sandbox.window.BSPBibleRef) throw new Error('window.BSPBibleRef was not exposed');
  return sandbox.BSPBibleRef;
}

function decodeXml(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'");
}

function loadKjvChapters() {
  const code = fs.readFileSync(KJV_PATH, 'utf8');
  let registered = null;
  const sandbox = {
    window: {
      BSP_REGISTER_BUNDLED_BIBLE(version, xmlText) {
        registered = { version, xmlText };
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: KJV_PATH });
  if (!registered || registered.version !== 'KJV') throw new Error('KJV.js did not register KJV');

  const xml = registered.xmlText;
  const chapters = [];
  const bookRe = /<b n="([^"]+)">([\s\S]*?)<\/b>/g;
  let bookMatch;
  while ((bookMatch = bookRe.exec(xml))) {
    const book = decodeXml(bookMatch[1]);
    const bookXml = bookMatch[2];
    const chapterRe = /<c n="([^"]+)">([\s\S]*?)<\/c>/g;
    let chapterMatch;
    while ((chapterMatch = chapterRe.exec(bookXml))) {
      const chapter = decodeXml(chapterMatch[1]);
      const chapterXml = chapterMatch[2];
      let content = `[${book} ${chapter}]\n`;
      const verseRe = /<v n="([^"]+)">([\s\S]*?)<\/v>/g;
      let verseMatch;
      while ((verseMatch = verseRe.exec(chapterXml))) {
        content += `${decodeXml(verseMatch[1])} ${decodeXml(verseMatch[2].replace(/\s+/g, ' ').trim())}\n`;
      }
      chapters.push({
        title: `${book} ${chapter}`,
        content,
        version: 'KJV',
        book,
        chapter
      });
    }
  }
  if (!chapters.length) throw new Error('No KJV chapters parsed');
  return chapters;
}

/* Just enough of a DOM for the two builders the panel runs on the results
   list: a node that records its tag, its text and its children. */
function makeFakeNode(tag, text) {
  const node = {
    tag,
    text: text == null ? '' : String(text),
    className: '',
    title: '',
    innerText: '',
    dataset: {},
    style: {},
    attributes: {},
    children: [],
    parentElement: null,
    appendChild(child) {
      this.children.push(child);
      if (child && typeof child === 'object') child.parentElement = this;
      return child;
    },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; },
    getBoundingClientRect() { return { top: 0, left: 0, right: 120, bottom: 20, width: 120, height: 20 }; },
    closest() { return null; },
    classList: {
      add() {},
      remove() {},
      contains() { return false; },
      toggle() {}
    }
  };
  Object.defineProperty(node, 'textContent', {
    get() { return node.text; },
    set(value) { node.text = value == null ? '' : String(value); }
  });
  Object.defineProperty(node, 'innerHTML', {
    get() { return node.text; },
    set(value) { node.text = value == null ? '' : String(value); node.children.length = 0; }
  });
  return node;
}

function findChildren(node, predicate, out = []) {
  (node.children || []).forEach((child) => {
    if (predicate(child)) out.push(child);
    findChildren(child, predicate, out);
  });
  return out;
}

function flattenHighlight(fragment) {
  return fragment.children
    .map((child) => (child.tag === 'mark' ? `[${child.text}]` : child.text))
    .join('');
}

function createPanelSandbox(refApi, kjvChapters, extra = {}) {
  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    document: {
      readyState: 'complete',
      addEventListener: () => {},
      getElementById: (id) => (id === 'song-search' ? sandbox.__searchInput : null),
      querySelectorAll: () => [],
      body: {},
      createDocumentFragment: () => makeFakeNode('fragment'),
      createTextNode: (text) => makeFakeNode('text', text),
      createElement: (tag) => makeFakeNode(tag)
    },
    bibles: { KJV: kjvChapters, ...(extra.bibles || {}) },
    activeBibleVersion: extra.activeBibleVersion || 'KJV',
    bibleVersionMeta: extra.bibleVersionMeta || {},
    BSPBibleImport: extra.BSPBibleImport || undefined,
    sidebarTab: 'bible',
    currentItem: null,
    currentIndex: -1,
    lineCursor: 0,
    BSPBibleRef: refApi
  };
  sandbox.__searchInput = { value: '' };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  const panelSource = fs.readFileSync(PANEL_STATE_PATH, 'utf8');
  const wrapped = `${panelSource}

function normalizeBookName(name) {
  return normalizeSearchText(name).replace(/\\s+/g, ' ').trim();
}
function extractBookAndChapter(item) {
  if (!item) return { book: null, chap: null };
  const book = item.book || null;
  const chap = item.chapter || null;
  if (book && chap) return { book, chap };
  const title = item.title || '';
  const parts = title.split(' ');
  if (parts.length < 2) return { book: null, chap: null };
  const last = parts.pop();
  if (!/^\\d+$/.test(last)) return { book: title, chap: null };
  return { book: parts.join(' '), chap: last };
}
globalThis.__panelApi = {
  parseBibleReferenceQuery,
  isBibleReferenceQuery,
  findBibleReferenceChapter,
  findBibleReferenceMatches,
  normalizeSearchText
};`;
  vm.runInContext(wrapped, sandbox, { filename: PANEL_STATE_PATH });
  return sandbox;
}

function loadPanelApi(refApi, kjvChapters) {
  return createPanelSandbox(refApi, kjvChapters).__panelApi;
}

/* The real Enter handler from the panel, with the page machinery it drives
   stubbed: what it decides to project is what this records. */
function loadEnterHarness(refApi, kjvChapters) {
  const sandbox = createPanelSandbox(refApi, kjvChapters);
  vm.runInContext(fs.readFileSync(PANEL_RENDER_PATH, 'utf8'), sandbox, { filename: PANEL_RENDER_PATH });
  const calls = { projected: [], selected: [], anchors: [], recent: [] };
  const pagesFor = (item) => String(item.content || '')
    .split('\n')
    .filter((line) => /^\d+\s/.test(line))
    .map((line) => ({ raw: line, text: line, verseCount: 1, startVerse: line.split(' ')[0], tag: 'Scripture' }));
  sandbox.selectItem = (index, opts) => {
    calls.selected.push({ index, opts: opts || {} });
    sandbox.currentIndex = index;
    sandbox.currentItem = kjvChapters[index] || null;
  };
  sandbox.setBibleGroupAnchor = (verse) => { calls.anchors.push(String(verse)); return true; };
  sandbox.getPagesFromItem = (item) => pagesFor(item);
  sandbox.matchesVerseStart = (raw, verse) => {
    const match = String(raw || '').match(/^(\d+)/);
    return !!match && match[1] === String(verse);
  };
  sandbox.updateButtonView = () => {};
  sandbox.projectLive = (trigger, opts) => { calls.projected.push({ trigger, opts: opts || {} }); };
  sandbox.addBibleRecentReference = (entry) => { calls.recent.push(entry); };
  sandbox.buildBibleRefEntry = (book, chapter, verseStart, verseEnd, versionId) => ({
    book, chapter, verseStart, verseEnd, versionId
  });
  sandbox.shouldShortenBibleBooks = () => false;
  sandbox.shortenBibleBookName = (name) => name;
  sandbox.combineVersesIntoFlow = (lines) => lines.map((line) => `<sup>${line}</sup>`).join('');
  /* The Enter handler repaints the bar when no version is active; the real
     painter is kept aside so the bar itself can be tested. */
  sandbox.__renderVersionBar = sandbox.renderVersionBar;
  sandbox.renderVersionBar = () => {};
  sandbox.handleSearch = () => { calls.searched = true; };
  sandbox.saveToStorageDebounced = () => {};
  sandbox.biblePinnedVersions = null;
  sandbox.bibleVersionLabels = {};
  sandbox.window.BSP_BUNDLED_BIBLES = ['KJV', 'NASB', 'NKJV', 'NLT'];
  /* Deleting and renaming a translation reach the store and the live pointer;
     both are recorded rather than driven. */
  sandbox.idbDelete = () => Promise.resolve();
  sandbox.STORE_BIBLES = 'bibles';
  sandbox.saveState = () => {};
  sandbox.isLive = false;
  sandbox.scheduleLiveUpdate = () => {};
  sandbox.VERSION_COLORS = ['#0ea5e9', '#22d3ee', '#10b981', '#6366f1', '#f59e0b'];
  sandbox.versionPinsOpen = false;
  sandbox.bibleVersionMeta = {};
  sandbox.footerBibleVersionPopoverOpen = false;
  /* The bar and its editor are built from these two nodes; everything they
     call for side effects is stubbed so the structure is what is under test. */
  sandbox.__nodes = {
    'version-bar': makeFakeNode('div'),
    'version-pins-popover': makeFakeNode('div'),
    'version-pin-edit': makeFakeNode('button')
  };
  sandbox.document.getElementById = (id) => {
    if (id === 'song-search') return sandbox.__searchInput;
    return sandbox.__nodes[id] || null;
  };
  sandbox.document.body.appendChild = () => {};
  sandbox.window.innerWidth = 1280;
  sandbox.window.innerHeight = 800;
  sandbox.updateBibleLists = () => {};
  sandbox.updateDualVersionSelects = () => {};
  sandbox.updateDualVersionAvailability = () => {};
  sandbox.renderFooterBibleVersionPopover = () => {};
  sandbox.positionFooterBibleVersionPopover = () => {};
  sandbox.dualVersionModeEnabled = false;
  sandbox.dualVersionSecondaryId = null;
  sandbox.activeRatio = 'full';
  sandbox.formatBibleVersionLabel = (id) => id;
  return {
    calls,
    sandbox,
    enter(query) {
      calls.projected.length = 0;
      calls.selected.length = 0;
      calls.anchors.length = 0;
      calls.recent.length = 0;
      calls.searched = false;
      sandbox.__searchInput.value = query;
      sandbox.lineCursor = 0;
      let prevented = false;
      sandbox.handleSearchEnter({ key: 'Enter', preventDefault: () => { prevented = true; } });
      return {
        prevented,
        projected: calls.projected.slice(),
        selected: calls.selected.slice(),
        anchors: calls.anchors.slice(),
        recent: calls.recent.slice(),
        searched: calls.searched,
        lineCursor: sandbox.lineCursor
      };
    }
  };
}

/* The search box a live detection must not take, and the chapter edge the
   arrows walk into. The real functions from the panel, with the repaint they
   drive recorded rather than drawn. */
function loadSearchGuardHarness(refApi, kjvChapters) {
  const sandbox = createPanelSandbox(refApi, kjvChapters);
  const calls = { rendered: [], songs: [], buttons: 0, projected: [], selected: [] };
  const boxes = {
    'nav-mirror-search': { id: 'nav-mirror-search', value: '' },
    'song-search': { id: 'song-search', value: '' }
  };
  sandbox.__activeElement = null;
  sandbox.__boxes = boxes;
  sandbox.__nodes = { 'song-list': makeFakeNode('div') };
  sandbox.document.getElementById = (id) => {
    if (boxes[id]) return boxes[id];
    return sandbox.__nodes[id] || null;
  };
  Object.defineProperty(sandbox.document, 'activeElement', {
    get() { return sandbox.__activeElement; },
    configurable: true
  });
  vm.runInContext(fs.readFileSync(PANEL_RENDER_PATH, 'utf8'), sandbox, { filename: PANEL_RENDER_PATH });

  const pagesFor = (item) => String(item.content || '')
    .split('\n')
    .filter((line) => /^\d+\s/.test(line))
    .map((line) => ({ raw: line, text: line, verseCount: 1, startVerse: line.split(' ')[0], tag: 'Scripture' }));

  sandbox.getPagesFromItem = (item) => pagesFor(item);
  sandbox.matchesVerseStart = (raw, verse) => {
    const match = String(raw || '').match(/^(\d+)/);
    return !!match && match[1] === String(verse);
  };
  sandbox.getBibleItemKey = (item) => (item ? `${item.version}|${item.title}` : '');
  sandbox.setBibleGroupAnchor = () => true;
  sandbox.normalizeSongTranslationState = () => {};
  sandbox.syncSongEditorValue = () => {};
  sandbox.refreshSongTranslationActions = () => {};
  sandbox.getScheduleLineHint = () => null;
  sandbox.setLines = () => {};
  sandbox.enforceBibleModeRules = () => {};
  sandbox.maybeTranslateCurrentSongOnOpen = () => {};
  sandbox.scrollButtonsToTop = () => {};
  sandbox.saveToStorageDebounced = () => {};
  sandbox.renderVersionBar = () => {};
  sandbox.updateBibleLists = () => {};
  sandbox.updateButtonView = () => { calls.buttons += 1; };
  sandbox.projectLive = (trigger, opts) => { calls.projected.push({ trigger, opts: opts || {} }); };
  sandbox.pushLiveUpdate = () => true;
  sandbox.renderBibleSearchResults = (query) => { calls.rendered.push(String(query)); };
  sandbox.renderSongs = () => { calls.songs.push(sandbox.sidebarTab); };
  sandbox.setSearchValueForTab = (tab, value) => { sandbox.__stored = { tab, value }; };
  sandbox.getSearchValueForTab = (tab) => (sandbox.__stored && sandbox.__stored.tab === tab ? sandbox.__stored.value : '');
  sandbox.isLive = false;
  sandbox.livePointer = null;
  sandbox.liveLineCursor = 0;
  sandbox.buttonContextTab = 'bible';
  sandbox.sidebarTab = 'bible';
  sandbox.currentIndex = -1;
  sandbox.currentItem = null;
  sandbox.lineCursor = 0;
  sandbox.activeBibleVersion = 'KJV';

  return {
    calls,
    sandbox,
    boxes,
    focus(id) { sandbox.__activeElement = id ? boxes[id] : null; },
    reset() {
      calls.rendered.length = 0;
      calls.songs.length = 0;
      calls.buttons = 0;
      calls.projected.length = 0;
      calls.selected.length = 0;
      sandbox.__stored = null;
    },
    selectChapter(book, chapter) {
      const index = kjvChapters.findIndex((entry) => entry.book === book && String(entry.chapter) === String(chapter));
      sandbox.selectItem(index, { skipButtonView: true });
      return index;
    }
  };
}

/* The comparison column's verse, from the real panel module: a chapter the two
   translations number differently must not pair two different verses. */
function loadDualVerseHarness() {
  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    document: {
      readyState: 'complete',
      addEventListener: () => {},
      getElementById: () => null,
      querySelectorAll: () => [],
      body: {},
      createDocumentFragment: () => makeFakeNode('fragment'),
      createTextNode: (text) => makeFakeNode('text', text),
      createElement: (tag) => makeFakeNode(tag)
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/panel/songs-and-bible.js'), 'utf8'), sandbox, {
    filename: path.join(ROOT, 'js/panel/songs-and-bible.js')
  });
  const pagesFor = (item) => String(item.content || '')
    .split('\n')
    .filter((line) => /^\d+\s/.test(line))
    .map((line) => ({ raw: line, text: line, verseCount: 1, startVerse: line.split(' ')[0], tag: 'Scripture' }));
  sandbox.getPagesFromItem = (item) => pagesFor(item);
  sandbox.getIsBibleItem = (item) => !!(item && item.version);
  sandbox.extractBookAndChapter = (item) => ({ book: item.book || null, chap: item.chapter || null });
  sandbox.findBibleChapterIndex = (version, book, chap) => {
    const list = sandbox.bibles[version] || [];
    return list.findIndex((entry) => entry.book === book && String(entry.chapter) === String(chap));
  };
  sandbox.dualVersionModeEnabled = false;
  sandbox.dualVersionSecondaryId = null;
  sandbox.currentIndex = 0;
  const notice = { hidden: true, textContent: '' };
  sandbox.__notice = notice;
  const nodes = {
    'font-size-val': { value: '48' },
    'show-verse-nos': { checked: true },
    'show-version': { checked: false }
  };
  sandbox.__nodes = nodes;
  sandbox.document.getElementById = (id) => (id === 'dual-verse-notice' ? notice : (nodes[id] || null));
  sandbox.formatBibleVersionLabel = (id) => id;
  sandbox.schedule = [];
  sandbox.showToast = () => {};
  sandbox.saveState = () => {};
  sandbox.saveToStorageDebounced = () => {};
  sandbox.renderSongs = () => {};
  sandbox.__inserted = [];
  sandbox.insertIntoSchedule = (entry, opts) => { sandbox.__inserted.push({ entry, opts: opts || {} }); return { inserted: true }; };
  return sandbox;
}

function expectEqual(actual, expected, label) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected, label);
}function checkFields(actual, expected, label) {
  if (expected === null) {
    assert.strictEqual(actual, null, label);
    return;
  }
  assert.ok(actual && typeof actual === 'object', `${label}: expected an object`);
  Object.keys(expected).forEach((key) => {
    expectEqual(
      JSON.parse(JSON.stringify(actual[key])),
      JSON.parse(JSON.stringify(expected[key])),
      `${label}: ${key} expected ${JSON.stringify(expected[key])}, got ${JSON.stringify(actual[key])}`
    );
  });
}

function verseNumbersFor(kjvChapters, book, chapter) {
  const item = kjvChapters.find((entry) => entry.book === book && String(entry.chapter) === String(chapter));
  if (!item) throw new Error(`Missing ${book} ${chapter}`);
  return String(item.content || '')
    .split('\n')
    .map((line) => line.match(/^(\d+)\s+(.+)/))
    .filter(Boolean)
    .map((match) => match[1]);
}

function chapterIndexFor(kjvChapters, book, chapter) {
  return kjvChapters.findIndex((entry) => entry.book === book && String(entry.chapter) === String(chapter));
}

const failures = [];
let passed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failures.push({ name, message: error.message });
  }
}

const ref = loadReferenceModule();
const kjvChapters = loadKjvChapters();
const panelSandbox = createPanelSandbox(ref, kjvChapters);
const panel = panelSandbox.__panelApi;
const enter = loadEnterHarness(ref, kjvChapters);
const guard = loadSearchGuardHarness(ref, kjvChapters);
const dual = loadDualVerseHarness();

// ---------------------------------------------------------------------------
// Module: book normalisation and aliases
// ---------------------------------------------------------------------------

test('normalizeBookName maps Studio aliases and abbreviations', () => {
  const aliases = [
    ['Gen', 'Genesis'], ['Ge', 'Genesis'], ['Gn', 'Genesis'], ['genesis', 'Genesis'],
    ['Ps', 'Psalms'], ['Psa', 'Psalms'], ['Psalm', 'Psalms'], ['psalms', 'Psalms'],
    ['Jn', 'John'], ['Jhn', 'John'], ['John', 'John'],
    ['1 Cor', '1 Corinthians'], ['1Co', '1 Corinthians'], ['I Cor', '1 Corinthians'],
    ['First Corinthians', '1 Corinthians'], ['2 Cor', '2 Corinthians'],
    ['Song of Songs', 'Song of Solomon'], ['Song of Solomon', 'Song of Solomon'],
    ['Rev', 'Revelation'], ['Apocalypse', 'Revelation'],
    ['Génesis', 'Genesis'], ['Exodo', 'Exodus'],
    ['primera corintios', '1 Corinthians'], ['primera de corintios', '1 Corinthians'],
    ['segunda de timoteo', '2 Timothy'], ['tercera de juan', '3 John'],
    ['uno juan', '1 John']
  ];
  aliases.forEach(([input, expected]) => {
    assert.strictEqual(ref.normalizeBookName(input), expected, `normalizeBookName(${JSON.stringify(input)})`);
  });
  assert.strictEqual(ref.normalizeBookName('Not a book'), null);
  assert.strictEqual(ref.normalizeBookName('primera de todo'), null);
  assert.strictEqual(ref.normalizeBookName('uno más'), null);
});

test('normalizeBookName keeps accented localized names distinct from English aliases', () => {
  /* 'Jọn' is John in Igbo, Edo and Ika; folding the accent turns it into the
     English alias 'Jon', which is Jonah. The accent carries the identity. */
  assert.strictEqual(ref.normalizeBookName('Jọn'), 'John');
  assert.strictEqual(ref.normalizeBookName('Jon'), 'Jonah');
  assert.strictEqual(ref.normalizeBookName('Daniël'), 'Daniel');
  assert.strictEqual(ref.normalizeBookName('Génesis'), 'Genesis');
  assert.strictEqual(ref.normalizeBookName('Gênesis'), 'Genesis');
});

test('normalizeSearchText keeps combining marks so Sinhala book names stay apart', () => {
  const mark = panel.normalizeSearchText('මාක්');
  const micah = panel.normalizeSearchText('මීකා');
  assert.notStrictEqual(mark, micah);
  assert.ok(mark.includes('මාක්'), mark);
  assert.ok(micah.includes('මීකා'), micah);
});

const importApi = require(IMPORT_MODULE_PATH);
const bookTables = require(BOOK_TABLES_PATH).BIBLE_BOOK_TRANSLATIONS;

function localizedNamesFor(language) {
  const table = bookTables[language] || {};
  return Object.keys(table).map((number) => {
    const canonical = importApi.CANONICAL_BOOKS[Number(number) - 1];
    return { number: Number(number), code: canonical.code, name: table[number] };
  });
}

function localizedChaptersFor(language, versionId) {
  const names = localizedNamesFor(language);
  const byNumber = new Map(names.map((entry) => [entry.number, entry.name]));
  return kjvChapters.map((item) => {
    const canonical = importApi.matchCanonicalBook(item.book);
    const name = canonical ? (byNumber.get(canonical.number) || item.book) : item.book;
    return {
      ...item,
      version: versionId,
      book: name,
      title: `${name} ${item.chapter}`,
      content: String(item.content || '').replace(/^\[[^\]]+\]/, `[${name} ${item.chapter}]`)
    };
  });
}

function localizedPanel(language, versionId) {
  const names = localizedNamesFor(language);
  const chapters = localizedChaptersFor(language, versionId);
  const sandbox = createPanelSandbox(ref, kjvChapters, {
    bibles: { [versionId]: chapters },
    activeBibleVersion: versionId,
    bibleVersionMeta: { [versionId]: { localizedBookNames: names } },
    BSPBibleImport: importApi
  });
  return { panel: sandbox.__panelApi, names, chapters };
}

test('panel typed references resolve a localized version to its own book and chapter', () => {
  const igbo = localizedPanel('igbo', 'IGB');
  const igboQuery = igbo.panel.parseBibleReferenceQuery('Jọn 3:16');
  assert.strictEqual(igboQuery.canonicalBook, 'John');
  assert.strictEqual(igboQuery.chapterStart, 3);
  assert.strictEqual(igboQuery.verseStart, 16);
  const igboJohn = igbo.panel.findBibleReferenceChapter('IGB', 'Jọn 3:16');
  assert.strictEqual(igboJohn.chapterItem.book, 'Jọn');
  assert.strictEqual(igboJohn.chapter, '3');
  /* In an Igbo version, typing 'Jon' without the dot still means Jọn (John);
     Jonah is the version's own 'Jona'. */
  const igboJonAscii = igbo.panel.findBibleReferenceChapter('IGB', 'Jon 1:1');
  assert.strictEqual(igboJonAscii.chapterItem.book, 'Jọn');
  const igboJonah = igbo.panel.findBibleReferenceChapter('IGB', 'Jona 1:1');
  assert.strictEqual(igboJonah.chapterItem.book, 'Jona');

  const sinhala = localizedPanel('sinhala', 'SIN');
  const mark = sinhala.panel.findBibleReferenceChapter('SIN', 'මාක් 3:16');
  assert.strictEqual(mark.chapterItem.book, 'මාක්');
  assert.strictEqual(mark.chapter, '3');
  const micah = sinhala.panel.findBibleReferenceChapter('SIN', 'මීකා 1:1');
  assert.strictEqual(micah.chapterItem.book, 'මීකා');

  const estonian = localizedPanel('estonian', 'EST');
  const estonianJohn = estonian.panel.parseBibleReferenceQuery('Johannese 3:16');
  assert.strictEqual(estonianJohn.canonicalBook, 'John');
  const estonianFirst = estonian.panel.findBibleReferenceChapter('EST', 'Johannese 1 1:1');
  assert.strictEqual(estonianFirst.chapterItem.book, 'Johannese 1');
  assert.strictEqual(estonianFirst.chapter, '1');

  const tokPisin = localizedPanel('tok_pisin', 'TPI');
  const tokPisinJohn = tokPisin.panel.findBibleReferenceChapter('TPI', 'Jon 3:16');
  assert.strictEqual(tokPisinJohn.chapterItem.book, 'Jon');
  const tokPisinDeut = tokPisin.panel.findBibleReferenceChapter('TPI', 'Lo 1:1');
  assert.strictEqual(tokPisinDeut.chapterItem.book, 'Lo');

  const german = localizedPanel('german', 'GER');
  const germanFirst = german.panel.findBibleReferenceChapter('GER', '1. Johannes 3:16');
  assert.strictEqual(germanFirst.chapterItem.book, '1. Johannes');

  const ewe = localizedPanel('ewe', 'EWE');
  const eweGenesis = ewe.panel.findBibleReferenceChapter('EWE', '1 Mose 1:1');
  assert.strictEqual(eweGenesis.chapterItem.book, '1 Mose');
});

// ---------------------------------------------------------------------------
// Module: written and spoken reference forms
// ---------------------------------------------------------------------------

const parseCases = [
  {
    input: 'Gen 1:1',
    expected: {
      book: 'Genesis', bookInput: 'gen', chapterStart: 1, chapterEnd: 1,
      verseStart: 1, verseEnd: null, hasColon: true,
      isChapterQuery: false, isVersePrefixQuery: true,
      isRange: false, isVerseRange: false, isChapterRange: false,
      isList: false, isCrossChapter: false, isSpoken: false,
      displayRef: 'Genesis 1:1'
    }
  },
  {
    input: 'Ge 1:1',
    expected: { book: 'Genesis', chapterStart: 1, verseStart: 1, displayRef: 'Genesis 1:1' }
  },
  {
    input: 'Gn 1:1',
    expected: { book: 'Genesis', chapterStart: 1, verseStart: 1, displayRef: 'Genesis 1:1' }
  },
  {
    input: 'Ps 23',
    expected: {
      book: 'Psalms', bookInput: 'ps', chapterStart: 23, chapterEnd: 23,
      verseStart: null, verseEnd: null, hasColon: false,
      isChapterQuery: true, isVersePrefixQuery: false,
      isRange: false, isChapterRange: false, displayRef: 'Psalms 23'
    }
  },
  {
    input: 'Psalm 23',
    expected: { book: 'Psalms', chapterStart: 23, isChapterQuery: true, displayRef: 'Psalms 23' }
  },
  {
    input: 'Psa 23',
    expected: { book: 'Psalms', chapterStart: 23, isChapterQuery: true }
  },
  {
    input: 'Jn 3:16',
    expected: {
      book: 'John', bookInput: 'jn', chapterStart: 3, chapterEnd: 3,
      verseStart: 16, verseEnd: null, hasColon: true,
      isChapterQuery: false, isVersePrefixQuery: true,
      isRange: false, displayRef: 'John 3:16'
    }
  },
  {
    input: 'Jhn 3:16',
    expected: { book: 'John', chapterStart: 3, verseStart: 16 }
  },
  {
    input: '1 Cor 13:4',
    expected: {
      book: '1 Corinthians', bookInput: '1 cor', chapterStart: 13,
      verseStart: 4, verseEnd: null, isVersePrefixQuery: true
    }
  },
  {
    input: '1Co 13:4',
    expected: { book: '1 Corinthians', bookInput: '1co', chapterStart: 13, verseStart: 4 }
  },
  {
    input: 'I Cor 13:4',
    expected: { book: '1 Corinthians', chapterStart: 13, verseStart: 4 }
  },
  {
    input: 'First Corinthians 13:4',
    expected: { book: '1 Corinthians', chapterStart: 13, verseStart: 4 }
  },
  {
    input: '2 Cor 5:17',
    expected: { book: '2 Corinthians', chapterStart: 5, verseStart: 17 }
  },
  {
    input: 'Song of Solomon 2:1',
    expected: { book: 'Song of Solomon', chapterStart: 2, verseStart: 1 }
  },
  {
    input: 'Ps 23-24',
    expected: {
      book: 'Psalms', chapterStart: 23, chapterEnd: 24,
      verseStart: null, verseEnd: null,
      isChapterQuery: true, isChapterRange: true, isVerseRange: false,
      isRange: true, isList: false, isCrossChapter: false,
      displayRef: 'Psalms 23-24',
      ranges: [{ chapterStart: 23, chapterEnd: 24, verseStart: null, verseEnd: null }]
    }
  },
  {
    input: 'Ps 23–24',
    expected: { book: 'Psalms', chapterStart: 23, chapterEnd: 24, isChapterRange: true }
  },
  {
    input: 'John 3:16-18',
    expected: {
      book: 'John', chapterStart: 3, chapterEnd: 3,
      verseStart: 16, verseEnd: 18, hasColon: true,
      isChapterQuery: false, isVersePrefixQuery: true,
      isRange: true, isVerseRange: true, isChapterRange: false,
      isList: false, isCrossChapter: false,
      displayRef: 'John 3:16-18',
      ranges: [{ chapterStart: 3, chapterEnd: 3, verseStart: 16, verseEnd: 18 }]
    }
  },
  {
    input: 'John 3:16–18',
    expected: { book: 'John', chapterStart: 3, verseStart: 16, verseEnd: 18, isVerseRange: true }
  },
  {
    input: 'John 3.16',
    expected: {
      book: 'John', bookInput: 'john', chapterStart: 3, chapterEnd: 3,
      verseStart: 16, verseEnd: null, hasColon: true,
      isChapterQuery: false, isVersePrefixQuery: true,
      isRange: false, isVerseRange: false, isList: false,
      displayRef: 'John 3:16'
    }
  },
  {
    input: 'John 3,16',
    expected: {
      book: 'John', chapterStart: 3, chapterEnd: 3,
      verseStart: 16, verseEnd: null, hasColon: true,
      isRange: false, isList: false, displayRef: 'John 3:16'
    }
  },
  {
    input: '1. Samuel 3.16',
    expected: {
      book: '1 Samuel', bookInput: '1 samuel', chapterStart: 3,
      verseStart: 16, displayRef: '1 Samuel 3:16'
    }
  },
  {
    input: 'John 3.16-18',
    expected: {
      book: 'John', chapterStart: 3, verseStart: 16, verseEnd: 18,
      isVerseRange: true, isRange: true, displayRef: 'John 3:16-18'
    }
  },
  {
    input: 'Genesis 1.1-2.3',
    expected: {
      book: 'Genesis', chapterStart: 1, chapterEnd: 2,
      verseStart: 1, verseEnd: 3, isCrossChapter: true,
      displayRef: 'Genesis 1:1-2:3'
    }
  },
  {
    input: 'John 3.16,17',
    expected: {
      book: 'John', verseStart: 16, isList: true, isRange: true,
      verseNumbers: [16, 17], displayRef: 'John 3:16,17'
    }
  },
  {
    input: 'John 3:16,18',
    expected: {
      book: 'John', chapterStart: 3, chapterEnd: 3,
      verseStart: 16, verseEnd: null,
      isChapterQuery: false, isVersePrefixQuery: true,
      isRange: true, isList: true, isVerseRange: false,
      displayRef: 'John 3:16,18',
      verseNumbers: [16, 18],
      ranges: [
        { chapterStart: 3, chapterEnd: 3, verseStart: 16, verseEnd: 16 },
        { chapterStart: 3, chapterEnd: 3, verseStart: 18, verseEnd: 18 }
      ]
    }
  },
  {
    input: 'John 3:16, 18',
    expected: { book: 'John', verseStart: 16, isList: true, verseNumbers: [16, 18] }
  },
  {
    input: 'John 3:16-4:2',
    expected: {
      book: 'John', chapterStart: 3, chapterEnd: 4,
      verseStart: 16, verseEnd: 2,
      isChapterQuery: false, isVersePrefixQuery: true,
      isCrossChapter: true, isVerseRange: true, isRange: true,
      isChapterRange: false, isList: false,
      displayRef: 'John 3:16-4:2',
      ranges: [{ chapterStart: 3, chapterEnd: 4, verseStart: 16, verseEnd: 2 }]
    }
  },
  {
    input: 'jn 3 16',
    expected: {
      book: 'John', chapterStart: 3, verseStart: 16, verseEnd: null,
      hasColon: false, isChapterQuery: false, isVersePrefixQuery: true,
      displayRef: 'John 3:16'
    }
  },
  {
    input: 'jn 3 16-18',
    expected: { book: 'John', chapterStart: 3, verseStart: 16, verseEnd: 18, isVerseRange: true }
  },
  {
    input: 'John chapter 3 verse 16',
    expected: { book: 'John', chapterStart: 3, verseStart: 16, isChapterQuery: false }
  },
  {
    input: 'john three sixteen',
    expected: {
      book: 'John', chapterStart: 3, verseStart: 16, verseEnd: null,
      isChapterQuery: false, isVersePrefixQuery: true, isSpoken: true,
      displayRef: 'John 3:16'
    }
  },
  {
    input: 'first corinthians thirteen four to seven',
    expected: {
      book: '1 Corinthians', chapterStart: 13, chapterEnd: 13,
      verseStart: 4, verseEnd: 7, isVerseRange: true, isSpoken: true,
      displayRef: '1 Corinthians 13:4-7'
    }
  },
  {
    input: 'primera de corintios trece cuatro',
    expected: {
      book: '1 Corinthians', chapterStart: 13, verseStart: 4, verseEnd: null,
      isChapterQuery: false, isVersePrefixQuery: true, isSpoken: true,
      displayRef: '1 Corinthians 13:4'
    }
  },
  {
    input: 'segunda de timoteo tres dieciséis',
    expected: {
      book: '2 Timothy', chapterStart: 3, verseStart: 16, verseEnd: null,
      isChapterQuery: false, isVersePrefixQuery: true, isSpoken: true,
      displayRef: '2 Timothy 3:16'
    }
  },
  {
    input: 'tercera de juan uno dos',
    expected: {
      book: '3 John', chapterStart: 1, verseStart: 2, verseEnd: null,
      isChapterQuery: false, isVersePrefixQuery: true, isSpoken: true,
      displayRef: '3 John 1:2'
    }
  },
  {
    input: 'uno juan cuatro ocho',
    expected: {
      book: '1 John', chapterStart: 4, verseStart: 8, verseEnd: null,
      isChapterQuery: false, isVersePrefixQuery: true, isSpoken: true,
      displayRef: '1 John 4:8'
    }
  },
  {
    input: 'psalm twenty three',
    expected: {
      book: 'Psalms', chapterStart: 23, verseStart: null,
      isChapterQuery: true, isSpoken: true, displayRef: 'Psalms 23'
    }
  }
];

parseCases.forEach(({ input, expected }) => {
  test(`parseReference ${JSON.stringify(input)}`, () => {
    checkFields(ref.parseReference(input), expected, `parseReference(${JSON.stringify(input)})`);
  });
});

const invalidInputs = [
  '', '   ', 'hello world', 'John', 'John 0', 'John 3:0', 'John 3:18-16',
  'Ps 151', '1 Cor 17:1', 'John 3:16foo', 'John :16', '123 4', 'Zebra 3:1',
  'John 3:16-', 'Genesis 99:1', 'Psalm zero',
  'John 3:999', 'John 3:37', 'Ps 23:7', 'John 4:55', 'Genesis 50:27'
];
invalidInputs.forEach((input) => {
  test(`parseReference invalid ${JSON.stringify(input)} returns null`, () => {
    assert.strictEqual(ref.parseReference(input), null, `parseReference(${JSON.stringify(input)})`);
  });
});

// ---------------------------------------------------------------------------
// Module: a reference past the end of the canon is refused by name
// ---------------------------------------------------------------------------

test('referenceRefusal names the chapter or verse that does not exist', () => {
  assert.strictEqual(ref.referenceRefusal('John 3:999'), 'John 3:999 \u2014 John 3 has 36 verses');
  assert.strictEqual(ref.referenceRefusal('Ps 23:7'), 'Psalms 23:7 \u2014 Psalms 23 has 6 verses');
  assert.strictEqual(ref.referenceRefusal('John 99:1'), 'John 99:1 \u2014 John has 21 chapters');
  assert.strictEqual(ref.referenceRefusal('Genesis fifty one'), 'Genesis 51 \u2014 Genesis has 50 chapters');
  assert.strictEqual(ref.referenceRefusal('John 3:16'), null);
  assert.strictEqual(ref.referenceRefusal('Zebra 3:1'), null);
  assert.strictEqual(ref.referenceRefusal('faith'), null);
});

test('the verse counts are the King James counts, chapter for chapter', () => {
  /* The King James is the only translation the panel bundles, so the table is
     its own verse counts and the parser refuses a verse the King James does not
     have. Two chapters are where the other translations used to differ: 3 John 1
     carried 15 verses in NASB and Revelation 12 carried 18 in NLT. */
  assert.strictEqual(ref.chapterVerseCount('3 John', 1), 14);
  assert.strictEqual(ref.chapterVerseCount('Revelation', 12), 17);
  assert.ok(ref.parseReference('3 John 1:14'), 'KJV has 3 John 1:14');
  assert.ok(ref.parseReference('Numbers 1:54'), 'KJV has Numbers 1:54');
  assert.ok(ref.parseReference('Revelation 12:17'), 'KJV has Revelation 12:17');
  assert.strictEqual(ref.parseReference('3 John 1:15'), null, 'KJV has no 3 John 1:15');
  assert.strictEqual(ref.parseReference('Revelation 12:18'), null, 'KJV has no Revelation 12:18');
  assert.strictEqual(ref.parseReference('3 John 1:16'), null);
  assert.strictEqual(ref.chapterVerseCount('John', 3), 36);
  assert.strictEqual(ref.chapterVerseCount('Psalms', 119), 176);
  assert.strictEqual(ref.chapterVerseCount('John', 22), null);
});

test('the loose parse keeps a refused reference for a caller that can check', () => {
  const loose = ref.parseReferenceLoose('John 3:999');
  assert.ok(loose, 'expected the loose parse');
  assert.strictEqual(loose.displayRef, 'John 3:999');
  assert.strictEqual(loose.outOfRange, true);
  assert.strictEqual(ref.parseReferenceLoose('John 3:16').outOfRange, false);
  assert.strictEqual(ref.parseReferenceLoose('Zebra 3:1'), null);
  /* A translation imported with its own verse numbering reaches these through
     the loose parse, which is what the panel checks against the loaded version. */
  ['3 John 1:15', 'Revelation 12:18'].forEach((raw) => {
    const hit = ref.parseReferenceLoose(raw);
    assert.ok(hit, `expected the loose parse for ${raw}`);
    assert.strictEqual(hit.outOfRange, true, `${raw} is out of range for the King James`);
  });
});

// ---------------------------------------------------------------------------
// Module: extraction from free text
// ---------------------------------------------------------------------------

test('extractReferences finds multiple references in order', () => {
  const text = 'Read John 3:16-18 and Psalm 23, then 1 Cor 13:4-7.';
  const hits = ref.extractReferences(text);
  assert.strictEqual(hits.length, 3);
  expectEqual(hits.map((hit) => hit.book), ['John', 'Psalms', '1 Corinthians']);
  expectEqual(hits.map((hit) => hit.chapter), [3, 23, 13]);
  expectEqual(hits.map((hit) => hit.verseStart), [16, 1, 4]);
  expectEqual(hits.map((hit) => hit.verseEnd), [18, null, 7]);
  expectEqual(hits.map((hit) => hit.verseGiven), [true, false, true]);
  expectEqual(hits.map((hit) => hit.displayRef), ['John 3:16-18', 'Psalms 23', '1 Corinthians 13:4-7']);
  assert.ok(hits[0].matchEnd <= hits[1].matchStart);
  assert.ok(hits[1].matchEnd <= hits[2].matchStart);
  hits.forEach((hit) => {
    assert.strictEqual(text.slice(hit.matchStart, hit.matchEnd), hit.raw);
  });
});

test('extractReferences understands spoken and marker forms', () => {
  const hits = ref.extractReferences('Then john three sixteen and first corinthians thirteen four to seven, also Genesis 1:1.');
  expectEqual(hits.map((hit) => hit.book), ['John', '1 Corinthians', 'Genesis']);
  expectEqual(hits.map((hit) => hit.chapter), [3, 13, 1]);
  expectEqual(hits.map((hit) => hit.verseStart), [16, 4, 1]);
  expectEqual(hits.map((hit) => hit.verseEnd), [16, 7, 1]);
  const marked = ref.extractReferences('Turn to John chapter 3 verse 16.');
  assert.strictEqual(marked.length, 1);
  assert.strictEqual(marked[0].book, 'John');
  assert.strictEqual(marked[0].chapter, 3);
  assert.strictEqual(marked[0].verseStart, 16);
});

// ---------------------------------------------------------------------------
// Module: verbatim quote matching against KJV
// ---------------------------------------------------------------------------

test('findVerbatimQuotes finds John 3:16 from a quoted sentence', () => {
  const hits = ref.findVerbatimQuotes('For God so loved the world, that he gave his only begotten Son', kjvChapters);
  assert.ok(hits.length > 0, 'expected verbatim hits');
  assert.strictEqual(hits[0].book, 'John');
  assert.strictEqual(hits[0].chapter, 3);
  assert.strictEqual(hits[0].verse, 16);
  assert.strictEqual(hits[0].matchType, 'verbatim');
  assert.ok(hits[0].text.includes('For God so loved the world'));
  assert.ok(hits[0].confidence > 0.7);
});

test('findVerbatimQuotes finds Psalm 23:1 from a quoted sentence', () => {
  const hits = ref.findVerbatimQuotes('The LORD is my shepherd; I shall not want', kjvChapters);
  assert.ok(hits.length > 0, 'expected verbatim hits');
  assert.strictEqual(hits[0].book, 'Psalms');
  assert.strictEqual(hits[0].chapter, 23);
  assert.strictEqual(hits[0].verse, 1);
});

// ---------------------------------------------------------------------------
// Panel: parse contract and resolution against KJV
// ---------------------------------------------------------------------------

test('panel parseBibleReferenceQuery keeps the existing Book Chapter contract', () => {
  const parsed = panel.parseBibleReferenceQuery('Genesis 3');
  checkFields(parsed, {
    raw: 'Genesis 3',
    normalizedQuery: 'genesis 3',
    book: 'genesis',
    canonicalBook: 'Genesis',
    chapter: '3',
    versePrefix: '',
    hasColon: false,
    isChapterQuery: true,
    isVersePrefixQuery: false
  }, 'panel parse Genesis 3');
  const legacy = panel.parseBibleReferenceQuery('Genesis 3:1');
  checkFields(legacy, {
    raw: 'Genesis 3:1',
    normalizedQuery: 'genesis 3:1',
    book: 'genesis',
    chapter: '3',
    versePrefix: '1',
    hasColon: true,
    isChapterQuery: false,
    isVersePrefixQuery: true
  }, 'panel parse Genesis 3:1');
  const partial = panel.parseBibleReferenceQuery('Gene 3');
  checkFields(partial, {
    book: 'gene', chapter: '3', versePrefix: '', isChapterQuery: true, isVersePrefixQuery: false
  }, 'panel legacy partial book prefix');
  assert.strictEqual(panel.parseBibleReferenceQuery('hello world'), null);
  assert.strictEqual(panel.parseBibleReferenceQuery('Zebra 3:1'), null);
  assert.strictEqual(panel.isBibleReferenceQuery('hello world'), false);
  assert.strictEqual(panel.isBibleReferenceQuery('Psalm 23'), true);
});

test('panel parseBibleReferenceQuery resolves aliases and extends range fields', () => {
  const range = panel.parseBibleReferenceQuery('Jn 3:16-18');
  checkFields(range, {
    raw: 'Jn 3:16-18',
    book: 'jn',
    canonicalBook: 'John',
    chapter: '3',
    chapterStart: 3,
    chapterEnd: 3,
    versePrefix: '16',
    verseStart: 16,
    verseEnd: 18,
    hasColon: true,
    isChapterQuery: false,
    isVersePrefixQuery: true,
    isRange: true,
    isVerseRange: true,
    isChapterRange: false,
    isList: false,
    isCrossChapter: false
  }, 'panel parse Jn 3:16-18');

  const chapterRange = panel.parseBibleReferenceQuery('Ps 23-24');
  checkFields(chapterRange, {
    book: 'ps',
    canonicalBook: 'Psalms',
    chapter: '23',
    chapterStart: 23,
    chapterEnd: 24,
    versePrefix: '',
    hasColon: false,
    isChapterQuery: true,
    isVersePrefixQuery: false,
    isChapterRange: true,
    isRange: true
  }, 'panel parse Ps 23-24');

  const spoken = panel.parseBibleReferenceQuery('john three sixteen');
  checkFields(spoken, {
    book: 'john',
    canonicalBook: 'John',
    chapter: '3',
    versePrefix: '16',
    verseStart: 16,
    verseEnd: null,
    hasColon: false,
    isChapterQuery: false,
    isVersePrefixQuery: true,
    isSpoken: true
  }, 'panel parse john three sixteen');

  checkFields(panel.parseBibleReferenceQuery('Psalm 23'), {
    book: 'psalm', canonicalBook: 'Psalms', chapter: '23', versePrefix: '',
    isChapterQuery: true, isVersePrefixQuery: false
  }, 'panel parse Psalm 23');

  checkFields(panel.parseBibleReferenceQuery('1 Cor 13:4-7'), {
    book: '1 cor', canonicalBook: '1 Corinthians', chapter: '13',
    verseStart: 4, verseEnd: 7, versePrefix: '4', isVersePrefixQuery: true
  }, 'panel parse 1 Cor 13:4-7');

  assert.strictEqual(panel.parseBibleReferenceQuery('John 3:18-16'), null);
  assert.strictEqual(panel.parseBibleReferenceQuery('Ps 151'), null);
});

test('panel find matches resolves Jn 3:16-18 to only verses 16-18', () => {
  const parsed = panel.parseBibleReferenceQuery('Jn 3:16-18');
  const matches = panel.findBibleReferenceMatches(parsed, { versionId: 'KJV' });
  expectEqual(matches.map((entry) => entry.verse), ['16', '17', '18']);
  matches.forEach((entry) => {
    assert.strictEqual(entry.book, 'John');
    assert.strictEqual(entry.chapter, '3');
    assert.strictEqual(entry.chapterIndex, chapterIndexFor(kjvChapters, 'John', 3));
  });
});

test('panel find matches resolves verse lists to exactly those verses', () => {
  const parsed = panel.parseBibleReferenceQuery('John 3:16,18');
  const matches = panel.findBibleReferenceMatches(parsed, { versionId: 'KJV' });
  expectEqual(matches.map((entry) => entry.verse), ['16', '18']);
});

test('panel find matches resolves spoken and space references', () => {
  const spoken = panel.findBibleReferenceMatches(panel.parseBibleReferenceQuery('john three sixteen'), { versionId: 'KJV' });
  expectEqual(spoken.map((entry) => entry.verse), ['16']);
  assert.strictEqual(spoken[0].text, 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.');
  const spaced = panel.findBibleReferenceMatches(panel.parseBibleReferenceQuery('jn 3 16'), { versionId: 'KJV' });
  expectEqual(spaced.map((entry) => entry.verse), ['16']);
  const corinthians = panel.findBibleReferenceMatches(panel.parseBibleReferenceQuery('first corinthians thirteen four to seven'), { versionId: 'KJV' });
  expectEqual(corinthians.map((entry) => entry.verse), ['4', '5', '6', '7']);
  assert.strictEqual(corinthians[0].book, '1 Corinthians');
  assert.strictEqual(corinthians[0].chapter, '13');
});

test('panel resolves a single verse to exactly that verse', () => {
  const chapter = panel.findBibleReferenceMatches(panel.parseBibleReferenceQuery('John 3'), { versionId: 'KJV' });
  expectEqual(chapter.map((entry) => entry.verse), verseNumbersFor(kjvChapters, 'John', 3));
  const john = panel.findBibleReferenceMatches(panel.parseBibleReferenceQuery('John 3:1'), { versionId: 'KJV' });
  expectEqual(john.map((entry) => entry.verse), ['1']);
  const genesis = panel.findBibleReferenceMatches(panel.parseBibleReferenceQuery('Genesis 3:1'), { versionId: 'KJV' });
  expectEqual(genesis.map((entry) => entry.verse), ['1']);
  assert.ok(verseNumbersFor(kjvChapters, 'Genesis', 3).some((verse) => verse.startsWith('1') && verse !== '1'),
    'the chapter should still have verses that share the prefix, so the exact match is meaningful');
});

test('panel resolves chapter ranges across real KJV chapters', () => {
  const parsed = panel.parseBibleReferenceQuery('Ps 23-24');
  const chapterMatch = panel.findBibleReferenceChapter('KJV', parsed);
  assert.ok(chapterMatch, 'expected chapter range to resolve');
  expectEqual(chapterMatch.chapters.map((entry) => entry.chapter), ['23', '24']);
  expectEqual(chapterMatch.chapterIndexes, [
    chapterIndexFor(kjvChapters, 'Psalms', 23),
    chapterIndexFor(kjvChapters, 'Psalms', 24)
  ]);
  const matches = panel.findBibleReferenceMatches(parsed, { versionId: 'KJV' });
  const expected = [
    ...verseNumbersFor(kjvChapters, 'Psalms', 23).map((verse) => `23:${verse}`),
    ...verseNumbersFor(kjvChapters, 'Psalms', 24).map((verse) => `24:${verse}`)
  ];
  expectEqual(matches.map((entry) => `${entry.chapter}:${entry.verse}`), expected);
  assert.strictEqual(matches[0].book, 'Psalms');
  assert.strictEqual(matches[0].chapter, '23');
  assert.ok(matches.some((entry) => entry.chapter === '24'));
  assert.strictEqual(matches[matches.length - 1].chapter, '24');
  assert.strictEqual(matches[matches.length - 1].chapterIndex, chapterIndexFor(kjvChapters, 'Psalms', 24));
});

test('panel resolves cross-chapter spans across real KJV chapters', () => {
  const parsed = panel.parseBibleReferenceQuery('John 3:16-4:2');
  checkFields(parsed, {
    chapter: '3',
    chapterStart: 3,
    chapterEnd: 4,
    verseStart: 16,
    verseEnd: 2,
    versePrefix: '16',
    isCrossChapter: true,
    isVerseRange: true,
    isChapterRange: false
  }, 'panel parse John 3:16-4:2');
  const matches = panel.findBibleReferenceMatches(parsed, { versionId: 'KJV' });
  const john3 = verseNumbersFor(kjvChapters, 'John', 3);
  const john4 = verseNumbersFor(kjvChapters, 'John', 4);
  const expected = [
    ...john3.filter((verse) => Number(verse) >= 16).map((verse) => `3:${verse}`),
    ...john4.filter((verse) => Number(verse) <= 2).map((verse) => `4:${verse}`)
  ];
  assert.ok(expected.length > 2);
  expectEqual(matches.map((entry) => `${entry.chapter}:${entry.verse}`), expected);
  assert.strictEqual(matches[0].chapterIndex, chapterIndexFor(kjvChapters, 'John', 3));
  assert.strictEqual(matches[matches.length - 1].chapterIndex, chapterIndexFor(kjvChapters, 'John', 4));
  assert.ok(!matches.some((entry) => entry.chapter === '3' && entry.verse === '15'));
  assert.ok(!matches.some((entry) => entry.chapter === '4' && entry.verse === '3'));
});

// ---------------------------------------------------------------------------
// Panel: the passage a range projects
// ---------------------------------------------------------------------------

function passageFor(query) {
  const parsed = panel.parseBibleReferenceQuery(query);
  assert.ok(parsed, `expected ${query} to parse`);
  const matches = panel.findBibleReferenceMatches(parsed, { versionId: 'KJV' });
  assert.ok(matches.length, `expected ${query} to resolve verses`);
  const snapshot = ref.buildPassageSnapshot(matches, parsed.displayRef);
  assert.ok(snapshot, `expected a passage snapshot for ${query}`);
  return { parsed, matches, snapshot };
}

function verseTextFor(kjvChapters, book, chapter, verse) {
  const item = kjvChapters.find((entry) => entry.book === book && String(entry.chapter) === String(chapter));
  if (!item) throw new Error(`Missing ${book} ${chapter}`);
  const line = String(item.content || '').split('\n').find((entry) => entry.startsWith(`${verse} `));
  if (!line) throw new Error(`Missing ${book} ${chapter}:${verse}`);
  return line.slice(String(verse).length + 1);
}

test('passage snapshot carries every verse of a verse range', () => {
  const { snapshot } = passageFor('John 3:16-18');
  assert.strictEqual(snapshot.verseCount, 3);
  assert.strictEqual(snapshot.startVerse, '16');
  assert.strictEqual(snapshot.endVerse, '18');
  assert.strictEqual(snapshot.referenceLabel, 'John 3:16-18');
  const lines = snapshot.raw.split('\n');
  expectEqual(lines.map((line) => line.split(' ')[0]), ['16', '17', '18']);
  expectEqual(lines, [16, 17, 18].map((verse) => `${verse} ${verseTextFor(kjvChapters, 'John', 3, verse)}`));
});

test('passage snapshot carries both chapters of a chapter range', () => {
  const { snapshot } = passageFor('Ps 23-24');
  const psalm23 = verseNumbersFor(kjvChapters, 'Psalms', 23);
  const psalm24 = verseNumbersFor(kjvChapters, 'Psalms', 24);
  assert.strictEqual(snapshot.verseCount, psalm23.length + psalm24.length);
  assert.strictEqual(snapshot.startVerse, '1');
  assert.strictEqual(snapshot.endVerse, psalm24[psalm24.length - 1]);
  assert.strictEqual(snapshot.referenceLabel, 'Psalms 23-24');
  const lines = snapshot.raw.split('\n');
  assert.strictEqual(lines.length, psalm23.length + psalm24.length);
  assert.ok(lines[0].includes('The LORD is my shepherd'));
  assert.ok(lines[psalm23.length - 1].includes(verseTextFor(kjvChapters, 'Psalms', 23, psalm23[psalm23.length - 1])));
  assert.ok(lines[psalm23.length].startsWith('1 '));
  assert.ok(lines[lines.length - 1].startsWith(`${psalm24[psalm24.length - 1]} `));
});

test('passage snapshot trims a span that crosses the chapter break', () => {
  const { snapshot } = passageFor('John 3:16-4:2');
  const john3 = verseNumbersFor(kjvChapters, 'John', 3).filter((verse) => Number(verse) >= 16);
  const john4 = verseNumbersFor(kjvChapters, 'John', 4).filter((verse) => Number(verse) <= 2);
  assert.strictEqual(snapshot.verseCount, john3.length + john4.length);
  assert.strictEqual(snapshot.startVerse, '16');
  assert.strictEqual(snapshot.endVerse, '2');
  assert.strictEqual(snapshot.referenceLabel, 'John 3:16-4:2');
  const lines = snapshot.raw.split('\n');
  assert.ok(lines[0].startsWith('16 '));
  assert.ok(lines[john3.length - 1].startsWith(`${john3[john3.length - 1]} `));
  assert.ok(lines[john3.length].startsWith('1 '));
  assert.ok(lines[lines.length - 1].startsWith('2 '));
  assert.ok(!lines.some((line) => line.startsWith('15 ')));
  assert.ok(!lines.some((line) => line.startsWith('3 ')));
});

test('passage snapshot keeps a verse list in order', () => {
  const { snapshot } = passageFor('John 3:16,18');
  assert.strictEqual(snapshot.verseCount, 2);
  assert.strictEqual(snapshot.startVerse, '16');
  assert.strictEqual(snapshot.endVerse, '18');
  assert.strictEqual(snapshot.referenceLabel, 'John 3:16,18');
  expectEqual(snapshot.raw.split('\n').map((line) => line.split(' ')[0]), ['16', '18']);
});

test('passage snapshot sorts verses by chapter then verse', () => {
  const snapshot = ref.buildPassageSnapshot([
    { book: 'John', chapter: '4', verse: '2', text: 'b' },
    { book: 'John', chapter: '3', verse: '36', text: 'a' },
    { book: 'John', chapter: '4', verse: '1', text: 'c' }
  ], 'John 3:36-4:2');
  expectEqual(snapshot.raw.split('\n'), ['36 a', '1 c', '2 b']);
  assert.strictEqual(snapshot.verseCount, 3);
  assert.strictEqual(snapshot.startVerse, '36');
  assert.strictEqual(snapshot.endVerse, '2');
  assert.strictEqual(ref.buildPassageSnapshot([], 'John 3:16'), null);
  assert.strictEqual(ref.buildPassageSnapshot(null), null);
});

// ---------------------------------------------------------------------------
// Panel: a refused reference
// ---------------------------------------------------------------------------

test('panel refuses a verse the loaded version does not have', () => {
  assert.strictEqual(panel.parseBibleReferenceQuery('John 3:999'), null);
  assert.strictEqual(panel.parseBibleReferenceQuery('Ps 23:7'), null);
  assert.ok(panel.parseBibleReferenceQuery('John 3:36'));
});

test('panel takes a refused reference when the loaded version has the verse', () => {
  const verses = Array.from({ length: 16 }, (_, index) => `${index + 1} verse ${index + 1}`);
  panelSandbox.bibles.WIDER = [{
    title: '3 John 1',
    book: '3 John',
    chapter: '1',
    version: 'WIDER',
    content: `[3 John 1]\n${verses.join('\n')}`
  }];
  panelSandbox.activeBibleVersion = 'WIDER';
  try {
    const parsed = panel.parseBibleReferenceQuery('3 John 1:16');
    assert.ok(parsed, 'expected the loaded version to answer 3 John 1:16');
    assert.strictEqual(parsed.canonicalBook, '3 John');
    assert.strictEqual(parsed.verseStart, 16);
    assert.strictEqual(panel.parseBibleReferenceQuery('3 John 1:17'), null);
  } finally {
    delete panelSandbox.bibles.WIDER;
    panelSandbox.activeBibleVersion = 'KJV';
  }
  assert.strictEqual(panel.parseBibleReferenceQuery('3 John 1:16'), null);
});

// ---------------------------------------------------------------------------
// Panel: the version bar and the results list
// ---------------------------------------------------------------------------

test('the version bar offers five pins the operator can order', () => {
  const box = enter.sandbox;
  const added = ['NKJV', 'NASB', 'NLT', 'ESV'];
  added.forEach((id) => { box.bibles[id] = kjvChapters; });
  try {
    expectEqual(box.getPinnedBibleVersions(), ['KJV', 'NKJV', 'NASB', 'NLT', 'ESV']);
    box.unpinBibleVersion('NKJV');
    expectEqual(box.getPinnedBibleVersions(), ['KJV', 'NASB', 'NLT', 'ESV']);
    box.moveBiblePin(2, -1);
    expectEqual(box.getPinnedBibleVersions(), ['KJV', 'NLT', 'NASB', 'ESV']);
    box.moveBiblePin(0, -1);
    expectEqual(box.getPinnedBibleVersions(), ['KJV', 'NLT', 'NASB', 'ESV']);
    box.pinBibleVersion('NKJV');
    expectEqual(box.getPinnedBibleVersions(), ['KJV', 'NLT', 'NASB', 'ESV', 'NKJV']);
    box.pinBibleVersion('KJV');
    expectEqual(box.getPinnedBibleVersions(), ['KJV', 'NLT', 'NASB', 'ESV', 'NKJV']);
    box.bibles.ASV = kjvChapters;
    box.pinBibleVersion('ASV');
    expectEqual(box.getPinnedBibleVersions(), ['KJV', 'NLT', 'NASB', 'ESV', 'NKJV']);
    delete box.bibles.NLT;
    expectEqual(box.getPinnedBibleVersions(), ['KJV', 'NASB', 'ESV', 'NKJV']);
  } finally {
    added.forEach((id) => { delete box.bibles[id]; });
    delete box.bibles.ASV;
    box.biblePinnedVersions = null;
  }
  expectEqual(box.getPinnedBibleVersions(), ['KJV']);
});

test('a translation the bundle no longer carries is named, not swapped in silence', () => {
  const box = enter.sandbox;
  /* The bundle ships the King James only. A saved pin on a translation that is
     gone drops out of the bar and is recorded, so the notice can say which one
     went instead of the operator finding a different Bible on screen. */
  box.biblePinnedVersions = ['KJV', 'NKJV'];
  try {
    expectEqual(box.getPinnedBibleVersions(), ['KJV']);
    /* Array.from copies out of the sandbox realm, so deepStrictEqual compares
       values rather than two different Array prototypes. */
    const retired = Array.from(box.getRetiredBibleVersions());
    assert.ok(retired.includes('NKJV'), 'NKJV is recorded so the notice can name it');
    assert.ok(!retired.includes('KJV'), 'a translation that is loaded is never recorded');
    box.getPinnedBibleVersions();
    expectEqual(box.getRetiredBibleVersions(), retired, 'the same name is recorded once');
    box.noteRetiredBibleVersion('KJV');
    expectEqual(box.getRetiredBibleVersions(), retired, 'a loaded translation is never recorded');
  } finally {
    box.biblePinnedVersions = null;
  }
});

test('the version bar builds five pills, the editor button and Manage', () => {
  const box = enter.sandbox;
  const added = ['NKJV', 'NASB', 'NLT', 'ESV', 'ASV'];
  added.forEach((id) => { box.bibles[id] = kjvChapters; });
  try {
    box.__renderVersionBar();
    const bar = box.__nodes['version-bar'];
    assert.strictEqual(bar.children.length, 1, 'one row');
    const row = bar.children[0];
    const pills = row.children.filter((child) => child.className.startsWith('version-wrapper'));
    assert.strictEqual(pills.length, 5, 'five pills');
    expectEqual(pills.map((pill) => pill.children[0].innerText), ['KJV', 'NKJV', 'NASB', 'NLT', 'ESV']);
    const edit = row.children[row.children.length - 2];
    assert.strictEqual(edit.id, 'version-pin-edit');
    assert.strictEqual(edit.getAttribute('aria-label'), 'Choose fast versions');
    const manage = row.children[row.children.length - 1];
    assert.strictEqual(manage.id, 'version-manage-btn');
    assert.strictEqual(manage.textContent, 'Manage');
    assert.strictEqual(manage.getAttribute('aria-haspopup'), 'dialog');

    box.toggleVersionPinsPopover(true);
    const pop = box.__nodes['version-pins-popover'];
    const rows = findChildren(pop, (child) => child.dataset && child.dataset.pinRow != null);
    assert.strictEqual(rows.length, 5, 'five slots in the editor');
    expectEqual(rows.map((rowNode) => rowNode.dataset.pinVersion), ['KJV', 'NKJV', 'NASB', 'NLT', 'ESV']);
    const slotButtons = findChildren(pop, (child) => child.className === 'pin-slot-btn');
    assert.strictEqual(slotButtons.length, 15, 'up, down and remove on each slot');
    assert.strictEqual(slotButtons[0].disabled, true, 'the first slot cannot move up');
    assert.strictEqual(findChildren(pop, (child) => child.dataset && child.dataset.pinAdd != null).length, 0,
      'a full bar offers no add control');
    assert.ok(findChildren(pop, (child) => child.textContent === '5 of 5').length, 'the editor reports five of five');

    box.unpinBibleVersion('NKJV');
    box.toggleVersionPinsPopover(true);
    const afterRows = findChildren(pop, (child) => child.dataset && child.dataset.pinRow != null);
    assert.strictEqual(afterRows.length, 4, 'four slots after a removal');
    assert.strictEqual(findChildren(pop, (child) => child.dataset && child.dataset.pinAdd != null).length, 1,
      'the freed slot offers the add control');
    box.toggleVersionPinsPopover(false);
  } finally {
    added.forEach((id) => { delete box.bibles[id]; });
    box.biblePinnedVersions = null;
  }
});

test('the results list marks each word of the query', () => {
  const box = enter.sandbox;
  assert.strictEqual(
    flattenHighlight(box.buildHighlightedText('For God so loved the world', ['god', 'loved'])),
    'For [God] so [loved] the world'
  );
  assert.strictEqual(
    flattenHighlight(box.buildHighlightedText('For God so loved the world', ['God'])),
    'For [God] so loved the world'
  );
  assert.strictEqual(
    flattenHighlight(box.buildHighlightedText('For God so loved the world', [])),
    'For God so loved the world'
  );
  assert.strictEqual(
    flattenHighlight(box.buildHighlightedText('a.b*c', ['a.b*c'])),
    '[a.b*c]'
  );
  assert.strictEqual(
    flattenHighlight(box.buildHighlightedText('nothing here', ['zzz'])),
    'nothing here'
  );
});

// ---------------------------------------------------------------------------
// Panel: what Enter puts on the wall
// ---------------------------------------------------------------------------

test('Enter projects a verse range as one passage', () => {
  const result = enter.enter('John 3:16-18');
  assert.strictEqual(result.prevented, true);
  assert.strictEqual(result.projected.length, 1);
  const snapshot = result.projected[0].opts.passageSnapshot;
  assert.ok(snapshot, 'expected a passage snapshot');
  assert.strictEqual(snapshot.verseCount, 3);
  assert.strictEqual(snapshot.startVerse, '16');
  assert.strictEqual(snapshot.endVerse, '18');
  assert.strictEqual(snapshot.referenceLabel, 'John 3:16-18');
  expectEqual(snapshot.raw.split('\n').map((line) => line.split(' ')[0]), ['16', '17', '18']);
  assert.ok(snapshot.text.includes('<sup>16 '), 'expected the passage text to carry verse 16');
  assert.strictEqual(result.selected[0].index, chapterIndexFor(kjvChapters, 'John', 3));
  assert.strictEqual(result.lineCursor, 15);
  expectEqual(result.anchors, ['16']);
});

test('Enter projects a chapter range as one passage', () => {
  const result = enter.enter('Ps 23-24');
  assert.strictEqual(result.prevented, true);
  const snapshot = result.projected[0].opts.passageSnapshot;
  assert.ok(snapshot, 'expected a passage snapshot');
  assert.strictEqual(snapshot.verseCount, verseNumbersFor(kjvChapters, 'Psalms', 23).length
    + verseNumbersFor(kjvChapters, 'Psalms', 24).length);
  assert.strictEqual(snapshot.referenceLabel, 'Psalms 23-24');
  assert.strictEqual(result.selected[0].index, chapterIndexFor(kjvChapters, 'Psalms', 23));
  assert.strictEqual(result.lineCursor, 0);
});

test('Enter projects a span that crosses the chapter break', () => {
  const result = enter.enter('John 3:16-4:2');
  assert.strictEqual(result.prevented, true);
  const snapshot = result.projected[0].opts.passageSnapshot;
  assert.ok(snapshot, 'expected a passage snapshot');
  assert.strictEqual(snapshot.verseCount, 23);
  assert.strictEqual(snapshot.referenceLabel, 'John 3:16-4:2');
  assert.strictEqual(result.selected[0].index, chapterIndexFor(kjvChapters, 'John', 3));
  assert.strictEqual(result.lineCursor, 15);
});

test('Enter projects the first verse of a chapter on its own', () => {
  const result = enter.enter('John 3');
  assert.strictEqual(result.prevented, true);
  assert.strictEqual(result.projected.length, 1);
  assert.strictEqual(result.projected[0].opts.passageSnapshot, undefined);
  assert.strictEqual(result.selected[0].index, chapterIndexFor(kjvChapters, 'John', 3));
  assert.strictEqual(result.lineCursor, 0);
  expectEqual(result.anchors, ['1']);
  expectEqual(result.recent.map((entry) => [entry.verseStart, entry.verseEnd]), [['1', null]]);
});

test('Enter projects a single verse written with a dot or a comma', () => {
  ['John 3.16', 'John 3,16', '1. Samuel 3.16'].forEach((query) => {
    const result = enter.enter(query);
    assert.strictEqual(result.prevented, true, `${query} should be handled`);
    assert.strictEqual(result.projected.length, 1, `${query} should project`);
    assert.strictEqual(result.projected[0].opts.passageSnapshot, undefined, `${query} is one verse`);
    const book = query.startsWith('1.') ? '1 Samuel' : 'John';
    assert.strictEqual(result.selected[0].index, chapterIndexFor(kjvChapters, book, 3), `${query} chapter`);
    assert.strictEqual(result.lineCursor, 15, `${query} verse 16 page`);
    expectEqual(result.anchors, ['16'], `${query} anchor`);
  });
});

test('Enter does not project a verse that does not exist', () => {
  const result = enter.enter('John 3:999');
  assert.strictEqual(result.projected.length, 0);
  assert.strictEqual(result.searched, true);
});

test('Enter gives a passage its comparison translation in dual mode', () => {
  enter.sandbox.dualVersionModeEnabled = true;
  enter.sandbox.dualVersionSecondaryId = 'KJV';
  try {
    const result = enter.enter('John 3:16-18');
    const snapshot = result.projected[0].opts.passageSnapshot;
    assert.ok(snapshot.dualSnapshot, 'expected a comparison snapshot');
    assert.strictEqual(snapshot.dualSnapshot.version, 'KJV');
    assert.strictEqual(snapshot.dualSnapshot.verseCount, 3);
    assert.strictEqual(snapshot.dualSnapshot.referenceLabel, 'John 3:16-18 (KJV)');
    expectEqual(snapshot.dualSnapshot.raw, snapshot.raw);
    const single = enter.enter('John 3:16');
    assert.strictEqual(single.projected[0].opts.passageSnapshot, undefined);
  } finally {
    enter.sandbox.dualVersionModeEnabled = false;
    enter.sandbox.dualVersionSecondaryId = null;
  }
});

// ---------------------------------------------------------------------------
// The search box a live detection must not take (row 4.18)
// ---------------------------------------------------------------------------

test('the box counts as focused through either input', () => {
  guard.focus('nav-mirror-search');
  assert.strictEqual(guard.sandbox.isBibleSearchBoxFocused(), true, 'the nav mirror is the box while the sidebar is closed');
  guard.focus('song-search');
  assert.strictEqual(guard.sandbox.isBibleSearchBoxFocused(), true, "the sidebar's own input is the box too");
  guard.focus(null);
  assert.strictEqual(guard.sandbox.isBibleSearchBoxFocused(), false, 'nothing focused is not typing');
});

test('a detection puts a reference query and its results back', () => {
  guard.reset();
  guard.boxes['song-search'].value = 'John 3:16';
  guard.boxes['nav-mirror-search'].value = 'John 3:16';
  guard.sandbox.restoreBibleSearchAfterDetection('bible', 'John 3:16');
  assert.strictEqual(guard.boxes['song-search'].value, 'John 3:16', 'the sidebar input keeps the reference');
  assert.strictEqual(guard.boxes['nav-mirror-search'].value, 'John 3:16', 'the nav mirror keeps it too');
  expectEqual(guard.calls.rendered, ['John 3:16'], 'the reference results are re-rendered from the box');
  expectEqual(guard.calls.songs, [], 'the chapter list is not what the operator is looking at');
  expectEqual(guard.sandbox.__stored, { tab: 'bible', value: 'John 3:16' }, "the tab's own query is kept");
});

test('a detection on another tab keeps that tab\'s search', () => {
  guard.reset();
  guard.sandbox.sidebarTab = 'songs';
  guard.boxes['song-search'].value = 'amazing';
  guard.boxes['nav-mirror-search'].value = 'amazing';
  guard.sandbox.restoreBibleSearchAfterDetection('songs', 'amazing');
  assert.strictEqual(guard.boxes['nav-mirror-search'].value, 'amazing', 'the song search is not replaced by the Bible tab\'s');
  expectEqual(guard.calls.songs, ['songs'], 'the song results are re-rendered');
  expectEqual(guard.calls.rendered, [], 'no Bible results are drawn on the songs tab');
  guard.sandbox.sidebarTab = 'bible';
});

test('a selection can name the Bible list while another tab is in front', () => {
  guard.sandbox.sidebarTab = 'songs';
  guard.sandbox.buttonContextTab = 'songs';
  const index = chapterIndexFor(kjvChapters, 'Psalms', 23);
  guard.sandbox.selectItem(index, { skipButtonView: true, list: kjvChapters });
  assert.strictEqual(guard.sandbox.currentItem.title, 'Psalms 23', 'the Bible chapter is selected, not a song');
  assert.strictEqual(guard.sandbox.currentIndex, index);
  guard.sandbox.sidebarTab = 'bible';
  guard.sandbox.buttonContextTab = 'bible';
});

test('out of the box, a detection takes the search with it', () => {
  guard.reset();
  guard.sandbox.sidebarTab = 'bible';
  guard.boxes['song-search'].value = 'John 3:16';
  guard.boxes['nav-mirror-search'].value = 'John 3:16';
  guard.sandbox.__stored = { tab: 'bible', value: 'John 3:16' };
  guard.sandbox.clearBibleSearchForDetection();
  assert.strictEqual(guard.boxes['song-search'].value, '', 'the sidebar input is cleared');
  assert.strictEqual(guard.boxes['nav-mirror-search'].value, '', 'the nav mirror is cleared');
  expectEqual(guard.sandbox.__stored, { tab: 'bible', value: '' }, "the tab's stored query is cleared");
  expectEqual(guard.calls.songs, ['bible'], 'the list is redrawn on the detected chapter');
});

// ---------------------------------------------------------------------------
// Arrows step verses, and walk into the next chapter at the edge (row 4.13)
// ---------------------------------------------------------------------------

test('stepping past the last verse of a chapter enters the next one', () => {
  guard.sandbox.sidebarTab = 'bible';
  guard.sandbox.buttonContextTab = 'bible';
  const genesis1 = guard.selectChapter('Genesis', 1);
  const pages = guard.sandbox.getPagesFromItem(guard.sandbox.currentItem, true);
  guard.sandbox.lineCursor = pages.length - 1;
  const stepped = guard.sandbox.stepBibleChapter(1);
  assert.strictEqual(stepped, true, 'the step is taken');
  assert.strictEqual(guard.sandbox.currentItem.title, 'Genesis 2', 'the next chapter is selected');
  assert.strictEqual(guard.sandbox.currentIndex, genesis1 + 1);
  assert.strictEqual(guard.sandbox.lineCursor, 0, 'it lands on the first verse of the new chapter');
});

test('stepping back from the first verse enters the previous chapter at its end', () => {
  guard.sandbox.sidebarTab = 'bible';
  guard.sandbox.buttonContextTab = 'bible';
  const genesis2 = guard.selectChapter('Genesis', 2);
  guard.sandbox.lineCursor = 0;
  const stepped = guard.sandbox.stepBibleChapter(-1);
  assert.strictEqual(stepped, true, 'the step is taken');
  assert.strictEqual(guard.sandbox.currentItem.title, 'Genesis 1', 'the previous chapter is selected');
  assert.strictEqual(guard.sandbox.currentIndex, genesis2 - 1);
  const pages = guard.sandbox.getPagesFromItem(guard.sandbox.currentItem, true);
  assert.strictEqual(guard.sandbox.lineCursor, pages.length - 1, 'it lands on the last verse of the previous chapter');
});

test('the first chapter has nothing before it and the last nothing after', () => {
  guard.sandbox.sidebarTab = 'bible';
  guard.sandbox.buttonContextTab = 'bible';
  guard.sandbox.selectItem(0, { skipButtonView: true });
  assert.strictEqual(guard.sandbox.stepBibleChapter(-1), false, 'Genesis 1 has no previous chapter');
  assert.strictEqual(guard.sandbox.currentItem.title, 'Genesis 1', 'and the selection does not move');
  guard.sandbox.selectItem(kjvChapters.length - 1, { skipButtonView: true });
  assert.strictEqual(guard.sandbox.stepBibleChapter(1), false, 'Revelation 22 has no next chapter');
});

test('a song stops at its own last line instead of walking into a chapter', () => {
  guard.sandbox.sidebarTab = 'songs';
  guard.sandbox.buttonContextTab = 'songs';
  guard.sandbox.currentItem = { title: 'Amazing Grace', content: 'one\ntwo', id: 'song-1' };
  guard.sandbox.currentIndex = 0;
  guard.sandbox.lineCursor = 1;
  assert.strictEqual(guard.sandbox.stepBibleChapter(1), false, 'a song is not a Bible chapter');
});

// ---------------------------------------------------------------------------
// The comparison column's verse (row 4.9)
// ---------------------------------------------------------------------------

test('the comparison column is found by verse number, not by page position', () => {
  /* 3 John 1: fourteen verses in the KJV, fifteen in the NASB. */
  const kjv = { version: 'KJV', book: '3 John', chapter: '1', title: '3 John 1', content: Array.from({ length: 14 }, (_, i) => `${i + 1} kjv ${i + 1}`).join('\n') };
  const nasb = { version: 'NASB', book: '3 John', chapter: '1', title: '3 John 1', content: Array.from({ length: 15 }, (_, i) => `${i + 1} nasb ${i + 1}`).join('\n') };
  dual.bibles = { KJV: [kjv], NASB: [nasb] };
  const resolved = dual.resolveDualSecondaryPage(nasb, '14', 13);
  assert.strictEqual(resolved.missing, false, 'the NASB has a verse 14');
  assert.strictEqual(resolved.page.startVerse, '14', 'and it is the one with that number');
  assert.ok(/nasb 14/.test(resolved.page.raw), `the row is the NASB's own verse 14, got ${resolved.page.raw}`);
});

test('the comparison column is the same chapter, not the chapter in that position', () => {
  /* An imported library orders its books its own way: this one puts the Psalms
     first, so the KJV's Genesis sits where its 3 John does. */
  const kjv = [
    { version: 'KJV', book: 'Genesis', chapter: '1', title: 'Genesis 1', content: '1 In the beginning' },
    { version: 'KJV', book: 'Genesis', chapter: '2', title: 'Genesis 2', content: '1 Thus the heavens' },
    { version: 'KJV', book: '3 John', chapter: '1', title: '3 John 1', content: '1 The elder unto the wellbeloved Gaius' }
  ];
  const pulpit = [
    { version: 'PULPIT', book: 'Psalms', chapter: '23', title: 'Psalms 23', content: '1 The LORD is my shepherd' },
    { version: 'PULPIT', book: '3 John', chapter: '1', title: '3 John 1', content: '1 The elder unto the wellbeloved Gaius' }
  ];
  dual.bibles = { KJV: kjv, PULPIT: pulpit };
  const index = dual.findDualSecondaryChapterIndex('KJV', pulpit[1], { index: 1 });
  assert.strictEqual(index, 2, 'the KJV\'s 3 John 1, not the KJV chapter at position 1');
  assert.strictEqual(kjv[index].title, '3 John 1');
  /* A chapter the other translation does not have falls back to the position,
     which is what the caller then reports as missing. */
  const absent = { version: 'PULPIT', book: 'Obadiah', chapter: '1', title: 'Obadiah 1', content: '1 The vision' };
  assert.strictEqual(dual.findDualSecondaryChapterIndex('KJV', absent, { index: 1 }), 1, 'the fallback is the position');
});

test('a verse the other translation does not have is said so, not filled in', () => {
  const kjv = { version: 'KJV', book: '3 John', chapter: '1', title: '3 John 1', content: Array.from({ length: 14 }, (_, i) => `${i + 1} kjv ${i + 1}`).join('\n') };
  const nasb = { version: 'NASB', book: '3 John', chapter: '1', title: '3 John 1', content: Array.from({ length: 15 }, (_, i) => `${i + 1} nasb ${i + 1}`).join('\n') };
  dual.bibles = { KJV: [kjv], NASB: [nasb] };
  const resolved = dual.resolveDualSecondaryPage(kjv, '15', 14);
  assert.strictEqual(resolved.missing, true, 'the KJV has no verse 15 in that chapter');
  assert.strictEqual(resolved.page, null, 'and the column is left empty rather than clamped to the last verse');
});

test('the dock says when the comparison column has nothing to show', () => {
  const kjv = { version: 'KJV', book: '3 John', chapter: '1', title: '3 John 1', content: Array.from({ length: 14 }, (_, i) => `${i + 1} kjv ${i + 1}`).join('\n') };
  const nasb = { version: 'NASB', book: '3 John', chapter: '1', title: '3 John 1', content: Array.from({ length: 15 }, (_, i) => `${i + 1} nasb ${i + 1}`).join('\n') };
  dual.bibles = { KJV: [kjv], NASB: [nasb] };
  dual.dualVersionModeEnabled = true;
  dual.dualVersionSecondaryId = 'KJV';
  dual.currentIndex = 0;
  dual.updateDualVerseNotice(nasb, 14);
  assert.strictEqual(dual.__notice.hidden, false, 'the notice is shown');
  assert.strictEqual(dual.__notice.textContent, 'This translation has no verse here.');
  dual.updateDualVerseNotice(nasb, 13);
  assert.strictEqual(dual.__notice.hidden, true, 'and it goes when the verse is there');
  assert.strictEqual(dual.__notice.textContent, '');
});

test('no notice without a comparison translation', () => {
  const kjv = { version: 'KJV', book: '3 John', chapter: '1', title: '3 John 1', content: '1 kjv 1\n2 kjv 2' };
  dual.bibles = { KJV: [kjv] };
  dual.dualVersionModeEnabled = false;
  dual.dualVersionSecondaryId = null;
  dual.updateDualVerseNotice(kjv, 0);
  assert.strictEqual(dual.__notice.hidden, true, 'single-translation mode says nothing');
  dual.dualVersionModeEnabled = true;
  dual.dualVersionSecondaryId = 'KJV';
  dual.updateDualVerseNotice({ title: 'Amazing Grace', content: 'one\ntwo', id: 'song-1' }, 0);
  assert.strictEqual(dual.__notice.hidden, true, 'a song has no comparison column');
});

// ---------------------------------------------------------------------------
// Deleting and renaming a translation (rows 4.3 and 4.2)
// ---------------------------------------------------------------------------

test('a bundled translation is refused by name, and stays', () => {
  const sandbox = enter.sandbox;
  const before = sandbox.bibles.KJV;
  const result = sandbox.deleteBibleVersion('KJV');
  assert.strictEqual(result.ok, false, 'the delete is refused');
  assert.ok(/bundled/i.test(result.error), `the refusal says why, got ${JSON.stringify(result.error)}`);
  assert.ok(result.error.includes('KJV'), `the refusal names the translation, got ${JSON.stringify(result.error)}`);
  assert.strictEqual(sandbox.bibles.KJV, before, 'and the text is still there');
});

test('an imported translation is deleted', () => {
  const sandbox = enter.sandbox;
  sandbox.bibles.MYBIBLE = [{ title: 'Genesis 1', book: 'Genesis', chapter: '1', version: 'MYBIBLE', content: '1 In the beginning' }];
  sandbox.bibleVersionMeta.MYBIBLE = { displayName: 'My Bible', abbreviation: 'MYB' };
  const result = sandbox.deleteBibleVersion('MYBIBLE');
  assert.strictEqual(result.ok, true, 'an imported translation is the operator\'s to remove');
  assert.strictEqual(sandbox.bibles.MYBIBLE, undefined, 'and it is gone');
  assert.strictEqual(sandbox.bibleVersionMeta.MYBIBLE, undefined, 'with its meta');
});

test('a rename changes the label and leaves the id alone', () => {
  const sandbox = enter.sandbox;
  sandbox.bibleVersionMeta.KJV = { displayName: 'King James Version (1769)', abbreviation: 'KJV' };
  const text = sandbox.bibles.KJV;
  const result = sandbox.setBibleVersionLabel('KJV', { name: 'Pulpit KJV', abbreviation: 'PKJ' });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(sandbox.bibleVersionLabel('KJV'), 'PKJ', 'the bar shows the operator\'s abbreviation');
  assert.strictEqual(sandbox.bibleVersionTitle('KJV'), 'Pulpit KJV', 'and the operator\'s name');
  assert.strictEqual(sandbox.bibles.KJV, text, 'the text is filed under the same id');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sandbox.bibleVersionLabels.KJV)), { name: 'Pulpit KJV', abbreviation: 'PKJ' });
});

test('Reset restores the name the file gave it', () => {
  const sandbox = enter.sandbox;
  sandbox.bibleVersionMeta.KJV = { displayName: 'King James Version (1769)', abbreviation: 'KJV' };
  sandbox.setBibleVersionLabel('KJV', { name: 'Pulpit KJV', abbreviation: 'PKJ' });
  const result = sandbox.setBibleVersionLabel('KJV', { name: '', abbreviation: '' });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(sandbox.bibleVersionLabels.KJV, undefined, 'the stored label is gone, not blanked');
  assert.strictEqual(sandbox.bibleVersionLabel('KJV'), 'KJV', 'the file\'s own abbreviation is back');
  assert.strictEqual(sandbox.bibleVersionTitle('KJV'), 'King James Version (1769)', 'and the file\'s own name');
});

test('a rename is trimmed and capped, and an unknown id is refused', () => {
  const sandbox = enter.sandbox;
  sandbox.setBibleVersionLabel('KJV', { name: '   Pulpit   KJV   ', abbreviation: '  pkj  ' });
  assert.strictEqual(sandbox.bibleVersionTitle('KJV'), 'Pulpit KJV', 'runs of spaces fold');
  assert.strictEqual(sandbox.bibleVersionLabels.KJV.abbreviation, 'pkj');
  const long = 'x'.repeat(200);
  sandbox.setBibleVersionLabel('KJV', { name: long, abbreviation: long });
  assert.strictEqual(sandbox.bibleVersionLabels.KJV.name.length, 80, 'the name is capped at 80');
  assert.strictEqual(sandbox.bibleVersionLabels.KJV.abbreviation.length, 24, 'the abbreviation at 24');
  const missing = sandbox.setBibleVersionLabel('NOPE', { name: 'x' });
  assert.strictEqual(missing.ok, false, 'an id that is not installed is refused');
});

// ---------------------------------------------------------------------------
// Dragging a verse onto the setlist (row 4.5)
// ---------------------------------------------------------------------------

test('a dragged verse carries the queue payload the reference app sets', () => {
  const kjv = { version: 'KJV', book: 'Psalms', chapter: '23', title: 'Psalms 23', content: '1 The LORD is my shepherd\n2 He maketh me to lie down' };
  dual.bibles = { KJV: [kjv] };
  dual.dualVersionModeEnabled = false;
  dual.dualVersionSecondaryId = null;
  const store = {};
  const dataTransfer = {
    effectAllowed: 'none',
    setData(type, value) { store[type] = value; },
    getData(type) { return store[type] || ''; },
    types: []
  };
  const started = dual.beginBibleVerseDrag({ dataTransfer }, kjv, 0, 1);
  assert.strictEqual(started, true, 'the drag starts');
  assert.strictEqual(dataTransfer.effectAllowed, 'copyMove');
  const payload = JSON.parse(store['application/bsp-queue-item']);
  assert.strictEqual(payload.reference, 'Psalms 23:2');
  assert.strictEqual(payload.type, 'bible');
  assert.strictEqual(payload.source, 'Manual');
  assert.ok(/He maketh me to lie down/.test(payload.text), `the verse text travels, got ${payload.text}`);
  assert.ok(/^Psalms 23:2: /.test(store['text/plain']), 'and a plain-text fallback');
  /* The drag is held in the module, not on the event, so what proves it is the
     drop that follows: the verse it names is the one that was dragged. */
  assert.strictEqual(dual.isBibleVerseDrag({ dataTransfer: { types: [] } }), true, 'a drag in progress is recognised');
  dual.__inserted.length = 0;
  assert.strictEqual(dual.queueDraggedBibleVerseAt(0), true, 'and it can be dropped');
  assert.strictEqual(dual.__inserted[0].entry.title, 'Psalms 23:2', 'the verse that was dragged is the one queued');
  dual.endBibleVerseDrag();
  assert.strictEqual(dual.queueDraggedBibleVerseAt(0), false, 'the drag is forgotten when it ends');
});

test('a dropped verse lands where it was dropped', () => {
  const kjv = { version: 'KJV', book: 'Psalms', chapter: '23', title: 'Psalms 23', content: '1 The LORD is my shepherd\n2 He maketh me to lie down' };
  dual.bibles = { KJV: [kjv] };
  dual.__inserted.length = 0;
  dual.beginBibleVerseDrag({ dataTransfer: null }, kjv, 0, 1);
  const queued = dual.queueDraggedBibleVerseAt(2);
  assert.strictEqual(queued, true, 'the drop is taken');
  assert.strictEqual(dual.__inserted.length, 1, 'one entry is queued');
  const { entry, opts } = dual.__inserted[0];
  assert.strictEqual(entry.title, 'Psalms 23:2');
  assert.strictEqual(entry._metaKind, 'bible_verse');
  assert.strictEqual(opts.at, 2, 'at the position it was dropped on');
  assert.ok(/^\[Psalms 23:2\]/.test(entry.content), `the entry is the verse, got ${entry.content}`);
  dual.endBibleVerseDrag();
  assert.strictEqual(dual.queueDraggedBibleVerseAt(0), false, 'nothing is queued without a drag');
});

test('a drop is only taken from a verse drag', () => {
  dual.endBibleVerseDrag();
  assert.strictEqual(dual.isBibleVerseDrag({ dataTransfer: { types: ['text/plain'] } }), false, 'a plain text drag is not ours');
  assert.strictEqual(dual.isBibleVerseDrag({ dataTransfer: { types: ['application/bsp-queue-item'] } }), true, 'the queue payload is');
  dual.beginBibleVerseDrag({ dataTransfer: null }, { version: 'KJV', title: 'Psalms 23', content: '1 a' }, 0, 0);
  assert.strictEqual(dual.isBibleVerseDrag({ dataTransfer: { types: [] } }), true, 'a drag in progress counts even before the payload is read');
  dual.endBibleVerseDrag();
});

test('the drop position is the row under the pointer, or the end', () => {
  dual.schedule = [{}, {}, {}];
  const row = { dataset: { focusedScheduleIndex: '1' } };
  assert.strictEqual(dual.scheduleDropIndexFrom({ target: { closest: () => row } }, '.focused-main-item'), 1);
  const sidebarRow = { dataset: { index: '2' } };
  assert.strictEqual(dual.scheduleDropIndexFrom({ target: { closest: () => sidebarRow } }, '.song-item'), 2);
  assert.strictEqual(dual.scheduleDropIndexFrom({ target: { closest: () => null } }, '.song-item'), 3, 'below the rows is the end');
});

// ---------------------------------------------------------------------------
// Strong's numbers and the word study (row 4.10)
// ---------------------------------------------------------------------------

/* The sidecars are packed as base64 of the gzipped files, so the panel's own
   loader can be run here against the real bytes. */
function loadStrongsHarness() {
  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    atob,
    Blob,
    Response,
    DecompressionStream,
    document: {
      readyState: 'complete',
      addEventListener: () => {},
      getElementById: () => null,
      querySelectorAll: () => [],
      head: { appendChild: () => {} },
      body: { appendChild: () => {} },
      createElement: (tag) => makeFakeNode(tag)
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/panel/strongs-and-word-study.js'), 'utf8'), sandbox, {
    filename: path.join(ROOT, 'js/panel/strongs-and-word-study.js')
  });
  sandbox.extractBookAndChapter = (item) => ({ book: item.book || null, chap: item.chapter || null });
  return sandbox;
}

function packedBase64(file) {
  const source = fs.readFileSync(path.join(ROOT, 'bibles/strongs', file), 'utf8');
  const match = source.match(/BSP_REGISTER_STRONGS_(?:TAGS|LEXICON)\("([A-Za-z0-9+/=]+)"\)/);
  if (!match) throw new Error(`${file} does not carry a packed payload`);
  return match[1];
}

/* ── the number grammar the normaliser reads ──────────────────
 * spoken-reference-normaliser.js turns a transcript's spoken numbers into
 * digits using this module's own grammar rather than a second copy of it, so
 * the grammar is checked here, where the rest of the parser's rules live. */

test('the number grammar reads a spoken run as one number', () => {
  assert.strictEqual(ref.numberPhraseValue(['twenty', 'three']), 23);
  assert.strictEqual(ref.numberPhraseValue(['one', 'hundred', 'and', 'nineteen']), 119);
  assert.strictEqual(ref.numberPhraseValue(['one', 'hundred', 'five']), 105);
  assert.strictEqual(ref.numberPhraseValue(['fourteen']), 14);
});

test('the number grammar keeps two numbers apart', () => {
  /* "John one one" is chapter one verse one, not chapter eleven. */
  assert.strictEqual(ref.numberPhraseValue(['one', 'one']), null);
  assert.strictEqual(ref.numberPhraseValue(['fourteen', 'ten']), null);
  assert.strictEqual(ref.numberPhraseValue(['twenty', 'three', 'one']), null);
});

test('the number grammar refuses a word that is not a number', () => {
  assert.strictEqual(ref.numberPhraseValue(['timothy']), null);
  assert.strictEqual(ref.numberPhraseValue(['one', 'timothy']), null);
});

test('the number words are exposed for the layer in front of the parser', () => {
  assert.strictEqual(ref.NUMBER_WORDS.twenty, 20);
  assert.strictEqual(ref.NUMBER_WORDS.hundred, 100);
  /* The homophones the parser accepts only in a phrase it already knows is a
     reference are deliberately not number words: a transcript is not that
     phrase, and "turn with me to" would become "turn with me 2". */
  assert.strictEqual(ref.NUMBER_WORDS.to, undefined);
  assert.strictEqual(ref.NUMBER_WORDS.for, undefined);
  assert.strictEqual(ref.isSpokenNumberWord('to'), true);
});

const strongs = loadStrongsHarness();
const strongsTests = [];
function testAsync(name, fn) { strongsTests.push({ name, fn }); }

testAsync('the packed tags are the file the reference app ships', async () => {
  const packed = Buffer.from(packedBase64('KJV.js'), 'base64');
  assert.strictEqual(
    crypto.createHash('sha256').update(packed).digest('hex'),
    'f388c7f189c43f07180f4ad3f47f7c294360789a83a50524ffe945dae1f79efb',
    'the gzipped bytes are byte-identical to the published file'
  );
  strongs.BSP_REGISTER_STRONGS_TAGS(packed.toString('base64'));
  const tags = await strongs.ensureStrongsTags();
  assert.strictEqual(Object.keys(tags.books).length, 66, 'every book of the canon carries tags');
});

testAsync('the packed lexicon is the file the reference app ships', async () => {
  const packed = Buffer.from(packedBase64('lexicon.js'), 'base64');
  assert.strictEqual(
    crypto.createHash('sha256').update(packed).digest('hex'),
    'eb732a34b64795f3f5625f0abeac693405f397c3182df4971a110b8847f885c7',
    'the gzipped bytes are byte-identical to the published file'
  );
  strongs.BSP_REGISTER_STRONGS_LEXICON(packed.toString('base64'));
  const entries = await strongs.ensureStrongsLexicon();
  assert.strictEqual(Object.keys(entries).length, 14197, '14,197 entries');
  assert.strictEqual(entries.H430.lemma, '\u05d0\u05b1\u05dc\u05b9\u05d4\u05b4\u05d9\u05dd', 'H430 is the Hebrew for God');
  assert.strictEqual(entries.G2316.language, 'Greek');
});

testAsync('every tagged verse lines up word for word with the bundled KJV', async () => {
  const tags = await strongs.ensureStrongsTags();
  let tagged = 0;
  let untagged = 0;
  const mismatched = [];
  kjvChapters.forEach((chapter) => {
    const byChapter = tags.books[chapter.book] && tags.books[chapter.book][String(chapter.chapter)];
    String(chapter.content || '').split('\n').forEach((line) => {
      const match = line.match(/^(\d+)\s+(.+)$/);
      if (!match) return;
      const [, verse, text] = match;
      const codes = byChapter && byChapter[verse];
      if (!Array.isArray(codes)) { untagged += 1; return; }
      const words = String(text).split(/\s+/).filter(Boolean);
      if (codes.length !== words.length) {
        mismatched.push(`${chapter.book} ${chapter.chapter}:${verse} ${codes.length} codes / ${words.length} words`);
        return;
      }
      tagged += 1;
    });
  });
  assert.deepStrictEqual(mismatched.slice(0, 5), [], 'no verse is tagged against a different word count');
  assert.ok(tagged > 30000, `most of the KJV is tagged, got ${tagged}`);
  assert.ok(untagged < 400, `only the unaligned verses are plain, got ${untagged}`);
});

testAsync('a verse is drawn word by word with its numbers', async () => {
  await strongs.ensureStrongsTags();
  await strongs.ensureStrongsLexicon();
  const item = { version: 'KJV', book: 'John', chapter: '3', title: 'John 3' };
  const john3 = kjvChapters.find((entry) => entry.book === 'John' && String(entry.chapter) === '3');
  const raw = String(john3.content || '').split('\n').find((line) => /^16\s/.test(line));
  const words = raw.replace(/^16\s+/, '').split(/\s+/).filter(Boolean);
  const page = { raw, text: '', verseCount: 1, startVerse: '16' };
  const html = strongs.buildAnnotatedPageHtml(item, page);
  assert.ok(html, 'the verse is tagged');
  assert.ok(html.startsWith('<span class="jo-verse-sup">16</span>'), `the verse number leads, got ${html.slice(0, 60)}`);
  assert.ok(/data-strongs="G2316"[^>]*>God</.test(html), 'God carries G2316');
  assert.ok(/data-strongs="G25"[^>]*>loved</.test(html), 'loved carries G25');
  assert.strictEqual((html.match(/class="strongs-tag"/g) || []).length, words.length, 'one number per word');
});

testAsync('a verse with no tags, and another translation, are drawn plainly', async () => {
  await strongs.ensureStrongsTags();
  const item = { version: 'KJV', book: 'John', chapter: '3', title: 'John 3' };
  const untagged = { raw: '1 There was a man of the Pharisees', text: '', verseCount: 1, startVerse: '1' };
  assert.strictEqual(strongs.buildAnnotatedPageHtml(item, { ...untagged, raw: '999 Not a verse' }), null, 'a verse the module does not know is plain');
  const other = { version: 'NIV', book: 'John', chapter: '3', title: 'John 3' };
  assert.strictEqual(strongs.buildAnnotatedPageHtml(other, { raw: '16 For God so loved the world', verseCount: 1, startVerse: '16' }), null, 'the tags are the KJV\'s and answer for nothing else');
  const marked = { raw: '16 For [hl=#ff0000]God[/hl] so loved the world', verseCount: 1, startVerse: '16' };
  assert.strictEqual(strongs.buildAnnotatedPageHtml(item, marked), null, 'a highlighted verse keeps its own rendering');
});

testAsync('a number resolves to its dictionary entry', async () => {
  await strongs.ensureStrongsLexicon();
  const entry = strongs.strongsEntry('g2316');
  assert.ok(entry, 'the lookup is case-insensitive');
  assert.strictEqual(entry.strongs, 'G2316');
  assert.strictEqual(entry.transliteration, 'theós');
  assert.ok(/supreme Divinity/.test(entry.gloss), `the gloss travels, got ${entry.gloss}`);
  assert.strictEqual(strongs.strongsEntry('Z9999'), null, 'an unknown number answers nothing');
});

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

(async () => {
  for (const item of strongsTests) {
    try {
      await item.fn();
      passed += 1;
    } catch (error) {
      failures.push({ name: item.name, message: error.message });
    }
  }
  const total = passed + failures.length;
  if (failures.length) {
    failures.forEach((failure) => {
      console.error(`FAIL ${failure.name}: ${failure.message}`);
    });
    console.error(`\n${passed}/${total} checks passed, ${failures.length} failed.`);
    process.exit(1);
  }
  console.log(`PASS ${passed}/${total} checks against real KJV data (${kjvChapters.length} chapters).`);
})();
