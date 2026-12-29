    // ===== SYNC (BroadcastChannel) =====
    let connectionTimer = null;
    let syncMirrorDbPromise = null;
    let aiLastScriptureRef = '';
    let aiLastScriptureAt = 0;
    const AI_LEARNING_STORAGE_KEY = 'bsp-ai-scripture-learning-v1';
    const AI_LEARNING_MAX_ENTRIES = 300;
    const AI_LIVE_SCRIPTURE_MAX_SUGGESTIONS = 5;
    const AI_LIVE_SONG_MAX_SUGGESTIONS = 5;
    const AI_LIVE_SCRIPTURE_STOPWORDS = new Set([
      'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'he', 'her', 'him', 'his', 'i', 'in', 'into',
      'is', 'it', 'its', 'me', 'my', 'of', 'on', 'or', 'our', 'she', 'that', 'the', 'their', 'them', 'there', 'they',
      'this', 'to', 'was', 'we', 'were', 'will', 'with', 'you', 'your'
    ]);
    let aiLearningEntries = [];
    let aiLiveDetector = null;
    let aiLiveSongIndexCache = null;
    let aiLastSongKey = '';
    let aiLastSongAt = 0;
    let aiPendingSongPageSnapshot = null;
    let aiDebugState = {
      relay: 'idle',
      lastType: '-',
      transcript: '-',
      scripture: '-',
      action: 'waiting'
    };

    function aiDebugTrim(value, max = 90) {
      const text = String(value == null ? '' : value).trim();
      if (!text) return '-';
      return text.length > max ? `${text.slice(0, max - 1)}...` : text;
    }

    function renderAiRelayDebug() {
      const relayEl = document.getElementById('ai-debug-relay');
      const typeEl = document.getElementById('ai-debug-type');
      const transcriptEl = document.getElementById('ai-debug-transcript');
      const scriptureEl = document.getElementById('ai-debug-scripture');
      const actionEl = document.getElementById('ai-debug-action');
      if (relayEl) {
        relayEl.textContent = aiDebugState.relay || '-';
        relayEl.className = 'ai-debug-value' + ((/connected|open|ok|live/i).test(aiDebugState.relay) ? ' is-ok' : ((/error|fail|missing|not found|unresolved|closed/i).test(aiDebugState.relay) ? ' is-error' : ''));
      }
      if (typeEl) typeEl.textContent = aiDebugTrim(aiDebugState.lastType, 60);
      if (transcriptEl) transcriptEl.textContent = aiDebugTrim(aiDebugState.transcript, 120);
      if (scriptureEl) scriptureEl.textContent = aiDebugTrim(aiDebugState.scripture, 120);
      if (actionEl) {
        actionEl.textContent = aiDebugTrim(aiDebugState.action, 120);
        actionEl.className = 'ai-debug-value' + ((/live|selected|projected|connected|received/i).test(aiDebugState.action) ? ' is-ok' : ((/error|fail|missing|not found|unresolved|closed/i).test(aiDebugState.action) ? ' is-error' : ''));
      }
      const closeMatchEl = document.getElementById('ai-debug-close-match');
      if (closeMatchEl) closeMatchEl.textContent = aiDebugTrim(aiDebugState.closeMatch, 120);
    }

    function updateAiRelayDebugState(patch = {}) {
      aiDebugState = { ...aiDebugState, ...patch };
      renderAiRelayDebug();
    }

    window.updateAiRelayDebugState = updateAiRelayDebugState;

    function openSyncMirrorDb() {
      if (syncMirrorDbPromise) return syncMirrorDbPromise;
      syncMirrorDbPromise = new Promise((resolve, reject) => {
        try {
          const req = indexedDB.open(SYNC_MIRROR_DB_NAME, SYNC_MIRROR_DB_VERSION);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(SYNC_MIRROR_STORE)) {
              db.createObjectStore(SYNC_MIRROR_STORE);
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error('Failed to open sync mirror DB'));
        } catch (err) {
          reject(err);
        }
      }).catch(err => {
        syncMirrorDbPromise = null;
        return Promise.reject(err);
      });
      return syncMirrorDbPromise;
    }

    function mirrorSyncMessage(msg) {
      if (!msg || (msg.type !== 'UPDATE' && msg.type !== 'CLEAR' && msg.type !== 'SYNC_STATE')) return;
      openSyncMirrorDb().then(db => new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(SYNC_MIRROR_STORE, 'readwrite');
          tx.objectStore(SYNC_MIRROR_STORE).put({
            ts: Date.now(),
            seq: Number(msg.seq || 0),
            msg
          }, SYNC_MIRROR_LAST_KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('Failed to mirror sync message'));
        } catch (err) {
          reject(err);
        }
      })).catch(() => {});
    }

    function markDisplayOnline() {
      const bar = document.getElementById('status-bar');
      bar.classList.add('connected');
      isDisplayOnline = true;
      updateAiRelayDebugState({ action: 'display ping/pong received' });
      updateStatusText();
      clearTimeout(connectionTimer);
      connectionTimer = setTimeout(() => {
        bar.classList.remove('connected');
        isDisplayOnline = false;
        updateStatusText();
      }, 3000);
    }

    // Displays persist the last message they saw (sync mirror) and drop anything whose seq
    // is <= that. A counter restarting at 0 each launch would therefore have its first
    // messages silently ignored, so the seq keeps climbing across restarts. A block is
    // reserved up front to avoid a localStorage write per message.
    const MESSAGE_SEQ_KEY = 'bsp_message_seq_hwm';
    const MESSAGE_SEQ_BLOCK = 10000;
    const CONTROL_SESSION_ID = `cs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    let messageSeqReservedTo = 0;

    function reserveMessageSeqBlock() {
      messageSeqReservedTo = messageSeq + MESSAGE_SEQ_BLOCK;
      try { localStorage.setItem(MESSAGE_SEQ_KEY, String(messageSeqReservedTo)); } catch (_) {}
    }

    function nextSeq() {
      if (!messageSeqReservedTo) {
        let stored = 0;
        try { stored = Number(localStorage.getItem(MESSAGE_SEQ_KEY)) || 0; } catch (_) {}
        if (Number.isFinite(stored) && stored > messageSeq) messageSeq = stored;
        reserveMessageSeqBlock();
      }
      messageSeq += 1;
      if (messageSeq >= messageSeqReservedTo) reserveMessageSeqBlock();
      return messageSeq;
    }

    function sendSyncState() {
      const sceneLayers = getOutputSceneLayers();
      const hasActiveLiveState = !!(isLive && livePointer && lastLiveState && lastLiveState.kind === 'update');
      const hasActiveMediaState = !!(lastLiveState && lastLiveState.kind === 'media' && lastLiveState.payload);
      const state = hasActiveMediaState
        ? { kind: 'media', payload: { ...lastLiveState.payload, sceneLayers } }
        : hasActiveLiveState
        ? { kind: 'update', payload: { ...lastLiveState.payload, sceneLayers } }
        : { kind: 'clear', sceneLayers };
      const msg = {
        type: 'SYNC_STATE',
        proto: 1,
        sender: 'control',
        ts: Date.now(),
        seq: nextSeq(),
        state
      };
      broadcastMessage(msg);
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ source: 'bsp-panel-parent', message: msg }, '*');
        }
      } catch (_) {}
    }

    function replayDisplaySyncState(reason = 'display-sync') {
      if (!stateReady) {
        pendingHello = true;
        return;
      }
      updateAiRelayDebugState({ action: `display state replayed (${reason})` });
      sendSyncState();
    }

    window.bspReplayDisplaySyncState = replayDisplaySyncState;

    function getLibraryCounts() {
      const songCount = Array.isArray(songs) ? songs.length : 0;
      const bibleCount = bibles ? Object.keys(bibles).length : 0;
      return { songCount, bibleCount };
    }

    function queueRelayStatePush(opts = {}) {
      if (isRestoringBackup || isApplyingRemoteState || !stateReady) return;
      if (opts.includeSongs) relayStateIncludeSongs = true;
      if (opts.includeBibles) relayStateIncludeBibles = true;
      if (relayStateTimer) return;
      relayStateTimer = setTimeout(() => {
        relayStateTimer = null;
        sendRelayStatePush({
          includeSongs: relayStateIncludeSongs,
          includeBibles: relayStateIncludeBibles
        });
      }, 700);
    }

    function sendRelayStatePush({ includeSongs = false, includeBibles = false, bumpUpdatedAt = true } = {}) {
      if (!relaySocket || relaySocket.readyState !== WebSocket.OPEN) return false;
      if (isRestoringBackup || isApplyingRemoteState || !stateReady) return false;
      // The library arrives version by version after a launch; pushing what is in
      // memory before it is whole would have the other window replace its corpus
      // with a partial one. The request is remembered and the whole library goes
      // out once the load finishes - a later push that carries no library must not
      // clear that memory, or the corpus would wait for the next request instead.
      let biblesDeferred = false;
      if (includeBibles && biblesStillLoading()) {
        relayStateIncludeBibles = true;
        includeBibles = false;
        biblesDeferred = true;
      }
      syncAppStateFromUi();
      const counts = getLibraryCounts();
      const updatedAt = bumpUpdatedAt ? Date.now() : (appStateUpdatedAt || Date.now());
      appStateUpdatedAt = Math.max(appStateUpdatedAt || 0, updatedAt);
      const payload = {
        type: 'STATE_PUSH',
        proto: 1,
        sender: 'control',
        clientId: relayClientId,
        ts: Date.now(),
        stateUpdatedAt: updatedAt,
        appState,
        songCount: counts.songCount,
        bibleCount: counts.bibleCount
      };
      if (includeSongs) {
        payload.songRecords = songs.map(song => buildSongRecord(song, { isNew: false }));
      }
      if (includeBibles) {
        payload.bibleRecords = Object.keys(bibles).map(name => buildBibleRecord(name, bibles[name] || [], { isNew: false }));
      }
      relaySend(payload);
      relayStateIncludeSongs = false;
      if (!biblesDeferred) relayStateIncludeBibles = false;
      return true;
    }

    function flushDeferredRelayBibles() {
      if (!relayStateIncludeBibles) return;
      queueRelayStatePush({ includeBibles: true });
    }

    function requestRelayState() {
      if (!stateReady || isRestoringBackup) {
        relayStateRequestPending = true;
        return;
      }
      if (!relaySocket || relaySocket.readyState !== WebSocket.OPEN) {
        relayStateRequestPending = true;
        return;
      }
      relayStateRequestPending = false;
      const counts = getLibraryCounts();
      relaySend({
        type: 'STATE_REQUEST',
        proto: 1,
        sender: 'control',
        clientId: relayClientId,
        ts: Date.now(),
        forceSync: true,
        stateUpdatedAt: appStateUpdatedAt || 0,
        hasLibrary: (counts.songCount > 0 || counts.bibleCount > 0),
        songCount: counts.songCount,
        bibleCount: counts.bibleCount
      });
    }

    function flushRelayStateQueue() {
      if (relayStateIncludeSongs || relayStateIncludeBibles) {
        queueRelayStatePush({ includeSongs: relayStateIncludeSongs, includeBibles: relayStateIncludeBibles });
      }
      if (relayStateRequestPending) requestRelayState();
    }

    function handleRelayStateRequest(d) {
      if (!d || d.sender !== 'control') return;
      if (d.clientId && d.clientId === relayClientId) return;
      if (!stateReady || isRestoringBackup || isApplyingRemoteState) return;
      const counts = getLibraryCounts();
      const localHasLibrary = (counts.songCount > 0 || counts.bibleCount > 0);
      if (!localHasLibrary) return;
      if (d.forceSync) {
        sendRelayStatePush({
          includeSongs: counts.songCount > 0,
          includeBibles: counts.bibleCount > 0,
          bumpUpdatedAt: false
        });
        return;
      }
      const requesterHasLibrary = !!d.hasLibrary || Number(d.songCount || 0) > 0 || Number(d.bibleCount || 0) > 0;
      const requestUpdatedAt = Number(d.stateUpdatedAt || 0);
      const localUpdatedAt = Number(appStateUpdatedAt || 0);
      if (requestUpdatedAt && localUpdatedAt && requestUpdatedAt > localUpdatedAt) return;
      if (requesterHasLibrary && requestUpdatedAt && localUpdatedAt && requestUpdatedAt >= localUpdatedAt) return;
      sendRelayStatePush({
        includeSongs: counts.songCount > 0,
        includeBibles: counts.bibleCount > 0,
        bumpUpdatedAt: false
      });
    }

    function handleRelayStatePush(d) {
      if (!d || d.sender !== 'control') return;
      if (d.clientId && d.clientId === relayClientId) return;
      if (!stateReady || isRestoringBackup) {
        relayStateRequestPending = true;
        return;
      }
      if (!d.appState && !d.songRecords && !d.bibleRecords) return;
      /* A local verse take or clear is pushed at once; a state push that was
         already in flight from the other panel still carries the old live
         selection. Do not let it undo the action the operator just made. */
      if (localLiveActionAt && (Date.now() - localLiveActionAt) < 1500 && d.appState && d.appState.live) {
        const incomingLive = d.appState.live;
        const incomingPointer = JSON.stringify(incomingLive.livePointer || null);
        const localPointer = JSON.stringify(livePointer || null);
        const incomingCursor = Number(incomingLive.liveLineCursor || 0);
        const incomingIsLive = !!incomingLive.isLive;
        if (incomingPointer !== localPointer || incomingCursor !== Number(liveLineCursor || 0) || incomingIsLive !== !!isLive) {
          return;
        }
      }
      const incomingUpdatedAt = Number(d.stateUpdatedAt || 0);
      const localUpdatedAt = Number(appStateUpdatedAt || 0);
      const incomingHasLibrary =
        (Array.isArray(d.songRecords) ? d.songRecords.length : 0) > 0 ||
        (Array.isArray(d.bibleRecords) ? d.bibleRecords.length : 0) > 0 ||
        Number(d.songCount || 0) > 0 ||
        Number(d.bibleCount || 0) > 0;
      const localCounts = getLibraryCounts();
      const localHasLibrary = localCounts.songCount > 0 || localCounts.bibleCount > 0;

      if (!incomingHasLibrary && !localHasLibrary) {
        requestRelayState();
        return;
      }
      if (!localHasLibrary && incomingHasLibrary) {
        applyRelayState(d);
        return;
      }
      if (incomingUpdatedAt && localUpdatedAt && incomingUpdatedAt <= localUpdatedAt) return;
      applyRelayState(d);
    }

    function applyRelayState(payload) {
      if (relayStateApplying) return;
      relayStateApplying = true;
      isApplyingRemoteState = true;
      if (payload.stateUpdatedAt) {
        appStateUpdatedAt = payload.stateUpdatedAt;
      }
      const stateValue = payload.appState || null;
      const keepStrongs = bibleStrongsEnabled;
      const keepLabels = bibleVersionLabels;
      let songRecords = Array.isArray(payload.songRecords) ? payload.songRecords : null;
      let bibleRecords = Array.isArray(payload.bibleRecords) ? payload.bibleRecords : null;
      if (!songRecords) {
        songRecords = songs.map(song => buildSongRecord(song, { isNew: false }));
      }
      if (!bibleRecords) {
        bibleRecords = Object.keys(bibles).map(name => buildBibleRecord(name, bibles[name] || [], { isNew: false }));
      }
      applyLoadedState(stateValue, songRecords, bibleRecords, { runInit: false, stateUpdatedAt: payload.stateUpdatedAt || 0 });
      /* The display mirrors the corpus and the projection, not the panel's own
         view preferences. A push from it must not turn the operator's Strong's
         view off or forget what they renamed a translation to. */
      bibleStrongsEnabled = keepStrongs;
      bibleVersionLabels = keepLabels;
      saveState();
      const tasks = [];
      if (stateValue) {
        tasks.push(dbSetAppState(stateValue, { updatedAt: payload.stateUpdatedAt || Date.now() }));
      }
      if (Array.isArray(payload.songRecords)) {
        tasks.push(dbClearStore(STORE_SONGS).then(() => dbPutMany(STORE_SONGS, songRecords)));
      }
      if (Array.isArray(payload.bibleRecords)) {
        tasks.push(dbClearStore(STORE_BIBLES).then(() => dbPutMany(STORE_BIBLES, bibleRecords)));
      }
      Promise.all(tasks).catch(() => {}).finally(() => {
        relayStateApplying = false;
        isApplyingRemoteState = false;
        if (payload.stateUpdatedAt) {
          appStateUpdatedAt = payload.stateUpdatedAt;
        } else if (!appStateUpdatedAt) {
          appStateUpdatedAt = Date.now();
        }
      });
    }

    function resolveBibleVersionFromAi(payload) {
      const versions = Object.keys(bibles || {});
      if (!versions.length) return null;
      const candidate = String(
        payload?.versionId ||
        payload?.version ||
        payload?.translation ||
        payload?.candidates?.[0]?.versionId ||
        payload?.candidates?.[0]?.version ||
        payload?.candidates?.[0]?.translation ||
        ''
      ).trim();
      if (!candidate) return activeBibleVersion && bibles[activeBibleVersion] ? activeBibleVersion : versions[0];
      const lc = candidate.toLowerCase();
      const direct = versions.find(v => String(v).toLowerCase() === lc);
      if (direct) return direct;
      const includes = versions.find(v => String(v).toLowerCase().includes(lc) || lc.includes(String(v).toLowerCase()));
      if (includes) return includes;
      return activeBibleVersion && bibles[activeBibleVersion] ? activeBibleVersion : versions[0];
    }

    function getAiScriptureRef(payload) {
      if (!payload || typeof payload !== 'object') return '';
      const c0 = payload.candidates && payload.candidates[0] ? payload.candidates[0] : null;
      return String(
        payload.ref ||
        payload.reference ||
        payload.scripture ||
        (c0 && (c0.ref || c0.reference || c0.scripture)) ||
        ''
      ).trim();
    }

    function getPreferredAiLiveScriptureVersion(payload) {
      const resolved = resolveBibleVersionFromAi(payload || {});
      if (resolved) return resolved;
      const versions = Object.keys(bibles || {});
      return versions.length ? versions[0] : '';
    }

    function getAiLiveScriptureDetector() {
      if (aiLiveDetector) return aiLiveDetector;
      const api = window.BSPLiveScripture;
      if (!api || typeof api.createDetector !== 'function') return null;
      aiLiveDetector = api.createDetector({
        getChapters: function (versionId) {
          return (typeof bibles !== 'undefined' && bibles && bibles[versionId]) ? bibles[versionId] : null;
        },
        getLocalizedBookNames: function (versionId) {
          const meta = (typeof bibleVersionMeta !== 'undefined' && bibleVersionMeta && versionId)
            ? bibleVersionMeta[versionId]
            : null;
          return meta && Array.isArray(meta.localizedBookNames) ? meta.localizedBookNames : [];
        }
      });
      return aiLiveDetector;
    }

    function getCurrentBibleChapterContext() {
      let item = null;
      if (isLive && livePointer && livePointer.kind === 'bible') {
        const versionId = String(livePointer.version || '');
        const chapterIndex = Number(livePointer.index);
        item = (bibles && bibles[versionId] && bibles[versionId][chapterIndex]) ? bibles[versionId][chapterIndex] : null;
      } else if (sidebarTab === 'bible' && currentItem) {
        item = currentItem;
      }
      if (!item) return null;
      const extracted = extractBookAndChapter(item);
      const rawBook = String(extracted.book || item.book || '').trim();
      const chapter = Number(extracted.chap != null ? extracted.chap : item.chapter);
      if (!rawBook || !Number.isFinite(chapter) || chapter < 1) return null;
      const refApi = window.BSPBibleRef;
      const book = (refApi && typeof refApi.normalizeBookName === 'function' && refApi.normalizeBookName(rawBook)) || rawBook;
      return { book, chapter };
    }

    // ---- Verse embeddings (Studio's hybrid rerank) -------------
    // The panel cannot embed anything itself, so the helper supplies a query
    // vector per window and the panel holds the verse matrix. Both fail soft:
    // no vector or no matrix means the matcher is exactly the BM25 matcher it
    // was before this existed.
    const AI_EMBED_CHUNK = 512;
    let aiEmbedBuildVersion = '';
    let aiEmbedStatusAsked = false;

    function aiEmbeddings() {
      return window.BSPVerseEmbeddings || null;
    }

    /* The verses of a translation, in the order the matrix is built in: chapter
       items in order, verses in order. The helper embeds exactly this list, so
       the row index and the ref index stay aligned. */
    function aiVerseRows(versionId) {
      const items = (bibles && bibles[versionId]) || [];
      const rows = [];
      items.forEach((item) => {
        const meta = extractBookAndChapter(item);
        const book = String(meta.book || '');
        const chapter = Number(meta.chap);
        if (!book || !Number.isFinite(chapter)) return;
        String(item.content || '').split('\n').forEach((line) => {
          const match = String(line || '').trim().match(/^(\d+)\s+(.+)$/);
          if (!match) return;
          rows.push({ ref: `${book}|${chapter}|${Number(match[1])}`, text: String(match[2] || '').trim() });
        });
      });
      return rows;
    }

    function ensureAiVerseMatrix(versionId) {
      const api = aiEmbeddings();
      if (!api) return null;
      const cached = api.matrixFor(versionId);
      if (cached) return cached;
      const rows = aiVerseRows(versionId);
      if (!rows.length) return null;
      api.loadMatrix(versionId, rows.map((row) => row.ref)).catch(() => {});
      return null;
    }

    /* The build is driven from here because the panel owns the Bible text and
       its order. One chunk is in flight at a time; the helper's progress
       message is what releases the next one, so a slow machine paces itself.
       It starts on the first transcript, not at launch: an operator who never
       opens Live Scripture never pays for a 31 000-verse build. */
    function ensureAiVerseBuild(versionId) {
      if (aiEmbedBuildVersion || aiEmbedStatusAsked) return;
      if (!aiEmbeddings()) return;
      if (aiEmbeddings().matrixFor(versionId)) return;
      aiEmbedStatusAsked = true;
      relaySend({ type: 'ai:helper-control', action: 'verseVectorsStatus', versionId });
    }

    function startAiVerseBuild(versionId, from) {
      if (aiEmbedBuildVersion) return;
      const rows = aiVerseRows(versionId);
      if (!rows.length) return;
      aiEmbedBuildVersion = versionId;
      sendAiVerseChunk(versionId, Math.max(0, Number(from) || 0), rows);
    }

    function sendAiVerseChunk(versionId, start, rows) {
      const list = rows || aiVerseRows(versionId);
      if (start >= list.length) return;
      const chunk = list.slice(start, start + AI_EMBED_CHUNK).map((row) => row.text);
      relaySend({
        type: 'ai:helper-control',
        action: 'embedVerseChunk',
        versionId,
        start,
        total: list.length,
        texts: chunk
      });
    }

    function advanceAiVerseBuild(message) {
      const versionId = String(message && message.versionId || '');
      const state = String(message && message.state || '');
      const done = Number(message && message.done) || 0;
      const count = Number(message && message.count) || 0;
      /* The status reply: either the matrix is already there, or a partial
         build is resumed from the count on disk. */
      if (!aiEmbedBuildVersion && state !== 'building') {
        if (state === 'ready') { ensureAiVerseMatrix(versionId); return; }
        if (state === 'absent' || state === 'failed') { startAiVerseBuild(versionId, done); return; }
        return;
      }
      if (versionId !== aiEmbedBuildVersion) return;
      if (state === 'ready' || state === 'failed') {
        aiEmbedBuildVersion = '';
        if (state === 'ready') ensureAiVerseMatrix(versionId);
        return;
      }
      if (state === 'building' && count > 0 && done < count) sendAiVerseChunk(versionId, done);
    }

    function aiQueryVectorFor(text) {
      const api = aiEmbeddings();
      if (!api) return null;
      /* Ask for this window's vector, then use whatever has already arrived.
         The first look at a window usually has none; the second does, which is
         the same "one detection old" trade Studio makes with its 150 ms cap. */
      api.requestQueryVector(text).catch(() => {});
      return api.cachedQueryVector(text);
    }

    // ---- Close Match (Studio's close-match-history) -------------
    // The verse that held the best slot and then lost it. Panel history only:
    // it never touches the wall, the detection rules or the projection.
    let aiCloseMatches = [];
    let aiBestSlot = null;

    function recordAiBestSlot(match, versionId) {
      const api = window.BSPCloseMatches;
      if (!api) return;
      const next = api.bestSlotFrom(match, versionId, Date.now());
      if (!next) return;
      const handoff = api.handoffOnReplacement(aiBestSlot, next.reference);
      if (handoff) aiCloseMatches = api.rememberCloseMatch(aiCloseMatches, handoff);
      aiBestSlot = next;
      updateAiRelayDebugState({
        closeMatch: aiCloseMatches.length
          ? `${aiCloseMatches.length} · ${aiCloseMatches[0].reference} (${api.closeMatchAge(aiCloseMatches[0].seenAt, Date.now())})`
          : '-'
      });
    }

    /* The history, for anything that wants to show it. A surface is a UI
       decision, so this is the seam rather than a new element. */
    window.bspGetAiCloseMatches = function bspGetAiCloseMatches() {
      return aiCloseMatches.slice();
    };

    function detectAiScriptureFromTranscript(payload, versionId, isFinal) {
      const detector = getAiLiveScriptureDetector();
      const text = String(payload && payload.text || '').trim();
      if (!detector || !text) return { bestHit: null, suggestions: [] };
      const learnedRef = getLearnedAiRef(text);
      if (learnedRef && !/\bverse\b/i.test(detector.normalizeTranscript(text))) {
        const learnedHit = buildAiDirectMatchFromRef(learnedRef, versionId, 'learned-reference');
        if (learnedHit) return { bestHit: learnedHit, suggestions: [learnedHit] };
      }
      const detection = detector.detectTranscript(text, versionId, {
        isFinal,
        limit: AI_LIVE_SCRIPTURE_MAX_SUGGESTIONS,
        fallbackContext: getCurrentBibleChapterContext(),
        queryVector: aiQueryVectorFor(text),
        matrix: ensureAiVerseMatrix(versionId)
      });
      if (detection.directMatches && detection.directMatches.length) {
        const directMatches = detection.directMatches.slice(0, AI_LIVE_SCRIPTURE_MAX_SUGGESTIONS);
        return {
          bestHit: detection.bestMatch || directMatches[0],
          suggestions: directMatches
        };
      }
      const quoted = (detection.quotedMatches || []).slice(0, AI_LIVE_SCRIPTURE_MAX_SUGGESTIONS);
      return { bestHit: quoted[0] || null, suggestions: quoted };
    }

    function formatAiMatchRef(match) {
      if (!match || !Number(match.verseStart)) return '';
      if (match.displayRef) return String(match.displayRef).trim();
      if (match.ref && /:/.test(String(match.ref))) return String(match.ref).trim();
      if (!match.book || !Number(match.chapter)) return '';
      const versePart = `${match.verseStart}${match.verseEnd ? `-${match.verseEnd}` : ''}`;
      return `${match.book} ${match.chapter}:${versePart}`;
    }

    function normalizeAiSongText(value) {
      return normalizeSearchText(String(value || '')
        .replace(/\[[^[\]\n]{1,60}\]/g, ' ')
        .replace(/^(verse|chorus|bridge|refrain|pre[-\s]?chorus|intro|outro|tag|hook)\s*(\d+|[ivxlcdm]+)?\s*[:.\-]?/gim, ' ')
        .replace(/\s+/g, ' ')
        .trim());
    }

    function getAiSongIndexSignature() {
      return (Array.isArray(songs) ? songs : []).map((song, index) => {
        const title = String(song && song.title || '');
        const content = String(song && song.content || song && song.text || '');
        return `${index}:${song && song.id || ''}:${title.length}:${content.length}:${title}:${content.slice(0, 80)}:${content.slice(-80)}`;
      }).join('|');
    }

    function buildAiLiveSongIndex() {
      const list = Array.isArray(songs) ? songs : [];
      const signature = getAiSongIndexSignature();
      if (aiLiveSongIndexCache && aiLiveSongIndexCache.signature === signature) return aiLiveSongIndexCache;

      const entries = [];
      list.forEach((song, songIndex) => {
        if (!song) return;
        const title = String(song.title || '').trim();
        const content = String(song.content || song.text || '').trim();
        const normalizedTitle = normalizeAiSongText(title);
        const titleTokens = normalizedTitle.split(/\s+/).filter(Boolean);
        const pages = (typeof getPagesFromItem === 'function') ? getPagesFromItem(song, false) : [];
        const sourcePages = pages.length ? pages : [{ raw: content, tag: 'Lyrics' }];
        sourcePages.forEach((page, pageIndex) => {
          const raw = String(page && page.raw || '').trim();
          const pushEntry = (entryRaw, entryPageIndex, pageLabel, pageSnapshot = null) => {
            const normalized = normalizeAiSongText(`${title}\n${entryRaw}`);
            const lyricNormalized = normalizeAiSongText(entryRaw);
            const tokens = normalized.split(/\s+/).filter((token) => token && !AI_LIVE_SCRIPTURE_STOPWORDS.has(token));
            if (!normalized || !tokens.length) return;
            entries.push({
              kind: 'song',
              songIndex,
              pageIndex: entryPageIndex,
              title,
              songTitle: title,
              pageLabel,
              excerpt: String(entryRaw || '').split('\n').map(line => line.trim()).filter(Boolean).slice(0, 4).join(' / '),
              normalized,
              lyricNormalized,
              normalizedTitle,
              titleTokens,
              tokens,
              pageSnapshot
            });
          };
          const pageLabel = String(page && page.tag || `Part ${pageIndex + 1}`);
          pushEntry(raw, pageIndex, pageLabel);
          raw.split('\n').map(line => line.trim()).filter(Boolean).forEach((line) => {
            pushEntry(line, pageIndex, pageLabel, {
              text: line,
              raw: line,
              tag: pageLabel,
              verseCount: 1
            });
          });
        });
      });

      aiLiveSongIndexCache = { signature, entries };
      return aiLiveSongIndexCache;
    }

    function detectAiSongCandidates(transcript, opts = {}) {
      const index = buildAiLiveSongIndex();
      const normalized = normalizeAiSongText(transcript);
      if (!normalized) return [];
      const tokens = normalized.split(/\s+/).filter((token) => token && !AI_LIVE_SCRIPTURE_STOPWORDS.has(token));
      if (tokens.length < (opts.minTokens || 2) && normalized.length < 8) return [];
      const tokenSet = new Set(tokens);
      const minScore = Number(opts.minScore) || 0.85;
      const limit = Math.max(1, Number(opts.limit) || AI_LIVE_SONG_MAX_SUGGESTIONS);
      const bySong = new Map();

      index.entries.forEach((entry) => {
        let overlap = 0;
        const uniqueEntryTokens = new Set(entry.tokens);
        tokenSet.forEach((token) => {
          if (uniqueEntryTokens.has(token)) overlap += 1;
        });
        const overlapRatio = overlap / Math.max(1, tokenSet.size);
        const entryCoverage = overlap / Math.max(1, uniqueEntryTokens.size);
        const titleContained = entry.normalizedTitle && normalized.includes(entry.normalizedTitle) ? 0.8 : 0;
        const titlePrefix = entry.normalizedTitle && entry.normalizedTitle.startsWith(normalized) ? 0.55 : 0;
        const lyricContained = entry.lyricNormalized && (entry.lyricNormalized.includes(normalized) || normalized.includes(entry.lyricNormalized.slice(0, Math.min(60, entry.lyricNormalized.length)))) ? 0.45 : 0;
        const exactLineBoost = entry.pageSnapshot && entry.lyricNormalized && (entry.lyricNormalized.includes(normalized) || normalized.includes(entry.lyricNormalized)) ? 0.35 : 0;
        const score = overlapRatio + entryCoverage + titleContained + titlePrefix + lyricContained + exactLineBoost;
        if (score < minScore) return;
        const reason = titleContained || titlePrefix ? 'title-match' : (lyricContained ? 'phrase-match' : 'close-phrase');
        const candidate = {
          kind: 'song',
          songIndex: entry.songIndex,
          pageIndex: entry.pageIndex,
          title: entry.title,
          songTitle: entry.songTitle,
          pageLabel: entry.pageLabel,
          excerpt: entry.excerpt,
          reason,
          confidence: Number(score.toFixed(3)),
          pageSnapshot: entry.pageSnapshot || null
        };
        const existing = bySong.get(entry.songIndex);
        if (!existing || candidate.confidence > existing.confidence || (candidate.pageSnapshot && !existing.pageSnapshot && candidate.confidence >= existing.confidence - 0.25)) {
          bySong.set(entry.songIndex, candidate);
        }
      });

      return Array.from(bySong.values())
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, limit);
    }

    function getAiSongMatchKey(match) {
      if (!match) return '';
      return `${match.songIndex}:${match.pageIndex}:${match.title || ''}`;
    }

    function applyAiSongSelection(match, opts = {}) {
      if (!match || !Array.isArray(songs)) return false;
      const songIndex = Number(match.songIndex);
      if (!Number.isInteger(songIndex) || songIndex < 0 || songIndex >= songs.length) return false;
      setSidebarTab('songs');
      buttonContextTab = 'songs';
      selectItem(songIndex, { skipButtonView: true });
      const pages = getPagesFromItem(currentItem, false);
      const pageIndex = Math.max(0, Math.min(pages.length - 1, Number(match.pageIndex) || 0));
      lineCursor = pageIndex;
      updateButtonView();
      if (opts.suppressLiveProject) return true;
      aiPendingSongPageSnapshot = match.pageSnapshot ? { songIndex, pageSnapshot: match.pageSnapshot } : null;
      projectLive(true);
      aiPendingSongPageSnapshot = null;
      showToast(`Song live: ${match.title || 'Selected song'}`);
      return true;
    }

    function handleAiSongTranscript(d) {
      const transcriptText = String(d.text || '');
      const isFinal = !!d.isFinal;
      const suggestions = detectAiSongCandidates(transcriptText, {
        minTokens: isFinal ? 3 : 2,
        minScore: isFinal ? 0.82 : 1.05,
        limit: AI_LIVE_SONG_MAX_SUGGESTIONS
      });
      const bestHit = suggestions[0] || null;
      const hudPayload = {
        mode: 'song',
        transcript: transcriptText,
        isFinal
      };
      if (bestHit) {
        hudPayload.bestHit = bestHit;
        hudPayload.suggestions = suggestions;
      }
      updateAiLiveScriptureHud(hudPayload);
      if (!bestHit) {
        if (isFinal) updateAiRelayDebugState({ action: 'transcript received but no song inferred' });
        return;
      }
      const settings = getAiHudSettings();
      const matchKey = getAiSongMatchKey(bestHit);
      const now = Date.now();
      const shouldProject = settings.autoProject !== false && (isFinal || bestHit.confidence >= 1.4);
      updateAiRelayDebugState({
        scripture: bestHit.title || '-',
        action: shouldProject ? 'song inferred from transcript' : 'song detected - auto project OFF'
      });
      if (!shouldProject || !matchKey || (matchKey === aiLastSongKey && (now - aiLastSongAt) < 6000)) return;
      aiLastSongKey = matchKey;
      aiLastSongAt = now;
      applyAiSongSelection(bestHit);
    }

    window.bspLsHudProjectSongMatch = function (matchJson) {
      try {
        const match = typeof matchJson === 'string' ? JSON.parse(matchJson) : matchJson;
        const settings = getAiHudSettings();
        applyAiSongSelection(match, { suppressLiveProject: settings.autoProject === false });
      } catch (_) {}
    };

    function extractAiVerseExcerpt(item, verseStart) {
      if (!item || !Number.isFinite(Number(verseStart))) return '';
      const target = Number(verseStart);
      const line = String(item.content || '').split('\n').find((raw) => {
        const m = String(raw || '').trim().match(/^(\d+)\s+(.+)$/);
        return m && Number(m[1]) === target;
      });
      const hit = String(line || '').trim().match(/^(\d+)\s+(.+)$/);
      return hit ? String(hit[2] || '').trim() : '';
    }

    function buildAiDirectMatchFromRef(ref, versionId, reason = 'direct-reference') {
      const cleanRef = String(ref || '').trim();
      if (!cleanRef || !versionId || !bibles || !bibles[versionId]) return null;
      const parsed = parseBibleReferenceQuery(cleanRef);
      if (!parsed) return null;
      const chapterMatch = findBibleReferenceChapter(versionId, parsed);
      if (!chapterMatch) return null;
      const chapterItem = bibles[versionId][chapterMatch.chapterIndex];
      const hasExplicitVerse = !!parsed.versePrefix;
      const verseStart = hasExplicitVerse ? Number(parsed.versePrefix) : null;
      const verseEnd = hasExplicitVerse && parsed.verseEnd != null ? Number(parsed.verseEnd) : null;
      const book = parsed.canonicalBook || chapterMatch.parsed?.book || parsed.book;
      const chapter = parsed.chapter || chapterMatch.parsed?.chapter || parsed.chapter;
      const displayRef = parsed.displayRef || (hasExplicitVerse
        ? `${book} ${chapter}:${verseStart}${verseEnd ? '-' + verseEnd : ''}`
        : `${book} ${chapter}`);
      return {
        book,
        chapter,
        chapterStart: parsed.chapterStart,
        chapterEnd: parsed.chapterEnd,
        ref: displayRef,
        displayRef,
        verseStart,
        verseEnd,
        verseGiven: hasExplicitVerse,
        ranges: parsed.ranges,
        verseNumbers: parsed.verseNumbers,
        isRange: !!parsed.isRange,
        isVerseRange: !!parsed.isVerseRange,
        isChapterRange: !!parsed.isChapterRange,
        isList: !!parsed.isList,
        isCrossChapter: !!parsed.isCrossChapter,
        versionId,
        reason,
        confidence: 1,
        excerpt: hasExplicitVerse ? extractAiVerseExcerpt(chapterItem, verseStart) : ''
      };
    }

    function getAiHudSettings() {
      if (typeof window.bspGetLiveScriptureHudSettings === 'function') {
        try {
          const hud = window.bspGetLiveScriptureHudSettings();
          return {
            autoProject: hud && hud.autoProject !== false,
            autoProjectQuoted: !!(hud && hud.autoProjectQuoted),
            aiMode: hud && hud.aiMode === 'song' ? 'song' : 'bible'
          };
        } catch (_) {}
      }
      return { autoProject: true, autoProjectQuoted: false, aiMode: 'bible' };
    }

    function updateAiLiveScriptureHud(payload = {}) {
      if (typeof window.bspLiveScriptureHudUpdate !== 'function') return;
      try { window.bspLiveScriptureHudUpdate(payload); } catch (_) {}
    }

    window.bspLsHudProjectMatch = function (matchJson) {
      try {
        const match = typeof matchJson === 'string' ? JSON.parse(matchJson) : matchJson;
        if (!match || !match.book || !match.chapter || !match.verseStart) return;
        const ref = String(match.displayRef || match.ref || (String(match.book) + ' ' + String(match.chapter) + ':' + String(match.verseStart)
          + (match.verseEnd ? ('-' + String(match.verseEnd)) : ''))).trim();
        applyAiScriptureSelection({ ref, versionId: match.versionId || '' });
      } catch (_) {}
    };

    function getAiNavigationCommand(transcript) {
      const api = window.BSPLiveScripture;
      if (!api || typeof api.detectNavigationCommand !== 'function') return '';
      return api.detectNavigationCommand(transcript) || '';
    }

    /* "Read from the King James" is a command, not a citation: it says which
       translation the next verse should be read from. The matcher lives in
       live-scripture-detection.js beside the detector, because it reads the
       same transcript; this only supplies the versions the panel holds. */
    function getAiVersionRequest(transcript) {
      const api = window.BSPLiveScripture;
      if (!api || typeof api.detectVersionRequest !== 'function') return null;
      const available = (bibles && typeof bibles === 'object') ? Object.keys(bibles) : [];
      if (!available.length) return null;
      return api.detectVersionRequest(transcript, available);
    }

    function navigateAiScriptureCommand(command) {
      const cmd = String(command || '').toLowerCase();
      if (!cmd) return false;
      let versionId = '';
      let chapterIndex = -1;
      let item = null;
      let pageIndex = 0;

      if (isLive && livePointer && livePointer.kind === 'bible') {
        versionId = String(livePointer.version || '');
        chapterIndex = Number(livePointer.index);
        item = (bibles && bibles[versionId] && bibles[versionId][chapterIndex]) ? bibles[versionId][chapterIndex] : null;
        pageIndex = Math.max(0, Number(liveLineCursor) || 0);
      } else if (sidebarTab === 'bible' && currentItem) {
        versionId = String(currentItem.version || activeBibleVersion || '');
        chapterIndex = Number(currentIndex);
        item = currentItem;
        pageIndex = Math.max(0, Number(lineCursor) || 0);
      }
      if (!versionId || !item || chapterIndex < 0) {
        showToast('Project a Bible verse first');
        return false;
      }

      const pages = getPagesFromItem(item, true);
      if (!Array.isArray(pages) || !pages.length) return false;
      pageIndex = Math.max(0, Math.min(pageIndex, pages.length - 1));
      let targetIndex = pageIndex;
      if (cmd === 'next') targetIndex = Math.min(pages.length - 1, pageIndex + 1);
      else if (cmd === 'previous') targetIndex = Math.max(0, pageIndex - 1);
      else if (cmd === 'first') targetIndex = 0;
      else if (cmd === 'last') targetIndex = pages.length - 1;
      else return false;

      if (targetIndex === pageIndex) {
        if (cmd === 'next' || cmd === 'last') showToast('Already at the last verse of this chapter');
        else showToast('Already at the first verse of this chapter');
        return false;
      }

      setSidebarTab('bible');
      buttonContextTab = 'bible';
      if (activeBibleVersion !== versionId) {
        activeBibleVersion = versionId;
        renderVersionBar();
      }
      selectItem(chapterIndex, { skipButtonView: true });
      lineCursor = targetIndex;
      updateButtonView();
      projectLive(true);
      showToast(`Scripture ${cmd} verse`);
      return true;
    }

    function normalizeAiLearningKey(value) {
      return String(value || '')
        .toLowerCase()
        .replace(/([a-z])\s*-\s*([a-z])/g, '$1 $2')
        .replace(/\bromance\b/g, 'romans')
        .replace(/\bvasthen\b/g, 'verse ten')
        .replace(/\b(verstain|bastain|basten)\b/g, 'verse ten')
        .replace(/\b(v[ae]s+t?s?|vess|ves|versus)\b/g, 'verse')
        .replace(/\b(?:and\s+)?that'?s\s+([a-z0-9\- ]+)$/g, 'verse $1')
        .replace(/[()\[\],;!?.]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function isNumberOnlyPhrase(raw) {
      const tokenSynonyms = {
        won: 'one', wan: 'one', on: 'one',
        to: 'two', too: 'two', tu: 'two',
        seek: 'six', seeks: 'six',
        fight: 'five', fights: 'five',
        ate: 'eight', eights: 'eight', eighth: 'eight', eigth: 'eight'
      };
      const units = new Set([
        'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
        'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
        'seventeen', 'eighteen', 'nineteen'
      ]);
      const tens = new Set(['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']);
      const tokens = String(raw || '')
        .toLowerCase()
        .replace(/[^a-z0-9\- ]+/g, ' ')
        .replace(/-/g, ' ')
        .split(/\s+/)
        .filter(Boolean)
        .map((token) => tokenSynonyms[token] || token);
      if (!tokens.length) return false;
      return tokens.every((token) => {
        if (/^\d+$/.test(token)) return true;
        if (units.has(token) || tens.has(token) || token === 'hundred') return true;
        return token === 'and' || token === 'the' || token === 'verse' || token === 'chapter';
      });
    }

    function loadAiLearningEntries() {
      try {
        const raw = window.localStorage.getItem(AI_LEARNING_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
          .map((entry) => ({
            key: normalizeAiLearningKey(entry && entry.key),
            ref: String((entry && entry.ref) || '').trim(),
            hits: Math.max(1, Number((entry && entry.hits) || 1)),
            ts: Number((entry && entry.ts) || Date.now())
          }))
          .filter((entry) => entry.key && entry.ref && !isNumberOnlyPhrase(entry.key))
          .slice(0, AI_LEARNING_MAX_ENTRIES);
      } catch (_) {
        return [];
      }
    }

    function saveAiLearningEntries() {
      try {
        window.localStorage.setItem(AI_LEARNING_STORAGE_KEY, JSON.stringify(aiLearningEntries.slice(0, AI_LEARNING_MAX_ENTRIES)));
      } catch (_) {}
    }

    function getLearnedAiRef(transcript) {
      const key = normalizeAiLearningKey(transcript);
      if (isNumberOnlyPhrase(key)) return '';
      if (!key || !aiLearningEntries.length) return '';
      const hit = aiLearningEntries.find((entry) => entry.key === key);
      return hit ? hit.ref : '';
    }

    function teachAiLearning(transcript, ref) {
      const key = normalizeAiLearningKey(transcript);
      const cleanRef = String(ref || '').trim();
      if (isNumberOnlyPhrase(key)) return;
      if (!key || !cleanRef) return;
      const existing = aiLearningEntries.find((entry) => entry.key === key);
      if (existing) {
        existing.ref = cleanRef;
        existing.hits = Math.max(1, Number(existing.hits || 1) + 1);
        existing.ts = Date.now();
      } else {
        aiLearningEntries.unshift({ key, ref: cleanRef, hits: 1, ts: Date.now() });
      }
      aiLearningEntries.sort((a, b) => {
        const hitDiff = Number(b.hits || 0) - Number(a.hits || 0);
        if (hitDiff !== 0) return hitDiff;
        return Number(b.ts || 0) - Number(a.ts || 0);
      });
      aiLearningEntries = aiLearningEntries.slice(0, AI_LEARNING_MAX_ENTRIES);
      saveAiLearningEntries();
    }

    function applyAiScriptureSelection(payload) {
      const ref = getAiScriptureRef(payload);
      if (!ref) {
        updateAiRelayDebugState({ action: 'scripture ignored: empty ref' });
        return false;
      }
      const versionId = resolveBibleVersionFromAi(payload);
      updateAiRelayDebugState({ scripture: ref, action: `scripture received (${versionId || 'no version'})` });
      if (!versionId || !bibles[versionId]) {
        updateAiRelayDebugState({ action: `scripture failed: version missing (${versionId || 'none'})` });
        return false;
      }
      const parsed = parseBibleReferenceQuery(ref);
      if (!parsed) {
        updateAiRelayDebugState({ action: `scripture failed: parse error (${ref})` });
        return false;
      }
      const chapterMatch = findBibleReferenceChapter(versionId, parsed);
      if (!chapterMatch) {
        updateAiRelayDebugState({ action: `scripture failed: verse not found (${ref})` });
        return false;
      }

      const suppressLiveProject = !!(payload && payload.suppressLiveProject);
      /* A detection must not take the search box. While the operator is in it
         the chapter still moves underneath — following live is the point — but
         the tab they are on, what they typed and the results it produced stay
         exactly as they were. */
      const typing = isBibleSearchBoxFocused();
      const typingTab = sidebarTab;
      const typingValue = typing ? getBibleSearchBoxValue() : '';
      if (!typing) {
        setSidebarTab('bible');
        buttonContextTab = 'bible';
      }
      if (activeBibleVersion !== versionId) {
        activeBibleVersion = versionId;
        renderVersionBar();
      }

      const verseStart = parsed.versePrefix || null;
      const idx = chapterMatch.chapterIndex;
      selectItem(idx, { skipButtonView: true, list: typing ? (bibles[versionId] || []) : undefined });
      if (verseStart) {
        setBibleGroupAnchor(verseStart, currentItem);
        const pages = getPagesFromItem(currentItem, true);
        const pageIdx = pages.findIndex(p => matchesVerseStart(p.raw, verseStart));
        if (pageIdx !== -1) lineCursor = pageIdx;
      }
      if (!typing || typingTab === 'bible') updateButtonView();
      if (!suppressLiveProject) {
        projectLive(true, typing && typingTab !== 'bible' ? { quiet: true } : undefined);
      }
      if (typing) restoreBibleSearchAfterDetection(typingTab, typingValue);
      else clearBibleSearchForDetection();

      if (currentItem) {
        const extracted = extractBookAndChapter(currentItem);
        addBibleRecentReference(buildBibleRefEntry(extracted.book, extracted.chap, verseStart, null, activeBibleVersion));
      }
      if (suppressLiveProject) {
        updateAiRelayDebugState({ action: `scripture staged (awaiting verse) (${ref})` });
      } else {
        updateAiRelayDebugState({ action: `scripture live projected (${ref})` });
        showToast(`Scripture live: ${ref}`);
      }
      return true;
    }

    function handleSyncMessage(d) {
      if (!d) return;
      updateAiRelayDebugState({ lastType: d.type || 'unknown' });
      if (d.type === 'PING') {
        if (d.__remoteMeta && d.__remoteMeta.viaRelay) {
          relaySend({ type: 'PONG', ts: Date.now() });
        }
        if (d.sender === 'display') {
          replayDisplaySyncState('display ping');
        }
        return;
      }
      if (d.type === 'PONG' || d.type === 'HELLO') {
        markDisplayOnline();
        if (d.type === 'PONG' && d.__remoteMeta && d.__remoteMeta.viaRelay) {
          remoteShowPendingPingAt = 0;
          remoteShowLastHeartbeatAt = Date.now();
          setRemoteShowConnectionState('connected');
          updateRelayUi();
        }
        if (d.type === 'HELLO' && (!d.sender || d.sender === 'display')) {
          if (!stateReady) {
            pendingHello = true;
          } else if (d.keepalive !== true) {
            // A keepalive only says the display is still there. Replaying state for it
            // every couple of seconds restarts the output's animation each time.
            replayDisplaySyncState('display hello');
          }
        }
        return;
      }
      if (d.type === 'STATE_REQUEST') {
        updateAiRelayDebugState({ action: 'state request received' });
        handleRelayStateRequest(d);
        return;
      }
      if (d.type === 'STATE_PUSH') {
        updateAiRelayDebugState({ action: `state push received (${Number(d.songCount || 0)} songs / ${Number(d.bibleCount || 0)} bibles)` });
        handleRelayStatePush(d);
        return;
      }
      if (d.type === 'ai:status') {
        const running = !!d.running;
        updateAiRelayDebugState({ action: running ? 'ai helper running' : 'ai helper stopped' });
        if (typeof window.bspSetAiHelperRunning === 'function') {
          try { window.bspSetAiHelperRunning(running); } catch (_) {}
        }
        return;
      }
      if (d.type === 'ai:helper-state') {
        const helperState = d.state && typeof d.state === 'object' ? d.state : null;
        if (!helperState) return;
        updateAiRelayDebugState({ action: 'helper state (' + String(helperState.engine || 'none') + ')' });
        if (typeof window.bspApplyAiHelperState === 'function') {
          try { window.bspApplyAiHelperState(helperState); } catch (_) {}
        }
        return;
      }
      if (d.type === 'ai:embed-vector') {
        const api = aiEmbeddings();
        if (api) { try { api.handleEmbedVector(d); } catch (_) {} }
        return;
      }
      if (d.type === 'ai:verse-vectors') {
        const api = aiEmbeddings();
        if (api) { try { api.handleVerseVectors(d); } catch (_) {} }
        advanceAiVerseBuild(d);
        return;
      }
      if (d.type === 'ai:scripture') {
        if (getAiHudSettings().aiMode === 'song') {
          updateAiLiveScriptureHud({ mode: 'song', transcript: String(d.text || '') });
          updateAiRelayDebugState({ action: 'scripture message ignored while AI song mode is active' });
          return;
        }
        const ref = getAiScriptureRef(d);
        const versionId = getPreferredAiLiveScriptureVersion(d);
        const parsedRef = ref ? parseBibleReferenceQuery(ref) : null;
        const refHasVerse = !!(parsedRef && parsedRef.versePrefix);
        const bestHit = buildAiDirectMatchFromRef(ref, versionId, 'direct-reference');
        if (ref) {
          aiLastScriptureRef = ref;
          aiLastScriptureAt = Date.now();
        }
        const suggestions = [];
        if (bestHit) suggestions.push(bestHit);
        const hudPayload = {
          transcript: String(d.text || ''),
          isFinal: true
        };
        if (bestHit) {
          hudPayload.bestHit = bestHit;
          hudPayload.suggestions = suggestions;
        }
        updateAiLiveScriptureHud(hudPayload);
        const settings = getAiHudSettings();
        updateAiRelayDebugState({
          scripture: ref || '-',
          action: (settings.autoProject && refHasVerse)
            ? 'ai:scripture received (auto project ON)'
            : (refHasVerse ? 'ai:scripture received (auto project OFF)' : 'ai:scripture chapter received (staged)')
        });
        if (ref && !refHasVerse) {
          applyAiScriptureSelection({
            ...d,
            suppressLiveProject: true
          });
        } else if (settings.autoProject) {
          applyAiScriptureSelection(d);
        }
        return;
      }
      if (d.type === 'ai:scripture-nav') {
        if (getAiHudSettings().aiMode === 'song') return;
        const nav = String(d.command || '');
        updateAiRelayDebugState({ action: `scripture nav command received (${nav || 'none'})` });
        navigateAiScriptureCommand(nav);
        return;
      }
      if (d.type === 'ai:transcript') {
        const transcriptText = String(d.text || '');
        const isFinal = !!d.isFinal;
        updateAiRelayDebugState({ transcript: transcriptText || '-', action: isFinal ? 'final transcript received' : 'partial transcript received' });
        if (getAiHudSettings().aiMode === 'song') {
          handleAiSongTranscript(d);
          return;
        }

        /* A spoken version request changes which translation the detection
           below reads from, so it is resolved before the detection runs —
           the same order Studio uses, after the navigation commands. */
        let requestedVersionId = '';
        if (isFinal) {
          const versionRequest = getAiVersionRequest(d.text || '');
          if (versionRequest && versionRequest.available) {
            requestedVersionId = versionRequest.versionId;
            if (activeBibleVersion !== requestedVersionId) changeActiveBibleVersion(requestedVersionId);
            updateAiRelayDebugState({ action: `bible version requested (${versionRequest.label})` });
          } else if (versionRequest) {
            /* The operator asked for a translation that is not in the panel.
               Saying so by name is the difference between "it did not hear me"
               and "I do not have that one". */
            showToast(`${versionRequest.label} is not installed`);
            updateAiRelayDebugState({ action: `bible version not installed (${versionRequest.label})` });
          }
        }

        const versionId = requestedVersionId || getPreferredAiLiveScriptureVersion(d);
        ensureAiVerseBuild(versionId);
        const detected = detectAiScriptureFromTranscript(d, versionId, isFinal);
        const bestHit = detected.bestHit;
        const suggestions = detected.suggestions;
        recordAiBestSlot(bestHit, versionId);

        const hudPayload = {
          transcript: transcriptText,
          isFinal
        };
        if (bestHit) {
          hudPayload.bestHit = bestHit;
          hudPayload.suggestions = suggestions;
        } else if (suggestions.length) {
          hudPayload.suggestions = suggestions;
        }
        updateAiLiveScriptureHud(hudPayload);

        // Auto-project direct references immediately (real-time) when autoProject is ON,
        // even on partial transcripts — so display is in sync with the HUD best hit arrival.
        if (bestHit && !String(bestHit.reason || '').startsWith('quoted-verse')) {
          const settingsEarly = getAiHudSettings();
          if (settingsEarly.autoProject) {
            const nowEarly = Date.now();
            const earlyRef = formatAiMatchRef(bestHit);
            const stageRef = earlyRef || String(bestHit.ref || '').trim();
            if (stageRef && !(stageRef === aiLastScriptureRef && (nowEarly - aiLastScriptureAt) < 6000)) {
              aiLastScriptureRef = stageRef;
              aiLastScriptureAt = nowEarly;
              applyAiScriptureSelection({
                ref: stageRef,
                versionId: bestHit.versionId || d.versionId || d.version || d.translation || null,
                suppressLiveProject: !earlyRef
              });
              if (!isFinal && earlyRef) teachAiLearning(d.text || '', earlyRef);
            }
          }
        }

        // Auto-project quoted/paraphrase matches in real-time when confidence is very high
        // and autoProjectQuoted is ON — mirrors real-time behaviour of direct references.
        const AI_QUOTED_REALTIME_THRESHOLD = 0.92;
        if (bestHit && String(bestHit.reason || '').startsWith('quoted-verse')) {
          const settingsQuoted = getAiHudSettings();
          if (settingsQuoted.autoProjectQuoted && typeof bestHit.confidence === 'number' && bestHit.confidence >= AI_QUOTED_REALTIME_THRESHOLD) {
            const nowQuoted = Date.now();
            const quotedRef = formatAiMatchRef(bestHit);
            if (quotedRef && !(quotedRef === aiLastScriptureRef && (nowQuoted - aiLastScriptureAt) < 6000)) {
              aiLastScriptureRef = quotedRef;
              aiLastScriptureAt = nowQuoted;
              applyAiScriptureSelection({ ref: quotedRef, versionId: bestHit.versionId || d.versionId || d.version || d.translation || null });
            }
          }
        }

        if (!isFinal) return;
        const navCommand = getAiNavigationCommand(d.text || '');
        if (navCommand) {
          updateAiRelayDebugState({ action: `scripture nav inferred (${navCommand})` });
          navigateAiScriptureCommand(navCommand);
          return;
        }
        if (!bestHit) {
          updateAiRelayDebugState({ action: 'transcript received but no scripture inferred' });
          return;
        }
        const now = Date.now();
        const bestRef = formatAiMatchRef(bestHit);
        const stageRef = bestRef || String(bestHit.ref || '').trim();
        if (stageRef && stageRef === aiLastScriptureRef && (now - aiLastScriptureAt) < 6000) return;
        aiLastScriptureRef = stageRef;
        aiLastScriptureAt = now;
        const isQuoted = String(bestHit.reason || '').startsWith('quoted-verse');
        const settings = getAiHudSettings();
        const shouldAutoProject = isQuoted ? settings.autoProjectQuoted : settings.autoProject;
        updateAiRelayDebugState({
          scripture: stageRef || '-',
          action: shouldAutoProject
            ? `scripture inferred from transcript (${isQuoted ? 'quoted' : 'direct'})`
            : `scripture detected (${isQuoted ? 'quoted' : 'direct'}) - auto project OFF`
        });
        if (!stageRef) return;
        if (!bestRef) {
          applyAiScriptureSelection({
            ref: stageRef,
            versionId: bestHit.versionId || d.versionId || d.version || d.translation || null,
            suppressLiveProject: true
          });
          return;
        }
        if (!shouldAutoProject) return;
        const applied = applyAiScriptureSelection({
          ref: stageRef,
          versionId: bestHit.versionId || d.versionId || d.version || d.translation || null
        });
        if (applied && !isQuoted) teachAiLearning(d.text || '', bestRef);
      }
    }

    function broadcastMessage(msg) {
      // Seq only means anything within one control session; the session id lets a display
      // tell a fresh panel apart from the one whose messages it last mirrored.
      if (msg && typeof msg === 'object' && !msg.session) msg.session = CONTROL_SESSION_ID;
      if (!isVmixMode() && channel) channel.postMessage(msg);
      relaySend(msg);
      if (isVmixMode() && window.BSPDesktop && typeof window.BSPDesktop.sendVmixOutputMessage === 'function') {
        window.BSPDesktop.sendVmixOutputMessage(msg).catch(() => {});
      }
      if (isVmixMode() && channel) channel.postMessage(msg);
      mirrorSyncMessage(msg);
    }

    function pingDisplays() {
      if (channel) channel.postMessage({ type: 'PING' });
      relaySend({ type: 'PING' });
    }

    if (channel) {
      channel.onmessage = (e) => {
        handleSyncMessage(e.data || {});
      };
    }
    aiLearningEntries = loadAiLearningEntries();
    setInterval(pingDisplays, 5000);
    setTimeout(renderAiRelayDebug, 0);

    function hideToast() {
      const toast = document.getElementById('toast');
      if (!toast) return;
      toast.classList.remove('show');
      if (toast._hideTimer) {
        clearTimeout(toast._hideTimer);
        toast._hideTimer = null;
      }
    }

    function showToast(msg, duration, action) {
      const toast = document.getElementById('toast');
      if (!toast) return;
      toast.textContent = '';
      const text = document.createElement('span');
      text.className = 'toast-text';
      text.textContent = msg;
      toast.appendChild(text);
      if (action && action.label && typeof action.onClick === 'function') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'toast-action';
        btn.textContent = action.label;
        btn.onclick = (event) => {
          if (event) {
            event.preventDefault();
            event.stopPropagation();
          }
          hideToast();
          action.onClick();
        };
        toast.appendChild(btn);
      }
      toast.classList.add('show');
      if (toast._hideTimer) clearTimeout(toast._hideTimer);
      toast._hideTimer = setTimeout(() => {
        toast.classList.remove('show');
        toast._hideTimer = null;
      }, typeof duration === 'number' ? duration : 3000);
    }

    function scheduleLiveUpdate() {
      if (isRestoringBackup) return;
      if (rafPending) return;
      rafPending = true;
      const run = () => {
        rafPending = false;
        if (!isLive || !livePointer) return;
        if (pushLiveUpdate()) return;
        // If tab/context switches made the pointer stale, recover from loaded Bible item.
        if (livePointer.kind === 'bible' && recoverLiveBiblePointerFromCurrentItem()) {
          pushLiveUpdate();
        }
      };
      /* A hidden window gets no animation frames, so a change made while the
         panel sits behind another window — OBS in full screen, typically —
         never reached the display. The queue falls back to a timer there. */
      if (document.hidden) setTimeout(run, 0);
      else requestAnimationFrame(run);
    }

    function postUpdate(payload) {
      if (isRestoringBackup) return;
      const viewport = getEmbeddedDisplayViewport();
      const msg = {
        type: 'UPDATE',
        proto: 1,
        sender: 'control',
        ts: Date.now(),
        seq: nextSeq(),
        sceneLayers: getOutputSceneLayers(),
        displayViewportWidth: viewport.width,
        displayViewportHeight: viewport.height,
        ...payload
      };
      broadcastMessage(msg);
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ source: 'bsp-panel-parent', message: msg }, '*');
        }
      } catch (_) {}
      embeddedProgramDisplayState = { kind: 'update', payload: msg };
      syncEmbeddedProgramDisplay();
      syncStandaloneOutputDirect();
      syncLsProjectionPreview();
      lastLiveState = { kind: 'update', payload: msg };
      if (appState && appState.live) appState.live.lastLiveState = lastLiveState;
      schedulePersistAppState();
    }

    /* Re-sends the last payload the display accepted, with a fresh timestamp and
       sequence so it is not dropped as a duplicate. Used when the live pointer
       names a translation that is gone: the verse is still in the payload. */
    function repostStoredLiveState() {
      const stored = (lastLiveState && lastLiveState.kind === 'update') ? lastLiveState.payload : null;
      if (!stored) return false;
      const msg = { ...stored, ts: Date.now(), seq: nextSeq(), sceneLayers: getOutputSceneLayers() };
      broadcastMessage(msg);
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ source: 'bsp-panel-parent', message: msg }, '*');
        }
      } catch (_) {}
      embeddedProgramDisplayState = { kind: 'update', payload: msg };
      syncEmbeddedProgramDisplay();
      syncStandaloneOutputDirect();
      syncLsProjectionPreview();
      lastLiveState = { kind: 'update', payload: msg };
      if (appState && appState.live) appState.live.lastLiveState = lastLiveState;
      return true;
    }

    function postClear(opts = {}) {
      if (isRestoringBackup) return;
      const msg = {
        type: 'CLEAR',
        proto: 1,
        sender: 'control',
        ts: Date.now(),
        seq: nextSeq(),
        sceneLayers: getOutputSceneLayers()
      };
      if (opts.transitionDuration != null) msg.transitionDuration = opts.transitionDuration;
      if (opts.fade != null) msg.fade = !!opts.fade;
      broadcastMessage(msg);
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ source: 'bsp-panel-parent', message: msg }, '*');
        }
      } catch (_) {}
      embeddedProgramDisplayState = { kind: 'clear' };
      syncEmbeddedProgramDisplay();
      syncStandaloneOutputDirect();
      syncLsProjectionPreview();
      lastLiveState = { kind: 'clear' };
      if (appState && appState.live) appState.live.lastLiveState = lastLiveState;
      if (typeof saveLiveStateNow === 'function') saveLiveStateNow();
      else schedulePersistAppState();
    }

    function postMediaOutputMessage(type, payload = {}, opts = {}) {
      if (isRestoringBackup) return;
      applyProgramDisplaySource('lyrics');
      const msg = {
        type,
        proto: 1,
        sender: 'control',
        ts: Date.now(),
        seq: nextSeq(),
        sceneLayers: getOutputSceneLayers(),
        ...payload
      };
      broadcastMessage(msg);
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ source: 'bsp-panel-parent', message: msg }, '*');
        }
      } catch (_) {}
      if (type === 'MEDIA_LOAD' || opts.persistState) {
        isLive = false;
        liveKind = 'media';
        livePointer = null;
        embeddedProgramDisplayState = { kind: 'media', payload: msg };
        lastLiveState = { kind: 'media', payload: msg };
        if (appState && appState.live) appState.live.lastLiveState = lastLiveState;
        syncEmbeddedProgramDisplay();
        syncStandaloneOutputDirect();
        syncLsProjectionPreview();
        schedulePersistAppState();
      }
    }

    window.bspPostMediaLoad = function (payload) {
      postMediaOutputMessage('MEDIA_LOAD', payload || {}, { persistState: true });
    };

    window.bspPostMediaClear = function () {
      isLive = false;
      liveKind = null;
      livePointer = null;
      postClear({ fade: true, transitionDuration: getCurrentTransitionDuration() });
      if (sidebarTab === 'schedule' && typeof renderSongs === 'function') renderSongs();
    };

    window.bspPostMediaRemote = function (payload) {
      const cmd = payload && payload.cmd;
      if (cmd === 'scrub') {
        postMediaOutputMessage('MEDIA_REMOTE', { remote: { type: 'scrub', val: payload.val } });
        return;
      }
      postMediaOutputMessage('MEDIA_REMOTE', { remote: { type: 'update', ...payload } });
    };

    window.bspPostMediaCoverPos = function (coverPos) {
      if (embeddedProgramDisplayState.kind === 'media' && embeddedProgramDisplayState.payload) {
        embeddedProgramDisplayState.payload.coverPos = coverPos;
        embeddedProgramDisplayState.payload.media = {
          ...(embeddedProgramDisplayState.payload.media || {}),
          coverPos
        };
      }
      postMediaOutputMessage('MEDIA_COVER_POS', { coverPos });
    };


    function captureLiveRenderUiSnapshot() {
      const liveSettingsTab = (livePointer && livePointer.kind === 'songs') ? 'songs' : 'bible';
      const liveProjection = (typeof getProjectionSettingsSnapshotForTab === 'function')
        ? getProjectionSettingsSnapshotForTab(liveSettingsTab)
        : {};
      const pickNumber = (value, fallback) => {
        if (value == null || value === '') return Number(fallback);
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : Number(fallback);
      };
      const liveTextColor = liveProjection.textColor || document.getElementById('text-color')?.value || '#ffffff';
      const liveSyncRefColor = liveProjection.syncRefColor != null ? !!liveProjection.syncRefColor : !!syncRefColor;
      const liveRefColor = liveSyncRefColor
        ? liveTextColor
        : (liveProjection.refColor || document.getElementById('ref-color')?.value || '#ffffff');
      const liveFontWeightFull = liveProjection.fontWeightFull || liveProjection.fontWeight || fontWeightFull || '700';
      const liveFontWeightLT = liveProjection.fontWeightLT || liveProjection.fontWeight || fontWeightLT || '700';
      return {
        fontFamily: liveProjection.fontFamily || document.getElementById('font-family')?.value || '',
        fontWeightFull: liveFontWeightFull,
        fontWeightLT: liveFontWeightLT,
        fontWeight: liveFontWeightFull,
        fontSizeFull: pickNumber(liveProjection.fontSizeFull, document.getElementById('font-size-val')?.value || DEFAULT_SONG_FULL_FONT),
        lineHeightFull: pickNumber(liveProjection.lineHeightFull, document.getElementById('line-height-full')?.value || 1.1),
        lineHeightLT: pickNumber(liveProjection.lineHeightLT, document.getElementById('line-height-lt')?.value || 1.1),
        fullRefTextTransform: liveProjection.fullRefTextTransform || document.getElementById('full-ref-text-transform')?.value || fullRefTextTransform || 'uppercase',
        ltRefTextTransform: liveProjection.ltRefTextTransform || document.getElementById('lt-ref-text-transform')?.value || ltRefTextTransform || 'uppercase',
        refFontSize: pickNumber(liveProjection.refFontSize, document.getElementById('ref-font-size-val')?.value || 32),
        refPositionFull: liveProjection.refPositionFull || document.getElementById('ref-position-full')?.value || 'top',
        transitionType: document.getElementById('song-transition-type')?.value || 'fade',
        animateBgTransitions: !!document.getElementById('animate-bg-transitions')?.checked,
        showVersion: liveProjection.showVersion != null ? !!liveProjection.showVersion : !!document.getElementById('show-version')?.checked,
        textColor: liveTextColor,
        refColor: liveRefColor,
        syncRefColor: liveSyncRefColor,
        savedRefColor: liveProjection.savedRefColor || savedRefColor || null,
        refBgColor: liveProjection.refBgColor || document.getElementById('ref-bg-color')?.value || ltRefBgColor || '#FFD500',
        showVerseNos: liveProjection.showVerseNos != null ? !!liveProjection.showVerseNos : !!document.getElementById('show-verse-nos')?.checked,
        ltWidthPct: pickNumber(liveProjection.ltWidthPct, document.getElementById('lt-width-pct')?.value || 100),
        ltScalePct: pickNumber(liveProjection.ltScalePct, document.getElementById('lt-scale-pct')?.value || 100),
        ltOffsetX: pickNumber(liveProjection.ltOffsetX, document.getElementById('lt-offset-x')?.value || 0),
        ltOffsetY: pickNumber(liveProjection.ltOffsetY, document.getElementById('lt-offset-y')?.value || 0),
        fsOffsetX: pickNumber(liveProjection.fsOffsetX, document.getElementById('fs-offset-x')?.value || 0),
        fsOffsetY: pickNumber(liveProjection.fsOffsetY, document.getElementById('fs-offset-y')?.value || 0),
        ltBorderRadius: pickNumber(liveProjection.ltBorderRadius, document.getElementById('lt-border-radius')?.value || 0),
        padLR: pickNumber(document.getElementById('pad-lr-lt')?.value, 5),
        padLRFull: pickNumber(document.getElementById('pad-lr-full')?.value, 5),
        padLRLT: pickNumber(document.getElementById('pad-lr-lt')?.value, 5)
      };
    }

    /* Carousel is one of the transition types, not a display mode: the same
       update payload carries the current page in `text` and, when Carousel is
       the chosen transition, the stack in `carousel`. The display renders the
       previous, current and next pages and slides between them; everything
       else keeps working unchanged. */
    function buildCarouselSongPages(song, pages, lineCountOverride, mode, verseShadowStyle, currentIndex, currentOutHtml) {
      const bilingualSettings = getSongBilingualSettings();
      return pages.map((page, idx) => {
        if (idx === currentIndex && currentOutHtml != null) {
          return { html: currentOutHtml, tag: page.tag || '' };
        }
        const pair = getProjectedSongTextPair(song, idx, lineCountOverride);
        const primaryHtml = pair.primaryHtml || page.text || '';
        const secondaryHtml = pair.secondaryHtml || '';
        let html = (mode === 'full')
          ? `<div class="jo-body" style="text-align:center;${verseShadowStyle}">${primaryHtml}</div>`
          : `<div class="jo-body" style="${verseShadowStyle}">${primaryHtml}</div>`;
        if (pair.bilingualEnabled && secondaryHtml) {
          html = buildStackedSongBilingualHtml(html, secondaryHtml, bilingualSettings.secondaryFontScale);
        }
        return { html, tag: page.tag || '' };
      });
    }

    function buildCarouselBiblePages(item, pages, mode, opts, currentIndex, currentOutHtml) {
      return pages.map((page, idx) => {
        if (idx === currentIndex && currentOutHtml != null) {
          return { html: currentOutHtml, tag: page.tag || '' };
        }
        let verseHtml = page.text || '';
        if (!opts.showVerseNos) {
          verseHtml = verseHtml.replace(/<span class="jo-verse-sup">.*?<\/span>\s*/g, '');
        }
        verseHtml = convertHighlightsToHtml(verseHtml);
        let bibleRef = getBibleRefForPage(item, page.raw, page.verseCount);
        if (page.referenceLabel) bibleRef = page.referenceLabel;
        let bibleVer = formatBibleVersionLabel(item.version || '');
        if (opts.isSchedule && typeof item.title === 'string') {
          const suffix = item.version ? ` (${formatBibleVersionLabel(item.version)})` : '';
          const baseTitle = item.title.replace(/\s*\([^)]*\)\s*$/, '');
          bibleRef = baseTitle.trim() || bibleRef;
          if (suffix && bibleRef.endsWith(suffix)) bibleVer = '';
        }
        const verText = (opts.showVersion && bibleVer) ? ` (${bibleVer})` : '';
        const referenceLabel = `${bibleRef}${verText}`;
        if (mode === 'full') {
          return {
            html: buildFullBibleSegment({
              referenceLabel,
              verseHtml,
              refSize: opts.refFontSize,
              refColor: opts.refColor,
              refBgColor: opts.refBgColor,
              verseAlign: opts.verseAlignFull,
              refAlign: opts.refAlignFull,
              verseShadowStyle: opts.verseShadowStyle,
              refPosition: opts.refPositionFull,
              refTextTransform: opts.activeFullRefTextTransform
            }),
            tag: page.tag || ''
          };
        }
        return {
          html: buildLtBibleSegment({
            referenceLabel,
            verseHtml,
            refSize: opts.ltRefSize,
            refColor: opts.refColor,
            refBgColor: opts.refBgColor,
            alignValue: opts.ltRefAlignValue,
            verseShadowStyle: opts.verseShadowStyle,
            allowBackground: opts.allowLtRefBg,
            padding: '0.06em 0.3em',
            borderRadius: '5px',
            refTextTransform: opts.activeLtRefTextTransform
          }),
          tag: page.tag || ''
        };
      });
    }

    function pushLiveUpdate() {
      if (!isLive || !livePointer) return false;
      const effectiveLiveLinesPerPage = Math.max(1, Number(liveLinesPerPage) || Number(linesPerPage) || 1);
      const liveBgState = getEffectiveLiveBackgroundState();
      const effectiveLiveRatio = liveRatio || activeRatio || 'full';
      const liveTextTransforms = getEffectiveLiveTextTransformState();
      const ui = captureLiveRenderUiSnapshot();
      const activeFullRefTextTransform = ui.fullRefTextTransform || 'uppercase';
      const activeLtRefTextTransform = ui.ltRefTextTransform || 'uppercase';
      let liveItem = null;
      if (livePointer.source === 'schedule') {
        liveItem = schedule[livePointer.index];
      } else if (livePointer.kind === 'bible') {
        liveItem = (bibles[livePointer.version] ? bibles[livePointer.version][livePointer.index] : null);
      } else {
        liveItem = songs[livePointer.index];
      }
      if (!liveItem) {
        /* The pointer names a translation the bundle no longer carries. The verse
           it was showing is still in the stored payload, so the display is sent
           that payload again rather than going blank. */
        if (livePointer.kind === 'bible' && livePointer.version && !bibles[livePointer.version]) {
          return repostStoredLiveState();
        }
        return false;
      }
      const pendingSongSnapshot = (livePointer.kind === 'songs' && aiPendingSongPageSnapshot &&
        aiPendingSongPageSnapshot.songIndex === livePointer.index)
        ? aiPendingSongPageSnapshot.pageSnapshot
        : null;
      if (pendingSongSnapshot) livePointer.pageSnapshot = pendingSongSnapshot;
      const livePageSnapshot = livePointer.pageSnapshot || null;
      const passageSnapshot = livePointer.passageSnapshot || null;
      const wordStudy = livePointer.wordStudy || null;
      const pages = passageSnapshot
        ? [passageSnapshot]
        : (livePageSnapshot
          ? [livePageSnapshot]
          : getPagesFromItem(liveItem, livePointer.kind === 'bible', effectiveLiveLinesPerPage));
      if (!pages.length) return false;
      /* A passage is one page whatever the cursor says, so the cursor keeps
         pointing at the chapter page the passage starts on. */
      if (!passageSnapshot) liveLineCursor = Math.max(0, Math.min(liveLineCursor, pages.length - 1));
      const p = passageSnapshot || pages[liveLineCursor]; if (!p) return false;
      const mode = effectiveLiveRatio;
      const fontFamily = ui.fontFamily;
      const fontWeightFull = ui.fontWeightFull || ui.fontWeight || '700';
      const fontWeightLT = ui.fontWeightLT || ui.fontWeight || '700';
      const fontWeight = mode === 'lt' ? fontWeightLT : fontWeightFull;
      const scheduleFontOverride = (livePointer.source === 'schedule' && liveItem && Number.isFinite(liveItem.fontSizeSnapshot))
        ? Number(liveItem.fontSizeSnapshot)
        : null;
      let fontSizeFull = (scheduleFontOverride != null)
        ? scheduleFontOverride
        : ui.fontSizeFull;
      const fontSizeLT = (mode === 'custom') ? ltFontCustom : ((liveKind === 'bible') ? ltFontBible : ltFontSongs);
      const lineHeightFull = ui.lineHeightFull;
      const lineHeightLT = ui.lineHeightLT;
      const refFontSize = ui.refFontSize;
      const refPositionFull = ui.refPositionFull;
      const refAlignFull = fullRefHAlign || 'center';
      const verseAlignFull = fullHAlign || 'center';
      const bgEnabled = !!liveBgState.bgEnabled;
      const bgType = liveBgState.bgType || 'color';
      const bgOpacity = Number.isFinite(liveBgState.bgOpacity) ? liveBgState.bgOpacity : 1;
      const bgY = Number(liveBgState.bgY || 0);
      const bgColor = liveBgState.bgColor || '#0C0B0B';
      bgGradientShadow = liveBgState.bgGradientShadow || '#AD0000';
      bgGradientHighlight = liveBgState.bgGradientHighlight || '#000000';
      const bgModeValue = bgType === 'gradient' ? 'gradient' : (bgType === 'color' ? (liveBgState.bgMode || bgMode) : 'solid');
      const bgImage = liveBgState.bgImage || null;
      const bgVideo = liveBgState.bgVideo || null;
      const bgVideoLoop = !!liveBgState.bgVideoLoop;
      const bgVideoSpeed = Number.isFinite(liveBgState.bgVideoSpeed) ? liveBgState.bgVideoSpeed : 1;
      const bgBlur = Number.isFinite(liveBgState.bgBlur) ? liveBgState.bgBlur : 0;
      const bgEdgeFix = !!liveBgState.bgEdgeFix;
      const transitionType = ui.transitionType;
      const transitionDuration = getCurrentTransitionDuration();
      const animateBgTransitions = ui.animateBgTransitions;
      const textXRaw = 0;
      const textYRaw = 1080;
      const padLRFullRaw = Number.isFinite(ui.padLRFull) ? ui.padLRFull : (Number.isFinite(ui.padLR) ? ui.padLR : 5);
      const padLRLTRaw = Number.isFinite(ui.padLRLT) ? ui.padLRLT : (Number.isFinite(ui.padLR) ? ui.padLR : 5);
      const padBRaw = 0;
      const showVersion = ui.showVersion;
      const textColor = ui.textColor;
      const refColor = ui.refColor;
      const refBgColor = ui.refBgColor;
      const verseShadowStyle = (typeof getShadowCss === 'function')
        ? getShadowCss('verse')
        : (verseShadowEnabled ? 'text-shadow:0 10px 28px rgba(0,0,0,0.55);' : 'text-shadow:none;');
      const showVerseNos = ui.showVerseNos;
      let verseRaw = p.text;
      if (!showVerseNos) {
        verseRaw = verseRaw.replace(/<span class="jo-verse-sup">.*?<\/span>\s*/g, '');
      }
      let verseHtml = convertHighlightsToHtml(verseRaw);
      
      let fontSizeAdjusted = fontSizeLT;
      let lineHeightAdjusted = lineHeightLT;
      let fontSizeFullAdjusted = fontSizeFull;
      let lineHeightFullAdjusted = lineHeightFull;
      const useCustomStyle = effectiveLiveRatio === 'custom';
      const baseStyle = ltStyles[ltStyle] || ltStyles['custom'] || {};
      const pendingChanges = (tempStyleChanges && editingStyleId === ltStyle) ? tempStyleChanges : null;
      const styleData = useCustomStyle
        ? (pendingChanges ? { ...baseStyle, ...pendingChanges } : baseStyle)
        : (ltStyles['custom'] || {});
      const autoResize = (useCustomStyle && styleData.autoResize) ? styleData.autoResize : 'none';
      const textX = useCustomStyle ? 0 : textXRaw;
      const textY = useCustomStyle ? 860 : textYRaw;
      const padLRFull = useCustomStyle ? 0 : padLRFullRaw;
      const padLRLT = useCustomStyle ? 0 : padLRLTRaw;
      const padLR = mode === 'full' ? padLRFull : padLRLT;
      const padB = useCustomStyle ? 0 : padBRaw;
      const longVerseSourceFontSize = scheduleFontOverride ?? fontSizeFull;
      const primaryRawText = p.raw || '';
      let dualSecondaryRaw = '';
      const storedDualSnapshot = (liveItem && liveItem.dualSnapshot) ? liveItem.dualSnapshot : null;
      /* A passage carries its own comparison translation, so both sides of the
         wall cover the same verses. It only applies while dual mode is on and
         still on the version it was built from. */
      const passageDualSnapshot = (p.dualSnapshot && dualVersionModeEnabled &&
        p.dualSnapshot.version === dualVersionSecondaryId) ? p.dualSnapshot : null;
      const globalDualActive = dualVersionModeEnabled && !!dualVersionSecondaryId && !useCustomStyle &&
        livePointer.kind === 'bible';
      const isStoredDualActive = !!storedDualSnapshot;
      const dualActive = !wordStudy && (isStoredDualActive || globalDualActive || !!passageDualSnapshot);
      const ltRefSize = ltRefFontSize || refFontSize;
      const allowLtRefBg = true;
      const ltRefAlignValue = (ltHAlignBible === 'justify')
        ? 'left'
        : (['left', 'right', 'center'].includes(ltHAlignBible) ? ltHAlignBible : 'center');
      
      const isBibleFull = (mode === 'full') && livePointer.kind === 'bible';
      const longVerseFullKey = isBibleFull ? `${livePointer.version}#${liveLineCursor}` : null;
      if (mode === 'full') {
        const baseFullFontSize = (isBibleFull && typeof getLongVerseFullFontBaseSize === 'function')
          ? getLongVerseFullFontBaseSize(fontSizeFull)
          : Number(fontSizeFull || DEFAULT_BIBLE_FULL_FONT);
        handleLongVerseFullFontState(false, longVerseFullKey, 0.8, baseFullFontSize);
        fontSizeFull = baseFullFontSize;
        /* The surface measures the drawn verse and fits it to the frame, so the
           size chosen here is sent untouched: no estimate can shrink it first. */
        fontSizeFullAdjusted = fontSizeFull;
      } else {
        handleLongVerseFullFontState(false, longVerseFullKey);
      }
    
      let bibleVer = '';
      let songTextPair = null;
      if (livePointer.kind === 'bible') {
        if (wordStudy) {
          outHtml = '';
        } else {
        let bibleRef = getBibleRefForPage(liveItem, p.raw, p.verseCount);
        /* A passage names its own reference: a chapter range or a span across
           the chapter break cannot be read off one chapter's title. */
        if (p.referenceLabel) bibleRef = p.referenceLabel;
        bibleVer = formatBibleVersionLabel(liveItem.version || "");
        if (livePointer.source === 'schedule' && liveItem && typeof liveItem.title === 'string') {
          const suffix = liveItem.version ? ` (${formatBibleVersionLabel(liveItem.version)})` : '';
          const baseTitle = liveItem.title.replace(/\s*\([^)]*\)\s*$/, '');
          bibleRef = baseTitle.trim() || bibleRef;
          if (suffix && bibleRef.endsWith(suffix)) {
            bibleVer = '';
          }
        }
        const verText = (showVersion && bibleVer) ? ` (${bibleVer})` : "";
        const referenceLabel = `${bibleRef}${verText}`;
        const ltRefSize = ltRefFontSize || refFontSize;
        const allowLtRefBg = true;
        const ltRefAlignValue = (ltHAlignBible === 'justify')
          ? 'left'
          : (['left', 'right', 'center'].includes(ltHAlignBible) ? ltHAlignBible : 'center');
        
        let primarySegment = '';
        if (mode === 'full') {
          primarySegment = buildFullBibleSegment({
            referenceLabel,
            verseHtml,
            refSize: refFontSize,
            refColor,
            refBgColor,
            verseAlign: verseAlignFull,
            refAlign: refAlignFull,
            verseShadowStyle,
            refPosition: refPositionFull,
            refTextTransform: activeFullRefTextTransform
          });
        } else if (useCustomStyle) {
          primarySegment = `<div class="jo-body" style="padding-left:60px;${verseShadowStyle}">${verseHtml}</div>`;
        } else {
          primarySegment = buildLtBibleSegment({
            referenceLabel,
            verseHtml,
            refSize: ltRefSize,
            refColor,
            refBgColor,
            alignValue: ltRefAlignValue,
            verseShadowStyle,
            allowBackground: allowLtRefBg,
            padding: '0.06em 0.3em',
            borderRadius: '5px',
            refTextTransform: activeLtRefTextTransform
          });
        }
        outHtml = primarySegment;
        }
      } else {
        songTextPair = livePointer.pageSnapshot
          ? { primaryHtml: verseHtml, secondaryHtml: '', bilingualEnabled: false, renderMode: 'ai-line' }
          : getProjectedSongTextPair(liveItem, liveLineCursor, effectiveLiveLinesPerPage);
        const songPrimaryHtml = songTextPair.primaryHtml || verseHtml;
        const songSecondaryHtml = songTextPair.secondaryHtml || '';
        const bilingualSettings = getSongBilingualSettings();
        if (mode !== 'full' && useCustomStyle) {
          outHtml = `<div class="jo-body" style="padding-left:60px;${verseShadowStyle}">${songPrimaryHtml}</div>`;
        } else if (mode === 'full') {
          outHtml = `<div class="jo-body" style="text-align:center;${verseShadowStyle}">${songPrimaryHtml}</div>`;
        } else {
          outHtml = `<div class="jo-body" style="${verseShadowStyle}">${songPrimaryHtml}</div>`;
        }
        if (songTextPair.bilingualEnabled && songSecondaryHtml) {
          outHtml = buildStackedSongBilingualHtml(outHtml, songSecondaryHtml, bilingualSettings.secondaryFontScale);
        }
      }
      let dualSectionHtml = '';
      if (dualActive) {
        let secondarySegment = '';
        const dualSnapshot = passageDualSnapshot || storedDualSnapshot;
        if (dualSnapshot) {
          dualSecondaryRaw = dualSnapshot.raw || '';
          const secondaryLabel = dualSnapshot.referenceLabel || '';
          const secondaryText = dualSnapshot.text || '';
          secondarySegment = (mode === 'full')
            ? buildFullBibleSegment({
              referenceLabel: secondaryLabel,
              verseHtml: secondaryText,
              refSize: refFontSize,
              refColor,
              refBgColor,
              verseAlign: verseAlignFull,
              refAlign: refAlignFull,
              verseShadowStyle,
              refPosition: refPositionFull,
              refTextTransform: activeFullRefTextTransform
            })
            : buildLtBibleSegment({
              referenceLabel: secondaryLabel,
              verseHtml: secondaryText,
              refSize: ltRefSize,
              refColor,
              refBgColor,
              alignValue: ltRefAlignValue,
              verseShadowStyle,
              allowBackground: allowLtRefBg,
              padding: '0.06em 0.3em',
              borderRadius: '5px',
              refTextTransform: activeLtRefTextTransform
            });
        } else {
          const secondaryList = bibles[dualVersionSecondaryId];
          const chapterIndexForSecondary = findDualSecondaryChapterIndex(dualVersionSecondaryId, liveItem, livePointer);
          const secondaryItem = (secondaryList && chapterIndexForSecondary != null)
            ? secondaryList[chapterIndexForSecondary]
            : null;
          if (secondaryItem) {
            /* The comparison column is the verse with this number in the other
               translation, not the page in this position: a chapter the two
               number differently would otherwise pair two different verses
               under one number. A verse the other translation does not have
               leaves the column empty, and the dock says so. */
            const primaryStartVerse = p.startVerse || getFirstVerseNumber(p.raw);
            const resolved = resolveDualSecondaryPage(secondaryItem, primaryStartVerse, liveLineCursor, effectiveLiveLinesPerPage);
            const secondaryPage = resolved.page;
            if (secondaryPage) {
              dualSecondaryRaw = secondaryPage.raw || '';
              let secondText = secondaryPage.text;
              if (!showVerseNos) {
                secondText = secondText.replace(/<span class="jo-verse-sup">.*?<\/span>\s*/g, '');
              }
              secondText = convertHighlightsToHtml(secondText);
              const secondaryRef = getBibleRefForPage(secondaryItem, secondaryPage.raw, secondaryPage.verseCount);
              const secondaryVersionLabel = formatBibleVersionLabel(secondaryItem.version || "");
              const secondaryVerText = (showVersion && secondaryVersionLabel) ? ` (${secondaryVersionLabel})` : "";
              const secondaryLabel = `${secondaryRef}${secondaryVerText}`;
              secondarySegment = (mode === 'full')
                ? buildFullBibleSegment({
                  referenceLabel: secondaryLabel,
                  verseHtml: secondText,
                  refSize: refFontSize,
                  refColor,
                  refBgColor,
                  verseAlign: verseAlignFull,
                  refAlign: refAlignFull,
                  verseShadowStyle,
                  refPosition: refPositionFull,
                  refTextTransform: activeFullRefTextTransform
                })
                : buildLtBibleSegment({
                  referenceLabel: secondaryLabel,
                  verseHtml: secondText,
                  refSize: ltRefSize,
                  refColor,
                  refBgColor,
                  alignValue: ltRefAlignValue,
                  verseShadowStyle,
                  allowBackground: allowLtRefBg,
                  padding: '0.06em 0.3em',
                  borderRadius: '5px',
                  refTextTransform: activeLtRefTextTransform
                });
            }
          }
        }
        if (secondarySegment) {
          dualSectionHtml = buildDualCompareHtml(outHtml, secondarySegment, {
            layout: dualLayout,
            card: mode !== 'full'
          });
        }
      }
      if (dualSectionHtml) {
        outHtml = dualSectionHtml;
      }
      let carouselPayload = null;
      if (String(transitionType || '').toLowerCase() === 'carousel' && !wordStudy && !useCustomStyle && !dualActive && !passageSnapshot && !livePageSnapshot) {
        const carouselIndex = Math.max(0, Math.min(liveLineCursor, pages.length - 1));
        if (livePointer.kind === 'songs') {
          carouselPayload = {
            enabled: true,
            key: `song:${liveItem.id || liveItem.title || livePointer.index}`,
            index: carouselIndex,
            pages: buildCarouselSongPages(liveItem, pages, effectiveLiveLinesPerPage, mode, verseShadowStyle, carouselIndex, outHtml)
          };
        } else if (livePointer.kind === 'bible') {
          carouselPayload = {
            enabled: true,
            key: `bible:${liveItem.version || ''}:${liveItem.title || livePointer.index}`,
            index: carouselIndex,
            pages: buildCarouselBiblePages(liveItem, pages, mode, {
              showVersion,
              showVerseNos,
              refFontSize,
              refColor,
              refBgColor,
              verseAlignFull,
              refAlignFull,
              verseShadowStyle,
              refPositionFull,
              activeFullRefTextTransform,
              ltRefSize,
              ltRefAlignValue,
              allowLtRefBg,
              activeLtRefTextTransform,
              isSchedule: livePointer.source === 'schedule'
            }, carouselIndex, outHtml)
          };
        }
      }
      const payload = {
        text: outHtml,
        mode,
        isBible: livePointer.kind === 'bible',
        fontFamily,
        fontWeight,
        fontWeightFull,
        fontWeightLT,
        fontSizeFull: fontSizeFullAdjusted,
        fontSizeLT: fontSizeAdjusted,
        lineHeightFull: lineHeightFullAdjusted,
        lineHeightLT: lineHeightAdjusted,
        ltWidthPct: ui.ltWidthPct,
        ltScalePct: ui.ltScalePct,
        ltOffsetX: ui.ltOffsetX,
        ltOffsetY: ui.ltOffsetY,
        fsOffsetX: ui.fsOffsetX,
        fsOffsetY: ui.fsOffsetY,
        ltBorderRadius: ui.ltBorderRadius,
        linesPerPage: effectiveLiveLinesPerPage,
        bgEnabled,
        bgType,
        bgColor,
        bgMode: bgModeValue,
        bgGradientShadow,
        bgGradientHighlight,
        bgGradientAngle: liveBgState.bgGradientAngle || 135,
        bgImage,
        bgVideo,
        bgVideoLoop,
        bgVideoSpeed,
        bgOpacity,
        bgBlur,
        bgEdgeFix,
        bgY,
        textX,
        textY,
        padLR,
        padLRFull,
        padLRLT,
        padB,
        fullTextTransform: liveTextTransforms.full || 'uppercase',
        ltTextTransform: liveTextTransforms.lt || 'uppercase',
        ltStyle: useCustomStyle ? ltStyle : 'custom',
        styleData: useCustomStyle ? styleData : null,
        customFonts,
        transitionType,
        transitionDuration,
        animateBgTransitions,
        textColor,
        bibleRef: wordStudy
          ? (livePointer.wordStudySourceRef || '')
          : (livePointer.kind === 'bible'
            ? (p.referenceLabel || getBibleRefForPage(liveItem, p.raw, p.verseCount))
            : ''),
        bibleVersion: (showVersion && livePointer.kind === 'bible') ? bibleVer : '',
        verseCount: p.verseCount || 0,
        lineCount: (p.raw || "").split('\n').length,
        hAlignFull: fullHAlign,
        vAlignFull: fullVAlign,
        // Lower third alignment (songs and bible variants)
        hAlignLT: ltHAlignSongs,
        vAlignLT: ltVAlignSongs,
        ltAnchorMode,
        hAlignLTBible: ltHAlignBible,
        vAlignLTBible: ltVAlignBible,
        hAlignLTBibleVerse: ltHAlignBibleVerse,
        refPositionFull: refPositionFull,
        dualVersionMode: !!dualSectionHtml,
        dualVersionSecondaryId: dualVersionSecondaryId || null,
        dualVersionPrimaryId: (livePointer.kind === 'bible') ? livePointer.version : null,
        bilingualEnabled: livePointer.kind === 'songs' && !!(songTextPair &&
          songTextPair.bilingualEnabled),
        translatedText: livePointer.kind === 'songs' ? ((songTextPair && songTextPair.secondaryHtml) || '') : '',
        secondaryFontScale: getSongBilingualSettings().secondaryFontScale,
        wordStudy: wordStudy || null,
        wordStudyTheme: wordStudy
          ? ((typeof getWordStudyThemeTokens === 'function') ? getWordStudyThemeTokens() : null)
          : null,
        carousel: carouselPayload,
        carouselTheme: carouselPayload
          ? ((typeof getWordStudyThemeTokens === 'function') ? getWordStudyThemeTokens() : null)
          : null
      };
      postUpdate(payload);
      return true;
    }
