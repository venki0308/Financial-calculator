// Asset Rebalancer (/calculator/prag): current holdings in six asset classes against a target split.
// Full Rebalance moves every class to its target; Partial only the classes more than 5 points off;
// New Investment reaches the target by adding money each month, without selling. Worked out here
// independently. The per-class "Expected Return" figures are the app's own assumptions (equity 12,
// debt 7, gold 8, real estate 10, international 11, cash 5); only the weighted average is checked.
const ROUTE = '/calculator/prag';
const TOOL = 'prag';
const ASSUMED = { equity: 12, debt: 7, gold: 8, realEstate: 10, international: 11, cash: 5 };
const NAMES = { equity: 'Equity', debt: 'Debt', gold: 'Gold', realEstate: 'Real Estate', international: 'International', cash: 'Cash/Liquid' };
const DEFAULT_TARGET = { equity: 40, debt: 25, gold: 10, realEstate: 0, international: 10, cash: 15 };

const holdSteps = (h) => Object.entries(h).map(([k, v]) => ({ set: [NAMES[k], v] }));          // nth 1 = the amount field
const targetSteps = (t) => Object.entries(t).map(([k, v]) => ({ set: [NAMES[k], v], nth: 2 })); // nth 2 = the target slider
const fmt = (v) => '₹' + Math.round(v).toLocaleString('en-IN');

function plan(h, t, mode = 'full') {
    const total = Object.values(h).reduce((s, v) => s + v, 0);
    const rows = {};
    for (const k of Object.keys(NAMES)) {
        const cur = (h[k] || 0) / total * 100, tgt = t[k] || 0;
        const diff = total * tgt / 100 - (h[k] || 0);
        const act = mode === 'partial' ? (Math.abs(cur - tgt) > 5 ? (diff > 0 ? 'BUY' : 'SELL') : 'HOLD')
            : mode === 'full' ? (Math.abs(diff) > 100 ? (diff > 0 ? 'BUY' : 'SELL') : 'HOLD') : 'HOLD';
        rows[k] = `${Math.round(cur * 10) / 10} % ${tgt} % ${act} ${act === 'HOLD' ? '-' : fmt(Math.abs(diff))}`;
    }
    const ret = (alloc) => Object.keys(NAMES).reduce((s, k) => s + (alloc[k] || 0) / 100 * ASSUMED[k], 0);
    const curAlloc = Object.fromEntries(Object.keys(NAMES).map((k) => [k, (h[k] || 0) / total * 100]));
    return { total, rows, curRet: ret(curAlloc), tgtRet: ret(t) };
}

const HOLD1 = { equity: 600000, debt: 200000, gold: 100000, cash: 100000 };

export default [
    // Full Rebalance: ₹10 lakh, 60/20/10/0/0/10 now, 40/25/10/0/10/15 wanted.
    (() => {
        const p = plan(HOLD1, DEFAULT_TARGET, 'full');
        return {
            tool: TOOL, route: ROUTE, mode: 'Full Rebalance', name: 'full: sell ₹2 lakh equity, buy debt, international and cash',
            steps: [...holdSteps(HOLD1), { tap: 'Full Rebalance' }],
            see: ['Rebalancing Actions'],
            expect: [{ label: 'Total Portfolio', value: p.total, tol: 1 }],
            // the action table row of each class (5th "Equity" line: amount label, amount field, target label, target slider, table): current %, target %, action, amount
            expectText: Object.keys(NAMES).map((k) => ({ label: NAMES[k], at: 5, within: 6, text: p.rows[k] })),
        };
    })(),
    // G3-42 / G3-43 (owner, 29 Nov 2026): no expected return, volatility or growth projection from
    // hidden market figures; the health texts and insights describe the split only.
    {
        tool: TOOL, route: ROUTE, mode: 'Full Rebalance', name: 'no expected return, volatility or projection; texts describe the split',
        steps: [...holdSteps(HOLD1), { tap: 'Full Rebalance' }],
        see: ['Portfolio Health', 'Rebalancing Actions'],
        // (the module disclaimer still mentions expected returns: disclaimer.* is the owner's text, not checked here)
        notSee: ['Risk-Return Comparison', 'Growth Projection', 'Return improvement', 'Target Portfolio', 'index funds', 'better long-term returns'],
        // Health without the fixed +15: spread 4 classes above 5% = 20, alignment 40 − 2 × 40 points off
        // = 0, cash + debt 30% = 20; 40 of 80 shown out of 100 = 50 (before: 40 + 15 = 55).
        expect: [{ label: 'Portfolio Health', value: (Math.min(20, 4 * 5) + Math.max(0, 40 - 2 * (20 + 5 + 0 + 0 + 10 + 5)) + 20) * 100 / 80, tol: 0.5 }],
    },
    // Partial: only classes more than 5 points off move, the rule is on screen, and the sale that is not
    // spent is named (G3-41, W2-15): sell ₹2 lakh equity, buy ₹1 lakh international: ₹1 lakh left to place.
    (() => {
        const p = plan(HOLD1, DEFAULT_TARGET, 'partial');
        return {
            tool: TOOL, route: ROUTE, mode: 'Partial', name: 'partial: only classes more than 5 points away from target',
            steps: [...holdSteps(HOLD1), { tap: 'Partial' }],
            see: ['Partial changes only the assets more than 5 points away from their target.', 'Left to place: ₹1,00,000'],
            expectText: Object.keys(NAMES).map((k) => ({ label: NAMES[k], at: 5, within: 6, text: p.rows[k] })),
        };
    })(),
    // New Investment: ₹7 lakh equity + ₹3 lakh debt, target 50/50, ₹10,000 a month, no selling.
    // The portfolio must grow to ₹14 lakh (7 lakh is then 50%), so ₹4 lakh must be added: 40 months
    // (G3-39; before: the ₹2 lakh shortfall against today's total ÷ ₹10,000 = 20 months).
    {
        tool: TOOL, route: ROUTE, mode: 'New Investment', name: 'new investment: months of adding money until the split is reached without selling',
        steps: [...holdSteps({ equity: 700000, debt: 300000 }), ...targetSteps({ equity: 50, debt: 50, gold: 0, international: 0, cash: 0 }),
            { tap: 'New Investment' }, { set: ['Monthly Investment for Rebalancing', 10000] }],
        see: ['Monthly Investment Plan', 'New money needed without selling: ₹4,00,000'],
        expect: [
            { label: 'Total Allocation', value: 100, tol: 0.5 },
            { label: 'Estimated time to rebalance', value: (700000 / 0.5 - 1000000) / 10000, tol: 0.5 },
        ],
    },
    // W2-12/W2-13: ₹10 lakh, 60% equity, back to 40% with ₹25,000 a month: the total must reach
    // 6,00,000 / 0.40 = ₹15 lakh, so ₹5 lakh new money, 20 months; each month split by what each class
    // still needs at ₹15 lakh (debt 3,75,000 − 2,00,000, gold 1,50,000 − 1,00,000, international 1,50,000,
    // cash 2,25,000 − 1,00,000), and the action table says BUY for those, not HOLD.
    (() => {
        const N = 600000 / 0.40, M = N - 1000000;
        const buy = { debt: N * 0.25 - 200000, gold: N * 0.10 - 100000, international: N * 0.10, cash: N * 0.15 - 100000 };
        return {
            tool: TOOL, route: ROUTE, mode: 'New Investment', name: 'new investment: ₹25,000 a month, 20 months, the table shows the monthly buys',
            steps: [...holdSteps(HOLD1), { tap: 'New Investment' }, { set: ['Monthly Investment for Rebalancing', 25000] }],
            expect: [{ label: 'Estimated time to rebalance', value: Math.ceil(M / 25000), tol: 0.5 }],
            see: Object.values(buy).map((b) => `₹${Math.round(25000 * b / M).toLocaleString('en-IN')}`).concat(['BUY']),
        };
    })(),
    // W2-14: a one-time ₹1 lakh bonus is split by the same shares (₹5 lakh would be needed in all).
    (() => {
        const N = 600000 / 0.40, M = N - 1000000;
        const debtShare = Math.round(100000 * (N * 0.25 - 200000) / M);
        return {
            tool: TOOL, route: ROUTE, mode: 'New Investment / one time', name: 'new investment: a one-time amount is split without selling',
            steps: [...holdSteps(HOLD1), { tap: 'New Investment' }, { tap: 'One time' }, { set: ['Amount added once', 100000] }],
            see: ['One Time Investment Plan', 'gets you part of the way', `₹${debtShare.toLocaleString('en-IN')}`],
        };
    })(),
    // A class held with a 0% target can only get to 0% by selling: no month count is given.
    {
        tool: TOOL, route: ROUTE, mode: 'New Investment', name: 'new investment: not possible without selling when a held class has a 0% target',
        steps: [...holdSteps(HOLD1), ...targetSteps({ equity: 40, debt: 40, gold: 10, international: 10, cash: 0 }), { tap: 'New Investment' }],
        see: ['Not possible without selling'],
        notSee: ['Estimated time to rebalance'],
    },
    // Auto-Suggest must give a split that adds up to 100% (G3-40; before 76+0+10+0+10+5 = 101).
    {
        tool: TOOL, route: ROUTE, mode: 'Auto-Suggest', name: 'auto-suggest (age 18, aggressive, wealth, ₹10 lakh) adds up to 100%',
        steps: [...holdSteps(HOLD1), { set: ['Age', 18] }, { tap: 'Aggressive' }, { tap: 'Wealth Creation' }, { tap: 'Auto-Suggest' }],
        expect: [{ label: 'Total Allocation', value: 100, tol: 0.5 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Auto-Suggest', name: 'auto-suggest (age 35, moderate, retirement) adds up to 100%',
        steps: [...holdSteps(HOLD1), { set: ['Age', 35] }, { tap: 'Moderate' }, { tap: 'Retirement' }, { tap: 'Auto-Suggest' }],
        expect: [{ label: 'Total Allocation', value: 100, tol: 0.5 }],
    },
    // Targets that do not add up to 100% cannot be traded on: no BUY/SELL amounts until they do.
    {
        tool: TOOL, route: ROUTE, mode: 'Full Rebalance', name: 'targets adding up to 110%: no buy or sell amounts',
        steps: [...holdSteps(HOLD1), ...targetSteps({ equity: 50 }), { tap: 'Full Rebalance' }],
        expect: [{ label: 'Total Allocation', value: 110, tol: 0.5 }],
        see: ['Your targets add up to 110%. Make them add up to 100% to see the steps.'],
        // the module disclaimer says 'buying and selling', so the amounts of the steps are checked instead:
        // at 110% the table would sell ₹1,00,000 equity and buy ₹50,000 debt, ₹1,00,000 international, ₹50,000 cash
        notSee: ['₹1,00,000', '₹50,000', '[button] SELL', '[button] BUY'],
    },
    // Reopening a history entry: holdings, targets, mode and the monthly amount come back.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-prag-1`, mode: 'New Investment / reopen', name: 'a history entry reopens with its holdings, mode and monthly amount',
        seed: { history: [{ id: 'qa-prag-1', calculatorId: 'prag', calculatorType: 'Asset Rebalancer', inputValues: { mode: 'newInvestment', age: 40, risk: 'moderate', goal: 'retirement', horizon: 12, holdings: { equity: 700000, debt: 300000, gold: 0, realEstate: 0, international: 0, cash: 0 }, targetAllocation: { equity: 50, debt: 50, gold: 0, realEstate: 0, international: 0, cash: 0 }, newMoneyKind: 'monthly', newMonthlyInvestment: 10000 }, resultValues: { primary: 1000000 }, timestamp: 1 }] },
        fields: { 'Equity': 700000, 'Debt': 300000, 'Monthly Investment for Rebalancing': 10000 },
        expect: [{ label: 'Estimated time to rebalance', value: 40, tol: 0.5 }],
        reload: true,
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Empty', name: 'no holdings: the empty message, no figures',
        steps: [],
        see: ['Enter your portfolio holdings'],
        notSee: ['Rebalancing Actions'],
    },
];
