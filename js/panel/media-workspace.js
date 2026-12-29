(() => {
  'use strict';

  const AUTOSAVE_KEY = 'bsp_media_workspace_autosave_v1';
  // The preview is a view, so its state gets its own small key: the autosave
  // payload is skipped whole when the media in it is too large to store, and a
  // view preference must not go with it.
  const PREVIEW_KEY = 'bsp_media_preview_hidden_v1';
  const SETTINGS_KEY = 'bsp_media_settings_v1';
  const DEFAULT_SETTINGS = {
    fit: 'contain',
    transition: 'fade',
    easing: 'ease',
    bgColor: '#000000',
    volume: 0.8,
    loop: false,
    restoreSession: true
  };
  const $ = (id) => document.getElementById(id);
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  let mediaSettings = { ...DEFAULT_SETTINGS };
  let slides = [];
  let currentIndex = -1;
  let selectedIndex = -1;
  let lastOutputIndex = -1;
  let undoStack = [];
  let redoStack = [];
  let outputVolume = 0.8;
  let isLooping = false;
  // Video repeats on the display until it is taken down; this is the operator
  // turning that off. Audio keeps following the loop control itself.
  let videoLoopOff = false;
  let previewMuted = false;
  let previewMediaEl = null;
  let scrubTimer = null;
  let coverPos = { x: 50, y: 50 };
  let coverDrag = null;
  // Which level of the media grid the operator is on: null is the library,
  // a deck name is that deck's pages.
  let libraryOpen = null;
  // The preview column is a view, not a setting: hiding it gives the grid the
  // whole width and leaves the transport on a bar under it.
  let previewHidden = false;
  // Selection is per level: deck pages select slide indices, the library
  // selects deck names. The anchor is the last item clicked without Shift.
  let selectedSlides = new Set();
  let selectedDecks = new Set();
  let selectionAnchor = null;
  let visibleSlideOrder = [];
  let visibleDeckOrder = [];
  let draggedEntry = null;
  let mediaIdCounter = 0;

  function showToast(msg) {
    if (typeof window.showToast === 'function') window.showToast(msg);
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // A setlist entry points at a media item by id, so a slide needs one before
  // it can be queued. Older autosaves carry no id; they get one on first use.
  function ensureSlideId(slide) {
    if (!slide) return '';
    if (!slide.id) {
      mediaIdCounter += 1;
      slide.id = `media_${Date.now().toString(36)}_${mediaIdCounter}_${Math.random().toString(36).slice(2, 7)}`;
    }
    return slide.id;
  }

  function isMediaTab() {
    return document.body.dataset.sidebarTab === 'media';
  }

  const currentFit = () => $('media-fit')?.value || mediaSettings.fit;
  const currentTransition = () => $('media-transition')?.value || mediaSettings.transition;
  const currentEasing = () => $('media-easing')?.value || mediaSettings.easing;
  const currentBgColor = () => $('media-bg-color')?.value || mediaSettings.bgColor;

  function slideLoops(slide) {
    if (slide && slide.type === 'video') return !videoLoopOff;
    return isLooping;
  }

  function pushUndo() {
    undoStack.push(JSON.stringify({ slides, currentIndex, outputVolume, isLooping, coverPos }));
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
  }

  function restoreSnapshot(raw) {
    try {
      const data = JSON.parse(raw);
      slides = Array.isArray(data.slides) ? data.slides : [];
      slides.forEach(ensureSlideId);
      selectedSlides.clear();
      selectedDecks.clear();
      selectionAnchor = null;
      currentIndex = Number.isFinite(data.currentIndex) ? data.currentIndex : (slides.length ? 0 : -1);
      outputVolume = Number.isFinite(data.outputVolume) ? clamp(data.outputVolume, 0, 1) : 0.8;
      isLooping = !!data.isLooping;
      videoLoopOff = false;
      libraryOpen = typeof data.libraryOpen === 'string' ? data.libraryOpen : null;
      coverPos = data.coverPos && Number.isFinite(data.coverPos.x) && Number.isFinite(data.coverPos.y)
        ? { x: clamp(data.coverPos.x, 0, 100), y: clamp(data.coverPos.y, 0, 100) }
        : { x: 50, y: 50 };
      selectedIndex = currentIndex;
      render();
      setPreview(currentIndex);
      applyPreviewVisibility();
      autosave();
    } catch (_) {}
  }

  // Imported deck pages are parsed slide models, not data the storage can
  // hold; serialize everything else and keep the deck in memory.
  function autosave() {
    try {
      slides.forEach(ensureSlideId);
      const persistable = slides.filter((slide) => !isDeckPage(slide));
      const payload = JSON.stringify({ slides: persistable, currentIndex, outputVolume, isLooping, coverPos, libraryOpen });
      // A slide deck can be larger than the whole storage quota; keep it in
      // memory then, rather than losing the session to a silent throw.
      if (payload.length <= 4_000_000) localStorage.setItem(AUTOSAVE_KEY, payload);
    } catch (_) {}
    try { window.dispatchEvent(new CustomEvent('bsp-media-library-changed')); } catch (_) {}
  }

  function loadAutosave() {
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (raw) restoreSnapshot(raw);
    } catch (_) {}
  }

  function normalizeSettings(raw) {
    const source = (raw && typeof raw === 'object') ? raw : {};
    const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
    return {
      fit: oneOf(source.fit, ['contain', 'cover', 'blur'], DEFAULT_SETTINGS.fit),
      transition: oneOf(source.transition, ['fade', 'cut', 'slide', 'zoom'], DEFAULT_SETTINGS.transition),
      easing: oneOf(source.easing, ['ease', 'linear', 'ease-in', 'ease-out'], DEFAULT_SETTINGS.easing),
      bgColor: /^#[0-9a-f]{6}$/i.test(String(source.bgColor || '')) ? String(source.bgColor) : DEFAULT_SETTINGS.bgColor,
      volume: Number.isFinite(Number(source.volume)) ? clamp(Number(source.volume), 0, 1) : DEFAULT_SETTINGS.volume,
      loop: source.loop === true,
      restoreSession: source.restoreSession !== false
    };
  }

  function loadSettings() {
    try {
      mediaSettings = normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
    } catch (_) {
      mediaSettings = { ...DEFAULT_SETTINGS };
    }
    return mediaSettings;
  }

  function persistSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(mediaSettings));
    } catch (_) {}
  }

  // Seeds the toolbar popovers and playback state from the saved Media defaults.
  function applySettingsDefaults() {
    const fit = $('media-fit');
    const transition = $('media-transition');
    const easing = $('media-easing');
    const bgColor = $('media-bg-color');
    if (fit) fit.value = mediaSettings.fit;
    if (transition) transition.value = mediaSettings.transition;
    if (easing) easing.value = mediaSettings.easing;
    if (bgColor) bgColor.value = mediaSettings.bgColor;
    outputVolume = mediaSettings.volume;
    isLooping = mediaSettings.loop;
    const vol = $('media-vol-ui');
    if (vol) vol.value = String(outputVolume);
  }

  // Mirrors saved values into the Settings > Media panel inputs.
  function syncSettingsForm() {
    const map = {
      'media-set-fit': mediaSettings.fit,
      'media-set-transition': mediaSettings.transition,
      'media-set-easing': mediaSettings.easing,
      'media-set-bg-color': mediaSettings.bgColor,
      'media-set-volume': String(mediaSettings.volume)
    };
    Object.entries(map).forEach(([id, value]) => {
      const el = $(id);
      if (el) el.value = value;
    });
    const loop = $('media-set-loop');
    if (loop) loop.checked = mediaSettings.loop;
    const restore = $('media-set-restore-session');
    if (restore) restore.checked = mediaSettings.restoreSession;
    const volLabel = $('media-set-volume-value');
    if (volLabel) volLabel.textContent = `${Math.round(mediaSettings.volume * 100)}%`;
    const volSlider = $('media-set-volume');
    if (volSlider && typeof updateSliderFill === 'function') updateSliderFill(volSlider);
  }

  function onSettingsChange() {
    mediaSettings = normalizeSettings({
      fit: $('media-set-fit')?.value,
      transition: $('media-set-transition')?.value,
      easing: $('media-set-easing')?.value,
      bgColor: $('media-set-bg-color')?.value,
      volume: $('media-set-volume')?.value,
      loop: !!$('media-set-loop')?.checked,
      restoreSession: !!$('media-set-restore-session')?.checked
    });
    persistSettings();
    syncSettingsForm();
    applySettingsDefaults();
    drawPreview();
    syncLiveOutput();
    updateTransportUi();
    autosave();
  }

  function dataUrlFromFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Could not read file'));
      reader.readAsDataURL(file);
    });
  }

  function arrayBufferFromFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('Could not read file'));
      reader.readAsArrayBuffer(file);
    });
  }

  function canvasToDataUrl(canvas, quality = 0.86) {
    try {
      return canvas.toDataURL('image/jpeg', quality);
    } catch (_) {
      return canvas.toDataURL('image/png');
    }
  }

  function makeTextSlide(title, body, opts = {}) {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = opts.bg || '#0b101a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = opts.accent || '#4a86ff';
    ctx.fillRect(0, 0, 10, canvas.height);
    ctx.fillStyle = '#e8f0ff';
    ctx.font = '700 46px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
    ctx.fillText(title || 'Media', 54, 92);
    ctx.fillStyle = '#aab7cc';
    // The body has to fit the slide: shrink the type until it does, and if it
    // still cannot, stop at the last line that fits rather than run off the
    // bottom edge with no sign that anything was cut.
    const words = String(body || '').replace(/\s+/g, ' ').trim().split(' ');
    const maxWidth = 1160;
    const top = 160;
    const bottom = canvas.height - 30;
    let fontSize = 30;
    let lineHeight = 42;
    let lines = [];
    const layout = (size, lh) => {
      ctx.font = `400 ${size}px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif`;
      const out = [];
      let line = '';
      words.forEach((word) => {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > maxWidth) {
          if (line) out.push(line);
          line = word;
        } else {
          line = next;
        }
      });
      if (line) out.push(line);
      return out;
    };
    for (let size = 30; size >= 15; size -= 1) {
      const lh = Math.round(size * 1.4);
      lines = layout(size, lh);
      if (top + (lines.length - 1) * lh <= bottom) { fontSize = size; lineHeight = lh; break; }
      fontSize = size;
      lineHeight = lh;
    }
    ctx.font = `400 ${fontSize}px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif`;
    const fits = Math.max(1, Math.floor((bottom - top) / lineHeight) + 1);
    if (lines.length > fits) {
      lines = lines.slice(0, fits);
      lines[fits - 1] = `${lines[fits - 1].replace(/[\s,.;:]+$/, '')}...`;
    }
    lines.forEach((text, i) => ctx.fillText(text, 54, top + i * lineHeight));
    return canvasToDataUrl(canvas);
  }

  function makeAudioThumb(name) {
    return makeTextSlide('Audio', name || 'Audio file', { bg: '#07111f', accent: '#34d399' });
  }

  function makeVideoThumb(name) {
    return makeTextSlide('Video', name || 'Video file', { bg: '#0e1020', accent: '#8b7bff' });
  }

  async function makeVideoPoster(src, name) {
    return new Promise((resolve) => {
      const video = document.createElement('video');
      video.muted = true;
      video.preload = 'metadata';
      video.src = src;
      const done = (fallback) => {
        video.removeAttribute('src');
        video.load();
        resolve(fallback || makeVideoThumb(name));
      };
      video.onloadeddata = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 640;
          canvas.height = 360;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          done(canvasToDataUrl(canvas));
        } catch (_) {
          done();
        }
      };
      video.onerror = () => done();
      setTimeout(() => done(), 1600);
    });
  }

  // Chromium stops requestAnimationFrame in a window that is not visible, and
  // pdf.js schedules every page render through it. With the output window in
  // front the panel is hidden, so a PDF import would parse its pages and then
  // wait forever on a render task that never gets a frame. Timers keep running
  // in a hidden window, so give animation frames a timer for the duration.
  async function withAnimationFramesWhileHidden(run) {
    if (!document.hidden || typeof window.requestAnimationFrame !== 'function') return run();
    const nativeRaf = window.requestAnimationFrame;
    const nativeCaf = window.cancelAnimationFrame;
    const timers = new Map();
    window.requestAnimationFrame = (cb) => {
      // 0 ms is the fastest setting measured (1.08 s a page against 2.18 s at
      // 16 ms, on a five-page A4 PDF with the panel hidden); Chromium clamps it
      // to about a millisecond, and it schedules no more timers than the 16 ms
      // pump did, because pdf.js asks for one frame per operator-list chunk.
      const id = setTimeout(() => { timers.delete(id); cb(performance.now()); }, 0);
      timers.set(id, id);
      return id;
    };
    window.cancelAnimationFrame = (id) => { clearTimeout(id); timers.delete(id); };
    try {
      return await run();
    } finally {
      window.requestAnimationFrame = nativeRaf;
      window.cancelAnimationFrame = nativeCaf;
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
    }
  }

  // A page is photographic when it is made of many distinct colours rather than a
  // few flat ones: text and vector art quantise to a handful, a photograph spreads
  // across thousands. Sampled on a 96 px wide copy, so the decision costs about a
  // millisecond and does not depend on the file's type or extension.
  function canvasIsPhotographic(canvas) {
    const width = 96;
    const height = Math.max(1, Math.round(canvas.height * (width / canvas.width)));
    const probe = document.createElement('canvas');
    probe.width = width;
    probe.height = height;
    const ctx = probe.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(canvas, 0, 0, width, height);
    let data = null;
    try { data = ctx.getImageData(0, 0, width, height).data; } catch (_) { return false; }
    const seen = new Set();
    for (let i = 0; i < data.length; i += 4) {
      seen.add(((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4));
      if (seen.size > 2048) return true;
    }
    return false;
  }

  function encodePage(canvas, photographic) {
    return photographic ? canvasToDataUrl(canvas, 0.85) : canvas.toDataURL('image/png');
  }

  // The board only needs a small picture of each page. A page is drawn at the
  // tile's size on import and at full size only when it is shown, which is what
  // keeps a 200-page deck to a few tens of megabytes instead of a gigabyte.
  // The board tile is about 120 px wide and the preview dock about 300, so a page
  // is drawn at 0.4 of its natural size for the board - a quarter of the pixels
  // of the 1.65 scale the display takes - and at 1.65 only when it is shown.
  const PDF_THUMB_SCALE = 0.4;
  const PDF_FULL_SCALE = 1.65;
  // A screenful of the board, drawn before the import returns; the rest follows.
  const PDF_EAGER_PAGES = 12;
  const pdfDocs = new Map();
  const pdfFillJobs = new Map();

  async function getPdfDoc(deckName) {
    if (pdfDocs.has(deckName)) return pdfDocs.get(deckName);
    const record = await idbGet(STORE_MEDIA, deckName).catch(() => null);
    if (!record || !record.bytes) return null;
    const pdf = await window.pdfjsLib.getDocument({ data: record.bytes }).promise;
    pdfDocs.set(deckName, pdf);
    return pdf;
  }

  async function renderPdfPage(pdf, pageNo, scale) {
    const page = await pdf.getPage(pageNo);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    // A CPU-backed canvas: the page is encoded straight after it is drawn, and a
    // GPU-backed one makes that encode pay for a readback on every page.
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas;
  }

  async function importPdf(file, baseName) {
    if (!window.pdfjsLib) {
      throw new Error('the PDF engine is not loaded');
    }
    return withAnimationFramesWhileHidden(async () => {
    const buffer = await arrayBufferFromFile(file);
    if (!buffer || !buffer.byteLength) throw new Error('the file is empty');
    // pdf.js can wait forever on a file it cannot parse; a stall has to become a
    // visible failure rather than a deck that never appears.
    const pdf = await Promise.race([
      window.pdfjsLib.getDocument({ data: buffer }).promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('the PDF did not finish loading')), 30000))
    ]);
    if (!pdf || !pdf.numPages) throw new Error('the PDF has no pages');
    pdfDocs.set(baseName, pdf);
    // The source is kept once per deck, so a page can be drawn at full size when
    // it is shown - including after a restart, when nothing is in memory.
    idbPut(STORE_MEDIA, { id: baseName, bytes: buffer, pageCount: pdf.numPages, updatedAt: Date.now() }, { quiet: true }).catch(() => {});
    // Every page becomes a tile at once, so the board is complete before a single
    // thumbnail is drawn; the pictures arrive behind it, the first screenful
    // first. A page can be projected before its thumbnail exists - the full-size
    // page is drawn from the PDF, not from the thumbnail.
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      slides.push({ type: 'img', thumb: null, name: `${baseName} (P${pageNo})`, project: baseName, enabled: true, pdfDeck: baseName, pdfPage: pageNo, kind: 'pdf' });
    }
    // The board is drawn with every tile before a single thumbnail exists, so the
    // operator can start working while the pictures arrive.
    if (currentIndex < 0) currentIndex = slides.length - pdf.numPages;
    selectedIndex = currentIndex;
    render();
    const job = { cancelled: false };
    pdfFillJobs.set(baseName, job);
    const eager = Math.min(pdf.numPages, PDF_EAGER_PAGES);
    for (let pageNo = 1; pageNo <= eager; pageNo += 1) {
      await drawPdfThumb(pdf, baseName, pageNo);
    }
    if (pdf.numPages > eager) fillPdfThumbsInBackground(pdf, baseName, eager + 1, job);
    });
  }

  // A thumbnail is always JPEG: at this size the difference is invisible and the
  // encode is a few milliseconds instead of tens. The page that reaches the
  // display is the one that gets the content-based choice.
  async function drawPdfThumb(pdf, baseName, pageNo) {
    const slide = slides.find(s => s && s.pdfDeck === baseName && Number(s.pdfPage) === pageNo);
    if (!slide) return false;
    const canvas = await renderPdfPage(pdf, pageNo, PDF_THUMB_SCALE);
    slide.thumb = canvasToDataUrl(canvas, 0.8);
    return true;
  }

  // The rest of the deck fills in behind whatever the operator is doing: one page
  // per tick, the board redrawn every few pages, and the whole pass abandoned the
  // moment the deck is deleted.
  async function fillPdfThumbsInBackground(pdf, baseName, fromPage, job) {
    const progress = { from: fromPage, total: pdf.numPages, done: 0, state: 'filling' };
    window.BSP_PDF_FILL = window.BSP_PDF_FILL || {};
    window.BSP_PDF_FILL[baseName] = progress;
    let sinceRender = 0;
    try {
      for (let pageNo = fromPage; pageNo <= pdf.numPages; pageNo += 1) {
        if (job.cancelled) { progress.state = 'cancelled'; return; }
        await new Promise(resolve => setTimeout(resolve, 0));
        if (job.cancelled) { progress.state = 'cancelled'; return; }
        if (await drawPdfThumb(pdf, baseName, pageNo)) progress.done += 1;
        sinceRender += 1;
        if (sinceRender >= 8) { sinceRender = 0; render(); }
      }
      progress.state = 'complete';
    } finally {
      if (!job.cancelled) {
        render();
        autosave();
      }
      pdfFillJobs.delete(baseName);
    }
  }

  // Draws the page at full size the first time anything shows it, and keeps only
  // the pages around the one on screen: the rest go back to their thumbnail.
  async function ensurePdfPageBitmap(slide) {
    if (!slide || !slide.pdfPage || slide.src) return slide && slide.src;
    return withAnimationFramesWhileHidden(async () => {
      const pdf = await getPdfDoc(slide.pdfDeck);
      if (!pdf) return null;
      const canvas = await renderPdfPage(pdf, slide.pdfPage, PDF_FULL_SCALE);
      slide.photographic = canvasIsPhotographic(canvas);
      slide.src = encodePage(canvas, slide.photographic);
      slide.bitmapWidth = canvas.width;
      slide.bitmapHeight = canvas.height;
      releasePdfBitmaps(slide.pdfDeck, slide.pdfPage);
      return slide.src;
    });
  }

  function releasePdfBitmaps(deckName, keepPage) {
    slides.forEach((slide) => {
      if (!slide || slide.pdfDeck !== deckName || !slide.src) return;
      if (Math.abs(Number(slide.pdfPage) - Number(keepPage)) <= 1) return;
      slide.src = null;
      slide.bitmapWidth = 0;
      slide.bitmapHeight = 0;
    });
  }

  // ── PowerPoint: Studio's slide engine paints the page ───────────────────
  // js/vendor/pptx-slide-engine.js is a bundle of Bible Song Pro Studio's own
  // slide engine (johnbatey/bible-song-pro-studio, src/renderer/slide-engine +
  // components/SlideCanvas): it parses the OOXML package and lays the slide out
  // as positioned DOM, the same code the Studio editor renders with. Here that
  // DOM is painted into the bitmap the dock, the navigator and the stage take.
  //
  // A deck page is text and flat vector art, so it is rasterised at the
  // display's own pixel width, encoded as PNG, and only re-rendered when the
  // output size grows. Photographic pages stay JPEG. Nothing is rendered until
  // it is about to be shown, and the bitmap is cached on the slide, with the
  // navigator's thumbnail cut from the same bitmap rather than re-rendered.

  const PHOTO_COVERAGE = 0.55;
  let deckFontCss = null;

  function outputPixelWidth() {
    try {
      const config = JSON.parse(localStorage.getItem('projection_stream_config_v1') || '{}');
      const raw = String(config.canvasResolution || config.resolution || '');
      const width = Number(raw.split('x')[0]);
      if (width >= 640) return Math.min(3840, Math.round(width));
    } catch (_) {}
    if (document.getElementById('program-display-shell')?.dataset?.aspect === '9:16') return 1080;
    return 1920;
  }

  function deckPageSize(slideSizeEmu, width) {
    const cx = (slideSizeEmu && slideSizeEmu.cx) || 12192000;
    const cy = (slideSizeEmu && slideSizeEmu.cy) || 6858000;
    return { width, height: Math.max(1, Math.round(width * (cy / cx))) };
  }

  // A page that is mostly picture is the one case where JPEG pays off; text and
  // flat art come out sharper and no bigger as PNG.
  function deckPageIsPhotographic(deckSlide) {
    let area = 0;
    (deckSlide.shapes || []).forEach((shape) => {
      if (shape.kind !== 'image' && shape.kind !== 'imagefill') return;
      area += (Number(shape.width) / 100) * (Number(shape.height) / 100);
    });
    return area >= PHOTO_COVERAGE;
  }

  // An SVG drawn as an image gets no stylesheet, so the deck's faces are
  // declared inside it — otherwise every slide falls back to the UI face.
  function deckFontStyles() {
    if (deckFontCss !== null) return deckFontCss;
    const faces = window.BSPPptxFonts || [];
    deckFontCss = faces.map((face) => `@font-face{font-family:'${face.family}';font-weight:${face.weight};`
      + `src:url(data:font/woff2;base64,${face.base64}) format('woff2');font-display:block;}`).join('');
    return deckFontCss;
  }

  function loadImageEl(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function rasterizeSlide(host, slide, slideSizeEmu, size, fontScale) {
    window.BSPPptxEngine.render(host, slide, slideSizeEmu, { width: size.width, fontScale });
    const board = host.firstElementChild;
    if (!board) return null;
    const markup = new XMLSerializer().serializeToString(board);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}">`
      + `<style type="text/css">${deckFontStyles()}</style>`
      + `<foreignObject x="0" y="0" width="${size.width}" height="${size.height}">${markup}</foreignObject></svg>`;
    return { svg, width: size.width, height: size.height };
  }

  function loadSvgImage(svg, width, height) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      img.width = width;
      img.height = height;
    });
  }

  async function rasterizeDeckPage(deckSlide, slideSizeEmu, fontScale, width, opts = {}) {
    const size = deckPageSize(slideSizeEmu, width);
    const host = document.createElement('div');
    host.style.cssText = `position:fixed;left:-20000px;top:0;width:${size.width}px;height:${size.height}px;overflow:hidden;background:#fff;pointer-events:none`;
    document.body.appendChild(host);
    try {
      const { svg } = rasterizeSlide(host, deckSlide, slideSizeEmu, size, fontScale);
      const img = svg ? await loadSvgImage(svg, size.width, size.height) : null;
      if (!img) return null;
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.drawImage(img, 0, 0, size.width, size.height);
      if (opts.thumbOnly) return { src: canvas.toDataURL('image/png'), width: size.width, height: size.height, photographic: false };
      const photographic = deckPageIsPhotographic(deckSlide);
      const src = photographic ? canvasToDataUrl(canvas, 0.92) : canvas.toDataURL('image/png');
      return { src, width: size.width, height: size.height, photographic };
    } catch (err) {
      console.warn('Deck page render failed', err);
      return null;
    } finally {
      host.remove();
    }
  }

  async function bitmapThumb(src, width) {
    const img = await loadImageEl(src);
    if (!img) return null;
    const scale = Math.min(1, width / img.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  }

  function isDeckPage(slide) {
    return !!slide && slide.type === 'slide' && (!!slide.deckSlide || !!slide.deck);
  }

  // Renders a page the first time anything asks to see it. A page already
  // drawn at this width is reused as-is; a wider output re-renders it.
  async function ensureDeckBitmap(slide) {
    if (!isDeckPage(slide)) return slide && slide.src;
    const width = outputPixelWidth();
    if (slide.src && slide.bitmapWidth >= width) return slide.src;
    if (!slide.deckSlide && slide.deck) {
      slide.deckSlide = await slide.deck.loadSlide(pageIndex(slide));
      if (!slide.deckSlide) return slide.src;
    }
    const rendered = await rasterizeDeckPage(slide.deckSlide, slide.slideSizeEmu, slide.fontScale, width);
    if (!rendered) return slide.src;
    slide.src = rendered.src;
    slide.bitmapWidth = rendered.width;
    slide.bitmapHeight = rendered.height;
    slide.photographic = rendered.photographic;
    slide.thumb = await bitmapThumb(rendered.src, 360);
    return slide.src;
  }

  // The board only needs a small picture of each page, so the background pass
  // draws at thumb width; the full-size page is drawn when one is shown.
  async function ensureDeckThumb(slide) {
    if (!isDeckPage(slide) || slide.thumb) return slide && slide.thumb;
    if (!slide.deckSlide && slide.deck) {
      slide.deckSlide = await slide.deck.loadSlide(pageIndex(slide));
      if (!slide.deckSlide) return null;
    }
    const size = deckPageSize(slide.slideSizeEmu, 480);
    const rendered = await rasterizeDeckPage(slide.deckSlide, slide.slideSizeEmu, slide.fontScale, size.width, { thumbOnly: true });
    if (!rendered) return null;
    slide.thumb = rendered.src;
    return slide.thumb;
  }

  // A page that has just been drawn replaces the picture in its own card. The
  // board is not rebuilt for it: a full render() is 38 ms, and forty-eight of
  // them were a sixth of the fill.
  function updateTileVisual(index) {
    const tile = document.querySelector(`.media-nav-tile[data-slide-index="${index}"]`);
    const slide = slides[index];
    if (!tile || !slide) return false;
    const src = slide.thumb || slide.src;
    const thumb = tile.querySelector('.media-nav-thumb');
    if (!src || !thumb) return false;
    let img = thumb.querySelector('img');
    if (!img) {
      img = document.createElement('img');
      img.alt = '';
      img.src = src;
      const pending = thumb.querySelector('.media-thumb-pending');
      if (pending) pending.replaceWith(img);
      else thumb.insertBefore(img, thumb.firstChild);
      return true;
    }
    if (img.getAttribute('src') !== src) img.src = src;
    return true;
  }

  function pageIndex(slide) {
    return Math.max(0, Number(String(slide.name).match(/P(\d+)\)$/)?.[1] || 1) - 1);
  }

  // Background pass over a deck so the board fills in page by page; the page
  // the operator is looking at always takes priority over this queue.
  let deckRenderQueue = [];
  let deckRenderRunning = false;

  function queueDeckRenders(groupName) {
    slides.forEach((slide, index) => {
      if (isDeckPage(slide) && slide.project === groupName && !slide.thumb) deckRenderQueue.push(index);
    });
    if (deckRenderRunning) return;
    deckRenderRunning = true;
    const step = async () => {
      while (deckRenderQueue.length) {
        const index = deckRenderQueue.shift();
        const slide = slides[index];
        if (!slide || slide.thumb) continue;
        await ensureDeckThumb(slide);
        if (!updateTileVisual(index)) render();
      }
      deckRenderRunning = false;
    };
    step();
  }

  async function importPptx(file, baseName) {
    const engine = window.BSPPptxEngine;
    if (!engine || !window.JSZip) {
      const src = makeTextSlide(baseName, 'PPTX engine unavailable.');
      slides.push({ type: 'img', src, thumb: src, name: `${baseName} (PPTX)`, project: baseName, enabled: true, kind: 'pptx' });
      return;
    }
    let deck = null;
    try {
      deck = await engine.openDeck(await arrayBufferFromFile(file));
    } catch (err) {
      console.warn('PPTX parse failed', err);
    }
    if (!deck || !deck.slideCount) {
      const src = makeTextSlide(baseName, 'No slides found in this PPTX file.');
      slides.push({ type: 'img', src, thumb: src, name: `${baseName} (PPTX)`, project: baseName, enabled: true });
      return;
    }
    const first = slides.length;
    const page = (index) => ({
      type: 'slide',
      deckSlide: null,
      deck,
      slideSizeEmu: deck.slideSizeEmu,
      fontScale: deck.fontScale,
      src: null,
      thumb: null,
      bitmapWidth: 0,
      name: `${baseName} (P${index + 1})`,
      project: baseName,
      enabled: true
    });
    for (let i = 0; i < deck.slideCount; i += 1) slides.push(page(i));
    render();
    await ensureDeckBitmap(slides[first]);
    if (slides[first + 1]) await ensureDeckBitmap(slides[first + 1]);
    render();
    setPreview(first);
    queueDeckRenders(baseName);
  }

  async function importDocx(file, baseName) {
    if (!window.JSZip) {
      showToast('DOCX engine unavailable.');
      return;
    }
    const zip = await window.JSZip.loadAsync(await arrayBufferFromFile(file));
    const doc = zip.file('word/document.xml');
    if (!doc) {
      const src = makeTextSlide(baseName, 'No readable document body found.');
      slides.push({ type: 'img', src, thumb: src, name: `${baseName} (DOCX)`, project: baseName, enabled: true, kind: 'docx' });
      return;
    }
    const xml = await doc.async('text');
    const paragraphs = Array.from(xml.matchAll(/<w:p[\s\S]*?<\/w:p>/g))
      .map((p) => Array.from(p[0].matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)).map((m) => m[1]).join(''))
      .map((s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim())
      .filter(Boolean);
    const hasPictures = Object.keys(zip.files || {}).some((name) => /^word\/media\//.test(name));
    const note = hasPictures
      ? 'Word document, text only. Pictures and layout are not imported.'
      : 'Word document, text only. Layout is not imported.';
    const chunkSize = 9;
    const pages = [];
    for (let i = 0; i < Math.max(1, Math.ceil(paragraphs.length / chunkSize)); i += 1) {
      const body = paragraphs.slice(i * chunkSize, (i + 1) * chunkSize).join('  ');
      // A chunk that only repeats the page before it is the same page, not a
      // second one: the document's own page break is what we cannot see.
      if (body && pages[pages.length - 1] === body) continue;
      pages.push(body);
    }
    pages.forEach((body, i) => {
      const text = i === 0 ? `${note}  ${body || ''}` : (body || '');
      const title = `${baseName} (P${i + 1}, text only)`;
      const src = makeTextSlide(title, text || 'Word document');
      slides.push({ type: 'img', src, thumb: src, name: title, project: baseName, enabled: true, kind: 'docx' });
    });
    if (hasPictures) showToast(`${baseName}: imported as text only, pictures dropped.`);
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    pushUndo();
    for (const file of files) {
      const name = file.name || 'Media';
      const baseName = name.replace(/\.[^.]+$/, '');
      const lower = name.toLowerCase();
      try {
        if (file.type.startsWith('image/')) {
          const src = await dataUrlFromFile(file);
          slides.push({ type: 'img', src, thumb: src, name, project: baseName, enabled: true, kind: 'image' });
        } else if (file.type.startsWith('video/')) {
          const src = await dataUrlFromFile(file);
          const thumb = await makeVideoPoster(src, name);
          slides.push({ type: 'video', src, thumb, name, project: baseName, enabled: true, kind: 'video' });
        } else if (file.type.startsWith('audio/')) {
          const src = await dataUrlFromFile(file);
          const thumb = makeAudioThumb(name);
          slides.push({ type: 'audio', src, thumb, name, project: baseName, enabled: true, kind: 'audio' });
        } else if (lower.endsWith('.pdf')) {
          await importPdf(file, baseName);
        } else if (lower.endsWith('.pptx')) {
          await importPptx(file, baseName);
        } else if (lower.endsWith('.docx')) {
          await importDocx(file, baseName);
        } else if (lower.endsWith('.deck')) {
          await importDeck(file);
        } else {
          const ext = (lower.match(/\.[^.]+$/) || [''])[0] || 'this file';
          showToast(`${name}: ${ext} is not a media type this panel can open.`);
          const src = makeTextSlide(name, `Unsupported file type${ext ? ` (${ext})` : ''}. Supported: images, video, audio, PDF, PowerPoint and Word (text only).`);
          slides.push({ type: 'img', src, thumb: src, name: `${name} (unsupported)`, project: baseName, enabled: true, kind: 'file' });
        }
      } catch (err) {
        console.warn('Media import failed:', err);
        const reason = String((err && err.message) || err || 'unknown error').replace(/\s+/g, ' ').slice(0, 120);
        showToast(`${name} could not be imported: ${reason}`);
        const src = makeTextSlide(name, `This file could not be read: ${reason}.`);
        slides.push({ type: 'img', src, thumb: src, name: `${name} (import error)`, project: baseName, enabled: true, kind: 'file' });
      }
    }
    slides.forEach(ensureSlideId);
    if (currentIndex < 0 && slides.length) currentIndex = findNextEnabled(-1, 1);
    selectedIndex = currentIndex;
    render();
    setPreview(currentIndex);
    autosave();
  }

  function importDeck(file) {
    return new Promise((resolve) => {
      if (!file) return resolve();
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result || '{}'));
          if (!Array.isArray(data.slides)) throw new Error('Invalid deck');
          pushUndo();
          slides = data.slides.filter((slide) => slide && slide.src);
          slides.forEach(ensureSlideId);
          selectedSlides.clear();
          selectedDecks.clear();
          selectionAnchor = null;
          currentIndex = slides.length ? 0 : -1;
          selectedIndex = currentIndex;
          render();
          setPreview(currentIndex);
          autosave();
        } catch (_) {
          showToast('Could not open deck.');
        }
        resolve();
      };
      reader.readAsText(file);
    });
  }

  function exportDeck() {
    const blob = new Blob([JSON.stringify({ slides, currentIndex, outputVolume, isLooping, coverPos }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bsp-media.deck';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  // Each imported file is one project in the dock; its pages are the slides
  // the navigator shows. Deck files imported before this carried no project,
  // so the name's page suffix is enough to group them again.
  function projectOf(slide) {
    if (!slide) return '';
    if (slide.project) return slide.project;
    return String(slide.name || '')
      .replace(/\s*\(P\d+\)\s*$/, '')
      .replace(/\s*\((PDF|PPTX|DOCX|unsupported|import error)\)\s*$/i, '')
      .trim() || 'Media';
  }

  function projects() {
    const order = [];
    const byName = new Map();
    slides.forEach((slide, index) => {
      const name = projectOf(slide);
      if (!byName.has(name)) {
        byName.set(name, { name, items: [] });
        order.push(name);
      }
      byName.get(name).items.push({ slide, index });
    });
    return order.map((name) => byName.get(name));
  }

  function currentSelectionCount() {
    return libraryOpen ? selectedSlides.size : selectedDecks.size;
  }

  function updateSelectionUi() {
    const bar = $('media-selection-bar');
    if (!bar) return;
    const count = currentSelectionCount();
    bar.hidden = count === 0;
    const countEl = $('media-selection-count');
    if (countEl) countEl.textContent = `${count} selected`;
    const addBtn = $('media-add-setlist-btn');
    if (addBtn) addBtn.textContent = count > 1 ? `Add ${count} to setlist` : 'Add to setlist';
    const delBtn = $('media-delete-selected-btn');
    if (delBtn) delBtn.textContent = count > 1 ? `Delete ${count} selected` : 'Delete selected';
  }

  function refreshSelectionUi() {
    const strip = $('media-nav-strip');
    if (strip) {
      strip.querySelectorAll('.media-nav-tile').forEach((tile) => {
        const index = Number(tile.dataset.slideIndex);
        tile.classList.toggle('selected', selectedSlides.has(index));
      });
      strip.querySelectorAll('.media-lib-card').forEach((card) => {
        card.classList.toggle('selected', selectedDecks.has(card.dataset.deck));
      });
    }
    updateSelectionUi();
  }

  function clearSelection() {
    selectedSlides.clear();
    selectedDecks.clear();
    selectionAnchor = null;
    refreshSelectionUi();
  }

  function selectOnlySlide(index) {
    selectedSlides.clear();
    selectedSlides.add(index);
    selectionAnchor = index;
    refreshSelectionUi();
  }

  function toggleSlideSelection(index) {
    if (selectedSlides.has(index)) selectedSlides.delete(index);
    else selectedSlides.add(index);
    selectionAnchor = index;
    refreshSelectionUi();
  }

  function selectRangeSlides(index) {
    const order = visibleSlideOrder;
    const anchor = Number.isFinite(selectionAnchor) ? selectionAnchor : index;
    const a = order.indexOf(anchor);
    const b = order.indexOf(index);
    if (a < 0 || b < 0) {
      selectOnlySlide(index);
      return;
    }
    const from = Math.min(a, b);
    const to = Math.max(a, b);
    selectedSlides.clear();
    for (let i = from; i <= to; i += 1) selectedSlides.add(order[i]);
    refreshSelectionUi();
  }

  function selectOnlyDeck(name) {
    selectedDecks.clear();
    selectedDecks.add(name);
    selectionAnchor = name;
    refreshSelectionUi();
  }

  function toggleDeckSelection(name) {
    if (selectedDecks.has(name)) selectedDecks.delete(name);
    else selectedDecks.add(name);
    selectionAnchor = name;
    refreshSelectionUi();
  }

  function selectRangeDecks(name) {
    const order = visibleDeckOrder;
    const anchor = typeof selectionAnchor === 'string' ? selectionAnchor : name;
    const a = order.indexOf(anchor);
    const b = order.indexOf(name);
    if (a < 0 || b < 0) {
      selectOnlyDeck(name);
      return;
    }
    const from = Math.min(a, b);
    const to = Math.max(a, b);
    selectedDecks.clear();
    for (let i = from; i <= to; i += 1) selectedDecks.add(order[i]);
    refreshSelectionUi();
  }

  function beginMediaDrag(event, slide) {
    const entry = buildMediaScheduleEntry(slide);
    if (!entry) return false;
    draggedEntry = entry;
    if (event && event.dataTransfer) {
      try {
        event.dataTransfer.effectAllowed = 'copyMove';
        event.dataTransfer.setData('application/bsp-media-item', JSON.stringify(entry));
        event.dataTransfer.setData('application/bsp-queue-item', JSON.stringify({
          reference: entry.title,
          text: '',
          type: 'media',
          source: 'Manual'
        }));
        event.dataTransfer.setData('text/plain', entry.title);
      } catch (_) {}
    }
    return true;
  }

  function endDrag() {
    draggedEntry = null;
  }

  function hasDraggedEntry() {
    return !!draggedEntry;
  }

  function consumeDraggedEntry() {
    const entry = draggedEntry;
    draggedEntry = null;
    return entry;
  }

  function tileActions(el, index, slide) {
    el.onclick = (event) => {
      if (event.shiftKey) {
        event.preventDefault();
        selectRangeSlides(index);
        return;
      }
      if (event.metaKey || event.ctrlKey) {
        event.preventDefault();
        toggleSlideSelection(index);
        return;
      }
      selectOnlySlide(index);
      takePage(index);
    };
    el.oncontextmenu = (event) => {
      event.preventDefault();
      if (!selectedSlides.has(index)) selectOnlySlide(index);
      setPreview(index);
      openContextMenu(index, event.clientX, event.clientY);
    };
    el.draggable = true;
    el.addEventListener('dragstart', (event) => {
      if (!beginMediaDrag(event, slide)) {
        event.preventDefault();
        return;
      }
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', () => {
      el.classList.remove('dragging');
      endDrag();
    });
  }

  // Studio's page cards, one click does the whole job: the page goes on the
  // screen, and the page already on the screen comes back down when clicked
  // again. Selecting without taking is what the rail preview is for.
  async function takePage(index) {
    const wasLive = lastOutputIndex === index;
    await setPreview(index);
    if (wasLive) {
      clearOutput();
      return;
    }
    await project();
  }

  // Page changes must not rebuild the dock and the navigator: the tiles carry
  // data URLs now, so a full render costs more than the raster it follows.
  function updatePagePosition() {
    const el = $('media-page-pos');
    if (!el) return;
    const group = currentIndex >= 0 ? projectOf(slides[currentIndex]) : null;
    const items = group ? slides.filter((slide) => projectOf(slide) === group) : [];
    const at = currentIndex >= 0 ? items.findIndex((slide) => slide === slides[currentIndex]) : -1;
    el.textContent = at >= 0 ? `page ${at + 1} / ${items.length}` : '';
  }

  function refreshSelection() {
    const strip = $('media-nav-strip');
    if (strip) {
      strip.querySelectorAll('.media-nav-tile').forEach((tile) => {
        const index = Number(tile.dataset.slideIndex);
        tile.classList.toggle('active', index === currentIndex);
        tile.classList.toggle('live', index === lastOutputIndex);
      });
      const liveDeck = lastOutputIndex >= 0 ? projectOf(slides[lastOutputIndex]) : null;
      strip.querySelectorAll('.media-lib-card').forEach((card) => {
        card.classList.toggle('live', !!liveDeck && card.dataset.deck === liveDeck);
      });
    }
    refreshSelectionUi();
    updatePagePosition();
  }

  const DECK_KINDS = { pdf: 'PDF', pptx: 'PowerPoint', docx: 'Word', image: 'Image', video: 'Video', audio: 'Audio', file: 'File' };

  // What the file was, for the library card's second line. Older sessions
  // carry no kind, so the slide itself is asked.
  function deckKind(group) {
    const slide = group && group.items[0] ? group.items[0].slide : null;
    if (!slide) return '';
    if (slide.kind && DECK_KINDS[slide.kind]) return DECK_KINDS[slide.kind];
    if (slide.pdfDeck) return 'PDF';
    if (slide.type === 'video') return 'Video';
    if (slide.type === 'audio') return 'Audio';
    const tagged = String(slide.name || '').match(/\((PPTX|DOCX|PDF|unsupported|import error)\)/i);
    if (tagged) return tagged[1].toUpperCase();
    return 'Image';
  }

  function openDeck(name, index) {
    libraryOpen = name || null;
    selectedDecks.clear();
    selectedSlides.clear();
    selectionAnchor = null;
    if (Number.isFinite(index)) {
      selectedSlides.add(index);
      selectionAnchor = index;
    }
    render();
    // Opening a deck puts its first page in the preview, so the stage and the
    // page indicator follow the level the operator just entered.
    if (Number.isFinite(index)) setPreview(index);
    autosave();
  }

  function backToLibrary() {
    if (!libraryOpen) return;
    libraryOpen = null;
    selectedSlides.clear();
    selectedDecks.clear();
    selectionAnchor = null;
    render();
    autosave();
  }

  function render() {
    const query = String($('media-search-in')?.value || '').toLowerCase();
    const groups = projects();
    const matches = (slide) => !query || String(slide.name || '').toLowerCase().includes(query);
    const openGroup = libraryOpen ? (groups.find((group) => group.name === libraryOpen) || null) : null;
    if (libraryOpen && !openGroup) libraryOpen = null;

    const back = $('media-back-btn');
    const title = $('media-head-title');
    const pageCount = $('media-page-count');
    const strip = $('media-nav-strip');
    const board = $('media-board');

    visibleSlideOrder = [];
    visibleDeckOrder = [];

    if (openGroup) {
      // Level 2: the pages of the file that was opened, in the same grid.
      if (back) back.hidden = false;
      if (title) title.textContent = openGroup.name;
      const total = openGroup.items.length;
      if (pageCount) pageCount.textContent = `${total} ${total === 1 ? 'page' : 'pages'}`;
      if (strip) {
        strip.classList.remove('media-library');
        strip.innerHTML = '';
        const items = openGroup.items.filter((it) => matches(it.slide));
        visibleSlideOrder = items.map((it) => it.index);
        const visibleSet = new Set(visibleSlideOrder);
        selectedSlides.forEach((index) => { if (!visibleSet.has(index)) selectedSlides.delete(index); });
        if (typeof selectionAnchor === 'number' && !visibleSet.has(selectionAnchor)) selectionAnchor = null;
        if (selectedDecks.size) selectedDecks.clear();
        if (typeof selectionAnchor === 'string') selectionAnchor = null;
        if (board) board.dataset.empty = items.length ? '' : '1';
        items.forEach(({ slide, index }) => {
          const tile = document.createElement('button');
          tile.type = 'button';
          tile.dataset.slideIndex = String(index);
          const live = index === lastOutputIndex ? ' live' : '';
          const selected = selectedSlides.has(index) ? ' selected' : '';
          // The badge counts pages inside the open file, not slides in the
          // whole library: page 1 of this deck is page 1, not slide 7.
          const pageNo = openGroup.items.findIndex((it) => it.index === index) + 1;
          tile.className = `media-nav-tile${index === currentIndex ? ' active' : ''}${live}${selected}${slide.enabled === false ? ' disabled' : ''}`;
          tile.title = slide.name || `Page ${pageNo}`;
          tile.innerHTML = `
            <span class="media-nav-thumb">${slide.thumb || slide.src ? `<img src="${esc(slide.thumb || slide.src)}" alt="">` : '<span class="media-thumb-pending"></span>'}<span class="media-nav-num">${pageNo}</span></span>
            <span class="media-select-check" aria-hidden="true">✓</span>
          `;
          tileActions(tile, index, slide);
          strip.appendChild(tile);
        });
        if (!items.length) {
          strip.innerHTML = '<div class="media-strip-empty">No pages match that search.</div>';
        }
      }
    } else {
      // Level 1: the library, one card per imported file. A single-page file
      // has nothing to open, so its card is the take.
      if (back) back.hidden = true;
      if (title) title.textContent = 'Media';
      const shown = groups.filter((group) => !query || group.name.toLowerCase().includes(query) || group.items.some((it) => matches(it.slide)));
      visibleDeckOrder = shown.map((group) => group.name);
      const visibleSet = new Set(visibleDeckOrder);
      selectedDecks.forEach((name) => { if (!visibleSet.has(name)) selectedDecks.delete(name); });
      if (typeof selectionAnchor === 'string' && !visibleSet.has(selectionAnchor)) selectionAnchor = null;
      if (selectedSlides.size) selectedSlides.clear();
      if (typeof selectionAnchor === 'number') selectionAnchor = null;
      if (pageCount) pageCount.textContent = shown.length ? `${shown.length} ${shown.length === 1 ? 'file' : 'files'}` : '';
      if (strip) {
        strip.classList.add('media-library');
        strip.innerHTML = '';
        if (board) board.dataset.empty = shown.length ? '' : '1';
        const liveDeck = lastOutputIndex >= 0 ? projectOf(slides[lastOutputIndex]) : null;
        shown.forEach((group) => {
          const cover = group.items.find((it) => it.slide.enabled !== false) || group.items[0];
          const card = document.createElement('div');
          const selected = selectedDecks.has(group.name) ? ' selected' : '';
          card.className = `media-lib-card${liveDeck && group.name === liveDeck ? ' live' : ''}${selected}`;
          card.dataset.deck = group.name;
          card.innerHTML = `
            <button type="button" class="media-lib-open" title="${esc(group.name)}">
              <span class="media-lib-thumb">${cover.slide.thumb || cover.slide.src ? `<img src="${esc(cover.slide.thumb || cover.slide.src)}" alt="">` : '<span class="media-thumb-pending"></span>'}</span>
              <span class="media-lib-foot">
                <span class="media-lib-name">${esc(group.name)}</span>
                <span class="media-lib-meta">${group.items.length} ${group.items.length === 1 ? 'page' : 'pages'} · ${esc(deckKind(group))}</span>
              </span>
            </button>
            <button type="button" class="media-lib-more" title="Actions" aria-label="Actions">…</button>
            <span class="media-select-check" aria-hidden="true">✓</span>
          `;
          card.querySelector('.media-lib-open').onclick = (event) => {
            if (event.shiftKey) {
              event.preventDefault();
              selectRangeDecks(group.name);
              return;
            }
            if (event.metaKey || event.ctrlKey) {
              event.preventDefault();
              toggleDeckSelection(group.name);
              return;
            }
            selectOnlyDeck(group.name);
            if (group.items.length > 1) {
              openDeck(group.name, cover.index);
              return;
            }
            takePage(cover.index);
          };
          card.querySelector('.media-lib-more').onclick = (event) => {
            event.stopPropagation();
            const box = event.currentTarget.getBoundingClientRect();
            if (!selectedDecks.has(group.name)) selectOnlyDeck(group.name);
            setPreview(cover.index);
            openContextMenu(cover.index, Math.round(box.left), Math.round(box.bottom), { deck: group });
          };
          card.oncontextmenu = (event) => {
            event.preventDefault();
            if (!selectedDecks.has(group.name)) selectOnlyDeck(group.name);
            setPreview(cover.index);
            openContextMenu(cover.index, event.clientX, event.clientY, { deck: group });
          };
          card.draggable = true;
          card.addEventListener('dragstart', (event) => {
            if (event.target && event.target.closest && event.target.closest('.media-lib-more')) {
              event.preventDefault();
              return;
            }
            if (!beginMediaDrag(event, cover.slide)) {
              event.preventDefault();
              return;
            }
            card.classList.add('dragging');
          });
          card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            endDrag();
          });
          strip.appendChild(card);
        });
        if (!shown.length) {
          strip.innerHTML = `
            <div class="media-strip-empty">
              <div>Add media to begin — press + to add files.</div>
              <div class="media-strip-empty-hint">To put media on the setlist, select an item and press Add to setlist, or drag it onto the Setlist tab.</div>
            </div>
          `;
        }
      }
    }

    refreshSelectionUi();
    updatePagePosition();
    updateTransportUi();
  }

  async function setPreview(index) {
    if (!Number.isFinite(index) || index < 0 || index >= slides.length) {
      currentIndex = -1;
      selectedIndex = -1;
      drawPreview();
      render();
      return;
    }
    const slide = slides[index];
    if (isDeckPage(slide) && !slide.src) {
      currentIndex = index;
      selectedIndex = index;
      drawPreview();
      render();
      await ensureDeckBitmap(slide);
      const next = slides[index + 1];
      if (isDeckPage(next) && next.project === slide.project) ensureDeckBitmap(next);
    }
    if (slide && slide.pdfPage && !slide.src) {
      currentIndex = index;
      selectedIndex = index;
      drawPreview();
      render();
      await ensurePdfPageBitmap(slide);
      drawPreview();
      refreshSelection();
    }
    const activeName = currentIndex >= 0 ? projectOf(slides[currentIndex]) : null;
    currentIndex = index;
    selectedIndex = index;
    drawPreview();
    if (activeName !== projectOf(slide)) render();
    else refreshSelection();
    autosave();
  }

  // The last picture the stage drew, so a page that is still rendering can be
  // covered by it instead of by an empty frame.
  let lastPreviewSrc = null;

  function drawPreview() {
    stopScrubTimer();
    const frame = $('media-preview-frame');
    if (!frame) return;
    previewMediaEl = null;
    const slide = slides[currentIndex];
    const fit = currentFit();
    frame.classList.toggle('media-fit-cover', fit === 'cover');
    frame.classList.toggle('media-fit-blur', fit === 'blur');
    frame.innerHTML = '';
    updatePanOverlay();
    if (!slide) {
      frame.innerHTML = '<div class="media-preview-placeholder">Nothing to preview</div>';
      lastPreviewSrc = null;
      updateTransportUi();
      return;
    }
    if (fit === 'blur' && slide.type !== 'audio') {
      const bg = document.createElement('img');
      bg.className = 'media-preview-bg';
      bg.src = slide.thumb || slide.src;
      if (!bg.src) bg.removeAttribute('src');
      frame.appendChild(bg);
    }
    if (slide.type === 'video') {
      const video = document.createElement('video');
      video.src = slide.src;
      video.controls = false;
      video.loop = slideLoops(slide);
      video.muted = previewMuted;
      video.volume = outputVolume;
      video.style.objectPosition = `${coverPos.x}% ${coverPos.y}%`;
      frame.appendChild(video);
      previewMediaEl = video;
      startScrubTimer();
    } else if (slide.type === 'audio') {
      const card = document.createElement('div');
      card.className = 'media-preview-audio-card';
      card.innerHTML = `<img src="${esc(slide.thumb || makeAudioThumb(slide.name))}" alt=""><div>${esc(slide.name || 'Audio')}</div>`;
      const audio = document.createElement('audio');
      audio.src = slide.src;
      audio.loop = isLooping;
      audio.muted = previewMuted;
      audio.volume = outputVolume;
      card.appendChild(audio);
      frame.appendChild(card);
      previewMediaEl = audio;
      startScrubTimer();
    } else if (!slide.src) {
      // The page is still being drawn at full size. Its thumbnail is already in
      // hand, so the stage keeps a picture of the page it is turning to instead
      // of blanking to a placeholder — the flash read as the whole panel
      // flickering on every page turn. With no thumbnail either, the last page
      // the stage drew stays up until this one is ready.
      const hold = slide.thumb || lastPreviewSrc;
      if (hold) {
        const still = document.createElement('img');
        still.className = 'media-preview-placeholder-page';
        still.src = hold;
        still.alt = '';
        still.classList.toggle('media-preview-stale', !slide.thumb);
        frame.appendChild(still);
      } else {
        frame.innerHTML = '<div class="media-preview-placeholder">Rendering page…</div>';
      }
    } else {
      const img = document.createElement('img');
      img.src = slide.src;
      img.style.objectPosition = `${coverPos.x}% ${coverPos.y}%`;
      frame.appendChild(img);
      lastPreviewSrc = slide.src;
    }
    updateTransportUi();
  }

  function compactSlide(slide) {
    if (!slide) return null;
    if (slide.type === 'audio') return { type: 'audio', src: slide.src, thumb: slide.thumb, name: slide.name };
    if (slide.type === 'video') return { type: 'video', src: slide.src, name: slide.name };
    return { type: 'img', src: slide.src || slide.thumb, name: slide.name };
  }

  function computeDirForIndex(targetIndex) {
    if (lastOutputIndex < 0) return 1;
    return targetIndex < lastOutputIndex ? -1 : 1;
  }

  function refreshSetlistIfVisible() {
    if (document.body.dataset.sidebarTab === 'schedule' && typeof renderSongs === 'function') {
      renderSongs();
    }
  }

  async function project() {
    const slide = slides[currentIndex];
    if (!slide || slide.enabled === false) return;
    if (isDeckPage(slide) && !slide.src) {
      await ensureDeckBitmap(slide);
      drawPreview();
      render();
    }
    if (slide.pdfPage && !slide.src) {
      await ensurePdfPageBitmap(slide);
      drawPreview();
      render();
    }
    const payload = {
      slide: compactSlide(slide),
      fit: currentFit(),
      transition: currentTransition(),
      easing: currentEasing(),
      bgColor: currentBgColor(),
      isLooping: slideLoops(slide),
      volume: outputVolume,
      coverPos: { x: coverPos.x, y: coverPos.y },
      dir: computeDirForIndex(currentIndex)
    };
    if (typeof window.bspPostMediaLoad === 'function') {
      window.bspPostMediaLoad(payload);
    }
    lastOutputIndex = currentIndex;
    refreshSelection();
    refreshSetlistIfVisible();
    autosave();
  }

  function clearOutput() {
    lastOutputIndex = -1;
    if (typeof window.bspPostMediaClear === 'function') window.bspPostMediaClear();
    refreshSelection();
    autosave();
  }

  function postRemote(cmd, value) {
    if (typeof window.bspPostMediaRemote === 'function') {
      const live = slides[lastOutputIndex >= 0 ? lastOutputIndex : currentIndex];
      window.bspPostMediaRemote({ cmd, val: value, volume: outputVolume, isLooping: slideLoops(live) });
    }
  }

  function postCoverPos() {
    if (typeof window.bspPostMediaCoverPos === 'function') {
      window.bspPostMediaCoverPos({ x: coverPos.x, y: coverPos.y });
    }
  }

  function findNextEnabled(from, dir) {
    if (!slides.length) return -1;
    let index = from;
    for (let step = 0; step < slides.length; step += 1) {
      index += dir;
      if (index < 0 || index >= slides.length) return -1;
      if (slides[index] && slides[index].enabled !== false) return index;
    }
    return -1;
  }

  // Studio's Pro Slides keys: right/down/page-down forward, left/up/page-up back.
  function pageStepForKey(key) {
    if (key === 'ArrowRight' || key === 'ArrowDown' || key === 'PageDown') return 1;
    if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp') return -1;
    return 0;
  }

  async function nav(dir, send) {
    const next = findNextEnabled(currentIndex, dir);
    if (next === -1) return;
    await setPreview(next);
    if (send) project();
  }

  function toggleEnabledSelected() {
    if (selectedIndex < 0 || !slides[selectedIndex]) return;
    pushUndo();
    slides[selectedIndex].enabled = slides[selectedIndex].enabled === false;
    render();
    autosave();
  }

  function confirmAction(title, message, onConfirm) {
    if (typeof showConfirm === 'function') {
      showConfirm(title, message, onConfirm);
    } else if (window.confirm(message)) {
      onConfirm();
    }
  }

  // A page that is on the screen when it is deleted takes the screen with it.
  // Deleting any other page leaves whatever is live where it is — but the
  // indices shift under the removed page, so the live page is followed to its
  // new position instead of the dot staying on the old slot. One snapshot
  // covers a whole multi-selection, so Undo brings every page back together.
  function removeSlidesByIndices(indices) {
    const removed = new Set(indices.filter((index) => Number.isFinite(index) && slides[index]));
    if (!removed.size) return;
    const sorted = Array.from(removed).sort((a, b) => a - b);
    const before = (index) => sorted.filter((i) => i < index).length;
    const removedSlides = sorted.map((index) => slides[index]);
    pushUndo();
    if (lastOutputIndex >= 0) {
      if (removed.has(lastOutputIndex)) clearOutput();
      else lastOutputIndex -= before(lastOutputIndex);
    }
    const currentWasRemoved = removed.has(currentIndex);
    slides = slides.filter((_, index) => !removed.has(index));
    if (!slides.length) {
      currentIndex = -1;
      selectedIndex = -1;
    } else if (currentWasRemoved) {
      currentIndex = Math.min(sorted[0], slides.length - 1);
      selectedIndex = currentIndex;
    } else {
      currentIndex -= before(currentIndex);
      if (currentIndex < 0) currentIndex = 0;
      selectedIndex = currentIndex;
    }
    const remainingDecks = new Set(slides.filter((slide) => slide && slide.pdfDeck).map((slide) => slide.pdfDeck));
    new Set(removedSlides.filter((slide) => slide && slide.pdfDeck).map((slide) => slide.pdfDeck)).forEach((deck) => {
      if (remainingDecks.has(deck)) return;
      const job = pdfFillJobs.get(deck);
      if (job) job.cancelled = true;
    });
    selectedSlides.clear();
    selectedDecks.clear();
    selectionAnchor = null;
    render();
    setPreview(currentIndex);
    autosave();
  }

  function deleteSelected() {
    if (libraryOpen) {
      let indices = Array.from(selectedSlides).filter((index) => slides[index]);
      if (!indices.length && selectedIndex >= 0 && slides[selectedIndex]) indices = [selectedIndex];
      if (!indices.length) return;
      if (indices.length === 1) {
        removeSlidesByIndices(indices);
        return;
      }
      confirmAction(
        'Delete selected media',
        `Delete ${indices.length} selected items?`,
        () => removeSlidesByIndices(indices)
      );
      return;
    }
    const groups = projects();
    const names = Array.from(selectedDecks).filter((name) => groups.some((group) => group.name === name));
    if (!names.length) {
      if (selectedIndex >= 0 && slides[selectedIndex]) removeSlidesByIndices([selectedIndex]);
      return;
    }
    if (names.length === 1) {
      const group = groups.find((g) => g.name === names[0]);
      deleteDeck(group);
      return;
    }
    const indices = [];
    groups.forEach((group) => {
      if (!names.includes(group.name)) return;
      group.items.forEach((item) => indices.push(item.index));
    });
    const pages = indices.length;
    confirmAction(
      'Delete selected media',
      `Delete ${names.length} selected files and their ${pages} ${pages === 1 ? 'page' : 'pages'}?`,
      () => removeSlidesByIndices(indices)
    );
  }

  // A whole deck goes at once, from the deck card's own menu. The rule for the
  // screen is the per-page rule applied to every page of the deck: if the live
  // page belonged to this deck the screen clears with it, and if it belonged to
  // another deck it stays where it is, followed to its new index.
  function deleteDeck(group) {
    if (!group || !group.items.length) return;
    const name = group.name || 'this deck';
    const count = group.items.length;
    const pages = `${count} ${count === 1 ? 'page' : 'pages'}`;
    confirmAction(
      'Delete deck',
      `Delete “${name}” and its ${pages}?`,
      () => {
        const indices = group.items.map((item) => item.index).sort((a, b) => a - b);
        if (libraryOpen === name) libraryOpen = null;
        removeSlidesByIndices(indices);
      }
    );
  }

  function buildMediaScheduleEntry(slide) {
    if (!slide) return null;
    const id = ensureSlideId(slide);
    return {
      title: slide.name || 'Media',
      content: '',
      _metaKind: 'media',
      mediaId: id,
      mediaKind: slide.kind || slide.type || 'media',
      project: projectOf(slide),
      pdfPage: slide.pdfPage || null
    };
  }

  function selectedSlidesForSetlist() {
    if (libraryOpen) {
      let indices = Array.from(selectedSlides).filter((index) => slides[index]).sort((a, b) => a - b);
      if (!indices.length && selectedIndex >= 0 && slides[selectedIndex]) indices = [selectedIndex];
      return indices.map((index) => slides[index]);
    }
    const groups = projects();
    const names = Array.from(selectedDecks).filter((name) => groups.some((group) => group.name === name));
    if (!names.length) {
      return selectedIndex >= 0 && slides[selectedIndex] ? [slides[selectedIndex]] : [];
    }
    const out = [];
    groups.forEach((group) => {
      if (!names.includes(group.name)) return;
      const cover = group.items.find((it) => it.slide.enabled !== false) || group.items[0];
      if (cover && cover.slide) out.push(cover.slide);
    });
    return out;
  }

  function addSelectedToSetlist() {
    const chosen = selectedSlidesForSetlist();
    if (!chosen.length) return;
    const entries = chosen.map(buildMediaScheduleEntry).filter(Boolean);
    if (!entries.length) return;
    if (typeof insertIntoSchedule !== 'function') {
      showToast('Setlist is not ready');
      return;
    }
    if (entries.length === 1) {
      insertIntoSchedule(entries[0], {
        successMessage: 'Added to setlist',
        duplicateMessage: 'This media item is already on the setlist; moved to the top'
      });
      return;
    }
    let added = 0;
    let existing = 0;
    entries.forEach((entry) => {
      const key = typeof getScheduleEntryKey === 'function' ? getScheduleEntryKey(entry) : null;
      const alreadyThere = key && typeof schedule !== 'undefined' && Array.isArray(schedule)
        && schedule.some((item) => getScheduleEntryKey(item) === key);
      if (alreadyThere) {
        existing += 1;
        return;
      }
      insertIntoSchedule(entry, { successMessage: null, duplicateMessage: null });
      added += 1;
    });
    if (added && existing) showToast(`Added ${added} to setlist; ${existing} already there`);
    else if (added) showToast(`Added ${added} to setlist`);
    else showToast('Already on the setlist');
  }

  function findSlideIndexForEntry(entry) {
    if (!entry) return -1;
    if (entry.mediaId) {
      const byId = slides.findIndex((slide) => slide && ensureSlideId(slide) === entry.mediaId);
      if (byId >= 0) return byId;
    }
    if (entry.title) {
      const byName = slides.findIndex((slide) => slide && slide.name === entry.title && (!entry.project || projectOf(slide) === entry.project));
      if (byName >= 0) return byName;
    }
    return -1;
  }

  function playEntry(entry) {
    const index = findSlideIndexForEntry(entry);
    if (index < 0) return false;
    const slide = slides[index];
    if (!slide || slide.enabled === false) return false;
    const run = async () => {
      await setPreview(index);
      await project();
    };
    run().catch((err) => {
      console.warn('Media play failed', err);
      showToast('Could not play that media item.');
    });
    return true;
  }

  function isEntryLive(entry) {
    if (!entry || lastOutputIndex < 0) return false;
    const slide = slides[lastOutputIndex];
    if (!slide) return false;
    if (entry.mediaId && ensureSlideId(slide) === entry.mediaId) return true;
    return !!(entry.title && slide.name === entry.title && (!entry.project || projectOf(slide) === entry.project));
  }

  function clearLiveMarker() {
    if (lastOutputIndex < 0) return;
    lastOutputIndex = -1;
    refreshSelection();
  }

  function duplicateSelected() {
    if (selectedIndex < 0 || !slides[selectedIndex]) return;
    pushUndo();
    const copy = { ...slides[selectedIndex], name: `${slides[selectedIndex].name || 'Media'} (Copy)` };
    slides.splice(selectedIndex + 1, 0, copy);
    setPreview(selectedIndex + 1);
  }

  function renameSelected() {
    if (selectedIndex < 0 || !slides[selectedIndex]) return;
    const next = prompt('Rename media', slides[selectedIndex].name || `Media ${selectedIndex + 1}`);
    if (next == null) return;
    pushUndo();
    slides[selectedIndex].name = String(next).trim() || slides[selectedIndex].name;
    render();
    autosave();
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(JSON.stringify({ slides, currentIndex, outputVolume, isLooping, coverPos }));
    restoreSnapshot(undoStack.pop());
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(JSON.stringify({ slides, currentIndex, outputVolume, isLooping, coverPos }));
    restoreSnapshot(redoStack.pop());
  }

  function clearAll() {
    if (!slides.length) return;
    if (!confirm('Clear all media from this workspace?')) return;
    pushUndo();
    // Everything is going, so whatever is live goes with it.
    if (lastOutputIndex >= 0) clearOutput();
    // The stored PDFs go too: nothing left can ask for their pages. A deck that
    // is deleted on its own keeps its source, because that delete can be undone.
    const decks = new Set(slides.filter(slide => slide && slide.pdfDeck).map(slide => slide.pdfDeck));
    decks.forEach((deck) => {
      const fillJob = pdfFillJobs.get(deck);
      if (fillJob) fillJob.cancelled = true;
      pdfDocs.delete(deck);
      idbDelete(STORE_MEDIA, deck).catch(() => {});
    });
    slides = [];
    currentIndex = -1;
    selectedIndex = -1;
    libraryOpen = null;
    selectedSlides.clear();
    selectedDecks.clear();
    selectionAnchor = null;
    render();
    setPreview(-1);
    autosave();
  }

  function toggleLoop() {
    const slide = slides[currentIndex];
    const next = !slideLoops(slide);
    if (slide && slide.type === 'video') videoLoopOff = !next;
    else isLooping = next;
    if (previewMediaEl) previewMediaEl.loop = next;
    postRemote('loop', next);
    updateTransportUi();
    autosave();
  }

  function applyPreviewVisibility() {
    const workspace = $('media-workspace');
    if (workspace) workspace.classList.toggle('preview-hidden', previewHidden);
    const btn = $('media-preview-toggle');
    if (btn) {
      btn.setAttribute('aria-pressed', previewHidden ? 'false' : 'true');
      btn.title = previewHidden ? 'Show preview' : 'Hide preview';
    }
  }

  function setPreviewHidden(hidden) {
    previewHidden = !!hidden;
    applyPreviewVisibility();
    try {
      localStorage.setItem(PREVIEW_KEY, previewHidden ? '1' : '0');
    } catch (_) {}
  }

  function loadPreviewHidden() {
    try {
      previewHidden = localStorage.getItem(PREVIEW_KEY) === '1';
    } catch (_) {
      previewHidden = false;
    }
  }

  function togglePreview() {
    setPreviewHidden(!previewHidden);
  }

  function togglePreviewMute() {
    previewMuted = !previewMuted;
    if (previewMediaEl) previewMediaEl.muted = previewMuted;
    updateTransportUi();
  }

  function vAction(cmd, value) {
    if (cmd === 'volume') {
      outputVolume = clamp(Number(value), 0, 1);
      if (previewMediaEl) previewMediaEl.volume = outputVolume;
      const main = $('media-vol-ui');
      const mini = $('media-vol-ui-sb');
      if (main) main.value = String(outputVolume);
      if (mini) mini.value = String(outputVolume);
      postRemote('volume', outputVolume);
      autosave();
      return;
    }
    if (cmd === 'loop') {
      toggleLoop();
      return;
    }
    if (cmd === 'seek') {
      if (previewMediaEl) {
        try { previewMediaEl.currentTime = 0; } catch (_) {}
      }
      postRemote('seek', 0);
      return;
    }
    if (cmd === 'toggle') {
      if (previewMediaEl) {
        if (previewMediaEl.paused) previewMediaEl.play().catch(() => {});
        else previewMediaEl.pause();
      }
      postRemote('toggle');
    }
  }

  function startScrub(event) {
    if (!previewMediaEl || !previewMediaEl.duration || !isFinite(previewMediaEl.duration)) return;
    const box = event.currentTarget;
    const rect = box.getBoundingClientRect();
    const pct = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    try { previewMediaEl.currentTime = pct * previewMediaEl.duration; } catch (_) {}
    if (typeof window.bspPostMediaRemote === 'function') {
      window.bspPostMediaRemote({ cmd: 'scrub', val: pct, volume: outputVolume, isLooping });
    }
  }

  function startScrubTimer() {
    stopScrubTimer();
    scrubTimer = setInterval(() => {
      const pct = previewMediaEl && previewMediaEl.duration && isFinite(previewMediaEl.duration)
        ? (previewMediaEl.currentTime / previewMediaEl.duration) * 100
        : 0;
      ['media-scrub-progress', 'media-scrub-progress-sb'].forEach((id) => {
        const el = $(id);
        if (el) el.style.width = `${clamp(pct, 0, 100)}%`;
      });
    }, 250);
  }

  function stopScrubTimer() {
    if (scrubTimer) clearInterval(scrubTimer);
    scrubTimer = null;
  }

  function resetCoverPosition() {
    coverPos = { x: 50, y: 50 };
    drawPreview();
    postCoverPos();
    autosave();
  }

  function updatePanOverlay() {
    const overlay = $('media-pan-overlay');
    if (overlay) overlay.classList.toggle('open', currentFit() === 'cover' && isMediaTab());
  }

  function bindPanOverlay() {
    const overlay = $('media-pan-overlay');
    if (!overlay || overlay.dataset.bound) return;
    overlay.dataset.bound = '1';
    overlay.addEventListener('pointerdown', (event) => {
      coverDrag = { x: event.clientX, y: event.clientY, ox: coverPos.x, oy: coverPos.y };
      overlay.setPointerCapture(event.pointerId);
    });
    overlay.addEventListener('pointermove', (event) => {
      if (!coverDrag) return;
      const rect = overlay.getBoundingClientRect();
      coverPos.x = clamp(coverDrag.ox + ((event.clientX - coverDrag.x) / Math.max(1, rect.width)) * 100, 0, 100);
      coverPos.y = clamp(coverDrag.oy + ((event.clientY - coverDrag.y) / Math.max(1, rect.height)) * 100, 0, 100);
      drawPreview();
      postCoverPos();
      autosave();
    });
    overlay.addEventListener('pointerup', () => { coverDrag = null; });
    overlay.addEventListener('wheel', (event) => {
      event.preventDefault();
      coverPos.y = clamp(coverPos.y + (event.deltaY > 0 ? 2 : -2), 0, 100);
      drawPreview();
      postCoverPos();
      autosave();
    }, { passive: false });
  }

  function updateTransportUi() {
    const slide = slides[currentIndex];
    const isMedia = !!slide && (slide.type === 'video' || slide.type === 'audio');
    document.querySelectorAll('.media-mini-controls').forEach((el) => el.classList.toggle('open', isMedia));
    document.querySelectorAll('.media-scrub').forEach((el) => el.classList.toggle('open', isMedia));
    document.querySelectorAll('[data-media-loop]').forEach((el) => el.classList.toggle('active', slideLoops(slide)));
    const mute = $('media-preview-mute');
    if (mute) mute.classList.toggle('active', previewMuted);
  }

  // One tool window on the media bar now holds playback, fit, deck files and the
  // library reset, so there is a single popover to open and close.
  function closeMediaPopovers(except) {
    if (except !== 'media-tools-popover') $('media-tools-popover')?.classList.remove('open');
    if (except !== 'media-tools-popover') $('btn-media-tools')?.classList.remove('active');
    $('btn-media-tools')?.setAttribute('aria-expanded', except === 'media-tools-popover' ? 'true' : 'false');
  }

  // Same anchoring as positionPresetPopover: centred under its toolbar button, clamped to
  // the viewport.
  function placeMediaPopover(popover, button) {
    if (!popover || !button) return;
    const rect = button.getBoundingClientRect();
    const width = popover.offsetWidth || 280;
    const desiredLeft = rect.left + (rect.width / 2) - (width / 2);
    const left = Math.min(Math.max(8, desiredLeft), Math.max(8, window.innerWidth - width - 8));
    popover.style.top = `${Math.round(rect.bottom + 8)}px`;
    popover.style.left = `${Math.round(left)}px`;
  }

  function togglePopover(popoverId, buttonId, event) {
    if (event) event.stopPropagation();
    const popover = $(popoverId);
    const button = $(buttonId);
    if (!popover) return;
    const open = !popover.classList.contains('open');
    closeMediaPopovers(open ? popoverId : null);
    if (open) {
      // position:fixed resolves against a filtered/transformed ancestor, not the viewport,
      // so the popover has to live on <body> to anchor correctly — same as #preset-popover.
      if (popover.parentElement !== document.body) document.body.appendChild(popover);
      placeMediaPopover(popover, button);
    }
    popover.classList.toggle('open', open);
    button?.classList.toggle('active', open);
  }

  // Pushes the current fit/transition/easing/volume/loop state to a slide that is already live.
  function syncLiveOutput() {
    if (previewMediaEl) {
      previewMediaEl.volume = outputVolume;
      previewMediaEl.loop = slideLoops(slides[currentIndex]);
    }
    postRemote('volume', outputVolume);
    postRemote('loop', slideLoops(slides[lastOutputIndex >= 0 ? lastOutputIndex : currentIndex]));
    // Re-send only when the slide on screen is the one that is live, so changing an
    // option never projects whatever happens to be selected in preview.
    if (lastOutputIndex >= 0 && lastOutputIndex === currentIndex) project();
  }

  function onOutputOptionChange() {
    drawPreview();
    syncLiveOutput();
    autosave();
  }

  function openContextMenu(index, x, y, opts = {}) {
    const menu = $('media-context-menu');
    if (!menu) return;
    const slide = slides[index];
    const deck = opts.deck || null;
    const deckLevel = !!libraryOpen;
    const deckName = deck ? deck.name : null;
    const multi = deckLevel
      ? (selectedSlides.size > 1 && selectedSlides.has(index))
      : (selectedDecks.size > 1 && !!deckName && selectedDecks.has(deckName));
    const count = deckLevel ? selectedSlides.size : selectedDecks.size;
    menu.innerHTML = multi
      ? `
        <button type="button" data-action="add-setlist">Add ${count} to setlist</button>
        <button type="button" class="danger" data-action="delete-selected">Delete ${count} selected</button>
        <div class="media-menu-sep"></div>
        <button type="button" data-action="clear-selection">Clear selection</button>
      `
      : `
        <button type="button" data-action="project">Project Live</button>
        <button type="button" data-action="add-setlist">Add to setlist</button>
        <button type="button" data-action="toggle">${slide && slide.enabled === false ? 'Enable' : 'Disable'}</button>
        <button type="button" data-action="duplicate">Duplicate</button>
        <button type="button" data-action="rename">Rename</button>
        <button type="button" class="danger" data-action="delete">Delete</button>
        ${deck ? '<div class="media-menu-sep"></div><button type="button" class="danger" data-action="delete-deck">Delete deck</button>' : ''}
      `;
    menu.classList.add('open');
    menu.style.left = `${Math.min(x, window.innerWidth - 230)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - 300)}px`;
    menu.onclick = (event) => {
      const action = event.target && event.target.dataset ? event.target.dataset.action : '';
      if (action === 'project') project();
      if (action === 'add-setlist') addSelectedToSetlist();
      if (action === 'delete-selected') deleteSelected();
      if (action === 'clear-selection') clearSelection();
      if (action === 'toggle') toggleEnabledSelected();
      if (action === 'duplicate') duplicateSelected();
      if (action === 'rename') renameSelected();
      if (action === 'delete') {
        if (libraryOpen) deleteSelected();
        else removeSlidesByIndices([index]);
      }
      if (action === 'delete-deck') deleteDeck(deck);
      closeContextMenu();
    };
  }

  function closeContextMenu() {
    const menu = $('media-context-menu');
    if (menu) menu.classList.remove('open');
  }

  function init() {
    if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/vendor/pdf.worker.min.js';
    }
    bindPanOverlay();
    const strip = $('media-nav-strip');
    if (strip) {
      strip.addEventListener('click', (event) => {
        if (event.target === strip) clearSelection();
      });
    }
    if (typeof bindBibleVerseDropTarget === 'function') {
      bindBibleVerseDropTarget(document.querySelector('#page-nav-bar [data-side-tab="schedule"]'), () => null);
    }
    document.addEventListener('click', (event) => {
      const target = event.target;
      if (!target.closest || !target.closest('#media-context-menu')) closeContextMenu();
      if (!target.closest || !target.closest('.media-popover')) closeMediaPopovers();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        const popoverOpen = !!document.querySelector('.media-popover.open, #media-tools-popover.open');
        closeMediaPopovers();
        closeContextMenu();
        if (!popoverOpen && isMediaTab()) {
          if (currentSelectionCount() > 0) {
            clearSelection();
            return;
          }
          if (libraryOpen) backToLibrary();
        }
        return;
      }
      if (!isMediaTab()) return;
      const target = event.target;
      const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select'
        || (target && target.isContentEditable);
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Delete' || event.key === 'Backspace') {
        const confirmOpen = $('confirmModal') && $('confirmModal').style.display === 'flex';
        if (!confirmOpen && currentSelectionCount() > 0) {
          event.preventDefault();
          deleteSelected();
        }
        return;
      }
      const step = pageStepForKey(event.key);
      if (!step) return;
      event.preventDefault();
      nav(step, lastOutputIndex >= 0);
    });
    window.addEventListener('resize', () => {
      if ($('media-tools-popover')?.classList.contains('open')) placeMediaPopover($('media-tools-popover'), $('btn-media-tools'));
    });
    loadSettings();
    applySettingsDefaults();
    syncSettingsForm();
    loadPreviewHidden();
    if (mediaSettings.restoreSession) loadAutosave();
    render();
    drawPreview();
    applyPreviewVisibility();
  }

  function libraryKindOf(slide) {
    if (!slide) return null;
    if (slide.type === 'video') return 'video';
    if (slide.type === 'img') {
      if (slide.pdfDeck || slide.kind === 'pdf' || slide.kind === 'pptx' || slide.kind === 'docx' || slide.kind === 'file') return null;
      if (slide.kind === 'image' || !slide.kind) return 'image';
    }
    return null;
  }

  function getLibraryItems(kind) {
    const want = kind === 'video' ? 'video' : 'image';
    return slides
      .map((slide, index) => ({ slide, index }))
      .filter(({ slide }) => libraryKindOf(slide) === want && slide.src)
      .map(({ slide, index }) => ({
        id: `${index}:${slide.name || ''}`,
        index,
        name: slide.name || (want === 'video' ? 'Video' : 'Image'),
        src: slide.src,
        thumb: slide.thumb || slide.src,
        type: want
      }));
  }

  async function importLibraryFiles(fileList, kind) {
    const want = kind === 'video' ? 'video' : 'image';
    const before = new Set(slides);
    await handleFiles(fileList);
    return slides.filter((slide) => !before.has(slide) && libraryKindOf(slide) === want);
  }

  window.bspMedia = {
    handleFiles,
    importDeck,
    exportDeck,
    render,
    redraw: drawPreview,
    setPreview,
    takePage,
    project,
    clearOutput,
    nav,
    vAction,
    startScrub,
    undo,
    redo,
    clearAll,
    openDeck,
    backToLibrary,
    toggleEnabledSelected,
    togglePreviewMute,
    togglePreview,
    setPreviewHidden,
    resetCoverPosition,
    openFilePicker: () => $('media-file-input')?.click(),
    openDeckPicker: () => $('media-deck-input')?.click(),
    toggleToolsPopover: (event) => togglePopover('media-tools-popover', 'btn-media-tools', event),
    closePopovers: () => closeMediaPopovers(),
    onOutputOptionChange,
    onSettingsChange,
    syncSettingsForm,
    getSettings: () => ({ ...mediaSettings }),
    getLibraryItems,
    importLibraryFiles,
    deleteSelected,
    clearSelection,
    addSelectedToSetlist,
    playEntry,
    isEntryLive,
    clearLiveMarker,
    hasDraggedEntry,
    consumeDraggedEntry,
    endDrag,
    getLiveMediaId: () => (lastOutputIndex >= 0 && slides[lastOutputIndex] ? ensureSlideId(slides[lastOutputIndex]) : null),
    getSelection: () => (libraryOpen ? Array.from(selectedSlides) : Array.from(selectedDecks)),
    getSelectionCount: () => currentSelectionCount()
  };

  // The toolbar "+" is shared with Songs: on the Media tab it adds media instead.
  window.handleToolbarAddClick = () => {
    if (isMediaTab()) {
      $('media-file-input')?.click();
      return;
    }
    if (typeof window.openModal === 'function') window.openModal('newSongModal');
  };

  window.bspMediaTabActivated = () => {
    render();
    drawPreview();
    updatePanOverlay();
    if (typeof bindBibleVerseDropTarget === 'function') {
      bindBibleVerseDropTarget(document.querySelector('#page-nav-bar [data-side-tab="schedule"]'), () => null);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
