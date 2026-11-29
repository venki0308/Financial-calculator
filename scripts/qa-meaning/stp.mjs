// STP calculator (/calculator/stp): money sits in a source fund and is moved to a target fund in
// instalments. Each period the source earns its rate first, then the transfer goes out; tax is the slab
// rate on the gain part of what is moved (average cost), the exit load applies to transfers in the first
// 12 months, and what is left buys target-fund units at a NAV that grows at the target rate.
// Fixed: the same amount each time. Capital ("Growth only"): only the growth of that period. (Flex, the base amount,
// times the multiplier on every 3rd instalment, was removed on 29 Nov 2026.) Worked out here independently.
const ROUTE = '/calculator/stp';
const TOOL = 'stp';

function stp({ initial, transfer = 0, src, tgt, months, freq = 'Monthly', type = 'fixed', exitPct = 0, slab = 20, base = 0, mult = 1.5, minCap = 500 }) {
    const step = freq === 'Quarterly' ? 3 : 1;            // months per instalment (weekly is not modelled here)
    const n = Math.floor(months / step);
    const rs = src / 100 * step / 12, rt = tgt / 100 * step / 12;
    let source = initial, cost = initial, units = 0, moved = 0, out = null;
    for (let i = 1; i <= n && source > 0; i++) {
        const growth = source * rs;
        const value = source + growth;
        let t = type === 'capital' ? (growth >= minCap ? growth : 0) : type === 'flex' ? (i % 3 === 0 ? base * mult : base) : transfer;
        t = Math.min(t, value);
        const gainShare = value > 0 ? Math.max(0, (value - cost) / value) : 0;
        const tax = t * gainShare * slab / 100;
        const load = i * step <= 12 ? t * exitPct / 100 : 0;
        cost = value > 0 ? cost * (value - t) / value : cost;
        source = value - t;
        if (source < 1) { source = 0; if (out === null) out = i; }
        moved += t;
        units += (t - tax - load) / (100 * Math.pow(1 + rt, i));
    }
    const targetValue = units * 100 * Math.pow(1 + rt, n);
    const lumpsum = initial * Math.pow(1 + tgt / 1200, n * step);
    return { source, targetValue, total: source + targetValue, moved, out, lumpsum };
}

const setCommon = (o) => [
    { set: ['Initial Investment in Source Fund', o.initial] },
    { set: ['Source Return (p.a.)', o.src] }, { set: ['Target Return (p.a.)', o.tgt] },
    { set: ['Duration (Months)', o.months] }, { set: ['Exit Load', o.exitPct ?? 0] }, { set: ['Tax Slab', o.slab ?? 20] },
    ...(o.freq && o.freq !== 'Monthly' ? [{ tap: o.freq }] : []),
];
const fixed = (name, o, extra = {}) => {
    const r = stp({ ...o, type: 'fixed' });
    return {
        tool: TOOL, route: ROUTE, mode: 'Fixed', name,
        steps: [{ tap: 'Fixed' }, ...setCommon(o), { set: ['Transfer Amount per Installment', o.transfer] }],
        see: ['[field] Transfer Amount per Installment', 'Total Portfolio Value'],
        notSee: ['[field] Dip Multiplier', '[field] Minimum Transfer Threshold'],
        expect: [
            { label: 'Total Portfolio Value', value: r.total, tol: 2 },
            { label: 'Target Fund Value', value: r.targetValue, tol: 2 },
            { label: 'Source Remaining', value: r.source, tol: 1 },
            { label: 'Transferred', value: r.moved, tol: 1 },
            { label: 'Lumpsum Direct', value: r.lumpsum, tol: 1 },
        ],
        ...extra,
    };
};

export default [
    fixed('typical: ₹15 lakh, ₹50,000 a month, 7% → 12%, 12 months, 20% slab', { initial: 1500000, transfer: 50000, src: 7, tgt: 12, months: 12 }),
    fixed('very small: ₹10,000, ₹500 a month, 1% → 1%, 1 month, no tax', { initial: 10000, transfer: 500, src: 1, tgt: 1, months: 1, slab: 0 }),
    fixed('very large: ₹10 crore, ₹50 lakh a month, 30% → 30%, 120 months', { initial: 100000000, transfer: 5000000, src: 30, tgt: 30, months: 120 }),
    fixed('quarterly: ₹15 lakh, ₹1,50,000 a quarter, 12 months', { initial: 1500000, transfer: 150000, src: 7, tgt: 12, months: 12, freq: 'Quarterly' }),
    fixed('exit load 1% on transfers in the first 12 months, 18 months', { initial: 1500000, transfer: 50000, src: 7, tgt: 12, months: 18, exitPct: 1 }),
    // Transfers larger than the source: the source runs out in month 3.
    (() => {
        const o = { initial: 100000, transfer: 50000, src: 7, tgt: 12, months: 12 };
        const r = stp({ ...o, type: 'fixed' });
        return fixed('source runs out: ₹1,00,000 with ₹50,000 a month', o, { see: ['Total Portfolio Value', `Source fund runs out in month ${r.out}`] });
    })(),
    // Weekly (W2-07): the app counts a week as 1/4.33 of a month, so 12 months hold floor(12 × 4.33) = 51
    // transfers. ₹15 lakh at 7% with ₹50,000 a week runs out at a transfer number, which falls in about
    // month round(n / 4.33); the screen must not call the transfer number a month.
    (() => {
        const step = 1 / 4.33, n = Math.floor(12 / step), rs = 0.07 * step / 12;
        let src = 1500000, out = null;
        for (let i = 1; i <= n && src > 0; i++) { src = src * (1 + rs) - Math.min(50000, src * (1 + rs)); if (src < 1) { src = 0; out = i; } }
        const month = Math.max(1, Math.round(out * step));
        return {
            tool: TOOL, route: ROUTE, mode: 'Fixed (Weekly)', name: 'weekly: the source runs out at a transfer number, with its month',
            steps: [{ tap: 'Fixed' }, ...setCommon({ initial: 1500000, src: 7, tgt: 12, months: 12 }), { tap: 'Weekly' }, { set: ['Transfer Amount per Installment', 50000] }],
            see: [`Source fund runs out at transfer ${out} (about month ${month})`],
            notSee: [`month ${out}`],
        };
    })(),
    // Capital ("Growth only", G3-34): only the growth moves; the source stays at ₹15 lakh.
    (() => {
        const o = { initial: 1500000, src: 7, tgt: 12, months: 12, minCap: 500 };
        const r = stp({ ...o, type: 'capital' });
        return {
            tool: TOOL, route: ROUTE, mode: 'Capital', name: 'capital appreciation: only the growth is moved',
            steps: [{ tap: 'Growth only' }, ...setCommon(o), { set: ['Minimum Transfer Threshold', 500] }],
            see: ['[field] Minimum Transfer Threshold'],
            notSee: ['[field] Transfer Amount per Installment', '[field] Dip Multiplier'],
            expect: [
                { label: 'Source Remaining', value: r.source, tol: 1 },
                { label: 'Transferred', value: r.moved, tol: 1 },
                { label: 'Total Portfolio Value', value: r.total, tol: 2 },
            ],
        };
    })(),
    // Capital with a threshold above the monthly growth: nothing moves.
    {
        tool: TOOL, route: ROUTE, mode: 'Capital', name: 'capital: growth below the threshold is not moved',
        steps: [{ tap: 'Growth only' }, ...setCommon({ initial: 100000, src: 6, tgt: 12, months: 6 }), { set: ['Minimum Transfer Threshold', 1000] }],
        expect: [{ label: 'Transferred', value: 0, tol: 0.5 }],
    },
    // The Flex type was removed (owner, 29 Nov 2026, G3-33): only Fixed and Growth only are offered.
    {
        tool: TOOL, route: ROUTE, mode: 'Types', name: 'no Flex type: only Fixed and Growth only',
        steps: [],
        see: ['[button] Fixed', '[button] Growth only'],
        notSee: ['[button] Flex', '[field] Dip Multiplier', 'markets dip'],
    },
    // Portfolio Breakdown: the two shares add up to 100%.
    (() => {
        const r = stp({ initial: 1500000, transfer: 50000, src: 7, tgt: 12, months: 12, type: 'fixed' });
        const srcPct = Math.round(r.source / r.total * 100);
        return {
            tool: TOOL, route: ROUTE, mode: 'Fixed / Portfolio Breakdown', name: 'breakdown percentages add up to 100',
            steps: [{ tap: 'Fixed' }, ...setCommon({ initial: 1500000, src: 7, tgt: 12, months: 12 }), { set: ['Transfer Amount per Installment', 50000] }],
            expectText: [
                // "₹6,74,527 (45%)" is read as the lines "₹6,74,527", "(", "45", "%)"
                { label: 'Source Residual', within: 4, text: `( ${srcPct} %)` },
                { label: 'Target Accumulated', within: 4, text: `( ${100 - srcPct} %)` },
            ],
        };
    })(),
    // Exit load: the rule it uses is on the screen (G3-36).
    {
        tool: TOOL, route: ROUTE, mode: 'Fixed', name: 'exit load field says it applies to the first 12 months',
        steps: [{ tap: 'Fixed' }],
        see: ['Charged on transfers in the first 12 months.'],
    },
    // No promises about risk and no market return figures (G3-35); an investment is not saved "to My Loans" (G3-37, W2-09).
    {
        tool: TOOL, route: ROUTE, mode: 'Fixed', name: 'no risk promise, no market return figure, an investment is saved as a plan',
        steps: [{ tap: 'Fixed' }, ...setCommon({ initial: 1500000, src: 7, tgt: 8, months: 12 }), { set: ['Transfer Amount per Installment', 50000] }],
        see: ['Save this plan', 'STP start date (saved with the plan)', 'does not model market ups and downs', 'The return you enter is an assumption. Markets can give more, less or a loss.'],
        notSee: ['reduces risk', 'downside', '11–13%', 'Large cap', 'Save to My Loans', 'for tracking'],
    },
    // Reopening: each STP type opens with its own inputs, also after a refresh; an older save that stored
    // `stpType` instead of `mode` still opens in its type.
    (() => {
        const o = { initial: 2000000, transfer: 100000, src: 6.5, tgt: 11, months: 18 };
        const r = stp({ ...o, type: 'fixed', slab: 30 });
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-stp-fixed`, mode: 'Fixed / reopen', name: 'a saved Fixed STP reopens with its inputs, also after a refresh',
            seed: { saved: [{ id: 'qa-stp-fixed', calculatorId: 'stp', calculatorType: 'STP Calculator', inputValues: { mode: 'fixed', initialAmount: 2000000, transferAmount: 100000, frequency: 'monthly', sourceRate: 6.5, targetRate: 11, durationMonths: 18, exitLoadPercent: 0, taxSlabPercent: 30 }, resultValues: { primary: 1 }, timestamp: 1 }] },
            fields: { 'Initial Investment in Source Fund': 2000000, 'Transfer Amount per Installment': 100000, 'Source Return (p.a.)': 6.5, 'Target Return (p.a.)': 11, 'Duration (Months)': 18, 'Tax Slab': 30 },
            expect: [{ label: 'Total Portfolio Value', value: r.total, tol: 2 }],
            reload: true,
        };
    })(),
    // A Flex save from before the removal opens as Fixed, transferring its base amount.
    (() => {
        const r = stp({ initial: 1200000, transfer: 40000, src: 7, tgt: 12, months: 12, type: 'fixed' });
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-stp-flex`, mode: 'Fixed / reopen', name: 'an old Flex history entry opens as Fixed with its base amount',
            seed: { history: [{ id: 'qa-stp-flex', calculatorId: 'stp', calculatorType: 'STP Calculator', inputValues: { mode: 'flex', initialAmount: 1200000, flexBaseAmount: 40000, flexMultiplier: 2, frequency: 'monthly', sourceRate: 7, targetRate: 12, durationMonths: 12, exitLoadPercent: 0, taxSlabPercent: 20 }, resultValues: { primary: 1 }, timestamp: 1 }] },
            fields: { 'Transfer Amount per Installment': 40000 },
            expect: [{ label: 'Transferred', value: r.moved, tol: 1 }],
        };
    })(),
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-stp-old`, mode: 'Capital / reopen', name: 'an older save (stpType, no id) opens in Growth only',
        seed: { saved: [{ id: 'qa-stp-old', calculatorType: 'STP Calculator', inputValues: { initialAmount: 900000, transferAmount: 50000, sourceRate: 8, targetRate: 12, durationMonths: 24, stpType: 'capital', name: 'old' }, resultValues: { primary: 1 }, timestamp: 1 }] },
        see: ['[field] Minimum Transfer Threshold'],
        fields: { 'Initial Investment in Source Fund': 900000, 'Source Return (p.a.)': 8, 'Duration (Months)': 24 },
    },
];
