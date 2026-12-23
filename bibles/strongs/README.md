# Strong's tagging

Two generated files sit here, and nothing else may. They are the reference
app's own sidecars, packed as base64 of the gzipped bytes so the panel can load
them by `<script>` tag — as an OBS browser dock the panel runs on `file://`,
where a sibling file cannot be read over fetch but a script tag still works.

| File | On disk | Unpacked | What it is |
|---|---|---|---|
| `KJV.js` | 1.2 MB | 6.3 MB | every verse of the KJV as the Strong's numbers of its words, in the verse's own word order |
| `lexicon.js` | 1.6 MB | 5.2 MB | 14,197 entries, H1–H8674 and G1–G5624: lemma, transliteration, pronunciation, gloss, definition, etymology, KJV usage |

| File | sha256 of the gzipped bytes inside it |
|---|---|
| `KJV.js` | `f388c7f189c43f07180f4ad3f47f7c294360789a83a50524ffe945dae1f79efb` |
| `lexicon.js` | `eb732a34b64795f3f5625f0abeac693405f397c3182df4971a110b8847f885c7` |

`scripts/verify-bible-reference.cjs` checks both hashes, so a repack that is not
the published file fails the build.

Neither file carries scripture: the verse text stays a plain string in
`bibles/KJV.js`. They are read on the first question that needs them, never at
boot, and the panel inflates them with `DecompressionStream`.

## Where the data comes from

| What | Source | Terms |
|---|---|---|
| Strong's numbers on the KJV | CrossWire KJV 3.1 (OSIS source of the 2.10 lineage, 2016-03-13) | GPL; the publisher grants "a general public license to use this text for any purpose" (CrossWire Bible Society © 2003–2023) |
| Greek dictionary | openscriptures/strongs, `StrongsGreekDictionaryXML_1.4` | Public domain — "Public Domain -- Copy Freely" |
| Hebrew dictionary | openscriptures/strongs, `StrongHebrewG.xml` | Public domain — `<rights>Public Domain</rights>` in its OSIS header |

The alignment rule is the reference app's: CrossWire's numbers sit on CrossWire's
words, and the KJV bundled here is eBible's `engkjv`, so the two streams were
aligned word by word. **A verse whose words do not line up one for one carries no
numbers at all** — the failure mode is a verse with no definitions, never a verse
with a confident wrong one.

Measured against this repo's `bibles/KJV.js`: **30,778 of 31,102 verses carry
tags; 324 do not** (1.04 %), all spelling variants, and no tagged verse disagrees
with the word count of the text beside it.

## Rebuilding

```sh
node scripts/build-strongs.js --from "/path/to/assets/strongs"
```

The source folder holds `KJV.json.gz` and `lexicon.json.gz` exactly as they ship.
Nothing is re-encoded: the base64 is of the `.gz` bytes, so the sha256 of what
the panel inflates is the sha256 of the file that was packed.
