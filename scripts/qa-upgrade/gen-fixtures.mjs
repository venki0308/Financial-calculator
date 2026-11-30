#!/usr/bin/env node
// Writes the upgrade fixtures (scripts/qa-upgrade/fixtures-b24-<lang>.json): localStorage exactly as the
// released build 24 (commit 47c0a27, on Play as 1.3.2 (24)) leaves it after a user has used every calculator.
// It RUNS the build-24 app: opens each calculator (and each of its modes), changes one input (history),
// picks a start date where a tracker card asks for one, taps every save control (Save, Save to My Loans,
// Save tracker), names the save, and finally dumps localStorage. Nothing is guessed: the shapes are the
// ones the old screens wrote.
//
// How the committed fixtures were made (30 Nov 2026):
//   git worktree add <dir> 47c0a27            (node_modules: a junction to this repo's, never npm install there)
//   cd <dir> && npx vite build --outDir <tmp>/dist-b24
//   node scripts/qa-upgrade/gen-fixtures.mjs --dist <tmp>/dist-b24 --lang en
//   node scripts/qa-upgrade/gen-fixtures.mjs --dist <tmp>/dist-b24 --lang te
// The b24 locale files are read with `git show 47c0a27:src/locales/<lang>.json` (mode and save button names).
// Takes the browser lock (one Chrome at a time).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { withBrowserLock } from '../ui-audit/lock.mjs';
import { ROOT, newProfile, open, settle } from '../ui-audit/browser.mjs';
import { TAP, DATE } from '../ui-audit/screen-read.mjs';

const argv = process.argv.slice(2);
const opt = (n, d = '') => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const DIST = path.resolve(opt('--dist'));
const LANG = opt('--lang', 'en');
const OUT = path.resolve(opt('--out', path.join(ROOT, 'scripts', 'qa-upgrade', `fixtures-b24-${LANG}.json`)));
const ONLY = opt('--only');
if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`--dist ${DIST}: no index.html (build 24 app: npx vite build --outDir ...)`); process.exit(2); }

const loc = JSON.parse(execFileSync('git', ['show', `47c0a27:src/locales/${LANG}.json`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }));
const enLoc = JSON.parse(execFileSync('git', ['show', '47c0a27:src/locales/en.json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }));
const T = (k) => k.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), loc) ?? k;
// The names of the save controls in this language: every build-24 text whose English is "Save ...".
const flat = (o, p = '', out = {}) => { for (const [k, v] of Object.entries(o)) { if (v && typeof v === 'object') flat(v, `${p}${k}.`, out); else out[`${p}${k}`] = v; } return out; };
const enFlat = flat(enLoc), locFlat = flat(loc);
const SAVE_TEXTS = [...new Set(Object.entries(enFlat).filter(([, v]) => typeof v === 'string' && /^(save|track)\b/i.test(v) && v.length < 40).map(([k]) => String(locFlat[k] || '').trim()).filter(Boolean))];

// Every calculator route of build 24 with its modes (button names as i18n keys of build 24).
const PLAN = [
    ['/calculator/loan-emi'], ['/calculator/loan-emi', ['emi.flatRate']], ['/calculator/home-loan'], ['/calculator/car-loan'], ['/calculator/personal-loan'], ['/calculator/education-loan'],
    ['/calculator/sip'], ['/calculator/sip', ['sip.stepUpSip']], ['/calculator/sip', ['sip.goalSip']],
    ['/calculator/fixed-deposit'], ['/calculator/fixed-deposit', ['fd.monthly']], ['/calculator/compound-interest'],
    ['/calculator/income-tax'], ['/calculator/form16-tax'],
    ['/calculator/salary-hike'], ['/calculator/salary-hike', ['sh.findNewSalary']], ['/calculator/salary-hike', ['sh.findHikePct']], ['/calculator/salary-hike', ['sh.ctcBreakdown']], ['/calculator/salary-hike', ['sh.compareOffers']],
    ['/calculator/hra'], ['/calculator/recurring-deposit'],
    ['/calculator/simple-interest'], ['/calculator/simple-interest', ['si.simpleInterest']], ['/calculator/simple-interest', ['si.compoundInterest']],
    ['/calculator/lumpsum'], ['/calculator/swp'], ['/calculator/stp'], ['/calculator/stp', ['stp.capitalAppreciation']], ['/calculator/prag'],
    ['/calculator/cagr'], ['/calculator/capital-gains'], ['/calculator/capital-gains', ['cgt.assetProperty']], ['/calculator/lrs-tcs'], ['/calculator/lrs-tcs', ['lrs.pTour']],
    ['/calculator/ppf'], ['/calculator/ppf', ['ppf.monthly']], ['/calculator/nps'], ['/calculator/epf'], ['/calculator/gratuity'],
    ['/calculator/sukanya-samriddhi'], ['/calculator/sukanya-samriddhi', ['ssy.monthlyToggle']], ['/calculator/nsc'], ['/calculator/kvp'],
    ['/calculator/post-office-mis'], ['/calculator/senior-citizen-savings'], ['/calculator/post-office-td'], ['/calculator/break-even'],
    ['/calculator/overdraft'], ['/calculator/overdraft', ['od.typeFlexi']],
    ['/calculator/property', ['property.land'], ['property.calculateLandValue']], ['/calculator/property', ['property.flat'], ['property.calculatePropertyCost']], ['/calculator/property', ['property.villa'], ['property.calculateConstructionCost']],
    ['/calculator/mortgage-calculator'],
    ['/calculator/gst', ['gst.mode_standard']], ['/calculator/gst', ['gst.mode_reverse']], ['/calculator/gst', ['gst.mode_profit']], ['/calculator/gst', ['gst.mode_itc']], ['/calculator/gst', ['gst.mode_invoice']],
    ['/goal-planner'], ['/calculator/insurance'], ['/insurance-compare'], ['/compare'],
    ['/two-wheeler-loan'], ['/two-wheeler-loan', ['tw.vt_electric']], ['/gold-loan', [], ['goldLoan.calcBtn']], ['/gold-loan', ['goldLoan.byAmount'], ['goldLoan.calcBtn']],
    ['/calculator/credit-card-payoff'], ['/calculator/credit-card-interest'], ['/calculator/credit-card-compare'],
].filter(([r]) => !ONLY || ONLY.split(',').some((o) => r.includes(o)));

// A static server for the build-24 app (every unknown path answers with index.html, as the Android WebView does).
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain' };
function serve(dir, port) {
    const srv = http.createServer((req, res) => {
        const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        let f = path.join(dir, p);
        if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dir, 'index.html');
        res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
        fs.createReadStream(f).pipe(res);
    });
    return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok({ base: `http://127.0.0.1:${port}`, stop: () => new Promise((r) => srv.close(r)) })));
}

// Change the first number field by about 10 % (a calculation the user made: history).
const BUMP = `(async () => {
  const vis = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 1 && r.height > 1; };
  const els = [...document.querySelectorAll('main input, input')].filter((el) => vis(el) && !el.closest('[role=dialog]') && /^(text|number|tel|)$/.test(el.type) && /\\d/.test(el.value));
  const el = els[0]; if (!el) return { ok: false };
  const n = Number(String(el.value).replace(/[^\\d.]/g, ''));
  if (!(n > 0)) return { ok: false };
  const next = n >= 100 ? String(Math.round(n * 1.1)) : String(+(n + 1).toFixed(2));
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  el.focus(); set.call(el, next); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); el.blur();
  await new Promise((r) => setTimeout(r, 1600));
  return { ok: true, from: n, to: next };
})()`;

// Every save control on the screen: a save / bookmark icon, or a button named "Save ..." in this language.
const SAVE_BUTTONS = (texts) => `(() => {
  const texts = ${JSON.stringify(texts)}.map((t) => t.toLowerCase());
  const vis = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 1 && r.height > 1; };
  const all = [...document.querySelectorAll('button')].filter(vis).filter((b) => !b.disabled && !b.closest('nav'));
  const hits = all.filter((b) => b.querySelector('svg.lucide-save, svg.lucide-bookmark, svg.lucide-bookmark-plus') || texts.some((t) => (b.innerText || '').toLowerCase().trim().startsWith(t)));
  document.querySelectorAll('[data-upgrade-save]').forEach((e) => e.removeAttribute('data-upgrade-save'));
  hits.forEach((b, i) => b.setAttribute('data-upgrade-save', String(i)));
  return hits.length;
})()`;

// A sheet that asks for a name: type one and tap its save control.
const FINISH_SHEET = (texts, name) => `(async () => {
  const texts = ${JSON.stringify(texts)}.map((t) => t.toLowerCase());
  const vis = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 1 && r.height > 1; };
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  // The name field of the sheet that opened: a text field that was not on the screen before the tap
  // (an empty one, or one filled in with the suggested name).
  const inputs = [...document.querySelectorAll('input[type=text], input:not([type])')].filter(vis).filter((i) => !i.hasAttribute('data-upgrade-before') && i.inputMode !== 'decimal' && i.inputMode !== 'numeric');
  const i = inputs[0];
  if (!i) return 'none';
  if (!i.value) { i.focus(); set.call(i, ${JSON.stringify(name)}); i.dispatchEvent(new Event('input', { bubbles: true })); }
  await new Promise((r) => setTimeout(r, 200));
  const b = [...document.querySelectorAll('button')].filter(vis).filter((b) => !b.disabled && !b.hasAttribute('data-upgrade-save') && !b.hasAttribute('data-upgrade-before')).find((b) => texts.some((t) => (b.innerText || '').toLowerCase().trim().startsWith(t)) || b.querySelector('svg.lucide-check'));
  if (b) { b.click(); await new Promise((r) => setTimeout(r, 700)); return 'named'; }
  return 'named-no-button';
})()`;

const KEYS_KEPT = /^(calculator-storage|live-status-storage|fincalix_|budget-tracker-storage|scheme-storage|notification|settings-storage|goal|expense)/;

await withBrowserLock(async () => {
    const server = await serve(DIST, 4341);
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const log = [];
    try {
        const prof = await newProfile(browser, { theme: 'light', lang: LANG });
        // Build 24 asks for the v4 disclaimer; after the first load the profile keeps what the app writes.
        await prof.context.addInitScript(() => { try { localStorage.setItem('fincalix_disclaimer_accepted_v4', 'true'); sessionStorage.setItem('__audit_keep', '1'); } catch { /* about:blank */ } });
        const page = prof.page;
        for (const [route, taps = [], after = []] of PLAN) {
            const where = `${route}${taps.length ? ` [${taps.join(',')}]` : ''}`;
            try {
                await open(page, server.base, route, { lang: LANG });
                for (const k of taps) { const r = await page.evaluate(TAP(T(k))); if (!r.ok) log.push(`${where}: tap "${T(k)}" not found`); }
                const b = await page.evaluate(BUMP);
                // A calculator that works out its result only on a button (Calculate) gets that tap.
                for (const k of after) { const r = await page.evaluate(TAP(T(k))); if (!r.ok) log.push(`${where}: tap "${T(k)}" not found`); }
                // A tracker card asks for a start date before it can be saved: a date about two years back.
                const hasDate = await page.evaluate(() => [...document.querySelectorAll('button[data-date-input="empty"]')].length);
                if (hasDate) await page.evaluate(DATE('', '2024-11-05')).catch(() => null);
                await settle(page, { min: 300, max: 1500 });
                const n = await page.evaluate(SAVE_BUTTONS(SAVE_TEXTS));
                for (let i = 0; i < n; i++) {
                    if (!page.url().includes(route.split('?')[0])) break;
                    const el = await page.$(`[data-upgrade-save="${i}"]`);
                    if (!el) continue;
                    await el.scrollIntoViewIfNeeded().catch(() => {});
                    // Mark what is on the screen now, so the sheet the tap opens can be told apart.
                    await page.evaluate(() => document.querySelectorAll('input, button').forEach((e) => e.setAttribute('data-upgrade-before', '')));
                    await el.click({ timeout: 3000 }).catch(() => {});
                    await page.waitForTimeout(700);
                    const s = await page.evaluate(FINISH_SHEET(SAVE_TEXTS, `Upgrade ${route.split('/').pop()}${taps.length ? ' ' + taps[0].split('.').pop() : ''}`));
                    await page.keyboard.press('Escape').catch(() => {});
                    log.push(`${where}: save control ${i} → ${s}`);
                }
                log.push(`${where}: bumped ${b.ok ? `${b.from}→${b.to}` : 'nothing'}, ${n} save controls`);
            } catch (err) { log.push(`${where}: ERROR ${String(err.message || err).split('\n')[0]}`); }
        }
        const storage = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
        const kept = Object.fromEntries(Object.entries(storage).filter(([k]) => KEYS_KEPT.test(k) && !/^fincalix_(dev_access|analytics|notif_perm)/.test(k)));
        fs.mkdirSync(path.dirname(OUT), { recursive: true });
        fs.writeFileSync(OUT, JSON.stringify({ build: '47c0a27 (build 24)', lang: LANG, generated: new Date().toISOString().slice(0, 10), how: 'scripts/qa-upgrade/gen-fixtures.mjs', localStorage: kept }, null, 1) + '\n');
        const calc = JSON.parse(kept['calculator-storage'] || '{"state":{}}').state;
        const live = JSON.parse(kept['live-status-storage'] || '{"state":{}}').state;
        console.log(log.join('\n'));
        console.log(`\n${OUT}: ${calc.savedCalculations?.length || 0} saved, ${calc.history?.length || 0} history, ${live.savedProfiles?.length || 0} My Loans profiles, ${JSON.parse(kept.fincalix_my_loans || '[]').length} loans; keys: ${Object.keys(kept).join(', ')}`);
        await prof.context.close();
    } finally { await browser.close(); await server.stop(); }
}, 'qa-upgrade-fixtures');
