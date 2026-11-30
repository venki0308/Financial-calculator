// One browser test at a time (owner's rule): every audit that launches a browser takes this lock
// first and releases it when its browser is closed. The lock is a directory (mkdir is atomic).
//
//   import { withBrowserLock } from './ui-audit/lock.mjs';
//   await withBrowserLock(async () => { const browser = await chromium.launch(...); ... await browser.close(); });
//
// FINCALIX_BROWSER_LOCK overrides the lock path (default: a "fincalix-browser.lock" directory in the OS
// temp folder).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';

export const LOCK_DIR = process.env.FINCALIX_BROWSER_LOCK || path.join(os.tmpdir(), 'fincalix-browser.lock');

const WAIT_MS = 10_000;            // retry every 10 s
const MAX_WAIT_MS = 120 * 60_000;  // for up to 2 hours (several checks may queue for the one browser)
// The holder touches the lock every 30 s (heartbeat). A lock without a heartbeat for 3 minutes belongs to a
// run that died: it is taken over. (Before 30 Nov 2026 a lock older than 45 minutes was taken over even
// while its run was still working; a full meaning run takes about 85 minutes.)
const HEARTBEAT_MS = 30_000;
const STALE_MS = 3 * 60_000;
// A browser run that is still holding the lock after this long is treated as hung: it fails, reports and
// gives the browser back (FINCALIX_BROWSER_MAX_MIN overrides; 30 Nov 2026, owner: "a hung run fails and
// reports instead of blocking everything behind it").
const MAX_RUN_MS = Number(process.env.FINCALIX_BROWSER_MAX_MIN || 150) * 60_000;

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function acquire(label) {
    const started = Date.now();
    for (;;) {
        try {
            fs.mkdirSync(LOCK_DIR);                       // not recursive: fails when it exists
            try { fs.writeFileSync(path.join(LOCK_DIR, 'owner.txt'), `${label} pid ${process.pid} ${new Date().toISOString()}\n`); } catch { /* the directory is the lock */ }
            return;
        } catch (err) {
            if (err.code !== 'EEXIST') throw err;
            let age = 0;
            try { age = Date.now() - fs.statSync(LOCK_DIR).mtimeMs; } catch { continue; }   // released just now: retry at once
            if (age > STALE_MS) { release(); continue; }
            if (Date.now() - started > MAX_WAIT_MS) throw new Error(`browser lock still held after 2 hours: ${LOCK_DIR}`);
            if (Date.now() - started < WAIT_MS) console.log(`  (waiting for the browser lock: ${LOCK_DIR})`);
            await sleep(WAIT_MS);
        }
    }
}

function release() {
    try { fs.unlinkSync(path.join(LOCK_DIR, 'owner.txt')); } catch { /* none */ }
    try { fs.rmdirSync(LOCK_DIR); } catch { /* already gone */ }
}

/** No headless browser is left running after a run (ignore "not found"). */
export function killLeftovers() {
    if (process.platform !== 'win32') return;
    try { execSync('taskkill /F /IM chrome-headless-shell.exe', { stdio: 'ignore' }); } catch { /* none running */ }
}

/** Stop the browsers this process started (its own child processes, with their helpers); never anyone else's. */
function stopOwnBrowsers() {
    try {
        if (process.platform === 'win32') {
            const ps = `Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid}" | Where-Object { $_.Name -match 'chrome' } | ForEach-Object { taskkill /F /T /PID $_.ProcessId | Out-Null }`;
            execSync(`powershell -NoProfile -NonInteractive -Command "${ps.replace(/"/g, '\\"')}"`, { stdio: 'ignore' });
        } else {
            execSync(`pkill -P ${process.pid}`, { stdio: 'ignore' });
        }
    } catch { /* none left */ }
}

/** Run fn while holding the browser lock; always released, also when fn throws. */
export async function withBrowserLock(fn, label = path.basename(process.argv[1] || 'audit')) {
    await acquire(label);
    const onSignal = () => { release(); process.exit(130); };
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
    const heartbeat = setInterval(() => { const now = new Date(); try { fs.utimesSync(LOCK_DIR, now, now); } catch { /* released */ } }, HEARTBEAT_MS);
    const started = Date.now();
    const ceiling = setTimeout(() => {
        console.log(`\n  ✗ ${label}: still running after ${Math.round((Date.now() - started) / 60000)} minutes; treated as hung. Stopping and giving the browser back.`);
        console.log(`\nRESULTS: 0 passed, 1 failed (${label} hung)`);
        clearInterval(heartbeat);
        stopOwnBrowsers();
        release();
        process.exit(124);
    }, MAX_RUN_MS);
    try {
        return await fn();
    } finally {
        clearInterval(heartbeat);
        clearTimeout(ceiling);
        process.removeListener('SIGINT', onSignal);
        process.removeListener('SIGTERM', onSignal);
        release();
        killLeftovers();
    }
}
