// GST calculator, every mode. Add GST: total = price × (1 + rate); remove GST: price = total ÷ (1 + rate);
// within a state the GST is split half CGST, half SGST/UTGST; between states it is all IGST.
// Slabs since 22 Sep 2025 (GST Council 56th meeting; PIB "GST Reforms 2025", 4 Sep 2025,
// https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/sep/doc202594628401.pdf: "The shift to a
// two-slab system of 5% and 18%, removing the earlier 12% and 28% rates"; 40% on luxury and sin goods;
// Notification 9/2025-Integrated Tax (Rate): 3% gold, silver, platinum, jewellery). 0% stays for nil-rated goods.
// Unused input credit (CGST Act s.54(3), as quoted by the Supreme Court in Union of India v. VKC Footsteps,
// 13 Sep 2021, https://api.sci.gov.in/supremecourt/2020/24110/24110_2020_33_1502_29954_Judgement_13-Sep-2021.pdf):
// "no refund of unutilized input tax credit shall be allowed in cases other than (i) zero rated supplies made
// without payment of tax; (ii) where the credit has accumulated on account of rate of tax on inputs being higher
// than the rate of tax on output supplies". Otherwise it stays in the credit ledger for the next return.
const ROUTE = '/calculator/gst';
const TOOL = 'gst';
const IGST_SWITCH = { tap: 'Inter-State (IGST)' };

const add = (name, price, rate, { igst = false } = {}) => {
    const g = price * rate / 100;
    return {
        tool: TOOL, route: ROUTE, mode: 'Standard / Add GST', name,
        steps: [{ tap: 'Add GST' }, { set: ['Base Amount (Excl. GST)', price] }, { tap: `${rate}%` }, ...(igst ? [IGST_SWITCH] : [])],
        see: ['[field] Base Amount (Excl. GST)', 'Final Amount'],
        notSee: igst ? ['CGST'] : ['IGST ('],
        expect: [
            { label: 'Final Amount', value: price + g },
            { label: 'Base Amount', value: price },
            ...(igst
                ? [{ label: `IGST (${rate}%)`, value: g }]
                : [{ label: `CGST (${rate / 2}%)`, value: g / 2 }, { label: `SGST/UTGST (${rate / 2}%)`, value: g / 2 }]),
            { label: 'Total GST', value: g },
        ],
    };
};

// The Remove GST tab (internally the old "reverse" mode).
const reverse = (name, total, rate) => {
    const base = total / (1 + rate / 100);
    return {
        tool: TOOL, route: ROUTE, mode: 'Reverse', name,
        steps: [{ tap: 'Remove GST' }, { set: ['Total Amount (Incl. GST)', total] }, { tap: `${rate}%` }],
        see: ['[field] Total Amount (Incl. GST)', 'Price before GST'],
        notSee: ['[field] Base Amount (Excl. GST)'],
        expect: [
            { label: 'Price before GST', value: base },
            { label: `CGST (${rate / 2}%)`, value: (total - base) / 2 },
            { label: 'Total GST', value: total - base },
        ],
    };
};

export default [
    add('typical: ₹10,000 at 18%, within the state', 10000, 18),
    add('slab 0%: nothing added', 10000, 0),
    add('slab 5%: ₹1,00,000', 100000, 5),
    add('slab 40%: ₹10 lakh', 1000000, 40),
    add('very small: ₹1 at 3%', 1, 3),
    add('very large: ₹50 crore at 18%', 500000000, 18),
    add('between states: all IGST', 10000, 18, { igst: true }),
    {
        // "Remove GST" (its own tab since the owner's decision G5-40) takes a price that already has GST in it;
        // the answer is the price before GST.
        // Before: headline "Final Amount ₹11,800" (the amount typed). After: "Price before GST ₹10,000".
        tool: TOOL, route: ROUTE, mode: 'Standard / Remove GST', name: 'remove GST: ₹11,800 at 18% is ₹10,000 before GST',
        steps: [{ tap: 'Remove GST' }, { set: ['Total Amount (Incl. GST)', 11800] }, { tap: '18%' }],
        see: ['[field] Total Amount (Incl. GST)'],
        notSee: ['Final Amount'],
        expect: [{ label: 'Price before GST', value: 10000 }, { label: 'Base Price', value: 10000 }, { label: 'Total GST', value: 1800 }],
    },
    reverse('typical: ₹1,18,000 at 18%', 118000, 18),
    reverse('slab 40%: ₹14,000', 14000, 40),
    reverse('slab 5%: ₹1,050', 1050, 5),
    {
        tool: TOOL, route: ROUTE, mode: 'Standard', name: 'slabs: only the rates notified since 22 Sep 2025',
        see: ['[button] 0%', '[button] 3%', '[button] 5%', '[button] 18%', '[button] 40%'],
        notSee: ['[button] 12%', '[button] 28%'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Profit Margin', name: 'profit: cost ₹1,000, selling ₹1,500 at 18%',
        steps: [{ tap: 'Profit' }, { set: ['Cost price (before GST)', 1000] }, { set: ['Selling price (before GST)', 1500] }, { tap: '18%' }],
        see: ['[field] Cost price (before GST)', '[field] Selling price (before GST)', 'GST Rate on Sale', 'GST rate on purchase'],
        notSee: ['[field] Base Amount (Excl. GST)'],
        expect: [
            { label: 'Total Amount (Incl. GST)', value: 1500 * 1.18 },
            // at: 2: the first "Profit" line is the tab of that name.
            { label: 'Profit', value: 500, at: 2 },
            { label: 'Net GST', value: 1500 * 0.18 - 1000 * 0.18 },
        ],
    },
    {
        // A margin is profit ÷ selling price: ₹500 on ₹1,500 is 33.3%. 50% is the markup on cost; both are named.
        tool: TOOL, route: ROUTE, mode: 'Profit Margin', name: 'profit margin is on the selling price (33.3%), not the cost (50%)',
        steps: [{ tap: 'Profit' }, { set: ['Cost price (before GST)', 1000] }, { set: ['Selling price (before GST)', 1500] }],
        see: [`Margin on selling price ${(500 / 1500 * 100).toFixed(1)}%`, 'Markup on cost 50.0%', `margin at ${(500 / 1500 * 100).toFixed(1)}%`],
        notSee: ['margin at 50.0%'],
    },
    {
        // G5-41: bought at 5%, sold at 18%: input credit 1,000 × 5% = ₹50; net GST 1,500 × 18% − 50 = ₹220.
        // Before, the sale rate was used for the purchase too (net ₹90).
        tool: TOOL, route: ROUTE, mode: 'Profit Margin', name: 'GST rate on purchase: bought at 5%, sold at 18%',
        steps: [{ tap: 'Profit' }, { set: ['Cost price (before GST)', 1000] }, { set: ['Selling price (before GST)', 1500] }, { tap: '18%' }, { tap: '5%', nth: 2 }],
        expect: [
            { label: 'GST on Purchase (ITC)', value: 1000 * 0.05 },
            { label: 'Net GST Payable', value: 1500 * 0.18 - 1000 * 0.05 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'ITC', name: 'ITC: ₹8,000 collected less ₹5,000 paid = ₹3,000 to pay',
        steps: [{ tap: 'Input credit' }, { set: ['GST Paid on Purchases', 5000] }, { set: ['GST Collected on Sales', 8000] }],
        see: ['[field] GST Paid on Purchases', '[field] GST Collected on Sales'],
        expect: [{ label: 'Net GST Payable', value: 3000 }],
    },
    {
        // Extra input tax credit is carried forward to the next return; a refund is only for zero-rated supplies
        // and an inverted duty structure (s.54(3)). The screen must not promise a refund.
        tool: TOOL, route: ROUTE, mode: 'ITC', name: 'ITC more than output tax: carried forward, not a refund',
        steps: [{ tap: 'Input credit' }, { set: ['GST Paid on Purchases', 8000] }, { set: ['GST Collected on Sales', 5000] }],
        see: ['₹3,000', 'carried forward to your next return'],
        notSee: ['Refund', 'eligible for refund'],
        expect: [{ label: 'Credit carried forward', value: 3000 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Invoice', name: 'invoice: one line ₹2,500 at 18%',
        steps: [{ tap: 'Invoice' }, { set: ['Price', 2500] }],
        see: ['Invoice Summary', 'Grand Total'],
        notSee: ['[field] Base Amount (Excl. GST)'],
        expect: [
            { label: 'Taxable Amount', value: 2500 },
            { label: 'CGST', value: 225 },
            { label: 'SGST/UTGST', value: 225 },
            { label: 'Grand Total', value: 2950 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Invoice', name: 'invoice: 5% line, between states (IGST)',
        steps: [{ tap: 'Invoice' }, IGST_SWITCH, { set: ['Price', 2500] }, { pick: ['GST %', '5%'] }],
        notSee: ['CGST', '12%', '28%'],
        expect: [{ label: 'Taxable Amount', value: 2500 }, { label: 'IGST', value: 125 }, { label: 'Grand Total', value: 2950 - 225 - 225 + 125 }],
    },
    {
        // The help sheet describes today's slabs.
        tool: TOOL, route: ROUTE, mode: 'Help', name: 'help text: no 12% or 28% slab',
        steps: [{ tap: 'About This Calculator' }],
        notSee: ['12%, 18%, or 28%'],
    },
    {
        // G5-40: one set of mode names: Add GST, Remove GST, Profit, Input credit, Invoice; no Standard / Reverse.
        tool: TOOL, route: ROUTE, mode: 'Tabs', name: 'one set of mode names',
        see: ['[button] Add GST', '[button] Remove GST', '[button] Profit', '[button] Input credit', '[button] Invoice'],
        notSee: ['[button] Standard', '[button] Reverse', '[button] Profit Margin', '[button] ITC'],
    },
    {
        // A save from the old Standard tab with its Add / Remove switch on Remove opens in the Remove GST tab.
        tool: TOOL, route: `${ROUTE}?saved=qa-gst-oldrm`, mode: 'Remove GST', name: 'an old Standard save with Remove GST opens in the Remove GST tab',
        seed: { saved: [{ id: 'qa-gst-oldrm', calculatorId: 'gst', calculatorType: 'GST Calculator (standard)', inputValues: { stdAmount: 5900, stdRate: 18, stdDirection: 'remove', isIGST: false }, resultValues: { primary: 5900 }, timestamp: 1 }] },
        fields: { 'Total Amount (Incl. GST)': 5900 },
        expect: [{ label: 'Price before GST', value: 5000 }],
    },    // Reopening: each mode comes back with its own inputs, also after a refresh; older saves (mode only in
    // their calculatorType) still open in their mode.
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-gst-1`, mode: 'Standard / Remove GST', name: 'a saved Remove GST reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-gst-1', calculatorId: 'gst', calculatorType: 'GST Calculator (standard)', inputValues: { mode: 'standard', stdAmount: 11800, stdRate: 18, stdDirection: 'remove', isIGST: false }, resultValues: { primary: 10000 }, timestamp: 1 }] },
        fields: { 'Total Amount (Incl. GST)': 11800 },
        expect: [{ label: 'Price before GST', value: 10000 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-gst-2`, mode: 'Profit Margin', name: 'a saved profit margin reopens with both GST rates',
        seed: { saved: [{ id: 'qa-gst-2', calculatorId: 'gst', calculatorType: 'GST Calculator (profit)', inputValues: { mode: 'profit', costPrice: 2000, sellingPrice: 2600, profitGstRate: 18, purchaseGstRate: 5 }, resultValues: { primary: 3068 }, timestamp: 1 }] },
        fields: { 'Cost price (before GST)': 2000, 'Selling price (before GST)': 2600 },
        expect: [{ label: 'Net GST Payable', value: 2600 * 0.18 - 2000 * 0.05 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-gst-old`, mode: 'ITC', name: 'an ITC save from an older build (no mode) opens in ITC',
        seed: { saved: [{ id: 'qa-gst-old', calculatorType: 'GST Calculator (itc)', inputValues: { purchaseGst: 2000, salesGst: 9000 }, resultValues: { primary: 7000 }, timestamp: 1 }] },
        fields: { 'GST Paid on Purchases': 2000, 'GST Collected on Sales': 9000 },
        expect: [{ label: 'Net GST Payable', value: 7000 }],
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'the Saved screen names the GST mode',
        seed: { saved: [{ id: 'qa-gst-3', calculatorId: 'gst', calculatorType: 'GST Calculator (reverse)', inputValues: { mode: 'reverse', stdAmount: 118000, stdRate: 18, isIGST: false }, resultValues: { primary: 100000 }, timestamp: 1 }] },
        see: ['GST Calculator', 'Remove GST'],
        notSee: ['reverse)'],
    },
];
