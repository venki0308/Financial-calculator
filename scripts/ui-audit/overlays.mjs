// Hand-listed parts of the app that have no route of their own: expense-tracker tabs, what to press
// on a screen to make it show results, and every overlay (modal, bottom sheet, picker, toast) with the
// steps that open it. Steps are written against the English UI; `words(lang)` finds the same control
// in another language through the locale files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IDS } from './seed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const flatten = (obj, prefix = '', out = {}) => { for (const [k, v] of Object.entries(obj)) { if (v && typeof v === 'object') flatten(v, `${prefix}${k}.`, out); else out[prefix + k] = v; } return out; };
const localeCache = {};
const locale = (lang) => (localeCache[lang] ??= flatten(JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'locales', `${lang}.json`), 'utf8'))));
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** English UI text → a pattern that matches it in `lang` (and in English, for text the app leaves untranslated). */
export function words(lang) {
    const en = locale('en');
    const other = lang === 'en' ? null : locale(lang);
    return (text, { exact = false } = {}) => {
        const alts = new Set([text]);
        if (other) for (const [k, v] of Object.entries(en)) if (v === text && typeof other[k] === 'string' && other[k]) alts.add(other[k]);
        const body = [...alts].map(escapeRx).join('|');
        return new RegExp(exact ? `^\\s*(?:${body})\\s*$` : `(?:${body})`, 'i');
    };
}
export const errorTexts = (lang) => [locale(lang)['error.title'], locale('en')['error.title']].filter(Boolean);

const button = (page, rx) => page.getByRole('button', { name: rx }).first();
const pause = (page, ms = 350) => page.waitForTimeout(ms);

// ── Expense tracker: tabs and report views (one route, eight views) ─────────
const expenseTab = (n) => async (page) => { await page.locator('.sticky button.flex-1').nth(n).click(); await pause(page, 700); };
export const TABS = [
    { slug: 'expenses-daily', name: 'Expense tracker: Daily tab', route: '/expenses', how: 'Expenses → Daily tab', open: expenseTab(1) },
    { slug: 'expenses-weekly', name: 'Expense tracker: Weekly tab', route: '/expenses', how: 'Expenses → Weekly tab', open: expenseTab(2) },
    { slug: 'expenses-monthly', name: 'Expense tracker: Monthly tab', route: '/expenses', how: 'Expenses → Monthly tab', open: expenseTab(3) },
    { slug: 'expenses-yearly', name: 'Expense tracker: Yearly tab', route: '/expenses', how: 'Expenses → Yearly tab', open: expenseTab(4) },
    { slug: 'expenses-reports', name: 'Expense tracker: Reports (Insights & Overview)', route: '/expenses', how: 'Expenses → Reports tab', open: expenseTab(5) },
    { slug: 'expenses-reports-download', name: 'Expense tracker: Reports (Download Reports)', route: '/expenses', how: 'Expenses → Reports tab → Download Reports',
        open: async (page, { w }) => { await expenseTab(5)(page); await button(page, w('Download Reports')).click(); await pause(page, 700); } },
    { slug: 'expenses-subscriptions', name: 'Expense tracker: Subscriptions', route: '/expenses', how: 'Expenses → Budget tab → Subscriptions',
        open: async (page, { w }) => { await button(page, w('Subscriptions', { exact: true })).click(); await pause(page, 700); } },
    { slug: 'expenses-credit-cards', name: 'Expense tracker: Credit cards list', route: '/expenses', how: 'Expenses → Budget tab → Cards',
        open: async (page, { w }) => { await button(page, w('Cards', { exact: true })).click(); await pause(page, 700); } },
];

// ── What makes a screen show results (the "results" state) ──────────────────
async function pickTrackerDate(page) {
    const field = page.locator('[data-tracker-card] [data-date-input="empty"]').first();
    if (!(await field.count())) return false;
    await field.scrollIntoViewIfNeeded();
    await field.click();
    await page.locator('[data-cal-prev]').waitFor({ timeout: 3000 });
    for (let i = 0; i < 14; i++) await page.locator('[data-cal-prev]').click();
    await page.locator('[data-cal-day]:not([disabled])').nth(4).click();
    await pause(page, 500);
    return true;
}
async function pressCalculate(page, w) {
    const b = page.locator('main button').filter({ hasText: w('Calculate') }).first();
    if (!(await b.count()) || !(await b.isVisible())) return false;
    const label = (await b.innerText()).trim();
    if (label.length > 40) return false;   // a card that mentions "calculate", not a button to press
    await b.click();
    await pause(page, 600);
    return true;
}
const fillNth = async (page, n, value) => { const el = page.locator('main input').nth(n); await el.click(); await el.fill(String(value)); await el.evaluate((x) => x.blur()); };
const ROUTE_RESULTS = {
    '/goal-planner': async (page) => { await page.locator('button.w-full.p-5').nth(1).click(); await pause(page, 700); return 'chose the Child Education goal'; },
    '/financial-advisor': async (page, { w }) => {
        for (const [i, v] of [[0, 120000], [1, 32], [2, 65000], [3, 400000], [4, 0]]) await fillNth(page, i, v);
        for (const g of ['Buy House', 'Child Education', 'Retirement']) await button(page, w(g, { exact: true })).click();
        await button(page, w('Generate My Plan')).click();
        await pause(page, 1800);
        return 'filled the profile and pressed Generate My Plan';
    },
    '/calculator/age': async (page) => {
        await page.locator('[data-date-input]').first().click();
        await page.locator('[data-cal-year-open]').click();
        await page.locator('[data-cal-year="1990"]').click();
        await page.locator('[data-cal-day]:not([disabled])').nth(14).click();
        await pause(page, 600);
        return 'entered a date of birth in 1990';
    },
    '/calculator/scientific': async (page) => {
        for (const k of ['7', '8', '9']) await page.locator('main button', { hasText: new RegExp(`^${k}$`) }).first().click();
        return 'typed 789';
    },
};
/** Run on a screen in the "results" state. Returns what was done (for the screen log). */
export async function showResults(page, route, lang) {
    const w = words(lang);
    const done = [];
    const specific = ROUTE_RESULTS[route];
    if (specific) { try { done.push(await specific(page, { w })); } catch (err) { done.push(`route steps failed: ${String(err.message).split('\n')[0].slice(0, 80)}`); } }
    try { if (await pressCalculate(page, w)) done.push('pressed Calculate'); } catch { /* no button */ }
    try { if (await pickTrackerDate(page)) done.push('entered a start date in the tracker card'); } catch (err) { done.push(`tracker date failed: ${String(err.message).split('\n')[0].slice(0, 80)}`); }
    return done;
}

// ── Overlays ────────────────────────────────────────────────────────────────
// state: which profile ("results" = seeded, "empty" = new user). profile: extra profile options.
// open(page): the steps. scope: audit only this selector (for overlays that are there from the start).
const fill = async (page, selector, text) => { const el = page.locator(selector).first(); await el.click(); await el.fill(text); await pause(page, 600); };
/** Zustand keeps each store's state (actions included) on the hooks of the components that read it. */
const callStoreAction = (page, action, args) => page.evaluate(({ action, args }) => {
    const root = document.getElementById('root');
    const key = Object.keys(root).find((k) => k.startsWith('__reactContainer$'));
    const seen = new Set();
    const first = root[key];
    const stack = [first && first.stateNode && first.stateNode.current ? first.stateNode.current : first];   // the tree on screen, not its stale twin
    while (stack.length) {
        const f = stack.pop();
        if (!f || seen.has(f)) continue;
        seen.add(f);
        for (let h = f.memoizedState, i = 0; h && typeof h === 'object' && i < 40; h = h.next, i++) {
            for (const v of [h.memoizedState, h.queue && h.queue.value]) {
                if (v && typeof v === 'object' && typeof v[action] === 'function') { v[action](...args); return true; }
            }
        }
        stack.push(f.sibling, f.child);
    }
    return false;
}, { action, args });

export const OVERLAYS = [
    { slug: 'first-launch-disclaimer', name: 'First-launch disclaimer', route: '/', state: 'empty', profile: { disclaimerAccepted: false }, scope: '.fixed.inset-0',
        how: 'First launch of the app, before anything is accepted', open: async () => {} },
    { slug: 'update-optional-banner', name: 'Update available (banner)', route: '/', state: 'results', profile: { update: 'optional' }, scope: '.fixed:not([data-bottom-nav])',
        how: 'config.json reports a newer version (mocked: latestVersion 99.0.0)', open: async (page) => { await pause(page, 900); } },
    { slug: 'update-required-modal', name: 'Update required (full-screen)', route: '/', state: 'results', profile: { update: 'required' }, scope: '.fixed.inset-0',
        how: 'config.json requires a newer version (mocked: minRequiredVersion 99.0.0)', open: async (page) => { await pause(page, 900); } },
    { slug: 'storage-full-dialog', name: 'Storage full dialog', route: '/', state: 'results',
        how: 'A save fails because phone storage for the app is full (event fincalix:storage-full)', open: async (page) => { await page.evaluate(() => window.dispatchEvent(new CustomEvent('fincalix:storage-full', { detail: { userData: true } }))); await pause(page, 500); } },
    { slug: 'storage-warning-banner', name: 'Storage almost full banner', route: '/', state: 'results',
        how: 'App storage passes 80% (event fincalix:storage-warning)', open: async (page) => { await page.evaluate(() => window.dispatchEvent(new CustomEvent('fincalix:storage-warning', { detail: { percent: 86 } }))); await pause(page, 500); } },

    { slug: 'home-search-results', scope: 'main', name: 'Home search: results', route: '/', state: 'results', how: 'Home → type "loan" in the search box',
        open: async (page) => { await fill(page, 'main input[type="text"], main input:not([type])', 'loan'); } },
    { slug: 'home-search-no-results', scope: 'main', name: 'Home search: no results', route: '/', state: 'results', how: 'Home → type a word that matches nothing',
        open: async (page) => { await fill(page, 'main input[type="text"], main input:not([type])', 'zzqqxv'); } },
    { slug: 'calculators-search-no-results', scope: 'main', name: 'Calculators search: no results', route: '/calculators', state: 'results', how: 'Calculate tab → search for a word that matches nothing',
        open: async (page) => { await fill(page, 'main input[type="text"], main input:not([type])', 'zzqqxv'); } },
    { slug: 'schemes-search-no-results', scope: 'main', name: 'Schemes search: no results', route: '/schemes', state: 'results', how: 'Schemes tab → search for a word that matches nothing',
        open: async (page) => { await fill(page, 'main input[type="text"], main input:not([type])', 'zzqqxv'); } },

    { slug: 'date-picker', name: 'Calendar date picker', route: '/calculator/home-loan', state: 'results', how: 'Home loan calculator → "Already paying this loan?" → Loan start date',
        open: async (page) => { await page.locator('[data-tracker-card] [data-date-input]').first().click(); await page.locator('[data-cal-day]').first().waitFor({ timeout: 3000 }); } },
    { slug: 'date-picker-year', name: 'Calendar year picker', route: '/calculator/home-loan', state: 'results', how: 'Calendar date picker → tap the month and year',
        open: async (page) => { await page.locator('[data-tracker-card] [data-date-input]').first().click(); await page.locator('[data-cal-year-open]').click(); await page.locator('[data-cal-year]').first().waitFor({ timeout: 3000 }); } },
    { slug: 'calculator-info-modal', name: 'Calculator info modal', route: '/calculator/home-loan', state: 'results', how: 'Any calculator → (i) button in the header',
        open: async (page) => { await page.locator('button:has(svg.lucide-info)').first().click(); await pause(page, 600); } },
    { slug: 'save-name-dialog', name: 'Save-name dialog', route: '/goal-planner', state: 'results', how: 'Goal Planner → Child Education → Save to My Loans',
        open: async (page, { w }) => { await page.locator('button.w-full.p-5').nth(1).click(); await pause(page, 600); await button(page, w('Save to My Loans')).click(); await page.locator('input[maxlength="60"]').waitFor({ timeout: 3000 }); } },
    { slug: 'pdf-action-sheet', name: 'PDF / Excel saved sheet (Open, Share)', route: '/calculator/sip', state: 'results', how: 'After a PDF or Excel file is saved on the phone (opened here through the app\'s own store action)',
        open: async (page) => { const ok = await callStoreAction(page, 'showActionSheet', ['file:///storage/emulated/0/Download/FinCalix_SIP_Report.pdf', 'FinCalix_SIP_Report.pdf']); if (!ok) throw new Error('showActionSheet store action not found'); await pause(page, 600); } },
    { slug: 'toast-backup-saved', name: 'Toast: backup saved', route: '/settings', state: 'results', how: 'Settings → Export App Data', expect: '#fncx-toast',
        open: async (page, { w }) => { await button(page, w('Export App Data')).click(); await page.locator('#fncx-toast').waitFor({ timeout: 5000 }); } },

    { slug: 'expense-add-sheet', name: 'Add expense sheet', route: '/expenses', state: 'results', how: 'Expenses → Daily tab → + button',
        open: async (page) => { await expenseTab(1)(page); await page.locator('main button:has(svg.lucide-plus)').last().click(); await pause(page, 700); } },
    { slug: 'expense-search', name: 'Transaction search', route: '/expenses', state: 'results', how: 'Expenses → search icon in the header',
        open: async (page, { w }) => { await button(page, w('Search Transactions')).click(); await pause(page, 700); } },
    { slug: 'expense-search-no-results', name: 'Transaction search: no results', route: '/expenses', state: 'results', how: 'Transaction search → a word that matches nothing',
        open: async (page, { w }) => { await button(page, w('Search Transactions')).click(); await pause(page, 600); const el = page.locator('input[type="text"], input[type="search"], input:not([type])').last(); await el.fill('zzqqxv'); await pause(page, 600); } },
    { slug: 'recurring-add-sheet', name: 'Add recurring transaction', route: '/expenses/recurring', state: 'results', how: 'Recurring Transactions → Add Recurring',
        open: async (page, { w }) => { await button(page, w('Add Recurring')).click(); await pause(page, 700); } },
    { slug: 'recurring-delete-confirm', scope: 'main', name: 'Delete recurring transaction (tap again to delete)', route: '/expenses/recurring', state: 'results', how: 'Recurring Transactions → Delete (the button asks for a second tap)',
        open: async (page, { w }) => { await button(page, w('Delete', { exact: true })).click(); await pause(page, 300); } },
    { slug: 'expense-delete-confirm', name: 'Delete expense entry (confirmation)', route: '/expenses', state: 'results', how: 'Expenses → Daily tab → bin on an entry',
        open: async (page) => { await expenseTab(1)(page); await page.locator('main button:has(svg[class*="lucide-trash"])').nth(1).click(); await pause(page, 600); } },
    { slug: 'expense-clear-day-confirm', name: 'Clear all entries of the day (confirmation)', route: '/expenses', state: 'results', how: 'Expenses → Daily tab → Clear All',
        open: async (page) => { await expenseTab(1)(page); await page.locator('main button:has(svg[class*="lucide-trash"])').first().click(); await pause(page, 600); } },
    { slug: 'account-add-sheet', name: 'Add bank account', route: '/expenses/accounts', state: 'results', how: 'Bank accounts → + button',
        open: async (page) => { await page.locator('main button:has(svg.lucide-plus)').last().click(); await pause(page, 700); } },

    { slug: 'loan-card-menu', name: 'My Loans: card menu', route: '/my-loans', state: 'results', how: 'My Loans → ⋮ on a loan card',
        open: async (page) => { await page.locator('[data-loan-id] button:has(svg)').last().click(); await pause(page, 600); } },
    { slug: 'loan-detail-delete-confirm', name: 'Saved loan: delete tracker (confirmation)', route: `/my-loans/${IDS.loanTracked}`, state: 'results', how: 'My Loans → a saved loan → Delete Tracker',
        open: async (page, { w }) => { await button(page, w('Delete Tracker')).last().click(); await pause(page, 700); } },
    { slug: 'credit-card-delete-confirm', name: 'Delete credit card (confirmation)', route: `/expenses/credit-cards/${IDS.card1}`, state: 'results', how: 'Card details → Delete Card',
        open: async (page, { w }) => { await button(page, w('Delete Card')).click(); await pause(page, 600); } },
    { slug: 'saved-card-open', scope: 'main', name: 'Saved calculation: opened card', route: '/profile/saved', state: 'results', how: 'Profile → Saved → tap a saved calculation',
        open: async (page) => { await page.locator('main button').nth(1).click(); await pause(page, 600); } },
    { slug: 'business-entry-delete-confirm', name: 'Business: delete entry (confirmation)', route: `/business-tracker/${IDS.business}`, state: 'results', how: 'Business details → bin on an entry',
        open: async (page) => { await page.locator('main button:has(svg[class*="lucide-trash"])').first().click(); await pause(page, 600); } },
    { slug: 'business-add-sheet', name: 'Add business', route: '/business-tracker', state: 'results', how: 'Business Tracker → Add',
        open: async (page, { w }) => { await button(page, w('Add', { exact: true })).click(); await pause(page, 700); } },
    { slug: 'business-delete-confirm', name: 'Delete business (confirmation)', route: '/business-tracker', state: 'results', how: 'Business Tracker → Delete',
        open: async (page, { w }) => { await button(page, w('Delete', { exact: true })).click(); await pause(page, 600); } },
    { slug: 'business-add-entry', name: 'Business: add income or expense', route: `/business-tracker/${IDS.business}`, state: 'results', how: 'Business details → + button',
        open: async (page) => { await page.locator('main button:has(svg.lucide-plus)').last().click(); await pause(page, 700); } },

    { slug: 'language-picker', name: 'Language picker', route: '/settings', state: 'results', how: 'Settings → Language',
        open: async (page, { w }) => { await page.locator('main button').filter({ hasText: w('Language') }).first().click(); await pause(page, 700); } },
    { slug: 'notification-settings', name: 'Notification settings (toggles)', route: '/settings', state: 'results', how: 'Settings → Notification Settings',
        open: async (page, { w }) => { await button(page, w('Notification Settings')).click(); await pause(page, 700); } },
    { slug: 'clear-data-confirm', name: 'Clear all data (confirmation)', route: '/settings', state: 'results', how: 'Settings → Clear All Data',
        open: async (page, { w }) => { await page.locator('main button').filter({ hasText: w('Clear All Data') }).first().click(); await pause(page, 700); } },
    { slug: 'world-clock-add-city', name: 'World clock: add a city', route: '/world-clock', state: 'results', how: 'World Clock → Add',
        open: async (page, { w }) => { await button(page, w('Add', { exact: true })).click(); await pause(page, 700); } },
    { slug: 'world-clock-compare', name: 'World clock: compare times', route: '/world-clock', state: 'results', how: 'World Clock → Compare',
        open: async (page, { w }) => { await button(page, w('Compare', { exact: true })).click(); await pause(page, 700); } },
    { slug: 'notifications-empty', name: 'Notifications: empty', route: '/notifications', state: 'empty', scope: 'main', how: 'Home → bell, with no notifications',
        open: async () => {} },
];

/** Things the browser run cannot show; they are listed in summary.md for the emulator pass. */
export const NOT_COVERED = [
    'Android system surfaces: status bar and navigation bar colours, the soft keyboard, the native share sheet, the file picker (Import App Data), the notification shade and the notification permission prompt.',
    '"Press back again to exit" toast (needs the Android back button) and Android back navigation between screens.',
    'Native <select> option lists: a headless browser does not draw the popup; on Android it is a system dialog. Only the closed control was measured.',
    'Text drawn inside PDF and Excel exports, and the shared result image (ShareableCard) as rendered to a picture.',
    'Real Android text zoom, display size and system fonts: 1.3× is emulated by multiplying every font size and fixed line height; Telugu is drawn with Noto Sans Telugu loaded from Google Fonts (Nirmala UI if offline).',
    'Chart text drawn on <canvas>: colours come from the chart.js instance (resolved options and dataset colours), not from pixels; data labels drawn on top of bars or slices are not compared.',
    'Text over a sibling layer (for example a label on top of a progress bar fill): the background is taken from ancestors only.',
    'Calculator modes other than the one a screen opens with (for example Step-Up SIP, part-payment what-if, old tax regime) and validation messages for wrong input.',
    'Overlays are audited in English only; Telugu and 1.3× layout checks cover full screens, not overlays.',
    'Hover, focus and pressed states; screens only reachable with real device data (EMI reminder taps, restore from a backup file).',
];
