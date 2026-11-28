// QA audit: routing. Visits every route and every clickable navigation element of the app
// (the production build, opened as dev mode does in a browser) and reports what does not open
// the right screen, does not come back with Back, shows a blank or broken screen, or loops.
//
//   table       route table (src/App.tsx), registry paths, aliases, every navigate()/route literal in src
//   refresh     every route loaded directly and refreshed, empty and seeded profile; invalid ids; old URLs
//   search      Home search: every registered tool by name, My Loans keywords, schemes, empty state
//   arrow       in-app back arrow on every screen, opened from a notification (so there is history)
//   nav         bottom navigation from seven screens
//   crawl       every clickable element on Home, lists, schemes, Profile, Settings, expenses, My Loans, notifications…
//   calc-crawl  every clickable element on every calculator and tool
//   actions     the controls the two crawls leave out because they delete, export or share data: each one is
//               clicked in its own fresh profile; an export must save a real file (kept in
//               release-evidence/ui-audit/exports/), a share must hand over clean text, a delete must ask or
//               remove, Cancel must keep the data, and the screen afterwards must work
//   saved      saved loans, cards, goals and saved calculations reopen with their values
//   settings    theme and language changes keep the screen
//   links       outside links open through the app's link opener and the app's address stays
//
//   npm run build:web
//   node scripts/qa-routes.mjs                 everything (about 10 minutes)
//   node scripts/qa-routes.mjs --ci            table, refresh, search, arrow, nav: must hold on every build
//   node scripts/qa-routes.mjs --only arrow    one or more sections (comma separated)
//   node scripts/qa-routes.mjs --only crawl --match Settings     one screen or route
//   --verbose prints every check, --port <n> (default 4332)
//
// Report: release-evidence/ui-audit/routes-report.json (every check) and routes-summary.md.
// Known, accepted failures: scripts/ui-audit/routes-allow.json  [{ "id": "<section>: <label>", "reason": "…" }]
// (used by --ci; every entry needs a reason). Exit code 1 on any failure.
//
// Needs the dev dependency playwright-core and an installed Google Chrome. One browser test at a
// time: the run holds scripts/ui-audit/lock.mjs for as long as its browser is open.
// Not checked here (Android only): hardware Back, the exit toast, the in-app browser (Custom Tabs),
// notification taps from the system tray.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { serveDist } from './landing/serve-dist.mjs';
import { withBrowserLock } from './ui-audit/lock.mjs';
import * as lib from './ui-audit/routes-lib.mjs';
import { EXPENSES } from '../tools/marketing/demo-data.mjs';

const XLSX = createRequire(import.meta.url)('xlsx');   // reads the Excel files the actions section saves

// ── Command line ────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const CI = flag('--ci');
const VERBOSE = flag('--verbose');
const ONLY = String(opt('--only', '')).split(',').map((s) => s.trim()).filter(Boolean);
const MATCH = String(opt('--match', '')).toLowerCase();
const PORT = Number(opt('--port', 4332));
const OUT = 'release-evidence/ui-audit';
const ALLOW_FILE = 'scripts/ui-audit/routes-allow.json';
const SECTIONS = ['table', 'refresh', 'search', 'arrow', 'nav', 'crawl', 'calc-crawl', 'actions', 'saved', 'settings', 'links'];
const CI_SECTIONS = ['table', 'refresh', 'search', 'arrow', 'nav'];
const want = (s) => (ONLY.length ? ONLY.some((o) => (SECTIONS.includes(o) ? o === s : s.includes(o))) : CI ? CI_SECTIONS.includes(s) : true);
const matches = (...texts) => !MATCH || texts.some((t) => String(t).toLowerCase().includes(MATCH));
const VIEWPORT = { width: 360, height: 800 };
let BASE = '';

// ── Results ─────────────────────────────────────────────────────────────────
const results = [];
const crawlStats = [];
const timings = {};
const short = (s, n = 150) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
function rec(section, status, label, d = {}) {
    const r = { section, status, label, id: `${section}: ${label}`, ...d };
    results.push(r);
    const tail = d.expected !== undefined || d.actual !== undefined ? `  [expected: ${short(d.expected ?? '-')} | actual: ${short(d.actual ?? '-')}]` : d.note ? `  [${short(d.note)}]` : '';
    if (status === 'fail') console.log(`  ✗ ${label}${tail}`);
    else if (status === 'warn') console.log(`  ! ${label}${tail}`);
    else if (VERBOSE) console.log(`  ${status === 'pass' ? '✓' : '·'} ${label}${status === 'info' ? tail : ''}`);
    return r;
}
const check = (section, label, ok, d = {}) => { rec(section, ok ? 'pass' : 'fail', label, d); return !!ok; };

async function runSection(name, title, fn) {
    if (!want(name)) return;
    console.log(`\n${title}`);
    const t0 = Date.now();
    const from = results.length;
    try {
        await fn(name);
    } catch (err) {
        rec(name, 'fail', `${name} section stopped`, { actual: String(err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err), cause: 'the audit itself stopped (not an app result)' });
    }
    const mine = results.slice(from);
    const n = (s) => mine.filter((r) => r.status === s).length;
    timings[name] = Math.round((Date.now() - t0) / 1000);
    console.log(`  ✓ ${n('pass')} passed, ${n('fail')} failed, ${n('warn')} notes, ${n('info')} recorded  (${timings[name]} s)`);
}

// ── Static data ─────────────────────────────────────────────────────────────
const table = lib.readRouteTable();
const data = await lib.readAppData();
const T = (k) => lib.tr(k);
const tools = [...data.allCalcs, ...data.appTools.filter((a) => !data.allCalcs.some((c) => c.path === a.path))].map((c) => ({ ...c, name: T(c.nameKey) }));
const toolByName = new Map(tools.map((c) => [c.name, c]));
const schemeByName = new Map(data.schemes.map((s) => [s.name, s]));
const NAMESPACES = Object.keys(lib.locale('en'));
const realPaths = new Set(table.real.map((r) => r.path));

/** Component → source file, from the lazy imports in src/App.tsx. */
const COMPONENT_FILE = (() => {
    const out = {};
    const src = fs.readFileSync(lib.APP_TSX, 'utf8');
    for (const m of src.matchAll(/const\s+(\w+)\s*=\s*l(?:r|azy)\(\(\)\s*=>\s*(?:lazyRetry\(\(\)\s*=>\s*)?import\('\.\/([^']+)'\)/g)) out[m[1]] = `src/${m[2]}.tsx`;
    return out;
})();
const fileOfRoute = (pathname) => { const r = lib.findRoute(table, pathname); return r ? COMPONENT_FILE[r.component] || null : null; };

/** Every app source file (not the website), as lines. */
const SOURCES = (() => {
    const out = [];
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = `${dir}/${e.name}`;
            if (e.isDirectory()) { if (p !== 'src/landing' && e.name !== 'locales') walk(p); } else if (/\.(tsx|ts)$/.test(e.name)) out.push({ file: p, lines: fs.readFileSync(p, 'utf8').split('\n') });
        }
    };
    walk('src');
    return out;
})();
function grepSrc(re, { file, max = 3 } = {}) {
    const hits = [];
    for (const s of SOURCES) {
        if (file && s.file !== file) continue;
        s.lines.forEach((l, i) => { if (hits.length < max && re.test(l)) hits.push(`${s.file}:${i + 1}`); });
    }
    return hits;
}
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The line of a screen's back arrow handler: the onClick nearest above its ArrowLeft icon. */
function hintBackArrow(pathname) {
    const file = fileOfRoute(pathname);
    const src = SOURCES.find((s) => s.file === file);
    if (!src) return file || '';
    for (let i = 0; i < src.lines.length; i++) {
        if (!/<(ArrowLeft|ChevronLeft)\b/.test(src.lines[i])) continue;
        for (let j = i; j >= Math.max(0, i - 8); j--) if (/onClick=/.test(src.lines[j])) return `${file}:${j + 1}  ${short(src.lines[j].trim(), 110)}`;
    }
    return file;
}
/** Where the app navigates to a path: navigate('/x') / navigate(`/x/${id}`) literals. */
function hintNavigate(target, originPath) {
    const seg = target.split('?')[0];
    const prefix = seg.split('/').slice(0, 3).join('/');
    const own = fileOfRoute(originPath || '');
    const exact = new RegExp(`navigate\\(\\s*['"\`]${esc(seg)}['"\`?]`);
    const loose = new RegExp(`navigate\\(\\s*['"\`]${esc(prefix)}`);
    const hits = [...(own ? grepSrc(exact, { file: own }) : []), ...grepSrc(exact), ...(own ? grepSrc(loose, { file: own }) : [])];
    return [...new Set(hits)].slice(0, 3).join(', ');
}

// ── In-page helpers (installed before the app starts, on every document) ────
function qaInit({ seed, namespaces }) {
    try {
        if (!localStorage.getItem('__qa_seeded')) {
            for (const k of Object.keys(seed)) localStorage.setItem(k, seed[k]);
            localStorage.setItem('__qa_seeded', '1');
        }
        sessionStorage.setItem('__qa_docs', String(Number(sessionStorage.getItem('__qa_docs') || 0) + 1));
    } catch (e) { /* storage is not available on this document */ }
    const opened = [];
    window.open = function (u) { opened.push(String(u)); return null; };   // the app's link opener ends here in a browser
    // What the app hands to the share sheet, the clipboard or the printer is recorded instead of shown.
    const shared = [];
    const asText = (d) => { try { return JSON.stringify({ title: d && d.title, text: d && d.text, url: d && d.url, files: d && d.files ? d.files.length : undefined }); } catch (e) { return String(d); } };
    try { Object.defineProperty(navigator, 'share', { configurable: true, value: function (d) { shared.push('share ' + asText(d)); return Promise.resolve(); } }); } catch (e) { /* not configurable here */ }
    try { Object.defineProperty(navigator, 'canShare', { configurable: true, value: function () { return true; } }); } catch (e) { /* not configurable here */ }
    try { if (navigator.clipboard) navigator.clipboard.writeText = function (t) { shared.push('copy ' + String(t)); return Promise.resolve(); }; } catch (e) { /* no clipboard */ }
    window.print = function () { shared.push('print'); };
    const NS = new Set(namespaces);
    const TLD = /\.(com|in|org|gov|net|io|co|nic|html|pdf|json|js|png|jpg|app)$/i;
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const vis = (el) => {
        if (!el || !el.isConnected) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return false;
        const s = getComputedStyle(el);
        return s.visibility !== 'hidden' && s.display !== 'none';
    };
    const nav = () => document.querySelector('[data-bottom-nav]');
    const banner = () => { const a = document.querySelector('a[href*="play.google.com/store/apps"]'); return a ? (a.closest('.sticky') || a) : null; };
    const iconsOf = (el) => Array.from(el.querySelectorAll('svg')).map((s) => (String(s.getAttribute('class') || '').split(/\s+/).find((c) => c.indexOf('lucide-') === 0) || '').replace('lucide-', '')).filter(Boolean);
    const firstLine = (el) => clean(String(el.innerText || '').split('\n').map((x) => x.trim()).filter(Boolean)[0] || '');
    const unmark = () => document.querySelectorAll('[data-qa-hit]').forEach((e) => e.removeAttribute('data-qa-hit'));
    const fixedLayers = () => {
        const n = nav();
        const out = [];
        for (const el of document.querySelectorAll('div, section, aside, dialog, form')) {
            const cs = getComputedStyle(el);
            if (cs.position !== 'fixed' || cs.visibility === 'hidden' || cs.display === 'none') continue;
            if (n && (el === n || n.contains(el))) continue;
            if (el.hasAttribute('data-back-toast')) continue;
            const r = el.getBoundingClientRect();
            if (r.width * r.height < innerWidth * innerHeight * 0.12) continue;
            if (cs.pointerEvents === 'none' && !clean(el.innerText)) continue;   // decoration
            out.push(el);
        }
        return out;
    };
    const Q = {
        _els: [],
        takeOpened: () => opened.splice(0),
        takeShared: () => shared.splice(0),
        /** Every stored value as length:hash, to see which stores a tap changed. */
        store() {
            const o = {};
            try {
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k.indexOf('__qa') === 0) continue;
                    const v = localStorage.getItem(k) || '';
                    let h = 5381;
                    for (let j = 0; j < v.length; j++) h = ((h << 5) + h + v.charCodeAt(j)) | 0;
                    o[k] = v.length + ':' + h;
                }
            } catch (e) { /* storage is not available */ }
            return o;
        },
        /** Every stored value with its JSON keys sorted, to compare what is stored whatever the order it was written in. */
        storeCanon() {
            // A time stamp written when the profile was seeded differs by seconds between two profiles: keep its day only.
            const now = Date.now();
            const canon = (v) => {
                if (Array.isArray(v)) return v.map(canon);
                if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).sort()) o[k] = canon(v[k]); return o; }
                if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return v.slice(0, 10);
                if (typeof v === 'number' && Math.abs(v - now) < 6 * 3600 * 1000) return 'now';
                return v;
            };
            const out = {};
            try {
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k.indexOf('__qa') === 0) continue;
                    const v = localStorage.getItem(k) || '';
                    try { out[k] = JSON.stringify(canon(JSON.parse(v))); } catch (e) { out[k] = v; }
                }
            } catch (e) { /* storage is not available */ }
            return out;
        },
        /** The text of the sheet or dialog on top. */
        layerText() { const l = fixedLayers().filter((f) => clean(f.innerText)); return l.length ? clean(l[l.length - 1].innerText).slice(0, 220) : ''; },
        /** Mark a button inside the sheet or dialog on top: its export option, its share option, or its "yes, do it" button. */
        markInLayer(kind) {
            unmark();
            const RX = { export: /pdf|excel|xlsx?|csv|download|export|save/i, share: /share|copy|send/i, confirm: /delete|remove|clear|reset|erase|yes|confirm|restore|import|replace|continue|proceed|^ok$/i };
            const no = /^(cancel|close|no|not now|later|back|keep|keep it|go back)$/i;
            const layers = fixedLayers().reverse();
            for (const f of layers) {
                for (const b of f.querySelectorAll('button, [role="button"]')) {
                    if (!vis(b) || b.disabled || b.querySelector('svg.lucide-x')) continue;
                    const t = clean(b.innerText);
                    if (no.test(t)) continue;
                    if (RX[kind].test(t + ' ' + (b.getAttribute('aria-label') || ''))) { b.setAttribute('data-qa-hit', '1'); return t.slice(0, 60) || 'button'; }
                }
            }
            return null;
        },
        docs: () => { try { return Number(sessionStorage.getItem('__qa_docs') || 0); } catch (e) { return -1; } },
        /** What is on screen now: address, history position, heading, text, layers above the page. */
        snap() {
            let text = String(document.body ? document.body.innerText : '');
            for (const el of [nav(), banner()]) { if (el) { const t = el.innerText; if (t) text = text.replace(t, ' '); } }
            text = clean(text);
            const hs = (sel) => Array.from(document.querySelectorAll(sel)).filter(vis).map((h) => clean(h.innerText)).filter(Boolean);
            const heading = hs('h1')[0] || hs('h2')[0] || hs('h3')[0] || text.slice(0, 40);
            const rawKeys = [];
            const re = /\b[a-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9_]*){1,4}\b/g;
            let m;
            while ((m = re.exec(text))) { const tok = m[0]; if (NS.has(tok.split('.')[0]) && !TLD.test(tok) && rawKeys.indexOf(tok) < 0) rawKeys.push(tok); }
            let hash = 5381;
            for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
            // How the screen looks apart from its words: classes, inline styles and field values. A chosen
            // option, a filled bookmark or a picked colour changes this without changing any text.
            let look = 5381;
            const skip = [nav(), banner()];
            for (const el of document.body ? document.body.querySelectorAll('*') : []) {
                if (skip.some((x) => x && x.contains(el))) continue;
                const s = String(el.getAttribute('class') || '') + '|' + String(el.getAttribute('style') || '') + '|' + (el.getAttribute('aria-pressed') || '') + (el.getAttribute('aria-checked') || '') + (el.getAttribute('aria-selected') || '') + (el.getAttribute('fill') || '') + ('value' in el && typeof el.value === 'string' ? el.value : '') + (el.checked ? '1' : '');
                for (let i = 0; i < s.length; i++) look = ((look << 5) + look + s.charCodeAt(i)) | 0;
            }
            const main = document.querySelector('main');
            const st = history.state;
            const n = nav();
            return {
                path: location.pathname, search: location.search, url: location.pathname + location.search,
                idx: st && typeof st.idx === 'number' ? st.idx : null, len: history.length, docs: Q.docs(),
                heading, text: text.slice(0, 2500), textLen: text.length, hash, look, blank: text.length < 12,
                error: /something went wrong/i.test(text), rawKeys,
                overlays: fixedLayers().map((el) => el.tagName.toLowerCase() + '.' + String(el.className || '').slice(0, 40)),
                scroll: Math.round(Math.max(window.scrollY, main ? main.scrollTop : 0)),
                dark: document.documentElement.classList.contains('dark'), hasNav: !!n && vis(n),
                loading: /^\s*Loading\.\.\.\s*$/.test(String(document.body ? document.body.innerText : '')),
            };
        },
        /** Every element a user can tap (outside the bottom navigation and the web-only install banner). */
        list() {
            const n = nav();
            const b = banner();
            const found = [];
            const seen = new Set();
            const add = (el) => { if (!seen.has(el)) { seen.add(el); found.push(el); } };
            document.querySelectorAll('button, a[href], [role="button"], [role="tab"], [role="link"], [role="menuitem"], summary').forEach(add);
            for (const el of document.querySelectorAll('div, li, span, p, article, section, label, tr, img, h3, h4, svg')) {
                if (getComputedStyle(el).cursor !== 'pointer') continue;
                if (el.closest('button, a[href], [role="button"], [role="tab"]')) continue;
                const p = el.parentElement;
                if (p && getComputedStyle(p).cursor === 'pointer') continue;   // inherited from a tappable parent
                if (el.tagName === 'LABEL' && el.querySelector('input')) continue;
                add(el);
            }
            const counts = {};
            const res = [];
            Q._els = [];
            for (const el of found) {
                if (!vis(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
                if ((n && n.contains(el)) || (b && b.contains(el))) continue;
                if (getComputedStyle(el).pointerEvents === 'none') continue;
                const tag = el.tagName.toLowerCase();
                const own = tag === 'svg' ? (String(el.getAttribute('class') || '').split(/\s+/).find((c) => c.indexOf('lucide-') === 0) || '').replace('lucide-', '') : '';
                const icons = own ? [own] : iconsOf(el).slice(0, 4);
                const text = clean(el.innerText).slice(0, 70);
                const hint = clean(el.getAttribute('aria-label') || '') || clean(el.getAttribute('title') || '');
                const label = text || hint || (icons.length ? '[' + icons.join(',') + ']' : '(no label)');
                const key = tag + '|' + label + '|' + icons.join(',');
                counts[key] = (counts[key] || 0) + 1;
                const href = tag === 'a' ? el.getAttribute('href') || '' : '';
                res.push({
                    key, nth: counts[key] - 1, index: res.length, tag, label, hint, title: firstLine(el), icons, href,
                    external: /^https?:/i.test(href) && el.href.indexOf(location.origin) !== 0,
                    hasH3: !!el.querySelector('h3'), nested: !!el.querySelector('button, a[href]'),
                    attrs: Array.from(el.attributes).map((a) => a.name).filter((a) => a.indexOf('data-') === 0 && a !== 'data-qa-hit'),
                });
                Q._els.push(el);
            }
            return res;
        },
        /** Mark one listed element for a real click. */
        mark(key, nth, index) {
            const list = Q.list();
            let i = -1;
            let c = 0;
            for (let k = 0; k < list.length; k++) if (list[k].key === key) { if (c === nth) { i = k; break; } c++; }
            let exact = true;
            if (i < 0 && index != null && list[index]) {
                const a = key.split('|');
                const z = list[index].key.split('|');
                const count = (x) => /^[\d+₹,.\s%]*$/.test(x);
                // Same control whose text is a number that changed (an unread count, a balance); never another item of a list.
                if (a[0] === z[0] && a[a.length - 1] === z[z.length - 1] && count(a.slice(1, -1).join('|')) && count(z.slice(1, -1).join('|'))) { i = index; exact = false; }
            }
            unmark();
            if (i < 0) return null;
            Q._els[i].setAttribute('data-qa-hit', '1');
            return { exact, nested: list[i].nested, tag: list[i].tag, label: list[i].label };
        },
        /** The screen's in-app back arrow: an arrow-left (or chevron-left) button in the top-left corner. */
        markBack() {
            unmark();
            const n = nav();
            const c = Array.from(document.querySelectorAll('button, a, [role="button"]'))
                .filter((el) => vis(el) && !(n && n.contains(el)))
                .map((el) => ({ el, r: el.getBoundingClientRect(), a: el.querySelector('svg.lucide-arrow-left') ? 1 : 0, ch: el.querySelector('svg.lucide-chevron-left') ? 1 : 0, kind: 'button' }));
            // A bare icon with its own click handler (no button around it) also counts.
            for (const svg of document.querySelectorAll('svg.lucide-arrow-left')) {
                if (!vis(svg) || svg.closest('button, a, [role="button"]') || getComputedStyle(svg).cursor !== 'pointer') continue;
                c.push({ el: svg, r: svg.getBoundingClientRect(), a: 1, ch: 0, kind: 'icon' });
            }
            const top = c.filter((x) => (x.a || x.ch) && x.r.top < 220 && x.r.left < 100);
            top.sort((x, y) => (y.a - x.a) || (x.r.top - y.r.top));
            if (!top.length) return false;
            top[0].el.setAttribute('data-qa-hit', '1');
            return top[0].kind === 'icon' ? `icon ${Math.round(top[0].r.width)}x${Math.round(top[0].r.height)}` : 'button';
        },
        /** A way to close the sheet or dialog on top: its X / Cancel / Close button, else its backdrop. */
        markCloser() {
            unmark();
            const layers = fixedLayers();
            const btns = [];
            for (const f of layers) for (const b of f.querySelectorAll('button, [role="button"]')) if (vis(b) && btns.indexOf(b) < 0) btns.push(b);
            const pick = btns.find((b) => b.querySelector('svg.lucide-x'))
                || btns.find((b) => /^(cancel|close|done|ok|okay|got it|not now|no|later|dismiss|back)$/i.test(clean(b.innerText)))
                || btns.find((b) => /close|cancel|dismiss/i.test(b.getAttribute('aria-label') || ''));
            if (pick) { pick.setAttribute('data-qa-hit', '1'); return 'button'; }
            const backdrop = layers.find((f) => !clean(f.innerText));
            if (backdrop) { backdrop.setAttribute('data-qa-hit', '1'); return 'backdrop'; }
            return null;
        },
    };
    window.__qa = Q;
}

// ── Browser helpers ─────────────────────────────────────────────────────────
const LOST = { url: '(page lost)', path: '(page lost)', search: '', idx: null, docs: -1, heading: '', text: '', textLen: 0, hash: 0, blank: true, error: false, rawKeys: [], overlays: [], scroll: 0, dark: false, hasNav: false, lost: true };
async function snap(page) {
    for (let i = 0; i < 3; i++) {
        try { return await page.evaluate(() => window.__qa.snap()); } catch { await page.waitForTimeout(250); }
    }
    return { ...LOST };
}
/** Wait for the screen: lazy chunk loaded (no "Loading..."), something to read. */
async function ready(page, extra = 150) {
    try {
        await page.waitForFunction(() => {
            const t = String(document.body ? document.body.innerText : '').trim();
            return t.length > 0 && t !== 'Loading...' && !!document.querySelector('h1, h2, h3, nav, button');
        }, null, { timeout: 12000 });
    } catch { /* reported by the caller as a blank screen */ }
    await page.waitForTimeout(extra);
}
async function settleNav(page, fromUrl, timeout = 2500, extra = 150) {
    try { await page.waitForFunction((u) => location.pathname + location.search !== u, fromUrl, { timeout }); } catch { /* the address did not change */ }
    await ready(page, extra);
}
async function goBack(page, timeout = 2500) {
    const from = await page.evaluate(() => location.pathname + location.search).catch(() => '');
    await page.evaluate(() => history.back()).catch(() => {});
    await settleNav(page, from, timeout);
}
async function clickMarked(page, { corner = false } = {}) {
    const loc = page.locator('[data-qa-hit="1"]').first();
    try { await loc.click({ timeout: 1800, ...(corner ? { position: { x: 14, y: 12 } } : {}) }); return 'click'; } catch { /* covered or moving: use the element's own click */ }
    try { await loc.evaluate((el) => el.click()); return 'forced'; } catch { return 'failed'; }
}
async function load(page, addr, extra = 250) {
    await page.goto(BASE + addr, { waitUntil: 'load' });
    await ready(page, extra);
}
async function pool(items, size, worker) {
    const queue = items.map((it, i) => [it, i]);
    await Promise.all(Array.from({ length: Math.max(1, Math.min(size, queue.length)) }, async (_, w) => {
        for (let job = queue.shift(); job; job = queue.shift()) await worker(job[0], job[1], w);
    }));
}

/** A fresh profile: its own storage, outside requests blocked (and recorded), pages 360 x 800. */
async function makeContext(browser, storageOpts = {}) {
    const storage = lib.buildStorage({ ...storageOpts, expenses: storageOpts.seeded ? EXPENSES : undefined, schemeIds: storageOpts.seeded ? [data.schemes[0].id, data.schemes[data.schemes.length - 1].id] : [] });
    const context = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: 'block', acceptDownloads: true });
    const mains = new Set();
    await context.route((u) => !u.href.startsWith(BASE), async (route) => {
        const rq = route.request();
        try {
            if (rq.isNavigationRequest() && rq.frame().parentFrame() === null) {
                const pg = rq.frame().page();
                if (mains.has(pg)) pg.__away.push(rq.url());
                else { const opener = await pg.opener().catch(() => null); if (opener && opener.__popups) opener.__popups.push(rq.url()); }
            }
        } catch { /* the page is gone */ }
        await route.abort().catch(() => {});
    });
    context.on('page', (p) => { setTimeout(() => { if (!mains.has(p)) p.close().catch(() => {}); }, 400); });
    await context.addInitScript(qaInit, { seed: storage, namespaces: NAMESPACES });
    const newPage = async () => {
        const p = await context.newPage();
        mains.add(p);
        p.__errors = []; p.__away = []; p.__popups = []; p.__downloads = []; p.__choosers = [];
        p.on('download', (d) => p.__downloads.push(d));
        p.on('pageerror', (e) => p.__errors.push(String(e && e.message ? e.message : e).split('\n')[0]));
        return p;
    };
    return { context, newPage, storage };
}
/**
 * Addresses that the web host answers with a website page even in dev mode (the legal pages,
 * /about and the short guide URLs like /emi have a public page at the same address), so a direct
 * load or a refresh there never reaches the app. Those screens are tested inside the app instead.
 */
const webOnly = new Map();
async function findWebOnly() {
    const shell = fs.readFileSync('dist/app.html', 'utf8');
    const addrs = [...table.real.filter((r) => !r.path.includes(':')).map((r) => r.path), ...table.aliases.map((a) => a.path)];
    await Promise.all(addrs.map(async (a) => {
        const res = await fetch(BASE + a, { redirect: 'manual' });
        const body = res.status === 200 ? await res.text() : '';
        if (body !== shell) webOnly.set(a, res.status === 200 ? 'the website page at the same address' : `HTTP ${res.status} ${res.headers.get('location') || ''}`.trim());
    }));
}
const resetPage = (page) => { page.__errors.length = 0; page.__away.length = 0; page.__popups.length = 0; page.__downloads.length = 0; page.__choosers.length = 0; };
const storeOf = (page) => page.evaluate(() => window.__qa.store()).catch(() => ({}));
/** The stores a tap changed. Housekeeping keys (analytics queue, timestamps of the last check) are not user data. */
const NOISE_KEY = /analytics|queue|last_?(seen|check|sync|open|visit)|session|heartbeat|fincalix_pending_nav/i;
const storeDiff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k] && !NOISE_KEY.test(k));

async function openNotifications(page) {
    await load(page, '/', 200);
    const from = await page.evaluate(() => location.pathname + location.search);
    await page.locator('button:has(svg.lucide-bell)').first().click({ timeout: 5000 });
    await settleNav(page, from);
}
const notifTitle = (addr) => `QA open ${addr}`;
/** Open a screen the way a notification tap does: Home → bell → the notification → the screen. */
async function openVia(page, addr) {
    await openNotifications(page);
    const item = page.locator(`h4:text-is(${JSON.stringify(notifTitle(addr))})`).first();
    await item.scrollIntoViewIfNeeded({ timeout: 5000 });
    await item.click({ timeout: 5000 });
    await settleNav(page, '/notifications');
}

const problemsOf = (s, errors = []) => {
    const p = [];
    if (s.lost) p.push('the app window left the app');
    else if (s.blank) p.push(`blank screen (${s.textLen} characters${s.loading ? ', still "Loading..."' : ''})`);
    if (s.error) p.push('error screen ("Something went wrong")');
    if (errors.length) p.push(`uncaught error: ${errors[0]}`);
    if (s.rawKeys && s.rawKeys.length) p.push(`raw translation key on screen: ${s.rawKeys.slice(0, 3).join(', ')}`);
    return p;
};

// ── 1. Route table ──────────────────────────────────────────────────────────
async function sectionTable(S) {
    check(S, 'every <Route path> in src/App.tsx was read', table.parsed === table.declared, { expected: table.declared, actual: table.parsed, source: lib.APP_TSX });
    const seen = new Map();
    for (const r of table.routes) {
        check(S, `route ${r.path} is declared once`, !seen.has(r.path), { route: r.path, expected: 'one <Route>', actual: seen.has(r.path) ? `lines ${seen.get(r.path)} and ${r.line}` : 'one', source: `${lib.APP_TSX}:${r.line}`, cause: 'duplicate route' });
        seen.set(r.path, r.line);
    }
    check(S, 'an unknown address redirects to Home (replace)', !!table.catchAll && table.catchAll.alias === '/' && table.catchAll.replace, { route: '*', expected: '<Navigate to="/" replace />', actual: table.catchAll ? `to ${table.catchAll.alias}${table.catchAll.replace ? ' replace' : ''}` : 'no catch-all', source: lib.APP_TSX });

    for (const c of [...data.allCalcs, ...data.appTools]) {
        const r = table.routes.find((x) => x.path === c.path);
        check(S, `registry ${c.path} is a real route`, !!r && !r.alias, { route: c.path, element: T(c.nameKey), expected: 'a <Route> that renders a screen', actual: !r ? 'no route (opens Home)' : r.alias ? `an alias of ${r.alias}` : 'real', source: 'src/data/calculatorList.ts', cause: 'registry path without a screen', effect: 'tapping the tool in a list or search opens Home' });
        check(S, `registry ${c.path} has a name`, T(c.nameKey) !== c.nameKey, { route: c.path, expected: 'a text for ' + c.nameKey, actual: T(c.nameKey), source: 'src/locales/en.json', cause: 'missing translation' });
    }
    for (const a of table.aliases) {
        const [to, query] = a.alias.split('?');
        const target = table.routes.find((x) => x.path === to);
        const ok = !!target && !target.alias && to !== a.path;
        check(S, `alias ${a.path} → ${a.alias} lands on a real route in one hop`, ok, { route: a.path, expected: 'a real, non-alias route', actual: !target ? 'no such route (opens Home)' : target.alias ? `another alias (→ ${target.alias})` : to === a.path ? 'itself (loop)' : 'real', source: `${lib.APP_TSX}:${a.line}`, cause: 'alias chain or loop', effect: 'an old link opens Home or bounces' });
        check(S, `alias ${a.path} replaces itself in history`, a.replace, { route: a.path, expected: '<Navigate … replace />', actual: a.replace ? 'replace' : 'push', source: `${lib.APP_TSX}:${a.line}`, cause: 'alias without replace', effect: 'Back from the screen returns to the alias and bounces forward again (Back is stuck)' });
        if (query) rec(S, 'info', `alias ${a.path} adds ?${query}`, { route: a.path });
    }

    // Hardware Back (Android only, read from the source): exit toast on "/" only, one step back everywhere else.
    const appSrc = fs.readFileSync(lib.APP_TSX, 'utf8');
    const backBlock = (appSrc.match(/addListener\('backButton'[\s\S]{0,700}/) || [''])[0];
    check(S, 'hardware Back: exit toast only on Home ("/"), navigate(-1) on every other screen (source)', /pathRef\.current === '\/'/.test(backBlock) && /exitApp\(\)/.test(backBlock) && /else \{\s*navigateRef\.current\(-1\)/.test(backBlock), { route: '/', expected: "if (pathRef.current === '/') toast / exit; else navigate(-1)", actual: backBlock ? short(backBlock.replace(/\s+/g, ' '), 140) : 'backButton listener not found', source: `${lib.APP_TSX}:${appSrc.slice(0, appSrc.indexOf("addListener('backButton'")).split('\n').length}`, note: 'behaviour itself is checked on the Android emulator' });

    // Every address the app's own code navigates to must be a route.
    const NAV = [/navigate\(\s*(['"`])(\/[^'"`]*)\1/g, /\bto=(["'])(\/[^"']*)\1/g, /\b(?:actionRoute|route|path|calcRoute)\s*[:=]\s*(['"`])(\/[^'"`]*)\1/g, /(['"])(\/(?:calculator|expenses|my-loans|scheme|profile|business-tracker)\/[a-z0-9-/]+)\1\s*:/g];
    const literals = new Map();
    for (const s of SOURCES) {
        if (s.file === lib.APP_TSX || /usePageViewTracker|seoRoutes|routeTargets/.test(s.file)) continue;
        s.lines.forEach((line, i) => {
            if (/^\s*(\/\/|\*)/.test(line)) return;
            for (const re of NAV) for (const m of line.matchAll(re)) {
                const raw = m[2];
                if (raw === '/__update') continue;                    // the "update available" notification opens the Play Store
                const p = raw.split('?')[0].replace(/\$\{[^}]*\}/g, 'x').replace(/\/+$/, '') || '/';
                if (!literals.has(p)) literals.set(p, []);
                literals.get(p).push(`${s.file}:${i + 1}`);
            }
        });
    }
    for (const [p, where] of literals) {
        const r = lib.findRoute(table, p);
        if (r && r.alias) { rec(S, 'info', `in-app link to the alias ${p} (kept for old "recently used" entries)`, { route: p, source: where.slice(0, 3).join(', ') }); continue; }
        check(S, `in-app link target ${p} is a route`, !!r, { route: p, expected: 'a <Route> in src/App.tsx', actual: r ? r.path : 'no route: the app shows Home instead', source: where.slice(0, 4).join(', '), cause: 'link to an address that is not a route', effect: 'the tap opens Home instead of the screen' });
    }
    // Outside pages opened without the app's link opener (src/utils/openExternal.ts).
    for (const s of SOURCES) {
        if (/openExternal\.ts$/.test(s.file)) continue;
        s.lines.forEach((line, i) => {
            if (/^\s*(\/\/|\*)/.test(line)) return;
            if (/window\.open\(/.test(line)) rec(S, /market:\/\//.test(line) ? 'info' : 'warn', `window.open used directly at ${s.file}:${i + 1}`, { source: `${s.file}:${i + 1}`, note: short(line.trim(), 120), cause: 'outside page opened without openExternal()', effect: 'in the Android app the page opens in the phone browser, not the in-app browser (to confirm on the emulator)' });
            if (/(window\.)?location\.(href|assign|replace)\s*(=|\()/.test(line) && !/window\.location\.href\)/.test(line)) rec(S, 'warn', `the app window is sent to an address at ${s.file}:${i + 1}`, { source: `${s.file}:${i + 1}`, note: short(line.trim(), 120), cause: 'window.location navigation' });
        });
    }
    console.log(`  routes: ${table.real.length} real + ${table.aliases.length} aliases + catch-all; registry: ${data.allCalcs.length} calculators + ${data.appTools.length} tools; schemes: ${data.schemes.length}; in-app link targets in source: ${literals.size}`);
}

// ── 2. Deep link and refresh ────────────────────────────────────────────────
function addresses(seeded) {
    const list = [];
    for (const r of table.real) {
        if (!r.path.includes(':')) { list.push({ addr: r.path, pattern: r.path }); continue; }
        const real = lib.paramAddresses(r.path, data);
        if (!real) continue;
        if (seeded) real.forEach((addr) => list.push({ addr, pattern: r.path }));
        else if (r.path === '/scheme/:id') list.push({ addr: real[0], pattern: r.path });   // an empty profile has no saved loan, card or business
    }
    return list;
}
async function sectionRefresh(S, browser) {
    for (const r of table.real) if (r.path.includes(':')) check(S, `route ${r.path} has a real address to test`, !!lib.paramAddresses(r.path, data), { route: r.path, expected: 'ids in scripts/ui-audit/routes-lib.mjs paramAddresses()', actual: 'none', cause: 'the audit has no test id for a new parameter route' });
    for (const r of table.real) {
        if (!webOnly.has(r.path) || !matches(r.path)) continue;
        rec(S, 'fail', `${r.path} opened directly (or refreshed) in dev mode on the web is the app screen`, { route: r.path, expected: 'the app shell (app.html), as for every other app route', actual: webOnly.get(r.path), source: 'src/landing/seoRoutes.ts:137 (isAppPath is false for LEGAL_PAGES / STATIC_PAGES / FEATURE_PAGES), middleware.ts:52', cause: 'in dev mode on the web the address is answered by the website page, not the app', effect: 'web dev mode only: a refresh or a direct link on this screen shows the public website page (website header, no app navigation) instead of the app screen; inside the app and on Android the screen is fine' });
    }
    for (const profile of ['empty', 'seeded']) {
        const seeded = profile === 'seeded';
        const ctx = await makeContext(browser, { seeded });
        const pages = [];
        const items = addresses(seeded).filter((it) => matches(it.addr) && !webOnly.has(it.addr));
        const reloadSchemes = new Set(data.schemes.filter((_, i) => i % 10 === 0).map((s) => `/scheme/${s.id}`));
        await pool(items, 6, async ({ addr, pattern }, _i, w) => {
            const page = pages[w] || (pages[w] = await ctx.newPage());
            resetPage(page);
            await load(page, addr, 300);
            const s = await snap(page);
            const who = `[${profile}] ${addr}`;
            const src = fileOfRoute(addr) || '';
            check(S, `${who} stays on its route`, s.url === addr && s.idx !== null, { route: addr, expected: addr, actual: s.url, source: src, cause: s.path === '/' ? 'a route bounces to Home when opened directly' : 'the address changes when the screen is opened directly', effect: 'a deep link, a notification or a refresh shows another screen' });
            const errs = page.__errors.slice();
            const p = problemsOf(s, errs);
            check(S, `${who} renders`, !p.length, { route: addr, expected: 'a screen with a heading and text, no error', actual: p.length ? p.join('; ') : `"${short(s.heading, 60)}" (${s.textLen} characters)`, source: src, cause: p[0] ? p[0].split(':')[0].split(' (')[0] : '', effect: 'the user sees a blank or broken screen' });
            if (pattern === '/scheme/:id' && seeded && !reloadSchemes.has(addr)) return;
            resetPage(page);
            await page.reload({ waitUntil: 'load' });
            await ready(page, 300);
            const s2 = await snap(page);
            const p2 = problemsOf(s2, page.__errors.slice());
            check(S, `${who} is the same screen after a refresh`, s2.url === s.url && s2.heading === s.heading && !p2.length, { route: addr, expected: `${s.url} "${short(s.heading, 50)}"`, actual: `${s2.url} "${short(s2.heading, 50)}"${p2.length ? ' — ' + p2.join('; ') : ''}`, source: src, cause: 'a refresh does not bring the same screen back', effect: 'in dev mode on the web a refresh loses the screen' });
        });
        await ctx.context.close();
    }

    // Invalid ids: a sensible screen with a way back.
    const ctx = await makeContext(browser, { seeded: true });
    const page = await ctx.newPage();
    for (const addr of ['/scheme/nope', '/my-loans/nope', '/expenses/credit-cards/nope', '/business-tracker/nope'].filter((a) => matches(a))) {
        resetPage(page);
        await load(page, addr, 350);
        const s = await snap(page);
        const p = problemsOf(s, page.__errors.slice());
        check(S, `${addr} (unknown id) shows a screen, not a blank page or a crash`, !p.length, { route: addr, expected: 'a "not found" message or the list', actual: p.length ? p.join('; ') : `${s.url} "${short(s.text, 70)}"`, source: fileOfRoute(addr) || '' });
        const els = (await page.evaluate(() => window.__qa.list())).filter((d) => !isDenied(d));
        const hasArrow = await page.evaluate(() => window.__qa.markBack());
        if (!els.length && !hasArrow) {
            rec(S, 'warn', `${addr} (unknown id): no button or back arrow on the screen`, { route: addr, expected: 'a "Back to …" button or a back arrow', actual: s.hasNav ? 'only the bottom navigation and the phone\'s Back lead out' : 'nothing on screen leads out', source: fileOfRoute(addr) || '', cause: '"not found" screen without a way back', effect: 'the user sees a bare message; only the bottom tabs or the phone\'s Back button get them out' });
            continue;
        }
        const d = els[0];
        if (d) await page.evaluate(([k, n, i]) => window.__qa.mark(k, n, i), [d.key, d.nth, d.index]);
        await clickMarked(page);
        await settleNav(page, s.url);
        const s2 = await snap(page);
        const p2 = problemsOf(s2, page.__errors.slice());
        check(S, `${addr} (unknown id): "${short(d ? d.label : 'back arrow', 30)}" leads to a real screen`, s2.url !== s.url && !p2.length && realPaths.has(s2.path), { route: addr, element: d ? d.label : 'back arrow', expected: 'a list or Home', actual: `${s2.url}${p2.length ? ' — ' + p2.join('; ') : ''}`, source: fileOfRoute(addr) || '' });
        if (s2.idx !== null && s.idx !== null && s2.idx > s.idx) {
            await goBack(page);
            const s3 = await snap(page);
            if (s3.url === s.url) rec(S, 'warn', `${addr} (unknown id): after "${short(d ? d.label : 'back', 30)}", Back shows the "not found" screen again`, { route: addr, expected: 'the button replaces the "not found" screen (navigate(…, { replace: true }))', actual: `Back from ${s2.url} returns to ${s3.url}`, source: hintNavigate(s2.path, addr), cause: '"not found" screen stays in history', effect: 'Back shows the "not found" message a second time before leaving' });
        }
    }
    await ctx.context.close();

    // Old URLs (aliases) and an unknown address, opened directly.
    const actx = await makeContext(browser, { seeded: true });
    const apages = [];
    const aliasJobs = [...table.aliases.filter((a) => !webOnly.has(a.path)).map((a) => ({ addr: a.path, to: a.alias, line: a.line })), { addr: '/this-route-does-not-exist', to: '/', line: 0, unknown: true }].filter((a) => matches(a.addr));
    const siteOwned = table.aliases.filter((a) => webOnly.has(a.path)).map((a) => a.path);
    if (siteOwned.length) rec(S, 'info', `${siteOwned.length} old URLs are website pages on the web (dev mode included), so the app's redirect is only reachable inside the app`, { note: siteOwned.join(', '), source: 'src/landing/seoRoutes.ts:137' });
    await pool(aliasJobs, 4, async (a, _i, w) => {
        const page2 = apages[w] || (apages[w] = await actx.newPage());
        resetPage(page2);
        await load(page2, a.addr, 250);
        const s = await snap(page2);
        const p = problemsOf(s, page2.__errors.slice());
        check(S, a.unknown ? 'an unknown address opens Home (no blank page, no 404)' : `old URL ${a.addr} opens ${a.to}`, s.url === a.to && !p.length, { route: a.addr, expected: a.to, actual: `${s.url}${p.length ? ' — ' + p.join('; ') : ''}`, source: a.line ? `${lib.APP_TSX}:${a.line}` : lib.APP_TSX, cause: 'old URL does not reach its screen', effect: 'an old bookmark or shared link opens the wrong screen' });
    });
    await actx.context.close();

    // Every old URL followed inside the app (a notification or an old "recently used" entry):
    // it must land on its screen, and Back must return in one step (no bounce through the alias).
    const inApp = table.aliases.filter((a) => matches(a.path));
    const groups = [];
    for (let i = 0; i < inApp.length; i += 16) groups.push(inApp.slice(i, i + 16));
    await pool(groups, 2, async (group, gi) => {
        const extra = gi === 0 ? [`/emi?loan=${lib.IDS.loan}`] : [];
        const gctx = await makeContext(browser, { seeded: true, notifications: [...group.map((a) => a.path), ...extra] });
        const gp = await gctx.newPage();
        for (const a of [...group, ...extra.map((x) => ({ path: x, alias: '/calculator/loan-emi', line: 0, query: true }))]) {
            try {
                let n0 = await snap(gp);
                if (n0.url !== '/notifications' || n0.idx !== 1) { await openNotifications(gp); n0 = await snap(gp); }
                resetPage(gp);
                const item = gp.locator(`h4:text-is(${JSON.stringify(notifTitle(a.path))})`).first();
                await item.scrollIntoViewIfNeeded({ timeout: 5000 });
                await item.click({ timeout: 5000 });
                await settleNav(gp, n0.url);
                await gp.waitForTimeout(150);
                const s = await snap(gp);
                const p = problemsOf(s, gp.__errors.slice());
                if (a.query) {
                    rec(S, s.search ? 'pass' : 'info', 'old URL /emi?loan=<id> keeps its query string', { route: a.path, expected: `/calculator/loan-emi?loan=${lib.IDS.loan}`, actual: s.url, source: lib.APP_TSX, note: 'the <Navigate> aliases drop the query string; no screen links to an old URL with ?loan=, so nothing a user can reach depends on it' });
                    await goBack(gp);
                    continue;
                }
                check(S, `old URL ${a.path} opens ${a.alias} inside the app`, s.path === a.alias.split('?')[0] && !p.length, { route: a.path, expected: a.alias, actual: `${s.url}${p.length ? ' — ' + p.join('; ') : ''}`, source: `${lib.APP_TSX}:${a.line}`, cause: 'old URL does not reach its screen', effect: 'an old link or an old "recently used" entry opens the wrong screen' });
                await goBack(gp);
                const b = await snap(gp);
                check(S, `old URL ${a.path}: Back returns in one step`, b.url === n0.url && b.idx === n0.idx, { route: a.path, element: 'Back', expected: `${n0.url} [history ${n0.idx}]`, actual: `${b.url} [history ${b.idx}]`, source: `${lib.APP_TSX}:${a.line}`, cause: 'Back from an old URL bounces', effect: 'Back returns to the old URL, which forwards again: the user cannot leave with Back' });
            } catch (err) {
                rec(S, 'fail', `old URL ${a.path}: could not be driven`, { route: a.path, actual: short(err.message, 160), cause: 'the audit could not drive the screen (not an app result)' });
            }
        }
        await gctx.context.close();
    });
}

// ── 3. Home search ──────────────────────────────────────────────────────────
async function sectionSearch(S, browser) {
    const ctx = await makeContext(browser, { seeded: false });
    const page = await ctx.newPage();
    const placeholder = T('home.searchTools');
    const input = () => page.getByPlaceholder(placeholder).first();
    const results = () => page.evaluate(() => {
        const inp = document.querySelector('input[type="text"]');
        const box = inp ? inp.closest('.relative') : null;
        return box ? Array.from(box.querySelectorAll('button h3')).map((h) => h.innerText.trim()) : [];
    });
    const type = async (q) => {
        let s = await snap(page);
        if (s.url !== '/') { await load(page, '/', 250); s = await snap(page); }
        await input().click();
        await input().fill(q);
        await page.waitForTimeout(260);
        return s;
    };
    const openResult = async (title, home) => {
        const btn = page.locator('div.relative.z-50 button').filter({ has: page.locator(`h3:text-is(${JSON.stringify(title)})`) }).first();
        await btn.click({ timeout: 4000 });
        await settleNav(page, home.url);
        return snap(page);
    };
    const backByArrow = async (from, home, who, route) => {
        const has = await page.evaluate(() => window.__qa.markBack());
        if (has) await clickMarked(page); else await page.evaluate(() => history.back());
        await settleNav(page, from.url);
        const b = await snap(page);
        const value = await input().inputValue().catch(() => '?');
        check(S, `${who}: ${has ? 'back arrow' : 'Back'} returns to Home with the search closed`, b.url === home.url && b.idx === home.idx && value === '', { route, element: has ? 'back arrow' : 'Back', expected: `${home.url} [history ${home.idx}], empty search box`, actual: `${b.url} [history ${b.idx}], search box "${value}"`, source: hintBackArrow(route), cause: 'Back after opening from search does not return to Home', effect: 'the user does not get back to Home in one step' });
    };

    await load(page, '/', 300);
    for (const tool of tools.filter((t) => matches(t.name, t.path))) {
        const who = `search "${tool.name}"`;
        try {
            resetPage(page);
            const home = await type(tool.name);
            const list = await results();
            const present = list.includes(tool.name);
            check(S, `${who} lists the tool`, present, { route: tool.path, element: tool.name, expected: tool.name, actual: list.slice(0, 6).join(' | ') || 'no results', source: 'src/pages/Home.tsx:114', cause: 'a tool is not found by its own name', effect: 'the user types the tool\'s name and does not see it' });
            if (!present) continue;
            check(S, `${who}: the first result is the tool`, list[0] === tool.name, { route: tool.path, element: tool.name, expected: `1. ${tool.name}`, actual: list.slice(0, 4).map((t, i) => `${i + 1}. ${t}`).join('  '), source: 'src/pages/Home.tsx:127', cause: 'search order: the tool typed by its exact name is not first', effect: `typing "${tool.name}" shows other tools above it` });
            const s = await openResult(tool.name, home);
            const p = problemsOf(s, page.__errors.slice());
            const opened = check(S, `${who} opens ${tool.path}`, s.url === tool.path && !p.length, { route: tool.path, element: tool.name, expected: tool.path, actual: `${s.url}${p.length ? ' — ' + p.join('; ') : ''}`, source: 'src/pages/Home.tsx:295', cause: s.path === '/' ? 'search result opens Home' : 'search result opens another screen', effect: 'the result does not open the tool' });
            if (opened) await backByArrow(s, home, who, tool.path);
        } catch (err) {
            rec(S, 'fail', `${who}: could not be driven`, { route: tool.path, actual: short(err.message, 160), cause: 'the audit could not drive the search (not an app result)' });
            await load(page, '/', 250);
        }
    }
    const myLoans = toolByName.get(T('myLoans.title'));
    for (const q of ['loan tracker', 'my loan', 'outstanding', 'balance'].filter((x) => matches(x, 'my-loans'))) {
        const home = await type(q);
        const list = await results();
        check(S, `search "${q}": the first result is My Loans`, list[0] === myLoans.name, { route: '/my-loans', element: q, expected: `1. ${myLoans.name}`, actual: list.slice(0, 4).map((t, i) => `${i + 1}. ${t}`).join('  ') || 'no results', source: 'src/pages/Home.tsx:127, src/data/calculatorList.ts:94', cause: 'My Loans keyword does not put My Loans first' });
        if (!list.includes(myLoans.name)) continue;
        const s = await openResult(myLoans.name, home);
        check(S, `search "${q}" opens /my-loans`, s.url === '/my-loans' && !problemsOf(s).length, { route: '/my-loans', element: q, expected: '/my-loans', actual: s.url });
        await backByArrow(s, home, `search "${q}"`, '/my-loans');
    }
    const sample = [data.schemes[0], data.schemes[Math.floor(data.schemes.length / 2)], data.schemes[data.schemes.length - 1]];
    for (const sch of sample.filter((x) => matches(x.name, x.id, 'scheme'))) {
        const home = await type(sch.name);
        const list = await results();
        const present = check(S, `search "${sch.name}" lists the scheme`, list.includes(sch.name), { route: `/scheme/${sch.id}`, element: sch.name, expected: sch.name, actual: list.slice(0, 5).join(' | ') || 'no results', source: 'src/pages/Home.tsx:140' });
        if (!present) continue;
        const s = await openResult(sch.name, home);
        check(S, `search "${sch.name}" opens /scheme/${sch.id}`, s.url === `/scheme/${sch.id}` && !problemsOf(s).length, { route: `/scheme/${sch.id}`, element: sch.name, expected: `/scheme/${sch.id}`, actual: s.url });
        await backByArrow(s, home, `search "${sch.name}"`, `/scheme/${sch.id}`);
    }
    if (matches('nonsense', 'empty')) {
        await type('zzqxv nothing');
        const list = await results();
        const s = await snap(page);
        check(S, 'search for nonsense shows the empty state', list.length === 0 && s.text.includes(T('home.noResults')) && s.url === '/', { route: '/', element: 'zzqxv nothing', expected: `"${T('home.noResults')}", no results`, actual: `${list.length} results; text ${s.text.includes(T('home.noResults')) ? 'shows' : 'does not show'} the message`, source: 'src/pages/Home.tsx:358' });
        // The X in the search box closes the search and leaves the address alone.
        await page.locator('div.relative.z-50 button:has(svg.lucide-x)').first().click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(350);
        const after = await snap(page);
        check(S, 'the X in the search box closes the search on Home', after.url === '/' && after.overlays.length === 0, { route: '/', element: 'search X', expected: '/ with no layer above it', actual: `${after.url}, layers: ${after.overlays.length}` });
    }
    await ctx.context.close();
}

// ── 4. In-app back arrow on every screen ────────────────────────────────────
async function sectionArrow(S, browser) {
    const targets = [];
    for (const r of table.real) {
        if (['/', '/app', '/notifications'].includes(r.path)) continue;
        if (!r.path.includes(':')) { targets.push(r.path); continue; }
        const real = lib.paramAddresses(r.path, data) || [];
        if (r.path === '/scheme/:id') { const merged = data.schemes.find((s) => s.mergedInto); targets.push(real[0], ...(merged ? [`/scheme/${merged.id}`] : [])); } else targets.push(...real);
    }
    targets.push(`/calculator/home-loan?loan=${lib.IDS.loan}`, `/two-wheeler-loan?loan=${lib.IDS.twLoan}`, `/my-loans?loan=${lib.IDS.loan}`);
    const list = targets.filter((t) => matches(t));
    const noArrow = [];
    const batches = [];
    for (let i = 0; i < list.length; i += 26) batches.push(list.slice(i, i + 26));

    await pool(batches, 3, async (batch) => {
        const ctx = await makeContext(browser, { seeded: true, notifications: batch });
        const page = await ctx.newPage();
        let sane = false;
        for (const addr of batch) {
            try {
                let n0 = await snap(page);
                if (n0.url !== '/notifications' || n0.idx !== 1) { await openNotifications(page); n0 = await snap(page); }
                resetPage(page);
                const item = page.locator(`h4:text-is(${JSON.stringify(notifTitle(addr))})`).first();
                await item.scrollIntoViewIfNeeded({ timeout: 5000 });
                await item.click({ timeout: 5000 });
                await settleNav(page, n0.url);
                const s1 = await snap(page);
                const p1 = problemsOf(s1, page.__errors.slice());
                const opened = check(S, `a notification opens ${addr}`, s1.url === addr && !p1.length, { route: addr, element: 'notification tap (in the app\'s notification list)', expected: addr, actual: `${s1.url}${p1.length ? ' — ' + p1.join('; ') : ''}`, source: fileOfRoute(addr) || '', cause: s1.path === '/' ? 'opened from a notification, the screen bounces to Home' : 'opened from a notification, the screen is wrong or broken' });
                if (!opened) continue;
                const arrowKind = await page.evaluate(() => window.__qa.markBack());
                if (!arrowKind) {
                    noArrow.push(addr);
                    rec(S, 'info', `${addr} has no back arrow`, { route: addr, source: fileOfRoute(addr) || '' });
                    await goBack(page);
                    continue;
                }
                if (arrowKind !== 'button') rec(S, 'warn', `${addr}: the back arrow is a bare icon, not a button (${arrowKind.replace('icon ', '')} px)`, { route: addr, element: 'back arrow', expected: 'a button around the arrow, like the other screens (about 36 px or more)', actual: `an <svg> with its own onClick, ${arrowKind.replace('icon ', '')} px`, source: hintBackArrow(addr), cause: 'back arrow is a bare icon', effect: 'the arrow is a small tap target and is not announced as a button' });
                await clickMarked(page);
                await settleNav(page, s1.url);
                const s2 = await snap(page);
                const ok = s2.url === n0.url && s2.idx === n0.idx;
                let actual = `${s2.url} [history ${s2.idx}]`;
                let cause = '';
                let effect = '';
                if (!ok) {
                    if (s2.url === s1.url) { cause = 'back arrow does nothing on the first tap'; effect = 'the arrow does not leave the screen'; } else if (s2.idx !== null && s1.idx !== null && s2.idx > s1.idx) {
                        await goBack(page);
                        const s3 = await snap(page);
                        cause = 'back arrow opens a screen (navigate to a path) instead of going back';
                        effect = s3.url === s1.url ? `the arrow shows ${s2.path}, not the screen the user came from; the phone's Back then returns to the screen just left (loop)` : `the arrow shows ${s2.path}, not the screen the user came from`;
                        actual += `; then Back → ${s3.url}`;
                    } else { cause = 'back arrow goes to a different screen'; effect = `the arrow shows ${s2.path}, not the screen the user came from`; }
                } else if (!sane) {
                    // Proof once per batch that "same history position" means no second copy: one more Back is Home.
                    sane = true;
                    await goBack(page);
                    const s3 = await snap(page);
                    check(S, `${addr}: after the arrow, one more Back is Home, not the screen just left`, s3.url === '/', { route: addr, expected: '/', actual: s3.url });
                }
                check(S, `${addr} back arrow returns to the previous screen`, ok, { route: addr, element: 'back arrow', expected: `${n0.url} [history ${n0.idx}]`, actual, source: hintBackArrow(addr), cause, effect });
            } catch (err) {
                rec(S, 'fail', `${addr}: back arrow could not be driven`, { route: addr, actual: short(err.message, 160), cause: 'the audit could not drive the screen (not an app result)' });
            }
        }
        await ctx.context.close();
    });

    if (matches('/notifications')) {
        const ctx = await makeContext(browser, { seeded: true });
        const page = await ctx.newPage();
        await load(page, '/', 250);
        const home = await snap(page);
        await page.locator('button:has(svg.lucide-bell)').first().click();
        await settleNav(page, '/');
        const s1 = await snap(page);
        check(S, 'the bell on Home opens /notifications', s1.url === '/notifications' && !problemsOf(s1).length, { route: '/notifications', element: 'bell', expected: '/notifications', actual: s1.url, source: 'src/pages/Home.tsx:243' });
        if (await page.evaluate(() => window.__qa.markBack())) {
            await clickMarked(page);
            await settleNav(page, s1.url);
            const s2 = await snap(page);
            check(S, '/notifications back arrow returns to the previous screen', s2.url === home.url && s2.idx === home.idx, { route: '/notifications', element: 'back arrow', expected: `${home.url} [history ${home.idx}]`, actual: `${s2.url} [history ${s2.idx}]`, source: hintBackArrow('/notifications') });
        }
        await ctx.context.close();
    }
    // The JavaScript half of a system-tray tap: NotificationScheduler stores the route in
    // "fincalix_pending_nav" and fires "fincalix:notification-nav"; src/App.tsx:231 navigates.
    // (The tray itself is Android only.)
    if (matches('tray', 'pending', 'system')) {
        const ctx = await makeContext(browser, { seeded: true });
        const page = await ctx.newPage();
        const targets = ['/expenses', `/my-loans?loan=${lib.IDS.loan}`, `/scheme/${data.schemes[0].id}`, '/calculator/loan-emi'];
        await load(page, '/', 250);
        await page.locator(`button:has(h3:text-is(${JSON.stringify(T('myLoans.title'))}))`).first().click();
        await settleNav(page, '/');
        for (const t of targets) {
            const s0 = await snap(page);
            resetPage(page);
            await page.evaluate((r) => { localStorage.setItem('fincalix_pending_nav', r); window.dispatchEvent(new Event('fincalix:notification-nav')); }, t);
            await settleNav(page, s0.url);
            const s1 = await snap(page);
            const p = problemsOf(s1, page.__errors.slice());
            check(S, `a system notification tapped while the app is open goes to ${t}`, s1.url === t && !p.length, { route: t, element: 'system notification (pending route + event)', expected: t, actual: `${s1.url}${p.length ? ' — ' + p.join('; ') : ''}`, source: 'src/App.tsx:231, src/services/NotificationScheduler.ts:761' });
            await goBack(page);
            const s2 = await snap(page);
            check(S, `after that notification (${t}), Back returns to the screen the user was on`, s2.url === s0.url && s2.idx === s0.idx, { route: t, element: 'Back', expected: `${s0.url} [history ${s0.idx}]`, actual: `${s2.url} [history ${s2.idx}]`, source: 'src/App.tsx:236' });
        }
        for (const t of targets.slice(0, 2)) {
            await page.evaluate((r) => localStorage.setItem('fincalix_pending_nav', r), t);
            const p2 = await ctx.newPage();
            await load(p2, '/', 500);
            const s = await snap(p2);
            const p = problemsOf(s, p2.__errors.slice());
            check(S, `a system notification that starts the app opens ${t}`, s.url === t && !p.length, { route: t, element: 'system notification (pending route at start-up)', expected: t, actual: `${s.url}${p.length ? ' — ' + p.join('; ') : ''}`, source: 'src/App.tsx:239' });
            await goBack(p2);
            const b = await snap(p2);
            check(S, `after a notification started the app (${t}), Back shows Home`, b.url === '/', { route: t, element: 'Back', expected: '/', actual: b.url, source: 'src/App.tsx:236' });
            await p2.close();
        }
        await ctx.context.close();
    }
    if (noArrow.length) console.log(`  screens without a back arrow: ${noArrow.join(', ')} (and Home: / and /app)`);
    rec(S, 'info', 'screens without a back arrow', { note: ['/', '/app', ...noArrow].join(', ') });
}

// ── 5. Bottom navigation ────────────────────────────────────────────────────
async function sectionNav(S, browser) {
    const tabs = [['home', '/'], ['calculate', '/calculators'], ['schemes', '/schemes'], ['expenses', '/expenses'], ['profile', '/profile']];
    const origins = ['/', '/calculator/sip', `/scheme/${data.schemes[0].id}`, '/expenses', '/settings', '/my-loans', '/calculators'].filter((o) => matches(o));
    const ctx = await makeContext(browser, { seeded: true });
    const page = await ctx.newPage();
    for (const origin of origins) {
        for (const [key, to] of tabs) {
            const label = T(`nav.${key}`);
            let s0 = await snap(page);
            if (s0.url !== origin) { await load(page, origin, 250); s0 = await snap(page); }
            resetPage(page);
            const tab = page.locator(`[data-bottom-nav] a[href="${to}"]`).first();
            if (!(await tab.count())) { rec(S, 'fail', `${origin}: bottom tab ${label} is missing`, { route: origin, element: label, expected: 'five tabs', actual: 'tab not found', source: 'src/components/Layout.tsx:28' }); continue; }
            await tab.click({ timeout: 4000 });
            await settleNav(page, s0.url, to === origin ? 500 : 2500);
            const s1 = await snap(page);
            const p = problemsOf(s1, page.__errors.slice());
            check(S, `${origin}: tab ${label} opens ${to}`, s1.url === to && !p.length, { route: origin, element: `bottom tab ${label}`, expected: to, actual: `${s1.url}${p.length ? ' — ' + p.join('; ') : ''}`, source: 'src/components/Layout.tsx:28', cause: 'bottom tab opens the wrong screen' });
            if (to === origin) continue;
            await goBack(page);
            const s2 = await snap(page);
            check(S, `${origin}: Back after tab ${label} returns to ${origin}`, s2.url === origin && s2.idx === s0.idx, { route: origin, element: `bottom tab ${label}`, expected: `${origin} [history ${s0.idx}]`, actual: `${s2.url} [history ${s2.idx}]`, source: 'src/components/Layout.tsx:73', cause: 'Back after a bottom tab does not return to the screen before', note: to === '/' ? 'on Android, Back on Home shows the exit toast instead (src/App.tsx:423)' : undefined });
        }
    }
    await ctx.context.close();
}

// ── 6. Click crawl ──────────────────────────────────────────────────────────
const DENY_TEXT = /\b(delete|remove|clear|reset|erase|import|export|restore|backup|share|download|pdf|excel|csv|print|sign out|log ?out|copy previous|save budget|uninstall)\b/i;
const DENY_ICON = /^(trash|trash2|share|share2|download|upload|file-down|printer|log-out|file-spreadsheet)$/;
/** Controls that delete, export or share data are listed but not clicked. A card that only contains such a button is clicked (in its corner). */
function isDenied(d) { return DENY_TEXT.test(`${d.label} ${d.hint || ''}`) || (!d.nested && (d.icons || []).some((i) => DENY_ICON.test(i))); }
const newLayers = (after, before) => { const pool2 = before.slice(); return after.filter((o) => { const i = pool2.indexOf(o); if (i >= 0) { pool2.splice(i, 1); return false; } return true; }); };

/**
 * Click every listed element of one screen. A click that changes the address must open a real
 * screen, and Back must return to this screen at the same history position. Sheets and dialogs are
 * recorded and must close; outside links must leave the app's address alone.
 */
async function crawlScreen(S, browser, scr) {
    const direct = scr.route === '/' || scr.route === '/notifications';
    const ctx = await makeContext(browser, { seeded: true, ...(scr.storage || {}), notifications: [...(direct ? [] : [scr.route]), ...((scr.storage && scr.storage.notifications) || [])] });
    const page = await ctx.newPage();
    const stats = { screen: scr.name, route: scr.route, elements: 0, clicked: 0, navigated: 0, sheets: 0, outside: 0, inPlace: 0, noChange: 0, skipped: 0, stateLost: 0, scrollLost: 0 };
    const lost = [];
    const open = async () => {
        if (scr.route === '/') await load(page, '/', 350);
        else if (scr.route === '/notifications') await openNotifications(page);
        else await openVia(page, scr.route);
        if (scr.prepare) await scr.prepare(page);
        await page.waitForTimeout(120);
    };
    try {
        await open();
        const origin = await snap(page);
        // A screen may keep its open tab or category in the address (/expenses?tab=daily): still the same screen.
        if (origin.url !== scr.route && !(origin.path === scr.route && !scr.route.includes('?'))) {
            rec(S, 'fail', `${scr.name}: the screen could not be opened`, { route: scr.route, expected: scr.route, actual: origin.url, cause: 'the audit could not open the screen' });
            return;
        }
        let list = await page.evaluate(() => window.__qa.list());
        if (scr.again) {
            list = list.filter((d) => d.key === scr.again.key && d.nth === scr.again.nth);
            stats.again = true;
            if (!list.length) rec(S, 'warn', `${scr.name} › ${short(scr.again.key.split('|')[1], 46)}: not on the screen in a fresh profile either`, { route: scr.route, screen: scr.name, kind: 'missing', cause: 'an element listed at first is not found again' });
        } else {
            if (scr.filter) list = list.filter(scr.filter);
            list = list.slice(0, scr.max || 140);
            stats.elements = list.length;   // an element run again was already counted the first time
        }
        let dirty = false;
        let remounted = false;
        let sheetBackTests = 0;
        for (const d of list) {
            const what = `${scr.name} › ${short(d.label, 46)}${d.nth ? ` #${d.nth + 1}` : ''}`;
            const base = { route: scr.route, screen: scr.name, element: d.label };
            if (isDenied(d)) { stats.skipped++; rec(S, 'info', `${what}: left to the actions section (deletes, exports or shares data)`, { ...base, kind: 'skipped' }); continue; }
            try {
                let cur = await snap(page);
                if (dirty || cur.lost || cur.url !== origin.url || newLayers(cur.overlays, origin.overlays).length) { await open(); dirty = false; remounted = false; } else if (remounted && scr.prepare) { await scr.prepare(page); remounted = false; }
                let m = await page.evaluate(([k, n, i]) => window.__qa.mark(k, n, i), [d.key, d.nth, d.index]);
                if (!m && scr.prepare) { await scr.prepare(page); m = await page.evaluate(([k, n, i]) => window.__qa.mark(k, n, i), [d.key, d.nth, d.index]); }
                if (!m) { await open(); m = await page.evaluate(([k, n, i]) => window.__qa.mark(k, n, i), [d.key, d.nth, d.index]); }
                if (!m || (!m.exact && isDenied({ label: m.label, icons: [] }))) {
                    // Earlier taps on this screen changed it (a city removed, a "recently used" row filled): the element is
                    // run again on its own, in a fresh profile, once the screen's other elements are done.
                    if (scr.again) rec(S, 'warn', `${what}: not on the screen in a fresh profile either`, { ...base, kind: 'missing', cause: 'an element listed at first is not found again' });
                    else { missed.push({ scr, d }); rec(S, 'info', `${what}: gone after earlier taps on this screen; run again alone in a fresh profile`, { ...base, kind: 'missing' }); }
                    continue;
                }
                const before = await snap(page);
                const store0 = await storeOf(page);
                resetPage(page);
                await page.evaluate(() => window.__qa.takeOpened());
                const how = await clickMarked(page, { corner: m.nested && m.tag !== 'button' && m.tag !== 'a' });
                await page.waitForTimeout(260);
                await ready(page, 120);
                const after = await snap(page);
                const opened = after.lost ? [] : await page.evaluate(() => window.__qa.takeOpened()).catch(() => []);
                // A plain target=_blank link opens its new tab a moment later.
                if (d.external && !opened.length && !page.__popups.length && !after.lost && after.url === before.url) await page.waitForTimeout(700);
                const errs = page.__errors.slice();
                const away = page.__away.slice();
                const popups = page.__popups.slice();
                stats.clicked++;
                const R = { ...base, how };

                if (away.length || after.lost) {
                    rec(S, 'fail', `${what}: takes the app's own window to an outside page`, { ...R, kind: 'away', expected: 'the page opens in the in-app browser; the app stays', actual: away[0] || 'the app window was replaced', cause: 'outside link replaces the app', effect: 'the app is replaced by a web page; Back is the only way to return', source: fileOfRoute(scr.route) || '' });
                    dirty = true;
                    continue;
                }
                const reloaded = after.docs !== before.docs && after.docs > 0 && before.docs > 0;
                if (!reloaded && after.url !== before.url && after.idx !== null && before.idx !== null && after.idx < before.idx) {
                    // The element went back in history (a back arrow, a "Done" that returns).
                    stats.navigated++;
                    const prev = direct ? null : '/notifications';
                    const ok = after.idx === before.idx - 1 && (!prev || after.url === prev) && !problemsOf(after, errs).length;
                    check(S, `${what} goes back to the previous screen`, ok, { ...R, kind: 'goes-back', expected: `${prev || 'the previous screen'} [history ${before.idx - 1}]`, actual: `${after.url} [history ${after.idx}]`, source: hintBackArrow(scr.route), cause: 'a back control does not return to the previous screen' });
                    dirty = true;
                    continue;
                }
                if (!reloaded && after.url !== before.url && after.path === before.path) {
                    // A tab, filter or category that writes its choice into the address (?tab=, ?cat=): the same
                    // screen. It must render and must not add a history entry, or Back would step through tabs.
                    stats.inPlace++;
                    const p = problemsOf(after, errs);
                    const sameEntry = after.idx === null || before.idx === null || after.idx === before.idx;
                    check(S, `${what} keeps its choice in the address (${after.url}) on the same screen`, !p.length && sameEntry, { ...R, kind: 'in-place', expected: `${before.path} with the choice in the address, history position ${before.idx}`, actual: `${after.url} [history ${after.idx}]${p.length ? ' — ' + p.join('; ') : ''}`, source: fileOfRoute(scr.route) || '', cause: p[0] ? p[0].split(':')[0] : 'a tab or filter adds a history entry', effect: 'Back steps through the tabs instead of leaving the screen' });
                    dirty = true;
                    continue;
                }
                if (after.url !== before.url || reloaded) {
                    stats.navigated++;
                    const expected = (scr.expectFor && scr.expectFor(d)) || (scr.expect === false) ? ((scr.expectFor && scr.expectFor(d)) || null) : (toolByName.get(d.title) || {}).path || (schemeByName.has(d.title) ? `/scheme/${schemeByName.get(d.title).id}` : null);
                    const p = problemsOf(after, errs);
                    if (after.path === '/' && before.path !== '/' && !(scr.homeOk && scr.homeOk(d))) p.unshift('landed on Home');
                    if (expected && after.path !== expected) p.unshift(`not the expected screen ${expected}`);
                    if (!realPaths.has(after.path) && !lib.findRoute(table, after.path)) p.unshift('not a route');
                    check(S, `${what} opens ${after.url}`, !p.length, { ...R, kind: 'navigation', expected: expected || 'a real screen that renders', actual: `${after.url}${p.length ? ' — ' + p.join('; ') : ''}`, source: hintNavigate(after.path, scr.route), cause: p[0] ? p[0].split(':')[0] : '', effect: 'the tap does not open the right screen' });
                    if (reloaded) rec(S, 'fail', `${what}: reloads the whole app to open ${after.url}`, { ...R, kind: 'reload', expected: 'an in-app navigation (navigate / <Link>)', actual: 'a plain <a href> link: the app restarts on the new address', source: grepSrc(new RegExp(`href=["']${esc(after.path)}["']`)).join(', '), cause: 'plain <a href> to an app screen', effect: 'the screen flashes and reloads; unsaved inputs on earlier screens are lost' });
                    await goBack(page);
                    const b = await snap(page);
                    remounted = true;
                    const pushed = after.idx !== null && before.idx !== null ? after.idx - before.idx : 1;
                    if (reloaded) { dirty = true; check(S, `${what} Back returns to ${before.url}`, b.url === before.url, { ...R, kind: 'back', expected: before.url, actual: b.url }); continue; }
                    if (pushed <= 0) {
                        rec(S, 'warn', `${what}: replaces this screen in history`, { ...R, kind: 'replace', expected: `Back returns to ${before.url}`, actual: `Back goes to ${b.url}`, source: hintNavigate(after.path, scr.route), cause: 'navigation with replace', effect: 'Back skips the screen the tap was made on' });
                        dirty = true;
                        continue;
                    }
                    const pb = problemsOf(b, page.__errors.slice(errs.length));
                    const backOk = b.url === before.url && b.idx === before.idx && !pb.length;
                    if (!backOk && b.path === before.path && b.idx === before.idx && !pb.length) {
                        rec(S, 'info', `${what}: Back returns to the same screen with a new address`, { ...R, kind: 'back', expected: before.url, actual: b.url, note: 'the screen marked its address before leaving (a saved loan)' });
                        dirty = true;
                        continue;
                    }
                    check(S, `${what} Back returns to ${before.url}`, backOk, { ...R, kind: 'back', expected: `${before.url} [history ${before.idx}]`, actual: `${b.url} [history ${b.idx}]${pb.length ? ' — ' + pb.join('; ') : ''}`, source: hintNavigate(after.path, scr.route), cause: b.idx !== before.idx ? 'Back does not return in one step (history grew or shrank)' : 'Back lands on another screen', effect: 'Back does not return to the screen the tap was made on' });
                    if (!backOk) { dirty = true; continue; }
                    if (before.scroll > 250 && b.scroll < 20) {
                        // The browser restores the scroll position a moment after the screen is back: look again.
                        await page.waitForTimeout(1600);
                        if ((await snap(page)).scroll < 20) stats.scrollLost++;
                    }
                    if (b.heading !== before.heading || b.text.slice(0, 220) !== before.text.slice(0, 220)) {
                        // A tab that loads its own chunk shows "Loading…" for a moment: look again before calling it a reset.
                        await page.waitForTimeout(1500);
                        const b2 = await snap(page);
                        if (b2.heading !== before.heading || b2.text.slice(0, 220) !== before.text.slice(0, 220)) { stats.stateLost++; lost.push(short(d.label, 30)); }
                    }
                    continue;
                }
                if (opened.length || popups.length) {
                    stats.outside++;
                    const url = opened[0] || popups[0];
                    const ok = /^(https:\/\/|market:\/\/|mailto:|tel:)/.test(url);
                    // A plain new-tab link (no link opener) is a failure of the "links" section; here it is only noted.
                    if (ok && popups.length && !opened.length) { rec(S, 'info', `${what}: opens ${short(url, 60)} as a plain new-tab link`, { ...R, kind: 'outside', note: 'not through the app\'s link opener: see the links section' }); continue; }
                    check(S, `${what} opens ${short(url, 60)} outside and the screen stays`, ok, { ...R, kind: 'outside', expected: 'an https:// page through the app\'s link opener', actual: `${url} ${opened.length ? '(link opener / window.open)' : '(plain target=_blank link)'}`, source: fileOfRoute(scr.route) || '', cause: /^http:/.test(url) ? 'outside link is not https' : 'outside link opened without the app\'s link opener' });
                    continue;
                }
                if (after.error || errs.length) {
                    rec(S, 'fail', `${what}: breaks the screen`, { ...R, kind: 'error', expected: 'no error', actual: problemsOf(after, errs).join('; '), source: fileOfRoute(scr.route) || '', cause: 'a tap causes an error', effect: 'the user sees the error screen or the control does nothing' });
                    dirty = true;
                    continue;
                }
                if (newLayers(after.overlays, before.overlays).length) {
                    stats.sheets++;
                    let note = '';
                    if (sheetBackTests < 1) {
                        sheetBackTests++;
                        await goBack(page, 900);
                        const mb = await snap(page);
                        if (mb.url !== before.url) {
                            rec(S, 'warn', `${what}: Back with its sheet open leaves the screen`, { ...R, kind: 'sheet-back', expected: 'Back closes the sheet and stays on the screen', actual: `Back goes to ${mb.url}`, source: 'src/utils/backStack.ts (on Android the hardware Back closes an open sheet first through useBackClose; sheets are not in the browser history, so the browser\'s own Back still leaves)', cause: 'browser Back does not close an open sheet or dialog', effect: 'none on Android when the sheet uses useBackClose: scripts/emulator/emu-ui-native.mjs (E2) checks it on the emulator' });
                            rec(S, 'info', `${what}: opens a sheet`, { ...R, kind: 'sheet', note: 'Back leaves the screen; the close control is checked on other sheets' });
                            dirty = true;
                            continue;
                        }
                        note = newLayers(mb.overlays, before.overlays).length ? 'Back does nothing; ' : 'Back closes it; ';
                        if (!newLayers(mb.overlays, before.overlays).length) { rec(S, 'info', `${what}: opens a sheet`, { ...R, kind: 'sheet', note: 'closes with Back, address unchanged' }); continue; }
                    }
                    let closed = false;
                    const closer = await page.evaluate(() => window.__qa.markCloser());
                    if (closer) {
                        await clickMarked(page, { corner: closer === 'backdrop' });
                        await page.waitForTimeout(450);
                        const c = await snap(page);
                        closed = c.url === before.url && !newLayers(c.overlays, before.overlays).length;
                    }
                    if (!closed) {
                        await page.keyboard.press('Escape');
                        await page.waitForTimeout(350);
                        const c = await snap(page);
                        closed = c.url === before.url && !newLayers(c.overlays, before.overlays).length;
                    }
                    if (closed) rec(S, 'info', `${what}: opens a sheet`, { ...R, kind: 'sheet', note: `${note}closes with its ${closer === 'backdrop' ? 'backdrop' : 'close button'}, address unchanged` });
                    else { rec(S, 'fail', `${what}: opens a sheet that does not close`, { ...R, kind: 'sheet', expected: 'a close button or backdrop that closes it', actual: 'still open after the close button, the backdrop and Escape', source: fileOfRoute(scr.route) || '', cause: 'sheet without a working close control', effect: 'the user is stuck under a sheet' }); dirty = true; }
                    continue;
                }
                if (after.hash !== before.hash || after.dark !== before.dark) { stats.inPlace++; rec(S, 'info', `${what}: changes the screen in place`, { ...R, kind: 'in-place' }); continue; }
                if (after.look !== before.look) { stats.inPlace++; rec(S, 'info', `${what}: changes the screen in place`, { ...R, kind: 'in-place', note: 'the look changes (a chosen option, a colour, an icon), not the words' }); continue; }
                const stored = storeDiff(store0, await storeOf(page));
                if (stored.length) { stats.inPlace++; rec(S, 'info', `${what}: saves without changing the screen`, { ...R, kind: 'stored', note: `stored: ${stored.join(', ')}` }); continue; }
                stats.noChange++;
                rec(S, 'info', `${what}: no visible change`, { ...R, kind: 'no-change' });
            } catch (err) {
                rec(S, 'warn', `${what}: could not be driven`, { ...base, actual: short(err.message, 140), cause: 'the audit could not drive an element (not an app result)' });
                dirty = true;
            }
        }
        // A note where the crawl had chosen a tab or a filter before tapping; elsewhere the text can differ for
        // harmless reasons (a counter went up), so it is only recorded.
        if (stats.stateLost) rec(S, scr.prepare ? 'warn' : 'info', `${scr.name}: after Back the screen is not as the user left it (${stats.stateLost} of ${stats.navigated} taps)`, { route: scr.route, screen: scr.name, expected: 'the same tab, filter and list position as before the tap', actual: `reset after: ${[...new Set(lost)].slice(0, 5).join(', ')}`, source: fileOfRoute(scr.route) || '', cause: 'screen state (tab, filter) is not kept when the user comes back', effect: 'after Back the user is on the first tab / unfiltered list again and has to find their place' });
        // Recorded only: in Chrome the position comes back within a second or two (hand-checked on Home, Schemes and
        // Notifications); the Android WebView is the place to judge it.
        if (stats.scrollLost) rec(S, 'info', `${scr.name}: 1.6 s after Back the list was still at the top (${stats.scrollLost} taps made further down)`, { route: scr.route, screen: scr.name, note: 'src/hooks/useScrollToTop.ts:6 scrolls to the top on every address change, also on Back; the browser then restores the position. To be judged on the Android emulator.' });
    } catch (err) {
        rec(S, 'fail', `${scr.name}: the crawl stopped`, { route: scr.route, actual: short(err.message, 200), cause: 'the audit itself stopped (not an app result)' });
    } finally {
        crawlStats.push(stats);
        await ctx.context.close().catch(() => {});
    }
}

const byText = (page, sel, text) => page.locator(sel).filter({ hasText: text }).first();
function hubScreens() {
    const cats = [...new Set(data.allCalcs.map((c) => c.category))];
    const first = data.schemes[0];
    const last = data.schemes[data.schemes.length - 1];
    const merged = data.schemes.find((s) => s.mergedInto);
    const step = Math.max(1, Math.floor(data.schemes.length / 9));
    const sampleNames = [...new Set([first, last, ...(merged ? [merged] : []), ...data.schemes.filter((_, i) => i % step === 0)].map((s) => s.name))].slice(0, 11);
    const expTab = (key) => async (page) => { await page.locator(`button:has(span:text-is(${JSON.stringify(T(`expenses.${key}`))}))`).first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(350); };
    // Subscriptions and Cards are tabs without a tab button: they open from their summary card on the Budget tab.
    const hidden = (key) => async (page) => {
        const b = page.locator(`button[aria-label=${JSON.stringify(T(`expenses.${key}`))}]`).first();
        await b.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {});   // already on the hidden tab: the card is not there
        if (await b.count()) { await b.click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(450); }
    };
    const realistic = ['/expenses', '/', '/calculator/loan-emi', '/goal-planner', `/scheme/${first.id}`, `/my-loans?loan=${lib.IDS.loan}`, '/calculator/income-tax', '/calculator/mortgage-calculator'];
    return [
        { name: 'Home', route: '/' },
        { name: 'Home (old "recently used" entries)', route: '/', storage: { recent: ['/calculator/step-up-sip', '/calculator/goal-sip', '/calculator/advanced-sip', '/calculator/ppf-advanced'] }, filter: (d) => d.tag === 'button' && !d.hasH3 && /SIP|PPF/i.test(d.label), expect: false },
        { name: 'Calculators list', route: '/calculators' },
        ...cats.map((cat) => ({ name: `Calculators › ${T(`calculators.categories.${cat}`)}`, route: '/calculators', prepare: async (page) => { await page.locator(`button.rounded-full:text-is(${JSON.stringify(T(`calculators.categories.${cat}`))})`).first().click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(300); }, filter: (d) => d.tag === 'button' && d.hasH3 })),
        { name: 'Schemes list', route: '/schemes', filter: (d) => (d.hasH3 ? sampleNames.includes(d.title) : !(d.icons.includes('bookmark') && d.nth > 1)) },
        ...[first, last, ...(merged ? [merged] : []), data.schemes[Math.floor(data.schemes.length / 2)]].map((s) => ({ name: `Scheme ${s.id}`, route: `/scheme/${s.id}`, expect: false, expectFor: (d) => (s.mergedInto && d.attrs.includes('data-merged-into') ? `/scheme/${s.mergedInto}` : null) })),
        { name: 'Profile', route: '/profile' },
        { name: 'Settings', route: '/settings' },
        ...['budget', 'daily', 'weekly', 'monthly', 'yearly', 'reports'].map((k) => ({ name: `Expenses › ${T(`expenses.${k}`)}`, route: '/expenses', prepare: expTab(k), expect: false })),
        { name: 'Expenses › Subscriptions', route: '/expenses', prepare: hidden('subscriptions'), expect: false },
        { name: 'Expenses › Credit cards', route: '/expenses', prepare: hidden('creditCards'), expect: false },
        { name: 'Bank accounts', route: '/expenses/accounts' },
        { name: 'Recurring transactions', route: '/expenses/recurring' },
        { name: 'Add credit card', route: '/expenses/credit-cards/add', max: 40 },
        { name: 'Credit card detail', route: `/expenses/credit-cards/${lib.IDS.card}` },
        { name: 'My Loans', route: '/my-loans', expect: false },
        { name: 'Loan detail', route: `/my-loans/${lib.IDS.loan}` },
        { name: 'Goal detail', route: `/my-loans/${lib.IDS.goal}` },
        { name: 'Notifications', route: '/notifications', storage: { notifications: realistic }, homeOk: () => true, expect: false },
        { name: 'Saved calculations', route: '/profile/saved', expect: false },
        { name: 'History', route: '/profile/history', expect: false },
        { name: 'Bookmarked schemes', route: '/profile/bookmarks', expect: false },
        { name: 'Business tracker', route: '/business-tracker', expect: false },
        { name: 'Business detail', route: `/business-tracker/${lib.IDS.biz}`, expect: false },
        { name: 'CIBIL profile', route: '/cibil-profile', max: 50 },
        { name: 'About', route: '/about' },
        { name: 'Sources & Disclaimer', route: '/sources', max: 40 },
        { name: 'Privacy Policy', route: '/privacy-policy', max: 40 },
        { name: 'Data & Privacy', route: '/data-privacy', max: 40 },
        { name: 'Terms of Service', route: '/terms-of-service', max: 40 },
        { name: 'Data Safety', route: '/data-safety', max: 40 },
    ];
}
const missed = [];
async function runMissed(S, browser) {
    for (const m of missed.splice(0)) await crawlScreen(S, browser, { ...m.scr, filter: null, again: { key: m.d.key, nth: m.d.nth } });
}
async function sectionCrawl(S, browser) {
    const screens = hubScreens().filter((s) => matches(s.name, s.route));
    await pool(screens, 3, (scr) => crawlScreen(S, browser, scr));
    await runMissed(S, browser);
    const sum = (k) => crawlStats.filter((s) => screens.some((x) => x.name === s.screen)).reduce((a, s) => a + s[k], 0);
    console.log(`  ${screens.length} screens, ${sum('elements')} elements: ${sum('clicked')} clicked (${sum('navigated')} open a screen, ${sum('sheets')} open a sheet, ${sum('outside')} open an outside page, ${sum('inPlace')} change the screen in place, ${sum('noChange')} no visible change), ${sum('skipped')} left to the actions section`);
}
async function sectionCalcCrawl(S, browser) {
    const hubs = new Set(hubScreens().map((s) => s.route));
    const routes = table.real.filter((r) => !r.path.includes(':') && !hubs.has(r.path) && !['/app', '/notifications'].includes(r.path)).map((r) => r.path).filter((p) => matches(p));
    const screens = routes.map((route) => ({ name: (tools.find((t) => t.path === route) || {}).name || route, route, max: 90, expect: false }));
    const from = crawlStats.length;
    await pool(screens, 4, (scr) => crawlScreen(S, browser, scr));
    await runMissed(S, browser);
    const mine = crawlStats.slice(from);
    const sum = (k) => mine.reduce((a, s) => a + s[k], 0);
    console.log(`  ${screens.length} screens, ${sum('elements')} elements: ${sum('clicked')} clicked (${sum('navigated')} open a screen, ${sum('sheets')} open a sheet, ${sum('outside')} open an outside page, ${sum('inPlace')} change the screen in place, ${sum('noChange')} no visible change), ${sum('skipped')} left to the actions section`);
}

// ── 8. Actions: the delete, export and share controls the click crawl leaves out ──
const EXPORT_DIR = path.join(OUT, 'exports');
const slugOf = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'x';
function actionKind(d) {
    const t = `${d.label} ${d.hint || ''}`;
    const icons = d.icons || [];
    if (/\bimport\b/i.test(t) || icons.includes('upload')) return 'import';
    if (/\b(pdf|excel|xlsx?|csv|export|download|print|backup)\b/i.test(t) || icons.some((i) => /^(download|file-down|printer|file-spreadsheet)$/.test(i))) return 'export';
    if (/\bshare\b/i.test(t) || icons.some((i) => /^share2?$/.test(i))) return 'share';
    if (/\b(delete|clear|reset|erase|dismiss|remove)\b/i.test(t) || icons.some((i) => /^trash2?$/.test(i))) return 'delete';
    return 'other';   // caught by a word of the list (Unlimited Restore, Save Budget, Copy Previous Month): an ordinary control
}
/** Is the saved file what its name says? Returns { ok, detail }. */
function inspectFile(file) {
    const buf = fs.readFileSync(file);
    const ext = path.extname(file).toLowerCase();
    const kb = `${(buf.length / 1024).toFixed(1)} KB`;
    if (!buf.length) return { ok: false, detail: 'empty file' };
    const head = buf.subarray(0, 8).toString('latin1');
    if (ext === '.pdf') {
        const body = buf.toString('latin1');
        const pages = (body.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
        return { ok: head.startsWith('%PDF-') && body.includes('%%EOF') && pages > 0, detail: `PDF, ${pages} page${pages === 1 ? '' : 's'}, ${kb}`, pages };
    }
    if (ext === '.xlsx' || ext === '.xls') {
        try {
            const wb = XLSX.read(buf, { type: 'buffer' });
            const rows = wb.SheetNames.map((n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, blankrows: false }).length);
            return { ok: wb.SheetNames.length > 0 && rows.some((r) => r > 1), detail: `Excel, ${wb.SheetNames.length} sheet${wb.SheetNames.length === 1 ? '' : 's'} (${wb.SheetNames.map((n, i) => `${n}: ${rows[i]} rows`).join(', ')}), ${kb}`, sheets: wb.SheetNames.length };
        } catch (e) { return { ok: false, detail: `not a workbook: ${short(e.message, 80)}` }; }
    }
    if (ext === '.json') { try { const j = JSON.parse(buf.toString('utf8')); return { ok: !!j && typeof j === 'object', detail: `JSON, ${Object.keys(j).length} top-level keys, ${kb}` }; } catch { return { ok: false, detail: 'not JSON' }; } }
    if (ext === '.csv') { const lines = buf.toString('utf8').split(/\r?\n/).filter(Boolean); return { ok: lines.length > 1 && lines[0].includes(','), detail: `CSV, ${lines.length} lines, ${kb}` }; }
    if (ext === '.png') return { ok: head.charCodeAt(0) === 0x89 && head.slice(1, 4) === 'PNG', detail: `PNG, ${kb}` };
    return { ok: true, detail: `${ext || 'file'}, ${kb}` };
}
/** Wait until the tap has shown what it does (a file, a share, a sheet, a new screen, changed data), then describe it. */
async function effectOf(page, before, store0, kind, timeout) {
    const t0 = Date.now();
    const shared = [];
    let after = before;
    let stored = [];
    for (;;) {
        await page.waitForTimeout(220);
        after = await snap(page);
        if (!after.lost) shared.push(...(await page.evaluate(() => window.__qa.takeShared()).catch(() => [])));
        stored = after.lost ? [] : storeDiff(store0, await storeOf(page));
        const layers = newLayers(after.overlays, before.overlays).length > 0;
        const moved = after.url !== before.url || after.docs !== before.docs;
        const done = kind === 'export' ? page.__downloads.length || layers || shared.length || page.__choosers.length
            : kind === 'import' ? page.__choosers.length || layers
                : kind === 'share' ? shared.length || page.__downloads.length || layers
                    : (layers || moved || stored.length || after.hash !== before.hash || after.look !== before.look) && Date.now() - t0 > 500;
        if (done || page.__errors.length || after.lost || Date.now() - t0 > timeout) break;
    }
    await page.waitForTimeout(350);
    after = await snap(page);
    if (!after.lost) { shared.push(...(await page.evaluate(() => window.__qa.takeShared()).catch(() => []))); stored = storeDiff(store0, await storeOf(page)); }
    return {
        after, shared, stored, errs: page.__errors.slice(), downloads: page.__downloads.slice(), choosers: page.__choosers.slice(),
        layers: newLayers(after.overlays, before.overlays).length > 0, moved: after.url !== before.url, reloaded: after.docs !== before.docs && after.docs > 0 && before.docs > 0,
        changed: after.hash !== before.hash || after.look !== before.look,
    };
}
const describeFx = (fx) => [fx.downloads.length ? `${fx.downloads.length} file(s)` : '', fx.shared.length ? `share: ${short(fx.shared[0], 70)}` : '', fx.layers ? 'a sheet or dialog' : '', fx.moved ? `opens ${fx.after.url}` : '', fx.reloaded ? 'the app restarts' : '', fx.stored.length ? `stored: ${fx.stored.join(', ')}` : '', fx.changed && !fx.moved ? 'the screen changes' : ''].filter(Boolean).join('; ') || 'nothing happens';
/** A control that needs something to act on: the backspace key of the scientific calculator needs a digit first. */
const ACTION_PREPARE = {
    '/calculator/scientific': async (page) => { await page.locator('button:text-is("7")').first().click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(150); },
};
/** Clear or delete controls that act without a question on purpose, by the owner's decision. */
const NO_QUESTION_OK = [
    { route: '/notifications', label: /^Clear all$/i, why: 'owner, 28 Nov 2026: leave as is; notifications are not saved records' },
];
/** Stores the app itself rewrites at start-up or on a restore (run stamps, the notification list, the safety copy): not restored user data. */
const RESTORE_OWN = /scheduler|notification|snapshot|backup|feature-flags|remote_?config|export_notice|recently_used|__/i;
let lastBackup = '';
const actionTally = { elements: 0, export: 0, share: 0, delete: 0, import: 0, other: 0, files: 0, asked: 0 };

async function actScreen(S, browser, scr) {
    const direct = scr.route === '/' || scr.route === '/notifications';
    const opts = { seeded: true, ...(scr.storage || {}), notifications: [...(direct ? [] : [scr.route]), ...((scr.storage && scr.storage.notifications) || [])] };
    let ctx = null;
    let page = null;
    const open = async () => {
        if (scr.route === '/') await load(page, '/', 350);
        else if (scr.route === '/notifications') await openNotifications(page);
        else await openVia(page, scr.route);
        if (scr.prepare) await scr.prepare(page);
        await page.waitForTimeout(120);
    };
    /** A profile nothing has touched: every action starts from the same seeded data. */
    const fresh = async () => {
        if (ctx) await ctx.context.close().catch(() => {});
        ctx = await makeContext(browser, opts);
        page = await ctx.newPage();
        page.on('filechooser', (fc) => page.__choosers.push(fc));
        await open();
    };
    const tap = async (d) => {
        if (ACTION_PREPARE[scr.route]) await ACTION_PREPARE[scr.route](page);
        let m = null;
        // A screen that fills in after its first paint (a budget read from storage) shows its buttons a moment later.
        for (let i = 0; i < 4 && !m; i++) {
            if (i) await page.waitForTimeout(700);
            m = await page.evaluate(([k, n, i2]) => window.__qa.mark(k, n, i2), [d.key, d.nth, d.index]);
        }
        if (!m) return null;
        const before = await snap(page);
        const store0 = await storeOf(page);
        resetPage(page);
        await page.evaluate(() => { window.__qa.takeOpened(); window.__qa.takeShared(); });
        const how = await clickMarked(page, { corner: m.nested && m.tag !== 'button' && m.tag !== 'a' });
        return { before, store0, how };
    };
    const saveFiles = async (fx, name) => {
        const out = [];
        for (const dl of fx.downloads) {
            const dir = path.join(EXPORT_DIR, slugOf(scr.name));
            fs.mkdirSync(dir, { recursive: true });
            const file = path.join(dir, dl.suggestedFilename().replace(/[<>:"/\\|?*]+/g, '_'));
            try { await dl.saveAs(file); out.push({ file, name: path.basename(file), ...inspectFile(file) }); } catch (e) { out.push({ file, name: path.basename(file), ok: false, detail: `could not be saved: ${short(e.message, 80)}` }); }
        }
        if (name && out.length && /\.json$/i.test(out[0].file)) lastBackup = out[0].file;
        return out;
    };
    try {
        await fresh();
        const origin = await snap(page);
        if (origin.url !== scr.route && !(origin.path === scr.route && !scr.route.includes('?'))) {
            rec(S, 'fail', `${scr.name}: the screen could not be opened`, { route: scr.route, expected: scr.route, actual: origin.url, cause: 'the audit could not open the screen' });
            return;
        }
        let list = await page.evaluate(() => window.__qa.list());
        if (scr.filter) list = list.filter(scr.filter);
        list = list.slice(0, scr.max || 140).filter(isDenied);
        let first = true;
        for (const d of list) {
            const kind = actionKind(d);
            const what = `${scr.name} › ${short(d.label, 46)}${d.nth ? ` #${d.nth + 1}` : ''}`;
            const base = { route: scr.route, screen: scr.name, element: d.label, kind: 'action', action: kind, source: fileOfRoute(scr.route) || '' };
            actionTally.elements++;
            actionTally[kind]++;
            try {
                if (!first) await fresh();
                first = false;
                const t = await tap(d);
                if (!t) { rec(S, 'fail', `${what}: not on the screen in a fresh profile`, { ...base, cause: 'the audit could not find the control again (not an app result)' }); continue; }
                const { before, store0 } = t;
                let fx = await effectOf(page, before, store0, kind, kind === 'export' ? 15000 : kind === 'import' ? 4000 : kind === 'share' ? 6000 : 1800);
                const bad = (f) => problemsOf(f.after, f.errs);

                if (kind === 'export') {
                    let via = '';
                    if (!fx.downloads.length && fx.layers) {
                        // The button opens a chooser (PDF or Excel, download or share): take its first export option.
                        via = await page.evaluate(() => window.__qa.markInLayer('export'));
                        if (via) { await clickMarked(page); fx = await effectOf(page, before, store0, kind, 15000); }
                    }
                    const files = await saveFiles(fx, true);
                    actionTally.files += files.length;
                    const p = bad(fx);
                    if (files.length) for (const f of files) check(S, `${what} saves ${f.name} (${f.detail})`, f.ok && !p.length, { ...base, expected: 'a file of the type its name says, with content', actual: `${f.detail}${p.length ? ' — ' + p.join('; ') : ''}${via ? ` (through "${via}")` : ''}`, file: path.relative(OUT, f.file).replace(/\\/g, '/'), cause: 'an export saves a broken or empty file', effect: 'the user gets a file that does not open' });
                    else check(S, `${what} saves a file`, false, { ...base, expected: 'a PDF, Excel, CSV or backup file', actual: `${describeFx(fx)}${fx.layers ? `: "${short(await page.evaluate(() => window.__qa.layerText()).catch(() => ''), 90)}"` : ''}${p.length ? ' — ' + p.join('; ') : ''}`, cause: 'an export button saves nothing', effect: 'the user taps Export and gets no file' });
                    continue;
                }
                if (kind === 'share') {
                    let via = '';
                    if (!fx.shared.length && !fx.downloads.length && fx.layers) {
                        via = await page.evaluate(() => window.__qa.markInLayer('share'));
                        if (via) { await clickMarked(page); const again = await effectOf(page, before, store0, kind, 6000); again.shared.unshift(...fx.shared); fx = again; }
                    }
                    const files = await saveFiles(fx, false);
                    const text = fx.shared.join(' ');
                    const p = bad(fx);
                    if (/\bundefined\b|\bNaN\b|\[object |\bnull\b/.test(text)) p.push('the shared text holds a raw value (undefined / NaN / null)');
                    const got = fx.shared.length || files.length;
                    check(S, `${what} hands over ${fx.shared.length ? (/^copy /.test(fx.shared[0]) ? 'text to the clipboard' : /^print/.test(fx.shared[0]) ? 'the page to the printer' : 'text to the share sheet') : files.length ? `a file (${files[0].detail})` : 'something to share'}`, !!got && !p.length && files.every((f) => f.ok), { ...base, expected: 'clean text, a link or a file handed to the share sheet (or copied)', actual: `${got ? short(text || files[0].detail, 200) : describeFx(fx)}${p.length ? ' — ' + p.join('; ') : ''}${via ? ` (through "${via}")` : ''}`, cause: got ? 'a share hands over broken text' : 'a share button shares nothing', effect: 'the user taps Share and nothing usable is shared' });
                    continue;
                }
                if (kind === 'import') {
                    const chooser = fx.choosers[0];
                    check(S, `${what} opens the file picker`, !!chooser && !bad(fx).length, { ...base, expected: 'the file picker', actual: chooser ? 'file picker' : describeFx(fx) });
                    if (!chooser) continue;
                    if (!lastBackup) { rec(S, 'warn', `${what}: no backup file from this run to restore`, { ...base, cause: 'run the whole Settings screen so that Export App Data comes first' }); continue; }
                    const canon0 = await page.evaluate(() => window.__qa.storeCanon());
                    await chooser.setFiles(lastBackup);
                    await page.waitForTimeout(700);
                    const asked = newLayers((await snap(page)).overlays, before.overlays).length > 0;
                    const yes = asked ? await page.evaluate(() => window.__qa.markInLayer('confirm')) : null;
                    if (yes) await clickMarked(page);
                    await page.waitForTimeout(2600);   // the app restarts 0.8 s after a restore
                    await ready(page, 300);
                    const a = await snap(page);
                    const p = problemsOf(a, page.__errors.slice());
                    // The backup comes from a profile with the same seeded data, so after the restore every store must
                    // hold what it held before (compared as data: the order of JSON keys does not count).
                    const canon1 = await page.evaluate(() => window.__qa.storeCanon());
                    const kept = [...new Set([...Object.keys(canon0), ...Object.keys(canon1)])].filter((k) => canon0[k] !== canon1[k] && !NOISE_KEY.test(k) && !RESTORE_OWN.test(k));
                    const where = (k) => { const x = canon0[k] || ''; const y = canon1[k] || ''; let i = 0; while (i < x.length && i < y.length && x[i] === y[i]) i++; return `${k} (before: …${x.slice(Math.max(0, i - 30), i + 40)}… after: …${y.slice(Math.max(0, i - 30), i + 40)}…)`; };
                    check(S, `${what}: a backup saved by Export App Data is restored${asked ? ' after a question' : ''}, every store as before`, asked && !!yes && !p.length && a.docs !== before.docs && !kept.length, { ...base, expected: 'a question first, then the same data in every store, the app restarted on a working screen', actual: `${asked ? `asked ("${yes || 'no yes button'}")` : 'no question'}; ${a.docs !== before.docs ? 'restarted' : 'not restarted'} on ${a.url}${kept.length ? `; stores that differ: ${kept.slice(0, 4).map(where).join(' | ')}` : '; every store holds the same data'}${p.length ? ' — ' + p.join('; ') : ''}`, cause: 'restoring a backup changes or loses data' });
                    continue;
                }
                if (kind === 'delete') {
                    let asked = false;
                    if (fx.layers) {
                        asked = true;
                        actionTally.asked++;
                        const question = short(await page.evaluate(() => window.__qa.layerText()).catch(() => ''), 110);
                        // 1. Saying no keeps everything.
                        const closer = await page.evaluate(() => window.__qa.markCloser());
                        if (closer) {
                            await clickMarked(page, { corner: closer === 'backdrop' });
                            let c = await snap(page);
                            // A dialog fades out: give it up to 2.5 s before calling it stuck.
                            for (let i = 0; i < 10 && newLayers(c.overlays, before.overlays).length; i++) { await page.waitForTimeout(250); c = await snap(page); }
                            await page.waitForTimeout(250);
                            const lostKeys = storeDiff(store0, await storeOf(page));
                            check(S, `${what}: Cancel closes the question and keeps the data`, c.url === before.url && !newLayers(c.overlays, before.overlays).length && !lostKeys.length, { ...base, expected: 'the question closes, nothing is deleted', actual: `${newLayers(c.overlays, before.overlays).length ? 'still open' : 'closed'}${lostKeys.length ? `; changed: ${lostKeys.join(', ')}` : '; nothing changed'} ("${question}")`, cause: 'Cancel on a delete question still deletes, or the question does not close', effect: 'data is lost although the user said no' });
                        } else rec(S, 'fail', `${what}: the delete question has no Cancel`, { ...base, expected: 'a Cancel button or a backdrop that closes it', actual: `"${question}"`, cause: 'delete question without a way out' });
                        // 2. Saying yes deletes: once more, from untouched data.
                        await fresh();
                        const t2 = await tap(d);
                        if (!t2) { rec(S, 'fail', `${what}: not on the screen in a fresh profile`, { ...base }); continue; }
                        await page.waitForTimeout(600);
                        let yes = '';
                        for (let i = 0; i < 3; i++) {
                            const y = await page.evaluate(() => window.__qa.markInLayer('confirm'));
                            if (!y) break;
                            yes = yes ? `${yes} → ${y}` : y;
                            await clickMarked(page);
                            await page.waitForTimeout(700);
                            if (!newLayers((await snap(page)).overlays, t2.before.overlays).length) break;
                        }
                        fx = await effectOf(page, t2.before, t2.store0, kind, 2500);
                        fx.yes = yes;
                    }
                    const p = bad(fx);
                    if (fx.moved && !realPaths.has(fx.after.path) && !lib.findRoute(table, fx.after.path)) p.unshift('not a route');
                    const did = fx.stored.length > 0 || fx.changed || fx.moved || fx.reloaded;
                    check(S, `${what} ${asked ? 'asks first, then does it' : 'does it at once'} (${describeFx(fx)})`, did && !p.length && (!asked || !!fx.yes), { ...base, expected: asked ? 'after "yes": the item is gone and the screen works' : 'the item is gone or the screen changes, and the screen works', actual: `${asked ? `yes button: "${fx.yes || 'none found'}"; ` : ''}${describeFx(fx)}${p.length ? ' — ' + p.join('; ') : ''}`, cause: p[0] ? p[0].split(':')[0] : 'a delete control does nothing', effect: 'the user cannot remove the item, or lands on a broken screen' });
                    const decided = NO_QUESTION_OK.find((x) => x.route === scr.route && x.label.test(d.label));
                    if (!asked && fx.stored.length && decided) rec(S, 'info', `${what}: clears at once (${decided.why})`, { ...base, kind: 'decided' });
                    else if (!asked && fx.stored.length && /\b(delete|clear|reset|erase)\b/i.test(d.label)) rec(S, 'warn', `${what}: deletes stored data without asking`, { ...base, expected: 'a question before stored data is deleted', actual: `stored: ${fx.stored.join(', ')}`, cause: 'a delete without a confirmation', effect: 'one wrong tap removes data' });
                    if (fx.moved && !fx.reloaded && !fx.after.lost) {
                        // The deleted item's own screen must not come back broken.
                        await goBack(page);
                        const b = await snap(page);
                        const pb = problemsOf(b, page.__errors.slice(fx.errs.length));
                        check(S, `${what}: Back after the delete shows a working screen (${b.url})`, !pb.length, { ...base, expected: 'a working screen', actual: `${b.url}${pb.length ? ' — ' + pb.join('; ') : ''}`, cause: 'Back after a delete opens the deleted item', effect: 'a blank or broken screen after deleting' });
                    }
                    continue;
                }
                const p = bad(fx);
                check(S, `${what}: ${describeFx(fx)}`, !p.length, { ...base, expected: 'no error', actual: `${describeFx(fx)}${p.length ? ' — ' + p.join('; ') : ''}`, cause: 'a tap causes an error' });
            } catch (err) {
                rec(S, 'warn', `${what}: could not be driven`, { ...base, actual: short(err.message, 160), cause: 'the audit could not drive an element (not an app result)' });
            }
        }
    } catch (err) {
        rec(S, 'fail', `${scr.name}: the actions run stopped`, { route: scr.route, actual: short(err.message, 200), cause: 'the audit itself stopped (not an app result)' });
    } finally {
        if (ctx) await ctx.context.close().catch(() => {});
    }
}
async function sectionActions(S, browser) {
    const hubs = hubScreens();
    const hubRoutes = new Set(hubs.map((s) => s.route));
    const calcs = table.real.filter((r) => !r.path.includes(':') && !hubRoutes.has(r.path) && !['/app', '/notifications'].includes(r.path)).map((r) => ({ name: (tools.find((t) => t.path === r.path) || {}).name || r.path, route: r.path, max: 90 }));
    const screens = [...hubs, ...calcs].filter((s) => matches(s.name, s.route));
    if (!MATCH) fs.rmSync(EXPORT_DIR, { recursive: true, force: true });
    await pool(screens, 4, (scr) => actScreen(S, browser, scr));
    const left = results.filter((r) => (r.section === 'crawl' || r.section === 'calc-crawl') && r.kind === 'skipped').length;
    if (left && !MATCH) check(S, 'every control the click crawls left out was run here', left === actionTally.elements, { expected: `${left} controls`, actual: `${actionTally.elements} controls`, cause: 'the actions section and the click crawl do not list the same controls' });
    console.log(`  ${screens.length} screens, ${actionTally.elements} controls: ${actionTally.export} export (${actionTally.files} files saved to ${EXPORT_DIR.replace(/\\/g, '/')}), ${actionTally.share} share, ${actionTally.delete} delete or clear (${actionTally.asked} ask first), ${actionTally.import} import, ${actionTally.other} other`);
}

// ── 7. Saved items reopen with their values ─────────────────────────────────
const readCalc = (page) => page.evaluate(() => ({
    inputs: Array.from(document.querySelectorAll('input[type="text"], input[type="number"], input:not([type])')).map((i) => i.value),
    date: (document.querySelector('[data-tracker-card] [data-date-input]') || document.querySelector('[data-date-input]') || { getAttribute: () => '' }).getAttribute('data-date-input'),
    tracker: (document.querySelector('[data-tracker-card]') || { getAttribute: () => null }).getAttribute('data-tracker-state'),
    saveLabel: (document.querySelector('[data-tracker-save]') || { innerText: '' }).innerText,
}));
/** Pick a date in the app's own calendar (inside the tracker card). */
const pickDate = (page, iso) => page.evaluate(async (d) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const card = document.querySelector('[data-tracker-card]');
    if (!card) return 'no-card';
    card.scrollIntoView({ block: 'center' });
    card.querySelector('[data-date-input]').click();
    await wait(600);
    const open = document.querySelector('[data-cal-year-open]');
    if (!open) return 'no-calendar';
    open.click();
    await wait(400);
    const y = document.querySelector(`[data-cal-year="${d.slice(0, 4)}"]`);
    if (!y) return 'no-year';
    y.click();
    await wait(400);
    const want2 = Number(d.slice(5, 7));
    for (let i = 0; i < 14; i++) {
        const cur = Number(document.querySelector('[data-cal-day]').getAttribute('data-cal-day').slice(5, 7));
        if (cur === want2) break;
        document.querySelector(cur > want2 ? '[data-cal-prev]' : '[data-cal-next]').click();
        await wait(160);
    }
    const day = document.querySelector(`[data-cal-day="${d}"]`);
    if (!day) return 'no-day';
    if (day.disabled) return 'disabled';
    day.click();
    await wait(900);
    return document.querySelector('[data-tracker-card]').getAttribute('data-tracker-state');
}, iso);

/** The saved fields are back, in the same order (a reopened calculator may show extra fields after them). */
const sameFields = (saved, now) => saved.length > 0 && saved.every((v, i) => now[i] === v);

async function sectionSaved(S, browser) {
    const L = lib.SEED.loan;
    const C = lib.SEED.card;
    const G = lib.SEED.goal;
    const ctx = await makeContext(browser, { seeded: true, notifications: ['/calculator/car-loan', '/two-wheeler-loan', '/gold-loan', '/calculator/mortgage-calculator'] });
    const page = await ctx.newPage();
    const has = (s, ...vals) => vals.filter((v) => !s.text.includes(v));

    // A. A saved loan, from Home → My Loans → the card.
    if (matches('loan', 'my-loans')) {
        await load(page, '/', 300);
        await page.locator(`button:has(h3:text-is(${JSON.stringify(T('myLoans.title'))}))`).first().click();
        await settleNav(page, '/');
        const ml = await snap(page);
        check(S, 'Home › My Loans opens /my-loans with the saved loans', ml.url === '/my-loans' && ml.text.includes(L.name), { route: '/my-loans', element: 'My Loans tile', expected: `/my-loans listing "${L.name}"`, actual: `${ml.url} ${ml.text.includes(L.name) ? 'lists it' : 'does not list it'}`, source: 'src/pages/Home.tsx:497' });
        const cardSel = `[data-loan-id="${lib.IDS.loan}"]`;
        await page.locator(cardSel).click({ position: { x: 30, y: 18 }, timeout: 5000 });
        await settleNav(page, ml.url);
        const want1 = `/calculator/home-loan?loan=${lib.IDS.loan}`;
        const s = await snap(page);
        const v = await readCalc(page);
        const exp = { amount: lib.inr(L.amount), rate: String(L.rate), tenure: String(L.years), start: L.start };
        const got = { amount: v.inputs.includes(exp.amount), rate: v.inputs.includes(exp.rate), tenure: v.inputs.includes(exp.tenure), start: v.date === exp.start };
        check(S, 'a My Loans card opens its calculator', s.url === want1, { route: '/my-loans', element: L.name, expected: want1, actual: s.url, source: 'src/pages/MyLoans.tsx:631' });
        check(S, 'the calculator is filled with the saved loan (amount, rate, tenure, start date)', got.amount && got.rate && got.tenure && got.start, { route: want1, element: L.name, expected: `${exp.amount}, ${exp.rate} %, ${exp.tenure} years, ${exp.start}`, actual: `fields: ${v.inputs.slice(0, 4).join(', ')}; start date ${v.date}`, source: 'src/hooks/useLoanPrefill.ts, src/pages/EMICalculator.tsx:64', cause: 'saved loan does not refill its calculator' });
        check(S, 'the tracker card is live on the reopened calculator', v.tracker === 'live', { route: want1, expected: 'data-tracker-state="live"', actual: String(v.tracker), source: 'src/components/TrackerStartCard.tsx:92' });
        await page.reload({ waitUntil: 'load' });
        await ready(page, 300);
        const v2 = await readCalc(page);
        check(S, 'after a refresh the calculator still shows the saved loan', v2.inputs.includes(exp.amount) && v2.date === exp.start, { route: want1, expected: `${exp.amount}, ${exp.start}`, actual: `${v2.inputs.slice(0, 3).join(', ')}; ${v2.date}` });
        const viaArrow = await page.evaluate(() => window.__qa.markBack());
        if (viaArrow) { await clickMarked(page); await settleNav(page, want1); } else await goBack(page);
        const b = await snap(page);
        check(S, `${viaArrow ? 'the back arrow' : 'Back'} on the reopened calculator returns to My Loans`, b.url === '/my-loans' && b.idx === ml.idx, { route: want1, element: viaArrow ? 'back arrow' : 'Back', expected: `/my-loans [history ${ml.idx}]`, actual: `${b.url} [history ${b.idx}]`, source: hintBackArrow('/calculator/home-loan') });
        if (b.url !== '/my-loans') await load(page, '/my-loans', 300);
        await page.locator(`${cardSel} button`).filter({ hasText: T('myLoans.viewDetails') }).first().click();
        await settleNav(page, '/my-loans');
        const d = await snap(page);
        const miss = has(d, L.name, lib.inr(L.amount));
        check(S, '"View details" opens the loan\'s detail screen with its values', d.url === `/my-loans/${lib.IDS.loan}` && !miss.length, { route: '/my-loans', element: T('myLoans.viewDetails'), expected: `/my-loans/${lib.IDS.loan} showing ${L.name}, ₹${lib.inr(L.amount)}`, actual: `${d.url}${miss.length ? ` — missing: ${miss.join(', ')}` : ''}`, source: 'src/pages/MyLoans.tsx:711' });
        await goBack(page);
        check(S, 'Back from loan details returns to My Loans', (await snap(page)).url === '/my-loans', { route: `/my-loans/${lib.IDS.loan}`, element: 'Back', expected: '/my-loans', actual: (await snap(page)).url });
    }

    // B. Save from a loan calculator, then reopen it from My Loans: the same fields come back.
    for (const route of ['/calculator/car-loan', '/two-wheeler-loan', '/gold-loan', '/calculator/mortgage-calculator'].filter((r) => matches(r, 'loan'))) {
        const who = `${route} saved from the calculator`;
        try {
            await openVia(page, route);
            const start = '2025-03-10';
            const state = await pickDate(page, start);
            if (state !== 'live') { rec(S, 'info', `${who}: the tracker card did not go live with the default inputs (${state})`, { route, note: 'this calculator needs more inputs before it can be saved; not driven' }); continue; }
            const a = await readCalc(page);
            await page.locator('[data-tracker-save]').first().click({ timeout: 4000 });
            await settleNav(page, route);
            const ml = await snap(page);
            const id = new URLSearchParams(ml.search).get('loan');
            const okSave = check(S, `${who}: "${short(a.saveLabel, 24)}" opens My Loans on the new loan`, ml.path === '/my-loans' && !!id, { route, element: a.saveLabel, expected: '/my-loans?loan=<new id>', actual: ml.url, source: 'src/components/LoanTrackerCard.tsx:83' });
            if (!okSave) continue;
            await page.locator(`[data-loan-id="${id}"]`).click({ position: { x: 30, y: 18 }, timeout: 5000 });
            await settleNav(page, ml.url);
            const s = await snap(page);
            const b2 = await readCalc(page);
            check(S, `${who}: its My Loans card reopens ${route} with the same values`, s.url === `${route}?loan=${id}` && sameFields(a.inputs, b2.inputs) && b2.date === start && b2.tracker === 'live', { route, element: 'My Loans card', expected: `${route}?loan=${id}; fields ${a.inputs.join(', ')}; ${start}; tracker live`, actual: `${s.url}; fields ${b2.inputs.join(', ')}; ${b2.date}; tracker ${b2.tracker}`, source: 'src/utils/trackerSave.ts (calculatorRouteForSaved, getLoanPrefill)', cause: 'saved loan reopens with other values', effect: 'the reopened calculator does not show what the user saved' });
            await goBack(page);
            const b = await snap(page);
            check(S, `${who}: Back returns to My Loans with the loan selected`, b.url === ml.url, { route, element: 'Back', expected: ml.url, actual: b.url });
            await goBack(page);
            const c2 = await snap(page);
            const c3 = await readCalc(page);
            check(S, `${who}: Back again returns to the calculator, still filled`, c2.url === `${route}?loan=${id}` && sameFields(a.inputs, c3.inputs) && c3.date === start, { route, element: 'Back', expected: `${route}?loan=${id} with the same fields`, actual: `${c2.url}; fields ${c3.inputs.join(', ')}; ${c3.date}`, source: 'src/components/LoanTrackerCard.tsx:91', cause: 'Back to the calculator loses the saved loan' });
        } catch (err) {
            rec(S, 'warn', `${who}: could not be driven`, { route, actual: short(err.message, 160), cause: 'the audit could not drive the screen (not an app result)' });
        }
    }

    // C. A credit card: from My Loans, and from the expenses hub.
    if (matches('card', 'credit')) {
        const detail = `/expenses/credit-cards/${lib.IDS.card}`;
        await load(page, '/my-loans', 300);
        await page.locator('div.cursor-pointer').filter({ hasText: C.name }).first().click({ timeout: 4000 });
        await settleNav(page, '/my-loans');
        const d = await snap(page);
        const miss = has(d, C.name, lib.inr(C.limit), lib.inr(C.balance));
        check(S, 'a credit card in My Loans opens its detail screen with its values', d.url === detail && !miss.length, { route: '/my-loans', element: C.name, expected: `${detail} showing ${C.name}, ₹${lib.inr(C.limit)}, ₹${lib.inr(C.balance)}`, actual: `${d.url}${miss.length ? ` — missing: ${miss.join(', ')}` : ''}`, source: 'src/pages/MyLoans.tsx:814' });
        await goBack(page);
        check(S, 'Back from the card returns to My Loans', (await snap(page)).url === '/my-loans', { route: detail, element: 'Back', expected: '/my-loans', actual: (await snap(page)).url });

        await load(page, '/', 250);
        await page.locator('[data-bottom-nav] a[href="/expenses"]').click();
        await settleNav(page, '/');
        await page.locator(`button[aria-label=${JSON.stringify(T('expenses.creditCards'))}]`).first().click({ timeout: 4000 });
        await page.locator('div.cursor-pointer').filter({ hasText: C.name }).first().waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});   // the tab loads its own chunk
        await page.waitForTimeout(400);
        const listed = await snap(page);
        const onList = listed.text.includes(C.name);
        check(S, 'Expenses › Cards shows the saved card', listed.path === '/expenses' && onList, { route: '/expenses', element: 'CARDS', expected: `the card list with ${C.name}`, actual: `${listed.url} ${onList ? 'lists it' : 'does not list it'}`, source: 'src/pages/expenses/BudgetTab.tsx:1040' });
        await page.locator('div.cursor-pointer').filter({ hasText: C.name }).first().click({ timeout: 4000 });
        await settleNav(page, '/expenses');
        const d2 = await snap(page);
        check(S, 'a card in Expenses › Cards opens its detail screen', d2.url === detail && d2.text.includes(C.name), { route: '/expenses', element: C.name, expected: detail, actual: d2.url, source: 'src/pages/expenses/CreditCards.tsx:275' });
        if (d2.url === detail) {
            const arrow = await page.evaluate(() => window.__qa.markBack());
            if (arrow) await clickMarked(page); else await page.evaluate(() => history.back());
            await settleNav(page, detail);
            await page.waitForTimeout(300);
            const b = await snap(page);
            check(S, 'Back from a card returns to the card list', b.url === listed.url && b.text.includes(C.name) && b.heading === listed.heading && b.text.slice(0, 120) === listed.text.slice(0, 120), { route: detail, element: 'back arrow', expected: `${listed.url} on the card list ("${short(listed.text, 60)}")`, actual: `${b.url} showing "${short(b.text, 60)}"`, source: 'src/pages/ExpenseTracker.tsx:78 (the open tab is component state, default "budget"), src/pages/expenses/CreditCards.tsx:275', cause: 'the expenses tab is not kept when the user comes back', effect: 'after opening a card and pressing Back, the user is on the Budget tab, not on the card list they came from' });
        }
        await load(page, `/expenses/credit-cards/add?edit=${lib.IDS.card}`, 400);
        const form = await page.evaluate(() => Array.from(document.querySelectorAll('input')).map((i) => i.value));
        check(S, 'editing a card opens the form with its values (first step: name, bank, last 4 digits)', form.includes(C.name) && form.includes(C.bank) && form.includes(C.last4), { route: `/expenses/credit-cards/add?edit=<id>`, element: 'edit card', expected: `${C.name}, ${C.bank}, ${C.last4}`, actual: form.slice(0, 8).join(', '), source: 'src/pages/expenses/CreditCardAdd.tsx' });
    }

    // D. A goal and a saved calculation.
    if (matches('goal', 'saved')) {
        await load(page, '/my-loans', 300);
        await page.locator(`[data-loan-id="${lib.IDS.goal}"]`).click({ position: { x: 30, y: 18 }, timeout: 5000 });
        await settleNav(page, '/my-loans');
        const g = await snap(page);
        check(S, 'a saved goal in My Loans opens its detail screen with its name', g.url === `/my-loans/${lib.IDS.goal}` && g.text.includes(G.name), { route: '/my-loans', element: G.name, expected: `/my-loans/${lib.IDS.goal} showing ${G.name}`, actual: `${g.url} ${g.text.includes(G.name) ? '' : '(name not shown)'}`, source: 'src/pages/MyLoans.tsx:631' });
        await goBack(page);

        await load(page, '/', 250);
        await page.locator('[data-bottom-nav] a[href="/profile"]').click();
        await settleNav(page, '/');
        await page.locator('button').filter({ hasText: T('profile.saved') }).last().click({ timeout: 4000 });
        await settleNav(page, '/profile');
        const sv = await snap(page);
        check(S, 'Profile › Saved opens the saved calculations', sv.url === '/profile/saved' && !problemsOf(sv).length, { route: '/profile', element: T('profile.saved'), expected: '/profile/saved', actual: sv.url, source: 'src/pages/Profile.tsx:54' });
        const cards = page.locator('button.w-full.p-4.text-left');
        const n = await cards.count();
        for (let i = 0; i < n; i++) await cards.nth(i).click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(500);
        const ex = await snap(page);
        const sipMiss = has(ex, lib.inr(lib.SEED.sip.monthly));
        const goalMiss = has(ex, lib.inr(G.currentCost));
        check(S, 'a saved calculation opens with its saved inputs', ex.url === '/profile/saved' && !sipMiss.length, { route: '/profile/saved', element: 'SIP Calculator', expected: `₹${lib.inr(lib.SEED.sip.monthly)} shown`, actual: sipMiss.length ? `missing: ${sipMiss.join(', ')}` : 'shown in the card', source: 'src/pages/SavedCalculations.tsx:160' });
        check(S, 'a saved goal opens with its saved inputs', !goalMiss.length, { route: '/profile/saved', element: 'Goal Planner', expected: `₹${lib.inr(G.currentCost)} shown`, actual: goalMiss.length ? `missing: ${goalMiss.join(', ')}` : 'shown in the card', source: 'src/pages/SavedCalculations.tsx:160' });
        const links = (await page.evaluate(() => window.__qa.list())).filter((d) => !isDenied(d) && !/arrow-left/.test(d.icons.join(',')) && !d.icons.some((i) => /^chevron-(up|down)$/.test(i)));
        rec(S, links.length ? 'pass' : 'warn', 'a saved calculation or goal can be reopened in its calculator', { route: '/profile/saved', element: 'saved card', expected: 'a control on the card that opens the calculator filled with the saved inputs (as My Loans does for loans)', actual: links.length ? links.map((d) => d.label).join(', ') : 'the card only expands in place (inputs and results are listed); there is no way back into the calculator', source: 'src/pages/SavedCalculations.tsx:160 (onClick only toggles "expanded"); src/pages/CalculationHistory.tsx:59 (history rows are not tappable)', cause: 'saved calculations and goals do not reopen their calculator', effect: 'to change a saved calculation the user must open the calculator and type the values again' });
    }
    await ctx.context.close();
}

// ── 8. Theme and language keep the screen ───────────────────────────────────
async function sectionSettings(S, browser) {
    const ctx = await makeContext(browser, { seeded: true });
    const page = await ctx.newPage();
    const langs = { hi: 'हिंदी', te: 'తెలుగు' };
    const pickLanguage = async (native) => {
        await page.locator('button:has(svg.lucide-globe)').first().click({ timeout: 4000 });
        await page.waitForTimeout(450);
        await page.locator('div.fixed button').filter({ hasText: native }).first().click({ timeout: 4000 });
        await page.waitForTimeout(1300);
    };
    await load(page, '/', 250);
    await page.locator('[data-bottom-nav] a[href="/profile"]').click();
    await settleNav(page, '/');
    await page.locator('button:has(svg.lucide-settings)').first().click({ timeout: 4000 });
    await settleNav(page, '/profile');
    const s0 = await snap(page);
    check(S, 'Profile › Settings opens /settings', s0.url === '/settings', { route: '/profile', element: T('settings.title'), expected: '/settings', actual: s0.url, source: 'src/pages/Profile.tsx:58' });

    await page.locator('button.w-12.h-7').first().click({ timeout: 4000 });
    await page.waitForTimeout(400);
    const s1 = await snap(page);
    check(S, 'theme switch: same screen, new theme', s1.url === s0.url && s1.idx === s0.idx && s1.heading === s0.heading && s1.dark !== s0.dark, { route: '/settings', element: T('settings.darkMode'), expected: `/settings "${s0.heading}", theme ${s0.dark ? 'light' : 'dark'}`, actual: `${s1.url} "${s1.heading}", theme ${s1.dark ? 'dark' : 'light'}`, source: 'src/store/useSettingsStore.ts:21' });
    await page.reload({ waitUntil: 'load' });
    await ready(page, 300);
    const s1r = await snap(page);
    check(S, 'theme switch survives a refresh on the same screen', s1r.url === '/settings' && s1r.dark === s1.dark, { route: '/settings', expected: `/settings, theme ${s1.dark ? 'dark' : 'light'}`, actual: `${s1r.url}, theme ${s1r.dark ? 'dark' : 'light'}` });
    await page.locator('button.w-12.h-7').first().click({ timeout: 4000 });
    await page.waitForTimeout(300);

    const before = await snap(page);
    await pickLanguage(langs.hi);
    const s2 = await snap(page);
    const hiTitle = lib.tr('settings.title', 'hi');
    check(S, 'language switch: same screen, new language', s2.url === before.url && s2.idx === before.idx && s2.heading === hiTitle && s2.overlays.length === 0, { route: '/settings', element: `${T('settings.language')} → ${langs.hi}`, expected: `/settings "${hiTitle}", picker closed`, actual: `${s2.url} "${s2.heading}", layers ${s2.overlays.length}`, source: 'src/pages/Settings.tsx:67' });
    await page.reload({ waitUntil: 'load' });
    await ready(page, 900);
    const s2r = await snap(page);
    check(S, 'language switch survives a refresh on the same screen', s2r.url === '/settings' && s2r.heading === hiTitle, { route: '/settings', expected: `/settings "${hiTitle}"`, actual: `${s2r.url} "${s2r.heading}"` });
    await goBack(page, 1200);
    const sb = await snap(page);
    rec(S, 'info', 'after a refresh, Back from Settings', { route: '/settings', note: `goes to ${sb.url}` });

    // A deep screen: change an input, change the language in Settings, come back.
    await load(page, '/', 300);
    await page.getByPlaceholder(lib.tr('home.searchTools', 'hi')).first().click();
    await page.getByPlaceholder(lib.tr('home.searchTools', 'hi')).first().fill('SIP');
    await page.waitForTimeout(350);
    await page.locator('div.relative.z-50 button').first().click({ timeout: 4000 });
    await settleNav(page, '/');
    const calc = await snap(page);
    const fieldIndex = await page.evaluate(() => Math.max(0, Array.from(document.querySelectorAll('input[type="text"]')).findIndex((i) => i.value !== '')));
    const field = page.locator('input[type="text"]').nth(fieldIndex);
    const original = await field.inputValue().catch(() => '');
    await field.click();
    await field.fill('23456');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(300);
    const typed = await field.inputValue().catch(() => '');
    await page.locator('[data-bottom-nav] a[href="/profile"]').click();
    await settleNav(page, calc.url);
    await page.locator('button:has(svg.lucide-settings)').first().click({ timeout: 4000 });
    await settleNav(page, '/profile');
    await pickLanguage(langs.te);
    const s3 = await snap(page);
    check(S, 'language switch from a deep path keeps Settings open', s3.url === '/settings' && s3.heading === lib.tr('settings.title', 'te'), { route: '/settings', element: langs.te, expected: `/settings "${lib.tr('settings.title', 'te')}"`, actual: `${s3.url} "${s3.heading}"` });
    await goBack(page);
    await goBack(page);
    await page.waitForTimeout(600);
    const back = await snap(page);
    const nowValue = await page.locator('input[type="text"]').nth(fieldIndex).inputValue().catch(() => '');
    check(S, 'after a language change, Back returns to the calculator the user was on', back.url === calc.url && !problemsOf({ ...back, error: false, rawKeys: [] }).length, { route: calc.url, element: 'Back, Back', expected: calc.url, actual: back.url });
    rec(S, 'info', 'language and theme controls are only in Settings (and a language list on /data-safety)', { route: calc.url, note: `no control on calculators; after Settings → language → Back the field shows "${nowValue}" (typed "${typed}", default "${original}"): ${nowValue === typed ? 'kept' : 'the screen is created again, as after any Back'}` });

    // The language list on Data & Privacy (/data-safety).
    await load(page, '/data-safety', 500);
    const sel = page.locator('select').first();
    if (await sel.count()) {
        const d0 = await snap(page);
        await sel.selectOption('en');
        await page.waitForTimeout(1200);
        const d1 = await snap(page);
        check(S, '/data-safety language list: same screen, new language', d1.url === '/data-safety' && d1.idx === d0.idx && d1.hash !== d0.hash && !d1.blank, { route: '/data-safety', element: 'language list', expected: '/data-safety in English', actual: `${d1.url}, text ${d1.hash !== d0.hash ? 'changed' : 'did not change'}`, source: 'src/pages/DataSafety.tsx:54' });
        await page.reload({ waitUntil: 'load' });
        await ready(page, 900);
        const d2 = await snap(page);
        const stored = await page.evaluate(() => { try { return [localStorage.getItem('language'), JSON.parse(localStorage.getItem('settings-storage') || '{}').state.language].join(' / '); } catch { return '?'; } });
        check(S, '/data-safety language list: the choice is kept after a refresh', d2.hash === d1.hash && d2.url === '/data-safety', { route: '/data-safety', element: 'language list', expected: 'still English on /data-safety', actual: d2.hash === d1.hash ? `${d2.url}, still English` : `${d2.url}, back to the earlier language; stored: ${stored}`, source: 'src/pages/DataSafety.tsx:54', cause: 'language chosen on Data & Privacy is not saved' });
        const [screenLang, storeLang] = stored.split(' / ');
        rec(S, screenLang === storeLang ? 'pass' : 'warn', '/data-safety language list: the choice also reaches the settings store (notification language)', { route: '/data-safety', element: 'language list', expected: 'localStorage "language" and settings-storage.language both "en", reminders rescheduled (as Settings does)', actual: `"language" = ${screenLang}, settings-storage.language = ${storeLang}`, source: 'src/pages/DataSafety.tsx:54 (switchLanguage + "language" only) vs src/pages/Settings.tsx:67 (also setLanguage() and NotificationScheduler.refreshReminders()); read by src/services/NotificationScheduler.ts:40', cause: 'language chosen on Data & Privacy does not reach the settings store', effect: 'screens switch language, but the morning quote and evening reminder notifications stay in the old language until the language is changed in Settings' });
    } else rec(S, 'info', '/data-safety has no language list', { route: '/data-safety' });
    await ctx.context.close();
}

// ── 9. Outside links ────────────────────────────────────────────────────────
async function sectionLinks(S, browser) {
    const addrs = [...table.real.filter((r) => !r.path.includes(':')).map((r) => r.path), ...data.schemes.map((s) => `/scheme/${s.id}`), `/my-loans/${lib.IDS.loan}`, `/expenses/credit-cards/${lib.IDS.card}`].filter((a) => matches(a));
    const ctx = await makeContext(browser, { seeded: true, notifications: addrs.filter((a) => webOnly.has(a)) });
    const pages = [];
    const totals = { pages: 0, links: 0, official: 0, internal: 0 };
    const open = (page, addr, extra) => (webOnly.has(addr) ? openVia(page, addr) : load(page, addr, extra));
    await pool(addrs, 4, async (addr, _i, w) => {
        const page = pages[w] || (pages[w] = await ctx.newPage());
        try {
            await open(page, addr, 350);
            totals.pages++;
            const links = await page.evaluate(() => Array.from(document.querySelectorAll('a[href]')).map((a, i) => ({
                i, href: a.getAttribute('href') || '', abs: a.href, target: a.getAttribute('target') || '', official: a.hasAttribute('data-official-link'),
                text: String(a.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 50),
                banner: /play\.google\.com\/store\/apps/.test(a.href) && !!a.closest('.sticky'), nav: !!a.closest('[data-bottom-nav]'),
            })));
            const seen = new Set();
            for (const l of links) {
                if (l.nav || l.banner || seen.has(l.href)) continue;   // the install banner is shown in a browser only, never in the Android app
                seen.add(l.href);
                const who = `${addr} › ${short(l.text || l.href, 40)}`;
                const src = fileOfRoute(addr) || '';
                if (/^(mailto|tel):/i.test(l.href)) { rec(S, 'info', `${who}: ${l.href.split(':')[0]} link`, { route: addr, element: l.text, note: l.href }); continue; }
                if (!/^https?:/i.test(l.href) || l.abs.startsWith(BASE)) {
                    totals.internal++;
                    resetPage(page);
                    const before = await snap(page);
                    await page.evaluate((i) => document.querySelectorAll('a[href]')[i].click(), l.i);
                    await page.waitForTimeout(700);
                    await ready(page, 200);
                    const after = await snap(page);
                    const reloaded = after.docs !== before.docs;
                    rec(S, reloaded ? 'fail' : 'pass', `${who}: link to the app screen ${l.href} opens it without reloading the app`, { route: addr, element: l.text, expected: 'an in-app navigation (history position + 1)', actual: reloaded ? `a plain <a href>: the whole app reloads on ${after.url} (history position ${before.idx} → ${after.idx})` : `${after.url} [history ${after.idx}]`, source: grepSrc(new RegExp(`href=["']${esc(l.href)}["']`)).join(', ') || src, cause: 'plain <a href> to an app screen', effect: 'the app restarts on the new address: a flash, a reload, and the screens before it are created again when the user goes back' });
                    await open(page, addr, 300);
                    continue;
                }
                totals.links++;
                if (l.official) totals.official++;
                resetPage(page);
                await page.evaluate(() => window.__qa.takeOpened());
                const before = await snap(page);
                await page.evaluate((i) => document.querySelectorAll('a[href]')[i].click(), l.i);
                await page.waitForTimeout(140);
                const opened = await page.evaluate(() => window.__qa.takeOpened()).catch(() => []);
                const after = await snap(page);
                const away = page.__away.slice();
                const stays = !away.length && !after.lost && after.url === before.url && after.idx === before.idx;
                // The opener is <OfficialLink> or openExternal() (legal text): both end in the recorded window.open.
                // A plain target=_blank link never reaches it and fails here.
                const viaOpener = opened.includes(l.href);
                check(S, `${who}: ${short(l.href, 50)} is https, opens through the link opener, and the screen stays`, /^https:\/\//i.test(l.href) && viaOpener && stays, { route: addr, element: l.text || l.href, expected: 'https:// link → openExternal() (in-app browser); address and history unchanged', actual: `${l.href} → ${viaOpener ? 'openExternal' : opened.length ? `window.open(${opened[0]})` : away.length ? 'the app window itself' : 'a plain new-tab link'}; app at ${after.url} [history ${after.idx}]`, source: src, cause: !/^https:/i.test(l.href) ? 'outside link is not https' : !stays ? 'outside link replaces the app' : 'outside link does not use the app\'s link opener (OfficialLink / openExternal)', effect: !stays ? 'the app is replaced by the web page' : 'in the Android app the page may open in the phone browser instead of the in-app browser' });
                if (!stays) await open(page, addr, 300);
            }
        } catch (err) {
            rec(S, 'warn', `${addr}: links could not be checked`, { route: addr, actual: short(err.message, 140), cause: 'the audit could not drive the screen (not an app result)' });
        }
    });
    await ctx.context.close();
    console.log(`  ${totals.pages} screens, ${totals.links} outside links clicked (${totals.official} through the link opener), ${totals.internal} plain links to app screens`);
}

// ── Report ──────────────────────────────────────────────────────────────────
function writeReport(ran) {
    fs.mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, 'routes-report.json');
    let previous = { results: [], crawl: [], timings: {} };
    try { previous = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
    const partial = ran.length < SECTIONS.length || !!MATCH;
    // A partial run replaces its own sections; with --match, only the records of the matching screens and routes.
    const keep = (r) => !ran.includes(r.section) || (!!MATCH && !results.some((x) => x.id === r.id) && !matches(r.screen || '', r.route || '', r.label));
    const all = partial ? [...(previous.results || []).filter(keep), ...results] : results;
    const crawl = partial ? [...(previous.crawl || []).filter((c) => !crawlStats.some((x) => x.screen === c.screen)), ...crawlStats] : crawlStats;
    const allTimings = { ...(partial ? previous.timings : {}), ...(MATCH ? {} : timings) };   // a --match run is not a section's run time
    const count = (s) => all.filter((r) => r.status === s).length;
    const report = {
        generatedAt: new Date().toISOString(),
        command: `node scripts/qa-routes.mjs ${argv.join(' ')}`.trim(),
        build: 'dist/ served like dev mode on the web (scripts/landing/serve-dist.mjs, forceDev), Chrome headless, 360 x 800',
        counts: {
            routes: table.real.length, aliases: table.aliases.length, registry: data.allCalcs.length + data.appTools.length, schemes: data.schemes.length,
            checks: all.length, passed: count('pass'), failed: count('fail'), notes: count('warn'), recorded: count('info'),
            crawledScreens: crawl.length, crawledElements: crawl.reduce((a, c) => a + c.elements, 0), clicked: crawl.reduce((a, c) => a + c.clicked, 0),
        },
        timings: allTimings,
        crawl,
        results: all,
    };
    fs.writeFileSync(file, JSON.stringify(report, null, 1) + '\n');

    const fails = all.filter((r) => r.status === 'fail');
    const notes = all.filter((r) => r.status === 'warn');
    const group = (list) => { const g = new Map(); for (const r of list) { const k = r.cause || 'other'; if (!g.has(k)) g.set(k, []); g.get(k).push(r); } return [...g].sort((a, b) => b[1].length - a[1].length); };
    const row = (r) => `- ${r.label}${r.expected !== undefined ? ` — expected: ${short(r.expected, 110)}; actual: ${short(r.actual, 150)}` : r.note ? ` — ${short(r.note, 150)}` : ''}${r.source ? `  \n  source: \`${short(r.source, 170)}\`` : ''}`;
    const md = [];
    md.push('# Routing audit', '');
    md.push(`Generated ${report.generatedAt} by \`scripts/qa-routes.mjs\` (${report.build}).`, '');
    md.push(`- Routes: ${table.real.length} real, ${table.aliases.length} aliases (old URLs), 1 catch-all → Home`);
    md.push(`- Registry: ${data.allCalcs.length} calculators + ${data.appTools.length} tools; schemes: ${data.schemes.length}`);
    md.push(`- Checks: ${report.counts.checks} (${report.counts.passed} passed, **${report.counts.failed} failed**, ${report.counts.notes} notes, ${report.counts.recorded} recorded)`);
    md.push(`- Click crawl: ${report.counts.crawledScreens} screens, ${report.counts.crawledElements} elements, ${report.counts.clicked} clicked`);
    md.push(`- Run time per section (s): ${Object.entries(allTimings).map(([k, v]) => `${k} ${v}`).join(', ')}`, '');
    md.push('## Failures by cause', '');
    if (!fails.length) md.push('None.', '');
    for (const [cause, list] of group(fails)) {
        md.push(`### ${cause} (${list.length})`, '');
        const effect = list.find((r) => r.effect);
        if (effect) md.push(`What the user sees: ${effect.effect}.`, '');
        md.push(...list.slice(0, 40).map(row));
        if (list.length > 40) md.push(`- … and ${list.length - 40} more (see routes-report.json)`);
        md.push('');
    }
    md.push('## Notes (not failures)', '');
    if (!notes.length) md.push('None.', '');
    for (const [cause, list] of group(notes)) {
        md.push(`### ${cause} (${list.length})`, '');
        const effect = list.find((r) => r.effect);
        if (effect) md.push(`What the user sees: ${effect.effect}.`, '');
        md.push(...list.slice(0, 12).map(row));
        if (list.length > 12) md.push(`- … and ${list.length - 12} more (see routes-report.json)`);
        md.push('');
    }
    const noArrow = all.find((r) => r.label === 'screens without a back arrow');
    if (noArrow) md.push('## Screens without a back arrow', '', noArrow.note, '');
    if (crawl.length) {
        md.push('## Click crawl per screen', '', '| Screen | Route | Elements | Clicked | Open a screen | Sheets | Outside | In place | No change | Left to actions |', '|---|---|---|---|---|---|---|---|---|---|');
        for (const c of crawl) md.push(`| ${c.screen}${c.again ? ' (one element again, fresh profile)' : ''} |${c.route} | ${c.elements} | ${c.clicked} | ${c.navigated} | ${c.sheets} | ${c.outside} | ${c.inPlace} | ${c.noChange} | ${c.skipped} |`);
        md.push('');
    }
    const acts = all.filter((r) => r.section === 'actions' && r.kind === 'action');
    if (acts.length) {
        md.push('## Actions: delete, export and share controls', '', 'Each control is clicked in its own fresh profile. Saved files are in `exports/` next to this file.', '', '| Screen | Control | Kind | Result | Outcome |', '|---|---|---|---|---|');
        for (const r of acts) md.push(`| ${r.screen} | ${short(r.element, 40).replace(/\|/g, '/')} | ${r.action} | ${r.status === 'pass' ? 'pass' : r.status === 'fail' ? '**FAIL**' : 'note'} | ${short(r.label.replace(`${r.screen} › `, ''), 150).replace(/\|/g, '/')} |`);
        md.push('');
    }
    md.push('## Not checked in a browser (Android emulator)', '', '- Hardware Back on every screen, and the "press back again to exit" toast on Home only (`src/App.tsx:422`).', '- Outside links in the in-app browser (Chrome Custom Tabs through `@capacitor/browser`, `src/utils/openExternal.ts`) and the return to the same screen.', '- Notification taps from the system tray (`fincalix_pending_nav`, `src/services/NotificationScheduler.ts`); the audit taps the same notifications in the app\'s own list.', '- Back while a sheet or dialog is open (sheets are not in history).', '');
    fs.writeFileSync(path.join(OUT, 'routes-summary.md'), md.join('\n'));
    return report;
}

// ── Main ────────────────────────────────────────────────────────────────────
const ran = SECTIONS.filter(want);
if (!ran.length) { console.error(`nothing matches --only ${ONLY.join(',')} (sections: ${SECTIONS.join(', ')})`); process.exit(2); }
if (!fs.existsSync('dist/app.html')) { console.error('dist/app.html missing — run "npm run build:web" first'); process.exit(2); }
let allow = [];
try { allow = JSON.parse(fs.readFileSync(ALLOW_FILE, 'utf8')); } catch { /* no allow-list */ }
const badAllow = allow.filter((a) => !a || !a.id || !String(a.reason || '').trim());
if (badAllow.length) { console.error(`${ALLOW_FILE}: every entry needs an "id" and a "reason"`); process.exit(2); }

console.log(`Routing audit (${ran.join(', ')})${MATCH ? ` matching "${MATCH}"` : ''}`);
const started = Date.now();
await runSection('table', '1. Route table, registry, aliases, link targets in source', sectionTable);
if (ran.some((s) => s !== 'table')) {
    await withBrowserLock(async () => {
        const server = await serveDist({ port: PORT, forceDev: true });
        BASE = server.base;
        await findWebOnly();
        const browser = await chromium.launch({ channel: 'chrome', headless: true });
        try {
            await runSection('refresh', '2. Every route opened directly and refreshed', (S) => sectionRefresh(S, browser));
            await runSection('search', '3. Home search', (S) => sectionSearch(S, browser));
            await runSection('arrow', '4. Back arrow on every screen (opened from a notification)', (S) => sectionArrow(S, browser));
            await runSection('nav', '5. Bottom navigation', (S) => sectionNav(S, browser));
            await runSection('crawl', '6. Click crawl: Home, lists, schemes, Profile, Settings, expenses, My Loans, notifications', (S) => sectionCrawl(S, browser));
            await runSection('calc-crawl', '7. Click crawl: every calculator and tool', (S) => sectionCalcCrawl(S, browser));
            await runSection('actions', '8. Actions: every delete, export and share control, each in a fresh profile', (S) => sectionActions(S, browser));
            await runSection('saved', '9. Saved items reopen with their values', (S) => sectionSaved(S, browser));
            await runSection('settings', '10. Theme and language keep the screen', (S) => sectionSettings(S, browser));
            await runSection('links', '11. Outside links', (S) => sectionLinks(S, browser));
        } finally {
            await browser.close().catch(() => {});
            await server.stop();
        }
    }, 'qa-routes');
}

const report = writeReport(ran);
const mine = (s) => results.filter((r) => r.status === s);
// The allow-list (by-design items, each with its reason) counts in the full run as well as with --ci.
const allowed = mine('fail').filter((r) => allow.some((a) => a.id === r.id));
const failed = mine('fail').length - allowed.length;
if (allowed.length) console.log(`\n${allowed.length} known failure(s) allowed by ${ALLOW_FILE}:\n${allowed.map((r) => `  - ${r.id}`).join('\n')}`);
console.log(`\nReport: ${OUT}/routes-report.json, ${OUT}/routes-summary.md  (${Math.round((Date.now() - started) / 1000)} s; all sections on record: ${report.counts.failed} failed of ${report.counts.checks})`);
console.log(`RESULTS: ${mine('pass').length} passed, ${failed} failed${allowed.length ? `, ${allowed.length} allowed` : ''}, ${mine('warn').length} notes`);
process.exit(failed > 0 ? 1 : 0);
