#!/usr/bin/env node
/**
 * FinCalix UI audit: every hard-coded colour in the app's source code.
 *
 *   node scripts/ui-audit/hex-report.mjs            summary on the console + release-evidence/ui-audit/hex-report.md
 *   node scripts/ui-audit/hex-report.mjs --json     machine-readable list on stdout (the .md is still written)
 *   node scripts/ui-audit/hex-report.mjs --max 1500 exit 1 when the total is above 1500 (a budget that can only go down)
 *   node scripts/ui-audit/hex-report.mjs --max-ui 900   the same, for screens and components only
 *   --no-write                                      do not write the .md
 *
 * Scanned: src/**\/*.{ts,tsx,css}
 * Skipped: src/landing/** (the website has its own design), src/theme/** (the token files),
 *          src/locales/**, src/data/quotes/**, *.d.ts, and the token definitions in src/index.css
 *          (custom properties such as --card: #1e293b). The light-theme patch rules in index.css are reported.
 *
 * Counted (the "total"):
 *   hex          '#RGB' '#RGBA' '#RRGGBB' '#RRGGBBAA'
 *   rgb / hsl    rgb() rgba() hsl() hsla() with literal numbers
 *   alpha-suffix a hex opacity glued to a colour variable: `${color}15`, color + '20'
 *   named        'white' / 'black' given to a colour property
 *   pdf-rgb      jsPDF colours: setTextColor(15, 23, 42), fillColor: [79, 70, 229]
 * Not counted, listed separately: Tailwind classes (text-emerald-500, bg-brand-green, bg-card ...).
 *
 * Plain Node, no dependencies. Read-only for src/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'src');
const OUT_DIR = path.join(ROOT, 'release-evidence', 'ui-audit');
const OUT_MD = path.join(OUT_DIR, 'hex-report.md');

const argv = process.argv.slice(2);
const has = (name) => argv.includes(name);
const valueOf = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
};
const AS_JSON = has('--json');
const NO_WRITE = has('--no-write');
const MAX_TOTAL = valueOf('--max') !== undefined ? Number(valueOf('--max')) : null;
const MAX_UI = valueOf('--max-ui') !== undefined ? Number(valueOf('--max-ui')) : null;

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

/* ───────────────────────── Tailwind 3.4 default palette ───────────────────────── */
const TW = {
    slate: 'f8fafc f1f5f9 e2e8f0 cbd5e1 94a3b8 64748b 475569 334155 1e293b 0f172a 020617',
    gray: 'f9fafb f3f4f6 e5e7eb d1d5db 9ca3af 6b7280 4b5563 374151 1f2937 111827 030712',
    zinc: 'fafafa f4f4f5 e4e4e7 d4d4d8 a1a1aa 71717a 52525b 3f3f46 27272a 18181b 09090b',
    neutral: 'fafafa f5f5f5 e5e5e5 d4d4d4 a3a3a3 737373 525252 404040 262626 171717 0a0a0a',
    stone: 'fafaf9 f5f5f4 e7e5e4 d6d3d1 a8a29e 78716c 57534e 44403c 292524 1c1917 0c0a09',
    red: 'fef2f2 fee2e2 fecaca fca5a5 f87171 ef4444 dc2626 b91c1c 991b1b 7f1d1d 450a0a',
    orange: 'fff7ed ffedd5 fed7aa fdba74 fb923c f97316 ea580c c2410c 9a3412 7c2d12 431407',
    amber: 'fffbeb fef3c7 fde68a fcd34d fbbf24 f59e0b d97706 b45309 92400e 78350f 451a03',
    yellow: 'fefce8 fef9c3 fef08a fde047 facc15 eab308 ca8a04 a16207 854d0e 713f12 422006',
    lime: 'f7fee7 ecfccb d9f99d bef264 a3e635 84cc16 65a30d 4d7c0f 3f6212 365314 1a2e05',
    green: 'f0fdf4 dcfce7 bbf7d0 86efac 4ade80 22c55e 16a34a 15803d 166534 14532d 052e16',
    emerald: 'ecfdf5 d1fae5 a7f3d0 6ee7b7 34d399 10b981 059669 047857 065f46 064e3b 022c22',
    teal: 'f0fdfa ccfbf1 99f6e4 5eead4 2dd4bf 14b8a6 0d9488 0f766e 115e59 134e4a 042f2e',
    cyan: 'ecfeff cffafe a5f3fc 67e8f9 22d3ee 06b6d4 0891b2 0e7490 155e75 164e63 083344',
    sky: 'f0f9ff e0f2fe bae6fd 7dd3fc 38bdf8 0ea5e9 0284c7 0369a1 075985 0c4a6e 082f49',
    blue: 'eff6ff dbeafe bfdbfe 93c5fd 60a5fa 3b82f6 2563eb 1d4ed8 1e40af 1e3a8a 172554',
    indigo: 'eef2ff e0e7ff c7d2fe a5b4fc 818cf8 6366f1 4f46e5 4338ca 3730a3 312e81 1e1b4b',
    violet: 'f5f3ff ede9fe ddd6fe c4b5fd a78bfa 8b5cf6 7c3aed 6d28d9 5b21b6 4c1d95 2e1065',
    purple: 'faf5ff f3e8ff e9d5ff d8b4fe c084fc a855f7 9333ea 7e22ce 6b21a8 581c87 3b0764',
    fuchsia: 'fdf4ff fae8ff f5d0fe f0abfc e879f9 d946ef c026d3 a21caf 86198f 701a75 4a044e',
    pink: 'fdf2f8 fce7f3 fbcfe8 f9a8d4 f472b6 ec4899 db2777 be185d 9d174d 831843 500724',
    rose: 'fff1f2 ffe4e6 fecdd3 fda4af fb7185 f43f5e e11d48 be123c 9f1239 881337 4c0519',
};
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const TW_BY_HEX = new Map([['#FFFFFF', 'white'], ['#000000', 'black']]);
const TW_LIST = [];
for (const [name, row] of Object.entries(TW)) {
    row.split(' ').forEach((h, i) => {
        const hex = '#' + h.toUpperCase();
        if (!TW_BY_HEX.has(hex)) TW_BY_HEX.set(hex, `${name}-${SHADES[i]}`);
        TW_LIST.push([hex, `${name}-${SHADES[i]}`]);
    });
}
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function nearestTailwind(hex) {
    const [r, g, b] = rgbOf(hex);
    let best = null;
    let bestD = Infinity;
    for (const [h, name] of TW_LIST) {
        const [r2, g2, b2] = rgbOf(h);
        const d = Math.sqrt((r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2);
        if (d < bestD) { bestD = d; best = name; }
    }
    return { name: best, distance: Math.round(bestD) };
}

/* ───────────────────────── colour parsing ───────────────────────── */
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
function parseHexDigits(digits) {
    let s = digits.toUpperCase();
    let alpha = null;
    if (s.length === 3 || s.length === 4) s = [...s].map((ch) => ch + ch).join('');
    if (s.length === 8) { alpha = +(parseInt(s.slice(6), 16) / 255).toFixed(3); s = s.slice(0, 6); }
    return { hex: '#' + s, alpha };
}
function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return '#' + hex2(f(0) * 255) + hex2(f(8) * 255) + hex2(f(4) * 255);
}
function parseCssColour(value) {
    const v = value.trim();
    let m = /^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})$/.exec(v);
    if (m) return parseHexDigits(m[1]);
    m = /^(rgba?|hsla?)\(\s*([\d.]+)(?:deg)?%?\s*[,\s]\s*([\d.]+)%?\s*[,\s]\s*([\d.]+)%?(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(v);
    if (!m) return null;
    const alpha = m[5] === undefined ? null : m[5].endsWith('%') ? parseFloat(m[5]) / 100 : parseFloat(m[5]);
    const hex = m[1].startsWith('hsl') ? hslToHex(+m[2], +m[3], +m[4]) : '#' + hex2(+m[2]) + hex2(+m[3]) + hex2(+m[4]);
    return { hex, alpha };
}

/* ───────────────────────── theme tokens (read from the source, so the report stays in step) ───────────────────────── */
function loadTokens() {
    const tokens = new Map();
    const add = (hex, name) => {
        if (!tokens.has(hex)) tokens.set(hex, []);
        if (!tokens.get(hex).includes(name)) tokens.get(hex).push(name);
    };
    const css = read('src/index.css');
    for (const block of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = block[1].trim().split('\n').pop().trim();
        const theme = /dark/.test(selector) ? 'dark' : /light|:root/.test(selector) ? 'light' : null;
        if (!theme) continue;
        for (const d of block[2].matchAll(/(--(?!tw-)[\w-]+)\s*:\s*([^;]+);/g)) {
            const c = parseCssColour(d[2]);
            if (c) add(c.hex, `${d[1]} (${theme})`);
        }
    }
    const colours = read('src/theme/colors.ts');
    for (const obj of colours.matchAll(/export const (dark|light)Colors\s*=\s*\{([^}]*)\}/g)) {
        for (const p of obj[2].matchAll(/(\w+)\s*:\s*'([^']+)'/g)) {
            const c = parseCssColour(p[2]);
            if (c) add(c.hex, `c.${p[1]} (${obj[1]})`);
        }
    }
    const expense = read('src/theme/expenseTheme.ts');
    const themeObject = expense.slice(0, expense.indexOf('export type'));
    for (const obj of themeObject.matchAll(/\b(light|dark)\s*:\s*\{([^}]*)\}/g)) {
        for (const p of obj[2].matchAll(/(\w+)\s*:\s*'([^']+)'/g)) {
            const c = parseCssColour(p[2]);
            if (c) add(c.hex, `expense.${p[1]} (${obj[1]})`);
        }
    }
    const tw = read('tailwind.config.js');
    for (const obj of tw.matchAll(/\b(brand|dark|light)\s*:\s*\{([^}]*)\}/g)) {
        for (const p of obj[2].matchAll(/(\w+)\s*:\s*'([^']+)'/g)) {
            const c = parseCssColour(p[2]);
            if (c) add(c.hex, `tw ${obj[1]}-${p[1]}`);
        }
    }
    return tokens;
}
const TOKENS = loadTokens();

/* ───────────────────────── files ───────────────────────── */
const SKIP_DIRS = ['src/landing', 'src/theme', 'src/locales', 'src/data/quotes', 'src/assets'];
function walk(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        const r = rel(full);
        if (entry.isDirectory()) {
            if (SKIP_DIRS.some((s) => r === s || r.startsWith(s + '/'))) continue;
            walk(full, out);
        } else if (/\.(ts|tsx|css)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
            out.push(full);
        }
    }
    return out;
}

/** ui = screens and components; export = PDF / Excel builders (fixed paper colours);
 *  data = registries, stores, utils; css = light-theme patch rules in index.css. */
function scopeOf(relPath, text) {
    if (relPath.endsWith('.css')) return 'css';
    if (/^src\/utils\//.test(relPath) && /from ['"](jspdf|jspdf-autotable|xlsx)['"]|import\(['"]jspdf/.test(text)) return 'export';
    if (/^src\/(pages|components|context|hooks)\//.test(relPath) || relPath === 'src/App.tsx' || relPath === 'src/main.tsx') return 'ui';
    return 'data';
}

/** Blank out comments (same length, so offsets and line numbers stay right). */
function stripComments(text, isCss) {
    const out = text.split('');
    const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' '; };
    let i = 0;
    let quote = null;
    while (i < text.length) {
        const ch = text[i];
        const next = text[i + 1];
        if (quote) {
            if (ch === '\\') { i += 2; continue; }
            if (ch === quote || (ch === '\n' && quote !== '`')) quote = null;
            i++;
            continue;
        }
        if (ch === '/' && next === '*') {
            const end = text.indexOf('*/', i + 2);
            const stop = end < 0 ? text.length : end + 2;
            blank(i, stop);
            i = stop;
            continue;
        }
        if (!isCss && ch === '/' && next === '/' && text[i - 1] !== ':') {
            let end = text.indexOf('\n', i);
            if (end < 0) end = text.length;
            blank(i, end);
            i = end;
            continue;
        }
        if (!isCss && (ch === '"' || ch === "'" || ch === '`')) quote = ch;
        i++;
    }
    return out.join('');
}

/* ───────────────────────── where a colour is used ───────────────────────── */
function matchClose(text, openIdx) {
    const open = text[openIdx];
    const close = open === '{' ? '}' : open === '[' ? ']' : ')';
    let depth = 0;
    for (let i = openIdx; i < text.length; i++) {
        if (text[i] === open) depth++;
        else if (text[i] === close) { depth--; if (depth === 0) return i; }
    }
    return text.length;
}
function findRegions(text, isChartFile) {
    const regions = [];
    const push = (re, type, bracket) => {
        for (const m of text.matchAll(re)) {
            const openIdx = text.indexOf(bracket, m.index + m[0].length - 1);
            if (openIdx < 0) continue;
            regions.push({ start: openIdx, end: matchClose(text, openIdx), type });
        }
    };
    push(/\bstyle=\{/g, 'style', '{');
    push(/CSSProperties\s*=\s*\{/g, 'style', '{');
    if (isChartFile) {
        push(/\bdatasets\s*:\s*\[/g, 'chart:dataset', '[');
        push(/\b\w*[oO]ptions\b[^=\n{;]*=\s*\{/g, 'chart:option', '{');
        push(/\b(?:scales|plugins|ticks|grid|legend|tooltip)\s*:\s*\{/g, 'chart:option', '{');
    }
    return regions;
}
function regionAt(regions, pos) {
    let best = null;
    for (const r of regions) if (pos > r.start && pos < r.end && (!best || r.start > best.start)) best = r;
    return best ? best.type : null;
}

const KEY_RE = /(?<![.\w$-])([A-Za-z_$][\w$]*(?:-[a-z]+)*)["']?\s*(=(?![=>])|:(?!:))/g;
const COLOURISH = /colou?r|^bg|background|border|shadow|fill|stroke|gradient|tint|accent|outline|^text$|light$|dark$|^--tw-/i;
function findKey(before) {
    let last = null;
    let lastColourish = null;
    for (const m of before.matchAll(KEY_RE)) {
        const k = { key: m[1], op: m[2], end: m.index + m[0].length };
        last = k;
        if (COLOURISH.test(m[1])) lastColourish = k;
    }
    return lastColourish || last;
}
function roleOf(key) {
    if (!key) return 'other';
    const k = key.toLowerCase();
    if (/shadow|filter/.test(k)) return 'shadow';
    if (/^(color|textcolor|titlecolor|bodycolor|caretcolor|text|-webkit-text-fill-color)$/.test(k)) return 'text';
    if (/^(background|backgroundcolor|background-color|bg|bgcolor|fillcolor)$/.test(k)) return 'background';
    if (/border|outline|ring|divider|linecolor|drawcolor/.test(k)) return 'border';
    if (/^(fill|stroke)$/.test(k)) return k;
    if (/stop-?color|flood/.test(k)) return 'stop';
    return 'other';
}
function gradientOpen(context) {
    const at = context.lastIndexOf('gradient(');
    if (at < 0) return false;
    let depth = 1;
    for (let i = at + 9; i < context.length; i++) {
        if (context[i] === '(') depth++;
        else if (context[i] === ')') depth--;
        if (depth === 0) return false;
    }
    return true;
}
const TW_UTIL_ROLE = { bg: 'bg', text: 'text', border: 'border', ring: 'border', divide: 'border', outline: 'border', from: 'gradient', via: 'gradient', to: 'gradient', shadow: 'shadow', fill: 'svg', stroke: 'svg' };

function classify({ before, context, pos, regions, scope, kind }) {
    if (scope === 'css') {
        const k = findKey(before);
        return `css:${k ? k.key : 'value'}`;
    }
    const arbitrary = /(?:^|[\s"'`:{(])(?:[a-z0-9-]+:)*([a-z]+)(?:-[a-z]+)*-\[[^\]\s"'`]*$/.exec(before);
    if (arbitrary) return `class:${TW_UTIL_ROLE[arbitrary[1]] || 'other'}`;
    if (kind === 'pdf-rgb') return 'pdf';
    const region = regionAt(regions, pos);
    if (region && region.startsWith('chart')) return region;
    const inGradient = gradientOpen(context);
    let k = findKey(before);
    if (!k) k = findKey(context);
    const role = roleOf(k && k.key);
    if (region === 'style') return `style:${inGradient ? 'gradient' : role}`;
    if (inGradient) return 'gradient';
    if (k && k.op === '=' && /=\{?\s*["'`]?$/.test(before) && /^(fill|stroke|stopColor|stop-color|floodColor)$/.test(k.key)) return `svg:${role}`;
    if (k && /^(fill|stroke|stopColor|stop-color|floodColor)$/.test(k.key)) return `svg:${role}`;
    if (scope === 'export') return `pdf:${role}`;
    if (k && k.op === '=' && /=\s*["'`]?$/.test(before) && /<\w[^>]*$/.test(context)) return `prop:${k.key}`;
    if (k && k.op === ':' && COLOURISH.test(k.key)) return `data:${k.key}`;
    if (k && k.op === '=' && COLOURISH.test(k.key)) return `js:${k.key}`;
    return 'js:value';
}

/* ───────────────────────── what the colour seems to mean (words on the same line) ───────────────────────── */
const MEANING_RULES = [
    [/princip/i, 'principal'],
    [/interest/i, 'interest'],
    [/invest|deposit|contribut/i, 'invested'],
    [/return|gain|profit|earn|maturity|corpus|growth/i, 'returns/gain'],
    [/paid|saved|saving|success|complete|positive|income|onTrack|good|excellent|best|eligible/i, 'success/positive'],
    [/warn|caution|pending|moderate|watch|amber|almost|fair/i, 'warning'],
    [/error|danger|overdue|loss|negative|expense|delete|remove|overBudget|poor|risk|exceed|penalt/i, 'error/negative'],
    [/\b(info|tip|note|hint)\b|Tip\b|Info\b/, 'info'],
    [/active|selected|===|current|checked|isOn\b/i, 'active/selected'],
    [/disabled|muted|placeholder|secondary/i, 'muted'],
    [/shadow/i, 'shadow'],
    [/overlay|backdrop|modal|rgba\(0, ?0, ?0/i, 'overlay'],
    [/gradient/i, 'gradient'],
    [/\btax|tds|gst/i, 'tax'],
    [/emi\b|loan/i, 'loan/EMI'],
    [/category|cat\b|icon/i, 'category/icon accent'],
];
function meaningsOf(line) {
    const found = [];
    for (const [re, label] of MEANING_RULES) if (re.test(line)) found.push(label);
    return found;
}

/* ───────────────────────── scan ───────────────────────── */
const HEX_RE = /(?<![&\w\\])#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_])/g;
const FUNC_RE = /\b(rgba?|hsla?)\(\s*([\d.]+)(?:deg)?%?\s*[,\s]\s*([\d.]+)%?\s*[,\s]\s*([\d.]+)%?(?:\s*[,/]\s*([\d.]+%?))?/g;
const SUFFIX_TEMPLATE_RE = /\$\{([^{}]+)\}([0-9a-fA-F]{2})(?![0-9a-zA-Z_%.])/g;
const SUFFIX_CONCAT_RE = /([\w$.?\])]+)\s*\+\s*['"]([0-9a-fA-F]{2})['"]/g;
const NAMED_RE = /\b(color|background|backgroundColor|borderColor|fill|stroke|stopColor)\s*[:=]\s*(?:[^,;{}]*[?:]\s*)?["'](white|black)["']/g;
const PDF_CALL_RE = /\bset(Text|Fill|Draw)Color\(\s*(\d{1,3})\s*(?:,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*)?\)/g;
const PDF_TUPLE_RE = /\[\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\]/g;
const SUFFIX_EXPR_OK = /colou?r|accent|tint|border|card|bg|text|theme|gold|hex|fill|stroke|\bc\.|\bet\./i;

const TW_FAMILIES = Object.keys(TW).join('|');
const TOKEN_NAMES = 'background|foreground|card-foreground|card|muted-foreground|muted|border|input|primary-foreground|primary|secondary-foreground|secondary|accent-foreground|accent|destructive-foreground|destructive|success-foreground|success|warning-foreground|warning';
const CLASS_RE = new RegExp(
    `(?<![\\w/-])((?:[a-z0-9-]+:)*)(bg|text|border(?:-[trblxy])?|ring(?:-offset)?|from|via|to|divide|outline|fill|stroke|shadow|accent|caret|decoration|placeholder)-(?:((?:${TW_FAMILIES})-(?:50|[1-9]00|950))|(white|black)|(brand-(?:green|blue|gold|purple|red)|dark-(?:bg|card|border)|light-(?:bg|card|border))|(${TOKEN_NAMES}))(?:/(\\d{1,3}))?(?![\\w-])`,
    'g',
);

const occurrences = [];
const patchSelectors = [];
const census = { palette: {}, basic: {}, custom: {}, token: {}, tokenWithOpacity: {} };
const bump = (obj, key, n = 1) => { obj[key] = (obj[key] || 0) + n; };
const files = walk(SRC).sort();
let filesScanned = 0;

for (const file of files) {
    const relPath = rel(file);
    const raw = fs.readFileSync(file, 'utf8');
    const isCss = relPath.endsWith('.css');
    const scope = scopeOf(relPath, raw);
    const text = stripComments(raw, isCss);
    const isChartFile = /react-chartjs-2|from ['"]chart\.js/.test(raw);
    const regions = isCss ? [] : findRegions(text, isChartFile);
    filesScanned++;

    const lineStarts = [0];
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1);
    const lineOf = (pos) => {
        let lo = 0;
        let hi = lineStarts.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= pos) lo = mid; else hi = mid - 1; }
        return lo;
    };
    const tokenLine = (lineText) => isCss && /^\s*--(?!tw-)[\w-]+\s*:/.test(lineText);

    const record = (pos, rawText, kind, colour, alpha) => {
        const li = lineOf(pos);
        const lineStart = lineStarts[li];
        const lineEnd = li + 1 < lineStarts.length ? lineStarts[li + 1] - 1 : text.length;
        const lineText = text.slice(lineStart, lineEnd);
        if (tokenLine(lineText)) return;
        const before = text.slice(lineStart, pos);
        const context = text.slice(lineStarts[Math.max(0, li - 5)], pos);
        const usage = classify({ before, context, pos, regions, scope, kind });
        const exact = colour ? TW_BY_HEX.get(colour) || null : null;
        occurrences.push({
            file: relPath,
            line: li + 1,
            col: pos - lineStart + 1,
            scope,
            kind,
            raw: rawText,
            colour,
            alpha,
            usage,
            tokens: colour ? TOKENS.get(colour) || [] : [],
            tailwind: exact,
            meanings: meaningsOf(lineText),
            snippet: lineText.trim().replace(/\s+/g, ' ').slice(0, 180),
        });
    };

    if (isCss) {
        for (const m of text.matchAll(/\\\[\\#([0-9a-fA-F]{3,8})\\\]/g)) {
            patchSelectors.push({ line: lineOf(m.index) + 1, colour: parseHexDigits(m[1]).hex });
        }
    }
    for (const m of text.matchAll(HEX_RE)) {
        const c = parseHexDigits(m[1]);
        record(m.index, m[0], 'hex', c.hex, c.alpha);
    }
    for (const m of text.matchAll(FUNC_RE)) {
        const alpha = m[5] === undefined ? null : m[5].endsWith('%') ? parseFloat(m[5]) / 100 : parseFloat(m[5]);
        const colour = m[1].startsWith('hsl') ? hslToHex(+m[2], +m[3], +m[4]) : '#' + hex2(+m[2]) + hex2(+m[3]) + hex2(+m[4]);
        record(m.index, m[0] + ')', m[1].startsWith('hsl') ? 'hsl' : 'rgb', colour, alpha);
    }
    if (!isCss) {
        for (const m of text.matchAll(SUFFIX_TEMPLATE_RE)) {
            if (/#[0-9a-fA-F]{3,8}/.test(m[1]) && !/\?\?|\|\|/.test(m[1])) continue;
            const li = lineOf(m.index);
            const lineText = text.slice(lineStarts[li], lineStarts[li + 1] ?? text.length);
            if (!SUFFIX_EXPR_OK.test(m[1]) && !/colou?r|background|border|shadow/i.test(lineText)) continue;
            record(m.index, m[0], 'alpha-suffix', null, +(parseInt(m[2], 16) / 255).toFixed(3));
        }
        for (const m of text.matchAll(SUFFIX_CONCAT_RE)) {
            const li = lineOf(m.index);
            const lineText = text.slice(lineStarts[li], lineStarts[li + 1] ?? text.length);
            if (!SUFFIX_EXPR_OK.test(m[1]) && !/colou?r|background|border|shadow/i.test(lineText)) continue;
            record(m.index, m[0], 'alpha-suffix', null, +(parseInt(m[2], 16) / 255).toFixed(3));
        }
        for (const m of text.matchAll(NAMED_RE)) {
            const at = m.index + m[0].lastIndexOf(m[2]);
            record(at, m[2], 'named', m[2] === 'white' ? '#FFFFFF' : '#000000', null);
        }
        if (scope === 'export') {
            for (const m of text.matchAll(PDF_CALL_RE)) {
                const [r, g, b] = m[3] === undefined ? [m[2], m[2], m[2]] : [m[2], m[3], m[4]];
                record(m.index, m[0], 'pdf-rgb', '#' + hex2(+r) + hex2(+g) + hex2(+b), null);
            }
            for (const m of text.matchAll(PDF_TUPLE_RE)) {
                record(m.index, m[0], 'pdf-rgb', '#' + hex2(+m[1]) + hex2(+m[2]) + hex2(+m[3]), null);
            }
        }
        for (const m of text.matchAll(CLASS_RE)) {
            const util = (m[1].includes('dark:') ? 'dark:' : '') + m[2].replace(/-[trblxy]$/, '');
            if (m[3]) { bump(census.palette, `${util}-${m[3]}`); }
            else if (m[4]) { bump(census.basic, `${util}-${m[4]}`); }
            else if (m[5]) { bump(census.custom, `${util}-${m[5]}`); }
            else if (m[6]) {
                bump(census.token, `${util}-${m[6]}`);
                // tailwind.config.js maps tokens to a bare var(--x); Tailwind 3 cannot add opacity to that,
                // so a class such as border-border/50 produces no CSS at all.
                if (m[7]) bump(census.tokenWithOpacity, `${util}-${m[6]}/${m[7]}`);
            }
        }
    }
}
occurrences.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line || a.col - b.col));

/* ───────────────────────── aggregate ───────────────────────── */
const countBy = (list, keyFn) => {
    const out = {};
    for (const item of list) bump(out, keyFn(item));
    return out;
};
const sorted = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
const top = (obj, n) => sorted(obj).slice(0, n).map(([k, v]) => `${k} ${v}`).join(', ');

const total = occurrences.length;
const byScope = countBy(occurrences, (o) => o.scope);
const byKind = countBy(occurrences, (o) => o.kind);
// data:colour-prop = a colour in an object literal ({ label, color: '#..' }); js:value = a variable, ternary or argument;
// prop:jsx = a JSX prop such as <Icon color="#fff" />; css:rule = a declaration in index.css.
const usageGroup = (u) => (u.startsWith('data:') ? 'data:colour-prop' : u.startsWith('js:') ? 'js:value' : u.startsWith('prop:') ? 'prop:jsx' : u.startsWith('css:') ? 'css:rule' : u);
const byUsage = countBy(occurrences, (o) => usageGroup(o.usage));
const withColour = occurrences.filter((o) => o.colour);
const isThemeToken = (o) => o.tokens.some((t) => !t.startsWith('tw '));
const matchCounts = {
    'equals a theme token (CSS variable, colors.ts or expenseTheme)': withColour.filter(isThemeToken).length,
    'equals only a fixed colour of tailwind.config.js (brand-*, dark-*, light-*)': withColour.filter((o) => o.tokens.length && !isThemeToken(o)).length,
    'equals a Tailwind palette colour (no token)': withColour.filter((o) => !o.tokens.length && o.tailwind).length,
    'neither (custom colour)': withColour.filter((o) => !o.tokens.length && !o.tailwind).length,
    'no base colour (alpha suffix on a variable)': occurrences.length - withColour.length,
};

const perFile = {};
for (const o of occurrences) {
    const f = (perFile[o.file] ||= { file: o.file, scope: o.scope, count: 0, colours: new Set(), kinds: {}, usages: {} });
    f.count++;
    if (o.colour) f.colours.add(o.colour);
    bump(f.kinds, o.kind);
    bump(f.usages, usageGroup(o.usage));
}
const fileRows = Object.values(perFile).sort((a, b) => b.count - a.count || (a.file < b.file ? -1 : 1));

const perColour = {};
for (const o of withColour) {
    const c = (perColour[o.colour] ||= { colour: o.colour, count: 0, files: new Set(), usages: {}, meanings: {}, alphas: {}, tokens: o.tokens, tailwind: o.tailwind });
    c.count++;
    c.files.add(o.file);
    bump(c.usages, usageGroup(o.usage));
    for (const mng of o.meanings) bump(c.meanings, mng);
    if (o.alpha !== null && o.alpha !== undefined) bump(c.alphas, String(o.alpha));
}
const colourRows = Object.values(perColour).sort((a, b) => b.count - a.count || (a.colour < b.colour ? -1 : 1));
for (const c of colourRows) {
    if (!c.tailwind) { const n = nearestTailwind(c.colour); c.nearest = `~${n.name} (d=${n.distance})`; }
}
const uiTotal = (byScope.ui || 0) + (byScope.css || 0);
const uiFiles = fileRows.filter((f) => f.scope === 'ui' || f.scope === 'css').length;

const censusTotals = Object.fromEntries(Object.entries(census).map(([k, v]) => [k, Object.values(v).reduce((a, b) => a + b, 0)]));
const paletteByFamily = {};
for (const [cls, n] of Object.entries(census.palette)) bump(paletteByFamily, cls.split('-').at(-2), n);

/* ───────────────────────── output ───────────────────────── */
const nameOf = (c) => [c.tokens.length ? c.tokens.join('; ') : '', c.tailwind ? `tw ${c.tailwind}` : c.nearest || ''].filter(Boolean).join(' / ');
const pad = (s, n) => String(s).padEnd(n);
const padL = (s, n) => String(s).padStart(n);

function buildMarkdown() {
    const L = [];
    L.push('# Hard-coded colours in the FinCalix app');
    L.push('');
    L.push(`Generated by \`node scripts/ui-audit/hex-report.mjs\` on ${new Date().toISOString().slice(0, 10)}. Do not edit by hand.`);
    L.push('');
    L.push('Scanned `src/**/*.{ts,tsx,css}` without `src/landing/**`, `src/theme/**`, `src/locales/**`, `src/data/quotes/**` and without the token definitions in `src/index.css`.');
    L.push('');
    L.push('## Totals');
    L.push('');
    L.push(`- **Total hard-coded colours: ${total}** in ${fileRows.length} files (${filesScanned} files scanned, ${colourRows.length} different colours).`);
    L.push(`- Screens and components plus the patch rules in index.css (\`--max-ui\`): **${uiTotal}** in ${uiFiles} files.`);
    L.push(`- By scope: ${top(byScope, 10)}. (ui = pages, components; data = registries, stores, utils; export = PDF and Excel builders; css = index.css patch rules.)`);
    L.push(`- By kind: ${top(byKind, 10)}.`);
    L.push(`- By use: ${top(byUsage, 30)}.`);
    for (const [k, v] of Object.entries(matchCounts)) L.push(`- ${k}: ${v}`);
    L.push(`- index.css has ${patchSelectors.length} selectors that patch a hard-coded class such as \`.bg-\\[\\#0F172A\\]\` (not counted; they go away when the class does).`);
    L.push('');
    L.push('## Tailwind classes (not counted in the total)');
    L.push('');
    L.push(`- Theme-token classes (\`bg-card\`, \`text-foreground\` ...): ${censusTotals.token}`);
    L.push(`- Tailwind palette classes (\`text-emerald-500\`, \`bg-slate-800\` ...): ${censusTotals.palette}`);
    L.push(`- white / black classes: ${censusTotals.basic}`);
    L.push(`- Custom fixed classes from tailwind.config.js (\`bg-brand-green\`, \`bg-dark-card\` ...): ${censusTotals.custom}`);
    L.push('');
    L.push(`Token classes: ${top(census.token, 40)}`);
    L.push('');
    L.push(`**Token classes with an opacity modifier: ${censusTotals.tokenWithOpacity}.** tailwind.config.js maps each token to a bare \`var(--x)\`, and Tailwind 3 cannot add opacity to that, so these classes produce no CSS (check: \`dist/assets/index-*.css\` has \`.border-border\` but no \`.border-border\\/50\`). ${top(census.tokenWithOpacity, 60)}`);
    L.push('');
    L.push(`Palette families: ${top(paletteByFamily, 30)}`);
    L.push('');
    L.push(`Top palette classes: ${top(census.palette, 80)}`);
    L.push('');
    L.push(`Custom classes: ${top(census.custom, 40)}`);
    L.push('');
    L.push(`white / black: ${top(census.basic, 20)}`);
    L.push('');
    L.push('## Per file (sorted by count)');
    L.push('');
    L.push('| # | File | Scope | Count | Different colours | Kinds | Uses |');
    L.push('|---:|---|---|---:|---:|---|---|');
    fileRows.forEach((f, i) => L.push(`| ${i + 1} | ${f.file} | ${f.scope} | ${f.count} | ${f.colours.size} | ${top(f.kinds, 6)} | ${top(f.usages, 6)} |`));
    L.push('');
    L.push('## Per colour (sorted by count)');
    L.push('');
    L.push('"Seems to mean" counts the words found on the same lines (principal, interest, paid, error ...). It is a hint, not a decision.');
    L.push('');
    L.push('| # | Colour | Count | Files | Token / Tailwind name | How it is used | Seems to mean | Alpha values |');
    L.push('|---:|---|---:|---:|---|---|---|---|');
    colourRows.forEach((c, i) => L.push(`| ${i + 1} | \`${c.colour}\` | ${c.count} | ${c.files.size} | ${nameOf(c) || '-'} | ${top(c.usages, 5)} | ${top(c.meanings, 4) || '-'} | ${top(c.alphas, 4) || '-'} |`));
    L.push('');
    L.push('## Every occurrence');
    L.push('');
    let current = null;
    for (const o of occurrences) {
        if (o.file !== current) {
            current = o.file;
            L.push('');
            L.push(`### ${o.file} (${perFile[o.file].count})`);
            L.push('');
            L.push('| Line | Found | Colour | Kind | Use | Token / Tailwind |');
            L.push('|---:|---|---|---|---|---|');
        }
        const name = [o.tokens.join('; '), o.tailwind ? `tw ${o.tailwind}` : ''].filter(Boolean).join(' / ');
        const alpha = o.alpha !== null && o.alpha !== undefined ? ` a=${o.alpha}` : '';
        L.push(`| ${o.line} | \`${o.raw.replace(/\|/g, '\\|').replace(/`/g, "'")}\` | ${o.colour || '(variable)'}${alpha} | ${o.kind} | ${o.usage} | ${name || '-'} |`);
    }
    L.push('');
    return L.join('\n');
}

if (!NO_WRITE) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(OUT_MD, buildMarkdown(), 'utf8');
}

let failed = false;
const budgetLines = [];
if (MAX_TOTAL !== null) {
    const ok = total <= MAX_TOTAL;
    if (!ok) failed = true;
    budgetLines.push(`${ok ? 'PASS' : 'FAIL'}: total ${total} ${ok ? '<=' : '>'} budget ${MAX_TOTAL} (--max)`);
}
if (MAX_UI !== null) {
    const ok = uiTotal <= MAX_UI;
    if (!ok) failed = true;
    budgetLines.push(`${ok ? 'PASS' : 'FAIL'}: screens and components ${uiTotal} ${ok ? '<=' : '>'} budget ${MAX_UI} (--max-ui)`);
}

if (AS_JSON) {
    process.stdout.write(JSON.stringify({
        generated: new Date().toISOString().slice(0, 10),
        filesScanned,
        total,
        uiTotal,
        filesWithColours: fileRows.length,
        differentColours: colourRows.length,
        byScope,
        byKind,
        byUsage,
        matchCounts,
        budget: { max: MAX_TOTAL, maxUi: MAX_UI, failed },
        files: fileRows.map((f) => ({ file: f.file, scope: f.scope, count: f.count, colours: f.colours.size, kinds: f.kinds, usages: f.usages })),
        colours: colourRows.map((c) => ({ colour: c.colour, count: c.count, files: c.files.size, tokens: c.tokens, tailwind: c.tailwind, nearest: c.nearest || null, usages: c.usages, meanings: c.meanings, alphas: c.alphas })),
        patchSelectors,
        tailwindClasses: census,
        occurrences,
    }, null, 1) + '\n');
} else {
    const out = [];
    out.push('FinCalix hard-coded colour report');
    out.push('=================================');
    out.push(`Files scanned: ${filesScanned}`);
    out.push('');
    out.push(`TOTAL HARD-CODED COLOURS: ${total}  (in ${fileRows.length} files, ${colourRows.length} different colours)`);
    out.push(`  screens + components + index.css patches: ${uiTotal}  (in ${uiFiles} files)`);
    out.push(`  by scope: ${top(byScope, 10)}`);
    out.push(`  by kind:  ${top(byKind, 10)}`);
    out.push(`  by use:   ${top(byUsage, 30)}`);
    for (const [k, v] of Object.entries(matchCounts)) out.push(`  ${k}: ${v}`);
    out.push('');
    out.push(`Tailwind classes (not counted): token ${censusTotals.token}, palette ${censusTotals.palette}, white/black ${censusTotals.basic}, custom brand/dark ${censusTotals.custom}`);
    out.push(`  token classes with an opacity modifier (produce no CSS today): ${censusTotals.tokenWithOpacity}`);
    out.push('');
    out.push('Top 25 files');
    fileRows.slice(0, 25).forEach((f, i) => out.push(`${padL(i + 1, 3)}  ${padL(f.count, 4)}  ${pad(f.scope, 6)} ${f.file}`));
    out.push('');
    out.push('Top 30 colours');
    colourRows.slice(0, 30).forEach((c, i) => out.push(`${padL(i + 1, 3)}  ${c.colour}  ${padL(c.count, 4)}  ${pad(nameOf(c).slice(0, 44), 44)}  ${top(c.usages, 3)}  |  ${top(c.meanings, 3)}`));
    out.push('');
    if (!NO_WRITE) out.push(`Full report: ${rel(OUT_MD)}`);
    for (const b of budgetLines) out.push(b);
    if (!budgetLines.length) out.push(`No budget given. To hold this number: node scripts/ui-audit/hex-report.mjs --max ${total}`);
    console.log(out.join('\n'));
}
if (AS_JSON && budgetLines.length) for (const b of budgetLines) console.error(b);
process.exit(failed ? 1 : 0);
