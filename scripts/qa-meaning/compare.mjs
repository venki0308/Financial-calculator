// Compare Scenarios (/compare): two loans (EMI), two SIPs or two fixed deposits side by side.
// EMI: standard reducing-balance EMI; SIP: paid at the start of each month; FD: interest added every
// quarter. Worked out here independently.
const ROUTE = '/compare';
const TOOL = 'compare';

const emiOf = (p, ratePct, years) => { const r = ratePct / 1200, n = years * 12; return p * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1); };
const sipFV = (m, ratePct, years) => { let b = 0; const r = ratePct / 1200; for (let k = 0; k < years * 12; k++) b = (b + m) * (1 + r); return b; };
const fdOf = (p, ratePct, years) => p * Math.pow(1 + ratePct / 400, years * 4);

/** The EMI rounded to the nearest rupee (owner, 30 Nov 2026); every instalment is that EMI except the last, which
 *  clears the balance; total payment = what is actually paid. */
const loanOf = (p, ratePct, years) => {
    const r = ratePct / 1200, n = years * 12, emi = Math.round(emiOf(p, ratePct, years));
    let bal = p, total = 0;
    for (let m = 1; m <= n && bal > 1e-9; m++) { const i = bal * r; const pay = m === n || emi - i >= bal ? bal + i : emi; total += Math.round(pay); bal = bal + i - pay; }
    return { emi, total };
};
const emiCase = (name, A, B, extra = {}) => {
    const LA = loanOf(...A), LB = loanOf(...B);
    const eA = LA.emi, eB = LB.emi;
    const tA = LA.total, tB = LB.total;
    return {
        tool: TOOL, route: ROUTE, mode: 'EMI / Loan', name,
        steps: [{ tap: 'EMI / Loan' },
            { set: ['Loan Amount', A[0]] }, { set: ['Interest Rate (%)', A[1]] }, { set: ['Tenure (Years)', A[2]] },
            { set: ['Loan Amount', B[0], ], nth: 2 }, { set: ['Interest Rate (%)', B[1]], nth: 2 }, { set: ['Tenure (Years)', B[2]], nth: 2 }],
        see: ['[field] Loan Amount', 'Monthly EMI'],
        notSee: ['[field] Monthly SIP'],
        expect: [
            { label: 'Monthly EMI', value: eA, tol: 1 },
            { label: 'Total Interest', value: tA - A[0], tol: 2 },
            { label: 'Total Payment', value: tA, tol: 2 },
            { label: 'Monthly EMI', at: 2, value: eB, tol: 1 },
            { label: 'Total Interest', at: 2, value: tB - B[0], tol: 2 },
            { label: 'Total Payment', at: 2, value: tB, tol: 2 },
            { label: 'Monthly EMI Difference', value: Math.abs(Math.round(eA) - Math.round(eB)), tol: 1 },
            { label: 'Total Interest Savings', value: Math.abs((tA - A[0]) - (tB - B[0])), tol: 2 },
        ],
        ...extra,
    };
};
const sipCase = (name, A, B, extra = {}) => {
    const fA = sipFV(...A), fB = sipFV(...B), iA = A[0] * A[2] * 12, iB = B[0] * B[2] * 12;
    return {
        tool: TOOL, route: ROUTE, mode: 'SIP', name,
        steps: [{ tap: 'SIP' },
            { set: ['Monthly SIP', A[0]] }, { set: ['Return Rate (%)', A[1]] }, { set: ['Years', A[2]] },
            { set: ['Monthly SIP', B[0]], nth: 2 }, { set: ['Return Rate (%)', B[1]], nth: 2 }, { set: ['Years', B[2]], nth: 2 }],
        see: ['[field] Monthly SIP', 'Future Value'],
        notSee: ['[field] Loan Amount'],
        expect: [
            { label: 'Future Value', value: fA, tol: 1 }, { label: 'Invested', value: iA, tol: 1 }, { label: 'Returns', value: fA - iA, tol: 1 },
            { label: 'Future Value', at: 2, value: fB, tol: 1 }, { label: 'Invested', at: 2, value: iB, tol: 1 }, { label: 'Returns', at: 2, value: fB - iB, tol: 1 },
        ],
        ...extra,
    };
};
const fdCase = (name, A, B, extra = {}) => {
    const mA = fdOf(...A), mB = fdOf(...B);
    return {
        tool: TOOL, route: ROUTE, mode: 'Fixed Deposit', name,
        steps: [{ tap: 'Fixed Deposit' },
            { set: ['Principal', A[0]] }, { set: ['Interest Rate (%)', A[1]] }, { set: ['Tenure (Years)', A[2]] },
            { set: ['Principal', B[0]], nth: 2 }, { set: ['Interest Rate (%)', B[1]], nth: 2 }, { set: ['Tenure (Years)', B[2]], nth: 2 }],
        see: ['[field] Principal', 'Maturity'],
        notSee: ['[field] Monthly SIP', '[field] Loan Amount'],
        expect: [
            { label: 'Maturity', value: mA, tol: 1 }, { label: 'Interest', value: mA - A[0], tol: 1 },
            { label: 'Maturity', at: 2, value: mB, tol: 1 }, { label: 'Interest', at: 2, value: mB - B[0], tol: 1 },
        ],
        ...extra,
    };
};

export default [
    emiCase('typical: ₹20 lakh, 8.75% vs 9.5%, 20 years', [2000000, 8.75, 20], [2000000, 9.5, 20]),
    emiCase('very small: ₹10,000 at 1%, 1 year vs 2 years', [10000, 1, 1], [10000, 1, 2]),
    emiCase('very large: ₹10 crore at 30% for 30 years vs ₹5 crore at 15%', [100000000, 30, 30], [50000000, 15, 30]),
    emiCase('boundary: 1 year each', [500000, 10, 1], [500000, 11, 1]),
    // The rate gap 9.5 - 8.75 is 0.75 points; the tip must not say 0.8.
    // G3-46: 9.5 − 8.75 = 0.75 points; before toFixed(1) said 0.8.
    emiCase('the rate difference is quoted as 0.75%, not rounded to 0.8%', [2000000, 8.75, 20], [2000000, 9.5, 20],
        { see: ['A 0.75% rate difference', 'Lower total interest'], notSee: ['A 0.8% rate difference'] }),

    // G3-45: the marked card says what it is ahead in, not "Better" (B only puts in ₹2,40,000 more).
    sipCase('typical: ₹5,000 vs ₹7,000 a month at 12% for 10 years', [5000, 12, 10], [7000, 12, 10],
        { see: ['[field] Monthly SIP', 'Future Value', 'Higher end value'], notSee: ['[field] Loan Amount', 'Better'] }),
    sipCase('very small: ₹500 at 1% for 1 year each', [500, 1, 1], [500, 2, 1]),
    sipCase('very large: ₹10 lakh a month at 30% for 40 years vs 20 years', [1000000, 30, 40], [1000000, 30, 20]),
    sipCase('same money, higher return: 12% vs 10%', [10000, 12, 15], [10000, 10, 15]),

    fdCase('typical: ₹5 lakh, 7% for 5 years vs 7.5% for 7 years', [500000, 7, 5], [500000, 7.5, 7],
        { see: ['[field] Principal', 'Maturity', 'Higher maturity'], notSee: ['[field] Monthly SIP', '[field] Loan Amount', 'Better'] }),
    // Reopening a history entry: the comparison type and both scenarios come back, also after a refresh.
    (() => {
        const A = [7000, 11, 12], B = [9000, 10, 12];
        return {
            ...sipCase('a history entry reopens in SIP with both scenarios', A, B),
            route: `${ROUTE}?saved=qa-compare-1`, steps: [],
            seed: { history: [{ id: 'qa-compare-1', calculatorId: 'compare', calculatorType: 'Compare Scenarios', inputValues: { mode: 'sip', a: { monthly: 7000, rate: 11, years: 12 }, b: { monthly: 9000, rate: 10, years: 12 } }, resultValues: { primary: 1 }, timestamp: 1 }] },
            fields: { 'Monthly SIP': 7000, 'Return Rate (%)': 11, 'Years': 12 },
            reload: true,
        };
    })(),
    fdCase('very small: ₹1,000 at 1% for 1 year each', [1000, 1, 1], [1000, 1.5, 1]),
    fdCase('very large: ₹10 crore at 15% for 10 years vs 5 years', [100000000, 15, 10], [100000000, 15, 5]),
    fdCase('boundary: the highest rate allowed, 15%, 1 year', [100000, 15, 1], [100000, 14, 1]),
];
