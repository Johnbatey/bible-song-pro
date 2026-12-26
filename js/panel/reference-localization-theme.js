    function getSearchTabKey(rawTab) {
      const tab = String(rawTab || '').toLowerCase();
      return SEARCH_TABS.includes(tab) ? tab : 'songs';
    }

    function getSearchValueForTab(tab) {
      return searchQueriesByTab[getSearchTabKey(tab)] || '';
    }

    function setSearchValueForTab(tab, value) {
      searchQueriesByTab[getSearchTabKey(tab)] = value != null ? String(value) : '';
    }

    function getSearchSnapshot() {
      const snapshot = {};
      SEARCH_TABS.forEach(t => {
        snapshot[t] = getSearchValueForTab(t);
      });
      return snapshot;
    }

    function restoreSearchInputForCurrentTab() {
      const input = document.getElementById('song-search');
      const mirror = document.getElementById('nav-mirror-search');
      if (!input) return;
      const query = getSearchValueForTab(sidebarTab);
      if (input.value !== query) {
        input.value = query;
      }
      if (mirror && mirror.value !== query) {
        mirror.value = query;
      }
    }

    function restoreSearchQueriesFromState(state) {
      const saved = state && state.ui ? state.ui.searchText : null;
      const entries = (saved && typeof saved === 'object' && !Array.isArray(saved)) ? saved : null;
      const fallback = (typeof saved === 'string') ? saved : '';
      SEARCH_TABS.forEach(tab => {
        if (entries && entries[tab] != null) {
          searchQueriesByTab[tab] = String(entries[tab]);
        } else if (fallback) {
          searchQueriesByTab[tab] = fallback;
        } else {
          searchQueriesByTab[tab] = '';
        }
      });
    }

    function normalizeBibleRefKey(value) {
      return normalizeSearchText(String(value || '')).replace(/\s+/g, ' ').trim();
    }

    function sanitizeBibleRefEntries(entries, maxItems) {
      if (!Array.isArray(entries)) return [];
      const out = [];
      const seen = new Set();
      entries.forEach(raw => {
        if (!raw || typeof raw !== 'object') return;
        const query = String(raw.query || '').trim();
        if (!query) return;
        const versionId = String(raw.versionId || '').trim();
        const key = `${normalizeBibleRefKey(query)}|${normalizeBibleRefKey(versionId)}`;
        if (!key || seen.has(key)) return;
        seen.add(key);
        out.push({
          query,
          versionId: versionId || null,
          title: String(raw.title || query),
          ts: Number(raw.ts) || Date.now()
        });
      });
      return out.slice(0, Math.max(1, Number(maxItems) || 1));
    }

    function getCurrentBibleRefFromView() {
      if (sidebarTab !== 'bible' || !currentItem || !getIsBibleItem(currentItem)) return null;
      const extracted = extractBookAndChapter(currentItem);
      const book = String(extracted.book || '').trim();
      const chap = String(extracted.chap || '').trim();
      if (!book || !chap) return null;
      let verseStart = '';
      let verseEnd = '';
      const pages = getPagesFromItem(currentItem, true);
      const page = pages[Math.max(0, Math.min(lineCursor || 0, Math.max(0, pages.length - 1)))];
      if (page && page.raw) {
        const lines = String(page.raw).split('\n').map(l => l.trim()).filter(Boolean);
        const first = lines.find(l => /^\d+/.test(l));
        const last = [...lines].reverse().find(l => /^\d+/.test(l));
        const firstMatch = first ? first.match(/^(\d+)/) : null;
        const lastMatch = last ? last.match(/^(\d+)/) : null;
        verseStart = firstMatch ? firstMatch[1] : '';
        verseEnd = lastMatch ? lastMatch[1] : verseStart;
      }
      const verseSuffix = verseStart ? `:${verseStart}${(verseEnd && verseEnd !== verseStart) ? `-${verseEnd}` : ''}` : '';
      const query = `${book} ${chap}${verseSuffix}`.trim();
      return {
        query,
        title: query,
        versionId: activeBibleVersion || null,
        ts: Date.now()
      };
    }

    function buildBibleRefEntry(book, chapter, verseStart, verseEnd, versionId) {
      const cleanBook = String(book || '').trim();
      const cleanChapter = String(chapter || '').trim();
      if (!cleanBook || !cleanChapter) return null;
      const vStart = String(verseStart || '').trim();
      const vEnd = String(verseEnd || '').trim();
      const verseSuffix = vStart ? `:${vStart}${(vEnd && vEnd !== vStart) ? `-${vEnd}` : ''}` : '';
      const query = `${cleanBook} ${cleanChapter}${verseSuffix}`.trim();
      return {
        query,
        title: query,
        versionId: versionId || activeBibleVersion || null,
        ts: Date.now()
      };
    }

    function addBibleRecentReference(entry, opts = {}) {
      const cleanList = sanitizeBibleRefEntries([entry], 1);
      if (!cleanList.length) return;
      const clean = cleanList[0];
      const key = `${normalizeBibleRefKey(clean.query)}|${normalizeBibleRefKey(clean.versionId || '')}`;
      bibleRecentRefs = sanitizeBibleRefEntries(
        [clean, ...bibleRecentRefs.filter(ref => `${normalizeBibleRefKey(ref.query)}|${normalizeBibleRefKey(ref.versionId || '')}` !== key)],
        MAX_BIBLE_RECENT_REFS
      );
      if (!opts.silent) saveToStorageDebounced();
      renderBibleReferencePicker();
      renderMirrorBibleReferencePicker();
    }

    function pinBibleReference(entry, opts = {}) {
      const cleanList = sanitizeBibleRefEntries([entry], 1);
      if (!cleanList.length) return;
      const clean = cleanList[0];
      const key = `${normalizeBibleRefKey(clean.query)}|${normalizeBibleRefKey(clean.versionId || '')}`;
      biblePinnedRefs = sanitizeBibleRefEntries(
        [clean, ...biblePinnedRefs.filter(ref => `${normalizeBibleRefKey(ref.query)}|${normalizeBibleRefKey(ref.versionId || '')}` !== key)],
        MAX_BIBLE_PINNED_REFS
      );
      addBibleRecentReference(clean, { silent: true });
      if (!opts.silent) saveToStorageDebounced();
      renderBibleReferencePicker();
      renderMirrorBibleReferencePicker();
    }

    function unpinBibleReference(query, versionId, opts = {}) {
      const key = `${normalizeBibleRefKey(query)}|${normalizeBibleRefKey(versionId || '')}`;
      biblePinnedRefs = biblePinnedRefs.filter(ref => `${normalizeBibleRefKey(ref.query)}|${normalizeBibleRefKey(ref.versionId || '')}` !== key);
      if (!opts.silent) saveToStorageDebounced();
      renderBibleReferencePicker();
      renderMirrorBibleReferencePicker();
    }

    function isPinnedBibleReference(query, versionId) {
      const key = `${normalizeBibleRefKey(query)}|${normalizeBibleRefKey(versionId || '')}`;
      return biblePinnedRefs.some(ref => `${normalizeBibleRefKey(ref.query)}|${normalizeBibleRefKey(ref.versionId || '')}` === key);
    }

    function setBibleReferencePickerOpen(open) {
      const picker = document.getElementById('bible-ref-picker');
      const btn = document.getElementById('bible-ref-history-btn');
      if (!picker || !btn) return;
      const shouldOpen = !!open && sidebarTab === 'bible';
      picker.style.display = shouldOpen ? 'block' : 'none';
      btn.classList.toggle('active', shouldOpen);
      if (shouldOpen) {
        const ac = document.getElementById('search-autocomplete');
        if (ac) ac.style.display = 'none';
        setMirrorBibleReferencePickerOpen(false);
      }
    }

    function setMirrorBibleReferencePickerOpen(open) {
      const picker = document.getElementById('nav-mirror-bible-ref-picker');
      const btn = document.getElementById('nav-mirror-ref-history-btn');
      if (!picker || !btn) return;
      const shouldOpen = !!open && sidebarTab === 'bible';
      picker.style.display = shouldOpen ? 'block' : 'none';
      btn.classList.toggle('active', shouldOpen);
      if (shouldOpen) {
        const results = document.getElementById('nav-mirror-results');
        if (results) results.style.display = 'none';
        setBibleReferencePickerOpen(false);
      }
    }

    function applyBibleReferenceEntry(entry) {
      if (!entry || !entry.query) return;
      if (entry.versionId && bibles[entry.versionId]) {
        activeBibleVersion = entry.versionId;
        renderVersionBar();
      }
      const input = document.getElementById('song-search');
      if (input) input.value = entry.query;
      const mirror = document.getElementById('nav-mirror-search');
      if (mirror) mirror.value = entry.query;
      setSearchValueForTab('bible', entry.query);
      setBibleReferencePickerOpen(false);
      setMirrorBibleReferencePickerOpen(false);
      handleSearchImmediate(entry.query, 'bible');
      addBibleRecentReference(entry);
    }

    function renderBibleReferencePicker() {
      const picker = document.getElementById('bible-ref-picker');
      if (!picker) return;
      if (sidebarTab !== 'bible') {
        picker.style.display = 'none';
        picker.innerHTML = '';
        return;
      }
      picker.innerHTML = '';
      const groups = [
        { label: t('ui_pinned'), items: biblePinnedRefs, pinnedGroup: true },
        {
          label: t('ui_recent'),
          items: bibleRecentRefs.filter(ref => !isPinnedBibleReference(ref.query, ref.versionId)),
          pinnedGroup: false
        }
      ];
      let hasRows = false;
      groups.forEach(group => {
        const label = document.createElement('div');
        label.className = 'bible-ref-group-label';
        label.textContent = group.label;
        picker.appendChild(label);
        if (!group.items.length) {
          const empty = document.createElement('div');
          empty.className = 'bible-ref-empty';
          empty.textContent = group.pinnedGroup ? t('ui_no_pinned_references_yet') : t('ui_no_recent_references_yet');
          picker.appendChild(empty);
          return;
        }
        hasRows = true;
        group.items.forEach(ref => {
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'bible-ref-item';
          row.onmousedown = (e) => e.preventDefault();
          row.onclick = () => applyBibleReferenceEntry(ref);
          const main = document.createElement('span');
          main.className = 'bible-ref-item-main';
          const title = document.createElement('span');
          title.className = 'bible-ref-item-title';
          title.textContent = ref.title || ref.query;
          const meta = document.createElement('span');
          meta.className = 'bible-ref-item-meta';
          meta.textContent = ref.versionId || t('ui_current_version');
          main.appendChild(title);
          main.appendChild(meta);
          row.appendChild(main);
          const pin = document.createElement('button');
          pin.type = 'button';
          pin.className = 'bible-ref-item-pin' + (isPinnedBibleReference(ref.query, ref.versionId) ? ' is-pinned' : '');
          pin.textContent = 'P';
          pin.title = isPinnedBibleReference(ref.query, ref.versionId) ? t('ui_unpin_reference') : t('ui_pin_reference');
          pin.onmousedown = (e) => e.preventDefault();
          pin.onclick = (e) => {
            e.stopPropagation();
            if (isPinnedBibleReference(ref.query, ref.versionId)) unpinBibleReference(ref.query, ref.versionId);
            else pinBibleReference(ref);
          };
          row.appendChild(pin);
          picker.appendChild(row);
        });
      });
      if (!hasRows) {
        const empty = document.createElement('div');
        empty.className = 'bible-ref-empty';
        empty.textContent = t('ui_search_bible_reference_pin_help');
        picker.appendChild(empty);
      }
    }

    function renderMirrorBibleReferencePicker() {
      const picker = document.getElementById('nav-mirror-bible-ref-picker');
      if (!picker) return;
      if (sidebarTab !== 'bible') {
        picker.style.display = 'none';
        picker.innerHTML = '';
        return;
      }
      picker.innerHTML = '';
      const groups = [
        { label: t('ui_pinned'), items: biblePinnedRefs, pinnedGroup: true },
        {
          label: t('ui_recent'),
          items: bibleRecentRefs.filter(ref => !isPinnedBibleReference(ref.query, ref.versionId)),
          pinnedGroup: false
        }
      ];
      let hasRows = false;
      groups.forEach(group => {
        const label = document.createElement('div');
        label.className = 'bible-ref-group-label';
        label.textContent = group.label;
        picker.appendChild(label);
        if (!group.items.length) {
          const empty = document.createElement('div');
          empty.className = 'bible-ref-empty';
          empty.textContent = group.pinnedGroup ? t('ui_no_pinned_references_yet') : t('ui_no_recent_references_yet');
          picker.appendChild(empty);
          return;
        }
        hasRows = true;
        group.items.forEach(ref => {
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'bible-ref-item';
          row.onmousedown = (e) => e.preventDefault();
          row.onclick = () => {
            applyBibleReferenceEntry(ref);
            const mirror = document.getElementById('nav-mirror-search');
            if (mirror) mirror.focus();
          };
          const main = document.createElement('span');
          main.className = 'bible-ref-item-main';
          const title = document.createElement('span');
          title.className = 'bible-ref-item-title';
          title.textContent = ref.title || ref.query;
          const meta = document.createElement('span');
          meta.className = 'bible-ref-item-meta';
          meta.textContent = ref.versionId || t('ui_current_version');
          main.appendChild(title);
          main.appendChild(meta);
          row.appendChild(main);
          const pin = document.createElement('button');
          pin.type = 'button';
          pin.className = 'bible-ref-item-pin' + (isPinnedBibleReference(ref.query, ref.versionId) ? ' is-pinned' : '');
          pin.textContent = 'P';
          pin.title = isPinnedBibleReference(ref.query, ref.versionId) ? t('ui_unpin_reference') : t('ui_pin_reference');
          pin.onmousedown = (e) => e.preventDefault();
          pin.onclick = (e) => {
            e.stopPropagation();
            if (isPinnedBibleReference(ref.query, ref.versionId)) unpinBibleReference(ref.query, ref.versionId);
            else pinBibleReference(ref);
          };
          row.appendChild(pin);
          picker.appendChild(row);
        });
      });
      if (!hasRows) {
        const empty = document.createElement('div');
        empty.className = 'bible-ref-empty';
        empty.textContent = t('ui_search_bible_reference_pin_help');
        picker.appendChild(empty);
      }
    }

    function updateBibleSearchToolsVisibility() {
      const isBible = sidebarTab === 'bible';
      const pinBtn = document.getElementById('bible-ref-pin-current');
      const historyBtn = document.getElementById('bible-ref-history-btn');
      const mirrorPinBtn = document.getElementById('nav-mirror-ref-pin-current');
      const mirrorHistoryBtn = document.getElementById('nav-mirror-ref-history-btn');
      if (pinBtn) pinBtn.style.display = isBible ? 'inline-flex' : 'none';
      if (historyBtn) historyBtn.style.display = isBible ? 'inline-flex' : 'none';
      if (mirrorPinBtn) mirrorPinBtn.style.display = isBible ? 'inline-flex' : 'none';
      if (mirrorHistoryBtn) mirrorHistoryBtn.style.display = isBible ? 'inline-flex' : 'none';
      if (!isBible) {
        setBibleReferencePickerOpen(false);
        setMirrorBibleReferencePickerOpen(false);
      }
    }

    function bindBibleReferenceSearchTools() {
      const input = document.getElementById('song-search');
      const pinBtn = document.getElementById('bible-ref-pin-current');
      const historyBtn = document.getElementById('bible-ref-history-btn');
      if (!input || !pinBtn || !historyBtn || historyBtn.dataset.bound === '1') return;
      historyBtn.dataset.bound = '1';
      pinBtn.onclick = () => {
        const ref = getCurrentBibleRefFromView();
        if (!ref) {
          showToast('No active Bible reference to pin');
          return;
        }
        pinBibleReference(ref);
        showToast(t('reference_pinned'));
      };
      historyBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        renderBibleReferencePicker();
        const picker = document.getElementById('bible-ref-picker');
        const shouldOpen = !picker || picker.style.display === 'none';
        setBibleReferencePickerOpen(shouldOpen);
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') setBibleReferencePickerOpen(false);
      });
    }

    function applyAutoLiteralTranslations() {
      const roots = AUTO_I18N_ROOT_SELECTORS
        .map((selector) => document.querySelector(selector))
        .filter(Boolean);
      const skipSelector = [
        '#song-list',
        '#version-bar',
        '#search-autocomplete',
        '#bible-ref-picker',
        '#nav-mirror-results',
        '#nav-mirror-bible-ref-picker',
        '#dual-version-secondary-menu',
        '#scene-list',
        '#sources-list',
        '#controls-panel-body',
        '#extras-panel-body',
        '#new-song-search-results',
        '#auto-lyrics-results',
        '#remote-show-relay-value',
        '#remote-show-conn-state',
        '#remote-show-detected-value',
        '#remote-show-resolved',
        '#remote-show-heartbeat',
        '#remote-show-retry',
        '#remote-show-last-error',
        '#remote-show-debug-log'
      ].join(',');
      const translateAttr = (el, attrName, sourceName) => {
        const stored = el.dataset[sourceName];
        const raw = stored != null ? stored : String(el.getAttribute(attrName) || '').trim();
        if (!raw) return;
        if (stored == null) el.dataset[sourceName] = raw;
        const key = AUTO_I18N_LITERAL_MAP[raw];
        if (key) el.setAttribute(attrName, t(key));
      };
      roots.forEach((root) => {
        root.querySelectorAll('*').forEach((el) => {
          if (!el || el.closest(skipSelector)) return;
          if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
          if (!el.hasAttribute('data-i18n') && el.children.length === 0) {
            const raw = el.dataset.i18nAutoText != null ? el.dataset.i18nAutoText : String(el.textContent || '').trim();
            if (raw) {
              if (el.dataset.i18nAutoText == null) el.dataset.i18nAutoText = raw;
              const key = AUTO_I18N_LITERAL_MAP[raw];
              if (key) el.textContent = t(key);
            }
          }
          if (!el.hasAttribute('data-i18n-title')) translateAttr(el, 'title', 'i18nAutoTitle');
          if (!el.hasAttribute('data-i18n-placeholder')) translateAttr(el, 'placeholder', 'i18nAutoPlaceholder');
          if (!el.hasAttribute('data-i18n-aria-label')) translateAttr(el, 'aria-label', 'i18nAutoAriaLabel');
        });
      });
    }
    function t(key) {
      const dict = I18N[currentLanguage] || I18N.en || {};
      if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
      const fallback = I18N.en || {};
      return fallback[key] || key;
    }

    function refreshTranslatedRuntimeUi() {
      const fontHint = document.getElementById('font-upload-hint');
      if (fontHint) {
        fontHint.innerText = customFonts.length
          ? t(customFonts.length > 1 ? 'settings_custom_fonts_loaded_plural' : 'settings_custom_fonts_loaded').replace('{count}', String(customFonts.length))
          : t('settings_no_custom_font_loaded');
      }
      const bgHint = document.getElementById('bg-upload-hint');
      if (bgHint) bgHint.innerText = bgUploadDataUrl ? t('settings_image_selected') : t('settings_no_image_selected');
      const bgVideoHint = document.getElementById('bg-video-upload-hint');
      if (bgVideoHint) bgVideoHint.innerText = bgVideoUploadDataUrl ? t('settings_video_selected') : t('settings_no_video_selected');
      renderCustomFontList();
      renderPresetList();
    }

    function refreshLanguageSensitiveViews() {
      renderBibleReferencePicker();
      renderMirrorBibleReferencePicker();
      renderVersionBar();
      updateBibleLists();
      renderSongs();
      renderDualVersionPickers();
      if (footerBibleVersionPopoverOpen) {
        renderFooterBibleVersionPopover();
        requestAnimationFrame(positionFooterBibleVersionPopover);
      }
      if (outputPopoverOpen) {
        renderOutputScreenPopover();
      }
      const abPopup = document.getElementById('ab-settings-popup');
      if (abPopup && abPopup.classList.contains('open')) {
        buildAbLangSubmenu();
      }
    }

    function applyLanguage() {
      document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (!key) return;
        el.textContent = t(key);
      });
      document.querySelectorAll('[data-i18n-title]').forEach(el => {
        const key = el.getAttribute('data-i18n-title');
        if (!key) return;
        el.title = t(key);
      });
      document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
        const key = el.getAttribute('data-i18n-placeholder');
        if (!key) return;
        el.setAttribute('placeholder', t(key));
      });
      document.querySelectorAll('[data-i18n-aria-label]').forEach(el => {
        const key = el.getAttribute('data-i18n-aria-label');
        if (!key) return;
        el.setAttribute('aria-label', t(key));
      });
      if (!isLive || !livePointer || livePointer.kind !== 'bible') {
        const previewRefTextEl = document.getElementById('previewRefText');
        const previewMainTextEl = document.getElementById('previewMainText');
        const previewVerseTextEl = document.getElementById('previewVerseText');
        const previewRef = t('preview_ref_default');
        const previewVer = t('preview_version_default');
        const previewBody = `<span class="preview-verse-sup">1</span>${t('preview_verse_default')}`;
        if (previewRefTextEl) previewRefTextEl.innerHTML = `${previewRef}${previewVer ? ' (' + previewVer + ')' : ''}`;
        if (previewMainTextEl) previewMainTextEl.innerHTML = previewBody;
        if (previewVerseTextEl) previewVerseTextEl.innerHTML = previewBody;
        styleCanvasState.sample = { ref: previewRef, version: previewVer, verseHtml: previewBody };
      }
      updateSearchPlaceholder();
      updateStatusText();
      setupExplicitTooltips();
      renderLtStylePicker();
      renderSidebarQuickActionsPanel();
      refreshTranslatedRuntimeUi();
      refreshLanguageSensitiveViews();
      if (editingStyleId) updateStyleEditorMeta(ltStyles[editingStyleId] || { type: 'custom' });
      applyAutoLiteralTranslations();
    }

    function populateLanguageSelect() {
      const select = document.getElementById('language-select');
      if (!select) return;
      const prev = select.value || currentLanguage || 'en';
      select.innerHTML = '';
      LANGUAGES.forEach(lang => {
        const opt = document.createElement('option');
        opt.value = lang.code;
        opt.textContent = lang.label;
        select.appendChild(opt);
      });
      select.value = prev;
      if (!select.value) select.value = currentLanguage || 'en';
    }

    function setLanguage(lang, opts = {}) {
      const known = LANGUAGES.some(entry => entry.code === lang);
      const next = known ? lang : 'en';
      const select = document.getElementById('language-select');
      if (select && !select.options.length) populateLanguageSelect();
      currentLanguage = next;
      try { localStorage.setItem('bible_app_language', next); } catch (_) {}
      document.documentElement.lang = next;
      if (select) select.value = next;
      applyLanguage();
      if (!opts.silent) saveToStorage();
    }

    function handleLanguageChange() {
      const select = document.getElementById('language-select');
      if (!select) return;
      setLanguage(select.value);
    }

    function updateStatusText() {
      const text = document.getElementById('status-text');
      if (!text) return;
      text.textContent = isDisplayOnline ? t('status_online') : t('status_offline');
    }

    const previewBaseScale = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--preview-base-scale') || '1') || 1;
    const BIBLE_BOOKS = {1:"Genesis",2:"Exodus",3:"Leviticus",4:"Numbers",5:"Deuteronomy",6:"Joshua",7:"Judges",8:"Ruth",9:"1 Samuel",10:"2 Samuel",11:"1 Kings",12:"2 Kings",13:"1 Chronicles",14:"2 Chronicles",15:"Ezra",16:"Nehemiah",17:"Esther",18:"Job",19:"Psalms",20:"Proverbs",21:"Ecclesiastes",22:"Song of Solomon",23:"Isaiah",24:"Jeremiah",25:"Lamentations",26:"Ezekiel",27:"Daniel",28:"Hosea",29:"Joel",30:"Amos",31:"Obadiah",32:"Jonah",33:"Micah",34:"Nahum",35:"Habakkuk",36:"Zephaniah",37:"Haggai",38:"Zechariah",39:"Malachi",40:"Matthew",41:"Mark",42:"Luke",43:"John",44:"Acts",45:"Romans",46:"1 Corinthians",47:"2 Corinthians",48:"Galatians",49:"Ephesians",50:"Philippians",51:"Colossians",52:"1 Thessalonians",53:"2 Thessalonians",54:"1 Timothy",55:"2 Timothy",56:"Titus",57:"Philemon",58:"Hebrews",59:"James",60:"1 Peter",61:"2 Peter",62:"1 John",63:"2 John",64:"3 John",65:"Jude",66:"Revelation"};
    function persistModeSettings() {
      if (!stateReady || isRestoringBackup) {
        pendingModePersist = true;
        return;
      }
      const snapshot = getModeSettingsSnapshot();
      if (!snapshot) return;
      const payload = { key: 'modeSettings', value: snapshot, updatedAt: Date.now() };
      idbPut(STORE_STATE, payload).catch(() => {});
    }

    function schedulePersistModeSettings() {
      if (!stateReady || isRestoringBackup) {
        pendingModePersist = true;
        return;
      }
      clearTimeout(modeSaveTimer);
      modeSaveTimer = setTimeout(() => {
        persistModeSettings();
      }, 500);
    }

    function persistBackgroundState() {
      if (!stateReady || isRestoringBackup) {
        pendingBgPersist = true;
        return;
      }
      const snapshot = getBackgroundSnapshot();
      if (!snapshot) return;
      const payload = { key: 'bgSettings', value: snapshot, updatedAt: Date.now() };
      idbPut(STORE_STATE, payload).catch(() => {});
    }

    function schedulePersistBackground() {
      if (!stateReady || isRestoringBackup) {
        pendingBgPersist = true;
        return;
      }
      clearTimeout(bgSaveTimer);
      bgSaveTimer = setTimeout(() => {
        persistBackgroundState();
      }, 500);
    }

      // Theme switching logic
      function handleThemeChange() {
        const select = document.getElementById('theme-select');
        const rawTheme = select.value;
        const theme = normalizeThemeId(rawTheme);
        if (theme !== rawTheme) select.value = theme;
        const root = document.documentElement;
        /* Set theme identifier for theme-specific CSS */
        root.setAttribute('data-theme', theme);
        /* Persist theme name for other windows */
        try { localStorage.setItem('bible_app_current_theme', theme); } catch(_) {}
        /* Persist theme for splash screen on next launch */
        try { if (window.BSPDesktop && window.BSPDesktop.saveTheme) window.BSPDesktop.saveTheme(theme); } catch(_) {}
        /* Set light/dark mode attribute for CSS overrides */
        const isLight = (theme === 'liquid-glass' || theme === 'paperlight');
        if (isLight) {
          root.setAttribute('data-theme-mode', 'light');
        } else {
          root.removeAttribute('data-theme-mode');
          /* Reset material variables to dark defaults when switching back */
          root.style.setProperty('--material-chrome', 'rgba(30, 30, 30, 0.78)');
          root.style.setProperty('--material-thin', 'rgba(44, 44, 46, 0.6)');
          root.style.setProperty('--material-thick', 'rgba(28, 28, 30, 0.92)');
          root.style.setProperty('--material-ultrathin', 'rgba(255, 255, 255, 0.03)');
          root.style.setProperty('--text-tertiary', '#6e6e73');
          root.style.setProperty('--border-elevated', 'rgba(255, 255, 255, 0.12)');
          root.style.setProperty('--danger', '#ff453a');
          root.style.setProperty('--success', '#30d158');
          root.style.setProperty('--warning', '#ffd60a');
        }
        switch (theme) {
          case 'dark':
            const darkColor = '#101010';
            root.style.setProperty('--bg-dark', darkColor);
            root.style.setProperty('--bg-panel', darkColor);
            root.style.setProperty('--accent', darkColor);
            root.style.setProperty('--accent-light', darkColor);
            root.style.setProperty('--accent-dark', darkColor);
            root.style.setProperty('--text', '#e0e0e0');
            root.style.setProperty('--text-secondary', '#b0b0b0');
            root.style.setProperty('--border', '#2a2a2a');
            root.style.setProperty('--panel-content-bg', darkColor);
            root.style.setProperty('--panel-section-bg', 'linear-gradient(135deg, rgba(255,255,255,0.08), rgba(255,255,255,0.02))');
            root.style.setProperty('--section-label-color', '#ffffff');
            root.style.setProperty('--settings-footer-color', '#e0e0e0');
            root.style.setProperty('--settings-footer-link-color', '#e0e0e0');
            root.style.setProperty('--tab-active-color', '#0ea5e9');
            root.style.setProperty('--button-border', 'rgba(255, 255, 255, 0.18)');
            root.style.setProperty('--button-live-border', 'rgba(248, 113, 113, 0.8)');
            root.style.setProperty('--button-shadow', 'rgba(255, 255, 255, 0.16)');
            root.style.setProperty('--header-toolbar-bg', darkColor);
            root.style.setProperty('--activity-bar-bg', darkColor);
            root.style.setProperty('--body-bg', darkColor);
            root.style.setProperty('--body-radial', 'none');
            root.style.setProperty('--studio-dock-bg', darkColor);
            root.style.setProperty('--footer-bar-bg', darkColor);
            root.style.setProperty('--studio-pane-bg', darkColor);
            root.style.setProperty('--studio-pane-title-bg', '#1a1a1a');
            root.style.setProperty('--program-panel-bg', darkColor);
            break;
          case 'thamar-black':
            root.style.setProperty('--bg-dark', '#181818');
            root.style.setProperty('--bg-panel', '#1e1e1e');
            root.style.setProperty('--accent', '#2C5B85');
            root.style.setProperty('--accent-light', '#3a7ab5');
            root.style.setProperty('--accent-dark', '#1e4060');
            root.style.setProperty('--text', '#e0e0e0');
            root.style.setProperty('--text-secondary', '#868686');
            root.style.setProperty('--border', '#2a2a2a');
            root.style.setProperty('--panel-content-bg', '#1e1e1e');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(135deg, rgba(255,255,255,0.04), rgba(255,255,255,0.01))');
            root.style.setProperty('--section-label-color', '#3a7ab5');
            root.style.setProperty('--settings-footer-color', '#868686');
            root.style.setProperty('--settings-footer-link-color', '#3a7ab5');
            root.style.setProperty('--tab-active-color', '#3a7ab5');
            root.style.setProperty('--button-border', 'rgba(134, 134, 134, 0.3)');
            root.style.setProperty('--button-live-border', 'rgba(248, 113, 113, 0.7)');
            root.style.setProperty('--button-shadow', 'rgba(0, 0, 0, 0.4)');
            root.style.setProperty('--header-toolbar-bg', '#1e1e1e');
            root.style.setProperty('--header-btn-bg', '#252525');
            root.style.setProperty('--activity-bar-bg', '#141414');
            root.style.setProperty('--body-bg', '#181818');
            root.style.setProperty('--body-radial', 'none');
            root.style.setProperty('--studio-dock-bg', '#1e1e1e');
            root.style.setProperty('--footer-bar-bg', '#141414');
            root.style.setProperty('--studio-pane-bg', '#1a1a1a');
            root.style.setProperty('--studio-pane-title-bg', '#1e1e1e');
            root.style.setProperty('--program-panel-bg', '#181818');
            break;
          case 'sunset':
            root.style.setProperty('--bg-dark', '#2c1a1a');
            root.style.setProperty('--bg-panel', '#3b2323');
            root.style.setProperty('--accent', '#ff7e5f');
            root.style.setProperty('--accent-light', '#feb47b');
            root.style.setProperty('--accent-dark', '#b24592');
            root.style.setProperty('--text', '#fff4e6');
            root.style.setProperty('--text-secondary', '#ffd6b3');
            root.style.setProperty('--border', '#b24592');
            root.style.setProperty('--panel-content-bg', '#3b2323');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.02))');
            root.style.setProperty('--section-label-color', '#ffffff');
            root.style.setProperty('--tab-active-color', '#feb47b');
            root.style.setProperty('--button-border', 'rgba(255, 255, 255, 0.12)');
            root.style.setProperty('--button-live-border', 'rgba(255, 255, 255, 0.7)');
            root.style.setProperty('--button-shadow', 'rgba(255, 255, 255, 0.1)');
            root.style.setProperty('--header-toolbar-bg', '#3b2323');
            root.style.setProperty('--activity-bar-bg', 'linear-gradient(180deg, #2c1a1a, #231414)');
            root.style.setProperty('--body-bg', 'linear-gradient(180deg, #2c1a1a 0%, #1e1212 100%)');
            root.style.setProperty('--body-radial', 'radial-gradient(1200px 700px at 10% -20%, rgba(255, 126, 95, 0.1), transparent 55%)');
            root.style.setProperty('--studio-dock-bg', '#3b2323');
            root.style.setProperty('--footer-bar-bg', '#2c1a1a');
            root.style.setProperty('--studio-pane-bg', '#321e1e');
            root.style.setProperty('--studio-pane-title-bg', '#3b2323');
            root.style.setProperty('--program-panel-bg', 'linear-gradient(180deg, #2c1a1a, #231414)');
            break;
          case 'neon-horizon':
            root.style.setProperty('--bg-dark', '#111d1a');
            root.style.setProperty('--bg-panel', '#162923');
            root.style.setProperty('--accent', '#32e0a1');
            root.style.setProperty('--accent-light', '#7af7d0');
            root.style.setProperty('--accent-dark', '#148a64');
            root.style.setProperty('--text', '#e8fff7');
            root.style.setProperty('--text-secondary', '#9ad9c6');
            root.style.setProperty('--border', '#239d7a');
            root.style.setProperty('--panel-content-bg', '#162923');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(145deg, rgba(50, 224, 161, 0.14), rgba(15, 41, 34, 0.45))');
            root.style.setProperty('--section-label-color', '#7af7d0');
            root.style.setProperty('--tab-active-color', '#32e0a1');
            root.style.setProperty('--button-border', 'rgba(122, 247, 208, 0.28)');
            root.style.setProperty('--button-live-border', 'rgba(255, 116, 121, 0.72)');
            root.style.setProperty('--button-shadow', 'rgba(0, 0, 0, 0.42)');
            root.style.setProperty('--header-toolbar-bg', '#193328');
            root.style.setProperty('--activity-bar-bg', 'linear-gradient(180deg, #132720, #0f1f1a)');
            root.style.setProperty('--body-bg', 'linear-gradient(160deg, #0f1a17 0%, #142723 46%, #0d1916 100%)');
            root.style.setProperty('--body-radial', 'radial-gradient(1050px 650px at 8% -10%, rgba(50, 224, 161, 0.22), transparent 55%), radial-gradient(900px 560px at 88% 115%, rgba(38, 189, 139, 0.12), transparent 60%)');
            root.style.setProperty('--studio-dock-bg', '#172b24');
            root.style.setProperty('--footer-bar-bg', '#13231d');
            root.style.setProperty('--studio-pane-bg', '#14241f');
            root.style.setProperty('--studio-pane-title-bg', '#1a3028');
            root.style.setProperty('--program-panel-bg', 'linear-gradient(180deg, #10201b, #0c1714)');
            break;
          case 'midnight-bloom':
            root.style.setProperty('--bg-dark', '#141428');
            root.style.setProperty('--bg-panel', '#202043');
            root.style.setProperty('--accent', '#8b7bff');
            root.style.setProperty('--accent-light', '#ff6fae');
            root.style.setProperty('--accent-dark', '#5142cc');
            root.style.setProperty('--text', '#f1efff');
            root.style.setProperty('--text-secondary', '#bbb3f0');
            root.style.setProperty('--border', '#7467e8');
            root.style.setProperty('--panel-content-bg', '#202043');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(145deg, rgba(139, 123, 255, 0.14), rgba(255, 111, 174, 0.10))');
            root.style.setProperty('--section-label-color', '#c8beff');
            root.style.setProperty('--tab-active-color', '#ff85bb');
            root.style.setProperty('--button-border', 'rgba(200, 190, 255, 0.32)');
            root.style.setProperty('--button-live-border', 'rgba(255, 139, 177, 0.74)');
            root.style.setProperty('--button-shadow', 'rgba(8, 5, 24, 0.52)');
            root.style.setProperty('--header-toolbar-bg', '#25234a');
            root.style.setProperty('--activity-bar-bg', 'linear-gradient(180deg, #1a1a35, #141428)');
            root.style.setProperty('--body-bg', 'linear-gradient(165deg, #121225 0%, #1d1f3f 48%, #16152f 100%)');
            root.style.setProperty('--body-radial', 'radial-gradient(1100px 640px at 12% -18%, rgba(139, 123, 255, 0.25), transparent 58%), radial-gradient(780px 520px at 84% 108%, rgba(255, 111, 174, 0.16), transparent 60%)');
            root.style.setProperty('--studio-dock-bg', '#23244a');
            root.style.setProperty('--footer-bar-bg', '#1a1a34');
            root.style.setProperty('--studio-pane-bg', '#1b1b37');
            root.style.setProperty('--studio-pane-title-bg', '#26264f');
            root.style.setProperty('--program-panel-bg', 'linear-gradient(180deg, #171735, #121227)');
            break;
          case 'liquid-glass':
            root.style.setProperty('--bg-dark', 'rgba(238, 240, 248, 0.55)');
            root.style.setProperty('--bg-panel', 'rgba(255, 255, 255, 0.38)');
            root.style.setProperty('--accent', '#007AFF');
            root.style.setProperty('--accent-light', '#409CFF');
            root.style.setProperty('--accent-dark', '#0055D4');
            root.style.setProperty('--accent-hover', '#0062CC');
            root.style.setProperty('--text', '#1c1c1e');
            root.style.setProperty('--text-secondary', '#6e6e73');
            root.style.setProperty('--text-tertiary', '#aeaeb2');
            root.style.setProperty('--border', 'rgba(255, 255, 255, 0.45)');
            root.style.setProperty('--border-elevated', 'rgba(255, 255, 255, 0.55)');
            root.style.setProperty('--panel-content-bg', 'rgba(255, 255, 255, 0.28)');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(135deg, rgba(255, 255, 255, 0.42), rgba(255, 255, 255, 0.15))');
            root.style.setProperty('--section-label-color', '#007AFF');
            root.style.setProperty('--settings-footer-color', '#6e6e73');
            root.style.setProperty('--settings-footer-link-color', '#007AFF');
            root.style.setProperty('--tab-active-color', '#007AFF');
            root.style.setProperty('--button-border', 'rgba(255, 255, 255, 0.50)');
            root.style.setProperty('--button-live-border', 'rgba(255, 59, 48, 0.65)');
            root.style.setProperty('--button-shadow', 'rgba(0, 0, 0, 0.04)');
            root.style.setProperty('--header-toolbar-bg', 'rgba(255, 255, 255, 0.35)');
            root.style.setProperty('--header-btn-bg', 'rgba(255, 255, 255, 0.32)');
            root.style.setProperty('--activity-bar-bg', 'rgba(255, 255, 255, 0.25)');
            root.style.setProperty('--body-bg', 'linear-gradient(145deg, #c7d0e0 0%, #b8c4da 30%, #d4d0e8 60%, #c2cce0 100%)');
            root.style.setProperty('--body-radial', 'radial-gradient(900px 500px at 25% 15%, rgba(120, 160, 255, 0.15), transparent 60%), radial-gradient(700px 400px at 75% 80%, rgba(200, 160, 255, 0.10), transparent 55%)');
            root.style.setProperty('--studio-dock-bg', 'rgba(255, 255, 255, 0.30)');
            root.style.setProperty('--footer-bar-bg', 'rgba(255, 255, 255, 0.28)');
            root.style.setProperty('--studio-pane-bg', 'rgba(255, 255, 255, 0.22)');
            root.style.setProperty('--studio-pane-title-bg', 'rgba(255, 255, 255, 0.35)');
            root.style.setProperty('--program-panel-bg', 'rgba(255, 255, 255, 0.18)');
            root.style.setProperty('--material-chrome', 'rgba(255, 255, 255, 0.45)');
            root.style.setProperty('--material-thin', 'rgba(255, 255, 255, 0.30)');
            root.style.setProperty('--material-thick', 'rgba(255, 255, 255, 0.55)');
            root.style.setProperty('--material-ultrathin', 'rgba(255, 255, 255, 0.08)');
            root.style.setProperty('--danger', '#ff3b30');
            root.style.setProperty('--success', '#28cd41');
            root.style.setProperty('--warning', '#ff9500');
            break;
          case 'apple-music':
            root.style.setProperty('--bg-dark', '#1c1c1e');
            root.style.setProperty('--bg-panel', '#2c2c2e');
            root.style.setProperty('--accent', '#fc3c44');
            root.style.setProperty('--accent-light', '#ff6169');
            root.style.setProperty('--accent-dark', '#d42f36');
            root.style.setProperty('--accent-hover', '#e63740');
            root.style.setProperty('--text', '#f5f5f7');
            root.style.setProperty('--text-secondary', '#98989d');
            root.style.setProperty('--text-tertiary', '#636366');
            root.style.setProperty('--border', '#3a3a3c');
            root.style.setProperty('--border-elevated', 'rgba(255, 255, 255, 0.10)');
            root.style.setProperty('--panel-content-bg', '#2c2c2e');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(135deg, rgba(255,255,255,0.05), rgba(255,255,255,0.02)');
            root.style.setProperty('--section-label-color', '#fc3c44');
            root.style.setProperty('--settings-footer-color', '#98989d');
            root.style.setProperty('--settings-footer-link-color', '#fc3c44');
            root.style.setProperty('--tab-active-color', '#fc3c44');
            root.style.setProperty('--button-border', 'rgba(255, 255, 255, 0.12)');
            root.style.setProperty('--button-live-border', 'rgba(252, 60, 68, 0.6)');
            root.style.setProperty('--button-shadow', 'rgba(0, 0, 0, 0.35)');
            root.style.setProperty('--header-toolbar-bg', '#242426');
            root.style.setProperty('--header-btn-bg', '#323234');
            root.style.setProperty('--activity-bar-bg', '#1a1a1c');
            root.style.setProperty('--body-bg', '#1c1c1e');
            root.style.setProperty('--body-radial', 'radial-gradient(1400px 800px at 30% -10%, rgba(252, 60, 68, 0.06), transparent 55%)');
            root.style.setProperty('--studio-dock-bg', '#2c2c2e');
            root.style.setProperty('--footer-bar-bg', '#1a1a1c');
            root.style.setProperty('--studio-pane-bg', '#252527');
            root.style.setProperty('--studio-pane-title-bg', '#2c2c2e');
            root.style.setProperty('--program-panel-bg', '#202022');
            root.style.setProperty('--material-chrome', 'rgba(44, 44, 46, 0.78)');
            root.style.setProperty('--material-thin', 'rgba(50, 50, 52, 0.6)');
            root.style.setProperty('--material-thick', 'rgba(38, 38, 40, 0.92)');
            root.style.setProperty('--material-ultrathin', 'rgba(255, 255, 255, 0.03)');
            root.style.setProperty('--danger', '#ff453a');
            root.style.setProperty('--success', '#30d158');
            root.style.setProperty('--warning', '#ffd60a');
            break;
          case 'paperlight':
            root.style.setProperty('--bg-dark', '#f7f4ec');
            root.style.setProperty('--bg-panel', '#fffdf7');
            root.style.setProperty('--accent', '#b86a2f');
            root.style.setProperty('--accent-light', '#d88f52');
            root.style.setProperty('--accent-dark', '#8f4f1f');
            root.style.setProperty('--accent-hover', '#a45b28');
            root.style.setProperty('--text', '#2b2620');
            root.style.setProperty('--text-secondary', '#75685c');
            root.style.setProperty('--text-tertiary', '#a7988a');
            root.style.setProperty('--border', '#dccbb6');
            root.style.setProperty('--border-elevated', 'rgba(76, 46, 22, 0.22)');
            root.style.setProperty('--panel-content-bg', '#fffaf2');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(145deg, rgba(255, 252, 246, 0.98), rgba(244, 232, 214, 0.70))');
            root.style.setProperty('--section-label-color', '#a85f2a');
            root.style.setProperty('--settings-footer-color', '#7e6f61');
            root.style.setProperty('--settings-footer-link-color', '#b86a2f');
            root.style.setProperty('--tab-active-color', '#b86a2f');
            root.style.setProperty('--button-border', 'rgba(111, 73, 38, 0.24)');
            root.style.setProperty('--button-live-border', 'rgba(199, 86, 77, 0.66)');
            root.style.setProperty('--button-shadow', 'rgba(68, 45, 24, 0.10)');
            root.style.setProperty('--header-toolbar-bg', '#f7efe2');
            root.style.setProperty('--header-btn-bg', '#f3e7d8');
            root.style.setProperty('--activity-bar-bg', '#f0e2d0');
            root.style.setProperty('--body-bg', 'linear-gradient(165deg, #f8f4eb 0%, #f2e7d6 54%, #efe0cb 100%)');
            root.style.setProperty('--body-radial', 'radial-gradient(900px 540px at 18% -12%, rgba(184, 106, 47, 0.12), transparent 58%), radial-gradient(780px 440px at 88% 110%, rgba(216, 143, 82, 0.10), transparent 60%)');
            root.style.setProperty('--studio-dock-bg', '#fffaf3');
            root.style.setProperty('--footer-bar-bg', '#efe2cf');
            root.style.setProperty('--studio-pane-bg', '#f9f1e6');
            root.style.setProperty('--studio-pane-title-bg', '#fffaf2');
            root.style.setProperty('--program-panel-bg', '#f3e8d9');
            root.style.setProperty('--material-chrome', 'rgba(255, 249, 240, 0.92)');
            root.style.setProperty('--material-thin', 'rgba(255, 250, 242, 0.72)');
            root.style.setProperty('--material-thick', 'rgba(245, 232, 214, 0.95)');
            root.style.setProperty('--material-ultrathin', 'rgba(98, 64, 37, 0.03)');
            root.style.setProperty('--danger', '#d9553f');
            root.style.setProperty('--success', '#3b9b5f');
            root.style.setProperty('--warning', '#c6862e');
            break;
          case 'amber':
            // Amber: Skyline's surfaces with the signal orange the panel was
            // built around. Every other theme keeps its own accent.
            root.style.setProperty('--bg-dark', '#0e1117');
            root.style.setProperty('--bg-panel', '#131923');
            root.style.setProperty('--accent', '#ed622b');
            root.style.setProperty('--accent-light', '#ff7a3d');
            root.style.setProperty('--accent-dark', '#b8461a');
            root.style.setProperty('--accent-hover', '#d9541f');
            root.style.setProperty('--text', '#edf2ff');
            root.style.setProperty('--text-secondary', '#a6afc2');
            root.style.setProperty('--border', '#2a3343');
            root.style.setProperty('--panel-content-bg', '#1e232d');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(180deg, rgba(255, 255, 255, 0.03), rgba(255, 255, 255, 0))');
            root.style.setProperty('--tab-active-color', '#ff7a3d');
            root.style.setProperty('--button-border', 'rgba(85, 97, 121, 0.5)');
            root.style.setProperty('--button-live-border', 'rgba(248, 113, 113, 0.6)');
            root.style.setProperty('--button-shadow', 'rgba(0, 0, 0, 0.35)');
            root.style.setProperty('--section-label-color', '#ff7a3d');
            root.style.setProperty('--settings-footer-color', '#a6afc2');
            root.style.setProperty('--settings-footer-link-color', '#ff7a3d');
            root.style.setProperty('--header-toolbar-bg', '#161b24');
            root.style.setProperty('--header-btn-bg', '#1d2330');
            root.style.setProperty('--activity-bar-bg', 'linear-gradient(180deg, #0f141d, #0b0f17)');
            root.style.setProperty('--body-bg', 'linear-gradient(180deg, #0d1016 0%, #0f1218 100%)');
            root.style.setProperty('--body-radial', 'radial-gradient(1200px 700px at 10% -20%, rgba(237, 98, 43, 0.10), transparent 55%)');
            root.style.setProperty('--studio-dock-bg', '#171f32');
            root.style.setProperty('--footer-bar-bg', '#181d27');
            root.style.setProperty('--studio-pane-bg', '#151b24');
            root.style.setProperty('--studio-pane-title-bg', '#1a212d');
            root.style.setProperty('--program-panel-bg', 'linear-gradient(180deg, #0b1020, #090e1a)');
            break;
          case 'charcoal':
            // Charcoal: the AI helper's warm dark palette, with the brand's
            // signal orange as the accent.
            root.style.setProperty('--bg-dark', '#0c0b0b');
            root.style.setProperty('--bg-panel', '#151312');
            root.style.setProperty('--accent', '#ff5500');
            root.style.setProperty('--accent-light', '#ff7a33');
            root.style.setProperty('--accent-dark', '#c2410c');
            root.style.setProperty('--accent-hover', '#e64c00');
            root.style.setProperty('--text', '#f4f1ee');
            root.style.setProperty('--text-secondary', '#b3aba4');
            root.style.setProperty('--text-tertiary', '#8a847e');
            root.style.setProperty('--border', '#2b2724');
            root.style.setProperty('--border-elevated', '#3a3531');
            root.style.setProperty('--panel-content-bg', '#1e1b19');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(180deg, rgba(244, 241, 238, 0.035), rgba(244, 241, 238, 0))');
            root.style.setProperty('--section-label-color', '#ff7a33');
            root.style.setProperty('--settings-footer-color', '#b3aba4');
            root.style.setProperty('--settings-footer-link-color', '#ff7a33');
            root.style.setProperty('--tab-active-color', '#ff7a33');
            root.style.setProperty('--button-border', 'rgba(244, 241, 238, 0.16)');
            root.style.setProperty('--button-live-border', 'rgba(229, 72, 59, 0.65)');
            root.style.setProperty('--button-shadow', 'rgba(0, 0, 0, 0.45)');
            root.style.setProperty('--header-toolbar-bg', '#12100f');
            root.style.setProperty('--header-btn-bg', '#1e1b19');
            root.style.setProperty('--activity-bar-bg', 'linear-gradient(180deg, #12100f, #0c0b0b)');
            root.style.setProperty('--body-bg', 'linear-gradient(180deg, #0c0b0b 0%, #0f0e0d 100%)');
            root.style.setProperty('--body-radial', 'radial-gradient(1200px 700px at 10% -20%, rgba(255, 85, 0, 0.08), transparent 55%)');
            root.style.setProperty('--studio-dock-bg', '#151312');
            root.style.setProperty('--footer-bar-bg', '#0f0e0d');
            root.style.setProperty('--studio-pane-bg', '#12100f');
            root.style.setProperty('--studio-pane-title-bg', '#1e1b19');
            root.style.setProperty('--program-panel-bg', 'linear-gradient(180deg, #0c0b0b, #090808)');
            root.style.setProperty('--material-chrome', 'rgba(21, 19, 18, 0.78)');
            root.style.setProperty('--material-thin', 'rgba(30, 27, 25, 0.6)');
            root.style.setProperty('--material-thick', 'rgba(12, 11, 11, 0.92)');
            root.style.setProperty('--material-ultrathin', 'rgba(244, 241, 238, 0.03)');
            root.style.setProperty('--danger', '#e5483b');
            root.style.setProperty('--success', '#35c46b');
            root.style.setProperty('--warning', '#ff9a4d');
            break;
          case 'skyline':
            // Skyline theme (default)
            root.style.setProperty('--bg-dark', '#0e1117');
            root.style.setProperty('--bg-panel', '#131923');
            root.style.setProperty('--accent', '#2f6df6');
            root.style.setProperty('--accent-light', '#4a86ff');
            root.style.setProperty('--accent-dark', '#1f59d4');
            root.style.setProperty('--text', '#edf2ff');
            root.style.setProperty('--text-secondary', '#a6afc2');
            root.style.setProperty('--border', '#2a3343');
            root.style.setProperty('--panel-content-bg', '#1e232d');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(180deg, rgba(255, 255, 255, 0.03), rgba(255, 255, 255, 0))');
            root.style.setProperty('--tab-active-color', '#4a86ff');
            root.style.setProperty('--button-border', 'rgba(85, 97, 121, 0.5)');
            root.style.setProperty('--button-live-border', 'rgba(248, 113, 113, 0.6)');
            root.style.setProperty('--button-shadow', 'rgba(0, 0, 0, 0.35)');
            root.style.setProperty('--section-label-color', '#4a86ff');
            root.style.setProperty('--header-toolbar-bg', '#161b24');
            root.style.setProperty('--activity-bar-bg', 'linear-gradient(180deg, #0f141d, #0b0f17)');
            root.style.setProperty('--body-bg', 'linear-gradient(180deg, #0d1016 0%, #0f1218 100%)');
            root.style.setProperty('--body-radial', 'radial-gradient(1200px 700px at 10% -20%, rgba(74, 134, 255, 0.08), transparent 55%)');
            root.style.setProperty('--studio-dock-bg', '#171f32');
            root.style.setProperty('--footer-bar-bg', '#181d27');
            root.style.setProperty('--studio-pane-bg', '#151b24');
            root.style.setProperty('--studio-pane-title-bg', '#1a212d');
            root.style.setProperty('--program-panel-bg', 'linear-gradient(180deg, #0b1020, #090e1a)');
            break;
      default:
        root.style.setProperty('--bg-dark', '#0e1117');
        root.style.setProperty('--bg-panel', '#131923');
            root.style.setProperty('--accent', '#2f6df6');
            root.style.setProperty('--accent-light', '#4a86ff');
            root.style.setProperty('--accent-dark', '#1f59d4');
            root.style.setProperty('--text', '#edf2ff');
            root.style.setProperty('--text-secondary', '#a6afc2');
            root.style.setProperty('--border', '#2a3343');
            root.style.setProperty('--panel-content-bg', '#1e232d');
            root.style.setProperty('--panel-section-bg', 'linear-gradient(180deg, rgba(255, 255, 255, 0.03), rgba(255, 255, 255, 0))');
            root.style.setProperty('--section-label-color', '#4a86ff');
            root.style.setProperty('--tab-active-color', '#4a86ff');
            root.style.setProperty('--button-border', 'rgba(85, 97, 121, 0.5)');
            root.style.setProperty('--button-live-border', 'rgba(248, 113, 113, 0.6)');
            root.style.setProperty('--button-shadow', 'rgba(0, 0, 0, 0.35)');
        root.style.setProperty('--header-toolbar-bg', '#161b24');
            root.style.setProperty('--activity-bar-bg', 'linear-gradient(180deg, #0f141d, #0b0f17)');
            root.style.setProperty('--body-bg', 'linear-gradient(180deg, #0d1016 0%, #0f1218 100%)');
            root.style.setProperty('--body-radial', 'radial-gradient(1200px 700px at 10% -20%, rgba(74, 134, 255, 0.08), transparent 55%)');
            root.style.setProperty('--studio-dock-bg', '#171f32');
            root.style.setProperty('--footer-bar-bg', '#181d27');
            root.style.setProperty('--studio-pane-bg', '#151b24');
            root.style.setProperty('--studio-pane-title-bg', '#1a212d');
            root.style.setProperty('--program-panel-bg', 'linear-gradient(180deg, #0b1020, #090e1a)');
        break;
      }
      /* Broadcast theme to Presentation Panel and other windows */
      try {
        const themeVars = {};
        const cs = getComputedStyle(root);
        ['--bg', '--panel', '--panel-content', '--accent', '--accent-light', '--text', '--text-secondary', '--border', '--danger', '--success'].forEach(k => {
          themeVars[k] = cs.getPropertyValue(k).trim() || root.style.getPropertyValue(k).trim();
        });
        /* Also send the raw theme name so receivers can map it */
        const themeChannel = new BroadcastChannel('bible_app_theme');
        themeChannel.postMessage({ action: 'theme-change', theme, isLight: root.getAttribute('data-theme-mode') === 'light', vars: themeVars });
        themeChannel.close();
      } catch(_) {}
      saveToStorageDebounced();
      if (typeof scheduleLiveUpdate === 'function') scheduleLiveUpdate();
    }
