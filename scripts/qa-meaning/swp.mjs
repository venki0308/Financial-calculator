// SWP calculator (/calculator/swp): a corpus earns the monthly rate (annual % / 12) and pays a fixed
// withdrawal at the end of every month; the last withdrawal is whatever is left. Worked out here
// independently.
const ROUTE = '/calculator/swp';
const TOOL = 'swp';

function swp(p, w, ratePct, years) {
    const r = ratePct / 1200;
    let bal = p, withdrawn = 0, outMonth = null;
    for (let m = 1; m <= years * 12; m++) {
        bal *= 1 + r;
        if (bal >= w) { bal -= w; withdrawn += w; }
        else { withdrawn += bal; bal = 0; }
        if (bal <= 0) { outMonth = m; break; }
    }
    return { final: bal, withdrawn, outMonth };
}
/** Months the corpus lasts with no end date (null if the growth covers the withdrawal). */
function lifespan(p, w, ratePct) {
    const r = ratePct / 1200;
    if (p * r >= w) return null;
    let bal = p;
    for (let m = 1; m <= 1200; m++) { bal = bal * (1 + r) - w; if (bal <= 0) return m; }
    return null;
}
const maxWithdrawal = (p, ratePct, years) => { const r = ratePct / 1200, n = years * 12; return r > 0 ? p * r / (1 - Math.pow(1 + r, -n)) : p / n; };

const steps = (p, w, rate, years) => [{ set: ['Total Investment', p] }, { set: ['Monthly Withdrawal', w] }, { set: ['Return Rate', rate] }, { set: ['Time (Years)', years] }];

const core = (name, p, w, rate, years, extra = {}) => {
    const s = swp(p, w, rate, years);
    return {
        tool: TOOL, route: ROUTE, mode: 'SWP', name,
        steps: steps(p, w, rate, years),
        see: ['Final Balance', s.outMonth ? `Corpus runs out in Year ${Math.ceil(s.outMonth / 12)}` : 'Sustainable'],
        notSee: s.outMonth ? [] : ['Depleted Early'],
        expect: [
            { label: 'Final Balance', value: s.final, tol: 1 },
            { label: 'Total Withdrawn', value: s.withdrawn, tol: 1 },
            { label: 'Total Invested', value: p, tol: 1 },
        ],
        ...extra,
    };
};

export default [
    core('typical: ₹10,00,000, ₹10,000 a month, 8%, 10 years', 1000000, 10000, 8, 10),
    core('runs out: ₹10,00,000, ₹20,000 a month, 8%, 10 years', 1000000, 20000, 8, 10),
    core('withdrawal larger than the corpus: ₹1,00,000 corpus, ₹2,00,000 a month', 100000, 200000, 8, 1),
    core('very small: ₹1,000 corpus, ₹10 a month, 1%, 1 year', 1000, 10, 1, 1),
    core('very large: ₹10 crore, ₹1,00,000 a month, 12%, 40 years (growth beats the withdrawal)', 100000000, 100000, 12, 40),
    core('boundary: 1 year', 500000, 20000, 6, 1),
    // Exactly enough: ₹12,00,000 at 0% pays ₹10,000 for all 120 months. That is not "Depleted Early" (G3-28).
    core('0% and exactly enough for the whole plan: all 120 withdrawals are paid', 1200000, 10000, 0, 10,
        { see: ['Final Balance', 'Lasts the full plan'], notSee: ['Depleted Early', 'Corpus runs out'] }),
    // Sustainability Check: the rate is the user's own withdrawal rate, not a "safe" one (G3-27, W2-01);
    // the risk comes from this plan's own result: it lasts the 10 years but runs out later = Moderate.
    {
        tool: TOOL, route: ROUTE, mode: 'SWP / Sustainability Check', name: 'withdrawal rate, lifespan and the largest withdrawal for 10 years',
        steps: [...steps(1000000, 10000, 8, 10), { tap: 'Sustainability Check' }],
        see: ['Moderate Risk'],
        notSee: ['Safe Withdrawal Rate'],
        expect: [
            { label: 'Your withdrawal rate (a year)', value: 12, tol: 0.06 },
            { label: 'At 8% returns', value: Math.floor(maxWithdrawal(1000000, 8, 10)), tol: 1 },
        ],
        // "13.8y" as text: the harness reads a figure followed straight by a letter as 13
        expectText: [{ label: 'Corpus Lifespan', text: `${(lifespan(1000000, 10000, 8) / 12).toFixed(1)}y` }],
    },
    // W2-02: ₹50 lakh, ₹30,000 a month at 8% earns ₹33,333 a month, so it never runs out: Low Risk, not High.
    {
        tool: TOOL, route: ROUTE, mode: 'SWP / Sustainability Check', name: 'growth covers the withdrawal: Low Risk, not High Risk',
        steps: [...steps(5000000, 30000, 8, 25), { tap: 'Sustainability Check' }],
        see: ['Low Risk', '∞'],
        notSee: ['High Risk'],
        expect: [{ label: 'Your withdrawal rate (a year)', value: 30000 * 12 / 5000000 * 100, tol: 0.06 }],
    },
    // Inflation Impact must show what ₹10,000 a month is worth after 10 years at 5% inflation
    // (G3-29: 10,000 / 1.05^10 = ₹6,139).
    {
        tool: TOOL, route: ROUTE, mode: 'SWP / Sustainability Check', name: 'inflation impact shows the real value of the withdrawal',
        steps: [...steps(1000000, 10000, 8, 10), { tap: 'Sustainability Check' }],
        see: ['Inflation Impact', `At 5% inflation, ₹10,000 a month will buy only what ₹${Math.round(10000 / Math.pow(1.05, 10)).toLocaleString('en-IN')} buys today after 10 years.`],
    },
    // What-If Simulator: the year the corpus runs out must be on the card.
    (() => {
        const r = 8 / 1200; let bal = 1000000, m = 0;
        while (bal > 0 && m < 120) { m++; bal = bal * (1 + r) - 20000; }
        return {
            tool: TOOL, route: ROUTE, mode: 'SWP / What-If Simulator', name: 'simulator says in which year the corpus runs out',
            steps: [...steps(1000000, 20000, 8, 10), { tap: 'What-If Simulator' }],
            // anchored to the simulator card: the Smart Insight also says "depletes in year N"
            expectText: [{ label: 'Simulated Final Balance', within: 3, text: `Runs out in year ${Math.ceil(m / 12)}` }],
        };
    })(),
    {
        tool: TOOL, route: ROUTE, mode: 'SWP', name: 'blank corpus: no NaN or Infinity',
        steps: [{ set: ['Total Investment', ''] }, { tap: 'Sustainability Check' }],
        see: ['Final Balance'],
    },
    // Reopening: a saved item opens with every input, also after a refresh.
    (() => {
        const s = swp(1500000, 12000, 7, 15);
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-swp-1`, mode: 'SWP / reopen', name: 'a saved item reopens with its inputs, also after a refresh',
            seed: { saved: [{ id: 'qa-swp-1', calculatorId: 'swp', calculatorType: 'swp', inputValues: { principal: 1500000, withdrawal: 12000, rate: 7, years: 15, inflation: 6, name: 'Pension' }, resultValues: { primary: 1 }, timestamp: 1 }] },
            fields: { 'Total Investment': 1500000, 'Monthly Withdrawal': 12000, 'Return Rate': 7, 'Time (Years)': 15 },
            expect: [{ label: 'Final Balance', value: s.final, tol: 1 }],
            reload: true,
        };
    })(),
    // The Saved card (G3-31): the headline is the final balance, ₹0 when nothing is left (not the
    // corpus), and the money taken out is called "Total Withdrawn", never "Returns".
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'saved SWP card: ₹0 final balance stays ₹0, total withdrawn named as such',
        seed: { saved: [{ id: 'qa-swp-2', calculatorId: 'swp', calculatorType: 'swp', labels: { primary: 'swp.finalBalance', totalWithdrawn: 'swp.totalWithdrawn' }, inputValues: { principal: 1200000, withdrawal: 10000, rate: 0, years: 10 }, resultValues: { primary: 0, totalWithdrawn: 1200000, invested: 1200000 }, timestamp: 1 }] },
        steps: [{ tap: 'SWP Calculator' }],
        see: ['Final Balance', '₹0', 'Total Withdrawn'],
        notSee: ['Returns'],
    },
];
