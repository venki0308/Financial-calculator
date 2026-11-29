#!/usr/bin/env node
// Apply a set of text changes to all six locale files at once, safely while other people (or agents)
// change other keys: the files are read, changed and written inside one lock, so no change is lost.
//
//   node scripts/locale-patch.mjs <patch.json>         apply
//   node scripts/locale-patch.mjs <patch.json> --check only validate
//
// patch.json: { "<dotted key>": { "en": "...", "hi": "...", "te": "...", "ta": "...", "kn": "...", "ml": "..." }, "<key to delete>": null }
// A key must give all six languages (new keys) or any subset (changes to existing keys). Refused:
// a language text whose {{placeholders}} differ from the English, a dash (— or –) in a new text, a
// change that leaves a new key missing in a language, or an unknown language code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LANGS = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = path.join(os.tmpdir(), 'fincalix-locales.lock');
const file = process.argv[2];
const checkOnly = process.argv.includes('--check');
if (!file) { console.error('usage: node scripts/locale-patch.mjs <patch.json> [--check]'); process.exit(2); }
const patch = JSON.parse(fs.readFileSync(file, 'utf8'));
const ph = (s) => [...String(s).matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]).sort().join(',');
const get = (o, k) => k.split('.').reduce((x, p) => (x && typeof x === 'object' ? x[p] : undefined), o);
const set = (o, k, v) => { const p = k.split('.'); const last = p.pop(); let x = o; for (const q of p) { if (!x[q] || typeof x[q] !== 'object') x[q] = {}; x = x[q]; } x[last] = v; };
const del = (o, k) => { const p = k.split('.'); const last = p.pop(); const x = p.reduce((a, q) => (a ? a[q] : undefined), o); if (x) delete x[last]; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withLock(fn) {
    const start = Date.now();
    for (;;) {
        try { fs.mkdirSync(LOCK); break; } catch (e) {
            if (e.code !== 'EEXIST') throw e;
            try { if (Date.now() - fs.statSync(LOCK).mtimeMs > 120000) { fs.rmSync(LOCK, { recursive: true, force: true }); continue; } } catch { continue; }
            if (Date.now() - start > 300000) throw new Error('locale lock held for 5 minutes: ' + LOCK);
            await sleep(300);
        }
    }
    try { return await fn(); } finally { fs.rmSync(LOCK, { recursive: true, force: true }); }
}

await withLock(async () => {
    const data = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'locales', `${l}.json`), 'utf8'))]));
    const errors = [];
    let changed = 0;
    for (const [key, texts] of Object.entries(patch)) {
        if (texts === null) { for (const l of LANGS) del(data[l], key); changed++; continue; }
        for (const l of Object.keys(texts)) if (!LANGS.includes(l)) errors.push(`${key}: unknown language "${l}"`);
        const enNow = texts.en ?? get(data.en, key);
        if (typeof enNow !== 'string') { errors.push(`${key}: no English text`); continue; }
        for (const l of LANGS) {
            const v = texts[l] ?? get(data[l], key);
            if (typeof v !== 'string' || !v.trim()) { errors.push(`${key}: ${l} missing`); continue; }
            if (ph(v) !== ph(enNow)) errors.push(`${key}: ${l} placeholders {${ph(v)}} ≠ English {${ph(enNow)}}`);
            if (texts[l] !== undefined && /[—–]/.test(texts[l])) errors.push(`${key}: ${l} has a dash`);
        }
        if (!errors.some((e) => e.startsWith(`${key}:`))) { for (const l of LANGS) if (texts[l] !== undefined) set(data[l], key, texts[l]); changed++; }
    }
    if (errors.length) { console.error(`✗ ${errors.length} problem(s), nothing written:\n  ${errors.join('\n  ')}`); process.exit(1); }
    if (checkOnly) { console.log(`✓ ${changed} key(s) valid (not written)`); return; }
    for (const l of LANGS) fs.writeFileSync(path.join(ROOT, 'src', 'locales', `${l}.json`), JSON.stringify(data[l], null, 2).replace(/\n/g, '\r\n') + '\r\n');
    console.log(`✓ ${changed} key(s) written to the 6 locale files`);
});
