    /* ══════════════════════════════════════════════════════════════
       Strong's numbers and the word study card
       ══════════════════════════════════════════════════════════════
       Two sidecars carry the numbers: every verse of the KJV as the Strong's
       codes of its words, in the verse's own word order, and the dictionaries
       behind them. They are the reference app's own files, packed by
       scripts/build-strongs.js as base64 of the gzipped bytes, so what the
       panel inflates is byte-identical to what shipped.

       They arrive by <script> tag rather than fetch: as an OBS browser dock the
       panel runs on file://, where a sibling file cannot be read over fetch but
       a script tag still works. Both are loaded on first use, never at boot —
       11.6 MB of JSON as 2.8 MB of base64.

       Two things this deliberately does not do, both the reference app's rule:
       it does not guess (a verse whose words did not line up word for word
       carries no numbers and shows plain), and it does not answer for other
       translations (the tags are the KJV's). */

    const STRONGS_TAGS_SCRIPT = 'bibles/strongs/KJV.js';
    const STRONGS_LEXICON_SCRIPT = 'bibles/strongs/lexicon.js';
    const STRONGS_TAGGED_VERSION = 'KJV';

    let strongsTagsPayload = null;
    let strongsLexiconPayload = null;
    let strongsTags = null;
    let strongsLexicon = null;
    let strongsTagsLoading = null;
    let strongsLexiconLoading = null;
    const strongsEntryCache = new Map();

    window.BSP_REGISTER_STRONGS_TAGS = function (base64) {
      strongsTagsPayload = typeof base64 === 'string' ? base64 : null;
    };
    window.BSP_REGISTER_STRONGS_LEXICON = function (base64) {
      strongsLexiconPayload = typeof base64 === 'string' ? base64 : null;
    };

    function loadPanelScriptOnce(src) {
      return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = false;
        script.onload = () => { script.remove(); resolve(); };
        script.onerror = () => { script.remove(); reject(new Error(`Failed to load ${src}`)); };
        document.head.appendChild(script);
      });
    }

    /* The base64 is of the gzipped file, so the inflate is the browser's own
       gzip — no second encoding to trust. */
    async function inflateStrongsPayload(base64) {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return JSON.parse(await new Response(stream).text());
    }

    function ensureStrongsTags() {
      if (strongsTags) return Promise.resolve(strongsTags);
      if (!strongsTagsLoading) {
        strongsTagsLoading = (async () => {
          if (!strongsTagsPayload) await loadPanelScriptOnce(STRONGS_TAGS_SCRIPT);
          if (!strongsTagsPayload) throw new Error('the Strong\'s tags did not register');
          const parsed = await inflateStrongsPayload(strongsTagsPayload);
          strongsTags = (parsed && parsed.books) ? parsed : { books: {} };
          return strongsTags;
        })().catch((error) => {
          strongsTagsLoading = null;
          throw error;
        });
      }
      return strongsTagsLoading;
    }

    function ensureStrongsLexicon() {
      if (strongsLexicon) return Promise.resolve(strongsLexicon);
      if (!strongsLexiconLoading) {
        strongsLexiconLoading = (async () => {
          if (!strongsLexiconPayload) await loadPanelScriptOnce(STRONGS_LEXICON_SCRIPT);
          if (!strongsLexiconPayload) throw new Error('the Strong\'s lexicon did not register');
          const parsed = await inflateStrongsPayload(strongsLexiconPayload);
          strongsLexicon = (parsed && parsed.entries) ? parsed.entries : {};
          return strongsLexicon;
        })().catch((error) => {
          strongsLexiconLoading = null;
          throw error;
        });
      }
      return strongsLexiconLoading;
    }

    /* The codes of one verse, aligned to the verse's own words. Null means this
       verse carries no tags — an unaligned verse, or another translation — and
       the caller shows it plainly rather than guessing. */
    function strongsCodesForVerse(versionId, book, chapter, verse) {
      if (String(versionId || '').toUpperCase() !== STRONGS_TAGGED_VERSION) return null;
      if (!strongsTags || !strongsTags.books) return null;
      const byBook = strongsTags.books[book];
      if (!byBook) return null;
      const byChapter = byBook[String(chapter)];
      if (!byChapter) return null;
      const codes = byChapter[String(verse)];
      return Array.isArray(codes) ? codes : null;
    }

    function strongsEntry(code) {
      const key = String(code || '').trim().toUpperCase();
      if (!key) return null;
      if (strongsEntryCache.has(key)) return strongsEntryCache.get(key);
      const entry = (strongsLexicon && strongsLexicon[key]) || null;
      if (entry) strongsEntryCache.set(key, entry);
      return entry;
    }

    /* The words of a verse, split exactly as the tag sidecar was written. */
    function strongsVerseWords(text) {
      return String(text || '').split(/\s+/).filter(Boolean);
    }

    function escapeStrongsWord(word) {
      return String(word || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    /* One verse as words, each carrying the number the module gives it. The
       module lists the article or object marker first and the lexical word
       last ("created" is H853 + H1254), so the last number is the one a reader
       means and the one the tag shows. */
    function buildAnnotatedVerseHtml(verseNum, verseText, codes) {
      const words = strongsVerseWords(verseText);
      if (!Array.isArray(codes) || codes.length !== words.length) return null;
      const parts = [`<span class="jo-verse-sup">${verseNum}</span>`];
      words.forEach((word, index) => {
        const list = String(codes[index] || '').split(' ').filter(Boolean);
        const primary = list.length ? list[list.length - 1] : '';
        const safe = escapeStrongsWord(word);
        if (!primary) {
          parts.push(`<span class="strongs-word">${safe}</span>`);
          return;
        }
        const entry = strongsEntry(primary);
        const label = entry && entry.strongs ? entry.strongs : primary;
        parts.push(
          `<span class="strongs-word" data-strongs="${escapeStrongsWord(primary)}">${safe}</span>`
          + `<span class="strongs-tag" data-strongs="${escapeStrongsWord(primary)}" title="${escapeStrongsWord(label)}">${escapeStrongsWord(label)}</span>`
        );
      });
      return parts.join(' ');
    }

    /* A page of verses with its numbers, or null when any verse on it cannot be
       tagged — a page is shown whole or plain, never half-tagged. */
    function buildAnnotatedPageHtml(item, page) {
      if (!item || !page || !strongsTags) return null;
      if (String(item.version || '').toUpperCase() !== STRONGS_TAGGED_VERSION) return null;
      const { book, chap } = extractBookAndChapter(item);
      if (!book || !chap) return null;
      const lines = String(page.raw || '').split('\n').filter((line) => line.trim());
      if (!lines.length) return null;
      const built = [];
      for (const line of lines) {
        const match = line.match(/^(\d+)\s+(.+)$/);
        if (!match) return null;
        const [, verseNum, verseText] = match;
        /* Highlight markers would be split by the word wrap, so a marked verse
           keeps its own rendering. */
        if (/\[(hl|ul|box)=/.test(verseText)) return null;
        const codes = strongsCodesForVerse(item.version, book, chap, verseNum);
        const html = buildAnnotatedVerseHtml(verseNum, verseText.trim(), codes);
        if (!html) return null;
        built.push(html);
      }
      return built.join(' ');
    }

    /* ── the toggle ─────────────────────────────────────────────── */

    function isBibleStrongsOn() {
      return !!bibleStrongsEnabled;
    }

    function updateBibleStrongsButton() {
      const btn = document.getElementById('btn-bible-strongs');
      if (!btn) return;
      const on = isBibleStrongsOn();
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.title = on
        ? 'Strong\'s numbers on — hover a number for the word study'
        : 'Strong\'s numbers and word study';
    }

    async function toggleBibleStrongs() {
      const next = !isBibleStrongsOn();
      bibleStrongsEnabled = next;
      updateBibleStrongsButton();
      saveToStorageDebounced();
      if (!next) {
        closeWordStudyCard();
        updateButtonView();
        return;
      }
      showToast('Loading Strong\'s numbers…');
      try {
        await ensureStrongsTags();
        await ensureStrongsLexicon();
        updateButtonView();
        showToast('Strong\'s numbers on');
      } catch (error) {
        bibleStrongsEnabled = false;
        updateBibleStrongsButton();
        updateButtonView();
        showToast(`Strong's numbers could not be loaded: ${error.message}`);
      }
    }

    /* ── the word study card ────────────────────────────────────── */

    let wordStudyPinned = false;
    let wordStudyHoverTimer = 0;
    let wordStudySourceContext = null;

    function wordStudyCardElement() {
      let card = document.getElementById('word-study-card');
      if (card) return card;
      card = document.createElement('div');
      card.id = 'word-study-card';
      card.className = 'word-study-card';
      card.hidden = true;
      card.addEventListener('mouseenter', () => { clearTimeout(wordStudyHoverTimer); });
      card.addEventListener('mouseleave', () => {
        if (wordStudyPinned) return;
        wordStudyHoverTimer = setTimeout(() => { if (!wordStudyPinned) hideWordStudyCard(); }, 220);
      });
      document.body.appendChild(card);
      return card;
    }

    function wordStudySection(label, bodyHtml, extraClass) {
      return `<div class="word-study-section${extraClass ? ` ${extraClass}` : ''}">`
        + `<div class="word-study-label">${escapeStrongsWord(label)}</div>`
        + `<div class="word-study-body">${bodyHtml}</div>`
        + '</div>';
    }

    /* A number inside a definition is a link to that entry, the way the
       reference app's card does it. */
    function wordStudyLinkedText(text) {
      const safe = escapeStrongsWord(text || '');
      return safe.replace(/\b([GH]\d{1,5})\b/g, (code) => (
        `<button type="button" class="word-study-link" data-word-study-code="${code}">${code}</button>`
      ));
    }

    function renderWordStudyCard(entry) {
      const card = wordStudyCardElement();
      if (!entry) { hideWordStudyCard(); return; }
      const lemmaFont = entry.language === 'Hebrew' ? 'serif' : 'inherit';
      const etymology = entry.etymology || `from Strong's ${entry.strongs}`;
      const usage = entry.kjvUsage || String(entry.gloss || '').toLowerCase();
      card.innerHTML = `
        <div class="word-study-head">
          <div class="word-study-title">
            <span class="word-study-lemma" style="font-family:${lemmaFont}">${escapeStrongsWord(entry.lemma)}</span>
            <span class="word-study-translit">/ ${escapeStrongsWord(String(entry.transliteration || '').toLowerCase())} /</span>
            <span class="word-study-badge">${escapeStrongsWord(entry.strongs)} (${escapeStrongsWord(entry.language || '')})</span>
          </div>
          <button type="button" class="word-study-close" data-word-study-close="1" title="Close">✕</button>
        </div>
        <div class="word-study-gloss">${escapeStrongsWord(entry.gloss || '')}</div>
        ${wordStudySection('Derivation & etymology', wordStudyLinkedText(etymology), 'is-etymology')}
        ${wordStudySection('Strong\'s definition', wordStudyLinkedText(entry.definition), 'is-definition')}
        ${wordStudySection('KJV translation usage', wordStudyLinkedText(usage), 'is-usage')}
        <div class="word-study-actions">
          <button type="button" class="word-study-project" data-word-study-project="1">Project</button>
          <button type="button" class="word-study-pin" data-word-study-pin="1">${wordStudyPinned ? 'Unpin' : 'Pin'}</button>
        </div>
      `;
      card.hidden = false;
      card.dataset.strongs = entry.strongs;
      card.querySelector('[data-word-study-close]').onclick = () => {
        wordStudyPinned = false;
        hideWordStudyCard();
      };
      card.querySelector('[data-word-study-pin]').onclick = () => {
        wordStudyPinned = !wordStudyPinned;
        renderWordStudyCard(entry);
      };
      card.querySelector('[data-word-study-project]').onclick = () => projectWordStudy(entry);
      card.querySelectorAll('[data-word-study-code]').forEach((btn) => {
        btn.onclick = () => {
          const next = strongsEntry(btn.dataset.wordStudyCode);
          if (next) renderWordStudyCard(next);
        };
      });
      return card;
    }

    function positionWordStudyCard(clientX, clientY) {
      const card = wordStudyCardElement();
      if (card.hidden) return;
      const rect = card.getBoundingClientRect();
      const pad = 12;
      let left = (clientX || 0) + pad;
      let top = (clientY || 0) + pad;
      if (left + rect.width > window.innerWidth - pad) left = window.innerWidth - rect.width - pad;
      if (top + rect.height > window.innerHeight - pad) top = window.innerHeight - rect.height - pad;
      card.style.left = `${Math.round(Math.max(pad, left))}px`;
      card.style.top = `${Math.round(Math.max(pad, top))}px`;
    }

    function hideWordStudyCard() {
      const card = document.getElementById('word-study-card');
      if (card) card.hidden = true;
    }

    function closeWordStudyCard() {
      wordStudyPinned = false;
      hideWordStudyCard();
    }

    function showWordStudyForCode(code, clientX, clientY) {
      const entry = strongsEntry(code);
      if (!entry) return;
      renderWordStudyCard(entry);
      positionWordStudyCard(clientX, clientY);
    }

    /* The panel's own theme tokens, resolved once and sent with the word study
       so the display's card follows Skyline, Paperlight, Liquid Glass and the
       rest without a second copy of the theme table. */
    function getWordStudyThemeTokens() {
      const root = document.documentElement;
      const body = document.body;
      const rootStyles = getComputedStyle(root);
      const bodyStyles = getComputedStyle(body);
      const read = (name, fallback) => {
        const value = bodyStyles.getPropertyValue(name).trim() || rootStyles.getPropertyValue(name).trim();
        return value || fallback;
      };
      const rawTheme = document.getElementById('theme-select')?.value || 'charcoal';
      const theme = (typeof normalizeThemeId === 'function') ? normalizeThemeId(rawTheme) : rawTheme;
      const isLight = root.getAttribute('data-theme-mode') === 'light' || theme === 'paperlight' || theme === 'liquid-glass';
      return {
        theme,
        isLight,
        surface: read('--bsp-surface-raised', read('--bg-panel', '#1c1f26')),
        border: read('--border', read('--bsp-border', '#2a3343')),
        text: read('--text', read('--bsp-text', '#ffffff')),
        textSecondary: read('--text-secondary', read('--bsp-text-secondary', '#a6afc2')),
        accent: read('--accent', read('--bsp-accent', '#2f6df6')),
        accentInk: read('--bsp-accent-ink', '#ffffff')
      };
    }

    /* The verse a number was clicked in, so taking the study down returns to
       that verse rather than to whatever was live before. */
    function captureWordStudySourceContext(tag) {
      const row = tag && tag.closest ? tag.closest('.lyric-btn') : null;
      const rawPageIndex = row && row.dataset ? Number(row.dataset.pageIndex) : NaN;
      const pageIndex = Number.isFinite(rawPageIndex) ? rawPageIndex : lineCursor;
      let sourceRef = '';
      if (currentItem && typeof getIsBibleItem === 'function' && getIsBibleItem(currentItem)) {
        const pages = getPagesFromItem(currentItem, true);
        const page = pages[Math.max(0, Math.min(pageIndex, pages.length - 1))];
        if (page) sourceRef = getBibleRefForPage(currentItem, page.raw, page.verseCount);
      }
      return {
        code: tag && tag.dataset ? String(tag.dataset.strongs || '') : '',
        item: currentItem,
        index: currentIndex,
        pageIndex,
        sourceRef
      };
    }

    function getCurrentWordStudySourceRef() {
      if (!currentItem || typeof getIsBibleItem !== 'function' || !getIsBibleItem(currentItem)) return '';
      const pages = getPagesFromItem(currentItem, true);
      const page = pages[Math.max(0, Math.min(lineCursor, pages.length - 1))];
      return page ? getBibleRefForPage(currentItem, page.raw, page.verseCount) : '';
    }

    function onWordStudyProjectionChange(wordStudy, returnTarget) {
      if (!wordStudy) {
        wordStudySourceContext = null;
        return;
      }
      if (returnTarget && Number.isFinite(returnTarget.pageIndex)) {
        wordStudySourceContext = {
          ...(wordStudySourceContext || {}),
          code: wordStudy.strongs,
          pageIndex: returnTarget.pageIndex
        };
      }
    }

    /* The card is one delegated listener on the verse list: the rows are
       rebuilt on every step, so a listener per tag would be rebuilt with them. */
    function setupWordStudyCard() {
      const container = document.getElementById('lyric-buttons');
      if (!container || container.dataset.wordStudyBound === '1') return;
      container.dataset.wordStudyBound = '1';
      container.addEventListener('mouseover', (event) => {
        if (!isBibleStrongsOn() || wordStudyPinned) return;
        const tag = event.target && event.target.closest ? event.target.closest('.strongs-tag') : null;
        if (!tag) return;
        clearTimeout(wordStudyHoverTimer);
        wordStudySourceContext = captureWordStudySourceContext(tag);
        showWordStudyForCode(tag.dataset.strongs, event.clientX, event.clientY);
      });
      container.addEventListener('mouseout', (event) => {
        if (!isBibleStrongsOn() || wordStudyPinned) return;
        const tag = event.target && event.target.closest ? event.target.closest('.strongs-tag') : null;
        if (!tag) return;
        clearTimeout(wordStudyHoverTimer);
        wordStudyHoverTimer = setTimeout(() => { if (!wordStudyPinned) hideWordStudyCard(); }, 220);
      });
      container.addEventListener('click', (event) => {
        if (!isBibleStrongsOn()) return;
        const tag = event.target && event.target.closest ? event.target.closest('.strongs-tag') : null;
        if (!tag) return;
        event.stopPropagation();
        const code = tag.dataset.strongs;
        const entry = strongsEntry(code);
        if (!entry) return;
        const ctx = captureWordStudySourceContext(tag);
        wordStudySourceContext = ctx;
        const isProjected = !!(isLive && livePointer && livePointer.wordStudy &&
          livePointer.wordStudy.strongs === entry.strongs);
        wordStudyPinned = true;
        showWordStudyForCode(code, event.clientX, event.clientY);
        if (isProjected) {
          if (Number.isFinite(ctx.pageIndex)) lineCursor = ctx.pageIndex;
          projectLive(true);
          showToast(`Word study off: ${entry.strongs}`);
          return;
        }
        projectLive(true, {
          wordStudy: entry,
          wordStudySourceRef: ctx.sourceRef,
          wordStudyReturnTarget: { pageIndex: ctx.pageIndex }
        });
        showToast(`Word study live: ${entry.strongs}`);
      }, true);
      container.addEventListener('contextmenu', (event) => {
        if (!isBibleStrongsOn()) return;
        const tag = event.target && event.target.closest ? event.target.closest('.strongs-tag') : null;
        if (!tag) return;
        event.preventDefault();
        event.stopPropagation();
        wordStudyPinned = true;
        showWordStudyForCode(tag.dataset.strongs, event.clientX, event.clientY);
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeWordStudyCard();
      });
      window.addEventListener('resize', () => { if (!wordStudyPinned) hideWordStudyCard(); });
    }

    /* A word study goes to the wall as its own shape — the original-language
       writing, derivation, definition and translation usage — rather than as a
       passage of text. */
    function projectWordStudy(entry) {
      if (!entry || !currentItem || typeof getIsBibleItem !== 'function' || !getIsBibleItem(currentItem)) return;
      const ctx = wordStudySourceContext || null;
      const sourceRef = ctx ? ctx.sourceRef : getCurrentWordStudySourceRef();
      projectLive(true, {
        wordStudy: entry,
        wordStudySourceRef: sourceRef,
        wordStudyReturnTarget: (ctx && Number.isFinite(ctx.pageIndex)) ? { pageIndex: ctx.pageIndex } : null
      });
      showToast(`Word study live: ${entry.strongs}`);
    }
