// NPS calculator, worked out here independently.
// Monthly contribution at the start of each month, growing at the expected yearly return / 12 a month,
// from the current age to the retirement age. At retirement the annuity share buys a pension paying
// the annuity rate a year; the rest is the lump sum.
//
// Official sources (read 29 Nov 2026):
//  - Exit rules: PFRDA press release of 19 Dec 2025 on the PFRDA (Exits and Withdrawals under the NPS)
//    (Amendment) Regulations, 2025 (gazetted 16 Dec 2025),
//    https://www.pfrda.org.in/documents/33652/86710/Press+Release+-+Key+changes+-+Exit+Regulations+.pdf
//    rows 4-5: All Citizen and Corporate "Up to 80% lumpsum; At least 20% annuity" (was 60/40);
//    corpus ≤ ₹8 lakh: "100% lumpsum or SLW or SUR"; row 14: Government sector "Up to 60% lumpsum;
//    At least 40% annuity (Remains same)". Worked example: ₹5,000 a month at 10% from 30 to 60 =
//    ₹1,13,96,627; with 20% annuity the lump sum is ₹91,17,302 and the annuity ₹22,79,325.
//  - Tax: Income-tax Act, 2025, https://egazette.gov.in/WriteReadData/2025/265620.pdf : s.124(1)
//    employer contribution up to 14% (Central/State Government) or 10% (others) of salary; s.124(2)
//    14% where tax is under s.202(1) (new regime); s.124(3) own contribution up to ₹50,000; s.202(2)(a)(xii)
//    no Chapter VIII deduction in the new regime other than s.124(1), 124(2); Schedule II Sl. 6:
//    NPS Trust payment on closure exempt if it "does not exceed 60% of the total amount payable";
//    s.124(6)(b) the annuity pension is income.
const ROUTE = '/calculator/nps';
const TOOL = 'nps';

const nps = ({ monthly, rate, age, retire, annuityPct = 40, annuityRate = 6 }) => {
    const n = Math.max(1, retire - age) * 12;
    const r = rate / 1200;
    const fv = r === 0 ? monthly * n : monthly * ((Math.pow(1 + r, n) - 1) / r) * (1 + r);
    const annuity = fv * annuityPct / 100;
    return { fv, invested: monthly * n, annuity, lump: fv - annuity, pension: annuity * annuityRate / 100 / 12 };
};
const steps = (o) => [
    { set: ['Monthly Contribution', o.monthly] }, { set: ['Current Age', o.age] }, { set: ['Retirement Age', o.retire] },
    { set: ['Annuity Purchase (%)', o.annuityPct ?? 40] }, { set: ['Annuity Return Rate (%)', o.annuityRate ?? 6] },
    { set: ['Expected Return (p.a.)', o.rate] },
];
const caseFor = (name, o, extra = {}) => {
    const r = nps(o);
    const tol = (v) => Math.max(1, v * 1e-6);
    return {
        tool: TOOL, route: ROUTE, mode: 'Corpus', name,
        steps: steps(o),
        expect: [
            { label: 'Total Corpus at Retirement', value: r.fv, tol: tol(r.fv) },
            { label: 'Total Invested', value: r.invested },
            { label: 'Wealth Gained', value: r.fv - r.invested, tol: tol(r.fv) },
            { label: `Lump sum at ${o.retire}`, value: r.lump, tol: tol(r.lump) },
            { label: 'Monthly Pension', value: r.pension, tol: tol(r.pension) },
            { label: 'Annual Pension', value: r.pension * 12, tol: Math.max(12, r.pension * 12e-6) },
            { label: 'Annuity Investment', value: r.annuity, tol: tol(r.annuity) },
        ],
        ...extra,
    };
};
const saved = (id, inputValues) => ({ id, calculatorId: TOOL, calculatorType: 'NPS Calculator', inputValues, resultValues: { primary: 1 }, timestamp: 1 });

export default [
    caseFor('typical: ₹5,000 a month at 10% from 30 to 60, 40% annuity at 6%', { monthly: 5000, rate: 10, age: 30, retire: 60 }),
    caseFor('very small: ₹500 a month at 4% for 1 year', { monthly: 500, rate: 4, age: 55, retire: 56 }),
    caseFor('very large: ₹2 lakh a month at 14% from 18 to 70', { monthly: 200000, rate: 14, age: 18, retire: 70 }),
    caseFor('boundary: the minimum 20% annuity (All Citizen, corpus above ₹12 lakh)', { monthly: 10000, rate: 9, age: 35, retire: 60, annuityPct: 20, annuityRate: 6.5 }),
    caseFor('boundary: 100% annuity, no lump sum', { monthly: 3000, rate: 8, age: 40, retire: 60, annuityPct: 100, annuityRate: 7 }),
    // PFRDA row 5(a): a corpus of ₹8 lakh or less may be taken all as a lump sum. ₹2,000 a month at 8% from
    // 50 to 60 = ₹3,68,331, so 0% annuity is allowed and no warning shows.
    caseFor('boundary: a corpus of ₹8 lakh or less may be taken all at once (0% annuity)', { monthly: 2000, rate: 8, age: 50, retire: 60, annuityPct: 0 }, {
        notSee: ['at least 20% must buy an annuity'],
    }),
    {
        // Above ₹8 lakh (₹1.14 crore here) less than 20% is not allowed: the screen says so.
        tool: TOOL, route: ROUTE, mode: 'Corpus', name: 'below 20% annuity on a corpus above ₹8 lakh: a line says at least 20% is needed',
        steps: steps({ monthly: 5000, rate: 10, age: 30, retire: 60, annuityPct: 10 }),
        see: ['Your corpus is above ₹8 lakh, so at least 20% must buy an annuity.'],
    },
    {
        ...caseFor('label: retiring at 65, the lump sum is "at 65", not "at 60"', { monthly: 5000, rate: 10, age: 30, retire: 65 }),
        notSee: ['Lumpsum at 60', 'Lump sum at 60'],
    },
    {
        // W2-37: moving the equity slider must not silently replace the return the user typed
        tool: TOOL, route: ROUTE, mode: 'Equity allocation', name: 'the expected return field keeps the typed value when the equity slider moves',
        steps: [{ set: ['Expected Return (p.a.)', 10] }, { set: ['Equity allocation (Active Choice)', 75] }],
        // (the What-If slider further down has the same label and keeps the first value; read the input above it)
        expect: [{ label: 'Expected Return (p.a.)', value: 10 }, { label: 'Total Corpus at Retirement', value: nps({ monthly: 5000, rate: 10, age: 30, retire: 60 }).fv, tol: 1 }],
        see: ['The figures use the Expected Return you typed above.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Equity allocation', name: 'on opening, the expected return field shows its starting value (10%), not a silent 11.1%',
        steps: [],
        expect: [{ label: 'Expected Return (p.a.)', value: 10 }],
    },
    {
        // G4-21 / W2-38: the insight follows the split chosen on the screen and the rule (up to 60% tax-free).
        tool: TOOL, route: ROUTE, mode: 'Corpus', name: 'help text matches the annuity rule the screen uses (20% minimum, not 40%)',
        steps: steps({ monthly: 5000, rate: 10, age: 30, retire: 60, annuityPct: 20 }),
        see: ['You take 80% as a lump sum and 20% buys a pension plan (annuity). Up to 60% of the corpus is tax-free', '[field] Annuity Purchase (%)', 'At least 20% must buy a pension plan (annuity); for government employees at least 40%'],
        notSee: ['remaining 40% must be used to buy an annuity', 'Best option', 'aggressive'],
    },
    {
        // W2-39: tax lines from the Income-tax Act, 2025; no empty "Total Potential Saving".
        tool: TOOL, route: ROUTE, mode: 'Tax Benefits Summary', name: 'tax lines name the 2025 Act sections and the regime; no empty total line',
        steps: [{ tap: 'Tax Benefits Summary' }],
        see: ['Old tax regime only: up to ₹50,000 a year is deducted', 'New tax regime: up to 14% of salary is deducted', 'Up to 60% of the amount paid when you close NPS at retirement is tax-free'],
        notSee: ['Total Potential Saving', '80CCD', '80C'],
    },
    {
        // G4-15: opened NPS on 1 Apr 2016, age 30 today (16 Nov 2026), retiring at 60: retirement is about Nov 2056.
        tool: TOOL, route: ROUTE, mode: 'Tracker', name: 'tracker: the maturity date is the retirement date (age 30 today, retiring at 60)',
        steps: [...steps({ monthly: 5000, rate: 10, age: 30, retire: 60 }), { date: ['Date you opened NPS', '2016-04-01'] }],
        expectText: [{ label: 'Retirement, about', text: '2056' }, { label: 'Years to retirement', text: '30 years' }],
        notSee: ['2046', 'Value Today', 'Your Investment Journey'],
    },
    // Reopening a saved calculation: every input comes back, also after a refresh; older saves still open.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-nps-1`, mode: 'Saved', name: 'a saved item reopens with every input, also after a refresh',
        seed: { saved: [saved('qa-nps-1', { monthly: 8000, rate: 9, age: 35, retireAge: 62, annuityPct: 25, annuityRate: 6.5, equityPct: 60, name: 'My NPS' })] },
        fields: { 'Monthly Contribution': 8000, 'Expected Return (p.a.)': 9, 'Current Age': 35, 'Retirement Age': 62, 'Annuity Purchase (%)': 25, 'Annuity Return Rate (%)': 6.5, 'Equity allocation (Active Choice)': 60 },
        expect: [{ label: 'Total Corpus at Retirement', value: nps({ monthly: 8000, rate: 9, age: 35, retire: 62 }).fv, tol: 1 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-nps-old`, mode: 'Saved', name: 'a save from an older build (no annuity rate, no equity) still opens with its inputs',
        seed: { saved: [saved('qa-nps-old', { monthly: 3000, rate: 11, age: 40, retireAge: 60, annuityPct: 40, name: 'Old' })] },
        fields: { 'Monthly Contribution': 3000, 'Expected Return (p.a.)': 11, 'Current Age': 40, 'Annuity Purchase (%)': 40, 'Annuity Return Rate (%)': 6 },
        expect: [{ label: 'Total Corpus at Retirement', value: nps({ monthly: 3000, rate: 11, age: 40, retire: 60 }).fv, tol: 1 }],
    },
];
