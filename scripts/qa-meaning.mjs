#!/usr/bin/env node
// QA audit: every screen means what it says. Each case opens a screen in Chrome (the built app, as on
// a phone at 360 px), does what a user does (taps a mode, types into fields by their visible label),
// then reads the screen as text and checks:
//   - the mode or tab that was tapped shows what its name promises (`see` / `notSee`: label-to-mode);
//   - every figure named in `expect` equals the value worked out INDEPENDENTLY in the case file
//     (never by calling the app's own function), within the precision the screen shows it with;
//   - nothing on screen reads NaN, Infinity, undefined or null.
//
//   node scripts/qa-meaning.mjs                 all cases in scripts/qa-meaning/*.mjs (needs `npm run build:web`)
//   node scripts/qa-meaning.mjs --only sip,fd   only the case files (or tool ids) named
//   node scripts/qa-meaning.mjs --verbose       print the screen text of every failed case
//
// A case file exports an array of cases:
//   { tool: 'salary-hike', route: '/calculator/salary-hike', mode: 'Find New Salary', name: 'typical',
//     lang: 'en',                                   // optional
//     steps: [{ tap: 'Find New Salary' }, { set: ['Current Annual Salary', 600000] }, { pick: ['Frequency', 'Quarterly'] },
//             { date: ['Start Date', '2024-05-10'] }, { wait: 500 }, { scroll: 'bottom' }],
//     (the app's clock in these profiles is fixed: DEMO_NOW in scripts/ui-audit/seed.mjs)
//     see: ['Salary After Hike'], notSee: ['Hike Percentage'],   // whole screen lines, contains, ignoring case
//     expect: [{ label: 'Salary After Hike', value: 660000, tol: 1, at: 1, within: 4 }],
//     expectText: [{ label: 'Status', text: 'Matured' }],
//     fields: { 'Current Annual Salary': 600000, 'Frequency': 'Quarterly' },   // what the input fields show
//     seed: { saved: [<Calculation>], history: [<Calculation>] },          // store entries before opening
//     expectUrl: '/calculator/sip?saved=',  reload: true,                   // address after the steps; refresh keeps fields
//     decision: true,   // shows a finding left for the owner: listed as skipped, not run
//     allowBad: false }
// Labels match a screen line exactly (ignoring case, a trailing colon and "[field] … = value"), else the
// first line that starts with the label. The figure is the first one after the label on that line or on
// the next `within` lines (default 4).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { withBrowserLock } from './ui-audit/lock.mjs';
import { ROOT, startServer, newProfile, open, settle } from './ui-audit/browser.mjs';
import { READ_SCREEN, TAP, SET, DATE, parseFigure } from './ui-audit/screen-read.mjs';

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : ''; };
const ONLY = String(opt('--only') || '').split(',').map((s) => s.trim()).filter(Boolean);
const VERBOSE = argv.includes('--verbose');
const DIR = path.join(ROOT, 'scripts', 'qa-meaning');
const OUT = path.join(ROOT, 'release-evidence', 'meaning');

let passed = 0, failed = 0;
const failures = [];
const check = (label, ok, detail = '') => {
    ok ? passed++ : failed++;
    if (!ok) failures.push(`${label}${detail ? `  [${detail}]` : ''}`);
    console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  [${String(detail).slice(0, 500)}]` : ''}`);
};

const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
/** The text of a screen line as a label: without the "[field] " / "[button] " prefix, the value and a trailing colon. */
const lineLabel = (line) => {
    let t = line.trim();
    const m = t.match(/^\[(field|button|tab|link)\]\s*(.*)$/);
    if (m) t = m[1] === 'field' ? m[2].replace(/\s=\s[\s\S]*$/, '') : m[2];
    return norm(t.replace(/\s*:\s*$/, ''));
};
const lineRest = (line, label) => {
    const t = line.trim();
    const f = t.match(/^\[field\]\s*.*?\s=\s([\s\S]*)$/);
    if (f) return f[1];
    const plain = t.replace(/^\[(button|tab|link)\]\s*/, '');
    const i = norm(plain).indexOf(norm(label));
    return i >= 0 ? plain.slice(i + label.length) : '';
};

function findLabel(lines, label, at = 1) {
    const want = norm(label).replace(/\s*:\s*$/, '');
    let idx = lines.map((l, i) => [l, i]).filter(([l]) => lineLabel(l) === want).map(([, i]) => i);
    if (!idx.length) idx = lines.map((l, i) => [l, i]).filter(([l]) => lineLabel(l).startsWith(want)).map(([, i]) => i);
    return idx.length >= at ? idx[at - 1] : -1;
}

/** The figure shown for a label: on its own line after the label text, or on one of the next lines. */
function figureFor(lines, label, { at = 1, within = 4 } = {}) {
    const i = findLabel(lines, label, at);
    if (i < 0) return { error: `label "${label}" not on screen` };
    const rest = lineRest(lines[i], label);
    let f = parseFigure(rest);
    if (f) return { ...f, text: rest.trim() };
    // "₹" and "14,30,000" (or "38.46" and "%") can be separate lines: read the next lines joined.
    let joined = '';
    for (let k = 1; k <= within && i + k < lines.length; k++) {
        const l = lines[i + k].trim();
        if (/^\[(button|tab|link)\]/.test(l)) continue;
        joined += ' ' + (l.startsWith('[field]') ? lineRest(l, '') : l);
        f = parseFigure(joined);
        if (f) {
            // a figure can continue on the next line (₹ | 14,30,000 | L)
            const next = (lines[i + k + 1] || '').trim();
            if (/^(Cr|L|K)$/i.test(next)) { const g = parseFigure(joined + next); if (g) f = g; }
            return { ...f, text: joined.trim() };
        }
    }
    return { error: `no figure after "${label}" (next lines: ${lines.slice(i, i + within + 1).map((l) => l.trim()).join(' | ')})` };
}

function textFor(lines, label, { at = 1, within = 3 } = {}) {
    const i = findLabel(lines, label, at);
    if (i < 0) return null;
    return [lineRest(lines[i], label), ...lines.slice(i + 1, i + 1 + within)].join(' ').replace(/\s+/g, ' ').trim();
}

async function loadCases() {
    const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.mjs')).sort();
    const all = [];
    for (const f of files) {
        const mod = await import(pathToFileURL(path.join(DIR, f)).href);
        for (const c of mod.default || []) all.push({ ...c, file: f.replace(/\.mjs$/, '') });
    }
    return ONLY.length ? all.filter((c) => ONLY.includes(c.file) || ONLY.includes(c.tool)) : all;
}

/** The value shown in the field with that label ("[field] Label = 6,00,000"), or null. */
function fieldValue(lines, label) {
    const want = norm(label);
    const hit = lines.find((l) => l.startsWith('[field]') && lineLabel(l) === want) || lines.find((l) => l.startsWith('[field]') && lineLabel(l).startsWith(want));
    return hit ? lineRest(hit, '') : null;
}
function checkFields(lines, c, fail, when) {
    for (const [label, want] of Object.entries(c.fields || {})) {
        const shown = fieldValue(lines, label);
        if (shown === null) { fail(`${when}field "${label}" = ${want}`, 'field not on screen'); continue; }
        if (typeof want === 'number') {
            const f = parseFigure(shown);
            if (!f || Math.abs(f.value - want) > Math.max(1e-6, f.step / 2)) fail(`${when}field "${label}" = ${want}`, `shows "${shown}"`);
        } else if (!norm(shown).includes(norm(want))) fail(`${when}field "${label}" = ${want}`, `shows "${shown}"`);
    }
}

let skipped = 0;
async function runCase(page, base, c, errors) {
    const where = `${c.tool}${c.mode ? ` / ${c.mode}` : ''}: ${c.name}`;
    errors.length = 0;
    // A case that shows a finding left for the owner's decision (MEANING_AUDIT_REPORT.md "Decisions for
    // you") is listed but not run, so the gate does not fail on something nobody may change yet.
    if (c.decision) { skipped++; console.log(`  ○ ${where}  [skipped: owner decision ${c.knownBug || ''}]`); return; }
    if (c.seed) {
        // Saved or history entries in the store before the screen opens (kept across this case's loads).
        await page.goto(`${base}/robots.txt`);
        await page.evaluate((seed) => {
            sessionStorage.setItem('__audit_keep', '1');
            localStorage.setItem('calculator-storage', JSON.stringify({ state: { savedCalculations: seed.saved || [], history: seed.history || [] }, version: 0 }));
        }, c.seed);
    }
    try {
        await runSteps(page, base, c, errors, where);
    } finally {
        if (c.seed) await page.evaluate(() => sessionStorage.removeItem('__audit_keep')).catch(() => {});
    }
}

async function runSteps(page, base, c, errors, where) {
    await open(page, base, c.route, { lang: c.lang || 'en' });
    for (const s of c.steps || []) {
        let r;
        if (s.tap !== undefined) r = await page.evaluate(TAP(s.tap, s.nth || 1));
        else if (s.set) r = await page.evaluate(SET(s.set[0], s.set[1], false, s.nth || 1));
        else if (s.pick) r = await page.evaluate(SET(s.pick[0], s.pick[1], true, s.nth || 1));
        else if (s.date) r = await page.evaluate(DATE(s.date[0], s.date[1], s.nth || 1));
        else if (s.wait) { await page.waitForTimeout(s.wait); continue; }
        else if (s.scroll) { await page.evaluate(`window.scrollTo(0, ${s.scroll === 'bottom' ? 'document.body.scrollHeight' : 0})`); continue; }
        if (r && !r.ok) {
            check(`${where}: step ${JSON.stringify(s)}`, false, r.candidates ? `on screen: ${r.candidates.slice(0, 25).join(' | ')}` : r.fields ? `fields: ${r.fields.join(' | ')}` : JSON.stringify(r));
            return;
        }
    }
    await settle(page, { min: 250, max: 2500 });
    const { lines } = await page.evaluate(READ_SCREEN);
    const screenText = lines.map((l) => l.trim());
    let ok = true;
    const fail = (label, detail) => { ok = false; check(`${where}: ${label}`, false, detail); };

    for (const s of c.see || []) if (!screenText.some((l) => norm(l).includes(norm(s)))) fail(`shows "${s}"`, 'not on screen');
    for (const s of c.notSee || []) { const hit = screenText.find((l) => norm(l).includes(norm(s))); if (hit) fail(`does not show "${s}"`, `found: ${hit}`); }
    for (const e of c.expect || []) {
        const f = figureFor(screenText, e.label, e);
        if (f.error) { fail(`${e.label} = ${e.value}`, f.error); continue; }
        const tol = Math.max(e.tol ?? 0, f.step / 2 + 1e-9);
        if (!(Math.abs(f.value - e.value) <= tol)) fail(`${e.label} = ${e.value}`, `screen shows "${f.text}" (${f.value}), off by ${+(f.value - e.value).toFixed(4)}, allowed ${+tol.toFixed(4)}`);
    }
    for (const e of c.expectText || []) {
        const t = textFor(screenText, e.label, e);
        if (t === null) fail(`${e.label} says "${e.text}"`, 'label not on screen');
        else if (!norm(t).includes(norm(e.text))) fail(`${e.label} says "${e.text}"`, `screen: ${t.slice(0, 160)}`);
    }
    if (!c.allowBad) {
        const bad = screenText.filter((l) => /(^|[^A-Za-z])(NaN|Infinity|undefined|null)([^A-Za-z]|$)/.test(l));
        if (bad.length) fail('no NaN, Infinity, undefined or null on screen', bad.slice(0, 3).join(' | '));
    }
    checkFields(screenText, c, fail, '');
    if (c.expectUrl) {
        const url = await page.evaluate(() => location.pathname + location.search);
        if (!url.startsWith(c.expectUrl)) fail(`opens ${c.expectUrl}`, `address is ${url}`);
    }
    if (c.reload) {
        // A refresh keeps the address (?saved=<id>) and brings the same values back.
        await page.reload({ waitUntil: 'load' });
        await settle(page, { min: 600, max: 3000 });
        const again = (await page.evaluate(READ_SCREEN)).lines.map((l) => l.trim());
        checkFields(again, c, fail, 'after a refresh: ');
    }
    if (errors.length) fail('no script errors', errors.slice(0, 2).join(' | '));
    if (ok) check(where, true);
    else if (VERBOSE) console.log(screenText.map((l) => '      ' + l).join('\n'));
}

const cases = await loadCases();
console.log(`\nMeaning audit: ${cases.length} cases from ${new Set(cases.map((c) => c.file)).size} files`);
fs.mkdirSync(OUT, { recursive: true });
// A case that does not finish in time fails, its page is replaced and the run goes on; three in a row (the
// browser is not answering) stop the run with a report. On 30 Nov 2026 a run waited 3 hours on a page whose
// renderer had gone, holding the one browser (FINCALIX_CASE_TIMEOUT_S overrides).
const CASE_MS = Number(process.env.FINCALIX_CASE_TIMEOUT_S || 180) * 1000;
const within = (p, ms) => new Promise((ok, ko) => {
    const t = setTimeout(() => ko(Object.assign(new Error(`timed out after ${ms / 1000} s (the page stopped answering)`), { timedOut: true })), ms);
    p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); ko(e); });
});
let aborted = '';
await withBrowserLock(async () => {
    const server = await startServer();
    let browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        const byLang = new Map();
        for (const c of cases) { const l = c.lang || 'en'; if (!byLang.has(l)) byLang.set(l, []); byLang.get(l).push(c); }
        for (const [lang, list] of byLang) {
            let prof = await newProfile(browser, { theme: 'light', lang });
            let file = '', timeouts = 0;
            for (const c of list) {
                if (aborted) break;
                if (c.file !== file) { file = c.file; console.log(`\n${file}${lang !== 'en' ? ` (${lang})` : ''}`); }
                const where = `${c.tool}${c.mode ? ` / ${c.mode}` : ''}: ${c.name}`;
                try { await within(runCase(prof.page, server.base, c, prof.errors), CASE_MS); timeouts = 0; }
                catch (err) {
                    check(where, false, String(err.message || err).split('\n')[0]);
                    if (!err.timedOut) continue;
                    if (++timeouts >= 3) { aborted = `3 cases in a row timed out (last: ${where}); the browser is not answering`; break; }
                    // A fresh page (and a fresh browser if this one is gone) for the next case.
                    await within(prof.context.close(), 15000).catch(() => {});
                    if (!browser.isConnected()) { await browser.close().catch(() => {}); browser = await chromium.launch({ channel: 'chrome', headless: true }); }
                    prof = await newProfile(browser, { theme: 'light', lang });
                }
            }
            await within(prof.context.close(), 15000).catch(() => {});
            if (aborted) break;
        }
    } finally { await within(browser.close(), 15000).catch(() => {}); await server.stop(); }
}, 'qa-meaning');
if (aborted) { failed++; failures.push({ name: 'run stopped', detail: aborted }); console.log(`\n  ✗ run stopped: ${aborted}`); }
fs.writeFileSync(path.join(OUT, ONLY.length ? `results-${ONLY.join('-').replace(/[^\w-]+/g, '_').slice(0, 60)}.json` : 'results.json'), JSON.stringify({ when: new Date().toISOString(), passed, failed, skipped, failures }, null, 1));
console.log(`\nRESULTS: ${passed} passed, ${failed} failed${skipped ? `, ${skipped} skipped (owner decisions)` : ''}`);
process.exit(failed ? 1 : 0);
