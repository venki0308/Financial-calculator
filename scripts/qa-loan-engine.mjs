// ═══════════════════════════════════════════════════════════════
// LOAN STATUS ENGINE QA
// Verifies live loan tracker calculations against PNB Home Loan example.
// ═══════════════════════════════════════════════════════════════

let pass = 0, fail = 0;
const failures = [];
function check(label, expected, actual, tolerance = 1) {
  const ok = Math.abs(expected - actual) <= tolerance;
  if (ok) {
    pass++;
    console.log(`  \u2713 ${label}: ${actual.toFixed(2)} (expected ${expected} ±${tolerance})`);
  } else {
    fail++;
    failures.push(`${label}: expected ${expected}, got ${actual}`);
    console.log(`  \u2717 ${label}: expected ${expected}, got ${actual}`);
  }
}

// PNB Home Loan: ₹22L @ 9.40% for 180 months, disbursed 09-May-2024
// EMI = ₹22,841 (per spec)
const profile = {
  loanAmount: 2200000,
  annualRate: 9.40,
  tenureMonths: 180,
  emiAmount: 22841,
  disbursementDate: '2024-05-09',
  emiDueDay: 5,
  loanType: 'floating',
};

// As of today (let's assume 2026-04-07)
const TODAY = new Date('2026-04-07T00:00:00');

console.log('\n═══════════════════════════════════════════════════════════════');
console.log('  LOAN STATUS ENGINE QA');
console.log('  PNB Home Loan: ₹22L @ 9.40% × 180 months');
console.log(`  Disbursed: ${profile.disbursementDate}`);
console.log(`  Today: ${TODAY.toISOString().split('T')[0]}`);
console.log('═══════════════════════════════════════════════════════════════\n');

// Replicate loanStatusEngine.ts logic
const monthlyRate = profile.annualRate / 12 / 100;
const dailyRate = profile.annualRate / 365 / 100;

// Generate EMI dates
const emiDates = [];
const disbDate = new Date(profile.disbursementDate);
for (let i = 0; i < profile.tenureMonths; i++) {
  const d = new Date(disbDate.getFullYear(), disbDate.getMonth() + 1 + i, 1);
  const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(profile.emiDueDay, maxDay));
  emiDates.push(d);
}

// EMIs paid
let emisPaid = 0;
let lastEmiDate = disbDate;
for (let i = 0; i < emiDates.length; i++) {
  if (emiDates[i] <= TODAY) {
    emisPaid = i + 1;
    lastEmiDate = emiDates[i];
  }
}

console.log('EMI dates calculated. First:', emiDates[0].toISOString().split('T')[0], 'Last:', emiDates[emiDates.length - 1].toISOString().split('T')[0]);

// Disbursed May 9, 2024. First EMI = June 5, 2024.
// As of April 7, 2026: Jun 2024 → April 2026 = 23 EMIs paid (Jun 2024..Apr 2026 inclusive)
// Actually: Jun 2024 = 1, Jul 2024 = 2 ... Apr 2026 = 23
check('EMIs paid', 23, emisPaid, 1);
check('EMIs remaining', 180 - 23, 180 - emisPaid, 1);

// Amortize
let balance = profile.loanAmount;
let interestPaid = 0;
for (let i = 0; i < emisPaid; i++) {
  const interestPart = balance * monthlyRate;
  const principalPart = profile.emiAmount - interestPart;
  interestPaid += interestPart;
  balance -= principalPart;
}
console.log(`\n  Principal outstanding: ₹${Math.round(balance).toLocaleString('en-IN')}`);
console.log(`  Interest paid so far:  ₹${Math.round(interestPaid).toLocaleString('en-IN')}`);
console.log(`  Principal paid so far: ₹${Math.round(profile.loanAmount - balance).toLocaleString('en-IN')}`);

// Reasonableness checks
const principalPaidPct = (profile.loanAmount - balance) / profile.loanAmount * 100;
console.log(`  % principal paid:      ${principalPaidPct.toFixed(2)}%`);

// After 23 of 180 EMIs (12.8%), we expect ~5-6% principal paid (front-loaded interest)
check('Principal paid is reasonable (3%-9% of total)', 6, principalPaidPct, 4);
check('Outstanding > 90% of original', 1, balance / profile.loanAmount, 0.1);

// Daily interest
const dailyInterest = balance * dailyRate;
console.log(`  Daily interest accrual: ₹${Math.round(dailyInterest).toLocaleString('en-IN')}`);
check('Daily interest in expected range (₹400-₹700)', 530, dailyInterest, 100);

// Foreclosure (floating rate)
const foreclosureCharge = profile.loanType === 'fixed' ? balance * 0.03 : 0;
check('Foreclosure charge for floating rate = 0', 0, foreclosureCharge, 0);

// ── The tracker (src/utils/loanStatusEngine.ts) equals the amortisation schedule ──
// For the same inputs, on any day, the tracker card's EMIs paid, principal paid, interest paid and
// outstanding balance must be the schedule's own row (calculateReducingEMI → schedule), to the paisa.
{
  const { buildSync } = await import('esbuild');
  const load = async (entry) => {
    const out = buildSync({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error' });
    return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  };
  const engine = await load('src/utils/loanStatusEngine.ts');
  const calc = await load('src/utils/calculations.ts');
  const same = (label, a, b) => check(label, a, b, 0.011);
  const yes = (label, ok, detail = '') => { if (ok) { pass++; console.log(`  ✓ ${label}`); } else { fail++; failures.push(`${label} ${detail}`); console.log(`  ✗ ${label} ${detail}`); } };
  const LOANS = [
    { name: 'home ₹30L 8.75% 240m', P: 3000000, rate: 8.75, n: 240 },
    { name: 'car ₹8L 9.2% 60m', P: 800000, rate: 9.2, n: 60 },
    { name: 'two-wheeler ₹90,000 12% 24m', P: 90000, rate: 12, n: 24 },
  ];
  const START = '2024-05-09', DUE = 5;
  // EMI k falls on the 5th of the k-th month after May 2024: k=1 → 5 Jun 2024.
  const emiDate = (k) => new Date(2024, 4 + k, DUE);
  const dayBefore = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
  console.log('\n  Tracker = amortisation schedule (real engine, fixed dates)');
  for (const L of LOANS) {
    const r = calc.calculateReducingEMI(L.P, L.rate, L.n);
    const profile = { loanAmount: L.P, annualRate: L.rate, tenureMonths: L.n, emiAmount: r.emi, disbursementDate: START, emiDueDay: DUE, loanType: 'floating' };
    const mid = Math.floor(L.n / 2);
    const CASES = [
      ['start date is today', new Date(2024, 4, 9), 0],
      ['one month after the start (first EMI paid)', new Date(2024, 5, 9), 1],
      ['the day before the first EMI', dayBefore(emiDate(1)), 0],
      ['mid-loan, on an EMI day', emiDate(mid), mid],
      ['mid-loan, the day before an EMI', dayBefore(emiDate(mid + 1)), mid],
      ['final month (one EMI left)', dayBefore(emiDate(L.n)), L.n - 1],
      ['on the last EMI day (closed)', emiDate(L.n), L.n],
      ['a year after closure', new Date(emiDate(L.n).getFullYear() + 1, 0, 15), L.n],
    ];
    for (const [label, today, k] of CASES) {
      const s = engine.calculateLiveLoanStatus(profile, today);
      const row = k > 0 ? r.schedule[k - 1] : { cumulativePrincipal: 0, cumulativeInterest: 0, closingBalance: L.P };
      const paidSum = r.schedule.slice(0, k).reduce((a, x) => a + x.emi, 0);
      yes(`${L.name}, ${label}: EMIs paid ${k} of ${L.n}, ${L.n - k} left`, s.emisPaid === k && s.emisRemaining === L.n - k, `got ${s.emisPaid}/${s.emisRemaining}`);
      same(`   principal paid = schedule row ${k}`, row.cumulativePrincipal, s.principalPaidSoFar);
      same(`   interest paid = schedule row ${k}`, row.cumulativeInterest, s.interestPaidSoFar);
      same(`   outstanding balance = schedule row ${k}`, row.closingBalance, s.principalOutstanding);
      check(`   total paid = sum of the schedule's EMIs`, paidSum, s.totalPaidSoFar, 1);
      yes(`   closed flag ${k === L.n}`, s.loanFullyPaid === (k === L.n) && s.loanNotStarted === false);
    }
    const last = engine.calculateLiveLoanStatus(profile, new Date(2024, 4, 9));
    yes(`${L.name}: expected closing month = month of EMI ${L.n}`, last.closingDate === `${emiDate(L.n).getFullYear()}-${String(emiDate(L.n).getMonth() + 1).padStart(2, '0')}-05`, last.closingDate);
    const future = engine.calculateLiveLoanStatus(profile, new Date(2024, 4, 8));
    yes(`${L.name}: a start date in the future gives "not started", never a figure`, future.loanNotStarted === true && future.emisPaid === 0 && future.principalPaidSoFar === 0);
  }
  // Flat-rate loan: every EMI repays the same principal and interest.
  const flat = calc.calculateFlatEMI(500000, 10, 36);
  const fp = { loanAmount: 500000, annualRate: 10, tenureMonths: 36, emiAmount: flat.emi, disbursementDate: START, emiDueDay: DUE, loanType: 'fixed', method: 'flat' };
  const fs12 = engine.calculateLiveLoanStatus(fp, emiDate(12));
  check('flat ₹5L 10% 36m after 12 EMIs: principal paid = one third', 500000 / 3, fs12.principalPaidSoFar, 0.01);
  check('flat: interest paid = one third of the total interest', (flat.emi * 36 - 500000) / 3, fs12.interestPaidSoFar, 0.01);
  check('flat: outstanding = two thirds of the loan', 500000 * 2 / 3, fs12.principalOutstanding, 0.01);
  // Education loan with a course + grace period (EMICalculator): ₹10,00,000 at 10.5% taken 9 May 2024,
  // 36 months of study and grace, then 84 EMIs. The study interest is simple interest added when repayment
  // starts: 10,00,000 × 10.5% × 3 = ₹3,15,000, so the EMIs repay ₹13,15,000. The screen hands the engine
  // the loan from the repayment start (9 May 2027): first EMI 5 Jun 2027, the 84th 5 May 2034.
  {
    const studyInterest = Math.round(1000000 * 10.5 / 100 * 36 / 12);
    const amount = 1000000 + studyInterest;
    const r = calc.calculateReducingEMI(amount, 10.5, 84);
    const ep = { loanAmount: amount, annualRate: 10.5, tenureMonths: 84, emiAmount: r.emi, disbursementDate: '2027-05-09', emiDueDay: DUE, loanType: 'fixed' };
    yes('education loan, study period: interest for 36 months is ₹3,15,000', studyInterest === 315000, String(studyInterest));
    const during = engine.calculateLiveLoanStatus(ep, new Date(2026, 10, 16));
    yes('   during the study period (16 Nov 2026): "not started", no EMI figures', during.loanNotStarted === true && during.emisPaid === 0 && during.principalPaidSoFar === 0);
    const after12 = engine.calculateLiveLoanStatus(ep, new Date(2028, 4, 5));
    yes('   12 EMIs paid by 5 May 2028', after12.emisPaid === 12, String(after12.emisPaid));
    same('   outstanding after 12 EMIs = schedule row 12 of the ₹13,15,000 loan', r.schedule[11].closingBalance, after12.principalOutstanding);
    yes('   last EMI on 5 May 2034', after12.closingDate === '2034-05-05', after12.closingDate);
  }
  // A bad profile never throws.
  const bad = engine.calculateLiveLoanStatus({ loanAmount: 0, annualRate: 9, tenureMonths: 0, emiAmount: 0, disbursementDate: 'not-a-date', emiDueDay: 5, loanType: 'floating' }, new Date(2026, 0, 1));
  yes('an unusable profile (zero amount, bad date) returns "not started" instead of throwing', bad.loanNotStarted === true && bad.closingDate === '');
}

// ── Final ──
console.log('\n═══════════════════════════════════════════════════════════════');
console.log(`  RESULTS: ${pass} passed, ${fail} failed`);
console.log('═══════════════════════════════════════════════════════════════');
if (fail > 0) {
  console.log('\nFAILURES:');
  failures.forEach(f => console.log(`  - ${f}`));
  process.exit(1);
}
process.exit(0);