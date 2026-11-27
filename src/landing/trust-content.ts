/**
 * Content of the trust pages (/how-we-calculate, /updates). Entity facts come from content.ts
 * (PUBLISHER, SUPPORT_EMAIL) so they are the same everywhere on the site and in the JSON-LD.
 * Every method below names the app function the website itself calls, so the description and
 * the figures on the pages cannot drift apart.
 */
export interface Method { area: string; how: string; fn: string; checked: string }

/** How each kind of figure is computed (app function in src/utils, audit that re-checks it). */
export const METHODS: readonly Method[] = [
    { area: 'Loan EMI and schedules', how: 'Reducing balance: EMI = P × r × (1 + r)^n ÷ ((1 + r)^n − 1), with r the yearly rate ÷ 12 and n the months; the EMI is rounded up to the next rupee and the last instalment clears the balance.', fn: 'calculateReducingEMI, calculateAdvancedMortgage', checked: 'qa-calculators, qa-loan-engine' },
    { area: 'SIP, step-up SIP, lump sum', how: 'Monthly SIP paid at the start of each month, compounded monthly at the assumed yearly return ÷ 12; a lump sum compounds yearly. Returns are assumptions, never promises.', fn: 'calculateSIP, calculateCompoundInterest', checked: 'qa-calculators, qa-feature-pages' },
    { area: 'Income tax (FY 2026-27, tax year 2026-27)', how: 'Income-tax Act, 2025 and Finance Act, 2026: slabs of both regimes, standard deduction, rebate under section 156 with marginal relief, surcharge with marginal relief, then 4% health and education cess.', fn: 'compareSalaryTax', checked: 'qa-calculators (3,184 cases against an independent re-implementation)' },
    { area: 'Post Office and small-savings schemes', how: 'The interest rule of each scheme as notified (e.g. a Time Deposit compounds quarterly within the year and pays out yearly), at the rate the Government notifies for the quarter.', fn: 'calculatePOTD and the scheme formulas; rates in SMALL_SAVINGS', checked: 'qa-calculators, qa-feature-pages' },
    { area: 'Credit cards', how: 'Daily-balance interest (balance × yearly rate ÷ 365 × days) with 18% GST on the interest; payoff plans month by month.', fn: 'getTrueCost, getPayoffMonths, getTotalInterest', checked: 'qa-feature-pages' },
    { area: 'Gold loans', how: 'Gold value = weight × 24K rate × purity; the largest loan is the one RBI allows for the loan’s own size (85% up to ₹2.5 lakh, 80% up to ₹5 lakh, 75% above), in whole rupees rounded down.', fn: 'goldLoanMaxLoan, goldValueForLoan', checked: 'qa-calculators' },
];

/** The steps every page goes through before it is published. */
export const PROCESS: readonly string[] = [
    'Every number on a page is computed when the page is built, by the same functions the FinCalix app runs on your phone. Nothing is typed in by hand.',
    'Every rule, rate, limit and date is checked against the official source (the Act or notification, RBI, India Post and the National Savings Institute, EPFO, PFRDA, IRDAI, CBIC, the scheme’s own portal) and the page links to it with the date it was checked.',
    'Independent checks re-implement each formula a different way and compare the results over thousands of inputs; the site is not published if any check fails.',
    'Where the app and the official rule disagree, the shared function is corrected for both the app and the website, and the change is listed on the updates page.',
    'Rates are reviewed every quarter when the Government notifies small-savings rates, tax rules after every Budget, and scheme pages show the date they were last verified.',
    'No bank or lender is named and no bank interest rate is quoted, because such figures go out of date quickly. Loan, deposit and card calculators ask for the rate in your own offer, receipt or statement; a rate inside a worked example is only an example.',
];

export interface Update { date: string; title: string; items: string[] }

/** Dated change log (newest first). Only changes that affect what readers see. */
export const UPDATES: readonly Update[] = [
    {
        date: '2026-11-28',
        title: 'Easier to read in dark and light',
        items: [
            'Every screen of the app was checked in the dark and the light theme. Text, icons, placeholders and chart labels now meet the WCAG AA contrast level in both, including coloured amounts, buttons and result cards.',
            'Charts use one pair of colours everywhere: blue for the amount you borrow or invest, amber for interest, green for market returns. The pair stays distinguishable for colour-blind readers.',
            'Large system text (1.3 times) and long Telugu labels no longer cut off or overlap; the bottom tabs always fit. Buttons and links have a touch area of at least 48 by 48.',
            'Back now closes an open sheet or calendar first, back arrows return to where you came from, and search finds a tool by its name first.',
        ],
    },
    {
        date: '2026-11-27',
        title: 'Bank names and bank rates removed; loan tracker easier to find',
        items: [
            'In the app, every loan calculator now has an “Already paying this loan?” card right under Loan Tenure. Enter the date the loan started to see EMIs paid, principal and interest paid, the outstanding balance, EMIs left and the expected closing month. The figures are the same as the repayment schedule for the same inputs.',
            'Savings and investment calculators have the same card: “Already investing?” shows today’s value from your start date.',
            'The privacy policy lists one more usage event: that the tracker card was used, with the calculator’s name only. No date and no amount is sent.',
            'Bank names and bank interest rates have been removed from the app and from this website, because they go out of date quickly. The loan, deposit and card calculators now ask you to enter the rate in your own loan offer, deposit receipt or card statement.',
            'Rates that the Government notifies, such as PPF, Sukanya Samriddhi and Post Office rates, stay, each with its official source and the date it was checked. So do RBI rules, such as the limits on gold loans.',
        ],
    },
    {
        date: '2026-11-24',
        title: 'Gold rate and scheme facts checked again',
        items: [
            'The gold loan calculator now uses the IBJA 24K (999) rate of 23 Nov 2026, ₹12,495 per gram, and shows that date next to it. Gold had fallen about 8% in a week.',
            'The loan rate notes in the app were checked again against the lenders’ own pages. (These notes were taken out of the app on 27 Nov 2026.)',
            'Scheme pages were corrected against official sources, with the source and its date: PM-DAKSH has merged into PMKVY; the approved periods of PM-KUSUM (31 Mar 2026), PMEGP (31 Mar 2026) and PMFME (September 2026) have ended and their continuation is not yet announced; the Startup India turnover limit is ₹200 crore; PM Matru Vandana also pays ₹6,000 for a second child who is a girl; Kisan Credit Card concessional interest applies up to ₹3 lakh, with new RBI rules from 1 Jan 2027; NPS scheme names and Point of Presence charges change on 1 Dec 2026.',
            'The gold price and Post Office rates in the app now carry a “Rates as of” date and can be refreshed without an app update.',
        ],
    },
    {
        date: '2026-11-18',
        title: 'Official sources on every scheme and tax page',
        items: [
            'Every scheme page, the scheme list and the tax and savings-rate guides now say at the top that FinCalix is not a government app and does not represent any government entity, with a link to the official portal or source.',
        ],
    },
    {
        date: '2026-11-18',
        title: 'Privacy policy: usage statistics explained',
        items: [
            'The Privacy Policy and Data & Privacy pages now say plainly that FinCalix collects anonymous usage statistics, such as which features are used most, and that financial amounts are never sent. Usage analytics run for every user of the app and the website.',
            'Fonts are now built into the app and served from fincalix.com, so no font service is contacted.',
        ],
    },
    {
        date: '2026-11-17',
        title: 'A page for every calculator, and verified scheme pages',
        items: [
            '45 more calculator pages, each with a working calculator, worked examples, its own tables and the official sources: loans (with /emi as the starting point), credit cards, investments, deposits and small savings, tax and salary, retirement, and planning tools.',
            '43 government scheme pages rewritten from the official portals, guidelines and PIB releases, each with amounts, eligibility, how to apply, documents and the date it was checked. Schemes we could not confirm as open (NAPS, PMFME, PM-KUSUM) are not indexed; PM-DAKSH, merged into PMKVY, now points to the PMKVY page.',
            'Loan schedules: a small loan that the rounded-up EMI pays off before its last month no longer shows EMIs after the payoff (₹10,000 at 24% for 30 years: total interest ₹43,830). Also in the next Android update.',
            'New pages explaining how we calculate and check every figure, and this list of updates.',
        ],
    },
    {
        date: '2026-11-17',
        title: 'Calculation fixes, shared by the app and the website',
        items: [
            'Post Office Time Deposit: interest is now paid out every year with no interest on interest, as the scheme rules say. ₹1 lakh for 5 years at 7.5% now shows ₹1,38,568 (it showed ₹1,44,995). Also in the next Android update.',
            'Gold loans near ₹2.5 lakh and ₹5 lakh: the RBI limit now follows the size of the loan itself, so gold worth ₹3,05,000 can get ₹2,50,000 (it showed ₹2,44,000). Also in the next Android update.',
            'Credit card interest: the note on GST no longer attributes the 18% GST to RBI; GST applies to finance charges and fees under GST law.',
        ],
    },
    {
        date: '2026-11-17',
        title: 'First calculator guides with live calculators',
        items: [
            'Old vs new tax regime, income tax FY 2026-27, income tax due dates, home loan prepayment, SIP for ₹1 crore, step-up SIP, Sukanya Samriddhi, credit card interest, gold loan and Post Office Time Deposit: each with a working calculator, worked examples and official sources.',
        ],
    },
    {
        date: '2026-11-16',
        title: 'Rates checked for October–December 2026',
        items: ['Small-savings interest rates (unchanged for the quarter) and the gold reference rate were checked against the official sources.'],
    },
];
