/* Sentence embeddings for the Live Scripture matcher — the panel half.
 *
 * Ported from Bible Song Pro Studio's verse-hybrid-service.cjs. BM25 counts
 * words; a paraphrase that shares none of them ("God watches over me like a
 * shepherd cares for his sheep" against Psalm 23) is invisible to it. The
 * embedding half puts both sentences near each other in vector space.
 *
 * The panel cannot embed anything itself — it is a browser page with no ONNX
 * runtime — so the helper does the embedding and this module holds the result:
 *
 *   - the verse matrix, fetched once per translation from the helper's own
 *     localhost and cached in IndexedDB (31 102 verses x 384 floats = 47.8 MB
 *     for the KJV);
 *   - a query vector per transcript window, requested from the helper over the
 *     relay and applied to the next detection, which is the same "one
 *     detection old" trade Studio makes with its 150 ms cap.
 *
 * Everything here fails soft. No helper, no matrix, no vector: the matcher is
 * exactly the BM25 matcher it was before this file existed.
 *
 * Browser-safe classic script: no Node APIs, exposes window.BSPVerseEmbeddings.
 */
(function (root) {
  'use strict';

  const DIM = 384;
  const MODEL = 'Xenova/all-MiniLM-L6-v2';
  const DB_NAME = 'bsp-verse-embeddings';
  const DB_STORE = 'matrices';
  const QUERY_TIMEOUT_MS = 1500;
  const REQUEST_TIMEOUT_MS = 20000;

  const matrices = new Map();
  const queryCache = new Map();
  const pendingQueries = new Map();
  let requestSeq = 0;
  let dbPromise = null;

  function relaySend(message) {
    if (typeof root.relaySend === 'function') { try { return root.relaySend(message); } catch (_) {} }
    if (root.BSPRelayClient && typeof root.BSPRelayClient.send === 'function') {
      try { return root.BSPRelayClient.send(message); } catch (_) {}
    }
    return false;
  }

  function helperBaseUrl() {
    const host = String(root.location && root.location.hostname || '');
    const port = String(root.location && root.location.port || '');
    if (host && port) return `${root.location.protocol}//${host}:${port}`;
    return 'http://127.0.0.1:5510';
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      let request;
      try { request = indexedDB.open(DB_NAME, 1); } catch (_) { resolve(null); return; }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
    return dbPromise;
  }

  async function readCached(versionId) {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readonly');
        const get = tx.objectStore(DB_STORE).get(versionId);
        get.onsuccess = () => resolve(get.result || null);
        get.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  }

  async function writeCached(versionId, record) {
    const db = await openDb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(record, versionId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (_) { resolve(); }
    });
  }

  /* The matrix, as a flat Float32Array plus a ref -> row index so a candidate
     can be looked up without scanning. */
  function buildMatrix(versionId, buffer, refs) {
    const data = new Float32Array(buffer);
    const index = new Map();
    refs.forEach((ref, i) => index.set(ref, i));
    return { versionId, dim: DIM, count: refs.length, data, index };
  }

  function matrixFor(versionId) {
    return matrices.get(String(versionId || 'KJV')) || null;
  }

  async function loadMatrix(versionId, refs) {
    const key = String(versionId || 'KJV');
    if (matrices.has(key)) return matrices.get(key);
    if (!Array.isArray(refs) || !refs.length) return null;

    const cached = await readCached(key);
    if (cached && cached.count === refs.length && cached.model === MODEL && cached.buffer) {
      const matrix = buildMatrix(key, cached.buffer, refs);
      matrices.set(key, matrix);
      return matrix;
    }

    try {
      const response = await fetch(`${helperBaseUrl()}/verse-vectors/${encodeURIComponent(key)}-all-MiniLM-L6-v2-q8.f32`);
      if (!response.ok) return null;
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength !== refs.length * DIM * 4) return null;
      const matrix = buildMatrix(key, buffer, refs);
      matrices.set(key, matrix);
      writeCached(key, { model: MODEL, dim: DIM, count: refs.length, buffer });
      return matrix;
    } catch (_) {
      return null;
    }
  }

  /* A query vector from the helper. Resolves to null rather than throwing:
     a detection must never wait on the embedder. */
  function requestQueryVector(text) {
    const key = String(text || '').trim();
    if (!key) return Promise.resolve(null);
    if (queryCache.has(key)) return Promise.resolve(queryCache.get(key));
    if (pendingQueries.has(key)) return pendingQueries.get(key);
    const id = `emb-${++requestSeq}`;
    const promise = new Promise((resolve) => {
      let settled = false;
      const finish = (vector) => {
        if (settled) return;
        settled = true;
        pendingQueries.delete(key);
        clearTimeout(timer);
        if (vector) {
          if (queryCache.size > 64) queryCache.delete(queryCache.keys().next().value);
          queryCache.set(key, vector);
        }
        resolve(vector);
      };
      const timer = setTimeout(() => finish(null), REQUEST_TIMEOUT_MS);
      pendingQueries.set(key, promise);
      pendingQueries.set(id, { finish });
      if (!relaySend({ type: 'ai:helper-control', action: 'embedQuery', id, text: key })) finish(null);
    });
    return promise;
  }

  /* The helper answers on the relay. A vector for a window we no longer care
     about is dropped, not queued. */
  function handleEmbedVector(message) {
    const id = String(message && message.id || '');
    const entry = pendingQueries.get(id);
    if (!entry || typeof entry.finish !== 'function') return false;
    pendingQueries.delete(id);
    if (message && Array.isArray(message.vector) && message.vector.length === DIM) {
      entry.finish(Float32Array.from(message.vector));
    } else {
      entry.finish(null);
    }
    return true;
  }

  function handleVerseVectors(message) {
    if (!message || !message.versionId) return false;
    const state = String(message.state || '');
    if (state === 'ready' && message.url) {
      /* A finished build: drop any stale matrix so the next detection fetches
         the new one. */
      matrices.delete(String(message.versionId));
    }
    return true;
  }

  /* Cosine of one candidate against the query. The matrix rows are already
     L2-normalised, so the dot product is the cosine. */
  function cosineFor(matrix, queryVector, book, chapter, verse) {
    if (!matrix || !queryVector) return null;
    const row = matrix.index.get(`${book}|${chapter}|${verse}`);
    if (row === undefined) return null;
    const offset = row * matrix.dim;
    let sum = 0;
    for (let i = 0; i < matrix.dim; i += 1) sum += queryVector[i] * matrix.data[offset + i];
    return sum;
  }

  function cachedQueryVector(text) {
    return queryCache.get(String(text || '').trim()) || null;
  }

  root.BSPVerseEmbeddings = {
    DIM,
    MODEL,
    loadMatrix,
    matrixFor,
    requestQueryVector,
    cachedQueryVector,
    handleEmbedVector,
    handleVerseVectors,
    cosineFor,
    clearCache: () => { matrices.clear(); queryCache.clear(); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
