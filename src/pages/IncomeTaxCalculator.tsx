import { useState, useMemo, useEffect, useRef, useCallback, memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { ArrowLeft, Info, TrendingUp, Download, ExternalLink, ChevronDown, ChevronUp, Lightbulb, AlertTriangle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { exportToPDF, exportToExcel, ExportConfig } from '../utils/exportReport';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { useHistoryTracker } from '../hooks/useHistoryTracker';
import {
    OLD_REGIME, OLD_REGIME_SENIOR, OLD_REGIME_SUPER_SENIOR, NEW_REGIME_2026_27, NEW_REGIME_2025_26,
    LIMITS, computeSlabTax, applyRebate87A, computeSurcharge, r10, taxForRegime,
} from '../utils/incomeTax';
import { useSavedPrefill } from '../hooks/useSavedPrefill';
import { PF_CAP_ANNUAL } from '../utils/salarySplit';

// The financial year that contains today (April to March), e.g. '2026-27' from 1 Apr 2026 to 31 Mar 2027:
// only that year is called "Current", so the word moves (or goes) by itself when the year ends.
function currentFinancialYear(d = new Date()): string {
    const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

// Inputs stored with a saved / history entry, per input mode. Variable pay, the annual bonus and other
// income are yearly amounts in every mode; the rest of the income and payroll fields follow the mode.
const SALARY_KEYS = ['basicSalary', 'da', 'hra', 'special', 'transportAllowance', 'medicalAllowance', 'foodAllowance', 'lta', 'bonus', 'variablePay', 'annualBonus', 'otherIncome', 'employeePF', 'professionalTax', 'esi', 'npsEmployee', 'employerNps'] as const;
const CTC_KEYS = ['ctcAmount', 'variablePay', 'annualBonus', 'employerNps', 'otherIncome', 'professionalTax'] as const;
const OLD_REGIME_KEYS = ['rentPaid', 'homeLoan', 'section80C', 'section80CCD', 'section80D', 'section80E', 'section80G', 'childEducationAllowance', 'childHostelAllowance'] as const;
// The label each stored figure carries on the screen (i18n keys), for the Saved and History screens.
const SAVED_LABELS: Record<string, string> = {
    basicSalary: 'tax.basicSalary', da: 'tax.dearnessAllowance', hra: 'tax.hra', special: 'tax.specialAllowance',
    transportAllowance: 'tax.transportAllowance', medicalAllowance: 'tax.medicalAllowance', foodAllowance: 'tax.foodAllowance',
    lta: 'tax.lta', bonus: 'tax.bonusOtherAllowances', variablePay: 'tax.variablePay', annualBonus: 'tax.annualBonus',
    otherIncome: 'tax.otherIncome', employeePF: 'tax.employeePF', professionalTax: 'tax.professionalTax', esi: 'tax.esi',
    npsEmployee: 'tax.npsEmployee', employerNps: 'tax.employerNps', ctcAmount: 'tax.annualCTC', hraReceived: 'tax.hraReceived',
    rentPaid: 'tax.rentPaid', isMetro: 'tax.metroCity', homeLoan: 'tax.homeLoanInterest', section80C: 'tax.sec80C',
    section80CCD: 'tax.sec80CCD', section80D: 'tax.sec80D', section80E: 'tax.sec80E', section80G: 'tax.sec80G',
    childEducationAllowance: 'tax.childEducationAllowance', childHostelAllowance: 'tax.childHostelAllowance',
    grossSalary: 'tax.grossAnnualIncome', taxableIncome: 'tax.taxableIncome', netAnnual: 'tax.netAnnualIncome', monthlyTakeHome: 'tax.monthlyTakeHome',
};


const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

type Inputs = Record<string, string>;

// ─── Input Row with validation ────────────────────────────────────────────────
const InputRow = memo(({ label, k, value, onChange, prefix = '₹', hint, warning }: {
    label: string;
    k: string;
    value: string;
    onChange: (k: string, v: string) => void;
    prefix?: string;
    hint?: string;
    warning?: string;
}) => (
    <div className="space-y-1">
        <label className="text-muted-foreground dark:text-muted-foreground text-xs font-semibold">{label}</label>
        <div className={`flex items-center gap-2 bg-slate-50 dark:bg-card border-border border rounded-xl px-3 py-2.5 transition-colors ${warning ? 'border-amber-400 dark:border-amber-500' : 'border-border focus-within:border-brand-purple'}`}>
            {prefix && <span className="text-brand-purple font-bold text-sm flex-shrink-0">{prefix}</span>}
            <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                data-gramm="false"
                data-gramm_editor="false"
                data-enable-grammarly="false"
                value={value}
                onChange={(e) => onChange(k, e.target.value)}
                placeholder="0"
                className="flex-1 bg-transparent text-slate-900 dark:text-foreground text-sm font-semibold outline-none"
            />
        </div>
        {warning && (
            <div className="flex items-start gap-1.5 p-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40">
                <AlertTriangle size={12} className="text-amber-500 flex-shrink-0 mt-0.5" />
                <p className="text-amber-600 dark:text-amber-400 text-[10px] leading-tight">{warning}</p>
            </div>
        )}
        {hint && !warning && <p className="text-muted-foreground text-[10px]">{hint}</p>}
    </div>
));

// ─── Collapsible Section ──────────────────────────────────────────────────────
function CollapsibleSection({ title, children, defaultOpen = true }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
    const [open, setOpen] = useState(defaultOpen);
    return (
        <div>
            <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between py-2">
                <span className="text-muted-foreground text-xs font-bold uppercase tracking-wider">{title}</span>
                {open ? <ChevronUp size={14} className="text-muted-foreground" /> : <ChevronDown size={14} className="text-muted-foreground" />}
            </button>
            <AnimatePresence initial={false}>
                {open && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                        <div className="space-y-3 pb-2">{children}</div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

// ─── Validation ───────────────────────────────────────────────────────────────
function getWarning(k: string, rawValue: string, t: (key: string, opts?: Record<string, unknown>) => string): string | undefined {
    const val = parseFloat(rawValue || '0') || 0;
    const limit = LIMITS[k];
    if (!limit || val <= limit) return undefined;
    const labelKeys: Record<string, string> = {
        section80C: 'tax.warningLabelSec80C',
        section80D: 'tax.warningLabelSec80D',
        section80CCD: 'tax.warningLabelSec80CCD',
        homeLoan: 'tax.warningLabelHomeLoan',
    };
    return t('tax.warningExceeded', { value: fmt(val), label: t(labelKeys[k]), limit: fmt(limit) });
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ══════════════════════════════════════════════════════════════════════════════
export default function IncomeTaxCalculator() {
    const { t } = useTranslation();
    useTrackCalculator();
    const navigate = useNavigate();
    const [regime, setRegime] = useState<'old' | 'new'>('new');
    const [fy, setFy] = useState<'2026-27' | '2025-26'>('2026-27');
    // Age category drives the OLD-regime basic exemption.
    //  • below_60   : ₹2.5L exemption (default)
    //  • senior     : 60+ → ₹3L exemption
    //  • super_senior: 80+ → ₹5L exemption
    // New regime ignores this since slabs are uniform across ages.
    const [ageCategory, setAgeCategory] = useState<'below_60' | 'senior' | 'super_senior'>('below_60');
    const [inputMode, setInputMode] = useState<'monthly' | 'annual' | 'ctc' | 'payslip'>('monthly');
    const [inputs, setInputs] = useState<Inputs>({
        basicSalary: '',
        da: '',
        hra: '',
        special: '',
        lta: '',
        bonus: '',
        otherIncome: '',
        // New allowance fields
        transportAllowance: '',
        medicalAllowance: '',
        foodAllowance: '',
        // Payroll deductions
        employeePF: '',
        professionalTax: '',
        esi: '',
        npsEmployee: '',
        employerNps: '',
        // CTC fields
        ctcAmount: '',
        employerPF: '',
        gratuity: '',
        // Old regime deductions
        section80C: '',
        section80D: '',
        section80CCD: '',
        section80E: '',
        section80G: '',
        homeLoan: '',
        hraReceived: '',
        rentPaid: '',
        isMetro: 'false',
        // Children's allowances (Old Regime, Sec 10(14))
        childEducationAllowance: '',
        childHostelAllowance: '',
        // Variable / performance pay (fully taxable)
        variablePay: '',
        annualBonus: '',
    });

    const set = useCallback((k: string, v: string) => setInputs((p) => ({ ...p, [k]: v })), []);
    const num = useCallback((k: string) => parseFloat(inputs[k] || '0') || 0, [inputs]);

    // ─── Multiplier for monthly→annual conversion ─────────────────────────────
    const multiplier = (inputMode === 'monthly' || inputMode === 'payslip') ? 12 : 1;

    // ─── CTC Auto-compute ─────────────────────────────────────────────────────
    const ctcGross = useMemo(() => {
        if (inputMode !== 'ctc') return 0;
        const ctc = num('ctcAmount');
        const basic = ctc * 0.4; // 40% of CTC
        const empPF = Math.min(basic * 0.12, PF_CAP_ANNUAL); // 12% of basic, at most 12% of the ₹25,000 wage ceiling (₹3,000 a month)
        const grat = basic * 0.0481;
        return ctc - empPF - grat;
    }, [inputMode, inputs, num]);

    // ─── Gross Income (always annual internally) ──────────────────────────────
    // The pay components follow the input mode (× 12 in Monthly and Payslip mode). Variable pay, the annual
    // bonus and other income are yearly amounts in every mode (their labels say so), so they are never × 12.
    const periodEarnings = num('basicSalary') + num('da') + num('hra') + num('special') + num('lta') + num('bonus') + num('transportAllowance') + num('medicalAllowance') + num('foodAllowance');
    const yearlyExtras = num('variablePay') + num('annualBonus') + num('otherIncome');
    // CTC mode: gross is auto-derived from the CTC; the yearly extras come on top
    const grossSalary = inputMode === 'ctc' ? ctcGross + yearlyExtras : periodEarnings * multiplier + yearlyExtras;
    // CTC mode: the employee's own PF (12% of basic, the same cap as the employer's share: 12% of the EPFO wage
    // ceiling, ₹3,000 a month since 17 Sep 2026) is cut from the salary too, so it comes off the take-home.
    const ctcEmployeePF = inputMode === 'ctc' ? Math.min(num('ctcAmount') * 0.4 * 0.12, PF_CAP_ANNUAL) : 0;

    // ─── Payroll Deductions ───────────────────────────────────────────────────
    const payrollDeductions = useMemo(() => {
        // CTC mode shows only the CTC fields (and a yearly professional tax): payroll fields typed in another mode are not used.
        if (inputMode === 'ctc') {
            const pt = num('professionalTax');
            return { pf: ctcEmployeePF, pt, esi: 0, nps: 0, total: ctcEmployeePF + pt };
        }
        const pf = num('employeePF') * multiplier;
        const pt = num('professionalTax') * multiplier;
        const esiVal = num('esi') * multiplier;
        const nps = num('npsEmployee') * multiplier;
        return { pf, pt, esi: esiVal, nps, total: pf + pt + esiVal + nps };
    }, [inputs, num, multiplier, inputMode, ctcEmployeePF]);

    const netSalaryAfterPayroll = grossSalary - payrollDeductions.total;

    // ─── HRA Exemption (Old regime only) ──────────────────────────────────────
    // The HRA received is the one typed in the income details (CTC mode has no such field, so it asks for it here).
    const hraReceivedAnnual = inputMode === 'ctc' ? num('hraReceived') : num('hra') * multiplier;
    const hraExemption = useMemo(() => {
        const hraRcvd = hraReceivedAnnual;
        const rentPaid = num('rentPaid') * multiplier;
        // In CTC mode basicSalary field is 0 — derive basic as 40% of CTC instead
        const basicPlusDA = inputMode === 'ctc'
            ? num('ctcAmount') * 0.4
            : (num('basicSalary') + num('da')) * multiplier;
        const isMetro = inputs.isMetro === 'true';
        if (!rentPaid || !hraRcvd) return 0;
        return Math.max(0, Math.min(hraRcvd, rentPaid - basicPlusDA * 0.1, basicPlusDA * (isMetro ? 0.5 : 0.4)));
    }, [inputs, num, multiplier, inputMode, hraReceivedAnnual]);

    // ─── Old Regime Deductions (always computed for comparison) ────────────────
    const oldDeductions = useMemo(() => {
        const stdDed = 50000;
        // Children's allowance exemption per Rule 2BB: ₹100/month/child (max 2) = ₹2,400/yr (education)
        //                                             ₹300/month/child (max 2) = ₹7,200/yr (hostel)
        const childEduExempt = Math.min(num('childEducationAllowance') * multiplier, 2400);
        const childHostelExempt = Math.min(num('childHostelAllowance') * multiplier, 7200);
        // Employee PF counts toward 80C; Professional Tax is deductible under Sec 16(iii)
        // In CTC mode the payroll PF field isn't shown — use the auto-derived annual employee PF (12% of basic, capped ₹21,600/yr)
        const employeePF = inputMode === 'ctc'
            ? ctcEmployeePF
            : num('employeePF') * multiplier;
        const profTax = num('professionalTax') * multiplier;
        const total80C = Math.min(num('section80C') + employeePF, 150000);
        return (
            stdDed +
            profTax + // Sec 16(iii) — Professional Tax deduction
            total80C +
            Math.min(num('section80D'), ageCategory === 'below_60' ? 25000 : 50000) +
            Math.min(num('section80CCD'), 50000) +
            num('section80E') +
            num('section80G') +
            Math.min(num('homeLoan'), 200000) +
            hraExemption +
            childEduExempt +
            childHostelExempt
        );
    }, [inputs, num, hraExemption, multiplier, inputMode, ageCategory]);

    // ─── Select correct slab table based on FY ─────────────────────────────────
    const NEW_REGIME = fy === '2026-27' ? NEW_REGIME_2026_27 : NEW_REGIME_2025_26;
    // Old-regime slab table picks up the right age category. Senior citizens
    // get a higher basic exemption (₹3L), super seniors get ₹5L. New regime
    // ignores age — slabs are uniform.
    const OLD_REGIME_ACTIVE = ageCategory === 'super_senior'
        ? OLD_REGIME_SUPER_SENIOR
        : ageCategory === 'senior'
            ? OLD_REGIME_SENIOR
            : OLD_REGIME;
    const newStdDed = 75000; // Same for both years
    const oldStdDed = 50000;

    // Employer NPS u/s 80CCD(2) — the one deduction allowed in BOTH regimes.
    // Uniform from FY 2025-26 (Budget 2024): 14% of Basic+DA in the new regime
    // (govt + private alike); 10% for non-govt employees in the old regime.
    const basicDAAnnual = inputMode === 'ctc' ? num('ctcAmount') * 0.4 : (num('basicSalary') + num('da')) * multiplier;
    const employerNpsAnnual = num('employerNps') * (inputMode === 'ctc' ? 1 : multiplier);
    const employerNps80CCD2New = basicDAAnnual > 0 ? Math.min(employerNpsAnnual, 0.14 * basicDAAnnual) : employerNpsAnnual;
    const employerNps80CCD2Old = basicDAAnnual > 0 ? Math.min(employerNpsAnnual, 0.10 * basicDAAnnual) : employerNpsAnnual;

    // ─── Compute Both Regimes ─────────────────────────────────────────────────
    const newTaxableIncome = r10(Math.max(0, grossSalary - newStdDed - employerNps80CCD2New));
    const {
        rawTax: newRawTax, afterRebate: newAfterRebate, surcharge: newSurcharge,
        taxAfterSurcharge: newTaxAfterSurcharge, cess: newCess, totalTax: newTotalTax,
    } = taxForRegime(newTaxableIncome, 'new', NEW_REGIME, fy);
    const newNoTax = newTaxableIncome <= 1200000; // Full rebate ≤ ₹12L applies for both FY 2025-26 and 2026-27

    const oldTaxableIncome = r10(Math.max(0, grossSalary - oldDeductions - employerNps80CCD2Old));
    const {
        rawTax: oldRawTax, afterRebate: oldAfterRebate, surcharge: oldSurcharge,
        taxAfterSurcharge: oldTaxAfterSurcharge, cess: oldCess, totalTax: oldTotalTax,
    } = taxForRegime(oldTaxableIncome, 'old', OLD_REGIME_ACTIVE, fy);

    // Active regime values
    const activeDeductions = regime === 'new' ? newStdDed + employerNps80CCD2New : oldDeductions + employerNps80CCD2Old;
    const activeTaxableIncome = regime === 'new' ? newTaxableIncome : oldTaxableIncome;
    const activeRawTax = regime === 'new' ? newRawTax : oldRawTax;
    const activeAfterRebate = regime === 'new' ? newAfterRebate : oldAfterRebate;
    const activeSurcharge = regime === 'new' ? newSurcharge : oldSurcharge;
    const activeCess = regime === 'new' ? newCess : oldCess;
    const activeTotalTax = regime === 'new' ? newTotalTax : oldTotalTax;
    const activeSlabs = regime === 'new' ? NEW_REGIME : OLD_REGIME_ACTIVE;

    const monthlyTax = activeTotalTax / 12;
    // Take-home must reflect payroll outflows (PF/PT/ESI/NPS) too, not just tax.
    const netAnnual = grossSalary - payrollDeductions.total - activeTotalTax;
    const monthlyTakeHome = netAnnual / 12;
    const effectiveRate = grossSalary > 0 ? (activeTotalTax / grossSalary) * 100 : 0;

    // Comparison
    const betterRegime = oldTotalTax <= newTotalTax ? 'Old' : 'New';
    const saving = Math.abs(oldTotalTax - newTotalTax);
    const maxTax = Math.max(oldTotalTax, newTotalTax, 1);
    const bothZero = oldTotalTax === 0 && newTotalTax === 0;

    // ─── Break-even deductions ────────────────────────────────────────────────
    // Smallest total old-regime deduction (incl. ₹50K std deduction + HRA +
    // 80C/80D/…) at which old-regime tax matches the new regime. Old-regime tax
    // is non-increasing in deductions, so bisection converges. Answers the real
    // user question: "is collecting proofs even worth it?"
    const breakEvenDeductions = useMemo(() => {
        if (grossSalary <= 0) return null;
        const oldTaxFor = (ded: number) => {
            const ti = r10(Math.max(0, grossSalary - ded - employerNps80CCD2Old));
            const raw = computeSlabTax(ti, OLD_REGIME_ACTIVE);
            const afterRebate = applyRebate87A(raw, ti, 'old', fy);
            const withSurcharge = afterRebate + computeSurcharge(afterRebate, ti, 'old', OLD_REGIME_ACTIVE);
            return withSurcharge * 1.04;
        };
        if (oldTaxFor(0) <= newTotalTax) return 0;
        if (oldTaxFor(grossSalary) > newTotalTax) return null; // old can never catch up
        let lo = 0, hi = grossSalary;
        for (let i = 0; i < 40; i++) {
            const mid = (lo + hi) / 2;
            if (oldTaxFor(mid) <= newTotalTax) hi = mid; else lo = mid;
        }
        return Math.ceil(hi / 1000) * 1000;
    }, [grossSalary, employerNps80CCD2Old, OLD_REGIME_ACTIVE, fy, newTotalTax]);

    // ₹12L-cliff marginal relief (new regime): true when 87A relief is actively
    // capping the tax at "income above ₹12L" instead of the full slab tax.
    const inReliefZone = newTaxableIncome > 1200000 && newAfterRebate < newRawTax;
    const reliefSaved = inReliefZone ? newRawTax - newAfterRebate : 0;

    // ─── Regime Explanation ───────────────────────────────────────────────────
    // Every input of the current mode (blank fields are left out; they reopen blank), with the mode, regime,
    // tax year and age: what the history entry stores and what reopening it (?saved=<id>) puts back.
    const savedInputs = useMemo<Record<string, unknown>>(() => {
        const keys = [...(inputMode === 'ctc' ? CTC_KEYS : SALARY_KEYS), ...(regime === 'old' ? OLD_REGIME_KEYS : []), ...(regime === 'old' && inputMode === 'ctc' ? ['hraReceived'] : [])];
        const v: Record<string, unknown> = { mode: inputMode, regime, fy, ageCategory };
        for (const k of keys) { const x = num(k); if (x) v[k] = x; }
        if (regime === 'old') v.isMetro = inputs.isMetro === 'true';
        return v;
    }, [inputMode, regime, fy, ageCategory, inputs, num]);

    useSavedPrefill('income-tax', (v) => {
        if (v.mode === 'monthly' || v.mode === 'annual' || v.mode === 'ctc' || v.mode === 'payslip') setInputMode(v.mode);
        if (v.regime === 'old' || v.regime === 'new') setRegime(v.regime);
        if (v.fy === '2026-27' || v.fy === '2025-26') setFy(v.fy);
        if (v.ageCategory === 'below_60' || v.ageCategory === 'senior' || v.ageCategory === 'super_senior') setAgeCategory(v.ageCategory);
        setInputs((p) => {
            const next: Inputs = { ...p };
            for (const k of Object.keys(next)) if (k !== 'isMetro') next[k] = typeof v[k] === 'number' && Number.isFinite(v[k]) && v[k] !== 0 ? String(v[k]) : '';
            next.isMetro = v.isMetro === true ? 'true' : 'false';
            return next;
        });
    });

    useHistoryTracker('Income Tax Calculator', savedInputs,
        { grossSalary, taxableIncome: activeTaxableIncome, netAnnual, monthlyTakeHome }, activeTotalTax,
        { calculatorId: 'income-tax', labels: SAVED_LABELS });

    const regimeExplanation = useMemo(() => {
        if (bothZero || grossSalary === 0) return '';
        if (betterRegime === 'Old') {
            const totalDedUsed = oldDeductions - 50000; // exclude std deduction
            return t('tax.regimeExplanationOld', { saving: fmt(saving), totalDeductions: fmt(totalDedUsed), difference: fmt(75000 - 50000) });
        }
        return t('tax.regimeExplanationNew', { saving: fmt(saving), stdDeduction: fmt(75000), oldDeductions: fmt(oldDeductions - 50000) });
    }, [bothZero, grossSalary, betterRegime, saving, oldDeductions, t]);

    // ─── Tax-Saving Suggestions ───────────────────────────────────────────────
    // 80C, 80D, 80CCD(1B) and self-occupied home-loan interest are deductions of the OLD regime only
    // (s.202(2)(a) of the Income-tax Act 2025), so these lines are shown only there. The 80C room left counts
    // the employee PF too, as the deductions above do.
    const tips: string[] = useMemo(() => {
        const suggestions: string[] = [];
        if (grossSalary === 0 || regime !== 'old') return suggestions;
        const employeePFAnnual = inputMode === 'ctc' ? ctcEmployeePF : num('employeePF') * multiplier;
        const used80C = Math.min(num('section80C') + employeePFAnnual, 150000);
        if (used80C < 150000) suggestions.push(t('tax.tipInvest80C', { amount: fmt(150000 - used80C) }));
        const lim80D = ageCategory === 'below_60' ? 25000 : 50000;
        if (num('section80D') < lim80D) suggestions.push(t('tax.tipClaim80D', { limit: fmt(lim80D) }));
        if (!num('section80CCD')) suggestions.push(t('tax.tipNPS80CCD'));
        if (!num('homeLoan')) suggestions.push(t('tax.tipHomeLoan'));
        return suggestions;
    }, [inputs, grossSalary, num, regime, t, inputMode, ctcEmployeePF, multiplier, ageCategory]);

    // Removed automatic notification trigger

    // ─── Shared config builder (PDF + Excel stay identical) ──────────────────
    // PDF: English labels — jsPDF Helvetica doesn't support Indian scripts
    const buildExportConfig = (): ExportConfig => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const modeLabel = inputMode === 'monthly' ? 'Monthly' : inputMode === 'annual' ? 'Annual' : inputMode === 'ctc' ? 'CTC' : 'Payslip';

        const inputFields: Array<{ label: string; value: string }> = [
            // Tax Year wording (owner, 29 Nov 2026; incometax.gov.in "objective and scope of the new Act" FAQ 8, 9).
            fy === '2026-27'
                ? { label: 'Tax Year', value: 'Tax Year 2026-27 (earlier called FY 2026-27 / AY 2027-28)' }
                : { label: 'Financial Year', value: `FY ${fy}` },
            { label: 'Input Mode', value: modeLabel },
            { label: 'Tax Regime', value: regime === 'old' ? 'Old Regime' : 'New Regime' },
        ];
        if (inputMode === 'ctc') {
            inputFields.push(
                { label: 'Annual CTC', value: fmt(num('ctcAmount')) },
                { label: 'Gross Salary', value: fmt(ctcGross) },
            );
        } else {
            inputFields.push(
                { label: 'Basic Salary (Annual)', value: fmt(num('basicSalary') * multiplier) },
                { label: 'HRA (Annual)', value: fmt(num('hra') * multiplier) },
                { label: 'Special Allowance (Annual)', value: fmt(num('special') * multiplier) },
            );
        }
        if (num('otherIncome') > 0) inputFields.push({ label: 'Other Income (Annual)', value: fmt(num('otherIncome')) });
        if (employerNpsAnnual > 0) inputFields.push({ label: 'Employer NPS u/s 80CCD(2) (deducted, capped)', value: fmt(regime === 'new' ? employerNps80CCD2New : employerNps80CCD2Old) });
        if (num('variablePay') > 0) inputFields.push({ label: 'Variable Pay / Performance Bonus (Annual)', value: fmt(num('variablePay')) });
        if (num('annualBonus') > 0) inputFields.push({ label: 'Annual Bonus / Ex-Gratia', value: fmt(num('annualBonus')) });
        if (payrollDeductions.total > 0) inputFields.push({ label: 'Payroll deductions (PF, professional tax, ESI, NPS)', value: `-${fmt(payrollDeductions.total)}` });
        inputFields.push({ label: 'Gross Annual Income', value: fmt(grossSalary) });

        const resultFields: Array<{ label: string; value: string }> = [
            { label: 'Taxable Income', value: fmt(activeTaxableIncome) },
            { label: 'Old Regime Tax', value: fmt(oldTotalTax) },
            { label: 'New Regime Tax', value: fmt(newTotalTax) },
            { label: 'Recommended Regime', value: `${betterRegime} Regime${saving > 0 ? ` (Save ${fmt(saving)})` : ''}` },
            { label: 'Total Tax Liability', value: fmt(activeTotalTax) },
            { label: 'Health & Education Cess (4%)', value: fmt(activeCess) },
            { label: 'Net Annual Income', value: fmt(netAnnual) },
            { label: 'Monthly Take-Home', value: fmt(monthlyTakeHome) },
            { label: 'Effective Tax Rate', value: `${effectiveRate.toFixed(2)}%` },
        ];

        // Build slab breakdown comparing old vs new regime
        const slabRows: Array<Array<string | number>> = [];
        const combinedSlabs = [...new Set([...OLD_REGIME_ACTIVE.map(s => s.min), ...NEW_REGIME_2026_27.map(s => s.min)])].sort((a, b) => a - b);
        for (let i = 0; i < combinedSlabs.length; i++) {
            const slabMin = combinedSlabs[i];
            const slabMax = i + 1 < combinedSlabs.length ? combinedSlabs[i + 1] : Infinity;
            const oldSlab = OLD_REGIME_ACTIVE.find(s => s.min === slabMin);
            const newSlab = NEW_REGIME.find(s => s.min === slabMin);
            const oldRate = oldSlab ? oldSlab.rate : OLD_REGIME_ACTIVE.filter(s => s.min <= slabMin).pop()?.rate ?? 0;
            const newRate = newSlab ? newSlab.rate : NEW_REGIME.filter(s => s.min <= slabMin).pop()?.rate ?? 0;
            const label = slabMax === Infinity ? `above ${fmt(slabMin)}` : `${fmt(slabMin)} – ${fmt(slabMax)}`;

            const oldAmt = oldTaxableIncome > slabMin ? Math.min(oldTaxableIncome, slabMax === Infinity ? oldTaxableIncome : slabMax) - slabMin : 0;
            const newAmt = newTaxableIncome > slabMin ? Math.min(newTaxableIncome, slabMax === Infinity ? newTaxableIncome : slabMax) - slabMin : 0;
            const oldTaxAmt = oldAmt > 0 ? oldAmt * (oldRate / 100) : 0;
            const newTaxAmt = newAmt > 0 ? newAmt * (newRate / 100) : 0;

            if (oldAmt > 0 || newAmt > 0) {
                slabRows.push([
                    label,
                    oldAmt > 0 ? fmt(oldAmt) : '-',
                    `${oldRate}%`,
                    oldTaxAmt > 0 ? fmt(oldTaxAmt) : 'NIL',
                    `${newRate}%`,
                    newTaxAmt > 0 ? fmt(newTaxAmt) : 'NIL',
                ]);
            }
        }

        return {
            title: `Income Tax Calculator Report (${fy === '2026-27' ? 'Tax Year 2026-27' : `FY ${fy}`})`,
            subtitle: `Tax Regime: ${regime === 'old' ? 'Old Regime' : 'New Regime'}`,
            inputs: inputFields,
            results: resultFields,
            projectionTitle: 'Tax Slab Breakdown',
            projectionColumns: ['Slab', 'Taxable Amount', 'Old Rate', 'Old Tax', 'New Rate', 'New Tax'],
            projectionRows: slabRows,
            filename: `FinCalix_IncomeTax_Report_${tag}`,
        };
    };
    const handleDownloadPDF = async () => { await exportToPDF(buildExportConfig()); };
    const handleDownloadExcel = async () => { await exportToExcel(buildExportConfig()); };

    // ══════════════════════════════════════════════════════════════════════════
    // RENDER
    // ══════════════════════════════════════════════════════════════════════════
    return (
        <div className="min-h-dvh bg-slate-50 dark:bg-background">
            {/* Header */}
            <div className="sticky top-0 z-30 bg-slate-50/95 dark:bg-background border-b border-slate-200 dark:border-white/10 pt-14 px-4 py-3 flex items-center gap-3">
                <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10">
                    <ArrowLeft size={18} className="text-slate-700 dark:text-foreground" />
                </button>
                <div className="flex-1">
                    <h1 className="text-slate-900 dark:text-foreground font-bold text-base">{t('tax.title')}</h1>
                    {/* From 1 Apr 2026 the Income-tax Act 2025 calls the year a "tax year" (no assessment year). */}
                    <p className="text-muted-foreground text-[11px]">{fy === '2026-27' ? t('tax.taxYearLabel', { fy }) : t('tax.fyLabel', { fy, ay: '2026-27' })}</p>
                </div>
            </div>

            <div className="px-4 pt-4 pb-28 space-y-4">
                {/* FY Year Selector */}
                <div className="flex gap-2 bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl p-1">
                    {(['2026-27', '2025-26'] as const).map((y) => (
                        <motion.button
                            key={y}
                            onClick={() => setFy(y)}
                            className={`flex-1 py-2.5 text-xs font-bold rounded-lg transition-all ${fy === y ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/30' : 'text-muted-foreground dark:text-muted-foreground'}`}
                        >
                            {y === '2026-27' ? t('tax.taxYearShort', { fy: y }) : `${t('tax.fy')} ${y}`} {y === currentFinancialYear() ? `(${t('tax.current')})` : ''}
                        </motion.button>
                    ))}
                </div>

                {/* Budget Info Banner */}
                {fy === '2026-27' && (
                    <motion.div initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-500/15 to-teal-500/10 border border-emerald-500/25">
                        <div className="flex items-start gap-2">
                            <TrendingUp size={16} className="text-emerald-400 flex-shrink-0 mt-0.5" />
                            <div>
                                <p className="text-emerald-300 text-xs font-bold">{t('tax.budgetUpdate')}</p>
                                <p className="text-foreground/80 text-[10px] mt-0.5 leading-relaxed">
                                    {t('tax.budgetUpdateDesc')}
                                </p>
                                <p className="text-blue-500 dark:text-blue-400/90 text-[10px] mt-1.5 leading-relaxed">
                                    {t('jobTax.newActNote')}
                                </p>
                            </div>
                        </div>
                    </motion.div>
                )}

                {/* Regime Toggle */}
                <div className="flex gap-1 bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl p-1">
                    {(['new', 'old'] as const).map((r) => (
                        <motion.button
                            key={r}
                            onClick={() => setRegime(r)}
                            className={`flex-1 py-3 text-xs font-bold rounded-lg transition-all ${regime === r ? 'bg-brand-purple text-white shadow-lg shadow-brand-purple/30' : 'text-muted-foreground dark:text-muted-foreground'}`}
                        >
                            {r === 'new' ? t('tax.newRegime') : t('tax.oldRegime')}
                            <br />
                            <span className="font-normal text-[9px]">{r === 'new' ? `${t('tax.fy')} ${fy}` : t('tax.withDeductions')}</span>
                        </motion.button>
                    ))}
                </div>

                {/* Age Category — only meaningful in OLD regime where the basic
                    exemption changes for 60+ and 80+ taxpayers. New regime uses
                    uniform slabs across all ages. */}
                {regime === 'old' && (
                    <div>
                        <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5 block">
                            {t('tax.ageCategory', 'Age category')}
                        </label>
                        <div className="flex gap-1 bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl p-1">
                            {([
                                { id: 'below_60', label: t('tax.below60', 'Below 60'), exempt: '₹2.5L' },
                                { id: 'senior', label: t('tax.senior', 'Senior 60–79'), exempt: '₹3L' },
                                { id: 'super_senior', label: t('tax.superSenior', 'Super 80+'), exempt: '₹5L' },
                            ] as const).map(opt => (
                                <button
                                    key={opt.id}
                                    onClick={() => setAgeCategory(opt.id)}
                                    className={`flex-1 py-2 px-1 text-[10px] font-bold rounded-lg transition-all ${ageCategory === opt.id ? 'bg-brand-purple text-white shadow-md' : 'text-muted-foreground'}`}
                                >
                                    {opt.label}
                                    <br />
                                    <span className="font-normal text-[8px]">{t('tax.exempt', 'exempt')} {opt.exempt}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Salary Input Mode Toggle */}
                <div className="bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-4">
                    <p className="text-muted-foreground dark:text-muted-foreground text-xs font-semibold mb-2">{t('tax.inputMode')}</p>
                    <div className="grid grid-cols-2 gap-2">
                        {([
                            { key: 'monthly' as const, label: t('tax.monthlySalary') },
                            { key: 'annual' as const, label: t('tax.annualSalary') },
                            { key: 'ctc' as const, label: t('tax.ctcMode') },
                            { key: 'payslip' as const, label: t('tax.payslipMode') },
                        ]).map((m) => (
                            <button
                                key={m.key}
                                onClick={() => setInputMode(m.key)}
                                className={`py-2.5 rounded-xl text-xs font-bold transition-all ${inputMode === m.key ? 'bg-brand-purple/10 text-brand-purple border-2 border-brand-purple' : 'bg-slate-50 dark:bg-card border-border text-muted-foreground border-2 border-transparent'}`}
                            >
                                <span className={`inline-block w-3 h-3 rounded-full mr-1.5 align-middle ${inputMode === m.key ? 'bg-brand-purple' : 'bg-slate-300 dark:bg-slate-600'}`} />
                                {m.label}
                            </button>
                        ))}
                    </div>
                    <p className="text-muted-foreground text-[10px] mt-2">
                        {inputMode === 'monthly' ? t('tax.inputModeMonthlyDesc') : inputMode === 'annual' ? t('tax.inputModeAnnualDesc') : inputMode === 'ctc' ? t('tax.inputModeCtcDesc') : t('tax.inputModePayslipDesc')}
                    </p>
                </div>

                {/* Income Inputs */}
                {inputMode === 'ctc' ? (
                    <div className="bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-3">
                        <h3 className="font-bold text-slate-900 dark:text-foreground text-sm">{t('tax.ctcDetails')}</h3>
                        <InputRow label={t('tax.annualCTC')} k="ctcAmount" value={inputs.ctcAmount} onChange={set} />
                        {num('ctcAmount') > 0 && (
                            <div className="bg-muted rounded-xl p-3 space-y-2">
                                <p className="text-muted-foreground text-xs font-semibold">{t('tax.autoComputedBreakdown')}</p>
                                {[
                                    { label: t('tax.basic40'), val: num('ctcAmount') * 0.4, isTotal: false },
                                    { label: t('tax.employerPF12'), val: Math.min(num('ctcAmount') * 0.4 * 0.12, PF_CAP_ANNUAL), isTotal: false },
                                    { label: t('tax.gratuity481'), val: num('ctcAmount') * 0.4 * 0.0481, isTotal: false },
                                    { label: t('tax.grossSalaryBeforeTax'), val: ctcGross, isTotal: true },
                                ].map(r => (
                                    <div key={r.label} className={`flex justify-between ${r.isTotal ? 'border-t border-slate-200 dark:border-white/10 pt-2 font-bold' : ''}`}>
                                        <span className="text-muted-foreground dark:text-muted-foreground text-xs">{r.label}</span>
                                        <span className={`text-xs font-semibold ${r.isTotal ? 'text-brand-purple' : 'text-slate-700 dark:text-foreground'}`}>{fmt(r.val)}</span>
                                    </div>
                                ))}
                                {/* The split this mode assumes (the Salary Hike calculator starts from fixed pay instead: sh.splitAssumption). */}
                                <p className="text-muted-foreground text-[10px] pt-1" data-split-assumption>{t('tax.ctcSplitAssumption')}</p>
                            </div>
                        )}
                        <InputRow label={t('tax.variablePay')} k="variablePay" value={inputs.variablePay} onChange={set} hint={t('tax.variablePayHint')} />
                        <InputRow label={t('tax.annualBonus')} k="annualBonus" value={inputs.annualBonus} onChange={set} hint={t('tax.annualBonusHint')} />
                        <InputRow label={t('tax.employerNps', 'Employer NPS — 80CCD(2)')} k="employerNps" value={inputs.employerNps} onChange={set} hint={t('tax.employerNpsHint', "Employer's contribution to your NPS, if included in the gross salary above (shows in Form 16). Deductible in BOTH regimes — up to 14% of Basic+DA (new) / 10% (old, non-govt).")} />
                        <InputRow label={t('tax.otherIncome')} k="otherIncome" value={inputs.otherIncome} onChange={set} />
                        <InputRow label={`${t('tax.professionalTax')} (${t('tax.annual')})`} k="professionalTax" value={inputs.professionalTax} onChange={set} hint={t('tax.professionalTaxHint')} />
                        {ctcEmployeePF > 0 && (
                            <div className="flex justify-between gap-3 px-1">
                                <span className="text-muted-foreground text-xs">{t('tax.ctcEmployeePF')}</span>
                                <span className="text-xs font-semibold text-slate-700 dark:text-foreground">-{fmt(ctcEmployeePF)}</span>
                            </div>
                        )}
                    </div>
                ) : (
                    <>
                        <div className="bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-3">
                            <h3 className="font-bold text-slate-900 dark:text-foreground text-sm">
                                {inputMode === 'monthly' ? t('tax.monthly') : inputMode === 'payslip' ? t('tax.payslip') : t('tax.annual')} {t('tax.incomeDetails')}
                            </h3>
                            <InputRow label={t('tax.basicSalary')} k="basicSalary" value={inputs.basicSalary} onChange={set} />
                            <InputRow label={t('tax.dearnessAllowance')} k="da" value={inputs.da} onChange={set} hint={t('tax.daHint')} />
                            <InputRow label={t('tax.hra')} k="hra" value={inputs.hra} onChange={set} />
                            <InputRow label={t('tax.specialAllowance')} k="special" value={inputs.special} onChange={set} />
                            <InputRow label={t('tax.transportAllowance')} k="transportAllowance" value={inputs.transportAllowance} onChange={set} />
                            <InputRow label={t('tax.medicalAllowance')} k="medicalAllowance" value={inputs.medicalAllowance} onChange={set} />
                            <InputRow label={t('tax.foodAllowance')} k="foodAllowance" value={inputs.foodAllowance} onChange={set} />
                            <InputRow label={t('tax.lta')} k="lta" value={inputs.lta} onChange={set} />
                            <InputRow label={t('tax.bonusOtherAllowances')} k="bonus" value={inputs.bonus} onChange={set} />
                            <InputRow label={t('tax.variablePay')} k="variablePay" value={inputs.variablePay} onChange={set} hint={t('tax.variablePayHint')} />
                            <InputRow label={t('tax.annualBonus')} k="annualBonus" value={inputs.annualBonus} onChange={set} hint={t('tax.annualBonusHint')} />
                            <InputRow label={t('tax.otherIncome')} k="otherIncome" value={inputs.otherIncome} onChange={set} />
                        </div>

                        {/* Payroll Deductions */}
                        <div className="bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-1">
                            <CollapsibleSection title={t('tax.payrollDeductions')} defaultOpen={inputMode === 'payslip'}>
                                <InputRow label={t('tax.employeePF')} k="employeePF" value={inputs.employeePF} onChange={set} hint={inputMode === 'payslip' ? t('tax.fromPayslip') : t('tax.pfHint')} />
                                <InputRow label={t('tax.professionalTax')} k="professionalTax" value={inputs.professionalTax} onChange={set} hint={t('tax.professionalTaxHint')} />
                                <InputRow label={t('tax.esi')} k="esi" value={inputs.esi} onChange={set} hint={t('tax.esiHint')} />
                                <InputRow label={t('tax.npsEmployee')} k="npsEmployee" value={inputs.npsEmployee} onChange={set} hint={t('tax.npsHint')} />
                                <InputRow label={t('tax.employerNps', 'Employer NPS — 80CCD(2)')} k="employerNps" value={inputs.employerNps} onChange={set} hint={t('tax.employerNpsHint', "Employer's contribution to your NPS, if included in the gross salary above (shows in Form 16). Deductible in BOTH regimes — up to 14% of Basic+DA (new) / 10% (old, non-govt).")} />
                                {payrollDeductions.total > 0 && (
                                    <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700/40 rounded-xl p-3 flex justify-between">
                                        <span className="text-blue-600 dark:text-blue-400 text-xs font-semibold">{t('tax.totalPayrollDeductions')}</span>
                                        <span className="text-blue-600 dark:text-blue-400 font-bold text-sm">-{fmt(payrollDeductions.total)}</span>
                                    </div>
                                )}
                            </CollapsibleSection>
                        </div>
                    </>
                )}

                {/* Salary Summary Card */}
                <div className="bg-gradient-to-br from-brand-purple/5 to-blue-500/5 border border-brand-purple/20 rounded-2xl p-4">
                    <h3 className="font-bold text-slate-900 dark:text-foreground text-sm mb-3">{t('tax.salarySummary')}</h3>
                    <div className="space-y-2">
                        <div className="flex justify-between items-center">
                            <span className="text-muted-foreground dark:text-muted-foreground text-xs">{t('tax.grossAnnualIncome')}</span>
                            <span className="font-extrabold text-slate-900 dark:text-foreground text-base">{fmt(grossSalary)}</span>
                        </div>
                        {(num('variablePay') > 0 || num('annualBonus') > 0) && (
                            <div className="flex justify-between items-center">
                                <span className="text-muted-foreground dark:text-muted-foreground text-xs">{t('tax.variablePayBonus')}</span>
                                <span className="font-semibold text-amber-500 text-sm">{fmt(num('variablePay') + num('annualBonus'))}</span>
                            </div>
                        )}
                        {payrollDeductions.total > 0 && (
                            <div className="flex justify-between items-center">
                                <span className="text-muted-foreground dark:text-muted-foreground text-xs">{t('tax.totalPayrollDeductions')}</span>
                                <span className="font-semibold text-slate-700 dark:text-foreground text-sm">-{fmt(payrollDeductions.total)}</span>
                            </div>
                        )}
                        <div className="flex justify-between items-center">
                            <span className="text-muted-foreground dark:text-muted-foreground text-xs">{t('tax.standardDeduction')}</span>
                            <span className="font-bold text-blue-500 text-sm">-{fmt(regime === 'new' ? newStdDed : 50000)}</span>
                        </div>
                        {(regime === 'new' ? employerNps80CCD2New : employerNps80CCD2Old) > 0 && (
                            <div className="flex justify-between items-center">
                                <span className="text-muted-foreground dark:text-muted-foreground text-xs">{t('tax.employerNps80ccd2Row', 'Employer NPS 80CCD(2)')}</span>
                                <span className="font-bold text-blue-500 text-sm">-{fmt(regime === 'new' ? employerNps80CCD2New : employerNps80CCD2Old)}</span>
                            </div>
                        )}
                        <div className="border-t border-slate-100 dark:border-white/10 pt-2 flex justify-between items-center">
                            <span className="text-slate-700 dark:text-foreground text-xs font-bold">{t('tax.taxableIncome')}</span>
                            <span className="font-extrabold text-brand-purple text-base">{fmt(activeTaxableIncome)}</span>
                        </div>
                    </div>

                    {/* New regime no-tax notice */}
                    {regime === 'new' && newNoTax && grossSalary > 0 && (
                        <div className="mt-3 p-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-700/30 rounded-xl">
                            <p className="text-emerald-700 dark:text-emerald-400 text-xs font-semibold text-center">
                                {t('tax.noTaxPayable')}
                            </p>
                            <p className="text-emerald-600 dark:text-emerald-500 text-[10px] text-center mt-0.5">
                                {t('tax.withinExemptionLimit', { budget: fy === '2026-27' ? '2026' : '2025' })}
                            </p>
                        </div>
                    )}
                </div>

                {/* Old Regime Deductions */}
                {regime === 'old' && (
                    <>
                        {/* HRA Exemption */}
                        <div className="bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-3">
                            <CollapsibleSection title={t('tax.housingBenefits')}>
                                {/* HRA comes from the income details (one field); CTC mode has none there, so it is asked here. */}
                                {inputMode === 'ctc' ? (
                                    <InputRow label={`${t('tax.hraReceived')} (${t('tax.annual')})`} k="hraReceived" value={inputs.hraReceived} onChange={set} />
                                ) : (
                                    <p className="text-muted-foreground text-xs">{t('tax.hraFromIncome', { amount: fmt(hraReceivedAnnual) })}</p>
                                )}
                                <InputRow label={`${t('tax.rentPaid')} (${inputMode === 'monthly' || inputMode === 'payslip' ? t('tax.monthly') : t('tax.annual')})`} k="rentPaid" value={inputs.rentPaid} onChange={set} />
                                <label className="flex items-start gap-2 cursor-pointer">
                                    <input type="checkbox" checked={inputs.isMetro === 'true'} onChange={(e) => set('isMetro', e.target.checked ? 'true' : 'false')} className="w-4 h-4 mt-0.5 flex-shrink-0 accent-brand-purple" />
                                    {/* Rule 279 of the Income-tax Rules 2026 lists 8 cities from tax year 2026-27; before that, 4. */}
                                    <span className="text-slate-600 dark:text-muted-foreground text-xs">{fy === '2026-27' ? t('tax.metroCity8') : t('tax.metroCity4')}</span>
                                </label>
                                <div className="bg-brand-green/10 border border-brand-green/20 rounded-xl p-3 flex justify-between">
                                    <span className="text-brand-green text-xs font-semibold">{t('tax.hraExemption')}</span>
                                    <span className="text-brand-green font-bold text-sm">{fmt(hraExemption)}</span>
                                </div>
                                <InputRow label={t('tax.homeLoanInterest')} k="homeLoan" value={inputs.homeLoan} onChange={set} hint={t('tax.homeLoanHint')} warning={getWarning('homeLoan', inputs.homeLoan, t)} />
                            </CollapsibleSection>
                        </div>

                        {/* Section Deductions */}
                        <div className="bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-1">
                            <h3 className="font-bold text-slate-900 dark:text-foreground text-sm mb-2">{t('tax.deductionsOldRegime')}</h3>
                            <div className="bg-muted rounded-xl p-3 flex justify-between items-center">
                                <span className="text-muted-foreground dark:text-muted-foreground text-xs font-semibold">{t('tax.standardDeduction')}</span>
                                <span className="font-bold text-brand-purple text-sm">{fmt(50000)}</span>
                            </div>

                            <CollapsibleSection title={t('tax.investmentDeductions')}>
                                <InputRow label={t('tax.sec80C')} k="section80C" value={inputs.section80C} onChange={set} hint={t('tax.sec80CHint')} warning={getWarning('section80C', inputs.section80C, t)} />
                                <InputRow label={t('tax.sec80CCD')} k="section80CCD" value={inputs.section80CCD} onChange={set} hint={t('tax.sec80CCDHint')} warning={getWarning('section80CCD', inputs.section80CCD, t)} />
                            </CollapsibleSection>

                            <CollapsibleSection title={t('tax.insuranceMedical')}>
                                <InputRow label={t('tax.sec80D')} k="section80D" value={inputs.section80D} onChange={set} hint={t('tax.sec80DHint')} warning={(() => {
                                    // 80D self-limit is age-aware: ₹25K below 60, ₹50K for senior/super-senior
                                    const lim80D = ageCategory === 'below_60' ? 25000 : 50000;
                                    const v = num('section80D');
                                    return v > lim80D ? t('tax.warningExceeded', { value: fmt(v), label: t('tax.warningLabelSec80D'), limit: fmt(lim80D) }) : undefined;
                                })()} />
                            </CollapsibleSection>

                            <CollapsibleSection title={t('tax.additionalDeductions')}>
                                <InputRow label={t('tax.sec80E')} k="section80E" value={inputs.section80E} onChange={set} hint={t('tax.sec80EHint')} />
                                <InputRow label={t('tax.sec80G')} k="section80G" value={inputs.section80G} onChange={set} hint={t('tax.sec80GHint')} />
                                <InputRow label={`${t('tax.childEducationAllowance')} (${inputMode === 'monthly' || inputMode === 'payslip' ? t('tax.monthly') : t('tax.annual')})`} k="childEducationAllowance" value={inputs.childEducationAllowance} onChange={set} hint={t('tax.childEducationHint')} />
                                <InputRow label={`${t('tax.childHostelAllowance')} (${inputMode === 'monthly' || inputMode === 'payslip' ? t('tax.monthly') : t('tax.annual')})`} k="childHostelAllowance" value={inputs.childHostelAllowance} onChange={set} hint={t('tax.childHostelHint')} />
                            </CollapsibleSection>

                            <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex justify-between items-center">
                                <span className="text-slate-600 dark:text-muted-foreground text-sm font-medium">{t('tax.totalDeductions')}</span>
                                <span className="font-extrabold text-brand-green text-base">-{fmt(oldDeductions)}</span>
                            </div>
                        </div>
                    </>
                )}

                {/* New regime info card */}
                {regime === 'new' && (
                    <div className="bg-brand-purple/5 border border-brand-purple/20 rounded-2xl p-4">
                        <div className="flex gap-3">
                            <Info size={18} className="text-brand-purple flex-shrink-0 mt-0.5" />
                            <div>
                                <p className="text-brand-purple font-semibold text-sm">{t(fy === '2026-27' ? 'tax.newRegimeTY' : 'tax.newRegimeFY', { fy })}</p>
                                <p className="text-muted-foreground dark:text-muted-foreground text-xs mt-1">
                                    {t('tax.newRegimeDesc')}
                                </p>
                                <p className="text-brand-purple text-[10px] mt-1 font-semibold">
                                    {t('tax.newRegimeRebateNote')}
                                </p>
                            </div>
                        </div>
                    </div>
                )}

                {/* ════════ RESULTS ════════ */}
                {grossSalary > 0 && (
                    <>
                        {/* Tax Summary Hero */}
                        <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className={`rounded-3xl p-6 text-white shadow-xl ${activeTotalTax === 0 ? 'bg-gradient-to-br from-emerald-500 to-teal-600' : 'bg-gradient-to-br from-red-500 to-orange-600'}`}
                        >
                            <p className="text-foreground/70 text-xs font-semibold uppercase tracking-wider mb-1">
                                {regime === 'old' ? t('tax.oldRegime') : t('tax.newRegime')} — {t('tax.totalTax')}
                            </p>
                            <h2 className="text-4xl font-extrabold">{activeTotalTax === 0 ? t('tax.nil') : fmt(activeTotalTax)}</h2>
                            <p className="text-foreground/60 text-sm mt-1">
                                {activeTotalTax === 0 ? t('tax.noTaxWithinLimit') : t('tax.annualTaxLiability')}
                            </p>
                            <div className="grid grid-cols-3 gap-3 mt-4">
                                {[
                                    { label: t('tax.monthlyTDS'), value: fmt(monthlyTax) },
                                    { label: t('tax.effRate'), value: `${effectiveRate.toFixed(1)}%` },
                                    { label: t('tax.taxable'), value: fmt(activeTaxableIncome) },
                                ].map((s) => (
                                    <div key={s.label} className="bg-white/10 rounded-xl p-2.5 text-center">
                                        <p className="text-foreground/60 text-[9px] uppercase font-bold tracking-wider mb-0.5">{s.label}</p>
                                        <p className="text-foreground font-bold text-xs">{s.value}</p>
                                    </div>
                                ))}
                            </div>
                        </motion.div>

                        {/* Step-by-Step Breakdown */}
                        <div className="bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-2">
                            <h3 className="font-bold text-slate-900 dark:text-foreground text-sm mb-3">{t('tax.stepByStepBreakdown')}</h3>
                            {[
                                { label: t('tax.grossAnnualIncome'), val: grossSalary, color: 'text-brand-green' },
                                { label: (regime === 'new' && employerNps80CCD2New > 0) ? t('tax.lessStdDedNps', 'Less: Std deduction + employer NPS 80CCD(2)') : `${t('tax.less')}: ${regime === 'new' ? t('tax.standardDeduction') : t('tax.totalDeductions')}`, val: -activeDeductions, color: 'text-blue-400' },
                                { label: t('tax.taxableIncome'), val: activeTaxableIncome, color: 'text-brand-purple', bold: true },
                                { label: t('tax.incomeTaxSlabWise'), val: activeRawTax, color: 'text-muted-foreground' },
                                ...(activeRawTax !== activeAfterRebate ? [{ label: t('tax.lessRebate87A'), val: -(activeRawTax - activeAfterRebate), color: 'text-emerald-500' }] : []),
                                { label: t('tax.incomeTaxAfterRebate'), val: activeAfterRebate, color: 'text-red-400' },
                                ...(activeSurcharge > 0 ? [{ label: t('tax.surcharge'), val: activeSurcharge, color: 'text-amber-500' }] : []),
                                { label: t('tax.healthEducationCess'), val: activeCess, color: 'text-orange-400' },
                                { label: t('tax.finalTaxLiability'), val: activeTotalTax, color: 'text-red-500', bold: true },
                            ].map((row) => (
                                <div key={row.label} className={`flex justify-between items-center py-2 ${row.bold ? 'border-t border-slate-100 dark:border-white/10 mt-1' : ''}`}>
                                    <span className={`text-muted-foreground dark:text-muted-foreground text-xs ${row.bold ? 'font-bold text-slate-700 dark:text-foreground' : ''}`}>{row.label}</span>
                                    <span className={`font-bold text-sm ${row.color}`}>{row.val < 0 ? '-' : ''}{fmt(Math.abs(row.val))}</span>
                                </div>
                            ))}
                        </div>

                        {/* Slab Breakdown */}
                        {activeTaxableIncome > 0 && (
                            <div className="bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-4">
                                <h3 className="font-bold text-slate-900 dark:text-foreground text-sm mb-3">{t('tax.taxSlabComputation')}</h3>
                                <div className="space-y-2">
                                    {activeSlabs.map((slab, i) => {
                                        if (activeTaxableIncome <= slab.min) return null;
                                        const upper = slab.max === Infinity ? activeTaxableIncome : slab.max;
                                        const slabAmount = Math.max(0, Math.min(activeTaxableIncome, upper) - slab.min);
                                        const slabTax = slabAmount * (slab.rate / 100);
                                        return (
                                            <div key={i} className={`p-3 rounded-xl ${slab.rate === 0 ? 'bg-green-50 dark:bg-green-900/10' : slab.rate >= 25 ? 'bg-red-50 dark:bg-red-900/10' : 'bg-muted'}`}>
                                                <div className="flex justify-between items-center">
                                                    <span className="text-xs text-slate-600 dark:text-muted-foreground font-medium">
                                                        {slab.max === Infinity ? `${t('tax.above')} ${fmt(slab.min)}` : `${fmt(slab.min)} – ${fmt(slab.max)}`}
                                                    </span>
                                                    <span className="text-xs font-bold text-slate-800 dark:text-foreground">{slab.rate}%</span>
                                                </div>
                                                <div className="flex justify-between items-center mt-1">
                                                    <span className="text-[10px] text-muted-foreground">{t('tax.on')} {fmt(slabAmount)}</span>
                                                    <span className="text-xs font-bold text-brand-purple">{slab.rate === 0 ? t('tax.nil') : `${t('tax.taxLabel')}: ${fmt(slabTax)}`}</span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Monthly Take-Home */}
                        <div className="bg-brand-green/10 border border-brand-green/20 rounded-2xl p-4">
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="text-brand-green text-xs font-semibold uppercase tracking-wider">{t('tax.monthlyTakeHome')}</p>
                                    <p className="text-3xl font-extrabold text-brand-green mt-1">{fmt(monthlyTakeHome)}</p>
                                </div>
                                <TrendingUp className="w-12 h-12 text-brand-green opacity-30" />
                            </div>
                            <p className="text-brand-green/50 text-[10px] mt-1">
                                {t('tax.netAnnualIncome')} ({fmt(netAnnual)}) ÷ 12
                            </p>
                            {inputMode === 'ctc' && <p className="text-muted-foreground text-[10px] mt-1">{t('tax.ctcSplitAssumption')}</p>}
                            <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t border-brand-green/20">
                                {[
                                    { label: t('tax.monthlyGrossLabel'), value: fmt(grossSalary / 12), color: 'text-brand-green' },
                                    { label: t('tax.monthlyTax'), value: fmt(monthlyTax), color: 'text-red-400' },
                                    { label: t('tax.netAnnualIncome'), value: fmt(netAnnual), color: 'text-brand-green' },
                                    { label: t('tax.effectiveTaxRate'), value: `${effectiveRate.toFixed(1)}%`, color: 'text-brand-purple' },
                                ].map((item) => (
                                    <div key={item.label} className="text-center bg-white/50 dark:bg-white/5 rounded-xl p-2.5">
                                        <p className="text-brand-green/60 text-[9px] uppercase font-bold">{item.label}</p>
                                        <p className={`${item.color} font-bold text-xs mt-0.5`}>{item.value}</p>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Regime Comparison */}
                        <div className="bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-4">
                            <h3 className="font-bold text-slate-900 dark:text-foreground text-sm mb-3">{t('tax.oldVsNewRegime')}</h3>
                            <div className="space-y-2 mb-4">
                                {[
                                    { label: t('tax.oldRegime'), tax: oldTotalTax, better: betterRegime === 'Old' && !bothZero },
                                    { label: t('tax.newRegime'), tax: newTotalTax, better: betterRegime === 'New' && !bothZero },
                                ].map((r) => (
                                    <div key={r.label} className={`flex items-center justify-between p-3 rounded-xl border-2 ${r.better ? 'border-brand-green bg-brand-green/5' : 'border-slate-100 dark:border-slate-700 bg-muted'}`}>
                                        <div className="flex items-center gap-2">
                                            {r.better && <span className="w-5 h-5 rounded-full bg-brand-green flex items-center justify-center text-foreground text-[10px] font-bold">✓</span>}
                                            <span className="text-muted-foreground text-sm font-medium">{r.label}</span>
                                        </div>
                                        <span className={`font-extrabold text-sm ${r.better ? 'text-brand-green' : 'text-slate-700 dark:text-foreground'}`}>
                                            {r.tax === 0 ? t('tax.nil') : fmt(r.tax)}
                                        </span>
                                    </div>
                                ))}
                            </div>

                            {/* Visual Bars */}
                            {!bothZero && (
                                <div className="space-y-2 mb-4">
                                    {[
                                        { tax: oldTotalTax, better: betterRegime === 'Old' },
                                        { tax: newTotalTax, better: betterRegime === 'New' },
                                    ].map((bar, i) => (
                                        <div key={i} className="h-5 bg-slate-100 dark:bg-card border-border rounded-full overflow-hidden">
                                            <motion.div
                                                initial={{ width: 0 }}
                                                animate={{ width: `${Math.max((bar.tax / maxTax) * 100, 3)}%` }}
                                                transition={{ duration: 0.6, delay: i * 0.1 }}
                                                className={`h-full rounded-full ${bar.better ? 'bg-brand-green' : 'bg-red-400'}`}
                                            />
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Recommendation */}
                            <div className={`p-4 rounded-xl text-center ${bothZero ? 'bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-200 dark:border-emerald-700/30' : 'bg-brand-green/10 border border-brand-green/20'}`}>
                                <p className="text-xs text-muted-foreground dark:text-muted-foreground mb-1">{t('tax.recommendedRegime')}</p>
                                {bothZero ? (
                                    <>
                                        <p className="font-extrabold text-lg text-emerald-600 dark:text-emerald-400">{t('tax.noTaxDue')}</p>
                                        <p className="text-emerald-600/80 text-xs mt-1">{t('tax.incomeWithinExemption')}</p>
                                    </>
                                ) : (
                                    <>
                                        <p className="font-extrabold text-lg text-brand-green">{betterRegime === 'Old' ? t('tax.oldRegime', 'Old Regime') : t('tax.newRegime', 'New Regime')}</p>
                                        <p className="text-brand-green text-xs mt-1">{t('tax.estimatedTaxSaving')}: {fmt(saving)}</p>
                                        {regimeExplanation && (
                                            <p className="text-muted-foreground dark:text-muted-foreground text-[10px] mt-2 leading-relaxed text-left">{regimeExplanation}</p>
                                        )}
                                    </>
                                )}
                            </div>

                            {/* Break-even deductions — "is collecting proofs worth it?" */}
                            {!bothZero && grossSalary > 0 && (
                                <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-900/10 border border-sky-200 dark:border-sky-700/30">
                                    <p className="text-[10px] uppercase font-bold tracking-wider text-sky-700 dark:text-sky-400 mb-1">{t('tax.breakEvenTitle', 'Regime break-even point')}</p>
                                    <p className="text-xs text-sky-800 dark:text-sky-300 leading-relaxed">
                                        {breakEvenDeductions === null
                                            ? t('tax.breakEvenNever', 'At your income, the New regime stays cheaper no matter how many deductions you claim — skip the proof collection.')
                                            : breakEvenDeductions === 0
                                                ? t('tax.breakEvenAlways', 'At your income, the Old regime is cheaper even with zero deductions.')
                                                : t('tax.breakEvenAt', 'Old regime beats New only if your total deductions (₹50K standard deduction + HRA + 80C + 80D + home-loan interest…) exceed {{amount}}. You currently have {{current}}.', { amount: fmt(breakEvenDeductions), current: fmt(oldDeductions) })}
                                    </p>
                                </div>
                            )}

                            {/* ₹12L marginal-relief zone callout (new regime) */}
                            {inReliefZone && (
                                <div className="p-3.5 rounded-xl bg-violet-50 dark:bg-violet-900/10 border border-violet-200 dark:border-violet-700/30">
                                    <p className="text-[10px] uppercase font-bold tracking-wider text-violet-700 dark:text-violet-400 mb-1">{t('tax.marginalReliefTitle', '₹12L marginal relief is protecting you')}</p>
                                    <p className="text-xs text-violet-800 dark:text-violet-300 leading-relaxed">
                                        {t('tax.marginalReliefBody', 'Your new-regime taxable income is {{excess}} above the ₹12L rebate limit, so Section 87A marginal relief caps your tax at {{capped}} instead of the full slab tax of {{full}} — a saving of {{saved}} (plus cess).', {
                                            excess: fmt(newTaxableIncome - 1200000),
                                            capped: fmt(newAfterRebate),
                                            full: fmt(newRawTax),
                                            saved: fmt(reliefSaved),
                                        })}
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* Tax-Saving Suggestions */}
                        {tips.length > 0 && (
                            <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-700/40 rounded-2xl p-4">
                                <div className="flex items-center gap-2 mb-3">
                                    <Lightbulb size={16} className="text-amber-600" />
                                    <h3 className="font-bold text-amber-800 dark:text-amber-400 text-sm">{t('tax.taxSavingSuggestions')}</h3>
                                </div>
                                <div className="space-y-2">
                                    {tips.map((tip, i) => (
                                        <p key={i} className="text-amber-700 dark:text-amber-300 text-xs leading-relaxed flex gap-2">
                                            <span className="text-amber-500 font-bold flex-shrink-0">{i + 1}.</span>{tip}
                                        </p>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Download PDF + Excel */}
                        <div className="grid grid-cols-2 gap-2">
                            <motion.button whileTap={{ scale: 0.97 }} onClick={handleDownloadPDF} className="flex items-center justify-center gap-2 py-4 rounded-2xl bg-brand-purple text-white font-bold shadow-lg shadow-brand-purple/30">
                                <Download size={18} /> PDF
                            </motion.button>
                            <motion.button whileTap={{ scale: 0.97 }} onClick={handleDownloadExcel} className="flex items-center justify-center gap-2 py-4 rounded-2xl bg-brand-green text-white font-bold shadow-lg shadow-brand-green/30">
                                <Download size={18} /> Excel
                            </motion.button>
                        </div>
                    </>
                )}

                

                <DisclaimerComponent module="tax" />
            </div>
        </div>
    );
}
