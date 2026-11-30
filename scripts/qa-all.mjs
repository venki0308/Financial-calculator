#!/usr/bin/env node
/**
 * Every audit, in one command, for every build:
 *
 *   node scripts/qa-all.mjs              build the app and the website, then run every audit
 *   node scripts/qa-all.mjs --no-build   audit the dist/ that is already there
 *   node scripts/qa-all.mjs --offline    skip the checks that need the internet (official links answer 200)
 *   node scripts/qa-all.mjs --only ui,routes     run only the audits whose name contains one of the words
 *
 * The audits that drive Chrome run one at a time, and any headless Chrome left behind is stopped after
 * each of them (never the owner's own browser: only processes started with --headless).
 * Exit code 1 when any audit fails. The summary is also written to release-evidence/qa-all.json.
 *
 * The colour budget below may only go down (see scripts/ui-audit/hex-report.mjs).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCK_DIR } from './ui-audit/lock.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : ''; };
const ONLY = String(opt('--only') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Hard-coded colours: total, and screens + components. Lower these when the number goes down; never raise them. */
const HEX_BUDGET = { total: 929, ui: 494 };

const node = (script, ...args) => ({ cmd: process.execPath, args: [script, ...args] });
const AUDITS = [
    { name: 'route targets up to date', ...node('scripts/landing/route-targets.mjs', '--check') },
    { name: 'hard-coded colours within budget', ...node('scripts/ui-audit/hex-report.mjs', '--no-write', '--max', String(HEX_BUDGET.total), '--max-ui', String(HEX_BUDGET.ui)) },
    { name: 'calculators', ...node('scripts/qa-calculators.mjs') },
    { name: 'loan engine', ...node('scripts/qa-loan-engine.mjs') },
    { name: 'expense tracker', ...node('scripts/qa-expense-tracker.mjs') },
    { name: 'export safety', ...node('scripts/qa-export-safety.mjs') },
    { name: 'quotes', ...node('scripts/qa-quotes.mjs') },
    { name: 'locales (no duplicates, same keys, placeholders)', ...node('scripts/qa-locales.mjs') },
    { name: 'saved calculations (fixed ids, migration in 6 languages)', ...node('scripts/qa-saved.mjs') },
    { name: 'dated rule reviews (Budget 2027 from 1 Feb 2027)', ...node('scripts/qa-rule-reviews.mjs') },
    { name: 'notification times', ...node('scripts/qa-notification-times.mjs') },
    { name: 'remote rates', ...node('scripts/qa-remote-rates.mjs') },
    { name: 'no bank names', ...node('scripts/qa-no-bank-names.mjs') },
    { name: 'feature pages', ...node('scripts/qa-feature-pages.mjs') },
    // From here on each audit drives Chrome: strictly one at a time.
    { name: 'ui audit (contrast, controls, layout, touch areas)', browser: true, ...node('scripts/qa-ui-audit.mjs', '--ci') },
    { name: 'routes (crawl, refresh, search, back arrows, tabs)', browser: true, ...node('scripts/qa-routes.mjs', '--ci') },
    { name: 'meaning (mode names, independent results)', browser: true, ...node('scripts/qa-meaning.mjs') },
    { name: 'upgrade from build 24 (stored data read correctly)', browser: true, ...node('scripts/qa-upgrade.mjs') },
    { name: 'exported documents (EMI, SIP, expense report)', browser: true, ...node('scripts/qa-exports.mjs') },
    { name: 'landing (website)', browser: true, ...node('scripts/qa-landing.mjs') },
    { name: 'consent and network', browser: true, ...node('scripts/qa-consent-network.mjs') },
    { name: 'links (official sources)', browser: true, ...node('scripts/qa-links.mjs', ...(flag('--offline') ? ['--offline'] : [])) },
];

/** Stop headless Chrome left behind by an audit that crashed. Never touches a browser the owner has open. */
function stopLeftoverBrowsers() {
    // Another process holds the one browser right now (scripts/ui-audit/lock.mjs): its Chrome is not left over.
    // Killing it here cut other audits short (30 Nov 2026).
    if (fs.existsSync(LOCK_DIR)) return;
    if (process.platform === 'win32') {
        const ps = "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -match '--headless' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }";
        spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore' });
    } else {
        spawnSync('pkill', ['-f', '--', '--headless'], { stdio: 'ignore' });
    }
}

function run(label, cmd, args, shell = false) {
    const t0 = Date.now();
    const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', shell, maxBuffer: 256 * 1024 * 1024 });
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const verdict = [...lines].reverse().find((l) => /passed|failed|PASS|FAIL|RESULT/i.test(l)) || lines[lines.length - 1] || '';
    return { name: label, ok: r.status === 0, code: r.status, seconds: Math.round((Date.now() - t0) / 1000), verdict: verdict.slice(0, 160), out };
}

const results = [];
const show = (r) => console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(52)} ${String(r.seconds).padStart(4)} s  ${r.verdict}`);

if (!flag('--no-build') && !ONLY.length) {
    console.log('Building the app and the website (npm run build:web) ...');
    const b = run('build (type check, app, website)', 'npm', ['run', 'build:web'], true);
    results.push(b);
    show(b);
    if (!b.ok) {
        console.log(b.out.split(/\r?\n/).slice(-40).join('\n'));
        console.log('\nThe build failed: no audit was run.');
        process.exit(1);
    }
}

stopLeftoverBrowsers();
for (const a of AUDITS) {
    if (ONLY.length && !ONLY.some((o) => a.name.toLowerCase().includes(o))) continue;
    const r = run(a.name, a.cmd, a.args);
    if (a.browser) stopLeftoverBrowsers();
    results.push(r);
    show(r);
    if (!r.ok) console.log(r.out.split(/\r?\n/).filter((l) => /✗|FAIL|Error|failed/i.test(l)).slice(0, 40).map((l) => `      ${l.slice(0, 260)}`).join('\n'));
}

const failed = results.filter((r) => !r.ok);
const outDir = path.join(ROOT, 'release-evidence');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'qa-all.json'), JSON.stringify({ when: new Date().toISOString(), command: `node scripts/qa-all.mjs ${argv.join(' ')}`.trim(), results: results.map(({ out, ...r }) => r) }, null, 2) + '\n');
console.log(`\n${results.length - failed.length} of ${results.length} passed${failed.length ? `; failed: ${failed.map((r) => r.name).join(', ')}` : ''}`);
console.log('Summary: release-evidence/qa-all.json');
process.exit(failed.length ? 1 : 0);
