#!/usr/bin/env node
// QA audit: saved calculations and history entries are tied to their calculator by a fixed id.
//   node scripts/qa-saved.mjs
// Checks:
//   1. Every tool in the registry has a unique fixed id (src/data/calculatorList.ts).
//   2. The start-up migration (src/utils/savedCalcMigration.ts) gives an id to an entry saved by an
//      older build under any name it used: English names, short codes, and the translated names in all
//      six languages (as released in build 24 and as today); it keeps entries it cannot map, never
//      deletes one, and running it twice changes nothing.
//   3. No screen stores a translated name (`calculatorType: t(`), the store fills in the id of the
//      screen an entry was written on, and the Saved and History screens open `?saved=<id>`.
//   4. The generated name list is up to date (scripts/gen-saved-type-names.mjs --check).
// Reopening with every input filled is checked on the screens by scripts/qa-meaning.mjs (cases with
// `seed`, `?saved=<id>`, `fields` and `reload`).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { buildSync } from 'esbuild';

let passed = 0, failed = 0;
const check = (label, ok, detail = '') => { ok ? passed++ : failed++; console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  [${String(detail).slice(0, 600)}]` : ''}`); };
const LANGS = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];

// The migration module with its imports, run in node.
const out = buildSync({
    stdin: { contents: "export * from './src/utils/savedCalcMigration.ts'; export { allCalcs, appTools } from './src/data/calculatorList.ts'; export { useCalculatorStore } from './src/store/useCalculatorStore.ts'; export { useLiveStatusStore } from './src/store/useLiveStatusStore.ts';", resolveDir: process.cwd(), sourcefile: 'entry.ts', loader: 'ts' },
    bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error', packages: 'external',
    loader: { '.svg': 'empty', '.png': 'empty', '.css': 'empty' },
    define: { 'import.meta.env': JSON.stringify({ DEV: false, PROD: true, MODE: 'production' }) },
});
// The store persists to localStorage: an in-memory one stands in for the phone's.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear(), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
// Written next to node_modules so the packages it leaves out (React, icons, analytics) resolve.
const BUNDLE = path.join('node_modules', '.cache', 'qa-saved', 'bundle.mjs');
fs.mkdirSync(path.dirname(BUNDLE), { recursive: true });
fs.writeFileSync(BUNDLE, out.outputFiles[0].text);
const M = await import(pathToFileURL(path.resolve(BUNDLE)).href).catch((err) => { console.log(`  ✗ the migration module loads in node  [${String(err.message || err).slice(0, 300)}]`); process.exit(1); });

console.log('\n1. Fixed tool ids');
const tools = [...M.allCalcs, ...M.appTools];
const ids = tools.map((t) => t.id);
check(`every one of the ${tools.length} tools has an id`, ids.every((i) => typeof i === 'string' && /^[a-z0-9-]+$/.test(i)), ids.filter((i) => !/^[a-z0-9-]+$/.test(String(i))).join(', '));
check('no two tools share an id', new Set(ids).size === ids.length, ids.filter((i, n) => ids.indexOf(i) !== n).join(', '));

console.log('\n2. Migration of entries saved by older builds');
const entry = (calculatorType, extra = {}) => ({ id: `qa-${Math.random().toString(36).slice(2)}`, calculatorType, inputValues: { a: 1 }, resultValues: { primary: 1 }, timestamp: 1, ...extra });
// English names and short codes the screens wrote, with the tool they belong to.
const ENGLISH = {
    'SIP Calculator': 'sip', 'Loan EMI Calculator': 'loan-emi', 'FD Calculator': 'fd', 'swp': 'swp', 'rd': 'rd', 'ci': 'compound-interest',
    'cagr': 'cagr', 'epf': 'epf', 'ssy': 'ssy', 'lumpsum': 'lumpsum', 'PPF Calculator': 'ppf', 'Compound Interest': 'compound-interest',
    'KVP Calculator': 'kvp', 'Post Office MIS': 'pomis', 'STP Calculator': 'stp', 'Simple Interest': 'simple-interest',
    'Overdraft Calculator': 'overdraft', 'Salary Hike Calculator': 'salary-hike', 'Goal Planner': 'goal-planner', 'Insurance': 'insurance',
    'Insurance Compare': 'insurance-compare', 'Gold Loan': 'gold-loan', 'Gratuity': 'gratuity', 'NPS': 'nps', 'Property': 'property',
    'GST Calculator (reverse)': 'gst', 'Land Value': 'property', 'Flat Price': 'property', 'Villa Construction': 'property',
    'Home Loan': 'home-loan', 'Car Loan': 'car-loan', 'Live Loan Status': 'my-loans',
};
const engBad = Object.entries(ENGLISH).filter(([n, id]) => M.calculatorIdForType(n) !== id).map(([n, id]) => `${n} → ${M.calculatorIdForType(n)} (want ${id})`);
check(`English names and short codes → their tool (${Object.keys(ENGLISH).length} names)`, engBad.length === 0, engBad.join(' | '));

// Translated names: the locale texts older builds stored, in every language, as released and as today.
const STORED = { 'mortgage.calculatorType': 'mortgage', 'breakeven.calculatorType': 'break-even', 'goldLoan.title': 'gold-loan', 'gratuity.calculatorType': 'gratuity', 'nps.calculatorType': 'nps', 'nsc.calculatorType': 'nsc', 'potd.calculatorType': 'potd', 'property.flatPrice': 'property', 'property.landValue': 'property', 'property.villaConstruction': 'property', 'scss.calculatorType': 'scss', 'tw.title': 'two-wheeler-loan' };
const get = (o, k) => k.split('.').reduce((x, p) => (x && typeof x === 'object' ? x[p] : undefined), o);
const versions = [];
for (const l of LANGS) {
    versions.push([l, 'today', JSON.parse(fs.readFileSync(`src/locales/${l}.json`, 'utf8'))]);
    try { versions.push([l, 'build 24', JSON.parse(execFileSync('git', ['show', `47c0a27:src/locales/${l}.json`], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }))]); } catch { /* shallow checkout */ }
}
for (const l of LANGS) {
    const bad = [];
    let n = 0;
    for (const [lang, when, j] of versions) {
        if (lang !== l) continue;
        for (const [key, id] of Object.entries(STORED)) {
            const name = get(j, key); if (typeof name !== 'string') continue;
            n++;
            if (M.calculatorIdForType(name) !== id) bad.push(`${when} ${key} "${name}" → ${M.calculatorIdForType(name)}`);
        }
        const gst = get(j, 'gst.calculatorType');
        if (typeof gst === 'string') { n++; const name = gst.replace(/\{\{\s*mode\s*\}\}/, 'reverse'); if (M.calculatorIdForType(name) !== 'gst') bad.push(`${when} gst "${name}"`); }
        for (const t of tools) {
            const name = get(j, t.nameKey); if (typeof name !== 'string') continue;
            n++;
            const got = M.calculatorIdForType(name);
            // Two tools may share a translated name; then the name maps to one of them.
            if (got !== t.id && !(got && tools.find((x) => x.id === got && get(j, x.nameKey) === name))) bad.push(`${when} ${t.nameKey} "${name}" → ${got}`);
        }
    }
    check(`${l}: every calculator name saved in ${l} → its tool (${n} names)`, bad.length === 0, bad.slice(0, 6).join(' | '));
}
{
    const list = [entry('a name no build ever stored'), entry('SIP Calculator'), entry(''), entry('swp', { calculatorId: 'swp' })];
    const r1 = M.withCalculatorIds(list);
    const r2 = M.withCalculatorIds(r1.list);
    check('an entry that cannot be mapped is kept as it is (never deleted)', r1.list.length === list.length && r1.list[0].calculatorId === undefined && r1.unmapped === 2);
    check('running the migration twice changes nothing', r2.changed === 0 && JSON.stringify(r2.list) === JSON.stringify(r1.list));
    check('an entry that already has a valid id is left alone', r1.list[3] === list[3]);
    M.useCalculatorStore.getState().setAll([entry('FD Calculator')], [entry('rd')]);
    const m = M.migrateSavedCalculations();
    const after = M.useCalculatorStore.getState();
    check('the migration writes the ids into both lists of the store', m.changed === 2 && after.savedCalculations[0].calculatorId === 'fd' && after.history[0].calculatorId === 'rd');
}
{
    // G5-23 (owner): property saves only in Saved. Older builds also wrote a My Loans profile with the same id.
    const prof = (id, calculatorType) => ({ id, name: id, calculatorType, profileData: {}, createdAt: 1, updatedAt: 1 });
    M.useCalculatorStore.getState().setAll([entry('Flat Price', { id: 'p-twin' })], []);
    M.useLiveStatusStore.setState({ savedProfiles: [prof('p-twin', 'Property'), prof('p-alone', 'Property'), prof('loan-1', 'EMI')] });
    const m = M.migrateSavedCalculations();
    const left = M.useLiveStatusStore.getState().savedProfiles.map((p) => p.id);
    check('an old property profile in My Loans that is also in Saved is removed from My Loans (G5-23)', m.retiredProfiles === 1 && !left.includes('p-twin'));
    check('a property profile without a Saved copy, and every loan, stays in My Loans', left.includes('p-alone') && left.includes('loan-1'));
    check('the saved calculation itself is kept', M.useCalculatorStore.getState().savedCalculations.some((c) => c.id === 'p-twin'));
    check('running it again removes nothing more', M.migrateSavedCalculations().retiredProfiles === 0);
}

console.log('\n3. Screens store a fixed id, never a translated name');
const pages = fs.readdirSync('src/pages', { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/pages/${f}`.replace(/\\/g, '/'));
const translated = pages.filter((f) => /calculatorType:\s*t\(/.test(fs.readFileSync(f, 'utf8')));
check('no screen stores a name in the user\'s language (calculatorType: t(...))', translated.length === 0, translated.join(', '));
const store = fs.readFileSync('src/store/useCalculatorStore.ts', 'utf8');
check('the store fills in the id of the screen an entry was written on, when a screen leaves it out', /withCalculatorId\(calc\)/.test(store) && /calcByPath\(path\)/.test(store));
const app = fs.readFileSync('src/App.tsx', 'utf8');
check('the migration runs at start-up after the integrity check', /runDataIntegrityCheck\(\)[\s\S]{0,400}migrateSavedCalculations\(\)/.test(app));
for (const f of ['src/pages/SavedCalculations.tsx', 'src/pages/CalculationHistory.tsx']) {
    const s = fs.readFileSync(f, 'utf8');
    check(`${f.split('/').pop()}: finds the tool by id, shows the mode, opens it with ?saved=<id>`, /calcById\(/.test(s) && /\?saved=\$\{encodeURIComponent\(/.test(s) && /modeLabelKey\(/.test(s));
}

console.log('\n4. Generated name list');
let genOk = true;
try { execFileSync(process.execPath, ['scripts/gen-saved-type-names.mjs', '--check'], { stdio: 'pipe' }); } catch { genOk = false; }
check('src/data/savedTypeNames.generated.ts is up to date (node scripts/gen-saved-type-names.mjs)', genOk);

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
