const { app, BrowserWindow, ipcMain, session, systemPreferences, Tray, Menu, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const { WebSocketServer } = require('ws');
const { autoUpdater } = require('electron-updater');
const { createParakeetService } = require('./parakeet-service.cjs');
const parakeetDownload = require('./parakeet-download.cjs');

// The helper shares package.json with the main BSP app, so without a
// distinct name they would fight over the same single-instance lock
// and userData dir. Override before any app event fires.
app.setName('Bible Song Pro AI Helper');
app.setPath('userData', path.join(app.getPath('appData'), 'BSP AI Helper'));

// ---------------------------------------------------------------------------
// Persisted settings — one JSON file in userData, so the engine, model and mic
// the user picked last time are restored on the next launch regardless of which
// origin the helper UI is loaded from (file://-style today, localhost later).
// ---------------------------------------------------------------------------
const SETTINGS_DEFAULTS = {
  engine: 'local',
  localModelId: 'onnx-community/moonshine-base-ONNX',
  deepgramModel: 'nova-2',
  micId: '',
  theme: 'dark',
  inputMode: 'desktop',
  autoStopSilenceSec: 180,
  sessionCapMin: 0,
  volume: 100,
  noise: 52.7,
  monitor: false
};
const SETTINGS_FILE = path.join(app.getPath('userData'), 'helper-settings.json');
let settingsCache = null;
let settingsWriteTimer = null;

function readSettings() {
  if (settingsCache) return settingsCache;
  let stored = null;
  try {
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    if (parsed && typeof parsed === 'object') stored = parsed;
  } catch (_) {
    stored = null;
  }
  settingsCache = Object.assign({}, SETTINGS_DEFAULTS, stored || {});
  // "exists" tells the renderer whether this is a first run on this build, which
  // is when its old localStorage choice should be carried into the file once.
  settingsCache.exists = !!(stored && Object.keys(stored).length);
  return settingsCache;
}

function writeSettingsNow() {
  if (!settingsCache) return;
  const payload = Object.assign({}, settingsCache);
  delete payload.exists;
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch (error) {
    console.error('[helper] settings write failed:', error && error.message ? error.message : error);
  }
}

function saveSettings(patch) {
  const current = readSettings();
  if (!patch || typeof patch !== 'object') return current;
  settingsCache = Object.assign({}, current, patch, { savedAt: Date.now() });
  if (settingsWriteTimer) clearTimeout(settingsWriteTimer);
  settingsWriteTimer = setTimeout(() => {
    settingsWriteTimer = null;
    writeSettingsNow();
  }, 500);
  return settingsCache;
}

// Headless mode: launched by the OBS script, or with --headless. The window
// starts hidden, lives in the tray/menu bar, and can always be summoned.
const headlessMode = process.argv.includes('--headless');
let tray = null;
let quitting = false;
let windowShownOnce = false;

app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

let win = null;
const CARD_WIDTH = 389;
const CARD_HEIGHT = 843;
const MINI_HEIGHT = 196;
const SHELL_WIDTH = 401;
const SHELL_HEIGHT = 887;
const SHELL_COLLAPSED_HEIGHT = 240;
let windowZoomed = false;
let windowNormalBounds = null;
let windowCollapsed = false;
let dragState = null;
let httpServer = null;
let relayServer = null;
let ownsHttpPort = false;
let ownsRelayPort = false;
let httpRetryTimer = null;
let relayRetryTimer = null;
const relayClients = new Set();
const LOCAL_HTTP_PORT = 5510;
const LOCAL_RELAY_PORT = 5511;
let pendingAutoStartEngine = process.argv.includes('--auto-start-engine');

/* Parakeet is the one model that cannot run in the window: it is a native
   addon, so it lives here and the window asks for it over the bridge. Created
   on first use so a helper that never touches it never loads the addon. */
let parakeetService = null;
function getParakeet() {
  if (!parakeetService) {
    parakeetService = createParakeetService({ app, downloadState: () => parakeetDownload.progress() });
  }
  return parakeetService;
}

/* In development the helper runs as `electron helper-app/main.js`, where the
   app path has no package.json and app.getVersion() reports Electron's own
   version. The repo's package.json is the app's version in both layouts. */
function helperAppVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    if (pkg && pkg.version) return String(pkg.version);
  } catch (_) {}
  return app.getVersion();
}

function sendHelperUpdateStatus(payload) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('helper:update-status', payload || {});
}

function setupHelperAutoUpdater() {
  if (!app.isPackaged) {
    sendHelperUpdateStatus({ state: 'dev-mode' });
    return;
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendHelperUpdateStatus({ state: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    sendHelperUpdateStatus({
      state: 'available',
      version: info && info.version ? String(info.version) : '',
      releaseNotes: info && info.releaseNotes ? String(info.releaseNotes) : ''
    });
  });

  autoUpdater.on('update-not-available', () => {
    sendHelperUpdateStatus({ state: 'none' });
  });

  autoUpdater.on('download-progress', (progress) => {
    sendHelperUpdateStatus({
      state: 'downloading',
      percent: progress && typeof progress.percent === 'number' ? progress.percent : 0
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendHelperUpdateStatus({
      state: 'downloaded',
      version: info && info.version ? String(info.version) : '',
      releaseNotes: info && info.releaseNotes ? String(info.releaseNotes) : ''
    });
  });

  autoUpdater.on('error', (error) => {
    sendHelperUpdateStatus({
      state: 'error',
      message: error && error.message ? String(error.message) : 'Update failed'
    });
  });
}

function scheduleHelperAutoUpdateCheck() {
  if (!app.isPackaged) return;
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((error) => {
      sendHelperUpdateStatus({
        state: 'error',
        message: error && error.message ? String(error.message) : 'Unable to check for updates'
      });
    });
  }, 5000);
}

function resolveAppFile(name) {
  return path.join(__dirname, '..', name);
}

function getContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.js') return 'application/javascript; charset=utf-8';
  // The ONNX runtime's ESM entry is a .mjs, and Chromium refuses to import() a
  // module served as octet-stream, so the local engine could not load at all.
  if (ext === '.mjs') return 'text/javascript; charset=utf-8';
  if (ext === '.cjs') return 'application/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.wasm') return 'application/wasm';
  if (ext === '.onnx') return 'application/octet-stream';
  if (ext === '.woff2') return 'font/woff2';
  if (ext === '.txt') return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function getLanAddresses() {
  const interfaces = os.networkInterfaces();
  const entries = [];
  Object.entries(interfaces).forEach(([name, list]) => {
    (list || []).forEach((entry) => {
      if (!entry || entry.internal) return;
      if (entry.family !== 'IPv4') return;
      entries.push({ name: String(name || ''), address: entry.address });
    });
  });
  const scoreInterface = (name) => {
    const n = String(name || '').toLowerCase();
    if (/^(en\d+|eth\d+|wlan\d+|wi-?fi|wifi)$/.test(n)) return 0;
    if (/(awdl|llw|utun|bridge|vmnet|vbox|docker|tailscale|hamachi|zt)/.test(n)) return 3;
    return 1;
  };
  entries.sort((a, b) => {
    const s = scoreInterface(a.name) - scoreInterface(b.name);
    if (s !== 0) return s;
    return a.name.localeCompare(b.name);
  });
  return [...new Set(entries.map((x) => x.address))];
}

function getLocalServerInfo() {
  const addresses = getLanAddresses();
  const preferredHost = addresses[0] || '127.0.0.1';
  return {
    httpPort: LOCAL_HTTP_PORT,
    relayPort: LOCAL_RELAY_PORT,
    preferredHost,
    availableHosts: ['127.0.0.1', ...addresses],
    panelPath: '/Bible%20Song%20Pro%20panel.html',
    displayPath: '/BSP_display.html',
    panelUrl: `http://${preferredHost}:${LOCAL_HTTP_PORT}/Bible%20Song%20Pro%20panel.html?hostMode=vmix&relay=ws://${preferredHost}:${LOCAL_RELAY_PORT}`,
    displayUrl: `http://${preferredHost}:${LOCAL_HTTP_PORT}/BSP_display.html?hostMode=vmix&relay=ws://${preferredHost}:${LOCAL_RELAY_PORT}`,
    relayUrl: `ws://${preferredHost}:${LOCAL_RELAY_PORT}`,
    // Bundled speech model and speech library, served by this helper over
    // loopback so the renderer can load them from file:// with CORS, without the
    // internet, and without changing its origin (which would drop saved settings).
    modelBaseUrl: `http://127.0.0.1:${LOCAL_HTTP_PORT}/models/`,
    libraryUrl: `http://127.0.0.1:${LOCAL_HTTP_PORT}/vendor/transformers/transformers.min.js`,
    wasmPathUrl: `http://127.0.0.1:${LOCAL_HTTP_PORT}/vendor/transformers/`,
    httpOwnedByHelper: ownsHttpPort,
    relayOwnedByHelper: ownsRelayPort
  };
}

function scheduleHttpRetry() {
  if (httpRetryTimer) return;
  httpRetryTimer = setTimeout(() => {
    httpRetryTimer = null;
    startHttpServer();
  }, 2000);
}

function scheduleRelayRetry() {
  if (relayRetryTimer) return;
  relayRetryTimer = setTimeout(() => {
    relayRetryTimer = null;
    startRelayServer();
  }, 2000);
}

// The bundled speech model ships as an extra resource, so it sits next to the app
// once packaged and in the repository's models folder in development.
function getModelRoot() {
  const packagedRoot = app.isPackaged && process.resourcesPath
    ? path.join(process.resourcesPath, 'models')
    : '';
  if (packagedRoot && fs.existsSync(packagedRoot)) return packagedRoot;
  return path.resolve(path.join(__dirname, '..', 'models'));
}

/* Where the verse-embedding matrix lives. Built once per translation by the
   embedder worker, checkpointed chunk by chunk so a kill costs a chunk, and
   served to the panel over the helper's own localhost. */
const VERSE_VECTORS_DIR = path.join(app.getPath('userData'), 'verse-vectors');

function verseVectorsPaths(versionId) {
  const safe = String(versionId || 'KJV').replace(/[^A-Za-z0-9._-]/g, '_');
  const base = path.join(VERSE_VECTORS_DIR, `${safe}-all-MiniLM-L6-v2-q8`);
  return { base, partial: `${base}.partial.f32`, partialMeta: `${base}.partial.json`, final: `${base}.f32`, meta: `${base}.json` };
}

function readJsonFile(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}

function verseVectorsStatus(versionId) {
  const paths = verseVectorsPaths(versionId);
  const meta = readJsonFile(paths.meta);
  const partial = readJsonFile(paths.partialMeta);
  const done = partial && Number.isFinite(Number(partial.done)) ? Number(partial.done) : 0;
  const partialBytes = (() => { try { return fs.statSync(paths.partial).size; } catch (_) { return 0; } })();
  return {
    versionId: String(versionId || 'KJV'),
    ready: !!meta && fs.existsSync(paths.final),
    count: meta ? Number(meta.count) || 0 : 0,
    dim: meta ? Number(meta.dim) || 0 : 0,
    model: meta ? String(meta.model || '') : '',
    builtAt: meta ? String(meta.builtAt || '') : '',
    buildMs: meta ? Number(meta.buildMs) || 0 : 0,
    resumable: done > 0,
    done,
    partialBytes,
    url: `/verse-vectors/${path.basename(paths.final)}`
  };
}

function startHttpServer() {
  if (httpServer) return;
  const appRoot = path.resolve(path.join(__dirname, '..'));
  const modelRoot = getModelRoot();
  const vendorRoot = path.join(__dirname, 'vendor');
  httpServer = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = decodeURIComponent(url.pathname === '/' ? '/Bible Song Pro panel.html' : url.pathname);
    let baseRoot = appRoot;
    let relative = pathname.replace(/^\/+/, '');
    // The bundled model and the speech library live outside the app folder once
    // packaged, so they get their own roots instead of being served from appRoot.
    if (relative.startsWith('models/')) {
      baseRoot = modelRoot;
      relative = relative.slice('models/'.length);
    } else if (relative.startsWith('vendor/')) {
      baseRoot = vendorRoot;
      relative = relative.slice('vendor/'.length);
    } else if (relative.startsWith('verse-vectors/')) {
      baseRoot = VERSE_VECTORS_DIR;
      relative = relative.slice('verse-vectors/'.length);
    }
    const target = path.resolve(path.join(baseRoot, relative));
    if (!target.startsWith(baseRoot + path.sep) && target !== baseRoot) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.readFile(target, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Access-Control-Allow-Origin': '*' });
        res.end('Not found');
        return;
      }
      const headers = {
        'Content-Type': getContentType(target),
        // The helper page runs on file://, so model and library responses need
        // CORS; model files never change for a given name.
        'Access-Control-Allow-Origin': '*'
      };
      if (baseRoot === modelRoot) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
      res.writeHead(200, headers);
      res.end(data);
    });
  });
  httpServer.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      console.log(`[helper] HTTP port ${LOCAL_HTTP_PORT} already in use, using existing server`);
      ownsHttpPort = false;
      try { httpServer.close(); } catch (_) {}
      httpServer = null;
      scheduleHttpRetry();
      return;
    }
    console.error('[helper] HTTP server error:', err && err.message ? err.message : err);
    ownsHttpPort = false;
    try { httpServer.close(); } catch (_) {}
    httpServer = null;
    scheduleHttpRetry();
  });
  httpServer.listen(LOCAL_HTTP_PORT, '0.0.0.0', () => {
    ownsHttpPort = true;
    if (httpRetryTimer) {
      clearTimeout(httpRetryTimer);
      httpRetryTimer = null;
    }
    console.log(`[helper] HTTP server listening on :${LOCAL_HTTP_PORT}`);
  });
}

function startRelayServer() {
  if (relayServer) return;
  relayServer = new WebSocketServer({ host: '0.0.0.0', port: LOCAL_RELAY_PORT });
  relayServer.on('listening', () => {
    ownsRelayPort = true;
    console.log(`[helper] Relay WS listening on :${LOCAL_RELAY_PORT}`);
  });
  relayServer.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      console.log(`[helper] Relay WS port ${LOCAL_RELAY_PORT} already in use, using existing relay`);
      ownsRelayPort = false;
      try { relayServer.close(); } catch (_) {}
      relayServer = null;
      scheduleRelayRetry();
      return;
    }
    console.error('[helper] Relay WS error:', err && err.message ? err.message : err);
    ownsRelayPort = false;
    try { relayServer.close(); } catch (_) {}
    relayServer = null;
    scheduleRelayRetry();
  });
  relayServer.on('connection', (socket) => {
    relayClients.add(socket);
    socket.on('close', () => relayClients.delete(socket));
    socket.on('message', (payload) => {
      relayClients.forEach((client) => {
        if (client === socket || client.readyState !== 1) return;
        client.send(payload.toString());
      });
    });
  });
}

// The dock icon only exists on macOS; in headless mode the helper hides it while
// the window is closed and shows it again whenever the window is opened.
function applyDockVisibility(visible) {
  if (process.platform !== 'darwin' || !app.dock) return;
  try {
    if (visible) app.dock.show();
    else app.dock.hide();
  } catch (_) {}
}

function hideWindow() {
  if (!win || win.isDestroyed()) return;
  try { win.hide(); } catch (_) {}
  applyDockVisibility(false);
}

function showWindow() {
  applyDockVisibility(true);
  windowShownOnce = true;
  focusWindow();
}

function createTray() {
  if (tray) return;
  const iconFile = process.platform === 'win32'
    ? 'bsp-ai-helper-icon.ico'
    : path.join('bsp-ai-helper.iconset', 'icon_16x16@2x.png');
  const iconPath = path.join(__dirname, '..', 'electron', 'resources', iconFile);
  try {
    tray = new Tray(iconPath);
  } catch (error) {
    console.error('[helper] tray icon failed:', error && error.message ? error.message : error);
    tray = null;
    return;
  }
  tray.setToolTip('BSP AI Helper');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Helper', click: () => showWindow() },
    { type: 'separator' },
    { label: 'Quit Helper', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', () => showWindow());
}

function windowWorkArea() {
  if (!win || win.isDestroyed()) return screen.getPrimaryDisplay().workArea;
  const display = screen.getDisplayMatching(win.getBounds());
  return display ? display.workArea : screen.getPrimaryDisplay().workArea;
}

function clampWindowPosition(x, y, width, height) {
  const area = windowWorkArea();
  const maxX = area.x + Math.max(0, area.width - width);
  const maxY = area.y + Math.max(0, area.height - height);
  return {
    x: Math.round(Math.min(Math.max(x, area.x), maxX)),
    y: Math.round(Math.min(Math.max(y, area.y), maxY))
  };
}

function zoomedWindowBounds() {
  const area = windowWorkArea();
  const margin = 24;
  const availW = Math.max(200, area.width - margin * 2);
  const availH = Math.max(200, area.height - margin * 2);
  const scale = Math.min(availW / SHELL_WIDTH, availH / SHELL_HEIGHT);
  const width = Math.round(SHELL_WIDTH * scale);
  const height = Math.round(SHELL_HEIGHT * scale);
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height
  };
}

function toggleWindowZoom() {
  if (!win || win.isDestroyed()) return { zoomed: false, bounds: null };
  if (windowZoomed && windowNormalBounds) {
    windowZoomed = false;
    const restored = windowNormalBounds;
    windowNormalBounds = null;
    win.setBounds(restored);
    return { zoomed: false, bounds: win.getBounds() };
  }
  windowNormalBounds = win.getBounds();
  windowZoomed = true;
  win.setBounds(zoomedWindowBounds());
  return { zoomed: true, bounds: win.getBounds() };
}

function setWindowCollapsed(collapsed) {
  if (!win || win.isDestroyed()) return { collapsed: !!collapsed, bounds: null };
  const next = !!collapsed;
  if (next === windowCollapsed) return { collapsed: windowCollapsed, bounds: win.getBounds() };
  const bounds = win.getBounds();
  windowCollapsed = next;
  windowZoomed = false;
  windowNormalBounds = null;
  const width = SHELL_WIDTH;
  const height = next ? SHELL_COLLAPSED_HEIGHT : SHELL_HEIGHT;
  const pos = clampWindowPosition(bounds.x, bounds.y, width, height);
  win.setBounds({ x: pos.x, y: pos.y, width, height });
  return { collapsed: windowCollapsed, bounds: win.getBounds() };
}

function beginWindowDrag(payload) {
  if (!win || win.isDestroyed()) return;
  const bounds = win.getBounds();
  const hasPoint = payload && Number.isFinite(payload.screenX) && Number.isFinite(payload.screenY);
  const cursor = hasPoint ? { x: payload.screenX, y: payload.screenY } : screen.getCursorScreenPoint();
  dragState = { startX: bounds.x, startY: bounds.y, cursorX: cursor.x, cursorY: cursor.y };
}

function moveWindowDrag(payload) {
  if (!win || win.isDestroyed() || !dragState) return;
  const hasPoint = payload && Number.isFinite(payload.screenX) && Number.isFinite(payload.screenY);
  const cursor = hasPoint ? { x: payload.screenX, y: payload.screenY } : screen.getCursorScreenPoint();
  win.setPosition(
    Math.round(dragState.startX + (cursor.x - dragState.cursorX)),
    Math.round(dragState.startY + (cursor.y - dragState.cursorY))
  );
}

function endWindowDrag() {
  dragState = null;
}

function createWindow() {
  const startHidden = headlessMode && !windowShownOnce;
  windowZoomed = false;
  windowNormalBounds = null;
  windowCollapsed = false;
  dragState = null;
  win = new BrowserWindow({
    width: SHELL_WIDTH,
    height: SHELL_HEIGHT,
    useContentSize: true,
    minWidth: SHELL_WIDTH,
    minHeight: SHELL_COLLAPSED_HEIGHT,
    title: 'Bible Song Pro AI Helper',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    visualEffectState: 'active',
    hasShadow: true,
    roundedCorners: true,
    acceptFirstMouse: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    show: !startHidden,
    skipTaskbar: startHidden,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });
  const loadOptions = pendingAutoStartEngine ? { query: { autoStartEngine: '1' } } : undefined;
  win.loadFile(path.join(__dirname, 'index.html'), loadOptions);
  pendingAutoStartEngine = false;
  if (headlessMode) {
    // Closing the window must not kill the mic: hide it, keep the renderer alive.
    win.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      hideWindow();
    });
  }
  win.on('closed', () => { win = null; dragState = null; });
}

function focusWindow() {
  applyDockVisibility(true);
  windowShownOnce = true;
  if (!win || win.isDestroyed()) {
    createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  let attentionId = null;
  if (process.platform === 'darwin' && app.dock && typeof app.dock.bounce === 'function') {
    try { attentionId = app.dock.bounce('informational'); } catch (_) {}
  }
  try { app.focus({ steal: true }); } catch (_) {}
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (_) {}
  win.show();
  // On macOS, raising from a background app can be flaky when summoned
  // via relay; briefly toggle always-on-top to force z-order promotion.
  const wasAlwaysOnTop = win.isAlwaysOnTop();
  try { win.setAlwaysOnTop(true, 'screen-saver'); } catch (_) {}
  try { win.moveTop(); } catch (_) {}
  win.focus();
  setTimeout(() => {
    try { win.setVisibleOnAllWorkspaces(false, { visibleOnFullScreen: true }); } catch (_) {}
    try { win.setAlwaysOnTop(wasAlwaysOnTop); } catch (_) {}
    if (attentionId != null && app.dock && typeof app.dock.cancelBounce === 'function') {
      try { app.dock.cancelBounce(attentionId); } catch (_) {}
    }
  }, 250);
}

app.whenReady().then(() => {
  if (process.platform === 'darwin' && systemPreferences && typeof systemPreferences.askForMediaAccess === 'function') {
    systemPreferences.askForMediaAccess('microphone').catch(() => {});
  }

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture') {
      callback(true);
      return;
    }
    callback(false);
  });

  ipcMain.on('helper:focus', () => focusWindow());
  ipcMain.handle('helper:get-local-server-info', () => getLocalServerInfo());
  ipcMain.handle('helper:get-settings', () => readSettings());
  ipcMain.handle('helper:get-version', () => helperAppVersion());
  ipcMain.handle('helper:save-settings', (_event, patch) => saveSettings(patch));
  ipcMain.on('helper:window-close', () => {
    if (!win || win.isDestroyed()) return;
    if (headlessMode) hideWindow();
    else win.close();
  });
  ipcMain.on('helper:window-minimize', () => {
    if (!win || win.isDestroyed()) return;
    win.minimize();
  });
  ipcMain.handle('helper:window-zoom', () => toggleWindowZoom());
  ipcMain.on('helper:window-set-shell-visible', (_event, visible) => {
    if (!win || win.isDestroyed()) return;
    try { win.setVibrancy(visible ? 'under-window' : null); } catch (_) {}
  });
  ipcMain.handle('helper:window-set-collapsed', (_event, collapsed) => setWindowCollapsed(collapsed));
  ipcMain.handle('helper:window-get-bounds', () => (win && !win.isDestroyed() ? win.getBounds() : null));
  ipcMain.on('helper:window-drag-start', (_event, payload) => beginWindowDrag(payload || {}));
  ipcMain.on('helper:window-drag-move', (_event, payload) => moveWindowDrag(payload || {}));
  ipcMain.on('helper:window-drag-end', () => endWindowDrag());
  /* The verse-embedding matrix, built a chunk at a time. Each chunk is appended
     and the count is written beside it, so a kill or a guard trip costs the
     chunk in flight and the next run resumes from the count. */
  ipcMain.handle('helper:verse-vectors-status', (_event, versionId) => verseVectorsStatus(versionId));
  ipcMain.handle('helper:verse-vectors-append', (_event, payload) => {
    const { versionId, buffer, done, count } = payload || {};
    const paths = verseVectorsPaths(versionId);
    fs.mkdirSync(VERSE_VECTORS_DIR, { recursive: true });
    const bytes = Buffer.from(buffer || new ArrayBuffer(0));
    fs.appendFileSync(paths.partial, bytes);
    fs.writeFileSync(paths.partialMeta, JSON.stringify({
      model: 'Xenova/all-MiniLM-L6-v2',
      dim: 384,
      versionId: String(versionId || 'KJV'),
      done: Number(done) || 0,
      count: Number(count) || 0,
      updatedAt: new Date().toISOString()
    }, null, 2) + '\n');
    return { ok: true, done: Number(done) || 0, bytes: bytes.length };
  });
  ipcMain.handle('helper:verse-vectors-finalize', (_event, payload) => {
    const { versionId, count, buildMs } = payload || {};
    const paths = verseVectorsPaths(versionId);
    if (!fs.existsSync(paths.partial)) return { ok: false, error: 'no partial file to finalise' };
    const expected = (Number(count) || 0) * 384 * 4;
    const actual = fs.statSync(paths.partial).size;
    if (expected && actual !== expected) {
      return { ok: false, error: `partial file is ${actual} bytes, expected ${expected}` };
    }
    fs.renameSync(paths.partial, paths.final);
    fs.writeFileSync(paths.meta, JSON.stringify({
      model: 'Xenova/all-MiniLM-L6-v2',
      dim: 384,
      count: Number(count) || 0,
      versionId: String(versionId || 'KJV'),
      builtAt: new Date().toISOString(),
      buildMs: Number(buildMs) || 0
    }, null, 2) + '\n');
    try { fs.unlinkSync(paths.partialMeta); } catch (_) {}
    return { ok: true, count: Number(count) || 0, bytes: actual };
  });
  ipcMain.handle('helper:verse-vectors-reset', (_event, versionId) => {
    const paths = verseVectorsPaths(versionId);
    [paths.partial, paths.partialMeta, paths.final, paths.meta].forEach((file) => {
      try { fs.unlinkSync(file); } catch (_) {}
    });
    return { ok: true };
  });
  ipcMain.handle('helper:update-check', async () => {
    if (!app.isPackaged) return { ok: false, error: 'Updates are only available in packaged builds.' };
    try {
      await autoUpdater.checkForUpdates();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error && error.message ? String(error.message) : 'Failed to check updates.' };
    }
  });
  ipcMain.handle('helper:update-download', async () => {
    if (!app.isPackaged) return { ok: false, error: 'Updates are only available in packaged builds.' };
    try {
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error && error.message ? String(error.message) : 'Failed to download update.' };
    }
  });
  ipcMain.handle('helper:update-install', async () => {
    if (!app.isPackaged) return { ok: false, error: 'Updates are only available in packaged builds.' };
    setImmediate(() => autoUpdater.quitAndInstall(false, true));
    return { ok: true };
  });

  /* ---------------------------------------------------------------- Parakeet
     The optional second engine. Its status is what the window prints, so it
     says which recogniser is open, where from, and — when it cannot run — the
     reason in words rather than a boolean. */
  ipcMain.handle('helper:parakeet-status', () => {
    const service = getParakeet();
    return Object.assign(service.status(), { downloadProgress: parakeetDownload.progress() });
  });
  ipcMain.handle('helper:parakeet-warmup', () => getParakeet().warmup());
  ipcMain.handle('helper:parakeet-transcribe', (_event, payload) => getParakeet().transcribe(payload || {}));
  ipcMain.handle('helper:parakeet-download', () => parakeetDownload.downloadParakeet({ app, service: getParakeet() }));
  ipcMain.handle('helper:parakeet-cancel', () => parakeetDownload.cancel());
  parakeetDownload.setProgressListener((progress) => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send('helper:parakeet-progress', progress);
  });

  // Read the saved choice before the window exists, so it opens already showing
  // the engine/model/mic the user last used instead of the defaults.
  readSettings();
  if (headlessMode) applyDockVisibility(false);

  startHttpServer();
  startRelayServer();
  createWindow();
  if (headlessMode) createTray();
  setupHelperAutoUpdater();
  scheduleHelperAutoUpdateCheck();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  quitting = true;
  if (settingsWriteTimer) {
    clearTimeout(settingsWriteTimer);
    settingsWriteTimer = null;
    writeSettingsNow();
  }
});

app.on('window-all-closed', () => {
  // Headless: stay alive in the tray so the mic keeps running when the window is
  // closed. Only an explicit Quit from the tray ends the process.
  if (headlessMode) return;
  if (httpRetryTimer) {
    clearTimeout(httpRetryTimer);
    httpRetryTimer = null;
  }
  if (relayRetryTimer) {
    clearTimeout(relayRetryTimer);
    relayRetryTimer = null;
  }
  if (httpServer) {
    try { httpServer.close(); } catch (_) {}
    httpServer = null;
  }
  if (relayServer) {
    try { relayServer.close(); } catch (_) {}
    relayServer = null;
  }
  if (process.platform !== 'darwin') app.quit();
});

app.on('second-instance', (_event, argv) => {
  if (Array.isArray(argv) && argv.includes('--auto-start-engine')) {
    pendingAutoStartEngine = true;
    if (win && !win.isDestroyed()) {
      try { win.webContents.send('helper:auto-start-engine'); } catch (_) {}
      pendingAutoStartEngine = false;
    }
  }
  focusWindow();
});
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
