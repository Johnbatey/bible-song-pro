// The on-device speech models the helper can run, in one place.
//
// The helper page reads this list for its picker label and its bundled/default
// ids, and engine-local.js hands the same list to the worker, which is what
// loads and calls the models. One list means a model can never be offered by
// the picker and unknown to the worker that has to run it.
//
// Every id is a real Hugging Face repo carrying the ONNX files the dtype below
// resolves to: q4 asks for *_q4.onnx, q8 asks for *_quantized.onnx. Nothing
// here is a placeholder — scripts/verify-local-models.cjs checks each id and
// its files against the Hub, and a wrong one fails there rather than on an
// operator's first download.
//
// `family` decides how the model is called, because the two do not take the
// same arguments. Whisper was trained on 30-second windows and takes the
// long-form options (chunk length, stride, and for a multilingual checkpoint a
// language and a task). Moonshine handles variable-length audio natively and
// throws when handed Whisper's generation arguments, so it gets the audio and
// nothing else. See live-scripture-offline-worker.js.
//
// `size` is the string the picker prints. `approxMB` is what the dtype's files
// actually measure, for the verification script and the notes — the two are
// separate so the picker wording can stay stable while the number stays honest.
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
      note: 'Built for live speech — ultra fast, lightweight, and the least accurate of the five.'
    },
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
      note: 'Ships in the installer and is the recommended default: the most accurate of the two Moonshine models.'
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
      note: 'English only, so it may not be told a language or a task. Well proven, but tuned for 30-second windows.'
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
      note: 'Understands 90+ languages. The helper asks it for English today, like every other model here.'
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
      note: 'The most accurate multilingual model, and the slowest: its real-time factor is about 1, so it does not keep up with a live microphone.'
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
