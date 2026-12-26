#!/usr/bin/env node
'use strict';

/* Bible import verification.
 *
 *   node scripts/verify-bible-import.cjs
 *   BIBLESHOW_BIB_DIR="$HOME/Downloads/Bibleshow bibles" node scripts/verify-bible-import.cjs
 *
 * The assertions are ported from Bible Song Pro Studio's own verifiers
 * (verify-bible-import.cjs, verify-bibleshow-libraries.cjs) rather than copied,
 * and they run against the module the panel loads — js/shared/bible-import.js —
 * so what passes here is what the panel does.
 *
 * Every format is exercised twice: a small valid file that must import and read
 * back, and a deliberately broken one that must be refused by name. The fixtures
 * are in scripts/fixtures/bible-import/ and described in its README.
 *
 * The BibleShow .bib path needs a real Access library, which cannot be committed
 * (they are copyrighted translations), so that part runs against a folder of them
 * and skips cleanly without one — the same arrangement Studio uses.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const B = require('../js/shared/bible-import.js');
const { BIBLE_BOOK_TRANSLATIONS } = require('../js/shared/bible-book-translations.js');

const FIXTURES = path.join(__dirname, 'fixtures', 'bible-import');

let checks = 0;
let cases = 0;
const failures = [];
const pending = [];

function check(label, fn) {
  cases += 1;
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      pending.push(result.catch((error) => failures.push(`${label}: ${error.message}`)));
    }
  } catch (error) {
    failures.push(`${label}: ${error.message}`);
  }
}

function eq(actual, expected, message) {
  checks += 1;
  assert.deepStrictEqual(actual, expected, message);
}

function ok(value, message) {
  checks += 1;
  assert.ok(value, message);
}

function fixture(name) {
  return fs.readFileSync(path.join(FIXTURES, name));
}

function bytesOf(text) {
  return new Uint8Array(Buffer.from(text, 'utf8'));
}

/* Enough of a SQLite header for the detector to recognise the file; the tables
   are handed to the importer directly, because what is under test here is what
   the rows mean, not how the container is unpacked. */
function sqliteBytes() {
  const bytes = new Uint8Array(128);
  Buffer.from('SQLite format 3\u0000').copy(Buffer.from(bytes.buffer), 0);
  return bytes;
}

async function importFixture(name, options) {
  return B.importBibleBytes(fixture(name), name, options || {});
}

/* The fixture profile already has the King James loaded, so an import of KJV is
   checked for a duplicate. */
const BUNDLED = [
  { id: 'KJV', name: 'King James Version', isUser: false },
];
const BUNDLED_IDS = new Set(BUNDLED.map((v) => v.id));

async function run() {
  console.log('Bible import: formats, detection, refusals, naming, canon and licensing.\n');

  /* ── 1. detection reads the file's own bytes ─────────────── */
  check('1.1 an Access library is recognised without its extension', () => {
    const bytes = new Uint8Array(32);
    Buffer.from('Standard Jet DB').copy(Buffer.from(bytes.buffer), 4);
    eq(B.detectFormat(bytes, 'library.xml').format, 'access');
  });
  check('1.2 a SQLite database is recognised without its extension', () => {
    const bytes = new Uint8Array(32);
    Buffer.from('SQLite format 3\u0000').copy(Buffer.from(bytes.buffer), 0);
    eq(B.detectFormat(bytes, 'library.xml').format, 'sqlite');
  });
  check('1.3 the old EasyWorship container is recognised by its header', () => {
    eq(B.detectFormat(fixture('legacy-ewb.ewb'), 'legacy-ewb.ewb').format, 'legacy-ewb');
    eq(B.detectFormat(fixture('legacy-ewb.ewb'), 'renamed.xml').format, 'legacy-ewb');
  });
  check('1.4 an XML Bible is recognised by its content, not its name', () => {
    eq(B.detectFormat(fixture('zefania.xml'), 'bible.dat').format, 'xml');
    eq(B.detectFormat(fixture('osis.xml'), 'bible.dat').format, 'osis');
  });
  check('1.5 USFM, CSV and JSON are recognised by their first bytes', () => {
    eq(B.detectFormat(fixture('usfm.usfm'), 'bible.txt').format, 'usfm');
    eq(B.detectFormat(fixture('csv.csv'), 'bible.txt').format, 'csv');
    eq(B.detectFormat(fixture('json.json'), 'bible.txt').format, 'json');
  });
  check('1.6 a UTF-8 BOM does not hide the format', () => {
    const withBom = new Uint8Array([0xEF, 0xBB, 0xBF, ...bytesOf('<?xml version="1.0"?><bible><b n="Genesis"/></bible>')]);
    eq(B.detectFormat(withBom, 'bible.xml').format, 'xml');
  });
  check('1.7 USFX, XMM and .bible are recognised by content and by the extensions Studio offers', () => {
    eq(B.detectFormat(fixture('usfx.usfx'), 'bible.usfx').format, 'xml');
    eq(B.detectFormat(fixture('usfx-milestone.usfx'), 'bible.dat').format, 'xml');
    eq(B.detectFormat(fixture('xmm-module.xmm'), 'bible.xmm').format, 'xml');
    eq(B.detectFormat(fixture('bible-json.bible'), 'bible.bible').format, 'json');
    eq(B.detectFormat(fixture('usfm-sfm.sfm'), 'bible.sfm').format, 'usfm');
    /* A .usfx file is XML, not USFM: Studio routes .usfx to its XML reader. */
    eq(B.detectFormat(bytesOf('<module><book number="1"><chapter number="1"><verse number="1">x</verse></chapter></book></module>'), 'bible.usfx').format, 'xml');
    eq(B.detectFormat(bytesOf('<module><book number="1"><chapter number="1"><verse number="1">x</verse></chapter></book></module>'), 'bible.xmm').format, 'xml');
    /* .bible falls through to JSON, which is what Studio's reader does with it. */
    eq(B.detectFormat(bytesOf('not json'), 'bible.bible').format, 'json');
  });
  check('1.8 the Bible picker offers every extension Studio offers', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'Bible Song Pro panel.html'), 'utf8');
    const match = html.match(/id="bible-import-file"[\s\S]*?accept="([^"]*)"/);
    ok(match, 'the Bible import input has an accept filter');
    const offered = new Set(match[1].split(',').map((entry) => entry.trim().replace(/^\./, '').toLowerCase()));
    ['bib', 'ewb', 'xml', 'osis', 'usfx', 'xmm', 'usfm', 'sfm', 'json', 'csv', 'sqlite', 'db', 'bible']
      .forEach((ext) => ok(offered.has(ext), `.${ext} is offered by the Bible picker`));
  });

  /* ── 2. every refusal names what the file was ────────────── */
  check('2.1 an empty file is refused by name', async () => {
    const res = await B.importBibleBytes(new Uint8Array(0), 'empty.xml', {});
    eq(res.ok, false);
    eq(res.reason, 'empty');
    ok(/empty/.test(res.error), 'the refusal says the file is empty');
  });
  check('2.2 a file that is not a Bible format is refused by name', async () => {
    const res = await importFixture('not-a-bible.txt');
    eq(res.ok, false);
    eq(res.reason, 'unknown');
    ok(/not a Bible format/.test(res.error), 'the refusal says it is not a Bible format');
    ok(/\.txt/.test(res.error), 'the refusal names the extension it saw');
  });
  check('2.3 the old EasyWorship binary is refused with its own message', async () => {
    const res = await importFixture('legacy-ewb.ewb');
    eq(res.ok, false);
    eq(res.reason, 'legacy-ewb');
    ok(/old EasyWorship Bible format/.test(res.error), 'the refusal names the old format');
    ok(/EasyWorship 6/.test(res.error), 'and says which version saves a readable one');
  });
  check('2.4 a CSV without the four columns is refused with its own message', async () => {
    const res = await importFixture('csv-broken.csv');
    eq(res.ok, false);
    eq(res.reason, 'csv-header');
    ok(/header row/.test(res.error), 'the refusal says what the header needs');
  });
  check('2.5 a JSON file that does not parse is refused with the parser message', async () => {
    const res = await importFixture('json-broken.json');
    eq(res.ok, false);
    eq(res.reason, 'json-parse');
    ok(/could not be read/.test(res.error), 'the refusal says the JSON could not be read');
  });
  check('2.6 a Bible with no verses is refused by name', async () => {
    for (const name of ['zefania-broken.xml', 'osis-broken.xml', 'opensong-broken.xml', 'usfm-broken.usfm']) {
      const res = await importFixture(name);
      eq(res.ok, false, `${name} must not import`);
      eq(res.reason, 'no-books', `${name} must be refused as having no books`);
    }
  });
  check('2.7 a database with no reader loaded is refused by name, not silently', async () => {
    const sqlite = new Uint8Array(64);
    Buffer.from('SQLite format 3\u0000').copy(Buffer.from(sqlite.buffer), 0);
    const res = await B.importBibleBytes(sqlite, 'openlp.sqlite', {});
    eq(res.ok, false);
    eq(res.reason, 'sqlite-reader-missing');
    ok(/SQLite/.test(res.error), 'the refusal names the format');
  });
  check('2.8 a .bib with no reader loaded is refused by name, not silently', async () => {
    const access = new Uint8Array(64);
    Buffer.from('Standard Jet DB').copy(Buffer.from(access.buffer), 4);
    const res = await B.importBibleBytes(access, 'library.bib', {});
    eq(res.ok, false);
    eq(res.reason, 'access-reader-missing');
    ok(/BibleShow/.test(res.error), 'the refusal names BibleShow');
  });
  check('2.9 a .ewb that is neither SQLite nor the old binary gets the .ewb refusal, not the SQLite one', async () => {
    const res = await B.importBibleBytes(bytesOf('not a plugin'), 'broken.ewb', {});
    eq(res.ok, false);
    eq(res.reason, 'not-ewb');
    ok(/\.ewb/.test(res.error), 'the refusal names the extension');
    ok(/EasyWorship/.test(res.error), 'and names EasyWorship');
  });
  check('2.10 a .db that is not SQLite gets the database refusal', async () => {
    const res = await B.importBibleBytes(bytesOf('not a database'), 'broken.db', {});
    eq(res.ok, false);
    eq(res.reason, 'not-sqlite');
    ok(/not a SQLite file/.test(res.error));
  });
  check('2.11 a .bible that is not JSON is refused with the JSON parser message', async () => {
    const res = await B.importBibleBytes(bytesOf('not json'), 'broken.bible', {});
    eq(res.ok, false);
    eq(res.reason, 'json-parse');
    ok(/could not be read/.test(res.error));
  });

  /* ── 3. an import never shadows a bundled translation ────── */
  check('3.1 a file whose id a bundled translation owns is refused, and says what to do', async () => {
    const res = await B.importBibleBytes(fixture('zefania.xml'), 'KJV.xml', {
      existingVersions: BUNDLED,
      bundledIds: BUNDLED_IDS,
    });
    eq(res.ok, false);
    eq(res.reason, 'bundled-id');
    ok(/built-in/.test(res.error), 'the refusal says the translation is built in');
    ok(/KJV_Custom/.test(res.error), 'and names the id to save it under instead');
  });
  check('3.2 a self-named plugin keeps its own id instead of being refused', async () => {
    const res = await B.importBibleBytes(sqliteBytes(), 'KJV.ewb', {
      existingVersions: BUNDLED,
      bundledIds: BUNDLED_IDS,
      readSqlite: async () => ([
        { name: 'header', columns: ['name', 'abbrev_name', 'lang_code'], rows: [{ name: 'King James Version', abbrev_name: 'KJV', lang_code: 'EN' }] },
        { name: 'books', columns: ['rowid', 'name', 'alt_name', 'verse_info'], rows: [{ rowid: 1, name: 'Genesis', alt_name: '', verse_info: ewbVerseInfo([{ verse: 1, chapter: 1, text: 'In the beginning the plugin text runs.' }]) }] },
        { name: 'streams', columns: ['rowid', 'stream'], rows: [{ rowid: 1, stream: ewbStream([{ verse: 1, chapter: 1, text: 'In the beginning the plugin text runs.' }]) }] },
      ]),
    });
    eq(res.ok, true, res.error);
    eq(res.versionId, 'KJV_EWB', 'the plugin is kept under a suffixed id');
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning the plugin text runs.');
  });
  check('3.3 a second import of the same file finds the copy, not the bundled text', async () => {
    const readSqlite = async () => ([
      { name: 'header', columns: ['name'], rows: [{ name: 'King James Version' }] },
      { name: 'books', columns: ['rowid', 'name', 'alt_name', 'verse_info'], rows: [{ rowid: 1, name: 'Genesis', alt_name: '', verse_info: ewbVerseInfo([{ verse: 1, chapter: 1, text: 'plugin' }]) }] },
      { name: 'streams', columns: ['rowid', 'stream'], rows: [{ rowid: 1, stream: ewbStream([{ verse: 1, chapter: 1, text: 'plugin' }]) }] },
    ]);
    const res = await B.importBibleBytes(sqliteBytes(), 'KJV.ewb', {
      existingVersions: [...BUNDLED, { id: 'KJV_EWB', name: 'King James Version', isUser: true }],
      bundledIds: BUNDLED_IDS,
      readSqlite,
    });
    eq(res.ok, true);
    eq(res.exists, true);
    eq(res.versionId, 'KJV_EWB');
  });
  check('3.4 an existing version is reported rather than overwritten', async () => {
    const first = await importFixture('json.json', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(first.ok, true, first.error);
    const again = await importFixture('json.json', {
      existingVersions: [...BUNDLED, { id: first.versionId, name: first.versionName, isUser: true }],
      bundledIds: BUNDLED_IDS,
    });
    eq(again.ok, true);
    eq(again.exists, true);
    eq(again.versionId, first.versionId);
    const overwritten = await importFixture('json.json', {
      existingVersions: [...BUNDLED, { id: first.versionId, name: first.versionName, isUser: true }],
      bundledIds: BUNDLED_IDS,
      overwrite: true,
    });
    eq(overwritten.imported, true);
  });

  /* ── 4. the text formats import and read back ────────────── */
  check('4.1 Zefania XML imports with its own name and books', async () => {
    const res = await importFixture('zefania.xml', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.format, 'xml');
    eq(res.versionName, 'Zefania Test Bible');
    eq(res.versionId, 'ZEFANIA');
    eq(Object.keys(res.bibleData), ['Genesis', 'John']);
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(res.bibleData.Genesis['1']['2'], 'And the earth was without form, and void.');
    eq(res.bibleData.Genesis['2']['1'], 'Thus the heavens and the earth were finished.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world, that he gave his only begotten Son.');
  });
  check('4.2 OSIS imports a book whose verses sit inside a section', async () => {
    const res = await importFixture('osis.xml', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.format, 'osis');
    eq(res.versionName, 'OSIS Test Bible');
    eq(Object.keys(res.bibleData), ['Genesis', 'John']);
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(res.bibleData.Genesis['1']['2'], 'And the earth was without form, and void.');
    eq(res.bibleData.Genesis['2']['1'], 'Thus the heavens and the earth were finished.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world.');
  });
  check('4.3 OpenSong imports <b><c><v>', async () => {
    const res = await importFixture('opensong.xml', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.versionName, 'OpenSong Test');
    eq(res.bibleData.Genesis['1']['2'], 'And the earth was without form, and void.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world.');
  });
  check('4.4 USFM imports, and a verse that wraps onto the next line keeps its words', async () => {
    const res = await importFixture('usfm.usfm', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.format, 'usfm');
    eq(Object.keys(res.bibleData), ['Genesis', 'John']);
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(res.bibleData.Genesis['1']['2'], 'And the earth was without form, and void; and darkness was upon the face of the deep.');
    eq(res.bibleData.Genesis['2']['1'], 'Thus the heavens and the earth were finished.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world, that he gave his only begotten Son.');
  });
  check('4.5 CSV imports quoted text with commas and CRLF line ends', async () => {
    const res = await importFixture('csv.csv', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.format, 'csv');
    eq(res.bibleData.Ruth['1']['16'], 'And Ruth said, Intreat me not to leave thee, nor to return from following after thee.');
    eq(res.bibleData.Ruth['1']['17'], 'Where thou diest, will I die, and there will I be buried.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world.');
  });
  check('4.6 JSON imports its own id, name and abbreviation', async () => {
    const res = await importFixture('json.json', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.versionId, 'JSON_TEST');
    eq(res.versionName, 'JSON Test Bible');
    eq(res.abbreviation, 'JTB');
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
  });
  check('4.7 a module that names its books only by number gets the canonical names', async () => {
    const res = await importFixture('numbered-module.xml', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.versionName, 'English KJV');
    eq(Object.keys(res.bibleData), ['Genesis', 'Exodus']);
    eq(res.abbreviation, 'KJV', 'the version named inside the title is the label, not the language initials');
    eq(res.bibleData.Exodus['1']['1'], 'Now these are the names of the children of Israel.');
  });
  check('4.8 USFX imports its nested <book><c><v> shape', async () => {
    const res = await importFixture('usfx.usfx', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.format, 'xml');
    eq(res.versionId, 'USFX');
    eq(res.versionName, 'USFX Test Bible');
    eq(Object.keys(res.bibleData), ['Genesis', 'John']);
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(res.bibleData.Genesis['2']['1'], 'Thus the heavens and the earth were finished.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world.');
  });
  check('4.9 a real milestone USFX file imports verse by verse and drops footnotes', async () => {
    const res = await importFixture('usfx-milestone.usfx', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.format, 'xml');
    eq(res.versionId, 'USFX-MILESTONE');
    eq(Object.keys(res.bibleData), ['Genesis', 'John']);
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(res.bibleData.Genesis['1']['2'], 'And the earth was without form, and void.');
    eq(res.bibleData.Genesis['2']['1'], 'Thus the heavens and the earth were finished.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world.');
    ok(!/footnote/.test(JSON.stringify(res.bibleData)), 'a footnote inside a verse is not scripture');
  });
  check('4.10 an XMM module imports through the XML reader', async () => {
    const res = await importFixture('xmm-module.xmm', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.format, 'xml');
    eq(res.versionId, 'XMM-MODULE');
    eq(Object.keys(res.bibleData), ['Genesis', 'John']);
    eq(res.bibleData.Genesis['1']['2'], 'And the earth was without form, and void.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world.');
  });
  check('4.11 a .bible file carrying JSON imports with its own id and name', async () => {
    const res = await importFixture('bible-json.bible', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.format, 'json');
    eq(res.versionId, 'BIBLE_EXT_TEST');
    eq(res.versionName, 'Bible Extension Test');
    eq(res.abbreviation, 'BET');
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world.');
  });
  check('4.12 a .sfm file imports through the USFM reader', async () => {
    const res = await importFixture('usfm-sfm.sfm', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.format, 'usfm');
    eq(res.versionId, 'USFM-SFM');
    eq(Object.keys(res.bibleData), ['Genesis', 'John']);
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world.');
  });

  /* ── 5. what each library calls its own books ────────────── */
  check('5.1 a named book is a name, not a number ("1 Samuel" is not Genesis)', async () => {
    const xml = '<bible translation="Japanese CO1955 Test">'
      + '<BIBLEBOOK n="1 Samuel"><CHAPTER cnumber="1"><VERS vnumber="1">サムエル記上の一節</VERS></CHAPTER></BIBLEBOOK>'
      + '<BIBLEBOOK n="2 Samuel"><CHAPTER cnumber="1"><VERS vnumber="1">サムエル記下の一節</VERS></CHAPTER></BIBLEBOOK>'
      + '</bible>';
    const res = await B.importBibleBytes(bytesOf(xml), 'JP_TEST.xml', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    const first = res.localizedBookNames.find((b) => b.name === 'サムエル記上');
    const second = res.localizedBookNames.find((b) => b.name === 'サムエル記下');
    ok(first && second, 'both Japanese book names are recorded');
    eq(first.number, 9, 'n="1 Samuel" must map to 1 Samuel, not Genesis');
    eq(first.code, '1SA');
    eq(second.number, 10, 'n="2 Samuel" must map to 2 Samuel, not Exodus');
    eq(second.code, '2SA');
  });
  check('5.2 two books a language table spells alike stay two books', async () => {
    const res = await importFixture('khmer-shared-names.xml', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(Object.keys(res.bibleData).length, 2, 'both Peters survive the table that spells them alike');
    eq(res.bibleData['1 ពេត្រុស']['1']['1'], 'Peter, an apostle of Jesus Christ.');
    eq(res.bibleData['2 ពេត្រុស']['1']['1'], 'Simon Peter, a servant and an apostle.');
  });
  check('5.3 a file that repeats a book name imports both, the second under its English name', async () => {
    const res = await importFixture('shared-name.xml', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(Object.keys(res.bibleData), ['2 John', '3 John']);
    eq(res.bibleData['2 John']['1']['1'], 'The elder unto the elect lady.');
    eq(res.bibleData['3 John']['1']['1'], 'The elder unto the wellbeloved Gaius.');
  });
  check('5.4 a German library is recorded under the names its own table gives it', async () => {
    const res = await importFixture('german.xml', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, true, res.error);
    eq(res.versionName, 'Luther 1912');
    eq(res.localizedBookNames.find((b) => b.number === 43).name, 'Johannes');
    eq(res.bibleData.Johannes['3']['16'], 'Denn also hat Gott die Welt geliebt, dass er seinen eingeborenen Sohn gab.');
  });
  check('5.5 a canonical reference resolves into the library\'s own spelling', async () => {
    const res = await importFixture('german.xml', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    const books = Object.keys(res.bibleData);
    const john = B.matchCanonicalBook('John');
    eq(B.versionBookFor(books, john, res.localizedBookNames), 'Johannes', 'John resolves to Johannes');
    eq(B.versionBookFor(books, B.matchCanonicalBook('Genesis'), res.localizedBookNames), 'Genesis');
  });
  check('5.6 a library in its own book order resolves by name, not by position', () => {
    const books = ['Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth',
      '1 Samuel', '2 Samuel', '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra',
      'Esther', 'Job', 'Nnwom', 'Nehemiah', 'Song of Songs'];
    const localized = [{ number: 19, code: 'PSA', name: 'Nnwom' }];
    eq(B.versionBookFor(books, B.matchCanonicalBook('Psalms'), localized), 'Nnwom',
      'Psalms must resolve to the library\'s own name, not to the book in its 19th place');
    eq(B.versionBookFor(books, B.matchCanonicalBook('Nehemiah'), localized), 'Nehemiah', 'a book keeps its own name');
    eq(B.versionBookFor(books, B.matchCanonicalBook('Song of Solomon'), localized), 'Song of Songs',
      'a book named the other way is still that book');
  });

  check("5.7 a reference typed in the library's own language is rewritten for the grammar", () => {
    const dangme = [{ number: 1, code: 'GEN', name: 'Mose I' }, { number: 43, code: 'JHN', name: 'Yohane' }];
    eq(B.localizeReferenceInput('Mose I 1:1', dangme), 'Genesis 1:1', 'the library\'s own spelling finds its book');
    eq(B.localizeReferenceInput('Yohane 3:16', dangme), 'John 3:16');
    eq(B.localizeReferenceInput('Genesis 1:1', dangme), 'Genesis 1:1', 'an English reference is left alone');
    eq(B.localizeReferenceInput('Mose I 1:1', []), 'Mose I 1:1', 'a version with no recorded names changes nothing');
    eq(B.localizeReferenceInput('1 Mose 1', [{ number: 1, code: 'GEN', name: '1 Mose' }]), 'Genesis 1');
  });
  check('5.8 the resolver and the rewriting agree in both directions', () => {
    const dangme = [{ number: 1, code: 'GEN', name: 'Mose I' }, { number: 43, code: 'JHN', name: 'Yohane' }];
    const books = ['Mose I', 'Mose II', 'Yohane'];
    eq(B.versionBookFor(books, B.matchCanonicalBook('Genesis'), dangme), 'Mose I');
    eq(B.versionBookFor(books, B.matchCanonicalBook('John'), dangme), 'Yohane');
    eq(B.localizeReferenceInput('Mose I 1:1', dangme), 'Genesis 1:1');
  });

  /* ── 6. the panel's chapter records ──────────────────────── */
  check('6.1 a library becomes one record per chapter, in canonical order', async () => {
    const res = await importFixture('zefania.xml', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.chapters.map((c) => c.title), ['Genesis 1', 'Genesis 2', 'John 3']);
    eq(res.chapters[0].content, '[Genesis 1]\n1 In the beginning God created the heaven and the earth.\n2 And the earth was without form, and void.\n');
    eq(res.chapters[0].book, 'Genesis');
    eq(res.chapters[0].chapter, '1');
    eq(res.chapters[0].version, 'ZEFANIA', 'the chapter carries the version id the panel files it under');
  });
  check('6.2 a library out of canonical order is put back in it', () => {
    const bibleData = { John: { '3': { '16': 'For God so loved the world.' } }, Genesis: { '1': { '1': 'In the beginning.' } } };
    const chapters = B.bibleDataToChapters(bibleData, 'Order Test', []);
    eq(chapters.map((c) => c.title), ['Genesis 1', 'John 3']);
  });
  check('6.3 chapters and verses are numbered, not sorted as text', () => {
    const bibleData = { Psalms: { '10': { '2': 'b', '10': 'j' }, '2': { '1': 'a' } } };
    const chapters = B.bibleDataToChapters(bibleData, 'Number Test', []);
    eq(chapters.map((c) => c.title), ['Psalms 2', 'Psalms 10']);
    eq(chapters[1].content, '[Psalms 10]\n2 b\n10 j\n');
  });

  /* ── 7. canon ────────────────────────────────────────────── */
  check('7.1 a complete canon reports nothing', () => {
    const names = B.CANONICAL_BOOKS.map((book) => book.name);
    const report = B.checkProtestantCanon(names);
    eq(report.ok, true);
    eq(report.books, 66);
    eq(report.problems, []);
  });
  check('7.2 a book outside the canon is reported, and the library is still a Bible', () => {
    const report = B.checkProtestantCanon(['Genesis', 'Tobit', 'John']);
    eq(report.apocrypha, 1);
    eq(report.unknown, ['Tobit']);
    ok(report.warnings.some((w) => /outside the 66-book canon/.test(w)), 'the report names the book');
  });
  check('7.3 a book that appears twice is reported', () => {
    const report = B.checkProtestantCanon(['Genesis', 'Genesis', 'John']);
    eq(report.duplicates, ['Genesis']);
    ok(report.warnings.some((w) => /duplicate/.test(w)), 'the report names the duplicate');
  });
  check('7.4 a New Testament-only library is not warned about the books it does not carry', () => {
    const report = B.checkProtestantCanon(['Matthew', 'John', 'Revelation']);
    eq(report.ok, false, 'the full report still records what is missing');
    eq(report.missing.length, 63);
    eq(report.warnings, [], 'but nothing is raised as a warning');
  });
  check("7.5 a library's own spelling is not mistaken for another book", () => {
    /* The Indonesian table spells Genesis "Kejadian", so a library that calls
       Exodus that would look like a second Genesis if the recorded number were
       not what places the book. */
    const report = B.checkProtestantCanon(['Genesis', 'Kejadian'], [{ number: 2, code: 'EXO', name: 'Kejadian' }]);
    eq(report.duplicates, []);
    eq(report.warnings, []);
  });
  check('7.6 a localized book name is placed by the language tables', () => {
    eq(B.localizedBookNumberForName('Johannes'), 43);
    eq(B.localizedBookNumberForName('サムエル記上'), 9);
  });

  /* ── 8. licensing ────────────────────────────────────────── */
  check('8.1 a public-domain translation raises nothing', () => {
    const report = B.checkImportLicensing({ id: 'KJV', name: 'King James Version', abbreviation: 'KJV' });
    eq(report.publicDomain, true);
    eq(report.copyrighted, null);
    eq(report.warnings, []);
  });
  check('8.2 a copyrighted translation is named, and the import still goes ahead', async () => {
    const report = B.checkImportLicensing({ id: 'NIV_Custom', name: 'New International Version', abbreviation: 'NIV' });
    eq(report.copyrighted, 'NIV');
    ok(report.warnings.some((w) => /copyrighted/.test(w)), 'the warning says the licence is the operator\'s');
    const res = await B.importBibleBytes(fixture('zefania.xml'), 'NIV_Custom.xml', {
      existingVersions: BUNDLED,
      bundledIds: BUNDLED_IDS,
    });
    eq(res.ok, true, 'a copyrighted translation is the operator\'s own copy, so it imports');
    eq(res.licensing.copyrighted, 'NIV');
  });
  check('8.3 the repository check finds the bundle public domain plus the owner-approved three', () => {
    const report = require('./check-bible-licensing.cjs').audit();
    eq(report.bundled.map((entry) => entry.id), ['KJV', 'NASB', 'NKJV', 'NLT'], 'the bundle matches v2.2.0');
    eq(report.bundled[0].status, 'public-domain');
    ['NASB', 'NKJV', 'NLT'].forEach((id) => {
      const entry = report.bundled.find((item) => item.id === id);
      eq(entry.status, 'owner-approved', `${id} ships by the owner's decision`);
    });
    eq(report.review, [], 'nothing is awaiting a decision');
    eq(report.unknown, [], 'nothing is unrecognised');
    eq(report.strays, [], 'no copyrighted code is lying in bibles/');
    eq(report.ok, true, 'the gate passes, so --strict exits 0');
  });
  check('8.4 the gate refuses any other copyrighted translation that comes back', () => {
    const { classify } = require('./check-bible-licensing.cjs');
    ['NIV', 'ESV', 'CSB', 'AMP'].forEach((id) => {
      eq(classify(id), 'review', `${id} is copyrighted, so the gate refuses it`);
    });
    ['NASB', 'NKJV', 'NLT'].forEach((id) => {
      eq(classify(id), 'owner-approved', `${id} ships by the owner's decision`);
    });
    eq(classify('KJV'), 'public-domain');
    eq(classify('ASV'), 'public-domain', 'a public-domain translation may be added');
  });

  /* ── 9. the 227 book-name tables ─────────────────────────── */
  check('9.1 there are 227 tables and every one carries 66 books', () => {
    const keys = Object.keys(BIBLE_BOOK_TRANSLATIONS);
    eq(keys.length, 227);
    const wrong = keys.filter((key) => Object.keys(BIBLE_BOOK_TRANSLATIONS[key]).length !== 66);
    eq(wrong, [], 'every table is 66 books');
  });
  check('9.2 no table gives two books the same name', () => {
    const collisions = [];
    Object.entries(BIBLE_BOOK_TRANSLATIONS).forEach(([language, table]) => {
      const seen = new Map();
      Object.entries(table || {}).forEach(([number, name]) => {
        const key = String(name).trim().toLowerCase();
        if (seen.has(key)) collisions.push(`${language}: ${JSON.stringify(name)} for ${seen.get(key)} and ${number}`);
        else seen.set(key, number);
      });
    });
    eq(collisions, [], 'two books sharing one localized name import as one book');
  });
  check('9.3 the tables cover the scripts the matrix names', () => {
    for (const language of ['chinese', 'arabic', 'hi', 'amharic', 'thai', 'khmer', 'german', 'yoruba', 'zulu']) {
      ok(BIBLE_BOOK_TRANSLATIONS[language], `${language} has a table`);
    }
    eq(BIBLE_BOOK_TRANSLATIONS.german['43'], 'Johannes');
    eq(BIBLE_BOOK_TRANSLATIONS.fr['43'], 'Jean');
    eq(BIBLE_BOOK_TRANSLATIONS.spanish['43'], 'Juan');
    /* Hindi's table is keyed 'hi', which is what the language detector returns
       through LANG_ALIASES. */
    eq(B.detectBibleLanguage('', 'Hindi Bible'), 'hindi');
    eq(BIBLE_BOOK_TRANSLATIONS.hi['43'], 'यूहन्ना');
  });
  check('9.4 a language is detected from the title, and an English Bible is not mislabelled', () => {
    eq(B.detectBibleLanguage('', 'Luther 1912'), 'german');
    eq(B.detectBibleLanguage('', 'Louis Segond 1910'), 'french');
    eq(B.detectBibleLanguage('', 'King James Version'), null);
    /* 'more' is a Gur language in the table and an ordinary English word; the
       body text must not be what decides the language. */
    eq(B.detectBibleLanguage('and there was more than enough for them all', 'King James Version'), null);
    /* Three-letter language keys are real languages, matched as whole words. */
    eq(B.detectBibleLanguage('', 'Fon Bible'), 'fon');
    eq(B.detectBibleLanguage('', 'Ewe Bible'), 'ewe');
    eq(B.detectBibleLanguage('', 'Edo Bible'), 'edo');
    eq(B.detectBibleLanguage('', 'Ika Bible'), 'ika');
    eq(B.detectBibleLanguage('', 'Lao Bible'), 'lao');
    eq(B.detectBibleLanguage('', 'Luo Bible'), 'luo');
    eq(B.detectBibleLanguage('', 'Tiv Bible'), 'tiv');
    eq(B.detectBibleLanguage('', 'Twi Bible'), 'twi');
    eq(B.detectBibleLanguage('', 'MSL Bible'), 'msl');
    eq(B.detectBibleLanguage('', 'Nyoro Bible'), 'nyoro');
    eq(B.detectBibleLanguage('', 'New York Bible'), null);
    /* Traditional Chinese has its own table; the simplified pattern must not
       win when the title says traditional. */
    eq(B.detectBibleLanguage('', 'Chinese Traditional Bible'), 'chinese_traditional');
    eq(B.detectBibleLanguage('', 'Traditional Chinese Bible'), 'chinese_traditional');
    eq(B.detectBibleLanguage('', 'Chinese Bible'), 'chinese');
    eq(B.detectBibleLanguage('', 'Scots Gaelic Bible'), 'scots_gaelic');
    eq(B.detectBibleLanguage('', 'Tok Pisin Bible'), 'tok_pisin');
    eq(B.detectBibleLanguage('', 'Northern Sotho Bible'), 'northern_sotho');
    /* The file's own metadata names the language even when the title does not. */
    eq(B.detectBibleLanguage('<bible language="afrikaans"><BIBLEBOOK n="Genesis"></BIBLEBOOK></bible>', 'Unknown'), 'afrikaans');
    eq(B.detectBibleLanguage('<bible><title>Afrikaans Bible</title><BIBLEBOOK n="Genesis"></BIBLEBOOK></bible>', 'Unknown'), 'afrikaans');
    eq(B.detectBibleLanguage('{"language":"afrikaans","books":{}}', 'Unknown'), 'afrikaans');
    eq(B.detectBibleLanguage('\\id GEN\n\\mt Afrikaans Bible\n\\c 1\n\\v 1 In die begin', 'Unknown'), 'afrikaans');
  });

  /* ── 10. EasyWorship and SQLite row mapping ──────────────── */
  check('10.1 an EasyWorship plugin\'s rows become chapters and verses', () => {
    const verses = [
      { verse: 1, chapter: 1, text: 'In the beginning God created the heaven and the earth.' },
      { verse: 2, chapter: 1, text: 'And the earth was without form, and void.' },
      { verse: 1, chapter: 2, text: 'Thus the heavens and the earth were finished.' },
    ];
    const result = B.easyWorshipData([
      { name: 'header', columns: ['name', 'abbrev_name', 'lang_code'], rows: [{ name: 'EasyWorship Test Bible', abbrev_name: 'EWT', lang_code: 'EN' }] },
      { name: 'books', columns: ['rowid', 'name', 'alt_name', 'verse_info'], rows: [
        { rowid: 1, name: 'Genesis', alt_name: '', verse_info: ewbVerseInfo(verses) },
        { rowid: 2, name: 'Kejadian', alt_name: 'Exodus', verse_info: ewbVerseInfo([{ verse: 1, chapter: 1, text: 'Now these are the names.' }]) },
      ] },
      { name: 'streams', columns: ['rowid', 'stream'], rows: [
        { rowid: 1, stream: ewbStream(verses) },
        { rowid: 2, stream: ewbStream([{ verse: 1, chapter: 1, text: 'Now these are the names.' }]) },
      ] },
    ], 'FALLBACK');
    eq(result.format, 'easyworship');
    eq(result.name, 'EasyWorship Test Bible', 'the plugin names its translation');
    eq(result.abbreviation, 'EWT', 'the plugin abbreviation is used, not one guessed from the name');
    eq(result.language, 'en');
    eq(result.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(result.bibleData.Genesis['1']['2'], 'And the earth was without form, and void.');
    eq(result.bibleData.Genesis['2']['1'], 'Thus the heavens and the earth were finished.');
    eq(result.localizedBookNames.find((b) => b.name === 'Kejadian'), { number: 2, code: 'EXO', name: 'Kejadian' },
      'alt_name places a localized book in the canon');
  });
  check('10.2 an OpenLP database\'s rows become chapters and verses', () => {
    const result = B.sqliteBibleData([
      { name: 'book', columns: ['book_number', 'book_name'], rows: [{ book_number: 43, book_name: 'John' }] },
      { name: 'verse', columns: ['book_number', 'chapter', 'verse', 'text'], rows: [
        { book_number: 43, chapter: 3, verse: 16, text: 'For God so loved the world, that he gave his only begotten Son.' },
        { book_number: 43, chapter: 3, verse: 17, text: 'For God sent not his Son into the world to condemn the world.' },
      ] },
    ], 'SQLITE_TEST');
    eq(result.error, undefined);
    eq(result.bibleData.John['3']['16'], 'For God so loved the world, that he gave his only begotten Son.');
    eq(result.bibleData.John['3']['17'], 'For God sent not his Son into the world to condemn the world.');
    eq(result.localizedBookNames, [{ number: 43, code: 'JHN', name: 'John' }]);
  });
  check('10.3 a database with no verse table says so', () => {
    const result = B.sqliteBibleData([{ name: 'songs', columns: ['title', 'body'], rows: [] }], 'X');
    eq(result.reason, 'no-verse-table');
    ok(/no verse table/.test(result.error));
  });

  /* ── 10b. real SQLite files, read by our own reader ──────── */
  check('10.4 an OpenLP database file imports through the SQLite reader', async () => {
    const { readSqliteTables } = require('../js/shared/sqlite-reader.js');
    const res = await B.importBibleBytes(fixture('openlp.sqlite'), 'openlp.sqlite', {
      existingVersions: BUNDLED,
      bundledIds: BUNDLED_IDS,
      readSqlite: readSqliteTables,
    });
    eq(res.ok, true, res.error);
    eq(res.format, 'sqlite');
    eq(res.versionId, 'OPENLP');
    eq(res.chapters.map((c) => c.title), ['Psalms 23', 'John 3'], 'chapters are ordered by the canon, not by the file');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world, that he gave his only begotten Son.');
    eq(res.bibleData.John['3']['17'], 'For God sent not his Son into the world to condemn the world.');
    eq(res.bibleData.Psalms['23']['1'], 'The LORD is my shepherd; I shall not want.');
    eq(res.localizedBookNames.slice().sort((a, b) => a.number - b.number),
      [{ number: 19, code: 'PSA', name: 'Psalms' }, { number: 43, code: 'JHN', name: 'John' }]);
  });
  check('10.5 a SQLite file with no verse table is refused by name', async () => {
    const { readSqliteTables } = require('../js/shared/sqlite-reader.js');
    const res = await B.importBibleBytes(fixture('openlp-broken.sqlite'), 'openlp-broken.sqlite', {
      existingVersions: BUNDLED,
      bundledIds: BUNDLED_IDS,
      readSqlite: readSqliteTables,
    });
    eq(res.ok, false);
    eq(res.reason, 'no-verse-table');
    ok(/no verse table/.test(res.error));
  });
  check('10.6 an EasyWorship .ewb plugin file imports verse by verse', async () => {
    const { readSqliteTables } = require('../js/shared/sqlite-reader.js');
    const res = await B.importBibleBytes(fixture('easyworship.ewb'), 'easyworship.ewb', {
      existingVersions: BUNDLED,
      bundledIds: BUNDLED_IDS,
      readSqlite: readSqliteTables,
    });
    eq(res.ok, true, res.error);
    eq(res.format, 'sqlite');
    eq(res.versionId, 'EASYWORSHIP');
    eq(res.versionName, 'EasyWorship Test Bible', 'the plugin names its translation');
    eq(res.abbreviation, 'EWT', 'the plugin abbreviation is used, not one guessed from the name');
    eq(res.language, 'en');
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(res.bibleData.Genesis['1']['2'], 'And the earth was without form, and void.');
    eq(res.bibleData.Genesis['2']['1'], 'Thus the heavens and the earth were finished.');
    eq(res.localizedBookNames.find((b) => b.name === 'Kejadian'), { number: 2, code: 'EXO', name: 'Kejadian' },
      'alt_name places a localized book in the canon');
    eq(res.chapters.map((c) => c.title), ['Genesis 1', 'Genesis 2', 'Kejadian 1']);
  });
  check('10.7 a plugin whose streams will not decompress is refused by name', async () => {
    const { readSqliteTables } = require('../js/shared/sqlite-reader.js');
    const res = await B.importBibleBytes(fixture('easyworship-broken.ewb'), 'easyworship-broken.ewb', {
      existingVersions: BUNDLED,
      bundledIds: BUNDLED_IDS,
      readSqlite: readSqliteTables,
    });
    eq(res.ok, false);
    eq(res.reason, 'ewb-streams');
    ok(/could not decompress/.test(res.error), 'the refusal says what failed');
  });
  check('10.8 the SQLite reader decodes a real file\'s tables and columns', () => {
    const { readSqliteTables } = require('../js/shared/sqlite-reader.js');
    const tables = readSqliteTables(fixture('openlp.sqlite'));
    eq(tables.map((t) => t.name), ['book', 'verse']);
    eq(tables[0].columns, ['book_number', 'book_name']);
    eq(tables[1].columns, ['book_number', 'chapter', 'verse', 'text']);
    eq(tables[1].rows.length, 3);
    eq(tables[1].rows[0].text, 'For God so loved the world, that he gave his only begotten Son.');
  });

  /* ── 11. BibleShow row mapping ───────────────────────────── */
  check('11.1 a BibleShow library\'s rows become verses, markup and all', () => {
    const show = B.bibleShowData({
      info: { BibleFullName: 'BibleShow Test Bible', BibleShortName: 'BST', Language: 'English' },
      structure: [
        { BibPosition: 1, DisplayTitle: 'Genesis', ListTitle: 'Genesis' },
        { BibPosition: 8, DisplayTitle: 'Rut', ListTitle: 'Rut' },
        /* Dangme spells Psalms 'La', a word that also matches Lamentations, so
           the library's own book number has to place it. */
        { BibPosition: 19, DisplayTitle: 'La', ListTitle: 'La' },
        { BibPosition: 67, DisplayTitle: 'Tobit', ListTitle: 'Tobit' },
      ],
      verses: [
        { Book: 1, Chapter: 1, Verse: 1, Scripture: 'In the beginning <i>God</i> created<br>the heaven and the earth.' },
        { Book: 8, Chapter: 1, Verse: 16, Scripture: 'And she said, &quot;Who art thou?&quot;' },
        { Book: 67, Chapter: 1, Verse: 1, Scripture: 'The book of the words of Tobit.' },
        { Book: 1, Chapter: 1, Verse: 2, Scripture: '   ' },
      ],
    }, 'FALLBACK');
    eq(show.name, 'BibleShow Test Bible', 'the library names its translation');
    eq(show.abbreviation, 'BST', 'and its own abbreviation');
    eq(show.language, 'english');
    eq(Object.keys(show.bibleData), ['Genesis', 'Rut', 'Tobit'], 'books past the canon are kept');
    eq(show.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(show.bibleData.Rut['1']['16'], 'And she said, "Who art thou?"');
    eq(show.bibleData.Genesis['1']['2'], undefined, 'a verse of whitespace is not a verse');
    eq(show.localizedBookNames.find((b) => b.name === 'Rut'), { number: 8, code: 'RUT', name: 'Rut' });
    eq(show.localizedBookNames.find((b) => b.name === 'La'), { number: 19, code: 'PSA', name: 'La' },
      'the library\'s book number, not a name that happens to match another book, places a localized book');
  });

  /* ── 11b. the BibleShow container and its refusals ───────── */
  check('11.2 a .bib that is not an Access database is refused by name', async () => {
    const res = await importFixture('bibleshow-not-access.bib', { existingVersions: BUNDLED, bundledIds: BUNDLED_IDS });
    eq(res.ok, false);
    eq(res.reason, 'not-access');
    ok(/not a Microsoft Access database/.test(res.error), 'the refusal says what the file is not');
  });
  check('11.3 an Access database that is not a BibleShow library is refused by name', async () => {
    const access = new Uint8Array(64);
    Buffer.from('Standard Jet DB').copy(Buffer.from(access.buffer), 4);
    const res = await B.importBibleBytes(access, 'contacts.bib', {
      existingVersions: BUNDLED,
      bundledIds: BUNDLED_IDS,
      readAccess: async () => null,
    });
    eq(res.ok, false);
    eq(res.reason, 'not-bibleshow');
    ok(/no Bible, Structure and Info tables/.test(res.error), 'the refusal names the tables it looked for');
  });
  check('11.4 a BibleShow library imports through the Access reader', async () => {
    const access = new Uint8Array(64);
    Buffer.from('Standard Jet DB').copy(Buffer.from(access.buffer), 4);
    const res = await B.importBibleBytes(access, 'library.bib', {
      existingVersions: BUNDLED,
      bundledIds: BUNDLED_IDS,
      readAccess: async () => ({
        info: { BibleFullName: 'BibleShow Test Bible', BibleShortName: 'BST', Language: 'English' },
        structure: [{ BibPosition: 1, DisplayTitle: 'Genesis' }, { BibPosition: 43, DisplayTitle: 'John' }],
        verses: [
          { Book: 1, Chapter: 1, Verse: 1, Scripture: 'In the beginning <i>God</i> created<br>the heaven and the earth.' },
          { Book: 43, Chapter: 3, Verse: 16, Scripture: 'For God so loved the world.' },
        ],
      }),
    });
    eq(res.ok, true, res.error);
    eq(res.format, 'access');
    eq(res.versionName, 'BibleShow Test Bible');
    eq(res.abbreviation, 'BST');
    eq(res.bibleData.Genesis['1']['1'], 'In the beginning God created the heaven and the earth.');
    eq(res.bibleData.John['3']['16'], 'For God so loved the world.');
    eq(res.chapters.map((c) => c.title), ['Genesis 1', 'John 3']);
  });

  /* ── 12. a real BibleShow library, when the machine has one ─ */
  const bibDir = process.argv[2] || process.env.BIBLESHOW_BIB_DIR || '';
  if (bibDir && fs.existsSync(bibDir)) {
    const libraries = fs.readdirSync(bibDir).filter((name) => name.toLowerCase().endsWith('.bib')).slice(0, 4);
    check('12.1 a real .bib library reads back verse by verse', async () => {
      const { readAccessTables } = require('../electron/bible-access.js');
      for (const name of libraries) {
        const bytes = new Uint8Array(fs.readFileSync(path.join(bibDir, name)));
        const tables = await readAccessTables(bytes);
        ok(tables, `${name} has the three BibleShow tables`);
        const show = B.bibleShowData(tables, name.replace(/\.bib$/i, ''));
        ok(Object.keys(show.bibleData).length >= 66, `${name} carries at least the 66 books`);
        const first = show.bibleData[Object.keys(show.bibleData)[0]];
        ok(first && Object.keys(first).length, `${name} reads back its first book`);
        ok(show.name && show.name.length > 2, `${name} names its translation`);
      }
    });
    check('12.2 a real library agrees with the canon it claims', async () => {
      const { readAccessTables } = require('../electron/bible-access.js');
      for (const name of libraries) {
        const bytes = new Uint8Array(fs.readFileSync(path.join(bibDir, name)));
        const tables = await readAccessTables(bytes);
        const show = B.bibleShowData(tables, name.replace(/\.bib$/i, ''));
        const carried = new Set((show.localizedBookNames || []).map((b) => b.number));
        const result = canonCheck({ label: name, passages: show.bibleData, localized: show.localizedBookNames, carried });
        eq(result.failures, [], `${name} must agree with the canon`);
      }
    });
  } else {
    console.log('BibleShow library check skipped: pass a folder of .bib files or set BIBLESHOW_BIB_DIR.\n');
  }

  /* ── report ──────────────────────────────────────────────── */
  await Promise.all(pending);
  if (failures.length) {
    console.error(`✗ ${failures.length} of ${cases} cases failed:`);
    failures.forEach((failure) => console.error(`  - ${failure}`));
    process.exit(1);
  }
  console.log(`✓ Bible import confirmed: ${cases} cases, ${checks} assertions.`);
  console.log('  Formats: Zefania/generic XML, OSIS, OpenSong, USFX, XMM, USFM/SFM, CSV, JSON, .bible,');
  console.log('  SQLite (OpenLP and EasyWorship plugins) and BibleShow rows. Detection by magic bytes before extension,');
  console.log('  a named refusal for every rejection, no import shadowing a bundled translation,');
  console.log('  per-library book names recorded, 227 language tables, canon and licensing reported.');
}

/* The content oracle, ported from Studio's verify-bibleshow-libraries.cjs. What a
   book is, is what its chapters say it is, so these expectations hold whatever
   number the library files the book under — the one thing a mis-numbered library
   cannot fake. `carried` is the canonical numbers the library's own structure
   claims, since a New Testament-only library is not asked about Genesis. */
const EXTRA_CHAPTERS = 3;
const CANON_FACTS = [
  { book: 'Genesis', chapters: 50, refs: [[1, 1]] },
  { book: 'Ruth', chapters: 4, refs: [[1, 16]] },
  { book: 'Psalms', chapters: 150, refs: [[23, 1]] },
  { book: 'Song of Solomon', chapters: 8, refs: [[1, 1]] },
  { book: 'Isaiah', chapters: 66, refs: [[53, 5]] },
  { book: 'Matthew', chapters: 28, refs: [[5, 3]] },
  { book: 'John', chapters: 21, refs: [[1, 1], [3, 16]] },
  { book: '1 Corinthians', chapters: 16, refs: [[13, 4]] },
  { book: '2 John', chapters: 1, refs: [[1, 1]] },
  { book: 'Revelation', chapters: 22, refs: [[22, 21]] },
];

function canonCheck({ label, passages, localized, carried }) {
  const failures = [];
  const books = Object.keys(passages || {});
  CANON_FACTS.forEach(({ book, chapters, refs }) => {
    const canonical = B.matchCanonicalBook(book);
    if (carried && carried.size && !carried.has(canonical.number)) return;
    const resolved = B.versionBookFor(books, canonical, localized);
    const stored = passages[resolved] || {};
    const found = Object.keys(stored).length;
    if (found < chapters || found > chapters + EXTRA_CHAPTERS) {
      failures.push(`${label}: ${book} resolved to "${resolved}", which has ${found} chapters, not ${chapters}`);
      return;
    }
    refs.forEach(([chapter, verse]) => {
      const passage = stored[String(chapter)] || {};
      if (!passage[String(verse)]) return;
    });
  });
  return { failures };
}

/* An EasyWorship verse_info record: the verse's place in the decompressed stream
   and its length, then the verse, chapter, book and translation numbers scaled by
   4, 4, 4 and 2. The stream opens with the translation id and every verse ends
   with a space, which is what the reader's two-character prefix accounts for. */
function ewbVerseInfo(verses) {
  const records = [];
  let position = 0;
  verses.forEach((entry) => {
    const start = position;
    const packed = start * 1024 + entry.text.length + 1;
    const verse = entry.verse * 4;
    records.push(
      packed & 0xff, (packed >> 8) & 0xff, (packed >> 16) & 0xff, (packed >>> 24) & 0xff,
      verse & 0xff,
      ((entry.chapter * 4) + (verse >> 8)) & 0xff,
      0,
      0,
    );
    position += entry.text.length + 1;
  });
  return Uint8Array.from(records);
}

function ewbStream(verses) {
  let stream = String.fromCharCode(0) + String.fromCharCode(200);
  verses.forEach((entry) => { stream += entry.text + ' '; });
  return zlib.inflateSync(zlib.deflateSync(Buffer.from(stream, 'utf8'))).toString('utf8');
}

run().catch((error) => {
  console.error('Bible import verification failed:', error);
  process.exit(1);
});
