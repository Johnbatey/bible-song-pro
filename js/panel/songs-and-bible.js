    function parseSongVerseHeader(line, allowLoose = false) {
      const raw = String(line || '').trim();
      if (!raw) return null;
      let match = raw.match(/^(\d{1,3})\s*[:.,]\s*(.*)$/);
      if (match) {
        return { number: match[1], text: (match[2] || '').trim() };
      }
      match = raw.match(/^(\d{1,3})\s*$/);
      if (match) {
        return { number: match[1], text: '' };
      }
      if (allowLoose) {
        match = raw.match(/^(\d{1,3})\s+(.+)$/);
        if (match) {
          return { number: match[1], text: (match[2] || '').trim() };
        }
      }
      return null;
    }

    function normalizeSongLyricsLineBreaks(text) {
      return String(text || '').replace(/\r\n?/g, '\n');
    }

    // The kinds the parser can name, in the order they read in a song. Anything
    // else — a free-form [Vamp], the Lyrics fallback, a bare number — is neutral.
    const SONG_SECTION_KINDS = ['verse', 'chorus', 'bridge', 'refrain', 'hook', 'tag', 'intro', 'outro', 'instrumental'];

    function songSectionKind(tag) {
      const key = String(tag || '').toLowerCase().replace(/[^a-z\s-]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!key) return 'neutral';
      const head = key.split(' ')[0];
      if (head === 'pre-chorus' || head === 'prechorus' || (head === 'pre' && key.startsWith('pre chorus'))) return 'pre-chorus';
      return SONG_SECTION_KINDS.includes(head) ? head : 'neutral';
    }

    function parseNamedSongSectionHeader(line) {
      const raw = String(line || '').trim();
      if (!raw) return null;
      const match = raw.match(/^(verse|chorus|bridge|refrain|pre[-\s]?chorus|intro|outro|tag|hook)(?:\s+(\d{1,3}|[ivxlcdm]+))?\s*[:.\-]?\s*(.*)$/i);
      if (!match) return null;
      const kind = match[1].replace(/\s+/g, ' ').replace(/^pre[-\s]?chorus$/i, 'Pre-Chorus');
      const number = (match[2] || '').trim();
      const text = (match[3] || '').trim();
      const prettyKind = kind
        .split(/[\s-]+/)
        .map(part => part ? (part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()) : '')
        .join(kind.includes('-') ? '-' : ' ');
      return {
        label: `${prettyKind}${number ? ' ' + number.toUpperCase() : ''}`.trim(),
        text
      };
    }

    function splitSongSectionLines(lines, maxLines = 6) {
      const clean = (Array.isArray(lines) ? lines : []).map(line => String(line || '').trim()).filter(Boolean);
      if (!clean.length) return [];
      const limit = Math.max(1, Number(maxLines) || 6);
      const partCount = Math.max(1, Math.ceil(clean.length / limit));
      const chunks = [];
      let offset = 0;
      for (let i = 0; i < partCount; i += 1) {
        const remainingLines = clean.length - offset;
        const remainingParts = partCount - i;
        const size = Math.ceil(remainingLines / remainingParts);
        chunks.push(clean.slice(offset, offset + size));
        offset += size;
      }
      return chunks.filter(chunk => chunk.length);
    }

    function buildSongSectionPages(filteredLines, defaultTag) {
      const fallbackTag = defaultTag || 'Lyrics';
      const normalizedText = filteredLines.join('\n').trim();
      if (!normalizedText) return [];

      const hasBracketHeaders = filteredLines.some(line => {
        const trimmed = String(line || '').trim();
        return trimmed.startsWith('[') && trimmed.endsWith(']');
      });
      const hasNamedHeaders = filteredLines.some(line => !!parseNamedSongSectionHeader(line));
      const hasNumericHeaders = filteredLines.some(line => !!parseSongVerseHeader(line, true));
      const hasBlankBreaks = filteredLines.some(line => !String(line || '').trim());

      let parseSource = normalizedText;
      if (!hasBracketHeaders && !hasNamedHeaders && !hasNumericHeaders && hasBlankBreaks) {
        parseSource = inferSectionedLyricsFromText(normalizedText);
      }

      const parseLines = normalizeSongLyricsLineBreaks(parseSource).split('\n');
      const sections = [];
      let currentTag = fallbackTag;
      let currentLines = [];
      let autoVerseNumber = 1;

      const flushSection = () => {
        const clean = currentLines.map(line => String(line || '').trim()).filter(Boolean);
        if (!clean.length) {
          currentLines = [];
          return;
        }
        sections.push({
          tag: currentTag || fallbackTag,
          lines: clean
        });
        currentLines = [];
      };

      parseLines.forEach((line) => {
        const trimmed = String(line || '').trim();
        if (!trimmed) {
          if (!hasBracketHeaders && !hasNamedHeaders && !hasNumericHeaders) {
            flushSection();
            currentTag = `Verse ${autoVerseNumber++}`;
          }
          return;
        }

        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
          flushSection();
          currentTag = trimmed.slice(1, -1).trim() || fallbackTag;
          return;
        }

        const namedHeader = parseNamedSongSectionHeader(trimmed);
        if (namedHeader) {
          flushSection();
          currentTag = namedHeader.label || fallbackTag;
          if (namedHeader.text) currentLines.push(namedHeader.text);
          return;
        }

        const numericHeader = parseSongVerseHeader(trimmed, true);
        if (numericHeader) {
          flushSection();
          currentTag = `Verse ${numericHeader.number}`;
          if (numericHeader.text) currentLines.push(numericHeader.text);
          return;
        }

        if (!sections.length && !currentLines.length && !hasBracketHeaders && !hasNamedHeaders && !hasNumericHeaders && !hasBlankBreaks) {
          currentTag = fallbackTag;
        }
        currentLines.push(trimmed);
      });

      flushSection();

      if (!sections.length) {
        sections.push({
          tag: fallbackTag,
          lines: filteredLines.map(line => String(line || '').trim()).filter(Boolean)
        });
      }

      const pages = [];
      sections.forEach((section, sectionIndex) => {
        const tag = section.tag || (sectionIndex === 0 ? fallbackTag : `Verse ${sectionIndex + 1}`);
        // A projects the section whole; 1, 2 and 4 split it into pages that size.
        const chunkSize = isAllLinesMode() ? section.lines.length : Math.max(1, Number(linesPerPage) || 1);
        splitSongSectionLines(section.lines, chunkSize).forEach((chunk) => {
          pages.push({
            text: renderSongPageHtml(chunk),
            raw: chunk.join('\n'),
            tag
          });
        });
      });
      return pages;
    }

    function normalizeSongBlockKey(text) {
      return String(text || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function inferSectionedLyricsFromText(text) {
      const normalized = normalizeSongLyricsLineBreaks(text).trim();
      if (!normalized) return '';
      if (/\[[^[\]\n]{1,40}\]/.test(normalized)) return normalized;
      if (/^\s*(verse|chorus|bridge|refrain|pre-chorus|intro|outro|tag)\b/im.test(normalized)) return normalized;

      const rawBlocks = normalized
        .split(/\n\s*\n+/)
        .map(block => block.split('\n').map(line => line.trim()).filter(Boolean).join('\n'))
        .filter(Boolean);

      if (rawBlocks.length < 2) return normalized;

      const counts = new Map();
      rawBlocks.forEach((block) => {
        const key = normalizeSongBlockKey(block);
        if (!key) return;
        counts.set(key, (counts.get(key) || 0) + 1);
      });

      let chorusKey = '';
      let chorusScore = 0;
      counts.forEach((count, key) => {
        if (count < 2) return;
        const score = (key.length >= 24 ? 2 : 1) * count;
        if (score > chorusScore) {
          chorusKey = key;
          chorusScore = score;
        }
      });

      let verseNumber = 1;
      const sectioned = rawBlocks.map((block) => {
        const key = normalizeSongBlockKey(block);
        const label = chorusKey && key === chorusKey ? 'Chorus' : `Verse ${verseNumber++}`;
        return `[${label}]\n${block}`;
      });
      return sectioned.join('\n\n');
    }

    function renderSongPageHtml(linesChunk) {
      return linesChunk.map((line) => line ? convertHighlightsToHtml(line) : '&nbsp;').join('<br>');
    }

    function getBibleItemKey(item) {
      if (!item) return '';
      return `${item.version || ''}::${item.title || ''}`;
    }

    function getFirstVerseNumber(raw) {
      if (!raw) return null;
      const lines = String(raw).split('\n');
      for (const line of lines) {
        const normalized = line.replace(/^\uFEFF/, '').trimStart();
        const match = normalized.match(/^(\d+)\b/);
        if (match) return match[1];
      }
      return null;
    }

    function matchesVerseStart(raw, verseNum) {
      if (verseNum == null) return false;
      const desired = String(verseNum).trim();
      if (!desired) return false;
      const first = getFirstVerseNumber(raw);
      return !!first && String(first).trim() === desired;
    }

    function setBibleGroupAnchor(verseNum, item) {
      const key = getBibleItemKey(item);
      const value = (verseNum != null) ? String(verseNum).trim() : '';
      if (!key || !value) return false;
      bibleGroupAnchorVerse = value;
      bibleGroupAnchorKey = key;
      return true;
    }

    function getBibleGroupAnchorIndex(item, verseLines) {
      if (!verseLines.length) return 0;
      const key = getBibleItemKey(item);
      if (!bibleGroupAnchorVerse || bibleGroupAnchorKey !== key) return 0;
      const idx = verseLines.findIndex(line => matchesVerseStart(line, bibleGroupAnchorVerse));
      return idx >= 0 ? idx : 0;
    }

    function findBiblePageByVerse(pages, verseNum) {
      if (!Array.isArray(pages)) return null;
      const target = parseInt(String(verseNum || '').replace(/[^\d]/g, ''), 10);
      if (!Number.isFinite(target)) return null;
      return pages.find(page => {
        const start = parseInt(String(page.startVerse || '').replace(/[^\d]/g, ''), 10);
        if (!Number.isFinite(start)) return false;
        const count = Math.max(1, parseInt(page.verseCount || 1, 10));
        const end = start + count - 1;
        return target >= start && target <= end;
      }) || null;
    }

    /* ── the comparison column's verse ──────────────────────────────
       The second column is a verse of the *other* translation, so it is found
       by its number and not by its position in the chapter. Position was the
       old rule, and it put a different verse under the same number whenever the
       two translations numbered a chapter differently — 3 John 1 has fourteen
       verses in the KJV and fifteen in the NASB, so the KJV's last verse was
       paired with the NASB's second-to-last. A verse the other translation does
       not have is now said so rather than filled with the nearest one. */
    const DUAL_SECONDARY_MISSING_NOTICE = 'This translation has no verse here.';

    function resolveDualSecondaryPage(secondaryItem, primaryStartVerse, pageIdx, linesPerPage) {
      const pages = getPagesFromItem(secondaryItem, true, linesPerPage);
      if (!pages.length) return { page: null, missing: true };
      const primary = parseInt(String(primaryStartVerse || '').replace(/[^\d]/g, ''), 10);
      if (!Number.isFinite(primary)) {
        const fallback = pages[Math.min(Math.max(0, pageIdx || 0), pages.length - 1)] || pages[0];
        return { page: fallback || null, missing: !fallback };
      }
      const byVerse = findBiblePageByVerse(pages, primary);
      if (byVerse) return { page: byVerse, missing: false };
      return { page: null, missing: true };
    }

    /* The line the operator reads when the comparison column has nothing to
       show, or '' when it has the verse. */
    function dualVerseNoticeFor(item, cursor) {
      if (!dualVersionModeEnabled || !dualVersionSecondaryId || !item || !getIsBibleItem(item)) return '';
      const secondaryList = bibles[dualVersionSecondaryId];
      if (!Array.isArray(secondaryList) || !secondaryList.length) return '';
      const { book, chap } = extractBookAndChapter(item);
      const fallbackIdx = (typeof currentIndex === 'number' && currentIndex >= 0) ? currentIndex : 0;
      const secIdx = findBibleChapterIndex(dualVersionSecondaryId, book, chap, fallbackIdx);
      const secondaryItem = (secIdx >= 0 && secIdx < secondaryList.length) ? secondaryList[secIdx] : null;
      if (!secondaryItem) return DUAL_SECONDARY_MISSING_NOTICE;
      const pages = getPagesFromItem(item, true);
      const page = pages[Math.max(0, Math.min(cursor || 0, pages.length - 1))];
      if (!page) return '';
      const primaryStart = page.startVerse || getFirstVerseNumber(page.raw);
      const resolved = resolveDualSecondaryPage(secondaryItem, primaryStart, cursor || 0);
      return resolved.missing ? DUAL_SECONDARY_MISSING_NOTICE : '';
    }

    function updateDualVerseNotice(item, cursor) {
      const el = document.getElementById('dual-verse-notice');
      if (!el) return;
      const notice = dualVerseNoticeFor(item, cursor);
      if (notice) {
        el.textContent = notice;
        el.hidden = false;
      } else {
        el.textContent = '';
        el.hidden = true;
      }
    }

    const ITEM_PAGES_CACHE = new Map();
    const ITEM_PAGES_CACHE_LIMIT = 400;
    const WRAPPED_LINE_ESTIMATE_CACHE = new Map();
    const WRAPPED_LINE_ESTIMATE_CACHE_LIMIT = 500;

    function hashTextFast(value) {
      const text = String(value || '');
      let hash = 2166136261;
      for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      return (hash >>> 0).toString(36);
    }

    function setBoundedCacheValue(cache, key, value, maxSize) {
      if (!cache || !key) return value;
      if (cache.has(key)) cache.delete(key);
      cache.set(key, value);
      if (cache.size > maxSize) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey != null) cache.delete(oldestKey);
      }
      return value;
    }

    function resolveLinesPerPage(isBible, lineCountOverride = null) {
      const requested = Math.max(1, Number(lineCountOverride) || Number(linesPerPage) || 1);
      return isBible ? Math.min(2, requested) : requested;
    }

    function getPagesCacheKey(item, isBible, lineCountOverride) {
      if (!item) return '';
      const effectiveLinesPerPage = resolveLinesPerPage(isBible, lineCountOverride);
      if (item.pageSnapshot && typeof item.pageSnapshot === 'object') {
        const snapshot = item.pageSnapshot;
        return [
          'snapshot',
          item.id || item.title || '',
          snapshot.tag || '',
          snapshot.verseCount || 0,
          snapshot.startVerse || '',
          hashTextFast(snapshot.raw || snapshot.text || '')
        ].join('|');
      }
      if (isBible) {
        return [
          'bible',
          item.version || '',
          item.title || '',
          effectiveLinesPerPage,
          hashTextFast(item.content || item.text || '')
        ].join('|');
      }
      return [
        'song',
        item.id || item.title || '',
        effectiveLinesPerPage,
        shouldDisplaySongsBySection() ? 'sections' : 'flat',
        shouldShowSongSolfaNotes() ? 'solfa-on' : 'solfa-off',
        shouldShowSongCategoryName() ? 'cat-on' : 'cat-off',
        hashTextFast(item.content || item.text || '')
      ].join('|');
    }

    function getPagesFromItem(item, isBible, lineCountOverride = null) {
      if (!item) return [];
      const cacheKey = getPagesCacheKey(item, isBible, lineCountOverride);
      if (cacheKey && ITEM_PAGES_CACHE.has(cacheKey)) {
        return ITEM_PAGES_CACHE.get(cacheKey);
      }
      const effectiveLinesPerPage = resolveLinesPerPage(isBible, lineCountOverride);
      if (item.pageSnapshot && typeof item.pageSnapshot === 'object') {
        const snapshot = item.pageSnapshot;
        return setBoundedCacheValue(ITEM_PAGES_CACHE, cacheKey, [{
          text: snapshot.text || '',
          raw: snapshot.raw || '',
          tag: snapshot.tag || 'Scripture',
          verseCount: snapshot.verseCount || 0,
          startVerse: snapshot.startVerse || getFirstVerseNumber(snapshot.raw)
        }], ITEM_PAGES_CACHE_LIMIT);
      }
      let lines = normalizeSongLyricsLineBreaks(item.content || "").split('\n').map(l => l.trim());
      if (!isBible) {
        const filteredLines = [];
        let tag = "Lyrics";
        let categoryTag = '';
        const showSolfa = shouldShowSongSolfaNotes();
        const showCategory = shouldShowSongCategoryName();
        lines.forEach((line) => {
          if (!line) {
            if (filteredLines.length && filteredLines[filteredLines.length - 1] !== '') filteredLines.push('');
            return;
          }
          if (shouldSkipPunctuationLine(line)) return;
          if (!showSolfa && isLikelySolfaLine(line)) return;
          const categoryName = parseSongCategoryName(line);
          if (categoryName) {
            categoryTag = showCategory ? categoryName : '';
            return;
          }
          filteredLines.push(line);
        });

        if (shouldDisplaySongsBySection()) {
          return setBoundedCacheValue(
            ITEM_PAGES_CACHE,
            cacheKey,
            buildSongSectionPages(filteredLines, categoryTag || tag),
            ITEM_PAGES_CACHE_LIMIT
          );
        }

        const hasExplicitHeaders = filteredLines.some(line => {
          const trimmed = String(line || '').trim();
          if (!trimmed) return false;
          return /^(\d{1,3})\s*[:.]/.test(trimmed) || /^(\d{1,3})\s*$/.test(trimmed);
        });

        const pages = [];
        let temp = [];
        let currentTag = categoryTag || tag;
        const pushPage = (linesChunk) => {
          if (!linesChunk || !linesChunk.length) return;
          const normalizedChunk = [...linesChunk];
          while (normalizedChunk.length && !normalizedChunk[0]) normalizedChunk.shift();
          while (normalizedChunk.length && !normalizedChunk[normalizedChunk.length - 1]) normalizedChunk.pop();
          if (!normalizedChunk.length) return;
          const rawChunk = normalizedChunk.join('\n');
          pages.push({
            text: renderSongPageHtml(normalizedChunk),
            raw: rawChunk,
            tag: currentTag || "Lyrics"
          });
        };

        if (hasExplicitHeaders) {
          let verseLines = [];
          const flushVerse = () => {
            if (!verseLines.length) return;
            pushPage(verseLines);
            verseLines = [];
          };
          filteredLines.forEach((line) => {
            const trimmed = String(line || '').trim();
            if (!trimmed) {
              if (verseLines.length && verseLines[verseLines.length - 1] !== '') verseLines.push('');
              return;
            }
            if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
              flushVerse();
              currentTag = trimmed.slice(1, -1) || (categoryTag || "Lyrics");
              return;
            }
            const header = parseSongVerseHeader(trimmed, true);
            if (header) {
              flushVerse();
              verseLines = header.text ? [`${header.number}: ${header.text}`] : [`${header.number}:`];
              return;
            }
            if (!verseLines.length) {
              verseLines.push(trimmed);
            } else {
              verseLines.push(trimmed);
            }
          });
          flushVerse();
        } else {
          filteredLines.forEach((line) => {
            const trimmed = String(line || '').trim();
            if (!trimmed) {
              pushPage(temp);
              temp = [];
              return;
            }
            if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
              pushPage(temp);
              temp = [];
              currentTag = trimmed.slice(1, -1) || (categoryTag || "Lyrics");
              return;
            }
            temp.push(trimmed);
            if (temp.length >= effectiveLinesPerPage) {
              pushPage(temp);
              temp = [];
            }
          });
          pushPage(temp);
        }
        return setBoundedCacheValue(ITEM_PAGES_CACHE, cacheKey, pages, ITEM_PAGES_CACHE_LIMIT);
      } else {
        const pages = [];
        let tag = "Scripture";
        const verseLines = [];
        lines.forEach((line) => {
          if (line.startsWith('[') && line.endsWith(']')) {
            tag = line.slice(1, -1);
          } else if (line.trim()) {
            verseLines.push(line);
          }
        });

        const groupSize = effectiveLinesPerPage;
        const anchorIndex = getBibleGroupAnchorIndex(item, verseLines);
        const getSliceStartVerse = (slice) => getFirstVerseNumber(slice && slice[0]);
        let start = Math.max(0, Math.min(anchorIndex, Math.max(0, verseLines.length - 1)));
        const startIndices = [];
        while (start >= 0) {
          startIndices.push(start);
          start -= groupSize;
        }
        startIndices.reverse();
        if (startIndices.length && startIndices[0] > 0) {
          const leading = verseLines.slice(0, startIndices[0]);
          const combinedText = combineVersesIntoFlow(leading);
          pages.push({
            text: combinedText,
            raw: leading.join('\n'),
            tag,
            verseCount: leading.length,
            startVerse: getSliceStartVerse(leading)
          });
        }
        startIndices.forEach((idx) => {
          const slice = verseLines.slice(idx, idx + groupSize);
          const combinedText = combineVersesIntoFlow(slice);
          pages.push({
            text: combinedText,
            raw: slice.join('\n'),
            tag,
            verseCount: slice.length,
            startVerse: getSliceStartVerse(slice)
          });
        });
        let nextStart = startIndices.length ? (startIndices[startIndices.length - 1] + groupSize) : 0;
        while (nextStart < verseLines.length) {
          const slice = verseLines.slice(nextStart, nextStart + groupSize);
          const combinedText = combineVersesIntoFlow(slice);
          pages.push({
            text: combinedText,
            raw: slice.join('\n'),
            tag,
            verseCount: slice.length,
            startVerse: getSliceStartVerse(slice)
          });
          nextStart += groupSize;
        }

        return setBoundedCacheValue(ITEM_PAGES_CACHE, cacheKey, pages, ITEM_PAGES_CACHE_LIMIT);
      }
    }

    function combineVersesIntoFlow(verseLines) {
      let combinedText = '';
      verseLines.forEach((line, index) => {
        const verseMatch = line.match(/^(\d+)\s+(.+)$/);
        if (verseMatch) {
          const [, verseNum, verseText] = verseMatch;
          const safeText = convertHighlightsToHtml(verseText.trim());
          combinedText += `<span class="jo-verse-sup">${verseNum}</span>${safeText}`;
          if (index < verseLines.length - 1) combinedText += ' ';
        } else {
          combinedText += convertHighlightsToHtml(line);
          if (index < verseLines.length - 1) combinedText += ' ';
        }
      });
      return combinedText;
    }

    function buildStackedSongBilingualHtml(primaryHtml, secondaryHtml, secondaryScale) {
      const scale = Math.max(0.4, Math.min(1, parseFloat(secondaryScale) || DEFAULT_SONG_BILINGUAL_SETTINGS.secondaryFontScale));
      const secondaryPercent = (scale * 100).toFixed(2).replace(/\.00$/, '');
      const secondaryBlock = secondaryHtml
        ? `<div class="song-bilingual-secondary" style="margin-top:0.55em;font-size:${secondaryPercent}%;line-height:1.18;opacity:0.96">${secondaryHtml}</div>`
        : '';
      return `<div class="song-bilingual-stack">${primaryHtml}${secondaryBlock}</div>`;
    }

    function getProjectedSongTextPair(song, pageIndex, lineCountOverride = null) {
      if (!song || getIsBibleItem(song)) {
        return { primaryHtml: '', secondaryHtml: '', bilingualEnabled: false, renderMode: 'primary' };
      }
      normalizeSongTranslationState(song);
      const primaryPages = getPagesFromItem(song, false, lineCountOverride);
      const primaryPage = primaryPages[Math.max(0, Math.min(pageIndex, primaryPages.length - 1))] || primaryPages[0] || null;
      const primaryHtml = primaryPage ? (primaryPage.text || '') : '';
      const settings = getSongBilingualSettings();
      const canShowBilingual = settings.bilingualEnabled &&
        !!song.translatedLyrics.trim() &&
        String(song.translationStatus || '').toLowerCase() === 'ready';
      const displayMode = settings.displayMode || 'stacked';
      if (!canShowBilingual) {
        return { primaryHtml, secondaryHtml: '', bilingualEnabled: false, renderMode: 'primary' };
      }
      if (displayMode === 'primary') {
        return {
          primaryHtml,
          secondaryHtml: '',
          bilingualEnabled: false,
          renderMode: 'primary'
        };
      }
      const translatedSong = {
        ...song,
        content: song.translatedLyrics,
        text: song.translatedLyrics
      };
      const secondaryPages = getPagesFromItem(translatedSong, false, lineCountOverride);
      const secondaryPage = secondaryPages[Math.max(0, Math.min(pageIndex, secondaryPages.length - 1))] || secondaryPages[0] || null;
      const secondaryHtml = secondaryPage ? (secondaryPage.text || '') : '';
      if (displayMode === 'translated-only') {
        return {
          primaryHtml: secondaryHtml,
          secondaryHtml: '',
          bilingualEnabled: false,
          renderMode: 'translated-only'
        };
      }
      return {
        primaryHtml,
        secondaryHtml,
        bilingualEnabled: true,
        renderMode: 'stacked'
      };
    }
    
    function scrollButtonsToTop() {
      const container = document.getElementById('lyric-buttons');
      if (container) container.scrollTop = 0;
    }

    function isButtonInView(container, button) {
      if (!container || !button) return true;
      const cRect = container.getBoundingClientRect();
      const bRect = button.getBoundingClientRect();
      return bRect.top >= cRect.top && bRect.bottom <= cRect.bottom;
    }

    function shouldShortenBibleBooks() {
      return !!document.getElementById('shorten-bible-books')?.checked;
    }

    function shouldShortenBibleVersions() {
      return !!document.getElementById('shorten-bible-versions')?.checked;
    }

    const VERSION_PREFIX_STOPWORDS = new Set([
      'the', 'of', 'and', 'a', 'an',
      'bible', 'version', 'translation', 'edition', 'revised', 'revision', 'rev'
    ]);

    function buildVersionPrefix(tokens) {
      const words = tokens.filter(token => {
        if (!/[A-Za-z]/.test(token)) return false;
        return !VERSION_PREFIX_STOPWORDS.has(token.toLowerCase());
      });
      if (words.length < 2) return '';
      return words.slice(0, 2).map(word => word[0].toUpperCase()).join('');
    }

    function abbreviateSingleWord(word) {
      const letters = String(word || '').replace(/[^A-Za-z]/g, '');
      if (!letters) return word || '';
      if (letters.length <= 6) return letters;
      const vowels = 'aeiou';
      let abbr = letters[0];
      let foundFirstConsonant = false;
      let seenVowelAfterFirst = false;
      for (let i = 1; i < letters.length && abbr.length < 3; i++) {
        const ch = letters[i];
        const isVowel = vowels.includes(ch.toLowerCase());
        if (!foundFirstConsonant) {
          if (!isVowel) {
            abbr += ch;
            foundFirstConsonant = true;
          }
        } else if (seenVowelAfterFirst) {
          if (!isVowel) {
            abbr += ch;
            break;
          }
        } else if (isVowel) {
          seenVowelAfterFirst = true;
        }
      }
      if (abbr.length < 3) abbr = letters.slice(0, 3);
      return abbr.toUpperCase();
    }

    function shortenBibleVersionName(name) {
      if (!name || typeof name !== 'string') return name || '';
      const trimmed = name.trim();
      if (!trimmed) return trimmed;

      const lower = trimmed.toLowerCase();
      const overrides = {
        'message': 'MSG',
        'the message': 'MSG',
        'message version': 'MSG'
      };
      if (overrides[lower]) return overrides[lower];

      const parenMatch = trimmed.match(/\(([A-Za-z0-9]{2,6})\)/);
      if (parenMatch) return parenMatch[1].toUpperCase();

      const rawTokens = trimmed.split(/\s+/).filter(Boolean);
      const cleanTokens = rawTokens
        .map(token => token.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''))
        .filter(Boolean);
      const wordTokens = cleanTokens.filter(token => /[A-Za-z]/.test(token));
      const numberTokens = cleanTokens.filter(token => /^\d+$/.test(token));

      if (
        wordTokens.length === 1 &&
        wordTokens[0].length <= 6 &&
        wordTokens.length + numberTokens.length === cleanTokens.length
      ) {
        return wordTokens[0];
      }

      if (trimmed.length <= 6) return trimmed;

      const tokenAcronym = cleanTokens.find(token =>
        /^[A-Z0-9]{2,6}$/.test(token) && /[A-Z]/.test(token)
      );
      let embeddedAcronym = '';
      const embeddedMatches = trimmed.match(/[A-Z]{2,6}/g);
      if (embeddedMatches && embeddedMatches.length) embeddedAcronym = embeddedMatches[0];
      const acronym = tokenAcronym || embeddedAcronym;
      if (acronym) {
        const idx = cleanTokens.findIndex(token => token.includes(acronym));
        const prefix = idx > 0 ? buildVersionPrefix(cleanTokens.slice(0, idx)) : '';
        if (prefix) return `${prefix}. ${acronym}`;
        return acronym;
      }

      const initials = wordTokens.map(token => token[0].toUpperCase()).join('');
      if (initials.length >= 2 && initials.length <= 6) return initials;

      if (wordTokens.length === 1) return abbreviateSingleWord(wordTokens[0]);

      const letters = trimmed.replace(/[^A-Za-z0-9]/g, '');
      if (letters) return letters.slice(0, 6).toUpperCase();
      return trimmed;
    }

    /* The label the reference line carries. An imported translation brings its own
       abbreviation, which is what an operator recognises; only a version without
       one falls back to its id, and then to the shortener. */
    function formatBibleVersionLabel(version) {
      if (!version) return '';
      const label = (typeof bibleVersionLabel === 'function' ? bibleVersionLabel(version) : version) || version;
      return shouldShortenBibleVersions() ? shortenBibleVersionName(label) : label;
    }

    function shortenBibleToken(token) {
      if (!token) return token;
      const match = token.match(/^(.+?)([.,;:]*)$/);
      const core = match ? match[1] : token;
      const suffix = match ? match[2] : '';
      if (!core) return token;
      if (/\d/.test(core) || /^[ivxlcdm]+$/i.test(core)) return core + suffix;
      if (core.length <= 4) return core + suffix;
      return core.slice(0, 3) + '.' + suffix;
    }

    function shortenBibleBookName(name) {
      if (!name || typeof name !== 'string') return name || '';
      const trimmed = name.trim();
      if (!trimmed) return trimmed;
      return trimmed
        .split(/\s+/)
        .map(part => {
          if (!part) return part;
          if (!part.includes('-')) return shortenBibleToken(part);
          return part.split('-').map(seg => shortenBibleToken(seg)).join('-');
        })
        .join(' ');
    }

    function getBibleRefForPage(item, pageRaw, verseCount = 1) {
      const title = item.title || "";
      const shortenBooks = shouldShortenBibleBooks();
      const titleTrim = title.trim();
      const titleParts = titleTrim ? titleTrim.split(/\s+/) : [];
      const chap = titleParts.length > 1 ? titleParts[titleParts.length - 1] : "";
      const book = titleParts.length > 1 ? titleParts.slice(0, -1).join(' ') : titleTrim;
      const bookLabel = (shortenBooks && book) ? shortenBibleBookName(book) : book;
      const baseTitle = (book && chap)
        ? `${bookLabel} ${chap}`
        : (shortenBooks ? shortenBibleBookName(title) : title);
      const lines = (pageRaw || "").split('\n');
      
      if (lines.length === 0) return baseTitle;
      
      const firstVerseMatch = lines[0].match(/^(\d+)\s+/);
      const firstVerseNo = firstVerseMatch ? firstVerseMatch[1] : "";
      
      if (book && chap && firstVerseNo) {
        let lastVerseNo = firstVerseNo;
        
        for (let i = lines.length - 1; i >= 0; i--) {
          const verseMatch = lines[i].match(/^(\d+)\s+/);
          if (verseMatch) {
            lastVerseNo = verseMatch[1];
            break;
          }
        }
        
        if (firstVerseNo !== lastVerseNo) return `${bookLabel} ${chap}:${firstVerseNo}-${lastVerseNo}`;
        return `${bookLabel} ${chap}:${firstVerseNo}`;
      }
      return baseTitle;
    }
    
    function getEffectiveLtFont() {
      if (activeRatio === 'custom') return ltFontCustom;
      if (isLive && liveKind) return (liveKind === 'bible') ? ltFontBible : ltFontSongs;
      return (sidebarTab === 'bible') ? ltFontBible : ltFontSongs;
    }
    
    function setLtFontInputValue(v) {
      document.getElementById('font-size-lt-val').value = v;
    }
    
    function handleLtFontInput() {
      const v = Number(document.getElementById('font-size-lt-val').value || 30);
      const currentIsBible = currentItem ? getIsBibleItem(currentItem) : false;
      const isScheduleSong = (sidebarTab === 'schedule' && currentIsBible === false);
      if (isLive && liveKind) {
        if (liveKind === 'bible') ltFontBible = v;
        else ltFontSongs = v;
      } else if (sidebarTab === 'bible') {
        ltFontBible = v;
      } else if (sidebarTab === 'songs' || isScheduleSong) {
        ltFontSongs = v;
      } else if (sidebarTab === 'schedule' && currentIsBible) {
        ltFontBible = v;
      }
      onAnyControlChange();
    }
    
    function handleLtReferenceFontInput() {
      const v = Number(document.getElementById('ref-font-size-lt-val').value || 26);
      ltRefFontSize = v;
      onAnyControlChange();
    }
    
    function handleCustomFontInput() {
      const v = Number(document.getElementById('font-size-custom-val').value || 38);
      ltFontCustom = v;
      onAnyControlChange();
    }

    function updateLtTextTransformValue(value, { markUser = false, notify = false } = {}) {
      const normalized = value || 'none';
      ltTextTransform = normalized;
      const select = document.getElementById('lt-text-transform');
      if (select) {
        select.value = normalized;
      }
      if (markUser) {
        ltTransformUserOverride = true;
      }
      if (notify) onAnyControlChange();
    }

    function handleLtTextTransformChange() {
      const select = document.getElementById('lt-text-transform');
      const val = (select?.value || 'none');
      ltTransformUserOverride = true;
      updateLtTextTransformValue(val);
      const panelKind = getCurrentPanelContentKind();
      if (isLive && livePointer && panelKind && livePointer.kind === panelKind) {
        liveTextTransformState = captureTextTransformStateFromUi();
      }
      onAnyControlChange();
    }

    function updateReferenceTextTransformValue(mode, value, { notify = false } = {}) {
      const normalized = value || 'uppercase';
      if (mode === 'lt') {
        ltRefTextTransform = normalized;
        const select = document.getElementById('lt-ref-text-transform');
        if (select) select.value = normalized;
      } else {
        fullRefTextTransform = normalized;
        const select = document.getElementById('full-ref-text-transform');
        if (select) select.value = normalized;
      }
      referenceTextCapitalized = (fullRefTextTransform === 'uppercase' && ltRefTextTransform === 'uppercase');
      const capitalizeToggle = document.getElementById('capitalize-ref-text');
      if (capitalizeToggle) capitalizeToggle.checked = referenceTextCapitalized;
      if (notify) onAnyControlChange();
    }

    function handleReferenceTextTransformChange(mode) {
      const select = document.getElementById(mode === 'lt' ? 'lt-ref-text-transform' : 'full-ref-text-transform');
      updateReferenceTextTransformValue(mode, select?.value || 'uppercase');
      if (isLive && livePointer && livePointer.kind === 'bible') {
        liveTextTransformState = captureTextTransformStateFromUi();
      }
      onAnyControlChange();
    }

    function updateFullTextTransformValue(value, { notify = false } = {}) {
      const normalized = value || 'none';
      fullTextTransform = normalized;
      const select = document.getElementById('full-text-transform');
      if (select) select.value = normalized;
      if (notify) onAnyControlChange();
    }

    function handleFullTextTransformChange() {
      const select = document.getElementById('full-text-transform');
      updateFullTextTransformValue(select?.value || 'none');
      const panelKind = getCurrentPanelContentKind();
      if (isLive && livePointer && panelKind && livePointer.kind === panelKind) {
        liveTextTransformState = captureTextTransformStateFromUi();
      }
      onAnyControlChange();
    }

    function updateSongTextTransformControl() {
      const select = document.getElementById('lt-text-transform');
      if (!select) return;
      select.disabled = false;
      select.parentElement?.classList.remove('disabled');
    }

    function getCurrentPanelContentKind() {
      if (currentItem) return getIsBibleItem(currentItem) ? 'bible' : 'songs';
      if (sidebarTab === 'bible') return 'bible';
      if (sidebarTab === 'songs') return 'songs';
      return null;
    }

    function captureBackgroundStateFromUi() {
      const bgTypeValue = document.getElementById('bg-type')?.value || 'color';
      return {
        bgEnabled: !!document.getElementById('bg-toggle')?.checked,
        bgType: bgTypeValue,
        bgOpacity: Math.max(0, Math.min(100, parseInt(getActiveBgOpacityValue(), 10) || 100)) / 100,
        bgY: Number(document.getElementById('bg-y')?.value || 0),
        bgColor: document.getElementById('bg-color-quick')?.value || '#0C0B0B',
        bgGradientShadow: document.getElementById('bg-color-shadow')?.value || bgGradientShadow || '#AD0000',
        bgGradientHighlight: document.getElementById('bg-color-highlight')?.value || bgGradientHighlight || '#000000',
        bgMode: bgTypeValue === 'gradient' ? 'gradient' : (bgTypeValue === 'color' ? bgMode : 'solid'),
        bgImage: ((document.getElementById('bg-type')?.value || 'color') === 'image')
          ? ((document.getElementById('bg-image-source')?.value || 'upload') === 'upload'
              ? bgUploadDataUrl
              : (document.getElementById('bg-image-url')?.value || '').trim())
          : null,
        bgVideo: ((document.getElementById('bg-type')?.value || 'color') === 'video')
          ? ((document.getElementById('bg-video-source')?.value || 'upload') === 'upload'
              ? bgVideoUploadDataUrl
              : (document.getElementById('bg-video-url')?.value || '').trim())
          : null,
        bgVideoLoop: !!document.getElementById('bg-video-loop')?.checked,
        bgVideoSpeed: Math.max(0.25, Math.min(2.5, parseFloat(document.getElementById('bg-video-speed')?.value || '1') || 1)),
        bgBlur: Math.max(0, Math.min(40, parseInt(document.getElementById('bg-blur')?.value || '0', 10) || 0)),
        bgEdgeFix: (document.getElementById('bg-edge-fix')?.value || 'off') === 'on',
        bgGradientAngle: document.getElementById('bg-gradient-angle')?.value || 135
      };
    }

    function getEffectiveLiveBackgroundState() {
      const panelKind = getCurrentPanelContentKind();
      // When the dock is showing the content that is live, its controls are the
      // live background: the picker, the gradient colours and the BG button must
      // take effect at once. The saved profile is only a copy of what these
      // controls held, so reading it first threw every later change away and the
      // output kept a colour the picker no longer showed.
      const controlsDriveLive = !!(isLive && livePointer && panelKind && livePointer.kind === panelKind);
      if (controlsDriveLive) {
        liveBackgroundState = captureBackgroundStateFromUi();
      }
      if (!controlsDriveLive && isLive && livePointer && livePointer.kind && typeof getProjectionSettingsSnapshotForTab === 'function') {
        const profile = getProjectionSettingsSnapshotForTab(livePointer.kind === 'songs' ? 'songs' : 'bible');
        if (profile && typeof profile === 'object') {
          const effectiveRatio = liveRatio || activeRatio || 'full';
          const scopedBgOpacity = effectiveRatio === 'full'
            ? (profile.bgOpacityFull != null ? profile.bgOpacityFull : profile.bgOpacity)
            : (profile.bgOpacityLT != null ? profile.bgOpacityLT : profile.bgOpacity);
          const profileBgType = profile.bgType || document.getElementById('bg-type')?.value || 'color';
          const profileBgMode = profileBgType === 'gradient'
            ? 'gradient'
            : (profileBgType === 'color' ? (profile.bgMode || bgMode) : 'solid');
          return {
            bgEnabled: profile.bgToggle != null ? !!profile.bgToggle : !!document.getElementById('bg-toggle')?.checked,
            bgType: profileBgType,
            bgOpacity: Math.max(0, Math.min(100, parseInt(scopedBgOpacity, 10) || 100)) / 100,
            bgY: Number(profile.bgY != null ? profile.bgY : (document.getElementById('bg-y')?.value || 0)),
            bgColor: profile.bgColor || document.getElementById('bg-color-quick')?.value || '#0C0B0B',
            bgGradientShadow: profile.bgGradientShadow || document.getElementById('bg-color-shadow')?.value || '#AD0000',
            bgGradientHighlight: profile.bgGradientHighlight || document.getElementById('bg-color-highlight')?.value || '#000000',
            bgMode: profileBgMode,
            bgImage: ((profile.bgType || document.getElementById('bg-type')?.value || 'color') === 'image')
              ? ((profile.bgImageSource || document.getElementById('bg-image-source')?.value || 'upload') === 'upload'
                  ? (profile.bgUploadDataUrl || null)
                  : (profile.bgImageUrl || '').trim())
              : null,
            bgVideo: ((profile.bgType || document.getElementById('bg-type')?.value || 'color') === 'video')
              ? ((profile.bgVideoSource || document.getElementById('bg-video-source')?.value || 'upload') === 'upload'
                  ? (profile.bgVideoUploadDataUrl || null)
                  : (profile.bgVideoUrl || '').trim())
              : null,
            bgVideoLoop: !!(profile.bgVideoLoop != null ? profile.bgVideoLoop : document.getElementById('bg-video-loop')?.checked),
            bgVideoSpeed: Math.max(0.25, Math.min(2.5, parseFloat(profile.bgVideoSpeed != null ? profile.bgVideoSpeed : (document.getElementById('bg-video-speed')?.value || '1')) || 1)),
            bgBlur: Math.max(0, Math.min(40, parseInt(profile.bgBlur != null ? profile.bgBlur : (document.getElementById('bg-blur')?.value || '0'), 10) || 0)),
            bgEdgeFix: profile.bgEdgeFix != null ? !!profile.bgEdgeFix : ((document.getElementById('bg-edge-fix')?.value || 'off') === 'on'),
            bgGradientAngle: profile.bgGradientAngle != null ? profile.bgGradientAngle : (document.getElementById('bg-gradient-angle')?.value || 135)
          };
        }
      }
      return liveBackgroundState || captureBackgroundStateFromUi();
    }

    function captureTextTransformStateFromUi() {
      return {
        full: document.getElementById('full-text-transform')?.value || fullTextTransform || 'uppercase',
        lt: document.getElementById('lt-text-transform')?.value || ltTextTransform || 'uppercase',
        fullRef: document.getElementById('full-ref-text-transform')?.value || fullRefTextTransform || 'uppercase',
        ltRef: document.getElementById('lt-ref-text-transform')?.value || ltRefTextTransform || 'uppercase'
      };
    }

    function getEffectiveLiveTextTransformState() {
      const panelKind = getCurrentPanelContentKind();
      if (isLive && livePointer && panelKind && livePointer.kind === panelKind) {
        liveTextTransformState = captureTextTransformStateFromUi();
      }
      return liveTextTransformState || captureTextTransformStateFromUi();
    }

    function ensureSongLtTextTransformDefault({ force = false } = {}) {
      if (!force && (sidebarTab !== 'songs' || activeRatio !== '16-9')) return;
      if (ltTransformUserOverride) return;
      if (ltTextTransform === 'uppercase') return;
      ltTransformUserOverride = false;
      updateLtTextTransformValue('uppercase');
    }

    function ensureBibleLtTextTransformNone({ force = false } = {}) {
      if (!force && (sidebarTab !== 'bible' || activeRatio !== '16-9')) return;
      if (ltTextTransform === 'none') return;
      ltTransformUserOverride = false;
      updateLtTextTransformValue('none');
    }

    function isCurrentSelectionLive() {
      if (!isLive || !livePointer || !currentItem) return false;
      const itemIsBible = getIsBibleItem(currentItem);
      if (livePointer.kind === 'bible' && itemIsBible) {
        if (livePointer.version !== currentItem.version) return false;
        if (livePointer.index !== currentIndex) return false;
      } else if (livePointer.kind === 'songs' && !itemIsBible) {
        if (livePointer.index !== currentIndex) return false;
      } else {
        return false;
      }
      if (typeof liveLineCursor === 'number' && typeof lineCursor === 'number') {
        return liveLineCursor === lineCursor;
      }
      return true;
    }

    function refreshProjectLiveButtonState() {
      const btn = document.getElementById('btn-project-live');
      if (!btn) return;
      if (isCurrentSelectionLive()) {
        btn.classList.add('live-active');
      } else {
        btn.classList.remove('live-active');
      }
    }

    let pendingVerseProjectFrame = 0;
    let pendingVerseProjectIsTimer = false;
    function applyBibleActiveButtonStyle(btn, versionIndex, active) {
      if (!btn) return;
      if (active && Number.isFinite(versionIndex) && versionIndex >= 0) {
        const colorA = VERSION_COLORS[versionIndex % VERSION_COLORS.length];
        const colorB = VERSION_COLORS[(versionIndex + 1) % VERSION_COLORS.length];
        btn.style.borderColor = colorA;
        btn.style.background = `linear-gradient(135deg, ${colorA}44, ${colorB}22)`;
      } else {
        btn.style.borderColor = '';
        btn.style.background = '';
      }
    }

    /* "NKJV and NLT" rather than "NKJV, NLT", so the notice and the toast read
       as a sentence. */
    function formatRetiredBibleNames(list) {
      const names = (list || []).filter(Boolean);
      if (names.length <= 1) return names.join('');
      if (names.length === 2) return `${names[0]} and ${names[1]}`;
      return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    }

    /* A saved selection can name a translation the panel no longer bundles. The
       panel falls back to one that is loaded, and this line says which one went
       and what is on screen instead, so the swap is never silent. It sits beside
       the buttons rather than inside them, so re-rendering the buttons leaves it
       alone. */
    function renderRetiredBibleNotice() {
      const container = document.getElementById('lyric-buttons');
      if (!container || !container.parentNode) return false;
      const retired = typeof getRetiredBibleVersions === 'function' ? getRetiredBibleVersions() : [];
      let box = document.getElementById('retired-bible-notice');
      if (!retired.length) {
        if (box) box.remove();
        return false;
      }
      if (!box) {
        box = document.createElement('div');
        box.id = 'retired-bible-notice';
        box.className = 'lyric-empty-state retired-bible-notice';
        container.parentNode.insertBefore(box, container);
      }
      const names = formatRetiredBibleNames(retired);
      const shown = activeBibleVersion && typeof bibleVersionLabel === 'function'
        ? ` Showing ${bibleVersionLabel(activeBibleVersion)} instead.`
        : '';
      box.textContent = retired.length === 1
        ? `${names} is no longer bundled with Bible Song Pro.${shown}`
        : `${names} are no longer bundled with Bible Song Pro.${shown}`;
      return true;
    }

    function renderBibleLibraryNotice() {
      const container = document.getElementById('lyric-buttons');
      if (!container) return false;
      renderRetiredBibleNotice();
      if (Object.keys(bibles || {}).length) return false;
      const looked = window.BSP_BUNDLED_BIBLES_LOCATION || 'bibles/manifest.js';
      const missing = window.BSP_BUNDLED_BIBLES_STATE === 'missing';
      const box = document.createElement('div');
      box.className = 'lyric-empty-state';
      box.textContent = missing
        ? `No Bible installed. The panel looked for ${looked} beside the panel file and did not find it, so put the bibles folder next to the panel and refresh this source.`
        : 'No Bible installed. Add one from Settings, or put the bibles folder beside the panel and refresh this source.';
      container.innerHTML = '';
      container.appendChild(box);
      return true;
    }

    function updateActiveButtonInPlace(activeIndex, isBible, versionIndex) {
      const container = document.getElementById('lyric-buttons');
      if (!container) return;
      container.querySelectorAll('.lyric-btn').forEach((btn) => {
        const pageIndex = Number(btn.dataset.pageIndex);
        const isActive = pageIndex === activeIndex;
        btn.classList.toggle('active', isActive);
        if (isBible) applyBibleActiveButtonStyle(btn, versionIndex, isActive);
      });
      const activeBtn = container.querySelector('.lyric-btn.active');
      if (activeBtn && !isButtonInView(container, activeBtn)) {
        activeBtn.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      }
      refreshProjectLiveButtonState();
      updateDualVerseNotice(currentItem, lineCursor);
    }

    // The button panel mirrors the projection: the same predicate decides whether
    // a translation is shown, and the same page index pairs the two texts, so the
    // live mark and the take always agree with what is on screen.
    function getSongButtonSecondary(song) {
      if (!song || getIsBibleItem(song)) return null;
      const settings = getSongBilingualSettings();
      if (!settings.bilingualEnabled) return null;
      normalizeSongTranslationState(song);
      if (!String(song.translatedLyrics || '').trim()) return null;
      if (String(song.translationStatus || '').toLowerCase() !== 'ready') return null;
      const mode = settings.displayMode || 'stacked';
      if (mode === 'primary') return null;
      const translatedSong = { ...song, content: song.translatedLyrics, text: song.translatedLyrics };
      return { mode, pages: getPagesFromItem(translatedSong, false) };
    }

    function updateButtonView(opts = {}) {
      const container = document.getElementById('lyric-buttons');
      if (!container) return;
      /* The notice is a sibling of the buttons, so it survives the repaint below
         and has to be refreshed on every render, not only when nothing is
         selected. */
      renderRetiredBibleNotice();
      const preserveScroll = !!opts.preserveScroll;
      const skipAutoScroll = (opts.skipAutoScroll !== undefined) ? !!opts.skipAutoScroll : preserveScroll;
      const requestedScrollTop = Number.isFinite(opts.scrollTop) ? Math.max(0, opts.scrollTop) : null;
      const prevScrollTop = preserveScroll
        ? (requestedScrollTop != null ? requestedScrollTop : container.scrollTop)
        : 0;
      container.innerHTML = '';
      if (!currentItem) {
        renderBibleLibraryNotice();
        return;
      }

      const isBible = getIsBibleItem(currentItem);
      const bibleVersionIndex = (isBible && currentItem.version) ? Object.keys(bibles).indexOf(currentItem.version) : -1;
      const pages = getPagesFromItem(currentItem, isBible);
      if (!pages.length) {
        const box = document.createElement('div');
        box.className = 'lyric-empty-state';
        box.textContent = currentItem._metaKind === 'media'
          ? 'Media item — take it live to show it on the display.'
          : (isBible
            ? 'No verses in this chapter.'
            : 'No lyrics yet — switch to Text mode to write, or use Get-Lyrics.');
        container.appendChild(box);
      }
      const secondary = isBible ? null : getSongButtonSecondary(currentItem);
      let lastTag = ""; let block = null;

      pages.forEach((p, idx) => {
        if (p.tag !== lastTag) {
          lastTag = p.tag;
          block = document.createElement('div');
          block.className = 'section-block';
          block.innerHTML = `<span class="section-label" data-section-kind="${songSectionKind(lastTag)}">${lastTag}</span>`;
          container.appendChild(block);
        }

        const row = document.createElement('div');
        row.className = 'lyric-row';

        const btn = document.createElement('button');
        btn.className = `lyric-btn ${idx === lineCursor ? 'active' : ''}`;
        const secondaryPage = secondary
          ? (secondary.pages[Math.max(0, Math.min(idx, secondary.pages.length - 1))] || null)
          : null;
        if (secondary && secondaryPage && secondary.mode === 'translated-only') {
          btn.innerHTML = secondaryPage.text;
        } else if (secondary && secondaryPage) {
          btn.classList.add('is-bilingual');
          btn.innerHTML = buildStackedSongBilingualHtml(p.text, secondaryPage.text, getSongBilingualSettings().secondaryFontScale);
        } else {
          /* With Strong's on, the verse is drawn word by word with its numbers.
             A page that cannot be tagged whole is drawn plainly — never half. */
          const annotated = (isBible && typeof buildAnnotatedPageHtml === 'function' && isBibleStrongsOn())
            ? buildAnnotatedPageHtml(currentItem, p)
            : null;
          if (annotated) {
            btn.classList.add('has-strongs');
            btn.innerHTML = annotated;
          } else {
            btn.innerHTML = p.text;
          }
        }
        btn.dataset.pageIndex = String(idx);

        const isCurrentlyLive = isLive && livePointer &&
          ((livePointer.kind === 'bible' && isBible && livePointer.version === currentItem.version && livePointer.index === currentIndex) ||
           (livePointer.kind === 'songs' && !isBible && livePointer.index === currentIndex)) &&
           liveLineCursor === idx;

        if (isCurrentlyLive) {
          const badge = document.createElement('span');
          badge.className = 'live-indicator';
          badge.innerText = '[LIVE]';
          btn.appendChild(badge);
          btn.classList.add('has-live');
        }

        if (isBible) {
          applyBibleActiveButtonStyle(btn, bibleVersionIndex, idx === lineCursor);
          /* A verse can be dragged out of the list and into the setlist, the way
             the reference app's rows can. The verse number is the handle so the
             verse text itself stays selectable for copying; the row's own + still
             works too. */
          const dragHandle = btn.querySelector('.jo-verse-sup') || btn;
          dragHandle.draggable = true;
          dragHandle.classList.add('verse-drag-handle');
          dragHandle.addEventListener('dragstart', (event) => {
            if (!beginBibleVerseDrag(event, currentItem, currentIndex, idx)) {
              if (event && event.preventDefault) event.preventDefault();
              return;
            }
            btn.classList.add('dragging');
            if (event.dataTransfer && event.dataTransfer.setDragImage) {
              try { event.dataTransfer.setDragImage(btn, 12, 12); } catch (_) {}
            }
          });
          dragHandle.addEventListener('dragend', () => {
            endBibleVerseDrag();
            btn.classList.remove('dragging');
          });
        }

        btn.onclick = () => {
          if (annotateMode) return;
          /* A drag across the verse selects its text for copying; the click that
             ends that drag must not also project the verse and repaint the list,
             which would drop the selection. */
          const selection = window.getSelection();
          if (selection && !selection.isCollapsed && selection.anchorNode && btn.contains(selection.anchorNode)) return;
          if (editorMode === 'btn' && isCurrentlyLive) {
            clearOutput({ fade: true });
            return;
          }
          lineCursor = idx;
          if (isBible && linesPerPage === 1) {
            const verseNum = getFirstVerseNumber(p.raw);
            if (verseNum) setBibleGroupAnchor(verseNum, currentItem);
          }
          updateActiveButtonInPlace(idx, isBible, bibleVersionIndex);
          if (pendingVerseProjectFrame) {
            if (pendingVerseProjectIsTimer) clearTimeout(pendingVerseProjectFrame);
            else cancelAnimationFrame(pendingVerseProjectFrame);
            pendingVerseProjectFrame = 0;
            pendingVerseProjectIsTimer = false;
          }
          // Chromium stops animation frames in a hidden window, and the panel is
          // hidden whenever the output window is in front: a verse taken then
          // would never be projected and the previous one would stay on screen.
          // Timers keep running, so schedule the same projection on one.
          const runProject = () => {
            pendingVerseProjectFrame = 0;
            pendingVerseProjectIsTimer = false;
            projectLive(true);
          };
          if (document.hidden) {
            pendingVerseProjectIsTimer = true;
            pendingVerseProjectFrame = setTimeout(runProject, 0);
          } else {
            pendingVerseProjectFrame = requestAnimationFrame(runProject);
          }
        };

        row.appendChild(btn);
        if (isBible) {
          const add = document.createElement('button');
          add.className = 'quick-add'; add.type = 'button'; add.innerText = '+'; add.onclick = (e) => { e.stopPropagation(); quickAddVerseToSetlist(idx) };
          row.appendChild(add);
        }
        block.appendChild(row);
      });
      
      if (preserveScroll) {
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
        container.scrollTop = Math.min(prevScrollTop, maxScroll);
      }
      const activeBtn = container.querySelector('.lyric-btn.active');
      if (!skipAutoScroll && activeBtn && !isButtonInView(container, activeBtn)) {
        activeBtn.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      }
      refreshProjectLiveButtonState();
      updateDualVerseNotice(currentItem, lineCursor);
      updateCustomModeAvailability();
      updateTextEditorModeAvailability();
      // A and 4 only exist where sections do; a setlist entry follows its own kind.
      if (typeof updateLinePickerAvailability === 'function') updateLinePickerAvailability();
      if (typeof updateFocusedEditorBanner === 'function') updateFocusedEditorBanner();
    }

    /* What a verse becomes on the setlist. Built from the chapter and page it
       came from, so a drag and the row's own + produce the same entry. */
    function buildBibleVerseScheduleEntry(item, chapterIndex, pageIdx) {
      if (!item || !item.version) return null;
      const pages = getPagesFromItem(item, true);
      const p = pages[pageIdx]; if (!p) return null;
      const ref = getBibleRefForPage(item, p.raw, p.verseCount);
      const ver = item.version || "";
      const title = `${ref}`;
      const cleaned = (p.raw || "").split('\n').map(line => line.replace(/^\s*\d+\s+/, '')).join('\n').trim();
      const content = `[${title}]\n${cleaned}`;
      const fontSizeSnapshot = Number(document.getElementById('font-size-val').value || DEFAULT_BIBLE_FULL_FONT);
      const pageSnapshot = {
        text: p.text,
        raw: p.raw,
        tag: p.tag || 'Scripture',
        verseCount: p.verseCount,
        startVerse: p.startVerse
      };
      const dualActive = dualVersionModeEnabled &&
        !!dualVersionSecondaryId &&
        activeRatio !== 'custom' &&
        sidebarTab === 'bible';
      const showVerseNos = document.getElementById('show-verse-nos').checked;
      const showVersionFlag = !!document.getElementById('show-version')?.checked;
      let dualSnapshot = null;
      if (dualActive) {
        const secondaryList = bibles[dualVersionSecondaryId];
        let secondaryItem = null;
        if (secondaryList) {
          const { book: sourceBook, chap: sourceChap } = extractBookAndChapter(item);
          const fallbackIdx = (typeof chapterIndex === 'number' && chapterIndex >= 0) ? chapterIndex : 0;
          const secIdx = findBibleChapterIndex(dualVersionSecondaryId, sourceBook, sourceChap, fallbackIdx);
          if (secIdx >= 0 && secIdx < secondaryList.length) {
            secondaryItem = secondaryList[secIdx];
          }
        }
        if (secondaryItem) {
          const primaryStartVerse = pageSnapshot.startVerse || getFirstVerseNumber(pageSnapshot.raw);
          const resolved = resolveDualSecondaryPage(secondaryItem, primaryStartVerse, pageIdx);
          const secondaryPage = resolved.page;
          if (secondaryPage) {
            let secondText = secondaryPage.text;
            if (!showVerseNos) {
              secondText = secondText.replace(/<span class="jo-verse-sup">.*?<\/span>\s*/g, '');
            }
            secondText = convertHighlightsToHtml(secondText);
            const secondaryRef = getBibleRefForPage(secondaryItem, secondaryPage.raw, secondaryPage.verseCount);
            const secondaryVersionLabel = formatBibleVersionLabel(secondaryItem.version || "");
            const secondaryVerText = (showVersionFlag && secondaryVersionLabel) ? ` (${secondaryVersionLabel})` : "";
            const secondaryLabel = `${secondaryRef}${secondaryVerText}`;
            dualSnapshot = {
              version: secondaryItem.version || dualVersionSecondaryId,
              text: secondText,
              raw: secondaryPage.raw,
              tag: secondaryPage.tag || 'Scripture',
              verseCount: secondaryPage.verseCount,
              startVerse: secondaryPage.startVerse,
              referenceLabel: secondaryLabel
            };
          }
        }
      }
      return {
        title,
        content,
        version: ver,
        _metaKind: 'bible_verse',
        pageSnapshot,
        fontSizeSnapshot,
        dualSnapshot,
        chapterIndex: Number.isFinite(chapterIndex) ? chapterIndex : null,
        pageIndex: Number.isFinite(pageIdx) ? pageIdx : 0,
        anchorVerse: pageSnapshot.startVerse || null
      };
    }

    function quickAddVerseToSetlist(pageIdx) {
      const entry = buildBibleVerseScheduleEntry(currentItem, currentIndex, pageIdx);
      if (!entry) return;
      insertIntoSchedule(entry, {
        successMessage: 'Added to setlist',
        duplicateMessage: 'This verse is already on the setlist; moved to the top'
      });
    }

    /* ── dragging a verse onto the setlist ──────────────────────────
       The reference app lets a verse be dragged out of the list and into the
       queue; ours only reordered the setlist by dragging. The payload is the
       same shape it sets, so a drop from either side lands the same entry. */
    let draggedBibleVerse = null;

    function beginBibleVerseDrag(event, item, chapterIndex, pageIdx) {
      const entry = buildBibleVerseScheduleEntry(item, chapterIndex, pageIdx);
      if (!entry) return false;
      draggedBibleVerse = { version: entry.version, chapterIndex: entry.chapterIndex, pageIndex: entry.pageIndex };
      if (event && event.dataTransfer) {
        try {
          event.dataTransfer.effectAllowed = 'copyMove';
          event.dataTransfer.setData('application/bsp-queue-item', JSON.stringify({
            reference: entry.title,
            text: (entry.pageSnapshot && entry.pageSnapshot.raw) || '',
            type: 'bible',
            source: 'Manual'
          }));
          event.dataTransfer.setData('text/plain', `${entry.title}: ${(entry.pageSnapshot && entry.pageSnapshot.raw) || ''}`);
        } catch (_) {}
      }
      return true;
    }

    function endBibleVerseDrag() {
      draggedBibleVerse = null;
    }

    function isMediaDrag(event) {
      if (typeof window !== 'undefined' && window.bspMedia && typeof window.bspMedia.hasDraggedEntry === 'function' && window.bspMedia.hasDraggedEntry()) {
        return true;
      }
      const types = event && event.dataTransfer && event.dataTransfer.types;
      return !!types && Array.from(types).includes('application/bsp-media-item');
    }

    function isBibleVerseDrag(event) {
      if (draggedBibleVerse) return true;
      if (isMediaDrag(event)) return true;
      const types = event && event.dataTransfer && event.dataTransfer.types;
      return !!types && Array.from(types).includes('application/bsp-queue-item');
    }

    /* A setlist surface that accepts a verse or a media item dragged out of
       the library. `indexOf` says where in the setlist the pointer is, so the
       entry lands where it was dropped rather than at the end. */
    function bindBibleVerseDropTarget(el, indexOf) {
      if (!el || el.dataset.bibleDropBound === '1') return;
      el.dataset.bibleDropBound = '1';
      el.addEventListener('dragover', (event) => {
        if (!isBibleVerseDrag(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        el.classList.add('bible-drop-target');
      });
      el.addEventListener('dragleave', (event) => {
        if (event && event.target !== el) return;
        el.classList.remove('bible-drop-target');
      });
      el.addEventListener('drop', (event) => {
        if (!isBibleVerseDrag(event)) return;
        event.preventDefault();
        event.stopPropagation();
        el.classList.remove('bible-drop-target');
        const at = typeof indexOf === 'function' ? indexOf(event) : null;
        if (isMediaDrag(event)) queueDraggedMediaAt(at);
        else queueDraggedBibleVerseAt(at);
        endBibleVerseDrag();
        if (typeof window !== 'undefined' && window.bspMedia && typeof window.bspMedia.endDrag === 'function') {
          window.bspMedia.endDrag();
        }
      });
    }

    /* Where in the setlist a drop landed: on a row, that row's index; on the
       space below them, the end. */
    function scheduleDropIndexFrom(event, rowSelector) {
      const row = event && event.target && event.target.closest ? event.target.closest(rowSelector) : null;
      if (!row) return schedule.length;
      const raw = row.dataset.focusedScheduleIndex != null ? row.dataset.focusedScheduleIndex : row.dataset.index;
      const index = Number(raw);
      return Number.isFinite(index) ? index : schedule.length;
    }

    /* Drop the verse that was dragged in, at the position it was dropped on. */
    function queueDraggedBibleVerseAt(atIndex) {
      if (!draggedBibleVerse) return false;
      const list = bibles[draggedBibleVerse.version] || [];
      const item = list[draggedBibleVerse.chapterIndex];
      if (!item) return false;
      const entry = buildBibleVerseScheduleEntry(item, draggedBibleVerse.chapterIndex, draggedBibleVerse.pageIndex);
      if (!entry) return false;
      insertIntoSchedule(entry, {
        successMessage: 'Added to setlist',
        duplicateMessage: 'This verse is already on the setlist; moved to where it was dropped',
        at: Number.isFinite(atIndex) ? atIndex : null
      });
      return true;
    }

    /* Drop the media item that was dragged in, at the position it was dropped on. */
    function queueDraggedMediaAt(atIndex) {
      const entry = (typeof window !== 'undefined' && window.bspMedia && typeof window.bspMedia.consumeDraggedEntry === 'function')
        ? window.bspMedia.consumeDraggedEntry()
        : null;
      if (!entry) return false;
      insertIntoSchedule(entry, {
        successMessage: 'Added to setlist',
        duplicateMessage: 'This media item is already on the setlist; moved to where it was dropped',
        at: Number.isFinite(atIndex) ? atIndex : null
      });
      return true;
    }

    function isCurrentItemFromScheduleList() {
      return sidebarTab === 'schedule' &&
        buttonContextTab === 'schedule' &&
        Array.isArray(schedule) &&
        !!currentItem &&
        schedule.includes(currentItem);
    }

    function advanceSetlistPreviewAfterLive(scheduleProjectIndex) {
      if (!(scheduleProjectIndex >= 0)) return;
      const setlistBehavior = (typeof getSetlistSettingsSnapshot === 'function')
        ? getSetlistSettingsSnapshot()
        : (typeof DEFAULT_SETLIST_SETTINGS !== 'undefined' ? DEFAULT_SETLIST_SETTINGS : { advancePreviewAfterLive: true });
      if (setlistBehavior.advancePreviewAfterLive && scheduleProjectIndex < (schedule.length - 1)) {
        const nextIndex = scheduleProjectIndex + 1;
        const nextEntry = schedule[nextIndex];
        if (nextEntry) {
          scheduleReturnTarget = buildScheduleRestoreTarget(nextEntry);
          buttonContextTab = 'schedule';
          selectItem(nextIndex);
        }
      }
    }

    function projectLive(trigger = false, opts = {}) {
      if (trigger) isLive = true;
      if (!isLive) return;
      if (currentItem && currentItem._metaKind === 'media') {
        const scheduleProjectIndex = isCurrentItemFromScheduleList() ? currentIndex : -1;
        const played = (typeof window !== 'undefined' && window.bspMedia && typeof window.bspMedia.playEntry === 'function')
          ? window.bspMedia.playEntry(currentItem)
          : false;
        if (!played) {
          isLive = false;
          showToast('That media item is not available.');
          return;
        }
        if (scheduleProjectIndex >= 0) advanceSetlistPreviewAfterLive(scheduleProjectIndex);
        return;
      }
      if (typeof window !== 'undefined' && window.bspMedia && typeof window.bspMedia.clearLiveMarker === 'function') {
        window.bspMedia.clearLiveMarker();
      }
      applyProgramDisplaySource('lyrics');
      if (!currentItem) return;
      const isBible = getIsBibleItem(currentItem);
      const passageSnapshot = (opts && opts.passageSnapshot) || null;
      const wordStudy = (opts && opts.wordStudy) || null;
      const scheduleProjectIndex = isCurrentItemFromScheduleList() ? currentIndex : -1;
      if (!isBible && activeRatio === 'custom') {
        activeRatio = 'full';
        document.getElementById('ratio-full').classList.add('active');
        document.getElementById('ratio-lt').classList.remove('active');
        document.getElementById('ratio-custom').classList.remove('active');
        document.getElementById('bg-toggle').checked = true;
        syncBgOpacitySlider();
      }
      const isScheduleItem = scheduleProjectIndex >= 0;
      if (isScheduleItem) {
        scheduleReturnTarget = buildScheduleRestoreTarget(currentItem);
      }
      liveKind = isBible ? 'bible' : 'songs';
      if (isBible) {
        livePointer = {
          kind: 'bible',
          version: currentItem.version,
          index: currentIndex,
          source: isScheduleItem ? 'schedule' : 'bible',
          passageSnapshot,
          wordStudy,
          wordStudySourceRef: (opts && opts.wordStudySourceRef) || ''
        };
      } else {
        livePointer = {
          kind: 'songs',
          index: currentIndex,
          source: isScheduleItem ? 'schedule' : 'songs'
        };
      }
      if (typeof onWordStudyProjectionChange === 'function') {
        onWordStudyProjectionChange(wordStudy, (opts && opts.wordStudyReturnTarget) || null);
      }
      liveLineCursor = lineCursor;
      liveLinesPerPage = linesPerPage;
      liveBackgroundState = captureBackgroundStateFromUi();
      liveRatio = activeRatio;
      liveTextTransformState = captureTextTransformStateFromUi();
      if (activeRatio === '16-9') {
        if (isBible) ensureBibleLtTextTransformNone({ force: true });
        else ensureSongLtTextTransformDefault({ force: true });
      }
      if (isBible && activeRatio === '16-9') {
        delayBibleBgUntilVerse = false;
      }
      /* `quiet` is for a detection that lands while the operator is typing in
         the search box on another tab: the wall follows, but the dock they are
         looking at is not repainted under their hands. */
      if (!(opts && opts.quiet)) updateButtonView();
      pushLiveUpdate();
      if (typeof saveLiveStateNow === 'function') saveLiveStateNow();
      else saveToStorageDebounced();
      setLtFontInputValue(getEffectiveLtFont());
      if (isScheduleItem) {
        advanceSetlistPreviewAfterLive(scheduleProjectIndex);
      }
      if (isVmixMode()) {
        vmixAfterProjectLive().catch((error) => {
          vmixConnectionState = 'error';
          vmixLastError = error && error.message ? error.message : 'vMix update failed';
          updateVmixStatusUi();
        });
      }
      if (!isBible && sidebarTab === 'songs') {
        preserveLtBgWhenSwitchingToSongs = false;
        if (applyLtBgDefaultForTab('songs')) onAnyControlChange();
      }
      handleSongFullFontState();
    }

    function getCurrentTransitionDuration() {
      const raw = document.getElementById('song-transition-duration')?.value || "0.8";
      return Math.max(0.1, Math.min(10, parseFloat(raw) || 0.8));
    }

    function estimateFullTextHeightPx(lineCount, fontSizePt, lineHeight, isBible, refFontSizePt) {
      const sizePx = (Number(fontSizePt) || 0) * (96 / 72);
      const bodyHeight = lineCount * sizePx * (Number(lineHeight) || 1.1);
      if (!isBible) return bodyHeight;
      const refSizePt = Number(refFontSizePt) || (Number(fontSizePt) || 0) * 1.05;
      const refSizePx = refSizePt * (96 / 72);
      const refHeight = (refSizePx * 1.1) + 20;
      return bodyHeight + refHeight;
    }

    function getDualBibleChapterIndex(liveItem, pointer) {
      if (liveItem && Number.isFinite(liveItem.chapterIndex)) {
        return liveItem.chapterIndex;
      }
      if (pointer && Number.isFinite(pointer.index)) {
        return pointer.index;
      }
      return null;
    }

    /* The comparison column is the same *chapter* in the other translation, not
       the chapter in the same position. An imported library orders its books its
       own way — a Bible that puts the Psalms first has Genesis at index 1 — so a
       position is only a fallback for a chapter the other translation does not
       have under that name. */
    function findDualSecondaryChapterIndex(secondaryVersionId, liveItem, pointer) {
      const secondaryList = bibles[secondaryVersionId];
      if (!Array.isArray(secondaryList) || !secondaryList.length) return null;
      const fallback = getDualBibleChapterIndex(liveItem, pointer);
      if (liveItem) {
        const { book, chap } = extractBookAndChapter(liveItem);
        if (book && chap) {
          const found = findBibleChapterIndex(secondaryVersionId, book, chap, fallback == null ? 0 : fallback);
          if (found >= 0 && found < secondaryList.length) return found;
        }
      }
      return (fallback != null && fallback >= 0 && fallback < secondaryList.length) ? fallback : null;
    }

    function resolveDualSecondaryRawForMeasurement(storedSnapshot, secondaryVersionId, pointer, lineCursor, liveItem) {
      if (storedSnapshot) {
        return storedSnapshot.raw || '';
      }
      if (!secondaryVersionId || !pointer || typeof pointer.index !== 'number') {
        return '';
      }
      const chapterIndex = findDualSecondaryChapterIndex(secondaryVersionId, liveItem, pointer);
      if (chapterIndex == null) return '';
      const secondaryList = bibles[secondaryVersionId];
      if (!Array.isArray(secondaryList) || secondaryList.length === 0) return '';
      const secondaryItem = secondaryList[chapterIndex];
      if (!secondaryItem) return '';
      const pages = getPagesFromItem(secondaryItem, true);
      if (!pages.length) return '';
      const idx = Math.max(0, Math.min(lineCursor, pages.length - 1));
      const page = pages[idx] || pages[0];
      return (page && page.raw) ? page.raw : '';
    }
