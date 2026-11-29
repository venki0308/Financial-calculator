// EPF calculator, worked out here independently.
// Each month: employee 12% (+ VPF) of basic + DA; employer 12% of which 8.33% of the wage up to the
// ₹25,000 ceiling (from 17 Sep 2026; was ₹15,000) goes to EPS (pension), the rest to EPF.
// Interest: monthly running balance, a month's contribution earning from the next month, credited
// once a year; the salary rises by the yearly hike. A balance already in the account (from the
// passbook) earns the same interest from the first month.
//
// Official sources (read 29 Nov 2026):
//  - Wage ceiling and the split: EPFO "Revision of EPFO Statutory Wage Ceiling" FAQs,
//    https://pmvbry-cdn.epfindia.gov.in/wp-content/uploads/2026/09/EPFO_Wage_Ceiling_FAQs.pdf
//    (S.O. 5109(E) of 17 Sep 2026: ₹15,000 → ₹25,000; Q12: employer 12% = 8.33% EPS + balance EPF;
//    Q13 table: wages ₹25,000 → EPS ₹2,083, employer EPF ₹917; ₹20,000 → ₹1,666 / ₹734).
//    Worked example: basic ₹30,000 → EPS = min(30,000, 25,000) × 8.33% = ₹2,083 (rounded), employer
//    EPF = 3,600 − 2,082.50 = ₹1,517.50 a month (5.06% of basic, not 3.67%).
//  - Rate: 8.25% for FY 2025-26, recommended by the CBT on 2 Mar 2026 (PIB release
//    https://www.pib.gov.in/PressReleasePage.aspx?PRID=2234502) and ordered for credit by EPFO on
//    1 Jul 2026; the app reads it from public/config.json → rates.epf (8.25, FY 2025-26).
//  - Interest on the monthly running balance: EPFO FAQ https://www.epfo.gov.in/faq-epfo/
const ROUTE = '/calculator/epf';
const TOOL = 'epf';
const CEILING = 25000;
const LIVE_RATE = 8.25; // public/config.json → rates.epf.rate

const epf = ({ basic, age, retire, hike = 5, rate = LIVE_RATE, vpf = 0, balance = 0 }) => {
    const years = Math.max(0, retire - age);
    let bal = years > 0 ? balance : 0, emp = 0, er = 0, sal = basic;
    for (let y = 0; y < years; y++) {
        let run = bal, int = 0;
        for (let m = 0; m < 12; m++) {
            const e = sal * (12 + vpf) / 100;
            const eps = Math.min(sal, CEILING) * 0.0833;
            const r = sal * 0.12 - eps;
            int += run * rate / 1200;
            run += e + r;
            emp += e; er += r;
        }
        bal = run + int;
        sal *= 1 + hike / 100;
    }
    const opening = years > 0 ? balance : 0;
    return { corpus: bal, emp, er, interest: bal - emp - er - opening, years };
};

const steps = (o) => [
    { set: ['Basic + DA (Monthly)', o.basic] }, { set: ['Current Age', o.age] }, { set: ['Retirement Age', o.retire] },
    { set: ['Annual Hike', o.hike ?? 5] }, { set: ['EPF Interest Rate', o.rate ?? LIVE_RATE] },
    ...(o.vpf ? [{ set: ['VPF (Voluntary PF)', o.vpf] }] : []),
    ...(o.balance ? [{ set: ['EPF balance today', o.balance] }] : []),
];
const caseFor = (name, o, extra = {}) => {
    const r = epf(o);
    return {
        tool: TOOL, route: ROUTE, mode: 'Corpus', name,
        steps: steps(o),
        expect: [
            // the 'N yrs left' badge sits between the headline label and its figure: read the corpus after the badge
            { label: 'yrs left', value: r.corpus, tol: Math.max(1, r.corpus * 1e-6) },
            { label: 'Your Share', value: r.emp, tol: Math.max(1, r.emp * 1e-6) },
            { label: 'Employer EPF', value: r.er, tol: Math.max(1, r.er * 1e-6) },
            { label: 'Interest Gained', value: r.interest, tol: Math.max(1, r.interest * 1e-6) },
        ],
        ...extra,
    };
};

const saved = (id, inputValues, extra = {}) => ({ id, calculatorId: TOOL, calculatorType: 'epf', inputValues, resultValues: { primary: 1 }, timestamp: 1, ...extra });

export default [
    caseFor('typical: ₹30,000 basic, age 28 to 58, 5% hike, 8.25%', { basic: 30000, age: 28, retire: 58 }),
    caseFor('very small: ₹5,000 basic, 3 years to go, no hike', { basic: 5000, age: 55, retire: 58, hike: 0 }),
    caseFor('very large: ₹2 lakh basic, age 25 to 60, 10% hike', { basic: 200000, age: 25, retire: 60, hike: 10 }),
    caseFor('boundary: basic exactly at the ₹25,000 ceiling, one year (employer EPF 3.67%)', { basic: 25000, age: 57, retire: 58, hike: 0 }),
    caseFor('boundary: basic ₹15,000 (the old ceiling), employer EPF 3.67%', { basic: 15000, age: 57, retire: 58, hike: 0 }),
    caseFor('above the ceiling: ₹40,000 basic, EPS capped at ₹2,083 a month', { basic: 40000, age: 57, retire: 58, hike: 0 }),
    caseFor('VPF: 5% extra on ₹30,000 basic', { basic: 30000, age: 35, retire: 58, vpf: 5 }),
    // W2-35: a balance already in EPF grows at the EPF rate. Age 45, ₹60,000 basic, 5% hike, retiring at 58:
    // without the balance ₹44,93,091; with ₹12 lakh today ₹78,56,224 (the ₹12 lakh alone grows to about
    // ₹33.6 lakh in 13 years at 8.25% credited yearly on the monthly balance).
    caseFor('balance today: ₹12 lakh already in EPF at age 45 grows with the new contributions', { basic: 60000, age: 45, retire: 58, balance: 1200000 }, {
        see: ['EPF balance today'],
    }),
    {
        tool: TOOL, route: ROUTE, mode: 'Corpus', name: 'zero: at or past retirement age, a note and no made-up year',
        steps: steps({ basic: 30000, age: 59, retire: 58 }),
        see: ['Current age is at or beyond retirement age'],
        expect: [{ label: 'Projected Retirement Corpus', value: 0 }],
    },
    {
        // G4-16: a blank age is not read as age 0 (a 58-year projection). The field puts back its lowest
        // age, 18, and says so under the field; the projection is then 18 to 58 (40 years), never 58 years.
        ...caseFor('blank age is not read as age 0 (a 58-year projection)', { basic: 30000, age: 18, retire: 58 }),
        steps: [{ set: ['Current Age', ''] }],
        fields: { 'Current Age': 18 },
        // (the first figure after the headline label is the "N yrs left" badge: 40, not 58)
        expect: [...caseFor('', { basic: 30000, age: 18, retire: 58 }).expect, { label: 'Projected Retirement Corpus', value: 40 }],
    },
    {
        // G4-16: impossible inputs are held to the field's limits (rate 1 to 15%).
        ...caseFor('range: a 100% rate is held to the 15% limit', { basic: 30000, age: 28, retire: 58, rate: 15 }),
        steps: [...steps({ basic: 30000, age: 28, retire: 58 }), { set: ['EPF Interest Rate', 100] }],
        fields: { 'EPF Interest Rate': 15 },
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Corpus', name: 'the salary field says it is a monthly figure',
        steps: [],
        see: ['[field] Basic + DA (Monthly)'],
    },
    {
        // X-19: the rate comes from the live rates (rates.epf) and the note names the official rate and its year,
        // also after the user types another rate.
        tool: TOOL, route: ROUTE, mode: 'Corpus', name: 'rate: starts at the EPFO rate from the live rates; the note keeps naming that rate and year',
        steps: [{ set: ['EPF Interest Rate', 8] }],
        fields: { 'EPF Interest Rate': 8 },
        see: [`The latest rate set by EPFO is ${LIVE_RATE}% a year (FY 2025-26)`],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Corpus', name: 'rate: on opening, the field shows the live EPFO rate',
        steps: [],
        fields: { 'EPF Interest Rate': LIVE_RATE },
    },
    {
        // G4-17: the employer split line is true above the old ceiling too (EPFO FAQ Q12, Q13).
        tool: TOOL, route: ROUTE, mode: 'Schedule', name: 'the employer split line says up to ₹2,083 goes to EPS, the rest to EPF',
        steps: [{ tap: 'Yearly Schedule' }],
        see: ["Employer's 12%: up to ₹2,083 a month goes to the pension (EPS)"],
        notSee: ['3.67% employer EPF + 8.33% EPS'],
    },
    {
        // G4-15: started EPF on 1 Apr 2016, age 28 today (16 Nov 2026), retiring at 58: retirement is about
        // Nov 2056 (today + 30 years), not "start date + years left" (Apr 2046). No made-up balance today.
        tool: TOOL, route: ROUTE, mode: 'Tracker', name: 'tracker: the retirement date is today plus the years left, not start date plus years left',
        steps: [...steps({ basic: 30000, age: 28, retire: 58 }), { date: ['Date you started EPF', '2016-04-01'] }],
        expectText: [{ label: 'Retirement, about', text: '2056' }, { label: 'Years to retirement', text: '30 years' }],
        notSee: ['2046', 'Value Today', 'Your Investment Journey'],
    },
    // Reopening a saved calculation: every input comes back, also after a refresh.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-epf-1`, mode: 'Saved', name: 'a saved item reopens with every input, also after a refresh',
        seed: { saved: [saved('qa-epf-1', { basic: 45000, age: 35, retireAge: 60, hike: 7, rate: 8, vpfPct: 4, epfBalance: 500000, inflationRate: 6, name: 'My EPF' })] },
        fields: { 'Basic + DA (Monthly)': 45000, 'Current Age': 35, 'Retirement Age': 60, 'Annual Hike': 7, 'EPF Interest Rate': 8, 'VPF (Voluntary PF)': 4, 'EPF balance today': 500000 },
        expect: [{ label: 'yrs left', value: epf({ basic: 45000, age: 35, retire: 60, hike: 7, rate: 8, vpf: 4, balance: 500000 }).corpus, tol: 1 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-epf-old`, mode: 'Saved', name: 'a save from an older build (empPct with VPF, no balance) still opens with its inputs',
        seed: { saved: [saved('qa-epf-old', { basic: 25000, empPct: 15, rate: 8.25, age: 30, retireAge: 58, hike: 6, name: 'Old' })] },
        fields: { 'Basic + DA (Monthly)': 25000, 'Current Age': 30, 'Annual Hike': 6, 'VPF (Voluntary PF)': 3, 'EPF balance today': 0 },
        expect: [{ label: 'yrs left', value: epf({ basic: 25000, age: 30, retire: 58, hike: 6, vpf: 3 }).corpus, tol: 1 }],
    },
];
