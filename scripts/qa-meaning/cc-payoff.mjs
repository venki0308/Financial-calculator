// Credit card payoff calculator: "I owe X on my card and pay Y a month: when is it paid off and how much
// interest?" Worked out here independently.
// Model (stated by the screen and the disclaimer): each month interest at APR/12 is added together with
// 18% GST on that interest, then the payment is taken. A fixed monthly payment Y is paid every month
// (the last one only what is left), and never more than Y. "Minimum payments only" pays each month's
// minimum due, worked out again on the new balance: the larger of 5% of the balance and (interest at
// APR/12 + 1% of the balance), rounded up to the rupee, at least ₹200 and never more than the balance.
// Sources for the rules: RBI Master Direction, Credit Card and Debit Card, Issuance and Conduct, 2022
// (rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12300), clause 9(b)(ii): "The terms and conditions for
// payment of credit card dues, including the minimum amount due, shall be stipulated so as to ensure there
// is no negative amortization." RBI sets no formula for the minimum due, so the screen says the 5% /
// interest + 1% rule is how it works it out ("worked out here as"); that rule always pays at least the
// month's interest (before GST) + 1%, so the balance goes down.
// GST: CBIC Circular 102/21/2019-GST (cbic-gst.gov.in/pdf/circular-cgst-102.pdf), para 4: the interest
// exemption of entry 27, Notification 12/2017, is "(other than interest involved in credit card services)";
// rate: Notification 11/2017-Central Tax (Rate), heading 9971 (v), 9% central tax + 9% state tax = 18%.
// Worked example (G6-01): ₹50,000 at 42%, ₹2,500 a month. Month 1 interest + GST = 50,000 × 0.035 × 1.18
// = ₹2,065; the rule's minimum on ₹52,065 is ₹2,604, more than the budget, so the plan pays the ₹2,500 it
// shows (before: ₹2,604, 43 months, ₹56,952; after: ₹2,500, 44 months, ₹58,033).
// The app's clock is 16 Nov 2026, so a plan of n months ends in the month n months after November 2026.
const ROUTE = '/calculator/credit-card-payoff';
const TOOL = 'cc-payoff';
const GST = 1.18;

const monthRate = (apr) => apr / 1200 * GST;
const inr = (v) => '₹' + Math.round(v).toLocaleString('en-IN');
const ruleMin = (b, apr) => Math.min(Math.ceil(b), Math.max(200, Math.ceil(Math.max(b * 0.05, b * apr / 1200 + b * 0.01))));

/** A fixed payment every month until the balance is cleared. */
function fixedPlan(balance, apr, pay) {
    const r = monthRate(apr);
    let b = balance, paid = 0, months = 0;
    while (b > 0 && months < 1200) {
        b *= 1 + r;
        const p = Math.min(pay, b);
        paid += p; b -= p; months++;
        if (b <= 1) b = 0;
    }
    return { months, interest: Math.round(paid - balance), paid: Math.round(paid) };
}

/** Only the minimum due every month (recomputed on each month's balance). */
function minimumOnly(balance, apr) {
    const r = monthRate(apr);
    let b = balance, interest = 0, months = 0;
    while (b > 0 && months < 600) {
        const i = b * r; b += i; interest += i;
        b -= Math.min(b, ruleMin(b, apr)); months++;
        if (b <= 1) b = 0;
    }
    return { months, interest: Math.round(interest), never: b > 0 };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];   // en-IN short months
/** "Jan 2028": the month n months after November 2026. */
const endMonth = (n) => { const k = 10 + n; return `${MONTHS[k % 12]} ${2026 + Math.floor(k / 12)}`; };

// Every field has its own name: Card name, Balance, Interest % a year, Min Due, Monthly Budget.
const card = (balance, apr, minDue, nth = 1) => [
    { set: ['Balance', balance], nth },
    { set: ['Interest % a year', apr], nth },
    { set: ['Min Due', minDue], nth },
];

const single = (name, balance, apr, minDue, budget) => {
    const plan = fixedPlan(balance, apr, budget ?? minDue);
    const min = minimumOnly(balance, apr);
    return {
        tool: TOOL, route: ROUTE, mode: 'Manual Entry, one card', name,
        steps: [...card(balance, apr, minDue), ...(budget !== undefined ? [{ set: ['Monthly Budget', budget] }] : [])],
        see: ['Debt Freedom Date', 'Minimum Payment Trap'],
        expect: [
            { label: 'Total Debt', value: balance },
            { label: 'Interest Cost', value: plan.interest },
            { label: 'Total Paid', value: plan.paid },
            { label: 'Minimum payments only', value: min.interest },
            { label: 'Your Plan', value: plan.interest },
        ],
        expectText: [{ label: 'Debt Freedom Date', text: `${endMonth(plan.months)} ${plan.months} months`, within: 3 }],
    };
};

// Two cards. Each month: interest + GST on every card, each card's minimum (as above, never more than the
// budget in total), then the rest of the budget to one card: the highest APR first (Avalanche) or the
// smallest balance first (Snowball).
function twoCards(cards, budget, order) {
    const b = cards.map((c) => c.balance);
    let interest = 0, months = 0;
    while (b.some((x) => x > 0) && months < 600) {
        months++;
        let left = budget;
        for (let i = 0; i < b.length; i++) if (b[i] > 0) { const x = b[i] * monthRate(cards[i].apr); b[i] += x; interest += x; }
        const due = b.map((x, i) => (x > 0 ? Math.min(ruleMin(x, cards[i].apr), x) : 0));
        const all = due.reduce((s, v) => s + v, 0), share = all <= budget ? 1 : budget / all;
        for (let i = 0; i < b.length; i++) { const p = due[i] * share; b[i] -= p; left -= p; }
        for (const i of order) if (left > 0 && b[i] > 0) { const p = Math.min(left, b[i]); b[i] -= p; left -= p; }
        for (let i = 0; i < b.length; i++) if (b[i] > 0 && b[i] <= 1) b[i] = 0;
    }
    return { months, interest: Math.round(interest) };
}
const CARDS = [{ balance: 50000, apr: 42 }, { balance: 20000, apr: 24 }];
const twoCardSteps = [
    ...card(50000, 42, 2500),
    { tap: 'Add Card' },
    ...card(20000, 24, 1000, 2),
    { set: ['Monthly Budget', 8500] },
];
const aval = twoCards(CARDS, 8500, [0, 1]);   // card 1 has the higher APR
const snow = twoCards(CARDS, 8500, [1, 0]);   // card 2 has the smaller balance

// The tip compares with the user's own plan: default ₹2,500 a month; the next step is 1.5 × the Min Due
// typed (₹3,750, rounded to ₹3,800).
const own = fixedPlan(50000, 42, 2500), more = fixedPlan(50000, 42, 3800);

const seedEntry = (id, inputValues, primary) => ({ history: [{ id, calculatorId: 'cc-payoff', calculatorType: 'CC Payoff', inputValues, resultValues: { primary }, timestamp: 1 }] });

export default [
    // ₹50,000 at 42% paying ₹5,000 a month: 14 months, ₹15,832 interest (incl. GST)
    single('typical: ₹50,000 at 42%, ₹5,000 a month', 50000, 42, 2500, 5000),
    // ₹10,000 is also the typed Min Due; 5% of ₹2,07,200 is ₹10,360, which the app used to pay instead of ₹10,000
    single('typical: ₹2,00,000 at 36%, ₹10,000 a month', 200000, 36, 10000, 10000),
    // At the slider's lowest point the budget equals the minimum due typed in (₹2,500): 44 months, ₹58,033.
    single('the default plan pays the ₹2,500 a month it shows', 50000, 42, 2500, undefined),
    single('very small: ₹1,000 at 42%, ₹700 a month', 1000, 42, 0, 700),
    // before: ₹76,30,151; after: ₹76,95,056 (the plan pays ₹5,00,000 a month, not the rule's larger minimum)
    single('very large: ₹1 crore at 36%, ₹5,00,000 a month', 10000000, 36, 500000, undefined),
    single('boundary: 0% APR, ₹50,000, ₹5,000 a month (no interest)', 50000, 0, 2500, 5000),
    // W3-33: the budget goes up to the whole balance: ₹10,000 a month clears ₹50,000 at 42% in 6 months
    single('a budget of 4 × the minimum: ₹50,000 at 42%, ₹10,000 a month', 50000, 42, 2500, 10000),
    {
        tool: TOOL, route: ROUTE, mode: 'Manual Entry, one card', name: 'boundary: 0% APR is not "paying only the minimum"',
        steps: [...card(50000, 0, 2500), { set: ['Monthly Budget', 5000] }],
        see: [`No interest at 0%. You become debt-free ${minimumOnly(50000, 0).months - fixedPlan(50000, 0, 5000).months} months earlier.`],
        notSee: ["You're paying only the minimum"],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Manual Entry, one card', name: 'payment below the monthly interest: never paid off',
        // ₹50,000 at 42% + GST adds ₹2,065 of interest in a month; a ₹1,000 budget never clears it.
        steps: card(50000, 42, 1000),
        see: [`At ₹1,000 a month this balance is never paid off. Interest and GST alone are ${inr(50000 * monthRate(42))} a month.`],
        notSee: ['Debt Freedom Date'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Manual Entry, one card', name: 'a budget below this month\'s minimum due says so',
        // the rule's minimum on ₹50,000 + ₹2,065 = ₹52,065 is max(₹2,603.25, ₹1,822 + ₹521) → ₹2,604
        steps: card(50000, 42, 2500),
        see: [`Your budget is less than this month's minimum due of ${inr(ruleMin(50000 * (1 + monthRate(42)), 42))}.`],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Manual Entry, one card', name: 'monthly and daily interest tiles include the 18% GST like every other interest figure',
        steps: [...card(50000, 42, 2500), { set: ['Monthly Budget', 5000] }],
        // a month: 50,000 × 42%/12 × 1.18 = ₹2,065; a day: × 12 / 365 = ₹68
        expect: [{ label: 'Interest + GST a month', value: Math.round(50000 * monthRate(42)) }, { label: 'Interest + GST a day', value: Math.round(50000 * monthRate(42) * 12 / 365) }],
        see: [`Your debt costs ₹${Math.round(50000 * monthRate(42)).toLocaleString('en-IN')} a month in interest and GST alone.`],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Manual Entry, one card', name: 'the "pay more" tip is measured against the user\'s own plan',
        steps: card(50000, 42, 2500),
        see: [`${inr(1300)} more a month saves ${inr(own.interest - more.interest)} of interest, and you finish ${own.months - more.months} months sooner than your plan.`],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Minimum Payment Trap', name: 'the trap card says which minimum it assumes',
        steps: card(50000, 42, 2500),
        see: ["If you pay only the minimum due each month (worked out here as 5% of what you owe, or the month's interest plus 1% if that is more, at least ₹200)."],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Minimum Payment Trap', name: 'at 55% the minimum does not clear the balance in 50 years: no payoff date',
        // ₹50,000 at 55%: after 600 months of minimum payments a balance is still owed
        steps: [...card(50000, 55, 5000)],
        see: ['Not paid off in 50 years', 'Interest in 50 years'],
        // the rule rounds each minimum up to the rupee, so 600 months of floating-point rounding can move the total by a few rupees
        expect: [{ label: 'Minimum payments only', value: minimumOnly(50000, 55).interest, tol: 50 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Manual Entry, one card', name: 'a rate that looks monthly gets a question',
        steps: card(50000, 3.5, 2500),
        see: ['Is this the rate for a month? 3.5% a month is 42% a year.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Manual Entry, one card', name: 'zero balance: no plan, no NaN',
        steps: [{ set: ['Balance', ''] }],
        notSee: ['Debt Freedom Date', 'Minimum Payment Trap'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Avalanche', name: 'two cards: highest APR first',
        steps: [...twoCardSteps, { tap: 'Avalanche' }],
        see: ['Strategy Comparison', 'Payoff Order'],
        expect: [{ label: 'Total Debt', value: 70000 }, { label: 'Interest Cost', value: aval.interest }],
        expectText: [{ label: 'Debt Freedom Date', text: `${endMonth(aval.months)} ${aval.months} months`, within: 3 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Snowball', name: 'two cards: smallest balance first',
        steps: [...twoCardSteps, { tap: 'Snowball' }],
        expect: [{ label: 'Total Debt', value: 70000 }, { label: 'Interest Cost', value: snow.interest }],
        expectText: [{ label: 'Debt Freedom Date', text: `${endMonth(snow.months)} ${snow.months} months`, within: 3 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Load from My Cards', name: 'tab opens the saved cards (none for a new user)',
        steps: [{ tap: 'Load from My Cards' }],
        see: ['Add Your First Card'],
        notSee: ['[field] Min Due'],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ccp-1`, mode: 'Manual Entry', name: 'a history entry reopens with its card, budget and strategy, also after a refresh',
        seed: seedEntry('qa-ccp-1', { mode: 'manual', cards: [{ name: 'Card 1', balance: 80000, apr: 36, minDue: 4000 }], budget: 6000, strategy: 'avalanche' }, fixedPlan(80000, 36, 6000).interest),
        fields: { 'Card name': 'Card 1', Balance: 80000, 'Interest % a year': 36, 'Min Due': 4000, 'Monthly Budget': 6000 },
        expect: [{ label: 'Interest Cost', value: fixedPlan(80000, 36, 6000).interest }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-ccp-2`, mode: 'Manual Entry', name: 'an older entry (only the number of cards) still brings back its budget',
        seed: seedEntry('qa-ccp-2', { cards: 1, budget: 5000, strategy: 'avalanche' }, 1),
        fields: { Balance: 50000, 'Monthly Budget': 5000 },
    },
];
