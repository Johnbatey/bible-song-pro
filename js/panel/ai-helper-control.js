// Panel-side control for Live Scripture: engine, model and microphone.
// The helper app owns the microphone and the speech engines, so this file never
// captures audio itself. It sends intent over the relay (setEngine / setLocalModel
// / setCloudModel / setMicId / prefetchModel) and renders the state the helper
// echoes back, so the dock and the helper window can never show different settings.
(function (root) {
  'use strict';

  // Deepgram nova-2 streaming is billed per minute of audio streamed; this is only
  // an estimate shown to the operator, never used for billing.
  const DEEPGRAM_COST_PER_MIN = 0.0043;
  const STALE_STATE_MS = 20000;
  const RELEASES_URL = 'https://github.com/Johnbatey/bible-song-pro-obs/releases/latest';

  // Local runs on this computer and costs nothing; cloud sends the audio to
  // Deepgram. Cloud is second, so local is what a church gets by default.
  const ENGINE_OPTIONS = [
    { id: 'local', label: 'Local', size: 'on this computer' },
    { id: 'deepgram', label: 'Cloud', size: 'Deepgram · uses credits' }
  ];

  // Each engine has its own models: local loads a model file on this computer,
  // cloud picks the Deepgram model that does the recognising. The local list is
  // the helper's catalogue in the same order and with the same labels, so the
  // dock cannot offer a model the helper does not know or show a different one
  // than the helper reports.
  const MODEL_OPTIONS = [
    { id: 'onnx-community/moonshine-base-ONNX', engine: 'local', label: 'Moonshine Base', size: 'bundled', bundled: true },
    { id: 'onnx-community/moonshine-tiny-ONNX', engine: 'local', label: 'Moonshine Tiny', size: '50MB download' },
    { id: 'Xenova/whisper-tiny.en', engine: 'local', label: 'Whisper Tiny (English)', size: '42MB download' },
    { id: 'Xenova/whisper-tiny', engine: 'local', label: 'Whisper Tiny (multilingual)', size: '43MB download' },
    { id: 'Xenova/whisper-base', engine: 'local', label: 'Whisper Base (multilingual)', size: '78MB download' },
    { id: 'nvidia/parakeet-tdt-0.6b-v3', engine: 'local', label: 'Parakeet TDT 0.6B v3', size: '466MB download' },
    { id: 'nova-2', engine: 'deepgram', label: 'Nova 2', size: 'recommended' },
    { id: 'nova-3', engine: 'deepgram', label: 'Nova 3', size: 'newer' }
  ];

  let helperState = null;
  let stateAt = 0;
  let popup = null;
  let costTimer = 0;

  function byId(id) { return document.getElementById(id); }

  function normalizeEngine(value) {
    return String(value || '') === 'deepgram' ? 'deepgram' : 'local';
  }

  function modelsFor(engine) {
    const wanted = normalizeEngine(engine);
    return MODEL_OPTIONS.filter(function (item) { return item.engine === wanted; });
  }

  function findModel(modelId) {
    const value = String(modelId || '');
    return MODEL_OPTIONS.filter(function (item) { return item.id === value; })[0] || null;
  }

  function defaultModelFor(engine) {
    const list = modelsFor(engine);
    const bundled = list.filter(function (item) { return item.bundled; })[0];
    return (bundled || list[0] || {}).id || '';
  }

  function isBundledModel(modelId) {
    const model = findModel(modelId);
    return !!(model && model.bundled);
  }

  function currentEngine() {
    const select = byId('bsp-ai-engine');
    return normalizeEngine(select ? select.value : 'local');
  }

  function currentModelId() {
    const select = byId('bsp-ai-model');
    return select ? String(select.value || '') : '';
  }

  function panelSend(type, extra) {
    if (typeof root.bspSendAiRelayMessage !== 'function') return Promise.resolve(false);
    try {
      return Promise.resolve(root.bspSendAiRelayMessage(type, extra || {})).catch(function () { return false; });
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  function sendAction(action, value) {
    const extra = { action: action };
    if (value && typeof value === 'object') Object.assign(extra, value);
    else if (typeof value !== 'undefined') extra.value = value;
    return panelSend('ai:helper-control', extra);
  }

  function sendUsageGuard() {
    const silence = byId('bsp-ai-autostop');
    const cap = byId('bsp-ai-cap');
    sendAction('setUsageGuard', {
      silenceSec: silence ? Number(silence.value) || 0 : 180,
      capMin: cap ? Number(cap.value) || 0 : 0
    });
  }

  function formatClock(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return minutes + ':' + (seconds < 10 ? '0' + seconds : String(seconds));
  }

  function stateIsStale() {
    return !stateAt || (Date.now() - stateAt) > STALE_STATE_MS;
  }

  // ---------------------------------------------------------------------------
  // Popup construction — built once, on first open
  // ---------------------------------------------------------------------------
  function engineOptionsHtml() {
    return ENGINE_OPTIONS.map(function (item) {
      const selected = item.id === 'local' ? ' selected' : '';
      return '<option value="' + item.id + '"' + selected + '>' + item.label + ' · ' + item.size + '</option>';
    }).join('');
  }

  function modelOptionsHtml(engine, preferredId) {
    const list = modelsFor(engine);
    const wanted = preferredId && list.some(function (item) { return item.id === preferredId; })
      ? preferredId
      : defaultModelFor(engine);
    return list.map(function (item) {
      const selected = item.id === wanted ? ' selected' : '';
      return '<option value="' + item.id + '"' + selected + '>' + item.label + ' · ' + item.size + '</option>';
    }).join('');
  }

  function renderModelOptions(engine, preferredId) {
    const select = byId('bsp-ai-model');
    if (!select) return;
    const html = modelOptionsHtml(engine, preferredId);
    const signature = normalizeEngine(engine) + '|' + html;
    if (select.dataset.signature !== signature) {
      select.innerHTML = html;
      select.dataset.signature = signature;
    }
    const list = modelsFor(engine);
    if (!list.some(function (item) { return item.id === select.value; })) {
      select.value = defaultModelFor(engine);
    }
  }

  function ensurePopup() {
    if (popup && document.body.contains(popup)) return popup;
    popup = document.createElement('div');
    popup.id = 'bsp-ai-control-popup';
    popup.className = 'bsp-ai-pop';
    popup.innerHTML = [
      '<div class="bsp-ai-pop-head">',
      '<span class="bsp-ai-pop-title">Live Scripture</span>',
      '<button type="button" class="bsp-ai-pop-close" id="bsp-ai-pop-close" aria-label="Close">✕</button>',
      '</div>',
      '<div class="bsp-ai-pop-conn" id="bsp-ai-pop-conn">Helper not connected</div>',
      '<div class="bsp-ai-pop-group">',
      '<div class="bsp-ai-pop-group-title">Speech</div>',
      '<label class="bsp-ai-pop-row"><span>Engine</span>',
      '<select id="bsp-ai-engine">' + engineOptionsHtml() + '</select></label>',
      '<div class="bsp-ai-pop-note" id="bsp-ai-key-note"></div>',
      '<label class="bsp-ai-pop-row"><span>Model</span>',
      '<select id="bsp-ai-model">' + modelOptionsHtml(currentEngine()) + '</select></label>',
      '<div class="bsp-ai-pop-status" id="bsp-ai-model-status">No local model loaded yet.</div>',
      '<div class="bsp-ai-pop-bar" id="bsp-ai-model-bar"><div class="bsp-ai-pop-fill" id="bsp-ai-model-fill"></div></div>',
      '<label class="bsp-ai-pop-row"><span>Mic</span>',
      '<select id="bsp-ai-mic"><option value="">Default microphone</option></select>',
      '<button type="button" class="bsp-ai-pop-mini" id="bsp-ai-refresh-mics" title="Refresh the helper\'s microphone list">↻</button></label>',
      '</div>',
      '<div class="bsp-ai-pop-group" id="bsp-ai-guard-group">',
      '<div class="bsp-ai-pop-group-title">Guard</div>',
      '<div class="bsp-ai-pop-guard" id="bsp-ai-guard">',
      '<label class="bsp-ai-pop-row"><span title="Stop the cloud engine after this much silence">Quiet</span>',
      '<select id="bsp-ai-autostop">',
      '<option value="0">Off</option>',
      '<option value="120">2 min</option>',
      '<option value="180" selected>3 min</option>',
      '<option value="300">5 min</option>',
      '</select></label>',
      '<label class="bsp-ai-pop-row"><span title="Longest a single cloud session may run">Limit</span>',
      '<select id="bsp-ai-cap">',
      '<option value="0">Off</option>',
      '<option value="30">30 min</option>',
      '<option value="60">60 min</option>',
      '<option value="90">90 min</option>',
      '</select></label>',
      '<div class="bsp-ai-pop-note">Quiet stops the cloud engine after that much silence. Limit caps one session.</div>',
      '</div>',
      '</div>',
      '<div class="bsp-ai-pop-group">',
      '<div class="bsp-ai-pop-group-title">Actions</div>',
      '<div class="bsp-ai-pop-actions">',
      '<button type="button" class="bsp-ai-pop-btn" id="bsp-ai-download">Download Model</button>',
      '<button type="button" class="bsp-ai-pop-btn" id="bsp-ai-summon">Open Helper</button>',
      '</div>',
      '<div class="bsp-ai-pop-cost" id="bsp-ai-cost"></div>',
      '<button type="button" class="bsp-ai-pop-btn" id="bsp-ai-install">Get the AI Helper</button>',
      '</div>'
    ].join('');
    document.body.appendChild(popup);
    bindPopup();
    return popup;
  }

  function bindPopup() {
    if (!popup) return;
    const closeBtn = byId('bsp-ai-pop-close');
    if (closeBtn) closeBtn.addEventListener('click', function () { closePopup(); });

    const engineSelect = byId('bsp-ai-engine');
    if (engineSelect) {
      engineSelect.addEventListener('change', function () {
        const engine = normalizeEngine(engineSelect.value);
        sendAction('setEngine', engine);
        // The model list belongs to the engine, so it changes with it. The guard
        // only applies to the cloud engine, so it has to re-render here too —
        // otherwise the rows stay stale until the popup is reopened.
        renderModelOptions(engine);
        renderEngine();
        renderModel();
        renderGuard();
        renderCost();
        renderInstallHint();
      });
    }

    const modelSelect = byId('bsp-ai-model');
    if (modelSelect) {
      modelSelect.addEventListener('change', function () {
        const modelId = String(modelSelect.value || '');
        if (currentEngine() === 'deepgram') sendAction('setCloudModel', modelId);
        else sendAction('setLocalModel', modelId);
        renderModel();
      });
    }

    const micSelect = byId('bsp-ai-mic');
    if (micSelect) {
      micSelect.addEventListener('change', function () {
        sendAction('setMicId', micSelect.value);
      });
    }

    const refreshBtn = byId('bsp-ai-refresh-mics');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () { sendAction('refreshMics'); });
    }

    const downloadBtn = byId('bsp-ai-download');
    if (downloadBtn) {
      downloadBtn.addEventListener('click', function () {
        const modelId = currentModelId();
        // Only local models are downloaded; a cloud model is chosen in place.
        if (currentEngine() !== 'local' || !modelId || isBundledModel(modelId)) return;
        sendAction('prefetchModel', modelId);
        renderModel('downloading', 0, 'Starting download…');
      });
    }

    const summonBtn = byId('bsp-ai-summon');
    if (summonBtn) {
      summonBtn.addEventListener('click', function () { panelSend('ai:helper-summon'); });
    }

    const autoStopSelect = byId('bsp-ai-autostop');
    if (autoStopSelect) autoStopSelect.addEventListener('change', sendUsageGuard);
    const capSelect = byId('bsp-ai-cap');
    if (capSelect) capSelect.addEventListener('change', sendUsageGuard);

    const installBtn = byId('bsp-ai-install');
    if (installBtn) {
      installBtn.addEventListener('click', function () {
        try { root.open(RELEASES_URL, '_blank', 'noopener,noreferrer'); } catch (_) {}
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Rendering — always from the helper's echoed state
  // ---------------------------------------------------------------------------
  function renderConnection() {
    const node = byId('bsp-ai-pop-conn');
    if (!node) return;
    if (!helperState) {
      node.textContent = 'Helper not connected';
      node.className = 'bsp-ai-pop-conn is-offline';
      return;
    }
    if (stateIsStale()) {
      node.textContent = 'Helper not responding';
      node.className = 'bsp-ai-pop-conn is-offline';
      return;
    }
    const engine = normalizeEngine(helperState.engine);
    const running = !!helperState.running;
    const engineLabel = engine === 'deepgram' ? 'Cloud' : 'Local';
    node.textContent = running ? ('Running · ' + engineLabel) : ('Idle · ' + engineLabel);
    node.className = 'bsp-ai-pop-conn ' + (running ? 'is-running' : 'is-idle');
  }

  function renderEngine() {
    const select = byId('bsp-ai-engine');
    if (!select) return;
    // Follow the helper once it answers, but never blank the row before that:
    // an empty note band reads as a broken popup.
    if (helperState && helperState.engine) {
      const engine = normalizeEngine(helperState.engine);
      if (select.value !== engine) select.value = engine;
    }
    const note = byId('bsp-ai-key-note');
    if (!note) return;
    if (select.value !== 'deepgram') {
      note.textContent = 'Runs on this computer, nothing leaves the machine.';
      return;
    }
    if (helperState && helperState.hasApiKey === false) {
      note.textContent = 'No Deepgram key yet — open the helper once to add it.';
      return;
    }
    note.textContent = 'Sends audio to Deepgram and uses your credits.';
  }

  function renderModel(stateOverride, progressOverride, messageOverride) {
    const engine = currentEngine();
    const statusNode = byId('bsp-ai-model-status');
    const barNode = byId('bsp-ai-model-bar');
    const fillNode = byId('bsp-ai-model-fill');
    const downloadBtn = byId('bsp-ai-download');

    const wantedModel = helperState
      ? String(engine === 'deepgram' ? (helperState.deepgramModel || '') : (helperState.localModelId || ''))
      : '';
    renderModelOptions(engine, wantedModel);
    const selectedModelId = currentModelId();

    if (engine === 'deepgram') {
      const cloudModel = findModel(selectedModelId);
      if (statusNode) {
        statusNode.textContent = cloudModel
          ? (cloudModel.label + ' · recognising in the cloud')
          : 'Cloud model selected';
        statusNode.className = 'bsp-ai-pop-status is-ready';
      }
      if (barNode) barNode.style.display = 'none';
      if (downloadBtn) downloadBtn.style.display = 'none';
      return;
    }

    const modelState = stateOverride || (helperState ? String(helperState.modelState || 'idle') : 'idle');
    const progress = typeof progressOverride === 'number'
      ? progressOverride
      : (helperState && typeof helperState.modelProgress === 'number' ? helperState.modelProgress : 0);
    const selectedIsBundled = isBundledModel(selectedModelId);
    const busy = modelState === 'downloading' || modelState === 'loading';

    if (statusNode) {
      if (selectedIsBundled && !busy && modelState !== 'error') {
        statusNode.textContent = 'Bundled with the helper';
      } else if (modelState === 'downloading') statusNode.textContent = 'Downloading… ' + Math.round(progress) + '%';
      else if (modelState === 'loading') statusNode.textContent = messageOverride || 'Initialising model…';
      else if (modelState === 'ready') statusNode.textContent = 'Model ready';
      else if (modelState === 'error') statusNode.textContent = messageOverride || 'Could not load the model';
      else statusNode.textContent = 'No local model loaded yet';
      statusNode.className = 'bsp-ai-pop-status is-' + modelState;
    }
    if (barNode) barNode.style.display = busy ? 'block' : 'none';
    if (fillNode) fillNode.style.width = Math.max(0, Math.min(100, Math.round(progress))) + '%';
    if (downloadBtn) {
      // The bundled model needs no download, so the button only appears for the
      // models a church chooses to fetch itself.
      downloadBtn.style.display = selectedIsBundled ? 'none' : '';
      downloadBtn.textContent = selectedIsBundled ? 'Bundled'
        : modelState === 'ready' ? 'Model Ready'
          : busy ? 'Downloading…'
            : modelState === 'error' ? 'Retry Download' : 'Download Model';
      downloadBtn.disabled = busy;
    }
  }

  function renderMic() {
    const select = byId('bsp-ai-mic');
    if (!select || !helperState) return;
    const mics = Array.isArray(helperState.mics) ? helperState.mics : [];
    const wanted = String(helperState.micId || '');
    const signature = mics.map(function (mic) { return String(mic && mic.id || '') + '::' + String(mic && mic.label || ''); }).join('|');
    if (select.dataset.signature !== signature) {
      const parts = ['<option value="">Default microphone</option>'];
      mics.forEach(function (mic) {
        const id = String(mic && mic.id || '');
        if (!id) return;
        const label = String(mic && mic.label || ('Mic ' + id.slice(0, 6)));
        parts.push('<option value="' + id.replace(/"/g, '&quot;') + '">' + label.replace(/</g, '&lt;') + '</option>');
      });
      select.innerHTML = parts.join('');
      select.dataset.signature = signature;
    }
    if (select.value !== wanted) select.value = wanted;
  }

  function renderGuard() {
    const guard = byId('bsp-ai-guard');
    if (!guard) return;
    // The guard protects cloud credits, so it only appears for the cloud engine.
    // Its group goes with it, otherwise the popup keeps an empty titled section.
    const engine = currentEngine();
    const show = engine === 'deepgram';
    guard.style.display = show ? '' : 'none';
    const group = byId('bsp-ai-guard-group');
    if (group) group.style.display = show ? '' : 'none';
    if (!show || !helperState) return;
    const silence = byId('bsp-ai-autostop');
    const cap = byId('bsp-ai-cap');
    const silenceSec = Number(helperState.autoStopSilenceSec);
    const capMin = Number(helperState.sessionCapMin);
    if (silence && Number.isFinite(silenceSec)) silence.value = String(silenceSec);
    if (cap && Number.isFinite(capMin)) cap.value = String(capMin);
  }

  function renderInstallHint() {
    const node = byId('bsp-ai-install');
    if (!node) return;
    // Offered only while the helper is out of reach, so a church that never
    // installed it has an obvious next step.
    const offline = !helperState || stateIsStale();
    node.style.display = offline ? '' : 'none';
  }

  function renderCost() {
    const node = byId('bsp-ai-cost');
    if (!node) return;
    if (!helperState) { node.textContent = ''; return; }
    const engine = normalizeEngine(helperState.engine);
    if (engine !== 'deepgram') { node.textContent = ''; return; }
    const running = !!helperState.running;
    const startedAt = Number(helperState.engineStartedAt || 0);
    if (!running || !startedAt) {
      const reason = helperState.autoStopReason ? String(helperState.autoStopReason) : '';
      node.textContent = reason ? ('Stopped · ' + reason) : 'Cloud is not running';
      return;
    }
    const elapsed = Math.max(0, Date.now() - startedAt);
    const cost = (elapsed / 60000) * DEEPGRAM_COST_PER_MIN;
    node.textContent = 'Cloud ' + formatClock(elapsed) + ' · about $' + cost.toFixed(2);
  }

  function renderAll() {
    renderConnection();
    renderEngine();
    renderModel();
    renderMic();
    renderGuard();
    renderCost();
    renderInstallHint();
  }

  function startCostTimer() {
    if (costTimer) return;
    costTimer = setInterval(function () {
      if (!popup || !popup.classList.contains('open')) return;
      renderCost();
      renderConnection();
    }, 1000);
  }

  function stopCostTimer() {
    if (!costTimer) return;
    clearInterval(costTimer);
    costTimer = 0;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------
  function openPopup() {
    const node = ensurePopup();
    /* Anchored to its own button through the toolbar overlay: the popup used to
       sit in the viewport's top-right corner whatever the button was doing, and
       inside the projection column it was painted under the workspace. */
    const anchor = document.getElementById('btn-ai-control');
    if (typeof openToolbarOverlay === 'function' && anchor) openToolbarOverlay(node, anchor, { align: 'end' });
    else node.classList.add('open');
    if (anchor) anchor.classList.add('active');
    renderAll();
    startCostTimer();
    // The helper answers with a fresh snapshot, so the popup reflects reality even
    // if it was opened long after the last change.
    sendAction('requestState');
  }

  function closePopup() {
    if (popup) {
      if (typeof closeToolbarOverlay === 'function') closeToolbarOverlay(popup);
      else popup.classList.remove('open');
    }
    const anchor = document.getElementById('btn-ai-control');
    if (anchor) anchor.classList.remove('active');
    stopCostTimer();
  }

  root.bspToggleAiControlPanel = function bspToggleAiControlPanel(event) {
    if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
    if (popup && popup.classList.contains('open')) { closePopup(); return; }
    openPopup();
  };

  root.bspCloseAiControlPanel = closePopup;

  root.bspApplyAiHelperState = function bspApplyAiHelperState(state) {
    if (!state || typeof state !== 'object') return;
    helperState = state;
    stateAt = Date.now();
    if (typeof root.bspSetAiHelperRunning === 'function') {
      try { root.bspSetAiHelperRunning(!!state.running); } catch (_) {}
    }
    const button = byId('btn-ai-summon');
    if (button) button.classList.toggle('ai-engine-deepgram', normalizeEngine(state.engine) === 'deepgram');
    if (popup && popup.classList.contains('open')) renderAll();
  };

  root.bspGetAiHelperState = function bspGetAiHelperState() { return helperState; };

  /* The panel boots assuming the helper is stopped, so a panel opened while the
     helper is already listening would show Start until the next transition.
     Ask once the relay is up; the helper answers with its running flag. */
  root.bspRequestAiHelperStatus = function bspRequestAiHelperStatus() {
    return sendAction('requestStatus');
  };

  /* The sermon's language, for the recogniser. Studio carries the same setting
     and hands it to both engines; here the helper owns it, so this only sends
     the intent. No control calls it yet — the popup is unchanged by design. */
  root.bspSetAiSermonLanguage = function bspSetAiSermonLanguage(language) {
    const value = String(language || '').trim().toLowerCase();
    if (!value) return false;
    return sendAction('setLanguage', value);
  };

  document.addEventListener('keydown', function (event) {
    if (event && event.key === 'Escape') closePopup();
  });
})(typeof window !== 'undefined' ? window : globalThis);
