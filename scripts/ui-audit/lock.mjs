// One browser test at a time (owner's rule): every audit that launches a browser takes this lock
// first and releases it when its browser is closed. The lock is a directory (mkdir is atomic).
//
//   import { withBrowserLock } from './ui-audit/lock.mjs';
//   await withBrowserLock(async () => { const browser = await chromium.launch(...); ... await browser.close(); });
//
// FINCALIX_BROWSER_LOCK overrides the lock path (default: a "browser.lock" directory in the OS temp
// folder, or the session scratchpad when it exists).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';

const SESSION_LOCK = 'C:/Users/venki/AppData/Local/Temp/claude/cfb91778fc38f19d/b058222b-baf6-4b45-9112-712a9c0b5f99/scratchpad/browser.lock';
export const LOCK_DIR = process.env.FINCALIX_BROWSER_LOCK
    || (fs.existsSync(path.dirname(SESSION_LOCK)) ? SESSION_LOCK : path.join(os.tmpdir(), 'fincalix-browser.lock'));

const WAIT_MS = 10_000;            // retry every 10 s
const MAX_WAIT_MS = 40 * 60_000;   // for up to 40 minutes
const STALE_MS = 45 * 60_000;      // a lock older than 45 minutes is left over from a dead run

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
            if (Date.now() - started > MAX_WAIT_MS) throw new Error(`browser lock still held after 40 minutes: ${LOCK_DIR}`);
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

/** Run fn while holding the browser lock; always released, also when fn throws. */
export async function withBrowserLock(fn, label = path.basename(process.argv[1] || 'audit')) {
    await acquire(label);
    const onSignal = () => { release(); process.exit(130); };
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
    try {
        return await fn();
    } finally {
        process.removeListener('SIGINT', onSignal);
        process.removeListener('SIGTERM', onSignal);
        release();
        killLeftovers();
    }
}
