    function selectAbTheme(value) {
      const normalizedTheme = normalizeThemeId(value);
      closeAbSettingsPopup();
      const sel = document.getElementById('theme-select');
      if (sel) { sel.value = normalizedTheme; handleThemeChange(); }
      syncActiveThemeIndicator(normalizedTheme);
    }
    function syncActiveThemeIndicator(activeTheme) {
      document.querySelectorAll('.ab-popup-sub [data-theme]').forEach(el => {
        el.classList.toggle('theme-active', el.dataset.theme === activeTheme);
      });
    }
    function selectAbLanguage(code) {
      closeAbSettingsPopup();
      const sel = document.getElementById('language-select');
      if (sel) { sel.value = code; handleLanguageChange(); }
    }
    function buildAbLangSubmenu() {
      const host = document.getElementById('ab-lang-submenu');
      const src = document.getElementById('language-select');
      if (!host || !src) return;
      host.innerHTML = '';
      // Search bar
      const searchWrap = document.createElement('div');
      searchWrap.className = 'ab-sub-search';
      const searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.placeholder = t('settings_search_language');
      searchInput.onclick = e => e.stopPropagation();
      searchInput.oninput = () => {
        const q = searchInput.value.toLowerCase();
        host.querySelectorAll('.ab-popup-item').forEach(item => {
          item.style.display = item.textContent.toLowerCase().includes(q) ? '' : 'none';
        });
      };
      searchWrap.appendChild(searchInput);
      host.appendChild(searchWrap);
      // Language items
      Array.from(src.options).forEach(opt => {
        const item = document.createElement('div');
        item.className = 'ab-popup-item';
        item.textContent = opt.textContent;
        item.onclick = () => selectAbLanguage(opt.value);
        host.appendChild(item);
      });
    }

    function activityBarClick(tabId) {
      if (tabId === 'schedule') {
        setSidebarTab('schedule');
        updateActivityBarUi('schedule');
        return;
      }
      setDockSceneTab(tabId);
    }

    function saveWorkspaceTabPreference(tabId) {
      try { localStorage.setItem('activeWorkspaceTab', String(tabId || 'bible')); } catch (e) {}
    }

    function restoreWorkspaceTabPreference() {
      let saved = '';
      try { saved = String(localStorage.getItem('activeWorkspaceTab') || '').toLowerCase(); } catch (e) {}
      if (!saved) return;
      if (saved === 'song' || saved === 'songs') { setDockSceneTab('song'); return; }
      if (saved === 'bible') { setDockSceneTab('bible'); return; }
      if (saved === 'schedule') { setSidebarTab('schedule'); updateActivityBarUi('schedule'); return; }
      if (saved === 'media') { setSidebarTab('media'); return; }
      setDockSceneTab('bible');
    }

    function getDisplayFileForTab(tabId, mode = 'embedded') {
      if (isVmixMode() && localServerInfo && localServerInfo.displayUrl) {
        return localServerInfo.displayUrl;
      }
      const params = new URLSearchParams();
      params.set(mode === 'standalone' ? 'standalone' : 'embedded', '1');
      params.set('hostMode', getHostMode());
      if (isVmixMode()) {
        const relayHost = resolveRelayHost() || '127.0.0.1';
        const relayPort = getRelayPort();
        params.set('relayPort', relayPort);
        params.set('relay', `ws://${relayHost}:${relayPort}`);
      }
      return `BSP_display.html?${params.toString()}`;
    }

    function shouldSkipPunctuationLine(line) {
      const t = (line || "").trim();
      if (!t) return true;
      return /^[\.,;:!?\-—_'""()\[\]{}…]+$/.test(t);
    }

    function shouldShowSongSolfaNotes() {
      return !!document.getElementById('show-song-solfa-notes')?.checked;
    }

    function getWorkspaceLabelText(tab = sidebarTab) {
      if (tab === 'media') return 'Media';
      if (tab === 'songs') return 'Song';
      if (tab === 'schedule') return 'Setlist';
      return 'Bible';
    }

    function updateWorkspaceStateLabels(tab = sidebarTab) {
      const text = getWorkspaceLabelText(tab);
      const animationLabel = document.getElementById('animation-workspace-label');
      const annotateLabel = document.getElementById('annotate-workspace-label');
      if (animationLabel) animationLabel.textContent = text;
      if (annotateLabel) annotateLabel.textContent = text;
    }

    function shouldShowSongCategoryName() {
      return !!document.getElementById('show-song-category-name')?.checked;
    }

    function shouldDisplaySongsBySection() {
      return !!document.getElementById('display-song-sections')?.checked;
    }

    const SIDEBAR_QUICK_ACTION_GROUPS = [
      {
        titleKey: 'settings_song_options',
        items: [
          { id: 'show-song-category-name', labelKey: 'settings_show_category_name' },
          { id: 'display-song-sections', labelKey: 'settings_display_songs_by_sections' },
          {
            label: 'Show bilingual',
            getValue: () => getSongBilingualSettings().bilingualEnabled,
            onChange: (nextValue) => setGlobalSongBilingualEnabled(nextValue)
          },
          {
            label: 'Lyrics display',
            type: 'select',
            getValue: () => getSongBilingualSettings().displayMode,
            onChange: (nextValue) => setGlobalSongDisplayMode(nextValue),
            options: [
              { value: 'primary', label: 'Primary only' },
              { value: 'stacked', label: 'Primary + translated' },
              { value: 'translated-only', label: 'Translated only' }
            ]
          },
          {
            id: 'full-text-transform',
            labelKey: 'settings_song_text_transform',
            type: 'select',
            badgeKey: 'mode_full',
            options: [
              { value: 'none', labelKey: 'common_none' },
              { value: 'uppercase', labelKey: 'common_uppercase' },
              { value: 'lowercase', labelKey: 'common_lowercase' },
              { value: 'capitalize', labelKey: 'common_capitalize' }
            ]
          },
          {
            id: 'lt-text-transform',
            labelKey: 'settings_song_text_transform',
            type: 'select',
            badgeKey: 'mode_lt',
            options: [
              { value: 'uppercase', labelKey: 'common_uppercase' },
              { value: 'none', labelKey: 'common_none' },
              { value: 'lowercase', labelKey: 'common_lowercase' },
              { value: 'capitalize', labelKey: 'common_capitalize' }
            ]
          },
          {
            labelKey: 'settings_lower_third_mode',
            type: 'select',
            getValue: () => ltAnchorMode,
            onChange: (nextValue) => setLtAnchorMode(nextValue),
            options: [
              { value: 'bottom', labelKey: 'common_bottom' },
              { value: 'top', labelKey: 'common_top' }
            ]
          }
        ]
      },
      {
        titleKey: 'settings_bible_options',
        items: [
          { id: 'shorten-bible-versions', labelKey: 'settings_shorten_bible_versions' },
          { id: 'shorten-bible-books', labelKey: 'settings_shorten_bible_books' },
          { id: 'version-switch-updates-live', labelKey: 'settings_version_switch_updates_output' }
        ]
      },
      {
        // The verse font stepper lived in the top bar; it belongs with the
        // other per-workspace controls, in the quick actions panel.
        titleKey: 'common_font_size',
        items: [{ type: 'stepper', label: '' }]
      }
    ];

    function parseSongCategoryName(line) {
      const match = String(line || '').trim().match(/^category\s*:\s*(.+)$/i);
      return match ? match[1].trim() : '';
    }

    function isLikelySolfaLine(line) {
      const t = String(line || '').trim();
      if (!t) return false;
      const semicolons = (t.match(/;/g) || []).length;
      if (semicolons < 3) return false;
      if (/^(category|verse|chorus|refrain)\b/i.test(t)) return false;
      if (t.length > 180) return false;
      return /^[a-z0-9;\s\-\]\[\(\)\.']+$/i.test(t);
    }

    function saveCurrentItem() {
      if (sidebarTab === 'bible' || !currentItem) return;
      const nextText = document.getElementById('lyric-editor').value;
      // The editor holds whichever field the view owns, so every caller of this
      // — the oninput, the clipboard shortcuts, the view switch — saves the
      // right one without knowing which view is showing.
      if (isSongEditorTranslatedView()) {
        saveSongTranslatedLyrics(nextText);
        return;
      }
      const prevText = currentItem.content || currentItem.text || '';
      currentItem.content = nextText;
      currentItem.text = nextText;
      normalizeSongTranslationState(currentItem);
      if (nextText !== prevText) {
        const settings = getSongBilingualSettings();
        currentItem.translationLanguage = settings.targetLanguage;
        markSongTranslationStale(currentItem);
        if (settings.bilingualEnabled && settings.autoTranslateOnOpen && !currentItem.translationLocked) {
          scheduleSongTranslation(currentItem.id);
        }
      }
      currentItem.updatedAt = Date.now();
      currentItem.searchableText = normalizeSearchText(`${currentItem.title || ''}\n${nextText}`);
      scheduleSongPersist(currentItem);
      saveState();
      saveToStorageDebounced();
      updateButtonView();
      refreshSongTranslationActions(currentItem);
      if (isLive && livePointer && livePointer.kind === 'songs' && livePointer.index === currentIndex) scheduleLiveUpdate();
    }
    
    function captureSingleLineFontBaseline() {
      if (singleLineFontSizeSnapshot != null) return;
      if (linesPerPage !== 1) return;
      const fontInput = document.getElementById('font-size-val');
      if (!fontInput) return;
      singleLineFontSizeSnapshot = Number(fontInput.value || DEFAULT_BIBLE_FULL_FONT);
    }

    function createDefaultFocusedWorkspaceControlState(tab) {
      const defaultBackgroundByRatio = {
        full: { bgToggle: true, bgMode: 'solid' },
        lt: { bgToggle: tab === 'songs' ? !!songBgUserOn : true, bgMode: 'solid' }
      };
      return {
        linesPerPage: (tab === 'bible') ? 1 : Math.min(2, getMaxLinesForCurrentTab(tab)),
        activeRatio: 'full',
        bgToggle: defaultBackgroundByRatio.full.bgToggle,
        bgMode: defaultBackgroundByRatio.full.bgMode,
        backgroundLinked: true,
        backgroundByRatio: defaultBackgroundByRatio,
        bgType: 'color',
        songTransitionType: 'fade',
        songTransitionDuration: '0.8',
        animateBgTransitions: false,
        presetPopoverOpen: false,
        annotateOpen: false,
        annotateColor: null,
        annotatePickerColor: ''
      };
    }

    function createDefaultFocusedWorkspaceControls() {
      const next = {};
      FOCUSED_WORKSPACE_TABS.forEach((tab) => {
        next[tab] = createDefaultFocusedWorkspaceControlState(tab);
      });
      return next;
    }

    function getFocusedWorkspaceRatioKey(ratio = activeRatio) {
      return ratio === '16-9' ? 'lt' : 'full';
    }

    function normalizeFocusedWorkspaceBackgroundState(raw) {
      return {
        bgToggle: raw && raw.bgToggle != null ? !!raw.bgToggle : true,
        bgMode: raw && raw.bgMode === 'gradient' ? 'gradient' : 'solid'
      };
    }

    function normalizeFocusedWorkspaceBackgroundByRatio(raw, legacy, tab) {
      const defaults = createDefaultFocusedWorkspaceControlState(tab).backgroundByRatio;
      const source = (raw && typeof raw === 'object') ? raw : {};
      const result = {
        full: normalizeFocusedWorkspaceBackgroundState(source.full || defaults.full),
        lt: normalizeFocusedWorkspaceBackgroundState(source.lt || defaults.lt)
      };
      if (!raw && legacy && typeof legacy === 'object') {
        const legacyKey = getFocusedWorkspaceRatioKey(legacy.activeRatio);
        result[legacyKey] = normalizeFocusedWorkspaceBackgroundState({
          bgToggle: legacy.bgToggle,
          bgMode: legacy.bgMode
        });
      }
      return result;
    }

    function normalizeFocusedWorkspaceControlState(raw, tab) {
      const base = createDefaultFocusedWorkspaceControlState(tab);
      const next = (raw && typeof raw === 'object') ? raw : {};
      const maxLines = getMaxLinesForCurrentTab(tab);
      const rawLines = Number.parseInt(next.linesPerPage, 10);
      const rawRatio = next.activeRatio === '16-9' ? '16-9' : 'full';
      const backgroundByRatio = normalizeFocusedWorkspaceBackgroundByRatio(next.backgroundByRatio, next, tab);
      const backgroundLinked = next.backgroundLinked == null ? base.backgroundLinked : next.backgroundLinked === true;
      let activeBackground = backgroundByRatio[getFocusedWorkspaceRatioKey(rawRatio)] || backgroundByRatio.full;
      if (backgroundLinked) {
        activeBackground = normalizeFocusedWorkspaceBackgroundState(activeBackground);
        backgroundByRatio.full = { ...activeBackground };
        backgroundByRatio.lt = { ...activeBackground };
      }
      return {
        linesPerPage: normalizeLinesPerPage(Number.isFinite(rawLines) ? rawLines : base.linesPerPage, tab === 'bible' ? 'bible' : 'songs'),
        activeRatio: rawRatio,
        bgToggle: activeBackground.bgToggle,
        bgMode: activeBackground.bgMode,
        backgroundLinked,
        backgroundByRatio,
        bgType: ['image', 'video', 'gradient', 'transparent'].includes(next.bgType) ? next.bgType : 'color',
        songTransitionType: String(next.songTransitionType || base.songTransitionType || 'fade'),
        songTransitionDuration: String(next.songTransitionDuration || base.songTransitionDuration || '0.8'),
        animateBgTransitions: next.animateBgTransitions == null ? base.animateBgTransitions : !!next.animateBgTransitions,
        presetPopoverOpen: !!next.presetPopoverOpen,
        annotateOpen: !!next.annotateOpen,
        annotateColor: next.annotateColor || null,
        annotatePickerColor: next.annotatePickerColor || ''
      };
    }

    function ensureFocusedWorkspaceControlsState() {
      if (!focusedWorkspaceControlsByTab || typeof focusedWorkspaceControlsByTab !== 'object') {
        focusedWorkspaceControlsByTab = createDefaultFocusedWorkspaceControls();
        return focusedWorkspaceControlsByTab;
      }
      FOCUSED_WORKSPACE_TABS.forEach((tab) => {
        focusedWorkspaceControlsByTab[tab] = normalizeFocusedWorkspaceControlState(focusedWorkspaceControlsByTab[tab], tab);
      });
      return focusedWorkspaceControlsByTab;
    }

    function captureFocusedWorkspaceControlState(tab = sidebarTab) {
      const bgToggle = document.getElementById('bg-toggle');
      const bgType = document.getElementById('bg-type');
      const existing = focusedWorkspaceControlsByTab && focusedWorkspaceControlsByTab[tab]
        ? focusedWorkspaceControlsByTab[tab]
        : null;
      const backgroundByRatio = normalizeFocusedWorkspaceBackgroundByRatio(existing && existing.backgroundByRatio, existing, tab);
      const backgroundLinked = !!(existing && existing.backgroundLinked);
      const currentBackground = normalizeFocusedWorkspaceBackgroundState({
        bgToggle: bgToggle ? !!bgToggle.checked : true,
        bgMode
      });
      backgroundByRatio[getFocusedWorkspaceRatioKey(activeRatio)] = currentBackground;
      if (backgroundLinked) {
        backgroundByRatio.full = { ...currentBackground };
        backgroundByRatio.lt = { ...currentBackground };
      }
      return normalizeFocusedWorkspaceControlState({
        linesPerPage,
        activeRatio,
        bgToggle: bgToggle ? !!bgToggle.checked : true,
        bgMode,
        backgroundLinked,
        backgroundByRatio,
        bgType: bgType ? bgType.value : 'color',
        songTransitionType: document.getElementById('song-transition-type')?.value || 'fade',
        songTransitionDuration: document.getElementById('song-transition-duration')?.value || '0.8',
        animateBgTransitions: document.getElementById('animate-bg-transitions')?.checked !== false,
        presetPopoverOpen: typeof presetPopoverOpen !== 'undefined' ? !!presetPopoverOpen : false,
        ...(typeof getAnnotateWorkspaceState === 'function' ? getAnnotateWorkspaceState() : {})
      }, tab);
    }

    function saveFocusedWorkspaceControlsForTab(tab = sidebarTab) {
      if (!FOCUSED_WORKSPACE_TABS.includes(tab)) return;
      const controls = ensureFocusedWorkspaceControlsState();
      controls[tab] = captureFocusedWorkspaceControlState(tab);
    }

    function loadFocusedWorkspaceControlsFromUi(ui) {
      const defaults = createDefaultFocusedWorkspaceControls();
      const source = (ui && ui.focusedWorkspaceControls && typeof ui.focusedWorkspaceControls === 'object')
        ? ui.focusedWorkspaceControls
        : {};
      focusedWorkspaceControlsByTab = {};
      FOCUSED_WORKSPACE_TABS.forEach((tab) => {
        focusedWorkspaceControlsByTab[tab] = normalizeFocusedWorkspaceControlState(source[tab] || defaults[tab], tab);
      });
      return focusedWorkspaceControlsByTab;
    }

    function applyFocusedWorkspaceControlsForTab(tab, opts = {}) {
      if (!FOCUSED_WORKSPACE_TABS.includes(tab)) return false;
      const controls = ensureFocusedWorkspaceControlsState();
      const next = normalizeFocusedWorkspaceControlState(controls[tab], tab);
      controls[tab] = next;

      linesPerPage = next.linesPerPage;
      activeRatio = next.activeRatio;
      bgMode = next.bgMode;

      const bgToggle = document.getElementById('bg-toggle');
      if (bgToggle) {
        bgToggle.checked = !!next.bgToggle;
      }

      const bgType = document.getElementById('bg-type');
      if (bgType) {
        bgType.value = next.bgType;
      }
      const transitionType = document.getElementById('song-transition-type');
      if (transitionType) transitionType.value = next.songTransitionType || 'fade';
      const transitionDuration = document.getElementById('song-transition-duration');
      if (transitionDuration) {
        transitionDuration.value = next.songTransitionDuration || '0.8';
        if (typeof updateSliderValue === 'function') updateSliderValue(transitionDuration, 's');
        if (typeof updateSliderFill === 'function') updateSliderFill(transitionDuration);
      }
      const animateBgToggle = document.getElementById('animate-bg-transitions');
      if (animateBgToggle) animateBgToggle.checked = !!next.animateBgTransitions;

      syncLinePickerButtons();
      const ratioFullBtn = document.getElementById('ratio-full');
      const ratioLtBtn = document.getElementById('ratio-lt');
      const ratioCustomBtn = document.getElementById('ratio-custom');
      if (ratioFullBtn) ratioFullBtn.classList.toggle('active', activeRatio === 'full');
      if (ratioLtBtn) ratioLtBtn.classList.toggle('active', activeRatio === '16-9');
      if (ratioCustomBtn) ratioCustomBtn.classList.toggle('active', false);

      updateBgModeUi();
      updateModeBackgroundLinkUi();
      updateBgTypePicker();
      handleBgTypeChange();
      syncBgOpacitySlider();
      if (typeof setPresetPopoverOpen === 'function') setPresetPopoverOpen(!!next.presetPopoverOpen, { persist: false });
      if (typeof applyAnnotateWorkspaceState === 'function') {
        applyAnnotateWorkspaceState({
          annotateOpen: !!next.annotateOpen,
          annotateColor: next.annotateColor || null,
          annotatePickerColor: next.annotatePickerColor || ''
        }, { persist: false });
      }
      updateLinePickerAvailability();
      updateCustomModeAvailability();
      updateTextEditorModeAvailability();
      updateSongTextTransformControl();
      handleSongFullFontState({ suppressLiveUpdate: true });

      if (opts.render !== false) {
        updateButtonView({ preserveScroll: true, skipAutoScroll: true });
      }
      return true;
    }

    function applyFocusedWorkspaceBackgroundForRatio(tab = sidebarTab, ratio = activeRatio) {
      if (!FOCUSED_WORKSPACE_TABS.includes(tab)) return false;
      const controls = ensureFocusedWorkspaceControlsState();
      const state = normalizeFocusedWorkspaceControlState(controls[tab], tab);
      controls[tab] = state;
      const next = state.backgroundByRatio[getFocusedWorkspaceRatioKey(ratio)] || state.backgroundByRatio.full;
      bgMode = next.bgMode;
      const bgToggle = document.getElementById('bg-toggle');
      if (bgToggle) bgToggle.checked = !!next.bgToggle;
      updateBgModeUi();
      updateModeBackgroundLinkUi();
      return true;
    }

    function isModeBackgroundLinked(tab = sidebarTab) {
      if (!FOCUSED_WORKSPACE_TABS.includes(tab)) return false;
      const controls = ensureFocusedWorkspaceControlsState();
      const state = normalizeFocusedWorkspaceControlState(controls[tab], tab);
      controls[tab] = state;
      return !!state.backgroundLinked;
    }

    function updateModeBackgroundLinkUi() {
      const icon = document.getElementById('mode-bg-link-icon');
      if (!icon) return;
      const linked = isModeBackgroundLinked(sidebarTab);
      icon.classList.toggle('linked', linked);
      icon.setAttribute('aria-pressed', linked ? 'true' : 'false');
      icon.title = linked ? 'Unlink FS and LT backgrounds' : 'Link FS and LT backgrounds';
      icon.setAttribute('aria-label', icon.title);
    }

    function setModeBackgroundLinked(linked) {
      if (!FOCUSED_WORKSPACE_TABS.includes(sidebarTab)) return;
      saveFocusedWorkspaceControlsForTab(sidebarTab);
      const controls = ensureFocusedWorkspaceControlsState();
      const state = normalizeFocusedWorkspaceControlState(controls[sidebarTab], sidebarTab);
      const bgToggle = document.getElementById('bg-toggle');
      const currentBackground = normalizeFocusedWorkspaceBackgroundState({
        bgToggle: bgToggle ? !!bgToggle.checked : true,
        bgMode
      });
      state.backgroundLinked = !!linked;
      state.backgroundByRatio[getFocusedWorkspaceRatioKey(activeRatio)] = { ...currentBackground };
      if (state.backgroundLinked) {
        state.backgroundByRatio.full = { ...currentBackground };
        state.backgroundByRatio.lt = { ...currentBackground };
      }
      controls[sidebarTab] = normalizeFocusedWorkspaceControlState(state, sidebarTab);
      updateModeBackgroundLinkUi();
      if (typeof saveToStorageDebounced === 'function') saveToStorageDebounced();
    }

    function toggleModeBackgroundLinked() {
      setModeBackgroundLinked(!isModeBackgroundLinked(sidebarTab));
    }

    function setupModeBackgroundLinkControl() {
      updateModeBackgroundLinkUi();
    }

    function getWorkspaceFontSizeInputId(ratio = activeRatio) {
      return ratio === '16-9' ? 'font-size-lt-val' : 'font-size-val';
    }

    function getWorkspaceFontSizeValue() {
      const inputId = getWorkspaceFontSizeInputId();
      const input = document.getElementById(inputId);
      const fallback = activeRatio === '16-9'
        ? (typeof getEffectiveLtFont === 'function' ? getEffectiveLtFont() : 36)
        : DEFAULT_BIBLE_FULL_FONT;
      const value = Number(input && input.value !== '' ? input.value : fallback);
      return Number.isFinite(value) ? value : fallback;
    }

    function updateWorkspaceFontSizeControl() {
      const valueBtn = document.getElementById('workspace-font-size-value');
      const wrap = document.getElementById('workspace-font-size-control');
      if (!valueBtn || !wrap) return;
      const value = Math.round(getWorkspaceFontSizeValue());
      const modeLabel = activeRatio === '16-9' ? 'LT' : 'FS';
      const label = `${modeLabel} verse font size: ${value}pt`;
      valueBtn.textContent = `${value}pt`;
      valueBtn.title = `${label}. Click to increase.`;
      wrap.title = label;
      wrap.setAttribute('aria-label', label);
    }

    function setWorkspaceFontSizeValue(value) {
      const input = document.getElementById(getWorkspaceFontSizeInputId());
      if (!input) return;
      // An input with no min/max is free: Number('') is 0, so an absent
      // attribute must not be read as a limit, or every size clamps to 0pt.
      const minRaw = String(input.min ?? '').trim();
      const maxRaw = String(input.max ?? '').trim();
      const min = minRaw === '' ? NaN : Number(minRaw);
      const max = maxRaw === '' ? NaN : Number(maxRaw);
      let next = Number(value);
      if (!Number.isFinite(next)) next = getWorkspaceFontSizeValue();
      if (Number.isFinite(min)) next = Math.max(min, next);
      if (Number.isFinite(max)) next = Math.min(max, next);
      input.value = String(Math.round(next));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      updateWorkspaceFontSizeControl();
    }

    function stepWorkspaceFontSize(direction) {
      const input = document.getElementById(getWorkspaceFontSizeInputId());
      const step = Number(input && input.step);
      const delta = (Number.isFinite(step) && step > 0 ? step : 1) * (Number(direction) || 0);
      setWorkspaceFontSizeValue(getWorkspaceFontSizeValue() + delta);
    }

    function setupWorkspaceFontSizeControl() {
      ['font-size-val', 'font-size-lt-val'].forEach((id) => {
        const input = document.getElementById(id);
        if (!input || input.dataset.workspaceFontSizeBound === '1') return;
        input.dataset.workspaceFontSizeBound = '1';
        input.addEventListener('input', updateWorkspaceFontSizeControl);
        input.addEventListener('change', updateWorkspaceFontSizeControl);
      });
      updateWorkspaceFontSizeControl();
    }

    function getMaxLinesForCurrentTab(tab = sidebarTab) {
      return (tab === 'songs') ? LINES_ALL : 2;
    }

    /* Line choices are A / 1 / 2 / 4. A is the whole section — every line of
       the chorus, verse or block the cursor is in — so it only exists where
       sections do: songs. Bible verses project one or two at a time. A setlist
       entry follows whatever it was built from. */
    function linesAllowedForKind(kind) {
      return kind === 'bible' ? [1, 2] : [LINES_ALL, 1, 2, 4];
    }

    function isAllLinesMode(value = linesPerPage) {
      return Number(value) >= LINES_ALL;
    }

    function linePickerButtonId(value = linesPerPage) {
      return 'line-' + (isAllLinesMode(value) ? 'all' : String(Number(value) || 1));
    }

    function syncLinePickerButtons() {
      document.querySelectorAll('#line-picker .seg-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.id === linePickerButtonId(linesPerPage));
      });
    }

    /* Values that are no longer offered (the old 3, 5 and 6) fold into the
       nearest choice that still exists. */
    function normalizeLinesPerPage(value, kind = getCurrentPanelContentKind()) {
      const allowed = linesAllowedForKind(kind);
      const raw = Number(value);
      if (isAllLinesMode(raw)) return allowed.includes(LINES_ALL) ? LINES_ALL : 2;
      if (allowed.includes(raw)) return raw;
      if (raw === 3) return 2;
      if (raw === 5 || raw === 6) return 4;
      return allowed.filter((n) => n !== LINES_ALL)
        .reduce((best, n) => (Math.abs(n - raw) < Math.abs(best - raw) ? n : best), 1);
    }

    function updateLinePickerAvailability() {
      const allowed = linesAllowedForKind(getCurrentPanelContentKind());
      document.querySelectorAll('#line-picker .seg-btn').forEach((btn) => {
        const value = btn.id === 'line-all' ? LINES_ALL : Number(String(btn.id).replace('line-', ''));
        // Every segment keeps its place. A workspace that does not offer a value
        // greys it out instead of removing it, so switching between Songs and
        // Bible neither moves the control nor changes its size - the first row
        // reads 1 2 in both, and A sits last where the Bible workspace leaves it.
        btn.disabled = !allowed.includes(value);
      });
      const settled = normalizeLinesPerPage(linesPerPage);
      if (settled !== linesPerPage) {
        linesPerPage = settled;
        if (typeof updateButtonView === 'function') updateButtonView({ preserveScroll: true });
      }
      syncLinePickerButtons();
    }

    function isCustomModeAllowed() {
      if (sidebarTab === 'bible') return true;
      if (sidebarTab === 'schedule') {
        return currentItem ? getIsBibleItem(currentItem) : false;
      }
      return false;
    }

    function updateCustomModeAvailability() {
      const customBtn = document.getElementById('ratio-custom');
      if (!customBtn) return;
      const allowed = isCustomModeAllowed();
      customBtn.disabled = !allowed;
      if (!allowed && activeRatio === 'custom') {
        setRatio('full');
      }
    }

    function updateTextEditorModeAvailability() {
      const textBtn = document.getElementById('mode-text');
      if (!textBtn) return;
      const isBible = isBibleContentActive() || sidebarTab === 'bible';
      textBtn.disabled = isBible;
      if (isBible && editorMode === 'text') {
        setEditorMode('btn');
      }
    }

    function setLines(requested, opts = {}) {
      const wantsAll = requested === 'all' || isAllLinesMode(requested);
      const kind = getCurrentPanelContentKind();
      const n = normalizeLinesPerPage(wantsAll ? LINES_ALL : Number(requested) || 1, kind);
      if (n > 1 && linesPerPage === 1) {
        captureSingleLineFontBaseline();
      }
      const isBible = sidebarTab === 'bible' && currentItem && getIsBibleItem(currentItem);
      let anchorVerse = opts.anchorVerse ? String(opts.anchorVerse).trim() : null;
      if (isBible && !anchorVerse) {
        const prevPages = getPagesFromItem(currentItem, true);
        const prevPage = prevPages[lineCursor];
        anchorVerse = (prevPage && prevPage.startVerse) ? String(prevPage.startVerse).trim() : getFirstVerseNumber(prevPage && prevPage.raw);
      }
      const fullFontInput = document.getElementById('font-size-val');
      if (n === 1) {
        restoreLongVerseFullFontOverride(true);
        if (singleLineFontSizeSnapshot != null && fullFontInput) {
          fullFontInput.value = String(singleLineFontSizeSnapshot);
          singleLineFontSizeSnapshot = null;
        }
      }
      linesPerPage = n;
      const panelKind = getCurrentPanelContentKind();
      if (isLive && livePointer && panelKind && livePointer.kind === panelKind) {
        liveLinesPerPage = n;
      }
      if (isBible && anchorVerse) {
        setBibleGroupAnchor(anchorVerse, currentItem);
        const pages = getPagesFromItem(currentItem, true);
        const targetIdx = pages.findIndex(p => matchesVerseStart(p.raw, anchorVerse));
        if (targetIdx !== -1) lineCursor = targetIdx;
      }
      syncLinePickerButtons();
      updateButtonView();
      if (isLive && livePointer && livePointer.kind === 'bible' && currentItem && currentItem.version === livePointer.version && currentIndex === livePointer.index) {
        liveLineCursor = lineCursor;
      }
      if (!opts.silent) onAnyControlChange();
    }
    
    function setRatio(r) {
      if (r === 'custom') r = 'full';
      const prevRatio = activeRatio;
      const useFocusedWorkspaceControls = isFocusedWorkspaceMode();
      if (useFocusedWorkspaceControls) {
        saveFocusedWorkspaceControlsForTab(sidebarTab);
      }
      activeRatio = r;
      document.getElementById('ratio-full').classList.toggle('active', r === 'full');
      document.getElementById('ratio-lt').classList.toggle('active', r === '16-9');
      document.getElementById('ratio-custom').classList.toggle('active', r === 'custom');
      
      if (r === 'custom' && ltStyle === 'default') setLtStyle('custom');
      if (useFocusedWorkspaceControls) {
        applyFocusedWorkspaceBackgroundForRatio(sidebarTab, r);
      } else {
        if (r === 'full' && prevRatio !== 'full') document.getElementById('bg-toggle').checked = true;
        if (r === '16-9') applyLtBgDefaultForTab(getEffectiveContentTab());
      }
      const panelKind = getCurrentPanelContentKind();
      if (isLive && livePointer && panelKind && livePointer.kind === panelKind) {
        liveRatio = r;
      }
      
      syncBgOpacitySlider();
      updateSongTextTransformControl();
      handleSongFullFontState({ suppressLiveUpdate: true });
      updateModeBackgroundLinkUi();
      updateWorkspaceFontSizeControl();
      onAnyControlChange();
    }

    function setFullHAlign(val) {
      fullHAlign = val || 'center';
      updateFullAlignButtons();
      onAnyControlChange();
    }

    function setFullRefHAlign(val) {
      fullRefHAlign = val || 'center';
      updateFullAlignButtons();
      onAnyControlChange();
    }

    function setFullVAlign(val) {
      fullVAlign = val || 'middle';
      updateFullAlignButtons();
      onAnyControlChange();
    }

    function setBarHAlign(val) {
      const hidden = document.getElementById('se-bar-h-align');
      if (hidden) hidden.value = val || 'left';
      updateBarAlignButtons();
      updateStylePreview();
    }

    function setBarVAlign(val) {
      const hidden = document.getElementById('se-bar-v-align');
      if (hidden) hidden.value = val || 'middle';
      updateBarAlignButtons();
      updateStylePreview();
    }

    function setRefHAlign(val) {
      const hidden = document.getElementById('se-ref-h-align');
      if (hidden) hidden.value = val || 'center';
      updateRefAlignButtons();
      updateStylePreview();
    }

    function setRefVAlign(val) {
      const hidden = document.getElementById('se-ref-v-align');
      if (hidden) hidden.value = val || 'middle';
      updateRefAlignButtons();
      updateStylePreview();
    }

    // Lower Third alignment handlers
    function setLtHAlign(val) {
      const v = val || 'center';
      if (sidebarTab === 'bible') {
        ltHAlignBible = v;
      } else {
        ltHAlignSongs = v;
      }
      updateLtAlignButtons();
      onAnyControlChange();
    }

    function setLtVAlign(val) {
      const v = val || 'middle';
      if (sidebarTab === 'bible') {
        ltVAlignBible = v;
      } else {
        ltVAlignSongs = v;
      }
      updateLtAlignButtons();
      onAnyControlChange();
    }

    function setLtAnchorMode(val) {
      ltAnchorMode = (val === 'top') ? 'top' : 'bottom';
      updateLtAnchorButtons();
      onAnyControlChange();
    }

    function setLtBibleVerseHAlign(val) {
      ltHAlignBibleVerse = val || 'left';
      updateLtBibleVerseAlignButtons();
      onAnyControlChange();
    }

    function updateLtAlignButtons() {
      // Horizontal
      const hMap = { left: 'lt-h-left', center: 'lt-h-center', right: 'lt-h-right', justify: 'lt-h-justify' };
      const currentH = (sidebarTab === 'bible') ? ltHAlignBible : ltHAlignSongs;
      Object.entries(hMap).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', currentH === key);
      });

      // Vertical
      const vMap = { top: 'lt-v-top', middle: 'lt-v-middle', bottom: 'lt-v-bottom' };
      const currentV = (sidebarTab === 'bible') ? ltVAlignBible : ltVAlignSongs;
      Object.entries(vMap).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', currentV === key);
      });

      updateLtBibleVerseAlignButtons();
      updateLtAnchorButtons();
      updateLtAlignTooltip();
    }

    function updateLtAnchorButtons() {
      const topBtn = document.getElementById('lt-anchor-top');
      const bottomBtn = document.getElementById('lt-anchor-bottom');
      if (topBtn) topBtn.classList.toggle('active', ltAnchorMode === 'top');
      if (bottomBtn) bottomBtn.classList.toggle('active', ltAnchorMode !== 'top');
    }

    function updateLtBibleVerseAlignButtons() {
      const hMap = { left: 'lt-bv-h-left', center: 'lt-bv-h-center', right: 'lt-bv-h-right', justify: 'lt-bv-h-justify' };
      Object.entries(hMap).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', ltHAlignBibleVerse === key);
      });
    }

    function updateLtBibleVerseAlignVisibility() {
      const row = document.getElementById('lt-bible-verse-align-row');
      if (!row) return;
      row.style.display = (sidebarTab === 'bible') ? '' : 'none';
    }

    function updateLtAlignTooltip() {
      const hPick = document.getElementById('lt-h-align-picker');
      const vPick = document.getElementById('lt-v-align-picker');
      if (hPick) hPick.title = t('settings_horizontal_align');
      if (vPick) vPick.title = t('settings_vertical_align');
    }

    function capitalize(s) { return String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1); }

    function updateFullAlignButtons() {
      const refMap = { left: 'full-ref-h-left', center: 'full-ref-h-center', right: 'full-ref-h-right', justify: 'full-ref-h-justify' };
      Object.entries(refMap).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', fullRefHAlign === key);
      });
      const hMap = { left: 'full-h-left', center: 'full-h-center', right: 'full-h-right', justify: 'full-h-justify' };
      Object.entries(hMap).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', fullHAlign === key);
      });
      const vMap = { top: 'full-v-top', middle: 'full-v-middle', bottom: 'full-v-bottom' };
      Object.entries(vMap).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', fullVAlign === key);
      });
    }

    function updateBarAlignButtons() {
      const hVal = document.getElementById('se-bar-h-align')?.value || 'left';
      const vVal = document.getElementById('se-bar-v-align')?.value || 'middle';
      const hMap = { left: 'se-bar-h-left', center: 'se-bar-h-center', right: 'se-bar-h-right', justify: 'se-bar-h-justify' };
      Object.entries(hMap).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', hVal === key);
      });
      const vMap = { top: 'se-bar-v-top', middle: 'se-bar-v-middle', bottom: 'se-bar-v-bottom' };
      Object.entries(vMap).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', vVal === key);
      });
    }

    function updateRefAlignButtons() {
      const hVal = document.getElementById('se-ref-h-align')?.value || 'center';
      const vVal = document.getElementById('se-ref-v-align')?.value || 'middle';
      const hMap = { left: 'se-ref-h-left', center: 'se-ref-h-center', right: 'se-ref-h-right', justify: 'se-ref-h-justify' };
      Object.entries(hMap).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', hVal === key);
      });
      const vMap = { top: 'se-ref-v-top', middle: 'se-ref-v-middle', bottom: 'se-ref-v-bottom' };
      Object.entries(vMap).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', vVal === key);
      });
    }
    
    function setRefBgEnabled(enabled, opts = {}) {
      refBgEnabled = !!enabled;
      const onBtn = document.getElementById('ref-bg-toggle-on');
      const offBtn = document.getElementById('ref-bg-toggle-off');
      if (onBtn) onBtn.classList.toggle('active', refBgEnabled);
      if (offBtn) offBtn.classList.toggle('active', !refBgEnabled);
      const row = document.getElementById('ref-bg-color-row');
      const effectiveTarget = (typeof getEffectiveSettingsTargetTab === 'function')
        ? getEffectiveSettingsTargetTab()
        : 'bible';
      if (row) row.style.display = (effectiveTarget === 'songs') ? 'none' : (refBgEnabled ? '' : 'none');
      if (!opts.silent && typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    const SHADOW_LEVEL_PRESETS = {
      subtle: { blur: 3, x: 0, y: 2 },
      medium: { blur: 6, x: 0, y: 2 },
      heavy: { blur: 12, x: 0, y: 3 }
    };

    function resolveShadowLevel(blur, x, y) {
      const b = Number(blur);
      const ox = Number(x);
      const oy = Number(y);
      for (const [key, preset] of Object.entries(SHADOW_LEVEL_PRESETS)) {
        if (preset.blur === b && preset.x === ox && preset.y === oy) return key;
      }
      return 'custom';
    }

    function shadowColorToRgba(color, opacity) {
      const alpha = Math.max(0, Math.min(1, Number.isFinite(Number(opacity)) ? Number(opacity) : 0.85));
      const raw = String(color || '#000000').trim();
      const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(raw);
      if (hex) {
        let h = hex[1];
        if (h.length === 3) h = h.split('').map(c => c + c).join('');
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        return `rgba(${r},${g},${b},${alpha})`;
      }
      return /^rgba?\(/i.test(raw) ? raw : `rgba(0,0,0,${alpha})`;
    }

    function getShadowCss(which, opts = {}) {
      const isRef = which === 'ref';
      const enabled = isRef ? referenceShadowEnabled : verseShadowEnabled;
      const property = opts.box ? 'box-shadow' : 'text-shadow';
      if (!enabled) return `${property}:none;`;
      const x = isRef ? referenceShadowOffsetX : verseShadowOffsetX;
      const y = isRef ? referenceShadowOffsetY : verseShadowOffsetY;
      const blur = isRef ? referenceShadowBlur : verseShadowBlur;
      const color = isRef ? referenceShadowColor : verseShadowColor;
      const opacity = isRef ? referenceShadowOpacity : verseShadowOpacity;
      return `${property}:${Number(x) || 0}px ${Number(y) || 0}px ${Number(blur) || 0}px ${shadowColorToRgba(color, opacity)};`;
    }

    function syncShadowUi(which) {
      const isRef = which === 'ref';
      const prefix = isRef ? 'ref' : 'verse';
      const enabled = isRef ? referenceShadowEnabled : verseShadowEnabled;
      const blur = isRef ? referenceShadowBlur : verseShadowBlur;
      const x = isRef ? referenceShadowOffsetX : verseShadowOffsetX;
      const y = isRef ? referenceShadowOffsetY : verseShadowOffsetY;
      const opacity = isRef ? referenceShadowOpacity : verseShadowOpacity;
      const color = isRef ? referenceShadowColor : verseShadowColor;
      const details = document.getElementById(`${prefix}-shadow-details`);
      if (details) details.style.display = enabled ? 'flex' : 'none';
      const activeLevel = resolveShadowLevel(blur, x, y);
      ['subtle', 'medium', 'heavy'].forEach((key) => {
        const btn = document.getElementById(`${prefix}-shadow-level-${key}`);
        if (btn) btn.classList.toggle('active', activeLevel === key);
      });
      const blurEl = document.getElementById(`${prefix}-shadow-blur`);
      if (blurEl) blurEl.value = String(Math.round(Number(blur) || 0));
      const blurVal = document.getElementById(`${prefix}-shadow-blur-value`);
      if (blurVal) blurVal.textContent = `${Math.round(Number(blur) || 0)}px`;
      const opacityPct = Math.round((Number(opacity) || 0) * 100);
      const opacityEl = document.getElementById(`${prefix}-shadow-opacity`);
      if (opacityEl) opacityEl.value = String(opacityPct);
      const opacityVal = document.getElementById(`${prefix}-shadow-opacity-value`);
      if (opacityVal) opacityVal.textContent = `${opacityPct}%`;
      const colorEl = document.getElementById(`${prefix}-shadow-color`);
      if (colorEl) colorEl.value = color;
      const hexEl = document.getElementById(`${prefix}-shadow-color-hex`);
      if (hexEl) hexEl.value = String(color || '').toUpperCase();
      if (typeof updateSliderFill === 'function') {
        if (blurEl) updateSliderFill(blurEl);
        if (opacityEl) updateSliderFill(opacityEl);
      }
    }

    function applyShadowRuntimeSnapshot(next) {
      if (!next || typeof next !== 'object') return;
      if (next.referenceShadowLevel) referenceShadowLevel = next.referenceShadowLevel;
      if (next.referenceShadowBlur != null) referenceShadowBlur = Number(next.referenceShadowBlur);
      if (next.referenceShadowOffsetX != null) referenceShadowOffsetX = Number(next.referenceShadowOffsetX);
      if (next.referenceShadowOffsetY != null) referenceShadowOffsetY = Number(next.referenceShadowOffsetY);
      if (next.referenceShadowColor) referenceShadowColor = next.referenceShadowColor;
      if (next.referenceShadowOpacity != null) referenceShadowOpacity = Number(next.referenceShadowOpacity);
      if (next.verseShadowLevel) verseShadowLevel = next.verseShadowLevel;
      if (next.verseShadowBlur != null) verseShadowBlur = Number(next.verseShadowBlur);
      if (next.verseShadowOffsetX != null) verseShadowOffsetX = Number(next.verseShadowOffsetX);
      if (next.verseShadowOffsetY != null) verseShadowOffsetY = Number(next.verseShadowOffsetY);
      if (next.verseShadowColor) verseShadowColor = next.verseShadowColor;
      if (next.verseShadowOpacity != null) verseShadowOpacity = Number(next.verseShadowOpacity);
      const refPreset = SHADOW_LEVEL_PRESETS[referenceShadowLevel];
      if (refPreset) {
        if (next.referenceShadowBlur == null) referenceShadowBlur = refPreset.blur;
        if (next.referenceShadowOffsetX == null) referenceShadowOffsetX = refPreset.x;
        if (next.referenceShadowOffsetY == null) referenceShadowOffsetY = refPreset.y;
      }
      const versePreset = SHADOW_LEVEL_PRESETS[verseShadowLevel];
      if (versePreset) {
        if (next.verseShadowBlur == null) verseShadowBlur = versePreset.blur;
        if (next.verseShadowOffsetX == null) verseShadowOffsetX = versePreset.x;
        if (next.verseShadowOffsetY == null) verseShadowOffsetY = versePreset.y;
      }
      referenceShadowLevel = resolveShadowLevel(referenceShadowBlur, referenceShadowOffsetX, referenceShadowOffsetY);
      verseShadowLevel = resolveShadowLevel(verseShadowBlur, verseShadowOffsetX, verseShadowOffsetY);
    }

    function applyShadowSettingsSnapshot(next) {
      applyShadowRuntimeSnapshot(next);
      syncShadowUi('ref');
      syncShadowUi('verse');
    }

    function setReferenceShadowEnabled(enabled, opts = {}) {
      referenceShadowEnabled = !!enabled;
      const onBtn = document.getElementById('ref-shadow-on');
      const offBtn = document.getElementById('ref-shadow-off');
      if (onBtn) onBtn.classList.toggle('active', referenceShadowEnabled);
      if (offBtn) offBtn.classList.toggle('active', !referenceShadowEnabled);
      syncShadowUi('ref');
      if (!opts.silent && typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function setVerseShadowEnabled(enabled, opts = {}) {
      verseShadowEnabled = !!enabled;
      const onBtn = document.getElementById('verse-shadow-on');
      const offBtn = document.getElementById('verse-shadow-off');
      if (onBtn) onBtn.classList.toggle('active', verseShadowEnabled);
      if (offBtn) offBtn.classList.toggle('active', !verseShadowEnabled);
      syncShadowUi('verse');
      if (!opts.silent && typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function setReferenceShadowLevel(level) {
      const preset = SHADOW_LEVEL_PRESETS[level];
      if (!preset) return;
      referenceShadowLevel = level;
      referenceShadowBlur = preset.blur;
      referenceShadowOffsetX = preset.x;
      referenceShadowOffsetY = preset.y;
      syncShadowUi('ref');
      if (typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function setVerseShadowLevel(level) {
      const preset = SHADOW_LEVEL_PRESETS[level];
      if (!preset) return;
      verseShadowLevel = level;
      verseShadowBlur = preset.blur;
      verseShadowOffsetX = preset.x;
      verseShadowOffsetY = preset.y;
      syncShadowUi('verse');
      if (typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function setReferenceShadowBlur(value) {
      referenceShadowBlur = Math.max(0, Math.min(40, Number(value) || 0));
      referenceShadowLevel = resolveShadowLevel(referenceShadowBlur, referenceShadowOffsetX, referenceShadowOffsetY);
      syncShadowUi('ref');
      if (typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function setVerseShadowBlur(value) {
      verseShadowBlur = Math.max(0, Math.min(40, Number(value) || 0));
      verseShadowLevel = resolveShadowLevel(verseShadowBlur, verseShadowOffsetX, verseShadowOffsetY);
      syncShadowUi('verse');
      if (typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function setReferenceShadowOpacity(value) {
      referenceShadowOpacity = Math.max(0, Math.min(1, (Number(value) || 0) / 100));
      syncShadowUi('ref');
      if (typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function setVerseShadowOpacity(value) {
      verseShadowOpacity = Math.max(0, Math.min(1, (Number(value) || 0) / 100));
      syncShadowUi('verse');
      if (typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function syncShadowColorFromPicker(which) {
      const prefix = which === 'ref' ? 'ref' : 'verse';
      const picker = document.getElementById(`${prefix}-shadow-color`);
      if (!picker) return;
      const v = picker.value;
      if (which === 'ref') referenceShadowColor = v;
      else verseShadowColor = v;
      const hex = document.getElementById(`${prefix}-shadow-color-hex`);
      if (hex) hex.value = String(v).toUpperCase();
    }

    function syncShadowColorFromHex(which) {
      const prefix = which === 'ref' ? 'ref' : 'verse';
      const hex = document.getElementById(`${prefix}-shadow-color-hex`);
      const picker = document.getElementById(`${prefix}-shadow-color`);
      if (!hex || !picker) return;
      const v = String(hex.value || '').trim();
      if (/^#([0-9a-fA-F]{6})$/.test(v)) {
        picker.value = v;
        if (which === 'ref') referenceShadowColor = v;
        else verseShadowColor = v;
      }
    }

    function setReferenceCapitalized(enabled, opts = {}) {
      referenceTextCapitalized = !!enabled;
      const normalizedTransform = referenceTextCapitalized ? 'uppercase' : 'none';
      if (typeof updateReferenceTextTransformValue === 'function') {
        updateReferenceTextTransformValue('full', normalizedTransform);
        updateReferenceTextTransformValue('lt', normalizedTransform);
      }
      const toggle = document.getElementById('capitalize-ref-text');
      if (toggle) toggle.checked = referenceTextCapitalized;
      if (!opts.silent && typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function setDualVersionSecondaryId(id, opts = {}) {
      const known = !!(id && bibles && bibles[id]);
      const pending = !!(id && !known && typeof biblesStillLoading === 'function' && biblesStillLoading());
      if (id && !known && !pending) noteRetiredBibleVersion(id);
      const normalized = known ? id : null;
      dualVersionSecondaryId = normalized;
      if (normalized) dualVersionLastSecondaryId = normalized;
      else if (pending) dualVersionLastSecondaryId = id;
      const select = document.getElementById('dual-version-secondary-select');
      if (select) {
        select.value = normalized || '';
      }
      renderDualVersionPickers();
      if (!opts.silent && typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function closeDualVersionMenus() {
      const menu = document.getElementById('dual-version-secondary-menu');
      if (!menu) return;
      if (typeof closeToolbarOverlay === 'function') closeToolbarOverlay(menu);
      else menu.classList.remove('open');
    }

    function toggleDualVersionMenu(kind, event) {
      if (event) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (kind !== 'secondary') return;
      if (Object.keys(bibles || {}).length < 2) {
        showDualNeedsSecondVersionNotice();
        return;
      }
      const menu = document.getElementById('dual-version-secondary-menu');
      const btn = document.getElementById('dual-version-secondary-btn');
      if (!menu || !btn) return;
      const isOpen = menu.classList.contains('open');
      closeDualVersionMenus();
      if (!isOpen) {
        /* Opened through the toolbar overlay so the column that clips the
           toolbar cannot cut the menu off or paint the workspace over it. */
        if (typeof openToolbarOverlay === 'function') openToolbarOverlay(menu, btn);
        else menu.classList.add('open');
        requestAnimationFrame(() => {
          const input = menu.querySelector('.dual-version-picker-search input');
          if (input) {
            try { input.focus(); } catch (_) {}
          }
        });
      }
    }

    function selectDualVersionOption(kind, value) {
      if (kind !== 'secondary') return;
      const select = document.getElementById('dual-version-secondary-select');
      if (select) select.value = value || '';
      handleDualSecondarySelectChange();
      closeDualVersionMenus();
    }

    /* The dock gives the second translation its own dropdown beside the first,
       prefixed with a plus, so the two translations read as one choice rather
       than a form. The menu is searchable and the translation on air is not an
       option for it. */
    function renderDualVersionPickers() {
      const versions = Object.keys(bibles || {});
      const btn = document.getElementById('dual-version-secondary-btn');
      const menu = document.getElementById('dual-version-secondary-menu');
      const select = document.getElementById('dual-version-secondary-select');
      if (!btn || !menu || !select) return;

      syncDualSecondaryLabel();
      btn.disabled = versions.length < 2;

      menu.innerHTML = '';
      const searchWrap = document.createElement('div');
      searchWrap.className = 'dual-version-picker-search';
      const search = document.createElement('input');
      search.type = 'text';
      search.placeholder = t('ui_search_generic');
      search.autocomplete = 'off';
      search.setAttribute('aria-label', t('ui_search_generic'));
      searchWrap.appendChild(search);
      menu.appendChild(searchWrap);

      const rows = [];
      versions.forEach((ver) => {
        const disabled = ver === activeBibleVersion;
        const wrapper = document.createElement('div');
        wrapper.className = `footer-bv-item ${select.value === ver ? 'active' : ''}${disabled ? ' disabled' : ''}`;
        wrapper.dataset.searchLabel = normalizeSearchText(`${ver} ${bibleVersionTitle(ver)} ${bibleVersionLabel(ver)}`);
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'footer-bv-btn';
        row.innerHTML = `
          <svg class="footer-bv-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
          </svg>
          <span>+ ${esc(bibleVersionTitle(ver))}</span>
        `;
        row.disabled = disabled;
        row.onclick = () => selectDualVersionOption('secondary', ver);
        wrapper.appendChild(row);
        rows.push(wrapper);
        menu.appendChild(wrapper);
      });
      search.addEventListener('input', () => {
        const query = normalizeSearchText(search.value || '').trim();
        rows.forEach((row) => {
          const label = row.dataset.searchLabel || '';
          row.style.display = !query || label.includes(query) ? '' : 'none';
        });
      });
    }

    function captureFullFontSize() {
      const fontInput = document.getElementById('font-size-val');
      if (!fontInput) return null;
      return Number(fontInput.value || DEFAULT_BIBLE_FULL_FONT);
    }

    function getLongVerseFullFontBaseSize(preferredValue = null) {
      if (longVerseFullFontActive && Number.isFinite(longVerseFullFontSnapshot)) {
        return Number(longVerseFullFontSnapshot);
      }
      const explicitValue = Number(preferredValue);
      if (Number.isFinite(explicitValue)) return explicitValue;
      const capturedValue = captureFullFontSize();
      return Number.isFinite(capturedValue) ? capturedValue : DEFAULT_BIBLE_FULL_FONT;
    }

    function applyLongVerseFullFontOverride(key, factor = 0.8, sourceFontSize = null) {
      if (!key) return;
      const fontInput = document.getElementById('font-size-val');
      if (!fontInput) return;
      if (longVerseFullFontActive) {
        if (longVerseFullVerseKey === key && longVerseFullFontFactor === factor) return;
        restoreLongVerseFullFontOverride(true);
      }
      if (longVerseFullFontSnapshot == null) {
        const snapshot = Number.isFinite(sourceFontSize) ? sourceFontSize : captureFullFontSize();
        if (snapshot == null) return;
        longVerseFullFontSnapshot = snapshot;
      }
      longVerseFullFontFactor = factor;
      const reduced = Math.max(12, Math.round(longVerseFullFontSnapshot * factor));
      fontInput.value = String(reduced);
      longVerseFullFontActive = true;
      longVerseFullVerseKey = key;
    }

    function restoreLongVerseFullFontOverride(force = false) {
      if (!longVerseFullFontActive && !force) return;
      const fontInput = document.getElementById('font-size-val');
      if (fontInput && longVerseFullFontSnapshot != null) {
        fontInput.value = String(longVerseFullFontSnapshot);
      }
      longVerseFullFontActive = false;
      longVerseFullFontSnapshot = null;
      longVerseFullVerseKey = null;
      longVerseFullFontFactor = null;
    }

    function handleLongVerseFullFontState(shouldApply, key, reductionFactor = 0.8, sourceFontSize = null) {
      /* The display measures a long verse and fits it to the frame itself, so the
         panel keeps the size that was chosen. Shrinking here as well reduced the
         chosen size by a factor (40pt became 32pt), rewrote the size control and
         then put the old value back, which is what looked like the size refusing
         to change. An override applied before this change is undone. */
      if (longVerseFullFontActive) restoreLongVerseFullFontOverride();
    }

    function shouldApplySongFullFontDefaults() {
      return activeRatio === 'full' && isLive && liveKind === 'songs';
    }

    function applySongFullFontDefaults(opts = {}) {
      if (!shouldApplySongFullFontDefaults()) return false;
      if (songFullFontOverrideActive) return false;
      const verseInput = document.getElementById('font-size-val');
      const lineHeightInput = document.getElementById('line-height-full');
      if (!verseInput || !lineHeightInput) return false;
      songFullFontSnapshot = {
        verse: Number(verseInput.value || DEFAULT_BIBLE_FULL_FONT),
        lineHeight: Number(lineHeightInput.value || DEFAULT_BIBLE_FULL_LINE_HEIGHT)
      };
      verseInput.value = String(DEFAULT_SONG_FULL_FONT);
      lineHeightInput.value = String(DEFAULT_SONG_FULL_LINE_HEIGHT);
      updateSliderValue(lineHeightInput);
      updateSliderFill(lineHeightInput);
      songFullFontOverrideActive = true;
      if (!opts.suppressLiveUpdate && typeof onAnyControlChange === 'function') onAnyControlChange();
      return true;
    }

    function restoreSongFullFontDefaults(opts = {}) {
      if (!songFullFontOverrideActive && !opts.force) return false;
      const verseInput = document.getElementById('font-size-val');
      const lineHeightInput = document.getElementById('line-height-full');
      if (!verseInput || !lineHeightInput) {
        songFullFontOverrideActive = false;
        songFullFontSnapshot = null;
        return false;
      }
      const snapshot = songFullFontSnapshot || {
        verse: DEFAULT_BIBLE_FULL_FONT,
        lineHeight: DEFAULT_BIBLE_FULL_LINE_HEIGHT
      };
      verseInput.value = String(snapshot.verse);
      lineHeightInput.value = String(snapshot.lineHeight);
      updateSliderValue(lineHeightInput);
      updateSliderFill(lineHeightInput);
      songFullFontOverrideActive = false;
      songFullFontSnapshot = null;
      if (!opts.suppressLiveUpdate && typeof onAnyControlChange === 'function') onAnyControlChange();
      return true;
    }

    function handleSongFullFontState(opts = {}) {
      if (shouldApplySongFullFontDefaults()) {
        return applySongFullFontDefaults(opts);
      }
      return restoreSongFullFontDefaults(opts);
    }

    function updateDualVersionSelects() {
      const secondarySelect = document.getElementById('dual-version-secondary-select');
      const versions = Object.keys(bibles || []);
      if (secondarySelect) {
        secondarySelect.innerHTML = '';
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = t('ui_select_secondary_version');
        placeholder.disabled = true;
        placeholder.selected = !dualVersionSecondaryId;
        secondarySelect.appendChild(placeholder);
        versions.forEach(ver => {
          const opt = document.createElement('option');
          opt.value = ver;
          opt.textContent = bibleVersionTitle(ver);
          if (ver === activeBibleVersion) opt.disabled = true;
          if (ver === dualVersionSecondaryId) opt.selected = true;
          secondarySelect.appendChild(opt);
        });
        if (dualVersionSecondaryId && !versions.includes(dualVersionSecondaryId)) {
          setDualVersionSecondaryId(null, { silent: true });
        } else {
          secondarySelect.value = dualVersionSecondaryId || '';
        }
        secondarySelect.disabled = versions.length < 2;
      }
      renderDualVersionPickers();
    }

    /* The dock's toggle is an icon, not a checkbox: single and dual are two
       states of the same button, and the second translation's own picker sits
       beside it. Nothing here clears the picker's choice on the way out, so
       turning dual off and on again lands back on the translation that was
       chosen, not on a default. */
    function setDualVersionModeEnabled(enabled, opts = {}) {
      const hasMultipleVersions = Object.keys(bibles || {}).length > 1;
      if (enabled && !hasMultipleVersions) {
        if (typeof biblesStillLoading === 'function' && biblesStillLoading()) {
          dualVersionModePending = true;
          return;
        }
        dualVersionModePending = false;
        dualVersionModeEnabled = false;
        syncBibleToolIcon();
        if (!opts.silent) showDualNeedsSecondVersionNotice();
        return;
      }
      dualVersionModePending = false;
      dualVersionModeEnabled = !!enabled && hasMultipleVersions;
      if (dualVersionModeEnabled && !dualVersionSecondaryId) {
        setDualVersionSecondaryId(pickDualSecondaryVersion(), { silent: true });
      }
      syncBibleToolIcon();
      if (!opts.silent && typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function pickDualSecondaryVersion() {
      const versions = Object.keys(bibles || {});
      if (!versions.length) return null;
      const remembered = dualVersionSecondaryId || dualVersionLastSecondaryId;
      if (remembered && versions.includes(remembered) && remembered !== activeBibleVersion) return remembered;
      const preferred = versions.find((ver) => ver !== activeBibleVersion);
      return preferred || versions[0];
    }

    function updateDualVersionAvailability() {
      const hasMultipleVersions = Object.keys(bibles || {}).length > 1;
      const stillLoading = typeof biblesStillLoading === 'function' && biblesStillLoading();
      if (hasMultipleVersions && dualVersionModePending && !stillLoading) {
        dualVersionModePending = false;
        setDualVersionModeEnabled(true, { silent: true });
        if (typeof scheduleLiveUpdate === 'function') scheduleLiveUpdate();
      }
      if (!hasMultipleVersions && dualVersionModePending && !stillLoading) {
        dualVersionModePending = false;
        showDualNeedsSecondVersionNotice();
      }
      if (!hasMultipleVersions && dualVersionModeEnabled) {
        setDualVersionModeEnabled(false, { silent: true });
        showDualNeedsSecondVersionNotice();
      }
      closeDualVersionMenus();
      syncBibleToolIcon();
    }

    function showDualNeedsSecondVersionNotice() {
      if (typeof showToast !== 'function') return;
      const message = typeof t === 'function'
        ? t('ui_dual_needs_second_version')
        : 'Dual needs a second Bible version — import one in the Bible dock';
      const label = typeof t === 'function' ? t('ui_dual_import_action') : 'Import Bible';
      showToast(message, 6000, {
        label,
        onClick: () => {
          if (typeof sidebarTab !== 'undefined' && sidebarTab !== 'bible' && typeof setSidebarTab === 'function') {
            setSidebarTab('bible');
          }
          const input = document.getElementById('bible-import-file');
          if (input) input.click();
        }
      });
    }

    function toggleDualBibleMode() {
      if (Object.keys(bibles || {}).length < 2) {
        if (typeof biblesStillLoading === 'function' && biblesStillLoading()) {
          dualVersionModePending = true;
          return;
        }
        showDualNeedsSecondVersionNotice();
        return;
      }
      setDualVersionModeEnabled(!dualVersionModeEnabled);
    }

    function toggleDualBibleLayout() {
      if (Object.keys(bibles || {}).length < 2) {
        showDualNeedsSecondVersionNotice();
        return;
      }
      setDualLayout(dualLayout === 'vertical' ? 'horizontal' : 'vertical');
    }

    /* The button advertises the state it switches to: the paired covers while
       one version is on air, the single open Bible while the second is beside
       it. The same call keeps the two dual-only controls in step — the split
       button and the second translation's picker appear and disappear with the
       mode, and the split button draws the split that is on air. */
    function syncBibleToolIcon() {
      const btn = document.getElementById('btn-bible-tool');
      if (btn) {
        btn.dataset.mode = dualVersionModeEnabled ? 'dual' : 'single';
        btn.title = dualVersionModeEnabled ? 'Single Bible version' : 'Dual Bible versions';
      }
      const layoutBtn = document.getElementById('btn-bible-layout');
      if (layoutBtn) {
        layoutBtn.hidden = !dualVersionModeEnabled;
        layoutBtn.dataset.layout = dualLayout;
        layoutBtn.title = dualLayout === 'horizontal'
          ? 'Dual layout: stacked — click for side by side'
          : 'Dual layout: side by side — click to stack';
      }
      const secondaryWrap = document.getElementById('bible-secondary-wrap');
      if (secondaryWrap) secondaryWrap.hidden = !dualVersionModeEnabled;
      syncDualSecondaryLabel();
    }

    function syncDualSecondaryLabel() {
      const btn = document.getElementById('dual-version-secondary-btn');
      if (!btn) return;
      const select = document.getElementById('dual-version-secondary-select');
      const value = (select && select.value) || dualVersionSecondaryId || '';
      btn.textContent = value ? `+ ${bibleVersionTitle(value)}` : '+ Second version';
    }

    function setDualLayout(next, opts = {}) {
      const value = (next === 'horizontal') ? 'horizontal' : 'vertical';
      const changed = dualLayout !== value;
      dualLayout = value;
      syncBibleToolIcon();
      if (changed && !opts.silent && typeof onAnyControlChange === 'function') onAnyControlChange();
    }

    function handleDualSecondarySelectChange() {
      if (Object.keys(bibles || {}).length < 2) {
        showDualNeedsSecondVersionNotice();
        return;
      }
      const select = document.getElementById('dual-version-secondary-select');
      if (!select) return;
      setDualVersionSecondaryId(select.value);
    }

    function handleReferenceCapitalizedToggle() {
      const toggle = document.getElementById('capitalize-ref-text');
      if (!toggle) return;
      setReferenceCapitalized(toggle.checked);
    }

    function buildReferenceBadgeSpan(text, fontSizePt, foregroundColor, backgroundColor, opts = {}) {
      const styles = [
        `color:${foregroundColor}`,
        'font-weight:800',
        `font-size:${fontSizePt}pt`,
        'display:inline-block',
        `border-radius:${opts.borderRadius || '12px'}`,
        'white-space:nowrap',
        'line-height:1.2',
        `text-transform:${opts.textTransform || 'uppercase'}`
      ];
      const allowBackground = (opts.allowBackground !== undefined) ? opts.allowBackground : true;
      /* Padding is written in em so the badge shrinks with the type it holds.
         At the configured size it is the same 16x80 the badge has always had,
         but a fitted dual pane can no longer be overflowed by a fixed 160px of
         side padding wrapped around a smaller label. */
      const paddingValue = opts.padding || '0.375em 1.875em';
      if (refBgEnabled && allowBackground) {
        styles.push(`background:${backgroundColor || '#000000'}`);
        styles.push(`padding:${paddingValue}`);
        styles.push(getShadowCss('ref', { box: true }));
        styles.push('text-shadow:none;');
      } else {
        styles.push('background:transparent');
        styles.push('padding:0');
        styles.push('box-shadow:none;');
        styles.push(getShadowCss('ref'));
      }
      /* The badge is the one element both surfaces put the reference in (inside
         the full screen card and inside the lower third's ref line), so it
         carries a class as well as the data attribute the fitter reads. */
      return `<span class="jo-ref-badge" data-bsp-ref="${fontSizePt}" style="${styles.join(';')}">${text}</span>`;
    }

    function buildFullBibleSegment({ referenceLabel, verseHtml, refSize, refColor, refBgColor, verseAlign, refAlign, verseShadowStyle, refPosition, refTextTransform }) {
      const normalizedAlign = (['left', 'right', 'center'].includes(refAlign) ? refAlign : 'center');
      const containerAlign = (refAlign === 'justify') ? 'left' : normalizedAlign;
      const refBadge = buildReferenceBadgeSpan(referenceLabel, refSize, refColor, refBgColor, { textTransform: refTextTransform || fullRefTextTransform });
      const refHtml = `<div style="text-align:${containerAlign};margin:0 20px 20px">${refBadge}</div>`;
      const extraSpacingStyle = verseAlign === 'justify'
        ? 'word-spacing:0;letter-spacing:0;text-justify:inter-word;'
        : '';
      const bodyHtml = `<div class="jo-body" style="text-align:${verseAlign};margin:0 20px;${verseShadowStyle}${extraSpacingStyle}">${verseHtml}</div>`;
      const spacerHtml = '<div style="height:0.6em;width:100%"></div>';
      return (refPosition === 'bottom') ? (bodyHtml + spacerHtml + refHtml) : (refHtml + bodyHtml);
    }

    function buildLtBibleSegment({ referenceLabel, verseHtml, refSize, refColor, refBgColor, alignValue, verseShadowStyle, allowBackground, padding = '0.025em 0.15em', borderRadius = '5px', refTextTransform }) {
      const refBadge = buildReferenceBadgeSpan(
        referenceLabel,
        refSize,
        refColor,
        refBgColor,
        { allowBackground, padding, borderRadius, textTransform: refTextTransform || ltRefTextTransform }
      );
      // The studio's lower third reads the verse first and the reference under
      // it, as a line of the card rather than a label above the verse.
      return `<div class="jo-body" style="${verseShadowStyle}">${verseHtml}</div>` +
             `<div class="jo-ref-line" style="margin-top:0.45rem;width:100%;text-align:${alignValue};opacity:0.9">${refBadge}</div>`;
    }

    /* Two translations on one surface: vertical puts the panes side by side
       with a rule between them, horizontal stacks them with the rule above the
       second pane. The lower third draws the same comparison as columns inside
       its card. */
    function buildDualCompareHtml(primaryHtml, secondaryHtml, opts = {}) {
      const horizontal = opts.layout === 'horizontal';
      const card = !!opts.card;
      const modifier = horizontal ? ' dual-compare-horizontal' : '';
      const pane = (html) => `<div class="dual-compare-pane">${html}</div>`;
      const body = pane(primaryHtml) + pane(secondaryHtml);
      if (card) {
        return `<div class="dual-compare dual-compare-lt${modifier}">${body}</div>`;
      }
      return `<div class="dual-compare${modifier}">` + pane(primaryHtml) +
        `<div class="dual-compare-divider"></div>` + pane(secondaryHtml) + `</div>`;
    }

    function isBibleContentActive() {
      return !!(currentItem && getIsBibleItem(currentItem));
    }
    
    /* Slides the Text / Buttons thumb (and its glow) under the active label. */
    function syncModeSwitch() {
      const wrap = document.getElementById('toolbar-mode-switch');
      if (!wrap) return;
      const thumb = wrap.querySelector('.t-mode-thumb');
      const glow = wrap.querySelector('.t-mode-glow');
      const active = wrap.querySelector('.t-btn.active');
      if (!thumb || !active) return;
      const pad = 3;
      const size = 34;
      const x = active.offsetLeft - pad + (active.offsetWidth - size) / 2;
      thumb.style.transform = `translate3d(${x}px, 0, 0)`;
      if (glow) glow.style.transform = `translate3d(${x + size / 2}px, -50%, 0)`;
    }

    function setEditorMode(m) {
      if (isBibleContentActive() && m === 'text') return;
      document.getElementById('lyric-editor').style.display = m === 'text' ? 'block' : 'none';
      document.getElementById('lyric-buttons').style.display = m === 'btn' ? 'block' : 'none';
      // Set the mode before anything reads it: the switch and the translation
      // bar both ask which page is showing.
      editorMode = m;
      updateSongEditorViewSwitch();
      refreshSongTranslationActions(currentItem);
      document.getElementById('mode-text').classList.toggle('active', m === 'text');
      document.getElementById('mode-btn').classList.toggle('active', m === 'btn');
      syncModeSwitch();
      refreshWorkspaceLayoutUi();
      saveToStorageDebounced();
    }
    
    function getScheduleEntryKey(entry) {
      if (!entry) return null;
      if (entry._metaKind === 'bible_verse') {
        return `bible:${entry.version || ''}:${entry.title || ''}:${entry.content || ''}`;
      }
      if (entry._metaKind === 'media') {
        return `media:${entry.mediaId || entry.title || ''}`;
      }
      if (entry.id) {
        return `song:${entry.id}`;
      }
      if (entry.title && entry.content) {
        return `song:${entry.title}:${entry.content}`;
      }
      return null;
    }

    function insertIntoSchedule(entry, { successMessage = null, duplicateMessage = null, at = null } = {}) {
      if (!entry) return { inserted: false, movedToTop: false };
      if (entry._metaKind === 'bible_verse') {
        const hintLines = getScheduleLineHint(entry);
        if (hintLines != null) {
          entry.linesPerPage = hintLines;
        } else if (!Number.isFinite(entry.linesPerPage)) {
          entry.linesPerPage = linesPerPage;
        }
      }
      /* A verse dragged in lands where it was dropped; anything else joins the
         end of the setlist. */
      const dropAt = Number.isFinite(at) ? Math.max(0, Math.min(at, schedule.length)) : null;
      const key = getScheduleEntryKey(entry);
      if (key) {
        const existingIdx = schedule.findIndex(item => getScheduleEntryKey(item) === key);
        if (existingIdx !== -1) {
          const [existing] = schedule.splice(existingIdx, 1);
          if (dropAt == null) schedule.unshift(existing);
          else schedule.splice(Math.max(0, Math.min(dropAt, schedule.length)), 0, existing);
          if (sidebarTab === 'schedule') renderSongs();
          saveState();
          saveToStorageDebounced();
          if (duplicateMessage) showToast(duplicateMessage);
          return { inserted: false, movedToTop: dropAt == null };
        }
      }
      if (dropAt == null) schedule.push(entry);
      else schedule.splice(dropAt, 0, entry);
      if (sidebarTab === 'schedule') renderSongs();
      saveState();
      saveToStorageDebounced();
      if (successMessage) showToast(successMessage);
      return { inserted: true, movedToTop: false };
    }

    function addToSet(i, e) {
      e.stopPropagation();
      let list = (sidebarTab === 'songs') ? songs : (activeBibleVersion ? bibles[activeBibleVersion] : []);
      if (!list[i]) return;
      insertIntoSchedule({ ...list[i] }, {
        successMessage: 'Added to setlist',
        duplicateMessage: 'This entry already exists on the setlist; moved to the top'
      });
    }
    
    function removeFromSet(i, e) {
      e.stopPropagation();
      schedule.splice(i, 1);
      saveState();
      saveToStorageDebounced();
      renderSongs();
      showToast('Removed from setlist');
    }
    
    function deleteItem(i, e) {
      e.stopPropagation();
      if (sidebarTab === 'songs') {
        const removed = songs.splice(i, 1)[0];
        if (removed && removed.id) idbDelete(STORE_SONGS, removed.id).catch(() => {});
      } else if (sidebarTab === 'bible' && activeBibleVersion) {
        bibles[activeBibleVersion].splice(i, 1);
        persistBibleVersion(activeBibleVersion).catch(() => {});
      }
      saveState();
      saveToStorageDebounced();
      renderSongs();
      updateButtonView();
      if (isLive) scheduleLiveUpdate();
      showToast('Item deleted');
    }

    function normalizeSongTitleKey(title) {
      return String(title || '').trim().toLowerCase();
    }

    function renameSongTitle(songIndex, nextTitleRaw) {
      const idx = Number(songIndex);
      if (!Number.isFinite(idx) || idx < 0 || idx >= songs.length) return false;
      const song = songs[idx];
      if (!song) return false;
      const nextTitle = String(nextTitleRaw || '').trim();
      if (!nextTitle) {
        showToast('Song title cannot be empty');
        return false;
      }
      const currentKey = normalizeSongTitleKey(song.title);
      const nextKey = normalizeSongTitleKey(nextTitle);
      if (nextKey !== currentKey) {
        const exists = songs.some((s, i) => i !== idx && normalizeSongTitleKey(s?.title) === nextKey);
        if (exists) {
          showToast('Song title already exists');
          return false;
        }
      }
      song.title = nextTitle;
      song.updatedAt = Date.now();
      song.searchableText = normalizeSearchText(`${song.title}\n${song.content || song.text || ''}`);
      idbPut(STORE_SONGS, buildSongRecord(song, { isNew: false })).catch(() => {});
      renderSongs();
      saveState();
      saveToStorageDebounced();
      showToast('Song title renamed');
      return true;
    }
    
    function prevSlide() {
      if (!currentItem) return;
      if (lineCursor > 0) {
        lineCursor--;
        updateButtonView();
        if (isLive && livePointer) {
          liveLineCursor = lineCursor;
          if (!pushLiveUpdate()) {
            projectLive(true);
          }
        }
        saveToStorageDebounced();
        return;
      }
      stepBibleChapter(-1);
    }
    
    function nextSlide() {
      if (!currentItem) return;
      const pages = getPagesFromItem(currentItem, getIsBibleItem(currentItem));
      if (lineCursor < pages.length - 1) {
        lineCursor++;
        updateButtonView();
        if (isLive && livePointer) {
          liveLineCursor = lineCursor;
          if (!pushLiveUpdate()) {
            projectLive(true);
          }
        }
        saveToStorageDebounced();
        return;
      }
      stepBibleChapter(1);
    }
    
    function openModal(id) {
      const modal = document.getElementById(id);
      if (!modal) return;
      if (id === 'settingsModal') {
        if (typeof setSettingsTargetTab === 'function' || typeof handleSettingsTargetChange === 'function') {
          // Open on the dock whose tab is in front, so the theme studio edits the
          // dock the operator is looking at instead of always the Bible. The pane
          // is chosen before the sheet paints and the language passes fill it on
          // the next task, so the press never waits on a big library.
          const target = ['bible', 'songs', 'schedule', 'media'].includes(sidebarTab)
            ? sidebarTab
            : 'bible';
          if (target === 'media' && typeof handleSettingsTargetChange === 'function') {
            handleSettingsTargetChange('media');
          } else if (typeof setSettingsTargetTab === 'function') {
            setSettingsTargetTab(target, { silent: true });
          }
        }
        setTimeout(() => {
          if (modal.style.display !== 'flex') return;
          populateLanguageSelect();
          setLanguage(currentLanguage, { silent: true });
          if (typeof mountSettingsSharedBlocks === 'function') {
            const activeTab = document.querySelector('.sm-sidebar-item.active[data-sm-tab]')?.dataset.smTab;
            if (activeTab === 'fullscreen' || activeTab === 'lowerthird') mountSettingsSharedBlocks(activeTab);
          }
        }, 0);
      } else if (id === 'newSongModal') {
        resetNewSongLookupState({ keepInputs: false });
        const titleInput = document.getElementById('new-song-title');
        if (titleInput) {
          setTimeout(() => {
            try { titleInput.focus(); } catch (_) {}
          }, 20);
        }
      } else if (id === 'autoLyricsModal') {
        bindAutoLyricsGlobalHandlers();
        renderAutoLyricsResults();
        updateAutoLyricsInputClearButtons();
        const hasSavedAutoLyricsSearch = !!((document.getElementById('auto-lyrics-title')?.value || '').trim() || autoLyricsResults.length);
        updateAutoLyricsStatus(
          hasSavedAutoLyricsSearch
            ? (autoLyricsResults.length
                ? t('auto_lyrics_found_results_click_add').replace('{count}', String(autoLyricsResults.length))
                : t('auto_lyrics_continue_last_search_or_new'))
            : t('auto_lyrics_prompt'),
          hasSavedAutoLyricsSearch && autoLyricsResults.length ? 'success' : 'muted'
        );
        const titleInput = document.getElementById('auto-lyrics-title');
        if (titleInput) {
          setTimeout(() => {
            try { titleInput.focus(); } catch (_) {}
          }, 20);
        }
      }
      modal.style.display = 'flex';
      if (id === 'autoLyricsModal') {
        requestAnimationFrame(() => {
          positionAutoLyricsModal();
        });
      }
      /* Close when clicking on the overlay backdrop (outside modal content) */
      modal._backdropHandler = modal._backdropHandler || function(e) {
        if (e.target === modal) closeModal(id);
      };
      modal.addEventListener('click', modal._backdropHandler);
      if (id === 'newSongModal') {
        modal._escHandler = modal._escHandler || function(e) {
          if (e.key === 'Escape') closeModal('newSongModal');
        };
        document.addEventListener('keydown', modal._escHandler);
      }
      if (id === 'settingsModal') {
        modal._escHandler = modal._escHandler || function(e) {
          if (e.key === 'Escape') closeModal('settingsModal');
        };
        modal._outsideClickHandler = modal._outsideClickHandler || function(e) {
          if (modal.style.display !== 'flex') return;
          const content = modal.querySelector('.modal-content');
          if (!content) return;
          if (!(e.target instanceof Node)) return;
          if (!content.contains(e.target)) closeModal('settingsModal');
        };
        document.addEventListener('keydown', modal._escHandler);
        document.addEventListener('mousedown', modal._outsideClickHandler);
      }
      if (id === 'manageBibleVersionsModal') {
        modal._escHandler = modal._escHandler || function(e) {
          const confirm = document.getElementById('confirmModal');
          if (confirm && confirm.style.display === 'flex') return;
          if (e.key === 'Escape') {
            e.preventDefault();
            closeModal('manageBibleVersionsModal');
            return;
          }
          if (e.key !== 'Tab') return;
          const focusables = Array.from(modal.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'))
            .filter((el) => el.offsetParent !== null);
          if (!focusables.length) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        };
        document.addEventListener('keydown', modal._escHandler);
      }
    }
    
    function closeModal(id) {
      if (id === 'styleEditorModal') {
        try {
          flushStyleAutosave();
        } catch (e) {
          console.error('Style autosave failed on close', e);
        }
      }
      const modal = document.getElementById(id);
      if (modal) {
        modal.style.display = 'none';
        if (id === 'newSongModal') {
          resetNewSongLookupState({ keepInputs: false });
        }
        if (id === 'autoLyricsModal') {
          closeAutoLyricsContextMenu();
          hideAutoLyricsPreview();
        }
        if (id === 'manageBibleVersionsModal') {
          if (typeof editingManageBibleVersionId !== 'undefined') editingManageBibleVersionId = null;
          const stored = (typeof manageBibleVersionsReturnFocus !== 'undefined') ? manageBibleVersionsReturnFocus : null;
          const candidates = [stored, document.getElementById('focused-bible-manage-btn'), document.getElementById('version-manage-btn')];
          const opener = candidates.find((el) => el && el.isConnected && el.offsetParent !== null);
          if (opener) {
            try { opener.focus(); } catch (_) {}
          }
          if (typeof manageBibleVersionsReturnFocus !== 'undefined') manageBibleVersionsReturnFocus = null;
        }
        if (id === 'newSongModal' || id === 'settingsModal' || id === 'manageBibleVersionsModal') {
          if (modal._escHandler) document.removeEventListener('keydown', modal._escHandler);
          if (modal._outsideClickHandler) document.removeEventListener('mousedown', modal._outsideClickHandler);
        }
      }
    }

    function getNewSongLookupKey(title, artist) {
      return `${String(title || '').trim().toLowerCase()}::${String(artist || '').trim().toLowerCase()}`;
    }

    function updateNewSongFetchStatus(message, tone = 'muted') {
      const status = document.getElementById('new-song-fetch-status');
      if (!status) return;
      status.textContent = message || '';
      if (tone === 'success') status.style.color = 'var(--success)';
      else if (tone === 'error') status.style.color = 'var(--danger)';
      else status.style.color = 'var(--text-secondary)';
    }

    function setNewSongLookupBusy(busy) {
      newSongLookupBusy = !!busy;
      const btn = document.getElementById('new-song-fetch-btn');
      if (!btn) return;
      btn.disabled = newSongLookupBusy;
      btn.textContent = newSongLookupBusy ? t('common_searching') : t('new_song_search_lyrics');
    }

    function clearNewSongLookupResults() {
      newSongLookupResults = [];
      const host = document.getElementById('new-song-search-results');
      if (!host) return;
      host.innerHTML = '';
      host.style.display = 'none';
    }

    function renderNewSongLookupResults() {
      const host = document.getElementById('new-song-search-results');
      if (!host) return;
      host.innerHTML = '';
      if (!Array.isArray(newSongLookupResults) || !newSongLookupResults.length) {
        host.style.display = 'none';
        return;
      }
      host.style.display = 'block';
      newSongLookupResults.forEach((entry, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.cssText = 'width:100%;text-align:left;border:1px solid var(--border);background:var(--bsp-surface, var(--panel-content-bg));color:var(--text);padding:8px 10px;border-radius:var(--bsp-r-max);margin:0 0 6px;cursor:pointer;';
        const track = entry.title || 'Untitled';
        const artist = entry.artist || 'Unknown artist';
        const album = entry.album || '';
        const source = entry.source || '';
        btn.innerHTML = `<div style="font-weight:600;font-size:12px">${esc(track)}</div><div style="font-size:11px;color:var(--text-secondary)">${esc(artist)}${album ? ' • ' + esc(album) : ''}${source ? ' • ' + esc(source) : ''}</div>`;
        btn.onclick = () => selectNewSongLookupResult(idx);
        host.appendChild(btn);
      });
    }

    function resetNewSongLookupState(opts = {}) {
      const keepInputs = !!opts.keepInputs;
      newSongFetchedLyrics = '';
      newSongFetchedLookupKey = '';
      clearNewSongLookupResults();
      setNewSongLookupBusy(false);
      updateNewSongFetchStatus(t('new_song_no_lyrics_fetched'), 'muted');
      if (!keepInputs) {
        const titleInput = document.getElementById('new-song-title');
        const artistInput = document.getElementById('new-song-artist');
        if (titleInput) titleInput.value = '';
        if (artistInput) artistInput.value = '';
      }
    }

    function handleNewSongLookupInputChange() {
      const titleInput = document.getElementById('new-song-title');
      const artistInput = document.getElementById('new-song-artist');
      const key = getNewSongLookupKey(titleInput?.value || '', artistInput?.value || '');
      if (key && key === newSongFetchedLookupKey && newSongFetchedLyrics) {
        updateNewSongFetchStatus(t('new_song_lyrics_ready'), 'success');
        return;
      }
      clearNewSongLookupResults();
      if (newSongFetchedLookupKey) {
        updateNewSongFetchStatus(t('new_song_lyrics_not_fetched_current'), 'muted');
      } else {
        updateNewSongFetchStatus(t('new_song_no_lyrics_fetched'), 'muted');
      }
    }

    function extractLyricsFromLookupPayload(payload) {
      if (!payload) return '';
      if (typeof payload === 'string') return inferSectionedLyricsFromText(payload);
      const candidates = [
        payload.plainLyrics, payload.plain_lyrics, payload.lyrics, payload.text,
        payload.syncedLyrics, payload.synced_lyrics
      ];
      for (const c of candidates) {
        if (typeof c === 'string' && c.trim()) return inferSectionedLyricsFromText(c);
      }
      if (Array.isArray(payload)) {
        for (const item of payload) {
          const v = extractLyricsFromLookupPayload(item);
          if (v) return v;
        }
      }
      return '';
    }

    function normalizeLyricsSearchResultEntry(entry) {
      if (!entry || typeof entry !== 'object') return null;
      const title = String(entry.trackName || entry.track_name || entry.title || entry.name || '').trim();
      const artist = String(entry.artistName || entry.artist_name || entry.artist || '').trim();
      const album = String(entry.albumName || entry.album_name || entry.album || '').trim();
      const source = String(entry.sourceName || entry.source || 'LRCLIB').trim();
      const lyrics = extractLyricsFromLookupPayload(entry);
      if (!lyrics || !title) return null;
      return { title, artist, album, source, lyrics };
    }

    function dedupeLyricsSearchResults(results) {
      const seen = new Set();
      const out = [];
      (Array.isArray(results) ? results : []).forEach((entry) => {
        const n = normalizeLyricsSearchResultEntry(entry);
        if (!n) return;
        const key = `${n.title.toLowerCase()}::${n.artist.toLowerCase()}::${n.lyrics.slice(0, 160)}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push(n);
      });
      return out;
    }

    async function searchLyricsCatalog(title, artist) {
      const cleanTitle = String(title || '').trim();
      const cleanArtist = String(artist || '').trim();
      if (!cleanTitle && !cleanArtist) throw new Error('Title or artist required');

      const timeoutMs = 12000;
      const doFetchJson = async (url) => {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), timeoutMs);
        try {
          const res = await fetch(url, { signal: ctl.signal });
          if (!res.ok) return null;
          return await res.json();
        } finally {
          clearTimeout(t);
        }
      };

      const lookupTerms = [];
      if (cleanTitle && cleanArtist) lookupTerms.push(`${cleanTitle} ${cleanArtist}`);
      if (cleanTitle) lookupTerms.push(cleanTitle);
      if (cleanArtist) lookupTerms.push(cleanArtist);
      const lookupUrls = Array.from(new Set(lookupTerms.map(term => `https://lrclib.net/api/search?q=${encodeURIComponent(term)}`)));

      const collected = [];
      for (const url of lookupUrls) {
        const payload = await doFetchJson(url).catch(() => null);
        if (!payload) continue;
        if (Array.isArray(payload)) collected.push(...payload);
        else if (payload && typeof payload === 'object') collected.push(payload);
      }
      return dedupeLyricsSearchResults(collected);
    }

    function selectNewSongLookupResult(index) {
      const i = Number(index);
      if (!Number.isFinite(i) || i < 0 || i >= newSongLookupResults.length) return;
      const picked = newSongLookupResults[i];
      const lyrics = picked && picked.lyrics ? picked.lyrics : extractLyricsFromLookupPayload(picked);
      if (!lyrics) {
        updateNewSongFetchStatus(t('new_song_selected_result_no_lyrics'), 'error');
        showToast(t('new_song_selected_result_no_lyrics'));
        return;
      }
      const titleInput = document.getElementById('new-song-title');
      const artistInput = document.getElementById('new-song-artist');
      const pickedTitle = (picked.title || '').trim();
      const pickedArtist = (picked.artist || '').trim();
      if (titleInput && pickedTitle) titleInput.value = pickedTitle;
      if (artistInput && pickedArtist) artistInput.value = pickedArtist;
      newSongFetchedLyrics = lyrics;
      newSongFetchedLookupKey = getNewSongLookupKey(titleInput?.value || '', artistInput?.value || '');
      updateNewSongFetchStatus(t('new_song_lyrics_ready_selected'), 'success');
      showToast(t('new_song_lyrics_selected'));
      clearNewSongLookupResults();
    }

    async function autoFetchNewSongLyrics() {
      if (newSongLookupBusy) return;
      const titleInput = document.getElementById('new-song-title');
      const artistInput = document.getElementById('new-song-artist');
      const title = (titleInput?.value || '').trim();
      const artist = (artistInput?.value || '').trim();
      if (!title && !artist) {
        showToast(t('auto_lyrics_enter_title_or_artist_first'));
        updateNewSongFetchStatus(t('auto_lyrics_enter_title_or_artist_first'), 'error');
        return;
      }
      setNewSongLookupBusy(true);
      updateNewSongFetchStatus(t('new_song_searching_matches'), 'muted');
      clearNewSongLookupResults();
      try {
        const results = await searchLyricsCatalog(title, artist);
        if (!Array.isArray(results) || !results.length) {
          newSongFetchedLyrics = '';
          newSongFetchedLookupKey = '';
          updateNewSongFetchStatus(t('new_song_no_matching_lyrics_found'), 'error');
          showToast(t('auto_lyrics_no_results_found'));
          return;
        }
        newSongLookupResults = results.slice(0, 40);
        if (!newSongLookupResults.length) {
          updateNewSongFetchStatus(t('new_song_matches_found_no_lyrics'), 'error');
          showToast(t('new_song_no_lyrics_in_results'));
          return;
        }
        renderNewSongLookupResults();
        updateNewSongFetchStatus(t('new_song_found_results_choose_one').replace('{count}', String(newSongLookupResults.length)), 'muted');
        showToast(t('new_song_choose_result'));
      } catch (e) {
        console.error('Lyrics fetch failed', e);
        updateNewSongFetchStatus(t('common_search_failed'), 'error');
        showToast(t('new_song_lyrics_search_failed'));
      } finally {
        setNewSongLookupBusy(false);
      }
    }

    function updateAutoLyricsStatus(message, tone = 'muted') {
      const el = document.getElementById('auto-lyrics-status');
      if (!el) return;
      el.textContent = message || '';
      if (tone === 'success') el.style.color = 'var(--success)';
      else if (tone === 'error') el.style.color = 'var(--danger)';
      else el.style.color = 'var(--text-secondary)';
    }

    function setAutoLyricsLookupBusy(busy) {
      autoLyricsLookupBusy = !!busy;
      const btn = document.getElementById('auto-lyrics-search-btn');
      if (!btn) return;
      btn.disabled = autoLyricsLookupBusy;
      btn.textContent = autoLyricsLookupBusy ? t('common_searching') : t('common_search');
    }

    function updateAutoLyricsInputClearButtons() {
      const titleInput = document.getElementById('auto-lyrics-title');
      const artistInput = document.getElementById('auto-lyrics-artist');
      const titleClear = document.getElementById('auto-lyrics-title-clear');
      const artistClear = document.getElementById('auto-lyrics-artist-clear');
      if (titleClear) titleClear.style.display = (titleInput && titleInput.value) ? 'flex' : 'none';
      if (artistClear) artistClear.style.display = (artistInput && artistInput.value) ? 'flex' : 'none';
    }

    function clearAutoLyricsField(kind) {
      const input = document.getElementById(kind === 'artist' ? 'auto-lyrics-artist' : 'auto-lyrics-title');
      if (!input) return;
      input.value = '';
      updateAutoLyricsInputClearButtons();
      try { input.focus(); } catch (_) {}
    }

    function closeAutoLyricsContextMenu() {
      const menu = document.getElementById('auto-lyrics-context-menu');
      if (!menu) return;
      menu.style.display = 'none';
      menu.innerHTML = '';
      autoLyricsContextEntry = null;
    }

    function hideAutoLyricsPreview() {
      const preview = document.getElementById('auto-lyrics-preview');
      if (!preview) return;
      preview.style.display = 'none';
      preview.textContent = '';
    }

    function bindAutoLyricsGlobalHandlers() {
      if (autoLyricsUiBound) return;
      autoLyricsUiBound = true;
      document.addEventListener('mousedown', (e) => {
        const menu = document.getElementById('auto-lyrics-context-menu');
        if (!menu || menu.style.display !== 'block') return;
        const t = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
        if (t && typeof t.closest === 'function' && t.closest('#auto-lyrics-context-menu')) return;
        closeAutoLyricsContextMenu();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          closeAutoLyricsContextMenu();
          hideAutoLyricsPreview();
        }
      });
      window.addEventListener('scroll', () => {
        closeAutoLyricsContextMenu();
        hideAutoLyricsPreview();
        positionAutoLyricsModal();
      }, true);
      window.addEventListener('resize', () => {
        closeAutoLyricsContextMenu();
        hideAutoLyricsPreview();
        positionAutoLyricsModal();
      });
    }

    function showAutoLyricsPreview(entry, clientX, clientY) {
      const preview = document.getElementById('auto-lyrics-preview');
      if (!preview || !entry) return;
      const title = entry.title || 'Untitled';
      const artist = entry.artist || t('common_unknown_artist');
      const body = String(entry.lyrics || '').trim().split('\n').slice(0, 24).join('\n');
      preview.textContent = `${title}${artist ? ' — ' + artist : ''}\n\n${body}`;
      preview.style.display = 'block';
      const pad = 12;
      const w = preview.offsetWidth || 360;
      const h = preview.offsetHeight || 260;
      let left = (clientX || 0) + 14;
      let top = (clientY || 0) + 14;
      if (left + w > window.innerWidth - pad) left = Math.max(pad, (clientX || 0) - w - 12);
      if (top + h > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - h - pad);
      preview.style.left = `${left}px`;
      preview.style.top = `${top}px`;
    }

    function normalizeSongTitleKeyForInsert(title) {
      return String(title || '').trim().toLowerCase();
    }

    function buildUniqueSongTitle(baseTitle) {
      const base = String(baseTitle || '').trim() || 'Untitled';
      const used = new Set(songs.map(s => normalizeSongTitleKeyForInsert(s && s.title)));
      if (!used.has(normalizeSongTitleKeyForInsert(base))) return base;
      let n = 2;
      while (n < 1000) {
        const candidate = `${base} (${n})`;
        if (!used.has(normalizeSongTitleKeyForInsert(candidate))) return candidate;
        n += 1;
      }
      return `${base} (${Date.now()})`;
    }

    function addAutoLyricsResultToSongs(entry, opts = {}) {
      if (!entry || !entry.lyrics) return null;
      const openEditor = opts.openEditor !== false;
      const closeModalAfter = !!opts.closeModal;
      const title = buildUniqueSongTitle(entry.title || 'Untitled');
      const content = String(entry.lyrics || '').trim();
      const newSong = {
        id: createId('song', title),
        title,
        content,
        text: content,
        translatedLyrics: '',
        translationLanguage: getSongBilingualSettings().targetLanguage,
        translationStatus: 'idle',
        translationLocked: false,
        translatedAt: 0,
        translationHash: computeTranslationHash(content, getSongBilingualSettings().targetLanguage),
        searchableText: normalizeSearchText(`${title}\n${content}`),
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      songs.push(newSong);
      idbPut(STORE_SONGS, buildSongRecord(newSong, { isNew: true })).catch(() => {});
      maybeTranslateImportedSong(newSong);
      saveState();
      saveToStorageDebounced();
      if (openEditor) {
        setSidebarTab('songs');
        const searchInput = document.getElementById('song-search');
        if (searchInput) searchInput.value = '';
        setSearchValueForTab('songs', '');
        selectItem(songs.length - 1);
        setEditorMode('text');
        document.getElementById('lyric-editor')?.focus();
        requestAnimationFrame(() => {
          focusActiveSongInSidebar();
        });
      } else {
        renderSongs();
      }
      if (closeModalAfter) closeModal('autoLyricsModal');
      showToast(openEditor ? t('auto_lyrics_added_and_opened') : t('auto_lyrics_added_to_songs'));
      return newSong;
    }

    function openAutoLyricsResultContextMenu(entry, x, y) {
      const menu = document.getElementById('auto-lyrics-context-menu');
      if (!menu || !entry) return;
      autoLyricsContextEntry = entry;
      menu.innerHTML = '';
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'sl-ctx-item';
      addBtn.style.cssText = 'display:block;width:100%;text-align:left;background:transparent;border:none;color:var(--text);padding:8px 10px;border-radius:6px;cursor:pointer;';
      addBtn.textContent = t('auto_lyrics_add_to_songs');
      addBtn.onclick = () => {
        if (autoLyricsContextEntry) addAutoLyricsResultToSongs(autoLyricsContextEntry, { openEditor: false, closeModal: false });
        closeAutoLyricsContextMenu();
      };
      menu.appendChild(addBtn);
      menu.style.display = 'block';
      const rect = menu.getBoundingClientRect();
      const maxX = window.innerWidth - rect.width - 8;
      const maxY = window.innerHeight - rect.height - 8;
      menu.style.left = `${Math.max(4, Math.min(x, maxX))}px`;
      menu.style.top = `${Math.max(4, Math.min(y, maxY))}px`;
    }

    function renderAutoLyricsResults() {
      const host = document.getElementById('auto-lyrics-results');
      if (!host) return;
      host.innerHTML = '';
      if (!autoLyricsResults.length) {
        host.innerHTML = `<div style="font-size:12px;color:var(--text-secondary);padding:10px">${esc(t('auto_lyrics_no_results_yet'))}</div>`;
        requestAnimationFrame(() => {
          positionAutoLyricsModal();
        });
        return;
      }
      const frag = document.createDocumentFragment();
      autoLyricsResults.forEach((entry) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.style.cssText = 'display:block;width:100%;text-align:left;background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:8px;padding:8px 10px;margin:0 0 8px;color:var(--text);cursor:pointer;';
        const meta = `${entry.artist || 'Unknown artist'}${entry.album ? ' • ' + entry.album : ''}${entry.source ? ' • ' + entry.source : ''}`;
        row.innerHTML = `<div style="font-size:12px;font-weight:700">${esc(entry.title)}</div><div style="font-size:11px;color:var(--text-secondary)">${esc(meta)}</div>`;
        row.onclick = () => {
          addAutoLyricsResultToSongs(entry, { openEditor: true, closeModal: false });
        };
        row.oncontextmenu = (e) => {
          e.preventDefault();
          e.stopPropagation();
          openAutoLyricsResultContextMenu(entry, e.clientX, e.clientY);
        };
        row.onmouseenter = (e) => showAutoLyricsPreview(entry, e.clientX, e.clientY);
        row.onmousemove = (e) => showAutoLyricsPreview(entry, e.clientX, e.clientY);
        row.onmouseleave = () => hideAutoLyricsPreview();
        frag.appendChild(row);
      });
      host.appendChild(frag);
      requestAnimationFrame(() => {
        positionAutoLyricsModal();
      });
    }

    function resetAutoLyricsState(opts = {}) {
      bindAutoLyricsGlobalHandlers();
      const keepInputs = !!opts.keepInputs;
      autoLyricsResults = [];
      setAutoLyricsLookupBusy(false);
      updateAutoLyricsStatus(t('auto_lyrics_prompt'), 'muted');
      closeAutoLyricsContextMenu();
      hideAutoLyricsPreview();
      renderAutoLyricsResults();
      if (!keepInputs) {
        const title = document.getElementById('auto-lyrics-title');
        const artist = document.getElementById('auto-lyrics-artist');
        if (title) title.value = '';
        if (artist) artist.value = '';
      }
      updateAutoLyricsInputClearButtons();
    }

    async function searchAutoLyrics() {
      if (autoLyricsLookupBusy) return;
      const title = (document.getElementById('auto-lyrics-title')?.value || '').trim();
      const artist = (document.getElementById('auto-lyrics-artist')?.value || '').trim();
      if (!title && !artist) {
        updateAutoLyricsStatus(t('auto_lyrics_enter_title_or_artist_first'), 'error');
        showToast(t('auto_lyrics_enter_title_or_artist_first'));
        return;
      }
      setAutoLyricsLookupBusy(true);
      updateAutoLyricsStatus(t('common_searching'), 'muted');
      closeAutoLyricsContextMenu();
      hideAutoLyricsPreview();
      try {
        const results = await searchLyricsCatalog(title, artist);
        autoLyricsResults = Array.isArray(results) ? results.slice(0, 40) : [];
        renderAutoLyricsResults();
        if (!autoLyricsResults.length) {
          updateAutoLyricsStatus(t('auto_lyrics_no_results_found'), 'error');
          showToast(t('auto_lyrics_no_results_found'));
          return;
        }
        updateAutoLyricsStatus(t('auto_lyrics_found_results_click_add').replace('{count}', String(autoLyricsResults.length)), 'success');
      } catch (e) {
        console.error('Auto lyrics search failed', e);
        autoLyricsResults = [];
        renderAutoLyricsResults();
        updateAutoLyricsStatus(t('common_search_failed'), 'error');
        showToast(t('auto_lyrics_search_failed'));
      } finally {
        setAutoLyricsLookupBusy(false);
      }
    }
    
    function updateSidebarToggleTooltip() {
      const s = document.getElementById('sidebar');
      if (!s) return;
      if (isSidebarDockedLayoutActive()) {
        const title = s.classList.contains('sidebar-open') ? 'close sidebar' : 'open sidebar';
        const topBtn = document.getElementById('sidebar-toggle-btn');
        const leftBtn = document.getElementById('ab-sidebar-toggle');
        const footerBtn = document.getElementById('footer-sidebar-btn');
        if (topBtn) topBtn.title = title;
        if (leftBtn) leftBtn.title = title;
        if (footerBtn) footerBtn.title = title;
        return;
      }
      const isOpen = s.classList.contains('sidebar-open');
      const title = isOpen ? 'close sidebar' : 'open sidebar';
      const topBtn = document.getElementById('sidebar-toggle-btn');
      const leftBtn = document.getElementById('ab-sidebar-toggle');
      const footerBtn = document.getElementById('footer-sidebar-btn');
      if (topBtn) topBtn.title = title;
      if (leftBtn) leftBtn.title = title;
      if (footerBtn) footerBtn.title = title;
    }

    function normalizeSidebarLayout(layout) {
      return layout === 'layout2' ? 'layout2' : 'layout1';
    }

    function normalizeWorkspaceLayoutMode(mode) {
      return mode === 'focused' ? 'focused' : 'classic';
    }

    function isFocusedWorkspaceMode() {
      return normalizeWorkspaceLayoutMode(workspaceLayoutMode) === 'focused';
    }

    function renderFocusedMainPanel() {
      const panel = document.getElementById('focused-main-panel');
      if (!panel) return;
      if (!isFocusedWorkspaceMode() || sidebarTab !== 'schedule') {
        panel.innerHTML = '';
        panel.setAttribute('aria-hidden', 'true');
        return;
      }
      panel.setAttribute('aria-hidden', 'false');
      const activeScheduleIndex = (sidebarTab === 'schedule' && buttonContextTab === 'schedule') ? currentIndex : -1;
      const entries = Array.isArray(schedule) ? schedule : [];
      panel.innerHTML = `
        <div class="focused-main-shell">
          <div class="focused-main-header">
            <div class="focused-main-title">Setlist Workspace</div>
            <div class="focused-main-subtitle">${entries.length} item${entries.length === 1 ? '' : 's'}</div>
          </div>
          <div class="focused-main-list" id="focused-setlist-list" role="list"></div>
        </div>
      `;
      const list = panel.querySelector('.focused-main-list');
      if (!list) return;
      /* The same rows the sidebar's Setlist tab draws, so a queued song and a
         queued verse read the same on both surfaces. */
      if (!entries.length) {
        list.appendChild(buildSetlistEmptyState());
      } else {
        entries.forEach((entry, idx) => {
          list.appendChild(buildSetlistRow(entry, idx, {
            active: idx === activeScheduleIndex,
            total: entries.length
          }));
        });
      }
      bindSetlistReorder(list);
      bindSetlistDropIndicator(list);
      /* A verse dragged out of the Bible list lands where it is dropped here. */
      if (typeof bindBibleVerseDropTarget === 'function') {
        bindBibleVerseDropTarget(list, (event) => (
          typeof scheduleDropIndexFrom === 'function'
            ? scheduleDropIndexFrom(event, '.setlist-row')
            : null
        ));
      }
    }

    function refreshWorkspaceLayoutUi() {
      const mode = normalizeWorkspaceLayoutMode(workspaceLayoutMode);
      const body = document.body;
      if (body) {
        body.classList.toggle('workspace-layout-focused', mode === 'focused');
        body.dataset.workspaceLayoutMode = mode;
        body.dataset.sidebarTab = sidebarTab || 'bible';
      }
      const editorContainer = document.getElementById('editor-container');
      const focusedPanel = document.getElementById('focused-main-panel');
      const isScheduleFocused = mode === 'focused' && sidebarTab === 'schedule';
      if (editorContainer) editorContainer.style.display = isScheduleFocused ? 'none' : 'flex';
      if (focusedPanel) focusedPanel.style.display = isScheduleFocused ? 'flex' : 'none';
      if (mode === 'focused' && sidebarTab !== 'songs' && editorMode !== 'btn') {
        setEditorMode('btn');
      }
      updateFocusedWorkspaceToolbar();
      updateFocusedEditorBanner();
      renderFocusedMainPanel();
    }

    function applyWorkspaceLayoutMode(mode, opts = {}) {
      workspaceLayoutMode = normalizeWorkspaceLayoutMode(mode);
      if (workspaceLayoutMode === 'focused') {
        saveFocusedWorkspaceControlsForTab(sidebarTab);
      }
      const select = document.getElementById('workspace-layout-mode-select');
      if (select && select.value !== workspaceLayoutMode) select.value = workspaceLayoutMode;
      refreshWorkspaceLayoutUi();
      if (opts.persist === false) return;
      saveToStorageDebounced();
    }

    function handleWorkspaceLayoutModeChange() {
      const select = document.getElementById('workspace-layout-mode-select');
      applyWorkspaceLayoutMode(select ? select.value : 'classic', { persist: true });
    }

    function updateFocusedWorkspaceToolbar() {
      const addBtn = document.querySelector('.header-toolbar > .add-btn');
      const modeSwitch = document.querySelector('.toolbar-mode-switch');
      const importBtn = document.getElementById('btn-import');
      const bibleToolWrap = document.querySelector('.bible-tool-wrap');
      const annotateWrap = document.querySelector('.annotate-wrap');
      const presetBtn = document.getElementById('btn-preset');
      const focused = isFocusedWorkspaceMode();
      const isSongsTab = sidebarTab === 'songs';
      const isBibleTab = sidebarTab === 'bible';
      const isScheduleTab = sidebarTab === 'schedule';
      const isMediaTab = sidebarTab === 'media';

      // The "+" creates a song on Songs and opens the media file picker on Media.
      if (addBtn) {
        addBtn.style.display = (!focused || isSongsTab || isMediaTab) ? '' : 'none';
        addBtn.title = isMediaTab ? 'Add media' : 'Create New Song';
      }
      if (modeSwitch) modeSwitch.style.display = (!focused || !isScheduleTab) ? '' : 'none';
      if (importBtn) importBtn.style.display = (isMediaTab || !focused || isSongsTab) ? '' : 'none';
      if (bibleToolWrap) bibleToolWrap.style.display = (!focused || isBibleTab) ? '' : 'none';
      if (annotateWrap) annotateWrap.style.display = (!focused || isSongsTab || isBibleTab) ? '' : 'none';
      if (presetBtn) presetBtn.style.display = (!focused || !isScheduleTab) ? '' : 'none';
    }

    // Which language the text page is editing. The editor binds to the field the
    // view owns: content for Primary, translatedLyrics for Translated.
    let songEditorView = 'primary';

    function isSongEditorTranslatedView() {
      return songEditorView === 'translated' && sidebarTab === 'songs' && !!currentItem && !getIsBibleItem(currentItem);
    }

    function syncSongEditorValue() {
      const editor = document.getElementById('lyric-editor');
      if (!editor) return;
      if (!currentItem) {
        editor.value = '';
        return;
      }
      if (getIsBibleItem(currentItem)) {
        editor.value = currentItem.content || '';
        return;
      }
      normalizeSongTranslationState(currentItem);
      editor.value = isSongEditorTranslatedView()
        ? (currentItem.translatedLyrics || '')
        : (currentItem.content || '');
    }

    function updateSongEditorViewSwitch() {
      const sw = document.getElementById('song-editor-view-switch');
      if (!sw) return;
      // The switch picks which language the text page edits, so it is only there
      // while the text page is: on the button page it would be a dead control.
      const isSong = sidebarTab === 'songs' && !!currentItem && !getIsBibleItem(currentItem) && editorMode === 'text';
      sw.hidden = !isSong;
      sw.querySelectorAll('[data-song-view]').forEach((btn) => {
        const on = btn.dataset.songView === songEditorView;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
        btn.tabIndex = on ? 0 : -1;
      });
    }

    // The editor saves on every keystroke, so the field already holds what was
    // typed; only a value that differs needs writing. Taking it before the swap
    // records which language it belonged to, so it can never land in the other.
    function takePendingEditorText() {
      if (!currentItem || getIsBibleItem(currentItem)) return null;
      const editor = document.getElementById('lyric-editor');
      if (!editor) return null;
      const text = editor.value;
      const field = songEditorView === 'translated'
        ? String(currentItem.translatedLyrics || '')
        : String(currentItem.content || '');
      return text === field ? null : { view: songEditorView, text };
    }

    // Writes the field now — cheap, and the guarantee that nothing typed is
    // lost — and leaves the whole-state snapshot, which deep-clones every Bible
    // and costs most of a second, off the click path.
    function commitPendingEditorText(pending) {
      if (!pending || !currentItem || getIsBibleItem(currentItem)) return;
      const song = currentItem;
      if (pending.view === 'translated') {
        normalizeSongTranslationState(song);
        song.translatedLyrics = pending.text;
        song.translationLanguage = getSongBilingualSettings().targetLanguage;
        song.translationHash = computeTranslationHash(song.content || song.text || '', song.translationLanguage);
        song.translationStatus = pending.text.trim() ? 'ready' : 'idle';
        song.translatedAt = pending.text.trim() ? Date.now() : 0;
      } else {
        song.content = pending.text;
        song.text = pending.text;
        song.updatedAt = Date.now();
        song.searchableText = normalizeSearchText(`${song.title || ''}\n${pending.text}`);
        markSongTranslationStale(song);
      }
      scheduleSongPersist(song);
      scheduleStateSnapshot();
    }

    let stateSnapshotTimer = 0;
    function scheduleStateSnapshot() {
      if (stateSnapshotTimer) return;
      stateSnapshotTimer = setTimeout(() => {
        stateSnapshotTimer = 0;
        saveState();
        saveToStorageDebounced();
      }, 200);
    }

    function setSongEditorView(view) {
      const next = view === 'translated' ? 'translated' : 'primary';
      if (next === songEditorView) return;
      // Paint first: the swap is a handful of DOM writes, and everything that
      // used to sit in front of it is either already saved or deferred.
      const pending = takePendingEditorText();
      songEditorView = next;
      syncSongEditorValue();
      updateSongEditorViewSwitch();
      refreshSongTranslationActions(currentItem);
      updateFocusedEditorBanner();
      commitPendingEditorText(pending);
    }

    function setupSongEditorViewSwitch() {
      const sw = document.getElementById('song-editor-view-switch');
      if (!sw || sw.dataset.bound === '1') return;
      sw.dataset.bound = '1';
      sw.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const items = [...sw.querySelectorAll('[data-song-view]')];
        const i = items.indexOf(document.activeElement);
        if (i < 0) return;
        let next = -1;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % items.length;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = items.length - 1;
        if (next < 0) return;
        e.preventDefault();
        e.stopPropagation();
        const btn = items[next];
        btn.focus();
        btn.click();
      });
    }

    let sectionNavItems = [];
    let sectionNavOverflowOpen = false;

    function getSectionOverflowPopover() {
      let pop = document.getElementById('focused-section-overflow-popover');
      if (!pop) {
        pop = document.createElement('div');
        pop.id = 'focused-section-overflow-popover';
        pop.className = 'focused-section-overflow-popover';
        pop.setAttribute('role', 'menu');
        pop.setAttribute('aria-hidden', 'true');
        document.body.appendChild(pop);
      }
      return pop;
    }

    function closeSectionOverflowPopover() {
      sectionNavOverflowOpen = false;
      const pop = document.getElementById('focused-section-overflow-popover');
      if (pop) {
        pop.classList.remove('open');
        pop.setAttribute('aria-hidden', 'true');
        pop.innerHTML = '';
      }
      const more = document.querySelector('#focused-editor-section-nav .focused-section-more');
      if (more) more.setAttribute('aria-expanded', 'false');
    }

    function positionSectionOverflowPopover() {
      const pop = document.getElementById('focused-section-overflow-popover');
      const more = document.querySelector('#focused-editor-section-nav .focused-section-more');
      if (!pop || !more) return;
      const rect = more.getBoundingClientRect();
      const margin = 8;
      const width = pop.offsetWidth || 280;
      const height = pop.offsetHeight || 120;
      let left = rect.left;
      if (left + width > window.innerWidth - margin) left = window.innerWidth - margin - width;
      left = Math.max(margin, left);
      let top = rect.bottom + 6;
      if (top + height > window.innerHeight - margin) top = Math.max(margin, rect.top - height - 6);
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    }

    function renderSectionOverflowPopover(items) {
      const pop = getSectionOverflowPopover();
      pop.innerHTML = '';
      items.forEach((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'focused-section-chip focused-section-overflow-chip';
        btn.dataset.sectionTag = String(item.tag || '');
        btn.dataset.sectionIndex = String(Number.isFinite(Number(item.index)) ? Number(item.index) : 0);
        btn.textContent = String(item.label || 'Section');
        btn.addEventListener('click', () => {
          closeSectionOverflowPopover();
          jumpToFocusedSongSection(item.tag, item.index);
        });
        pop.appendChild(btn);
      });
    }

    function toggleSectionOverflowPopover() {
      const more = document.querySelector('#focused-editor-section-nav .focused-section-more');
      if (!more) return;
      if (sectionNavOverflowOpen) {
        closeSectionOverflowPopover();
        return;
      }
      const hiddenItems = sectionNavItems.filter((item) => item.hidden);
      if (!hiddenItems.length) return;
      renderSectionOverflowPopover(hiddenItems);
      const pop = getSectionOverflowPopover();
      sectionNavOverflowOpen = true;
      pop.classList.add('open');
      pop.setAttribute('aria-hidden', 'false');
      more.setAttribute('aria-expanded', 'true');
      positionSectionOverflowPopover();
      const activeTag = document.querySelector('#focused-editor-section-nav .focused-section-chip.active:not(.focused-section-more)')?.dataset.sectionTag || '';
      if (activeTag) setActiveSectionChip(activeTag);
    }

    function syncSectionOverflowActive() {
      const nav = document.getElementById('focused-editor-section-nav');
      const more = nav?.querySelector('.focused-section-more');
      if (!more) return;
      const hiddenActive = Array.from(nav.querySelectorAll('.focused-section-chip:not(.focused-section-more)'))
        .some((chip) => chip.hidden && chip.classList.contains('active'));
      more.classList.toggle('active', hiddenActive);
    }

    function layoutSectionNav() {
      const nav = document.getElementById('focused-editor-section-nav');
      if (!nav) return;
      const chips = Array.from(nav.querySelectorAll('.focused-section-chip:not(.focused-section-more)'));
      const existingMore = nav.querySelector('.focused-section-more');
      if (existingMore) existingMore.remove();
      chips.forEach((chip) => {
        chip.hidden = false;
        chip.classList.remove('is-overflow-hidden');
      });
      sectionNavItems.forEach((item) => { item.hidden = false; });
      if (!chips.length) return;
      const chipHeight = chips[0].getBoundingClientRect().height;
      const gap = parseFloat(getComputedStyle(nav).rowGap) || 6;
      const rowStep = chipHeight + gap;
      if (!chipHeight || !rowStep) return;
      const rowOf = (el) => {
        const first = chips.find((chip) => !chip.hidden);
        if (!first) return 0;
        return Math.round((el.getBoundingClientRect().top - first.getBoundingClientRect().top) / rowStep);
      };
      const maxRow = chips.reduce((max, chip) => Math.max(max, rowOf(chip)), 0);
      if (maxRow <= 1) return;
      getSectionOverflowPopover();
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'focused-section-chip focused-section-more';
      more.setAttribute('aria-haspopup', 'true');
      more.setAttribute('aria-expanded', 'false');
      more.setAttribute('aria-controls', 'focused-section-overflow-popover');
      more.addEventListener('click', (event) => {
        event.stopPropagation();
        toggleSectionOverflowPopover();
      });
      nav.appendChild(more);
      let visible = chips.length;
      const applyVisible = () => {
        const hiddenCount = chips.length - visible;
        more.textContent = `+${hiddenCount}`;
        more.setAttribute('aria-label', `Show ${hiddenCount} more section${hiddenCount === 1 ? '' : 's'}`);
        chips.forEach((chip, index) => {
          const hide = index >= visible;
          chip.hidden = hide;
          chip.classList.toggle('is-overflow-hidden', hide);
        });
        sectionNavItems.forEach((item, index) => { item.hidden = index >= visible; });
      };
      applyVisible();
      while (visible > 0 && rowOf(more) > 1) {
        visible -= 1;
        applyVisible();
      }
      syncSectionOverflowActive();
    }

    function updateFocusedEditorBanner() {
      const titleEl = document.getElementById('focused-editor-banner-title');
      const subtitleEl = document.getElementById('focused-editor-banner-subtitle');
      const sectionNavEl = document.getElementById('focused-editor-section-nav');
      if (!titleEl || !subtitleEl || !sectionNavEl) return;
      updateSongEditorViewSwitch();
      subtitleEl.classList.toggle('is-pickable', isFocusedWorkspaceMode() && sidebarTab === 'bible');
      const manageBtn = document.getElementById('focused-bible-manage-btn');
      if (manageBtn) manageBtn.hidden = !(isFocusedWorkspaceMode() && sidebarTab === 'bible');
      const renderSectionNav = (items = []) => {
        const list = Array.isArray(items) ? items : [];
        closeSectionOverflowPopover();
        sectionNavItems = list.map((item) => ({ ...item, hidden: false }));
        if (!list.length) {
          sectionNavEl.innerHTML = '';
          sectionNavEl.classList.remove('has-items');
          return;
        }
        sectionNavEl.innerHTML = list.map((item) => {
          const safeLabel = esc(String(item.label || 'Section'));
          const safeTag = esc(String(item.tag || ''));
          const index = Number.isFinite(Number(item.index)) ? Number(item.index) : 0;
          return `<button type="button" class="focused-section-chip" data-section-tag="${safeTag}" data-section-index="${index}" onclick="jumpToFocusedSongSection(this.dataset.sectionTag, this.dataset.sectionIndex)">${safeLabel}</button>`;
        }).join('');
        sectionNavEl.classList.add('has-items');
        layoutSectionNav();
      };
      if (!isFocusedWorkspaceMode()) {
        titleEl.textContent = 'Workspace';
        subtitleEl.textContent = '';
        renderSectionNav([]);
        return;
      }
      if (sidebarTab === 'songs') {
        titleEl.textContent = 'Songs Workspace';
        subtitleEl.textContent = currentItem && !getIsBibleItem(currentItem)
          ? (currentItem.title || 'Untitled song')
          : 'No songs yet — press + to create one';
        if (currentItem && !getIsBibleItem(currentItem)) {
          // The chips follow the text the editor is showing, so a translated
          // song gets its own sections rather than the primary song's.
          const pages = getPagesFromItem(getSongSectionNavSource(), false);
          const seen = new Set();
          const sectionItems = [];
          pages.forEach((page, index) => {
            const tag = String(page?.tag || '').trim();
            // One chip per section, numbered ones included: Verse 1, Verse 2 and
            // Verse 3 used to collapse into a single "Verse" that only ever
            // reached the first.
            if (!tag || tag.toLowerCase() === 'lyrics' || seen.has(tag)) return;
            seen.add(tag);
            sectionItems.push({ label: tag, tag, index });
          });
          renderSectionNav(sectionItems);
        } else {
          renderSectionNav([]);
        }
        return;
      }
      if (sidebarTab === 'bible') {
        titleEl.textContent = 'Bible Workspace';
        subtitleEl.textContent = currentItem && getIsBibleItem(currentItem)
          ? `${currentItem.title || 'Bible'}${currentItem.version ? ` • ${formatBibleVersionLabel(currentItem.version)}` : ''}`
          : 'Select a Bible chapter or search a reference';
        renderSectionNav([]);
        return;
      }
      if (sidebarTab === 'schedule') {
        titleEl.textContent = 'Setlist Workspace';
        subtitleEl.textContent = `${Array.isArray(schedule) ? schedule.length : 0} item${Array.isArray(schedule) && schedule.length === 1 ? '' : 's'}`;
        renderSectionNav([]);
        return;
      }
      titleEl.textContent = 'Workspace';
      subtitleEl.textContent = '';
      renderSectionNav([]);
    }

    function getSongSectionNavSource() {
      if (!currentItem || getIsBibleItem(currentItem)) return currentItem;
      if (!isSongEditorTranslatedView()) return currentItem;
      const translated = String(currentItem.translatedLyrics || '');
      return { ...currentItem, content: translated, text: translated };
    }

    function setActiveSectionChip(tag) {
      const nav = document.getElementById('focused-editor-section-nav');
      if (!nav) return;
      const target = String(tag || '').trim();
      const mark = (root) => {
        root.querySelectorAll('.focused-section-chip').forEach((chip) => {
          if (chip.classList.contains('focused-section-more')) return;
          const on = !!target && chip.dataset.sectionTag === target;
          chip.classList.toggle('active', on);
          if (on) chip.setAttribute('aria-current', 'true');
          else chip.removeAttribute('aria-current');
        });
      };
      mark(nav);
      const pop = document.getElementById('focused-section-overflow-popover');
      if (pop) mark(pop);
      syncSectionOverflowActive();
    }

    // The chips are a section jump. On the button page they scroll the list; on
    // the text page — where the list is hidden and the old jump did nothing —
    // they move the caret to that section's first line, which scrolls the
    // editor to it.
    function jumpToFocusedSongSection(tag, pageIndex) {
      if (sidebarTab !== 'songs' || !currentItem || getIsBibleItem(currentItem)) return;
      const targetTag = String(tag || '').trim();
      if (!targetTag) return;
      setActiveSectionChip(targetTag);
      if (editorMode === 'text') {
        scrollEditorToSongSection(pageIndex);
        return;
      }
      const container = document.getElementById('lyric-buttons');
      if (!container) return;
      const blocks = Array.from(container.querySelectorAll('.section-block'));
      const block = blocks.find((el) => {
        const label = el.querySelector('.section-label');
        return String(label?.textContent || '').trim() === targetTag;
      });
      if (!block) return;
      block.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }

    function scrollEditorToSongSection(pageIndex) {
      const editor = document.getElementById('lyric-editor');
      if (!editor) return;
      const pages = getPagesFromItem(getSongSectionNavSource(), false);
      const page = pages[Number(pageIndex)] || null;
      const firstLine = page ? String(page.raw || '').split('\n')[0].trim() : '';
      if (!firstLine) return;
      const offset = String(editor.value || '').indexOf(firstLine);
      if (offset < 0) return;
      editor.focus();
      editor.setSelectionRange(offset, offset);
      // Focusing the caret already scrolls it into view; the extra line of
      // headroom keeps the section label above it visible.
      const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || 20;
      const line = String(editor.value).slice(0, offset).split('\n').length - 1;
      editor.scrollTop = Math.max(0, line * lineHeight - lineHeight * 2);
    }

    // The active chip follows the list as it scrolls, so it always names the
    // section at the top of the page.
    function syncActiveSectionChipFromScroll() {
      if (editorMode !== 'btn' || sidebarTab !== 'songs') return;
      const container = document.getElementById('lyric-buttons');
      if (!container) return;
      const blocks = Array.from(container.querySelectorAll('.section-block'));
      if (!blocks.length) return;
      const top = container.getBoundingClientRect().top;
      let current = blocks[0];
      for (const block of blocks) {
        if (block.getBoundingClientRect().top - top <= 2) current = block;
        else break;
      }
      const label = current.querySelector('.section-label');
      setActiveSectionChip(label ? label.textContent : '');
    }

    function setupSongSectionNav() {
      const container = document.getElementById('lyric-buttons');
      if (container && container.dataset.sectionNavBound !== '1') {
        container.dataset.sectionNavBound = '1';
        container.addEventListener('scroll', syncActiveSectionChipFromScroll, { passive: true });
      }
      const nav = document.getElementById('focused-editor-section-nav');
      if (nav && nav.dataset.sectionOverflowBound !== '1') {
        nav.dataset.sectionOverflowBound = '1';
        if (typeof ResizeObserver === 'function') {
          let lastWidth = nav.clientWidth;
          const ro = new ResizeObserver(() => {
            const width = nav.clientWidth;
            if (width === lastWidth) return;
            lastWidth = width;
            closeSectionOverflowPopover();
            layoutSectionNav();
          });
          ro.observe(nav);
        }
        window.addEventListener('resize', () => {
          closeSectionOverflowPopover();
          layoutSectionNav();
        });
      }
      if (!window.__sectionOverflowDismissBound) {
        window.__sectionOverflowDismissBound = true;
        document.addEventListener('click', (event) => {
          if (!sectionNavOverflowOpen) return;
          const pop = document.getElementById('focused-section-overflow-popover');
          const more = document.querySelector('#focused-editor-section-nav .focused-section-more');
          if (pop && pop.contains(event.target)) return;
          if (more && more.contains(event.target)) return;
          closeSectionOverflowPopover();
        });
        document.addEventListener('keydown', (event) => {
          if (event.key === 'Escape' && sectionNavOverflowOpen) closeSectionOverflowPopover();
        });
      }
    }

    function shouldUseDockedSidebarLayout() {
      if (sidebarLayoutMode !== 'layout2') return false;
      const sidebar = document.getElementById('sidebar');
      const host = document.getElementById('left-workspace');
      if (!sidebar || !host) return false;
      const hostWidth = host.clientWidth || host.offsetWidth || 0;
      if (!hostWidth) return false;
      const savedWidth = parseFloat(sidebar.style.width || '');
      const cssWidth = parseFloat(getComputedStyle(sidebar).width || '');
      const sidebarWidth = Math.max(150, Number.isFinite(savedWidth) ? savedWidth : 0, Number.isFinite(cssWidth) ? cssWidth : 200);
      const mainMinWidth = 300;
      const spacer = 10;
      return hostWidth >= (sidebarWidth + mainMinWidth + spacer);
    }

    function isSidebarDockedLayoutActive() {
      return document.body.classList.contains('sidebar-layout-docked-active');
    }

    function syncSidebarLayoutModeForViewport() {
      const shouldDock = shouldUseDockedSidebarLayout();
      document.body.classList.toggle('sidebar-layout-docked-active', shouldDock);
      if (sidebarLayoutMode !== 'layout2') return;
      const sidebar = document.getElementById('sidebar');
      if (shouldDock) {
        if (sidebar) {
          let shouldOpen = false;
          try {
            const savedOpen = localStorage.getItem('sidebarOpen');
            if (savedOpen === '1') shouldOpen = true;
          } catch (_) {}
          sidebar.classList.toggle('sidebar-open', shouldOpen);
          sidebar.style.left = '';
          sidebar.style.top = '';
          sidebar.style.height = '';
          sidebar.style.maxWidth = '';
          try {
            const saved = localStorage.getItem('sidebarWidth');
            if (saved) {
              sidebar.style.width = saved;
              sidebar.style.minWidth = saved;
            }
          } catch (_) {}
        }
      } else {
        setSidebarPopupOpen(false);
      }
      updateSidebarToggleTooltip();
      positionSidebarQuickActions();
    }

    function applySidebarLayoutMode(layout, opts = {}) {
      const persist = opts.persist !== false;
      sidebarLayoutMode = normalizeSidebarLayout(layout);
      const select = document.getElementById('sidebar-layout-select');
      if (select && select.value !== sidebarLayoutMode) select.value = sidebarLayoutMode;
      syncSidebarLayoutModeForViewport();
      if (persist) {
        saveState();
        saveToStorageDebounced();
      }
    }

    function handleSidebarLayoutChange() {
      const select = document.getElementById('sidebar-layout-select');
      applySidebarLayoutMode(select ? select.value : 'layout2', { persist: true });
    }

    function positionSidebarPopup() {
      const sidebar = document.getElementById('sidebar');
      const host = document.getElementById('left-workspace');
      const activityBar = document.getElementById('activity-bar');
      const topbar = document.querySelector('.header-toolbar') || document.getElementById('app-topbar');
      if (!sidebar) return;
      if (isSidebarDockedLayoutActive()) {
        sidebar.style.left = '';
        sidebar.style.top = '';
        sidebar.style.height = '';
        sidebar.style.maxWidth = '';
        positionSidebarQuickActions();
        return;
      }
      const isMobile = window.matchMedia('(max-width: 768px)').matches;
      if (isMobile) {
        sidebar.style.left = '';
        sidebar.style.top = '';
        sidebar.style.height = '';
        sidebar.style.width = '';
        positionSidebarQuickActions();
        return;
      }

      const activityRect = activityBar ? activityBar.getBoundingClientRect() : null;
      const hostRect = host ? host.getBoundingClientRect() : null;
      const headerRect = topbar ? topbar.getBoundingClientRect() : null;

      // always place the popup below the app header; activity bar normally
      // starts immediately under the header but in some edge cases (tiny
      // panels, scroll, obs-isolated mode) the computed top may collapse to 0
      // which would push the sidebar up into the title bar. using the header
      // bottom keeps it pinned correctly.
      const top = headerRect
        ? headerRect.bottom
        : (activityRect ? activityRect.top : (hostRect ? hostRect.top : 0));

      // width offset is controlled by activity bar width – use its right edge if
      // available, otherwise fall back to the workspace left.
      const left = activityRect
        ? activityRect.right
        : (hostRect ? hostRect.left : 0);

      // height should extend to the bottom of the window from the top offset.
      const height = Math.max(1, window.innerHeight - top);

      sidebar.style.left = Math.round(left) + 'px';
      sidebar.style.top = Math.round(top) + 'px';
      sidebar.style.height = Math.round(height) + 'px';
      sidebar.style.width = '200px';
      sidebar.style.minWidth = '200px';
      sidebar.style.maxWidth = '200px';
      positionSidebarQuickActions();
    }

    function setSidebarPopupOpen(open) {
      const sidebar = document.getElementById('sidebar');
      const backdrop = document.getElementById('sidebar-popup-backdrop');
      if (!sidebar) return;
      if (isSidebarDockedLayoutActive()) {
        const shouldOpen = !!open;
        sidebar.classList.toggle('sidebar-open', shouldOpen);
        if (backdrop) backdrop.classList.remove('open');
        try { localStorage.setItem('sidebarOpen', shouldOpen ? '1' : '0'); } catch (e) {}
        updateSidebarToggleTooltip();
        positionSidebarQuickActions();
        return;
      }
      const shouldOpen = !!open;
      positionSidebarPopup();
      sidebar.classList.toggle('sidebar-open', shouldOpen);
      if (backdrop) backdrop.classList.remove('open');
      try { localStorage.setItem('sidebarOpen', shouldOpen ? '1' : '0'); } catch (e) {}
      updateSidebarToggleTooltip();
      positionSidebarQuickActions();
    }

    function closeSidebarPopup() {
      setSidebarPopupOpen(false);
    }

    function toggleSidebar() {
      const s = document.getElementById('sidebar');
      if (!s) return;
      if (isSidebarDockedLayoutActive()) {
        setSidebarPopupOpen(!s.classList.contains('sidebar-open'));
        return;
      }
      setSidebarPopupOpen(!s.classList.contains('sidebar-open'));
    }

    function positionFooterPrimaryTabs() {
      const footer = document.getElementById('page-nav-bar');
      const primary = footer ? footer.querySelector('.page-nav-primary') : null;
      const toolsLeft = footer ? footer.querySelector('.page-nav-tool-left') : null;
      const sidebarBtn = document.getElementById('footer-sidebar-btn');
      const main = document.getElementById('main');
      if (!footer || !primary || !main) return;
      const footerRect = footer.getBoundingClientRect();
      const mainRect = main.getBoundingClientRect();
      if (!footerRect.width || !mainRect.width) return;
      const centerX = mainRect.left + (mainRect.width / 2) - footerRect.left;
      primary.style.left = `${Math.round(centerX)}px`;
      if (!toolsLeft) return;
      const primaryWidth = primary.offsetWidth || 0;
      const toolsWidth = toolsLeft.offsetWidth || 0;
      const sidebarRight = sidebarBtn
        ? (sidebarBtn.getBoundingClientRect().right - footerRect.left)
        : 52;
      const gap = 12;
      const leftStart = Math.max(12, Math.round(sidebarRight + gap));
      const primaryLeft = Math.round(centerX - (primaryWidth / 2) - gap);
      /* Quick actions sits beside the dock pill, outside it: close enough to
         read as part of the tabs, far enough to keep its own square. Only a
         bar too narrow to hold both falls back to the sidebar button's edge. */
      const besidePrimary = Math.round(primaryLeft - toolsWidth);
      toolsLeft.style.left = `${Math.max(8, besidePrimary >= leftStart ? besidePrimary : leftStart)}px`;
    }

    window.addEventListener('resize', () => {
      syncSidebarLayoutModeForViewport();
      positionSidebarPopup();
      positionFooterPrimaryTabs();
      positionSidebarQuickActions();
      requestAnimationFrame(syncModeSwitch);
    });

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(syncModeSwitch));
    } else {
      requestAnimationFrame(syncModeSwitch);
    }
    window.addEventListener('scroll', () => {
      positionSidebarPopup();
      positionSidebarQuickActions();
    }, true);
    setupModeBackgroundLinkControl();
    setupWorkspaceFontSizeControl();
    
