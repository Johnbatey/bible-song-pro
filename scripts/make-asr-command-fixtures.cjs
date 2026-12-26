#!/usr/bin/env node
/* =========================================================================
   make-asr-command-fixtures — the fixed utterance set for spoken commands
   -------------------------------------------------------------------------
   The question this set answers: when an operator says a navigation or
   version command out loud, does every speech model in the picker hand the
   detector the words that resolve to the same command?

   Each clip is real speech (macOS `say`), and the manifest records the exact
   words spoken plus the command they name, which is the ground truth the
   command harness compares every model against.

   The set covers the four command families:
     - next / previous verse, including the phrasings people actually say
     - "verse X" as a bare verse number, with "go to", and after "that's"
     - version names with and without an intent word ("switch to NLT",
       "New Living Translation", "New American Standard", "New King James")
     - a negative control that must not fire a command

   Run: node scripts/make-asr-command-fixtures.cjs   (needs macOS `say` and
        `afconvert`; the wavs are gitignored, the manifest is checked in)
   ========================================================================= */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'tests', 'fixtures', 'asr-commands');

const PLAN = [
  { id: 'next-verse', voice: 'Samantha', text: 'next verse', expect: { command: 'nav', value: 'next' } },
  { id: 'next-verse-go', voice: 'Daniel', text: 'go to the next verse', expect: { command: 'nav', value: 'next' } },
  { id: 'previous-verse', voice: 'Karen', text: 'previous verse', expect: { command: 'nav', value: 'previous' } },
  { id: 'previous-verse-back', voice: 'Alex', text: 'go back a verse', expect: { command: 'nav', value: 'previous' } },
  { id: 'verse-five', voice: 'Moira', text: 'verse five', expect: { command: 'verse', value: 5 } },
  { id: 'verse-twelve', voice: 'Tessa', text: 'verse twelve', expect: { command: 'verse', value: 12 } },
  { id: 'go-to-verse-three', voice: 'Samantha', text: 'go to verse three', expect: { command: 'verse', value: 3 } },
  { id: 'thats-verse-eight', voice: 'Daniel', text: "that's verse eight", expect: { command: 'verse', value: 8 } },
  { id: 'king-james-version', voice: 'Karen', text: 'King James Version', expect: { command: 'version', value: 'KJV' } },
  { id: 'switch-to-nlt', voice: 'Alex', text: 'switch to NLT', expect: { command: 'version', value: 'NLT' } },
  { id: 'new-living-translation', voice: 'Moira', text: 'New Living Translation', expect: { command: 'version', value: 'NLT' } },
  { id: 'new-american-standard', voice: 'Tessa', text: 'New American Standard', expect: { command: 'version', value: 'NASB' } },
  { id: 'new-king-james', voice: 'Samantha', text: 'New King James', expect: { command: 'version', value: 'NKJV' } },
  { id: 'negative-control', voice: 'Daniel', text: 'let us pray', expect: null }
];

const LEAD_SILENCE = '[[slnc 500]]';
const TAIL_SILENCE = '[[slnc 1200]]';

function main() {
  if (process.platform !== 'darwin') {
    console.error('make-asr-command-fixtures: macOS `say` and `afconvert` are needed to regenerate the clips');
    process.exit(1);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bsp-cmd-fixtures-'));
  const clips = [];

  PLAN.forEach((entry, index) => {
    const id = String(index + 1).padStart(2, '0');
    const filename = `${id}-${entry.id}.wav`;
    const spoken = `${LEAD_SILENCE} ${entry.text} ${TAIL_SILENCE}`;
    const aiff = path.join(tmp, `${id}.aiff`);
    const wav = path.join(OUT, filename);
    execFileSync('say', ['-v', entry.voice, '-r', '172', '-o', aiff, spoken]);
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiff, wav]);

    const bytes = fs.statSync(wav).size;
    const seconds = Number(((bytes - 44) / 32000).toFixed(2));
    clips.push({
      id: entry.id,
      file: filename,
      voice: entry.voice,
      seconds,
      bytes,
      text: entry.text,
      expect: entry.expect
    });
    console.log(`  ${filename.padEnd(42)} ${String(seconds).padStart(5)} s  ${entry.voice.padEnd(9)} ${entry.text}`);
  });

  fs.writeFileSync(
    path.join(OUT, 'manifest.json'),
    JSON.stringify({
      note: 'Synthesised spoken commands (macOS say). `text` is the exact words spoken, '
        + '`expect` is the command they name. Regenerate with '
        + 'scripts/make-asr-command-fixtures.cjs; the wavs are gitignored.',
      sampleRate: 16000,
      clips
    }, null, 2) + '\n',
    'utf8'
  );
  console.log(`\n${clips.length} clips written to ${path.relative(ROOT, OUT)}`);
}

main();
