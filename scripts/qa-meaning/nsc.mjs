// NSC calculator: what the screen promises and its figures, worked out here independently.
// Scheme rule (NSC VIII Issue): interest compounded once a year, paid with the deposit at the end of
// 5 years. The rate comes from public/config.json → rates.smallSavings.rates.nsc (read here, not from src/).
// NSC Scheme 2019 para 3 (https://www.nsiindia.gov.in/InternalPage.aspx?Id_Pk=167): at least ₹1,000, no maximum.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RATES = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'config.json'), 'utf8')).rates.smallSavings.rates;
const ROUTE = '/calculator/nsc';
const TOOL = 'nsc';
const NSC = RATES.nsc; // 7.7 in Q3 2026-27
const RATE_FIELD = 'Interest Rate (% p.a.)';

// Independent arithmetic: yearly compounding for exactly 5 years.
const maturity = (p, r) => p * Math.pow(1 + r / 100, 5);

// Old-regime income tax (Income-tax Act 2025 s.202 option; slabs 2.5 / 5 / 10 lakh at 5 / 20 / 30%,
// standard deduction ₹50,000, rebate up to ₹5 lakh taxable, 4% cess), for the tax on the interest.
const oldTax = (income, deduction = 0) => {
    const taxable = Math.max(0, income - 50000 - deduction);
    let tax = 0;
    for (const [lo, hi, r] of [[250000, 500000, 0.05], [500000, 1000000, 0.2], [1000000, Infinity, 0.3]]) if (taxable > lo) tax += (Math.min(taxable, hi) - lo) * r;
    if (taxable <= 500000) tax = 0;
    return tax * 1.04;
};

const typical = (name, p, rate) => {
    const steps = [{ set: ['Total Investment', p] }];
    if (rate !== undefined) steps.push({ set: [RATE_FIELD, rate] });
    const r = rate ?? NSC;
    const m = maturity(p, r);
    return {
        tool: TOOL, route: ROUTE, name, steps,
        see: ['Maturity Amount (5 Years)', `Current rate: ${NSC}% p.a.`],
        expect: [
            { label: 'Maturity Amount (5 Years)', value: m },
            { label: 'Total Invested', value: p },
            { label: 'Interest Earned', value: m - p },
        ],
    };
};

// Tracker: the app's clock is 16 Nov 2026. A certificate bought on 16 Nov 2024 has completed 2 full years.
const trackerTwoYears = {
    tool: TOOL, route: ROUTE, name: 'tracker: bought 16 Nov 2024, two full years today',
    steps: [{ set: ['Total Investment', 50000] }, { date: ['Purchase Date', '2024-11-16'] }],
    see: ["Today's value", 'Interest earned so far'],
    expect: [
        { label: "Today's value", value: 50000 * Math.pow(1 + NSC / 100, 2) },
        { label: 'Interest earned so far', value: 50000 * Math.pow(1 + NSC / 100, 2) - 50000 },
    ],
    expectText: [{ label: 'Maturity date', text: '16 Nov 2029' }],
};

// W2-46 / G5-04: old regime, income ₹12 lakh, ₹1 lakh in NSC. Each year's interest is taxed at the marginal
// rate (here 30% + 4% cess = 31.2%), the year-5 interest too; the ₹1 lakh deduction saves tax in the first
// year and is NOT part of what the Post Office pays. Worked example: interest ₹44,903 over 5 years, tax
// about ₹14,010, maturity after tax about ₹1,30,893 (the app showed ₹1,76,103 with ₹0 tax before the fix).
const oldRegime = (() => {
    const p = 100000, income = 1200000, r = NSC / 100;
    const total = maturity(p, NSC) - p;
    const avg = total / 5;
    const marginal = (oldTax(income + avg) - oldTax(income)) / avg;
    let tax = 0;
    for (let y = 1; y <= 5; y++) tax += Math.round(p * Math.pow(1 + r, y - 1) * r * marginal);
    const saved80c = oldTax(income + avg) - oldTax(income + avg, Math.min(p, 150000));
    const after = maturity(p, NSC) - tax;
    return {
        tool: TOOL, route: ROUTE, name: 'old regime: interest taxed every year, the 80C saving is its own line',
        steps: [{ set: ['Total Investment', p] }, { tap: 'Decision Analytics' }, { set: ['Total Annual Income', income] }, { tap: 'Old Regime' }],
        expect: [
            { label: 'Sec 80C / 123 Deduction', value: 100000 },
            { label: 'Tax saved in the first year (old regime)', value: saved80c, tol: 2 },
            { label: 'Gross Maturity', value: maturity(p, NSC) },
            { label: 'Total Tax on Interest (5 Yrs)', value: -tax, tol: 3 },
            { label: 'Post-Tax Maturity', value: after, tol: 3 },
            { label: 'Effective Post-Tax CAGR', value: (Math.pow(after / p, 1 / 5) - 1) * 100, tol: 0.01 },
        ],
    };
})();

export default [
    typical(`typical: ₹50,000 at the notified ${NSC}%`, 50000),
    typical('very small: the ₹1,000 minimum', 1000),
    typical('very large: ₹1 crore (no upper limit)', 10000000),
    typical('boundary: own rate 8% still compounds yearly for 5 years', 100000, 8),
    trackerTwoYears,
    {
        // A blank amount goes back to the ₹1,000 minimum: no NaN anywhere, also in Decision Analytics.
        tool: TOOL, route: ROUTE, name: 'zero/blank investment: no NaN in Decision Analytics',
        steps: [{ set: ['Total Investment', ''] }, { tap: 'Decision Analytics' }],
        see: ['Effective Post-Tax CAGR', 'The smallest deposit is ₹1,000.'],
        expect: [{ label: 'Maturity Amount (5 Years)', value: maturity(1000, NSC) }],
        fields: { 'Total Investment': 1000 },
    },
    {
        // NSC needs at least ₹1,000: a negative amount must not give a negative maturity.
        tool: TOOL, route: ROUTE, name: 'negative amount: no negative maturity',
        steps: [{ set: ['Total Investment', -50000] }],
        notSee: ['-₹'],
        expect: [{ label: 'Maturity Amount (5 Years)', value: maturity(1000, NSC) }],
    },
    {
        // Under the new regime there is no 80C / Sec 123 deduction (Income-tax Act 2025 s.202).
        tool: TOOL, route: ROUTE, name: 'new tax regime: no 80C deduction is shown as allowed',
        steps: [{ set: ['Total Investment', 50000] }, { tap: 'Decision Analytics' }, { tap: 'New Regime' }],
        expectText: [{ label: 'Sec 80C / 123 Deduction', text: 'Not available in the new regime' }],
        notSee: ['Tax saved in the first year'],
    },
    oldRegime,
    // Reopening a saved item and a history entry: every input comes back, also after a refresh.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-nsc-1`, name: 'a saved item reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-nsc-1', calculatorId: 'nsc', calculatorType: 'NSC Calculator', inputValues: { investment: 100000, rate: 8, annualIncome: 1500000, taxRegime: 'old', inflation: 6 }, resultValues: { primary: maturity(100000, 8) }, timestamp: 1 }] },
        fields: { 'Total Investment': 100000, [RATE_FIELD]: 8 },
        expect: [{ label: 'Maturity Amount (5 Years)', value: maturity(100000, 8) }],
        reload: true,
    },
    {
        // The inputs inside Decision Analytics (income, regime, inflation) come back too.
        tool: TOOL, route: `${ROUTE}?saved=qa-nsc-2`, name: 'a saved item brings back the tax inputs',
        seed: { saved: [{ id: 'qa-nsc-2', calculatorId: 'nsc', calculatorType: 'NSC Calculator', inputValues: { investment: 100000, rate: 8, annualIncome: 1500000, taxRegime: 'old', inflation: 6 }, resultValues: { primary: maturity(100000, 8) }, timestamp: 1 }] },
        steps: [{ tap: 'Decision Analytics' }],
        fields: { 'Total Annual Income': 1500000, 'Expected Inflation Rate': 6 },
        expect: [{ label: 'Sec 80C / 123 Deduction', value: 100000 }],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-nsc-old`, name: 'a save from an older build (four inputs) still opens',
        seed: { saved: [{ id: 'qa-nsc-old', calculatorType: 'NSC Calculator', inputValues: { investment: 25000, rate: 7.7, annualIncome: 1200000, taxRegime: 'new' }, resultValues: { primary: maturity(25000, 7.7) }, timestamp: 1 }] },
        fields: { 'Total Investment': 25000, [RATE_FIELD]: 7.7 },
        expect: [{ label: 'Maturity Amount (5 Years)', value: maturity(25000, 7.7) }],
    },
];
