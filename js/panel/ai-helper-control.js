// Panel-side control for Live Scripture: engine, Moonshine model and microphone.
// The helper app owns the microphone and the speech engines, so this file never
// captures audio itself. It sends intent over the relay (setEngine / setLocalModel
// / setMicId / prefetchModel) and renders the state the helper echoes back, so the
// dock and the helper window can never show different settings.
(function (root) {
  'use strict';

  // Deepgram nova-2 streaming is billed per minute of audio streamed; this is only
  // an estimate shown to the operator, never used for billing.
  const DEEPGRAM_COST_PER_MIN = 0.0043;
  // Base ships inside the helper, so it works with no internet; the others are
  // downloaded only if the church chooses them.
  const MODEL_OPTIONS = [
    { id: 'onnx-community/moonshine-tiny-ONNX', label: 'Moonshine Tiny', size: '50MB download', bundled: false },
    { id: 'onnx-community/moonshine-base-ONNX', label: 'Moonshine Base', size: 'bundled', bundled: true }
  ];
  const STALE_STATE_MS = 20000;

  let helperState = null;
  let stateAt = 0;
  let popup = null;
  let costTimer = 0;

  function byId(id) { return document.getElementById(id); }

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
    if (typeof value !== 'undefined') extra.value = value;
    return panelSend('ai:helper-control', extra);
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
  function defaultBundledModelId() {
    const bundled = MODEL_OPTIONS.filter(function (item) { return item.bundled; })[0];
    return bundled ? bundled.id : '';
  }

  function modelOptionsHtml() {
    const bundledId = defaultBundledModelId();
    return MODEL_OPTIONS.map(function (item) {
      // The bundled model is the default, so a first open already shows what
      // works offline instead of the one that needs a download.
      const selected = item.id === bundledId ? ' selected' : '';
      return '<option value="' + item.id + '"' + selected + '>' + item.label + ' · ' + item.size + '</option>';
    }).join('');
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
      '<label class="bsp-ai-pop-row"><span>Engine</span>',
      '<select id="bsp-ai-engine">',
      '<option value="local">Local AI (free)</option>',
      '<option value="deepgram">Deepgram (uses credits)</option>',
      '</select></label>',
      '<div class="bsp-ai-pop-note" id="bsp-ai-key-note"></div>',
      '<label class="bsp-ai-pop-row"><span>Model</span>',
      '<select id="bsp-ai-model">' + modelOptionsHtml() + '</select></label>',
      '<div class="bsp-ai-pop-status" id="bsp-ai-model-status">No local model loaded yet.</div>',
      '<div class="bsp-ai-pop-bar" id="bsp-ai-model-bar"><div class="bsp-ai-pop-fill" id="bsp-ai-model-fill"></div></div>',
      '<label class="bsp-ai-pop-row"><span>Mic</span>',
      '<select id="bsp-ai-mic"><option value="">Default microphone</option></select>',
      '<button type="button" class="bsp-ai-pop-mini" id="bsp-ai-refresh-mics" title="Refresh the helper\'s microphone list">↻</button></label>',
      '<div class="bsp-ai-pop-actions">',
      '<button type="button" class="bsp-ai-pop-btn" id="bsp-ai-download">Download Model</button>',
      '<button type="button" class="bsp-ai-pop-btn" id="bsp-ai-summon">Open Helper</button>',
      '</div>',
      '<div class="bsp-ai-pop-cost" id="bsp-ai-cost"></div>'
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
        sendAction('setEngine', engineSelect.value);
        renderEngine();
      });
    }

    const modelSelect = byId('bsp-ai-model');
    if (modelSelect) {
      modelSelect.addEventListener('change', function () {
        sendAction('setLocalModel', modelSelect.value);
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
        const modelSelectEl = byId('bsp-ai-model');
        const modelId = modelSelectEl ? modelSelectEl.value : '';
        const bundledId = defaultBundledModelId();
        if (bundledId && modelId === bundledId) return;
        sendAction('prefetchModel', modelId);
        renderModel('downloading', 0, 'Starting download…');
      });
    }

    const summonBtn = byId('bsp-ai-summon');
    if (summonBtn) {
      summonBtn.addEventListener('click', function () { panelSend('ai:helper-summon'); });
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
    const engine = String(helperState.engine || '');
    const running = !!helperState.running;
    const engineLabel = engine === 'deepgram' ? 'Deepgram' : (engine === 'local' ? 'Local AI' : engine || 'no engine');
    node.textContent = running ? ('Running · ' + engineLabel) : ('Idle · ' + engineLabel);
    node.className = 'bsp-ai-pop-conn ' + (running ? 'is-running' : 'is-idle');
  }

  function renderEngine() {
    const select = byId('bsp-ai-engine');
    if (!select) return;
    // Follow the helper once it answers, but never blank the row before that:
    // an empty note band reads as a broken popup.
    if (helperState) {
      const engine = String(helperState.engine || '');
      if (engine && select.value !== engine) select.value = engine;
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
    const select = byId('bsp-ai-model');
    const statusNode = byId('bsp-ai-model-status');
    const barNode = byId('bsp-ai-model-bar');
    const fillNode = byId('bsp-ai-model-fill');
    const downloadBtn = byId('bsp-ai-download');
    const modelState = stateOverride || (helperState ? String(helperState.modelState || 'idle') : 'idle');
    const progress = typeof progressOverride === 'number'
      ? progressOverride
      : (helperState && typeof helperState.modelProgress === 'number' ? helperState.modelProgress : 0);
    const modelId = helperState ? String(helperState.localModelId || '') : '';
    const bundledId = (helperState && helperState.bundledModelId)
      ? String(helperState.bundledModelId)
      : defaultBundledModelId();

    if (select && modelId && select.value !== modelId) select.value = modelId;
    const selectedIsBundled = !!(bundledId && select && select.value === bundledId);

    if (statusNode) {
      if (modelState === 'downloading') statusNode.textContent = 'Downloading… ' + Math.round(progress) + '%';
      else if (modelState === 'loading') statusNode.textContent = messageOverride || 'Initialising model…';
      else if (modelState === 'ready') statusNode.textContent = 'Model ready';
      else if (modelState === 'error') statusNode.textContent = messageOverride || 'Could not load the model';
      else statusNode.textContent = 'No local model loaded yet';
      statusNode.className = 'bsp-ai-pop-status is-' + modelState;
    }
    if (barNode) barNode.style.display = (modelState === 'downloading' || modelState === 'loading') ? 'block' : 'none';
    if (fillNode) fillNode.style.width = Math.max(0, Math.min(100, Math.round(progress))) + '%';
    if (downloadBtn) {
      // The bundled model needs no download, so the button only appears for the
      // models a church chooses to fetch itself.
      downloadBtn.style.display = selectedIsBundled ? 'none' : '';
      downloadBtn.textContent = selectedIsBundled ? 'Bundled'
        : modelState === 'ready' ? 'Model Ready'
          : (modelState === 'downloading' || modelState === 'loading') ? 'Downloading…'
            : modelState === 'error' ? 'Retry Download' : 'Download Model';
      downloadBtn.disabled = (modelState === 'downloading' || modelState === 'loading');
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

  function renderCost() {
    const node = byId('bsp-ai-cost');
    if (!node) return;
    if (!helperState) { node.textContent = ''; return; }
    const running = !!helperState.running;
    const engine = String(helperState.engine || '');
    const startedAt = Number(helperState.engineStartedAt || 0);
    if (!running || engine !== 'deepgram' || !startedAt) {
      node.textContent = engine === 'deepgram' ? 'Deepgram is not running' : '';
      return;
    }
    const elapsed = Math.max(0, Date.now() - startedAt);
    const cost = (elapsed / 60000) * DEEPGRAM_COST_PER_MIN;
    node.textContent = 'Deepgram ' + formatClock(elapsed) + ' · about $' + cost.toFixed(2);
  }

  function renderAll() {
    renderConnection();
    renderEngine();
    renderModel();
    renderMic();
    renderCost();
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
    node.classList.add('open');
    renderAll();
    startCostTimer();
    // The helper answers with a fresh snapshot, so the popup reflects reality even
    // if it was opened long after the last change.
    sendAction('requestState');
  }

  function closePopup() {
    if (popup) popup.classList.remove('open');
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
    if (button) button.classList.toggle('ai-engine-deepgram', String(state.engine || '') === 'deepgram');
    if (popup && popup.classList.contains('open')) renderAll();
  };

  root.bspGetAiHelperState = function bspGetAiHelperState() { return helperState; };

  document.addEventListener('keydown', function (event) {
    if (event && event.key === 'Escape') closePopup();
  });
})(typeof window !== 'undefined' ? window : globalThis);
