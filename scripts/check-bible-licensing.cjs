#!/usr/bin/env node
'use strict';

/* Licensing check for bundled scripture.
 *
 *   node scripts/check-bible-licensing.cjs            # report
 *   node scripts/check-bible-licensing.cjs --strict   # exit 1 if anything needs a decision
 *
 * Bible Song Pro bundles four translations. Three of them — NKJV, NASB and NLT —
 * are copyrighted, and whether they may be redistributed with the app is a
 * question for the project owner, not something this script decides. So the check
 * reports and does not act: it names every bundled translation, says whether it is
 * public domain or awaiting a decision, and lists any file in the tree whose name
 * carries a copyrighted code that is not one of the bundled four.
 *
 * `--strict` turns the report into a gate, for the day the decision is made and
 * the tree is expected to hold public-domain scripture only.
 *
 * The allowlist and the denylist are the same ones Bible Song Pro Studio uses
 * (scripts/check-bible-licensing.cjs there), so the two projects agree on what
 * "public domain" means.
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');
const BIBLES_DIR = path.join(REPO_ROOT, 'bibles');

/* Vetted: public domain, 66-book Protestant canon. */
const PUBLIC_DOMAIN = new Set(['ASV', 'DARBY', 'DBY', 'KJV', 'LSG', 'OST', 'RV1909', 'RVR', 'YLT']);

/* Copyrighted. Never redistributed without a licence. */
const COPYRIGHTED = new Set([
  'NIV', 'NKJV', 'NLT', 'NASB', 'ESV', 'MSG', 'AMP', 'AMPC', 'NRSV', 'RSV',
  'CSB', 'HCSB', 'NCV', 'TLB', 'TPT', 'GNT', 'CEV', 'NET', 'NIRV', 'ERV', 'VBL',
  'OST1996', 'OSTERVALD1996',
]);

function bundledIds() {
  const manifestPath = path.join(BIBLES_DIR, 'manifest.js');
  if (!fs.existsSync(manifestPath)) return [];
  const text = fs.readFileSync(manifestPath, 'utf8');
  const match = text.match(/BSP_BUNDLED_BIBLES\s*=\s*(\[[^\]]*\])/);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[1]);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch (_) {
    return [];
  }
}

function classify(id) {
  const code = String(id || '').toUpperCase();
  if (PUBLIC_DOMAIN.has(code)) return 'public-domain';
  if (COPYRIGHTED.has(code)) return 'review';
  return 'unknown';
}

/* A file whose name carries a copyrighted code that is not one of the bundled
   translations is a file nobody decided to add. */
function strayFiles(ids) {
  const allowed = new Set(ids.map((id) => String(id).toUpperCase()));
  const strays = [];
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    entries.forEach((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'source') return;
        walk(full);
        return;
      }
      const stem = entry.name.replace(/\.[^.]+$/, '').toUpperCase();
      if (!COPYRIGHTED.has(stem)) return;
      if (allowed.has(stem)) return;
      strays.push(path.relative(REPO_ROOT, full));
    });
  };
  walk(BIBLES_DIR);
  return strays;
}

function audit() {
  const ids = bundledIds();
  const bundled = ids.map((id) => {
    const status = classify(id);
    return {
      id,
      status,
      file: `bibles/${id}.js`,
      source: fs.existsSync(path.join(BIBLES_DIR, 'source', `${id}.xml`)) ? `bibles/source/${id}.xml` : null,
    };
  });
  const review = bundled.filter((entry) => entry.status === 'review');
  const unknown = bundled.filter((entry) => entry.status === 'unknown');
  return {
    bundled,
    review: review.map((entry) => entry.id),
    unknown: unknown.map((entry) => entry.id),
    strays: strayFiles(ids),
    ok: review.length === 0 && unknown.length === 0,
  };
}

function report(result) {
  console.log('Bundled scripture licensing\n');
  result.bundled.forEach((entry) => {
    const label = entry.status === 'public-domain' ? 'public domain'
      : entry.status === 'review' ? 'AWAITING A DECISION — copyrighted'
        : 'UNRECOGNISED — no licence recorded';
    console.log(`  ${entry.id.padEnd(6)} ${label}`);
  });
  if (result.review.length) {
    console.log(`\n  ${result.review.length} bundled translation(s) are copyrighted: ${result.review.join(', ')}.`);
    console.log('  They ship today. Whether they may is the project owner\'s decision, so this');
    console.log('  check reports it and changes nothing.');
  }
  if (result.unknown.length) {
    console.log(`\n  ${result.unknown.length} bundled translation(s) have no licence on record: ${result.unknown.join(', ')}.`);
  }
  if (result.strays.length) {
    console.log(`\n  ${result.strays.length} file(s) carry a copyrighted code that is not a bundled translation:`);
    result.strays.forEach((file) => console.log(`    ${file}`));
  }
  if (!result.review.length && !result.unknown.length && !result.strays.length) {
    console.log('\n  Every bundled translation is public domain.');
  }
  console.log('');
}

if (require.main === module) {
  const result = audit();
  report(result);
  if (process.argv.includes('--strict') && !result.ok) {
    console.error('✗ --strict: bundled scripture is not all public domain.');
    process.exit(1);
  }
  console.log(`✓ Licensing check ran: ${result.bundled.length} bundled translation(s), ${result.review.length} awaiting a decision.`);
}

module.exports = { audit, classify, PUBLIC_DOMAIN, COPYRIGHTED };
