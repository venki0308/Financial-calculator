// Shared data for scripts/qa-routes.mjs: the route table (read from src/App.tsx), the calculator
// registry and the schemes (the real modules, bundled with esbuild), English texts, and the seeded
// profile (one saved loan, one credit card, one business, one goal, saved calculations, notifications).
// Nothing here is hand-copied from the app: a new route or calculator is picked up at run time.
import fs from 'node:fs';
import { build } from 'esbuild';

export const APP_TSX = 'src/App.tsx';

// ── Route table ─────────────────────────────────────────────────────────────
/** Every <Route path> in src/App.tsx: { path, component, alias (the <Navigate to>), line }. */
export function readRouteTable() {
    const src = fs.readFileSync(APP_TSX, 'utf8');
    const lines = src.split('\n');
    const routes = [];
    const re = /<Route\s+path="([^"]+)"\s+element=\{<(\w+)([^>]*?)\/>\}/;
    lines.forEach((text, i) => {
        const m = text.match(re);
        if (!m) return;
        const [, path, component, rest] = m;
        if (component === 'AppContent') return;                      // the outer catch-all that mounts the app
        const to = component === 'Navigate' ? (rest.match(/to="([^"]+)"/) || [])[1] : undefined;
        routes.push({ path, component, alias: to, replace: /\breplace\b/.test(rest), line: i + 1 });
    });
    const declared = (src.match(/<Route\s+path=/g) || []).length;
    const catchAll = routes.find((r) => r.path === '*');
    const real = routes.filter((r) => !r.alias && r.path !== '*');
    const aliases = routes.filter((r) => r.alias && r.path !== '*');
    return { routes, real, aliases, catchAll, declared, parsed: routes.length + 1 };
}

/** "/scheme/:id" → a matcher for real addresses. */
export function routeMatcher(pattern) {
    const rx = new RegExp('^' + pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, '([^/]+)') + '/?$');
    return (pathname) => rx.test(pathname);
}

/** The route (real or alias) a path belongs to, or null (the app then redirects to "/"). */
export function findRoute(table, pathname) {
    const exact = table.routes.find((r) => r.path !== '*' && !r.path.includes(':') && r.path === pathname);
    if (exact) return exact;
    return table.routes.find((r) => r.path !== '*' && r.path.includes(':') && routeMatcher(r.path)(pathname)) || null;
}

// ── Registry and schemes: the app's own modules ─────────────────────────────
/** allCalcs, appTools (src/data/calculatorList.ts) and schemes (src/data/schemes.ts), icons dropped. */
export async function readAppData() {
    const stub = {
        name: 'stub-packages',
        setup(build) {
            // Icons and React are not needed to read the data: any import from a package is a stub.
            build.onResolve({ filter: /^[^./]/ }, (args) => (args.kind === 'entry-point' ? null : { path: args.path, namespace: 'stub' }));
            build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
                contents: 'module.exports = new Proxy(function(){}, { get: (_, k) => (k === "__esModule" ? false : String(k)) });', loader: 'js',
            }));
        },
    };
    const out = await build({
        stdin: {
            contents: `
                import { allCalcs, appTools } from './src/data/calculatorList';
                import { schemes } from './src/data/schemes';
                const slim = (c) => ({ nameKey: c.nameKey, descKey: c.descKey, path: c.path, category: c.category, keywords: c.keywords || [] });
                export const data = {
                    allCalcs: allCalcs.map(slim), appTools: appTools.map(slim),
                    schemes: schemes.map((s) => ({ id: s.id, name: s.name, mergedInto: s.mergedInto || null, isActive: s.isActive !== false,
                        officialWebsite: s.officialWebsite, verifiedSource: s.verifiedSource || null, sourceLinks: s.sourceLinks || [] })),
                };`,
            resolveDir: process.cwd(), loader: 'ts',
        },
        bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'error', plugins: [stub],
    });
    const mod = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
    return mod.data;
}

const LOCALES = {};
export function locale(lang) {
    if (!LOCALES[lang]) LOCALES[lang] = JSON.parse(fs.readFileSync(`src/locales/${lang}.json`, 'utf8'));
    return LOCALES[lang];
}
/** A translation by dotted key ("calculators.sip.name"); the key itself when missing, as i18next does. */
export function tr(key, lang = 'en') {
    const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), locale(lang));
    return typeof v === 'string' ? v : key;
}

// ── Seeded profile ──────────────────────────────────────────────────────────
export const IDS = {
    loan: 'loan_1790000000000_qahome001',
    twLoan: 'loan_1790000000001_qabike001',
    goal: 'goal-1790000000002',
    card: 'cc_1790000000003_qacard001',
    biz: 'biz_1790000000004_qashop001',
    savedSip: 'SIP-Save-1790000000005',
};

const emi = (p, annual, n) => { const r = annual / 1200; return r === 0 ? p / n : (p * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1); };

/** The values the "saved items reopen with their values" checks look for. */
export const SEED = {
    loan: { amount: 4725000, rate: 8.35, tenureMonths: 216, years: 18, start: '2024-06-05', dueDay: 5, name: 'QA Home Loan 47.25L' },
    twLoan: { amount: 96000, rate: 11.25, tenureMonths: 30, start: '2025-09-10', dueDay: 10, name: 'QA Bike Loan' },
    card: { name: 'QA Rewards Card', bank: 'QA Bank', limit: 275000, balance: 41350, apr: 41.88, last4: '4321' },
    goal: { name: 'QA Goal Europe Trip', currentCost: 615000, years: 4, expectedReturn: 11, savings: 35000, inflation: 5 },
    sip: { monthly: 12345, rate: 11, years: 7 },
    biz: { name: 'QA Tea Stall' },
};

/** A notification as the app stores it; `route` is where a tap goes. */
export function notification(i, route, title) {
    return {
        id: `notif_qa_${String(i).padStart(3, '0')}`, type: 'general', category: 'reminder',
        title: title || `QA open ${route}`, body: `Opens ${route}`, icon: '🧭',
        isRead: false, isActionable: true, actionRoute: route, metadata: { calcId: `qa-${i}` },
        createdAt: Date.now() - i * 1000,
    };
}

/**
 * localStorage for a test profile. `seeded: false` is a first launch with the disclaimer accepted;
 * `seeded: true` adds expenses, a saved loan, a card, a business, a goal, saved calculations,
 * bookmarks and recently used tools. `notifications` (routes) fills the notification list.
 */
export function buildStorage({ seeded = false, lang = 'en', dark = true, notifications = [], recent, expenses, schemeIds = [] } = {}) {
    const s = {
        fincalix_dev_access: 'true',
        fincalix_disclaimer_accepted_v4: 'true',
        fincalix_analytics_consent: 'denied',
        fincalix_analytics_test_traffic: '1',
        language: lang,
        'settings-storage': JSON.stringify({ state: { darkMode: dark, language: lang }, version: 0 }),
    };
    if (notifications.length) {
        s.fincalix_notifications = JSON.stringify({ state: { notifications: notifications.map((r, i) => (typeof r === 'string' ? notification(i, r) : r)) }, version: 0 });
    }
    if (recent) s.fincalix_recently_used = JSON.stringify(recent);
    if (!seeded) return s;

    const now = Date.now();
    const iso = new Date(now).toISOString();
    const L = SEED.loan, T = SEED.twLoan, C = SEED.card, G = SEED.goal;
    const loanProfile = (x, extra = {}) => ({
        loanAmount: x.amount, annualRate: x.rate, tenureMonths: x.tenureMonths, emiAmount: Math.round(emi(x.amount, x.rate, x.tenureMonths)),
        disbursementDate: x.start, emiDueDay: x.dueDay, loanType: 'floating', ...extra,
    });
    const storedLoan = (id, x, loanType) => ({
        id, nickName: x.name, loanType, lenderName: '', loanAmount: x.amount, interestRate: x.rate, tenureMonths: x.tenureMonths,
        emiAmount: Math.round(emi(x.amount, x.rate, x.tenureMonths)), rateType: 'floating', disbursementDate: x.start, emiDueDay: x.dueDay,
        createdAt: iso, updatedAt: iso, isActive: true,
    });
    const goalFV = G.currentCost * Math.pow(1 + G.inflation / 100, G.years);
    s['live-status-storage'] = JSON.stringify({
        state: {
            savedProfiles: [
                { id: IDS.loan, name: L.name, calculatorType: 'Home Loan', profileData: loanProfile(L, { calcRoute: '/calculator/home-loan' }), createdAt: now, updatedAt: now },
                { id: IDS.twLoan, name: T.name, calculatorType: 'Two Wheeler Loan', profileData: loanProfile(T, { calcRoute: '/two-wheeler-loan' }), createdAt: now - 1, updatedAt: now - 1 },
                { id: IDS.goal, name: G.name, calculatorType: 'Goal Planner',
                    profileData: { monthlySip: 11900, annualReturn: G.expectedReturn, targetAmount: Math.round(goalFV), totalInvestment: 571200, startDate: '2026-01-15' },
                    createdAt: now - 2, updatedAt: now - 2 },
            ],
        },
        version: 0,
    });
    s.fincalix_my_loans = JSON.stringify([storedLoan(IDS.loan, L, 'home_loan'), storedLoan(IDS.twLoan, T, 'two_wheeler_loan')]);
    s.fincalix_credit_cards = JSON.stringify([{
        id: IDS.card, cardName: C.name, bankName: C.bank, cardNetwork: 'Visa', cardColor: '#3b82f6', last4Digits: C.last4,
        creditLimit: C.limit, currentBalance: C.balance, minimumDue: 2068, statementBalance: C.balance, annualInterestRate: C.apr,
        annualFee: 999, annualFeeMonth: 4, feeWaiverSpend: 200000, cashAdvanceFee: 2.5, forexMarkup: 3.5, latePaymentFee: 750, overLimitFee: 600,
        statementDate: 12, dueDate: 2, cardOpenedDate: '2023-04-10', rewardType: 'points', baseRewardRate: 1, rewardValuePerPoint: 0.25,
        pendingRewardPoints: 5200, annualSpend: 180000, isActive: true, notes: '', createdAt: iso, updatedAt: iso,
    }]);
    s.fincalix_businesses = JSON.stringify([{ id: IDS.biz, name: SEED.biz.name, type: 'restaurant', emoji: '🍵', createdAt: iso, updatedAt: iso }]);
    const today = new Date(now - new Date(now).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    s.fincalix_business_entries = JSON.stringify([
        { id: 'bizentry_qa_1', businessId: IDS.biz, date: today, type: 'income', amount: 4200, category: 'sales', note: 'Counter sales', createdAt: iso },
        { id: 'bizentry_qa_2', businessId: IDS.biz, date: today, type: 'expense', amount: 1350, category: 'ingredients', note: 'Milk and tea', createdAt: iso },
    ]);
    s['calculator-storage'] = JSON.stringify({
        state: {
            savedCalculations: [
                { id: IDS.savedSip, calculatorType: 'SIP Calculator', inputValues: { monthly: SEED.sip.monthly, rate: SEED.sip.rate, years: SEED.sip.years },
                    resultValues: { primary: 1493000, invested: 1036980, returns: 456020, label: 'Maturity' }, timestamp: now - 60000 },
                { id: IDS.goal, calculatorType: 'Goal Planner',
                    inputValues: { currentCost: G.currentCost, targetYears: G.years, expectedReturn: G.expectedReturn, currentSavings: G.savings, inflationRate: G.inflation, goalType: 'travel', name: G.name },
                    resultValues: { primary: 11900, label: 'Monthly SIP', invested: 571200, returns: 176300 }, timestamp: now - 120000 },
            ],
            history: [
                { id: 'hist-qa-1', calculatorType: 'SIP Calculator', inputValues: { monthly: SEED.sip.monthly, rate: SEED.sip.rate, years: SEED.sip.years }, resultValues: { primary: 1493000 }, timestamp: now - 30000 },
                { id: 'hist-qa-2', calculatorType: 'Loan EMI', inputValues: { principal: 3000000, rate: 8.75, tenure: 20 }, resultValues: { emi: 26511 }, timestamp: now - 90000 },
            ],
        },
        version: 0,
    });
    if (schemeIds.length) s['scheme-storage'] = JSON.stringify({ state: { bookmarkedSchemes: schemeIds }, version: 0 });
    if (!recent) s.fincalix_recently_used = JSON.stringify(['/calculator/sip', '/gold-loan', '/calculator/gst', '/cibil-score']);
    if (expenses) {
        s.fincalix_entries = JSON.stringify(expenses.entries);
        s.fincalix_budgets = JSON.stringify(expenses.budgets);
    }
    return s;
}

/** Real addresses for the routes with a parameter (seeded ids, real scheme ids). */
export function paramAddresses(pattern, data) {
    if (pattern === '/scheme/:id') return data.schemes.map((s) => `/scheme/${s.id}`);
    if (pattern === '/my-loans/:loanId') return [`/my-loans/${IDS.loan}`, `/my-loans/${IDS.goal}`];
    if (pattern === '/business-tracker/:bizId') return [`/business-tracker/${IDS.biz}`];
    if (pattern === '/expenses/credit-cards/:id') return [`/expenses/credit-cards/${IDS.card}`];
    return null;
}

/** Indian digit grouping, as the app shows amounts: 4725000 → "47,25,000". */
export function inr(n) { return Math.round(n).toLocaleString('en-IN'); }
