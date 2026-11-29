// Health Cover Check (/health-cover-check, was "Health Insurance Comparison" at /insurance-compare).
// Owner's decision (29 Nov 2026): no premium estimates, no Plan A / Plan B price comparison, no example
// hospital bills, no "best value" premium list; the screen checks whether the family's cover is enough.
// IRDAI rules shown with their official source (Master Circular on Health Insurance Business, 29 May 2024;
// circular of 30 January 2025 on premium revision for senior citizens, 60 and above).
const ROUTE = '/health-cover-check';
const TOOL = 'insurance-compare';
const PILL = { 5: '₹5 Lakh', 10: '₹10 Lakh', 15: '₹15 Lakh', 25: '₹25 Lakh', 50: '₹50 Lakh', 100: '₹1 Crore' };
const steps = (age, L, city) => [{ set: ['Your age', age] }, { tap: PILL[L] }, { tap: city }, { tap: 'Analyze My Coverage' }];
const GONE = ['Estimated Annual Premium Range', 'Plan A: Base + Top-Up', 'can save', 'Will Your Cover Handle This?', 'Best Value Coverage', 'Key Trade-Offs to Consider', 'Based on IRDAI actuarial rating factors', 'IRDAI-based'];

const analysed = (name, age, L, city) => ({
    tool: TOOL, route: ROUTE, mode: 'Results', name,
    steps: steps(age, L, city),
    see: ['Your Coverage Adequacy'],
    notSee: GONE,
});

export default [
    analysed('typical: 30 years, ₹10 Lakh, Metro', 30, 10, 'Metro'),
    analysed('typical: 45 years, ₹25 Lakh, Tier 2', 45, 25, 'Tier 2'),
    analysed('very small: 18 years, ₹5 Lakh, Tier 3', 18, 5, 'Tier 3'),
    analysed('very large: 70 years, ₹1 Crore, Metro', 70, 100, 'Metro'),
    {
        tool: TOOL, route: ROUTE, mode: 'Header', name: 'the tool is called Health Cover Check',
        steps: [],
        see: ['Health Cover Check', "Is your family's health cover enough?"],
        notSee: ['Health Insurance Comparison'],
    },
    {
        tool: TOOL, route: '/insurance-compare', mode: 'Old address', name: 'the old address opens the Health Cover Check',
        steps: [],
        expectUrl: '/health-cover-check',
        see: ['Health Cover Check'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Results', name: 'the IRDAI rules carry their official source',
        steps: steps(30, 10, 'Metro'),
        see: ['Premium rise of at most 10% a year for 60+', 'irdai.gov.in'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Save', name: 'the policy date is called a policy start date, not an investment date',
        steps: steps(30, 10, 'Metro'),
        see: ['Policy start date (optional)', 'Used to track this policy in My Loans & Trackers'],
        notSee: ['Investment Date'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Edit Profile', name: 'back to the profile from the results',
        steps: [...steps(30, 10, 'Metro'), { tap: 'Edit Profile' }],
        see: ['[button] Analyze My Coverage'],
        notSee: ['Your Coverage Adequacy'],
    },
];
