// HRA Calculator (/calculator/hra): exemption (old regime only) = the least of
//   1) HRA received, 2) 50% of Basic + DA in a metro city (40% elsewhere), 3) rent paid − 10% of Basic + DA;
// taxable HRA = HRA received − exemption; the "tax saved" tile is the exemption × the slab picked (as the screen says).
// Source: Income-tax Rules 2026, rule 279 (Table Sl. 1 and 2): 50% of salary for Mumbai, Kolkata, Delhi, Chennai,
// Hyderabad, Pune, Ahmedabad and Bengaluru, 40% for any other place; "salary" includes DA if part of the terms of
// employment (https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-03/En-Notified-IT-Rules-2026-20-03-2026.pdf,
// as recorded in seo/research/verified-facts-tax.md). Not in the new regime: Income-tax Act 2025 s.202(2)(a).
// Defaults on screen: old regime, annual view, Basic ₹40,000 a month, DA 0, HRA ₹20,000, rent ₹15,000, NOT a metro
// (the switch starts off since W1-25: on by default, people outside the listed cities got 50% instead of 40%).
const ROUTE = '/calculator/hra';
const TOOL = 'hra';

function hra({ basic, da = 0, hraRcvd, rent, metro = false }) {          // all ANNUAL amounts
    const bd = basic + da;
    const c1 = hraRcvd, c2 = bd * (metro ? 0.5 : 0.4), c3 = Math.max(0, rent - bd * 0.1);
    const exempt = Math.max(0, Math.min(c1, c2, c3));
    return { c1, c2, c3, exempt, taxable: Math.max(0, hraRcvd - exempt) };
}
const DEFAULT = { basic: 480000, da: 0, hraRcvd: 240000, rent: 180000 };
const METRO = 'Metro City Residence';

const annual = (name, inp, { slab = 30, insight = null, extra = {} } = {}) => {
    const r = hra({ ...DEFAULT, ...inp });
    const steps = [];
    if (inp.metro) steps.push({ tap: METRO });
    if (inp.basic !== undefined) steps.push({ set: ['Basic Salary (Annual)', inp.basic] });
    if (inp.da !== undefined) steps.push({ set: ['DA (Annual, optional)', inp.da] });
    if (inp.hraRcvd !== undefined) steps.push({ set: ['HRA Received (Annual)', inp.hraRcvd] });
    if (inp.rent !== undefined) steps.push({ set: ['Rent Paid (Annual)', inp.rent] });
    if (slab !== 30) steps.push({ tap: `${slab}%` });
    return {
        tool: TOOL, route: ROUTE, mode: `Old Regime, Annual view${inp.metro ? ', metro' : ''}`, name, steps,
        see: ['Annual', 'Exempted HRA', ...(insight ? [insight] : [])],
        expect: [
            { label: 'Exempted HRA', value: r.exempt },
            { label: 'Taxable HRA', value: r.taxable },
            { label: 'Total Received', value: inp.hraRcvd ?? DEFAULT.hraRcvd },
            { label: 'Estimated Tax Saved', value: r.exempt * slab / 100 },
        ],
        ...extra,
    };
};

export default [
    // W1-24: the rent insight says the exemption follows the rent actually paid (no advice to show more rent on paper).
    annual('defaults: ₹4,80,000 basic, ₹2,40,000 HRA, ₹1,80,000 rent, not a metro', {},
        { insight: 'Your rent is the limit here', extra: { notSee: ['increasing documented rent'] } }),
    annual('typical with DA: rent condition decides', { basic: 600000, da: 60000, hraRcvd: 300000, rent: 360000 }),
    annual('HRA received is the smallest', { basic: 600000, hraRcvd: 100000, rent: 300000 }, { insight: 'Your actual HRA received is the limiting factor' }),
    annual('40% of basic (not a metro) is the smallest', { basic: 300000, hraRcvd: 300000, rent: 600000 }, { insight: 'The 40% of Basic+DA rule is limiting your exemption' }),
    annual('metro: 50% of basic is the smallest', { metro: true, basic: 300000, hraRcvd: 300000, rent: 600000 }, { insight: 'The 50% of Basic+DA rule is limiting your exemption' }),
    annual('boundary: rent below 10% of basic gives nil exemption', { rent: 40000 }, { insight: 'Your HRA exemption is zero' }),
    annual('boundary: rent exactly 10% of basic gives nil exemption', { rent: 48000 }),
    annual('very large: ₹1.2 crore basic', { basic: 12000000, hraRcvd: 6000000, rent: 4800000 }),
    annual('very small: ₹12,000 basic a year', { basic: 12000, hraRcvd: 6000, rent: 6000 }),
    annual('zero HRA received: nothing exempt, nothing taxable', { hraRcvd: 0 }),
    annual('5% slab', {}, { slab: 5 }),
    {
        tool: TOOL, route: ROUTE, mode: 'Old Regime, Monthly view', name: 'monthly view shows the same figures ÷ 12',
        steps: [{ tap: 'Monthly' }],
        see: ['Monthly', '[field] HRA Received (Monthly)', '[field] Rent Paid (Monthly)', '[field] Basic Salary (Monthly)', '[field] DA (Monthly, optional)'],
        expect: [
            { label: 'Exempted HRA', value: 132000 / 12 },
            { label: 'Taxable HRA', value: 108000 / 12 },
            { label: 'Total Received', value: 20000 },
            { label: 'Estimated Tax Saved', value: 132000 * 0.3 / 12 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'New Regime', name: 'new regime: no exemption, all HRA taxable',
        steps: [{ tap: 'New Regime' }],
        see: ['HRA exemption disabled in New Regime'],
        notSee: ['Estimated Tax Saved'],
        expect: [{ label: 'Exempted HRA', value: 0 }, { label: 'Taxable HRA', value: 240000 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Old Regime, Calculation Breakdown', name: 'the three conditions add up to the result',
        steps: [{ tap: 'Calculation Breakdown' }],
        expect: [
            { label: 'Condition 1: Actual HRA Received', value: 240000 },
            { label: 'Condition 2: 40% of Basic+DA', value: 192000 },
            { label: 'Condition 3: Rent − 10% of Basic+DA', value: 132000 },
        ],
    },
    {
        // G1-29: the basic and DA fields carry their period, like HRA and rent.
        tool: TOOL, route: ROUTE, mode: 'Old Regime, Annual view', name: 'basic and DA fields say which period they are',
        steps: [],
        see: ['[field] Basic Salary (Annual)', '[field] DA (Annual, optional)'],
    },
    {
        // W1-25 / G1-32: the metro switch starts off, has a name and says Yes or No.
        tool: TOOL, route: ROUTE, mode: 'Old Regime', name: 'the metro switch starts off and is named',
        steps: [],
        see: ['[button] Metro City Residence', 'No'],
        notSee: ['(icon only)'],
    },
    // ── Reopening: a history entry comes back with every input, also after a refresh ──
    (() => {
        const r = hra({ basic: 600000, hraRcvd: 300000, rent: 360000, metro: true });
        return {
            tool: TOOL, route: `${ROUTE}?saved=qa-hra-1`, mode: 'Old Regime, Annual view (reopened)', name: 'a history entry reopens with its inputs and the metro choice, also after a refresh',
            seed: { history: [{ id: 'qa-hra-1', calculatorId: 'hra', calculatorType: 'HRA Calculator', inputValues: { taxRegime: 'old', viewMode: 'annual', basic: 50000, da: 0, hra: 25000, rent: 30000, isMetro: true, taxSlab: 20 }, resultValues: { primary: r.exempt }, timestamp: 1 }] },
            see: ['Yes'],
            fields: { 'Basic Salary (Annual)': 600000, 'HRA Received (Annual)': 300000, 'Rent Paid (Annual)': 360000 },
            expect: [{ label: 'Exempted HRA', value: r.exempt }, { label: 'Estimated Tax Saved', value: r.exempt * 0.2 }],
            reload: true,
        };
    })(),
];
