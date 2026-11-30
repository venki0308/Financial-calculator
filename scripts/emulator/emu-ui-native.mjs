// Emulator: the parts of the UI audit only Android can show.
//  A. Status bar and navigation bar match the theme (dark and light): colours behind the bars and the
//     light/dark system icons.
//  B. Theme and language changes (through the Settings controls) keep the user on the same screen.
//  C. Hardware Back: previous screen everywhere; the "press back again to exit" toast only on Home.
//  D. An official source link opens in the in-app browser; Back returns to the same screen.
//  E. A real notification, tapped in the notification shade, opens its screen; Back returns.
//  E2/E3. Back closes an open calendar, sheet or delete question first; "Delete Tracker" on a saved loan asks first.
//  F. Large font (system font scale 1.3): key screens in English and Telugu, sideways scroll and clipped text.
// usage: EMU_OUT=<dir> node scripts/emulator/emu-ui-native.mjs   (needs adb, a running emulator, the debug APK)
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { adb, connect, go, shot, sleep, check, summary, launch, stop, acceptDisclaimer, tapText, OUT, PKG } from './emu-lib.mjs';
import * as seedProfile from '../ui-audit/routes-lib.mjs';   // the seeded profile of the route audit: one saved loan to delete

const ROOT = 'd:/Skills/Financial-calculator';
const loc = Object.fromEntries(['en', 'te'].map((l) => [l, JSON.parse(fs.readFileSync(`${ROOT}/src/locales/${l}.json`, 'utf8'))]));
const findings = [];
const note = (f) => { findings.push(f); };

const reloadWith = async (s, js) => { await s.evaluate(`(() => { ${js}; setTimeout(() => location.reload(), 200); return true; })()`); s.close(); await sleep(9000); return connect(); };
const setLang = (s, lang) => reloadWith(s, `localStorage.setItem('language', '${lang}'); const st = JSON.parse(localStorage.getItem('settings-storage') || '{}'); st.state = { ...(st.state || {}), language: '${lang}' }; localStorage.setItem('settings-storage', JSON.stringify(st))`);
const setDark = (s, dark) => reloadWith(s, `const st = JSON.parse(localStorage.getItem('settings-storage') || '{}'); st.state = { ...(st.state || {}), darkMode: ${dark} }; localStorage.setItem('settings-storage', JSON.stringify(st))`);
const where = (s) => s.evaluate('location.pathname + location.search');
const back = async () => { adb('shell', 'input', 'keyevent', '4'); await sleep(2200); };
const resumed = () => (adb('shell', 'dumpsys', 'activity', 'activities').match(/topResumedActivity=.*|mResumedActivity: .*/g) || []).join(' | ');
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const cssRgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);

/** The most common colour of a horizontal strip of a screenshot (the bar's background, not its icons). */
async function stripColour(file, top, height) {
    const img = sharp(file);
    const meta = await img.metadata();
    const y = top < 0 ? meta.height + top : top;
    const { data, info } = await img.extract({ left: 0, top: y, width: meta.width, height }).raw().toBuffer({ resolveWithObject: true });
    const count = new Map();
    for (let i = 0; i < data.length; i += info.channels * 3) { const k = `${data[i] >> 3},${data[i + 1] >> 3},${data[i + 2] >> 3}`; count.set(k, (count.get(k) || 0) + 1); }
    const [k] = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
    return k.split(',').map((v) => Number(v) * 8 + 4);
}

/** Luminance of the darkest and the lightest pixel in a strip (the icons, whatever the background). */
async function stripExtremes(file, top, height) {
    const img = sharp(file);
    const meta = await img.metadata();
    const { data, info } = await img.extract({ left: 0, top, width: meta.width, height }).raw().toBuffer({ resolveWithObject: true });
    let min = 1, max = 0;
    for (let i = 0; i < data.length; i += info.channels) { const l = lum([data[i], data[i + 1], data[i + 2]]); if (l < min) min = l; if (l > max) max = l; }
    return { min, max };
}

async function boot(lang, dark) {
    stop(); launch(); await sleep(8000);
    let s = await connect();
    await acceptDisclaimer(s);
    s = await setLang(s, lang);
    s = await setDark(s, dark);
    await sleep(2000);
    return s;
}

// ───────── A. System bars ─────────
let s = await boot('en', true);
for (const theme of ['dark', 'light']) {
    if (theme === 'light') { s = await setDark(s, false); await sleep(2500); }
    await go(s, '/'); await sleep(2000);
    shot(`N-bars-${theme}`);
    const file = path.join(OUT, `N-bars-${theme}.png`);
    const body = cssRgb(await s.evaluate('getComputedStyle(document.body).backgroundColor'));
    const top = await stripColour(file, 4, 40);
    const bottom = await stripColour(file, -30, 26);
    const ext = await stripExtremes(file, 4, 40);
    const appear = `darkest ${ext.min.toFixed(2)}, lightest ${ext.max.toFixed(2)}`;
    const lightIcons = ext.max - lum(top) > 0.5;
    const darkIcons = lum(top) - ext.min > 0.5;
    const dark = theme === 'dark';
    const okTop = Math.abs(lum(top) - lum(body)) < 0.12;
    const okBottom = Math.abs(lum(bottom) - lum(body)) < 0.16 || (dark ? lum(bottom) < 0.25 : lum(bottom) > 0.75);
    check(`${theme}: the status bar area has the app's background colour`, okTop, `bar rgb(${top}) vs app rgb(${body})`);
    check(`${theme}: the navigation bar area matches the theme`, okBottom, `bar rgb(${bottom}) vs app rgb(${body})`);
    check(`${theme}: status bar icons are ${dark ? 'light' : 'dark'} (readable on the ${theme} background)`, dark ? lightIcons : darkIcons, appear);
    if (!okTop || !okBottom || (dark ? !lightIcons : !darkIcons)) note({ screen: 'system bars', theme, issue: `bars do not match the theme (top rgb(${top}), bottom rgb(${bottom}), appearance ${appear.trim()})`, severity: 'high' });
}
s = await setDark(s, true); await sleep(2000);

// ───────── B. Theme and language change stay on the same screen ─────────
await go(s, '/settings'); await sleep(1500);
const toggle = await s.evaluate(`(async () => { const w = (ms) => new Promise(r => setTimeout(r, ms)); const lab = [...document.querySelectorAll('span,p')].find(x => x.textContent.trim() === ${JSON.stringify(loc.en.settings?.darkMode || 'Dark Mode')}); if (!lab) return 'no control'; let row = lab.parentElement; let b = null; for (let i = 0; i < 5 && row && !b; i++) { b = row.querySelector('button,[role=switch]'); row = row.parentElement; } if (!b) return 'no button'; b.scrollIntoView({ block: 'center' }); await w(300); const before = document.documentElement.className.includes('dark'); b.click(); await w(1200); const mid = document.documentElement.className.includes('dark'); const p1 = location.pathname; b.click(); await w(1200); return JSON.stringify({ before, mid, after: document.documentElement.className.includes('dark'), p1, p2: location.pathname }); })()`);
let tg = {}; try { tg = JSON.parse(toggle); } catch { /* text */ }
check('Settings: switching the theme changes it and stays on Settings', tg.before !== undefined && tg.before !== tg.mid && tg.after === tg.before && tg.p1 === '/settings' && tg.p2 === '/settings', toggle);
const langSwitch = await s.evaluate(`(async () => { const w = (ms) => new Promise(r => setTimeout(r, ms)); const b = [...document.querySelectorAll('button')].find(x => /^(Language|భాష)/.test(x.textContent.trim())); if (!b) return 'no language row'; b.scrollIntoView({ block: 'center' }); await w(300); b.click(); await w(900); const te = [...document.querySelectorAll('button,[role=option],li,div')].reverse().find(x => x.textContent.trim().startsWith('తెలుగు') && x.textContent.trim().length < 40); if (!te) return 'no Telugu option'; te.click(); await w(3000); return JSON.stringify({ path: location.pathname, lang: localStorage.getItem('language'), telugu: /[ఀ-౿]{3,}/.test(document.body.innerText) }); })()`);
let ls = {}; try { ls = JSON.parse(langSwitch); } catch { /* text */ }
check('Settings: switching the language to Telugu changes the text and stays on Settings', ls.path === '/settings' && ls.telugu === true, langSwitch);
shot('N-settings-te');
s = await setLang(s, 'en'); await sleep(1500);

// ───────── C. Hardware Back and the exit toast ─────────
const toastText = () => s.evaluate(`[...document.querySelectorAll('div,p,span')].map(e => e.textContent.trim()).find(t => /press back again|back again to exit/i.test(t) && t.length < 80) || ''`);
await go(s, '/'); await sleep(1500);
// real taps: bottom navigation "Calculate", then the first calculator in the list
await s.evaluate(`(async () => { const n = [...document.querySelectorAll('nav a, nav button, a, button')].find(x => x.textContent.trim() === ${JSON.stringify(loc.en.nav.calculate)}); n.click(); await new Promise(r => setTimeout(r, 2000)); return location.pathname; })()`);
const listPath = await where(s);
await s.evaluate(`(async () => { const item = [...document.querySelectorAll('button, a, [role=button], div[class*=cursor-pointer]')].find(x => /SIP/.test(x.textContent) && x.textContent.trim().length < 120 && x.getBoundingClientRect().height > 30); item.click(); await new Promise(r => setTimeout(r, 2500)); return location.pathname; })()`);
const deep = await where(s);
await back(); const t1 = await toastText(); const b1 = await where(s);
await back(); const t2 = await toastText(); const b2 = await where(s);
check('hardware Back: calculator → the list it was opened from → Home, with no exit toast on the way', deep !== listPath && b1 === listPath && b2 === '/' && !t1, `${deep} → ${b1} → ${b2}; toast on list: "${t1}"; on Home: "${t2}"`);
const key = () => adb('shell', 'input', 'keyevent', '4');
key(); await sleep(500);
const t3 = await toastText();
shot('N-exit-toast');
check('Home: the first Back shows the "press back again to exit" toast and stays in the app', !!t3 && resumed().includes(PKG), `toast "${t3}"`);
await sleep(3500); // let the toast expire: a single Back must then show it again, not exit
key(); await sleep(500);
const t4 = await toastText();
check('Home: after the toast has gone, one Back shows it again (does not exit)', resumed().includes(PKG) && !!t4, `toast "${t4}"`);
key(); await sleep(1500);
check('Home: a second Back while the toast is showing exits the app', !resumed().includes(PKG), resumed().slice(0, 120));
launch(); await sleep(7000); s.close(); s = await connect();

// ───────── D. Official source link → in-app browser → Back ─────────
await go(s, '/calculator/ppf'); await sleep(2500);
const link = await s.evaluate(`(async () => { const a = [...document.querySelectorAll('a[href^="https://"]')].find(x => !/fincalix/.test(x.href)); if (!a) return ''; a.scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 500)); a.click(); return a.href; })()`);
await sleep(6000);
const during = resumed();
shot('N-official-link-in-app-browser');
const inTab = /CustomTab|chrome|browser/i.test(during) && !during.includes(`${PKG}/.MainActivity`);
await back(); await sleep(1500);
if (!resumed().includes(PKG)) { await back(); await sleep(1500); }
let afterLink = '';
try { afterLink = await where(s); } catch { s.close(); s = await connect(); afterLink = await where(s); }
check('an official source link opens in the in-app browser, and Back returns to the same calculator', !!link && inTab && resumed().includes(PKG) && afterLink === '/calculator/ppf', `${link.slice(0, 60)} | during: ${during.slice(0, 110)} | after: ${afterLink}`);
if (!(link && inTab && afterLink === '/calculator/ppf')) note({ screen: '/calculator/ppf', theme: 'both', issue: `official link did not open in the in-app browser or did not return (${during.slice(0, 80)} → ${afterLink})`, severity: 'high' });

// ───────── E. A real notification tap ─────────
await go(s, '/calculator/sip'); await sleep(1500);
const sched = await s.evaluate(`(async () => { try { const LN = window.Capacitor.Plugins.LocalNotifications; const ch = (await LN.listChannels()).channels || []; await LN.schedule({ notifications: [{ id: 990017, title: 'FinCalix audit check', body: 'Tap to open My Loans', schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true }, channelId: ch[0] ? ch[0].id : undefined, extra: { route: '/my-loans' } }] }); return 'scheduled on ' + (ch[0] ? ch[0].id : 'default'); } catch (e) { return 'error: ' + e.message; } })()`);
await sleep(6000);
adb('shell', 'cmd', 'statusbar', 'expand-notifications'); await sleep(2000);
shot('N-notification-shade');
let tapped = '';
try { tapped = await tapText(/FinCalix audit check/, 6); } catch { tapped = ''; }
await sleep(4000);
adb('shell', 'cmd', 'statusbar', 'collapse');
const afterTap = await where(s).catch(() => '');
check('a notification tapped in the shade opens its screen (My Loans)', !!tapped && afterTap === '/my-loans', `${sched}; tapped "${tapped}"; now ${afterTap}`);
await back();
check('Back from the notification screen returns to the screen the user was on (SIP)', (await where(s)) === '/calculator/sip', await where(s));

// ───────── E2. Back closes an open calendar or sheet before it leaves the screen ─────────
await go(s, '/calculator/home-loan'); await sleep(2500);
await s.evaluate(`(async () => { const b = document.querySelector('[data-tracker-card] [data-date-input]'); b.scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 400)); b.click(); await new Promise(r => setTimeout(r, 700)); return true; })()`);
const calOpen = await s.evaluate(`!!document.querySelector('[data-cal-day]')`);
await back();
const calAfter = await s.evaluate(`({ open: !!document.querySelector('[data-cal-day]'), path: location.pathname })`);
check('Back with the calendar open closes the calendar and stays on the calculator', calOpen && !calAfter.open && calAfter.path === '/calculator/home-loan', JSON.stringify(calAfter));
await back();
check('the next Back then leaves the calculator', (await where(s)) !== '/calculator/home-loan', await where(s));
await go(s, '/settings'); await sleep(1500);
const sheetOpen = await s.evaluate(`(async () => { const w = (ms) => new Promise(r => setTimeout(r, ms)); const b = [...document.querySelectorAll('button')].find(x => /^Language/.test(x.textContent.trim())); if (!b) return false; b.scrollIntoView({ block: 'center' }); await w(300); b.click(); await w(900); return [...document.querySelectorAll('button,li,div')].some(x => x.textContent.trim().startsWith('తెలుగు') && x.textContent.trim().length < 40 && x.getBoundingClientRect().height > 0); })()`);
await back();
const sheetAfter = await s.evaluate(`({ open: [...document.querySelectorAll('button,li,div')].some(x => x.textContent.trim().startsWith('తెలుగు') && x.textContent.trim().length < 40 && x.getBoundingClientRect().height > 0 && x.getBoundingClientRect().top < innerHeight), path: location.pathname })`);
check('Back with the language sheet open closes the sheet and stays on Settings', sheetOpen && !sheetAfter.open && sheetAfter.path === '/settings', JSON.stringify(sheetAfter));

// ───────── E3. "Delete Tracker" on a saved loan asks first; Back closes the question ─────────
{
    const seed = seedProfile.buildStorage({ seeded: true });
    const loanId = seedProfile.IDS.loan;
    s = await reloadWith(s, `localStorage.setItem('fincalix_my_loans', ${JSON.stringify(seed.fincalix_my_loans)}); localStorage.setItem('live-status-storage', ${JSON.stringify(seed['live-status-storage'])})`);
    await go(s, '/my-loans'); await sleep(1500);
    await go(s, `/my-loans/${loanId}`); await sleep(2500);
    const loans = () => s.evaluate(`(() => { try { return JSON.parse(localStorage.getItem('fincalix_my_loans') || '[]').length; } catch (e) { return -1; } })()`);
    const tap = (inDialog) => s.evaluate(`(async () => { const w = (ms) => new Promise(r => setTimeout(r, ms)); const root = ${inDialog ? `document.querySelector('[role="dialog"]')` : 'document'}; if (!root) return false; const b = [...root.querySelectorAll('button')].filter(x => !${inDialog ? 'false' : `x.closest('[role="dialog"]')`}).find(x => x.textContent.trim() === ${JSON.stringify(loc.en.myLoans.deleteTracker)}); if (!b) return false; b.scrollIntoView({ block: 'center' }); await w(350); b.click(); await w(900); return true; })()`);
    const before = await loans();
    const tapped = await tap(false);
    const asked = await s.evaluate(`!!document.querySelector('[role="dialog"]')`);
    shot('e3-delete-question');
    await back();
    const kept = await s.evaluate(`({ open: !!document.querySelector('[role="dialog"]'), path: location.pathname })`);
    check('Delete Tracker on a saved loan asks first; Back closes the question, keeps the loan and stays on the loan', tapped && asked && !kept.open && kept.path === `/my-loans/${loanId}` && (await loans()) === before, JSON.stringify({ tapped, asked, ...kept, loans: await loans(), before }));
    await tap(false);
    const yes = await tap(true);
    await sleep(1800);
    const gone = await s.evaluate(`({ path: location.pathname, text: document.body.innerText.trim().length, error: /something went wrong/i.test(document.body.innerText) })`);
    shot('e3-after-delete');
    check('saying yes deletes the loan and returns to a working screen', yes && (await loans()) === before - 1 && gone.path !== `/my-loans/${loanId}` && gone.text > 40 && !gone.error, JSON.stringify({ yes, ...gone, loans: await loans(), before }));
}

// ───────── F. Large font (1.3×), English and Telugu ─────────
const SCREENS = ['/', '/calculators', '/calculator/home-loan', '/calculator/sip', '/calculator/fixed-deposit', '/gold-loan', '/two-wheeler-loan', '/my-loans', '/expenses', '/schemes', '/cibil-score', '/settings', '/profile', '/calculator/income-tax', '/calculator/ppf', '/notifications'];
const base = await s.evaluate(`parseFloat(getComputedStyle(document.querySelector('h1,h2,h3,p')).fontSize)`);
adb('shell', 'settings', 'put', 'system', 'font_scale', '1.3');
let clockMoved = false;
try {
    for (const lang of ['en', 'te']) {
        s.close(); s = await boot(lang, true);
        const scaled = await s.evaluate(`parseFloat(getComputedStyle(document.querySelector('h1,h2,h3,p')).fontSize)`);
        const zoom = await s.evaluate(`(() => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;visibility:hidden;font-size:100px;line-height:1;white-space:nowrap'; d.textContent = 'M'; document.body.appendChild(d); const h = d.getBoundingClientRect().height; d.remove(); return h; })()`);
        console.log(`  (font scale 1.3, ${lang}: a 100px line renders ${zoom}px tall; sample text ${base}px → ${scaled}px)`);
        for (const route of SCREENS) {
            await go(s, route); await sleep(2200);
            const r = await s.evaluate(`(() => { const out = { sideways: document.documentElement.scrollWidth - innerWidth, clipped: [] };
                for (const e of document.querySelectorAll('h1,h2,h3,h4,p,span,button,label,a,div')) {
                    if (!e.firstChild || [...e.childNodes].every(n => n.nodeType !== 3 || !n.textContent.trim())) continue;
                    const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || cs.visibility === 'hidden') continue;
                    let sc = false; for (let p = e.parentElement; p && !sc; p = p.parentElement) { const ps = getComputedStyle(p); if (/auto|scroll/.test(ps.overflowX) && p.scrollWidth > p.clientWidth + 4) sc = true; }
                    if (sc) continue;
                    const hid = /hidden|clip/.test(cs.overflowX + cs.overflowY);
                    const ell = cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none';
                    if (hid && !ell && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)) out.clipped.push(e.textContent.trim().slice(0, 40));
                    else if (r.right > innerWidth + 1 && r.left < innerWidth) out.clipped.push('off-screen: ' + e.textContent.trim().slice(0, 40));
                }
                out.clipped = [...new Set(out.clipped)].slice(0, 6); return out; })()`);
            const slug = route === '/' ? 'home' : route.replace(/^\//, '').replace(/[/?=]/g, '-');
            shot(`F13-${lang}-${slug}`);
            const ok = r.sideways <= 0 && r.clipped.length === 0;
            check(`font 1.3×, ${lang}: ${route} has no sideways scroll and no clipped text`, ok, ok ? '' : `sideways ${r.sideways}px; clipped: ${r.clipped.join(' | ')}`);
            if (!ok) note({ screen: route, theme: 'dark', lang, scale: 1.3, issue: `sideways ${r.sideways}px; clipped: ${r.clipped.join(' | ')}`, severity: r.sideways > 0 ? 'high' : 'medium' });
        }
    }

    // ───────── F2. Expense screens at 1.3×: "Cash left after investments" (owner, 28 Nov 2026) ─────────
    // English and Telugu, dark and light, with the sample month of expenses and no bank accounts, so Home
    // shows the worked-out figure. Each view: no sideways scroll, no clipped text, the label is there.
    const EXPENSE_VIEWS = [['/', 'home'], ['/expenses?tab=budget', 'budget'], ['/expenses?tab=daily', 'daily'], ['/expenses?tab=weekly', 'weekly'], ['/expenses?tab=monthly', 'monthly'], ['/expenses?tab=yearly', 'yearly'], ['/expenses?tab=reports', 'reports']];
    const LAYOUT_JS = `(() => { const out = { sideways: document.documentElement.scrollWidth - innerWidth, clipped: [] };
        for (const e of document.querySelectorAll('h1,h2,h3,h4,p,span,button,label,a,div')) {
            if (!e.firstChild || [...e.childNodes].every(n => n.nodeType !== 3 || !n.textContent.trim())) continue;
            const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || cs.visibility === 'hidden') continue;
            let sc = false; for (let p = e.parentElement; p && !sc; p = p.parentElement) { const ps = getComputedStyle(p); if (/auto|scroll/.test(ps.overflowX) && p.scrollWidth > p.clientWidth + 4) sc = true; }
            if (sc) continue;
            const hid = /hidden|clip/.test(cs.overflowX + cs.overflowY);
            const ell = cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none';
            if (hid && !ell && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)) out.clipped.push(e.textContent.trim().slice(0, 40));
            else if (r.right > innerWidth + 1 && r.left < innerWidth) out.clipped.push('off-screen: ' + e.textContent.trim().slice(0, 40));
        }
        out.clipped = [...new Set(out.clipped)].slice(0, 6); return out; })()`;
    const { EXPENSES, DEMO_NOW } = await import('../../tools/marketing/demo-data.mjs');
    // The seeded entries are Aug to Nov 2026: the device clock is set to DEMO_NOW (16 Nov 2026), as in the browser
    // audits, so "this month" has entries whatever today's date is (restored in the finally block below).
    adb('shell', 'settings', 'put', 'global', 'auto_time', '0');
    adb('shell', 'cmd', 'alarm', 'set-time', String(Date.parse(DEMO_NOW)));
    clockMoved = true;
    for (const lang of ['en', 'te']) for (const dark of [true, false]) {
        const theme = dark ? 'dark' : 'light';
        s.close(); s = await boot(lang, dark);
        s = await reloadWith(s, `localStorage.setItem('fincalix_entries', ${JSON.stringify(JSON.stringify(EXPENSES.entries))}); localStorage.setItem('fincalix_budgets', ${JSON.stringify(JSON.stringify(EXPENSES.budgets))}); localStorage.removeItem('fincalix_accounts')`);
        // The Budget tab shows the plan: "Planned cash left after investments" (expenses.plannedCashLeft); the others the logged figure.
        const labelFor = (slug) => (slug === 'budget' ? loc[lang].expenses.plannedCashLeft : loc[lang].expenses.cashLeft);
        for (const [route, slug] of EXPENSE_VIEWS) {
            await go(s, route); await sleep(2600);
            const r = await s.evaluate(LAYOUT_JS);
            const label = labelFor(slug);
            const has = await s.evaluate(`document.body.textContent.includes(${JSON.stringify(label)})`);
            shot(`F2-${lang}-${theme}-${slug}`);
            const ok = r.sideways <= 0 && r.clipped.length === 0 && has;
            check(`font 1.3×, ${lang}, ${theme}: ${route} shows "${label}", no sideways scroll, no clipped text`, ok, ok ? '' : `label ${has ? 'shown' : 'MISSING'}; sideways ${r.sideways}px; clipped: ${r.clipped.join(' | ')}`);
            if (!ok) note({ screen: route, theme, lang, scale: 1.3, issue: `label ${has ? 'shown' : 'missing'}; sideways ${r.sideways}px; clipped: ${r.clipped.join(' | ')}`, severity: r.sideways > 0 ? 'high' : 'medium' });
        }
    }
} finally {
    adb('shell', 'settings', 'put', 'system', 'font_scale', '1.0');
    if (clockMoved) { adb('shell', 'cmd', 'alarm', 'set-time', String(Date.now())); adb('shell', 'settings', 'put', 'global', 'auto_time', '1'); }
}
s.close(); s = await boot('en', true);
s.close();
fs.writeFileSync(path.join(OUT, 'native-findings.json'), JSON.stringify(findings, null, 2));
console.log(`findings written: ${findings.length}`);
process.exit(summary() ? 1 : 0);
