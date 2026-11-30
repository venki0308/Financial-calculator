// PPF calculator, worked out here independently.
// Deposits land at the start of their month (before the 5th); each month earns rate/12 on the balance;
// the year's interest is credited at the end of the year (31 March). ₹500 to ₹1,50,000 a year,
// 15 years, extendable in 5-year blocks. Rate: the Government's notified rate (public/config.json → ppf 7.1).
//
// Rules checked on the official scheme text, Public Provident Fund Scheme 2019 (G.S.R. 915(E), 12.12.2019,
// amended G.S.R. 290(E), 5.5.2020), https://www.nsiindia.gov.in/writereaddata/SchemeRules/PublicProvidentFundSchemeRule.pdf :
//   para 3(1)(f) "year" means the financial year;
//   para 4(1) not less than ₹500 and not more than ₹1,50,000 in a year, in multiples of ₹50;
//   para 5(1) opened with at least ₹500, then any sum in multiples of ₹50 (so ₹50 a month is allowed:
//             12 × ₹50 = ₹600 a year);
//   para 8(1) loan after one year from the end of the year of the first deposit and before five years
//             from it (years 3 to 6), up to 25% of the balance at the end of the second year before the
//             year the loan is asked for (in year 3: the end of year 1);
//   para 10(1) withdrawal after five years from the end of the year of opening (year 7 on), once a year,
//             up to 50% of the lower of the balance at the end of the fourth year before, or of the year before.
//   paras 11(1), 12(1) the account matures "on the expiry of fifteen years from the end of the year in which the account
//             was opened": opened 1 Jun 2024 (FY 2024-25) → matures 1 Apr 2040, 16 financial years in all (G4-N1;
//             before, the tracker said 1 Jun 2039). Year 1 = the financial year of opening; it earns interest from the
//             opening month (the next month if opened after the 5th) to March: opened 1 Jun → 10 months.
const ROUTE = '/calculator/ppf';
const TOOL = 'ppf';
const GOVT_RATE = 7.1;
const FACTOR = { Monthly: 12, Quarterly: 4, 'Half-Yearly': 2, Yearly: 1 };
const PER = { Monthly: 'Month', Quarterly: 'Quarter', 'Half-Yearly': 'Half-Year', Yearly: 'Year' };
const inr = (v) => `₹${Math.round(v).toLocaleString('en-IN')}`;

const ppf = (perPeriod, freq, rate, years) => {
    const k = FACTOR[freq];
    const annual = Math.min(perPeriod * k, 150000);
    const dep = annual / k;
    const gap = 12 / k;
    let bal = 0;
    for (let y = 1; y <= years; y++) {
        let int = 0;
        for (let m = 0; m < 12; m++) { if (m % gap === 0) bal += dep; int += bal * rate / 1200; }
        bal += int;
    }
    return { maturity: bal, invested: annual * years, annual };
};
// Balance at the end of each financial year: the year's deposit at its start, interest rate/12 a month for the
// months of that year (year 1: from the opening month to March), credited on 31 March.
const yearEnds = (yearly, rate, n, firstMonths = 12) => {
    const out = [0];
    let bal = 0;
    for (let y = 1; y <= n; y++) { bal += yearly; bal += bal * rate / 1200 * (y === 1 ? firstMonths : 12); out.push(bal); }
    return out;
};
const caseFor = (name, perPeriod, freq, rate, years, extra = {}) => {
    const r = ppf(perPeriod, freq, rate, years);
    return {
        tool: TOOL, route: ROUTE, mode: freq, name,
        steps: [{ tap: freq }, { set: [`Amount per ${PER[freq]}`, perPeriod] }, { set: ['Interest Rate', rate] }, { set: ['Investment Period', years] }],
        expect: [
            { label: 'Maturity Value', value: r.maturity, tol: 2 },
            { label: 'Total Invested', value: r.invested },
            { label: 'Interest Earned', value: r.maturity - r.invested, tol: 2 },
            { label: 'Annual Contribution', value: r.annual },
        ],
        ...extra,
    };
};
const tracker = (name, opened, extra) => ({
    tool: TOOL, route: ROUTE, mode: 'Tracker', name,
    steps: [{ tap: 'Yearly' }, { set: ['Amount per Year', 150000] }, { set: ['Interest Rate', GOVT_RATE] }, { date: ['Account Opening Date', opened] }],
    ...extra,
});
const Y = yearEnds(150000, GOVT_RATE, 16, 10);   // the tracker cases open on 1 June: year 1 has 10 months

// G4-N1-calc (owner, 30 Nov 2026): with an opening date the calculator counts financial years like the tracker.
// Independent month-by-month model: the financial year runs April (0) to March (11); year 1 starts in the opening
// month, the first deposit on the opening date, then one every 12 / perYear months of the year; each month earns
// rate/12 on the balance (the opening month only when opened by the 5th); interest is credited on 31 March.
// Opened 1 Jun 2024, ₹1.5 lakh a year at 7.1%, 15-year period = 16 financial years: ₹45,12,736, matures 1 Apr 2040.
const ppfFy = (perDeposit, perYear, rate, openMonth /* 0 = Jan */, openDay, fyCount) => {
    const openM = (openMonth + 9) % 12, gap = 12 / perYear;
    let bal = 0, dep = 0;
    for (let y = 1; y <= fyCount; y++) {
        let int = 0;
        for (let m = 0; m < 12; m++) {
            if (y === 1 && m < openM) continue;
            if ((y === 1 ? m - openM : m) % gap === 0) { bal += perDeposit; dep += perDeposit; }
            if (!(y === 1 && m === openM && openDay > 5)) int += bal * rate / 1200;
        }
        bal += int;
    }
    return { maturity: bal, invested: dep };
};
const withDate = (name, freq, perPeriod, opened, extra = {}) => {
    const [, mm, dd] = opened.split('-').map(Number);
    const k = FACTOR[freq];
    const r = ppfFy(Math.min(perPeriod * k, 150000) / k, k, GOVT_RATE, mm - 1, dd, 16);
    return {
        tool: TOOL, route: ROUTE, mode: `${freq}, with opening date`, name,
        steps: [{ tap: freq }, { set: [`Amount per ${PER[freq]}`, perPeriod] }, { set: ['Interest Rate', GOVT_RATE] }, { set: ['Investment Period', 15] }, { date: ['Account Opening Date', opened] }],
        expect: [
            { label: 'Maturity Value', value: r.maturity, tol: 2 },
            { label: 'Total Invested', value: r.invested, tol: 1 },
            { label: 'Interest Earned', value: r.maturity - r.invested, tol: 2, at: 1 },
        ],
        notSee: ['Enter the opening date to see your exact figures.'],
        ...extra,
    };
};

export default [
    // Without a date: unchanged, 15 yearly deposits (₹40,68,209), and the line that says what is counted.
    {
        ...caseFor('no opening date: 15 yearly deposits as before, with the line about 16 financial years', 150000, 'Yearly', GOVT_RATE, 15),
        see: ['An account opened during the year runs 16 financial years. Enter the opening date to see your exact figures.'],
    },
    // With a date: before, ₹40,68,209 (15 deposits) above a tracker that counted 16 financial years; after, ₹45,12,736.
    withDate('with an opening date: the calculator counts the same 16 financial years as the tracker (₹45,12,736)', 'Yearly', 150000, '2024-06-01', {
        see: ['From your opening date: 16 financial years, maturing on 1 Apr 2040.', 'Matures on 1 Apr 2040, 15 full financial years after the year you opened it.'],
    }),
    // Monthly from 1 Jun 2024: year 1 has 10 deposits (June to March), then 12 a year.
    withDate('with an opening date, monthly ₹12,500: year 1 has deposits only from June to March', 'Monthly', 12500, '2024-06-01'),
    // Opened after the 5th (15 Mar 2011): the opening month earns no interest; matured 1 Apr 2026.
    withDate('with an opening date after the 5th of March 2011: 16 deposits, matured 1 Apr 2026', 'Yearly', 150000, '2011-03-15', {
        see: ['From your opening date: 16 financial years, maturing on 1 Apr 2026.'],
    }),
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ppf-date`, mode: 'Yearly, with opening date', name: 'a save with an opening date reopens on the financial-year figures, also after a refresh',
        seed: { saved: [{ id: 'qa-ppf-date', calculatorId: 'ppf', calculatorType: 'PPF Calculator', inputValues: { mode: 'yearly', deposit: 150000, rate: GOVT_RATE, years: 15, openingDate: '2024-06-01' }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Amount per Year': 150000, 'Interest Rate': GOVT_RATE, 'Investment Period': 15 },
        expect: [{ label: 'Maturity Value', value: ppfFy(150000, 1, GOVT_RATE, 5, 1, 16).maturity, tol: 2 }],
        see: ['From your opening date: 16 financial years, maturing on 1 Apr 2040.'],
        reload: true,
    },
    caseFor('typical: ₹1.5 lakh a year at 7.1% for 15 years (₹40,68,209)', 150000, 'Yearly', GOVT_RATE, 15),
    caseFor('very small: the ₹500 yearly minimum for 15 years', 500, 'Yearly', GOVT_RATE, 15),
    caseFor('monthly: ₹12,500 a month (the ₹1.5 lakh cap) for 15 years', 12500, 'Monthly', GOVT_RATE, 15),
    caseFor('quarterly: ₹10,000 a quarter for 15 years', 10000, 'Quarterly', GOVT_RATE, 15),
    caseFor('extension: ₹1.5 lakh a year for 20 years (one 5-year block)', 150000, 'Yearly', GOVT_RATE, 20),
    caseFor('very large: ₹1.5 lakh a year for 50 years', 150000, 'Yearly', GOVT_RATE, 50),
    // G4-22: para 4(1)/5(1) allow ₹50 a month (₹600 a year). Before: the field's minimum was ₹500 per
    // instalment, so ₹50 a month became ₹500 a month (₹6,000 a year). After: ₹50 a month stays ₹50.
    {
        ...caseFor('minimum: ₹50 a month is allowed (₹600 a year), not raised to ₹500 a month', 50, 'Monthly', GOVT_RATE, 15),
        fields: { 'Amount per Month': 50 },
    },
    caseFor('minimum: ₹150 a quarter (₹600 a year)', 150, 'Quarterly', GOVT_RATE, 15),
    {
        ...caseFor('cap: ₹20,000 a month is held to ₹12,500 (₹1.5 lakh a year)', 12500, 'Monthly', GOVT_RATE, 15),
        steps: [{ tap: 'Monthly' }, { set: ['Amount per Month', 20000] }, { set: ['Interest Rate', GOVT_RATE] }, { set: ['Investment Period', 15] }],
    },
    {
        ...caseFor('blank amount falls back to the ₹500 minimum, no NaN', 500, 'Yearly', GOVT_RATE, 15),
        steps: [{ tap: 'Yearly' }, { set: ['Amount per Year', ''] }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Yearly', name: 'default rate is the Government rate from the live rates (7.1%)',
        steps: [],
        see: [`[field] Interest Rate = ${GOVT_RATE}`, `Current govt. rate: ${GOVT_RATE}% p.a.`],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Monthly', name: 'amount field names its period (per month)',
        steps: [{ tap: 'Monthly' }],
        see: ['[field] Amount per Month', '₹50 to ₹12,500 each time'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Quarterly', name: 'amount field names its period (per quarter)',
        steps: [{ tap: 'Quarterly' }],
        see: ['[field] Amount per Quarter', '₹150 to ₹37,500 each time'],
    },
    // G4-23 (para 8(1)). Opened 1 Jun 2024, ₹1.5 lakh a year: on 16 Nov 2026 the account is in year 3.
    // Before: "No withdrawal or loan facility available yet" (the app waited for 3 completed years).
    // After: loan up to 25% of the year-1 closing balance; year 1 (FY 2024-25, June to March) earns 10 months:
    // ₹1,50,000 × (1 + 7.1% × 10/12) = ₹1,58,875, 25% = ₹39,719.
    tracker('tracker: in year 3 the loan is available, not "not yet"', '2024-06-01', {
        see: ['Year 3 of 16'],
        notSee: ['No withdrawal or loan facility available yet'],
        expect: [{ label: 'You can take a loan of up to about', value: Y[1] * 0.25, tol: 1, within: 0 }],
        expectText: [{ label: 'You can take a loan of up to about', text: 'end of year 1' }],
    }),
    // Opened 1 Jun 2022: year 5 on 16 Nov 2026. Before: 25% of the year-2 balance (₹83,177).
    // After: 25% of the year-3 balance, the second year before year 5 (₹1,29,245).
    tracker('tracker: in year 5 the loan limit is 25% of the year-3 balance', '2022-06-01', {
        see: ['Year 5 of 16'],
        expect: [{ label: 'You can take a loan of up to about', value: Y[3] * 0.25, tol: 1, within: 0 }],
        expectText: [{ label: 'You can take a loan of up to about', text: 'end of year 3' }],
    }),
    // Opened 1 Jun 2018: year 9 on 16 Nov 2026 (para 10(1)). Before: 50% of the year-4 balance.
    // After: 50% of the lower of the year-5 (fourth year before) and year-8 (year before) balances = year 5.
    tracker('tracker: in year 9 the withdrawal limit is half of the year-5 balance', '2018-06-01', {
        see: ['Year 9 of 16'],
        expect: [{ label: 'You can withdraw up to about', value: Math.min(Y[5], Y[8]) * 0.5, tol: 1, within: 0 }],
        expectText: [{ label: 'You can withdraw up to about', text: 'end of year 5' }],
    }),
    // G4-N1 (paras 11(1), 12(1)): opened 1 Jun 2024 in FY 2024-25 → matures 1 Apr 2040 (was 1 Jun 2039).
    tracker('tracker: maturity is 1 April, 15 full financial years after the year of opening', '2024-06-01', {
        see: ['Matures on 1 Apr 2040, 15 full financial years after the year you opened it.'],
        notSee: ['Jun 2039'],
        expectText: [{ label: 'Maturity Date', text: '1 Apr 2040' }],
    }),
    // Opened 15 Mar 2011 (FY 2010-11, after the 5th: no interest month in year 1): matured on 1 Apr 2026, 16 deposits.
    tracker('tracker: an account opened in March 2011 matured on 1 Apr 2026', '2011-03-15', {
        see: ['Your PPF has matured!'],
        expectText: [{ label: 'Maturity Date', text: '1 Apr 2026' }],
        expect: [{ label: 'Deposited', value: 150000 * 16 }],
    }),
    // Opened 1 Jun 2025: year 2, nothing yet.
    tracker('tracker: in year 2 neither a loan nor a withdrawal is open yet', '2025-06-01', {
        see: ['Year 2 of 16', 'No withdrawal or loan facility available yet'],
        notSee: ['You can take a loan', 'You can withdraw'],
    }),
    // Reopening: every input comes back, in its own frequency, also after a refresh.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ppf-1`, mode: 'Monthly', name: 'a saved item reopens in Monthly with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-ppf-1', calculatorId: 'ppf', calculatorType: 'PPF Calculator', inputValues: { mode: 'monthly', deposit: 5000, rate: 7.1, years: 20 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Amount per Month': 5000, 'Interest Rate': 7.1, 'Investment Period': 20 },
        expect: [{ label: 'Maturity Value', value: ppf(5000, 'Monthly', 7.1, 20).maturity, tol: 2 }, { label: 'Annual Contribution', value: 60000 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ppf-h1`, mode: 'Half-Yearly', name: 'a history entry reopens in Half-Yearly',
        seed: { history: [{ id: 'qa-ppf-h1', calculatorId: 'ppf', calculatorType: 'PPF Calculator', inputValues: { mode: 'half-yearly', deposit: 40000, rate: 7.1, years: 15 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Amount per Half-Year': 40000, 'Investment Period': 15 },
        expect: [{ label: 'Maturity Value', value: ppf(40000, 'Half-Yearly', 7.1, 15).maturity, tol: 2 }],
    },
    {
        // Saves before 29 Nov 2026: { annualContribution, rate, years, frequency }, no id.
        tool: TOOL, route: `${ROUTE}?saved=qa-ppf-old`, mode: 'Quarterly', name: 'a save from an older build still opens with its inputs',
        seed: { saved: [{ id: 'qa-ppf-old', calculatorType: 'PPF Calculator', inputValues: { annualContribution: 120000, rate: 7.1, years: 15, frequency: 'quarterly' }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Amount per Quarter': 30000, 'Investment Period': 15 },
        expect: [{ label: 'Annual Contribution', value: 120000 }],
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'the Saved screen names the frequency and the inputs as the screen does',
        seed: { saved: [{ id: 'qa-ppf-2', calculatorId: 'ppf', calculatorType: 'PPF Calculator', labels: { deposit: 'ppf.amountPerPeriod', rate: 'ppf.interestRate', years: 'ppf.investmentPeriod', primary: 'ppf.maturityValue' }, inputValues: { mode: 'quarterly', deposit: 10000, rate: 7.1, years: 15 }, resultValues: { primary: 1084936 }, timestamp: 1 }] },
        steps: [{ tap: 'PPF' }],
        see: ['Quarterly', 'Amount per Period'],
        notSee: ['quarterly ·'],
    },
];
