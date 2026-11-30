#!/usr/bin/env node
// QA audit: the exported documents. Saves one PDF and one Excel workbook each from the EMI calculator,
// the SIP calculator and the expense report (the production build, opened as dev mode does in a browser),
// opens every file, and checks:
//
//   figures   every figure in the file against an independent calculation (EMI, amortisation schedule,
//             SIP future value, sums of the seeded expense entries), and the PDF against the workbook
//   legends   each chart legend: the swatch next to a label has the colour of its slice, the slice sizes
//             match the values, principal / invested is blue, interest amber, market returns green
//   readable  every word of every PDF page, measured from the rendered page: contrast at least 4.5:1
//             (3:1 for large text), no text below 6.5 pt
//   workbook  sheets, headings, numbers stored as numbers, no formula cells
//
//   npm run build:web
//   node scripts/qa-exports.mjs            (about one minute)
//   --port <n> (default 4334), --keep-temp
//
// Evidence: release-evidence/ui-audit/documents/ (the six files, every PDF page as an image, the
// workbooks as printed by Microsoft Excel when it is installed, report.json and index.html).
// Needs playwright-core, an installed Google Chrome and poppler (pdftotext, pdftoppm, pdftohtml) on the
// PATH. One browser test at a time: the run holds scripts/ui-audit/lock.mjs while its browser is open.
import { chromium } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { serveDist } from './landing/serve-dist.mjs';
import { withBrowserLock } from './ui-audit/lock.mjs';
import * as lib from './ui-audit/routes-lib.mjs';
import { EXPENSES, DEMO_NOW } from '../tools/marketing/demo-data.mjs';

const XLSX = createRequire(import.meta.url)('xlsx');
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const PORT = Number(opt('--port', 4334));
const OUT = 'release-evidence/ui-audit/documents';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fincalix-docs-'));
const DPI = 220;                      // pages are measured at this resolution
const AA = 4.5, AA_LARGE = 3, MIN_PT = 6.5;
/** Income less expenses less investments in the expense report (src/locales/en.json pdfReport.netSavings). */
const CASH_LEFT = JSON.parse(fs.readFileSync('src/locales/en.json', 'utf8')).pdfReport.netSavings;

// ── Results ─────────────────────────────────────────────────────────────────
const results = [];
let current = '';
function check(label, ok, detail = '') {
    results.push({ doc: current, label, ok: !!ok, detail: String(detail) });
    console.log(`  ${ok ? '✓' : '✗'} ${label}${detail && !ok ? `  [${detail}]` : ''}`);
    return !!ok;
}
const note = (label, detail = '') => { results.push({ doc: current, label, ok: true, note: true, detail: String(detail) }); console.log(`  · ${label}${detail ? `  [${detail}]` : ''}`); };

// ── Small helpers ───────────────────────────────────────────────────────────
/** The folder of poppler's tools. Another "pdftotext" (Xpdf, shipped with Git for Windows) may come first on the PATH: it has no -bbox. */
const POPPLER = (() => {
    const r = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['pdftohtml'], { encoding: 'utf8' });
    const hit = String(r.stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0];
    if (!hit) { console.error('poppler is not installed (pdftohtml, pdftoppm, pdftotext, pdfinfo). On Windows: winget install oschwartz10612.Poppler'); process.exit(2); }
    return path.dirname(hit);
})();
function run(cmd, args) {
    const r = spawnSync(path.join(POPPLER, cmd + (process.platform === 'win32' ? '.exe' : '')), args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (r.error) throw new Error(`${cmd} could not be started (${r.error.code}) from ${POPPLER}`);
    return r.stdout || '';
}
const inr = (n) => Math.round(n).toLocaleString('en-IN');
const num = (s) => { const m = String(s).replace(/[,\s]/g, '').match(/-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : NaN; };
const hexOf = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const dist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
const decode = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).trim();

/** The app's chart colours on white paper (src/theme/colors.ts → lightColors): the exports use these. */
const PALETTE = (() => {
    const src = fs.readFileSync('src/theme/colors.ts', 'utf8');
    const light = src.slice(src.indexOf('export const lightColors'));
    const pick = (k) => (light.match(new RegExp(`${k}:\\s*'(#[0-9A-Fa-f]{6})'`)) || [])[1];
    return { principal: pick('chartPrincipal'), interest: pick('chartInterest'), returns: pick('chartReturns') };
})();

// ── Reading a PDF ───────────────────────────────────────────────────────────
/** Words with their boxes (points, origin top-left), per page. */
function pdfWords(file) {
    const xml = run('pdftotext', ['-bbox', file, '-']);
    return [...xml.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)].map((p) => ({
        width: Number(p[1]), height: Number(p[2]),
        words: [...p[3].matchAll(/<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">([\s\S]*?)<\/word>/g)].map((w) => ({ x0: Number(w[1]), y0: Number(w[2]), x1: Number(w[3]), y1: Number(w[4]), text: decode(w[5]) })),
    }));
}
/** Table rows (cells left to right) and the text colours and sizes the file declares, per page. */
function pdfRows(file) {
    const xml = run('pdftohtml', ['-xml', '-i', '-stdout', file]);
    return [...xml.matchAll(/<page number="(\d+)"[^>]*width="(\d+)"[^>]*>([\s\S]*?)<\/page>/g)].map((p) => {
        const zoom = Number(p[2]) / 595.28;
        const fonts = [...p[3].matchAll(/<fontspec id="(\d+)" size="(\d+)" family="([^"]*)" color="(#[0-9a-f]{6})"/g)].map((f) => ({ id: f[1], pt: Number(f[2]) / zoom, color: f[4] }));
        const cells = [...p[3].matchAll(/<text top="(-?\d+)" left="(-?\d+)" width="(\d+)" height="(\d+)" font="(\d+)">([\s\S]*?)<\/text>/g)].map((t) => ({ top: Number(t[1]), left: Number(t[2]), font: t[5], text: decode(t[6]) }));
        const byTop = new Map();
        // A row is the cells of one text style on one line. (Headings written outside a table are a different style;
        // poppler reports their line a little off, so they must not join the table row next to them.)
        for (const c of cells) { const k = [...byTop.keys()].find((t) => t.font === c.font && Math.abs(t.top - c.top) <= 2) ?? { top: c.top, font: c.font }; if (!byTop.has(k)) byTop.set(k, []); byTop.get(k).push(c); }
        const rows = [...byTop.entries()].sort((a, b) => a[0].top - b[0].top).map(([, cs]) => cs.sort((a, b) => a.left - b.left).map((c) => c.text));
        return { fonts, rows };
    });
}
/** Every page as a picture: a large one to measure, a small one for the evidence folder. */
async function pdfPages(file, slug, keep = true) {
    const prefix = path.join(TMP, slug);
    run('pdftoppm', ['-png', '-r', String(DPI), file, prefix]);
    const pngs = fs.readdirSync(TMP).filter((f) => f.startsWith(`${slug}-`) && f.endsWith('.png')).sort((a, b) => num(a.slice(slug.length + 1)) - num(b.slice(slug.length + 1)));
    const pages = [];
    for (let i = 0; i < pngs.length; i++) {
        const src = path.join(TMP, pngs[i]);
        const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        const shot = `${slug}-page-${i + 1}.png`;
        if (keep) await sharp(src).resize({ width: 900 }).png({ compressionLevel: 9 }).toFile(path.join(OUT, shot));
        pages.push({ data, w: info.width, h: info.height, shot });
        if (!keep) fs.rmSync(src, { force: true });
    }
    return pages;
}
const px = (img, x, y) => { const i = (Math.max(0, Math.min(img.h - 1, Math.round(y))) * img.w + Math.max(0, Math.min(img.w - 1, Math.round(x)))) * 3; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
/** The paper (or cell) colour behind a word and the colour of its ink, from the rendered page. */
function inkOf(img, w, scale) {
    const x0 = Math.floor(w.x0 * scale) - 1, x1 = Math.ceil(w.x1 * scale) + 1, y0 = Math.floor(w.y0 * scale) - 1, y1 = Math.ceil(w.y1 * scale) + 1;
    const buckets = new Map();
    const pts = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const c = px(img, x, y); pts.push(c); const k = (c[0] >> 3) << 10 | (c[1] >> 3) << 5 | (c[2] >> 3); const b = buckets.get(k) || [0, 0, 0, 0]; b[0] += c[0]; b[1] += c[1]; b[2] += c[2]; b[3]++; buckets.set(k, b); }
    let top = null;
    for (const b of buckets.values()) if (!top || b[3] > top[3]) top = b;
    const bg = [top[0] / top[3], top[1] / top[3], top[2] / top[3]];
    let far = 0;
    for (const c of pts) far = Math.max(far, dist(c, bg));
    if (far < 24) return null;   // nothing drawn here (a space, a rule)
    const ink = [0, 0, 0, 0];
    for (const c of pts) if (dist(c, bg) >= far * 0.88) { ink[0] += c[0]; ink[1] += c[1]; ink[2] += c[2]; ink[3]++; }
    return { bg, ink: [ink[0] / ink[3], ink[1] / ink[3], ink[2] / ink[3]] };
}
/**
 * Readability of every word. The ink colour measured from a thin glyph is a little paler than the
 * colour in the file, so it is snapped to the nearest text colour the file declares when one is close.
 */
function readability(pages, words, rows) {
    const groups = new Map();
    let measured = 0;
    words.forEach((pg, i) => {
        const img = pages[i];
        if (!img) return;
        const scale = img.w / pg.width;
        const declared = (rows[i] ? rows[i].fonts : []).map((f) => rgbOf(f.color));
        for (const w of pg.words) {
            if (!/[A-Za-z0-9]/.test(w.text)) continue;
            const m = inkOf(img, w, scale);
            if (!m) continue;
            measured++;
            let ink = m.ink;
            const near = declared.map((c) => [dist(c, m.ink), c]).sort((a, b) => a[0] - b[0])[0];
            if (near && near[0] <= 72 && ratio(near[1], m.bg) >= ratio(m.ink, m.bg)) ink = near[1];
            const r = ratio(ink, m.bg);
            const large = w.y1 - w.y0 >= 20;
            const key = `${hexOf(ink)} on ${hexOf(m.bg.map((v) => Math.round(v / 4) * 4))}`;
            const g = groups.get(key) || { key, ratio: r, large, count: 0, sample: [], page: i + 1 };
            g.ratio = Math.min(g.ratio, r); g.large = g.large && large; g.count++;
            if (g.sample.length < 5 && !g.sample.includes(w.text)) g.sample.push(w.text);
            groups.set(key, g);
        }
    });
    const all = [...groups.values()].sort((a, b) => a.ratio - b.ratio);
    const low = all.filter((g) => g.ratio < (g.large ? AA_LARGE : AA) - 0.02);
    const sizes = rows.flatMap((r) => r.fonts.map((f) => f.pt));
    return { measured, all, low, minPt: sizes.length ? Math.min(...sizes) : 0 };
}
function checkReadable(name, pages, words, rows) {
    const r = readability(pages, words, rows);
    check(`${name}: every word passes contrast (${r.measured} words on ${pages.length} page${pages.length === 1 ? '' : 's'}, lowest ${r.all.length ? r.all[0].ratio.toFixed(2) : '-'}:1)`, r.low.length === 0 && r.measured > 0, r.low.slice(0, 6).map((g) => `${g.key} = ${g.ratio.toFixed(2)}:1, ${g.count} words such as "${g.sample.slice(0, 3).join(' ')}" (page ${g.page})`).join(' | '));
    check(`${name}: no text smaller than ${MIN_PT} pt (smallest ${r.minPt.toFixed(1)} pt)`, r.minPt >= MIN_PT - 0.05, `${r.minPt.toFixed(2)} pt`);
    return r;
}
/** A legend row on a page: the swatch left of its label and the value right of it. */
function legendRow(pg, img, labelWords, below) {
    const scale = img.w / pg.width;
    for (let i = 0; i < pg.words.length; i++) {
        if (pg.words[i].y0 < below) continue;   // the same words also stand in the tables above the chart
        if (!labelWords.every((t, k) => pg.words[i + k] && pg.words[i + k].text === t && Math.abs(pg.words[i + k].y0 - pg.words[i].y0) < 2)) continue;
        const first = pg.words[i];
        const last = pg.words[i + labelWords.length - 1];
        const midY = (first.y0 + first.y1) / 2;
        // The swatch is the 7 mm cell left of the label cell (1.5 mm padding): its middle is 5 mm left of the text.
        const sw = [0, 0, 0];
        let n = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const c = px(img, (first.x0 - 14.2) * scale + dx, midY * scale + dy); sw[0] += c[0]; sw[1] += c[1]; sw[2] += c[2]; n++; }
        const value = pg.words.filter((w) => Math.abs(w.y0 - first.y0) < 2 && w.x0 > last.x1 + 20).map((w) => w.text).join(' ');
        return { swatch: sw.map((v) => v / n), value, y0: first.y0 };
    }
    return null;
}
/** How much of a band of the page each colour covers (the slices of the chart above the legend). */
function sliceShare(pg, img, yFrom, yTo, hexes) {
    const scale = img.w / pg.width;
    const want = hexes.map(rgbOf);
    const counts = want.map(() => 0);
    for (let y = Math.round(yFrom * scale); y < Math.round(yTo * scale); y++) for (let x = 0; x < img.w; x++) { const c = px(img, x, y); const k = want.findIndex((t) => dist(t, c) <= 10); if (k >= 0) counts[k]++; }
    const total = counts.reduce((a, b) => a + b, 0) || 1;
    return counts.map((v) => v / total);
}
function checkLegend(name, words, pages, items) {
    const pi = words.findIndex((pg) => pg.words.some((w) => w.text === 'Visual'));
    if (!check(`${name}: the chart and its legend are in the file`, pi >= 0)) return;
    const pg = words[pi];
    const img = pages[pi];
    const title = pg.words.find((w) => w.text === 'Visual');
    const found = items.map((it) => ({ ...it, row: legendRow(pg, img, it.label.split(' '), title.y1) }));
    for (const it of found) {
        if (!check(`${name}: legend row "${it.label}" is there`, !!it.row)) continue;
        check(`${name}: "${it.label}" has the ${it.colourName} swatch ${it.hex}`, dist(it.row.swatch, rgbOf(it.hex)) <= 8, `swatch is ${hexOf(it.row.swatch)}`);
        check(`${name}: "${it.label}" shows ${inr(it.value)}`, it.row.value === inr(it.value), `shows "${it.row.value}"`);
    }
    if (found.every((it) => it.row)) {
        const share = sliceShare(pg, img, title.y1, Math.min(...found.map((it) => it.row.y0)) - 2, found.map((it) => it.hex));
        const total = found.reduce((a, it) => a + it.value, 0);
        found.forEach((it, k) => check(`${name}: the ${it.colourName} slice is ${(100 * it.value / total).toFixed(1)}% of the chart, as "${it.label}" is of the total`, Math.abs(share[k] - it.value / total) <= 0.012, `the slice covers ${(100 * share[k]).toFixed(1)}%`));
        note(`${name}: printed in black and white the two slices are close in grey (${ratio(rgbOf(found[0].hex), rgbOf(found[1].hex)).toFixed(2)}:1); the legend gives each value in figures`);
    }
}
const twoCol = (rows) => { const m = new Map(); for (const pg of rows) for (const r of pg.rows) if (r.length === 2 && !m.has(r[0])) m.set(r[0], r[1]); return m; };

// ── Reading a workbook ──────────────────────────────────────────────────────
function readBook(file) {
    const wb = XLSX.read(fs.readFileSync(file), { type: 'buffer' });
    const sheets = wb.SheetNames.map((name) => {
        const ws = wb.Sheets[name];
        const cells = Object.keys(ws).filter((k) => k[0] !== '!');
        return { name, rows: XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '' }), formulas: cells.filter((k) => ws[k].f).length, widths: (ws['!cols'] || []).map((c) => c && c.wch) };
    });
    return { sheets, sheet: (n) => sheets.find((s) => s.name === n) };
}
/** Print the workbook from Microsoft Excel (when installed) and keep its first pages as pictures. */
async function excelPages(file, slug) {
    if (process.platform !== 'win32') return { shots: [], by: '' };
    const pdf = path.join(TMP, `${slug}.pdf`);
    const ps = [
        '$ErrorActionPreference = "Stop"',
        '$xl = New-Object -ComObject Excel.Application',
        '$xl.Visible = $false; $xl.DisplayAlerts = $false',
        '$procId = 0; try { Add-Type -Namespace W -Name U -MemberDefinition \'[DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(System.IntPtr h, out int p);\'; [void][W.U]::GetWindowThreadProcessId([System.IntPtr]$xl.Hwnd, [ref]$procId) } catch {}',
        'try {',
        `  $wb = $xl.Workbooks.Open('${path.resolve(file).replace(/'/g, "''")}', 0, $true)`,
        '  foreach ($ws in $wb.Worksheets) { $ws.PageSetup.Zoom = $false; $ws.PageSetup.FitToPagesWide = 1; $ws.PageSetup.FitToPagesTall = $false; $ws.PageSetup.PrintHeadings = $true; $ws.PageSetup.PrintGridlines = $true; $ws.PageSetup.CenterHeader = "&A" }',
        `  $wb.ExportAsFixedFormat(0, '${pdf.replace(/'/g, "''")}')`,
        '  Write-Output ("EXCEL " + $xl.Version + " sheets " + $wb.Worksheets.Count)',
        '  $wb.Close($false)',
        '} finally { $xl.Quit(); if ($procId) { Start-Sleep -Milliseconds 400; Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue } }',
    ].join('\n');
    const script = path.join(TMP, `${slug}.ps1`);
    fs.writeFileSync(script, ps);
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8', timeout: 90000 });
    if (!fs.existsSync(pdf)) return { shots: [], by: '', why: (r.stderr || r.stdout || 'Microsoft Excel is not installed').split('\n')[0].trim() };
    const total = (run('pdfinfo', [pdf]).match(/Pages:\s+(\d+)/) || [])[1] || '?';
    const prefix = path.join(TMP, `${slug}-xl`);
    run('pdftoppm', ['-png', '-r', '80', '-f', '1', '-l', '3', pdf, prefix]);
    const shots = [];
    for (const f of fs.readdirSync(TMP).filter((x) => x.startsWith(`${slug}-xl-`) && x.endsWith('.png')).sort()) {
        const shot = `${slug}-excel-page-${shots.length + 1}.png`;
        await sharp(path.join(TMP, f)).resize({ width: 900 }).png({ compressionLevel: 9 }).toFile(path.join(OUT, shot));
        shots.push(shot);
    }
    return { shots, by: `Microsoft Excel ${(r.stdout.match(/EXCEL ([\d.]+)/) || [])[1] || ''}`.trim(), total };
}

// ── Saving the files from the app ───────────────────────────────────────────
async function capture(browser, base) {
    const storage = lib.buildStorage({ seeded: true, dark: false, expenses: EXPENSES });
    const context = await browser.newContext({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block', acceptDownloads: true });
    await context.route((u) => !u.href.startsWith(base), (route) => route.abort().catch(() => {}));
    // The app's clock is fixed at DEMO_NOW (16 Nov 2026), the month of the seeded expense entries, as in every other
    // browser audit (scripts/ui-audit/browser.mjs); otherwise the monthly report is empty from the first of the next month.
    await context.addInitScript((nowIso) => {
        const Real = Date;
        const offset = new Real(nowIso).getTime() - Real.now();
        const now = () => Real.now() + offset;
        window.Date = new Proxy(Real, { construct: (t, a) => (a.length ? new t(...a) : new t(now())), apply: (t) => new t(now()).toString(), get: (t, p) => (p === 'now' ? now : Reflect.get(t, p)) });
    }, DEMO_NOW);
    await context.addInitScript((seed) => { try { if (!localStorage.getItem('__qa_seeded')) { for (const k of Object.keys(seed)) localStorage.setItem(k, seed[k]); localStorage.setItem('__qa_seeded', '1'); } } catch (e) { /* no storage */ } }, storage);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e).split('\n')[0]));
    const open = async (addr) => {
        await page.goto(base + addr, { waitUntil: 'load' });
        await page.waitForFunction(() => { const t = String(document.body ? document.body.innerText : '').trim(); return t.length > 40 && t !== 'Loading...'; }, null, { timeout: 15000 });
        await page.waitForTimeout(500);
    };
    const save = async (name, click) => {
        const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 25000 }), click()]);
        const file = path.join(OUT, dl.suggestedFilename());
        await dl.saveAs(file);
        console.log(`  saved ${name}: ${path.basename(file)} (${(fs.statSync(file).size / 1024).toFixed(1)} KB)`);
        await page.waitForTimeout(400);
        return file;
    };
    const files = {};
    const screens = {};
    const shot = async (slug) => { const f = `${slug}-screen.png`; await page.screenshot({ path: path.join(OUT, f), fullPage: true }).catch(() => {}); return f; };

    await open('/calculator/loan-emi');
    screens.emi = { text: await page.evaluate(() => document.body.innerText), shot: await shot('emi') };
    files.emiPdf = await save('EMI PDF', () => page.locator('button', { hasText: /^\s*Export PDF\s*$/ }).first().click());
    files.emiXlsx = await save('EMI Excel', () => page.locator('button', { hasText: /^\s*Export Excel\s*$/ }).first().click());

    await open('/calculator/sip');
    screens.sip = { text: await page.evaluate(() => document.body.innerText), shot: await shot('sip') };
    files.sipPdf = await save('SIP PDF', () => page.locator('button', { hasText: /^\s*PDF\s*$/ }).first().click());
    files.sipXlsx = await save('SIP Excel', () => page.locator('button', { hasText: /^\s*Excel\s*$/ }).first().click());

    await open('/expenses?tab=reports');
    const overview = await page.evaluate(() => document.body.innerText);
    await page.locator('button', { hasText: lib.tr('expenses.downloadReports') }).first().click();
    await page.waitForTimeout(700);
    screens.expense = { text: `${overview}\n${await page.evaluate(() => document.body.innerText)}`, shot: await shot('expense') };
    const monthly = lib.tr('expenses.monthlyReport');
    files.expensePdf = await save('expense report PDF (monthly)', () => page.evaluate((title) => {
        const span = Array.from(document.querySelectorAll('span')).find((s) => s.textContent.trim() === title);
        let card = span;
        while (card && !(card.querySelectorAll('button').length >= 3)) card = card.parentElement;
        const buttons = Array.from(card.querySelectorAll('button'));
        buttons[buttons.length - 1].click();
    }, monthly));
    const range = await page.evaluate(() => Array.from(document.querySelectorAll('[data-date-input]')).map((e) => e.getAttribute('data-date-input')));
    files.expenseXlsx = await save('expense report Excel', () => page.locator('button[title="Download Excel"]').first().click());
    await context.close();
    return { files, screens, errors, range };
}

// ── The three pairs ─────────────────────────────────────────────────────────
async function emiPair(cap) {
    current = 'EMI calculator';
    console.log('\nEMI calculator: PDF');
    const words = pdfWords(cap.files.emiPdf);
    const rows = pdfRows(cap.files.emiPdf);
    const pages = await pdfPages(cap.files.emiPdf, 'emi-pdf');
    const kv = twoCol(rows);
    const P = num(kv.get('Loan Amount'));
    const rate = num(kv.get('Annual Interest Rate'));
    const n = num((String(kv.get('Loan Tenure')).match(/\((\d+) months\)/) || [])[1]);
    check('EMI PDF: the inputs are in the file (loan amount, rate, tenure)', P > 0 && rate > 0 && n > 0, `${kv.get('Loan Amount')} | ${kv.get('Annual Interest Rate')} | ${kv.get('Loan Tenure')}`);
    // Independent calculation: reducing balance with monthly rests. The EMI is rounded to the nearest rupee (owner, 30 Nov 2026),
    // and the last instalment clears what is left; the totals are what is actually paid.
    const r = rate / 1200;
    const ex = P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1), e0 = Math.round(ex), emi = e0 <= P * r ? Math.ceil(ex) : e0;
    const plan = [];
    for (let k = 0, left = P; k < n && left > 0.005; k++) { const interest = left * r; const pay = k === n - 1 ? left + interest : Math.min(emi, left + interest); left -= pay - interest; plan.push({ pay, interest, principal: pay - interest, left: Math.max(0, left) }); }
    const totalPay = plan.reduce((a, x) => a + x.pay, 0);
    const want = { 'Monthly EMI': emi, 'Total Interest': totalPay - P, 'Total Payment': totalPay };
    for (const [k, v] of Object.entries(want)) check(`EMI PDF: ${k} is INR ${inr(v)} for ${inr(P)} at ${rate}% over ${n} months${k === 'Monthly EMI' ? ' (rounded to the nearest rupee)' : ''}`, Math.abs(num(kv.get(k)) - Math.round(v)) <= 1, `the file says ${kv.get(k)}`);
    check('EMI PDF: the figures are the ones on the screen', cap.screens.emi.text.replace(/\s/g, '').includes(inr(emi)), `the screen does not show ${inr(emi)}`);
    // The schedule: every month, recomputed.
    const sched = rows.flatMap((pg) => pg.rows).filter((x) => x.length === 5 && /^\d+ - [A-Z][a-z]{2} \d{4}$/.test(x[0]));
    check(`EMI PDF: the schedule has one row per month (${n})`, sched.length === n, `${sched.length} rows`);
    let worst = 0, sumInt = 0, sumPri = 0, labelsOk = true;
    const start = new Date(DEMO_NOW); // the app's clock in the capture
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    sched.forEach((row, i) => {
        const m = plan[i] || { pay: 0, principal: 0, interest: 0, left: 0 };
        worst = Math.max(worst, Math.abs(num(row[1]) - m.pay), Math.abs(num(row[2]) - m.principal), Math.abs(num(row[3]) - m.interest), Math.abs(num(row[4]) - m.left));
        sumInt += num(row[3]); sumPri += num(row[2]);
        const d = new Date(start.getFullYear(), start.getMonth() + i + 1, 1);
        if (row[0] !== `${i + 1} - ${MONTHS[d.getMonth()]} ${d.getFullYear()}`) labelsOk = false;
    });
    check('EMI PDF: every schedule row (EMI, principal, interest, balance) matches the recomputed loan to the rupee', sched.length > 0 && worst <= 1.01, `largest difference ${worst.toFixed(2)}`);
    check(`EMI PDF: the principal column adds up to the loan (${inr(sumPri)}) and the interest column to the total interest (${inr(sumInt)})`, Math.abs(sumPri - P) <= n / 2 && Math.abs(sumInt - (totalPay - P)) <= n / 2, `loan ${inr(P)}, total interest ${inr(totalPay - P)}`);
    check('EMI PDF: the last balance is 0', sched.length > 0 && num(sched[sched.length - 1][4]) === 0, sched.length ? sched[sched.length - 1][4] : '');
    check('EMI PDF: the months are named in order, starting next month', labelsOk, sched.length ? `${sched[0][0]} … ${sched[sched.length - 1][0]}` : '');
    checkLegend('EMI PDF', words, pages, [
        { label: 'Principal Amount', value: P, hex: PALETTE.principal, colourName: 'blue (principal)' },
        { label: 'Total Interest', value: totalPay - P, hex: PALETTE.interest, colourName: 'amber (interest)' },
    ]);
    const read = checkReadable('EMI PDF', pages, words, rows);

    console.log('EMI calculator: Excel');
    const book = readBook(cap.files.emiXlsx);
    const sum = book.sheet('Summary');
    const proj = book.sheet('Projections');
    check('EMI Excel: sheets Summary and Projections are there', !!sum && !!proj, book.sheets.map((s) => s.name).join(', '));
    if (sum && proj) {
        const skv = new Map(sum.rows.filter((x) => x.length >= 2 && x[1] !== '').map((x) => [String(x[0]), String(x[1])]));
        for (const k of ['Loan Amount', 'Annual Interest Rate', 'Loan Tenure', 'Monthly EMI', 'Total Interest', 'Total Payment']) check(`EMI Excel: ${k} is the same as in the PDF (${skv.get(k)})`, skv.has(k) && skv.get(k).replace(/₹\s*/g, 'INR ') === kv.get(k), `Excel "${skv.get(k)}", PDF "${kv.get(k)}"`);
        // The schedule rows (by their month label); under them, the EMI rounding note (owner, 30 Nov 2026).
        const body = proj.rows.slice(1).filter((x) => /^\d+ - [A-Z][a-z]{2} \d{4}$/.test(String(x[0])));
        check('EMI Excel: the schedule notes that the lender may round the EMI differently', proj.rows.some((x) => String(x[0]) === 'Your lender may round the EMI slightly differently.'));
        check(`EMI Excel: the schedule has the same ${n} rows as the PDF`, body.length === sched.length && body.every((x, i) => x.every((c, j) => String(c) === sched[i][j])), `${body.length} rows`);
        check('EMI Excel: the amounts are numbers, so they can be summed', body.every((x) => x.slice(1).every((c) => typeof c === 'number')), 'text cells in the amount columns');
        check(`EMI Excel: headings name the columns (${proj.rows[0].join(', ')})`, proj.rows[0].length === 5 && proj.rows[0].every((h) => String(h).length > 2));
    }
    check('EMI Excel: no formula cells (plain values, nothing to run)', book.sheets.every((s) => s.formulas === 0));
    note('EMI Excel: a plain workbook, no cell colours and no chart, so there is no legend to check', book.sheets.map((s) => `${s.name}: ${s.rows.length} rows`).join(', '));
    const xl = await excelPages(cap.files.emiXlsx, 'emi-xlsx');
    if (xl.shots.length) note(`EMI Excel: opened in ${xl.by} and printed (${xl.total} pages, first ${xl.shots.length} kept)`); else note('EMI Excel: not opened in Microsoft Excel on this computer', xl.why || '');
    return { title: 'EMI calculator', pdf: cap.files.emiPdf, xlsx: cap.files.emiXlsx, pages: pages.map((p) => p.shot), excel: xl.shots, screen: cap.screens.emi.shot, readability: read };
}

async function sipPair(cap) {
    current = 'SIP calculator';
    console.log('\nSIP calculator: PDF');
    const words = pdfWords(cap.files.sipPdf);
    const rows = pdfRows(cap.files.sipPdf);
    const pages = await pdfPages(cap.files.sipPdf, 'sip-pdf');
    const kv = twoCol(rows);
    const P = num(kv.get('Monthly SIP Amount'));
    const rate = num(kv.get('Expected Return Rate'));
    const years = num(kv.get('Investment Period'));
    check('SIP PDF: the inputs are in the file (monthly amount, return, period)', P > 0 && rate > 0 && years > 0, `${kv.get('Monthly SIP Amount')} | ${kv.get('Expected Return Rate')} | ${kv.get('Investment Period')}`);
    // Independent calculation: a payment at the start of every month, monthly compounding.
    const i = rate / 1200;
    const fv = (m) => P * ((Math.pow(1 + i, m) - 1) / i) * (1 + i);
    const invested = P * 12 * years;
    const total = fv(12 * years);
    const want = { 'Total Invested': invested, 'Estimated Returns': total - invested, 'Total Value': total };
    for (const [k, v] of Object.entries(want)) check(`SIP PDF: ${k} is INR ${inr(v)} for ${inr(P)} a month at ${rate}% over ${years} years`, Math.abs(num(kv.get(k)) - Math.round(v)) <= 1, `the file says ${kv.get(k)}`);
    check('SIP PDF: the figures are the ones on the screen', cap.screens.sip.text.replace(/\s/g, '').includes(inr(total)), `the screen does not show ${inr(total)}`);
    const sched = rows.flatMap((pg) => pg.rows).filter((x) => x.length === 4 && /^Year \d+$/.test(x[0]));
    check(`SIP PDF: the yearly table has one row per year (${years})`, sched.length === years, `${sched.length} rows`);
    let worst = 0;
    sched.forEach((row, k) => { const y = k + 1; worst = Math.max(worst, Math.abs(num(row[1]) - P * 12 * y), Math.abs(num(row[3]) - fv(12 * y)), Math.abs(num(row[2]) - (fv(12 * y) - P * 12 * y))); });
    check('SIP PDF: every year (invested, returns, total value) matches the recomputed plan to the rupee', sched.length > 0 && worst <= 1.01, `largest difference ${worst.toFixed(2)}`);
    checkLegend('SIP PDF', words, pages, [
        { label: 'Amount Invested', value: invested, hex: PALETTE.principal, colourName: 'blue (invested)' },
        { label: 'Est. Returns', value: total - invested, hex: PALETTE.returns, colourName: 'green (market returns)' },
    ]);
    const read = checkReadable('SIP PDF', pages, words, rows);

    console.log('SIP calculator: Excel');
    const book = readBook(cap.files.sipXlsx);
    const sum = book.sheet('Summary');
    const proj = book.sheet('Projections');
    check('SIP Excel: sheets Summary and Projections are there', !!sum && !!proj, book.sheets.map((s) => s.name).join(', '));
    if (sum && proj) {
        const skv = new Map(sum.rows.filter((x) => x.length >= 2 && x[1] !== '').map((x) => [String(x[0]), String(x[1])]));
        for (const k of ['Monthly SIP Amount', 'Expected Return Rate', 'Investment Period', 'Total Invested', 'Estimated Returns', 'Total Value']) check(`SIP Excel: ${k} is the same as in the PDF (${skv.get(k)})`, skv.has(k) && skv.get(k).replace(/₹\s*/g, 'INR ') === kv.get(k), `Excel "${skv.get(k)}", PDF "${kv.get(k)}"`);
        const body = proj.rows.slice(1).filter((x) => /^(Year )?\d+$/.test(String(x[0])));
        check(`SIP Excel: the yearly table has the same ${years} rows as the PDF`, body.length === sched.length && body.every((x, k) => x.slice(0, 4).every((c, j) => num(c) === num(sched[k][j]))), `${body.length} rows`);
        const numeric = body.every((x) => x.slice(1, 4).every((c) => typeof c === 'number'));
        if (numeric) check('SIP Excel: the amounts are numbers, so they can be summed', true); else note('SIP Excel: the amounts are text with the rupee sign (readable, but Excel cannot sum them)', String(body[0] && body[0][1]));
        check(`SIP Excel: headings name the columns (${proj.rows[0].join(', ')})`, proj.rows[0].length >= 4 && proj.rows[0].every((h) => String(h).length > 2));
    }
    check('SIP Excel: no formula cells (plain values, nothing to run)', book.sheets.every((s) => s.formulas === 0));
    note('SIP Excel: a plain workbook, no cell colours and no chart, so there is no legend to check', book.sheets.map((s) => `${s.name}: ${s.rows.length} rows`).join(', '));
    const xl = await excelPages(cap.files.sipXlsx, 'sip-xlsx');
    if (xl.shots.length) note(`SIP Excel: opened in ${xl.by} and printed (${xl.total} pages, first ${xl.shots.length} kept)`); else note('SIP Excel: not opened in Microsoft Excel on this computer', xl.why || '');
    return { title: 'SIP calculator', pdf: cap.files.sipPdf, xlsx: cap.files.sipXlsx, pages: pages.map((p) => p.shot), excel: xl.shots, screen: cap.screens.sip.shot, readability: read };
}

/** The words of a page as lines, top to bottom. */
function linesOf(pg, fromY = 0) {
    const lines = [];
    for (const w of pg.words.filter((x) => x.y0 >= fromY).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) {
        const line = lines.find((l) => Math.abs(l.y0 - w.y0) < 3);
        if (line) line.words.push(w); else lines.push({ y0: w.y0, words: [w] });
    }
    for (const l of lines) l.words.sort((a, b) => a.x0 - b.x0);
    return lines;
}
/** The colour of the mark (dot or square) just left of a word. */
function markLeftOf(pg, img, w) {
    const scale = img.w / pg.width;
    const y = ((w.y0 + w.y1) / 2) * scale;
    const run = [];
    for (let x = Math.round((w.x0 - 3) * scale); x > Math.round((w.x0 - 30) * scale); x--) { const c = px(img, x, y); if (dist(c, [255, 255, 255]) > 30) run.push(c); else if (run.length) break; }
    if (run.length < 3) return null;
    const mid = run.slice(Math.floor(run.length / 3), Math.ceil(run.length * 2 / 3));
    return [0, 1, 2].map((k) => mid.reduce((a, c) => a + c[k], 0) / mid.length);
}

async function expensePair(cap) {
    current = 'Expense report';
    console.log('\nExpense report: PDF (monthly)');
    const words = pdfWords(cap.files.expensePdf);
    const rows = pdfRows(cap.files.expensePdf);
    const pages = await pdfPages(cap.files.expensePdf, 'expense-pdf');
    // Independent figures: plain sums of the seeded entries of the month.
    const month = EXPENSES.month;
    const mine = EXPENSES.entries.filter((e) => !e.isDeleted && e.date.startsWith(month));
    const sumOf = (type) => mine.filter((e) => e.type === type).reduce((a, e) => a + e.amount, 0);
    const income = sumOf('income'), spent = sumOf('expense'), invested = sumOf('investment');
    const net = income - spent - invested;
    const three = new Map();
    for (const pg of rows) for (const r of pg.rows) if (r.length === 3 && !three.has(r[0])) three.set(r[0], r);
    const cell = (k, i = 1) => (three.get(k) || [])[i];
    check(`expense PDF: Total Income is Rs. ${inr(income)} (sum of the month's income entries)`, num(cell('Total Income')) === income, `the file says ${cell('Total Income')}`);
    check(`expense PDF: Logged Expenses is Rs. ${inr(spent)} (sum of the month's expense entries)`, num(cell('Logged Expenses')) === spent, `the file says ${cell('Logged Expenses')}`);
    check(`expense PDF: Investments is Rs. ${inr(invested)}`, num(cell('Investments')) === invested, `the file says ${cell('Investments')}`);
    check(`expense PDF: ${CASH_LEFT} is Rs. ${inr(net)} (income less expenses less investments)`, num(cell(CASH_LEFT)) === net, `the file says ${cell(CASH_LEFT)}`);
    // Wherever the figure appears in a table, Investments is the line right above it (owner, 28 Nov 2026).
    const above = [];
    for (const pg of rows) pg.rows.forEach((r, i) => { if (r[0] === CASH_LEFT) above.push(i > 0 ? pg.rows[i - 1][0] : '(none)'); });
    check(`expense PDF: every table line "${CASH_LEFT}" has Investments right above it (${above.length} tables)`, above.length >= 3 && above.every((a) => a === 'Investments'), `lines above: ${above.join(', ')}`);
    const oldWords = rows.flatMap((pg) => pg.rows.flat()).filter((c) => /^Net( Sav| Saved|$)/i.test(c) || /Net savings/i.test(c));
    check('expense PDF: the old wording (Net, Net Saved, Net Savings) is gone', oldWords.length === 0, oldWords.slice(0, 5).join(' | '));
    check(`expense PDF: Savings Rate is ${(100 * (net + invested) / income).toFixed(1)}% (savings and investments over income)`, Math.abs(num(cell('Savings Rate')) - 100 * (net + invested) / income) < 0.06, `the file says ${cell('Savings Rate')}`);
    check(`expense PDF: the entry counts are right (${mine.filter((e) => e.type === 'income').length} income, ${mine.filter((e) => e.type === 'expense').length} expenses)`, num(cell('Total Income', 2)) === mine.filter((e) => e.type === 'income').length && num(cell('Logged Expenses', 2)) === mine.filter((e) => e.type === 'expense').length, `${cell('Total Income', 2)} | ${cell('Logged Expenses', 2)}`);
    const p1 = words[0];
    const img1 = pages[0];
    const firstPage = p1.words.map((w) => w.text).join(' ');
    check('expense PDF: the four boxes on page 1 show the same figures', [income, spent, invested, net].every((v) => firstPage.includes(inr(v))), firstPage.slice(0, 200));
    const at = (t) => firstPage.indexOf(t);
    check('expense PDF: on page 1 the TOTAL INVESTED box comes right before CASH LEFT AFTER INVESTMENTS', at('TOTAL INVESTED') >= 0 && at('CASH LEFT AFTER') > at('TOTAL INVESTED') && !/NET SAVINGS/.test(firstPage), firstPage.slice(0, 240));
    check('expense PDF: the figures are the ones on the screen', [income, spent].every((v) => cap.screens.expense.text.replace(/\s/g, '').includes(inr(v)) || cap.screens.expense.text.includes(`${(v / 1000).toFixed(1)}K`) || cap.screens.expense.text.includes(`${(v / 100000).toFixed(1)}L`)), 'income and expenses of the month are not on the Reports screen');
    // Colour meaning: income green, expenses red (the same as on the screen).
    const scale1 = img1.w / p1.width;
    const boxInk = (v) => { const w = p1.words.find((x) => x.text === inr(v) && x.y1 - x.y0 > 10); return w ? (inkOf(img1, w, scale1) || {}).ink : null; };
    const inkIncome = boxInk(income), inkSpent = boxInk(spent);
    check(`expense PDF: income is written in green (${inkIncome ? hexOf(inkIncome) : 'not found'}) and expenses in red (${inkSpent ? hexOf(inkSpent) : 'not found'})`, !!inkIncome && !!inkSpent && inkIncome[1] > inkIncome[0] + 30 && inkSpent[0] > inkSpent[1] + 30);

    // The category chart: every legend row against the entries, its dot against its slice.
    const title = p1.words.find((w, i) => w.text === 'Where' && p1.words[i + 1] && p1.words[i + 1].text === 'Your');
    const byCat = new Map();
    console.log('Expense report: Excel');
    const book = readBook(cap.files.expenseXlsx);
    const sheet = book.sheets[0];
    const [, from, to] = path.basename(cap.files.expenseXlsx).match(/_(\d{4}-\d{2}-\d{2})_to_(\d{4}-\d{2}-\d{2})/) || [];
    const inRange = EXPENSES.entries.filter((e) => !e.isDeleted && e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date));
    const body = sheet.rows.slice(1);
    for (const r of body) if (String(r[0]).startsWith(month) && r[1] === 'Expense') byCat.set(r[2], (byCat.get(r[2]) || 0) + Math.abs(r[5]));
    if (check('expense PDF: the category chart and its legend are on page 1', !!title)) {
        const legend = linesOf(p1, title.y1).map((l) => { const t = l.words.map((w) => w.text).join(' '); const m = t.match(/^(.*?)\s*Rs\. ([\d,]+) \(([\d.]+)%\)$/); return m ? { label: m[1], amount: num(m[2]), pct: Number(m[3]), first: l.words[0] } : null; }).filter(Boolean);
        check(`expense PDF: the legend lists the categories with amount and share (${legend.length} rows)`, legend.length >= 3, legend.map((l) => l.label).join(', '));
        const named = legend.filter((l) => byCat.has(l.label));
        const others = legend.find((l) => !byCat.has(l.label));
        check(`expense PDF: every category amount in the legend is the sum of that category's entries (${named.length} categories)`, named.length >= legend.length - 1 && named.every((l) => l.amount === byCat.get(l.label)), named.filter((l) => l.amount !== byCat.get(l.label)).map((l) => `${l.label}: file ${l.amount}, entries ${byCat.get(l.label)}`).join('; '));
        if (others) check(`expense PDF: "${others.label}" is the rest (Rs. ${inr(spent - named.reduce((a, l) => a + l.amount, 0))})`, others.amount === spent - named.reduce((a, l) => a + l.amount, 0), `the file says ${others.amount}`);
        check('expense PDF: every share in the legend is its amount over the total, and the shares add up to 100%', legend.every((l) => Math.abs(l.pct - 100 * l.amount / spent) < 0.06) && Math.abs(legend.reduce((a, l) => a + l.amount, 0) - spent) < 1, legend.map((l) => `${l.label} ${l.pct}%`).join(', '));
        check('expense PDF: the legend is sorted from the largest category down', named.every((l, i) => i === 0 || named[i - 1].amount >= l.amount));
        const dots = legend.map((l) => ({ ...l, dot: markLeftOf(p1, img1, l.first) }));
        check('expense PDF: every legend row has its own colour dot', dots.every((d) => d.dot) && new Set(dots.map((d) => (d.dot ? hexOf(d.dot.map((v) => Math.round(v / 8) * 8)) : ''))).size === dots.length, dots.map((d) => `${d.label} ${d.dot ? hexOf(d.dot) : 'none'}`).join(', '));
        if (dots.every((d) => d.dot)) {
            // The chart is left of the legend: how much of it each legend colour covers.
            const left = Math.min(...legend.map((l) => l.first.x0)) - 32;
            const counts = dots.map(() => 0);
            for (let y = Math.round(title.y1 * scale1); y < Math.round((p1.height - 60) * scale1); y++) for (let x = 0; x < Math.round(left * scale1); x++) { const c = px(img1, x, y); const k = dots.findIndex((d) => dist(d.dot, c) <= 10); if (k >= 0) counts[k]++; }
            const total = counts.reduce((a, b) => a + b, 0) || 1;
            const off = dots.map((d, k) => ({ label: d.label, want: d.pct, got: 100 * counts[k] / total })).filter((x) => Math.abs(x.want - x.got) > 1.5);
            check('expense PDF: each slice of the chart has the colour of its legend dot and the size of its share', off.length === 0, off.map((x) => `${x.label}: legend ${x.want}%, slice ${x.got.toFixed(1)}%`).join('; '));
        }
    }
    const read = checkReadable('expense PDF', pages, words, rows);

    check(`expense Excel: one row per entry from ${from} to ${to} (${inRange.length})`, body.length === inRange.length, `${body.length} rows`);
    const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const wrong = body.map((r, i) => { const e = inRange.find((x) => x.date === r[0] && x.description === r[3] && x.amount === Math.abs(r[5])); return !e ? `row ${i + 2} is not an entry` : r[1] !== cap1(e.type) ? `row ${i + 2}: type ${r[1]}` : (e.type === 'income' ? r[5] !== e.amount : r[5] !== -e.amount) ? `row ${i + 2} (${e.type}): amount ${r[5]}` : ''; }).filter(Boolean);
    check('expense Excel: every row is an entry with its date, type and amount; money going out (expenses and investments) is negative', wrong.length === 0, wrong.slice(0, 4).join('; '));
    const monthSum = body.filter((r) => String(r[0]).startsWith(month)).reduce((a, r) => a + r[5], 0);
    check(`expense Excel: the amount column of ${month} adds up to "${CASH_LEFT}" of the PDF (Rs. ${inr(net)})`, monthSum === net, `the column adds up to ${inr(monthSum)}`);
    // The Summary sheet: the PDF's lines for the same period, with the signs of the Results sheet.
    const summ = book.sheet('Summary');
    if (check('expense Excel: a Summary sheet is there', !!summ, book.sheets.map((x) => x.name).join(', '))) {
        const lines = summ.rows.filter((r) => r.length >= 2 && typeof r[1] === 'number');
        const sumType = (t) => inRange.filter((e) => e.type === t).reduce((a, e) => a + e.amount, 0);
        const want = [['Income', sumType('income')], ['Expenses', -sumType('expense')], ['Investments', -sumType('investment')]];
        want.push([CASH_LEFT, want.reduce((a, w) => a + w[1], 0)]);
        check(`expense Excel: the Summary lines are ${want.map((w) => w[0]).join(', ')}, in that order, Investments right above ${CASH_LEFT}`, lines.length === 4 && lines.every((r, i) => r[0] === want[i][0]), lines.map((r) => r[0]).join(', '));
        check(`expense Excel: the Summary figures are the sums of the entries from ${from} to ${to} (${want.map((w) => inr(w[1])).join(', ')})`, lines.length === 4 && lines.every((r, i) => Math.abs(r[1] - want[i][1]) < 0.01), lines.map((r) => r[1]).join(', '));
        const colSum = body.reduce((a, r) => a + r[5], 0);
        check(`expense Excel: "${CASH_LEFT}" on the Summary equals the sum of the Results amount column (${inr(colSum)})`, lines.length === 4 && Math.abs(lines[3][1] - colSum) < 0.01, `Summary ${lines[3] && lines[3][1]}, column ${colSum}`);
        check('expense Excel: the Summary names its period', String((summ.rows[0] || [])[1] || '').includes(from) && String((summ.rows[0] || [])[1] || '').includes(to), JSON.stringify(summ.rows[0]));
    }
    check('expense Excel: the amounts are numbers, so they can be summed', body.every((r) => typeof r[5] === 'number'));
    check('expense Excel: the payment method is written in words (UPI, Net Banking), not as an internal code', body.every((r) => !/_/.test(String(r[4])) && (String(r[4]) === '' || /^[A-Z]/.test(String(r[4])))), [...new Set(body.map((r) => r[4]))].join(', '));
    check(`expense Excel: headings name the columns (${sheet.rows[0].join(', ')})`, sheet.rows[0].length === 6);
    check('expense Excel: no formula cells (plain values, nothing to run)', book.sheets.every((s) => s.formulas === 0));
    note('expense Excel: a plain workbook, no cell colours and no chart, so there is no legend to check', book.sheets.map((s) => `${s.name}: ${s.rows.length} rows`).join(', '));
    const xl = await excelPages(cap.files.expenseXlsx, 'expense-xlsx');
    if (xl.shots.length) note(`expense Excel: opened in ${xl.by} and printed (${xl.total} pages, first ${xl.shots.length} kept)`); else note('expense Excel: not opened in Microsoft Excel on this computer', xl.why || '');
    return { title: 'Expense report', pdf: cap.files.expensePdf, xlsx: cap.files.expenseXlsx, pages: pages.map((p) => p.shot), excel: xl.shots, screen: cap.screens.expense.shot, readability: read };
}

const PAIRS = [emiPair, sipPair, expensePair];

// ── Evidence page ───────────────────────────────────────────────────────────
function writeEvidence(docs) {
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const failed = results.filter((r) => !r.ok);
    const html = [`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Exported documents</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;padding:16px;background:#f4f5f7;color:#111}h1{font-size:22px}h2{font-size:18px;margin-top:36px;border-top:2px solid #ccc;padding-top:16px}h3{font-size:15px}
table{border-collapse:collapse;background:#fff;width:100%;max-width:1100px}td,th{border:1px solid #d0d4da;padding:6px 8px;text-align:left;vertical-align:top;font-size:13px}
.ok{color:#065f46;font-weight:700}.bad{color:#b91c1c;font-weight:700}.note{color:#374151}.pages{display:flex;flex-wrap:wrap;gap:12px}.pages figure{margin:0;background:#fff;border:1px solid #d0d4da;padding:6px;width:min(100%,460px)}
.pages img{width:100%;height:auto;display:block}figcaption{font-size:12px;color:#374151;padding-top:4px}.scroll{overflow-x:auto}</style></head><body>
<h1>Exported documents: EMI, SIP and the expense report</h1>
<p>Generated ${new Date().toISOString()} by <code>scripts/qa-exports.mjs</code> from the production build. ${results.filter((r) => !r.note).length} checks: <span class="${failed.length ? 'bad' : 'ok'}">${results.filter((r) => r.ok && !r.note).length} passed, ${failed.length} failed</span>. Every PDF page is shown below; the workbooks are shown as Microsoft Excel prints them.</p>`];
    for (const d of docs) {
        html.push(`<h2>${esc(d.title)}</h2><p>Files: <a href="${esc(path.basename(d.pdf))}">${esc(path.basename(d.pdf))}</a>, <a href="${esc(path.basename(d.xlsx))}">${esc(path.basename(d.xlsx))}</a></p>`);
        html.push('<div class="scroll"><table><tr><th>Check</th><th>Result</th><th>Detail</th></tr>');
        for (const r of results.filter((x) => x.doc === d.title)) html.push(`<tr><td>${esc(r.label)}</td><td class="${r.note ? 'note' : r.ok ? 'ok' : 'bad'}">${r.note ? 'note' : r.ok ? 'pass' : 'FAIL'}</td><td>${esc(r.ok && !r.note ? '' : r.detail)}</td></tr>`);
        html.push('</table></div>');
        if (d.readability) {
            html.push('<h3>Text colours measured on the PDF pages</h3><div class="scroll"><table><tr><th>Ink on paper</th><th>Contrast</th><th>Words</th><th>Examples</th></tr>');
            for (const g of d.readability.all) html.push(`<tr><td>${esc(g.key)}</td><td class="${g.ratio < (g.large ? AA_LARGE : AA) - 0.02 ? 'bad' : 'ok'}">${g.ratio.toFixed(2)}:1</td><td>${g.count}</td><td>${esc(g.sample.join(' '))}</td></tr>`);
            html.push('</table></div>');
        }
        html.push('<h3>PDF pages</h3><div class="pages">');
        d.pages.forEach((p, i) => html.push(`<figure><a href="${p}"><img loading="lazy" src="${p}" alt="${esc(d.title)} PDF page ${i + 1}"></a><figcaption>PDF page ${i + 1} of ${d.pages.length}</figcaption></figure>`));
        html.push('</div><h3>Workbook</h3><div class="pages">');
        if (!d.excel.length) html.push('<p>Not opened in Microsoft Excel on this computer; the cells were read from the file.</p>');
        d.excel.forEach((p, i) => html.push(`<figure><a href="${p}"><img loading="lazy" src="${p}" alt="${esc(d.title)} workbook page ${i + 1}"></a><figcaption>Workbook as printed by Excel, page ${i + 1}</figcaption></figure>`));
        html.push(`</div><h3>The screen it was exported from</h3><div class="pages"><figure><a href="${d.screen}"><img loading="lazy" src="${d.screen}" alt="${esc(d.title)} screen"></a><figcaption>360 px wide, light theme</figcaption></figure></div>`);
    }
    html.push('</body></html>');
    fs.writeFileSync(path.join(OUT, 'index.html'), html.join('\n'));
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), palette: PALETTE, checks: results.filter((r) => !r.note).length, failed: failed.length, results, documents: docs.map((d) => ({ title: d.title, pdf: path.basename(d.pdf), xlsx: path.basename(d.xlsx), pages: d.pages, excel: d.excel, colours: d.readability ? d.readability.all.map((g) => ({ colours: g.key, contrast: Number(g.ratio.toFixed(2)), words: g.count })) : [] })) }, null, 1) + '\n');
}

// ── Sweep: readability of every other PDF the app can save ──────────────────
// node scripts/qa-exports.mjs --sweep release-evidence/ui-audit/exports
// (the folder the "actions" section of scripts/qa-routes.mjs fills). Readability only: contrast and
// smallest text of every page. Writes <folder>/readability.json and prints one line per file.
const SWEEP = opt('--sweep', '');
if (SWEEP) {
    const found = [];
    const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (/\.pdf$/i.test(e.name)) found.push(p); } };
    walk(SWEEP);
    console.log(`Readability of ${found.length} PDF files in ${SWEEP}`);
    const out = [];
    let n = 0;
    for (const file of found.sort()) {
        const slug = `sweep${++n}`;
        const words = pdfWords(file);
        const rows = pdfRows(file);
        const pages = await pdfPages(file, slug, false);
        const r = readability(pages, words, rows);
        const ok = r.low.length === 0 && r.minPt >= MIN_PT - 0.05;
        const name = path.relative(SWEEP, file).split(path.sep).join('/');
        console.log(`  ${ok ? '✓' : '✗'} ${name}: ${pages.length} pages, ${r.measured} words, lowest ${r.all.length ? r.all[0].ratio.toFixed(2) : '-'}:1, smallest ${r.minPt.toFixed(1)} pt${r.low.length ? '  [' + r.low.slice(0, 4).map((g) => `${g.key} = ${g.ratio.toFixed(2)}:1 x${g.count} "${g.sample.slice(0, 3).join(' ')}"`).join(' | ') + ']' : ''}`);
        out.push({ file: name, pages: pages.length, words: r.measured, lowest: r.all.length ? Number(r.all[0].ratio.toFixed(2)) : null, smallestPt: Number(r.minPt.toFixed(1)), ok, low: r.low.map((g) => ({ colours: g.key, contrast: Number(g.ratio.toFixed(2)), words: g.count, sample: g.sample, page: g.page })) });
    }
    fs.writeFileSync(path.join(SWEEP, 'readability.json'), JSON.stringify({ generatedAt: new Date().toISOString(), files: out.length, failed: out.filter((o) => !o.ok).length, results: out }, null, 1) + '\n');
    fs.rmSync(TMP, { recursive: true, force: true });
    const bad = out.filter((o) => !o.ok).length;
    console.log(`RESULTS: ${out.length - bad} passed, ${bad} failed`);
    process.exit(bad ? 1 : 0);
}

// ── Main ────────────────────────────────────────────────────────────────────
if (!fs.existsSync('dist/app.html')) { console.error('dist/app.html missing — run "npm run build:web" first'); process.exit(2); }
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
console.log('Exported documents (EMI, SIP, expense report)');
let cap = null;
await withBrowserLock(async () => {
    const server = await serveDist({ port: PORT, forceDev: true });
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try { cap = await capture(browser, server.base); } finally { await browser.close().catch(() => {}); await server.stop(); }
}, 'qa-exports');
current = 'Saving the files';
check('the six files were saved without an error on the screen', Object.keys(cap.files).length === 6 && !cap.errors.length, cap.errors.join('; '));
const docs = [];
for (const pair of PAIRS) docs.push(await pair(cap));
writeEvidence(docs);
if (!argv.includes('--keep-temp')) fs.rmSync(TMP, { recursive: true, force: true });
const failed = results.filter((r) => !r.ok);
console.log(`\nEvidence: ${OUT}/index.html`);
console.log(`RESULTS: ${results.filter((r) => r.ok && !r.note).length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
