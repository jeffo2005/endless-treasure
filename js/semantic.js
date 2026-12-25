/**
 * Endless Treasure - Semantic Search Facade
 *
 * Thin main-thread wrapper around js/semantic-worker.js. Keeps one worker
 * alive across seeds, caches note -> verse rankings plus the last couple of
 * full similarity strips, and reports idle / loading / ready / error so the
 * UI can fall back to lexical search.
 *
 * Everything runs on the device. See js/semantic-worker.js for the model.
 */
(function () {
  'use strict';

  const WORKER_URL = 'js/semantic-worker.js';
  const CACHE_MAX = 64;
  const SIM_CACHE_MAX = 2;   // full 31,102-verse strips (~61 KiB each)

  let worker = null;
  let state = 'idle';        // idle | loading | ready | error
  let lastError = '';
  let lastProgress = null;   // { stage, loaded, total }
  let seq = 0;
  let initPromise = null;
  let initResolve = null;
  let initReject = null;
  const pending = new Map();
  const cache = new Map();
  const simCache = new Map();
  const listeners = new Set();

  function supported() {
    return typeof Worker !== 'undefined' && location.protocol !== 'file:';
  }

  function snapshot() {
    return {
      state,
      error: lastError,
      progress: lastProgress ? { stage: lastProgress.stage, loaded: lastProgress.loaded, total: lastProgress.total } : null
    };
  }

  function emit() {
    const s = snapshot();
    for (const fn of listeners) {
      try { fn(s); } catch (e) {}
    }
  }

  function clearInit() {
    initPromise = null;
    initResolve = null;
    initReject = null;
  }

  function fail(reason) {
    const err = reason instanceof Error ? reason : new Error(String(reason || 'Semantic search failed'));
    lastError = err.message;
    state = 'error';
    const rejectInit = initReject;
    clearInit();
    const waiting = [...pending.values()];
    pending.clear();
    for (const p of waiting) {
      try { p.reject(err); } catch (e) {}
    }
    if (rejectInit) rejectInit(err);
    if (worker) {
      try { worker.terminate(); } catch (e) {}
      worker = null;
    }
    emit();
  }

  function spawn() {
    const w = new Worker(WORKER_URL, { type: 'module' });
    w.onmessage = ev => {
      if (worker !== w) return;
      const m = ev.data || {};
      if (m.type === 'progress') {
        lastProgress = { stage: m.stage || 'model', loaded: m.loaded || 0, total: m.total || 0 };
        emit();
        return;
      }
      if (m.type === 'ready') {
        state = 'ready';
        lastError = '';
        lastProgress = null;
        const resolveInit = initResolve;
        clearInit();
        if (resolveInit) resolveInit(snapshot());
        emit();
        return;
      }
      if (m.type === 'init-error') {
        fail(new Error(m.message || 'Semantic model failed to load'));
        return;
      }
      if (m.type === 'result') {
        const p = pending.get(m.id);
        if (!p) return;
        pending.delete(m.id);
        p.resolve({
          ids: Array.from(new Int32Array(m.ids)),
          scores: Array.from(new Float32Array(m.scores)),
          sims: m.sims ? new Int16Array(m.sims) : null
        });
        return;
      }
      if (m.type === 'search-error') {
        const p = pending.get(m.id);
        if (!p) return;
        pending.delete(m.id);
        p.reject(new Error(m.message || 'Semantic search failed'));
      }
    };
    w.onerror = ev => {
      if (worker !== w) return;
      if (ev && ev.preventDefault) ev.preventDefault();
      fail(new Error((ev && ev.message) || 'Semantic worker failed to start'));
    };
    worker = w;
  }

  function enable() {
    if (!supported()) {
      lastError = 'Semantic Jumps need the app served over http(s) and Web Workers. This seed used Lexical Jumps.';
      state = 'error';
      emit();
      return Promise.reject(new Error(lastError));
    }
    if (state === 'ready') return Promise.resolve(snapshot());
    if (initPromise) return initPromise;
    state = 'loading';
    lastError = '';
    lastProgress = null;
    if (!worker) spawn();
    initPromise = new Promise((resolve, reject) => {
      initResolve = resolve;
      initReject = reject;
      worker.postMessage({ type: 'init' });
    });
    emit();
    return initPromise;
  }

  function search(text) {
    const key = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!key) return Promise.resolve({ ids: [], scores: [], sims: null });
    if (cache.has(key) && simCache.has(key)) {
      const top = cache.get(key);
      return Promise.resolve({ ids: top.ids, scores: top.scores, sims: simCache.get(key) });
    }
    return enable().then(() => new Promise((resolve, reject) => {
      if (!worker || state !== 'ready') {
        reject(new Error(lastError || 'Semantic search is not ready'));
        return;
      }
      const id = ++seq;
      pending.set(id, {
        resolve: value => {
          if (!cache.has(key) && cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
          cache.set(key, { ids: value.ids, scores: value.scores });
          if (value.sims) {
            if (!simCache.has(key) && simCache.size >= SIM_CACHE_MAX) simCache.delete(simCache.keys().next().value);
            simCache.set(key, value.sims);
          }
          resolve(value);
        },
        reject
      });
      worker.postMessage({ type: 'search', id, text: key });
    }));
  }

  function onStatus(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  window.ETSemantic = {
    supported,
    enable,
    search,
    status: snapshot,
    onStatus
  };
})();
