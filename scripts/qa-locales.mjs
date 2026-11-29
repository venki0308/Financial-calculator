// QA audit: the six locale files (src/locales/*.json) are sound.
//   node scripts/qa-locales.mjs
// Checks, for en, hi, te, ta, kn, ml:
//   1. Each file is valid JSON with no duplicate key anywhere (JSON.parse silently keeps the last one,
//      so a duplicate hides a text; read here with our own parser).
//   2. No duplicated block: no two groups of texts in one file that are copies of each other (the old
//      "salary" block was a full copy of "sh"; nothing read it).
//   3. Every language has exactly the keys of en.json: none missing (the app would show English), none
//      extra (dead text). Scheme texts (sd.<scheme id>.<field>) are the exception: their English lives
//      in src/data/schemes.ts, so in every other language the sd keys must be exactly the scheme fields
//      that exist there (no orphan left from an older scheme text, none missing).
//   4. Every {{placeholder}} of the English text is in the translation, and no other.
import fs from 'node:fs';
import { buildSync } from 'esbuild';

const LANGS = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];
let passed = 0, failed = 0;
const check = (label, ok, detail = '') => { ok ? passed++ : failed++; console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  [${String(detail).slice(0, 600)}]` : ''}`); };

/** JSON.parse that also returns every duplicated key path. */
export function parseWithDuplicates(text) {
    let i = 0;
    const dups = [];
    const ws = () => { while (i < text.length && /\s/.test(text[i])) i++; };
    const str = () => {
        let j = i + 1;
        while (text[j] !== '"') { if (text.charCodeAt(j) === 92) j++; j++; if (j >= text.length) throw new Error('unterminated string'); }
        const raw = text.slice(i, j + 1); i = j + 1; return JSON.parse(raw);
    };
    const val = (path) => {
        ws();
        const c = text[i];
        if (c === '{') {
            i++; const o = {}; ws(); if (text[i] === '}') { i++; return o; }
            for (;;) {
                ws(); const k = str(); ws(); if (text[i] !== ':') throw new Error(`":" expected after ${path}.${k}`); i++;
                const p = path ? `${path}.${k}` : k;
                if (Object.prototype.hasOwnProperty.call(o, k)) dups.push(p);
                o[k] = val(p); ws();
                if (text[i] === ',') { i++; continue; }
                if (text[i] === '}') { i++; return o; }
                throw new Error(`"," or "}" expected at ${p}`);
            }
        }
        if (c === '[') {
            i++; const a = []; ws(); if (text[i] === ']') { i++; return a; }
            for (;;) { a.push(val(`${path}[]`)); ws(); if (text[i] === ',') { i++; continue; } if (text[i] === ']') { i++; return a; } throw new Error(`"," or "]" expected in ${path}`); }
        }
        if (c === '"') return str();
        const m = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 40));
        if (!m) throw new Error(`unexpected "${text.slice(i, i + 20)}" at ${path}`);
        i += m[0].length; return JSON.parse(m[0]);
    };
    const value = val('');
    ws(); if (i < text.length) throw new Error('text after the end of the JSON');
    return { value, dups };
}

const leaves = (o, p = '', out = new Map()) => {
    if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o)) leaves(o[k], p ? `${p}.${k}` : k, out);
    else out.set(p, o);
    return out;
};

/** Groups of texts that copy another group in the same file (≥ 5 texts, ≥ 60 % identical key = text pairs). */
export function duplicatedBlocks(root) {
    const groups = [];
    const walk = (o, p) => {
        if (!o || typeof o !== 'object' || Array.isArray(o)) return;
        const pairs = [...leaves(o).entries()].filter(([, v]) => typeof v === 'string').map(([k, v]) => `${k}=${v}`);
        if (p && pairs.length >= 5) groups.push({ p, set: new Set(pairs) });
        for (const k of Object.keys(o)) walk(o[k], p ? `${p}.${k}` : k);
    };
    walk(root, '');
    const found = [];
    for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
        const A = groups[a], B = groups[b];
        if (B.p.startsWith(`${A.p}.`) || A.p.startsWith(`${B.p}.`)) continue;
        const [small, large] = A.set.size <= B.set.size ? [A, B] : [B, A];
        let same = 0; for (const x of small.set) if (large.set.has(x)) same++;
        if (same >= 5 && same / small.set.size >= 0.6) found.push(`${small.p} copies ${large.p} (${same} of ${small.set.size} texts)`);
    }
    return found;
}

const placeholders = (s) => [...String(s).matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]).sort().join(',');

// The scheme fields a translation may carry (src/hooks/useTranslatedScheme.ts reads exactly these).
function schemeKeys() {
    const out = buildSync({ entryPoints: ['src/data/schemes.ts'], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'error' });
    const mod = { exports: {} };
    new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, () => ({}));
    const F = { n: 'name', d: 'description', m: 'ministry', sc: 'schemeCategory', ba: 'benefitAmount', ir: 'interestRate', mx: 'maxAmount', tb: 'taxBenefit', nt: 'notes' };
    const A = { e: 'eligibility', b: 'benefits', dc: 'documents', h: 'howToApply' };
    const keys = new Set();
    for (const s of mod.exports.schemes) {
        for (const [k, f] of Object.entries(F)) if (s[f]) keys.add(`sd.${s.id}.${k}`);
        for (const [k, f] of Object.entries(A)) (s[f] || []).forEach((_, i) => keys.add(`sd.${s.id}.${k}.${i}`));
    }
    return keys;
}

console.log('\n1. Valid JSON, no duplicate keys');
const data = {};
for (const l of LANGS) {
    try {
        const { value, dups } = parseWithDuplicates(fs.readFileSync(`src/locales/${l}.json`, 'utf8').replace(/^﻿/, ''));
        data[l] = value;
        check(`${l}.json: valid, no duplicate key`, dups.length === 0, dups.join(', '));
    } catch (err) { check(`${l}.json: valid JSON`, false, err.message); }
}

console.log('\n2. No duplicated blocks');
for (const l of LANGS) if (data[l]) { const d = duplicatedBlocks(data[l]); check(`${l}.json: no group of texts copies another`, d.length === 0, d.join(' | ')); }

console.log('\n3. Every language has exactly the keys of en.json (scheme texts: exactly the scheme fields)');
const en = leaves(data.en);
const SD = schemeKeys();
check('en.json holds no scheme texts (their English is src/data/schemes.ts)', ![...en.keys()].some((k) => k.startsWith('sd.')));
for (const l of LANGS.slice(1)) {
    if (!data[l]) continue;
    const m = leaves(data[l]);
    const missing = [...en.keys()].filter((k) => !m.has(k));
    const extra = [...m.keys()].filter((k) => !k.startsWith('sd.') && !en.has(k));
    const typeDiff = [...en.keys()].filter((k) => m.has(k) && typeof m.get(k) !== typeof en.get(k));
    check(`${l}: no key missing (the app would show English)`, missing.length === 0, `${missing.length}: ${missing.slice(0, 12).join(', ')}`);
    check(`${l}: no extra key (dead text)`, extra.length === 0, `${extra.length}: ${extra.slice(0, 12).join(', ')}`);
    check(`${l}: every value has the same type as in English`, typeDiff.length === 0, typeDiff.slice(0, 8).join(', '));
    const sd = [...m.keys()].filter((k) => k.startsWith('sd.'));
    const orphan = sd.filter((k) => !SD.has(k));
    const sdMissing = [...SD].filter((k) => !m.has(k));
    check(`${l}: scheme texts match the ${SD.size} scheme fields (no orphan, none missing)`, orphan.length === 0 && sdMissing.length === 0, `orphan ${orphan.slice(0, 6).join(', ')} | missing ${sdMissing.slice(0, 6).join(', ')}`);
}

console.log('\n4. Placeholders');
for (const l of LANGS.slice(1)) {
    if (!data[l]) continue;
    const m = leaves(data[l]);
    const bad = [...en.entries()].filter(([k, v]) => typeof v === 'string' && typeof m.get(k) === 'string' && placeholders(v) !== placeholders(m.get(k))).map(([k]) => k);
    check(`${l}: every {{placeholder}} of the English text, and no other`, bad.length === 0, `${bad.length}: ${bad.slice(0, 10).join(', ')}`);
}

console.log('\n5. The check itself');
check('it finds a duplicate key', parseWithDuplicates('{"a":{"x":"1","x":"2"},"b":"3"}').dups.join() === 'a.x');
check('it finds a copied block', duplicatedBlocks({ sh: { a: '1', b: '2', c: '3', d: '4', e: '5', f: '6' }, salary: { a: '1', b: '2', c: '3', d: '4', e: '5' } }).length === 1);
check('it does not flag blocks that only share a few texts', duplicatedBlocks({ x: { a: '1', b: '2', c: '3', d: '4', e: '5' }, y: { a: '1', b: '2', q: '3', r: '4', s: '5' } }).length === 0);

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
