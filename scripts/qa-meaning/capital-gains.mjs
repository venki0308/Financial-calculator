// Capital Gains Tax (/calculator/capital-gains), resident individual, sales on or after 23 Jul 2024 (FY 2026-27):
//   gain = sale price − transfer expenses − purchase price (− cost of improvement for property);
//   equity / equity MF: long-term when held MORE than 12 months; LTCG 12.5% on the gain above ₹1.25 lakh a year,
//     STCG 20%;
//   debt MF bought on/after 1 Apr 2023: always at the slab rate (Sec 50AA); older units, property and gold: long-term when
//     held more than 24 months, 12.5% without indexation; land/building bought before 23 Jul 2024 may instead use 20%
//     with indexation (indexed cost = cost × CII of sale year / CII of purchase year), whichever is lower;
//   short-term non-equity gains at the slab rate picked; 4% cess on the tax. Surcharge is left out, as the screen says.
//   CII values are CBDT's (2015-16 = 254, 2026-27 = 384 as the app states; 384 was not checked here).
// App clock: 16 Nov 2026; defaults: equity, bought 16 Nov 2023, sold 16 Nov 2026, ₹5,00,000 → ₹9,00,000.
const ROUTE = '/calculator/capital-gains';
const TOOL = 'capital-gains';

const CII = { '2015-16': 254, '2026-27': 384 };
const TODAY = '2026-11-16';

function cg({ asset = 'equity', cost = 500000, sale = 900000, expenses = 0, improvement = 0, bought = '2023-11-16', sold = TODAY, slab = 30 }) {
    const p = new Date(bought), s = new Date(sold);
    // Listed securities (gold ETFs, listed bonds) are long-term after 12 months like equity (Income-tax Act 2025
    // s.2(101)(b)(i), https://egazette.gov.in/WriteReadData/2025/265620.pdf, "security listed in a recognised stock
    // exchange in India"; "security" as in SCRA 1956 s.2(h), which includes mutual fund units), then 12.5% (s.197),
    // without the ₹1.25 lakh equity exemption (s.198).
    const longAfter = new Date(p); longAfter.setMonth(longAfter.getMonth() + (asset === 'equity' || asset === 'listed' ? 12 : 24));
    const specified = asset === 'debtMF' && p >= new Date('2023-04-01');
    const isLong = !specified && s > longAfter;
    const gain = Math.max(0, sale - expenses) - cost - (asset === 'property' ? improvement : 0);
    let tax = 0, exemption = 0, rate = slab, indexed = null;
    if (gain > 0) {
        if (asset === 'equity') {
            if (isLong) { exemption = Math.min(125000, gain); rate = 12.5; } else rate = 20;
            tax = (gain - exemption) * rate / 100;
        } else if (isLong) {
            rate = 12.5; tax = gain * 0.125;
            if (asset === 'property' && p < new Date('2024-07-23')) {
                const fy = (d) => { const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-${String((y + 1) % 100).padStart(2, '0')}`; };
                const ic = cost * CII[fy(s)] / CII[fy(p)];
                const t20 = Math.max(0, sale - expenses - ic - improvement) * 0.2;
                indexed = { ic, from: CII[fy(p)], to: CII[fy(s)] };
                if (t20 < tax) { tax = t20; rate = 20; }
            }
        } else tax = gain * slab / 100;
    }
    const total = tax * 1.04;
    return { gain, isLong, total, cess: tax * 0.04, tax, exemption, rate, indexed, eff: gain > 0 ? total / gain * 100 : 0, net: Math.max(0, sale - expenses) - total };
}

const ASSET_TAB = { equity: 'Equity / Equity MF', debtMF: 'Debt MF', property: 'Property', gold: 'Physical gold / Other', listed: 'Listed (ETF, bonds)' };
const make = (name, inp, { breakdown = false, see = [], notSee = [], extra = {} } = {}) => {
    const r = cg(inp);
    const steps = [{ tap: ASSET_TAB[inp.asset || 'equity'] }];
    if (inp.bought) steps.push({ date: ['Purchase date', inp.bought] });
    if (inp.cost !== undefined) steps.push({ set: ['Purchase price', inp.cost] });
    if (inp.sale !== undefined) steps.push({ set: ['Sale price', inp.sale] });
    if (inp.expenses) steps.push({ set: ['Transfer expenses', inp.expenses] });
    if (inp.improvement) steps.push({ set: ['Cost of improvement', inp.improvement] });
    if (inp.slab && inp.slab !== 30) steps.push({ tap: `${inp.slab}%` });
    if (breakdown) steps.push({ tap: 'Calculation breakdown' });
    return {
        tool: TOOL, route: ROUTE, mode: `${ASSET_TAB[inp.asset || 'equity']}, ${r.isLong ? 'long-term' : 'short-term'}`, name, steps,
        see: [r.isLong ? 'Long-term' : 'Short-term', ...see],
        notSee,
        expect: [
            { label: 'Tax payable (incl. 4% cess)', value: r.total },
            { label: 'Capital gain', value: r.gain },
            { label: 'Effective rate on gain', value: r.eff, tol: 0.06 },
            { label: 'Net in hand after tax', value: r.net },
            ...(breakdown && r.gain > 0 ? [
                { label: 'Taxable gain', value: r.tax / r.rate * 100 },
                { label: 'Health & education cess 4%', value: r.cess },
                ...(r.exemption ? [{ label: 'LTCG exemption used', value: r.exemption }] : []),
                ...(r.indexed ? [{ label: `Indexed cost (CII ${r.indexed.from} → ${r.indexed.to})`, value: r.indexed.ic }] : []),
            ] : []),
        ],
        ...extra,
    };
};

export default [
    make('typical: equity held 3 years, ₹4,00,000 gain', {}, { breakdown: true, see: ['LTCG 12.5% above ₹1.25 lakh'] }),   // ₹35,750
    make('equity LTCG under ₹1.25 lakh is tax-free', { sale: 600000 }),
    make('equity short-term: bought 1 Jun 2026', { bought: '2026-06-01' }, { see: ['STCG 20%'] }),                         // ₹83,200
    make('holding boundary: bought 16 Nov 2025, sold on the anniversary, still short-term', { bought: '2025-11-16' },
        { see: ['Hold 1 more days to qualify as long-term'] }),
    make('holding boundary: bought 15 Nov 2025, one day past 12 months, long-term', { bought: '2025-11-15' }),
    make('property bought 2015: 20% with indexation is lower', { asset: 'property', bought: '2015-06-01', cost: 4000000, sale: 7000000 },
        { breakdown: true, see: ['20% with indexation', 'Lower of the two applies'] }),                                  // ₹1,98,173
    make('property bought 2015: 12.5% without indexation is lower', { asset: 'property', bought: '2015-06-01', cost: 2000000, sale: 6000000 },
        { breakdown: true }),                                                                                              // ₹5,20,000
    make('property bought after 23 Jul 2024: no indexation option', { asset: 'property', bought: '2024-08-01', cost: 5000000, sale: 6500000, expenses: 100000 }),
    make('property short-term at the 20% slab', { asset: 'property', bought: '2025-06-01', cost: 5000000, sale: 6000000, slab: 20 }),
    make('debt MF bought after 1 Apr 2023: slab rate whatever the holding', { asset: 'debtMF', bought: '2023-05-01', cost: 1000000, sale: 1200000 },
        { see: ['always taxed at your slab rate'] }),
    make('debt MF bought in 2022, held over 24 months: 12.5%', { asset: 'debtMF', bought: '2022-01-01', cost: 1000000, sale: 1300000 }),
    make('gold held 17 months: slab rate', { asset: 'gold', bought: '2025-06-01' }, { see: ['Gold ETFs, listed bonds'] }),
    // G1-44: a gold ETF held the same 17 months is long-term (12-month rule for listed securities): ₹4,00,000 gain ×
    // 12.5% × 1.04 = ₹52,000 (the "Gold / Other" tab taxed it at the 30% slab: ₹1,24,800).
    make('gold ETF (listed) held 17 months: long-term, 12.5%', { asset: 'listed', bought: '2025-06-01' }),
    make('listed bond held 10 months: short-term at the slab rate', { asset: 'listed', bought: '2026-01-01' }),
    make('very small: ₹1,000 equity short-term gain', { bought: '2026-06-01', cost: 10000, sale: 11000 }),
    // G1-45: surcharge is not applied; above ₹50 lakh of gain the card says so (cap 15% on capital gains:
    // incometaxindia.gov.in tax rates, "the maximum rate of surcharge on tax payable on such incomes shall be 15%").
    make('very large: ₹40 crore equity LTCG (surcharge left out, as the screen says)', { cost: 100000000, sale: 500000000 },
        { see: ['Surcharge is not included. On large gains it adds up to 15% of this tax.'] }),
    make('below ₹50 lakh of gain: no surcharge line', {}, { notSee: ['Surcharge is not included'] }),
    make('loss: sold for less', { sale: 400000 }, { see: ['Capital loss'] }),
    make('no gain: sold at cost is not called a loss', { sale: 500000 }, { notSee: ['Capital loss'], see: ['No gain, so no tax.'] }),
    make('zero amounts: nothing broken', { cost: 0, sale: 0 }, { notSee: ['Capital loss'] }),
    // ── Reopening: a history entry opens on its asset with every input, also after a refresh ──
    (() => {
        const r = cg({ asset: 'property', bought: '2015-06-01', cost: 4000000, sale: 7000000 });
        return {
            tool: TOOL, route: ROUTE + '?saved=qa-cg-1', mode: 'Property (reopened)', name: 'a history entry reopens on Property with its dates and amounts, also after a refresh',
            seed: { history: [{ id: 'qa-cg-1', calculatorId: 'capital-gains', calculatorType: 'Capital Gains', inputValues: { mode: 'property', purchaseDate: '2015-06-01', saleDate: TODAY, cost: 4000000, sale: 7000000, expenses: 0, improvement: 0, slabRate: 30 }, resultValues: { primary: r.total }, timestamp: 1 }] },
            see: ['[field] Cost of improvement'],
            fields: { 'Purchase price': 4000000, 'Sale price': 7000000 },
            expect: [{ label: 'Tax payable (incl. 4% cess)', value: r.total }],
            reload: true,
        };
    })(),
    {
        // An entry from before 29 Nov 2026 stored the asset as "asset".
        tool: TOOL, route: ROUTE + '?saved=qa-cg-old', mode: 'Gold / Other (reopened)', name: 'an older entry (asset stored as "asset") opens on its asset',
        seed: { history: [{ id: 'qa-cg-old', calculatorId: 'capital-gains', calculatorType: 'Capital Gains', inputValues: { asset: 'gold', purchaseDate: '2025-06-01', saleDate: TODAY, cost: 500000, sale: 900000, expenses: 0, improvement: 0, slabRate: 20 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Purchase price': 500000, 'Sale price': 900000 },
        expect: [{ label: 'Tax payable (incl. 4% cess)', value: cg({ asset: 'gold', bought: '2025-06-01', slab: 20 }).total }],
    },
];
