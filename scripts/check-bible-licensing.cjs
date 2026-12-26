#!/usr/bin/env node
'use strict';

/* Licensing gate for bundled scripture.
 *
 *   node scripts/check-bible-licensing.cjs            # report
 *   node scripts/check-bible-licensing.cjs --strict   # exit 1 unless every bundled translation is public domain or owner-approved
 *
 * Bible Song Pro ships the King James (public domain) plus NASB, NKJV and NLT,
 * which ship by the owner's decision (2026-12-26) so the bundle is complete
 * against v2.2.0. Every other copyrighted translation is still refused. This
 * script names every bundled translation, says whether it is public domain or
 * owner-approved, and fails when any other copyrighted code appears in bibles/
 * — in the manifest, as a built wrapper, or as a source XML waiting to be built.
 *
 * `--strict` is the gate. `npm run verify:bible-licensing` runs it, and the
 * release workflow runs it before it builds anything, so a release cannot carry a
 * copyrighted translation nobody approved. Without `--strict` the script only
 * reports, which is what you want while adding a public-domain translation.
 *
 * The public-domain allowlist and the copyrighted denylist are the same ones Bible
 * Song Pro Studio uses (scripts/check-bible-licensing.cjs there), so the two
 * projects agree on what "public domain" means; the owner-approved set is this
 * project's own.
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');
const BIBLES_DIR = path.join(REPO_ROOT, 'bibles');

/* Vetted: public domain, 66-book Protestant canon. */
const PUBLIC_DOMAIN = new Set(['ASV', 'DARBY', 'DBY', 'KJV', 'LSG', 'OST', 'RV1909', 'RVR', 'YLT']);

/* Copyrighted, shipped by the owner's decision (2026-12-26) so the bundle
   matches v2.2.0: NASB, NKJV and NLT. */
const OWNER_APPROVED = new Set(['NASB', 'NKJV', 'NLT']);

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
  if (OWNER_APPROVED.has(code)) return 'owner-approved';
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
  const strays = strayFiles(ids);
  return {
    bundled,
    review: review.map((entry) => entry.id),
    unknown: unknown.map((entry) => entry.id),
    strays,
    /* An empty bundle is not a pass. A manifest that names nothing would
       otherwise satisfy every rule below by having nothing to break. */
    ok: bundled.length > 0 && review.length === 0 && unknown.length === 0 && strays.length === 0,
  };
}

function report(result) {
  console.log('Bundled scripture licensing\n');
  result.bundled.forEach((entry) => {
    const label = entry.status === 'public-domain' ? 'public domain'
      : entry.status === 'owner-approved' ? 'copyrighted — ships by owner decision'
      : entry.status === 'review' ? 'AWAITING A DECISION — copyrighted'
        : 'UNRECOGNISED — no licence recorded';
    console.log(`  ${entry.id.padEnd(6)} ${label}`);
  });
  if (result.review.length) {
    console.log(`\n  ${result.review.length} bundled translation(s) are copyrighted: ${result.review.join(', ')}.`);
    console.log('  The bundle ships public-domain scripture plus the owner-approved translations, so these must not be in bibles/.');
    console.log('  Remove them, or add them to OWNER_APPROVED with the owner\'s decision recorded.');
  }
  if (result.unknown.length) {
    console.log(`\n  ${result.unknown.length} bundled translation(s) have no licence on record: ${result.unknown.join(', ')}.`);
  }
  if (result.strays.length) {
    console.log(`\n  ${result.strays.length} file(s) carry a copyrighted code that is not a bundled translation:`);
    result.strays.forEach((file) => console.log(`    ${file}`));
  }
  if (!result.bundled.length) {
    console.log('\n  No bundled translation. bibles/manifest.js names nothing, so the panel has no scripture.');
  } else if (!result.review.length && !result.unknown.length && !result.strays.length) {
    console.log('\n  Every bundled translation is public domain or ships by owner decision.');
  }
  console.log('');
}

if (require.main === module) {
  const result = audit();
  report(result);
  if (process.argv.includes('--strict') && !result.ok) {
    console.error('✗ --strict: a bundled translation has no licence decision on record.');
    process.exit(1);
  }
  console.log(`✓ Licensing check ran: ${result.bundled.length} bundled translation(s), ${result.review.length} awaiting a decision.`);
}

module.exports = { audit, classify, PUBLIC_DOMAIN, COPYRIGHTED, OWNER_APPROVED };
