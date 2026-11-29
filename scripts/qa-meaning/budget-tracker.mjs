// Budget Tracker (/budget-tracker): since 29 Nov 2026 (owner, G7-08) the address opens the expense
// tracker's Budget tab (/expenses?tab=budget); the tabs below are the expense tracker's own.
// Figures are worked out here independently from entries added through the Daily tab's own form.
import { add, totals, TYPICAL } from './expenses.mjs';

const ROUTE = '/budget-tracker';
const TOOL = 'budget-tracker';
const addAll = (entries) => [{ tap: 'Daily' }, { tap: 'Fri 13' }, ...entries.flatMap((e) => add(...e))];

const monthly = (name, entries) => {
    const r = totals(entries, '2026-11-01', '2026-11-30');
    return {
        tool: TOOL, route: ROUTE, mode: 'Monthly', name,
        steps: [...addAll(entries), { tap: 'Monthly' }],
        see: ['Cash Flow'],
        expect: [
            { label: 'Total Income', value: r.income },
            { label: 'Total Expenses', value: -r.expenses },
            { label: 'Total Invested', value: -r.investments },
            { label: 'Cash left after investments', value: r.cashLeft },
            ...(r.savingsRate === null ? [] : [{ label: 'Savings Rate', value: r.savingsRate, tol: 0.05 }]),
        ],
    };
};
const daily = (name, entries) => {
    const r = totals(entries, '2026-11-16', '2026-11-16');
    return {
        tool: TOOL, route: ROUTE, mode: 'Daily', name,
        steps: [...addAll(entries), { tap: 'Mon 16' }],
        expect: [
            { label: 'Earned', value: r.income }, { label: 'Spent', value: r.expenses },
            { label: 'Invested', value: r.investments }, { label: 'Cash left after investments', value: r.cashLeft },
        ],
    };
};

export default [
    {
        // G7-08 (owner, 29 Nov 2026): /budget-tracker was a cut-down copy of the expense tracker; the old
        // address now opens the expense tracker's Budget tab (bookmarks and old links keep working).
        tool: TOOL, route: ROUTE, mode: 'Redirect', name: 'the old address opens the expense tracker\'s Budget tab',
        expectUrl: '/expenses?tab=budget',
        see: ['Expense Tracker', 'Monthly Summary', '[field] MONTHLY INCOME'],
    },
    { tool: TOOL, route: ROUTE, mode: 'Budget', name: 'tab opens the budget', steps: [{ tap: 'Daily' }, { tap: 'Budget' }], see: ['Monthly Summary', '[field] MONTHLY INCOME'] },
    { tool: TOOL, route: ROUTE, mode: 'Daily', name: 'tab opens today', steps: [{ tap: 'Daily' }], see: ['Mon, 16 Nov, 2026', 'Earned'] },
    { tool: TOOL, route: ROUTE, mode: 'Monthly', name: 'tab opens this month', steps: [{ tap: 'Monthly' }], see: ['This Month', 'Cash Flow'] },
    { tool: TOOL, route: ROUTE, mode: 'Reports', name: 'tab opens the reports', steps: [{ tap: 'Reports' }], see: ['Insights & Overview', 'Download Reports'] },
    daily('typical: today', TYPICAL),
    monthly('typical: November, the same figures as the expense tracker', TYPICAL),
    monthly('very large: ₹100 crore income', [['income', 1000000000, '2026-11-16'], ['expense', 1, '2026-11-16']]),
    monthly('overspent: negative cash left', [['income', 1000, '2026-11-16'], ['expense', 2500, '2026-11-16'], ['investment', 500, '2026-11-01']]),
    {
        tool: TOOL, route: ROUTE, mode: 'Budget', name: 'help: category limits are monthly limits, not daily',
        see: ['Category Budget Limits', 'Monthly spending limit for each category'],
        notSee: ['Daily spending limits'],
    },
];
