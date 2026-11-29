// Home screen ("/"): the two "My Budget" tiles. The first tile is "Cash left after investments" (this
// month's income less expenses less investments, the same figure as the expense tracker's Monthly tab)
// or "Current Balance" (the total of the user's own accounts, credit card dues taken off, as the
// Accounts screen and the Budget tab show it). The second tile is this month's income.
// Data is entered through the app's own screens, then the case taps Home in the bottom bar.
import { addAll, TYPICAL, totals } from './expenses.mjs';

const TOOL = 'home';
const fmt = (n) => (n < 0 ? '-' : '') + '₹' + Math.abs(Math.round(n)).toLocaleString('en-IN');
const NOV = totals(TYPICAL, '2026-11-01', '2026-11-30');   // income 50,000, spent 13,345, invested 10,000

// Accounts are added on /expenses/accounts; its "+" button has no text, it is the second
// text-less control on that screen (the first is the back arrow).
const account = (name, type, balance) => [
    { tap: '', nth: 2 }, { set: ['Account Name', name] }, { tap: type }, { set: ['Current Balance', balance] },
    { tap: 'Add Account' }, { wait: 300 },
];

export default [
    {
        // Before: 60,000 planned income - 15,000 planned rent - 13,345 spent - 10,000 invested = ₹21,655.
        // After: the Monthly tab's figure, 50,000 logged - 13,345 - 10,000 = ₹26,655 (owner's rule).
        tool: TOOL, route: '/expenses?tab=daily', mode: 'My Budget', name: 'typical: the tile matches the Monthly tab (logged income, budget set)',
        steps: [...addAll(TYPICAL), { tap: '🎯 Budget' }, { set: ['MONTHLY INCOME', 60000] }, { set: ['Rent / Housing', 15000] },
            { tap: 'Save Budget' }, { tap: 'Home' }],
        see: ['My Budget'],
        expectText: [
            { label: 'CASH LEFT AFTER INVESTMENTS', text: `Investments: ${fmt(NOV.investments)}` },
            { label: 'CASH LEFT AFTER INVESTMENTS', text: fmt(NOV.cashLeft) },   // ₹26,655, as on the Monthly tab
        ],
    },
    {
        // G7-07 (owner, 29 Nov 2026): "Income this month" is the income logged. Before: ₹0 with no budget.
        tool: TOOL, route: '/expenses?tab=daily', mode: 'My Budget', name: 'typical: entries but no budget still show cash left and the month\'s income',
        steps: [...addAll(TYPICAL), { tap: 'Home' }],
        see: ['My Budget'],
        expectText: [
            { label: 'CASH LEFT AFTER INVESTMENTS', text: fmt(NOV.cashLeft) },
            { label: 'INCOME THIS MONTH', text: fmt(NOV.income) },
        ],
    },
    {
        // G7-07: with a budget income of ₹60,000 planned and ₹50,000 logged, the tile shows ₹50,000 (before: ₹60,000).
        tool: TOOL, route: '/expenses?tab=daily', mode: 'My Budget', name: 'typical: income this month is the logged income, not the planned one',
        steps: [...addAll(TYPICAL), { tap: '🎯 Budget' }, { set: ['MONTHLY INCOME', 60000] }, { tap: 'Save Budget' }, { tap: 'Home' }],
        see: ['My Budget'],
        expectText: [{ label: 'INCOME THIS MONTH', text: fmt(NOV.income) }],
        notSee: ['₹60,000'],
    },
    {
        // Before: 50,000 + 20,000 = ₹70,000 (money owed added as money held). After: 50,000 - 20,000 = ₹30,000.
        tool: TOOL, route: '/expenses', mode: 'My Budget', name: 'boundary: a savings account and a credit card due, balance is net of the card',
        steps: [{ tap: 'BANK ACCOUNTS' }, ...account('Savings', '💰 Savings', 50000), ...account('Card', '💳 Credit Card', 20000),
            { tap: '', nth: 1 }, { tap: 'Home' }],
        see: ['My Budget'],
        expectText: [{ label: 'CURRENT BALANCE', text: fmt(50000 - 20000) }],
    },
    {
        // Before: with no budget the tile said "Current Balance ₹0". After: the month's cash left from the entries.
        tool: TOOL, route: '/expenses?tab=daily', mode: 'My Budget', name: 'typical: entries but no budget show the month\'s cash left after investments',
        steps: [...addAll(TYPICAL), { tap: 'Home' }],
        see: ['My Budget'],
        expectText: [{ label: 'CASH LEFT AFTER INVESTMENTS', text: fmt(NOV.cashLeft) }],
        notSee: ['CURRENT BALANCE'],
    },
    {
        tool: TOOL, route: '/expenses', mode: 'My Budget', name: 'typical: one savings account, the balance is the account',
        steps: [{ tap: 'BANK ACCOUNTS' }, ...account('Savings', '💰 Savings', 123456), { tap: '', nth: 1 }, { tap: 'Home' }],
        see: ['My Budget'],
        expectText: [{ label: 'CURRENT BALANCE', text: fmt(123456) }],
    },
    {
        tool: TOOL, route: '/', mode: 'My Budget', name: 'zero: nothing entered, no "Current Balance ₹0" that is not a balance',
        // G7-04 (owner, 29 Nov 2026): nothing entered, the tiles ask for the accounts and the first entry.
        see: ['My Budget', 'Add your accounts', 'Add your first entry'],
        notSee: ['CURRENT BALANCE ₹0', 'INCOME THIS MONTH ₹0'],
    },
    {
        tool: TOOL, route: '/', mode: 'Tiles', name: 'the planner tiles open what they name',
        steps: [{ tap: 'Smart Planner' }],
        see: ['Smart Planner', 'Your Income'],
    },
    {
        tool: TOOL, route: '/', mode: 'Tiles', name: 'Goal Planner tile opens the goal planner',
        steps: [{ tap: 'Goal Planner' }],
        see: ['Add Goal', 'House Purchase'],
    },
    {
        tool: TOOL, route: '/', mode: 'Tiles', name: 'Business Tracker tile opens the business tracker',
        steps: [{ tap: 'Business Tracker Daily income' }],
        see: ['Daily income & expenses per business'],
    },
];
