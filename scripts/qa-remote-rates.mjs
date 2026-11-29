// QA audit: the government-notified rates and the gold reference price in public/config.json → "rates",
// and the app's handling of the remote copy (src/data/liveRates.ts, src/hooks/useLiveRates.ts).
//   node scripts/qa-remote-rates.mjs
// Checks: the file holds only government rates, the official CPI inflation (MoSPI) and the gold price (no bank or lender rates, no repo
// rate, no "typical range", no rate notes: owner's decision, 27 Nov 2026); a missing, malformed or older
// remote copy falls back to the built-in values group by group; offline / failed fetches use the
// built-in values; the screens read the live values; the host still serves config.json with CORS and a
// 5-minute cache; the dates make sense (the quarter has not expired).
// An RBI repo-rate change needs no edit anywhere: nothing in the app or the website states it.
import fs from 'node:fs';
import { buildSync } from 'esbuild';

let passed = 0, failed = 0;
const check = (label, ok, detail = '') => {
    ok ? passed++ : failed++;
    console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  [${detail}]` : ''}`);
};
const bundle = (contents, tag) => {
    // The tag must survive bundling (comments are stripped) so each case gets its own module instance.
    const out = buildSync({ stdin: { contents: `${contents}\nexport const caseTag = ${JSON.stringify(tag)};`, resolveDir: process.cwd(), sourcefile: 'entry.ts', loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error' });
    return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};
const L = await bundle("export * from './src/data/liveRates.ts';", 'liveRates');
const config = JSON.parse(fs.readFileSync('public/config.json', 'utf8'));
const R = config.rates;
const clone = () => JSON.parse(JSON.stringify(R));
const src = (p) => fs.readFileSync(p, 'utf8');
const LOCALES = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];

console.log('\n1. public/config.json → rates: government rates, the official CPI inflation and the gold reference price only');
check('the "rates" block has exactly ratesUpdated, gold, inflation, epf and smallSavings', !!R && JSON.stringify(Object.keys(R).sort()) === JSON.stringify(['epf', 'gold', 'inflation', 'ratesUpdated', 'smallSavings']), R ? Object.keys(R).join(', ') : 'missing');
const raw = src('public/config.json');
check('no bank or lender rate, repo rate, rate range or rate note anywhere in config.json', !/"(repo|ranges|notes|homeLoan\w*|carLoan\w*|personalLoan\w*|fd\w*|mclr\w*|eblr\w*)"\s*:/i.test(raw) && !/\b(SBI|HDFC|ICICI|Axis|Kotak|PNB|Bajaj|NBFC|MCLR|EBLR|repo)\b/i.test(raw), (raw.match(/\b(SBI|HDFC|ICICI|Axis|Kotak|PNB|Bajaj|NBFC|MCLR|EBLR|repo)\b/i) || [''])[0]);
const self = L.parseRates(R, R);
check('the file passes the app\'s own validation with nothing rejected', self.source === 'remote' && self.fallbacks.length === 0, self.fallbacks.join(', '));
check('ratesUpdated is a real date, not in the future', L.isIsoDate(R.ratesUpdated) && R.ratesUpdated <= new Date(Date.now() + 864e5).toISOString().slice(0, 10), R.ratesUpdated);
check('gold price date is on or before ratesUpdated, and its source is named', R.gold.date <= R.ratesUpdated && /IBJA/.test(R.gold.source), `${R.gold.date} / ${R.ratesUpdated} / ${R.gold.source}`);
check('inflation: MoSPI CPI, released after the month it is for and on or before ratesUpdated, the next release still ahead of ratesUpdated', L.validInflation(R.inflation) && /MoSPI/.test(R.inflation.source) && R.inflation.releasedOn <= R.ratesUpdated && (!R.inflation.nextRelease || R.inflation.nextRelease > R.ratesUpdated), `${R.inflation.cpi}% for ${R.inflation.month}, released ${R.inflation.releasedOn}, next ${R.inflation.nextRelease}`);
check('EPF: the rate EPFO set for a financial year (FY like 2025-26), source EPFO', L.validEpf(R.epf) && /EPFO/.test(R.epf.source), R.epf ? `${R.epf.rate}% for FY ${R.epf.fy}` : 'missing');
check('the small-savings quarter has not expired (validTill ≥ ratesUpdated)', R.smallSavings.validTill >= R.ratesUpdated, `${R.smallSavings.label}, valid till ${R.smallSavings.validTill}`);
check(`small savings: all ${L.SMALL_SAVINGS_KEYS.length} government rates present`, L.validSmallSavings(R.smallSavings));

console.log('\n2. A missing or malformed remote copy falls back to the built-in values');
const whole = [['missing (offline)', undefined], ['null', null], ['a string', 'rates'], ['an array', []], ['no ratesUpdated', { ...clone(), ratesUpdated: undefined }],
    ['an impossible date (30 Feb)', { ...clone(), ratesUpdated: '2027-02-30' }], ['older than this build', { ...clone(), ratesUpdated: '2026-01-01' }]];
for (const [label, remote] of whole) {
    const r = L.parseRates(remote, R);
    check(`whole file ${label} → built-in values`, r.source === 'built-in' && r.rates === R);
}
const groupCase = (label, mutate, group) => {
    const remote = clone(); remote.ratesUpdated = '2099-01-01'; remote.smallSavings.rates.ppf = 7.3; remote.gold.rate24k = 13000; remote.inflation.cpi = 5.5; remote.epf.rate = 8.5;
    mutate(remote);
    const r = L.parseRates(remote, R);
    const others = ['gold', 'inflation', 'epf', 'smallSavings'].filter((g) => g !== group);
    const othersRemote = others.every((g) => JSON.stringify(r.rates[g]) === JSON.stringify(remote[g]));
    check(`${label} → ${group} built-in, the rest still remote`, r.source === 'remote' && JSON.stringify(r.rates[group]) === JSON.stringify(R[group]) && othersRemote && r.fallbacks.includes(group), r.fallbacks.join(','));
};
groupCase('gold rate as a string "12495"', (x) => { x.gold.rate24k = '12495'; }, 'gold');
groupCase('gold rate negative', (x) => { x.gold.rate24k = -1; }, 'gold');
groupCase('gold rate NaN (null in JSON)', (x) => { x.gold.rate24k = null; }, 'gold');
groupCase('gold rate absurd (₹1 crore a gram)', (x) => { x.gold.rate24k = 1e7; }, 'gold');
groupCase('gold date malformed (23/11/2026)', (x) => { x.gold.date = '23/11/2026'; }, 'gold');
groupCase('gold 916 rate above the 24K rate', (x) => { x.gold.rate916 = 99999; }, 'gold');
groupCase('gold group missing', (x) => { delete x.gold; }, 'gold');
groupCase('inflation as a string "6.09"', (x) => { x.inflation.cpi = '6.09'; }, 'inflation');
groupCase('inflation of 609 (typo for 6.09)', (x) => { x.inflation.cpi = 609; }, 'inflation');
groupCase('inflation month malformed (Oct 2026)', (x) => { x.inflation.month = 'Oct 2026'; }, 'inflation');
groupCase('inflation released before the month it is for', (x) => { x.inflation.releasedOn = '2026-09-12'; }, 'inflation');
groupCase('inflation group missing (a file from before 29 Nov 2026)', (x) => { delete x.inflation; }, 'inflation');
groupCase('EPF rate as a string "8.25"', (x) => { x.epf.rate = '8.25'; }, 'epf');
groupCase('EPF rate of 825 (typo for 8.25)', (x) => { x.epf.rate = 825; }, 'epf');
groupCase('EPF year malformed (2025-27)', (x) => { x.epf.fy = '2025-27'; }, 'epf');
groupCase('EPF group missing (a file from before 29 Nov 2026)', (x) => { delete x.epf; }, 'epf');
groupCase('one small-savings rate missing (ssy)', (x) => { delete x.smallSavings.rates.ssy; }, 'smallSavings');
groupCase('a small-savings rate of 71 (typo for 7.1)', (x) => { x.smallSavings.rates.ppf = 71; }, 'smallSavings');
groupCase('KVP months not a whole number (115.5)', (x) => { x.smallSavings.rates.kvpMaturityMonths = 115.5; }, 'smallSavings');
groupCase('quarter label missing', (x) => { delete x.smallSavings.label; }, 'smallSavings');
{
    // A file that still carries the old bank-rate fields (or anything else): they are simply not read.
    const remote = { ...clone(), ratesUpdated: '2099-01-01', repo: { rate: 6.25, date: '2099-01-01', nextMeeting: '2099-02-01' }, ranges: { homeLoan: '8–10%' }, notes: { en: { homeLoanBody: 'Some bank: 8.25%' } }, anythingElse: '<b>x</b>' };
    remote.gold.rate24k = 13111;
    const r = L.parseRates(remote, R);
    check('a remote file with repo, ranges or notes fields → those are ignored, gold and small savings still read', r.source === 'remote' && r.fallbacks.length === 0 && r.rates.gold.rate24k === 13111 && JSON.stringify(Object.keys(r.rates).sort()) === JSON.stringify(['epf', 'gold', 'inflation', 'ratesUpdated', 'smallSavings']), Object.keys(r.rates).join(', '));
}

console.log('\n3. Offline and failed fetches use the built-in values (RemoteConfigService + parseRates)');
const run = async (tag, fetchImpl) => {
    globalThis.fetch = fetchImpl;
    const m = await bundle("import { RemoteConfigService } from './src/services/remoteConfig.service.ts';\nimport { parseRates } from './src/data/liveRates.ts';\nexport const run = async () => parseRates((await RemoteConfigService.getConfig()).rates);", tag);
    return m.run();
};
const ok = (body) => async () => ({ ok: true, status: 200, json: async () => body });
const offline = await run('offline', async () => { throw new TypeError('Failed to fetch'); });
check('no network (both hosts fail) → built-in rates', offline.source === 'built-in' && offline.rates.ratesUpdated === R.ratesUpdated);
const http500 = await run('500', async () => ({ ok: false, status: 500, json: async () => ({}) }));
check('server error 500 → built-in rates', http500.source === 'built-in');
const oldApp = await run('no-rates', ok({ ...config, rates: undefined }));
check('config.json without a rates block (an older file) → built-in rates', oldApp.source === 'built-in');
const good = await run('remote', ok({ ...config, rates: { ...clone(), ratesUpdated: '2099-01-01', gold: { ...R.gold, rate24k: 13111 } } }));
check('online with a newer valid file → the remote rates are used', good.source === 'remote' && good.rates.gold.rate24k === 13111);
const badGold = await run('bad-gold', ok({ ...config, rates: { ...clone(), ratesUpdated: '2099-01-01', gold: { rate24k: 'abc' } } }));
check('online with a malformed gold value → built-in gold, nothing crashes', badGold.source === 'remote' && badGold.rates.gold.rate24k === R.gold.rate24k);

console.log('\n4. The app reads the live values; bank rates are gone; the host serves the file as before');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.(ts|tsx)$/.test(e.name) ? [`${d}/${e.name}`] : []));
const appFiles = ['src/pages', 'src/components', 'src/services', 'src/utils', 'src/hooks', 'src/data', 'src/context'].flatMap(walk);
const stale = appFiles.filter((f) => !f.startsWith('src/data/') && /SMALL_SAVINGS\.|DEFAULT_GOLD_RATE_24K|13600/.test(src(f)));
check('no app screen uses the built-in SMALL_SAVINGS or a hard-coded gold price (they use useLiveRates)', stale.length === 0, stale.join(', '));
const gold = src('src/pages/GoldLoanCalculator.tsx');
check('gold calculator: default price from rates.gold, with its date and source shown', /useLiveDefault\(liveRates\.gold\.rate24k\)/.test(gold) && /rateSourceHelper/.test(gold));
const hike = src('src/pages/SalaryHikeCalculator.tsx');
check('salary hike: inflation is an editable field that starts at rates.inflation.cpi, labelled with its month; no fixed figure in the screen', /useLiveDefault\(liveRates\.inflation\.cpi\)/.test(hike) && /sh\.inflationCpiAsOf/.test(hike) && !/INDIA_INFLATION|= 4\.8\b/.test(hike));
const epfPage = src('src/pages/EPFCalculator.tsx');
check('EPF: the rate field starts at rates.epf.rate and the note names that rate and its year; no fixed rate in the screen', /useLiveDefault\(liveRates\.epf\.rate\)/.test(epfPage) && /epf\.rateNote/.test(epfPage) && !/useState\(8\.25\)/.test(epfPage));
const epfNote = LOCALES.filter((l) => { const s = JSON.parse(src(`src/locales/${l}.json`)).epf?.rateNote || ''; return !/\{\{rate\}\}/.test(s) || !/\{\{fy\}\}/.test(s); });
check('EPF rate note names the rate and its year in all 6 languages', epfNote.length === 0, epfNote.join(', '));
const cpiLabel = LOCALES.filter((l) => !/\{\{date\}\}/.test(JSON.parse(src(`src/locales/${l}.json`)).sh?.inflationCpiAsOf || ''));
check('"Inflation (CPI), as of {{date}}" in all 6 languages', cpiLabel.length === 0, cpiLabel.join(', '));
const goldHelper = LOCALES.filter((l) => { const s = JSON.parse(src(`src/locales/${l}.json`)).goldLoan?.rateSourceHelper || ''; return !/\{\{rate\}\}/.test(s) || !/\{\{date\}\}/.test(s); });
check('gold price helper names the price and its date in all 6 languages', goldHelper.length === 0, goldHelper.join(', '));
const asOf = ['KVPCalculator', 'NSCCalculator', 'POMISCalculator', 'SCSSCalculator', 'SSYCalculator', 'AdvancedPPFCalculator', 'POTDCalculator'].filter((p) => !src(`src/pages/${p}.tsx`).includes('<RatesAsOf'));
check('"Rates as of" shown on the government small-savings calculators', asOf.length === 0, asOf.join(', '));
check('App starts the live rates at launch', /startLiveRates\(\)/.test(src('src/App.tsx')));
// Bank and lender rates: none in the code that reads rates, none on the calculators.
check('the rate-notes card is gone (no RateContextNote component)', !fs.existsSync('src/components/RateContextNote.tsx') && appFiles.every((f) => !/RateContextNote/.test(src(f))));
const bankRateCode = appFiles.filter((f) => /useTypicalRange|typicalRange\(|noteText\(|getLoanRateInsight|RATE_CONTEXT\b|rates\.repo\b|\.repoRate\b|LOAN_CIBIL_RATES|getSuggestedRate|rateFor\(/.test(src(f)));
check('no "typical range", rate note, repo rate or CIBIL-score rate in the app code', bankRateCode.length === 0, bankRateCode.join(', '));
const live = src('src/data/liveRates.ts');
check('liveRates.ts reads only gold, inflation and small savings', !/repo:|ranges:|notes:/.test(live.replace(/\/\*[\s\S]*?\*\//g, '')));
const helperUsers = { EMICalculator: 'rates.enterLoanRate', AdvancedMortgageCalculator: 'rates.enterLoanRate', TwoWheelerLoanCalculator: 'rates.enterLoanRate', GoldLoanCalculator: 'rates.enterLoanRate', FDCalculator: 'rates.enterDepositRate', RDCalculator: 'rates.enterDepositRate' };
const noHelper = Object.entries(helperUsers).filter(([p, k]) => !src(`src/pages/${p}.tsx`).includes(`'${k}'`)).map(([p]) => p);
check('the neutral "enter the rate your bank has offered" line is under the rate field of every loan and deposit calculator', noHelper.length === 0, noHelper.join(', '));
const helperKeys = LOCALES.flatMap((l) => ['enterLoanRate', 'enterDepositRate', 'enterCardRate', 'enterOdRate'].filter((k) => !(JSON.parse(src(`src/locales/${l}.json`)).rates?.[k] || '').trim()).map((k) => `${l}.${k}`));
check('the helper lines exist in all 6 languages', helperKeys.length === 0, helperKeys.join(', '));
const oldKeys = LOCALES.flatMap((l) => { const j = JSON.parse(src(`src/locales/${l}.json`)); return [['rates', 'typicalRange'], ['loanUi', 'typicalRange'], ['saveUi', 'typicalRange'], ['goldLoan', 'rateRangeHint'], ['goldLoan', 'cibilSuggestedRate']].filter(([a, b]) => j[a]?.[b] !== undefined).map(([a, b]) => `${l}.${a}.${b}`).concat('rateCtx' in j ? [`${l}.rateCtx`] : []); });
check('the old rate-range and rate-note strings are gone from all 6 languages', oldKeys.length === 0, oldKeys.slice(0, 8).join(', '));
const asOfKey = LOCALES.filter((l) => !/\{\{date\}\}/.test(JSON.parse(src(`src/locales/${l}.json`)).rates?.asOf || ''));
check('"Rates as of {{date}}" in all 6 languages', asOfKey.length === 0, asOfKey.join(', '));
const svc = src('src/services/remoteConfig.service.ts');
check('the app still asks www first, then the apex, with a 5 s timeout', /'https:\/\/www\.fincalix\.com\/config\.json',\s*'https:\/\/fincalix\.com\/config\.json'/.test(svc) && /setTimeout\(\(\) => controller\.abort\(\), 5000\)/.test(svc));
const hdr = (JSON.parse(src('vercel.json')).headers || []).find((h) => h.source === '/config.json');
const hv = (k) => hdr?.headers.find((x) => x.key === k)?.value;
check('the host serves /config.json with Access-Control-Allow-Origin * and a 5-minute cache (unchanged)', hv('Access-Control-Allow-Origin') === '*' && hv('Cache-Control') === 'public, max-age=300, must-revalidate');
check('latestVersion is not touched by this file (update prompts are a separate decision)', typeof config.latestVersion === 'string');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
