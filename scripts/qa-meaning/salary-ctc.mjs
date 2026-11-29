// Salary Hike Calculator (/calculator/salary-hike): the CTC Breakdown and Compare Offers modes and the
// Tax Impact card (the two hike modes themselves are in salary-hike.mjs). Worked out here independently.
// The screen states its own assumptions and the cases follow them: basic = 50% of fixed pay, employee PF = 12% of
// basic, professional tax ₹2,400 a year, income tax in the new regime (₹75,000 standard deduction, 87A nil up to
// ₹12L taxable with marginal relief, 4% cess) on the salary, with the surcharge above ₹50 lakh (10%/15%/25%, with
// marginal relief), because that is the law (G1-22; Finance Act 2026 https://egazette.gov.in/WriteReadData/2026/271439.pdf,
// new regime surcharge capped at 25%, as recorded in seo/research/verified-facts-2026-11-17.md).
// G1-22 worked example: ₹50,00,000 at 50%: new taxable ₹74,25,000, slab tax ₹18,07,500, 10% surcharge ₹1,80,750
// (below the marginal-relief cap), cess 4%: ₹20,67,780; current salary ₹49,25,000 taxable: ₹10,99,800 (no surcharge).
// Extra tax ₹9,67,980, net increase ₹15,32,020 (the screen showed ₹7,80,000 and ₹17,20,000 before the fix).
// The take-home % ("Take-home ≈ x% of new CTC") is worked on the same money as the monthly take-home (W1-19).
const ROUTE = '/calculator/salary-hike';
const TOOL = 'salary-ctc';

const NEW = [[400000, 0], [800000, 5], [1200000, 10], [1600000, 15], [2000000, 20], [2400000, 25], [Infinity, 30]];
const slab = (inc) => { let t = 0, lo = 0; for (const [hi, r] of NEW) { if (inc > lo) t += (Math.min(inc, hi) - lo) * r / 100; lo = hi; } return t; };
/** New-regime tax on a taxable income, with 87A marginal relief, surcharge with marginal relief, and cess. */
function tax(taxable) {
    if (taxable <= 1200000) return 0;
    const t = Math.min(slab(taxable), taxable - 1200000);
    let sur = 0;
    for (const [th, rate, prev] of [[20000000, 0.25, 0.15], [10000000, 0.15, 0.10], [5000000, 0.10, 0]]) {
        if (taxable > th) { sur = t * rate; const cap = slab(th) * (1 + prev) + (taxable - th); if (t + sur > cap) sur = cap - t; break; }
    }
    return (t + sur) * 1.04;
}
/** ₹ with Indian digit grouping, whole rupees (as the screen prints amounts). */
const inr = (v) => {
    const n = Math.round(v); const s = String(Math.abs(n));
    const head = s.slice(0, -3), tail = s.slice(-3);
    return (n < 0 ? '-₹' : '₹') + (head ? head.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + tail;
};

// ── CTC Breakdown: variable is a share of the TOTAL CTC ("0% to 50% of CTC") ──
function ctcFigures(ctc, varPct, ach, fixedHike, varHike = fixedHike) {
    const curFixed = ctc * (1 - varPct / 100), curVar = ctc * varPct / 100;
    const newFixed = curFixed * (1 + fixedHike / 100), newVar = curVar * (1 + varHike / 100);
    const newCTC = newFixed + newVar;
    const basic = newFixed * 0.5, pf = basic * 0.12, pt = 2400;
    const incomeTax = tax(Math.max(0, newFixed - 75000));
    const takeHomeAnnual = newFixed - pf - pt - incomeTax;
    const payout = newVar * ach / 100;
    const inHandPct = newCTC > 0 ? takeHomeAnnual / newCTC * 100 : 0;
    return { curFixed, curVar, newFixed, newVar, newCTC, basic, pf, incomeTax, takeHomeAnnual, payout, inHandPct, curPayout: curVar * ach / 100 };
}
const ctcCase = (name, ctc, varPct, ach, fixedHike, extra = {}) => {
    const r = ctcFigures(ctc, varPct, ach, fixedHike);
    return {
        tool: TOOL, route: ROUTE, mode: 'CTC Breakdown', name,
        steps: [{ tap: 'CTC Breakdown' }, { set: ['Current Total CTC (Annual)', ctc] }, { set: ['Variable Pay Component', varPct] },
            { set: ['Achievement vs Target', ach] }, { set: ['Hike % on Fixed Pay', fixedHike] }],
        see: ['[field] Current Total CTC (Annual)', 'New Total CTC', 'Year-Wise CTC Projection', 'Assumes basic = 50% of fixed pay'],
        notSee: ['[field] Expected Hike %', 'Offer A'],
        expect: [
            { label: 'New Total CTC', value: r.newCTC },
            { label: 'Current Fixed (Annual)', value: r.curFixed },
            { label: 'Current Fixed (Monthly)', value: r.curFixed / 12 },
            { label: 'New Fixed (Annual)', value: r.newFixed },
            { label: 'New Fixed (Monthly)', value: r.newFixed / 12 },
            { label: 'Fixed Pay Hike (Annual)', value: r.newFixed - r.curFixed },
            { label: 'Current Variable Target', value: r.curVar },
            { label: `Actual Payout (${ach}% achievement)`, value: r.curPayout },
            { label: 'New Variable Target', value: r.newVar },
            { label: `New Payout (${ach}% achievement)`, value: r.payout },
            { label: 'Basic (50% of New Fixed)', value: r.basic },
            { label: 'PF Deduction (12% of Basic)', value: -r.pf },   // printed as a deduction: "-₹79,200/yr"
            { label: 'Income tax (new regime)', value: -r.incomeTax },  // W1-19: the tax is a line of the breakdown
            { label: 'Est. Take-Home (Annual)', value: r.takeHomeAnnual },
            { label: 'Est. Take-Home (Monthly)', value: r.takeHomeAnnual / 12 },
            { label: 'Take-home', value: r.inHandPct, tol: 0.06 },
            // G1-23: the achievement scenarios are for the NEW variable target
            { label: 'Your new variable pay target is', value: r.newVar },
        ],
        ...extra,
    };
};

// ── Compare Offers: "Fixed CTC" + variable as a % of that fixed pay, joining bonus in year 1 ──
function offer(fixed, varPct, joining) {
    const varT = fixed * varPct / 100, total = fixed + varT;
    const pf = fixed * 0.5 * 0.12, pt = 2400;
    const thAnnual = fixed - pf - pt - tax(Math.max(0, fixed - 75000));
    const year1 = fixed + varT + joining - pf - pt - tax(Math.max(0, fixed + varT + joining - 75000));
    return { fixed, varT, total, thMonthly: thAnnual / 12, thAnnual, joining, year1 };
}
const compareCase = (name, A, B, extra = {}) => {
    const a = offer(...A), b = offer(...B);
    const win = (x, y) => (x > y ? 'A' : y > x ? 'B' : null);
    // A table row reads "₹A [✓] ₹B [✓]": check that each offer's amount is in the row.
    const row = (label, x, y) => [{ label, text: inr(x) }, { label, text: inr(y) }];
    return {
        tool: TOOL, route: ROUTE, mode: 'Compare Offers', name,
        steps: [{ tap: 'Compare Offers' },
            { set: ['Fixed CTC', A[0]], nth: 1 }, { set: ['Variable pay (% of fixed pay)', A[1]], nth: 1 }, { set: ['Joining Bonus', A[2]], nth: 1 },
            { set: ['Fixed CTC', B[0]], nth: 2 }, { set: ['Variable pay (% of fixed pay)', B[1]], nth: 2 }, { set: ['Joining Bonus', B[2]], nth: 2 }],
        see: ['Offer A', 'Offer B', 'Side-by-Side Comparison', 'Verdict'],
        notSee: ['[field] Expected Hike %', 'New Total CTC'],
        expectText: [
            ...row('Fixed CTC (Annual)', a.fixed, b.fixed),
            ...row('Var Target', a.varT, b.varT),
            ...row('Total CTC', a.total, b.total),
            ...row('Est. Take-Home / Mo', a.thMonthly, b.thMonthly),
            ...row('Year 1 in hand (after tax and PF)', a.year1, b.year1),
            ...(win(a.total, b.total) ? [{ label: 'Higher CTC', text: `Offer ${win(a.total, b.total)}` }] : []),
            ...(win(a.thAnnual, b.thAnnual) ? [{ label: 'Higher Take-Home', text: `Offer ${win(a.thAnnual, b.thAnnual)}` }] : []),
            ...(win(a.year1, b.year1) ? [{ label: 'More in hand in year 1', text: `Offer ${win(a.year1, b.year1)}` }] : []),
        ],
        ...extra,
    };
};

// ── Tax Impact card (Find New Salary mode): extra tax on the raise and what is left of it ──
const taxImpact = (name, current, pct, extra = {}) => {
    const hike = current * pct / 100;
    const addTax = Math.max(0, tax(Math.max(0, current + hike - 75000)) - tax(Math.max(0, current - 75000)));
    return {
        tool: TOOL, route: ROUTE, mode: 'Find New Salary: Tax Impact of Hike', name,
        // No mode tap: the screen opens in the mode that asks for a hike %. In today's build that mode's button is
        // wrongly named "Find Hike %" (the known swapped-label bug the main session fixes), so this works before and after.
        steps: [{ set: ['Current Annual Salary', current] }, { set: ['Expected Hike %', pct] }],
        ...(addTax > 0
            ? { see: ['Tax Impact of Hike'], expect: [
                { label: 'Gross Hike Amount', value: hike },
                { label: 'Additional Tax on Hike', value: -addTax },   // printed as a deduction: "-₹60,580"
                { label: 'Net Take-Home Increase', value: hike - addTax },
            ] }
            : { notSee: ['Tax Impact of Hike'] }),
        ...extra,
    };
};

export default [
    ctcCase('typical: ₹15,00,000 CTC, 20% variable, 100% achievement, 10% hike', 1500000, 20, 100, 10),
    ctcCase('80% achievement', 1500000, 20, 80, 10),
    ctcCase('very small: ₹1,00,000 CTC, no variable, no hike', 100000, 0, 100, 0),
    ctcCase('boundary: 50% variable (the largest allowed)', 2000000, 50, 120, 10),
    ctcCase('boundary: new fixed pay ₹12,75,000 (87A edge for the take-home)', 1416667, 10, 100, 0),
    ctcCase('very large: ₹10 crore CTC, 100% hike on fixed (surcharge applies)', 100000000, 50, 100, 100),
    (() => {
        // A different hike on the variable part: fixed +10%, variable +0%. New CTC = 13,20,000 + 3,00,000.
        const r = ctcFigures(1500000, 20, 100, 10, 0);
        return {
            tool: TOOL, route: ROUTE, mode: 'CTC Breakdown', name: 'custom variable hike 0%: New Total CTC uses it (as the year table does)',
            steps: [{ tap: 'CTC Breakdown' }, { tap: 'Use a different hike % for variable pay' }, { set: ['Hike % on Variable Pay', 0] }],
            see: ['[field] Hike % on Variable Pay'],
            expect: [
                { label: 'New Total CTC', value: r.newCTC },
                { label: 'New Variable Target', value: r.newVar },
                { label: 'New Payout (100% achievement)', value: r.payout },
            ],
        };
    })(),
    compareCase('typical: the default offers (A ₹15L + 15%, B ₹16L + 20% + ₹2L joining)', [1500000, 15, 0], [1600000, 20, 200000]),
    compareCase('A: higher fixed share in variable; B: no variable but a ₹5 lakh joining bonus in year 1', [2000000, 30, 0], [2100000, 0, 500000]),
    compareCase('very small: ₹1,00,000 fixed each, no variable', [100000, 0, 0], [100000, 0, 10000]),
    compareCase('very large: ₹10 crore fixed (surcharge applies)', [100000000, 10, 0], [90000000, 20, 0]),
    {
        tool: TOOL, route: ROUTE, mode: 'Compare Offers', name: 'ESOP value typed in shows up in the comparison',
        steps: [{ tap: 'Compare Offers' }, { set: ['ESOP Value', 5000000], nth: 2 }],
        // G1-19 (owner: show it, keep it out of the totals): a row of its own; Offer B's total CTC and year-1
        // figures do not change with it (the default offers: B total CTC ₹19,20,000).
        expectText: [{ label: 'ESOP value (not cash, not in totals)', text: '₹50,00,000' }, { label: 'Total CTC', text: inr(offer(1600000, 20, 200000).total) }],
        // G1-27: the split the take-home assumes is written under the comparison.
        see: ['Assumes basic = 50% of fixed pay, PF at 12% of the full basic'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Compare Offers', name: 'variable field says what the % is of',
        steps: [{ tap: 'Compare Offers' }],
        see: ['[field] Variable pay (% of fixed pay)'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Compare Offers', name: 'year-1 row says it is after tax',
        steps: [{ tap: 'Compare Offers' }],
        see: ['Year 1 in hand (after tax and PF)', 'More in hand in year 1'],
        notSee: ['Total Year 1 Value', 'Better Year 1'],
    },
    taxImpact('typical: ₹13,00,000 at 10% (into marginal relief)', 1300000, 10),   // ₹60,580 extra tax
    taxImpact('crossing the 87A edge: ₹12,00,000 at 10%', 1200000, 10),           // ₹46,800
    taxImpact('stays under ₹12.75 lakh: no tax, no card', 1200000, 6.25),
    taxImpact('very small: ₹1,00,000 at 10%', 100000, 10),
    taxImpact('higher slab: ₹30,00,000 at 20%', 3000000, 20),
    taxImpact('very large: ₹50,00,000 at 50% (crosses the ₹50 lakh surcharge line)', 5000000, 50),
    taxImpact('zero hike: no card', 1500000, 0),
    // ── Reopening: CTC Breakdown and Compare Offers entries open in their own mode with every input ──
    (() => {
        const r = ctcFigures(1800000, 25, 90, 12, 5);
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-ctc-1`, mode: 'CTC Breakdown (reopened)', name: 'a saved CTC breakdown reopens with every input, also after a refresh',
            seed: { saved: [{ id: 'qa-ctc-1', calculatorId: 'salary-hike', calculatorType: 'Salary Hike Calculator', inputValues: { mode: 'ctcBreakdown', ctcAmount: 1800000, variablePct: 25, achievementPct: 90, fixedHikePct: 12, variableHikePct: 5, useCustomVariableHike: true, period: 3, periodUnit: 'years' }, resultValues: { primary: r.newCTC }, timestamp: 1 }] },
            see: ['New Total CTC'],
            fields: { 'Current Total CTC (Annual)': 1800000, 'Variable Pay Component': 25, 'Achievement vs Target': 90, 'Hike % on Fixed Pay': 12, 'Hike % on Variable Pay': 5, 'Projection Period': 3 },
            expect: [{ label: 'New Total CTC', value: r.newCTC }, { label: 'New Variable Target', value: r.newVar }],
            reload: true,
        };
    })(),
    (() => {
        const a = offer(2000000, 10, 100000), b = offer(1800000, 25, 0);
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-cmp-1`, mode: 'Compare Offers (reopened)', name: 'a saved comparison reopens with both offers',
            seed: { saved: [{ id: 'qa-cmp-1', calculatorId: 'salary-hike', calculatorType: 'Salary Hike Calculator', inputValues: { mode: 'compare', offerA_salary: 2000000, offerA_variable: 10, offerA_joining: 100000, offerA_esop: 0, offerB_salary: 1800000, offerB_variable: 25, offerB_joining: 0, offerB_esop: 0 }, resultValues: { primary: a.total }, timestamp: 1 }] },
            see: ['Side-by-Side Comparison'],
            fields: { 'Fixed CTC': 2000000, 'Joining Bonus': 100000 },
            expectText: [{ label: 'Total CTC', text: inr(a.total) }, { label: 'Total CTC', text: inr(b.total) }],
            reload: true,
        };
    })(),
    {
        // G1-24: a saved comparison names both offers' figures; no internal key names, percentages keep their % sign.
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'a saved comparison card names each figure as the screen does',
        seed: { saved: [{ id: 'qa-cmp-2', calculatorId: 'salary-hike', calculatorType: 'Salary Hike Calculator',
            labels: { offerA_salary: 'sh.offerAFixed', offerA_variable: 'sh.offerAVariable', offerB_salary: 'sh.offerBFixed', offerB_variable: 'sh.offerBVariable', offerATotalCTC: 'sh.offerATotalCTC', offerBTotalCTC: 'sh.offerBTotalCTC' },
            inputValues: { mode: 'compare', offerA_salary: 1500000, offerA_variable: 15, offerB_salary: 1600000, offerB_variable: 20 },
            resultValues: { primary: 1725000, offerATotalCTC: 1725000, offerBTotalCTC: 1920000 }, timestamp: 1 }] },
        steps: [{ tap: 'Salary Hike' }],
        see: ['Compare Offers', 'Offer A: total CTC', 'Offer B: total CTC', '15%'],
        notSee: ['offerA_salary', 'OFFER A_SALARY', 'offerATotalCTC'],
    },
];
