// Emulator: the daily quote on the Home card and in the morning notification (owner's rules of 30 Nov 2026).
//  A. Home card, 6 languages x dark and light x font 1.0 and 1.3, at 360 dp width, on a Swami Vivekananda day
//     (the device date is set to one; restored afterwards): the title, the quote exactly as the data gives it for
//     that date, his name on its own line under it, nothing clipped or scrolling sideways. Screenshots for every case.
//  B. The real 14-day notification batch the app schedules (07:00 IST), in every language: title = the card's
//     title, body = the quote and, on his days, his name on a second line, largeBody the same, each for its own
//     IST date (the same text as the card shows on that date).
//  C. A Vivekananda notification shown in the notification shade, in every language, system dark and light.
// usage: EMU_OUT=<dir> node scripts/emulator/emu-quotes.mjs [--notifications-only]   (needs adb, a running emulator, the debug APK)
import fs from 'node:fs';
import { adb, connect, go, shot, sleep, check, summary, launch, stop, acceptDisclaimer, OUT } from './emu-lib.mjs';
import { formatQuote, quoteDay } from '../../src/data/quotes.ts';

const ROOT = 'd:/Skills/Financial-calculator';
const LANGS = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];
const read = (f) => JSON.parse(fs.readFileSync(`${ROOT}/${f}`, 'utf8'));
const catalog = read('src/data/quotes/catalog.json');
const texts = Object.fromEntries(LANGS.filter((l) => l !== 'en').map((l) => [l, read(`src/data/quotes/${l}.json`)]));
const loc = Object.fromEntries(LANGS.map((l) => [l, read(`src/locales/${l}.json`)]));
const textFor = (day, l) => (l === 'en' ? catalog[day - 1].en : texts[l][catalog[day - 1].id]);
fs.mkdirSync(OUT, { recursive: true });

const reloadWith = async (s, js) => { await s.evaluate(`(() => { ${js}; setTimeout(() => location.reload(), 200); return true; })()`); s.close(); await sleep(9000); return connect(); };
const setLang = (s, l) => reloadWith(s, `localStorage.setItem('language', '${l}'); const st = JSON.parse(localStorage.getItem('settings-storage') || '{}'); st.state = { ...(st.state || {}), language: '${l}' }; localStorage.setItem('settings-storage', JSON.stringify(st))`);
const setDark = (s, dark) => reloadWith(s, `const st = JSON.parse(localStorage.getItem('settings-storage') || '{}'); st.state = { ...(st.state || {}), darkMode: ${dark} }; localStorage.setItem('settings-storage', JSON.stringify(st))`);

// ── device set-up: a Vivekananda day, 360 dp wide ──
const physical = (adb('shell', 'wm', 'size').match(/Physical size: (\d+)x(\d+)/) || []).slice(1).map(Number);
const dens = adb('shell', 'wm', 'density');
const oldDensity = (dens.match(/Override density: (\d+)/) || [])[1];
adb('shell', 'wm', 'density', String(Math.round((physical[0] / 360) * 160)));
const A_DAYS = catalog.filter((q) => q.kind === 'A').map((q) => q.day);
// 6 Dec (day 341) is a Vivekananda day; the date is set to 09:00 local time.
let dateSet = false;
// `cmd alarm set-time` works on a production (non-root) emulator image; `date` needs adb root.
try {
    adb('shell', 'settings', 'put', 'global', 'auto_time', '0');
    adb('shell', 'cmd', 'alarm', 'set-time', String(Date.parse('2026-12-06T09:00:00+05:30')));
    dateSet = true;
} catch (e) { console.log(`  (could not set the device date: ${String(e.message).split('\n')[0]})`); }
try { adb('shell', 'pm', 'grant', 'com.fincalix.app', 'android.permission.POST_NOTIFICATIONS'); } catch { /* older Android */ }

stop(); launch(); await sleep(9000);
let s = await connect();
await acceptDisclaimer(s);
// The app's own theme and language before this run, put back at the end (other emulator checks start from them).
const before = JSON.parse(await s.evaluate(`JSON.stringify({ st: JSON.parse(localStorage.getItem('settings-storage') || '{}').state || {}, lang: localStorage.getItem('language') })`));
const deviceDay = await s.evaluate(`(() => { const d = new Date(); const off = [0,31,60,91,121,152,182,213,244,274,305,335]; return off[d.getMonth()] + d.getDate(); })()`);
const cardKind = catalog[deviceDay - 1].kind;
check(`device date is a Swami Vivekananda day (day ${deviceDay}, kind ${cardKind})`, dateSet && cardKind === 'A', `date set: ${dateSet}`);

// ── A. Home card ──
const CARD = `(() => {
    const titleEl = [...document.querySelectorAll('p')].find((p) => /💡/.test(p.textContent));
    const card = titleEl && titleEl.closest('div.rounded-2xl');
    if (!card) return JSON.stringify({ found: false });
    card.scrollIntoView({ block: 'center' });
    const box = card.querySelector('[data-quote-id]');
    const ps = box ? [...box.querySelectorAll('p')] : [];
    const by = box && box.querySelector('[data-quote-by]');
    const over = [card, ...card.querySelectorAll('p')].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
    return JSON.stringify({ found: true, title: titleEl.textContent.replace('💡', '').trim(), line: ps[0] ? ps[0].textContent : '', by: by ? by.textContent : null,
        byTop: by ? by.getBoundingClientRect().top : null, lineBottom: ps[0] ? ps[0].getBoundingClientRect().bottom : null,
        sideways: document.documentElement.scrollWidth > innerWidth + 1, over, width: innerWidth });
})()`;
for (const font of process.argv.includes('--notifications-only') ? [] : ['1.0', '1.3']) {
    adb('shell', 'settings', 'put', 'system', 'font_scale', font);
    // A font change recreates the activity (and its WebView): connect to the new page.
    s.close(); await sleep(6000); s = await connect();
    for (const dark of [true, false]) {
        s = await setDark(s, dark);
        for (const l of LANGS) {
            s = await setLang(s, l);
            await go(s, '/'); await sleep(2500);
            let c = {}; try { c = JSON.parse(await s.evaluate(CARD)); } catch { /* not found */ }
            const want = textFor(deviceDay, l);
            const name = `Q-card-${l}-${dark ? 'dark' : 'light'}-font${font}`;
            await sleep(600); shot(name);
            check(`${name}: title "${loc[l].quote.dailyTitle}"`, c.found && c.title === loc[l].quote.dailyTitle, c.title);
            check(`${name}: the quote of day ${deviceDay} exactly`, c.line === `“${want.text}”`, (c.line || '').slice(0, 60));
            check(`${name}: ${want.by ? `the name "${want.by}" on its own line under the quote` : 'no name'}`, want.by ? c.by === want.by && c.byTop >= c.lineBottom - 1 : c.by === null, `${c.by} (${c.byTop} vs ${c.lineBottom})`);
            check(`${name}: ${c.width} px wide, nothing clipped, no sideways scroll`, c.width <= 362 && !c.sideways && c.over === 0, `width ${c.width}, sideways ${c.sideways}, clipped ${c.over}`);
        }
    }
}
adb('shell', 'settings', 'put', 'system', 'font_scale', '1.0');

// The language as a user changes it: Settings, the language row, the language's own name in the picker. That runs the
// app's changeLanguage(), which reschedules the batch (a reload alone does not: the start-up run is once a day).
const NATIVE = { en: 'English', hi: 'हिंदी', te: 'తెలుగు', ta: 'தமிழ்', kn: 'ಕನ್ನಡ', ml: 'മലയാളം' };
const pickLanguage = async (s, l) => {
    await go(s, '/settings'); await sleep(1500);
    return s.evaluate(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const row = [...document.querySelectorAll('button')].find((b) => b.querySelector('svg.lucide-globe') || /${loc.en.settings.language}/.test(b.textContent));
        if (!row) return 'no language row';
        row.click(); await wait(800);
        const pick = [...document.querySelectorAll('button')].filter((b) => b !== row && b.textContent.includes(${JSON.stringify(NATIVE[l])})).pop();
        if (!pick) return 'no ${l} in the picker';
        pick.click(); await wait(4000);
        return 'ok';
    })()`);
};

// ── B. The scheduled 14-day batch, and C. the shade ──
const PENDING = `(async () => { const LN = window.Capacitor.Plugins.LocalNotifications; const p = await LN.getPending(); return JSON.stringify(p.notifications.filter((n) => n.id >= 1000 && n.id < 1100)); })()`;
const istDay = (at) => { const d = new Date(new Date(at).getTime() + 5.5 * 3600e3); return quoteDay(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };
s = await setDark(s, false);
for (const [i, l] of LANGS.entries()) {
    const picked = await pickLanguage(s, l);
    check(`${l}: chosen in Settings (${NATIVE[l]})`, picked === 'ok', picked);
    await sleep(3000); // the reschedule after a language change
    let list = [];
    try { list = JSON.parse(await s.evaluate(PENDING)); } catch { /* none */ }
    const bad = [];
    for (const n of list) {
        const day = istDay(n.schedule?.at);
        const want = formatQuote(textFor(day, l));
        if (n.title !== `💡 ${loc[l].quote.dailyTitle}`) bad.push(`${n.id} title "${n.title}"`);
        if (n.body !== want) bad.push(`${n.id} day ${day} body`);
        if (n.largeBody !== undefined && n.largeBody !== want) bad.push(`${n.id} largeBody`);
    }
    const named = list.filter((n) => A_DAYS.includes(istDay(n.schedule?.at)));
    check(`${l}: the 14-day batch, each the quote of its IST date with the card's title (${list.length} scheduled, ${named.length} on his days with his name)`, list.length >= 13 && bad.length === 0 && named.length >= 1 && named.every((n) => n.body.endsWith(`\n${textFor(istDay(n.schedule.at), l).by}`)), bad.slice(0, 3).join('; '));
    const n = named[0];
    if (!n) continue;
    for (const night of ['no', 'yes']) {
        adb('shell', 'cmd', 'uimode', 'night', night); await sleep(1500);
        const id = 990100 + i * 2 + (night === 'yes' ? 1 : 0);
        await s.evaluate(`(async () => { const LN = window.Capacitor.Plugins.LocalNotifications; await LN.schedule({ notifications: [{ id: ${id}, title: ${JSON.stringify(n.title)}, body: ${JSON.stringify(n.body)}, largeBody: ${JSON.stringify(n.body)}, schedule: { at: new Date(Date.now() + 2500), allowWhileIdle: true } }] }); return true; })()`);
        await sleep(5000);
        adb('shell', 'cmd', 'statusbar', 'expand-notifications'); await sleep(2500);
        adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
        const xml = adb('shell', 'cat', '/sdcard/ui.xml');
        const name = `Q-notification-${l}-system-${night === 'yes' ? 'dark' : 'light'}`;
        shot(name);
        const by = textFor(istDay(n.schedule.at), l).by;
        check(`${name}: title, the quote and the name "${by}" visible in the shade`, xml.includes(loc[l].quote.dailyTitle) && xml.includes(by) && xml.includes('“'), '');
        adb('shell', 'cmd', 'statusbar', 'collapse'); await sleep(800);
        await s.evaluate(`window.Capacitor.Plugins.LocalNotifications.cancel({ notifications: [{ id: ${id} }] })`).catch(() => {});
    }
}

// ── restore the app and the device ──
s = await reloadWith(s, `const st = JSON.parse(localStorage.getItem('settings-storage') || '{}'); st.state = { ...(st.state || {}), darkMode: ${before.st.darkMode !== false}, language: ${JSON.stringify(before.st.language || before.lang || 'en')} }; localStorage.setItem('settings-storage', JSON.stringify(st)); localStorage.setItem('language', ${JSON.stringify(before.lang || before.st.language || 'en')})`);
adb('shell', 'cmd', 'uimode', 'night', 'no');
adb('shell', 'wm', 'density', oldDensity || 'reset');
if (dateSet) { adb('shell', 'cmd', 'alarm', 'set-time', String(Date.now())); adb('shell', 'settings', 'put', 'global', 'auto_time', '1'); }
s.close();
console.log(`screenshots: ${OUT}`);
process.exit(summary() ? 1 : 0);
