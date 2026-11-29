// Insurance Calculator (/calculator/insurance): Health and Life tabs. Owner's decision (29 Nov 2026): no
// premium estimates, no example hospital bills, no plan-type premium ranges, XIRR or verdicts; the screen
// works out the COVER a family needs, with one life cover figure (the breakdown total).
//   Health: adequacy score and the recommended total (Metro ₹25L, Tier 2 ₹15L, Tier 3 ₹10L; × 1.4 with a
//   parent 60+, × 1.2 with pre-existing conditions, × 1.15 for 5+ members); top-up = total − chosen cover.
//   Life: need = 15 × income + loans + ₹25L per child who still needs school or college fees + 1 × income;
//   income × 15 and × 20 are shown only as quick rules of thumb.
//   Tax on a premium the user TYPES: 80D cap ₹25,000 (₹50,000 when someone is 60+) for self and family;
//   80C up to ₹1,50,000; tax saved = deduction × slab × 1.04 (4% Health and Education Cess).
//   Source: incometax.gov.in, "Salaried Individuals for AY 2026-27" (help/individual/return-applicable-1):
//   80D "For Self / Spouse or Dependent Children ₹ 25,000 (₹ 50,000 if any person is a Senior Citizen)";
//   "Health & Education cess @ 4% to be paid on the amount of income tax plus Surcharge". Worked example:
//   premium ₹30,000, cap ₹25,000 → claim ₹25,000; tax saved at 30% = 25,000 × 0.30 × 1.04 = ₹7,800.
//   IRDAI rules quoted: Master Circular on Health Insurance Business, 29 May 2024 (products for all ages,
//   60-month moratorium); circular IRDAI/HLT/CIR/MISC/27/1/2025, 30 Jan 2025 (senior citizens "aged 60 years
//   and above"; "shall not revise the premium for senior citizens by more than 10% per annum").
const ROUTE = '/calculator/insurance';
const TOOL = 'insurance';

const inr = (v) => '₹' + Math.round(v).toLocaleString('en-IN');
const cr = (v) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(1).replace('.0', '')}Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1).replace('.0', '')}L` : inr(v));
const lifeNeed = (income, loans = 0, kids = 0) => income * 15 + loans + kids * 2500000 + income;
const NO_PREMIUMS = ['Estimated Annual Premium Range', 'Real Hospital Costs in Your City', 'What-If', 'Estimated Term Premium Range', 'XIRR', 'BEST CHOICE', 'Compare by Policy Term', 'IRDAI advisor', 'Based on IRDAI actuarial'];

const health = (name, { age = 30, siPill = '₹10L', city = 'Metro' } = {}, more = {}) => ({
    tool: TOOL, route: ROUTE, mode: 'Health Insurance', name,
    steps: [{ set: ['Self — Age', age] }, { tap: siPill }, { tap: city }, { tap: 'Calculate My Coverage Need' }],
    see: ['Your Coverage Adequacy'],
    notSee: NO_PREMIUMS,
    ...more,
});

const life = (name, income, { age = 30, loans = 0 } = {}) => ({
    tool: TOOL, route: ROUTE, mode: 'Life Insurance', name,
    steps: [{ tap: 'Life Insurance' }, { set: ['Your Age', age] }, { set: ['Annual Income', income] }, { set: ['Outstanding Loans Total', loans] }],
    notSee: ['Calculate My Coverage Need', ...NO_PREMIUMS],
    expectText: [
        { label: 'Life cover you need', text: cr(lifeNeed(income, loans)), within: 1 },
        { label: 'Yearly income × 15', text: cr(income * 15), within: 1 },
        { label: 'Yearly income × 20', text: cr(income * 20), within: 1 },
        { label: 'Total Life Cover Needed', text: cr(lifeNeed(income, loans)), within: 1 },
    ],
});

export default [
    // 30 years, ₹10L, Metro: need ₹25L, top-up ₹15L (no premium for it)
    health('typical: 30 years, ₹10L, Metro: the cover needed, no premium', {}, {
        see: ['Your Coverage Adequacy', 'Recommended total: ₹25L. Add a top-up of ₹15L for full protection.'],
    }),
    health('typical: 45 years, ₹25L, Tier 2', { age: 45, siPill: '₹25L', city: 'Tier 2' }),
    health('very small: 18 years, ₹3L, Tier 3', { age: 18, siPill: '₹3L', city: 'Tier 3' }),
    health('very large: 80 years, ₹1Cr, Metro', { age: 80, siPill: '₹1Cr', city: 'Metro' }),
    {
        tool: TOOL, route: ROUTE, mode: 'Health Insurance', name: 'no {{…}} left on the results',
        steps: [{ tap: 'Calculate My Coverage Need' }],
        notSee: ['{{'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Health Insurance', name: '80D on the premium the user types: ₹30,000, ₹25,000 cap, ₹7,800 tax saved at 30% with cess',
        steps: [{ tap: 'Calculate My Coverage Need' }, { set: ['Your yearly premium', 30000] }],
        expect: [{ label: 'Eligible to claim', value: 25000 }, { label: 'Tax saved (with 4% cess)', value: 25000 * 0.3 * 1.04 }],
        see: [`${inr(25000 * 0.2 * 1.04)} at 20%`],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Health Insurance', name: '80D with no premium typed: nothing is guessed',
        steps: [{ tap: 'Calculate My Coverage Need' }],
        expect: [{ label: 'Eligible to claim', value: 0 }, { label: 'Tax saved (with 4% cess)', value: 0 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Health Insurance', name: 'the policy date is not called an "Investment Date"',
        steps: [{ tap: 'Calculate My Coverage Need' }],
        see: ['Policy start date (optional)', 'Used to track this policy in My Loans & Trackers', 'Save to My Loans & Trackers'],
        notSee: ['Investment Date', 'Used for tracking in My Loans'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Health Insurance', name: 'the senior premium rule names 60 and above and its circular, with the official source',
        steps: [{ tap: 'Calculate My Coverage Need' }],
        see: ['Premium rise of at most 10% a year for 60+', 'irdai.gov.in'],
        notSee: ['65+', 'File at irdai.gov.in', 'IRDAI 2025 guideline'],
    },
    life('typical: ₹12,00,000 a year at 30', 1200000),                  // need ₹1.92Cr (shown ₹1.9Cr)
    life('typical: ₹25,00,000 a year at 40', 2500000, { age: 40 }),
    life('very small: ₹1,00,000 a year at 18', 100000, { age: 18 }),
    life('very large: ₹5 crore a year at 50', 50000000, { age: 50 }),
    life('with loans: ₹12,00,000 a year and ₹50,00,000 of loans', 1200000, { loans: 5000000 }),   // ₹2.42Cr
    {
        // two children who still need fees: 16 × ₹12L + 2 × ₹25L = ₹2.42Cr; the Health tab is not read
        tool: TOOL, route: ROUTE, mode: 'Life Insurance', name: 'children who still need fees: one amount per child, asked on this tab',
        steps: [{ tap: 'Life Insurance' }, { tap: '2' }],
        see: ['Children who still need school or college fees', 'School and college fees (2 × ₹25L)'],
        expectText: [{ label: 'Life cover you need', text: cr(lifeNeed(1200000, 0, 2)), within: 1 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Life Insurance', name: 'keeping no chosen cover does not say it is short',
        steps: [{ tap: 'Life Insurance' }, { set: ['Outstanding Loans Total', 5000000] }],
        notSee: ['short of the recommended amount', 'The cover you chose is'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Life Insurance', name: 'a chosen cover below the need says how much less',
        // need = 16 × ₹12L = ₹1.92Cr; chosen ₹1Cr; gap ₹92L
        steps: [{ tap: 'Life Insurance' }, { tap: '₹1Cr' }],
        see: [`The cover you chose is ${cr(lifeNeed(1200000) - 1e7)} less than the total need above.`],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Life Insurance', name: '80C on the premium the user types: ₹20,000 → ₹6,240 at 30%, ₹4,160 at 20% (with cess)',
        steps: [{ tap: 'Life Insurance' }, { set: ['Your yearly life premium', 20000] }],
        expect: [
            { label: '80C deduction (max 1,50,000)', value: 20000 },
            { label: 'Tax saved @ 30% slab (incl. 4% cess)', value: 20000 * 0.3 * 1.04 },
            { label: 'Tax saved @ 20% slab (incl. 4% cess)', value: 20000 * 0.2 * 1.04 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Life Insurance', name: 'the cover is called a rule of thumb, not an IRDAI standard',
        steps: [{ tap: 'Life Insurance' }],
        see: ['Quick rules of thumb', 'How the plan types differ'],
        notSee: ['IRDAI advisor', 'Human Life Value method'],
    },
];
