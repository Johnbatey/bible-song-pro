// Local AI engine — Moonshine ONNX speech-recognition via
// @huggingface/transformers running in live-scripture-offline-worker.js.
// Audio pipeline ported from BSP v128 live-scripture-tools.js.
(function (root) {
  'use strict';

  // What the helper can run. helper-app/local-models.js owns the list, and the
  // worker loads and calls exactly what is sent to it from here, so the models
  // in the picker and the models the worker knows cannot drift apart.
  const CATALOGUE = Array.isArray(root.BSP_LOCAL_MODEL_CATALOGUE) ? root.BSP_LOCAL_MODEL_CATALOGUE : [];
  const LOCAL_MODELS = CATALOGUE.map((model) => ({
    key:         model.key,
    id:          model.id,
    label:       model.label,
    size:        model.size,
    bundled:     !!model.bundled,
    family:      model.family,
    dtype:       model.dtype,
    multilingual: !!model.multilingual,
    licence:     model.licence || '',
    languages:   model.languages || '',
    attribution: model.attribution || '',
    note:        model.note || ''
  }));
  // Moonshine Base ships inside the installer, so the free local engine works
  // with no internet; every other model is downloaded from the model hub when
  // the operator asks for it.
  const BUNDLED_MODEL = ((CATALOGUE.find((model) => model.bundled)) || {}).id || '';
  const DEFAULT_MODEL = BUNDLED_MODEL; // Recommended, and works offline

  // Parakeet is the one model that does not run in the worker: it is a native
  // addon in the helper's main process, reached through preload's bridge. The
  // catalogue still lists it, so the picker offers it before it is downloaded,
  // and the worker is never handed it.
  const PARAKEET_FAMILY = 'parakeet';
  const TRANSFORMER_MODELS = LOCAL_MODELS.filter((model) => model.family !== PARAKEET_FAMILY);

  function _modelFor(modelId) {
    const wanted = String(modelId || '').trim();
    if (!wanted) return null;
    return LOCAL_MODELS.find((model) => model.key === wanted || model.id === wanted) || null;
  }

  function _isParakeet(modelId) {
    const model = _modelFor(modelId);
    return !!model && model.family === PARAKEET_FAMILY;
  }

  function _parakeetBridge() {
    const bridge = root.HelperBridge;
    return bridge && typeof bridge.parakeetWarmup === 'function' ? bridge : null;
  }

  /* The sentence the window prints when a pick could not run. It names the
     pick, the reason and the model that is answering instead, because a pick
     that silently became a different model is worse than a refusal. */
  function fallbackNotice(chosenLabel, usedLabel, reason) {
    return `${chosenLabel} could not run (${reason}). Using ${usedLabel} instead.`;
  }

  // Where the bundled library and model are served from; the helper page sets
  // this once it has read the helper's local server info.
  let _backend = {
    libraryUrl: '',
    wasmPathUrl: '',
    localModelPath: '',
    models: TRANSFORMER_MODELS,
    biblePrompt: root.BSPLocalModelCatalog ? root.BSPLocalModelCatalog.biblePrompt : ''
  };

  // Audio processing constants (from BSP v128 live-scripture-tools.js)
  const PROCESSING_DELAY_MS         = 300;
  const MIN_AUDIO_SAMPLES           = 8000;
  const INTERIM_TARGET_SAMPLES      = 16000;
  /* How much audio a final covers: six seconds at 16 kHz.
   *
   * It was three seconds, and three seconds only reaches back to the last
   * clause. A reference said mid-sentence — "and then in Galatians five twenty
   * two we read about the fruit of the Spirit" — had its first half thrown away
   * before any model saw it, so the verse was never found. Measured over nine
   * spoken references through all six local models: three seconds resolved 33
   * of 54, six seconds 42, ten seconds 43. The mid-sentence case alone went
   * from 0 of 6 models to 6 of 6 at six seconds and stayed there at ten.
   *
   * Ten seconds buys exactly one more clip — Moonshine Tiny on a paused
   * utterance, where that model hallucinates at six and resolves at three and
   * ten, so it is model instability rather than the window — and costs another
   * half second on the mean. Six is where the curve turns: +0.4 s mean and
   * +2.7 s worst across the six models, and on the default model +0.8 s mean
   * (1.7 s to 2.5 s) and +1.2 s worst (3.1 s to 4.3 s).
   *
   * This is a live audio path change. If finals feel late in a service, this
   * constant is the first thing to put back. */
  const FINAL_TARGET_SAMPLES        = 96000;
  const MAX_AUDIO_CHUNKS            = 120;
  function buildMicUnavailableMessage() {
    const host = typeof location !== 'undefined' ? String(location.hostname || '') : '';
    const protocol = typeof location !== 'undefined' ? String(location.protocol || '') : '';
    const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (protocol !== 'https:' && !isLocalHost) {
      return 'Microphone capture unavailable on this browser context. Use HTTPS (or localhost) on mobile, then allow microphone permission.';
    }
    return 'Microphone capture unavailable. Check browser microphone permission and reload.';
  }

  async function openMicStream(deviceId) {
    const baseAudio = {
      channelCount: 1,
      sampleRate: 16000,
      noiseSuppression: true,
      echoCancellation: true,
      autoGainControl: true
    };
    const attempts = [];
    if (deviceId) {
      attempts.push({ audio: Object.assign({ deviceId: { exact: deviceId } }, baseAudio) });
      attempts.push({ audio: Object.assign({ deviceId: { ideal: deviceId } }, baseAudio) });
    }
    attempts.push({ audio: baseAudio });
    attempts.push({ audio: true });

    let lastErr = null;
    for (const constraints of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error(buildMicUnavailableMessage());
  }
  const NO_VOICE_CONTEXT_CHUNKS     = 3;
  const FINALIZE_SILENCE_CHUNKS     = 4;
  const INTERIM_OVERLAP_CHUNKS      = 12;
  const FINAL_OVERLAP_CHUNKS        = 8;
  const VOICE_ACTIVITY_THRESHOLD    = 0.006;
  /* One final window in chunks (2048 samples each), and the most audio that
     can wait in the backlog before the oldest is dropped. The cap is a little
     over the 60 s transcribe timeout, so a model that answers slowly still
     finds the phrase that arrived while it was working. */
  const FINAL_WINDOW_CHUNKS         = Math.ceil(FINAL_TARGET_SAMPLES / 2048);
  const MAX_BACKLOG_CHUNKS          = 480;

  // ---------------------------------------------------------------------------
  // Shared worker singleton — keeps the model in memory across Start/Stop
  // cycles. The worker's own idle-dispose timer (5 min) handles cleanup.
  // ---------------------------------------------------------------------------
  let _worker          = null;
  let _msgId           = 0;
  let _pending         = new Map();
  let _loadedModelId   = '';
  let _activeModelId   = '';   // the model that actually answers, after any fallback
  let _fallback        = null; // { chosen, used, reason } when a pick could not run
  let _modelState      = 'idle'; // idle | downloading | loading | ready | error
  let _lastMessage     = '';
  let _lastLevel       = '';   // 'warning' when the model that answered is not the one picked

  // Set of { fn } callbacks subscribed to model-state updates.
  const _stateListeners = new Set();

  function _notifyState(state, progress, message, level) {
    _modelState = String(state || 'idle');
    _lastMessage = String(message || '');
    _lastLevel = String(level || '');
    const obj = { state: _modelState, progress: Number(progress || 0), message: _lastMessage, level: _lastLevel };
    _stateListeners.forEach((fn) => { try { fn(obj); } catch (_) {} });
  }

  function _getWorker() {
    if (_worker) return _worker;
    const workerUrl = new URL('./live-scripture-offline-worker.js', window.location.href).href;
    const w = new Worker(workerUrl);
    w.onmessage = (ev) => _handleMessage(ev.data);
    w.onerror   = (ev) => {
      const msg = (ev && ev.message) ? ev.message : 'Worker error';
      _loadedModelId = '';
      _notifyState('error', 0, msg);
      _pending.forEach(({ reject, timeoutId }) => { clearTimeout(timeoutId); try { reject(new Error(msg)); } catch (_) {} });
      _pending.clear();
      _worker = null;
    };
    _worker = w;
    try { w.postMessage({ type: 'configure', payload: _backend }); } catch (_) {}
    return w;
  }

  function _handleMessage(msg) {
    const { type, id, payload } = msg || {};
    const p = id ? _pending.get(id) : null;

    if (type === 'model-progress') {
      const status   = String(payload && payload.status ? payload.status : 'downloading');
      const progress = Number((payload && payload.progress) ? payload.progress : 0);
      const file     = String((payload && payload.file)     ? payload.file     : '');
      _notifyState(status === 'loading' ? 'loading' : 'downloading', progress, file || (status === 'loading' ? 'Initializing model…' : 'Downloading model files…'));
      return;
    }

    if (type === 'model-loaded') {
      if (payload && payload.success) {
        _loadedModelId = String((payload && payload.modelId) ? payload.modelId : '');
        _activeModelId = _loadedModelId;
        /* The status names the recogniser that is open, not just "ready": an
           operator who picked one model and got another has to be able to see
           it without reading a log. */
        const label = (_modelFor(_loadedModelId) || {}).label || 'Model';
        _notifyState('ready', 100, `${label} ready`);
      }
      if (p) { _pending.delete(id); clearTimeout(p.timeoutId); p.resolve(payload); }
      return;
    }

    if (type === 'transcription') {
      if (p) { _pending.delete(id); clearTimeout(p.timeoutId); p.resolve(payload); }
      return;
    }

    if (type === 'error') {
      const msg = String((payload && payload.message) ? payload.message : 'Worker error');
      if (p) { _pending.delete(id); clearTimeout(p.timeoutId); p.reject(new Error(msg)); }
      else if (_modelState !== 'ready') _notifyState('error', 0, msg);
      return;
    }

    if (type === 'disposed') {
      _worker        = null;
      _loadedModelId = '';
      _notifyState('idle', 0, '');
    }
    if (p) { _pending.delete(id); clearTimeout(p.timeoutId); p.resolve(payload); }
  }

  function _send(type, payload) {
    const worker = _getWorker();
    const id     = ++_msgId;
    return new Promise((resolve, reject) => {
      const ms        = type === 'load-model' ? 300000 : 60000;
      const timeoutId = setTimeout(() => { _pending.delete(id); reject(new Error('Worker timeout: ' + type)); }, ms);
      _pending.set(id, { resolve, reject, timeoutId });
      worker.postMessage({ type, id, payload });
    });
  }

  async function _ensureTransformer(modelId) {
    const target = modelId || DEFAULT_MODEL;
    if (_loadedModelId === target && _modelState === 'ready') {
      _activeModelId = target;
      return;
    }
    _notifyState('downloading', 0, 'Starting model download…');
    await _send('load-model', { modelId: target });
    _activeModelId = target;
  }

  /* Parakeet opens in the helper's main process, so this is one bridge call and
     the answer says which recogniser is open. */
  async function _ensureParakeet(model) {
    if (_loadedModelId === model.id && _modelState === 'ready') return { ok: true };
    const bridge = _parakeetBridge();
    if (!bridge) return { ok: false, error: 'this window has no bridge to the helper app' };
    _notifyState('loading', 0, `Opening ${model.label}…`);
    try {
      const result = await bridge.parakeetWarmup();
      if (result && result.ok) {
        _loadedModelId = model.id;
        _activeModelId = model.id;
        _fallback = null;
        _notifyState('ready', 100, `${model.label} ready`);
        return { ok: true };
      }
      const status = (result && result.status) || {};
      return { ok: false, error: (result && result.error) || status.lastError || 'it did not open' };
    } catch (err) {
      return { ok: false, error: (err && err.message) || 'the helper did not answer' };
    }
  }

  /**
   * Loads the chosen model, or — when it is Parakeet and it cannot run — loads
   * the bundled transformer instead and says so in the status. `allowFallback`
   * is false for the Download button, where the operator asked for this one
   * model and a silent substitution would be a lie.
   */
  async function _ensureModel(modelId, options) {
    const allowFallback = !options || options.allowFallback !== false;
    const target = modelId || DEFAULT_MODEL;
    const model = _modelFor(target);
    if (model && model.family === PARAKEET_FAMILY) {
      const outcome = await _ensureParakeet(model);
      if (outcome.ok) return;
      if (!allowFallback) throw new Error(outcome.error);
      const used = _modelFor(DEFAULT_MODEL) || { label: 'the bundled model', id: DEFAULT_MODEL };
      _fallback = { chosen: model.label, chosenId: model.id, used: used.label, usedId: used.id, reason: outcome.error };
      try {
        await _ensureTransformer(DEFAULT_MODEL);
      } catch (err) {
        /* Both failed. Say both, rather than the second one only. */
        const both = `${outcome.error}; ${used.label} could not load either (${err.message})`;
        _notifyState('error', 0, fallbackNotice(model.label, used.label, both));
        throw new Error(both);
      }
      /* Ready, but not with what was asked for: the level is what stops the
         window painting this as a success. */
      _notifyState('ready', 100, fallbackNotice(model.label, used.label, outcome.error), 'warning');
      return;
    }
    await _ensureTransformer(target);
  }

  /* One window of audio to the engine that is actually open. Parakeet takes a
     float32 buffer at its own rate; the worker takes the buffer and the model
     id and decides the call from the family. */
  async function _transcribeWindow(buffer, modelId, language, isFinal) {
    if (_isParakeet(_activeModelId)) {
      const bridge = _parakeetBridge();
      if (!bridge) throw new Error('Parakeet runs in the helper app, and this window has no bridge to it');
      const result = await bridge.parakeetTranscribe({ audioData: new Float32Array(buffer), sampleRate: 16000 });
      if (!result || !result.ok) throw new Error((result && result.error) || 'Parakeet did not answer');
      return { text: result.text, is_final: !!isFinal, modelId: result.modelId, engine: 'parakeet' };
    }
    return _send('transcribe', { audioBuffer: buffer, modelId, language, isFinal });
  }

  /* The 466 MB fetch, run by the main process. Progress arrives as bytes, so
     the bar moves while it runs and the same button cancels it. */
  async function _downloadParakeet(modelId) {
    const model = _modelFor(modelId);
    const bridge = _parakeetBridge();
    if (!bridge) throw new Error('Parakeet downloads through the helper app, and this window has no bridge to it');
    const total = Number(model && model.approxMB ? model.approxMB : 466) * 1048576;
    const unsubscribe = typeof bridge.onParakeetProgress === 'function'
      ? bridge.onParakeetProgress((progress) => {
        const received = Number(progress && progress.received) || 0;
        const bytes = Number(progress && progress.total) || total;
        const percent = bytes ? Math.min(99, Math.round((received / bytes) * 100)) : 0;
        if (progress && progress.phase === 'unpacking') _notifyState('loading', 100, 'Unpacking Parakeet…');
        else if (progress && progress.phase === 'checking') _notifyState('downloading', 0, 'Checking free space…');
        else if (progress && progress.phase === 'downloading') {
          _notifyState('downloading', percent, `Downloading Parakeet… ${Math.round(received / 1048576)} of ${Math.round(bytes / 1048576)} MB`);
        }
      })
      : () => {};
    _notifyState('downloading', 0, 'Checking free space…');
    try {
      const result = await bridge.parakeetDownload();
      if (!result || !result.ok) throw new Error((result && result.error) || 'the download did not finish');
      _loadedModelId = '';
      await _ensureParakeet(model);
    } finally {
      unsubscribe();
    }
  }

  // ---------------------------------------------------------------------------
  // Voice activity helpers (from v128)
  // ---------------------------------------------------------------------------
  function _hasVoice(chunk) {
    if (!(chunk instanceof Float32Array) || !chunk.length) return false;
    let sum = 0;
    for (let i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i];
    return Math.sqrt(sum / chunk.length) > VOICE_ACTIVITY_THRESHOLD;
  }

  function _trailingSilent(chunks) {
    let n = 0;
    for (let i = chunks.length - 1; i >= 0; i--) {
      if (_hasVoice(chunks[i])) break;
      n++;
    }
    return n;
  }

  /* How much of the buffer to keep after a transcription: the audio that
     arrived while the model was working, plus the overlap tail of the window
     that was transcribed. Slicing to the overlap when the window was built
     threw away the next phrase whenever a slow model took longer to answer
     than the buffer held: Whisper Tiny (English) lost "Hebrews eleven one"
     after the pause and never transcribed it. The arrived audio is kept whole
     so the next window can start at its oldest chunk, bounded by the backlog
     cap so a model slower than real time cannot grow the buffer without end. */
  function _keepAfterFinal(bufferLength, windowChunkCount, overlap, maxBacklog) {
    const arrived = Math.max(0, bufferLength - windowChunkCount);
    return Math.min(bufferLength, Math.min(arrived, maxBacklog) + overlap);
  }

  /* The last `targetLength` samples of the buffer, or — for a backlog, where
     the audio that arrived during a slow transcription is older than one
     window — the first `targetLength` samples, so it is transcribed in order
     rather than dropped. */
  function _buildWindow(chunks, targetLength, fromStart) {
    const total = chunks.reduce((n, c) => n + (c ? c.length : 0), 0);
    if (!total) return { output: new Float32Array(0), totalLength: 0 };
    const outLen = Math.min(total, Math.max(1, targetLength));
    const out    = new Float32Array(outLen);
    if (fromStart) {
      let wo = 0;
      for (let i = 0; i < chunks.length && wo < outLen; i++) {
        const c = chunks[i];
        if (!c || !c.length) continue;
        const take = Math.min(c.length, outLen - wo);
        out.set(c.subarray(0, take), wo);
        wo += take;
      }
      return { output: out, totalLength: total };
    }
    let wo = outLen;
    for (let i = chunks.length - 1; i >= 0 && wo > 0; i--) {
      const c = chunks[i];
      if (!c || !c.length) continue;
      const take = Math.min(c.length, wo);
      wo -= take;
      out.set(c.subarray(c.length - take), wo);
    }
    return { output: out, totalLength: total };
  }

  function _isUsefulTranscript(text) {
    const t = String(text || '').trim();
    if (!t) return false;
    const compact = t.replace(/[^A-Za-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!compact || compact.length < 3) return false;
    const parts = compact.split(' ');
    if (parts.length === 1 && compact.length < 4) return false;
    return /[A-Za-z0-9]/.test(compact);
  }

  // ---------------------------------------------------------------------------
  // LocalEngine
  // ---------------------------------------------------------------------------
  class LocalEngine {
    constructor({ modelId, deviceId, language, onTranscript, onStatus, onModelState, audioSettings }) {
      this.modelId       = modelId || DEFAULT_MODEL;
      this.deviceId      = deviceId || null;
      this._audioSettings = audioSettings || (root.BSPAudioChain ? root.BSPAudioChain.DEFAULTS : null);
      this._audioChain    = null;
      /* The sermon's language, threaded to the worker. Only a multilingual
         model uses it; the English-only ones ignore it, which is why the
         default stays 'en' rather than 'auto'. */
      this.language      = String(language || 'en').trim().toLowerCase() || 'en';
      this.onTranscript  = onTranscript;
      this.onStatus      = onStatus;
      this._onModelState = typeof onModelState === 'function' ? onModelState : null;

      this._running        = false;
      this._audioContext   = null;
      this._stream         = null;
      this._processorNode  = null;
      this._muteNode       = null;
      this._audioChunks    = [];
      this._pendingChunks  = 0;
      this._processingTimer = 0;
      this._transcribing   = false;
      this._stateHandler   = null;
    }

    get name() { return 'local'; }

    // Called by the Download button — loads model without starting audio.
    async downloadModel() {
      const handler = (obj) => { if (this._onModelState) this._onModelState(obj); };
      _stateListeners.add(handler);
      this._stateHandler = handler;
      try {
        if (_isParakeet(this.modelId)) {
          await _downloadParakeet(this.modelId);
          return;
        }
        await _ensureModel(this.modelId, { allowFallback: false });
      } catch (err) {
        throw err;
      }
    }

    async start() {
      if (this._running) return;
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        throw new Error(buildMicUnavailableMessage());
      }

      // Register state listener before model load so progress is visible.
      const handler = (obj) => { if (this._onModelState) this._onModelState(obj); };
      _stateListeners.add(handler);
      this._stateHandler = handler;

      try {
        this.onStatus({ running: false, engine: 'local', message: 'Loading local AI model…' });
        await _ensureModel(this.modelId);

        this.onStatus({ running: false, engine: 'local', message: 'Requesting microphone…' });
        this._stream = await openMicStream(this.deviceId);

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (typeof AudioCtx !== 'function') throw new Error('AudioContext is not available');
        const ctx = new AudioCtx({ sampleRate: 16000 });
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') await ctx.resume();

        const sourceNode    = ctx.createMediaStreamSource(this._stream);
        const processorNode = ctx.createScriptProcessor(2048, 1, 1);
        const muteNode      = ctx.createGain();
        muteNode.gain.value = 0;
        const chain = root.BSPAudioChain ? root.BSPAudioChain.create(ctx, this._audioSettings) : null;

        this._audioContext  = ctx;
        this._processorNode = processorNode;
        this._muteNode      = muteNode;
        this._audioChain    = chain;
        this._audioChunks   = [];
        this._pendingChunks = 0;

        processorNode.onaudioprocess = (ev) => {
          if (!this._running) return;
          const data = ev && ev.inputBuffer && ev.inputBuffer.getChannelData(0);
          if (!data || !data.length) return;
          this._audioChunks.push(new Float32Array(data));
          /* While a transcription is in flight the buffer is the backlog: it
             must not be trimmed, or the phrase that arrived during the wait is
             lost before the next window can read it. */
          if (!this._transcribing && this._audioChunks.length > MAX_AUDIO_CHUNKS) {
            this._audioChunks = this._audioChunks.slice(-Math.floor(MAX_AUDIO_CHUNKS / 2));
          }
        };

        if (chain) {
          sourceNode.connect(chain.inputGain);
          chain.output.connect(processorNode);
        } else {
          sourceNode.connect(processorNode);
        }
        processorNode.connect(muteNode);
        muteNode.connect(ctx.destination);

        this._running = true;
        this.onStatus({ running: true, engine: 'local' });
        this._schedule(PROCESSING_DELAY_MS);
      } catch (err) {
        _stateListeners.delete(handler);
        this._stateHandler = null;
        this._stopAudio();
        throw err;
      }
    }

    setAudioSettings(next) {
      this._audioSettings = next || this._audioSettings;
      if (this._audioChain) {
        try { this._audioChain.apply(this._audioSettings); } catch (_) {}
      }
    }

    stop() {
      this._running = false;
      if (this._processingTimer) { clearTimeout(this._processingTimer); this._processingTimer = 0; }
      this._stopAudio();
      if (this._stateHandler) { _stateListeners.delete(this._stateHandler); this._stateHandler = null; }
      this.onStatus({ running: false, engine: 'local' });
    }

    _stopAudio() {
      if (this._audioChain)    { try { this._audioChain.disconnect();     } catch (_) {} this._audioChain    = null; }
      if (this._processorNode) { try { this._processorNode.disconnect(); } catch (_) {} this._processorNode = null; }
      if (this._muteNode)      { try { this._muteNode.disconnect();      } catch (_) {} this._muteNode      = null; }
      if (this._audioContext)  { try { this._audioContext.close();        } catch (_) {} this._audioContext  = null; }
      if (this._stream)        { this._stream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} }); this._stream = null; }
      this._audioChunks  = [];
      this._pendingChunks = 0;
      this._transcribing = false;
    }

    _schedule(ms) {
      if (this._processingTimer) { clearTimeout(this._processingTimer); this._processingTimer = 0; }
      this._processingTimer = setTimeout(() => {
        this._processingTimer = 0;
        if (!this._running) return;
        this._process().catch((err) => {
          const msg = (err && err.message) ? err.message : 'Local AI processing error';
          this._running = false;
          this.onStatus({ running: false, engine: 'local', error: msg });
        });
        if (this._running) this._schedule(PROCESSING_DELAY_MS);
      }, Math.max(100, ms || PROCESSING_DELAY_MS));
    }

    async _process() {
      if (!this._audioChunks.length || this._transcribing) {
        return;
      }
      if (!this._audioChunks.some(_hasVoice)) {
        if (this._audioChunks.length > NO_VOICE_CONTEXT_CHUNKS) {
          this._audioChunks = this._audioChunks.slice(-NO_VOICE_CONTEXT_CHUNKS);
        }
        this._pendingChunks = 0;
        return;
      }
      const chunks       = this._audioChunks.slice();
      const windowChunkCount = chunks.length;
      const silent       = _trailingSilent(chunks);
      const pending      = Math.min(this._pendingChunks || 0, chunks.length);
      /* Audio that arrived while a slow model was transcribing is a backlog:
         it is older than one window, so the next window starts at its oldest
         chunk instead of at the end of the buffer. */
      const backlog      = pending > FINAL_WINDOW_CHUNKS;
      const finalize     = silent >= FINALIZE_SILENCE_CHUNKS || backlog;
      const target       = finalize ? FINAL_TARGET_SAMPLES : INTERIM_TARGET_SAMPLES;
      const windowChunks = backlog ? chunks.slice(chunks.length - pending) : chunks;
      const { output, totalLength } = _buildWindow(windowChunks, target, backlog);
      if (totalLength < MIN_AUDIO_SAMPLES) return;
      if (!finalize) {
        // Local Moonshine is cleaner when we wait for a short silence and emit
        // final phrases only, rather than noisy interim fragments.
        return;
      }

      const overlap = finalize ? FINAL_OVERLAP_CHUNKS : INTERIM_OVERLAP_CHUNKS;
      this._transcribing = true;
      try {
        const buf    = output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength);
        const result = await _transcribeWindow(buf, this.modelId, this.language, finalize);
        const text    = String((result && result.text) ? result.text : '').trim();
        const isFinal = !!(result && result.is_final);
        if (isFinal && _isUsefulTranscript(text)) {
          try { this.onTranscript({ text, isFinal: true }); } catch (_) {}
        }
      } finally {
        this._transcribing = false;
        if (backlog) {
          /* The window covered the oldest FINAL_WINDOW_CHUNKS of the pending
             audio; the rest is still waiting, in order. */
          this._audioChunks = this._audioChunks.slice(windowChunkCount - pending + FINAL_WINDOW_CHUNKS);
          this._pendingChunks = this._audioChunks.length;
        } else {
          const arrived = Math.max(0, this._audioChunks.length - windowChunkCount);
          const keep = _keepAfterFinal(this._audioChunks.length, windowChunkCount, overlap, MAX_BACKLOG_CHUNKS);
          this._audioChunks = this._audioChunks.slice(-keep);
          this._pendingChunks = Math.min(arrived, MAX_BACKLOG_CHUNKS);
        }
        if (this._pendingChunks > MAX_BACKLOG_CHUNKS) {
          this._audioChunks = this._audioChunks.slice(-MAX_BACKLOG_CHUNKS);
          this._pendingChunks = MAX_BACKLOG_CHUNKS;
        }
      }
    }
  }

  // Public API
  root.BSPLocalEngine         = LocalEngine;
  root.BSP_LOCAL_MODELS       = LOCAL_MODELS;
  root.BSP_LOCAL_DEFAULT_MODEL = DEFAULT_MODEL;
  root.BSP_LOCAL_BUNDLED_MODEL = BUNDLED_MODEL;
  /* Read by the verifier: which family a pick belongs to, and the sentence a
     fallback prints. Both are pure, so they can be checked without a window. */
  root.bspLocalModelFamily = function bspLocalModelFamily(modelId) {
    const model = _modelFor(modelId);
    return model ? model.family : '';
  };
  root.bspLocalFallbackNotice = fallbackNotice;
  root.bspLocalKeepAfterFinal = _keepAfterFinal;
  root.bspLocalBuildWindow = _buildWindow;

  // Point the engine at the bundled library and model served by the helper over
  // loopback; called by the helper page after it reads its server info.
  root.bspSetLocalEngineBackend = function bspSetLocalEngineBackend(config) {
    _backend = Object.assign({}, _backend, config && typeof config === 'object' ? config : {});
    if (_worker) {
      try { _worker.postMessage({ type: 'configure', payload: _backend }); } catch (_) {}
    }
  };

  // Standalone download — called by the Download button before start().
  root.bspHelperDownloadLocalModel = async function bspHelperDownloadLocalModel(modelId, onState) {
    if (typeof onState === 'function') _stateListeners.add(onState);
    try {
      const target = modelId || DEFAULT_MODEL;
      /* Parakeet is fetched by the main process, not loaded by the worker, so
         the Download button has to take that route rather than fall back. */
      if (_isParakeet(target)) await _downloadParakeet(target);
      else await _ensureModel(target, { allowFallback: false });
    } finally {
      if (typeof onState === 'function') _stateListeners.delete(onState);
    }
  };

  root.bspHelperLocalModelState = function bspHelperLocalModelState() {
    return {
      state: _modelState,
      message: _lastMessage,
      level: _lastLevel,
      loadedModelId: _loadedModelId,
      activeModelId: _activeModelId,
      fallback: _fallback
    };
  };

  /* The Download button becomes Cancel while Parakeet's 466 MB is arriving. */
  root.bspHelperCancelLocalModelDownload = function bspHelperCancelLocalModelDownload() {
    const bridge = _parakeetBridge();
    if (!bridge || typeof bridge.parakeetCancelDownload !== 'function') {
      return Promise.resolve({ ok: false, error: 'Nothing to cancel.' });
    }
    return Promise.resolve(bridge.parakeetCancelDownload()).catch((err) => ({
      ok: false,
      error: err && err.message ? err.message : 'Could not cancel.'
    }));
  };

})(typeof window !== 'undefined' ? window : globalThis);
