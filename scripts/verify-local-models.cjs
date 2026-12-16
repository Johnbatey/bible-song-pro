'use strict';

// Verifies the helper's on-device speech catalogue: that every id in
// helper-app/local-models.js is a real Hugging Face repo carrying the ONNX
// files the entry's dtype resolves to, that the picker offers exactly those
// models with exactly those labels, and that the engine and the worker are
// still driven by the one list rather than a copy of it.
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
const HUB_API = 'https://huggingface.co/api/models';

// The files transformers.js asks a repo for, per weight variant of each dtype.
const DTYPE_SUFFIX = { q4: 'q4', q8: 'quantized' };
const METADATA_FILES = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json'];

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
    assert.ok(['moonshine', 'whisper'].includes(model.family), `${where}: family must be moonshine or whisper`);
    assert.ok(['q4', 'q8'].includes(model.dtype), `${where}: dtype must be q4 or q8`);
    assert.ok(String(model.licence || '').trim(), `${where}: licence is empty`);
    assert.strictEqual(typeof model.multilingual, 'boolean', `${where}: multilingual must be a boolean`);
  });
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
