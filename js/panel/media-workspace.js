(() => {
  'use strict';

  const AUTOSAVE_KEY = 'bsp_media_workspace_autosave_v1';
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
  let previewMuted = false;
  let previewMediaEl = null;
  let scrubTimer = null;
  let coverPos = { x: 50, y: 50 };
  let coverDrag = null;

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

  function isMediaTab() {
    return document.body.dataset.sidebarTab === 'media';
  }

  const currentFit = () => $('media-fit')?.value || mediaSettings.fit;
  const currentTransition = () => $('media-transition')?.value || mediaSettings.transition;
  const currentEasing = () => $('media-easing')?.value || mediaSettings.easing;
  const currentBgColor = () => $('media-bg-color')?.value || mediaSettings.bgColor;

  function pushUndo() {
    undoStack.push(JSON.stringify({ slides, currentIndex, outputVolume, isLooping, coverPos }));
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
  }

  function restoreSnapshot(raw) {
    try {
      const data = JSON.parse(raw);
      slides = Array.isArray(data.slides) ? data.slides : [];
      currentIndex = Number.isFinite(data.currentIndex) ? data.currentIndex : (slides.length ? 0 : -1);
      outputVolume = Number.isFinite(data.outputVolume) ? clamp(data.outputVolume, 0, 1) : 0.8;
      isLooping = !!data.isLooping;
      coverPos = data.coverPos && Number.isFinite(data.coverPos.x) && Number.isFinite(data.coverPos.y)
        ? { x: clamp(data.coverPos.x, 0, 100), y: clamp(data.coverPos.y, 0, 100) }
        : { x: 50, y: 50 };
      selectedIndex = currentIndex;
      render();
      setPreview(currentIndex);
      autosave();
    } catch (_) {}
  }

  function autosave() {
    try {
      const payload = JSON.stringify({ slides, currentIndex, outputVolume, isLooping, coverPos });
      // A slide deck can be larger than the whole storage quota; keep it in
      // memory then, rather than losing the session to a silent throw.
      if (payload.length > 4_000_000) return;
      localStorage.setItem(AUTOSAVE_KEY, payload);
    } catch (_) {}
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
    ctx.font = '400 30px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
    const words = String(body || '').replace(/\s+/g, ' ').trim().split(' ');
    let line = '';
    let y = 160;
    words.forEach((word) => {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > 1160) {
        ctx.fillText(line, 54, y);
        y += 42;
        line = word;
      } else {
        line = next;
      }
    });
    if (line) ctx.fillText(line, 54, y);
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

  async function importPdf(file, baseName) {
    if (!window.pdfjsLib) {
      showToast('PDF engine unavailable.');
      return;
    }
    const buffer = await arrayBufferFromFile(file);
    const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      const page = await pdf.getPage(pageNo);
      const viewport = page.getViewport({ scale: 1.65 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      const src = canvasToDataUrl(canvas);
      slides.push({ type: 'img', src, thumb: src, name: `${baseName} (P${pageNo})`, project: baseName, enabled: true });
    }
  }

  // ── PowerPoint: draw the page instead of describing it ─────────────────
  // The deck's own shapes carry the layout: backgrounds and decoration sit on
  // the master and layout parts, the slide adds its text and pictures. Read
  // them in that order and paint the page, so the dock shows the real look.
  const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const EMU_PER_PT = 12700;

  function parseXmlDoc(text) {
    try {
      return new DOMParser().parseFromString(text, 'application/xml');
    } catch (_) {
      return null;
    }
  }

  function firstEl(root, name) {
    return root ? root.getElementsByTagNameNS('*', name)[0] || null : null;
  }

  function allEls(root, name) {
    return root ? Array.from(root.getElementsByTagNameNS('*', name)) : [];
  }

  function attrNum(node, name, fallback = 0) {
    const value = node && node.getAttribute(name);
    return value == null || value === '' ? fallback : Number(value);
  }

  function resolvePartPath(basePart, target) {
    if (!target) return null;
    if (target.startsWith('/')) return target.replace(/^\/+/, '');
    const baseDir = basePart.replace(/[^/]+$/, '');
    const out = [];
    `${baseDir}${target}`.split('/').forEach((part) => {
      if (part === '..') out.pop();
      else if (part !== '.' && part !== '') out.push(part);
    });
    return out.join('/');
  }

  async function relsOfPart(zip, partPath) {
    const relsPath = partPath.replace(/([^/]+)$/, '_rels/$1.rels');
    const file = zip.file(relsPath);
    if (!file) return [];
    const xml = await file.async('text');
    return Array.from(xml.matchAll(/<Relationship[^>]*>/g)).map((m) => {
      const tag = m[0];
      return {
        id: (tag.match(/Id="([^"]*)"/) || [])[1] || '',
        type: (tag.match(/Type="([^"]*)"/) || [])[1] || '',
        target: (tag.match(/Target="([^"]*)"/) || [])[1] || '',
        mode: (tag.match(/TargetMode="([^"]*)"/) || [])[1] || '',
      };
    });
  }

  function parseTheme(xml) {
    const doc = parseXmlDoc(xml);
    const scheme = firstEl(doc, 'clrScheme');
    const out = {};
    if (!scheme) return out;
    Array.from(scheme.children).forEach((node) => {
      const srgb = firstEl(node, 'srgbClr');
      const sys = firstEl(node, 'sysClr');
      const value = srgb ? srgb.getAttribute('val') : sys ? sys.getAttribute('lastClr') : null;
      if (node.localName && value) out[node.localName] = value.startsWith('#') ? value : `#${value}`;
    });
    return out;
  }

  async function themeFor(zip, partPath) {
    let cursor = partPath;
    for (let depth = 0; depth < 4; depth += 1) {
      const rels = await relsOfPart(zip, cursor);
      const themeRel = rels.find((rel) => /theme/i.test(rel.type));
      if (themeRel) {
        const file = zip.file(resolvePartPath(cursor, themeRel.target));
        if (file) return parseTheme(await file.async('text'));
      }
      const up = rels.find((rel) => /slideLayout|slideMaster/i.test(rel.type));
      if (!up) break;
      cursor = resolvePartPath(cursor, up.target);
    }
    return {};
  }

  function schemeColour(value, theme) {
    if (!theme) return null;
    const alias = { bg1: theme.lt1, tx1: theme.dk1, bg2: theme.lt2, tx2: theme.dk2 };
    return alias[value] || theme[value] || null;
  }

  function resolveColour(holder, theme) {
    if (!holder) return null;
    const srgb = firstEl(holder, 'srgbClr');
    if (srgb) return `#${srgb.getAttribute('val')}`;
    const scheme = firstEl(holder, 'schemeClr');
    if (scheme) return schemeColour(scheme.getAttribute('val'), theme);
    const preset = firstEl(holder, 'prstClr');
    if (preset) return `#${preset.getAttribute('val')}`;
    const sys = firstEl(holder, 'sysClr');
    if (sys) return `#${sys.getAttribute('lastClr') || 'ffffff'}`;
    return null;
  }

  function shapeRect(node, scale) {
    const xfrm = firstEl(node, 'xfrm');
    if (!xfrm) return null;
    const off = firstEl(xfrm, 'off');
    const ext = firstEl(xfrm, 'ext');
    if (!off || !ext) return null;
    return {
      x: attrNum(off, 'x') * scale,
      y: attrNum(off, 'y') * scale,
      w: attrNum(ext, 'cx') * scale,
      h: attrNum(ext, 'cy') * scale,
    };
  }

  // A placeholder often carries no geometry of its own: the layout holds it,
  // together with the style its runs inherit. Match by type, then by index,
  // and only then by family, so a title never borrows the subtitle's box.
  function layoutPlaceholder(fallbackDoc, node) {
    const ph = firstEl(node, 'ph');
    if (!fallbackDoc || !ph) return null;
    const type = ph.getAttribute('type') || 'body';
    const idx = ph.getAttribute('idx');
    const candidates = allEls(fallbackDoc, 'sp').filter((sp) => firstEl(sp, 'ph'));
    const family = (value) => (/title/i.test(value || '') ? 'title' : 'body');
    const pick = (match) => candidates.find((sp) => match(firstEl(sp, 'ph'))) || null;
    return pick((other) => (other.getAttribute('type') || 'body') === type)
      || (idx ? pick((other) => other.getAttribute('idx') === idx) : null)
      || pick((other) => family(other.getAttribute('type')) === family(type));
  }

  function placeholderStyleDeep(docs, node, theme) {
    for (const doc of docs) {
      const style = placeholderStyle(doc, node, theme);
      if (style && (style.pt || style.colour)) return style;
    }
    return null;
  }

  function findPlaceholderRect(fallbackDoc, node, scale) {
    const holder = layoutPlaceholder(fallbackDoc, node);
    return holder ? shapeRect(holder, scale) : null;
  }

  function placeholderStyle(fallbackDoc, node, theme) {
    const holder = layoutPlaceholder(fallbackDoc, node);
    const level = holder ? firstEl(holder, 'lvl1pPr') : null;
    const def = level ? firstEl(level, 'defRPr') : null;
    if (!def) return null;
    return {
      pt: attrNum(def, 'sz', 0) / 100 || 0,
      bold: def.getAttribute('b') === '1',
      colour: resolveColour(firstEl(def, 'solidFill'), theme),
      algn: level.getAttribute('algn') || null,
    };
  }

  function imageDataUrl(path, file) {
    const ext = (path.match(/\.([a-z0-9]+)$/i) || [])[1] || 'png';
    const lower = ext.toLowerCase();
    const mime = lower === 'jpg' ? 'jpeg' : lower === 'svg' ? 'svg+xml' : lower;
    return file.async('base64').then((data) => `data:image/${mime};base64,${data}`);
  }

  function drawTextBody(ctx, txBody, rect, theme, scale, fallbackPt, defaults) {
    const bodyPr = firstEl(txBody, 'bodyPr');
    const lIns = attrNum(bodyPr, 'lIns', 91440) * scale;
    const tIns = attrNum(bodyPr, 'tIns', 45720) * scale;
    const rIns = attrNum(bodyPr, 'rIns', 91440) * scale;
    const bIns = attrNum(bodyPr, 'bIns', 45720) * scale;
    const anchor = bodyPr && bodyPr.getAttribute('anchor');
    const ptScale = scale * EMU_PER_PT;
    const lines = [];
    const style = defaults || {};
    allEls(txBody, 'p').forEach((para) => {
      const pPr = firstEl(para, 'pPr');
      const algn = (pPr && pPr.getAttribute('algn')) || style.algn || 'l';
      let text = '';
      let size = 0;
      let colour = null;
      let bold = false;
      allEls(para, 'r').forEach((run) => {
        const t = firstEl(run, 't');
        text += t ? t.textContent : '';
        const rPr = firstEl(run, 'rPr');
        if (rPr) {
          if (!size) size = attrNum(rPr, 'sz', 0) / 100;
          if (!colour) colour = resolveColour(firstEl(rPr, 'solidFill'), theme);
          if (rPr.getAttribute('b') === '1') bold = true;
        }
      });
      if (!text.trim()) return;
      const lineSize = size || style.pt || fallbackPt || 18;
      lines.push({ text, px: Math.max(7, lineSize * ptScale), colour: colour || style.colour || (theme && theme.dk1) || '#111111', bold: bold || !!style.bold, algn });
    });
    if (!lines.length) return;
    const boxW = Math.max(4, rect.w - lIns - rIns);
    const rendered = [];
    lines.forEach((line) => {
      ctx.font = `${line.bold ? 700 : 400} ${line.px}px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif`;
      const words = line.text.replace(/\s+/g, ' ').trim().split(' ');
      let current = '';
      words.forEach((word) => {
        const next = current ? `${current} ${word}` : word;
        if (ctx.measureText(next).width > boxW && current) {
          rendered.push({ ...line, text: current });
          current = word;
        } else {
          current = next;
        }
      });
      if (current) rendered.push({ ...line, text: current });
    });
    const totalH = rendered.reduce((sum, line) => sum + line.px * 1.24, 0);
    let y = rect.y + tIns;
    if (anchor === 'ctr') y = rect.y + (rect.h - totalH) / 2;
    else if (anchor === 'b') y = rect.y + rect.h - bIns - totalH;
    rendered.forEach((line) => {
      ctx.font = `${line.bold ? 700 : 400} ${line.px}px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif`;
      ctx.fillStyle = line.colour;
      ctx.textBaseline = 'top';
      let x = rect.x + lIns;
      if (line.algn === 'ctr') x = rect.x + lIns + (boxW - ctx.measureText(line.text).width) / 2;
      else if (line.algn === 'r') x = rect.x + rect.w - rIns - ctx.measureText(line.text).width;
      ctx.fillText(line.text, x, y);
      y += line.px * 1.24;
    });
  }

  async function drawShapeNode(ctx, node, zip, partPath, theme, scale, rels, fallbackDoc, fallbackDocs) {
    const rect = shapeRect(node, scale) || findPlaceholderRect(fallbackDoc, node, scale);
    if (!rect || rect.w <= 0 || rect.h <= 0) return;
    if (node.localName === 'pic') {
      const blip = firstEl(node, 'blip');
      const embed = blip ? blip.getAttributeNS(REL_NS, 'embed') || blip.getAttribute('r:embed') : null;
      const rel = embed ? rels.find((entry) => entry.id === embed) : null;
      const path = rel ? resolvePartPath(partPath, rel.target) : null;
      const file = path ? zip.file(path) : null;
      if (file) {
        const img = await loadImageEl(await imageDataUrl(path, file));
        if (img) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(rect.x, rect.y, rect.w, rect.h);
          ctx.clip();
          ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h);
          ctx.restore();
        }
      }
      return;
    }
    const spPr = firstEl(node, 'spPr');
    const blipFill = spPr ? firstEl(spPr, 'blipFill') : null;
    const fillBlip = blipFill ? firstEl(blipFill, 'blip') : null;
    const fillEmbed = fillBlip ? fillBlip.getAttributeNS(REL_NS, 'embed') || fillBlip.getAttribute('r:embed') : null;
    if (fillEmbed) {
      const fillRel = rels.find((entry) => entry.id === fillEmbed);
      const fillPath = fillRel ? resolvePartPath(partPath, fillRel.target) : null;
      const fillFile = fillPath ? zip.file(fillPath) : null;
      if (fillFile) {
        const img = await loadImageEl(await imageDataUrl(fillPath, fillFile));
        if (img) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(rect.x, rect.y, rect.w, rect.h);
          ctx.clip();
          const stretch = firstEl(blipFill, 'stretch');
          if (stretch) {
            ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h);
          } else {
            const ratio = Math.max(rect.w / img.width, rect.h / img.height);
            const w = img.width * ratio;
            const h = img.height * ratio;
            ctx.drawImage(img, rect.x + (rect.w - w) / 2, rect.y + (rect.h - h) / 2, w, h);
          }
          ctx.restore();
        }
      }
    }
    const fill = spPr ? firstEl(spPr, 'solidFill') : null;
    const fillColour = fill ? resolveColour(fill, theme) : null;
    const geom = spPr ? firstEl(spPr, 'prstGeom') : null;
    const preset = geom ? geom.getAttribute('prst') : 'rect';
    const customPath = spPr ? firstEl(spPr, 'custGeom') : null;
    const tracePath = () => {
      ctx.beginPath();
      const path = customPath ? firstEl(customPath, 'path') : null;
      if (path) {
        const pw = attrNum(path, 'w', 0) || rect.w;
        const ph = attrNum(path, 'h', 0) || rect.h;
        const sx = rect.w / pw;
        const sy = rect.h / ph;
        const at = (pt) => [rect.x + attrNum(pt, 'x', 0) * sx, rect.y + attrNum(pt, 'y', 0) * sy];
        path.querySelectorAll('*').forEach((step) => {
          const points = [...step.querySelectorAll('pt')].map(at);
          if (step.localName === 'moveTo' && points[0]) ctx.moveTo(points[0][0], points[0][1]);
          else if (step.localName === 'lnTo' && points[0]) ctx.lineTo(points[0][0], points[0][1]);
          else if (step.localName === 'cubicBezTo' && points.length === 3) ctx.bezierCurveTo(...points[0], ...points[1], ...points[2]);
          else if (step.localName === 'quadBezTo' && points.length === 2) ctx.quadraticCurveTo(...points[0], ...points[1]);
        });
        return;
      }
      if (preset === 'ellipse') {
        ctx.ellipse(rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w / 2, rect.h / 2, 0, 0, Math.PI * 2);
      } else {
        ctx.rect(rect.x, rect.y, rect.w, rect.h);
      }
    };
    if (fillColour) {
      ctx.fillStyle = fillColour;
      tracePath();
      ctx.fill();
    }
    const ln = spPr ? firstEl(spPr, 'ln') : null;
    if (ln) {
      const width = attrNum(ln, 'w', 0) * scale;
      const stroke = resolveColour(firstEl(ln, 'solidFill'), theme);
      if (width > 0 && stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(1, width);
        tracePath();
        ctx.stroke();
      }
    }
    const txBody = firstEl(node, 'txBody');
    if (txBody) {
      const ph = firstEl(node, 'ph');
      const phType = ph ? (ph.getAttribute('type') || '') : '';
      const fallbackPt = /title/i.test(phType) ? 34 : 18;
      drawTextBody(ctx, txBody, rect, theme, scale, fallbackPt, ph ? placeholderStyleDeep(fallbackDocs, node, theme) : null);
    }
  }

  async function drawPartShapes(ctx, zip, partPath, theme, scale, skipPlaceholders, fallbackDoc, fallbackDocs) {
    const file = zip.file(partPath);
    if (!file) return;
    const doc = parseXmlDoc(await file.async('text'));
    const tree = firstEl(doc, 'spTree');
    if (!tree) return;
    const rels = await relsOfPart(zip, partPath);
    const walk = async (parent) => {
      for (const node of Array.from(parent.children)) {
        const kind = node.localName;
        if (kind === 'sp' || kind === 'pic') {
          if (skipPlaceholders && firstEl(node, 'ph')) continue;
          await drawShapeNode(ctx, node, zip, partPath, theme, scale, rels, fallbackDoc, fallbackDocs);
        } else if (kind === 'grpSp') {
          await walk(node);
        }
      }
    };
    await walk(tree);
  }

  async function parsePart(zip, path) {
    const file = path ? zip.file(path) : null;
    return file ? parseXmlDoc(await file.async('text')) : null;
  }

  async function paintBackground(ctx, zip, partPath, theme, width, height) {
    const file = zip.file(partPath);
    if (!file) return false;
    const doc = parseXmlDoc(await file.async('text'));
    const bg = firstEl(doc, 'bg');
    if (!bg) return false;
    const solid = firstEl(bg, 'solidFill');
    const colour = solid ? resolveColour(solid, theme) : null;
    if (colour) {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, width, height);
      return true;
    }
    const blip = firstEl(bg, 'blip');
    const embed = blip ? blip.getAttributeNS(REL_NS, 'embed') || blip.getAttribute('r:embed') : null;
    if (embed) {
      const rel = (await relsOfPart(zip, partPath)).find((entry) => entry.id === embed);
      const path = rel ? resolvePartPath(partPath, rel.target) : null;
      const art = path ? zip.file(path) : null;
      if (art) {
        const img = await loadImageEl(await imageDataUrl(path, art));
        if (img) {
          const ratio = Math.max(width / img.width, height / img.height);
          ctx.drawImage(img, (width - img.width * ratio) / 2, (height - img.height * ratio) / 2, img.width * ratio, img.height * ratio);
          return true;
        }
      }
    }
    const ref = firstEl(bg, 'bgRef');
    if (ref) {
      const scheme = firstEl(ref, 'schemeClr');
      const refColour = scheme ? schemeColour(scheme.getAttribute('val'), theme) : null;
      if (refColour) {
        ctx.fillStyle = refColour;
        ctx.fillRect(0, 0, width, height);
        return true;
      }
    }
    return false;
  }

  async function partChain(zip, slidePath) {
    const chain = [slidePath];
    let cursor = slidePath;
    for (let depth = 0; depth < 2; depth += 1) {
      const fromSlide = /\/slides\//i.test(cursor);
      const up = (await relsOfPart(zip, cursor)).find((rel) => (fromSlide ? /slideLayout/i : /slideMaster/i).test(rel.type));
      if (!up) break;
      const path = resolvePartPath(cursor, up.target);
      if (!path || chain.includes(path) || !zip.file(path)) break;
      chain.push(path);
      cursor = path;
    }
    return chain;
  }

  function loadImageEl(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function composePptxSlide(zip, slidePath, width, height, emuWidth) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#10161f';
    ctx.fillRect(0, 0, width, height);
    const chain = await partChain(zip, slidePath);
    const layoutPath = chain.length > 1 ? chain[1] : null;
    const masterPath = chain.length > 2 ? chain[2] : null;
    const theme = await themeFor(zip, masterPath);
    const scale = width / (emuWidth || 12192000);
    // background first, nearest part wins
    for (const part of chain) {
      if (await paintBackground(ctx, zip, part, theme, width, height)) break;
    }
    // master, then layout, then the slide itself
    const masterDoc = await parsePart(zip, masterPath);
    const layoutDoc = await parsePart(zip, layoutPath);
    if (masterPath) await drawPartShapes(ctx, zip, masterPath, theme, scale, true, null, [null]);
    if (layoutPath) await drawPartShapes(ctx, zip, layoutPath, theme, scale, true, masterDoc, [masterDoc]);
    await drawPartShapes(ctx, zip, slidePath, theme, scale, false, layoutDoc || masterDoc, [layoutDoc, masterDoc]);
    return canvasToDataUrl(canvas, 0.82);
  }

  async function importPptx(file, baseName) {
    if (!window.JSZip) {
      showToast('PPTX engine unavailable.');
      return;
    }
    const zip = await window.JSZip.loadAsync(await arrayBufferFromFile(file));
    const paths = [];
    zip.forEach((path) => {
      if (/^ppt\/slides\/slide\d+\.xml$/i.test(path)) paths.push(path);
    });
    paths.sort((a, b) => Number((a.match(/slide(\d+)/i) || [0, 0])[1]) - Number((b.match(/slide(\d+)/i) || [0, 0])[1]));
    if (!paths.length) {
      const src = makeTextSlide(baseName, 'No slides found in this PPTX file.');
      slides.push({ type: 'img', src, thumb: src, name: `${baseName} (PPTX)`, project: baseName, enabled: true });
      return;
    }
    const pres = zip.file('ppt/presentation.xml');
    let width = 1280;
    let height = 720;
    let emuWidth = 12192000;
    if (pres) {
      const size = (await pres.async('text')).match(/<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/i);
      if (size) {
        const cx = Number(size[1]);
        const cy = Number(size[2]);
        if (cx > 0 && cy > 0) {
          emuWidth = cx;
          height = Math.max(480, Math.min(1600, Math.round((width * cy) / cx)));
        }
      }
    }
    for (let i = 0; i < paths.length; i += 1) {
      const src = await composePptxSlide(zip, paths[i], width, height, emuWidth);
      slides.push({ type: 'img', src, thumb: src, name: `${baseName} (P${i + 1})`, project: baseName, enabled: true });
      render();
    }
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
      slides.push({ type: 'img', src, thumb: src, name: `${baseName} (DOCX)`, project: baseName, enabled: true });
      return;
    }
    const xml = await doc.async('text');
    const paragraphs = Array.from(xml.matchAll(/<w:p[\s\S]*?<\/w:p>/g))
      .map((p) => Array.from(p[0].matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)).map((m) => m[1]).join(''))
      .map((s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim())
      .filter(Boolean);
    const chunkSize = 9;
    for (let i = 0; i < Math.max(1, Math.ceil(paragraphs.length / chunkSize)); i += 1) {
      const body = paragraphs.slice(i * chunkSize, (i + 1) * chunkSize).join('  ');
      const src = makeTextSlide(`${baseName} (P${i + 1})`, body || 'Word document');
      slides.push({ type: 'img', src, thumb: src, name: `${baseName} (P${i + 1})`, project: baseName, enabled: true });
    }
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
          slides.push({ type: 'img', src, thumb: src, name, project: baseName, enabled: true });
        } else if (file.type.startsWith('video/')) {
          const src = await dataUrlFromFile(file);
          const thumb = await makeVideoPoster(src, name);
          slides.push({ type: 'video', src, thumb, name, project: baseName, enabled: true });
        } else if (file.type.startsWith('audio/')) {
          const src = await dataUrlFromFile(file);
          const thumb = makeAudioThumb(name);
          slides.push({ type: 'audio', src, thumb, name, project: baseName, enabled: true });
        } else if (lower.endsWith('.pdf')) {
          await importPdf(file, baseName);
        } else if (lower.endsWith('.pptx')) {
          await importPptx(file, baseName);
        } else if (lower.endsWith('.docx')) {
          await importDocx(file, baseName);
        } else if (lower.endsWith('.deck')) {
          await importDeck(file);
        } else {
          const src = makeTextSlide(name, 'Unsupported media type.');
          slides.push({ type: 'img', src, thumb: src, name: `${name} (unsupported)`, project: baseName, enabled: true });
        }
      } catch (err) {
        console.warn('Media import failed:', err);
        const src = makeTextSlide(name, 'Import failed.');
        slides.push({ type: 'img', src, thumb: src, name: `${name} (import error)`, project: baseName, enabled: true });
      }
    }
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

  function tileActions(el, index) {
    el.onclick = () => setPreview(index);
    el.ondblclick = () => project();
    el.oncontextmenu = (event) => {
      event.preventDefault();
      setPreview(index);
      openContextMenu(index, event.clientX, event.clientY);
    };
  }

  function render() {
    const query = String($('media-search-in')?.value || '').toLowerCase();
    const zoom = clamp(Number($('media-zoom')?.value) || 95, 30, 100);
    const groups = projects();
    const matches = (slide) => !query || String(slide.name || '').toLowerCase().includes(query);
    const activeName = currentIndex >= 0 ? projectOf(slides[currentIndex]) : (groups[0] ? groups[0].name : null);
    const activeGroup = groups.find((group) => group.name === activeName) || null;

    const dock = $('media-dock-strip');
    if (dock) {
      dock.style.setProperty('--media-dock-width', `${Math.round(112 + zoom * 0.92)}px`);
      dock.innerHTML = '';
      const shown = groups.filter((group) => !query || group.name.toLowerCase().includes(query) || group.items.some((it) => matches(it.slide)));
      shown.forEach((group) => {
        const cover = group.items.find((it) => it.slide.enabled !== false) || group.items[0];
        const first = (group.items.find((it) => it.slide.enabled !== false) || group.items[0]).index;
        const card = document.createElement('div');
        card.className = `media-dock-card${group === activeGroup ? ' active' : ''}`;
        card.title = group.name;
        card.innerHTML = `
          <button type="button" class="media-dock-open">
            <span class="media-dock-thumb"><img src="${esc(cover.slide.thumb || cover.slide.src)}" alt=""></span>
            <span class="media-dock-foot">
              <span class="media-dock-labels">
                <span class="media-dock-name">${esc(group.name)}</span>
                <span class="media-dock-count">${group.items.length} ${group.items.length === 1 ? 'slide' : 'slides'}</span>
              </span>
            </span>
          </button>
          <button type="button" class="media-dock-more" title="Actions" aria-label="Actions">…</button>
        `;
        card.querySelector('.media-dock-open').onclick = () => setPreview(first);
        card.querySelector('.media-dock-more').onclick = (event) => {
          event.stopPropagation();
          setPreview(first);
          const box = event.currentTarget.getBoundingClientRect();
          openContextMenu(first, Math.round(box.left), Math.round(box.bottom));
        };
        dock.appendChild(card);
      });
      if (!shown.length) {
        dock.innerHTML = '<div class="media-strip-empty">No media yet — use + to add files.</div>';
      }
    }

    const strip = $('media-nav-strip');
    if (strip) {
      strip.style.setProperty('--media-nav-width', `${Math.round(112 + zoom)}px`);
      strip.innerHTML = '';
      const items = activeGroup ? activeGroup.items.filter((it) => matches(it.slide)) : [];
      const title = $('media-nav-title');
      const count = $('media-nav-count');
      if (title) title.textContent = activeGroup ? activeGroup.name : 'Slides';
      if (count) count.textContent = items.length ? `${items.length} ${items.length === 1 ? 'slide' : 'slides'}` : '';
      items.forEach(({ slide, index }) => {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = `media-nav-tile${index === currentIndex ? ' active' : ''}${slide.enabled === false ? ' disabled' : ''}`;
        tile.title = slide.name || `Media ${index + 1}`;
        tile.innerHTML = `
          <span class="media-nav-thumb"><img src="${esc(slide.thumb || slide.src)}" alt=""><span class="media-nav-num">${index + 1}</span></span>
          <span class="media-nav-name">${esc(slide.name || `Media ${index + 1}`)}</span>
        `;
        tileActions(tile, index);
        strip.appendChild(tile);
      });
      if (!items.length) {
        strip.innerHTML = '<div class="media-strip-empty">Add media to begin.</div>';
      }
    }

    updateTransportUi();
  }

  function setPreview(index) {
    if (!Number.isFinite(index) || index < 0 || index >= slides.length) {
      currentIndex = -1;
      selectedIndex = -1;
      drawPreview();
      render();
      return;
    }
    currentIndex = index;
    selectedIndex = index;
    drawPreview();
    render();
    autosave();
  }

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
      frame.innerHTML = '<div class="media-preview-placeholder">Add media to begin.</div>';
      updateTransportUi();
      return;
    }
    if (fit === 'blur' && slide.type !== 'audio') {
      const bg = document.createElement('img');
      bg.className = 'media-preview-bg';
      bg.src = slide.thumb || slide.src;
      frame.appendChild(bg);
    }
    if (slide.type === 'video') {
      const video = document.createElement('video');
      video.src = slide.src;
      video.controls = false;
      video.loop = isLooping;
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
    } else {
      const img = document.createElement('img');
      img.src = slide.src;
      img.style.objectPosition = `${coverPos.x}% ${coverPos.y}%`;
      frame.appendChild(img);
    }
    updateTransportUi();
  }

  function compactSlide(slide) {
    if (!slide) return null;
    if (slide.type === 'audio') return { type: 'audio', src: slide.src, thumb: slide.thumb, name: slide.name };
    if (slide.type === 'video') return { type: 'video', src: slide.src, name: slide.name };
    return { type: 'img', src: slide.src, name: slide.name };
  }

  function computeDirForIndex(targetIndex) {
    if (lastOutputIndex < 0) return 1;
    return targetIndex < lastOutputIndex ? -1 : 1;
  }

  function project() {
    const slide = slides[currentIndex];
    if (!slide || slide.enabled === false) return;
    const payload = {
      slide: compactSlide(slide),
      fit: currentFit(),
      transition: currentTransition(),
      easing: currentEasing(),
      bgColor: currentBgColor(),
      isLooping,
      volume: outputVolume,
      coverPos: { x: coverPos.x, y: coverPos.y },
      dir: computeDirForIndex(currentIndex)
    };
    if (typeof window.bspPostMediaLoad === 'function') {
      window.bspPostMediaLoad(payload);
    }
    lastOutputIndex = currentIndex;
    autosave();
  }

  function clearOutput() {
    if (typeof window.bspPostMediaClear === 'function') window.bspPostMediaClear();
    lastOutputIndex = -1;
    autosave();
  }

  function postRemote(cmd, value) {
    if (typeof window.bspPostMediaRemote === 'function') {
      window.bspPostMediaRemote({ cmd, val: value, volume: outputVolume, isLooping });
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

  function nav(dir, send) {
    const next = findNextEnabled(currentIndex, dir);
    if (next !== -1) {
      setPreview(next);
      if (send) project();
    }
  }

  function toggleEnabledSelected() {
    if (selectedIndex < 0 || !slides[selectedIndex]) return;
    pushUndo();
    slides[selectedIndex].enabled = slides[selectedIndex].enabled === false;
    render();
    autosave();
  }

  function deleteSelected() {
    if (selectedIndex < 0 || !slides[selectedIndex]) return;
    pushUndo();
    slides.splice(selectedIndex, 1);
    currentIndex = Math.min(currentIndex, slides.length - 1);
    if (currentIndex < 0 && slides.length) currentIndex = 0;
    selectedIndex = currentIndex;
    render();
    setPreview(currentIndex);
    autosave();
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
    slides = [];
    currentIndex = -1;
    selectedIndex = -1;
    render();
    setPreview(-1);
    autosave();
  }

  function toggleLoop() {
    isLooping = !isLooping;
    if (previewMediaEl) previewMediaEl.loop = isLooping;
    postRemote('loop', isLooping);
    updateTransportUi();
    autosave();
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
    document.querySelectorAll('[data-media-loop]').forEach((el) => el.classList.toggle('active', isLooping));
    const mute = $('media-preview-mute');
    if (mute) mute.classList.toggle('active', previewMuted);
  }

  function closeMediaPopovers(except) {
    ['media-fx-popover', 'media-fit-popover'].forEach((id) => {
      if (id === except) return;
      $(id)?.classList.remove('open');
    });
    if (except !== 'media-fx-popover') $('btn-media-fx')?.classList.remove('active');
    if (except !== 'media-fit-popover') $('btn-media-fit')?.classList.remove('active');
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
      previewMediaEl.loop = isLooping;
    }
    postRemote('volume', outputVolume);
    postRemote('loop', isLooping);
    // Re-send only when the slide on screen is the one that is live, so changing an
    // option never projects whatever happens to be selected in preview.
    if (lastOutputIndex >= 0 && lastOutputIndex === currentIndex) project();
  }

  function onOutputOptionChange() {
    drawPreview();
    syncLiveOutput();
    autosave();
  }

  function openContextMenu(index, x, y) {
    const menu = $('media-context-menu');
    if (!menu) return;
    const slide = slides[index];
    menu.innerHTML = `
      <button type="button" data-action="project">Project Live</button>
      <button type="button" data-action="toggle">${slide && slide.enabled === false ? 'Enable' : 'Disable'}</button>
      <button type="button" data-action="duplicate">Duplicate</button>
      <button type="button" data-action="rename">Rename</button>
      <button type="button" class="danger" data-action="delete">Delete</button>
    `;
    menu.classList.add('open');
    menu.style.left = `${Math.min(x, window.innerWidth - 230)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - 220)}px`;
    menu.onclick = (event) => {
      const action = event.target && event.target.dataset ? event.target.dataset.action : '';
      if (action === 'project') project();
      if (action === 'toggle') toggleEnabledSelected();
      if (action === 'duplicate') duplicateSelected();
      if (action === 'rename') renameSelected();
      if (action === 'delete') deleteSelected();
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
    document.addEventListener('click', (event) => {
      const target = event.target;
      if (!target.closest || !target.closest('#media-context-menu')) closeContextMenu();
      if (!target.closest || !target.closest('.media-popover')) closeMediaPopovers();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeMediaPopovers();
    });
    window.addEventListener('resize', () => {
      if ($('media-fx-popover')?.classList.contains('open')) placeMediaPopover($('media-fx-popover'), $('btn-media-fx'));
      if ($('media-fit-popover')?.classList.contains('open')) placeMediaPopover($('media-fit-popover'), $('btn-media-fit'));
    });
    loadSettings();
    applySettingsDefaults();
    syncSettingsForm();
    if (mediaSettings.restoreSession) loadAutosave();
    render();
    drawPreview();
  }

  window.bspMedia = {
    handleFiles,
    importDeck,
    exportDeck,
    render,
    redraw: drawPreview,
    setPreview,
    project,
    clearOutput,
    nav,
    vAction,
    startScrub,
    undo,
    redo,
    clearAll,
    toggleEnabledSelected,
    togglePreviewMute,
    resetCoverPosition,
    openFilePicker: () => $('media-file-input')?.click(),
    openDeckPicker: () => $('media-deck-input')?.click(),
    toggleFxPopover: (event) => togglePopover('media-fx-popover', 'btn-media-fx', event),
    toggleFitPopover: (event) => togglePopover('media-fit-popover', 'btn-media-fit', event),
    closePopovers: () => closeMediaPopovers(),
    onOutputOptionChange,
    onSettingsChange,
    syncSettingsForm,
    getSettings: () => ({ ...mediaSettings })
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
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
