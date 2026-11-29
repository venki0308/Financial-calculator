// Lumpsum calculator (/calculator/lumpsum): one-time investment, compounded once a year at the
// return rate entered. Figures worked out here independently.
const ROUTE = '/calculator/lumpsum';
const TOOL = 'lumpsum';

const fvOf = (p, ratePct, years) => p * Math.pow(1 + ratePct / 100, years);

const core = (name, p, rate, years, extra = {}) => {
    const fv = fvOf(p, rate, years);
    return {
        tool: TOOL, route: ROUTE, mode: 'Lumpsum', name,
        steps: [{ set: ['Total Investment', p] }, { set: ['Return Rate (% p.a.)', rate] }, { set: ['Time (Years)', years] }],
        see: ['Maturity Value', 'Wealth Gained'],
        expect: [
            { label: 'Maturity Value', value: fv, tol: 1 },
            { label: 'Invested', value: p, tol: 1 },
            { label: 'Wealth Gained', value: fv - p, tol: 1 },
        ],
        ...extra,
    };
};

export default [
    core('typical: ₹1,00,000 at 12% for 10 years', 100000, 12, 10),
    core('very small: ₹100 at 1% for 1 year', 100, 1, 1),
    core('very large: ₹10 crore at 30% for 40 years', 100000000, 30, 40),
    core('boundary: 1 year at 12%', 250000, 12, 1),
    core('boundary: 0% return keeps the money as it is', 500000, 0, 10),
    core('fractional rate: 7.5% for 15 years', 300000, 7.5, 15),
    // Advanced Details: real (after-inflation) value at the default 5% inflation.
    (() => {
        const p = 100000, r = 12, y = 10, i = 5;
        const fv = fvOf(p, r, y);
        const real = fv / Math.pow(1 + i / 100, y);
        return {
            tool: TOOL, route: ROUTE, mode: 'Lumpsum / Advanced Details', name: 'inflation: real value at 5% inflation',
            steps: [{ set: ['Total Investment', p] }, { set: ['Return Rate (% p.a.)', r] }, { set: ['Time (Years)', y] }, { tap: 'Advanced Details' }],
            see: ['Real Return Rate', 'Real Purchasing Power'],
            expect: [
                { label: 'Real Return Rate', value: ((1 + r / 100) / (1 + i / 100) - 1) * 100, tol: 0.006 },
                { label: 'Real Purchasing Power', value: real, tol: 1 },
                { label: 'Wealth erosion due to inflation', value: -(fv - real), tol: 1 },
                { label: 'Wealth Multiplier', value: fv / p, tol: 0.06 },
            ],
            // G3-52: before the fraction 0.0667 shown as "0.07%", after (1.12 / 1.05 − 1) × 100 = 6.67%
        };
    })(),
    // A negative rate is a loss: called a loss, in the danger colour, never "Wealth Gained" (G3-17).
    {
        tool: TOOL, route: ROUTE, mode: 'Lumpsum', name: 'negative rate: a loss is called Loss, not Wealth Gained',
        steps: [{ set: ['Total Investment', 100000] }, { set: ['Return Rate (% p.a.)', -5] }, { set: ['Time (Years)', 10] }],
        see: ['Maturity Value', 'Loss'],
        notSee: ['Wealth Gained'],
        expect: [{ label: 'Loss', value: fvOf(100000, -5, 10) - 100000, tol: 1 }],
    },
    // The one-time amount that reaches the goal (W1-59): 10,00,000 / 1.12^10 = ₹3,21,973.
    {
        tool: TOOL, route: ROUTE, mode: 'Lumpsum / Target Goal Matcher', name: 'goal: the one-time amount needed today',
        steps: [{ set: ['Total Investment', 310585] }, { set: ['Return Rate (% p.a.)', 12] }, { set: ['Time (Years)', 10] }, { tap: 'Target Goal Matcher' }, { set: ['What is your target amount?', 1000000] }],
        expect: [{ label: 'Or invest today', value: 1000000 / Math.pow(1.12, 10), tol: 1 }],
    },
    // Reopening: a saved item opens with every input, also after a refresh.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-lump-1`, mode: 'Lumpsum / reopen', name: 'a saved item reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-lump-1', calculatorId: 'lumpsum', calculatorType: 'lumpsum', inputValues: { principal: 250000, rate: 9, years: 12, inflation: 6, targetAmount: 800000, name: 'Bonus' }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Total Investment': 250000, 'Return Rate (% p.a.)': 9, 'Time (Years)': 12 },
        expect: [{ label: 'Maturity Value', value: fvOf(250000, 9, 12), tol: 1 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-lump-old`, mode: 'Lumpsum / reopen', name: 'an older save (calculatorType "lumpsum", no id) still opens',
        seed: { saved: [{ id: 'qa-lump-old', calculatorType: 'lumpsum', inputValues: { principal: 40000, rate: 7, years: 4, name: 'old' }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Total Investment': 40000, 'Return Rate (% p.a.)': 7, 'Time (Years)': 4 },
    },
    // Target Goal Matcher: ₹5,00,000 from ₹1,00,000 at 12% in 10 years.
    {
        tool: TOOL, route: ROUTE, mode: 'Lumpsum / Target Goal Matcher', name: 'goal: shortfall, years needed and rate needed',
        steps: [{ set: ['Total Investment', 100000] }, { set: ['Return Rate (% p.a.)', 12] }, { set: ['Time (Years)', 10] }, { tap: 'Target Goal Matcher' }, { set: ['What is your target amount?', 500000] }],
        expect: [
            { label: 'Shortfall', value: 500000 - fvOf(100000, 12, 10), tol: 1 },
            { label: 'Required Time', value: Math.log(5) / Math.log(1.12), tol: 0.06 },
            { label: 'Required Rate', value: (Math.pow(5, 1 / 10) - 1) * 100, tol: 0.06 },
        ],
    },
    // At 0% the target is never reached: the matcher must not say "0.0 yrs".
    {
        tool: TOOL, route: ROUTE, mode: 'Lumpsum / Target Goal Matcher', name: 'goal at 0% return: no "Required Time 0.0 yrs"',
        steps: [{ set: ['Total Investment', 100000] }, { set: ['Return Rate (% p.a.)', 0] }, { set: ['Time (Years)', 10] }, { tap: 'Target Goal Matcher' }, { set: ['What is your target amount?', 500000] }],
        see: ['Shortfall', 'Not reached at this rate'],
        notSee: ['0.0'],
    },
    // Blank amount: nothing on screen may read NaN (the Advanced Details card divides by the amount).
    {
        tool: TOOL, route: ROUTE, mode: 'Lumpsum / Advanced Details', name: 'blank amount: no NaN in Advanced Details',
        steps: [{ set: ['Total Investment', ''] }, { tap: 'Advanced Details' }],
        see: ['Maturity Value', 'Enter an amount to see the result.'],
        notSee: ['NaNx'],
    },
    // G3-13 (owner, 29 Nov 2026): no risk badge; it only restated the return typed in.
    {
        tool: TOOL, route: ROUTE, mode: 'Lumpsum', name: 'no risk badge on the result',
        steps: [{ set: ['Total Investment', 100000] }, { set: ['Return Rate (% p.a.)', 12.5] }, { set: ['Time (Years)', 10] }],
        see: ['Maturity Value'],
        notSee: ['High Risk', 'Moderate Risk', 'Low Risk', 'Risk Risk'],
    },
];
