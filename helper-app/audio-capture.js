// One warm microphone capture shared by the local and cloud engines. The
// microphone stream, the 48 kHz AudioContext, the denoiser chain and the
// resampler worklet are opened once and kept alive, so Start only flips a flag
// and Stop only mutes the monitor and stops posting chunks. The capture
// worklet resamples the denoised signal to 16 kHz mono in 2048-sample chunks
// (the size the local engine's windows are built from) and hands the same
// chunks to whichever engine is listening.
(function (root) {
  'use strict';

  const OUT_RATE = 16000;
  const CHUNK = 2048;

  function captureWorkletMain() {
    const OUT_RATE = 16000;
    const CHUNK = 2048;
    const TAPS = 33;
    const HALF = (TAPS - 1) / 2;

    function designLowpass(sampleRate) {
      const fc = Math.min(0.45, 7200 / sampleRate);
      const h = new Float32Array(TAPS);
      let sum = 0;
      for (let n = 0; n < TAPS; n++) {
        const m = n - HALF;
        const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
        const win = 0.54 - 0.46 * Math.cos((2 * Math.PI * n) / (TAPS - 1));
        h[n] = sinc * win;
        sum += h[n];
      }
      for (let n = 0; n < TAPS; n++) h[n] /= sum;
      return h;
    }

    class CaptureProcessor extends AudioWorkletProcessor {
      constructor() {
        super();
        this.running = false;
        this.taps = designLowpass(sampleRate);
        this.ring = new Float32Array(TAPS);
        this.ringPos = 0;
        this.filt = new Float32Array(8192);
        this.filtStart = 0;
        this.filtLen = 0;
        this.absIn = 0;
        this.nextOut = 2;
        this.step = sampleRate / OUT_RATE;
        this.chunk = new Float32Array(CHUNK);
        this.chunkLen = 0;
        this.port.onmessage = (ev) => {
          const d = ev.data || {};
          if (d.type === 'running') {
            this.running = !!d.value;
            this.chunkLen = 0;
          }
        };
      }

      pushFiltered(y) {
        if (this.filtLen >= this.filt.length) {
          const keep = Math.max(0, Math.floor(this.nextOut) - 1 - this.filtStart);
          if (keep > 0) {
            this.filt.copyWithin(0, keep, this.filtLen);
            this.filtStart += keep;
            this.filtLen -= keep;
          }
        }
        this.filt[this.filtLen++] = y;
      }

      emit(sample) {
        if (!this.running) return;
        this.chunk[this.chunkLen++] = sample;
        if (this.chunkLen >= CHUNK) {
          const out = this.chunk;
          let sum = 0;
          for (let i = 0; i < out.length; i++) sum += out[i] * out[i];
          this.chunk = new Float32Array(CHUNK);
          this.chunkLen = 0;
          this.port.postMessage({ type: 'chunk', samples: out, sampleRate: OUT_RATE, rms: Math.sqrt(sum / out.length) }, [out.buffer]);
        }
      }

      process(inputs, outputs) {
        const input = inputs[0] && inputs[0][0];
        const output = outputs[0] && outputs[0][0];
        if (output) output.fill(0);
        if (!input) return true;
        const taps = this.taps;
        const ring = this.ring;
        for (let i = 0; i < input.length; i++) {
          ring[this.ringPos] = input[i];
          let y = 0;
          let p = this.ringPos;
          for (let k = 0; k < TAPS; k++) {
            y += taps[k] * ring[p];
            p = p === 0 ? TAPS - 1 : p - 1;
          }
          this.ringPos = (this.ringPos + 1) % TAPS;
          this.absIn++;
          this.pushFiltered(y);
          const end = this.filtStart + this.filtLen;
          while (this.nextOut + 2 < end) {
            const idx = Math.floor(this.nextOut);
            const frac = this.nextOut - idx;
            const base = idx - 1 - this.filtStart;
            const y0 = this.filt[base];
            const y1 = this.filt[base + 1];
            const y2 = this.filt[base + 2];
            const y3 = this.filt[base + 3];
            const c0 = y1;
            const c1 = 0.5 * (y2 - y0);
            const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
            const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
            const s = ((c3 * frac + c2) * frac + c1) * frac + c0;
            this.emit(s);
            this.nextOut += this.step;
          }
          const drop = Math.max(0, Math.floor(this.nextOut) - 1 - this.filtStart);
          if (drop > 0 && drop <= this.filtLen) {
            this.filt.copyWithin(0, drop, this.filtLen);
            this.filtStart += drop;
            this.filtLen -= drop;
          }
        }
        return true;
      }
    }

    registerProcessor('bsp-capture', CaptureProcessor);
  }

  const WORKLET_SOURCE = '(' + captureWorkletMain.toString() + ')();';
  let workletUrl = '';
  const modulePromises = new WeakMap();
  let current = null;
  let warming = null;
  let warmKey = '';
  /* Bumped by release() so a warm that was already building when the capture
     was released throws its microphone away instead of installing it over the
     next one. */
  let generation = 0;

  function micUnavailableMessage() {
    const host = typeof location !== 'undefined' ? String(location.hostname || '') : '';
    const protocol = typeof location !== 'undefined' ? String(location.protocol || '') : '';
    const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (protocol !== 'https:' && !isLocalHost) {
      return 'Microphone capture unavailable on this browser context. Use HTTPS (or localhost) on mobile, then allow microphone permission.';
    }
    return 'Microphone capture unavailable. Check browser microphone permission and reload.';
  }

  /* The browser's own echo canceller, noise suppressor and auto gain are off:
     they gate and duck speech (and fight the monitor), and the chain's
     denoiser is the one place noise removal happens. */
  async function openStream(deviceId) {
    const base = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    const attempts = [];
    if (deviceId) {
      attempts.push({ audio: Object.assign({ deviceId: { exact: deviceId } }, base) });
      attempts.push({ audio: Object.assign({ deviceId: { ideal: deviceId } }, base) });
    }
    attempts.push({ audio: base });
    attempts.push({ audio: true });
    let lastErr = null;
    for (const constraints of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error(micUnavailableMessage());
  }

  async function build(deviceId) {
    const stream = await openStream(deviceId);
    const AudioCtx = root.AudioContext || root.webkitAudioContext;
    if (typeof AudioCtx !== 'function') throw new Error('AudioContext is not available');
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try { await ctx.resume(); } catch (_) {}
    }
    const sourceNode = ctx.createMediaStreamSource(stream);
    const chain = await root.BSPAudioChain.create(ctx, root.BSPAudioChain.DEFAULTS);
    sourceNode.connect(chain.inputGain);
    if (!workletUrl) workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
    let pending = modulePromises.get(ctx);
    if (!pending) {
      pending = ctx.audioWorklet.addModule(workletUrl);
      modulePromises.set(ctx, pending);
    }
    await pending;
    const captureNode = new AudioWorkletNode(ctx, 'bsp-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers'
    });
    const muteNode = ctx.createGain();
    muteNode.gain.value = 0;
    chain.output.connect(captureNode);
    captureNode.connect(muteNode);
    muteNode.connect(ctx.destination);

    const capture = {
      ctx,
      stream,
      sourceNode,
      chain,
      captureNode,
      muteNode,
      deviceId: deviceId || '',
      running: false,
      settings: root.BSPAudioChain.normalize(root.BSPAudioChain.DEFAULTS),
      _listeners: new Set(),
      onChunk(fn) { if (typeof fn === 'function') capture._listeners.add(fn); },
      offChunk(fn) { capture._listeners.delete(fn); },
      setAudioSettings(next) {
        capture.settings = root.BSPAudioChain.normalize(next || capture.settings);
        const applied = Object.assign({}, capture.settings, { monitor: capture.running && capture.settings.monitor });
        try { capture.chain.apply(applied); } catch (_) {}
      },
      start() {
        if (capture.running) return;
        capture.running = true;
        try { capture.captureNode.port.postMessage({ type: 'running', value: true }); } catch (_) {}
        capture.setAudioSettings(capture.settings);
        if (capture.ctx.state === 'suspended' && typeof capture.ctx.resume === 'function') {
          try { capture.ctx.resume(); } catch (_) {}
        }
      },
      stop() {
        if (!capture.running) return;
        capture.running = false;
        try { capture.captureNode.port.postMessage({ type: 'running', value: false }); } catch (_) {}
        try { capture.chain.setMonitor(false); } catch (_) {}
      },
      release() {
        capture.running = false;
        try { capture.captureNode.port.postMessage({ type: 'running', value: false }); } catch (_) {}
        try { capture.chain.disconnect(); } catch (_) {}
        try { capture.sourceNode.disconnect(); } catch (_) {}
        try { capture.captureNode.disconnect(); } catch (_) {}
        try { capture.muteNode.disconnect(); } catch (_) {}
        try { capture.ctx.close(); } catch (_) {}
        try { capture.stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
      }
    };

    /* onmessage (not addEventListener) so the port starts itself: a port with
       only a listener never delivers, and the capture would stay silent. */
    captureNode.port.onmessage = (ev) => {
      const d = ev.data;
      if (!d || d.type !== 'chunk' || !d.samples) return;
      if (!capture.running) return;
      capture._listeners.forEach((fn) => { try { fn(d.samples); } catch (_) {} });
    };

    return capture;
  }

  async function warm(options) {
    const deviceId = String((options && options.deviceId) || '');
    if (current && current.deviceId === deviceId) return current;
    if (warming && warmKey === deviceId) return warming;
    warmKey = deviceId;
    const gen = ++generation;
    warming = (async () => {
      const previous = current;
      current = null;
      if (previous) { try { previous.release(); } catch (_) {} }
      try {
        const built = await build(deviceId);
        if (gen !== generation) { built.release(); return current; }
        current = built;
        return built;
      } finally {
        if (gen === generation) warming = null;
      }
    })();
    return warming;
  }

  async function acquire(options) {
    const deviceId = String((options && options.deviceId) || '');
    if (current && current.deviceId === deviceId) return current;
    return warm(options);
  }

  function setAudioSettings(settings) {
    if (current) {
      try { current.setAudioSettings(settings); } catch (_) {}
    }
  }

  function release() {
    generation += 1;
    if (current) {
      try { current.release(); } catch (_) {}
    }
    current = null;
    warmKey = '';
    warming = null;
  }

  root.BSPAudioCapture = {
    OUT_RATE,
    CHUNK,
    WORKLET_SOURCE,
    warm,
    acquire,
    setAudioSettings,
    current: () => current,
    isWarm: () => !!current,
    release,
    micUnavailableMessage
  };
})(typeof window !== 'undefined' ? window : globalThis);
