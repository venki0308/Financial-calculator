import { useNotificationStore, NotificationCategory, AppNotification } from '../store/useNotificationStore';

export type CalcNotifData =
    // tenureMonths: set when the tenure was entered in months (said as "18 months", never rounded to years);
    // route: the calculator that saved it (opens the same screen again).
    | { type: 'emi_saved'; metadata: { calcId: string; loanName: string; loanType: string; principal: number; rate: number; tenureYears: number; tenureMonths?: number; route?: string; emi: number } }
    | { type: 'tax_reminder'; metadata: { monthYear: string } }
    | { type: 'budget_alert_80'; metadata: { monthYear: string; spent: number; budget: number; remaining: number } }
    | { type: 'budget_exceeded'; metadata: { month: string; overage: number; total: number } }
    | { type: 'goal_achieved'; metadata: { goalName: string; target: number } }
    | { type: 'goal_milestone'; metadata: { goalName: string; milestonePercent: number; saved: number; target: number } }
    | { type: 'sip_due'; metadata: { fundName: string; amount: number; isTomorrow: boolean } }
    | { type: 'fd_maturity'; metadata: { amount: number; rate: number; date: string } }
    | { type: 'od_saved'; metadata: { calcId: string; utilized: number; limit: number; rate: number; daily: number } }
    | { type: 'daily_quote'; metadata: { quote: string } }
    | { type: 'ppf_reminder'; metadata: {} }
    | { type: 'tax_opportunity'; metadata: { remaining80c: number } }
    // generic backward compatible
    | { type: 'general'; metadata: { calcId: string; summary: string; route: string; title: string; icon: string } };

import type { NotifI18n } from '../utils/appUiNotif';
import { LOAN_TYPE_KEYS } from '../utils/loanUi';

/** Whole rupees with Indian grouping (an EMI of 43,391.16 is shown as 43,391). */
function formatINR(amount: number): string {
    return Math.round(amount).toLocaleString('en-IN');
}
/** A date as DD/MM/YYYY (the same in every language). */
function dmy(iso: string): string {
    const [y, m, d] = iso.split('-');
    return y && m && d ? `${d}/${m}/${y}` : iso;
}

export function triggerCalcNotification(data: CalcNotifData) {
    const store = useNotificationStore.getState();

    let title = '';
    let body = '';
    let icon = '🔔';
    let category: NotificationCategory = 'calculator';
    let actionRoute = '';
    let actionLabel = '';
    // Keys + params so the bell shows the entry in the user's language (src/utils/appUiNotif.ts).
    let i18n: NotifI18n | undefined;

    switch (data.type) {
        case 'emi_saved': {
            const m = data.metadata;
            const typeKey = LOAN_TYPE_KEYS[m.loanType];
            const inMonths = typeof m.tenureMonths === 'number' && m.tenureMonths > 0;
            title = `Loan saved: ${m.loanName}`;
            body = `${m.loanType} of ₹${formatINR(m.principal)} at ${m.rate}% for ${inMonths ? `${m.tenureMonths} months` : `${m.tenureYears} years`}. EMI ₹${formatINR(m.emi)} a month.`;
            icon = '🏦';
            category = 'calculator';
            // Opens the saved calculation itself (useSavedPrefill), not an empty calculator.
            actionRoute = `${m.route && m.route.startsWith('/calculator/') ? m.route : '/calculator/loan-emi'}?saved=${encodeURIComponent(m.calcId)}`;
            actionLabel = 'View Calculation';
            i18n = {
                pre: icon, title: 'appUi.notif.loanSavedTitle', body: inMonths ? 'appUi.notif.loanSavedBodyMonths' : 'appUi.notif.loanSavedBody',
                params: { name: m.loanName, type: typeKey ? { k: typeKey, d: m.loanType } : m.loanType, principal: `₹${formatINR(m.principal)}`, rate: m.rate, ...(inMonths ? { months: m.tenureMonths! } : { years: m.tenureYears }), emi: `₹${formatINR(m.emi)}` },
            };
            break;
        }
        case 'tax_reminder':
            title = `Tax Filing Season — ${data.metadata.monthYear}`;
            body = `The financial year ends March 31. Check your tax liability and complete Sec 80C investments in time.`;
            icon = '📋';
            category = 'reminder';
            actionRoute = '/calculator/income-tax';
            actionLabel = 'Open Tax Calculator';
            break;
        case 'budget_alert_80':
            title = `Budget Alert — ${data.metadata.monthYear}`;
            body = `You've used ₹${formatINR(data.metadata.spent)} of your ₹${formatINR(data.metadata.budget)} ${data.metadata.monthYear} budget. ₹${formatINR(data.metadata.remaining)} remaining.`;
            icon = '⚠️';
            category = 'alert';
            actionRoute = '/expenses';
            actionLabel = 'View Expenses';
            break;
        case 'budget_exceeded':
            title = `Budget Exceeded — ${data.metadata.month}`;
            body = `You've exceeded your ${data.metadata.month} budget by ₹${formatINR(data.metadata.overage)}. Total spent: ₹${formatINR(data.metadata.total)}.`;
            icon = '🚨';
            category = 'alert';
            actionRoute = '/expenses';
            actionLabel = 'View Expenses';
            break;
        case 'goal_achieved':
            title = `Goal Reached! 🎉 ${data.metadata.goalName}`;
            body = `Congratulations! You've successfully reached your goal: ${data.metadata.goalName} — ₹${formatINR(data.metadata.target)}`;
            icon = '🎯';
            category = 'insight';
            actionRoute = '/goal-planner';
            actionLabel = 'View Goals';
            break;
        case 'goal_milestone':
            title = `${data.metadata.goalName} — ${data.metadata.milestonePercent}% Complete!`;
            body = `You're halfway to ${data.metadata.goalName}. ₹${formatINR(data.metadata.saved)} saved of ₹${formatINR(data.metadata.target)} target. Keep going!`;
            icon = '🏆';
            category = 'insight';
            actionRoute = '/goal-planner';
            actionLabel = 'View Goals';
            break;
        case 'sip_due':
            title = `SIP Due — ${data.metadata.fundName}`;
            body = `Your monthly SIP of ₹${formatINR(data.metadata.amount)} is due ${data.metadata.isTomorrow ? 'tomorrow' : 'today'}. Ensure funds are available.`;
            icon = '📈';
            category = 'reminder';
            actionRoute = '/calculator/sip';
            actionLabel = 'Open SIP Calculator';
            break;
        case 'fd_maturity':
            // Sent when an FD calculation is saved (FDCalculator): it says what was saved and when it
            // matures, not "matures in 7 days" (the maturity is years away).
            title = 'Fixed deposit saved';
            body = `₹${formatINR(data.metadata.amount)} at maturity (${data.metadata.rate}% a year), on ${dmy(data.metadata.date)}.`;
            icon = '🏛️';
            category = 'calculator';
            actionRoute = '/profile/saved';
            actionLabel = 'Open';
            i18n = { pre: icon, title: 'appUi.notif.fdSavedTitle', body: 'appUi.notif.fdSavedBody', params: { amount: `₹${formatINR(data.metadata.amount)}`, rate: data.metadata.rate, date: dmy(data.metadata.date) } };
            break;
        case 'od_saved':
            title = `OD Calculation Saved`;
            body = `OD of ₹${formatINR(data.metadata.utilized)} against ₹${formatINR(data.metadata.limit)} limit @ ${data.metadata.rate}% | Daily cost: ₹${data.metadata.daily}/day`;
            icon = '💳';
            category = 'calculator';
            actionRoute = '/calculator/overdraft';
            actionLabel = 'View OD Calculation';
            break;
        case 'daily_quote':
            title = `FinCalix Daily Insight 💡`;
            body = data.metadata.quote;
            icon = '💡';
            category = 'insight';
            actionRoute = ''; // Cannot be actionable
            actionLabel = '';
            break;
        case 'ppf_reminder':
            title = `PPF Contribution Due`;
            body = `Invest in PPF before March 31 to claim Sec 80C / Sec 123 deduction. Maximum: ₹1,50,000/year.`;
            icon = '🛡️';
            category = 'reminder';
            actionRoute = '/calculator/ppf';
            actionLabel = 'Open PPF Calculator';
            break;
        case 'tax_opportunity':
            title = `Tax Saving Opportunity`;
            body = `You have ₹${formatINR(data.metadata.remaining80c)} left in Sec 80C / 123 limit. Invest in ELSS, PPF, or insurance before March 31.`;
            icon = '💰';
            category = 'insight';
            actionRoute = '/calculator/income-tax';
            actionLabel = 'Open Tax Calculator';
            break;
        case 'general':
            title = data.metadata.title || `Calculation Complete`;
            body = data.metadata.summary;
            icon = data.metadata.icon || '✅';
            category = 'calculator';
            actionRoute = data.metadata.route || '/';
            actionLabel = 'View Calculation';
            break;
    }

    store.addNotification({
        type: data.type,
        category,
        title,
        body,
        icon,
        isActionable: !!actionRoute,
        actionRoute: actionRoute || undefined,
        actionLabel: actionLabel || undefined,
        metadata: i18n ? { ...data.metadata, i18n } : data.metadata,
    });
}
