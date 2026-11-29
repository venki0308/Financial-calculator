// Post Office Time Deposit: each year the deposit earns the notified rate compounded quarterly within the
// year, and that year's interest is paid out (no interest on interest across years). Rates from
// public/config.json → rates.smallSavings.rates.td1y / td2y / td3y / td5y.
// Tax: the interest is taxable every year in both regimes; the 5-year TD deposit is a Schedule XV item
// (v) deduction in the old regime only (https://www.incometaxindia.gov.in/w/schedule-xv-3), a saving in
// the year of deposit, never part of what the Post Office pays.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RATES = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'config.json'), 'utf8')).rates.smallSavings.rates;
const ROUTE = '/calculator/post-office-td';
const TOOL = 'potd';
const RATE = { 1: RATES.td1y, 2: RATES.td2y, 3: RATES.td3y, 5: RATES.td5y };
const TOTAL = 'Total received (deposit + all interest)';

const yearly = (p, r) => p * (Math.pow(1 + r / 400, 4) - 1);

// Old-regime income tax (slabs 2.5 / 5 / 10 lakh at 5 / 20 / 30%, standard deduction ₹50,000, rebate up to
// ₹5 lakh taxable, 4% cess).
const oldTax = (income, deduction = 0) => {
    const taxable = Math.max(0, income - 50000 - deduction);
    let tax = 0;
    for (const [lo, hi, r] of [[250000, 500000, 0.05], [500000, 1000000, 0.2], [1000000, Infinity, 0.3]]) if (taxable > lo) tax += (Math.min(taxable, hi) - lo) * r;
    if (taxable <= 500000) tax = 0;
    return tax * 1.04;
};

const td = (name, years, p) => {
    const r = RATE[years];
    const y = yearly(p, r);
    return {
        tool: TOOL, route: ROUTE, name,
        steps: [{ tap: `${years} Yr` }, { set: ['Total Investment', p] }],
        see: [`[button] ${years} Yr ${r}%`, 'Interest compounded quarterly, payable annually'],
        ...(years === 5 ? {} : { notSee: ['5-Year TD is eligible for Sec 80C'] }),
        expect: [
            { label: TOTAL, value: p + y * years },
            { label: 'Invested', value: p },
            { label: 'Total Interest', value: y * years },
            { label: 'Effective Yield', value: (Math.pow(1 + r / 400, 4) - 1) * 100, tol: 0.005 },
        ],
    };
};

// W2-55 / G5-04 / G5-33: ₹1 lakh for 5 years, old regime, income ₹12 lakh. Interest ₹7,714 a year is
// taxed at 31.2% (about ₹2,407 a year, ₹12,033 in all); the deposit saves ₹31,200 of tax in the first year,
// shown on its own line. Before: tax ₹0, "Net Post-Tax Maturity ₹1,69,768", "Post-Tax CAGR 11.17%".
// After: received after tax about ₹1,26,535; yearly return after tax (38,568 − 12,033) ÷ 1,00,000 ÷ 5 ≈ 5.31%.
const oldRegime = (() => {
    const p = 100000, income = 1200000, r = RATE[5];
    const y = yearly(p, r);
    const taxYear = oldTax(income + y) - oldTax(income);
    const tax = taxYear * 5;
    const saved80c = oldTax(income + y) - oldTax(income + y, p);
    return {
        tool: TOOL, route: ROUTE, name: 'old regime: interest taxed every year, the 80C saving is its own line',
        steps: [{ tap: '5 Yr' }, { set: ['Total Investment', p] }, { tap: 'Decision Analytics' }, { set: ['Total Annual Income', income] }, { tap: 'Old Regime' }],
        expect: [
            { label: 'Est. Tax on Interest', value: -tax, tol: 2 },
            { label: 'Tax saved in the first year (old regime)', value: saved80c, tol: 2 },
            { label: 'Total received after tax', value: p + 5 * y - tax, tol: 2 },
            { label: 'Yearly return after tax', value: (5 * y - tax) / p / 5 * 100, tol: 0.01 },
        ],
    };
})();

export default [
    td('typical: ₹1,00,000 for 1 year', 1, 100000),
    td('typical: ₹1,00,000 for 2 years', 2, 100000),
    td('typical: ₹1,00,000 for 3 years', 3, 100000),
    { ...td('typical: ₹1,00,000 for 5 years (80C note shown)', 5, 100000), see: ['5-Year TD is eligible for Sec 80C', '[button] 5 Yr'] },
    td('very small: the ₹1,000 minimum for 5 years', 5, 1000),
    td('very large: ₹1 crore for 3 years (no upper limit)', 3, 10000000),
    {
        // Started 16 Nov 2025 for 5 years: one full year done today (16 Nov 2026), one yearly payout earned.
        tool: TOOL, route: ROUTE, name: 'tracker: 5-year TD started 16 Nov 2025, one year done',
        steps: [{ tap: '5 Yr' }, { set: ['Total Investment', 100000] }, { date: ['TD Start Date', '2025-11-16'] }],
        expect: [
            { label: 'Value Today', value: 100000 + yearly(100000, RATE[5]) },
            { label: 'Interest Earned', value: yearly(100000, RATE[5]) },
        ],
        expectText: [{ label: 'Maturity Date', text: '16 Nov 2030' }],
    },
    {
        // A blank amount goes back to the ₹1,000 minimum: no NaN in Decision Analytics.
        tool: TOOL, route: ROUTE, name: 'zero/blank investment: no NaN in Decision Analytics',
        steps: [{ set: ['Total Investment', ''] }, { tap: 'Decision Analytics' }],
        see: ['Yearly return after tax'],
        fields: { 'Total Investment': 1000 },
        expect: [{ label: TOTAL, value: 1000 + yearly(1000, RATE[5]) * 5 }],
    },
    oldRegime,
    {
        // New regime, no other income: no tax, so the yearly return after tax is the yield paid out each year.
        tool: TOOL, route: ROUTE, name: 'no tax: the yearly return after tax equals the yearly interest',
        steps: [{ tap: '5 Yr' }, { set: ['Total Investment', 100000] }, { tap: 'Decision Analytics' }, { set: ['Total Annual Income', 0] }],
        expect: [{ label: 'Yearly return after tax', value: yearly(100000, RATE[5]) / 100000 * 100, tol: 0.01 }],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-potd-1`, name: 'a saved item reopens with its tenure and amount, also after a refresh',
        seed: { saved: [{ id: 'qa-potd-1', calculatorId: 'potd', calculatorType: 'Post Office TD', inputValues: { investment: 250000, years: 3, userIncome: 1000000, taxRegime: 'new', inflation: 5, fdRate: 7 }, resultValues: { primary: 250000 + 3 * yearly(250000, RATE[3]) }, timestamp: 1 }] },
        see: [`[button] 3 Yr ${RATE[3]}%`],
        fields: { 'Total Investment': 250000 },
        expect: [{ label: TOTAL, value: 250000 + 3 * yearly(250000, RATE[3]) }],
        reload: true,
    },
    {
        // An older save kept the tenure as text ("2") and the rate.
        tool: TOOL, route: `${ROUTE}?saved=qa-potd-old`, name: 'a save from an older build still opens in its tenure',
        seed: { saved: [{ id: 'qa-potd-old', calculatorType: 'Post Office TD', inputValues: { investment: 50000, years: '2', rate: RATE[2], userIncome: 1200000, taxRegime: 'new' }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Total Investment': 50000 },
        expect: [{ label: TOTAL, value: 50000 + 2 * yearly(50000, RATE[2]) }],
    },
];
