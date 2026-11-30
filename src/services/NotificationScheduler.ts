/**
 * FinCalix Notification Scheduler
 * Evaluates user financial data daily and triggers smart notifications.
 */

import { safeSetItem } from '../utils/safeStorage';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { LocalNotificationSchema } from '@capacitor/local-notifications';
import { useNotificationStore } from '../store/useNotificationStore';
import type { NotificationCategory } from '../store/useNotificationStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { formatQuote, getDailyQuote, quoteDay } from '../data/quotes';
import { localizeNotif, type NotifI18n, type NotifParam } from '../utils/appUiNotif';
import { LOAN_TYPE_KEYS } from '../utils/loanUi';
import type { SavedLoan } from '../utils/loanStorage';
import i18n, { ensureLocaleLoaded } from '../i18n';
import { getLiveRates } from '../hooks/useLiveRates';
import { RemoteConfigService } from './remoteConfig.service';
import { APP_VERSION } from '../config/app';
import { getAllCreditCards } from '../utils/creditCardStorage';
import { getDaysUntilDue } from '../utils/creditCardCalculations';
import { useBudgetTrackerStore } from '../store/useBudgetTrackerStore';
import { getAllLoans } from '../utils/loanStorage';
import { parseLocalDate } from '../utils/dateUtils';
import { getEntriesForDate } from '../utils/expenseStorage';
import { getEffectiveNextDue } from '../utils/expenseCalculations';
import { istSlot, LOG_REMINDER_HOUR_IST, QUOTE_HOUR_IST } from '../utils/istTime';

const LAST_RUN_KEY = 'fincalix_scheduler_last_run';
const MIN_INTERVAL_MS = 23 * 60 * 60 * 1000; // 23 hours

// Morning quote 07:00 IST, evening log reminder 20:00 IST (src/utils/istTime.ts).

const LANG_KEYS: Record<string, 'en' | 'hi' | 'te' | 'ta' | 'kn' | 'ml'> = {
    'en': 'en', 'hi': 'hi', 'te': 'te', 'ta': 'ta', 'kn': 'kn', 'ml': 'ml',
    'English': 'en', 'Hindi': 'hi', 'Telugu': 'te', 'Tamil': 'ta', 'Kannada': 'kn', 'Malayalam': 'ml',
};
/** The user's selected app language, with its strings loaded (for notification text). */
async function notificationLang(): Promise<'en' | 'hi' | 'te' | 'ta' | 'kn' | 'ml'> {
    const lang = LANG_KEYS[useSettingsStore.getState().language] || 'en';
    await ensureLocaleLoaded(lang);
    return lang;
}

// ── Native (background) reminder scheduling ────────────────────────────
// Android 8+ requires a channel; importance 4 (HIGH) gives heads-up banners.
const REMINDER_CHANNEL_ID = 'fincalix_reminders';
// Ask for POST_NOTIFICATIONS at most once from the default flow (Android 13+).
const PERM_REQUESTED_KEY = 'fincalix_notif_perm_requested';
// Route handoff from a tapped native notification → App.tsx router.
const PENDING_NAV_KEY = 'fincalix_pending_nav';
/** My Loans with the loan the reminder is about selected (same address the tracker card uses). */
const myLoansRoute = (id: string) => `/my-loans?loan=${encodeURIComponent(id)}`;
export const NOTIFICATION_NAV_EVENT = 'fincalix:notification-nav';
// Id ranges: 1000–1099 = daily quotes (see checkDailyQuote).
// 3000–3006 = daily "log today's expenses" reminders (see
// scheduleDailyLogReminders — one id per day of the 7-day window). Scheduled
// reminders live at >= REMINDER_ID_BASE so reconciliation never touches
// quotes or log reminders.
const REMINDER_ID_BASE = 10000;
const LOG_REMINDER_ID_BASE = 3000;
const LOG_REMINDER_DAYS = 7; // ids 3000..3006

// Once-only / paced alert bookkeeping (all plain localStorage, device-local).
const FIRED_ALERTS_KEY = 'fincalix_fired_alerts';        // JSON string[] of alert keys
const SAVINGS_TIP_AT_KEY = 'fincalix_last_savings_tip';  // epoch ms of the last tip
const SAVINGS_TIP_IDX_KEY = 'fincalix_savings_tip_idx';  // index of the last tip shown
const SIP_REMINDER_MONTH_KEY = 'fincalix_sip_reminder_month'; // 'YYYY-MM'
const SEEN_SCHEMES_KEY = 'fincalix_seen_scheme_ids';     // JSON string[] of scheme ids
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// i18n: keys + params saved with the entry so the bell shows it in the user's current language
// (src/utils/appUiNotif.ts); title/body stay as the English fallback.
type NotifInput = { type: string, title: string, body: string, icon: string, route?: string, itemId?: string, category?: NotificationCategory, i18n?: NotifI18n };

function addNotif(n: NotifInput) {
    useNotificationStore.getState().addNotification({
        type: n.type,
        category: n.category ?? (n.type.includes('alert') ? 'alert' : n.type.includes('insight') ? 'insight' : 'reminder'),
        title: n.title,
        body: n.body,
        icon: n.icon,
        isActionable: !!n.route,
        actionRoute: n.route,
        actionLabel: n.route ? 'Open' : undefined,
        // calcId makes the store's same-day dedup per-item, so two cards/
        // subs/loans due on the same day don't overwrite each other.
        metadata: { ...(n.itemId ? { calcId: n.itemId } : {}), ...(n.i18n ? { i18n: n.i18n } : {}) }
    });
}

function shouldRun(): boolean {
    const last = localStorage.getItem(LAST_RUN_KEY);
    if (!last) return true;
    return Date.now() - parseInt(last) > MIN_INTERVAL_MS;
}

/**
 * Add a dated alert at most ONCE per key (e.g. "2026-adv-Dec-open"). The store
 * only dedupes within a single day, so a check that is true for a whole month
 * (ITR season, advance-tax window) used to add a fresh copy every day.
 */
function fireOnce(key: string, n: NotifInput) {
    let fired: string[] = [];
    try {
        const parsed = JSON.parse(localStorage.getItem(FIRED_ALERTS_KEY) || '[]');
        if (Array.isArray(parsed)) fired = parsed.filter((k): k is string => typeof k === 'string');
    } catch { /* corrupt → start over */ }
    if (fired.includes(key)) return;
    addNotif(n);
    // Keep only the most recent keys — a year produces ~20.
    safeSetItem(FIRED_ALERTS_KEY, JSON.stringify([...fired, key].slice(-60)));
}

// EMI reminders come only from loans saved to My Loans (checkLoanPayments below), each with its own EMI
// date and amount, in the user's language. Gone (owner, 29 Nov 2026): the reminder checkbox of a saved
// EMI calculation (no way to switch it off any more once the checkbox was removed) and the generic
// "Your EMI may be due this month" alert on the 1st, 5th and 15th, which repeated the per-loan reminders.

/** Loan type names (stored category → the name used for its translation key). */
const LOAN_CATEGORY_NAME: Record<string, string> = {
    home_loan: 'Home Loan', car_loan: 'Car Loan', personal_loan: 'Personal Loan', education_loan: 'Education Loan',
    gold_loan: 'Gold Loan', two_wheeler_loan: 'Two Wheeler Loan',
};
/** A loan's name for a reminder: its nickname, else its loan type in the user's language, never a code like home_loan. */
function loanNameParam(loan: SavedLoan): NotifParam {
    if (loan.nickName) return loan.nickName;
    const en = LOAN_CATEGORY_NAME[loan.loanType];
    const key = en ? LOAN_TYPE_KEYS[en] : undefined;
    return key ? { k: key, d: en } : { k: 'appUi.notif.loan', d: 'Loan' };
}
/**
 * True when `date` falls in one of the loan's EMI months: from the month after the start to the month of
 * the last EMI (the dates the live loan engine counts). A loan that has not reached its first EMI, or
 * whose last EMI has passed (shown as "Paid off" in My Loans), gets no reminder.
 */
function isEmiMonth(loan: SavedLoan, date: Date): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(loan.disbursementDate || '')) return false;
    const start = parseLocalDate(loan.disbursementDate);
    const k = (date.getFullYear() * 12 + date.getMonth()) - (start.getFullYear() * 12 + start.getMonth());
    return k >= 1 && k <= (loan.tenureMonths || 0);
}
/** Title and body of a reminder in the given language, from the same keys the bell uses. */
function localized(t: (k: string, o?: Record<string, unknown>) => string, en: { title: string; body: string }, m: NotifI18n): { title: string; body: string } {
    return localizeNotif({ type: '', title: en.title, body: en.body, metadata: { i18n: m } }, t);
}

function checkSIPReminders() {
    if (!useSettingsStore.getState().notifications.calcReminders) return;
    const today = new Date();
    // First week of the month only.
    if (today.getDate() > 7) return;
    // Only for SIPs the user saved: one reminder a month for each saved SIP, opening that SIP with its
    // inputs (?saved=<id>), with its monthly amount when the saved plan has one (a step-up SIP's amount
    // changes every year, so its reminder names no figure). A loan-only or budget-only user gets none.
    const sips = useCalculatorStore.getState().savedCalculations
        .filter(c => c.calculatorId === 'sip' || c.calculatorType === 'SIP Calculator')
        .slice(0, 5);
    if (!sips.length) return;
    const monthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const stored = localStorage.getItem(SIP_REMINDER_MONTH_KEY) || '';
    // Builds before 29 Nov 2026 stored just "YYYY-MM" after their one reminder: none again this month.
    if (stored === monthKey) return;
    const [doneMonth, doneIds = ''] = stored.split(':');
    const done = new Set(doneMonth === monthKey ? doneIds.split(',').filter(Boolean) : []);
    for (const sip of sips) {
        if (done.has(sip.id)) continue;
        const iv = (sip.inputValues || {}) as Record<string, unknown>;
        const rv = (sip.resultValues || {}) as Record<string, unknown>;
        const amount = iv.mode === 'goal' ? rv.primary : iv.mode === 'stepup' ? undefined : iv.monthly;
        const hasAmount = typeof amount === 'number' && Number.isFinite(amount) && amount > 0;
        const amountText = hasAmount ? `₹${Math.round(amount as number).toLocaleString('en-IN')}` : '';
        addNotif({
            type: 'sip_reminder',
            title: '📈 SIP Investment Due',
            body: hasAmount
                ? `Your monthly SIP of ${amountText} may be due this month. Keep enough money in your bank account for the auto-debit.`
                : 'Your monthly SIP may be due. Ensure your bank account has sufficient balance for auto-debit.',
            icon: '📈',
            i18n: hasAmount
                ? { pre: '📈', title: 'appUi.notif.sipDueTitle', body: 'appUi.notif.sipDueBodyAmount', params: { amount: amountText } }
                : { pre: '📈', title: 'appUi.notif.sipDueTitle', body: 'appUi.notif.sipDueBody' },
            route: `/calculator/sip?saved=${encodeURIComponent(sip.id)}`,
        });
        done.add(sip.id);
    }
    safeSetItem(SIP_REMINDER_MONTH_KEY, `${monthKey}:${[...done].join(',')}`);
}

// Advance-tax instalments, keyed by calendar month (due on the 15th).
const ADVANCE_TAX: Record<number, { label: string; body: string }> = {
    6: { label: 'Jun', body: '1st instalment of advance tax (15%) is due by June 15. Use our Income Tax calculator to estimate.' },
    9: { label: 'Sep', body: '2nd instalment of advance tax (45% cumulative) is due by September 15. Use our Income Tax calculator to estimate.' },
    12: { label: 'Dec', body: '3rd instalment of advance tax (75% cumulative) is due by December 15. Check your liability now.' },
    3: { label: 'Mar', body: 'Final instalment of advance tax (100%) is due by March 15. Pay on time to avoid late-payment interest.' },
};

function checkTaxAlerts() {
    if (!useSettingsStore.getState().notifications.calcReminders) return;
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth() + 1; // 1-12
    const day = today.getDate();
    // Every alert is keyed, so it lands in the bell ONCE — the month-long
    // checks below used to add a new copy on every daily run.
    const taxAlert = (key: string, title: string, body: string, icon: string, i18n?: NotifI18n) =>
        fireOnce(`${year}-${key}`, { type: 'tax_alert', title, body, icon, route: '/calculator/income-tax', i18n });

    const adv = ADVANCE_TAX[month];
    if (adv && day <= 15) {
        // One heads-up when the window opens, one final reminder on the 13th–15th.
        if (day >= 13) {
            const left = 15 - day;
            taxAlert(`adv-${adv.label}-last`,
                `⏰ Advance Tax (${adv.label}) — due ${left === 0 ? 'today' : `in ${left} day${left > 1 ? 's' : ''}`}`,
                adv.body, '⏰', {
                    pre: '⏰',
                    title: left === 0 ? 'appUi.notif.advTaxDueToday' : left === 1 ? 'appUi.notif.advTaxDueTomorrow' : 'appUi.notif.advTaxDueInDays',
                    body: `appUi.notif.advTaxBody${month}`,
                    params: { month: { month }, days: left },
                });
        } else {
            taxAlert(`adv-${adv.label}-open`, `📋 Advance Tax (${adv.label})`, adv.body, '📋',
                { pre: '📋', title: 'appUi.notif.advTaxTitle', body: `appUi.notif.advTaxBody${month}`, params: { month: { month } } });
        }
    } else if (month === 3 && day === 31) {
        taxAlert('fy-end-today', '⚠️ Tax Year Ending Today',
            'Financial year ends today, March 31. Last chance for tax-saving investments.', '⚠️',
            { pre: '⚠️', title: 'appUi.notif.fyEndTodayTitle', body: 'appUi.notif.fyEndTodayBody' });
    } else if (month === 3 && day >= 25) {
        taxAlert('fy-end', '⚠️ Financial Year Ends March 31',
            'Complete your tax-saving investments (PPF, ELSS, NPS) before the year closes on March 31.', '⚠️',
            { pre: '⚠️', title: 'appUi.notif.fyEndTitle', body: 'appUi.notif.fyEndBody' });
    } else if (month === 4 && day <= 7) {
        taxAlert('new-fy', '🎯 New Financial Year Begins',
            'A new financial year has begun! Zero tax up to ₹12L taxable income (New Regime), and employer NPS contributions up to 14% of salary are deductible. Update your tax plan now.', '🎯',
            { pre: '🎯', title: 'appUi.notif.newFyTitle', body: 'appUi.notif.newFyBody' });
    } else if (month === 7) {
        // Since AY 2026-27: ITR-1/ITR-2 by July 31, non-audit ITR-3/ITR-4 by August 31.
        taxAlert(day >= 25 ? 'itr-jul-last' : 'itr-jul', '📁 ITR Filing Reminder',
            'ITR due dates: July 31 for ITR-1 and ITR-2, August 31 for non-audit ITR-3 and ITR-4, October 31 for audit cases. File early to avoid late fees.', '📁',
            { pre: '📁', title: 'appUi.notif.itrJulTitle', body: 'appUi.notif.itrJulBody' });
    } else if (month === 8) {
        taxAlert(day >= 25 ? 'itr-aug-last' : 'itr-aug', '📁 ITR: August 31 & Belated Returns',
            'Non-audit ITR-3 and ITR-4 are due August 31. Missed July 31 for ITR-1 or ITR-2? You can still file a belated return until December 31 (late fee up to ₹5,000).', '📁',
            { pre: '📁', title: 'appUi.notif.itrAugTitle', body: 'appUi.notif.itrAugBody' });
    } else if (month === 12 && day >= 16) {
        taxAlert(day >= 25 ? 'itr-belated-last' : 'itr-belated', '📁 Belated ITR — December 31 Deadline',
            'December 31 is the last date to file a belated income-tax return for the last financial year (late fee up to ₹5,000). Revised returns can be filed until March 31.', '📁',
            { pre: '📁', title: 'appUi.notif.itrBelatedTitle', body: 'appUi.notif.itrBelatedBody' });
    }
}

/** PPF maturity (₹ lakh, 1 decimal) for ₹1.5L a year over 15 years at the notified rate. */
function ppfMaturityLakh(): string {
    const r = getLiveRates().smallSavings.rates.ppf / 100;
    const maturity = 150000 * ((Math.pow(1 + r, 15) - 1) / r) * (1 + r);
    return (maturity / 100000).toFixed(1);
}

// Rotating weekly tips. Built lazily so rate-dependent figures stay current.
const SAVINGS_TIPS: Array<() => { title: string; body: string; route: string; i18n: NotifI18n }> = [
    () => ({
        title: '💡 Savings Tip',
        body: 'Did you know? Investing ₹5,000/month in a SIP at an assumed 12% for 10 years can grow to about ₹11.6 lakh.',
        route: '/calculator/sip',
        i18n: { pre: '💡', title: 'appUi.notif.tipSavingsTitle', body: 'appUi.notif.tipSavingsBody' },
    }),
    () => ({
        title: '💡 PPF Tip',
        body: `₹1.5 lakh a year in PPF for 15 years at the current ${getLiveRates().smallSavings.rates.ppf}% grows to about ₹${ppfMaturityLakh()} lakh — and the maturity is tax-free.`,
        route: '/calculator/ppf',
        i18n: { pre: '💡', title: 'appUi.notif.tipPpfTitle', body: 'appUi.notif.tipPpfBody', params: { rate: getLiveRates().smallSavings.rates.ppf, lakh: ppfMaturityLakh() } },
    }),
    () => ({
        title: '💡 Rule of 72',
        body: 'Divide 72 by the interest rate to see how many years your money takes to double — at 8% it is about 9 years.',
        route: '/calculator/compound-interest',
        i18n: { pre: '💡', title: 'cagr.ruleOf72', body: 'appUi.notif.tipRule72Body' },
    }),
    () => ({
        title: '💡 Budget Tip',
        body: 'Try the 50-30-20 rule: 50% of income for needs, 30% for wants, 20% for savings. The Budget Tracker shows where you stand.',
        route: '/expenses',
        i18n: { pre: '💡', title: 'appUi.notif.tipBudgetTitle', body: 'appUi.notif.tipBudgetBody' },
    }),
    () => ({
        title: '💡 Emergency Fund',
        body: 'Keep about 6 months of expenses in an easily accessible emergency fund before investing for long-term goals.',
        route: '/expenses',
        i18n: { pre: '💡', title: 'expenses.emergencyFund', body: 'appUi.notif.tipEmergencyBody' },
    }),
    () => ({
        title: '💡 Home Loan Tip',
        body: 'Paying one extra EMI every year can close a long home loan a few years early. Try it in the EMI calculator.',
        route: '/calculator/mortgage-calculator',
        i18n: { pre: '💡', title: 'appUi.notif.tipHomeLoanTitle', body: 'appUi.notif.tipHomeLoanBody' },
    }),
];

function checkSavingsInsight() {
    if (!useSettingsStore.getState().notifications.calcReminders) return;
    // The store persists to 'calculator-storage'; 'fincalix-calculator-store'
    // is the pre-rename legacy key — accept either so post-rename installs
    // still get the tip.
    const savedCalcs = localStorage.getItem('calculator-storage') || localStorage.getItem('fincalix-calculator-store');
    if (!savedCalcs) return;

    // One tip a week, rotating — this used to add the SAME tip every day.
    const lastAt = Number(localStorage.getItem(SAVINGS_TIP_AT_KEY)) || 0;
    if (Date.now() - lastAt < WEEK_MS) return;
    const rawIdx = localStorage.getItem(SAVINGS_TIP_IDX_KEY);
    const lastIdx = rawIdx === null ? -1 : Number(rawIdx);
    // Anything unexpected in storage restarts the rotation at the first tip.
    const idx = Number.isInteger(lastIdx) && lastIdx >= -1 ? (lastIdx + 1) % SAVINGS_TIPS.length : 0;
    const tip = SAVINGS_TIPS[idx]();

    addNotif({ type: 'savings_insight', title: tip.title, body: tip.body, icon: '💡', route: tip.route, i18n: tip.i18n });
    safeSetItem(SAVINGS_TIP_AT_KEY, String(Date.now()));
    safeSetItem(SAVINGS_TIP_IDX_KEY, String(idx));
}

/**
 * "New schemes" toggle: announce government schemes added to the app since
 * this device last looked. The first run only records a baseline, so an
 * existing install is never flooded with the whole catalogue.
 */
async function checkNewSchemes() {
    try {
        // schemes.ts is large — load on demand, keep it out of the app shell.
        const { schemes } = await import('../data/schemes');
        let seen: string[] | null = null;
        try {
            const parsed = JSON.parse(localStorage.getItem(SEEN_SCHEMES_KEY) || 'null');
            if (Array.isArray(parsed)) seen = parsed.filter((x): x is string => typeof x === 'string');
        } catch { /* corrupt → re-baseline */ }
        // Always advance the baseline, even with the toggle off, so turning it
        // on later doesn't replay months of additions.
        safeSetItem(SEEN_SCHEMES_KEY, JSON.stringify(schemes.map(s => s.id)));
        if (!seen) return;
        if (!useSettingsStore.getState().notifications.newSchemes) return;
        const seenIds = new Set(seen);
        for (const s of schemes.filter(x => !seenIds.has(x.id)).slice(0, 3)) {
            addNotif({
                type: 'new_scheme',
                category: 'insight',
                title: `🆕 New scheme added: ${s.name}`,
                body: s.description,
                icon: '🆕',
                // Scheme texts come from the scheme translations (sd.<id>.*), English when absent.
                i18n: { pre: '🆕', title: 'appUi.notif.newSchemeTitle', body: `sd.${s.id}.d`, params: { name: { k: `sd.${s.id}.n`, d: s.name } } },
                route: `/scheme/${s.id}`,
                itemId: s.id,
            });
        }
    } catch { /* storage or chunk unavailable — try again next run */ }
}

/**
 * Today's (or a given day's) quote as the Home card shows it, in the requested language; English if that
 * language's quotes are unavailable. Same function as the Home card (src/data/quotes.ts).
 */
async function quoteTextFor(lang: string, date: Date = new Date()): Promise<string> {
    return formatQuote((await getDailyQuote(lang, date)).text);
}

async function checkDailyQuote() {
    const settings = useSettingsStore.getState();
    if (!settings.notifications.dailyQuotes) {
        // Toggle OFF must also cancel the already-scheduled 14-day batch —
        // otherwise quotes keep firing for up to two weeks after disabling.
        if (Capacitor.isNativePlatform()) {
            try {
                const pending = await LocalNotifications.getPending();
                const quoteIds = pending.notifications.filter(n => n.id >= 1000 && n.id < 1100).map(n => ({ id: n.id }));
                if (quoteIds.length > 0) await LocalNotifications.cancel({ notifications: quoteIds });
            } catch { /* nothing scheduled / no permission — fine */ }
        }
        return;
    }

    // Accept both locale codes ('en','hi') and legacy display names ('English','Hindi')
    const langMap: Record<string, 'en' | 'hi' | 'te' | 'ta' | 'kn' | 'ml'> = {
        'en': 'en', 'hi': 'hi', 'te': 'te', 'ta': 'ta', 'kn': 'kn', 'ml': 'ml',
        'English': 'en', 'Hindi': 'hi', 'Telugu': 'te', 'Tamil': 'ta', 'Kannada': 'kn', 'Malayalam': 'ml',
    };
    const langKey = langMap[settings.language] || 'en';

    if (Capacitor.isNativePlatform()) {
        try {
            const hasPerms = await LocalNotifications.checkPermissions();
            if (hasPerms.display === 'granted') {
                const pending = await LocalNotifications.getPending();
                const quoteNotifIds = pending.notifications.filter(n => n.id >= 1000 && n.id < 1100).map(n => ({ id: n.id }));
                if (quoteNotifIds.length > 0) {
                    await LocalNotifications.cancel({ notifications: quoteNotifIds });
                }

                // Make sure the user's language bundle is in memory before
                // building the batch — at cold start it may still be loading.
                await ensureLocaleLoaded(langKey);
                const notifications = [];
                const now = new Date();
                // Title in the user's language (the Home card's heading).
                const title = `💡 ${i18n.getFixedT(langKey)('quote.dailyTitle', 'FinCalix Daily Quote')}`;
                // Schedule next 14 days, 07:00 IST each day
                for (let i = 0; i < 14; i++) {
                    const { day, at } = istSlot(i, QUOTE_HOUR_IST);
                    if (at.getTime() <= now.getTime()) continue; // today's 07:00 IST already passed

                    // A Vivekananda line carries his name on a second line; largeBody (Android's
                    // big-text style) shows both lines when the notification is expanded.
                    const body = await quoteTextFor(langKey, day);
                    notifications.push({
                        // id by batch offset (1000..1013), NOT quote index —
                        // dayOfYear % 60 restarts at the year boundary, so a
                        // late-December batch produced duplicate ids and
                        // silently overwrote some days' quotes.
                        id: 1000 + i,
                        title,
                        body,
                        largeBody: body,
                        schedule: { at }
                    });
                }
                await LocalNotifications.schedule({ notifications });
            }
        } catch (e) {
            console.error('Failed to schedule local notifications', e);
        }
    } else {
        const todayStr = new Date().toDateString();
        const lastQuoteDate = localStorage.getItem('fincalix_last_quote_date');
        const now = new Date();

        if (now.getHours() >= 8 && lastQuoteDate !== todayStr) {
            const quoteText = await quoteTextFor(langKey, now);

            // Own type ('quote_insight'): sharing 'savings_insight' with the
            // savings tip made the two overwrite each other in the bell.
            addNotif({
                type: 'quote_insight',
                title: '💡 Daily Financial Quote',
                body: quoteText,
                icon: '💡',
                route: '/',
                i18n: { pre: '💡', title: 'appUi.notif.dailyQuoteTitle', quoteDay: quoteDay(now) },
            });

            if ('Notification' in window && Notification.permission === 'granted') {
                new Notification('💡 FinCalix Daily Quote', {
                    body: quoteText,
                    icon: '/icon-192x192.png'
                });
            }
            safeSetItem('fincalix_last_quote_date', todayStr);
        }
    }
}

/** DEV MODE: Simulate all notification types for testing */
export function simulateAllNotifications() {
    addNotif({
        type: 'emi_reminder',
        title: '💳 [TEST] EMI Reminder',
        body: 'Test: Your home loan EMI of ₹24,500 is due on the 5th.',
        icon: '💳',
        route: '/calculator/loan-emi',
    });
    addNotif({
        type: 'sip_reminder',
        title: '📈 [TEST] SIP Due This Week',
        body: 'Test: Your SIP auto-debit of ₹10,000 is scheduled for the 1st.',
        icon: '📈',
        route: '/calculator/sip',
    });
    addNotif({
        type: 'tax_alert',
        title: '⚠️ [TEST] Tax Alert',
        body: 'Test: Financial year ends in 30 days. Complete your Sec 80C / 123 investments.',
        icon: '⚠️',
        route: '/calculator/income-tax',
    });
    addNotif({
        type: 'savings_insight',
        title: '💡 [TEST] Savings Insight',
        body: 'Test: Your savings rate is 30% this month — excellent! Consider increasing your SIP.',
        icon: '💡',
        route: '/calculator/sip',
    });
    addNotif({
        type: 'bill_payment',
        title: '🧾 [TEST] Bill Reminder',
        body: 'Test: Your electricity bill is due in 3 days.',
        icon: '🧾',
        route: '/expenses',
    });
}

function checkCreditCardBills() {
    if (!useSettingsStore.getState().notifications.calcReminders) return;
    try {
        const cards = getAllCreditCards();
        for (const card of cards) {
            if (card.currentBalance <= 0) continue;
            const daysUntil = getDaysUntilDue(card.dueDate);
            const name = card.cardName || card.bankName || 'Credit Card';
            const nameParam = card.cardName || card.bankName || { k: 'appUi.notif.creditCard', d: 'Credit Card' };
            const bal = card.currentBalance.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
            if (daysUntil === 0) {
                // getDaysUntilDue() returns 0 on the due day and rolls to next
                // month after it — it is never negative, so 0 means "due today".
                addNotif({
                    type: 'cc_overdue',
                    title: `🔴 ${name} — Payment Due TODAY`,
                    body: `Outstanding: ${bal}. Pay today to avoid late fees, interest and CIBIL impact.`,
                    icon: '🔴',
                    i18n: { pre: '🔴', title: 'appUi.notif.ccDueTodayTitle', body: 'appUi.notif.ccDueTodayBody', params: { name: nameParam, amount: bal } },
                    route: `/expenses/credit-cards/${encodeURIComponent(card.id)}`,
                    itemId: card.id,
                });
            } else if (daysUntil <= 3) {
                addNotif({
                    type: 'cc_due_urgent',
                    title: `⚠️ ${name} — Due in ${daysUntil} day${daysUntil > 1 ? 's' : ''}`,
                    body: `Outstanding: ${bal}. Pay full statement to avoid interest charges.`,
                    icon: '⚠️',
                    i18n: {
                        pre: '⚠️', title: daysUntil === 1 ? 'appUi.notif.ccDueTomorrowTitle' : 'appUi.notif.ccDueInDaysTitle',
                        body: 'appUi.notif.ccUrgentBody', params: { name: nameParam, amount: bal, days: daysUntil },
                    },
                    route: `/expenses/credit-cards/${encodeURIComponent(card.id)}`,
                    itemId: card.id,
                });
            } else if (daysUntil <= 7) {
                addNotif({
                    type: 'cc_due_soon',
                    title: `💳 ${name} — Due in ${daysUntil} days`,
                    body: `Outstanding: ${bal}. Plan your payment to maintain interest-free period.`,
                    icon: '💳',
                    i18n: { pre: '💳', title: 'appUi.notif.ccDueInDaysTitle', body: 'appUi.notif.ccSoonBody', params: { name: nameParam, amount: bal, days: daysUntil } },
                    route: `/expenses/credit-cards/${encodeURIComponent(card.id)}`,
                    itemId: card.id,
                });
            }
        }
    } catch { /* storage unavailable */ }
}

function checkSubscriptionRenewals() {
    if (!useSettingsStore.getState().notifications.calcReminders) return;
    try {
        const subs = useBudgetTrackerStore.getState().subscriptions;
        const today = new Date();
        const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        for (const sub of subs) {
            if (!sub.isActive || !sub.nextDueDate) continue;
            // nextDueDate is set once and never auto-advanced — resolve the TRUE
            // next renewal, else reminders die after the first billing cycle.
            const effectiveDue = getEffectiveNextDue(sub, todayISO);
            if (!effectiveDue) continue;
            const due = parseLocalDate(effectiveDue);
            const diffDays = Math.ceil((due.getTime() - today.getTime()) / 86400000);
            if (diffDays >= 0 && diffDays <= 3) {
                const amt = sub.amount.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
                addNotif({
                    type: 'sub_renewal',
                    title: `🔁 ${sub.name} — Renews ${diffDays === 0 ? 'today' : `in ${diffDays} day${diffDays > 1 ? 's' : ''}`}`,
                    body: `${amt} (${sub.billingCycle}). Review or cancel before renewal.`,
                    icon: '🔁',
                    i18n: {
                        pre: '🔁',
                        title: diffDays === 0 ? 'appUi.notif.subRenewsTodayTitle' : diffDays === 1 ? 'appUi.notif.subRenewsTomorrowTitle' : 'appUi.notif.subRenewsInDaysTitle',
                        body: 'appUi.notif.subRenewBody',
                        params: { name: sub.name, amount: amt, days: diffDays, cycle: { k: `appUi.cycle.${String(sub.billingCycle).toLowerCase()}`, d: String(sub.billingCycle) } },
                    },
                    route: '/expenses?tab=subscriptions',
                    itemId: sub.id,
                });
            }
        }
    } catch { /* store unavailable */ }
}

function checkLoanPayments() {
    if (!useSettingsStore.getState().notifications.calcReminders) return;
    try {
        const loans = getAllLoans().filter(l => l.isActive);
        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        // Clamp a due day to the actual length of its month (31st → 30th/28th).
        const dueIn = (y: number, m: number, d: number) =>
            new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate()));
        for (const loan of loans) {
            const dueDay = loan.emiDueDay || 1;
            // Month-boundary-safe: the old `dueDay - today.getDate()` arithmetic
            // could never fire for due days 1-3 while still in the previous
            // month (e.g. Aug 31 vs due day 2 gave -29, not 2).
            let due = dueIn(now.getFullYear(), now.getMonth(), dueDay);
            if (due < startOfToday) due = dueIn(now.getFullYear(), now.getMonth() + 1, dueDay);
            const diff = Math.round((due.getTime() - startOfToday.getTime()) / 86400000);
            const yesterday = new Date(startOfToday.getTime() - 86400000);
            const wasDueYesterday =
                Math.min(dueDay, new Date(yesterday.getFullYear(), yesterday.getMonth() + 1, 0).getDate()) === yesterday.getDate()
                && isEmiMonth(loan, yesterday);
            const nameParam = loanNameParam(loan);
            const name = typeof nameParam === 'string' ? nameParam : (nameParam as { d?: string }).d || 'Loan';
            // Notify 3 days before and on the due day, only for a real EMI date of the loan (not before
            // its first EMI, not after its last); the day after, a gentle note (the app cannot know
            // whether it was paid).
            if (diff >= 0 && diff <= 3 && isEmiMonth(loan, due)) {
                const emi = loan.emiAmount.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
                addNotif({
                    type: 'loan_payment',
                    title: `🏦 ${name} — EMI ${diff === 0 ? 'due today' : `in ${diff} day${diff > 1 ? 's' : ''}`}`,
                    body: `EMI: ${emi}. Ensure sufficient balance in your repayment account.`,
                    icon: '🏦',
                    i18n: {
                        pre: '🏦',
                        title: diff === 0 ? 'appUi.notif.loanEmiTodayTitle' : diff === 1 ? 'appUi.notif.loanEmiTomorrowTitle' : 'appUi.notif.loanEmiInDaysTitle',
                        body: 'appUi.notif.loanEmiBody',
                        params: { name: nameParam, amount: emi, days: diff },
                    },
                    route: myLoansRoute(loan.id),
                    itemId: loan.id,
                });
            } else if (wasDueYesterday) {
                const emi = loan.emiAmount.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
                addNotif({
                    type: 'loan_overdue',
                    title: `🗓️ ${name}: EMI date was yesterday`,
                    body: `Your ${name} EMI of ${emi} was due yesterday. If it is already paid, you can ignore this.`,
                    icon: '🗓️',
                    i18n: {
                        pre: '🗓️', title: 'appUi.notif.loanOverdueTitle', body: 'appUi.notif.loanOverdueBody',
                        params: { name: nameParam, amount: emi },
                    },
                    route: myLoansRoute(loan.id),
                    itemId: loan.id,
                });
            }
        }
    } catch { /* storage unavailable */ }
}

async function checkAppUpdate() {
    if (!useSettingsStore.getState().notifications.appUpdates) return;
    try {
        const config = await RemoteConfigService.getConfig();
        if (!RemoteConfigService.isUpdateAvailable(APP_VERSION, config.latestVersion)) return;
        const LAST_KEY = 'fincalix_last_update_notif_version';
        if (localStorage.getItem(LAST_KEY) === config.latestVersion) return;
        addNotif({
            type: 'app_update',
            title: `🆕 FinCalix v${config.latestVersion} Available`,
            body: config.updateMessage.message || 'A new version of FinCalix is available with new features and improvements. Tap to update now!',
            icon: '🆕',
            i18n: {
                pre: '🆕', title: 'appUi.notif.appUpdateTitle', params: { version: config.latestVersion },
                ...(config.updateMessage.message ? {} : { body: 'appUi.notif.appUpdateBody' }),
            },
            route: '/__update',
        });
        safeSetItem(LAST_KEY, config.latestVersion);
    } catch {
        // Network unavailable — skip silently
    }
}

function seedInitialNotifications() {
    const SEED_KEY = 'fincalix_scheduler_first_seed';
    if (localStorage.getItem(SEED_KEY)) return;

    const notifs = useNotificationStore.getState().notifications;
    if (notifs.length > 0) {
        safeSetItem(SEED_KEY, 'done');
        return;
    }

    // Welcome notification
    addNotif({
        type: 'general',
        title: '🎉 Welcome to FinCalix!',
        body: 'Your personal finance super-app is ready. Explore 45+ calculators, budget tools, government schemes, and more!',
        icon: '🎉',
        i18n: { pre: '🎉', title: 'appUi.notif.welcomeTitle', body: 'appUi.notif.welcomeBody' },
        route: '/',
    });

    // Daily quote (first launch is always English). Own type so the savings
    // tip below does not replace it via the store's same-day dedup.
    // Added once the quote data has loaded (its chunk is fetched on demand), a moment after the tip below.
    void quoteTextFor('en').then((body) => addNotif({
        type: 'quote_insight',
        title: '💡 Daily Financial Quote',
        body,
        icon: '💡',
        // The bell shows this day's quote in the user's current language.
        i18n: { pre: '💡', title: 'appUi.notif.dailyQuoteTitle', quoteDay: quoteDay(new Date()) },
        route: '/',
    })).catch(() => { /* quote data unavailable — the daily check adds one later */ });

    // Savings tip
    addNotif({
        type: 'savings_insight',
        title: '💡 Smart Savings Tip',
        body: 'Start with the 50-30-20 rule: 50% needs, 30% wants, 20% savings. Try our Budget Tracker to get started!',
        icon: '💡',
        i18n: { pre: '💡', title: 'appUi.notif.smartTipTitle', body: 'appUi.notif.smartTipBody' },
        route: '/expenses',
    });
    // Start the weekly tip clock now, so the first rotating tip arrives next
    // week instead of replacing this one on the same launch.
    safeSetItem(SAVINGS_TIP_AT_KEY, String(Date.now()));

    safeSetItem(SEED_KEY, 'done');
}

// ─── Native scheduled reminders (delivered while the app is closed) ─────────

/** Stable numeric id from (kind, itemId, date) so re-scheduling replaces, never duplicates. */
function stableNotifId(kind: string, itemId: string, dateStr: string): number {
    const s = `${kind}|${itemId}|${dateStr}`;
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; // djb2
    return REMINDER_ID_BASE + (Math.abs(h) % 2000000000);
}

/** Next occurrence of a day-of-month due day, clamped to short months (mirrors getDaysUntilDue). */
function nextDueOccurrence(dueDay: number, today: Date): Date {
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const thisMonthLastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const thisMonth = new Date(today.getFullYear(), today.getMonth(), Math.min(dueDay, thisMonthLastDay));
    if (thisMonth.getTime() >= startOfToday.getTime()) return thisMonth;
    const nextMonthLastDay = new Date(today.getFullYear(), today.getMonth() + 2, 0).getDate();
    return new Date(today.getFullYear(), today.getMonth() + 1, Math.min(dueDay, nextMonthLastDay));
}

function at9AM(d: Date): Date {
    const t = new Date(d);
    t.setHours(9, 0, 0, 0);
    return t;
}

function addDays(d: Date, days: number): Date {
    const t = new Date(d);
    t.setDate(t.getDate() + days);
    return t;
}

let tapListenerRegistered = false;

/**
 * Route the user when they tap a native notification. Uses `retained`
 * delivery from the plugin, so cold-start taps fire once this listener
 * attaches. The route is handed to App.tsx via localStorage + a window
 * event (see PENDING_NAV_KEY consumer in App.tsx).
 */
function registerTapListener() {
    if (tapListenerRegistered) return;
    tapListenerRegistered = true;
    LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const route = event.notification?.extra?.route;
        if (typeof route === 'string' && route.startsWith('/')) {
            safeSetItem(PENDING_NAV_KEY, route);
            window.dispatchEvent(new Event(NOTIFICATION_NAV_EVENT));
        }
    }).catch(() => { tapListenerRegistered = false; });
}

/**
 * Native-only init: create the HIGH-importance channel (idempotent) and make
 * sure POST_NOTIFICATIONS is granted. If the OS reports 'prompt', request it
 * once and remember that we asked; if denied, return false and skip silently.
 */
async function ensureNativeNotificationsReady(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return false;
    registerTapListener();
    try {
        // The channel's name and description in the phone's notification settings, in the user's language
        // (creating it again with the same id updates them).
        const t = i18n.getFixedT(await notificationLang());
        await LocalNotifications.createChannel({
            id: REMINDER_CHANNEL_ID,
            name: t('notifText.channelName', 'Payment reminders'),
            description: t('notifText.channelDesc', 'EMI, credit card and subscription reminders'),
            importance: 4, // HIGH — heads-up banner + sound
            visibility: 1, // PUBLIC
        });
    } catch { /* iOS / channel API unavailable — safe to ignore */ }
    try {
        let perm = await LocalNotifications.checkPermissions();
        if (perm.display === 'prompt' || perm.display === 'prompt-with-rationale') {
            // Request whenever the OS still reports 'prompt' — a state that
            // means the system dialog CAN be shown. The old one-shot
            // PERM_REQUESTED_KEY gate permanently disabled every native
            // notification when the first dialog was dismissed (or fired at
            // a bad cold-boot moment): state stayed 'prompt' but we never
            // asked again. A real denial reports 'denied', which we honor —
            // the OS blocks re-prompting after that anyway.
            safeSetItem(PERM_REQUESTED_KEY, '1');
            perm = await LocalNotifications.requestPermissions();
        }
        return perm.display === 'granted';
    } catch {
        return false;
    }
}

/**
 * Build the next-7-days reminder batch from cards, subscriptions and loans, in the user's language (the
 * same keys the bell uses; the language is re-applied when it changes, through refreshReminders).
 */
async function buildUpcomingReminders(): Promise<LocalNotificationSchema[]> {
    const out: LocalNotificationSchema[] = [];
    if (!useSettingsStore.getState().notifications.calcReminders) return out;
    const t = i18n.getFixedT(await notificationLang()) as unknown as (k: string, o?: Record<string, unknown>) => string;
    const inr = (v: number) => v.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

    const now = new Date();
    const windowEnd = addDays(now, 7).getTime();
    const push = (kind: string, itemId: string, when: Date, en: { title: string; body: string }, m: NotifI18n, route: string) => {
        if (when.getTime() <= now.getTime() || when.getTime() > windowEnd) return;
        const { title, body } = localized(t, en, m);
        out.push({
            id: stableNotifId(kind, itemId, `${when.getFullYear()}-${when.getMonth() + 1}-${when.getDate()}`),
            title,
            body,
            schedule: { at: when, allowWhileIdle: true },
            channelId: REMINDER_CHANNEL_ID,
            extra: { route },
        });
    };

    // Credit cards: 3 days before + on due date (same texts as the bell); a tap opens that card.
    try {
        for (const card of getAllCreditCards()) {
            if (card.currentBalance <= 0) continue;
            const name = card.cardName || card.bankName || 'Credit Card';
            const nameParam: NotifParam = card.cardName || card.bankName || { k: 'appUi.notif.creditCard', d: 'Credit Card' };
            const bal = inr(card.currentBalance);
            const due = nextDueOccurrence(card.dueDate, now);
            const route = `/expenses/credit-cards/${encodeURIComponent(card.id)}`;
            push('cc_pre', card.id, at9AM(addDays(due, -3)),
                { title: `💳 ${name} — Due in 3 days`, body: `Outstanding: ${bal}. Plan your payment to maintain interest-free period.` },
                { pre: '💳', title: 'appUi.notif.ccDueInDaysTitle', body: 'appUi.notif.ccSoonBody', params: { name: nameParam, amount: bal, days: 3 } }, route);
            push('cc_due', card.id, at9AM(due),
                { title: `⚠️ ${name} — Payment due today`, body: `Outstanding: ${bal}. Pay full statement to avoid interest charges.` },
                { pre: '⚠️', title: 'appUi.notif.ccDueTodayTitle', body: 'appUi.notif.ccUrgentBody', params: { name: nameParam, amount: bal } }, route);
        }
    } catch { /* storage unavailable */ }

    // Subscriptions: 1 day before renewal; a tap opens the Subscriptions view.
    try {
        for (const sub of useBudgetTrackerStore.getState().subscriptions) {
            if (!sub.isActive || !sub.nextDueDate) continue;
            const nowISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            const effectiveDue = getEffectiveNextDue(sub, nowISO);
            if (!effectiveDue) continue;
            const due = parseLocalDate(effectiveDue);
            const amt = inr(sub.amount);
            push('sub_pre', sub.id, at9AM(addDays(due, -1)),
                { title: `🔁 ${sub.name} — Renews tomorrow`, body: `${amt} (${sub.billingCycle}). Review or cancel before renewal.` },
                {
                    pre: '🔁', title: 'appUi.notif.subRenewsTomorrowTitle', body: 'appUi.notif.subRenewBody',
                    params: { name: sub.name, amount: amt, days: 1, cycle: { k: `appUi.cycle.${String(sub.billingCycle).toLowerCase()}`, d: String(sub.billingCycle) } },
                }, '/expenses?tab=subscriptions');
        }
    } catch { /* store unavailable */ }

    // Loans: 3 days before (as the bell) + on the EMI day, only on the loan's own EMI dates (none before
    // the first EMI or after the last).
    try {
        for (const loan of getAllLoans().filter(l => l.isActive)) {
            const due = nextDueOccurrence(loan.emiDueDay || 1, now);
            if (!isEmiMonth(loan, due)) continue;
            const emi = inr(loan.emiAmount);
            const nameParam = loanNameParam(loan);
            const name = typeof nameParam === 'string' ? nameParam : (nameParam as { d?: string }).d || 'Loan';
            push('loan_pre', loan.id, at9AM(addDays(due, -3)),
                { title: `🏦 ${name} — EMI in 3 days`, body: `EMI: ${emi}. Ensure sufficient balance in your repayment account.` },
                { pre: '🏦', title: 'appUi.notif.loanEmiInDaysTitle', body: 'appUi.notif.loanEmiBody', params: { name: nameParam, amount: emi, days: 3 } }, myLoansRoute(loan.id));
            push('loan_due', loan.id, at9AM(due),
                { title: `🏦 ${name} — EMI due today`, body: `EMI: ${emi}. Ensure sufficient balance in your repayment account.` },
                { pre: '🏦', title: 'appUi.notif.loanEmiTodayTitle', body: 'appUi.notif.loanEmiBody', params: { name: nameParam, amount: emi } }, myLoansRoute(loan.id));
        }
    } catch { /* storage unavailable */ }

    return out;
}

/**
 * Reconcile + schedule the 7-day native reminder window. Cancels only our
 * reminder ids (>= REMINDER_ID_BASE) so the daily-quote series (1000–1099)
 * is untouched, then schedules the fresh batch. Idempotent per launch.
 */
async function scheduleUpcomingNativeReminders(): Promise<void> {
    try {
        const pending = await LocalNotifications.getPending();
        const stale = pending.notifications
            .filter(n => n.id >= REMINDER_ID_BASE)
            .map(n => ({ id: n.id }));
        if (stale.length > 0) {
            await LocalNotifications.cancel({ notifications: stale });
        }
        const notifications = await buildUpcomingReminders();
        if (notifications.length > 0) {
            await LocalNotifications.schedule({ notifications });
        }
    } catch (e) {
        console.error('Failed to schedule native reminders', e);
    }
}

/**
 * Evening "log today's expenses" reminder — a daily 20:00 IST nudge, in the user's language, that builds
 * the logging habit an expense tracker lives or dies by. Ids 3000–3006 (one
 * per day of a rolling 7-day window; id = 3000 + day offset from today).
 * Refreshed on every launch: cancel the whole range, then reschedule if the
 * toggle is on. Today's slot (id 3000) is skipped when the user has already
 * logged any entry today, so the reminder never nags someone who's done the
 * work — and because this runs on each app open, logging an entry during the
 * day effectively cancels tonight's reminder on the next open.
 */
async function scheduleDailyLogReminders(): Promise<void> {
    try {
        // Cancel our whole id range first so toggling OFF (or re-scheduling)
        // never leaves stale reminders behind.
        const pending = await LocalNotifications.getPending();
        const stale = pending.notifications
            .filter(n => n.id >= LOG_REMINDER_ID_BASE && n.id < LOG_REMINDER_ID_BASE + LOG_REMINDER_DAYS)
            .map(n => ({ id: n.id }));
        if (stale.length > 0) {
            await LocalNotifications.cancel({ notifications: stale });
        }

        // Default TRUE — only an explicit false disables (new flag; older
        // persisted settings without it must behave as enabled).
        if (useSettingsStore.getState().notifications.logReminder === false) return;

        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        let loggedToday = false;
        try { loggedToday = getEntriesForDate(todayStr).length > 0; } catch { /* storage unavailable */ }

        // In the user's selected language.
        const t = i18n.getFixedT(await notificationLang());
        const title = t('notifText.logTitle', "Log today's expenses");
        const body = t('notifText.logBody', 'A 10-second habit that keeps your budget honest.');

        const notifications: LocalNotificationSchema[] = [];
        for (let i = 0; i < LOG_REMINDER_DAYS; i++) {
            const { at } = istSlot(i, LOG_REMINDER_HOUR_IST); // 20:00 IST — end of the spending day
            if (i === 0 && (at.getTime() <= now.getTime() || loggedToday)) continue;
            notifications.push({
                id: LOG_REMINDER_ID_BASE + i,
                title,
                body,
                schedule: { at, allowWhileIdle: true },
                channelId: REMINDER_CHANNEL_ID,
                extra: { route: '/expenses' },
            });
        }
        if (notifications.length > 0) {
            await LocalNotifications.schedule({ notifications });
        }
    } catch (e) {
        console.error('Failed to schedule daily log reminders', e);
    }
}

// Guard so toggle-mashing doesn't re-run the bell sweep more than once per 15 min
let lastBellRefreshAt = 0;

export const NotificationScheduler = {
    /**
     * Re-sync the native 7-day reminder window + evening log reminders NOW.
     * Called after a loan/card/subscription is saved so the user doesn't
     * have to relaunch the app before the new reminders exist.
     */
    async refreshReminders(): Promise<void> {
        // In-app bell checks normally run once per ~23h at launch. If a toggle
        // was OFF at that moment every checker returned early — so flipping it
        // ON later showed nothing until tomorrow. Re-run them here; the store
        // dedupes same-day per item, so repeats are safe.
        if (Date.now() - lastBellRefreshAt > 15 * 60 * 1000) {
            lastBellRefreshAt = Date.now();
            for (const fn of [checkSIPReminders, checkTaxAlerts, checkCreditCardBills, checkSubscriptionRenewals, checkLoanPayments]) {
                try { fn(); } catch { /* isolated */ }
            }
        }
        if (!Capacitor.isNativePlatform()) return;
        try {
            const granted = await ensureNativeNotificationsReady();
            // checkDailyQuote self-gates on its toggle AND handles the
            // toggle-off cancellation — run it even when permission is
            // missing so a disable still clears any stale pending batch.
            try { await checkDailyQuote(); } catch { /* isolated */ }
            if (!granted) return;
            await scheduleUpcomingNativeReminders();
            await scheduleDailyLogReminders();
        } catch (e) {
            console.error('Reminder refresh failed', e);
        }
    },

    initialize() {
        // Always seed for first-time users
        seedInitialNotifications();

        void (async () => {
            // Kick off channel + POST_NOTIFICATIONS settlement WITHOUT awaiting:
            // the in-app (bell) checks below need no OS permission and must not
            // be blocked (or killed) by native permission plumbing.
            const readyPromise = ensureNativeNotificationsReady();

            const gated = shouldRun(); // capture once — LAST_RUN_KEY is set next
            if (gated) {
                safeSetItem(LAST_RUN_KEY, Date.now().toString());

                // Run all in-app (bell) checks — each isolated so one failure
                // can't skip the rest (or the native scheduling further down).
                const bellChecks: Array<[string, () => void]> = [
                    ['SIP', checkSIPReminders],
                    ['tax', checkTaxAlerts],
                    ['creditCard', checkCreditCardBills],
                    ['subscription', checkSubscriptionRenewals],
                    ['loan', checkLoanPayments],
                    ['savings', checkSavingsInsight],
                    ['appUpdate', checkAppUpdate], // async, fire-and-forget
                    ['newSchemes', checkNewSchemes], // async, fire-and-forget (self-contained try/catch)
                ];
                for (const [name, fn] of bellChecks) {
                    try { fn(); } catch (e) { console.error(`Bell check failed: ${name}`, e); }
                }
            }

            // Channel + POST_NOTIFICATIONS must be settled before any native
            // scheduling (incl. checkDailyQuote, which relies on permission).
            const granted = await readyPromise.catch(() => false);

            // ensureNativeNotificationsReady() is always false on web, but the
            // web branch of checkDailyQuote only adds an in-app bell entry
            // (no OS permission needed) — so web stays eligible.
            if (gated && (granted || !Capacitor.isNativePlatform())) {
                // Still 23h-gated; isolated so a quote failure can't
                // block the native reminder refresh below.
                try { await checkDailyQuote(); } catch (e) { console.error('Daily quote check failed', e); }
            }
            if (granted) {
                // Refresh the 7-day native reminder window on EVERY launch (not
                // 23h-gated) so newly added cards/subs/loans and permission grants
                // take effect immediately. Safe: stable ids + cancel-before-schedule.
                try { await scheduleUpcomingNativeReminders(); } catch (e) { console.error('Native reminder refresh failed', e); }
                // Evening log reminder (ids 3000–3006) — also refreshed every
                // launch so an entry logged today cancels tonight's nudge.
                try { await scheduleDailyLogReminders(); } catch (e) { console.error('Log reminder refresh failed', e); }
            }
        })();
    },
};

