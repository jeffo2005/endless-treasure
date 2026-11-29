#!/usr/bin/env node
/**
 * Build js/roots-data.js for the "Find the Root" page.
 *
 * Sources (not bundled with the app):
 *   - Open Scriptures Hebrew Lexicon, LexicalIndex.xml (CC BY 4.0)
 *     Maps each Strong's number to a BDB root and records the entry's part of speech.
 *   - Open Scriptures Strong's Greek dictionary, strongsgreek.xml (CC BY-SA)
 *     Supplies one level of derivation (parent <- immediate derivatives).
 *   - js/data.js (this repo)
 *     Supplies the display lemma, transliteration, gloss, KJV renderings, and
 *     the per-word occurrence lists used for verse counts.
 *
 * Usage:
 *   node tools/build-roots.js --bdb path/to/LexicalIndex.xml \
 *     --greek path/to/strongsgreek.xml --data js/data.js --out js/roots-data.js
 *
 * All paths are optional; the BDB and Greek files default to files in %TEMP%.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* ---------- Arguments ---------- */
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.indexOf('--') === 0) args[a.slice(2)] = process.argv[++i];
}
const rootDir = path.join(__dirname, '..');
const bdbPath = args.bdb || path.join(process.env.TEMP || '/tmp', 'LexicalIndex.xml');
const greekPath = args.greek || path.join(process.env.TEMP || '/tmp', 'strongsgreek.xml');
const dataPath = args.data || path.join(rootDir, 'js', 'data.js');
const outPath = args.out || path.join(rootDir, 'js', 'roots-data.js');

for (const p of [bdbPath, greekPath, dataPath]) {
  if (!fs.existsSync(p)) {
    console.error('Missing source file: ' + p);
    process.exit(1);
  }
}

/* ---------- App data ---------- */
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(dataPath, 'utf8'), sandbox, { maxBuffer: 1 << 30 });
const SW = sandbox.window.SW;
if (!SW || !SW.d || !SW.o) {
  console.error('js/data.js did not define SW.d / SW.o.');
  process.exit(1);
}

// Unique verse count per Strong's number. SW.o is delta-encoded per token.
const occMap = new Map();
const verses = new Map();
for (const id in SW.o) {
  let sum = 0;
  const seen = new Set();
  const arr = [];
  for (const d of SW.o[id]) {
    sum += d;
    if (!seen.has(sum)) { seen.add(sum); arr.push(sum); }
  }
  occMap.set(id, arr);
  verses.set(id, arr.length);
}

function unionCount(ids) {
  const seen = new Set();
  for (const id of ids) {
    const arr = occMap.get(id);
    if (!arr) continue;
    for (const v of arr) seen.add(v);
  }
  return seen.size;
}

/* ---------- Helpers ---------- */
function decode(s) {
  return String(s)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&');
}

function textOf(body, tag) {
  const m = body.match(new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '>'));
  if (!m) return '';
  return decode(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

function attrOf(body, tag, name) {
  const tagM = body.match(new RegExp('<' + tag + '\\b([^>]*)>'));
  if (!tagM) return '';
  const a = tagM[1].match(new RegExp('\\b' + name + '="([^"]*)"'));
  return a ? decode(a[1]) : '';
}

function clean(s, max) {
  const v = String(s || '').replace(/\s+/g, ' ').trim();
  return max && v.length > max ? v.slice(0, max - 1).trimEnd() + '…' : v;
}

// Turn Strong's discursive definition into a scannable gloss:
// "properly, to hedge about (as with thorns), i.e. guard; generally…"
// becomes "to hedge about, guard".
function glossOf(def, kjv) {
  let s = String(def || '');
  // A definition that opens with a figurative qualifier has lost its plain
  // sense in this dataset; fall back to the (cleaner) KJV rendering.
  if (/^\s*(figuratively|by hebraism|by implication)/i.test(s)) {
    const terms = String(kjv || '').split(',');
    for (const raw of terms) {
      const term = raw.replace(/\([^)]*\)/g, ' ').replace(/^\s*X\b/i, '').replace(/\+/g, ' ').replace(/\s+/g, ' ').trim();
      if (term && !/^X$/i.test(term)) { s = term; break; }
    }
  }
  s = s
    .replace(/[{}]/g, '')
    .replace(/^\s*(properly|generally|literally|specifically|especially)\s*,?\s*/i, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s*,\s*i\.e\.\s*/gi, ', ')
    .split(';')[0]
    .replace(/\s+/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/,\s*,/g, ',')
    .replace(/[\s,]+$/, '')
    .trim();
  if (!s) s = String(def || '').replace(/\s+/g, ' ').trim();
  return s;
}

// Display data for a Strong's number, or null when the app cannot walk it.
function word(id) {
  const d = SW.d[id];
  if (!d || !verses.has(id)) return null;
  return {
    id,
    lemma: clean(d[0], 60),
    translit: clean(d[1], 60),
    gloss: clean(glossOf(d[2], d[3]), 64),
    pos: '',
    search: clean(d[3], 90),
    verses: verses.get(id)
  };
}

/* ---------- Hebrew: BDB root families ---------- */
const HEB_POS_LABEL = {
  V: 'Verb',
  N: 'Noun',
  A: 'Adjective',
  Np: 'Proper name',
  Ng: 'Noun',
  Ag: 'Adjective',
  Ao: 'Adjective'
};

// Grammatical words (prepositions, pronouns, particles) are not useful family
// members and often arrive through homographic BDB entries.
const HEB_GRAMMATICAL = new Set(['R', 'D', 'C', 'T', 'Pp', 'Pd', 'Pi', 'Pf', 'Pr', 'P', 'Tj', 'Tm', 'To', 'R C', 'C?']);

const bdbXml = fs.readFileSync(bdbPath, 'utf8');
const bdbEntries = new Map();
const bdbRe = /<entry id="([^"]+)"[^>]*>([\s\S]*?)<\/entry>/g;
let m;
while ((m = bdbRe.exec(bdbXml))) {
  bdbEntries.set(m[1], { id: m[1], body: m[2] });
}

function bdbRoot(entry) {
  let cur = entry;
  for (let guard = 0; cur && guard < 24; guard++) {
    const direct = cur.body.match(/<etym\b[^>]*\broot="([^"]+)"/);
    if (direct) return decode(direct[1]).trim();
    const sub = textOf(cur.body, 'etym');
    if (!sub) return '';
    cur = bdbEntries.get(sub.split(/[\s,]+/)[0]);
  }
  return '';
}

const heb = new Map();
const seenStrong = new Set();
const unresolved = [];
for (const entry of bdbEntries.values()) {
  const strongAttr = attrOf(entry.body, 'xref', 'strong');
  if (!/^\d+$/.test(strongAttr)) continue;
  if (seenStrong.has(strongAttr)) continue;
  seenStrong.add(strongAttr);

  const id = 'H' + strongAttr;
  const w = word(id);
  if (!w) continue;

  const pos = clean(textOf(entry.body, 'pos'), 12);
  if (HEB_GRAMMATICAL.has(pos)) continue;

  w.pos = HEB_POS_LABEL[pos] || pos;
  const root = bdbRoot(entry);
  if (!root) { unresolved.push(w); continue; }

  if (!heb.has(root)) heb.set(root, []);
  heb.get(root).push(w);
}

// BDB leaves a number of common entries without a root (e.g. H7218 ראש,
// "head"). Attach those to an existing root when the lemma matches it exactly
// or carries at most two common prefix letters. This never invents a root.
const HEB_MARKS = /[\u0591-\u05AF\u05B0-\u05BD\u05BF\u05C4\u05C5\u05C7]/g;
const PREFIX_LETTERS = new Set(['ה', 'ו', 'ב', 'כ', 'ל', 'מ', 'ש', 'ת', 'י', 'נ', 'א']);
const lettersOf = s => String(s).replace(HEB_MARKS, '').replace(/[^\u05D0-\u05EA\u05C1\u05C2]/g, '');
const rootKeys = new Set(heb.keys());
let attached = 0;
for (const w of unresolved) {
  const L = lettersOf(w.lemma);
  let match = rootKeys.has(L) ? L : '';
  if (!match) {
    for (const r of rootKeys) {
      if (L.length <= r.length || !L.endsWith(r)) continue;
      const lead = L.slice(0, L.length - r.length);
      if (lead.length > 2) continue;
      if ([...lead].every(ch => PREFIX_LETTERS.has(ch))) { match = r; break; }
    }
  }
  if (!match) continue;
  heb.get(match).push(w);
  attached++;
}

// Keep families with at least two walkable, lexical members.
const hebFamilies = [];
for (const [root, members] of heb) {
  if (members.length < 2) continue;
  members.sort((a, b) => b.verses - a.verses);
  hebFamilies.push({ root, members });
}
hebFamilies.sort((a, b) => a.root.localeCompare(b.root, 'he'));

const HEB_LETTER = {
  'א': 'a', 'ב': 'b', 'ג': 'g', 'ד': 'd', 'ה': 'h', 'ו': 'w', 'ז': 'z',
  'ח': 'ch', 'ט': 't', 'י': 'y', 'כ': 'k', 'ך': 'k', 'ל': 'l', 'מ': 'm',
  'ם': 'm', 'נ': 'n', 'ן': 'n', 'ס': 's', 'ע': 'ʿ', 'פ': 'p', 'ף': 'p',
  'צ': 'ts', 'ץ': 'ts', 'ק': 'q', 'ר': 'r', 'ת': 't'
};

function translitRoot(root) {
  const out = [];
  for (const ch of root) {
    if (ch === '\u05C1') { out.push('sh'); continue; }  // shin dot
    if (ch === '\u05C2') { out.push('s'); continue; }   // sin dot
    if (HEB_LETTER[ch]) out.push(HEB_LETTER[ch]);
  }
  return out.filter(Boolean).join('-');
}

function rootGloss(members) {
  const verb = members.find(x => x.pos === 'Verb');
  const top = members[0];
  // Prefer the verbal sense when it is a substantial part of the family;
  // otherwise the dominant member names the family more honestly.
  if (verb && verb.verses >= top.verses * 0.25) return verb.gloss;
  const noun = members.find(x => x.pos === 'Noun' || x.pos === 'Adjective');
  return (noun || top).gloss;
}

/* ---------- Greek: one derivation level ---------- */
// Prefixes, particles, and pronouns produce enormous pseudo-families
// (G1 alone would collect 250 words). They are not study roots.
const GRK_BLOCK = new Set([
  1, 303, 473, 575, 1223, 1510, 1519, 1537, 1722, 1909, 2095, 2596,
  3326, 3584, 3844, 3956, 4012, 4253, 4314, 4862, 5228, 5259, 3588
]);

const grkXml = fs.readFileSync(greekPath, 'utf8');
const grkParent = new Map();
const grkLemma = new Map();
const grkTranslit = new Map();
const grkEntryRe = /<entry strongs="(\d+)">([\s\S]*?)<\/entry>/g;
while ((m = grkEntryRe.exec(grkXml))) {
  const num = +m[1];
  const body = m[2];
  const greek = body.match(/<greek\b([^>]*)>/);
  if (greek) {
    const u = greek[1].match(/\bunicode="([^"]*)"/);
    const t = greek[1].match(/\btranslit="([^"]*)"/);
    if (u) grkLemma.set(num, decode(u[1]));
    if (t) grkTranslit.set(num, decode(t[1]));
  }
  const deriv = body.match(/<strongs_derivation>([\s\S]*?)<\/strongs_derivation>/);
  if (!deriv) continue;
  const ref = deriv[1].match(/<strongsref\b[^>]*\bstrongs="(\d+)"/);
  if (ref) grkParent.set(num, +ref[1]);
}

const grkChildren = new Map();
for (const [child, parent] of grkParent) {
  if (GRK_BLOCK.has(parent)) continue;
  if (!grkChildren.has(parent)) grkChildren.set(parent, []);
  grkChildren.get(parent).push(child);
}

const grkFamilies = [];
for (const [parent, children] of grkChildren) {
  const pid = 'G' + parent;
  const pw = word(pid);
  if (!pw) continue;                       // parent must be walkable
  const members = [pw];
  for (const child of children) {
    const cw = word('G' + child);
    if (cw) members.push(cw);
  }
  if (members.length < 2) continue;
  members.sort((a, b) => b.verses - a.verses);
  grkFamilies.push({ parent: pid, members });
}
grkFamilies.sort((a, b) => b.members[0].verses - a.members[0].verses);

/* ---------- Emit ---------- */
const words = {};
for (const fam of hebFamilies) {
  for (const w of fam.members) {
    if (!words[w.id]) words[w.id] = [w.lemma, w.translit, w.gloss, w.pos, w.verses, w.search];
  }
}
for (const fam of grkFamilies) {
  for (const w of fam.members) {
    if (!words[w.id]) words[w.id] = [w.lemma, w.translit, w.gloss, '', w.verses, w.search];
  }
}

const hb = hebFamilies.map(f => [
  f.root,
  translitRoot(f.root),
  clean(rootGloss(f.members), 48),
  f.members.map(x => x.id),
  unionCount(f.members.filter(x => x.pos !== 'Proper name').map(x => x.id)),
  unionCount(f.members.map(x => x.id))
]);
const gr = grkFamilies.map(f => [
  f.parent,
  f.members.map(x => x.id),
  unionCount(f.members.map(x => x.id))
]);

const payload = { v: 1, hb, gr, w: words };
const js = '/* Generated by tools/build-roots.js — do not edit by hand. */\n' +
  'window.ROOTS=' + JSON.stringify(payload) + ';\n';

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, js);

const kb = (n) => (n / 1024).toFixed(0) + ' KB';
console.log('Hebrew roots:  ' + hb.length + ' families, ' + hb.reduce((n, f) => n + f[3].length, 0) + ' members');
console.log('Greek families: ' + gr.length + ' families, ' + gr.reduce((n, f) => n + f[1].length, 0) + ' members');
console.log('Words:          ' + Object.keys(words).length);
console.log('Wrote ' + outPath + ' (' + kb(Buffer.byteLength(js)) + ')');
