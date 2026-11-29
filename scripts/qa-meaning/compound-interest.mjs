// Compound Interest calculator (/calculator/compound-interest): a one-time deposit, interest added
// Yearly / Half-yearly / Quarterly / Monthly at the annual rate entered. Worked out here independently.
const ROUTE = '/calculator/compound-interest';
const TOOL = 'compound-interest';
const FREQ = { Yearly: 1, 'Half-Yr': 2, Qtrly: 4, Monthly: 12 };

const amountOf = (p, ratePct, years, n) => p * Math.pow(1 + ratePct / 100 / n, n * years);
const ear = (ratePct, n) => Math.pow(1 + ratePct / 100 / n, n) - 1;

const core = (name, p, rate, years, freqLabel, extra = {}) => {
    const a = amountOf(p, rate, years, FREQ[freqLabel]);
    const interestPct = a > 0 ? (a - p) / a * 100 : 0;
    return {
        tool: TOOL, route: ROUTE, mode: freqLabel, name,
        steps: [{ set: ['Principal Amount', p] }, { set: ['Annual Rate (%)', rate] }, { set: ['Time (Years)', years] }, { tap: freqLabel }],
        see: ['Maturity Value', 'Interest Earned'],
        expect: [
            { label: 'Maturity Value', value: a, tol: 1 },
            { label: 'Total Invested', value: p, tol: 1 },
            { label: 'Interest Earned', value: a - p, tol: 1 },
            // the split bar legend: both shares add up to 100%; interest is called interest, as on the
            // tile (G3-17: the legend said "Returns")
            { label: 'Invested', value: Math.round(100 - interestPct), tol: 0.5 },
            { label: 'Interest', value: Math.round(interestPct), tol: 0.5 },
        ],
        ...extra,
    };
};

export default [
    core('typical: ₹1,00,000 at 12% for 10 years, monthly', 100000, 12, 10, 'Monthly'),
    core('typical: quarterly', 100000, 12, 10, 'Qtrly'),
    core('typical: half-yearly', 100000, 12, 10, 'Half-Yr'),
    core('typical: yearly', 100000, 12, 10, 'Yearly'),
    core('very small: ₹100 at 1% for 1 year, yearly', 100, 1, 1, 'Yearly'),
    core('very large: ₹10 crore at 30% for 40 years, monthly', 100000000, 30, 40, 'Monthly'),
    core('boundary: 1 year, quarterly', 200000, 7, 1, 'Qtrly'),
    core('boundary: 0% keeps the deposit as it is', 500000, 0, 10, 'Monthly'),

    // Advanced Details at monthly compounding, 12%, 10 years, 5% inflation (the default).
    (() => {
        const p = 100000, r = 12, y = 10, n = 12, i = 5;
        const a = amountOf(p, r, y, n);
        const e = ear(r, n);
        const monthly = Math.pow(1 + e, 1 / 12) - 1;     // the rate that, added every month, gives the same year
        const real = a / Math.pow(1 + i / 100, y);      // maturity in today's money
        return [
            {
                tool: TOOL, route: ROUTE, mode: 'Monthly / Advanced Details', name: 'effective rate and doubling time',
                steps: [{ set: ['Principal Amount', p] }, { set: ['Annual Rate (%)', r] }, { set: ['Time (Years)', y] }, { tap: 'Monthly' }, { tap: 'Advanced Details' }],
                expect: [
                    { label: 'Effective Rate (EAR)', value: e * 100, tol: 0.006 },
                    { label: 'Doubling Time', value: 72 / r, tol: 0.06 },
                ],
            },
            {
                tool: TOOL, route: ROUTE, mode: 'Monthly / Advanced Details', name: 'monthly equivalent rate and interest per ₹1 lakh a month',
                steps: [{ set: ['Principal Amount', p] }, { set: ['Annual Rate (%)', r] }, { set: ['Time (Years)', y] }, { tap: 'Monthly' }, { tap: 'Advanced Details' }],
                // G3-19: before EAR ÷ 12 = 12.68 / 12 = 1.06% and ₹1,057; after (1.1268)^(1/12) − 1 = 1.00% and ₹1,000
                expect: [
                    { label: 'Monthly Equivalent Rate', value: monthly * 100, tol: 0.006 },
                    { label: 'Interest per ₹1L / Month', value: 100000 * monthly, tol: 1 },
                ],
            },
            {
                tool: TOOL, route: ROUTE, mode: 'Monthly / Advanced Details', name: 'real maturity value in today\'s money (5% inflation)',
                steps: [{ set: ['Principal Amount', p] }, { set: ['Annual Rate (%)', r] }, { set: ['Time (Years)', y] }, { tap: 'Monthly' }, { tap: 'Advanced Details' }],
                // G3-18: before (1.12/1.05)^10 × 1,00,000 = ₹1,90,672 (yearly compounding); after the monthly
                // maturity ₹3,30,039 ÷ 1.05^10 = ₹2,02,615
                expect: [
                    { label: 'Real Maturity Value', value: real, tol: 1 },
                    { label: 'Real Gain', value: real - p, tol: 1 },
                ],
            },
            {
                tool: TOOL, route: ROUTE, mode: 'Monthly / Advanced Details', name: 'rate below inflation: the real loss has its own sign, no "+-"',
                steps: [{ set: ['Principal Amount', p] }, { set: ['Annual Rate (%)', 3] }, { set: ['Time (Years)', y] }, { tap: 'Monthly' }, { tap: 'Advanced Details' }],
                expect: [{ label: 'Real Gain', value: amountOf(p, 3, y, 12) / Math.pow(1.05, y) - p, tol: 1 }],
                notSee: ['+-', '+₹-'],
            },
            {
                tool: TOOL, route: ROUTE, mode: 'Yearly / Advanced Details', name: 'real value, yearly compounding (formula agrees when interest is added once a year)',
                steps: [{ set: ['Principal Amount', p] }, { set: ['Annual Rate (%)', r] }, { set: ['Time (Years)', y] }, { tap: 'Yearly' }, { tap: 'Advanced Details' }],
                expect: [{ label: 'Real Maturity Value', value: amountOf(p, r, y, 1) / Math.pow(1.05, y), tol: 1 }],
            },
        ];
    })(),
    // 0%: there is no doubling time; "0.0y" would say the money doubles at once.
    {
        tool: TOOL, route: ROUTE, mode: 'Monthly / Advanced Details', name: '0% return: no doubling time of 0.0 years',
        steps: [{ set: ['Principal Amount', 100000] }, { set: ['Annual Rate (%)', 0] }, { set: ['Time (Years)', 10] }, { tap: 'Advanced Details' }],
        see: ['Doubling Time', 'Never at this rate'],
        notSee: ['0.0y'],
    },
    // An interest calculator must not default its after-tax preview to the equity capital-gains rule.
    // Rule: interest is income from "Other sources (Interest, ...)" (incometax.gov.in, ITR-1 page:
    // https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1), taxed with the rest of
    // the income at the slab rate; "Health & Education cess @ 4% to be paid on the amount of income tax
    // plus Surcharge (if any) in both the regimes" (same page, under the AY 2026-27 slab tables).
    // Worked example: ₹1,00,000 at 12% monthly for 10 years = ₹3,30,039; interest ₹2,30,039; at the
    // default 20% slab, tax = 2,30,039 × 20% × 1.04 = ₹47,848; after tax ₹2,82,191 (before: ₹3,16,909
    // "Equity LTCG", 12.5% only above ₹1.25 lakh, no cess).
    (() => {
        const a = amountOf(100000, 12, 10, 12);
        return {
            tool: TOOL, route: ROUTE, mode: 'Monthly / After-tax value', name: 'after-tax preview does not default to Equity LTCG for interest',
            steps: [{ set: ['Principal Amount', 100000] }, { set: ['Annual Rate (%)', 12] }, { set: ['Time (Years)', 10] }, { tap: 'Monthly' }],
            see: ['After-tax value', 'Interest @ 20% slab + cess'],
            notSee: ['Equity LTCG'],
            expect: [{ label: 'After-tax value', value: a - (a - 100000) * 0.20 * 1.04, tol: 1 }],
        };
    })(),
    // Blank principal and more than 10 years: the insight divides by the principal.
    {
        tool: TOOL, route: ROUTE, mode: 'Monthly', name: 'blank principal, 15 years: no NaN in the insight',
        steps: [{ set: ['Principal Amount', ''] }, { set: ['Annual Rate (%)', 12] }, { set: ['Time (Years)', 15] }],
        see: ['Maturity Value', 'Enter a principal amount to see how it grows.'],
        // the harness's own NaN check needs a non-letter after "NaN", so "NaNx" is checked here
        // ("NaN" alone would match "financial": notSee ignores case)
        notSee: ['NaNx'],
    },
    // Reopening: a saved item opens with every input (also the compounding and the inflation), also
    // after a refresh; an older save that called the compounding `freq` still opens.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ci-1`, mode: 'Quarterly / reopen', name: 'a saved item reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-ci-1', calculatorId: 'compound-interest', calculatorType: 'ci', inputValues: { principal: 250000, rate: 8, years: 7, compounding: 4, inflation: 6, name: 'My deposit' }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Principal Amount': 250000, 'Annual Rate (%)': 8, 'Time (Years)': 7 },
        expect: [{ label: 'Maturity Value', value: amountOf(250000, 8, 7, 4), tol: 1 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ci-old`, mode: 'Yearly / reopen', name: 'an older save (calculatorType "ci", key freq) still opens with its inputs',
        seed: { saved: [{ id: 'qa-ci-old', calculatorType: 'ci', inputValues: { principal: 50000, rate: 10, years: 3, freq: 1, name: 'old' }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Principal Amount': 50000, 'Annual Rate (%)': 10, 'Time (Years)': 3 },
        expect: [{ label: 'Maturity Value', value: amountOf(50000, 10, 3, 1), tol: 1 }],
    },
    // X-23 (owner, 29 Nov 2026): no market claim at a high rate, only that the rate is an assumption.
    {
        tool: TOOL, route: ROUTE, mode: 'Monthly', name: 'high rate: the insight says the rate is an assumption, no market claim',
        steps: [{ set: ['Principal Amount', 100000] }, { set: ['Annual Rate (%)', 18] }, { set: ['Time (Years)', 5] }],
        see: ['The return you enter is an assumption. Markets can give more, less or a loss.'],
        notSee: ['typically volatile', 'diversifying'],
    },
].flat();
