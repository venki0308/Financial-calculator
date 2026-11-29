// The owner's six income tax cases (29 Nov 2026), the salaries of the earlier emulator checks, on the
// Income Tax screen in both regimes (FY 2026-27, resident individual below 60, salary only, no deductions):
//
//   salary       New regime   Old regime    how (independent working)
//   ₹5,00,000     NIL          NIL          new: taxable 4,25,000 → ₹1,250 → 87A → 0; old: taxable 4,50,000 → ₹10,000 → 87A → 0
//   ₹12,00,000    NIL          ₹1,63,800    old: taxable 11,50,000 → 12,500 + 1,00,000 + 45,000 = 1,57,500 + 4% cess
//   ₹12,75,000    NIL          ₹1,87,200    new: taxable exactly 12,00,000 → 87A → 0; old: 12,25,000 → 1,80,000 + cess
//   ₹12,85,000    ₹10,400      ₹1,90,320    new: taxable 12,10,000 → slab ₹61,500, 87A marginal relief caps it at the
//                                           ₹10,000 above ₹12 lakh → 10,000 + 400 cess; old: 12,35,000 → 1,83,000 + cess
//   ₹18,00,000    ₹1,50,800    ₹3,51,000    new: 17,25,000 → 20k+40k+60k+25k = 1,45,000 + cess; old: 17,50,000 → 3,37,500 + cess
//   ₹55,00,000    ₹13,81,380   ₹16,55,940   new: 54,25,000 → 12,07,500 + 10% surcharge 1,20,750 (no marginal relief:
//                                           2,48,250 over the ₹50 lakh tax < 4,25,000 of income above it) + cess;
//                                           old: 54,50,000 → 14,47,500 + 1,44,750 surcharge + cess
//
// Rules: New regime slabs and the ₹12 lakh 87A rebate with marginal relief, ₹75,000 standard deduction (Finance Act
// 2025, carried into the Income-tax Act 2025 for Tax Year 2026-27); old regime slabs, ₹50,000 standard deduction,
// 87A up to ₹5 lakh taxable; surcharge 10% above ₹50 lakh with marginal relief; 4% health and education cess.
// Source: https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1 and the Finance Act 2025.
const ROUTE = '/calculator/income-tax';
const TOOL = 'income-tax';
const SIX = [
    [500000, 0, 0],
    [1200000, 0, 163800],
    [1275000, 0, 187200],
    [1285000, 10400, 190320],
    [1800000, 150800, 351000],
    [5500000, 1381380, 1655940],
];
const inr = (n) => `₹${n.toLocaleString('en-IN')}`;

export default SIX.flatMap(([gross, newTax, oldTax]) => [
    {
        tool: TOOL, route: ROUTE, mode: 'New Regime, Annual Salary', name: `owner's case: ${inr(gross)} salary, New regime ${newTax ? inr(newTax) : 'NIL'}`,
        steps: [{ tap: 'Annual Salary' }, { set: ['Basic Salary', gross] }],
        expect: [{ label: 'Gross Annual Income', value: gross }, { label: 'Final Tax Liability', value: newTax }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Old Regime, Annual Salary', name: `owner's case: ${inr(gross)} salary, Old regime ${oldTax ? inr(oldTax) : 'NIL'}`,
        steps: [{ tap: 'Annual Salary' }, { tap: 'Old Regime' }, { set: ['Basic Salary', gross] }],
        expect: [{ label: 'Final Tax Liability', value: oldTax }],
    },
]);
