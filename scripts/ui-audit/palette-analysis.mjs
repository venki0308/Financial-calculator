#!/usr/bin/env node
/**
 * FinCalix UI audit: the numbers behind release-evidence/ui-audit/palette-analysis.md.
 *
 *   node scripts/ui-audit/palette-analysis.mjs            print every table
 *   node scripts/ui-audit/palette-analysis.mjs --write    fill scripts/ui-audit/palette-analysis.src.md
 *                                                         ({{gen:name}} markers) and write
 *                                                         release-evidence/ui-audit/palette-analysis.md
 *   node scripts/ui-audit/palette-analysis.mjs --search   search a 6-colour chart palette per theme
 *
 * What is computed (nothing is estimated):
 *   - WCAG 2.1 contrast ratio (relative luminance, sRGB)
 *   - colour-blind simulation: Machado, Oliveira and Fernandes (2009) matrices, severity 1.0,
 *     applied in linear RGB, for protanopia and deuteranopia
 *   - colour difference: CIEDE2000 (self-checked against a published pair on start-up)
 *   - shape census: Tailwind classes counted in src/pages and src/components
 *
 * Plain Node, no dependencies. Read-only for src/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const argv = process.argv.slice(2);

/* ───────────────────────── colour maths ───────────────────────── */
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
const toHex = ([r, g, b]) => '#' + hex2(r) + hex2(g) + hex2(b);
const lin = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const unlin = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const luminance = (hex) => { const [r, g, b] = rgbOf(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const la = luminance(a); const lb = luminance(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
/** colour `fg` at opacity `alpha` painted over `bg` */
const over = (fg, alpha, bg) => { const f = rgbOf(fg); const b = rgbOf(bg); return toHex(f.map((v, i) => v * alpha + b[i] * (1 - alpha))); };

const CVD = {
    protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};
function simulate(hex, kind) {
    if (kind === 'normal') return hex;
    const v = rgbOf(hex).map(lin);
    const m = CVD[kind];
    return toHex(m.map((row) => unlin(Math.max(0, Math.min(1, row[0] * v[0] + row[1] * v[1] + row[2] * v[2])))));
}
function lab(hex) {
    const [r, g, b] = rgbOf(hex).map(lin);
    const xyz = [
        (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047,
        0.2126729 * r + 0.7151522 * g + 0.072175 * b,
        (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883,
    ].map((t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116));
    return [116 * xyz[1] - 16, 500 * (xyz[0] - xyz[1]), 200 * (xyz[1] - xyz[2])];
}
function deltaE00([L1, a1, b1], [L2, a2, b2]) {
    const rad = Math.PI / 180;
    const avgC = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
    const G = 0.5 * (1 - Math.sqrt(avgC ** 7 / (avgC ** 7 + 25 ** 7)));
    const a1p = a1 * (1 + G);
    const a2p = a2 * (1 + G);
    const C1p = Math.hypot(a1p, b1);
    const C2p = Math.hypot(a2p, b2);
    const h1p = C1p === 0 ? 0 : (Math.atan2(b1, a1p) / rad + 360) % 360;
    const h2p = C2p === 0 ? 0 : (Math.atan2(b2, a2p) / rad + 360) % 360;
    let dhp = h2p - h1p;
    if (C1p * C2p === 0) dhp = 0;
    else if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
    const dLp = L2 - L1;
    const dCp = C2p - C1p;
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
    const avgL = (L1 + L2) / 2;
    const avgCp = (C1p + C2p) / 2;
    let avgH = h1p + h2p;
    if (C1p * C2p !== 0) avgH = Math.abs(h1p - h2p) <= 180 ? avgH / 2 : avgH < 360 ? (avgH + 360) / 2 : (avgH - 360) / 2;
    const T = 1 - 0.17 * Math.cos((avgH - 30) * rad) + 0.24 * Math.cos(2 * avgH * rad) + 0.32 * Math.cos((3 * avgH + 6) * rad) - 0.2 * Math.cos((4 * avgH - 63) * rad);
    const dTheta = 30 * Math.exp(-(((avgH - 275) / 25) ** 2));
    const Rc = 2 * Math.sqrt(avgCp ** 7 / (avgCp ** 7 + 25 ** 7));
    const Sl = 1 + (0.015 * (avgL - 50) ** 2) / Math.sqrt(20 + (avgL - 50) ** 2);
    const Sc = 1 + 0.045 * avgCp;
    const Sh = 1 + 0.015 * avgCp * T;
    const Rt = -Math.sin(2 * dTheta * rad) * Rc;
    return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}
// Self-check: Sharma, Wu and Dalal (2005) test pair 1 must give 2.0425.
{
    const check = deltaE00([50, 2.6772, -79.7751], [50, 0, -82.7485]);
    if (Math.abs(check - 2.0425) > 0.001) throw new Error(`CIEDE2000 self-check failed: ${check}`);
    if (Math.abs(contrast('#FFFFFF', '#000000') - 21) > 0.001) throw new Error('contrast self-check failed');
}
const dE = (a, b, kind = 'normal') => deltaE00(lab(simulate(a, kind)), lab(simulate(b, kind)));
const KINDS = ['normal', 'deutan', 'protan'];
const HARD = 12; // below this two fills look the same
const WEAK = 20; // below this they need a second cue (label, pattern, order)

/* ───────────────────────── theme values, read from the source ───────────────────────── */
function cssBlock(css, selectorRe) {
    const out = {};
    for (const block of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = block[1].trim().split('\n').pop().trim();
        if (!selectorRe.test(selector)) continue;
        for (const d of block[2].matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) out[d[1]] = d[2].toUpperCase();
    }
    return out;
}
const css = read('src/index.css');
const VARS = { light: cssBlock(css, /^:root$/), dark: cssBlock(css, /^\.dark$/) };
const COLOR_VARS = { light: cssBlock(css, /^html\.light$/), dark: cssBlock(css, /^html\.dark$/) };
function tsObject(text, re) {
    const m = re.exec(text);
    const out = {};
    if (m) for (const p of m[1].matchAll(/(\w+)\s*:\s*'(#[0-9a-fA-F]{6})'/g)) out[p[1]] = p[2].toUpperCase();
    return out;
}
const coloursTs = read('src/theme/colors.ts');
const C = { dark: tsObject(coloursTs, /darkColors\s*=\s*\{([^}]*)\}/), light: tsObject(coloursTs, /lightColors\s*=\s*\{([^}]*)\}/) };
const expenseTs = read('src/theme/expenseTheme.ts');
const E = { light: tsObject(expenseTs, /\blight\s*:\s*\{([^}]*)\}/), dark: tsObject(expenseTs, /\bdark\s*:\s*\{([^}]*)\}/) };
/** html.light .text-slate-500 { color: ... !important } and friends */
const LIGHT_TEXT_PATCH = {};
for (const m of css.matchAll(/html\.light\s+\.(text-slate-\d+)\s*\{\s*color:\s*([^;!]+)/g)) {
    const v = m[2].trim();
    const viaVar = /var\((--[\w-]+)\)/.exec(v);
    LIGHT_TEXT_PATCH[m[1]] = (viaVar ? COLOR_VARS.light[viaVar[1]] : v).toUpperCase();
}

const TW = {
    slate: 'f8fafc f1f5f9 e2e8f0 cbd5e1 94a3b8 64748b 475569 334155 1e293b 0f172a 020617',
    gray: 'f9fafb f3f4f6 e5e7eb d1d5db 9ca3af 6b7280 4b5563 374151 1f2937 111827 030712',
    red: 'fef2f2 fee2e2 fecaca fca5a5 f87171 ef4444 dc2626 b91c1c 991b1b 7f1d1d 450a0a',
    orange: 'fff7ed ffedd5 fed7aa fdba74 fb923c f97316 ea580c c2410c 9a3412 7c2d12 431407',
    amber: 'fffbeb fef3c7 fde68a fcd34d fbbf24 f59e0b d97706 b45309 92400e 78350f 451a03',
    yellow: 'fefce8 fef9c3 fef08a fde047 facc15 eab308 ca8a04 a16207 854d0e 713f12 422006',
    green: 'f0fdf4 dcfce7 bbf7d0 86efac 4ade80 22c55e 16a34a 15803d 166534 14532d 052e16',
    emerald: 'ecfdf5 d1fae5 a7f3d0 6ee7b7 34d399 10b981 059669 047857 065f46 064e3b 022c22',
    teal: 'f0fdfa ccfbf1 99f6e4 5eead4 2dd4bf 14b8a6 0d9488 0f766e 115e59 134e4a 042f2e',
    cyan: 'ecfeff cffafe a5f3fc 67e8f9 22d3ee 06b6d4 0891b2 0e7490 155e75 164e63 083344',
    sky: 'f0f9ff e0f2fe bae6fd 7dd3fc 38bdf8 0ea5e9 0284c7 0369a1 075985 0c4a6e 082f49',
    blue: 'eff6ff dbeafe bfdbfe 93c5fd 60a5fa 3b82f6 2563eb 1d4ed8 1e40af 1e3a8a 172554',
    indigo: 'eef2ff e0e7ff c7d2fe a5b4fc 818cf8 6366f1 4f46e5 4338ca 3730a3 312e81 1e1b4b',
    violet: 'f5f3ff ede9fe ddd6fe c4b5fd a78bfa 8b5cf6 7c3aed 6d28d9 5b21b6 4c1d95 2e1065',
    purple: 'faf5ff f3e8ff e9d5ff d8b4fe c084fc a855f7 9333ea 7e22ce 6b21a8 581c87 3b0764',
    pink: 'fdf2f8 fce7f3 fbcfe8 f9a8d4 f472b6 ec4899 db2777 be185d 9d174d 831843 500724',
    rose: 'fff1f2 ffe4e6 fecdd3 fda4af fb7185 f43f5e e11d48 be123c 9f1239 881337 4c0519',
};
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const tw = (name) => {
    if (name === 'white') return '#FFFFFF';
    if (name === 'black') return '#000000';
    const [family, shade] = name.split('-');
    return '#' + TW[family].split(' ')[SHADES.indexOf(+shade)].toUpperCase();
};
const BRAND = { 'brand-green': '#10B981', 'brand-blue': '#3B82F6', 'brand-gold': '#F59E0B', 'brand-purple': '#8B5CF6', 'brand-red': '#EF4444' };
const colourOfClass = (name) => BRAND[name] || tw(name);

/* ───────────────────────── table helpers ───────────────────────── */
const r2 = (n) => n.toFixed(2);
const verdict = (ratio) => (ratio >= 4.5 ? 'pass' : ratio >= 3 ? '**large only**' : '**FAIL**');
const cell = (fg, bg) => { const k = contrast(fg, bg); return `${r2(k)} ${verdict(k)}`; };
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

/* ───────────────────────── class counts from hex-report ───────────────────────── */
let report = null;
function hexReport() {
    if (!report) report = JSON.parse(execFileSync(process.execPath, [path.join(HERE, 'hex-report.mjs'), '--json', '--no-write'], { maxBuffer: 256 * 1024 * 1024, encoding: 'utf8' }));
    return report;
}
function classCount(name) {
    const t = hexReport().tailwindClasses;
    const all = { ...t.palette, ...t.custom, ...t.token, ...t.basic };
    return { plain: all[name] || 0, dark: all['dark:' + name] || 0 };
}

/* ───────────────────────── 1. token text on token backgrounds ───────────────────────── */
function secTokens() {
    const out = [];
    for (const theme of ['light', 'dark']) {
        const v = VARS[theme];
        const rows = [];
        const pair = (fgName, bgName, note = '') => rows.push([`\`${fgName}\` ${v[fgName]}`, `\`${bgName}\` ${v[bgName]}`, cell(v[fgName], v[bgName]), note]);
        for (const bg of ['--background', '--card', '--muted']) pair('--foreground', bg);
        for (const bg of ['--background', '--card', '--muted']) pair('--muted-foreground', bg);
        pair('--primary', '--background', 'links, active text');
        pair('--primary', '--card', 'links, active text');
        pair('--primary-foreground', '--primary', 'label on a primary button');
        pair('--destructive', '--background', 'error text');
        pair('--destructive', '--card', 'error text');
        pair('--destructive-foreground', '--destructive', 'label on a delete button');
        pair('--success', '--background', 'positive amount as text');
        pair('--success', '--card', 'positive amount as text');
        pair('--success-foreground', '--success', 'label on a success button');
        pair('--warning', '--background', 'warning text');
        pair('--warning', '--card', 'warning text');
        pair('--warning-foreground', '--warning', 'label on a warning button');
        pair('--secondary-foreground', '--secondary');
        pair('--accent-foreground', '--accent');
        rows.push([`\`--border\` ${v['--border']}`, `\`--card\` ${v['--card']}`, `${r2(contrast(v['--border'], v['--card']))} (not text)`, 'card and input outline; 3.0 applies only where the border alone shows a control']);
        out.push(`**CSS variables, ${theme} theme** (\`${theme === 'light' ? ':root' : '.dark'}\` in src/index.css; classes \`bg-card\`, \`text-muted-foreground\` ...)`, '', table(['Text', 'Background', 'Ratio', 'Used for'], rows), '');
    }
    for (const theme of ['light', 'dark']) {
        const c = C[theme];
        const rows = [];
        for (const fg of ['text', 'textSecondary', 'textMuted']) for (const bg of ['bg', 'card', 'inputBg']) rows.push([`\`c.${fg}\` ${c[fg]}`, `\`c.${bg}\` ${c[bg]}`, cell(c[fg], c[bg])]);
        rows.push([`\`c.border\` ${c.border}`, `\`c.card\` ${c.card}`, `${r2(contrast(c.border, c.card))} (not text)`]);
        out.push(`**src/theme/colors.ts, ${theme} theme** (\`useAppColors()\`; the same values as \`--color-*\` in index.css)`, '', table(['Text', 'Background', 'Ratio'], rows), '');
    }
    for (const theme of ['light', 'dark']) {
        const e = E[theme];
        const rows = [];
        for (const fg of ['textPrimary', 'textSecondary', 'textMuted']) for (const bg of ['bgPrimary', 'bgCard', 'bgCardElevated']) rows.push([`\`${fg}\` ${e[fg]}`, `\`${bg}\` ${e[bg]}`, cell(e[fg], e[bg])]);
        for (const [fg, tint] of [['accentIncome', 'bgIncome'], ['accentExpense', 'bgExpense'], ['accentInvestment', 'bgInvestment']]) {
            rows.push([`\`${fg}\` ${e[fg]}`, `\`bgCard\` ${e.bgCard}`, cell(e[fg], e.bgCard)]);
            rows.push([`\`${fg}\` ${e[fg]}`, `\`${tint}\` ${e[tint]}`, cell(e[fg], e[tint])]);
            rows.push(['white label', `\`${fg}\` ${e[fg]} as a button`, cell('#FFFFFF', e[fg])]);
        }
        rows.push([`\`accentGold\` ${e.accentGold}`, `\`bgCard\` ${e.bgCard}`, cell(e.accentGold, e.bgCard)]);
        rows.push([`\`accentPrimary\` ${e.accentPrimary}`, `\`bgCard\` ${e.bgCard}`, cell(e.accentPrimary, e.bgCard)]);
        rows.push(['white label', `\`accentPrimary\` ${e.accentPrimary} as a button`, cell('#FFFFFF', e.accentPrimary)]);
        out.push(`**src/theme/expenseTheme.ts, ${theme} theme** (expense tracker)`, '', table(['Text', 'Background', 'Ratio'], rows), '');
    }
    return out.join('\n');
}

/* ───────────────────────── 2. hard-coded text colours on the real backgrounds ───────────────────────── */
const BG = { lightCard: '#FFFFFF', lightPage: '#F8FAFC', lightMuted: '#F1F5F9', darkCard: '#1E293B', darkPage: '#0F172A' };
const TEXT_CLASSES = [
    'brand-green', 'emerald-500', 'emerald-600', 'emerald-700', 'emerald-400', 'green-500', 'green-600', 'green-400',
    'red-500', 'red-600', 'red-400', 'rose-500',
    'amber-500', 'amber-600', 'amber-700', 'amber-400', 'brand-gold', 'orange-500', 'orange-400', 'yellow-400',
    'brand-blue', 'blue-500', 'blue-600', 'blue-400', 'sky-400',
    'brand-purple', 'violet-500', 'violet-600', 'violet-400', 'indigo-600', 'indigo-500', 'indigo-400',
    'slate-900', 'slate-700', 'slate-600', 'slate-500', 'slate-400', 'slate-300', 'gray-500', 'gray-400',
];
function secHardcodedText() {
    const rows = [];
    for (const name of TEXT_CLASSES) {
        const n = classCount('text-' + name);
        const hex = colourOfClass(name);
        const patch = LIGHT_TEXT_PATCH['text-' + name];
        const lightHex = patch || hex;
        rows.push([
            `\`text-${name}\``,
            hex + (patch ? ` (light theme: ${patch} by index.css)` : ''),
            `${n.plain} / ${n.dark}`,
            cell(lightHex, BG.lightCard), cell(lightHex, BG.lightPage), cell(hex, BG.darkCard), cell(hex, BG.darkPage),
        ]);
    }
    const a = table(['Class', 'Colour', 'Uses (plain / `dark:`)', 'on white card', 'on light page #F8FAFC', 'on dark card #1E293B', 'on dark page #0F172A'], rows);
    const styleText = hexReport().occurrences.filter((o) => o.usage === 'style:text' && o.colour && o.scope === 'ui');
    const counts = {};
    for (const o of styleText) counts[o.colour] = (counts[o.colour] || 0) + 1;
    const rows2 = Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 16)
        .map(([hex, n]) => [`\`${hex}\``, n, cell(hex, BG.lightCard), cell(hex, BG.lightPage), cell(hex, BG.darkCard), cell(hex, BG.darkPage)]);
    const b = table(['Inline `style={{ color }}`', 'Uses', 'on white card', 'on light page', 'on dark card', 'on dark page'], rows2);
    const nav = table(['Bottom navigation (Layout.tsx)', 'Text', 'Background', 'Ratio'], [
        ['active tab, dark', '#4F46E5 (`dark:text-[#4F46E5]`)', '#0F172A', cell('#4F46E5', '#0F172A')],
        ['active tab, light', '#4F46E5 (`text-indigo-600`)', '#FFFFFF', cell('#4F46E5', '#FFFFFF')],
        ['inactive tab, light', `${LIGHT_TEXT_PATCH['text-slate-500']} (\`text-slate-500\` after the index.css patch)`, '#FFFFFF', cell(LIGHT_TEXT_PATCH['text-slate-500'], '#FFFFFF')],
        ['inactive tab, dark', '#94A3B8', '#0F172A', cell('#94A3B8', '#0F172A')],
    ]);
    return [a, '', 'A plain class applies in both themes unless the same element also has a `dark:` class.', '', b, '', nav].join('\n');
}

/* ───────────────────────── 3. white text on gradients and solid fills ───────────────────────── */
const GRADIENTS = [
    ['violet-600 > indigo-600', 16, 'hero result card: Mortgage, Age, Compare, Home, Calculators, TrackerStartCard'],
    ['emerald-500 > teal-500', 8, 'LiveLoanStatus, LiveInvestmentTracker, InsuranceCompare, GlobalDisclaimerModal'],
    ['emerald-600 > teal-600', 4, 'AdvancedPPF, GlobalDisclaimerModal, Home'],
    ['emerald-500 > teal-600', 3, 'IncomeTax, Form16Tax, Home'],
    ['brand-green > emerald-500', 6, 'Property (3 cards), main buttons (3)'],
    ['#10B981 > #059669', 2, 'AdvancedMortgage (inline style)'],
    ['emerald-600 > green-500', 1, 'EMI'],
    ['green-500 > emerald-600', 1, 'BreakEven'],
    ['emerald-600 > teal-700', 2, 'Layout, WorldClock'],
    ['amber-500 > orange-500', 3, 'GoldLoan, Compare, AIFinancialAssistant'],
    ['amber-500 > orange-600', 1, 'Home'],
    ['red-500 > orange-500', 2, 'UpdateChecker, a main button'],
    ['red-500 > orange-600', 2, 'IncomeTax, Form16Tax'],
    ['orange-500 > pink-600', 1, 'Home'],
    ['blue-500 > indigo-600', 2, 'NPS, SIP'],
    ['blue-500 > indigo-500', 1, 'Compare'],
    ['blue-500 > cyan-600', 1, 'Home'],
    ['blue-600 > indigo-700', 1, 'CreditCardPayoff'],
    ['indigo-500 > purple-600', 2, 'FD, TwoWheeler'],
    ['indigo-500 > violet-600', 2, 'Overdraft, WorldClock'],
    ['indigo-500 > purple-500', 1, 'ShareableCard'],
    ['purple-500 > indigo-600', 1, 'SCSS'],
    ['violet-600 > purple-700', 1, 'UpdateChecker'],
    ['brand-purple > purple-600 > blue-600', 1, 'expenses/DashboardTab'],
    ['brand-purple > purple-600 > indigo-600', 1, 'expenses/SubscriptionsTab'],
    ['#8B5CF6 > #3B82F6', 1, 'inline style'],
    ['#8B5CF6 > #6366F1', 1, 'inline style'],
    ['#8B5CF6 > #10B981', 1, 'inline style (progress bar)'],
    ['pink-500 > rose-600', 1, 'SSY'],
    ['indigo-600 > violet-700', 1, 'WorldClock'],
    ['#4F46E5 > #4338CA', 1, 'WorldClock'],
];
const stopHex = (s) => (s.startsWith('#') ? s.toUpperCase() : colourOfClass(s));
function secGradients() {
    const rows = GRADIENTS.map(([name, n, where]) => {
        const stops = name.split(' > ').map(stopHex);
        const ratios = stops.map((s) => contrast('#FFFFFF', s));
        const worst = Math.min(...ratios);
        return [`\`${name}\``, n, stops.map((s, i) => `${s} ${r2(ratios[i])}`).join(', '), `${r2(worst)} ${verdict(worst)}`, where];
    });
    return table(['Gradient (white text on it)', 'Uses', 'White on each stop', 'Worst stop', 'Where'], rows);
}
/** class used as a solid fill (no /opacity), and how often the same class string also has text-white */
function solidUse(names) {
    let solid = 0;
    let withWhite = 0;
    const res = names.map((n) => new RegExp(`(?<![\\w:-])${n}(?![\\w/-])`));
    for (const f of tsxFiles()) {
        for (const m of f.text.matchAll(CLASS_ATTR)) {
            const cls = m[1] || m[2] || '';
            if (!res.some((re) => re.test(cls))) continue;
            solid++;
            if (/(?<![\w:-])text-white(?![\w/-])/.test(cls)) withWhite++;
        }
    }
    return `${solid} elements, ${withWhite} of them with \`text-white\` in the same class`;
}
function secSolid() {
    const fills = [
        ['bg-brand-green / bg-emerald-500', '#10B981', solidUse(['bg-brand-green', 'bg-emerald-500'])],
        ['bg-emerald-600', '#059669', 'possible replacement'],
        ['bg-emerald-700', '#047857', 'possible replacement'],
        ['bg-green-500 (`--success`, light)', '#22C55E', `${solidUse(['bg-green-500'])}; \`--success-foreground\` is white`],
        ['bg-brand-purple / bg-violet-500', '#8B5CF6', solidUse(['bg-brand-purple', 'bg-violet-500'])],
        ['bg-violet-600', '#7C3AED', `${solidUse(['bg-violet-600'])}; start of the hero gradient`],
        ['bg-primary (light)', VARS.light['--primary'], `${solidUse(['bg-primary'])}; label is \`--primary-foreground\` white`],
        ['bg-indigo-600', '#4F46E5', 'possible `--primary`'],
        ['bg-brand-blue / bg-blue-500', '#3B82F6', solidUse(['bg-brand-blue', 'bg-blue-500'])],
        ['bg-blue-600', '#2563EB', 'possible replacement'],
        ['bg-red-500 (`--destructive`, light)', '#EF4444', solidUse(['bg-red-500', 'bg-brand-red'])],
        ['bg-red-600', '#DC2626', 'possible replacement'],
        ['bg-amber-500 / bg-brand-gold (`--warning`, light)', '#F59E0B', solidUse(['bg-amber-500', 'bg-brand-gold'])],
        ['bg-amber-600', '#D97706', 'possible replacement'],
        ['bg-amber-700', '#B45309', 'possible replacement'],
    ];
    const rows = fills.map(([name, hex, note]) => [name, hex, cell('#FFFFFF', hex), cell('#0F172A', hex), note]);
    return table(['Solid fill', 'Colour', 'White label', 'Dark label #0F172A', 'Use'], rows);
}

/* ───────────────────────── 3b. light-only classes with no dark partner ───────────────────────── */
function secUnpaired() {
    const rules = [
        ['Dark text, no `dark:text-*` on the same element', /(?<![\w:-])text-(?:slate|gray|zinc|neutral|stone)-(?:700|800|900|950)(?![\w/-])|(?<![\w:-])text-black(?![\w/-])/, /dark:text-/],
        ['White or light grey fill, no `dark:bg-*`', /(?<![\w:-])bg-white(?![\w/-])|(?<![\w:-])bg-(?:slate|gray)-(?:50|100|200)(?![\w/-])/, /dark:bg-/],
        ['Pale tint fill (`bg-<colour>-50/100`), no `dark:bg-*`', /(?<![\w:-])bg-(?:emerald|green|amber|yellow|orange|red|rose|pink|blue|sky|indigo|violet|purple)-(?:50|100)(?![\w/-])/, /dark:bg-/],
        ['Light grey border, no `dark:border-*`', /(?<![\w:-])border-(?:slate|gray)-(?:100|200|300)(?![\w/-])/, /dark:border-/],
    ];
    const rows = [];
    for (const [label, re, partner] of rules) {
        const perFile = {};
        let total = 0;
        for (const f of tsxFiles()) {
            for (const m of f.text.matchAll(CLASS_ATTR)) {
                const cls = m[1] || m[2] || '';
                if (re.test(cls) && !partner.test(cls)) { total++; bump(perFile, short(f.name)); }
            }
        }
        rows.push([label, total, Object.keys(perFile).length, ranked(perFile).slice(0, 20).map(([k, v]) => `${k} ${v}`).join(', ')]);
    }
    return table(['Pattern (per element)', 'Elements', 'Files', 'Most in'], rows);
}

/* ───────────────────────── 4. tinted chips ───────────────────────── */
function secChips() {
    const families = [
        ['emerald', 'brand-green'], ['green', null], ['amber', 'brand-gold'], ['red', 'brand-red'], ['blue', 'brand-blue'], ['violet', 'brand-purple'], ['indigo', null],
    ];
    const rows = [];
    for (const [family] of families) {
        const base = tw(`${family}-500`);
        for (const [label, alpha] of [['/10', 0.1], ['/20', 0.2]]) {
            const onLight = over(base, alpha, BG.lightCard);
            const onDark = over(base, alpha, BG.darkCard);
            rows.push([
                `\`bg-${family}-500${label}\` + \`text-${family}-500\``,
                `${onLight}: ${cell(base, onLight)}`,
                `${onDark}: ${cell(base, onDark)}`,
                `text-${family}-600 ${cell(tw(`${family}-600`), onLight)}; text-${family}-700 ${cell(tw(`${family}-700`), onLight)}`,
                `text-${family}-400 ${cell(tw(`${family}-400`), onDark)}`,
            ]);
        }
    }
    const a = table(['Chip', 'Light: same-colour text on the tint over white', 'Dark: same-colour text on the tint over #1E293B', 'Light, darker text', 'Dark, lighter text'], rows);
    const hexChip = [['#10B981', 'paid, saved'], ['#F59E0B', 'EMIs left, interest'], ['#3B82F6', 'next EMI, info'], ['#EF4444', 'remove, loss'], ['#8B5CF6', 'new closure date']].map(([hex, what]) => {
        const alpha = 0x15 / 255;
        const onLight = over(hex, alpha, BG.lightCard);
        const onDark = over(hex, alpha, BG.darkCard);
        return [`\`${hex}15\` background + \`${hex}\` text`, what, `${onLight}: ${cell(hex, onLight)}`, `${onDark}: ${cell(hex, onDark)}`];
    });
    const b = table(['Inline chip (alpha 0x15 = 8%)', 'Used for', 'Light (over white)', 'Dark (over #1E293B)'], hexChip);
    return [a, '', b].join('\n');
}

/* ───────────────────────── 5. colour-blind checks ───────────────────────── */
const flag = (d) => (d < HARD ? `**${d.toFixed(1)} HARD**` : d < WEAK ? `*${d.toFixed(1)} weak*` : d.toFixed(1));
const PAIRS = [
    ['EMI pie, Mortgage pie, Gold-loan pie; EMI schedule', 'principal', '#10B981', 'interest', '#F59E0B'],
    ['LiveLoanStatus, LoanDetail, Overdraft, TwoWheeler and GoldLoan tiles', 'principal', '#3B82F6', 'interest', '#F59E0B'],
    ['Compare (EMI bars); EMI PDF legend uses green + red', 'principal', '#3B82F6', 'interest', '#EF4444'],
    ['EMI PDF legend', 'principal', '#10B981', 'interest', '#EF4444'],
    ['SCSS pie', 'principal', '#3B82F6', 'interest', '#8B5CF6'],
    ['FD bars, SSY pie + bars, Compare (FD), NPS pie + line, SIP bars', 'principal / invested', '#3B82F6', 'interest / returns', '#10B981'],
    ['FD pie, SIP pie, GST pies, PDF legends in 16 screens', 'invested / base', '#4F46E5', 'interest / returns / GST', '#10B981'],
    ['BreakEven line and bars', 'revenue / profit', '#10B981', 'cost / loss', '#EF4444'],
    ['GST input-credit pie (1 vs 2)', 'input tax', '#3B82F6', 'output tax', '#EF4444'],
    ['GST input-credit pie (2 vs 3)', 'output tax', '#EF4444', 'net payable', '#F59E0B'],
    ['Budget allocation bar', 'fixed', '#DC2626', 'over budget', '#EF4444'],
];
function pairRow(where, an, a, bn, b) {
    const lumRatio = contrast(a, b);
    return [where, `${an} ${a}`, `${bn} ${b}`, flag(dE(a, b, 'normal')), flag(dE(a, b, 'deutan')), flag(dE(a, b, 'protan')), r2(lumRatio),
        `${r2(contrast(a, BG.lightCard))} / ${r2(contrast(b, BG.lightCard))}`, `${r2(contrast(a, BG.darkCard))} / ${r2(contrast(b, BG.darkCard))}`];
}
const PAIR_HEAD = ['Where', 'Series 1', 'Series 2', 'dE normal', 'dE deuteranopia', 'dE protanopia', 'Lightness contrast between the two', 'Each vs white card (3.0 needed)', 'Each vs dark card (3.0 needed)'];
function secCvdPairs() {
    return table(PAIR_HEAD, PAIRS.map((p) => pairRow(...p)));
}
function expenseCategoryColours() {
    const text = read('src/types/expense.ts');
    const groups = { expense: [], income: [], investment: [] };
    for (const m of text.matchAll(/id:\s*'([\w]+)'[^\n]*?type:\s*'(\w+)'[^\n]*?color:\s*'(#[0-9a-fA-F]{6})'/g)) if (groups[m[2]]) groups[m[2]].push([m[1], m[3].toUpperCase()]);
    return groups;
}
function dashboardColours() {
    const text = read('src/pages/expenses/DashboardTab.tsx');
    const m = /const COLORS\s*=\s*\[([^\]]*)\]/.exec(text);
    return m ? [...m[1].matchAll(/#[0-9a-fA-F]{6}/g)].map((x, i) => [`slice ${i + 1}`, x[0].toUpperCase()]) : [];
}
function paletteReport(name, entries, theme = 'both') {
    const bad = [];
    let minimum = { d: Infinity };
    for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
            const ds = KINDS.map((k) => dE(entries[i][1], entries[j][1], k));
            const worst = Math.min(...ds);
            if (worst < minimum.d) minimum = { d: worst, a: entries[i], b: entries[j] };
            if (worst < WEAK) bad.push([`${entries[i][0]} ${entries[i][1]}`, `${entries[j][0]} ${entries[j][1]}`, flag(ds[0]), flag(ds[1]), flag(ds[2])]);
        }
    }
    const pairs = (entries.length * (entries.length - 1)) / 2;
    const hard = bad.filter((r) => r.slice(2).some((c) => c.includes('HARD'))).length;
    const lowLight = entries.filter(([, h]) => contrast(h, BG.lightCard) < 3).map(([n, h]) => `${n} ${h} ${r2(contrast(h, BG.lightCard))}`);
    const lowDark = entries.filter(([, h]) => contrast(h, BG.darkCard) < 3).map(([n, h]) => `${n} ${h} ${r2(contrast(h, BG.darkCard))}`);
    const head = `**${name}**: ${entries.length} colours, ${pairs} pairs; ${hard} pairs look the same (dE < ${HARD}) and ${bad.length - hard} more are weak (dE < ${WEAK}) for at least one kind of vision. Closest pair: ${minimum.a[0]} / ${minimum.b[0]} (dE ${minimum.d.toFixed(1)}).`;
    const lows = [];
    if (theme !== 'dark') lows.push(`Below 3.0 against the white card: ${lowLight.join('; ') || 'none'}.`);
    if (theme !== 'light') lows.push(`Below 3.0 against the dark card: ${lowDark.join('; ') || 'none'}.`);
    // long palettes: list only the pairs that look the same
    const shown = entries.length > 6 ? bad.filter((r) => r.slice(2).some((c) => c.includes('HARD'))) : bad;
    return [head, '', lows.join(' '), '', shown.length ? table(['Colour A', 'Colour B', 'dE normal', 'dE deuteranopia', 'dE protanopia'], shown) : '', ''].join('\n');
}
function secCvdPalettes() {
    const g = expenseCategoryColours();
    const out = [];
    out.push(paletteReport('Expense dashboard pie (`COLORS` in expenses/DashboardTab.tsx)', dashboardColours()));
    out.push(paletteReport('Expense categories (src/types/expense.ts, type expense)', g.expense));
    out.push(paletteReport('Income categories (src/types/expense.ts, type income)', g.income));
    out.push(paletteReport('Investment categories (src/types/expense.ts, type investment)', g.investment));
    out.push(paletteReport('Budget allocation bar (expenses/BudgetTab.tsx)', [['fixed', '#DC2626'], ['variable', '#F59E0B'], ['invest', '#7C3AED'], ['free', '#22C55E'], ['over', '#EF4444']]));
    const assets = [...read('src/constants/assetAllocation.ts').matchAll(/key:\s*'(\w+)'[^\n]*?color:\s*'(#[0-9a-fA-F]{6})'/g)].map((m) => [m[1], m[2].toUpperCase()]);
    out.push(paletteReport('Asset classes in the portfolio rebalancer (src/constants/assetAllocation.ts)', assets));
    out.push(paletteReport('Entry types (expenseTheme light)', [['income', E.light.accentIncome], ['expense', E.light.accentExpense], ['investment', E.light.accentInvestment], ['transfer', '#0284C7']], 'light'));
    out.push(paletteReport('Entry types (expenseTheme dark)', [['income', E.dark.accentIncome], ['expense', E.dark.accentExpense], ['investment', E.dark.accentInvestment], ['transfer', '#38BDF8']], 'dark'));
    out.push(paletteReport('Current `--chart-1..5` (index.css, defined but used nowhere)', ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5'].map((k) => [k, VARS.light[k]])));
    return out.join('\n');
}

/* ───────────────────────── 6. the proposal, checked ───────────────────────── */
export const PROPOSAL = {
    light: {
        '--success-text': '#047857', '--warning-text': '#B45309', '--danger-text': '#B91C1C', '--info-text': '#1D4ED8',
        '--chart-principal': '#2563EB', '--chart-interest': '#D97706', '--chart-returns': '#059669',
        '--chart-1': '#2563EB', '--chart-2': '#D97706', '--chart-3': '#059669', '--chart-4': '#581C87', '--chart-5': '#E11D48', '--chart-6': '#64748B',
    },
    dark: {
        '--success-text': '#34D399', '--warning-text': '#FBBF24', '--danger-text': '#F87171', '--info-text': '#60A5FA',
        '--chart-principal': '#60A5FA', '--chart-interest': '#FBBF24', '--chart-returns': '#34D399',
        '--chart-1': '#60A5FA', '--chart-2': '#FBBF24', '--chart-3': '#34D399', '--chart-4': '#DDD6FE', '--chart-5': '#E11D48', '--chart-6': '#0D9488',
    },
};
/** Gradients that carry white text: today's stops and the nearest stops where white passes 4.5 on both ends. */
export const GRADIENT_FIX = [
    ['emerald-500 > teal-500', 'emerald-700 > teal-700'],
    ['emerald-500 > teal-600', 'emerald-700 > teal-700'],
    ['emerald-600 > teal-600', 'emerald-700 > teal-700'],
    ['brand-green > emerald-500', 'emerald-700 > emerald-700'],
    ['emerald-600 > green-500', 'emerald-700 > green-700'],
    ['amber-500 > orange-500', 'amber-700 > orange-700'],
    ['amber-500 > orange-600', 'amber-700 > orange-700'],
    ['red-500 > orange-500', 'red-600 > orange-700'],
    ['red-500 > orange-600', 'red-600 > orange-700'],
    ['orange-500 > pink-600', 'orange-700 > pink-600'],
    ['blue-500 > indigo-600', 'blue-600 > indigo-600'],
    ['blue-500 > cyan-600', 'blue-600 > cyan-700'],
    ['indigo-500 > purple-600', 'indigo-600 > purple-600'],
    ['indigo-500 > violet-600', 'indigo-600 > violet-600'],
    ['purple-500 > indigo-600', 'purple-600 > indigo-600'],
    ['pink-500 > rose-600', 'pink-600 > rose-600'],
];
export const TOKEN_CHANGES = [
    // [where, token, theme, before, after, [[label, fg, bg] ...] with $ = the token value]
    ['index.css', '--muted-foreground', 'light', '#64748B', '#607087', [['on --muted #F1F5F9', '$', '#F1F5F9'], ['on --card #F8FAFC', '$', '#F8FAFC'], ['on white', '$', '#FFFFFF']]],
    ['index.css', '--primary (option 1: violet, the colour most screens already use)', 'light', '#6366F1', '#7C3AED', [['as text on white', '$', '#FFFFFF'], ['as text on #F8FAFC', '$', '#F8FAFC'], ['white label on it', '#FFFFFF', '$']]],
    ['index.css', '--primary (option 2: stay indigo)', 'light', '#6366F1', '#4F46E5', [['as text on white', '$', '#FFFFFF'], ['as text on #F8FAFC', '$', '#F8FAFC'], ['white label on it', '#FFFFFF', '$']]],
    ['index.css', '--primary (only with option 1, to keep one hue; not a contrast fix)', 'dark', '#818CF8', '#A78BFA', [['as text on card #1E293B', '$', '#1E293B'], ['as text on page #0F172A', '$', '#0F172A'], ['--primary-foreground #0F172A on it', '#0F172A', '$']]],
    ['index.css', '--info (new fill, label --info-foreground #FFFFFF)', 'light', '-', '#2563EB', [['white label on it', '#FFFFFF', '$']]],
    ['index.css', '--info (new fill, label --info-foreground #0F172A)', 'dark', '-', '#60A5FA', [['dark label on it', '#0F172A', '$']]],
    ['index.css', '--destructive', 'light', '#EF4444', '#DC2626', [['white label on it', '#FFFFFF', '$'], ['as text on white', '$', '#FFFFFF']]],
    ['index.css', '--success', 'light', '#22C55E', '#047857', [['white label on it', '#FFFFFF', '$'], ['as text on white', '$', '#FFFFFF']]],
    ['index.css', '--warning-foreground', 'light', '#FFFFFF', '#0F172A', [['label on --warning #F59E0B', '$', '#F59E0B']]],
    ['colors.ts and --color-text-muted', 'textMuted', 'light', '#94A3B8', '#607087', [['on c.card #FFFFFF', '$', '#FFFFFF'], ['on c.bg #F8FAFC', '$', '#F8FAFC'], ['on c.inputBg #F1F5F9', '$', '#F1F5F9']]],
    ['colors.ts and --color-text-muted', 'textMuted', 'dark', '#64748B', '#8292A7', [['on c.card #1E293B', '$', '#1E293B'], ['on c.bg #0F172A', '$', '#0F172A']]],
    ['index.css patch', 'html.light .text-slate-500', 'light', '#94A3B8', '#607087', [['on white', '$', '#FFFFFF'], ['on #F8FAFC', '$', '#F8FAFC']]],
    ['index.css patch', 'html.light .text-slate-600', 'light', '#94A3B8', '#475569', [['on white', '$', '#FFFFFF'], ['on #F8FAFC', '$', '#F8FAFC']]],
    ['Layout.tsx', 'bottom nav active tab, dark:text-[#4F46E5]', 'dark', '#4F46E5', '#818CF8', [['on nav #0F172A', '$', '#0F172A']]],
    ['expenseTheme.ts', 'textMuted', 'light', '#A8A29E', '#726D68', [['on bgCard #FFFFFF', '$', '#FFFFFF'], ['on bgPrimary #F7F4EF', '$', '#F7F4EF'], ['on bgCardElevated #FEFCF8', '$', '#FEFCF8']]],
    ['expenseTheme.ts', 'textSecondary', 'light', '#78716C', '#57534E', [['on bgCard #FFFFFF', '$', '#FFFFFF'], ['on bgPrimary #F7F4EF', '$', '#F7F4EF']]],
    ['expenseTheme.ts', 'textMuted', 'dark', '#6B7280', '#9198A4', [['on bgCard #1E2D3D', '$', '#1E2D3D'], ['on bgCardElevated #243040', '$', '#243040'], ['on bgPrimary #0F1923', '$', '#0F1923']]],
    ['expenseTheme.ts', 'accentIncome', 'light', '#16A34A', '#15803D', [['as text on bgCard #FFFFFF', '$', '#FFFFFF'], ['as text on bgIncome #F0FDF4', '$', '#F0FDF4'], ['white label on it', '#FFFFFF', '$']]],
    ['expenseTheme.ts', 'accentGold', 'light', '#D97706', '#B45309', [['as text on bgCard #FFFFFF', '$', '#FFFFFF']]],
    ['expenseTheme.ts', 'label on accent fills (new `onAccent`; today a fixed #fff)', 'dark', '#FFFFFF', '#0F1923', [['on accentPrimary / accentIncome #4ADE80', '$', '#4ADE80'], ['on accentExpense #F87171', '$', '#F87171'], ['on accentInvestment #A78BFA', '$', '#A78BFA']]],
];
function secProposal() {
    const out = [];
    const bgs = { light: [['white card', '#FFFFFF'], ['page / `--card` #F8FAFC', '#F8FAFC'], ['muted #F1F5F9', '#F1F5F9']], dark: [['card #1E293B', '#1E293B'], ['page #0F172A', '#0F172A']] };
    for (const theme of ['light', 'dark']) {
        const fill = (hex, bg) => { const k = contrast(hex, bg); return `${r2(k)} ${k >= 3 ? 'pass' : '**FAIL**'}`; };
        const rows = Object.entries(PROPOSAL[theme]).filter(([k]) => !/^--chart-\d/.test(k)).map(([name, hex]) => {
            const isChart = name.startsWith('--chart');
            const one = (bg) => (!isChart ? cell(hex, bg) : bg === '#F1F5F9' ? `${r2(contrast(hex, bg))} (charts sit on cards)` : fill(hex, bg));
            return [`\`${name}\``, hex, ...bgs[theme].map(([, bg]) => one(bg)), isChart ? 'fill, legend dot, bar (3.0)' : 'text (4.5)'];
        });
        out.push(`**New tokens, ${theme} theme**`, '', table(['Token', 'Value', ...bgs[theme].map(([n]) => `on ${n}`), 'Must pass as'], rows), '');
    }
    const tintRows = [];
    for (const [name, base] of [['--success-text', 'emerald-500'], ['--warning-text', 'amber-500'], ['--danger-text', 'red-500'], ['--info-text', 'blue-500']]) {
        const l = over(tw(base), 0.1, '#FFFFFF');
        const l2 = over(tw(base), 0.2, '#FFFFFF');
        const d = over(tw(base), 0.1, '#1E293B');
        const d2 = over(tw(base), 0.2, '#1E293B');
        tintRows.push([`\`${name}\` on \`bg-${base}/10\` and \`/20\``, `${cell(PROPOSAL.light[name], l)}; ${cell(PROPOSAL.light[name], l2)}`, `${cell(PROPOSAL.dark[name], d)}; ${cell(PROPOSAL.dark[name], d2)}`]);
    }
    out.push('**The same text tokens on tinted chips**', '', table(['Text on chip', 'Light (/10; /20 over white)', 'Dark (/10; /20 over #1E293B)'], tintRows), '');

    const changeRows = TOKEN_CHANGES.map(([where, token, theme, before, after, checks]) => {
        const fmt = (value) => value === '-' ? 'new' : checks.map(([label, fg, bg]) => {
            const k = contrast(fg === '$' ? value : fg, bg === '$' ? value : bg);
            return `${label} ${r2(k)}`;
        }).join('; ');
        const allPass = checks.every(([, fg, bg]) => contrast(fg === '$' ? after : fg, bg === '$' ? after : bg) >= 4.5);
        return [where, `\`${token}\``, theme, before, after, fmt(before), fmt(after), allPass ? 'all pass 4.5' : '**check**'];
    });
    out.push('**Existing values that must change to pass AA (before and after)**', '', table(['File', 'Token', 'Theme', 'Before', 'After', 'Ratios before', 'Ratios after', 'Result'], changeRows), '');

    const gradRows = GRADIENT_FIX.map(([before, after]) => {
        const ratios = (name) => name.split(' > ').map(stopHex).map((s) => contrast('#FFFFFF', s));
        const b = ratios(before);
        const a = ratios(after);
        const uses = (GRADIENTS.find((g) => g[0] === before) || [null, '?'])[1];
        return [`\`${before}\``, uses, `${b.map(r2).join(' / ')} (worst ${r2(Math.min(...b))})`, `\`${after}\``, `${a.map(r2).join(' / ')} ${Math.min(...a) >= 4.5 ? 'pass' : '**check**'}`];
    });
    out.push('**Gradients with white text: nearest stops that pass 4.5 on both ends**', '', table(['Today', 'Uses', 'White on today\'s stops', 'Proposed', 'White on proposed stops'], gradRows), '');

    const pairRows = [];
    for (const theme of ['light', 'dark']) {
        const p = PROPOSAL[theme];
        const row = (label, a, b) => pairRow(`${theme}: ${label}`, a, p[a], b, p[b]);
        pairRows.push(row('principal vs interest', '--chart-principal', '--chart-interest'));
        pairRows.push(row('invested vs returns', '--chart-principal', '--chart-returns'));
        pairRows.push(row('interest vs returns (should never share a chart)', '--chart-interest', '--chart-returns'));
    }
    out.push('**Proposed two-series pairs under colour-blind simulation**', '', table(PAIR_HEAD, pairRows), '');
    for (const theme of ['light', 'dark']) {
        const entries = [1, 2, 3, 4, 5, 6].map((i) => [`--chart-${i}`, PROPOSAL[theme][`--chart-${i}`]]);
        out.push(paletteReport(`Proposed \`--chart-1..6\`, ${theme} theme (${entries.map((e) => e[1]).join(' ')})`, entries, theme));
        out.push(table(['Token', 'Value', theme === 'light' ? 'vs white card' : 'vs dark card #1E293B', 'Seen with deuteranopia', 'Seen with protanopia'],
            entries.map(([n, h]) => [`\`${n}\``, h, r2(contrast(h, theme === 'light' ? '#FFFFFF' : '#1E293B')), simulate(h, 'deutan'), simulate(h, 'protan')])), '');
    }
    return out.join('\n');
}

/* ───────────────────────── 7. palette search (--search) ───────────────────────── */
/** Slots 1 to 3 are fixed (principal blue, interest amber, returns green); slots 4 to 6 are searched
 *  over every other Tailwind family and shade that has 3.0 against the card, to maximise the smallest
 *  CIEDE2000 difference of any pair for normal, deuteranopic and protanopic vision. */
function search(theme) {
    const bg = theme === 'light' ? '#FFFFFF' : '#1E293B';
    const fixed = theme === 'light' ? ['blue-600', 'amber-600', 'emerald-600'] : ['blue-400', 'amber-400', 'emerald-400'];
    // "--search app" keeps to the hues the app already uses (violet, pink, cyan and neighbours).
    const families = argv.includes('app')
        ? ['teal', 'cyan', 'sky', 'indigo', 'violet', 'purple', 'pink', 'rose', 'slate']
        : ['red', 'orange', 'yellow', 'teal', 'cyan', 'sky', 'indigo', 'violet', 'purple', 'pink', 'rose', 'slate'];
    const candidates = families.flatMap((f) => [200, 300, 400, 500, 600, 700, 800, 900].map((s) => `${f}-${s}`)).filter((n) => contrast(tw(n), bg) >= 3);
    const cache = new Map();
    const worst = (a, b) => {
        const key = a < b ? a + b : b + a;
        if (!cache.has(key)) cache.set(key, Math.min(...KINDS.map((k) => dE(tw(a), tw(b), k))));
        return cache.get(key);
    };
    let fixedMin = Infinity;
    for (let i = 0; i < fixed.length; i++) for (let j = i + 1; j < fixed.length; j++) fixedMin = Math.min(fixedMin, worst(fixed[i], fixed[j]));
    let best = [];
    for (let i = 0; i < candidates.length; i++) {
        for (let j = i + 1; j < candidates.length; j++) {
            for (let k = j + 1; k < candidates.length; k++) {
                const pick = [candidates[i], candidates[j], candidates[k]];
                if (new Set(pick.map((n) => n.split('-')[0])).size < 3) continue;
                let m = Math.min(worst(pick[0], pick[1]), worst(pick[0], pick[2]), worst(pick[1], pick[2]));
                for (const f of fixed) for (const p of pick) m = Math.min(m, worst(f, p));
                if (best.length === 6 && m <= best[5].min) continue;
                best.push({ pick, min: m });
                best.sort((x, y) => y.min - x.min);
                best = best.slice(0, 6);
            }
        }
    }
    return [`${theme}: fixed ${fixed.map((n) => `${n} ${tw(n)}`).join(', ')} (smallest dE among them ${fixedMin.toFixed(1)})`,
        ...best.map((b) => `  smallest dE ${b.min.toFixed(1)}: ${b.pick.map((n) => `${n} ${tw(n)}`).join(', ')}`)].join('\n');
}

/* ───────────────────────── 8. shape census ───────────────────────── */
function tsxFiles() {
    const out = [];
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, e.name);
            if (e.isDirectory()) walk(full);
            else if (e.name.endsWith('.tsx')) out.push({ name: path.relative(path.join(ROOT, 'src'), full).split(path.sep).join('/').replace(/\.tsx$/, ''), text: fs.readFileSync(full, 'utf8') });
        }
    };
    walk(path.join(ROOT, 'src', 'pages'));
    walk(path.join(ROOT, 'src', 'components'));
    return out;
}
const short = (n) => n.replace(/^pages\//, '').replace(/^components\//, 'c/');
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const ranked = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
const listTop = (o, n = 12) => ranked(o).slice(0, n).map(([k, v]) => `\`${k}\` ${v}`).join(', ');
const CLASS_ATTR = /className=(?:"([^"]*)"|\{`([^`]*)`\})/g;
function secShape() {
    const files = tsxFiles();
    const out = [];
    const countAll = (re) => { const c = {}; for (const f of files) for (const m of f.text.matchAll(re)) bump(c, m[0]); return c; };
    const radius = countAll(/(?<![:\w-])rounded(?:-(?:none|sm|md|lg|xl|2xl|3xl|full|\[[^\]]+\]))?(?![\w-])/g);
    const padding = countAll(/(?<![:\w-])p-(?:\d+(?:\.5)?)(?![\w-])/g);
    const borders = countAll(/(?<![:\w-])border(?:-(?:0|2|4|8))?(?![\w-])/g);
    const shadows = countAll(/(?<![:\w-])shadow(?:-(?:sm|md|lg|xl|2xl|inner|none))?(?![\w-])/g);
    const borderColour = countAll(/(?<![:\w-])border-(?:border|slate-\d+|gray-\d+|white\/\d+|dark-border)(?![\w/-])/g);
    let styleBorder = 0;
    for (const f of files) styleBorder += (f.text.match(/borderColor:\s*c\.border/g) || []).length;
    out.push(`- **Corner radius** (all classes in ${files.length} screen and component files): ${listTop(radius)}.`);
    out.push(`- **Padding**: ${listTop(padding)}.`);
    out.push(`- **Border width**: ${listTop(borders)}. **Border colour**: ${listTop(borderColour, 8)}, and \`style={{ borderColor: c.border }}\` ${styleBorder} times.`);
    out.push(`- **Shadow**: ${listTop(shadows)}.`);
    out.push('');

    // cards: an element with rounded-*, p-* and a border or shadow
    const combo = {};
    const dominant = {};
    for (const f of files) {
        const local = {};
        for (const m of f.text.matchAll(CLASS_ATTR)) {
            const cls = m[1] || m[2] || '';
            const r = /(?<![:\w-])rounded-(lg|xl|2xl|3xl)(?![\w-])/.exec(cls);
            const p = /(?<![:\w-])p-(3|4|5|6)(?![\w-])/.exec(cls);
            if (!r || !p || !/(?<![:\w-])(border|shadow)/.test(cls)) continue;
            const key = `rounded-${r[1]} p-${p[1]}`;
            bump(combo, key); bump(local, key);
        }
        const best = ranked(local)[0];
        if (best) (dominant[best[0]] ||= []).push(short(f.name));
    }
    out.push('**Cards** (an element with a radius, a padding and a border or shadow)', '');
    out.push(table(['Card style', 'Count', 'Files where it is the most used card style'], ranked(combo).map(([k, v]) => [`\`${k}\``, v, (dominant[k] || []).length ? `${dominant[k].length}: ${dominant[k].join(', ')}` : '-'])));
    out.push('');

    // wide buttons (w-full or flex-1 with a vertical padding): the main actions
    const py = {};
    const pyFiles = {};
    const rad = {};
    for (const f of files) {
        for (const m of f.text.matchAll(/<(?:motion\.)?button\b/g)) {
            const end = f.text.indexOf('</button>', m.index);
            const seg = f.text.slice(m.index, Math.min(end < 0 ? m.index + 700 : end, m.index + 700));
            const c = /className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(seg);
            const cls = c ? c[1] || c[2] : '';
            if (!/(?<![:\w-])(w-full|flex-1)(?![\w-])/.test(cls)) continue;
            const p = /(?<![:\w-])py-([\d.]+)(?![\w-])/.exec(cls);
            if (!p) continue;
            bump(py, `py-${p[1]}`);
            (pyFiles[`py-${p[1]}`] ||= new Set()).add(short(f.name));
            bump(rad, (/(?<![:\w-])rounded(?:-\w+)?/.exec(cls) || ['(none)'])[0]);
        }
    }
    const px = (cls) => { const n = parseFloat(cls.slice(3)) * 4 * 2; return n; };
    out.push('**Wide buttons** (`<button>` with `w-full` or `flex-1` and a `py-*`): the main actions and the Save / PDF / Share rows', '');
    out.push(table(['Vertical padding', 'Count', 'Height with a 14 px label (20 px line)', 'Files'], ranked(py).map(([k, v]) => [`\`${k}\``, v, `${px(k) + 20} px${px(k) + 20 < 48 ? ' **below 48**' : ''}`, `${pyFiles[k].size}: ${[...pyFiles[k]].slice(0, 14).join(', ')}${pyFiles[k].size > 14 ? ' ...' : ''}`])));
    out.push('', `Radius of these buttons: ${listTop(rad)}.`, '');

    // header back buttons
    const box = {};
    const boxFiles = {};
    const icons = {};
    for (const f of files) {
        for (const m of f.text.matchAll(/<(ArrowLeft|ChevronLeft)\b([^>]*)\/>/g)) {
            const back = f.text.slice(Math.max(0, m.index - 420), m.index);
            const i = Math.max(back.lastIndexOf('<button'), back.lastIndexOf('<motion.button'));
            if (i < 0) continue;
            const seg = back.slice(i);
            if (seg.includes('</button>')) continue;
            const c = /className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(seg);
            const cls = c ? c[1] || c[2] : '';
            const size = (cls.match(/(?<![:\w-])(?:p-[\d.]+|w-\d+|h-\d+|min-[wh]-\[?\w+\]?)(?![\w-])/g) || ['(no size class)']).join(' ');
            const radiusClass = (/(?<![:\w-])rounded(?:-\w+)?/.exec(cls) || ['(no radius)'])[0];
            const s = /size=\{(\d+)\}/.exec(m[2]) || /className="[^"]*?w-(\d+(?:\.5)?) h-/.exec(m[2]);
            const iconPx = s ? (m[2].includes('size=') ? +s[1] : +s[1] * 4) : 24;
            const pad = /(?<![:\w-])p-([\d.]+)/.exec(cls);
            const fixed = /(?<![:\w-])w-(\d+)(?![\w-])/.exec(cls);
            const target = fixed ? +fixed[1] * 4 : pad ? iconPx + parseFloat(pad[1]) * 8 : iconPx;
            const key = `${size} ${radiusClass}, ${m[1]} ${iconPx} px`;
            bump(box, key);
            (boxFiles[key] ||= { target, files: new Set() }).files.add(short(f.name));
            bump(icons, `${m[1]} ${iconPx}`);
        }
    }
    out.push('**Header back buttons** (a `<button>` whose first icon is ArrowLeft or ChevronLeft; some are month or page steppers)', '');
    out.push(table(['Classes and icon', 'Count', 'Touch target', 'Files'], ranked(box).map(([k, v]) => [`\`${k}\``, v, `${boxFiles[k].target} px${boxFiles[k].target < 48 ? ' **below 48**' : ''}`, `${[...boxFiles[k].files].slice(0, 10).join(', ')}${boxFiles[k].files.size > 10 ? ` ... (${boxFiles[k].files.size} files)` : ''}`])));
    out.push('');

    // icon sizes
    const sizes = {};
    const wh = {};
    for (const f of files) {
        for (const m of f.text.matchAll(/<[A-Z]\w*\s[^<]*?\bsize=\{(\d+)\}/g)) bump(sizes, m[1]);
        for (const m of f.text.matchAll(/<[A-Z]\w*\s[^<]*?className="[^"]*?\bw-(\d+(?:\.5)?) h-\1\b/g)) bump(wh, `w-${m[1]} h-${m[1]}`);
    }
    out.push(`**Icon sizes**: lucide \`size={n}\`: ${ranked(sizes).slice(0, 14).map(([k, v]) => `${k} px: ${v}`).join(', ')}. With classes: ${listTop(wh, 6)}.`);
    return out.join('\n');
}

/* ───────────────────────── run ───────────────────────── */
const SECTIONS = {
    tokens: secTokens,
    'hardcoded-text': secHardcodedText,
    gradients: secGradients,
    solid: secSolid,
    unpaired: secUnpaired,
    chips: secChips,
    'cvd-pairs': secCvdPairs,
    'cvd-palettes': secCvdPalettes,
    proposal: secProposal,
    shape: secShape,
};

if (argv.includes('--eval')) {
    // node scripts/ui-audit/palette-analysis.mjs --eval "#2563EB,#D97706,#059669"  : check any palette
    const list = argv[argv.indexOf('--eval') + 1].split(',').map((h, i) => [`colour ${i + 1}`, h.trim().toUpperCase()]);
    console.log(paletteReport('Palette', list));
} else if (argv.includes('--search')) {
    console.log(search('light'));
    console.log(search('dark'));
} else if (argv.includes('--write')) {
    const template = read('scripts/ui-audit/palette-analysis.src.md');
    const missing = [];
    let filled = template.replace(/\{\{gen:([\w-]+)\}\}/g, (all, name) => {
        if (!SECTIONS[name]) { missing.push(name); return all; }
        return SECTIONS[name]();
    });
    filled = filled.replaceAll('{{date}}', new Date().toISOString().slice(0, 10)).replaceAll('{{total}}', String(hexReport().total)).replaceAll('{{uiTotal}}', String(hexReport().uiTotal));
    if (missing.length) throw new Error(`Unknown sections in the template: ${missing.join(', ')}`);
    const outDir = path.join(ROOT, 'release-evidence', 'ui-audit');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'palette-analysis.md'), filled, 'utf8');
    console.log(`Wrote release-evidence/ui-audit/palette-analysis.md (${filled.split('\n').length} lines)`);
} else {
    const only = argv.find((a) => SECTIONS[a]);
    for (const [name, fn] of Object.entries(SECTIONS)) {
        if (only && name !== only) continue;
        console.log(`\n===== ${name} =====\n`);
        console.log(fn());
    }
}
