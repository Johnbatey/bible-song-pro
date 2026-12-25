# Bible import fixtures

One small valid file and one deliberately broken file per format, used by
`scripts/verify-bible-import.cjs`. Every valid file must import and read back;
every broken one must be refused by name rather than by a generic "unsupported".

They are deliberately tiny — a chapter or two, a handful of verses — so a failure
names the format rather than a parser detail, and so the whole set stays readable.

| file | format | what it proves |
|---|---|---|
| `zefania.xml` | Zefania XML (`<BIBLEBOOK><CHAPTER><VERS>`) | named books, `bnumber`, two chapters, a second book |
| `zefania-broken.xml` | Zefania XML | a book with no chapters is refused as having no verses |
| `osis.xml` | OSIS (`<div type="book">`, `<chapter>`, `<verse>`) | verses inside a `<div type="section">` still import, and the section does not truncate the book |
| `osis-broken.xml` | OSIS | a book whose chapter holds no verses is refused |
| `opensong.xml` | OpenSong (`<b><c><v>`) | the `<b>`/`<c>`/`<v>` shape imports |
| `opensong-broken.xml` | OpenSong | a book with no chapters is refused |
| `usfm.usfm` | USFM (`\id`, `\h`, `\c`, `\v`) | two books, and a verse that wraps onto the next line keeps its words |
| `usfm-sfm.sfm` | USFM with the `.sfm` extension | the `.sfm` extension Studio offers imports through the same reader |
| `usfm-broken.usfm` | USFM | markers with no verses are refused |
| `usfx.usfx` | USFX, nested `<book><c><v>` shape | the `.usfx` extension routes to the XML reader, not USFM |
| `usfx-milestone.usfx` | USFX, milestone `<c id="1"/><v id="1"/>…<ve/>` shape | real eBible.org USFX imports verse by verse and drops footnotes |
| `xmm-module.xmm` | XML module with the `.xmm` extension | the `.xmm` extension Studio offers imports through the XML reader |
| `csv.csv` | CSV | quoted text carrying commas, CRLF line ends, a header with the usual names |
| `csv-broken.csv` | CSV | a header without a text column is refused with its own message |
| `json.json` | JSON (`{id, name, abbreviation, books}`) | the file's own id, name and abbreviation are used |
| `bible-json.bible` | JSON with the `.bible` extension | the `.bible` extension Studio offers falls through to the JSON reader |
| `json-broken.json` | JSON | a file that does not parse is refused with the parser's message |
| `numbered-module.xml` | generic XML module | books named only by number get the canonical names; "English KJV" names the version |
| `khmer-shared-names.xml` | generic XML module | two books a language table spells alike stay two books |
| `shared-name.xml` | generic XML module | a file that repeats a book name imports both, the second under its English name |
| `german.xml` | Zefania XML, German | the library's own book names are recorded (`Johannes`) and a canonical reference resolves into them |
| `legacy-ewb.ewb` | old EasyWorship binary | refused with the message that names the old format |
| `not-a-bible.txt` | plain text | a `.txt` is a song import, not a Bible, and is not counted as a refused Bible |

The binary formats have their own fixtures, generated rather than hand-written:

- `openlp.sqlite` and `easyworship.ewb` — built by `scripts/make-bible-import-fixtures.cjs`
  with the `sqlite3` CLI and Node's `zlib`, so the reader is exercised against a real
  database rather than a hand-rolled one.
- BibleShow `.bib` — a real Access library cannot be committed: they are copyrighted
  translations and there is no way to author a small one. The verifier reads a folder
  of them instead (`BIBLESHOW_BIB_DIR=...`) and skips cleanly without one, which is
  the same arrangement Bible Song Pro Studio's own verifier uses. `bibleshow-not-access.bib`
  covers the broken case: a file that carries the `.bib` extension and is not an
  Access database, which must be refused by name.

| file | what it is |
|---|---|
| `openlp.sqlite` | a real SQLite file: `book` + `verse` tables, two books, three verses |
| `openlp-broken.sqlite` | a valid SQLite file with no verse table |
| `easyworship.ewb` | an EasyWorship plugin: header, two books, real zlib streams, a localized book via `alt_name` |
| `easyworship-broken.ewb` | the plugin's tables, with a stream that is not zlib |
| `bibleshow-not-access.bib` | a `.bib` that is not a Microsoft Access database |
