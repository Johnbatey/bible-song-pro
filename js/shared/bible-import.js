/* Bible import pipeline for the control panel.
 *
 * Ported from Bible Song Pro Studio's bible-parsing.cjs and the import half of
 * bible-service.cjs, so the panel reads the same formats the reference app does:
 * Zefania and generic XML, OSIS, OpenSong, USFM/USFX, CSV, JSON, SQLite
 * (OpenLP and EasyWorship plugins) and BibleShow's Access library.
 *
 * Three rules shape it:
 *   - the file's own bytes decide the format, before the extension is trusted;
 *   - every refusal names what the file was and why it failed;
 *   - an import never shadows a bundled translation, and it records what the
 *     library calls its own books so a canonical reference can be resolved into
 *     that library's spelling.
 *
 * Browser-safe classic script and a CommonJS module: the panel loads it with a
 * script tag, scripts/verify-bible-import.cjs with require(), so the verifier
 * exercises the code the panel runs rather than a copy of it.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSPBibleImport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ── the canon ────────────────────────────────────────────
   * 66 books, Protestant order. `code` is the OSIS/USFM three-letter id, which
   * is what a numbered module and a USFM \id line carry. */
  const CANONICAL_BOOKS = [
    { number: 1, code: 'GEN', name: 'Genesis', aliases: ['gen', 'genesis', 'ge', 'gn'] },
    { number: 2, code: 'EXO', name: 'Exodus', aliases: ['exo', 'exodus', 'ex'] },
    { number: 3, code: 'LEV', name: 'Leviticus', aliases: ['lev', 'leviticus', 'le', 'lv'] },
    { number: 4, code: 'NUM', name: 'Numbers', aliases: ['num', 'numbers', 'nu', 'nm', 'nb'] },
    { number: 5, code: 'DEU', name: 'Deuteronomy', aliases: ['deu', 'deuteronomy', 'dt', 'deut'] },
    { number: 6, code: 'JOS', name: 'Joshua', aliases: ['jos', 'joshua', 'josh', 'js'] },
    { number: 7, code: 'JDG', name: 'Judges', aliases: ['jdg', 'judges', 'judg', 'jg'] },
    { number: 8, code: 'RUT', name: 'Ruth', aliases: ['rut', 'ruth', 'ru', 'rth'] },
    { number: 9, code: '1SA', name: '1 Samuel', aliases: ['1sa', '1 samuel', '1sam', '1s'] },
    { number: 10, code: '2SA', name: '2 Samuel', aliases: ['2sa', '2 samuel', '2sam', '2s'] },
    { number: 11, code: '1KI', name: '1 Kings', aliases: ['1ki', '1 kings', '1kg', '1k'] },
    { number: 12, code: '2KI', name: '2 Kings', aliases: ['2ki', '2 kings', '2kg', '2k'] },
    { number: 13, code: '1CH', name: '1 Chronicles', aliases: ['1ch', '1 chronicles', '1chr'] },
    { number: 14, code: '2CH', name: '2 Chronicles', aliases: ['2ch', '2 chronicles', '2chr'] },
    { number: 15, code: 'EZR', name: 'Ezra', aliases: ['ezr', 'ezra', 'ez'] },
    { number: 16, code: 'NEH', name: 'Nehemiah', aliases: ['neh', 'nehemiah', 'ne'] },
    { number: 17, code: 'EST', name: 'Esther', aliases: ['est', 'esther', 'es'] },
    { number: 18, code: 'JOB', name: 'Job', aliases: ['job', 'jb'] },
    { number: 19, code: 'PSA', name: 'Psalms', aliases: ['psa', 'psalms', 'psalm', 'ps'] },
    { number: 20, code: 'PRO', name: 'Proverbs', aliases: ['pro', 'proverbs', 'prov', 'pr'] },
    { number: 21, code: 'ECC', name: 'Ecclesiastes', aliases: ['ecc', 'ecclesiastes', 'eccl', 'ec'] },
    { number: 22, code: 'SNG', name: 'Song of Solomon', aliases: ['sng', 'song of solomon', 'song of songs', 'song', 'so', 'canticles'] },
    { number: 23, code: 'ISA', name: 'Isaiah', aliases: ['isa', 'isaiah', 'is'] },
    { number: 24, code: 'JER', name: 'Jeremiah', aliases: ['jer', 'jeremiah', 'jr'] },
    { number: 25, code: 'LAM', name: 'Lamentations', aliases: ['lam', 'lamentations', 'la'] },
    { number: 26, code: 'EZK', name: 'Ezekiel', aliases: ['ezk', 'ezekiel', 'eze', 'ezek'] },
    { number: 27, code: 'DAN', name: 'Daniel', aliases: ['dan', 'daniel', 'dn', 'da'] },
    { number: 28, code: 'HOS', name: 'Hosea', aliases: ['hos', 'hosea', 'ho'] },
    { number: 29, code: 'JOL', name: 'Joel', aliases: ['jol', 'joel', 'jl'] },
    { number: 30, code: 'AMO', name: 'Amos', aliases: ['amo', 'amos', 'am'] },
    { number: 31, code: 'OBA', name: 'Obadiah', aliases: ['oba', 'obadiah', 'ob'] },
    { number: 32, code: 'JON', name: 'Jonah', aliases: ['jon', 'jonah', 'jnh'] },
    { number: 33, code: 'MIC', name: 'Micah', aliases: ['mic', 'micah', 'mc'] },
    { number: 34, code: 'NAM', name: 'Nahum', aliases: ['nam', 'nahum', 'na'] },
    { number: 35, code: 'HAB', name: 'Habakkuk', aliases: ['hab', 'habakkuk', 'hb'] },
    { number: 36, code: 'ZEP', name: 'Zephaniah', aliases: ['zep', 'zephaniah', 'zp'] },
    { number: 37, code: 'HAG', name: 'Haggai', aliases: ['hag', 'haggai', 'hg'] },
    { number: 38, code: 'ZEC', name: 'Zechariah', aliases: ['zec', 'zechariah', 'zc'] },
    { number: 39, code: 'MAL', name: 'Malachi', aliases: ['mal', 'malachi', 'ml'] },
    { number: 40, code: 'MAT', name: 'Matthew', aliases: ['mat', 'matthew', 'mt'] },
    { number: 41, code: 'MRK', name: 'Mark', aliases: ['mrk', 'mark', 'mk', 'mar'] },
    { number: 42, code: 'LUK', name: 'Luke', aliases: ['luk', 'luke', 'lk'] },
    { number: 43, code: 'JHN', name: 'John', aliases: ['jhn', 'john', 'jn', 'joh'] },
    { number: 44, code: 'ACT', name: 'Acts', aliases: ['act', 'acts', 'ac'] },
    { number: 45, code: 'ROM', name: 'Romans', aliases: ['rom', 'romans', 'ro', 'rm'] },
    { number: 46, code: '1CO', name: '1 Corinthians', aliases: ['1co', '1 corinthians', '1cor', '1c'] },
    { number: 47, code: '2CO', name: '2 Corinthians', aliases: ['2co', '2 corinthians', '2cor', '2c'] },
    { number: 48, code: 'GAL', name: 'Galatians', aliases: ['gal', 'galatians', 'ga'] },
    { number: 49, code: 'EPH', name: 'Ephesians', aliases: ['eph', 'ephesians', 'ep'] },
    { number: 50, code: 'PHP', name: 'Philippians', aliases: ['php', 'philippians', 'phi', 'pp'] },
    { number: 51, code: 'COL', name: 'Colossians', aliases: ['col', 'colossians', 'cl'] },
    { number: 52, code: '1TH', name: '1 Thessalonians', aliases: ['1th', '1 thessalonians', '1thess', '1t'] },
    { number: 53, code: '2TH', name: '2 Thessalonians', aliases: ['2th', '2 thessalonians', '2thess', '2t'] },
    { number: 54, code: '1TI', name: '1 Timothy', aliases: ['1ti', '1 timothy', '1tim', '1tm'] },
    { number: 55, code: '2TI', name: '2 Timothy', aliases: ['2ti', '2 timothy', '2tim', '2tm'] },
    { number: 56, code: 'TIT', name: 'Titus', aliases: ['tit', 'titus', 'ti'] },
    { number: 57, code: 'PHM', name: 'Philemon', aliases: ['phm', 'philemon', 'phlm', 'pm'] },
    { number: 58, code: 'HEB', name: 'Hebrews', aliases: ['heb', 'hebrews', 'hb'] },
    { number: 59, code: 'JAS', name: 'James', aliases: ['jas', 'james', 'jm'] },
    { number: 60, code: '1PE', name: '1 Peter', aliases: ['1pe', '1 peter', '1pet', '1p'] },
    { number: 61, code: '2PE', name: '2 Peter', aliases: ['2pe', '2 peter', '2pet', '2p'] },
    { number: 62, code: '1JN', name: '1 John', aliases: ['1jn', '1 john', '1j'] },
    { number: 63, code: '2JN', name: '2 John', aliases: ['2jn', '2 john', '2j'] },
    { number: 64, code: '3JN', name: '3 John', aliases: ['3jn', '3 john', '3j'] },
    { number: 65, code: 'JUD', name: 'Jude', aliases: ['jud', 'jude', 'jd'] },
    { number: 66, code: 'REV', name: 'Revelation', aliases: ['rev', 'revelation', 're', 'apocalypse'] },
  ];

  /* ── text helpers ─────────────────────────────────────────*/

  function decodeXmlEntities(val) {
    return String(val == null ? '' : val)
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/&#(\d+);/g, (whole, code) => {
        const value = Number(code);
        return Number.isFinite(value) && value > 0 && value < 0x110000 ? String.fromCodePoint(value) : whole;
      });
  }

  function stripTags(val) {
    return decodeXmlEntities(String(val == null ? '' : val))
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseXmlAttributes(attrString) {
    const attrs = {};
    const regex = /([a-zA-Z0-9_:-]+)=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
    let match = null;
    while ((match = regex.exec(attrString))) {
      const key = match[1].toLowerCase();
      const value = match[2] !== undefined ? match[2] : match[3] !== undefined ? match[3] : match[4];
      attrs[key] = decodeXmlEntities(value);
    }
    return attrs;
  }

  function fold(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      /* Combining marks are letters in Indic, Arabic and Hebrew scripts: the
         vowel signs of Sinhala 'මාක්' (Mark) and 'මීකා' (Micah) are marks, and
         stripping them collapsed both to 'ම ක'. Latin accents are already gone
         from the NFD pass above. */
      .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* ── book matching ────────────────────────────────────────*/

  function matchCanonicalBook(identifier) {
    if (!identifier) return null;
    const str = String(identifier).trim();
    if (!str) return null;
    /* Only an all-digit value is a book number. parseInt("1 Samuel") is 1, which
       used to map the books of Samuel to Genesis and Exodus. */
    if (/^\d+$/.test(str)) {
      const num = parseInt(str, 10);
      if (num >= 1 && num <= 66) return CANONICAL_BOOKS[num - 1];
    }
    const lower = str.toLowerCase().trim();
    /* A name answers first: 'JUDGES' shortened to three letters is 'JUD', the
       code for Jude, which is how the book of Judges resolved to Jude. */
    const named = CANONICAL_BOOKS.find((b) => b.name.toLowerCase() === lower || b.aliases.includes(lower));
    if (named) return named;

    /* What is left is an identifier a code can read: 'PSA23' and '1SA1' carry a
       chapter number after the code, which is what lets three letters be a book
       there and nowhere else. */
    const clean = str.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return CANONICAL_BOOKS.find((b) => b.code === clean)
      || (/^\d/.test(clean.slice(3)) ? CANONICAL_BOOKS.find((b) => b.code === clean.slice(0, 3)) : null);
  }

  /* ── language tables ──────────────────────────────────────*/

  function bookTables() {
    if (typeof module === 'object' && module.exports) {
      try { return require('./bible-book-translations.js').BIBLE_BOOK_TRANSLATIONS; } catch (_) { return {}; }
    }
    const shared = (typeof globalThis !== 'undefined' && globalThis.BSP_BIBLE_BOOK_TRANSLATIONS) || {};
    return shared;
  }

  const LANG_ALIASES = { french: 'fr', 'français': 'fr', francais: 'fr', hindi: 'hi' };

  /* The named languages a file's own title gives away. These patterns are
     distinctive phrases, so they are safe to look for in the text as well. */
  const LANGUAGE_PATTERNS = [
    /* 'yor' alone matched 'Nyoro' and 'New York'; the language's own name and
       its Bible title are distinctive enough. */
    { key: 'yoruba', patterns: ['yoruba', 'yorùbá', 'bibeli mimo'] },
    { key: 'french', patterns: ['french', 'français', 'francais', ' segond', ' ostervald', 'lsg'] },
    { key: 'spanish', patterns: ['spanish', 'español', 'espanol', ' reina', ' valera', 'rvr'] },
    /* Traditional Chinese has its own table (創世記, 約翰福音). Studio's list
       sends 繁體 and 'Chinese Traditional' to the simplified table, so a
       traditional Bible imported with simplified names; these patterns come
       first so the right table wins. */
    { key: 'chinese_traditional', patterns: ['traditional chinese', 'chinese traditional', '繁體', '繁体', '正體', '正体', 'zh-tw', 'zh_tw', 'zh-hk', 'zh_hk'] },
    { key: 'chinese', patterns: ['chinese', '中文', '汉语', '漢語', '简体', 'simplified', 'zh-cn', 'zh_cn', '和合本'] },
    { key: 'german', patterns: ['german', 'deutsch', 'luther'] },
    { key: 'portuguese', patterns: ['portuguese', 'português', 'portugues', 'almeida'] },
    { key: 'tagalog', patterns: ['tagalog', 'filipino', 'ang biblia'] },
    { key: 'russian', patterns: ['russian', 'русский', 'синодальный'] },
    { key: 'swahili', patterns: ['swahili', 'kiswahili', 'biblia takatifu'] },
    { key: 'amharic', patterns: ['amharic', 'አማርኛ'] },
    { key: 'arabic', patterns: ['arabic', 'العربية'] },
    { key: 'hindi', patterns: ['hindi', 'हिंदी', 'हिन्दी'] },
    { key: 'igbo', patterns: ['igbo'] },
    { key: 'hausa', patterns: ['hausa'] },
    { key: 'zulu', patterns: ['zulu', 'ibhayibheli'] },
    /* Table keys that carry an underscore are written with a space in a title
       ('Tok Pisin Bible'); Studio's detector only looks for the underscored key
       and returns null, or matches the shorter 'gaelic' key and gives a Scots
       Gaelic Bible English book names. */
    { key: 'scots_gaelic', patterns: ['scots gaelic', 'gàidhlig', 'gaidhlig'] },
    { key: 'northern_sotho', patterns: ['northern sotho', 'sepedi', 'sesotho sa lebowa'] },
    { key: 'tok_pisin', patterns: ['tok pisin'] },
    { key: 'nigerian_pidgin', patterns: ['nigerian pidgin'] },
    { key: 'liberian_kreyol', patterns: ['liberian kreyol', 'liberian creole'] },
    { key: 'mauritian_creole', patterns: ['mauritian creole', 'morisyen'] },
    { key: 'iu_mien', patterns: ['iu mien', 'iumien'] },
  ];

  /* The language a file's own metadata names, without reading its verse text.
     Studio scans the first 4000 characters of the file, which finds a language
     named in a JSON field or an XML attribute but also matches ordinary words
     in scripture ('more' is a Gur language in the table) and book names
     ('Hebrews' contains 'hebrew', 'hebrajams' contains 'braj'), renaming a
     whole Bible to the wrong language. Reading only the metadata keeps the
     first and drops the second. */
  function languageMetadataHint(text) {
    const body = typeof text === 'string' ? text.slice(0, 4000) : '';
    if (!body) return '';
    const trimmed = body.trimStart();
    const parts = [];
    if (trimmed.startsWith('<')) {
      const withoutDecl = trimmed
        .replace(/^<\?xml[\s\S]*?\?>\s*/i, '')
        .replace(/^(?:<!--[\s\S]*?-->\s*)+/, '');
      const rootMatch = withoutDecl.match(/^<([a-zA-Z][\w:-]*)\b([^>]*)>/);
      if (rootMatch) {
        const attrs = parseXmlAttributes(rootMatch[2] || '');
        ['translation', 'biblename', 'title', 'name', 'language', 'lang', 'abbreviation', 'abbrev'].forEach((key) => {
          if (attrs[key]) parts.push(attrs[key]);
        });
      }
      const firstBook = withoutDecl.search(/<(?:biblebook|book|b|div|chapter|c)\b/i);
      const head = firstBook === -1 ? withoutDecl : withoutDecl.slice(0, firstBook);
      const titleMatch = head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
      if (titleMatch) parts.push(stripTags(titleMatch[1]));
      const metaRegex = /<(language|lang|description)\b[^>]*>([\s\S]*?)<\/\1>/gi;
      let metaMatch = null;
      while ((metaMatch = metaRegex.exec(head))) parts.push(stripTags(metaMatch[2]));
      return parts.join(' ');
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const fieldRegex = /"(?:language|lang|name|id|abbreviation|title)"\s*:\s*"([^"]{1,120})"/gi;
      let fieldMatch = null;
      while ((fieldMatch = fieldRegex.exec(body))) parts.push(fieldMatch[1]);
      return parts.join(' ');
    }
    if (trimmed.startsWith('\\')) {
      body.split(/\r?\n/).forEach((line) => {
        const match = line.match(/^\\mt\d?\s+(.+)$/);
        if (match) parts.push(match[1].trim());
      });
      return parts.join(' ');
    }
    return '';
  }

  /* Which language a library is in. The named patterns are looked for in the
     title and in the file's metadata, because they are phrases no other
     language uses. A bare table key is only looked for in the title and
     metadata: several of the 227 keys are ordinary English words ('more' is a
     Gur language here), and matching those against verse text renamed an
     English Bible's books. */
  function detectBibleLanguage(text, nameHint) {
    const hint = String(nameHint == null ? '' : nameHint);
    const metadata = languageMetadataHint(text);
    const haystack = `${hint} ${metadata}`.toLowerCase();
    for (const entry of LANGUAGE_PATTERNS) {
      if (entry.patterns.some((p) => haystack.includes(p))) return entry.key;
    }
    const tables = bookTables();
    if (!haystack.trim()) return null;
    for (const langKey of Object.keys(tables)) {
      /* Short keys are real languages too (Fon, Ewe, Edo, Ika, Lao, Luo, Tiv,
         Twi, MSL, and the fr/hi table aliases); the word boundary keeps 'edo'
         out of 'Toledo' and 'hi' out of 'chhattisgarhi'. */
      if (langKey.length >= 2 && new RegExp(`(^|[^\\p{L}])${langKey.toLowerCase()}($|[^\\p{L}])`, 'u').test(haystack)) return langKey;
    }
    return null;
  }

  function tableForLanguage(detectedLang) {
    if (!detectedLang) return null;
    const tables = bookTables();
    const targetKey = LANG_ALIASES[detectedLang.toLowerCase()] || detectedLang;
    return tables[targetKey] || tables[targetKey.toLowerCase()] || null;
  }

  function resolveLocalizedBookName(extractedName, bNumber, detectedLang) {
    const translationMap = tableForLanguage(detectedLang);
    const bKey = String(bNumber);
    if (translationMap && translationMap[bKey]) return translationMap[bKey];

    const clean = stripTags(extractedName || '').trim();
    if (clean && !/^\d+$/.test(clean) && !clean.toLowerCase().startsWith('book ')) return clean;

    const canonical = CANONICAL_BOOKS[bNumber - 1];
    return canonical ? canonical.name : `Book ${bNumber}`;
  }

  /* A file's own name for a book, looked up in the one language the file was
     detected as. This runs before the English alias table because a localized
     name can be another book's English alias: Tok Pisin 'Jon' is John (43),
     while English 'Jon' is Jonah (32), and Ngambay 'Ma-lá' is Acts (44), not
     Malachi (39). The language table is the file's own vocabulary, so it wins
     when the language is known; an undetected file still reads English. */
  function localizedBookNumberInLanguage(name, language) {
    const translationMap = tableForLanguage(language);
    if (!translationMap) return null;
    const key = fold(name);
    if (!key) return null;
    const matches = [];
    Object.keys(translationMap).forEach((number) => {
      if (fold(translationMap[number]) === key) matches.push(Number(number));
    });
    return matches.length === 1 ? matches[0] : null;
  }

  /* With no language named in the file, a localized name that collides with
     another book's English alias is still placed by where it stands: Tok Pisin
     'Jon' at book 43 is John, while English 'Jon' at book 32 is Jonah. The
     lookup only answers when some table spells this exact name at this exact
     position, so an English file's own abbreviations keep their English
     meaning. */
  function localizedBookNumberAtPosition(name, position) {
    const key = fold(name);
    if (!key || !position) return null;
    const tables = bookTables();
    for (const table of Object.values(tables)) {
      const hit = Object.entries(table || {}).some(([number, localized]) => Number(number) === position && fold(localized) === key);
      if (hit) return position;
    }
    return null;
  }

  /* Two canonical books can resolve to the same label: about thirty language
     tables repeat one name for a pair (1/2 Timothy, the Peters, the Johns) and
     resolveLocalizedBookName prefers the table over the file. Writing both books
     under that key merges them, so the second book's verses land in the first and
     the book disappears from the translation. The second one keeps its English
     name instead; the same book seen twice still merges, as files that split a
     book over two elements rely on. */
  function uniqueBookName(bibleData, owners, wanted, number) {
    const owner = owners.get(wanted);
    if (owner === number) return wanted;
    if (owner === undefined && !bibleData[wanted]) {
      owners.set(wanted, number);
      return wanted;
    }
    const canonical = CANONICAL_BOOKS[number - 1];
    const english = canonical ? canonical.name : null;
    const key = english && !bibleData[english] ? english : `${wanted} ${number}`;
    owners.set(key, number);
    return key;
  }

  /* ── XML: Zefania, generic modules, OpenSong ──────────────*/

  function parseXmlBible(xmlText, fallbackId) {
    if (/<usfx\b/i.test(xmlText) || (/<c\b[^>]*\/>/i.test(xmlText) && /<v\b[^>]*\/>/i.test(xmlText))) {
      const usfx = parseUsfxXml(xmlText, fallbackId);
      if (usfx && Object.keys(usfx.bibleData).length) return usfx;
    }
    const bibleData = {};
    const localizedBookNames = [];
    const bookOwners = new Map();
    const rawCanonical = new Map();

    const bibleTagMatch = xmlText.match(/<bible\b([^>]*)>/i) || xmlText.match(/<xmlbible\b([^>]*)>/i);
    const sysAttrs = bibleTagMatch ? parseXmlAttributes(bibleTagMatch[1] || '') : {};
    const titleTagMatch = xmlText.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const name = sysAttrs.translation || sysAttrs.biblename || sysAttrs.title || sysAttrs.name
      || (titleTagMatch ? stripTags(titleTagMatch[1]) : fallbackId);
    const detectedLang = detectBibleLanguage(xmlText, name);

    const bookRegex = /<(BIBLEBOOK|book|b|div)\b([^>]*)>([\s\S]*?)<\/(?:BIBLEBOOK|book|b|div)>/gi;
    let bookMatch = null;
    let bookIndex = 1;

    while ((bookMatch = bookRegex.exec(xmlText))) {
      const tagName = bookMatch[1].toLowerCase();
      const attrString = bookMatch[2] || '';
      const bookXml = bookMatch[3] || '';

      if (tagName === 'div' && !attrString.toLowerCase().includes('type="book"') && !attrString.toLowerCase().includes('osisid')) {
        continue;
      }

      const attrs = parseXmlAttributes(attrString);
      /* Files spell the n attribute as a book name as often as a number ("1 Samuel").
         A value is a book number only when the whole value is digits, and a name in
         that attribute has to resolve as a name before the positional guess is used. */
      const numericAttr = [attrs.bnumber, attrs.number, attrs.bno, attrs.n]
        .find((value) => /^\d+$/.test(String(value == null ? '' : value).trim()));
      const bNumber = numericAttr === undefined ? null : parseInt(String(numericAttr).trim(), 10);
      const rawIdentifier = attrs.bname || attrs.name || attrs.n || attrs.osisid || attrs.id || '';
      const rawKey = fold(rawIdentifier);
      const priorCanonical = rawKey ? rawCanonical.get(rawKey) : null;
      const localizedNumber = detectedLang
        ? localizedBookNumberInLanguage(rawIdentifier, detectedLang)
        : (priorCanonical ? null : localizedBookNumberAtPosition(rawIdentifier, bookIndex));
      const canonical = (bNumber ? CANONICAL_BOOKS[bNumber - 1] : null)
        || (localizedNumber ? CANONICAL_BOOKS[localizedNumber - 1] : null)
        || priorCanonical
        || matchCanonicalBook(rawIdentifier)
        || CANONICAL_BOOKS[bookIndex - 1]
        || { name: `Book ${bookIndex}`, code: `B${bookIndex}` };
      if (rawKey && !rawCanonical.has(rawKey)) rawCanonical.set(rawKey, canonical);

      const bookNumber = canonical.number || bookIndex;
      const localizedName = uniqueBookName(
        bibleData,
        bookOwners,
        resolveLocalizedBookName(rawIdentifier, bookNumber, detectedLang),
        bookNumber
      );
      localizedBookNames.push({ number: bookNumber, code: canonical.code || `B${bookIndex}`, name: localizedName });

      if (!bibleData[localizedName]) bibleData[localizedName] = {};

      const chapterRegex = /<(CHAPTER|chapter|c)\b([^>]*)>([\s\S]*?)<\/(?:CHAPTER|chapter|c)>/gi;
      let chapterMatch = null;
      let chIndex = 1;

      while ((chapterMatch = chapterRegex.exec(bookXml))) {
        const chAttrs = parseXmlAttributes(chapterMatch[2] || '');
        const chXml = chapterMatch[3] || '';
        const cRaw = chAttrs.cnumber || chAttrs.number || chAttrs.n || chAttrs.osisid || String(chIndex);
        const cNum = String(cRaw).split('.').pop() || String(chIndex);

        if (!bibleData[localizedName][cNum]) bibleData[localizedName][cNum] = {};

        const verseRegex = /<(VERS|verse|v)\b([^>]*)>([\s\S]*?)(?:<\/(?:VERS|verse|v)>|(?=<(?:VERS|verse|v)\b))/gi;
        let verseMatch = null;
        let vIndex = 1;

        while ((verseMatch = verseRegex.exec(chXml))) {
          const vAttrs = parseXmlAttributes(verseMatch[2] || '');
          const vRaw = vAttrs.vnumber || vAttrs.number || vAttrs.n || vAttrs.osisid || String(vIndex);
          const vNum = String(vRaw).split('.').pop() || String(vIndex);
          const vText = stripTags(verseMatch[3] || '');
          if (vText) bibleData[localizedName][cNum][vNum] = vText;
          vIndex++;
        }
        chIndex++;
      }
      bookIndex++;
    }

    return { name, bibleData, localizedBookNames };
  }

  /* ── XML: USFX ────────────────────────────────────────────
   * eBible.org publishes USFX, which marks chapters and verses as milestones
   * (<c id="1"/>, <v id="1"/>text<ve/>) rather than nesting them. The generic
   * XML reader above only sees nested <c>...</c> and <v>...</v>, so a real USFX
   * file would import as empty books; this reader slices each verse from its
   * marker to <ve/> (or the next marker) and drops footnotes and cross-references
   * so only the scripture reaches the screen. */
  function stripUsfxVerseText(value) {
    return stripTags(String(value == null ? '' : value)
      .replace(/<(f|fe|x|xe|fig|rem|note|s|d|toc|h|id|ide|cl)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(f|fe|x|xe|fig|rem|note|s|d|toc|h|id|ide|cl)\b[^>]*\/>/gi, ' '));
  }

  function parseUsfxXml(xmlText, fallbackId) {
    const bibleData = {};
    const localizedBookNames = [];
    const bookOwners = new Map();
    const text = String(xmlText || '');
    const usfxTag = text.match(/<usfx\b([^>]*)>/i);
    const usfxAttrs = usfxTag ? parseXmlAttributes(usfxTag[1] || '') : {};
    const titleMatch = text.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const name = usfxAttrs.translation || usfxAttrs.title || usfxAttrs.name
      || (titleMatch ? stripTags(titleMatch[1]) : fallbackId);
    const detectedLang = detectBibleLanguage(text, name);

    const bookRegex = /<book\b([^>]*)>([\s\S]*?)<\/book>/gi;
    let bookMatch = null;
    let bookIndex = 1;
    while ((bookMatch = bookRegex.exec(text))) {
      const attrs = parseXmlAttributes(bookMatch[1] || '');
      const bookXml = bookMatch[2] || '';
      const headingMatch = bookXml.match(/<h\b[^>]*>([\s\S]*?)<\/h>/i);
      const heading = headingMatch ? stripTags(headingMatch[1]) : '';
      const idCode = String(attrs.id || attrs.osisid || '').trim();
      const canonical = matchCanonicalBook(idCode) || matchCanonicalBook(heading) || null;
      /* A book outside the canon keeps a number no canonical book owns, so the
         canon report does not mistake Tobit for the book sitting in its place. */
      const bookNumber = canonical ? canonical.number : 1000 + bookIndex;
      const rawName = heading || (canonical ? canonical.name : idCode || `Book ${bookIndex}`);

      const chapters = {};
      const chapterRegex = /<c\b([^>]*?)\/?>/gi;
      const chapterMarkers = [];
      let chapterMatch = null;
      while ((chapterMatch = chapterRegex.exec(bookXml))) {
        const cAttrs = parseXmlAttributes(chapterMatch[1] || '');
        const cId = cAttrs.id || cAttrs.n || cAttrs.number || cAttrs.cnumber || String(chapterMarkers.length + 1);
        chapterMarkers.push({ id: String(cId), tagStart: chapterMatch.index, bodyStart: chapterRegex.lastIndex });
      }
      chapterMarkers.forEach((marker, index) => {
        const bodyEnd = index + 1 < chapterMarkers.length ? chapterMarkers[index + 1].tagStart : bookXml.length;
        const chapterXml = bookXml.slice(marker.bodyStart, bodyEnd);
        const verses = {};
        const verseRegex = /<v\b([^>]*?)\/?>/gi;
        const verseMarkers = [];
        let verseMatch = null;
        while ((verseMatch = verseRegex.exec(chapterXml))) {
          const vAttrs = parseXmlAttributes(verseMatch[1] || '');
          const vId = vAttrs.id || vAttrs.n || vAttrs.number || vAttrs.vnumber || String(verseMarkers.length + 1);
          verseMarkers.push({ id: String(vId), tagStart: verseMatch.index, bodyStart: verseRegex.lastIndex });
        }
        verseMarkers.forEach((verse, vIndex) => {
          const verseEnd = vIndex + 1 < verseMarkers.length ? verseMarkers[vIndex + 1].tagStart : chapterXml.length;
          let verseXml = chapterXml.slice(verse.bodyStart, verseEnd);
          const veIndex = verseXml.search(/<ve\b[^>]*\/?>/i);
          if (veIndex !== -1) verseXml = verseXml.slice(0, veIndex);
          const vText = stripUsfxVerseText(verseXml);
          if (vText) verses[verse.id] = vText;
        });
        if (Object.keys(verses).length) chapters[marker.id] = verses;
      });

      if (!Object.keys(chapters).length) continue;
      const localizedName = uniqueBookName(
        bibleData,
        bookOwners,
        resolveLocalizedBookName(rawName, bookNumber, detectedLang),
        bookNumber
      );
      if (!localizedBookNames.some((b) => b.name === localizedName)) {
        localizedBookNames.push({
          number: canonical ? canonical.number : null,
          code: canonical ? canonical.code : `B${bookIndex}`,
          name: localizedName,
        });
      }
      if (!bibleData[localizedName]) bibleData[localizedName] = {};
      Object.keys(chapters).forEach((chapter) => {
        if (!bibleData[localizedName][chapter]) bibleData[localizedName][chapter] = {};
        Object.assign(bibleData[localizedName][chapter], chapters[chapter]);
      });
      bookIndex += 1;
    }

    return { name, bibleData, localizedBookNames };
  }

  /* ── XML: OSIS ────────────────────────────────────────────
   * An OSIS book is a <div type="book">, and OSIS nests <div type="section">
   * inside it, so a book is sliced from its own opening tag to the next book's
   * rather than to the first </div>. Chapters and verses are sliced the same
   * way, which is what keeps a sectioned OSIS file from importing as one
   * chapter. */
  function sliceElements(xmlText, isStart) {
    const slices = [];
    const regex = /<([a-zA-Z][\w:-]*)\b([^>]*?)(\/?)>/g;
    let match = null;
    while ((match = regex.exec(xmlText))) {
      if (!isStart(match[1].toLowerCase(), match[2] || '')) continue;
      slices.push({ start: match.index, bodyStart: regex.lastIndex, attrs: parseXmlAttributes(match[2] || '') });
    }
    slices.forEach((slice, index) => {
      slice.end = index + 1 < slices.length ? slices[index + 1].start : xmlText.length;
    });
    return slices;
  }

  function parseOsisXml(xmlText, fallbackId) {
    const bibleData = {};
    const localizedBookNames = [];
    const bookOwners = new Map();

    const titleMatch = xmlText.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const name = titleMatch ? stripTags(titleMatch[1]) : fallbackId;
    const detectedLang = detectBibleLanguage(xmlText, name);

    const bookSlices = sliceElements(xmlText, (tag, attrString) => {
      if (tag !== 'div') return false;
      const attrs = parseXmlAttributes(attrString);
      if (String(attrs.type || '').toLowerCase() === 'book') return true;
      return Boolean(attrs.osisid && matchCanonicalBook(attrs.osisid));
    });

    let bookIndex = 1;
    bookSlices.forEach((bookSlice) => {
      const bookXml = xmlText.slice(bookSlice.bodyStart, bookSlice.end);
      const osisId = bookSlice.attrs.osisid || bookSlice.attrs.id || '';
      const canonical = matchCanonicalBook(osisId)
        || CANONICAL_BOOKS[bookIndex - 1]
        || { name: `Book ${bookIndex}`, code: `B${bookIndex}` };

      const titleInnerMatch = bookXml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
      const rawTitle = titleInnerMatch ? stripTags(titleInnerMatch[1]) : canonical.name;
      const bookNumber = canonical.number || bookIndex;
      const localizedName = uniqueBookName(
        bibleData,
        bookOwners,
        resolveLocalizedBookName(rawTitle, bookNumber, detectedLang),
        bookNumber
      );

      localizedBookNames.push({ number: bookNumber, code: canonical.code || `B${bookIndex}`, name: localizedName });
      if (!bibleData[localizedName]) bibleData[localizedName] = {};

      const chapterSlices = sliceElements(bookXml, (tag) => tag === 'chapter');
      let chapterIndex = 1;
      chapterSlices.forEach((chapterSlice) => {
        const chapterXml = bookXml.slice(chapterSlice.bodyStart, chapterSlice.end);
        const osisRef = chapterSlice.attrs.osisid || chapterSlice.attrs.n || String(chapterIndex);
        const cNum = String(osisRef).split('.').pop() || String(chapterIndex);
        if (!bibleData[localizedName][cNum]) bibleData[localizedName][cNum] = {};

        const verseSlices = sliceElements(chapterXml, (tag) => tag === 'verse');
        let verseIndex = 1;
        verseSlices.forEach((verseSlice) => {
          const verseXml = chapterXml.slice(verseSlice.bodyStart, verseSlice.end);
          const osisVRef = verseSlice.attrs.osisid || verseSlice.attrs.n || String(verseIndex);
          const vNum = String(osisVRef).split('.').pop() || String(verseIndex);
          const vText = stripTags(verseXml);
          if (vText) bibleData[localizedName][cNum][vNum] = vText;
          verseIndex++;
        });
        chapterIndex++;
      });
      bookIndex++;
    });

    return { name, bibleData, localizedBookNames };
  }

  /* ── USFM / USFX ──────────────────────────────────────────
   * Line markers: \id names the book, \h and \toc2 its heading, \c the chapter,
   * \v the verse. A verse's text runs on across the lines that follow it until
   * the next marker, which is how real USFM wraps, and inline markers (\add,
   * \w, footnotes) are stripped so only the words reach the screen. */
  function stripUsfmMarkers(text) {
    return String(text || '')
      .replace(/\\f\b[\s\S]*?\\f\*/g, ' ')
      .replace(/\\x\b[\s\S]*?\\x\*/g, ' ')
      .replace(/\\w\s+([^|\\]*)(?:\|[^\\]*)?\\w\*/g, '$1')
      .replace(/\\\+?[a-z0-9]+\*?/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseUsfmText(usfmText, fallbackId) {
    const bibleData = {};
    const localizedBookNames = [];
    const bookOwners = new Map();
    const detectedLang = detectBibleLanguage(usfmText, fallbackId);

    const lines = String(usfmText || '').split(/\r?\n/);
    let currentBookName = '';
    let currentBookKey = '';
    let currentBookCanonical = null;
    let currentChapter = '';
    let currentVerse = '';
    let bookIndex = 1;

    /* A book is named when its first chapter or verse opens, and the name goes
       through uniqueBookName so two books a file spells alike stay two books
       (Studio's USFM reader merges them). */
    const startBook = () => {
      if (currentBookKey) return;
      const bookNumber = currentBookCanonical ? currentBookCanonical.number : bookIndex;
      const wanted = currentBookName
        || resolveLocalizedBookName(currentBookCanonical ? currentBookCanonical.name : '', bookNumber, detectedLang);
      currentBookKey = uniqueBookName(bibleData, bookOwners, wanted, bookNumber);
      if (!localizedBookNames.some((b) => b.name === currentBookKey)) {
        localizedBookNames.push({
          number: currentBookCanonical ? currentBookCanonical.number : bookIndex,
          code: currentBookCanonical ? currentBookCanonical.code : `B${bookIndex}`,
          name: currentBookKey,
        });
        bookIndex += 1;
      }
      if (!bibleData[currentBookKey]) bibleData[currentBookKey] = {};
    };

    const appendVerse = (text) => {
      const clean = stripUsfmMarkers(text);
      if (!clean || !currentBookKey || !currentChapter || !currentVerse) return;
      if (!bibleData[currentBookKey]) bibleData[currentBookKey] = {};
      if (!bibleData[currentBookKey][currentChapter]) bibleData[currentBookKey][currentChapter] = {};
      const existing = bibleData[currentBookKey][currentChapter][currentVerse];
      bibleData[currentBookKey][currentChapter][currentVerse] = existing ? `${existing} ${clean}` : clean;
    };

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line) continue;

      if (line.startsWith('\\id ')) {
        const code = (line.split(/\s+/)[1] || '').toUpperCase();
        currentBookCanonical = matchCanonicalBook(code) || CANONICAL_BOOKS[bookIndex - 1] || { name: code, code };
        currentBookName = resolveLocalizedBookName(currentBookCanonical.name, currentBookCanonical.number || bookIndex, detectedLang);
        currentBookKey = '';
        currentChapter = '';
        currentVerse = '';
        continue;
      }
      if (line.startsWith('\\h ') || line.startsWith('\\toc2 ') || line.startsWith('\\toc1 ')) {
        const heading = stripUsfmMarkers(line.replace(/^\\[a-z0-9]+\s+/, '')).trim();
        if (heading && !currentBookKey) {
          currentBookName = resolveLocalizedBookName(heading, currentBookCanonical ? currentBookCanonical.number : bookIndex, detectedLang);
        }
        continue;
      }
      if (line.startsWith('\\c ')) {
        startBook();
        currentChapter = (line.split(/\s+/)[1] || '1').replace(/[^\d]/g, '') || '1';
        currentVerse = '';
        if (!bibleData[currentBookKey][currentChapter]) bibleData[currentBookKey][currentChapter] = {};
        continue;
      }
      if (line.startsWith('\\v ')) {
        startBook();
        const rest = line.slice(3);
        const parts = rest.split(/\s+/);
        currentVerse = String(parts[0] || '').replace(/[^\d]/g, '');
        appendVerse(parts.slice(1).join(' '));
        continue;
      }
      if (line.startsWith('\\')) {
        /* A paragraph or poetry marker carries text after it that belongs to the
           verse already open; a bare marker carries none. */
        const rest = line.replace(/^\\\+?[a-z0-9]+\*?\s*/i, '');
        if (rest && !/^\\/.test(rest)) appendVerse(rest);
        continue;
      }
      appendVerse(line);
    }

    return { name: fallbackId, bibleData, localizedBookNames };
  }

  /* ── CSV ──────────────────────────────────────────────────
   * The shape most Bible software exports: one row per verse with a header
   * naming the columns. The header may use the usual aliases in any order, and
   * a field may be quoted, because verse text carries commas. */
  function parseCsvFieldRows(csvText) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    const text = String(csvText || '').replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 1; } else { quoted = false; }
        } else field += ch;
        continue;
      }
      if (ch === '"') { quoted = true; continue; }
      if (ch === ',') { row.push(field); field = ''; continue; }
      if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i += 1;
        row.push(field); field = '';
        if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
        row = [];
        continue;
      }
      field += ch;
    }
    row.push(field);
    if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
    return rows;
  }

  function parseCsvBible(csvText, fallbackId) {
    const bibleData = {};
    const localizedBookNames = [];
    const bookOwners = new Map();
    const rows = parseCsvFieldRows(csvText);
    const header = (rows.shift() || []).map((cell) => String(cell).trim().toLowerCase());

    const columnOf = (...names) => header.findIndex((cell) => names.includes(cell));
    const bookCol = columnOf('book', 'bookname', 'book_name', 'b');
    const chapterCol = columnOf('chapter', 'ch', 'c');
    const verseCol = columnOf('verse', 'v');
    const textCol = columnOf('text', 'verse_text', 'scripture', 'content', 't');

    if (bookCol < 0 || chapterCol < 0 || verseCol < 0 || textCol < 0) {
      return {
        name: fallbackId,
        bibleData,
        localizedBookNames,
        error: 'That CSV file needs a header row naming its book, chapter, verse and text columns.',
      };
    }

    const detectedLang = detectBibleLanguage(String(csvText || '').slice(0, 4000), fallbackId);
    let bookIndex = 1;

    rows.forEach((cells) => {
      const bookName = String(cells[bookCol] || '').trim();
      const chapter = String(cells[chapterCol] || '').trim();
      const verse = String(cells[verseCol] || '').trim();
      const text = stripTags(String(cells[textCol] || '').trim());
      if (!bookName || !chapter || !verse || !text) return;

      const localizedNumber = detectedLang
        ? localizedBookNumberInLanguage(bookName, detectedLang)
        : localizedBookNumberAtPosition(bookName, bookIndex);
      const canonical = (localizedNumber ? CANONICAL_BOOKS[localizedNumber - 1] : null)
        || matchCanonicalBook(bookName)
        || CANONICAL_BOOKS[bookIndex - 1]
        || { name: bookName, code: `B${bookIndex}` };
      const bookNumber = canonical.number || bookIndex;
      const localizedName = uniqueBookName(
        bibleData,
        bookOwners,
        resolveLocalizedBookName(bookName, bookNumber, detectedLang),
        bookNumber
      );
      if (!bibleData[localizedName]) {
        bibleData[localizedName] = {};
        localizedBookNames.push({ number: bookNumber, code: canonical.code || `B${bookIndex}`, name: localizedName });
        bookIndex += 1;
      }
      if (!bibleData[localizedName][chapter]) bibleData[localizedName][chapter] = {};
      bibleData[localizedName][chapter][verse] = text;
    });

    return { name: fallbackId, bibleData, localizedBookNames };
  }

  /* ── JSON ─────────────────────────────────────────────────*/

  function parseJsonBible(jsonObj, fallbackId) {
    const bibleData = {};
    const localizedBookNames = [];
    const bookOwners = new Map();
    let bookIndex = 1;
    const detectedLang = detectBibleLanguage(JSON.stringify(jsonObj), fallbackId);

    const root = jsonObj.books || (jsonObj.versions && jsonObj.versions[fallbackId]) || jsonObj.bible || jsonObj;

    if (typeof root === 'object' && root && !Array.isArray(root)) {
      Object.keys(root).forEach((bName) => {
        const chaptersObj = root[bName];
        if (!chaptersObj || typeof chaptersObj !== 'object' || Array.isArray(chaptersObj)) return;
        const localizedNumber = detectedLang
          ? localizedBookNumberInLanguage(bName, detectedLang)
          : localizedBookNumberAtPosition(bName, bookIndex);
        const canonical = (localizedNumber ? CANONICAL_BOOKS[localizedNumber - 1] : null)
          || matchCanonicalBook(bName)
          || CANONICAL_BOOKS[bookIndex - 1]
          || { name: bName, code: `B${bookIndex}` };
        const bookNumber = canonical.number || bookIndex;
        const localizedName = uniqueBookName(
          bibleData,
          bookOwners,
          resolveLocalizedBookName(bName, bookNumber, detectedLang),
          bookNumber
        );
        localizedBookNames.push({ number: bookNumber, code: canonical.code || `B${bookIndex}`, name: localizedName });

        bibleData[localizedName] = {};
        Object.keys(chaptersObj).forEach((cNum) => {
          bibleData[localizedName][cNum] = {};
          const versesObj = chaptersObj[cNum];
          if (typeof versesObj === 'object' && versesObj) {
            Object.keys(versesObj).forEach((vNum) => {
              bibleData[localizedName][cNum][vNum] = stripTags(String(versesObj[vNum] == null ? '' : versesObj[vNum]));
            });
          }
        });
        bookIndex++;
      });
    }

    return { name: fallbackId, bibleData, localizedBookNames };
  }

  /* ── version naming ───────────────────────────────────────
   * The label an operator recognises. A file's own abbreviation wins when it has
   * one; otherwise the version named inside a longer title ("English KJV") is the
   * label, and only a title that names no version falls back to initials. */
  const BIBLE_VERSION_MAP = {
    newlivingtranslation: 'NLT',
    newlivingtranslation1996: 'NLT',
    newlivingtranslation2015: 'NLT',
    newliving: 'NLT',
    nlt: 'NLT',
    newinternationalversion: 'NIV',
    niv: 'NIV',
    kingjamesversion: 'KJV',
    kjv: 'KJV',
    newkingjamesversion: 'NKJV',
    nkjv: 'NKJV',
    englishstandardversion: 'ESV',
    esv: 'ESV',
    newamericanstandardbible: 'NASB',
    nasb: 'NASB',
    themessage: 'MSG',
    message: 'MSG',
    msg: 'MSG',
    amplifiedbible: 'AMP',
    amplified: 'AMP',
    amp: 'AMP',
    christianstandardbible: 'CSB',
    csb: 'CSB',
    holmanchristianstandardbible: 'HCSB',
    hcsb: 'HCSB',
    contemporaryenglishversion: 'CEV',
    cev: 'CEV',
    goodnewstranslation: 'GNT',
    goodnewsbible: 'GNB',
    gnt: 'GNT',
    gnb: 'GNB',
    revisedstandardversion: 'RSV',
    rsv: 'RSV',
    newrevisedstandardversion: 'NRSV',
    nrsv: 'NRSV',
    thepassiontranslation: 'TPT',
    passiontranslation: 'TPT',
    tpt: 'TPT',
    americanstandardversion: 'ASV',
    asv: 'ASV',
    darbytranslation: 'DBY',
    darby: 'DBY',
    dby: 'DBY',
    youngsliteraltranslation: 'YLT',
    ylt: 'YLT',
    louissegond: 'LSG',
    lsg: 'LSG',
    ostervald: 'OST',
    ost: 'OST',
    reinavalera: 'RVR',
    reinavalera1909: 'RVR',
    reinavalera1960: 'RVR60',
    rvr: 'RVR',
    nvi: 'NVI',
    arc: 'ARC',
    ara: 'ARA',
  };

  function shortenBibleVersionName(name) {
    if (!name || typeof name !== 'string') return name || '';
    const trimmed = name.trim();
    if (!trimmed) return trimmed;

    const normalized = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (BIBLE_VERSION_MAP[normalized]) return BIBLE_VERSION_MAP[normalized];
    const withoutYear = normalized.replace(/\d{4}$/, '');
    if (BIBLE_VERSION_MAP[withoutYear]) return BIBLE_VERSION_MAP[withoutYear];

    const parenMatch = trimmed.match(/\(([A-Za-z][A-Za-z0-9]{1,5})\)/);
    if (parenMatch) return parenMatch[1].toUpperCase();

    const withoutParenYear = trimmed.replace(/\s*\(\d{4}\)\s*/g, '').trim();
    if (/^[A-Z0-9]{2,6}$/.test(withoutParenYear)) return withoutParenYear;

    const titleWords = trimmed.split(/[^A-Za-z0-9]+/).filter(Boolean);
    const knownVersion = titleWords.map((word) => BIBLE_VERSION_MAP[word.toLowerCase()]).find(Boolean);
    if (knownVersion) return knownVersion;
    const acronymToken = titleWords.find((word) => /^[A-Z][A-Z0-9]{1,5}$/.test(word));
    if (acronymToken) return acronymToken;

    const splitWords = withoutParenYear
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/([A-Za-z]+)(\d+)/g, '$1 $2')
      .split(/[\s_\-]+/)
      .filter(Boolean);

    const cleanTokens = splitWords
      .map((token) => token.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''))
      .filter(Boolean);
    const wordTokens = cleanTokens.filter((token) => /[A-Za-z]/.test(token));
    const numberTokens = cleanTokens.filter((token) => /^\d+$/.test(token));

    if (wordTokens.length === 1 && wordTokens[0].length <= 6
      && wordTokens.length + numberTokens.length === cleanTokens.length) {
      return wordTokens[0].toUpperCase();
    }

    const initials = wordTokens.map((token) => token[0].toUpperCase()).join('');
    if (initials.length >= 2 && initials.length <= 6) return initials;

    const letters = trimmed.replace(/[^A-Za-z0-9]/g, '');
    if (letters) return letters.slice(0, 6).toUpperCase();
    return trimmed;
  }

  /* ── detection ────────────────────────────────────────────
   * The file's own bytes answer first: an Access library, a SQLite database and
   * the old EasyWorship container are all recognisable without their extension,
   * and a file renamed .xml is still a database. Only then is the extension
   * consulted, and only then the content. */
  const FORMAT_LABELS = {
    access: 'BibleShow Access library',
    sqlite: 'SQLite database',
    'legacy-ewb': 'old EasyWorship binary',
    xml: 'XML Bible',
    osis: 'OSIS XML Bible',
    usfm: 'USFM Bible',
    json: 'JSON Bible',
    csv: 'CSV Bible',
  };

  function asciiAt(bytes, offset, text) {
    if (!bytes || bytes.length < offset + text.length) return false;
    for (let i = 0; i < text.length; i += 1) {
      if (bytes[offset + i] !== text.charCodeAt(i)) return false;
    }
    return true;
  }

  function isAccessDatabase(bytes) {
    return Boolean(bytes) && bytes.length >= 19 && asciiAt(bytes, 4, 'Standard Jet DB');
  }

  function isSqliteDatabase(bytes) {
    return Boolean(bytes) && bytes.length >= 16 && asciiAt(bytes, 0, 'SQLite format 3');
  }

  function isLegacyEasyWorship(bytes) {
    return Boolean(bytes) && bytes.length >= 22 && asciiAt(bytes, 0, 'EasyWorship Bible Text');
  }

  function decodeText(bytes) {
    if (!bytes) return '';
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
    return new TextDecoder('utf-8').decode(bytes);
  }

  function extensionOf(fileName) {
    const name = String(fileName || '');
    const dot = name.lastIndexOf('.');
    return dot === -1 ? '' : name.slice(dot).toLowerCase();
  }

  function baseNameOf(fileName) {
    const name = String(fileName || '').split(/[\\/]/).pop();
    const dot = name.lastIndexOf('.');
    return dot === -1 ? name : name.slice(0, dot);
  }

  function detectFormat(bytes, fileName) {
    if (!bytes || !bytes.length) return { format: 'empty' };
    if (isAccessDatabase(bytes)) return { format: 'access' };
    if (isSqliteDatabase(bytes)) return { format: 'sqlite' };
    if (isLegacyEasyWorship(bytes)) return { format: 'legacy-ewb' };

    const ext = extensionOf(fileName);
    const head = decodeText(bytes.subarray(0, 4096));
    const trimmed = head.replace(/^\uFEFF/, '').trimStart();

    if (/^<\?xml|^<bible\b|^<xmlbible\b|^<osis\b|^<opensong\b|^<usfx\b|^<xmm\b/i.test(trimmed) || /<bible\b/i.test(head)) {
      if (/<osis\b/i.test(head) || /xmlns:osis/i.test(head)) return { format: 'osis' };
      return { format: 'xml' };
    }
    if (/^\\id\s/i.test(trimmed)) return { format: 'usfm' };
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) return { format: 'json' };

    const firstLine = trimmed.split(/\r?\n/)[0] || '';
    if (firstLine.includes(',') && /book|chapter|verse|text|scripture/i.test(firstLine)) return { format: 'csv' };

    if (ext === '.osis') return { format: 'osis' };
    if (ext === '.usfm' || ext === '.sfm') return { format: 'usfm' };
    if (ext === '.usfx' || ext === '.xml' || ext === '.xmm') return { format: 'xml' };
    if (ext === '.csv') return { format: 'csv' };
    if (ext === '.json' || ext === '.bible') return { format: 'json' };
    if (ext === '.db' || ext === '.sqlite' || ext === '.sqlite3') return { format: 'not-sqlite' };
    if (ext === '.ewb') return { format: 'not-ewb' };
    if (ext === '.bib') return { format: 'not-access' };
    return { format: 'unknown' };
  }

  /* ── refusals ─────────────────────────────────────────────
   * One message per reason, each naming what the file was. A single "unsupported
   * file" leaves an operator with a file they cannot use and no way to find out
   * why. */
  const REFUSALS = {
    empty: () => 'That file is empty, so there is no Bible in it to import.',
    'legacy-ewb': () => 'That .ewb file is in the old EasyWorship Bible format, which cannot be read. EasyWorship 6 and later save the .ewb this app imports, and XML, USFM and JSON Bibles work too.',
    'not-sqlite': () => 'That database is not a SQLite file. Export it as SQLite, XML or JSON and import it again.',
    'not-ewb': () => 'That .ewb file is not an EasyWorship Bible plugin: it is neither a SQLite plugin nor the old EasyWorship binary. Export it as XML or JSON and import it again.',
    'not-access': () => 'That .bib file is not a Microsoft Access database, so it is not a BibleShow library. Export it as XML or JSON and import it again.',
    'no-books': () => 'No valid books or verses found in Bible file.',
    'no-verse-table': () => 'That SQLite file has no verse table: expected a table with book, chapter, verse and text columns.',
    'not-bibleshow': () => 'That Access database is not a BibleShow library: it has no Bible, Structure and Info tables. Export it as XML or JSON and import it again.',
    unknown: (fileName) => {
      const ext = extensionOf(fileName);
      return `That file is not a Bible format this app reads${ext ? ` (${ext})` : ''}. Bible files are .xml, .osis, .usfx, .xmm, .usfm, .sfm, .csv, .json, .bible, .sqlite, .sqlite3, .db, .ewb and .bib.`;
    },
  };

  function refusal(reason, fileName) {
    const build = REFUSALS[reason] || REFUSALS.unknown;
    return { ok: false, reason, error: build(fileName) };
  }

  function countVerses(bibleData) {
    let total = 0;
    Object.values(bibleData || {}).forEach((chapters) => {
      Object.values(chapters || {}).forEach((verses) => {
        Object.values(verses || {}).forEach((text) => {
          if (String(text == null ? '' : text).trim()) total += 1;
        });
      });
    });
    return total;
  }

  /* ── the import ───────────────────────────────────────────
   * `bytes` is the file's content, `fileName` its name. `options` carries what
   * the panel knows: the versions already installed (`existingVersions`), which
   * of them are bundled (`bundledIds`), and whether the operator agreed to
   * replace one.
   *
   * Binary containers are read by a caller-supplied reader, because the panel
   * has no Node APIs and the Access container needs a real one:
   *   options.readSqlite(bytes)  -> { tables: [{ name, columns, rows }] }
   *   options.readAccess(bytes)  -> { info, structure, verses }
   * Both may be async. Without them a database file is refused by name. */
  async function importBibleBytes(bytes, fileName, options) {
    const opts = options || {};
    if (!bytes || !bytes.length) return refusal('empty', fileName);

    const detected = detectFormat(bytes, fileName);
    const format = detected.format;
    if (format === 'empty') return refusal('empty', fileName);
    if (format === 'legacy-ewb') return refusal('legacy-ewb', fileName);
    if (format === 'not-sqlite') return refusal('not-sqlite', fileName);
    if (format === 'not-ewb') return refusal('not-ewb', fileName);
    if (format === 'not-access') return refusal('not-access', fileName);
    if (format === 'unknown') return refusal('unknown', fileName);

    const baseId = baseNameOf(fileName).replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase() || 'CUSTOM';
    let versionId = baseId;
    let versionName = baseId;
    let abbreviation = '';
    let language = '';
    let selfNamedSuffix = '';
    let booksData = {};
    let localizedBookNames = [];
    let declaredLicense = '';

    try {
      if (format === 'access') {
        if (typeof opts.readAccess !== 'function') {
          return {
            ok: false,
            reason: 'access-reader-missing',
            error: 'That is a BibleShow Access library (.bib). Reading one needs the desktop app, which this window is not running in. Open Bible Song Pro and import it there, or export the library as XML or JSON.',
          };
        }
        const tables = await opts.readAccess(bytes);
        if (!tables) return refusal('not-bibleshow', fileName);
        const res = bibleShowData(tables, baseId);
        versionName = res.name || baseId;
        abbreviation = res.abbreviation || '';
        language = res.language || '';
        selfNamedSuffix = '_BIB';
        booksData = res.bibleData;
        localizedBookNames = res.localizedBookNames;
      } else if (format === 'sqlite') {
        if (typeof opts.readSqlite !== 'function') {
          return {
            ok: false,
            reason: 'sqlite-reader-missing',
            error: 'That is a SQLite Bible, and this window has no database reader loaded. Open Bible Song Pro and import it there, or export the library as XML or JSON.',
          };
        }
        const tables = await prepareSqliteTables(await opts.readSqlite(bytes), opts.inflate);
        const res = sqliteBibleData(tables, baseId);
        if (res.error) return { ok: false, reason: res.reason || 'sqlite', error: res.error };
        versionName = res.name || baseId;
        abbreviation = res.abbreviation || '';
        language = res.language || '';
        if (res.format === 'easyworship') selfNamedSuffix = '_EWB';
        booksData = res.bibleData;
        localizedBookNames = res.localizedBookNames;
        declaredLicense = res.license || '';
      } else {
        const content = decodeText(bytes);
        if (format === 'osis') {
          const res = parseOsisXml(content, baseId);
          versionName = res.name || baseId;
          booksData = res.bibleData;
          localizedBookNames = res.localizedBookNames;
        } else if (format === 'xml') {
          const res = parseXmlBible(content, baseId);
          versionName = res.name || baseId;
          booksData = res.bibleData;
          localizedBookNames = res.localizedBookNames;
        } else if (format === 'usfm') {
          const res = parseUsfmText(content, baseId);
          booksData = res.bibleData;
          localizedBookNames = res.localizedBookNames;
        } else if (format === 'csv') {
          const res = parseCsvBible(content, baseId);
          if (res.error) return { ok: false, reason: 'csv-header', error: res.error };
          booksData = res.bibleData;
          localizedBookNames = res.localizedBookNames;
        } else {
          let parsed = null;
          try {
            parsed = JSON.parse(content);
          } catch (err) {
            return { ok: false, reason: 'json-parse', error: `That JSON file could not be read: ${err.message || String(err)}` };
          }
          if (parsed && parsed.id) {
            const declaredId = String(parsed.id).trim().toUpperCase();
            if (declaredId) versionId = declaredId;
          }
          if (parsed && parsed.name) versionName = String(parsed.name).trim();
          if (parsed && parsed.abbreviation) abbreviation = String(parsed.abbreviation).trim();
          if (parsed && parsed.language) language = String(parsed.language).trim();
          if (parsed && parsed.license) declaredLicense = String(parsed.license).trim();
          const res = parseJsonBible(parsed, baseId);
          booksData = res.bibleData;
          localizedBookNames = res.localizedBookNames;
        }
      }
    } catch (err) {
      return { ok: false, reason: 'parse', error: `Failed to parse Bible file: ${err.message || String(err)}` };
    }

    if (!booksData || typeof booksData !== 'object' || !Object.keys(booksData).length) {
      return refusal('no-books', fileName);
    }
    /* A file can name its books and carry no verse at all — a truncated export, a
       module whose chapters are empty. That is not a Bible either, and importing it
       would put an empty translation in the version bar. */
    if (!countVerses(booksData)) return refusal('no-books', fileName);

    /* A file that names its own translation may share that name with a bundled
       one, and is kept under a suffixed id instead of being refused. */
    const existingVersions = Array.isArray(opts.existingVersions) ? opts.existingVersions : [];
    const bundledIds = opts.bundledIds instanceof Set ? opts.bundledIds
      : new Set(Array.isArray(opts.bundledIds) ? opts.bundledIds : []);
    const idCollision = existingVersions.find((v) => String(v.id || '').toLowerCase() === versionId.toLowerCase());
    const collidedWithBundled = Boolean(idCollision && (idCollision.isUser === false || bundledIds.has(idCollision.id)));
    if (collidedWithBundled) {
      if (!selfNamedSuffix) {
        return {
          ok: false,
          reason: 'bundled-id',
          error: `"${idCollision.name || idCollision.id}" is a built-in translation, so a file cannot be added under the id ${versionId}. Save it as ${versionId}_Custom (or any other name) and import it again.`,
        };
      }
      versionId = `${versionId}${selfNamedSuffix}`;
    }

    const existing = existingVersions.find((v) => String(v.id || '').toLowerCase() === versionId.toLowerCase()
      /* A suffixed plugin shares its name with the bundled translation, so
         matching on that name would point at the wrong version. */
      || (!collidedWithBundled && String(v.name || '').toLowerCase() === versionName.toLowerCase()));

    if (existing && !opts.overwrite) {
      return { ok: true, exists: true, versionId: existing.id, versionName: existing.name, format };
    }

    const canon = checkProtestantCanon(Object.keys(booksData), localizedBookNames);
    const licensing = checkImportLicensing({ id: versionId, name: versionName, abbreviation, declaredLicense });

    return {
      ok: true,
      imported: true,
      format,
      versionId,
      versionName,
      abbreviation: abbreviation || shortenBibleVersionName(versionName || versionId),
      language: language || '',
      bibleData: booksData,
      localizedBookNames,
      chapters: bibleDataToChapters(booksData, versionId, localizedBookNames),
      canon,
      licensing,
    };
  }

  /* ── the panel's chapter records ──────────────────────────
   * The panel keeps a translation as one record per chapter:
   *   { title: 'Genesis 1', content: '[Genesis 1]\n1 In the beginning…\n2 …',
   *     version, book, chapter }
   * so the verse list, the search and the projection all read one shape. `version`
   * is the version's id — the key the panel files its chapters under — not the
   * name an operator reads, because the projection looks the chapter up by it.
   * Books are ordered by the canon where the library's names say which book they
   * are, and by the library's own order after that. */
  function bibleDataToChapters(bibleData, versionId, localizedBookNames) {
    const numbers = new Map();
    (localizedBookNames || []).forEach((entry) => {
      if (entry && entry.name) numbers.set(entry.name, entry.number);
    });

    const books = Object.keys(bibleData || {});
    const ranked = books.map((book, index) => {
      const recorded = numbers.get(book);
      const canonical = recorded ? CANONICAL_BOOKS[recorded - 1] : matchCanonicalBook(book);
      return { book, index, rank: canonical ? canonical.number : 1000 + index };
    });
    ranked.sort((a, b) => (a.rank - b.rank) || (a.index - b.index));

    const chapters = [];
    ranked.forEach(({ book }) => {
      const bookChapters = bibleData[book] || {};
      const chapterKeys = Object.keys(bookChapters).sort((a, b) => {
        const na = Number(a);
        const nb = Number(b);
        if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
        return String(a).localeCompare(String(b));
      });
      chapterKeys.forEach((chapter) => {
        const verses = bookChapters[chapter] || {};
        const verseKeys = Object.keys(verses).sort((a, b) => {
          const na = Number(a);
          const nb = Number(b);
          if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
          return String(a).localeCompare(String(b));
        });
        if (!verseKeys.length) return;
        let content = `[${book} ${chapter}]\n`;
        verseKeys.forEach((verse) => {
          const text = String(verses[verse] == null ? '' : verses[verse]).trim();
          if (!text) return;
          content += `${verse} ${text}\n`;
        });
        chapters.push({ title: `${book} ${chapter}`, content, version: versionId, book, chapter });
      });
    });
    return chapters;
  }

  /* ── canon ────────────────────────────────────────────────
   * A report, not a refusal: a library carrying the Apocrypha is still a Bible
   * and its books are kept. What the check catches is a file whose books are
   * misnamed or missing, which is what an operator needs to be told about. */
  function checkProtestantCanon(bookNames, localizedBookNames) {
    const names = (bookNames || []).map((name) => String(name || '').trim()).filter(Boolean);
    /* What the import recorded about a book beats what a language table would
       guess: a library that calls Exodus "Kejadian" is not a second Genesis, and
       the Indonesian table spells Genesis that way. */
    const recorded = new Map();
    (localizedBookNames || []).forEach((entry) => {
      if (entry && entry.name && entry.number) recorded.set(String(entry.name), Number(entry.number));
    });

    const seen = new Map();
    const unknown = [];
    const duplicates = [];
    let apocrypha = 0;

    names.forEach((name) => {
      const recordedNumber = recorded.get(name);
      const canonical = recordedNumber ? CANONICAL_BOOKS[recordedNumber - 1] : matchCanonicalBook(name);
      if (!canonical) {
        /* A name no table knows is either a book outside the Protestant canon or
           a spelling nothing recognises; both are worth naming. */
        const localized = localizedBookNumberForName(name);
        if (localized) {
          if (seen.has(localized)) duplicates.push(name);
          else seen.set(localized, name);
          return;
        }
        apocrypha += 1;
        unknown.push(name);
        return;
      }
      if (seen.has(canonical.number)) duplicates.push(name);
      else seen.set(canonical.number, name);
    });

    const missing = CANONICAL_BOOKS.filter((book) => !seen.has(book.number)).map((book) => book.name);
    const problems = [];
    if (unknown.length) problems.push(`${unknown.length} book(s) outside the 66-book canon: ${unknown.slice(0, 8).join(', ')}${unknown.length > 8 ? '…' : ''}`);
    if (duplicates.length) problems.push(`${duplicates.length} duplicate book(s): ${duplicates.slice(0, 8).join(', ')}`);
    if (missing.length) problems.push(`${missing.length} canonical book(s) missing: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}`);

    /* A New Testament-only library is a Bible, not a fault, so a missing book is
       reported but never raised as a warning. A book outside the canon and a book
       that appears twice are what an operator needs to be told about. */
    const warnings = problems.filter((problem) => !problem.includes('missing'));

    return {
      ok: problems.length === 0,
      books: seen.size,
      apocrypha,
      unknown,
      duplicates,
      missing,
      problems,
      warnings,
    };
  }

  function localizedBookNumberForName(name) {
    const key = fold(name);
    if (!key) return null;
    const tables = bookTables();
    const numbers = new Set();
    for (const table of Object.values(tables)) {
      const hit = Object.entries(table || {}).find(([, localized]) => fold(localized) === key);
      if (hit) numbers.add(Number(hit[0]));
    }
    /* A name two languages give to different books ('Lo' is Proverbs in Fon
       and Deuteronomy in Tok Pisin) is not evidence for either. */
    return numbers.size === 1 ? [...numbers][0] : null;
  }

  /* ── licensing ────────────────────────────────────────────
   * Which translations may be redistributed with the app, and which must never
   * be. An import is the operator's own copy, so this never refuses one: it
   * records what the file says about itself and names a copyrighted translation
   * so the operator knows the licence is theirs to hold. */
  const PUBLIC_DOMAIN_TRANSLATIONS = new Set(['ASV', 'DARBY', 'DBY', 'KJV', 'LSG', 'OST', 'RV1909', 'RVR', 'YLT']);
  const COPYRIGHTED_TRANSLATIONS = new Set([
    'NIV', 'NKJV', 'NLT', 'NASB', 'ESV', 'MSG', 'AMP', 'AMPC', 'NRSV', 'RSV',
    'CSB', 'HCSB', 'NCV', 'TLB', 'TPT', 'GNT', 'CEV', 'NET', 'NIRV', 'ERV', 'VBL',
    'OST1996', 'OSTERVALD1996',
  ]);

  function checkImportLicensing({ id, name, abbreviation, declaredLicense }) {
    const compact = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const idCode = compact(id);
    const abbreviationCode = compact(abbreviation);
    const nameCode = compact(name);

    const exact = [idCode, abbreviationCode, nameCode].find((code) => code && COPYRIGHTED_TRANSLATIONS.has(code));
    /* 'NIV_Custom' is still the NIV: an id or an abbreviation that opens with a
       copyrighted code names that translation. The full title is matched against
       the version names the naming table knows, so "New International Version
       (Test)" is caught where the initials fallback would have said "TEST". */
    const prefixed = [idCode, abbreviationCode]
      .filter((code) => code && !PUBLIC_DOMAIN_TRANSLATIONS.has(code))
      .map((code) => [...COPYRIGHTED_TRANSLATIONS].find((known) => known.length >= 3 && code.startsWith(known)))
      .find(Boolean);
    const namedInTitle = Object.keys(BIBLE_VERSION_MAP)
      .filter((key) => key.length > 4 && COPYRIGHTED_TRANSLATIONS.has(BIBLE_VERSION_MAP[key]))
      .find((key) => nameCode.includes(key.toUpperCase()));
    const copyrighted = exact || prefixed
      || (namedInTitle ? BIBLE_VERSION_MAP[namedInTitle] : null);
    const publicDomain = [idCode, abbreviationCode].some((code) => code && PUBLIC_DOMAIN_TRANSLATIONS.has(code));

    const warnings = [];
    if (copyrighted) {
      warnings.push(`This looks like ${copyrighted}, a copyrighted translation. It stays on this machine as your own copy; the licence to use it is yours to hold.`);
    }
    return {
      ok: true,
      publicDomain,
      copyrighted: copyrighted || null,
      declaredLicense: declaredLicense || '',
      warnings,
    };
  }

  /* ── SQLite and EasyWorship ───────────────────────────────
   * Both readers hand over plain tables, so what the rows mean is kept apart
   * from how the container is unpacked and can be exercised without a database
   * to hand. */
  const SQLITE_BOOK_COLUMNS = ['book_name', 'bookname', 'book', 'book_number', 'booknumber'];
  const SQLITE_TEXT_COLUMNS = ['text', 'scripture', 'verse_text', 'content'];

  function bookNameForNumber(value) {
    const canonical = CANONICAL_BOOKS.find((book) => book.number === Number(value));
    return canonical ? canonical.name : '';
  }

  function tableColumns(table) {
    return (table && table.columns ? table.columns : []).map((column) => String(column).toLowerCase());
  }

  function tableRows(table) {
    return (table && Array.isArray(table.rows) ? table.rows : []).map((row) => {
      const folded = {};
      Object.keys(row || {}).forEach((key) => { folded[String(key).toLowerCase()] = row[key]; });
      return folded;
    });
  }

  /* EasyWorship keeps a translation in a "Bible plugin": since EasyWorship 6 a
     SQLite file with a header row, a books row and a zlib stream per book. Each
     verse owns an 8-byte record in books.verse_info: the position of the verse in
     the decompressed stream (bits 10 and up) above its length, then the verse,
     chapter, book and translation numbers multiplied by 4, 4, 4 and 2. Positions
     count characters, not bytes, so the stream is decoded to a string before it is
     sliced. A 19-bit position is more than any stream needs, and the bits above it
     carry noise in some plugins. */
  const EWB_STREAM_PREFIX = 2;
  const EWB_POSITION_MASK = 0x7ffff;

  function ewbNextChapter(chapterLow, previous) {
    let packed = chapterLow + 256 * Math.floor((previous * 4) / 256);
    while (packed <= previous * 4) packed += 256;
    const chapter = packed >>> 2;
    /* A plugin that drops a whole chapter must not push every later verse into
       the wrong one: a jump of more than a few is a bad byte, not a gap. */
    return chapter > previous + 5 ? previous + 1 : chapter;
  }

  function ewbChapterText(verseInfo, streamText) {
    const records = [];
    for (let at = 0; at + 8 <= verseInfo.length; at += 8) {
      const packed = (verseInfo[at] | (verseInfo[at + 1] << 8)
        | (verseInfo[at + 2] << 16) | (verseInfo[at + 3] << 24)) >>> 0;
      const versePacked = verseInfo[at + 4] + ((verseInfo[at + 5] & 0x03) << 8);
      records.push({
        start: ((packed >>> 10) & EWB_POSITION_MASK) + EWB_STREAM_PREFIX,
        verse: versePacked >>> 2,
        chapterLow: (verseInfo[at + 5] - (versePacked >>> 8)) & 0xff,
      });
    }

    const chapters = {};
    let chapter = 0;
    let chapterLow = -1;
    records.forEach((record, index) => {
      if (!chapter || record.chapterLow !== chapterLow) {
        chapter = chapter ? ewbNextChapter(record.chapterLow, chapter) : Math.max(1, record.chapterLow >>> 2);
        chapterLow = record.chapterLow;
      }
      /* The next verse's position ends this one, and the last runs to the end of
         the stream. The record's own length is no help: EasyWorship lets it
         overflow into the position bits on verses longer than 1023 characters. */
      const end = index + 1 < records.length ? records[index + 1].start : streamText.length;
      const text = streamText.slice(record.start, Math.max(record.start, end)).replace(/\s+/g, ' ').trim();
      if (!text) return;
      if (!chapters[chapter]) chapters[chapter] = {};
      chapters[chapter][String(Math.max(1, record.verse))] = text;
    });
    return chapters;
  }

  /* A zlib stream, inflated. The browser and Node spell this differently and
     neither spelling is available in the other, so the one that exists is used. */
  async function inflateBytes(bytes) {
    if (typeof module === 'object' && module.exports) {
      const zlib = require('zlib');
      return zlib.inflateSync(Buffer.from(bytes)).toString('utf8');
    }
    const stream = new DecompressionStream('deflate');
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const chunks = [];
    let failure = null;
    const reading = (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.length) chunks.push(value);
        }
      } catch (err) {
        failure = err;
      }
    })();
    try {
      /* Feed in chunks while the reader drains: Chromium's DecompressionStream
         drops buffered output past 128 KiB when it reports the trailing padding
         EasyWorship plugins carry, while Node's zlib.inflateSync ignores it. */
      const chunkSize = 16384;
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        await writer.write(bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize)));
      }
      await writer.close();
    } catch (err) {
      if (!chunks.length) throw err;
    }
    await reading;
    if (!chunks.length && failure) throw failure;
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    chunks.forEach((chunk) => { out.set(chunk, offset); offset += chunk.length; });
    return new TextDecoder('utf-8').decode(out);
  }

  /* An EasyWorship plugin keeps one zlib stream per book. Inflating them is the
     only step that needs the platform, so it happens here, once, before the rows
     are read — and a stream that will not inflate is left as it is, so the reader
     refuses the file rather than importing an empty translation. */
  async function prepareSqliteTables(tables, inflate) {
    const list = Array.isArray(tables) ? tables : [];
    const lower = list.map((table) => String(table.name || '').toLowerCase());
    if (!['header', 'books', 'streams'].every((name) => lower.includes(name))) return list;
    const run = typeof inflate === 'function' ? inflate : inflateBytes;
    const out = [];
    for (const table of list) {
      if (String(table.name || '').toLowerCase() !== 'streams') { out.push(table); continue; }
      const rows = [];
      for (const row of table.rows || []) {
        const stream = row.stream;
        if (stream && typeof stream !== 'string') {
          try {
            rows.push({ ...row, stream: await run(stream) });
          } catch (_) {
            rows.push({ ...row, stream: '' });
          }
        } else {
          rows.push(row);
        }
      }
      out.push({ ...table, rows });
    }
    return out;
  }

  /* `tables` is [{ name, columns, rows }] with the streams already inflated to
     text by the caller, because inflating is the one part that differs between a
     browser and Node. */
  function easyWorshipData(tables, fallbackName) {
    const byName = new Map((tables || []).map((table) => [String(table.name || '').toLowerCase(), table]));
    const headerTable = byName.get('header');
    const booksTable = byName.get('books');
    const streamsTable = byName.get('streams');
    if (!headerTable || !booksTable || !streamsTable) return null;

    const header = tableRows(headerTable)[0] || {};
    const streams = new Map();
    tableRows(streamsTable).forEach((row) => {
      streams.set(Number(row.rowid), row.stream);
    });

    const bibleData = {};
    const localizedBookNames = [];
    tableRows(booksTable).forEach((row) => {
      const bookRowId = Number(row.rowid);
      const verseInfo = row.verse_info;
      const stream = streams.get(bookRowId);
      if (!verseInfo || !stream) return;

      const rawName = String(row.name || '').trim();
      /* alt_name holds the English name of a localized plugin, which is what
         places the book in the canon when the name itself is Thai or Serbian. */
      const canonical = matchCanonicalBook(String(row.alt_name || ''))
        || matchCanonicalBook(rawName)
        || (bookRowId >= 1 && bookRowId <= CANONICAL_BOOKS.length ? CANONICAL_BOOKS[bookRowId - 1] : null);
      const bookName = rawName || (canonical ? canonical.name : `Book ${bookRowId}`);

      const streamText = typeof stream === 'string' ? stream : decodeText(stream);
      const chapters = ewbChapterText(verseInfo, streamText);
      if (!Object.keys(chapters).length) return;

      /* The bilingual view pairs on the canonical number, so a localized name has
         to be recorded with it or the pairing falls back to book order. */
      if (canonical && fold(bookName) !== fold(canonical.name)) {
        localizedBookNames.push({ number: canonical.number, code: canonical.code, name: bookName });
      }
      bibleData[bookName] = chapters;
    });

    return {
      format: 'easyworship',
      name: String(header.name || '').trim() || fallbackName,
      abbreviation: String(header.abbrev_name || '').trim(),
      language: String(header.lang_code || '').trim().toLowerCase(),
      license: String(header.license || '').trim(),
      bibleData,
      localizedBookNames,
    };
  }

  /* OpenLP and friends: any table with chapter, verse, a book column and a text
     column. A names table inside the file beats our canon order, because it is
     the file's own. */
  function sqliteBibleData(tables, fallbackName) {
    const list = Array.isArray(tables) ? tables : [];
    const names = list.map((table) => String(table.name || ''));
    const lower = names.map((name) => name.toLowerCase());

    if (['header', 'books', 'streams'].every((table) => lower.includes(table))) {
      const easyWorship = easyWorshipData(list, fallbackName);
      if (easyWorship && Object.keys(easyWorship.bibleData).length) return easyWorship;
      /* The plugin's own tables are there, so this is an EasyWorship file; what
         failed is its text. Saying so is the difference between an operator
         knowing the plugin is damaged and thinking the app cannot read .ewb. */
      if (easyWorship) {
        return {
          error: 'That EasyWorship Bible plugin has its text in streams this app could not decompress, so there are no verses in it to import. Re-export the plugin from EasyWorship and import it again.',
          reason: 'ewb-streams',
        };
      }
    }

    const verseTable = list.find((table) => {
      const cols = tableColumns(table);
      return cols.includes('chapter') && cols.includes('verse')
        && cols.some((column) => SQLITE_BOOK_COLUMNS.includes(column))
        && cols.some((column) => SQLITE_TEXT_COLUMNS.includes(column));
    });
    if (!verseTable) {
      return {
        error: 'That SQLite file has no verse table: expected a table with book, chapter, verse and text columns.',
        reason: 'no-verse-table',
      };
    }

    const bookNames = new Map();
    list.forEach((table) => {
      if (table === verseTable) return;
      const cols = tableColumns(table);
      const numberCol = ['book_number', 'booknumber', 'number'].find((column) => cols.includes(column));
      const nameCol = ['book_name', 'bookname', 'name'].find((column) => cols.includes(column));
      if (!numberCol || !nameCol) return;
      tableRows(table).forEach((row) => {
        const number = Number(row[numberCol]);
        const name = String(row[nameCol] || '').trim();
        if (Number.isFinite(number) && name) bookNames.set(number, name);
      });
    });

    const cols = tableColumns(verseTable);
    const bookCol = SQLITE_BOOK_COLUMNS.find((column) => cols.includes(column));
    const textCol = SQLITE_TEXT_COLUMNS.find((column) => cols.includes(column));
    const bibleData = {};
    const localizedBookNames = [];
    tableRows(verseTable).forEach((row) => {
      const bookValue = String(row[bookCol] == null ? '' : row[bookCol]).trim();
      const numbered = /^\d+$/.test(bookValue);
      const book = numbered
        ? (bookNames.get(Number(bookValue)) || bookNameForNumber(bookValue) || bookValue)
        : bookValue;
      const chapter = String(row.chapter == null ? '' : row.chapter).trim().replace(/\.0+$/, '');
      const verse = String(row.verse == null ? '' : row.verse).trim().replace(/\.0+$/, '');
      const text = String(row[textCol] == null ? '' : row[textCol]).replace(/\s+/g, ' ').trim();
      if (!book || !chapter || !verse || !text) return;
      if (!bibleData[book]) bibleData[book] = {};
      if (!bibleData[book][chapter]) bibleData[book][chapter] = {};
      bibleData[book][chapter][verse] = text;
      if (numbered && bookNames.has(Number(bookValue)) && !localizedBookNames.some((b) => b.name === book)) {
        const canonical = CANONICAL_BOOKS.find((b) => b.number === Number(bookValue));
        localizedBookNames.push({ number: canonical ? canonical.number : null, code: canonical ? canonical.code : '', name: book });
      }
    });

    /* The translation's own name, when a metadata table carries one. */
    let name = '';
    list.forEach((table) => {
      if (name) return;
      const tableCols = tableColumns(table);
      if (!tableCols.includes('name') || tableCols.includes('verse')) return;
      const hit = tableRows(table).slice(0, 5)
        .map((row) => String(row.name || '').trim())
        .find((value) => value.length > 1);
      if (hit) name = hit;
    });

    return { name: name || fallbackName, bibleData, localizedBookNames };
  }

  /* ── BibleShow ────────────────────────────────────────────
   * A BibleShow library is a Microsoft Access database (.bib): the translation's
   * details in Info, its books in Structure and one row per verse in Bible. The
   * Access container is unpacked by the caller; what the rows mean is here. */
  function bibleShowData({ info, structure, verses }, fallbackName) {
    const bookByPosition = new Map();
    const localizedBookNames = [];
    (structure || []).forEach((row) => {
      const position = Number(row.BibPosition);
      const name = String(row.DisplayTitle || row.ListTitle || row.FullTitle || '').trim();
      if (!Number.isFinite(position) || !name) return;
      bookByPosition.set(position, name);
      /* The bilingual view pairs on the canonical number, so a book the library
         spells its own way (Mose I for Genesis) has to be recorded with it. The
         position is BibleShow's own book number; the name is only used when the
         place is outside the canon, since a short local name can mean another
         book here (Dangme 'La' is Psalms, not Lamentations). */
      const canonical = CANONICAL_BOOKS[position - 1] || matchCanonicalBook(name) || null;
      if (canonical && fold(name) !== fold(canonical.name)) {
        localizedBookNames.push({ number: canonical.number, code: canonical.code, name });
      }
    });

    const bibleData = {};
    (verses || []).forEach((row) => {
      const book = bookByPosition.get(Number(row.Book));
      const chapter = String(row.Chapter == null ? '' : row.Chapter).trim();
      const verse = String(row.Verse == null ? '' : row.Verse).trim();
      const text = bibleShowVerseText(row.Scripture);
      if (!book || !chapter || !verse || !text) return;
      if (!bibleData[book]) bibleData[book] = {};
      if (!bibleData[book][chapter]) bibleData[book][chapter] = {};
      bibleData[book][chapter][verse] = text;
    });

    return {
      format: 'bibleshow',
      name: String((info || {}).BibleFullName || '').trim() || fallbackName,
      abbreviation: String((info || {}).BibleShortName || '').trim(),
      language: String((info || {}).Language || '').trim().toLowerCase(),
      bibleData,
      localizedBookNames,
    };
  }

  /* The verses carry inline markup — <i> emphasis, <br> and <p> line ends, <span>
     spacing — and entities. Only the words belong on screen. */
  function bibleShowVerseText(value) {
    return String(value == null ? '' : value)
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/?(?:p|div)\b[^>]*>/gi, ' ')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&(?:apos|#0?39);/gi, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* ── resolving a reference into a library's own spelling ──
   * The name a version uses for a canonical book. Its own localized spelling
   * wins, then any name that still means the book ('Psalm' for Psalms, 'Song of
   * Songs' for Song of Solomon), because a library lists its books in its own
   * order, so the book standing in a canonical place is often another book. Only
   * a language no table knows falls back to that place, and never to an entry
   * that is plainly another book. */
  function versionBookFor(books, canonical, localizedBookNames) {
    const list = Array.isArray(books) ? books : [];
    const loc = (localizedBookNames || []).find((b) => b.number === canonical.number || b.code === canonical.code);
    if (loc && list.includes(loc.name)) return loc.name;
    const named = list.find((book) => {
      const asBook = matchCanonicalBook(book);
      return Boolean(asBook) && asBook.number === canonical.number;
    });
    if (named) return named;
    const positional = list[canonical.number - 1];
    return positional && !matchCanonicalBook(positional) ? positional : null;
  }

  /* The names a translation gives its own books, as [name, folded, canonical]
     triples, longest first so a name that opens another one is not the one that
     matches. A name that is already the canonical one is left out: it needs no
     rewriting. A folded name two books share, or one that is another book's
     canonical English name, is left out too: rewriting with it could send a
     reference to the wrong book. */
  function bookAliasesForVersion(localizedBookNames) {
    const canonicalByFold = new Map(CANONICAL_BOOKS.map((book) => [fold(book.name), book.name]));
    const owners = new Map();
    (localizedBookNames || []).forEach((entry) => {
      const canonical = entry && entry.number ? CANONICAL_BOOKS[entry.number - 1] : null;
      if (!canonical || !entry.name) return;
      const folded = fold(entry.name);
      if (!folded) return;
      if (!owners.has(folded)) owners.set(folded, new Set());
      owners.get(folded).add(canonical.name);
    });
    return (localizedBookNames || [])
      .map((entry) => {
        const canonical = entry && entry.number ? CANONICAL_BOOKS[entry.number - 1] : null;
        if (!canonical || !entry.name) return null;
        const name = String(entry.name);
        const folded = fold(name);
        if (!folded || name === canonical.name) return null;
        const shared = owners.get(folded);
        if (shared && shared.size > 1) return null;
        const englishOwner = canonicalByFold.get(folded);
        if (englishOwner && englishOwner !== canonical.name) return null;
        return { name, folded, canonical: canonical.name };
      })
      .filter(Boolean)
      .sort((a, b) => b.folded.length - a.folded.length);
  }

  /* Fold a string while remembering which character of the original produced
     each folded character, so a match can be cut from the original text even
     when the spelling differs in case, accents, punctuation or spacing. */
  function foldWithMap(text) {
    const source = String(text == null ? '' : text);
    const foldedChars = [];
    const offsets = [];
    let offset = 0;
    for (const cp of source) {
      const normalized = cp.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      for (const ch of normalized) {
        foldedChars.push(ch);
        offsets.push({ start: offset, end: offset + cp.length });
      }
      offset += cp.length;
    }
    let folded = '';
    const map = [];
    let pendingSpace = false;
    let pendingSpaceOffset = null;
    for (let i = 0; i < foldedChars.length; i += 1) {
      const ch = foldedChars[i];
      if (/[\p{L}\p{N}\p{M}]/u.test(ch)) {
        if (pendingSpace && folded.length) {
          folded += ' ';
          map.push(pendingSpaceOffset);
        }
        pendingSpace = false;
        folded += ch;
        map.push(offsets[i]);
      } else if (!pendingSpace) {
        pendingSpace = true;
        pendingSpaceOffset = offsets[i];
      }
    }
    return { folded, map, source };
  }

  /* A reference typed in the translation's own language — "Mose I 1:1" against a
     Dangme Bible — is rewritten into the canonical name before the grammar sees
     it, so the parser stays the English one it is and the library's own spelling
     still finds its book.
   *
   * The cut is made on the folded text and mapped back to the original, because
   * the spelling in the box can differ from the table's ('1 Mose' for '1. Mose',
   * extra spaces, lower case, accents). A name that ends in a number (Estonian
   * 'Johannese 1' is 1 John) is only taken when what follows is a reference for
   * it: 'Johannese 3:16' is John 3:16, not 3 John 16, and 'Johannese 1 1:1' is
   * 1 John 1:1. */
  function localizeReferenceInput(raw, localizedBookNames) {
    const text = String(raw == null ? '' : raw).trim();
    const aliases = bookAliasesForVersion(localizedBookNames);
    if (!aliases.length || !text) return text;
    const { folded, map, source } = foldWithMap(text);
    if (!folded) return text;
    const candidates = [];
    aliases.forEach((alias) => {
      let matchedLength = 0;
      if (folded === alias.folded) matchedLength = folded.length;
      else if (folded.startsWith(`${alias.folded} `)) matchedLength = alias.folded.length;
      if (!matchedLength) return;
      const last = map[matchedLength - 1];
      if (!last) return;
      let end = last.end;
      /* A combining mark after the last base letter belongs to that letter
         ('Nǔnywɛ́tɔ́'), not to the chapter that follows it. */
      while (end < source.length && /[\p{M}\u200d]/u.test(source[end])) end += 1;
      let rest = source.slice(end);
      /* Punctuation that belonged to the name ('1 थिस्स.', 'Massu’') sits
         between the last letter and the chapter; it is not part of the rest. */
      rest = rest.replace(/^[^\p{L}\p{N}\p{M}:]+/u, '');
      if (rest && !rest.startsWith(':')) rest = ` ${rest}`;
      const restTrim = rest.trim();
      const aliasEndsDigit = /(\d+)\s*$/.test(alias.name);
      let score = 0;
      let rewritten = '';
      if (!restTrim) {
        score = 1;
        rewritten = alias.canonical;
      } else if (/^\d/.test(restTrim)) {
        if (/^\d+\s*:/.test(restTrim)) score = 4;
        else score = (restTrim.match(/\d+/g) || []).length >= 2 ? 3 : 2;
        rewritten = `${alias.canonical}${rest}`;
      } else if (/^:/.test(restTrim) && aliasEndsDigit) {
        const trailing = alias.name.match(/(\d+)\s*$/)[1];
        score = 2.5;
        rewritten = `${alias.canonical} ${trailing}${rest}`;
      }
      if (score > 0) candidates.push({ score, length: alias.folded.length, canonical: alias.canonical, rewritten });
    });
    if (!candidates.length) return text;
    candidates.sort((a, b) => (b.score - a.score) || (b.length - a.length));
    const best = candidates[0];
    const tied = candidates.find((entry) => entry !== best && entry.score === best.score
      && entry.length === best.length && entry.canonical !== best.canonical);
    if (tied) return text;
    return best.rewritten;
  }

  return {
    CANONICAL_BOOKS,
    FORMAT_LABELS,
    PUBLIC_DOMAIN_TRANSLATIONS,
    COPYRIGHTED_TRANSLATIONS,
    matchCanonicalBook,
    fold,
    stripTags,
    decodeXmlEntities,
    detectBibleLanguage,
    resolveLocalizedBookName,
    uniqueBookName,
    parseXmlBible,
    parseUsfxXml,
    parseOsisXml,
    parseUsfmText,
    parseCsvBible,
    parseJsonBible,
    shortenBibleVersionName,
    detectFormat,
    decodeText,
    extensionOf,
    baseNameOf,
    importBibleBytes,
    bibleDataToChapters,
    checkProtestantCanon,
    countVerses,
    checkImportLicensing,
    localizedBookNumberForName,
    easyWorshipData,
    inflateBytes,
    prepareSqliteTables,
    ewbChapterText,
    ewbNextChapter,
    sqliteBibleData,
    bibleShowData,
    bibleShowVerseText,
    versionBookFor,
    bookAliasesForVersion,
    localizeReferenceInput,
  };
});
