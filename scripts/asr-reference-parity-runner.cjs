#!/usr/bin/env node
/* The Electron half of scripts/asr-reference-parity.cjs.
 *
 * It boots the real helper window — so the engine has the bundled library, the
 * model cache and the Parakeet bridge the app gives it — and then drives one
 * clip at a time through window.BSPLocalEngine, replacing the microphone with a
 * buffer source. Nothing about the recognition path is stubbed: the audio goes
 * through the same chunking, voice-activity gate and finalisation the app uses.
 */
'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
/* How long to wait for another final once the audio has played out. A slow
   model can take half a minute to answer, and a clip with a pause in it
   produces two finals that arrive far apart, so this is generous by default. */
const SETTLE_MS = Number(process.env.BSP_PARITY_SETTLE_MS || 15000);

/* The helper is a single-instance app, and the operator's own helper is
   normally running while a measurement is taken. The lock is stubbed rather
   than the userData moved, because the model cache — Parakeet's 640 MB folder
   included — lives under the real userData and moving it would make the run
   measure a missing model instead of the model. Nothing here writes settings. */
app.requestSingleInstanceLock = () => true;

require(path.join(ROOT, 'helper-app', 'main.js'));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readWave(file) {
  const buf = fs.readFileSync(file);
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'data') {
      const count = Math.floor(size / 2);
      const samples = new Array(count);
      for (let i = 0; i < count; i += 1) samples[i] = buf.readInt16LE(offset + 8 + i * 2) / 32768;
      return samples;
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error(`no data chunk in ${file}`);
}

app.whenReady().then(async () => {
  await sleep(3000);
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) throw new Error('the helper window did not open');
  /* Chromium clamps a hidden window's timers to about one a minute, and the
     engine's chunking, its silence gate and this harness's own settle timer all
     run on timers. Without this a four-second clip takes ninety seconds and the
     measurement records the throttle instead of the model. */
  win.webContents.setBackgroundThrottling(false);
  win.show();
  win.focus();
  await sleep(1500);
  const js = (code) => win.webContents.executeJavaScript(code, true);

  const engineGlobal = job.cloud ? 'BSPDeepgramEngine' : 'BSPLocalEngine';
  const ready = await js(`typeof window.${engineGlobal} === 'function'`);
  if (!ready) throw new Error(`window.${engineGlobal} is not on the helper page`);

  const results = [];
  for (const [modelId, label] of job.models) {
    for (const clip of job.clips) {
      const samples = readWave(path.join(job.fixtures, clip.file));
      const started = Date.now();
      const outcome = await js(`(async () => {
        const samples = ${JSON.stringify(samples)};
        const ctx = new AudioContext({ sampleRate: 16000 });
        const dest = ctx.createMediaStreamDestination();
        const buffer = ctx.createBuffer(1, samples.length, 16000);
        buffer.copyToChannel(new Float32Array(samples), 0);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(dest);
        /* The helper page warms the shared capture with the real microphone on
           load. Release it so the engine builds a fresh capture on the stream
           this harness feeds, instead of listening to the room. */
        try { if (window.BSPAudioCapture && window.BSPAudioCapture.release) window.BSPAudioCapture.release(); } catch (_) {}
        const realGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async () => dest.stream;
        const finals = [];
        const interims = [];
        const states = [];
        const marks = [];
        const t0 = performance.now();
        const mark = (what) => marks.push(what + '@' + Math.round(performance.now() - t0));
        return await new Promise((resolve) => {
          let done = false;
          let settle = null;
          let ended = false;
          const finish = (error) => {
            if (done) return;
            done = true;
            if (settle) clearTimeout(settle);
            try { engine.stop(); } catch (_) {}
            try { if (window.BSPAudioCapture && window.BSPAudioCapture.release) window.BSPAudioCapture.release(); } catch (_) {}
            try { ctx.close(); } catch (_) {}
            navigator.mediaDevices.getUserMedia = realGetUserMedia;
            mark('finish');
            resolve({ finals, interims, states, marks, error: error || '' });
          };
          /* A clip with a pause in it produces two finals, one for each side of
             the pause, and the second arrives seconds after the first. The run
             is over when the audio has played out, at least one final has
             arrived, and no new final has come for four seconds.
             Whisper Base takes twelve to thirty-five seconds to transcribe a
             four-second clip, so the quiet timer may not start until long after
             the audio has ended — waiting on the audio alone records nothing. */
          const maybeFinish = () => {
            if (!ended || !finals.length) return;
            if (settle) clearTimeout(settle);
            settle = setTimeout(() => finish(''), ${SETTLE_MS});
          };
          const engine = ${job.cloud ? `new window.BSPDeepgramEngine({
            apiKey: ${JSON.stringify(process.env.DEEPGRAM_API_KEY || '')},
            modelId: 'nova-2',
            language: 'en',` : `new window.BSPLocalEngine({
            modelId: ${JSON.stringify(modelId)},`}
            onTranscript: ({ text, isFinal }) => {
              if (!text) return;
              if (isFinal) { finals.push(text); mark('final'); maybeFinish(); }
              else interims.push(text);
            },
            onStatus: (s) => { if (s && s.error) finish(s.error); },
            onModelState: (s) => { if (s) states.push(s.state + ': ' + (s.message || '')); }
          });
          source.onended = () => { ended = true; mark('ended'); maybeFinish(); };
          engine.start().then(() => {
            source.start();
            /* Backstop for a model that never emits a final at all. */
            setTimeout(() => finish(''), 90000);
          }).catch((err) => finish(err && err.message ? err.message : String(err)));
        });
      })()`);
      const ms = Date.now() - started;
      /* The first final is the one that answers the clip. Several models emit a
         second final over the trailing silence — Parakeet says "Thank you." —
         and taking the last one would record the hallucination instead of the
         citation. Both are kept in `finals` so the report can count them. */
      const raw = outcome.finals.length ? outcome.finals[0] : '';
      results.push({
        model: modelId,
        label,
        clip: clip.id,
        expect: clip.expect,
        spoken: clip.text,
        raw,
        finals: outcome.finals,
        interims: outcome.interims.slice(-3),
        error: outcome.error,
        ms,
        lastState: outcome.states[outcome.states.length - 1] || '',
        marks: outcome.marks || []
      });
      console.log(`[parity] ${label.padEnd(28)} ${clip.id.padEnd(34)} ${JSON.stringify(raw)}${outcome.error ? ` ERROR ${outcome.error}` : ''} (${ms} ms) ${(outcome.marks || []).join(' ')}`);
    }
  }

  fs.mkdirSync(path.dirname(job.out), { recursive: true });
  fs.writeFileSync(job.out, JSON.stringify({
    note: 'Raw transcripts from the helper\'s own engine path. Nothing normalised.',
    startedAt: job.startedAt,
    finishedAt: new Date().toISOString(),
    results
  }, null, 2) + '\n', 'utf8');
  console.log(`[parity] wrote ${results.length} rows to ${job.out}`);
  app.exit(0);
}).catch((err) => {
  console.log('[parity] failed', err && err.stack ? err.stack : err);
  app.exit(1);
});
