    function getActiveBgOpacityValue() {
      return (activeRatio === 'full') ? bgOpacityFull : bgOpacityLT;
    }

    function syncBgOpacitySlider() {
      const fullSlider = document.getElementById('bg-opacity-full');
      const ltSlider = document.getElementById('bg-opacity-lt');
      if (fullSlider) {
        fullSlider.value = bgOpacityFull;
        updateSliderValue(fullSlider, '%');
        updateSliderFill(fullSlider);
      }
      if (ltSlider) {
        ltSlider.value = bgOpacityLT;
        updateSliderValue(ltSlider, '%');
        updateSliderFill(ltSlider);
      }
    }

    function applyLtBgDefaultForTab(tab) {
      if (activeRatio !== '16-9') return false;
      const bgToggle = document.getElementById('bg-toggle');
      if (!bgToggle) return false;
      let desired = !!bgToggle.checked;
      if (tab === 'bible') {
        desired = true;
      } else if (tab === 'songs') {
        desired = !!songBgUserOn;
      }
      if (bgToggle.checked === desired) return false;
      bgToggle.checked = desired;
      return true;
    }

    function getEffectiveContentTab() {
      if (isLive && livePointer && livePointer.kind) {
        return livePointer.kind === 'bible' ? 'bible' : 'songs';
      }
      if (currentItem && getIsBibleItem(currentItem)) return 'bible';
      if (sidebarTab === 'schedule') return 'schedule';
      return sidebarTab === 'bible' ? 'bible' : 'songs';
    }

    function updateBgModeUi() {
      const label = document.getElementById('bg-mode-label');
      const quick = document.getElementById('bg-color-quick');
      const split = document.getElementById('bg-color-split');
      if (label) {
        label.textContent = (bgMode === 'gradient') ? 'GB' : 'BG';
        label.classList.toggle('active', bgMode === 'gradient');
        label.title = (bgMode === 'gradient') ? 'Gradient Background' : 'Background';
      }
      if (quick) quick.style.display = (bgMode === 'gradient') ? 'none' : 'inline-block';
      if (split) split.style.display = (bgMode === 'gradient') ? 'inline-flex' : 'none';
      updateBgModePicker();
    }

    function setBgMode(mode, opts = {}) {
      bgMode = (mode === 'gradient') ? 'gradient' : 'solid';
      const typeSel = document.getElementById('bg-type');
      if (typeSel) {
        if (bgMode === 'gradient' && typeSel.value !== 'gradient') {
          typeSel.value = 'gradient';
          handleBgTypeChange();
        } else if (bgMode === 'solid' && typeSel.value === 'gradient') {
          typeSel.value = 'color';
          handleBgTypeChange();
        }
      }
      updateBgModeUi();
      if (!opts.silent) onAnyControlChange();
    }

    function toggleBgMode(e) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (bgMode !== 'gradient') {
        setBgMode('gradient');
      } else {
        setBgMode('solid');
      }
    }

    function setBgModeFromPicker(mode) {
      const bgToggle = document.getElementById('bg-toggle');
      if (bgToggle && !bgToggle.checked) {
        bgToggle.checked = true;
        if (sidebarTab === 'songs' && activeRatio === '16-9') songBgUserOn = true;
      }
      const typeSel = document.getElementById('bg-type');
      if (typeSel) typeSel.value = (mode === 'gradient') ? 'gradient' : 'color';
      bgMode = (mode === 'gradient') ? 'gradient' : 'solid';
      handleBgTypeChange();
      updateBgModePicker();
      onAnyControlChange();
    }

    function toggleBgOnOff(on) {
      const bgToggle = document.getElementById('bg-toggle');
      if (!bgToggle) return;
      if (on === undefined) on = !bgToggle.checked;
      bgToggle.checked = on;
      if (sidebarTab === 'songs' && activeRatio === '16-9') songBgUserOn = on;
      updateBgModePicker();
      onAnyControlChange();
    }

    function updateBgModePicker() {
      const bgToggle = document.getElementById('bg-toggle');
      const isOn = bgToggle && bgToggle.checked;
      const solidBtn = document.getElementById('bg-mode-solid');
      const gradBtn = document.getElementById('bg-mode-gradient');
      const offBtn = document.getElementById('bg-off-btn');
      if (solidBtn) solidBtn.classList.toggle('active', isOn && bgMode === 'solid');
      if (gradBtn) gradBtn.classList.toggle('active', isOn && bgMode === 'gradient');
      if (offBtn) {
        offBtn.classList.toggle('active', !isOn);
        offBtn.textContent = isOn ? 'OFF' : 'OFF ✓';
      }
    }


    function handleBgTypeChange() {
      const sel = document.getElementById('bg-type');
      if (!sel) return;
      const t = sel.value;
      const gradientSettings = document.getElementById('bg-gradient-settings');
      const transparentHint = document.getElementById('bg-transparent-hint');
      const imageSettings = document.getElementById('bg-image-settings');
      const videoSettings = document.getElementById('bg-video-settings');
      const mediaEffects = document.getElementById('bg-media-effects');
      if (gradientSettings) gradientSettings.style.display = (t === 'gradient') ? 'block' : 'none';
      if (transparentHint) transparentHint.style.display = (t === 'transparent') ? 'block' : 'none';
      if (imageSettings) imageSettings.style.display = (t === 'image') ? 'block' : 'none';
      if (videoSettings) videoSettings.style.display = (t === 'video') ? 'block' : 'none';
      if (mediaEffects) mediaEffects.style.display = (t === 'image' || t === 'video') ? 'block' : 'none';
      bgMode = (t === 'gradient') ? 'gradient' : 'solid';
      if (t === 'image') { handleBgImageSourceChange(); renderBgLibrary('image'); }
      if (t === 'video') { handleBgVideoSourceChange(); renderBgLibrary('video'); }
      updateBgModeUi();
      updateBgTypePicker();
    }

    function setBgTypePicker(type) {
      const sel = document.getElementById('bg-type');
      if (sel) {
        sel.value = type;
        handleBgTypeChange();
        onAnyControlChange();
      }
    }

    function updateBgTypePicker() {
      const sel = document.getElementById('bg-type');
      if (!sel) return;
      const val = sel.value;
      const colorBtn = document.getElementById('bgtype-color');
      const imageBtn = document.getElementById('bgtype-image');
      const videoBtn = document.getElementById('bgtype-video');
      if (colorBtn) colorBtn.classList.toggle('active', val === 'color');
      if (imageBtn) imageBtn.classList.toggle('active', val === 'image');
      if (videoBtn) videoBtn.classList.toggle('active', val === 'video');
    }

    function syncBgGradientColorInputs() {
      const start = document.getElementById('bg-gradient-start');
      const startHex = document.getElementById('bg-gradient-start-hex');
      const end = document.getElementById('bg-gradient-end');
      const endHex = document.getElementById('bg-gradient-end-hex');
      if (start) start.value = bgGradientShadow;
      if (startHex) startHex.value = String(bgGradientShadow || '').toUpperCase();
      if (end) end.value = bgGradientHighlight;
      if (endHex) endHex.value = String(bgGradientHighlight || '').toUpperCase();
      const quickStart = document.getElementById('bg-color-shadow');
      const quickEnd = document.getElementById('bg-color-highlight');
      if (quickStart) quickStart.value = bgGradientShadow;
      if (quickEnd) quickEnd.value = bgGradientHighlight;
    }

    function syncBgGradientFromQuick(which) {
      if (which === 'end') {
        const quickEnd = document.getElementById('bg-color-highlight');
        if (quickEnd) bgGradientHighlight = quickEnd.value;
      } else {
        const quickStart = document.getElementById('bg-color-shadow');
        if (quickStart) bgGradientShadow = quickStart.value;
      }
      syncBgGradientColorInputs();
    }

    function syncBgGradientColorFromPicker(which) {
      const isEnd = which === 'end';
      const picker = document.getElementById(isEnd ? 'bg-gradient-end' : 'bg-gradient-start');
      const hex = document.getElementById(isEnd ? 'bg-gradient-end-hex' : 'bg-gradient-start-hex');
      if (!picker) return;
      if (hex) hex.value = picker.value.toUpperCase();
      if (isEnd) bgGradientHighlight = picker.value;
      else bgGradientShadow = picker.value;
      syncBgGradientColorInputs();
    }

    function syncBgGradientColorFromHex(which) {
      const isEnd = which === 'end';
      const hex = document.getElementById(isEnd ? 'bg-gradient-end-hex' : 'bg-gradient-start-hex');
      const picker = document.getElementById(isEnd ? 'bg-gradient-end' : 'bg-gradient-start');
      if (!hex || !picker) return;
      const v = String(hex.value || '').trim();
      if (/^#([0-9a-fA-F]{6})$/.test(v)) {
        picker.value = v;
        if (isEnd) bgGradientHighlight = v;
        else bgGradientShadow = v;
        syncBgGradientColorInputs();
      }
    }
    
    function handleBgImageSourceChange() {
      const src = document.getElementById('bg-image-source').value;
      document.getElementById('bg-url-row').style.display = (src === 'url') ? 'block' : 'none';
      document.getElementById('bg-upload-row').style.display = (src === 'upload') ? 'block' : 'none';
    }

    function handleBgVideoSourceChange() {
      const src = document.getElementById('bg-video-source').value;
      document.getElementById('bg-video-url-row').style.display = (src === 'url') ? 'block' : 'none';
      document.getElementById('bg-video-upload-row').style.display = (src === 'upload') ? 'block' : 'none';
    }
    
    function handleBgUpload(input) {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        bgUploadDataUrl = reader.result;
        document.getElementById('bg-upload-hint').innerText = "Image selected ✓";
        saveToStorageDebounced();
        onAnyControlChange();
        persistBackgroundState();
        showToast('Background uploaded');
      };
      reader.readAsDataURL(file);
    }

    function handleBgVideoUpload(input) {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        bgVideoUploadDataUrl = reader.result;
        document.getElementById('bg-video-upload-hint').innerText = "Video selected ✓";
        saveToStorageDebounced();
        onAnyControlChange();
        persistBackgroundState();
        showToast('Background video uploaded');
      };
      reader.readAsDataURL(file);
    }

    function clearBgUrl(id) {
      const el = document.getElementById(id);
      if (!el) return;
      el.value = '';
      onAnyControlChange();
    }

    function renderBgLibrary(kind) {
      const body = document.getElementById(`bg-${kind}-library-body`);
      if (!body) return;
      const items = (window.bspMedia && typeof window.bspMedia.getLibraryItems === 'function')
        ? window.bspMedia.getLibraryItems(kind)
        : [];
      body.textContent = '';
      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'bg-library-empty';
        const msg = document.createElement('span');
        msg.textContent = `No ${kind === 'video' ? 'videos' : 'images'} in the library yet.`;
        const hint = document.createElement('span');
        hint.className = 'bg-library-drop-hint';
        hint.textContent = 'or drop a file here';
        empty.appendChild(msg);
        empty.appendChild(hint);
        body.appendChild(empty);
        return;
      }
      const grid = document.createElement('div');
      grid.className = 'bg-library-grid';
      const selectedSrc = kind === 'image' ? bgUploadDataUrl : bgVideoUploadDataUrl;
      items.forEach((item, idx) => {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'bg-library-tile' + (selectedSrc && item.src === selectedSrc ? ' selected' : '');
        tile.title = item.name || '';
        tile.onclick = () => selectBgLibraryItem(kind, idx);
        const img = document.createElement('img');
        img.className = 'bg-library-thumb';
        img.src = item.thumb || item.src;
        img.alt = '';
        img.loading = 'lazy';
        tile.appendChild(img);
        const label = document.createElement('span');
        label.className = 'bg-library-name';
        label.textContent = (kind === 'video' ? '▶ ' : '') + (item.name || '');
        tile.appendChild(label);
        grid.appendChild(tile);
      });
      body.appendChild(grid);
    }

    function selectBgLibraryItem(kind, index) {
      const items = (window.bspMedia && typeof window.bspMedia.getLibraryItems === 'function')
        ? window.bspMedia.getLibraryItems(kind)
        : [];
      const item = items[index];
      if (!item) return;
      if (kind === 'image') {
        bgUploadDataUrl = item.src;
        const source = document.getElementById('bg-image-source');
        if (source) source.value = 'upload';
        handleBgImageSourceChange();
        const hint = document.getElementById('bg-upload-hint');
        if (hint) hint.innerText = item.name || 'Image selected ✓';
      } else {
        bgVideoUploadDataUrl = item.src;
        const source = document.getElementById('bg-video-source');
        if (source) source.value = 'upload';
        handleBgVideoSourceChange();
        const hint = document.getElementById('bg-video-upload-hint');
        if (hint) hint.innerText = item.name || 'Video selected ✓';
      }
      renderBgLibrary(kind);
      saveToStorageDebounced();
      onAnyControlChange();
      persistBackgroundState();
      showToast(kind === 'image' ? 'Background image selected' : 'Background video selected');
    }

    async function importBgLibraryFiles(kind, files) {
      if (!window.bspMedia || typeof window.bspMedia.importLibraryFiles !== 'function') {
        showToast('Media library is not ready');
        return;
      }
      const added = await window.bspMedia.importLibraryFiles(files, kind);
      renderBgLibrary(kind);
      if (added && added.length) {
        const items = window.bspMedia.getLibraryItems(kind) || [];
        const idx = items.findIndex((it) => it.src === added[0].src);
        if (idx >= 0) selectBgLibraryItem(kind, idx);
      } else {
        showToast(`No ${kind === 'video' ? 'video' : 'image'} files in that selection`);
      }
    }

    async function handleBgLibraryImport(kind, input) {
      const files = input && input.files ? Array.from(input.files) : [];
      if (!files.length) return;
      await importBgLibraryFiles(kind, files);
      if (input) input.value = '';
    }

    async function handleBgLibraryDrop(event, kind) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      const files = event && event.dataTransfer && event.dataTransfer.files
        ? Array.from(event.dataTransfer.files)
        : [];
      if (!files.length) return;
      await importBgLibraryFiles(kind, files);
    }

    window.addEventListener('bsp-media-library-changed', () => {
      renderBgLibrary('image');
      renderBgLibrary('video');
    });
    
    function getScheduleLineHint(entry) {
      if (!entry) return null;
      const kind = (getIsBibleItem(entry) || entry._metaKind === 'bible_verse') ? 'bible' : 'songs';
      const clamp = (value) => normalizeLinesPerPage(value, kind);
      if (Number.isFinite(entry.linesPerPage)) {
        return clamp(Number(entry.linesPerPage));
      }
      if (entry.pageSnapshot) {
        const snapshot = entry.pageSnapshot;
        const verseCount = Number(snapshot.verseCount);
        if (Number.isFinite(verseCount) && verseCount >= 1) {
          return clamp(verseCount);
        }
        const rawText = String(snapshot.raw || snapshot.text || '');
        const lines = rawText
          .split('\n')
          .map(line => line.trim())
          .filter(Boolean).length;
        if (lines) return clamp(lines);
      }
      return null;
    }

    
