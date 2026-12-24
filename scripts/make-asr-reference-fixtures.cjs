#!/usr/bin/env node
/* =========================================================================
   make-asr-reference-fixtures — the fixed utterance set for reference parity
   -------------------------------------------------------------------------
   The question this set answers is narrow: when a preacher says a reference
   out loud, does every speech model in the picker hand the detector the same
   words? The clips are therefore short citations, not sermons — no verse
   quote, no filler — because a quote is what the verse matcher works on and
   this is about the reference alone.

   Each clip is real speech (macOS `say`) and the manifest records the exact
   words spoken plus the reference they name, which is the ground truth the
   parity harness compares every model against.

   The set covers the shapes that break a transcript:
     - a bare chapter and verse said as two numbers ("John one one")
     - a teen followed by a teen ("Exodus fourteen ten")
     - a numbered book said as an ordinal ("first Corinthians", "second Timothy")
     - a compound number ("one hundred and nineteen")
     - a book name mid-sentence, with no citation marker in front of it
     - a book name after a pause, which is where a model drops a word
     - a book whose name is an ordinary English word ("revelation", "numbers")

   Run: node scripts/make-asr-reference-fixtures.cjs   (needs macOS `say` and
        `afconvert`; the wavs are gitignored, the manifest is checked in)
   ========================================================================= */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'tests', 'fixtures', 'asr-reference');

/* `[[slnc n]]` is `say`'s own silence command, so the pause is real audio and
   not punctuation the synthesiser may or may not honour. */
const PAUSE = '[[slnc 700]]';

const PLAN = [
  {
    id: 'john-one-one',
    voice: 'Samantha',
    text: 'John one one',
    expect: { book: 'John', chapter: 1, verse: 1 }
  },
  {
    id: 'exodus-fourteen-ten',
    voice: 'Daniel',
    text: 'Exodus fourteen ten',
    expect: { book: 'Exodus', chapter: 14, verse: 10 }
  },
  {
    id: 'first-corinthians-thirteen-four',
    voice: 'Karen',
    text: 'turn with me to first Corinthians thirteen four',
    expect: { book: '1 Corinthians', chapter: 13, verse: 4 }
  },
  {
    id: 'revelation-twenty-two-twenty-one',
    voice: 'Alex',
    text: 'Revelation twenty two twenty one',
    expect: { book: 'Revelation', chapter: 22, verse: 21 }
  },
  {
    id: 'psalm-twenty-three-one',
    voice: 'Moira',
    text: 'Psalm twenty three one',
    expect: { book: 'Psalms', chapter: 23, verse: 1 }
  },
  {
    id: 'galatians-mid-sentence',
    voice: 'Tessa',
    text: 'and then in Galatians five twenty two we read about the fruit of the Spirit',
    expect: { book: 'Galatians', chapter: 5, verse: 22 }
  },
  {
    id: 'hebrews-after-a-pause',
    voice: 'Samantha',
    text: `let us look at ${PAUSE} Hebrews eleven one`,
    expect: { book: 'Hebrews', chapter: 11, verse: 1 }
  },
  {
    id: 'second-timothy-one-seven',
    voice: 'Daniel',
    text: 'second Timothy one seven',
    expect: { book: '2 Timothy', chapter: 1, verse: 7 }
  },
  {
    id: 'psalm-one-hundred-nineteen',
    voice: 'Karen',
    text: 'Psalm one hundred and nineteen one hundred and five',
    expect: { book: 'Psalms', chapter: 119, verse: 105 }
  }
];

/* The engine finalises on silence, so every clip ends with a second of it.
   Without the tail a two-second citation never reaches a final transcript and
   the run measures the engine's chunking instead of the model's hearing.
   The lead silence is there for the same reason at the other end: the engine
   opens the microphone and starts chunking before the first word arrives, and
   a clip that begins mid-word loses its first syllable — which is the book
   name. Both are properties of the harness, not of any model. */
const LEAD_SILENCE = '[[slnc 500]]';
const TAIL_SILENCE = '[[slnc 1200]]';

function main() {
  if (process.platform !== 'darwin') {
    console.error('make-asr-reference-fixtures: macOS `say` and `afconvert` are needed to regenerate the clips');
    process.exit(1);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bsp-ref-fixtures-'));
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
    /* 16-bit mono at 16 kHz: 32 000 bytes a second, plus a 44-byte header. */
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
    console.log(`  ${filename.padEnd(42)} ${String(seconds).padStart(5)} s  ${entry.voice.padEnd(9)} ${entry.expect.book} ${entry.expect.chapter}:${entry.expect.verse}`);
  });

  fs.writeFileSync(
    path.join(OUT, 'manifest.json'),
    JSON.stringify({
      note: 'Synthesised citation speech (macOS say). `text` is the exact words spoken, '
        + '`expect` is the reference they name. Regenerate with '
        + 'scripts/make-asr-reference-fixtures.cjs; the wavs are gitignored.',
      sampleRate: 16000,
      clips
    }, null, 2) + '\n',
    'utf8'
  );
  console.log(`\n${clips.length} clips written to ${path.relative(ROOT, OUT)}`);
}

main();
