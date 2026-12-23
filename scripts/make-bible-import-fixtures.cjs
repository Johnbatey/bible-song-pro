#!/usr/bin/env node
'use strict';

/* Builds the binary Bible-import fixtures.
 *
 *   node scripts/make-bible-import-fixtures.cjs
 *
 * The text fixtures in scripts/fixtures/bible-import/ are hand-written and
 * readable; these are not, so they are generated and committed. A real SQLite
 * file is what the reader has to survive — page headers, record encoding and
 * all — so the files are built by the sqlite3 command-line tool rather than by
 * hand, and the EasyWorship plugin's streams are deflated with Node's zlib.
 *
 * The sqlite3 tool ships with macOS and most Linux distributions. Without it the
 * script says so and leaves the committed files alone.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const OUT_DIR = path.join(__dirname, 'fixtures', 'bible-import');

function sqliteAvailable() {
  try {
    execFileSync('sqlite3', ['--version'], { stdio: 'ignore' });
    return true;
  } catch (_) {
    return false;
  }
}

function runSqlite(file, sql) {
  fs.rmSync(file, { force: true });
  execFileSync('sqlite3', [file], { input: sql, stdio: ['pipe', 'ignore', 'pipe'] });
}

function hex(bytes) {
  return `X'${Buffer.from(bytes).toString('hex')}'`;
}

/* An EasyWorship "Bible plugin": a header row, one books row and one zlib stream
   per book. A verse's 8-byte verse_info record holds its place in the stream and
   its length (characters, not bytes), then the verse, chapter, book and
   translation numbers scaled by 4, 4, 4 and 2. The stream opens with the
   translation id, and every verse ends with a space. */
function easyWorshipBook(bookNumber, verses, translationId) {
  let stream = String.fromCharCode(0) + String.fromCharCode(translationId);
  const records = [];
  verses.forEach((entry) => {
    const start = stream.length - 2;
    const packed = start * 1024 + entry.text.length + 1;
    const verse = entry.verse * 4;
    records.push(
      packed & 0xff, (packed >> 8) & 0xff, (packed >> 16) & 0xff, (packed >>> 24) & 0xff,
      verse & 0xff,
      ((entry.chapter * 4) + (verse >> 8)) & 0xff,
      (bookNumber * 4) & 0xff,
      (translationId * 2) & 0xff,
    );
    stream += `${entry.text} `;
  });
  return {
    verseInfo: Uint8Array.from(records),
    stream: zlib.deflateSync(Buffer.from(stream, 'utf8')),
  };
}

function buildOpenLp(file) {
  const sql = [
    'CREATE TABLE book (book_number INTEGER PRIMARY KEY, book_name TEXT);',
    'CREATE TABLE verse (book_number INTEGER, chapter INTEGER, verse INTEGER, text TEXT);',
    "INSERT INTO book VALUES (43, 'John');",
    "INSERT INTO book VALUES (19, 'Psalms');",
    "INSERT INTO verse VALUES (43, 3, 16, 'For God so loved the world, that he gave his only begotten Son.');",
    "INSERT INTO verse VALUES (43, 3, 17, 'For God sent not his Son into the world to condemn the world.');",
    "INSERT INTO verse VALUES (19, 23, 1, 'The LORD is my shepherd; I shall not want.');",
    '',
  ].join('\n');
  runSqlite(file, sql);
}

function buildOpenLpBroken(file) {
  runSqlite(file, [
    'CREATE TABLE songs (title TEXT, body TEXT);',
    "INSERT INTO songs VALUES ('Amazing Grace', 'Amazing grace how sweet the sound');",
    '',
  ].join('\n'));
}

function buildEasyWorship(file) {
  const genesis = easyWorshipBook(1, [
    { verse: 1, chapter: 1, text: 'In the beginning God created the heaven and the earth.' },
    { verse: 2, chapter: 1, text: 'And the earth was without form, and void.' },
    { verse: 1, chapter: 2, text: 'Thus the heavens and the earth were finished.' },
  ], 200);
  const exodus = easyWorshipBook(2, [
    { verse: 1, chapter: 1, text: 'Now these are the names of the children of Israel.' },
  ], 200);

  const sql = [
    'CREATE TABLE header (rowid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, id INT8 NOT NULL, key INT8 NOT NULL, name TEXT NOT NULL, abbrev_name TEXT NOT NULL, lang_code TEXT NOT NULL, plugin_version INT8 NOT NULL, format_version INT8 NOT NULL, copyright TEXT NULL, license TEXT NULL);',
    'CREATE TABLE books (rowid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, name TEXT NOT NULL, abbrev_name TEXT NOT NULL, alt_name TEXT NULL, book_info BLOB NULL, verse_info BLOB);',
    'CREATE TABLE streams (rowid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, stream BLOB NOT NULL);',
    "INSERT INTO header (id, key, name, abbrev_name, lang_code, plugin_version, format_version) VALUES (200, 0, 'EasyWorship Test Bible', 'EWT', 'EN', 1, 1);",
    `INSERT INTO books (name, abbrev_name, alt_name, verse_info) VALUES ('Genesis', 'Gen', '', ${hex(genesis.verseInfo)});`,
    `INSERT INTO streams (stream) VALUES (${hex(genesis.stream)});`,
    `INSERT INTO books (name, abbrev_name, alt_name, verse_info) VALUES ('Kejadian', 'Kej', 'Exodus', ${hex(exodus.verseInfo)});`,
    `INSERT INTO streams (stream) VALUES (${hex(exodus.stream)});`,
    '',
  ].join('\n');
  runSqlite(file, sql);
}

function buildEasyWorshipBroken(file) {
  /* The plugin's tables are there, but the stream is not a zlib stream, so the
     reader has to refuse the file rather than import an empty translation. */
  const verseInfo = Uint8Array.from([0, 0, 0, 0, 4, 4, 4, 0]);
  const sql = [
    'CREATE TABLE header (rowid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, id INT8 NOT NULL, key INT8 NOT NULL, name TEXT NOT NULL, abbrev_name TEXT NOT NULL, lang_code TEXT NOT NULL, plugin_version INT8 NOT NULL, format_version INT8 NOT NULL, copyright TEXT NULL, license TEXT NULL);',
    'CREATE TABLE books (rowid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, name TEXT NOT NULL, abbrev_name TEXT NOT NULL, alt_name TEXT NULL, book_info BLOB NULL, verse_info BLOB);',
    'CREATE TABLE streams (rowid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, stream BLOB NOT NULL);',
    "INSERT INTO header (id, key, name, abbrev_name, lang_code, plugin_version, format_version) VALUES (201, 0, 'Broken Plugin', 'BRK', 'EN', 1, 1);",
    `INSERT INTO books (name, abbrev_name, alt_name, verse_info) VALUES ('Genesis', 'Gen', '', ${hex(verseInfo)});`,
    `INSERT INTO streams (stream) VALUES (${hex(Buffer.from('not a zlib stream at all'))});`,
    '',
  ].join('\n');
  runSqlite(file, sql);
}

function main() {
  if (!sqliteAvailable()) {
    console.log('sqlite3 is not on this machine, so the database fixtures were left as they are.');
    return;
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const built = [
    ['openlp.sqlite', buildOpenLp],
    ['openlp-broken.sqlite', buildOpenLpBroken],
    ['easyworship.ewb', buildEasyWorship],
    ['easyworship-broken.ewb', buildEasyWorshipBroken],
  ];
  built.forEach(([name, build]) => {
    const file = path.join(OUT_DIR, name);
    build(file);
    console.log(`built scripts/fixtures/bible-import/${name} (${fs.statSync(file).size} bytes)`);
  });
}

main();
