/**
 * Start-up migration (29 Nov 2026): every saved and history entry gets its fixed tool id
 * (`calculatorId`), so it opens its calculator with its inputs, whatever language it was saved in.
 *
 * Older builds stored only `calculatorType`: an English name ('SIP Calculator'), a short code ('swp',
 * 'ci'), or the name in the user's language (t('nps.calculatorType'), t('goldLoan.title'), ...). Each is
 * mapped here; an entry that cannot be mapped is kept as it is (shown as a plain saved result, never
 * deleted). Runs after the integrity check in App.tsx on every start; entries that already have an id
 * are left alone, so running it again changes nothing.
 */
import { useCalculatorStore, type Calculation } from '../store/useCalculatorStore';
import { useLiveStatusStore } from '../store/useLiveStatusStore';
import { calcById, calcForSavedType } from '../data/calculatorList';
import { SAVED_TYPE_NAMES } from '../data/savedTypeNames.generated';

const PATTERNS = SAVED_TYPE_NAMES.map(([p, id]) => [new RegExp(p, 'u'), id] as const);
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The fixed tool id of an old stored calculator name in any of the six languages, or undefined. */
export function calculatorIdForType(calculatorType: string | undefined | null): string | undefined {
    if (!calculatorType) return undefined;
    const tool = calcForSavedType(calculatorType);
    if (tool) return tool.id;
    const n = norm(calculatorType);
    for (const [re, id] of PATTERNS) if (re.test(n)) return id;
    // "<name> (<mode>)" as the GST screen wrote it: the name alone
    const bare = n.replace(/\s*\([^)]*\)\s*$/, '');
    if (bare !== n) for (const [re, id] of PATTERNS) if (re.test(bare)) return id;
    return undefined;
}

/** The list with every mappable entry given its id; `changed` counts the entries that got one. */
/**
 * The headline of an old CAGR entry as a percentage. Build 24 wrote two shapes: a saved CAGR kept the CAGR %
 * as `primary`; a history entry kept the FINAL AMOUNT (₹) as `primary` and the CAGR in `resultValues.cagr`.
 * Both are shown as a percentage, so a history entry takes its stored CAGR as the headline (before this, a
 * ₹2,00,000 final value showed as "200000.00%"). Also repairs entries an earlier start-up already marked 'pct'.
 */
function cagrHeadline(c: Calculation): Calculation {
    const rv = (c.resultValues && typeof c.resultValues === 'object') ? c.resultValues as Record<string, unknown> : null;
    const cagr = rv && typeof rv.cagr === 'number' && Number.isFinite(rv.cagr) ? rv.cagr : null;
    // An old entry also gets the headline's name (new entries carry it: cagr.effectiveCAGR).
    const named = c.labels ? {} : { labels: { primary: 'cagr.effectiveCAGR' } };
    if (cagr !== null && rv!.primary !== cagr) return { ...c, ...named, resultValues: { ...rv, primary: cagr, finalValue: rv!.primary }, primaryFormat: 'pct' };
    return c.primaryFormat && c.labels ? c : { ...c, ...named, primaryFormat: 'pct' };
}

// ── Entries written by build 24 (1.3.2) and older ─────────────────────────────────────────────────────
// Those builds stored no labels, units or headline format, and some stored the headline (`primary`), the
// mode or an input under another name than this build reads. upgradeOldEntry gives each such entry the
// shape this build writes, so the Saved and History cards show the same headline, unit and mode as a new
// entry of that calculator, and the calculator reopens with the same figures. Every stored figure is
// kept (a replaced headline moves to its own name); nothing is deleted. The upgraded entry carries
// `labels`, so it is upgraded once. Checked against entries written by the real build-24 app:
// scripts/qa-upgrade.mjs (fixtures in scripts/qa-upgrade/).
type Values = Record<string, any>;
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
/** A number build 24 kept as typed text ("5,00,000", "10.5"). */
const numText = (v: unknown): number | undefined => {
    if (typeof v === 'number') return num(v);
    if (typeof v !== 'string' || !v.trim()) return undefined;
    const n = Number(v.replace(/,/g, ''));
    return Number.isFinite(n) ? n : undefined;
};
const isOld = (c: Calculation) => !c.labels && !c.primaryFormat && !c.units;
const EMI_IDS = new Set(['loan-emi', 'home-loan', 'car-loan', 'personal-loan', 'education-loan']);
const GST_MODES = ['standard', 'reverse', 'profit', 'itc', 'invoice'];
// The labels and units the calculators write today (the same i18n keys as on their screens).
const SIP_LABELS: Record<string, Record<string, string>> = {
    basic: { primary: 'sip.expectedFutureValue', monthly: 'sip.monthlyInvestment', rate: 'sip.expectedReturn', years: 'sip.timePeriod', invested: 'sip.invested', returns: 'sip.returns' },
    stepup: { primary: 'sip.expectedFutureValue', initial: 'sip.initialMonthlySip', stepUp: 'sip.annualStepUp', rate: 'sip.expectedReturn', years: 'sip.timePeriod', invested: 'sip.invested', returns: 'sip.returns' },
    goal: { primary: 'sip.monthlySipRequired', target: 'sip.targetAmount', years: 'sip.inHowManyYears', rate: 'sip.expectedReturn', invested: 'sip.totalInvestment', returns: 'sip.returns' },
};
const GST_PRIMARY: Record<string, string> = { standard: 'gst.finalAmount', reverse: 'gst.priceBeforeGst', profit: 'gst.totalAmountInclGST', itc: 'gst.netGSTPayable', invoice: 'gst.grandTotal' };
const BREAK_EVEN_LABELS = { primary: 'breakeven.unitsToBreakEven', fixed: 'breakeven.fixedCosts', price: 'breakeven.sellingPricePerUnit', variable: 'breakeven.variableCostPerUnit', breakEvenSales: 'breakeven.breakEvenRevenue', marginPct: 'breakeven.contributionMargin' };
const OD_LABELS = { primary: 'od.snapshotHeadline', limit: 'od.sanctionedLimit', utilized: 'od.utilizedAmount', rate: 'od.annualInterestRate', days: 'od.days', totalInterest: 'od.totalInterest', effectiveCost: 'od.effectiveCost' };
const OD_UNITS = { limit: 'inr', utilized: 'inr', rate: 'pct', days: 'number', totalInterest: 'inr', effectiveCost: 'pct' } as const;
const GOLD_LABELS = { goldWeight: 'goldLoan.weight', loanAmountNeeded: 'goldLoan.loanNeeded', purity: 'goldLoan.purity', goldRate24K: 'goldLoan.goldRate24K', interestRate: 'goldLoan.rate', tenureMonths: 'saved.label.months', loanAmount: 'goldLoan.loanAmount', totalInterest: 'goldLoan.totalInterest', totalPayment: 'goldLoan.totalPayment' };
const GOLD_UNITS = { goldWeight: 'number', interestRate: 'pct', tenureMonths: 'number', goldRate24K: 'inr', loanAmountNeeded: 'inr', loanAmount: 'inr', totalInterest: 'inr', totalPayment: 'inr' } as const;
const GRATUITY_LABELS = { salary: 'gratuity.lastDrawnSalary', years: 'gratuity.yearsOfService', gratuity: 'gratuity.estimatedGratuity' };
/** The name of the headline per tool (the key each screen shows above that figure). */
const PRIMARY_LABEL: Record<string, string> = {
    'loan-emi': 'emi.monthlyEmi', 'home-loan': 'emi.monthlyEmi', 'car-loan': 'emi.monthlyEmi', 'personal-loan': 'emi.monthlyEmi', 'education-loan': 'emi.monthlyEmi',
    fd: 'fd.maturityAmount', rd: 'rd.maturityAmount', 'compound-interest': 'ci.maturityValue', lumpsum: 'lumpsum.maturityValue', stp: 'stp.totalPortfolio',
    ppf: 'ppf.maturityValue', nps: 'nps.totalCorpusAtRetirement', epf: 'epf.projectedCorpus', ssy: 'ssy.maturityAmount', nsc: 'nsc.maturityAmount5Years',
    kvp: 'kvp.maturityAmountDoubled', pomis: 'pomis.grossMonthlyIncome', potd: 'potd.totalReceived', 'goal-planner': 'goalPlanner.monthlySIP',
    'cc-interest': 'ccInterest.totalCharge', 'two-wheeler-loan': 'tw.monthlyEmi', 'simple-interest': 'si.totalPayable', hra: 'hra.estAnnualExemption',
    'lrs-tcs': 'lrs.tcs', 'capital-gains': 'cgt.taxPayable', 'income-tax': 'tax.totalTax', 'form16-tax': 'tax.totalTax', prag: 'prag.totalPortfolio',
    gratuity: 'gratuity.estimatedGratuity',
};
const PROPERTY_PRIMARY: Record<string, string> = { land: 'property.estimatedLandValue', flat: 'property.totalPropertyCost', villa: 'property.totalConstructionCost' };
const SALARY_PRIMARY: Record<string, string> = { findSalary: 'sh.salaryAfterHike', findHike: 'sh.salaryAfterHike', ctcBreakdown: 'sh.newTotalCTC', compare: 'sh.offerATotalCTC' };

/** A build-24 entry in the shape this build writes (see the note above); any other entry is returned as it is. */
export function upgradeOldEntry(c: Calculation): Calculation {
    if (!c || typeof c !== 'object' || !c.calculatorId || !isOld(c) || !c.resultValues || typeof c.resultValues !== 'object') return c;
    const id = c.calculatorId;
    const iv: Values = { ...(c.inputValues || {}) };
    const rv: Values = { ...(c.resultValues as Values) };
    let labels: Record<string, string> = {};
    let units: Calculation['units'];
    let primaryFormat: Calculation['primaryFormat'];
    // The mode is read from inputValues.mode (Saved/History mode line, reopening); build 24 kept it under another name.
    const setMode = (m: unknown) => { if (iv.mode === undefined && typeof m === 'string' && m) iv.mode = m; };
    if (EMI_IDS.has(id)) setMode(iv.method === 'flat' || iv.method === 'reducing' ? iv.method : undefined);
    else switch (id) {
        case 'fd': setMode(({ 4: 'quarterly', 12: 'monthly', 1: 'yearly' } as Record<number, string>)[iv.compounding]); break;
        case 'ppf': setMode(['monthly', 'quarterly', 'half-yearly', 'yearly'].includes(iv.frequency) ? iv.frequency : undefined); break;
        case 'capital-gains': setMode(iv.asset); break;
        case 'goal-planner': setMode(iv.goalType); break;
        case 'lrs-tcs': setMode(iv.purpose); break;
        case 'stp': setMode(iv.stpType); break;
        case 'sip': {
            // Build 24 stored no mode: the keys tell (as the SIP screen reopens it).
            const m = iv.target !== undefined ? 'goal' : iv.initial !== undefined || iv.stepUp !== undefined ? 'stepup' : 'basic';
            setMode(m);
            labels = SIP_LABELS[iv.mode] ?? SIP_LABELS[m];
            break;
        }
        case 'property':
            // Build 24 named the mode in the calculatorType, in the user's language: the keys tell.
            setMode(iv.builtUp !== undefined ? 'flat' : iv.groundFloor !== undefined ? 'villa' : iv.landArea !== undefined ? 'land' : undefined);
            break;
        case 'two-wheeler-loan':
            setMode(iv.vehicleType === 'electric' || iv.vehicleType === 'petrol' ? iv.vehicleType : undefined);
            // Build 24 stored the down payment in rupees; the screen reopens with its percentage of the price after subsidy (loan + down payment).
            if (iv.downPaymentPct === undefined && num(iv.downPayment) !== undefined && num(iv.loanAmount) !== undefined && iv.downPayment + iv.loanAmount > 0) {
                iv.downPaymentPct = Math.round((iv.downPayment / (iv.downPayment + iv.loanAmount)) * 100);
            }
            // Build 24 took the PM E-DRIVE amount off the price it was given (it had no "already in the price" switch).
            if (iv.vehicleType === 'electric' && iv.subsidyInPrice === undefined) iv.subsidyInPrice = false;
            break;
        case 'gst': {
            // Saves: the mode is in the id (GST-<mode>-<time>) and after "(" in the stored name, in every language.
            const m = String(c.id).match(/^GST-([a-z]+)-/)?.[1] ?? String(c.calculatorType || '').match(/\(([a-z]+)\)\s*$/)?.[1] ?? 'standard';
            let mode = GST_MODES.includes(m) ? m : 'standard';
            // The old Standard tab with its switch on Remove GST is the Remove GST tab now; it answers the price before GST.
            if (mode === 'standard' && iv.stdDirection === 'remove' && num(rv.base) !== undefined) { mode = 'reverse'; rv.total = rv.total ?? rv.primary; rv.primary = rv.base; }
            // More input credit than GST on sales: build 24 kept ₹0 payable; the screen now leads with the credit carried forward.
            let primaryKey = GST_PRIMARY[mode];
            if (mode === 'itc' && rv.primary === 0 && (num(rv.refund) ?? 0) > 0) { rv.primary = rv.refund; primaryKey = 'gst.creditCarriedForward'; }
            setMode(mode);
            labels = { primary: primaryKey };
            break;
        }
        case 'break-even':
            // History kept the revenue as the headline and the units under breakEvenUnits; Saved kept the units. Both lead with units now.
            if (num(rv.breakEvenUnits) !== undefined) { rv.breakEvenSales = rv.primary; rv.primary = rv.breakEvenUnits; }
            if (typeof rv.marginPct === 'string' && numText(rv.marginPct) !== undefined) rv.marginPct = numText(rv.marginPct);
            labels = BREAK_EVEN_LABELS; units = { fixed: 'inr', price: 'inr', variable: 'inr', breakEvenSales: 'inr', marginPct: 'pct' }; primaryFormat = 'number';
            break;
        case 'mortgage':
            // Saved kept no headline (the card fell back to the total payment); the screen leads with the monthly EMI.
            if (rv.primary === undefined && num(rv.originalEmi) !== undefined) rv.primary = rv.originalEmi;
            labels = { primary: 'mortgage.baseMonthlyEMI', totalInterest: 'mortgage.totalInterest', totalPayment: 'mortgage.totalPayment' };
            break;
        case 'cc-payoff':
            // History led with the interest saved against minimum payments; the screen leads with the plan's interest cost.
            if (num(rv.totalInterest) !== undefined && rv.primary === rv.interestSaved) rv.primary = rv.totalInterest;
            labels = { primary: 'ccPayoff.interestCost', budget: 'ccPayoff.monthlyBudget', totalMonths: 'ccPayoff.monthsToClear', interestSaved: 'ccPayoff.intSaved' };
            break;
        case 'cc-compare': labels = { primary: 'ccCompare.netValue' }; break;
        case 'scss':
            // Saved led with the quarterly income (as now); History led with the total received at maturity: named as such.
            labels = rv.maturity !== undefined ? { primary: 'scss.quarterlyIncome', maturity: 'scss.maturityAmount' } : { primary: 'scss.maturityAmount', totalInterest: 'scss.totalInterestLabel' };
            break;
        case 'swp':
            // Saved led with the final balance (as now; "returns" was the total withdrawn); History led with the total withdrawn: named as such.
            if (rv.totalWithdrawn === undefined && num(rv.returns) !== undefined) rv.totalWithdrawn = rv.returns;
            labels = rv.primary === rv.totalWithdrawn && rv.invested === undefined
                ? { primary: 'swp.totalWithdrawn' }
                : { primary: 'swp.finalBalance', totalWithdrawn: 'swp.totalWithdrawn', invested: 'swp.totalInvested' };
            break;
        case 'overdraft': {
            // History led with the total interest and kept the inputs as typed text; Saved kept no headline. Both lead with the total payable now.
            if (num(rv.totalPayable) !== undefined) { rv.totalInterest = rv.totalInterest ?? rv.primary; rv.primary = rv.totalPayable; }
            else if (rv.primary === undefined && num(rv.totalPayableAmount) !== undefined) rv.primary = rv.totalPayableAmount;
            const put = (to: string, ...from: unknown[]) => { if (iv[to] === undefined) { const v = from.map(numText).find((x) => x !== undefined); if (v !== undefined) iv[to] = v; } };
            put('limit', iv.limitNum); put('utilized', iv.utilizedNum, iv.utilizedAmount); put('rate', iv.rateNum, iv.interestRate); put('days', iv.daysNum, iv.daysUtilized);
            if (typeof iv.odType === 'string') setMode(iv.odType === 'flexi' ? 'flexi' : 'standard');
            labels = OD_LABELS; units = { ...OD_UNITS };
            break;
        }
        case 'gold-loan':
            // Build 24 kept no headline (the card fell back to the total payment): the EMI, the month's interest, or (bullet) the amount due at the end.
            if (rv.primary === undefined) rv.primary = iv.repaymentMode === 'bullet' ? rv.totalPayment : rv.monthly;
            labels = { ...GOLD_LABELS, primary: iv.repaymentMode === 'bullet' ? 'goldLoan.dueAtEnd' : iv.repaymentMode === 'interestOnly' ? 'goldLoan.monthlyInterest' : 'goldLoan.monthlyEmi' };
            units = { ...GOLD_UNITS };
            break;
        case 'salary-hike':
            // Find Hike % history led with the new salary; the screen answers the hike in %.
            if (iv.mode === 'findHike' && num(rv.hikePctComputed) !== undefined) { rv.newSalary = rv.newSalary ?? rv.primary; rv.primary = rv.hikePctComputed; primaryFormat = 'pct'; }
            break;
        case 'gratuity':
            // Saved kept the whole result with no headline (the card fell back to the ₹20 lakh limit when not eligible).
            if (rv.primary === undefined && num(rv.gratuity) !== undefined) rv.primary = rv.gratuity;
            // Saved kept no employer type; a Government result stored its unlimited exemption as null.
            if (iv.employerType === undefined && 'exemptionLimit' in rv) iv.employerType = rv.exemptionLimit === null ? 'Govt' : 'Private';
            labels = GRATUITY_LABELS;
            break;
        case 'pomis':
            // History kept no joint flag: an amount above the single-account limit was a joint account.
            if (iv.isJoint === undefined && (num(iv.investment) ?? 0) > 900000) iv.isJoint = true;
            labels = { primary: 'pomis.monthlyIncomeLabel' };
            break;
        default: break;
    }
    // Every old entry gets the name of its headline, as the calculator writes it today (what build 24's
    // `primary` held is the same figure for these tools; the tools above where it was not are handled there).
    if (!labels.primary) {
        const k = PRIMARY_LABEL[id] ?? (id === 'property' ? PROPERTY_PRIMARY[iv.mode] : id === 'salary-hike' ? SALARY_PRIMARY[iv.mode] ?? 'sh.salaryAfterHike' : undefined);
        if (k) labels = { ...labels, primary: id === 'salary-hike' && primaryFormat === 'pct' ? 'sh.hikePercentage' : k };
    }
    return { ...c, inputValues: iv, resultValues: rv, labels, ...(units ? { units } : {}), ...(primaryFormat ? { primaryFormat } : {}) };
}

export function withCalculatorIds(list: Calculation[]): { list: Calculation[]; changed: number; unmapped: number } {
    let changed = 0, unmapped = 0;
    const out = list.map((c) => {
        if (!c || typeof c !== 'object') return c;
        if (c.calculatorId && calcById(c.calculatorId)) {
            // Already has its id: only an old CAGR headline may still need its percentage (see cagrHeadline).
            if (c.calculatorId === 'cagr' && c.primaryFormat === 'pct') { const f = cagrHeadline(c); if (f !== c) changed++; return f; }
            // An entry an earlier start-up gave its id may still need the build-24 upgrade.
            const u = c.calculatorId === 'cagr' && isOld(c) ? cagrHeadline(c) : upgradeOldEntry(c);
            if (u !== c) changed++;
            return u;
        }
        const id = calculatorIdForType(c.calculatorType);
        if (!id) { unmapped++; return c; }
        changed++;
        const withId = { ...c, calculatorId: id };
        return id === 'cagr' ? cagrHeadline(withId) : upgradeOldEntry(withId);
    });
    return { list: out, changed, unmapped };
}

// ── My Loans profiles written by build 24 ──────────────────────────────────────────────────────────────
const isoDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Whole months from `start` to `end` (YYYY-MM-DD), counting a month once its day has come. */
const monthsBetween = (start: string, end: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) return 0;
    const [sy, sm, sd] = start.split('-').map(Number);
    const [ey, em, ed] = end.split('-').map(Number);
    return Math.max(0, (ey - sy) * 12 + (em - sm) - (ed < sd ? 1 : 0));
};

/**
 * Profiles in the shape this build reads (returns the new list, or the same list when nothing changed):
 * - EPF / NPS: build 24 stored `years` = years LEFT to retirement at the save; this build reads it as the
 *   years from the start date to retirement (`yearsFrom: 'start'`, written by the EPF and NPS screens since
 *   1.3.3). The years from the start date to the save are added once.
 * - Two-wheeler EV loans: build 24's tracker inputs had no "subsidy already in the price" switch (it always
 *   took the PM E-DRIVE amount off) and a state name instead of an amount (₹5,000 for any listed state), so
 *   My Loans → the calculator reopened a bigger loan than the one saved.
 */
export function upgradeOldProfiles<T extends { calculatorType?: string; profileData?: Values; createdAt?: number }>(list: T[]): T[] {
    let changed = false;
    const out = list.map((p) => {
        const d = p && p.profileData;
        if (!d || typeof d !== 'object') return p;
        if ((p.calculatorType === 'EPF' || p.calculatorType === 'NPS') && d.yearsFrom === undefined && num(d.years) !== undefined) {
            changed = true;
            const elapsed = typeof d.startDate === 'string' && num(p.createdAt) !== undefined ? monthsBetween(d.startDate, isoDay(p.createdAt as number)) / 12 : 0;
            return { ...p, profileData: { ...d, years: Math.round(elapsed + d.years), yearsFrom: 'start' } };
        }
        const ci = d.calcInputs;
        if (ci && typeof ci === 'object' && ci.vehicleType === 'electric' && ci.subsidyInPrice === undefined) {
            changed = true;
            return { ...p, profileData: { ...d, calcInputs: { ...ci, subsidyInPrice: false, stateSubsidy: typeof ci.selectedState === 'string' && ci.selectedState ? 5000 : 0 } } };
        }
        return p;
    });
    return changed ? out : list;
}

/**
 * My Loans profiles that older builds wrote next to a saved calculation, for tools that now save only to
 * Saved (owner, 29 Nov 2026, G5-23: property saves only in Saved). Older builds gave both the same id, so a
 * profile whose id is also a saved calculation is a duplicate and is removed; a profile without that twin
 * is kept (nothing the user saved is lost).
 */
const SAVED_ONLY_PROFILE_TYPES = new Set(['Property']);

export function retireDuplicateProfiles(): number {
    const savedIds = new Set((useCalculatorStore.getState().savedCalculations || []).map((c) => c && c.id));
    const { savedProfiles } = useLiveStatusStore.getState();
    const keep = (savedProfiles || []).filter((p) => !(p && SAVED_ONLY_PROFILE_TYPES.has(p.calculatorType) && savedIds.has(p.id)));
    const removed = (savedProfiles || []).length - keep.length;
    if (removed) useLiveStatusStore.setState({ savedProfiles: keep });
    return removed;
}

/**
 * "Recently used" (fincalix_recently_used, a list of routes): a tool whose address changed after build 24 keeps
 * its tile (Home and Calculators find tiles by today's address). Build 24 stored '/insurance-compare'.
 */
const RENAMED_ROUTES: Record<string, string> = { '/insurance-compare': '/health-cover-check' };
export function upgradeRecentlyUsed(list: unknown): string[] | null {
    if (!Array.isArray(list) || !list.some((p) => typeof p === 'string' && RENAMED_ROUTES[p])) return null;
    const out = list.map((p) => (typeof p === 'string' && RENAMED_ROUTES[p]) || p);
    return out.filter((p, i) => out.indexOf(p) === i);
}

/** Give every saved and history entry its tool id. Safe to call on every start. */
export function migrateSavedCalculations(): { changed: number; unmapped: number; retiredProfiles: number } {
    const { savedCalculations, history, setAll } = useCalculatorStore.getState();
    const s = withCalculatorIds(savedCalculations || []);
    const h = withCalculatorIds(history || []);
    if (s.changed || h.changed) setAll(s.list, h.list);
    const retiredProfiles = retireDuplicateProfiles();
    const profiles = useLiveStatusStore.getState().savedProfiles || [];
    const upgraded = upgradeOldProfiles(profiles);
    if (upgraded !== profiles) useLiveStatusStore.setState({ savedProfiles: upgraded });
    try {
        const recent = upgradeRecentlyUsed(JSON.parse(localStorage.getItem('fincalix_recently_used') || '[]'));
        if (recent) localStorage.setItem('fincalix_recently_used', JSON.stringify(recent));
    } catch { /* unreadable list: left as it is */ }
    return { changed: s.changed + h.changed, unmapped: s.unmapped + h.unmapped, retiredProfiles };
}
