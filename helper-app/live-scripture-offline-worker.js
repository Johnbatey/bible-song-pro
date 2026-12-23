// The catalogue arrives in the 'configure' message from engine-local.js, which
// reads helper-app/local-models.js. One list for the picker, the engine and this
// worker, so the ids offered are the ids that can load.
let models = [];
let defaultModelId = '';
let biblePrompt = '';

// The families transformers.js can load. Parakeet is a NeMo transducer that runs
// through sherpa-onnx in the helper's main process, so it is filtered out here
// even if a caller sends it: this worker would download 640 MB and then fail at
// the architecture lookup.
const TRANSFORMER_FAMILIES = ['moonshine', 'whisper'];

const CDN_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
const IDLE_DISPOSE_TIME = 5 * 60 * 1000;

// Filled by the helper page: the bundled library and model are served from the
// helper's own localhost, because a file:// page cannot import a local module
// and could not reach the bundled files otherwise.
let backend = { libraryUrl: '', wasmPathUrl: '', localModelPath: '' };

let transformersModule = null;
let transcriber = null;
let currentModelId = null;
let idleDisposeTimer = 0;

function configureModels(list, prompt) {
  models = (Array.isArray(list) ? list : []).filter((model) => model && model.id
    && TRANSFORMER_FAMILIES.includes(model.family));
  const bundled = models.find((model) => model.bundled);
  defaultModelId = bundled ? bundled.id : (models[0] ? models[0].id : '');
  if (typeof prompt === 'string') biblePrompt = prompt;
}

function findModel(modelId) {
  const value = String(modelId || '').trim();
  if (!value) return null;
  return models.find((model) => model.key === value || model.id === value) || null;
}

/**
 * What each family takes. Whisper was trained on 30-second windows, so longer
 * audio is stitched with a chunk and a stride, and a multilingual checkpoint
 * can be told a language and a task. An English-only Whisper throws when it is
 * handed either, which the catalogue's `multilingual` flag settles. Moonshine
 * handles variable-length audio natively and throws when handed Whisper's
 * generation arguments, so it gets the audio alone.
 */
function generationOptions(model, language) {
  if (!model || model.family !== 'whisper') return {};
  const options = {
    chunk_length_s: 30,
    stride_length_s: 4
  };
  if (biblePrompt) options.initial_prompt = biblePrompt;
  if (model.multilingual) {
    const lang = String(language || '').trim().toLowerCase();
    // 'auto' is the absence of a language, not one: passing the string would
    // send the decoder looking for a language called "auto" and throw.
    if (lang && lang !== 'auto') options.language = lang;
    options.task = 'transcribe';
  }
  return options;
}

function clearIdleDisposeTimer() {
  if (!idleDisposeTimer) return;
  clearTimeout(idleDisposeTimer);
  idleDisposeTimer = 0;
}

function startIdleDisposeTimer() {
  clearIdleDisposeTimer();
  idleDisposeTimer = setTimeout(() => {
    dispose().catch((error) => console.error('[LiveScriptureWorker] Idle dispose failed:', error));
  }, IDLE_DISPOSE_TIME);
}

async function dispose() {
  clearIdleDisposeTimer();
  if (transcriber && typeof transcriber.dispose === 'function') {
    try {
      await transcriber.dispose();
    } catch (error) {
      console.warn('[LiveScriptureWorker] Transcriber dispose failed:', error);
    }
  }
  transcriber = null;
  currentModelId = null;
  transformersModule = null;
  postMessage({ type: 'disposed' });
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
  throw lastError || new Error('Failed to load the speech library');
}

function applyEnv(env) {
  // Bundled files are served locally; anything that is not bundled still
  // downloads from the model hub, which is what keeps other models available.
  env.allowLocalModels = !!backend.localModelPath;
  env.allowRemoteModels = true;
  env.useBrowserCache = true;
  if (backend.localModelPath) env.localModelPath = backend.localModelPath;
  if (backend.wasmPathUrl) {
    try { env.backends.onnx.wasm.wasmPaths = backend.wasmPathUrl; } catch (_) {}
  }
}

async function loadModel(modelId, messageId) {
  const requested = String(modelId || '').trim();
  const model = requested ? findModel(requested) : findModel(defaultModelId);
  if (!model) {
    postMessage({
      type: 'error',
      id: messageId,
      payload: { message: requested ? `Unknown local model: ${requested}` : 'No local speech models are configured' }
    });
    return false;
  }
  const nextModelId = model.id;
  if (transcriber && currentModelId === nextModelId) {
    clearIdleDisposeTimer();
    postMessage({ type: 'model-loaded', id: messageId, payload: { success: true, cached: true, modelId: nextModelId } });
    return true;
  }
  if (transcriber && currentModelId !== nextModelId) {
    await dispose();
  }
  try {
    postMessage({
      type: 'model-progress',
      id: messageId,
      payload: { status: 'downloading', progress: 0, file: 'Initializing...' }
    });
    const { pipeline, env } = await ensureTransformers();
    applyEnv(env);
    transcriber = await pipeline('automatic-speech-recognition', nextModelId, {
      dtype: model.dtype || 'q8',
      progress_callback(progress) {
        if (progress.status === 'progress') {
          postMessage({
            type: 'model-progress',
            id: messageId,
            payload: {
              status: 'downloading',
              progress: Math.round(progress.progress || 0),
              file: progress.file || 'Downloading model files...'
            }
          });
          return;
        }
        if (progress.status === 'done') {
          postMessage({
            type: 'model-progress',
            id: messageId,
            payload: { status: 'loading', progress: 100, file: 'Initializing model...' }
          });
          return;
        }
        if (progress.status === 'initiate') {
          postMessage({
            type: 'model-progress',
            id: messageId,
            payload: { status: 'downloading', progress: 0, file: progress.file || 'Preparing download...' }
          });
        }
      }
    });
    currentModelId = nextModelId;
    postMessage({ type: 'model-loaded', id: messageId, payload: { success: true, modelId: nextModelId } });
    return true;
  } catch (error) {
    postMessage({
      type: 'error',
      id: messageId,
      payload: { message: error && error.message ? error.message : 'Failed to load model' }
    });
    return false;
  }
}

async function transcribeAudio(audioBuffer, modelId, language, isFinal, messageId) {
  const ready = await loadModel(modelId, undefined);
  if (!ready || !transcriber) {
    postMessage({ type: 'error', id: messageId, payload: { message: 'Model not loaded' } });
    return;
  }
  const model = findModel(modelId) || findModel(currentModelId);
  const options = generationOptions(model, language);
  try {
    const audioData = audioBuffer instanceof Float32Array ? audioBuffer : new Float32Array(audioBuffer);
    let result;
    let notice = '';
    try {
      result = await transcriber(audioData, options);
    } catch (optionError) {
      // The bare retry is the safety net: a model that rejects one of the
      // options above must still answer with a transcript rather than a
      // failure the operator reads as the microphone having died.
      if (!Object.keys(options).length) throw optionError;
      notice = `Retried without generation options: ${optionError && optionError.message ? optionError.message : optionError}`;
      result = await transcriber(audioData);
    }
    postMessage({
      type: 'transcription',
      id: messageId,
      payload: {
        text: String(result?.text || '').trim(),
        is_final: !!isFinal,
        modelId: model ? model.id : '',
        notice
      }
    });
    startIdleDisposeTimer();
  } catch (error) {
    postMessage({
      type: 'error',
      id: messageId,
      payload: { message: error && error.message ? error.message : 'Transcription failed' }
    });
  }
}

self.onmessage = async (event) => {
  const { type, id, payload } = event.data || {};
  switch (type) {
    case 'configure':
      backend = Object.assign({}, backend, payload && typeof payload === 'object' ? payload : {});
      if (payload && Array.isArray(payload.models)) configureModels(payload.models, payload.biblePrompt);
      break;
    case 'load-model':
      await loadModel(payload?.modelId, id);
      break;
    case 'transcribe':
      if (!payload?.audioBuffer) {
        postMessage({ type: 'error', id, payload: { message: 'No audio data provided' } });
        return;
      }
      await transcribeAudio(payload.audioBuffer, payload.modelId, payload.language, payload.isFinal, id);
      break;
    case 'dispose':
      await dispose();
      break;
    default:
      postMessage({ type: 'error', id, payload: { message: `Unknown worker message: ${String(type || 'unknown')}` } });
      break;
  }
};
