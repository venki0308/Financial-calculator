// Advanced Mortgage calculator (/calculator/mortgage-calculator → src/pages/AdvancedMortgageCalculator.tsx).
// What each section promises and its figures, worked out here independently:
//   EMI rounded to the nearest rupee (owner, 30 Nov 2026); interest on the balance each month; the clearing month pays what is left;
//   total interest = the sum of the monthly interest; total payment = loan + total interest (+ pre-EMI interest).
//   Tax (old regime, self-occupied house bought or built): Sec 80C up to ₹1.5L of principal a year, Sec 24(b)
//   up to ₹2L of interest a year; a repair / renovation loan gets no 80C and at most ₹30,000 a year under 24(b);
//   a plot alone gets nothing until a house is built on it.
//   RBI loan-to-value limit by the size of the loan: up to ₹30L 90%, up to ₹75L 80%, above 75%.
// The prepayment engine opens with its switch, named "Smart Prepayment Engine".

const TOOL = 'mortgage';
const ROUTE = '/calculator/mortgage-calculator';

const exactEmi = (P, a, n) => { const r = a / 1200; const f = (1 + r) ** n; return P * r * f / (f - 1); };
function mortgage(P, a, n) {
    const r = a / 1200, E = Math.round(exactEmi(P, a, n));
    let bal = P, cumInt = 0;
    const rows = [];
    for (let m = 1; m <= n && bal > 0; m++) {
        const int = bal * r;
        const pay = m === n ? bal + int : Math.min(E, bal + int); // the last instalment clears the balance
        bal -= pay - int; cumInt += int;
        rows.push({ m, int, prin: pay - int, pay, bal: Math.max(0, bal), cumInt });
    }
    return { emi: E, rows, totalInterest: cumInt, totalPayment: P + cumInt };
}
/** Year-by-year deductions over the whole schedule, each year capped. */
function taxTotals(rows, cap80C, cap24) {
    let c80 = 0, c24 = 0, yp = 0, yi = 0;
    rows.forEach((row, i) => {
        yp += row.prin; yi += row.int;
        if ((i + 1) % 12 === 0 || i === rows.length - 1) { c80 += Math.min(yp, cap80C); c24 += Math.min(yi, cap24); yp = 0; yi = 0; }
    });
    return { c80, c24 };
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const inputs = (P, a, years) => [{ set: ['Loan Amount', P] }, { set: ['Interest Rate (p.a.)', a] }, { set: ['Tenure (Years)', years] }];

function resultCase(name, P, a, years) {
    const m = mortgage(P, a, years * 12);
    return {
        tool: TOOL, route: ROUTE, mode: 'Results', name,
        steps: inputs(P, a, years),
        expect: [
            { label: 'Base Monthly EMI', value: m.emi },
            { label: 'Total Interest', value: m.totalInterest, tol: 1 },
            { label: 'Total Payment', value: m.totalPayment, tol: 1 },
        ],
    };
}

const P0 = 8000000, A0 = 8, Y0 = 20, N0 = 240;
const M0 = mortgage(P0, A0, N0);
const tax0 = taxTotals(M0.rows, 150000, 200000);
const taxReno = taxTotals(M0.rows, 0, 30000);
const fc60 = M0.rows[59];
const fc230 = M0.rows[229];
const wi = mortgage(P0, 7, N0);

const START = '2023-11-16';
const at36 = M0.rows[35];

/** Reduce EMI: a lump sum paid with the EMI of month `k`, then the EMI worked out again for the months left. */
function emiAfterLump(P, a, n, k, lump) {
    const r = a / 1200, E = Math.round(exactEmi(P, a, n));
    let bal = P;
    for (let m = 1; m <= k; m++) bal = bal + bal * r - E - (m === k ? lump : 0);
    return Math.round(exactEmi(bal, a, n - k));
}
const newEmi = emiAfterLump(P0, A0, N0, 12, 100000);

// Close after 239 of 240 EMIs with a 2% charge: the charge is more than the interest skipped.
const fc239 = M0.rows[238];
const net239 = (M0.totalInterest - fc239.cumInt) - fc239.bal * 0.02;
const saving239 = (P0 + M0.totalInterest) - 239 * M0.emi - fc239.bal * 1.02;

const SAVED = {
    loanAmount: 5000000, propertyValue: 0, interestRate: 9, tenureYears: 15, monthlyIncome: 120000, loanRateType: 'floating',
    loanPurpose: 'renovation', processingFee: 10000, insurancePremium: 0, preEmiInterest: 25000, enablePrepayment: false,
    prepaymentMode: 'reduce_tenure', monthlyExtraEMI: 0, lumpSums: [{ month: 12, amount: 100000 }], loanStartDate: '', emiDueDay: 5,
};
const M15 = mortgage(5000000, 9, 180);

export default [
    // ════ Numbers: 5 cases ════
    resultCase('typical: ₹80,00,000 at 8% for 20 years', P0, A0, Y0),
    resultCase('very small: ₹1,00,000 at the lowest rate (4%) for 1 year', 100000, 4, 1),
    resultCase('very large: ₹50 crore at the highest rate (20%) for 30 years', 500000000, 20, 30),
    resultCase('boundary: shortest tenure, 1 year, ₹25,00,000 at 9%', 2500000, 9, 1),
    {
        tool: TOOL, route: ROUTE, mode: 'Results', name: 'blank loan amount falls back to ₹1,00,000, no NaN',
        steps: [{ set: ['Loan Amount', ''] }],
        expect: [{ label: 'Base Monthly EMI', value: mortgage(100000, A0, N0).emi }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Results', name: 'rate typed above 20% is held at 20%',
        steps: [{ set: ['Interest Rate (p.a.)', 25] }],
        see: ['[field] Interest Rate (p.a.) = 20'],
        expect: [{ label: 'Base Monthly EMI', value: mortgage(P0, 20, N0).emi }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Results', name: 'boundary: the lowest rate allowed, 1%',
        steps: [{ set: ['Interest Rate (p.a.)', 1] }],
        see: ['[field] Interest Rate (p.a.) = 1'],
        expect: [{ label: 'Base Monthly EMI', value: mortgage(P0, 1, N0).emi }],
    },

    // ════ Pre-EMI interest is a rupee amount, added to interest and payment ════
    {
        tool: TOOL, route: ROUTE, mode: 'True cost', name: 'pre-EMI interest ₹50,000 and fees: totals add up',
        steps: [{ set: ['Pre-EMI Interest', 50000] }, { set: ['Processing Fee', 10000] }, { set: ['Loan Insurance Premium', 20000] }],
        // the interest line is the interest only, not "all EMIs plus interest"
        see: ['+ Interest on the loan'],
        notSee: ['Total EMI + Interest'],
        expect: [
            { label: 'Total Interest', value: M0.totalInterest + 50000, tol: 1 },
            { label: 'Total Payment', value: M0.totalPayment + 50000, tol: 1 },
            { label: '+ Interest on the loan', value: M0.totalInterest, tol: 1 },
            { label: 'Total Amount You Pay', value: M0.totalPayment + 50000 + 30000, tol: 1 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'True cost', name: 'the pre-EMI field is labelled as an amount, not months',
        see: ['[field] Pre-EMI Interest (₹)', 'Total interest you paid before your EMIs began'],
        notSee: ['Pre-EMI Interest (Months)'],
    },

    // ════ LTV check ════
    {
        tool: TOOL, route: ROUTE, mode: 'LTV check', name: 'property ₹1 crore, loan ₹80 lakh: LTV 80%, above the 75% limit',
        steps: [{ tap: 'Optional: check LTV against property value' }, { set: ['Property Value', 10000000] }],
        expect: [{ label: 'Down Payment', value: 2000000 }, { label: 'LTV (Loan-to-Value)', value: 80, tol: 0.05 }],
        // the limit and what it means for the down payment: 25% of ₹1 crore
        see: ['RBI limit for a loan of this size: 75%', 'So the down payment needs to be at least ₹25,00,000'],
    },
    // Source: RBI Master Circular, Housing Finance, RBI/2025-26/16 DOR.CRE.REC.No.12/08.12.001/2025-26, 1 April 2025,
    // para 3(a) "Quantum of Loan": individual housing loans up to ₹30 lakh LTV up to 90%, above ₹30 lakh and up to
    // ₹75 lakh up to 80%, above ₹75 lakh up to 75%. The tier goes by the LOAN amount.
    // https://www.rbi.org.in/Scripts/BS_ViewMasCirculardetails.aspx?id=12824
    // Worked example: loan ₹72,00,000 on a ₹92,00,000 flat → LTV 72/92 = 78.3%; the loan is in the ₹30L to ₹75L
    // tier, so the limit is 80% and the loan is allowed (the old screen used the property value, ₹92L > ₹75L, and
    // wrongly said 75%, "over the limit").
    {
        tool: TOOL, route: ROUTE, mode: 'LTV check', name: 'loan ₹72 lakh on a ₹92 lakh flat: 78.3%, within the 80% limit for this loan size',
        steps: [{ set: ['Loan Amount', 7200000] }, { tap: 'Optional: check LTV against property value' }, { set: ['Property Value', 9200000] }],
        expect: [{ label: 'LTV (Loan-to-Value)', value: 7200000 / 9200000 * 100, tol: 0.05 }, { label: 'Down Payment', value: 2000000 }],
        notSee: ['RBI limit for a loan of this size'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'LTV check', name: 'loan ₹50 lakh on a ₹60 lakh flat: 83.3%, above the 80% limit for this loan size',
        steps: [{ set: ['Loan Amount', 5000000] }, { tap: 'Optional: check LTV against property value' }, { set: ['Property Value', 6000000] }],
        expect: [{ label: 'LTV (Loan-to-Value)', value: 5000000 / 6000000 * 100, tol: 0.05 }],
        see: ['RBI limit for a loan of this size: 80%', 'So the down payment needs to be at least ₹12,00,000'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'LTV check', name: 'loan ₹25 lakh on a ₹30 lakh flat: 83.3%, within the 90% limit',
        steps: [{ set: ['Loan Amount', 2500000] }, { tap: 'Optional: check LTV against property value' }, { set: ['Property Value', 3000000] }],
        expect: [{ label: 'Down Payment', value: 500000 }],
        notSee: ['RBI limit for a loan of this size'],
    },

    // ════ Tax benefits by loan purpose ════
    // Sources:
    // - Sec 24(b), self-occupied house (old regime): official e-filing help, "Salaried Individuals for AY 2026-27",
    //   https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1?Id=292 — rows "Self-Occupied |
    //   On or after 1/04/1999 | Construction or purchase of house property | ₹ 2,00,000" and "... | For Repairs of
    //   house property | ₹ 30,000" (Income-tax Act 1961, s.24(b) second proviso).
    // - Sec 80C(2)(xviii): repayment of a loan "for the purposes of purchase or construction of a residential house
    //   property"; the clause excludes "the cost of any addition or alteration to, or renovation or repair of, the
    //   house property which is carried out after the issue of the completion certificate".
    //   https://www.incometaxindia.gov.in/w/section-80c-60 (the Act text; that site refuses automated fetches,
    //   the clause was read from its indexed text). A plot alone is not a residential house: no 80C, and no 24(b)
    //   until a house is built (pre-construction interest then in 5 equal parts, as the plot box says).
    // Worked examples, ₹80,00,000 at 8% for 20 years (EMI ₹66,916):
    //   home: 80C = min(principal of the year, ₹1.5L) summed = ₹30,00,000; 24(b) = min(interest of the year, ₹2L)
    //   summed = ₹36,70,833.
    //   renovation: 80C ₹0; 24(b) = 20 years × ₹30,000 (every year's interest is above ₹30,000) = ₹6,00,000
    //   (the old screen showed ₹30L and ₹36.7L).
    {
        tool: TOOL, route: ROUTE, mode: 'Home Purchase / Construction', name: 'tax: 80C and 24(b) year by year, capped, old regime only',
        see: ['under the old tax regime', 'The new regime does not allow them', 'Total over the loan'],
        notSee: ['Tax Benefits (Year-wise)', 'Total Potential Claim'],
        expect: [
            { label: 'Sec 80C (Principal Repayment)', value: tax0.c80 },
            { label: 'Sec 24(b) Interest Deduction', value: tax0.c24 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Home Renovation', name: 'renovation loan: no 80C, 24(b) at most ₹30,000 a year',
        steps: [{ tap: 'Home Renovation' }],
        see: ['A loan to repair or renovate your home gets no 80C deduction'],
        expect: [
            { label: 'Sec 80C (Principal Repayment)', value: taxReno.c80 },
            { label: 'Sec 24(b) Interest Deduction', value: taxReno.c24 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Residential Plot / Land', name: 'plot loan: the special-rules warning shows, no deduction until a house is built',
        steps: [{ tap: 'Residential Plot / Land' }],
        see: ['Plot Loan — Special Tax Rules', 'Subject to construction completion'],
        expect: [
            { label: 'Sec 80C (Principal Repayment)', value: 0 },
            { label: 'Sec 24(b) Interest Deduction', value: 0 },
        ],
    },

    // ════ Prepayment engine ════
    // Reduce EMI, worked example: ₹80,00,000 at 8% for 20 years, EMI ₹66,916, ₹1,00,000 paid with the 12th EMI →
    // the balance after month 12 is re-spread over the 228 months left: new EMI (nearest rupee). Before the fix
    // the screen showed only "Base Monthly EMI ₹66,916".
    {
        tool: TOOL, route: ROUTE, mode: 'Smart Prepayment Engine: Reduce EMI', name: 'Reduce EMI says what lump sums and monthly extras do (owner decision G2-13)',
        steps: [{ tap: 'Smart Prepayment Engine' }, { tap: 'Reduce EMI' }],
        see: ['Lump sums lower the EMI. Monthly extra payments always shorten the loan.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Smart Prepayment Engine: Reduce Tenure', name: 'the Reduce EMI note is not shown under Reduce Tenure',
        steps: [{ tap: 'Smart Prepayment Engine' }],
        notSee: ['Monthly extra payments always shorten the loan'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Smart Prepayment Engine: Reduce EMI', name: '₹1,00,000 in month 12, Reduce EMI: the new EMI is shown',
        steps: [{ tap: 'Smart Prepayment Engine' }, { tap: 'Reduce EMI' }],
        expect: [
            { label: 'Base Monthly EMI', value: M0.emi },
            { label: 'New EMI after prepayment', value: newEmi, tol: 1 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Smart Prepayment Engine: Reduce Tenure', name: 'Reduce Tenure keeps the EMI: no new EMI line',
        steps: [{ tap: 'Smart Prepayment Engine' }],
        see: ['[button] Smart Prepayment Engine', 'Interest Saved'],
        notSee: ['New EMI after prepayment'],
        expect: [{ label: 'Base Monthly EMI', value: M0.emi }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Foreclosure + prepayments', name: 'with prepayments the amount paid is not called "60 × EMI"',
        steps: [{ tap: 'Smart Prepayment Engine' }, { tap: 'Foreclosure Simulator' }],
        see: ['Paid so far (60 months, with prepayments)'],
        notSee: ['× ₹'],
    },

    // ════ Foreclosure simulator ════
    {
        tool: TOOL, route: ROUTE, mode: 'Foreclosure: Floating', name: 'close after 60 EMIs, floating rate: no charge',
        steps: [{ tap: 'Foreclosure Simulator' }],
        see: ['NIL (RBI)'],
        expect: [
            { label: 'Outstanding Principal', value: fc60.bal, tol: 1 },
            { label: 'Interest You Skip', value: M0.totalInterest - fc60.cumInt, tol: 1 },
            { label: 'Net Benefit', value: M0.totalInterest - fc60.cumInt, tol: 1 },
            { label: 'Pay Bank Today to Close', value: fc60.bal, tol: 1 },
        ],
    },
    // G2-N2: no lender fee is pre-filled. Tapping Fixed leaves the charge at 0% with the neutral helper line; the
    // user types the charge from their own loan agreement. Worked example: ₹80,00,000 at 8%, 20 years, Fixed,
    // close after 60 EMIs: outstanding ₹70,01,988; charge before = 2% of it = ₹1,40,040; after = ₹0, so the amount
    // to close is the outstanding itself and the net benefit is all the interest skipped.
    {
        tool: TOOL, route: ROUTE, mode: 'Foreclosure: Fixed', name: 'Fixed pre-fills no charge: 0%, helper line, settlement = outstanding',
        steps: [{ tap: 'Foreclosure Simulator' }, { tap: 'Fixed', nth: 2 }],
        fields: { 'Foreclosure Charge': 0 },
        see: ['Enter the charge in your loan agreement'],
        expect: [
            { label: 'Outstanding Principal', value: fc60.bal, tol: 1 },
            { label: 'Foreclosure Charge', at: 3, value: 0 },
            { label: 'Net Benefit', value: M0.totalInterest - fc60.cumInt, tol: 1 },
            { label: 'Pay Bank Today to Close', value: fc60.bal, tol: 1 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Foreclosure: Fixed', name: 'a 2% charge typed in: charge and settlement follow it',
        steps: [{ tap: 'Foreclosure Simulator' }, { tap: 'Fixed', nth: 2 }, { set: ['Foreclosure Charge', 2] }],
        expect: [
            { label: 'Foreclosure Charge', at: 3, value: fc60.bal * 0.02, tol: 1 },
            { label: 'Pay Bank Today to Close', value: fc60.bal * 1.02, tol: 1 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Foreclosure: Fixed', name: 'fixed rate 2% charge, close after 230 EMIs: still a small gain',
        steps: [{ tap: 'Foreclosure Simulator' }, { tap: 'Fixed', nth: 2 }, { set: ['Foreclosure Charge', 2] }, { set: ['Months Already Paid', 230] }],
        notSee: ['Closing now costs more by'],
        expect: [
            { label: 'Outstanding Principal', value: fc230.bal, tol: 1 },
            { label: 'Net Benefit', value: (M0.totalInterest - fc230.cumInt) - fc230.bal * 0.02, tol: 2 },
            { label: 'Pay Bank Today to Close', value: fc230.bal * 1.02, tol: 1 },
        ],
    },
    // Worked example: ₹80,00,000 at 8%, 20 years, fixed rate with a 2% charge typed in, close after 239 EMIs:
    // outstanding ₹66,008, interest skipped ₹440, charge 2% = ₹1,320 → net −₹880. Before the fix: "Net Benefit
    // −₹880" in green; now "Closing now costs more by ₹880" in red.
    {
        tool: TOOL, route: ROUTE, mode: 'Foreclosure: Fixed', name: 'fixed rate 2% charge, close after 239 EMIs: the net is a loss, not a saving',
        steps: [{ tap: 'Foreclosure Simulator' }, { tap: 'Fixed', nth: 2 }, { set: ['Foreclosure Charge', 2] }, { set: ['Months Already Paid', 239] }],
        notSee: ['Net Benefit'],
        expect: [
            { label: 'Closing now costs more by', value: -net239, tol: 2 },
            { label: 'Closing now costs more by', at: 2, value: -saving239, tol: 3 },
        ],
    },

    // ════ What-if ════
    {
        tool: TOOL, route: ROUTE, mode: 'What-If', name: 'rate down from 8% to 7%: new EMI and the interest saved',
        steps: [{ tap: 'What-If Simulator' }, { set: ['New Interest Rate', 7] }],
        expectText: [{ label: 'EMI Change', text: `₹${wi.emi.toLocaleString('en-IN')}` }],
        expect: [{ label: 'You save', value: M0.totalInterest - wi.totalInterest, tol: 2 }],
    },

    // ════ Tracker card ════
    {
        tool: TOOL, route: ROUTE, mode: 'Already paying this loan?', name: 'started 16 Nov 2023: position after 36 EMIs',
        steps: [{ date: ['Loan start date', START] }],
        expectText: [{ label: 'EMIs paid', text: `36 of ${N0}` }, { label: 'Expected closing month', text: `${MON[10]} 2043` }],
        expect: [
            { label: 'Outstanding balance', value: at36.bal, tol: 1 },
            { label: 'Interest paid', value: at36.cumInt, tol: 1 },
        ],
    },

    // ════ Saved calculations reopen with every input (?saved=<id>), also after a refresh ════
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-mort-1`, mode: 'Saved', name: 'a saved item reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-mort-1', calculatorId: 'mortgage', calculatorType: 'Advanced Mortgage Calculator', inputValues: SAVED, resultValues: { primary: M15.emi }, timestamp: 1 }] },
        fields: { 'Loan Amount': 5000000, 'Interest Rate (p.a.)': 9, 'Tenure (Years)': 15, 'Net Monthly Income': 120000, 'Processing Fee': 10000, 'Pre-EMI Interest': 25000 },
        see: ['A loan to repair or renovate your home gets no 80C deduction', 'Saved!'],
        expect: [{ label: 'Base Monthly EMI', value: M15.emi }, { label: 'Total Interest', value: M15.totalInterest + 25000, tol: 1 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-mort-2`, mode: 'Saved', name: 'a saved item with prepayments reopens with the engine on and its lump sum',
        seed: { saved: [{ id: 'qa-mort-2', calculatorId: 'mortgage', calculatorType: 'Advanced Mortgage Calculator', inputValues: { ...SAVED, loanAmount: P0, interestRate: A0, tenureYears: Y0, loanPurpose: 'home', processingFee: 0, preEmiInterest: 0, enablePrepayment: true, prepaymentMode: 'reduce_emi' }, resultValues: { primary: M0.emi }, timestamp: 1 }] },
        fields: { 'Loan Amount': P0, 'Tenure (Years)': Y0, 'Month': 12, 'Amount': 100000 },
        expect: [{ label: 'New EMI after prepayment', value: newEmi, tol: 1 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-mort-old`, mode: 'Saved', name: 'a save from an older build (no id, property value) still opens with its inputs',
        seed: { saved: [{ id: 'qa-mort-old', calculatorType: 'Advanced Mortgage Calculator', inputValues: { propertyValue: 9000000, downPayment: 1000000, loanAmount: 8000000, interestRate: 8.5, tenureYears: 25, loanRateType: 'fixed', loanPurpose: 'home' }, resultValues: { originalEmi: 64419 }, timestamp: 1 }] },
        fields: { 'Loan Amount': 8000000, 'Interest Rate (p.a.)': 8.5, 'Tenure (Years)': 25, 'Property Value': 9000000 },
        expect: [{ label: 'Base Monthly EMI', value: mortgage(8000000, 8.5, 300).emi }, { label: 'Down Payment', value: 1000000 }],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-mort-hist`, mode: 'History', name: 'an older history entry (tenure in months) reopens in years',
        seed: { history: [{ id: 'qa-mort-hist', calculatorId: 'mortgage', calculatorType: 'Mortgage Calculator', inputValues: { loanAmount: 4000000, interestRate: 9.5, months: 180 }, resultValues: { primary: mortgage(4000000, 9.5, 180).emi }, timestamp: 1 }] },
        fields: { 'Loan Amount': 4000000, 'Interest Rate (p.a.)': 9.5, 'Tenure (Years)': 15 },
        expect: [{ label: 'Base Monthly EMI', value: mortgage(4000000, 9.5, 180).emi }],
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'the saved card names each figure as the screen does, no stored codes',
        seed: { saved: [{ id: 'qa-mort-3', calculatorId: 'mortgage', calculatorType: 'Advanced Mortgage Calculator', inputValues: SAVED, resultValues: { primary: M15.emi, totalInterest: Math.round(M15.totalInterest) + 25000, totalPayment: Math.round(M15.totalPayment) + 25000 }, labels: { primary: 'mortgage.baseMonthlyEMI', loanAmount: 'mortgage.loanAmount', interestRate: 'mortgage.interestRate', tenureYears: 'mortgage.tenureYears', totalInterest: 'mortgage.totalInterest', totalPayment: 'mortgage.totalPayment', monthlyIncome: 'mortgage.netMonthlyIncome', processingFee: 'mortgage.processingFee', preEmiInterest: 'mortgage.preEmiInterest' }, timestamp: 1 }] },
        steps: [{ tap: 'Mortgage Calculator' }],
        see: ['Base Monthly EMI', 'Interest Rate (p.a.)', '9%', 'Pre-EMI Interest (₹)'],
        notSee: ['reduce_tenure', 'floating', 'lumpSums'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Save Calculation', name: 'Save keeps a calculation only and shows it is saved',
        steps: [{ tap: 'Save Calculation' }],
        see: ['Saved!'],
        notSee: ['[button] Save Calculation'],
    },
];
