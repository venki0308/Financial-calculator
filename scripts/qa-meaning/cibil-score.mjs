// CIBIL Score Guide: it does not work out a score; it names the band of the score the user types and
// shows tips. Bands (TransUnion CIBIL's published ranges as the app uses them): 300-549 Very Poor,
// 550-649 Poor, 650-699 Average, 700-749 Good, 750-779 Very Good, 780-900 Excellent.
// No score-to-rate or score-to-EMI figures may appear (CLAUDE.md).
const ROUTE = '/cibil-score';
const TOOL = 'cibil-score';
const FIELD = 'Enter CIBIL Score (300-900)';

const band = (s) => (s < 550 ? 'Very Poor' : s < 650 ? 'Poor' : s < 700 ? 'Average' : s < 750 ? 'Good' : s < 780 ? 'Very Good' : 'Excellent');
const bandCase = (name, score) => ({
    tool: TOOL, route: ROUTE, mode: 'I know my score', name,
    steps: [{ set: [FIELD, score] }],
    // the coloured square shows the score; the band name follows it
    expectText: [{ label: String(score), text: band(score), within: 3 }],
    notSee: ['% p.a.', 'interest rate of', 'EMI of'],
});

export default [
    bandCase('typical: 720 is Good', 720),
    bandCase('boundary: 549 is Very Poor', 549),
    bandCase('boundary: 550 is Poor', 550),
    bandCase('boundary: 650 is Average', 650),
    bandCase('boundary: 700 is Good', 700),
    bandCase('boundary: 750 is Very Good', 750),
    bandCase('boundary: 779 is Very Good', 779),
    bandCase('boundary: 780 is Excellent', 780),
    bandCase('very small: 300 is Very Poor', 300),
    bandCase('very large: 900 is Excellent', 900),
    {
        tool: TOOL, route: ROUTE, mode: 'I know my score', name: 'out of range: 950 says the score runs from 300 to 900',
        steps: [{ set: [FIELD, 950] }],
        see: ['A CIBIL score is between 300 and 900.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'No History', name: 'No History opens the first-time borrower view',
        steps: [{ tap: 'No History' }],
        see: ['First-time borrower?', 'New to Credit? Start Here'],
        notSee: [`[field] ${FIELD}`, 'Score Simulator'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'No History', name: 'no advice to take a loan only to build a score (W3-22)',
        steps: [{ tap: 'No History' }],
        see: ['Already need a loan? Pay every EMI on time', 'Do not borrow only to build a score.'],
        notSee: ['Take a Small Consumer Loan'],
    },
    {
        // Owner's decision (29 Nov 2026): no predicted score, no points per month, no point values on tips.
        tool: TOOL, route: ROUTE, mode: 'I know my score', name: 'no predicted score and no invented point values',
        steps: [{ set: [FIELD, 720] }],
        see: ['Know your score band and how to improve it', 'A higher score usually makes approval easier. Your lender decides the final terms.'],
        notSee: ['Score Simulator', 'Predicted', 'Target Score Timeline', 'points', '+58', '−50 to −100', '35% of', '1 in 5', 'pts', 'Below 30%', 'Over 50%'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Improvement Tips', name: 'the tips are plain advice without numbers',
        // the "How to Improve Your CIBIL Score" list is open when the screen opens (a tap would close it)
        steps: [{ set: [FIELD, 720] }],
        see: ['How to Improve Your CIBIL Score', 'Paying every EMI and card bill on time matters most.'],
        notSee: ['35%', '50-100', '1 in 5', 'pts'],
    },
    {
        // Owner's second decision (29 Nov 2026): the simulator stays as DIRECTION ONLY. The user's own score (the field
        // above) and own card usage (typed, no default); each action shows usually helps / usually hurts / little effect.
        tool: TOOL, route: ROUTE, mode: 'What usually moves a score', name: 'title, the CIBIL line and one direction for each action (no usage typed)',
        steps: [{ set: [FIELD, 720] }],
        see: ['What usually moves a score', 'Only CIBIL can tell you your actual score.', 'Type it to see how your card usage moves your score.'],
        expectText: [
            { label: 'Pay every EMI and card bill on time', text: 'usually helps', within: 1 },
            { label: 'Miss or delay a payment', text: 'usually hurts', within: 1 },
            { label: 'Apply for many loans or cards in a short time', text: 'usually hurts', within: 1 },
            { label: 'Close your oldest card', text: 'usually hurts', within: 1 },
            { label: 'Check your own score', text: 'little effect', within: 1 },
        ],
        notSee: ['Keep using your card the way you do now', 'Predicted', 'points', '+58'],
    },
    {
        // W3-20: 680 and 90% of the limit used: lowering usually helps, keeping it usually hurts; no gain is promised
        tool: TOOL, route: ROUTE, mode: 'What usually moves a score', name: 'high usage (90%): lowering helps, keeping it hurts, no predicted score',
        steps: [{ set: [FIELD, 680] }, { set: ['How much of your card limit you use now (%)', 90] }],
        expectText: [
            { label: 'Use less of your card limit', text: 'usually helps', within: 1 },
            { label: 'Keep using your card the way you do now', text: 'usually hurts', within: 1 },
        ],
        notSee: ['Predicted', '+58', '738', 'points', 'pts'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'What usually moves a score', name: 'low usage (10%): both usage rows have little effect',
        steps: [{ set: [FIELD, 720] }, { set: ['How much of your card limit you use now (%)', 10] }],
        expectText: [
            { label: 'Use less of your card limit', text: 'little effect', within: 1 },
            { label: 'Keep using your card the way you do now', text: 'little effect', within: 1 },
        ],
    },
];
