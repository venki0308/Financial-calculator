// Overdraft calculator: interest is charged daily on the amount used, for the days used:
//   interest = used × rate × days / 365 / 100 ; above the sanctioned limit the excess pays rate + penalty.
// Worked out here independently.
const ROUTE = '/calculator/overdraft';
const TOOL = 'overdraft';

const od = ({ limit, used, rate, days, penalty = 2, feePct = 0, annual = 0 }) => {
    const base = Math.min(used, limit);
    const excess = Math.max(0, used - limit);
    const interest = base * rate * days / 36500 + excess * (rate + penalty) * days / 36500;
    const fees = limit * feePct / 100 + annual;
    const eac = used > 0 && days > 0 ? (interest * 365 / days + fees) / used * 100 : 0;
    return { interest, fees, payable: used + interest + fees, eac, available: Math.max(0, limit - used), perDay: interest / Math.max(1, days) };
};

// Every input carries its own caption as its accessible name (aria-label), so the fields are found by the
// words on screen.
const inputs = (o) => [
    { set: ['Sanctioned OD Limit', o.limit] }, { set: ['Utilized Amount', o.used] },
    { set: ['Annual Interest Rate', o.rate] }, { set: ['Days', o.days] },
    ...(o.feePct ? [{ set: ['Processing Fee %', o.feePct] }] : []),
    ...(o.annual ? [{ set: ['Annual Charge (₹)', o.annual] }] : []),
    ...(o.penaltyField !== undefined ? [{ set: ['Excess Utilization Penalty (%)', o.penaltyField] }] : []),
];
const caseFor = (name, o, extra = {}) => {
    const r = od(o);
    return {
        tool: TOOL, route: ROUTE, mode: 'Overdraft', name,
        steps: inputs(o),
        expect: [
            { label: 'Interest Accrued', value: r.interest },
            { label: 'Available Limit', value: r.available },
            { label: 'Assessment Summary', value: r.payable },
            { label: 'Total Interest', value: r.interest },
            { label: 'Effective Cost (EAC)', value: r.eac, tol: 0.006 },
            { label: 'Daily Interest Cost', value: r.perDay },
        ],
        ...extra,
    };
};

export default [
    caseFor('typical: ₹5 lakh used of ₹10 lakh at 10.5% for 30 days', { limit: 1000000, used: 500000, rate: 10.5, days: 30 }),   // ₹4,315
    caseFor('very small: ₹1,000 used for 1 day at 9%', { limit: 10000, used: 1000, rate: 9, days: 1 }),
    caseFor('very large: ₹4 crore used of ₹5 crore at 14% for a year', { limit: 50000000, used: 40000000, rate: 14, days: 365 }),
    caseFor('boundary: over the limit, ₹12 lakh used of ₹10 lakh, 2% penalty on the excess', { limit: 1000000, used: 1200000, rate: 10.5, days: 30, penalty: 2 }),
    caseFor('fees: 1% processing fee on the limit and ₹2,000 annual charge', { limit: 1000000, used: 500000, rate: 10.5, days: 30, feePct: 1, annual: 2000 }, {
        expect: [
            { label: 'Total Fees', value: 12000 },
            { label: 'Assessment Summary', value: od({ limit: 1000000, used: 500000, rate: 10.5, days: 30, feePct: 1, annual: 2000 }).payable },
            { label: 'Effective Cost (EAC)', value: od({ limit: 1000000, used: 500000, rate: 10.5, days: 30, feePct: 1, annual: 2000 }).eac, tol: 0.006 },
        ],
    }),
    caseFor('zero: 0 days means no interest', { limit: 1000000, used: 500000, rate: 10.5, days: 0 }),
    {
        tool: TOOL, route: ROUTE, mode: 'Overdraft', name: 'range: negative days do not give negative interest',
        steps: inputs({ limit: 1000000, used: 500000, rate: 10.5, days: -30 }),
        // -30 days is held to 0 (before: interest −₹4,315 and a total below the amount used), and the screen says so
        see: ['Enter 0 to 365 days. The figures use 0 days.'],
        expect: [{ label: 'Interest Accrued', value: 0 }, { label: 'Assessment Summary', value: 500000 }],
    },
    {
        // A rate of 50% is held to the 30% top of the range, with a line saying so: 5,00,000 × 30% × 30 / 365.
        ...caseFor('range: a 50% rate is held to 30% and the screen says so', { limit: 1000000, used: 500000, rate: 30, days: 30 }),
        steps: inputs({ limit: 1000000, used: 500000, rate: 50, days: 30 }),
        see: ['Enter a rate from 0.1% to 30%. The figures use 30%.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Overdraft', name: 'range: with a ₹0 limit the gauge asks for the limit instead of "0% utilized, healthy"',
        steps: inputs({ limit: 0, used: 500000, rate: 10.5, days: 30 }),
        see: ['Enter your sanctioned limit to see how much of it you are using.'],
        notSee: ['Green (Healthy)'],
    },
    // Over the limit with a typed 0% penalty: the excess pays the normal rate only (a typed 0 used to become 2%).
    caseFor('over the limit, penalty typed as 0%: the excess pays the normal rate', { limit: 1000000, used: 1200000, rate: 10.5, days: 30, penalty: 0, penaltyField: 0 }),
    {
        tool: TOOL, route: ROUTE, mode: 'Overdraft', name: 'headline is named: total to pay back; the annual charge says it is in rupees',
        steps: [...inputs({ limit: 1000000, used: 500000, rate: 10.5, days: 30 }), { tap: 'Calculate Pre-closure / Expiry' }],
        see: ['Total to pay back (amount used + interest + fees)', 'Annual Charge (₹)'],
        // the pre-closure box had a "Months Remaining to Expiry" field that changed nothing on the screen
        notSee: ['Months Remaining to Expiry'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Date Range', name: 'date range: 1 Nov to 16 Nov 2026 is 15 days',
        steps: [...inputs({ limit: 1000000, used: 500000, rate: 10.5, days: 30 }), { tap: 'Date Range' }, { date: ['Start Date', '2026-11-01'] }, { date: ['End Date', '2026-11-16'] }],
        expect: [{ label: 'Interest Accrued', value: od({ limit: 1000000, used: 500000, rate: 10.5, days: 15 }).interest }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Pre-closure', name: 'pre-closure: 2% penalty on ₹5 lakh used',
        steps: [...inputs({ limit: 1000000, used: 500000, rate: 10.5, days: 30 }), { tap: 'Calculate Pre-closure / Expiry' }, { set: ['Pre-closure penalty %', 2] }],
        expect: [
            { label: 'Penalty Charges', value: 10000 },
            { label: 'Total to Close', value: 500000 + od({ limit: 1000000, used: 500000, rate: 10.5, days: 30 }).interest + 10000 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Flexi / Dropline', name: 'flexi: interest-only monthly EMI and the type named as Flexi',
        steps: [{ tap: 'Flexi / Dropline' }, ...inputs({ limit: 1000000, used: 500000, rate: 10.5, days: 30 })],
        see: ['Flexi OD Summary'],
        expect: [{ label: 'Monthly EMI (Interest Only)', value: 500000 * 10.5 / 1200 }],
        // (before: the snapshot said "Type: Against FD/Property" for a Flexi OD)
        expectText: [{ label: 'Type', text: 'Flexi / Dropline' }],
    },
    {
        // Dropline: ₹10 lakh limit for 84 months falls by ₹11,905 a month (month m: limit × (1 − (m − 1)/84)); once it
        // is below the ₹5 lakh used, the difference is paid back. Interest = Σ min(used, limit of month m) × 10.5% / 12.
        // Before: ₹4,375 × 84 = ₹3,67,500, as if the limit never fell.
        tool: TOOL, route: ROUTE, mode: 'Flexi / Dropline', name: 'dropline: future interest follows the falling limit (about ₹2,77,800, not ₹3,67,500)',
        steps: [{ tap: 'Flexi / Dropline' }, ...inputs({ limit: 1000000, used: 500000, rate: 10.5, days: 30 }), { set: ['Tenure (Months)', 84] }],
        see: ['Your limit falls by ₹11,905 every month'],
        expect: [{
            label: 'Future Interest (est.)',
            value: (() => { let s = 0; for (let m = 1; m <= 84; m++) s += Math.min(500000, 1000000 * (1 - (m - 1) / 84)) * 10.5 / 1200; return s; })(),
        }],
    },
    // ── Reopening a saved item: its own type and every input, also after a refresh ──
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-od-1`, mode: 'Overdraft', name: 'a saved item (stored as a Personal OD, a type since removed) reopens with its inputs as an overdraft, also after a refresh',
        seed: { saved: [{ id: 'qa-od-1', calculatorId: TOOL, calculatorType: 'Overdraft Calculator', inputValues: { mode: 'personal', limit: 200000, utilized: 50000, rate: 12, durationMode: 'days', days: 45, processingFee: 1, annualCharge: 500, excessPenalty: 2, preclosurePenalty: 0 }, resultValues: { primary: 52740 }, timestamp: 1 }] },
        fields: { 'Sanctioned OD Limit': 200000, 'Utilized Amount': 50000, 'Annual Interest Rate': 12, 'Days': 45, 'Processing Fee %': 1, 'Annual Charge (₹)': 500 },
        expect: [{ label: 'Assessment Summary', value: od({ limit: 200000, used: 50000, rate: 12, days: 45, feePct: 1, annual: 500 }).payable }],
        expectText: [{ label: 'Type', text: 'Overdraft' }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-od-flexi`, mode: 'Flexi / Dropline', name: 'a saved Flexi item reopens in Flexi with its tenure',
        seed: { history: [{ id: 'qa-od-flexi', calculatorId: TOOL, calculatorType: 'Overdraft Calculator', inputValues: { mode: 'flexi', limit: 1000000, utilized: 500000, rate: 10.5, durationMode: 'days', days: 30, processingFee: 0, annualCharge: 0, excessPenalty: 2, preclosurePenalty: 0, tenureMonths: 60, amcPct: 0, flexiCharge: 0, insurance: 0, stampDuty: 0 }, resultValues: { primary: 504315 }, timestamp: 1 }] },
        see: ['Flexi OD Summary'],
        fields: { 'Tenure (Months)': 60, 'Utilized Amount': 500000 },
        expectText: [{ label: 'Remaining Tenure', text: '60' }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-od-old`, mode: 'Overdraft', name: 'a save from an older build ({ odType: salary, limitNum, … }) still opens, as an overdraft',
        seed: { saved: [{ id: 'qa-od-old', calculatorType: 'Overdraft Calculator', inputValues: { odType: 'salary', limitNum: 300000, utilizedNum: 100000, rateNum: 11, daysNum: 60 }, resultValues: { totalInterest: 1808 }, timestamp: 1 }] },
        fields: { 'Sanctioned OD Limit': 300000, 'Utilized Amount': 100000, 'Annual Interest Rate': 11, 'Days': 60 },
        expect: [{ label: 'Interest Accrued', value: od({ limit: 300000, used: 100000, rate: 11, days: 60 }).interest }],
        expectText: [{ label: 'Type', text: 'Overdraft' }],
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'the Saved screen names the overdraft type in words',
        seed: { saved: [{ id: 'qa-od-2', calculatorId: TOOL, calculatorType: 'Overdraft Calculator', inputValues: { mode: 'flexi', limit: 1000000, utilized: 500000, rate: 10.5, durationMode: 'days', days: 30 }, resultValues: { primary: 504315 }, labels: { primary: 'od.snapshotHeadline' }, timestamp: 1 }] },
        see: ['Overdraft Calculator Flexi / Dropline Total Payable'],
    },
    {
        // Owner, 29 Nov 2026 (W2-33): the Business / Personal / Salary / Against FD-Property buttons changed nothing
        // and are gone; the choice is a plain overdraft or Flexi / Dropline (the only one with different maths).
        tool: TOOL, route: ROUTE, mode: 'Overdraft', name: 'type buttons: only Overdraft and Flexi / Dropline; same daily interest',
        steps: inputs({ limit: 200000, used: 50000, rate: 12, days: 45 }),
        see: ['[button] Overdraft', '[button] Flexi / Dropline'],
        notSee: ['Business OD', 'Personal OD', 'Salary OD', 'Against FD/Property', 'Flexi OD Summary'],
        expect: [{ label: 'Interest Accrued', value: od({ limit: 200000, used: 50000, rate: 12, days: 45 }).interest }],
        expectText: [{ label: 'Type', text: 'Overdraft' }],
    },
];
