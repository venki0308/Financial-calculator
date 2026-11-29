// Sukanya Samriddhi calculator, worked out here independently.
// Deposits for 15 years (₹250 to ₹1,50,000 a year), the account matures 21 years after opening.
// Each month earns rate/12 on the balance, credited once a year. Yearly mode: one deposit at the start of
// the year; monthly mode: a deposit at the start of every month. Rate: public/config.json → ssy 8.2.
//
// Rules checked on the official scheme text, Sukanya Samriddhi Account Scheme 2019 (G.S.R. 914(E),
// 12.12.2019, amended G.S.R. 288(E), 5.5.2020),
// https://www.nsiindia.gov.in/writereaddata/SchemeRules/SukanyaSamriddhiAccountSchemeRule.pdf :
//   para 4(1) at least ₹250 a financial year, in multiples of ₹50; para 4(2) at most ₹1,50,000 a year;
//   para 4(3) "Deposits may be made in the account till the completion of a period of fifteen years from
//             the date of opening of the account";
//   para 9(1) "The account shall mature on completion of a period of twenty-one years from the date of its opening".
// Worked example: opened at age 1 with ₹50,000 a year, 15 deposits = ₹7,50,000; the account matures at age 22.
const ROUTE = '/calculator/sukanya-samriddhi';
const TOOL = 'ssy';
const GOVT_RATE = 8.2;

const ssy = ({ yearly = 0, monthly = 0, rate = GOVT_RATE, age = 1 }) => {
    const annual = monthly ? monthly * 12 : yearly;
    let bal = 0;
    const balances = [];
    for (let y = 1; y <= 21; y++) {
        let int = 0;
        for (let m = 1; m <= 12; m++) {
            if (y <= 15) { if (monthly) bal += monthly; else if (m === 1) bal += yearly; }
            int += bal * rate / 1200;
        }
        bal += int;
        balances.push(bal);
    }
    const yr18 = age < 18 ? 18 - age : null;
    return { maturity: bal, invested: annual * 15, maturityAge: age + 21, at18: yr18 ? balances[yr18 - 1] * 0.5 : 0 };
};
const caseFor = (name, o, extra = {}) => {
    const r = ssy(o);
    const mode = o.monthly ? 'Monthly' : 'Yearly';
    return {
        tool: TOOL, route: ROUTE, mode, name,
        steps: [{ tap: mode }, { set: [o.monthly ? 'Monthly Deposit' : 'Annual Deposit', o.monthly || o.yearly] }, { set: ['Interest Rate', o.rate ?? GOVT_RATE] }, { set: ["Girl's Current Age", o.age ?? 1] }],
        expect: [
            { label: 'Maturity Amount', value: r.maturity, tol: 2 },
            { label: 'Total Invested', value: r.invested },
            { label: 'Interest Earned', value: r.maturity - r.invested, tol: 2 },
            { label: 'Maturity Age', value: r.maturityAge },
            { label: 'Returns Multiplier', value: r.maturity / r.invested, tol: 0.006 },
            ...(r.at18 ? [{ label: 'Eligible Amount', value: r.at18, tol: 2 }] : []),
        ],
        ...extra,
    };
};

export default [
    caseFor('typical: ₹1.5 lakh a year at 8.2%, girl aged 1', { yearly: 150000, age: 1 }),
    caseFor('very small: the ₹250 yearly minimum', { yearly: 250, age: 1 }),
    caseFor('typical: ₹50,000 a year, girl aged 5 (matures at 26)', { yearly: 50000, age: 5 }),
    caseFor('monthly: ₹5,000 a month', { monthly: 5000, age: 2 }),
    caseFor('monthly: ₹12,500 a month (the ₹1.5 lakh cap)', { monthly: 12500, age: 0 }),
    caseFor('boundary: girl aged 10 (the oldest allowed)', { yearly: 100000, age: 10 }),
    {
        tool: TOOL, route: ROUTE, mode: 'Yearly', name: 'default rate is the Government rate from the live rates (8.2%)',
        steps: [],
        see: [`[field] Interest Rate = ${GOVT_RATE}`, `Current rate: ${GOVT_RATE}% p.a.`],
    },
    {
        // Monthly mode at ₹5,000 a month = ₹60,000 a year: the share card (and PDF, Excel, share text, saved card)
        // must show ₹60,000 as the annual deposit, not the yearly field's ₹50,000 left from the other tab.
        tool: TOOL, route: ROUTE, mode: 'Monthly', name: 'monthly mode: the share card shows the deposit actually used',
        // Before: share card "Annual Deposit ₹50,000" next to "Total Invested ₹9,00,000"; after: ₹60,000 (5,000 × 12).
        steps: [{ tap: 'Monthly' }, { set: ['Monthly Deposit', 5000] }],
        expect: [{ label: 'Annual Deposit', value: 5000 * 12 }, { label: 'Total Invested', value: 5000 * 12 * 15 }],
    },
    {
        // para 4(3): deposits for 15 years from opening; para 9(1): matures 21 years from opening.
        tool: TOOL, route: ROUTE, mode: 'Scheme Rules', name: 'rules say deposits run for 15 years, as the figures do',
        steps: [{ tap: 'Scheme Rules' }],
        see: ['You deposit for 15 years. The account matures 21 years after it is opened.'],
        notSee: ['14 years'],
    },
    // G4-N2 (para 4(1): multiples of ₹50, at least ₹250 a financial year). Before: the monthly field took ₹21
    // and any rupee amount. After: ₹50 to ₹12,500 a month in steps of ₹50, said under the field.
    // ₹5,025 a month is used as ₹5,050 (nearest ₹50): ₹60,600 a year, ₹9,09,000 in 15 years.
    {
        ...caseFor('monthly: ₹5,025 a month is used as ₹5,050, and the field says so', { monthly: 5050, age: 2 }),
        steps: [{ tap: 'Monthly' }, { set: ['Monthly Deposit', 5025] }, { set: ['Interest Rate', GOVT_RATE] }, { set: ["Girl's Current Age", 2] }],
        see: ['Deposits go in multiples of ₹50, so the figures use ₹5,050 a month.', '₹50 to ₹12,500 a month, in multiples of ₹50.'],
    },
    {
        ...caseFor('monthly: ₹20 a month is raised to the ₹50 minimum, with a line saying so', { monthly: 50, age: 2 }),
        steps: [{ tap: 'Monthly' }, { set: ['Monthly Deposit', 20] }, { set: ['Interest Rate', GOVT_RATE] }, { set: ["Girl's Current Age", 2] }],
        see: ['Lowest allowed is ₹50. We used ₹50.'],
    },
    {
        // G4-N3: para 8(1) withdrawal up to 50% of the balance at the end of the previous financial year, for
        // education, after 18 or passing Class 10; para 9(2) the account may be CLOSED early for her marriage
        // once she is 18 (not a withdrawal). Before: "50% after girl turns 18 for education/marriage".
        tool: TOOL, route: ROUTE, mode: 'Scheme Rules', name: 'rules: withdrawal is for studies; marriage is an early closure after 18',
        steps: [{ tap: 'Scheme Rules' }],
        see: ["Up to half of last year's closing balance, for her studies, once she turns 18 or passes Class 10. The account can be closed early for her marriage once she is 18."],
        notSee: ['education/marriage'],
    },
    // Reopening: every input of its deposit mode comes back, also after a refresh.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ssy-1`, mode: 'Monthly', name: 'a saved monthly plan reopens in Monthly with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-ssy-1', calculatorId: 'ssy', calculatorType: 'ssy', inputValues: { mode: 'monthly', monthly: 4000, annual: 48000, rate: 8.2, childAge: 3 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Monthly Deposit': 4000, 'Interest Rate': 8.2, "Girl's Current Age": 3 },
        expect: [{ label: 'Maturity Amount', value: ssy({ monthly: 4000, age: 3 }).maturity, tol: 2 }, { label: 'Maturity Age', value: 24 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ssy-h1`, mode: 'Yearly', name: 'a history entry reopens in Yearly with its inputs',
        seed: { history: [{ id: 'qa-ssy-h1', calculatorId: 'ssy', calculatorType: 'SSY Calculator', inputValues: { mode: 'yearly', annual: 120000, rate: 8.2, childAge: 6 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Annual Deposit': 120000, "Girl's Current Age": 6 },
        expect: [{ label: 'Maturity Amount', value: ssy({ yearly: 120000, age: 6 }).maturity, tol: 2 }],
    },
    {
        // Saves before 29 Nov 2026 stored { annual, rate, childAge } and no id.
        tool: TOOL, route: `${ROUTE}?saved=qa-ssy-old`, mode: 'Yearly', name: 'a save from an older build still opens with its inputs',
        seed: { saved: [{ id: 'qa-ssy-old', calculatorType: 'ssy', inputValues: { annual: 75000, rate: 8.2, childAge: 2 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Annual Deposit': 75000, "Girl's Current Age": 2 },
        expect: [{ label: 'Total Invested', value: 75000 * 15 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Yearly', name: 'blank deposit falls back to the ₹250 minimum, no NaN',
        steps: [{ tap: 'Yearly' }, { set: ['Annual Deposit', ''] }],
        expect: [{ label: 'Total Invested', value: 250 * 15 }],
    },
];
