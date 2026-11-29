// Income Tax Calculator (/calculator/income-tax): what each regime, input mode and age tab promises,
// and its figures, worked out here independently from the law for FY 2026-27 (resident individual):
//   New regime (Sec 115BAC / Sec 202 of the Income-tax Act 2025): standard deduction ₹75,000; slabs 0 to 4L nil,
//   4 to 8L 5%, 8 to 12L 10%, 12 to 16L 15%, 16 to 20L 20%, 20 to 24L 25%, above 30%; Sec 87A rebate makes the tax nil
//   up to ₹12L taxable, with marginal relief just above (tax never more than the income above ₹12L).
//   Old regime: standard deduction ₹50,000; 2.5L/3L/5L exemption by age; 5/20/30%; 87A nil up to ₹5L taxable (no relief).
//   Surcharge 10% above ₹50L, 15% above ₹1Cr, 25% above ₹2Cr (37% above ₹5Cr old regime only), with marginal relief.
//   4% cess on tax + surcharge. Taxable income rounded to the nearest ₹10 (Sec 288A).
//   Sources: Income-tax Act 2025 https://egazette.gov.in/WriteReadData/2025/265620.pdf (s.202 new regime; s.202(2)(a):
//   80C/80D/24(b) and HRA are not allowed in the new regime), Finance Act 2026 https://egazette.gov.in/WriteReadData/2026/271439.pdf,
//   Income-tax Rules 2026 rule 279 (HRA: 50% of salary in Mumbai, Kolkata, Delhi, Chennai, Hyderabad, Pune, Ahmedabad and
//   Bengaluru, 40% elsewhere) https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-03/En-Notified-IT-Rules-2026-20-03-2026.pdf
//   (as recorded in seo/research/verified-facts-2026-11-17.md and verified-facts-tax.md).
//   Employee PF = the employer's share (12% of basic): Labour Ministry FAQ Q120
//   https://www.labour.gov.in/static/uploads/2026/11/da640b1558a315e81e22ce5ac12f463f.pdf; the screen's ₹21,600 a year cap
//   (12% of ₹15,000 a month) is its own assumption, used the same for both shares.
const ROUTE = '/calculator/income-tax';
// G1-PF: PF (employer and employee share) at most 12% of the EPFO wage ceiling, ₹25,000 a month from 17 Sep 2026
// (S.O. 5109(E); EPFO wage-ceiling FAQs https://pmvbry-cdn.epfindia.gov.in/wp-content/uploads/2026/09/EPFO_Wage_Ceiling_FAQs.pdf, Q1 to Q5):
// 0.12 × 25,000 × 12 = ₹36,000 a year (was ₹21,600 on the old ₹15,000 ceiling).
const PF_CAP = 0.12 * 25000 * 12;
const TOOL = 'income-tax';

const NEW = [[400000, 0], [800000, 5], [1200000, 10], [1600000, 15], [2000000, 20], [2400000, 25], [Infinity, 30]];
const OLD = { below_60: [[250000, 0], [500000, 5], [1000000, 20], [Infinity, 30]],
    senior: [[300000, 0], [500000, 5], [1000000, 20], [Infinity, 30]],
    super_senior: [[500000, 0], [1000000, 20], [Infinity, 30]] };
const slab = (inc, s) => { let t = 0, lo = 0; for (const [hi, r] of s) { if (inc > lo) t += (Math.min(inc, hi) - lo) * r / 100; lo = hi; } return t; };
const r10 = (n) => Math.round(n / 10) * 10;
function tax(taxable, regime, age = 'below_60') {
    const s = regime === 'new' ? NEW : OLD[age];
    const raw = slab(taxable, s);
    let t = raw;
    if (regime === 'new') t = taxable <= 1200000 ? 0 : Math.min(raw, taxable - 1200000);
    else if (taxable <= 500000) t = 0;
    let sur = 0;
    const tiers = regime === 'old' ? [[50000000, 0.37, 0.25], [20000000, 0.25, 0.15], [10000000, 0.15, 0.10], [5000000, 0.10, 0]]
        : [[20000000, 0.25, 0.15], [10000000, 0.15, 0.10], [5000000, 0.10, 0]];
    for (const [th, rate, prev] of tiers) {
        if (taxable > th && t > 0) {
            sur = t * rate;
            const cap = slab(th, s) * (1 + prev) + (taxable - th);
            if (t + sur > cap) sur = Math.max(0, cap - t);
            break;
        }
    }
    const cess = (t + sur) * 0.04;
    return { raw, afterRebate: t, sur, cess, total: t + sur + cess };
}

const newAnnual = (name, gross, extra = {}) => {
    const taxable = r10(Math.max(0, gross - 75000));
    const r = tax(taxable, 'new');
    return {
        tool: TOOL, route: ROUTE, mode: 'New Regime, Annual Salary', name,
        steps: [{ tap: 'Annual Salary' }, { set: ['Basic Salary', gross] }],
        see: ['Income Details', 'Final Tax Liability'], notSee: ['[field] Annual CTC'],
        expect: [
            { label: 'Gross Annual Income', value: gross },
            { label: 'Taxable Income', value: taxable },
            { label: 'Final Tax Liability', value: r.total },
            { label: 'Health & Education Cess (4%)', value: r.cess },
            { label: 'Net Annual Income', value: gross - r.total, at: 1 },
            { label: 'Monthly Take-Home', value: (gross - r.total) / 12 },
            ...(r.sur > 0 ? [{ label: 'Surcharge', value: r.sur }] : []),
        ],
        ...extra,
    };
};

const oldAnnual = (name, gross, d80c, age = 'below_60', ageTab = null) => {
    const taxable = r10(Math.max(0, gross - 50000 - Math.min(d80c, 150000)));
    const r = tax(taxable, 'old', age);
    return {
        tool: TOOL, route: ROUTE, mode: `Old Regime, Annual Salary${ageTab ? `, ${ageTab}` : ''}`, name,
        steps: [{ tap: 'Annual Salary' }, { tap: 'Old Regime' }, ...(ageTab ? [{ tap: ageTab }] : []),
            { set: ['Basic Salary', gross] }, ...(d80c ? [{ set: ['Sec 80C / Sec 123', d80c] }] : [])],
        see: ['Deductions (Old Regime)', 'Old Regime'],
        expect: [
            { label: 'Taxable Income', value: taxable },
            { label: 'Final Tax Liability', value: r.total },
        ],
    };
};

export default [
    // ── New regime, annual mode: slabs, the 87A edge at ₹12 lakh taxable (₹12.75 lakh salary), surcharge tiers ──
    newAnnual('typical: ₹15,00,000 salary', 1500000),                       // ₹97,500
    newAnnual('87A edge: ₹12,75,000 salary = ₹12,00,000 taxable, no tax', 1275000),
    newAnnual('just above the edge: ₹12,85,000 salary, marginal relief', 1285000), // ₹10,400 (not ₹63,960)
    newAnnual('very small: ₹50,000 salary', 50000),
    newAnnual('surcharge 10%: ₹1,00,75,000 salary (₹1 crore taxable)', 10075000),
    newAnnual('surcharge marginal relief at ₹1 crore: ₹1,00,85,000 salary', 10085000), // ₹29,84,800
    newAnnual('very large: ₹6 crore salary, 25% surcharge cap', 60000000),
    {
        tool: TOOL, route: ROUTE, mode: 'New Regime, Annual Salary', name: 'blank: no result card, nothing broken',
        steps: [{ tap: 'Annual Salary' }, { set: ['Basic Salary', ''] }],
        notSee: ['Final Tax Liability'],
    },
    // ── Old regime ──
    oldAnnual('typical: ₹10,00,000 with ₹1,50,000 in 80C', 1000000, 150000),       // ₹75,400
    oldAnnual('87A edge: ₹5,50,000 salary = ₹5,00,000 taxable, no tax', 550000, 0),
    oldAnnual('just above the old 87A edge: ₹5,50,010 salary (no marginal relief)', 550010, 0), // ₹13,002
    oldAnnual('80C above the cap counts only ₹1,50,000', 1200000, 250000),
    oldAnnual('senior 60 to 79: ₹3 lakh exemption', 800000, 0, 'senior', 'Senior 60–79'),
    oldAnnual('super senior 80+: ₹5 lakh exemption', 1100000, 0, 'super_senior', 'Super 80+'),
    // ── Input modes: monthly figures become annual; annual-only fields must stay annual ──
    (() => {
        const gross = 100000 * 12; const taxable = r10(gross - 75000); const r = tax(taxable, 'new');
        return {
            tool: TOOL, route: ROUTE, mode: 'Monthly Salary', name: 'monthly basic ₹1,00,000 is ₹12,00,000 a year',
            steps: [{ tap: 'Monthly Salary' }, { set: ['Basic Salary', 100000] }],
            see: ['Income Details', '[field] Basic Salary = 100000'],
            expect: [{ label: 'Gross Annual Income', value: gross }, { label: 'Final Tax Liability', value: r.total }],
        };
    })(),
    (() => {
        // G1-01: Annual Bonus and Variable Pay are yearly amounts in every mode (their labels say "(yearly)"): only the
        // monthly pay components are × 12. Basic ₹1,00,000 a month + bonus ₹1,20,000 + variable ₹60,000 = ₹14,40,000
        // a year (before the fix the screen showed (1,00,000 + 1,20,000 + 60,000) × 12 = ₹33,60,000).
        const gross = 100000 * 12 + 120000 + 60000; const r = tax(r10(gross - 75000), 'new');
        return {
            tool: TOOL, route: ROUTE, mode: 'Monthly Salary', name: 'an "Annual Bonus" of ₹1,20,000 and ₹60,000 variable pay are not multiplied by 12',
            steps: [{ tap: 'Monthly Salary' }, { set: ['Basic Salary', 100000] }, { set: ['Annual Bonus', 120000] }, { set: ['Variable Pay', 60000] }],
            see: ['[field] Annual Bonus (yearly)', '[field] Variable Pay (yearly)'],
            expect: [{ label: 'Gross Annual Income', value: gross }, { label: 'Final Tax Liability', value: r.total }],
        };
    })(),
    {
        // Payslip mode: the same rule, the bonus stays yearly. ₹80,000 × 12 + ₹1,00,000 = ₹10,60,000.
        tool: TOOL, route: ROUTE, mode: 'Payslip Mode', name: 'payslip mode: a yearly bonus is not multiplied by 12',
        steps: [{ tap: 'Payslip Mode' }, { set: ['Basic Salary', 80000] }, { set: ['Annual Bonus', 100000] }],
        expect: [{ label: 'Gross Annual Income', value: 80000 * 12 + 100000 }],
    },
    {
        // G1-02: the gross ÷ 12 tile is called what it is (₹15,00,000 / 12 = ₹1,25,000), the in-hand figure is the take-home above it.
        tool: TOOL, route: ROUTE, mode: 'New Regime, Annual Salary', name: 'the gross ÷ 12 tile says it is the gross salary, not in-hand pay',
        steps: [{ tap: 'Annual Salary' }, { set: ['Basic Salary', 1500000] }],
        expect: [{ label: 'Monthly gross salary (before tax)', value: 1500000 / 12 }],
        notSee: ['Monthly In-Hand Salary'],
    },
    (() => {
        // CTC mode: basic 40% of CTC, employer PF 12% of basic capped at ₹36,000 a year (G1-PF), gratuity 4.81% of basic.
        const ctc = 2000000, basic = ctc * 0.4, pf = Math.min(basic * 0.12, PF_CAP), grat = basic * 0.0481;
        const gross = ctc - pf - grat; const r = tax(r10(gross - 75000), 'new');
        return {
            tool: TOOL, route: ROUTE, mode: 'CTC', name: 'CTC ₹20,00,000: gross and tax',
            steps: [{ tap: 'CTC' }, { set: ['Annual CTC', ctc] }],
            // G1-27: the split this mode assumes is written on screen.
            see: ['CTC Breakdown', 'Auto-computed breakdown from CTC', 'Gross salary (before tax)', 'Assumes basic = 40% of CTC'],
            expect: [{ label: 'Gross Annual Income', value: gross }, { label: 'Final Tax Liability', value: r.total }],
        };
    })(),
    (() => {
        // G1-PF: CTC ₹30,00,000: basic ₹12,00,000, 12% = ₹1,44,000, capped at 12% of ₹25,000 × 12 = ₹36,000 a year
        // (₹3,000 a month) on each share. Gross = 30,00,000 − 36,000 − 57,720 = ₹29,06,280 (₹29,20,680 with the old
        // ₹21,600 cap); take-home = (gross − 36,000 own PF − tax) / 12.
        const ctc = 3000000, basic = ctc * 0.4, pf = Math.min(basic * 0.12, PF_CAP), grat = basic * 0.0481;
        const gross = ctc - pf - grat; const r = tax(r10(gross - 75000), 'new');
        return {
            tool: TOOL, route: ROUTE, mode: 'CTC', name: 'G1-PF: PF is capped at 12% of the ₹25,000 wage ceiling (₹36,000 a year) on both shares',
            steps: [{ tap: 'CTC' }, { set: ['Annual CTC', ctc] }],
            see: ['up to ₹3,000 a month'],
            expect: [
                { label: 'Employer PF (12%)', value: 36000 },
                { label: 'Your own PF (12% of basic, taken from your salary)', value: -36000 },
                { label: 'Gross Annual Income', value: gross },
                { label: 'Monthly Take-Home', value: (gross - pf - r.total) / 12 },
            ],
        };
    })(),
    (() => {
        // G1-03: the employee's own PF (12% of basic, same cap) is cut from the salary, so take-home is lower by it.
        // With the ₹15,000 ceiling: (19,39,920 − 21,600 − 1,79,903) / 12 = ₹1,44,868; with the ₹25,000 ceiling (G1-PF):
        // gross 20,00,000 − 36,000 − 38,480 = 19,25,520, take-home (19,25,520 − 36,000 − 1,76,908) / 12 = ₹1,42,718.
        const ctc = 2000000, basic = ctc * 0.4, pf = Math.min(basic * 0.12, PF_CAP), grat = basic * 0.0481;
        const gross = ctc - pf - grat; const r = tax(r10(gross - 75000), 'new');
        return {
            tool: TOOL, route: ROUTE, mode: 'CTC', name: 'CTC take-home leaves out the employee PF cut from salary',
            steps: [{ tap: 'CTC' }, { set: ['Annual CTC', ctc] }],
            expect: [{ label: 'Monthly Take-Home', value: (gross - pf - r.total) / 12 }, { label: 'Total Payroll Deductions', value: -pf }],
            notSee: ['Gross Salary In-Hand'],
        };
    })(),
    (() => {
        // W1-05: CTC ₹15,00,000 with professional tax ₹2,400 a year: take-home = (gross − own PF − PT − tax) / 12.
        const ctc = 1500000, basic = ctc * 0.4, pf = Math.min(basic * 0.12, PF_CAP), grat = basic * 0.0481;
        const gross = ctc - pf - grat; const r = tax(r10(gross - 75000), 'new');
        return {
            tool: TOOL, route: ROUTE, mode: 'CTC', name: 'CTC ₹15,00,000 with professional tax: both come off the take-home',
            steps: [{ tap: 'CTC' }, { set: ['Annual CTC', ctc] }, { set: ['Professional Tax (Annual)', 2400] }],
            expect: [{ label: 'Monthly Take-Home', value: (gross - pf - 2400 - r.total) / 12 }],
        };
    })(),
    {
        tool: TOOL, route: ROUTE, mode: 'Annual Salary, Old Regime', name: 'rent field is labelled with one period only',
        steps: [{ tap: 'Annual Salary' }, { tap: 'Old Regime' }],
        see: ['[field] Rent Paid (Annual)'],
        notSee: ['(Monthly) (Annual)'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Payslip Mode, Old Regime', name: 'payslip mode: the rent field says Monthly (it is multiplied by 12); one HRA field only',
        steps: [{ tap: 'Payslip Mode' }, { tap: 'Old Regime' }],
        see: ['[field] Rent Paid (Monthly)', 'HRA received, from your income details'],
        notSee: ['[field] Rent Paid (Annual)', '[field] HRA Received (Annual)', '[field] HRA Received (Monthly)'],
    },
    (() => {
        // W1-01 / G1-08: the HRA typed in the income details is the one the exemption uses.
        // Basic ₹10,00,000 a year, HRA ₹2,40,000, rent ₹2,40,000 a year, not a metro:
        // exemption = least of 2,40,000; 2,40,000 − 10% of 10,00,000 = 1,40,000; 40% of 10,00,000 = 4,00,000 → ₹1,40,000
        // (before the fix: ₹0, because the exemption read a second, empty "HRA Received" field).
        const hraEx = Math.min(240000, 240000 - 100000, 400000);
        const taxable = r10(1000000 + 240000 - 50000 - hraEx);
        return {
            tool: TOOL, route: ROUTE, mode: 'Annual Salary, Old Regime', name: 'HRA from the income details: ₹1,40,000 exempt on ₹2,40,000 rent',
            steps: [{ tap: 'Annual Salary' }, { tap: 'Old Regime' }, { set: ['Basic Salary', 1000000] }, { set: ['HRA Received', 240000] }, { set: ['Rent Paid (Annual)', 240000] }],
            expect: [{ label: 'HRA Exemption', value: hraEx }, { label: 'Taxable Income', value: taxable }],
        };
    })(),
    {
        // Monthly mode: basic ₹50,000, HRA ₹20,000, rent ₹20,000 a month, metro ticked (tax year 2026-27: 8 cities, rule 279):
        // least of 2,40,000; 2,40,000 − 60,000 = 1,80,000; 50% of 6,00,000 = 3,00,000 → ₹1,80,000.
        tool: TOOL, route: ROUTE, mode: 'Monthly Salary, Old Regime', name: 'monthly rent ₹20,000 is a yearly ₹2,40,000; the metro box names the cities',
        steps: [{ tap: 'Monthly Salary' }, { tap: 'Old Regime' }, { set: ['Basic Salary', 50000] }, { set: ['HRA Received', 20000] },
            { set: ['Rent Paid (Monthly)', 20000] }, { tap: 'I live in a metro city' }],
        see: ['Bengaluru, Hyderabad, Pune or Ahmedabad'],
        expect: [{ label: 'HRA Exemption', value: Math.min(240000, 240000 - 60000, 300000) }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'New Regime, Annual Salary', name: 'new regime: no line about 80C, 80D or home-loan interest (not allowed in the new regime)',
        steps: [{ tap: 'Annual Salary' }, { set: ['Basic Salary', 1500000] }],
        notSee: ['Tax-Saving Suggestions', 'under Sec 80C', 'Sec 80D'],
    },
    {
        // Old regime: the 80C room counts the employee PF already in 80C (₹21,600): 1,50,000 − 21,600 = ₹1,28,400.
        tool: TOOL, route: ROUTE, mode: 'Annual Salary, Old Regime', name: 'old regime: the 80C line counts the PF already in 80C and says it is the old regime',
        steps: [{ tap: 'Annual Salary' }, { tap: 'Old Regime' }, { set: ['Basic Salary', 1000000] }, { tap: 'Payroll Deductions' }, { set: ['Employee PF', 21600] }],
        see: ['Old regime: up to ₹1,28,400 more can be claimed under Sec 80C'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'FY 2026-27', name: 'banner does not claim new slabs (slabs unchanged since Budget 2025); header says tax year',
        steps: [],
        see: ['New Income-tax Act 2025: same tax rates', 'Tax Year 2026-27'],
        notSee: ['New tax slabs & revised Section 87A rebate', 'FY 2026-27 • AY 2027-28', 'Union Budget 2026'],
    },
    {
        // Owner, 29 Nov 2026: "Tax Year 2026-27" with the familiar term beside it once. Source: the Income-tax
        // Department's FAQ on the new Act, https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/objective-and-scope-new-act
        // (FAQ 8: "tax year" replaces "previous year" and "assessment year"; FAQ 9: Tax Year 2026-27 is 1 Apr 2026 to 31 Mar 2027).
        tool: TOOL, route: ROUTE, mode: 'FY 2026-27', name: 'this year is "Tax Year 2026-27", with FY 2026-27 / AY 2027-28 named once beside it',
        steps: [],
        see: ['Tax Year 2026-27 (earlier called FY 2026-27 / AY 2027-28) falls under the new Income-tax Act, 2025', 'New Regime (Tax Year 2026-27)'],
        notSee: ['FY 2026-27 (Current)', 'New Regime (FY 2026-27)', 'FY 2026-27 / AY 2027-28 by default'],
    },
    {
        // X-20: "Current" is on the financial year that contains today (the app clock is 16 Nov 2026).
        tool: TOOL, route: ROUTE, mode: 'FY 2026-27', name: '"(Current)" is on the year that contains today',
        steps: [],
        see: ['Tax Year 2026-27 (Current)'],
        notSee: ['FY 2025-26 (Current)'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Old Regime', name: 'old regime tab does not promise it "saves more"',
        steps: [{ tap: 'Annual Salary' }, { set: ['Basic Salary', 1500000] }],
        notSee: ['this regime saves more'],
        see: ['With deductions (HRA, 80C, 80D)'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'FY 2025-26', name: 'FY 2025-26 tab opens FY 2025-26 (same slabs)',
        steps: [{ tap: 'FY 2025-26' }, { tap: 'Annual Salary' }, { set: ['Basic Salary', 1500000] }],
        see: ['FY 2025-26 • AY 2026-27'],
        expect: [{ label: 'Final Tax Liability', value: tax(r10(1500000 - 75000), 'new').total }],
    },
    // ── Reopening: a history entry opens in its mode and regime with every input, also after a refresh ──
    (() => {
        const taxable = r10(1000000 - 50000 - 150000);
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-it-1`, mode: 'Annual Salary, Old Regime (reopened)', name: 'a history entry reopens in its mode and regime with its inputs, also after a refresh',
            seed: { history: [{ id: 'qa-it-1', calculatorId: 'income-tax', calculatorType: 'Income Tax Calculator', inputValues: { mode: 'annual', regime: 'old', fy: '2026-27', ageCategory: 'below_60', basicSalary: 1000000, section80C: 150000, isMetro: false }, resultValues: { primary: 1 }, timestamp: 1 }] },
            see: ['Deductions (Old Regime)'],
            fields: { 'Basic Salary': 1000000, 'Sec 80C / Sec 123': 150000 },
            expect: [{ label: 'Taxable Income', value: taxable }, { label: 'Final Tax Liability', value: tax(taxable, 'old').total }],
            reload: true,
        };
    })(),
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-it-2`, mode: 'CTC (reopened)', name: 'a CTC entry reopens in CTC mode with the CTC and the bonus',
        seed: { history: [{ id: 'qa-it-2', calculatorId: 'income-tax', calculatorType: 'Income Tax Calculator', inputValues: { mode: 'ctc', regime: 'new', fy: '2026-27', ageCategory: 'below_60', ctcAmount: 2000000, annualBonus: 100000 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        see: ['[field] Annual CTC'],
        fields: { 'Annual CTC': 2000000, 'Annual Bonus': 100000 },
        reload: true,
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'a saved income-tax entry shows its input mode in words',
        seed: { saved: [{ id: 'qa-it-3', calculatorId: 'income-tax', calculatorType: 'Income Tax Calculator', inputValues: { mode: 'payslip', regime: 'new', fy: '2026-27', basicSalary: 80000 }, resultValues: { primary: 50000 }, timestamp: 1 }] },
        see: ['Payslip Mode'],
    },
];
