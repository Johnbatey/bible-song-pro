/* =========================================================================
   parakeet-download — the 640 MB fetch, and where it lands
   -------------------------------------------------------------------------
   Parakeet is not a Hugging Face repo, so nothing downloads it by id. It is a
   .tar.bz2 asset on the sherpa-onnx release page, and it unpacks to a folder
   of three ONNX graphs plus a token table (see parakeet-service.cjs).

   So: check the disk, stream the archive to a temporary file with the byte
   count kept where the window can read it, unpack it with the system tar
   (Node has no bzip2), and delete the archive. Nothing is left in the repo,
   nothing is left half unpacked in a place the recogniser would open.

   Cancel is a real cancel: the fetch is aborted, the tar is killed, the
   archive is deleted and a folder that is not all there is removed — so the
   next attempt starts from nothing rather than unpacking over a broken half.

   If it fails — no network, a full disk, an archive that is not what it says —
   the caller gets {ok:false, error} and the helper keeps the recogniser it had.
   ========================================================================= */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { PARAKEET_DOWNLOAD, MODEL_DIR_NAME } = require('./parakeet-service.cjs');

const state = {
  phase: 'idle', // idle | checking | downloading | unpacking | done | cancelled | error
  received: 0,
  total: PARAKEET_DOWNLOAD.archiveBytes,
  error: '',
  startedAt: 0,
  finishedAt: 0,
};

/* The running fetch is reachable from cancel(), which is what makes the button
   on screen do something rather than wait for 466 MB to finish. */
let controller = null;
let tarChild = null;
let cancelling = false;
let listener = null;

/** The window subscribes here so the byte count moves while it runs. */
function setProgressListener(fn) {
  listener = typeof fn === 'function' ? fn : null;
}

function progress() {
  return { ...state };
}

function publish() {
  if (!listener) return;
  try {
    listener(progress());
  } catch { /* a closed window must not stop the download */ }
}

function reset() {
  state.phase = 'idle';
  state.received = 0;
  state.error = '';
  state.startedAt = 0;
  state.finishedAt = 0;
  cancelling = false;
}

/** Free bytes on the filesystem that holds `dir`, or null when unanswerable. */
function freeBytes(dir) {
  try {
    const stats = fs.statfsSync(dir);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return null;
  }
}

const megabytes = (bytes) => Math.round(bytes / (1024 * 1024));

/**
 * Both filesystems the download touches: the archive in the temp folder and
 * the unpacked model in userData. They can be different disks, so they are
 * asked separately and the smaller answer is the one that decides.
 */
function checkSpace(modelsDir) {
  const archiveDir = os.tmpdir();
  const neededUnpacked = PARAKEET_DOWNLOAD.installedBytes;
  const neededArchive = PARAKEET_DOWNLOAD.archiveBytes;
  const modelFree = freeBytes(modelsDir);
  const tempFree = freeBytes(archiveDir);
  if (modelFree !== null && modelFree < neededUnpacked) {
    return {
      ok: false,
      error: `Not enough free disk space. Parakeet needs about ${megabytes(neededUnpacked)} MB on the disk that holds the helper's data, and only ${megabytes(modelFree)} MB is free. Free some space and try again.`,
    };
  }
  if (tempFree !== null && tempFree < neededArchive) {
    return {
      ok: false,
      error: `Not enough free disk space for the download. Parakeet's archive needs about ${megabytes(neededArchive)} MB in the temporary folder, and only ${megabytes(tempFree)} MB is free. Free some space and try again.`,
    };
  }
  return { ok: true };
}

/** The archive streamed to a temp file. Follows GitHub's redirect to S3. */
async function fetchArchive(target, signal) {
  const response = await fetch(PARAKEET_DOWNLOAD.url, { redirect: 'follow', signal });
  if (!response.ok || !response.body) {
    throw new Error(`the model server answered ${response.status}`);
  }
  const length = Number(response.headers.get('content-length')) || PARAKEET_DOWNLOAD.archiveBytes;
  state.total = length;
  const out = fs.createWriteStream(target);
  /* A cancelled download destroys this stream, and a write that is already on
     its way then fails. Without a listener that failure is an unhandled
     'error' event, which takes the whole process down after the cancel has
     already been reported as fine. The flag is how the loop learns to stop. */
  let streamBroken = false;
  out.on('error', () => { streamBroken = true; });
  const reader = response.body.getReader();
  let lastPublished = 0;
  try {
    for (;;) {
      if (cancelling || streamBroken) throw new Error('cancelled');
      const { done, value } = await reader.read();
      if (done) break;
      state.received += value.length;
      if (state.received > length) state.total = state.received;
      /* Four updates a second is enough for a progress bar and keeps the IPC
         channel quiet while 466 MB arrives. */
      const now = Date.now();
      if (now - lastPublished >= 250) {
        lastPublished = now;
        publish();
      }
      if (!out.write(Buffer.from(value))) {
        /* A destroy emits 'close' and never 'drain', so the wait answers to
           either: a cancel must not leave this hanging. Both listeners are
           removed when one fires, or a 466 MB download leaves thousands of
           them behind. */
        await new Promise((resolve) => {
          const settled = () => {
            out.removeListener('drain', settled);
            out.removeListener('close', settled);
            resolve();
          };
          out.once('drain', settled);
          out.once('close', settled);
        });
      }
    }
    if (streamBroken) throw new Error('cancelled');
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
  } catch (err) {
    /* A cancelled stream leaves a file half written; destroy it so the next
       attempt does not unpack a truncated archive. */
    if (!streamBroken) out.destroy();
    throw err;
  }
}

/** `tar -xjf` into the models folder. bsdtar on macOS and Windows, GNU on Linux. */
function unpack(archive, modelsDir, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn('tar', ['-xjf', archive, '-C', modelsDir], { stdio: ['ignore', 'ignore', 'pipe'], signal });
    tarChild = child;
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (err) => { tarChild = null; reject(new Error(`could not run tar: ${err.message}`)); });
    child.on('exit', (code, signalName) => {
      tarChild = null;
      if (cancelling) { reject(new Error('cancelled')); return; }
      if (code === 0) resolve();
      else reject(new Error(`tar exited ${code}${signalName ? ` (${signalName})` : ''}${stderr ? `: ${stderr.trim().split('\n').slice(-1)[0]}` : ''}`));
    });
  });
}

/** Cancel the fetch or the unpack that is running. Nothing else to cancel. */
function cancel() {
  if (state.phase !== 'downloading' && state.phase !== 'unpacking' && state.phase !== 'checking') {
    return { ok: false, error: 'No Parakeet download is running.', progress: progress() };
  }
  cancelling = true;
  state.error = '';
  try { if (controller) controller.abort(); } catch { /* already finished */ }
  try { if (tarChild) tarChild.kill('SIGTERM'); } catch { /* exited between the check and the kill */ }
  return { ok: true, progress: progress() };
}

async function downloadParakeet({ app, service }) {
  if (state.phase === 'downloading' || state.phase === 'unpacking' || state.phase === 'checking') {
    return { ok: false, error: 'The Parakeet download is already running.', progress: progress() };
  }
  const userData = app ? app.getPath('userData') : process.cwd();
  const modelsDir = path.join(userData, 'models');
  const modelDir = path.join(modelsDir, MODEL_DIR_NAME);
  if (service.status().downloaded) {
    state.phase = 'done';
    return { ok: true, alreadyInstalled: true, modelDir, progress: progress() };
  }

  reset();
  state.phase = 'checking';
  state.startedAt = Date.now();
  publish();
  const archive = path.join(os.tmpdir(), `${MODEL_DIR_NAME}.tar.bz2`);
  let unpackStarted = false;
  controller = new AbortController();

  try {
    fs.mkdirSync(modelsDir, { recursive: true });
    const space = checkSpace(modelsDir);
    if (!space.ok) throw new Error(space.error);
    state.phase = 'downloading';
    publish();
    await fetchArchive(archive, controller.signal);
    if (cancelling) throw new Error('cancelled');
    state.phase = 'unpacking';
    publish();
    unpackStarted = true;
    await unpack(archive, modelsDir, controller.signal);
    if (!service.status().downloaded) {
      throw new Error('the archive unpacked but the recogniser files are not all there');
    }
    state.phase = 'done';
    state.finishedAt = Date.now();
    publish();
    return {
      ok: true,
      modelDir,
      ms: state.finishedAt - state.startedAt,
      bytes: state.received,
      progress: progress(),
    };
  } catch (err) {
    /* A cancelled download is not a fault, and a broken one is not left on
       disk for the recogniser to open: a folder that unpacked part way is
       removed, so the next attempt starts from nothing. */
    const cancelled = cancelling || /cancelled|aborted/i.test(err.message);
    try {
      if (unpackStarted && !service.status().downloaded) fs.rmSync(modelDir, { recursive: true, force: true });
    } catch { /* the folder is gone or unreadable; either way nothing to keep */ }
    state.finishedAt = Date.now();
    if (cancelled) {
      state.phase = 'cancelled';
      state.error = '';
      publish();
      return { ok: false, cancelled: true, error: 'The Parakeet download was cancelled.', progress: progress() };
    }
    state.phase = 'error';
    state.error = err.message;
    publish();
    return { ok: false, error: `Parakeet could not be downloaded: ${err.message}`, progress: progress() };
  } finally {
    controller = null;
    tarChild = null;
    cancelling = false;
    try { fs.rmSync(archive, { force: true }); } catch { /* nothing written */ }
  }
}

module.exports = {
  downloadParakeet,
  cancel,
  progress,
  checkSpace,
  setProgressListener,
  PARAKEET_ARCHIVE: PARAKEET_DOWNLOAD,
  state,
};
