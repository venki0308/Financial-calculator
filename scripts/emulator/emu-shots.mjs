// A few screenshots of screens after the bank-rate removal (current language and theme of the emulator app).
// usage: EMU_OUT=<dir> node scripts/emulator/emu-shots.mjs
import { connect, go, shot, sleep, launch, stop, acceptDisclaimer } from './emu-lib.mjs';
stop(); launch(); await sleep(8000);
const s = await connect();
await acceptDisclaimer(s);
const lang = await s.evaluate('localStorage.getItem("language") || "en"');
const scrollTo = (sel) => s.evaluate(`(async () => { const e = document.querySelector(${JSON.stringify(sel)}); if (e) { e.scrollIntoView({ block: 'center' }); } await new Promise(r => setTimeout(r, 600)); return !!e; })()`);
for (const [route, name, sel] of [['/calculator/home-loan', 'home-loan-rate', 'input'], ['/gold-loan', 'gold-loan', 'input'], ['/two-wheeler-loan', 'two-wheeler', '[data-tracker-card]'], ['/cibil-score', 'cibil-score', 'h1'], ['/calculator/fixed-deposit', 'fd', 'input'], ['/expenses/credit-cards/add', 'card-add', 'input']]) {
    await go(s, route); await sleep(2500);
    if (name === 'home-loan-rate') await s.evaluate(`(async () => { const c = document.querySelector('[data-tracker-card]'); c.scrollIntoView({ block: 'end' }); await new Promise(r => setTimeout(r, 600)); return true; })()`);
    else if (name === 'two-wheeler') await scrollTo(sel);
    shot(`B-${lang}-${name}`);
}
s.close();
console.log('shots done', lang);
