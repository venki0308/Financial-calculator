// Smart Planner (/financial-advisor): income, age, expenses, savings and EMI in; a score, a monthly
// budget, a loan check and one plan per goal out. Every figure is worked out here independently,
// following the rules the screen itself states (5x income, 20% down payment, 25x yearly need, 12% a
// year, 40% of take-home pay for EMIs).
const ROUTE = '/financial-advisor';
const TOOL = 'smart-planner';

// New-regime income tax for a salary (FY 2025-26 onwards): ₹75,000 standard deduction, slabs, the
// 87A rebate up to ₹12 lakh with marginal relief, surcharge above ₹50 lakh (new regime: 10/15/25%),
// 4% cess. (Marginal relief on the surcharge is left out: the cases stay far from those edges.)
// Source (read 29 Nov 2026): https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1
// "Tax Slabs for AY 2026-27", new regime u/s 115BAC: slabs 0 / 5 / 10 / 15 / 20 / 25 / 30% at 4, 8, 12,
// 16, 20, 24 lakh; rebate u/s 87A up to ₹60,000 when taxable income does not exceed ₹12,00,000;
// surcharge 10% above ₹50 lakh, 15% above ₹1 crore, 25% above ₹2 crore (25% also above ₹5 crore);
// "Health & Education cess @ 4% ... on the amount of income tax plus Surcharge".
// Worked example (G7-17): ₹1 crore a month = ₹12 crore a year; taxable 12,00,00,000 - 75,000 =
// 11,99,25,000; slab tax 3,00,000 + 30% x (11,99,25,000 - 24,00,000) = 3,55,57,500; surcharge 25% =
// 88,89,375; cess 4% of 4,44,46,875 = 17,77,875; tax 4,62,24,750; take-home (12,00,00,000 - 4,62,24,750)
// / 12 = ₹61,47,938 a month (before the fix the screen showed ₹69,18,350: no surcharge).
const tax = (gross) => {
    const ti = Math.max(0, gross - 75000);
    const slabs = [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]];
    let t = 0, prev = 0;
    for (const [upto, rate] of slabs) { if (ti <= prev) break; t += (Math.min(ti, upto) - prev) * rate; prev = upto; }
    t = ti <= 1200000 ? 0 : Math.min(t, ti - 1200000);
    const sur = ti > 20000000 ? 0.25 : ti > 10000000 ? 0.15 : ti > 5000000 ? 0.10 : 0;
    return Math.round(t * (1 + sur) * 1.04);
};
const sipFor = (corpus, years, rate = 12) => { const r = rate / 1200, n = years * 12; return corpus / ((((1 + r) ** n - 1) / r) * (1 + r)); };

const setInputs = ({ income, age, expenses, savings, emi }) => [
    { set: ['Monthly Income', income] }, { set: ['Age', age] }, { set: ['Monthly Expenses', expenses] },
    { set: ['Existing Savings', savings] }, { set: ['Existing EMI', emi] },
];
const DEFAULTS = { income: 50000, age: 28, expenses: 25000, savings: 100000, emi: 0 };

// Take-home pay a month, and the money left after tax, expenses and EMIs (G7-19: the surplus and the
// savings rate are worked out on take-home pay, not on gross income).
const postTax = (income) => Math.round((income * 12 - tax(income * 12)) / 12);
const surplus = ({ income, expenses, emi }) => postTax(income) - expenses - emi;

const score = ({ income, age, expenses, savings, emi }) => {
    const post = postTax(income);
    const sr = post > 0 ? surplus({ income, expenses, emi }) / post * 100 : 0;
    const er = post > 0 ? emi / post * 100 : 0;
    const em = expenses > 0 ? savings / expenses : 0;
    let s = sr >= 30 ? 30 : sr >= 20 ? 22 : sr >= 10 ? 12 : 5;
    s += er <= 20 ? 25 : er <= 30 ? 18 : er <= 40 ? 10 : 3;
    s += em >= 6 ? 25 : em >= 3 ? 15 : 5;
    s += Math.max(0, Math.min(20, Math.round(sr / Math.min(100 - age, 80) * 20)));
    return Math.min(100, s);
};

const budget = (name, inp, goal = 'Retirement', extra = {}) => {
    const post = Math.round((inp.income * 12 - tax(inp.income * 12)) / 12);
    return {
        tool: TOOL, route: ROUTE, mode: 'Your Plan', name,
        steps: [...setInputs(inp), { tap: goal }, { tap: 'Generate My Plan' }],
        see: ['Monthly Budget', 'Loan Eligibility'],
        expect: [
            { label: 'Financial Score', value: score(inp) },
            { label: 'Gross Income', value: inp.income },
            { label: 'Est. Post-Tax', value: post, tol: 1 },
            { label: 'Expenses', value: inp.expenses },
            { label: 'Net Monthly Income (post-tax)', value: post, tol: 1 },
            { label: 'Max EMI allowed (40% of NMI)', value: post * 0.4, tol: 1 },
            { label: 'NEEDS', value: post * 0.5, tol: 1 },
            { label: 'WANTS', value: post * 0.3, tol: 1 },
            { label: 'SAVINGS', value: post * 0.2, tol: 1 },
            { label: 'Money left after tax, expenses and EMIs', value: surplus(inp), tol: 1 },
        ],
        ...extra,
    };
};

// G7-20 / W3-50 (owner, 29 Nov 2026): today's need grows by the inflation rate the user enters (default 5%)
// to the retirement year. Before -> after (age 28, ₹25,000 a month, 32 years, 5%): corpus ₹1,12,50,000 ->
// 1.5 x 25,000 x 1.05^32 x 12 x 25 = ₹5,36,05,592, pension ₹37,500 -> ₹1,78,685 a month (rupees of 2058).
const retirement = (name, inp, infl = 5) => {
    const retireAge = Math.max(60, inp.age + 1), years = retireAge - inp.age;
    const need = inp.expenses * 1.5 * (1 + infl / 100) ** years, corpus = need * 12 * 25;   // 25 years of it (4% rule)
    return {
        tool: TOOL, route: ROUTE, mode: 'Retirement plan', name,
        steps: [...setInputs(inp), { tap: 'Retirement' }, ...(infl === 5 ? [] : [{ set: ['Inflation Rate (%)', infl] }]),
            { tap: 'Generate My Plan' }, { tap: 'Retirement' }],
        see: ['Goal-wise Financial Plan'],
        expect: [
            { label: 'Retirement Corpus', value: corpus },
            { label: 'Monthly SIP Required', value: sipFor(corpus, years), tol: 1 },
            { label: 'Monthly Pension (est.)', value: need },
        ],
    };
};

const house = (name, inp) => {
    const afford = inp.income * 12 * 5, down = afford * 0.2;
    return {
        tool: TOOL, route: ROUTE, mode: 'House plan', name,
        steps: [...setInputs(inp), { tap: 'Buy House' }, { tap: 'Generate My Plan' }, { tap: 'Buy House' }],
        see: ['Goal-wise Financial Plan'],
        expect: [
            { label: 'Home Loan Affordability', value: afford },
            { label: 'Recommended Max EMI', value: Math.round(inp.income * 0.28) },
            { label: 'Down Payment Target', value: down },
        ],
    };
};

export default [
    budget('typical: the default ₹50,000 a month, no tax', DEFAULTS),
    // G7-19 before → after: ₹1,50,000 gross, ₹60,000 expenses, ₹20,000 EMI: the surplus was 1,50,000 - 80,000 =
    // ₹70,000 (gross); now take-home 1,37,433 - 80,000 = ₹57,433 (tax 1,50,800 a year: 1,20,000 + 20% x 1,25,000, + 4%).
    budget('typical: ₹1,50,000 a month, taxed in the new regime', { income: 150000, age: 35, expenses: 60000, savings: 500000, emi: 20000 }),
    budget('very large: ₹1 crore a month, tax includes the surcharge', { income: 10000000, age: 45, expenses: 2000000, savings: 50000000, emi: 0 }),
    budget('very small: the smallest income, ₹5,000 a month', { income: 5000, age: 22, expenses: 4000, savings: 0, emi: 0 }),
    retirement('typical: retirement at 60 from age 28', DEFAULTS),
    retirement('boundary: age 70, one year to go', { income: 80000, age: 70, expenses: 30000, savings: 2000000, emi: 0 }),
    retirement('typical: retirement with 6% inflation typed in', DEFAULTS, 6),
    retirement('boundary: 0% inflation, the need stays at today\'s rupees', DEFAULTS, 0),
    house('typical: house from ₹50,000 a month', DEFAULTS),
    {
        tool: TOOL, route: ROUTE, mode: 'Car plan', name: 'car budget and down payment; the EMI is not shown without interest',
        // G7-15 / W3-49, owner 29 Nov 2026: no EMI without the user's loan rate; a link to the Car Loan EMI calculator.
        steps: [{ tap: 'Buy Car' }, { tap: 'Generate My Plan' }, { tap: 'Buy Car' }],
        see: ['Affordable Car Budget', '[button] Work out the EMI with your own loan rate'],
        notSee: ['Estimated Car EMI'],
        expect: [
            { label: 'Affordable Car Budget', value: 50000 * 15 },
            { label: 'Down Payment (20%)', value: 50000 * 15 * 0.2 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Your Plan', name: 'zero: no expenses gives no Infinity months',
        steps: [...setInputs({ ...DEFAULTS, expenses: 0 }), { tap: 'Wealth Growth' }, { tap: 'Generate My Plan' }],
        see: ['Emergency Fund', 'Enter your monthly expenses to see how many months your savings cover.'],
        notSee: ['Infinity', 'Emergency fund covers only'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Your Income', name: 'range: expenses above income are kept as typed and explained',
        steps: [...setInputs({ ...DEFAULTS, expenses: 60000 })],
        see: ['[field] Monthly Expenses = 60,000', 'Your expenses are more than your monthly income.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Your Plan', name: 'range: expenses above income are kept in the plan, the money left is negative',
        steps: [...setInputs({ ...DEFAULTS, expenses: 60000 }), { tap: 'Wealth Growth' }, { tap: 'Generate My Plan' }],
        // take-home 50,000 (no tax) - 60,000 expenses = -10,000
        expect: [{ label: 'Expenses', value: 60000 }, { label: 'Money left after tax, expenses and EMIs', value: surplus({ ...DEFAULTS, expenses: 60000 }), tol: 1 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Your Plan', name: 'help: goal cards give examples, not promises',
        steps: [{ tap: 'Wealth Growth' }, { tap: 'Generate My Plan' }, { tap: 'Wealth Growth' }],
        see: ['If it grows 12% a year (an example, not a promise)'],
        notSee: ['Power of compounding', 'faster than most', 'Invest in equity mutual funds'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Select Goals', name: 'the plan button waits for a goal',
        see: ['[button] Generate My Plan (disabled)'],
    },
];
