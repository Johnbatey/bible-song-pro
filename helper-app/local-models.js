// The on-device speech models the helper can run, in one place.
//
// The helper page reads this list for its picker label and its bundled/default
// ids, and engine-local.js hands the same list to the worker, which is what
// loads and calls the models. One list means a model can never be offered by
// the picker and unknown to the worker that has to run it.
//
// Two engines, not one. `family` says which: moonshine and whisper run through
// transformers.js in the renderer's worker, and parakeet runs through
// sherpa-onnx in the helper's main process, because it is a NeMo transducer
// rather than an ONNX graph laid out the way transformers.js expects. The
// picker does not care which; engine-local.js routes by family.
//
// Every transformer id is a real Hugging Face repo carrying the ONNX files the
// dtype below resolves to: q4 asks for *_q4.onnx, q8 asks for *_quantized.onnx.
// Nothing here is a placeholder — scripts/verify-local-models.cjs checks each
// id, its files and its licence against the Hub, and a wrong one fails there
// rather than on an operator's first download.
//
// `family` also decides how the model is called, because the families do not
// take the same arguments. Whisper was trained on 30-second windows and takes
// the long-form options (chunk length, stride, and for a multilingual
// checkpoint a language and a task). Moonshine handles variable-length audio
// natively and throws when handed Whisper's generation arguments, so it gets
// the audio and nothing else. Parakeet takes a float32 buffer and a sample rate
// and nothing else at all. See live-scripture-offline-worker.js and
// parakeet-service.cjs.
//
// `size` is the string the picker prints. `approxMB` is what the dtype's files
// actually measure, for the verification script and the notes — the two are
// separate so the picker wording can stay stable while the number stays honest.
// The notes quote measured figures only: they come from the same evaluation set
// Bible Song Pro Studio records in its docs/asr-engines.md (37 clips, clean
// synthetic speech, one machine), and a note that claims accuracy or speed says
// which number it is claiming.
//
// What is NOT here, and why — the same two the Studio catalogue refuses:
//
//   * Moonshine Streaming Small and Medium are real models (MIT,
//     moonshine-ai/moonshine-streaming), but this runtime cannot load them:
//     transformers.js 3.8.1 has no `moonshine_streaming` implementation, there
//     is no onnx-community export (the Hub answers 401), and the official
//     export is a five-graph .ort pipeline needing a second inference stack.
//   * MLX Whisper never transcribed anything: it echoed the text it was handed
//     back as a transcript with a fixed confidence. It is removed, not
//     credited.
//
// scripts/verify-local-models.cjs fails if either comes back.
(function (root) {
  'use strict';

  // Book names as Whisper's initial prompt: it biases the decoder towards the
  // vocabulary a scripture reader actually says. Whisper only.
  const BIBLE_PROMPT = 'Bible scripture reading and preaching: Genesis, Exodus, Leviticus, '
    + 'Numbers, Deuteronomy, Joshua, Judges, Ruth, Samuel, Kings, Chronicles, Ezra, Nehemiah, '
    + 'Esther, Job, Psalms, Proverbs, Ecclesiastes, Song of Solomon, Isaiah, Jeremiah, '
    + 'Lamentations, Ezekiel, Daniel, Hosea, Joel, Amos, Obadiah, Jonah, Micah, Nahum, Habakkuk, '
    + 'Zephaniah, Haggai, Zechariah, Malachi, Matthew, Mark, Luke, John, Acts, Romans, '
    + 'Corinthians, Galatians, Ephesians, Philippians, Colossians, Thessalonians, Timothy, '
    + 'Titus, Philemon, Hebrews, James, Peter, Jude, Revelation, chapter, verse.';

  const MODELS = [
    {
      key: 'moonshine-base',
      id: 'onnx-community/moonshine-base-ONNX',
      label: 'Moonshine Base',
      size: 'bundled',
      approxMB: 97,
      bundled: true,
      family: 'moonshine',
      dtype: 'q4',
      multilingual: false,
      licence: 'MIT',
      languages: 'English',
      note: 'Ships in the installer and is the recommended default: 5.3% word error rate on the measured set, the fastest model here at 0.12x real time, and the most accurate of the two Moonshine models.'
    },
    {
      key: 'moonshine-tiny',
      id: 'onnx-community/moonshine-tiny-ONNX',
      label: 'Moonshine Tiny',
      size: '50MB download',
      approxMB: 57,
      bundled: false,
      family: 'moonshine',
      dtype: 'q4',
      multilingual: false,
      licence: 'MIT',
      languages: 'English',
      note: 'The smallest download, and the least accurate: 13.9% word error rate against Base\'s 5.3%, and no faster per second of audio (0.18x real time against 0.12x).'
    },
    {
      key: 'whisper-tiny-en',
      id: 'Xenova/whisper-tiny.en',
      label: 'Whisper Tiny (English)',
      size: '42MB download',
      approxMB: 42,
      bundled: false,
      family: 'whisper',
      dtype: 'q8',
      multilingual: false,
      licence: 'Apache-2.0',
      languages: 'English',
      note: 'English only, so it may not be told a language or a task. Well proven, but tuned for 30-second windows: 9.9% word error rate, and about five times slower per pass than Moonshine Base.'
    },
    {
      key: 'whisper-tiny-multi',
      id: 'Xenova/whisper-tiny',
      label: 'Whisper Tiny (multilingual)',
      size: '43MB download',
      approxMB: 43,
      bundled: false,
      family: 'whisper',
      dtype: 'q8',
      multilingual: true,
      licence: 'Apache-2.0',
      languages: 'multilingual',
      note: 'Understands 90+ languages. Not measured on the same set as the others; the helper asks it for English today, like every other model here.'
    },
    {
      key: 'whisper-base-multi',
      id: 'Xenova/whisper-base',
      label: 'Whisper Base (multilingual)',
      size: '78MB download',
      approxMB: 78,
      bundled: false,
      family: 'whisper',
      dtype: 'q8',
      multilingual: true,
      licence: 'Apache-2.0',
      languages: 'multilingual',
      note: 'The most accurate multilingual model, and the slowest: 7.7% word error rate, and a real-time factor of 1.06, so it does not keep up with a live microphone.'
    },
    {
      key: 'parakeet-tdt-0.6b-v3',
      id: 'nvidia/parakeet-tdt-0.6b-v3',
      label: 'Parakeet TDT 0.6B v3',
      size: '466MB download',
      approxMB: 466,
      installedMB: 640,
      bundled: false,
      family: 'parakeet',
      dtype: '',
      multilingual: true,
      licence: 'CC-BY-4.0',
      languages: '25 European languages',
      attribution: 'NVIDIA Parakeet TDT 0.6B v3 (CC-BY-4.0), converted to ONNX by the sherpa-onnx project.',
      note: 'The most accurate engine here: 3.6% word error rate against Moonshine Base\'s 5.3%, with punctuation and capitalisation. 640 MB on disk, 59% slower per pass (0.19x real time), and a second engine of its own.'
    }
  ];

  function find(value) {
    const wanted = String(value || '').trim();
    if (!wanted) return null;
    return MODELS.find((model) => model.key === wanted || model.id === wanted) || null;
  }

  root.BSP_LOCAL_MODEL_CATALOGUE = MODELS;
  root.BSPLocalModelCatalog = { models: MODELS, find, biblePrompt: BIBLE_PROMPT };
})(typeof self !== 'undefined' ? self : this);
