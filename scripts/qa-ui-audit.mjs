// Visual audit of the app: every screen × theme (dark, light) × state (empty, results), measured in a
// real browser at phone size (360 × 800): text / placeholder / icon / chart contrast from the rendered
// colours, native controls, sideways scroll, clipped or overlapping text, touch targets below 48 px.
// Layout is checked again in Telugu and at 1.3× text size (dark theme).
//
//   node scripts/qa-ui-audit.mjs                         full run with screenshots → release-evidence/ui-audit/after
//   node scripts/qa-ui-audit.mjs --out <dir>             another folder (e.g. release-evidence/ui-audit/before)
//   node scripts/qa-ui-audit.mjs --only /calculator/sip  only routes or screen names containing this text
//   node scripts/qa-ui-audit.mjs --themes dark           one theme
//   node scripts/qa-ui-audit.mjs --no-shots              measurements only
//   node scripts/qa-ui-audit.mjs --ci                    for every build: no screenshots, both themes and states in
//                                                        English, Telugu at 1.3× for layout; exit code 1 when a high or
//                                                        medium finding is not in scripts/ui-audit/allow.json
//   --jobs <n>                                           pages measured at the same time in the one browser (default 5)
//   --only expenses,=home                                several filters (any matches); "=slug" is an exact screen slug
//   --layout-themes dark,light                           the 1.3× English and Telugu passes in each theme (default: dark only),
//                                                        with screenshots in <out>/<theme>-en-1.3x and <out>/<theme>-te-1.3x
//
// Needs dist/ from "npm run build:web" and Google Chrome. Writes <out>/report.json (every finding),
// <out>/summary.md (totals, findings grouped by root cause, worst screens) and <out>/<theme>/<screen>--<state>.jpg.
// Then: node scripts/ui-audit/contact-sheet.mjs  → release-evidence/ui-audit/index.html
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { withBrowserLock, LOCK_DIR } from './ui-audit/lock.mjs';
import { ROOT, PORT, VIEWPORT, startServer, newProfile, open, openInApp, staticRoutes, settle, shoot } from './ui-audit/browser.mjs';
import { auditPage, markExisting, applyFontScale } from './ui-audit/page-checks.mjs';
import { writeInventory } from './ui-audit/inventory.mjs';
import { TABS, OVERLAYS, NOT_COVERED, showResults, words, errorTexts } from './ui-audit/overlays.mjs';
import { SEED_CHECKS } from './ui-audit/seed.mjs';

// ── arguments ───────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const value = (name, fallback) => {
    const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
    if (i < 0) return fallback;
    return argv[i].includes('=') ? argv[i].slice(argv[i].indexOf('=') + 1) : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback);
};
const CI = flag('ci');
const SHOTS = !CI && !flag('no-shots');
const THEMES = CI ? ['dark', 'light'] : String(value('themes', 'dark,light')).split(',').map((s) => s.trim()).filter((t) => t === 'dark' || t === 'light');
const ONLY = value('only', '');
const JOBS = Math.max(1, Math.min(8, Number(value('jobs', 5)) || 5));
const OUT = path.resolve(ROOT, value('out', CI ? 'release-evidence/ui-audit/ci' : 'release-evidence/ui-audit/after'));
const LAYOUT_THEME = THEMES.includes('dark') ? 'dark' : THEMES[0];
// --layout-themes dark,light: the 1.3× English pass and the Telugu 1.3× pass run (with screenshots) in each
// of these themes instead of only the first one.
const LAYOUT_THEMES = (() => { const l = String(value('layout-themes', '')).split(',').map((s) => s.trim()).filter((t) => THEMES.includes(t)); return l.length ? l : [LAYOUT_THEME]; })();
const FONT_SCALE = 1.3;
const ALLOW_FILE = path.join(ROOT, 'scripts', 'ui-audit', 'allow.json');

const rel = (file) => path.relative(OUT, file).replace(/\\/g, '/');
const firstLine = (err) => String((err && err.message) || err).split('\n')[0].slice(0, 160);

// ── results ─────────────────────────────────────────────────────────────────
const findings = [];
const screenLog = [];
const overlaysNotOpened = [];
const controlsSeen = new Map();   // type → { count, shown, screens, schemes, accents }
const chartsSeen = [];
const rootSchemes = new Set();

function record(list, meta) {
    for (const f of list) {
        findings.push({
            screen: meta.slug, name: meta.name, route: meta.route, theme: meta.theme, state: meta.state, lang: meta.lang, scale: meta.scale,
            kind: f.kind, severity: f.severity, text: f.text || '', fg: f.fg || '', bg: f.bg || '', ratio: f.ratio ?? null, required: f.required ?? null,
            where: f.where || { tag: '', classes: '', inlineStyle: '', componentHint: '' }, rect: f.rect || [0, 0, 0, 0],
            count: f.count || 1, ...(f.note ? { note: f.note } : {}), ...(f.samples && f.samples.length > 1 ? { samples: f.samples } : {}), ...(f.size ? { size: f.size } : {}),
        });
    }
}
const failure = (meta, severity, text) => record([{ kind: 'error', severity, text }], meta);

// ── one screen ──────────────────────────────────────────────────────────────
async function runScreen(prof, base, screen, pass, statics) {
    const { page } = prof;
    const meta = { slug: screen.slug, name: screen.name, route: screen.route, theme: pass.theme, state: pass.state, lang: pass.lang, scale: 1 };
    const log = { ...meta, group: screen.group, kind: screen.kind, ok: true, notes: [], shot: null };
    const started = Date.now();
    const w = words(pass.lang);
    prof.errors.length = 0;
    try {
        const end = statics.has(screen.route) ? await openInApp(page, base, screen.route, { lang: pass.lang }) : await open(page, base, screen.route, { lang: pass.lang });
        log.endPath = end;
        if (end !== screen.route.split('?')[0] && !screen.mayRedirect) { failure(meta, 'medium', `opened ${screen.route} but the app showed ${end}`); log.notes.push(`redirected to ${end}`); }
        if (screen.tab) {
            try { await TABS.find((t) => t.slug === screen.tab).open(page, { w }); } catch (err) { failure(meta, 'high', `view could not be opened: ${firstLine(err)}`); log.ok = false; log.notes.push('tab not opened'); }
        } else if (pass.state === 'results') {
            log.notes.push(...(await showResults(page, screen.route, pass.lang)));
        }
        await settle(page, { min: 120, max: 2200 });

        if (pass.layoutOnly) {
            const layoutOpts = { theme: pass.theme, contrast: false, touch: false, controls: false, charts: false, errorTexts: errorTexts(pass.lang) };
            if (!CI) record((await page.evaluate(auditPage, layoutOpts)).findings, meta);
            await page.evaluate(applyFontScale, FONT_SCALE);
            await page.waitForTimeout(180);
            record((await page.evaluate(auditPage, layoutOpts)).findings, { ...meta, scale: FONT_SCALE });
            if (SHOTS) { const file = path.join(OUT, `${pass.theme}-${pass.lang}-${FONT_SCALE}x`, `${screen.slug}--${pass.state}.jpg`); await shoot(page, file); log.shot = rel(file); }
        } else {
            const res = await page.evaluate(auditPage, { theme: pass.theme, errorTexts: errorTexts(pass.lang) });
            record(res.findings, meta);
            Object.assign(log, { title: res.title, textLength: res.textLength, height: res.scrollHeight, stats: res.stats });
            if (res.rootColorScheme) rootSchemes.add(`${pass.theme} theme: ${res.rootColorScheme}`);
            if (res.textLength < 30) { failure(meta, 'high', 'the screen is blank'); log.ok = false; }
            for (const c of res.controls) {
                const rec = controlsSeen.get(c.type) || { count: 0, shown: 0, screens: new Set(), schemes: new Set(), accents: new Set() };
                rec.count++; if (c.shown) rec.shown++; rec.screens.add(screen.slug); rec.schemes.add(`${pass.theme}: ${c.colorScheme}`); if (c.accentColor) rec.accents.add(c.accentColor);
                controlsSeen.set(c.type, rec);
            }
            for (const c of res.charts) chartsSeen.push({ screen: screen.slug, theme: pass.theme, state: pass.state, ...c });
            if (SHOTS) { const file = path.join(OUT, pass.theme, `${screen.slug}--${pass.state}.jpg`); await shoot(page, file); log.shot = rel(file); }
            if (pass.fontScale) {
                await page.evaluate(applyFontScale, FONT_SCALE);
                await page.waitForTimeout(180);
                record((await page.evaluate(auditPage, { theme: pass.theme, contrast: false, touch: false, controls: false, charts: false })).findings, { ...meta, scale: FONT_SCALE });
                if (SHOTS) { const file = path.join(OUT, `${pass.theme}-en-${FONT_SCALE}x`, `${screen.slug}--${pass.state}.jpg`); await shoot(page, file); }
            }
        }
        for (const e of [...new Set(prof.errors)]) { failure(meta, 'medium', `uncaught error on this screen: ${e}`); log.notes.push(`uncaught: ${e}`); }
    } catch (err) {
        log.ok = false;
        log.notes.push(firstLine(err));
        failure(meta, 'high', `the screen did not render: ${firstLine(err)}`);
        if (SHOTS && !pass.layoutOnly) { try { const file = path.join(OUT, pass.theme, `${screen.slug}--${pass.state}.jpg`); await shoot(page, file, { fullPage: false }); log.shot = rel(file); } catch { /* page gone */ } }
    }
    log.ms = Date.now() - started;
    screenLog.push(log);
}

// ── one overlay ─────────────────────────────────────────────────────────────
async function runOverlay(prof, base, o, pass) {
    const { page } = prof;
    const meta = { slug: `overlay-${o.slug}`, name: o.name, route: o.route, theme: pass.theme, state: o.state, lang: 'en', scale: 1 };
    const log = { ...meta, group: 'Overlays', kind: 'overlay', ok: true, notes: [o.how], shot: null };
    const started = Date.now();
    prof.errors.length = 0;
    try {
        await open(page, base, o.route, { lang: 'en' });
        if (!o.scope) await page.evaluate(markExisting);
        await o.open(page, { w: words('en') });
        if (o.expect && !(await page.locator(o.expect).first().isVisible().catch(() => false))) throw new Error(`expected ${o.expect} to appear`);
        if (!o.expect) await settle(page, { min: 150, max: 1500 });
        const res = await page.evaluate(auditPage, { theme: pass.theme, scopeNew: !o.scope, scopeSelector: o.scope || '' });
        if (res.notes.length) { log.notes.push(...res.notes); if (res.notes.some((n) => /no new elements|was not found/.test(n))) throw new Error(res.notes[0]); }
        record(res.findings, meta);
        Object.assign(log, { stats: res.stats });
        if (SHOTS) { const file = path.join(OUT, pass.theme, `overlay-${o.slug}.jpg`); await shoot(page, file, { fullPage: false }); log.shot = rel(file); }
    } catch (err) {
        log.ok = false;
        log.notes.push(firstLine(err));
        overlaysNotOpened.push({ overlay: o.name, slug: o.slug, theme: pass.theme, reason: firstLine(err) });
    }
    log.ms = Date.now() - started;
    screenLog.push(log);
}

// ── allow-list ──────────────────────────────────────────────────────────────
function loadAllow() {
    try { return JSON.parse(fs.readFileSync(ALLOW_FILE, 'utf8')).allow || []; } catch { return []; }
}
const allowed = (f, allow) => allow.some((a) =>
    (!a.kind || a.kind === f.kind) && (!a.screen || a.screen === '*' || a.screen === f.screen) && (!a.theme || a.theme === f.theme)
    && (!a.text || f.text.includes(a.text)) && (!a.fg || a.fg.toLowerCase() === f.fg) && (!a.bg || a.bg.toLowerCase() === f.bg)
    && (!a.classes || (f.where.classes || '').includes(a.classes)));

// ── summary ─────────────────────────────────────────────────────────────────
const KINDS = ['contrast', 'placeholder', 'icon', 'chart', 'invisible', 'native-control', 'overflow', 'clipped', 'overlap', 'touch-target', 'error'];
const SEVERITIES = ['high', 'medium', 'low'];
const rank = { high: 0, medium: 1, low: 2 };

function signature(f) {
    const w = f.where || {};
    if (['contrast', 'placeholder', 'icon', 'invisible', 'chart'].includes(f.kind)) return [f.kind, f.fg, f.bg, w.colorClasses || '', w.bgClasses || '', f.kind === 'chart' ? f.text.replace(/#[0-9a-f]{6}.*$/i, '') : (f.kind === 'invisible' ? f.text.split(':')[0] : '')].join(' | ');
    if (f.kind === 'touch-target') return [f.kind, w.tag, (w.classes || '').split(' ').slice(0, 8).join(' '), f.size || ''].join(' | ');
    if (f.kind === 'native-control' || f.kind === 'error') return [f.kind, f.text.replace(/\(.*\)$/, '').trim(), f.screen === '(source scan)' ? f.route : ''].join(' | ');
    return [f.kind, (w.classes || '').split(' ').slice(0, 8).join(' '), f.kind === 'overlap' ? '' : f.text.slice(0, 24)].join(' | ');
}

let sourceFiles = null;
function loadSources() {
    if (sourceFiles) return sourceFiles;
    sourceFiles = [];
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) { if (!/^(locales|landing|quotes)$/.test(e.name)) walk(p); } else if (/\.(tsx|ts|css)$/.test(e.name) && !/generated\.css$|^(exportReport|exportUtils|expenseReportPDF|pdfReportGenerator)\.ts$/.test(e.name)) sourceFiles.push({ file: path.relative(ROOT, p).replace(/\\/g, '/'), lines: fs.readFileSync(p, 'utf8').split('\n') });
        }
    };
    walk(path.join(ROOT, 'src'));
    return sourceFiles;
}
const rgbToHex = (s) => (s.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/g) || []).map((m) => '#' + m.match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join(''));
/** Where a group most likely comes from: files whose lines carry the same colour classes or colour values. */
function likelySource(f) {
    const w = f.where || {};
    const files = loadSources();
    const hits = new Map();
    const bump = (file, n = 1) => hits.set(file, (hits.get(file) || 0) + n);
    // Classes that every screen uses say nothing about where a problem is; they map to a theme token instead.
    const distinctive = (list) => list.split(' ').filter((t) => t && !GENERIC_CLASS.test(t)).sort((a, b) => b.length - a.length);
    const tokens = distinctive(w.colorClasses || '').slice(0, 3);
    const bgTokens = distinctive(w.bgClasses || '').slice(0, 2);
    const plain = (h) => /^#(ffffff|000000)$/i.test(h);   // white and black are everywhere: they name nothing
    const hexes = [...new Set([...rgbToHex(w.inlineStyle || ''), ...rgbToHex(w.bgInline || '')])].filter((h) => !plain(h)).slice(0, 3);
    const named = new Set();
    for (const t of `${w.colorClasses || ''} ${w.bgClasses || ''}`.split(' ')) { const base = t.replace(/^(?:[a-z-]+:)+/, '').replace(/\/\d+$/, ''); if (THEME_TOKEN[base]) named.add(THEME_TOKEN[base]); }
    // Colour values written in the source: the place that names the colour (a token) comes first.
    for (const hx of hexes) {
        const rx = new RegExp(hx, 'i');
        const tokenRx = new RegExp(`([\\w-]+)['"]?\\s*[:=]\\s*[^,;]*${hx}`, 'i');
        for (const { file, lines } of files) for (const line of lines) if (rx.test(line)) { bump(file); const m = tokenRx.exec(line); if (m && named.size < 4) named.add(`${file.replace(/^src\//, '')}: ${m[1]} ${hx}`); }
    }
    if (!hexes.length || !hits.size) {
        const set = tokens.length ? tokens : bgTokens;
        if (set.length) for (const { file, lines } of files) for (const line of lines) if (set.every((t) => line.includes(t))) bump(file);
    }
    const top = [...hits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([file, n]) => `${file} (${n})`);
    const text = [...[...named].slice(0, 4), ...top].join('; ') + (hits.size > 3 ? `; +${hits.size - 3} more files` : '');
    return text || (/^src\//.test(w.componentHint || '') ? w.componentHint : f.kind === 'chart' ? 'chart options on the screen' : '');
}
const GENERIC_CLASS = /^(?:[a-z-]+:)*(?:text-(?:white|black|foreground|muted-foreground|card-foreground|primary|primary-foreground)|bg-(?:white|black|card|background|muted|transparent|primary)|border-(?:border|transparent))(?:\/\d+)?$/;
const THEME_TOKEN = {
    'text-foreground': 'src/index.css: --foreground', 'text-muted-foreground': 'src/index.css: --muted-foreground', 'text-card-foreground': 'src/index.css: --card-foreground', 'text-primary': 'src/index.css: --primary', 'text-primary-foreground': 'src/index.css: --primary-foreground',
    'bg-card': 'src/index.css: --card', 'bg-background': 'src/index.css: --background', 'bg-muted': 'src/index.css: --muted', 'bg-primary': 'src/index.css: --primary', 'border-border': 'src/index.css: --border',
    'text-brand-green': 'tailwind.config.js: brand.green', 'text-brand-blue': 'tailwind.config.js: brand.blue', 'text-brand-gold': 'tailwind.config.js: brand.gold', 'text-brand-purple': 'tailwind.config.js: brand.purple', 'text-brand-red': 'tailwind.config.js: brand.red',
    'bg-brand-green': 'tailwind.config.js: brand.green', 'bg-brand-blue': 'tailwind.config.js: brand.blue', 'bg-brand-gold': 'tailwind.config.js: brand.gold', 'bg-brand-purple': 'tailwind.config.js: brand.purple', 'bg-brand-red': 'tailwind.config.js: brand.red',
};

/** The colour that paints the text or icon, as the source names it: a class, or an inline colour. */
function paintToken(f) {
    const w = f.where || {};
    const classes = (w.colorClasses || '').split(' ').filter(Boolean);
    const pick = (prefix) => classes.find((c) => c.startsWith(prefix) && !/^(?:dark:)?text-\[\d/.test(c));
    const themed = f.theme === 'dark' ? pick('dark:text-') : null;
    const cls = themed || classes.find((c) => /^text-/.test(c)) || classes.find((c) => /^(?:fill|stroke)-/.test(c));
    if (cls) return cls;
    const inline = /(?:^|;\s*)(?:color|fill|stroke|-webkit-text-fill-color):\s*([^;]+)/i.exec(w.inlineStyle || '');
    if (inline) return `style color ${rgbToHex(inline[1])[0] || inline[1].trim().slice(0, 24)}`;
    return `inherited ${f.fg}`;
}

function buildSummary(meta, allow) {
    const lines = [];
    const tally = {};
    for (const k of KINDS) tally[k] = { high: 0, medium: 0, low: 0 };
    for (const f of findings) (tally[f.kind] ||= { high: 0, medium: 0, low: 0 })[f.severity]++;
    const total = { high: 0, medium: 0, low: 0 };
    for (const k of Object.keys(tally)) for (const s of SEVERITIES) total[s] += tally[k][s];
    const notAllowed = findings.filter((f) => f.severity !== 'low' && !allowed(f, allow));

    lines.push(`# FinCalix UI audit: ${path.basename(OUT)}`, '',
        `Run ${meta.date} · ${meta.mode} · themes ${THEMES.join(', ')} · ${VIEWPORT.width} × ${VIEWPORT.height} px · ${meta.screens} screens, ${meta.overlays} overlays, ${meta.screenshots} screenshots · ${meta.duration}`, '',
        'A finding is one problem on one screen in one theme / state / language / text size; the same problem repeated on that screen is counted once (its `count` says how often). Details: `report.json` (`findings[]`, `screens[]`).', '',
        '## Totals', '', '| Kind | High | Medium | Low | What it means |', '|---|---:|---:|---:|---|');
    const meaning = {
        contrast: 'text below WCAG AA (4.5:1, or 3:1 for large text)', placeholder: 'placeholder text below 4.5:1', icon: 'icon below 3:1', chart: 'chart text below 4.5:1 or data colour below 3:1 (from the chart.js instance)',
        invisible: 'disabled control below 1.5:1; input, card or divider that cannot be told from its surroundings', 'native-control': 'native date/time input, unthemed checkbox / radio / slider / select / scrollbar',
        overflow: 'screen scrolls sideways (high); text runs off the screen or outside its card', clipped: 'text cut off without an ellipsis', overlap: 'two texts drawn over each other',
        'touch-target': 'tap area below 48 × 48 px (medium below 40, low 40–47)', error: 'blank screen, error screen, unexpected redirect, uncaught error, "NaN/undefined" on screen',
    };
    for (const k of Object.keys(tally)) lines.push(`| ${k} | ${tally[k].high} | ${tally[k].medium} | ${tally[k].low} | ${meaning[k] || ''} |`);
    lines.push(`| **all** | **${total.high}** | **${total.medium}** | **${total.low}** | |`, '',
        'Severity: high = unreadable (ratio below 2, invisible, sideways scroll, blank or error screen); medium = below AA, clipped or overlapping text, native control not themed, touch target below 40 px; low = touch target 40–47 px, contrast within 5% of the limit, barely visible cards and dividers.', '',
        `High or medium findings not in the allow-list (\`scripts/ui-audit/allow.json\`, ${allow.length} entries): **${notAllowed.length}**.`, '');

    const passes = {};
    for (const f of findings) { const k = `${f.lang} · ${f.scale}× · ${f.theme}`; (passes[k] ||= { high: 0, medium: 0, low: 0 })[f.severity]++; }
    lines.push('### By pass', '', '| Language · text size · theme | High | Medium | Low |', '|---|---:|---:|---:|', ...Object.entries(passes).map(([k, v]) => `| ${k} | ${v.high} | ${v.medium} | ${v.low} |`), '');

    // Root causes
    const groups = new Map();
    for (const f of findings) {
        const key = signature(f);
        let g = groups.get(key);
        if (!g) { g = { key, kind: f.kind, severity: f.severity, sample: f, findings: 0, instances: 0, screens: new Set(), themes: new Set(), worst: f.ratio }; groups.set(key, g); }
        g.findings++; g.instances += f.count || 1; g.screens.add(f.screen); g.themes.add(f.theme);
        if (rank[f.severity] < rank[g.severity]) g.severity = f.severity;
        if (f.ratio != null && (g.worst == null || f.ratio < g.worst)) g.worst = f.ratio;
    }
    const sorted = [...groups.values()].sort((a, b) => rank[a.severity] - rank[b.severity] || b.screens.size - a.screens.size || b.instances - a.instances);
    const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
    const groupTable = (title, list, limit) => {
        lines.push(`### ${title}`, '', `${list.length} groups${list.length > limit ? `, the first ${limit} shown` : ''}. One fix to the named class, token or component should clear every finding in a group.`, '',
            '| # | Sev | Screens | Times | Colours (text / background) | Ratio / need | Element | Example | Example screens | Likely source |', '|---:|---|---:|---:|---|---|---|---|---|---|');
        list.slice(0, limit).forEach((g, i) => {
            const f = g.sample, w = f.where || {};
            const el = `<${w.tag || '?'}> ${w.colorClasses || (w.classes || '').split(' ').slice(0, 5).join(' ')}${w.inlineStyle ? ` style="${w.inlineStyle.slice(0, 70)}"` : ''}${w.bgClasses || w.bgInline ? ` · on: ${(w.bgClasses || w.bgInline).slice(0, 70)}` : ''}`;
            lines.push(`| ${i + 1} | ${g.severity} | ${g.screens.size} | ${g.instances} | ${f.fg || ''}${f.bg ? ' / ' + f.bg : ''} | ${g.worst != null ? g.worst : ''}${f.required ? ' / ' + f.required : ''} | ${cell(el)} | ${cell(f.text.slice(0, 50))}${f.note ? ` (${cell(f.note.slice(0, 70))})` : ''} | ${[...g.screens].slice(0, 3).join(', ')} (${[...g.themes].join('+')}) | ${cell(likelySource(f))} |`);
        });
        lines.push('');
    };
    lines.push('## Findings grouped by root cause', '', 'Same kind + same text and background colour + same colour classes = one group (touch targets: same element classes and size; layout: same element classes).', '');
    const visual = sorted.filter((g) => ['contrast', 'placeholder', 'icon', 'chart', 'invisible'].includes(g.kind));
    // The same failing colour, whatever it sits on: the shortest list of things to change.
    const paints = new Map();
    for (const f of findings) {
        if (!['contrast', 'icon'].includes(f.kind) || f.severity === 'low' || f.ratio == null) continue;
        const token = paintToken(f);
        const key = `${token} | ${f.theme}`;
        const p = paints.get(key) || { token, theme: f.theme, screens: new Set(), times: 0, worst: 99, high: 0, bgs: new Map(), sample: f };
        p.screens.add(f.screen); p.times += f.count || 1; p.worst = Math.min(p.worst, f.ratio); if (f.severity === 'high') p.high++;
        p.bgs.set(f.bg, (p.bgs.get(f.bg) || 0) + 1);
        paints.set(key, p);
    }
    const paintList = [...paints.values()].sort((x, y) => y.screens.size - x.screens.size || y.times - x.times);
    lines.push('### Text and icon colours that fail most often', '', `${paintList.length} colours${paintList.length > 45 ? ', the first 45 shown' : ''}. Each row is one text or icon colour as the source names it (a class, or an inline colour) in one theme, with the backgrounds it fails on. "inherited" means the element sets no colour of its own.`, '',
        '| # | Text or icon colour | Theme | Screens | Times | Worst ratio | High findings | Backgrounds it fails on (most common) | Example | Likely source |', '|---:|---|---|---:|---:|---:|---:|---|---|---|');
    paintList.slice(0, 45).forEach((p, i) => {
        const bgs = [...p.bgs.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([bg, n]) => `${bg} (${n})`).join(', ');
        lines.push(`| ${i + 1} | ${cell(p.token)} | ${p.theme} | ${p.screens.size} | ${p.times} | ${p.worst} | ${p.high} | ${bgs} | ${cell(p.sample.text.slice(0, 36))} (${[...p.screens].slice(0, 2).join(', ')}) | ${cell(likelySource(p.sample))} |`);
    });
    lines.push('');
    const urgent = visual.filter((g) => g.severity !== 'low');
    const widespread = [...urgent].sort((x, y) => y.screens.size - x.screens.size || rank[x.severity] - rank[y.severity] || y.instances - x.instances);
    groupTable('Colour and visibility: the most widespread problems (high and medium), by number of screens', widespread, 70);
    const listed = new Set(widespread.slice(0, 70));
    groupTable('Colour and visibility: unreadable (high) problems not listed above', urgent.filter((g) => g.severity === 'high' && !listed.has(g)), 60);
    groupTable('Colour and visibility: low severity (borderline contrast, faint cards and dividers, unknown backgrounds)', visual.filter((g) => g.severity === 'low'), 25);
    groupTable('Native controls', sorted.filter((g) => g.kind === 'native-control'), 30);
    groupTable('Layout (sideways scroll, text off the screen or outside its card, clipped, overlapping)', sorted.filter((g) => ['overflow', 'clipped', 'overlap'].includes(g.kind)), 60);
    groupTable('Touch targets below 48 px', sorted.filter((g) => g.kind === 'touch-target'), 50);
    groupTable('Errors', sorted.filter((g) => g.kind === 'error'), 40);

    // Worst screens
    const perScreen = new Map();
    for (const f of findings) { const s = perScreen.get(f.screen) || { name: f.name, route: f.route, high: 0, medium: 0, low: 0 }; s[f.severity]++; perScreen.set(f.screen, s); }
    const worstScreens = [...perScreen.entries()].map(([slug, s]) => ({ slug, ...s, score: s.high * 10 + s.medium * 3 + s.low })).sort((a, b) => b.score - a.score).slice(0, 30);
    lines.push('## The 30 worst screens', '', 'Score = 10 × high + 3 × medium + low, over every theme, state, language and text size.', '', '| # | Screen | Route | High | Medium | Low |', '|---:|---|---|---:|---:|---:|',
        ...worstScreens.map((s, i) => `| ${i + 1} | ${cell(s.name)} | \`${s.route}\` | ${s.high} | ${s.medium} | ${s.low} |`), '');

    // Failures
    const failed = screenLog.filter((s) => !s.ok && s.kind !== 'overlay');
    lines.push('## Screens that failed to render', '', ...(failed.length ? failed.map((s) => `- ${s.name} (\`${s.route}\`, ${s.theme}, ${s.state}, ${s.lang}): ${s.notes.join('; ')}`) : ['None: every screen rendered in every pass.']), '');
    const redirected = screenLog.filter((s) => s.ok && s.endPath && s.endPath !== s.route.split('?')[0]);
    if (redirected.length) lines.push('### Screens that opened somewhere else', '', ...[...new Set(redirected.map((s) => `- \`${s.route}\` (${s.state}) showed \`${s.endPath}\``))], '');
    lines.push('## Overlays that could not be opened', '', ...(overlaysNotOpened.length ? overlaysNotOpened.map((o) => `- ${o.overlay} (${o.theme}): ${o.reason}`) : ['None: every listed overlay opened in every theme.']), '');
    if (meta.seedChecks) lines.push('## Sample data check', '', 'Each seeded record must show on its screen (dark theme, English):', '', ...meta.seedChecks.map((c) => `- ${c.ok ? 'shown' : '**NOT SHOWN**'}: ${c.what} on \`${c.route}\``), '');

    // Native controls and charts seen
    lines.push('## Native controls found', '', `\`color-scheme\` on \`:root\`: ${[...rootSchemes].join(', ') || 'not read'}.`, '', '| Control | Found | Visible | Screens | color-scheme seen | accent-color seen |', '|---|---:|---:|---:|---|---|',
        ...[...controlsSeen.entries()].map(([type, r]) => `| ${type} | ${r.count} | ${r.shown} | ${r.screens.size} | ${[...r.schemes].join('; ')} | ${[...r.accents].slice(0, 4).join('; ')} |`), '');
    const methods = {};
    for (const c of chartsSeen) methods[c.method] = (methods[c.method] || 0) + 1;
    lines.push('## Charts', '', `${chartsSeen.length} canvas charts measured (${Object.entries(methods).map(([m, n]) => `${n} × ${m}`).join(', ') || 'none'}). Chart text is drawn on a canvas, so colours were read from the chart.js instance behind each canvas (legend label colour, axis tick colour, tooltip colours, dataset colours) and compared with the card behind the canvas; pixels were not sampled.`, '',
        `Screens with charts: ${[...new Set(chartsSeen.map((c) => c.screen))].join(', ') || 'none'}.`, '');

    lines.push('## Not covered here', '', 'For the Android emulator pass:', '', ...NOT_COVERED.map((n) => `- ${n}`), ...(overlaysNotOpened.length ? [`- Overlays the script could not open (listed above): ${[...new Set(overlaysNotOpened.map((o) => o.overlay))].join(', ')}.`] : []), '');
    lines.push('## How it was measured', '',
        '- Text: computed `color` (alpha and every ancestor\'s `opacity` applied) against the background found by compositing ancestor `background-color`s down to an opaque colour; a gradient ancestor counts with its worst colour stop; gradient text uses its stops as the text colour; a background image is reported as unknown (low).',
        '- Required ratio: 4.5:1, or 3:1 for text of 24 px and above (18.66 px and above when bold). Icons 3:1. Placeholders 4.5:1. Disabled controls are exempt unless below 1.5:1.',
        '- Overlap: boxes of two text elements crossing by more than 2 px both ways, and by at least 30% of the smaller line height (neighbouring lines with a tight line height touch by a few pixels and are not counted).',
        '- Layout: at 360 px wide. Telugu and 1.3× text passes repeat only the layout checks (sideways scroll, clipped, overlapping, text outside its card).',
        '- CSS animations and transitions are forced to their end state and the clock is pinned to 16 Nov 2026 so that two runs can be compared.', '');
    return { text: lines.join('\n'), tally, total, notAllowed, groups: sorted };
}

// ── run ─────────────────────────────────────────────────────────────────────
async function main() {
    let startedAt = Date.now();
    const inventory = writeInventory();
    for (const p of inventory.problems) console.log(`inventory problem: ${p}`);
    // --only a,b,=slug: any of the words (route, slug or name contains it); "=slug" matches that slug exactly.
    const ONLY_LIST = String(ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);
    const match = (item) => !ONLY_LIST.length || ONLY_LIST.some((o) => (o.startsWith('=') ? item.slug === o.slice(1) : item.route.includes(o) || item.slug.includes(o) || item.name.toLowerCase().includes(o.toLowerCase())));
    const screens = inventory.screens.filter(match);
    const overlays = OVERLAYS.filter((o) => match({ route: o.route, slug: `overlay-${o.slug}`, name: o.name }));
    if (!screens.length && !overlays.length) throw new Error(`nothing matches --only ${ONLY}`);
    fs.mkdirSync(OUT, { recursive: true });

    // Work units: one browser profile each.
    const units = [];
    const chunk = (list, size) => { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; };
    for (const theme of THEMES) for (const state of ['empty', 'results']) {
        const pass = { theme, state, lang: 'en', fontScale: !CI && LAYOUT_THEMES.includes(theme) && state === 'results' };
        const tasks = [
            ...screens.filter((s) => s.states.includes(state)).map((screen) => ({ type: 'screen', screen })),
            ...overlays.filter((o) => o.state === state && !o.profile).map((overlay) => ({ type: 'overlay', overlay })),
        ];
        for (const part of chunk(tasks, 34)) units.push({ label: `${theme}/${state}`, profile: { theme, lang: 'en', seeded: state === 'results' }, pass, tasks: part });
        for (const overlay of overlays.filter((o) => o.state === state && o.profile)) units.push({ label: `${theme}/${state}/${overlay.slug}`, profile: { theme, lang: 'en', seeded: state === 'results', ...overlay.profile }, pass, tasks: [{ type: 'overlay', overlay }] });
    }
    for (const layoutTheme of LAYOUT_THEMES) {
        const tePass = { theme: layoutTheme, state: 'results', lang: 'te', layoutOnly: true };
        for (const part of chunk(screens.filter((s) => s.states.includes('results')).map((screen) => ({ type: 'screen', screen })), 34)) units.push({ label: `${layoutTheme}/results/te`, profile: { theme: layoutTheme, lang: 'te', seeded: true }, pass: tePass, tasks: part });
    }
    units.sort((a, b) => b.tasks.length - a.tasks.length);

    const meta = { date: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', mode: CI ? 'ci (no screenshots)' : SHOTS ? 'full' : 'full, no screenshots', screens: screens.length, overlays: overlays.length };
    console.log(`UI audit: ${screens.length} screens, ${overlays.length} overlays, themes ${THEMES.join('+')}, ${units.length} work units, ${JOBS} at a time → ${path.relative(ROOT, OUT)}`);

    await withBrowserLock(async () => {
        const beat = setInterval(() => { try { const now = new Date(); fs.utimesSync(LOCK_DIR, now, now); } catch { /* ignore */ } }, 4 * 60_000);
        startedAt = Date.now();   // the wait for another browser test is not part of this run
        const server = await startServer(PORT);
        const browser = await chromium.launch({ channel: 'chrome', headless: true });
        try {
            const statics = await staticRoutes(server.base, [...new Set(screens.map((s) => s.route))]);
            if (statics.size) console.log(`opened from inside the app (the server answers these with a website page): ${[...statics].join(', ')}`);

            // The sample data must show before it is trusted.
            if (!ONLY) {
                const prof = await newProfile(browser, { theme: 'dark', lang: 'en', seeded: true });
                meta.seedChecks = [];
                for (const c of SEED_CHECKS) {
                    let ok = false;
                    try { await open(prof.page, server.base, c.route); ok = c.text.test(await prof.page.evaluate(() => document.body.innerText)); } catch { /* not shown */ }
                    meta.seedChecks.push({ route: c.route, what: c.what, ok });
                    if (!ok) console.log(`  sample data NOT shown: ${c.what} on ${c.route}`);
                }
                await prof.context.close();
            }

            const queue = [...units];
            let done = 0;
            const worker = async () => {
                for (let unit = queue.shift(); unit; unit = queue.shift()) {
                    const t0 = Date.now();
                    let prof = await newProfile(browser, unit.profile);
                    for (const task of unit.tasks) {
                        if (prof.page.isClosed()) prof = await newProfile(browser, unit.profile);
                        if (task.type === 'screen') await runScreen(prof, server.base, task.screen, unit.pass, statics);
                        else await runOverlay(prof, server.base, task.overlay, unit.pass);
                    }
                    await prof.context.close().catch(() => {});
                    done++;
                    console.log(`  [${done}/${units.length}] ${unit.label}: ${unit.tasks.length} in ${Math.round((Date.now() - t0) / 1000)} s`);
                }
            };
            await Promise.all(Array.from({ length: Math.min(JOBS, units.length) }, worker));
        } finally {
            clearInterval(beat);
            await browser.close().catch(() => {});
            await server.stop();
        }
    }, 'qa-ui-audit');

    // Native dialogs and native date/time inputs in the source: a screen may only show them after a tap
    // the audit does not make, and a browser's confirm()/alert() box cannot be themed at all.
    if (!ONLY) {
        for (const { file, lines } of loadSources()) {
            lines.forEach((line, i) => {
                if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
                const dialog = /(?:window\.|[^.\w])(confirm|alert|prompt)\(/.exec(line);
                const input = /type=["'](date|time|datetime-local|month|week)["']/.exec(line);
                const hit = dialog ? `browser ${dialog[1]}() box used (cannot follow the app theme)` : input ? `native ${input[1]} input in the source` : '';
                if (!hit) return;
                findings.push({ screen: '(source scan)', name: 'Source scan', route: `${file}:${i + 1}`, theme: 'both', state: '-', lang: 'en', scale: 1, kind: 'native-control', severity: 'medium', text: hit, fg: '', bg: '', ratio: null, required: null,
                    where: { tag: '', classes: '', inlineStyle: '', componentHint: `${file}:${i + 1} ${line.trim().slice(0, 110)}` }, rect: [0, 0, 0, 0], count: 1, note: `${file}:${i + 1}` });
            });
        }
    }

    // The page scrollbar note is one fact about the whole app, not one per screen.
    for (const theme of THEMES) {
        const same = findings.filter((f) => f.kind === 'native-control' && f.theme === theme && f.text.startsWith('page scrollbar'));
        if (same.length > 1) {
            const keep = { ...same[0], screen: '(every screen)', name: 'Every scrolling screen', route: '*', count: same.length };
            for (const f of same) findings.splice(findings.indexOf(f), 1);
            findings.push(keep);
        }
    }
    findings.sort((a, b) => rank[a.severity] - rank[b.severity] || a.screen.localeCompare(b.screen) || a.theme.localeCompare(b.theme));

    const seconds = Math.round((Date.now() - startedAt) / 1000);
    meta.duration = `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
    meta.screenshots = screenLog.filter((s) => s.shot).length;
    const allow = loadAllow();
    const summary = buildSummary(meta, allow);
    fs.writeFileSync(path.join(OUT, 'summary.md'), summary.text);
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({
        meta: { ...meta, rootSchemes: [...rootSchemes], themes: THEMES, viewport: VIEWPORT, fontScale: FONT_SCALE, out: path.relative(ROOT, OUT).replace(/\\/g, '/'), totals: summary.total, byKind: summary.tally, notAllowed: summary.notAllowed.length },
        overlaysNotOpened, screens: screenLog.sort((a, b) => a.slug.localeCompare(b.slug)), charts: chartsSeen, findings,
    }));

    console.log(`\n${'kind'.padEnd(16)}${'high'.padStart(6)}${'medium'.padStart(8)}${'low'.padStart(6)}`);
    for (const [k, v] of Object.entries(summary.tally)) console.log(`${k.padEnd(16)}${String(v.high).padStart(6)}${String(v.medium).padStart(8)}${String(v.low).padStart(6)}`);
    console.log(`${'all'.padEnd(16)}${String(summary.total.high).padStart(6)}${String(summary.total.medium).padStart(8)}${String(summary.total.low).padStart(6)}`);
    const failed = screenLog.filter((s) => !s.ok);
    console.log(`\n${screenLog.length} screen visits, ${meta.screenshots} screenshots, ${failed.filter((s) => s.kind !== 'overlay').length} screens failed, ${overlaysNotOpened.length} overlays not opened, ${meta.duration}`);
    console.log(`report: ${path.relative(ROOT, path.join(OUT, 'report.json'))} · summary: ${path.relative(ROOT, path.join(OUT, 'summary.md'))}`);
    if (CI) {
        console.log(`\nhigh or medium findings not in the allow-list: ${summary.notAllowed.length}`);
        for (const g of summary.groups.filter((g) => g.severity !== 'low').slice(0, 12)) console.log(`  ${g.severity.padEnd(7)}${String(g.screens.size).padStart(4)} screens  ${g.key.slice(0, 110)}`);
        if (summary.notAllowed.length) { console.log('\nFAIL: fix these or add them to scripts/ui-audit/allow.json with a reason'); process.exitCode = 1; } else console.log('\nPASS');
    }
}

main().catch((err) => { console.error(err); process.exit(1); });
