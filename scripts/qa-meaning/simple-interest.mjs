// Interest calculator (route simple-interest): three modes, worked out here independently.
//   Flat Interest     ₹r per ₹100 per month (the village rate): monthly interest = P/100 × r
//   Simple Interest   SI = P × R × T / 100, T in years (tenure is entered in months)
//   Compound Interest A = P (1 + R/100/n)^(n × T)
const ROUTE = '/calculator/simple-interest';
const TOOL = 'simple-interest';

const flat = (name, p, r, months) => {
    const monthly = p / 100 * r;
    return {
        tool: TOOL, route: ROUTE, mode: 'Flat Interest', name,
        steps: [{ tap: 'Flat Interest' }, { set: ['Loan / Principal Amount', p] }, { set: ['Rate (₹ per ₹100 / month)', r] }, { set: ['Tenure (Months)', months] }],
        see: ['Monthly Interest Payable', '[field] Rate (₹ per ₹100 / month)'],
        notSee: ['[field] Annual Interest Rate', 'Compounding Frequency'],
        expect: [
            { label: 'Monthly Interest Payable', value: monthly },
            { label: 'Loan Amount', value: p },
            { label: 'Monthly Interest', value: monthly },
            { label: 'Equiv. Monthly Rate', value: r, tol: 0.005 },
            { label: 'Equiv. Annual Rate', value: r * 12, tol: 0.005 },
            { label: `Total Interest (${months} mo)`, value: monthly * months },
            { label: 'Total Payable', value: p + monthly * months },
        ],
    };
};
const simple = (name, p, rate, months) => {
    const si = p * rate * (months / 12) / 100;
    return {
        tool: TOOL, route: ROUTE, mode: 'Simple Interest', name,
        steps: [{ tap: 'Simple Interest' }, { set: ['Loan / Principal Amount', p] }, { set: ['Annual Interest Rate', rate] }, { set: ['Tenure (Months)', months] }],
        // owner (G4-10): the flat split of (principal + simple interest) is not called an EMI, and the screen
        // says the interest is on the full amount for the whole period
        see: ['Total Amount', 'Payment Frequency', 'Interest here is on the full amount for the whole period.'],
        notSee: ['[field] Rate (₹ per ₹100 / month)', 'Compounding Frequency', 'Monthly EMI'],
        expect: [
            { label: 'Total Amount', value: p + si },
            { label: 'Principal', value: p },
            { label: 'Total Interest (SI)', value: si },
            { label: 'Monthly Interest Only', value: si / months },
            { label: 'Village Rate (₹ / ₹100)', value: rate / 12, tol: 0.005 },
            { label: 'Equal monthly payment (flat)', value: (p + si) / months },
        ],
    };
};
const FREQ = { 12: 'Monthly', 4: 'Quarterly', 2: 'Half-Yr', 1: 'Yearly' };
const compound = (name, p, rate, months, n) => {
    const a = p * Math.pow(1 + rate / 100 / n, n * months / 12);
    return {
        tool: TOOL, route: ROUTE, mode: 'Compound Interest', name,
        steps: [{ tap: 'Compound Interest' }, { set: ['Loan / Principal Amount', p] }, { set: ['Annual Interest Rate', rate] }, { set: ['Tenure (Months)', months] }, { tap: FREQ[n] }],
        see: ['Compounding Frequency'],
        // owner (G4-10): no "Avg. Monthly Payment" row, nothing is paid monthly when interest compounds
        notSee: ['Payment Frequency', '[field] Rate (₹ per ₹100 / month)', 'Avg. Monthly Payment'],
        expect: [
            { label: 'Total Payable', value: a },
            { label: 'Principal', value: p },
            { label: 'Compound Interest', value: a - p, at: 2 },
        ],
        expectText: [{ label: 'Compounding', text: FREQ[n] }],
    };
};

export default [
    flat('typical: ₹1 lakh at ₹2 per ₹100 a month for 12 months', 100000, 2, 12),        // ₹2,000 a month, ₹1,24,000
    flat('very small: ₹100 at ₹0.1 for 1 month', 100, 0.1, 1),
    flat('very large: ₹100 crore at ₹5 for 600 months', 1000000000, 5, 600),
    flat('boundary: ₹3 per ₹100 for 36 months', 250000, 3, 36),
    simple('typical: ₹1 lakh at 12% for 12 months', 100000, 12, 12),                   // ₹12,000
    simple('typical: ₹50,000 at 7.5% for 30 months', 50000, 7.5, 30),                   // ₹9,375
    simple('very small: ₹100 at 0.1% for 1 month', 100, 0.1, 1),
    simple('very large: ₹100 crore at 100% for 600 months', 1000000000, 100, 600),
    compound('typical: ₹1 lakh at 12% for 12 months, monthly', 100000, 12, 12, 12),   // ₹1,12,683
    compound('typical: ₹1 lakh at 12% for 12 months, quarterly', 100000, 12, 12, 4),
    compound('boundary: yearly compounding for 12 months equals simple interest', 100000, 12, 12, 1),
    compound('half-yearly: ₹2 lakh at 9% for 60 months', 200000, 9, 60, 2),
    {
        tool: TOOL, route: ROUTE, mode: 'Interest-free', name: 'interest-free: ₹60,000 over 12 months is ₹5,000 a month',
        steps: [{ tap: 'Flat Interest' }, { set: ['Loan / Principal Amount', 60000] }, { set: ['Tenure (Months)', 12] }, { tap: 'Interest-free borrowing' }],
        see: ['Monthly repayment'],
        expect: [{ label: 'Monthly repayment', value: 5000 }, { label: 'Total Payable', value: 60000 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Simple Interest', name: 'blank principal falls back to the ₹100 minimum, no NaN',
        steps: [{ tap: 'Simple Interest' }, { set: ['Loan / Principal Amount', ''] }, { set: ['Annual Interest Rate', 12] }, { set: ['Tenure (Months)', 12] }],
        expect: [{ label: 'Total Amount', value: 112 }],
    },
    // ── Already paying this loan? (the app's clock in these profiles is 16 Nov 2026) ──
    // Nothing is assumed to be paid back yet: owed today = borrowed + interest so far, by the mode's formula.
    {
        // The principal is a loan here ("Loan / Principal Amount", saved to My Loans): the tracker must not
        // call the interest owed a "Gain" or the loan an "investment". 16 Nov 2025 → 16 Nov 2026 is 12 months:
        // simple interest 1,00,000 × 12% × 1 = 12,000, owed 1,12,000.
        tool: TOOL, route: ROUTE, mode: 'Simple Interest', name: 'tracker on a loan: interest owed is not shown as a gain',
        steps: [{ tap: 'Simple Interest' }, { set: ['Loan / Principal Amount', 100000] }, { set: ['Annual Interest Rate', 12] }, { set: ['Tenure (Months)', 24] }, { date: ['Loan start date', '2025-11-16'] }],
        see: ['Already paying this loan?'],
        notSee: ['Gain', 'Your Investment Journey', 'Investment Date'],
        expect: [
            { label: 'Borrowed', value: 100000 },
            { label: 'Interest so far', value: 100000 * 0.12 * 1 },
            { label: 'Amount owed today', value: 112000 },
        ],
        expectText: [{ label: 'Repay by', text: '16 Nov 2027' }],
    },
    {
        // Compound mode: one year into a 2-year loan at 12% compounded monthly, the amount owed is P × 1.01^12 (₹1,12,683).
        // (Before the fix the tracker grew it by simple interest: ₹1,12,000.)
        tool: TOOL, route: ROUTE, mode: 'Compound Interest', name: 'tracker in compound mode grows by compound interest',
        steps: [{ tap: 'Compound Interest' }, { set: ['Loan / Principal Amount', 100000] }, { set: ['Annual Interest Rate', 12] }, { set: ['Tenure (Months)', 24] }, { tap: 'Monthly' }, { date: ['Loan start date', '2025-11-16'] }],
        expect: [{ label: 'Amount owed today', value: 100000 * Math.pow(1.01, 12) }, { label: 'Interest so far', value: 100000 * Math.pow(1.01, 12) - 100000 }],
    },
    {
        // Flat: ₹2 per ₹100 a month, borrowed 1 Oct 2026: 1 month + 15 of November's 30 days = 1.5 months → ₹2,000 × 1.5.
        tool: TOOL, route: ROUTE, mode: 'Flat Interest', name: 'tracker in flat mode: ₹2 per ₹100 a month for 1.5 months',
        steps: [{ tap: 'Flat Interest' }, { set: ['Loan / Principal Amount', 100000] }, { set: ['Rate (₹ per ₹100 / month)', 2] }, { set: ['Tenure (Months)', 12] }, { date: ['Loan start date', '2026-10-01'] }],
        expect: [{ label: 'Interest so far', value: 100000 / 100 * 2 * 1.5 }, { label: 'Amount owed today', value: 103000 }],
    },
    {
        // Borrowed 1 Jan 2024 for 12 months: the term ended on 1 Jan 2025, so the card says so and shows no figures.
        tool: TOOL, route: ROUTE, mode: 'Simple Interest', name: 'tracker: a loan whose term has ended shows a message, not figures',
        steps: [{ tap: 'Simple Interest' }, { set: ['Tenure (Months)', 12] }, { date: ['Loan start date', '2024-01-01'] }],
        see: ['the loan ended on 1 Jan 2025'],
        notSee: ['Amount owed today'],
    },
    {
        // Due dates keep the day of the start date; a month without that day uses its last day (W2-30).
        // Start 29 Dec 2025, monthly: 29 Jan, 28 Feb (2026 has no 29 Feb), 29 Mar. The old schedule went 1 Mar, 1 Apr …
        tool: TOOL, route: ROUTE, mode: 'Flat Interest', name: 'schedule: a short month uses its last day and the next month goes back to the 29th',
        steps: [{ tap: 'Flat Interest' }, { set: ['Tenure (Months)', 12] }, { date: ['Loan start date', '2025-12-29'] }],
        see: ['29 Jan 2026', '28 Feb 2026', '29 Mar 2026', '29 Apr 2026'],
        notSee: ['01 Mar 2026', '01 Apr 2026'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Info', name: 'the info sheet describes all three ways of charging interest',
        steps: [{ tap: 'About This Calculator' }],
        see: ['Works out the interest on money you borrow or lend: flat rate'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Info', lang: 'te', name: 'the info sheet in Telugu is the Interest calculator text, not the generic one',
        steps: [{ tap: 'ఈ కాలిక్యులేటర్ గురించి' }],
        see: ['మీరు తీసుకున్న లేదా ఇచ్చిన డబ్బుపై వడ్డీని లెక్కిస్తుంది'],
    },
    // ── Reopening a history entry: its own mode and every input, also after a refresh ──
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-si-flat`, mode: 'Flat Interest', name: 'a history entry in flat mode reopens with its inputs, also after a refresh',
        seed: { history: [{ id: 'qa-si-flat', calculatorId: TOOL, calculatorType: 'Interest Calculator', inputValues: { mode: 'flat', principal: 250000, flatRate: 3, tenure: 36, interestFree: false, payFreq: 1 }, resultValues: { primary: 520000 }, timestamp: 1 }] },
        fields: { 'Loan / Principal Amount': 250000, 'Rate (₹ per ₹100 / month)': 3, 'Tenure (Months)': 36 },
        expect: [{ label: 'Monthly Interest Payable', value: 250000 / 100 * 3 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-si-simple`, mode: 'Simple Interest', name: 'a saved simple-interest entry reopens in Simple Interest',
        seed: { saved: [{ id: 'qa-si-simple', calculatorId: TOOL, calculatorType: 'Interest Calculator', inputValues: { mode: 'simple', principal: 50000, annualRate: 7.5, tenure: 30, interestFree: false, payFreq: 3 }, resultValues: { primary: 59375 }, timestamp: 1 }] },
        fields: { 'Loan / Principal Amount': 50000, 'Annual Interest Rate': 7.5, 'Tenure (Months)': 30 },
        // quarterly payments over 30 months: 10 periods (monthly would be 30)
        expect: [{ label: 'Total Amount', value: 50000 + 50000 * 0.075 * 2.5 }, { label: 'Interest Schedule', value: 10 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-si-compound`, mode: 'Compound Interest', name: 'a history entry in compound mode reopens with its compounding',
        seed: { history: [{ id: 'qa-si-compound', calculatorId: TOOL, calculatorType: 'Interest Calculator', inputValues: { mode: 'compound', principal: 100000, annualRate: 12, tenure: 12, interestFree: false, compoundFreq: 4 }, resultValues: { primary: 112551 }, timestamp: 1 }] },
        fields: { 'Loan / Principal Amount': 100000, 'Annual Interest Rate': 12, 'Tenure (Months)': 12 },
        expect: [{ label: 'Total Payable', value: 100000 * Math.pow(1.03, 4) }],
        expectText: [{ label: 'Compounding', text: 'Quarterly' }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-si-old`, mode: 'Simple Interest', name: 'a history entry from an older build ({ principal, mode, tenure }) still opens',
        seed: { history: [{ id: 'qa-si-old', calculatorType: 'Interest Calculator', inputValues: { principal: 80000, mode: 'simple', tenure: 24 }, resultValues: { primary: 99200 }, timestamp: 1 }] },
        fields: { 'Loan / Principal Amount': 80000, 'Tenure (Months)': 24 },
        expect: [{ label: 'Total Amount', value: 80000 + 80000 * 0.12 * 2 }],
    },
];
