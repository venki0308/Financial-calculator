/**
 * GoldLoanCalculator.tsx — FinCalix Gold Loan Calculator
 *
 * Implements RBI Master Directions on Gold Loans (June 2025, effective April 1, 2026):
 *   - Tiered LTV: ≤ ₹2.5L → 85% | ₹2.5L–₹5L → 80% | > ₹5L → 75%
 *   - Bullet repayment max tenure: 12 months
 *   - Loans ≤ ₹2.5L: no credit check required
 *
 * Two modes:
 *   - By Gold Weight: enter weight + purity → see eligible loan
 *   - By Loan Amount: enter required loan → see grams of gold needed
 *
 * No bank/NBFC names. No live price API. No data transmission.
 */

import { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Download, ChevronDown, ChevronUp, Lightbulb, Info, Save, Check, Share2, Gem, Coins, ShieldCheck, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import { Pie } from 'react-chartjs-2';
import { useAppColors } from '../theme/useAppColors';
import { lightColors } from '../theme/colors';
import NumberInput from '../components/NumberInput';
import LoanTrackerCard from '../components/LoanTrackerCard';
import { TrackerFullSection, scrollToId } from '../components/TrackerStartCard';
import { useLoanPrefill } from '../hooks/useLoanPrefill';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';
import DisclaimerComponent from '../components/DisclaimerComponent';
import CibilBadge from '../components/CibilBadge';
import CibilAdvisoryCard from '../components/CibilAdvisoryCard';
import LiveLoanStatus from '../components/LiveLoanStatus';
import SaveNameDialog from '../components/SaveNameDialog';
import type { LoanProfile } from '../utils/loanStatusEngine';
import { calculateReducingEMI, formatINR, formatINRShort, goldLoanMaxLoan, goldValueForLoan } from '../utils/calculations';
import { exportToPDF, exportToExcel, getEnglishT, type ExportConfig } from '../utils/exportReport';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { nativeShare } from '../utils/nativeShare';
import { saveLoan as saveLoanToStorage, generateLoanId, type SavedLoan } from '../utils/loanStorage';
import { todayStr } from '../utils/dateUtils';
import { useCibil } from '../context/CibilContext';
import { useLiveStatusStore } from '../store/useLiveStatusStore';
import { useLiveDefault, useLiveRates } from '../hooks/useLiveRates';
import { formatDateUI } from '../utils/uiLocale';

ChartJS.register(ArcElement, Tooltip, Legend);

// ─── Constants ───────────────────────────────────────────────────────────────

type Purity = '24K' | '22K' | '20K' | '18K';
type Mode = 'byWeight' | 'byAmount';
type RepaymentMode = 'emi' | 'bullet' | 'interestOnly';

const PURITY_FACTOR: Record<Purity, number> = {
    '24K': 1.000,
    '22K': 0.916,
    '20K': 0.833,
    '18K': 0.750,
};

const PURITY_OPTIONS: { id: Purity; label: string; factorText: string }[] = [
    { id: '24K', label: '24K', factorText: '100%' },
    { id: '22K', label: '22K', factorText: '91.6%' },
    { id: '20K', label: '20K', factorText: '83.3%' },
    { id: '18K', label: '18K', factorText: '75.0%' },
];

// Default 24K rate (₹/g): the IBJA 999 rate in public/config.json → rates.gold (remote when online,
// built-in offline), shown with its date under the input. Banks value pledged gold at IBJA rates, not retail.

// RBI 2026 tier thresholds (in ₹) — effective April 1, 2026
const TIER_85_MAX = 250000;   // ≤ ₹2.5L → 85% LTV, no credit check required
const TIER_80_MAX = 500000;   // ₹2.5L–₹5L → 80% LTV
// > ₹5L → 75% LTV

// Bullet repayment max tenure per RBI Master Directions 2026
const BULLET_MAX_MONTHS = 12;
// EMI repayment max tenure (industry standard, no RBI cap for EMI loans)
const EMI_MAX_MONTHS = 36;

// ─── Input limits for the loan amount (how far the field goes, not what any lender offers) ──
const MIN_LOAN_AMOUNT = 1500;
const MAX_LOAN_AMOUNT = 15000000;       // ₹1.5 Cr

// Per RBI 2026: max 1 kg jewellery + 50g coins per borrower
const MIN_GOLD_WEIGHT = 1;
const MAX_GOLD_WEIGHT = 1000;            // 1 kg jewellery cap

// Input limits for the interest-rate field. The user types the rate their lender offered, so the
// range is wide and says nothing about what lenders charge.
const MIN_INTEREST_RATE = 1;
const MAX_INTEREST_RATE = 36;

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * RBI tiered LTV (shared with the website: src/utils/calculations.ts goldLoanMaxLoan). The cap
 * depends on the loan's own size, so near ₹2.5L / ₹5L a loan of exactly the limit stays allowed
 * when 85% / 80% of the value would cross it. `ltv` is the cap that applies to the loan.
 */
const computeTieredLTV = goldLoanMaxLoan;

interface BulletResult {
    monthlyInterest: number;
    totalInterest: number;
    totalPayment: number;
    finalMonthPayment: number;
    schedule: { month: number; openingBalance: number; payment: number; principal: number; interest: number; closingBalance: number }[];
}

/**
 * Bullet / interest-only repayment: borrower pays only interest each month
 * and the full principal at the end of the tenure.
 */
function computeBullet(principal: number, annualRate: number, months: number): BulletResult {
    if (principal <= 0 || months <= 0 || annualRate < 0) {
        return { monthlyInterest: 0, totalInterest: 0, totalPayment: 0, finalMonthPayment: 0, schedule: [] };
    }
    const monthlyInterest = Math.round(principal * (annualRate / 12 / 100));
    const totalInterest = monthlyInterest * months;
    const totalPayment = principal + totalInterest;
    const finalMonthPayment = monthlyInterest + principal;

    const schedule = [];
    for (let m = 1; m <= months; m++) {
        const isLast = m === months;
        schedule.push({
            month: m,
            openingBalance: principal,
            payment: isLast ? finalMonthPayment : monthlyInterest,
            principal: isLast ? principal : 0,
            interest: monthlyInterest,
            closingBalance: isLast ? 0 : principal,
        });
    }
    return { monthlyInterest, totalInterest, totalPayment, finalMonthPayment, schedule };
}

/**
 * True bullet repayment: nothing is paid monthly; principal + accrued interest
 * (compounded monthly, as banks apply it) are settled in one shot at maturity.
 */
function computeTrueBullet(principal: number, annualRate: number, months: number): BulletResult {
    if (principal <= 0 || months <= 0 || annualRate < 0) {
        return { monthlyInterest: 0, totalInterest: 0, totalPayment: 0, finalMonthPayment: 0, schedule: [] };
    }
    const r = annualRate / 12 / 100;
    const schedule = [];
    let balance = principal;
    for (let m = 1; m <= months; m++) {
        const interest = Math.round(balance * r);
        const isLast = m === months;
        const closing = balance + interest;
        schedule.push({
            month: m,
            openingBalance: balance,
            payment: isLast ? closing : 0,
            principal: isLast ? principal : 0,
            interest,
            closingBalance: isLast ? 0 : closing,
        });
        balance = closing;
    }
    const totalPayment = balance;
    const totalInterest = totalPayment - principal;
    return { monthlyInterest: 0, totalInterest, totalPayment, finalMonthPayment: totalPayment, schedule };
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function GoldLoanCalculator() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const c = useAppColors();
    useTrackCalculator();
    const { addHistory, addSaved, removeSaved, savedCalculations } = useCalculatorStore();
    const { profile: cibilProfile } = useCibil();
    const addLiveProfile = useLiveStatusStore(s => s.addProfile);


    // ── State ──
    // Defaults chosen to (a) reflect typical Indian household pledges (~50g 22K
    // jewellery → ₹6L gold value → ~₹4.8L loan at 80% LTV) and (b) land in the
    // > ₹2.5L tier so first-time users see the CIBIL badge + tiered LTV in
    // action. ₹3L loan-amount default in Mode B does the same.
    // A saved loan opened from My Loans (or Back from it): ?loan=<id> opens "by loan amount" with the
    // saved amount, rate and tenure, so the figures stay the loan's own whatever today's gold price is.
    const prefill = useLoanPrefill();
    const [mode, setMode] = useState<Mode>(prefill ? 'byAmount' : 'byWeight');
    const [goldWeight, setGoldWeight] = useState(50);
    const [purity, setPurity] = useState<Purity>('22K');
    const liveRates = useLiveRates();
    const [goldRate24K, setGoldRate24K] = useLiveDefault(liveRates.gold.rate24k);
    const goldRateDate = formatDateUI(liveRates.gold.date, { day: 'numeric', month: 'short', year: 'numeric' });
    const [loanAmountNeeded, setLoanAmountNeeded] = useState(prefill?.loanAmount ?? 300000);
    const [interestRate, setInterestRate] = useState(prefill?.annualRate ?? 11.0);
    const [tenureMonths, setTenureMonths] = useState(prefill?.tenureMonths ?? 12);
    const [repaymentMode, setRepaymentMode] = useState<RepaymentMode>('emi');

    // Live loan tracker (EMI mode only — bullet/interest-only have no
    // amortising schedule for the live engine to track).
    // Empty by default so the LiveLoanStatus widget stays hidden until the
    // user actually has a disbursement date in mind.
    const [loanStartDate, setLoanStartDate] = useState(prefill?.disbursementDate ?? '');
    const [emiDueDay, setEmiDueDay] = useState(prefill?.emiDueDay ?? 5);

    // Charges (collapsible)
    const [showCharges, setShowCharges] = useState(false);
    // Lender fees: no starting figures (owner, G2-37); the user types the fees in their loan offer.
    const [processingFeePct, setProcessingFeePct] = useState(0);
    const [valuationCharges, setValuationCharges] = useState(0);
    const [storageMonthly, setStorageMonthly] = useState(0);

    // UI toggles
    const [showAmort, setShowAmort] = useState(false);
    const [showRBIRules, setShowRBIRules] = useState(false);
    const [showSensitivity, setShowSensitivity] = useState(true);
    const [calculated, setCalculated] = useState(!!prefill);
    const [loanSaved, setLoanSaved] = useState(false);
    const [showNameDialog, setShowNameDialog] = useState(false);

    const chartRef = useRef<any>(null);

    // The interest rate is typed by the user (a saved loan opens with its own rate); nothing fills it in from a score.

    // ── Cap bullet/interest-only tenure at 12 months ──
    useEffect(() => {
        if ((repaymentMode === 'bullet' || repaymentMode === 'interestOnly') && tenureMonths > BULLET_MAX_MONTHS) {
            setTenureMonths(BULLET_MAX_MONTHS);
        }
    }, [repaymentMode, tenureMonths]);

    const purityFactor = PURITY_FACTOR[purity];

    // ── Computed values ──

    /**
     * Bullet loans: RBI counts the amount payable at maturity as the loan, for the LTV limit and for the
     * tier (Lending Against Gold and Silver Collateral Directions, 2025, Para 19 and its footnote 3:
     * "In case of Bullet repayment loans, the loan amount shall be the total amount payable at maturity").
     * So the largest bullet loan is the largest principal whose amount at maturity (the same monthly
     * compounding as computeTrueBullet) stays within the limit for that maturity amount.
     */
    const isBullet = repaymentMode === 'bullet';
    const bulletMonths = Math.min(tenureMonths, BULLET_MAX_MONTHS);
    const dueAtMaturity = (p: number) => computeTrueBullet(p, interestRate, bulletMonths).totalPayment;
    const maxBulletPrincipal = (maturityCap: number) => {
        if (!(maturityCap > 0)) return 0;
        let p = Math.floor(maturityCap / Math.pow(1 + interestRate / 1200, bulletMonths));
        while (p > 0 && dueAtMaturity(p) > maturityCap) p--;
        while (dueAtMaturity(p + 1) <= maturityCap) p++;
        return p;
    };

    /** Gold market value based on inputs (mode A primary, mode B reverse) */
    const goldValue = useMemo(() => {
        if (mode === 'byWeight') {
            return Math.round(goldWeight * goldRate24K * purityFactor);
        }
        // Mode B: the smallest gold value on which RBI allows the loan the user needs (the cap of the
        // loan's own tier; shared with the website). Bullet: the loan is the amount at maturity.
        return goldValueForLoan(isBullet ? dueAtMaturity(loanAmountNeeded) : loanAmountNeeded);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode, goldWeight, goldRate24K, purityFactor, loanAmountNeeded, isBullet, interestRate, bulletMonths]);

    /** RBI 2026 tier outcome; for a bullet loan, the tier of the amount at maturity and the largest principal under it */
    const tierResult = useMemo(() => {
        const cap = computeTieredLTV(goldValue);
        return isBullet ? { ltv: cap.ltv, maxLoan: maxBulletPrincipal(cap.maxLoan) } : cap;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [goldValue, isBullet, interestRate, bulletMonths]);

    /** Final loan amount: in mode A use max eligible; in mode B use what user needs */
    const loanAmount = useMemo(() => {
        if (mode === 'byWeight') return tierResult.maxLoan;
        return loanAmountNeeded;
    }, [mode, tierResult.maxLoan, loanAmountNeeded]);

    /** Mode B only: how many grams of gold the user needs to pledge */
    const requiredGoldGrams = useMemo(() => {
        if (mode !== 'byAmount' || goldRate24K <= 0 || purityFactor <= 0) return 0;
        return Math.ceil(goldValue / (goldRate24K * purityFactor) * 100) / 100;
    }, [mode, goldValue, goldRate24K, purityFactor]);

    /** EMI calculation (used for EMI mode + comparison) */
    const emiResult = useMemo(() => {
        if (loanAmount <= 0 || interestRate <= 0 || tenureMonths <= 0) return null;
        return calculateReducingEMI(loanAmount, interestRate, tenureMonths);
    }, [loanAmount, interestRate, tenureMonths]);

    /** Interest-only calculation (interest-only mode + the EMI-vs-bullet comparison) */
    const bulletResult = useMemo(() => {
        const cappedMonths = Math.min(tenureMonths, BULLET_MAX_MONTHS);
        return computeBullet(loanAmount, interestRate, cappedMonths);
    }, [loanAmount, interestRate, tenureMonths]);

    /** True bullet: zero monthly outflow, principal + compounded interest at maturity */
    const trueBulletResult = useMemo(() => {
        const cappedMonths = Math.min(tenureMonths, BULLET_MAX_MONTHS);
        return computeTrueBullet(loanAmount, interestRate, cappedMonths);
    }, [loanAmount, interestRate, tenureMonths]);

    /** Result for whichever non-EMI mode is selected */
    const modeResult = repaymentMode === 'bullet' ? trueBulletResult : bulletResult;
    /**
     * What the EMI comparison sets EMI against: the mode the user picked when it is Bullet, else Interest
     * Only. Each figure carries its own mode's name (Bullet = nothing monthly, all at the end; Interest
     * Only = the month's interest every month, the loan at the end).
     */
    const otherIsBullet = repaymentMode === 'bullet';
    const otherResult = otherIsBullet ? trueBulletResult : bulletResult;
    const otherLabel = otherIsBullet ? t('goldLoan.modeBullet') : t('goldLoan.modeInterestOnly');
    const modeName = (rm: RepaymentMode) => rm === 'emi' ? t('goldLoan.modeEmi') : rm === 'bullet' ? t('goldLoan.modeBullet') : t('goldLoan.modeInterestOnly');

    /** Active result based on selected repayment mode */
    const activeResult = useMemo(() => {
        if (repaymentMode === 'emi') {
            return {
                isEmi: true,
                monthly: emiResult?.emi || 0,
                totalInterest: emiResult?.totalInterest || 0,
                totalPayment: emiResult?.totalPayment || 0,
                schedule: emiResult?.schedule || [],
            };
        }
        return {
            isEmi: false,
            monthly: modeResult.monthlyInterest,
            totalInterest: modeResult.totalInterest,
            totalPayment: modeResult.totalPayment,
            schedule: modeResult.schedule,
        };
    }, [repaymentMode, emiResult, modeResult]);

    /**
     * LiveLoanStatus profile (EMI mode only). Bullet/Interest-Only loans
     * have no amortising schedule, so the live engine cannot track them —
     * for those modes the snapshot in the results card is the source of
     * truth and we hide the LiveLoanStatus widget.
     */
    const loanProfile = useMemo<LoanProfile | null>(() => {
        if (repaymentMode !== 'emi') return null;
        if (!loanStartDate || !emiResult || emiResult.emi <= 0) return null;
        return {
            loanAmount,
            annualRate: interestRate,
            tenureMonths,
            emiAmount: emiResult.emi,
            disbursementDate: loanStartDate,
            emiDueDay,
            loanType: 'fixed',
        };
    }, [repaymentMode, loanStartDate, emiDueDay, loanAmount, interestRate, tenureMonths, emiResult]);

    /** Gold rate sensitivity table */
    const sensitivity = useMemo(() => {
        const deltas = [-10, -5, 0, 5, 10];
        return deltas.map(d => {
            const rate = Math.round(goldRate24K * (1 + d / 100));
            const value = Math.round((mode === 'byWeight' ? goldWeight : requiredGoldGrams) * rate * purityFactor);
            const tier = computeTieredLTV(value);
            // Bullet: the largest principal whose amount at maturity fits the limit (RBI footnote 3)
            return { delta: d, rate, value, ltv: tier.ltv, maxLoan: isBullet ? maxBulletPrincipal(tier.maxLoan) : tier.maxLoan, isCurrent: d === 0 };
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [goldRate24K, mode, goldWeight, requiredGoldGrams, purityFactor, isBullet, interestRate, bulletMonths]);

    /** Charges & true cost */
    const charges = useMemo(() => {
        const procFee = Math.round(loanAmount * (processingFeePct / 100));
        const storage = storageMonthly * tenureMonths;
        const totalExtra = procFee + valuationCharges + storage;
        const trueCost = activeResult.totalInterest + totalExtra;
        return { procFee, valuation: valuationCharges, storage, totalExtra, trueCost };
    }, [loanAmount, processingFeePct, valuationCharges, storageMonthly, tenureMonths, activeResult.totalInterest]);

    /** Smart insight — picks the most relevant message based on inputs */
    const smartInsight = useMemo(() => {
        if (loanAmount <= 0) return null;
        if (loanAmount <= TIER_85_MAX) {
            return { key: 'insightNoCheck', vars: { amount: formatINR(loanAmount) } };
        }
        if (purity === '18K') {
            return { key: 'insightLowPurity', vars: {} };
        }
        if (loanAmount > TIER_85_MAX && loanAmount < TIER_85_MAX + 30000) {
            const delta = loanAmount - TIER_85_MAX + 1;
            return { key: 'insightThreshold85', vars: { delta: formatINR(delta) } };
        }
        if (loanAmount > TIER_80_MAX && loanAmount < TIER_80_MAX + 50000) {
            const delta = loanAmount - TIER_80_MAX + 1;
            return { key: 'insightThreshold80', vars: { delta: formatINR(delta) } };
        }
        if (repaymentMode === 'bullet' || repaymentMode === 'interestOnly') {
            return { key: 'insightBulletCashFlow', vars: { monthly: formatINR(modeResult.monthlyInterest), final: formatINR(modeResult.finalMonthPayment) } };
        }
        return { key: 'insightEmiSteady', vars: { emi: formatINR(emiResult?.emi || 0) } };
    }, [loanAmount, purity, repaymentMode, modeResult.monthlyInterest, modeResult.finalMonthPayment, emiResult?.emi]);

    /** Pie chart data: principal vs interest */
    const chartData = useMemo(() => ({
        labels: [t('goldLoan.principalLabel'), t('goldLoan.interestLabel')],
        datasets: [{
            data: [loanAmount, activeResult.totalInterest],
            backgroundColor: [c.chartPrincipal, c.chartInterest],
            borderColor: [c.card, c.card],
            borderWidth: 2,
        }],
    }), [loanAmount, activeResult.totalInterest, t, c.chartPrincipal, c.chartInterest, c.card]);

    /** LTV risk: lower (up to 75%), moderate (80%), higher (85%). */
    const ltvRiskColor = tierResult.ltv >= 85 ? c.danger : tierResult.ltv >= 80 ? c.warning : c.success;

    // ── Handlers ──

    // Every input of the current mode, with the mode itself: what history and Save store, and what
    // reopening a saved item (?saved=<id>) puts back. Keys stay stable; older saves are read below.
    const savedInputs = useMemo<Record<string, unknown>>(() => ({
        mode,
        ...(mode === 'byWeight' ? { goldWeight } : { loanAmountNeeded }),
        purity, goldRate24K, repaymentMode, interestRate, tenureMonths, processingFeePct, valuationCharges, storageMonthly,
    }), [mode, goldWeight, loanAmountNeeded, purity, goldRate24K, repaymentMode, interestRate, tenureMonths, processingFeePct, valuationCharges, storageMonthly]);
    /** The headline as on the screen: the EMI, the month's interest, or (Bullet) the amount due at the end. */
    const headlineKey = activeResult.isEmi ? 'goldLoan.monthlyEmi' : repaymentMode === 'bullet' ? 'goldLoan.dueAtEnd' : 'goldLoan.monthlyInterest';
    const headlineValue = repaymentMode === 'bullet' ? activeResult.totalPayment : activeResult.monthly;
    const savedLabels: Record<string, string> = {
        primary: headlineKey, goldWeight: 'goldLoan.weight', loanAmountNeeded: 'goldLoan.loanNeeded', purity: 'goldLoan.purity',
        goldRate24K: 'goldLoan.goldRate24K', interestRate: 'goldLoan.rate', tenureMonths: 'saved.label.months',
        processingFeePct: 'goldLoan.processingFeePct', valuationCharges: 'goldLoan.valuationCharges', storageMonthly: 'goldLoan.storageMonthly',
        goldValue: 'goldLoan.goldValue', requiredGold: 'goldLoan.requiredGold', loanAmount: 'goldLoan.loanAmount',
        totalInterest: 'goldLoan.totalInterest', totalPayment: 'goldLoan.totalPayment',
    };
    const savedUnits: Record<string, 'inr' | 'pct' | 'number'> = {
        goldWeight: 'number', interestRate: 'pct', tenureMonths: 'number', processingFeePct: 'pct', requiredGold: 'number',
        goldRate24K: 'inr', valuationCharges: 'inr', storageMonthly: 'inr', loanAmountNeeded: 'inr',
    };
    const savedResults = {
        primary: headlineValue, goldValue, ...(mode === 'byAmount' ? { requiredGold: requiredGoldGrams } : {}),
        loanAmount, totalInterest: activeResult.totalInterest, totalPayment: activeResult.totalPayment,
    };

    useSavedPrefill('gold-loan', (v) => {
        setMode(v.mode === 'byAmount' ? 'byAmount' : 'byWeight');
        setGoldWeight(savedNumber(v.goldWeight, goldWeight));
        setLoanAmountNeeded(savedNumber(v.loanAmountNeeded, loanAmountNeeded));
        if (v.purity === '24K' || v.purity === '22K' || v.purity === '20K' || v.purity === '18K') setPurity(v.purity);
        if (typeof v.goldRate24K === 'number' && v.goldRate24K > 0) setGoldRate24K(v.goldRate24K);
        if (v.repaymentMode === 'emi' || v.repaymentMode === 'bullet' || v.repaymentMode === 'interestOnly') setRepaymentMode(v.repaymentMode);
        setInterestRate(savedNumber(v.interestRate, interestRate));
        setTenureMonths(savedNumber(v.tenureMonths, tenureMonths));
        setProcessingFeePct(savedNumber(v.processingFeePct, processingFeePct));
        setValuationCharges(savedNumber(v.valuationCharges, valuationCharges));
        setStorageMonthly(savedNumber(v.storageMonthly, storageMonthly));
        setCalculated(true);
    });

    // "Saved" means a saved item with exactly these inputs; any change offers Save again.
    const matchingSaved = useMemo(() => savedCalculations.find((s) =>
        (s.calculatorId === 'gold-loan' || s.calculatorType === 'Gold Loan Calculator') && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);

    const entry = (id: string) => ({
        id, calculatorId: 'gold-loan', calculatorType: 'Gold Loan Calculator', timestamp: Date.now(),
        inputValues: savedInputs, resultValues: savedResults, labels: savedLabels, units: savedUnits,
    });
    const handleCalculate = () => {
        setCalculated(true);
        addHistory(entry(`GoldLoan-${Date.now()}`));
    };
    const handleSaveCalc = () => addSaved(entry(`GoldLoan-Save-${Date.now()}`));

    const handleShare = async () => {
        const lines = [
            `🥇 ${t('goldLoan.title')}`,
            ``,
            // In "By Loan Amount" the weight field is not used: the gold needed is what is shared.
            mode === 'byWeight'
                ? `${t('goldLoan.weight')}: ${goldWeight} ${t('loanUi.gramShort', 'g')} (${purity})`
                : `${t('goldLoan.requiredGold')}: ${requiredGoldGrams} ${t('loanUi.gramShort', 'g')} (${purity})`,
            `${t('goldLoan.goldValue')}: ${formatINR(goldValue)}`,
            `${t('goldLoan.applicableLTV')}: ${tierResult.ltv}%`,
            `${t('goldLoan.loanAmount')}: ${formatINR(loanAmount)}`,
            `${t('goldLoan.rate')}: ${interestRate}%`,
            `${t('goldLoan.tenure')}: ${tenureMonths} ${t('goldLoan.months')}`,
            ``,
            `${t(headlineKey)}: ${formatINR(headlineValue)}`,
            `${t('goldLoan.totalInterest')}: ${formatINR(activeResult.totalInterest)}`,
            `${t('goldLoan.totalPayment')}: ${formatINR(activeResult.totalPayment)}`,
            ``,
            `${t('goldLoan.calculatedWith')}`,
        ];
        await nativeShare(`${t('goldLoan.title')} — FinCalix`, lines.join('\n'));
    };

    /**
     * Save the calculation to My Loans tracker.
     *
     * Two save paths depending on repayment mode:
     *
     * - **EMI mode** → save to BOTH loanStorage (so it gets the full
     *   amortising live engine: principal outstanding, EMIs paid, next
     *   EMI date, foreclosure simulator) AND useLiveStatusStore (so the
     *   MyLoans page can render gold-specific metrics like weight, purity,
     *   tier LTV via the new gold-loan branch).
     *
     * - **Bullet / Interest-Only mode** → save ONLY to useLiveStatusStore
     *   as a snapshot tracker. The amortising live engine assumes
     *   `emiAmount = principal+interest` style payments and produces
     *   garbage outstanding/EMIs-paid for bullet loans. The MyLoans gold-loan
     *   branch handles bullet snapshots correctly.
     *
     * The nickName drops the gram count for Mode B (where the user entered
     * loan amount, not weight) and uses the loan amount instead.
     */
    // My Loans needs the date the loan started (never today as a guess: a plan being explored is not a
    // running loan). Without a date the screen asks for it, or offers Save Calculation.
    const startDateOk = !!loanStartDate && loanStartDate <= todayStr();
    const handleSaveToMyLoans = (customName: string) => {
        if (!startDateOk) return;
        const id = generateLoanId();
        const nick = customName;

        // Always save the rich gold-specific snapshot to the live profile
        // store so MyLoans can show purity, weight, gold value and tier LTV.
        const profileData = {
            // Standard loan fields (for the live engine in EMI mode)
            loanAmount,
            annualRate: interestRate,
            tenureMonths,
            emiAmount: activeResult.monthly,
            disbursementDate: loanStartDate,
            emiDueDay,
            loanType: 'fixed',
            // Gold-specific fields used by MyLoans' gold branch
            isGoldLoan: true,
            repaymentMode,                 // 'emi' | 'bullet' | 'interestOnly'
            goldWeight: mode === 'byWeight' ? goldWeight : requiredGoldGrams,
            purity,
            goldValue,
            tierLtv: tierResult.ltv,
            goldRate24K,
            // Pre-computed totals (so the snapshot path doesn't need to
            // re-run any engine for bullet mode)
            totalInterest: activeResult.totalInterest,
            totalPayment: activeResult.totalPayment,
            monthlyPayment: activeResult.monthly,
            // Bullet / Interest Only: what is paid at the end (Bullet: loan + all the interest;
            // Interest Only: the loan + the last month's interest). EMI: the last EMI.
            finalPayment: repaymentMode === 'emi' ? (emiResult?.schedule?.[emiResult.schedule.length - 1]?.emi ?? activeResult.monthly) : modeResult.finalMonthPayment,
            startDate: loanStartDate,
        };
        addLiveProfile({
            id,
            name: nick,
            calculatorType: 'Gold Loan',
            profileData,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });

        // Additionally for EMI mode, also save to loanStorage so it's part
        // of the EMI portfolio summary at the top of MyLoans (total
        // outstanding, monthly burden) and can use the full amortising
        // engine on the LoanDetail page. Use the user-supplied start date
        // and EMI due day so the live tracker math is accurate — these
        // were previously hardcoded to today/5, which broke "EMIs paid"
        // and "Next EMI date" for any loan that didn't start today.
        if (repaymentMode === 'emi') {
            const loan: SavedLoan = {
                id,
                nickName: nick,
                loanType: 'gold_loan',
                lenderName: '',
                loanAmount,
                interestRate,
                tenureMonths,
                emiAmount: activeResult.monthly,
                rateType: 'fixed',
                disbursementDate: loanStartDate,
                emiDueDay,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                isActive: true,
            };
            saveLoanToStorage(loan);
        }
        setLoanSaved(true);
    };

    const buildExportConfig = (): ExportConfig => {
        const te = getEnglishT();
        const tag = todayStr();
        const teMode = (rm: RepaymentMode) => rm === 'emi' ? te('goldLoan.modeEmi', 'EMI') : rm === 'bullet' ? te('goldLoan.modeBullet', 'Bullet') : te('goldLoan.modeInterestOnly', 'Interest Only');
        // The gold in the report is the gold this loan uses: the weight typed in, or (By Loan Amount)
        // the gold needed; the hidden weight field is not printed.
        const gramsUsed = mode === 'byWeight' ? goldWeight : requiredGoldGrams;
        const inputs: { label: string; value: string }[] = [
            { label: te('goldLoan.mode', 'Mode'), value: mode === 'byWeight' ? te('goldLoan.byWeight', 'By Gold Weight') : te('goldLoan.byAmount', 'By Loan Amount') },
            ...(mode === 'byWeight' ? [{ label: te('goldLoan.weight', 'Gold Weight'), value: `${goldWeight} g` }] : []),
            { label: te('goldLoan.purity', 'Purity'), value: `${purity} (${PURITY_OPTIONS.find(p => p.id === purity)?.factorText})` },
            { label: te('goldLoan.goldRate24K', 'Gold Rate (24K)'), value: `${formatINR(goldRate24K)} / g` },
            { label: te('goldLoan.repaymentMode', 'Repayment Mode'), value: teMode(repaymentMode) },
            { label: te('goldLoan.rate', 'Interest Rate'), value: `${interestRate}% p.a.` },
            { label: te('goldLoan.tenure', 'Tenure'), value: `${tenureMonths} ${te('goldLoan.months', 'months')}` },
        ];
        if (mode === 'byAmount') {
            inputs.splice(1, 0, { label: te('goldLoan.loanNeeded', 'Loan Needed'), value: formatINR(loanAmountNeeded) });
            inputs.splice(2, 0, { label: te('goldLoan.requiredGold', 'Required Gold'), value: `${requiredGoldGrams} g` });
        }

        const results: { label: string; value: string }[] = [
            { label: te('goldLoan.goldValue', 'Gold Value'), value: formatINR(goldValue) },
            { label: te('goldLoan.applicableLTV', 'Applicable LTV'), value: `${tierResult.ltv}%` },
            { label: te('goldLoan.maxEligible', 'Max Eligible Loan'), value: formatINR(tierResult.maxLoan) },
            { label: te('goldLoan.loanAmount', 'Loan Amount'), value: formatINR(loanAmount) },
            { label: te(headlineKey), value: formatINR(headlineValue) },
            { label: te('goldLoan.totalInterest', 'Total Interest'), value: formatINR(activeResult.totalInterest) },
            { label: te('goldLoan.totalPayment', 'Total Payment'), value: formatINR(activeResult.totalPayment) },
            { label: te('goldLoan.processingFee', 'Processing Fee'), value: formatINR(charges.procFee) },
            { label: te('goldLoan.trueCost', 'True Cost'), value: formatINR(charges.trueCost) },
        ];

        const additionalTables = [
            {
                title: te('goldLoan.sensitivityTitle', 'Gold Rate Sensitivity'),
                columns: [te('goldLoan.colGoldRate', 'Gold Rate'), te('goldLoan.colGoldValue', 'Gold Value'), te('goldLoan.colLtv', 'LTV'), te('goldLoan.colMaxLoan', 'Max Loan')],
                rows: sensitivity.map(s => [`${formatINR(s.rate)}/g${s.isCurrent ? ' *' : ''}`, formatINR(s.value), `${s.ltv}%`, formatINR(s.maxLoan)]),
            },
            {
                title: te('goldLoan.comparisonTitleVs', 'EMI vs other', { other: teMode(otherIsBullet ? 'bullet' : 'interestOnly') }),
                columns: [te('goldLoan.colMetric', 'Metric'), te('goldLoan.modeEmi', 'EMI'), teMode(otherIsBullet ? 'bullet' : 'interestOnly')],
                rows: [
                    [te('goldLoan.monthlyOutflow', 'Monthly Outflow'), formatINR(emiResult?.emi || 0), formatINR(otherResult.monthlyInterest)],
                    [te('goldLoan.totalInterest', 'Total Interest'), formatINR(emiResult?.totalInterest || 0), formatINR(otherResult.totalInterest)],
                    [te('goldLoan.totalPayment', 'Total Payment'), formatINR(emiResult?.totalPayment || 0), formatINR(otherResult.totalPayment)],
                ],
            },
        ];

        if (activeResult.schedule.length > 0) {
            additionalTables.push({
                title: te('goldLoan.amortTitle', 'Amortisation Schedule'),
                columns: [te('goldLoan.colMonth', 'Month'), te('goldLoan.colOpening', 'Opening Balance'), te('goldLoan.colPayment', 'Payment'), te('goldLoan.colPrincipal', 'Principal'), te('goldLoan.colInterest', 'Interest'), te('goldLoan.colClosing', 'Closing Balance')],
                rows: activeResult.schedule.map(r => [
                    String(r.month),
                    formatINR(r.openingBalance ?? loanAmount),
                    formatINR(activeResult.isEmi ? (r as any).emi : (r as any).payment),
                    formatINR(r.principal),
                    formatINR(r.interest),
                    formatINR(r.closingBalance),
                ]),
            });
        }

        return {
            title: te('goldLoan.title', 'Gold Loan Calculator'),
            subtitle: `${gramsUsed} g ${purity} • ${teMode(repaymentMode)}`,
            inputs,
            results,
            chart: { type: 'pie', segments: [
                // The report is on white paper: the light-theme principal/interest pair.
                { label: te('goldLoan.principalLabel', 'Principal'), value: loanAmount, color: lightColors.chartPrincipal },
                { label: te('goldLoan.interestLabel', 'Interest'), value: activeResult.totalInterest, color: lightColors.chartInterest },
            ]},
            additionalTables,
            notes: te('goldLoan.pdfNotes', 'Disclaimer: This report is for informational purposes only.'),
            filename: `FinCalix_GoldLoan_${tag}`,
        };
    };

    const handlePDF = async () => {
        await exportToPDF(buildExportConfig());
    };

    const handleExcel = async () => {
        await exportToExcel(buildExportConfig());
    };

    const tenureOptions = repaymentMode === 'emi' ? [3, 6, 12, 24, 36] : [3, 6, 9, 12];

    return (
        <div className="min-h-dvh" style={{ backgroundColor: c.bg }}>
            {/* ── Header ── */}
            <div className="sticky top-0 z-10 px-4 pt-14 pb-3 border-b" style={{ backgroundColor: c.bg, borderColor: c.border }}>
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl border" style={{ backgroundColor: c.card, borderColor: c.border }}>
                        <ArrowLeft size={18} style={{ color: c.textSecondary }} />
                    </button>
                    <div className="flex-1 min-w-0">
                        <h1 className="text-lg font-bold flex items-center gap-2" style={{ color: c.text }}>
                            <Gem size={18} className="text-amber-500" />
                            {t('goldLoan.title')}
                        </h1>
                        <p className="text-[10px] truncate" style={{ color: c.textSecondary }}>{t('goldLoan.subtitle')}</p>
                    </div>
                    {calculated && (
                        <button onClick={handleShare} aria-label={t('common.share')} className="p-2 rounded-xl border" style={{ backgroundColor: c.card, borderColor: c.border }}>
                            <Share2 size={16} style={{ color: c.textSecondary }} />
                        </button>
                    )}
                </div>
            </div>

            <div className="px-4 pb-28 pt-4 space-y-4">
                {/* ── CIBIL badge / no-credit-check banner ──
                    Per RBI 2026, gold loans ≤ ₹2.5L don't need credit checks,
                    so the CIBIL badge is hidden for small loans. We show a
                    short banner instead so users in either mode (especially
                    Mode B "By Loan Amount") understand WHY no CIBIL UI appears.
                    Above ₹2.5L the CIBIL badge shows the user's saved score
                    and its band (no rates). */}
                {loanAmount > TIER_85_MAX ? (
                    <CibilBadge loanType="gold_loan" />
                ) : loanAmount > 0 ? (
                    <div className="p-3 rounded-2xl border flex items-center gap-3 bg-emerald-500/5 border-emerald-500/25">
                        <ShieldCheck size={18} className="text-emerald-500 flex-shrink-0" />
                        <div className="flex-1 min-w-0">
                            <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">{t('goldLoan.cibilNotNeededTitle')}</p>
                            <p className="text-[10px]" style={{ color: c.textSecondary }}>{t('goldLoan.cibilNotNeededDesc')}</p>
                        </div>
                    </div>
                ) : null}

                {/* ── Mode toggle ── */}
                <div className="flex rounded-2xl border p-1" style={{ borderColor: c.border, backgroundColor: c.card }}>
                    <button onClick={() => setMode('byWeight')}
                        className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${mode === 'byWeight' ? 'bg-amber-500 text-white shadow-lg' : ''}`}
                        style={mode !== 'byWeight' ? { color: c.textSecondary } : {}}
                    >
                        <Coins size={14} /> {t('goldLoan.byWeight')}
                    </button>
                    <button onClick={() => setMode('byAmount')}
                        className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${mode === 'byAmount' ? 'bg-amber-500 text-white shadow-lg' : ''}`}
                        style={mode !== 'byAmount' ? { color: c.textSecondary } : {}}
                    >
                        <Gem size={14} /> {t('goldLoan.byAmount')}
                    </button>
                </div>

                {/* ── Inputs ── */}
                <div className="p-4 rounded-2xl border shadow-sm space-y-3" style={{ backgroundColor: c.card, borderColor: c.border }}>
                    <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: c.text }}>
                        <Info size={14} className="text-amber-500" /> {t('goldLoan.goldDetails')}
                    </h3>

                    {mode === 'byWeight' ? (
                        <NumberInput label={t('goldLoan.weight')} value={goldWeight} onChange={setGoldWeight} min={MIN_GOLD_WEIGHT} max={MAX_GOLD_WEIGHT} suffix={` ${t('loanUi.gramShort', 'g')}`} helperText={t('goldLoan.weightHelper')} />
                    ) : (
                        <NumberInput label={t('goldLoan.loanNeeded')} value={loanAmountNeeded} onChange={setLoanAmountNeeded} min={MIN_LOAN_AMOUNT} max={MAX_LOAN_AMOUNT} prefix="₹" helperText={t('goldLoan.loanNeededHelper')} />
                    )}

                    {/* Purity selector */}
                    <div>
                        <label className="text-xs font-bold mb-1.5 block" style={{ color: c.textSecondary }}>{t('goldLoan.purity')}</label>
                        <div className="grid grid-cols-4 gap-1.5">
                            {PURITY_OPTIONS.map(p => (
                                <button key={p.id} onClick={() => setPurity(p.id)}
                                    className={`py-2 rounded-xl text-[11px] font-bold transition-all ${purity === p.id ? 'bg-amber-500 text-white shadow-md' : 'border'}`}
                                    style={purity !== p.id ? { borderColor: c.border, color: c.textSecondary } : {}}
                                >
                                    <div>{p.label}</div>
                                    <div className="text-[9px] font-medium">{p.factorText}</div>
                                </button>
                            ))}
                        </div>
                        <p className="text-[10px] mt-1.5" style={{ color: c.textSecondary }}>{t('goldLoan.purityNote')}</p>
                    </div>

                    {/* Gold rate */}
                    <NumberInput label={t('goldLoan.goldRate24K')} value={goldRate24K} onChange={setGoldRate24K} min={1000} max={50000} prefix="₹" suffix={t('loanUi.perGram', '/g')} helperText={t('goldLoan.rateSourceHelper', { rate: liveRates.gold.rate24k.toLocaleString('en-IN'), date: goldRateDate, defaultValue: "Reference price: the IBJA 24K (999) rate of ₹{{rate}}/g on {{date}}. You can change it to today's rate from IBJA or your lender." })} />

                    {/* Reverse-mode required gold display */}
                    {mode === 'byAmount' && (
                        <div className="p-3 rounded-xl text-center bg-amber-500/10">
                            <p className="text-[10px] uppercase font-bold tracking-wider text-amber-600 dark:text-amber-400">{t('goldLoan.requiredGold')}</p>
                            <p className="text-2xl font-black text-amber-600 dark:text-amber-400">{requiredGoldGrams} {t('loanUi.gramShort', 'g')}</p>
                            <p className="text-[10px] mt-0.5" style={{ color: c.textSecondary }}>{t('goldLoan.requiredGoldNote', { purity })}</p>
                            {/* RBI: at most 1 kg of jewellery per borrower; say so, with the most 1 kg can raise. */}
                            {requiredGoldGrams > MAX_GOLD_WEIGHT && (
                                <p role="status" className="text-[10px] mt-2 font-medium leading-snug text-[color:var(--warning-text)]">
                                    {t('goldLoan.overMaxGold', { purity, max: formatINR(((m: number) => (isBullet ? maxBulletPrincipal(m) : m))(computeTieredLTV(Math.round(MAX_GOLD_WEIGHT * goldRate24K * purityFactor)).maxLoan)) })}
                                </p>
                            )}
                        </div>
                    )}

                    {/* LTV badge */}
                    <div className="flex items-center justify-between p-3 rounded-xl border" style={{ borderColor: c.border, backgroundColor: c.bg }}>
                        <div>
                            <span className="text-xs font-bold" style={{ color: c.text }}>{t('goldLoan.applicableLTV')}</span>
                            <p className="text-[9px]" style={{ color: c.textSecondary }}>{t('goldLoan.ltvNote')}</p>
                        </div>
                        <span className="text-base font-black px-3 py-1 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">{tierResult.ltv}%</span>
                    </div>
                </div>

                {/* ── Loan terms ── */}
                <div className="p-4 rounded-2xl border shadow-sm space-y-3" style={{ backgroundColor: c.card, borderColor: c.border }}>
                    <h3 className="text-sm font-bold" style={{ color: c.text }}>{t('goldLoan.loanTerms')}</h3>

                    {/* Repayment mode segmented */}
                    <div>
                        <label className="text-xs font-bold mb-1.5 block" style={{ color: c.textSecondary }}>{t('goldLoan.repaymentMode')}</label>
                        <div className="grid grid-cols-3 gap-1.5">
                            {(['emi', 'bullet', 'interestOnly'] as const).map(rm => (
                                <button key={rm} onClick={() => setRepaymentMode(rm)}
                                    className={`py-2 rounded-xl text-[10px] font-bold transition-all ${repaymentMode === rm ? 'bg-amber-500 text-white shadow-md' : 'border'}`}
                                    style={repaymentMode !== rm ? { borderColor: c.border, color: c.textSecondary } : {}}
                                >
                                    {rm === 'emi' ? t('goldLoan.modeEmi') : rm === 'bullet' ? t('goldLoan.modeBullet') : t('goldLoan.modeInterestOnly')}
                                </button>
                            ))}
                        </div>
                        {(repaymentMode === 'bullet' || repaymentMode === 'interestOnly') && (
                            <p className="text-[10px] mt-1.5 text-amber-600 dark:text-amber-400 font-medium">{t('goldLoan.bulletCapNote')}</p>
                        )}
                    </div>

                    {/* Interest rate */}
                    <NumberInput label={t('goldLoan.rate')} value={interestRate} onChange={setInterestRate} min={MIN_INTEREST_RATE} max={MAX_INTEREST_RATE} suffix="%" step={0.25} helperText={t('rates.enterLoanRate', "Enter the rate your bank or lender has offered you. You'll find it in your loan offer or sanction letter.")} />

                    {/* Tenure presets */}
                    <div>
                        <label className="text-xs font-bold mb-1.5 block" style={{ color: c.textSecondary }}>{t('goldLoan.tenure')}</label>
                        <div className="flex gap-1.5 flex-wrap">
                            {tenureOptions.map(m => (
                                <button key={m} onClick={() => setTenureMonths(m)}
                                    className={`flex-1 min-w-[60px] py-2 rounded-xl text-[10px] font-bold ${tenureMonths === m ? 'bg-amber-500 text-white' : 'border'}`}
                                    style={tenureMonths !== m ? { borderColor: c.border, color: c.textSecondary } : {}}
                                >{m} {t('goldLoan.months')}</button>
                            ))}
                        </div>
                    </div>

                    {/* ── Already paying this loan? (entry to the live tracker) ──
                        Today's position needs a monthly EMI schedule; bullet and interest-only
                        loans keep the date (it is saved with the loan) and say so. */}
                    <LoanTrackerCard
                        calculatorId="gold-loan"
                        loanCategory="gold_loan"
                        date={loanStartDate}
                        onDateChange={setLoanStartDate}
                        emiDueDay={emiDueDay}
                        onEmiDueDayChange={setEmiDueDay}
                        profile={loanProfile}
                        unavailableNote={repaymentMode !== 'emi' ? t('tracker.goldNoEmi', "Today's position is shown for loans repaid by monthly EMI. For bullet and interest-only loans, see the repayment summary below.") : undefined}
                        onDetails={calculated ? undefined : handleCalculate}
                    />
                </div>

                {/* ── Calculate button ── */}
                <motion.button whileTap={{ scale: 0.97 }} onClick={handleCalculate}
                    className="w-full py-4 rounded-2xl font-bold text-sm text-white bg-gradient-to-r from-amber-500 to-orange-500 shadow-lg shadow-amber-500/20">
                    {t('goldLoan.calcBtn')}
                </motion.button>

                {/* ═══ RESULTS ═══ */}
                <AnimatePresence>
                    {calculated && loanAmount > 0 && (
                        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                            {/* ── Gold Valuation Summary ── */}
                            <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <h3 className="text-sm font-bold mb-3" style={{ color: c.text }}>{t('goldLoan.valuationSummary')}</h3>
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="p-3 rounded-xl bg-amber-500/10">
                                        <p className="text-[9px] uppercase font-bold text-amber-600 dark:text-amber-400">{t('goldLoan.goldValue')}</p>
                                        <p className="text-sm font-black text-amber-600 dark:text-amber-400">{formatINR(goldValue)}</p>
                                    </div>
                                    <div className="p-3 rounded-xl bg-blue-500/10">
                                        <p className="text-[9px] uppercase font-bold text-blue-500">{t('goldLoan.applicableLTV')}</p>
                                        <p className="text-sm font-black text-blue-500">{tierResult.ltv}%</p>
                                    </div>
                                    <div className="p-3 rounded-xl bg-muted/40">
                                        <p className="text-[9px] uppercase font-bold" style={{ color: c.textSecondary }}>{t('goldLoan.maxEligible')}</p>
                                        <p className="text-sm font-black" style={{ color: c.text }}>{formatINR(tierResult.maxLoan)}</p>
                                    </div>
                                    <div className="p-3 rounded-xl bg-violet-500/10">
                                        <p className="text-[9px] uppercase font-bold text-violet-500">{t('goldLoan.loanAmount')}</p>
                                        <p className="text-sm font-black text-violet-500">{formatINR(loanAmount)}</p>
                                    </div>
                                </div>
                                {mode === 'byAmount' && requiredGoldGrams > 0 && (
                                    <div className="mt-2 p-2 rounded-xl text-center" style={{ backgroundColor: c.bg }}>
                                        <span className="text-[10px]" style={{ color: c.textSecondary }}>{t('goldLoan.youNeedToPledge')} </span>
                                        <span className="text-xs font-black text-amber-500">{requiredGoldGrams} {t('loanUi.gramShort', 'g')} {purity}</span>
                                    </div>
                                )}
                                {/* RBI Directions 2025, Para 19 footnote 3: for bullet loans the loan amount is the amount payable at maturity. */}
                                {isBullet && (
                                    <p className="text-[10px] mt-2 leading-snug" style={{ color: c.textSecondary }}>{t('goldLoan.bulletLimitNote')}</p>
                                )}
                            </div>

                            {/* ── No-credit-check badge for loans ≤ ₹2.5L ── */}
                            {loanAmount <= TIER_85_MAX && (
                                <div className="p-3 rounded-2xl border-2 flex items-center gap-3 bg-emerald-500/5 border-emerald-500/25">
                                    <ShieldCheck size={20} className="text-emerald-500 flex-shrink-0" />
                                    <div>
                                        <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{t('goldLoan.noKycTitle')}</p>
                                        <p className="text-[10px]" style={{ color: c.textSecondary }}>{t('goldLoan.noKycDesc')}</p>
                                    </div>
                                </div>
                            )}

                            {/* ── Headline Repayment Result ── */}
                            {/* EMI: the EMI. Interest Only: the month's interest. Bullet: nothing is paid monthly
                                (interest still builds up), so the headline is the amount due at the end.
                                An amount the borrower pays: normal text colour, never green. */}
                            <div className="p-5 rounded-2xl border-2 shadow-sm text-center" style={{ backgroundColor: c.card, borderColor: c.accent }}>
                                <p className="text-[10px] uppercase font-bold tracking-wider mb-1" style={{ color: c.textSecondary }}>
                                    {t(headlineKey)}
                                </p>
                                <p className="text-3xl font-black" style={{ color: c.text }}>{formatINR(headlineValue)}</p>
                                {/* Three in a row while the amounts fit; a tile moves to the next row at large text sizes. */}
                                <div className="flex flex-wrap gap-2 mt-4">
                                    <div className="flex-1 basis-[30%] p-2 rounded-xl bg-blue-500/10">
                                        <p className="text-[8px] uppercase font-bold text-blue-500">{t('goldLoan.principalLabel')}</p>
                                        <p className="text-[11px] font-black text-blue-500 whitespace-nowrap">{formatINR(loanAmount)}</p>
                                    </div>
                                    <div className="flex-1 basis-[30%] p-2 rounded-xl bg-amber-500/10">
                                        <p className="text-[8px] uppercase font-bold text-amber-500">{t('goldLoan.totalInterest')}</p>
                                        <p className="text-[11px] font-black text-amber-500 whitespace-nowrap">{formatINR(activeResult.totalInterest)}</p>
                                    </div>
                                    <div className="flex-1 basis-[30%] p-2 rounded-xl bg-muted/40">
                                        <p className="text-[8px] uppercase font-bold" style={{ color: c.textSecondary }}>{t('goldLoan.totalPayment')}</p>
                                        <p className="text-[11px] font-black whitespace-nowrap" style={{ color: c.text }}>{formatINR(activeResult.totalPayment)}</p>
                                    </div>
                                </div>
                                {!activeResult.isEmi && (
                                    <p className="text-[10px] mt-2" style={{ color: c.textSecondary }}>
                                        {repaymentMode === 'bullet'
                                            ? t('goldLoan.bulletDueNote', { principal: formatINR(loanAmount), interest: formatINR(activeResult.totalInterest) })
                                            : t('goldLoan.interestOnlyFinalNote', { final: formatINR(modeResult.finalMonthPayment), principal: formatINR(loanAmount) })}
                                    </p>
                                )}
                            </div>

                            {/* ── Pie chart ── */}
                            <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <h3 className="text-sm font-bold mb-3 text-center" style={{ color: c.text }}>{t('goldLoan.principalVsInterest')}</h3>
                                <div className="h-48 flex items-center justify-center">
                                    <Pie ref={chartRef} data={chartData} options={{
                                        responsive: true,
                                        maintainAspectRatio: false,
                                        plugins: {
                                            legend: { position: 'bottom', labels: { color: c.textSecondary, font: { size: 11 } } },
                                            tooltip: { enabled: true, backgroundColor: c.card, titleColor: c.text, bodyColor: c.text, borderColor: c.border, borderWidth: 1 },
                                        },
                                    }} />
                                </div>
                            </div>

                            {/* ══════════════════════════════════════════════
                                DECISION ASSISTANT — Advisory sections
                                ══════════════════════════════════════════════ */}

                            {/* ── Summary: the two monthly options side by side as facts; no recommended mode (owner, G2-39) ── */}
                            <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/10 to-yellow-500/10 border-2 border-amber-500/20">
                                <div className="flex items-center gap-2 mb-3"><Gem className="w-4 h-4 text-amber-500" /><h3 className="text-sm font-bold text-amber-700 dark:text-amber-400">{t('goldLoan.summaryTitle')}</h3></div>
                                <div className="grid grid-cols-1 gap-2 mb-3">
                                    <div className="p-2 rounded-xl text-center" style={{ background: c.card, border: `1px solid ${ltvRiskColor}40` }}>
                                        <p className="text-[9px] uppercase font-bold" style={{ color: ltvRiskColor }}>{t('goldLoan.riskLevel', 'Risk Level')}</p>
                                        <p className="text-xs font-black" style={{ color: ltvRiskColor }}>{tierResult.ltv >= 85 ? t('goldLoan.riskHigher', 'Higher') : tierResult.ltv >= 80 ? t('goldLoan.riskModerate', 'Moderate') : t('goldLoan.riskLower', 'Lower')}</p>
                                    </div>
                                </div>
                                <p className="text-[11px] leading-relaxed" style={{ color: c.textSecondary }}>
                                    {/* EMI and interest-only over the same months (interest-only is capped at 12 months, as the RBI cap for bullet loans) */}
                                    {tenureMonths <= BULLET_MAX_MONTHS
                                        ? t('goldLoan.modeFacts', {
                                            months: tenureMonths,
                                            emi: formatINR(emiResult?.emi || 0), emiInt: formatINR(emiResult?.totalInterest || 0),
                                            io: formatINR(bulletResult.monthlyInterest), ioInt: formatINR(bulletResult.totalInterest), lump: formatINR(loanAmount),
                                        })
                                        : t('goldLoan.emiFacts', { months: tenureMonths, emi: formatINR(emiResult?.emi || 0), emiInt: formatINR(emiResult?.totalInterest || 0) })}
                                </p>
                            </div>

                            {/* ── Gold Risk Warnings ── */}
                            {(tierResult.ltv >= 80 || interestRate > 18 || tenureMonths <= 3) && (
                                <div className="p-4 rounded-2xl border-2 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 space-y-2">
                                    <div className="flex items-center gap-2"><Info className="w-4 h-4 text-red-500" /><h3 className="text-sm font-bold text-red-600">{t('goldLoan.riskAlerts', 'Gold Loan Risk Alerts')}</h3></div>
                                    {tierResult.ltv >= 80 && <p className="text-[11px] text-red-600 dark:text-red-400">🔴 <strong>{t('goldLoan.auctionRisk', 'Auction Risk')}:</strong> {t('goldLoan.auctionRiskDesc', { ltv: tierResult.ltv, drop: Math.max(0, Math.round((1 - tierResult.ltv / 100) * 100)), defaultValue: "At {{ltv}}% LTV, a {{drop}}% gold price drop would make your loan exceed your gold's value. Lender can auction your gold after due notice." })}</p>}
                                    {interestRate > 18 && <p className="text-[11px] text-red-600 dark:text-red-400">🔴 <strong>{t('goldLoan.highInterest', 'High Interest')} ({interestRate}%):</strong> {t('goldLoan.highInterestDesc', 'This is a high rate. Compare offers from a few lenders before you decide.')}</p>}
                                    {tenureMonths <= 3 && <p className="text-[11px] text-amber-600 dark:text-amber-400">🟡 <strong>{t('goldLoan.shortTenure', 'Short Tenure Pressure')}:</strong> {t('goldLoan.shortTenureDesc', { months: tenureMonths, amount: repaymentMode === 'emi' ? formatINR(emiResult?.emi || 0) : formatINR(loanAmount), defaultValue: '{{months}}-month tenure. Ensure repayment capacity for {{amount}}.' })}</p>}
                                </div>
                            )}

                            {/* ── LTV Strategy Explanation ── */}
                            <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <div className="flex items-center gap-2 mb-3"><ShieldCheck className="w-4 h-4 text-blue-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('goldLoan.ltvStrategy', 'LTV Strategy')}</h3></div>
                                <div className="w-full h-3 rounded-full overflow-hidden mb-2" style={{ background: c.inputBg }}>
                                    <div className="h-full rounded-full transition-all" style={{ width: `${tierResult.ltv}%`, background: ltvRiskColor }} />
                                </div>
                                <div className="flex justify-between text-[9px] mb-2" style={{ color: c.textMuted }}>
                                    <span>0%</span><span className="text-emerald-500 font-bold">75% {t('goldLoan.safe', 'Safe')}</span><span className="text-amber-500 font-bold">80%</span><span className="text-red-500 font-bold">85%</span>
                                </div>
                                <div className="grid grid-cols-3 gap-1.5 text-center">
                                    {[
                                        { ltv: 75, label: '≤75%', tier: '>₹5L', color: c.success },
                                        { ltv: 80, label: '≤80%', tier: '₹2.5-5L', color: c.warning },
                                        { ltv: 85, label: '≤85%', tier: '≤₹2.5L', color: c.danger },
                                    ].map(lv => (
                                        <div key={lv.ltv} className={`p-1.5 rounded-lg ${tierResult.ltv === lv.ltv ? 'ring-2 ring-current' : ''}`} style={{ background: `${lv.color}10`, color: lv.color }}>
                                            <p className="text-[9px] font-bold" style={{ color: lv.color }}>{lv.label}</p>
                                            <p className="text-[8px]" style={{ color: c.textSecondary }}>{lv.tier}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* ── Tenure Optimization ── */}
                            {(() => {
                                const tenures = [3, 6, 9, 12, 24, 36].filter(m => m !== tenureMonths);
                                // Each row is worked out in the mode it is named after: the chosen Bullet or
                                // Interest Only up to 12 months (the RBI cap), EMI otherwise.
                                const tenureResults = tenures.map(m => {
                                    const withinCap = m <= BULLET_MAX_MONTHS;
                                    if (repaymentMode === 'emi' || !withinCap) {
                                        const calc = loanAmount > 0 && interestRate > 0 ? calculateReducingEMI(loanAmount, interestRate, m) : null;
                                        return { months: m, emi: calc?.emi || 0, totalInterest: calc?.totalInterest || 0, type: 'emi' as RepaymentMode };
                                    }
                                    const b = repaymentMode === 'bullet' ? computeTrueBullet(loanAmount, interestRate, m) : computeBullet(loanAmount, interestRate, m);
                                    return { months: m, emi: b.monthlyInterest, totalInterest: b.totalInterest, type: repaymentMode };
                                }).filter(r => r.totalInterest > 0);
                                if (tenureResults.length === 0) return null;
                                return (
                                    <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                        <div className="flex items-center gap-2 mb-3"><Lightbulb className="w-4 h-4 text-violet-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('goldLoan.tenureOptimizer', 'Tenure Optimizer')}</h3></div>
                                        <div className="space-y-1.5">
                                            {tenureResults.map(r => {
                                                const diff = activeResult.totalInterest - r.totalInterest;
                                                return (
                                                    <div key={r.months} className={`flex items-center justify-between p-2 rounded-lg ${diff > 0 ? 'bg-emerald-500/5' : ''}`} style={{ border: `1px solid ${c.border}40` }}>
                                                        <div>
                                                            <p className="text-xs font-bold" style={{ color: c.text }}>{r.months} {t('goldLoan.months', 'months')} ({modeName(r.type)})</p>
                                                            <p className="text-[9px]" style={{ color: c.textSecondary }}>{t('goldLoan.monthly', 'Monthly')}: {formatINR(r.emi)}</p>
                                                        </div>
                                                        <div className="text-right">
                                                            {diff > 0 ? (
                                                                <p className="text-xs font-bold text-emerald-500">{t('goldLoan.save', 'Save')} {formatINR(diff)}</p>
                                                            ) : diff < 0 ? (
                                                                <p className="text-xs font-bold text-red-400">+{formatINR(Math.abs(diff))}</p>
                                                            ) : (
                                                                <p className="text-xs font-bold" style={{ color: c.textMuted }}>{t('goldLoan.current', 'Current')}</p>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* ── Gold Price Risk Simulation ── */}
                            <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <div className="flex items-center gap-2 mb-3"><Coins className="w-4 h-4 text-amber-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('goldLoan.priceDropImpact', 'Gold Price Drop Impact')}</h3></div>
                                <div className="space-y-1.5">
                                    {[-5, -10, -15, -20].map(drop => {
                                        const newValue = Math.round(goldValue * (1 + drop / 100));
                                        const newTier = computeTieredLTV(newValue);
                                        const currentLoanVsNewMax = (repaymentMode === 'bullet' ? trueBulletResult.totalPayment : loanAmount) > newTier.maxLoan;
                                        return (
                                            <div key={drop} className={`flex items-center justify-between p-2 rounded-lg ${currentLoanVsNewMax ? 'bg-red-500/5 border border-red-200 dark:border-red-800' : ''}`} style={!currentLoanVsNewMax ? { border: `1px solid ${c.border}40` } : {}}>
                                                <div>
                                                    <p className="text-xs font-bold" style={{ color: currentLoanVsNewMax ? c.danger : c.text }}>{t('goldLoan.goldPrice', 'Gold price')} {drop}%</p>
                                                    {/* The loan stays the same while the gold is worth less: LTV = loan ÷ new value.
                                                        For a bullet loan RBI counts the total payable at maturity as the loan
                                                        (Lending Against Gold and Silver Collateral Directions, 2025, Para 19, footnote 3). */}
                                                    <p className="text-[9px]" style={{ color: c.textSecondary }}>{t('goldLoan.value', 'Value')}: {formatINR(newValue)} · LTV: {newValue > 0 ? ((repaymentMode === 'bullet' ? trueBulletResult.totalPayment : loanAmount) / newValue * 100).toFixed(1) : '0'}%</p>
                                                </div>
                                                <div className="text-right">
                                                    {currentLoanVsNewMax ? (
                                                        <p className="text-[10px] font-bold text-red-500">⚠️ {t('goldLoan.marginCall', 'Margin Call')}</p>
                                                    ) : (
                                                        <p className="text-[10px] font-bold text-emerald-500">✅ {t('goldLoan.safe', 'Safe')}</p>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                                <p className="text-[9px] mt-2 italic" style={{ color: c.textMuted }}>{t('goldLoan.priceDropNote', 'If gold price drops and your loan exceeds max LTV, the lender may demand additional gold or partial repayment.')}</p>
                            </div>

                            {/* ── EMI vs Bullet comparison ── */}
                            {/* Only when both sides cover the same months (bullet and interest-only stop at 12). */}
                            {emiResult && otherResult.totalInterest > 0 && tenureMonths <= BULLET_MAX_MONTHS && (
                                <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                    <h3 className="text-sm font-bold mb-3" style={{ color: c.text }}>{t('goldLoan.comparisonTitleVs', { other: otherLabel })}</h3>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="p-3 rounded-xl border border-violet-500/25 bg-violet-500/5">
                                            <p className="text-[10px] uppercase font-bold text-violet-600 dark:text-violet-300">{t('goldLoan.modeEmi')}</p>
                                            <p className="text-[10px] mt-1" style={{ color: c.textSecondary }}>{t('goldLoan.monthlyOutflow')}</p>
                                            <p className="text-sm font-black" style={{ color: c.text }}>{formatINR(emiResult.emi)}</p>
                                            <p className="text-[10px] mt-1" style={{ color: c.textSecondary }}>{t('goldLoan.totalInterest')}</p>
                                            <p className="text-xs font-bold text-amber-600 dark:text-amber-400">{formatINR(emiResult.totalInterest)}</p>
                                            <p className="text-[9px] mt-2 italic" style={{ color: c.textSecondary }}>{t('goldLoan.emiBestFor')}</p>
                                        </div>
                                        <div className="p-3 rounded-xl border border-amber-500/25 bg-amber-500/5">
                                            <p className="text-[10px] uppercase font-bold text-amber-500">{otherLabel}</p>
                                            <p className="text-[10px] mt-1" style={{ color: c.textSecondary }}>{t('goldLoan.monthlyOutflow')}</p>
                                            <p className="text-sm font-black" style={{ color: c.text }}>{formatINR(otherResult.monthlyInterest)}</p>
                                            <p className="text-[10px] mt-1" style={{ color: c.textSecondary }}>{t('goldLoan.totalInterest')}</p>
                                            <p className="text-xs font-bold text-amber-600 dark:text-amber-400">{formatINR(otherResult.totalInterest)}</p>
                                            <p className="text-[9px] mt-2 italic" style={{ color: c.textSecondary }}>{t('goldLoan.bulletBestFor')}</p>
                                        </div>
                                    </div>
                                    <div className="mt-3 p-2.5 rounded-xl text-center" style={{ backgroundColor: c.bg }}>
                                        {emiResult.totalInterest < otherResult.totalInterest ? (
                                            <p className="text-[11px] font-bold text-emerald-500">{t('goldLoan.emiSavesInterest', { amount: formatINR(otherResult.totalInterest - emiResult.totalInterest) })}</p>
                                        ) : (
                                            <p className="text-[11px] font-bold text-amber-500">{t('goldLoan.otherSavesCashflow', { other: otherLabel, amount: formatINR(emiResult.emi - otherResult.monthlyInterest) })}</p>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* ── Smart Insight ── */}
                            {smartInsight && (
                                <div className="p-4 rounded-2xl border-2 bg-amber-500/5 border-amber-500/25">
                                    <div className="flex items-start gap-2">
                                        <Lightbulb size={16} className="text-amber-500 flex-shrink-0 mt-0.5" />
                                        <p className="text-xs" style={{ color: c.text }}>{t(`goldLoan.${smartInsight.key}`, smartInsight.vars)}</p>
                                    </div>
                                </div>
                            )}

                            {/* ── Gold Rate Sensitivity ── */}
                            <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <button onClick={() => setShowSensitivity(s => !s)} className="w-full flex items-center justify-between">
                                    <h3 className="text-sm font-bold" style={{ color: c.text }}>{t('goldLoan.sensitivityTitle')}</h3>
                                    {showSensitivity ? <ChevronUp size={16} style={{ color: c.textSecondary }} /> : <ChevronDown size={16} style={{ color: c.textSecondary }} />}
                                </button>
                                {showSensitivity && (
                                    <div className="overflow-x-auto mt-3">
                                        <table className="w-full text-[10px]">
                                            <thead>
                                                <tr style={{ color: c.textSecondary, borderBottom: `1px solid ${c.border}` }}>
                                                    <th className="py-1.5 text-left font-bold">{t('goldLoan.colGoldRate')}</th>
                                                    <th className="py-1.5 text-right font-bold">{t('goldLoan.colGoldValue')}</th>
                                                    <th className="py-1.5 text-right font-bold">{t('goldLoan.colLtv')}</th>
                                                    <th className="py-1.5 text-right font-bold">{t('goldLoan.colMaxLoan')}</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {sensitivity.map(s => (
                                                    <tr key={s.delta} className={s.isCurrent ? 'bg-amber-500/10' : ''}
                                                        style={{ borderBottom: `1px solid ${c.border}40` }}>
                                                        <td className="py-1.5 font-medium" style={{ color: c.text }}>
                                                            {formatINR(s.rate)}{t('loanUi.perGram', '/g')} {s.isCurrent && <span className="text-amber-500">✓</span>}
                                                        </td>
                                                        <td className="py-1.5 text-right" style={{ color: c.text }}>{formatINRShort(s.value)}</td>
                                                        <td className="py-1.5 text-right" style={{ color: c.text }}>{s.ltv}%</td>
                                                        <td className="py-1.5 text-right font-bold" style={{ color: c.text }}>{formatINRShort(s.maxLoan)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            {/* ── Charges Estimator ── */}
                            <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <button onClick={() => setShowCharges(s => !s)} className="w-full flex items-center justify-between">
                                    <h3 className="text-sm font-bold" style={{ color: c.text }}>{t('goldLoan.chargesTitle')}</h3>
                                    {showCharges ? <ChevronUp size={16} style={{ color: c.textSecondary }} /> : <ChevronDown size={16} style={{ color: c.textSecondary }} />}
                                </button>
                                {showCharges && (
                                    <div className="space-y-3 mt-3">
                                        <NumberInput label={t('goldLoan.processingFeePct')} value={processingFeePct} onChange={setProcessingFeePct} min={0} max={5} step={0.1} suffix="%" helperText={t('loanUi.enterFeeFromOffer')} />
                                        <NumberInput label={t('goldLoan.valuationCharges')} value={valuationCharges} onChange={setValuationCharges} min={0} max={10000} prefix="₹" helperText={t('loanUi.enterFeeFromOffer')} />
                                        <NumberInput label={t('goldLoan.storageMonthly')} value={storageMonthly} onChange={setStorageMonthly} min={0} max={5000} prefix="₹" suffix={t('expenses.perMonth', '/mo')} helperText={t('loanUi.enterFeeFromOffer')} />
                                        <div className="border-t pt-3 space-y-1.5 text-xs" style={{ borderColor: c.border }}>
                                            <div className="flex justify-between"><span style={{ color: c.textSecondary }}>{t('goldLoan.processingFee')}</span><span className="font-medium" style={{ color: c.text }}>{formatINR(charges.procFee)}</span></div>
                                            <div className="flex justify-between"><span style={{ color: c.textSecondary }}>{t('goldLoan.valuationCharges')}</span><span className="font-medium" style={{ color: c.text }}>{formatINR(charges.valuation)}</span></div>
                                            <div className="flex justify-between"><span style={{ color: c.textSecondary }}>{t('goldLoan.totalStorage')}</span><span className="font-medium" style={{ color: c.text }}>{formatINR(charges.storage)}</span></div>
                                            <div className="flex justify-between border-t pt-2 font-bold" style={{ borderColor: c.border, color: c.text }}>
                                                <span>{t('goldLoan.trueCost')}</span>
                                                <span className="text-amber-500">{formatINR(charges.trueCost)}</span>
                                            </div>
                                        </div>
                                        <p className="text-[9px]" style={{ color: c.textSecondary }}>{t('goldLoan.chargesNote', 'Late payment and foreclosure charges differ from lender to lender. Check your loan agreement for the exact charges.')}</p>
                                    </div>
                                )}
                            </div>

                            {/* ── Amortisation table ── */}
                            <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <button onClick={() => setShowAmort(s => !s)} className="w-full flex items-center justify-between">
                                    <h3 className="text-sm font-bold" style={{ color: c.text }}>{t('goldLoan.amortTitle')}</h3>
                                    {showAmort ? <ChevronUp size={16} style={{ color: c.textSecondary }} /> : <ChevronDown size={16} style={{ color: c.textSecondary }} />}
                                </button>
                                {showAmort && (
                                    <div className="overflow-x-auto mt-3">
                                        <table className="w-full text-[10px]">
                                            <thead>
                                                <tr style={{ color: c.textSecondary, borderBottom: `1px solid ${c.border}` }}>
                                                    <th className="py-1.5 text-left font-bold">{t('goldLoan.colMonth')}</th>
                                                    <th className="py-1.5 text-right font-bold">{t('goldLoan.colPayment')}</th>
                                                    <th className="py-1.5 text-right font-bold">{t('goldLoan.colPrincipal')}</th>
                                                    <th className="py-1.5 text-right font-bold">{t('goldLoan.colInterest')}</th>
                                                    <th className="py-1.5 text-right font-bold">{t('goldLoan.colClosing')}</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {activeResult.schedule.map((r: any) => (
                                                    <tr key={r.month} style={{ borderBottom: `1px solid ${c.border}40`, color: c.text }}>
                                                        <td className="py-1.5">{r.month}</td>
                                                        <td className="py-1.5 text-right">{formatINR(activeResult.isEmi ? r.emi : r.payment)}</td>
                                                        <td className="py-1.5 text-right text-blue-600 dark:text-blue-400">{formatINR(r.principal)}</td>
                                                        <td className="py-1.5 text-right text-amber-600 dark:text-amber-400">{formatINR(r.interest)}</td>
                                                        <td className="py-1.5 text-right">{formatINR(r.closingBalance)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            {/* The start date is entered once, in the card under Tenure; this is the full view
                                (EMI mode only: bullet and interest-only loans have no monthly schedule to track). */}
                            {repaymentMode === 'emi' && (
                                <TrackerFullSection active={!!loanProfile} kind="loan">
                                    {loanProfile && <LiveLoanStatus profile={loanProfile} loanCategory="gold_loan" />}
                                </TrackerFullSection>
                            )}

                            {/* CIBIL card: the user's saved score and band (when they saved one),
                                tips and RBI notes. No rates. */}
                            <CibilAdvisoryCard
                                score={cibilProfile?.score && !cibilProfile.isNTC ? cibilProfile.score : 0}
                                loanType="gold_loan"
                                loanAmount={loanAmount}
                                tenureMonths={tenureMonths}
                            />

                            {/* ── Save Calculation (a plan, no start date needed) ── */}
                            {matchingSaved ? (
                                <div className="flex gap-2">
                                    <div className="flex-1 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"><Check size={16} /> {t('common.saved')}</div>
                                    <button onClick={() => removeSaved(matchingSaved.id)} aria-label={t('saved.remove')} className="px-4 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-red-500/10 text-red-500 border border-red-500/20"><Trash2 size={16} /></button>
                                </div>
                            ) : (
                                <motion.button whileTap={{ scale: 0.97 }} onClick={handleSaveCalc} className="w-full py-3.5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-gradient-to-r from-amber-500 to-orange-500 text-white"><Save size={18} /> {t('goldLoan.saveCalc')}</motion.button>
                            )}

                            {/* ── Save to My Loans: only with the date the loan started ── */}
                            {!loanSaved && !startDateOk && (
                                <div className="p-3 rounded-2xl border space-y-2" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                    <p className="text-[11px] leading-snug" style={{ color: c.textSecondary }}>{t('tracker.saveNeedsDate')}</p>
                                    <button type="button" onClick={() => scrollToId('tracker-card', 'center')} className="w-full min-h-[48px] py-2.5 rounded-xl font-bold text-sm border" style={{ borderColor: c.border, color: c.text }}>{t('tracker.enterStartDate')}</button>
                                </div>
                            )}

                            {/* ── Export buttons ── */}
                            <div className="grid grid-cols-2 gap-2">
                                {loanSaved ? (
                                    <button onClick={() => navigate('/my-loans')}
                                        className="flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-xs bg-emerald-500 text-white"
                                    >
                                        <Check size={14} /> {t('common.viewInMyLoans', 'View')}
                                    </button>
                                ) : startDateOk ? (
                                    <button onClick={() => setShowNameDialog(true)}
                                        className="flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-xs border"
                                        style={{ borderColor: c.border, color: c.text, backgroundColor: c.card }}
                                    >
                                        <Save size={14} /> {t('goldLoan.saveToMyLoans')}
                                    </button>
                                ) : (
                                    <button onClick={handleExcel}
                                        className="flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-xs border"
                                        style={{ borderColor: c.border, color: c.text, backgroundColor: c.card }}
                                    >
                                        <Download size={14} /> {t('goldLoan.downloadExcel')}
                                    </button>
                                )}

                                <SaveNameDialog
                                    open={showNameDialog}
                                    onClose={() => setShowNameDialog(false)}
                                    onConfirm={(name) => handleSaveToMyLoans(name)}
                                    defaultName={mode === 'byWeight'
                                        ? `${goldWeight}g ${purity} Gold Loan`
                                        : `${formatINR(loanAmount)} ${purity} Gold Loan`}
                                />

                                <button onClick={handlePDF}
                                    className="flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-xs border"
                                    style={{ borderColor: c.border, color: c.text, backgroundColor: c.card }}
                                >
                                    <Download size={14} /> {t('goldLoan.downloadPdf')}
                                </button>
                            </div>
                            {(loanSaved || startDateOk) && (
                                <button onClick={handleExcel}
                                    className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-xs border"
                                    style={{ borderColor: c.border, color: c.text, backgroundColor: c.card }}
                                >
                                    <Download size={14} /> {t('goldLoan.downloadExcel')}
                                </button>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* ── RBI 2026 rules info card (always visible, collapsed by default) ── */}
                <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                    <button onClick={() => setShowRBIRules(s => !s)} className="w-full flex items-center justify-between">
                        <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: c.text }}>
                            <ShieldCheck size={14} className="text-blue-500" /> {t('goldLoan.rbiRulesTitle')}
                        </h3>
                        {showRBIRules ? <ChevronUp size={16} style={{ color: c.textSecondary }} /> : <ChevronDown size={16} style={{ color: c.textSecondary }} />}
                    </button>
                    {showRBIRules && (
                        <div className="space-y-2 mt-3 text-[11px]" style={{ color: c.textSecondary }}>
                            <div>
                                <p className="font-bold" style={{ color: c.text }}>{t('goldLoan.rbiLtvTitle')}</p>
                                <ul className="list-disc list-inside space-y-0.5 ml-1">
                                    <li>{t('goldLoan.rbiTier1')}</li>
                                    <li>{t('goldLoan.rbiTier2')}</li>
                                    <li>{t('goldLoan.rbiTier3')}</li>
                                </ul>
                            </div>
                            <p>• <span className="font-bold" style={{ color: c.text }}>{t('goldLoan.rbiBulletCap')}</span></p>
                            <p>• <span className="font-bold" style={{ color: c.text }}>{t('goldLoan.rbiGoldReturn')}</span></p>
                            <p>• <span className="font-bold" style={{ color: c.text }}>{t('goldLoan.rbiAcceptedGold')}</span></p>
                            <p>• <span className="font-bold" style={{ color: c.text }}>{t('goldLoan.rbiMaxPledge')}</span></p>
                            <p>• <span className="font-bold" style={{ color: c.text }}>{t('goldLoan.rbiValuationBasis')}</span></p>
                            <p className="italic pt-2 border-t" style={{ borderColor: c.border }}>{t('goldLoan.rbiSource')}</p>
                        </div>
                    )}
                </div>

                {/* ── Disclaimer ── */}
                <DisclaimerComponent module="goldLoan" />
            </div>
        </div>
    );
}
