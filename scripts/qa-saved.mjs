#!/usr/bin/env node
// QA audit: saved calculations and history entries are tied to their calculator by a fixed id.
//   node scripts/qa-saved.mjs
// Checks:
//   1. Every tool in the registry has a unique fixed id (src/data/calculatorList.ts).
//   2. The start-up migration (src/utils/savedCalcMigration.ts) gives an id to an entry saved by an
//      older build under any name it used: English names, short codes, and the translated names in all
//      six languages (as released in build 24 and as today); it keeps entries it cannot map, never
//      deletes one, and running it twice changes nothing.
//   3. No screen stores a translated name (`calculatorType: t(`), the store fills in the id of the
//      screen an entry was written on, and the Saved and History screens open `?saved=<id>`.
//   4. The generated name list is up to date (scripts/gen-saved-type-names.mjs --check).
// Reopening with every input filled is checked on the screens by scripts/qa-meaning.mjs (cases with
// `seed`, `?saved=<id>`, `fields` and `reload`).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { buildSync } from 'esbuild';

let passed = 0, failed = 0;
const check = (label, ok, detail = '') => { ok ? passed++ : failed++; console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  [${String(detail).slice(0, 600)}]` : ''}`); };
const LANGS = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];

// The migration module with its imports, run in node.
const out = buildSync({
    stdin: { contents: "export * from './src/utils/savedCalcMigration.ts'; export { allCalcs, appTools } from './src/data/calculatorList.ts'; export { useCalculatorStore } from './src/store/useCalculatorStore.ts'; export { useLiveStatusStore } from './src/store/useLiveStatusStore.ts'; export { markReopened } from './src/utils/reopenQuiet.ts'; export { oldEntryMissesInputs } from './src/utils/oldEntryInputs.ts'; export { savedLoanProfile } from './src/utils/trackerSave.ts';", resolveDir: process.cwd(), sourcefile: 'entry.ts', loader: 'ts' },
    bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error', packages: 'external',
    loader: { '.svg': 'empty', '.png': 'empty', '.css': 'empty' },
    define: { 'import.meta.env': JSON.stringify({ DEV: false, PROD: true, MODE: 'production' }) },
});
// The store persists to localStorage: an in-memory one stands in for the phone's.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear(), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
// Written next to node_modules so the packages it leaves out (React, icons, analytics) resolve.
const BUNDLE = path.join('node_modules', '.cache', 'qa-saved', 'bundle.mjs');
fs.mkdirSync(path.dirname(BUNDLE), { recursive: true });
fs.writeFileSync(BUNDLE, out.outputFiles[0].text);
const M = await import(pathToFileURL(path.resolve(BUNDLE)).href).catch((err) => { console.log(`  ✗ the migration module loads in node  [${String(err.message || err).slice(0, 300)}]`); process.exit(1); });

console.log('\n1. Fixed tool ids');
const tools = [...M.allCalcs, ...M.appTools];
const ids = tools.map((t) => t.id);
check(`every one of the ${tools.length} tools has an id`, ids.every((i) => typeof i === 'string' && /^[a-z0-9-]+$/.test(i)), ids.filter((i) => !/^[a-z0-9-]+$/.test(String(i))).join(', '));
check('no two tools share an id', new Set(ids).size === ids.length, ids.filter((i, n) => ids.indexOf(i) !== n).join(', '));

console.log('\n2. Migration of entries saved by older builds');
const entry = (calculatorType, extra = {}) => ({ id: `qa-${Math.random().toString(36).slice(2)}`, calculatorType, inputValues: { a: 1 }, resultValues: { primary: 1 }, timestamp: 1, ...extra });
// English names and short codes the screens wrote, with the tool they belong to.
const ENGLISH = {
    'SIP Calculator': 'sip', 'Loan EMI Calculator': 'loan-emi', 'FD Calculator': 'fd', 'swp': 'swp', 'rd': 'rd', 'ci': 'compound-interest',
    'cagr': 'cagr', 'epf': 'epf', 'ssy': 'ssy', 'lumpsum': 'lumpsum', 'PPF Calculator': 'ppf', 'Compound Interest': 'compound-interest',
    'KVP Calculator': 'kvp', 'Post Office MIS': 'pomis', 'STP Calculator': 'stp', 'Simple Interest': 'simple-interest',
    'Overdraft Calculator': 'overdraft', 'Salary Hike Calculator': 'salary-hike', 'Goal Planner': 'goal-planner', 'Insurance': 'insurance',
    'Insurance Compare': 'insurance-compare', 'Gold Loan': 'gold-loan', 'Gratuity': 'gratuity', 'NPS': 'nps', 'Property': 'property',
    'GST Calculator (reverse)': 'gst', 'Land Value': 'property', 'Flat Price': 'property', 'Villa Construction': 'property',
    'Home Loan': 'home-loan', 'Car Loan': 'car-loan', 'Live Loan Status': 'my-loans',
};
const engBad = Object.entries(ENGLISH).filter(([n, id]) => M.calculatorIdForType(n) !== id).map(([n, id]) => `${n} → ${M.calculatorIdForType(n)} (want ${id})`);
check(`English names and short codes → their tool (${Object.keys(ENGLISH).length} names)`, engBad.length === 0, engBad.join(' | '));

// Translated names: the locale texts older builds stored, in every language, as released and as today.
const STORED = { 'mortgage.calculatorType': 'mortgage', 'breakeven.calculatorType': 'break-even', 'goldLoan.title': 'gold-loan', 'gratuity.calculatorType': 'gratuity', 'nps.calculatorType': 'nps', 'nsc.calculatorType': 'nsc', 'potd.calculatorType': 'potd', 'property.flatPrice': 'property', 'property.landValue': 'property', 'property.villaConstruction': 'property', 'scss.calculatorType': 'scss', 'tw.title': 'two-wheeler-loan' };
const get = (o, k) => k.split('.').reduce((x, p) => (x && typeof x === 'object' ? x[p] : undefined), o);
const versions = [];
for (const l of LANGS) {
    versions.push([l, 'today', JSON.parse(fs.readFileSync(`src/locales/${l}.json`, 'utf8'))]);
    try { versions.push([l, 'build 24', JSON.parse(execFileSync('git', ['show', `47c0a27:src/locales/${l}.json`], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }))]); } catch { /* shallow checkout */ }
}
for (const l of LANGS) {
    const bad = [];
    let n = 0;
    for (const [lang, when, j] of versions) {
        if (lang !== l) continue;
        for (const [key, id] of Object.entries(STORED)) {
            const name = get(j, key); if (typeof name !== 'string') continue;
            n++;
            if (M.calculatorIdForType(name) !== id) bad.push(`${when} ${key} "${name}" → ${M.calculatorIdForType(name)}`);
        }
        const gst = get(j, 'gst.calculatorType');
        if (typeof gst === 'string') { n++; const name = gst.replace(/\{\{\s*mode\s*\}\}/, 'reverse'); if (M.calculatorIdForType(name) !== 'gst') bad.push(`${when} gst "${name}"`); }
        for (const t of tools) {
            const name = get(j, t.nameKey); if (typeof name !== 'string') continue;
            n++;
            const got = M.calculatorIdForType(name);
            // Two tools may share a translated name; then the name maps to one of them.
            if (got !== t.id && !(got && tools.find((x) => x.id === got && get(j, x.nameKey) === name))) bad.push(`${when} ${t.nameKey} "${name}" → ${got}`);
        }
    }
    check(`${l}: every calculator name saved in ${l} → its tool (${n} names)`, bad.length === 0, bad.slice(0, 6).join(' | '));
}
{
    // The last one is written by this build (it carries labels); old-shaped entries are upgraded (section 2b).
    const list = [entry('a name no build ever stored'), entry('SIP Calculator'), entry(''), entry('swp', { calculatorId: 'swp', labels: { primary: 'swp.finalBalance' } })];
    const r1 = M.withCalculatorIds(list);
    const r2 = M.withCalculatorIds(r1.list);
    check('an entry that cannot be mapped is kept as it is (never deleted)', r1.list.length === list.length && r1.list[0].calculatorId === undefined && r1.unmapped === 2);
    check('running the migration twice changes nothing', r2.changed === 0 && JSON.stringify(r2.list) === JSON.stringify(r1.list));
    check('an entry that already has a valid id is left alone', r1.list[3] === list[3]);
    M.useCalculatorStore.getState().setAll([entry('FD Calculator')], [entry('rd')]);
    const m = M.migrateSavedCalculations();
    const after = M.useCalculatorStore.getState();
    check('the migration writes the ids into both lists of the store', m.changed === 2 && after.savedCalculations[0].calculatorId === 'fd' && after.history[0].calculatorId === 'rd');
}
{
    // G5-23 (owner): property saves only in Saved. Older builds also wrote a My Loans profile with the same id.
    const prof = (id, calculatorType) => ({ id, name: id, calculatorType, profileData: {}, createdAt: 1, updatedAt: 1 });
    M.useCalculatorStore.getState().setAll([entry('Flat Price', { id: 'p-twin' })], []);
    M.useLiveStatusStore.setState({ savedProfiles: [prof('p-twin', 'Property'), prof('p-alone', 'Property'), prof('loan-1', 'EMI')] });
    const m = M.migrateSavedCalculations();
    const left = M.useLiveStatusStore.getState().savedProfiles.map((p) => p.id);
    check('an old property profile in My Loans that is also in Saved is removed from My Loans (G5-23)', m.retiredProfiles === 1 && !left.includes('p-twin'));
    check('a property profile without a Saved copy, and every loan, stays in My Loans', left.includes('p-alone') && left.includes('loan-1'));
    check('the saved calculation itself is kept', M.useCalculatorStore.getState().savedCalculations.some((c) => c.id === 'p-twin'));
    check('running it again removes nothing more', M.migrateSavedCalculations().retiredProfiles === 0);
}
{
    // Build 24 wrote two CAGR shapes: Saved kept the CAGR % as primary; History kept the FINAL AMOUNT as primary and
    // the CAGR in resultValues.cagr. Before the fix a ₹2,00,000 final value showed as "200000.00%".
    const hist = entry('CAGR Calculator', { resultValues: { primary: 200000, cagr: 41.42, returns: 100000 } });
    const saved = entry('cagr', { resultValues: { primary: 41.42, invested: 100000, returns: 100000 } });
    const wrong = entry('CAGR Calculator', { calculatorId: 'cagr', primaryFormat: 'pct', resultValues: { primary: 200000, cagr: 41.42 } });
    const fresh = entry('CAGR Calculator', { calculatorId: 'cagr', primaryFormat: 'pct', labels: { primary: 'cagr.effectiveCAGR' }, resultValues: { primary: 41.42, gain: 100000 } });
    const r = M.withCalculatorIds([hist, saved, wrong, fresh]).list;
    check('an old CAGR history entry shows its CAGR (41.42%), not the final amount as a percentage', r[0].resultValues.primary === 41.42 && r[0].primaryFormat === 'pct' && r[0].resultValues.finalValue === 200000, JSON.stringify(r[0].resultValues));
    check('an old CAGR save keeps its CAGR % as the headline', r[1].resultValues.primary === 41.42 && r[1].primaryFormat === 'pct');
    check('an entry an earlier start-up marked wrongly is repaired', r[2].resultValues.primary === 41.42);
    check('a CAGR entry written by this build is left alone', r[3] === fresh);
    check('running it again changes nothing', M.withCalculatorIds(r).changed === 0);
}

console.log('\n2b. Entries and My Loans profiles written by build 24 get the shape this build reads');
{
    // Shapes as build 24 (47c0a27) wrote them (see scripts/qa-upgrade/fixtures-b24-*.json for the real ones).
    const B = (calculatorType, inputValues, resultValues, extra = {}) => ({ id: `b24-${Math.random().toString(36).slice(2)}`, calculatorType, inputValues, resultValues, timestamp: 1, ...extra });
    const cases = [
        ['break-even history: revenue headline → units', B('Break-Even Calculator', { fixed: 50000, price: 200, variable: 120 }, { primary: 125000, breakEvenUnits: 625, marginPct: '40.0' }),
            (r) => r.calculatorId === 'break-even' && r.resultValues.primary === 625 && r.resultValues.breakEvenSales === 125000 && r.primaryFormat === 'number' && r.resultValues.marginPct === 40],
        ['break-even save: 625 units shown as a number, not ₹625', B('బ్రేక్-ఈవెన్ కాలిక్యులేటర్', { fixed: 50000, price: 200, variable: 120 }, { primary: 625 }, { calculatorId: 'break-even' }),
            (r) => r.resultValues.primary === 625 && r.primaryFormat === 'number'],
        ['mortgage save: no headline → the monthly EMI', B('Mortgage', { loanAmount: 4000000 }, { originalEmi: 34713, totalInterest: 4331000, totalPayment: 8331000 }, { calculatorId: 'mortgage' }),
            (r) => r.resultValues.primary === 34713 && r.labels.primary === 'mortgage.baseMonthlyEMI' && r.resultValues.totalPayment === 8331000],
        ['CC payoff history: interest saved → the plan\'s interest cost', B('CC Payoff', { cards: 2, budget: 15000, strategy: 'avalanche' }, { primary: 123647, totalInterest: 56952, totalMonths: 23, interestSaved: 123647 }),
            (r) => r.resultValues.primary === 56952 && r.resultValues.interestSaved === 123647 && r.labels.primary === 'ccPayoff.interestCost'],
        ['overdraft history: interest headline and typed text → total payable and numbers', B('Overdraft Calculator', { utilizedAmount: '5,00,000', interestRate: '10.5', daysUtilized: '30' }, { primary: 4315, totalPayable: 504315 }),
            (r) => r.resultValues.primary === 504315 && r.resultValues.totalInterest === 4315 && r.inputValues.utilized === 500000 && r.inputValues.rate === 10.5 && r.inputValues.days === 30 && r.inputValues.utilizedAmount === '5,00,000'],
        ['overdraft save: no headline → total payable, type → mode', B('Overdraft Calculator', { odType: 'business', limitNum: 1000000, utilizedNum: 500000, rateNum: 10.5, daysNum: 30 }, { totalInterest: 4315, totalPayableAmount: 504315, effectiveCost: 10.5 }),
            (r) => r.resultValues.primary === 504315 && r.inputValues.mode === 'standard' && r.inputValues.limit === 1000000 && r.units.effectiveCost === 'pct'],
        ['gold loan history: no headline → the EMI (bullet: the amount due at the end)', B('గోల్డ్ లోన్ కాలిక్యులేటర్', { mode: 'byWeight', repaymentMode: 'bullet', tenureMonths: 12 }, { loanAmount: 300000, monthly: 0, totalInterest: 30000, totalPayment: 330000 }),
            (r) => r.calculatorId === 'gold-loan' && r.resultValues.primary === 330000 && r.labels.primary === 'goldLoan.dueAtEnd'],
        ['gratuity save (Government, not eligible): headline is the gratuity, not the limit; employer type comes back', B('Gratuity', { salary: 50000, years: 3, name: 'x' }, { gratuity: 0, exemptionLimit: null, projectedSalary: 80000 }, { calculatorId: 'gratuity' }),
            (r) => r.resultValues.primary === 0 && r.inputValues.employerType === 'Govt'],
        ['GST save in Telugu, Reverse: the mode comes from the id', B('GST కాలిక్యులేటర్ (reverse)', { stdAmount: 11800, stdRate: 18, isIGST: false }, { primary: 10000, base: 10000 }, { id: 'GST-reverse-1', calculatorId: 'gst' }),
            (r) => r.inputValues.mode === 'reverse' && r.labels.primary === 'gst.priceBeforeGst'],
        ['GST save, Standard with Remove GST: the Remove tab and the price before GST', B('GST Calculator (standard)', { stdAmount: 11800, stdRate: 18, stdDirection: 'remove' }, { primary: 11800, base: 10000, total: 11800 }, { id: 'GST-standard-1', calculatorId: 'gst' }),
            (r) => r.inputValues.mode === 'reverse' && r.resultValues.primary === 10000 && r.resultValues.total === 11800],
        ['salary hike history, Find Hike %: the hike in %, not the new salary', B('Salary Hike Calculator', { currentSalary: 700000, hikePct: 10, mode: 'findHike' }, { primary: 770000, hikePctComputed: 10 }),
            (r) => r.resultValues.primary === 10 && r.primaryFormat === 'pct' && r.resultValues.newSalary === 770000],
        ['SIP goal save: mode and labels from the keys', B('SIP Calculator', { target: 5000000, years: 10, rate: 12 }, { primary: 21700, invested: 2604000, returns: 2396000, label: 'Monthly SIP Required' }),
            (r) => r.inputValues.mode === 'goal' && r.labels.primary === 'sip.monthlySipRequired'],
        ['two-wheeler EV save: down payment % and subsidy as build 24 worked them out', B('టూ వీలర్ లోన్', { vehicleType: 'electric', exShowroom: 120000, rate: 11.5, tenureMonths: 36, loanAmount: 117000, downPayment: 13000 }, { emi: 3858 }),
            (r) => r.calculatorId === 'two-wheeler-loan' && r.inputValues.mode === 'electric' && r.inputValues.downPaymentPct === 10 && r.inputValues.subsidyInPrice === false],
        ['EMI save: the method is the mode', B('Loan EMI Calculator', { principal: 500000, rate: 10, months: 60, method: 'flat' }, { primary: 12500 }),
            (r) => r.inputValues.mode === 'flat'],
        ['POMIS history: an amount above the single limit was a joint account', B('POMIS Calculator', { investment: 1200000, rate: 7.4 }, { primary: 7400 }),
            (r) => r.inputValues.isJoint === true],
        ['SWP history: the total withdrawn is named as such', B('SWP Calculator', { principal: 1000000, withdrawal: 10000, rate: 8, years: 10 }, { primary: 1200000, totalWithdrawn: 1200000 }),
            (r) => r.labels.primary === 'swp.totalWithdrawn' && r.resultValues.primary === 1200000],
    ];
    const ups = M.withCalculatorIds(cases.map((c) => c[1])).list;
    cases.forEach(([label, before, ok], i) => {
        const r = ups[i];
        const kept = Object.keys(before.resultValues).every((k) => k in r.resultValues) && Object.keys(before.inputValues).every((k) => k in r.inputValues);
        check(`${label}`, !!r && ok(r) && kept, JSON.stringify(r));
    });
    check('upgrading again changes nothing', M.withCalculatorIds(ups).changed === 0);
    const P = (calculatorType, profileData, createdAt) => ({ id: `p-${calculatorType}`, name: 'x', calculatorType, profileData, createdAt, updatedAt: createdAt });
    const created = new Date(2026, 10, 20, 9).getTime();
    const profs = [
        P('EPF', { basic: 30000, years: 25, startDate: '2010-04-01' }, created),
        P('NPS', { monthly: 5000, years: 30, startDate: new Date(2026, 10, 20).toISOString().slice(0, 10) }, created),
        P('Two Wheeler Loan', { loanAmount: 117000, calcInputs: { vehicleType: 'electric', exShowroom: 120000, selectedState: 'Delhi', downPaymentPct: 10 } }, created),
        P('EPF', { basic: 30000, years: 41, startDate: '2010-04-01', yearsFrom: 'start' }, created),
    ];
    const up = M.upgradeOldProfiles(profs);
    check('EPF profile: build 24 years left (25) → years from the start date to retirement (16.6 + 25 = 42, rounded as the EPF screen does)', up[0].profileData.years === 42 && up[0].profileData.yearsFrom === 'start', JSON.stringify(up[0].profileData));
    check('NPS profile started on the save day: years unchanged', up[1].profileData.years === 30);
    check('two-wheeler EV tracker: subsidy taken off as build 24 did, state ₹5,000', up[2].profileData.calcInputs.subsidyInPrice === false && up[2].profileData.calcInputs.stateSubsidy === 5000);
    check('a profile written by this build is left alone, and a second run changes nothing', up[3] === profs[3] && M.upgradeOldProfiles(up) === up);
    const rec = M.upgradeRecentlyUsed(['/insurance-compare', '/calculator/sip', '/health-cover-check']);
    check('recently used: build 24\'s /insurance-compare becomes /health-cover-check (tile kept, no double)', JSON.stringify(rec) === JSON.stringify(['/health-cover-check', '/calculator/sip']) && M.upgradeRecentlyUsed(rec) === null, JSON.stringify(rec));
}

console.log('\n2c. Old entries without every input; saved loans keep their EMI (owner, 30 Nov 2026)');
{
    // Owner: reopen with what was stored and say "Saved by an older version. Some inputs were not stored, so check the figures."
    const E = (calculatorId, inputValues, resultValues = { primary: 1 }) => ({ id: 'x', calculatorId, calculatorType: 'x', inputValues, resultValues, timestamp: 1 });
    const flagged = [
        ['an EV two-wheeler history entry (no state subsidy, no down payment)', E('two-wheeler-loan', { vehicleType: 'electric', exShowroom: 80000, rate: 11.5, tenureMonths: 36, loanAmount: 68850 }, { emi: 2271 })],
        ['Income Tax (no salary)', E('income-tax', { regime: 'new', fy: '2026-27' })],
        ['Form 16 (number of employers only)', E('form16-tax', { regime: 'new', fy: '2026-27', employers: 2 })],
        ['CC payoff (number of cards only)', E('cc-payoff', { cards: 2, budget: 15000, strategy: 'avalanche' })],
        ['CC compare (card types)', E('cc-compare', { monthlyIncome: 80000, totalMonthly: 40000, domesticFlights: 2 })],
        ['EPF (no VPF)', E('epf', { basic: 30000, age: 28, retireAge: 58, rate: 8.25 })],
        ['SSY Monthly save (stored the yearly field)', E('ssy', { annual: 50000, rate: 8.2, childAge: 1 }, { primary: 3050365, invested: 990000 })],
    ];
    const clean = [
        ['a petrol two-wheeler save with its down payment', E('two-wheeler-loan', { vehicleType: 'petrol', mode: 'petrol', exShowroom: 100000, loanAmount: 99000, downPayment: 11000, downPaymentPct: 10 })],
        ['a two-wheeler entry written by this build', E('two-wheeler-loan', { mode: 'electric', subsidyInPrice: true, stateSubsidy: 0, downPaymentPct: 10 })],
        ['Income Tax written by this build', E('income-tax', { mode: 'monthly', regime: 'new', fy: '2026-27' })],
        ['SSY Yearly save', E('ssy', { annual: 55000, rate: 8.2, childAge: 1 }, { primary: 2633444, invested: 825000 })],
        ['EPF written by this build', E('epf', { basic: 30000, vpfPct: 0 })],
        ['a SIP entry', E('sip', { monthly: 5000, rate: 12, years: 10 })],
    ];
    const wrongOn = flagged.filter(([, e]) => !M.oldEntryMissesInputs(e)).map(([l]) => l);
    const wrongOff = clean.filter(([, e]) => M.oldEntryMissesInputs(e)).map(([l]) => l);
    check(`the "older version" line shows for the ${flagged.length} old shapes that did not store every input`, wrongOn.length === 0, wrongOn.join(' | '));
    check(`and not for complete entries (${clean.length})`, wrongOff.length === 0, wrongOff.join(' | '));
    const layout = fs.readFileSync('src/components/Layout.tsx', 'utf8');
    check('the line is on every reopened calculator screen (Layout renders OldEntryNote)', /<OldEntryNote \/>/.test(layout));

    // Owner: "a loan saved with its own EMI keeps that EMI everywhere" (build 24 rounded it up: ₹11,123).
    const typed = { loanAmount: 500000, annualRate: 12, tenureMonths: 60, emiAmount: 11122, disbursementDate: '2025-06-10', emiDueDay: 10, loanType: 'floating' };
    const saved = [{ id: 'loan-b24', name: 'x', calculatorType: 'Home Loan', profileData: { ...typed, emiAmount: 11123 }, createdAt: 1, updatedAt: 1 }];
    const r = M.savedLoanProfile(typed, saved);
    check('a loan in My Loans opened on its calculator uses its saved EMI (₹11,123), not the nearest-rupee ₹11,122', r.id === 'loan-b24' && r.profile.emiAmount === 11123, JSON.stringify(r));
    const n = M.savedLoanProfile({ ...typed, loanAmount: 600000 }, saved);
    check('a new loan keeps the EMI of its inputs', n.id === null && n.profile.emiAmount === 11122);
    const lt = fs.readFileSync('src/components/LoanTrackerCard.tsx', 'utf8'), ll = fs.readFileSync('src/components/LiveLoanStatus.tsx', 'utf8');
    check('the tracker card and the full tracker work out a saved loan with its saved EMI (savedLoanProfile)', /calculateLiveLoanStatus\(saved\.profile\)/.test(lt) && /savedLoanProfile\(typedProfile/.test(ll));
}

console.log('\n3. Screens store a fixed id, never a translated name');
const pages = fs.readdirSync('src/pages', { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/pages/${f}`.replace(/\\/g, '/'));
const translated = pages.filter((f) => /calculatorType:\s*t\(/.test(fs.readFileSync(f, 'utf8')));
check('no screen stores a name in the user\'s language (calculatorType: t(...))', translated.length === 0, translated.join(', '));
const store = fs.readFileSync('src/store/useCalculatorStore.ts', 'utf8');
check('the store fills in the id of the screen an entry was written on, when a screen leaves it out', /withCalculatorId\(calc\)/.test(store) && /calcByPath\(path\)/.test(store));
{
    // Reopening a saved or history item (?saved=<id>) is not a calculation: no history entry until the user changes something.
    const hook = fs.readFileSync('src/hooks/useSavedPrefill.ts', 'utf8');
    check('reopening marks the tool before its inputs are put back (useSavedPrefill → markReopened)', /markReopened\(ids\);\s*\n\s*apply\(/.test(hook));
    M.useCalculatorStore.getState().setAll([], [entry('SIP Calculator', { id: 'h-old', calculatorId: 'sip', labels: {} })]);
    M.markReopened(['sip']);
    M.useCalculatorStore.getState().addHistory(entry('SIP Calculator', { id: 'h-reopen', calculatorId: 'sip', labels: {} }));
    const h1 = M.useCalculatorStore.getState().history.map((h) => h.id);
    M.useCalculatorStore.getState().addHistory(entry('FD Calculator', { id: 'h-fd', calculatorId: 'fd', labels: {} }));
    const h2 = M.useCalculatorStore.getState().history.map((h) => h.id);
    check('a reopened SIP writes no history entry (the 50 kept entries are not pushed out); another calculator still does', h1.join() === 'h-old' && h2.join() === 'h-fd,h-old', `${h1} / ${h2}`);
}
const app = fs.readFileSync('src/App.tsx', 'utf8');
check('the migration runs at start-up after the integrity check', /runDataIntegrityCheck\(\)[\s\S]{0,400}migrateSavedCalculations\(\)/.test(app));
for (const f of ['src/pages/SavedCalculations.tsx', 'src/pages/CalculationHistory.tsx']) {
    const s = fs.readFileSync(f, 'utf8');
    check(`${f.split('/').pop()}: finds the tool by id, shows the mode, opens it with ?saved=<id>`, /calcById\(/.test(s) && /\?saved=\$\{encodeURIComponent\(/.test(s) && /modeLabelKey\(/.test(s));
}

console.log('\n4. Generated name list');
let genOk = true;
try { execFileSync(process.execPath, ['scripts/gen-saved-type-names.mjs', '--check'], { stdio: 'pipe' }); } catch { genOk = false; }
check('src/data/savedTypeNames.generated.ts is up to date (node scripts/gen-saved-type-names.mjs)', genOk);

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
