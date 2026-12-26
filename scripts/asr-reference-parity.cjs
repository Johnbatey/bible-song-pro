#!/usr/bin/env node
/* =========================================================================
   asr-reference-parity — what each speech model actually hears
   -------------------------------------------------------------------------
   Runs the fixed utterance set (scripts/make-asr-reference-fixtures.cjs)
   through every local model in the picker, through the helper's own engine
   path — microphone stream, worker or Parakeet bridge, transcript event — so
   the text recorded here is the text the detector is handed in the real app.

   It records the RAW transcript and nothing else. Normalisation is applied
   afterwards, in the report and in the verifier, so a change to the
   normaliser never rewrites the evidence of what a model heard.

   Run: node scripts/asr-reference-parity.cjs --out ~/.capy/work/bibl18/raw.json
        [--models moonshine-base,whisper-tiny-en] [--clips john-one-one]
   ========================================================================= */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const FIXTURES = path.resolve(arg('fixtures', path.join(ROOT, 'tests', 'fixtures', 'asr-reference')));

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const OUT = path.resolve(arg('out', path.join(os.homedir(), '.capy/work/bibl18/raw.json')));
const MODEL_FILTER = arg('models', '');
const CLIP_FILTER = arg('clips', '');
const CLOUD = process.argv.includes('--cloud');
const KEY_FILE = arg('key-file', '');

/* The catalogue keys, in the picker's order. Kept here rather than read from
   the app so a run names its models even if the catalogue changes under it. */
const MODELS = [
  ['moonshine-base', 'Moonshine Base'],
  ['moonshine-tiny', 'Moonshine Tiny'],
  ['whisper-tiny-en', 'Whisper Tiny (English)'],
  ['whisper-tiny-multi', 'Whisper Tiny (multilingual)'],
  ['whisper-base-multi', 'Whisper Base (multilingual)'],
  ['parakeet-tdt-0.6b-v3', 'Parakeet TDT 0.6B v3']
];

function wanted(list, filter) {
  const keys = String(filter || '').split(',').map((value) => value.trim()).filter(Boolean);
  if (!keys.length) return list;
  return list.filter((entry) => keys.includes(entry[0]) || keys.includes(entry[1]));
}

function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'manifest.json'), 'utf8'));
  const clipKeys = String(CLIP_FILTER || '').split(',').map((value) => value.trim()).filter(Boolean);
  const clips = clipKeys.length ? manifest.clips.filter((clip) => clipKeys.includes(clip.id)) : manifest.clips;
  const models = CLOUD ? [['deepgram-nova-2', 'Cloud (Deepgram Nova 2)']] : wanted(MODELS, MODEL_FILTER);
  if (!clips.length) throw new Error('no clips selected');
  if (!models.length) throw new Error('no models selected');

  const job = {
    out: OUT,
    fixtures: FIXTURES,
    clips,
    models,
    cloud: CLOUD,
    startedAt: new Date().toISOString()
  };
  const jobPath = path.join(os.tmpdir(), `bsp-asr-parity-${process.pid}.json`);
  fs.writeFileSync(jobPath, JSON.stringify(job), 'utf8');

  const electron = path.join(ROOT, 'node_modules', '.bin', 'electron');
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE;
  if (CLOUD) {
    let key = String(env.DEEPGRAM_API_KEY || '').trim();
    if (!key && KEY_FILE) {
      const parsed = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8'));
      key = String(parsed.deepgramApiKey || parsed.apiKey || '').trim();
    }
    if (!key) throw new Error('--cloud needs DEEPGRAM_API_KEY or --key-file');
    env.DEEPGRAM_API_KEY = key;
  }
  const child = spawn(electron, [path.join(__dirname, 'asr-reference-parity-runner.cjs'), jobPath], {
    cwd: ROOT,
    stdio: 'inherit',
    env
  });
  child.on('exit', (code) => {
    fs.rmSync(jobPath, { force: true });
    process.exit(code == null ? 1 : code);
  });
}

main();
