// Form 16 Tax Calculator (/calculator/form16-tax): one or more Form 16s merged the way the return does it.
// Worked out here independently (resident individual, FY 2025-26 default, FY 2026-27 same rates):
//   salary after Sec 10 exemptions, ONE standard deduction (₹75,000 new / ₹50,000 old), professional tax (old only),
//   + income from other sources, − house property loss (old only, max ₹2L), − Chapter VI-A (old only: 80C ≤ ₹1.5L,
//   80D, 80CCD(1B) ≤ ₹50K, 80TTA ≤ ₹10K on savings interest for people below 60; 80TTB ≤ ₹50K on all deposit
//   interest for senior citizens instead of 80TTA), total income rounded to ₹10 (288A), slab tax, 87A
//   (new: nil to ₹12L with marginal relief; old: nil to ₹5L), surcharge with marginal relief, 4% cess,
//   less TDS and advance tax; the balance rounded to ₹10 (288B).
//   Interest: 234A 1% a month from the month after the due date (31 Jul of the AY) to payment, 234B 1% a month from
//   1 April of the AY to payment when advance tax was due (assessed tax ≥ ₹10,000), 234C 3% on the 15/45/75% instalment
//   shortfalls and 1% on the 100% one, amounts rounded down to ₹100 (Rule 119A), only for instalment dates (15 Jun,
//   15 Sep, 15 Dec, 15 Mar) already passed on the payment date; 234F ₹5,000 (₹1,000 up to ₹5L income).
//   The app's clock is 16 Nov 2026, so "today" is after the FY 2025-26 due date and before its belated-return date.
// Official sources (fetched 29 Nov 2026):
//   80TTB: incometax.gov.in, "Senior Citizens and Super Senior Citizens for AY 2026-2027",
//     https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-2 : "Deduction on interest received on
//     deposits by Resident Senior Citizens ... ₹ 50,000/- ... Both the interest earned on saving deposits and fixed deposits
//     are eligible"; ITR-1 validation rules AY 2025-26: "Deduction u/s 80TTA cannot be claimed by Senior Citizen".
//   ITR-1 only up to ₹50 lakh: same page, ITR-1 cannot be used by a person who "has total income exceeding Rs. 50 lakhs".
//   Belated return: incometaxindia.gov.in FAQs on filing the return (AY 2026-27 belated return "on or before
//     31st December 2026"); 234F ₹5,000, ₹1,000 if total income does not exceed ₹5 lakh
//     (https://incometaxindia.gov.in/Pages/faqs.aspx?k=FAQs+on+filing+the+return+of+income&c=13).
//   234C instalments 15/45/75/100% by 15 Jun/Sep/Dec/Mar, 1% a month for 3 months (1 month for the last):
//     https://www.incometaxindia.gov.in/w/section-234c-37 (s.425 of the 2025 Act corresponds to it).
const ROUTE = '/calculator/form16-tax';
const TOOL = 'form16-tax';

const NEW = [[400000, 0], [800000, 5], [1200000, 10], [1600000, 15], [2000000, 20], [2400000, 25], [Infinity, 30]];
const OLD = { below_60: [[250000, 0], [500000, 5], [1000000, 20], [Infinity, 30]],
    senior: [[300000, 0], [500000, 5], [1000000, 20], [Infinity, 30]] };
const slab = (inc, s) => { let t = 0, lo = 0; for (const [hi, r] of s) { if (inc > lo) t += (Math.min(inc, hi) - lo) * r / 100; lo = hi; } return t; };
const r10 = (n) => Math.sign(n) * Math.round(Math.abs(n) / 10) * 10;
function liability(total, regime, age = 'below_60') {
    const s = regime === 'new' ? NEW : OLD[age];
    const raw = slab(total, s);
    let t = regime === 'new' ? (total <= 1200000 ? 0 : Math.min(raw, total - 1200000)) : (total <= 500000 ? 0 : raw);
    let sur = 0;
    for (const [th, rate, prev] of [[20000000, 0.25, 0.15], [10000000, 0.15, 0.10], [5000000, 0.10, 0]]) {
        if (total > th && t > 0) { sur = t * rate; const cap = slab(th, s) * (1 + prev) + (total - th); if (t + sur > cap) sur = cap - t; break; }
    }
    return { raw, rebate: raw - t, total: (t + sur) * 1.04 };
}
const fl100 = (n) => Math.floor(Math.max(0, n) / 100) * 100;

const GROSS = 'Gross salary — Form 16 Part B, row 1(d)';
// The employer-name box has its own name now (G1-17), so the gross salary field of employer n is the n-th with that label.
const setGross = (v, emp = 1) => ({ set: [GROSS, v], nth: emp });
const setTds = (v, emp = 1) => ({ set: ['TDS deducted', v], nth: emp });

const single = (name, gross, tds, more = {}) => {
    const total = r10(Math.max(0, gross - 75000));
    const L = liability(total, 'new');
    const bal = r10(L.total - tds);
    return {
        tool: TOOL, route: ROUTE, mode: 'New Regime, one Form 16', name,
        steps: [setGross(gross), setTds(tds)],
        see: ['Statement of Income (CA format)'],
        expect: [
            { label: 'Total income (rounded u/s 288A)', value: total },
            { label: 'Net tax payable (incl. cess)', value: L.total, tol: 1 },
            { label: bal >= 0 ? 'Balance Tax Payable (rounded u/s 288B)' : 'Refund Due (rounded u/s 288B)', value: Math.abs(bal), tol: 10 },
        ],
        ...more,
    };
};

export default [
    // X-23: no fee or market figures in the help ("CAs typically charge ₹1,500–₹3,000 …" is gone).
    single('typical: ₹15,00,000 with TDS ₹97,500 is fully settled', 1500000, 97500, { see: ['Tax Fully Settled', 'You did it yourself, for free'], notSee: ['CAs typically charge', 'refund agents'] }),
    single('refund: ₹10,00,000 with TDS ₹20,000 (nil tax under 87A)', 1000000, 20000, { see: ['Refund Due'] }),
    single('very small: ₹1,00,000, no TDS', 100000, 0),
    single('very large: ₹6 crore, 25% surcharge', 60000000, 0),
    single('87A edge: ₹12,75,000 salary = ₹12,00,000 total income, nil tax', 1275000, 0),
    single('just above the 87A edge: ₹12,85,000, marginal relief caps the tax at ₹10,000 + cess', 1285000, 0),
    {
        tool: TOOL, route: ROUTE, mode: 'New Regime, one Form 16', name: 'blank: no statement, nothing broken',
        steps: [setGross('')],
        notSee: ['Statement of Income (CA format)'],
    },
    (() => {
        // Two jobs, ₹8,00,000 + ₹7,00,000, each under ₹12.75L so each Form 16 shows zero TDS; together ₹15,00,000.
        // FY 2025-26: every instalment date has passed by 16 Nov 2026, so 234C is on all four.
        const total = 1425000; const L = liability(total, 'new'); const assessed = L.total;
        const i234B = fl100(assessed) * 0.01 * 8;              // Apr to Nov 2026 = 8 months
        const i234C = [0.15, 0.45, 0.75].reduce((s, r) => s + fl100(assessed * r) * 0.03, 0) + fl100(assessed) * 0.01;
        const i234A = fl100(assessed) * 0.01 * 4;              // Aug to Nov 2026 = 4 months
        const fee = 5000;
        return {
            tool: TOOL, route: ROUTE, mode: 'New Regime, two Form 16s', name: 'job switch: ₹8L + ₹7L with zero TDS, interest to 16 Nov 2026',
            steps: [setGross(800000, 1), { tap: 'Add another Form 16' }, setGross(700000, 2)],
            // W1-12: after the due date the step does not ask to pay by a date already gone.
            see: ['Job-switch TDS shortfall detected', 'Why did my employers deduct less TDS?', 'Pay today to stop more interest'],
            notSee: ['Pay and file by 31 Jul 2026'],
            expect: [
                { label: 'Net tax payable (incl. cess)', value: assessed, tol: 1 },
                { label: 'Balance Tax Payable (rounded u/s 288B)', value: r10(assessed), tol: 10 },
                { label: 'Interest u/s 234A — filing/paying after due date', value: i234A, tol: 1 },
                { label: 'Interest u/s 234B — advance tax not paid (≥₹10K liability)', value: i234B, tol: 1 },
                { label: 'Interest u/s 234C — advance instalments deferred', value: i234C, tol: 1 },
                { label: 'Late-filing fee u/s 234F', value: fee },
                { label: 'Total to pay (tax + interest + fee)', value: r10(assessed) + i234A + i234B + i234C + fee, tol: 2 },
            ],
        };
    })(),
    (() => {
        // G1-13: old regime, ₹12,00,000 salary, 80C ₹1,50,000, home-loan interest ₹2,00,000 (house property loss):
        // 11,50,000 − 2,00,000 (its own line now) − 1,50,000 = ₹8,00,000, so the statement adds up.
        const total = 1200000 - 50000 - 200000 - 150000; const L = liability(total, 'old');
        return {
            tool: TOOL, route: ROUTE, mode: 'Old Regime', name: 'old regime with 80C and home-loan interest; the loss is a line in the statement',
            steps: [{ tap: 'Old Regime' }, setGross(1200000), { set: ['Sec 80C / Sec 123', 150000] }, { set: ['Home loan interest / house property loss', 200000] }],
            see: ['Deductions — Chapter VI-A (Old Regime)', 'Less: Loss from house property'],
            expect: [
                { label: 'Less: Loss from house property (set off, at most ₹2 lakh)', value: -200000 },
                { label: 'Total income (rounded u/s 288A)', value: total },
                { label: 'Net tax payable (incl. cess)', value: L.total, tol: 1 },
            ],
        };
    })(),
    (() => {
        // G1-12, senior citizen (old regime): ₹5,00,000 pension/salary, ₹40,000 savings + ₹60,000 FD interest.
        // 80TTB allows ₹50,000 on deposit interest (80TTA does not apply to seniors): 4,50,000 + 1,00,000 − 50,000 =
        // ₹5,00,000 total income → 87A → nil. Before the fix: 80TTA ₹10,000 only, total ₹5,40,000, tax ₹18,720.
        const total = 500000 - 50000 + 100000 - 50000; const L = liability(total, 'old', 'senior');
        return {
            tool: TOOL, route: ROUTE, mode: 'Old Regime, Senior 60–79', name: 'senior citizen gets 80TTB ₹50,000 on deposit interest, not 80TTA ₹10,000',
            steps: [{ tap: 'Old Regime' }, { tap: 'Senior 60–79' }, setGross(500000),
                { set: ['Savings account interest', 40000] }, { set: ['FD / RD / deposit interest', 60000] }],
            see: ['80TTB deducts up to ₹50,000'],
            expect: [
                { label: 'Total income (rounded u/s 288A)', value: total },
                { label: 'Net tax payable (incl. cess)', value: L.total, tol: 1 },
            ],
        };
    })(),
    (() => {
        // Senior with dividends: dividends are not deposit interest, so they get no 80TTB.
        // 4,50,000 + 40,000 savings + 20,000 dividends − 40,000 (80TTB on the savings interest only) = ₹4,70,000.
        const total = 500000 - 50000 + 40000 + 20000 - 40000;
        return {
            tool: TOOL, route: ROUTE, mode: 'Old Regime, Senior 60–79', name: 'senior: dividends are other income, not deposit interest (no 80TTB on them)',
            steps: [{ tap: 'Old Regime' }, { tap: 'Senior 60–79' }, setGross(500000),
                { set: ['Savings account interest', 40000] }, { set: ['Other income (dividends and more)', 20000] }],
            expect: [{ label: 'Total income (rounded u/s 288A)', value: total }],
        };
    })(),
    (() => {
        // Below 60, same interest: 80TTA ₹10,000 on the savings interest only.
        const total = r10(500000 - 50000 + 100000 - 10000); const L = liability(total, 'old');
        return {
            tool: TOOL, route: ROUTE, mode: 'Old Regime, Below 60', name: 'below 60: 80TTA ₹10,000 on savings interest',
            steps: [{ tap: 'Old Regime' }, setGross(500000),
                { set: ['Savings account interest', 40000] }, { set: ['FD / RD / deposit interest', 60000] }],
            expect: [
                { label: 'Total income (rounded u/s 288A)', value: total },
                { label: 'Net tax payable (incl. cess)', value: L.total, tol: 1 },
            ],
        };
    })(),
    (() => {
        // G1-15: ₹60,00,000 salary = ₹59,25,000 total income, above the ₹50 lakh ITR-1 limit.
        const total = 6000000 - 75000; const L = liability(total, 'new');
        return {
            tool: TOOL, route: ROUTE, mode: 'New Regime, one Form 16', name: 'above ₹50 lakh: the step names ITR-2, not ITR-1',
            steps: [setGross(6000000)],
            expect: [{ label: 'Net tax payable (incl. cess)', value: L.total, tol: 1 }],
            see: ['File ITR-2 by'],
            notSee: ['File ITR-1 (Sahaj)'],
        };
    })(),
    {
        // G1-14: FY 2025-26, refund, 16 Nov 2026: the due date has passed, the steps give the late-return date.
        tool: TOOL, route: ROUTE, mode: 'FY 2025-26 (default)', name: 'after 31 Jul 2026 the steps do not ask to file by a date already gone',
        steps: [setGross(1000000), setTds(20000)],
        see: ['The due date of 31 Jul 2026 has passed', 'by 31 Dec 2026', 'File ITR-1 (Sahaj) by 31 Dec 2026'],
        notSee: ['File your ITR by 31 Jul 2026'],
    },
    (() => {
        // W1-11: gross ₹12,50,000, TDS ₹40,000 (FY 2025-26, filing today, 16 Nov 2026): total income ₹11,75,000, tax nil,
        // refund ₹40,000; a late return pays the 234F fee of ₹5,000 (income above ₹5 lakh), so ₹35,000 reaches the bank.
        const total = 1250000 - 75000;
        const refund = 40000 - r10(liability(total, 'new').total);
        return {
            tool: TOOL, route: ROUTE, mode: 'FY 2025-26, refund', name: 'refund after the due date: the 234F fee comes off the refund',
            steps: [setGross(1250000), setTds(40000)],
            see: ['Refund Due'],
            expect: [
                { label: 'Late-filing fee u/s 234F', value: 5000 },
                { label: 'Refund after the late fee', value: refund - 5000 },
            ],
        };
    })(),
    (() => {
        // G1-16: FY 2026-27 is still running on 16 Nov 2026: paying the whole ₹97,500 today misses only the 15 Jun and
        // 15 Sep instalments, so 234C is 3% of ₹14,600 + 3% of ₹43,800 = ₹1,752 (no 234A, 234B or 234F yet).
        // Before the fix all four instalments were charged: ₹4,920.
        const L = liability(1425000, 'new');
        const i234C = fl100(L.total * 0.15) * 0.03 + fl100(L.total * 0.45) * 0.03;
        return {
            tool: TOOL, route: ROUTE, mode: 'FY 2026-27', name: 'FY 2026-27: 234C only for instalments already due',
            steps: [{ tap: 'Tax Year 2026-27' }, setGross(1500000)],
            see: ['Income-tax Act, 2025'],
            expect: [{ label: 'Interest u/s 234C — advance instalments deferred', value: i234C, tol: 1 }],
            notSee: ['Interest u/s 234B — advance tax not paid', 'Interest u/s 234A — filing/paying after due date'],
        };
    })(),
    {
        tool: TOOL, route: ROUTE, mode: 'Old Regime', name: 'old regime tab opens the old regime (age tabs, deductions)',
        steps: [{ tap: 'Old Regime' }, setGross(1000000)],
        see: ['Senior 60–79', 'Deductions — Chapter VI-A (Old Regime)', '[field] Sec 80C'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'New Regime', name: 'new regime tab hides old-regime-only inputs',
        steps: [setGross(1000000)],
        notSee: ['Deductions — Chapter VI-A (Old Regime)', '[field] Sec 80C', 'Senior 60–79'],
    },
    {
        // G1-17: the employer-name box has a name of its own.
        tool: TOOL, route: ROUTE, mode: 'New Regime', name: 'the employer-name box is named for screen readers',
        steps: [],
        see: ['[field] Employer name (top of your Form 16)'],
    },
    // ── Reopening: a history entry comes back with every Form 16 and every amount, also after a refresh ──
    (() => {
        const total = r10(1500000 + 12000 - 75000); const L = liability(total, 'new');
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-f16-1`, mode: 'New Regime (reopened)', name: 'a history entry reopens with its Form 16 and other income, also after a refresh',
            seed: { history: [{ id: 'qa-f16-1', calculatorId: 'form16-tax', calculatorType: 'Form 16 Tax Calculator', inputValues: {
                regime: 'new', fy: '2025-26', ageCategory: 'below_60',
                employers: [{ name: 'Form 16 #1', grossSalary: 1500000, gratuityExempt: 0, leaveEncashmentExempt: 0, hraExempt: 0, otherExempt: 0, professionalTax: 0, tdsDeducted: 90000 }],
                savingsInterest: 12000, paymentDate: '2026-11-16', filingDate: '2026-11-16' }, resultValues: { primary: L.total }, timestamp: 1 }] },
            fields: { [GROSS]: 1500000, 'TDS deducted': 90000, 'Savings account interest': 12000 },
            expect: [{ label: 'Total income (rounded u/s 288A)', value: total }, { label: 'Net tax payable (incl. cess)', value: L.total, tol: 1 }],
            reload: true,
        };
    })(),
];
