// Deepgram realtime STT engine — ported from V16's
// js/panel/live-scripture-tools.js startDeepgramSession().
// Captures mic via getUserMedia, encodes with MediaRecorder
// (audio/webm;codecs=opus), and streams the WebM blobs to
// Deepgram's WebSocket endpoint. Deepgram does the decode +
// transcription server-side; the engine just forwards bytes.
(function (root) {
  // Cloud models the helper can ask Deepgram for. nova-2 is the default because
  // it is the one this engine has always used; nova-3 is newer and optional.
  const CLOUD_MODELS = [
    { id: 'nova-2', label: 'Nova 2' },
    { id: 'nova-3', label: 'Nova 3' }
  ];
  const DEFAULT_CLOUD_MODEL = 'nova-2';

  /* The book names Deepgram is told to listen for. A preacher says "Psalms"
     and "Corinthians" over a music bed; boosting them is what keeps the
     recogniser from writing "salms" and "corinthians" into the transcript the
     matcher then has to guess at. Ported from Studio's deepgram-service.cjs,
     same boosts: 2.5 for a book, 2.0 for the two words that frame a citation. */
  const KEYWORDS = [
    'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth',
    'Samuel', 'Kings', 'Chronicles', 'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalms',
    'Proverbs', 'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations',
    'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah', 'Nahum',
    'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah', 'Malachi', 'Matthew', 'Mark', 'Luke',
    'John', 'Acts', 'Romans', 'Corinthians', 'Galatians', 'Ephesians', 'Philippians',
    'Colossians', 'Thessalonians', 'Timothy', 'Titus', 'Philemon', 'Hebrews', 'James',
    'Peter', 'Jude', 'Revelation'
  ];

  function buildListenUrl(modelId, language) {
    const model = CLOUD_MODELS.some((item) => item.id === modelId) ? modelId : DEFAULT_CLOUD_MODEL;
    const lang = String(language || '').trim().toLowerCase();
    const keywords = KEYWORDS.map((word) => `&keywords=${encodeURIComponent(word)}:2.5`).join('')
      + `&keywords=${encodeURIComponent('Chapter')}:2.0`
      + `&keywords=${encodeURIComponent('Verse')}:2.0`;
    return 'wss://api.deepgram.com/v1/listen'
      + '?model=' + encodeURIComponent(model)
      + (lang && lang !== 'auto' ? '&language=' + encodeURIComponent(lang) : '')
      /* smart_format turns "3 16" into "3:16" and "first corinthians" into
         "1 Corinthians", which is what the reference parser reads. endpointing
         250 ends a turn sooner than our old 400, and utterance_end_ms 1000
         closes an utterance after a second of silence so a trailing verse
         number is not left hanging. */
      + '&punctuate=true&smart_format=true&interim_results=true'
      + '&endpointing=250&vad_events=true&utterance_end_ms=1000'
      + keywords;
  }

  function buildMicUnavailableMessage() {
    const host = typeof location !== 'undefined' ? String(location.hostname || '') : '';
    const protocol = typeof location !== 'undefined' ? String(location.protocol || '') : '';
    const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (protocol !== 'https:' && !isLocalHost) {
      return 'Microphone capture unavailable on this browser context. Use HTTPS (or localhost) on mobile, then allow microphone permission.';
    }
    return 'Microphone capture unavailable. Check browser microphone permission and reload.';
  }

  async function openMicStream(deviceId) {
    const baseAudio = { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true };
    const attempts = [];
    if (deviceId) {
      attempts.push({ audio: Object.assign({ deviceId: { exact: deviceId } }, baseAudio) });
      attempts.push({ audio: Object.assign({ deviceId: { ideal: deviceId } }, baseAudio) });
    }
    attempts.push({ audio: baseAudio });
    attempts.push({ audio: true });

    let lastErr = null;
    for (const constraints of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error(buildMicUnavailableMessage());
  }

  class DeepgramEngine {
    constructor({ apiKey, deviceId, modelId, language, onTranscript, onStatus, audioSettings }) {
      this.apiKey = apiKey;
      this.deviceId = deviceId || null;
      this._audioSettings = audioSettings || (root.BSPAudioChain ? root.BSPAudioChain.DEFAULTS : null);
      this._audioContext = null;
      this._audioChain = null;
      this.modelId = CLOUD_MODELS.some((item) => item.id === modelId) ? modelId : DEFAULT_CLOUD_MODEL;
      /* What the recogniser is told the sermon is in. Empty or 'auto' leaves
         the parameter off, which is Deepgram's own detection. */
      this.language = String(language || '').trim().toLowerCase();
      this.onTranscript = onTranscript;
      this.onStatus = onStatus;
      this.socket = null;
      this.recorder = null;
      this.stream = null;
      this.keepAliveTimer = 0;
      this.stopped = false;
    }

    get name() { return 'deepgram'; }

    async start() {
      if (!this.apiKey) throw new Error('Deepgram API key is required');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(buildMicUnavailableMessage());
      }
      if (typeof MediaRecorder === 'undefined') {
        throw new Error('MediaRecorder unavailable on this browser. Try latest Safari/Chrome on mobile.');
      }

      this.onStatus({ running: false, engine: 'deepgram', message: 'Requesting microphone…' });
      try {
        this.stream = await openMicStream(this.deviceId);
      } catch (err) {
        const msg = err && err.message ? err.message : buildMicUnavailableMessage();
        throw new Error(msg);
      }

      this.onStatus({ running: false, engine: 'deepgram', message: `Connecting to Deepgram (${this.modelId})…` });
      this.socket = new WebSocket(buildListenUrl(this.modelId, this.language), ['token', this.apiKey]);

      await new Promise((resolve, reject) => {
        let settled = false;
        this.socket.addEventListener('open', () => {
          if (settled) return;
          settled = true;
          resolve();
        });
        this.socket.addEventListener('error', () => {
          if (settled) return;
          settled = true;
          reject(new Error('Deepgram connection failed'));
        });
        this.socket.addEventListener('close', (ev) => {
          if (!settled) {
            settled = true;
            const reason = (ev && ev.reason) ? `: ${ev.reason}` : '';
            reject(new Error(`Deepgram closed (${ev?.code || 0})${reason}`));
            return;
          }
          this._handleClose(ev);
        });
      });

      this.socket.addEventListener('message', (event) => {
        let payload;
        try { payload = JSON.parse(event.data); } catch (_) { return; }
        /* Deepgram closes an utterance after utterance_end_ms of silence. Studio
           declares the event and nothing consumes it; ours reports it to the
           helper's log so an operator debugging a dropped trailing verse number
           can see the boundary arrive. It deliberately does not re-run a
           detection: re-reading the same window would confirm a guess without
           the second look the gate exists to require. */
        if (payload && payload.type === 'UtteranceEnd') {
          try { this.onStatus({ running: true, engine: 'deepgram', message: 'utterance end' }); } catch (_) {}
          return;
        }
        const text = payload && payload.channel && payload.channel.alternatives
          && payload.channel.alternatives[0] && payload.channel.alternatives[0].transcript;
        if (!text) return;
        try {
          this.onTranscript({ text, isFinal: !!payload.is_final });
        } catch (_) { /* swallow renderer errors */ }
      });

      const mimeType = MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus' : '';
      let recordStream = this.stream;
      const AudioCtx = root.AudioContext || root.webkitAudioContext;
      if (root.BSPAudioChain && typeof AudioCtx === 'function') {
        try {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended' && typeof ctx.resume === 'function') await ctx.resume();
          const sourceNode = ctx.createMediaStreamSource(this.stream);
          const chain = root.BSPAudioChain.create(ctx, this._audioSettings);
          const destination = ctx.createMediaStreamDestination();
          sourceNode.connect(chain.inputGain);
          chain.output.connect(destination);
          this._audioContext = ctx;
          this._audioChain = chain;
          recordStream = destination.stream;
        } catch (_) {
          recordStream = this.stream;
        }
      }
      this.recorder = mimeType ? new MediaRecorder(recordStream, { mimeType }) : new MediaRecorder(recordStream);
      this.recorder.addEventListener('dataavailable', async (event) => {
        if (!event.data || !event.data.size) return;
        if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
        try {
          const buffer = await event.data.arrayBuffer();
          this.socket.send(buffer);
        } catch (_) { /* ignore stream-blob errors */ }
      });
      this.recorder.addEventListener('error', (ev) => {
        const msg = ev && ev.error && ev.error.message ? ev.error.message : 'recorder error';
        this.onStatus({ running: false, engine: 'deepgram', error: msg });
        this.stop();
      });
      this.recorder.start(250);

      // Deepgram closes idle sockets; ping every 8s when not speaking.
      this.keepAliveTimer = setInterval(() => {
        if (this.socket && this.socket.readyState === WebSocket.OPEN) {
          try { this.socket.send(JSON.stringify({ type: 'KeepAlive' })); } catch (_) {}
        }
      }, 8000);

      this.onStatus({ running: true, engine: 'deepgram' });
    }

    _handleClose(ev) {
      if (this.stopped) return;
      const code = ev && ev.code;
      const reason = ev && ev.reason ? `: ${ev.reason}` : '';
      const isClean = code === 1000;
      this.stop();
      this.onStatus({
        running: false,
        engine: 'deepgram',
        error: isClean ? null : `Deepgram closed (${code || 0})${reason}`
      });
    }

    setAudioSettings(next) {
      this._audioSettings = next || this._audioSettings;
      if (this._audioChain) {
        try { this._audioChain.apply(this._audioSettings); } catch (_) {}
      }
    }

    stop() {
      this.stopped = true;
      if (this.keepAliveTimer) { clearInterval(this.keepAliveTimer); this.keepAliveTimer = 0; }
      if (this.recorder) {
        try { if (this.recorder.state !== 'inactive') this.recorder.stop(); } catch (_) {}
        this.recorder = null;
      }
      if (this.socket) {
        try { this.socket.close(1000, 'client stop'); } catch (_) {}
        this.socket = null;
      }
      if (this._audioChain) {
        try { this._audioChain.disconnect(); } catch (_) {}
        this._audioChain = null;
      }
      if (this._audioContext) {
        try { this._audioContext.close(); } catch (_) {}
        this._audioContext = null;
      }
      if (this.stream) {
        this.stream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
        this.stream = null;
      }
      this.onStatus({ running: false, engine: 'deepgram' });
    }
  }

  root.BSPDeepgramEngine = DeepgramEngine;
  root.BSP_DEEPGRAM_MODELS = CLOUD_MODELS;
  root.BSP_DEEPGRAM_DEFAULT_MODEL = DEFAULT_CLOUD_MODEL;
  /* Exposed so the verifier can read the query string the engine would open
     without a microphone or a Deepgram key. */
  root.BSP_DEEPGRAM_BUILD_URL = buildListenUrl;
  root.BSP_DEEPGRAM_KEYWORDS = KEYWORDS;
})(typeof window !== 'undefined' ? window : globalThis);
