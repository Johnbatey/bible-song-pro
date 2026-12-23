'use strict';

/* Reads a BibleShow library.
 *
 * A BibleShow library is a Microsoft Access database (.bib): the translation's
 * details in Info, its books in Structure and one row per verse in Bible. The
 * Access container is the one part of the Bible import that cannot live in the
 * panel — it needs a real Jet reader, and the panel has no Node APIs — so it is
 * unpacked here, in the main process, and handed to the panel over IPC as plain
 * rows. What those rows mean is in js/shared/bible-import.js, where it can be
 * exercised without an Access file to hand.
 *
 * mdb-reader is published as an ES module and this file is CommonJS, so it is
 * loaded the way it is meant to be.
 */

async function readAccessTables(buffer) {
  const { default: MDBReader } = await import('mdb-reader');
  const db = new MDBReader(Buffer.from(buffer));
  const tables = db.getTableNames();
  /* An Access file that is not a BibleShow library has no verse table to read. */
  if (!['Bible', 'Structure', 'Info'].every((table) => tables.includes(table))) return null;

  const info = {};
  db.getTable('Info').getData().forEach((row) => {
    const key = String(row.Parameter || '').trim();
    if (key) info[key] = row.Value;
  });

  return {
    info,
    structure: db.getTable('Structure').getData(),
    verses: db.getTable('Bible').getData(),
  };
}

module.exports = { readAccessTables };
