// RD calculator: a fixed amount every month, interest compounded quarterly (the India Post / bank
// formula: each deposit grows by (1 + r/4)^(months it stays / 3)). Worked out here independently.
// Harness note: the "Yield: x%" badge sits between the "Maturity Amount" label and its figure, so the
// harness reads the yield as the maturity; the maturity is checked as Total Deposited + Interest Earned
// and as the whole figure on screen.
const ROUTE = '/calculator/recurring-deposit';
const TOOL = 'rd';

const rdMaturity = (m, rate, n) => {
    const q = rate / 400;
    let s = 0;
    for (let i = 1; i <= n; i++) s += m * Math.pow(1 + q, (n - i + 1) / 3);
    return s;
};
const yieldPa = (rate) => (Math.pow(1 + rate / 400, 4) - 1) * 100;
const inr = (v) => Math.round(v).toLocaleString('en-IN');

const rd = (name, m, rate, n, extra = {}) => {
    const a = rdMaturity(m, rate, n);
    return {
        tool: TOOL, route: ROUTE, mode: 'Maturity', name,
        steps: [{ set: ['Monthly Deposit', m] }, { set: ['Interest Rate', rate] }, { set: ['Time Period', n] }],
        see: ['Maturity Amount', `₹${inr(a)}`],
        // G4-06: the same interest figure has one name, "Interest Earned"; the deposits are "Total Deposited"
        notSee: ['Wealth Gained'],
        expect: [
            { label: 'Total Deposited', value: m * n },
            { label: 'Interest Earned', value: a - m * n },
            { label: 'Yield', value: yieldPa(rate), tol: 0.006 },
        ],
        ...extra,
    };
};

const seedRd = (id, inputValues, extra = {}) => ({ id, calculatorId: 'rd', calculatorType: 'rd', inputValues, resultValues: { primary: 1 }, timestamp: 1, ...extra });

export default [
    rd('typical: ₹5,000 a month for 12 months at 6.7%', 5000, 6.7, 12),
    rd('typical: the 5-year India Post RD, ₹5,000 a month at 6.7% (₹3,56,830 in the official table)', 5000, 6.7, 60),
    rd('very small: ₹100 a month for 6 months at 5%', 100, 5, 6),
    rd('very large: ₹1 lakh a month for 10 years at 7.5%', 100000, 7.5, 120),
    rd('boundary: 0% interest gives back exactly the deposits', 1000, 0, 24),
    {
        // G4-05: ₹0 is below the ₹100 minimum; the field says it used ₹100 (the old screen silently used ₹1)
        tool: TOOL, route: ROUTE, mode: 'Maturity', name: 'zero: ₹0 a month is raised to ₹100 and the field says so',
        steps: [{ set: ['Monthly Deposit', 0] }, { set: ['Interest Rate', 6.7] }, { set: ['Time Period', 12] }],
        see: ['Lowest allowed is ₹100. We used ₹100.'],
        expect: [{ label: 'Total Deposited', value: 1200 }, { label: 'Interest Earned', value: rdMaturity(100, 6.7, 12) - 1200 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Maturity', name: 'blank time period: the 6-month minimum, said under the field (no made-up 1-month RD)',
        steps: [{ set: ['Monthly Deposit', 5000] }, { set: ['Time Period', ''] }],
        see: ['No number entered. We used 6 mo, the lowest allowed.'],
        expect: [{ label: 'Total Deposited', value: 30000 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Maturity', name: 'range: 1,20,000 months is held to 120 and the field says so (no frozen screen)',
        steps: [{ set: ['Monthly Deposit', 5000] }, { set: ['Interest Rate', 6.7] }, { set: ['Time Period', 120000] }],
        see: ['Highest allowed is 120 mo. We used 120 mo.'],
        expect: [{ label: 'Total Deposited', value: 600000 }],
    },
    {
        // owner (G4-35): a plain starting number like the FD screen, not a published scheme rate
        tool: TOOL, route: ROUTE, mode: 'Maturity', name: 'the rate starts at a plain 6.5 with the neutral helper line',
        steps: [],
        see: ['[field] Interest Rate = 6.5', 'Enter the rate your bank has offered for this deposit.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Goal mode', name: 'goal: ₹5 lakh in 12 months at 6.7% needs about ₹40,186 a month (shown rounded up to ₹100)',
        steps: [{ set: ['Monthly Deposit', 5000] }, { set: ['Interest Rate', 6.7] }, { set: ['Time Period', 12] }],
        see: [`deposit ₹${inr(Math.ceil(500000 / rdMaturity(1, 6.7, 12) / 100) * 100)}/month`],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'What-If', name: 'what-if: ₹1,000 more a month',
        steps: [{ set: ['Monthly Deposit', 5000] }, { set: ['Interest Rate', 6.7] }, { set: ['Time Period', 12] }, { tap: 'What-If Simulator' }],
        expect: [
            { label: 'New Maturity', value: rdMaturity(6000, 6.7, 12) },
            { label: 'Extra Wealth', value: rdMaturity(1000, 6.7, 12) },
        ],
    },
    {
        // G4-07: a whole sentence with both amounts (was the fragment "bonus interest")
        tool: TOOL, route: ROUTE, mode: 'What-If', name: 'what-if: the bonus line names the extra deposit and the bonus amount',
        steps: [{ set: ['Monthly Deposit', 5000] }, { set: ['Interest Rate', 6.7] }, { set: ['Time Period', 12] }, { tap: 'What-If Simulator' }],
        see: [`Putting ₹1,000 more each month earns ₹${inr(rdMaturity(1000, 6.7, 12) - 12000)} more interest.`],
    },
    {
        // G4-07 / W2-27: ₹62,210 ÷ 1.05 = ₹59,248 is what the maturity buys in today's money; ₹2,962 is the loss
        tool: TOOL, route: ROUTE, mode: 'Advanced Details', name: 'inflation line is a whole sentence with the amounts',
        steps: [{ set: ['Monthly Deposit', 5000] }, { set: ['Interest Rate', 6.7] }, { set: ['Time Period', 12] }, { tap: 'Advanced Details' }],
        expect: [{ label: 'Purchasing Power', value: rdMaturity(5000, 6.7, 12) / 1.05 }],
        see: [`Your ₹${inr(rdMaturity(5000, 6.7, 12))} will buy about what ₹${inr(rdMaturity(5000, 6.7, 12) / 1.05)} buys today. Inflation takes away about ₹${inr(rdMaturity(5000, 6.7, 12) - rdMaturity(5000, 6.7, 12) / 1.05)}.`],
        notSee: ['of purchasing power lost due to inflation'],
    },
    {
        // G4-04: started 1 Jan 2024 for 12 months, matured 1 Jan 2025: today's value is the Maturity Amount
        // (₹62,210), not the old whole-quarter ₹62,555.
        tool: TOOL, route: ROUTE, mode: 'Tracker', name: 'tracker: a matured RD shows the same value as the maturity amount',
        steps: [{ set: ['Monthly Deposit', 5000] }, { set: ['Interest Rate', 6.7] }, { set: ['Time Period', 12] }, { date: ['RD Start Date', '2024-01-01'] }],
        expect: [
            { label: 'Deposited', value: 60000 },
            { label: "Today's value", value: rdMaturity(5000, 6.7, 12), tol: 1 },
        ],
    },
    {
        // A running RD: started 16 Aug 2026, 3 whole months to 16 Nov 2026 (the audit clock), 4 deposits
        // made (Aug, Sep, Oct, Nov). Value today = 5,000 × (1.01675^1 + 1.01675^(2/3) + 1.01675^(1/3) + 1).
        tool: TOOL, route: ROUTE, mode: 'Tracker', name: 'tracker: a running RD grows each deposit for the months it has stayed',
        steps: [{ set: ['Monthly Deposit', 5000] }, { set: ['Interest Rate', 6.7] }, { set: ['Time Period', 12] }, { date: ['RD Start Date', '2026-08-16'] }],
        expect: [
            { label: 'Deposited', value: 20000 },
            { label: "Today's value", value: 5000 * (Math.pow(1.01675, 1) + Math.pow(1.01675, 2 / 3) + Math.pow(1.01675, 1 / 3) + 1), tol: 1 },
        ],
    },
    // Reopening: a saved item and a history entry open with every input, also after a refresh; a save from an
    // older build (calculatorType 'rd', no id, a 'label' string among its results) still opens.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-rd-1`, mode: 'Maturity', name: 'a saved item reopens with its inputs, also after a refresh',
        seed: { saved: [seedRd('qa-rd-1', { monthly: 3000, rate: 7.1, months: 24, inflation: 6 })] },
        fields: { 'Monthly Deposit': 3000, 'Interest Rate': 7.1, 'Time Period': 24 },
        expect: [{ label: 'Total Deposited', value: 72000 }, { label: 'Interest Earned', value: rdMaturity(3000, 7.1, 24) - 72000 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-rd-h1`, mode: 'Maturity', name: 'a history entry reopens with its inputs',
        seed: { history: [seedRd('qa-rd-h1', { monthly: 10000, rate: 6, months: 36, inflation: 5 })] },
        fields: { 'Monthly Deposit': 10000, 'Interest Rate': 6, 'Time Period': 36 },
        expect: [{ label: 'Interest Earned', value: rdMaturity(10000, 6, 36) - 360000 }],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-rd-old`, mode: 'Maturity', name: 'a save from an older build still opens with its inputs',
        seed: { saved: [{ id: 'qa-rd-old', calculatorType: 'rd', inputValues: { monthly: 2000, rate: 6.8, months: 60 }, resultValues: { primary: 1, label: 'Maturity Amount', invested: 120000, returns: 1 }, timestamp: 1 }] },
        fields: { 'Monthly Deposit': 2000, 'Interest Rate': 6.8, 'Time Period': 60 },
        expect: [{ label: 'Total Deposited', value: 120000 }],
    },
];
