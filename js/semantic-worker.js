/**
 * Endless Treasure - Local Semantic Search Worker
 *
 * Runs a quantised MiniLM sentence encoder (transformers.js + ONNX Runtime
 * Web) against the precomputed BSB verse vectors that live beside the app in
 * ml/. Everything is same-origin and offline after first load: no API keys,
 * no remote model host, no telemetry.
 *
 * Protocol:
 *   in  { type: 'init' }
 *       -> { type: 'progress', stage: 'model'|'vectors', loaded, total }
 *       -> { type: 'ready' } | { type: 'init-error', message }
 *   in  { type: 'search', id, text }
 *       -> { type: 'result', id, ids: ArrayBuffer(i32), scores: ArrayBuffer(f32), sims: ArrayBuffer(i16) }
 *          sims holds every verse's cosine similarity to the seed, scaled by 32767.
 *       -> { type: 'search-error', id, message }
 */
'use strict';

const ML_ROOT = new URL('../ml/', self.location.href).href;
const TOP_K = 60;
const MAX_TOKENS = 128;

import { pipeline, env } from '../ml/vendor/transformers.min.js';

// Same-origin assets only. The app falls back to lexical search on any error.
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = ML_ROOT;       // model id 'model' -> ml/model/...
env.useBrowserCache = false;        // the service worker owns ml/ caching
if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = ML_ROOT + 'vendor/';
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
}

let extractor = null;
let vectors = null;   // Int8Array, count * dims
let scales = null;    // Float32Array, count
let dims = 0;
let count = 0;
let initPromise = null;

function post(msg, transfer) {
  self.postMessage(msg, transfer || []);
}

function progress(stage, loaded, total) {
  post({ type: 'progress', stage, loaded: loaded || 0, total: total || 0 });
}

async function fetchBuffer(url, onProgress) {
  const res = await fetch(url, { cache: 'force-cache' });
  if (!res.ok) throw new Error(url.split('/').pop() + ': HTTP ' + res.status);
  const total = +res.headers.get('Content-Length') || 0;
  if (!res.body || !res.body.getReader) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) break;
    chunks.push(step.value);
    loaded += step.value.byteLength;
    if (onProgress) onProgress(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out.buffer;
}

// Verify the matrices we map directly against the manifest's SHA-256 when
// SubtleCrypto is available (https or localhost). Plain-http contexts skip it.
async function verifyManifestFile(buf, manifest, name) {
  const meta = manifest && manifest.files && manifest.files[name];
  if (!meta) throw new Error('manifest is missing ' + name);
  if (buf.byteLength !== meta.bytes) throw new Error(name + ': size mismatch');
  if (!self.crypto || !self.crypto.subtle || !meta.sha256) return;
  const digest = await crypto.subtle.digest('SHA-256', buf);
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== meta.sha256) throw new Error(name + ': checksum mismatch');
}

async function loadModel() {
  if (extractor) return;
  const perFile = new Map();
  const progressCallback = p => {
    if (!p || !p.file) return;
    if (p.status === 'progress' && p.total) {
      perFile.set(p.file, Math.max(0, Math.min(1, p.loaded / p.total)));
    } else if (p.status === 'done') {
      perFile.set(p.file, 1);
    } else {
      return;
    }
    let sum = 0;
    for (const v of perFile.values()) sum += v;
    progress('model', Math.round(100 * sum / Math.max(1, perFile.size)), 100);
  };
  extractor = await pipeline('feature-extraction', 'model', {
    quantized: true,
    progress_callback: progressCallback
  });
  // The lab embeds with max_seq_length = 128; keep the browser encoder aligned.
  if (extractor.tokenizer) extractor.tokenizer.model_max_length = MAX_TOKENS;
  progress('model', 100, 100);
}

function init() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const res = await fetch(ML_ROOT + 'manifest.json', { cache: 'force-cache' });
    if (!res.ok) throw new Error('manifest.json: HTTP ' + res.status);
    const manifest = await res.json();
    dims = manifest.dims;
    count = manifest.count;
    if (dims !== 384 || count !== 31102) throw new Error('unexpected manifest shape');
    await loadModel();
    progress('vectors', 0, 100);
    const vBuf = await fetchBuffer(ML_ROOT + 'bsb-int8.bin', (l, t) => progress('vectors', l, t));
    const sBuf = await fetchBuffer(ML_ROOT + 'bsb-scales.bin');
    if (vBuf.byteLength !== count * dims) throw new Error('verse vector size mismatch');
    if (sBuf.byteLength !== count * 4) throw new Error('verse scale size mismatch');
    progress('vectors', 100, 100);
    await verifyManifestFile(vBuf, manifest, 'bsb-int8.bin');
    await verifyManifestFile(sBuf, manifest, 'bsb-scales.bin');
    vectors = new Int8Array(vBuf);
    scales = new Float32Array(sBuf);
  })();
  return initPromise;
}

function topK(q) {
  const N = count, D = dims;
  const sims = new Float32Array(N);
  const all = new Int16Array(N);
  for (let i = 0, base = 0; i < N; i++, base += D) {
    let s = 0;
    for (let j = 0; j < D; j++) s += q[j] * vectors[base + j];
    const sim = s * scales[i];
    sims[i] = sim;
    // Cosine similarities are in [-1, 1]; keep a compact copy for the walk so
    // the app can test every candidate step without calling the model again.
    const clamped = sim > 1 ? 1 : (sim < -1 ? -1 : sim);
    all[i] = Math.round(clamped * 32767);
  }
  const order = new Int32Array(N);
  for (let i = 0; i < N; i++) order[i] = i;
  order.sort((a, b) => (sims[b] - sims[a]) || (a - b));
  const k = Math.min(TOP_K, N);
  const ids = new Int32Array(k), scores = new Float32Array(k);
  for (let i = 0; i < k; i++) {
    ids[i] = order[i];
    scores[i] = sims[order[i]];
  }
  return { ids, scores, sims: all };
}

self.onmessage = async e => {
  const msg = e.data || {};
  if (msg.type === 'init') {
    try {
      await init();
      post({ type: 'ready' });
    } catch (err) {
      post({ type: 'init-error', message: String((err && err.message) || err) });
    }
    return;
  }
  if (msg.type === 'search') {
    try {
      await init();
      const text = String(msg.text || '').trim();
      if (!text) throw new Error('empty note');
      const out = await extractor(text, { pooling: 'mean', normalize: true });
      const q = out.data;
      if (!q || q.length !== dims) throw new Error('unexpected embedding shape');
      const { ids, scores, sims } = topK(q);
      post({ type: 'result', id: msg.id, ids: ids.buffer, scores: scores.buffer, sims: sims.buffer },
        [ids.buffer, scores.buffer, sims.buffer]);
    } catch (err) {
      post({ type: 'search-error', id: msg.id, message: String((err && err.message) || err) });
    }
  }
};
