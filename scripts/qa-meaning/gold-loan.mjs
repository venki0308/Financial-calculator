// Gold loan calculator (/gold-loan → src/pages/GoldLoanCalculator.tsx).
// Gold value = grams x 24K price x purity (22K = 91.6%, 18K = 75%). RBI LTV cap by the loan's own size:
// up to ₹2.5 lakh 85%, above that up to ₹5 lakh 80%, above ₹5 lakh 75%; the largest loan allowed is the
// best of min(value x LTV, the tier's upper limit). Repayment modes:
//   EMI           - reducing balance, EMI rounded to the nearest rupee, the clearing month pays what is left;
//   Interest Only - the month's interest every month, the loan itself at the end;
//   Bullet        - nothing each month; loan + interest (compounded monthly) at the end.
// The gold price is set to ₹9,000/g in every case so the figures do not depend on config.json.
//
// Rules checked on the official source, Reserve Bank of India (Lending Against Gold and Silver Collateral)
// Directions, 2025 (RBI/2025-26/47, DOR.CRE.REC.26/21.01.023/2025-26, 6 June 2025, comply by 1 April 2026):
// https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12859
//   Para 19:      maximum LTV by total consumption loan per borrower: up to ₹2.5 lakh 85%, above ₹2.5 lakh
//                 up to ₹5 lakh 80%, above ₹5 lakh 75%.
//   footnote 3:   "In case of Bullet repayment loans, the loan amount shall be the total amount payable at maturity."
//   Para 15:      bullet repayment consumption loans capped at 12 months.
//   Para 16(i):   aggregate weight of gold ornaments pledged per borrower not more than 1 kilogram
//                 (16(ii): gold coins not more than 50 grams).
// Worked example: 50 g of 22K at ₹9,000/g = ₹4,12,200 of gold. 80% of it is ₹3,29,760 (between ₹2.5 and
// ₹5 lakh, so 80% applies): the largest EMI or interest-only loan. As a 12-month bullet at 11% that is the
// most allowed AT MATURITY, so the largest principal is about ₹2,95,560 (₹2,95,560 grows to at most ₹3,29,760).

const TOOL = 'gold-loan';
const ROUTE = '/gold-loan';
const RATE24 = 9000;
const PURITY = { '24K': 1, '22K': 0.916, '20K': 0.833, '18K': 0.75 };

const ltvFor = (loan) => (loan <= 250000 ? 85 : loan <= 500000 ? 80 : 75);
function maxLoan(value) {
    const best = Math.max(Math.min(value * 0.85, 250000), Math.min(value * 0.80, 500000), value * 0.75);
    const L = Math.floor(best + 1e-6);
    return { loan: L, ltv: ltvFor(L) };
}
const exactEmi = (P, a, n) => { const r = a / 1200; const f = (1 + r) ** n; return P * r * f / (f - 1); };
function emiLoan(P, a, n) {
    const r = a / 1200, E = Math.round(exactEmi(P, a, n));
    let bal = P, tot = 0;
    for (let m = 1; m <= n && bal > 0; m++) {
        const int = bal * r, clears = m === n || E - int >= bal, prin = clears ? bal : E - int;
        tot += Math.round(prin + int); bal = clears ? 0 : bal - prin;
    }
    return { emi: E, totalPayment: tot, totalInterest: tot - P };
}
const interestOnly = (P, a, n) => { const m = Math.round(P * a / 1200); return { monthly: m, totalInterest: m * n, totalPayment: P + m * n }; };
/** Bullet: nothing paid monthly; each month's interest (to the rupee) is added to the balance, all paid at the end. */
function dueAtEnd(P, a, n) { let bal = P; for (let m = 1; m <= n; m++) bal += Math.round(bal * a / 1200); return bal; }
const bullet = (P, a, n) => { const due = dueAtEnd(P, a, n); return { due, totalInterest: due - P }; };
/**
 * N1, RBI Directions 2025, Para 19 with footnote 3 ("In case of Bullet repayment loans, the loan amount shall be
 * the total amount payable at maturity"): the largest bullet principal P whose amount at maturity fits the limit,
 * the limit (and its tier) worked out on that maturity amount: maxLoan(goldValue) gives the largest allowed
 * amount, so P is the largest principal with dueAtEnd(P) <= that amount.
 * https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12859
 */
function maxBulletPrincipal(goldValue, a, n) {
    const cap = maxLoan(goldValue).loan;
    let p = Math.floor(cap / (1 + a / 1200) ** n);
    while (dueAtEnd(p, a, n) > cap) p--;
    while (dueAtEnd(p + 1, a, n) <= cap) p++;
    return { principal: p, cap, ltv: ltvFor(cap) };
}
/** Smallest gold value on which RBI allows a bullet loan of `need`: the amount at maturity must fit. */
function goldForBullet(need, a, n) {
    const due = dueAtEnd(need, a, n);
    let value = Math.ceil(due / (ltvFor(due) / 100));
    while (maxLoan(value).loan < due) value++;
    return { due, value, ltv: ltvFor(due) };
}

const CALC = { tap: 'Calculate Gold Loan' };
const byWeight = (grams, purity) => [{ set: ['Gold Weight', grams] }, { tap: purity }, { set: ['Gold Rate (24K, ₹/g)', RATE24] }];

function weightCase(name, grams, purity, rate = 11, months = 12) {
    const value = Math.round(grams * RATE24 * PURITY[purity]);
    const m = maxLoan(value);
    const e = emiLoan(m.loan, rate, months);
    return {
        tool: TOOL, route: ROUTE, mode: 'By Gold Weight + EMI', name,
        steps: [...byWeight(grams, purity), { set: ['Interest Rate (% p.a.)', rate] }, { tap: `${months} months` }, CALC],
        expect: [
            { label: 'Gold Market Value', value },
            { label: 'Applicable LTV', at: 2, value: m.ltv },
            { label: 'Max Eligible Loan', value: m.loan },
            { label: 'Loan Amount', value: m.loan },
            { label: 'Monthly EMI', value: e.emi },
            { label: 'Total Interest', value: e.totalInterest, tol: 2 },
            { label: 'Total Payment', value: e.totalPayment, tol: 2 },
        ],
    };
}

function amountCase(name, need, purity = '22K') {
    const ltv = ltvFor(need);
    let value = Math.ceil(need / (ltv / 100));
    while (maxLoan(value).loan < need) value++;
    const grams = Math.ceil(value / (RATE24 * PURITY[purity]) * 100) / 100;
    return {
        tool: TOOL, route: ROUTE, mode: 'By Loan Amount', name,
        steps: [{ tap: 'By Loan Amount' }, { set: ['Loan Amount Needed', need] }, { set: ['Gold Rate (24K, ₹/g)', RATE24] }, CALC],
        see: ['[field] Loan Amount Needed'],
        notSee: ['[field] Gold Weight'],
        expect: [
            { label: 'Required Gold to Pledge', value: grams, tol: 0.011 },
            { label: 'Gold Market Value', value },
            { label: 'Loan Amount', value: need },
            { label: 'Applicable LTV', at: 2, value: ltv },
        ],
    };
}

const V50 = Math.round(50 * RATE24 * 0.916);                 // ₹4,12,200 of gold
const P = maxLoan(V50).loan;                                 // the 50 g 22K loan, ₹3,29,760 at 80%
const IO = interestOnly(P, 11, 12);
// The same 50 g as a 12-month bullet at 11%: the largest principal whose amount at maturity is at most
// ₹3,29,760 (80% of ₹4,12,200; the maturity amount is above ₹2.5 lakh, so the 80% tier applies).
const BMAX = maxBulletPrincipal(V50, 11, 12);
const PB = BMAX.principal;                                   // about ₹2,95,560
const B = bullet(PB, 11, 12);
// Tier decided by the maturity amount: 37 g of 24K (₹3,33,000). The largest amount allowed is 80% of it,
// ₹2,66,400, above ₹2.5 lakh, so 80%, although the principal (about ₹2,38,800) is under ₹2.5 lakh.
const V24 = Math.round(37 * RATE24 * 1);
const BT = maxBulletPrincipal(V24, 11, 12);
// By Loan Amount, Bullet: ₹3,00,000 for 12 months at 11% is about ₹3,34,710 at maturity, so the gold must cover that
const BA = goldForBullet(300000, 11, 12);
const BAgrams = Math.ceil(BA.value / (RATE24 * 0.916) * 100) / 100;
// Gold falls 10%: the loan stays, so LTV = loan ÷ the new value (bullet: the amount at maturity, footnote 3)
const LTV10 = (P / Math.round(V50 * 0.9) * 100).toFixed(1);
const LTV10B = B.due / Math.round(V50 * 0.9) * 100;
// EMI over 12 months for the 50 g loan (Summary line)
const E12 = emiLoan(P, 11, 12);
// The most 1 kg of 22K can raise (RBI: at most 1 kg of jewellery per borrower)
const MAX1KG = maxLoan(Math.round(1000 * RATE24 * 0.916)).loan;
// Reopening saved items
const S60 = maxBulletPrincipal(Math.round(60 * RATE24 * 0.916), 12, 12).principal;
const SB = bullet(S60, 12, 12);
const SE = emiLoan(200000, 10, 24);
const H40 = interestOnly(maxLoan(Math.round(40 * RATE24 * 0.916)).loan, 11, 12);

export default [
    // ════ By gold weight: 5+ cases ════
    weightCase('typical: 50 g of 22K', 50, '22K'),
    weightCase('tier edge: value ₹3,05,000 still gets a ₹2,50,000 loan at 85%', 305000 / RATE24, '24K'),
    weightCase('very small: 1 g of 18K', 1, '18K'),
    weightCase('very large: 1 kg (the most RBI allows) of 24K', 1000, '24K', 11, 36),
    weightCase('middle tier: 80 g of 22K lands at 80%', 80, '22K', 11, 24),
    {
        tool: TOOL, route: ROUTE, mode: 'By Gold Weight', name: 'blank weight falls back to 1 g, no NaN',
        steps: [{ set: ['Gold Weight', ''] }, { set: ['Gold Rate (24K, ₹/g)', RATE24] }, CALC],
        expect: [{ label: 'Gold Market Value', value: Math.round(1 * RATE24 * 0.916) }],
    },

    // ════ By loan amount: grams needed ════
    amountCase('typical: ₹3,00,000 needs gold worth ₹3,75,000', 300000),
    amountCase('boundary: exactly ₹2,50,000 at 85%', 250000),
    amountCase('very small: the lowest amount, ₹1,500', 1500),
    amountCase('very large: ₹1.5 crore at 75%', 15000000),

    // ════ Repayment modes ════
    {
        tool: TOOL, route: ROUTE, mode: 'Interest Only', name: 'pay the interest each month, the loan at the end',
        steps: [...byWeight(50, '22K'), { tap: 'Interest Only' }, { tap: '12 months' }, CALC],
        see: ['RBI 2026 rules cap bullet repayment at 12 months.', 'EMI vs Interest Only'],
        notSee: ['Plus full principal of'],
        expect: [
            { label: 'Monthly Interest', value: IO.monthly },
            { label: 'Total Interest', value: IO.totalInterest },
            { label: 'Total Payment', value: IO.totalPayment },
        ],
        // the last month pays the loan back with that month's interest
        expectText: [{ label: 'In the last month you pay', text: `₹${(P + IO.monthly).toLocaleString('en-IN')}: the loan of ₹${P.toLocaleString('en-IN')}` }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Bullet', name: 'nothing each month: loan + interest due at the end',
        steps: [...byWeight(50, '22K'), { tap: 'Bullet' }, { tap: '12 months' }, CALC],
        expect: [
            { label: 'Total Interest', value: B.totalInterest, tol: 12 },
            { label: 'Total Payment', value: B.due, tol: 12 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Bullet', name: 'bullet headline is the amount due at the end, not "Monthly Interest ₹0"',
        steps: [...byWeight(50, '22K'), { tap: 'Bullet' }, { tap: '12 months' }, CALC],
        notSee: ['Monthly Interest', 'Plus full principal of'],
        see: ['Nothing is paid each month.'],
        expect: [{ label: 'Amount due at the end', value: B.due, tol: 12 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Bullet', name: '"Bullet" in the comparison card means the same as the Bullet mode (nothing monthly)',
        steps: [...byWeight(50, '22K'), { tap: 'Bullet' }, { tap: '12 months' }, CALC],
        see: ['EMI vs Bullet'],
        expect: [{ label: 'Monthly Outflow', at: 2, value: 0 }, { label: 'Total Interest', at: 3, value: B.totalInterest, tol: 12 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'EMI', name: 'with EMI chosen the comparison is named for what it compares: EMI vs Interest Only',
        steps: [...byWeight(50, '22K'), { tap: '12 months' }, CALC],
        see: ['EMI vs Interest Only'],
        notSee: ['EMI vs Bullet'],
        expect: [{ label: 'Monthly Outflow', at: 2, value: IO.monthly }],
    },

    // ════ N1: bullet maximum loan, RBI Para 19 + footnote 3 (the limit applies to the amount at maturity) ════
    {
        // before: Max Eligible Loan ₹3,29,760 as a bullet, due ₹3,67,921 at maturity (89.3% of ₹4,12,200, above 80%);
        // after: the largest principal whose maturity amount is at most ₹3,29,760
        tool: TOOL, route: ROUTE, mode: 'Bullet', name: '50 g 22K, 12 months at 11%: principal capped so the amount at maturity stays within 80%',
        steps: [...byWeight(50, '22K'), { tap: 'Bullet' }, { tap: '12 months' }, CALC],
        see: ['For a bullet loan the limit applies to the amount you repay at the end'],
        expect: [
            { label: 'Applicable LTV', at: 2, value: BMAX.ltv },
            { label: 'Max Eligible Loan', value: PB },
            { label: 'Loan Amount', value: PB },
            { label: 'Amount due at the end', value: B.due },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Bullet', name: 'the tier comes from the amount at maturity: 37 g 24K is 80%, though the principal is under ₹2.5 lakh',
        steps: [...byWeight(37, '24K'), { tap: 'Bullet' }, { tap: '12 months' }, CALC],
        expect: [{ label: 'Applicable LTV', at: 2, value: BT.ltv }, { label: 'Max Eligible Loan', value: BT.principal }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'By Loan Amount + Bullet', name: '₹3,00,000 bullet for 12 months: the gold must cover the amount at maturity',
        // before: gold for ₹3,00,000 (₹3,75,000, 45.49 g); after: gold for the maturity amount at its tier
        steps: [{ tap: 'By Loan Amount' }, { set: ['Loan Amount Needed', 300000] }, { set: ['Gold Rate (24K, ₹/g)', RATE24] },
            { set: ['Interest Rate (% p.a.)', 11] }, { tap: 'Bullet' }, { tap: '12 months' }, CALC],
        expect: [
            { label: 'Required Gold to Pledge', value: BAgrams, tol: 0.011 },
            { label: 'Gold Market Value', value: BA.value },
            { label: 'Applicable LTV', at: 2, value: BA.ltv },
            { label: 'Amount due at the end', value: BA.due },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'By Gold Weight + EMI', name: 'EMI loans keep the limit on the loan itself (no bullet note)',
        steps: [...byWeight(50, '22K'), { tap: '12 months' }, CALC],
        notSee: ['For a bullet loan the limit applies'],
        expect: [{ label: 'Max Eligible Loan', value: P }],
    },

    // ════ Gold price drop: the loan stays the same, the LTV rises ════
    {
        tool: TOOL, route: ROUTE, mode: 'Gold Price Drop Impact', name: 'gold falls 10%: LTV is the loan over the new value',
        steps: [...byWeight(50, '22K'), CALC],
        // W1-50: before, every row showed the tier cap (80%); after, ₹3,29,760 ÷ ₹3,70,980 = 88.9% at -10%.
        // rows -5%, -10%, ...: the second "· LTV:" is the -10% row
        expect: [{ label: '· LTV:', at: 2, value: Number(LTV10), tol: 0.05 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Gold Price Drop Impact + Bullet', name: 'bullet loan: LTV uses the amount payable at maturity (RBI footnote 3)',
        steps: [...byWeight(50, '22K'), { tap: 'Bullet' }, { tap: '12 months' }, CALC],
        expect: [{ label: '· LTV:', at: 2, value: LTV10B, tol: 0.1 }],
    },

    // ════ Lender fees start at 0 (owner, G2-37) and the Summary states facts (owner, G2-39) ════
    {
        tool: TOOL, route: ROUTE, mode: 'Additional Charges', name: 'fees are 0 until the user types them; the true cost is then the interest alone',
        // before: 0.5% processing, ₹200 valuation, ₹100 a month storage were filled in and added to the true cost
        steps: [...byWeight(50, '22K'), { tap: '12 months' }, CALC, { tap: 'Additional Charges' }],
        see: ['Enter the fee in your loan offer'],
        fields: { 'Processing Fee %': 0, 'Valuation Charges': 0, 'Storage & Insurance': 0 },
        expect: [{ label: 'True Cost of Loan', value: E12.totalInterest, tol: 2 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Summary', name: 'no "Recommended Mode": EMI and interest-only figures side by side',
        steps: [...byWeight(50, '22K'), { tap: '12 months' }, CALC],
        notSee: ['Recommended Mode', 'Decision Summary', 'EMI mode recommended'],
        expectText: [{ label: 'For 12 months: by EMI you pay', text: `₹${E12.emi.toLocaleString('en-IN')} a month` }],
    },

    // ════ By loan amount above what 1 kg can raise ════
    {
        // W1-53, RBI Para 16(i) (1 kg of gold ornaments per borrower) and Para 19 (75% above ₹5 lakh):
        // before, "1747.43 g" with no warning; after, a warning that 1 kg of 22K (₹82,44,000 at ₹9,000/g)
        // raises at most 75% = ₹61,83,000.
        tool: TOOL, route: ROUTE, mode: 'By Loan Amount', name: '₹1.5 crore needs more than 1 kg: a warning with the most 1 kg can raise',
        steps: [{ tap: 'By Loan Amount' }, { set: ['Loan Amount Needed', 15000000] }, { set: ['Gold Rate (24K, ₹/g)', RATE24] }],
        see: ['This needs more than 1 kg of gold'],
        expectText: [{ label: 'This needs more than 1 kg of gold', text: `at most ₹${MAX1KG.toLocaleString('en-IN')}` }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Bullet', name: 'switching to Bullet with a 36-month tenure brings it to 12 months',
        steps: [...byWeight(50, '22K'), { tap: '36 months' }, { tap: 'Bullet' }, CALC],
        notSee: ['36 months'],
        expect: [{ label: 'Total Payment', value: B.due, tol: 12 }],
    },

    // ════ Tracker card ════
    {
        tool: TOOL, route: ROUTE, mode: 'EMI + Already paying', name: 'EMI gold loan started 16 May 2026: 6 EMIs paid',
        steps: [...byWeight(50, '22K'), { tap: '12 months' }, { date: ['Loan start date', '2026-05-16'] }],
        expectText: [{ label: 'EMIs paid', text: '6 of 12' }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Bullet + Already paying', name: 'bullet loan with a start date: a note, no EMI figures',
        steps: [...byWeight(50, '22K'), { tap: 'Bullet' }, { date: ['Loan start date', '2026-05-16'] }],
        see: ["Today's position is shown for loans repaid by monthly EMI."],
        notSee: ['EMIs paid'],
    },

    // ════ Save to My Loans: only with the date the loan started ════
    {
        tool: TOOL, route: ROUTE, mode: 'Save to My Loans', name: 'without a start date the screen asks for one instead of saving with today',
        steps: [...byWeight(50, '22K'), CALC],
        see: ['To follow this loan in My Loans, enter the date it started', 'Enter the loan start date', '[button] Save Calculation'],
        notSee: ['[button] Save to My Loans'],
    },

    // ════ A bullet loan in My Loans (saved with its start date) ════
    {
        tool: TOOL, route: ROUTE, mode: 'Bullet → My Loans → details', name: 'a saved bullet loan has no EMI schedule in its details',
        steps: [...byWeight(50, '22K'), { tap: 'Bullet' }, { date: ['Loan start date', '2026-05-16'] }, CALC, { tap: 'Save to My Loans' }, { tap: 'Save' }, { tap: 'View' }, { tap: 'View Details' }],
        see: ['Loan Information'],
        notSee: ['Next EMI Due', 'EMIs Left'],
    },

    // ════ Save Calculation and reopening (?saved=<id>), also after a refresh ════
    {
        tool: TOOL, route: ROUTE, mode: 'Save Calculation', name: 'Save Calculation keeps a plan without a start date; the button then says Saved',
        steps: [...byWeight(50, '22K'), CALC, { tap: 'Save Calculation' }],
        see: ['Saved'],
        notSee: ['[button] Save Calculation'],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-gold-1`, mode: 'By Gold Weight + Bullet', name: 'a saved bullet calculation reopens with its inputs',
        seed: { saved: [{ id: 'qa-gold-1', calculatorId: 'gold-loan', calculatorType: 'Gold Loan Calculator', inputValues: {
            mode: 'byWeight', goldWeight: 60, purity: '22K', goldRate24K: RATE24, repaymentMode: 'bullet', interestRate: 12, tenureMonths: 12,
            processingFeePct: 0.5, valuationCharges: 200, storageMonthly: 100 }, resultValues: { primary: SB.due }, timestamp: 1 }] },
        fields: { 'Gold Weight': 60, 'Gold Rate (24K, ₹/g)': RATE24, 'Interest Rate (% p.a.)': 12 },
        expect: [{ label: 'Amount due at the end', value: SB.due, tol: 12 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-gold-2`, mode: 'By Loan Amount + EMI', name: 'a saved by-amount calculation reopens in By Loan Amount',
        seed: { saved: [{ id: 'qa-gold-2', calculatorId: 'gold-loan', calculatorType: 'Gold Loan Calculator', inputValues: {
            mode: 'byAmount', loanAmountNeeded: 200000, purity: '24K', goldRate24K: RATE24, repaymentMode: 'emi', interestRate: 10, tenureMonths: 24,
            processingFeePct: 0.5, valuationCharges: 200, storageMonthly: 100 }, resultValues: { primary: SE.emi }, timestamp: 1 }] },
        fields: { 'Loan Amount Needed': 200000, 'Gold Rate (24K, ₹/g)': RATE24, 'Interest Rate (% p.a.)': 10 },
        notSee: ['[field] Gold Weight'],
        expect: [{ label: 'Monthly EMI', value: SE.emi }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-gold-h1`, mode: 'By Gold Weight + Interest Only', name: 'a history entry from an older build (no charges) reopens',
        seed: { history: [{ id: 'qa-gold-h1', calculatorId: 'gold-loan', calculatorType: 'Gold Loan Calculator', inputValues: {
            mode: 'byWeight', goldWeight: 40, purity: '22K', goldRate24K: RATE24, interestRate: 11, tenureMonths: 12, repaymentMode: 'interestOnly', loanAmountNeeded: 300000 },
            resultValues: { loanAmount: 1 }, timestamp: 1 }] },
        fields: { 'Gold Weight': 40, 'Interest Rate (% p.a.)': 11 },
        expect: [{ label: 'Monthly Interest', value: H40.monthly }],
    },
];
