// Goal Planner (/goal-planner): the goal's cost today grows with inflation to the target year; the
// savings already made grow at the expected return; the monthly SIP (paid at the start of each month,
// monthly compounding) covers the rest. Worked out here independently.
const ROUTE = '/goal-planner';
const TOOL = 'goal-planner';

const plan = ({ cost, saved = 0, years, infl, ret }) => {
    const target = cost * (1 + infl / 100) ** years;                 // cost in the target year
    const r = ret / 100 / 12, n = years * 12;
    const savedLater = saved * (1 + r) ** n;                          // today's savings at the target year
    const gap = Math.max(0, target - savedLater);
    const sip = gap / ((((1 + r) ** n - 1) / r) * (1 + r));
    return { target, sip, invest: sip * n, returns: gap - sip * n, savedLater, real: ((1 + ret / 100) / (1 + infl / 100) - 1) * 100 };
};

const fmt = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

const goal = (name, preset, inp, extra = {}) => {
    const p = plan(inp);
    return {
        tool: TOOL, route: ROUTE, mode: preset, name,
        steps: [
            { tap: preset },
            { set: ['Current Cost', inp.cost] },
            { set: ['Current Saving', inp.saved ?? 0] },
            { set: ['Target Years', inp.years] },
            { set: ['Inflation Rate (%)', inp.infl] },
            { set: ['Expected Return (%)', inp.ret] },
        ],
        see: ['Monthly SIP Needed'],
        expect: [
            { label: 'Monthly SIP Needed', value: p.sip },
            { label: 'Total to Invest', value: p.invest },
            { label: 'Returns Earned', value: p.returns },
            { label: 'Real Rate of Return', value: p.real, tol: 0.05 },
        ],
        // "Future Target Cost", "(", "10", "Y)", "₹81,44,473" are separate screen lines: read the amount as text
        expectText: [{ label: 'Future Target Cost', text: `${inp.years} Y) ${fmt(p.target)}`, within: 4 }],
        ...extra,
    };
};

export default [
    goal('typical: house ₹50 lakh in 10 years, 5% inflation, 12% return', 'House Purchase', { cost: 5000000, years: 10, infl: 5, ret: 12 }),
    goal('typical: education ₹20 lakh in 15 years with ₹2 lakh saved', 'Child Education', { cost: 2000000, saved: 200000, years: 15, infl: 6, ret: 10 }),
    // W3-47: the savings already made are the third part of the target, so the three parts add up
    // (SIP invested + returns + savings grown = Future Target Cost).
    (() => {
        const inp = { cost: 2000000, saved: 200000, years: 15, infl: 6, ret: 10 };
        const p = plan(inp);
        const c = goal('result: the three parts add up to the target (savings grown shown)', 'Child Education', inp);
        c.expect.push({ label: 'Your current savings grow to', value: p.savedLater });
        return c;
    })(),
    goal('very small: ₹10,000 in 1 year at 1% return', 'Custom Goal', { cost: 10000, years: 1, infl: 3, ret: 1 }),
    goal('very large: ₹100 crore in 40 years, 20% inflation, 30% return', 'Retirement', { cost: 1000000000, years: 40, infl: 20, ret: 30 }),
    goal('boundary: 0% inflation, the target is today\'s cost', 'Car Purchase', { cost: 1000000, years: 3, infl: 0, ret: 8 }, {
        notSee: ['Inflation-adjusted'],
    }),
    goal('boundary: goal already covered by savings, nothing more to invest', 'House Purchase', { cost: 5000000, saved: 5000000, years: 10, infl: 5, ret: 12 }),
    {
        tool: TOOL, route: ROUTE, mode: 'Goal list', name: 'help: the note says projections include inflation (they do)',
        see: ['Goal Projections', 'by the inflation rate you enter'],
        notSee: ['They do not account for inflation'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'House Purchase', name: 'label: saving a goal does not say "My Loans"',
        steps: [{ tap: 'House Purchase' }],
        see: ['Monthly SIP Needed', '[button] Save Goal'],
        notSee: ['Save to My Loans'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'House Purchase', name: 'label: after saving, the screen says where the goal is kept',
        steps: [{ tap: 'House Purchase' }, { tap: 'Save Goal' }, { tap: 'Save', nth: 1 }, { wait: 300 }],
        see: ['Saved. Find it in Saved Calculations.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Retirement', name: 'help: the retirement cost says it is the money wanted at retirement, in today\'s rupees',
        steps: [{ tap: 'Retirement' }],
        see: ["The money you want to have when you retire, in today's rupees"],
    },
    // Reopening: a saved goal and a history entry open as that goal with every input filled, also after a refresh.
    (() => {
        const inp = { cost: 3000000, saved: 250000, years: 12, infl: 6, ret: 11 };
        const p = plan(inp);
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-goal-1`, mode: 'Car Purchase', name: 'a saved goal reopens with its inputs, also after a refresh',
            seed: { saved: [{ id: 'qa-goal-1', calculatorId: 'goal-planner', calculatorType: 'Goal Planner', inputValues: { mode: 'car', currentCost: inp.cost, currentSavings: inp.saved, targetYears: inp.years, inflationRate: inp.infl, expectedReturn: inp.ret, name: 'My car' }, resultValues: { primary: p.sip }, timestamp: 1 }] },
            see: ['Car Purchase'],
            fields: { 'Current Cost': inp.cost, 'Current Saving': inp.saved, 'Target Years': inp.years, 'Inflation Rate (%)': inp.infl, 'Expected Return (%)': inp.ret },
            expect: [{ label: 'Monthly SIP Needed', value: p.sip }],
            reload: true,
        };
    })(),
    (() => {
        const inp = { cost: 800000, saved: 0, years: 4, infl: 5, ret: 9 };
        const p = plan(inp);
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-goal-h1`, mode: 'Custom Goal', name: 'a history entry reopens with its inputs',
            seed: { history: [{ id: 'qa-goal-h1', calculatorId: 'goal-planner', calculatorType: 'Goal Planner', inputValues: { mode: 'custom', currentCost: inp.cost, currentSavings: 0, targetYears: inp.years, inflationRate: inp.infl, expectedReturn: inp.ret }, resultValues: { primary: p.sip }, timestamp: 1 }] },
            see: ['Custom Goal'],
            fields: { 'Current Cost': inp.cost, 'Target Years': inp.years, 'Inflation Rate (%)': inp.infl, 'Expected Return (%)': inp.ret },
            expect: [{ label: 'Monthly SIP Needed', value: p.sip }],
        };
    })(),
    (() => {
        // A save from before 29 Nov 2026: goal kind in goalType, no mode, no tool id.
        const inp = { cost: 5000000, saved: 100000, years: 10, infl: 5, ret: 12 };
        const p = plan(inp);
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-goal-old`, mode: 'House Purchase', name: 'a save from an older build still opens as its goal with its inputs',
            seed: { saved: [{ id: 'qa-goal-old', calculatorType: 'Goal Planner', inputValues: { currentCost: inp.cost, targetYears: inp.years, expectedReturn: inp.ret, currentSavings: inp.saved, inflationRate: inp.infl, goalType: 'house', name: 'Goal House' }, resultValues: { primary: p.sip, label: 'Monthly SIP' }, timestamp: 1 }] },
            see: ['House Purchase'],
            fields: { 'Current Cost': inp.cost, 'Current Saving': inp.saved, 'Target Years': inp.years },
            expect: [{ label: 'Monthly SIP Needed', value: p.sip }],
        };
    })(),
    // The Saved screen names the goal and every figure as the planner does, with units.
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'the saved goal card names the goal, its name and figures with units',
        seed: { saved: [{ id: 'qa-goal-2', calculatorId: 'goal-planner', calculatorType: 'Goal Planner', inputValues: { mode: 'house', currentCost: 5000000, currentSavings: 0, targetYears: 10, inflationRate: 5, expectedReturn: 12, name: 'Dream home' },
            resultValues: { primary: 36090, targetFV: 8144473, invested: 4330800, returns: 3813673 },
            labels: { primary: 'goalPlanner.monthlySIP', currentCost: 'goalPlanner.currentCost', targetYears: 'goalPlanner.targetYears', inflationRate: 'goalPlanner.inflationRate', expectedReturn: 'goalPlanner.expectedReturn', targetFV: 'goalPlanner.targetCost' },
            units: { targetYears: 'number', inflationRate: 'pct', expectedReturn: 'pct' }, timestamp: 1 }] },
        steps: [{ tap: 'Goal Planner' }],
        see: ['House Purchase', 'Dream home', 'Monthly SIP Needed', '₹36,090', 'Inflation Rate (%)', '5%', '12%'],
        notSee: ['₹10', 'label', 'Monthly SIP Monthly'],
    },
    {
        // G5-06 / G4-30 / W3-54 on the saved card: a count of months is not rupees, a stored code is not shown,
        // the loan method is in words.
        tool: 'saved', route: '/profile/saved', mode: 'Saved screen', name: 'saved card: months are not ₹, method in words, no raw keys',
        seed: { saved: [{ id: 'qa-saved-kvp', calculatorId: 'kvp', calculatorType: 'KVP Calculator', inputValues: { investment: 100000, method: 'reducing', enableReminder: false, reminderDate: 5 },
            resultValues: { primary: 200000, doublingMonths: 115, label: 'Maturity Amount' },
            labels: { investment: 'saved.label.amount', doublingMonths: 'saved.label.months' }, timestamp: 1 }] },
        steps: [{ tap: 'KVP' }],
        see: ['115', 'Reducing Balance'],
        notSee: ['₹115', 'enable Reminder', 'reminder Date', 'Maturity Amount'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'House Purchase', name: 'range: years above 40 are held at 40, no NaN',
        steps: [{ tap: 'House Purchase' }, { set: ['Target Years', 99] }],
        see: ['[field] Target Years = 40', 'Future Target Cost'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'House Purchase', name: 'zero/blank: a blank cost falls back to the smallest cost, no NaN',
        steps: [{ tap: 'House Purchase' }, { set: ['Current Cost', ''] }],
        see: ['Monthly SIP Needed'],
    },
];
