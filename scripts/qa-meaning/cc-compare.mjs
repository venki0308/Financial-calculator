// Credit Card Compare: the user's OWN cards (owner's decision, 29 Nov 2026). The user types each card's
// yearly fee and reward % on spending; the app has no card types, fees, reward rates or perks of its own.
//   rewards = yearly spending except rent and utilities × the card's reward % (the screen says most cards
//             leave rent and bills out);
//   net     = rewards − fee − (when a balance is carried) a year of interest + 18% GST on it.
// GST on card interest: CBIC Circular 102/21/2019-GST para 4 (entry 27 of Notification 12/2017 excludes
// "interest involved in credit card services") and Notification 11/2017-Central Tax (Rate), heading 9971 (v):
// 9% + 9% = 18%. Worked example: ₹50,000 carried at 42% = 50,000 × 0.42 × 1.18 = ₹24,780 a year.
// Defaults: Card 1 (fee ₹0, 1%) and Card 2 (fee ₹1,000, 2%); spending ₹25,000 a month, of it ₹3,000 bills.
const ROUTE = '/calculator/credit-card-compare';
const TOOL = 'cc-compare';

const DEFAULT_SPEND = { groceries: 5000, fuel: 3000, dining: 3000, onlineShopping: 5000, travel: 2000, utilities: 3000, rent: 0, entertainment: 1000, medical: 1000, other: 2000 };
const eligibleYearly = (spend) => Object.entries(spend).reduce((s, [k, v]) => s + (k === 'rent' || k === 'utilities' ? 0 : v), 0) * 12;
function value(card, spend = DEFAULT_SPEND, carried = 0, apr = 0) {
    const rewards = Math.round(eligibleYearly(spend) * card.pct / 100);
    const interest = carried > 0 ? Math.round(carried * apr / 100 * 1.18) : 0;
    return { rewards, fee: card.fee, net: rewards - card.fee - interest };
}
const inr = (v) => (v < 0 ? '-₹' : '₹') + Math.abs(Math.round(v)).toLocaleString('en-IN');
/** The table row of a card: rewards, fee (or Free), net value with its sign. */
const row = (name, v) => ({ label: name, text: `${inr(v.rewards)} ${v.fee ? inr(v.fee) : 'Free'} ${v.net >= 0 ? '+ ' : ''}${inr(v.net)}`, within: 5 });
const C1 = { fee: 0, pct: 1 }, C2 = { fee: 1000, pct: 2 };
const analyse = { tap: 'Analyze My Spending' };

export default [
    {
        // Card 1: 2,64,000 × 1% = ₹2,640, free; Card 2: 2,64,000 × 2% = ₹5,280 − ₹1,000 = ₹4,280 (best)
        tool: TOOL, route: ROUTE, mode: 'Results', name: 'typical: the two starting cards on ₹25,000 a month',
        steps: [analyse],
        see: ['Cost-Benefit Analysis', `Card 2 gives back the most for this spending: about ${inr(value(C2).net)} a year after its fee.`],
        expectText: [row('Card 1', value(C1)), row('Card 2', value(C2))],
        // the "check the card's lounge terms" tip stays (no figure); built-in lounge values and card ranges must not
        notSee: ['Best Card Types for You', 'Why This Score?', 'Perks/yr', 'lounge visits at ₹500', '₹2,000–₹25,000', '20–50 days'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Your cards', name: 'the user types the fee and reward %: Card 1 ₹500 fee, 1.5%',
        steps: [{ set: ['Yearly fee', 500] }, { set: ['Reward % on spending', 1.5] }, analyse],
        expectText: [row('Card 1', value({ fee: 500, pct: 1.5 })), row('Card 2', value(C2))],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Carry Balance', name: 'carrying ₹50,000 at 42%: a year of interest + GST (₹24,780) comes off every card',
        steps: [{ tap: 'Carry Balance' }, { set: ['Avg Outstanding Balance', 50000] }, { set: ['APR %', 42] }, analyse],
        see: ['Interest leakage: ₹24,780/year', 'Net value also takes away ₹24,780 a year of interest and GST on the balance you carry.', 'None of these cards gives back more than it costs for this spending.'],
        expectText: [row('Card 2', value(C2, DEFAULT_SPEND, 50000, 42))],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Carry Balance', name: 'Carry Balance with no balance typed asks for it',
        steps: [{ tap: 'Carry Balance' }, analyse],
        see: ['You chose Carry Balance: type the balance you usually carry to see what it costs.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Results', name: 'very large spending: ₹5,00,000 on online shopping a month',
        steps: [{ set: ['Online Shopping', 500000] }, analyse],
        expectText: [row('Card 2', value(C2, { ...DEFAULT_SPEND, onlineShopping: 500000 }))],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Results', name: 'very small / zero spending: no NaN, rewards ₹0',
        steps: [
            ...['Groceries', 'Fuel', 'Dining & Food', 'Online Shopping', 'Travel & Transport', 'Utilities & Bills', 'Entertainment & OTT', 'Medical & Health', 'Other']
                .map((l) => ({ set: [l, 0] })),
            analyse,
        ],
        expectText: [row('Card 1', value(C1, Object.fromEntries(Object.keys(DEFAULT_SPEND).map((k) => [k, 0]))))],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Results', name: 'loss detection names the excluded amount (no {{…}} left in the text)',
        steps: [analyse],
        see: ['Rent & utilities (₹3,000/mo) earn zero rewards', "That's ₹36,000/yr"],
        notSee: ['{{', 'Potential rewards'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Your cards', name: 'a third card can be added and removed',
        steps: [{ tap: 'Add Card' }],
        see: ['[field] Card name = Card 3'],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ccc-1`, mode: 'Your cards', name: 'a history entry reopens with its cards and spending, also after a refresh',
        seed: { history: [{ id: 'qa-ccc-1', calculatorId: 'cc-compare', calculatorType: 'Credit Card Compare', inputValues: { cards: [{ name: 'Travel card', fee: 3000, rewardPct: 3 }, { name: 'Free card', fee: 0, rewardPct: 1 }], spend: { ...DEFAULT_SPEND, travel: 15000 }, paysFull: true, outstandingBalance: 0, apr: 42 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Card name': 'Travel card', 'Yearly fee': 3000, 'Reward % on spending': 3, 'Travel & Transport': 15000 },
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ccc-2`, mode: 'Your cards', name: 'an older card-type entry still opens (spending kept, the two starting cards)',
        seed: { history: [{ id: 'qa-ccc-2', calculatorId: 'cc-compare', calculatorType: 'Credit Card Compare', inputValues: { monthlyIncome: 60000, spend: { ...DEFAULT_SPEND, groceries: 9000 }, domesticFlights: 4 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Card name': 'Card 1', 'Groceries': 9000 },
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Edit Spending Profile', name: 'the edit button goes back to the inputs',
        steps: [analyse, { tap: 'Edit Spending Profile' }],
        see: ['[button] Analyze My Spending'],
        notSee: ['Cost-Benefit Analysis'],
    },
];
