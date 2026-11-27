// Shared browser plumbing for the UI audit: the preview server, one browser profile per
// theme/language/state, opening a screen and waiting until it has stopped moving, screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { profileStorage, DEMO_NOW } from './seed.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PORT = 4331;
export const VIEWPORT = { width: 360, height: 800 };
export const SCALE = 1.5;

/** dist/ served like Vercel, in dev mode: every app route answers with the app shell.
 *  UI_AUDIT_DIST points at another build folder (for example a copy kept from before a change). */
export async function startServer(port = PORT) {
    // UI_AUDIT_URL: test a server that is already running (for example `npm run dev`), so a change can be
    // measured without a build. The audits that gate a build always use dist/.
    if (process.env.UI_AUDIT_URL) return { base: process.env.UI_AUDIT_URL.replace(/\/$/, ''), stop: async () => {} };
    const dir = process.env.UI_AUDIT_DIST ? path.resolve(process.env.UI_AUDIT_DIST) : path.join(ROOT, 'dist');
    if (!fs.existsSync(path.join(dir, 'app.html'))) throw new Error(dir + '/app.html is missing: run "npm run build:web" first');
    const busy = await fetch(`http://127.0.0.1:${port}/robots.txt`).then(() => true, () => false);
    if (busy) throw new Error(`port ${port} is already in use: stop that server first`);
    const { serveDist } = await import('../landing/serve-dist.mjs');
    const prev = process.cwd();
    process.chdir(ROOT);   // serve-dist reads dist/, vercel.json and middleware.ts from the working directory
    try { return await serveDist({ port, dir, forceDev: true }); } finally { process.chdir(prev); }
}

// Runs before any app code on every page load: the same clean profile each time.
function initScript({ nowIso, css, storage }) {
    const Real = Date;
    const offset = new Real(nowIso).getTime() - Real.now();
    const now = () => Real.now() + offset;
    window.Date = new Proxy(Real, {
        construct: (t, a) => (a.length ? new t(...a) : new t(now())),
        apply: (t) => new t(now()).toString(),
        get: (t, p) => (p === 'now' ? now : Reflect.get(t, p)),
    });
    try {
        if (location.protocol.startsWith('http') && !sessionStorage.getItem('__audit_keep')) {
            localStorage.clear();
            for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
        }
    } catch { /* about:blank */ }
    const add = () => {
        if (document.getElementById('ui-audit-css')) return;
        const s = document.createElement('style');
        s.id = 'ui-audit-css';
        s.textContent = css;
        document.documentElement.appendChild(s);
    };
    if (document.documentElement) add(); else document.addEventListener('readystatechange', add, { once: true });
}

const BASE_CSS = [
    // The green "Get App" strip is a web-only install banner (Layout.tsx); the Android app does not have it.
    '.app-container > div.sticky.top-0.from-emerald-600 { display: none !important; }',
    '* { caret-color: transparent !important; }',
    // CSS animations and transitions jump to their end state, so every run measures the same picture.
    '*, *::before, *::after { animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition-duration: 1ms !important; transition-delay: 0s !important; }',
];
// Android draws Telugu with Noto Sans Telugu; Chrome on Windows would use Nirmala UI, which is narrower.
const TELUGU_CSS = [
    '@import url("https://fonts.googleapis.com/css2?family=Noto+Sans+Telugu:wght@400;500;600;700;800&display=swap");',
    'body { font-family: "Plus Jakarta Sans", "Noto Sans Telugu", system-ui, -apple-system, sans-serif !important; }',
];

/** A fresh browser context for one theme + language + state. */
export async function newProfile(browser, { theme = 'dark', lang = 'en', seeded = false, disclaimerAccepted = true, update = '' } = {}) {
    const context = await browser.newContext({
        viewport: VIEWPORT, deviceScaleFactor: SCALE, isMobile: true, hasTouch: true,
        serviceWorkers: 'block', locale: 'en-IN', timezoneId: 'Asia/Kolkata',
    });
    // Only the local build may load (plus the Telugu web font): no remote config, no analytics.
    await context.route('**/*', (route) => {
        const url = new URL(route.request().url());
        const host = url.hostname;
        if (update && /(^|\.)fincalix\.com$/.test(host) && url.pathname === '/config.json') {
            // A newer version on the server: the app shows its update banner (optional) or its full-screen prompt (required).
            const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'config.json'), 'utf8'));
            config.latestVersion = '99.0.0';
            if (update === 'required') config.minRequiredVersion = '99.0.0';
            return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(config) });
        }
        const ok = host === '127.0.0.1' || host === 'localhost' || (lang !== 'en' && /(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(host));
        return ok ? route.continue() : route.abort();
    });
    const storage = profileStorage({ lang, dark: theme === 'dark', seeded, disclaimerAccepted });
    await context.addInitScript(initScript, { nowIso: DEMO_NOW, css: [...(lang === 'te' ? TELUGU_CSS : []), ...BASE_CSS].join('\n'), storage });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (err) => errors.push(String((err && err.message) || err).split('\n')[0].slice(0, 200)));
    return { context, page, errors, theme, lang, seeded };
}

/** Wait until the screen has stopped changing (entrance animations, lazy chunks, count-up numbers). */
export async function settle(page, { min = 200, max = 2600 } = {}) {
    await page.waitForTimeout(min);
    const sig = () => page.evaluate(() => {
        let h = document.documentElement.scrollHeight * 31 + document.body.getElementsByTagName('*').length;
        for (const el of document.querySelectorAll('[style*="opacity"], [style*="transform"]')) { const s = el.getAttribute('style'); for (let i = 0; i < s.length; i += 3) h = (h * 33 + s.charCodeAt(i)) | 0; }
        return h + ':' + (document.body.innerText || '').length;
    });
    const started = Date.now();
    let last = await sig();
    while (Date.now() - started < max) {
        await page.waitForTimeout(130);
        const next = await sig();
        if (next === last) return true;
        last = next;
    }
    return false;
}

/** Open an app route and wait for the screen. Returns the path the app ended on. */
export async function open(page, base, route, { lang = 'en' } = {}) {
    await page.goto(base + route, { waitUntil: 'load' });
    await page.waitForFunction(() => {
        const t = (document.body.innerText || '').trim();
        return (document.querySelector('nav[data-bottom-nav], h1, h2, [data-legal-content]') || t.length > 40) && !/^Loading/.test(t);
    }, null, { timeout: 15000 });
    if (lang !== 'en') {
        // Other languages load after first paint: wait for the tab bar to switch.
        await page.waitForFunction(() => { const n = document.querySelector('nav[data-bottom-nav]'); return !n || !/Home|Calculate|Profile/.test(n.innerText); }, null, { timeout: 15000 }).catch(() => {});
    }
    await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 4000))]));
    await settle(page);
    return page.evaluate(() => location.pathname);
}

/** Full-page JPEG. The window is made as tall as the page so the bottom bar stays at the bottom. */
export async function shoot(page, file, { fullPage = true, quality = 65 } = {}) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await page.evaluate(() => { if (document.activeElement instanceof HTMLElement && !document.activeElement.closest('[data-keep-focus]')) document.activeElement.blur(); });
    if (!fullPage) { await page.screenshot({ path: file, type: 'jpeg', quality }); return; }
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const tall = Math.min(Math.max(height, VIEWPORT.height), 14000);
    if (tall > VIEWPORT.height) {
        await page.setViewportSize({ width: VIEWPORT.width, height: tall });
        await page.waitForTimeout(120);
        const again = await page.evaluate(() => document.documentElement.scrollHeight);
        if (Math.abs(again - tall) > 4 && again < 14000 && again > VIEWPORT.height) { await page.setViewportSize({ width: VIEWPORT.width, height: again }); await page.waitForTimeout(120); }
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: file, type: 'jpeg', quality });
    if (tall > VIEWPORT.height) { await page.setViewportSize(VIEWPORT); await page.waitForTimeout(60); }
}

/** Open a route the server does not answer with the app shell (the legal pages are static website pages
 *  there): start on an app screen and move inside the app, as a tap in the app does. */
export async function openInApp(page, base, route, { lang = 'en', from = '/settings' } = {}) {
    await open(page, base, from, { lang });
    await page.evaluate((to) => { history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, route);
    await page.waitForFunction((to) => location.pathname === to, route, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(250);
    await page.waitForFunction(() => !/^Loading/.test((document.body.innerText || '').trim()), null, { timeout: 15000 });
    await settle(page);
    return page.evaluate(() => location.pathname);
}

/** Routes whose HTML from the server is not the app shell (served as static website pages even in dev mode). */
export async function staticRoutes(base, routes) {
    const shell = await fetch(base + '/app.html').then((r) => r.text());
    const out = new Set();
    await Promise.all(routes.map(async (route) => { const html = await fetch(base + route).then((r) => r.text(), () => ''); if (html !== shell) out.add(route); }));
    return out;
}
