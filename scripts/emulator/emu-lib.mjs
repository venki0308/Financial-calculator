// Emulator helpers for the FinCalix Android checks: adb, a persistent DevTools connection to the
// app's WebView (debug builds), screenshots, taps by on-screen text.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const SERIAL = process.env.ANDROID_SERIAL || 'emulator-5584';
export const PKG = 'com.fincalix.app';
const ADB = path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe');
export const OUT = path.resolve(process.env.EMU_OUT || 'd:/Skills/Financial-calculator/marketing-assets/android-b22-checks');
fs.mkdirSync(OUT, { recursive: true });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const adb = (...a) => execFileSync(ADB, ['-s', SERIAL, ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
export const shot = (name) => fs.writeFileSync(path.join(OUT, `${name}.png`), execFileSync(ADB, ['-s', SERIAL, 'exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 }));

let passed = 0, failed = 0;
export const results = [];
export function check(label, ok, detail = '') {
    ok ? passed++ : failed++;
    results.push({ label, ok, detail });
    console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  [${String(detail).slice(0, 400)}]` : ''}`);
}
export const summary = () => { console.log(`\n${passed} passed, ${failed} failed`); return failed; };

export function launch() { adb('shell', 'monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1'); }
export function stop() { adb('shell', 'am', 'force-stop', PKG); }
export function versionInstalled() { const d = adb('shell', 'dumpsys', 'package', PKG); return { code: (d.match(/versionCode=(\d+)/) || [])[1], name: (d.match(/versionName=(\S+)/) || [])[1] }; }

/** A DevTools session on the app's WebView page (https://localhost). Reconnects after restarts. */
export async function connect(timeoutMs = 30000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
        const sock = adb('shell', 'cat', '/proc/net/unix').match(/@(webview_devtools_remote_\d+)/g);
        const pid = adb('shell', 'pidof', PKG).trim();
        const mine = sock && sock.find((s) => s.endsWith('_' + pid));
        if (mine) {
            try { adb('forward', '--remove', 'tcp:9339'); } catch { /* none */ }
            adb('forward', 'tcp:9339', `localabstract:${mine.slice(1)}`);
            try {
                const list = await (await fetch('http://127.0.0.1:9339/json')).json();
                const t = list.find((x) => x.type === 'page' && /localhost/.test(x.url));
                if (t) return session(t.webSocketDebuggerUrl);
            } catch { /* not ready */ }
        }
        await sleep(500);
    }
    throw new Error('app WebView not inspectable');
}
async function session(url) {
    const ws = new WebSocket(url);
    await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
    let id = 0;
    const pending = new Map();
    const listeners = [];
    ws.onmessage = (m) => {
        const d = JSON.parse(m.data);
        if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
        else if (d.method) for (const l of listeners) l(d);
    };
    const send = (method, params = {}) => new Promise((ok) => { const i = ++id; pending.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
    const evaluate = async (expr) => {
        const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
        if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'evaluate failed');
        return r.result?.result?.value;
    };
    return { send, evaluate, on: (fn) => listeners.push(fn), close: () => ws.close() };
}

/** In-app navigation the way the app's own links do it (React Router listens to popstate). */
export const go = (s, p) => s.evaluate(`(async () => { history.pushState({}, '', ${JSON.stringify(p)}); dispatchEvent(new PopStateEvent('popstate')); await new Promise(r => setTimeout(r, 1800)); return location.pathname; })()`);

/** Accept the first-launch disclaimer if it is showing. */
export const acceptDisclaimer = (s) => s.evaluate(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const box = () => document.querySelector('div.fixed.inset-0 .overflow-y-auto');
    for (let i = 0; i < 20 && !box(); i++) await wait(250);
    if (!box()) return 'none';
    const btn = () => [...document.querySelectorAll('div.fixed.inset-0 button')].pop();
    for (let i = 0; i < 30 && btn() && btn().disabled; i++) { const b = box(); b.scrollTop = b.scrollHeight; b.dispatchEvent(new Event('scroll')); await wait(250); }
    btn()?.click(); await wait(800); return 'accepted';
})()`);

export const storage = (s) => s.evaluate(`Object.fromEntries(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)]))`);

/** Tap the first on-screen element whose text or description matches (works without DevTools). */
export async function tapText(re, tries = 20) {
    for (let i = 0; i < tries; i++) {
        adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
        const xml = adb('shell', 'cat', '/sdcard/ui.xml');
        for (const m of xml.matchAll(/<node [^>]*?(?:text|content-desc)="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)) {
            if (+m[4] - +m[2] < 4 || +m[5] - +m[3] < 4) continue;   // off-screen / zero-size nodes
            if (re.test(m[1])) { adb('shell', 'input', 'tap', String((+m[2] + +m[4]) >> 1), String((+m[3] + +m[5]) >> 1)); return m[1]; }
        }
        await sleep(700);
    }
    throw new Error(`nothing on screen matches ${re}`);
}
export function screenTexts() {
    adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
    const xml = adb('shell', 'cat', '/sdcard/ui.xml');
    // Visible nodes only (the WebView also reports off-screen nodes with zero-size bounds).
    return [...xml.matchAll(/<node [^>]*?text="([^"]+)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)]
        .filter((m) => +m[4] - +m[2] >= 4 && +m[5] - +m[3] >= 4)
        .map((m) => m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'"));
}
