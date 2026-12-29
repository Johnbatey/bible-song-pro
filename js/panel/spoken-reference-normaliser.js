/* Spoken-reference normaliser for the control panel and the AI helper.
 *
 * One layer between a transcript and the reference parser, so every speech
 * model is corrected the same way. The models do not fail the same way — one
 * drops the book name, another writes "fourteen ten" where the speaker said
 * "fourteen ten" and meant chapter 14 verse 10, another hears "Corinthians" as
 * "Corinthian" — but the correction they need is the same correction, and
 * putting it here means a model added next year is covered without a new
 * special case.
 *
 * Four passes, in this order, because each one feeds the next:
 *
 *   1. mishearings   words a model has been measured to hear instead of the
 *                    word that was said, where the word is neither a book nor
 *                    a number ("vasthen" for "verse ten").
 *   2. ordinals      "first Corinthians" -> "1 Corinthians", so a numbered book
 *                    is one spelling before anything else looks at it.
 *   3. numbers       spoken numbers to digits, using the parser's own number
 *                    grammar so "one one" stays two numbers and "twenty three"
 *                    becomes one. "chapter three verse sixteen" collapses to
 *                    "3:16".
 *   4. book names    a fuzzy match against the canon and the 227 language
 *                    tables, with a confidence floor and a position rule.
 *
 * The position rule is what keeps it honest: a correction is only made when the
 * corrected book is followed by a number. A book name with no number after it
 * cannot resolve to a verse anyway, so correcting it would be inventing a
 * reference — and "mark", "job", "acts", "numbers", "ruth", "james", "judges"
 * and "revelation" are ordinary English words that a sermon says constantly.
 *
 * Browser-safe classic script: no Node APIs, exposes window.BSPReferenceNormaliser.
 * Depends on bible-reference.js (window.BSPBibleRef) and, when the page has it,
 * bible-book-translations.js (window.BSP_BIBLE_BOOK_TRANSLATIONS).
 */
(function (root) {
  'use strict';

  function refApi() {
    return root.BSPBibleRef || null;
  }

  /* ── 1. measured mishearings ──────────────────────────────
   * Only words that are neither a book name nor a number: a book is the fuzzy
   * matcher's job and a number is the number grammar's, and a table that
   * overlaps either would fight them. Each entry is a hearing that was actually
   * observed, not a guess. */
  const MISHEARINGS = [
    /* "verse Vas is five" is a model hearing "verse five" as two words. The
       doubled marker it leaves behind is what stops the parser reading the
       range that follows, so this one is repaired before the single-word rule
       below can turn "Vas" into a second "verse". */
    [/\bverse\s+(?:vas|vass|vast|vase)\s+is\b/g, 'verse'],
    [/\bromance\b/g, 'romans'],
    [/\bvasthen\b/g, 'verse ten'],
    [/\b(?:verstain|bastain|basten)\b/g, 'verse ten'],
    [/\b(?:v[ae]s+t?s?|vess|ves|versus)\b/g, 'verse']
  ];

  /* The number words this layer will turn into digits, and no others.
   *
   * bible-reference's alias table is deliberately wider than this — it maps
   * "to" to two, "on" to one, "for" to four, "ate" to eight — because it is
   * only ever consulted on a phrase the parser already knows is a reference.
   * A transcript is not that phrase: "turn with me to first Corinthians" would
   * become "turn with me 2 1 Corinthians" and the reference would be lost. So
   * the layer reads the cardinal words and "and", which is every shape a
   * preacher says a chapter and verse in, and leaves the homophones to the
   * parser where the context makes them safe. */
  function allowedNumberWords() {
    const api = refApi();
    const words = new Set(['and', 'a', 'an']);
    if (api && api.NUMBER_WORDS) Object.keys(api.NUMBER_WORDS).forEach((word) => words.add(word));
    return words;
  }

  let _allowed = null;
  function isNumberWord(token) {
    if (!_allowed) _allowed = allowedNumberWords();
    return _allowed.has(token);
  }

  /* ── 2. ordinals ──────────────────────────────────────────*/
  const ORDINALS = {
    first: 1, '1st': 1,
    second: 2, '2nd': 2,
    third: 3, '3rd': 3,
    primera: 1, primero: 1, primer: 1,
    segunda: 2, segundo: 2,
    tercera: 3, tercero: 3
  };

  /* Spanish cardinals that can name a numbered book when they sit directly in
     front of it ("uno juan" is 1 John). They do not take the "de"/"del"
     filler that the ordinals do. */
  const CARDINAL_ORDINALS = {
    uno: 1, un: 1,
    dos: 2,
    tres: 3
  };

  /* ── 4. book names ────────────────────────────────────────
   * Books whose name is also an ordinary English word. They are only ever
   * accepted with a number directly after them, which the position rule
   * requires of every correction anyway; the set is kept so the report can say
   * which names were treated with the extra care and so a future relaxation of
   * the rule cannot quietly let them through. */
  const HOMONYM_BOOKS = new Set(['Mark', 'Job', 'Acts', 'Numbers', 'Revelation', 'Ruth', 'James', 'Judges']);

  /* A window may not begin with one of these: "of solomon" is not a book, and
     "the acts" is a phrase, not a citation. */
  const WINDOW_STOPWORDS = new Set([
    'the', 'a', 'an', 'of', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'with',
    'is', 'was', 'are', 'were', 'be', 'been', 'it', 'this', 'that', 'these', 'those',
    'he', 'she', 'they', 'we', 'you', 'i', 'his', 'her', 'their', 'our', 'my', 'your',
    'as', 'so', 'then', 'than', 'if', 'when', 'where', 'who', 'which', 'what', 'how'
  ]);

  /* Nor may a window run across one, except "of", which is the only function
     word a book name contains ("song of solomon"). Without this, "me to" is one
     letter from "ma tai" — Matthew in another language — and a transcript full
     of ordinary phrases starts naming books. */
  const INTERIOR_ALLOWED = new Set(['of']);

  const LATIN_SCRIPT = /^[\p{Script=Latin}\s\d.'’-]+$/u;

  function fold(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  /* The import layer's fold keeps combining marks, so Sinhala 'මාක්' (Mark)
     and 'මීකා' (Micah) stay different names. */
  function unicodeFold(value) {
    const api = root.BSPBibleImport;
    if (api && typeof api.fold === 'function') return api.fold(value);
    return fold(value)
      .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* The active version's own book names, folded to the canonical English book
     they mean. A name the version shares with another book, or one that is
     another book's English name, is left out by bookAliasesForVersion so a
     spoken name cannot be rewritten to the wrong book. */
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

  /* The same idea as the detector's phonetic key, kept separate because this
     one is scored against multi-word windows and the 227 tables: vowels carry
     little weight in a misheard name, but a consonant the model got wrong
     carries a lot. */
  function phonetic(value) {
    return fold(value)
      .replace(/[^a-z\s]/g, ' ')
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
    if (left === right) return 0;
    if (!left.length) return right.length;
    if (!right.length) return left.length;
    let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
    for (let i = 1; i <= left.length; i += 1) {
      const current = [i];
      for (let j = 1; j <= right.length; j += 1) {
        const cost = left[i - 1] === right[j - 1] ? 0 : 1;
        current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      }
      previous = current;
    }
    return previous[right.length];
  }

  /* How close two spellings are, 0 to 1. Letters and sound are both counted,
     because a model that hears the vowels wrong ("jawn" for "john") is closer
     than the letters suggest — but sound alone is not enough: with the vowels
     gone "exoduss" and "xudas" are the same string, and one of those is Jude.
     Letters carry the larger share, so a phonetic coincidence cannot outrank a
     spelling that is actually near. */
  function similarity(heard, alias) {
    const byLetters = 1 - levenshtein(heard, alias) / Math.max(heard.length, alias.length, 1);
    const heardKey = phonetic(heard);
    const aliasKey = phonetic(alias);
    const bySound = heardKey && aliasKey
      ? 1 - levenshtein(heardKey, aliasKey) / Math.max(heardKey.length, aliasKey.length, 1)
      : 0;
    return (byLetters * 0.6) + (bySound * 0.4);
  }

  /* The gate a spelling has to pass before it is even scored.
   *
   * The index holds 4 949 spellings of 66 books across 227 languages, and
   * ordinary English is full of words that sit one letter from one of them:
   * "them" is close to "thimo", "look" to "lioka", "leave" to "lev", "make" to
   * "mike" (Micah), "cast" to "cant" (Song of Solomon). Scored on sound alone,
   * "noah" and "nah" are the same word. So a correction needs the letters
   * themselves to be near — 85% of the name — and nothing looser.
   *
   * That floor is why a four-letter mishearing like "jawn" for "john" is not
   * caught here: at four letters, one wrong letter is a quarter of the word,
   * and "make" is nearer to "mike" than "jawn" is to "john". A short hearing
   * that matters goes in MISHEARINGS, where it is a measured fact rather than a
   * rule that also catches ordinary words. */
  function passesGate(heard, alias, core) {
    const byLetters = 1 - levenshtein(heard, alias) / Math.max(heard.length, alias.length, 1);
    /* A spelling from another language has to be nearer than an English one,
       because the app hears English: "samaria" is one letter from "sagaria",
       a table's Zechariah, and one letter is not enough when the word is a
       place the sermon is talking about. */
    return byLetters >= (core ? 0.85 : 0.92);
  }

  /* The floor a match has to clear. Short names are dangerous — "look" is one
     letter from "Luke" — so a three-letter name has to be all but exact, and
     the position rule below does the rest of the work. */
  function floorFor(length) {
    if (length <= 3) return 0.99;
    return 0.70;
  }

  let _index = null;

  function buildIndex() {
    const api = refApi();
    if (!api || typeof api.listBookAliases !== 'function') return [];
    const entries = [];
    const seen = new Set();
    const add = (alias, book, core) => {
      const key = fold(alias).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!key) return;
      const id = `${key}|${book}`;
      if (seen.has(id)) return;
      seen.add(id);
      entries.push({ key, book, core: !!core });
    };

    api.listBookAliases().forEach((pair) => add(pair[0], pair[1], true));

    /* The 227 language tables, Latin script only. A Latin-script transcript
       cannot be a Chinese or Amharic book name, and including those would only
       add ways to be wrong. They stay resolvable by exact lookup, which is what
       an imported Bible in that language needs. */
    const tables = root.BSP_BIBLE_BOOK_TRANSLATIONS || {};
    const books = Array.isArray(api.ALL_BOOKS) ? api.ALL_BOOKS : [];
    Object.keys(tables).forEach((language) => {
      const table = tables[language] || {};
      Object.keys(table).forEach((number) => {
        const name = table[number];
        const canonical = books[Number(number) - 1];
        if (!name || !canonical || !LATIN_SCRIPT.test(name)) return;
        add(name, canonical.name, false);
      });
    });
    return entries;
  }

  function index() {
    if (!_index) _index = buildIndex();
    return _index;
  }

  /* The nearest book to a heard phrase, or null.
   *
   * Two rules keep this from inventing a reference:
   *
   *   - a numbered book is only ever matched against a phrase that carries its
   *     number, because "Corinthians" alone is genuinely ambiguous between the
   *     two letters and "Timothy" between the two letters to him. The ordinal
   *     pass has already turned "first Corinthians" into "1 Corinthians", so a
   *     speaker who said the number still resolves.
   *   - a phrase that is nearly as close to two different books is refused
   *     rather than guessed. */
  function nearestBook(phrase) {
    const heard = fold(phrase).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!heard) return null;
    const heardCompact = heard.replace(/\s/g, '');
    /* Four letters is not enough to tell a misheard name from an ordinary
       word — "make" is nearer to "mike" (Micah) than "jawn" is to "john" — so a
       fuzzy correction starts at five. A shorter name still resolves when it is
       spelled right, through the parser's own alias table. */
    if (heardCompact.length < 5) return null;
    const floor = floorFor(heardCompact.length);
    const heardHasDigit = /\d/.test(heard);
    let best = null;
    let runnerUp = null;
    const entries = index();
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!heardHasDigit && /^\d/.test(entry.key)) continue;
      /* Cheap rejections before the edit distance: a name that starts with a
         different letter, or is more than two letters longer or shorter, is not
         the name that was said. This is what keeps a transcript-length pass
         affordable — the index is 4 949 spellings. */
      if (entry.key[0] !== heard[0]) continue;
      if (Math.abs(entry.key.length - heard.length) > 2) continue;
      if (!passesGate(heard, entry.key, entry.core)) continue;
      const score = similarity(heard, entry.key);
      if (score < floor) continue;
      if (!best || score > best.score) {
        runnerUp = best;
        best = { book: entry.book, alias: entry.key, score };
      } else if (!runnerUp || score > runnerUp.score) {
        runnerUp = { book: entry.book, alias: entry.key, score };
      }
    }
    if (!best) return null;
    if (runnerUp && runnerUp.book !== best.book && best.score - runnerUp.score < 0.02) return null;
    return best;
  }

  /* ── the passes ───────────────────────────────────────────*/

  function repairMishearings(text, changes) {
    let out = text;
    MISHEARINGS.forEach(([pattern, replacement]) => {
      out = out.replace(pattern, (match) => {
        changes.push({ kind: 'mishearing', from: match, to: replacement });
        return replacement;
      });
    });
    return out;
  }

  function digitiseOrdinals(text, changes, options) {
    const api = refApi();
    if (!api || typeof api.normalizeBookName !== 'function') return text;
    const versionAliases = versionAliasMap(options && options.localizedBookNames);
    const tokens = text.split(/\s+/).filter(Boolean);
    for (let i = 0; i < tokens.length - 1; i += 1) {
      const ordinalDigit = ORDINALS[tokens[i]];
      const cardinalDigit = CARDINAL_ORDINALS[tokens[i]];
      const digit = ordinalDigit || cardinalDigit;
      if (!digit) continue;
      /* Only in front of a book: "first Corinthians" is a book, "first of all"
         is not, and the book lookup is what tells them apart. The active
         version's own numbered names count too: "first Johannese" is 1 John.
         Spanish ordinals may put "de"/"del" between the ordinal and the book
         ("primera de corintios"); the filler is dropped from the output. */
      let bookIndex = i + 1;
      let fillerIndex = -1;
      if (ordinalDigit && (tokens[i + 1] === 'de' || tokens[i + 1] === 'del') && i + 2 < tokens.length) {
        bookIndex = i + 2;
        fillerIndex = i + 1;
      }
      const numbered = `${digit} ${tokens[bookIndex]}`;
      const isBook = api.normalizeBookName(numbered)
        || (versionAliases.size && versionAliases.has(unicodeFold(numbered)));
      if (!isBook) continue;
      changes.push({ kind: 'ordinal', from: tokens[i], to: String(digit) });
      tokens[i] = String(digit);
      if (fillerIndex !== -1) tokens.splice(fillerIndex, 1);
    }
    return tokens.join(' ');
  }

  function digitiseNumbers(text, changes) {
    const api = refApi();
    if (!api || typeof api.numberPhraseValue !== 'function') return text;
    const tokens = text.split(/\s+/).filter(Boolean);
    const out = [];
    let i = 0;
    while (i < tokens.length) {
      let match = null;
      const longest = Math.min(5, tokens.length - i);
      for (let take = longest; take >= 1; take -= 1) {
        const slice = tokens.slice(i, i + take);
        /* Every word of the run has to be a number word this layer trusts, so
           a homophone that is also an ordinary word can never open one. */
        if (!slice.every((token) => isNumberWord(token))) continue;
        /* A run may not begin or end on a joining word: "five and six" is a
           range of two verses, and swallowing the "and" turns it into one
           verse and a stray number. */
        if (/^(and|a|an)$/.test(slice[0]) || /^(and|a|an)$/.test(slice[slice.length - 1])) continue;
        const value = api.numberPhraseValue(slice);
        if (value !== null && value !== undefined) { match = { value, take }; break; }
      }
      if (!match) {
        out.push(tokens[i]);
        i += 1;
        continue;
      }
      const spoken = tokens.slice(i, i + match.take);
      /* A token that is already a digit is not a change, and neither is a
         single word that the grammar reads the same way it is written. */
      if (!(spoken.length === 1 && /^\d+$/.test(spoken[0]))) {
        changes.push({ kind: 'number', from: spoken.join(' '), to: String(match.value) });
      }
      out.push(String(match.value));
      i += match.take;
    }
    return out.join(' ');
  }

  /* "chapter three verse sixteen" is one reference said with two markers, and
     writing it "3:16" is the same reference in the form every other part of the
     app already reads. A chapter on its own is left alone: "chapter 3" is
     already unambiguous, and stripping the word loses the cue that tells the
     parser the next number is a chapter and not a verse. */
  function collapseChapterVerse(text, changes) {
    return text.replace(
      /\bchapter\s+(\d+)\s+verse\s+(\d+)\b(?!\s*(?:and|to|through|thru|until|unto|-|\u2013|\u2014)\s*\d)/g,
      (match, chapter, verse) => {
        changes.push({ kind: 'chapter-verse', from: match, to: `${chapter}:${verse}` });
        return `${chapter}:${verse}`;
      }
    );
  }

  /* Whisper writes the separator as a hyphen: "John 1-1", "Revelation 22-21".
   * A hyphen between two numbers is a chapter range, and it stays one whenever
   * the second number could be a chapter of that book and comes after the
   * first — "John 3-4" is chapters 3 to 4. It is only read as a chapter and a
   * verse when it cannot be a range: descending ("Revelation 22-21") or past
   * the end of the book ("Exodus 14-10"). Guessing further than that would
   * turn a real range into one verse. */
  function repairHyphenSeparator(text, changes) {
    const api = refApi();
    if (!api || typeof api.normalizeBookName !== 'function' || !api.BOOK_CHAPTERS) return text;
    const tokens = text.split(/\s+/).filter(Boolean);
    const out = tokens.slice();
    let i = 0;
    while (i < tokens.length) {
      let book = null;
      let width = 0;
      for (let take = Math.min(3, tokens.length - i); take >= 1; take -= 1) {
        const window = tokens.slice(i, i + take);
        const leadingDigit = /^\d+$/.test(window[0]);
        const body = leadingDigit ? window.slice(1) : window;
        if (!body.length || body.some((token) => /^\d+$/.test(token))) continue;
        const name = api.normalizeBookName(window.join(' '));
        if (name) { book = name; width = take; break; }
      }
      if (!book) { i += 1; continue; }
      const index = i + width;
      const pair = /^(\d+)-(\d+)$/.exec(tokens[index] || '');
      if (!pair) { i += width; continue; }
      const chapter = Number(pair[1]);
      const second = Number(pair[2]);
      const maxChapter = api.BOOK_CHAPTERS[book] || 0;
      const isRange = second > chapter && second <= maxChapter;
      if (isRange) { i = index + 1; continue; }
      const count = typeof api.chapterVerseCount === 'function' ? api.chapterVerseCount(book, chapter) : null;
      if (count == null || second > count) { i = index + 1; continue; }
      changes.push({ kind: 'hyphen-separator', from: `${book} ${tokens[index]}`, to: `${book} ${chapter}:${second}` });
      out[index] = `${chapter}:${second}`;
      i = index + 1;
    }
    return out.join(' ');
  }

  /* ── bare numbers ─────────────────────────────────────────
   * Whisper writes "Exodus fourteen ten" as "Exodus 1410", "Revelation twenty
   * two twenty one" as "Revelation 2221", and "2 Timothy one seven" as
   * "2 Timothy 17". The digits are right and the separator is gone, so the
   * reference is unreadable until the number is put back into a chapter and a
   * verse.
   *
   * The split is decided by the book's own shape, not by a guess about digit
   * widths: a number that is a valid chapter for that book is a chapter, and
   * only a number that cannot be one is split, at the one cut that leaves a
   * chapter and a verse the book actually has. That is what keeps "Psalm 121"
   * a chapter and makes "Psalm 231" 23:1, and it is why "Psalm 11915" is read
   * as 119:15 rather than 1:1915. */
  function splitForBook(book, digits) {
    const api = refApi();
    if (!api || !api.BOOK_CHAPTERS) return null;
    const maxChapter = api.BOOK_CHAPTERS[book];
    if (!maxChapter) return null;
    const asChapter = Number(digits);
    if (asChapter >= 1 && asChapter <= maxChapter) return null;
    let best = null;
    for (let cut = 1; cut < digits.length; cut += 1) {
      const chapter = Number(digits.slice(0, cut));
      const verse = Number(digits.slice(cut));
      if (!chapter || !verse) continue;
      if (chapter > maxChapter) continue;
      const count = typeof api.chapterVerseCount === 'function' ? api.chapterVerseCount(book, chapter) : null;
      if (count == null || verse > count) continue;
      if (!best || chapter > best.chapter) best = { chapter, verse };
    }
    return best ? `${best.chapter}:${best.verse}` : null;
  }

  function splitBareNumbers(text, changes) {
    const api = refApi();
    if (!api || typeof api.normalizeBookName !== 'function') return text;
    const tokens = text.split(/\s+/).filter(Boolean);
    const out = tokens.slice();
    let i = 0;
    while (i < tokens.length) {
      let book = null;
      let width = 0;
      for (let take = Math.min(3, tokens.length - i); take >= 1; take -= 1) {
        const window = tokens.slice(i, i + take);
        const leadingDigit = /^\d+$/.test(window[0]);
        const body = leadingDigit ? window.slice(1) : window;
        if (!body.length || body.some((token) => /^\d+$/.test(token))) continue;
        const name = api.normalizeBookName(window.join(' '));
        if (name) { book = name; width = take; break; }
      }
      if (!book) { i += 1; continue; }
      let index = i + width;
      if (/^(chapter|chapters|chap|ch|verse|verses|v|vs)$/.test(tokens[index] || '')) index += 1;
      const digits = tokens[index];
      if (!digits || !/^\d{2,6}$/.test(digits)) { i += width; continue; }
      const split = splitForBook(book, digits);
      if (!split) { i += width; continue; }
      changes.push({ kind: 'bare-number', from: `${book} ${digits}`, to: `${book} ${split}` });
      out[index] = split;
      i = index + 1;
    }
    return out.join(' ');
  }

  /* A model sometimes splits a book name in two: Moonshine Tiny heard "Hebrews"
     as "He brews". Joining two adjacent words is only done when the joined form
     is a book and the first word is not, so "the acts" and "song of solomon"
     are untouched. */
  function joinSplitBookNames(text, changes, options) {
    const api = refApi();
    if (!api || typeof api.normalizeBookName !== 'function') return text;
    const versionAliases = versionAliasMap(options && options.localizedBookNames);
    const versionPrefixes = new Set();
    if (versionAliases.size) {
      versionAliases.forEach((_, folded) => {
        const words = folded.split(' ').filter(Boolean);
        for (let n = 1; n < words.length; n += 1) versionPrefixes.add(words.slice(0, n).join(' '));
      });
    }
    const tokens = text.split(/\s+/).filter(Boolean);
    const out = [];
    for (let i = 0; i < tokens.length; i += 1) {
      if (i + 1 < tokens.length && /^[a-z]{2,}$/.test(tokens[i])) {
        const next = tokens[i + 1];
        const nextIsNumber = /^\d+$/.test(next);
        const afterNextIsNumber = i + 2 < tokens.length && /^\d+$/.test(tokens[i + 2]);
        const prevIsNumber = i > 0 && /^\d+$/.test(tokens[i - 1]);
        /* "1 Samuel one one" arrives as "1 samuel 1 1": joining "samuel 1"
           into "samuel1" would swallow the chapter and leave the verse
           dangling. A numbered book already spelled with its number in front
           ("1 samuel 1") is not a split name either. */
        if (nextIsNumber && (afterNextIsNumber || (prevIsNumber && api.normalizeBookName(`${tokens[i - 1]} ${tokens[i]}`)))) {
          out.push(tokens[i]);
          continue;
        }
        /* A hyphenated localized name arrives split ("ha gai vẹ" from
           "Ha-gai-vẹ"); joining "ha gai" would break the version's own name. */
        if (versionPrefixes.has(unicodeFold(`${tokens[i]} ${next}`))) {
          out.push(tokens[i]);
          continue;
        }
        const joined = tokens[i] + next;
        if (joined.length >= 5 && !api.normalizeBookName(tokens[i]) && api.normalizeBookName(joined)) {
          changes.push({ kind: 'join', from: `${tokens[i]} ${next}`, to: joined });
          out.push(joined);
          i += 1;
          continue;
        }
      }
      out.push(tokens[i]);
    }
    return out.join(' ');
  }

  /* "eleven won" is a model hearing "eleven one" as a word, and it is only a
     number when a number is already in front of it — "he won the race" is not
     touched. */
  function repairAfterNumbers(text, changes) {
    return text.replace(/\b(\d+)\s+won\b/g, (match, digits) => {
      changes.push({ kind: 'mishearing', from: match, to: `${digits} 1` });
      return `${digits} 1`;
    });
  }

  /* A book name is only corrected when a *verse* follows it, not merely a
     number.
   *
   * The detector already refuses to let a guessed book open a chapter on its
   * own, because a wrong guess that shows a whole chapter is a worse failure
   * than showing nothing. A correction here is still a guess about what was
   * said, so it carries the same rule: "proverbz chapter three" is left alone
   * and "proverbz chapter three verse five" is corrected. One marker word may
   * sit between the book and the number ("John chapter 3 verse 16"). */
  function followedByNumber(tokens, from) {
    const isNumber = (token) => /^\d+(?::\d+)?$/.test(token || '');
    let index = from;
    if (index >= tokens.length) return false;
    if (isNumber(tokens[index])) return true;
    if (/^(chapter|chapters|chap|ch|verse|verses|v|vs|number|no)$/.test(tokens[index])) {
      index += 1;
      return index < tokens.length && isNumber(tokens[index]);
    }
    return false;
  }

  function followedByVerse(tokens, from, book) {
    const isNumber = (token) => /^\d+(?::\d+)?$/.test(token || '');
    let index = from;
    if (index >= tokens.length) return false;
    if (/^(chapter|chapters|chap|ch|verse|verses|v|vs|number|no)$/.test(tokens[index])) index += 1;
    if (index >= tokens.length || !isNumber(tokens[index])) return false;
    if (tokens[index].includes(':')) return true;
    if (isNumber(tokens[index + 1])) return true;
    /* A bare number the book can split into a chapter and a verse is a verse
       reference too — "exoduss 1410" is Exodus 14:10. */
    return !!(book && /^\d{2,6}$/.test(tokens[index]) && splitForBook(book, tokens[index]));
  }

  /* A version's own numbered name ("Johannese 3" is 3 John) needs an explicit
     verse after it — a colon or a second number. Otherwise "Johannese three
     sixteen" would read as 3 John 1:6 instead of John 3:16. */
  function followedByExplicitVerse(tokens, from) {
    const isNumber = (token) => /^\d+(?::\d+)?$/.test(token || '');
    let index = from;
    if (index >= tokens.length) return false;
    if (/^(chapter|chapters|chap|ch|verse|verses|v|vs|number|no)$/.test(tokens[index])) index += 1;
    if (index >= tokens.length || !isNumber(tokens[index])) return false;
    if (tokens[index].includes(':')) return true;
    return isNumber(tokens[index + 1]);
  }

  function correctBookNames(text, changes, options) {
    const api = refApi();
    if (!api || typeof api.normalizeBookName !== 'function') return text;
    const versionAliases = versionAliasMap(options && options.localizedBookNames);
    let maxVersionWords = 0;
    if (versionAliases.size) {
      versionAliases.forEach((_, folded) => {
        const words = folded.split(' ').filter(Boolean).length;
        if (words > maxVersionWords) maxVersionWords = words;
      });
    }
    const maxTake = Math.max(3, maxVersionWords);
    const tokens = text.split(/\s+/).filter(Boolean);
    const out = tokens.slice();
    let i = 0;
    while (i < tokens.length) {
      let consumed = 0;
      /* Longest window first: "song of solomon" before "song". A window may
         open with the number of a numbered book, because the ordinal pass has
         already written "2 Timothy" and the two words are one book. The active
         version's names can be longer than three words ("Hiva ‘a e Ngaahi
         Hiva"), so the window reaches as far as its longest name. */
      for (let take = Math.min(maxTake, tokens.length - i); take >= 1; take -= 1) {
        const window = tokens.slice(i, i + take);
        const leadingDigit = /^\d+$/.test(window[0]);
        const body = leadingDigit ? window.slice(1) : window;
        if (!body.length) continue;
        const phrase = window.join(' ');
        /* The active version's own name for a book: "johannes 3 16" in a
           German Bible is John 3:16, and "මාක් 3 16" in Sinhala is Mark. The
           name is rewritten to the canonical book so the scanner, which reads
           English names, resolves it the same way. A trailing number can be
           part of the name itself ("Johannese 1" is 1 John, "Moosese 1" is
           Genesis), so this check runs before the English stopword and digit
           guards; a name that ends in a digit needs a verse after it, or
           "Johannese one one" would read as 1 John 1 instead of John 1:1. */
        if (versionAliases.size) {
          const foldedPhrase = unicodeFold(phrase);
          const versionBook = versionAliases.get(foldedPhrase);
          if (versionBook) {
            const endsWithDigit = /\d$/.test(foldedPhrase);
            const shaped = endsWithDigit
              ? followedByExplicitVerse(tokens, i + take)
              : followedByNumber(tokens, i + take);
            if (shaped) {
              changes.push({
                kind: 'book',
                from: phrase,
                to: versionBook,
                score: 1,
                alias: phrase,
                version: true
              });
              out[i] = versionBook;
              for (let k = 1; k < take; k += 1) out[i + k] = '';
              consumed = take;
              break;
            }
          }
        }
        if (take > 3) continue;
        if (WINDOW_STOPWORDS.has(body[0])) continue;
        /* An ordinal that the ordinal pass did not turn into a number is not
           the front of a numbered book: "the first time" is not 1 Timothy. */
        if (ORDINALS[body[0]] || CARDINAL_ORDINALS[body[0]]) continue;
        if (body.slice(1).some((token) => WINDOW_STOPWORDS.has(token) && !INTERIOR_ALLOWED.has(token))) continue;
        if (body.some((token) => /^\d+$/.test(token))) continue;
        /* Already a book: nothing to correct, and its words are not looked at
           again, or "timothy" inside "2 Timothy" would be matched on its own
           and become "1 Timothy". */
        if (api.normalizeBookName(phrase)) { consumed = take; break; }
        /* The cheap shape test first: the fuzzy search is 4 949 spellings and
           there is no reason to run it on a window that has no number after it
           at all. */
        if (!followedByNumber(tokens, i + take)) continue;
        const near = nearestBook(phrase);
        if (!near) continue;
        if (!followedByVerse(tokens, i + take, near.book)) continue;
        /* A homonym is only ever accepted with the number immediately after it,
           never through a marker word, because "mark chapter 3" is as likely to
           be an instruction as a citation. */
        if (HOMONYM_BOOKS.has(near.book) && !/^\d+$/.test(tokens[i + take] || '')) continue;
        changes.push({
          kind: 'book',
          from: phrase,
          to: near.book,
          score: Number(near.score.toFixed(3)),
          alias: near.alias
        });
        out[i] = near.book;
        for (let k = 1; k < take; k += 1) out[i + k] = '';
        consumed = take;
        break;
      }
      i += consumed || 1;
    }
    return out.filter((token) => token !== '').join(' ');
  }

  /* The whole layer. Input is expected to be lowercased and stripped of
     punctuation by the caller (normalizeTranscript does that), but the passes
     fold their own input too, so a caller that skips that step still gets the
     same answer. */
  function normalize(value, opts) {
    const options = opts || {};
    const changes = [];
    let text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (!text) return { text: '', changes };
    text = repairMishearings(text, changes);
    text = digitiseOrdinals(text, changes, options);
    text = digitiseNumbers(text, changes);
    text = repairAfterNumbers(text, changes);
    text = collapseChapterVerse(text, changes);
    text = repairHyphenSeparator(text, changes);
    text = joinSplitBookNames(text, changes, options);
    if (options.books !== false) {
      text = correctBookNames(text, changes, options);
      text = splitBareNumbers(text, changes);
    }
    return { text, changes };
  }

  const api = {
    normalize,
    nearestBook,
    splitForBook,
    similarity,
    passesGate,
    phonetic,
    levenshtein,
    HOMONYM_BOOKS,
    MISHEARINGS,
    /* Exposed so a caller can see what the matcher would do without applying
       it, and so the verifier can assert on the index the panel actually
       builds. */
    bookIndex: () => index().slice()
  };

  root.BSPReferenceNormaliser = api;
  if (typeof window !== 'undefined' && window !== root) window.BSPReferenceNormaliser = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
