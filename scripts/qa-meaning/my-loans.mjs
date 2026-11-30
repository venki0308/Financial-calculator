// My Loans (/my-loans → src/pages/MyLoans.tsx) and a loan's details (/my-loans/:id → src/pages/LoanDetail.tsx),
// reached the way a person does: the "Already paying this loan?" card on the EMI calculator, "Save to My
// Loans", then "View Details". Every page load in the harness starts with empty storage, so each case
// saves its own loan inside the same visit.
// Figures worked out independently: EMI rounded to the nearest rupee, the last EMI clears the balance; interest on the balance each month; EMI dates on the
// due day from the month after the start; interest since the last EMI = balance x annual rate / 365 x days.

const TOOL = 'my-loans';
const ROUTE = '/calculator/home-loan';

const exactEmi = (P, a, n) => { const r = a / 1200; const f = (1 + r) ** n; return P * r * f / (f - 1); };
function schedule(P, a, n) {
    const r = a / 1200, E = Math.round(exactEmi(P, a, n));
    let bal = P, cum = 0;
    const rows = [];
    for (let m = 1; m <= n; m++) {
        if (bal <= 0) { rows.push({ bal: 0, cum, int: 0 }); continue; }
        const int = bal * r, clears = m === n || E - int >= bal, prin = clears ? bal : E - int;
        bal = clears ? 0 : bal - prin; cum += int;
        rows.push({ bal, cum, int });
    }
    return { emi: E, rows, totalInterest: cum };
}
function payoff(P, a, E) { const r = a / 1200; let bal = P, k = 0, int = 0; while (bal > 0.5 && k < 1000) { const i = bal * r; int += i; bal = bal + i - E; k++; } return { months: k, interest: int }; }

const P = 3000000, A = 8.75, N = 240;
const S = schedule(P, A, N);
const START = '2023-11-16';
const PAID = 36;                      // EMIs on the 5th, Dec 2023 .. Nov 2026
const out = S.rows[PAID - 1].bal;
const daysSince = 11;                 // 5 Nov 2026 → 16 Nov 2026
const accrued = out * A / 100 / 365 * daysSince;
const remainingInterest = S.totalInterest - S.rows[PAID - 1].cum;
const after5L = payoff(out - 500000, A, S.emi);

const SAVE = [{ date: ['Loan start date', START] }, { tap: 'Save to My Loans' }];
const DETAILS = [...SAVE, { tap: 'View Details' }];

// A flat-rate loan: ₹5,00,000 at 12% flat for 3 years, started 16 Nov 2025 → 12 EMIs paid by today.
const FP = 500000, FA = 12, FN = 36;
const flatBalanceAfter = (k) => FP - FP * k / FN;

export default [
    {
        tool: TOOL, route: ROUTE, mode: 'My Loans list', name: 'saved home loan: outstanding, EMIs paid, next EMI, portfolio',
        steps: SAVE,
        // the loan card is one button, so its figures are read from that button's text (shown in capitals)
        see: ['Portfolio Summary', 'Started on 16 Nov 2023', `Outstanding ₹${Math.round(out).toLocaleString('en-IN')}`, `EMIs Paid ${PAID}/${N}`, 'Next EMI 5 Dec 2026'],
        expect: [
            { label: 'Portfolio Summary', value: out, tol: 1 },
            { label: 'Monthly EMI Burden', value: S.emi },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Loan details', name: 'close today = balance + interest since the last EMI; EMI status',
        steps: DETAILS,
        expect: [
            { label: 'Close This Loan Today', value: out + accrued, tol: 1 },
            { label: 'Principal Outstanding', value: out, tol: 1 },
            { label: 'EMIs Paid', value: PAID },
            { label: 'EMIs Left', value: N - PAID },
            { label: 'Repaid', value: P - out, tol: 1 },
            { label: 'Still Owe', value: out, tol: 1 },
            { label: 'Interest → Bank', value: out * A / 1200, tol: 1 },
        ],
        expectText: [{ label: 'Next EMI Due', text: '5 Dec 2026' }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Loan details', name: 'maturity date is the date of the last EMI',
        steps: DETAILS,
        expectText: [{ label: 'Maturity Date', text: '5 Nov 2043' }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'What if I prepay?', name: 'prepay ₹5,00,000 today: interest saved and tenure cut',
        steps: [...DETAILS, { set: ['Prepayment Amount', 500000] }],
        expect: [{ label: 'Interest Saved', value: remainingInterest - after5L.interest, tol: 2 }],
        expectText: [{ label: 'Tenure Cut', text: `${Math.floor((N - PAID - after5L.months) / 12)}` }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'What if I prepay?', name: 'prepay the whole balance: all the remaining interest is saved',
        steps: [...DETAILS, { set: ['Prepayment Amount', 99999999] }],
        expect: [{ label: 'Interest Saved', value: remainingInterest, tol: 2 }],
    },
    {
        tool: TOOL, route: '/calculator/personal-loan', mode: 'Loan details (flat rate)', name: 'flat loan: the payment history balance falls by the same principal each month',
        steps: [{ tap: 'Flat Rate' }, { set: ['Loan Amount', FP] }, { set: ['Interest Rate (p.a.)', FA] }, { set: ['Loan Tenure', 3] },
            { date: ['Loan start date', '2025-11-16'] }, { tap: 'Save to My Loans' }, { tap: 'View Details' }, { tap: 'Payment History' }],
        expect: [{ label: 'Still Owe', value: flatBalanceAfter(12), tol: 1 }],
        // the "Next" row is EMI 13: its closing balance must be the flat balance after 13 EMIs
        expectText: [{ label: 'Next', within: 6, text: `₹${Math.round(flatBalanceAfter(13)).toLocaleString('en-IN')}` }],
    },
    {
        // G2-35: a saved loan is the same loan only with the same start date, amount, rate, tenure and EMI.
        tool: TOOL, route: ROUTE, mode: 'Already paying this loan?', name: 'after saving, a changed rate is a new loan: "Save to My Loans" again, not "Open in My Loans"',
        steps: [...SAVE, { tap: 'Back' }, { set: ['Interest Rate (p.a.)', 9.5] }],
        see: ['[button] Save to My Loans'],
        notSee: ['Open in My Loans'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Already paying this loan?', name: 'back from My Loans with the same figures: "Open in My Loans"',
        steps: [...SAVE, { tap: 'Back' }],
        see: ['Open in My Loans'],
    },
];
