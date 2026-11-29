// Drive the FinCalix debug app on the emulator the way a user does, one command per call, so a
// reviewer can work through everyday tasks without reading the code.
//
//   node scripts/emulator/emu-drive.mjs start                 launch the app (accepts the first-launch screens)
//   node scripts/emulator/emu-drive.mjs reset                 clear all app data (a fresh install), then start
//   node scripts/emulator/emu-drive.mjs open /calculator/sip  open a screen by its address
//   node scripts/emulator/emu-drive.mjs home                  the Home screen
//   node scripts/emulator/emu-drive.mjs screen                everything the screen shows, top to bottom:
//                                                             text, [field] label = value, [button] / [tab] names
//   node scripts/emulator/emu-drive.mjs tap "Find New Salary" tap the control whose visible text is that
//                                                             (exact first, then "contains"; --nth 2 for the second)
//   node scripts/emulator/emu-drive.mjs set "Loan Amount" 500000   type a value into the field with that label
//   node scripts/emulator/emu-drive.mjs pick "Frequency" "Quarterly" choose an option in a drop-down
//   node scripts/emulator/emu-drive.mjs date "Start Date" 2024-05-10   pick a date in the app's calendar
//   node scripts/emulator/emu-drive.mjs back                  the phone's Back key
//   node scripts/emulator/emu-drive.mjs scroll top|bottom|down
//   node scripts/emulator/emu-drive.mjs shot <name>           screenshot into EMU_OUT (default release-evidence/walkthrough)
//   node scripts/emulator/emu-drive.mjs lang en|hi|te|ta|kn|ml   switch the app language (reloads)
//   node scripts/emulator/emu-drive.mjs theme dark|light
//
// Needs adb, the emulator running (ANDROID_SERIAL, default emulator-5584) and the debug APK.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { adb, connect, go, sleep, launch, acceptDisclaimer, tapText } from './emu-lib.mjs';
import { READ_SCREEN, TAP, SET, DATE } from '../ui-audit/screen-read.mjs';

const OUTDIR = path.resolve(process.env.EMU_OUT || 'd:/Skills/Financial-calculator/release-evidence/walkthrough');
// Git Bash turns "/calculator/sip" into "C:/Program Files/Git/calculator/sip": undo that.
const [cmd, ...args] = process.argv.slice(2).map((a) => a.replace(/^[A-Za-z]:[\\/](?:.*?[\\/])?Git(?=[\\/])/, '').replace(/\\/g, '/'));
const nthArg = args.indexOf('--nth');
const nth = nthArg >= 0 ? Math.max(1, Number(args.splice(nthArg, 2)[1]) || 1) : 1;

// The screen is read, tapped and filled exactly as the meaning audit does it.
const print = (r) => {
    if (r && r.lines) {
        console.log(`screen: ${r.url}`);
        for (const l of r.lines) console.log(l);
        if (r.overlay?.length) { console.log('--- open sheet / dialog ---'); for (const o of r.overlay) console.log(o); }
    } else console.log(JSON.stringify(r, null, 1));
};

async function main() {
    if (cmd === 'start' || cmd === 'reset') {
        try { adb('shell', 'am', 'force-stop', 'com.fincalix.app'); } catch { /* not running */ }
        if (cmd === 'reset') { adb('shell', 'pm', 'clear', 'com.fincalix.app'); try { adb('shell', 'pm', 'grant', 'com.fincalix.app', 'android.permission.POST_NOTIFICATIONS'); } catch { /* older Android */ } }
        launch(); await sleep(6000);
        try { await tapText(/^(Allow|Don.t allow)$/i, 3); await sleep(1200); } catch { /* Android did not ask */ }
        const s = await connect(); await acceptDisclaimer(s);
        await go(s, '/'); print(await s.evaluate(READ_SCREEN)); s.close(); return;
    }
    if (cmd === 'back') { adb('shell', 'input', 'keyevent', '4'); await sleep(1800); const s = await connect(); print(await s.evaluate(READ_SCREEN)); s.close(); return; }
    if (cmd === 'shot') {
        fs.mkdirSync(OUTDIR, { recursive: true });
        const f = path.join(OUTDIR, `${(args[0] || 'shot').replace(/[^\w.-]+/g, '_')}.png`);
        const adbExe = path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe');
        fs.writeFileSync(f, execFileSync(adbExe, ['-s', process.env.ANDROID_SERIAL || 'emulator-5584', 'exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 }));
        console.log(f); return;
    }
    if (cmd === 'lang' || cmd === 'theme') {
        const s = await connect();
        const js = cmd === 'lang'
            ? `localStorage.setItem('language', ${JSON.stringify(args[0])}); const st = JSON.parse(localStorage.getItem('settings-storage') || '{}'); st.state = { ...(st.state || {}), language: ${JSON.stringify(args[0])} }; localStorage.setItem('settings-storage', JSON.stringify(st));`
            : `const st = JSON.parse(localStorage.getItem('settings-storage') || '{}'); st.state = { ...(st.state || {}), darkMode: ${args[0] === 'dark'} }; localStorage.setItem('settings-storage', JSON.stringify(st));`;
        await s.evaluate(`(() => { ${js}; setTimeout(() => location.reload(), 200); return true; })()`);
        s.close(); await sleep(8000);
        const s2 = await connect(); print(await s2.evaluate(READ_SCREEN)); s2.close(); return;
    }
    const s = await connect();
    try {
        if (cmd === 'open' || cmd === 'home') { await go(s, cmd === 'home' ? '/' : args[0]); await sleep(600); await s.evaluate('window.scrollTo(0,0)'); print(await s.evaluate(READ_SCREEN)); }
        else if (cmd === 'screen') print(await s.evaluate(READ_SCREEN));
        else if (cmd === 'tap') { const r = await s.evaluate(TAP(args.join(' '), nth)); console.log(JSON.stringify(r)); if (r.ok) print(await s.evaluate(READ_SCREEN)); }
        else if (cmd === 'set' || cmd === 'pick') { const r = await s.evaluate(SET(args[0], args[1], cmd === 'pick', nth)); console.log(JSON.stringify(r)); if (r.ok) print(await s.evaluate(READ_SCREEN)); }
        else if (cmd === 'date') { const r = await s.evaluate(DATE(args[0], args[1], nth)); console.log(JSON.stringify(r)); if (r.ok) print(await s.evaluate(READ_SCREEN)); }
        else if (cmd === 'scroll') { await s.evaluate(args[0] === 'top' ? 'window.scrollTo(0,0)' : args[0] === 'bottom' ? 'window.scrollTo(0,document.body.scrollHeight)' : 'window.scrollBy(0, innerHeight*0.8)'); console.log('scrolled ' + (args[0] || 'down')); }
        else console.log('commands: start, open <route>, home, screen, tap <text> [--nth n], set <label> <value> [--nth n], pick <label> <option>, back, scroll top|bottom|down, shot <name>, lang <code>, theme dark|light');
    } finally { s.close(); }
}
main().catch((e) => { console.error('error: ' + e.message); process.exit(1); });
