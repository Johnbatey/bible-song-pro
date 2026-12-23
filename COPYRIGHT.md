# Copyright

Copyright (c) 2026 Johnson Olakotan.

This project is open source under the GNU General Public License v3.0.

You may use, study, modify, and redistribute this software under the terms of
the GPL-3.0 license.

See [LICENSE](LICENSE) for the full text.

## Model credits and licences

The helper runs speech models on the operator's own machine. Each one is listed
with who made it, the licence its author publishes, and where it runs. The
helper's Model row shows the same licence and attribution beside the model on
screen, and `helper-app/local-models.js` is the one list both read.

| Model | Source | Licence | Where it runs |
| --- | --- | --- | --- |
| Moonshine Base | Useful Sensors (`onnx-community/moonshine-base-ONNX`) | MIT | transformers.js, in the helper's worker |
| Moonshine Tiny | Useful Sensors (`onnx-community/moonshine-tiny-ONNX`) | MIT | transformers.js, in the helper's worker |
| Whisper Tiny (English) | OpenAI (`Xenova/whisper-tiny.en`) | Apache-2.0 | transformers.js, in the helper's worker |
| Whisper Tiny (multilingual) | OpenAI (`Xenova/whisper-tiny`) | Apache-2.0 | transformers.js, in the helper's worker |
| Whisper Base (multilingual) | OpenAI (`Xenova/whisper-base`) | Apache-2.0 | transformers.js, in the helper's worker |
| Parakeet TDT 0.6B v3 | NVIDIA (`nvidia/parakeet-tdt-0.6b-v3`), ONNX conversion by the sherpa-onnx project | CC-BY-4.0 | sherpa-onnx (`nemo_transducer`), in the helper's main process |
| all-MiniLM-L6-v2 | sentence-transformers (`Xenova/all-MiniLM-L6-v2`, q8) | Apache-2.0 | worker thread, once per translation |

The Whisper entries are Apache-2.0 because that is what the ONNX conversion
repos they download from declare on the Hugging Face Hub, and that is the
licence that travels with the files this app fetches.
`scripts/verify-local-models.cjs` checks each one against the Hub, so a licence
here cannot drift from the one the model actually carries.

Required attribution for the CC-BY-4.0 model, shown in the helper and in the
catalogue entry:

> NVIDIA Parakeet TDT 0.6B v3 (CC-BY-4.0), converted to ONNX by the sherpa-onnx
> project.

The Parakeet archive is `sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2`
from `github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models`. It is a download
of its own (466 MiB to fetch, 640 MB on disk) and is never bundled.

## Not included, and why

**Moonshine Streaming Small and Medium** (MIT, `moonshine-ai/moonshine-streaming`)
are real models, but this app's runtime cannot load them: there is no
`onnx-community` export (the Hub answers 401 for the id), `transformers.js`
3.8.1 has no `moonshine_streaming` implementation, and the official export is a
five-graph `.ort` pipeline that would need a second inference stack.

**MLX Whisper** was offered until this release and never transcribed anything:
it echoed the text it was handed back as a transcript with a fixed confidence.
It is removed, not credited.

`scripts/verify-local-models.cjs` fails if either comes back.
