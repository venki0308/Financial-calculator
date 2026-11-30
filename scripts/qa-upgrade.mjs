#!/usr/bin/env node
// QA audit: an in-place upgrade from build 24 (1.3.2, on Play) keeps every record and shows it correctly.
//   node scripts/qa-upgrade.mjs            (needs `npm run build:web` and Chrome; takes the browser lock)
//   node scripts/qa-upgrade.mjs --lang te  (one language only)
//   node scripts/qa-upgrade.mjs --verbose  (print the screen of every failed card)
//
// The fixtures (scripts/qa-upgrade/fixtures-b24-<lang>.json) are localStorage exactly as the REAL build-24 app
// wrote it (scripts/qa-upgrade/gen-fixtures.mjs: every calculator and mode used, saved, tracked), in English
// and Telugu. Each is loaded into the CURRENT build, the app starts (the start-up migration runs), and:
//   1. records: every saved calculation, history entry, My Loans profile, loan and money record is still there
//      (property profiles that also sit in Saved leave My Loans: owner decision G5-23), every entry has its tool;
//   2. Saved and History: each card has its calculator's name, a headline in the right unit (₹, % or a count)
//      equal to the figure build 24 stored for what that calculator answers TODAY (worked out here from the
//      build-24 record, not by the app's code), the mode it was made in, the headline's name where the
//      figure is not obvious, and no NaN / undefined / internal key name;
//   3. reopening: each card opens its calculator with the stored inputs in the fields;
//   4. My Loans: the list and every detail screen read without NaN or internal names, an old Insurance
//      Compare shows no estimated premium, and a loan opened from My Loans is the same loan, recognised as saved.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { withBrowserLock } from './ui-audit/lock.mjs';
import { ROOT, startServer, newProfile, open, settle } from './ui-audit/browser.mjs';
import { READ_SCREEN, parseFigure } from './ui-audit/screen-read.mjs';

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : ''; };
const VERBOSE = argv.includes('--verbose');
const LANGS = (opt('--lang') || 'en,te').split(',');
const DIR = path.join(ROOT, 'scripts', 'qa-upgrade');

let passed = 0, failed = 0;
const failures = [];
const check = (label, ok, detail = '') => {
    ok ? passed++ : failed++;
    if (!ok) failures.push(label);
    console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  [${String(detail).slice(0, 400)}]` : ''}`);
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const numText = (v) => (typeof v === 'number' ? num(v) : typeof v === 'string' && v.trim() && Number.isFinite(Number(v.replace(/,/g, ''))) ? Number(v.replace(/,/g, '')) : undefined);
const EMI_IDS = ['loan-emi', 'home-loan', 'car-loan', 'personal-loan', 'education-loan'];

// ── What each calculator answers today, read from the build-24 record ──────────────────────────────────
/** { value, unit } of the headline a card must show for this build-24 entry of tool `id`. */
function expectedHeadline(id, e) {
    const iv = e.inputValues || {}, rv = e.resultValues || {};
    switch (id) {
        case 'cagr': return { value: num(rv.cagr) ?? rv.primary, unit: 'pct' };                  // history kept the final amount as primary
        case 'break-even': return { value: num(rv.breakEvenUnits) ?? rv.primary, unit: 'number' }; // units to sell, not rupees
        case 'mortgage': return { value: num(rv.primary) ?? rv.originalEmi, unit: 'inr' };        // the monthly EMI
        case 'cc-payoff': return { value: num(rv.totalInterest) ?? rv.primary, unit: 'inr' };     // the plan's interest cost
        case 'overdraft': return { value: num(rv.totalPayable) ?? num(rv.totalPayableAmount) ?? rv.primary, unit: 'inr' };
        case 'gold-loan': return { value: num(rv.primary) ?? (iv.repaymentMode === 'bullet' ? rv.totalPayment : rv.monthly), unit: 'inr' };
        case 'gratuity': return { value: num(rv.primary) ?? rv.gratuity, unit: 'inr' };
        case 'salary-hike': return iv.mode === 'findHike' && num(rv.hikePctComputed) !== undefined ? { value: rv.hikePctComputed, unit: 'pct' } : { value: rv.primary, unit: 'inr' };
        case 'gst':
            if (iv.stdDirection === 'remove' && num(rv.base) !== undefined) return { value: rv.base, unit: 'inr' };
            if (rv.primary === 0 && (num(rv.refund) ?? 0) > 0) return { value: rv.refund, unit: 'inr' };
            return { value: rv.primary, unit: 'inr' };
        default: return { value: num(rv.primary) ?? num(rv.emi) ?? 0, unit: 'inr' };
    }
}

/** i18n key of the mode line a card must show, from what build 24 stored; undefined when the tool has one mode. */
function expectedMode(id, e) {
    const iv = e.inputValues || {};
    if (EMI_IDS.includes(id)) return iv.method === 'flat' ? 'emi.flatRate' : iv.method === 'reducing' ? 'emi.reducingBalance' : undefined;
    switch (id) {
        case 'fd': return { 4: 'fd.quarterly', 12: 'fd.monthly', 1: 'fd.yearly' }[iv.compounding];
        case 'ppf': return { monthly: 'ppf.monthly', quarterly: 'ppf.quarterly', 'half-yearly': 'ppf.halfYearly', yearly: 'ppf.yearly' }[iv.frequency];
        case 'capital-gains': return { equity: 'cgt.assetEquity', debtMF: 'cgt.assetDebt', property: 'cgt.assetProperty', gold: 'cgt.assetGold', listed: 'cgt.assetListed' }[iv.asset];
        case 'lrs-tcs': return { eduLoan: 'lrs.pEduLoan', eduMedical: 'lrs.pEduMedical', tour: 'lrs.pTour', other: 'lrs.pOther' }[iv.purpose];
        case 'stp': return { fixed: 'stp.fixed', capital: 'stp.capitalAppreciation' }[iv.stpType];
        case 'sip': return iv.target !== undefined ? 'sip.goalSip' : iv.initial !== undefined ? 'sip.stepUpSip' : 'sip.basicSip';
        case 'two-wheeler-loan': return { petrol: 'tw.vt_petrol', electric: 'tw.vt_electric' }[iv.vehicleType];
        case 'overdraft': return typeof iv.odType === 'string' ? (iv.odType === 'flexi' ? 'od.typeFlexi' : 'od.typeStandard') : undefined;
        case 'simple-interest': return { flat: 'si.flatInterest', simple: 'si.simpleInterest', compound: 'si.compoundInterest' }[iv.mode];
        case 'gold-loan': return { byWeight: 'goldLoan.byWeight', byAmount: 'goldLoan.byAmount' }[iv.mode];
        case 'salary-hike': return { findSalary: 'sh.findNewSalary', findHike: 'sh.findHikePct', ctcBreakdown: 'sh.ctcBreakdown', compare: 'sh.compareOffers' }[iv.mode];
        case 'property': return iv.builtUp !== undefined ? 'property.flat' : iv.groundFloor !== undefined ? 'property.villa' : iv.landArea !== undefined ? 'property.land' : undefined;
        case 'gst': {
            const m = String(e.id).match(/^GST-([a-z]+)-/)?.[1] ?? 'standard';
            return `gst.mode_${m === 'standard' && iv.stdDirection === 'remove' ? 'reverse' : m}`;
        }
        default: return undefined;
    }
}

/** i18n key of the line that names the headline, where the figure alone does not say what it is. */
function expectedPrimaryLabel(id, e) {
    const rv = e.resultValues || {};
    switch (id) {
        case 'break-even': return 'breakeven.unitsToBreakEven';
        case 'mortgage': return 'mortgage.baseMonthlyEMI';
        case 'cc-payoff': return 'ccPayoff.interestCost';
        case 'overdraft': return 'od.snapshotHeadline';
        case 'scss': return rv.maturity !== undefined ? 'scss.quarterlyIncome' : 'scss.maturityAmount';
        case 'swp': return rv.invested !== undefined ? 'swp.finalBalance' : 'swp.totalWithdrawn';
        case 'gold-loan': return e.inputValues?.repaymentMode === 'bullet' ? 'goldLoan.dueAtEnd' : e.inputValues?.repaymentMode === 'interestOnly' ? 'goldLoan.monthlyInterest' : 'goldLoan.monthlyEmi';
        case 'sip': return e.inputValues?.target !== undefined ? 'sip.monthlySipRequired' : 'sip.expectedFutureValue';
        default: return undefined;
    }
}

/** Stored inputs that must be back in a field when the entry is reopened (value as stored, or as typed text). */
const REOPEN = {
    'loan-emi': ['principal', 'rate'], 'home-loan': ['principal', 'rate'], 'car-loan': ['principal', 'rate'], 'personal-loan': ['principal', 'rate'], 'education-loan': ['principal', 'rate'],
    sip: ['monthly', 'initial', 'target', 'rate', 'years'], fd: ['principal', 'rate'], rd: ['monthly', 'rate'], 'compound-interest': ['principal', 'rate', 'years'],
    lumpsum: ['principal', 'rate', 'years'], swp: ['principal', 'withdrawal'], cagr: ['initial', 'final', 'years'],
    ppf: ['rate', 'years'], nps: ['monthly', 'age', 'retireAge'], epf: ['basic', 'age', 'retireAge'], gratuity: ['salary'],
    ssy: ['rate', 'childAge'], nsc: ['investment'], kvp: ['investment'], pomis: ['investment'], scss: ['investment'], potd: ['investment'],
    'break-even': ['fixed', 'price', 'variable'], overdraft: ['utilizedNum', 'utilizedAmount', 'rateNum', 'interestRate', 'daysNum', 'daysUtilized'],
    gst: ['stdAmount', 'costPrice', 'sellingPrice', 'purchaseGst', 'salesGst'], 'salary-hike': ['currentSalary', 'ctcAmount', 'offerA_salary', 'offerB_salary'],
    hra: ['basic', 'rent'], 'lrs-tcs': ['amount'], 'capital-gains': ['cost', 'sale'], 'goal-planner': ['currentCost', 'targetYears'],
    'cc-interest': ['balance', 'rate', 'days'], 'two-wheeler-loan': ['exShowroom', 'rate'],   // tenure is a row of buttons there, not a field 'simple-interest': ['principal'],
    mortgage: ['loanAmount', 'propertyValue'], property: ['landArea', 'landPrice', 'builtUp', 'ppsf', 'groundFloor', 'firstFloor'],
    // Modes with their own fields: only the fields of the stored mode are on the screen.
    stp: (iv) => (iv.stpType === 'capital' ? ['initialAmount'] : ['initialAmount', 'transferAmount']),
    'gold-loan': (iv) => (iv.mode === 'byAmount' ? ['loanAmountNeeded', 'interestRate'] : ['goldWeight', 'interestRate']),
};
// Build-24 entries that did not store every input (owner, 30 Nov 2026: reopen with what was stored and say so,
// never guess): the two-wheeler state subsidy (EV) and History's down payment, Income Tax and Form 16 without
// salary, CC payoff / compare without the cards, EPF without the VPF, an SSY Monthly save (it stored the yearly field).
const OLD_INCOMPLETE = {
    'two-wheeler-loan': (iv) => iv.vehicleType === 'electric' || iv.downPayment === undefined,
    'income-tax': () => true,
    'form16-tax': () => true,
    'cc-payoff': () => true,
    'cc-compare': () => true,
    epf: () => true,
    ssy: (iv, rv) => typeof rv.invested === 'number' && typeof iv.annual === 'number' && Math.abs(rv.invested - iv.annual * 15) > 1,
};
// HRA stores monthly amounts and opens in the yearly view (as build 24 did): a field may show the amount × 12.
const SCALE = { hra: [1, 12] };

const RAW_KEY = /^(?:[a-z]+(?:[A-Z][a-z0-9]*)+|[a-z][a-zA-Z]+\.[a-z][a-zA-Z_.]+|[a-z]+_[a-z_]+)$/;   // camelCase, an i18n key, snake_case
const BAD_TEXT = /(^|[^A-Za-z])(NaN|Infinity|undefined|null)([^A-Za-z]|$)/;
const MONEY_KEYS = ['fincalix_my_loans', 'fincalix_entries', 'fincalix_budgets', 'fincalix_accounts', 'fincalix_recurring', 'fincalix_credit_cards', 'fincalix_property_data'];

function headlineMatches(text, want) {
    const t = String(text || '').trim();
    const unitOk = want.unit === 'pct' ? /%\s*$/.test(t) : want.unit === 'inr' ? t.includes('₹') : !t.includes('₹') && !t.includes('%');
    const f = parseFigure(t);
    if (!unitOk || !f || typeof want.value !== 'number') return false;
    return Math.abs(f.value - want.value) <= Math.max(0.51, f.step / 2 + 1e-6);
}
/** The figure written after a label on the screen (same line, else one of the next 3 lines), or null. */
function figureAfter(lines, label) {
    const i = lines.findIndex((l) => l.trim() === label || l.trim().startsWith(label));
    if (i < 0) return null;
    for (let k = 0; k <= 3 && i + k < lines.length; k++) {
        const f = parseFigure(k === 0 ? lines[i].trim().slice(label.length) : lines[i + k]);
        if (f) return f.value;
    }
    return null;
}
const fieldNumbers = (lines) => lines.filter((l) => l.startsWith('[field]')).map((l) => parseFigure(l.replace(/^\[field\][^=]*=\s*/, ''))).filter(Boolean).map((f) => f.value);
const loc = (lang) => JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'locales', `${lang}.json`), 'utf8'));
const tr = (j, k) => k.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), j);

async function runFixture(browser, server, file) {
    const fx = JSON.parse(fs.readFileSync(file, 'utf8'));
    const lang = fx.lang || 'en';
    const L = loc(lang);
    const before = fx.localStorage;
    const b24 = JSON.parse(before['calculator-storage']).state;
    const b24Profiles = JSON.parse(before['live-status-storage'] || '{"state":{"savedProfiles":[]}}').state.savedProfiles || [];
    console.log(`\n${path.basename(file)} (${lang}): ${b24.savedCalculations.length} saved, ${b24.history.length} history, ${b24Profiles.length} My Loans profiles (build 24, ${fx.generated})`);

    const prof = await newProfile(browser, { theme: 'light', lang });
    const page = prof.page;
    // The phone after the upgrade: build 24's storage, nothing else (plus the audit's switches: no analytics, disclaimer seen).
    await page.goto(`${server.base}/robots.txt`);
    await page.evaluate(({ data, lang }) => {
        const keep = { fincalix_dev_access: 'true', fincalix_analytics_consent: 'denied', fincalix_analytics_test_traffic: '1', fincalix_notif_perm_requested: '1', fincalix_disclaimer_accepted_v5: 'true', language: lang };
        localStorage.clear();
        for (const [k, v] of Object.entries({ ...data, ...keep })) localStorage.setItem(k, v);
        sessionStorage.setItem('__audit_keep', '1');
    }, { data: before, lang });
    await open(page, server.base, '/', { lang });
    await page.waitForTimeout(2500);   // the start-up migration runs after the integrity check
    const after = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
    const now = JSON.parse(after['calculator-storage']).state;
    const nowProfiles = JSON.parse(after['live-status-storage'] || '{"state":{"savedProfiles":[]}}').state.savedProfiles || [];

    // 1. Records
    const savedIds = new Set(b24.savedCalculations.map((c) => c.id));
    const twins = b24Profiles.filter((p) => p.calculatorType === 'Property' && savedIds.has(p.id)).map((p) => p.id);
    check(`${lang}: every saved calculation is still there (${b24.savedCalculations.length})`, b24.savedCalculations.every((c) => now.savedCalculations.some((n) => n.id === c.id)) && now.savedCalculations.length === b24.savedCalculations.length);
    check(`${lang}: every history entry is still there (${b24.history.length})`, b24.history.every((c) => now.history.some((n) => n.id === c.id)) && now.history.length === b24.history.length);
    check(`${lang}: every My Loans profile is still there (${b24Profiles.length}, less ${twins.length} property copies of a saved calculation)`, b24Profiles.every((p) => twins.includes(p.id) || nowProfiles.some((n) => n.id === p.id)) && nowProfiles.length === b24Profiles.length - twins.length);
    for (const k of MONEY_KEYS) if (before[k] !== undefined) check(`${lang}: ${k} unchanged`, after[k] === before[k]);
    {
        // Recently used: every tile kept; a tool whose address changed keeps its tile under the new address.
        const was = JSON.parse(before.fincalix_recently_used || '[]'), is = JSON.parse(after.fincalix_recently_used || '[]');
        const renamed = { '/insurance-compare': '/health-cover-check' };
        const want = [...new Set(was.map((p) => renamed[p] || p))];
        check(`${lang}: recently used kept (${want.length} tiles)`, want.every((p) => is.includes(p)), `was ${was.join(' ')} | is ${is.join(' ')}`);
    }
    const noTool = [...now.savedCalculations, ...now.history].filter((c) => !c.calculatorId).map((c) => c.calculatorType);
    check(`${lang}: every entry is tied to its calculator (calculatorId)`, noTool.length === 0, noTool.join(' | '));
    const byId = new Map([...b24.savedCalculations, ...b24.history].map((c) => [c.id, c]));
    const toolOf = new Map([...now.savedCalculations, ...now.history].map((c) => [c.id, c.calculatorId]));

    // 2. Saved and History cards
    const reopen = [];
    for (const [screen, route, list] of [['Saved', '/profile/saved', b24.savedCalculations], ['History', '/profile/history', b24.history]]) {
        await open(page, server.base, route, { lang });
        if (screen === 'Saved') {
            // Open every card (its inputs, results and the button that opens the calculator).
            await page.evaluate(async () => { for (const b of document.querySelectorAll('[data-saved-id] > button')) { b.click(); await new Promise((r) => setTimeout(r, 60)); } });
            await settle(page, { min: 400, max: 2500 });
        }
        const cards = await page.evaluate(() => [...document.querySelectorAll('[data-saved-id]')].map((el) => ({
            id: el.getAttribute('data-saved-id'),
            title: el.querySelector('[data-saved-title]')?.innerText.trim() || '',
            headline: el.querySelector('[data-saved-headline]')?.innerText.trim() || '',
            mode: el.querySelector('[data-saved-mode]')?.innerText.trim() || '',
            primaryLabel: el.querySelector('[data-saved-primary-label]')?.innerText.trim() || '',
            open: el.querySelector('[data-open-calculator]')?.getAttribute('data-open-calculator') || '',
            lines: el.innerText.split('\n').map((s) => s.trim()).filter(Boolean),
        })));
        check(`${lang} ${screen}: one card per entry (${list.length})`, cards.length === list.length, `${cards.length} cards`);
        for (const card of cards) {
            const e = byId.get(card.id); const id = toolOf.get(card.id);
            if (!e || !id) { check(`${lang} ${screen}: card ${card.id} belongs to a stored entry`, false); continue; }
            const where = `${lang} ${screen} ${id} (${e.calculatorType}${e.inputValues?.mode ? ` ${e.inputValues.mode}` : ''})`;
            const problems = [];
            const want = expectedHeadline(id, e);
            if (!headlineMatches(card.headline, want)) problems.push(`headline "${card.headline}", want ${want.value} ${want.unit}`);
            if (!card.title || RAW_KEY.test(card.title)) problems.push(`title "${card.title}"`);
            const mk = expectedMode(id, e);
            if (mk && card.mode !== tr(L, mk)) problems.push(`mode "${card.mode}", want "${tr(L, mk)}"`);
            const pk = expectedPrimaryLabel(id, e);
            if (pk && card.primaryLabel !== tr(L, pk)) problems.push(`headline name "${card.primaryLabel}", want "${tr(L, pk)}"`);
            // Every headline says what it is (build 24 stored no names; a bare ₹ figure is ambiguous).
            if (!pk && !card.primaryLabel) problems.push('headline has no name');
            const bad = card.lines.filter((l) => BAD_TEXT.test(l) || RAW_KEY.test(l));
            if (bad.length) problems.push(`shows ${bad.slice(0, 3).join(' | ')}`);
            if (!card.open) problems.push('no way to open its calculator');
            check(`${where}: ${card.headline}${card.mode ? ` · ${card.mode}` : ''}`, problems.length === 0, problems.join('; '));
            if (problems.length && VERBOSE) console.log(card.lines.map((l) => '      ' + l).join('\n'));
            if (card.open) reopen.push({ where, route: `${card.open}?saved=${encodeURIComponent(card.id)}`, id, e });
        }
    }

    // 3. Reopening each card
    const pairs = [['utilizedNum', 'utilizedAmount'], ['rateNum', 'interestRate'], ['daysNum', 'daysUtilized']];
    for (const r of reopen) {
        try { await open(page, server.base, r.route, { lang }); }
        catch (err) { check(`${r.where}: reopens with its inputs`, false, `the screen did not open: ${String(err.message || err).split('\n')[0]}`); continue; }
        await settle(page, { min: 500, max: 2500 });
        const { lines } = await page.evaluate(READ_SCREEN);
        const shown = fieldNumbers(lines);
        const spec = REOPEN[r.id];
        const keys = (typeof spec === 'function' ? spec(r.e.inputValues || {}) : spec || []).filter((k) => numText(r.e.inputValues?.[k]) !== undefined && numText(r.e.inputValues[k]) !== 0);
        const missing = keys.filter((k) => { const v = numText(r.e.inputValues[k]); return !(SCALE[r.id] || [1]).some((m) => shown.some((s) => Math.abs(s - v * m) < 0.5 || (v < 100 && Math.abs(s - v * m) < 0.005))); });
        // Overdraft: build 24 kept one input under two names (Save vs History); either name being back is enough.
        const miss = missing.filter((k) => !pairs.some((p) => p.includes(k) && p.some((o) => o !== k && keys.includes(o) && !missing.includes(o))));
        const bad = lines.filter((l) => BAD_TEXT.test(l));
        // An entry build 24 wrote without every input (worked out here from its shape) reopens with what was stored
        // and shows the owner's line; every other entry reopens without it. Nothing missing is guessed.
        const missingInputs = OLD_INCOMPLETE[r.id]?.(r.e.inputValues || {}, r.e.resultValues || {}) === true;
        const noteText = await page.evaluate(() => document.querySelector('[data-old-entry-note]')?.innerText.trim() || '');
        if (missingInputs !== !!noteText || (noteText && noteText !== tr(L, 'saved.olderVersionNote'))) {
            check(`${r.where}: ${missingInputs ? 'says some inputs were not stored' : 'no "older version" line'}`, false, noteText ? `line: "${noteText}"` : 'no line');
        } else if (missingInputs) check(`${r.where}: says "${noteText}"`, true);
        let loanOk = true;
        if (r.id === 'two-wheeler-loan' && !missingInputs && num(r.e.inputValues?.loanAmount) !== undefined) {
            // The loan the screen works out from the reopened price, subsidy and down payment is the stored one.
            const figs = lines.map((l) => parseFigure(l.replace(/^\[field\][^=]*=\s*/, ''))).filter(Boolean).map((f) => f.value);
            loanOk = figs.some((v) => Math.abs(v - r.e.inputValues.loanAmount) <= 1);
        }
        check(`${r.where}: reopens with its inputs`, miss.length === 0 && !bad.length && loanOk && lines.length > 5,
            [miss.length ? `not in a field: ${miss.map((k) => `${k}=${r.e.inputValues[k]}`).join(', ')}` : '', bad.length ? `shows ${bad.slice(0, 2).join(' | ')}` : '', loanOk ? '' : `loan amount ${r.e.inputValues.loanAmount} not on screen`].filter(Boolean).join('; '));
    }

    {
        // Reopening is not a calculation: after opening every card, History holds exactly the same entries
        // (each reopen used to add one and push the oldest of the 50 out).
        await page.waitForTimeout(1500);
        const h = JSON.parse(await page.evaluate(() => localStorage.getItem('calculator-storage'))).state.history.map((x) => x.id);
        const was = now.history.map((x) => x.id);
        check(`${lang}: reopening ${reopen.length} items added no history entry and lost none (${was.length})`, h.length === was.length && was.every((id) => h.includes(id)),
            `added ${h.filter((id) => !was.includes(id)).length}, lost ${was.filter((id) => !h.includes(id)).length}`);
    }

    // 4. My Loans
    await open(page, server.base, '/my-loans', { lang });
    const list = (await page.evaluate(READ_SCREEN)).lines.map((l) => l.trim());
    const listBad = list.filter((l) => BAD_TEXT.test(l));
    check(`${lang} My Loans: the list reads without NaN / undefined`, listBad.length === 0, listBad.slice(0, 3).join(' | '));
    const missingNames = nowProfiles.filter((p) => p.name && !list.some((l) => l.includes(p.name))).map((p) => p.name);
    check(`${lang} My Loans: every profile is listed by its name (${nowProfiles.length})`, missingNames.length === 0, missingNames.join(' | '));
    for (const p of nowProfiles) {
        await open(page, server.base, `/my-loans/${encodeURIComponent(p.id)}`, { lang });
        const lines = (await page.evaluate(READ_SCREEN)).lines.map((l) => l.trim());
        const bad = lines.filter((l) => BAD_TEXT.test(l));
        const raw = lines.filter((l) => RAW_KEY.test(l));
        const extra = p.calculatorType === 'Insurance Compare' && lines.some((l) => /Premium \((min|max)\)/i.test(l)) ? 'shows an estimated premium' : '';
        check(`${lang} My Loans detail ${p.calculatorType} "${p.name}"`, bad.length === 0 && raw.length === 0 && !extra && lines.length > 5, [bad.slice(0, 2).join(' | '), raw.slice(0, 2).join(' | '), extra].filter(Boolean).join('; '));
        // What the loan's own screen says is still owed (compared with the calculator's tracker card below).
        const stillOwe = figureAfter(lines, tr(L, 'myLoans.stillOwe'));
        // A loan opened from My Loans on its calculator is the saved loan (same amount, recognised as saved).
        const route = p.profileData?.calcRoute;
        if (route && num(p.profileData?.loanAmount) !== undefined) {
            await open(page, server.base, `${route}?loan=${encodeURIComponent(p.id)}`, { lang });
            await settle(page, { min: 600, max: 2500 });
            const l2 = (await page.evaluate(READ_SCREEN)).lines.map((l) => l.trim());
            const figs = l2.map((l) => parseFigure(l.replace(/^\[(field|button)\][^=]*=?\s*/, ''))).filter(Boolean).map((f) => f.value);
            const sameLoan = figs.some((v) => Math.abs(v - p.profileData.loanAmount) <= 1);
            const openSaved = tr(L, 'tracker.openSaved');
            const recognised = l2.some((l) => l.includes(openSaved));
            check(`${lang} My Loans → ${route} "${p.name}": the same loan (₹${p.profileData.loanAmount}), recognised as saved`, sameLoan && recognised, `${sameLoan ? '' : 'loan amount not on screen'} ${recognised ? '' : `no "${openSaved}"`}`.trim());
            // Owner: a saved loan keeps its saved EMI everywhere. The calculator's tracker card shows the same
            // outstanding balance as the loan's own screen in My Loans (both with the stored EMI ₹emiAmount).
            if (!p.profileData.isGoldLoan) {
                const card = figureAfter(l2, tr(L, 'tracker.outstanding'));
                check(`${lang} My Loans → ${route} "${p.name}": tracker card outstanding = My Loans' (stored EMI ₹${p.profileData.emiAmount})`, stillOwe !== null && card !== null && Math.abs(card - stillOwe) <= 1, `card ${card}, My Loans ${stillOwe}`);
            }
        }
    }
    await prof.context.close();
}

console.log('\nUpgrade from build 24: stored data read by this build');
await withBrowserLock(async () => {
    const server = await startServer(4337);   // its own port: never clashes with another audit's server
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    // Every fixture: the generated ones (fixtures-b24-en.json, -te.json) and the emulator's own dump (fixtures-b24-emulator-te.json).
    const files = fs.readdirSync(DIR).filter((f) => /^fixtures-b24-.*\.json$/.test(f)).sort().map((f) => path.join(DIR, f))
        .filter((f) => LANGS.includes(JSON.parse(fs.readFileSync(f, 'utf8')).lang || 'en'));
    check('build-24 fixtures present (generated en + te, emulator)', files.length >= (LANGS.length > 1 ? 3 : 1), files.map((f) => path.basename(f)).join(', '));
    try { for (const f of files) await runFixture(browser, server, f); }
    finally { await browser.close(); await server.stop(); }
}, 'qa-upgrade');
console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
if (failed) console.log(failures.slice(0, 40).map((f) => `  - ${f}`).join('\n'));
process.exit(failed ? 1 : 0);
