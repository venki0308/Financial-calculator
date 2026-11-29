// Credit card interest calculator: the finance charge on a balance for a number of days, with 18% GST on
// the interest, worked out here independently (daily rate = annual rate / 365).
// The GST switch is named "Include 18% GST on Interest"; these cases keep GST on (the default).
// Sources: RBI Master Direction, Credit Card and Debit Card, Issuance and Conduct, 2022
// (rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12300): 3(a)(xvi) the interest-free period is "subject to
// the payment of entire outstanding on or before the payment due date"; 9(b)(vi) "Interest shall be levied only
// on the outstanding amount, adjusted for payments/refunds/reversed transactions"; 9(b)(ii) the minimum amount due
// must be set "so as to ensure there is no negative amortization" (no formula is given). GST: CBIC Circular
// 102/21/2019-GST para 4 (card interest is not exempt: entry 27 of Notification 12/2017 excludes "interest
// involved in credit card services"; a service fee is not interest) and Notification 11/2017-Central Tax (Rate),
// heading 9971 (v): 9% + 9% = 18%, on interest and on fees.
const ROUTE = '/calculator/credit-card-interest';
const TOOL = 'cc-interest';

const charge = (balance, rate, days) => {
    const daily = balance * rate / 100 / 365;
    const interest = daily * days;
    const gst = interest * 0.18;
    return { daily, interest, gst, total: interest + gst, perMonth: (interest + gst) / days * 30, rateWithGst: Math.round(rate * 1.18 * 100) / 100 };
};
/** A fixed payment every month; interest (APR/12) + 18% GST added each month. */
const fixedPlan = (balance, rate, pay) => {
    const r = rate / 1200 * 1.18;
    if (r > 0 && pay <= balance * r) return { never: true };
    if (r === 0) return { months: Math.ceil(balance / pay), interest: 0 };
    let b = balance, interest = 0, m = 0;
    while (b > 0.5 && m < 600) { const i = b * r; interest += i; b = b + i - pay; m++; }
    return { months: m, interest: Math.round(interest) };
};
/** Paying only the minimum due, the same rule as the Payoff calculator: after the month's interest + GST, the larger
 *  of 5% of what is owed and (interest at APR/12 + 1%), rounded up, at least ₹200, never more than the balance.
 *  Worked example: ₹50,000 at 42% takes 276 months (23 years) and ₹1,80,599 of interest + GST, the same as the
 *  Payoff screen (before: this screen used 5% only, 27 years 9 months and ₹2,23,010). */
const minimumOnly = (balance, rate) => {
    // Interest, then 18% GST on it, then the minimum on the new balance. The sums are done in this order because
    // the minimum is rounded up to a whole rupee each month: over 600+ months a different float order flips a
    // few round-ups and drifts by ₹20 to ₹30.
    const r = rate / 100 / 12;
    let b = balance, interest = 0, m = 0;
    while (b > 1 && m < 1200) {   // 60% + GST needs 647 months, 55% needs 605: a 600 stop cut them short
        const i = b * r, g = i * 0.18; interest += i + g; b += i + g;
        b -= Math.min(b, Math.max(200, Math.ceil(Math.max(b * 0.05, b * (rate / 100) / 12 + b * 0.01)))); m++;
    }
    return { months: m, interest: Math.round(interest) };
};
const inr = (v) => '₹' + Math.round(v).toLocaleString('en-IN');

const inputs = (balance, rate, days) => [
    { set: ['Outstanding Balance', balance] },
    { set: ['Annual Interest Rate', rate] },
    { set: ['Days Since Payment', days] },
];

const breakdown = (name, balance, rate, days) => {
    const c = charge(balance, rate, days);
    return {
        tool: TOOL, route: ROUTE, mode: 'Finance charge', name,
        steps: inputs(balance, rate, days),
        expect: [
            { label: 'Principal Balance', value: balance },
            { label: 'Daily Interest', value: c.daily },
            { label: 'Interest for Period', value: c.interest },
            { label: 'GST (18%)', value: c.gst },
            { label: 'Total Finance Charge', value: c.total },
            { label: 'Effective Cost / Month', value: c.perMonth },
            { label: 'Interest + GST Rate', value: c.rateWithGst, tol: 0.005 },
        ],
    };
};

const timeline = (name, balance, rate) => {
    const p5 = Math.max(Math.round(balance * 0.05), 200), p10 = Math.max(Math.round(balance * 0.10), 200), p25 = Math.max(Math.round(balance * 0.25), 200);
    const a = fixedPlan(balance, rate, p5), b = fixedPlan(balance, rate, p10), c = fixedPlan(balance, rate, p25);
    const row = (label, pay, plan) => ({ label, text: plan.never ? '∞' : `${inr(pay)} /mo ${plan.months} mo`, within: 3 });
    return {
        tool: TOOL, route: ROUTE, mode: 'Debt-Free Timeline', name,
        steps: inputs(balance, rate, 30),
        see: ['Debt-Free Timeline'],
        expectText: [row("Fixed 5% of today's balance", p5, a), row('10% of balance', p10, b), row('25% of balance', p25, c)],
    };
};

// 12-month target: the fixed payment that clears the balance in 12 months (annuity on APR/12 × 1.18).
const target = (balance, rate, m) => {
    const r = rate / 1200 * 1.18, pw = Math.pow(1 + r, m);
    const pay = balance * r * pw / (pw - 1);
    return { pay: Math.ceil(pay), interest: Math.round(pay * m - balance) };
};
const t12 = target(50000, 42, 12);
const trap = minimumOnly(50000, 42);
const plan25 = fixedPlan(50000, 42, 12500);

export default [
    breakdown('typical: ₹50,000 at 42% for 30 days', 50000, 42, 30),     // ₹1,726 + ₹311 GST = ₹2,037
    breakdown('typical: ₹1,20,000 at 39% for 45 days', 120000, 39, 45),
    breakdown('very small: ₹100 at 42% for 30 days', 100, 42, 30),
    breakdown('very large: ₹1 crore at 36% for 45 days', 10000000, 36, 45),
    breakdown('boundary: 0% for 30 days', 50000, 0, 30),
    breakdown('boundary: 1 day', 50000, 42, 1),
    breakdown('boundary: 365 days', 50000, 42, 365),
    timeline('typical: ₹50,000 at 42%', 50000, 42),
    timeline('typical: ₹2,00,000 at 30%', 200000, 30),
    timeline('boundary: 0%', 50000, 0),
    {
        tool: TOOL, route: ROUTE, mode: 'Debt-Free Timeline', name: 'very small: a 5% (₹200) payment that clears ₹100 in a month still pays interest',
        steps: inputs(100, 42, 30),
        expectText: [{ label: "Fixed 5% of today's balance", text: '1 mo', within: 3 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Debt-Free Timeline', name: 'target: clear in 12 months',
        steps: inputs(50000, 42, 30),
        see: [`Pay a fixed ${inr(t12.pay)}/month and this balance clears in 12 months, costing ${inr(t12.interest)} in interest + GST.`],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'The Minimum-Due Trap', name: 'minimum due only: how long and how much interest',
        steps: inputs(50000, 42, 30),
        see: ['The Minimum-Due Trap', `${Math.floor(trap.months / 12)}y ${trap.months % 12}m`, `costs ${inr(trap.interest)} in interest`],
    },
    {
        // With 5% only, 60% + GST (5.9% a month) made the balance grow, which RBI 9(b)(ii) says the minimum due must
        // not do; the interest + 1% part of the rule keeps it shrinking, so the trap now shows how long it takes.
        tool: TOOL, route: ROUTE, mode: 'The Minimum-Due Trap', name: 'boundary: 60% + GST, the minimum still brings the balance down',
        steps: inputs(50000, 60, 30),
        see: [`${Math.floor(minimumOnly(50000, 60).months / 12)}y ${minimumOnly(50000, 60).months % 12}m`, `costs ${inr(minimumOnly(50000, 60).interest)} in interest`],
        notSee: ['never clears this balance'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Recommended Action', name: '"saving vs minimum payments" is measured against the minimum due',
        // 25% of ₹50,000 = ₹12,500 a month against the shrinking minimum due of the trap above
        steps: inputs(50000, 42, 30),
        expect: [{ label: 'saving', value: trap.interest - plan25.interest }],
        see: ['against paying only the minimum due'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Recommended Action', name: 'boundary: 55% + GST, a "saving" is not the plan\'s own interest',
        steps: inputs(50000, 55, 30),
        notSee: ['vs minimum payments'],
        // the 25% plan's own interest must not be printed as the saving
        expect: [{ label: 'saving', value: minimumOnly(50000, 55).interest - fixedPlan(50000, 55, 12500).interest }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Pay Full vs Carry Balance', name: 'a year of interest + GST on a carried balance',
        steps: inputs(50000, 42, 30),
        expect: [{ label: 'Carry Balance', value: 50000 * 0.42 * 1.18 }],   // ₹24,780
    },
    {
        tool: TOOL, route: ROUTE, mode: 'GST Impact', name: '"Over 12 months" GST for a 90-day balance is a year of GST, not 12 x 90 days',
        steps: inputs(50000, 42, 90),
        // before: 12 × the 90-day GST = ₹11,185; after: a year of GST on ₹50,000 at 42% = 50,000 × 0.42 × 0.18 = ₹3,780
        expect: [{ label: "to your charges. Over a full year on this balance, that's about", value: 50000 * 0.42 * 0.18 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Payment Scenarios', name: 'what is left after paying 80% includes the interest charged',
        // Paying 80% of ₹50,000 leaves ₹10,000, and the app's own rule charges interest on the full balance:
        // ₹10,000 + ₹1,726 + ₹311 GST = ₹12,037 to pay next.
        steps: inputs(50000, 42, 30),
        // columns: If you pay | Interest + GST charged | You will owe next
        expectText: [
            { label: '80%', text: `${inr(charge(50000, 42, 30).total)} ${inr(10000 + charge(50000, 42, 30).total)}`, within: 2 },
            { label: 'Full (100%)', text: '₹0 ₹0', within: 2 },
        ],
        see: ['Interest + GST charged', 'You will owe next', 'Paying less than the full bill loses the interest-free period'],
        notSee: ['Baseline', 'Interest saved'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Cash Advance Calculator', name: 'cash advance: ₹10,000, 2.5% fee, 30 days at 42%',
        steps: [{ tap: 'Cash Advance Calculator' }, { set: ['Cash Advance Amount', 10000] }, { set: ['Processing Fee', 2.5] }, { set: ['Days Outstanding', 30] }],
        // fee ₹250 + GST ₹45; interest ₹345 + GST ₹62; total ₹702; ₹702 on ₹10,000 for 30 days = 85.41% a year
        expect: [
            { label: 'Interest + GST', value: 345 + 62 },
            { label: 'Total Cost', value: 702 },
            { label: 'Cost as a yearly rate (fee included)', value: Math.round(702 / 10000 * 365 / 30 * 10000) / 100, tol: 0.005 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Cash Advance Calculator', name: 'the fee row says it is the fee plus its GST (₹250 + ₹45)',
        steps: [{ tap: 'Cash Advance Calculator' }, { set: ['Cash Advance Amount', 10000] }, { set: ['Processing Fee', 2.5] }, { set: ['Days Outstanding', 30] }],
        expect: [{ label: 'Fee + GST', value: 250 + 45 }],
        notSee: ['Fee GST (18%)', 'Effective APR'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Finance charge', name: 'zero balance: no NaN, no plan',
        steps: [{ set: ['Outstanding Balance', 0] }],
        notSee: ['Debt-Free Timeline', 'The Minimum-Due Trap'],
        expect: [{ label: 'Total Finance Charge', value: 0 }],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-cci-1`, mode: 'Finance charge', name: 'a history entry reopens with every input, also after a refresh',
        seed: { history: [{ id: 'qa-cci-1', calculatorId: 'cc-interest', calculatorType: 'CC Interest Calculator', inputValues: { balance: 75000, rate: 36, days: 45, includeGST: true, caAmount: 20000, caFeePercent: 3, caDays: 15 }, resultValues: { primary: charge(75000, 36, 45).total }, timestamp: 1 }] },
        fields: { 'Outstanding Balance': 75000, 'Annual Interest Rate': 36, 'Days Since Payment': 45 },
        expect: [{ label: 'Total Finance Charge', value: charge(75000, 36, 45).total }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-cci-2`, mode: 'Finance charge', name: 'an older entry (no cash advance inputs) still opens with its balance',
        seed: { history: [{ id: 'qa-cci-2', calculatorType: 'CC Interest Calculator', calculatorId: 'cc-interest', inputValues: { balance: 30000, rate: 40, days: 20, includeGST: true }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Outstanding Balance': 30000, 'Annual Interest Rate': 40, 'Days Since Payment': 20 },
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Finance charge', name: 'one name for the rate with GST',
        steps: inputs(50000, 42, 30),
        see: ['Interest + GST rate', 'An interest + GST rate of 49.56% a year is very high.'],
        notSee: ['Effective APR'],
    },
];
