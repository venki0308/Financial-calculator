// SIP calculator (/calculator/sip): Basic SIP, Step-Up SIP and Goal SIP, worked out here independently.
// The app treats every SIP as paid at the START of each month (the usual convention), at a monthly
// rate of (annual % / 12). The live tracker ("Already investing?") uses the app clock, fixed in the
// harness at 16 Nov 2026 10:30 IST.
const ROUTE = '/calculator/sip';
const TOOL = 'sip';

// ---- independent arithmetic ----
/** Value after `months` monthly payments made at the start of each month. */
const sipFV = (monthly, annualPct, months) => {
    let bal = 0;
    const r = annualPct / 1200;
    for (let k = 0; k < months; k++) bal = (bal + monthly) * (1 + r);
    return bal;
};
/** Step-up SIP: the monthly amount rises by `stepPct` at the start of every new year. */
const stepUpFV = (initial, stepPct, annualPct, years) => {
    const r = annualPct / 1200;
    let bal = 0, invested = 0, amt = initial;
    for (let y = 0; y < years; y++) {
        for (let m = 0; m < 12; m++) { bal = (bal + amt) * (1 + r); invested += amt; }
        amt = amt * (1 + stepPct / 100);
    }
    return { fv: bal, invested };
};
/** Monthly SIP (paid at the start of each month) that grows to `target` in `years`. */
const goalMonthly = (target, annualPct, years) => target / sipFV(1, annualPct, years * 12);

const basic = (name, monthly, rate, years, extra = {}) => {
    const fv = sipFV(monthly, rate, years * 12);
    const inv = monthly * years * 12;
    return {
        tool: TOOL, route: ROUTE, mode: 'Basic SIP', name,
        steps: [{ tap: 'Basic SIP' }, { set: ['Monthly Investment', monthly] }, { set: ['Expected Return (p.a.)', rate] }, { set: ['Time Period', years] }],
        see: ['[field] Monthly Investment', 'Expected Future Value'],
        notSee: ['[field] Target Amount', '[field] Annual Step-up (%)', 'Monthly SIP Required'],
        expect: [
            { label: 'Expected Future Value', value: fv, tol: 1 },
            { label: 'Invested', value: inv, tol: 1 },
            { label: 'Returns', value: fv - inv, tol: 1 },
        ],
        ...extra,
    };
};
const stepUp = (name, initial, step, rate, years) => {
    const { fv, invested } = stepUpFV(initial, step, rate, years);
    return {
        tool: TOOL, route: ROUTE, mode: 'Step-Up SIP', name,
        steps: [{ tap: 'Step-Up SIP' }, { set: ['Initial Monthly SIP', initial] }, { set: ['Annual Step-up (%)', step] }, { set: ['Expected Return (p.a.)', rate] }, { set: ['Time Period', years] }],
        see: ['[field] Annual Step-up (%)', 'Expected Future Value'],
        notSee: ['[field] Target Amount', 'Monthly SIP Required'],
        expect: [
            { label: 'Expected Future Value', value: fv, tol: 1 },
            { label: 'Invested', value: invested, tol: 1 },
            { label: 'Returns', value: fv - invested, tol: 2 },
        ],
    };
};
const goal = (name, target, years, rate) => {
    const m = goalMonthly(target, rate, years);
    const inv = m * years * 12;
    return {
        tool: TOOL, route: ROUTE, mode: 'Goal SIP', name,
        steps: [{ tap: 'Goal SIP' }, { set: ['Target Amount', target] }, { set: ['In how many years?', years] }, { set: ['Expected Return (p.a.)', rate] }],
        see: ['[field] Target Amount', 'Monthly SIP Required'],
        notSee: ['[field] Monthly Investment', 'Expected Future Value'],
        expect: [
            { label: 'Monthly SIP Required', value: m, tol: 1 },
            { label: 'Invested', value: inv, tol: 1 },
            { label: 'Returns', value: target - inv, tol: 1 },
        ],
    };
};

export default [
    // Basic SIP: "I invest ₹5,000 a month for 10 years at 12%, what will I have?"
    basic('typical: ₹5,000 a month, 12%, 10 years', 5000, 12, 10),
    basic('very small: ₹500 a month, 1%, 1 year', 500, 1, 1),
    basic('very large: ₹10,00,000 a month, 30%, 40 years (the maximum allowed)', 1000000, 30, 40),
    basic('boundary: 1 year at 12%', 7500, 12, 1),
    // 0% is below the allowed 1%: the field takes 1%, says so under the field (G3-10), and the figures
    // are the 1% figures (no NaN).
    {
        ...basic('boundary: 0% return is taken as 1% (the lowest allowed)', 5000, 1, 10),
        steps: [{ tap: 'Basic SIP' }, { set: ['Monthly Investment', 5000] }, { set: ['Expected Return (p.a.)', 0] }, { set: ['Time Period', 10] }],
        see: ['[field] Monthly Investment', 'Expected Future Value', 'Lowest allowed is 1%. We used 1%.'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Basic SIP', name: 'boundary: 50 years is taken as 40 (the highest allowed), with a line saying so',
        steps: [{ tap: 'Basic SIP' }, { set: ['Monthly Investment', 5000] }, { set: ['Expected Return (p.a.)', 12] }, { set: ['Time Period', 50] }],
        see: ['Highest allowed is 40 years. We used 40 years.'],
        expect: [{ label: 'Invested', value: 5000 * 480, tol: 1 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Basic SIP', name: 'blank amount: no NaN, the field falls back to the lowest amount and says so',
        steps: [{ tap: 'Basic SIP' }, { set: ['Monthly Investment', ''] }],
        see: ['Expected Future Value', 'No number entered. We used ₹500, the lowest allowed.'],
        expect: [{ label: 'Invested', value: 500 * 120, tol: 1 }],
    },
    // Cost of waiting: the same SIP and the same end date, started 1, 3, 5 years late.
    {
        tool: TOOL, route: ROUTE, mode: 'Basic SIP', name: 'cost of waiting: corpus given up by starting 1/3/5 years late',
        steps: [{ tap: 'Basic SIP' }, { set: ['Monthly Investment', 5000] }, { set: ['Expected Return (p.a.)', 12] }, { set: ['Time Period', 10] }],
        see: ['The Cost of Waiting'],
        expect: [
            { label: 'Start 1y late', value: -(sipFV(5000, 12, 120) - sipFV(5000, 12, 108)), tol: 1 },
            { label: 'Start 3y late', value: -(sipFV(5000, 12, 120) - sipFV(5000, 12, 84)), tol: 1 },
            { label: 'Start 5y late', value: -(sipFV(5000, 12, 120) - sipFV(5000, 12, 60)), tol: 1 },
        ],
    },

    // Step-Up SIP
    stepUp('typical: ₹5,000 rising 10% a year, 12%, 10 years', 5000, 10, 12, 10),
    stepUp('very small: ₹500 rising 1%, 1%, 1 year', 500, 1, 1, 1),
    stepUp('very large: ₹10,00,000 rising 20%, 30%, 40 years', 1000000, 20, 30, 40),
    stepUp('boundary: 1 year (no step-up happens inside the first year)', 10000, 50, 12, 1),
    stepUp('boundary: 100% step-up (the largest allowed), 5 years', 2000, 100, 10, 5),

    // Goal SIP: "I need ₹10 lakh in 5 years at 12%, how much a month?"
    goal('typical: ₹10,00,000 in 5 years at 12%', 1000000, 5, 12),
    goal('very small: ₹10,000 in 1 year at 1%', 10000, 1, 1),
    goal('very large: ₹100 crore in 40 years at 30%', 1000000000, 40, 30),
    goal('boundary: 1 year at 12%', 120000, 1, 12),
    goal('long: ₹1 crore in 25 years at 10%', 10000000, 25, 10),

    // Already investing? (tracker card): Basic SIP started 16 Nov 2025 = 13 instalments up to today, 16 Nov 2026.
    // Today's value is the value on the day of the 13th instalment: sum of 5,000 x 1.01^k, k = 0..12
    // (G3-05; before: 5,000 x ((1.01^13 - 1)/0.01) x 1.01 = ₹69,737, after: ₹69,047), labelled as an
    // estimate at the return typed (W1-56).
    {
        tool: TOOL, route: ROUTE, mode: 'Basic SIP / tracker', name: 'tracker: 13 instalments since 16 Nov 2025, value on the day of the 13th',
        steps: [{ tap: 'Basic SIP' }, { set: ['Monthly Investment', 5000] }, { set: ['Expected Return (p.a.)', 12] }, { set: ['Time Period', 10] }, { date: ['SIP Start Date', '2025-11-16'] }],
        see: ['Already investing?', 'Check your fund statement for the real value'],
        expect: [
            { label: 'Total Invested', value: 13 * 5000, tol: 1 },
            { label: "Today's value at 12% a year (estimate)", value: 5000 * (Math.pow(1.01, 13) - 1) / 0.01, tol: 1 },
        ],
    },
    // The full Live SIP Status card names the same figure "today's value", never "Future Value".
    {
        tool: TOOL, route: ROUTE, mode: 'Basic SIP / Live SIP Status', name: 'live status: today\'s value is not called "Future Value"',
        steps: [{ tap: 'Basic SIP' }, { set: ['Monthly Investment', 5000] }, { set: ['Expected Return (p.a.)', 12] }, { set: ['Time Period', 10] }, { date: ['SIP Start Date', '2025-11-16'] }, { scroll: 'bottom' }],
        see: ['Live SIP Status'],
        expect: [{ label: "Today's value at 12% a year (estimate)", at: 2, value: 5000 * (Math.pow(1.01, 13) - 1) / 0.01, tol: 1 }],
    },
    // Goal SIP tracker: the SIP being paid is the "Monthly SIP Required", not ₹0 (G3-03; before ₹0, after
    // 13 x ₹12,123 = ₹1,57,599).
    (() => {
        const m = goalMonthly(1000000, 12, 5);
        return {
            tool: TOOL, route: ROUTE, mode: 'Goal SIP / tracker', name: 'tracker in Goal SIP: counts the monthly SIP required, not ₹0',
            steps: [{ tap: 'Goal SIP' }, { set: ['Target Amount', 1000000] }, { set: ['In how many years?', 5] }, { set: ['Expected Return (p.a.)', 12] }, { date: ['SIP Start Date', '2025-11-16'] }],
            expect: [{ label: 'Total Invested', value: Math.round(m) * 13, tol: 13 }],
        };
    })(),
    // Step-Up SIP tracker: started 16 Nov 2024, so 12 x 5,000 + 12 x 5,500 + 1 x 6,050 invested by today
    // (G3-04; before 25 x 5,000 = ₹1,25,000, after ₹1,32,050). Value on the day of the 25th instalment.
    (() => {
        const amts = Array.from({ length: 25 }, (_, k) => 5000 * Math.pow(1.1, Math.floor(k / 12)));
        const value = amts.reduce((s, a, k) => s + a * Math.pow(1.01, 24 - k), 0);
        return {
            tool: TOOL, route: ROUTE, mode: 'Step-Up SIP / tracker', name: 'tracker in Step-Up SIP: the yearly step-up counts in the amount invested',
            steps: [{ tap: 'Step-Up SIP' }, { set: ['Initial Monthly SIP', 5000] }, { set: ['Annual Step-up (%)', 10] }, { set: ['Expected Return (p.a.)', 12] }, { set: ['Time Period', 10] }, { date: ['SIP Start Date', '2024-11-16'] }],
            expect: [
                { label: 'Total Invested', value: 12 * 5000 + 12 * 5500 + 6050, tol: 1 },
                { label: "Today's value at 12% a year (estimate)", value, tol: 1 },
            ],
        };
    })(),
    // The share card in Goal SIP leads with the target and works the multiplier as target ÷ total
    // invested (G3-02, W1-57; before 12,123 / 7,27,380 = 0.02x, after 10,00,000 / 7,27,380 = 1.37x).
    (() => {
        const m = Math.round(goalMonthly(1000000, 12, 5));
        return {
            tool: TOOL, route: ROUTE, mode: 'Goal SIP / share card', name: 'share card in Goal SIP: no "0.02x" multiplier (monthly SIP / total invested)',
            steps: [{ tap: 'Goal SIP' }, { set: ['Target Amount', 1000000] }, { set: ['In how many years?', 5] }, { set: ['Expected Return (p.a.)', 12] }, { scroll: 'bottom' }],
            see: ['My SIP Goal Plan', `${(1000000 / (m * 60)).toFixed(2)}x`, `₹${m.toLocaleString('en-IN')} a month for 5 years`],
            notSee: ['0.02x'],
        };
    })(),
    // The inflation card names its rate and lets the user change it (G3-06): 5%, the same starting value
    // as Lumpsum and Compound Interest (before: a fixed 6% that was never shown).
    (() => {
        const fv = sipFV(5000, 12, 120);
        const sentence = (i) => `At ${i}% inflation a year, ₹${Math.round(fv).toLocaleString('en-IN')} after 10 years is worth about this much in today's money`;
        return [
            {
                tool: TOOL, route: ROUTE, mode: 'Basic SIP / inflation card', name: 'inflation card names the rate it uses (5%)',
                steps: [{ tap: 'Basic SIP' }, { set: ['Monthly Investment', 5000] }, { set: ['Expected Return (p.a.)', 12] }, { set: ['Time Period', 10] }, { scroll: 'bottom' }],
                see: ['Inflation-Adjusted Value', '[field] Inflation (% a year) = 5'],
                expect: [{ label: sentence(5), value: fv / Math.pow(1.05, 10), tol: 1 }],
            },
            {
                tool: TOOL, route: ROUTE, mode: 'Basic SIP / inflation card', name: 'inflation card: 6% typed in the field',
                steps: [{ tap: 'Basic SIP' }, { set: ['Monthly Investment', 5000] }, { set: ['Expected Return (p.a.)', 12] }, { set: ['Time Period', 10] }, { scroll: 'bottom' }, { set: ['Inflation (% a year)', 6] }],
                expect: [{ label: sentence(6), value: fv / Math.pow(1.06, 10), tol: 1 }],
            },
        ];
    })(),

    // Reopening: a saved item and a history entry open in their own mode with every input, also after a
    // refresh; an older save (no id, no mode) still opens by its keys.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-sip-basic`, mode: 'Basic SIP / reopen', name: 'a saved Basic SIP reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-sip-basic', calculatorId: 'sip', calculatorType: 'SIP Calculator', inputValues: { mode: 'basic', monthly: 8000, rate: 11, years: 15, inflation: 6 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Monthly Investment': 8000, 'Expected Return (p.a.)': 11, 'Time Period': 15 },
        expect: [{ label: 'Expected Future Value', value: sipFV(8000, 11, 180), tol: 1 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-sip-stepup`, mode: 'Step-Up SIP / reopen', name: 'a saved Step-Up SIP reopens in Step-Up with the step-up',
        seed: { saved: [{ id: 'qa-sip-stepup', calculatorId: 'sip', calculatorType: 'SIP Calculator', inputValues: { mode: 'stepup', initial: 6000, stepUp: 8, rate: 13, years: 12, inflation: 5 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Initial Monthly SIP': 6000, 'Annual Step-up (%)': 8, 'Expected Return (p.a.)': 13, 'Time Period': 12 },
        expect: [{ label: 'Expected Future Value', value: stepUpFV(6000, 8, 13, 12).fv, tol: 1 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-sip-goal`, mode: 'Goal SIP / reopen', name: 'a history entry reopens in Goal SIP with the target',
        seed: { history: [{ id: 'qa-sip-goal', calculatorId: 'sip', calculatorType: 'SIP Calculator', inputValues: { mode: 'goal', target: 2500000, years: 8, rate: 10 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Target Amount': 2500000, 'In how many years?': 8, 'Expected Return (p.a.)': 10 },
        expect: [{ label: 'Monthly SIP Required', value: goalMonthly(2500000, 10, 8), tol: 1 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-sip-old`, mode: 'Step-Up SIP / reopen', name: 'a save from an older build (no id, no mode) opens in Step-Up by its keys',
        seed: { saved: [{ id: 'qa-sip-old', calculatorType: 'SIP Calculator', inputValues: { initial: 4000, stepUp: 5, rate: 12, years: 10 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Initial Monthly SIP': 4000, 'Annual Step-up (%)': 5 },
        expect: [{ label: 'Expected Future Value', value: stepUpFV(4000, 5, 12, 10).fv, tol: 1 }],
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'the Saved screen names the SIP mode in words',
        seed: { saved: [{ id: 'qa-sip-saved-2', calculatorId: 'sip', calculatorType: 'SIP Calculator', labels: { primary: 'sip.monthlySipRequired', target: 'sip.targetAmount' }, inputValues: { mode: 'goal', target: 1000000, years: 5, rate: 12 }, resultValues: { primary: 12123 }, timestamp: 1 }] },
        steps: [{ tap: 'SIP Calculator' }],
        see: ['Goal SIP', 'Monthly SIP Required', '₹12,123'],
    },
    // X-23 (owner, 29 Nov 2026): no "historically delivered strong returns" claim for long SIPs.
    {
        tool: TOOL, route: ROUTE, mode: 'Basic SIP', name: '15 years: the insight says the return is an assumption, no market claim',
        steps: [{ tap: 'Basic SIP' }, { set: ['Monthly Investment', 5000] }, { set: ['Expected Return (p.a.)', 12] }, { set: ['Time Period', 20] }],
        see: ['The return you enter is an assumption. Markets can give more, less or a loss.'],
        notSee: ['historically delivered'],
    },
].flat();
