// Expense tracker (/expenses): every tab's totals, worked out here independently from the entries the
// case adds through the app's own add form. The harness clock is Mon 16 Nov 2026 10:30 IST, so
// "this week" is Mon 16 Nov - Sun 22 Nov, "this month" is November 2026 and "this year" is 2026.
//
// How a case adds data: the Daily tab shows its quick-add buttons only on a day with no entries, so
// the case first opens Fri 13 Nov (kept empty), taps a quick-add button, picks the type, the amount and
// the entry's real date in the sheet, and saves. Every entry is dated away from 13 Nov.
const ROUTE = '/expenses?tab=daily';
const TOOL = 'expenses';

export const add = (type, amount, date) => [
    { tap: '🍽 Food & Dining' },
    { tap: { income: '💰 Income', expense: '💸 Expense', investment: '📈 Investment' }[type] },
    { set: ['Amount', amount] },
    { date: ['Date', date] },
    // The save button names the type being saved (meaning audit W3-42).
    { tap: { income: 'Save Income', expense: 'Save Expense', investment: 'Save Investment' }[type] }, { wait: 300 },
];
export const addAll = (entries) => [{ tap: 'Fri 13' }, ...entries.flatMap((e) => add(...e))];

// Independent arithmetic on the entry list.
const inRange = (entries, a, b) => entries.filter(([, , d]) => d >= a && d <= b);
const sum = (entries, type) => entries.filter(([t]) => t === type).reduce((s, [, x]) => s + x, 0);
export const totals = (entries, a, b) => {
    const list = inRange(entries, a, b);
    const income = sum(list, 'income'), expenses = sum(list, 'expense'), investments = sum(list, 'investment');
    return {
        income, expenses, investments,
        cashLeft: income - expenses - investments,                       // owner's rule: income - expenses - investments
        savingsRate: income > 0 ? (income - expenses) / income * 100 : null, // investments count as saved money
    };
};
const DAY = ['2026-11-16', '2026-11-16'];
const WEEK = ['2026-11-16', '2026-11-22'];
const MONTH = ['2026-11-01', '2026-11-30'];
const YEAR = ['2026-01-01', '2026-12-31'];

const daily = (name, entries) => {
    const r = totals(entries, ...DAY);
    return {
        tool: TOOL, route: ROUTE, mode: 'Daily', name,
        steps: [...addAll(entries), { tap: 'Mon 16' }],
        see: ['Cash left after investments'],
        expect: [
            { label: 'Earned', value: r.income },
            { label: 'Spent', value: r.expenses },
            { label: 'Invested', value: r.investments },
            { label: 'Cash left after investments', value: r.cashLeft },
        ],
    };
};
const weekly = (name, entries, prevWeekSpent) => {
    const r = totals(entries, ...WEEK);
    const c = {
        tool: TOOL, route: ROUTE, mode: 'Weekly', name,
        steps: [...addAll(entries), { tap: '📆 Weekly' }],
        see: ['16 Nov', 'This Week'],
        expect: [
            { label: 'Total Spent', value: r.expenses },
            { label: 'Total Earned', value: r.income },
            { label: 'Daily Avg', value: r.expenses / 1 },        // Monday: one day of the week has passed
            { label: 'Invested', value: r.investments },
            { label: 'Cash left after investments', value: r.cashLeft },
        ],
    };
    if (prevWeekSpent) c.expect.push({ label: 'vs Last Week', value: Math.round((r.expenses - prevWeekSpent) / prevWeekSpent * 100), tol: 0.5 });
    return c;
};
const monthly = (name, entries, extra = {}) => {
    const r = totals(entries, ...MONTH);
    return {
        tool: TOOL, route: ROUTE, mode: 'Monthly', name,
        steps: [...addAll(entries), { tap: '📊 Monthly' }],
        see: ['November 2026', 'Cash Flow'],
        expect: [
            { label: 'Total Income', value: r.income },
            { label: 'Total Expenses', value: -r.expenses },       // shown as an outflow: "- ₹13,345"
            { label: 'Total Invested', value: -r.investments },    // shown as an outflow: "- ₹10,000"
            { label: 'Cash left after investments', value: r.cashLeft },
            ...(r.savingsRate === null ? [] : [{ label: 'Savings Rate', value: r.savingsRate, tol: 0.05 }]),
        ],
        ...extra,
    };
};
const yearly = (name, entries) => {
    const r = totals(entries, ...YEAR);
    return {
        tool: TOOL, route: ROUTE, mode: 'Yearly', name,
        steps: [...addAll(entries), { tap: '📈 Yearly' }],
        see: ['Annual Summary'],
        expect: [
            { label: 'Total Income', value: r.income },
            { label: 'Total Expenses', value: r.expenses },
            { label: 'Total Investments', value: r.investments },
            { label: 'Cash left after investments', value: r.cashLeft },
            ...(r.savingsRate === null ? [] : [{ label: 'Annual Savings Rate', value: r.savingsRate, tol: 0.05, within: 3 }]),
        ],
    };
};
const customReport = (name, entries) => {
    const r = totals(entries, '2026-10-17', '2026-11-16');   // the default "Custom Date Range": last 31 days
    return {
        tool: TOOL, route: ROUTE, mode: 'Reports / Download Reports', name,
        steps: [...addAll(entries), { tap: '📋 Reports' }, { tap: '📥 Download Reports' }],
        see: ['Custom Date Range', 'Quick Download'],
        expect: [
            { label: 'Income', value: r.income },
            { label: 'Expenses', value: r.expenses },
            { label: 'Investments', value: r.investments },
            { label: 'Cash left after investments', value: r.cashLeft },
            { label: 'Savings Rate', value: r.savingsRate, tol: 0.05 },
        ],
    };
};

// typical month: salary, one big expense, one investment today, a small expense yesterday
export const TYPICAL = [['income', 50000, '2026-11-16'], ['expense', 12345, '2026-11-16'], ['investment', 10000, '2026-11-16'], ['expense', 1000, '2026-11-15']];
// very small amounts
const SMALL = [['income', 10, '2026-11-16'], ['expense', 3, '2026-11-16'], ['investment', 2, '2026-11-16']];
// very large: the largest single entry allowed is ₹100 crore
const LARGE = [['income', 1000000000, '2026-11-16'], ['expense', 250000000, '2026-11-16'], ['investment', 500000000, '2026-11-16']];
// period edges: 31 Oct (not November), 1 Nov (first day of the month), Sun 15 Nov (last week)
const EDGES = [['expense', 100, '2026-10-31'], ['expense', 200, '2026-11-01'], ['expense', 400, '2026-11-15'], ['expense', 800, '2026-11-16'], ['income', 5000, '2026-11-01']];
// overspent: more spent than earned
const OVER = [['income', 10000, '2026-11-16'], ['expense', 15000, '2026-11-16']];
// only an investment, no income
const NO_INCOME = [['investment', 5000, '2026-11-16']];

export default [
    daily('typical: earned, spent, invested and cash left today', TYPICAL),
    weekly('typical: this week (Mon 16 to Sun 22), vs last week', TYPICAL, 1000),
    monthly('typical: November totals and savings rate', TYPICAL),
    yearly('typical: 2026 totals', TYPICAL),
    customReport('typical: custom range (last 31 days) summary', TYPICAL),

    monthly('very small: ₹10 income, ₹3 spent, ₹2 invested', SMALL),
    daily('very small: today', SMALL),
    monthly('very large: ₹100 crore income', LARGE),
    yearly('very large: ₹100 crore income', LARGE),

    daily('boundary: Mon 16 only (15 Nov is yesterday)', EDGES),
    weekly('boundary: Sun 15 Nov belongs to last week', EDGES, 400),
    monthly('boundary: 1 Nov counts, 31 Oct does not', EDGES),
    yearly('boundary: 31 Oct and November both count in 2026', EDGES),

    monthly('overspent: cash left and savings rate go negative', OVER),
    daily('overspent: today', OVER),
    monthly('no income: savings rate cannot be worked out, says N/A', NO_INCOME, {
        expectText: [{ label: 'Savings Rate', text: 'N/A' }],
        notSee: ['Needs Improvement'],
    }),
    yearly('no income: cash left after investments is minus the investment', NO_INCOME),

    {
        tool: TOOL, route: '/expenses?tab=monthly', mode: 'Monthly', name: 'blank: an empty month says so, no NaN',
        see: ['No entries this month'],
    },
    {
        tool: TOOL, route: '/expenses?tab=weekly', mode: 'Weekly', name: 'blank: an empty week says so',
        see: ['No entries this week'],
        expect: [{ label: 'Total Spent', value: 0 }, { label: 'Cash left after investments', value: 0 }],
    },

    // ── tabs open what they name ──
    { tool: TOOL, route: '/expenses', mode: 'Budget', name: 'tab opens the budget', steps: [{ tap: '📅 Daily' }, { tap: '🎯 Budget' }], see: ['Monthly Summary', '[field] MONTHLY INCOME'] },
    { tool: TOOL, route: '/expenses', mode: 'Daily', name: 'tab opens today', steps: [{ tap: '📅 Daily' }], see: ['Mon, 16 Nov, 2026', 'Earned', 'Spent'] },
    { tool: TOOL, route: '/expenses', mode: 'Weekly', name: 'tab opens this week', steps: [{ tap: '📆 Weekly' }], see: ['16 Nov', 'This Week', 'Day-by-Day'] },
    { tool: TOOL, route: '/expenses', mode: 'Monthly', name: 'tab opens this month', steps: [{ tap: '📊 Monthly' }], see: ['This Month', 'Week by Week'] },
    { tool: TOOL, route: '/expenses', mode: 'Yearly', name: 'tab opens this year', steps: [{ tap: '📈 Yearly' }], see: ['This Year', 'Month by Month'] },
    { tool: TOOL, route: '/expenses', mode: 'Reports', name: 'tab opens the reports', steps: [{ tap: '📋 Reports' }], see: ['Insights & Overview', 'Download Reports'] },

    // ── Budget tab ──
    {
        tool: TOOL, route: '/expenses', mode: 'Budget', name: 'help: category limits are monthly limits, not daily',
        see: ['Category Budget Limits', 'Monthly spending limit for each category'],
        notSee: ['Daily spending limits'],
    },
    {
        tool: TOOL, route: '/expenses', mode: 'Budget', name: 'plan: ₹60,000 income less rent, a food limit and an investment target',
        steps: [{ set: ['MONTHLY INCOME', 60000] }, { set: ['Rent / Housing', 15000] },
            { tap: 'Category Budget Limits' }, { set: ['🍽 Food & Dining', 10000] },
            { tap: 'Monthly Investment Targets' }, { set: ['Mutual Funds', 5000] }],
        // G7-10 (owner, 29 Nov 2026): the plan's remainder is named as a plan.
        see: ['Monthly Summary', 'Not planned yet', 'Left for category limits'],
        // planned money left = 60,000 - 15,000 - 10,000 - 5,000
        expect: [{ label: 'Planned cash left after investments', value: 60000 - 15000 - 10000 - 5000 }],
    },
    {
        tool: TOOL, route: '/expenses', mode: 'Budget', name: 'plan: more planned than earned says by how much, as a plain amount',
        // 10,000 income less 15,000 rent: over by 5,000 ("Overallocated by ₹5,000", not "-₹5,000")
        notSee: ['Overallocated by -'],
        steps: [{ set: ['MONTHLY INCOME', 10000] }, { set: ['Rent / Housing', 15000] }],
        see: ['Overallocated by'],
        expect: [{ label: 'Overallocated by', value: 5000 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Budget', name: 'boundary: a category budget exactly used up',
        steps: [...addAll([['expense', 12345, '2026-11-16']]), { tap: '🎯 Budget' },
            { set: ['MONTHLY INCOME', 50000] }, { tap: 'Category Budget Limits' }, { set: ['🍽 Food & Dining', 12345] }, { tap: 'Save Budget' }],
        see: ['Budget Progress', '100%'],
        expect: [{ label: 'Spent', value: 12345 }, { label: 'Left', value: 0 }],
    },

    // ── Salary-cycle month: "Month starts on day 25" makes this month 25 Oct - 24 Nov ──
    (() => {
        const list = [['expense', 100, '2026-10-24'], ['expense', 200, '2026-10-25'], ['expense', 400, '2026-10-31'], ['expense', 800, '2026-11-16']];
        const r = totals(list, '2026-10-25', '2026-11-24');
        return {
            tool: TOOL, route: ROUTE, mode: 'Monthly (month starts on day 25)', name: 'boundary: 24 Oct is last cycle, 25 Oct starts this one',
            steps: [...addAll(list), { tap: '🎯 Budget' }, { pick: ['Month starts on day', '25'] }, { tap: '📊 Monthly' }],
            see: ['25 Oct'],
            expect: [{ label: 'Total Expenses', value: -r.expenses }, { label: 'Cash left after investments', value: r.cashLeft }],
        };
    })(),

    // ── Recurring on the 31st: "Last day of month" from 31 Aug logs 31 Aug, 30 Sep, 31 Oct (30 Nov not yet) ──
    {
        tool: TOOL, route: '/expenses', mode: 'Recurring Transactions', name: 'boundary: a last-day rule lands on 30 Sep in a 30-day month',
        steps: [{ tap: 'RECURRING TRANSACTIONS' }, { tap: 'Add Recurring' }, { set: ['Amount', 999] }, { tap: 'Last day of month' },
            { date: ['Starts from', '2026-08-31'] }, { tap: 'Add Recurring', nth: 2 }, { wait: 500 }, { tap: 'Back' }, { tap: '📈 Yearly' }],
        see: ['Annual Summary'],
        expect: [{ label: 'Total Expenses', value: 999 * 3 }],
    },

    // ── Reports with no data ──
    {
        tool: TOOL, route: '/expenses?tab=reports', mode: 'Reports / Insights', name: 'empty: no health grade before anything is entered',
        // Owner, 29 Nov 2026 (G7-09): no score until the month has income.
        see: ['Financial Health', "Add this month's income and expenses to see your score."],
        notSee: ['Grade', '/100'],
    },

    // ── Add Entry: the tapped chip is the category, the sheet names the type (W3-41, W3-42) ──
    {
        tool: TOOL, route: ROUTE, mode: 'Daily', name: 'input: the Transport chip saves a Transport expense',
        steps: [{ tap: 'Fri 13' }, { tap: '🚗 Transport' }, { set: ['Amount', 120] }, { date: ['Date', '2026-11-16'] },
            { tap: 'Save Expense' }, { wait: 300 }, { tap: 'Mon 16' }],
        see: ['Transport'],
        expect: [{ label: 'Spent', value: 120 }],
    },
    // The sheet is drawn outside <main>, so its texts are checked by tapping them: a step fails when the
    // named control is not there ("Received in" is the payment heading's <label>).
    {
        tool: TOOL, route: ROUTE, mode: 'Daily / Add Entry', name: 'label: an income entry says Save Income and Received in',
        steps: [{ tap: 'Fri 13' }, { tap: '🍽 Food & Dining' }, { tap: '💰 Income' }, { tap: 'Received in' }, { set: ['Amount', 60000] },
            { date: ['Date', '2026-11-16'] }, { tap: 'Save Income' }, { wait: 300 }, { tap: 'Mon 16' }],
        expect: [{ label: 'Earned', value: 60000 }, { label: 'Spent', value: 0 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Daily / Add Entry', name: 'label: an investment entry says Save Investment',
        steps: [{ tap: 'Fri 13' }, { tap: '🍽 Food & Dining' }, { tap: '📈 Investment' }, { set: ['Amount', 5000] },
            { date: ['Date', '2026-11-16'] }, { tap: 'Save Investment' }, { wait: 300 }, { tap: 'Mon 16' }],
        expect: [{ label: 'Invested', value: 5000 }, { label: 'Spent', value: 0 }],
    },

    // ── Monthly · Budget vs Actual: the rent planned under Fixed Monthly Expenses is the rent budget (W3-43) ──
    {
        tool: TOOL, route: ROUTE, mode: 'Monthly / Budget vs Actual', name: 'result: rent paid ₹15,000 against the ₹15,000 rent planned',
        // the sheet's category pill shows the first word of long names: "🏠 Rent" is Rent & Housing
        steps: [{ tap: 'Fri 13' }, { tap: '🍽 Food & Dining' }, { tap: '🏠 Rent' }, { set: ['Amount', 15000] },
            { date: ['Date', '2026-11-16'] }, { tap: 'Save Expense' }, { wait: 300 },
            { tap: '🎯 Budget' }, { set: ['MONTHLY INCOME', 60000] }, { set: ['Rent / Housing', 15000] }, { tap: 'Save Budget' },
            { tap: '📊 Monthly' }, { tap: 'Show Category Details' }],
        // spent / budgeted for the rent category = 15,000 / (0 category limit + 15,000 fixed rent)
        // the row reads "Rent & Housing | ₹15,000 | / | ₹15,000 | 100.0%" (separate screen lines)
        expectText: [{ label: 'Rent & Housing', text: `₹${(15000).toLocaleString('en-IN')} / ₹${(0 + 15000).toLocaleString('en-IN')} ${(15000 / 15000 * 100).toFixed(1)}%`, within: 4 }],
    },

    // ── Owner decisions, 29 Nov 2026 ──
    // G7-25: a monthly SIP set up as a recurring Investment is logged as an investment, not an expense.
    {
        tool: TOOL, route: '/expenses', mode: 'Recurring Transactions', name: 'G7-25: a recurring investment counts in Invested, not in Expenses',
        steps: [{ tap: 'RECURRING TRANSACTIONS' }, { tap: 'Add Recurring' }, { tap: '📈 Investment' }, { set: ['Amount', 5000] },
            { date: ['Starts from', '2026-11-01'] }, { tap: 'Add Recurring', nth: 2 }, { wait: 500 }, { tap: 'Back' }, { tap: '📊 Monthly' }],
        see: ['Cash Flow'],
        // one occurrence on 1 Nov: invested 5,000, spent 0, cash left 0 - 0 - 5,000
        expect: [{ label: 'Total Invested', value: -5000 }, { label: 'Total Expenses', value: 0 }, { label: 'Cash left after investments', value: -5000 }],
    },
    // G7-31: each card says in one line what it does.
    {
        tool: TOOL, route: '/expenses', mode: 'Budget', name: 'G7-31: Subscriptions and Recurring cards explain themselves',
        see: ['Counted in your monthly totals without adding an entry', 'Adds an entry for you on the day: rent, salary, EMI or SIP'],
        notSee: ['Tap to manage recurring subscriptions'],
    },
    // X-11: subscription quick-add chips are generic, without prices or brand names.
    {
        tool: TOOL, route: '/expenses?tab=subscriptions', mode: 'Subscriptions', name: 'X-11: quick-add chips are generic kinds, no brand, no price',
        see: ['Streaming', 'Mobile recharge', 'Food delivery'],
        notSee: ['Netflix', 'Spotify', 'Prime', 'Hotstar', 'Swiggy', 'YouTube', 'ChatGPT', '₹499', '₹119'],
    },

    // ── Reports: an EMI planned in the budget counts in debt-to-income (W3-44) ──
    (() => {
        const income = 60000, emi = 8000;
        const dti = emi / income * 100;                                   // 13.33%
        return {
            tool: TOOL, route: ROUTE, mode: 'Reports / Insights', name: 'result: an ₹8,000 budgeted EMI on ₹60,000 income is 13.3% debt-to-income',
            steps: [...addAll([['income', income, '2026-11-16']]),
                { tap: '🎯 Budget' }, { set: ['MONTHLY INCOME', income] }, { set: ['Loan EMIs', emi] }, { tap: 'Save Budget' }, { tap: '📋 Reports' }],
            see: ['Financial Health'],
            expect: [{ label: 'Debt-to-Income', value: dti, tol: 0.05 }],
            notSee: ['No liabilities'],
        };
    })(),
];
