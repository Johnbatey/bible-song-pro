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
const NORMALISER_MODULE_PATH = path.join(ROOT, 'js/panel/spoken-reference-normaliser.js');
const BOOK_TABLES_PATH = path.join(ROOT, 'js/shared/bible-book-translations.js');
const IMPORT_MODULE_PATH = path.join(ROOT, 'js/shared/bible-import.js');
const KJV_PATH = path.join(ROOT, 'bibles/KJV.js');

/* `withNormaliser: false` loads the detector on its own, which is how the
   tests that are about the detector's own fallbacks keep testing them: a
   property deleted from the sandbox object after the context is created is not
   deleted from the context's global, so the layer has to be left out at load
   time rather than removed afterwards. */
function loadModules(options = {}) {
  const sandbox = { console };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(BOOK_TABLES_PATH, 'utf8'), sandbox, { filename: BOOK_TABLES_PATH });
  vm.runInContext(fs.readFileSync(IMPORT_MODULE_PATH, 'utf8'), sandbox, { filename: IMPORT_MODULE_PATH });
  vm.runInContext(fs.readFileSync(REF_MODULE_PATH, 'utf8'), sandbox, { filename: REF_MODULE_PATH });
  if (options.withNormaliser !== false) {
    vm.runInContext(fs.readFileSync(NORMALISER_MODULE_PATH, 'utf8'), sandbox, { filename: NORMALISER_MODULE_PATH });
  }
  vm.runInContext(fs.readFileSync(LIVE_MODULE_PATH, 'utf8'), sandbox, { filename: LIVE_MODULE_PATH });
  if (!sandbox.BSPBibleRef) throw new Error('BSPBibleRef was not exposed');
  if (!sandbox.BSPLiveScripture) throw new Error('BSPLiveScripture was not exposed');
  if (options.withNormaliser !== false && !sandbox.BSPReferenceNormaliser) {
    throw new Error('BSPReferenceNormaliser was not exposed');
  }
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
  ['John 3:16 and then some talking', 'John 3:16', { verseStart: 16, verseEnd: null }],
  ['primera de corintios trece cuatro', '1 Corinthians 13:4', { verseStart: 4, verseEnd: null }],
  ['primera corintios 13:4', '1 Corinthians 13:4', { verseStart: 4, verseEnd: null }],
  ['segunda de timoteo tres dieciséis', '2 Timothy 3:16', { verseStart: 16, verseEnd: null }],
  ['tercera de juan uno dos', '3 John 1:2', { verseStart: 2, verseEnd: null }],
  ['uno juan cuatro ocho', '1 John 4:8', { verseStart: 8, verseEnd: null }]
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
  /* The detector's own last-resort path, exercised with the normaliser left
     out of the load so this still tests the fallback and not the layer in front
     of it. */
  const bare = loadModules({ withNormaliser: false });
  const bareDetector = () => bare.BSPLiveScripture.createDetector({
    getChapters: (versionId) => (versionId === 'KJV' ? kjv : null)
  });
  const verse = bareDetector().detectDirect('proverbz chapter three verse five', 'KJV');
  assert.strictEqual(verse.bestMatch.reason, 'phonetic-reference');
  assert.strictEqual(verse.bestMatch.displayRef, 'Proverbs 3:5');
  const chapterOnly = bareDetector().detectDirect('proverbz chapter three', 'KJV');
  assert.strictEqual(chapterOnly.bestMatch, null);
});

test('a misheard book name resolves before the detector has to guess', () => {
  const detector = makeDetector();
  const verse = detector.detectDirect('proverbz chapter three verse five', 'KJV');
  assert.strictEqual(verse.bestMatch.displayRef, 'Proverbs 3:5');
  assert.strictEqual(verse.bestMatch.reason, 'direct-reference');
  assert.strictEqual(detector.detectDirect('proverbz chapter three', 'KJV').bestMatch, null);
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

  /* A guess is held on its first look, so the second look is the one that
     carries the quoted matches — and the cited-book filter still applies. */
  const hintedDetector = makeDetector();
  const hintedText = 'in the book of Psalms, for god so loved the world';
  hintedDetector.detectTranscript(hintedText, 'KJV', { isFinal: true });
  const hinted = hintedDetector.detectTranscript(hintedText, 'KJV', { isFinal: true });
  assert.strictEqual(hinted.directMatches.length, 0);
  assert.strictEqual(hinted.quotedMatches.length, 0, 'John 3:16 is not in the book that was named');

  /* The same guess survives when it is in the book that was named. */
  const keptDetector = makeDetector();
  const keptText = 'in the book of Psalms, the Lord is my shepherd I shall not want';
  keptDetector.detectTranscript(keptText, 'KJV', { isFinal: true });
  const kept = keptDetector.detectTranscript(keptText, 'KJV', { isFinal: true });
  assert.ok(kept.quotedMatches.length > 0);
  assert.ok(kept.quotedMatches.every((match) => match.book === 'Psalms'));
});

// ---------------------------------------------------------------------------
// Two-look guess confirmation (ported from Studio's verse-detection-service)
// ---------------------------------------------------------------------------

test('a guessed verse is held on the first look and released on the second', () => {
  const detector = makeDetector();
  const text = 'the Lord is my shepherd I shall not want';
  const first = detector.detectTranscript(text, 'KJV', { isFinal: true });
  assert.strictEqual(first.bestMatch, null, 'a guess must not reach the wall on one look');
  assert.strictEqual(first.quotedMatches.length, 0);
  assert.strictEqual(first.heldGuess, 'Psalms 23:1');
  const second = detector.detectTranscript(text, 'KJV', { isFinal: true });
  assert.ok(second.bestMatch, 'the second look must release the guess');
  assert.strictEqual(second.bestMatch.displayRef, 'Psalms 23:1');
});

test('a confirmed guess keeps passing while it stays the top answer', () => {
  const detector = makeDetector();
  const text = 'the Lord is my shepherd I shall not want';
  detector.detectTranscript(text, 'KJV', { isFinal: true });
  detector.detectTranscript(text, 'KJV', { isFinal: true });
  const third = detector.detectTranscript(text, 'KJV', { isFinal: true });
  assert.ok(third.bestMatch);
  assert.strictEqual(third.bestMatch.displayRef, 'Psalms 23:1');
});

test('a guess the next look does not repeat never reaches the wall', () => {
  const detector = makeDetector();
  const first = detector.detectTranscript('the Lord is my shepherd I shall not want', 'KJV', { isFinal: true });
  assert.strictEqual(first.bestMatch, null);
  const second = detector.detectTranscript('I am the way the truth and the life', 'KJV', { isFinal: true });
  assert.strictEqual(second.bestMatch, null, 'a different guess is a new first look, not a confirmation');
  const third = detector.detectTranscript('I am the way the truth and the life', 'KJV', { isFinal: true });
  assert.ok(third.bestMatch);
  assert.strictEqual(third.bestMatch.displayRef, 'John 14:6');
});

test('a spoken citation never waits and clears a held guess', () => {
  const detector = makeDetector();
  const held = detector.detectTranscript('the Lord is my shepherd I shall not want', 'KJV', { isFinal: true });
  assert.strictEqual(held.bestMatch, null);
  const cited = detector.detectTranscript('turn with me to Romans chapter eight verse twenty eight', 'KJV', { isFinal: true });
  assert.ok(cited.bestMatch, 'a citation goes up on the first look');
  assert.strictEqual(cited.bestMatch.displayRef, 'Romans 8:28');
  /* The held guess was cleared, so the same words need two looks again. */
  const after = detector.detectTranscript('the Lord is my shepherd I shall not want', 'KJV', { isFinal: true });
  assert.strictEqual(after.bestMatch, null);
});

// ---------------------------------------------------------------------------
// Quote threshold — Studio's four-token minimum, and the phonetic number shape
// ---------------------------------------------------------------------------

test('two-word liturgical filler does not open a verse', () => {
  ['praise the lord', 'glory to god', 'hallelujah amen', 'thank you Jesus', 'let us pray'].forEach((text) => {
    const detector = makeDetector();
    detector.detectTranscript(text, 'KJV', { isFinal: true });
    const second = detector.detectTranscript(text, 'KJV', { isFinal: true });
    assert.strictEqual(second.bestMatch, null, `"${text}" must not project a verse`);
  });
});

test('a phrase whose only content word is common still finds its verse', () => {
  const detector = makeDetector();
  const text = 'Fear thou not for I am with thee';
  detector.detectTranscript(text, 'KJV', { isFinal: true });
  const second = detector.detectTranscript(text, 'KJV', { isFinal: true });
  assert.ok(second.bestMatch, 'Isaiah 41:10 opens with these words');
  assert.strictEqual(second.bestMatch.displayRef, 'Isaiah 41:10');
});

test('counting out loud is not a reference to a guessed book', () => {
  const detector = makeDetector();
  const text = 'one two three four five six seven eight';
  const first = detector.detectTranscript(text, 'KJV', { isFinal: true });
  assert.strictEqual(first.bestMatch, null);
  const second = detector.detectTranscript(text, 'KJV', { isFinal: true });
  assert.strictEqual(second.bestMatch, null, 'a guessed book needs two numbers, or three with a joining word');
});

test('a guessed book still resolves a real chapter and verse', () => {
  const detector = makeDetector();
  const match = detector.detectDirect('romance chapter eight verse twenty eight', 'KJV', {}).bestMatch;
  assert.ok(match, 'a phonetic book with a chapter and a verse is still a detection');
  assert.strictEqual(match.book, 'Romans');
  assert.strictEqual(match.chapter, 8);
  assert.strictEqual(match.verseStart, 28);
});

// ---------------------------------------------------------------------------
// Spoken commands — navigation and version requests (Studio's phrase lists)
// ---------------------------------------------------------------------------

test('spoken navigation commands cover Studio\'s phrasings', () => {
  const cases = [
    ['next verse', 'next'],
    ['go to next verse', 'next'],
    ['read the next verse', 'next'],
    ['previous verse', 'previous'],
    ['go back a verse', 'previous'],
    ['back to previous verse', 'previous'],
    ['first verse', 'first'],
    ['read the first verse', 'first'],
    ['start from verse one', 'first'],
    ['last verse', 'last'],
    ['read the last verse', 'last'],
    ['read to the end', 'last']
  ];
  cases.forEach(([text, expected]) => {
    assert.strictEqual(live.detectNavigationCommand(text), expected, `"${text}" should be ${expected}`);
  });
  assert.strictEqual(live.detectNavigationCommand('let us pray'), '');
  assert.strictEqual(live.detectNavigationCommand('turn with me to John chapter three verse sixteen'), '');
});

test('a spoken version request names the translation, and only when asked', () => {
  const versions = ['KJV', 'NASB', 'NKJV', 'NLT'];
  const request = (text, list = versions) => {
    const hit = live.detectVersionRequest(text, list);
    return hit ? hit.versionId : null;
  };
  assert.strictEqual(request('read from the King James'), 'KJV');
  assert.strictEqual(request('let us read in the New Living Translation'), 'NLT');
  assert.strictEqual(request('switch to the new king james version'), 'NKJV');
  /* The longest alias wins, so "new king james" is never read as "king james". */
  assert.strictEqual(request('use the new king james'), 'NKJV');
  /* No intent and no version word: a sermon that says "bible" switches nothing. */
  assert.strictEqual(request('we are going to read from the word of god today'), null);
  assert.strictEqual(request('turn with me to John chapter three verse sixteen'), null);
});

test('a version that is not installed is named, not silently ignored', () => {
  /* The bundle is KJV only. A request for anything else has to come back with
     the version the speaker asked for and `available: false`, so the caller can
     say so by name instead of doing nothing. */
  const onlyKjv = ['KJV'];
  const hit = (text, list = onlyKjv) => live.detectVersionRequest(text, list);

  assert.deepStrictEqual(
    { ...hit('use the New Living Translation') },
    { versionId: 'NLT', label: 'New Living Translation', available: false }
  );
  assert.strictEqual(hit('switch to the New International Version').versionId, 'NIV');
  assert.strictEqual(hit('let us read in the English Standard Version').versionId, 'ESV');
  assert.strictEqual(hit('read from the New American Standard Bible').versionId, 'NASB');
  assert.strictEqual(hit('give me the Amplified').versionId, 'AMP');
  assert.strictEqual(hit('give me the Amplified').label, 'Amplified Bible');
  assert.strictEqual(hit('read from the King James').available, true);
});

test('New King James is never read as King James when NKJV is missing', () => {
  /* The bug this replaces: with KJV alone the candidates were KJV's aliases, so
     "king james version" matched the tail of "new king james version" and the
     operator silently got the wrong translation. */
  const hit = live.detectVersionRequest('switch to the new king james version', ['KJV']);
  assert.strictEqual(hit.versionId, 'NKJV');
  assert.strictEqual(hit.available, false);
  assert.strictEqual(hit.label, 'New King James Version');
  /* With NKJV installed it switches, as before. */
  const installed = live.detectVersionRequest('switch to the new king james version', ['KJV', 'NKJV']);
  assert.strictEqual(installed.versionId, 'NKJV');
  assert.strictEqual(installed.available, true);
});

test('an imported translation can be asked for by its own id', () => {
  /* A library the alias table has never heard of is still requestable by the
     name the panel knows it by. */
  const hit = live.detectVersionRequest('read from the MSG', ['KJV', 'MSG']);
  assert.strictEqual(hit.versionId, 'MSG');
  assert.strictEqual(hit.available, true);
  assert.strictEqual(hit.label, 'MSG');
});

test('the misheard Louis Segond still names the translation', () => {
  /* Every local model mishears the French name; the aliases are the measured
     spellings. */
  ['read from the Louis Segond', 'read from the Louis second', 'read from the Louie Second',
    'read from the Louis II', 'read from the louis sagham'].forEach((text) => {
    const hit = live.detectVersionRequest(text, ['KJV', 'LSG']);
    assert.ok(hit, `"${text}" should name a version`);
    assert.strictEqual(hit.versionId, 'LSG', `"${text}"`);
  });
});

// ---------------------------------------------------------------------------
// Embedding rerank (Studio's verse-hybrid-service, rerank half)
// ---------------------------------------------------------------------------

/* The detector asks BSPVerseEmbeddings for a cosine, so a stub is enough to
   prove the ordering rule without a 47 MB matrix or a model. */
function withEmbeddings(cosines, fn) {
  const previous = sandbox.BSPVerseEmbeddings;
  sandbox.BSPVerseEmbeddings = {
    cosineFor: (_matrix, _vector, book, chapter, verse) => {
      const key = `${book} ${chapter}:${verse}`;
      return Object.prototype.hasOwnProperty.call(cosines, key) ? cosines[key] : null;
    }
  };
  try { return fn(); } finally { sandbox.BSPVerseEmbeddings = previous; }
}

test('the embedding half reorders admitted candidates and leaves confidence alone', () => {
  const text = 'the Lord is good';
  const matrix = { dim: 384, count: 1, index: new Map(), data: new Float32Array(384) };
  const vector = new Float32Array(384);
  /* BM25 puts Psalms 145:9 first; the embedding prefers Lamentations 3:25.
     Both looks are reranked, because a promoted verse is a new guess to the
     gate and has to prove itself twice like any other. */
  const reranked = withEmbeddings({ 'Psalms 145:9': 0.10, 'Lamentations 3:25': 0.90, 'Nahum 1:7': 0.20 }, () => {
    const detector = makeDetector();
    detector.detectTranscript(text, 'KJV', { isFinal: true, queryVector: vector, matrix });
    return detector.detectTranscript(text, 'KJV', { isFinal: true, queryVector: vector, matrix });
  });
  assert.ok(reranked.bestMatch, 'the guess still reaches the wall on its second look');
  assert.strictEqual(reranked.bestMatch.displayRef, 'Lamentations 3:25');
  /* The gate and the floor read confidence, so it must not move: the same
     verse carries the same number it had before the rerank. */
  const plain = (() => {
    const detector = makeDetector();
    detector.detectTranscript(text, 'KJV', { isFinal: true });
    return detector.detectTranscript(text, 'KJV', { isFinal: true });
  })();
  const sameVerse = plain.quotedMatches.find((match) => match.displayRef === 'Lamentations 3:25');
  assert.ok(sameVerse, 'Lamentations 3:25 is among the BM25 candidates');
  assert.strictEqual(reranked.bestMatch.confidence, sameVerse.confidence);
});

test('a promoted verse still has to prove itself twice', () => {
  const text = 'the Lord is good';
  const matrix = { dim: 384, count: 1, index: new Map(), data: new Float32Array(384) };
  const vector = new Float32Array(384);
  const first = withEmbeddings({ 'Psalms 145:9': 0.10, 'Lamentations 3:25': 0.90 }, () => {
    const detector = makeDetector();
    return detector.detectTranscript(text, 'KJV', { isFinal: true, queryVector: vector, matrix });
  });
  assert.strictEqual(first.bestMatch, null, 'a reranked guess is still a guess');
});

test('without a vector or a matrix the order is exactly BM25', () => {
  const text = 'the Lord is good';
  const plain = (() => {
    const detector = makeDetector();
    detector.detectTranscript(text, 'KJV', { isFinal: true });
    return detector.detectTranscript(text, 'KJV', { isFinal: true });
  })();
  const noVector = (() => {
    const detector = makeDetector();
    detector.detectTranscript(text, 'KJV', { isFinal: true });
    return detector.detectTranscript(text, 'KJV', { isFinal: true, matrix: { dim: 384, count: 0, index: new Map(), data: new Float32Array(0) } });
  })();
  assert.strictEqual(noVector.bestMatch.displayRef, plain.bestMatch.displayRef);
});

test('the embedding half cannot add a verse the gate refused', () => {
  const matrix = { dim: 384, count: 1, index: new Map(), data: new Float32Array(384) };
  const vector = new Float32Array(384);
  const result = withEmbeddings({ 'Psalms 33:2': 0.99 }, () => {
    const detector = makeDetector();
    return detector.detectTranscript('praise the lord', 'KJV', { isFinal: true, queryVector: vector, matrix });
  });
  assert.strictEqual(result.bestMatch, null, 'a phrase BM25 refused stays refused');
});

test('a candidate the matrix does not cover keeps its place', () => {
  const text = 'the Lord is good';
  const matrix = { dim: 384, count: 1, index: new Map(), data: new Float32Array(384) };
  const vector = new Float32Array(384);
  const result = withEmbeddings({ 'Lamentations 3:25': 0.90 }, () => {
    const detector = makeDetector();
    detector.detectTranscript(text, 'KJV', { isFinal: true, queryVector: vector, matrix });
    return detector.detectTranscript(text, 'KJV', { isFinal: true, queryVector: vector, matrix });
  });
  assert.ok(result.bestMatch);
  assert.strictEqual(result.bestMatch.displayRef, 'Lamentations 3:25');
  /* The two candidates with no cosine follow in their BM25 order, not dropped. */
  assert.strictEqual(result.quotedMatches.length, 3);
});

// ---------------------------------------------------------------------------
// Cloud engine request options (Studio's deepgram-service.cjs)
// ---------------------------------------------------------------------------

function loadHelperScript(file) {
  const box = { console };
  box.window = box;
  box.globalThis = box;
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), box, { filename: file });
  return box;
}

test('the cloud engine asks Deepgram for the options Studio asks for', () => {
  const box = loadHelperScript('helper-app/engine-deepgram.js');
  const url = box.BSP_DEEPGRAM_BUILD_URL('nova-2', 'en');
  const params = new URL(url).searchParams;
  assert.strictEqual(params.get('model'), 'nova-2');
  assert.strictEqual(params.get('language'), 'en');
  assert.strictEqual(params.get('punctuate'), 'true');
  /* smart_format is what turns "3 16" into "3:16" before the parser sees it. */
  assert.strictEqual(params.get('smart_format'), 'true');
  assert.strictEqual(params.get('interim_results'), 'true');
  /* Studio endpoints at 250, not our old 400. */
  assert.strictEqual(params.get('endpointing'), '250');
  assert.strictEqual(params.get('vad_events'), 'true');
  assert.strictEqual(params.get('utterance_end_ms'), '1000');
  /* The book names are boosted, and the two words that frame a citation. */
  const keywords = params.getAll('keywords');
  assert.ok(keywords.includes('Psalms:2.5'), 'Psalms is boosted');
  assert.ok(keywords.includes('Corinthians:2.5'), 'Corinthians is boosted');
  assert.ok(keywords.includes('Chapter:2.0'));
  assert.ok(keywords.includes('Verse:2.0'));
  assert.strictEqual(keywords.length, box.BSP_DEEPGRAM_KEYWORDS.length + 2);
});

test('the cloud engine leaves the language off when it is auto', () => {
  const box = loadHelperScript('helper-app/engine-deepgram.js');
  const params = new URL(box.BSP_DEEPGRAM_BUILD_URL('nova-3', 'auto')).searchParams;
  assert.strictEqual(params.get('language'), null);
  assert.strictEqual(params.get('model'), 'nova-3');
});

// ---------------------------------------------------------------------------
// Close Match history (Studio's close-match-history.ts)
// ---------------------------------------------------------------------------

test('Close Match remembers the verse that lost the best slot, and only then', () => {
  const box = loadHelperScript('js/panel/close-match-history.js');
  const api = box.BSPCloseMatches;
  const slot = (reference, at) => ({ reference, book: 'John', chapter: 3, verse: 16, text: 'x', version: 'KJV', score: 0.9, mode: 'verbatim', at });

  /* Same verse again is not a replacement. */
  assert.strictEqual(api.handoffOnReplacement(slot('John 3:16', 1), 'John 3:16'), null);
  /* No detection at all leaves the slot as it was. */
  assert.strictEqual(api.handoffOnReplacement(slot('John 3:16', 1), null), null);
  assert.strictEqual(api.handoffOnReplacement(null, 'John 3:16'), null);

  const row = api.handoffOnReplacement(slot('John 3:16', 1000), 'Romans 8:28');
  assert.ok(row);
  assert.strictEqual(row.reference, 'John 3:16');
  assert.strictEqual(row.seenAt, 1000);
  assert.strictEqual(row.score, 0.9);
});

test('Close Match keeps six verses, newest first, one row per verse', () => {
  const box = loadHelperScript('js/panel/close-match-history.js');
  const api = box.BSPCloseMatches;
  const row = (reference, at) => ({ reference, book: 'John', chapter: 3, verse: 16, text: '', version: 'KJV', score: null, mode: null, seenAt: at });

  let list = [];
  for (let i = 0; i < 8; i += 1) list = api.rememberCloseMatch(list, row(`Ref ${i}`, i));
  assert.strictEqual(list.length, api.CLOSE_MATCH_CAP);
  assert.strictEqual(list[0].reference, 'Ref 7', 'newest first');
  assert.strictEqual(list[5].reference, 'Ref 2', 'old rows fall off the end');

  /* A verse seen again is bumped, not duplicated. */
  list = api.rememberCloseMatch(list, row('Ref 3', 99));
  assert.strictEqual(list.length, api.CLOSE_MATCH_CAP);
  assert.strictEqual(list[0].reference, 'Ref 3');
  assert.strictEqual(list.filter((entry) => entry.reference === 'Ref 3').length, 1);
});

test('Close Match counts its rows plus the suggestions after the best one', () => {
  const box = loadHelperScript('js/panel/close-match-history.js');
  const api = box.BSPCloseMatches;
  assert.strictEqual(api.closeMatchColumnCount(0, 0), 0);
  assert.strictEqual(api.closeMatchColumnCount(0, 1), 0, 'the best match has its own panel');
  assert.strictEqual(api.closeMatchColumnCount(2, 3), 4);
  assert.strictEqual(api.closeMatchAge(1000, 1000), 'just now');
  assert.strictEqual(api.closeMatchAge(1000, 12000), '11 s ago');
  assert.strictEqual(api.closeMatchAge(1000, 121000), '2 min ago');
});

// ---------------------------------------------------------------------------
// The spoken-reference normaliser
//
// One layer between a transcript and the parser, so every speech model is
// corrected the same way. The cases below are the shapes the six local models
// actually produced in the parity run (scripts/asr-reference-parity.cjs), not
// invented ones.
// ---------------------------------------------------------------------------

const normaliser = sandbox.BSPReferenceNormaliser;

function resolved(text) {
  const match = makeDetector().detectDirect(live.normalizeTranscript(text), 'KJV').bestMatch;
  if (!match) return null;
  return match.verseStart == null ? `${match.book} ${match.chapter}` : `${match.book} ${match.chapter}:${match.verseStart}`;
}

test('spoken numbers become digits, and two numbers stay two', () => {
  assert.strictEqual(normaliser.normalize('john one one').text, 'john 1 1');
  assert.strictEqual(normaliser.normalize('exodus fourteen ten').text, 'exodus 14 10');
  assert.strictEqual(resolved('John one one'), 'John 1:1');
  assert.strictEqual(resolved('Exodus fourteen ten'), 'Exodus 14:10');
  assert.strictEqual(resolved('revelation twenty two twenty one'), 'Revelation 22:21');
});

test('compound numbers are read as one number', () => {
  assert.strictEqual(normaliser.normalize('psalm twenty three one').text, 'psalm 23 1');
  assert.strictEqual(normaliser.normalize('psalm one hundred and nineteen one hundred and five').text, 'psalm 119 105');
  assert.strictEqual(resolved('psalm one hundred and nineteen one hundred and five'), 'Psalms 119:105');
});

test('a joining word is never swallowed by a number', () => {
  /* "five and six" is two verses, not verse five and a stray six. */
  assert.strictEqual(normaliser.normalize('proverbs chapter three verse five and six').text, 'proverbs chapter 3 verse 5 and 6');
  assert.strictEqual(resolved('Proverbs chapter three verse five and six'), 'Proverbs 3:5');
});

test('ordinals become numbered books', () => {
  assert.strictEqual(normaliser.normalize('second timothy one seven').text, '2 timothy 1 7');
  assert.strictEqual(resolved('second timothy one seven'), '2 Timothy 1:7');
  assert.strictEqual(resolved('turn with me to first corinthians thirteen four'), '1 Corinthians 13:4');
  /* An ordinal in front of an ordinary word is not a book. */
  assert.strictEqual(normaliser.normalize('the first time').text, 'the first time');
});

test('Spanish ordinals and cardinals become numbered books', () => {
  assert.strictEqual(normaliser.normalize('primera de corintios trece cuatro').text, '1 corintios trece cuatro');
  assert.strictEqual(resolved('primera de corintios trece cuatro'), '1 Corinthians 13:4');
  assert.strictEqual(resolved('primera corintios 13:4'), '1 Corinthians 13:4');
  assert.strictEqual(resolved('segunda de timoteo tres dieciséis'), '2 Timothy 3:16');
  assert.strictEqual(resolved('tercera de juan uno dos'), '3 John 1:2');
  assert.strictEqual(resolved('uno juan cuatro ocho'), '1 John 4:8');
  /* The book lookup is still the gate: ordinary Spanish phrases stay put. */
  assert.strictEqual(normaliser.normalize('primera de todo').text, 'primera de todo');
  assert.strictEqual(normaliser.normalize('uno más').text, 'uno más');
});

test('chapter and verse markers collapse to a reference', () => {
  assert.strictEqual(normaliser.normalize('john chapter three verse sixteen').text, 'john 3:16');
  assert.strictEqual(normaliser.normalize('john chapter three').text, 'john chapter 3');
});

test('a bare number is split by the book it follows', () => {
  /* Whisper writes the separator as nothing at all. */
  assert.strictEqual(resolved('Exodus 1410'), 'Exodus 14:10');
  assert.strictEqual(resolved('Revelation 2221'), 'Revelation 22:21');
  assert.strictEqual(resolved('Psalm 231'), 'Psalms 23:1');
  assert.strictEqual(resolved('2 Timothy 17'), '2 Timothy 1:7');
  assert.strictEqual(resolved('John 316'), 'John 3:16');
  /* A number that is a real chapter stays a chapter. */
  assert.strictEqual(resolved('Psalm 121'), 'Psalms 121');
  assert.strictEqual(resolved('Psalm 119'), 'Psalms 119');
  assert.strictEqual(resolved('John 11'), 'John 11');
});

test('a hyphen is a range unless it cannot be one', () => {
  assert.strictEqual(resolved('John 1-1'), 'John 1:1');
  assert.strictEqual(resolved('Revelation 22-21'), 'Revelation 22:21');
  assert.strictEqual(resolved('Romans 8-28'), 'Romans 8:28');
  /* A real chapter range is left alone. */
  assert.strictEqual(normaliser.normalize('john 3-4').text, 'john 3-4');
  assert.strictEqual(normaliser.normalize('psalm 119-120').text, 'psalm 119-120');
});

test('a misheard book name is pulled back to the book', () => {
  assert.strictEqual(resolved('exoduss fourteen ten'), 'Exodus 14:10');
  assert.strictEqual(resolved('revalation twenty two twenty one'), 'Revelation 22:21');
  assert.strictEqual(resolved('galations five twenty two'), 'Galatians 5:22');
  assert.strictEqual(resolved('proverbz chapter three verse five'), 'Proverbs 3:5');
  assert.strictEqual(resolved('deutoronomy six five'), 'Deuteronomy 6:5');
});

test('a book name split in two is joined', () => {
  assert.strictEqual(normaliser.normalize('philip pians four thirteen').text, 'philippians 4 13');
  assert.strictEqual(resolved('philip pians four thirteen'), 'Philippians 4:13');
  assert.strictEqual(resolved('deutero nomy six five'), 'Deuteronomy 6:5');
  /* "He brews" needs no join — "He" is already an alias for Hebrews — but the
     "won" it ends on is a number and has to be read as one. */
  assert.strictEqual(resolved('He brews 11 won'), 'Hebrews 11:1');
});

test('a book name that is an ordinary word is not a citation', () => {
  ['mark my words', 'he acts quickly', 'the numbers are wrong', 'job was hard', 'look at this',
    'ruth said so', 'james and john were brothers', 'judges were appointed'].forEach((phrase) => {
    const books = normaliser.normalize(phrase).changes.filter((c) => c.kind === 'book');
    assert.strictEqual(books.length, 0, `"${phrase}" must not name a book`);
  });
});

test('a correction is refused when two books are equally near', () => {
  /* "timothy" alone is the first or the second letter; the layer will not pick.
     A numbered book is only matched against a phrase that carries its number,
     which is why the ordinal pass runs before this one. */
  assert.strictEqual(normaliser.nearestBook('timothy'), null);
  assert.strictEqual(normaliser.nearestBook('peter'), null);
  assert.strictEqual(normaliser.nearestBook('2 timothy').book, '2 Timothy');
});

test('the normaliser never invents a book in ordinary scripture text', () => {
  /* Every verse of the King James, which is 31 102 sentences of English that
     say "mark", "job", "acts", "numbers", "ruth", "james" and "judges" as
     ordinary words. A layer that corrects a book name here is a layer that will
     correct one in a sermon. */
  let corrections = 0;
  let firstExample = '';
  kjv.forEach((chapter) => {
    chapter.content.split('\n').forEach((line) => {
      if (!line || line.startsWith('[')) return;
      const text = line.replace(/^\d+\s+/, '');
      const changes = normaliser.normalize(text).changes.filter((c) => c.kind === 'book');
      if (changes.length) {
        corrections += changes.length;
        if (!firstExample) firstExample = `${chapter.title}: ${text.slice(0, 60)} → ${changes[0].from} as ${changes[0].to}`;
      }
    });
  });
  assert.strictEqual(corrections, 0, `invented ${corrections} book(s), first: ${firstExample}`);
});

test('a transcript that is already well formed is left alone', () => {
  /* The cloud engine is asked for smart_format, so Deepgram already returns
     digits and colons. The layer has to be a no-op on that shape, and running
     it twice has to change nothing the first run did not. */
  ['John 3:16', 'Turn with me to 1 Corinthians 13:4.', 'Revelation 22:21',
    'Psalm 23:1', '2 Timothy 1:7', 'Psalm 119:105'].forEach((text) => {
    const once = normaliser.normalize(text).text;
    assert.strictEqual(once, text, `"${text}" must be unchanged`);
    assert.strictEqual(normaliser.normalize(once).text, once, `"${text}" must be stable`);
  });
});

test('every model spelling of one utterance resolves to the same verse', () => {
  /* The same citation as the six models wrote it in the parity run. */
  const spellings = [
    'John 1:1', 'John 1.1', 'John 1, 1.', 'John 1-1',
    'Exodus fourteen ten.', 'Exodus 1410', 'Exodus 14.10',
    'Revelation 22:21', 'Revelation 2221', 'Revelation 22-21',
    'Psalm twenty three one.', 'Psalm 23 1', 'Psalm 231', 'Some twenty-three won.',
    'Second Timothy 1:7', '2 Timothy 1.7', '2nd Timothy 17', 'Second Timothy One Seven.'
  ];
  const expected = ['John 1:1', 'John 1:1', 'John 1:1', 'John 1:1',
    'Exodus 14:10', 'Exodus 14:10', 'Exodus 14:10',
    'Revelation 22:21', 'Revelation 22:21', 'Revelation 22:21',
    'Psalms 23:1', 'Psalms 23:1', 'Psalms 23:1', 'Psalms 23:1',
    '2 Timothy 1:7', '2 Timothy 1:7', '2 Timothy 1:7', '2 Timothy 1:7'];
  spellings.forEach((spelling, index) => {
    assert.strictEqual(resolved(spelling), expected[index], `"${spelling}"`);
  });
});

// ---------------------------------------------------------------------------
// Version-aware resolution: the active translation's own book names
// ---------------------------------------------------------------------------

const importApi = sandbox.BSPBibleImport;
const bookTables = sandbox.BSP_BIBLE_BOOK_TRANSLATIONS;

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
  return kjv.map((item) => {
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

function localizedDetector(language, versionId) {
  const names = localizedNamesFor(language);
  const chapters = localizedChaptersFor(language, versionId);
  return makeDetector({
    getChapters: (id) => (id === 'KJV' ? kjv : (id === versionId ? chapters : null)),
    getLocalizedBookNames: (id) => (id === versionId ? names : [])
  });
}

function localizedDirect(detector, text, versionId) {
  return detector.detectDirect(text, versionId, {}).bestMatch;
}

test('a German Bible resolves its own book names, typed and spoken', () => {
  const detector = localizedDetector('german', 'GER');
  const typed = localizedDirect(detector, 'Johannes 3:16', 'GER');
  assert.strictEqual(typed.book, 'John');
  assert.strictEqual(typed.chapter, 3);
  assert.strictEqual(typed.verseStart, 16);
  assert.ok(typed.excerpt.includes('For God so loved the world'), typed.excerpt);
  const spoken = localizedDirect(detector, 'turn to Johannes chapter three verse sixteen', 'GER');
  assert.strictEqual(spoken.displayRef, 'John 3:16');
  const genesis = localizedDirect(detector, '1 Mose 1:1', 'GER');
  assert.strictEqual(genesis.displayRef, 'Genesis 1:1');
  const numbered = localizedDirect(detector, '1. Johannes 3:16', 'GER');
  assert.strictEqual(numbered.displayRef, '1 John 3:16');
});

test('Igbo Jọn is John, not Jonah, in typed and spoken references', () => {
  const detector = localizedDetector('igbo', 'IGB');
  assert.strictEqual(ref.normalizeBookName('Jọn'), 'John');
  assert.strictEqual(ref.normalizeBookName('Jon'), 'Jonah');
  const typed = localizedDirect(detector, 'Jọn 3:16', 'IGB');
  assert.strictEqual(typed.displayRef, 'John 3:16');
  const spoken = localizedDirect(detector, 'read Jọn chapter three verse sixteen', 'IGB');
  assert.strictEqual(spoken.displayRef, 'John 3:16');
  const first = localizedDirect(detector, '1 Jọn 4:8', 'IGB');
  assert.strictEqual(first.displayRef, '1 John 4:8');
});

test('Sinhala මාක් is Mark and මීකා is Micah, typed and spoken', () => {
  const names = localizedNamesFor('sinhala');
  assert.notStrictEqual(importApi.fold('මාක්'), importApi.fold('මීකා'));
  assert.strictEqual(importApi.localizeReferenceInput('මාක් 3:16', names), 'Mark 3:16');
  assert.strictEqual(importApi.localizeReferenceInput('මීකා 1:1', names), 'Micah 1:1');
  const detector = localizedDetector('sinhala', 'SIN');
  const mark = localizedDirect(detector, 'මාක් 3:16', 'SIN');
  assert.strictEqual(mark.displayRef, 'Mark 3:16');
  const micah = localizedDirect(detector, 'මීකා 1:1', 'SIN');
  assert.strictEqual(micah.displayRef, 'Micah 1:1');
  const spoken = localizedDirect(detector, 'read මාක් chapter three verse sixteen', 'SIN');
  assert.strictEqual(spoken.displayRef, 'Mark 3:16');
});

test('Estonian Johannese resolves to John and Johannese 1 to 1 John', () => {
  const names = localizedNamesFor('estonian');
  assert.strictEqual(importApi.localizeReferenceInput('Johannese 3:16', names), 'John 3:16');
  assert.strictEqual(importApi.localizeReferenceInput('Johannese 1 1:1', names), '1 John 1:1');
  assert.strictEqual(importApi.localizeReferenceInput('Moosese 1:1', names), 'Genesis 1:1');
  assert.strictEqual(importApi.localizeReferenceInput('Moosese 2:1', names), 'Exodus 2:1');
  const detector = localizedDetector('estonian', 'EST');
  const typed = localizedDirect(detector, 'Johannese 3:16', 'EST');
  assert.strictEqual(typed.displayRef, 'John 3:16');
  const spoken = localizedDirect(detector, 'Johannese three sixteen', 'EST');
  assert.strictEqual(spoken.displayRef, 'John 3:16');
  const first = localizedDirect(detector, 'first Johannese 3 16', 'EST');
  assert.strictEqual(first.displayRef, '1 John 3:16');
});

test('a name two languages give to different books follows the active version', () => {
  const kachin = localizedDetector('kachin', 'KAC');
  const lugbara = localizedDetector('lugbara', 'LUG');
  assert.strictEqual(localizedDirect(kachin, 'Tara 1:1', 'KAC').displayRef, 'Deuteronomy 1:1');
  assert.strictEqual(localizedDirect(lugbara, 'Tara 1:1', 'LUG').displayRef, 'Numbers 1:1');
  const tokPisin = localizedDetector('tok_pisin', 'TPI');
  assert.strictEqual(localizedDirect(tokPisin, 'Lo 1:1', 'TPI').displayRef, 'Deuteronomy 1:1');
  assert.strictEqual(localizedDirect(tokPisin, 'Jon 3:16', 'TPI').displayRef, 'John 3:16');
  assert.strictEqual(ref.normalizeBookName('Jon'), 'Jonah');
  /* 'Ló' is Proverbs in Fon and Ghomala; 'Lo' is Deuteronomy in Tok Pisin. */
  const fon = localizedDetector('fon', 'FON');
  assert.strictEqual(localizedDirect(fon, 'Ló 1:1', 'FON').displayRef, 'Proverbs 1:1');
  assert.strictEqual(localizedDirect(fon, 'Lo 1:1', 'FON').displayRef, 'Proverbs 1:1');
  /* Dangme 'La' is Psalms, not Lamentations, when the version records it. */
  const dangmeNames = [
    { number: 19, code: 'PSA', name: 'La' },
    { number: 25, code: 'LAM', name: 'Lamentations' }
  ];
  const dangme = makeDetector({
    getChapters: () => null,
    getLocalizedBookNames: (id) => (id === 'DAN' ? dangmeNames : [])
  });
  assert.strictEqual(localizedDirect(dangme, 'La 1:1', 'DAN').displayRef, 'Psalms 1:1');
  assert.strictEqual(localizedDirect(dangme, 'Lamentations 1:1', 'DAN').displayRef, 'Lamentations 1:1');
});

test('traditional and simplified Chinese resolve their own book spellings', () => {
  const traditional = localizedDetector('chinese_traditional', 'ZHT');
  const simplified = localizedDetector('chinese', 'ZHS');
  assert.strictEqual(localizedDirect(traditional, '馬太福音 1:1', 'ZHT').displayRef, 'Matthew 1:1');
  assert.strictEqual(localizedDirect(simplified, '马太福音 1:1', 'ZHS').displayRef, 'Matthew 1:1');
  assert.strictEqual(localizedDirect(traditional, '約翰福音 3:16', 'ZHT').displayRef, 'John 3:16');
  assert.strictEqual(localizedDirect(simplified, '约翰福音 3:16', 'ZHS').displayRef, 'John 3:16');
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
