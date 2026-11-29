// Break-even: units = fixed costs ÷ (selling price − variable cost), rounded up to a whole unit;
// revenue = units × price; contribution margin % = (price − variable) ÷ price. With price at or below the
// variable cost each unit loses money and there is no break-even point.
const ROUTE = '/calculator/break-even';
const TOOL = 'break-even';

const be = (name, fixed, price, variable) => {
    const c = price - variable;
    const units = Math.ceil(fixed / c);
    return {
        tool: TOOL, route: ROUTE, name,
        steps: [{ set: ['Fixed Costs', fixed] }, { set: ['Selling Price / Unit', price] }, { set: ['Variable Cost / Unit', variable] }],
        see: ['Units to Break Even', 'for one period, for example one month'],
        notSee: ['can never break even'],
        expect: [
            { label: 'Units to Break Even', value: units },
            { label: 'Break-Even Revenue', value: units * price },
            { label: 'Margin / Unit', value: c },
            { label: 'Contribution Margin', value: c / price * 100, tol: 0.05 },
        ],
    };
};

// Price ₹200 = cost ₹200: margin 0%. Price ₹100, cost ₹120: margin (100 − 120) ÷ 100 = −20.0% (was shown as 0%).
const never = (name, price, variable) => ({
    tool: TOOL, route: ROUTE, name,
    steps: [{ set: ['Fixed Costs', 50000] }, { set: ['Selling Price / Unit', price] }, { set: ['Variable Cost / Unit', variable] }],
    see: ['can never break even', 'No break-even: the price must be more than the variable cost.'],
    // Neither the tiles, the chart line nor the share card may say the business breaks even at 0 units / ₹0.
    notSee: ['0 Units', 'Revenue Target: ₹0', 'Break-Even Revenue', 'Break-even occurs at'],
    expect: [{ label: 'Contribution Margin', value: (price - variable) / price * 100, tol: 0.05 }],
});

export default [
    be('typical: ₹50,000 fixed, ₹200 price, ₹120 variable', 50000, 200, 120),
    be('fraction rounds up: 333.3 units means 334', 1000, 7, 4),
    be('very large: ₹1 crore fixed, ₹1 margin per unit', 10000000, 1000, 999),
    be('very small: no fixed costs, break-even at 0 units', 0, 200, 120),
    never('boundary: price equal to variable cost', 200, 200),
    never('price below variable cost', 100, 120),
    {
        // Saved card: break-even is a number of units, not rupees (625 units, revenue ₹1,25,000).
        tool: TOOL, route: ROUTE, name: 'saved card: the units are not shown as ₹',
        steps: [{ tap: 'Save Calculation' }, { tap: 'profile' }, { tap: 'Saved' }, { tap: 'Break Even Calculator' }],
        see: ['Break', '625'],
        notSee: ['₹625'],
    },
    {
        // W3-01: the What-If sliders start from the figures entered above. ₹30,000 fixed, ₹500 price, ₹150 cost
        // = 86 units; at ₹600 it is 30,000 ÷ (600 − 150) = 67 units (the app said 105, from the first defaults).
        tool: TOOL, route: ROUTE, name: 'what-if: a higher price lowers the break-even from the entered figures',
        steps: [{ set: ['Fixed Costs', 30000] }, { set: ['Selling Price / Unit', 500] }, { set: ['Variable Cost / Unit', 150] }, { set: ['Selling Price', 600] }],
        expect: [{ label: 'Units to Break Even', value: Math.ceil(30000 / 350) }],
        expectText: [{ label: 'Break-Even Units', text: String(Math.ceil(30000 / 450)), within: 4 }],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-be-1`, name: 'a saved break-even reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-be-1', calculatorId: 'break-even', calculatorType: 'Break-Even Calculator', inputValues: { fixed: 9000, price: 10, variable: 1 }, resultValues: { primary: 1000 }, timestamp: 1 }] },
        fields: { 'Fixed Costs': 9000, 'Selling Price / Unit': 10, 'Variable Cost / Unit': 1 },
        expect: [{ label: 'Units to Break Even', value: 1000 }],
        reload: true,
    },
];
