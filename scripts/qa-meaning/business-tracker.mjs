// Business tracker (/business-tracker): one business, income and expenses per day; the detail screen
// sums them for the day, the week (Mon-Sun), the calendar month and the year. Net profit = income -
// expenses; profit margin = net / income. The business tracker keeps the word "Net" (owner's rule).
// Clock: Mon 16 Nov 2026.
const ROUTE = '/business-tracker';
const TOOL = 'business-tracker';

const open = [{ tap: 'Add Business' }, { set: ['Business Name', 'Test Shop'] }, { tap: 'Save Business' }, { wait: 300 }, { tap: 'View Details' }];
const add = (type, amount, date) => [
    { tap: 'Add Entry' }, { tap: type === 'income' ? '💰 Income' : '💸 Expense' }, { set: ['Amount', amount] },
    ...(date && date !== '2026-11-16' ? [{ date: ['Date', date] }] : []),
    { tap: 'Save Entry' }, { wait: 300 },
];
const sums = (entries, a, b) => {
    const l = entries.filter(([, , d]) => d >= a && d <= b);
    const income = l.filter(([t]) => t === 'income').reduce((s, [, x]) => s + x, 0);
    const expenses = l.filter(([t]) => t === 'expense').reduce((s, [, x]) => s + x, 0);
    return { income, expenses, net: income - expenses, margin: income > 0 ? (income - expenses) / income * 100 : null };
};
const RANGES = { Daily: ['2026-11-16', '2026-11-16'], Weekly: ['2026-11-16', '2026-11-22'], Monthly: ['2026-11-01', '2026-11-30'], Yearly: ['2026-01-01', '2026-12-31'] };

const period = (name, entries, p) => {
    const r = sums(entries, ...RANGES[p]);
    return {
        tool: TOOL, route: ROUTE, mode: p, name,
        steps: [...open, ...entries.flatMap((e) => add(...e)), { tap: p }],
        see: ['Net Profit'],
        ...(r.margin === null ? { notSee: ['Profit Margin'] } : {}),
        expect: [
            { label: 'Income', value: r.income },
            { label: 'Expenses', value: r.expenses },
            { label: 'Net Profit', value: r.net },
            ...(r.margin === null ? [] : [{ label: 'Profit Margin', value: r.margin, tol: 0.05 }]),
        ],
    };
};

const TYPICAL = [['income', 5000, '2026-11-16'], ['expense', 3000, '2026-11-16']];
const LOSS = [['income', 1000, '2026-11-16'], ['expense', 3000, '2026-11-16']];
const EDGES = [['income', 2000, '2026-11-15'], ['income', 3000, '2026-11-16'], ['expense', 700, '2026-10-31'], ['expense', 400, '2026-11-01']];
const LARGE = [['income', 1000000000, '2026-11-16'], ['expense', 1, '2026-11-16']];
const EXPENSE_ONLY = [['expense', 450, '2026-11-16']];

export default [
    period('typical: a day with sales and costs', TYPICAL, 'Daily'),
    period('loss: costs above sales, net profit is negative', LOSS, 'Daily'),
    period('boundary: Sun 15 Nov is last week', EDGES, 'Weekly'),
    period('boundary: 1 Nov counts in November, 31 Oct does not', EDGES, 'Monthly'),
    period('boundary: the whole year', EDGES, 'Yearly'),
    period('very large: ₹100 crore of sales', LARGE, 'Daily'),
    period('zero income: only a cost, no margin shown', EXPENSE_ONLY, 'Daily'),
    // W3-52: the personal salary cycle (month starts on day 25, set in the expense tracker's Budget tab)
    // does not move the business month: November is still 1 to 30 Nov.
    // Before: 25 Nov to 24 Dec (the 1 Nov rent left out, income 1,800, expenses 700, net +1,100).
    // After: 1 to 30 Nov (income 1,800, expenses 9,700, net -7,900).
    (() => {
        const entries = [['expense', 9000, '2026-11-01'], ['income', 1800, '2026-11-16'], ['expense', 700, '2026-11-16']];
        const r = sums(entries, '2026-11-01', '2026-11-30');
        return {
            tool: TOOL, route: '/expenses', mode: 'Monthly (salary cycle set to day 25)', name: 'boundary: a business month is the calendar month',
            steps: [{ pick: ['Month starts on day', '25'] }, { tap: 'Business Tracker' }, ...open, ...entries.flatMap((e) => add(...e)), { tap: 'Monthly' }],
            see: ['Net Profit'],
            expect: [
                { label: 'Income', value: r.income },
                { label: 'Expenses', value: r.expenses },
                { label: 'Net Profit', value: r.net },
            ],
        };
    })(),
    {
        tool: TOOL, route: ROUTE, mode: 'List', name: 'blank: no businesses says so',
        see: ['No businesses yet'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'List', name: 'the list card shows today\'s net for the business',
        steps: [...open, ...TYPICAL.flatMap((e) => add(...e)), { tap: 'Back' }],
        // the whole card is one button line: "... TODAY INCOME ₹5,000 EXPENSES ₹3,000 NET +₹2,000 View Details"
        see: ['Test Shop', 'TODAY INCOME ₹5,000 EXPENSES ₹3,000 NET +₹2,000'],
    },
];
