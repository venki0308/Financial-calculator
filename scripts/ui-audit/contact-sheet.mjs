// Contact sheet for the UI audit: release-evidence/ui-audit/index.html
//
//   node scripts/ui-audit/contact-sheet.mjs            after/ if it exists, else before/; before/after pairs when both exist
//   node scripts/ui-audit/contact-sheet.mjs --dir <d>  another evidence folder
//
// One page, opened from disk by double-click: a summary table, a sticky index of screens, then for each
// screen its screenshots (dark and light side by side, empty and with results, Telugu at 1.3× text) with
// the number of findings, and a "before / after" pair wherever the picture changed noticeably.
// Images are 360-px thumbnails (made here with sharp) that open the full screenshot; all paths are relative.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const dirArg = argv.indexOf('--dir');
const DIR = path.resolve(ROOT, dirArg >= 0 ? argv[dirArg + 1] : 'release-evidence/ui-audit');
const THUMB_W = 360;

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function thumb(set, shot) {
    const src = path.join(DIR, set, shot);
    if (!fs.existsSync(src)) return null;
    const out = path.join(DIR, set, 'thumbs', shot);
    let meta = null;
    if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs) meta = await sharp(out).metadata();
    else {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const info = await sharp(src).resize({ width: THUMB_W }).jpeg({ quality: 62, mozjpeg: true }).toFile(out);
        meta = { width: info.width, height: info.height };
    }
    return { full: `${set}/${shot}`, thumb: `${set}/thumbs/${shot}`, width: meta.width, height: meta.height };
}

/** True when two screenshots differ enough for a person to notice. */
async function differs(a, b) {
    try {
        const load = async (file) => sharp(file).resize({ width: 90 }).greyscale().raw().toBuffer({ resolveWithObject: true });
        const [x, y] = await Promise.all([load(a), load(b)]);
        if (Math.abs(x.info.height - y.info.height) > 2) return true;
        const n = Math.min(x.data.length, y.data.length);
        let sum = 0, big = 0;
        for (let i = 0; i < n; i++) { const d = Math.abs(x.data[i] - y.data[i]); sum += d; if (d > 28) big++; }
        return sum / n > 1.6 || big / n > 0.004;
    } catch { return false; }
}

async function main() {
    const after = readJson(path.join(DIR, 'after', 'report.json'));
    const before = readJson(path.join(DIR, 'before', 'report.json'));
    const set = after ? 'after' : before ? 'before' : null;
    if (!set) throw new Error(`no report.json in ${path.join(DIR, 'after')} or ${path.join(DIR, 'before')}: run node scripts/qa-ui-audit.mjs first`);
    const report = after || before;
    const inventory = readJson(path.join(DIR, 'inventory.json')) || { groups: [], screens: [] };
    const compare = after && before ? before : null;

    // Screens in inventory order, then anything else the report holds.
    const visits = report.screens.filter((s) => s.shot || !s.ok);
    const bySlug = new Map();
    for (const v of visits) { if (!bySlug.has(v.slug)) bySlug.set(v.slug, { slug: v.slug, name: v.name, route: v.route, group: v.group || 'Other', kind: v.kind, visits: [] }); bySlug.get(v.slug).visits.push(v); }
    const order = new Map(inventory.screens.map((s, i) => [s.slug, i]));
    const groupOrder = [...(inventory.groups || [])];
    const screens = [...bySlug.values()].sort((a, b) => (groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group)) || ((order.get(a.slug) ?? 999) - (order.get(b.slug) ?? 999)) || a.slug.localeCompare(b.slug));
    const how = new Map([...inventory.screens, ...(inventory.overlays || [])].map((s) => [s.slug, s.how]));

    // Findings per screen and per picture.
    const counts = new Map();
    const bump = (key, sev) => { const c = counts.get(key) || { high: 0, medium: 0, low: 0 }; c[sev]++; counts.set(key, c); };
    const perScreen = new Map();
    for (const f of report.findings) {
        bump(f.screen, f.severity);
        bump(`${f.screen}|${f.theme}|${f.state}|${f.lang}|${f.scale === 1 ? 1 : 'x'}`, f.severity);
        if (!perScreen.has(f.screen)) perScreen.set(f.screen, []);
        perScreen.get(f.screen).push(f);
    }
    const beforeShots = new Map((compare ? compare.screens : []).filter((s) => s.shot).map((s) => [s.shot, s]));

    let shots = 0, changed = 0;
    const colOrder = (v) => (v.lang !== 'en' ? 4 : (v.state === 'empty' ? 0 : 2) + (v.theme === 'dark' ? 0 : 1));
    const badge = (c) => (c ? `<span class="b h${c.high ? '' : ' z'}">${c.high} high</span><span class="b m${c.medium ? '' : ' z'}">${c.medium} medium</span><span class="b l${c.low ? '' : ' z'}">${c.low} low</span>` : '<span class="b z">no findings</span>');
    const sevRank = { high: 0, medium: 1, low: 2 };
    const sections = [];
    const nav = [];
    let lastGroup = '';
    for (const sc of screens) {
        const figs = [];
        const pairs = [];
        for (const v of sc.visits.sort((a, b) => colOrder(a) - colOrder(b))) {
            const themeName = v.theme === 'dark' ? 'Dark' : 'Light';
            const label = sc.kind === 'overlay' ? themeName : v.lang !== 'en' ? 'Dark · Telugu · 1.3× text · with results' : `${themeName} · ${v.state === 'empty' ? 'as it first opens' : 'with results'}`;
            const c = counts.get(`${sc.slug}|${v.theme}|${v.state}|${v.lang}|${v.lang === 'en' ? 1 : 'x'}`);
            if (!v.shot) { figs.push(`<figure class="fail"><figcaption>${esc(label)}</figcaption><div class="noimg">${v.ok ? 'no screenshot' : 'not captured: ' + esc((v.notes || []).slice(-1)[0] || '')}</div></figure>`); continue; }
            const t = await thumb(set, v.shot);
            if (!t) continue;
            shots++;
            const img = (x, alt) => `<a href="${esc(x.full)}" target="_blank" rel="noopener"><img loading="lazy" decoding="async" width="${x.width}" height="${x.height}" src="${esc(x.thumb)}" alt="${esc(alt)}"></a>`;
            figs.push(`<figure><figcaption>${esc(label)} ${c ? `<span class="n">${c.high}H ${c.medium}M ${c.low}L</span>` : ''}</figcaption>${img(t, `${sc.name}: ${label}`)}</figure>`);
            if (compare && beforeShots.has(v.shot) && fs.existsSync(path.join(DIR, 'before', v.shot)) && await differs(path.join(DIR, 'before', v.shot), path.join(DIR, 'after', v.shot))) {
                const b = await thumb('before', v.shot);
                if (b) { changed++; pairs.push(`<div class="pair"><figure><figcaption>Before · ${esc(label)}</figcaption>${img(b, 'before')}</figure><figure><figcaption>After · ${esc(label)}</figcaption>${img(t, 'after')}</figure></div>`); }
            }
        }
        const total = counts.get(sc.slug);
        const all = perScreen.get(sc.slug) || [];
        const list = [...all].sort((a, b) => sevRank[a.severity] - sevRank[b.severity]).slice(0, 14);
        const chip = (hex) => (/^#[0-9a-f]{6}$/i.test(hex || '') ? `<i class="chip" style="background:${hex}"></i>${hex}` : esc(hex || ''));
        const details = list.length ? `<details><summary>${all.length} findings on this screen${all.length > list.length ? ` (first ${list.length} shown, all in ${set}/report.json)` : ''}</summary><ul>${list.map((f) => `<li><span class="b ${f.severity[0]}">${f.severity}</span> <b>${esc(f.kind)}</b> ${esc(f.theme)}${f.lang !== 'en' || f.scale !== 1 ? ` · ${esc(f.lang)} ${f.scale}×` : ''} · “${esc(f.text.slice(0, 70))}”${f.ratio != null ? ` · ${f.ratio}:1 (needs ${f.required})` : ''}${f.fg ? ` · ${chip(f.fg)} on ${chip(f.bg)}` : ''}${f.note ? ` · ${esc(f.note.slice(0, 90))}` : ''}${f.count > 1 ? ` · ×${f.count}` : ''}</li>`).join('')}</ul></details>` : '';
        const notes = [...new Set(sc.visits.flatMap((v) => (v.notes || []).filter((n) => !/^redirected/.test(n))))].slice(0, 3).join(' · ');
        const sev = total ? (total.high ? 'h' : total.medium ? 'm' : 'l') : 'z';
        const groupId = `g-${sc.group.replace(/[^a-z0-9]+/gi, '-')}`;
        if (sc.group !== lastGroup) { sections.push(`<h2 id="${esc(groupId)}">${esc(sc.group)}</h2>`); nav.push(`<a class="g" href="#${esc(groupId)}">${esc(sc.group)}</a>`); lastGroup = sc.group; }
        nav.push(`<a href="#${esc(sc.slug)}" data-sev="${sev}"${pairs.length ? ' data-changed="1"' : ''}><i class="dot ${sev}"></i>${esc(sc.name.replace(/^Expense tracker: /, ''))}</a>`);
        sections.push(`<section id="${esc(sc.slug)}" class="screen${sc.kind === 'overlay' ? ' overlay' : ''}" data-sev="${sev}"${pairs.length ? ' data-changed="1"' : ''}>
<h3>${esc(sc.name)} <code>${esc(sc.route)}</code> ${badge(total)}</h3>
<p class="how">${esc(how.get(sc.slug) || '')}${notes && sc.kind !== 'overlay' ? ` · ${esc(notes)}` : ''}</p>
<div class="shots">${figs.join('')}</div>
${pairs.length ? `<div class="ba"><h4>Before / after (${pairs.length} changed)</h4>${pairs.join('')}</div>` : ''}
${details}
</section>`);
    }

    const m = report.meta || {};
    const t = m.totals || { high: 0, medium: 0, low: 0 };
    const kinds = Object.entries(m.byKind || {}).filter(([, v]) => v.high + v.medium + v.low > 0);
    const beforeTotals = compare && compare.meta ? compare.meta.totals : null;
    const was = (key) => (beforeTotals ? ` <span class="how">(was ${beforeTotals[key]})</span>` : '');
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>FinCalix UI audit: contact sheet</title>
<style>
:root { color-scheme: light dark; --bg:#f6f7f9; --panel:#fff; --ink:#111827; --mute:#5b6472; --line:#d9dde3; --accent:#3730a3; --w:${THUMB_W}px; }
@media (prefers-color-scheme: dark) { :root { --bg:#0e1116; --panel:#171b22; --ink:#e8eaee; --mute:#9aa3b2; --line:#2a303a; --accent:#a5b4fc; } }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
a { color:var(--accent); }
.wrap { display:grid; grid-template-columns: 250px minmax(0, 1fr); gap:0; }
nav { position:sticky; top:0; align-self:start; height:100vh; overflow-y:auto; padding:12px 10px 40px; border-right:1px solid var(--line); background:var(--panel); font-size:12.5px; }
nav a { display:block; padding:3px 6px; border-radius:6px; color:var(--ink); text-decoration:none; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
nav a:hover { background:var(--bg); }
nav a.g { margin-top:10px; font-weight:700; color:var(--mute); text-transform:uppercase; font-size:11px; letter-spacing:.04em; }
main { padding:18px 22px 80px; min-width:0; }
h1 { margin:0 0 4px; font-size:22px; } h2 { margin:34px 0 8px; padding-top:10px; border-top:2px solid var(--line); font-size:18px; } h3 { margin:0 0 2px; font-size:15px; } h4 { margin:10px 0 6px; font-size:13px; color:var(--mute); }
code { font:12px ui-monospace, Consolas, monospace; color:var(--mute); }
table { border-collapse:collapse; margin:10px 0; } td, th { border:1px solid var(--line); padding:4px 10px; text-align:left; } th { background:var(--panel); } td.r { text-align:right; font-variant-numeric:tabular-nums; }
.bar { position:sticky; top:0; z-index:5; display:flex; flex-wrap:wrap; gap:8px 14px; align-items:center; padding:8px 0; background:var(--bg); border-bottom:1px solid var(--line); margin-bottom:8px; }
.bar label { display:flex; gap:5px; align-items:center; cursor:pointer; } .bar select { font:inherit; padding:3px 9px; border:1px solid var(--line); border-radius:6px; background:var(--panel); color:var(--ink); cursor:pointer; }
.screen { margin:14px 0 26px; padding:12px 14px; background:var(--panel); border:1px solid var(--line); border-radius:10px; content-visibility:auto; contain-intrinsic-size: auto 900px; scroll-margin-top:52px; }
h2 { scroll-margin-top:52px; }
.how { margin:0 0 8px; color:var(--mute); font-size:12.5px; }
.shots, .pair { display:flex; gap:12px; overflow-x:auto; align-items:flex-start; padding-bottom:6px; }
figure { margin:0; flex:0 0 var(--w); width:var(--w); } figcaption { font-size:12px; color:var(--mute); margin-bottom:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } figcaption .n { float:right; font-variant-numeric:tabular-nums; }
figure a { display:block; border:1px solid var(--line); border-radius:6px; overflow:hidden; background:#000; }
figure img { display:block; width:100%; height:auto; }
body.crop .screen:not(.overlay) figure a { max-height:calc(var(--w) * 2.2223); }
.noimg { display:grid; place-items:center; height:160px; border:1px dashed var(--line); border-radius:6px; color:var(--mute); padding:10px; text-align:center; }
.ba { margin-top:8px; padding:8px 10px; border:1px dashed var(--line); border-radius:8px; } .pair { margin-bottom:8px; }
.b { display:inline-block; margin-left:4px; padding:0 7px; border-radius:999px; font-size:11.5px; font-weight:600; line-height:18px; color:#fff; vertical-align:middle; }
.b.h { background:#b91c1c; } .b.m { background:#b45309; } .b.l { background:#4b5563; } .b.z { background:transparent; color:var(--mute); border:1px solid var(--line); }
.dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; } .dot.h { background:#dc2626; } .dot.m { background:#d97706; } .dot.l { background:#9ca3af; } .dot.z { background:#16a34a; }
details { margin-top:6px; font-size:12.5px; } summary { cursor:pointer; color:var(--mute); } details ul { margin:6px 0 0; padding-left:18px; } details li { margin:2px 0; }
.chip { display:inline-block; width:11px; height:11px; margin:0 3px -1px 2px; border:1px solid var(--line); border-radius:2px; }
body.only-changed .screen:not([data-changed]), body.only-changed nav a[data-sev]:not([data-changed]) { display:none; }
body.only-high .screen:not([data-sev="h"]), body.only-high nav a[data-sev]:not([data-sev="h"]) { display:none; }
@media (max-width: 900px) { .wrap { grid-template-columns: 1fr; } nav { position:static; height:auto; max-height:220px; border-right:0; border-bottom:1px solid var(--line); } }
</style></head>
<body class="crop">
<div class="wrap">
<nav aria-label="Screens"><a class="g" href="#top">Summary</a>${nav.join('')}</nav>
<main id="top">
<h1>FinCalix UI audit: contact sheet</h1>
<p class="how">Screenshots of the <b>${set}</b> run (${esc(m.date || '')}, ${esc(m.mode || '')}), phone size ${m.viewport ? `${m.viewport.width} × ${m.viewport.height}` : '360 × 800'} px. ${compare ? `Compared with the <b>before</b> run of ${esc(compare.meta.date || '')}: a "Before / after" pair is shown wherever the picture changed.` : 'There is no other run to compare with yet: before/after pairs appear once both before/ and after/ exist.'} Each picture shows the first screenful; tick "Full-length pages" for the whole page, or click a picture for the full-size screenshot.</p>
<table>
<tr><th>Screens</th><th>Overlays</th><th>Screenshots on this page</th><th>High</th><th>Medium</th><th>Low</th>${compare ? '<th>Pictures changed</th>' : ''}<th>Run</th></tr>
<tr><td class="r">${m.screens ?? ''}</td><td class="r">${m.overlays ?? ''}</td><td class="r">${shots}</td><td class="r">${t.high}${was('high')}</td><td class="r">${t.medium}${was('medium')}</td><td class="r">${t.low}${was('low')}</td>${compare ? `<td class="r">${changed}</td>` : ''}<td>${esc(m.date || '')} · ${esc(m.duration || '')}</td></tr>
</table>
<table><tr><th>Findings by kind</th>${kinds.map(([k]) => `<th>${esc(k)}</th>`).join('')}</tr>
<tr><td>high / medium / low</td>${kinds.map(([, v]) => `<td class="r">${v.high} / ${v.medium} / ${v.low}</td>`).join('')}</tr></table>
<p class="how">Full lists: <a href="${set}/summary.md">${set}/summary.md</a> (grouped by root cause) · <a href="${set}/report.json">${set}/report.json</a> · <a href="inventory.md">inventory.md</a>. The numbers next to a picture are its high / medium / low findings.</p>
<div class="bar">
<label><input type="checkbox" id="full"> Full-length pages</label>
<label>Picture width <select id="size"><option value="240">240 px</option><option value="300">300 px</option><option value="360" selected>360 px</option></select></label>
<label><input type="checkbox" id="high"> Only screens with high findings</label>
${compare ? '<label><input type="checkbox" id="changed"> Only screens that changed</label>' : ''}
</div>
${sections.join('\n')}
</main></div>
<script>
const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('change', () => fn(el)); };
on('full', (el) => document.body.classList.toggle('crop', !el.checked));
on('size', (el) => document.documentElement.style.setProperty('--w', el.value + 'px'));
on('high', (el) => document.body.classList.toggle('only-high', el.checked));
on('changed', (el) => document.body.classList.toggle('only-changed', el.checked));
// Start with the widest pictures that still show all five columns without scrolling the row.
(() => { const room = document.querySelector('main').clientWidth - 30; const size = document.getElementById('size'); const fit = [360, 300, 240].find((w) => 5 * (w + 12) <= room); if (fit && fit !== 360) { size.value = String(fit); size.dispatchEvent(new Event('change')); } })();
</script>
</body></html>
`;
    fs.writeFileSync(path.join(DIR, 'index.html'), html);
    console.log(`${path.relative(ROOT, path.join(DIR, 'index.html'))}: ${screens.length} screens and overlays, ${shots} screenshots from ${set}/${compare ? `, ${changed} before/after pairs` : ''} (${Math.round(html.length / 1024)} KB of HTML)`);
}

main().catch((err) => { console.error(err); process.exit(1); });
