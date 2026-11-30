// EMI calculator: the five routes that open src/pages/EMICalculator.tsx (home, car, personal, education
// and the generic /calculator/loan-emi). What each route and each mode promises, and every figure worked
// out here independently with the standard reducing-balance (and flat-rate) formulas.
//
// Conventions checked (the usual Indian lender practice the screen says it follows):
//   - monthly rate = annual % / 12 / 100; tenure entered in years is years x 12 EMIs;
//   - the EMI is rounded to the nearest rupee (owner, 30 Nov 2026: ₹5,00,000 at 12% for 5 years = ₹11,122); every month pays interest on the balance, and the month that
//     clears the balance pays only what is left, so the schedule ends at zero;
//   - total payment = principal + total interest; outstanding after k EMIs = the balance after k rows.
// The app clock in the harness is 16 Nov 2026 (scripts/ui-audit/seed.mjs DEMO_NOW).

const TOOL = 'emi';
const TODAY = '2026-11-16';

// ── Independent loan arithmetic ──────────────────────────────────────────────────────────────────
const exactEmi = (P, a, n) => { const r = a / 1200; if (r === 0) return P / n; const f = (1 + r) ** n; return P * r * f / (f - 1); };
const bankEmi = (P, a, n) => (a === 0 ? Math.round(P / n) : Math.round(exactEmi(P, a, n)));

/** Month-by-month schedule for a fixed EMI E; the clearing month pays only what is left. */
function schedule(P, a, n, E) {
    const r = a / 1200;
    let bal = P, totPay = 0, totInt = 0;
    const rows = [];
    for (let m = 1; m <= n; m++) {
        if (bal <= 1e-9) { rows.push({ m, pay: 0, int: 0, prin: 0, bal: 0, cumInt: totInt }); continue; }
        const int = bal * r;
        const clears = m === n || E - int >= bal;
        const prin = clears ? bal : E - int;
        const pay = prin + int;
        bal = clears ? 0 : bal - prin;
        totPay += Math.round(pay);
        totInt += int;
        rows.push({ m, pay, int, prin, bal, cumInt: totInt });
    }
    return { rows, totalPayment: totPay, totalInterest: totPay - P };
}
const reducing = (P, a, n) => { const E = bankEmi(P, a, n); const s = schedule(P, a, n, E); return { emi: E, ...s }; };

/** Flat rate: interest on the full loan for the whole tenure, spread evenly. */
const flat = (P, a, n) => { const interest = P * a / 100 * (n / 12); return { emi: Math.round((P + interest) / n), totalInterest: interest, totalPayment: P + interest }; };

/** Reducing-balance rate (p.a.) that gives the same EMI per rupee as a flat rate (bisection). */
function flatToReducing(a, n) {
    const target = (1 + a / 100 * n / 12) / n;
    let lo = 0, hi = 0.1;
    for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; const f = (1 + mid) ** n; (mid * f / (f - 1) > target) ? (hi = mid) : (lo = mid); }
    return (lo + hi) / 2 * 1200;
}

/** Keep paying E (bigger than the EMI) until the balance is cleared: months taken and interest paid. */
function payoff(P, a, E, cap = 2000) {
    const r = a / 1200;
    let bal = P, k = 0, int = 0;
    while (bal > 0.5 && k < cap) { const i = bal * r; int += i; bal = bal + i - E; k++; }
    return { months: k, interest: int };
}

/** Number of EMI dates (first EMI the month after the start, on `dueDay`) on or before `today`. */
function emisPaidBy(startIso, dueDay, n, todayIso = TODAY) {
    const [y, mo] = startIso.split('-').map(Number);
    let paid = 0;
    for (let i = 0; i < n; i++) {
        const mm = mo + 1 + i; // 1-based month number counted from January of year y
        const yy = y + Math.floor((mm - 1) / 12), m = ((mm - 1) % 12) + 1;
        const last = new Date(Date.UTC(yy, m, 0)).getUTCDate();
        const d = `${yy}-${String(m).padStart(2, '0')}-${String(Math.min(dueDay, last)).padStart(2, '0')}`;
        if (d <= todayIso) paid = i + 1;
    }
    return paid;
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const lastEmiMonth = (startIso, n) => { const [y, mo] = startIso.split('-').map(Number); const mm = mo + n; return `${MON[(mm - 1) % 12]} ${y + Math.floor((mm - 1) / 12)}`; };

// ── Steps ────────────────────────────────────────────────────────────────────────────────────────
const inputs = (P, a, n, { months = false } = {}) => [
    { set: ['Loan Amount', P] },
    { set: ['Interest Rate (p.a.)', a] },
    ...(months ? [{ tap: 'Months' }, { set: ['Loan Tenure', n] }] : [{ set: ['Loan Tenure', n / 12] }]),
];
const ROUTES = {
    home: '/calculator/home-loan', car: '/calculator/car-loan', personal: '/calculator/personal-loan',
    education: '/calculator/education-loan', generic: '/calculator/loan-emi',
};

/** Reducing balance result card + share card, for one set of inputs. */
function reducingCase(name, route, P, a, n, opts = {}) {
    const r = reducing(P, a, n);
    return {
        tool: TOOL, route, mode: 'Reducing Balance', name,
        steps: [...(opts.pre || []), ...inputs(P, a, n, opts)],
        expect: [
            { label: 'Monthly EMI', value: r.emi },
            { label: 'Principal', value: P },
            { label: 'Interest', value: r.totalInterest, tol: 2 },
            { label: 'Total Payment', value: r.totalPayment, tol: 2 },
            // the share card repeats the same figures under their full names
            { label: 'Total Interest', value: r.totalInterest, tol: 2 },
        ],
        ...(opts.extra || {}),
    };
}

// The figures for the default home loan (₹30,00,000 at 8.75% for 20 years), used by several modes.
const HP = 3000000, HA = 8.75, HN = 240;
const H = reducing(HP, HA, HN);

// ── Part-payment what-if (₹2,00,000 after the 12th EMI, the screen's defaults) ─────────────────
function partPayment(P, a, n, E, amount, month) {
    const r = a / 1200;
    let bal = P, intPre = 0;
    for (let i = 1; i <= month; i++) { const int = bal * r; intPre += int; bal = bal + int - E; }
    const after = bal - amount;
    const t = payoff(after, a, E);
    const base = reducing(P, a, n).totalInterest;
    const rem = n - month;
    const newEmi = exactEmi(after, a, rem);
    return {
        outstandingAtMonth: bal,
        tenure: { monthsSaved: n - (month + t.months), interestSaved: base - (intPre + t.interest) },
        emi: { newEmi, emiDrop: E - newEmi, interestSaved: base - (intPre + (newEmi * rem - after)) },
    };
}
const PP = partPayment(HP, HA, HN, H.emi, 200000, 12);
const ym = (m) => `${Math.floor(m / 12) > 0 ? `${Math.floor(m / 12)}y ` : ''}${m % 12} m`;

// ── Pay more, finish early ───────────────────────────────────────────────────────────────────
const higherEmi = Math.ceil(H.emi * 1.1 / 500) * 500;
const PM = payoff(HP, HA, higherEmi);
const targetM = Math.min(HN - 1, Math.max(3, Math.round(HN * 0.75)));
const targetEmi = exactEmi(HP, HA, targetM);

// ── Foreclosure (24 EMIs paid, 2% charge: the screen's defaults) ────────────────────────────────
const fcRow = H.rows[23];
const fcCharge = fcRow.bal * 0.02;

// ── Tracker card: started 16 Nov 2023, EMI on the 5th (default) ────────────────────────────────
const START = '2023-11-16';
const paid3y = emisPaidBy(START, 5, HN);                 // 36: Dec 2023 .. Nov 2026
const at3y = H.rows[paid3y - 1];

// ── Flat rate ───────────────────────────────────────────────────────────────────────────────
const FP = 500000, FA = 12, FN = 36;
const F = flat(FP, FA, FN);

export default [
    // ════ Each route opens the loan it names (defaults, limits, names) ════
    {
        tool: TOOL, route: ROUTES.home, mode: 'Home Loan', name: 'route opens a home loan',
        see: ['[field] Interest Rate (p.a.) = 8.75', '1 - 30 years', '₹1,00,000 - ₹10,00,00,000', 'My Home Loan EMI', 'Home Loan @ 8.75% for 20 years'],
    },
    {
        tool: TOOL, route: ROUTES.car, mode: 'Car Loan', name: 'route opens a car loan',
        see: ['[field] Interest Rate (p.a.) = 9.25', '1 - 7 years', '₹50,000 - ₹5,00,00,000', 'My Car Loan EMI'],
        notSee: ['My Home Loan EMI'],
    },
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Personal Loan', name: 'route opens a personal loan',
        see: ['[field] Interest Rate (p.a.) = 13', '1 - 7 years', '₹10,000 - ₹50,00,000', 'My Personal Loan EMI'],
        notSee: ['My Home Loan EMI'],
    },
    {
        tool: TOOL, route: ROUTES.education, mode: 'Education Loan', name: 'route opens an education loan',
        see: ['[field] Interest Rate (p.a.) = 10.5', '1 - 15 years', 'My Education Loan EMI'],
        notSee: ['My Home Loan EMI'],
    },
    {
        tool: TOOL, route: ROUTES.generic, mode: 'Home Loan', name: 'generic EMI route opens the home loan defaults',
        see: ['Monthly EMI', '1 - 30 years'],
        expect: [{ label: 'Monthly EMI', value: H.emi }],
    },
    {
        tool: TOOL, route: ROUTES.home, mode: 'Car Loan', name: 'tapping a loan type switches to it',
        steps: [{ tap: 'Car Loan' }],
        see: ['[field] Interest Rate (p.a.) = 9.25', '1 - 7 years', 'My Car Loan EMI'],
        notSee: ['My Home Loan EMI'],
    },

    // ════ Reducing balance: 5+ cases of numbers ════
    reducingCase('typical: ₹30,00,000 at 8.75% for 20 years', ROUTES.home, HP, HA, HN),
    reducingCase('typical car loan: ₹8,00,000 at 9.25% for 5 years', ROUTES.car, 800000, 9.25, 60),
    reducingCase('very small: ₹10,000 personal loan at 13% for 6 months', ROUTES.personal, 10000, 13, 6, { months: true }),
    reducingCase('very large: ₹10 crore at 8.75% for 30 years', ROUTES.home, 100000000, 8.75, 360),
    reducingCase('boundary: tenure of 1 month (₹1,00,000 at 10%)', ROUTES.home, 100000, 10, 1, { months: true, extra: {
        // with one EMI, the EMI is the whole payment: EMI and total payment must be the same rupee figure
        expect: [{ label: 'Monthly EMI', value: Math.round(100000 * (1 + 10 / 1200)) }, { label: 'Total Payment', value: Math.round(100000 * (1 + 10 / 1200)) }],
    } }),
    reducingCase('boundary: highest rate allowed, 30%, personal loan ₹50,00,000 for 7 years', ROUTES.personal, 5000000, 30, 84),
    reducingCase('boundary: lowest rate allowed, 1%, education loan ₹50,000 for 15 years', ROUTES.education, 50000, 1, 180),
    reducingCase('boundary: longest home loan, 30 years', ROUTES.home, 2500000, 9, 360),
    {
        tool: TOOL, route: ROUTES.home, mode: 'Reducing Balance', name: 'blank loan amount falls back to the lowest amount, no NaN',
        steps: [{ set: ['Loan Amount', ''] }],
        expect: [{ label: 'Monthly EMI', value: reducing(100000, HA, HN).emi }],
    },
    {
        // G2-38: a 0% offer can be entered (before: the field turned 0 into 1% and worked out the EMI at 1%,
        // ₹13,797 instead of ₹12,500). 0%: the EMI is the loan spread evenly, P / n.
        tool: TOOL, route: ROUTES.home, mode: 'Reducing Balance', name: 'zero rate: a 0% loan is kept at 0%, EMI = loan / months, no interest',
        steps: [{ set: ['Interest Rate (p.a.)', 0] }],
        see: ['[field] Interest Rate (p.a.) = 0'],
        expect: [{ label: 'Monthly EMI', value: Math.round(HP / HN) }, { label: 'Interest', value: 0 }, { label: 'Total Payment', value: HP }],
    },
    {
        // G2-38: a value changed by the limit says so under the field.
        tool: TOOL, route: ROUTES.home, mode: 'Reducing Balance', name: 'rate above the limit (45%) is held at 30% and the field says so, no NaN',
        steps: [{ set: ['Interest Rate (p.a.)', 45] }],
        see: ['[field] Interest Rate (p.a.) = 30', 'We used 30%'],
        expect: [{ label: 'Monthly EMI', value: reducing(HP, 30, HN).emi }],
    },

    // ════ Tenure in months: the share card must not round 18 months to "2 years" ════
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Months', name: '18-month tenure: EMI and the share card say 18 months',
        steps: inputs(200000, 13, 18, { months: true }),
        expect: [{ label: 'Monthly EMI', value: reducing(200000, 13, 18).emi }],
        notSee: ['for 2 years'],
    },

    // ════ Flat rate ════
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Flat Rate', name: 'typical: ₹5,00,000 at 12% flat for 3 years',
        steps: [{ tap: 'Flat Rate' }, ...inputs(FP, FA, FN)],
        expect: [
            { label: 'Monthly EMI', value: F.emi },
            { label: 'Interest', value: F.totalInterest },
            { label: 'Total Payment', value: F.totalPayment },
        ],
        see: ['Flat Rate)'],
        // flat loans have no reducing schedule, so the reducing-only tools are hidden
        notSee: ['View Amortization Schedule', 'Foreclosure Calculator'],
    },
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Flat Rate', name: 'very large and long: ₹50,00,000 at 9% flat for 7 years',
        steps: [{ tap: 'Flat Rate' }, ...inputs(5000000, 9, 84)],
        expect: [{ label: 'Monthly EMI', value: flat(5000000, 9, 84).emi }, { label: 'Total Payment', value: flat(5000000, 9, 84).totalPayment }],
    },
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Flat Rate', name: 'flat rate converted to its reducing-balance rate is shown',
        steps: [{ tap: 'Flat Rate' }, ...inputs(FP, FA, FN)],
        expect: [{ label: 'Effective Rate', value: flatToReducing(FA, FN), tol: 0.02 }],
    },

    // ════ Part-payment what-if ════
    {
        tool: TOOL, route: ROUTES.home, mode: 'Part-Payment: Reduce Tenure', name: '₹2,00,000 after the 12th EMI, same EMI',
        steps: [{ tap: 'Part-Payment What-If' }],
        see: ['Same EMI, loan ends early'],
        expect: [{ label: 'Interest saved', value: PP.tenure.interestSaved, tol: 2 }],
        expectText: [{ label: 'Same EMI, loan ends early', text: ym(PP.tenure.monthsSaved) }],
    },
    {
        tool: TOOL, route: ROUTES.home, mode: 'Part-Payment: Reduce EMI', name: '₹2,00,000 after the 12th EMI, same tenure',
        steps: [{ tap: 'Part-Payment What-If' }, { tap: 'Reduce EMI' }],
        see: ['Same tenure, lighter EMI'],
        notSee: ['Same EMI, loan ends early'],
        expect: [
            { label: 'Same tenure, lighter EMI', value: PP.emi.newEmi, tol: 1 },
            { label: 'Interest saved', value: PP.emi.interestSaved, tol: 2 },
        ],
    },
    {
        tool: TOOL, route: ROUTES.home, mode: 'Part-Payment', name: 'part-payment larger than what is left closes the loan',
        steps: [{ tap: 'Part-Payment What-If' }, { set: ['Paid in month', 239] }],
        expectText: [{ label: 'By month 239', text: `the outstanding is only ₹${Math.round(H.rows[238].bal).toLocaleString('en-IN')}` }],
    },

    // ════ Pay more, finish early ════
    {
        tool: TOOL, route: ROUTES.home, mode: "Pay More: I'll pay ₹X / month", name: 'suggested payment (EMI + 10%, to the next ₹500)',
        steps: [{ tap: 'Pay More, Finish Early' }],
        see: [`[field] Monthly payment (current EMI ₹${H.emi.toLocaleString('en-IN')}) = ${higherEmi.toLocaleString('en-IN')}`],
        expect: [
            { label: 'Months saved', value: HN - PM.months },
            { label: 'Interest saved', value: H.totalInterest - PM.interest, tol: 2 },
        ],
        expectText: [{ label: 'New tenure', text: `${Math.floor(PM.months / 12)}y ${PM.months % 12}m` }],
    },
    {
        tool: TOOL, route: ROUTES.home, mode: 'Pay More: Finish in N months', name: 'finish in 180 months: EMI needed',
        steps: [{ tap: 'Pay More, Finish Early' }, { tap: 'Finish in N months' }],
        expect: [
            { label: 'Required EMI', value: Math.round(targetEmi - H.emi), tol: 1 },
            { label: 'Months saved', value: HN - targetM },
            { label: 'Interest saved', value: H.totalInterest - (targetEmi * targetM - HP), tol: 2 },
        ],
        expectText: [{ label: 'Required EMI', text: `₹${Math.round(targetEmi).toLocaleString('en-IN')}` }],
    },
    {
        tool: TOOL, route: ROUTES.home, mode: "Pay More: I'll pay ₹X / month", name: 'a payment below the EMI gives a clear message, not a result',
        steps: [{ tap: 'Pay More, Finish Early' }, { set: ['Monthly payment', 20000] }],
        see: ['Enter an amount above your current EMI'],
        notSee: ['Months saved'],
    },

    // ════ Foreclosure simulator ════
    {
        tool: TOOL, route: ROUTES.home, mode: 'Foreclosure', name: 'close after 24 EMIs with a 2% charge (typed in)',
        steps: [{ tap: 'Foreclosure Calculator' }, { set: ['Foreclosure Charge %', 2] }],
        expect: [
            { label: 'Outstanding Principal', value: fcRow.bal, tol: 1 },
            { label: 'Interest Already Paid', value: fcRow.cumInt, tol: 1 },
            { label: 'Foreclosure Charge', value: fcCharge, tol: 1 },
            { label: 'Interest You Skip', value: H.totalInterest - fcRow.cumInt, tol: 3 },
            { label: 'Pay Bank Today to Close', value: fcRow.bal + fcCharge, tol: 1 },
        ],
    },
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Foreclosure', name: '12-month loan: months already paid shown is the months used (11)',
        steps: [...inputs(200000, 13, 12, { months: true }), { tap: 'Foreclosure Calculator' }],
        see: ['[field] Months Already Paid = 11'],
        expect: [{ label: 'Outstanding Principal', value: reducing(200000, 13, 12).rows[10].bal, tol: 1 }],
    },

    // ════ Tracker card: "I pay ₹26,512 EMI, how much is left after 3 years?" ════
    {
        tool: TOOL, route: ROUTES.home, mode: 'Already paying this loan?', name: 'started 16 Nov 2023: position after 3 years',
        steps: [{ date: ['Loan start date', START] }],
        expectText: [
            { label: 'EMIs paid', text: `${paid3y} of ${HN}` },
            { label: 'Expected closing month', text: lastEmiMonth(START, HN) },
        ],
        expect: [
            { label: 'Outstanding balance', value: at3y.bal, tol: 1 },
            { label: 'Principal paid', value: HP - at3y.bal, tol: 1 },
            { label: 'Interest paid', value: at3y.cumInt, tol: 1 },
            { label: 'EMIs left', value: HN - paid3y },
        ],
    },
    {
        tool: TOOL, route: ROUTES.home, mode: 'Already paying this loan?', name: 'started today: nothing paid yet',
        steps: [{ date: ['Loan start date', TODAY] }],
        expectText: [{ label: 'EMIs paid', text: `0 of ${HN}` }],
        expect: [{ label: 'Outstanding balance', value: HP }, { label: 'Interest paid', value: 0 }],
    },
    {
        tool: TOOL, route: ROUTES.home, mode: 'Already paying this loan?', name: 'a future start date gives a message, no figures',
        steps: [{ date: ['Loan start date', '2027-01-10'] }],
        see: ['This date is in the future'],
        notSee: ['Outstanding balance'],
    },
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Already paying this loan?', name: 'start date older than the tenure: loan already closed',
        steps: [...inputs(100000, 13, 12, { months: true }), { date: ['Loan start date', '2020-01-10'] }],
        see: ['so this loan would already be closed'],
        notSee: ['Outstanding balance'],
    },
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Flat Rate + Already paying', name: 'flat loan started 16 Nov 2025: 12 equal EMIs paid',
        steps: [{ tap: 'Flat Rate' }, ...inputs(FP, FA, FN), { date: ['Loan start date', '2025-11-16'] }],
        expectText: [{ label: 'EMIs paid', text: `12 of ${FN}` }],
        expect: [
            { label: 'Outstanding balance', value: FP - FP * 12 / FN, tol: 1 },
            { label: 'Interest paid', value: (F.emi * FN - FP) * 12 / FN, tol: 1 },
        ],
    },
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Live loan tracker', name: 'a personal loan is not labelled with the floating-rate home loan rule',
        steps: [{ date: ['Loan start date', '2025-11-16'] }, { tap: 'Close This Loan Today' }],
        see: ['Total Settlement Today'],
        notSee: ['NIL — RBI 2014'],
    },
    {
        tool: TOOL, route: ROUTES.home, mode: "Pay More + Already paying", name: 'loan started Nov 2023: "Debt-free by" counts from the start, not from today',
        steps: [{ date: ['Loan start date', START] }, { tap: 'Pay More, Finish Early' }],
        expectText: [{ label: 'Debt-free by', text: lastEmiMonth(START, PM.months) }],
    },

    // ════ Foreclosure charge: none assumed (G2-05) ════
    // Rule checked (owner rule 1): RBI (Pre-payment Charges on Loans) Directions, 2025, RBI/2025-26/64,
    // 2 Jul 2025, para 5(i): "For all loans granted for purposes other than business to individuals, with or
    // without co-obligant(s), an RE shall not levy pre-payment charges" on floating rate loans; para 5(iii):
    // part or full, no lock-in; para 3(ii): loans sanctioned or renewed on or after 1 Jan 2026; para 6: other
    // loans (fixed rate) as per the lender's approved policy.
    // https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12878
    // Worked example: ₹30,00,000 home loan (floating), 24 EMIs paid: the charge is ₹0, so closing costs the
    // outstanding balance only; a fixed-rate loan's charge is whatever its agreement says (typed in).
    {
        tool: TOOL, route: ROUTES.home, mode: 'Foreclosure', name: 'no charge is assumed: 0% by default, the helper asks for the agreement',
        steps: [{ tap: 'Foreclosure Calculator' }],
        see: ['[field] Foreclosure Charge % = 0', 'Enter the charge in your loan agreement'],
        expect: [{ label: 'Foreclosure Charge', value: 0 }, { label: 'Pay Bank Today to Close', value: fcRow.bal, tol: 1 }],
    },

    // ════ Rate type in the tracker card (G2-06) ════
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Live loan tracker', name: 'a personal loan starts as fixed rate: the charge is "see your loan agreement"',
        steps: [{ date: ['Loan start date', '2025-11-16'] }, { tap: 'Close This Loan Today' }],
        see: ['[button] Fixed', '+ Foreclosure Charge (see your loan agreement)'],
        notSee: ['none under RBI rules'],
    },
    {
        tool: TOOL, route: ROUTES.personal, mode: 'Live loan tracker', name: 'a personal loan marked floating: no charge under the RBI rule',
        steps: [{ date: ['Loan start date', '2025-11-16'] }, { tap: 'Floating' }, { tap: 'Close This Loan Today' }],
        see: ['+ Foreclosure Charge (none under RBI rules)', 'Floating-rate loans taken by individuals, not for business, have no charge for closing early.'],
    },
    {
        tool: TOOL, route: ROUTES.home, mode: 'Live loan tracker', name: 'close today is an estimate; the lender gives the final amount (X-24)',
        steps: [{ date: ['Loan start date', START] }, { tap: 'Close This Loan Today' }],
        see: ['Estimate as of today', 'Your lender gives the final amount. It changes every day.'],
        notSee: ['Exact foreclosure amount', 'Contact your bank'],
    },

    // ════ Live tracker: what is still to pay, by the schedule (G2-43) and the year rows (G2-33) ════
    {
        tool: TOOL, route: ROUTES.home, mode: 'Live loan tracker', name: 'remaining interest = the schedule\'s interest after 36 EMIs (the last EMI is smaller)',
        steps: [{ date: ['Loan start date', START] }],
        // remaining interest = total interest − interest in the first 36 rows; still to pay = balance + that
        expect: [
            { label: 'Remaining Interest', value: H.totalInterest - at3y.cumInt, tol: 1 },
            { label: 'Total Still to Pay', value: at3y.bal + H.totalInterest - at3y.cumInt, tol: 1 },
        ],
    },
    {
        tool: TOOL, route: ROUTES.home, mode: 'Live loan tracker', name: 'year-wise rows are named by the months they cover (EMIs 37 to 48: Dec 2026 to Nov 2027)',
        steps: [{ date: ['Loan start date', START] }, { tap: 'Year-wise Remaining Schedule' }],
        see: [`${MON[(11 + 37 - 1) % 12]} ${2023 + Math.floor((11 + 37 - 1) / 12)} to ${MON[(11 + 48 - 1) % 12]} ${2023 + Math.floor((11 + 48 - 1) / 12)}`],
    },

    // ════ Insights are facts, not advice (owner decision G2-39) ════
    {
        tool: TOOL, route: ROUTES.home, mode: 'Smart EMI Insights', name: 'income ₹1,00,000: the EMI share of income as a fact, no rule of thumb or advice',
        steps: [{ set: ['Your Monthly Income', 100000] }],
        see: [`Your EMI is ${(H.emi / 100000 * 100).toFixed(0)}% of your monthly income.`],
        notSee: ['rule of thumb', 'emergency fund', 'Healthy EMI ratio', 'Consider a shorter tenure'],
    },

    // ════ Education loan: course + grace period (owner decision W1-45) ════
    // Default rule (each loan letter says how): simple interest on the amount disbursed for the study months,
    // added to the loan when repayment starts; the EMIs then repay the larger amount over the repayment tenure.
    // Worked example: ₹10,00,000 at 10.5%, 36 months of study and grace, 7 years to repay:
    //   study interest = 10,00,000 × 10.5% × 36/12 = ₹3,15,000; EMI on ₹13,15,000 over 84 months;
    //   total interest = ₹3,15,000 + the EMIs' interest; total payment = ₹13,15,000 + the EMIs' interest.
    // Tax line, checked against the official texts:
    //   Income-tax Act, 2025, s. 129(1): "An assessee, being an individual, shall be allowed a deduction of
    //   amount paid as interest during a tax year ... on a loan taken by him from any financial institution
    //   or any approved charitable institution, if the (a) loan taken is for the purpose of pursuing higher
    //   education of himself or his relative"; s. 129(2): "in respect of the initial tax year and seven tax
    //   years immediately succeeding the initial tax year, or until the interest ... is fully paid";
    //   s. 202(2)(a)(xii): no Chapter VIII deductions (s. 129 included) in the new regime.
    //   https://egazette.gov.in/WriteReadData/2025/265620.pdf
    //   incometax.gov.in (Salaried Individuals for AY 2026-27): 80E "Deduction towards interest payments made
    //   on loan for higher education of Self or relative", "Total amount paid towards interest on loan taken",
    //   listed under "B. Tax deductions available to a taxpayer opting for the Old Tax Regime" only.
    //   https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1
    // Before (owner decision 30 Nov 2026): no study period; the EMI on ₹10,00,000 over 84 months.
    ...(() => {
        const EP = 1000000, EA = 10.5, EN = 84, SM = 36;
        const study = Math.round(EP * EA / 100 * SM / 12);
        const E = reducing(EP + study, EA, EN);
        const steps = [{ set: ['Loan Amount', EP] }, { set: ['Interest Rate (p.a.)', EA] }, { set: ['Loan Tenure', EN / 12] }, { set: ['Course + grace period (months)', SM] }];
        // repayment starts 36 months after 9 May 2022 → 9 May 2025; EMIs on the 5th from Jun 2025
        const paidNow = emisPaidBy('2025-05-09', 5, EN);
        return [
            {
                tool: TOOL, route: ROUTES.education, mode: 'Education Loan: course + grace', name: '₹10,00,000 at 10.5%, 36 months of study, 7 years: study interest added, EMI on ₹13,15,000',
                steps,
                see: ['Interest for these months is added to the loan when repayment starts. Check your loan letter.'],
                expect: [
                    { label: 'Monthly EMI', value: E.emi },
                    { label: 'Interest added for the study period', value: study },
                    { label: 'Interest on the EMIs', value: E.totalInterest, tol: 2 },
                    { label: 'Interest', value: study + E.totalInterest, tol: 2 },
                    { label: 'Total Payment', value: E.totalPayment, tol: 2 },
                ],
            },
            {
                tool: TOOL, route: ROUTES.education, mode: 'Education Loan: course + grace', name: 'the field starts at 0: no study interest, the EMI as before; the old-regime tax line is shown',
                steps: [{ set: ['Loan Amount', EP] }, { set: ['Interest Rate (p.a.)', EA] }, { set: ['Loan Tenure', EN / 12] }],
                see: ['[field] Course + grace period (months) = 0', 'In the old tax regime, the interest you pay on this loan can be claimed as a deduction for up to 8 years (section 129 of the Income-tax Act 2025, earlier section 80E). The new regime does not allow it.'],
                notSee: ['Interest added for the study period'],
                expect: [{ label: 'Monthly EMI', value: reducing(EP, EA, EN).emi }],
            },
            {
                tool: TOOL, route: ROUTES.home, mode: 'Home Loan', name: 'other loans have no study period field and no education tax line',
                notSee: ['Course + grace period', 'section 129'],
            },
            {
                tool: TOOL, route: ROUTES.education, mode: 'Education Loan: course + grace + tracker', name: 'started 16 Nov 2025 with 36 months of study: the card says when the EMIs begin, no figures',
                steps: [...steps, { date: ['Loan start date', '2025-11-16'] }],
                see: ['Your EMIs start after the study period, in Nov 2028'],
                notSee: ['Outstanding balance'],
            },
            {
                tool: TOOL, route: ROUTES.education, mode: 'Education Loan: course + grace + tracker', name: 'started 9 May 2022, 36 months of study: EMIs from Jun 2025, position today on ₹13,15,000',
                steps: [...steps, { date: ['Loan start date', '2022-05-09'] }],
                expectText: [{ label: 'EMIs paid', text: `${paidNow} of ${EN}` }],
                expect: [{ label: 'Outstanding balance', value: E.rows[paidNow - 1].bal, tol: 1 }],
            },
            {
                tool: TOOL, route: `${ROUTES.education}?saved=qa-edu-1`, mode: 'Reopen: Education Loan with study period', name: 'a saved education loan reopens with its course + grace period',
                seed: { saved: [{ id: 'qa-edu-1', calculatorId: 'education-loan', calculatorType: 'Loan EMI Calculator', inputValues: { mode: 'reducing', principal: EP, rate: EA, months: EN, tenureValue: 7, tenureIn: 'years', loanKind: 'Education Loan', rateType: 'fixed', studyMonths: SM }, resultValues: { primary: E.emi }, timestamp: 1 }] },
                fields: { 'Loan Amount': EP, 'Interest Rate (p.a.)': EA, 'Loan Tenure': 7, 'Course + grace period (months)': SM },
                expect: [{ label: 'Interest added for the study period', value: study }, { label: 'Monthly EMI', value: E.emi }],
                reload: true,
            },
        ];
    })(),

    // ════ Reminders come from My Loans (owner decision X-04) ════
    {
        tool: TOOL, route: ROUTES.home, mode: 'Reminders', name: 'no separate reminder checkbox; the screen points to My Loans',
        see: ['Save to My Loans to get EMI reminders.'],
        notSee: ['Monthly EMI Reminder', 'Get notified when EMI is due'],
    },

    // ════ Saved calculations reopen with their inputs (?saved=<id>), also after a refresh ════
    {
        tool: TOOL, route: `${ROUTES.car}?saved=qa-emi-1`, mode: 'Reopen: Reducing Balance', name: 'a saved car loan reopens with amount, rate and tenure',
        seed: { saved: [{ id: 'qa-emi-1', calculatorId: 'car-loan', calculatorType: 'Loan EMI Calculator', inputValues: { mode: 'reducing', principal: 800000, rate: 9.5, months: 60, tenureValue: 5, tenureIn: 'years', loanKind: 'Car Loan', rateType: 'fixed', name: 'Car Loan - ₹8L - 5yr' }, resultValues: { primary: reducing(800000, 9.5, 60).emi }, timestamp: 1 }] },
        fields: { 'Loan Amount': 800000, 'Interest Rate (p.a.)': 9.5, 'Loan Tenure': 5 },
        expect: [{ label: 'Monthly EMI', value: reducing(800000, 9.5, 60).emi }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTES.personal}?saved=qa-emi-2`, mode: 'Reopen: Flat Rate', name: 'a saved flat-rate loan in months reopens in Flat Rate with 18 months',
        seed: { history: [{ id: 'qa-emi-2', calculatorId: 'personal-loan', calculatorType: 'Loan EMI Calculator', inputValues: { mode: 'flat', principal: 200000, rate: 12, months: 18, tenureValue: 18, tenureIn: 'months', loanKind: 'Personal Loan', rateType: 'fixed' }, resultValues: { primary: flat(200000, 12, 18).emi }, timestamp: 1 }] },
        fields: { 'Loan Amount': 200000, 'Interest Rate (p.a.)': 12, 'Loan Tenure': 18 },
        see: ['Flat Rate)'],
        expect: [{ label: 'Monthly EMI', value: flat(200000, 12, 18).emi }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTES.generic}?saved=qa-emi-old`, mode: 'Reopen: older save', name: 'a save from an older build (no id; principal, rate, months, method, loanType) still opens',
        seed: { saved: [{ id: 'qa-emi-old', calculatorType: 'Loan EMI Calculator', inputValues: { principal: 2500000, rate: 8.5, months: 180, method: 'reducing', loanType: 'Home Loan', name: 'Home Loan - ₹25L - 15yr', enableReminder: false, reminderDate: 5 }, resultValues: { primary: reducing(2500000, 8.5, 180).emi }, timestamp: 1 }] },
        fields: { 'Loan Amount': 2500000, 'Interest Rate (p.a.)': 8.5, 'Loan Tenure': 15 },
        expect: [{ label: 'Monthly EMI', value: reducing(2500000, 8.5, 180).emi }],
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'the Saved screen names the method; labelled figures only',
        seed: { saved: [{ id: 'qa-emi-3', calculatorId: 'home-loan', calculatorType: 'Loan EMI Calculator', inputValues: { mode: 'flat', principal: 500000, rate: 12, months: 36, tenureValue: 3, tenureIn: 'years', loanKind: 'Home Loan', rateType: 'floating' }, resultValues: { primary: flat(500000, 12, 36).emi }, labels: { primary: 'emi.monthlyEmi', principal: 'emi.loanAmount', rate: 'emi.interestRate', months: 'saved.label.months' }, timestamp: 1 }] },
        steps: [{ tap: 'Home Loan' }],
        see: ['Flat Rate', 'Monthly EMI'],
        notSee: ['loanKind', 'tenureIn', 'floating'],
    },
];
