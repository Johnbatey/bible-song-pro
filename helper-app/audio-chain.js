// The helper's audio front end: input gain, a spectral noise suppressor, and
// an optional monitor tap. One chain sits between the microphone and whichever
// engine is listening, so the knob, the slider and the monitor button mean the
// same thing for the local and cloud engines.
//
// The denoiser is a real STFT noise suppressor running in an AudioWorklet on
// the audio thread: a 1024-point Hann analysis/synthesis pair with 75%
// overlap, minimum-statistics noise tracking and a decision-directed Wiener
// gain. The slider maps to how much noise is removed (over-subtraction and
// spectral floor); at Off the worklet copies every sample through untouched,
// with no filtering and no latency.
(function (root) {
  'use strict';

  const DEFAULTS = Object.freeze({ volume: 100, noise: 52.7, monitor: false });
  const WORKLET_NAME = 'bsp-denoiser';

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function normalize(input) {
    const source = input && typeof input === 'object' ? input : {};
    const rawVolume = Number(source.volume);
    const rawNoise = Number(source.noise);
    return {
      volume: Number.isFinite(rawVolume) ? clamp(rawVolume, 0, 200) : DEFAULTS.volume,
      noise: Number.isFinite(rawNoise) ? clamp(rawNoise, 0, 100) : DEFAULTS.noise,
      monitor: !!source.monitor
    };
  }

  function gainFor(settings) {
    return normalize(settings).volume / 100;
  }

  /* Slider position 0..100 -> denoiser strength 0..1. Zero is a true bypass. */
  function strengthFor(settings) {
    return normalize(settings).noise / 100;
  }

  /* The worklet source is built from this function so the DSP lives in one
     place: the page loads it through a Blob URL (file:// pages cannot import a
     local module), and the Node verifier evaluates the same string with a
     tiny AudioWorkletProcessor shim. */
  function denoiserWorkletMain() {
    const N = 1024;
    const HOP = N / 4;
    const BINS = N / 2 + 1;
    const TWO_PI = Math.PI * 2;

    function makeHann(n) {
      const w = new Float32Array(n);
      for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((TWO_PI * i) / n);
      return w;
    }

    function makeFFT(n) {
      const levels = Math.round(Math.log2(n));
      const rev = new Uint16Array(n);
      for (let i = 0; i < n; i++) {
        let x = i, r = 0;
        for (let b = 0; b < levels; b++) { r = (r << 1) | (x & 1); x >>= 1; }
        rev[i] = r;
      }
      const cos = new Float32Array(n / 2);
      const sin = new Float32Array(n / 2);
      for (let i = 0; i < n / 2; i++) {
        cos[i] = Math.cos((TWO_PI * i) / n);
        sin[i] = Math.sin((TWO_PI * i) / n);
      }
      function transform(re, im, inverse) {
        for (let i = 0; i < n; i++) {
          const j = rev[i];
          if (j > i) {
            const tr = re[i]; re[i] = re[j]; re[j] = tr;
            const ti = im[i]; im[i] = im[j]; im[j] = ti;
          }
        }
        for (let size = 2; size <= n; size <<= 1) {
          const half = size >> 1;
          const step = n / size;
          for (let i = 0; i < n; i += size) {
            for (let j = 0, k = 0; j < half; j++, k += step) {
              const wr = cos[k];
              const wi = inverse ? sin[k] : -sin[k];
              const a = i + j;
              const b = a + half;
              const tr = re[b] * wr - im[b] * wi;
              const ti = re[b] * wi + im[b] * wr;
              re[b] = re[a] - tr;
              im[b] = im[a] - ti;
              re[a] += tr;
              im[a] += ti;
            }
          }
        }
        if (inverse) {
          const inv = 1 / n;
          for (let i = 0; i < n; i++) { re[i] *= inv; im[i] *= inv; }
        }
      }
      return transform;
    }

    class SpectralDenoiser {
      constructor() {
        this.window = makeHann(N);
        this.fft = makeFFT(N);
        this.re = new Float32Array(N);
        this.im = new Float32Array(N);
        this.inBuf = new Float32Array(N);
        this.inPos = 0;
        this.inCount = 0;
        this.ola = new Float32Array(N);
        this.fifo = new Float32Array(N);
        this.fifoRead = 0;
        this.fifoWrite = 0;
        this.fifoCount = 0;
        this.power = new Float32Array(BINS);
        this.smooth = new Float32Array(BINS);
        this.noise = new Float32Array(BINS);
        this.subMin = [new Float32Array(BINS), new Float32Array(BINS), new Float32Array(BINS), new Float32Array(BINS)];
        this.subIndex = 0;
        this.subCount = 0;
        this.subLength = 40;
        this.gPrev = new Float32Array(BINS);
        this.gammaPrev = new Float32Array(BINS);
        this.gOut = new Float32Array(BINS);
        this.gSmooth = new Float32Array(BINS);
        this.initialized = false;
        this.frames = 0;
        this.warmup = 0;
        this.strength = 0;
        this.bypass = true;
      }

      reset() {
        this.inPos = 0;
        this.inCount = 0;
        this.ola.fill(0);
        this.fifoRead = 0;
        this.fifoWrite = 0;
        this.fifoCount = 0;
        this.gPrev.fill(0);
        this.gammaPrev.fill(0);
        this.gOut.fill(0);
        this.gSmooth.fill(0);
        this.initialized = false;
        this.frames = 0;
        this.subIndex = 0;
        this.subCount = 0;
        for (const s of this.subMin) s.fill(0);
        this.warmup = N;
      }

      pushFifo(sample) {
        if (this.fifoCount >= N) {
          this.fifoRead = (this.fifoRead + 1) % N;
          this.fifoCount--;
        }
        this.fifo[this.fifoWrite] = sample;
        this.fifoWrite = (this.fifoWrite + 1) % N;
        this.fifoCount++;
      }

      popFifo() {
        if (this.fifoCount <= 0) return 0;
        const v = this.fifo[this.fifoRead];
        this.fifoRead = (this.fifoRead + 1) % N;
        this.fifoCount--;
        return v;
      }

      processFrame(strength) {
        const re = this.re, im = this.im, win = this.window;
        for (let i = 0; i < N; i++) {
          const idx = (this.inPos + i) % N;
          re[i] = this.inBuf[idx] * win[i];
          im[i] = 0;
        }
        this.fft(re, im, false);

        const power = this.power, smooth = this.smooth, noise = this.noise;
        for (let k = 0; k < BINS; k++) {
          const p = re[k] * re[k] + im[k] * im[k];
          power[k] = p;
          if (!this.initialized) {
            smooth[k] = p;
            noise[k] = p;
            for (const s of this.subMin) s[k] = p;
          } else {
            smooth[k] = 0.85 * smooth[k] + 0.15 * p;
          }
        }
        this.initialized = true;

        /* Noise floor tracker: fast down, slow up, and no upward drift while
           the frame carries speech. A minimum-statistics window alone lets the
           floor climb during a long phrase (the minimum becomes speech), which
           is what muffled speech; this keeps the floor on the room noise. */
        let frameEnergy = 0;
        let noiseEnergy = 0;
        for (let k = 0; k < BINS; k++) { frameEnergy += smooth[k]; noiseEnergy += noise[k]; }
        const speechFrame = frameEnergy > 1.8 * noiseEnergy;
        for (let k = 0; k < BINS; k++) {
          const s = smooth[k];
          if (!speechFrame) {
            noise[k] = 0.95 * noise[k] + 0.05 * s;
          } else if (s < noise[k]) {
            noise[k] = 0.9 * noise[k] + 0.1 * s;
          }
        }
        this.frames++;

        /* Noise-only frames take the full suppression; frames that carry
           speech use a gentler over-subtraction and a higher floor so the
           consonants and harmonics are not mistaken for hiss. */
        const beta = speechFrame ? 1 + 0.3 * strength : 1 + 1.5 * strength;
        const floorDb = speechFrame ? 1 + 4 * strength : 4 + 20 * strength;
        const floor = Math.pow(10, -floorDb / 20);
        const alphaDD = 0.96;
        const gPrev = this.gPrev, gammaPrev = this.gammaPrev, gOut = this.gOut, gSmooth = this.gSmooth;
        for (let k = 0; k < BINS; k++) {
          const n = noise[k] > 1e-12 ? noise[k] : 1e-12;
          const gamma = power[k] / (beta * n);
          const prior = alphaDD * gPrev[k] * gPrev[k] * gammaPrev[k] + (1 - alphaDD) * Math.max(gamma - 1, 0);
          let g = prior / (1 + prior);
          if (g < floor) g = floor;
          if (g > 1) g = 1;
          gSmooth[k] = g;
          gammaPrev[k] = gamma;
        }
        for (let k = 0; k < BINS; k++) {
          const left = gSmooth[k > 0 ? k - 1 : 0];
          const right = gSmooth[k < BINS - 1 ? k + 1 : BINS - 1];
          const g = 0.25 * left + 0.5 * gSmooth[k] + 0.25 * right;
          gOut[k] = 0.5 * gOut[k] + 0.5 * g;
          gPrev[k] = gOut[k];
        }
        for (let k = 0; k < BINS; k++) {
          const g = gOut[k];
          re[k] *= g;
          im[k] *= g;
          if (k > 0 && k < N / 2) {
            re[N - k] *= g;
            im[N - k] *= g;
          }
        }
        this.fft(re, im, true);

        const ola = this.ola;
        const norm = 1 / 1.5;
        for (let i = 0; i < N; i++) ola[i] += re[i] * win[i] * norm;
        for (let i = 0; i < HOP; i++) this.pushFifo(ola[i]);
        ola.copyWithin(0, HOP);
        ola.fill(0, N - HOP);
      }

      process(input, output, targetStrength) {
        const strength = targetStrength < 0 ? 0 : targetStrength > 1 ? 1 : targetStrength;
        if (strength <= 0.0005) {
          if (!this.bypass) { this.bypass = true; this.reset(); }
          this.strength = 0;
          for (let i = 0; i < input.length; i++) output[i] = input[i];
          return;
        }
        if (this.bypass) {
          this.bypass = false;
          this.reset();
        }
        this.strength += (strength - this.strength) * 0.08;
        for (let i = 0; i < input.length; i++) {
          const x = input[i];
          this.inBuf[this.inPos] = x;
          this.inPos = (this.inPos + 1) % N;
          this.inCount++;
          if (this.inCount >= N) {
            this.processFrame(this.strength);
            this.inCount -= HOP;
          }
          if (this.warmup > 0) {
            this.warmup--;
            output[i] = x;
          } else {
            output[i] = this.popFifo();
          }
        }
      }
    }

    class DenoiserProcessor extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        return [{ name: 'strength', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' }];
      }
      constructor() {
        super();
        this.engine = new SpectralDenoiser();
      }
      process(inputs, outputs, parameters) {
        const input = inputs[0] && inputs[0][0];
        const output = outputs[0] && outputs[0][0];
        if (!output) return true;
        if (!input) { output.fill(0); return true; }
        const strength = parameters && parameters.strength ? parameters.strength[0] : 0;
        this.engine.process(input, output, strength);
        return true;
      }
    }

    registerProcessor('bsp-denoiser', DenoiserProcessor);
  }

  const WORKLET_SOURCE = '(' + denoiserWorkletMain.toString() + ')();';
  let workletUrl = '';
  const modulePromises = new WeakMap();

  function ensureWorklet(ctx) {
    if (!ctx || !ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function') {
      return Promise.reject(new Error('AudioWorklet is not available'));
    }
    let pending = modulePromises.get(ctx);
    if (!pending) {
      if (!workletUrl) workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
      pending = ctx.audioWorklet.addModule(workletUrl);
      modulePromises.set(ctx, pending);
    }
    return pending;
  }

  function ramp(param, target, ctx, seconds) {
    const now = ctx.currentTime;
    try {
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
      param.linearRampToValueAtTime(target, now + seconds);
    } catch (_) {
      param.value = target;
    }
  }

  async function create(ctx, settings) {
    const normalized = normalize(settings);
    const inputGain = ctx.createGain();
    const output = ctx.createGain();
    const monitorGain = ctx.createGain();
    monitorGain.gain.value = 0;

    let denoiser = null;
    let denoiserError = null;
    try {
      await ensureWorklet(ctx);
      denoiser = new AudioWorkletNode(ctx, WORKLET_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
        parameterData: { strength: strengthFor(normalized) }
      });
      inputGain.connect(denoiser);
      denoiser.connect(output);
    } catch (err) {
      denoiserError = err;
      inputGain.connect(output);
    }
    output.connect(monitorGain);
    monitorGain.connect(ctx.destination);

    const chain = {
      ctx,
      inputGain,
      denoiser,
      denoiserError,
      output,
      monitorGain,
      settings: normalized,
      apply(next) {
        const n = normalize(next || chain.settings);
        chain.settings = n;
        ramp(inputGain.gain, gainFor(n), ctx, 0.01);
        if (denoiser) {
          const param = denoiser.parameters.get('strength');
          if (param) ramp(param, strengthFor(n), ctx, 0.02);
        }
        ramp(monitorGain.gain, n.monitor ? 1 : 0, ctx, 0.008);
        return n;
      },
      setMonitor(enabled) {
        ramp(monitorGain.gain, enabled ? 1 : 0, ctx, 0.008);
      },
      disconnect() {
        [inputGain, denoiser, output, monitorGain].forEach((node) => {
          if (!node) return;
          try { node.disconnect(); } catch (_) {}
        });
      }
    };

    chain.apply(normalized);
    return chain;
  }

  root.BSPAudioChain = { DEFAULTS, WORKLET_NAME, WORKLET_SOURCE, normalize, create, gainFor, strengthFor };
})(typeof window !== 'undefined' ? window : globalThis);
