// Salary hike calculator: what each mode promises and its figures, worked out here independently.
// "Find New Salary" takes the current salary and a hike % and gives the salary after the hike;
// "Find Hike %" takes the current and the new salary and gives the hike percentage.
const ROUTE = '/calculator/salary-hike';
const TOOL = 'salary-hike';

// Independent arithmetic (a hike is a percentage of the current annual salary).
const afterHike = (annual, pct) => {
    const hike = annual * pct / 100;
    return { newAnnual: annual + hike, hikeAnnual: hike, hikeMonthly: hike / 12, currentMonthly: annual / 12, newMonthly: (annual + hike) / 12 };
};
const hikePct = (current, next) => (current > 0 ? (next - current) / current * 100 : 0);

const findSalary = (name, annual, pct) => {
    const r = afterHike(annual, pct);
    return {
        tool: TOOL, route: ROUTE, mode: 'Find New Salary', name,
        steps: [{ tap: 'Find New Salary' }, { set: ['Current Annual Salary', annual] }, { set: ['Expected Hike %', pct] }],
        // the mode its name promises: a hike % is asked for and the salary after the hike is shown
        see: ['[field] Expected Hike %', 'Salary After Hike'],
        notSee: ['[field] New Annual Salary'],
        expect: [
            { label: 'Salary After Hike', value: r.newAnnual },
            { label: 'Current Monthly Salary', value: r.currentMonthly },
            { label: 'Hike Amount (Annual)', value: r.hikeAnnual },
            { label: 'Hike Amount (Monthly)', value: r.hikeMonthly },
            { label: 'New Monthly Salary', value: r.newMonthly },
        ],
    };
};
const findHike = (name, current, next) => {
    const pct = hikePct(current, next);
    const hike = next - current;
    return {
        tool: TOOL, route: ROUTE, mode: 'Find Hike %', name,
        steps: [{ tap: 'Find Hike %' }, { set: ['Current Annual Salary', current] }, { set: ['New Annual Salary', next] }],
        see: ['[field] New Annual Salary', 'Hike Percentage'],
        notSee: ['[field] Expected Hike %', 'Salary After Hike'],
        expect: [
            { label: 'Hike Percentage', value: pct, tol: 0.005 },
            { label: 'Hike Amount (Annual)', value: hike },
            { label: 'Hike Amount (Monthly)', value: hike / 12 },
        ],
    };
};

export default [
    findSalary('typical: ₹6,00,000 a year at 10%', 600000, 10),        // ₹6,60,000; ₹5,000 a month more
    findSalary('typical: ₹6,00,000 a year at 30%', 600000, 30),        // ₹7,80,000; ₹15,000 a month more
    findSalary('very small: ₹12,000 a year at 2.5%', 12000, 2.5),
    findSalary('very large: ₹5 crore a year at 45%', 50000000, 45),
    findSalary('boundary: 0% hike', 900000, 0),
    findSalary('boundary: the largest hike allowed, 200%', 1000000, 200),
    findHike('typical: ₹13,00,000 to ₹18,00,000 is 38.46%', 1300000, 1800000),
    findHike('a pay cut: ₹10,00,000 to ₹9,00,000 is -10%', 1000000, 900000),
    findHike('no change: same salary is 0%', 750000, 750000),
    findHike('very large: ₹2 crore to ₹3.1 crore', 20000000, 31000000),
    findHike('very small: ₹24,000 to ₹25,000', 24000, 25000),
    {
        tool: TOOL, route: ROUTE, mode: 'Find New Salary', name: 'blank salary: no NaN or blank result',
        steps: [{ tap: 'Find New Salary' }, { set: ['Current Annual Salary', ''] }],
        see: ['Salary After Hike'],
    },
    // Reopening: a saved item and a history entry open in their own mode with every input filled,
    // also after a refresh; the Saved screen names the mode; an entry from an older build still opens.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-saved-1`, mode: 'Find New Salary', name: 'a saved item reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-saved-1', calculatorId: 'salary-hike', calculatorType: 'Salary Hike Calculator', inputValues: { mode: 'findSalary', currentSalary: 600000, hikePct: 30, period: 2, periodUnit: 'years', inflation: 5 }, resultValues: { primary: 780000 }, timestamp: 1 }] },
        fields: { 'Current Annual Salary': 600000, 'Expected Hike %': 30, 'Projection Period': 2 },
        expect: [{ label: 'Salary After Hike', value: 780000 }, { label: 'Hike Amount (Monthly)', value: 15000 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-history-1`, mode: 'Find Hike %', name: 'a history entry reopens in Find Hike % with both salaries',
        seed: { history: [{ id: 'qa-history-1', calculatorId: 'salary-hike', calculatorType: 'Salary Hike Calculator', inputValues: { mode: 'findHike', currentSalary: 1300000, newSalaryInput: 1800000, period: 1, periodUnit: 'years' }, resultValues: { primary: 1800000 }, timestamp: 1 }] },
        fields: { 'Current Annual Salary': 1300000, 'New Annual Salary': 1800000 },
        expect: [{ label: 'Hike Percentage', value: 38.46, tol: 0.005 }],
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'the Saved screen names the mode; Open fills the calculator',
        seed: { saved: [{ id: 'qa-saved-2', calculatorId: 'salary-hike', calculatorType: 'Salary Hike Calculator', inputValues: { mode: 'findSalary', currentSalary: 600000, hikePct: 10, period: 1, periodUnit: 'years', inflation: 6.09 }, resultValues: { primary: 660000 }, timestamp: 1 }] },
        steps: [{ tap: 'Salary Hike' }, { tap: 'Salary Hike' }],
        expectUrl: `${ROUTE}?saved=qa-saved-2`,
        fields: { 'Current Annual Salary': 600000, 'Expected Hike %': 10 },
        expect: [{ label: 'Salary After Hike', value: 660000 }],
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'a saved item shows its mode in words, not the stored code',
        seed: { saved: [{ id: 'qa-saved-3', calculatorId: 'salary-hike', calculatorType: 'Salary Hike Calculator', inputValues: { mode: 'findHike', currentSalary: 1300000, newSalaryInput: 1800000, period: 1, periodUnit: 'years' }, resultValues: { primary: 1800000 }, timestamp: 1 }] },
        steps: [{ tap: 'Salary Hike' }],
        see: ['Find Hike %'], notSee: ['findHike'],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-old-1`, mode: 'Find New Salary', name: 'a save from an older build (no id, no mode) still opens with its inputs',
        seed: { saved: [{ id: 'qa-old-1', calculatorType: 'Salary Hike Calculator', inputValues: { currentSalary: 900000, hikePct: 12, period: 1, periodUnit: 'years' }, resultValues: { primary: 1008000 }, timestamp: 1 }] },
        fields: { 'Current Annual Salary': 900000, 'Expected Hike %': 12 },
        expect: [{ label: 'Salary After Hike', value: 1008000 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Find New Salary', name: 'inflation is an editable field labelled with its month; no benchmark or survey on screen',
        steps: [{ tap: 'Find New Salary' }, { set: ['Current Annual Salary', 600000] }, { set: ['Expected Hike %', 10] }, { set: ['Inflation (CPI)', 4] }],
        see: ['[field] Inflation (CPI), as of', 'Official all-India figure from MoSPI'],
        notSee: ['Industry Benchmark', 'Your Industry', 'Aon', 'Avg Hike', 'Top Performer'],
        // real hike = (1.10 / 1.04 − 1) × 100
        expect: [{ label: 'Real Hike', value: (1.1 / 1.04 - 1) * 100, tol: 0.005 }],
    },
    (() => {
        // W1-17: the projection period now has a result: the same hike once a year, year 1 = the salary after the hike.
        // ₹13,00,000 at 10% for 5 years: year 5 = 13,00,000 × 1.1^5 = ₹20,93,663; earned over the 5 years =
        // 14,30,000 × (1.1^5 − 1) / 0.1 = ₹87,30,293 (before the fix the period field changed nothing on screen).
        const y5 = 1300000 * 1.1 ** 5, earned = 1430000 * (1.1 ** 5 - 1) / 0.1;
        return {
            tool: TOOL, route: ROUTE, mode: 'Find New Salary', name: 'the projection period shows the salary year by year',
            steps: [{ tap: 'Find New Salary' }, { set: ['Current Annual Salary', 1300000] }, { set: ['Expected Hike %', 10] }, { set: ['Projection Period', 5] }],
            see: ['Salary over the projection period'],
            expect: [{ label: 'Salary in year 5', value: y5, tol: 1 }, { label: 'Total earned over the period', value: earned, tol: 2 }],
        };
    })(),
    // The bin removes a saved calculation: it asks first, and Cancel keeps it (CLAUDE.md, delete of saved data).
    // The sheet's own Remove button is the 2nd control named "Remove" (the bin is the 1st).
    {
        tool: TOOL, route: ROUTE, mode: 'Find New Salary', name: 'the bin asks before removing a save; Cancel keeps it',
        steps: [{ tap: 'Save Calculation' }, { tap: 'Remove' }, { tap: 'Cancel' }],
        see: ['Saved!'], notSee: ['Remove this saved calculation?'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Find New Salary', name: 'the bin asks before removing a save; Remove removes it',
        steps: [{ tap: 'Save Calculation' }, { tap: 'Remove' }, { tap: 'Remove', nth: 2 }],
        see: ['Save Calculation'], notSee: ['Saved!', 'Remove this saved calculation?'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'CTC Breakdown', name: 'mode opens what its name says',
        steps: [{ tap: 'CTC Breakdown' }],
        see: ['[field] Current Total CTC', 'New Total CTC'],
        notSee: ['[field] Expected Hike %'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Compare Offers', name: 'mode opens what its name says',
        steps: [{ tap: 'Compare Offers' }],
        see: ['Offer A', 'Offer B', 'Side-by-Side Comparison'],
        notSee: ['[field] Expected Hike %'],
    },
];
