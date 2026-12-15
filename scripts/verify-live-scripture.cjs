'use strict';

// Verifies js/panel/live-scripture-detection.js against bible-reference.js and
// the real bundled KJV data in bibles/KJV.js: direct/spoken/ASR references,
// ranges, rolling context, phonetic book fallback and quoted-scripture search.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const REF_MODULE_PATH = path.join(ROOT, 'js/panel/bible-reference.js');
const LIVE_MODULE_PATH = path.join(ROOT, 'js/panel/live-scripture-detection.js');
const KJV_PATH = path.join(ROOT, 'bibles/KJV.js');

function loadModules() {
  const sandbox = { console };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(REF_MODULE_PATH, 'utf8'), sandbox, { filename: REF_MODULE_PATH });
  vm.runInContext(fs.readFileSync(LIVE_MODULE_PATH, 'utf8'), sandbox, { filename: LIVE_MODULE_PATH });
  if (!sandbox.BSPBibleRef) throw new Error('BSPBibleRef was not exposed');
  if (!sandbox.BSPLiveScripture) throw new Error('BSPLiveScripture was not exposed');
  return sandbox;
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

const sandbox = loadModules();
const ref = sandbox.BSPBibleRef;
const live = sandbox.BSPLiveScripture;
const kjv = loadKjvChapters();

function makeDetector(extra = {}) {
  return live.createDetector({
    getChapters: (versionId) => (versionId === 'KJV' ? kjv : null),
    ...extra
  });
}

function direct(text, detector = makeDetector()) {
  return detector.detectDirect(text, 'KJV', {}).bestMatch;
}

test('modules stay browser-safe with no Node APIs', () => {
  [REF_MODULE_PATH, LIVE_MODULE_PATH].forEach((file) => {
    const source = fs.readFileSync(file, 'utf8');
    assert.ok(!/\brequire\s*\(/.test(source), `${path.basename(file)} uses require()`);
    assert.ok(!/\bprocess\./.test(source), `${path.basename(file)} uses process`);
    assert.ok(!/\bBuffer\b/.test(source), `${path.basename(file)} uses Buffer`);
  });
});

// ---------------------------------------------------------------------------
// Direct references: explicit, spoken, ASR-damaged, ranges and lists
// ---------------------------------------------------------------------------

const directCases = [
  ['Read John 3:16', 'John 3:16', { verseStart: 16, verseEnd: null }],
  ['John three sixteen', 'John 3:16', { verseStart: 16, verseEnd: null }],
  ['John chapter three verse sixteen', 'John 3:16', { verseStart: 16, verseEnd: null }],
  ['Read from John, chapter 3, verse 16', 'John 3:16', { verseStart: 16, verseEnd: null }],
  ['first corinthians thirteen four to seven', '1 Corinthians 13:4-7', { verseStart: 4, verseEnd: 7 }],
  ['John 3:16-18', 'John 3:16-18', { verseStart: 16, verseEnd: 18 }],
  ['John 3:16-4:2', 'John 3:16-4:2', { verseStart: 16, verseEnd: 2 }],
  ['John 3:16,18', 'John 3:16,18', { verseStart: 16, verseEnd: null }],
  ['John 3:16, 18', 'John 3:16,18', { verseStart: 16, verseEnd: null }],
  ['Psalms 23-24', 'Psalms 23-24', { verseStart: null, verseEnd: null }],
  ['romance eight twenty eight', 'Romans 8:28', { verseStart: 28, verseEnd: null }],
  ['jerry maya twenty nine eleven', 'Jeremiah 29:11', { verseStart: 11, verseEnd: null }],
  ['abaco three three', 'Habakkuk 3:3', { verseStart: 3, verseEnd: null }],
  ['Proverbs chapter three verse Vas is five and six', 'Proverbs 3:5-6', { verseStart: 5, verseEnd: 6 }],
  ['John chapter three vasthen', 'John 3:10', { verseStart: 10, verseEnd: null }],
  ['proverbz chapter three verse five', 'Proverbs 3:5', { verseStart: 5, verseEnd: null }],
  ['John 3:16 and then some talking', 'John 3:16', { verseStart: 16, verseEnd: null }]
];

directCases.forEach(([input, expectedRef, fields]) => {
  test(`direct ${JSON.stringify(input)} => ${expectedRef}`, () => {
    const match = direct(input);
    assert.ok(match, 'expected a direct match');
    assert.strictEqual(match.displayRef, expectedRef);
    assert.strictEqual(match.verseStart, fields.verseStart);
    assert.strictEqual(match.verseEnd, fields.verseEnd);
    assert.ok(match.excerpt && match.excerpt.length > 5, 'expected an excerpt from KJV');
  });
});

test('direct refuses ordinary speech and rejects homonym chapter false positives', () => {
  const detector = makeDetector();
  assert.strictEqual(detector.detectDirect('I want to mark something today', 'KJV').bestMatch, null);
  assert.strictEqual(detector.detectDirect('John 3:18-16', 'KJV').bestMatch, null);
  assert.strictEqual(detector.detectDirect('Zebra 3:1', 'KJV').bestMatch, null);
});

test('multiple references in one transcript preserve order and ranges', () => {
  const detector = makeDetector();
  const hits = detector.detectDirect('Read John 3:16-18 and Psalm 23, then 1 Cor 13:4-7.', 'KJV').references;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(hits.map((hit) => hit.displayRef))), ['John 3:16-18', 'Psalms 23', '1 Corinthians 13:4-7']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(hits.map((hit) => hit.verseStart))), [16, null, 4]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(hits.map((hit) => hit.verseEnd))), [18, null, 7]);
});

// ---------------------------------------------------------------------------
// Rolling context
// ---------------------------------------------------------------------------

test('chapter-only mentions establish context for a following "verse N"', () => {
  const detector = makeDetector();
  const chapter = detector.detectDirect('John chapter 3', 'KJV');
  assert.ok(chapter.bestMatch);
  assert.strictEqual(chapter.bestMatch.displayRef, 'John 3');
  assert.strictEqual(chapter.bestMatch.verseGiven, false);
  const verse = detector.detectDirect('verse 4', 'KJV');
  assert.ok(verse.bestMatch);
  assert.strictEqual(verse.bestMatch.displayRef, 'John 3:4');
  assert.strictEqual(verse.bestMatch.reason, 'context-verse-reference');
  assert.strictEqual(verse.bestMatch.confidence, 1.02);
});

test('a verse reference also updates context and spoken verse ranges resolve against it', () => {
  const detector = makeDetector();
  detector.detectDirect('John 3:16', 'KJV');
  const next = detector.detectDirect('verse 17', 'KJV');
  assert.strictEqual(next.bestMatch.displayRef, 'John 3:17');
  detector.detectDirect('John 3:16', 'KJV');
  const range = detector.detectDirect('verses seventeen to eighteen', 'KJV');
  assert.strictEqual(range.bestMatch.displayRef, 'John 3:17-18');
});

test('explicit fallback context resolves "verse N" from the displayed chapter', () => {
  const detector = makeDetector();
  const result = detector.detectDirect('verse 4', 'KJV', { fallbackContext: { book: 'John', chapter: 3 } });
  assert.ok(result.bestMatch);
  assert.strictEqual(result.bestMatch.displayRef, 'John 3:4');
  assert.strictEqual(result.bestMatch.reason, 'context-verse-reference');
});

test('context expires and is scoped to the version it came from', () => {
  let clock = 1000000;
  const detector = makeDetector({ now: () => clock, contextTtlMs: 60000 });
  detector.detectDirect('John chapter 3', 'KJV');
  assert.strictEqual(detector.detectDirect('verse 4', 'KJV').bestMatch.displayRef, 'John 3:4');
  assert.strictEqual(detector.detectDirect('verse 4', 'NIV').bestMatch, null);
  clock += 61000;
  assert.strictEqual(detector.detectDirect('verse 4', 'KJV').bestMatch, null);
});

// ---------------------------------------------------------------------------
// Phonetic fallback and quoted scripture
// ---------------------------------------------------------------------------

test('phonetic book fallback only accepts a verse, never a chapter-only guess', () => {
  const detector = makeDetector();
  const verse = detector.detectDirect('proverbz chapter three verse five', 'KJV');
  assert.strictEqual(verse.bestMatch.reason, 'phonetic-reference');
  assert.strictEqual(verse.bestMatch.displayRef, 'Proverbs 3:5');
  const chapterOnly = makeDetector().detectDirect('proverbz chapter three', 'KJV');
  assert.strictEqual(chapterOnly.bestMatch, null);
});

test('quoted scripture with no reference resolves through the verse index', () => {
  const detector = makeDetector();
  const exact = detector.findQuotedMatches('The LORD is my shepherd; I shall not want', 'KJV', { isFinal: true });
  assert.ok(exact.length > 0);
  assert.strictEqual(exact[0].displayRef, 'Psalms 23:1');
  assert.strictEqual(exact[0].reason, 'quoted-verse-exact');
  assert.strictEqual(exact[0].confidence, 0.98);
  assert.ok(exact[0].excerpt.includes('The LORD is my shepherd'));

  const prefix = detector.findQuotedMatches('For God so loved the world, that he gave his only begotten Son', 'KJV', { isFinal: true });
  assert.ok(prefix.length > 0);
  assert.strictEqual(prefix[0].displayRef, 'John 3:16');
  assert.ok(prefix[0].reason.startsWith('quoted-verse'));

  const partial = detector.findQuotedMatches('For God so loved', 'KJV', { isFinal: false });
  assert.ok(partial.length > 0);
  assert.strictEqual(partial[0].displayRef, 'John 3:16');

  const filler = detector.findQuotedMatches('as the bible says, for god so loved the world', 'KJV', { isFinal: true });
  assert.ok(filler.length > 0);
  assert.strictEqual(filler[0].displayRef, 'John 3:16');

  const asr = detector.findQuotedMatches('for god so loved the world that he gave his only begotten sun', 'KJV', { isFinal: true });
  assert.ok(asr.length > 0);
  assert.strictEqual(asr[0].displayRef, 'John 3:16');
  assert.ok(asr[0].confidence >= live.GUESS_FLOOR);
});

test('BM25 ranking returns John 3:16 first for its quoted opening', () => {
  const detector = makeDetector();
  const hits = detector.bm25Search('for god so loved the world that he gave his only begotten son', 'KJV', 10);
  assert.ok(hits.length > 0);
  assert.strictEqual(hits[0].reference, 'John 3:16');
  assert.ok(hits[0].score > 0 && hits[0].score <= 1);
});

test('detectTranscript returns direct matches before quoted guesses and filters guesses by cited book', () => {
  const detector = makeDetector();
  const mixed = detector.detectTranscript('John 3:16 for god so loved the world', 'KJV', { isFinal: true });
  assert.ok(mixed.directMatches.length > 0);
  assert.strictEqual(mixed.directMatches[0].displayRef, 'John 3:16');
  assert.strictEqual(mixed.quotedMatches.length, 0);

  const hinted = detector.detectTranscript('in the book of Psalms, for god so loved the world', 'KJV', { isFinal: true });
  assert.strictEqual(hinted.directMatches.length, 0);
  assert.ok(hinted.quotedMatches.every((match) => match.book === 'Psalms'));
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
console.log(`PASS ${passed}/${total} live-scripture checks against real KJV data (${kjv.length} chapters).`);
