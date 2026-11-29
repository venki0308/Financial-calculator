// LRS TCS Calculator (/calculator/lrs-tcs): TCS on foreign remittances under LRS, rates from 1 Apr 2026 as the app
// states them (Finance Act 2026): education paid from a loan by a financial institution nil; education / medical
// from own funds nil up to ₹10 lakh in the FY (all LRS remittances together), 2% above; overseas tour packages 2% on the
// whole amount; all other purposes nil up to ₹10 lakh, 20% above. Total to arrange = remittance + TCS.
// Defaults: Education / Medical (own funds), ₹15,00,000, nothing remitted before.
const ROUTE = '/calculator/lrs-tcs';
const TOOL = 'lrs-tcs';

const TAB = { eduLoan: 'Education (funded by loan)', eduMedical: 'Education / Medical (own funds)', tour: 'Overseas tour package', other: 'Investment, gift, other' };
function tcs(purpose, amount, already = 0) {
    if (purpose === 'eduLoan') return { rate: 0, part: 0, tcs: 0 };
    if (purpose === 'tour') return { rate: 2, part: amount, tcs: amount * 0.02 };
    const rate = purpose === 'eduMedical' ? 2 : 20;
    const part = Math.max(0, amount - Math.max(0, 1000000 - already));
    return { rate, part, tcs: part * rate / 100 };
}
const make = (name, purpose, amount, already = 0, { see = [], notSee = [], knownBug } = {}) => {
    const r = tcs(purpose, amount, already);
    const steps = [{ tap: TAB[purpose] }, { set: ['This remittance', amount] }];
    if (already) steps.push({ set: ['Already remitted this FY', already] });
    return {
        tool: TOOL, route: ROUTE, mode: TAB[purpose], name, steps, see, notSee,
        expect: [
            { label: 'TCS to be collected', value: r.tcs },
            { label: 'Rate applied', value: r.rate },
            // A tour package and loan-funded education have no threshold: that tile names the amount TCS applies to (W1-34).
            { label: purpose === 'tour' || purpose === 'eduLoan' ? 'Amount TCS applies to' : 'Portion above the ₹10 lakh threshold', value: r.part },
            { label: 'Total you must arrange', value: amount + r.tcs },
        ],
        ...(knownBug ? { knownBug } : {}),
    };
};

export default [
    make('typical: ₹15,00,000 for education from own funds', 'eduMedical', 1500000),                 // ₹10,000
    make('typical: ₹15,00,000 investment abroad', 'other', 1500000),                                  // ₹1,00,000
    make('tour package ₹3,00,000: 2% from the first rupee', 'tour', 300000, 0, { notSee: ['Portion above the ₹10 lakh threshold'] }),                         // ₹6,000
    make('education by loan ₹50,00,000: nil, and the reason is the loan, not the threshold', 'eduLoan', 5000000,
        0, { see: ['education paid with a loan from a financial institution'], notSee: ['within the ₹10 lakh'] }),
    make('threshold shared: ₹8 lakh already sent, ₹5 lakh more for investment', 'other', 500000, 800000,
        { see: ['Only ₹3,00,000 of this remittance crosses the threshold'] }),                        // ₹60,000
    make('boundary: exactly ₹10 lakh for investment is nil', 'other', 1000000, 0, { see: ['No TCS on this remittance'] }),
    make('boundary: ₹10,10,000 for investment, 20% on ₹10,000', 'other', 1010000),
    make('already over the threshold: every rupee taxed', 'eduMedical', 200000, 1200000),
    make('very small: ₹1,000 tour package', 'tour', 1000),
    make('very large: ₹2,00,00,000 investment', 'other', 20000000),
    make('zero: nothing to send', 'other', 0),
    // ── Reopening: a history entry opens on its purpose with both amounts, also after a refresh ──
    {
        tool: TOOL, route: ROUTE + '?saved=qa-lrs-1', mode: 'Investment, gift, other (reopened)', name: 'a history entry reopens on its purpose with both amounts, also after a refresh',
        seed: { history: [{ id: 'qa-lrs-1', calculatorId: 'lrs-tcs', calculatorType: 'LRS TCS', inputValues: { mode: 'other', amount: 500000, already: 800000 }, resultValues: { primary: 60000 }, timestamp: 1 }] },
        fields: { 'This remittance': 500000, 'Already remitted this FY': 800000 },
        expect: [{ label: 'TCS to be collected', value: tcs('other', 500000, 800000).tcs }],
        reload: true,
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'a saved LRS entry shows its purpose in words',
        seed: { saved: [{ id: 'qa-lrs-2', calculatorId: 'lrs-tcs', calculatorType: 'LRS TCS', inputValues: { mode: 'tour', amount: 300000 }, resultValues: { primary: 6000 }, timestamp: 1 }] },
        see: ['Overseas tour package'],
    },
];
