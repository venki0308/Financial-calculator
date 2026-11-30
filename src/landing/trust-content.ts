/**
 * Content of the trust pages (/how-we-calculate, /updates). Entity facts come from content.ts
 * (PUBLISHER, SUPPORT_EMAIL) so they are the same everywhere on the site and in the JSON-LD.
 * Every method below names the app function the website itself calls, so the description and
 * the figures on the pages cannot drift apart.
 */
export interface Method { area: string; how: string; fn: string; checked: string }

/** How each kind of figure is computed (app function in src/utils, audit that re-checks it). */
export const METHODS: readonly Method[] = [
    { area: 'Loan EMI and schedules', how: 'Reducing balance: EMI = P × r × (1 + r)^n ÷ ((1 + r)^n − 1), with r the yearly rate ÷ 12 and n the months; the EMI is rounded to the nearest rupee and the last instalment clears the balance (your lender may round it slightly differently).', fn: 'calculateReducingEMI, calculateAdvancedMortgage', checked: 'qa-calculators, qa-loan-engine' },
    { area: 'SIP, step-up SIP, lump sum', how: 'Monthly SIP paid at the start of each month, compounded monthly at the assumed yearly return ÷ 12; a lump sum compounds yearly. Returns are assumptions, never promises.', fn: 'calculateSIP, calculateCompoundInterest', checked: 'qa-calculators, qa-feature-pages' },
    { area: 'Income tax, Tax Year 2026-27 (earlier called FY 2026-27 / AY 2027-28)', how: 'Income-tax Act, 2025 and Finance Act, 2026: slabs of both regimes, standard deduction, rebate under section 156 with marginal relief, surcharge with marginal relief, then 4% health and education cess.', fn: 'compareSalaryTax', checked: 'qa-calculators (3,184 cases against an independent re-implementation)' },
    { area: 'Post Office and small-savings schemes', how: 'The interest rule of each scheme as notified (e.g. a Time Deposit compounds quarterly within the year and pays out yearly), at the rate the Government notifies for the quarter.', fn: 'calculatePOTD and the scheme formulas; rates in SMALL_SAVINGS', checked: 'qa-calculators, qa-feature-pages' },
    { area: 'Credit cards', how: 'Daily-balance interest (balance × yearly rate ÷ 365 × days) with 18% GST on the interest; payoff plans month by month.', fn: 'getTrueCost, getPayoffMonths, getTotalInterest', checked: 'qa-feature-pages' },
    { area: 'Gold loans', how: 'Gold value = weight × 24K rate × purity; the largest loan is the one RBI allows for the loan’s own size (85% up to ₹2.5 lakh, 80% up to ₹5 lakh, 75% above), in whole rupees rounded down. For a bullet loan the limit applies to the amount due at the end, with interest added every month.', fn: 'goldLoanMaxLoan, goldValueForLoan; goldBulletMaxPrincipal (copied from the app’s gold loan screen)', checked: 'qa-calculators, qa-feature-pages' },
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
        date: '2026-11-30',
        title: 'Calculator pages now say what the app does',
        items: [
            'Portfolio rebalancing: no expected return, volatility or 10-year projection any more, because they came from fixed guesses. The health score is out of 100 and looks only at the split. Rebalancing without selling works only when every asset you hold keeps a target above 0%, and the page shows how much new money that takes.',
            'SIP: the value in today’s money now uses an inflation rate you can change, starting at 5% (it was a fixed 6%), so those figures are a little higher.',
            'SIP, lumpsum, compound interest and STP: the return you enter is an assumption, and markets can give more, less or a loss. No page says that spreading money out lowers your risk. The STP page shows the app’s two kinds, Fixed and Growth only.',
            'Gold loan: the bullet loan example adds interest every month, as the app does, and the RBI link now opens the full Master Direction. Fees in the app start at 0.',
            'PPF: the account matures on 1 April after 15 full financial years that follow the year you open it, so it runs 16 financial years. The page shows the dates. With an opening date, the app’s PPF calculator now counts the same 16 financial years as its tracker.',
            'Gratuity: a new section for Central Government staff: a quarter of a month’s Basic + DA for each six months of service, at most 16½ months and ₹25 lakh.',
            'Capital gains: gold ETFs and listed bonds are long-term after 12 months and taxed at 12.5%. GST: the app’s five tabs and its 0%, 3%, 5%, 18% and 40% buttons; extra input credit is carried forward, not refunded.',
            'Property: the registration fee limit (₹30,000 in Maharashtra) and a reminder to check your state’s current fees. FD and SCSS: Form 121 replaces Form 15G and 15H. SCSS closed in the first year earns no interest.',
            'Income tax and salary hike: from a CTC, each PF share is at most ₹3,000 a month under the ₹25,000 wage ceiling; the salary hike page lists what the take-home assumes. EPF uses the rate in the app’s rates file.',
            'Loans: the close-today figure is an estimate and leaves out any fixed-rate charge; two-wheeler running costs use your own figures and count insurance from the second year; the home loan page treats 40% of income only as an example.',
            'Planning: the expense tracker’s Budget tab replaces the separate Budget Tracker, and money left is “cash left after investments”. The Smart Planner’s savings rate is on take-home pay and its retirement need grows with inflation (5% to start).',
            'Insurance: the term insurance page shows one life cover figure built from your income, loans and each child’s school or college fees; income × 15 or × 20 is only a quick rule of thumb. The health insurance page describes the app’s Health Cover Check, which shows no premiums and names no insurer.',
            'CIBIL: the page is a guide to score bands and what usually moves a score, with no predicted score, points or timelines. Only CIBIL can tell you your actual score.',
            'Credit cards: the minimum due trap is worked out as the app does, with the minimum falling as the balance falls, and a payoff plan never pays more than your budget. Card compare uses the fee and reward rate of your own cards.',
            'Personal loan: the calculator’s processing fee starts at 0; enter the fee in your loan offer. The 2% on the page is a worked example.',
            'Education loan: the app now has an optional “Course + grace period (months)” field. It adds the interest for those months to the loan when repayment starts, as in the page’s “added to the loan” case.',
            'Loan EMIs are now rounded to the nearest rupee (₹11,122 for ₹5 lakh at 12% for 5 years; it was ₹11,123), in the app and on every loan page. The last instalment clears what is left, so it can be a little more than the EMI. Your lender may round the EMI slightly differently.',
        ],
    },
    {
        date: '2026-11-30',
        title: 'Tax Year 2026-27 is the new name for this year',
        items: [
            'The Income-tax Act, 2025 applies from 1 April 2026. It calls the year a "tax year" and has no assessment year. So the tax pages now say Tax Year 2026-27 (earlier called FY 2026-27 / AY 2027-28) for the year from 1 April 2026 to 31 March 2027.',
            'The old name appears once on each page, next to the new one, so you can still find what you know. Earlier years, such as FY 2025-26 (AY 2026-27), keep their old names, because their returns are still filed under the 1961 Act.',
            'Only the wording changed. Every tax figure, slab and due date is the same as before.',
        ],
    },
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
            'Old vs new tax regime, income tax for Tax Year 2026-27, income tax due dates, home loan prepayment, SIP for ₹1 crore, step-up SIP, Sukanya Samriddhi, credit card interest, gold loan and Post Office Time Deposit: each with a working calculator, worked examples and official sources.',
        ],
    },
    {
        date: '2026-11-16',
        title: 'Rates checked for October–December 2026',
        items: ['Small-savings interest rates (unchanged for the quarter) and the gold reference rate were checked against the official sources.'],
    },
];
