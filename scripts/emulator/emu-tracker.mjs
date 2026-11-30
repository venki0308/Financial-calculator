// Emulator (debug twin of 1.3.2 build 24): the "Already paying this loan?" tracker card and its routes.
//  1. Card under Loan Tenure: small before a date, live position after (figures = the schedule), in Telugu and
//     English, dark and light themes, themed date field, no sideways scroll, card does not jump.
//  2. Future date and a date older than the tenure: a message, no figures.
//  3. Save to My Loans → My Loans with the loan selected → hardware Back → calculator with the same loan.
//  4. My Loans: tile on Home, tapping a loan → its calculator filled in, in-app back arrow, hardware back.
//  5. Search ("loan tracker", "my loan", "outstanding", "balance"), reminder notification route.
//  6. Every calculator that has the card shows it.
// usage: EMU_OUT=<dir> node scripts/emulator/emu-tracker.mjs   (needs adb, a running emulator and the debug APK installed)
import fs from 'node:fs';
import { adb, connect, go, shot, sleep, check, summary, launch, stop, acceptDisclaimer, versionInstalled } from './emu-lib.mjs';

const ROOT = 'd:/Skills/Financial-calculator';
const loc = Object.fromEntries(['en', 'te'].map((l) => [l, JSON.parse(fs.readFileSync(`${ROOT}/src/locales/${l}.json`, 'utf8'))]));
const v = versionInstalled();
// The build under test is the one in package.json / src/config/app.ts (APP_BUILD).
const PKG_VERSION = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
const APP_BUILD = (fs.readFileSync(new URL('../../src/config/app.ts', import.meta.url), 'utf8').match(/APP_BUILD = (\d+)/) || [])[1];
check(`installed build is ${PKG_VERSION} (${APP_BUILD})`, v.name === PKG_VERSION && v.code === APP_BUILD, `${v.name} (${v.code})`);

// Independent figures for the default home loan (₹30,00,000, 8.75%, 20 years) after k EMIs.
const P = 3000000, RATE = 8.75, N = 240;
const r = RATE / 1200;
const EMI = Math.round(P * r * (1 + r) ** N / ((1 + r) ** N - 1)); // nearest rupee (owner, 30 Nov 2026)
const after = (k) => { let bal = P, int = 0; for (let i = 0; i < k; i++) { const it = bal * r; int += it; bal -= EMI - it; } return { outstanding: bal, interest: int, principal: P - bal }; };
const START = '2025-09-10';            // EMI day 5 → first EMI 5 Oct 2025
const emisBy = (today) => { const [y, m] = START.split('-').map(Number); let k = (today.getFullYear() - y) * 12 + (today.getMonth() + 1 - m); if (today.getDate() < 5) k -= 1; return k; };
const K = emisBy(new Date());
const want = after(K);
const rupees = (s) => Number(String(s).replace(/[^\d.]/g, ''));

const reloadWith = async (s, js) => { await s.evaluate(`(() => { ${js}; setTimeout(() => location.reload(), 200); return true; })()`); s.close(); await sleep(9000); return connect(); };
const setLang = (s, lang) => reloadWith(s, `localStorage.setItem('language', '${lang}'); const st = JSON.parse(localStorage.getItem('settings-storage') || '{}'); st.state = { ...(st.state || {}), language: '${lang}' }; localStorage.setItem('settings-storage', JSON.stringify(st))`);
const setDark = (s, dark) => reloadWith(s, `const st = JSON.parse(localStorage.getItem('settings-storage') || '{}'); st.state = { ...(st.state || {}), darkMode: ${dark} }; localStorage.setItem('settings-storage', JSON.stringify(st))`);

const card = (s) => s.evaluate(`(() => {
    const c = document.querySelector('[data-tracker-card]'); if (!c) return null;
    const di = c.querySelector('[data-date-input]');
    const lum = (el) => { const m = getComputedStyle(el).backgroundColor.match(/[\\d.]+/g).map(Number); return m.length > 3 && m[3] === 0 ? -1 : (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; };
    const prev = c.previousElementSibling;
    return { kind: c.getAttribute('data-tracker-card'), state: c.getAttribute('data-tracker-state'), title: c.querySelector('h3').innerText, text: c.innerText,
        message: c.querySelector('[data-tracker-message]')?.innerText || '', figures: [...c.querySelectorAll('[data-tracker-live] .grid > div')].filter(d => d.querySelectorAll('p').length === 2).map(d => [...d.querySelectorAll('p')].map(p => p.innerText.trim())),
        fieldLum: lum(di), fieldText: di.innerText.trim(), fieldIcon: !!di.querySelector('svg'),
        top: Math.round(c.getBoundingClientRect().top + scrollY), above: prev ? prev.innerText.split('\\n').filter(Boolean).join(' / ') : '',
        sideways: document.documentElement.scrollWidth - innerWidth, pointer: !!document.querySelector('[data-tracker-pointer]'), full: !!document.querySelector('[data-tracker-full]'),
        save: c.querySelector('[data-tracker-save]')?.innerText || '', details: c.querySelector('[data-tracker-details]')?.innerText || '', dark: document.documentElement.classList.contains('dark') };
})()`);
const showCard = (s) => s.evaluate(`(async () => { const c = document.querySelector('[data-tracker-card]'); c.scrollIntoView({ block: 'start' }); await new Promise(r => setTimeout(r, 150)); scrollBy(0, -230); await new Promise(r => setTimeout(r, 500)); return true; })()`);
/** Pick a date in the card's calendar: year picker, then month arrows, then the day. */
const pick = (s, iso) => s.evaluate(`(async () => { const wait = ms => new Promise(r => setTimeout(r, ms));
    const c = document.querySelector('[data-tracker-card]'); c.querySelector('[data-date-input]').click(); await wait(600);
    const [y, m] = '${iso}'.split('-').map(Number);
    document.querySelector('[data-cal-year-open]').click(); await wait(400);
    const yb = document.querySelector('[data-cal-year="' + y + '"]'); if (!yb) return 'no-year'; yb.click(); await wait(400);
    for (let i = 0; i < 14; i++) { const cur = Number(document.querySelector('[data-cal-day]').getAttribute('data-cal-day').slice(5, 7)); if (cur === m) break; document.querySelector(cur > m ? '[data-cal-prev]' : '[data-cal-next]').click(); await wait(150); }
    const day = document.querySelector('[data-cal-day="${iso}"]'); if (!day) return 'no-day'; if (day.disabled) return 'disabled'; day.click(); await wait(900);
    return document.querySelector('[data-tracker-card]').getAttribute('data-tracker-state'); })()`);
const where = (s) => s.evaluate('location.pathname + location.search');
const click = (s, sel) => s.evaluate(`(async () => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); await new Promise(r => setTimeout(r, 2500)); return true; })()`);
const back = async () => { adb('shell', 'input', 'keyevent', '4'); await sleep(2500); };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function start(lang, wipe) {
    stop(); launch(); await sleep(8000);
    let s = await connect();
    await acceptDisclaimer(s);
    if (wipe) await s.evaluate(`(() => { localStorage.removeItem('live-status-storage'); localStorage.removeItem('fincalix_my_loans'); return true; })()`);
    s = await setDark(s, true); // the checks before "Light theme" are dark; do not rely on what an earlier run left
    s = await setLang(s, lang);
    await sleep(2500);
    return s;
}

async function cardChecks(s, lang, theme) {
    const T = loc[lang].tracker;
    await go(s, '/calculator/home-loan'); await sleep(3000);
    let c = await card(s);
    const tag = `${lang}/${theme}`;
    check(`${tag}: the card sits right under Loan Tenure, small, with its title and one line`, !!c && c.state === 'empty' && c.title === T.loanTitle && c.text.includes(T.loanLine) && c.above.includes(loc[lang].emi.loanTenure), c ? `${c.title} | above: ${c.above}` : 'no card');
    check(`${tag}: date field follows the theme (${theme}), with a placeholder and a calendar icon`, (theme === 'dark' ? c.fieldLum < 0.25 : c.fieldLum > 0.85) && c.fieldText === loc[lang].dateInput.selectDate && c.fieldIcon && c.dark === (theme === 'dark'), `luminance ${c.fieldLum.toFixed(2)}, "${c.fieldText}"`);
    check(`${tag}: before a date the full tracker below is a one-line pointer to the card`, c.pointer && !c.full);
    const screen = await s.evaluate(`({ text: document.body.innerText, note: !!document.querySelector('[data-rate-note]') })`);
    check(`${tag}: under the rate field only the neutral "enter the rate your bank has offered" line; no rate note, range or bank name`,
        screen.text.includes(loc[lang].rates.enterLoanRate) && !screen.note && !/\b(SBI|HDFC|ICICI|Axis|Kotak|PNB)\b|Typical range|repo/i.test(screen.text), loc[lang].rates.enterLoanRate.slice(0, 50));
    const topBefore = c.top;
    await showCard(s); shot(`T-${lang}-${theme}-1-before`);
    const st = await pick(s, START);
    c = await card(s);
    const fig = Object.fromEntries(c.figures);
    check(`${tag}: a start date opens the live position in the card`, st === 'live' && c.figures.length === 6 && c.full && !c.pointer, `${st}, ${c.figures.length} figures`);
    check(`${tag}: EMIs paid ${K} of ${N}, EMIs left ${N - K}`, (fig[T.emisPaid] || '').includes(String(K)) && (fig[T.emisPaid] || '').includes(String(N)) && fig[T.emisLeft] === String(N - K), `${fig[T.emisPaid]} / ${fig[T.emisLeft]}`);
    check(`${tag}: outstanding, principal paid and interest paid equal the schedule (independent maths)`,
        Math.abs(rupees(fig[T.outstanding]) - want.outstanding) <= 2 && Math.abs(rupees(fig[T.principalPaid]) - want.principal) <= 2 && Math.abs(rupees(fig[T.interestPaid]) - want.interest) <= 2,
        `${fig[T.outstanding]} ${fig[T.principalPaid]} ${fig[T.interestPaid]} vs ${Math.round(want.outstanding)} ${Math.round(want.principal)} ${Math.round(want.interest)}`);
    check(`${tag}: expected closing month and both buttons shown`, /2045/.test(fig[T.closingMonth] || '') && (c.save === T.save || c.save === T.openSaved) && c.details === T.details, `${fig[T.closingMonth]} | ${c.save} | ${c.details}`);
    check(`${tag}: the card does not jump and nothing scrolls sideways`, c.top === topBefore && c.sideways <= 0, `top ${topBefore} → ${c.top}, sideways ${c.sideways}`);
    await showCard(s); shot(`T-${lang}-${theme}-2-after`);
    return fig;
}

// ───────────── Telugu ─────────────
let s = await start('te', true);
const figTe = await cardChecks(s, 'te', 'dark');
// Save → My Loans (selected) → hardware Back → the calculator with the same loan
await click(s, '[data-tracker-save]');
const savedAt = await where(s);
const loanId = (savedAt.split('loan=')[1] || '');
const sel = await s.evaluate(`(() => { const e = document.querySelector('[data-selected="true"]'); return e ? e.innerText : ''; })()`);
check('te: "Save to My Loans" opens My Loans with this loan selected', /^\/my-loans\?loan=loan_/.test(savedAt) && sel.length > 0, `${savedAt} | ${sel.slice(0, 60).replace(/\n/g, ' ')}`);
await sleep(800); shot('T-te-dark-3-my-loans-selected');
await back();
let c = await card(s);
check('te: hardware Back returns to the calculator with the loan and its figures intact', (await where(s)) === `/calculator/home-loan?loan=${loanId}` && c.state === 'live' && c.text.includes(figTe[loc.te.tracker.outstanding]) && c.save === loc.te.tracker.openSaved, `${await where(s)} | ${c.state} | ${c.save}`);
await showCard(s); shot('T-te-dark-4-back-on-calculator');
// "See full details" scrolls to the full tracker
const det = await s.evaluate(`(async () => { document.querySelector('[data-tracker-details]').click(); await new Promise(r => setTimeout(r, 1500)); const f = document.querySelector('[data-tracker-full]'); return f ? Math.round(f.getBoundingClientRect().top) : null; })()`);
check('te: "See full details" scrolls to the full tracker on the same screen', det !== null && det >= 0 && det < 400, `top ${det}px`);
shot('T-te-dark-5-full-details');
s.close();

// ───────────── English ─────────────
s = await start('en', false);
await cardChecks(s, 'en', 'dark');
// Future date and a date older than the tenure
// (the calendar opens on the chosen month; two months past today with the arrows)
const monthsAhead = (new Date().getFullYear() - 2025) * 12 + (new Date().getMonth() + 1 - 9) + 2;
await s.evaluate(`(async () => { const wait = ms => new Promise(r => setTimeout(r, ms));
    document.querySelector('[data-tracker-card] [data-date-input]').click(); await wait(600);
    for (let i = 0; i < ${monthsAhead}; i++) { document.querySelector('[data-cal-next]').click(); await wait(120); }
    [...document.querySelectorAll('[data-cal-day]')].find(d => d.getAttribute('data-cal-day').endsWith('-10')).click(); await wait(900); return true; })()`);
c = await card(s);
check('en: a future date shows a clear message and no figures', c.state === 'future' && c.message === loc.en.tracker.futureDateLoan && c.figures.length === 0, c.message);
await showCard(s); shot('T-en-dark-6-future-date');
await pick(s, '1999-03-10');
c = await card(s);
check('en: a date older than the tenure shows a clear message and no figures', c.state === 'message' && /last EMI was in .*2019/.test(c.message) && c.figures.length === 0, c.message);
await showCard(s); shot('T-en-dark-7-old-date');
await pick(s, START);

// My Loans: Home tile → list → tap the loan → calculator filled in → back arrow → hardware back
await go(s, '/'); await sleep(2500);
const openTile = () => s.evaluate(`(async () => { const h = [...document.querySelectorAll('h3')].find(e => e.innerText.trim() === ${JSON.stringify(loc.en.myLoans.title)}); if (!h) return 'no tile'; h.click(); await new Promise(r => setTimeout(r, 2500)); return location.pathname; })()`);
const tile = await openTile();
check('en: the Home "My Loans" tile opens My Loans', tile === '/my-loans', tile);
shot('T-en-dark-8-my-loans');
await s.evaluate(`(async () => { const e = document.querySelector('[data-loan-id]'); e.querySelector('h3').click(); await new Promise(r => setTimeout(r, 3500)); return true; })()`);
c = await card(s);
check('en: tapping a loan opens its calculator with the values and start date filled in, card open', (await where(s)) === `/calculator/home-loan?loan=${loanId}` && !!c && c.state === 'live' && /10 Sep/.test(c.text), `${await where(s)} | ${c?.state}`);
await showCard(s); shot('T-en-dark-9-from-my-loans');
await click(s, 'button:has(svg.lucide-arrow-left)');
check('en: the in-app back arrow returns to My Loans', (await where(s)) === '/my-loans', await where(s));
await back();
check('en: hardware Back from My Loans returns to Home (where the user came from)', (await where(s)) === '/', await where(s));
// View details → back arrow → My Loans (not a new copy of it)
await openTile();
await s.evaluate(`(async () => { const b = [...document.querySelectorAll('[data-loan-id] button')].find(x => x.innerText.trim().startsWith(${JSON.stringify(loc.en.myLoans.viewDetails)})); b.click(); await new Promise(r => setTimeout(r, 3000)); return true; })()`);
const detailAt = await where(s);
await click(s, 'button:has(svg.lucide-arrow-left)');
const afterArrow = await where(s);
await back();
check('en: loan details → back arrow → My Loans, and one more Back leaves My Loans', /^\/my-loans\/loan_/.test(detailAt) && afterArrow === '/my-loans' && (await where(s)) === '/', `${detailAt.replace(/loan_.*/, 'loan_…')} → ${afterArrow} → ${await where(s)}`);

// Search
const search = (q, open) => s.evaluate(`(async () => { const wait = ms => new Promise(r => setTimeout(r, ms));
    const inp = document.querySelector('input[type="text"]'); inp.focus(); inp.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); await wait(300);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, ${JSON.stringify(q)}); inp.dispatchEvent(new Event('input', { bubbles: true })); await wait(900);
    const btn = [...document.querySelectorAll('button')].find(b => b.className.includes('px-4 py-3') && b.querySelector('.rounded-xl'));
    const text = btn ? btn.innerText.split('\\n')[0] : ''; if (btn && ${open}) { btn.click(); await wait(2200); } return { text, path: location.pathname }; })()`);
for (const q of ['loan tracker', 'my loan', 'outstanding', 'balance']) {
    await go(s, '/'); await sleep(1500);
    const first = await search(q, true);
    check(`en: search "${q}" → My Loans first, and it opens My Loans`, first.text === loc.en.myLoans.title && first.path === '/my-loans', `${first.text} → ${first.path}`);
}
await go(s, '/'); await sleep(1200);
await search('outstanding', false);
shot('T-en-dark-10-search-outstanding');

// Reminder notifications: scheduled reminders carry the loan, and a tap lands on it
const pending = await s.evaluate(`(async () => { try { const p = await window.Capacitor.Plugins.LocalNotifications.getPending(); return (p.notifications || []).map(n => ({ title: n.title, route: n.extra && n.extra.route })); } catch (e) { return 'error: ' + e.message; } })()`);
const loanNotifs = Array.isArray(pending) ? pending.filter((n) => /my-loans/.test(n.route || '')) : [];
check('en: scheduled EMI reminders point at My Loans with this loan', loanNotifs.length > 0 && loanNotifs.every((n) => n.route === `/my-loans?loan=${loanId}`), Array.isArray(pending) ? `${loanNotifs.length} loan reminders of ${pending.length} pending: ${loanNotifs[0]?.route || ''}` : pending);
await go(s, '/calculator/sip'); await sleep(1500);
await s.evaluate(`(async () => { localStorage.setItem('fincalix_pending_nav', '/my-loans?loan=${loanId}'); dispatchEvent(new Event('fincalix:notification-nav')); await new Promise(r => setTimeout(r, 2500)); return true; })()`);
const tapSel = await s.evaluate(`!!document.querySelector('[data-selected="true"]')`);
check('en: tapping a reminder opens My Loans with that loan selected', (await where(s)) === `/my-loans?loan=${loanId}` && tapSel, await where(s));
await back();
check('en: Back from the reminder screen returns to where the user was (SIP)', (await where(s)) === '/calculator/sip', await where(s));

// Every calculator with the card
const ROUTES = JSON.parse(fs.readFileSync(new URL('./emu-tracker-routes.json', import.meta.url), 'utf8'));
for (const [route, kind] of Object.entries(ROUTES)) {
    await go(s, route); await sleep(2200);
    c = await card(s);
    const none = kind === 'none';
    check(`en: ${route} ${none ? 'has no card (by design)' : `shows the ${kind} card, small, themed, no sideways scroll`}`, none ? !c : !!c && c.kind === kind && c.state === 'empty' && c.fieldLum < 0.25 && c.sideways <= 0 && c.title === (kind === 'loan' ? loc.en.tracker.loanTitle : loc.en.tracker.investTitle), c ? `${c.kind} ${c.state} above: ${c.above.slice(0, 60)}` : 'no card');
}
// One investment card with a date, and the gold loan in bullet mode
await go(s, '/calculator/sip'); await sleep(2200);
const d0 = new Date(); d0.setDate(10); d0.setMonth(d0.getMonth() - 18);
const sipState = await pick(s, iso(d0));
c = await card(s);
check('en: SIP "Already investing?" shows today\'s value after a start date', sipState === 'live' && c.figures.some(([k]) => k === loc.en.tracker.valueToday || k.startsWith(loc.en.sip.valueTodayAt.split('{{')[0])) && c.details === loc.en.tracker.details && c.full, `${sipState} ${c.figures.map((f) => f.join(' ')).join(' | ')}`);
await showCard(s); shot('T-en-dark-11-sip-after');
await go(s, '/gold-loan'); await sleep(2200);
await s.evaluate(`(async () => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim() === ${JSON.stringify(loc.en.goldLoan.modeBullet)}); b.click(); await new Promise(r => setTimeout(r, 600)); return true; })()`);
const d1 = new Date(); d1.setDate(10); d1.setMonth(d1.getMonth() - 3);
await pick(s, iso(d1));
c = await card(s);
check('en: gold loan in bullet mode explains that today\'s position needs a monthly EMI', c.state === 'message' && c.message === loc.en.tracker.goldNoEmi, c.message);
await showCard(s); shot('T-en-dark-12-gold-bullet');

// Light theme
s = await setDark(s, false); await sleep(2500);
await cardChecks(s, 'en', 'light');
await go(s, '/my-loans?loan=' + loanId); await sleep(2000); shot('T-en-light-3-my-loans-selected');
s = await setDark(s, true); await sleep(1500);
s = await setLang(s, 'te'); await sleep(2000);
s = await setDark(s, false); await sleep(2500);
await go(s, '/calculator/home-loan?loan=' + loanId); await sleep(3000);
await showCard(s); shot('T-te-light-2-after');
s = await setDark(s, true);
s.close();
process.exit(summary() ? 1 : 0);
