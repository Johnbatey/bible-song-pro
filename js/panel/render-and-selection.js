    function updateSearchPlaceholder() {
      const inp = document.getElementById('song-search');
      const mirror = document.getElementById('nav-mirror-search');
      if (!inp) return;
      if (sidebarTab === 'bible') inp.placeholder = t('ui_search_bible');
      else if (sidebarTab === 'schedule') inp.placeholder = t('ui_search_setlist');
      else if (sidebarTab === 'media') inp.placeholder = 'Search media...';
      else inp.placeholder = t('ui_search_songs');
      updateBibleSearchToolsVisibility();
      if (mirror) mirror.placeholder = inp.placeholder;
      restoreSearchInputForCurrentTab();
    }


    function ensureSelectionFallback() {
      const isBibleCurrent = !!(currentItem && getIsBibleItem(currentItem));
      if (sidebarTab === 'bible' && activeBibleVersion && bibles[activeBibleVersion] && bibles[activeBibleVersion].length) {
        const bibleList = bibles[activeBibleVersion];
        const hasValidBibleSelection = isBibleCurrent &&
          currentItem.version === activeBibleVersion &&
          bibleList.includes(currentItem);
        if (!hasValidBibleSelection) {
          const idx = _defaultBibleChapterIndex(activeBibleVersion);
          selectItem(idx >= 0 ? idx : 0);
        }
        return;
      }
      if (sidebarTab === 'songs' && songs.length) {
        const hasValidSongSelection = !!(currentItem && !isBibleCurrent && songs.includes(currentItem));
        if (!hasValidSongSelection) selectItem(0);
        return;
      }
      if (sidebarTab === 'schedule' && schedule.length) {
        const hasValidScheduleSelection = !!(currentItem && schedule.includes(currentItem));
        if (!hasValidScheduleSelection) selectItem(0);
      }
    }
    
    // ===== UI RENDER =====
    let _acBooks = [];
    let _acIdx = -1;
    function renderBibleAutocomplete() {
      let sourceBooks = [];
      if (activeBibleVersion && bibles[activeBibleVersion]) {
        sourceBooks = [...new Set(bibles[activeBibleVersion].map(c => c.book).filter(Boolean))];
      } else {
        sourceBooks = [...new Set(Object.values(BIBLE_BOOKS))];
      }
      _acBooks = sourceBooks;
    }


    const BIBLE_PIN_SLOTS = 5;

    /* The bar offers five translations, the number it has always had. Until the
       operator chooses, it shows the first five installed, so a fresh profile
       looks exactly as it did before. A translation deleted since it was pinned
       drops out instead of leaving a dead pill behind. */
    function getPinnedBibleVersions() {
      const installed = Object.keys(bibles);
      const stored = Array.isArray(biblePinnedVersions) ? biblePinnedVersions : null;
      const ids = stored || installed.slice(0, BIBLE_PIN_SLOTS);
      if (stored) stored.forEach((id) => { if (!installed.includes(id)) noteRetiredBibleVersion(id); });
      return ids.filter((id) => installed.includes(id)).slice(0, BIBLE_PIN_SLOTS);
    }

    /* Translations a saved selection named that the bundle no longer carries. The
       panel falls back to one that is loaded and records the name here, so the
       operator is told which translation went instead of finding a different
       Bible on screen with no explanation. */
    let retiredBibleVersions = [];

    /* Records a translation a saved selection named that is not loaded, so the
       notice can say which one went. Called from every place that reads a saved
       version id, so a selection, a pin and a secondary translation all report. */
    function noteRetiredBibleVersion(id) {
      const versionId = String(id == null ? '' : id).trim();
      if (!versionId || (bibles && bibles[versionId])) return;
      /* A version still arriving from the database is not retired; the bar
         and the pickers are redrawn once the rest of the library is in. */
      if (typeof biblesStillLoading === 'function' && biblesStillLoading()) return;
      if (!retiredBibleVersions.includes(versionId)) retiredBibleVersions.push(versionId);
    }

    function getRetiredBibleVersions() {
      return retiredBibleVersions.slice();
    }

    function savePinnedBibleVersions(ids) {
      biblePinnedVersions = ids.slice(0, BIBLE_PIN_SLOTS);
      saveToStorageDebounced();
      renderVersionBar();
    }

    function pinBibleVersion(id) {
      const pinned = getPinnedBibleVersions();
      if (!bibles[id] || pinned.length >= BIBLE_PIN_SLOTS || pinned.includes(id)) return;
      savePinnedBibleVersions([...pinned, id]);
    }

    function unpinBibleVersion(id) {
      savePinnedBibleVersions(getPinnedBibleVersions().filter((entry) => entry !== id));
    }

    function moveBiblePin(index, delta) {
      const ids = getPinnedBibleVersions();
      const target = index + delta;
      if (target < 0 || target >= ids.length) return;
      [ids[index], ids[target]] = [ids[target], ids[index]];
      savePinnedBibleVersions(ids);
    }

    /* What the operator calls a translation, if they have renamed it. */
    function getBibleVersionLabelEntry(id) {
      const entry = bibleVersionLabels && bibleVersionLabels[id];
      if (!entry || typeof entry !== 'object') return null;
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      const abbreviation = typeof entry.abbreviation === 'string' ? entry.abbreviation.trim() : '';
      return (name || abbreviation) ? { name, abbreviation } : null;
    }

    /* The label an operator reads for a version. Their own abbreviation wins,
       then the one the file gave it, then the id. */
    function bibleVersionLabel(id) {
      const renamed = getBibleVersionLabelEntry(id);
      const meta = bibleVersionMeta[id];
      const abbreviation = (renamed && renamed.abbreviation) || (meta && meta.abbreviation);
      if (!abbreviation) return id;
      /* Two versions can shorten to the same label — an import named "English
         KJV" beside the bundled KJV both read KJV — and two identical buttons are
         one button an operator cannot tell apart. The id disambiguates. */
      const clash = Object.keys(bibles).some((other) => {
        if (other === id) return false;
        const otherRenamed = getBibleVersionLabelEntry(other);
        const otherMeta = bibleVersionMeta[other];
        const otherLabel = (otherRenamed && otherRenamed.abbreviation) || (otherMeta && otherMeta.abbreviation) || other;
        return otherLabel === abbreviation;
      });
      return clash ? id : abbreviation;
    }

    function bibleVersionTitle(id) {
      const renamed = getBibleVersionLabelEntry(id);
      if (renamed && renamed.name) return renamed.name;
      const meta = bibleVersionMeta[id];
      return (meta && meta.displayName) || id;
    }

    /* A translation that ships with the panel is not the operator's to delete:
       there is no file behind it to remove, and no way back except a reset. An
       imported one is theirs. The manifest script is only fetched when the
       library needs seeding, so the record of what was seeded is the source
       that is always there. */
    function isBundledBibleVersion(id) {
      if (!id) return false;
      const manifest = Array.isArray(window.BSP_BUNDLED_BIBLES) ? window.BSP_BUNDLED_BIBLES : [];
      if (manifest.includes(id)) return true;
      if (typeof getSeededDefaultBibles === 'function') {
        return getSeededDefaultBibles().includes(id);
      }
      return false;
    }

    /* Rename a translation. Only the label is stored — the id every saved scene
       and projected reference resolves through is untouched — and empty fields
       mean "go back to what the file calls it", so clearing them is the reset. */
    function setBibleVersionLabel(id, { name, abbreviation } = {}) {
      if (!id || !bibles[id]) return { ok: false, error: 'Translation not found' };
      const cleanName = String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 80);
      const cleanAbbreviation = String(abbreviation == null ? '' : abbreviation).replace(/\s+/g, ' ').trim().slice(0, 24);
      if (!bibleVersionLabels || typeof bibleVersionLabels !== 'object') bibleVersionLabels = {};
      if (cleanName || cleanAbbreviation) {
        bibleVersionLabels[id] = { name: cleanName, abbreviation: cleanAbbreviation };
      } else {
        delete bibleVersionLabels[id];
      }
      saveToStorageDebounced();
      renderVersionBar();
      if (typeof renderFooterBibleVersionPopover === 'function') renderFooterBibleVersionPopover();
      if (typeof updateBibleLists === 'function') updateBibleLists();
      if (typeof renderSongs === 'function') renderSongs();
      return { ok: true, label: getBibleVersionLabelEntry(id) };
    }

    /* Remove an imported translation. A bundled id is refused by name, because
       the text is not ours to delete and the panel has no way to fetch it back. */
    function deleteBibleVersion(id) {
      if (!id) return { ok: false, error: 'No version specified' };
      if (!bibles[id]) return { ok: false, error: 'Translation not found' };
      if (isBundledBibleVersion(id)) {
        return {
          ok: false,
          error: `${bibleVersionTitle(id)} is a bundled translation and cannot be deleted.`
        };
      }
      delete bibles[id];
      delete bibleVersionMeta[id];
      if (bibleVersionLabels && bibleVersionLabels[id]) delete bibleVersionLabels[id];
      if (typeof clearBibleSearchCache === 'function') clearBibleSearchCache(id);
      if (activeBibleVersion === id) {
        const remaining = Object.keys(bibles);
        activeBibleVersion = remaining.length ? remaining[0] : null;
      }
      idbDelete(STORE_BIBLES, id).catch(() => {});
      saveState();
      saveToStorageDebounced();
      renderVersionBar();
      renderSongs();
      updateBibleLists();
      if (isLive) scheduleLiveUpdate();
      if (typeof renderFooterBibleVersionPopover === 'function') renderFooterBibleVersionPopover();
      return { ok: true, versionId: id };
    }

    /* ── Manage Bible Translations ───────────────────────────────
       The Bible dock's own surface for the two verbs the footer popover
       carries: rename a translation (only the label is stored — the id saved
       scenes resolve through never changes) and remove an imported one. A
       bundled translation is listed as Standard and cannot be deleted. */
    let editingManageBibleVersionId = null;

    function focusManageBibleRow(versionId, selector) {
      setTimeout(() => {
        const row = document.querySelector(`#manage-bible-versions-list .mbv-row[data-version-row="${versionId}"]`);
        const target = row && row.querySelector(selector);
        if (target) {
          try { target.focus(); } catch (_) {}
        }
      }, 0);
    }

    function renderManageBibleVersions() {
      const list = document.getElementById('manage-bible-versions-list');
      if (!list) return;
      list.innerHTML = '';
      const versions = Object.keys(bibles || {});
      if (!versions.length) {
        const empty = document.createElement('div');
        empty.className = 'mbv-empty';
        empty.textContent = 'No Bible versions loaded';
        list.appendChild(empty);
        return;
      }
      versions.forEach((ver) => {
        const row = document.createElement('div');
        row.className = 'mbv-row';
        row.dataset.versionRow = ver;
        const isEditing = editingManageBibleVersionId === ver;
        const renamed = getBibleVersionLabelEntry(ver);
        const bundled = isBundledBibleVersion(ver);
        const meta = bibleVersionMeta[ver] || null;

        if (isEditing) {
          const edit = document.createElement('div');
          edit.className = 'mbv-edit';
          const fields = document.createElement('div');
          fields.className = 'mbv-fields';
          const nameInput = document.createElement('input');
          nameInput.type = 'text';
          nameInput.className = 'mbv-input mbv-name-input';
          nameInput.dataset.versionNameInput = ver;
          nameInput.placeholder = 'Display name';
          nameInput.maxLength = 80;
          nameInput.value = bibleVersionTitle(ver);
          nameInput.setAttribute('aria-label', `Display name for ${ver}`);
          const abbrevInput = document.createElement('input');
          abbrevInput.type = 'text';
          abbrevInput.className = 'mbv-input mbv-abbrev-input';
          abbrevInput.dataset.versionAbbrevInput = ver;
          abbrevInput.placeholder = 'Abbrev.';
          abbrevInput.maxLength = 24;
          abbrevInput.value = bibleVersionLabel(ver);
          abbrevInput.setAttribute('aria-label', `Abbreviation for ${ver}`);
          fields.appendChild(nameInput);
          fields.appendChild(abbrevInput);
          const hint = document.createElement('div');
          hint.className = 'mbv-hint';
          hint.textContent = `Saved scenes keep resolving through ${ver}; only the name on screen changes.`;
          edit.appendChild(fields);
          edit.appendChild(hint);
          row.appendChild(edit);

          const actions = document.createElement('div');
          actions.className = 'mbv-actions';
          const save = document.createElement('button');
          save.type = 'button';
          save.className = 'mbv-btn mbv-btn-primary';
          save.dataset.versionSave = ver;
          save.textContent = 'Save';
          save.onclick = () => {
            setBibleVersionLabel(ver, { name: nameInput.value, abbreviation: abbrevInput.value });
            editingManageBibleVersionId = null;
            renderManageBibleVersions();
            focusManageBibleRow(ver, '.mbv-rename-btn');
          };
          const reset = document.createElement('button');
          reset.type = 'button';
          reset.className = 'mbv-btn';
          reset.dataset.versionReset = ver;
          reset.textContent = 'Reset';
          reset.title = 'Go back to the name this translation\'s own file gives it';
          reset.onclick = () => {
            setBibleVersionLabel(ver, { name: '', abbreviation: '' });
            editingManageBibleVersionId = null;
            renderManageBibleVersions();
            focusManageBibleRow(ver, '.mbv-rename-btn');
          };
          const cancel = document.createElement('button');
          cancel.type = 'button';
          cancel.className = 'mbv-btn';
          cancel.dataset.versionCancel = ver;
          cancel.textContent = 'Cancel';
          cancel.onclick = () => {
            editingManageBibleVersionId = null;
            renderManageBibleVersions();
            focusManageBibleRow(ver, '.mbv-rename-btn');
          };
          [nameInput, abbrevInput].forEach((input) => {
            input.addEventListener('keydown', (e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                save.click();
              }
            });
          });
          actions.appendChild(save);
          actions.appendChild(reset);
          actions.appendChild(cancel);
          row.appendChild(actions);
          list.appendChild(row);
          setTimeout(() => {
            try { nameInput.focus(); nameInput.select(); } catch (_) {}
          }, 0);
          return;
        }

        const info = document.createElement('div');
        info.className = 'mbv-info';
        const titleLine = document.createElement('div');
        titleLine.className = 'mbv-title-line';
        const name = document.createElement('span');
        name.className = 'mbv-name';
        name.textContent = bibleVersionTitle(ver);
        const idChip = document.createElement('span');
        idChip.className = 'mbv-id';
        idChip.textContent = ver;
        titleLine.appendChild(name);
        titleLine.appendChild(idChip);
        if (renamed) {
          const badge = document.createElement('span');
          badge.className = 'mbv-badge mbv-badge-renamed';
          badge.textContent = 'Renamed';
          badge.title = "Renamed by the operator. Saved scenes still resolve through this translation's own id.";
          titleLine.appendChild(badge);
        }
        const status = document.createElement('span');
        status.className = `mbv-badge ${bundled ? 'mbv-badge-standard' : 'mbv-badge-imported'}`;
        status.textContent = bundled ? 'Standard' : 'Imported';
        titleLine.appendChild(status);
        info.appendChild(titleLine);
        if (meta && meta.language) {
          const language = document.createElement('span');
          language.className = 'mbv-language';
          language.textContent = `Language: ${meta.language}`;
          info.appendChild(language);
        }
        row.appendChild(info);

        const actions = document.createElement('div');
        actions.className = 'mbv-actions';
        const rename = document.createElement('button');
        rename.type = 'button';
        rename.className = 'mbv-btn mbv-rename-btn';
        rename.dataset.renameVersion = ver;
        rename.title = 'Rename what this translation is called on screen';
        rename.textContent = 'Rename';
        rename.onclick = () => {
          editingManageBibleVersionId = ver;
          renderManageBibleVersions();
        };
        actions.appendChild(rename);
        if (bundled) {
          const builtIn = document.createElement('span');
          builtIn.className = 'mbv-builtin';
          builtIn.textContent = 'Built-in';
          builtIn.title = `${bibleVersionTitle(ver)} ships with the panel and cannot be deleted`;
          actions.appendChild(builtIn);
        } else {
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'mbv-btn mbv-btn-danger';
          del.dataset.deleteVersion = ver;
          del.title = `Delete ${ver}`;
          del.setAttribute('aria-label', `Delete ${ver}`);
          del.textContent = 'Delete';
          del.onclick = () => {
            showConfirm(
              'Delete Bible Version',
              `Remove "${bibleVersionTitle(ver)}" from imported Bible versions?`,
              () => {
                const result = deleteBibleVersion(ver);
                if (!result.ok) {
                  showToast(result.error);
                  return;
                }
                renderManageBibleVersions();
              }
            );
          };
          actions.appendChild(del);
        }
        row.appendChild(actions);
        list.appendChild(row);
      });
    }

    let manageBibleVersionsReturnFocus = null;

    function openManageBibleVersions(opener) {
      editingManageBibleVersionId = null;
      const active = document.activeElement;
      manageBibleVersionsReturnFocus = (opener && opener.focus)
        ? opener
        : ((active && (active.id === 'focused-bible-manage-btn' || active.id === 'version-manage-btn')) ? active : null);
      renderManageBibleVersions();
      if (typeof openModal === 'function') openModal('manageBibleVersionsModal');
      else {
        const modal = document.getElementById('manageBibleVersionsModal');
        if (modal) modal.style.display = 'flex';
      }
      setTimeout(() => {
        const first = document.querySelector('#manage-bible-versions-list .mbv-rename-btn, #manage-bible-versions-list button');
        if (first) {
          try { first.focus(); } catch (_) {}
        }
      }, 0);
    }

    function closeManageBibleVersions() {
      editingManageBibleVersionId = null;
      if (typeof closeModal === 'function') closeModal('manageBibleVersionsModal');
      else {
        const modal = document.getElementById('manageBibleVersionsModal');
        if (modal) modal.style.display = 'none';
      }
    }

    function renderVersionBar() {
      const bar = document.getElementById('version-bar');
      if (!bar) return;
      bar.innerHTML = '';
      const verKeys = Object.keys(bibles);
      const pinned = getPinnedBibleVersions();
      const row = document.createElement('div');
      row.className = 'version-row';
      pinned.forEach((ver) => {
        const i = verKeys.indexOf(ver);
        const wrapper = document.createElement('div');
        wrapper.className = `version-wrapper ${activeBibleVersion === ver ? 'active' : ''}`;
        const color = VERSION_COLORS[i % VERSION_COLORS.length];
        if (activeBibleVersion !== ver) {
          wrapper.style.borderLeftColor = color;
          wrapper.style.borderLeftWidth = '2px';
        }
        const btn = document.createElement('button');
        btn.className = 'version-btn';
        btn.innerText = bibleVersionLabel(ver);
        btn.title = bibleVersionTitle(ver);
        btn.onclick = () => changeActiveBibleVersion(ver);
        wrapper.appendChild(btn);
        row.appendChild(wrapper);
      });
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.id = 'version-pin-edit';
      edit.className = 'version-pin-edit';
      edit.title = 'Choose and order the translations shown here';
      edit.setAttribute('aria-label', 'Choose fast versions');
      edit.setAttribute('aria-haspopup', 'dialog');
      edit.setAttribute('aria-expanded', versionPinsOpen ? 'true' : 'false');
      edit.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
      edit.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleVersionPinsPopover();
      };
      row.appendChild(edit);
      const manage = document.createElement('button');
      manage.type = 'button';
      manage.id = 'version-manage-btn';
      manage.className = 'version-manage-btn';
      manage.title = 'Manage Bible translations';
      manage.setAttribute('aria-label', 'Manage Bible translations');
      manage.setAttribute('aria-haspopup', 'dialog');
      manage.textContent = 'Manage';
      manage.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        openManageBibleVersions(manage);
      };
      row.appendChild(manage);
      bar.appendChild(row);
      updateBibleLists();
      updateDualVersionSelects();
      updateDualVersionAvailability();
      renderFooterBibleVersionPopover();
      if (footerBibleVersionPopoverOpen) {
        requestAnimationFrame(positionFooterBibleVersionPopover);
      }
      renderVersionPinsPopover();
    }

    function toggleVersionPinsPopover(forceOpen) {
      const nextOpen = (typeof forceOpen === 'boolean') ? forceOpen : !versionPinsOpen;
      versionPinsOpen = nextOpen;
      const edit = document.getElementById('version-pin-edit');
      if (edit) edit.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
      renderVersionPinsPopover();
    }

    function positionVersionPinsPopover() {
      const btn = document.getElementById('version-pin-edit');
      const pop = document.getElementById('version-pins-popover');
      if (!btn || !pop || !versionPinsOpen) return;
      const btnRect = btn.getBoundingClientRect();
      const margin = 8;
      pop.style.left = `${margin}px`;
      pop.style.top = `${margin}px`;
      const popRect = pop.getBoundingClientRect();
      const left = Math.max(margin, Math.min(btnRect.left, window.innerWidth - popRect.width - margin));
      const below = btnRect.bottom + 6;
      const top = (below + popRect.height + margin <= window.innerHeight)
        ? below
        : Math.max(margin, btnRect.top - popRect.height - 6);
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    }

    function renderVersionPinsPopover() {
      const pop = document.getElementById('version-pins-popover');
      if (!pop) return;
      pop.innerHTML = '';
      pop.classList.toggle('open', versionPinsOpen);
      pop.setAttribute('aria-hidden', versionPinsOpen ? 'false' : 'true');
      if (!versionPinsOpen) return;
      const pinned = getPinnedBibleVersions();
      const header = document.createElement('div');
      header.className = 'pin-head';
      const title = document.createElement('span');
      title.className = 'pin-title';
      title.textContent = 'Fast versions';
      const count = document.createElement('span');
      count.className = 'pin-count';
      count.textContent = `${pinned.length} of ${BIBLE_PIN_SLOTS}`;
      header.appendChild(title);
      header.appendChild(count);
      pop.appendChild(header);

      if (!pinned.length) {
        const empty = document.createElement('span');
        empty.className = 'pin-note';
        empty.textContent = `The bar is empty. Add up to ${BIBLE_PIN_SLOTS} translations below.`;
        pop.appendChild(empty);
      }

      const slotButton = (label, glyph, disabled, onClick) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pin-slot-btn';
        btn.title = label;
        btn.setAttribute('aria-label', label);
        btn.disabled = !!disabled;
        btn.textContent = glyph;
        btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); onClick(); };
        return btn;
      };

      pinned.forEach((ver, index) => {
        const row = document.createElement('div');
        row.className = 'pin-row';
        row.dataset.pinRow = String(index);
        row.dataset.pinVersion = ver;
        const number = document.createElement('span');
        number.className = 'pin-index';
        number.textContent = String(index + 1);
        const label = document.createElement('div');
        label.className = 'pin-label';
        const short = document.createElement('div');
        short.className = 'pin-abbrev';
        short.textContent = formatBibleVersionLabel(ver);
        const full = document.createElement('div');
        full.className = 'pin-name';
        full.textContent = bibleVersionTitle(ver);
        label.appendChild(short);
        label.appendChild(full);
        row.appendChild(number);
        row.appendChild(label);
        row.appendChild(slotButton('Move up', '\u2191', index === 0, () => moveBiblePin(index, -1)));
        row.appendChild(slotButton('Move down', '\u2193', index === pinned.length - 1, () => moveBiblePin(index, 1)));
        row.appendChild(slotButton('Remove from the bar', '\u2715', false, () => unpinBibleVersion(ver)));
        pop.appendChild(row);
      });

      const available = Object.keys(bibles).filter((ver) => !pinned.includes(ver));
      if (pinned.length < BIBLE_PIN_SLOTS && available.length) {
        const wrap = document.createElement('label');
        wrap.className = 'pin-add';
        const caption = document.createElement('span');
        caption.textContent = 'Add a translation';
        const select = document.createElement('select');
        select.dataset.pinAdd = '1';
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Choose\u2026';
        select.appendChild(placeholder);
        available.forEach((ver) => {
          const option = document.createElement('option');
          option.value = ver;
          option.textContent = `${formatBibleVersionLabel(ver)} \u2014 ${bibleVersionTitle(ver)}`;
          select.appendChild(option);
        });
        select.onchange = () => {
          if (select.value) pinBibleVersion(select.value);
        };
        wrap.appendChild(caption);
        wrap.appendChild(select);
        pop.appendChild(wrap);
      } else if (pinned.length >= BIBLE_PIN_SLOTS) {
        const full = document.createElement('span');
        full.className = 'pin-note';
        full.textContent = `All ${BIBLE_PIN_SLOTS} slots are in use. Remove one to swap in another.`;
        pop.appendChild(full);
      }

      positionVersionPinsPopover();
    }

    function setupVersionPinsPopover() {
      const pop = document.getElementById('version-pins-popover');
      if (!pop || pop.dataset.bound === '1') return;
      pop.dataset.bound = '1';
      /* Fixed positioning is measured against the viewport, so the popover
         leaves the sidebar: a themed backdrop-filter there would otherwise
         become its containing block. */
      if (pop.parentElement !== document.body) document.body.appendChild(pop);
      document.addEventListener('click', (e) => {
        if (!versionPinsOpen) return;
        const target = e.target;
        if (!(target instanceof Element)) return;
        if (target.closest('#version-pins-popover') || target.closest('#version-pin-edit')) return;
        toggleVersionPinsPopover(false);
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && versionPinsOpen) toggleVersionPinsPopover(false);
      });
      window.addEventListener('resize', () => {
        if (versionPinsOpen) positionVersionPinsPopover();
      });
      window.addEventListener('scroll', () => {
        if (versionPinsOpen) positionVersionPinsPopover();
      }, true);
    }

    function extractBookAndChapter(item) {
      if (!item) return { book: null, chap: null };
      const book = item.book || null;
      const chap = item.chapter || null;
      if (book && chap) return { book, chap };
      const title = item.title || "";
      const parts = title.split(' ');
      if (parts.length < 2) return { book: null, chap: null };
      const last = parts.pop();
      if (!/^\d+$/.test(last)) return { book: title, chap: null };
      return { book: parts.join(' '), chap: last };
    }

    const bibleBookOrderCache = new Map();

    function normalizeBookName(name) {
      return normalizeSearchText(name).replace(/\s+/g, ' ').trim();
    }

    function getBibleBookOrder(version) {
      const list = (version && bibles[version]) ? bibles[version] : [];
      const firstTitle = list[0]?.title || '';
      const lastTitle = list[list.length - 1]?.title || '';
      const cacheKey = `${version || ''}|${list.length}|${firstTitle}|${lastTitle}`;
      const cached = bibleBookOrderCache.get(version);
      if (cached && cached.key === cacheKey) return cached.order;
      const seen = new Set();
      const order = [];
      list.forEach(item => {
        const book = item?.book || extractBookAndChapter(item).book;
        const key = normalizeBookName(book);
        if (!key || seen.has(key)) return;
        seen.add(key);
        order.push(book);
      });
      bibleBookOrderCache.set(version, { key: cacheKey, order });
      return order;
    }

    function findBibleChapterIndex(version, bookName, chap, fallbackIndex) {
      const list = (version && bibles[version]) ? bibles[version] : [];
      if (!list.length) return -1;
      const chapStr = (chap == null) ? null : String(chap);
      const bookKey = normalizeBookName(bookName);
      let idx = -1;

      if (bookKey && chapStr) {
        idx = list.findIndex(item => {
          const itemBook = normalizeBookName(item?.book || extractBookAndChapter(item).book);
          const itemChap = String(item?.chapter || extractBookAndChapter(item).chap || "");
          return itemBook === bookKey && itemChap === chapStr;
        });
      }

      if (idx === -1 && typeof fallbackIndex === 'number' && fallbackIndex >= 0 && fallbackIndex < list.length) {
        idx = fallbackIndex;
      }
      return idx;
    }

    /* A spoken version request can arrive while the operator is typing in the
       search box; the translation changes underneath, the search does not. */
    function changeActiveBibleVersion(ver) {
      const typing = isBibleSearchBoxFocused();
      const typingTab = sidebarTab;
      const typingValue = typing ? getBibleSearchBoxValue() : '';
      changeActiveBibleVersionNow(ver);
      if (typing) restoreBibleSearchAfterDetection(typingTab, typingValue);
    }

    function changeActiveBibleVersionNow(ver) {
      const previousPrimary = activeBibleVersion;
      let targetVerse = null;
      let targetLineCursor = lineCursor;
      let targetBook = null;
      let targetChap = null;
      let targetBookIndex = null;

      if (sidebarTab === 'bible' && currentItem) {
        const currentPages = getPagesFromItem(currentItem, true);
        const curPage = currentPages[lineCursor];
        if (curPage && curPage.raw) {
          const firstLine = (curPage.raw.split('\n').find(l => l.trim()) || '').trim();
          const matchVerse = firstLine.match(/^(\d+)/);
          if (matchVerse) targetVerse = matchVerse[1];
        }
        const extracted = extractBookAndChapter(currentItem);
        targetBook = extracted.book;
        targetChap = extracted.chap;
        if (targetBook && activeBibleVersion) {
          const order = getBibleBookOrder(activeBibleVersion);
          const foundIdx = order.findIndex(name => normalizeBookName(name) === normalizeBookName(targetBook));
          if (foundIdx !== -1) targetBookIndex = foundIdx;
        }
      }

      if (activeBibleVersion === ver) {
        activeBibleVersion = null;
        renderVersionBar();
        renderSongs();
        updateBibleLists();
        return;
      }
      activeBibleVersion = ver;
      if (dualVersionModeEnabled && dualVersionSecondaryId && activeBibleVersion && dualVersionSecondaryId === activeBibleVersion) {
        const fallbackSecondary = (previousPrimary && previousPrimary !== activeBibleVersion) ? previousPrimary : null;
        setDualVersionSecondaryId(fallbackSecondary, { silent: true });
      }
      renderVersionBar();
      updateBibleLists();
      if (sidebarTab === 'bible') {
        if (bibles[activeBibleVersion]) {
          const order = getBibleBookOrder(activeBibleVersion);
          const resolvedBook = (targetBookIndex != null && order[targetBookIndex]) ? order[targetBookIndex] : targetBook;
          const idx = findBibleChapterIndex(activeBibleVersion, resolvedBook, targetChap, currentIndex);
          if (idx !== -1) {
            selectItem(idx, { preserveLineCursor: true, skipButtonView: true });
            const newItem = bibles[activeBibleVersion][idx];
            const newPages = getPagesFromItem(newItem, true);
            let nextLineCursor = Math.min(targetLineCursor, Math.max(0, newPages.length - 1));
            if (targetVerse) {
              const foundIdx = newPages.findIndex(p => (p.raw || '').split('\n').some(line => line.trim().startsWith(`${targetVerse} `)));
              if (foundIdx !== -1) nextLineCursor = foundIdx;
            }
            if (lineCursor !== nextLineCursor) {
              lineCursor = nextLineCursor;
            }
            updateButtonView({ preserveScroll: true, skipAutoScroll: true });
            if (versionSwitchUpdatesLive && isLive && livePointer && livePointer.kind === 'bible') {
              livePointer = { kind: 'bible', version: activeBibleVersion, index: idx };
              liveLineCursor = lineCursor;
              pushLiveUpdate();
            }
            saveToStorageDebounced();
            return;
          }
        }
        ensureSelectionFallback();
      } else {
        renderSongs();
      }
      saveToStorageDebounced();
    }

    function updateBibleLists() {
      const bookSelect = document.getElementById('bible-book-select');
      const chapSelect = document.getElementById('bible-chap-select');
      
      if (!bookSelect || !chapSelect) return;
      
      bookSelect.innerHTML = `<option value="">${esc(t('ui_select_book'))}</option>`;
      chapSelect.innerHTML = `<option value="">${esc(t('ui_chapter_short'))}</option>`;
      chapSelect.disabled = true;
      
      if (!activeBibleVersion || !bibles[activeBibleVersion]) {
        if (typeof renderBibleLibraryNotice === 'function') renderBibleLibraryNotice();
        return;
      }
      
      const uniqueBooks = [...new Set(bibles[activeBibleVersion].map(c => {
        const parts = c.title.split(' ');
        return parts.slice(0, -1).join(' ');
      }))];
      
      uniqueBooks.forEach(book => {
        const opt = document.createElement('option');
        opt.value = book;
        opt.textContent = book;
        bookSelect.appendChild(opt);
      });
    }

    function resetBibleDropdowns() {
      const bookSelect = document.getElementById('bible-book-select');
      const chapSelect = document.getElementById('bible-chap-select');
      if (bookSelect) {
        bookSelect.value = '';
      }
      if (chapSelect) {
        chapSelect.innerHTML = `<option value="">${esc(t('ui_chapter_short'))}</option>`;
        chapSelect.disabled = true;
      }
    }

    function handleBookSelect() {
      const bookSelect = document.getElementById('bible-book-select');
      const chapSelect = document.getElementById('bible-chap-select');
      const book = bookSelect.value;
      
      chapSelect.innerHTML = `<option value="">${esc(t('ui_chapter_short'))}</option>`;
      
      if (!book || !activeBibleVersion || !bibles[activeBibleVersion]) {
        chapSelect.disabled = true;
        return;
      }
      
      chapSelect.disabled = false;
      
      const chapters = bibles[activeBibleVersion]
        .filter(c => {
          const bookPart = c.title.split(' ').slice(0, -1).join(' ');
          return bookPart === book;
        })
        .map(c => c.title.split(' ').pop());
      
      const uniqueChaps = [...new Set(chapters)].sort((a, b) => parseInt(a) - parseInt(b));
      uniqueChaps.forEach(chap => {
        const opt = document.createElement('option');
        opt.value = chap;
        opt.textContent = chap;
        chapSelect.appendChild(opt);
      });
      renderBibleAutocomplete();
      renderSongs();
    }

    function handleChapterSelect() {
      const bookSelect = document.getElementById('bible-book-select');
      const chapSelect = document.getElementById('bible-chap-select');
      const book = bookSelect.value;
      const chap = chapSelect.value;
      
      if (!book || !chap || !activeBibleVersion || !bibles[activeBibleVersion]) return;
      
      const idx = bibles[activeBibleVersion].findIndex(c => {
        const bookPart = c.title.split(' ').slice(0, -1).join(' ');
        const chapPart = c.title.split(' ').pop();
        return bookPart === book && chapPart === chap;
      });
      
      if (idx !== -1) selectItem(idx);
      if (idx !== -1) {
        const picked = bibles[activeBibleVersion][idx];
        const extracted = extractBookAndChapter(picked);
        addBibleRecentReference(buildBibleRefEntry(extracted.book, extracted.chap, null, null, activeBibleVersion));
      }
    }

    function renderBibleSearchRefusal(message) {
      const list = document.getElementById('song-list');
      if (!list) return;
      list.innerHTML = '';
      list._navMirrorItems = [];
      const row = document.createElement('div');
      row.className = 'song-item';
      row.style.cursor = 'default';
      row.style.opacity = '0.7';
      row.innerText = message;
      list.appendChild(row);
    }

    /* Marks what the search caught, word by word, so a multi-word query shows
       why a verse ranked where it did. Built from text nodes and never from
       innerHTML: the verse text is data. */
    function buildHighlightedText(text, words) {
      const fragment = document.createDocumentFragment();
      const source = String(text == null ? '' : text);
      if (!words.length) {
        fragment.appendChild(document.createTextNode(source));
        return fragment;
      }
      const pattern = new RegExp(`(${words.map(escapeRegex).join('|')})`, 'gi');
      const lower = new Set(words.map((word) => word.toLowerCase()));
      source.split(pattern).forEach((part) => {
        if (!part) return;
        if (lower.has(part.toLowerCase())) {
          const mark = document.createElement('mark');
          mark.className = 'search-mark';
          mark.textContent = part;
          fragment.appendChild(mark);
        } else {
          fragment.appendChild(document.createTextNode(part));
        }
      });
      return fragment;
    }

    function renderBibleSearchResults(qRaw) {
      const list = document.getElementById('song-list');
      const normalizedQuery = normalizeSearchText(qRaw || '').trim();
      if (normalizedQuery !== lastBibleSearchQuery) currentSearchPos = null;
      lastBibleSearchQuery = normalizedQuery;
      list.innerHTML = '';
      if (!activeBibleVersion && Object.keys(bibles).length > 0) {
        activeBibleVersion = Object.keys(bibles)[0];
        renderVersionBar();
      }
      if (!activeBibleVersion || !bibles[activeBibleVersion]) return;
      const selectedBook = document.getElementById('bible-book-select')?.value || '';
      const referenceQuery = parseBibleReferenceQuery(qRaw);
      const results = referenceQuery
        ? findBibleReferenceMatches(referenceQuery, {
            versionId: activeBibleVersion,
            book: selectedBook
          })
        : findBibleKeywordMatches(qRaw, {
            versionId: activeBibleVersion,
            book: selectedBook,
            maxResults: 200
          });
      if (currentSearchPos != null && (currentSearchPos < 0 || currentSearchPos >= results.length)) {
        currentSearchPos = null;
      }
      if (!results.length) {
        const empty = document.createElement('div');
        empty.className = 'song-item';
        empty.style.cursor = 'default';
        empty.style.opacity = '0.7';
        empty.innerText = 'No matches found';
        list.appendChild(empty);
        list._navMirrorItems = [];
        return;
      }
      const bibleList = (activeBibleVersion && bibles[activeBibleVersion]) ? bibles[activeBibleVersion] : [];
      const highlightWords = normalizeSearchText(qRaw || '').trim().split(/\s+/).filter((word) => word.length >= 2);
      list._navMirrorItems = results.map((entry, resultIndex) => {
        const sourceItem = bibleList[entry.chapterIndex] || null;
        return {
          title: `${entry.book} ${entry.chapter}:${entry.verse}`,
          snippet: entry.text || '',
          active: currentSearchPos === resultIndex,
          activate: () => {
            currentSearchPos = resultIndex;
            activateBibleSearchResult(entry.chapterIndex, entry.verse);
          },
          contextMenu: (clientX, clientY) => {
            if (typeof window._openSidebarContextMenu !== 'function' || !sourceItem) return;
            window._openSidebarContextMenu('bible', sourceItem, entry.chapterIndex, resultIndex, clientX, clientY, { bibleVerse: entry.verse });
          }
        };
      });
      results.forEach((entry, resultIndex) => {
        const div = document.createElement('div');
        div.className = 'song-item';
        if (currentSearchPos === resultIndex) div.classList.add('active');
        div.dataset.index = String(entry.chapterIndex);
        div.dataset.chapterIndex = String(entry.chapterIndex);
        div.dataset.verse = String(entry.verse);
        div.dataset.pos = String(resultIndex);
        const left = document.createElement('div');
        const title = document.createElement('span');
        title.className = 'search-title';
        title.textContent = `${entry.book} ${entry.chapter}:${entry.verse}`;
        const snippet = document.createElement('span');
        snippet.className = 'search-snippet';
        snippet.appendChild(buildHighlightedText(entry.text, highlightWords));
        left.appendChild(title);
        left.appendChild(snippet);
        div.appendChild(left);
        div.onclick = () => {
          currentSearchPos = resultIndex;
          activateBibleSearchResult(entry.chapterIndex, entry.verse);
        };
        div.ondblclick = () => {
          currentSearchPos = resultIndex;
          activateBibleSearchResult(entry.chapterIndex, entry.verse);
          projectLive(true);
        };
        div.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (typeof window._openSidebarContextMenu !== 'function') return;
          const bibleList = (activeBibleVersion && bibles[activeBibleVersion]) ? bibles[activeBibleVersion] : [];
          const sourceItem = bibleList[entry.chapterIndex];
          if (!sourceItem) return;
          window._openSidebarContextMenu(
            'bible',
            sourceItem,
            entry.chapterIndex,
            resultIndex,
            e.clientX,
            e.clientY,
            { bibleVerse: entry.verse }
          );
        });
        list.appendChild(div);
      });
    }

    function activateBibleSearchResult(chapterIndex, verse) {
      selectItem(chapterIndex, { preserveLineCursor: true, skipButtonView: true });
      setBibleGroupAnchor(verse, currentItem);
      const pages = getPagesFromItem(currentItem, true);
      const vIdx = pages.findIndex(p => matchesVerseStart(p.raw, verse));
      if (vIdx !== -1) lineCursor = vIdx;
      updateButtonView();
      if (currentItem) {
        const extracted = extractBookAndChapter(currentItem);
        addBibleRecentReference(buildBibleRefEntry(extracted.book, extracted.chap, verse, null, activeBibleVersion));
      }
    }

    /* ── the search box a live detection must not take ──────────────
       The box the operator types in is the sidebar's own input, or the nav
       mirror that stands in for it while the sidebar is closed. A detection
       arriving mid-word used to take both: a reference's results were replaced
       by the chapter list, and a search begun on another tab lost its text
       when the detection brought the Bible tab forward. */
    function bibleSearchBoxes() {
      return ['nav-mirror-search', 'song-search']
        .map((id) => document.getElementById(id))
        .filter(Boolean);
    }

    function isBibleSearchBoxFocused() {
      const active = document.activeElement;
      return !!active && bibleSearchBoxes().includes(active);
    }

    function getBibleSearchBoxValue() {
      const main = document.getElementById('song-search');
      return main ? String(main.value || '') : '';
    }

    /* Put the operator's search back exactly as the detection found it: the
       text in both boxes, the tab's own stored query, and the results it
       produced. The chapter has already moved underneath. */
    function restoreBibleSearchAfterDetection(tab, value) {
      setSearchValueForTab(tab, value);
      bibleSearchBoxes().forEach((box) => {
        if (box.value !== value) box.value = value;
      });
      if (tab === 'bible' && String(value || '').trim()) {
        renderBibleSearchResults(value);
        return;
      }
      renderSongs();
    }

    /* Following live is the point: with the operator out of the box, a
       detection resets the panel to the detected chapter and takes the search
       with it, so the box and the list agree on where the panel is. */
    function clearBibleSearchForDetection() {
      const had = getBibleSearchBoxValue() !== '' || getSearchValueForTab('bible') !== '';
      setSearchValueForTab('bible', '');
      bibleSearchBoxes().forEach((box) => {
        if (box.value !== '') box.value = '';
      });
      if (had) renderSongs();
    }

    /* Stepping past the end of a chapter walks into the next one, which is what
       the reference app's arrows do: the last verse of Genesis 1 is followed by
       the first of Genesis 2, not by nothing. Songs still stop at their own
       last line. */
    function stepBibleChapter(delta) {
      if (!currentItem || !getIsBibleItem(currentItem)) return false;
      const list = bibles[currentItem.version] || [];
      const next = currentIndex + delta;
      if (next < 0 || next >= list.length) return false;
      selectItem(next, { skipButtonView: true });
      if (!currentItem) return false;
      const pages = getPagesFromItem(currentItem, true);
      lineCursor = delta > 0 ? 0 : Math.max(0, pages.length - 1);
      updateButtonView();
      if (isLive && livePointer) {
        liveLineCursor = lineCursor;
        if (!pushLiveUpdate()) projectLive(true);
      }
      saveToStorageDebounced();
      return true;
    }

    function navigateSidebar(delta) {
      const list = document.getElementById('song-list');
      if (!list) return;
      const items = Array.from(list.querySelectorAll('.song-item'));
      if (!items.length) return;
      const usePos = items.some(item => item.dataset.pos != null);
      let currentIdx = -1;
      if (usePos && currentSearchPos != null) {
        currentIdx = items.findIndex(item => item.dataset.pos === String(currentSearchPos));
      } else if (currentItem && currentIndex != null) {
        currentIdx = items.findIndex(item => Number(item.dataset.index) === currentIndex);
      }
      if (currentIdx === -1) {
        const activeEl = list.querySelector('.song-item.active');
        if (activeEl) currentIdx = items.indexOf(activeEl);
      }
      let nextIdx = (currentIdx === -1) ? (delta > 0 ? 0 : items.length - 1) : currentIdx + delta;
      nextIdx = Math.max(0, Math.min(items.length - 1, nextIdx));
      const target = items[nextIdx];
      if (!target) return;
      const idx = Number(target.dataset.index);
      if (!Number.isFinite(idx)) return;
      if (usePos) {
        const pos = Number(target.dataset.pos);
        if (Number.isFinite(pos)) currentSearchPos = pos;
        const verse = Number(target.dataset.verse);
        if (Number.isFinite(verse)) {
          activateBibleSearchResult(idx, verse);
        } else {
          selectItem(idx);
        }
      } else {
        currentSearchPos = null;
        selectItem(idx);
      }
      requestAnimationFrame(() => {
        ensureSidebarItemVisible(idx, usePos ? currentSearchPos : null);
      });
    }

    function ensureSidebarItemVisible(idx, pos = null) {
      const list = document.getElementById('song-list');
      if (!list || list.clientHeight === 0) return;
      let item = null;
      if (pos != null) item = list.querySelector(`.song-item[data-pos="${pos}"]`);
      if (!item) item = list.querySelector(`.song-item[data-index="${idx}"]`);
      if (!item) return;
      const listRect = list.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const pad = 6;
      const topDelta = itemRect.top - (listRect.top + pad);
      const bottomDelta = itemRect.bottom - (listRect.bottom - pad);
      if (topDelta < 0) list.scrollTop += topDelta;
      else if (bottomDelta > 0) list.scrollTop += bottomDelta;
    }

    /* ══════════════════════════════════════════════
       Sidebar Context Menu (Song / Bible / Setlist)
       ══════════════════════════════════════════════ */
    (function _initSidebarContextMenu() {
      const menu = document.getElementById('sidebar-context-menu');
      if (!menu) return;
      if (menu.parentElement !== document.body) document.body.appendChild(menu);

      function close() {
        menu.classList.remove('open');
        menu.setAttribute('aria-hidden', 'true');
        menu.innerHTML = '';
      }

      document.addEventListener('mousedown', (e) => {
        if (!menu.classList.contains('open')) return;
        const t = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
        if (t && typeof t.closest === 'function' && t.closest('#sidebar-context-menu')) return;
        close();
      });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
      window.addEventListener('resize', close);
      window.addEventListener('scroll', close, true);

      window._openSidebarContextMenu = function(tab, item, itemIndex, arrayIndex, x, y, contextMeta) {
        close();
        const isBible = (tab === 'bible');
        const isSong = (tab === 'songs');
        const isSchedule = (tab === 'schedule');
        const items = [];

        /* ── Common actions ── */
        if (!isSchedule) {
          items.push({ label: t('common_add_to_setlist'), icon: '+', action: () => {
            const list = isSong ? songs : (activeBibleVersion ? bibles[activeBibleVersion] : []);
            if (list[itemIndex]) {
              insertIntoSchedule({ ...list[itemIndex] }, {
                successMessage: t('setlist_added'),
                duplicateMessage: t('setlist_duplicate_moved_top')
              });
            }
            close();
          }});
        }

        if (isBible) {
          items.push({ label: t('common_project_live'), icon: '▶', action: () => {
            buttonContextTab = 'bible';
            const verseFromSearch = contextMeta && contextMeta.bibleVerse != null
              ? String(contextMeta.bibleVerse).trim()
              : '';
            if (verseFromSearch) {
              activateBibleSearchResult(itemIndex, verseFromSearch);
            } else {
              selectItem(itemIndex);
            }
            projectLive(true);
            close();
          }});
        }

        if (isSong) {
          items.push({ label: t('common_project_live'), icon: '▶', action: () => {
            buttonContextTab = 'songs';
            selectItem(itemIndex);
            projectLive(true);
            close();
          }});
          items.push({ label: t('common_rename_song'), icon: '✎', action: () => {
            const target = songs[itemIndex];
            if (!target) { close(); return; }
            showConfirm(t('common_rename_song'), t('common_enter_new_song_title'), (inputValue) => {
              renameSongTitle(itemIndex, inputValue);
            }, true, target.title || '');
            close();
          }});
        }

        if (!isSchedule) {
          items.push({ type: 'sep' });
          items.push({
            label: t('common_edit'),
            icon: '✎',
            disabled: isBible,
            action: () => {
              if (isBible) { close(); return; }
              buttonContextTab = tab;
              selectItem(itemIndex);
              close();
            }
          });
        }

        if (isSchedule) {
          items.push({ label: t('common_project_live'), icon: '▶', action: () => {
            scheduleReturnTarget = buildScheduleRestoreTarget(item);
            buttonContextTab = 'schedule';
            selectItem(arrayIndex);
            projectLive(true);
            close();
          }});
          items.push({ type: 'sep' });
          items.push({ label: t('common_move_to_top'), icon: '↑', action: () => {
            if (arrayIndex > 0) {
              const moved = schedule.splice(arrayIndex, 1)[0];
              schedule.unshift(moved);
              saveState(); saveToStorageDebounced(); renderSongs();
            }
            close();
          }});
          items.push({ label: t('common_move_to_bottom'), icon: '↓', action: () => {
            if (arrayIndex < schedule.length - 1) {
              const moved = schedule.splice(arrayIndex, 1)[0];
              schedule.push(moved);
              saveState(); saveToStorageDebounced(); renderSongs();
            }
            close();
          }});
          items.push({ type: 'sep' });
          items.push({ label: t('common_remove_from_setlist'), icon: '✕', danger: true, action: () => {
            schedule.splice(arrayIndex, 1);
            saveState(); saveToStorageDebounced(); renderSongs();
            showToast(t('setlist_removed'));
            close();
          }});
        }

        if (!isSchedule) {
          items.push({
            label: t('common_delete'),
            icon: '✕',
            danger: true,
            disabled: isBible,
            action: () => {
              if (isBible) { close(); return; }
              deleteItem(itemIndex, new MouseEvent('click'));
              close();
            }
          });
        }

        /* ── Build menu DOM ── */
        const groupTitle = document.createElement('div');
        groupTitle.className = 'sl-ctx-group-title';
        groupTitle.textContent = (item.title || 'Item').substring(0, 40);
        menu.appendChild(groupTitle);

        items.forEach(it => {
          if (it.type === 'sep') {
            const sep = document.createElement('div');
            sep.className = 'sl-ctx-sep';
            menu.appendChild(sep);
            return;
          }
          const btn = document.createElement('button');
          btn.className = 'sl-ctx-item' + (it.danger ? ' danger' : '');
          btn.textContent = it.label;
          btn.disabled = !!it.disabled;
          btn.onclick = it.action;
          menu.appendChild(btn);
        });

        /* ── Position ── */
        menu.classList.add('open');
        menu.setAttribute('aria-hidden', 'false');
        const rect = menu.getBoundingClientRect();
        const maxX = window.innerWidth - rect.width - 8;
        const maxY = window.innerHeight - rect.height - 8;
        menu.style.left = Math.max(4, Math.min(x, maxX)) + 'px';
        menu.style.top = Math.max(4, Math.min(y, maxY)) + 'px';
      };
    })();

    /* ══════════════════════════════════════════════
       Setlist rows — the reference app's Queue dock
       ══════════════════════════════════════════════
       One row anatomy for both setlist surfaces (the sidebar's Setlist tab and
       the focused Setlist workspace), so the two cannot drift apart: a drag
       handle, the entry's type mark, its reference, then the row's own
       actions. Re-ordering is the dock's too — the row follows the pointer and
       its neighbours slide out of the way, so the gap under the pointer is
       where the entry lands. */
    const SETLIST_ROW_ICON_BIBLE = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="2" width="17" height="20" rx="2.6"/><path d="M7.75 7.2h8.5"/><path d="M7.75 10.6h5.8"/><path d="M3.5 14.8h17"/></svg>';
    const SETLIST_ROW_ICON_SONG = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
    const SETLIST_ROW_ICON_HANDLE = '<svg viewBox="0 0 10 14" width="10" height="14" fill="currentColor" aria-hidden="true"><circle cx="2" cy="2" r="1.5"/><circle cx="8" cy="2" r="1.5"/><circle cx="2" cy="7" r="1.5"/><circle cx="8" cy="7" r="1.5"/><circle cx="2" cy="12" r="1.5"/><circle cx="8" cy="12" r="1.5"/></svg>';
    const SETLIST_ROW_ICON_UP = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>';
    const SETLIST_ROW_ICON_DOWN = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
    const SETLIST_ROW_ICON_PLAY = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"/></svg>';
    const SETLIST_ROW_ICON_PAUSE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
    const SETLIST_ROW_ICON_REMOVE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    const SETLIST_ROW_ICON_ALERT = '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';

    /* A verse entry carries the version it was added from; a song entry does
       not. That is the whole difference between the two rows. */
    function setlistEntryKind(entry) {
      if (!entry) return 'song';
      return (entry.version || entry._metaKind === 'bible_verse') ? 'bible' : 'song';
    }

    function setlistEntryTitle(entry) {
      const title = String((entry && entry.title) || '').trim();
      return title || 'Untitled';
    }

    /* The version a verse entry was added from can leave the machine — a
       bundled translation removed, a library deleted. The row says so in the
       slot the dock uses for the same warning, and only once the version list
       has loaded, so a slow boot cannot accuse every row. */
    function setlistEntryMissingVersion(entry) {
      if (setlistEntryKind(entry) !== 'bible') return '';
      const version = String(entry.version || '').trim();
      if (!version) return '';
      if (typeof bibles !== 'object' || !bibles) return '';
      if (!Object.keys(bibles).length) return '';
      const installed = bibles[version];
      if (Array.isArray(installed) && installed.length) return '';
      return version;
    }

    function setlistRowIsLive(entry) {
      return typeof isLive !== 'undefined' && isLive && currentItem === entry;
    }

    function buildSetlistRow(entry, index, opts = {}) {
      const kind = setlistEntryKind(entry);
      const title = setlistEntryTitle(entry);
      const total = Number.isFinite(opts.total)
        ? opts.total
        : (Array.isArray(schedule) ? schedule.length : 0);
      const live = setlistRowIsLive(entry);
      const row = document.createElement('div');
      row.className = 'song-item setlist-row' + (opts.active ? ' active' : '') + (live ? ' is-live' : '');
      row.dataset.index = String(index);
      row.dataset.setlistKind = kind;
      row.tabIndex = 0;
      row.setAttribute('role', 'listitem');
      row.setAttribute('aria-label', t('setlist_row_label')
        .replace('{title}', title)
        .replace('{kind}', kind === 'bible' ? t('setlist_kind_bible') : t('setlist_kind_song'))
        .replace('{index}', String(index + 1))
        .replace('{total}', String(total))
        + (live ? `, ${t('setlist_live')}` : ''));

      const handle = document.createElement('span');
      handle.className = 'setlist-row-handle';
      handle.title = t('setlist_drag_hint');
      handle.innerHTML = SETLIST_ROW_ICON_HANDLE;
      row.appendChild(handle);

      const mark = document.createElement('span');
      mark.className = 'setlist-row-mark';
      mark.title = kind === 'bible' ? t('setlist_kind_bible') : t('setlist_kind_song');
      mark.innerHTML = kind === 'bible' ? SETLIST_ROW_ICON_BIBLE : SETLIST_ROW_ICON_SONG;
      row.appendChild(mark);

      const ref = document.createElement('span');
      ref.className = 'setlist-row-ref';
      ref.textContent = title;
      row.appendChild(ref);

      const missing = setlistEntryMissingVersion(entry);
      if (missing) {
        const badge = document.createElement('span');
        badge.className = 'setlist-row-badge';
        badge.title = t('setlist_missing_version_hint').replace('{version}', missing);
        badge.innerHTML = SETLIST_ROW_ICON_ALERT;
        const badgeText = document.createElement('span');
        badgeText.textContent = t('setlist_missing_version').replace('{version}', missing);
        badge.appendChild(badgeText);
        row.appendChild(badge);
      }

      const actions = document.createElement('div');
      actions.className = 'setlist-row-actions';
      const addAction = (name, icon, label, extraClass) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'setlist-row-btn' + (extraClass ? ' ' + extraClass : '');
        btn.dataset.setlistAction = name;
        btn.tabIndex = -1;
        btn.title = label;
        btn.setAttribute('aria-label', label);
        btn.innerHTML = icon;
        actions.appendChild(btn);
        return btn;
      };
      const upBtn = addAction('up', SETLIST_ROW_ICON_UP, t('setlist_move_up'), 'setlist-row-btn-step');
      const downBtn = addAction('down', SETLIST_ROW_ICON_DOWN, t('setlist_move_down'), 'setlist-row-btn-step');
      const liveBtn = addAction(
        'live',
        live ? SETLIST_ROW_ICON_PAUSE : SETLIST_ROW_ICON_PLAY,
        live ? t('setlist_take_down') : t('setlist_take_live'),
        'setlist-row-btn-live'
      );

      addAction('remove', SETLIST_ROW_ICON_REMOVE, t('setlist_remove'), 'setlist-row-btn-remove');
      upBtn.disabled = index <= 0;
      downBtn.disabled = index >= total - 1;
      row.appendChild(actions);

      const selectRow = () => {
        scheduleReturnTarget = buildScheduleRestoreTarget(entry);
        buttonContextTab = 'schedule';
        selectItem(index);
        const setlistBehavior = (typeof getSetlistSettingsSnapshot === 'function')
          ? getSetlistSettingsSnapshot()
          : DEFAULT_SETLIST_SETTINGS;
        if (setlistBehavior.autoGoLiveOnSelect) projectLive(true);
      };
      const takeLive = () => {
        scheduleReturnTarget = buildScheduleRestoreTarget(entry);
        buttonContextTab = 'schedule';
        selectItem(index);
        projectLive(true);
      };

      row.addEventListener('click', (event) => {
        if (event.target && event.target.closest && event.target.closest('[data-setlist-action]')) return;
        selectRow();
      });
      row.addEventListener('dblclick', (event) => {
        if (event.target && event.target.closest && event.target.closest('[data-setlist-action]')) return;
        takeLive();
      });
      row.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (typeof window._openSidebarContextMenu !== 'function') return;
        window._openSidebarContextMenu('schedule', entry, index, index, event.clientX, event.clientY);
      });
      actions.addEventListener('click', (event) => {
        const btn = event.target && event.target.closest ? event.target.closest('[data-setlist-action]') : null;
        if (!btn || btn.disabled) return;
        event.stopPropagation();
        const name = btn.dataset.setlistAction;
        if (name === 'up') moveSetlistEntry(index, index - 1, { focus: row.parentElement && row.parentElement.id ? `#${row.parentElement.id}` : null });
        else if (name === 'down') moveSetlistEntry(index, index + 1, { focus: row.parentElement && row.parentElement.id ? `#${row.parentElement.id}` : null });
        else if (name === 'live') {
          /* Read at the press, not at the paint: the panel can be taken down
             from the footer while this row is on screen. */
          if (setlistRowIsLive(entry)) clearOutput();
          else takeLive();
          renderSongs();
        } else if (name === 'remove') removeFromSet(index, event);
      });
      return row;
    }

    /* One move, whichever surface asked for it: the sidebar tab and the
       focused workspace both read the same schedule array. */
    function moveSetlistEntry(from, to, opts = {}) {
      if (!Array.isArray(schedule)) return false;
      if (!Number.isFinite(from) || !Number.isFinite(to)) return false;
      if (from === to || from < 0 || to < 0 || from >= schedule.length || to >= schedule.length) return false;
      const [moved] = schedule.splice(from, 1);
      schedule.splice(to, 0, moved);
      saveState();
      saveToStorageDebounced();
      renderSongs();
      if (opts.focus) {
        /* A timer, not a frame: with the output window in front this window is
           hidden and Chromium stops requestAnimationFrame, which would leave
           the keyboard with nowhere to land. The row is looked up again
           because the render above replaced the list's children. */
        const root = String(opts.focus);
        setTimeout(() => {
          const row = document.querySelector(`${root} .setlist-row[data-index="${to}"]`);
          if (row) row.focus();
        }, 0);
      }
      return true;
    }

    function buildSetlistEmptyState() {
      const empty = document.createElement('div');
      empty.className = 'setlist-empty';
      const text = document.createElement('span');
      text.className = 'setlist-empty-text';
      const parts = t('setlist_empty').split('{plus}');
      text.appendChild(document.createTextNode(parts[0] || ''));
      const plus = document.createElement('strong');
      plus.className = 'setlist-empty-plus';
      plus.textContent = '+';
      text.appendChild(plus);
      text.appendChild(document.createTextNode(parts[1] || ''));
      empty.appendChild(text);
      const drop = document.createElement('span');
      drop.className = 'setlist-empty-drop';
      drop.textContent = t('setlist_drop_here');
      empty.appendChild(drop);
      return empty;
    }

    /* The dock's re-order: press a row, and once the pointer has travelled
       past a few pixels the row follows it while its neighbours slide out of
       the way. The row under the pointer's centre is the row it would swap
       with, so the drop lands where the gap is. */
    function bindSetlistReorder(container) {
      if (!container || container.dataset.setlistReorderBound === '1') return;
      container.dataset.setlistReorderBound = '1';
      let drag = null;

      const rowsIn = () => Array.from(container.querySelectorAll('.setlist-row'));

      const clearDragStyles = () => {
        rowsIn().forEach((row) => {
          row.style.transform = '';
          row.classList.remove('setlist-row-dragging');
        });
      };

      const prefersReducedMotion = () => {
        try {
          return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        } catch (_) {
          return false;
        }
      };

      const paint = () => {
        if (!drag) return;
        /* With motion turned down the rows stay put and the drop still lands
           where the pointer is: the gap is the feedback, not the slide. */
        if (prefersReducedMotion()) return;
        const list = rowsIn();
        const gap = parseFloat(getComputedStyle(container).rowGap || '0') || 0;
        const shift = drag.itemHeight + gap;
        list.forEach((row, index) => {
          if (index === drag.startIndex) {
            row.style.transform = `translateY(${drag.deltaY}px) scale(1.015)`;
            return;
          }
          if (drag.startIndex < drag.overIndex && index > drag.startIndex && index <= drag.overIndex) {
            row.style.transform = `translateY(-${shift}px)`;
          } else if (drag.startIndex > drag.overIndex && index < drag.startIndex && index >= drag.overIndex) {
            row.style.transform = `translateY(${shift}px)`;
          } else {
            row.style.transform = '';
          }
        });
      };

      /* Where focus goes back to after a move: the list this binding owns. */
      const focusRoot = container.id ? `#${container.id}` : null;

      container.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        const target = event.target;
        if (!target || typeof target.closest !== 'function') return;
        if (target.closest('button, input, textarea, a, select')) return;
        const row = target.closest('.setlist-row');
        if (!row || !container.contains(row)) return;
        const list = rowsIn();
        const startIndex = list.indexOf(row);
        if (startIndex < 0) return;
        const rects = list.map((el) => {
          const rect = el.getBoundingClientRect();
          return { height: rect.height, center: rect.top + rect.height / 2 };
        });
        drag = {
          startIndex,
          startY: event.clientY,
          rects,
          itemHeight: rects[startIndex] ? rects[startIndex].height : 34,
          overIndex: startIndex,
          deltaY: 0,
          moved: false,
          row
        };

        const onMove = (moveEvent) => {
          if (!drag) return;
          const deltaY = moveEvent.clientY - drag.startY;
          if (!drag.moved && Math.abs(deltaY) > 3) {
            drag.moved = true;
            drag.row.classList.add('setlist-row-dragging');
            container.classList.add('setlist-reordering');
          }
          if (!drag.moved) return;
          moveEvent.preventDefault();
          const anchor = drag.rects[drag.startIndex] ? drag.rects[drag.startIndex].center : 0;
          const currentCenter = anchor + deltaY;
          let overIndex = drag.startIndex;
          let minDiff = Infinity;
          drag.rects.forEach((rect, index) => {
            const diff = Math.abs(rect.center - currentCenter);
            if (diff < minDiff) {
              minDiff = diff;
              overIndex = index;
            }
          });
          drag.deltaY = deltaY;
          drag.overIndex = overIndex;
          paint();
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          const info = drag;
          drag = null;
          container.classList.remove('setlist-reordering');
          if (!info) return;
          clearDragStyles();
          if (info.moved && info.overIndex !== info.startIndex) {
            moveSetlistEntry(info.startIndex, info.overIndex, { focus: focusRoot });
          }
        };

        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      });

      /* The same move without a pointer: a focused row walks up and down the
         list with the arrows, takes itself live with Enter and leaves with
         Delete. The keys stop here so the panel's slide shortcuts do not also
         fire. */
      container.addEventListener('keydown', (event) => {
        const target = event.target;
        if (!target || typeof target.closest !== 'function') return;
        const row = target.closest('.setlist-row');
        if (!row || !container.contains(row)) return;
        const list = rowsIn();
        const index = list.indexOf(row);
        if (index < 0) return;
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          const to = index + (event.key === 'ArrowUp' ? -1 : 1);
          if (to < 0 || to >= list.length) return;
          event.preventDefault();
          event.stopPropagation();
          moveSetlistEntry(index, to, { focus: focusRoot });
          return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          row.click();
          return;
        }
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          event.stopPropagation();
          removeFromSet(index, event);
        }
      });
    }

    /* A verse dragged out of the Bible list shows where it will land: the
       dock's accent bar in the gap, and the empty state says what a drop
       there does. The drop itself belongs to bindBibleVerseDropTarget. */
    function bindSetlistDropIndicator(container) {
      if (!container || container.dataset.setlistDropBound === '1') return;
      container.dataset.setlistDropBound = '1';
      let bar = null;

      const emptyState = () => container.querySelector('.setlist-empty');

      const hide = () => {
        if (bar) {
          bar.remove();
          bar = null;
        }
        const empty = emptyState();
        if (empty) empty.classList.remove('is-drop');
      };

      const show = (index) => {
        const list = Array.from(container.querySelectorAll('.setlist-row'));
        if (!bar) {
          bar = document.createElement('div');
          bar.className = 'setlist-drop-bar';
          bar.setAttribute('aria-hidden', 'true');
        }
        const before = list[index] || null;
        if (before) container.insertBefore(bar, before);
        else container.appendChild(bar);
      };

      container.addEventListener('dragover', (event) => {
        if (typeof isBibleVerseDrag !== 'function' || !isBibleVerseDrag(event)) return;
        const empty = emptyState();
        if (empty) {
          empty.classList.add('is-drop');
          return;
        }
        const list = Array.from(container.querySelectorAll('.setlist-row'));
        const y = event.clientY;
        let index = list.length;
        for (let i = 0; i < list.length; i += 1) {
          const rect = list[i].getBoundingClientRect();
          if (y < rect.top + rect.height / 2) {
            index = i;
            break;
          }
        }
        show(index);
      });
      container.addEventListener('dragleave', (event) => {
        if (event && event.target !== container) return;
        hide();
      });
      container.addEventListener('drop', hide);
      container.addEventListener('dragend', hide);
    }

    function renderSongs() {
      const list = document.getElementById('song-list');
      if (!list) return;
      const qRaw = document.getElementById('song-search').value || "";
      const q = normalizeSearchText(qRaw);
      list.replaceChildren();
      list._navMirrorItems = [];
      if (sidebarTab === 'bible' && qRaw.trim().length >= 2 && !isBibleReferenceQuery(qRaw)) {
        renderBibleSearchResults(qRaw);
        return;
      }
      currentSearchPos = null;
      let displayList = getButtonContextList();
      let displayIndices = null;
      if (buttonContextTab === 'bible' && sidebarTab === 'bible') {
        const selectedBook = document.getElementById('bible-book-select')?.value || '';
        const bookKey = normalizeBookName(selectedBook);
        if (bookKey) {
          const filtered = [];
          const indices = [];
          displayList.forEach((item, idx) => {
            const itemBook = item?.book || extractBookAndChapter(item).book;
            if (normalizeBookName(itemBook) === bookKey) {
              filtered.push(item);
              indices.push(idx);
            }
          });
          displayList = filtered;
          displayIndices = indices;
        }
      }
      const frag = document.createDocumentFragment();
      const navMirrorItems = [];
      const isScheduleUi = (sidebarTab === 'schedule' && buttonContextTab === 'schedule');
      displayList.forEach((s, i) => {
        if (q && !getItemSearchableText(s).includes(q)) return;
        const itemIndex = (sidebarTab === 'bible' && displayIndices) ? displayIndices[i] : i;
        if (isScheduleUi) {
          const row = buildSetlistRow(s, itemIndex, {
            active: currentItem === s,
            total: Array.isArray(schedule) ? schedule.length : displayList.length
          });
          navMirrorItems.push({
            row,
            title: s.title || '',
            snippet: '',
            active: currentItem === s,
            activate: () => row.click(),
            contextMenu: (clientX, clientY) => {
              if (typeof window._openSidebarContextMenu !== 'function') return;
              window._openSidebarContextMenu('schedule', s, itemIndex, itemIndex, clientX, clientY);
            }
          });
          frag.appendChild(row);
          return;
        }
        const div = document.createElement('div');
        div.className = 'song-item' + (currentItem === s ? ' active' : '');
        div.dataset.index = String(itemIndex);
        const left = document.createElement('span');
        left.textContent = s.title;
        const right = document.createElement('div');
        right.style.display = 'flex';
        right.style.alignItems = 'center';
        const add = document.createElement('span');
        add.style.color = 'var(--success)'; add.style.marginRight = '12px'; add.style.cursor = 'pointer'; add.textContent = '+';
        add.onclick = (e) => addToSet(itemIndex, e);
        right.appendChild(add);
        if (sidebarTab !== 'bible') {
          const del = document.createElement('span');
          del.style.cursor = 'pointer'; del.textContent = '✕';
          del.onclick = (e) => deleteItem(itemIndex, e);
          right.appendChild(del);
        }
        div.appendChild(left);
        div.appendChild(right);
        div.onclick = () => {
          buttonContextTab = sidebarTab;
          selectItem(itemIndex);
        };
        /* ── Right-click context menu ── */
        div.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (typeof window._openSidebarContextMenu !== 'function') return;
          window._openSidebarContextMenu(sidebarTab, s, itemIndex, i, e.clientX, e.clientY);
        });
        navMirrorItems.push({
          row: div,
          title: s.title || '',
          snippet: '',
          active: currentItem === s,
          activate: () => {
            buttonContextTab = sidebarTab;
            selectItem(itemIndex);
          },
          contextMenu: (clientX, clientY) => {
            if (typeof window._openSidebarContextMenu !== 'function') return;
            window._openSidebarContextMenu(sidebarTab, s, itemIndex, i, clientX, clientY);
          }
        });
        frag.appendChild(div);
      });
      /* An empty setlist says what to do about it, and takes a verse dropped
         on it — the dock's empty state, in this panel's words. */
      if (isScheduleUi && !frag.childNodes.length && !(Array.isArray(schedule) && schedule.length)) {
        frag.appendChild(buildSetlistEmptyState());
      }
      list.appendChild(frag);
      list._navMirrorItems = navMirrorItems;
      if (typeof window._refreshNavMirrorResults === 'function') {
        window._refreshNavMirrorResults();
      }
      if (isScheduleUi) {
        list.dataset.setlist = '1';
        list.setAttribute('role', 'list');
        bindSetlistReorder(list);
        bindSetlistDropIndicator(list);
      } else if (list.dataset.setlist) {
        delete list.dataset.setlist;
        list.removeAttribute('role');
      }
      /* The sidebar's setlist takes a verse dragged out of the Bible list too. */
      if (sidebarTab === 'schedule' && typeof bindBibleVerseDropTarget === 'function') {
        bindBibleVerseDropTarget(list, (event) => (
          typeof scheduleDropIndexFrom === 'function'
            ? scheduleDropIndexFrom(event, '.setlist-row')
            : null
        ));
      }
      /* The setlist is a tab, not a panel beside the verses, so the one place a
         verse can always be dragged to is the tab that holds it. */
      if (typeof bindBibleVerseDropTarget === 'function') {
        bindBibleVerseDropTarget(document.querySelector('#page-nav-bar [data-side-tab="schedule"]'), () => null);
      }
      renderFocusedMainPanel();
    }

    /* ── Bible import ────────────────────────────────────────
     * The formats, the detection and the refusals live in js/shared/bible-import.js
     * so the panel and scripts/verify-bible-import.cjs run the same code. What is
     * here is the panel's half: reading the file's bytes, handing the importer what
     * it knows about the versions already installed, and storing what comes back. */
    const BIBLE_IMPORT_FORMATS = new Set(['access', 'sqlite', 'legacy-ewb', 'xml', 'osis', 'usfm', 'json', 'csv', 'empty', 'not-sqlite', 'not-ewb', 'not-access']);

    function bibleImportApi() {
      return (typeof window !== 'undefined' && window.BSPBibleImport) || null;
    }

    function bundledBibleIds() {
      return new Set(Object.keys(bibles).filter((id) => isBundledBibleVersion(id)));
    }

    function existingBibleVersions() {
      const bundled = bundledBibleIds();
      return Object.keys(bibles).map((id) => ({
        id,
        name: bibleVersionTitle(id),
        isUser: !bundled.has(id)
      }));
    }

    async function readFileBytes(file) {
      if (typeof file.arrayBuffer === 'function') return new Uint8Array(await file.arrayBuffer());
      return new TextEncoder().encode(await file.text());
    }

    /* The two container readers the importer cannot carry itself: SQLite is read
       in the page, and a BibleShow Access library needs the desktop app's Node
       side. A reader that is not there leaves the importer to refuse the file by
       name rather than fail silently. */
    function bibleImportReaders() {
      const readers = {};
      if (window.BSPBibleSqlite && typeof window.BSPBibleSqlite.readSqliteTables === 'function') {
        readers.readSqlite = (bytes) => window.BSPBibleSqlite.readSqliteTables(bytes);
      }
      if (window.BSPDesktop && typeof window.BSPDesktop.parseAccessBible === 'function') {
        readers.readAccess = async (bytes) => {
          const result = await window.BSPDesktop.parseAccessBible(bytes);
          if (!result) return null;
          if (result.error) throw new Error(result.error);
          return result;
        };
      }
      return readers;
    }

    async function importBibleBytes(file, bytes, overwrite) {
      const api = bibleImportApi();
      if (!api) return { ok: false, error: 'The Bible importer is not loaded, so that file cannot be read.' };
      const result = await api.importBibleBytes(bytes, file.name, {
        existingVersions: existingBibleVersions(),
        bundledIds: bundledBibleIds(),
        overwrite: Boolean(overwrite),
        ...bibleImportReaders()
      });
      if (!result.ok || result.exists) return result;

      const meta = {
        displayName: result.versionName,
        abbreviation: result.abbreviation,
        language: result.language,
        format: result.format,
        sourceFile: file.name,
        importedAt: Date.now(),
        localizedBookNames: result.localizedBookNames,
        /* The notable part of the canon report, not the list of books a partial
           library does not carry: that is 64 names on every New Testament-only
           import and nothing an operator acts on. */
        canon: result.canon ? {
          books: result.canon.books,
          apocrypha: result.canon.apocrypha,
          unknown: result.canon.unknown,
          duplicates: result.canon.duplicates,
          warnings: result.canon.warnings
        } : null,
        licensing: result.licensing
      };
      bibles[result.versionId] = result.chapters;
      bibleVersionMeta[result.versionId] = meta;
      clearBibleSearchCache(result.versionId);
      if (!activeBibleVersion || !bibles[activeBibleVersion]) activeBibleVersion = result.versionId;
      try {
        await idbPut(STORE_BIBLES, buildBibleRecord(result.versionId, result.chapters, { isNew: true, meta }));
      } catch (error) {
        console.error('Bible import persist failed', error);
        result.persistFailed = true;
      }
      return result;
    }

    function bibleImportNotice(result) {
      const notes = [];
      if (result.licensing && result.licensing.warnings && result.licensing.warnings.length) {
        notes.push(result.licensing.warnings[0]);
      }
      if (result.canon && result.canon.warnings && result.canon.warnings.length) {
        notes.push(result.canon.warnings[0]);
      }
      return notes.join(' ');
    }

    function configureImportAccept() {
      const input = document.getElementById('import-file');
      if (!input) return;
      // OBS/CEF has inconsistent behavior with mixed extension filters.
      // Show all files in picker, then enforce allowed extensions in handleImport().
      input.accept = '';
    }

    function triggerImport() {
      if ((typeof sidebarTab !== 'undefined' && sidebarTab === 'media') || document.body.dataset.sidebarTab === 'media') {
        if (window.bspMedia && typeof window.bspMedia.openFilePicker === 'function') {
          window.bspMedia.openFilePicker();
        } else {
          const mediaInput = document.getElementById('media-file-input');
          if (mediaInput) mediaInput.click();
        }
        return;
      }
      /* The Bible tab gets its own picker, filtered to the formats a Bible comes
         in. The filter is a convenience only: what a file is, is decided by its
         bytes, so a picker that ignores the filter still imports correctly. */
      if ((typeof sidebarTab !== 'undefined' && sidebarTab === 'bible') || document.body.dataset.sidebarTab === 'bible') {
        const bibleInput = document.getElementById('bible-import-file');
        if (bibleInput) {
          bibleInput.click();
          return;
        }
      }
      configureImportAccept();
      document.getElementById('import-file').click();
    }

    async function handleImport(input) {
      let importedAnyBible = false;
      let importedCount = 0;
      let skippedUnsupported = 0;
      let hadImportError = false;
      let hadBiblePersistError = false;
      const refusals = [];
      const notes = [];
      const api = bibleImportApi();
      const biblePicker = Boolean(input && input.id === 'bible-import-file');

      for (const file of input.files) {
        try {
          const name = file.name.toLowerCase();
          const bytes = await readFileBytes(file);
          const detected = api ? api.detectFormat(bytes, file.name) : { format: 'unknown' };

          if (api && (BIBLE_IMPORT_FORMATS.has(detected.format) || (biblePicker && detected.format === 'unknown'))) {
            const result = await importBibleBytes(file, bytes, false);
            if (!result.ok) {
              refusals.push(result.error);
              continue;
            }
            if (result.exists) {
              showConfirm('Version Exists', `Version "${result.versionName}" already exists. Replace?`, async () => {
                const replaced = await importBibleBytes(file, bytes, true);
                if (!replaced.ok) {
                  showToast(replaced.error, 7000);
                  return;
                }
                saveState();
                renderVersionBar();
                updateBibleLists();
                renderSongs();
                ensureSelectionFallback();
                saveToStorageDebounced();
                try {
                  await flushAppState();
                  showToast(t('bible_version_imported'));
                } catch (e) {
                  console.error('Bible import persist failed', e);
                  showToast(t('bible_import_persist_failed'));
                }
              });
              continue;
            }
            if (result.persistFailed) hadBiblePersistError = true;
            const notice = bibleImportNotice(result);
            if (notice) notes.push(notice);
            importedAnyBible = true;
            importedCount += 1;
            renderVersionBar();
            updateBibleLists();
          } else if (name.endsWith('.txt')) {
            const text = await file.text();
            const title = file.name.split('.')[0];
            const newSong = {
              id: createId('song', title),
              title,
              content: text,
              text,
              translatedLyrics: '',
              translationLanguage: getSongBilingualSettings().targetLanguage,
              translationStatus: 'idle',
              translationLocked: false,
              translatedAt: 0,
              translationHash: computeTranslationHash(text, getSongBilingualSettings().targetLanguage),
              searchableText: normalizeSearchText(`${title}\n${text}`),
              createdAt: Date.now(),
              updatedAt: Date.now()
            };
            songs.push(newSong);
            idbPut(STORE_SONGS, buildSongRecord(newSong, { isNew: true })).catch(() => {});
            maybeTranslateImportedSong(newSong);
            importedCount += 1;
          } else {
            skippedUnsupported += 1;
            continue;
          }
        } catch (e) {
          hadImportError = true;
          console.error('Import failed for file', file && file.name ? file.name : '(unknown file)', e);
        }
      }
      saveState();
      saveToStorageDebounced();
      if (importedAnyBible) {
        try { await flushAppState(); } catch (_) {}
      }
      if (hadBiblePersistError) {
        showToast(t('bible_import_persist_failed'));
      }
      if (hadImportError) {
        showToast(t('import_failed'));
      }
      if (skippedUnsupported > 0) {
        showToast(t('import_skipped_unsupported').replace('{count}', String(skippedUnsupported)));
      }
      renderSongs();
      ensureSelectionFallback();
      input.value = "";
      /* A refusal names what the file was and why it failed, so it is shown as it
         is written rather than folded into one "unsupported" count. */
      if (refusals.length) {
        const message = refusals.length === 1
          ? refusals[0]
          : `${refusals[0]} (${refusals.length - 1} more file(s) refused.)`;
        showToast(message, 8000);
        return;
      }
      if (importedCount > 0) {
        showToast(notes.length
          ? `${importedCount === 1 ? t('import_file_imported') : t('import_files_imported').replace('{count}', String(importedCount))} ${notes[0]}`
          : (importedCount === 1
            ? t('import_file_imported')
            : t('import_files_imported').replace('{count}', String(importedCount))), notes.length ? 8000 : 3000);
      } else if (!skippedUnsupported) {
        showToast(t('common_no_file_selected'));
      }
    }

    function formatBackupFilename(date) {
      const d = date || new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
      return `BibleSongPro_Backup_${stamp}.json`;
    }

    function mergeAppStateWithDefaults(raw) {
      const base = buildDefaultAppState();
      const next = (raw && typeof raw === 'object') ? raw : {};
      const nextUi = next.ui || {};
      const nextSearchText = nextUi.searchText;
      const mergedSearchText = { ...DEFAULT_SEARCH_QUERIES };
      if (nextSearchText && typeof nextSearchText === 'object' && !Array.isArray(nextSearchText)) {
        SEARCH_TABS.forEach(tab => {
          if (nextSearchText[tab] != null) mergedSearchText[tab] = String(nextSearchText[tab]);
        });
      } else if (typeof nextSearchText === 'string') {
        SEARCH_TABS.forEach(tab => {
          mergedSearchText[tab] = nextSearchText;
        });
      }
      const mergedUi = {
        ...base.ui,
        ...nextUi,
        searchText: mergedSearchText,
        bibleRecentRefs: sanitizeBibleRefEntries(nextUi.bibleRecentRefs, MAX_BIBLE_RECENT_REFS),
        biblePinnedRefs: sanitizeBibleRefEntries(nextUi.biblePinnedRefs, MAX_BIBLE_PINNED_REFS),
        focusedWorkspaceControls: nextUi.focusedWorkspaceControls || base.ui.focusedWorkspaceControls
      };
      return {
        ...base,
        ...next,
        mode: { ...base.mode, ...(next.mode || {}) },
        songNav: { ...base.songNav, ...(next.songNav || {}) },
        bibleNav: { ...base.bibleNav, ...(next.bibleNav || {}) },
        live: { ...base.live, ...(next.live || {}) },
        audioMixer: { ...base.audioMixer, ...(next.audioMixer || {}) },
        ui: mergedUi
      };
    }

    function coerceSongRecord(raw) {
      if (!raw) return null;
      const text = raw.text || raw.content || '';
      const seed = {
        id: raw.id,
        title: raw.title || raw.name || '',
        text,
        content: text,
        translatedLyrics: raw.translatedLyrics || '',
        translationLanguage: raw.translationLanguage || '',
        translationStatus: raw.translationStatus || 'idle',
        translationLocked: !!raw.translationLocked,
        translatedAt: raw.translatedAt || 0,
        translationHash: raw.translationHash || '',
        bilingualEnabled: !!raw.bilingualEnabled,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt
      };
      if (!seed.title && !seed.text) return null;
      const record = buildSongRecord(seed, { isNew: false });
      if (raw.searchableText) record.searchableText = raw.searchableText;
      if (Array.isArray(raw.normalizedLines)) record.normalizedLines = raw.normalizedLines;
      if (raw.createdAt) record.createdAt = raw.createdAt;
      if (raw.updatedAt) record.updatedAt = raw.updatedAt;
      return record;
    }

    function coerceBibleRecord(raw) {
      if (!raw) return null;
      const id = raw.id || raw.name;
      if (!id) return null;
      if (Array.isArray(raw.parsedData)) {
        return {
          id,
          name: raw.name || id,
          parsedData: raw.parsedData,
          searchableText: raw.searchableText || normalizeSearchText(raw.name || id),
          createdAt: raw.createdAt || Date.now(),
          updatedAt: raw.updatedAt || Date.now()
        };
      }
      if (raw.xmlText) {
        try {
          const xml = new DOMParser().parseFromString(raw.xmlText, "text/xml");
          const parsed = parseBible(xml, raw.name || id);
          return buildBibleRecord(raw.name || id, parsed, { isNew: false, createdAt: raw.createdAt || null });
        } catch (e) {
          return null;
        }
      }
      return null;
    }

    function normalizeSongRecords(raw) {
      if (Array.isArray(raw)) return raw.map(coerceSongRecord).filter(Boolean);
      if (raw && typeof raw === 'object') {
        return Object.values(raw).map(coerceSongRecord).filter(Boolean);
      }
      return [];
    }

    function normalizeBibleRecords(raw) {
      if (Array.isArray(raw)) return raw.map(coerceBibleRecord).filter(Boolean);
      if (raw && typeof raw === 'object') {
        const out = [];
        Object.entries(raw).forEach(([id, value]) => {
          if (Array.isArray(value)) {
            out.push(buildBibleRecord(id, value, { isNew: false }));
          } else if (value && typeof value === 'object') {
            out.push(coerceBibleRecord({ id, ...value }));
          }
        });
        return out.filter(Boolean);
      }
      return [];
    }

    function safeStringify(value) {
      try {
        return JSON.stringify(value, null, 2);
      } catch (e) {
        return JSON.stringify(value, (key, val) => {
          if (typeof val === 'function') return undefined;
          if (val && val.nodeType) return undefined;
          if (typeof val === 'bigint') return val.toString();
          if (val instanceof Map) return Array.from(val.entries());
          if (val instanceof Set) return Array.from(val.values());
          return val;
        }, 2);
      }
    }

    function showObsBackupOverlay(filename, json) {
      const isObsBrowserSource = !!window.obsstudio;
      const existing = document.getElementById('obs-backup-overlay');
      if (existing) existing.remove();
      const overlay = document.createElement('div');
      overlay.id = 'obs-backup-overlay';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,0.72);display:flex;align-items:center;justify-content:center;padding:16px;';
      const panel = document.createElement('div');
      panel.style.cssText = 'width:min(980px,96vw);max-height:92vh;background:#0f1117;border:1px solid rgba(255,255,255,0.16);border-radius:10px;display:flex;flex-direction:column;overflow:hidden;';
      const header = document.createElement('div');
      header.style.cssText = 'padding:10px 12px;border-bottom:1px solid rgba(255,255,255,0.12);display:flex;align-items:center;gap:8px;color:#e8ecf5;font:600 12px/1.2 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;';
      header.textContent = t('backup_json_title').replace('{filename}', filename);
      const btnWrap = document.createElement('div');
      btnWrap.style.cssText = 'margin-left:auto;display:flex;gap:8px;';
      const btnCopy = document.createElement('button');
      btnCopy.type = 'button';
      btnCopy.textContent = 'Copy';
      btnCopy.style.cssText = 'padding:6px 10px;font-size:11px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:#1b2030;color:#fff;cursor:pointer;';
      const btnSave = document.createElement('button');
      btnSave.type = 'button';
      btnSave.textContent = 'Save .json';
      btnSave.style.cssText = btnCopy.style.cssText;
      const btnClose = document.createElement('button');
      btnClose.type = 'button';
      btnClose.textContent = 'Close';
      btnClose.style.cssText = 'padding:6px 10px;font-size:11px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:#2a1520;color:#fff;cursor:pointer;';
      btnWrap.appendChild(btnCopy);
      btnWrap.appendChild(btnSave);
      btnWrap.appendChild(btnClose);
      header.appendChild(btnWrap);
      const body = document.createElement('div');
      body.style.cssText = 'padding:10px;display:flex;flex-direction:column;gap:8px;';
      const hint = document.createElement('div');
      hint.style.cssText = 'color:#c7d2ea;font:500 11px/1.3 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;';
      hint.textContent = isObsBrowserSource
        ? t('backup_overlay_obs_hint')
        : t('backup_overlay_save_hint');
      const ta = document.createElement('textarea');
      ta.readOnly = true;
      ta.value = json;
      ta.style.cssText = 'width:100%;height:min(72vh,640px);resize:vertical;background:#080b12;color:#eaf0ff;border:1px solid rgba(255,255,255,0.14);border-radius:8px;padding:10px;font:12px/1.35 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;';
      body.appendChild(hint);
      body.appendChild(ta);
      panel.appendChild(header);
      panel.appendChild(body);
      overlay.appendChild(panel);
      document.body.appendChild(overlay);
      ta.focus();
      ta.select();

      const close = () => overlay.remove();
      btnClose.onclick = close;
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close();
      });
      btnCopy.onclick = async () => {
        let ok = false;
        if (navigator.clipboard?.writeText) {
          try {
            await navigator.clipboard.writeText(json);
            ok = true;
          } catch (_) {}
        }
        if (!ok) {
          try {
            ta.focus();
            ta.select();
            ok = !!document.execCommand('copy');
          } catch (_) {}
        }
        showToast(ok ? 'Backup copied to clipboard' : t('common_copy_failed'));
      };
      btnSave.onclick = async () => {
        try {
          const payload = ta && typeof ta.value === 'string' ? ta.value : json;
          if (typeof window.showSaveFilePicker === 'function') {
            try {
              const handle = await window.showSaveFilePicker({
                suggestedName: filename,
                types: [{
                  description: 'JSON Backup',
                  accept: { 'application/json': ['.json'] }
                }]
              });
              if (handle && typeof handle.createWritable === 'function') {
                const writable = await handle.createWritable();
                const encoded = new TextEncoder().encode(payload);
                await writable.write(encoded);
                await writable.close();
                if (typeof handle.getFile === 'function') {
                  const savedFile = await handle.getFile();
                  if (!savedFile || !savedFile.size) {
                    throw new Error('Saved file is empty');
                  }
                }
                showToast(t('backup_saved'));
                return;
              }
            } catch (pickerErr) {
              if (pickerErr && (pickerErr.name === 'AbortError' || pickerErr.code === 20)) return;
              console.warn('Backup overlay: save picker failed, falling back', pickerErr);
            }
          }
          let saved = false;
          try {
            const dataUrl = 'data:application/octet-stream;charset=utf-8,' + encodeURIComponent(payload);
            const link = document.createElement('a');
            link.href = dataUrl;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
            saved = true;
          } catch (dataErr) {
            console.warn('Backup overlay: data URI download failed', dataErr);
          }
          if (!saved) {
            try {
              const blob = new Blob([payload], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = filename;
              document.body.appendChild(link);
              link.click();
              link.remove();
              setTimeout(() => URL.revokeObjectURL(url), 30000);
              saved = true;
            } catch (blobErr) {
              console.warn('Backup overlay: blob download failed', blobErr);
            }
          }
          if (saved) {
            showToast(t('backup_save_triggered_downloads'));
          } else {
            let copied = false;
            if (navigator.clipboard?.writeText) {
              try { await navigator.clipboard.writeText(payload); copied = true; } catch (_) {}
            }
            showToast(copied ? t('backup_save_failed_clipboard_fallback') : t('backup_save_failed'));
          }
        } catch (_) {
          showToast(t('backup_save_failed'));
        }
      };
    }

    async function exportBackup() {
      try {
        const filename = formatBackupFilename(new Date());
        let saveHandle = null;
        const isObsBrowserSource = !!(window.obsstudio && !(window.BSPDesktop && typeof window.BSPDesktop.saveRecordingFile === 'function'));
        if (typeof window.showSaveFilePicker === 'function') {
          try {
            saveHandle = await window.showSaveFilePicker({
              suggestedName: filename,
              types: [{
                description: 'JSON Backup',
                accept: { 'application/json': ['.json'] }
              }]
            });
          } catch (pickErr) {
            // User-cancel should not show a failure toast.
            if (pickErr && (pickErr.name === 'AbortError' || pickErr.code === 20)) return;
            console.warn('Backup export: save picker unavailable/fallback', pickErr);
          }
        }
        let dbOk = true;
        await openDb().catch(err => {
          console.error('Backup export: openDb failed', err);
          dbPromise = null;
          dbOk = false;
        });
        let songRecords = [];
        let bibleRecords = [];
        let stateEntry = null;
        if (dbOk) {
          try {
            const results = await Promise.all([
              dbGetAll(STORE_SONGS),
              dbGetAll(STORE_BIBLES),
              idbGet(STORE_STATE, 'appState')
            ]);
            songRecords = results[0] || [];
            bibleRecords = results[1] || [];
            stateEntry = results[2] || null;
          } catch (e) {
            console.error('Backup export: IndexedDB read failed', e);
            dbOk = false;
          }
        }
        if (!dbOk) {
          console.warn('Backup export: falling back to in-memory data');
        }
        if (!songRecords.length && songs.length) {
          songRecords = songs.map(coerceSongRecord).filter(Boolean);
        }
        if (!bibleRecords.length && Object.keys(bibles).length) {
          bibleRecords = Object.keys(bibles).map(name => buildBibleRecord(name, bibles[name] || [], { isNew: false })).filter(Boolean);
        }
        if (stateReady && appState) {
          syncAppStateFromUi();
        }
        const stateValue = appState || ((stateEntry && stateEntry.value) ? stateEntry.value : buildDefaultAppState());
        const settings = (stateValue.settings && typeof stateValue.settings === 'object') ? stateValue.settings : {};
        if (bgUploadDataUrl != null) settings.bgUploadDataUrl = bgUploadDataUrl;
        if (bgVideoUploadDataUrl != null) settings.bgVideoUploadDataUrl = bgVideoUploadDataUrl;
        const backup = {
          app: 'Bible Song Pro',
          backupVersion: 1,
          exportedAt: new Date().toISOString(),
          data: {
            songs: songRecords,
            bibles: bibleRecords,
            appState: stateValue,
            settings,
            ltStyles: settings.ltStyles || ltStyles,
            customFonts: settings.customFonts || customFonts,
            presets: Array.isArray(stateValue.presets) ? stateValue.presets : presets,
            extra: {
              backgroundUploads: {
                bgUploadDataUrl: bgUploadDataUrl || '',
                bgVideoUploadDataUrl: bgVideoUploadDataUrl || ''
              }
            }
          }
        };
        const json = safeStringify(backup);
        if (!json) throw new Error('Backup stringify failed');
        if (saveHandle) {
          try {
            const writable = await saveHandle.createWritable();
            const encoded = new TextEncoder().encode(json);
            await writable.write(encoded);
            await writable.close();
            if (typeof saveHandle.getFile === 'function') {
              const savedFile = await saveHandle.getFile();
              if (!savedFile || !savedFile.size) {
                throw new Error('Saved file is empty');
              }
            }
            showToast(t('backup_exported'));
            return;
          } catch (saveErr) {
            console.error('Backup export: save picker write failed, falling back', saveErr);
          }
        }
        if (isObsBrowserSource) {
          let copied = false;
          if (navigator.clipboard?.writeText) {
            try {
              await navigator.clipboard.writeText(json);
              copied = true;
            } catch (clipErr) {
              console.error('Backup export: OBS clipboard fallback failed', clipErr);
            }
          }
          showObsBackupOverlay(filename, json);
          if (copied) {
            showToast(t('backup_ready_viewer_opened_copied'));
            return;
          }
          showToast(t('backup_ready_viewer_opened'));
          return;
        }

        let downloadSucceeded = false;
        try {
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 400);
          downloadSucceeded = true;
        } catch (err) {
          console.error('Backup export: blob download failed', err);
        }
        if (!downloadSucceeded) {
          try {
            const dataUrl = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
            const link = document.createElement('a');
            link.href = dataUrl;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
            downloadSucceeded = true;
          } catch (err) {
            console.error('Backup export: data URL fallback failed', err);
          }
        }
        if (!downloadSucceeded && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(json).catch(() => {});
          showToast(t('backup_export_fallback_clipboard'));
          return;
        }
        if (!downloadSucceeded) throw new Error('Backup download failed');
        showToast(t('backup_exported_named').replace('{filename}', filename));
      } catch (e) {
        console.error('Backup export failed', e);
        showToast(t('backup_export_failed'));
      }
    }

    function triggerBackupImport() {
      const input = document.getElementById('backup-import-file');
      if (input) input.click();
    }

    async function handleBackupImport(input) {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || parsed.app !== 'Bible Song Pro') {
          showToast(t('backup_invalid_file'));
          return;
        }
        if (parsed.backupVersion && parsed.backupVersion > 1) {
          showToast(t('backup_unsupported_version'));
          return;
        }
        pendingBackupData = parsed;
        showConfirm(t('settings_backup_import'), t('backup_import_overwrite_confirm'), (ok) => {
          if (!ok) return;
          applyBackupImport(pendingBackupData);
        });
      } catch (e) {
        showToast(t('backup_invalid_file'));
      }
    }

    async function applyBackupImport(backup) {
      const data = backup && backup.data ? backup.data : {};
      const songRecords = normalizeSongRecords(data.songs);
      const bibleRecords = normalizeBibleRecords(data.bibles);
      const mergedState = mergeAppStateWithDefaults(data.appState);
      const settings = (mergedState.settings && typeof mergedState.settings === 'object') ? { ...mergedState.settings } : {};
      if (data.settings && typeof data.settings === 'object') Object.assign(settings, data.settings);
      if (data.ltStyles && typeof data.ltStyles === 'object') settings.ltStyles = data.ltStyles;
      if (Array.isArray(data.customFonts)) settings.customFonts = data.customFonts;
      if (data.extra && data.extra.backgroundUploads) {
        const uploads = data.extra.backgroundUploads || {};
        if (uploads.bgUploadDataUrl != null) settings.bgUploadDataUrl = uploads.bgUploadDataUrl;
        if (uploads.bgVideoUploadDataUrl != null) settings.bgVideoUploadDataUrl = uploads.bgVideoUploadDataUrl;
      }
      if (Object.keys(settings).length) mergedState.settings = settings;
      if (Array.isArray(data.presets)) mergedState.presets = data.presets;
      const bgSnapshot = extractBackgroundSnapshot(mergedState.settings);
      const animationSnapshot = extractAnimationSnapshot(mergedState.settings);
      const typographySnapshot = extractTypographySnapshot(mergedState.settings);
      const modeSnapshot = extractModeSettingsSnapshot(mergedState.settings);

      isRestoringBackup = true;
      stateReady = false;
      try {
        ltStyles = {};
        customFonts = [];
        loadedFontNames.clear();
        await openDb();
        await Promise.all([
          dbClearStore(STORE_SONGS),
          dbClearStore(STORE_BIBLES),
          dbClearStore(STORE_STATE)
        ]);
        await Promise.all([
          dbPutMany(STORE_SONGS, songRecords),
          dbPutMany(STORE_BIBLES, bibleRecords),
          dbSetAppState(mergedState),
          (mergedState.settings && mergedState.settings.ltStyles) ? idbPut(STORE_STATE, { key: 'ltStyles', value: mergedState.settings.ltStyles, updatedAt: Date.now() }) : Promise.resolve(true),
          bgSnapshot ? idbPut(STORE_STATE, { key: 'bgSettings', value: bgSnapshot, updatedAt: Date.now() }) : Promise.resolve(true),
          animationSnapshot ? idbPut(STORE_STATE, { key: 'animationSettings', value: animationSnapshot, updatedAt: Date.now() }) : Promise.resolve(true),
          typographySnapshot ? idbPut(STORE_STATE, { key: 'typographySettings', value: typographySnapshot, updatedAt: Date.now() }) : Promise.resolve(true),
          modeSnapshot ? idbPut(STORE_STATE, { key: 'modeSettings', value: modeSnapshot, updatedAt: Date.now() }) : Promise.resolve(true)
        ]);

        applyLoadedState(mergedState, songRecords, bibleRecords, { runInit: false });
        stateReady = true;
        saveState();
        if (pendingPersist) {
          pendingPersist = false;
          saveToStorage();
        }
        if (pendingBgPersist) {
          pendingBgPersist = false;
          persistBackgroundState();
        }
        if (pendingAnimationPersist) {
          pendingAnimationPersist = false;
          persistAnimationState();
        }
        if (pendingTypographyPersist) {
          pendingTypographyPersist = false;
          persistTypographyState();
        }
        if (pendingModePersist) {
          pendingModePersist = false;
          persistModeSettings();
        }
        sendSyncState();
        showToast(t('backup_imported_successfully'));
      } catch (e) {
        showToast(t('backup_import_failed'));
      } finally {
        isRestoringBackup = false;
      }
    }

    function detectBibleLanguage(xml, verName) {
      const root = xml.querySelector('bible') || xml.querySelector('XMLBIBLE') || xml.querySelector('xmlbible');
      const hintRaw = (root?.getAttribute('translation') || root?.getAttribute('language') || root?.getAttribute('lang') || root?.getAttribute('biblename') || verName || "").toLowerCase();
      const langTests = [
        { key: 'afrikaans', patterns: ['afrikaans', 'afr '] },
        { key: 'arabic', patterns: ['arabic', 'عرب', 'عربي'] },
        { key: 'albanian', patterns: ['albanian', 'shqip'] },
        { key: 'armenian', patterns: ['armenian', 'հայ'] },
        { key: 'amharic', patterns: ['amharic', 'አማርኛ'] },
        { key: 'azerbaijani', patterns: ['azerbaijani', 'azerbaijan', 'azeri', 'azərbaycan'] },
        { key: 'basque', patterns: ['basque', 'euskara', 'euskera'] },
        { key: 'bengali', patterns: ['bengali', 'bangla', 'বাংলা'] },
        { key: 'bulgarian', patterns: ['bulgarian', 'български'] },
        { key: 'burmese', patterns: ['burmese', 'myanmar', 'မြန်မာ'] },
        { key: 'catalan', patterns: ['catalan', 'català'] },
        { key: 'cebuano', patterns: ['cebuano', 'bisaya', 'binisaya'] },
        { key: 'chechen', patterns: ['chechen', 'чечен', 'нохч'] },
        { key: 'chewa', patterns: ['chewa', 'chichewa', 'nyanja'] },
        { key: 'chhattisgarhi', patterns: ['chhattisgarhi', 'chattisgarhi', 'छत्तीसगढ़ी'] },
        { key: 'chinese_traditional', patterns: ['traditional chinese', '繁體', '繁体', 'zh-tw', 'zh_tw', 'zh-hk', 'zh_hk'] },
        { key: 'chinese', patterns: ['chinese', '中文', '简体', 'simplified', 'zh-cn', 'zh_cn'] },
        { key: 'chuvash', patterns: ['chuvash', 'чуваш'] },
        { key: 'croatian', patterns: ['croatian', 'hrvatski'] },
        { key: 'czech', patterns: ['czech', 'čeština', 'cesky'] },
        { key: 'danish', patterns: ['danish', 'dansk'] },
        { key: 'dinka', patterns: ['dinka'] },
        { key: 'dutch', patterns: ['dutch', 'nederlands'] },
        { key: 'ewe', patterns: ['ewe'] },
        { key: 'esperanto', patterns: ['esperanto'] },
        { key: 'estonian', patterns: ['estonian', 'eesti'] },
        { key: 'finnish', patterns: ['finnish', 'suomi'] },
        { key: 'bavarian', patterns: ['bavarian', 'bairisch'] },
        { key: 'belarusian', patterns: ['belarusian', 'беларуск'] },
        { key: 'bemba', patterns: ['bemba'] },
        { key: 'berber', patterns: ['berber', 'amazigh', 'tamazight'] },
        { key: 'bhilali', patterns: ['bhilali'] },
        { key: 'bundeli', patterns: ['bundeli', 'बुंदेली', 'बुन्देली'] },
        { key: 'bodo', patterns: ['bodo'] },
        { key: 'coptic', patterns: ['coptic', 'copte'] },
        { key: 'dagbani', patterns: ['dagbani'] },
        { key: 'bosnian', patterns: ['bosnian', 'bosanski'] },
        { key: 'braj', patterns: ['braj'] },
        { key: 'bugis', patterns: ['bugis', 'buginese'] },
        { key: 'fon', patterns: ['fon'] },
        { key: 'fulfulde', patterns: ['fulfulde', 'fufulde', 'fulani'] },
        { key: 'gaelic', patterns: ['gaelic', 'gàidhlig', 'gaeilge'] },
        { key: 'galician', patterns: ['galician', 'galego'] },
        { key: 'garhwali', patterns: ['garhwali'] },
        { key: 'georgian', patterns: ['georgian', 'ქართული'] },
        { key: 'german', patterns: ['german', 'deutsch'] },
        { key: 'ghomala', patterns: ['ghomala'] },
        { key: 'greek', patterns: ['greek', 'ελλην'] },
        { key: 'guarani', patterns: ['guarani'] },
        { key: 'gujarati', patterns: ['gujarati', 'ગુજરાતી'] },
        { key: 'gussi', patterns: ['gussi'] },
        { key: 'hadiyya', patterns: ['hadiyya'] },
        { key: 'haitian', patterns: ['haitian', 'kreyol', 'créole', 'creole'] },
        { key: 'haryanvi', patterns: ['haryanvi', 'हरियाणवी'] },
        { key: 'hausa', patterns: ['hausa'] },
        { key: 'hebrew', patterns: ['hebrew', 'עברית'] },
        { key: 'ika', patterns: ['ika'] },
        { key: 'ilokano', patterns: ['ilokano', 'ilocano'] },
        { key: 'ilonggo', patterns: ['ilonggo', 'hiligaynon'] },
        { key: 'indonesian', patterns: ['indonesian', 'bahasa indonesia'] },
        { key: 'irish', patterns: ['irish', 'gaeilge'] },
        { key: 'italian', patterns: ['italian', 'italiano'] },
        { key: 'dogri', patterns: ['dogri', 'डोगरी'] },
        { key: 'dyula', patterns: ['dyula', 'jula'] },
        { key: 'edo', patterns: ['edo', 'bini'] },
        { key: 'hmong', patterns: ['hmong'] },
        { key: 'hungarian', patterns: ['hungarian', 'magyar'] },
        { key: 'iban', patterns: ['iban'] },
        { key: 'ibibio', patterns: ['ibibio'] },
        { key: 'icelandic', patterns: ['icelandic', 'íslenska'] },
        { key: 'igbo', patterns: ['igbo'] },
        { key: 'ika', patterns: ['ika'] },
        { key: 'ilokano', patterns: ['ilokano', 'ilocano'] },
        { key: 'ilonggo', patterns: ['ilonggo', 'hiligaynon'] },
        { key: 'indonesian', patterns: ['indonesian', 'bahasa indonesia'] },
        { key: 'irish', patterns: ['irish', 'gaeilge'] },
        { key: 'italian', patterns: ['italian', 'italiano'] },
        { key: 'iu_mien', patterns: ['iu mien', 'iumien', 'mien'] },
        { key: 'jamaican', patterns: ['jamaican'] },
        { key: 'japanese', patterns: ['japanese', '日本語', '日本'] },
        { key: 'javanese', patterns: ['javanese', 'jawa'] },
        { key: 'kabardian', patterns: ['kabardian'] },
        { key: 'kabyle', patterns: ['kabyle', 'taqbaylit'] },
        { key: 'kachin', patterns: ['kachin'] },
        { key: 'kalenjin', patterns: ['kalenjin'] },
        { key: 'kamba', patterns: ['kamba'] },
        { key: 'kangri', patterns: ['kangri'] },
        { key: 'kannada', patterns: ['kannada', 'ಕನ್ನಡ'] },
        { key: 'karakalpak', patterns: ['karakalpak'] },
        { key: 'kazakh', patterns: ['kazakh', 'қазақ'] },
        { key: 'kiche', patterns: ["k\\'iche", 'kiche'] },
        { key: 'kikuyu', patterns: ['kikuyu'] },
        { key: 'kikwango', patterns: ['kikwango'] },
        { key: 'kimbundu', patterns: ['kimbundu'] },
        { key: 'kimiiru', patterns: ['kimiiru'] },
        { key: 'kinyarwanda', patterns: ['kinyarwanda'] },
        { key: 'kirundi', patterns: ['kirundi'] },
        { key: 'kituba', patterns: ['kituba'] },
        { key: 'konkani', patterns: ['konkani', 'कोंकणी', 'ಕೋಂಕಣಿ'] },
        { key: 'korean', patterns: ['korean', '한국어', '조선어'] },
        { key: 'koya', patterns: ['koya'] },
        { key: 'krio', patterns: ['krio'] },
        { key: 'kumaoni', patterns: ['kumaoni'] },
        { key: 'kurdish', patterns: ['kurdish', 'kurdî'] },
        { key: 'kurukh', patterns: ['kurukh'] },
        { key: 'kyrgyz', patterns: ['kyrgyz', 'кыргыз'] },
        { key: 'khmer', patterns: ['khmer', 'ភាសាខ្មែរ'] },
        { key: 'lahu', patterns: ['lahu'] },
        { key: 'lambadi', patterns: ['lambadi'] },
        { key: 'lango', patterns: ['lango'] },
        { key: 'lao', patterns: ['lao', 'ລາວ'] },
        { key: 'latin', patterns: ['latin', 'latina', 'vulgate'] },
        { key: 'latvian', patterns: ['latvian', 'latviešu', 'latviesu'] },
        { key: 'liberian_kreyol', patterns: ['liberian kreyol', 'liberian', 'liberia'] },
        { key: 'lingala', patterns: ['lingala'] },
        { key: 'lithuanian', patterns: ['lithuanian', 'lietuvi', 'lietuvių', 'lietuviu'] },
        { key: 'lomwe', patterns: ['lomwe'] },
        { key: 'luganda', patterns: ['luganda'] },
        { key: 'lugbara', patterns: ['lugbara'] },
        { key: 'luguru', patterns: ['luguru'] },
        { key: 'luo', patterns: ['luo'] },
        { key: 'maasai', patterns: ['maasai'] },
        { key: 'macedonian', patterns: ['macedonian', 'македон'] },
        { key: 'madurese', patterns: ['madurese'] },
        { key: 'maithili', patterns: ['maithili'] },
        { key: 'makhuwa', patterns: ['makhuwa'] },
        { key: 'makonde', patterns: ['makonde'] },
        { key: 'malagasy', patterns: ['malagasy'] },
        { key: 'malayalam', patterns: ['malayalam', 'മലയാളം'] },
        { key: 'malaysian', patterns: ['malaysian', 'bahasa melayu', 'malay'] },
        { key: 'maori', patterns: ['maori', 'māori'] },
        { key: 'marathi', patterns: ['marathi', 'मराठी'] },
        { key: 'marwari', patterns: ['marwari', 'मारवाड़ी', 'मारवाड़ी'] },
        { key: 'marshallese', patterns: ['marshallese'] },
        { key: 'mauritian_creole', patterns: ['mauritian creole', 'mauritian', 'morisyen'] },
        { key: 'mazanderani', patterns: ['mazanderani', 'mazandarani', 'مازندرانی'] },
        { key: 'meitei', patterns: ['meitei', 'manipuri'] },
        { key: 'mende', patterns: ['mende'] },
        { key: 'meru', patterns: ['meru'] },
        { key: 'msl', patterns: ['msl'] },
        { key: 'minangkabau', patterns: ['minangkabau'] },
        { key: 'miskito', patterns: ['miskito'] },
        { key: 'mixtec', patterns: ['mixtec'] },
        { key: 'moore', patterns: ['moore', 'moré', 'more'] },
        { key: 'more', patterns: ['moré', 'more'] },
        { key: 'mortlockese', patterns: ['mortlockese'] },
        { key: 'motu', patterns: ['motu'] },
        { key: 'mundari', patterns: ['mundari'] },
        { key: 'mushunguli', patterns: ['mushunguli'] },
        { key: 'myanmar', patterns: ['myanmar'] },
        { key: 'nama', patterns: ['nama'] },
        { key: 'nauruan', patterns: ['nauruan', 'nauru'] },
        { key: 'ndau', patterns: ['ndau'] },
        { key: 'ndonga', patterns: ['ndonga'] },
        { key: 'nepali', patterns: ['nepali', 'नेपाली'] },
        { key: 'ngambay', patterns: ['ngambay'] },
        { key: 'nigerian_pidgin', patterns: ['nigerian pidgin', 'pidgin'] },
        { key: 'niuean', patterns: ['niuean'] },
        { key: 'northern_sotho', patterns: ['northern sotho', 'sepedi', 'sesotho sa lebowa'] },
        { key: 'norwegian', patterns: ['norwegian', 'norsk'] },
        { key: 'nyanja', patterns: ['nyanja'] },
        { key: 'nyankore', patterns: ['nyankore'] },
        { key: 'nyoro', patterns: ['nyoro'] },
        { key: 'occitan', patterns: ['occitan'] },
        { key: 'odia', patterns: ['odia', 'oriya', 'ଓଡିଆ'] },
        { key: 'oromo', patterns: ['oromo', 'afaan oromo'] },
        { key: 'ossetian', patterns: ['ossetian', 'ossetic'] },
        { key: 'pangasinan', patterns: ['pangasinan'] },
        { key: 'papiamento', patterns: ['papiamento'] },
        { key: 'pashto', patterns: ['pashto', 'پشتو'] },
        { key: 'pedi', patterns: ['pedi'] },
        { key: 'persian', patterns: ['persian', 'farsi', 'فارسی'] },
        { key: 'polish', patterns: ['polish', 'polski'] },
        { key: 'portuguese', patterns: ['portuguese', 'português', 'portugues'] },
        { key: 'punjabi', patterns: ['punjabi', 'ਪੰਜਾਬੀ'] },
        { key: 'quechua', patterns: ['quechua'] },
        { key: 'romanian', patterns: ['romanian', 'română', 'romana'] },
        { key: 'romansh', patterns: ['romansh', 'rumantsch'] },
        { key: 'romany', patterns: ['romany', 'roma'] },
        { key: 'russian', patterns: ['russian', 'русский'] },
        { key: 'samoan', patterns: ['samoan'] },
        { key: 'sango', patterns: ['sango'] },
        { key: 'sanskrit', patterns: ['sanskrit', 'संस्कृत'] },
        { key: 'santali', patterns: ['santali'] },
        { key: 'scots_gaelic', patterns: ['scots gaelic', 'gàidhlig', 'gaidhlig'] },
        { key: 'serbian', patterns: ['serbian', 'српски'] },
        { key: 'sesotho', patterns: ['sesotho', 'sotho'] },
        { key: 'shona', patterns: ['shona'] },
        { key: 'sindhi', patterns: ['sindhi', 'सिन्धी', 'سنڌي'] },
        { key: 'sinhala', patterns: ['sinhala', 'sinhalese', 'සිංහල'] },
        { key: 'slovak', patterns: ['slovak', 'slovenčina', 'slovencina'] },
        { key: 'slovenian', patterns: ['slovenian', 'slovenski'] },
        { key: 'somali', patterns: ['somali', 'somalia'] },
        { key: 'southern_sotho', patterns: ['southern sotho'] },
        { key: 'spanish', patterns: ['spanish', 'español', 'espanol'] },
        { key: 'sundanese', patterns: ['sundanese'] },
        { key: 'swahili', patterns: ['swahili', 'kiswahili'] },
        { key: 'swati', patterns: ['swati', 'siswati'] },
        { key: 'swedish', patterns: ['swedish', 'svenska'] },
        { key: 'tagalog', patterns: ['tagalog', 'filipino'] },
        { key: 'tahitian', patterns: ['tahitian'] },
        { key: 'tajik', patterns: ['tajik', 'тоҷик'] },
        { key: 'tamazight', patterns: ['tamazight', 'amazigh'] },
        { key: 'tamil', patterns: ['tamil', 'தமிழ்'] },
        { key: 'tatar', patterns: ['tatar'] },
        { key: 'telugu', patterns: ['telugu', 'తెలుగు'] },
        { key: 'tetum', patterns: ['tetum'] },
        { key: 'thai', patterns: ['thai', 'ไทย'] },
        { key: 'tibetan', patterns: ['tibetan', 'བོད་ཡིག'] },
        { key: 'tigrinya', patterns: ['tigrinya', 'ትግርኛ'] },
        { key: 'tiv', patterns: ['tiv'] },
        { key: 'tok_pisin', patterns: ['tok pisin'] },
        { key: 'tongan', patterns: ['tongan'] },
        { key: 'tsonga', patterns: ['tsonga'] },
        { key: 'tswana', patterns: ['tswana'] },
        { key: 'tumbuka', patterns: ['tumbuka'] },
        { key: 'turkish', patterns: ['turkish', 'türkçe', 'turkce'] },
        { key: 'turkmen', patterns: ['turkmen'] },
        { key: 'tuvaluan', patterns: ['tuvaluan'] },
        { key: 'twi', patterns: ['twi'] },
        { key: 'ukrainian', patterns: ['ukrainian', 'україн'] },
        { key: 'umbundu', patterns: ['umbundu'] },
        { key: 'urdu', patterns: ['urdu', 'اردو'] },
        { key: 'uzbek', patterns: ['uzbek', 'oʻzbek'] },
        { key: 'vietnamese', patterns: ['vietnamese', 'tiếng việt', 'tieng viet'] },
        { key: 'waray', patterns: ['waray'] },
        { key: 'welsh', patterns: ['welsh', 'cymraeg'] },
        { key: 'wolof', patterns: ['wolof'] },
        { key: 'xhosa', patterns: ['xhosa'] },
        { key: 'yiddish', patterns: ['yiddish', 'ייִדיש'] },
        { key: 'yoruba', patterns: ['yoruba'] },
        { key: 'zulu', patterns: ['zulu', 'isizulu'] },
        { key: 'fr', patterns: ['french', 'français', 'francais', 'fr '] },
        { key: 'hi', patterns: ['hindi', 'हिंदी', 'हिन्दी'] }
      ];
      for (const entry of langTests) {
        if (entry.patterns.some(p => hintRaw.includes(p))) return entry.key;
      }
      return null;
    }

    function parseBible(xml, verName) {
      const result = [];
      const detectedLang = detectBibleLanguage(xml, verName);
      const translationMap = detectedLang ? BIBLE_BOOK_TRANSLATIONS[detectedLang] : null;
      const getAttr = (node, keys) => {
        if (!node || typeof node.getAttribute !== 'function') return null;
        for (const k of keys) {
          const val = node.getAttribute(k);
          if (val) return val;
        }
        return null;
      };
      const books = [
        ...xml.querySelectorAll('book, b, bible>b, testament>book'),
        ...Array.from(xml.getElementsByTagName('BIBLEBOOK'))
      ];
      
      books.forEach(b => {
        const bNum = getAttr(b, ['number', 'n', 'bnumber']);
        const bNumKey = bNum ? String(parseInt(bNum, 10)) : null;
        let bName = (bNumKey && translationMap ? translationMap[bNumKey] : null) ||
                    getAttr(b, ['name', 'n', 'bname']) ||
                    (bNumKey ? BIBLE_BOOKS[bNumKey] : null) ||
                    "Unknown";
        
        const chapters = [
          ...b.querySelectorAll('chapter, c, book>chapter'),
          ...Array.from(b.getElementsByTagName('CHAPTER'))
        ];
        
        chapters.forEach(c => {
          const cNum = getAttr(c, ['number', 'n', 'cnumber']) || "1";
          let content = `[${bName} ${cNum}]\n`;
          
          const verses = [
            ...c.querySelectorAll('verse, v, chapter>verse'),
            ...Array.from(c.getElementsByTagName('VERS'))
          ];
          
          verses.forEach(v => {
            const vn = getAttr(v, ['number', 'n', 'vnumber']) || "1";
            content += `${vn} ${v.textContent.trim()}\n`;
          });
          
          result.push({
            title: `${bName} ${cNum}`,
            content,
            version: verName,
            book: bName,
            chapter: cNum
          });
        });
      });
      
      if (result.length === 0) {
        const allChapters = [
          ...xml.querySelectorAll('c'),
          ...Array.from(xml.getElementsByTagName('CHAPTER'))
        ];
        allChapters.forEach(c => {
          const parent = c.parentNode || {};
          const parentNum = getAttr(parent, ['number', 'n', 'bnumber']);
          const parentNumKey = parentNum ? String(parseInt(parentNum, 10)) : null;
          const bName = (parentNumKey && translationMap ? translationMap[parentNumKey] : null) ||
                        getAttr(parent, ['n', 'bname', 'name']) ||
                        (parentNumKey ? BIBLE_BOOKS[parentNumKey] : null) ||
                        "Unknown";
          const cNum = getAttr(c, ['n', 'cnumber', 'number']) || "1";
          let content = `[${bName} ${cNum}]\n`;
          
          const verses = [
            ...c.querySelectorAll('v'),
            ...Array.from(c.getElementsByTagName('VERS'))
          ];
          verses.forEach(v => {
            const vn = getAttr(v, ['n', 'vnumber', 'number']) || "1";
            content += `${vn} ${v.textContent.trim()}\n`;
          });
          
          result.push({
            title: `${bName} ${cNum}`,
            content,
            version: verName,
            book: bName,
            chapter: cNum
          });
        });
      }
      
      return result;
    }

    function handleSearch() {
      const qRaw = (document.getElementById('song-search').value || "");
      if (sidebarTab === 'bible' && qRaw.trim()) {
        resetBibleDropdowns();
      }
      const currentTab = sidebarTab;
      setSearchValueForTab(currentTab, qRaw);
      saveToStorageDebounced();
      clearTimeout(searchTimer);
      if (currentTab === 'bible' && parseBibleReferenceQuery(qRaw)) {
        handleSearchImmediate(qRaw, currentTab);
        return;
      }
      searchTimer = setTimeout(() => handleSearchImmediate(qRaw, currentTab), 120);
    }

    function handleSearchImmediate(qRaw, tabAtInput) {
      const targetTab = getSearchTabKey(tabAtInput || sidebarTab);
      if (sidebarTab !== targetTab) return;
      const rawQuery = String(qRaw || "");
      if (targetTab === 'bible' && parseBibleReferenceQuery(rawQuery)) {
        renderBibleSearchResults(rawQuery);
        return;
      }
      /* A reference past the end of the canon is refused by name rather than
         searched for as keywords: 'John 3:999 — John 3 has 36 verses'. */
      if (targetTab === 'bible') {
        const refusal = bibleReferenceRefusal(rawQuery);
        if (refusal) { renderBibleSearchRefusal(refusal); return; }
      }
      let q = normalizeSearchText(rawQuery);
      // Normalize "Book chapter verse" to "Book chapter:verse" (space as colon)
      if (targetTab === 'bible' && !q.includes(':')) {
        const spaceVerseMatch = q.match(/^([\p{L}1-3 ]+\s+\d+)\s+(\d+(?:-\d+)?)$/u);
        if (spaceVerseMatch) q = spaceVerseMatch[1] + ':' + spaceVerseMatch[2];
      }
      if (targetTab === 'bible' && parseBibleReferenceQuery(q)) {
        renderBibleSearchResults(q);
        return;
      }
      renderSongs();
    }

    function escapeRegex(value) {
      return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function handleBibleSpaceToColon(e) {
      const isSpaceKey = (e.key === ' ' || e.key === 'Space' || e.key === 'Spacebar' || e.code === 'Space');
      if (!isSpaceKey || sidebarTab !== 'bible') return;
      const input = e.target;
      const cursorPos = input.selectionStart;
      const textBeforeCursor = input.value.substring(0, cursorPos);
      const textAfterCursor = input.value.substring(cursorPos);
      // Check if text before cursor matches: bookName chapterNumber (e.g. "Esther 8")
      const match = textBeforeCursor.match(/^([\p{L}1-3 ]+)\s+(\d+)$/u) ||
        textBeforeCursor.match(/^([\p{L}1-3 ]+?)(\d+)$/u);
      if (!match) return;
      // Only auto-convert when typing at the end or before whitespace.
      if (textAfterCursor && !/^\s*$/.test(textAfterCursor)) return;
      const bookCandidate = normalizeSearchText(match[1]).trim();
      const compactCandidate = bookCandidate.replace(/\s+/g, '');
      // Ignore very short prefixes to avoid false positives like "a 1".
      if (bookCandidate.length < 3) return;
      // Validate against loaded Bible books
      let isValidBook = false;
      if (activeBibleVersion && bibles[activeBibleVersion]) {
        isValidBook = bibles[activeBibleVersion].some(c => {
          const bookPart = normalizeSearchText(c.title.split(' ').slice(0, -1).join(' '));
          const compactBookPart = bookPart.replace(/\s+/g, '');
          return bookPart === bookCandidate ||
            (bookCandidate.length >= 3 && bookPart.startsWith(bookCandidate)) ||
            compactBookPart === compactCandidate ||
            (compactCandidate.length >= 3 && compactBookPart.startsWith(compactCandidate));
        });
      }
      if (!isValidBook) {
        isValidBook = Object.values(BIBLE_BOOKS).some(b => {
          const normalized = normalizeSearchText(b);
          const compactNormalized = normalized.replace(/\s+/g, '');
          return normalized === bookCandidate ||
            (bookCandidate.length >= 3 && normalized.startsWith(bookCandidate)) ||
            compactNormalized === compactCandidate ||
            (compactCandidate.length >= 3 && compactNormalized.startsWith(compactCandidate));
        });
      }
      if (!isValidBook) return;
      // Insert colon instead of space
      e.preventDefault();
      const after = input.value.substring(cursorPos);
      let displayBook = String(match[1] || '').trim().replace(/\s+/g, ' ');
      displayBook = displayBook.replace(/^([1-3])(?=\p{L})/u, '$1 ');
      const normalizedRefPrefix = `${displayBook} ${match[2]}`.trim();
      input.value = normalizedRefPrefix + ':' + after;
      input.selectionStart = input.selectionEnd = normalizedRefPrefix.length + 1;
      handleSearch();
    }

    function handleSearchEnter(e) {
      if (e.key !== 'Enter') return;
      const qRaw = (document.getElementById('song-search').value || "");
      if (sidebarTab !== 'bible') return;
      let parsed = parseBibleReferenceQuery(qRaw);
      if (!parsed) {
        let q = normalizeSearchText(qRaw).trim();
        // Normalize "Book chapter verse" to "Book chapter:verse" (space as colon)
        if (!q.includes(':')) {
          const spaceVerseMatch = q.match(/^([\p{L}1-3 ]+\s+\d+)\s+(\d+(?:-\d+)?)$/u);
          if (spaceVerseMatch) q = spaceVerseMatch[1] + ':' + spaceVerseMatch[2];
        }
        if (!q.includes(':')) return;
        e.preventDefault();
        parsed = parseBibleReferenceQuery(q);
        if (!parsed || !parsed.versePrefix) { handleSearch(); return; }
      } else {
        e.preventDefault();
      }
      if (parsed.isRange) {
        projectBiblePassage(parsed);
        return;
      }
      /* A chapter on its own is a place, not a keyword: Enter puts its first
         verse on the wall, which is what Studio does with 'John 3'. */
      const verseStart = parsed.versePrefix || '1';
      const sameChapter = parsed.chapterEnd == null || String(parsed.chapterEnd) === String(parsed.chapterStart);
      const verseEnd = sameChapter && parsed.verseEnd != null ? String(parsed.verseEnd) : null;
      if (!activeBibleVersion && Object.keys(bibles).length > 0) {
        activeBibleVersion = Object.keys(bibles)[0];
        renderVersionBar();
      }
      if (!activeBibleVersion || !bibles[activeBibleVersion]) return;
      const chapterMatch = findBibleReferenceChapter(activeBibleVersion, parsed);
      if (!chapterMatch) return;
      const idx = chapterMatch.chapterIndex;
      selectItem(idx, { skipButtonView: true });
      setBibleGroupAnchor(verseStart, currentItem);
      const pages = getPagesFromItem(currentItem, true);
      const pageIdx = pages.findIndex(p => matchesVerseStart(p.raw, verseStart));
      if (pageIdx !== -1) {
        lineCursor = pageIdx;
        updateButtonView();
        projectLive(true);
      }
      const picked = bibles[activeBibleVersion][idx];
      const extracted = extractBookAndChapter(picked);
      addBibleRecentReference(buildBibleRefEntry(extracted.book, extracted.chap, verseStart, verseEnd, activeBibleVersion));
    }

    function bibleReferenceRefusal(raw) {
      const refApi = window.BSPBibleRef;
      if (!refApi || typeof refApi.referenceRefusal !== 'function') return null;
      return refApi.referenceRefusal(raw);
    }

    function biblePassageLabel(parsed) {      const displayRef = String(parsed.displayRef || '');
      if (!displayRef) return '';
      const book = String(parsed.canonicalBook || '');
      if (!book || !shouldShortenBibleBooks()) return displayRef;
      const shortBook = shortenBibleBookName(book);
      return (shortBook && displayRef.startsWith(book))
        ? shortBook + displayRef.slice(book.length)
        : displayRef;
    }

    /* The comparison translation of the same passage, when dual mode is on:
       the wall shows both, so both have to cover the same verses. */
    function buildPassageDualSnapshot(parsed) {
      if (!dualVersionModeEnabled || !dualVersionSecondaryId || activeRatio === 'custom') return null;
      if (!bibles[dualVersionSecondaryId]) return null;
      const refApi = window.BSPBibleRef;
      if (!refApi || typeof refApi.buildPassageSnapshot !== 'function') return null;
      const matches = findBibleReferenceMatches(parsed, { versionId: dualVersionSecondaryId });
      if (!matches.length) return null;
      const secondary = refApi.buildPassageSnapshot(matches, biblePassageLabel(parsed));
      if (!secondary) return null;
      const versionLabel = formatBibleVersionLabel(dualVersionSecondaryId);
      return {
        version: dualVersionSecondaryId,
        text: combineVersesIntoFlow(secondary.raw.split('\n')),
        raw: secondary.raw,
        tag: 'Scripture',
        verseCount: secondary.verseCount,
        startVerse: secondary.startVerse,
        referenceLabel: versionLabel ? `${secondary.referenceLabel} (${versionLabel})` : secondary.referenceLabel
      };
    }

    /* A range is one scene: every verse it covers goes to the wall together,
       which is what Studio does with 'John 3:16-18' and 'Ps 23-24'. */
    function projectBiblePassage(parsed) {
      if (!activeBibleVersion && Object.keys(bibles).length > 0) {
        activeBibleVersion = Object.keys(bibles)[0];
        renderVersionBar();
      }
      if (!activeBibleVersion || !bibles[activeBibleVersion]) return;
      const matches = findBibleReferenceMatches(parsed, { versionId: activeBibleVersion });
      if (!matches.length) return;
      const refApi = window.BSPBibleRef;
      const snapshot = (refApi && typeof refApi.buildPassageSnapshot === 'function')
        ? refApi.buildPassageSnapshot(matches, biblePassageLabel(parsed))
        : null;
      if (!snapshot) return;
      const chapterMatch = findBibleReferenceChapter(activeBibleVersion, parsed);
      if (!chapterMatch) return;
      selectItem(chapterMatch.chapterIndex, { skipButtonView: true });
      setBibleGroupAnchor(snapshot.startVerse, currentItem);
      const pages = getPagesFromItem(currentItem, true);
      const pageIdx = pages.findIndex(p => matchesVerseStart(p.raw, snapshot.startVerse));
      if (pageIdx !== -1) lineCursor = pageIdx;
      projectLive(true, {
        passageSnapshot: {
          ...snapshot,
          text: combineVersesIntoFlow(snapshot.raw.split('\n')),
          tag: 'Scripture',
          dualSnapshot: buildPassageDualSnapshot(parsed)
        }
      });
      const picked = bibles[activeBibleVersion][chapterMatch.chapterIndex];
      const extracted = extractBookAndChapter(picked);
      const sameChapter = String(parsed.chapterEnd) === String(parsed.chapterStart);
      addBibleRecentReference(buildBibleRefEntry(
        extracted.book,
        extracted.chap,
        snapshot.startVerse,
        sameChapter ? snapshot.endVerse : null,
        activeBibleVersion
      ));
    }

    function getIsBibleItem(item) { return !!(item && item.version) }

    function getButtonContextList() {
      if (buttonContextTab === 'songs') return songs;
      if (buttonContextTab === 'schedule') return schedule;
      return (activeBibleVersion && bibles[activeBibleVersion]) ? (bibles[activeBibleVersion] || []) : [];
    }

    function selectItem(i, opts = {}) {
      const preserveLineCursor = !!opts.preserveLineCursor;
      const preserveButtonScroll = !!opts.preserveButtonScroll;
      const skipButtonView = !!opts.skipButtonView;
      /* A caller that knows which list it means — a detection landing while the
         operator is on another tab — names it, so the selection is the Bible's
         whatever the dock is showing. */
      let list = Array.isArray(opts.list) ? opts.list : getButtonContextList();
      currentIndex = i; currentItem = list[i] || null;
      if (!currentItem) return;
      if (!getIsBibleItem(currentItem)) normalizeSongTranslationState(currentItem);
      syncSongEditorValue();
      refreshSongTranslationActions(currentItem);
      if (!preserveLineCursor) lineCursor = 0;
      const isBibleEntry = getIsBibleItem(currentItem);
      if (isBibleEntry) {
        bibleGroupAnchorKey = getBibleItemKey(currentItem);
        if (!preserveLineCursor) {
          bibleGroupAnchorVerse = null;
        }
      }
      if (sidebarTab === 'schedule' && isBibleEntry) {
        const scheduleLines = getScheduleLineHint(currentItem);
        if (scheduleLines != null && linesPerPage !== scheduleLines) {
          setLines(scheduleLines, { silent: true });
        }
      }
      renderSongs();
      if (!skipButtonView) {
        updateButtonView({ preserveScroll: preserveButtonScroll, skipAutoScroll: preserveButtonScroll });
      }
      enforceBibleModeRules();
      maybeTranslateCurrentSongOnOpen();
      if (!preserveButtonScroll && !skipButtonView) scrollButtonsToTop();
      saveToStorageDebounced();
    }

    function focusActiveSongInSidebar() {
      const list = document.getElementById('song-list');
      if (!list) return;
      const active = list.querySelector('.song-item.active');
      if (!active) return;
      active.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
