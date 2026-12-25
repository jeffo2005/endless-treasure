/**
 * Endless Treasure - Core Application Logic
 *
 * Implements:
 * - KJV/BSB scripture traversal and verse reference parsing
 * - Inverted full-text topic search with stemming and IDF weighting
 * - Personalized PageRank (PPR) over the Treasury of Scripture Knowledge (TSK) graph
 * - Strong's concordance original language word studies
 * - Browser SpeechSynthesis (TTS) playback engine and MediaSession integration
 * - Responsive UI event listeners, dials, and theme management
 */

(function() {
  'use strict';

  // 1. Verify Data Dependencies
  if (typeof window.G === 'undefined' || typeof window.SW === 'undefined') {
    console.error('Endless Treasure: Required data (G or SW) is not loaded.');
    const note = document.getElementById('seedNote');
    if (note) {
      note.textContent = 'Error: Bible data could not be loaded. Please ensure data.js is loaded.';
    }
    return;
  }

  const G = window.G;
  const SW = window.SW;
  const BOOKS = G.books, CH = G.chap, TEXT = G.text, ADJ = G.adj;

  // Reading translation. The journey engine (TEXT, TSK graph, Strong's,
  // scope filters) always stays on the KJV verse index; VTEXT is only what we
  // display and read aloud. Swapping translations never moves the verse index.
  let VTEXT = TEXT;
  let BIBLE = 'kjv';
  let BSB = null;
  let bibleLoad = null;
  let bibleChoice = 0;
  const BIBLES = {
    kjv: { short: 'KJV', name: 'King James Version', album: 'King James Bible' },
    bsb: { short: 'BSB', name: 'Berean Standard Bible', album: 'Berean Standard Bible' }
  };

  // Chapter verse offsets and lookup index
  const chapStart = new Int32Array(CH.length);
  const chapIdx = new Map();
  (() => {
    let c = 0;
    CH.forEach((x, k) => {
      chapStart[k] = c;
      c += x[2];
      chapIdx.set(x[0] + ':' + x[1], k);
    });
  })();

  function chapOf(i) {
    let lo = 0, hi = CH.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (chapStart[m] <= i) lo = m;
      else hi = m - 1;
    }
    return lo;
  }

  function spanOf(i, n) {
    const k = chapOf(i);
    return Math.max(1, Math.min(n, CH[k][2] - (i - chapStart[k])));
  }

  function refOf(i, n = 1) {
    const k = chapOf(i), v = i - chapStart[k] + 1, nn = spanOf(i, n);
    return BOOKS[CH[k][0]] + ' ' + CH[k][1] + ':' + v + (nn > 1 ? '–' + (v + nn - 1) : '');
  }

  function spokenRef(i, n = 1) {
    const k = chapOf(i), v = i - chapStart[k] + 1, nn = spanOf(i, n);
    return BOOKS[CH[k][0]] + ' ' + CH[k][1] + (nn > 1 ? ', verses ' + v + ' to ' + (v + nn - 1) : ', verse ' + v);
  }

  /* ---------- Reference Parsing ---------- */
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const ALIAS = {
    jn: 'John', mt: 'Matthew', mk: 'Mark', lk: 'Luke', ps: 'Psalms', psalm: 'Psalms', pss: 'Psalms',
    phm: 'Philemon', php: 'Philippians', jas: 'James', jm: 'James', sos: 'Song of Solomon',
    song: 'Song of Solomon', songofsongs: 'Song of Solomon', rev: 'Revelation', dt: 'Deuteronomy',
    jdg: 'Judges', jud: 'Jude', gen: 'Genesis', ex: 'Exodus', num: 'Numbers', josh: 'Joshua',
    prov: 'Proverbs', pr: 'Proverbs', eccl: 'Ecclesiastes', isa: 'Isaiah', heb: 'Hebrews',
    rom: 'Romans', gal: 'Galatians', eph: 'Ephesians', col: 'Colossians', tit: 'Titus',
    mal: 'Malachi', zech: 'Zechariah', '1co': '1 Corinthians', '2co': '2 Corinthians',
    '1th': '1 Thessalonians', '2th': '2 Thessalonians', '1ti': '1 Timothy', '2ti': '2 Timothy',
    '1pe': '1 Peter', '2pe': '2 Peter', '1jn': '1 John', '2jn': '2 John', '3jn': '3 John'
  };
  const ROMAN = { i: '1', ii: '2', iii: '3' };

  function findBook(key, allowPrefix) {
    const names = BOOKS.map(b => norm(b));
    let k = names.indexOf(key);
    if (k >= 0) return k;
    const al = ALIAS[key];
    if (al) return BOOKS.indexOf(al);
    if (allowPrefix && key.length >= 2) {
      k = names.findIndex(n => n.startsWith(key));
      if (k >= 0) return k;
    }
    return -1;
  }

  const REF_RE = /^\s*(?:(1|2|3)\s*|(iii|ii|i)\s+)?([a-z]+(?:\s+of\s+[a-z]+)?)\.?\s*(?:(\d+)(?:\s*[:.]\s*(\d+)(?:\s*[-–]\s*(\d+))?)?)?\s*$/i;

  function parseRef(q) {
    const m = REF_RE.exec(q);
    if (!m) return null;
    const pre = m[1] || m[2];
    const num = pre ? (ROMAN[pre.toLowerCase()] || pre) : '';
    const key = num + norm(m[3]);
    const hasCh = m[4] != null;
    const b = findBook(key, hasCh);
    if (b < 0) return null;
    const ch = hasCh ? +m[4] : 1;
    const k = chapIdx.get(b + ':' + ch);
    if (k == null) return { error: BOOKS[b] + ' has no chapter ' + ch + '.' };
    const v = m[5] ? +m[5] : 1;
    if (v < 1 || v > CH[k][2]) return { error: BOOKS[b] + ' ' + ch + ' has no verse ' + v + '.' };
    if (m[6] && +m[6] < v) return { error: 'The end verse must come after the start verse.' };
    if (m[6] && +m[6] > CH[k][2]) return { error: BOOKS[b] + ' ' + ch + ' has no verse ' + m[6] + '.' };
    const i = chapStart[k] + v - 1;
    const n = m[6] ? +m[6] - v + 1 : 1;
    return { i, n: spanOf(i, n), label: refOf(i, n), chapterOnly: !m[5] };
  }

  /* ---------- Word Index & Stemming ---------- */
  const STOP = new Set('the and of to a an in that is for with on about verses verse bible scripture scriptures what why how does do from by as it its be are was were this those these me my i you your our us find show play read tell'.split(' '));

  function stem(w) {
    w = w.toLowerCase();
    for (const s of ['ness', 'ing', 'eth', 'est', 'ed', 'es', 'en', 'ful', 's']) {
      if (w.length > s.length + 2 && w.endsWith(s)) {
        w = w.slice(0, -s.length);
        break;
      }
    }
    return w.length > 3 && w.endsWith('e') ? w.slice(0, -1) : w;
  }

  let IDX = null;
  function buildIndex() {
    const ids = new Map(), names = [], post = [], vstems = new Array(TEXT.length), surf = [];
    for (let i = 0; i < TEXT.length; i++) {
      const seen = [];
      for (const t of TEXT[i].toLowerCase().match(/[a-z]+/g) || []) {
        const s = stem(t);
        let id = ids.get(s);
        if (id === undefined) {
          id = names.length;
          ids.set(s, id);
          names.push(s);
          post.push([]);
          surf.push(new Map());
        }
        if (seen.indexOf(id) < 0) {
          seen.push(id);
          post[id].push(i);
        }
        const m = surf[id];
        m.set(t, (m.get(t) || 0) + 1);
      }
      vstems[i] = seen;
    }
    const N = TEXT.length, idf = new Float64Array(names.length);
    for (let id = 0; id < names.length; id++) {
      idf[id] = Math.log(N / post[id].length);
    }
    IDX = { ids, names, post, vstems, idf, surf };
  }

  function topSurface(id) {
    const m = IDX.surf[id];
    if (!m || !m.size) return IDX.names[id];
    let best = '', bestN = 0;
    for (const [w, n] of m) {
      if (n > bestN) { best = w; bestN = n; }
    }
    return best;
  }

  function lcs(a, b) {
    let best = 0;
    const dp = new Array(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
      let prev = 0;
      for (let j = 1; j <= b.length; j++) {
        const tmp = dp[j];
        dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : 0;
        if (dp[j] > best) best = dp[j];
        prev = tmp;
      }
    }
    return best;
  }

  function suggestTerms(q) {
    if (!IDX) buildIndex();
    const st = stem(q.toLowerCase().replace(/[^a-z]/g, ''));
    if (!st) return [];
    const out = [];
    for (let id = 0; id < IDX.names.length; id++) {
      const s = IDX.names[id], df = IDX.post[id].length;
      if (s.length < 4 || df < 2) continue;
      const L = lcs(st, s);
      const cov = L / Math.max(st.length, s.length);
      const revPref = st.startsWith(s) ? 0.85 : 0;
      if (L < 4 && !revPref) continue;
      const score = Math.max(cov, revPref) * (1 + Math.log(df) / 8);
      out.push({ stem: s, score, df, surface: topSurface(id) });
    }
    out.sort((a, b) => b.score - a.score);
    const seen = new Set(), res = [];
    for (const x of out) {
      if (seen.has(x.stem)) continue;
      seen.add(x.stem);
      res.push(x.surface + ' · ' + x.df + ' verses');
      if (res.length === 5) break;
    }
    return res;
  }

  function searchTopic(q, limit = 40) {
    if (!IDX) buildIndex();
    const terms = [...new Set((q.toLowerCase().match(/[a-z]+/g) || []).filter(w => !STOP.has(w)).map(stem))];
    const match = new Map();
    if (!terms.length) return { ids: [], terms, match };

    const hits = new Map();
    terms.forEach((t, ti) => {
      const tid = IDX.ids.get(t), matched = [];
      if (tid !== undefined) matched.push(tid);
      if (t.length >= 5) {
        for (const [s, id] of IDX.ids) {
          if (id !== tid && s.length <= t.length + 2 && s.startsWith(t) && matched.length < 12) {
            matched.push(id);
          }
        }
      }
      for (const id of matched) {
        const exact = id === tid;
        match.set(id, Math.max(match.get(id) || 0, exact ? 1 : 0.4));
        const w = IDX.idf[id] * (exact ? 1 : 0.4);
        for (const v of IDX.post[id]) {
          const h = hits.get(v) || { score: 0, mask: 0 };
          h.score += w;
          h.mask |= 1 << ti;
          hits.set(v, h);
        }
      }
    });

    const out = [];
    for (const [v, h] of hits) {
      let cov = 0;
      for (let m = h.mask; m; m &= m - 1) cov++;
      const deg = ADJ[v].length / 3;
      out.push([v, h.score * (1 + 0.8 * (cov - 1)) * (1 + Math.log(1 + deg) / 5) / (1 + TEXT[v].length / 350)]);
    }
    out.sort((a, b) => b[1] - a[1]);
    return { ids: out.slice(0, limit).map(x => x[0]), terms, match };
  }

  /* ---------- Advanced Search (boolean word/phrase/reference matches) ---------- */
  // Advanced search is a hard search: the query evaluates to an exact set of
  // verses, and the journey loops through that set like a root-word playlist.
  // It never follows cross-references or reads on outside the result set.
  let SURF = null, SURF_WORDS = null, ALL_VERSES = null;
  const PHRASE_CACHE = new Map();

  function buildSurfaceIndex() {
    if (SURF) return;
    SURF = new Map();
    for (let v = 0; v < TEXT.length; v++) {
      const seen = new Set();
      for (const w of TEXT[v].toLowerCase().match(/[a-z]+/g) || []) {
        if (seen.has(w)) continue;
        seen.add(w);
        let a = SURF.get(w);
        if (!a) SURF.set(w, a = []);
        a.push(v);
      }
    }
    SURF_WORDS = Array.from(SURF.keys());
  }

  const searchEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function wildcardRegex(term) {
    const body = term.split('*').map(searchEsc).join('.+');
    return new RegExp('^' + body + '$');
  }

  function termVerses(term) {
    buildSurfaceIndex();
    const out = new Set();
    if (term.indexOf('*') >= 0) {
      const re = wildcardRegex(term);
      for (const w of SURF_WORDS) {
        if (!re.test(w)) continue;
        for (const v of SURF.get(w)) out.add(v);
      }
      return out;
    }
    for (const v of SURF.get(term) || []) out.add(v);
    return out;
  }

  function phraseVerses(phrase) {
    const words = phrase.toLowerCase().match(/[a-z]+/g) || [];
    if (!words.length) return new Set();
    const key = words.join(' ');
    const cached = PHRASE_CACHE.get(key);
    if (cached) return new Set(cached);
    buildSurfaceIndex();
    const posts = words.map(w => SURF.get(w) || []);
    if (posts.some(a => !a.length)) {
      PHRASE_CACHE.set(key, []);
      return new Set();
    }
    let pivot = posts[0];
    for (const a of posts) if (a.length < pivot.length) pivot = a;
    const out = new Set();
    for (const v of pivot) {
      const toks = TEXT[v].toLowerCase().match(/[a-z]+/g) || [];
      for (let i = 0; i + words.length <= toks.length; i++) {
        let ok = true;
        for (let k = 0; k < words.length; k++) {
          if (toks[i + k] !== words[k]) { ok = false; break; }
        }
        if (ok) { out.add(v); break; }
      }
    }
    PHRASE_CACHE.set(key, Array.from(out));
    return out;
  }

  function refVerses(r) {
    const out = new Set();
    if (r.chapterOnly) {
      const k = chapOf(r.i);
      for (let v = 0; v < CH[k][2]; v++) out.add(chapStart[k] + v);
    } else {
      for (let k = 0; k < r.n; k++) out.add(r.i + k);
    }
    return out;
  }

  function allVerses() {
    if (!ALL_VERSES) {
      ALL_VERSES = new Set();
      for (let v = 0; v < TEXT.length; v++) ALL_VERSES.add(v);
    }
    return ALL_VERSES;
  }

  function unionSets(a, b) {
    const out = new Set(a);
    for (const v of b) out.add(v);
    return out;
  }

  function intersectSets(a, b) {
    const small = a.size <= b.size ? a : b;
    const big = small === a ? b : a;
    const out = new Set();
    for (const v of small) if (big.has(v)) out.add(v);
    return out;
  }

  function differenceSets(a, b) {
    const out = new Set();
    for (const v of a) if (!b.has(v)) out.add(v);
    return out;
  }

  function isAdvancedQuery(q) {
    const s = String(q || '');
    if (/["“”]/.test(s)) return true;
    if (s.indexOf('*') >= 0) return true;
    if (/[()]/.test(s)) return true;
    return /(^|[^A-Za-z])(AND|OR|NOT)([^A-Za-z]|$)/.test(s);
  }

  // References inside an expression need a chapter number. Bare book names
  // (James, John) stay words, so "James NOT John" behaves like BLB's example.
  const REF_OPERAND_RE = /^(?:(?:[1-3]|I{1,3})\s+)?(?:[A-Za-z]+(?:\s+of\s+[A-Za-z]+)?)\.?\s+\d{1,3}(?:\s*[:.]\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?)?/;

  function searchError(message) {
    const err = new Error(message);
    err.isSearchError = true;
    return err;
  }

  function tokenizeSearch(q) {
    const s = String(q || '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    const tokens = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '(') { tokens.push({ t: '(' }); i++; continue; }
      if (c === ')') { tokens.push({ t: ')' }); i++; continue; }
      if (c === '"') {
        const j = s.indexOf('"', i + 1);
        if (j < 0) throw searchError('Unclosed quotation mark. Add a closing " to finish the phrase.');
        const phrase = s.slice(i + 1, j).trim();
        if (!phrase) throw searchError('Quoted phrases need at least one word.');
        tokens.push({ t: 'phrase', v: phrase });
        i = j + 1;
        continue;
      }
      const rest = s.slice(i);
      const rm = REF_OPERAND_RE.exec(rest);
      if (rm) {
        const raw = rm[0].trim();
        const r = parseRef(raw);
        if (r && r.error) throw searchError(r.error);
        if (r) {
          tokens.push({ t: 'ref', r, v: raw });
          i += rm[0].length;
          continue;
        }
      }
      const wm = /^[^\s()"]+/.exec(rest);
      const raw = wm[0];
      if (raw === 'AND' || raw === 'OR' || raw === 'NOT') {
        tokens.push({ t: raw.toLowerCase() });
      } else if (/^[+;]+$/.test(raw)) {
        throw searchError('Advanced search uses AND, OR, and NOT. The + and ; separators are for compound seeds and cannot be mixed with advanced search.');
      } else {
        const cleaned = raw.replace(/[^A-Za-z*]/g, '').replace(/\*+/g, '*').toLowerCase();
        if (!cleaned) { i += raw.length; continue; }
        if (!cleaned.replace(/\*/g, '')) throw searchError('A wildcard needs letters around it, such as sincer*.');
        tokens.push({ t: 'term', v: cleaned });
      }
      i += raw.length;
    }
    return tokens;
  }

  function parseSearch(tokens) {
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    function parseOr() {
      let node = parseAnd();
      while (peek() && peek().t === 'or') {
        next();
        node = { t: 'or', a: node, b: parseAnd() };
      }
      return node;
    }

    function parseAnd() {
      let node = parseNot();
      for (;;) {
        const p = peek();
        if (!p) break;
        if (p.t === 'and') { next(); node = { t: 'and', a: node, b: parseNot() }; continue; }
        if (p.t === 'or' || p.t === ')') break;
        node = { t: 'and', a: node, b: parseNot() };
      }
      return node;
    }

    function parseNot() {
      if (peek() && peek().t === 'not') {
        next();
        return { t: 'not', a: parseNot() };
      }
      return parsePrimary();
    }

    function parsePrimary() {
      const p = next();
      if (!p) throw searchError('Expected a search term.');
      if (p.t === '(') {
        const node = parseOr();
        if (!peek() || peek().t !== ')') throw searchError('Unbalanced parentheses. Add a closing ) for each opening (');
        next();
        return node;
      }
      if (p.t === ')') throw searchError('Unexpected closing parenthesis.');
      if (p.t === 'and' || p.t === 'or' || p.t === 'not') {
        throw searchError('Expected a search term before ' + p.t.toUpperCase() + '.');
      }
      if (p.t === 'term') return { t: 'term', v: p.v };
      if (p.t === 'phrase') return { t: 'phrase', v: p.v };
      if (p.t === 'ref') return { t: 'ref', r: p.r };
      throw searchError('That search expression could not be read.');
    }

    const ast = parseOr();
    if (pos < tokens.length) {
      if (tokens[pos].t === ')') throw searchError('Unbalanced parentheses.');
      throw searchError('Unexpected text in the search expression.');
    }
    return ast;
  }

  function evalSearch(node) {
    if (!node) return new Set();
    if (node.t === 'and') return intersectSets(evalSearch(node.a), evalSearch(node.b));
    if (node.t === 'or') return unionSets(evalSearch(node.a), evalSearch(node.b));
    if (node.t === 'not') return differenceSets(allVerses(), evalSearch(node.a));
    if (node.t === 'phrase') return phraseVerses(node.v);
    if (node.t === 'ref') return refVerses(node.r);
    return termVerses(node.v);
  }

  function runSearch(q) {
    let tokens;
    try {
      tokens = tokenizeSearch(q);
      if (!tokens.length) throw searchError('Type a word, phrase, reference, or boolean expression.');
      return { matches: evalSearch(parseSearch(tokens)) };
    } catch (e) {
      return { error: e.isSearchError ? e.message : 'That search could not be read.' };
    }
  }

  /* ---------- Link Graph & Personalized PageRank ---------- */
  let GR = null, INADJ = null;
  function buildGraph() {
    const N = TEXT.length, deg = new Int32Array(N);
    INADJ = Array.from({ length: N }, () => []);
    for (let u = 0; u < N; u++) {
      const e = ADJ[u];
      for (let k = 0; k < e.length; k += 3) {
        deg[u]++;
        deg[e[k]]++;
        INADJ[e[k]].push(u, e[k + 2]);
      }
    }
    const off = new Int32Array(N + 1);
    for (let u = 0; u < N; u++) off[u + 1] = off[u] + deg[u];
    const fill = off.slice(0, N), to = new Int32Array(off[N]), w = new Float32Array(off[N]), tw = new Float64Array(N);
    for (let u = 0; u < N; u++) {
      const e = ADJ[u];
      for (let k = 0; k < e.length; k += 3) {
        const t = e[k], ww = Math.log(1 + e[k + 2]);
        to[fill[u]] = t; w[fill[u]++] = ww; tw[u] += ww;
        to[fill[t]] = u; w[fill[t]++] = ww; tw[t] += ww;
      }
    }
    GR = { off, to, w, tw };
  }

  function ppr(seedList, alpha = 0.25, iters = 25) {
    if (!GR) buildGraph();
    const N = TEXT.length, { off, to, w, tw } = GR;
    const s = new Float64Array(N);
    let tot = 0;
    for (const [v, x] of seedList) { s[v] += x; tot += x; }
    for (const [v] of seedList) s[v] /= tot;
    let p = Float64Array.from(s), q = new Float64Array(N);
    for (let it = 0; it < iters; it++) {
      q.fill(0);
      for (let u = 0; u < N; u++) {
        const pu = p[u];
        if (pu === 0 || tw[u] === 0) continue;
        const m = pu * (1 - alpha) / tw[u];
        for (let k = off[u]; k < off[u + 1]; k++) q[to[k]] += m * w[k];
      }
      let sum = 0;
      for (let v = 0; v < N; v++) sum += q[v];
      const rest = 1 - sum;
      for (const [v] of seedList) q[v] += s[v] * rest;
      const t = p; p = q; q = t;
    }
    return p;
  }

  /* ---------- The Anchor: On-Topic Scoring ---------- */
  function buildAnchor(seedList, profile, semSims) {
    if (!IDX) buildIndex();
    const N = TEXT.length;
    const seedSet = new Set(seedList.map(x => x[0]));
    const pos = new Int32Array(N), rel = new Float64Array(N);
    // Semantic anchors use the seed's similarity to every verse as the primary
    // ranking. Top-60 seeds lead, then the rest follow similarity order, so the
    // existing focus-pool gate keeps TSK steps near the seed's meaning.
    if (semSims && semSims.length === N) {
      const order = Array.from({ length: N }, (_, i) => i).sort((a, b) =>
        (seedSet.has(b) - seedSet.has(a)) || (semSims[b] - semSims[a]) || (a - b));
      order.forEach((v, k) => {
        pos[v] = k;
        rel[v] = 40 / (40 + k);
      });
      return { order, pos, rel, sem: true };
    }
    const p = ppr(seedList), tw = GR.tw;
    const graphScore = new Float64Array(N);
    for (let v = 0; v < N; v++) graphScore[v] = p[v] / Math.sqrt(tw[v] + 1);
    const wordScore = new Float64Array(N);
    for (const [id, wt] of profile) {
      if (IDX.post[id].length > 3000) continue;
      const x = wt * IDX.idf[id];
      for (const v of IDX.post[id]) wordScore[v] += x;
    }
    for (let v = 0; v < N; v++) wordScore[v] /= Math.sqrt(IDX.vstems[v].length + 3);
    const rank = arr => {
      const idx = Int32Array.from({ length: N }, (_, i) => i).sort((a, b) => arr[b] - arr[a]);
      const r = new Int32Array(N);
      for (let k = 0; k < N; k++) r[idx[k]] = k;
      return r;
    };
    const r1 = rank(graphScore), r2 = rank(wordScore);
    const f = new Float64Array(N);
    let fmax = 0;
    for (let v = 0; v < N; v++) {
      f[v] = 1 / (40 + Math.max(r1[v], Math.min(r2[v], 4000)));
      if (f[v] > fmax) fmax = f[v];
    }
    const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => (seedSet.has(b) - seedSet.has(a)) || f[b] - f[a]);
    order.forEach((v, k) => {
      pos[v] = k;
      rel[v] = seedSet.has(v) ? 1 : Math.min(1, f[v] / fmax);
    });
    return { order, pos, rel };
  }

  function anchorFromTopic(res) {
    if (!IDX) buildIndex();
    const seedList = res.ids.map((v, k) => [v, 1 / (1 + k / 8)]);
    if (res.semantic && res.sims && res.sims.length === TEXT.length) {
      return buildAnchor(seedList, null, res.sims);
    }
    const prof = new Map();
    for (const [id, m] of res.match) prof.set(id, 3 * m);
    res.ids.slice(0, 25).forEach((v, k) => {
      const x = 0.35 / (1 + k / 8);
      for (const id of IDX.vstems[v]) prof.set(id, (prof.get(id) || 0) + x);
    });
    return buildAnchor(seedList, prof);
  }

  function anchorFromRef(i, n, wholeChapter) {
    if (!IDX) buildIndex();
    const seedV = [];
    if (wholeChapter) {
      const k = chapOf(i);
      for (let v = 0; v < Math.min(CH[k][2], 40); v++) seedV.push(chapStart[k] + v);
    } else {
      for (let k = 0; k < n; k++) seedV.push(i + k);
    }
    const prof = new Map();
    const bump = (v, x) => {
      for (const id of IDX.vstems[v]) prof.set(id, (prof.get(id) || 0) + x);
    };
    for (const v of seedV) {
      bump(v, 1);
      const e = ADJ[v];
      for (let k = 0; k < Math.min(e.length, 18); k += 3) bump(e[k], 0.25);
    }
    return buildAnchor(seedV.map(v => [v, 1]), prof);
  }

  // A selected part of a verse becomes an anchor at that verse: the source
  // verse seeds the walk, while the chosen words shape its relevance profile.
  function phraseSeedTerms(phrase) {
    return [...new Set((String(phrase || '').toLowerCase().match(/[a-z]+/g) || [])
      .filter(w => w.length > 1 && !STOP.has(w))
      .map(stem))];
  }

  function phraseProfile(phrase) {
    if (!IDX) buildIndex();
    const prof = new Map();
    for (const t of phraseSeedTerms(phrase)) {
      const tid = IDX.ids.get(t);
      if (tid !== undefined) prof.set(tid, Math.max(prof.get(tid) || 0, 3));
      if (t.length >= 5) {
        let n = 0;
        for (const [s, id] of IDX.ids) {
          if (id !== tid && s.length <= t.length + 2 && s.startsWith(t)) {
            prof.set(id, Math.max(prof.get(id) || 0, 0.6));
            if (++n >= 12) break;
          }
        }
      }
    }
    return prof;
  }

  function anchorFromPhrase(phrase, verse) {
    if (!IDX) buildIndex();
    const prof = phraseProfile(phrase);
    if (!prof.size) return anchorFromRef(verse, 1, false);
    return buildAnchor([[verse, 1]], prof);
  }

  /* ---------- Compound Seeds ---------- */
  // A compound seed joins two or more expressions with + or ;. Every part is
  // equal-weight, and the walk is hard-constrained to verses that belong to at
  // least one part (a ref's passage and its cross-references, or a topic's
  // matching verses). A single seed keeps the existing unconstrained behavior.
  function splitSeedExpressions(q) {
    return q.split(/[+;\n]+/).map(s => s.trim()).filter(Boolean);
  }

  function seedKindHint(q) {
    const s = String(q || '').trim();
    if (/^[HG]\s*0*\d+$/i.test(s) || /^[HG]\d+$/i.test(s)) return 'strongs';
    if (/[\u0590-\u05FF\u0370-\u03FF\u1F00-\u1FFF]/.test(s)) return 'script';
    if (/\b\d+\s*[:.]\s*\d+\s*[-–]\s*\d+\s*[:.]\s*\d+\s*$/.test(s)) return 'cross-range';
    if (/^(?:(?:1|2|3)\s*)?[a-z][a-z\s.]*\s+\d+(?:\s*[:.]\s*\d+(?:\s*[-–]\s*\d+)?)?(?:\s*[-–]\s*\d+)?$/i.test(s) && !parseRef(s)) return 'reference';
    return '';
  }

  function seedKindMessage(kind) {
    if (kind === 'strongs') return 'Strong’s numbers are word-family searches, not journey seeds. Open Find the Root to search this entry.';
    if (kind === 'script') return 'Hebrew and Greek script are not topic seeds. Open Find the Root to search the original-language word.';
    if (kind === 'cross-range') return 'Verse ranges must stay within one chapter. Try a range such as John 3:16-18.';
    if (kind === 'reference') return 'That reference was not recognized. Check the book, chapter, and verse, or choose a verse with Browse Bible.';
    return '';
  }

  // Every verse matching any term in a topic, using the same stemming/prefix
  // rules as searchTopic but without its top-40 display cap.
  function topicHitVerses(q) {
    if (!IDX) buildIndex();
    const terms = [...new Set((q.toLowerCase().match(/[a-z]+/g) || []).filter(w => !STOP.has(w)).map(stem))];
    const verses = new Set();
    for (const t of terms) {
      const tid = IDX.ids.get(t);
      if (tid !== undefined) for (const v of IDX.post[tid]) verses.add(v);
      if (t.length >= 5) {
        let n = 0;
        for (const [s, id] of IDX.ids) {
          if (id !== tid && s.length <= t.length + 2 && s.startsWith(t)) {
            for (const v of IDX.post[id]) verses.add(v);
            if (++n >= 12) break;
          }
        }
      }
    }
    return verses;
  }

  function buildCompound(parts) {
    if (!IDX) buildIndex();
    if (!GR) buildGraph();
    for (const part of parts) {
      const kind = seedKindHint(part);
      if (kind) return { error: seedKindMessage(kind) + ' Compound parts must be verse references or English topics.' };
    }
    const parsed = parts.map(part => {
      const r = parseRef(part);
      return r ? { type: 'ref', r } : { type: 'topic', q: part, res: searchTopic(part) };
    });
    for (const item of parsed) {
      if (item.type === 'ref' && item.r.error) return { error: item.r.error };
      if (item.type === 'topic' && !item.res.ids.length) {
        return { error: 'No verses matched “' + item.q + '” in this combined seed.' };
      }
    }
    const refCount = parsed.filter(x => x.type === 'ref').length;
    const topicCount = parsed.length - refCount;
    const refUnit = refCount ? 1 / refCount : 0;
    const topicUnit = topicCount ? 1 / topicCount : 0;

    const seedWeights = new Map();
    const prof = new Map();
    const bumpProf = (v, x) => {
      for (const id of IDX.vstems[v]) prof.set(id, (prof.get(id) || 0) + x);
    };
    const theme = new Set();
    const labels = [];
    let startVerse = null;

    for (const item of parsed) {
      if (item.type === 'ref') {
        const r = item.r;
        const vs = [];
        if (r.chapterOnly) {
          const k = chapOf(r.i);
          for (let v = 0; v < Math.min(CH[k][2], 40); v++) vs.push(chapStart[k] + v);
        } else {
          for (let k = 0; k < r.n; k++) vs.push(r.i + k);
        }
        const w = refUnit / Math.max(1, vs.length);
        for (const v of vs) {
          seedWeights.set(v, (seedWeights.get(v) || 0) + w);
          theme.add(v);
          bumpProf(v, w);
          const e = ADJ[v];
          const lim = Math.min(e.length, 18);
          for (let k = 0; k < lim; k += 3) {
            theme.add(e[k]);
            bumpProf(e[k], 0.25 * w);
          }
          const inc = INADJ[v];
          for (let k = 0; k < inc.length; k += 2) theme.add(inc[k]);
        }
        labels.push(r.label);
        if (startVerse == null) startVerse = r.i;
      } else {
        const res = item.res;
        const ids = res.ids.slice(0, 40);
        let wsum = 0;
        const ws = ids.map((v, k) => { const x = 1 / (1 + k / 8); wsum += x; return x; });
        ids.forEach((v, k) => {
          seedWeights.set(v, (seedWeights.get(v) || 0) + topicUnit * ws[k] / wsum);
          theme.add(v);
        });
        for (const [id, m] of res.match) prof.set(id, (prof.get(id) || 0) + 3 * m * topicUnit);
        res.ids.slice(0, 25).forEach((v, k) => {
          const x = 0.35 / (1 + k / 8) * topicUnit;
          for (const id of IDX.vstems[v]) prof.set(id, (prof.get(id) || 0) + x);
        });
        for (const v of topicHitVerses(item.q)) theme.add(v);
        labels.push('“' + item.q + '”');
        if (startVerse == null && res.ids.length) startVerse = res.ids[0];
      }
    }

    if (startVerse == null || !seedWeights.size || !theme.size) {
      return { error: 'These seeds do not share any verses to walk.' };
    }
    return { A: buildAnchor([...seedWeights], prof), theme, labels, startVerse };
  }

  function poolSize(v) {
    return Math.round(44 * Math.pow(2500 / 44, v / 100));
  }

  // Semantical Jumps keep each step inside the seed's top semantic matches.
  // The Focus dial still tightens or loosens the pool within these bounds.
  const SEM_POOL_MIN = 60;
  const SEM_POOL_MAX = 600;
  const semanticPoolSize = () => Math.min(SEM_POOL_MAX, Math.max(SEM_POOL_MIN, K()));
  const semanticSpanInRange = (i, n, limit) => {
    if (!A || !A.sem) return true;
    for (let k = 0; k < n; k++) {
      if (i + k >= TEXT.length || A.pos[i + k] >= limit) return false;
    }
    return true;
  };

  /* ---------- The Walk ---------- */
  const rand = Math.random;
  function weightedPick(items, weights) {
    let total = 0;
    for (const w of weights) total += w;
    let r = rand() * total;
    for (let k = 0; k < items.length; k++) {
      r -= weights[k];
      if (r <= 0) return items[k];
    }
    return items[items.length - 1];
  }

  function chooseNext(cur, A, S, jump, K) {
    const focusK = A.sem ? Math.min(SEM_POOL_MAX, Math.max(SEM_POOL_MIN, K)) : K;
    const cool = Math.max(10, Math.min(250, Math.floor(focusK * 0.5)));
    const ok = v => {
      const l = S.last.get(v);
      return l === undefined || S.step - l >= cool;
    };
    // Per-step semantic guard: every read-on, cross-reference, or return step
    // must stay in the anchor's semantic pool. Scope fallbacks below still scan
    // the semantic order, so narrow scopes pick their best remaining match.
    const semOk = v => !A.sem || A.pos[v] < focusK;
    // Relevance-pool gate. With a scope active, in-scope verses are always
    // eligible (the scope is the hard constraint; the top-K pool may not
    // intersect a narrow category at all, e.g. Law + an NT seed).
    const kOk = v => (CAT === 'all' ? A.pos[v] < focusK : catOK(v));

    if (rand() >= jump) {
      let ni = cur.i + cur.n;
      if (CAT === 'all') {
        if (ni >= TEXT.length) ni = 0;
        if (kOk(ni) && semOk(ni) && themeOK(ni) && ok(ni)) return { i: ni, n: 1, via: 'next', from: cur.i };
      } else {
        // Search the whole canon, wrapping once, so even a long gap between
        // categories cannot prevent the read-on path from finding scope.
        for (let d = 0; d < TEXT.length; d++) {
          const v = (ni + d) % TEXT.length;
          if (catOK(v) && themeOK(v) && kOk(v) && semOk(v) && ok(v)) return { i: v, n: 1, via: 'next', from: cur.i };
        }
      }
    }

    if (!GR) buildGraph();
    const cand = new Map();
    const add = (t, n, votes, mul) => {
      if (t === cur.i || !themeOK(t) || !kOk(t) || !semanticSpanInRange(t, n, focusK) || !ok(t) || !spanInScope(t, n)) return;
      const w = Math.pow(Math.max(votes, 1), 0.7) * Math.pow(0.25 + A.rel[t], 2) * mul * (S.last.has(t) ? 0.4 : 1);
      const o = cand.get(t);
      if (!o || w > o.w) cand.set(t, { t, n, votes, w });
    };

    const e = ADJ[cur.i];
    for (let k = 0; k < e.length; k += 3) add(e[k], spanOf(e[k], e[k + 1]), e[k + 2], 1);
    const r = INADJ[cur.i];
    for (let k = 0; k < r.length; k += 2) add(r[k], 1, r[k + 1], 0.8);

    if (cand.size) {
      const arr = [...cand.values()], c = weightedPick(arr, arr.map(x => x.w));
      return { i: c.t, n: c.n, via: 'ref', from: cur.i, votes: c.votes };
    }

    const pool = [];
    for (let tries = 0; tries < 120; tries++) {
      const v = A.order[Math.floor(rand() * Math.min(focusK, TEXT.length))];
      if (v !== cur.i) pool.push(v);
    }
    let fresh = pool.filter(ok).filter(themeOK).filter(catOK);
    if (!fresh.length) {
      // Sampling can miss a rare category even when the semantic pool has
      // eligible verses; scan the active pool before widening it.
      for (let k = 0; k < Math.min(focusK, A.order.length); k++) {
        const v = A.order[k];
        if (v !== cur.i && kOk(v) && semOk(v) && themeOK(v) && ok(v) && catOK(v)) { fresh = [v]; break; }
      }
      // Only after the active semantic pool is exhausted, widen in semantic
      // order to the best unused verse that still satisfies the scripture scope.
      if (!fresh.length && A.sem) {
        for (let k = focusK; k < A.order.length; k++) {
          const v = A.order[k];
          if (v !== cur.i && themeOK(v) && ok(v) && catOK(v)) {
            fresh = [v];
            break;
          }
        }
      }
    }
    if (!fresh.length) {
      // Last resort within scope: nearest in-scope verse ahead in Bible order.
      for (let d = 1; d < TEXT.length; d++) {
        const v = (cur.i + d) % TEXT.length;
        if (kOk(v) && themeOK(v) && ok(v) && catOK(v)) { fresh = [v]; break; }
      }
    }
    if (fresh.length) {
      const v = weightedPick(fresh, fresh.map(x => 0.25 + A.rel[x]));
      return {
        i: v,
        n: 1,
        via: 'return',
        from: cur.i,
        rangeWidened: !!(A.sem && A.pos[v] >= focusK)
      };
    }
    // Cooldown can exhaust every fresh scoped verse. The final fallback must
    // still honor scope rather than selecting an arbitrary top-K pool item.
    let fallbackPool = CAT === 'all'
      ? pool.filter(themeOK)
      : Array.from({ length: TEXT.length }, (_, v) => v).filter(v => catOK(v) && themeOK(v) && v !== cur.i);
    if (!fallbackPool.length) fallbackPool = THEME ? Array.from(THEME).filter(v => v !== cur.i) : pool;
    if (!fallbackPool.length) return { i: cur.i, n: 1, via: 'return', from: cur.i };
    let oldest = fallbackPool[0];
    for (const v of fallbackPool) {
      if ((S.last.get(v) ?? -1) < (S.last.get(oldest) ?? -1)) oldest = v;
    }
    return {
      i: oldest,
      n: 1,
      via: 'return',
      from: cur.i,
      rangeWidened: !!(A.sem && A.pos[oldest] >= focusK)
    };
  }

  /* ---------- Original-Language Words (Strong's) ---------- */
  const occCache = new Map();
  function occOf(id) {
    let a = occCache.get(id);
    if (!a) {
      a = [];
      let x = 0;
      for (const d of SW.o[id]) {
        x += d;
        a.push(x);
      }
      occCache.set(id, a);
    }
    return a;
  }

  // A merged word-family playlist is a sorted union: one verse appears only
  // once even when it contains several related lemmas.
  function occOfMany(ids) {
    if (ids.length === 1) return occOf(ids[0]);
    const seen = new Set();
    for (const id of ids) for (const v of occOf(id)) seen.add(v);
    return Array.from(seen).sort((a, b) => a - b);
  }

  let KJVW = null;
  function wordSearch(term) {
    if (!IDX) buildIndex();
    const t = (term.toLowerCase().match(/[a-z]+/g) || []).filter(w => !STOP.has(w)).map(stem);
    if (t.length !== 1) return [];
    const tid = IDX.ids.get(t[0]);
    if (tid === undefined) return [];
    if (!KJVW) {
      KJVW = new Map();
      for (const id in SW.d) {
        for (const w of SW.d[id][3].toLowerCase().match(/[a-z]{3,}/g) || []) {
          const s = stem(w);
          let a = KJVW.get(s);
          if (!a) KJVW.set(s, a = []);
          if (a[a.length - 1] !== id) a.push(id);
        }
      }
    }
    const out = [];
    for (const id of KJVW.get(t[0]) || []) {
      const vs = occOf(id);
      let n = 0;
      for (const v of vs) {
        if (IDX.vstems[v].includes(tid)) n++;
      }
      if (n >= 2 && n / vs.length >= 0.12) out.push({ id, n, total: vs.length });
    }
    return out.sort((a, b) => b.n - a.n).slice(0, 20);
  }

  /* ---------- Audio & Speech Engine (Zero-Signup / Background Mobile Audio) ---------- */
  const $ = id => document.getElementById(id);
  const ttsOK = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  let localVoices = [];

  function store(k, v) {
    try { localStorage.setItem('et_' + k, v); } catch (e) {}
    if (window.ETCloud) ETCloud.queueSetting(k, v);
  }
  function load(k) {
    try { return localStorage.getItem('et_' + k); } catch (e) { return null; }
  }

  /* ---------- Bible Version (KJV / BSB) ---------- */
  // The BSB is public domain and lives in its own lazily loaded data file so
  // KJV-only visitors never pay for it. The generated array is index-aligned
  // with G.text, so the TSK graph, Strong's data and scope filters are shared.
  function loadBSB() {
    if (BSB) return Promise.resolve(BSB);
    if (bibleLoad) return bibleLoad;
    bibleLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'js/bsb-data.js';
      s.async = true;
      s.onload = () => {
        const data = window.BSB;
        if (!data || !Array.isArray(data.text) || data.text.length !== TEXT.length) {
          bibleLoad = null;
          reject(new Error('BSB data is incomplete'));
          return;
        }
        BSB = data;
        resolve(data);
      };
      s.onerror = () => {
        bibleLoad = null;
        reject(new Error('BSB script failed to load'));
      };
      document.head.appendChild(s);
    });
    return bibleLoad;
  }

  function syncBibleUi() {
    const sel = $('bible');
    if (sel && sel.value !== BIBLE) sel.value = BIBLE;
    const tag = $('versionTag');
    if (tag) {
      tag.textContent = BIBLES[BIBLE].short;
      const next = BIBLE === 'kjv' ? 'bsb' : 'kjv';
      tag.title = 'Switch to ' + BIBLES[next].name + ' (' + BIBLES[next].short + ')';
      tag.setAttribute('aria-label', 'Bible version: ' + BIBLES[BIBLE].name + '. Switch to ' + BIBLES[next].name + '.');
    }
    document.documentElement.dataset.bible = BIBLE;
    updateFloatMeta();
    syncBrowserVersion();
  }

  function stepIsOmitted(step) {
    if (!step || BIBLE !== 'bsb') return false;
    for (let k = 0; k < step.n; k++) {
      if ((VTEXT[step.i + k] || '').trim()) return false;
    }
    return true;
  }

  function announceOmitted(step) {
    $('seedNote').innerHTML = esc(refOf(step.i, step.n)) + ' is not included in the Berean Standard Bible.' +
      '<span class="note-actions">' +
      '<button class="wchip" type="button" data-omitted-next="1">Continue to next verse</button>' +
      '<button class="wchip" type="button" data-omitted-kjv="1">Read in KJV</button>' +
      '</span>';
  }

  function resumeAfterOmitted() {
    omittedStep = null;
    const nx = advance();
    $('seedNote').textContent = '';
    go(nx);
  }

  async function switchPreviewToKjv() {
    const label = VP ? VP.label : refOf(cur.i, cur.n);
    await chooseBible('kjv');
    $('seedNote').textContent = 'King James Version selected for ' + label + '. Choose a word to study its root.';
    const first = document.querySelector('#vpText .vps-word, #vpText .vpword');
    if (first) first.focus();
    else $('vpWholeVerse').focus();
  }

  async function readOmittedInKjv() {
    const step = omittedStep || cur;
    if (!step) return;
    await chooseBible('kjv');
    $('seedNote').textContent = 'King James Version selected. Reading ' + refOf(step.i, step.n) + '.';
    if (!running) go(step);
    $('play').focus();
  }

  function refreshBibleText() {
    if (VP) showVersePreview(VP);
    // A Strong's word picker is tied to KJV wording; the BSB preview is plain.
    if ($('words').dataset.mode === 'verse') clearPickerContext();
    const wasOmitted = omittedStep;
    omittedStep = null;
    if (running) { go(cur); return; }
    show(cur);
    if (wasOmitted) {
      if (stepIsOmitted(cur)) {
        omittedStep = cur;
        announceOmitted(cur);
      } else {
        $('seedNote').textContent = '';
      }
    }
    if ($('bibleBrowser') && !$('bibleBrowser').hidden) renderChapterVerses();
  }

  function setBible(id) {
    if (!BIBLES[id]) id = 'kjv';
    BIBLE = id;
    VTEXT = id === 'bsb' ? BSB.text : TEXT;
    syncBibleUi();
    refreshBibleText();
  }

  async function chooseBible(id) {
    if (!BIBLES[id]) id = 'kjv';
    const seq = ++bibleChoice;
    if (id === BIBLE) { syncBibleUi(); return; }
    const sel = $('bible');
    if (id === 'bsb' && !BSB) {
      if (sel) sel.disabled = true;
      const prevNote = $('seedNote').innerHTML;
      const loading = 'Loading the Berean Standard Bible…';
      $('seedNote').textContent = loading;
      try {
        await loadBSB();
      } catch (e) {
        if (seq !== bibleChoice) return;
        if (sel) { sel.value = BIBLE; sel.disabled = false; }
        $('seedNote').textContent = 'The Berean Standard Bible could not be loaded. Check your connection and try again; the King James Version is still available.';
        return;
      }
      if (sel) sel.disabled = false;
      if (seq !== bibleChoice) {
        if ($('seedNote').textContent === loading) $('seedNote').innerHTML = prevNote;
        syncBibleUi();
        return;
      }
      if ($('seedNote').textContent === loading) {
        $('seedNote').innerHTML = prevNote;
      }
    }
    setBible(id);
  }

  function loadVoices() {
    const sel = $('voice');
    if (!sel) return;
    const saved = load('voice') || 'cloud:google';
    sel.innerHTML = '';

    // Public Cloud Audio Stream (Real HTML5 <audio> / Background & Lock-Screen Audio / No Signup)
    const cloudGroup = document.createElement('optgroup');
    cloudGroup.label = 'Cloud Stream (Background & Lock-Screen Audio)';
    const optCloud = document.createElement('option');
    optCloud.value = 'cloud:google';
    optCloud.textContent = 'Google Cloud Audio (No sign-up required)';
    cloudGroup.appendChild(optCloud);
    sel.appendChild(cloudGroup);

    // Device Local Voices (Offline / Native SpeechSynthesis)
    if (ttsOK) {
      localVoices = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
      if (localVoices.length) {
        const localGroup = document.createElement('optgroup');
        localGroup.label = 'Device Local Voices (Offline)';
        localVoices.forEach((v, k) => {
          const opt = document.createElement('option');
          opt.value = 'local:' + k;
          opt.textContent = v.name + ' (' + v.lang + ')';
          localGroup.appendChild(opt);
        });
        sel.appendChild(localGroup);
      }
    }

    let match = Array.from(sel.options).find(o => o.value === saved);
    if (!match && saved && ttsOK) {
      match = Array.from(sel.options).find(o => o.textContent.includes(saved));
    }
    sel.value = match ? match.value : 'cloud:google';
  }

  if (ttsOK) {
    speechSynthesis.addEventListener('voiceschanged', loadVoices);
  }
  loadVoices();

  function splitIntoChunks(text, maxLen = 175) {
    const words = text.split(' ');
    const chunks = [];
    let current = [];
    let curLen = 0;
    for (const w of words) {
      if (curLen + w.length + 1 > maxLen && current.length > 0) {
        chunks.push(current.join(' '));
        current = [w];
        curLen = w.length;
      } else {
        current.push(w);
        curLen += w.length + 1;
      }
    }
    if (current.length) chunks.push(current.join(' '));
    return chunks;
  }

  const rate = () => +$('rate').value / 100;
  const soundOn = () => $('sound').checked;

  /* ---------- Playback diagnostics ---------- */
  const diagEvents = [];
  const DIAG_LIMIT = 160;

  function diagEnvironment() {
    let standalone = false;
    try {
      standalone = !!(navigator.standalone || window.matchMedia('(display-mode: standalone)').matches);
    } catch (e) {}
    return {
      userAgent: navigator.userAgent || 'unknown',
      platform: navigator.platform || 'unknown',
      standalone,
      visibility: document.visibilityState || (document.hidden ? 'hidden' : 'visible'),
      online: navigator.onLine,
      speechSynthesis: ttsOK,
      mediaSession: 'mediaSession' in navigator,
      mediaPlaybackState: navigator.mediaSession?.playbackState || 'unknown',
      sound: soundOn(),
      voice: $('voice')?.value || 'default',
      localVoiceCount: localVoices.length,
      speed: $('rate')?.value || 'unknown',
      gapMs: $('gap')?.value || 'unknown',
      currentReference: $('refLabel')?.textContent || '',
      playButton: $('play')?.textContent || '',
      audioElements: Array.from(document.querySelectorAll('audio') || []).map(a => ({
        paused: a.paused,
        readyState: a.readyState,
        networkState: a.networkState,
        ...sourceInfo(a)
      }))
    };
  }

  function renderDiagnostics() {
    const log = $('playbackDiagLog');
    if (!log) return;
    const environment = JSON.stringify(diagEnvironment(), null, 2);
    const events = diagEvents.map(x => `${x.time} ${x.name}${x.detail ? ' ' + x.detail : ''}`).join('\n');
    log.textContent = `Environment:\n${environment}\n\nEvents:\n${events}`;
    log.scrollTop = log.scrollHeight;
  }

  function diag(name, details = {}) {
    let detail = '';
    try { detail = Object.keys(details).length ? JSON.stringify(details) : ''; }
    catch (e) { detail = String(details); }
    const ref = $('refLabel')?.textContent;
    const entry = {
      time: new Date().toLocaleTimeString(),
      name,
      detail: [ref ? `ref=${ref}` : '', detail].filter(Boolean).join(' ')
    };
    diagEvents.push(entry);
    if (diagEvents.length > DIAG_LIMIT) diagEvents.shift();
    const status = $('playbackDiagStatus');
    if (status) status.textContent = `${entry.time} — ${name}${detail ? ': ' + detail : ''}`;
    renderDiagnostics();
  }

  function errorInfo(err) {
    return {
      name: err?.name || 'Error',
      message: err?.message || String(err || 'unknown error')
    };
  }

  function sourceInfo(a) {
    const src = a.currentSrc || a.src || '';
    let origin = 'none';
    try { origin = new URL(src, location.href).origin; } catch (e) {}
    return {
      origin,
      readyState: a.readyState,
      networkState: a.networkState,
      duration: Number.isFinite(a.duration) ? +a.duration.toFixed(2) : String(a.duration),
      currentTime: Number.isFinite(a.currentTime) ? +a.currentTime.toFixed(2) : String(a.currentTime),
      mediaError: a.error ? { code: a.error.code, message: a.error.message || '' } : null
    };
  }

  diag('app.ready', diagEnvironment());
  document.addEventListener('visibilitychange', () => {
    diag('page.visibilitychange', { state: document.visibilityState || (document.hidden ? 'hidden' : 'visible') });
  });
  window.addEventListener('pagehide', e => diag('page.pagehide', { persisted: !!e.persisted }));
  window.addEventListener('pageshow', e => diag('page.pageshow', { persisted: !!e.persisted }));
  window.addEventListener('online', () => diag('network.online'));
  window.addEventListener('offline', () => diag('network.offline'));
  window.addEventListener('error', e => diag('js.error', { message: e.message, line: e.lineno, column: e.colno }));
  window.addEventListener('unhandledrejection', e => diag('js.unhandledrejection', errorInfo(e.reason)));

  /* ---------- Continuous Audio Pipeline ----------
   * Two alternating <audio> elements share a single queue. A verse is queued
   * as 1-3 speech segments, and the pause between verses is a silent segment
   * inside that same stream, so playback never actually stops. The next verse
   * is decided and prefetched the moment the current one starts, so the queue
   * never runs dry - which is what mobile OSes require to keep audio alive
   * when the page is sent to the background.
   */

  const silenceCache = new Map();
  function silenceUrl(ms) {
    if (silenceCache.has(ms)) return silenceCache.get(ms);
    const sr = 8000, n = Math.max(1, Math.round(sr * ms / 1000));
    const buf = new ArrayBuffer(44 + n), v = new DataView(buf);
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); v.setUint32(4, 36 + n, true);
    ws(8, 'WAVE'); ws(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr, true);
    v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    ws(36, 'data'); v.setUint32(40, n, true);
    new Uint8Array(buf, 44).fill(128);        // 8-bit PCM silence is 128, not 0
    const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    silenceCache.set(ms, url);
    return url;
  }

  const ttsUrl = q => 'https://translate.google.com/translate_tts?ie=UTF-8&tl=en&client=tw-ob&q=' + encodeURIComponent(q);

  const player = (function () {
    const els = [null, null];
    const queue = [];       // items awaiting playback
    let slot = 0;           // element index for the next segment
    let gen = 0;            // bumped to cancel in-flight callbacks
    let live = false;
    let painted = null;     // step currently on screen
    let timer = 0;
    let visibilityHandlerAttached = false;
    let diagnosticAudioId = 0;
    let pendingWatchdog = 0;

    const el = i => {
      let a = els[i];
      if (!a) {
        a = els[i] = new Audio();
        a._diagId = `audio-${++diagnosticAudioId}`;
        a.playsInline = true;
        a.webkitPlaysInline = true;
        a.preload = 'auto';
        for (const eventName of ['playing', 'waiting', 'stalled', 'ended', 'emptied', 'loadedmetadata', 'pause']) {
          a.addEventListener(eventName, () => diag(`audio.${eventName}`, { element: a._diagId, ...sourceInfo(a) }));
        }
        a.addEventListener('error', () => diag('audio.error-event', { element: a._diagId, ...sourceInfo(a) }));
        // Must be in DOM for iOS background audio to persist
        document.body.appendChild(a);
        diag('audio.element-created', { element: a._diagId, inDOM: a.isConnected });
      }
      return a;
    };

    function stepText(step) {
      const verses = [];
      for (let k = 0; k < step.n; k++) {
        const t = VTEXT[step.i + k];
        if (t && t.trim()) verses.push(t);
      }
      // The BSB omits a handful of verses on manuscript grounds. Signal that
      // to enqueue() rather than speaking an empty reference-only segment.
      if (!verses.length) return '';
      return ($('announce').checked ? spokenRef(step.i, step.n) + '. ' : '') + verses.join(' ');
    }

    function clearPendingWatchdog() {
      if (pendingWatchdog) { clearTimeout(pendingWatchdog); pendingWatchdog = 0; }
    }

    function enqueue(step) {
      if (!step) return;
      const said = stepText(step);
      const cloud = $('voice').value === 'cloud:google';
      let segmentCount = 0;
      if (!said) {
        // Every verse in this step is omitted by the BSB. Queue a marker so
        // playback pauses with a notice instead of silently running on.
        queue.push({ kind: 'omitted', step });
        diag('verse.omitted', { ref: refOf(step.i, step.n), bible: BIBLE });
        return;
      }
      if (!soundOn()) {
        queue.push({ kind: 'tick', ms: (1400 + said.split(/\s+/).length * 330) / rate(), step });
        segmentCount = 1;
      } else if (cloud) {
        const chunks = splitIntoChunks(said);
        for (const c of chunks) queue.push({ kind: 'speech', url: ttsUrl(c), text: c, step });
        segmentCount = chunks.length;
      } else {
        queue.push({ kind: 'speech', speak: said, step });
        segmentCount = 1;
      }
      // Gap is queued without a URL and materialised on play, so dragging the
      // slider takes effect at the very next pause rather than a verse later.
      const gap = +$('gap').value;
      if (gap > 0) queue.push({ kind: 'gap', ms: gap });
      diag('verse.queued', { ref: refOf(step.i, step.n), voice: cloud ? 'cloud:google' : ($('voice').value || 'default'), segments: segmentCount, gapMs: gap });
    }

    function prefetch() {
      const next = queue[0];
      const idle = el(slot);
      if (!next || !next.url || idle._u === next.url) return;
      if (!idle.paused) return;   // don't interrupt the one-off warm-up
      idle._u = next.url;
      idle.src = next.url;
    }

    // The first segment runs on element 0 inside the tap that started playback,
    // so that element is unlocked by the gesture. Element 1 needs its own
    // gesture-activated play() call, which this provides.
    function warmOther() {
      const a = el(1);
      a._u = '';
      a.src = silenceUrl(150);
      diag('audio.warmup-request', { element: a._diagId, ...sourceInfo(a) });
      try {
        const result = a.play();
        if (result && typeof result.then === 'function') {
          result.then(() => diag('audio.warmup-resolved', { element: a._diagId }))
            .catch(err => diag('audio.warmup-rejected', { element: a._diagId, ...errorInfo(err), ...sourceInfo(a) }));
        }
      } catch (err) {
        diag('audio.warmup-threw', { element: a._diagId, ...errorInfo(err), ...sourceInfo(a) });
      }
    }

    function speakLocal(text, next) {
      if (!live) return;
      if (!text) {
        diag('speech.no-text');
        timer = setTimeout(next, 400);
        return;
      }
      if (!ttsOK) {
        diag('speech.unavailable-timed-advance', { chars: text.length });
        timer = setTimeout(next, Math.max(400, text.length * 60));
        return;
      }
      const u = new SpeechSynthesisUtterance(text);
      const val = $('voice').value;
      if (val.startsWith('local:')) {
        const v = localVoices[+val.slice(6)];
        if (v) { u.voice = v; u.lang = v.lang; }
      }
      u.rate = rate();
      let settled = false;
      const finish = (eventName, details = {}) => {
        if (settled) return;
        settled = true;
        clearPendingWatchdog();
        diag(eventName, { chars: text.length, voice: val || 'default', ...details });
        next();
      };
      u.onstart = () => diag('speech.started', { chars: text.length, voice: val || 'default', rate: u.rate });
      u.onend = () => finish('speech.ended');
      u.onerror = e => finish('speech.error', { error: e.error || e.name || 'unknown' });
      pendingWatchdog = setTimeout(() => {
        if (!settled) diag('speech.no-end-or-error-after-60s', { chars: text.length, voice: val || 'default' });
      }, 60000);
      diag('speech.speak-request', { chars: text.length, voice: val || 'default', rate: u.rate });
      try {
        speechSynthesis.speak(u);
      } catch (err) {
        finish('speech.speak-threw', errorInfo(err));
      }
    }

    function playNext(g) {
      if (!live || g !== gen) return;
      const it = queue.shift();
      if (!it) {
        // Defensive only: the queue is always extended at a verse's first
        // segment, so this should never fire.
        if (!live) return;
        const more = advance();
        if (more) enqueue(more);
        if (!queue.length) return;
        return playNext(g);
      }

      let done = false;
      const next = () => {
        if (done) return;
        done = true;
        clearPendingWatchdog();
        playNext(g);
      };

      // Paint and extend the queue exactly when a verse becomes audible, so the
      // walk state advances at the same relative point it always has.
      if (it.step && it.step !== painted) {
        painted = it.step;
        show(it.step);
        enqueue(advance());
      }

      if (it.kind === 'omitted') {
        // Pause rather than silently skipping; the notice offers a Continue
        // button and the Play button resumes at the following verse.
        pause();
        omittedStep = it.step;
        announceOmitted(it.step);
        return;
      }

      if (it.kind === 'gap' && !it.url) it.url = soundOn() ? silenceUrl(it.ms) : '';

      if (it.url) {
        const a = el(slot);
        slot = 1 - slot;
        a.onended = () => {
          diag('audio.ended-handler', { element: a._diagId, kind: it.kind, ...sourceInfo(a) });
          next();
        };
        a.onerror = () => {
          clearPendingWatchdog();
          diag('audio.onerror-handler-fallback', { element: a._diagId, kind: it.kind, ...sourceInfo(a) });
          speakLocal(it.text, next);
        };
        a.ontimeupdate = () => {
          if ('mediaSession' in navigator) {
            try {
              navigator.mediaSession.setPositionState({
                duration: a.duration || 0,
                playbackRate: a.playbackRate,
                position: a.currentTime || 0
              });
            } catch (e) {}
          }
        };
        a.playbackRate = it.kind === 'gap' ? 1 : rate();   // gap stays literal ms
        if (a._u !== it.url) { a._u = it.url; a.src = it.url; }

        diag('audio.play-request', { element: a._diagId, kind: it.kind, ...sourceInfo(a) });
        pendingWatchdog = setTimeout(() => {
          if (!done) diag('audio.no-ended-or-error-after-60s', { element: a._diagId, kind: it.kind, ...sourceInfo(a) });
        }, 60000);
        // Update MediaSession metadata BEFORE play() so iOS lock screen picks it up
        if ('mediaSession' in navigator && it.step) {
          try {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: refOf(it.step.i, it.step.n),
              artist: 'Endless Treasure',
              album: BIBLES[BIBLE].album,
              artwork: [{ src: 'icons/icon.svg', sizes: '192x192', type: 'image/svg+xml' }]
            });
            // Position state for lock screen scrubber
            navigator.mediaSession.setPositionState({
              duration: a.duration || 0,
              playbackRate: a.playbackRate,
              position: 0
            });
          } catch (e) {}
        }

        try {
          const playResult = a.play();
          if (playResult && typeof playResult.then === 'function') {
            playResult.then(() => {
              diag('audio.play-resolved', { element: a._diagId, kind: it.kind });
            }).catch(err => {
              clearPendingWatchdog();
              diag('audio.play-rejected', { element: a._diagId, kind: it.kind, ...errorInfo(err), ...sourceInfo(a) });
              if (err && err.name === 'NotAllowedError') { pause(); return; }
              speakLocal(it.text, next);
            });
          } else {
            diag('audio.play-no-promise', { element: a._diagId, kind: it.kind });
          }
        } catch (err) {
          clearPendingWatchdog();
          diag('audio.play-threw', { element: a._diagId, kind: it.kind, ...errorInfo(err), ...sourceInfo(a) });
          if (err && err.name === 'NotAllowedError') { pause(); return; }
          speakLocal(it.text, next);
        }
        prefetch();
        return;
      }

      if (it.speak) { speakLocal(it.speak, next); return; }
      diag('playback.timer-segment', { kind: it.kind, durationMs: it.ms });
      timer = setTimeout(() => {
        diag('playback.timer-complete', { kind: it.kind });
        next();
      }, it.ms || 0);
    }

    function start(step) {
      stop();
      // Each restart needs a fresh gesture-triggered warm-up; stop() pauses
      // both elements, so a previous session's unlock cannot be reused.
      slot = 0;
      live = true;
      gen++;
      const g = gen;
      diag('player.start', { ref: refOf(step.i, step.n), voice: $('voice').value || 'default', sound: soundOn() });
      warmOther();
      enqueue(step);
      setState('playing');
      playNext(g);

      // Keep audio alive when page visibility changes
      if (!visibilityHandlerAttached) {
        visibilityHandlerAttached = true;
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) {
            // Page going to background - ensure we don't pause
            // The audio element should keep playing on its own
          } else {
            // Page coming to foreground - refresh metadata/position
            if (live && queue.length) {
              const playing = els.find(a => !a.paused);
              if (playing) {
                try {
                  navigator.mediaSession.setPositionState({
                    duration: playing.duration || 0,
                    playbackRate: playing.playbackRate,
                    position: playing.currentTime || 0
                  });
                } catch (e) {}
              }
            }
          }
        });
      }
    }

    function stop() {
      live = false;
      gen++;
      if (timer) { clearTimeout(timer); timer = 0; }
      clearPendingWatchdog();
      queue.length = 0;
      painted = null;
      if (ttsOK) speechSynthesis.cancel();
      for (const a of els) {
        if (!a) continue;
        a.onended = null;
        a.onerror = null;
        try { a.pause(); } catch (e) {}
        a._u = '';
      }
      diag('player.stopped');
      setState('paused');
    }

    function setState(s) {
      if ('mediaSession' in navigator) {
        try { navigator.mediaSession.playbackState = s; } catch (e) {}
      }
    }

    // Drop queued verses that no longer belong to the playlist order (for
    // example after a scope change or shuffle toggle). The verse on screen is
    // kept so it can finish; the next kept verse is the one the new list says
    // comes next, and any gap attached to a dropped verse goes with it.
    function retain(keep) {
      const out = [];
      let droppedStep = false;
      for (const it of queue) {
        if (it.step && !keep(it.step)) { droppedStep = true; continue; }
        if (it.kind === 'gap' && droppedStep) { droppedStep = false; continue; }
        if (it.step) droppedStep = false;
        out.push(it);
      }
      queue.length = 0;
      queue.push(...out);
    }

    return { start, stop, retain };
  })();

  /* ---------- State & UI Rendering ---------- */
  let cur = { i: 0, n: 1, via: 'seed' }, running = false, token = 0, omittedStep = null;
  const trail = [];
  let sessionStartedAt = null, sessionTitle = '';
  let sessionArchived = false, sessionArchiving = false, pendingRootsNav = false;
  let PL = null;
  let A = null, A_SPEC = null, S = { step: 0, last: new Map() };
  let THEME = null;   // hard verse set for a compound seed (null = ordinary walk)
  const JOURNEY_KEY = 'et_journey_state';
  const JOURNEY_CONTINUE_KEY = 'et_journey_continue';
  const pickFrom = arr => arr[Math.floor(rand() * arr.length)];
  const K = () => poolSize(+$('focus').value);

  /* ---------- Scripture Scope Filter (book categories) ---------- */
  // Book-index sets into G.books (Genesis=0 … Revelation=65), mirroring
  // Blue Letter Bible's pre-defined ranges. Categories intentionally overlap:
  // Luke is in The Gospels and Luke-Acts; John and 1–3 John are in General
  // Epistles and Johannine Writings; Revelation is only in Johannine Writings.
  const bookRange = (a, b) => {
    const out = [];
    for (let i = a; i <= b; i++) out.push(i);
    return out;
  };

  const CATS = {
    all: null,
    ot: bookRange(0, 38),
    nt: bookRange(39, 65),
    pentateuch: bookRange(0, 4),        // Genesis–Deuteronomy
    historical: bookRange(5, 16),       // Joshua–Esther
    poetical: bookRange(17, 21),        // Job–Song of Solomon
    wisdom: [17, 19, 20],               // Job, Proverbs, Ecclesiastes
    prophets: bookRange(22, 38),        // Isaiah–Malachi
    major: bookRange(22, 26),           // Isaiah–Daniel
    minor: bookRange(27, 38),           // Hosea–Malachi
    gospels: bookRange(39, 42),         // Matthew–John
    lukeacts: [41, 43],                 // Luke, Acts
    pauline: bookRange(44, 56),         // Romans–Philemon
    general: bookRange(57, 64),         // Hebrews–Jude
    johannine: [42, 61, 62, 63, 65]     // John, 1–3 John, Revelation
  };

  const CAT_BOOKS = {};
  for (const k in CATS) if (CATS[k]) CAT_BOOKS[k] = new Set(CATS[k]);

  let CAT = (() => { const v = load('cat'); return (v in CATS) ? v : 'all'; })();
  let catGreyVerses = null;

  const catOK = i => {
    const c = CAT_BOOKS[CAT];
    return !c || c.has(CH[chapOf(i)][0]);
  };

  // Compound seeds add a hard relevance gate on top of scope. Ordinary walks
  // leave THEME null, so the existing behavior is unchanged.
  const themeOK = v => !THEME || THEME.has(v);

  const spanInScope = (i, n) => {
    for (let k = 0; k < n; k++) if (!catOK(i + k)) return false;
    return true;
  };

  const catLabelOf = key => {
    const sel = $('cats');
    const opt = sel && sel.querySelector('option[value="' + key + '"]');
    return opt ? opt.textContent : key;
  };

  const catLabel = () => catLabelOf(CAT);

  const scopeSuffix = () => (CAT === 'all' ? '' : ' within ' + catLabel());

  // Does a Strong's entry occur at least once in the active scope?
  const idInScope = id => {
    if (CAT === 'all') return true;
    const o = occOf(id);
    for (let k = 0; k < o.length; k++) if (catOK(o[k])) return true;
    return false;
  };

  // Every verse any of these entries occurs in (for per-category advice).
  const idVerses = ids => {
    const all = new Set();
    for (const id of ids) for (const v of occOf(id)) all.add(v);
    return [...all];
  };

  // Grey out categories the given verse list never touches.
  // Pass null/undefined to re-enable everything (no word/topic in play).
  function updateCatGrey(verses) {
    catGreyVerses = verses || null;
    const sel = $('cats');
    if (!sel) return;
    const opts = sel.querySelectorAll('option');
    if (!verses || !verses.length) {
      for (const o of opts) if (o.value) o.disabled = false;
      return;
    }
    const books = new Set();
    for (const v of verses) books.add(CH[chapOf(v)][0]);
    for (const o of opts) {
      const id = o.value;
      if (!id) continue;                       // separator row
      if (id === 'all') { o.disabled = false; continue; }
      const set = CAT_BOOKS[id];
      if (!set) continue;
      let hit = false;
      for (const bk of books) { if (set.has(bk)) { hit = true; break; } }
      // Keep the active option selectable even when it has no hits; the
      // seed note already explains the empty scope and offers alternatives.
      o.disabled = !hit && id !== CAT;
    }
  }

  // Clickable scope suggestions for the seed note, e.g. "The Gospels (74)".
  // q re-runs a topic start under the new scope; word journeys just re-filter.
  function catAdviceHtml(verses, q, root) {
    const counts = {};
    const uniqueVerses = new Set(verses);
    for (const v of uniqueVerses) {
      const b = CH[chapOf(v)][0];
      for (const key in CATS) {
        if (key === 'all') continue;
        if (CAT_BOOKS[key].has(b)) counts[key] = (counts[key] || 0) + 1;
      }
    }
    let attr = q ? ' data-q="' + esc(q) + '"' : '';
    if (root) attr += ' data-rootv="' + root.v + '" data-rootw="' + esc(root.w) + '"';
    const chips = Object.keys(CATS)
      .filter(k => k !== 'all' && counts[k])
      .map(k => {
        const label = catLabelOf(k);
        return '<button class="wchip" type="button" data-catsug="' + k + '"' + attr + '>' + label + ' (' + counts[k] + ')</button>';
      });
    chips.unshift('<button class="wchip" type="button" data-catsug="all"' + attr + '>All (' + uniqueVerses.size + ')</button>');
    return chips.join(' ');
  }

  function setCat(id, silent) {
    if (!(id in CATS)) id = 'all';
    CAT = id;
    store('cat', id);
    const sel = $('cats');
    if (sel) sel.value = id;
    updateCatGrey(catGreyVerses);
    if (silent) return;
    if (PL) refilterPlaylist();
    else $('seedNote').textContent = CAT === 'all'
      ? 'Scope: The Whole Bible — the journey can go anywhere in Scripture.'
      : 'Scope: ' + catLabel() + ' — the journey now stays within ' + catLabel() + '.';
    // Live re-filter of an open root picker under the new scope.
    const w = $('words');
    // Keep picker context even when a scope temporarily hides its empty state;
    // changing to a compatible scope should repopulate it without advice-chip use.
    if (w.dataset.mode === 'verse' && lastRoot) renderRootPicker(lastRoot.v, lastRoot.word, PL ? PL.id : undefined);
    else if (w.dataset.mode === 'topic' && w.dataset.q) renderPicker(w.dataset.q, PL ? PL.id : undefined);
  }

  // Rebuild the active word playlist under the current scope, keeping the
  // current verse when it is still in scope (else the nearest one after it).
  function refilterPlaylist() {
    if (!PL) return;
    const here = cur.i;
    const filt = PL.base.filter(catOK);
    const isSearch = PL.kind === 'search';
    if (!filt.length) {
      PL.filt = null;
      applyShuffle();
      PL.pos = Math.max(0, PL.list.indexOf(here));
      $('seedNote').innerHTML = 'No ' + esc(catLabel()) + (isSearch ? ' verses match ' : ' verses contain ') + esc(PL.label) +
        ' — playing all ' + PL.base.length + '. ' + (isSearch ? 'Matches appear' : 'It appears') + ' in: ' + catAdviceHtml(PL.base, isSearch ? PL.query : null);
      syncQueuedPlaylist();
      renderNext();
      return;
    }
    PL.filt = CAT === 'all' ? null : filt;
    applyShuffle();
    let p = PL.list.indexOf(here);
    if (p < 0) {
      // The current verse fell out of scope: restart at the next in-scope verse
      // in Bible order. Find it in `filt` (still sorted), not in the shuffled
      // list, or "next" would mean the next item in a random order.
      const target = filt.find(v => v >= here);
      p = PL.list.indexOf(target == null ? PL.list[0] : target);
    }
    PL.pos = Math.max(0, p);
    $('seedNote').textContent = CAT === 'all'
      ? 'Playing all ' + PL.base.length + (isSearch ? ' matches for ' : ' verses with ') + PL.label + '.'
      : 'Scope: ' + filt.length + ' of ' + PL.base.length + (isSearch ? ' matches for ' : ' verses with ') + PL.label + ' within ' + catLabel() + '.';
    syncQueuedPlaylist();
    renderNext();
  }

  function setAnchor(a, spec) {
    A = a;
    A_SPEC = spec || null;
    THEME = null;
    S = { step: 0, last: new Map() };
    PL = null;
    $('shuffleWrap').hidden = true;
    updateCatGrey(null);
  }

  function ensureAnchor() {
    if (!A) setAnchor(anchorFromRef(cur.i, cur.n, false), { type: 'ref', i: cur.i, n: cur.n, whole: false });
  }

  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const GLYPH = { seed: '●', ref: '↳', next: '→', return: '⟲', word: '◆', search: '⌕' };

  // Persistent legend explaining the pathway symbols (rendered under the trail card)
  const GLYPH_LABEL = { seed: 'Start', ref: 'Cross-reference', next: 'Read on', return: 'Return to topic', word: 'Word occurrence', search: 'Search match' };
  $('legend').innerHTML = Object.keys(GLYPH)
    .map(k => '<span class="lg"><span class="lg-g" aria-hidden="true">' + GLYPH[k] + '</span> ' + GLYPH_LABEL[k] + '</span>')
    .join('<span class="lg-sep" aria-hidden="true">·</span>');

  let semanticRangeOpen = load('sem_range_open') !== '0';
  let semanticNextOpen = load('sem_next_open') !== '0';

  function renderSemanticRange() {
    const card = $('semanticRangeCard');
    const reopen = $('semanticRangeReopen');
    const close = $('semanticRangeClose');
    if (!card) return;
    const active = !!(A && A.sem && !PL);
    const expanded = active && semanticRangeOpen;
    card.hidden = !expanded;
    reopen.hidden = !active || expanded;
    close.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    reopen.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    if (!expanded) return;

    const limit = semanticPoolSize();
    const q = A_SPEC && A_SPEC.type === 'topic' ? A_SPEC.q : (sessionTitle || 'your topic');
    const inRange = semanticSpanInRange(cur.i, cur.n, limit);
    $('semanticRangeHead').textContent = inRange
      ? 'Why this is in range'
      : (cur.rangeWidened ? 'Why the walk reached farther' : 'Outside your current range');
    $('semanticRangeText').textContent = inRange
      ? 'This verse is among the closest ~' + limit + ' matches to “' + q + '.” Focus widens or narrows that range. If your Scripture scope runs out of unused matches, the walk can reach farther.'
      : (cur.rangeWidened
        ? 'Your Scripture scope ran out of unused matches among the closest ~' + limit + ' matches to “' + q + ',” so the walk reached farther within your scope.'
        : 'Focus now includes about ~' + limit + ' matches. This verse is ranked ' + (A.pos[cur.i] + 1) + ' for “' + q + ',” so it remains visible from the earlier step.');
  }

  function viaText(s) {
    if (s.via === 'ref') return 'Cross-reference from ' + refOf(s.from) + ' · strength ' + s.votes;
    if (s.via === 'next') return 'Reading on from ' + refOf(s.from);
    if (s.via === 'search' && PL) return PL.label;
    if (s.via === 'word' && PL && PL.kind !== 'search') return PL.ids.length > 1 ? PL.label : SW.d[PL.id][0] + ' ' + PL.id;
    if (s.via === 'return') return 'No close link left, so returning to a verse near your topic';
    return 'Starting verse';
  }

  function renderTrail() {
    const ol = $('trail');
    if (!trail.length) {
      ol.innerHTML = '<li class="trail-empty">Nothing yet.</li>';
      return;
    }
    ol.innerHTML = trail.map((s, k) =>
      '<li><button type="button" data-k="' + k + '"><span class="g" aria-hidden="true">' + GLYPH[s.via] + '</span><span class="r">' + esc(refOf(s.i, s.n)) +
      '</span><span class="t">' + esc(VTEXT[s.i] || 'Not included in the BSB') + '</span></button></li>').join('');
  }

  function renderNext() {
    const ul = $('nextList');
    const sub = $('nextSub');
    const hint = $('nextHint');
    const section = $('nextSection');
    const close = $('nextSectionClose');
    const reopen = $('nextSectionReopen');
    const semantic = !!(A && A.sem && !PL);
    section.hidden = semantic && !semanticNextOpen;
    ul.classList.toggle('semantic-next-list', semantic);
    $('nextHead').classList.toggle('semantic-next-head', semantic);
    close.hidden = !semantic;
    reopen.hidden = !semantic || semanticNextOpen;
    close.setAttribute('aria-expanded', semanticNextOpen ? 'true' : 'false');
    reopen.setAttribute('aria-expanded', semanticNextOpen ? 'true' : 'false');
    if (hint) hint.hidden = !semantic;
    $('nextHead').textContent = PL
      ? (PL.kind === 'search' ? 'Next search matches' : 'Next occurrences')
      : 'Where it can go from here';
    if (sub) sub.hidden = true;
    if (PL) {
      section.hidden = false;
      reopen.hidden = true;
      ul.innerHTML = PL.list.slice(PL.pos + 1, PL.pos + 7).map(v =>
        '<li><button type="button" data-t="' + v + '">' + esc(refOf(v)) + '</button></li>').join('') ||
        '<li class="note">That was the last one. It starts again from the top.</li>';
      return;
    }
    if (A && A.sem) {
      const limit = semanticPoolSize();
      if (!semanticNextOpen) return;
      if (sub) {
        sub.textContent = 'Cross-references that also fit your topic range';
        sub.hidden = false;
      }
      const e = ADJ[cur.i], matches = [];
      for (let k = 0; k < e.length; k += 3) {
        const v = e[k], n = spanOf(v, e[k + 1]);
        if (v === cur.i || !semanticSpanInRange(v, n, limit) || !spanInScope(v, n)) continue;
        matches.push({ v, n, votes: e[k + 2] });
      }
      ul.innerHTML = matches.slice(0, 3).map(x => {
        const quote = (VTEXT[x.v] || '').trim();
        const snippet = quote.length > 66 ? quote.slice(0, 63).trimEnd() + '…' : quote;
        const rank = A.pos[x.v] + 1;
        const ref = refOf(x.v, x.n);
        return '<li class="semantic-branch-card"><div class="semantic-branch-row">' +
          '<button class="semantic-branch-go" type="button" data-t="' + x.v + '" data-n="' + x.n + '" data-v="' + x.votes + '" aria-label="Branch to ' + esc(ref) + '">' +
          '<span class="semantic-branch-top"><span class="semantic-branch-ref">' + esc(ref) + '</span>' +
          '<span class="semantic-branch-rank">IN RANGE · ' + rank + '/' + limit + '</span></span>' +
          '<span class="semantic-branch-quote">“' + esc(snippet) + '”</span>' +
          '<span class="semantic-branch-strength">' + x.votes + ' TSK links</span></button></div></li>';
      }).join('') || '<li class="note">No cross-reference from this verse is in your topic range. It will read on, or return to a verse near your topic.</li>';
      return;
    }
    const e = ADJ[cur.i], k0 = K();
    let h = '', shown = 0;
    for (let k = 0; k < e.length && shown < 6; k += 3) {
      if (CAT === 'all' && A && A.pos[e[k]] >= k0) continue;
      if (!spanInScope(e[k], e[k + 1])) continue;
      shown++;
      h += '<li><button type="button" data-t="' + e[k] + '" data-n="' + e[k + 1] + '" data-v="' + e[k + 2] + '">' +
        esc(refOf(e[k], e[k + 1])) + '<span>' + e[k + 2] + '</span></button></li>';
    }
    ul.innerHTML = h || '<li class="note">' + (CAT === 'all'
      ? 'No on-topic link from this verse. It will read on, or return to a verse near your topic.'
      : 'No ' + esc(catLabel()) + ' links from this verse. It will read on, or return within ' + esc(catLabel()) + '.') + '</li>';
  }

  function show(step) {
    if (omittedStep && omittedStep !== step) omittedStep = null;
    cur = step;
    // Keep the playlist pointer on the verse actually on screen. The audio
    // pipeline prefetches the next verse, so without this the pointer (and the
    // next-match list, shuffle/scope re-filtering, and resumed playback) can
    // sit one ahead of what is displayed.
    if (PL && PL.list) {
      const p = PL.list.indexOf(step.i);
      if (p >= 0) PL.pos = p;
    }
    if (!step.shown) {
      step.shown = true;
      trail.unshift(step);
      if (trail.length > 80) trail.pop();
      S.step++;
      for (let k = 0; k < step.n; k++) S.last.set(step.i + k, S.step);
      renderTrail();
    }
    const st = $('stage');
    st.classList.remove('fade');
    void st.offsetWidth;
    st.classList.add('fade');
    $('refLabel').textContent = refOf(step.i, step.n);
    $('via').textContent = viaText(step);

    let h = '';
    for (let k = 0; k < step.n; k++) {
      const t = VTEXT[step.i + k];
      h += (step.n > 1 ? '<sup>' + (i2v(step.i + k)) + '</sup>' : '') +
        (t ? esc(t) : '<span class="omitted">This verse is not included in the Berean Standard Bible.</span>') + ' ';
    }
    $('verseText').innerHTML = h;
    renderSemanticRange();
    renderNext();
    updateFloatMeta();
    scheduleJourneySave();
  }

  function i2v(i) {
    const k = chapOf(i);
    return i - chapStart[k] + 1;
  }

  function setPlayLabels(on) {
    const label = on ? 'Pause' : 'Play';
    const aria = on ? 'Pause scripture' : 'Play scripture';
    for (const id of ['play', 'floatPlay']) {
      const b = $(id);
      if (!b) continue;
      b.textContent = label;
      b.setAttribute('aria-label', aria);
    }
  }

  function updateFloatMeta() {
    const refEl = $('floatRef'), st = $('floatStatus');
    if (!refEl || !st) return;
    refEl.textContent = refOf(cur.i, cur.n);
    st.textContent = (running ? 'Playing' : 'Paused') + ' · ' + BIBLES[BIBLE].name;
  }

  function setRunning(on) {
    running = on;
    setPlayLabels(on);
    updateFloatMeta();
  }

  function togglePlayback() {
    if (running) pause();
    else if (omittedStep && omittedStep === cur) resumeAfterOmitted();
    else go(cur);
  }

  function nextVerse() {
    const wasOmitted = omittedStep && omittedStep === cur;
    const nx = advance();
    if (wasOmitted) $('seedNote').textContent = '';
    if (running) go(nx);
    else show(nx);
  }

  /* ---------- Floating phone transport visibility ---------- */
  const floatMedia = window.matchMedia('(max-width: 899px)');
  let floatRaf = 0;

  function isEditableTarget() {
    const el = document.activeElement;
    if (!el) return false;
    if (el.isContentEditable) return true;
    if (!/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return false;
    return !/^(checkbox|radio|range|button)$/.test(el.type || '');
  }

  function syncFloatVisibility() {
    const dock = $('floatDock');
    if (!dock) return;
    const transport = document.querySelector('.transport');
    let transportInView = true;
    if (transport) {
      const r = transport.getBoundingClientRect();
      transportInView = r.bottom > 0 && r.top < window.innerHeight;
    }
    const visible = floatMedia.matches && !transportInView && !isEditableTarget();
    if (dock.hidden === visible) {
      dock.hidden = !visible;
      document.body.classList.toggle('float-dock-visible', visible);
      if (!visible) setSheet(false);
    }
  }

  function scheduleFloatSync() {
    if (floatRaf) return;
    floatRaf = requestAnimationFrame(() => {
      floatRaf = 0;
      syncFloatVisibility();
    });
  }

  function go(step) {
    token++;
    cur = step;
    setRunning(true);
    player.start(step);
  }

  function pause() {
    token++;
    setRunning(false);
    player.stop();
  }

  function advance() {
    if (PL) {
      // Step from the verse on screen, not from PL.pos: the audio pipeline
      // enqueues ahead, so PL.pos is usually already one past `cur`. Stepping
      // PL.pos directly would skip a match on resume, Skip/Next, or a restore.
      let p = PL.list.indexOf(cur.i);
      if (p < 0) p = PL.pos - 1;   // scope re-filter left the pointer on the next in-scope verse
      PL.pos = p + 1;
      if (PL.pos >= PL.list.length) {
        PL.pos = 0;
        applyShuffle();
      }
      return playlistStep(PL.pos);
    }
    ensureAnchor();
    return chooseNext(cur, A, S, +$('jump').value / 100, K());
  }

  const playlistStep = p => ({
    i: PL.list[p],
    n: 1,
    via: PL.kind === 'search' ? 'search' : 'word',
    k: p,
    total: PL.list.length
  });

  function applyShuffle() {
    const src = PL.filt || PL.base;
    if (!$('shuffle').checked) {
      PL.list = src;
      return;
    }
    const a = [...src];
    for (let k = a.length - 1; k > 0; k--) {
      const j = Math.floor(rand() * (k + 1));
      [a[k], a[j]] = [a[j], a[k]];
    }
    PL.list = a;
  }

  // A prefetched verse is one step ahead of the screen. After the playlist is
  // re-filtered or re-shuffled, discard any queued step that is no longer the
  // upcoming one, so playback cannot skip a match or read outside the new set.
  function syncQueuedPlaylist() {
    if (!running || !PL || !PL.list.length) return;
    const at = PL.list.indexOf(cur.i);
    const nextIdx = at >= 0 ? at + 1 : PL.pos;
    const next = nextIdx < PL.list.length ? PL.list[nextIdx] : null;
    player.retain(step => step.i === cur.i || step.i === next);
  }

  function renderPicker(q, active) {
    const raw = wordSearch(q), box = $('words');
    box.dataset.q = q;
    box.dataset.mode = 'topic';
    if (!raw.length) { box.hidden = true; return; }
    let c = raw;
    if (CAT !== 'all') {
      c = raw.filter(x => idInScope(x.id));
      if (!c.length) {
        box.hidden = true;
        if (!PL) $('seedNote').innerHTML = 'No original words for “' + esc(q) + '” occur within ' + esc(catLabel()) + '. They appear in: ' + catAdviceHtml(idVerses(raw.map(x => x.id)), q);
        return;
      }
    }
    box.hidden = false;
    $('wordsHead').textContent = 'Study the original word' + scopeSuffix();
    $('wlist').innerHTML = '<button class="wchip" type="button" data-id="" aria-pressed="' + !active + '"><span class="wl">All meanings</span><span class="wg">Verses about “' + esc(q) + '” in any sense, following cross-references.</span></button>' +
      c.map(x => {
        const d = SW.d[x.id];
        return '<button class="wchip" type="button" data-id="' + x.id + '" aria-pressed="' + (x.id === active) + '">' +
          '<span class="wl" dir="auto">' + esc(d[0]) + '</span>' +
          '<span class="wx">' + esc(d[1]) + ' · ' + x.id + ' · ' + x.total + ' verses</span>' +
          '<span class="wg">' + esc(d[2]) + '</span>' +
          '<span class="wg">KJV: ' + esc(d[3]) + '</span></button>';
      }).join('') +
      '<a class="word-root-link" href="roots.html?word=' + encodeURIComponent(active || c[0].id) + '">Explore this word family →</a>';
  }

  function startWordList(ids, label, fromVerse) {
    ids = Array.from(new Set(ids)).filter(id => SW.d[id] && SW.o[id]);
    if (!ids.length) return false;
    const id = ids[0];
    const base = occOfMany(ids);
    const d = SW.d[id];
    const title = label || (ids.length > 1 ? d[0] + ' word family' : d[0] + ' (' + id + ')');
    beginNewWalk(title);
    PL = { kind: 'word', id, ids, label: title, base, filt: null, list: base, pos: 0 };
    const rootLink = $('findRootLink');
    if (rootLink) rootLink.href = 'roots.html?word=' + encodeURIComponent(id);
    try { sessionStorage.setItem('et_root_last', id); } catch (e) {}
    $('shuffleWrap').hidden = false;
    const filt = base.filter(catOK);
    updateCatGrey(base);
    if (!filt.length) {
      $('seedNote').innerHTML = 'No ' + esc(catLabel()) + ' verses contain ' + esc(title) + ' — playing all ' + base.length + '. It appears in: ' + catAdviceHtml(base);
    } else if (filt.length < base.length) {
      PL.filt = filt;
      $('seedNote').textContent = 'Playing ' + filt.length + ' of ' + base.length + ' verses with ' + title + ' within ' + catLabel() + ($('shuffle').checked ? ', shuffled.' : '.');
    } else {
      $('seedNote').textContent = 'Playing all ' + base.length + ' verses with ' + title + ' ' + ($('shuffle').checked ? 'in shuffled order.' : 'in Bible order.');
    }
    applyShuffle();
    // A family walk started from a verse opens at that verse when it belongs to
    // the family. Otherwise continue from the next occurrence in Bible order.
    if (Number.isInteger(fromVerse) && fromVerse >= 0 && fromVerse < TEXT.length) {
      let p = PL.list.indexOf(fromVerse);
      if (p < 0 && !$('shuffle').checked) {
        p = PL.list.findIndex(v => v >= fromVerse);
        if (p < 0) p = 0;
      }
      if (p >= 0) PL.pos = p;
    }
    $('versePreview').hidden = true;
    if ($('words').dataset.mode === 'verse' && lastRoot) renderRootPicker(lastRoot.v, lastRoot.word, id, true);
    else if ($('words').dataset.q) renderPicker($('words').dataset.q, id);
    else $('words').hidden = true;
    const step = playlistStep(PL.pos);
    show(step);
    go(step);
    return true;
  }

  function startWord(id, fromVerse) {
    return startWordList([id], '', fromVerse);
  }

  // A search playlist is the hard-constrained counterpart to a word playlist:
  // every matching verse, in Bible order (or shuffled), looping at the end.
  function startSearchPlaylist(q, matches) {
    const note = $('seedNote');
    const base = Array.from(matches).sort((a, b) => a - b);
    if (!base.length) {
      note.innerHTML = 'No verses matched “' + esc(q) + '”. Check the spelling, try a broader word, or use <code>sincer*</code> for inflections.' +
        (BIBLE === 'bsb' ? ' Search uses King James wording, which may differ from the BSB.' : '');
      return;
    }
    beginNewWalk(q);
    const inScope = CAT === 'all' ? null : base.filter(catOK);
    const label = '“' + q + '”';
    PL = {
      kind: 'search',
      query: q,
      label,
      base,
      filt: inScope && inScope.length ? inScope : null,
      list: inScope && inScope.length ? inScope : base,
      pos: 0
    };
    THEME = null;
    $('shuffleWrap').hidden = false;
    updateCatGrey(base);
    if (!inScope) {
      note.textContent = 'Playing all ' + base.length + ' matches for ' + label +
        ($('shuffle').checked ? ' in shuffled order.' : ' in Bible order.') + ' It loops through the matches.' +
        (BIBLE === 'bsb' ? ' Search uses King James wording; the BSB is used for playback.' : '');
    } else if (!inScope.length) {
      note.innerHTML = 'No ' + esc(catLabel()) + ' verses match ' + esc(label) + ' — playing all ' + base.length +
        '. Matches appear in: ' + catAdviceHtml(base, q);
    } else {
      note.textContent = 'Playing ' + inScope.length + ' of ' + base.length + ' matches for ' + label + ' within ' + catLabel() +
        ($('shuffle').checked ? ' in shuffled order.' : ' in Bible order.') + ' It loops through the matches.' +
        (BIBLE === 'bsb' ? ' Search uses King James wording; the BSB is used for playback.' : '');
    }
    applyShuffle();
    $('versePreview').hidden = true;
    clearPickerContext();
    const step = playlistStep(0);
    show(step);
    go(step);
  }

  function startSearch(q) {
    const note = $('seedNote');
    clearPickerContext();
    $('versePreview').hidden = true;
    if (/[+;]/.test(q)) {
      note.textContent = 'Advanced search uses AND, OR, and NOT. The + and ; separators are for compound seeds and cannot be mixed with advanced search.';
      return;
    }
    const built = runSearch(q);
    if (built.error) {
      note.textContent = built.error;
      return;
    }
    startSearchPlaylist(q, built.matches);
  }

  /* ---------- Verse Preview: word-as-seed choice ---------- */
  let VP = null;        // previewed reference { i, n, label }
  let lastRoot = null;  // last verse-word picker context { v, word }

  // Select-part mode is scoped to the reference preview only. The live listening
  // stage deliberately keeps playback controls and never shows this prompt.
  let vpSelecting = false;
  let vpSel = { anchor: null, focus: null, done: false };
  let vpTokens = [];
  let vpDrag = null;
  let vpSuppressClick = false;

  function clearPickerContext() {
    const box = $('words');
    box.hidden = true;
    box.dataset.q = '';
    box.dataset.mode = '';
    $('wlist').innerHTML = '';
    lastRoot = null;
  }

  /* ---------- Journey continuity (same tab only) ---------- */
  // The journey lives on index.html while root study lives on roots.html.
  // Persist the working journey in sessionStorage so the Journey link (and the
  // browser back button) return to the exact verse, word list, picker, scope and
  // translation instead of restarting at the default seed. A fresh tab starts
  // fresh, matching the root page's session-only memory.
  function savedStep(o) {
    if (!o || !Number.isInteger(o.i) || o.i < 0 || o.i >= TEXT.length) return null;
    const n = Math.max(1, Math.min(Number.isInteger(o.n) ? o.n : 1, spanOf(o.i, o.n || 1)));
    const s = { i: o.i, n, via: typeof o.via === 'string' ? o.via : 'seed', shown: true };
    if (Number.isInteger(o.from)) s.from = o.from;
    if (Number.isInteger(o.votes)) s.votes = o.votes;
    if (Number.isInteger(o.k)) s.k = o.k;
    if (Number.isInteger(o.total)) s.total = o.total;
    if (o.rangeWidened === true) s.rangeWidened = true;
    return s;
  }

  function saveJourneyState() {
    try {
      const plState = PL ? {
        kind: PL.kind || 'word',
        id: PL.id,
        ids: PL.ids,
        query: PL.query,
        label: PL.label,
        base: PL.base,
        filt: PL.filt,
        list: PL.list,
        pos: PL.pos
      } : null;
      if (!A) {
        A = anchorFromRef(cur.i, cur.n, false);
        A_SPEC = { type: 'ref', i: cur.i, n: cur.n, whole: false };
      }
      const box = $('words');
      const state = {
        v: 1,
        startedAt: sessionStartedAt,
        title: sessionTitle,
        cur: cur,
        trail: trail,
        S: { step: S.step, last: Array.from(S.last) },
        anchor: A_SPEC,
        pl: plState,
        bible: BIBLE,
        cat: CAT,
        shuffle: !!$('shuffle').checked,
        vp: VP,
        vpVisible: !$('versePreview').hidden,
        picker: {
          mode: box.dataset.mode || '',
          q: box.dataset.q || '',
          root: lastRoot ? { v: lastRoot.v, word: lastRoot.word } : null,
          visible: !box.hidden
        },
        note: $('seedNote').innerHTML,
        q: $('q').value
      };
      // Keep the save immutable. In particular, archive-before-reset must not
      // retain the live `trail` array, which beginNewWalk immediately clears.
      const snapshot = JSON.parse(JSON.stringify(state));
      sessionStorage.setItem(JOURNEY_KEY, JSON.stringify(snapshot));
      if (window.ETCloud) ETCloud.queueJourney(snapshot);
      return snapshot;
    } catch (e) {}
    return null;
  }

  function archiveCurrentWalk(urgent) {
    if (!window.ETCloud || sessionArchived || sessionArchiving) return false;
    if (!sessionStartedAt || !trail.length) return false;
    const snapshot = saveJourneyState();
    if (!snapshot || !snapshot.trail || !snapshot.trail.length) return false;
    sessionArchiving = true;
    sessionArchived = true;
    const record = {
      journey: snapshot,
      title: sessionTitle || snapshot.title || refOf(snapshot.cur.i, snapshot.cur.n),
      currentRef: refOf(snapshot.cur.i, snapshot.cur.n),
      startedAt: sessionStartedAt
    };
    Promise.resolve(ETCloud.archiveWalk(record, { urgent: !!urgent })).then(ok => {
      sessionArchiving = false;
      if (!ok) sessionArchived = false;
    }, () => {
      sessionArchiving = false;
      sessionArchived = false;
    });
    return true;
  }

  function beginNewWalk(title) {
    const previous = saveJourneyState();
    if (previous && sessionStartedAt && previous.trail && previous.trail.length && window.ETCloud && !sessionArchived) {
      ETCloud.archiveWalk({
        journey: previous,
        title: sessionTitle || previous.title || refOf(previous.cur.i, previous.cur.n),
        currentRef: refOf(previous.cur.i, previous.cur.n),
        startedAt: sessionStartedAt
      });
    }
    sessionStartedAt = new Date().toISOString();
    sessionTitle = String(title || 'Scripture walk').trim().slice(0, 180);
    sessionArchived = false;
    sessionArchiving = false;
    trail.length = 0;
    S = { step: 0, last: new Map() };
    renderTrail();
  }

  // Save shortly after each change, not only on unload: pagehide is unreliable
  // on mobile, and signed-in users expect their place to survive a closed tab.
  let journeySaveTimer = 0;
  function scheduleJourneySave() {
    if (journeySaveTimer) clearTimeout(journeySaveTimer);
    journeySaveTimer = setTimeout(() => {
      journeySaveTimer = 0;
      saveJourneyState();
    }, 1000);
  }

  function collectSettings() {
    const out = {};
    for (const k of ['voice', 'cat', 'theme', 'palette', 'jump', 'focus', 'rate', 'gap']) {
      const v = load(k);
      if (v !== null && v !== '') out[k] = v;
    }
    return out;
  }

  function applyCloudSettings(s) {
    if (!s || typeof s !== 'object') return;
    if (typeof s.theme === 'string') applyTheme(s.theme);
    if (typeof s.palette === 'string') applyPalette(s.palette);
    for (const id of ['jump', 'focus', 'rate', 'gap']) {
      if (s[id] === undefined || s[id] === null) continue;
      const el = $(id);
      if (el && String(el.value) !== String(s[id])) {
        el.value = s[id];
        el.dispatchEvent(new Event('input'));
      }
    }
    if (typeof s.voice === 'string' && s.voice) {
      store('voice', s.voice);
      loadVoices();
    }
    if (typeof s.cat === 'string') setCat(s.cat, true);
  }

  function readJourneyState() {
    try {
      const raw = sessionStorage.getItem(JOURNEY_KEY);
      if (!raw) return null;
      const state = JSON.parse(raw);
      return state && state.v === 1 ? state : null;
    } catch (e) { return null; }
  }

  async function restoreJourneyState(st) {
    const ct = savedStep(st.cur);
    if (!ct) return false;
    sessionStartedAt = typeof st.startedAt === 'string' ? st.startedAt : new Date().toISOString();
    sessionTitle = typeof st.title === 'string' && st.title ? st.title :
      (st.anchor && (st.anchor.q || (Array.isArray(st.anchor.parts) ? st.anchor.parts.join(' + ') : ''))) ||
      (st.pl && (st.pl.label || st.pl.query)) || refOf(ct.i, ct.n);
    if (st.bible === 'bsb') {
      try { await loadBSB(); } catch (e) { st.bible = 'kjv'; }
    }
    setBible(st.bible === 'bsb' && BSB ? 'bsb' : 'kjv');
    if (st.cat in CATS) setCat(st.cat, true);

    A_SPEC = st.anchor && typeof st.anchor === 'object' ? st.anchor : null;
    THEME = null;
    if (A_SPEC && A_SPEC.type === 'ref' && Number.isInteger(A_SPEC.i)) {
      A = anchorFromRef(A_SPEC.i, A_SPEC.n || 1, !!A_SPEC.whole);
    } else if (A_SPEC && A_SPEC.type === 'phrase' && typeof A_SPEC.q === 'string' && Number.isInteger(A_SPEC.i)) {
      A = anchorFromPhrase(A_SPEC.q, A_SPEC.i);
    } else if (A_SPEC && A_SPEC.type === 'topic' && typeof A_SPEC.q === 'string') {
      const tq = A_SPEC.q;
      let tres = null;
      // Rebuild a semantic anchor only if the model is already warm (or warming);
      // a cold page load restores immediately with the lexical anchor.
      if (A_SPEC.sem && semMode && semUsable()) {
        const st = semStatus();
        if (st.state === 'ready' || st.state === 'loading') {
          try {
            const wait = st.state === 'ready' ? SEM_WAIT_SEARCH_MS : 5000;
            const ranked = await withTimeout(semApi().search(tq), wait, 'semantic timed out');
            tres = semanticTopicResults(searchTopic(tq), ranked);
          } catch (e) { tres = null; }
        }
      }
      if (!tres || !tres.ids.length) {
        tres = searchTopic(tq);
        tres.semantic = false;
      }
      A = anchorFromTopic(tres);
      A_SPEC = { type: 'topic', q: tq, sem: !!tres.semantic };
    } else if (A_SPEC && A_SPEC.type === 'compound' && Array.isArray(A_SPEC.parts) && A_SPEC.parts.length > 1) {
      const built = buildCompound(A_SPEC.parts);
      if (built.error) {
        A = anchorFromRef(ct.i, ct.n, false);
        A_SPEC = { type: 'ref', i: ct.i, n: ct.n, whole: false };
      } else {
        A = built.A;
        THEME = built.theme;
        A_SPEC = { type: 'compound', parts: A_SPEC.parts.slice() };
      }
    } else {
      A = anchorFromRef(ct.i, ct.n, false);
      A_SPEC = { type: 'ref', i: ct.i, n: ct.n, whole: false };
    }

    trail.length = 0;
    for (const o of (Array.isArray(st.trail) ? st.trail : [])) {
      const s = savedStep(o);
      if (s) trail.push(s);
    }
    if (!trail.length || trail[0].i !== ct.i || trail[0].n !== ct.n) trail.unshift(ct);
    if (trail.length > 80) trail.length = 80;

    cur = ct;
    S = { step: 0, last: new Map() };
    if (st.S && Number.isInteger(st.S.step)) S.step = Math.max(0, st.S.step);
    if (st.S && Array.isArray(st.S.last)) {
      for (const pair of st.S.last) {
        if (Array.isArray(pair) && Number.isInteger(pair[0]) && Number.isInteger(pair[1])) {
          S.last.set(pair[0], pair[1]);
        }
      }
    }
    S.step = Math.max(S.step, trail.length);

    PL = null;
    const okVerse = v => Number.isInteger(v) && v >= 0 && v < TEXT.length;
    if (st.pl && st.pl.kind === 'search' && typeof st.pl.query === 'string') {
      let base = Array.isArray(st.pl.base) ? st.pl.base.filter(okVerse) : [];
      if (!base.length) {
        const built = runSearch(st.pl.query);
        if (!built.error) base = Array.from(built.matches).sort((a, b) => a - b);
      }
      if (base.length) {
        const filt = Array.isArray(st.pl.filt) ? st.pl.filt.filter(okVerse) : null;
        const list = Array.isArray(st.pl.list) ? st.pl.list.filter(okVerse) : (filt && filt.length ? filt : base);
        PL = {
          kind: 'search',
          query: st.pl.query,
          label: typeof st.pl.label === 'string' ? st.pl.label : '“' + st.pl.query + '”',
          base,
          filt: filt && filt.length ? filt : null,
          list: list.length ? list : base,
          pos: Math.max(0, Math.min(Number.isInteger(st.pl.pos) ? st.pl.pos : 0, Math.max(0, (list.length ? list : base).length - 1)))
        };
        if (PL.pos >= PL.list.length) PL.pos = 0;
      }
    } else if (st.pl && Array.isArray(st.pl.ids) && st.pl.ids.length) {
      const ids = st.pl.ids.filter(id => SW.d[id] && SW.o[id]);
      if (ids.length) {
        const base = Array.isArray(st.pl.base) && st.pl.base.length ? st.pl.base.filter(okVerse) : occOfMany(ids);
        const filt = Array.isArray(st.pl.filt) && st.pl.filt.length ? st.pl.filt.filter(okVerse) : null;
        const list = Array.isArray(st.pl.list) && st.pl.list.length ? st.pl.list.filter(okVerse) : (filt || base);
        PL = {
          kind: 'word',
          id: ids.indexOf(st.pl.id) >= 0 ? st.pl.id : ids[0],
          ids,
          label: typeof st.pl.label === 'string' ? st.pl.label : '',
          base: base.length ? base : occOfMany(ids),
          filt: filt && filt.length ? filt : null,
          list: list.length ? list : base,
          pos: Math.max(0, Math.min(Number.isInteger(st.pl.pos) ? st.pl.pos : 0, Math.max(0, list.length - 1)))
        };
        if (PL.pos >= PL.list.length) PL.pos = 0;
        const rootLink = $('findRootLink');
        if (rootLink) rootLink.href = 'roots.html?word=' + encodeURIComponent(PL.id);
        try { sessionStorage.setItem('et_root_last', PL.id); } catch (e) {}
      }
    }
    $('shuffle').checked = !!st.shuffle;
    $('shuffleWrap').hidden = !PL;

    let grey = PL ? PL.base : null;
    if (!grey && THEME) grey = Array.from(THEME);
    if (!grey && A_SPEC && A_SPEC.type === 'topic') {
      try { grey = searchTopic(A_SPEC.q).ids; } catch (e) { grey = null; }
    }
    if (!grey && A_SPEC && A_SPEC.type === 'phrase') {
      try { grey = Array.from(topicHitVerses(A_SPEC.q)); } catch (e) { grey = null; }
    }
    updateCatGrey(grey);

    VP = null;
    $('versePreview').hidden = true;
    if (st.vp && Number.isInteger(st.vp.i)) {
      const vp = { i: st.vp.i, n: Math.max(1, st.vp.n || 1), label: st.vp.label || refOf(st.vp.i, st.vp.n || 1) };
      showVersePreview(vp);
      if (!st.vpVisible) { $('versePreview').hidden = true; VP = null; }
    }

    const box = $('words');
    const pk = st.picker || {};
    box.dataset.q = typeof pk.q === 'string' ? pk.q : '';
    box.dataset.mode = typeof pk.mode === 'string' ? pk.mode : '';
    box.hidden = true;
    lastRoot = pk.root && Number.isInteger(pk.root.v) ? { v: pk.root.v, word: pk.root.word || '' } : null;
    if (pk.visible && pk.mode === 'verse' && lastRoot) {
      renderRootPicker(lastRoot.v, lastRoot.word, PL ? PL.id : undefined, true);
    } else if (pk.visible && pk.mode === 'topic' && pk.q) {
      renderPicker(pk.q, PL ? PL.id : undefined);
    }

    $('q').value = typeof st.q === 'string' ? st.q : '';
    show(cur);
    if (typeof st.note === 'string') $('seedNote').innerHTML = st.note;
    renderNext();
    return true;
  }

  function showVersePreview(r) {
    VP = r;
    vpSelecting = false;
    vpSel = { anchor: null, focus: null, done: false };
    vpTokens = [];
    vpDrag = null;
    vpSuppressClick = false;
    const box = $('versePreview');
    box.hidden = false;
    $('vpRef').textContent = r.label;
    $('vpWholeVerse').textContent = r.n > 1 ? 'Use this passage as seed' : 'Use this verse as seed';
    renderVpPreviewText();
    syncVpSelectUi();
    renderSemanticRange();
  }

  function closeVersePreview() {
    VP = null;
    vpSelecting = false;
    vpSel = { anchor: null, focus: null, done: false };
    vpTokens = [];
    vpDrag = null;
    vpSuppressClick = false;
    $('versePreview').hidden = true;
    renderSemanticRange();
    scheduleJourneySave();
  }

  function vpPhrase(raw) {
    return String(raw || '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
  }

  function vpShortPhrase(s, max) {
    return s.length > max ? s.slice(0, max - 1).replace(/\s+$/, '') + '…' : s;
  }

  function vpSelectedRange() {
    if (!vpTokens.length || vpSel.anchor == null || vpSel.focus == null) return null;
    const from = Math.min(vpSel.anchor, vpSel.focus);
    const to = Math.max(vpSel.anchor, vpSel.focus);
    if (from < 0 || to >= vpTokens.length) return null;
    return { from, to };
  }

  function vpSelectedPhrase() {
    const range = vpSelectedRange();
    if (!range) return '';
    return vpPhrase(vpTokens.slice(range.from, range.to + 1).map(t => t.text).join(' '));
  }

  function vpPhraseHasTerms(phrase) {
    return phraseSeedTerms(phrase).length > 0;
  }

  function renderVpPreviewText() {
    if (!VP) return;
    const r = VP;
    const plain = BIBLE === 'bsb';
    const hint = $('vpHint');
    hint.hidden = !plain;
    if (plain) {
      $('vpHintText').textContent = stepIsOmitted(r)
        ? 'This verse is available in the King James Version.'
        : 'Root words are available in the King James Version.';
    }
    let h = '';
    const tokens = [];
    for (let k = 0; k < r.n; k++) {
      const v = r.i + k;
      if (r.n > 1) h += '<span class="vpv">' + i2v(v) + '</span>';
      const t = VTEXT[v];
      if (!t) {
        h += '<span class="omitted">Not included in the Berean Standard Bible.</span> ';
        continue;
      }
      if (vpSelecting) {
        // In selection mode every word is a selectable token, including stop
        // words, so a phrase can cross punctuation and verse boundaries.
        for (const part of t.split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) { h += part; continue; }
          if (!/[A-Za-z0-9]/.test(part)) { h += esc(part); continue; }
          const ki = tokens.length;
          tokens.push({ text: part, v });
          h += '<button class="vps-word" type="button" data-k="' + ki + '" data-v="' + v +
            '" aria-pressed="false" title="Select this word">' + esc(part) + '</button>';
        }
        h += ' ';
        continue;
      }
      if (plain) {
        // Strong's tagging is KJV-only, so the BSB preview is plain text.
        h += esc(t) + ' ';
        continue;
      }
      for (const w of t.split(' ')) {
        const clean = w.toLowerCase().replace(/[^a-z]/g, '');
        if (!clean || STOP.has(clean)) { h += esc(w) + ' '; continue; }
        h += '<button class="vpword" type="button" data-v="' + v + '" data-w="' + esc(w) + '" title="Seed the journey with this word">' + esc(w) + '</button> ';
      }
    }
    vpTokens = tokens;
    $('vpText').innerHTML = h;
    syncVpSelection();
  }

  function syncVpSelectUi() {
    const prompt = $('vpSelectPrompt');
    const toggle = $('vpSelectToggle');
    if (!prompt || !toggle) return;
    prompt.hidden = vpSelecting;
    toggle.hidden = vpSelecting;
    $('vpSelectTools').hidden = !vpSelecting;
    $('vpSelectHint').hidden = !vpSelecting;
    $('vpSelectConfirm').hidden = !vpSelecting;
    toggle.setAttribute('aria-expanded', vpSelecting ? 'true' : 'false');
    $('vpText').classList.toggle('is-selecting', vpSelecting);
    if (VP) {
      prompt.textContent = VP.n > 1
        ? 'Would you like to select part of this passage?'
        : 'Would you like to select part of this verse?';
    }
    if (vpSelecting) syncVpSelection();
  }

  function syncVpSelection() {
    const range = vpSelectedRange();
    document.querySelectorAll('#vpText .vps-word').forEach(el => {
      const k = +el.dataset.k;
      const on = !!range && k >= range.from && k <= range.to;
      el.classList.toggle('is-selected', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const phrase = vpSelectedPhrase();
    const usable = !!phrase && vpPhraseHasTerms(phrase);
    const btn = $('vpUseSelection');
    if (btn) {
      btn.disabled = !usable;
      btn.textContent = usable
        ? 'Use “' + vpShortPhrase(phrase, 54) + '” as seed'
        : 'Use selected part as seed';
    }
    $('vpSelectPreview').textContent = phrase ? '“' + phrase + '”' : 'Select a word or phrase.';
  }

  function startVpSelect() {
    if (!VP) return;
    if (!$('words').hidden) clearPickerContext();
    vpSelecting = true;
    vpSel = { anchor: null, focus: null, done: false };
    vpDrag = null;
    vpSuppressClick = false;
    renderVpPreviewText();
    syncVpSelectUi();
    const box = $('versePreview');
    if (box) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const first = document.querySelector('#vpText .vps-word');
    if (first) first.focus({ preventScroll: true });
  }

  function cancelVpSelect(focusToggle) {
    vpSelecting = false;
    vpSel = { anchor: null, focus: null, done: false };
    vpTokens = [];
    vpDrag = null;
    vpSuppressClick = false;
    renderVpPreviewText();
    syncVpSelectUi();
    if (focusToggle !== false) $('vpSelectToggle').focus();
  }

  function clearVpSelection() {
    vpSel = { anchor: null, focus: null, done: false };
    syncVpSelection();
  }

  function vpTapToken(k, extend) {
    if (!vpSelecting || !Number.isInteger(k)) return;
    if (vpSel.anchor == null || (vpSel.done && !extend)) {
      vpSel = { anchor: k, focus: k, done: false };
    } else {
      vpSel.focus = k;
      vpSel.done = true;
    }
    syncVpSelection();
  }

  function useVpSelection() {
    const phrase = vpSelectedPhrase();
    const range = vpSelectedRange();
    if (!range || !phrase || !vpPhraseHasTerms(phrase)) return;
    startPhraseSeed(phrase, vpTokens[range.from].v);
  }

  // Which Strong's words occur in verse v (inverse of SW.o, via cached occurrence lists)
  const svCache = new Map();
  function strongsInVerse(v) {
    let a = svCache.get(v);
    if (!a) {
      a = [];
      for (const id in SW.o) {
        const occ = occOf(id);
        let lo = 0, hi = occ.length - 1, found = false;
        while (lo <= hi) {
          const m = (lo + hi) >> 1;
          if (occ[m] === v) { found = true; break; }
          if (occ[m] < v) lo = m + 1; else hi = m - 1;
        }
        if (found) a.push(id);
      }
      svCache.set(v, a);
    }
    return a;
  }

  // Root-word picker for one word of a specific verse
  function renderRootPicker(v, word, active, quiet) {
    if (!IDX) buildIndex();
    lastRoot = { v, word };
    const box = $('words');
    const st = stem((word.toLowerCase().match(/[a-z]+/g) || []).join(''));
    let cands = [], fallback = false;
    if (st) {
      cands = strongsInVerse(v).filter(id => {
        const k = SW.d[id][3].toLowerCase().match(/[a-z]{3,}/g) || [];
        return k.some(w => stem(w) === st);
      });
      if (!cands.length) {
        fallback = true;
        cands = wordSearch(word).map(x => x.id);
      }
    }
    box.dataset.q = word;
    box.dataset.mode = 'verse';
    if (!cands.length) {
      box.hidden = true;
      $('seedNote').textContent = 'No original-language entry matched “' + word + '” in this verse. Try another word.';
      return;
    }
    let shown = cands;
    if (CAT !== 'all') {
      shown = cands.filter(idInScope);
      if (!shown.length) {
        box.hidden = true;
        if (!PL) $('seedNote').innerHTML = 'No original words in ' + esc(refOf(v)) + ' occur within ' + esc(catLabel()) + '. They appear in: ' + catAdviceHtml(idVerses(cands), null, { v, w: word });
        return;
      }
    }
    box.hidden = false;
    $('wordsHead').textContent = (fallback
      ? 'Possible original words for “' + word + '”'
      : 'Original word behind “' + word + '” in ' + refOf(v)) + scopeSuffix();
    $('wlist').innerHTML = shown.map(id => {
      const d = SW.d[id];
      return '<button class="wchip" type="button" data-id="' + id + '" aria-pressed="' + (id === active) + '">' +
        '<span class="wl" dir="auto">' + esc(d[0]) + '</span>' +
        '<span class="wx">' + esc(d[1]) + ' · ' + id + ' · ' + occOf(id).length + ' verses</span>' +
        '<span class="wg">' + esc(d[2]) + '</span>' +
          '<span class="wg">KJV: ' + esc(d[3]) + '</span></button>';
      }).join('') +
      '<a class="word-root-link" href="roots.html?word=' + encodeURIComponent(active || shown[0]) + '">Explore this word family →</a>';
    if (shown.length && !quiet) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ---------- Semantic Jumps (optional, on-device) ---------- */
  // Lexical matching stays the default and the fallback. Semantical Jumps
  // embed plain topic seeds locally with MiniLM (js/semantic.js + worker) and
  // rank the precomputed BSB verse vectors in ml/. Nothing leaves the device.
  const SEMANTIC_JUMPS = true;        // set false to hide the toggle unless ?sem=1
  const SEM_WAIT_LOAD_MS = 15000;     // first use: wait this long for the model
  const SEM_WAIT_SEARCH_MS = 6000;    // warmed: wait this long for one encode
  const semQuery = new URLSearchParams(location.search).get('sem');
  const semFlag = SEMANTIC_JUMPS || semQuery === '1';
  let semMode = false;
  let startSeq = 0;

  const semApi = () => (semFlag && window.ETSemantic) ? window.ETSemantic : null;
  const semUsable = () => { const api = semApi(); return !!(api && api.supported()); };
  const semStatus = () => {
    const api = semApi();
    return api ? api.status() : { state: 'error', error: 'Semantic script not loaded', progress: null };
  };

  function renderSemStatus(extra) {
    const box = $('semStatus'), lexBtn = $('modeLexical'), semBtn = $('modeSemantic');
    if (!box) return;
    const ok = semUsable();
    if (lexBtn) lexBtn.setAttribute('aria-pressed', String(!semMode));
    if (semBtn) {
      semBtn.disabled = !ok;
      semBtn.setAttribute('aria-pressed', String(semMode && ok));
      semBtn.title = ok
        ? 'Search plain topic seeds by meaning with a small on-device model. First use loads about 45 MB once; nothing leaves this device.'
        : 'Semantical Jumps need the app served over http(s) or localhost with Web Workers.';
    }
    if (!semFlag) { box.textContent = ''; return; }
    if (extra) { box.textContent = extra; return; }
    if (!ok) {
      box.textContent = 'Semantical Jumps need the app served over http(s) or localhost. On file:// the app stays lexical.';
      return;
    }
    if (!semMode) {
      box.textContent = 'Lexical matches King James word stems. Semantical Jumps search by meaning, on this device.';
      return;
    }
    const st = semStatus(), pg = st.progress;
    if (st.state === 'ready') box.textContent = 'On-device meaning search · free · nothing leaves this device.';
    else if (st.state === 'error') box.textContent = 'Semantic model unavailable — Lexical Jumps are used as fallback.';
    else if (pg && pg.total) {
      const pct = Math.max(0, Math.min(100, Math.round(100 * pg.loaded / pg.total)));
      box.textContent = (pg.stage === 'vectors' ? 'Loading verse index' : 'Loading local model') + '… ' + pct + '% (one-time; then offline).';
    } else box.textContent = 'Starting the local model… (one-time load, then offline).';
  }

  function setSemMode(on) {
    on = !!on;
    if (on && !semUsable()) { renderSemStatus(); return; }
    semMode = on;
    try { localStorage.setItem('et_sem', on ? '1' : '0'); } catch (e) {}
    if (on) {
      const api = semApi();
      if (api) api.enable().catch(() => {});
    }
    renderSemStatus();
  }

  function withTimeout(promise, ms, message) {
    let timer = 0;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message || 'timed out')), ms);
      })
    ]).finally(() => clearTimeout(timer));
  }

  function semanticRank(q) {
    const api = semApi();
    if (!api || !api.supported()) return Promise.reject(new Error('Semantic Jumps are not available here'));
    const budget = api.status().state === 'ready' ? SEM_WAIT_SEARCH_MS : SEM_WAIT_LOAD_MS;
    return withTimeout(api.search(q), budget, 'semantic search timed out');
  }

  // Reshape semantic rankings into the { ids, match, terms } object the rest
  // of the journey code expects. Lexical query stems still feed `match`; the
  // top-25 stem profile in anchorFromTopic then comes from the semantic hits,
  // so meaning-only seeds (no KJV stems) still get a real word profile.
  function semanticTopicResults(lex, ranked) {
    const ids = [], seen = new Set();
    for (const v of (ranked && ranked.ids) || []) {
      if (Number.isInteger(v) && v >= 0 && v < TEXT.length && !seen.has(v)) {
        seen.add(v);
        ids.push(v);
      }
    }
    const match = new Map();
    if (lex && lex.match) for (const [id, m] of lex.match) match.set(id, m);
    return {
      ids,
      scores: (ranked && ranked.scores) || [],
      sims: (ranked && ranked.sims) || null,
      terms: (lex && lex.terms) || [],
      match,
      semantic: true
    };
  }

  function appendSeedNote(msg) {
    if (!msg) return;
    const note = $('seedNote');
    note.textContent = note.textContent ? note.textContent + ' ' + msg : msg;
  }

  function startTopicResult(q, res) {
    const note = $('seedNote');
    const semantic = !!res.semantic;
    beginNewWalk(q);
    setAnchor(anchorFromTopic(res), { type: 'topic', q, sem: semantic });
    updateCatGrey(res.ids);
    const top = res.ids.filter(catOK);
    let s;
    if (top.length) {
      s = pickFrom(top.slice(0, 8));
      note.textContent = semantic
        ? 'Semantical Jumps (local model): showing the ' + res.ids.length + ' nearest verses. Press ▶ Play to begin. Scope: ' + catLabel() + ' — ' + top.length + ' of ' + res.ids.length + ' in scope.'
        : 'Press ▶ Play or choose a root word below. Scope: ' + catLabel() + ' — ' + top.length + ' of ' + res.ids.length + ' matches.';
    } else {
      s = pickFrom(res.ids.slice(0, 8));
      note.innerHTML = semantic
        ? 'Semantical Jumps found ' + res.ids.length + ' nearest verses, but none in ' + esc(catLabel()) + ' — starting anywhere, while the walk stays in ' + esc(catLabel()) + '. Nearest matches appear in: ' + catAdviceHtml(res.ids, q)
        : 'No ' + esc(catLabel()) + ' verses match "' + esc(q) + '" — starting anywhere, but the walk will stay in ' + esc(catLabel()) + '. "' + esc(q) + '" appears in: ' + catAdviceHtml(res.ids, q);
    }
    renderPicker(q);
    const step = { i: s, n: 1, via: 'seed' };
    show(step);
    cur = step;
  }

  function startTopicLexical(q, fallbackMsg) {
    const note = $('seedNote');
    const res = searchTopic(q);
    if (!res.ids.length) {
      const sug = suggestTerms(q);
      if (sug.length) {
        note.innerHTML = 'No verses matched "' + esc(q) + '". ' + (BIBLE === 'bsb'
          ? 'Topic search uses King James wording, which may differ from the BSB.'
          : 'The King James wording may differ.') +
          '<div class="wlist" style="margin-top:6px">' +
          sug.map(w => '<button class="wchip" type="button" data-sug="' + esc(w) + '">' + esc(w) + '</button>').join('') +
          '</div>';
        appendSeedNote(fallbackMsg);
        return;
      }
      note.textContent = BIBLE === 'bsb'
        ? 'No verses matched "' + q + '". Topic search uses King James wording, so try another word or a reference such as John 3:16.'
        : 'No verses matched "' + q + '". The King James wording may differ, so try another word or a reference such as John 3:16.';
      appendSeedNote(fallbackMsg);
      return;
    }
    startTopicResult(q, res);
    appendSeedNote(fallbackMsg);
  }

  /* ---------- Starting Points ---------- */
  function startCompound(parts) {
    const note = $('seedNote');
    closeReferenceBrowser(false);
    clearPickerContext();
    $('versePreview').hidden = true;
    const built = buildCompound(parts);
    if (built.error) {
      note.textContent = built.error;
      return;
    }
    beginNewWalk(built.labels.join(' + '));
    setAnchor(built.A, { type: 'compound', parts: parts.slice() });
    THEME = built.theme;
    updateCatGrey(Array.from(built.theme));
    note.textContent = 'Walking the combined theme: ' + built.labels.join(' + ') + scopeSuffix() +
      '. The walk stays within verses that share this theme.';
    const step = { i: built.startVerse, n: 1, via: 'seed' };
    show(step);
    go(step);
  }

  // Phrase seeds bypass start(): selected Scripture can contain + or ;, and the
  // walk must anchor at the source verse instead of being parsed as a search.
  function startPhraseSeed(rawPhrase, fromVerse) {
    const phrase = vpPhrase(rawPhrase);
    const terms = phraseSeedTerms(phrase);
    if (!phrase || !terms.length) return false;
    const hasVerse = Number.isInteger(fromVerse) && fromVerse >= 0 && fromVerse < TEXT.length;
    const res = searchTopic(phrase);
    if (!hasVerse && !res.ids.length) return false;
    beginNewWalk(phrase);
    const startVerse = hasVerse ? fromVerse : res.ids[0];
    const prof = phraseProfile(phrase);
    const anchor = prof.size ? buildAnchor([[startVerse, 1]], prof) : anchorFromRef(startVerse, 1, false);
    const hits = Array.from(topicHitVerses(phrase));
    closeReferenceBrowser(false);
    clearPickerContext();
    $('versePreview').hidden = true;
    vpSelecting = false;
    vpSel = { anchor: null, focus: null, done: false };
    vpTokens = [];
    vpDrag = null;
    $('q').value = phrase;
    setAnchor(anchor, { type: 'phrase', q: phrase, i: startVerse });
    updateCatGrey(hits.length ? hits : null);
    $('seedNote').textContent = 'Starting at ' + refOf(startVerse) + ' and staying close to “' + phrase + '”' +
      scopeSuffix() + (prof.size ? '.' : '. No King James match for that wording, so the verse itself sets the focus.');
    go({ i: startVerse, n: 1, via: 'seed' });
    return true;
  }

  async function start(q) {
    q = String(q == null ? '' : q).trim();
    if (!q) return;
    const my = ++startSeq;
    closeReferenceBrowser(false);
    if (isAdvancedQuery(q)) {
      startSearch(q);
      return;
    }
    const parts = splitSeedExpressions(q);
    if (parts.length > 1) {
      startCompound(parts);
      return;
    }
    const note = $('seedNote');
    clearPickerContext();
    $('versePreview').hidden = true;
    const r = parseRef(q);
    if (r && r.error) {
      note.textContent = r.error;
      return;
    }
    if (r) {
      if (r.chapterOnly) {
        note.textContent = 'Working out which verses stay close to ' + r.label + '…';
        beginNewWalk(r.label);
        setAnchor(anchorFromRef(r.i, r.n, r.chapterOnly), { type: 'ref', i: r.i, n: r.n, whole: !!r.chapterOnly });
        note.textContent = 'Starting at ' + r.label + ' and staying close to its theme' + scopeSuffix() + '.';
        go({ i: r.i, n: r.n, via: 'seed' });
        return;
      }
      showVersePreview(r);
      note.textContent = BIBLE === 'bsb'
        ? (stepIsOmitted(r)
          ? 'This verse is not included in the Berean Standard Bible.'
          : 'Berean Standard Bible preview.')
        : 'Choose a word below, select part of the verse, or use the whole verse.';
      return;
    }
    const hint = seedKindHint(q);
    if (hint) {
      note.textContent = seedKindMessage(hint);
      return;
    }
    if (!semMode) {
      startTopicLexical(q);
      return;
    }
    // Semantical Jumps: plain single-topic seeds only. Everything above stays
    // lexical, and any failure or slow load falls back to lexical for this seed.
    if (!semUsable()) {
      startTopicLexical(q, 'Semantical Jumps need http(s) or localhost, so this seed used Lexical Jumps.');
      return;
    }
    const lex = searchTopic(q);
    note.textContent = 'Searching by meaning with the on-device model…';
    let ranked;
    try {
      ranked = await semanticRank(q);
    } catch (err) {
      if (my !== startSeq) return;
      const slow = /timed out/.test(String((err && err.message) || err));
      startTopicLexical(q, slow
        ? 'The local semantic model is still loading, so this seed used Lexical Jumps; try again in a moment.'
        : 'Semantic search was unavailable, so this seed used Lexical Jumps.');
      return;
    }
    if (my !== startSeq) return;
    const res = semanticTopicResults(lex, ranked);
    if (!res.ids.length) {
      startTopicLexical(q, 'Semantic search returned no verses, so this seed used Lexical Jumps.');
      return;
    }
    startTopicResult(q, res);
  }

  // Clipboard writes can fail outside a secure context or when the browser
  // denies permission, so fall back to the older selection-based copy.
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(() => legacyCopyText(text));
    }
    return legacyCopyText(text);
  }

  function legacyCopyText(text) {
    return new Promise((resolve, reject) => {
      const prevFocus = document.activeElement;
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, area.value.length);
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(area);
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus({ preventScroll: true }); } catch (e) {}
      }
      if (ok) resolve();
      else reject(new Error('Copy failed'));
    });
  }

  const copyFlashTimers = new WeakMap();
  function flashCopyButton(btn, message) {
    if (!btn) return;
    if (!btn.dataset.copyLabel) btn.dataset.copyLabel = btn.textContent;
    btn.textContent = message;
    clearTimeout(copyFlashTimers.get(btn));
    copyFlashTimers.set(btn, setTimeout(() => {
      btn.textContent = btn.dataset.copyLabel || btn.textContent;
      delete btn.dataset.copyLabel;
      copyFlashTimers.delete(btn);
    }, 1500));
  }

  function copyCurrentVerse() {
    const ref = refOf(cur.i, cur.n);
    let text = '';
    for (let k = 0; k < cur.n; k++) {
      const t = VTEXT[cur.i + k];
      text += (cur.n > 1 ? '[' + i2v(cur.i + k) + '] ' : '') +
        (t || (BIBLE === 'bsb' ? '[not included in the BSB]' : '')) + ' ';
    }
    const clipText = ref + ' (' + BIBLES[BIBLE].short + ') — ' + text.trim();
    copyText(clipText)
      .then(() => flashCopyButton($('copyVerseBtn'), 'Copied!'))
      .catch(() => flashCopyButton($('copyVerseBtn'), 'Copy failed'));
  }

  // Copy the current reference for use in another Bible app.
  function copyCurrentReference() {
    const ref = refOf(cur.i, cur.n).replace(/[–—]/g, '-');
    copyText(ref)
      .then(() => flashCopyButton($('copyReferenceBtn'), 'Copied!'))
      .catch(() => flashCopyButton($('copyReferenceBtn'), 'Copy failed'));
  }

  /* ---------- Theme Management ---------- */
  const themes = ['auto', 'light', 'dark'];
  const palettes = ['green', 'orange', 'yellow', 'red'];

  function syncThemeColor() {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    if (accent) meta.setAttribute('content', accent);
  }

  function applyTheme(th) {
    if (th === 'dark' || th === 'light') {
      document.documentElement.setAttribute('data-theme', th);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    const icon = $('themeIcon');
    if (icon) {
      icon.textContent = th === 'dark' ? '🌙' : (th === 'light' ? '☀️' : '🌓');
    }
    syncThemeColor();
  }

  function cycleTheme() {
    const curTh = load('theme') || 'auto';
    const nextIdx = (themes.indexOf(curTh) + 1) % themes.length;
    const nextTh = themes[nextIdx];
    store('theme', nextTh);
    applyTheme(nextTh);
  }

  function applyPalette(p) {
    const name = palettes.includes(p) ? p : 'green';
    if (name === 'green') {
      document.documentElement.removeAttribute('data-palette');
    } else {
      document.documentElement.setAttribute('data-palette', name);
    }
    document.querySelectorAll('#paletteMenu [data-palette]').forEach(btn => {
      btn.setAttribute('aria-checked', String(btn.dataset.palette === name));
    });
    syncThemeColor();
  }

  const paletteToggle = $('paletteToggle');
  const paletteMenu = $('paletteMenu');

  function closePaletteMenu() {
    if (!paletteMenu) return;
    paletteMenu.hidden = true;
    if (paletteToggle) paletteToggle.setAttribute('aria-expanded', 'false');
  }

  if (paletteToggle && paletteMenu) {
    paletteToggle.addEventListener('click', e => {
      e.stopPropagation();
      const willOpen = paletteMenu.hidden;
      paletteMenu.hidden = !willOpen;
      paletteToggle.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        const checked = paletteMenu.querySelector('[aria-checked="true"]');
        if (checked) checked.focus();
      }
    });

    paletteMenu.addEventListener('click', e => {
      const btn = e.target.closest('[data-palette]');
      if (!btn) return;
      store('palette', btn.dataset.palette);
      applyPalette(btn.dataset.palette);
      closePaletteMenu();
      paletteToggle.focus();
    });

    document.addEventListener('click', e => {
      if (!e.target.closest('.theme-tools')) closePaletteMenu();
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closePaletteMenu();
    });
  }

  /* ---------- Event Wiring ---------- */
  $('seedForm').addEventListener('submit', e => {
    e.preventDefault();
    start($('q').value);
  });

  $('vpSwitchKjv').addEventListener('click', switchPreviewToKjv);
  $('vpClose').addEventListener('click', closeVersePreview);

  $('vpWholeVerse').addEventListener('click', () => {
    if (!VP) return;
    vpSelecting = false;
    vpSel = { anchor: null, focus: null, done: false };
    vpTokens = [];
    beginNewWalk(VP.label || refOf(VP.i, VP.n));
    setAnchor(anchorFromRef(VP.i, VP.n, false), { type: 'ref', i: VP.i, n: VP.n, whole: false });
    $('versePreview').hidden = true;
    clearPickerContext();
    $('seedNote').textContent = 'Starting at ' + VP.label + ' and staying close to it' + scopeSuffix() + '.';
    go({ i: VP.i, n: VP.n, via: 'seed' });
  });

  const vpTextEl = $('vpText');

  function vpTokenAtPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    const token = el && el.closest('#vpText .vps-word');
    return token ? +token.dataset.k : null;
  }

  vpTextEl.addEventListener('pointerdown', e => {
    if (!vpSelecting) return;
    const token = e.target.closest('.vps-word');
    if (!token) return;
    vpSuppressClick = false;
    vpDrag = {
      id: e.pointerId,
      start: +token.dataset.k,
      x: e.clientX,
      y: e.clientY,
      active: false,
      moved: false
    };
  });

  vpTextEl.addEventListener('pointermove', e => {
    const d = vpDrag;
    if (!vpSelecting || !d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.active) {
      // Touch waits for clear horizontal intent so a vertical swipe still
      // scrolls; a mouse can drag across wrapped lines in any direction.
      const horizontal = Math.abs(dx) >= 8 && Math.abs(dx) >= Math.abs(dy);
      const mouseDrag = e.pointerType === 'mouse' && Math.hypot(dx, dy) >= 8;
      if (!horizontal && !mouseDrag) return;
      d.active = true;
      d.moved = true;
      vpSel = { anchor: d.start, focus: d.start, done: false };
      try { vpTextEl.setPointerCapture(e.pointerId); } catch (err) {}
    }
    const k = vpTokenAtPoint(e.clientX, e.clientY);
    if (k != null) {
      vpSel.focus = k;
      vpSel.done = true;
      syncVpSelection();
    }
    if (e.cancelable) e.preventDefault();
  });

  function endVpDrag(e) {
    const d = vpDrag;
    if (!d || e.pointerId !== d.id) return;
    if (d.moved) {
      vpSuppressClick = true;
      setTimeout(() => { vpSuppressClick = false; }, 180);
    }
    vpDrag = null;
    try { vpTextEl.releasePointerCapture(e.pointerId); } catch (err) {}
  }

  vpTextEl.addEventListener('pointerup', endVpDrag);
  vpTextEl.addEventListener('pointercancel', endVpDrag);

  vpTextEl.addEventListener('click', e => {
    if (vpSelecting) {
      const token = e.target.closest('.vps-word');
      if (!token) return;
      if (vpSuppressClick) { vpSuppressClick = false; return; }
      vpTapToken(+token.dataset.k, e.shiftKey);
      return;
    }
    const b = e.target.closest('.vpword');
    if (!b) return;
    renderRootPicker(+b.dataset.v, b.dataset.w);
  });

  $('vpSelectToggle').addEventListener('click', startVpSelect);
  $('vpSelectClear').addEventListener('click', clearVpSelection);
  $('vpSelectCancel').addEventListener('click', () => cancelVpSelect(true));
  $('vpUseSelection').addEventListener('click', useVpSelection);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !vpSelecting) return;
    e.preventDefault();
    cancelVpSelect(true);
  });

  // ---------- Inline Bible browser ----------
  // Single-range selection for now. The compound-seed engine landed first, so
  // multi-select can later feed it directly without reworking this layout.
  const bibleBrowser = $('bibleBrowser');
  const bbBrowse = $('browseBible');
  const refBook = $('refBook'), refChapter = $('refChapter');
  const refFrom = $('refFrom'), refTo = $('refTo');

  function setNumericOptions(select, values, selected) {
    select.replaceChildren(...values.map(value => {
      const option = document.createElement('option');
      option.value = String(value);
      option.textContent = String(value);
      return option;
    }));
    select.value = String(selected);
  }

  function selectedChapterIndex() {
    const book = +refBook.value, chapter = +refChapter.value;
    return chapIdx.get(book + ':' + chapter);
  }

  function syncBrowserVersion() {
    const box = $('bibleBrowser');
    if (!box) return;
    box.querySelectorAll('.bb-ver').forEach(b => {
      b.setAttribute('aria-pressed', b.dataset.version === BIBLE ? 'true' : 'false');
    });
  }

  function refreshReferenceSummary(from = +refFrom.value, to = +refTo.value) {
    const book = +refBook.value, chapter = +refChapter.value;
    const count = to - from + 1;
    $('referenceSummary').textContent = BOOKS[book] + ' ' + chapter + ':' + from +
      (to > from ? '–' + to : '') + ' · ' + count + (count === 1 ? ' verse' : ' verses');
  }

  // Update the highlighted range without rebuilding the chapter list. This runs
  // on every drag move so the selection can follow the finger cheaply.
  function paintReferenceRange(from, to) {
    const box = $('bibleVerses');
    if (!box) return;
    box.querySelectorAll('.bb-verse').forEach(b => {
      const v = +b.dataset.v;
      const inRange = v >= from && v <= to;
      b.classList.toggle('is-range', inRange);
      b.setAttribute('aria-pressed', String(inRange));
    });
    refreshReferenceSummary(from, to);
  }

  function verseAtPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    const button = el && el.closest('#bibleVerses .bb-verse');
    return button ? +button.dataset.v : null;
  }

  function renderChapterVerses() {
    const box = $('bibleVerses');
    if (!box) return;
    const k = selectedChapterIndex();
    if (k == null) { box.innerHTML = ''; return; }
    const from = +refFrom.value, to = +refTo.value;
    const start = chapStart[k], count = CH[k][2];
    let html = '';
    for (let v = 1; v <= count; v++) {
      const t = VTEXT[start + v - 1];
      const inRange = v >= from && v <= to;
      html += '<button class="bb-verse' + (inRange ? ' is-range' : '') + '" type="button" data-v="' + v +
        '" aria-pressed="' + inRange + '" title="Select verse ' + v + '; drag or Shift-click to extend the range">' +
        '<span class="bb-vnum">' + v + '</span>' +
        '<span class="bb-vtext">' + (t ? esc(t) : '<span class="omitted">Not included in the Berean Standard Bible.</span>') + '</span>' +
        '</button>';
    }
    box.innerHTML = html;
    const sel = box.querySelector('.is-range');
    if (sel) {
      const top = sel.offsetTop - box.clientHeight / 2 + sel.clientHeight / 2;
      box.scrollTop = Math.max(0, top);
    }
  }

  function refreshReferenceVerses(from = 1, to = from) {
    const k = selectedChapterIndex();
    if (k == null) return;
    const verseCount = CH[k][2];
    from = Math.max(1, Math.min(verseCount, from));
    to = Math.max(from, Math.min(verseCount, to));
    const verses = Array.from({ length: verseCount }, (_, i) => i + 1);
    setNumericOptions(refFrom, verses, from);
    setNumericOptions(refTo, verses.slice(from - 1), to);
    refreshReferenceSummary();
    renderChapterVerses();
  }

  function refreshReferenceChapters(book, chapter = 1, verse = 1, endVerse = verse) {
    const chapters = CH.filter(ch => ch[0] === book).map(ch => ch[1]);
    setNumericOptions(refChapter, chapters, chapters.includes(chapter) ? chapter : chapters[0]);
    refreshReferenceVerses(verse, endVerse);
  }

  function closeReferenceBrowser(focusBrowse) {
    if (!bibleBrowser) return;
    bibleBrowser.hidden = true;
    if (bbBrowse) bbBrowse.setAttribute('aria-expanded', 'false');
    if (focusBrowse) bbBrowse.focus();
  }

  function openReferenceBrowser() {
    if (!bibleBrowser.hidden) { closeReferenceBrowser(true); return; }
    const at = (VP && !$('versePreview').hidden) ? VP : cur;
    const k = chapOf(at.i), book = CH[k][0], chapter = CH[k][1];
    const verse = at.i - chapStart[k] + 1;
    const endVerse = Math.min(CH[k][2], verse + Math.max(1, at.n) - 1);
    if (!refBook.options.length) {
      BOOKS.forEach((name, index) => {
        const option = document.createElement('option');
        option.value = String(index);
        option.textContent = name;
        refBook.appendChild(option);
      });
    }
    refBook.value = String(book);
    refreshReferenceChapters(book, chapter, verse, endVerse);
    syncBrowserVersion();
    bibleBrowser.hidden = false;
    bbBrowse.setAttribute('aria-expanded', 'true');
    bibleBrowser.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    refBook.focus();
  }

  function useReferenceSelection() {
    const k = selectedChapterIndex();
    if (k == null) return;
    const book = +refBook.value, chapter = +refChapter.value;
    const from = +refFrom.value, to = +refTo.value;
    const ref = BOOKS[book] + ' ' + chapter + ':' + from + (to > from ? '-' + to : '');
    $('q').value = ref;
    closeReferenceBrowser(false);
    start(ref);
  }

  bbBrowse.addEventListener('click', openReferenceBrowser);
  $('closeReference').addEventListener('click', () => closeReferenceBrowser(true));
  $('cancelReference').addEventListener('click', () => closeReferenceBrowser(true));
  bibleBrowser.addEventListener('click', e => {
    const ver = e.target.closest('.bb-ver');
    if (ver) chooseBible(ver.dataset.version);
  });
  const bibleVersesEl = $('bibleVerses');
  let bbDrag = null, bbSuppressClick = false, bbHoldTimer = 0;

  function clearBbHold() {
    if (bbHoldTimer) { clearTimeout(bbHoldTimer); bbHoldTimer = 0; }
  }

  function beginBbDrag(d, pointerId) {
    if (d.active) return;
    d.active = true;
    try { bibleVersesEl.setPointerCapture(pointerId); } catch (err) {}
    paintReferenceRange(d.anchor, d.anchor);
  }

  bibleVersesEl.addEventListener('pointerdown', e => {
    const b = e.target.closest('.bb-verse');
    if (!b || bbDrag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    bbDrag = {
      id: e.pointerId,
      anchor: +b.dataset.v,
      x: e.clientX,
      y: e.clientY,
      active: false,
      aborted: false,
      focus: +b.dataset.v
    };
    // A long-press on touch arms range selection so dragging vertically
    // follows the finger; a quick vertical swipe still scrolls the chapter.
    if (e.pointerType !== 'mouse') {
      const d = bbDrag;
      bbHoldTimer = setTimeout(() => {
        bbHoldTimer = 0;
        if (bbDrag === d && !d.aborted) beginBbDrag(d, d.id);
      }, 280);
    }
  });

  bibleVersesEl.addEventListener('pointermove', e => {
    const d = bbDrag;
    if (!d || e.pointerId !== d.id) return;
    if (d.aborted) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.active) {
      // A clear horizontal drag starts selection at once (mirroring the
      // "Select part" gesture); a mouse can drag in any direction.
      const horizontal = Math.abs(dx) >= 8 && Math.abs(dx) >= Math.abs(dy);
      const mouseDrag = e.pointerType === 'mouse' && Math.hypot(dx, dy) >= 8;
      if (horizontal || mouseDrag) {
        clearBbHold();
        beginBbDrag(d, e.pointerId);
      } else {
        if (Math.hypot(dx, dy) >= 8) {
          // The finger is swiping, not holding; let the chapter scroll.
          d.aborted = true;
          clearBbHold();
        }
        return;
      }
    }
    const v = verseAtPoint(e.clientX, e.clientY);
    if (v != null) {
      d.focus = v;
      paintReferenceRange(Math.min(d.anchor, v), Math.max(d.anchor, v));
    }
    if (e.cancelable) e.preventDefault();
  });

  // Once a long-press has armed selection, keep the chapter from scrolling so
  // the drag moves the range instead.
  bibleVersesEl.addEventListener('touchmove', e => {
    if (bbDrag && bbDrag.active && e.cancelable) e.preventDefault();
  }, { passive: false });

  bibleVersesEl.addEventListener('contextmenu', e => {
    if (bbDrag && bbDrag.active) e.preventDefault();
  });

  function endBbDrag(e) {
    const d = bbDrag;
    if (!d || e.pointerId !== d.id) return;
    clearBbHold();
    if (d.active) {
      bbSuppressClick = true;
      setTimeout(() => { bbSuppressClick = false; }, 180);
      const at = verseAtPoint(e.clientX, e.clientY);
      const v = at != null ? at : d.focus;
      refreshReferenceVerses(Math.min(d.anchor, v), Math.max(d.anchor, v));
    }
    bbDrag = null;
    try { bibleVersesEl.releasePointerCapture(e.pointerId); } catch (err) {}
  }

  bibleVersesEl.addEventListener('pointerup', endBbDrag);
  bibleVersesEl.addEventListener('pointercancel', endBbDrag);

  bibleVersesEl.addEventListener('click', e => {
    if (bbSuppressClick) { bbSuppressClick = false; return; }
    const b = e.target.closest('.bb-verse');
    if (!b) return;
    const v = +b.dataset.v;
    if (e.shiftKey) refreshReferenceVerses(Math.min(+refFrom.value, v), Math.max(+refFrom.value, v));
    else refreshReferenceVerses(v, v);
  });
  refBook.addEventListener('change', () => refreshReferenceChapters(+refBook.value));
  refChapter.addEventListener('change', () => refreshReferenceVerses());
  refFrom.addEventListener('change', () => refreshReferenceVerses(+refFrom.value, +refTo.value));
  refTo.addEventListener('change', () => { refreshReferenceSummary(); renderChapterVerses(); });
  $('useReference').addEventListener('click', useReferenceSelection);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !bibleBrowser.hidden) closeReferenceBrowser(true);
  });

  $('chips').addEventListener('click', e => {
    const b = e.target.closest('.chip');
    if (!b) return;
    $('q').value = b.textContent;
    start(b.textContent);
  });

  $('play').addEventListener('click', togglePlayback);

  $('copyPlaybackDiagnostics').addEventListener('click', async () => {
    const report = [
      'Endless Treasure playback diagnostics',
      JSON.stringify(diagEnvironment(), null, 2),
      ...diagEvents.map(x => `${x.time} ${x.name}${x.detail ? ' ' + x.detail : ''}`)
    ].join('\n');
    try {
      await navigator.clipboard.writeText(report);
      $('playbackDiagStatus').textContent = 'Diagnostic report copied. Paste it into your message.';
    } catch (err) {
      $('playbackDiagStatus').textContent = 'Copy was blocked by the browser. Open this panel and select/copy the log manually.';
      diag('diagnostics.copy-failed', errorInfo(err));
    }
  });

  $('skip').addEventListener('click', nextVerse);

  // Floating phone transport shares the in-flow controls
  if ($('floatPlay')) $('floatPlay').addEventListener('click', togglePlayback);
  if ($('floatNext')) $('floatNext').addEventListener('click', nextVerse);

  // Dock settings sheet: speed and pause reachable without scrolling back to the dials.
  function setSheet(open) {
    const sheet = $('floatSheet'), more = $('floatMore');
    if (!sheet || !more) return;
    sheet.hidden = !open;
    more.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      const first = sheet.querySelector('input[type="range"]');
      if (first) first.focus();
    }
  }
  if ($('floatMore')) {
    $('floatMore').addEventListener('click', () => setSheet($('floatSheet').hidden));
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !$('floatSheet') || $('floatSheet').hidden) return;
    setSheet(false);
    $('floatMore').focus();
  });
  document.addEventListener('pointerdown', e => {
    if (!$('floatSheet') || $('floatSheet').hidden) return;
    if (!$('floatDock').contains(e.target)) setSheet(false);
  });

  $('nextList').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (PL) {
      PL.pos = PL.list.indexOf(+b.dataset.t);
      go(playlistStep(PL.pos));
      return;
    }
    go({ i: +b.dataset.t, n: spanOf(+b.dataset.t, +b.dataset.n), via: 'ref', from: cur.i, votes: +b.dataset.v });
  });

  $('semanticRangeClose').addEventListener('click', () => {
    semanticRangeOpen = false;
    try { localStorage.setItem('et_sem_range_open', '0'); } catch (e) {}
    renderSemanticRange();
  });
  $('semanticRangeReopen').addEventListener('click', () => {
    semanticRangeOpen = true;
    try { localStorage.setItem('et_sem_range_open', '1'); } catch (e) {}
    renderSemanticRange();
  });
  $('nextSectionClose').addEventListener('click', () => {
    semanticNextOpen = false;
    try { localStorage.setItem('et_sem_next_open', '0'); } catch (e) {}
    renderNext();
  });
  $('nextSectionReopen').addEventListener('click', () => {
    semanticNextOpen = true;
    try { localStorage.setItem('et_sem_next_open', '1'); } catch (e) {}
    renderNext();
  });

  $('wlist').addEventListener('click', e => {
    const b = e.target.closest('.wchip');
    if (b) {
      if (b.dataset.id) startWord(b.dataset.id);
      else start($('words').dataset.q);
    }
  });

  $('seedNote').addEventListener('click', e => {
    if (e.target.closest('[data-omitted-next]')) {
      resumeAfterOmitted();
      return;
    }
    if (e.target.closest('[data-omitted-kjv]')) {
      readOmittedInKjv();
      return;
    }
    const c = e.target.closest('.wchip[data-catsug]');
    if (c) {
      setCat(c.dataset.catsug);
      if (c.dataset.q) start(c.dataset.q);
      else if (c.dataset.rootv) renderRootPicker(+c.dataset.rootv, c.dataset.rootw);
      return;
    }
    const b = e.target.closest('.wchip[data-sug]');
    if (b) start(b.dataset.sug.split(' · ')[0]);
  });

  $('shuffle').addEventListener('change', () => {
    if (!PL) return;
    // Prefer the verse on screen; if a scope change filtered it out, keep the
    // in-scope verse the playlist is already anchored on instead of moving.
    const here = PL.list.indexOf(cur.i) >= 0 ? cur.i : PL.list[PL.pos];
    applyShuffle();
    let p = PL.list.indexOf(here);
    if (p < 0) {
      // The anchor is gone (should not happen when the set is unchanged), so
      // fall back to the next in-scope verse in Bible order.
      const src = PL.filt || PL.base;
      const target = src.find(v => v >= here);
      p = PL.list.indexOf(target == null ? PL.list[0] : target);
    }
    PL.pos = Math.max(0, p);
    syncQueuedPlaylist();
    renderNext();
  });

  $('cats').addEventListener('change', e => {
    setCat(e.target.value);
  });

  $('bible').addEventListener('change', e => {
    chooseBible(e.target.value);
  });

  // The stage's version pill toggles translations in place so listeners do not
  // have to scroll back up to the walk setup.
  const versionTag = $('versionTag');
  if (versionTag) {
    versionTag.addEventListener('click', () => {
      chooseBible(BIBLE === 'kjv' ? 'bsb' : 'kjv');
    });
  }

  // ↺ Reset — clear the whole scope filter: back to All, every chip re-enabled,
  // and also clear any open root-word picker so the journey starts clean.
  $('catsReset').addEventListener('click', () => {
    // A search is a seed expression, so widening the scope should keep the
    // search and restore every match instead of dropping into a soft walk.
    if (PL && PL.kind === 'search') {
      setCat('all');
      $('seedNote').textContent = 'Scope reset to The Whole Bible; playing all ' + PL.base.length + ' matches for ' + PL.label + '.';
      return;
    }
    const clearingPlaylist = !!PL;
    const wasSearch = clearingPlaylist && PL.kind === 'search';
    const resumePlayback = clearingPlaylist && running;
    const seed = clearingPlaylist ? { i: cur.i, n: cur.n, via: 'seed' } : null;
    if (clearingPlaylist) setAnchor(anchorFromRef(cur.i, cur.n, false), { type: 'ref', i: cur.i, n: cur.n, whole: false });
    clearPickerContext();
    updateCatGrey(null);
    setCat('all');
    if (seed) {
      if (resumePlayback) go(seed); // discard queued playlist verses and continue from here
      else show(seed);
      $('seedNote').textContent = 'Scope reset to The Whole Bible; ' + (wasSearch ? 'search' : 'word') + ' journey cleared.';
    } else {
      $('seedNote').textContent = 'Scope reset to The Whole Bible.';
      renderNext();
    }
  });

  $('trail').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const s = trail[+b.dataset.k];
    setAnchor(anchorFromRef(s.i, s.n, false), { type: 'ref', i: s.i, n: s.n, whole: false });
    $('seedNote').textContent = 'Now staying close to ' + refOf(s.i, s.n) + '.';
    go({ i: s.i, n: s.n, via: 'seed' });
  });

  $('voice').addEventListener('change', () => {
    store('voice', $('voice').value);
  });

  const copyBtn = $('copyVerseBtn');
  if (copyBtn) copyBtn.addEventListener('click', copyCurrentVerse);
  const copyRefBtn = $('copyReferenceBtn');
  if (copyRefBtn) copyRefBtn.addEventListener('click', copyCurrentReference);

  const themeBtn = $('themeToggle');
  if (themeBtn) themeBtn.addEventListener('click', cycleTheme);

  // Initialize theme and color scheme from storage
  applyTheme(load('theme') || 'auto');
  applyPalette(load('palette') || 'green');

  // Restore saved scripture scope (silent — no note on load)
  setCat(CAT, true);

  // Every session starts in the KJV so root-word study is immediately available.
  syncBibleUi();

  // Semantic Jumps: restore the device-local choice and wire the toggle.
  (function initSemanticJumps() {
    const api = semApi();
    if (!semFlag) {
      if ($('seedMode')) $('seedMode').hidden = true;
      semMode = false;
      return;
    }
    const wantSem = semQuery === '1' ? true : semQuery === '0' ? false : load('sem') === '1';
    semMode = !!(wantSem && semUsable());
    if (api) api.onStatus(() => renderSemStatus());
    if ($('modeLexical')) $('modeLexical').addEventListener('click', () => setSemMode(false));
    if ($('modeSemantic')) $('modeSemantic').addEventListener('click', () => setSemMode(true));
    renderSemStatus();
    if (semMode && api) api.enable().catch(() => {});
  })();

  // Sliders and Dials
  const dials = [
    ['jump', v => v < 20 ? 'mostly reads on' : v > 80 ? 'hops nearly every verse' : v + '%'],
    ['focus', v => '≈ ' + poolSize(v) + ' verses'],
    ['rate', v => (v / 100).toFixed(2) + '×'],
    ['gap', v => (v / 1000).toFixed(1) + ' s']
  ];

  for (const [id, fmt] of dials) {
    const el = $(id), out = $(id + 'Out'), saved = load(id);
    if (saved !== null && saved !== '') el.value = saved;
    const upd = () => {
      out.textContent = fmt(+el.value);
      store(id, el.value);
    };
    el.addEventListener('input', upd);
    upd();
  }

  // The dock sheet mirrors the in-flow playback dials; the in-flow ones stay canonical.
  for (const id of ['rate', 'gap']) {
    const src = $(id), mirror = $(id + 'Dock'), mirrorOut = $(id + 'DockOut');
    if (!src || !mirror) continue;
    const fmt = dials.find(d => d[0] === id)[1];
    const paint = () => { if (mirrorOut) mirrorOut.textContent = fmt(+mirror.value); };
    mirror.value = src.value;
    paint();
    src.addEventListener('input', () => { mirror.value = src.value; paint(); });
    mirror.addEventListener('input', () => {
      src.value = mirror.value;
      src.dispatchEvent(new Event('input'));   // reuse the in-flow handler: repaint + store
    });
  }

  // Keyboard Shortcuts
  document.addEventListener('keydown', e => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
    if (e.code === 'Space' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      $('play').click();
    }
    if (e.code === 'ArrowRight' && e.target.type !== 'range') {
      $('skip').click();
    }
    if (e.key === 'c' && !e.ctrlKey && !e.metaKey && e.target.tagName !== 'BUTTON') {
      copyCurrentVerse();
    }
  });

  // MediaSession Handlers
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => {
        if (!running) togglePlayback();
      });
      navigator.mediaSession.setActionHandler('pause', pause);
      navigator.mediaSession.setActionHandler('nexttrack', nextVerse);
    } catch (e) {}
  }

  // The floating dock appears only on phones once the transport scrolls away.
  window.addEventListener('scroll', scheduleFloatSync, { passive: true });
  window.addEventListener('resize', scheduleFloatSync);
  document.addEventListener('focusin', scheduleFloatSync);
  document.addEventListener('focusout', scheduleFloatSync);
  if (floatMedia.addEventListener) floatMedia.addEventListener('change', scheduleFloatSync);
  const transportEl = document.querySelector('.transport');
  if ('IntersectionObserver' in window && transportEl) {
    new IntersectionObserver(scheduleFloatSync).observe(transportEl);
  }

  if (!ttsOK) {
    $('seedNote').textContent = 'This browser has no built-in voice, so verses will advance silently at reading pace.';
  }

  $('focus').addEventListener('input', () => {
    renderSemanticRange();
    renderNext();
  });

  // Initialize View
  show(cur);
  syncFloatVisibility();

  // Leaving for Find the Root: persist the working journey, and carry the
  // origin verse so a family walk can open there on the way back.
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href]');
    if (!a) return;
    let u;
    try { u = new URL(a.getAttribute('href'), window.location.href); } catch (err) { return; }
    if (!/(^|\/)roots\.html$/.test(u.pathname)) return;
    const wordLink = a.classList.contains('word-root-link') || !!a.closest('.word-root-link');
    let origin = cur.i;
    if (wordLink && lastRoot && Number.isInteger(lastRoot.v)) origin = lastRoot.v;
    else if (wordLink && VP && !$('versePreview').hidden) origin = VP.i;
    if (Number.isInteger(origin) && origin >= 0 && origin < TEXT.length) {
      u.searchParams.set('from', String(origin));
    }
    a.setAttribute('href', u.pathname.split('/').pop() + u.search + u.hash);
    pendingRootsNav = true;
    try { sessionStorage.setItem(JOURNEY_CONTINUE_KEY, '1'); } catch (err) {}
    saveJourneyState();
  }, true);
  window.addEventListener('pagehide', () => {
    saveJourneyState();
    if (!pendingRootsNav) archiveCurrentWalk(true);
    if (window.ETCloud) ETCloud.flush();
  });
  window.addEventListener('pageshow', e => {
    if (!e.persisted) return;
    pendingRootsNav = false;
    try { sessionStorage.removeItem(JOURNEY_CONTINUE_KEY); } catch (err) {}
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    saveJourneyState();
    if (!pendingRootsNav) archiveCurrentWalk(true);
    if (window.ETCloud) ETCloud.flush();
  });

  // Optional account sync. Signed out (or unconfigured), ETCloud is inert and
  // the app behaves exactly as before, fully local.
  if (window.ETCloud) {
    ETCloud.getLocalSeed = () => ({
      settings: collectSettings(),
      journey: sessionStartedAt && trail.length ? saveJourneyState() : null
    });
    ETCloud.onSync = res => {
      // Signing in restores shared settings only. The walk itself starts fresh
      // for each tab session; past walks live in the history archive.
      if (res && res.settings) applyCloudSettings(res.settings);
    };
    ETCloud.onResume = async saved => {
      const current = saveJourneyState();
      if (current && sessionStartedAt && current.trail && current.trail.length && !sessionArchived) {
        await ETCloud.archiveWalk({
          journey: current,
          title: sessionTitle || current.title || refOf(current.cur.i, current.cur.n),
          currentRef: refOf(current.cur.i, current.cur.n),
          startedAt: sessionStartedAt
        });
      }
      pause();
      sessionArchived = false;
      sessionArchiving = false;
      return await restoreJourneyState(saved);
    };
    ETCloud.onView = async row => {
      const st = row && row.journey ? row.journey : {};
      const anchor = st.anchor || {};
      let seed = row.title || st.title || '';
      if (anchor.type === 'ref' && Number.isInteger(anchor.i)) seed = refOf(anchor.i, anchor.n || 1);
      else if (anchor.type === 'phrase') seed = '“' + (anchor.q || '') + '” at ' + refOf(anchor.i, 1);
      else if (anchor.type === 'topic') seed = anchor.q || seed;
      else if (anchor.type === 'compound' && Array.isArray(anchor.parts)) seed = anchor.parts.join(' + ');
      else if (st.pl && (st.pl.label || st.pl.query)) seed = st.pl.label || st.pl.query;

      let verseData = TEXT;
      if (st.bible === 'bsb') {
        try { verseData = (await loadBSB()).text; } catch (e) {}
      }
      let steps = Array.isArray(st.trail) ? st.trail.slice().reverse() : [];
      if (!steps.length && st.cur) steps = [st.cur];
      const verses = steps.filter(s => Number.isInteger(s.i) && s.i >= 0 && s.i < TEXT.length).map(s => {
        const n = Math.max(1, Math.min(Number.isInteger(s.n) ? s.n : 1, spanOf(s.i, s.n || 1)));
        const text = [];
        for (let j = 0; j < n; j++) if (verseData[s.i + j]) text.push(verseData[s.i + j]);
        return { ref: refOf(s.i, n), text: text.join(' ').slice(0, 260) };
      });
      return { title: row.title || st.title || 'Past walk', seed: seed || 'Not recorded', verses };
    };
  }

  // Find the Root hands a focused word or a deduplicated family walk back to
  // this page. Keep the existing playback engine as the single audio source.
  async function boot() {
    // Capture any in-tab continuation synchronously before cloud/settings awaits
    // and before the initial debounced save can overwrite sessionStorage.
    let continuing = false;
    let continuation = null;
    try {
      continuing = sessionStorage.getItem(JOURNEY_CONTINUE_KEY) === '1';
      sessionStorage.removeItem(JOURNEY_CONTINUE_KEY);
      if (continuing) continuation = readJourneyState();
    } catch (e) {}
    let cloud = null;
    if (window.ETCloud) {
      try {
        if (await ETCloud.init()) {
          cloud = await ETCloud.pull();
          if (cloud && cloud.settings) applyCloudSettings(cloud.settings);
        }
      } catch (e) {
        console.warn('Cloud sync unavailable:', e && (e.message || e));
      }
    }
    ensureAnchor();
    // Every new tab/session starts fresh. Only the in-tab trip to roots.html
    // and back (or browser back to this page) carries the working walk over.
    if (continuing && continuation) {
      try { await restoreJourneyState(continuation); } catch (e) {}
    }
    const params = new URLSearchParams(window.location.search);
    if (window.ETCloud && cloud && !cloud.exists) {
      // First signed-in visit on this device: claim local settings and any
      // walk already started in this tab, never an old cloud journey.
      try {
        const local = ETCloud.getLocalSeed();
        await ETCloud.seed(local.settings, continuing ? local.journey : null);
      } catch (e) {}
    }
    let started = false;
    try {
      const word = params.get('word');
      const words = params.get('words');
      const phrase = params.get('phrase');
      const from = parseInt(params.get('from'), 10);
      const fromVerse = Number.isFinite(from) ? from : null;
      if (phrase) {
        started = startPhraseSeed(phrase, fromVerse);
      }
      if (!started) {
        if (words) {
          const ids = words.split(',').map(id => id.trim().toUpperCase()).filter(id => /^[HG]\d+$/.test(id));
          const label = params.get('label') || '';
          if (ids.length) started = startWordList(ids, label, fromVerse);
        } else if (word && /^[HG]\d+$/.test(word.trim().toUpperCase())) {
          started = startWord(word.trim().toUpperCase(), fromVerse);
        }
      }
    } catch (e) {}
    if (!started && !continuing) {
      try { sessionStorage.removeItem(JOURNEY_KEY); } catch (e) {}
    }
  }
  boot();
  setTimeout(() => {
    ensureAnchor();
    renderNext();
  }, 80);

})();
