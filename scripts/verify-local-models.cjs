'use strict';

// Verifies the helper's on-device speech catalogue: that every transformer id
// in helper-app/local-models.js is a real Hugging Face repo carrying the ONNX
// files the entry's dtype resolves to, that the picker and the dock offer
// exactly those models with exactly those labels, that the engine and the
// worker are still driven by the one list rather than a copy of it, and that
// the optional Parakeet engine is the release asset it says it is and can
// actually open on this machine.
//
// It also holds the line on what was removed: MLX Whisper never transcribed
// anything, and Moonshine Streaming has no runtime here. Both are checked for
// absence, so neither can come back as an entry that looks like a choice.
//
// The Hub checks are what stop a catalogue entry that would fail on an
// operator's first download. Run with --static-only to skip them (no network).
//
//   node scripts/verify-local-models.cjs
//   node scripts/verify-local-models.cjs --static-only

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const CATALOGUE_PATH = path.join(ROOT, 'helper-app/local-models.js');
const HELPER_PAGE_PATH = path.join(ROOT, 'helper-app/index.html');
const ENGINE_PATH = path.join(ROOT, 'helper-app/engine-local.js');
const WORKER_PATH = path.join(ROOT, 'helper-app/live-scripture-offline-worker.js');
const MAIN_PATH = path.join(ROOT, 'helper-app/main.js');
const PRELOAD_PATH = path.join(ROOT, 'helper-app/preload.js');
const PARAKEET_SERVICE_PATH = path.join(ROOT, 'helper-app/parakeet-service.cjs');
const PARAKEET_DOWNLOAD_PATH = path.join(ROOT, 'helper-app/parakeet-download.cjs');
const DOCK_CONTROL_PATH = path.join(ROOT, 'js/panel/ai-helper-control.js');
const HUB_API = 'https://huggingface.co/api/models';

// The files transformers.js asks a repo for, per weight variant of each dtype.
const DTYPE_SUFFIX = { q4: 'q4', q8: 'quantized' };
const METADATA_FILES = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json'];

// The families that run through transformers.js. Parakeet is the other engine.
const TRANSFORMER_FAMILIES = ['moonshine', 'whisper'];
const PARAKEET_ID = 'nvidia/parakeet-tdt-0.6b-v3';

const staticOnly = process.argv.includes('--static-only');

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failures.push({ name, message: error && error.message ? error.message : String(error) });
  }
}

function loadCatalogue() {
  const sandbox = {};
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(CATALOGUE_PATH, 'utf8'), sandbox, { filename: CATALOGUE_PATH });
  assert.ok(Array.isArray(sandbox.BSP_LOCAL_MODEL_CATALOGUE), 'BSP_LOCAL_MODEL_CATALOGUE was not exposed');
  assert.ok(sandbox.BSPLocalModelCatalog, 'BSPLocalModelCatalog was not exposed');
  return sandbox;
}

const catalog = loadCatalogue();
// Copied into this realm: arrays and objects that came out of the vm context
// have their own prototypes, and deepStrictEqual refuses to compare them.
const models = Array.from(catalog.BSP_LOCAL_MODEL_CATALOGUE, (model) => Object.assign({}, model));

// ---------------------------------------------------------------------------
// The catalogue itself
// ---------------------------------------------------------------------------

check('every entry is a complete, loadable model description', () => {
  models.forEach((model) => {
    const where = `catalogue entry ${model.key || model.id || '(unnamed)'}`;
    assert.ok(/^[a-z0-9][\w.-]*$/.test(String(model.key || '')), `${where}: key is missing or not kebab-case`);
    assert.ok(/^[\w.-]+\/[\w.-]+$/.test(String(model.id || '')), `${where}: id is not an owner/repo id`);
    assert.ok(String(model.label || '').trim(), `${where}: label is empty`);
    assert.ok(String(model.size || '').trim(), `${where}: size is empty`);
    assert.ok(Number(model.approxMB) > 0, `${where}: approxMB is not a positive number`);
    assert.ok([...TRANSFORMER_FAMILIES, 'parakeet'].includes(model.family), `${where}: family must be moonshine, whisper or parakeet`);
    if (TRANSFORMER_FAMILIES.includes(model.family)) {
      assert.ok(['q4', 'q8'].includes(model.dtype), `${where}: dtype must be q4 or q8`);
    }
    assert.ok(String(model.licence || '').trim(), `${where}: licence is empty`);
    assert.strictEqual(typeof model.multilingual, 'boolean', `${where}: multilingual must be a boolean`);
  });
});

check('Parakeet is one optional entry, described the way the engine runs it', () => {
  const parakeet = models.filter((model) => model.family === 'parakeet');
  assert.strictEqual(parakeet.length, 1, `expected one parakeet entry, found ${parakeet.length}`);
  const entry = parakeet[0];
  assert.strictEqual(entry.id, PARAKEET_ID, 'the parakeet entry is not NVIDIA\'s model');
  assert.strictEqual(entry.bundled, false, 'Parakeet must never be bundled: it is 640 MB');
  assert.strictEqual(entry.licence, 'CC-BY-4.0', 'Parakeet is CC-BY-4.0');
  assert.match(String(entry.attribution || ''), /NVIDIA Parakeet TDT 0\.6B v3 \(CC-BY-4\.0\)/,
    'the entry carries no attribution, so the window cannot show one');
  assert.match(String(entry.size || ''), /download/, 'the entry must state its download size before it is downloaded');
  assert.ok(Number(entry.installedMB) >= 600, 'the entry must state what it costs on disk');
});

check('ids and keys are unique', () => {
  assert.strictEqual(new Set(models.map((model) => model.id)).size, models.length, 'two entries share an id');
  assert.strictEqual(new Set(models.map((model) => model.key)).size, models.length, 'two entries share a key');
});

check('exactly one model is bundled, and it is the engine default', () => {
  const bundled = models.filter((model) => model.bundled);
  assert.strictEqual(bundled.length, 1, `expected exactly one bundled model, found ${bundled.length}`);
  const engine = fs.readFileSync(ENGINE_PATH, 'utf8');
  assert.ok(
    /CATALOGUE\.find\(\(model\) => model\.bundled\)/.test(engine),
    'engine-local.js no longer derives the bundled model from the catalogue'
  );
  assert.ok(
    /const DEFAULT_MODEL = BUNDLED_MODEL/.test(engine),
    'engine-local.js no longer defaults to the bundled model'
  );
  const main = fs.readFileSync(MAIN_PATH, 'utf8');
  const stored = /localModelId:\s*'([^']+)'/.exec(main);
  assert.ok(stored, 'main.js no longer has a localModelId default');
  assert.strictEqual(stored[1], bundled[0].id, 'the persisted default model is not the bundled model');
});

check('English-only Whisper is not marked multilingual, and multilingual Whisper is', () => {
  models.filter((model) => model.family === 'whisper').forEach((model) => {
    const englishOnly = model.id.endsWith('.en');
    assert.strictEqual(
      model.multilingual,
      !englishOnly,
      `${model.id}: multilingual must be false for a .en checkpoint and true otherwise`
    );
  });
});

check('the catalogue is the one list: the engine holds no model id of its own', () => {
  const engine = fs.readFileSync(ENGINE_PATH, 'utf8');
  assert.ok(engine.includes('BSP_LOCAL_MODEL_CATALOGUE'), 'engine-local.js does not read the shared catalogue');
  const literal = engine.match(/['"][\w.-]+\/[\w.-]+-?(ONNX|tiny|base)[\w.-]*['"]/g) || [];
  assert.deepStrictEqual(literal, [], `engine-local.js still hardcodes model ids: ${literal.join(', ')}`);
});

// ---------------------------------------------------------------------------
// The picker
// ---------------------------------------------------------------------------

function readPickerOptions() {
  const html = fs.readFileSync(HELPER_PAGE_PATH, 'utf8');
  const select = /<select id="local-model-select">([\s\S]*?)<\/select>/.exec(html);
  assert.ok(select, 'helper-app/index.html has no local-model-select');
  const options = [];
  const optionRe = /<option value="([^"]+)"([^>]*)>([^<]+)<\/option>/g;
  let match;
  while ((match = optionRe.exec(select[1]))) {
    options.push({ id: match[1], label: match[3].trim(), selected: /\bselected\b/.test(match[2]) });
  }
  return { html, options };
}

check('the picker offers exactly the catalogue, with the catalogue labels', () => {
  const { options } = readPickerOptions();
  assert.deepStrictEqual(
    options.map((option) => option.id),
    models.map((model) => model.id),
    'the picker ids are not the catalogue ids, in order'
  );
  options.forEach((option, index) => {
    const model = models[index];
    assert.strictEqual(option.label, `${model.label} · ${model.size}`, `${model.id}: picker label is not "label · size"`);
  });
});

check('the picker opens on the bundled model', () => {
  const { options } = readPickerOptions();
  const bundledIndex = models.findIndex((model) => model.bundled);
  const selected = options.filter((option) => option.selected);
  assert.strictEqual(selected.length, 1, `expected one selected option, found ${selected.length}`);
  assert.strictEqual(selected[0].id, models[bundledIndex].id, 'the picker does not open on the bundled model');
});

check('the page loads the catalogue before the engine', () => {
  const { html } = readPickerOptions();
  const catalogAt = html.indexOf('<script src="./local-models.js"></script>');
  const engineAt = html.indexOf('<script src="./engine-local.js"></script>');
  assert.ok(catalogAt >= 0, 'index.html does not load local-models.js');
  assert.ok(engineAt >= 0, 'index.html does not load engine-local.js');
  assert.ok(catalogAt < engineAt, 'local-models.js must load before engine-local.js');
});

// ---------------------------------------------------------------------------
// The dock popover: the same list, so the two windows cannot disagree
// ---------------------------------------------------------------------------

function readDockOptions() {
  const source = fs.readFileSync(DOCK_CONTROL_PATH, 'utf8');
  const block = /const MODEL_OPTIONS = \[([\s\S]*?)\n  \];/.exec(source);
  assert.ok(block, 'js/panel/ai-helper-control.js has no MODEL_OPTIONS');
  const options = [];
  const optionRe = /\{ id: '([^']+)', engine: '([^']+)', label: '([^']+)', size: '([^']+)'/g;
  let match;
  while ((match = optionRe.exec(block[1]))) {
    options.push({ id: match[1], engine: match[2], label: match[3], size: match[4] });
  }
  return options;
}

check('the dock offers the same local models, in the same order, with the same labels', () => {
  const local = readDockOptions().filter((option) => option.engine === 'local');
  assert.deepStrictEqual(local.map((option) => option.id), models.map((model) => model.id),
    'the dock local models are not the catalogue, in order');
  local.forEach((option, index) => {
    assert.strictEqual(option.label, models[index].label, `${option.id}: dock label differs from the catalogue`);
    assert.strictEqual(option.size, models[index].size, `${option.id}: dock size differs from the catalogue`);
  });
});

// ---------------------------------------------------------------------------
// The engine: two families, two routes
// ---------------------------------------------------------------------------

function loadEngine() {
  const sandbox = { console };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(CATALOGUE_PATH, 'utf8'), sandbox, { filename: CATALOGUE_PATH });
  vm.runInContext(fs.readFileSync(ENGINE_PATH, 'utf8'), sandbox, { filename: ENGINE_PATH });
  return sandbox;
}

check('the engine routes Parakeet to the helper and the transformers to the worker', () => {
  const engine = loadEngine();
  assert.strictEqual(engine.bspLocalModelFamily(PARAKEET_ID), 'parakeet', 'the engine does not know Parakeet by id');
  assert.strictEqual(engine.bspLocalModelFamily('onnx-community/moonshine-base-ONNX'), 'moonshine');
  const source = fs.readFileSync(ENGINE_PATH, 'utf8');
  assert.ok(/parakeetWarmup/.test(source), 'the engine never asks the helper to open Parakeet');
  assert.ok(/parakeetTranscribe/.test(source), 'the engine never sends audio to Parakeet');
  assert.ok(/models: TRANSFORMER_MODELS/.test(source), 'the worker is still handed the whole catalogue');
  const worker = fs.readFileSync(WORKER_PATH, 'utf8');
  assert.ok(/TRANSFORMER_FAMILIES\.includes\(model\.family\)/.test(worker), 'the worker accepts families it cannot load');
});

check('a pick that cannot run says which model answered instead', () => {
  const engine = loadEngine();
  const notice = engine.bspLocalFallbackNotice('Parakeet TDT 0.6B v3', 'Moonshine Base', 'Model not downloaded');
  assert.match(notice, /Parakeet TDT 0\.6B v3/, 'the notice does not name the pick');
  assert.match(notice, /Model not downloaded/, 'the notice does not give the reason');
  assert.match(notice, /Using Moonshine Base instead/, 'the notice does not name the model that answered');
  const source = fs.readFileSync(ENGINE_PATH, 'utf8');
  assert.ok(/_fallback = \{ chosen: model\.label/.test(source), 'the engine does not record the fallback');
  assert.ok(/fallbackNotice\(model\.label, used\.label, outcome\.error\)/.test(source),
    'the fallback is not stated in the status');
});

check('a slow model keeps the phrase that arrived while it transcribed', () => {
  const engine = loadEngine();
  const keep = engine.bspLocalKeepAfterFinal;
  assert.strictEqual(typeof keep, 'function', 'the engine does not expose how much of the buffer it keeps');
  assert.strictEqual(keep(13, 13, 8, 480), 8, 'a fast model should keep only the overlap tail');
  assert.strictEqual(keep(31, 13, 8, 480), 26, 'the audio that arrived during the transcription is not kept');
  assert.strictEqual(keep(108, 13, 8, 480), 103, 'the whole arrived audio should be kept for the backlog');
  assert.strictEqual(keep(600, 13, 8, 480), 488, 'the backlog is not bounded by the backlog cap');
  assert.strictEqual(keep(60, 120, 8, 480), 8, 'a buffer capped while transcribing should fall back to the overlap');
  const source = fs.readFileSync(ENGINE_PATH, 'utf8');
  assert.ok(/_keepAfterFinal\(/.test(source), 'the engine no longer calls the keep formula');
  assert.ok(!/BUSY_BUFFER_KEEP/.test(source), 'the busy-buffer trim that discarded the next phrase is back');
});

check('a backlog is transcribed in order, not from the end of the buffer', () => {
  const engine = loadEngine();
  const build = engine.bspLocalBuildWindow;
  assert.strictEqual(typeof build, 'function', 'the engine does not expose the window builder');
  const chunk = (value) => Float32Array.from({ length: 2048 }, () => value);
  const chunks = [chunk(1), chunk(2), chunk(3), chunk(4)];
  const fromEnd = build(chunks, 2048 * 2, false);
  assert.strictEqual(fromEnd.output.length, 4096);
  assert.strictEqual(fromEnd.output[0], 3, 'the last window should start at the newest audio');
  assert.strictEqual(fromEnd.output[4095], 4);
  const fromStart = build(chunks, 2048 * 2, true);
  assert.strictEqual(fromStart.output.length, 4096);
  assert.strictEqual(fromStart.output[0], 1, 'a backlog window should start at the oldest audio');
  assert.strictEqual(fromStart.output[4095], 2);
  const source = fs.readFileSync(ENGINE_PATH, 'utf8');
  assert.ok(/const backlog\s+= pending > FINAL_WINDOW_CHUNKS/.test(source), 'the engine no longer detects a backlog');
  assert.ok(/_buildWindow\(windowChunks, target, backlog\)/.test(source), 'the engine no longer builds the backlog window from the start');
});

// ---------------------------------------------------------------------------
// The worker: family-aware calls, and the bare retry underneath
// ---------------------------------------------------------------------------

check('the worker takes its catalogue from the engine, not from a copy', () => {
  const worker = fs.readFileSync(WORKER_PATH, 'utf8');
  assert.ok(/payload\.models/.test(worker), 'the worker does not read the catalogue out of the configure message');
  assert.ok(/function configureModels/.test(worker), 'the worker has no configureModels');
  assert.ok(/model\.dtype/.test(worker), 'the worker does not ask for the model dtype');
  const literal = worker.match(/onnx-community\/|Xenova\//g) || [];
  assert.deepStrictEqual(literal, [], `the worker hardcodes model ids: ${literal.join(', ')}`);
});

check('the worker calls each family the way that family is called', () => {
  const worker = fs.readFileSync(WORKER_PATH, 'utf8');
  const start = worker.indexOf('function generationOptions(');
  const end = worker.indexOf('function clearIdleDisposeTimer(');
  assert.ok(start >= 0 && end > start, 'the worker has no generationOptions');
  const body = worker.slice(start, end);
  assert.ok(/model\.family !== 'whisper'[\s\S]*?return \{\};/.test(body), 'Moonshine does not get the bare call');
  assert.ok(/chunk_length_s/.test(body) && /stride_length_s/.test(body), 'Whisper gets no chunking or striding');
  assert.ok(/initial_prompt/.test(body), 'Whisper gets no initial prompt');
  assert.ok(/model\.multilingual[\s\S]*?language/.test(body), 'only multilingual Whisper is told a language');
  assert.ok(/\.task\s*=\s*'transcribe'/.test(body), 'multilingual Whisper is not told the task');
});

check('the worker retries bare when a model rejects the options', () => {
  const worker = fs.readFileSync(WORKER_PATH, 'utf8');
  const retry = /catch \(optionError\) \{([\s\S]*?)\n    \}/.exec(worker);
  assert.ok(retry, 'the worker has no retry around the optioned call');
  assert.ok(/transcriber\(audioData\)/.test(retry[1]), 'the retry does not call the model with the audio alone');
});

// ---------------------------------------------------------------------------
// What was removed stays removed
// ---------------------------------------------------------------------------

console.log('\nNo engine that cannot transcribe:');
const removals = [
  ['no MLX service file is back', () => {
    const files = fs.readdirSync(path.join(ROOT, 'helper-app'));
    assert.deepStrictEqual(files.filter((name) => /mlx/i.test(name)), [], 'an mlx file is back in helper-app');
  }],
  ['no MLX or streaming entry in the catalogue', () => {
    const bad = models.filter((model) => /mlx|streaming/i.test(`${model.key} ${model.id} ${model.label}`));
    assert.deepStrictEqual(bad.map((model) => model.key), [], 'the catalogue offers a model that cannot load');
  }],
  ['no MLX or streaming option in the picker', () => {
    const { options } = readPickerOptions();
    assert.deepStrictEqual(options.filter((option) => /mlx|streaming/i.test(`${option.id} ${option.label}`)).map((option) => option.id), []);
  }],
  ['the engine and the worker name no removed engine', () => {
    [ENGINE_PATH, WORKER_PATH].forEach((file) => {
      const source = fs.readFileSync(file, 'utf8');
      assert.equal(/moonshine_streaming|moonshine-streaming|['"]mlx['"]|mlx-whisper/i.test(source), false,
        `${path.basename(file)} names a removed engine`);
    });
  }],
  ['the worker loads only the families transformers.js implements', () => {
    const worker = fs.readFileSync(WORKER_PATH, 'utf8');
    const families = /const TRANSFORMER_FAMILIES = \[([^\]]+)\]/.exec(worker);
    assert.ok(families, 'the worker has no family allow-list');
    assert.deepStrictEqual(
      families[1].split(',').map((name) => name.trim().replace(/'/g, '')).filter(Boolean),
      TRANSFORMER_FAMILIES
    );
  }],
];
for (const [name, run] of removals) {
  try { run(); passed += 1; console.log(`  ✓ ${name}`); }
  catch (err) { console.log(`  ✗ ${name} — ${err.message}`); failures.push(`${name}: ${err.message}`); }
}

// ---------------------------------------------------------------------------
// Parakeet: the release asset, the runtime, and the way the window reaches it
// ---------------------------------------------------------------------------

console.log('\nParakeet, the optional engine:');
const {
  PARAKEET_DOWNLOAD,
  MODEL_DIR_NAME,
  PARAKEET_MODEL_TYPE,
  PARAKEET_FILES,
  loadSherpa,
} = require(PARAKEET_SERVICE_PATH);
const parakeetDownload = require(PARAKEET_DOWNLOAD_PATH);

const parakeetChecks = [
  ['the download is the sherpa-onnx release asset',
    () => assert.match(PARAKEET_DOWNLOAD.url, /^https:\/\/github\.com\/k2-fsa\/sherpa-onnx\/releases\/download\/asr-models\/sherpa-onnx-nemo-parakeet-tdt-0\.6b-v3-int8\.tar\.bz2$/)],
  ['the stated size is the one the release serves (488 251 891 bytes)',
    () => assert.equal(PARAKEET_DOWNLOAD.archiveBytes, 488251891)],
  ['the licence is the one NVIDIA publishes',
    () => assert.equal(PARAKEET_DOWNLOAD.licence, 'CC-BY-4.0')],
  ['the attribution names NVIDIA and rides with the app',
    () => assert.match(PARAKEET_DOWNLOAD.attribution, /NVIDIA Parakeet TDT 0\.6B v3 \(CC-BY-4\.0\)/)],
  ['it installs into a folder of its own under userData/models',
    () => assert.equal(MODEL_DIR_NAME, 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8')],
  ['it is opened as a NeMo transducer with three graphs and a token table', () => {
    assert.equal(PARAKEET_MODEL_TYPE, 'nemo_transducer');
    assert.deepStrictEqual(Object.keys(PARAKEET_FILES).sort(), ['decoder', 'encoder', 'joiner', 'tokens']);
  }],
  ['the native runtime loads on this machine', () => {
    const loaded = loadSherpa();
    assert.ok(loaded.ok, loaded.error);
  }],
  ['the download checks the disk before it starts', () => {
    assert.equal(typeof parakeetDownload.checkSpace, 'function', 'the download never checks free space');
    const answer = parakeetDownload.checkSpace(ROOT);
    assert.equal(typeof answer.ok, 'boolean');
  }],
  ['a cancel is offered, and a half-unpacked folder is removed', () => {
    const source = fs.readFileSync(PARAKEET_DOWNLOAD_PATH, 'utf8');
    assert.ok(/function cancel\(/.test(source), 'the download cannot be cancelled');
    assert.ok(/fs\.rmSync\(modelDir, \{ recursive: true, force: true \}\)/.test(source), 'a part-unpacked model is left on disk');
  }],
  ['the window reaches it through the bridge, not the worker', () => {
    const preload = fs.readFileSync(PRELOAD_PATH, 'utf8');
    ['parakeetStatus', 'parakeetWarmup', 'parakeetTranscribe', 'parakeetDownload', 'parakeetCancelDownload', 'onParakeetProgress']
      .forEach((name) => assert.ok(preload.includes(name), `preload does not expose ${name}`));
    const main = fs.readFileSync(MAIN_PATH, 'utf8');
    ['helper:parakeet-status', 'helper:parakeet-warmup', 'helper:parakeet-transcribe', 'helper:parakeet-download', 'helper:parakeet-cancel']
      .forEach((channel) => assert.ok(main.includes(channel), `main.js does not answer ${channel}`));
  }],
];
for (const [name, run] of parakeetChecks) {
  try { run(); passed += 1; console.log(`  ✓ ${name}`); }
  catch (err) { console.log(`  ✗ ${name} — ${err.message}`); failures.push(`${name}: ${err.message}`); }
}

// ---------------------------------------------------------------------------
// The Hub: every id resolves, and its files are there for its dtype
// ---------------------------------------------------------------------------

async function fetchRepo(id) {
  const response = await fetch(`${HUB_API}/${id}?blobs=true`);
  if (!response.ok) throw new Error(`the Hub answered ${response.status} for ${id}`);
  const json = await response.json();
  return {
    licence: String((json.cardData && json.cardData.license) || json.license || '').toLowerCase(),
    files: new Map((json.siblings || []).map((entry) => [String(entry.rfilename || ''), Number(entry.size) || 0]))
  };
}

async function hubChecks() {
  for (const model of models) {
    /* Parakeet is not a Hub repo with ONNX weights: it is a release tarball,
       checked above. Asking the Hub for its files would test nothing. */
    if (!TRANSFORMER_FAMILIES.includes(model.family)) continue;
    let repo;
    try {
      repo = await fetchRepo(model.id);
    } catch (error) {
      failures.push({ name: `${model.id} resolves on the Hub`, message: error.message });
      continue;
    }
    passed += 1;

    check(`${model.id} declares ${model.licence}`, () => {
      const declared = String(model.licence).toLowerCase();
      const hub = repo.licence;
      assert.ok(hub, `${model.id}: the Hub lists no licence`);
      // Hub licences are SPDX-ish ("mit", "apache-2.0"); the catalogue writes
      // them the way they are said ("MIT", "Apache-2.0").
      assert.ok(
        hub.replace(/[^a-z0-9]/g, '') === declared.replace(/[^a-z0-9]/g, ''),
        `${model.id}: catalogue says ${model.licence}, the Hub says ${hub}`
      );
    });

    check(`${model.id} carries the ${model.dtype} files the worker asks for`, () => {
      const suffix = DTYPE_SUFFIX[model.dtype];
      assert.ok(suffix, `${model.id}: unknown dtype ${model.dtype}`);
      const required = [`onnx/encoder_model_${suffix}.onnx`, `onnx/decoder_model_merged_${suffix}.onnx`, ...METADATA_FILES];
      const missing = required.filter((name) => {
        const size = repo.files.get(name);
        return size === undefined || size === 0;
      });
      assert.deepStrictEqual(missing, [], `${model.id}: missing or empty ${missing.join(', ')}`);
    });

    check(`${model.id} downloads about what the catalogue says`, () => {
      const suffix = DTYPE_SUFFIX[model.dtype];
      const used = [
        `onnx/encoder_model_${suffix}.onnx`,
        `onnx/decoder_model_merged_${suffix}.onnx`,
        ...METADATA_FILES
      ];
      const bytes = used.reduce((total, name) => total + (repo.files.get(name) || 0), 0);
      const megabytes = bytes / 1048576;
      const drift = Math.abs(megabytes - model.approxMB) / model.approxMB;
      console.log(
        `     ${model.id}: ${megabytes.toFixed(0)} MB measured for ${model.dtype}, `
        + `catalogue says ${model.approxMB} MB (${(drift * 100).toFixed(0)}% off), ${model.licence}`
      );
      assert.ok(megabytes > 5, `${model.id}: the ${model.dtype} files measure ${megabytes.toFixed(1)} MB`);
      assert.ok(drift <= 0.25, `${model.id}: ${megabytes.toFixed(0)} MB measured against ${model.approxMB} MB in the catalogue`);
    });
  }
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

const run = staticOnly ? Promise.resolve() : hubChecks();
run
  .catch((error) => {
    failures.push({ name: 'Hub checks ran', message: error && error.message ? error.message : String(error) });
  })
  .then(() => {
    const total = passed + failures.length;
    if (failures.length) {
      failures.forEach((failure) => console.error(`FAIL ${failure.name}: ${failure.message}`));
      console.error(`\n${passed}/${total} checks passed, ${failures.length} failed.`);
      process.exit(1);
    }
    const detail = staticOnly ? 'static files' : 'the Hub and static files';
    console.log(`PASS ${passed}/${total} checks against ${detail} (${models.length} models).`);
  });
