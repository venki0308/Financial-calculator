// FD calculator: what each compounding tab promises and its figures, worked out here independently.
// A cumulative FD: the deposit grows at the yearly rate compounded at the chosen frequency
// (quarterly, as Indian banks do, is the default): A = P (1 + r/n)^(n × years), years = months / 12.
//
// TDS rule, checked on the official text (owner's rule, 29 Nov 2026):
//   Income-tax Act 2025 (in force from 1 Apr 2026), s.393(1), Table Sl. No. 5(ii): "Any income by way of
//   interest other than interest on securities" paid by a banking company, a co-operative bank or a post
//   office: "Threshold limit: (a) 1,00,000 in the case of a senior citizen; (b) 50,000 in case of person
//   other than senior citizen", rate "Rates in force" (10%), and by s.393(1)(a) tax is deducted "on the
//   entire amount of such income ... where the amount or aggregate of amounts exceeds the threshold".
//   s.393(6): no deduction if the person gives "a written declaration ... that the tax on such person's
//   estimated total income of the tax year ... shall be nil" (Form 121 from 1 Apr 2026, earlier 15G/15H).
//   Source: The Gazette of India, Income-tax Act 2025, https://egazette.gov.in/WriteReadData/2025/265620.pdf
//   (pages 398 to 401). Worked example: ₹10 lakh at 7% quarterly for 5 years → interest ₹4,14,778, about
//   ₹82,956 a year > ₹50,000, so TDS is 10% of ALL the interest: ₹8,296 a year.
const ROUTE = '/calculator/fixed-deposit';
const TOOL = 'fd';
const TAB = { 4: 'Quarterly', 12: 'Monthly', 1: 'Yearly' };

const maturity = (p, rate, years, n) => p * Math.pow(1 + rate / 100 / n, n * years);
// Real return a year = (1 + the yield a year after compounding) / (1 + inflation) − 1
const realPa = (rate, n, inflation) => ((Math.pow(1 + rate / 100 / n, n) / (1 + inflation / 100)) - 1) * 100;

const fd = (name, p, rate, years, n, { inflation = 5, knownBug } = {}) => {
    const a = maturity(p, rate, years, n);
    const interest = a - p;
    const real = a / Math.pow(1 + inflation / 100, years);
    const c = {
        tool: TOOL, route: ROUTE, mode: TAB[n], name,
        steps: [{ tap: TAB[n] }, { set: ['Deposit Amount', p] }, { set: ['Interest Rate (p.a.)', rate] }, { set: ['Tenure (years)', years] }],
        see: ['Maturity Amount', `${TAB[n]} Compounding`, 'How often interest is added (compounding)'],
        expect: [
            { label: 'Maturity Amount', value: a },
            { label: 'Invested', value: p },
            { label: 'Interest', value: interest },
            // G4-29: both "total" figures say they are for the whole tenure; the yearly real return is its own line
            { label: `Total growth in ${years} years`, value: (a / p - 1) * 100, tol: 0.05 },
            { label: 'Total growth after inflation', value: (real / p - 1) * 100, tol: 0.05 },
            { label: 'Real return a year', value: realPa(rate, n, inflation), tol: 0.05 },
            { label: "Real Value (Today's)", value: real },
        ],
    };
    if (knownBug) c.knownBug = knownBug;
    return c;
};

// TDS case: every year's interest is above ₹50,000, so 10% of all the interest is deducted.
const tdsCase = () => {
    const p = 1000000, rate = 7, years = 5;
    const a = maturity(p, rate, years, 4);
    const interest = a - p;
    const yearly = interest / years;
    return {
        tool: TOOL, route: ROUTE, mode: 'Quarterly', name: 'TDS: ₹10 lakh at 7% for 5 years, interest above ₹50,000 a year',
        steps: [{ tap: 'Quarterly' }, { set: ['Deposit Amount', p] }, { set: ['Interest Rate (p.a.)', rate] }, { set: ['Tenure (years)', years] }],
        // Form 121 replaced 15G/15H for a tax year from 1 Apr 2026: incometax.gov.in, Income Tax Forms FAQ, Q11 and
        // Q14 (https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/%20income%20tax%20forms-faq)
        see: ['TDS at 10% of all the interest', 'If no tax is due on your total income for the year, you can give the bank Form 121 (earlier Form 15G/15H) so that no TDS is cut.'],
        notSee: ['Submit Form 15G/15H to avoid TDS', 'on interest above'],
        expect: [
            { label: 'Maturity Amount', value: a },
            { label: 'TDS at 10%', value: Math.round(yearly * 0.1), tol: 1 },
            { label: 'Net interest after TDS', value: interest - Math.round(yearly * 0.1) * years, tol: 1 },
        ],
    };
};

// A tenure in months: ₹1 lakh for 6 months at 7% quarterly = 1,00,000 × 1.0175^2 = ₹1,03,531 (G4-01: the
// field used to take whole years only and turned 0.5 into 1 year, ₹1,07,186, without a word).
const months = (name, p, rate, m, n, extra = {}) => {
    const a = maturity(p, rate, m / 12, n);
    return {
        tool: TOOL, route: ROUTE, mode: `${TAB[n]}, months`, name,
        steps: [{ tap: TAB[n] }, { tap: 'Months' }, { set: ['Deposit Amount', p] }, { set: ['Interest Rate (p.a.)', rate] }, { set: ['Tenure (months)', m] }],
        expect: [{ label: 'Maturity Amount', value: a }, { label: 'Interest', value: a - p }],
        ...extra,
    };
};

const seedFd = (id, inputValues, extra = {}) => ({ id, calculatorId: 'fd', calculatorType: 'FD Calculator', inputValues, resultValues: { primary: 1 }, timestamp: 1, ...extra });

export default [
    fd('typical: ₹1 lakh for 2 years at 7%, quarterly', 100000, 7, 2, 4),          // ₹1,14,888
    fd('typical: ₹5 lakh for 5 years at 6.5%, monthly', 500000, 6.5, 5, 12),
    fd('very small: ₹1,000 for 1 year at 1%, yearly', 1000, 1, 1, 1),
    fd('very large: ₹1 crore for 20 years at 15%, monthly', 10000000, 15, 20, 12),
    fd('boundary: the longest tenure, 20 years at 7.5%, yearly', 250000, 7.5, 20, 1),
    months('boundary: a 6-month FD (tenure in months)', 100000, 7, 6, 4),
    months('boundary: the shortest tenure, 1 month', 100000, 7, 1, 12),
    months('18 months: ₹10 lakh at 7%, TDS on the yearly interest (W2-23: ₹7,313 a year, ₹10,970 in all)', 1000000, 7, 18, 4, {
        // interest = 10,00,000 × (1.0175^6 − 1) = ₹1,09,702; a year ≈ ₹1,09,702 / 1.5 = ₹73,135 > ₹50,000
        expect: [
            { label: 'Maturity Amount', value: maturity(1000000, 7, 1.5, 4) },
            { label: 'Your interest of about', value: (maturity(1000000, 7, 1.5, 4) - 1000000) / 1.5, tol: 1, within: 0 },
            { label: 'TDS at 10%', value: Math.round((maturity(1000000, 7, 1.5, 4) - 1000000) / 1.5 * 0.1), tol: 1 },
        ],
    }),
    {
        // G4-28: a value outside the field's limits is changed, and the field says so (never silently)
        tool: TOOL, route: ROUTE, mode: 'Quarterly', name: 'range: 0.5 in the years field becomes 1 year with a line saying so',
        steps: [{ set: ['Deposit Amount', 100000] }, { set: ['Interest Rate (p.a.)', 7] }, { set: ['Tenure (years)', 0.5] }],
        see: ['Lowest allowed is 1 years. We used 1 years.'],
        expect: [{ label: 'Maturity Amount', value: maturity(100000, 7, 1, 4) }],
    },
    tdsCase(),
    {
        tool: TOOL, route: ROUTE, mode: 'Quarterly', name: 'TDS: below ₹50,000 a year, no TDS, and the line names the amounts',
        steps: [{ set: ['Deposit Amount', 100000] }, { set: ['Interest Rate (p.a.)', 7] }, { set: ['Tenure (years)', 2] }],
        // interest ₹14,888 over 2 years ≈ ₹7,444 a year, below the ₹50,000 limit
        see: [`No TDS: your interest of about ₹${Math.round((maturity(100000, 7, 2, 4) - 100000) / 2).toLocaleString('en-IN')} a year is below the ₹50,000 limit.`],
        notSee: ['Net interest after TDS'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Quarterly', name: 'TDS line says which annual interest crossed the limit',
        steps: [{ set: ['Deposit Amount', 1000000] }, { set: ['Interest Rate (p.a.)', 7] }, { set: ['Tenure (years)', 5] }],
        see: ['above the ₹50,000 TDS limit'],
        expect: [{ label: 'Your interest of about', value: (maturity(1000000, 7, 5, 4) - 1000000) / 5, tol: 1, within: 0 }],
    },
    {
        // senior citizen: the limit is ₹1,00,000 (s.393(1) Table 5(ii)(a)); ₹15 lakh at 7% for 5 years earns
        // about ₹82,956 × 1.5 = ₹1,24,434 a year > ₹1,00,000
        tool: TOOL, route: ROUTE, mode: 'Quarterly', name: 'TDS: senior citizen limit is ₹1,00,000',
        steps: [{ set: ['Deposit Amount', 1500000] }, { set: ['Interest Rate (p.a.)', 7] }, { set: ['Tenure (years)', 5] }, { tap: 'Senior Citizen (60+)' }],
        see: ['above the ₹1,00,000 TDS limit'],
        expect: [{ label: 'Your interest of about', value: (maturity(1500000, 7, 5, 4) - 1500000) / 5, tol: 1, within: 0 }],
    },
    {
        ...fd('blank deposit falls back to the ₹1,000 minimum, with a line saying so, no NaN', 1000, 6.5, 5, 4),
        steps: [{ set: ['Deposit Amount', ''] }],
        see: ['No number entered. We used ₹1,000, the lowest allowed.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Monthly', name: 'tab opens what its name says',
        steps: [{ tap: 'Monthly' }],
        see: ['Monthly Compounding'], notSee: ['Quarterly Compounding'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Yearly', name: 'tab opens what its name says',
        steps: [{ tap: 'Yearly' }],
        see: ['Yearly Compounding'], notSee: ['Quarterly Compounding'],
    },
    {
        // W2-22 / G4-08: the insight uses the screen's inflation and compounding. 7% quarterly = 7.19% a year;
        // (1.0719 / 1.05 − 1) = 2.1% a year (the old insight said 1.0% from a fixed 6% and "rate − inflation"),
        // and there is no "choose monthly compounding" or "split across banks" advice.
        tool: TOOL, route: ROUTE, mode: 'Smart Insights', name: 'insight: real return a year with the screen\'s inflation and compounding',
        steps: [{ set: ['Deposit Amount', 100000] }, { set: ['Interest Rate (p.a.)', 7] }, { set: ['Tenure (years)', 2] }],
        see: [`After 5% inflation, your money grows about ${realPa(7, 4, 5).toFixed(1)}% a year.`],
        notSee: ['monthly compounding over quarterly', 'splitting across banks', 'Consider diversifying'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Smart Insights', name: 'insight: ₹15 lakh FD gives no "split across banks" advice',
        steps: [{ set: ['Deposit Amount', 1500000] }],
        notSee: ['splitting across banks', 'For FDs above'],
    },
    {
        // G4-27 / W2-25: the What-If starts from the inputs typed above (no change shown before a slider moves),
        // and a rupee figure carries one ₹ sign.
        tool: TOOL, route: ROUTE, mode: 'What-If', name: 'what-if starts from my own inputs',
        steps: [{ set: ['Deposit Amount', 100000] }, { set: ['Interest Rate (p.a.)', 7] }, { set: ['Tenure (years)', 2] }],
        see: ['Adjust the sliders above to see how changes affect your result.'],
        notSee: ['₹ ₹', '₹₹'],
    },
    {
        // Tracker: an FD started on 1 Jan 2020 for 5 years has matured; today's value is the maturity amount
        // (G4-03: periods counted in months as the calculator does, 20 quarters, not 1,827 / 91.25 = 20.02).
        tool: TOOL, route: ROUTE, mode: 'Quarterly', name: 'tracker: matured FD shows the same value as the maturity amount',
        steps: [{ set: ['Deposit Amount', 100000] }, { set: ['Interest Rate (p.a.)', 6.5] }, { set: ['Tenure (years)', 5] }, { date: ['FD Start Date', '2020-01-01'] }],
        expect: [
            { label: 'Maturity Amount', value: maturity(100000, 6.5, 5, 4) },
            { label: 'Value Today', value: maturity(100000, 6.5, 5, 4), tol: 1 },
            { label: 'Interest Earned', value: maturity(100000, 6.5, 5, 4) - 100000, tol: 1 },
        ],
    },
    // Reopening: a saved item and a history entry open with every input, also after a refresh; an entry from
    // an older build (no id, { principal, rate, years, compounding }) still opens.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-fd-1`, mode: 'Monthly, months', name: 'a saved item reopens with its inputs, also after a refresh',
        seed: { saved: [seedFd('qa-fd-1', { mode: 'monthly', principal: 250000, rate: 7.25, tenure: 18, tenureUnit: 'months', inflation: 4, senior: false })] },
        see: ['Monthly Compounding'],
        fields: { 'Deposit Amount': 250000, 'Interest Rate (p.a.)': 7.25, 'Tenure (months)': 18, 'Assumed Inflation (p.a.)': 4 },
        expect: [{ label: 'Maturity Amount', value: maturity(250000, 7.25, 1.5, 12) }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-fd-h1`, mode: 'Yearly', name: 'a history entry reopens with its inputs',
        seed: { history: [seedFd('qa-fd-h1', { mode: 'yearly', principal: 400000, rate: 6, tenure: 3, tenureUnit: 'years', inflation: 5, senior: true })] },
        // senior: true sets the ₹1,00,000 limit: ₹4 lakh at 6% yearly earns about ₹25,464 a year, below it
        see: ['Yearly Compounding', 'below the ₹1,00,000 limit'],
        fields: { 'Deposit Amount': 400000, 'Interest Rate (p.a.)': 6, 'Tenure (years)': 3 },
        expect: [{ label: 'Maturity Amount', value: maturity(400000, 6, 3, 1) }],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-fd-old`, mode: 'Yearly', name: 'a save from an older build (no id) still opens with its inputs',
        seed: { saved: [{ id: 'qa-fd-old', calculatorType: 'FD Calculator', inputValues: { principal: 300000, rate: 6.8, years: 3, compounding: 1 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        see: ['Yearly Compounding'],
        fields: { 'Deposit Amount': 300000, 'Interest Rate (p.a.)': 6.8, 'Tenure (years)': 3 },
        expect: [{ label: 'Maturity Amount', value: maturity(300000, 6.8, 3, 1) }],
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'the Saved screen names the compounding in words',
        seed: { saved: [seedFd('qa-fd-2', { mode: 'monthly', principal: 250000, rate: 7.25, tenure: 18, tenureUnit: 'months', inflation: 4, senior: false }, { labels: { principal: 'fd.depositAmount', rate: 'fd.interestRate', tenure: 'fd.tenureMonths' } })] },
        steps: [{ tap: 'Fixed Deposit' }],
        see: ['Monthly', 'Tenure (months)'], notSee: ['tenureUnit'],
    },
];
