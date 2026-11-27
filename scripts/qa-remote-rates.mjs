// QA audit: the rates in public/config.json → "rates" (gold, repo, small savings, bank-rate notes) and the
// app's handling of the remote copy (src/data/liveRates.ts, src/hooks/useLiveRates.ts).
//   node scripts/qa-remote-rates.mjs
// Checks: the file is complete and valid in all 6 languages; a missing, malformed or older remote copy
// falls back to the built-in values (group by group, note by note); offline / failed fetches use the
// built-in values; the screens read the live values; the host still serves config.json with CORS and a
// 5-minute cache; the dates make sense (the quarter has not expired).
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
const LANGS = L.RATE_LANGS;

console.log('\n1. public/config.json → rates is complete and valid');
check('config.json has a "rates" block with ratesUpdated, gold, repo, smallSavings, notes', !!R && ['ratesUpdated', 'gold', 'repo', 'smallSavings', 'notes'].every((k) => k in R));
const self = L.parseRates(R, R);
check('the file passes the app\'s own validation with nothing rejected', self.source === 'remote' && self.fallbacks.length === 0, self.fallbacks.join(', '));
check('ratesUpdated is a real date, not in the future', L.isIsoDate(R.ratesUpdated) && R.ratesUpdated <= new Date(Date.now() + 864e5).toISOString().slice(0, 10), R.ratesUpdated);
check('gold rate date is on or before ratesUpdated', R.gold.date <= R.ratesUpdated, `${R.gold.date} / ${R.ratesUpdated}`);
check('the small-savings quarter has not expired (validTill ≥ ratesUpdated)', R.smallSavings.validTill >= R.ratesUpdated, `${R.smallSavings.label}, valid till ${R.smallSavings.validTill}`);
const missingNotes = LANGS.flatMap((l) => L.NOTE_KEYS.filter((k) => !L.validNote(R.notes?.[l]?.[k])).map((k) => `${l}.${k}`));
check(`notes: all ${L.NOTE_KEYS.length} notes in all ${LANGS.length} languages, plain text`, missingNotes.length === 0, missingNotes.slice(0, 8).join(', '));
const repoStr = R.repo.rate.toFixed(2);
const repoMiss = LANGS.flatMap((l) => ['homeLoanBody', 'mclrWarning', 'repoStable', 'rateHoldGeneral'].filter((k) => !(R.notes[l]?.[k] || '').includes(repoStr)).map((k) => `${l}.${k}`));
check(`notes agree with the repo rate (${repoStr}%) in every language`, repoMiss.length === 0, repoMiss.slice(0, 8).join(', '));
const ss = R.smallSavings.rates;
const fdMiss = LANGS.filter((l) => !(R.notes[l]?.fdBody || '').includes(`${ss.nsc}%`) || !(R.notes[l]?.fdBody || '').includes(`${ss.scss}%`));
check(`FD note agrees with the small-savings rates (NSC ${ss.nsc}%, SCSS ${ss.scss}%) in every language`, fdMiss.length === 0, fdMiss.join(', '));
check('no dash used as punctuation in any note', LANGS.every((l) => L.NOTE_KEYS.every((k) => !/—|\s–\s|\s-\s/.test(R.notes[l]?.[k] || ''))));
check('mclrWarning keeps its {{rate}} placeholder in every language', LANGS.every((l) => /\{\{rate\}\}/.test(R.notes[l].mclrWarning)));
check(`typical ranges: all ${L.RANGE_KEYS.length} calculators, each written like "7.5–9.5%" (low below high)`, L.validRanges(R.ranges), JSON.stringify(R.ranges));
{
    const band = (s) => /^([\d.]+)[–-]([\d.]+)%$/.exec(s).slice(1).map(Number);
    const [fdLo, fdHi] = band(R.ranges.fd);
    check('FD range agrees with the FD note', (R.notes.en.fdBody || '').includes(`${fdLo.toFixed(1)}–${fdHi.toFixed(1)}%`), R.ranges.fd);
    check('personal-loan range agrees with the personal-loan note', (R.notes.en.personalLoanBody || '').includes(R.ranges.personalLoan), R.ranges.personalLoan);
    check('home-loan range starts above the repo rate by a normal spread', band(R.ranges.homeLoan)[0] >= R.repo.rate + 1 && band(R.ranges.homeLoan)[0] <= R.repo.rate + 3.5, R.ranges.homeLoan);
}

console.log('\n2. A missing or malformed remote copy falls back to the built-in values');
const whole = [['missing (offline)', undefined], ['null', null], ['a string', 'rates'], ['an array', []], ['no ratesUpdated', { ...clone(), ratesUpdated: undefined }],
    ['an impossible date (30 Feb)', { ...clone(), ratesUpdated: '2027-02-30' }], ['older than this build', { ...clone(), ratesUpdated: '2026-01-01' }]];
for (const [label, remote] of whole) {
    const r = L.parseRates(remote, R);
    check(`whole file ${label} → built-in values`, r.source === 'built-in' && r.rates === R);
}
const groupCase = (label, mutate, group) => {
    const remote = clone(); remote.ratesUpdated = '2099-01-01'; remote.repo.rate = 6.25; remote.smallSavings.rates.ppf = 7.3; remote.gold.rate24k = 13000;
    mutate(remote);
    const r = L.parseRates(remote, R);
    const others = ['gold', 'repo', 'smallSavings'].filter((g) => g !== group);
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
groupCase('repo rate 0', (x) => { x.repo.rate = 0; }, 'repo');
groupCase('repo next meeting not a date', (x) => { x.repo.nextMeeting = '2–4 Dec'; }, 'repo');
groupCase('one small-savings rate missing (ssy)', (x) => { delete x.smallSavings.rates.ssy; }, 'smallSavings');
groupCase('a small-savings rate of 71 (typo for 7.1)', (x) => { x.smallSavings.rates.ppf = 71; }, 'smallSavings');
groupCase('KVP months not a whole number (115.5)', (x) => { x.smallSavings.rates.kvpMaturityMonths = 115.5; }, 'smallSavings');
groupCase('quarter label missing', (x) => { delete x.smallSavings.label; }, 'smallSavings');
// Typical ranges: one bad or missing range → all ranges built-in, the numbers still remote.
for (const [label, mutate] of [
    ['ranges missing (a file from before build 24)', (x) => { delete x.ranges; }],
    ['one range missing (rd)', (x) => { delete x.ranges.rd; }],
    ['a range without % ("8-14")', (x) => { x.ranges.goldLoan = '8-14'; }],
    ['a range the wrong way round ("14–8%")', (x) => { x.ranges.carLoan = '14–8%'; }],
    ['a range with markup', (x) => { x.ranges.fd = '<b>6–7%</b>'; }],
    ['a range of 60–90%', (x) => { x.ranges.personalLoan = '60–90%'; }],
]) {
    const remote = clone(); remote.ratesUpdated = '2099-01-01'; remote.repo.rate = 6.25; remote.ranges = { ...remote.ranges, homeLoan: '8.25–10.25%' };
    mutate(remote);
    const r = L.parseRates(remote, R);
    check(`${label} → ranges built-in, the rest still remote`, r.source === 'remote' && JSON.stringify(r.rates.ranges) === JSON.stringify(R.ranges) && r.rates.repo.rate === 6.25 && r.fallbacks.includes('ranges'), r.fallbacks.join(','));
}
{
    const remote = clone(); remote.ratesUpdated = '2099-01-01'; remote.ranges = { ...remote.ranges, homeLoan: '8.25–10.25%' };
    const r = L.parseRates(remote, R);
    check('valid newer ranges → the remote ranges are used, with the remote date', r.rates.ranges.homeLoan === '8.25–10.25%' && r.rates.ratesUpdated === '2099-01-01' && r.fallbacks.length === 0);
}
{
    const remote = clone(); remote.ratesUpdated = '2099-01-01';
    remote.notes.te.fdBody = 42; remote.notes.hi.goldLoanBody = '<b>Gold</b>'; remote.notes.ta.carLoanBody = ''; remote.notes.kn.repoStable = 'Repo {{repo}}%'; delete remote.notes.ml;
    remote.notes.en.fdTitle = 'FD rates (new)';
    const r = L.parseRates(remote, R);
    check('a bad note (number, markup, empty, unknown placeholder) → that note built-in, the rest remote',
        r.rates.notes.te.fdBody === R.notes.te.fdBody && r.rates.notes.hi.goldLoanBody === R.notes.hi.goldLoanBody && r.rates.notes.ta.carLoanBody === R.notes.ta.carLoanBody
        && r.rates.notes.kn.repoStable === R.notes.kn.repoStable && r.rates.notes.en.fdTitle === 'FD rates (new)', r.fallbacks.filter((f) => f.startsWith('notes')).join(','));
    check('a language missing from the remote notes → that language built-in', JSON.stringify(r.rates.notes.ml) === JSON.stringify(R.notes.ml));
    const r2 = L.parseRates({ ...clone(), ratesUpdated: '2099-01-01', notes: 'none' }, R);
    check('notes block malformed → all notes built-in, numbers still remote', JSON.stringify(r2.rates.notes) === JSON.stringify(R.notes) && r2.source === 'remote');
}
check('noteText: an unknown language shows English; {{rate}} is filled in', L.noteText(R, 'fr', 'fdTitle') === R.notes.en.fdTitle && L.noteText(R, 'te', 'mclrWarning', { rate: 9.8 }).includes('9.8') && !L.noteText(R, 'te', 'mclrWarning', { rate: 9.8 }).includes('{{'));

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

console.log('\n4. The app reads the live values; the host serves the file as before');
const src = (p) => fs.readFileSync(p, 'utf8');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.(ts|tsx)$/.test(e.name) ? [`${d}/${e.name}`] : []));
const appFiles = ['src/pages', 'src/components', 'src/services', 'src/utils', 'src/hooks'].flatMap(walk);
const stale = appFiles.filter((f) => /SMALL_SAVINGS\.|DEFAULT_GOLD_RATE_24K|13600/.test(src(f)));
check('no app screen uses the built-in SMALL_SAVINGS or a hard-coded gold price (they use useLiveRates)', stale.length === 0, stale.join(', '));
check('gold calculator: default from rates.gold, helper shows the rate and its date', /useLiveDefault\(liveRates\.gold\.rate24k\)/.test(src('src/pages/GoldLoanCalculator.tsx')) && /rateSourceHelper', \{ rate: liveRates\.gold\.rate24k/.test(src('src/pages/GoldLoanCalculator.tsx')));
check('rate notes come from rates.notes with "Rates as of"', /noteText\(rates, lang, ctx\.body\)/.test(src('src/components/RateContextNote.tsx')) && /<RatesAsOf \/>/.test(src('src/components/RateContextNote.tsx')));
const asOf = ['KVPCalculator', 'NSCCalculator', 'POMISCalculator', 'SCSSCalculator', 'SSYCalculator', 'AdvancedPPFCalculator', 'POTDCalculator', 'LoanDetail'].filter((p) => !src(`src/pages/${p}.tsx`).includes('<RatesAsOf'));
check('"Rates as of" shown on the small-savings calculators and the loan tracker insight', asOf.length === 0, asOf.join(', '));
check('App starts the live rates at launch', /startLiveRates\(\)/.test(src('src/App.tsx')));
// "Typical range" under an interest-rate input: from rates.ranges with the ratesUpdated date, never a typed month.
const rangeUsers = { EMICalculator: /useTypicalRange\(loanType === 'Car Loan' \? 'carLoan'/, AdvancedMortgageCalculator: /useTypicalRange\('homeLoan'\)/, TwoWheelerLoanCalculator: /useTypicalRange\('twoWheelerLoan'\)/, GoldLoanCalculator: /useTypicalRange\('goldLoan'\)/, FDCalculator: /useTypicalRange\('fd'\)/, RDCalculator: /useTypicalRange\('rd'\)/ };
const noRange = Object.entries(rangeUsers).filter(([p, re]) => !re.test(src(`src/pages/${p}.tsx`))).map(([p]) => p);
check('typical range on the loan, FD and RD calculators comes from rates.ranges', noRange.length === 0, noRange.join(', '));
const typedMonth = appFiles.filter((f) => /typicalRange\(\s*'|monthYearUI\(\s*20\d\d|'(?:saveUi|loanUi)\.typicalRange'|goldLoan\.rateRangeHint/.test(src(f)));
check('no calculator shows a rate range with a typed month ("Apr 2026", "Jul 2026")', typedMonth.length === 0, typedMonth.join(', '));
check('useTypicalRange shows the range with the ratesUpdated date', /rates\.ranges\[key\]/.test(src('src/hooks/useLiveRates.ts')) && /formatDateUI\(rates\.ratesUpdated/.test(src('src/hooks/useLiveRates.ts')));
const rangeKey = ['en', 'hi', 'te', 'ta', 'kn', 'ml'].filter((l) => { const s = JSON.parse(src(`src/locales/${l}.json`)).rates?.typicalRange || ''; return !/\{\{range\}\}/.test(s) || !/\{\{date\}\}/.test(s); });
check('"Typical range {{range}} (as of {{date}})" in all 6 languages', rangeKey.length === 0, rangeKey.join(', '));
const locales = ['en', 'hi', 'te', 'ta', 'kn', 'ml'].filter((l) => 'rateCtx' in JSON.parse(src(`src/locales/${l}.json`)));
check('the notes are not duplicated in the locale files (rateCtx removed)', locales.length === 0, locales.join(', '));
const asOfKey = ['en', 'hi', 'te', 'ta', 'kn', 'ml'].filter((l) => !/\{\{date\}\}/.test(JSON.parse(src(`src/locales/${l}.json`)).rates?.asOf || ''));
check('"Rates as of {{date}}" in all 6 languages', asOfKey.length === 0, asOfKey.join(', '));
const svc = src('src/services/remoteConfig.service.ts');
check('the app still asks www first, then the apex, with a 5 s timeout', /'https:\/\/www\.fincalix\.com\/config\.json',\s*'https:\/\/fincalix\.com\/config\.json'/.test(svc) && /setTimeout\(\(\) => controller\.abort\(\), 5000\)/.test(svc));
const hdr = (JSON.parse(src('vercel.json')).headers || []).find((h) => h.source === '/config.json');
const hv = (k) => hdr?.headers.find((x) => x.key === k)?.value;
check('the host serves /config.json with Access-Control-Allow-Origin * and a 5-minute cache (unchanged)', hv('Access-Control-Allow-Origin') === '*' && hv('Cache-Control') === 'public, max-age=300, must-revalidate');
check('latestVersion is not touched by this file (update prompts are a separate decision)', typeof config.latestVersion === 'string');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
