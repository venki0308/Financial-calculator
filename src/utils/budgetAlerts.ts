// Budget overspend alerts for the LIVE expense model (fincalix_* storage).
//
// History: 80%/100% budget alerts existed only in useBudgetTrackerStore.addEntry,
// which nothing calls — so users never received the alert the app promised.
// This util is the working replacement, invoked from AddEntrySheet after a
// successful expense save. Crossing-based (prev < threshold ≤ now), so each
// threshold fires at most once per cycle; useNotificationStore additionally
// dedupes same-type notifications within a day.
import type { Entry } from '../types/expense';
import { getBudgetForMonth, getEntriesForDateRange, getAllCategories } from './expenseStorage';
import { getCycleRangeForMonth, getMonthStartDay } from './expenseCalculations';
import { useNotificationStore } from '../store/useNotificationStore';
import { labelKeyUI } from './appUiLabels';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** Salary-cycle-aware: which budget month ('YYYY-MM') does this date fall in? */
const budgetMonthForDate = (dateStr: string): { monthStr: string; start: string; end: string } => {
    const startDay = getMonthStartDay();
    const d = new Date(dateStr + 'T00:00:00');
    let year = d.getFullYear();
    let month = d.getMonth() + 1; // 1-based
    let range = getCycleRangeForMonth(year, month, startDay);
    if (dateStr < range.start) {
        month -= 1;
        if (month === 0) { month = 12; year -= 1; }
        range = getCycleRangeForMonth(year, month, startDay);
    } else if (dateStr > range.end) {
        month += 1;
        if (month === 13) { month = 1; year += 1; }
        range = getCycleRangeForMonth(year, month, startDay);
    }
    return { monthStr: `${year}-${String(month).padStart(2, '0')}`, start: range.start, end: range.end };
};

/**
 * Fire in-app notifications when this newly saved EXPENSE entry crosses
 * 80% / 100% of the overall monthly budget, or 100% of its category limit.
 * No-op for income/investment/transfer entries and months without a budget.
 */
export const checkBudgetAlerts = (entry: Entry): void => {
    try {
        if (entry.type !== 'expense' || entry.amount <= 0) return;

        const { monthStr, start, end } = budgetMonthForDate(entry.date);
        const budget = getBudgetForMonth(monthStr);
        if (!budget) return;

        const cycleEntries = getEntriesForDateRange(start, end).filter(e => e.type === 'expense');
        const spent = cycleEntries.reduce((s, e) => s + e.amount, 0);
        const prevSpent = spent - entry.amount;
        const notify = useNotificationStore.getState().addNotification;

        // The overall check compares spending with the MONTHLY INCOME typed in the Budget tab, so the
        // texts say "income", not "budget". Each entry carries i18n keys (src/utils/appUiNotif.ts), so
        // the bell shows it in the user's language; the month is a name ("Nov 2026"), never "2026-11".
        const [yy, mm] = monthStr.split('-').map(Number);
        const monthName = new Date(yy, mm - 1, 1).toLocaleDateString('en-IN', { month: 'short' });
        const when = { month: { month: mm }, year: yy };
        const income = budget.monthlyIncome;
        if (income > 0) {
            if (spent >= income && prevSpent < income) {
                notify({
                    type: 'budget_exceeded', category: 'alert', icon: '🚨', isActionable: true, actionRoute: '/expenses?tab=monthly',
                    title: 'You have spent more than your income',
                    body: `You have spent ${fmtINR(spent)} in ${monthName} ${yy}, ${fmtINR(spent - income)} more than your monthly income of ${fmtINR(income)} in the budget.`,
                    metadata: {
                        month: monthStr, overage: spent - income, total: spent,
                        i18n: { pre: '🚨', title: 'appUi.notif.overIncomeTitle', body: 'appUi.notif.overIncomeBody', params: { ...when, spent: fmtINR(spent), over: fmtINR(spent - income), income: fmtINR(income) } },
                    },
                });
            } else if (spent >= income * 0.8 && prevSpent < income * 0.8) {
                notify({
                    type: 'budget_alert_80', category: 'alert', icon: '⚠️', isActionable: true, actionRoute: '/expenses?tab=monthly',
                    title: 'You have spent 80% of your income',
                    body: `You have spent ${fmtINR(spent)} in ${monthName} ${yy}, 80% of your monthly income of ${fmtINR(income)} in the budget. ${fmtINR(income - spent)} is left.`,
                    metadata: {
                        monthYear: monthStr, spent, budget: income, remaining: income - spent,
                        i18n: { pre: '⚠️', title: 'appUi.notif.income80Title', body: 'appUi.notif.income80Body', params: { ...when, spent: fmtINR(spent), income: fmtINR(income), left: fmtINR(income - spent) } },
                    },
                });
            }
        }

        // Category limit crossing (100% only — keeps noise low).
        const limit = budget.categoryLimits.find(cl => cl.categoryId === entry.category);
        if (limit && limit.monthlyLimit > 0) {
            const catSpent = cycleEntries.filter(e => e.category === entry.category).reduce((s, e) => s + e.amount, 0);
            const catPrev = catSpent - entry.amount;
            if (catSpent >= limit.monthlyLimit && catPrev < limit.monthlyLimit) {
                const cat = getAllCategories().find(c => c.id === entry.category);
                const catName = cat?.name ?? entry.category;
                const catKey = cat && !cat.isCustom ? labelKeyUI(cat.name) : undefined;
                notify({
                    type: 'budget_exceeded', category: 'alert', icon: '🚨', isActionable: true, actionRoute: '/expenses?tab=monthly',
                    title: `${catName} limit crossed`,
                    body: `You have spent ${fmtINR(catSpent)} on ${catName} in ${monthName} ${yy}. The monthly limit is ${fmtINR(limit.monthlyLimit)}.`,
                    metadata: {
                        month: monthStr, overage: catSpent - limit.monthlyLimit, total: catSpent, calcId: `cat-${entry.category}-${monthStr}`,
                        i18n: { pre: '🚨', title: 'appUi.notif.categoryOverTitle', body: 'appUi.notif.categoryOverBody', params: { ...when, category: catKey ? { k: catKey, d: catName } : catName, spent: fmtINR(catSpent), limit: fmtINR(limit.monthlyLimit) } },
                    },
                });
            }
        }
    } catch {
        // Alerts are best-effort — never let them break the save flow.
    }
};
