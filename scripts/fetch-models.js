#!/usr/bin/env node
// Fetches the speech model that ships inside the helper installer, plus the
// speech library it needs, into folders that are gitignored and copied into the
// build:
//
//   models/<model id>/            -> process.resourcesPath/models (extraResources)
//   helper-app/vendor/transformers/ -> inside the helper app, served at /vendor/
//
// Run before packaging: npm run models:fetch
//
// The bundled model is what makes the free local engine work with no internet on
// a church's Wi-Fi. Models that are not bundled (Moonshine Tiny today) are still
// downloaded from the model hub on demand, from the helper or the dock.
//
// Options, as environment variables:
//   BSP_MODEL_ID             model to bundle     (default moonshine-base-ONNX)
//   BSP_ONNX_DTYPE           variant to keep     (default q4, the one the engine asks for)
//   BSP_ALL_VARIANTS=1       keep every .onnx variant of the model
//   BSP_TRANSFORMERS_VERSION speech library version (default 3.8.1)
//
// Needs Node 18 or newer for global fetch.

const fs = require('fs');
const path = require('path');

const MODEL_ID = process.env.BSP_MODEL_ID || 'onnx-community/moonshine-base-ONNX';
const ONNX_DTYPE = process.env.BSP_ONNX_DTYPE || 'q4';
const LIB_PACKAGE = '@huggingface/transformers';
const LIB_VERSION = process.env.BSP_TRANSFORMERS_VERSION || '3.8.1';
const KEEP_ALL_VARIANTS = process.env.BSP_ALL_VARIANTS === '1';

const repoRoot = path.resolve(__dirname, '..');
const modelRoot = path.join(repoRoot, 'models');
const vendorRoot = path.join(repoRoot, 'helper-app', 'vendor', 'transformers');

function log(message) {
  console.log('[models] ' + message);
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
  return response.json();
}

async function downloadTo(url, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(destination, bytes);
  log(`${path.relative(repoRoot, destination)} (${(bytes.length / 1048576).toFixed(1)} MB)`);
}

// One model repo holds several precision variants; only the one the engine asks
// for is bundled, so the installer does not grow by a gigabyte.
function pickModelFiles(names) {
  const wanted = names.filter((name) => {
    if (!name || name === '.gitattributes' || name.endsWith('.md')) return false;
    if (!name.endsWith('.onnx')) return true;
    if (KEEP_ALL_VARIANTS) return true;
    return name.includes(ONNX_DTYPE);
  });
  const hasOnnx = wanted.some((name) => name.endsWith('.onnx'));
  if (hasOnnx) return wanted;
  // No file matched the dtype name: bundle every variant rather than a model that
  // cannot load, and say so loudly.
  log(`no .onnx file matched "${ONNX_DTYPE}" — bundling every variant`);
  return names.filter((name) => name && name !== '.gitattributes' && !name.endsWith('.md'));
}

async function fetchModel() {
  log(`model: ${MODEL_ID}`);
  const info = await fetchJson(`https://huggingface.co/api/models/${MODEL_ID}`);
  const names = (info && Array.isArray(info.siblings) ? info.siblings : [])
    .map((entry) => String((entry && entry.rfilename) || ''))
    .filter(Boolean);
  if (!names.length) throw new Error(`no files listed for ${MODEL_ID}`);

  const files = pickModelFiles(names);
  log(`${files.length} of ${names.length} files selected`);
  for (const name of files) {
    const url = `https://huggingface.co/${MODEL_ID}/resolve/main/${name.split('/').map(encodeURIComponent).join('/')}`;
    await downloadTo(url, path.join(modelRoot, MODEL_ID, name));
  }
}

// The helper page runs on file://, where an ES module cannot be imported, so the
// library is served from the helper's own localhost instead of a CDN.
async function fetchLibrary() {
  log(`library: ${LIB_PACKAGE}@${LIB_VERSION}`);
  const tree = await fetchJson(
    `https://data.jsdelivr.com/v1/packages/npm/${encodeURIComponent(LIB_PACKAGE)}@${LIB_VERSION}`
  );

  const flatten = (entries, prefix) => {
    const out = [];
    (Array.isArray(entries) ? entries : []).forEach((entry) => {
      const name = String((entry && entry.name) || '');
      if (!name) return;
      const full = prefix ? `${prefix}/${name}` : name;
      if (Array.isArray(entry.files)) out.push(...flatten(entry.files, full));
      else out.push(full);
    });
    return out;
  };

  const distFiles = flatten(tree && tree.files, '').filter(
    (name) => name.startsWith('dist/') && !name.endsWith('.map')
  );
  if (!distFiles.length) throw new Error('no dist files listed for the speech library');
  log(`library files: ${distFiles.length}`);

  for (const name of distFiles) {
    const url = `https://cdn.jsdelivr.net/npm/${LIB_PACKAGE}@${LIB_VERSION}/${name}`;
    const destination = path.join(vendorRoot, name.replace(/^dist\//, ''));
    await downloadTo(url, destination);
  }
}

async function main() {
  if (typeof fetch !== 'function') {
    throw new Error('Node 18 or newer is required (global fetch is missing)');
  }
  await fetchModel();
  await fetchLibrary();
  log(`done: ${path.relative(repoRoot, modelRoot)} and ${path.relative(repoRoot, vendorRoot)}`);
  log('package the helper with: npm run helper:dist:mac / helper:dist:win / helper:dist:linux');
}

main().catch((error) => {
  console.error('[models] failed:', error && error.message ? error.message : error);
  process.exitCode = 1;
});
