// The helper's audio front end: input gain, a noise-remover band, and an
// optional monitor tap. One chain sits between the microphone and whichever
// engine is listening, so the knob, the slider and the monitor button mean the
// same thing for the local and cloud engines.
(function (root) {
  'use strict';

  const DEFAULTS = Object.freeze({ volume: 100, noise: 52.7, monitor: false });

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

  function highpassFor(settings) {
    return 20 + (normalize(settings).noise / 100) * 140;
  }

  /* The local engine runs at 16 kHz, so its Nyquist ceiling is 8 kHz; a fixed
     20 kHz top would clamp there and leave the slider doing nothing until the
     last quarter of its travel. The top follows the context instead, while the
     floor stays at 3.8 kHz so "Max" always removes the same hiss. */
  function lowpassFor(settings, sampleRate) {
    const noise = normalize(settings).noise / 100;
    const rate = Number(sampleRate);
    const nyquist = Number.isFinite(rate) && rate > 0 ? rate / 2 : 24000;
    const top = Math.min(20000, nyquist);
    const bottom = 3800;
    return top - noise * (top - bottom);
  }

  function create(ctx, settings) {
    const inputGain = ctx.createGain();
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.Q.value = 0.707;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.Q.value = 0.707;
    const output = ctx.createGain();
    const monitorGain = ctx.createGain();

    inputGain.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(output);
    output.connect(monitorGain);
    monitorGain.connect(ctx.destination);

    const chain = {
      ctx,
      inputGain,
      highpass,
      lowpass,
      output,
      monitorGain,
      settings: normalize(settings),
      apply(next) {
        const normalized = normalize(next || chain.settings);
        chain.settings = normalized;
        inputGain.gain.value = gainFor(normalized);
        highpass.frequency.value = highpassFor(normalized);
        lowpass.frequency.value = lowpassFor(normalized, ctx.sampleRate);
        monitorGain.gain.value = normalized.monitor ? 1 : 0;
        return normalized;
      },
      disconnect() {
        [inputGain, highpass, lowpass, output, monitorGain].forEach((node) => {
          try { node.disconnect(); } catch (_) {}
        });
      }
    };

    chain.apply(chain.settings);
    return chain;
  }

  root.BSPAudioChain = { DEFAULTS, normalize, create, gainFor, highpassFor, lowpassFor };
})(typeof window !== 'undefined' ? window : globalThis);
