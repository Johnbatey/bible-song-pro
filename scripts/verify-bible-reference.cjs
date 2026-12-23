'use strict';

// Verifies js/panel/bible-reference.js and the panel's reference resolution
// against the real bundled KJV data in bibles/KJV.js.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const MODULE_PATH = path.join(ROOT, 'js/panel/bible-reference.js');
const KJV_PATH = path.join(ROOT, 'bibles/KJV.js');
const PANEL_STATE_PATH = path.join(ROOT, 'js/panel/state-and-storage.js');
const PANEL_RENDER_PATH = path.join(ROOT, 'js/panel/render-and-selection.js');

function loadReferenceModule() {
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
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

function createPanelSandbox(refApi, kjvChapters) {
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
    bibles: { KJV: kjvChapters },
    activeBibleVersion: 'KJV',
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

function expectEqual(actual, expected, label) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected, label);
}

function checkFields(actual, expected, label) {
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
    ['Génesis', 'Genesis'], ['Exodo', 'Exodus']
  ];
  aliases.forEach(([input, expected]) => {
    assert.strictEqual(ref.normalizeBookName(input), expected, `normalizeBookName(${JSON.stringify(input)})`);
  });
  assert.strictEqual(ref.normalizeBookName('Not a book'), null);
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

test('panel keeps Book Chapter and legacy verse prefix resolution', () => {
  const chapter = panel.findBibleReferenceMatches(panel.parseBibleReferenceQuery('John 3'), { versionId: 'KJV' });
  expectEqual(chapter.map((entry) => entry.verse), verseNumbersFor(kjvChapters, 'John', 3));
  const legacyPrefix = panel.findBibleReferenceMatches(panel.parseBibleReferenceQuery('Genesis 3:1'), { versionId: 'KJV' });
  const expectedPrefix = verseNumbersFor(kjvChapters, 'Genesis', 3).filter((verse) => verse.startsWith('1'));
  expectEqual(legacyPrefix.map((entry) => entry.verse), expectedPrefix);
  assert.ok(expectedPrefix.length > 1);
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

test('the version bar builds five pills and the editor button', () => {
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
    const edit = row.children[row.children.length - 1];
    assert.strictEqual(edit.id, 'version-pin-edit');
    assert.strictEqual(edit.getAttribute('aria-label'), 'Choose fast versions');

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
// Summary
// ---------------------------------------------------------------------------

const total = passed + failures.length;
if (failures.length) {
  failures.forEach((failure) => {
    console.error(`FAIL ${failure.name}: ${failure.message}`);
  });
  console.error(`\n${passed}/${total} checks passed, ${failures.length} failed.`);
  process.exit(1);
}
console.log(`PASS ${passed}/${total} checks against real KJV data (${kjvChapters.length} chapters).`);
