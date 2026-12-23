// Sentence embeddings for the Live Scripture matcher.
//
// BM25 counts words. A preacher who says "the Lord is my shepherd, I shall not
// want" is matched well; one who says "God watches over me like a shepherd
// cares for his sheep" shares almost no stems with Psalm 23 and BM25 has
// nothing to count. Both sentences land near each other in vector space even
// with no word in common, which is what this worker supplies.
//
// Ported from Studio's verse-hybrid-service.cjs: the same model, the same 384
// dimensions, the same mean pooling and L2 normalisation. It runs here rather
// than in the panel because the panel is a browser page with no ONNX runtime,
// and the helper already loads transformers.js for the recogniser.
//
// Two jobs, both driven by the helper page:
//   embed      — one short text (a transcript window) to a query vector
//   buildChunk — a batch of verse texts to vectors, for the matrix the panel
//                reranks with. Chunked so the page can checkpoint each one.

const CDN_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
const DIM = 384;
const BATCH = 16;

let backend = { libraryUrl: '', wasmPathUrl: '', localModelPath: '' };
let transformersModule = null;
let extractor = null;
let extractorPromise = null;

function applyEnv(env) {
  env.allowLocalModels = !!backend.localModelPath;
  env.allowRemoteModels = true;
  env.useBrowserCache = true;
  if (backend.localModelPath) env.localModelPath = backend.localModelPath;
  if (backend.wasmPathUrl) env.backends.onnx.wasm.wasmPaths = backend.wasmPathUrl;
}

async function ensureTransformers() {
  if (transformersModule) return transformersModule;
  const sources = [];
  if (backend.libraryUrl) sources.push(backend.libraryUrl);
  sources.push(CDN_URL);
  let lastError = null;
  for (const source of sources) {
    try {
      transformersModule = await import(/* @vite-ignore */ source);
      return transformersModule;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Failed to load the embedding library');
}

async function ensureExtractor() {
  if (extractor) return extractor;
  if (extractorPromise) return extractorPromise;
  extractorPromise = (async () => {
    const lib = await ensureTransformers();
    applyEnv(lib.env);
    extractor = await lib.pipeline('feature-extraction', MODEL_ID, { dtype: 'q8' });
    return extractor;
  })();
  try {
    return await extractorPromise;
  } finally {
    if (extractor) extractorPromise = null;
  }
}

/** Mean-pooled, L2-normalised vectors for a batch of texts. */
async function embedTexts(texts) {
  const pipe = await ensureExtractor();
  const output = await pipe(texts, { pooling: 'mean', normalize: true });
  const out = new Float32Array(texts.length * DIM);
  out.set(output.data.subarray(0, texts.length * DIM));
  return out;
}

self.onmessage = async (event) => {
  const message = event.data || {};
  const id = message.id;
  try {
    if (message.type === 'configure') {
      backend = Object.assign({ libraryUrl: '', wasmPathUrl: '', localModelPath: '' }, message.backend || {});
      self.postMessage({ type: 'configured', id, model: MODEL_ID, dim: DIM });
      return;
    }
    if (message.type === 'embed') {
      const texts = Array.isArray(message.texts) ? message.texts.map((t) => String(t || '')) : [];
      if (!texts.length) {
        self.postMessage({ type: 'embedded', id, dim: DIM, count: 0, buffer: new ArrayBuffer(0) });
        return;
      }
      const vectors = await embedTexts(texts);
      const buffer = vectors.buffer.slice(vectors.byteOffset, vectors.byteOffset + vectors.byteLength);
      self.postMessage({ type: 'embedded', id, dim: DIM, count: texts.length, buffer }, [buffer]);
      return;
    }
    if (message.type === 'buildChunk') {
      const texts = Array.isArray(message.texts) ? message.texts.map((t) => String(t || '')) : [];
      const buffers = [];
      for (let i = 0; i < texts.length; i += BATCH) {
        const vectors = await embedTexts(texts.slice(i, i + BATCH));
        buffers.push(vectors);
        self.postMessage({ type: 'chunkProgress', id, done: Math.min(texts.length, i + BATCH), total: texts.length });
      }
      const total = buffers.reduce((sum, b) => sum + b.length, 0);
      const merged = new Float32Array(total);
      let offset = 0;
      buffers.forEach((b) => { merged.set(b, offset); offset += b.length; });
      const buffer = merged.buffer.slice(merged.byteOffset, merged.byteOffset + merged.byteLength);
      self.postMessage({ type: 'chunkBuilt', id, dim: DIM, count: texts.length, buffer }, [buffer]);
      return;
    }
    self.postMessage({ type: 'error', id, message: `Unknown message type: ${message.type}` });
  } catch (error) {
    self.postMessage({ type: 'error', id, message: error && error.message ? error.message : String(error) });
  }
};
