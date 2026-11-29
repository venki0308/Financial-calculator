// KVP calculator: the money doubles in the number of months the Government notifies with the rate
// (public/config.json → rates.smallSavings.rates.kvpMaturityMonths, 115 at 7.5%). Figures worked out here.
// KVP Scheme 2019 para 5(2) (https://www.nsiindia.gov.in/InternalPage.aspx?Id_Pk=170): the maturity period
// is the one set with the rate at the date of deposit; NSI rate table (Id_Pk=132): 7.5% → 115 months.
// Worked example: bought 16 Nov 2024 → matures 115 months later, 16 Jun 2034 (the tracker said 16 Jul 2034).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RATES = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'config.json'), 'utf8')).rates.smallSavings.rates;
const ROUTE = '/calculator/kvp';
const TOOL = 'kvp';
const KVP = RATES.kvp;                    // 7.5
const MONTHS = RATES.kvpMaturityMonths;   // 115
const RATE_FIELD = 'Interest Rate (% p.a.)';
// On the result card the figures and letters are separate text pieces (read as "9 y 7 m"); the saved card stores "9y 7m".
const yM = (m) => `${Math.floor(m / 12)} y ${m % 12} m`;
const yMSaved = (m) => `${Math.floor(m / 12)}y ${m % 12}m`;

// Months to double at a yearly-compounded rate, to the nearest month (how the Government states it).
const doublingMonths = (r) => Math.round(Math.log(2) / Math.log(1 + r / 100) * 12);

const doubles = (name, p) => ({
    tool: TOOL, route: ROUTE, name,
    steps: [{ set: ['Investment Amount', p] }],
    see: ['Maturity Amount (Doubled)', 'Doubles In', `Current rate: ${KVP}% p.a.`],
    expect: [
        { label: 'Maturity Amount (Doubled)', value: 2 * p },
        { label: 'Investment', value: p },
    ],
    expectText: [{ label: 'Doubles In', text: yM(MONTHS), within: 4 }],
});

// Add a month to a YYYY-MM-DD date the way a certificate's maturity date is counted.
const addMonths = (iso, n) => {
    const [y, m, d] = iso.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1 + n, d));
    return `${t.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][t.getUTCMonth()]} ${t.getUTCFullYear()}`;
};

export default [
    doubles(`typical: ₹50,000 at ${KVP}% doubles in ${MONTHS} months`, 50000),
    doubles('very small: the ₹1,000 minimum', 1000),
    doubles('very large: ₹1 crore (no upper limit)', 10000000),
    {
        tool: TOOL, route: ROUTE, name: 'boundary: own rate 7.7% doubles in the rounded number of months',
        steps: [{ set: ['Investment Amount', 50000] }, { set: [RATE_FIELD, 7.7] }],
        expect: [{ label: 'Maturity Amount (Doubled)', value: 100000 }],
        expectText: [{ label: 'Doubles In', text: yM(doublingMonths(7.7)), within: 4 }],
    },
    {
        // The tracker card must give the same maturity as the notified 115 months (16 Nov 2024 + 115 months).
        tool: TOOL, route: ROUTE, name: 'tracker: bought 16 Nov 2024, maturity 115 months later',
        steps: [{ set: ['Investment Amount', 50000] }, { date: ['Purchase Date', '2024-11-16'] }],
        expect: [
            { label: "Today's value", value: 50000 * Math.pow(1 + KVP / 100, 2) },
            { label: 'Gain so far', value: 50000 * Math.pow(1 + KVP / 100, 2) - 50000 },
        ],
        expectText: [{ label: 'Maturity date', text: addMonths('2024-11-16', MONTHS) }],
    },
    {
        // W2-49: bought 10 May 2023 → 10 May 2023 + 115 months = 10 Dec 2032 (the app said 10 Jan 2033).
        tool: TOOL, route: ROUTE, name: 'tracker: bought 10 May 2023, matures 10 Dec 2032',
        steps: [{ set: ['Investment Amount', 200000] }, { date: ['Purchase Date', '2023-05-10'] }],
        expectText: [{ label: 'Maturity date', text: addMonths('2023-05-10', MONTHS) }],
    },
    {
        // At 0% the money never doubles: no "Maturity Amount (Doubled)" = the deposit and no "Doubles In 0y 0m".
        tool: TOOL, route: ROUTE, name: 'zero rate: no "doubled" result',
        steps: [{ set: ['Investment Amount', 50000] }, { set: [RATE_FIELD, 0] }],
        see: ['Enter a rate above 0% to see when your money doubles.'],
        notSee: ['Maturity Amount (Doubled)', '0y 0m'],
    },
    {
        // A blank amount goes back to the ₹1,000 minimum: no NaN in Decision Analytics.
        tool: TOOL, route: ROUTE, name: 'zero/blank investment: no NaN in Decision Analytics',
        steps: [{ set: ['Investment Amount', ''] }, { tap: 'Decision Analytics' }],
        see: ['Pre-Tax CAGR'],
        fields: { 'Investment Amount': 1000 },
        expect: [{ label: 'Maturity Amount (Doubled)', value: 2000 }],
    },
    // Saved card: save on the calculator, then open Saved inside the app (a page load would reset the
    // profile's storage). The doubling period is years and months, never rupees.
    {
        tool: TOOL, route: ROUTE, name: 'saved card: the doubling months are not shown as ₹',
        steps: [{ tap: 'Save Calculation' }, { tap: 'profile' }, { tap: 'Saved' }, { tap: 'KVP Calculator' }],
        see: ['KVP Calculator', 'Doubles In', yMSaved(MONTHS)],
        notSee: ['₹115', 'doubling Months', 'returned an object'],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-kvp-1`, name: 'a saved item reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-kvp-1', calculatorId: 'kvp', calculatorType: 'KVP Calculator', inputValues: { investment: 75000, rate: 7.5, annualIncome: 900000, taxRegime: 'new', inflation: 4 }, resultValues: { primary: 150000 }, timestamp: 1 }] },
        steps: [{ tap: 'Decision Analytics' }],
        fields: { 'Investment Amount': 75000, [RATE_FIELD]: 7.5 },
        expect: [{ label: 'Maturity Amount (Doubled)', value: 150000 }],
        reload: true,
    },
];
