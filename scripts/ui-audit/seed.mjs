// Sample data for the UI audit's "results" state. Everything is fictional.
// Shapes follow the app's own stores: src/store/*.ts and src/utils/*Storage.ts.
// The expense entries and budgets are the marketing tool's demo month (tools/marketing/demo-data.mjs).
import { EXPENSES, DEMO_NOW } from '../../tools/marketing/demo-data.mjs';

export { DEMO_NOW };

const iso = (d) => new Date(d).toISOString();
const ms = (d) => new Date(d).getTime();
const NOW = ms(DEMO_NOW);

/** Ids used by the inventory for the parameter routes. */
export const IDS = {
    loanTracked: 'loan_1790000000000_homeaudit',     // in both stores, start date in the past: tracker shows
    loanStorageOnly: 'loan_1790000000001_caraudit',  // only in loanStorage (the older path), still listed
    goal: 'Goal-1790000000002',
    sip: 'SIP-1790000000003',
    card1: 'cc_1790000000004_audit1',
    card2: 'cc_1790000000005_audit2',
    business: 'biz_1790000000006_audit',
};

const emi = (p, annual, n) => { const r = annual / 1200; return Math.round(p * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1)); };

function loans() {
    const home = { loanAmount: 4500000, annualRate: 8.5, tenureMonths: 240, emiAmount: emi(4500000, 8.5, 240), disbursementDate: '2024-06-05', emiDueDay: 5, loanType: 'floating', method: 'reducing' };
    const car = { loanAmount: 800000, annualRate: 9.25, tenureMonths: 60, emiAmount: emi(800000, 9.25, 60), disbursementDate: '2026-02-10', emiDueDay: 10, loanType: 'fixed' };
    const live = [
        { id: IDS.loanTracked, name: 'Home loan (sample)', calculatorType: 'Home Loan', profileData: { ...home, calcRoute: '/calculator/home-loan' }, createdAt: ms('2026-10-02T09:00:00+05:30'), updatedAt: ms('2026-10-02T09:00:00+05:30') },
        { id: IDS.goal, name: 'Child education (sample)', calculatorType: 'Goal Planner', profileData: { monthlySip: 21500, annualReturn: 12, targetAmount: 4072000, totalInvestment: 2580000, startDate: '2026-01-05' }, createdAt: ms('2026-10-05T09:00:00+05:30'), updatedAt: ms('2026-10-05T09:00:00+05:30') },
        { id: IDS.sip, name: 'Monthly SIP (sample)', calculatorType: 'SIP Calculator', profileData: { monthlySip: 10000, annualReturn: 12, tenureYears: 15, startDate: '2025-04-05', totalInvestment: 1800000, targetAmount: 5045760 }, createdAt: ms('2026-10-06T09:00:00+05:30'), updatedAt: ms('2026-10-06T09:00:00+05:30') },
    ];
    const stored = [
        { id: IDS.loanTracked, nickName: 'Home loan (sample)', loanType: 'home_loan', lenderName: '', loanAmount: home.loanAmount, interestRate: home.annualRate, tenureMonths: home.tenureMonths, emiAmount: home.emiAmount, rateType: 'floating', disbursementDate: home.disbursementDate, emiDueDay: 5, createdAt: iso('2026-10-02T09:00:00+05:30'), updatedAt: iso('2026-10-02T09:00:00+05:30'), isActive: true },
        { id: IDS.loanStorageOnly, nickName: 'Car loan (sample)', loanType: 'car_loan', lenderName: '', loanAmount: car.loanAmount, interestRate: car.annualRate, tenureMonths: car.tenureMonths, emiAmount: car.emiAmount, rateType: 'fixed', disbursementDate: car.disbursementDate, emiDueDay: 10, foreclosureChargePercent: 3, createdAt: iso('2026-10-03T09:00:00+05:30'), updatedAt: iso('2026-10-03T09:00:00+05:30'), isActive: true },
    ];
    return { live, stored };
}

function creditCards() {
    const base = { annualFeeMonth: 4, cashAdvanceFee: 2.5, forexMarkup: 3.5, latePaymentFee: 750, overLimitFee: 600, rewardValuePerPoint: 0.25, isActive: true, notes: '', createdAt: iso('2026-09-01T09:00:00+05:30'), updatedAt: iso('2026-11-10T09:00:00+05:30') };
    return [
        { ...base, id: IDS.card1, cardName: 'Everyday Rewards (sample)', bankName: 'Sample Bank', cardNetwork: 'Visa', cardColor: '#4F46E5', last4Digits: '4321', creditLimit: 200000, currentBalance: 48500, minimumDue: 2425, statementBalance: 48500, annualInterestRate: 42, annualFee: 999, feeWaiverSpend: 200000, statementDate: 18, dueDate: 6, cardOpenedDate: '2022-03-15', rewardType: 'points', baseRewardRate: 2, pendingRewardPoints: 6400, rewardExpiryDate: '2027-03-31', annualSpend: 360000 },
        { ...base, id: IDS.card2, cardName: 'Fuel Cashback (sample)', bankName: 'Sample Bank', cardNetwork: 'RuPay', cardColor: '#0F766E', last4Digits: '8765', creditLimit: 100000, currentBalance: 12300, minimumDue: 615, statementBalance: 12300, annualInterestRate: 39.6, annualFee: 0, feeWaiverSpend: 0, statementDate: 25, dueDate: 14, cardOpenedDate: '2024-08-01', rewardType: 'cashback', baseRewardRate: 1, pendingRewardPoints: 0, annualSpend: 120000 },
    ];
}

function calculatorStore() {
    const t = (d) => ms(d);
    const savedCalculations = [
        { id: IDS.goal, calculatorType: 'Goal Planner', inputValues: { customName: 'Child education (sample)', goalName: 'Child Education', currentCost: 2500000, inflationRate: 5, targetYears: 10, expectedReturn: 12, currentSavings: 0 }, resultValues: { primary: 21500, label: 'Monthly SIP', invested: 2580000, returns: 1492000 }, timestamp: t('2026-10-05T09:00:00+05:30') },
        { id: 'SIP-1790000000010', calculatorType: 'SIP Calculator', inputValues: { customName: 'Retirement SIP (sample)', monthly: 10000, rate: 12, years: 15 }, resultValues: { primary: 5045760, invested: 1800000, returns: 3245760, label: 'Expected Future Value' }, timestamp: t('2026-11-02T10:00:00+05:30') },
        { id: 'EMI-1790000000011', calculatorType: 'Home Loan', inputValues: { customName: 'Flat in the city (sample)', principal: 4500000, rate: 8.5, tenure: 20 }, resultValues: { primary: 39052, label: 'Monthly EMI', invested: 4500000, returns: 4872480 }, timestamp: t('2026-11-08T10:00:00+05:30') },
        { id: 'FD-1790000000012', calculatorType: 'FD Calculator', inputValues: { principal: 500000, rate: 6.5, years: 5 }, resultValues: { primary: 690210, invested: 500000, returns: 190210, label: 'Maturity Amount' }, timestamp: t('2026-11-12T10:00:00+05:30') },
    ];
    const history = [
        { id: 'SIP-1790000000020', calculatorType: 'SIP Calculator', inputValues: { monthly: 7500, rate: 12, years: 10 }, resultValues: { primary: 1742543, invested: 900000, returns: 842543, label: 'Expected Future Value' }, timestamp: t('2026-11-15T18:20:00+05:30') },
        { id: 'EMI-1790000000021', calculatorType: 'Loan EMI', inputValues: { principal: 1200000, rate: 9, tenure: 7 }, resultValues: { primary: 19307, label: 'Monthly EMI', invested: 1200000, returns: 421788 }, timestamp: t('2026-11-14T11:05:00+05:30') },
        { id: 'TAX-1790000000022', calculatorType: 'Income Tax', inputValues: { income: 1450000, regime: 'new' }, resultValues: { primary: 101400, label: 'Total Tax' }, timestamp: t('2026-11-13T09:40:00+05:30') },
        { id: 'PPF-1790000000023', calculatorType: 'PPF Calculator', inputValues: { yearly: 150000, rate: 7.1, years: 15 }, resultValues: { primary: 4068209, invested: 2250000, returns: 1818209, label: 'Maturity Value' }, timestamp: t('2026-11-10T20:15:00+05:30') },
        { id: 'GST-1790000000024', calculatorType: 'GST Calculator', inputValues: { amount: 50000, rate: 18 }, resultValues: { primary: 59000, label: 'Final Amount' }, timestamp: t('2026-11-09T13:00:00+05:30') },
    ];
    return { state: { savedCalculations, history }, version: 0 };
}

function notifications() {
    const n = (i, hoursAgo, o) => ({ id: `notif_${NOW - hoursAgo * 3600000}_a${i}`, isRead: false, isActionable: true, actionLabel: 'Open', metadata: {}, createdAt: NOW - hoursAgo * 3600000, ...o });
    return {
        state: {
            notifications: [
                n(1, 1, { type: 'quote_insight', category: 'insight', title: '💡 Daily Financial Quote', body: 'A little saved every month grows into something big.', icon: '💡', actionRoute: '/' }),
                n(2, 5, { type: 'emi_reminder', category: 'reminder', title: '📅 EMI due in 3 days', body: 'Home loan (sample): the next EMI is due on 5 December.', icon: '📅', actionRoute: `/my-loans?loan=${IDS.loanTracked}` }),
                n(3, 26, { type: 'budget_alert', category: 'alert', title: '⚠️ Shopping budget almost used', body: 'You have spent 94% of your Shopping budget for this month.', icon: '⚠️', actionRoute: '/expenses' }),
                n(4, 50, { type: 'calc_saved', category: 'calculator', title: '✅ Calculation saved', body: 'Retirement SIP (sample) was saved to your calculations.', icon: '✅', actionRoute: '/profile/saved', isRead: true }),
                n(5, 75, { type: 'savings_insight', category: 'insight', title: '💡 Smart Savings Tip', body: 'Start with the 50-30-20 rule: 50% needs, 30% wants, 20% savings.', icon: '💡', actionRoute: '/expenses', isRead: true }),
            ],
        },
        version: 0,
    };
}

function business() {
    const created = iso('2026-10-20T09:00:00+05:30');
    const businesses = [{ id: IDS.business, name: 'Corner Tiffin Centre (sample)', type: 'restaurant', emoji: '🍽', createdAt: created, updatedAt: created }];
    const rows = [
        ['2026-11-16', 'income', 6400, 'sales', 'Counter sales'], ['2026-11-16', 'income', 1800, 'online', 'App orders'], ['2026-11-16', 'expense', 2300, 'ingredients', 'Vegetables and rice'],
        ['2026-11-15', 'income', 7100, 'sales', 'Counter sales'], ['2026-11-15', 'expense', 900, 'utilities', 'Gas cylinder'], ['2026-11-15', 'expense', 1500, 'staff', 'Daily wages'],
        ['2026-11-14', 'income', 5200, 'sales', 'Counter sales'], ['2026-11-14', 'expense', 2600, 'ingredients', 'Weekly stock'], ['2026-11-10', 'income', 9000, 'catering', 'Birthday order'],
        ['2026-11-01', 'expense', 12000, 'rent', 'Shop rent'], ['2026-10-28', 'income', 6100, 'sales', 'Counter sales'], ['2026-10-28', 'expense', 2100, 'ingredients', 'Stock'],
    ];
    const entries = rows.map(([date, type, amount, category, note], i) => ({ id: `bizentry_${ms(date + 'T10:00:00+05:30') + i}_a${i}`, businessId: IDS.business, date, type, amount, category, note, createdAt: iso(`${date}T1${i % 10}:00:00+05:30`) }));
    return { businesses, entries };
}

/** Every localStorage key of a profile. `seeded` false = a new user who has only accepted the first-launch disclaimer. */
export function profileStorage({ lang = 'en', dark = true, seeded = false, disclaimerAccepted = true } = {}) {
    const store = {
        fincalix_dev_access: 'true',
        fincalix_analytics_consent: 'denied',          // no analytics during the audit
        fincalix_analytics_test_traffic: '1',
        fincalix_notif_perm_requested: '1',
        language: lang,
        'settings-storage': JSON.stringify({ state: { darkMode: dark, language: lang, notifications: { priceAlerts: true, newSchemes: true, calcReminders: true, appUpdates: true, dailyQuotes: true, logReminder: true } }, version: 0 }),
    };
    if (disclaimerAccepted) store.fincalix_disclaimer_accepted_v4 = 'true';
    if (!seeded) return store;

    const { live, stored } = loans();
    const biz = business();
    Object.assign(store, {
        fincalix_entries: JSON.stringify(EXPENSES.entries),
        fincalix_budgets: JSON.stringify(EXPENSES.budgets),
        fincalix_accounts: JSON.stringify([
            { id: 'acc_1790000000030_a', name: 'Salary account (sample)', accountType: 'salary', bankName: 'Sample Bank', lastFourDigits: '1122', manualBalance: 84250, balanceDate: '2026-11-15', color: '#3B82F6', icon: '🏦', isActive: true, createdAt: iso('2026-09-01T09:00:00+05:30') },
            { id: 'acc_1790000000031_b', name: 'Cash in hand', accountType: 'cash', bankName: '', manualBalance: 3200, balanceDate: '2026-11-15', color: '#10B981', icon: '💵', isActive: true, createdAt: iso('2026-09-01T09:00:00+05:30') },
        ]),
        fincalix_recurring: JSON.stringify([
            { id: 'rec_1790000000032_a', type: 'expense', amount: 28000, category: 'rent_housing', paymentMethod: 'net_banking', note: 'Monthly rent', frequency: 'monthly', anchorDay: 1, nextDueDate: '2026-12-01', isActive: true, createdAt: iso('2026-09-01T09:00:00+05:30'), updatedAt: iso('2026-11-01T09:00:00+05:30') },
            { id: 'rec_1790000000033_b', type: 'income', amount: 112000, category: 'salary', paymentMethod: 'net_banking', note: 'Salary', frequency: 'monthly', anchorDay: 1, nextDueDate: '2026-12-01', isActive: true, createdAt: iso('2026-09-01T09:00:00+05:30'), updatedAt: iso('2026-11-01T09:00:00+05:30') },
        ]),
        'budget-tracker-storage': JSON.stringify({
            state: {
                monthlyIncome: EXPENSES.monthlyIncome,
                subscriptions: [
                    { id: 'sub_1790000000034_a', name: 'Video streaming', amount: 649, billingCycle: 'monthly', nextDueDate: '2026-12-02', category: 'entertainment', colorTag: '#EF4444', isActive: true, createdAt: '2026-08-02' },
                    { id: 'sub_1790000000035_b', name: 'Cloud storage', amount: 1300, billingCycle: 'yearly', nextDueDate: '2027-03-10', category: 'others', colorTag: '#3B82F6', isActive: true, createdAt: '2026-03-10' },
                ],
            },
            version: 0,
        }),
        'live-status-storage': JSON.stringify({ state: { savedProfiles: live }, version: 0 }),
        fincalix_my_loans: JSON.stringify(stored),
        fincalix_credit_cards: JSON.stringify(creditCards()),
        'calculator-storage': JSON.stringify(calculatorStore()),
        fincalix_cibil_profile: JSON.stringify({ score: 742, isNTC: false, lastUpdated: iso('2026-11-01T09:00:00+05:30'), employmentType: null, gender: null, history: [{ score: 705, date: iso('2026-05-01T09:00:00+05:30') }, { score: 728, date: iso('2026-08-01T09:00:00+05:30') }, { score: 742, date: iso('2026-11-01T09:00:00+05:30') }], isSimulated: false }),
        cibil_onboarding_shown: '1',
        fincalix_businesses: JSON.stringify(biz.businesses),
        fincalix_business_entries: JSON.stringify(biz.entries),
        fincalix_notifications: JSON.stringify(notifications()),
        'scheme-storage': JSON.stringify({ state: { bookmarkedSchemes: ['c-pmkisan', 'c-kcc'] }, version: 0 }),
        fincalix_recently_used: JSON.stringify(['/calculator/sip', '/calculator/home-loan', '/calculator/income-tax', '/calculator/ppf']),
    });
    return store;
}

/** What each seed must show, checked once per run on the dark English "results" profile. */
export const SEED_CHECKS = [
    { route: '/expenses', text: /Budget|Spent/i, what: 'expense entries and budgets (Budget tab)' },
    { route: '/my-loans', text: /Home loan \(sample\)/, what: 'saved loan with a start date' },
    { route: '/my-loans', text: /Car loan \(sample\)/, what: 'saved loan from loanStorage only' },
    { route: '/my-loans', text: /Child education \(sample\)/, what: 'saved goal' },
    { route: `/expenses/credit-cards/${IDS.card1}`, text: /Everyday Rewards \(sample\)/, what: 'credit card' },
    { route: '/profile/saved', text: /Retirement SIP \(sample\)|SIP/, what: 'saved calculations' },
    { route: '/profile/history', text: /SIP|EMI/, what: 'calculation history' },
    { route: '/profile', text: /742/, what: 'CIBIL profile' },
    { route: '/business-tracker', text: /Corner Tiffin Centre \(sample\)/, what: 'business' },
    { route: '/notifications', text: /EMI due in 3 days/, what: 'notifications' },
    { route: '/profile/bookmarks', text: /Kisan/, what: 'bookmarked schemes' },
];
