/* Live Scripture reference detection for the control panel and the AI helper.
 *
 * Ported from Bible Song Pro Studio's live-scripture-parser.cjs,
 * verse-index-service.cjs and verse-detection-service.cjs. Parsing, book
 * aliases, spoken numbers and ranges stay in bible-reference.js; this module
 * adds the rolling reference context, the literal/phonetic transcript
 * detector and the verse index used to match quoted scripture.
 *
 * Browser-safe classic script: no Node APIs, exposes window.BSPLiveScripture.
 */
(function (root) {
  'use strict';

  const CONTEXT_EXPIRY_MS = 60000;
  const GUESS_FLOOR = 0.65;
  const MAX_SUGGESTIONS = 5;

  const K1 = 1.2;
  const B = 0.75;
  const STOPWORD_DF_RATIO = 0.12;

  const HARD_STOPWORDS = new Set([
    'the', 'and', 'that', 'unto', 'for', 'they', 'shall', 'with', 'you', 'not', 'but', 'his',
    'her', 'him', 'them', 'their', 'was', 'were', 'are', 'is', 'be', 'have', 'hath', 'had',
    'this', 'which', 'from', 'all', 'thou', 'thee', 'thy', 'ye', 'it', 'of', 'in', 'to', 'a',
    'an', 'by', 'as', 'at', 'or', 'so', 'we', 'us', 'our', 'my', 'me', 'mine', 'your', 'yours',
    'when', 'where', 'who', 'whom', 'whose', 'what', 'why', 'how', 'then', 'there', 'here',
    'now', 'just', 'also', 'will', 'would', 'could', 'should', 'can', 'may', 'must', 'said',
    'say', 'saying', 'went', 'came', 'come', 'into', 'upon', 'out', 'up', 'down', 'about'
  ]);

  const THEOLOGICAL_TERMS = new Set([
    'god', 'lord', 'jesus', 'christ', 'spirit', 'father', 'son', 'holy',
    'salvation', 'grace', 'faith', 'righteous', 'righteousness', 'covenant',
    'mercy', 'glory', 'kingdom', 'resurrection', 'cross', 'shepherd',
    'commandment', 'commandments', 'blessed', 'blessing', 'gospel', 'prayer',
    'worship', 'praise', 'redemption', 'eternal', 'life', 'light', 'darkness',
    'truth', 'peace', 'savior', 'disciple', 'apostle', 'prophet', 'repentance',
    'forgive', 'forgiveness', 'sin', 'sins', 'healed', 'healing', 'miracle',
    'testimony', 'tabernacle', 'temple', 'altar', 'sacrifice', 'lamb', 'zion',
    'israel', 'jerusalem', 'heavens', 'earth', 'creation', 'everlasting',
    'anointed', 'anointing', 'sanctified', 'justified', 'redeemed', 'begotten'
  ]);

  const BIBLICAL_LEMMAS = {
    loveth: 'love', loving: 'love', loved: 'love', loves: 'love',
    saith: 'say', saying: 'say', said: 'say', says: 'say',
    giveth: 'give', giving: 'give', gave: 'give', given: 'give', gives: 'give',
    believeth: 'believe', believing: 'believe', believed: 'believe', believes: 'believe',
    abideth: 'abide', abiding: 'abide', abode: 'abide', abides: 'abide', dwelleth: 'abide', dwells: 'abide', dwelling: 'abide',
    walketh: 'walk', walking: 'walk', walked: 'walk', walks: 'walk',
    knoweth: 'know', knowing: 'know', knew: 'know', known: 'know', knows: 'know',
    cometh: 'come', coming: 'come', came: 'come', comes: 'come',
    doeth: 'do', doing: 'do', did: 'do', done: 'do', doth: 'do',
    hath: 'have', having: 'have', had: 'have', has: 'have',
    seeketh: 'seek', seeking: 'seek', sought: 'seek', seeks: 'seek',
    leadeth: 'lead', leading: 'lead', led: 'lead', leads: 'lead',
    maketh: 'make', making: 'make', made: 'make', makes: 'make',
    heareth: 'hear', hearing: 'hear', heard: 'hear', hears: 'hear',
    speaketh: 'speak', speaking: 'speak', spoke: 'speak', spoken: 'speak', speaks: 'speak',
    judgeth: 'judge', judging: 'judge', judged: 'judge', judges: 'judge',
    standeth: 'stand', standing: 'stand', stood: 'stand', stands: 'stand',
    runneth: 'run', running: 'run', ran: 'run', runs: 'run',
    sendeth: 'send', sending: 'send', sent: 'send', sends: 'send',
    saveth: 'save', saving: 'save', saved: 'save', saves: 'save',
    healeth: 'heal', healing: 'heal', healed: 'heal', heals: 'heal'
  };

  const SERMON_FILLER_PATTERN = /\b(?:as\s+(?:the\s+)?(?:bible|scripture|word\s+of\s+god|apostle\s+paul|jesus|prophet)\s+(?:says|said|declares|tells\s+us|writes|stated)|turn\s+(?:your\s+)?(?:bibles?\s+)?to|open\s+(?:your\s+)?(?:bibles?\s+)?to|let\s+(?:us|the\s+church)\s+read|for\s+(?:the\s+)?(?:bible|scripture)\s+(?:says|states|declares)|you\s+know\s+(?:the\s+)?(?:bible|scripture)\s+says|i\s+read\s+from|we\s+read\s+in|praise\s+the\s+lord|hallelujah|amen|glory\s+to\s+god)\b/gi;

  const STANDALONE_VERSE_PATTERN = /^(?:verse|verses|v|vs|ese|versiculo|versiculos|verso|versos|verset|versets|ver)\s+(.+)$/u;
  const HOMONYM_BOOKS = new Set(['Mark', 'Job', 'Acts', 'Numbers', 'Revelation', 'Ruth', 'James', 'Judges']);
  const BIBLE_MARKER_PATTERN = /\b(book|chapter|read|reading|scripture|verse|bible|in|from|unto|turn|open)\b/;
  const CHAPTER_TRAILING_WORDS = new Set(['and', 'then', 'or', 'but', 'also', 'please', 'now', 'next', 'before', 'after', 'with', 'about']);

  /* ---------------------------------------------------------------------
   * Spoken commands
   *
   * These are not citations: they say what to do with the verse already on
   * the wall. Ported from Studio's LiveScripturePanel, where they sit beside
   * the detector for the same reason — they read the same transcript.
   * ------------------------------------------------------------------- */

  const VERSION_ALIASES = {
    KJV: ['kjv', 'king james', 'king james version', 'king james bible'],
    NKJV: ['nkjv', 'new king james', 'new king james version'],
    NASB: ['nasb', 'new american standard', 'new american standard bible'],
    NLT: ['nlt', 'new living translation', 'new living'],
    NIV: ['niv', 'new international version', 'new international'],
    ESV: ['esv', 'english standard version', 'english standard'],
    ASV: ['asv', 'american standard version', 'american standard'],
    Darby: ['dby', 'darby', 'darby translation'],
    YLT: ['ylt', 'youngs literal', 'young s literal translation'],
    /* "Louis Segond" is a French name and every local model mishears it —
       "Louis second", "Louie Second", "Louis II", "louis sagham". The
       mishearings are listed here rather than in the transcript normaliser
       because this table is the only place a version name is read, and the
       intent gate above already keeps them out of ordinary speech. */
    LSG: ['lsg', 'louis segond', 'segond', 'louis second', 'louie second', 'louis ii', 'louis sagham'],
    OST: ['ost', 'ostervald'],
    RV1909: ['rvr', 'reina valera', 'rv1909', 'valera'],
    AMP: ['amp', 'amplified', 'amplified bible']
  };

  /* The name a person would recognise, for the message that says a version is
     not installed. The id alone ("NLT") is not enough to tell an operator what
     they asked for and did not get. */
  const VERSION_LABELS = {
    KJV: 'King James Version',
    NKJV: 'New King James Version',
    NASB: 'New American Standard Bible',
    NLT: 'New Living Translation',
    NIV: 'New International Version',
    ESV: 'English Standard Version',
    ASV: 'American Standard Version',
    Darby: 'Darby Translation',
    YLT: "Young's Literal Translation",
    LSG: 'Louis Segond',
    OST: 'Ostervald',
    RV1909: 'Reina Valera 1909',
    AMP: 'Amplified Bible'
  };

  /* Spelled-out abbreviations are how several models write a version name:
     "n l t", "k j v", "n a s b". A run of single letters that joins to a
     known abbreviation is read as that abbreviation, so the alias table sees
     the same word a person said. */
  const SPELLED_ABBREVIATIONS = new Set(['kjv', 'nkjv', 'nasb', 'nlt', 'niv', 'esv', 'asv', 'dby', 'ylt', 'lsg', 'ost', 'rvr', 'amp']);

  function joinSpelledAbbreviations(text) {
    const tokens = text.split(' ');
    const out = [];
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i].length === 1 && /[a-z]/.test(tokens[i])) {
        let run = tokens[i];
        let j = i + 1;
        while (j < tokens.length && tokens[j].length === 1 && /[a-z]/.test(tokens[j]) && run.length < 5) {
          run += tokens[j];
          j += 1;
        }
        if (run.length >= 2 && SPELLED_ABBREVIATIONS.has(run)) {
          out.push(run);
          i = j - 1;
          continue;
        }
      }
      out.push(tokens[i]);
    }
    return out.join(' ');
  }

  function normalizeCommandText(value) {
    const base = String(value == null ? '' : value)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return joinSpelledAbbreviations(base);
  }

  function detectNavigationCommand(transcript) {
    const normalized = normalizeCommandText(transcript);
    if (!normalized) return '';
    if (/\b(first verse|read the first verse|go to first verse|from the beginning|start from verse one|verse one of this chapter)\b/.test(normalized)
      || normalized === 'first verse' || normalized === 'verse one') return 'first';
    if (/\b(last verse|read the last verse|go to the last verse|to the end of the chapter|final verse|read to the end)\b/.test(normalized)
      || normalized === 'last verse') return 'last';
    /* "verse" is the word the models mishear most: next first, next burst,
       next verses, previous first. The second word is allowed to be any of
       those near-misses after next/previous, and the one-verse moves people
       actually say (back one verse, one verse back, forward a verse) count
       too. */
    if (/\b(?:next|go to next|move to next|read next|the next)\s+(?:a\s+)?(?:verse|verses|first|burst|furst|vurse|worst|one)\b/.test(normalized)
      || /\b(?:next one|verse next|go forward a verse|forward a verse|one verse forward)\b/.test(normalized)
      || normalized === 'next verse' || normalized === 'next') return 'next';
    if (/\b(?:previous|prev|prior|go back|back to previous|the previous)\s+(?:a\s+)?(?:verse|verses|first|burst|furst|vurse|worst|one)\b/.test(normalized)
      || /\b(?:back one verse|one verse back|go back one verse|verse back)\b/.test(normalized)
      || normalized === 'previous verse' || normalized === 'prev verse') return 'previous';
    return '';
  }

  /* "Read from the King James" is a command, not a citation: it says which
     translation the next verse should be read from. An intent word or a
     version word has to be there before any alias is looked for, so a sermon
     that happens to say "bible" switches nothing, and the longest alias wins
     so "new king james" beats "king james".
   *
   * The candidates come from the whole table, not only from the versions that
   * are installed. That is what lets a request for a version the operator does
   * not have be answered by name — "New Living Translation is not installed" —
   * instead of doing nothing, and it is what stops "New King James Version"
   * being read as "King James Version" when NKJV is not installed: the longer
   * alias matches first and is then reported as missing, rather than the
   * shorter one matching the tail of the phrase and switching to the wrong
   * translation. `available` says which of the two the caller has. */
  function detectVersionRequest(transcript, availableVersions) {
    const normalized = normalizeCommandText(transcript);
    if (!normalized) return null;
    const hasIntent = /\b(switch|change|set|use|show|give|give me|give us|let s have|lets have|can i have|can we have|read from|read in|read|turn to|open in|open to|put up|display|bring up)\b/.test(normalized);
    const hasContext = /\b(version|translation|bible|trans)\b/.test(normalized);
    if (!hasIntent && !hasContext) return null;
    const available = Array.isArray(availableVersions) ? availableVersions : [];
    if (!available.length) return null;
    const installed = new Set();
    available.forEach((entry) => {
      const id = String(entry && entry.id != null ? entry.id : entry || '').trim();
      if (id) installed.add(id);
    });
    if (!installed.size) return null;
    const candidates = [];
    const add = (id, alias) => {
      const clean = String(alias || '').trim().toLowerCase();
      if (clean) candidates.push({ id, alias: clean });
    };
    Object.keys(VERSION_ALIASES).forEach((id) => {
      add(id, id);
      VERSION_ALIASES[id].forEach((alias) => add(id, alias));
    });
    /* An imported translation can have an id the table has never heard of, so
       its own id is a candidate too. */
    installed.forEach((id) => add(id, id));
    candidates.sort((a, b) => b.alias.length - a.alias.length);
    const match = candidates.find(({ alias }) => new RegExp(`(^|\\s)${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(normalized));
    if (!match) return null;
    return {
      versionId: match.id,
      label: VERSION_LABELS[match.id] || match.id,
      available: installed.has(match.id)
    };
  }

  function getApi() {
    return root.BSPBibleRef || null;
  }

  function normalizeQuoteText(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* The transcript as the reference parser should read it.
   *
   * The cleanup here is punctuation and the shapes a transcript arrives in; the
   * corrections a speech model needs — spoken numbers to digits, ordinals to
   * numbered books, a misheard book name back to the book — belong to
   * spoken-reference-normaliser.js, which every model's transcript goes through
   * the same way. Keeping them there is what stops a model added next year
   * needing its own special case here. */
  function normalizeTranscript(value, options) {
    const cleaned = String(value == null ? '' : value)
      .toLowerCase()
      .replace(/([a-z])\s*-\s*([a-z])/g, '$1 $2')
      .replace(/\b(?:and\s+)?that'?s\s+([a-z0-9\- ]+)$/g, 'verse $1')
      .replace(/([a-z])\s*,\s*(?=\d)/g, '$1 ')
      .replace(/,(?!\s*\d)/g, ' ')
      .replace(/[()\[\];!?.]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return cleaned;
    const normaliser = root.BSPReferenceNormaliser;
    if (!normaliser || typeof normaliser.normalize !== 'function') return cleaned;
    return normaliser.normalize(cleaned, options).text;
  }

  function numberToWords(value) {
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0 || number > 999) return '';
    const units = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
    const teens = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    if (number < 10) return units[number];
    if (number < 20) return teens[number - 10];
    if (number < 100) {
      const ten = Math.floor(number / 10);
      const unit = number % 10;
      return unit ? `${tens[ten]} ${units[unit]}` : tens[ten];
    }
    const hundred = Math.floor(number / 100);
    const rest = number % 100;
    return rest ? `${units[hundred]} hundred ${numberToWords(rest)}` : `${units[hundred]} hundred`;
  }

  function cleanSermonUtterance(text) {
    return String(text || '').replace(SERMON_FILLER_PATTERN, ' ').replace(/\s+/g, ' ').trim();
  }

  function stem(word) {
    let w = word;
    if (w.length > 5 && w.endsWith('eth')) w = w.slice(0, -3);
    else if (w.length > 5 && w.endsWith('est')) w = w.slice(0, -3);
    else if (w.length > 4 && w.endsWith('ing')) w = w.slice(0, -3);
    else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
    if (w.length > 3 && w.endsWith('i')) w = w.slice(0, -1) + 'y';
    return w;
  }

  function lemmatize(word) {
    const normalized = normalizeQuoteText(word);
    return BIBLICAL_LEMMAS[normalized] || normalized;
  }

  function tokenize(text) {
    return normalizeQuoteText(text)
      .split(/\s+/)
      .filter((word) => word.length > 2 && !HARD_STOPWORDS.has(word))
      .map(stem);
  }

  function phonetic(value) {
    return normalizeQuoteText(value)
      .replace(/\bps(?=alm)/g, 's')
      .replace(/\bph/g, 'f')
      .replace(/\bkn/g, 'n')
      .replace(/\bwr/g, 'r')
      .replace(/kh/g, 'k')
      .replace(/[aeiou]/g, '')
      .replace(/(.)\1+/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function levenshtein(left, right) {
    const row = Array.from({ length: right.length + 1 }, (_, i) => i);
    for (let i = 1; i <= left.length; i += 1) {
      let previous = row[0];
      row[0] = i;
      for (let j = 1; j <= right.length; j += 1) {
        const saved = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (left[i - 1] === right[j - 1] ? 0 : 1));
        previous = saved;
      }
    }
    return row[right.length];
  }

  function tokenizeWithOffsets(text) {
    const tokens = [];
    /* Combining marks belong to the word: Sinhala vowel signs are marks, and
       splitting them off turns 'මාක්' (Mark) into 'ම' and 'ක'. */
    const re = /[\p{L}\p{N}\p{M}]+/gu;
    let match;
    while ((match = re.exec(text)) !== null) {
      tokens.push({ text: match[0], start: match.index, end: match.index + match[0].length });
    }
    return tokens;
  }

  function buildRangeKey(ranges) {
    return (ranges || []).map((range) => [
      range.chapterStart,
      range.chapterEnd,
      range.verseStart == null ? '' : range.verseStart,
      range.verseEnd == null ? '' : range.verseEnd
    ].join(':')).join('|');
  }

  function chapterMeta(item) {
    if (!item) return null;
    let book = item.book || '';
    let chapter = item.chapter != null ? String(item.chapter) : '';
    if (!book || !chapter) {
      const title = String(item.title || '');
      const parts = title.split(' ').filter(Boolean);
      if (parts.length > 1) {
        const last = parts[parts.length - 1];
        if (/^\d+$/.test(last)) {
          chapter = chapter || last;
          book = book || parts.slice(0, -1).join(' ');
        }
      }
    }
    if (!book || !chapter) return null;
    return { book: String(book), chapter: String(chapter) };
  }

  function extractVerseExcerpt(item, verse) {
    if (!item || !Number.isFinite(Number(verse))) return '';
    const target = Number(verse);
    const lines = String(item.content || '').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const match = String(lines[i] || '').trim().match(/^(\d+)\s+(.+)$/);
      if (match && Number(match[1]) === target) return String(match[2] || '').trim();
    }
    return '';
  }

  function createDetector(options = {}) {
    const refApi = options.ref || getApi();
    if (!refApi) throw new Error('BSPLiveScripture requires BSPBibleRef');
    const contextTtlMs = Number(options.contextTtlMs) > 0 ? Number(options.contextTtlMs) : CONTEXT_EXPIRY_MS;
    const now = typeof options.now === 'function' ? options.now : () => Date.now();
    const getChapters = typeof options.getChapters === 'function' ? options.getChapters : () => null;
    const getLocalizedBookNames = typeof options.getLocalizedBookNames === 'function'
      ? options.getLocalizedBookNames
      : () => [];
    const verseIndexes = new Map();
    let referenceContext = null;
    /* The two looks a guess needs before the wall may show it. `pendingGuess`
       is a guess seen once and not yet repeated; `confirmedGuess` is the one
       the next window agreed with, which stays up while it keeps being the top
       answer. A spoken citation clears both: the operator said it, so it goes
       up at once and the guessing starts again from the next words. */
    let pendingGuess = null;
    let confirmedGuess = null;

    const chapterMarkers = refApi.CHAPTER_MARKERS instanceof Set
      ? refApi.CHAPTER_MARKERS
      : new Set(['chapter', 'chapters', 'chap', 'ch', 'capitulo', 'capitulos', 'cap']);
    const verseMarkers = refApi.VERSE_MARKERS instanceof Set
      ? refApi.VERSE_MARKERS
      : new Set(['verse', 'verses', 'v', 'vs', 'versiculo', 'versiculos', 'verso', 'versos']);
    const fillers = refApi.FILLERS instanceof Set
      ? refApi.FILLERS
      : new Set(['of', 'the', 'in', 'at', 'from']);
    const rangeConnectors = refApi.RANGE_CONNECTORS instanceof Set
      ? refApi.RANGE_CONNECTORS
      : new Set(['to', 'through', 'thru', 'until', 'unto', 'and', 'a']);

    let aliasEntriesCache = null;
    function getAliasEntries() {
      if (aliasEntriesCache) return aliasEntriesCache;
      if (typeof refApi.listBookAliases === 'function') {
        aliasEntriesCache = refApi.listBookAliases();
        return aliasEntriesCache;
      }
      const entries = [];
      const seen = new Set();
      (refApi.ALL_BOOKS || []).forEach((book) => {
        [book.name].concat(book.abbrev || []).forEach((alias) => {
          const key = refApi.normalizeBookName(alias);
          if (key && !seen.has(key)) { seen.add(key); entries.push([alias, book.name]); }
        });
      });
      aliasEntriesCache = entries;
      return aliasEntriesCache;
    }

    function localizedAliasesFor(versionId, opts) {
      if (opts && Array.isArray(opts.localizedBookNames)) return opts.localizedBookNames;
      if (!versionId) return [];
      try {
        const names = getLocalizedBookNames(versionId);
        return Array.isArray(names) ? names : [];
      } catch (_) {
        return [];
      }
    }

    function foldForVersion(value) {
      const api = root.BSPBibleImport;
      if (api && typeof api.fold === 'function') return api.fold(value);
      return String(value == null ? '' : value)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function versionAliasMap(localizedBookNames) {
      const map = new Map();
      if (!Array.isArray(localizedBookNames) || !localizedBookNames.length) return map;
      const api = root.BSPBibleImport;
      if (api && typeof api.bookAliasesForVersion === 'function') {
        api.bookAliasesForVersion(localizedBookNames).forEach((entry) => {
          if (entry && entry.folded && entry.canonical && !map.has(entry.folded)) {
            map.set(entry.folded, entry.canonical);
          }
        });
      }
      return map;
    }

    function resolveBookNameFor(versionAliases, candidate) {
      const key = foldForVersion(candidate);
      if (key && versionAliases.has(key)) return versionAliases.get(key);
      return refApi.normalizeBookName(candidate);
    }

    function validContext(versionId) {
      if (!referenceContext) return null;
      if (now() - referenceContext.at > contextTtlMs) return null;
      if (versionId && referenceContext.versionId && String(referenceContext.versionId) !== String(versionId)) return null;
      return referenceContext;
    }

    function setContext(book, chapter, versionId) {
      if (!book || !Number.isFinite(Number(chapter)) || Number(chapter) < 1) return;
      referenceContext = {
        book,
        chapter: Number(chapter),
        versionId: versionId ? String(versionId) : '',
        at: now()
      };
    }

    function clearContext() {
      referenceContext = null;
    }

    function attemptParse(book, restText) {
      const raw = `${book} ${restText}`;
      const parsed = refApi.parseReference(raw);
      if (!parsed) return null;
      if (parsed.book !== book) return null;
      return parsed;
    }

    function isAllowedRestToken(token) {
      const key = token.toLowerCase();
      if (!key) return false;
      if (/^\d+$/.test(key)) return true;
      if (/^[\d:,\-]+$/.test(key)) return true;
      if (typeof refApi.isSpokenNumberWord === 'function' && refApi.isSpokenNumberWord(key)) return true;
      if (chapterMarkers.has(key) || verseMarkers.has(key) || rangeConnectors.has(key)) return true;
      if (key === 'a' || key === 'an') return true;
      return false;
    }

    function cleanRestText(restText) {
      const pieces = String(restText || '').trim().split(/\s+/).filter(Boolean);
      const kept = [];
      pieces.forEach((piece) => {
        const cleaned = piece.replace(/^[^\p{L}\p{N}\p{M}]+/u, '').replace(/[^\p{L}\p{N}\p{M}]+$/u, '');
        if (!cleaned) return;
        const lower = cleaned.toLowerCase();
        if (isAllowedRestToken(lower)) kept.push(lower);
      });
      return kept.join(' ');
    }

    function parseBookRest(book, restText) {
      const direct = attemptParse(book, restText);
      if (direct) return direct;
      if (/\d/.test(restText) && /[a-z]/i.test(restText)) {
        const spokenRest = String(restText).replace(/\d+/g, (digits) => numberToWords(Number(digits)) || digits);
        const mixed = attemptParse(book, spokenRest);
        if (mixed) return mixed;
      }
      const lowerRest = String(restText || '').toLowerCase();
      const hasMarker = lowerRest.split(/\s+/).some((token) => verseMarkers.has(token) || chapterMarkers.has(token));
      if (!hasMarker) return null;
      const cleaned = cleanRestText(restText);
      if (!cleaned) return null;
      return attemptParse(book, cleaned);
    }

    function findChapterItem(versionId, book, chapter, localizedBookNames) {
      const chapters = getChapters(versionId);
      if (!Array.isArray(chapters) || !chapters.length) return null;
      const canonical = refApi.normalizeBookName(book);
      const wantedChapter = String(chapter);
      const localized = Array.isArray(localizedBookNames) ? localizedBookNames : [];
      const api = root.BSPBibleImport;
      let wantedLocalized = '';
      if (canonical && localized.length && api && typeof api.versionBookFor === 'function') {
        const books = [];
        chapters.forEach((item) => {
          const meta = chapterMeta(item);
          if (meta && meta.book && !books.includes(meta.book)) books.push(meta.book);
        });
        const canon = typeof api.matchCanonicalBook === 'function' ? api.matchCanonicalBook(canonical) : null;
        if (canon) wantedLocalized = api.versionBookFor(books, canon, localized) || '';
      }
      const wantedLocalizedKey = wantedLocalized ? foldForVersion(wantedLocalized) : '';
      for (let i = 0; i < chapters.length; i += 1) {
        const item = chapters[i];
        const meta = chapterMeta(item);
        if (!meta) continue;
        if (meta.chapter !== wantedChapter) continue;
        if (item.book && item.book === book) return item;
        if (wantedLocalizedKey && foldForVersion(meta.book) === wantedLocalizedKey) return item;
        const itemCanonical = refApi.normalizeBookName(meta.book);
        if (canonical && itemCanonical && canonical === itemCanonical) return item;
        if (!canonical && meta.book.toLowerCase() === String(book).toLowerCase()) return item;
      }
      return null;
    }

    function makeMatch(parsed, meta = {}) {
      const verseGiven = parsed.verseStart != null;
      const versionId = meta.versionId || '';
      const localizedBookNames = Array.isArray(meta.localizedBookNames) ? meta.localizedBookNames : [];
      const displayRef = parsed.displayRef || `${parsed.book} ${parsed.chapterStart}`;
      const match = {
        book: parsed.book,
        chapter: parsed.chapterStart,
        chapterStart: parsed.chapterStart,
        chapterEnd: parsed.chapterEnd,
        verseStart: verseGiven ? parsed.verseStart : null,
        verseEnd: verseGiven ? (parsed.verseEnd != null ? parsed.verseEnd : null) : null,
        verseGiven,
        verseNumbers: Array.isArray(parsed.verseNumbers) ? parsed.verseNumbers.slice() : undefined,
        ranges: Array.isArray(parsed.ranges) ? parsed.ranges.map((range) => ({ ...range })) : undefined,
        isRange: !!parsed.isRange,
        isVerseRange: !!parsed.isVerseRange,
        isChapterRange: !!parsed.isChapterRange,
        isList: !!parsed.isList,
        isCrossChapter: !!parsed.isCrossChapter,
        isSpoken: !!parsed.isSpoken,
        ref: displayRef,
        displayRef,
        raw: meta.raw || displayRef,
        versionId,
        reason: meta.reason || (parsed.isSpoken ? 'spoken-reference' : 'direct-reference'),
        confidence: meta.confidence != null
          ? meta.confidence
          : (verseGiven ? 1 : 0.8),
        excerpt: ''
      };
      if (meta.matchStart != null) match.matchStart = meta.matchStart;
      if (meta.matchEnd != null) match.matchEnd = meta.matchEnd;
      if (versionId) {
        const chapterItem = findChapterItem(versionId, match.book, match.chapter, localizedBookNames);
        if (chapterItem) {
          match.excerpt = extractVerseExcerpt(chapterItem, match.verseStart == null ? 1 : match.verseStart);
        }
      }
      return match;
    }

    function scanLiteralReferences(text, resolveBookName, localizedBookNames) {
      const tokens = tokenizeWithOffsets(text);
      const results = [];
      const seen = new Set();
      let literalSeen = false;
      let i = 0;

      while (i < tokens.length) {
        let matched = null;
        const maxBookWords = Math.min(6, tokens.length - i - 1);
        for (let count = maxBookWords; count >= 1 && !matched; count -= 1) {
          let contiguous = true;
          for (let j = i + 1; j < i + count; j += 1) {
            const between = text.slice(tokens[j - 1].end, tokens[j].start);
            if (!/^[\s.'\u2019-]*$/.test(between)) { contiguous = false; break; }
          }
          if (!contiguous) continue;
          const lastTokenText = tokens[i + count - 1].text;
          if (count > 1 && /^\d+$/.test(lastTokenText)
            && resolveBookName(tokens.slice(i, i + count - 1).map((token) => token.text).join(' '))) {
            continue;
          }
          const candidate = tokens.slice(i, i + count).map((token) => token.text).join(' ');
          const cleanCandidate = candidate.replace(/[.\u2019']+$/g, '').replace(/^[.\u2019']+/g, '');
          const book = resolveBookName(cleanCandidate);
          if (!book) continue;
          const restStart = i + count;
          if (restStart >= tokens.length) continue;
          const separator = text.slice(tokens[i + count - 1].end, tokens[restStart].start);
          if (!/^\s*$/.test(separator)) continue;

          let best = null;
          const maxRest = Math.min(16, tokens.length - restStart);
          for (let restCount = maxRest; restCount >= 1; restCount -= 1) {
            const lastIndex = restStart + restCount - 1;
            if (restCount < maxRest) {
              const between = text.slice(tokens[lastIndex].end, tokens[lastIndex + 1].start);
              if (!/\s/.test(between)) continue;
            }
            const restText = text.slice(tokens[restStart].start, tokens[lastIndex].end);
            const parsed = parseBookRest(book, restText);
            if (!parsed) continue;
            if (parsed.verseStart == null && restCount < maxRest) {
              const nextWord = tokens[lastIndex + 1].text.toLowerCase();
              if (!CHAPTER_TRAILING_WORDS.has(nextWord)) continue;
            }
            best = { parsed, restCount, end: tokens[lastIndex].end };
            break;
          }
          if (!best) {
            const preview = tokens.slice(restStart, Math.min(tokens.length, restStart + 4))
              .map((token) => token.text.toLowerCase());
            const looksReference = preview.some((token) => /^\d+$/.test(token)
              || (typeof refApi.isSpokenNumberWord === 'function' && refApi.isSpokenNumberWord(token))
              || verseMarkers.has(token) || chapterMarkers.has(token));
            if (looksReference) literalSeen = true;
            continue;
          }
          matched = {
            book,
            bookStart: tokens[i].start,
            bookEnd: tokens[i + count - 1].end,
            restStart,
            best
          };
        }

        if (!matched) {
          i += 1;
          continue;
        }

        literalSeen = true;
        const parsed = matched.best.parsed;
        const end = matched.best.end;
        const restRaw = text.slice(matched.restStart, tokens[matched.restStart + matched.best.restCount - 1].end);
        if (HOMONYM_BOOKS.has(parsed.book) && parsed.verseStart == null) {
          const preceding = text.slice(Math.max(0, matched.bookStart - 30), matched.bookStart);
          const hasMarker = BIBLE_MARKER_PATTERN.test(preceding)
            || restRaw.split(/\s+/).some((token) => chapterMarkers.has(token.toLowerCase()));
          if (!hasMarker) {
            i = matched.restStart + matched.best.restCount;
            continue;
          }
        }
        const key = `${parsed.book}|${parsed.chapterStart}|${parsed.chapterEnd}|${buildRangeKey(parsed.ranges)}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push(makeMatch(parsed, {
            raw: text.slice(matched.bookStart, end),
            matchStart: matched.bookStart,
            matchEnd: end,
            localizedBookNames
          }));
        }
        i = matched.restStart + matched.best.restCount;
      }

      return { references: results, literalSeen };
    }

    function findPhoneticBook(heardTokens, versionAliases) {
      const raw = heardTokens.join(' ');
      const key = phonetic(raw);
      if (!key || key.length < 3) return '';
      let bestBook = '';
      let bestScore = -Infinity;
      const aliases = getAliasEntries().slice();
      if (versionAliases && versionAliases.size) {
        versionAliases.forEach((book, folded) => aliases.push([folded, book]));
      }
      for (let i = 0; i < aliases.length; i += 1) {
        const alias = aliases[i][0];
        const book = aliases[i][1];
        const aliasKey = phonetic(alias);
        if (!aliasKey) continue;
        const distance = levenshtein(key, aliasKey);
        let score = 1 - distance / Math.max(key.length, aliasKey.length, 1);
        if (aliasKey.startsWith(key) || key.startsWith(aliasKey)) score += 0.10;
        if (distance === 0) score += 0.20;
        if (score > bestScore) { bestScore = score; bestBook = book; }
      }
      const threshold = raw.length <= 4 ? 0.85 : 0.72;
      return bestScore >= threshold ? bestBook : '';
    }

    /* The shape of the numbers a phrase says, as Studio's resolveNumberSequence
       reads it. Two groups are a chapter and a verse; three are a range only
       when a joining word sits between the second and the third. Anything else
       is a chapter and nothing more, and a guessed book may not open a chapter
       — "one two three four five six seven eight" heard "three" as Esther and
       read the next three numbers as chapter 4 verse 5. */
    function spokenNumberShape(text) {
      const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
      const groups = [];
      let current = null;
      words.forEach((word) => {
        const isNumber = /^\d+$/.test(word)
          || (typeof refApi.isSpokenNumberWord === 'function' && refApi.isSpokenNumberWord(word));
        if (isNumber) {
          if (!current) {
            current = { connector: false };
            groups.push(current);
          }
          return;
        }
        if (current && rangeConnectors.has(word)) current.connector = true;
        current = null;
      });
      return groups;
    }

    function isVerseShapedNumberSequence(text) {
      const groups = spokenNumberShape(text);
      if (groups.length === 2) return true;
      return groups.length === 3 && groups[1].connector;
    }

    function tryPhoneticDetection(text, versionId, versionAliases, localizedBookNames) {
      const tokens = tokenizeWithOffsets(text);
      if (tokens.length < 3) return null;
      const hasNumber = tokens.some((token) => {
        const word = token.text.toLowerCase();
        return /^\d+$/.test(word)
          || (typeof refApi.isSpokenNumberWord === 'function' && refApi.isSpokenNumberWord(word))
          || verseMarkers.has(word) || chapterMarkers.has(word);
      });
      if (!hasNumber) return null;

      const startMin = Math.max(0, tokens.length - 12);
      for (let start = startMin; start < tokens.length - 2; start += 1) {
        for (let count = 1; count <= Math.min(3, tokens.length - start - 2); count += 1) {
          const heardTokens = tokens.slice(start, start + count).map((token) => token.text);
          const book = findPhoneticBook(heardTokens, versionAliases);
          if (!book) continue;
          const restStart = start + count;
          const maxRest = Math.min(16, tokens.length - restStart);
          for (let restCount = maxRest; restCount >= 1; restCount -= 1) {
            const lastIndex = restStart + restCount - 1;
            if (restCount < maxRest) {
              const between = text.slice(tokens[lastIndex].end, tokens[lastIndex + 1].start);
              if (!/\s/.test(between)) continue;
            }
            const restText = text.slice(tokens[restStart].start, tokens[lastIndex].end);
            if (!isVerseShapedNumberSequence(restText)) continue;
            const parsed = parseBookRest(book, restText);
            if (!parsed || parsed.verseStart == null) continue;
            setContext(parsed.book, parsed.chapterStart, versionId);
            const match = makeMatch(parsed, {
              raw: text.slice(tokens[start].start, tokens[restStart + restCount - 1].end),
              versionId,
              reason: 'phonetic-reference',
              confidence: 0.94,
              matchStart: tokens[start].start,
              matchEnd: tokens[restStart + restCount - 1].end,
              localizedBookNames
            });
            return match;
          }
        }
      }
      return null;
    }

    function extractContextHints(text, resolveBook) {
      if (typeof refApi.extractContextualHints !== 'function') return [];
      try { return refApi.extractContextualHints(text, resolveBook) || []; } catch (_) { return []; }
    }

    function detectDirect(text, versionId, opts = {}) {
      const rawText = String(text == null ? '' : text);
      const localizedBookNames = localizedAliasesFor(versionId, opts);
      const versionAliases = versionAliasMap(localizedBookNames);
      const resolveBookName = (candidate) => resolveBookNameFor(versionAliases, candidate);
      const normalized = normalizeTranscript(rawText, { localizedBookNames });
      const hints = extractContextHints(rawText, resolveBookName);
      const contextualBooks = Array.from(new Set(hints.map((hint) => hint.book).filter(Boolean)));
      if (!normalized) {
        return { references: [], bestMatch: null, citedBooks: contextualBooks, contextualBooks, normalized, text: rawText };
      }

      let context = validContext(versionId);
      if (!context && opts.fallbackContext && typeof opts.fallbackContext === 'object') {
        const fallbackBook = resolveBookName(opts.fallbackContext.book) || String(opts.fallbackContext.book || '').trim();
        const fallbackChapter = Number(opts.fallbackContext.chapter);
        if (fallbackBook && Number.isFinite(fallbackChapter) && fallbackChapter >= 1) {
          context = { book: fallbackBook, chapter: fallbackChapter, versionId: versionId || '', at: now() };
        }
      }
      const standalone = normalized.match(STANDALONE_VERSE_PATTERN);
      if (standalone && context) {
        const parsed = parseBookRest(context.book, `${context.chapter} ${standalone[1]}`);
        if (parsed && parsed.verseStart != null) {
          setContext(parsed.book, parsed.chapterStart, versionId);
          const match = makeMatch(parsed, {
            raw: normalized,
            versionId,
            reason: 'context-verse-reference',
            confidence: 1.02,
            localizedBookNames
          });
          return {
            references: [match],
            bestMatch: match,
            citedBooks: Array.from(new Set([match.book].concat(contextualBooks))),
            contextualBooks,
            normalized,
            text: rawText
          };
        }
      }

      const scan = scanLiteralReferences(normalized, resolveBookName, localizedBookNames);
      if (scan.references.length) {
        const last = scan.references[scan.references.length - 1];
        setContext(last.book, last.chapter, versionId);
        const decorated = scan.references.map((match) => {
          const versionMatch = match;
          if (versionId && !versionMatch.versionId) versionMatch.versionId = versionId;
          if (versionId && !versionMatch.excerpt) {
            const chapterItem = findChapterItem(versionId, versionMatch.book, versionMatch.chapter, localizedBookNames);
            if (chapterItem) {
              versionMatch.excerpt = extractVerseExcerpt(chapterItem, versionMatch.verseStart == null ? 1 : versionMatch.verseStart);
            }
          }
          return versionMatch;
        });
        const bestMatch = decorated.find((match) => match.verseGiven) || decorated[0];
        const citedBooks = Array.from(new Set(decorated.map((match) => match.book).concat(contextualBooks)));
        return { references: decorated, bestMatch, citedBooks, contextualBooks, normalized, text: rawText };
      }

      if (!scan.literalSeen && opts.allowPhonetic !== false) {
        const phoneticMatch = tryPhoneticDetection(normalized, versionId, versionAliases, localizedBookNames);
        if (phoneticMatch) {
          const citedBooks = Array.from(new Set([phoneticMatch.book].concat(contextualBooks)));
          return {
            references: [phoneticMatch],
            bestMatch: phoneticMatch,
            citedBooks,
            contextualBooks,
            normalized,
            text: rawText
          };
        }
      }

      return { references: [], bestMatch: null, citedBooks: contextualBooks, contextualBooks, normalized, text: rawText };
    }

    // -----------------------------------------------------------------------
    // Verse index and quoted-scripture matching
    // -----------------------------------------------------------------------

    function buildVerseIndex(versionId, chapters) {
      const docs = [];
      const postings = new Map();
      const exactMap = new Map();
      let totalLen = 0;

      chapters.forEach((item, chapterIndex) => {
        const meta = chapterMeta(item);
        if (!meta) return;
        String(item.content || '').split('\n').forEach((line) => {
          const match = String(line || '').trim().match(/^(\d+)\s+(.+)$/);
          if (!match) return;
          const verse = Number(match[1]);
          const text = String(match[2] || '').trim();
          const normalized = normalizeQuoteText(text);
          const words = normalized.split(/\s+/).filter(Boolean);
          if (!words.length) return;
          const tokens = tokenize(text);
          const docId = docs.length;
          docs.push({
            book: meta.book,
            chapter: Number(meta.chapter),
            verse,
            text,
            normalized,
            words,
            tokens,
            len: tokens.length,
            chapterIndex
          });
          totalLen += tokens.length;
          const exactBucket = exactMap.get(normalized);
          if (exactBucket) exactBucket.push(docId);
          else exactMap.set(normalized, [docId]);
          const tf = new Map();
          tokens.forEach((token) => tf.set(token, (tf.get(token) || 0) + 1));
          tf.forEach((count, token) => {
            let list = postings.get(token);
            if (!list) { list = []; postings.set(token, list); }
            list.push([docId, count]);
          });
        });
      });

      return {
        versionId,
        source: chapters,
        size: chapters.length,
        docs,
        postings,
        exactMap,
        docCount: docs.length,
        avgLen: docs.length ? totalLen / docs.length : 0
      };
    }

    function getVerseIndex(versionId) {
      const chapters = getChapters(versionId);
      if (!Array.isArray(chapters) || !chapters.length) return null;
      const cached = verseIndexes.get(versionId);
      if (cached && cached.source === chapters && cached.size === chapters.length) return cached;
      const index = buildVerseIndex(versionId, chapters);
      verseIndexes.set(versionId, index);
      return index;
    }

    function bm25Search(index, text, limit) {
      if (!index || !index.docCount) return [];
      const queryTokens = tokenize(text);
      if (!queryTokens.length) return [];
      const queryTf = new Map();
      queryTokens.forEach((token) => queryTf.set(token, (queryTf.get(token) || 0) + 1));
      const maxDf = index.docCount * STOPWORD_DF_RATIO;
      const scores = new Map();
      let idealScore = 0;
      queryTf.forEach((_, token) => {
        const list = index.postings.get(token);
        if (!list || list.length > maxDf) return;
        const idf = Math.log(1 + (index.docCount - list.length + 0.5) / (list.length + 0.5));
        idealScore += idf * (K1 + 1);
        for (let i = 0; i < list.length; i += 1) {
          const docId = list[i][0];
          const tf = list[i][1];
          const len = index.docs[docId].len || 1;
          const avgLen = index.avgLen || 1;
          const denom = tf + K1 * (1 - B + B * (len / avgLen));
          scores.set(docId, (scores.get(docId) || 0) + idf * ((tf * (K1 + 1)) / denom));
        }
      });
      if (!scores.size) return [];
      return Array.from(scores.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, Math.max(1, Number(limit) || 10))
        .map(([docId, rawScore]) => {
          const doc = index.docs[docId];
          return {
            docId,
            book: doc.book,
            chapter: doc.chapter,
            verse: doc.verse,
            text: doc.text,
            reference: `${doc.book} ${doc.chapter}:${doc.verse}`,
            rawScore,
            score: idealScore > 0 ? Math.min(1, rawScore / idealScore) : 0
          };
        });
    }

    function quoteCandidates(index, text, opts = {}) {
      const cleanedText = cleanSermonUtterance(text);
      const normalized = normalizeQuoteText(cleanedText || text);
      const queryTokens = tokenize(cleanedText || text);
      const minimum = opts.interim ? 3 : 4;
      if (queryTokens.length < minimum) return [];

      const unique = Array.from(new Set(queryTokens));
      const uniqueLemmas = new Set(unique.map(lemmatize));
      const candidateIds = new Set();
      unique.forEach((token) => {
        const list = index.postings.get(token);
        if (list) list.forEach((entry) => candidateIds.add(entry[0]));
      });
      if (!candidateIds.size) return [];

      const queryWords = normalized.split(/\s+/).filter(Boolean);
      const queryLemmas = queryWords.map(lemmatize);
      const scored = [];

      candidateIds.forEach((docId) => {
        const doc = index.docs[docId];
        const docNormalized = doc.normalized;
        const docWords = docNormalized.split(/\s+/).filter(Boolean);
        const docLemmas = docWords.map(lemmatize);
        const docTokens = doc.tokens;
        const docSet = new Set(docTokens);
        const docLemmaSet = new Set(docTokens.map(lemmatize));

        const exactOverlap = unique.filter((token) => docSet.has(token)).length;
        const lemmaOverlap = Array.from(uniqueLemmas).filter((token) => docLemmaSet.has(token)).length;
        const overlap = Math.max(exactOverlap, lemmaOverlap);
        const theoMatches = unique.filter((token) => THEOLOGICAL_TERMS.has(token) && docLemmaSet.has(lemmatize(token))).length;
        const queryCoverage = overlap / Math.max(1, unique.length);
        const entryCoverage = overlap / Math.max(1, docSet.size);

        let maxContiguous = 0;
        for (let i = 0; i < queryWords.length; i += 1) {
          for (let j = 0; j < docWords.length; j += 1) {
            let len = 0;
            while (i + len < queryWords.length && j + len < docWords.length
              && (queryWords[i + len] === docWords[j + len] || queryLemmas[i + len] === docLemmas[j + len])) {
              len += 1;
            }
            if (len > maxContiguous) maxContiguous = len;
          }
        }

        const exact = docNormalized === normalized;
        const prefix = docNormalized.startsWith(normalized) && normalized.length >= 8;
        const contained = normalized.includes(docNormalized) && docTokens.length >= 4;
        const contiguousBonus = maxContiguous >= 4 ? 1.2 + (maxContiguous >= 6 ? 0.6 : 0) : maxContiguous >= 3 ? 0.5 : 0;
        const theologicalBonus = theoMatches * 0.35;
        const lengthPenalty = Math.max(0.5, Math.min(1.0, (queryWords.length + 2) / Math.max(docWords.length, 1)));
        const score = ((exact ? 2.8 : 0) + (prefix ? 1.8 : 0) + (contained ? 1.0 : 0)
          + contiguousBonus + theologicalBonus + queryCoverage * 0.80 + entryCoverage * 0.40) * lengthPenalty;

        if (!(exact || prefix || maxContiguous >= 4
          || (theoMatches >= 2 && overlap >= 3)
          || (overlap >= 4 && score >= (opts.interim ? 1.20 : 1.00)))) return;
        scored.push({ doc, score, exact, prefix, maxContiguous });
      });

      return scored
        .sort((a, b) => b.score - a.score)
        .slice(0, opts.limit || 6)
        .map((entry) => {
          const doc = entry.doc;
          const confidence = Math.min(0.98, entry.exact ? 0.98
            : entry.prefix ? 0.92
              : entry.maxContiguous >= 4 ? 0.88
                : 0.50 + Math.min(0.38, entry.score * 0.22));
          return {
            book: doc.book,
            chapter: doc.chapter,
            chapterStart: doc.chapter,
            chapterEnd: doc.chapter,
            verseStart: doc.verse,
            verseEnd: null,
            verseGiven: true,
            versionId: index.versionId,
            reason: entry.exact ? 'quoted-verse-exact'
              : entry.prefix ? 'quoted-verse-interim'
                : entry.maxContiguous >= 4 ? 'quoted-verse-phrase'
                  : 'quoted-verse-bm25',
            confidence,
            excerpt: doc.text,
            matchType: 'quote',
            wordOverlap: Math.max(0, Math.min(1, entry.score / 3)),
            ref: `${doc.book} ${doc.chapter}:${doc.verse}`,
            displayRef: `${doc.book} ${doc.chapter}:${doc.verse}`,
            raw: entry.exact ? doc.text : text
          };
        });
    }

    function findVerbatimMatches(index, text, versionId, opts = {}) {
      if (typeof refApi.findVerbatimQuotes !== 'function') return [];
      const hits = bm25Search(index, text, 60);
      const candidates = [];
      const seen = new Set();
      const addDoc = (doc) => {
        const key = `${doc.book}|${doc.chapter}|${doc.verse}`;
        if (seen.has(key)) return;
        seen.add(key);
        const cleaned = doc.text.replace(/[^\w\s']/g, '').toLowerCase();
        const words = cleaned.split(/\s+/).filter(Boolean);
        candidates.push({
          book: doc.book,
          chapter: doc.chapter,
          verse: doc.verse,
          text: cleaned,
          original: doc.text,
          words,
          wordSet: new Set(words)
        });
      };
      hits.forEach((hit) => addDoc(index.docs[hit.docId]));
      const normalized = normalizeQuoteText(cleanSermonUtterance(text) || text);
      const exactIds = index.exactMap.get(normalized) || [];
      exactIds.slice(0, 10).forEach((docId) => addDoc(index.docs[docId]));
      /* The BM25 top-60 is a performance cut, not a rule. A phrase whose only
         content word is common — "fear" — ranks below sixty verses that repeat
         it, so the verse it opens never reached the matcher at all and "Fear
         thou not for I am with thee" found nothing. The prefix scan is cheap
         and already built, so its docs join the pool and the four-word
         contiguous rule, not the ranking, decides what is a quote. */
      if (normalized.length >= 8) {
        for (let i = 0; i < index.docs.length && candidates.length < 400; i += 1) {
          const doc = index.docs[i];
          if (!doc.normalized || !doc.normalized.startsWith(normalized)) continue;
          const nextChar = doc.normalized.charAt(normalized.length);
          if (nextChar && nextChar !== ' ') continue;
          addDoc(doc);
        }
      }
      if (!candidates.length) return [];
      const verbatim = refApi.findVerbatimQuotes(text, null, versionId, candidates);
      return verbatim.map((hit) => ({
        book: hit.book,
        chapter: hit.chapter,
        chapterStart: hit.chapter,
        chapterEnd: hit.chapter,
        verseStart: hit.verse,
        verseEnd: null,
        verseGiven: true,
        versionId,
        reason: 'quoted-verse-verbatim',
        confidence: hit.confidence,
        excerpt: hit.text,
        matchType: hit.matchType || 'verbatim',
        wordOverlap: hit.wordOverlap,
        ref: hit.reference,
        displayRef: hit.reference,
        raw: text
      }));
    }

    function findQuotedMatches(text, versionId, opts = {}) {
      const rawText = String(text == null ? '' : text);
      if (!rawText.trim()) return [];
      const index = getVerseIndex(versionId);
      if (!index || !index.docs.length) return [];

      const cleaned = cleanSermonUtterance(rawText) || rawText;
      const normalized = normalizeQuoteText(cleaned);
      const queryWords = normalized.split(/\s+/).filter(Boolean);
      if (queryWords.length < 2) return [];
      const limit = Math.max(1, Number(opts.limit) || MAX_SUGGESTIONS);
      const allowPrefix = opts.allowPrefix !== false;
      const interim = opts.interim != null ? opts.interim : (opts.isFinal === false);

      const filterCited = (results) => {
        if (!opts.citedBooks || typeof opts.citedBooks.has !== 'function' || !opts.citedBooks.size) return results;
        return results.filter((match) => opts.citedBooks.has(match.book));
      };

      const exactIds = index.exactMap.get(normalized) || [];
      if (exactIds.length) {
        const doc = index.docs[exactIds[0]];
        const exactMatches = filterCited([{
          book: doc.book,
          chapter: doc.chapter,
          chapterStart: doc.chapter,
          chapterEnd: doc.chapter,
          verseStart: doc.verse,
          verseEnd: null,
          verseGiven: true,
          versionId,
          reason: 'quoted-verse-exact',
          confidence: 0.98,
          excerpt: doc.text,
          matchType: 'quote',
          wordOverlap: 1,
          ref: `${doc.book} ${doc.chapter}:${doc.verse}`,
          displayRef: `${doc.book} ${doc.chapter}:${doc.verse}`,
          raw: rawText
        }]);
        if (exactMatches.length) return exactMatches;
      }

      /* Studio has no separate prefix shortcut: its prefix rule lives inside
         quoteCandidates, behind the same four-token minimum as everything
         else. Ungated, this path scored any two-word phrase that happened to
         open a verse at 0.92 — the auto-project threshold — so "praise the
         lord" projected Psalm 33:2. The minimum is the whole difference. */
      const prefixTokens = tokenize(cleaned);
      if (allowPrefix && normalized.length >= 8 && prefixTokens.length >= (interim ? 3 : 4)) {
        const prefixMatches = [];
        for (let i = 0; i < index.docs.length && prefixMatches.length < limit; i += 1) {
          const doc = index.docs[i];
          if (opts.citedBooks && opts.citedBooks.size && !opts.citedBooks.has(doc.book)) continue;
          if (!doc.normalized || !doc.normalized.startsWith(normalized)) continue;
          const nextChar = doc.normalized.charAt(normalized.length);
          if (nextChar && nextChar !== ' ') continue;
          prefixMatches.push({
            book: doc.book,
            chapter: doc.chapter,
            chapterStart: doc.chapter,
            chapterEnd: doc.chapter,
            verseStart: doc.verse,
            verseEnd: null,
            verseGiven: true,
            versionId,
            reason: 'quoted-verse-interim',
            confidence: 0.92,
            excerpt: doc.text,
            matchType: 'quote',
            wordOverlap: 1,
            ref: `${doc.book} ${doc.chapter}:${doc.verse}`,
            displayRef: `${doc.book} ${doc.chapter}:${doc.verse}`,
            raw: rawText
          });
        }
        if (prefixMatches.length) return prefixMatches;
      }

      const scored = quoteCandidates(index, rawText, { interim, limit: Math.max(limit, 6) });
      const verbatim = findVerbatimMatches(index, rawText, versionId, opts);
      const byKey = new Map();
      scored.concat(verbatim).forEach((match) => {
        const key = `${match.book}|${match.chapter}|${match.verseStart}`;
        const existing = byKey.get(key);
        if (!existing || match.confidence > existing.confidence) byKey.set(key, match);
      });
      let results = Array.from(byKey.values())
        .sort((a, b) => b.confidence - a.confidence)
        .filter((match) => match.confidence >= GUESS_FLOOR);
      if (opts.citedBooks && typeof opts.citedBooks.has === 'function' && opts.citedBooks.size) {
        results = results.filter((match) => opts.citedBooks.has(match.book));
      }
      return results.slice(0, limit);
    }

    /* A guess must be seen twice in a row before it reaches the wall.

       "John 3:15" while the reader says John 3:16 is a quote match one verse
       off, and it scores 0.88, so no floor catches it. What separates it from
       the right answer is not its score, it is that it does not survive the
       next two seconds. So the first look only arms it; the second projection
       of the same verse lets it through. If the next look is a different
       verse, neither goes up.

       A spoken citation is not a guess and never waits — detectTranscript
       clears both on a citation, which is what Studio does at the same point. */
    function confirmGuess(matches) {
      const top = matches[0] || null;
      if (!top) return matches;
      const key = `${top.book}|${top.chapter}|${top.verseStart}`;
      if (confirmedGuess === key) return matches;
      if (pendingGuess && pendingGuess.key === key) {
        confirmedGuess = key;
        pendingGuess = null;
        return matches;
      }
      pendingGuess = {
        key,
        displayRef: top.displayRef || top.ref || `${top.book} ${top.chapter}:${top.verseStart}`,
        confidence: top.confidence
      };
      return [];
    }

    /* Studio's hybrid rerank, ported: reorder the candidates BM25 already
       admitted, and change nothing else.

       hybrid = 0.45 * bm25(normalised to the best hit) + 0.55 * cosine

       The confidence is deliberately left where it was. The guess floor and the
       two-look gate read that number, so the embedding half can promote a
       paraphrase but cannot add a verse the gate would have refused — the same
       property Studio's rerank has. */
    const RERANK_WEIGHTS = { bm25: 0.45, embedding: 0.55 };

    function rerankMatches(matches, queryVector, matrix) {
      if (!matches.length || !queryVector || !matrix) return matches;
      const best = matches.reduce((max, match) => Math.max(max, Number(match.confidence) || 0), 0);
      const scored = matches.map((match) => {
        const cosine = cosineFor(matrix, queryVector, match.book, match.chapter, match.verseStart);
        if (cosine == null) return { match, hybrid: null };
        const bm25 = best > 0 ? (Number(match.confidence) || 0) / best : 0;
        return { match, hybrid: RERANK_WEIGHTS.bm25 * bm25 + RERANK_WEIGHTS.embedding * cosine };
      });
      /* A candidate the matrix does not cover keeps its BM25 place rather than
         being pushed to the bottom on a number we do not have. */
      const known = scored.filter((entry) => entry.hybrid != null).sort((a, b) => b.hybrid - a.hybrid);
      if (!known.length) return matches;
      const unknown = scored.filter((entry) => entry.hybrid == null).map((entry) => entry.match);
      return known.map((entry) => entry.match).concat(unknown);
    }

    function cosineFor(matrix, queryVector, book, chapter, verse) {
      const api = root.BSPVerseEmbeddings;
      if (!api || typeof api.cosineFor !== 'function') return null;
      return api.cosineFor(matrix, queryVector, book, chapter, verse);
    }

    function detectTranscript(text, versionId, opts = {}) {
      const rawText = String(text == null ? '' : text);
      const direct = detectDirect(rawText, versionId, opts);
      if (direct.references.length) {
        pendingGuess = null;
        confirmedGuess = null;
        return {
          directMatches: direct.references,
          quotedMatches: [],
          bestMatch: direct.bestMatch,
          citedBooks: direct.citedBooks,
          contextualBooks: direct.contextualBooks,
          normalized: direct.normalized
        };
      }
      const citedBooks = new Set(direct.citedBooks || []);
      const quotedMatches = opts.includeQuoted === false
        ? []
        : findQuotedMatches(rawText, versionId, {
          interim: opts.isFinal === false,
          limit: opts.limit,
          allowPrefix: opts.allowPrefix !== false,
          citedBooks
        });
      const reranked = rerankMatches(quotedMatches, opts.queryVector, opts.matrix);
      const admitted = confirmGuess(reranked);
      return {
        directMatches: [],
        quotedMatches: admitted,
        bestMatch: admitted[0] || null,
        heldGuess: admitted.length ? null : (pendingGuess ? pendingGuess.displayRef : null),
        citedBooks: direct.citedBooks,
        contextualBooks: direct.contextualBooks,
        normalized: direct.normalized
      };
    }

    return {
      normalizeTranscript,
      detectDirect,
      findQuotedMatches,
      detectTranscript,
      bm25Search: (text, versionId, limit) => bm25Search(getVerseIndex(versionId), text, limit),
      getVerseIndex: (versionId) => getVerseIndex(versionId),
      clearContext,
      getContext: (versionId) => validContext(versionId),
      setContext
    };
  }

  const api = {
    CONTEXT_EXPIRY_MS,
    GUESS_FLOOR,
    normalizeTranscript,
    cleanSermonUtterance,
    normalizeQuoteText,
    tokenize,
    stem,
    lemmatize,
    phonetic,
    detectNavigationCommand,
    detectVersionRequest,
    createDetector
  };

  root.BSPLiveScripture = api;
  if (typeof window !== 'undefined' && window !== root) window.BSPLiveScripture = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
