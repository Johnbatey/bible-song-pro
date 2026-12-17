/* Bible Song Pro Studio slide engine, bundled for the panel.
 *
 * Source: johnbatey/bible-song-pro-studio
 *   src/renderer/slide-engine/**            OOXML parser + render model
 *   src/renderer/components/SlideCanvas.tsx  DOM delivery, ported React-free
 *
 * Built with esbuild from a checkout of that repository, with JSZip bound to
 * the panel page global (js/vendor/jszip.min.js). Exposes window.BSPPptxEngine:
 *   parseDeck(ArrayBuffer) -> { slides, slideSizeEmu }
 *   render(host, slide, slideSizeEmu, { width, textFallbackColor })
 *
 * Rebuild: esbuild entry.ts --bundle --format=iife --global-name=BSPPptxEngine
 *          --alias:jszip=./jszip-shim.ts
 */

var BSPPptxEngine = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // entry.ts
  var entry_exports = {};
  __export(entry_exports, {
    openDeck: () => openDeck,
    parseDeck: () => parseDeck,
    render: () => render
  });

  // jszip-shim.ts
  var zip = window.JSZip;
  if (!zip) throw new Error("JSZip global missing");
  var jszip_shim_default = zip;

  // ../studio-src/src/renderer/slide-engine/core/units.ts
  function getElementByLocalName(parent, localName) {
    if (!parent) return null;
    const list = parent.getElementsByTagNameNS("*", localName);
    return list && list.length ? list[0] : null;
  }
  function getXmlAttrByLocalName(node, localName) {
    if (!node || !node.attributes) return null;
    const direct = node.getAttribute(localName);
    if (direct) return direct;
    for (let i = 0; i < node.attributes.length; i++) {
      const attr = node.attributes[i];
      if (attr.localName === localName) {
        return attr.value;
      }
    }
    return null;
  }
  function toHexColor(raw, fallback = "#f8fafc") {
    if (!raw) return fallback;
    const normalized = String(raw).replace(/[^0-9a-f]/gi, "").toUpperCase();
    if (normalized.length === 6) return `#${normalized}`;
    return fallback;
  }
  function hexToRgb(hex) {
    const normalized = String(hex || "").replace("#", "");
    if (!/^[0-9A-Fa-f]{6}$/.test(normalized)) return null;
    return {
      r: parseInt(normalized.slice(0, 2), 16),
      g: parseInt(normalized.slice(2, 4), 16),
      b: parseInt(normalized.slice(4, 6), 16)
    };
  }
  function rgbToHex(r, g, b) {
    const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
    const to2 = (v) => clamp(v).toString(16).padStart(2, "0").toUpperCase();
    return `#${to2(r)}${to2(g)}${to2(b)}`;
  }
  function resolvePresetColorValue(presetName, fallback = "#f8fafc") {
    const key = String(presetName || "").toLowerCase();
    const map = {
      black: "#000000",
      white: "#FFFFFF",
      red: "#FF0000",
      green: "#008000",
      blue: "#0000FF",
      yellow: "#FFFF00",
      cyan: "#00FFFF",
      magenta: "#FF00FF",
      dkblue: "#000080",
      dkred: "#800000",
      dkgreen: "#006400",
      dkteal: "#008080",
      dkyellow: "#808000",
      dkgray: "#404040",
      ltgray: "#C0C0C0",
      ltblue: "#ADD8E6",
      orange: "#FFA500",
      brown: "#A52A2A",
      gray: "#808080"
    };
    return map[key] || fallback;
  }
  function applyColorTransforms(baseHex, colorNode) {
    const rgb = hexToRgb(baseHex);
    if (!rgb || !colorNode) return baseHex;
    const getInt = (name) => {
      const n = getElementByLocalName(colorNode, name);
      if (!n) return null;
      const v = parseInt(n.getAttribute("val") || "", 10);
      return Number.isFinite(v) ? v : null;
    };
    const lumMod = getInt("lumMod");
    const lumOff = getInt("lumOff");
    const tint = getInt("tint");
    const shade = getInt("shade");
    const applyLum = (channel) => {
      let v = channel / 255;
      if (lumMod !== null) v *= lumMod / 1e5;
      if (lumOff !== null) v += lumOff / 1e5;
      if (tint !== null) {
        const t = tint / 1e5;
        v = v + (1 - v) * t;
      }
      if (shade !== null) {
        const s = shade / 1e5;
        v *= s;
      }
      return Math.max(0, Math.min(1, v)) * 255;
    };
    return rgbToHex(applyLum(rgb.r), applyLum(rgb.g), applyLum(rgb.b));
  }
  function parseScRgbColorNode(node, fallback = "#f8fafc") {
    if (!node) return fallback;
    const parseChan = (name) => {
      const raw = parseInt(node.getAttribute(name) || "0", 10);
      if (!Number.isFinite(raw)) return 0;
      const clamped = Math.max(0, Math.min(1e5, raw));
      return Math.round(clamped / 1e5 * 255);
    };
    return rgbToHex(parseChan("r"), parseChan("g"), parseChan("b"));
  }
  function parseColorChildForAlpha(colorNode) {
    if (!colorNode) return null;
    return getElementByLocalName(colorNode, "srgbClr") || getElementByLocalName(colorNode, "scrgbClr") || getElementByLocalName(colorNode, "schemeClr") || getElementByLocalName(colorNode, "prstClr") || getElementByLocalName(colorNode, "sysClr");
  }
  function parseAlphaFromColorNode(colorNode) {
    if (!colorNode) return 1;
    const target = parseColorChildForAlpha(colorNode);
    if (!target) return 1;
    const alpha = getElementByLocalName(target, "alpha");
    if (!alpha) return 1;
    const raw = parseInt(alpha.getAttribute("val") || "100000", 10);
    if (!Number.isFinite(raw)) return 1;
    return Math.max(0, Math.min(1, raw / 1e5));
  }
  function toRgbaColor(hexColor, alpha = 1) {
    const rgb = hexToRgb(hexColor);
    if (!rgb) return hexColor;
    const a = Math.max(0, Math.min(1, alpha));
    if (a >= 0.999) return hexColor;
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${a.toFixed(3)})`;
  }
  function runFontSizeToCssPx(fontSizePt) {
    const v = Number(fontSizePt);
    if (!Number.isFinite(v) || v <= 0) return null;
    const px = v * 96 / 72;
    return Math.max(8, Math.round(px * 100) / 100);
  }
  function emuToPx(emu) {
    const v = parseInt(String(emu || "0"), 10);
    if (!Number.isFinite(v)) return 0;
    return Math.round(v / 9525 * 100) / 100;
  }
  function extractSlideNumberFromPath(path) {
    const match = path.match(/slide(\d+)\.xml$/i);
    return match ? parseInt(match[1], 10) : Number.MAX_SAFE_INTEGER;
  }

  // ../studio-src/src/renderer/slide-engine/state.ts
  function freshAliasMap() {
    return /* @__PURE__ */ new Map([
      ["bg1", "bg1"],
      ["tx1", "tx1"],
      ["bg2", "bg2"],
      ["tx2", "tx2"],
      ["accent1", "accent1"],
      ["accent2", "accent2"],
      ["accent3", "accent3"],
      ["accent4", "accent4"],
      ["accent5", "accent5"],
      ["accent6", "accent6"],
      ["hlink", "hlink"],
      ["folHlink", "folHlink"]
    ]);
  }
  var state = {
    loadedPptxZip: null,
    originalPptxFileName: "presentation.pptx",
    pptxSlideSizeEmu: { cx: 12192e3, cy: 6858e3 },
    presentationDefaultTextStyleNodes: null,
    pptxThemeColorMap: /* @__PURE__ */ new Map(),
    pptxThemeAliasMap: freshAliasMap(),
    pptxThemeFonts: { major: null, minor: null },
    pptxThemeFmtScheme: { fillStyles: [], bgFillStyles: [] },
    pptxThemeCache: /* @__PURE__ */ new Map(),
    slideRelsCache: /* @__PURE__ */ new Map(),
    slideRelsDetailCache: /* @__PURE__ */ new Map(),
    xmlDocCache: /* @__PURE__ */ new Map(),
    slides: [],
    activeSlideIndex: 0,
    selectedElementId: null,
    modifierBackgroundParseToken: 0,
    pptxImportJob: null,
    loadedPptxFile: null,
    loadedPptxPath: null
  };

  // ../studio-src/src/renderer/slide-engine/core/zip-io.ts
  function resolveZipPath(basePath, targetPath) {
    if (!targetPath) return null;
    const normalizedTarget = targetPath.replace(/\\/g, "/");
    if (normalizedTarget.startsWith("/")) return normalizedTarget.slice(1);
    if (/^[a-z]+:\/\//i.test(normalizedTarget)) return null;
    const baseParts = (basePath || "").split("/").filter(Boolean);
    if (baseParts.length > 0) baseParts.pop();
    normalizedTarget.split("/").forEach((part) => {
      if (!part || part === ".") return;
      if (part === "..") {
        if (baseParts.length > 0) baseParts.pop();
      } else {
        baseParts.push(part);
      }
    });
    return baseParts.join("/");
  }
  function mimeTypeFromPath(path) {
    const ext = (path.split(".").pop() || "").toLowerCase();
    if (ext === "png") return "image/png";
    if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
    if (ext === "gif") return "image/gif";
    if (ext === "bmp") return "image/bmp";
    if (ext === "svg") return "image/svg+xml";
    if (ext === "webp") return "image/webp";
    return "application/octet-stream";
  }
  async function loadXmlDocFromZip(zip2, filePath) {
    if (!filePath) return null;
    if (state.xmlDocCache.has(filePath)) {
      return state.xmlDocCache.get(filePath) ?? null;
    }
    const f = zip2.file(filePath);
    if (!f) return null;
    const xmlText = await f.async("text");
    const doc = new DOMParser().parseFromString(xmlText, "application/xml");
    if (doc.getElementsByTagName("parsererror").length > 0) {
      return null;
    }
    state.xmlDocCache.set(filePath, doc);
    return doc;
  }
  async function getRelationshipEntriesForPart(zip2, partPath) {
    if (state.slideRelsDetailCache.has(partPath)) {
      return state.slideRelsDetailCache.get(partPath) ?? [];
    }
    const relPath = partPath.replace(/\/([^/]+)$/, "/_rels/$1.rels");
    const relFile = zip2.file(relPath);
    if (!relFile) {
      state.slideRelsDetailCache.set(partPath, []);
      return [];
    }
    const relText = await relFile.async("text");
    const relDoc = new DOMParser().parseFromString(relText, "application/xml");
    const relNodes = relDoc.getElementsByTagName("Relationship");
    const entries = [];
    for (let i = 0; i < relNodes.length; i++) {
      const rel = relNodes[i];
      const relId = rel.getAttribute("Id");
      const target = resolveZipPath(partPath, rel.getAttribute("Target"));
      const type = rel.getAttribute("Type") || "";
      if (relId && target) {
        entries.push({ id: relId, target, type });
      }
    }
    state.slideRelsDetailCache.set(partPath, entries);
    return entries;
  }
  async function getSlideRelationshipsMap(zip2, slideFilename) {
    if (state.slideRelsCache.has(slideFilename)) {
      return state.slideRelsCache.get(slideFilename) ?? /* @__PURE__ */ new Map();
    }
    const relPath = slideFilename.replace(/\/([^/]+)$/, "/_rels/$1.rels");
    const relFile = zip2.file(relPath);
    const relMap = /* @__PURE__ */ new Map();
    if (!relFile) {
      state.slideRelsCache.set(slideFilename, relMap);
      return relMap;
    }
    const relText = await relFile.async("text");
    const relDoc = new DOMParser().parseFromString(relText, "application/xml");
    const relNodes = relDoc.getElementsByTagName("Relationship");
    for (let i = 0; i < relNodes.length; i++) {
      const rel = relNodes[i];
      const relId = rel.getAttribute("Id");
      const target = resolveZipPath(slideFilename, rel.getAttribute("Target"));
      if (relId && target) {
        relMap.set(relId, target);
      }
    }
    state.slideRelsCache.set(slideFilename, relMap);
    return relMap;
  }
  async function readImageDataUrlFromPartRelationship(zip2, partFilename, relId) {
    if (!relId) return null;
    const rels = await getSlideRelationshipsMap(zip2, partFilename);
    const mediaPath = rels.get(relId);
    if (!mediaPath) return null;
    const mediaFile = zip2.file(mediaPath);
    if (!mediaFile) return null;
    const base64 = await mediaFile.async("base64");
    return `data:${mimeTypeFromPath(mediaPath)};base64,${base64}`;
  }
  async function readChartTextFromRelationship(zip2, slideFilename, relId) {
    if (!relId) return [];
    const rels = await getSlideRelationshipsMap(zip2, slideFilename);
    const chartPath = rels.get(relId);
    if (!chartPath) return [];
    const chartFile = zip2.file(chartPath);
    if (!chartFile) return [];
    try {
      const xml = await chartFile.async("text");
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      const textNodes = Array.from(doc.getElementsByTagNameNS("*", "t")).map((n) => (n.textContent || "").trim()).filter(Boolean);
      const unique = [];
      const seen = /* @__PURE__ */ new Set();
      textNodes.forEach((text) => {
        if (seen.has(text)) return;
        seen.add(text);
        unique.push(text);
      });
      return unique.slice(0, 40);
    } catch {
      return [];
    }
  }
  async function updatePptxSlideSizeFromZip(zip2) {
    state.pptxSlideSizeEmu = { cx: 12192e3, cy: 6858e3 };
    state.presentationDefaultTextStyleNodes = null;
    const presentationFile = zip2.file("ppt/presentation.xml");
    if (!presentationFile) return;
    try {
      const xml = await presentationFile.async("text");
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      const defaultTextStyle = doc.getElementsByTagNameNS("*", "defaultTextStyle")[0];
      if (defaultTextStyle) {
        const levels = [];
        for (let l = 0; l < 9; l++) {
          levels.push(getElementByLocalName(defaultTextStyle, `lvl${l + 1}pPr`));
        }
        state.presentationDefaultTextStyleNodes = levels;
      }
      const sldSz = doc.getElementsByTagNameNS("*", "sldSz")[0];
      if (!sldSz) return;
      const cx = parseInt(sldSz.getAttribute("cx") || "", 10);
      const cy = parseInt(sldSz.getAttribute("cy") || "", 10);
      if (Number.isFinite(cx) && cx > 0 && Number.isFinite(cy) && cy > 0) {
        state.pptxSlideSizeEmu = { cx, cy };
      }
    } catch {
    }
  }
  function normalizeSlideTargetPath(targetPath) {
    if (!targetPath) return null;
    const trimmed = targetPath.replace(/^\s+|\s+$/g, "").replace(/\\/g, "/");
    const withoutPrefix = trimmed.replace(/^\.?\//, "").replace(/^\.{2}\//, "");
    return withoutPrefix.startsWith("ppt/") ? withoutPrefix : `ppt/${withoutPrefix}`;
  }
  async function getSlideKeysInPresentationOrder(zip2) {
    const fallback = Object.keys(zip2.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name)).sort((a, b) => extractSlideNumberFromPath(a) - extractSlideNumberFromPath(b));
    const presentationFile = zip2.file("ppt/presentation.xml");
    const relsFile = zip2.file("ppt/_rels/presentation.xml.rels");
    if (!presentationFile || !relsFile) {
      return fallback;
    }
    try {
      const parser = new DOMParser();
      const presentationText = await presentationFile.async("text");
      const relsText = await relsFile.async("text");
      const presentationXml = parser.parseFromString(presentationText, "application/xml");
      const relsXml = parser.parseFromString(relsText, "application/xml");
      if (presentationXml.getElementsByTagName("parsererror").length > 0 || relsXml.getElementsByTagName("parsererror").length > 0) {
        return fallback;
      }
      const relMap = /* @__PURE__ */ new Map();
      const relationships = relsXml.getElementsByTagName("Relationship");
      for (let i = 0; i < relationships.length; i++) {
        const rel = relationships[i];
        const relId = rel.getAttribute("Id");
        const target = normalizeSlideTargetPath(rel.getAttribute("Target"));
        if (relId && target) {
          relMap.set(relId, target);
        }
      }
      const ordered = [];
      const seen = /* @__PURE__ */ new Set();
      const sldIds = presentationXml.getElementsByTagName("p:sldId");
      for (let i = 0; i < sldIds.length; i++) {
        const relId = sldIds[i].getAttribute("r:id");
        const filePath = relId ? relMap.get(relId) : void 0;
        if (filePath && zip2.file(filePath) && !seen.has(filePath)) {
          ordered.push(filePath);
          seen.add(filePath);
        }
      }
      fallback.forEach((path) => {
        if (!seen.has(path)) ordered.push(path);
      });
      return ordered.length > 0 ? ordered : fallback;
    } catch {
      return fallback;
    }
  }

  // ../studio-src/src/renderer/slide-engine/parser/theme.ts
  function resetPptxThemeAliasMap() {
    state.pptxThemeAliasMap = freshAliasMap();
  }
  function updatePptxThemeAliasMapFromDoc(doc) {
    if (!doc) return;
    const clrMap = doc.getElementsByTagNameNS("*", "clrMap")[0];
    if (!clrMap) return;
    const keys = ["bg1", "tx1", "bg2", "tx2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
    keys.forEach((key) => {
      const mapped = clrMap.getAttribute(key);
      if (mapped) {
        state.pptxThemeAliasMap.set(key, mapped);
      }
    });
  }
  async function loadThemeData(zip2, themePath) {
    if (!state.pptxThemeCache) state.pptxThemeCache = /* @__PURE__ */ new Map();
    if (state.pptxThemeCache.has(themePath)) {
      return state.pptxThemeCache.get(themePath) ?? null;
    }
    const themeFile = zip2.file(themePath);
    if (!themeFile) {
      state.pptxThemeCache.set(themePath, null);
      return null;
    }
    const data = {
      colorMap: /* @__PURE__ */ new Map(),
      fonts: { major: null, minor: null },
      fillStyles: [],
      bgFillStyles: []
    };
    try {
      const xml = await themeFile.async("text");
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      const fontScheme = doc.getElementsByTagNameNS("*", "fontScheme")[0];
      if (fontScheme) {
        const major = getElementByLocalName(fontScheme, "majorFont");
        const minor = getElementByLocalName(fontScheme, "minorFont");
        const majLatin = major && getElementByLocalName(major, "latin");
        const minLatin = minor && getElementByLocalName(minor, "latin");
        const majName = majLatin && (majLatin.getAttribute("typeface") || "").trim();
        const minName = minLatin && (minLatin.getAttribute("typeface") || "").trim();
        if (majName) data.fonts.major = majName;
        if (minName) data.fonts.minor = minName;
      }
      const clrScheme = doc.getElementsByTagNameNS("*", "clrScheme")[0];
      if (clrScheme) {
        for (let i = 0; i < clrScheme.children.length; i++) {
          const entry = clrScheme.children[i];
          const name = entry.localName;
          if (!name) continue;
          const srgb = getElementByLocalName(entry, "srgbClr");
          if (srgb && srgb.getAttribute("val")) {
            data.colorMap.set(name, toHexColor(srgb.getAttribute("val"), "#f8fafc"));
            continue;
          }
          const sys = getElementByLocalName(entry, "sysClr");
          if (sys) {
            const lastClr = sys.getAttribute("lastClr") || sys.getAttribute("val");
            data.colorMap.set(name, toHexColor(lastClr, "#f8fafc"));
          }
        }
      }
      const collectFillNodes = (containerName) => {
        const container = doc.getElementsByTagNameNS("*", containerName)[0];
        if (!container) return [];
        const out = [];
        for (let i = 0; i < container.children.length; i++) {
          if (container.children[i].localName) out.push(container.children[i]);
        }
        return out;
      };
      data.fillStyles = collectFillNodes("fillStyleLst");
      data.bgFillStyles = collectFillNodes("bgFillStyleLst");
    } catch {
    }
    state.pptxThemeCache.set(themePath, data);
    return data;
  }
  function applyThemeData(data) {
    state.pptxThemeColorMap = data ? data.colorMap : /* @__PURE__ */ new Map();
    state.pptxThemeFonts = data ? data.fonts : { major: null, minor: null };
    state.pptxThemeFmtScheme = data ? { fillStyles: data.fillStyles, bgFillStyles: data.bgFillStyles } : { fillStyles: [], bgFillStyles: [] };
  }
  async function updatePptxThemeFromZip(zip2) {
    state.pptxThemeCache = /* @__PURE__ */ new Map();
    resetPptxThemeAliasMap();
    applyThemeData(await loadThemeData(zip2, "ppt/theme/theme1.xml"));
  }
  async function applyThemeForMasterPath(zip2, masterPath) {
    try {
      const rels = await getRelationshipEntriesForPart(zip2, masterPath);
      const themeRel = rels.find((rel) => rel.type.includes("/theme"));
      if (!themeRel) return;
      const data = await loadThemeData(zip2, themeRel.target);
      if (data) applyThemeData(data);
    } catch {
    }
  }

  // ../studio-src/src/renderer/slide-engine/core/color.ts
  function resolveThemeColor(schemeName, fallback = "#f8fafc") {
    if (!schemeName) return fallback;
    const key = String(schemeName).trim();
    const mappedKey = state.pptxThemeAliasMap.get(key) || key;
    return state.pptxThemeColorMap.get(mappedKey) || state.pptxThemeColorMap.get(key) || fallback;
  }
  function parseColorFromColorNode(colorNode, fallback = "#f8fafc", phClrHex = null) {
    if (!colorNode) return fallback;
    const srgb = getElementByLocalName(colorNode, "srgbClr");
    if (srgb) {
      return toHexColor(srgb.getAttribute("val"), fallback);
    }
    const scrgb = getElementByLocalName(colorNode, "scrgbClr");
    if (scrgb) {
      return parseScRgbColorNode(scrgb, fallback);
    }
    const sysClr = getElementByLocalName(colorNode, "sysClr");
    if (sysClr) {
      const raw = sysClr.getAttribute("lastClr") || sysClr.getAttribute("val");
      return toHexColor(raw, fallback);
    }
    const prst = getElementByLocalName(colorNode, "prstClr");
    if (prst) {
      const base = resolvePresetColorValue(prst.getAttribute("val"), fallback);
      return applyColorTransforms(base, prst);
    }
    const scheme = getElementByLocalName(colorNode, "schemeClr");
    if (scheme) {
      const val = scheme.getAttribute("val");
      const base = val === "phClr" && phClrHex ? phClrHex : resolveThemeColor(val, fallback);
      return applyColorTransforms(base, scheme);
    }
    return fallback;
  }
  function parseRunColorFromProperties(rPr) {
    if (!rPr) return null;
    const solidFill = rPr.getElementsByTagNameNS("*", "solidFill")[0];
    if (!solidFill) return null;
    return parseColorFromColorNode(solidFill, null);
  }
  function parseGradientFillCss(node, fallback = null, phClrHex = null) {
    const gradFill = node && node.localName === "gradFill" ? node : getElementByLocalName(node, "gradFill");
    if (!gradFill) return fallback;
    const gsLst = getElementByLocalName(gradFill, "gsLst");
    if (!gsLst) return fallback;
    const stops = Array.from(gsLst.getElementsByTagNameNS("*", "gs")).map((gs) => {
      const posRaw = parseInt(gs.getAttribute("pos") || "0", 10);
      const pct = Number.isFinite(posRaw) ? Math.max(0, Math.min(100, posRaw / 1e3)) : 0;
      const color = parseColorFromColorNode(gs, "#0b0f19", phClrHex);
      return { pct, color };
    }).sort((a, b) => a.pct - b.pct);
    if (stops.length === 0) return fallback;
    const normalizedStops = [...stops];
    if (normalizedStops[0].pct > 0) {
      normalizedStops.unshift({ pct: 0, color: normalizedStops[0].color });
    }
    if (normalizedStops[normalizedStops.length - 1].pct < 100) {
      normalizedStops.push({ pct: 100, color: normalizedStops[normalizedStops.length - 1].color });
    }
    const stopCss = normalizedStops.map((s) => `${s.color} ${s.pct}%`).join(", ");
    const parseFocusRect = (rectNode) => {
      const pct = (val, def = 0) => {
        const n = parseInt(val || `${def}`, 10);
        if (!Number.isFinite(n)) return def;
        return Math.max(-100, Math.min(200, n / 1e3));
      };
      const l = rectNode ? pct(rectNode.getAttribute("l"), 0) : 0;
      const t = rectNode ? pct(rectNode.getAttribute("t"), 0) : 0;
      const r = rectNode ? pct(rectNode.getAttribute("r"), 0) : 0;
      const b = rectNode ? pct(rectNode.getAttribute("b"), 0) : 0;
      const width = Math.max(1, 100 - l - r);
      const height = Math.max(1, 100 - t - b);
      const cx = l + width / 2;
      const cy = t + height / 2;
      return { cx, cy, width, height };
    };
    const lin = getElementByLocalName(gradFill, "lin");
    if (lin) {
      const angRaw = parseInt(lin.getAttribute("ang") || "10800000", 10);
      const officeDeg = Number.isFinite(angRaw) ? angRaw / 6e4 : 180;
      const cssDeg = ((officeDeg + 90) % 360 + 360) % 360;
      return `linear-gradient(${cssDeg}deg, ${stopCss})`;
    }
    const path = getElementByLocalName(gradFill, "path");
    if (path) {
      const pathType = (path.getAttribute("path") || "circle").toLowerCase();
      const fillToRect = getElementByLocalName(path, "fillToRect") || getElementByLocalName(gradFill, "tileRect");
      const focus = parseFocusRect(fillToRect);
      if (pathType === "rect") {
        const rx = Math.max(1, Math.round(Math.abs(focus.width) / 2));
        const ry = Math.max(1, Math.round(Math.abs(focus.height) / 2));
        return `radial-gradient(ellipse ${rx}% ${ry}% at ${Math.round(focus.cx)}% ${Math.round(focus.cy)}%, ${stopCss})`;
      }
      if (pathType === "shape") {
        return `radial-gradient(ellipse at ${Math.round(focus.cx)}% ${Math.round(focus.cy)}%, ${stopCss})`;
      }
      return `radial-gradient(circle at ${Math.round(focus.cx)}% ${Math.round(focus.cy)}%, ${stopCss})`;
    }
    return `linear-gradient(180deg, ${stopCss})`;
  }
  var FILL_LOCAL_NAMES = ["noFill", "solidFill", "gradFill", "blipFill", "pattFill", "grpFill"];
  function getDirectChildByLocalName(parent, names) {
    if (!parent || !parent.childNodes) return null;
    for (let i = 0; i < parent.childNodes.length; i++) {
      const c = parent.childNodes[i];
      if (c && c.nodeType === 1 && names.indexOf(c.localName) !== -1) return c;
    }
    return null;
  }
  function parseFillPaint(node, fallbackColor = "#334155") {
    const fill = getDirectChildByLocalName(node, FILL_LOCAL_NAMES);
    if (fill) {
      const kind = fill.localName;
      if (kind === "noFill") return { color: null, gradientCss: null, explicit: true };
      if (kind === "solidFill") return { color: parseColorFromColorNode(fill, fallbackColor), gradientCss: null, explicit: true };
      if (kind === "gradFill") return { color: fallbackColor, gradientCss: parseGradientFillCss(node, null), explicit: true };
      return { color: fallbackColor, gradientCss: null, explicit: true };
    }
    return { color: fallbackColor, gradientCss: null, explicit: false };
  }
  function parseShapeStyleRef(shapeNode, refLocalName) {
    if (!shapeNode) return null;
    let styleNode = null;
    for (let i = 0; i < shapeNode.childNodes.length; i++) {
      const c = shapeNode.childNodes[i];
      if (c && c.nodeType === 1 && c.localName === "style") {
        styleNode = c;
        break;
      }
    }
    if (!styleNode) return null;
    const ref = getElementByLocalName(styleNode, refLocalName);
    if (!ref) return null;
    const idx = parseInt(ref.getAttribute("idx") || "0", 10);
    return {
      idx: Number.isFinite(idx) ? idx : 0,
      color: parseColorFromColorNode(ref, null)
    };
  }
  function parseLineStyle(spPr) {
    const ln = getDirectChildByLocalName(spPr, ["ln"]);
    if (!ln) {
      return { strokeColor: null, strokeWidthPx: 0, explicit: false, needsThemeColor: false, headArrow: null, tailArrow: null, dash: null };
    }
    const widthEmu = parseInt(ln.getAttribute("w") || "0", 10);
    const strokeWidthPx = Number.isFinite(widthEmu) && widthEmu > 0 ? Math.max(1, Math.round(widthEmu / 9525)) : 1;
    const headEnd = getElementByLocalName(ln, "headEnd");
    const tailEnd = getElementByLocalName(ln, "tailEnd");
    const headArrow = headEnd ? headEnd.getAttribute("type") || null : null;
    const tailArrow = tailEnd ? tailEnd.getAttribute("type") || null : null;
    const prstDash = getElementByLocalName(ln, "prstDash");
    const dash = prstDash ? prstDash.getAttribute("val") || null : null;
    const lnFill = getDirectChildByLocalName(ln, FILL_LOCAL_NAMES);
    if (lnFill && lnFill.localName === "noFill") {
      return { strokeColor: null, strokeWidthPx: 0, explicit: true, needsThemeColor: false, headArrow, tailArrow, dash };
    }
    if (lnFill && lnFill.localName === "solidFill") {
      return { strokeColor: parseColorFromColorNode(lnFill, "#64748b"), strokeWidthPx, explicit: true, needsThemeColor: false, headArrow, tailArrow, dash };
    }
    return { strokeColor: "#64748b", strokeWidthPx, explicit: true, needsThemeColor: true, headArrow, tailArrow, dash };
  }
  function parseShapeEffects(spPr) {
    const effectLst = getElementByLocalName(spPr, "effectLst") || getElementByLocalName(spPr, "effectDag");
    if (!effectLst) {
      return { boxShadowCss: null };
    }
    const shadowEntries = [];
    const acceptedEffects = /* @__PURE__ */ new Set(["outerShdw", "innerShdw", "prstShdw", "glow", "reflection", "softEdge"]);
    const parseDirectionOffsets = (effectNode, defaultDistPx = 0, defaultDir = 0) => {
      const distPx = emuToPx(effectNode.getAttribute("dist")) || defaultDistPx;
      const dir = parseInt(effectNode.getAttribute("dir") || `${defaultDir}`, 10) / 6e4;
      const dx = Math.round(Math.cos(dir * Math.PI / 180) * distPx);
      const dy = Math.round(Math.sin(dir * Math.PI / 180) * distPx);
      return { dx, dy, distPx };
    };
    const parseShadowEntry = (effectNode) => {
      if (!effectNode || !effectNode.localName) return null;
      const name = effectNode.localName;
      if (name === "outerShdw" || name === "innerShdw") {
        const blurPx = emuToPx(effectNode.getAttribute("blurRad")) || 0;
        const { dx, dy } = parseDirectionOffsets(effectNode, 0, 0);
        const sx = parseInt(effectNode.getAttribute("sx") || "100000", 10);
        const sy = parseInt(effectNode.getAttribute("sy") || "100000", 10);
        const spread = Number.isFinite(sx) && Number.isFinite(sy) ? Math.max(0, Math.round(((sx + sy) / 2e5 - 1) * 10)) : 0;
        const colorHex = parseColorFromColorNode(effectNode, "#000000");
        const color = toRgbaColor(colorHex, parseAlphaFromColorNode(effectNode));
        return `${name === "innerShdw" ? "inset " : ""}${dx}px ${dy}px ${Math.max(0, blurPx)}px ${spread}px ${color}`;
      }
      if (name === "prstShdw") {
        const { dx, dy } = parseDirectionOffsets(effectNode, 4, 54e5);
        const colorHex = parseColorFromColorNode(effectNode, "#000000");
        const color = toRgbaColor(colorHex, parseAlphaFromColorNode(effectNode));
        return `${dx}px ${dy}px 0 ${color}`;
      }
      if (name === "glow") {
        const radius = emuToPx(effectNode.getAttribute("rad")) || 0;
        const colorHex = parseColorFromColorNode(effectNode, "#94a3b8");
        const alpha = Math.max(0.05, Math.min(0.85, parseAlphaFromColorNode(effectNode)));
        const color = toRgbaColor(colorHex, alpha);
        return `0 0 ${Math.max(1, radius)}px ${color}`;
      }
      if (name === "reflection") {
        const blurPx = emuToPx(effectNode.getAttribute("blurRad")) || 6;
        const { dx, dy } = parseDirectionOffsets(effectNode, 2, 54e5);
        const colorHex = parseColorFromColorNode(effectNode, "#000000");
        const rawAlpha = parseAlphaFromColorNode(effectNode);
        const alpha = Math.max(0.05, Math.min(0.45, rawAlpha * 0.35));
        const color = toRgbaColor(colorHex, alpha);
        return `${dx}px ${dy + Math.max(2, Math.round(blurPx / 2))}px ${Math.max(4, blurPx)}px ${color}`;
      }
      if (name === "softEdge") {
        const radius = emuToPx(effectNode.getAttribute("rad")) || 4;
        const colorHex = parseColorFromColorNode(effectNode, "#000000");
        const alpha = Math.max(0.04, Math.min(0.3, parseAlphaFromColorNode(effectNode) * 0.25));
        const color = toRgbaColor(colorHex, alpha);
        return `0 0 ${Math.max(2, radius)}px ${color}`;
      }
      return null;
    };
    const collectEffectsInOrder = (root) => {
      const out = [];
      const walk = (node) => {
        if (!node || !node.childNodes) return;
        for (let i = 0; i < node.childNodes.length; i++) {
          const child = node.childNodes[i];
          if (!child || !child.localName) continue;
          if (acceptedEffects.has(child.localName)) {
            out.push(child);
          }
          walk(child);
        }
      };
      walk(root);
      return out;
    };
    const effectNodes = collectEffectsInOrder(effectLst);
    for (let i = 0; i < effectNodes.length; i++) {
      const entry = parseShadowEntry(effectNodes[i]);
      if (entry) shadowEntries.push(entry);
    }
    return {
      boxShadowCss: shadowEntries.length > 0 ? shadowEntries.join(", ") : null
    };
  }
  function mapTileAlignToCss(algn) {
    const key = String(algn || "").toLowerCase();
    if (key === "tl") return "left top";
    if (key === "t") return "center top";
    if (key === "tr") return "right top";
    if (key === "l") return "left center";
    if (key === "r") return "right center";
    if (key === "bl") return "left bottom";
    if (key === "b") return "center bottom";
    if (key === "br") return "right bottom";
    return "center center";
  }
  function parseBlipFillFromNode(node) {
    const blipFill = getElementByLocalName(node, "blipFill");
    if (!blipFill) return null;
    const blip = getElementByLocalName(blipFill, "blip");
    const relId = getXmlAttrByLocalName(blip, "embed") || getXmlAttrByLocalName(blip, "link");
    if (!relId) return null;
    const tile = getElementByLocalName(blipFill, "tile");
    const stretch = getElementByLocalName(blipFill, "stretch");
    const srcRectNode = getElementByLocalName(blipFill, "srcRect");
    const toPct = (v, def = 100) => {
      const n = parseInt(v || `${def * 1e3}`, 10);
      if (!Number.isFinite(n)) return def;
      return Math.max(1, Math.min(400, n / 1e3));
    };
    const cropFrac = (v) => {
      const n = parseInt(v || "0", 10);
      if (!Number.isFinite(n)) return 0;
      return Math.max(0, Math.min(0.99, n / 1e5));
    };
    const srcRect = srcRectNode ? {
      l: cropFrac(srcRectNode.getAttribute("l")),
      t: cropFrac(srcRectNode.getAttribute("t")),
      r: cropFrac(srcRectNode.getAttribute("r")),
      b: cropFrac(srcRectNode.getAttribute("b"))
    } : null;
    return {
      relId,
      mode: tile ? "tile" : stretch ? "stretch" : "cover",
      tileSizeX: tile ? toPct(tile.getAttribute("sx"), 100) : 100,
      tileSizeY: tile ? toPct(tile.getAttribute("sy"), 100) : 100,
      tileAlign: tile ? mapTileAlignToCss(tile.getAttribute("algn")) : "center center",
      srcRect,
      hasSrcRect: !!srcRectNode
    };
  }

  // ../studio-src/src/renderer/slide-engine/parser/shape-style.ts
  function resolveThemeFontRef(typeface) {
    if (!typeface) return typeface;
    const t = String(typeface).trim();
    const fonts = state.pptxThemeFonts || {};
    if (t.startsWith("+mj") || t.startsWith("+major")) return fonts.major || t;
    if (t.startsWith("+mn") || t.startsWith("+minor")) return fonts.minor || t;
    return t;
  }
  function getDefaultRunStyle() {
    return {
      color: resolveThemeColor("tx1", "#f8fafc"),
      bold: false,
      italic: false,
      underline: false,
      fontFace: null,
      fontSizePt: 18
    };
  }
  function parseRunStyleFromProperties(rPr, inheritedStyle = null) {
    const base = {
      ...inheritedStyle || getDefaultRunStyle()
    };
    if (!rPr) {
      return base;
    }
    const sizeRaw = parseInt(rPr.getAttribute("sz") || "", 10);
    const latin = rPr.getElementsByTagNameNS("*", "latin")[0];
    const hasBold = rPr.getAttribute("b");
    const hasItalic = rPr.getAttribute("i");
    const underlineAttr = rPr.getAttribute("u");
    const runColor = parseRunColorFromProperties(rPr);
    const style = {
      ...base,
      color: runColor === null ? base.color : runColor,
      bold: hasBold === null ? base.bold : hasBold === "1",
      italic: hasItalic === null ? base.italic : hasItalic === "1",
      underline: underlineAttr === null ? base.underline : underlineAttr !== "none",
      fontFace: latin ? resolveThemeFontRef(latin.getAttribute("typeface")) || base.fontFace : base.fontFace,
      fontSizePt: Number.isFinite(sizeRaw) ? sizeRaw / 100 : base.fontSizePt
    };
    return style;
  }
  function getLvlNode(container, lvl) {
    if (!container) return null;
    return getElementByLocalName(container, `lvl${Math.min(9, Math.max(0, lvl) + 1)}pPr`);
  }
  function chainAttr(chain, attrName) {
    for (let i = 0; i < chain.length; i++) {
      const node = chain[i];
      if (!node) continue;
      const v = node.getAttribute(attrName);
      if (v !== null && v !== "") return v;
    }
    return null;
  }
  function chainChild(chain, localName) {
    for (let i = 0; i < chain.length; i++) {
      const node = chain[i];
      if (!node) continue;
      const c = getElementByLocalName(node, localName);
      if (c) return c;
    }
    return null;
  }
  function chainBulletNode(chain) {
    for (let i = 0; i < chain.length; i++) {
      const node = chain[i];
      if (!node) continue;
      const bu = getElementByLocalName(node, "buNone") || getElementByLocalName(node, "buChar") || getElementByLocalName(node, "buAutoNum");
      if (bu) return bu;
    }
    return null;
  }
  function getParagraphDefaultRunStyle(paragraphNode, txBody, inheritedBaseStyle = null, levelChain = null) {
    let style = {
      ...inheritedBaseStyle || getDefaultRunStyle()
    };
    const pPr = getElementByLocalName(paragraphNode, "pPr");
    const lvl = Math.max(0, parseInt(pPr && pPr.getAttribute("lvl") || "0", 10) || 0);
    if (levelChain && levelChain.length) {
      for (let i = levelChain.length - 1; i >= 0; i--) {
        const defRpr = getElementByLocalName(levelChain[i], "defRPr");
        if (defRpr) style = parseRunStyleFromProperties(defRpr, style);
      }
    }
    const lstStyle = getElementByLocalName(txBody, "lstStyle");
    const lvlPr = getLvlNode(lstStyle, lvl);
    const lvlDefRpr = getElementByLocalName(lvlPr, "defRPr");
    style = parseRunStyleFromProperties(lvlDefRpr, style);
    const pDefRpr = getElementByLocalName(pPr, "defRPr");
    style = parseRunStyleFromProperties(pDefRpr, style);
    return style;
  }
  function parseBackgroundColorFromDoc(xmlDoc) {
    if (!xmlDoc) return null;
    const bgNode = xmlDoc.getElementsByTagNameNS("*", "bg")[0];
    if (!bgNode) {
      return null;
    }
    const bgPr = getElementByLocalName(bgNode, "bgPr");
    if (bgPr) {
      const fill = parseFillPaint(bgPr, resolveThemeColor("bg1", "#0b0f19"));
      return fill.gradientCss || fill.color;
    }
    const bgRef = getElementByLocalName(bgNode, "bgRef");
    if (bgRef) {
      const schemeClr = getElementByLocalName(bgRef, "schemeClr");
      const phClr = schemeClr ? applyColorTransforms(resolveThemeColor(schemeClr.getAttribute("val"), resolveThemeColor("bg1", "#FFFFFF")), schemeClr) : null;
      const idxRaw = parseInt(bgRef.getAttribute("idx") || "0", 10);
      const lists = state.pptxThemeFmtScheme;
      let fillNode = null;
      if (Number.isFinite(idxRaw) && lists) {
        if (idxRaw >= 1001 && lists.bgFillStyles) fillNode = lists.bgFillStyles[idxRaw - 1001] || null;
        else if (idxRaw >= 1 && idxRaw <= 999 && lists.fillStyles) fillNode = lists.fillStyles[idxRaw - 1] || null;
      }
      if (fillNode) {
        if (fillNode.localName === "gradFill") {
          const css = parseGradientFillCss(fillNode, null, phClr);
          if (css) return css;
        }
        if (fillNode.localName === "solidFill") {
          return parseColorFromColorNode(fillNode, phClr || resolveThemeColor("bg1", "#FFFFFF"), phClr);
        }
      }
      if (phClr) return phClr;
    }
    return null;
  }
  function parseSlideBackgroundColor(xmlDoc, inheritedColor = null) {
    const explicit = parseBackgroundColorFromDoc(xmlDoc);
    return explicit || inheritedColor || resolveThemeColor("bg1", "#0b0f19");
  }
  function getDefRprFromStyleNode(styleNode) {
    if (!styleNode) return null;
    const lvl1 = getElementByLocalName(styleNode, "lvl1pPr");
    const lvl1Def = getElementByLocalName(lvl1, "defRPr");
    if (lvl1Def) return lvl1Def;
    return getElementByLocalName(styleNode, "defRPr");
  }
  function getTxStyleSetFromDoc(xmlDoc) {
    const empty = { title: null, body: null, other: null };
    if (!xmlDoc) return empty;
    const txStyles = xmlDoc.getElementsByTagNameNS("*", "txStyles")[0];
    if (!txStyles) return empty;
    const titleStyle = getElementByLocalName(txStyles, "titleStyle");
    const bodyStyle = getElementByLocalName(txStyles, "bodyStyle");
    const otherStyle = getElementByLocalName(txStyles, "otherStyle");
    return {
      title: getDefRprFromStyleNode(titleStyle),
      body: getDefRprFromStyleNode(bodyStyle),
      other: getDefRprFromStyleNode(otherStyle)
    };
  }
  function parseSpacingNodeToPx(node) {
    if (!node) return 0;
    const spcPts = getElementByLocalName(node, "spcPts");
    if (spcPts) {
      const val = parseInt(spcPts.getAttribute("val") || "0", 10);
      if (Number.isFinite(val)) {
        return Math.round(val / 100 * (96 / 72) * 100) / 100;
      }
    }
    const spcPct = getElementByLocalName(node, "spcPct");
    if (spcPct) {
      const val = parseInt(spcPct.getAttribute("val") || "0", 10);
      if (Number.isFinite(val)) {
        return Math.round(val / 1e5 * 28.8 * 100) / 100;
      }
    }
    return 0;
  }
  function parseLineSpacing(node) {
    if (!node) return { px: null, mult: null };
    const spcPts = getElementByLocalName(node, "spcPts");
    if (spcPts) {
      const val = parseInt(spcPts.getAttribute("val") || "0", 10);
      if (Number.isFinite(val) && val > 0) {
        return { px: Math.round(val / 100 * (96 / 72) * 100) / 100, mult: null };
      }
    }
    const spcPct = getElementByLocalName(node, "spcPct");
    if (spcPct) {
      const val = parseInt(spcPct.getAttribute("val") || "0", 10);
      if (Number.isFinite(val) && val > 0) {
        return { px: null, mult: val / 1e5 };
      }
    }
    return { px: null, mult: null };
  }
  function parseParagraphLayout(paragraphNode, txBody = null, inheritedLayout = null, levelChain = null) {
    const pPr = getElementByLocalName(paragraphNode, "pPr");
    const lvl = Math.max(0, parseInt(pPr && pPr.getAttribute("lvl") || "0", 10) || 0);
    const ownLst = txBody ? getLvlNode(getElementByLocalName(txBody, "lstStyle"), lvl) : null;
    const chain = [pPr, ownLst].concat(levelChain || []).filter(Boolean);
    const algnRaw = (chainAttr(chain, "algn") || "").toLowerCase();
    let align = inheritedLayout?.align || "left";
    if (algnRaw === "l") align = "left";
    else if (algnRaw === "ctr") align = "center";
    else if (algnRaw === "r") align = "right";
    else if (algnRaw === "just" || algnRaw === "justlow" || algnRaw === "dist" || algnRaw === "thaidist") align = "justify";
    const marLRaw = chainAttr(chain, "marL");
    const indentRaw = chainAttr(chain, "indent");
    const marL = marLRaw !== null ? emuToPx(marLRaw) : 0;
    const indent = indentRaw !== null ? emuToPx(indentRaw) : 0;
    const spcBef = parseSpacingNodeToPx(chainChild(chain, "spcBef"));
    const spcAft = parseSpacingNodeToPx(chainChild(chain, "spcAft"));
    const lnSpc = parseLineSpacing(chainChild(chain, "lnSpc"));
    const hasLnSpc = lnSpc.px != null || lnSpc.mult != null;
    const rtlAttr = chainAttr(chain, "rtl");
    const fontAlgn = (chainAttr(chain, "fontAlgn") || "").toLowerCase();
    let bullet = null;
    const buNode = chainBulletNode(chain);
    if (buNode) {
      if (buNode.localName === "buNone") {
        bullet = { type: "none" };
      } else {
        const buFontNode = chainChild(chain, "buFont");
        const buSzPctNode = chainChild(chain, "buSzPct");
        const buClrNode = chainChild(chain, "buClr");
        const szRaw = buSzPctNode ? parseInt(buSzPctNode.getAttribute("val") || "", 10) : NaN;
        const common = {
          font: buFontNode ? buFontNode.getAttribute("typeface") || null : null,
          sizePct: Number.isFinite(szRaw) ? szRaw / 1e5 : null,
          colorHex: buClrNode ? parseColorFromColorNode(buClrNode, null) : null
        };
        if (buNode.localName === "buChar") {
          bullet = { type: "char", char: buNode.getAttribute("char") || "\u2022", ...common };
        } else {
          const startRaw = parseInt(buNode.getAttribute("startAt") || "1", 10);
          bullet = {
            type: "auto",
            scheme: buNode.getAttribute("type") || "arabicPeriod",
            startAt: Number.isFinite(startRaw) ? startRaw : 1,
            ...common
          };
        }
      }
    }
    return {
      align,
      level: lvl,
      bullet,
      marginLeftPx: marL,
      textIndentPx: indent,
      marginTopPx: spcBef,
      marginBottomPx: spcAft,
      lineHeightPx: hasLnSpc ? lnSpc.px : inheritedLayout?.lineHeightPx ?? null,
      lineHeightMult: hasLnSpc ? lnSpc.mult : inheritedLayout?.lineHeightMult ?? null,
      direction: rtlAttr ? rtlAttr === "1" ? "rtl" : "ltr" : inheritedLayout?.direction || "ltr",
      textAlignLast: fontAlgn ? fontAlgn === "ctr" ? "center" : fontAlgn === "r" ? "right" : fontAlgn === "l" ? "left" : null : inheritedLayout?.textAlignLast || null
    };
  }
  var DEFAULT_INSET_LR_PX = 9.6;
  var DEFAULT_INSET_TB_PX = 4.8;
  function parseTextBodyLayout(txBody, inheritedLayout = null) {
    const bodyPr = getElementByLocalName(txBody, "bodyPr");
    if (!bodyPr) {
      return inheritedLayout || {
        paddingLeftPx: DEFAULT_INSET_LR_PX,
        paddingRightPx: DEFAULT_INSET_LR_PX,
        paddingTopPx: DEFAULT_INSET_TB_PX,
        paddingBottomPx: DEFAULT_INSET_TB_PX,
        vAlign: "top",
        wrap: "square",
        autofit: null,
        fontScalePct: null,
        lnSpcReductionPct: null
      };
    }
    const anchorAttr = bodyPr.getAttribute("anchor");
    const anchor = (anchorAttr || "t").toLowerCase();
    let vAlign = "top";
    if (anchor === "ctr") vAlign = "middle";
    else if (anchor === "b") vAlign = "bottom";
    const parseInset = (name, fallback = 0) => {
      const raw = bodyPr.getAttribute(name);
      if (raw === null || raw === "") return fallback;
      return emuToPx(raw);
    };
    let autofit = inheritedLayout?.autofit || null;
    let fontScalePct = inheritedLayout?.fontScalePct ?? null;
    let lnSpcReductionPct = inheritedLayout?.lnSpcReductionPct ?? null;
    const normAutofit = getElementByLocalName(bodyPr, "normAutofit");
    const spAutoFit = getElementByLocalName(bodyPr, "spAutoFit");
    const noAutofit = getElementByLocalName(bodyPr, "noAutofit");
    if (normAutofit) {
      autofit = "norm";
      const fs = normAutofit.getAttribute("fontScale");
      const ls = normAutofit.getAttribute("lnSpcReduction");
      fontScalePct = fs !== null && fs !== "" ? parseInt(fs, 10) / 1e3 : null;
      lnSpcReductionPct = ls !== null && ls !== "" ? parseInt(ls, 10) / 1e3 : null;
    } else if (spAutoFit) {
      autofit = "shape";
    } else if (noAutofit) {
      autofit = "none";
    }
    return {
      paddingLeftPx: parseInset("lIns", inheritedLayout?.paddingLeftPx ?? DEFAULT_INSET_LR_PX),
      paddingRightPx: parseInset("rIns", inheritedLayout?.paddingRightPx ?? DEFAULT_INSET_LR_PX),
      paddingTopPx: parseInset("tIns", inheritedLayout?.paddingTopPx ?? DEFAULT_INSET_TB_PX),
      paddingBottomPx: parseInset("bIns", inheritedLayout?.paddingBottomPx ?? DEFAULT_INSET_TB_PX),
      vAlign: anchorAttr ? vAlign : inheritedLayout?.vAlign || vAlign,
      wrap: bodyPr.getAttribute("wrap") || inheritedLayout?.wrap || "square",
      autofit,
      fontScalePct,
      lnSpcReductionPct
    };
  }

  // ../studio-src/src/renderer/slide-engine/parser/placeholders.ts
  function getPlaceholderInfoFromNvPr(nvPr) {
    const ph = getElementByLocalName(nvPr, "ph");
    if (!ph) {
      return { type: "", idx: "" };
    }
    const typeAttr = ph.getAttribute("type");
    const type = typeAttr && typeAttr.trim() ? typeAttr.toLowerCase() : "body";
    const idx = ph.getAttribute("idx") || "";
    return {
      type,
      idx: String(idx || "")
    };
  }
  function getShapePlaceholderInfo(spNode) {
    const nvSpPr = getElementByLocalName(spNode, "nvSpPr");
    const nvPr = getElementByLocalName(nvSpPr, "nvPr");
    return getPlaceholderInfoFromNvPr(nvPr);
  }
  function getPicturePlaceholderInfo(picNode) {
    const nvPicPr = getElementByLocalName(picNode, "nvPicPr");
    const nvPr = getElementByLocalName(nvPicPr, "nvPr");
    return getPlaceholderInfoFromNvPr(nvPr);
  }
  function getGraphicFramePlaceholderInfo(frameNode) {
    const nvGraphicFramePr = getElementByLocalName(frameNode, "nvGraphicFramePr");
    const nvPr = getElementByLocalName(nvGraphicFramePr, "nvPr");
    return getPlaceholderInfoFromNvPr(nvPr);
  }
  function extractPlaceholderStyleMapFromLayoutDoc(layoutDoc, styleContext) {
    const map = /* @__PURE__ */ new Map();
    if (!layoutDoc) return map;
    const baseStyleForType = (type) => {
      const t = String(type || "").toLowerCase();
      if (t === "title" || t === "ctrtitle" || t === "subtitle") {
        return styleContext?.titleRunStyle || styleContext?.defaultRunStyle || getDefaultRunStyle();
      }
      if (t === "obj" || t === "body" || t === "sldnum" || t === "dt" || t === "ftr") {
        return styleContext?.defaultRunStyle || getDefaultRunStyle();
      }
      return styleContext?.otherRunStyle || styleContext?.defaultRunStyle || getDefaultRunStyle();
    };
    const shapeNodes = layoutDoc.getElementsByTagNameNS("*", "sp");
    for (let i = 0; i < shapeNodes.length; i++) {
      const sp = shapeNodes[i];
      const info = getShapePlaceholderInfo(sp);
      const type = info.type;
      const key = `${type}:${info.idx}`;
      const fallbackKey = `${type}:`;
      if (!type || map.has(key) && map.has(fallbackKey)) continue;
      const txBody = getElementByLocalName(sp, "txBody");
      if (!txBody) continue;
      const paragraphs = txBody.getElementsByTagNameNS("*", "p");
      if (!paragraphs || paragraphs.length === 0) continue;
      const style = getParagraphDefaultRunStyle(paragraphs[0], txBody, baseStyleForType(type));
      if (!map.has(key)) map.set(key, style);
      if (!map.has(fallbackKey)) map.set(fallbackKey, style);
    }
    return map;
  }
  function extractPlaceholderGeometryMapFromDoc(doc) {
    const map = /* @__PURE__ */ new Map();
    if (!doc) return map;
    const putGeom = (info, xfrmContainer) => {
      const type = info.type;
      const key = `${type}:${info.idx}`;
      const fallbackKey = `${type}:`;
      const xfrm = getElementByLocalName(xfrmContainer, "xfrm");
      const off = getElementByLocalName(xfrm, "off");
      const ext = getElementByLocalName(xfrm, "ext");
      const x = off ? parseInt(off.getAttribute("x") || "0", 10) : null;
      const y = off ? parseInt(off.getAttribute("y") || "0", 10) : null;
      const cx = ext ? parseInt(ext.getAttribute("cx") || "0", 10) : null;
      const cy = ext ? parseInt(ext.getAttribute("cy") || "0", 10) : null;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(cx) || !Number.isFinite(cy)) {
        return;
      }
      const geom = { x, y, cx, cy };
      if (!map.has(key)) map.set(key, geom);
      if (!map.has(fallbackKey)) map.set(fallbackKey, geom);
    };
    const shapeNodes = doc.getElementsByTagNameNS("*", "sp");
    for (let i = 0; i < shapeNodes.length; i++) {
      const sp = shapeNodes[i];
      const info = getShapePlaceholderInfo(sp);
      const spPr = getElementByLocalName(sp, "spPr");
      putGeom(info, spPr || sp);
    }
    const picNodes = doc.getElementsByTagNameNS("*", "pic");
    for (let i = 0; i < picNodes.length; i++) {
      const pic = picNodes[i];
      const info = getPicturePlaceholderInfo(pic);
      const spPr = getElementByLocalName(pic, "spPr");
      putGeom(info, spPr || pic);
    }
    const frameNodes = doc.getElementsByTagNameNS("*", "graphicFrame");
    for (let i = 0; i < frameNodes.length; i++) {
      const frame = frameNodes[i];
      const info = getGraphicFramePlaceholderInfo(frame);
      putGeom(info, frame);
    }
    return map;
  }
  function extractPlaceholderParagraphLayoutMapFromDoc(doc, baseMap = null) {
    const map = /* @__PURE__ */ new Map();
    if (!doc) return map;
    const shapeNodes = doc.getElementsByTagNameNS("*", "sp");
    for (let i = 0; i < shapeNodes.length; i++) {
      const sp = shapeNodes[i];
      const info = getShapePlaceholderInfo(sp);
      const type = info.type;
      if (!type) continue;
      const key = `${type}:${info.idx}`;
      const fallbackKey = `${type}:`;
      const txBody = getElementByLocalName(sp, "txBody");
      if (!txBody) continue;
      const paragraphs = txBody.getElementsByTagNameNS("*", "p");
      if (!paragraphs || paragraphs.length === 0) continue;
      const inherited = baseMap ? baseMap.get(key) || baseMap.get(fallbackKey) || null : null;
      const parsed = parseParagraphLayout(paragraphs[0], txBody, inherited);
      if (!map.has(key)) map.set(key, parsed);
      if (!map.has(fallbackKey)) map.set(fallbackKey, parsed);
    }
    return map;
  }
  function extractPlaceholderTextBodyLayoutMapFromDoc(doc, baseMap = null) {
    const map = /* @__PURE__ */ new Map();
    if (!doc) return map;
    const shapeNodes = doc.getElementsByTagNameNS("*", "sp");
    for (let i = 0; i < shapeNodes.length; i++) {
      const sp = shapeNodes[i];
      const info = getShapePlaceholderInfo(sp);
      const type = info.type;
      if (!type) continue;
      const key = `${type}:${info.idx}`;
      const fallbackKey = `${type}:`;
      const txBody = getElementByLocalName(sp, "txBody");
      if (!txBody) continue;
      const inherited = baseMap ? baseMap.get(key) || baseMap.get(fallbackKey) || null : null;
      const parsed = parseTextBodyLayout(txBody, inherited);
      if (!map.has(key)) map.set(key, parsed);
      if (!map.has(fallbackKey)) map.set(fallbackKey, parsed);
    }
    return map;
  }
  function extractPlaceholderListStyleMapFromDoc(doc) {
    const map = /* @__PURE__ */ new Map();
    if (!doc) return map;
    const shapeNodes = doc.getElementsByTagNameNS("*", "sp");
    for (let i = 0; i < shapeNodes.length; i++) {
      const sp = shapeNodes[i];
      const info = getShapePlaceholderInfo(sp);
      if (!info.type) continue;
      const txBody = getElementByLocalName(sp, "txBody");
      const lstStyle = getElementByLocalName(txBody, "lstStyle");
      if (!lstStyle) continue;
      const key = `${info.type}:${info.idx}`;
      const fallbackKey = `${info.type}:`;
      if (!map.has(key)) map.set(key, lstStyle);
      if (!map.has(fallbackKey)) map.set(fallbackKey, lstStyle);
    }
    return map;
  }
  function getTxStyleLevelNode(masterDoc, phType, lvl) {
    if (!masterDoc) return null;
    const txStyles = masterDoc.getElementsByTagNameNS("*", "txStyles")[0];
    if (!txStyles) return null;
    const t = String(phType || "").toLowerCase();
    let styleNode;
    if (t === "title" || t === "ctrtitle") {
      styleNode = getElementByLocalName(txStyles, "titleStyle");
    } else if (t === "body" || t === "obj" || t === "subtitle") {
      styleNode = getElementByLocalName(txStyles, "bodyStyle");
    } else {
      styleNode = getElementByLocalName(txStyles, "otherStyle");
    }
    return getLvlNode(styleNode, lvl);
  }
  function getPlaceholderLevelChain(styleContext, placeholderInfo, lvl) {
    const t = String(placeholderInfo?.type || "").toLowerCase();
    const idx = String(placeholderInfo?.idx || "");
    const key = `${t}:${idx}`;
    const fallbackKey = `${t}:`;
    const chain = [];
    if (t) {
      const maps = styleContext?.placeholderLstStyleMaps;
      const layoutLst = maps?.layout ? maps.layout.get(key) || maps.layout.get(fallbackKey) : null;
      const masterLst = maps?.master ? maps.master.get(key) || maps.master.get(fallbackKey) : null;
      if (layoutLst) chain.push(getLvlNode(layoutLst, lvl));
      if (masterLst) chain.push(getLvlNode(masterLst, lvl));
      chain.push(getTxStyleLevelNode(styleContext?.masterDoc ?? null, t, lvl));
    } else {
      const defNodes = state.presentationDefaultTextStyleNodes;
      if (defNodes && defNodes[lvl]) chain.push(defNodes[lvl]);
    }
    return chain.filter(Boolean);
  }
  function getPlaceholderGeometry(styleContext, placeholderInfo) {
    const t = String(placeholderInfo?.type || "").toLowerCase();
    const idx = String(placeholderInfo?.idx || "");
    const key = `${t}:${idx}`;
    const fallbackKey = `${t}:`;
    const map = styleContext?.placeholderGeometryMap;
    if (!map) return null;
    return map.get(key) || map.get(fallbackKey) || null;
  }
  function getPlaceholderParagraphLayout(styleContext, placeholderInfo) {
    const t = String(placeholderInfo?.type || "").toLowerCase();
    const idx = String(placeholderInfo?.idx || "");
    const key = `${t}:${idx}`;
    const fallbackKey = `${t}:`;
    const map = styleContext?.placeholderParagraphLayoutMap;
    if (!map) return null;
    return map.get(key) || map.get(fallbackKey) || null;
  }
  function getPlaceholderTextBodyLayout(styleContext, placeholderInfo) {
    const t = String(placeholderInfo?.type || "").toLowerCase();
    const idx = String(placeholderInfo?.idx || "");
    const key = `${t}:${idx}`;
    const fallbackKey = `${t}:`;
    const map = styleContext?.placeholderTextBodyLayoutMap;
    if (!map) return null;
    return map.get(key) || map.get(fallbackKey) || null;
  }
  function selectBaseStyleForPlaceholder(styleContext, placeholderInfo) {
    const t = String(placeholderInfo?.type || "").toLowerCase();
    const idx = String(placeholderInfo?.idx || "");
    if (styleContext?.placeholderStyleMap) {
      const keyed = styleContext.placeholderStyleMap.get(`${t}:${idx}`);
      if (keyed) return keyed;
      const byType = styleContext.placeholderStyleMap.get(`${t}:`);
      if (byType) return byType;
    }
    if (t === "title" || t === "ctrtitle" || t === "subtitle") {
      return styleContext?.titleRunStyle || styleContext?.defaultRunStyle || getDefaultRunStyle();
    }
    if (t === "obj" || t === "body" || t === "sldnum" || t === "dt" || t === "ftr") {
      return styleContext?.defaultRunStyle || getDefaultRunStyle();
    }
    return styleContext?.otherRunStyle || styleContext?.defaultRunStyle || getDefaultRunStyle();
  }

  // ../studio-src/src/renderer/slide-engine/core/preset-geometry.ts
  var adjOf = (shape, name, defVal) => {
    const v = shape.adjustments ? shape.adjustments[name] : null;
    return v == null || !Number.isFinite(v) ? defVal : v;
  };
  var starPath = (points, w, h, f) => {
    const cx = w / 2;
    const cy = h / 2;
    const step = Math.PI / points;
    let d = "";
    for (let i = 0; i < points * 2; i++) {
      const ang = -Math.PI / 2 + i * step;
      const rMulX = i % 2 === 0 ? 1 : f;
      const rMulY = i % 2 === 0 ? 1 : f;
      const x = cx + Math.cos(ang) * cx * rMulX;
      const y = cy + Math.sin(ang) * cy * rMulY;
      d += (i === 0 ? "M" : "L") + ` ${x.toFixed(2)} ${y.toFixed(2)} `;
    }
    return d + "Z";
  };
  function presetGeometrySvgPath(shape, boardW, boardH) {
    const prst = String(shape.shapeType || "");
    const w = Math.max(1, shape.width / 100 * (boardW || 1280));
    const h = Math.max(1, shape.height / 100 * (boardH || 720));
    const ss = Math.min(w, h);
    const A = (name, def) => adjOf(shape, name, def) / 1e5;
    let d;
    switch (prst) {
      case "triangle": {
        const apex = A("adj", 5e4) * w;
        d = `M ${apex} 0 L ${w} ${h} L 0 ${h} Z`;
        break;
      }
      case "rtTriangle":
        d = `M 0 0 L 0 ${h} L ${w} ${h} Z`;
        break;
      case "diamond":
        d = `M ${w / 2} 0 L ${w} ${h / 2} L ${w / 2} ${h} L 0 ${h / 2} Z`;
        break;
      case "parallelogram": {
        const o = Math.min(w, A("adj", 25e3) * ss);
        d = `M ${o} 0 L ${w} 0 L ${w - o} ${h} L 0 ${h} Z`;
        break;
      }
      case "trapezoid": {
        const o = Math.min(w / 2, A("adj", 25e3) * ss);
        d = `M ${o} 0 L ${w - o} 0 L ${w} ${h} L 0 ${h} Z`;
        break;
      }
      case "pentagon":
        d = `M ${w / 2} 0 L ${w} ${h * 0.38} L ${w * 0.81} ${h} L ${w * 0.19} ${h} L 0 ${h * 0.38} Z`;
        break;
      case "hexagon": {
        const o = Math.min(w / 2, A("adj", 25e3) * ss);
        d = `M ${o} 0 L ${w - o} 0 L ${w} ${h / 2} L ${w - o} ${h} L ${o} ${h} L 0 ${h / 2} Z`;
        break;
      }
      case "octagon": {
        const o = Math.min(w / 2, h / 2, A("adj", 29289) * ss);
        d = `M ${o} 0 L ${w - o} 0 L ${w} ${o} L ${w} ${h - o} L ${w - o} ${h} L ${o} ${h} L 0 ${h - o} L 0 ${o} Z`;
        break;
      }
      case "chevron": {
        const o = Math.min(w, A("adj", 5e4) * ss);
        d = `M 0 0 L ${w - o} 0 L ${w} ${h / 2} L ${w - o} ${h} L 0 ${h} L ${o} ${h / 2} Z`;
        break;
      }
      case "homePlate": {
        const o = Math.min(w, A("adj", 5e4) * ss);
        d = `M 0 0 L ${w - o} 0 L ${w} ${h / 2} L ${w - o} ${h} L 0 ${h} Z`;
        break;
      }
      case "rightArrow": {
        const bodyHalf = Math.min(1, A("adj1", 5e4)) * h / 2;
        const headLen = Math.min(w, A("adj2", 5e4) * ss);
        const ty = h / 2 - bodyHalf;
        d = `M 0 ${ty} L ${w - headLen} ${ty} L ${w - headLen} 0 L ${w} ${h / 2} L ${w - headLen} ${h} L ${w - headLen} ${h - ty} L 0 ${h - ty} Z`;
        break;
      }
      case "leftArrow": {
        const bodyHalf = Math.min(1, A("adj1", 5e4)) * h / 2;
        const headLen = Math.min(w, A("adj2", 5e4) * ss);
        const ty = h / 2 - bodyHalf;
        d = `M ${w} ${ty} L ${headLen} ${ty} L ${headLen} 0 L 0 ${h / 2} L ${headLen} ${h} L ${headLen} ${h - ty} L ${w} ${h - ty} Z`;
        break;
      }
      case "upArrow": {
        const bodyHalf = Math.min(1, A("adj1", 5e4)) * w / 2;
        const headLen = Math.min(h, A("adj2", 5e4) * ss);
        const tx = w / 2 - bodyHalf;
        d = `M ${tx} ${h} L ${tx} ${headLen} L 0 ${headLen} L ${w / 2} 0 L ${w} ${headLen} L ${w - tx} ${headLen} L ${w - tx} ${h} Z`;
        break;
      }
      case "downArrow": {
        const bodyHalf = Math.min(1, A("adj1", 5e4)) * w / 2;
        const headLen = Math.min(h, A("adj2", 5e4) * ss);
        const tx = w / 2 - bodyHalf;
        d = `M ${tx} 0 L ${tx} ${h - headLen} L 0 ${h - headLen} L ${w / 2} ${h} L ${w} ${h - headLen} L ${w - tx} ${h - headLen} L ${w - tx} 0 Z`;
        break;
      }
      case "leftRightArrow": {
        const bodyHalf = Math.min(1, A("adj1", 5e4)) * h / 2;
        const headLen = Math.min(w / 2, A("adj2", 5e4) * ss);
        const ty = h / 2 - bodyHalf;
        d = `M 0 ${h / 2} L ${headLen} 0 L ${headLen} ${ty} L ${w - headLen} ${ty} L ${w - headLen} 0 L ${w} ${h / 2} L ${w - headLen} ${h} L ${w - headLen} ${h - ty} L ${headLen} ${h - ty} L ${headLen} ${h} Z`;
        break;
      }
      case "plus": {
        const o = Math.min(w / 2, h / 2, A("adj", 25e3) * ss);
        d = `M ${o} 0 L ${w - o} 0 L ${w - o} ${o} L ${w} ${o} L ${w} ${h - o} L ${w - o} ${h - o} L ${w - o} ${h} L ${o} ${h} L ${o} ${h - o} L 0 ${h - o} L 0 ${o} L ${o} ${o} Z`;
        break;
      }
      case "star4":
        d = starPath(4, w, h, 0.4);
        break;
      case "star5":
        d = starPath(5, w, h, 0.5);
        break;
      case "star6":
        d = starPath(6, w, h, 0.58);
        break;
      case "star8":
        d = starPath(8, w, h, 0.7);
        break;
      default:
        return null;
    }
    return d ? { d, w, h } : null;
  }
  var getByLocal = (parent, name) => {
    if (!parent) return null;
    const list = parent.getElementsByTagNameNS("*", name);
    return list && list.length ? list[0] : null;
  };
  function parseCustomGeometry(custGeomNode) {
    const pathLst = getByLocal(custGeomNode, "pathLst");
    if (!pathLst) return null;
    const readPt = (node) => ({
      x: parseFloat(node.getAttribute("x") || "0") || 0,
      y: parseFloat(node.getAttribute("y") || "0") || 0
    });
    const paths = [];
    const pathNodes = pathLst.getElementsByTagNameNS("*", "path");
    for (let i = 0; i < pathNodes.length; i++) {
      const pathNode = pathNodes[i];
      let w = parseFloat(pathNode.getAttribute("w") || "0") || 0;
      let h = parseFloat(pathNode.getAttribute("h") || "0") || 0;
      const fillAttr = (pathNode.getAttribute("fill") || "norm").toLowerCase();
      const strokeOk = pathNode.getAttribute("stroke") !== "0";
      const rawCmds = [];
      let cur = { x: 0, y: 0 };
      let subStart = null;
      let maxX = 1;
      let maxY = 1;
      const track = (p) => {
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      };
      for (let c = 0; c < pathNode.childNodes.length; c++) {
        const child = pathNode.childNodes[c];
        if (!child || child.nodeType !== 1) continue;
        const pts = Array.from(child.childNodes).filter((n) => n && n.nodeType === 1 && n.localName === "pt").map((n) => readPt(n));
        pts.forEach(track);
        switch (child.localName) {
          case "moveTo":
            if (pts[0]) {
              rawCmds.push(["M", pts[0].x, pts[0].y]);
              cur = pts[0];
              subStart = pts[0];
            }
            break;
          case "lnTo":
            if (pts[0]) {
              rawCmds.push(["L", pts[0].x, pts[0].y]);
              cur = pts[0];
            }
            break;
          case "cubicBezTo":
            if (pts.length >= 3) {
              rawCmds.push(["C", pts[0].x, pts[0].y, pts[1].x, pts[1].y, pts[2].x, pts[2].y]);
              cur = pts[2];
            }
            break;
          case "quadBezTo":
            if (pts.length >= 2) {
              rawCmds.push(["Q", pts[0].x, pts[0].y, pts[1].x, pts[1].y]);
              cur = pts[1];
            }
            break;
          case "arcTo": {
            const wR = parseFloat(child.getAttribute("wR") || "0") || 0;
            const hR = parseFloat(child.getAttribute("hR") || "0") || 0;
            const stAng = (parseFloat(child.getAttribute("stAng") || "0") || 0) / 6e4;
            const swAng = (parseFloat(child.getAttribute("swAng") || "0") || 0) / 6e4;
            const rad = (dg) => dg * Math.PI / 180;
            const cx = cur.x - Math.cos(rad(stAng)) * wR;
            const cy = cur.y - Math.sin(rad(stAng)) * hR;
            const end = {
              x: cx + Math.cos(rad(stAng + swAng)) * wR,
              y: cy + Math.sin(rad(stAng + swAng)) * hR
            };
            track(end);
            rawCmds.push([
              "A",
              wR,
              hR,
              Math.abs(swAng) > 180 ? 1 : 0,
              swAng > 0 ? 1 : 0,
              end.x,
              end.y
            ]);
            cur = end;
            break;
          }
          case "close":
            rawCmds.push(["Z"]);
            if (subStart) cur = subStart;
            break;
        }
      }
      if (rawCmds.length === 0) continue;
      if (w <= 0) w = maxX;
      if (h <= 0) h = maxY;
      const nx = (v) => Math.round(v / w * 1e5) / 1e5;
      const ny = (v) => Math.round(v / h * 1e5) / 1e5;
      const cmds = rawCmds.map((cmd) => {
        const op = cmd[0];
        if (op === "Z") return ["Z"];
        if (op === "A") {
          return ["A", nx(cmd[1]), ny(cmd[2]), cmd[3], cmd[4], nx(cmd[5]), ny(cmd[6])];
        }
        const out = [op];
        for (let k = 1; k < cmd.length; k += 2) {
          out.push(nx(cmd[k]), ny(cmd[k + 1]));
        }
        return out;
      });
      paths.push({ fill: fillAttr, strokeOk, cmds });
    }
    return paths.length ? { paths } : null;
  }
  function customGeometryPathD(subpath, wPx, hPx) {
    const X = (v) => Math.round(v * wPx * 100) / 100;
    const Y = (v) => Math.round(v * hPx * 100) / 100;
    return subpath.cmds.map((cmd) => {
      const op = cmd[0];
      if (op === "Z") return "Z";
      if (op === "A") {
        return `A ${X(cmd[1])} ${Y(cmd[2])} 0 ${cmd[3]} ${cmd[4]} ${X(cmd[5])} ${Y(cmd[6])}`;
      }
      const nums = [];
      for (let k = 1; k < cmd.length; k += 2) {
        nums.push(`${X(cmd[k])} ${Y(cmd[k + 1])}`);
      }
      return `${op} ${nums.join(", ")}`;
    }).join(" ");
  }

  // ../studio-src/src/renderer/slide-engine/parser/slide-parser.ts
  var CONNECTOR_PRESET = /^(line$|straightConnector|bentConnector|curvedConnector)/;
  async function parsePptxSlideXmlDoc(xmlDoc, slideNum, zip2, slideFilename, styleContext = null) {
    const slideWidthEMU = state.pptxSlideSizeEmu.cx || 12192e3;
    const slideHeightEMU = state.pptxSlideSizeEmu.cy || 6858e3;
    const slideDefaultRunStyle = styleContext?.defaultRunStyle || getDefaultRunStyle();
    const emuToPctX = (v) => (v || 0) / slideWidthEMU * 100;
    const emuToPctY = (v) => (v || 0) / slideHeightEMU * 100;
    const emuToPctW = (v) => Math.max(0, v || 0) / slideWidthEMU * 100;
    const emuToPctH = (v) => Math.max(0, v || 0) / slideHeightEMU * 100;
    const parseTransform = (node, placeholderGeom = null) => {
      const xfrm = getElementByLocalName(node, "xfrm");
      const off = getElementByLocalName(xfrm, "off");
      const ext = getElementByLocalName(xfrm, "ext");
      const x = off ? parseInt(off.getAttribute("x") || "0", 10) : 0;
      const y = off ? parseInt(off.getAttribute("y") || "0", 10) : 0;
      const cx = ext ? parseInt(ext.getAttribute("cx") || "0", 10) : 0;
      const cy = ext ? parseInt(ext.getAttribute("cy") || "0", 10) : 0;
      const hasOwnOff = !!off;
      const fx = !hasOwnOff && placeholderGeom ? placeholderGeom.x : x;
      const fy = !hasOwnOff && placeholderGeom ? placeholderGeom.y : y;
      const fcx = cx <= 0 && placeholderGeom ? placeholderGeom.cx : cx;
      const fcy = cy <= 0 && placeholderGeom ? placeholderGeom.cy : cy;
      const rotRaw = xfrm ? parseInt(xfrm.getAttribute("rot") || "0", 10) : 0;
      const flipH = !!(xfrm && xfrm.getAttribute("flipH") === "1");
      const flipV = !!(xfrm && xfrm.getAttribute("flipV") === "1");
      const applyParentGroupTransforms = (sourceNode, geom) => {
        let g = { ...geom };
        let cursor = sourceNode;
        while (cursor && cursor.parentNode) {
          const parent = cursor.parentNode;
          if (parent.localName === "grpSp") {
            const grpSpPr = getElementByLocalName(parent, "grpSpPr");
            const gxfrm = getElementByLocalName(grpSpPr, "xfrm");
            const goff = getElementByLocalName(gxfrm, "off");
            const gext = getElementByLocalName(gxfrm, "ext");
            const gchOff = getElementByLocalName(gxfrm, "chOff");
            const gchExt = getElementByLocalName(gxfrm, "chExt");
            const offX = goff ? parseInt(goff.getAttribute("x") || "0", 10) : 0;
            const offY = goff ? parseInt(goff.getAttribute("y") || "0", 10) : 0;
            const extX = gext ? parseInt(gext.getAttribute("cx") || "0", 10) : 0;
            const extY = gext ? parseInt(gext.getAttribute("cy") || "0", 10) : 0;
            const chOffX = gchOff ? parseInt(gchOff.getAttribute("x") || "0", 10) : 0;
            const chOffY = gchOff ? parseInt(gchOff.getAttribute("y") || "0", 10) : 0;
            const chExtX = gchExt ? parseInt(gchExt.getAttribute("cx") || "0", 10) : 0;
            const chExtY = gchExt ? parseInt(gchExt.getAttribute("cy") || "0", 10) : 0;
            const sx = chExtX > 0 && extX > 0 ? extX / chExtX : 1;
            const sy = chExtY > 0 && extY > 0 ? extY / chExtY : 1;
            g = {
              x: offX + Math.round((g.x - chOffX) * sx),
              y: offY + Math.round((g.y - chOffY) * sy),
              cx: Math.round(g.cx * sx),
              cy: Math.round(g.cy * sy)
            };
          }
          cursor = parent;
        }
        return g;
      };
      const mapped = applyParentGroupTransforms(node, { x: fx, y: fy, cx: fcx, cy: fcy });
      return {
        left: emuToPctX(mapped.x),
        top: emuToPctY(mapped.y),
        width: emuToPctW(mapped.cx),
        height: emuToPctH(mapped.cy),
        rotationDeg: Number.isFinite(rotRaw) ? rotRaw / 6e4 : 0,
        flipH,
        flipV
      };
    };
    const parseAdjustments = (geomNode) => {
      const avLst = getElementByLocalName(geomNode, "avLst");
      if (!avLst) return null;
      const out = {};
      const gds = avLst.getElementsByTagNameNS("*", "gd");
      for (let i = 0; i < gds.length; i++) {
        const name = gds[i].getAttribute("name");
        const fmla = gds[i].getAttribute("fmla") || "";
        const m = fmla.match(/^val\s+(-?\d+)$/);
        if (name && m) out[name] = parseInt(m[1], 10);
      }
      return Object.keys(out).length ? out : null;
    };
    const computeShapeVisual = (shapeNode, spPr) => {
      const paint = parseFillPaint(spPr, null);
      const lineStyle = parseLineStyle(spPr);
      const effectStyle = parseShapeEffects(spPr);
      let fillColor = null;
      let fillGradientCss = null;
      if (paint.explicit) {
        fillColor = paint.color;
        fillGradientCss = paint.gradientCss;
      } else {
        const fillRef = parseShapeStyleRef(shapeNode, "fillRef");
        if (fillRef && fillRef.idx > 0 && fillRef.color) fillColor = fillRef.color;
      }
      let strokeColor = lineStyle.strokeColor;
      let strokeWidthPx = lineStyle.strokeWidthPx;
      if (!lineStyle.explicit) {
        const lnRef = parseShapeStyleRef(shapeNode, "lnRef");
        if (lnRef && lnRef.idx > 0 && lnRef.color) {
          strokeColor = lnRef.color;
          strokeWidthPx = 1;
        }
      } else if (lineStyle.needsThemeColor) {
        const lnRef = parseShapeStyleRef(shapeNode, "lnRef");
        if (lnRef && lnRef.color) strokeColor = lnRef.color;
      }
      return {
        fillColor,
        fillGradientCss,
        strokeColor,
        strokeWidthPx,
        boxShadowCss: effectStyle.boxShadowCss,
        headArrow: lineStyle.headArrow,
        tailArrow: lineStyle.tailArrow,
        strokeDash: lineStyle.dash
      };
    };
    const parseTextParagraphs = (txBody, placeholderInfo, isSlideSource, baseStyleOverride = null) => {
      const inheritedParagraphLayout = isSlideSource ? getPlaceholderParagraphLayout(styleContext, placeholderInfo) : null;
      const shapeBaseStyle = baseStyleOverride || (isSlideSource ? selectBaseStyleForPlaceholder(styleContext, placeholderInfo) : null);
      const textRuns = [];
      let hasRealRun = false;
      const paragraphs = txBody.getElementsByTagNameNS("*", "p");
      for (let p = 0; p < paragraphs.length; p++) {
        const pRuns = [];
        const pPrNode = getElementByLocalName(paragraphs[p], "pPr");
        const lvl = Math.max(0, parseInt(pPrNode && pPrNode.getAttribute("lvl") || "0", 10) || 0);
        const levelChain = isSlideSource ? getPlaceholderLevelChain(styleContext, placeholderInfo, lvl) : [];
        const paragraphLayout = parseParagraphLayout(paragraphs[p], txBody, inheritedParagraphLayout, levelChain);
        const paragraphDefaultStyle = getParagraphDefaultRunStyle(paragraphs[p], txBody, shapeBaseStyle || slideDefaultRunStyle, levelChain);
        for (let n = 0; n < paragraphs[p].childNodes.length; n++) {
          const node = paragraphs[p].childNodes[n];
          if (!node || !node.localName) continue;
          const local = node.localName;
          if (local === "r" || local === "fld") {
            const textNode = getElementByLocalName(node, "t");
            if (!textNode) continue;
            const rPr = getElementByLocalName(node, "rPr");
            const style = parseRunStyleFromProperties(rPr, paragraphDefaultStyle);
            pRuns.push({
              nodeRef: textNode,
              text: textNode.textContent || "",
              color: style.color,
              bold: style.bold,
              italic: style.italic,
              underline: style.underline,
              fontFace: style.fontFace,
              fontSize: style.fontSizePt,
              align: paragraphLayout.align,
              paragraphStyle: paragraphLayout
            });
          } else if (local === "br") {
            pRuns.push({
              nodeRef: null,
              text: "\n",
              color: paragraphDefaultStyle.color,
              align: paragraphLayout.align,
              paragraphStyle: paragraphLayout
            });
          }
        }
        if (pRuns.length > 0) {
          hasRealRun = true;
        } else {
          pRuns.push({
            nodeRef: null,
            text: "\u200B",
            color: paragraphDefaultStyle.color,
            fontFace: paragraphDefaultStyle.fontFace,
            fontSize: paragraphDefaultStyle.fontSizePt,
            align: paragraphLayout.align,
            paragraphStyle: paragraphLayout
          });
        }
        textRuns.push(pRuns);
      }
      return { textRuns, hasRealRun };
    };
    let groupSeq = 0;
    const provenance = (node, opts) => {
      if (opts.source !== "slide") return { editable: false, srcNode: null, groupNode: null, groupId: null };
      const g = opts.groupNode || null;
      if (g && !g.__bspGroupId) g.__bspGroupId = `grp_${slideNum}_${++groupSeq}`;
      return { editable: true, srcNode: node, groupNode: g, groupId: g ? g.__bspGroupId : null };
    };
    const handleSp = async (sp, opts) => {
      const isSlideSource = opts.source === "slide";
      const placeholderInfo = getShapePlaceholderInfo(sp);
      if (!isSlideSource && placeholderInfo && placeholderInfo.type) return;
      const spPr = getElementByLocalName(sp, "spPr");
      const txBody = getElementByLocalName(sp, "txBody");
      const geom = getElementByLocalName(spPr, "prstGeom");
      const custGeomNode = geom ? null : getElementByLocalName(spPr, "custGeom");
      const prst = geom ? geom.getAttribute("prst") || "rect" : custGeomNode ? "custom" : "rect";
      const customGeometry = custGeomNode ? parseCustomGeometry(custGeomNode) : null;
      const blipFillInfo = parseBlipFillFromNode(spPr);
      const placeholderGeom = isSlideSource ? getPlaceholderGeometry(styleContext, placeholderInfo) : null;
      const inheritedTextBodyLayout = isSlideSource ? getPlaceholderTextBodyLayout(styleContext, placeholderInfo) : null;
      const transform = parseTransform(spPr || sp, placeholderGeom);
      const visual = computeShapeVisual(sp, spPr);
      const adjustments = geom ? parseAdjustments(geom) : null;
      const isConnectorPrst = CONNECTOR_PRESET.test(prst);
      if (!isConnectorPrst && (transform.width <= 0 || transform.height <= 0)) return;
      const { textRuns, hasRealRun } = txBody ? parseTextParagraphs(txBody, placeholderInfo, isSlideSource) : { textRuns: [], hasRealRun: false };
      const imageSrc = blipFillInfo ? await readImageDataUrlFromPartRelationship(zip2, opts.partPath, blipFillInfo.relId) : null;
      const nvCNvPr = sp.getElementsByTagNameNS("*", "cNvPr")[0];
      const base = {
        ...provenance(sp, opts),
        name: nvCNvPr ? nvCNvPr.getAttribute("name") || "" : "",
        // Kept on the record (not just used during style resolution) so
        // deck import can tell a title placeholder from body copy and
        // build a real title/body pair — see io/deck-import.ts.
        placeholder: placeholderInfo && placeholderInfo.type ? { type: String(placeholderInfo.type), idx: String(placeholderInfo.idx || "") } : null,
        left: transform.left,
        top: transform.top,
        width: transform.width,
        height: transform.height,
        rotationDeg: transform.rotationDeg,
        flipH: transform.flipH,
        flipV: transform.flipV,
        shapeType: prst,
        adjustments,
        customGeometry,
        fillColor: visual.fillColor,
        fillGradientCss: visual.fillGradientCss,
        strokeColor: visual.strokeColor,
        strokeWidthPx: visual.strokeWidthPx,
        boxShadowCss: visual.boxShadowCss
      };
      if (hasRealRun) {
        opts.out.push({
          id: `shape_${slideNum}_${opts.tag}${opts.nextId()}`,
          kind: "text",
          ...base,
          imageFillSrc: imageSrc,
          imageFillMode: blipFillInfo ? blipFillInfo.mode : null,
          textBoxLayout: parseTextBodyLayout(txBody, inheritedTextBodyLayout),
          paragraphs: textRuns
        });
        return;
      }
      if (isConnectorPrst) {
        if (!visual.strokeColor) return;
        opts.out.push({
          id: `shape_${slideNum}_${opts.tag}cxn${opts.nextId()}`,
          kind: "connector",
          ...base,
          headArrow: visual.headArrow,
          tailArrow: visual.tailArrow,
          strokeDash: visual.strokeDash,
          paragraphs: []
        });
        return;
      }
      if (imageSrc) {
        opts.out.push({
          id: `shape_${slideNum}_${opts.tag}imgfill${opts.nextId()}`,
          kind: "imagefill",
          ...base,
          src: imageSrc,
          fillMode: blipFillInfo.mode,
          tileSizeX: blipFillInfo.tileSizeX,
          tileSizeY: blipFillInfo.tileSizeY,
          tileAlign: blipFillInfo.tileAlign,
          srcRect: blipFillInfo.srcRect,
          paragraphs: []
        });
        return;
      }
      if (!isSlideSource && !visual.fillColor && !visual.fillGradientCss && !visual.strokeColor) return;
      opts.out.push({
        id: `shape_${slideNum}_${opts.tag}geom${opts.nextId()}`,
        kind: "shape",
        ...base,
        paragraphs: []
      });
    };
    const handleCxnSp = (cxn, opts) => {
      const spPr = getElementByLocalName(cxn, "spPr");
      const geom = getElementByLocalName(spPr, "prstGeom");
      const prst = geom ? geom.getAttribute("prst") || "line" : "line";
      const transform = parseTransform(spPr || cxn, null);
      const visual = computeShapeVisual(cxn, spPr);
      if (!visual.strokeColor) return;
      opts.out.push({
        id: `shape_${slideNum}_${opts.tag}cxn${opts.nextId()}`,
        kind: "connector",
        ...provenance(cxn, opts),
        left: transform.left,
        top: transform.top,
        width: transform.width,
        height: transform.height,
        rotationDeg: transform.rotationDeg,
        flipH: transform.flipH,
        flipV: transform.flipV,
        shapeType: prst,
        strokeColor: visual.strokeColor,
        strokeWidthPx: visual.strokeWidthPx,
        boxShadowCss: visual.boxShadowCss,
        headArrow: visual.headArrow,
        tailArrow: visual.tailArrow,
        strokeDash: visual.strokeDash,
        paragraphs: []
      });
    };
    const handlePic = async (pic, opts) => {
      const isSlideSource = opts.source === "slide";
      const placeholderInfo = getPicturePlaceholderInfo(pic);
      if (!isSlideSource && placeholderInfo && placeholderInfo.type) return;
      const spPr = getElementByLocalName(pic, "spPr");
      const placeholderGeom = isSlideSource ? getPlaceholderGeometry(styleContext, placeholderInfo) : null;
      const transform = parseTransform(spPr || pic, placeholderGeom);
      if (transform.width <= 0 || transform.height <= 0) return;
      const blipFillInfo = parseBlipFillFromNode(pic);
      const blip = getElementByLocalName(pic, "blip");
      const relId = getXmlAttrByLocalName(blip, "embed") || getXmlAttrByLocalName(blip, "link");
      const imageSrc = await readImageDataUrlFromPartRelationship(zip2, opts.partPath, relId);
      if (!imageSrc && !isSlideSource) return;
      const geom = getElementByLocalName(spPr, "prstGeom");
      const visual = computeShapeVisual(pic, spPr);
      opts.out.push({
        id: `shape_${slideNum}_${opts.tag}img${opts.nextId()}`,
        kind: "image",
        ...provenance(pic, opts),
        left: transform.left,
        top: transform.top,
        width: transform.width,
        height: transform.height,
        rotationDeg: transform.rotationDeg,
        flipH: transform.flipH,
        flipV: transform.flipV,
        shapeType: geom ? geom.getAttribute("prst") || "rect" : "rect",
        src: imageSrc,
        srcRect: blipFillInfo ? blipFillInfo.srcRect : null,
        strokeColor: visual.strokeColor,
        strokeWidthPx: visual.strokeWidthPx,
        boxShadowCss: visual.boxShadowCss,
        paragraphs: []
      });
    };
    const handleGraphicFrame = async (frame, opts) => {
      const isSlideSource = opts.source === "slide";
      const placeholderInfo = getGraphicFramePlaceholderInfo(frame);
      if (!isSlideSource && placeholderInfo && placeholderInfo.type) return;
      const placeholderGeom = isSlideSource ? getPlaceholderGeometry(styleContext, placeholderInfo) : null;
      const transform = parseTransform(frame, placeholderGeom);
      if (transform.width <= 0 || transform.height <= 0) return;
      const tbl = getElementByLocalName(frame, "tbl");
      if (tbl) {
        const tblGrid = getElementByLocalName(tbl, "tblGrid");
        const colWidths = tblGrid ? Array.from(tblGrid.getElementsByTagNameNS("*", "gridCol")).map((g) => Math.max(1, parseInt(g.getAttribute("w") || "0", 10) || 1)) : [];
        const tableBaseStyle = {
          ...getDefaultRunStyle(),
          color: resolveThemeColor("tx1", "#000000"),
          fontSizePt: 18
        };
        const parseCellBorder = (tcPr, name) => {
          const ln = getElementByLocalName(tcPr, name);
          if (!ln) return null;
          const paint = parseFillPaint(ln, null);
          if (!paint.explicit || !paint.color) return null;
          const wEmu = parseInt(ln.getAttribute("w") || "12700", 10);
          return {
            color: paint.color,
            widthPx: Math.max(1, Math.round((Number.isFinite(wEmu) ? wEmu : 12700) / 9525))
          };
        };
        const rowNodes = Array.from(tbl.getElementsByTagNameNS("*", "tr"));
        const rows = rowNodes.map((row) => {
          const heightEmu = Math.max(1, parseInt(row.getAttribute("h") || "0", 10) || 1);
          const cells = Array.from(row.getElementsByTagNameNS("*", "tc")).map((cell) => {
            const tcPr = getElementByLocalName(cell, "tcPr");
            const cellTxBody = getElementByLocalName(cell, "txBody");
            const parsedText = cellTxBody ? parseTextParagraphs(cellTxBody, { type: "", idx: "" }, false, tableBaseStyle) : { textRuns: [] };
            const fillPaint = tcPr ? parseFillPaint(tcPr, null) : { color: null, explicit: false };
            const anchor = tcPr ? tcPr.getAttribute("anchor") || "t" : "t";
            const inset = (name, defEmu) => {
              const raw = tcPr ? tcPr.getAttribute(name) : null;
              const v = parseInt(raw || `${defEmu}`, 10);
              return Math.round((Number.isFinite(v) ? v : defEmu) / 9525 * 100) / 100;
            };
            return {
              paragraphs: parsedText.textRuns,
              fillColor: fillPaint.explicit ? fillPaint.color : null,
              gridSpan: Math.max(1, parseInt(cell.getAttribute("gridSpan") || "1", 10) || 1),
              rowSpan: Math.max(1, parseInt(cell.getAttribute("rowSpan") || "1", 10) || 1),
              hMerge: cell.getAttribute("hMerge") === "1",
              vMerge: cell.getAttribute("vMerge") === "1",
              anchor,
              insets: {
                l: inset("marL", 91440),
                r: inset("marR", 91440),
                t: inset("marT", 45720),
                b: inset("marB", 45720)
              },
              borders: tcPr ? {
                l: parseCellBorder(tcPr, "lnL"),
                r: parseCellBorder(tcPr, "lnR"),
                t: parseCellBorder(tcPr, "lnT"),
                b: parseCellBorder(tcPr, "lnB")
              } : { l: null, r: null, t: null, b: null }
            };
          });
          return { heightEmu, cells };
        }).filter((row) => row.cells.length > 0);
        if (rows.length > 0) {
          opts.out.push({
            id: `shape_${slideNum}_${opts.tag}tbl${opts.nextId()}`,
            kind: "table",
            ...provenance(frame, opts),
            left: transform.left,
            top: transform.top,
            width: transform.width,
            height: transform.height,
            colWidths,
            hasTableStyle: !!getElementByLocalName(tbl, "tableStyleId"),
            rows,
            paragraphs: []
          });
        }
        return;
      }
      if (!isSlideSource) return;
      const chart = getElementByLocalName(frame, "chart");
      const chartRelId = getXmlAttrByLocalName(chart, "id");
      if (chartRelId) {
        const chartTexts = await readChartTextFromRelationship(zip2, opts.partPath, chartRelId);
        if (chartTexts.length > 0) {
          opts.out.push({
            id: `shape_${slideNum}_${opts.tag}chart${opts.nextId()}`,
            kind: "text",
            ...provenance(frame, opts),
            left: transform.left,
            top: transform.top,
            width: transform.width,
            height: transform.height,
            paragraphs: chartTexts.map((text) => [{
              nodeRef: null,
              text,
              color: resolveThemeColor("tx1", "#f8fafc"),
              align: "left",
              bold: false,
              italic: false,
              underline: false,
              fontFace: null,
              fontSize: 14
            }])
          });
        }
      }
    };
    const walkShapeTree = async (parentNode, opts) => {
      if (!parentNode) return;
      for (let i = 0; i < parentNode.childNodes.length; i++) {
        const child = parentNode.childNodes[i];
        if (!child || child.nodeType !== 1) continue;
        const local = child.localName;
        if (local === "sp") await handleSp(child, opts);
        else if (local === "pic") await handlePic(child, opts);
        else if (local === "graphicFrame") await handleGraphicFrame(child, opts);
        else if (local === "cxnSp") handleCxnSp(child, opts);
        else if (local === "grpSp") await walkShapeTree(child, opts.groupNode ? opts : { ...opts, groupNode: child });
      }
    };
    const makeOpts = (source, partPath, tag, out) => {
      let counter = 0;
      return { source, partPath, tag, out, nextId: () => counter++ };
    };
    const getSpTree = (doc) => {
      const cSld = doc ? doc.getElementsByTagNameNS("*", "cSld")[0] : null;
      return cSld ? getElementByLocalName(cSld, "spTree") : null;
    };
    const masterShapes = [];
    if (styleContext?.masterDoc && styleContext?.layoutShowMasterSp !== false) {
      await walkShapeTree(getSpTree(styleContext.masterDoc), makeOpts("master", styleContext.masterPath, "master_", masterShapes));
    }
    const layoutShapes = [];
    if (styleContext?.layoutDoc) {
      await walkShapeTree(getSpTree(styleContext.layoutDoc), makeOpts("layout", styleContext.layoutPath, "layout_", layoutShapes));
    }
    const slideShapes = [];
    await walkShapeTree(getSpTree(xmlDoc), makeOpts("slide", slideFilename, "", slideShapes));
    const shapes = [...masterShapes, ...layoutShapes, ...slideShapes];
    if (shapes.filter((s) => s.kind === "text" || s.kind === "table").length === 0) {
      const textNodes = Array.from(xmlDoc.getElementsByTagNameNS("*", "t")).filter((node) => node && typeof node.textContent === "string" && node.textContent.trim().length > 0);
      if (textNodes.length > 0) {
        const fallbackParagraphs = textNodes.slice(0, 240).map((node) => [{
          nodeRef: node,
          text: node.textContent,
          color: resolveThemeColor("tx1", "#f8fafc"),
          align: "left"
        }]);
        shapes.push({
          id: `shape_${slideNum}_fallback`,
          kind: "text",
          left: 6,
          top: 8,
          width: 88,
          height: 82,
          paragraphs: fallbackParagraphs
        });
      }
    }
    return shapes;
  }

  // ../studio-src/src/renderer/slide-engine/parser/presentation.ts
  async function resolveSlideStyleContext(zip2, slideFilename, slideXmlDoc) {
    const context = {
      backgroundColor: parseSlideBackgroundColor(slideXmlDoc),
      defaultRunStyle: getDefaultRunStyle(),
      titleRunStyle: getDefaultRunStyle(),
      otherRunStyle: getDefaultRunStyle(),
      placeholderStyleMap: /* @__PURE__ */ new Map(),
      placeholderGeometryMap: /* @__PURE__ */ new Map(),
      placeholderParagraphLayoutMap: /* @__PURE__ */ new Map(),
      placeholderTextBodyLayoutMap: /* @__PURE__ */ new Map(),
      placeholderLstStyleMaps: { layout: /* @__PURE__ */ new Map(), master: /* @__PURE__ */ new Map() },
      layoutDoc: null,
      layoutPath: null,
      masterDoc: null,
      masterPath: null,
      layoutShowMasterSp: true
    };
    const slideRels = await getRelationshipEntriesForPart(zip2, slideFilename);
    const layoutRel = slideRels.find((rel) => rel.type.includes("/slideLayout"));
    if (!layoutRel) {
      return context;
    }
    const layoutRels = await getRelationshipEntriesForPart(zip2, layoutRel.target);
    const masterRel = layoutRels.find((rel) => rel.type.includes("/slideMaster"));
    if (masterRel) {
      const masterDoc = await loadXmlDocFromZip(zip2, masterRel.target);
      context.masterDoc = masterDoc;
      context.masterPath = masterRel.target;
      resetPptxThemeAliasMap();
      await applyThemeForMasterPath(zip2, masterRel.target);
      updatePptxThemeAliasMapFromDoc(masterDoc);
      context.backgroundColor = parseSlideBackgroundColor(masterDoc, context.backgroundColor);
      const masterSet = getTxStyleSetFromDoc(masterDoc);
      context.defaultRunStyle = parseRunStyleFromProperties(masterSet.body, context.defaultRunStyle);
      context.titleRunStyle = parseRunStyleFromProperties(masterSet.title, context.defaultRunStyle);
      context.otherRunStyle = parseRunStyleFromProperties(masterSet.other, context.defaultRunStyle);
      context.placeholderGeometryMap = extractPlaceholderGeometryMapFromDoc(masterDoc);
      context.placeholderLstStyleMaps.master = extractPlaceholderListStyleMapFromDoc(masterDoc);
      const masterParagraphMap = extractPlaceholderParagraphLayoutMapFromDoc(masterDoc);
      masterParagraphMap.forEach((value, key) => {
        context.placeholderParagraphLayoutMap.set(key, value);
      });
      const masterTextBodyMap = extractPlaceholderTextBodyLayoutMapFromDoc(masterDoc);
      masterTextBodyMap.forEach((value, key) => {
        context.placeholderTextBodyLayoutMap.set(key, value);
      });
    }
    const layoutDoc = await loadXmlDocFromZip(zip2, layoutRel.target);
    context.layoutDoc = layoutDoc;
    context.layoutPath = layoutRel.target;
    const layoutRoot = layoutDoc ? layoutDoc.getElementsByTagNameNS("*", "sldLayout")[0] : null;
    const showMasterSpAttr = layoutRoot ? layoutRoot.getAttribute("showMasterSp") : null;
    context.layoutShowMasterSp = showMasterSpAttr === null ? true : showMasterSpAttr !== "0";
    context.backgroundColor = parseSlideBackgroundColor(layoutDoc, context.backgroundColor);
    const layoutSet = getTxStyleSetFromDoc(layoutDoc);
    context.defaultRunStyle = parseRunStyleFromProperties(layoutSet.body, context.defaultRunStyle);
    context.titleRunStyle = parseRunStyleFromProperties(layoutSet.title, context.titleRunStyle);
    context.otherRunStyle = parseRunStyleFromProperties(layoutSet.other, context.otherRunStyle);
    context.placeholderStyleMap = extractPlaceholderStyleMapFromLayoutDoc(layoutDoc, context);
    context.placeholderLstStyleMaps.layout = extractPlaceholderListStyleMapFromDoc(layoutDoc);
    const layoutGeomMap = extractPlaceholderGeometryMapFromDoc(layoutDoc);
    layoutGeomMap.forEach((value, key) => {
      context.placeholderGeometryMap.set(key, value);
    });
    const layoutParagraphMap = extractPlaceholderParagraphLayoutMapFromDoc(layoutDoc, context.placeholderParagraphLayoutMap);
    layoutParagraphMap.forEach((value, key) => {
      context.placeholderParagraphLayoutMap.set(key, value);
    });
    const layoutTextBodyMap = extractPlaceholderTextBodyLayoutMapFromDoc(layoutDoc, context.placeholderTextBodyLayoutMap);
    layoutTextBodyMap.forEach((value, key) => {
      context.placeholderTextBodyLayoutMap.set(key, value);
    });
    context.backgroundColor = parseSlideBackgroundColor(slideXmlDoc, context.backgroundColor);
    return context;
  }
  async function parseModifierSlide(zip2, filename, slideId) {
    const slideFile = zip2.file(filename);
    if (!slideFile) {
      throw new Error(`Slide XML missing inside package: ${filename}`);
    }
    const xmlText = await slideFile.async("text");
    const xmlDoc = new DOMParser().parseFromString(xmlText, "application/xml");
    if (xmlDoc.getElementsByTagName("parsererror").length > 0) {
      throw new Error(`Slide XML parse failed: ${filename}`);
    }
    const styleContext = await resolveSlideStyleContext(zip2, filename, xmlDoc);
    return {
      id: slideId,
      kind: "pptx",
      filename,
      backgroundColor: styleContext.backgroundColor,
      shapes: await parsePptxSlideXmlDoc(xmlDoc, slideId, zip2, filename, styleContext),
      xmlDoc,
      parsed: true
    };
  }

  // ../studio-src/src/renderer/slide-engine/render/fonts.ts
  var SYSTEM_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
  var SERIF = /* @__PURE__ */ new Set(["Georgia", "Times New Roman", "Garamond", "Merriweather", "Playfair Display", "Crimson Pro", "Cambria", "Book Antiqua", "Palatino Linotype"]);
  var MONO = /* @__PURE__ */ new Set(["Courier New", "Courier Prime", "DM Mono", "Consolas", "Monaco"]);
  var SCRIPT = /* @__PURE__ */ new Set(["Dancing Script", "Pacifico", "Lobster"]);
  var METRIC_FALLBACKS = /* @__PURE__ */ new Map([
    ["calibri", ["Carlito"]],
    ["calibri light", ["Carlito"]],
    ["cambria", ["Caladea"]],
    ["arial", ["Liberation Sans", "Helvetica"]],
    ["times new roman", ["Liberation Serif"]],
    ["courier new", ["Liberation Mono"]]
  ]);
  function fontFamilyFor(name) {
    const n = String(name || "").trim();
    if (!n || n === "System Default") return SYSTEM_STACK;
    let generic = "sans-serif";
    if (MONO.has(n)) generic = "monospace";
    else if (SERIF.has(n)) generic = "serif";
    else if (SCRIPT.has(n)) generic = "cursive";
    const quote = (f) => /\s/.test(f) ? `'${f}'` : f;
    const stack = [quote(n)];
    (METRIC_FALLBACKS.get(n.toLowerCase()) || []).forEach((f) => stack.push(quote(f)));
    stack.push(generic);
    return stack.join(", ");
  }

  // ../studio-src/src/renderer/slide-engine/render/slide-render-model.ts
  var IMAGE_PLACEHOLDER = "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='400'%3E%3Crect width='600' height='400' fill='%23e9e9ee'/%3E%3Cpath d='M240 250l45-55 35 42 28-32 52 65z' fill='%23b9b9c2'/%3E%3Ccircle cx='250' cy='165' r='20' fill='%23b9b9c2'/%3E%3C/svg%3E";
  var BOARD_W = 1280;
  function boardHeight(emu) {
    if (emu && emu.cx > 0 && emu.cy > 0) {
      return Math.round(BOARD_W * (emu.cy / emu.cx));
    }
    return 720;
  }
  function paragraphStyleToCss(paragraphStyle) {
    const out = {};
    if (!paragraphStyle) return out;
    if (paragraphStyle.align) out.textAlign = paragraphStyle.align;
    if (paragraphStyle.textAlignLast) out.textAlignLast = paragraphStyle.textAlignLast;
    if (paragraphStyle.direction) {
      out.direction = paragraphStyle.direction;
      out.unicodeBidi = "plaintext";
    }
    if (Number.isFinite(paragraphStyle.marginLeftPx) && paragraphStyle.marginLeftPx !== 0) {
      out.marginLeft = `${paragraphStyle.marginLeftPx}px`;
    }
    if (Number.isFinite(paragraphStyle.textIndentPx) && paragraphStyle.textIndentPx !== 0) {
      out.textIndent = `${paragraphStyle.textIndentPx}px`;
    }
    if (Number.isFinite(paragraphStyle.marginTopPx) && paragraphStyle.marginTopPx > 0) {
      out.marginTop = `${paragraphStyle.marginTopPx}px`;
    }
    if (Number.isFinite(paragraphStyle.marginBottomPx) && paragraphStyle.marginBottomPx > 0) {
      out.marginBottom = `${paragraphStyle.marginBottomPx}px`;
    }
    if (Number.isFinite(paragraphStyle.lineHeightPx) && paragraphStyle.lineHeightPx > 0) {
      out.lineHeight = `${paragraphStyle.lineHeightPx}px`;
    } else if (Number.isFinite(paragraphStyle.lineHeightMult) && paragraphStyle.lineHeightMult > 0) {
      out.lineHeight = String(Math.round(paragraphStyle.lineHeightMult * 1.2 * 1e3) / 1e3);
    }
    return out;
  }
  var SYMBOL_BULLET_MAP = {
    l: "\u25CF",
    n: "\u25A0",
    s: "\u25AA",
    t: "\u25C6",
    u: "\u25C6",
    v: "\u2756",
    q: "\u2751",
    w: "\u25C6",
    "\xD8": "\u27A2",
    "\xFC": "\u2713",
    "\xA7": "\u25A0",
    "\xB7": "\u2022",
    o: "\u25CB",
    "\uF0B7": "\u2022",
    "\uF06C": "\u25CF",
    "\uF06E": "\u25A0",
    "\uF075": "\u25C6",
    "\uF071": "\u2751",
    "\uF0D8": "\u27A2",
    "\uF0FC": "\u2713",
    "\uF0A7": "\u25AA",
    "\uF0A8": "\u25A1"
  };
  var toAlpha = (n) => {
    let s = "";
    let v = Math.max(1, n);
    while (v > 0) {
      v -= 1;
      s = String.fromCharCode(65 + v % 26) + s;
      v = Math.floor(v / 26);
    }
    return s;
  };
  var ROMAN = [[1e3, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  var toRoman = (n) => {
    let s = "";
    let v = Math.max(1, n);
    for (const [val, sym] of ROMAN) {
      while (v >= val) {
        s += sym;
        v -= val;
      }
    }
    return s;
  };
  function formatAutoNum(n, scheme) {
    const s = String(scheme || "");
    let body;
    if (s.startsWith("alphaLc")) body = toAlpha(n).toLowerCase();
    else if (s.startsWith("alphaUc")) body = toAlpha(n);
    else if (s.startsWith("romanLc")) body = toRoman(n).toLowerCase();
    else if (s.startsWith("romanUc")) body = toRoman(n);
    else body = String(n);
    if (s.endsWith("ParenBoth")) return `(${body})`;
    if (s.endsWith("ParenR")) return `${body})`;
    if (s.endsWith("Plain")) return body;
    return `${body}.`;
  }
  function paragraphBullet(pRuns, paragraphStyle, counters) {
    const b = paragraphStyle && paragraphStyle.bullet;
    if (!b || b.type === "none") return null;
    const contentRun = pRuns.find((r) => r && r.text && r.text !== "\n" && r.text !== "\u200B");
    if (!contentRun) return null;
    const lvl = paragraphStyle.level || 0;
    Object.keys(counters).forEach((k) => {
      if (Number(k) > lvl) delete counters[Number(k)];
    });
    let glyph = "\u2022";
    if (b.type === "char") {
      glyph = b.char || "\u2022";
      const f = String(b.font || "").toLowerCase();
      if (f.startsWith("wingdings") || f === "symbol" || f === "webdings") {
        glyph = SYMBOL_BULLET_MAP[glyph] || "\u2022";
      }
    } else if (b.type === "auto") {
      counters[lvl] = counters[lvl] == null ? b.startAt || 1 : counters[lvl] + 1;
      glyph = formatAutoNum(counters[lvl], b.scheme);
    }
    const style = {};
    const baseSize = runFontSizeToCssPx(contentRun.fontSize) || 18.66;
    const szPct = b.sizePct != null ? b.sizePct : 1;
    style.fontSize = `${Math.round(baseSize * szPct * 100) / 100}px`;
    style.color = b.colorHex || contentRun.color || void 0;
    const outdent = Number.isFinite(paragraphStyle.textIndentPx) && paragraphStyle.textIndentPx < 0 ? -paragraphStyle.textIndentPx : null;
    if (outdent) {
      style.display = "inline-block";
      style.minWidth = `${outdent}px`;
    } else {
      style.marginRight = "0.35em";
    }
    return { glyph, style };
  }
  function textInsetStyle(shape, box, boardH) {
    const wPx = shape.width / 100 * BOARD_W;
    const hPx = shape.height / 100 * boardH;
    const side = (v, max) => Math.max(0, Math.min(v || 0, max / 2));
    return {
      paddingLeft: `${side(box.paddingLeftPx, wPx)}px`,
      paddingRight: `${side(box.paddingRightPx, wPx)}px`,
      paddingTop: `${side(box.paddingTopPx, hPx)}px`,
      paddingBottom: `${side(box.paddingBottomPx, hPx)}px`
    };
  }
  function shapeTransform(shape) {
    const t = [];
    if (shape.rotationDeg) t.push(`rotate(${shape.rotationDeg}deg)`);
    if (shape.flipH) t.push("scaleX(-1)");
    if (shape.flipV) t.push("scaleY(-1)");
    return t.length ? t.join(" ") : void 0;
  }
  function textCounterFlip(shape) {
    const t = [];
    if (shape.flipH) t.push("scaleX(-1)");
    if (shape.flipV) t.push("scaleY(-1)");
    return t.length ? t.join(" ") : void 0;
  }
  function shapeCornerRadius(shape, boardH) {
    const st = String(shape.shapeType || "").toLowerCase();
    if (st === "ellipse" || st === "oval" || st === "circle") return "50%";
    if (st === "roundrect" || st === "round1rect" || st === "round2samerect" || st === "round2diagrect") {
      const adj = shape.adjustments;
      const adjRaw = adj ? adj.adj ?? adj.adj1 ?? null : null;
      const frac = adjRaw != null ? Math.max(0, Math.min(0.5, adjRaw / 1e5)) : 0.16667;
      const wPx = shape.width / 100 * BOARD_W;
      const hPx = shape.height / 100 * boardH;
      return `${Math.max(1, Math.round(frac * Math.min(wPx, hPx)))}px`;
    }
    return void 0;
  }
  function dropShadowFrom(boxShadowCss) {
    const m = String(boxShadowCss).match(/^(-?\d+px) (-?\d+px) (\d+px)(?: -?\d+px)? (.+?)(?:,|$)/);
    return m ? `drop-shadow(${m[1]} ${m[2]} ${m[3]} ${m[4]})` : void 0;
  }
  function backgroundImageFill(shape, style, src) {
    style.backgroundImage = `url('${src}')`;
    style.backgroundRepeat = shape.imageFillMode === "tile" ? "repeat" : "no-repeat";
    style.backgroundSize = shape.imageFillMode === "tile" ? "auto" : "100% 100%";
  }
  function customGeometryVisual(shape, boardH) {
    const style = {};
    const wPx = Math.max(1, shape.width / 100 * BOARD_W);
    const hPx = Math.max(1, shape.height / 100 * boardH);
    const paths = shape.customGeometry.paths || [];
    const pathD = (p) => customGeometryPathD(p, wPx, hPx);
    if (shape.fillGradientCss || shape.imageFillSrc) {
      const clipD = paths.filter((p) => p.fill !== "none").map(pathD).join(" ");
      if (clipD) style.clipPath = `path('${clipD}')`;
      if (shape.fillColor) style.backgroundColor = shape.fillColor;
      if (shape.fillGradientCss) style.backgroundImage = shape.fillGradientCss;
      if (shape.imageFillSrc) backgroundImageFill(shape, style, shape.imageFillSrc);
      return { style, svg: null };
    }
    const specs = paths.map((p) => {
      const spec = {
        d: pathD(p),
        fill: p.fill !== "none" ? shape.fillColor || "none" : "none"
      };
      if (p.strokeOk && shape.strokeColor) {
        spec.stroke = shape.strokeColor;
        spec.strokeWidth = String(Math.max(1, shape.strokeWidthPx || 1));
        spec.strokeLinejoin = "round";
      }
      return spec;
    });
    return {
      style,
      svg: {
        viewBox: `0 0 ${wPx} ${hPx}`,
        paths: specs,
        filter: shape.boxShadowCss ? dropShadowFrom(shape.boxShadowCss) : void 0,
        overflowVisible: true
      }
    };
  }
  function shapeVisual(shape, boardH) {
    if (shape.customGeometry) return customGeometryVisual(shape, boardH);
    const style = {};
    const geo = presetGeometrySvgPath(shape, BOARD_W, boardH);
    const imgFill = shape.imageFillSrc || null;
    if (geo && (shape.fillGradientCss || imgFill)) {
      style.clipPath = `path('${geo.d}')`;
      if (shape.fillColor) style.backgroundColor = shape.fillColor;
      if (shape.fillGradientCss) style.backgroundImage = shape.fillGradientCss;
      if (imgFill) backgroundImageFill(shape, style, imgFill);
      return { style, svg: null };
    }
    if (geo) {
      const spec = { d: geo.d, fill: shape.fillColor || "none" };
      if (shape.strokeColor) {
        spec.stroke = shape.strokeColor;
        spec.strokeWidth = String(Math.max(1, shape.strokeWidthPx || 1));
        spec.strokeLinejoin = "round";
      }
      return {
        style,
        svg: {
          viewBox: `0 0 ${geo.w} ${geo.h}`,
          paths: [spec],
          filter: shape.boxShadowCss ? dropShadowFrom(shape.boxShadowCss) : void 0
        }
      };
    }
    if (shape.fillColor) style.backgroundColor = shape.fillColor;
    if (shape.fillGradientCss) style.backgroundImage = shape.fillGradientCss;
    if (imgFill) backgroundImageFill(shape, style, imgFill);
    if (shape.strokeColor) {
      style.border = `${Math.max(1, shape.strokeWidthPx || 1)}px solid ${shape.strokeColor}`;
    }
    if (shape.boxShadowCss) style.boxShadow = shape.boxShadowCss;
    const radius = shapeCornerRadius(shape, boardH);
    if (radius) style.borderRadius = radius;
    return { style, svg: null };
  }
  function customClipPath(shape, boardH) {
    if (!shape.customGeometry) return void 0;
    const wPx = Math.max(1, shape.width / 100 * BOARD_W);
    const hPx = Math.max(1, shape.height / 100 * boardH);
    const clipD = (shape.customGeometry.paths || []).filter((p) => p.fill !== "none").map((p) => customGeometryPathD(p, wPx, hPx)).join(" ");
    return clipD ? `path('${clipD}')` : void 0;
  }
  function imageFillStyle(shape, boardH) {
    const style = {
      backgroundImage: `url('${shape.src || IMAGE_PLACEHOLDER}')`,
      backgroundPosition: shape.tileAlign || "center center"
    };
    const clip = customClipPath(shape, boardH);
    if (clip) style.clipPath = clip;
    const radius = shapeCornerRadius(shape, boardH);
    if (radius) style.borderRadius = radius;
    if (shape.strokeColor) {
      style.border = `${Math.max(1, shape.strokeWidthPx || 1)}px solid ${shape.strokeColor}`;
    }
    if (shape.boxShadowCss) style.boxShadow = shape.boxShadowCss;
    if (shape.fillMode === "tile") {
      style.backgroundRepeat = "repeat";
      style.backgroundSize = `${Math.max(1, shape.tileSizeX || 100)}% ${Math.max(1, shape.tileSizeY || 100)}%`;
    } else if (shape.fillMode === "stretch") {
      style.backgroundRepeat = "no-repeat";
      style.backgroundSize = "100% 100%";
    } else {
      style.backgroundRepeat = "no-repeat";
      style.backgroundSize = "cover";
    }
    return style;
  }
  var DASH_ARRAYS = {
    dash: "8 6",
    dashDot: "8 6 2 6",
    dot: "2 4",
    lgDash: "12 6",
    lgDashDot: "12 6 2 6",
    lgDashDotDot: "12 6 2 6 2 6",
    sysDash: "6 4",
    sysDashDot: "6 4 2 4",
    sysDashDotDot: "6 4 2 4 2 4",
    sysDot: "2 3"
  };
  function connectorSpec(shape, boardH) {
    const wPx = Math.max(shape.width / 100 * BOARD_W, 0);
    const hPx = Math.max(shape.height / 100 * boardH, 0);
    const vw = Math.max(wPx, 1);
    const vh = Math.max(hPx, 1);
    const stroke = shape.strokeColor || "#64748b";
    const sw = Math.max(1, shape.strokeWidthPx || 1);
    const prst = String(shape.shapeType || "line");
    let d;
    if (prst.startsWith("bentConnector")) {
      d = `M 0 0 L ${vw / 2} 0 L ${vw / 2} ${vh} L ${vw} ${vh}`;
    } else if (prst.startsWith("curvedConnector")) {
      d = `M 0 0 C ${vw * 0.6} 0, ${vw * 0.4} ${vh}, ${vw} ${vh}`;
    } else {
      d = `M 0 0 L ${vw} ${vh}`;
    }
    const arrowFor = (type) => !!type && type !== "none";
    const dash = shape.strokeDash;
    return {
      viewBox: `0 0 ${vw} ${vh}`,
      widthPx: vw,
      heightPx: vh,
      d,
      stroke,
      strokeWidth: sw,
      dashArray: dash && DASH_ARRAYS[dash] ? DASH_ARRAYS[dash] : void 0,
      markerId: `arr_${shape.id}`,
      head: arrowFor(shape.headArrow),
      tail: arrowFor(shape.tailArrow),
      markerSize: Math.max(4, sw * 3)
    };
  }
  function imageRender(shape) {
    const divStyle = {};
    const imgStyle = { display: "block" };
    const c = shape.srcRect;
    if (c && (c.l || c.t || c.r || c.b)) {
      divStyle.overflow = "hidden";
      const fw = Math.max(0.01, 1 - c.l - c.r);
      const fh = Math.max(0.01, 1 - c.t - c.b);
      imgStyle.position = "absolute";
      imgStyle.maxWidth = "none";
      imgStyle.width = `${100 / fw}%`;
      imgStyle.height = `${100 / fh}%`;
      imgStyle.left = `${-c.l / fw * 100}%`;
      imgStyle.top = `${-c.t / fh * 100}%`;
    } else {
      imgStyle.width = "100%";
      imgStyle.height = "100%";
      imgStyle.objectFit = "fill";
    }
    if (shape.strokeColor) {
      divStyle.border = `${Math.max(1, shape.strokeWidthPx || 1)}px solid ${shape.strokeColor}`;
    }
    if (shape.boxShadowCss) divStyle.boxShadow = shape.boxShadowCss;
    return { src: shape.src || IMAGE_PLACEHOLDER, divStyle, imgStyle };
  }
  function slideBackgroundStyle(backgroundValue) {
    const val = backgroundValue || "#0b0f19";
    if (typeof val === "string" && val.includes("gradient(")) {
      return { backgroundImage: val, backgroundColor: "#0b0f19" };
    }
    return { backgroundImage: "none", backgroundColor: val };
  }
  function textBodyStyle(shape, box, boardH) {
    const style = {
      display: "flex",
      flexDirection: "column",
      justifyContent: box.vAlign === "bottom" ? "flex-end" : box.vAlign === "middle" ? "center" : "flex-start",
      ...textInsetStyle(shape, box, boardH)
    };
    if (box.wrap === "none") style.overflow = "visible";
    return style;
  }
  function runStyle(run, fallbackColor) {
    const style = { color: run.color || fallbackColor };
    if (run.bold) style.fontWeight = 700;
    if (run.italic) style.fontStyle = "italic";
    if (run.underline) style.textDecoration = "underline";
    if (run.fontFace) style.fontFamily = fontFamilyFor(run.fontFace);
    const sizePx = runFontSizeToCssPx(run.fontSize);
    if (sizePx) style.fontSize = `${sizePx}px`;
    return style;
  }
  function tableRender(shape) {
    const rows = shape.rows || [];
    const cols = shape.colWidths;
    const hasCols = !!(cols && cols.length);
    const colCount = hasCols ? cols.length : Math.max(1, ...rows.map((r) => r.cells.length));
    const style = {
      display: "grid",
      overflow: "hidden",
      gridTemplateColumns: hasCols ? cols.map((w) => `${w}fr`).join(" ") : `repeat(${colCount}, minmax(0, 1fr))`,
      gridTemplateRows: rows.map((r) => `${Math.max(1, r.heightEmu || 1)}fr`).join(" ")
    };
    const fallbackBorder = shape.hasTableStyle ? "1px solid rgba(0,0,0,0.15)" : null;
    const cells = [];
    rows.forEach((row, rIdx) => {
      let cIdx = 0;
      row.cells.forEach((cell, i) => {
        const c = cIdx;
        cIdx += 1;
        if (cell.hMerge || cell.vMerge) return;
        const cellStyle = {
          gridColumn: `${c + 1} / span ${cell.gridSpan || 1}`,
          gridRow: `${rIdx + 1} / span ${cell.rowSpan || 1}`,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          justifyContent: cell.anchor === "b" ? "flex-end" : cell.anchor === "ctr" ? "center" : "flex-start"
        };
        if (cell.fillColor) cellStyle.backgroundColor = cell.fillColor;
        const ins = cell.insets || {};
        cellStyle.padding = `${ins.t ?? 4.8}px ${ins.r ?? 9.6}px ${ins.b ?? 4.8}px ${ins.l ?? 9.6}px`;
        const side = (name, prop) => {
          const b = cell.borders ? cell.borders[name] : null;
          if (b) cellStyle[prop] = `${b.widthPx}px solid ${b.color}`;
          else if (fallbackBorder) cellStyle[prop] = fallbackBorder;
        };
        side("l", "borderLeft");
        side("r", "borderRight");
        side("t", "borderTop");
        side("b", "borderBottom");
        cells.push({ key: `${rIdx}_${i}`, style: cellStyle, paragraphs: cell.paragraphs || [] });
      });
    });
    return { style, cells };
  }

  // render-dom.ts
  function apply(el, style) {
    if (!style) return;
    Object.keys(style).forEach((key) => {
      const value = style[key];
      if (value === void 0 || value === null) return;
      if (key.startsWith("--")) el.style.setProperty(key, String(value));
      else el.style.setProperty(key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`), String(value));
    });
  }
  function create(tag, style) {
    const el = document.createElement(tag);
    apply(el, style);
    return el;
  }
  function ShapeSvg(spec) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", spec.viewBox);
    svg.setAttribute("preserveAspectRatio", "none");
    apply(svg, {
      position: "absolute",
      inset: 0,
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      overflow: spec.overflowVisible ? "visible" : void 0,
      filter: spec.filter
    });
    spec.paths.forEach((p) => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", p.d);
      if (p.fill) path.setAttribute("fill", p.fill);
      if (p.stroke) path.setAttribute("stroke", p.stroke);
      if (p.strokeWidth !== void 0) path.setAttribute("stroke-width", String(p.strokeWidth));
      if (p.strokeLinejoin) path.setAttribute("stroke-linejoin", p.strokeLinejoin);
      svg.appendChild(path);
    });
    return svg;
  }
  var WRAP = { overflowWrap: "break-word", whiteSpace: "pre-wrap" };
  var P_BASE = { margin: "0", lineHeight: "1.2" };
  function scaledRunStyle(run, fallbackColor, fontScale) {
    const style = runStyle(run, fallbackColor);
    if (fontScale && fontScale !== 1 && style.fontSize) {
      const px = parseFloat(String(style.fontSize));
      if (Number.isFinite(px)) style.fontSize = `${px * fontScale}px`;
    }
    return style;
  }
  function Paragraph(pRuns, counters, fallbackColor, wrapNone, counterFlip, fontScale = 1) {
    const firstRun = pRuns.find((run) => run && run.text !== "\n");
    const p = document.createElement("p");
    apply(p, {
      ...WRAP,
      ...P_BASE,
      ...wrapNone ? { whiteSpace: "pre" } : null,
      ...counterFlip ? { transform: counterFlip } : null,
      ...firstRun ? paragraphStyleToCss(firstRun.paragraphStyle || { align: firstRun.align }) : null
    });
    const bullet = firstRun ? paragraphBullet(pRuns, firstRun.paragraphStyle, counters) : null;
    if (bullet) {
      const span = document.createElement("span");
      apply(span, bullet.style);
      span.textContent = bullet.glyph;
      p.appendChild(span);
    }
    pRuns.forEach((run) => {
      const span = document.createElement("span");
      apply(span, scaledRunStyle(run, fallbackColor, fontScale));
      span.textContent = run.text;
      p.appendChild(span);
    });
    return p;
  }
  function TableShape(shape, outerStyle, textFallbackColor, fontScale = 1) {
    const table = tableRender(shape);
    const fallback = textFallbackColor || resolveThemeColor("tx1", "#0f172a");
    const el = create("div", { ...outerStyle, ...table.style });
    el.dataset.shapeId = shape.id;
    table.cells.forEach((cell) => {
      const counters = {};
      const cellEl = create("div", cell.style);
      cell.paragraphs.forEach((pRuns) => {
        cellEl.appendChild(Paragraph(pRuns, counters, fallback, false, void 0, fontScale));
      });
      el.appendChild(cellEl);
    });
    return el;
  }
  function Connector(shape, boardH) {
    const c = connectorSpec(shape, boardH);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", c.viewBox);
    apply(svg, {
      position: "absolute",
      left: 0,
      top: 0,
      width: `${c.widthPx}px`,
      height: `${c.heightPx}px`,
      overflow: "visible",
      pointerEvents: "none"
    });
    if (c.head || c.tail) {
      const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
      const marker = (which) => {
        const m = document.createElementNS("http://www.w3.org/2000/svg", "marker");
        m.setAttribute("id", `${c.markerId}_${which}`);
        m.setAttribute("viewBox", "0 0 10 10");
        m.setAttribute("refX", which === "h" ? "1" : "9");
        m.setAttribute("refY", "5");
        m.setAttribute("markerWidth", String(c.markerSize));
        m.setAttribute("markerHeight", String(c.markerSize));
        m.setAttribute("markerUnits", "userSpaceOnUse");
        m.setAttribute("orient", which === "h" ? "auto-start-reverse" : "auto");
        const head = document.createElementNS("http://www.w3.org/2000/svg", "path");
        head.setAttribute("d", "M 0 0 L 10 5 L 0 10 z");
        head.setAttribute("fill", c.stroke);
        m.appendChild(head);
        return m;
      };
      if (c.head) defs.appendChild(marker("h"));
      if (c.tail) defs.appendChild(marker("t"));
      svg.appendChild(defs);
    }
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", c.d);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", c.stroke);
    path.setAttribute("stroke-width", String(c.strokeWidth));
    if (c.dashArray) path.setAttribute("stroke-dasharray", c.dashArray);
    if (c.head) path.setAttribute("marker-start", `url(#${c.markerId}_h)`);
    if (c.tail) path.setAttribute("marker-end", `url(#${c.markerId}_t)`);
    svg.appendChild(path);
    return svg;
  }
  function autofitText(div, layout) {
    const spans = Array.from(div.querySelectorAll("span"));
    if (!spans.length) return;
    const scale = (value) => {
      spans.forEach((s) => {
        const base = parseFloat(s.dataset.bspBasePx || "") || parseFloat(s.style.fontSize);
        if (Number.isFinite(base)) s.style.fontSize = `${base * value}px`;
      });
    };
    if (!layout) return;
    if (layout.fontScalePct != null) {
      scale(layout.fontScalePct / 100);
      if (layout.lnSpcReductionPct) {
        const factor = 1 - layout.lnSpcReductionPct / 100;
        Array.from(div.querySelectorAll("p")).forEach((p) => {
          const lh = parseFloat(getComputedStyle(p).lineHeight);
          if (Number.isFinite(lh)) p.style.lineHeight = `${lh * factor}px`;
        });
      }
      return;
    }
    if (layout.autofit === "norm") {
      let factor = 1;
      scale(1);
      let guard = 0;
      while (div.scrollHeight > div.clientHeight + 1 && factor > 0.25 && guard < 16) {
        factor -= 0.05;
        scale(factor);
        guard++;
      }
    }
  }
  function TextShape(shape, boardH, outerStyle, textFallbackColor, fontScale = 1) {
    const box = shape.textBoxLayout || {};
    const visual = shapeVisual(shape, boardH);
    const counters = {};
    const flip = textCounterFlip(shape);
    const fallback = textFallbackColor || resolveThemeColor("tx1", "#f8fafc");
    const el = create("div", {
      ...outerStyle,
      ...visual.style,
      ...textBodyStyle(shape, box, boardH)
    });
    el.dataset.shapeId = shape.id;
    if (visual.svg) el.appendChild(ShapeSvg(visual.svg));
    (shape.paragraphs || []).forEach((pRuns) => {
      el.appendChild(Paragraph(pRuns, counters, fallback, box.wrap === "none", flip, fontScale));
    });
    autofitText(el, box);
    return el;
  }
  function Shape(shape, boardH, textFallbackColor, fontScale = 1) {
    const outer = {
      position: "absolute",
      left: `${shape.left}%`,
      top: `${shape.top}%`,
      width: `${shape.width}%`,
      height: `${shape.height}%`,
      overflow: "hidden",
      transform: shapeTransform(shape)
    };
    if (shape.kind === "image") {
      const img = imageRender(shape);
      const el = create("div", { ...outer, ...img.divStyle });
      el.dataset.shapeId = shape.id;
      const node = document.createElement("img");
      node.alt = "";
      apply(node, { ...img.imgStyle, pointerEvents: "none" });
      node.src = img.src;
      el.appendChild(node);
      return el;
    }
    if (shape.kind === "connector") {
      const el = create("div", { ...outer, overflow: "visible" });
      el.dataset.shapeId = shape.id;
      el.appendChild(Connector(shape, boardH));
      return el;
    }
    if (shape.kind === "imagefill") {
      const el = create("div", { ...outer, ...imageFillStyle(shape, boardH) });
      el.dataset.shapeId = shape.id;
      return el;
    }
    if (shape.kind === "table") return TableShape(shape, outer, textFallbackColor, fontScale);
    if (shape.kind === "shape") {
      const visual = shapeVisual(shape, boardH);
      const el = create("div", { ...outer, ...visual.style });
      el.dataset.shapeId = shape.id;
      if (visual.svg) el.appendChild(ShapeSvg(visual.svg));
      return el;
    }
    return TextShape(shape, boardH, outer, textFallbackColor, fontScale);
  }
  function renderSlide(host, slide, slideSizeEmu, options = {}) {
    const boardH = boardHeight(slideSizeEmu);
    const target = options.width || BOARD_W;
    const scale = target / BOARD_W;
    host.innerHTML = "";
    apply(host, { position: "relative", width: `${target}px`, height: `${boardH * scale}px`, overflow: "hidden" });
    const board = create("div", {
      position: "relative",
      width: `${BOARD_W}px`,
      height: `${boardH}px`,
      transform: scale === 1 ? void 0 : `scale(${scale})`,
      transformOrigin: "top left",
      overflow: "hidden",
      fontFamily: fontFamilyFor(null),
      ...slideBackgroundStyle(slide?.backgroundColor)
    });
    if (slide?.parsed) {
      (slide.shapes || []).forEach((shape) => {
        board.appendChild(Shape(shape, boardH, options.textFallbackColor, options.fontScale || 1));
      });
    }
    host.appendChild(board);
  }

  // entry.ts
  var SCOPED_KEYS = [
    "loadedPptxZip",
    "pptxSlideSizeEmu",
    "pptxThemeColorMap",
    "pptxThemeAliasMap",
    "pptxThemeFonts",
    "pptxThemeFmtScheme",
    "pptxThemeCache",
    "presentationDefaultTextStyleNodes",
    "slideRelsCache",
    "slideRelsDetailCache",
    "xmlDocCache",
    "slides",
    "activeSlideIndex"
  ];
  function capture() {
    const saved = {};
    SCOPED_KEYS.forEach((key) => {
      saved[key] = state[key];
    });
    return saved;
  }
  function restore(saved) {
    SCOPED_KEYS.forEach((key) => {
      state[key] = saved[key];
    });
  }
  function beginScopedParse() {
    state.loadedPptxZip = null;
    state.pptxSlideSizeEmu = { cx: 12192e3, cy: 6858e3 };
    state.pptxThemeColorMap = /* @__PURE__ */ new Map();
    state.pptxThemeAliasMap = /* @__PURE__ */ new Map();
    state.pptxThemeFonts = { major: null, minor: null };
    state.pptxThemeFmtScheme = { fillStyles: [], bgFillStyles: [] };
    state.pptxThemeCache = /* @__PURE__ */ new Map();
    state.presentationDefaultTextStyleNodes = null;
    state.slideRelsCache = /* @__PURE__ */ new Map();
    state.slideRelsDetailCache = /* @__PURE__ */ new Map();
    state.xmlDocCache = /* @__PURE__ */ new Map();
    state.slides = [];
    state.activeSlideIndex = 0;
  }
  function firstLatin(root) {
    if (!root) return null;
    const latin = root.getElementsByTagNameNS("*", "latin")[0];
    const name = latin ? latin.getAttribute("typeface") : null;
    return name && !name.startsWith("+") ? name.trim() : null;
  }
  function faceBookForLayout(layoutDoc) {
    const byKey = /* @__PURE__ */ new Map();
    const counts = /* @__PURE__ */ new Map();
    if (!layoutDoc) return { byKey, dominant: null };
    const map = extractPlaceholderListStyleMapFromDoc(layoutDoc);
    map.forEach((lstStyle, key) => {
      const face = firstLatin(lstStyle);
      if (face) {
        byKey.set(key, face);
        counts.set(face, (counts.get(face) || 0) + 1);
      }
    });
    Array.from(layoutDoc.getElementsByTagNameNS("*", "sp")).forEach((sp) => {
      const ph = sp.getElementsByTagNameNS("*", "ph")[0];
      if (!ph) return;
      const face = firstLatin(sp.getElementsByTagNameNS("*", "lstStyle")[0]);
      if (face) counts.set(face, (counts.get(face) || 0) + 1);
    });
    let dominant = null;
    let best = 0;
    counts.forEach((count, face) => {
      if (count > best) {
        best = count;
        dominant = face;
      }
    });
    return { byKey, dominant };
  }
  function fillRunFaces(slide, book) {
    (slide.shapes || []).forEach((shape) => {
      const placeholder = shape.placeholder;
      const key = placeholder && placeholder.type ? `${String(placeholder.type).toLowerCase()}:${placeholder.idx || ""}` : "";
      const face = key && book.byKey.get(key) || book.dominant || null;
      if (!face) return;
      (shape.paragraphs || []).forEach((paragraph) => {
        paragraph.forEach((run) => {
          if (run) run.fontFace = face;
        });
      });
    });
  }
  async function parseDeck(bytes) {
    const saved = capture();
    try {
      beginScopedParse();
      const zip2 = await jszip_shim_default.loadAsync(bytes, { checkCRC32: false, createFolders: false });
      state.loadedPptxZip = zip2;
      await updatePptxSlideSizeFromZip(zip2);
      await updatePptxThemeFromZip(zip2);
      const keys = await getSlideKeysInPresentationOrder(zip2);
      const slides = [];
      for (let i = 0; i < keys.length; i++) {
        const slide = await parseModifierSlide(zip2, keys[i], i + 1);
        const rels = await getRelationshipEntriesForPart(zip2, keys[i]);
        const layoutRel = rels.find((rel) => String(rel.type).includes("/slideLayout"));
        const layoutDoc = layoutRel ? await loadXmlDocFromZip(zip2, layoutRel.target) : null;
        fillRunFaces(slide, faceBookForLayout(layoutDoc));
        slides.push(slide);
      }
      const slideSizeEmu = { ...state.pptxSlideSizeEmu };
      const fontScale = 12192e3 / (slideSizeEmu.cx || 12192e3);
      return { slides, slideSizeEmu, fontScale };
    } finally {
      restore(saved);
    }
  }
  async function openDeck(bytes) {
    const zip2 = await jszip_shim_default.loadAsync(bytes, { checkCRC32: false, createFolders: false });
    const saved = capture();
    let slideSizeEmu = { cx: 12192e3, cy: 6858e3 };
    let keys = [];
    try {
      beginScopedParse();
      state.loadedPptxZip = zip2;
      await updatePptxSlideSizeFromZip(zip2);
      await updatePptxThemeFromZip(zip2);
      keys = await getSlideKeysInPresentationOrder(zip2);
      slideSizeEmu = { ...state.pptxSlideSizeEmu };
    } finally {
      restore(saved);
    }
    const fontScale = 12192e3 / (slideSizeEmu.cx || 12192e3);
    const faceBooks = /* @__PURE__ */ new Map();
    async function loadSlide(index) {
      const key = keys[index];
      if (!key) return null;
      const scoped = capture();
      try {
        beginScopedParse();
        state.loadedPptxZip = zip2;
        await updatePptxSlideSizeFromZip(zip2);
        await updatePptxThemeFromZip(zip2);
        const slide = await parseModifierSlide(zip2, key, index + 1);
        const rels = await getRelationshipEntriesForPart(zip2, key);
        const layoutRel = rels.find((rel) => String(rel.type).includes("/slideLayout"));
        const layoutTarget = layoutRel ? layoutRel.target : "";
        if (!faceBooks.has(layoutTarget)) {
          const layoutDoc = layoutRel ? await loadXmlDocumentFor(zip2, layoutRel.target) : null;
          faceBooks.set(layoutTarget, faceBookForLayout(layoutDoc));
        }
        fillRunFaces(slide, faceBooks.get(layoutTarget));
        return slide;
      } catch (err) {
        console.warn("Slide parse failed", index, err);
        return null;
      } finally {
        restore(scoped);
      }
    }
    return { slideCount: keys.length, slideSizeEmu, fontScale, loadSlide };
  }
  async function loadXmlDocumentFor(zip2, target) {
    try {
      return await loadXmlDocFromZip(zip2, target);
    } catch (_) {
      return null;
    }
  }
  function render(host, slide, slideSizeEmu, options) {
    renderSlide(host, slide, slideSizeEmu, options);
  }
  return __toCommonJS(entry_exports);
})();
