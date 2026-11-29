// CAGR calculator (/calculator/cagr): the steady yearly growth rate that turns the initial value into
// the final value over the period. Worked out here independently.
const ROUTE = '/calculator/cagr';
const TOOL = 'cagr';

const cagrOf = (a, b, years) => (b === 0 ? -100 : (Math.pow(b / a, 1 / years) - 1) * 100);

const core = (name, a, b, years, extra = {}) => {
    const c = cagrOf(a, b, years);
    return {
        tool: TOOL, route: ROUTE, mode: 'CAGR', name,
        steps: [{ set: ['Initial Value', a] }, { set: ['Final Value', b] }, { set: ['Time Period (Years)', years] }],
        see: ['Effective CAGR', 'Absolute Return'],
        expect: [
            { label: 'Effective CAGR', value: c, tol: 0.006 },
            { label: 'Absolute Gain', value: b - a, tol: 1 },
            { label: 'Absolute Return', value: (b / a - 1) * 100, tol: 0.06 },
        ],
        ...extra,
    };
};

export default [
    core('typical: ₹1,00,000 to ₹2,00,000 in 5 years is 14.87%', 100000, 200000, 5),
    core('very small: ₹100 to ₹101 in 1 year is 1%', 100, 101, 1),
    core('very large: ₹1 crore to ₹100 crore in 30 years', 10000000, 1000000000, 30),
    core('boundary: 1 year', 50000, 56000, 1),
    core('half years: 2.5 years', 100000, 130000, 2.5),
    core('no change: same value is 0%', 100000, 100000, 7),
    // Final below initial: a loss must read as a loss (negative CAGR, "Absolute Loss", and no plus sign).
    // G3-23: before "Absolute Gain +-₹1,00,000"; after "Absolute Loss -₹1,00,000".
    ...[[200000, 100000, 5, 'loss: ₹2,00,000 to ₹1,00,000 in 5 years is -12.94%'], [100000, 0, 3, 'total loss: final value 0 is -100%']].map(([a, b, y, name]) => {
        const c = core(name, a, b, y);
        return {
            ...c, see: ['Effective CAGR', 'Absolute Loss'], notSee: ['+', 'Absolute Gain'],
            expect: c.expect.map((e) => (e.label === 'Absolute Gain' ? { ...e, label: 'Absolute Loss' } : e)),
        };
    }),
    // A blank initial value or period has no CAGR; the screen must not work one out from ₹1 or 0.1 years (G3-24, W2-19).
    {
        tool: TOOL, route: ROUTE, mode: 'CAGR', name: 'blank initial value: no CAGR worked out from ₹1',
        steps: [{ set: ['Initial Value', ''] }, { set: ['Final Value', 200000] }, { set: ['Time Period (Years)', 5] }],
        see: ['Enter the starting value and the number of years'],
        notSee: ['1048.70'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'CAGR', name: 'blank period: no CAGR worked out over 0.1 years',
        steps: [{ set: ['Initial Value', 100000] }, { set: ['Final Value', 200000] }, { set: ['Time Period (Years)', ''] }],
        see: ['Enter the starting value and the number of years'],
        notSee: ['102300.00'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'CAGR', name: '0 years: asks for the years instead of a figure',
        steps: [{ set: ['Initial Value', 100000] }, { set: ['Final Value', 70000] }, { set: ['Time Period (Years)', 0] }],
        see: ['Enter the starting value and the number of years'],
        notSee: ['-97.18'],
    },
    // Advanced Details: Rule of 72.
    {
        tool: TOOL, route: ROUTE, mode: 'CAGR / Advanced Details', name: 'doubling time by the Rule of 72',
        steps: [{ set: ['Initial Value', 100000] }, { set: ['Final Value', 200000] }, { set: ['Time Period (Years)', 5] }, { tap: 'Advanced Details' }],
        // "4.8y" is checked as text: the harness reads a figure followed straight by a letter as 4
        expectText: [{ label: 'Estimated Doubling Time', text: `${(72 / cagrOf(100000, 200000, 5)).toFixed(1)}y` }],
    },
    // Target Goal Matcher: ₹5,00,000, counted from TODAY's value ₹2,00,000 (W2-17). Before: 38.0% and
    // 11.6 years, both from the original ₹1,00,000; after: (5/2)^(1/5) − 1 = 20.1% to reach it in 5 more
    // years, and ln 2.5 / ln 1.1487 = 6.6 more years at the same 14.87%.
    {
        tool: TOOL, route: ROUTE, mode: 'CAGR / Target Goal Matcher', name: 'goal: shortfall, rate needed in 5 more years, more years needed at 14.87%',
        steps: [{ set: ['Initial Value', 100000] }, { set: ['Final Value', 200000] }, { set: ['Time Period (Years)', 5] }, { tap: 'Target Goal Matcher' }, { set: ['What is your target amount?', 500000] }],
        see: ['To reach in 5 more yrs', 'More years from today'],
        expect: [
            { label: 'Shortfall', value: 300000, tol: 1 },
            { label: 'Required Rate', value: (Math.pow(2.5, 1 / 5) - 1) * 100, tol: 0.06 },
            { label: 'Required Time', value: Math.log(2.5) / Math.log(1 + cagrOf(100000, 200000, 5) / 100), tol: 0.06 },
        ],
    },
    // With a loss the target is never reached at that CAGR: no "Required Time 0.0 yrs" (G3-15, W2-18).
    {
        tool: TOOL, route: ROUTE, mode: 'CAGR / Target Goal Matcher', name: 'goal with a loss: no "Required Time 0.0 yrs"',
        steps: [{ set: ['Initial Value', 200000] }, { set: ['Final Value', 150000] }, { set: ['Time Period (Years)', 5] }, { tap: 'Target Goal Matcher' }, { set: ['What is your target amount?', 500000] }],
        see: ['Required Time', 'Not reachable at this growth rate'],
        notSee: ['0.0'],
    },
    // Reopening, and the Saved card writes the CAGR as a percentage, not as rupees (G3-22: before "₹15").
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-cagr-1`, mode: 'CAGR / reopen', name: 'a saved item reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-cagr-1', calculatorId: 'cagr', calculatorType: 'cagr', primaryFormat: 'pct', inputValues: { initial: 150000, final: 400000, years: 6, targetAmount: 600000, name: 'Fund' }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Initial Value': 150000, 'Final Value': 400000, 'Time Period (Years)': 6 },
        expect: [{ label: 'Effective CAGR', value: cagrOf(150000, 400000, 6), tol: 0.006 }],
        reload: true,
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'saved CAGR card shows the CAGR as a percentage',
        seed: { saved: [{ id: 'qa-cagr-2', calculatorId: 'cagr', calculatorType: 'cagr', primaryFormat: 'pct', labels: { primary: 'cagr.effectiveCAGR' }, inputValues: { initial: 100000, final: 200000, years: 5 }, resultValues: { primary: cagrOf(100000, 200000, 5), gain: 100000 }, timestamp: 1 }] },
        see: [`${cagrOf(100000, 200000, 5).toFixed(2)}%`],
        notSee: ['₹15'],
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'an older CAGR save (no format) still shows a percentage once migrated',
        seed: { saved: [{ id: 'qa-cagr-old', calculatorType: 'cagr', inputValues: { initial: 100000, final: 200000, years: 5, name: 'old' }, resultValues: { primary: cagrOf(100000, 200000, 5), label: 'CAGR %', invested: 100000, returns: 100000 }, timestamp: 1 }] },
        see: [`${cagrOf(100000, 200000, 5).toFixed(2)}%`],
        notSee: ['₹15'],
    },
];
