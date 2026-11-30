import { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import {
    ArrowLeft, Info, Share2, ChevronDown, ChevronUp, Save, Check, Download,
    Calculator, TrendingDown, FileText, ChevronLeft, ChevronRight, Trash2
} from 'lucide-react';
import { nativeShare } from '../utils/nativeShare';
import { useAppColors } from '../theme/useAppColors';
import { lightColors } from '../theme/colors';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Chart as ChartJS, ArcElement, Tooltip, Legend,
    CategoryScale, LinearScale, BarElement, PointElement, LineElement, Title,
} from 'chart.js';
import { Pie } from 'react-chartjs-2';
import NumberInput from '../components/NumberInput';
import LoanTrackerCard from '../components/LoanTrackerCard';
import { TrackerFullSection } from '../components/TrackerStartCard';
import { useLoanPrefill } from '../hooks/useLoanPrefill';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';
import DisclaimerComponent from '../components/DisclaimerComponent';
import LiveLoanStatus from '../components/LiveLoanStatus';
import { calculateLiveLoanStatus, type LoanProfile } from '../utils/loanStatusEngine';

import {
    calculateReducingEMI, calculateFlatEMI, calculateEffectiveRate,
    calculateForeclosure, calculatePrepaymentSavings,
    formatINR, formatINRShort,
    LOAN_TYPE_CONFIGS, type AmortizationRow, type ForeclosureResult, type PrepaymentInsight,
} from '../utils/calculations';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { exportToPDF, exportToExcel, dateTag, emiMonthLabel, emiYearRange, type ExportConfig } from '../utils/exportReport';
import CalculatorInfoModal from '../components/CalculatorInfoModal';
import CibilAdvisoryCard from '../components/CibilAdvisoryCard';
import CibilBadge from '../components/CibilBadge';
import { useCibil } from '../context/CibilContext';
import ShareableCard from '../components/ShareableCard';
import { triggerCalcNotification } from '../services/calcNotifications';
import { amountInWords, formatDateUI } from '../utils/uiLocale';
import { parseLocalDate, toLocalDateStr, todayStr } from '../utils/dateUtils';
import { loanTypeLabel } from '../utils/loanUi';

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement, PointElement, LineElement, Title);

const loanTypes = Object.keys(LOAN_TYPE_CONFIGS);
const ROWS_PER_PAGE = 12;

/** The loan type an address opens (/calculator/car-loan → Car Loan); the generic EMI route opens Home Loan. */
function loanTypeForPath(path: string): string {
    if (path.includes('car-loan')) return 'Car Loan';
    if (path.includes('personal-loan')) return 'Personal Loan';
    if (path.includes('education-loan')) return 'Education Loan';
    return 'Home Loan';
}
/** The tool id of the address (calculatorList ids), stored with saved and history entries. */
function toolIdForPath(path: string): string {
    if (path.includes('car-loan')) return 'car-loan';
    if (path.includes('personal-loan')) return 'personal-loan';
    if (path.includes('education-loan')) return 'education-loan';
    if (path.includes('home-loan')) return 'home-loan';
    return 'loan-emi';
}
const EMI_TOOL_IDS = ['home-loan', 'personal-loan', 'education-loan', 'loan-emi', 'car-loan'] as const;
/** Home loans are usually floating rate; car, personal and education loans are often fixed. */
const defaultRateType = (lt: string): 'floating' | 'fixed' => (lt === 'Home Loan' ? 'floating' : 'fixed');
/** The info sheet text of each loan type. */
const INFO_KEYS: Record<string, string> = {
    'Home Loan': 'calcInfo.homeLoanDesc', 'Car Loan': 'calcInfo.carLoanDesc',
    'Personal Loan': 'calcInfo.personalLoanDesc', 'Education Loan': 'calcInfo.educationLoanDesc',
};

export default function EMICalculator() {
    const { t } = useTranslation();
    useTrackCalculator();
    const navigate = useNavigate();

    // ─── State ──────────────────────────────────────────────────────────
    const location = useLocation();
    // A saved loan opened from My Loans (or Back from it): ?loan=<id> fills the same values in.
    const prefill = useLoanPrefill();
    // The loan type the screen opens with (a saved loan's, else the address's); its defaults are the
    // starting values, so no effect has to overwrite them after the first render.
    const initialType = useRef(prefill && prefill.calculatorType in LOAN_TYPE_CONFIGS ? prefill.calculatorType : loanTypeForPath(location.pathname)).current;
    const [loanType, setLoanType] = useState(initialType);
    // Floating or fixed rate: decides whether closing early has a charge (tracker card).
    const [rateType, setRateType] = useState<'floating' | 'fixed'>(() => prefill?.loanType ?? defaultRateType(initialType));
    const [method, setMethod] = useState<'reducing' | 'flat'>(prefill?.method ?? 'reducing');
    const [principal, setPrincipal] = useState(prefill?.loanAmount ?? 3000000);
    const [rate, setRate] = useState(prefill?.annualRate ?? LOAN_TYPE_CONFIGS[initialType].defaultRate);
    const prefillYears = !!prefill && prefill.tenureMonths % 12 === 0;
    const [tenure, setTenure] = useState(prefill ? (prefillYears ? prefill.tenureMonths / 12 : prefill.tenureMonths) : Math.min(20, LOAN_TYPE_CONFIGS[initialType].maxTenureYears));
    const [tenureUnit, setTenureUnit] = useState<'months' | 'years'>(prefill && !prefillYears ? 'months' : 'years');
    // Set when a saved calculation brings its own loan type: that type's defaults must not replace its values.
    const keepPrefill = useRef(false);
    // The loan type whose defaults are on screen: defaults are applied only when the type really changes
    // (also safe when React runs effects twice in development).
    const appliedType = useRef(initialType);

    const [showAmortization, setShowAmortization] = useState(false);
    const [amortPage, setAmortPage] = useState(0);
    const [isSaved, setIsSaved] = useState(false);
    const [savedId, setSavedId] = useState<string | null>(null);
    const [showInfo, setShowInfo] = useState(false);
    const [monthlyIncome, setMonthlyIncome] = useState(0);
    const { profile: cibilProfile } = useCibil();
    const cibilScore = cibilProfile?.isNTC ? 0 : (cibilProfile?.score ?? 750);

    // Live Loan Tracker state
    const [loanStartDate, setLoanStartDate] = useState(prefill?.disbursementDate ?? '');
    const [emiDueDay, setEmiDueDay] = useState(prefill?.emiDueDay ?? 5);

    // Foreclosure state
    const [showForeclosure, setShowForeclosure] = useState(false);
    const [foreclosureMonths, setForeclosureMonths] = useState(24);
    // No charge is assumed: the user enters the one in their loan agreement (floating-rate loans to
    // individuals have none, RBI Pre-payment Charges on Loans Directions 2025, para 5(i)).
    const [foreclosureChargePercent, setForeclosureChargePercent] = useState(0);

    // Part-payment what-if state
    const [showPrepay, setShowPrepay] = useState(false);
    const [prepayAmount, setPrepayAmount] = useState(200000);
    const [prepayMonth, setPrepayMonth] = useState(12);
    const [prepayMode, setPrepayMode] = useState<'tenure' | 'emi'>('tenure');

    // Pay-more / finish-early state (two directions: "I'll pay ₹X/month"
    // and "I want to finish in N months → what EMI?")
    const [showPayMore, setShowPayMore] = useState(false);
    const [payMode, setPayMode] = useState<'higher' | 'target'>('higher');
    const [higherEmi, setHigherEmi] = useState(0);      // 0 = use suggested
    const [targetMonths, setTargetMonths] = useState(0); // 0 = use suggested

    const { addHistory, addSaved, removeSaved, updateSaved, savedCalculations } = useCalculatorStore();
    const chartRef = useRef<any>(null);

    const c = useAppColors();
    const config = LOAN_TYPE_CONFIGS[loanType];
    const months = tenureUnit === 'years' ? tenure * 12 : tenure;
    // The tenure as entered: "18 months" when entered in months, "20 years" when entered in years
    // (never 18 months rounded to "2 years"). English for the reports, translated for the screen.
    const tenureInYears = tenureUnit === 'years';
    const tenureEn = tenureInYears ? `${tenure} years` : `${months} months`;
    const toolId = toolIdForPath(location.pathname);

    // Each address opens the loan it names, also when the screen is reused for another address
    // (Car Loan from the Education Loan screen): the first render already took it from the address.
    const lastPath = useRef(location.pathname);
    useEffect(() => {
        if (lastPath.current === location.pathname) return;
        lastPath.current = location.pathname;
        setLoanType(loanTypeForPath(location.pathname));
    }, [location.pathname]);

    // Auto-update defaults when loan type changes
    useEffect(() => {
        if (appliedType.current === loanType) return;
        appliedType.current = loanType;
        // A saved calculation of another loan type keeps its own rate and tenure.
        if (keepPrefill.current) { keepPrefill.current = false; return; }
        const c = LOAN_TYPE_CONFIGS[loanType];
        setRate(c.defaultRate);
        setRateType(defaultRateType(loanType));
        if (tenureUnit === 'years') {
            setTenure(Math.min(tenure, c.maxTenureYears));
        } else {
            setTenure(Math.min(tenure, c.maxTenureYears * 12));
        }
    }, [loanType]);

    // ─── Education loan: course + grace period ─────────────────────────
    // Optional, Education Loan only (0 = no study period, exactly as before). Interest runs on the amount
    // disbursed during these months; by default it is simple interest added to the loan when repayment
    // starts (each loan letter says how): the EMIs then repay the larger amount over the repayment tenure.
    const [studyMonths, setStudyMonths] = useState(0);
    const studyM = loanType === 'Education Loan' ? studyMonths : 0;
    const studyInterest = studyM > 0 ? Math.round(principal * rate / 100 * studyM / 12) : 0;
    /** What the EMIs repay: the amount borrowed plus the study-period interest. */
    const loanAmount = principal + studyInterest;
    // ─── Calculations ───────────────────────────────────────────────────
    const result = useMemo(() => {
        if (method === 'reducing') return calculateReducingEMI(loanAmount, rate, months);
        const r = calculateFlatEMI(loanAmount, rate, months);
        return { ...r, schedule: [] as AmortizationRow[] };
    }, [loanAmount, rate, months, method]);

    const effectiveRate = useMemo(() => method === 'flat' ? calculateEffectiveRate(rate, months) : null, [method, rate, months]);

    // The months already paid can never reach the tenure: keep the field itself within it, so the field,
    // the figures and the report all use the same number (a 12-month loan shows 11, not 24).
    useEffect(() => {
        setForeclosureMonths((m) => Math.min(Math.max(1, m), Math.max(1, months - 1)));
    }, [months]);

    const foreclosureResult = useMemo((): ForeclosureResult | null => {
        if (!showForeclosure || method !== 'reducing' || result.schedule.length <= 1) return null;
        // Clamp so the default (24) can't exceed short schedules (<25 months),
        // where calculateForeclosure would return null and blank the simulator.
        const effectiveFcMonths = Math.min(Math.max(1, foreclosureMonths), result.schedule.length - 1);
        return calculateForeclosure(result.schedule, effectiveFcMonths, foreclosureChargePercent);
    }, [showForeclosure, foreclosureMonths, foreclosureChargePercent, result.schedule, method]);

    const prepayInsight = useMemo((): PrepaymentInsight | null => {
        if (method !== 'reducing' || !result.emi) return null;
        return calculatePrepaymentSavings(loanAmount, rate, months, result.emi);
    }, [loanAmount, rate, months, result.emi, method]);

    // ─── Part-Payment What-If ──────────────────────────────────────────
    // One lump-sum part-payment at month M, with the banker's choice both
    // ways: keep the EMI and finish early (reduce tenure) vs keep the tenure
    // and lower the EMI. Reduce-tenure always saves more interest — showing
    // both makes that visible instead of asserting it.
    const prepayResult = useMemo(() => {
        if (!showPrepay || method !== 'reducing' || result.emi <= 0 || prepayAmount <= 0 || rate <= 0) return null;
        const r = rate / 12 / 100;
        const n = months;
        const emi = result.emi;
        const m = Math.min(Math.max(1, prepayMonth), n - 1);
        let bal = loanAmount, interestPre = 0;
        for (let i = 1; i <= m; i++) {
            const int = bal * r;
            interestPre += int;
            bal = bal + int - emi;
        }
        if (bal <= prepayAmount) return { clearsLoan: true as const, outstanding: Math.round(bal), month: m };
        const balAfter = bal - prepayAmount;

        // Reduce tenure: same EMI on the lower balance
        let bT = balAfter, intT = 0, k = 0;
        while (bT > 0.5 && k < n * 2) {
            const int = bT * r;
            intT += int;
            bT = bT + int - emi;
            k++;
        }
        const tenureMonthsNew = m + k;

        // Reduce EMI: same remaining tenure, re-amortized EMI
        const rem = n - m;
        const pow = Math.pow(1 + r, rem);
        const newEmi = balAfter * r * pow / (pow - 1);
        const intE = newEmi * rem - balAfter;

        return {
            clearsLoan: false as const,
            month: m,
            tenure: { monthsSaved: n - tenureMonthsNew, interestSaved: Math.round(result.totalInterest - (interestPre + intT)) },
            emiMode: { emiDrop: Math.round(emi - newEmi), newEmi: Math.round(newEmi), interestSaved: Math.round(result.totalInterest - (interestPre + intE)) },
        };
    }, [showPrepay, method, result.emi, result.totalInterest, loanAmount, rate, months, prepayAmount, prepayMonth]);

    // ─── Pay More, Finish Early ────────────────────────────────────────
    // Direction 1 ('higher'): user names a bigger monthly payment → simulate
    // to get the real payoff month (handles the final partial month), months
    // saved, interest saved, and the calendar payoff date.
    // Direction 2 ('target'): user names a finish line in months → closed-form
    // re-amortized EMI for that tenure, plus the same savings readout.
    const suggestedHigherEmi = result.emi > 0 ? Math.ceil((result.emi * 1.1) / 500) * 500 : 0;
    const suggestedTargetMonths = Math.max(6, Math.round(months * 0.75));
    const payMoreResult = useMemo(() => {
        if (!showPayMore || method !== 'reducing' || result.emi <= 0 || rate <= 0 || months <= 1) return null;
        const r = rate / 12 / 100;
        const E0 = result.emi;
        // The k-th payment falls k months after the loan started: the start date in the tracker card when
        // one is entered (a loan already running), else today (a new loan).
        const payoffDate = (k: number) => {
            const d = /^\d{4}-\d{2}-\d{2}$/.test(loanStartDate) ? parseLocalDate(loanStartDate) : new Date();
            const dd = new Date(d.getFullYear(), d.getMonth() + k, 1);
            return formatDateUI(dd, { month: 'short', year: 'numeric' });
        };
        if (payMode === 'higher') {
            const E = higherEmi > 0 ? higherEmi : suggestedHigherEmi;
            if (E <= E0 || E <= loanAmount * r) return { invalid: true as const };
            let bal = loanAmount, tot = 0, k = 0;
            while (bal > 0.5 && k < months * 2) {
                const int = bal * r;
                tot += int;
                bal = bal + int - E;
                k++;
            }
            return {
                invalid: false as const, mode: 'higher' as const,
                newEmi: E, extra: E - E0, monthsNew: k, monthsSaved: months - k,
                interestSaved: Math.round(result.totalInterest - tot),
                payoff: payoffDate(k),
            };
        }
        const m = Math.min(months - 1, Math.max(3, targetMonths > 0 ? targetMonths : suggestedTargetMonths));
        const pow = Math.pow(1 + r, m);
        const E = loanAmount * r * pow / (pow - 1);
        return {
            invalid: false as const, mode: 'target' as const,
            newEmi: Math.round(E), extra: Math.round(E - E0), monthsNew: m, monthsSaved: months - m,
            interestSaved: Math.round(result.totalInterest - (E * m - loanAmount)),
            payoff: payoffDate(m),
        };
    }, [showPayMore, payMode, higherEmi, targetMonths, method, result.emi, result.totalInterest, loanAmount, rate, months, suggestedHigherEmi, suggestedTargetMonths, loanStartDate]);

    // ─── Live Loan Profile ─────────────────────────────────────────────
    // With a study period the EMIs start after it: the tracker counts the loan from the month repayment
    // starts (start date + course and grace months), on the amount with the study interest added. While
    // the study period runs there is no EMI position yet: the card says when the EMIs begin.
    const repaymentStart = useMemo(() => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(loanStartDate) || studyM <= 0) return loanStartDate;
        const d = parseLocalDate(loanStartDate);
        const first = new Date(d.getFullYear(), d.getMonth() + studyM, 1);
        const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
        return toLocalDateStr(new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), last)));
    }, [loanStartDate, studyM]);
    const studyRunning = studyM > 0 && !!repaymentStart && repaymentStart > todayStr();
    const loanProfile = useMemo<LoanProfile | null>(() => {
        if (!loanStartDate || !result || result.emi <= 0 || studyRunning) return null;
        return {
            loanAmount: loanAmount,
            annualRate: rate,
            tenureMonths: months,
            emiAmount: result.emi,
            disbursementDate: repaymentStart,
            emiDueDay,
            loanType: rateType,
            method,
        };
    }, [loanStartDate, repaymentStart, studyRunning, emiDueDay, loanAmount, rate, months, result, method, rateType]);
    /** All the interest of the loan: the study period's and the EMIs'. */
    const totalInterestAll = studyInterest + result.totalInterest;
    const loanCategory = loanType === 'Home Loan' ? 'home_loan' : loanType === 'Car Loan' ? 'car_loan' : loanType === 'Education Loan' ? 'education_loan' : 'personal_loan';

    // ─── Amortization pagination ────────────────────────────────────────
    const totalPages = Math.ceil((result.schedule?.length || 0) / ROWS_PER_PAGE);
    const pagedSchedule = useMemo(() => {
        if (!result.schedule) return [];
        const start = amortPage * ROWS_PER_PAGE;
        return result.schedule.slice(start, start + ROWS_PER_PAGE);
    }, [result.schedule, amortPage]);

    // ─── Chart Data ─────────────────────────────────────────────────────
    const chartData = {
        labels: [t('emi.principal'), t('emi.interest')],
        datasets: [{
            data: [principal, totalInterestAll],
            backgroundColor: [c.chartPrincipal, c.chartInterest],
            borderColor: [c.card, c.card],
            borderWidth: 2,
        }]
    };

    // ─── Smart Insights ─────────────────────────────────────────────────
    const insights = useMemo(() => {
        const items: { type: 'warning' | 'caution' | 'positive' | 'tip'; text: string }[] = [];

        // Facts, not advice (owner decision G2-39): the share of income the EMI takes, and when the interest
        // is more than the loan.
        if (monthlyIncome > 0) {
            const emiRatio = (result.emi / monthlyIncome) * 100;
            items.push({ type: 'tip', text: t('loanUi.emiShareOfIncome', { pct: emiRatio.toFixed(0) }) });
        }

        if (totalInterestAll > principal) {
            items.push({ type: 'tip', text: t('loanUi.interestMoreThanLoan', { amount: formatINR(totalInterestAll) }) });
        }

        if (prepayInsight && prepayInsight.interestSaved > 10000) {
            items.push({ type: 'tip', text: t('emi.prepayTip', 'Paying just {{extra}} extra/month saves {{saved}} and closes loan {{months}} months earlier.', { extra: formatINR(prepayInsight.extraMonthlyAmount), saved: formatINR(prepayInsight.interestSaved), months: prepayInsight.monthsSaved }) });
        }

        return items;
    }, [result.emi, totalInterestAll, monthlyIncome, principal, prepayInsight, t]);

    // ─── Saved calculations ─────────────────────────────────────────────
    // Every input of the screen, with the interest method as the mode: what history and Save store and
    // what reopening (?saved=<id>) puts back. Keys stay stable; older saves ({ principal, rate, months,
    // method, loanType, name, enableReminder, reminderDate }) are read in useSavedPrefill below.
    // loanKind / tenureValue / tenureIn / rateType / startDate carry no label, so the Saved card lists
    // only the figures the screen names (amount, rate, tenure in months).
    const savedInputs = useMemo<Record<string, unknown>>(() => ({
        mode: method, principal, rate, months, tenureValue: tenure, tenureIn: tenureUnit, loanKind: loanType, rateType,
        ...(studyM > 0 ? { studyMonths: studyM } : {}),
        ...(loanStartDate ? { startDate: loanStartDate, emiDueDay } : {}),
    }), [method, principal, rate, months, tenure, tenureUnit, loanType, rateType, studyM, monthlyIncome, loanStartDate, emiDueDay]);
    const savedLabels: Record<string, string> = {
        primary: 'emi.monthlyEmi', principal: 'emi.loanAmount', rate: 'emi.interestRate', months: 'saved.label.months',
        monthlyIncome: 'emi.yourMonthlyIncome', studyMonths: 'emi.studyMonths', studyInterest: 'emi.studyInterest', emi: 'emi.monthlyEmi', totalInterest: 'emi.totalInterest', totalPayment: 'emi.totalPayment',
    };

    useSavedPrefill(EMI_TOOL_IDS, (v) => {
        const lt = typeof v.loanKind === 'string' && v.loanKind in LOAN_TYPE_CONFIGS ? v.loanKind
            : typeof v.loanType === 'string' && v.loanType in LOAN_TYPE_CONFIGS ? v.loanType : loanType;
        // The loan type's own defaults must not overwrite the saved rate and tenure.
        if (lt !== loanType) { keepPrefill.current = true; setLoanType(lt); }
        const m = v.mode === 'flat' || v.method === 'flat' ? 'flat' : 'reducing';
        setMethod(m);
        setPrincipal(savedNumber(v.principal, principal));
        setRate(savedNumber(v.rate, rate));
        const n = savedNumber(v.months, months);
        const unit = v.tenureIn === 'months' || v.tenureIn === 'years' ? v.tenureIn : (n % 12 === 0 ? 'years' : 'months');
        setTenureUnit(unit);
        setTenure(savedNumber(v.tenureValue, unit === 'years' ? n / 12 : n));
        setRateType(v.rateType === 'fixed' || v.rateType === 'floating' ? v.rateType : defaultRateType(lt));
        setMonthlyIncome(savedNumber(v.monthlyIncome, 0));
        setStudyMonths(savedNumber(v.studyMonths, 0));
        if (typeof v.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.startDate)) {
            setLoanStartDate(v.startDate);
            setEmiDueDay(savedNumber(v.emiDueDay, emiDueDay));
        }
    });

    // A loan of one month is paid in one go: its EMI is that single payment (the rounded-up EMI would be
    // ₹1 more than what is actually paid).
    const shownEmi = method === 'reducing' && months === 1 ? Math.round(result.totalPayment) : result.emi;
    const savedResult = { primary: shownEmi, emi: shownEmi, ...(studyInterest > 0 ? { studyInterest } : {}), totalInterest: totalInterestAll, totalPayment: result.totalPayment };

    // ─── History Tracking ───────────────────────────────────────────────
    useEffect(() => {
        const timer = setTimeout(() => {
            addHistory({
                id: `EMI-${Date.now()}`,
                calculatorId: toolId,
                calculatorType: 'Loan EMI Calculator',
                inputValues: savedInputs,
                resultValues: savedResult,
                labels: savedLabels,
                timestamp: Date.now()
            });
        }, 1000);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedInputs, shownEmi, result.totalPayment, toolId, addHistory]);

    // ─── Reset Save State on Input Change ───────────────────────────────
    useEffect(() => {
        setIsSaved(false);
        setSavedId(null); // Also clear savedId when inputs change to allow saving as new
    }, [savedInputs]);

    const handleSave = () => {
        const name = `${loanType} - ${formatINRShort(principal)} - ${tenureInYears ? `${tenure}yr` : `${months}mo`}`;
        const inputVars = { ...savedInputs, name };

        const newId = savedId || `EMI-Save-${Date.now()}`;
        if (savedId) {
            updateSaved(savedId, inputVars, savedResult);
        } else {
            addSaved({
                id: newId,
                calculatorId: toolId,
                calculatorType: 'Loan EMI Calculator',
                inputValues: inputVars,
                resultValues: savedResult,
                labels: savedLabels,
                timestamp: Date.now()
            });
            setSavedId(newId);
        }
        setIsSaved(true);

        triggerCalcNotification({
            type: 'emi_saved',
            metadata: {
                calcId: newId,
                loanName: name,
                loanType: loanType,
                principal: principal,
                rate: rate,
                tenureYears: tenureInYears ? tenure : months / 12,
                tenureMonths: tenureInYears ? undefined : months,
                route: location.pathname,
                emi: shownEmi
            }
        });
    };

    const handleRemove = () => {
        if (savedId) {
            removeSaved(savedId);
            setSavedId(null);
            setIsSaved(false);
        }
    };

    // Saved already: an entry of this screen with exactly these inputs (its name aside).
    const isAlreadySaved = useMemo(() => {
        const want = JSON.stringify(savedInputs);
        return savedCalculations.some(s => {
            if (s.calculatorType !== 'Loan EMI Calculator' && !(s.calculatorId && (EMI_TOOL_IDS as readonly string[]).includes(s.calculatorId))) return false;
            const { name: _name, ...rest } = s.inputValues || {};
            return JSON.stringify(rest) === want;
        });
    }, [savedCalculations, savedInputs]);

    // ─── Shared export helpers ────────────────────────────────────────
    const buildExtraTables = (): ExportConfig['additionalTables'] => {
        const tables: NonNullable<ExportConfig['additionalTables']> = [];
        if (foreclosureResult && showForeclosure) {
            // The months the figures were worked out for (the same number the screen shows).
            const emisPaid = foreclosureResult.monthsPaid * result.emi;
            const totalCostClose = emisPaid + foreclosureResult.totalSettlement;
            tables.push({
                title: 'Foreclosure Simulation',
                columns: ['Metric', 'Amount'],
                rows: [
                    ['Months Paid', String(foreclosureResult.monthsPaid)],
                    ['EMIs Paid So Far', formatINR(emisPaid)],
                    ['Outstanding Principal', formatINR(foreclosureResult.outstandingPrincipal)],
                    ['Interest Already Paid', formatINR(foreclosureResult.totalInterestPaid)],
                    ['Foreclosure Charge (' + foreclosureChargePercent + '%)', formatINR(foreclosureResult.foreclosureCharge)],
                    ['Pay Bank Today (Settlement)', formatINR(foreclosureResult.totalSettlement)],
                    ['Interest You Skip', formatINR(foreclosureResult.interestSaved)],
                    ['---', '---'],
                    ['Total Cost if Close Today', formatINR(totalCostClose)],
                    ['Total Cost if Full Term', formatINR(result.totalPayment)],
                    ['Total Savings', formatINR(result.totalPayment - totalCostClose)],
                    ['Net Benefit (Saved - Charge)', formatINR(foreclosureResult.netBenefit)],
                ],
            });
        }
        if (prepayInsight && prepayInsight.interestSaved > 0) {
            tables.push({
                title: 'Prepayment What-If (10% Extra EMI)',
                columns: ['Metric', 'Value'],
                rows: [
                    ['Current EMI', formatINR(result.emi)],
                    ['Extra Amount/Month (10%)', formatINR(prepayInsight.extraMonthlyAmount)],
                    ['New EMI', formatINR(result.emi + prepayInsight.extraMonthlyAmount)],
                    ['Original Tenure', months + ' months'],
                    ['New Tenure', prepayInsight.newTenureMonths + ' months'],
                    ['Months Saved', String(prepayInsight.monthsSaved)],
                    ['Interest Saved', formatINR(prepayInsight.interestSaved)],
                ],
            });
        }
        if (loanProfile) {
            const liveStatus = calculateLiveLoanStatus(loanProfile);
            if (!liveStatus.loanNotStarted) {
                tables.push({
                    title: `Live Status (as of ${new Date().toLocaleDateString('en-IN')})`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['EMIs Paid', String(liveStatus.emisPaid)],
                        ['Principal Outstanding', formatINR(liveStatus.principalOutstanding)],
                        ['Interest Paid So Far', formatINR(liveStatus.interestPaidSoFar)],
                        ['Total Paid So Far', formatINR(liveStatus.totalPaidSoFar)],
                        ['Next EMI Date', liveStatus.nextEmiDate],
                        ['Daily Interest', formatINR(liveStatus.dailyInterest)],
                        ['Settlement Amount Today', formatINR(liveStatus.totalSettlementToday)],
                        ['Interest Saved if Closed Today', formatINR(liveStatus.interestSavedIfCloseToday)],
                    ],
                });
            }
        }
        return tables.length > 0 ? tables : undefined;
    };

    // ─── PDF Export ─────────────────────────────────────────────────────
    // PDF: English labels — jsPDF Helvetica doesn't support Indian scripts
    const handleDownloadPDF = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;

        // Build yearly breakdown from monthly schedule — with real calendar
        // ranges ("Year 1 (Aug 2026 - Jul 2027)") anchored on the disbursement
        // date when entered, else today.
        const schedule = result.schedule || [];
        const yearlyRows: Array<[string, string, string, string]> = [];
        for (let y = 1; y <= Math.ceil(months / 12); y++) {
            const monthSlice = schedule.filter((r: any) => r.month > (y-1)*12 && r.month <= y*12);
            if (monthSlice.length === 0) continue;
            const princPaid = monthSlice.reduce((s: number, r: any) => s + r.principal, 0);
            const intPaid = monthSlice.reduce((s: number, r: any) => s + r.interest, 0);
            const closing = monthSlice[monthSlice.length - 1]?.closingBalance ?? 0;
            yearlyRows.push([
                `${y} (${emiYearRange(repaymentStart, y)})`,
                `INR ${Math.round(princPaid).toLocaleString('en-IN')}`,
                `INR ${Math.round(intPaid).toLocaleString('en-IN')}`,
                `INR ${Math.round(closing).toLocaleString('en-IN')}`,
            ]);
        }

        const config: ExportConfig = {
            title: `${loanType} EMI Report`,
            subtitle: `${method === 'flat' ? 'Flat Rate' : 'Reducing Balance'} Method`,
            inputs: [
                { label: 'Loan Amount', value: `INR ${principal.toLocaleString('en-IN')}` },
                { label: 'Annual Interest Rate', value: `${rate}% p.a.` },
                { label: 'Loan Tenure', value: tenureInYears ? `${tenureEn} (${months} months)` : tenureEn },
                { label: 'Interest Method', value: method === 'flat' ? 'Flat Rate' : 'Reducing Balance' },
                ...(studyM > 0 ? [{ label: 'Course + grace period', value: ` months (simple interest added when repayment starts)` }] : []),
            ],
            results: [
                { label: 'Monthly EMI', value: `INR ${Math.round(shownEmi).toLocaleString('en-IN')}` },
                ...(studyInterest > 0 ? [{ label: 'Interest added for the study period', value: `INR ${studyInterest.toLocaleString('en-IN')}` }, { label: 'Interest on the EMIs', value: `INR ${Math.round(result.totalInterest).toLocaleString('en-IN')}` }] : []),
                { label: 'Total Interest', value: `INR ${Math.round(totalInterestAll).toLocaleString('en-IN')}` },
                { label: 'Total Payment', value: `INR ${Math.round(result.totalPayment).toLocaleString('en-IN')}` },
                { label: 'Loan Amount', value: `INR ${principal.toLocaleString('en-IN')}` },
            ],
            chart: {
                type: 'pie',
                segments: [
                    // The report is on white paper: the light-theme principal/interest pair.
                    { label: 'Principal Amount', value: principal, color: lightColors.chartPrincipal },
                    { label: 'Total Interest', value: totalInterestAll, color: lightColors.chartInterest },
                ],
            },
            projectionTitle: 'Amortization Schedule',
            scheduleNote: 'Your lender may round the EMI slightly differently.',
            projectionColumns: ['Month', 'EMI (INR)', 'Principal (INR)', 'Interest (INR)', 'Balance (INR)'],
            projectionRows: schedule.map((r: any) => [
                `${r.month} - ${emiMonthLabel(repaymentStart, r.month)}`,
                Math.round(r.emi),
                Math.round(r.principal),
                Math.round(r.interest),
                Math.round(r.closingBalance),
            ]),
            additionalTables: [
                ...(yearlyRows.length > 0 ? [{
                    title: 'Year-wise Summary',
                    columns: ['Year', 'Principal Paid', 'Interest Paid', 'Closing Balance'],
                    rows: yearlyRows as (string | number)[][],
                }] : []),
                ...(buildExtraTables() ?? []),
            ],
            filename: `FinCalix_${loanType.replace(/\s+/g,'')}_Report_${tag}`,
        };
        await exportToPDF(config);
    };

    // PDF: English labels — jsPDF Helvetica doesn't support Indian scripts
    const handleDownloadExcel = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const schedule = result.schedule || [];

        const config: ExportConfig = {
            title: `${loanType} EMI Report`,
            inputs: [
                { label: 'Loan Amount', value: `INR ${principal.toLocaleString('en-IN')}` },
                { label: 'Annual Interest Rate', value: `${rate}% p.a.` },
                { label: 'Loan Tenure', value: tenureInYears ? `${tenureEn} (${months} months)` : tenureEn },
                { label: 'Interest Method', value: method === 'flat' ? 'Flat Rate' : 'Reducing Balance' },
                ...(studyM > 0 ? [{ label: 'Course + grace period', value: ` months (simple interest added when repayment starts)` }] : []),
            ],
            results: [
                { label: 'Monthly EMI', value: `INR ${Math.round(shownEmi).toLocaleString('en-IN')}` },
                ...(studyInterest > 0 ? [{ label: 'Interest added for the study period', value: `INR ${studyInterest.toLocaleString('en-IN')}` }, { label: 'Interest on the EMIs', value: `INR ${Math.round(result.totalInterest).toLocaleString('en-IN')}` }] : []),
                { label: 'Total Interest', value: `INR ${Math.round(totalInterestAll).toLocaleString('en-IN')}` },
                { label: 'Total Payment', value: `INR ${Math.round(result.totalPayment).toLocaleString('en-IN')}` },
            ],
            projectionTitle: 'Amortization Schedule',
            scheduleNote: 'Your lender may round the EMI slightly differently.',
            projectionColumns: ['Month', 'EMI', 'Principal (INR)', 'Interest (INR)', 'Outstanding Balance'],
            projectionRows: schedule.map((r: any) => [
                `${r.month} - ${emiMonthLabel(repaymentStart, r.month)}`,
                Math.round(r.emi),
                Math.round(r.principal),
                Math.round(r.interest),
                Math.round(r.closingBalance),
            ]),
            additionalTables: buildExtraTables(),
            filename: `FinCalix_${loanType.replace(/\s+/g,'')}_Report_${tag}`,
        };
        await exportToExcel(config);
    };

    // ─── Insight styles ─────────────────────────────────────────────────
    const insightStyle = (type: string) => {
        switch (type) {
            case 'warning': return { bg: 'bg-red-50 dark:bg-red-500/10', border: 'border-red-200 dark:border-red-500/30', text: 'text-red-700 dark:text-red-400', icon: '⚠️' };
            case 'caution': return { bg: 'bg-amber-50 dark:bg-amber-500/10', border: 'border-amber-200 dark:border-amber-500/30', text: 'text-amber-700 dark:text-amber-400', icon: '⚡' };
            case 'positive': return { bg: 'bg-emerald-50 dark:bg-emerald-500/10', border: 'border-emerald-200 dark:border-emerald-500/30', text: 'text-emerald-700 dark:text-emerald-400', icon: '✅' };
            case 'tip': return { bg: 'bg-blue-50 dark:bg-blue-500/10', border: 'border-blue-200 dark:border-blue-500/30', text: 'text-blue-700 dark:text-blue-400', icon: '💡' };
            default: return { bg: 'bg-slate-50 dark:bg-slate-500/10', border: 'border-slate-200 dark:border-slate-500/30', text: 'text-slate-700 dark:text-muted-foreground', icon: 'ℹ️' };
        }
    };

    return (
        <div className="min-h-dvh bg-white dark:bg-background animate-fade-in">
            {/* ── Header ───────────────────────────────────────────── */}
            <div className="sticky top-0 z-10 bg-white dark:bg-background  px-4 pt-14 pb-3">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border">
                            <ArrowLeft size={18} className="text-slate-600 dark:text-muted-foreground" />
                        </button>
                        <div>
                            <h1 className="text-lg font-bold text-slate-900 dark:text-foreground">{t('emi.loanAnalytics')}</h1>
                            <p className="text-muted-foreground dark:text-muted-foreground text-xs">{t('emi.bankingGradeEmiCalculator')}</p>
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <button onClick={() => setShowInfo(true)} aria-label={t('calcInfo.aboutTitle')} className="p-2 rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border">
                            <Info size={16} className="text-slate-600 dark:text-muted-foreground" />
                        </button>
                        <button aria-label={t('common.share')} className="p-2 rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border"
                            onClick={() => nativeShare(t('emi.emiCalculator'), t('emi.calculateYourEmi'), window.location.href)}>
                            <Share2 size={16} className="text-slate-600 dark:text-muted-foreground" />
                        </button>
                    </div>
                </div>
            </div>

            <DisclaimerComponent module="emi" />

            <div className="px-4 pb-28">
                {/* CIBIL Badge */}
                <CibilBadge loanType={loanType === 'Home Loan' ? 'home_loan' : loanType === 'Car Loan' ? 'car_loan' : loanType === 'Education Loan' ? 'education_loan' : 'personal_loan'} />

                {/* ── Loan Type Pills ─────────────────────────────── */}
                <div className="flex gap-2 overflow-x-auto hide-scrollbar py-3">
                    {loanTypes.map((lt) => (
                        <button key={lt} onClick={() => setLoanType(lt)}
                            className={`px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${loanType === lt
                                ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-lg shadow-violet-500/20'
                                : 'bg-slate-100 dark:bg-card border border-slate-200 dark:border-border text-slate-600 dark:text-muted-foreground hover:border-slate-400 dark:hover:border-slate-600'
                            }`}>
                            <span>{LOAN_TYPE_CONFIGS[lt].icon}</span>
                            {loanTypeLabel(lt)}
                        </button>
                    ))}
                </div>

                {/* ── Interest Method Toggle ──────────────────────── */}
                <div className="flex rounded-2xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border p-1 mb-4">
                    {(['reducing', 'flat'] as const).map((m) => (
                        <button key={m} onClick={() => setMethod(m)}
                            className={`flex-1 py-2.5 rounded-xl text-xs font-medium transition-all ${method === m
                                ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white'
                                : 'text-muted-foreground dark:text-muted-foreground'
                            }`}>
                            {m === 'reducing' ? `📉 ${t('emi.reducingBalance')}` : `📊 ${t('emi.flatRate')}`}
                        </button>
                    ))}
                </div>

                {/* Flat Rate comparison banner */}
                {effectiveRate && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
                        className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
                        <p className="text-xs text-amber-700 dark:text-amber-300">
                            <span className="font-bold">{t('emi.effectiveRate')}:</span> {t('emi.effectiveRateDescription', { flatRate: rate, reducingRate: effectiveRate.toLocaleString('en-IN', { maximumFractionDigits: 2 }) })}
                        </p>
                    </motion.div>
                )}

                {/* ── Input Fields ────────────────────────────────── */}
                <div className="space-y-3 mb-5">
                    <NumberInput label={t('emi.loanAmount')} value={principal} onChange={setPrincipal}
                        min={config.minAmount} max={config.maxAmount} prefix="₹"
                        helperText={`${formatINR(config.minAmount)} - ${formatINR(config.maxAmount)}`} />

                    <NumberInput label={t('emi.interestRate')} value={rate} onChange={setRate}
                        min={0} max={30} suffix="%" step={0.05} helperText={t('rates.enterLoanRate', "Enter the rate your bank or lender has offered you. You'll find it in your loan offer or sanction letter.")} />

                    {/* Education loan only: the months of study and grace before the EMIs begin (0 = none). */}
                    {loanType === 'Education Loan' && (
                        <NumberInput label={t('emi.studyMonths')} value={studyMonths} onChange={setStudyMonths}
                            min={0} max={84} suffix={` ${t('common.months')}`} helperText={t('emi.studyMonthsHelp')} />
                    )}

                    <div>
                        <div className="flex rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border p-1 mb-2">
                            {(['months', 'years'] as const).map((u) => (
                                <button key={u} onClick={() => {
                                    if (u === 'years' && tenureUnit === 'months') setTenure(Math.round(tenure / 12) || 1);
                                    if (u === 'months' && tenureUnit === 'years') setTenure(tenure * 12);
                                    setTenureUnit(u);
                                }}
                                    className={`flex-1 py-2 rounded-lg text-xs font-medium transition-all capitalize ${tenureUnit === u
                                        ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white'
                                        : 'text-muted-foreground dark:text-muted-foreground'
                                    }`}>
                                    {u === 'months' ? t('common.months') : t('common.years')}
                                </button>
                            ))}
                        </div>
                        <NumberInput label={t('emi.loanTenure')} value={tenure} onChange={setTenure}
                            min={1} max={tenureUnit === 'months' ? config.maxTenureYears * 12 : config.maxTenureYears}
                            suffix={tenureUnit === 'months' ? ` ${t('common.months')}` : ` ${t('common.years')}`}
                            helperText={tenureUnit === 'months' ? `1 - ${config.maxTenureYears * 12} ${t('common.months')}` : `1 - ${config.maxTenureYears} ${t('common.years')}`} />
                    </div>

                    {/* ── Already paying this loan? (entry to the live tracker) ── */}
                    <LoanTrackerCard
                        calculatorId={loanType.toLowerCase().replace(/\s+/g, '-')}
                        loanCategory={loanCategory}
                        date={loanStartDate}
                        onDateChange={setLoanStartDate}
                        emiDueDay={emiDueDay}
                        onEmiDueDayChange={setEmiDueDay}
                        rateType={rateType}
                        onRateTypeChange={setRateType}
                        profile={loanProfile}
                        unavailableNote={studyRunning ? t('emi.studyNotStarted', { month: formatDateUI(parseLocalDate(repaymentStart), { month: 'short', year: 'numeric' }) }) : undefined}
                    />
                </div>

                {/* ── Result Card ─────────────────────────────────── */}
                <motion.div layout className="p-5 rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border shadow-lg dark:shadow-none mb-4">
                    <div className="text-center mb-5">
                        <p className="text-muted-foreground text-sm mb-1">{t('emi.monthlyEmi')}</p>
                        {/* An amount the borrower pays: the normal text colour (green means a gain). */}
                        <motion.p key={shownEmi} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                            className="text-3xl font-bold text-slate-900 dark:text-foreground">
                            {formatINR(shownEmi)}
                        </motion.p>
                        {shownEmi > 100000 && (
                            <p className="text-muted-foreground dark:text-muted-foreground text-[10px] mt-1">({amountInWords(shownEmi)})</p>
                        )}
                    </div>

                    {/* Chart */}
                    <div className="h-44 mb-6 flex justify-center">
                        <Pie ref={chartRef} data={chartData} options={{
                            responsive: true, maintainAspectRatio: false,
                            plugins: {
                                legend: { display: false },
                                tooltip: { enabled: true, backgroundColor: c.card, titleColor: c.text, bodyColor: c.text, borderColor: c.border, borderWidth: 1 },
                            }
                        }} />
                    </div>

                    <div className="grid grid-cols-2 gap-3 mb-5">
                        <div className="text-center p-3 rounded-xl bg-muted/30 border border-slate-200 dark:border-transparent">
                            <div className="flex items-center justify-center gap-1.5 mb-1">
                                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.chartPrincipal }} />
                                <span className="text-slate-600 dark:text-muted-foreground text-[10px] uppercase font-bold tracking-wider">{t('emi.principal')}</span>
                            </div>
                            <p className="text-slate-900 dark:text-foreground font-bold text-sm">{formatINR(principal)}</p>
                            {principal >= 100000 && <p className="text-muted-foreground dark:text-muted-foreground text-[9px] mt-0.5">({amountInWords(principal)})</p>}
                        </div>
                        <div className="text-center p-3 rounded-xl bg-muted/30 border border-slate-200 dark:border-transparent">
                            <div className="flex items-center justify-center gap-1.5 mb-1">
                                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.chartInterest }} />
                                <span className="text-slate-600 dark:text-muted-foreground text-[10px] uppercase font-bold tracking-wider">{t('emi.interest')}</span>
                            </div>
                            <p className="text-slate-900 dark:text-foreground font-bold text-sm">{formatINR(totalInterestAll)}</p>
                            {totalInterestAll >= 100000 && <p className="text-muted-foreground dark:text-muted-foreground text-[9px] mt-0.5">({amountInWords(totalInterestAll)})</p>}
                        </div>
                    </div>

                    {/* With a study period, the interest is made of two parts: the study period's (added to the
                        loan when repayment starts) and the EMIs'. */}
                    {studyInterest > 0 && (
                        <div className="mb-5 space-y-1.5 text-xs" data-study-interest>
                            <div className="flex justify-between gap-3">
                                <span className="text-muted-foreground">{t('emi.studyInterest')}</span>
                                <span className="font-bold text-slate-900 dark:text-foreground shrink-0">{formatINR(studyInterest)}</span>
                            </div>
                            <div className="flex justify-between gap-3">
                                <span className="text-muted-foreground">{t('emi.emiInterest')}</span>
                                <span className="font-bold text-slate-900 dark:text-foreground shrink-0">{formatINR(result.totalInterest)}</span>
                            </div>
                        </div>
                    )}

                    <div className="pt-4 border-t border-slate-200 dark:border-border/40 text-center">
                        <p className="text-muted-foreground text-xs mb-1">{t('emi.totalPayment')}</p>
                        <p className="text-xl font-bold text-slate-900 dark:text-foreground">{formatINR(result.totalPayment)}</p>
                        {result.totalPayment >= 100000 && <p className="text-muted-foreground dark:text-muted-foreground text-[9px] mt-0.5">({amountInWords(result.totalPayment)})</p>}
                    </div>
                    {/* Tax rule (old regime only), confirmed on incometax.gov.in: see scripts/qa-meaning/emi.mjs. */}
                    {loanType === 'Education Loan' && (
                        <p className="text-[11px] text-muted-foreground mt-3 leading-relaxed" data-education-80e>{t('emi.education80E')}</p>
                    )}
                </motion.div>

                {/* ── Smart EMI Insights ──────────────────────────── */}
                <div className="mb-4">
                    <div className="flex items-center gap-1.5 px-1 mb-2">
                        <span className="text-amber-400 text-sm">💡</span>
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{t('emi.smartEmiInsights')}</span>
                    </div>

                    <div className="p-3 rounded-xl bg-white dark:bg-card border border-slate-200 dark:border-border mb-3">
                        <NumberInput label={t('emi.yourMonthlyIncome')} value={monthlyIncome} onChange={setMonthlyIncome}
                            min={0} max={10000000} prefix="₹" helperText={t('emi.enterToSeeAnalysis')} />
                    </div>

                    {insights.map((ins, i) => {
                        const style = insightStyle(ins.type);
                        return (
                            <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: i * 0.1 }}
                                className={`flex items-start gap-3 p-3.5 rounded-xl border mb-2 ${style.bg} ${style.border}`}>
                                <span className="text-sm mt-0.5 flex-shrink-0">{style.icon}</span>
                                <p className={`text-xs font-medium leading-relaxed ${style.text}`}>{ins.text}</p>
                            </motion.div>
                        );
                    })}
                </div>

                {/* ── Amortization Table ──────────────────────────── */}
                {method === 'reducing' && result.schedule && result.schedule.length > 0 && (
                    <div className="mb-4">
                        <button onClick={() => { setShowAmortization(!showAmortization); setAmortPage(0); }}
                            className="w-full py-3.5 rounded-2xl border border-slate-200 dark:border-border text-muted-foreground font-bold text-sm bg-white dark:bg-card flex items-center justify-center gap-2 mb-3 shadow-sm dark:shadow-none">
                            <Calculator size={16} />
                            {showAmortization ? t('emi.hide') : t('emi.view')} {t('emi.amortizationSchedule')}
                            {showAmortization ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>

                        <AnimatePresence>
                            {showAmortization && (
                                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                                    <div className="bg-white dark:bg-card border border-slate-200 dark:border-border rounded-2xl p-3 overflow-x-auto shadow-sm dark:shadow-none">
                                        <table className="w-full text-[10px] min-w-[650px]">
                                            <thead>
                                                <tr className="text-muted-foreground border-b border-slate-200 dark:border-border">
                                                    <th className="py-2 text-left font-semibold">{t('emi.mo')}</th>
                                                    <th className="py-2 text-right font-semibold">{t('emi.opening')}</th>
                                                    <th className="py-2 text-right font-semibold">{t('emi.emi')}</th>
                                                    <th className="py-2 text-right font-semibold">{t('emi.principal')}</th>
                                                    <th className="py-2 text-right font-semibold">{t('emi.interest')}</th>
                                                    <th className="py-2 text-right font-semibold">{t('emi.closing')}</th>
                                                    <th className="py-2 text-right font-semibold">{t('emi.cumP')}</th>
                                                    <th className="py-2 text-right font-semibold">{t('emi.cumI')}</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {pagedSchedule.map((row) => {
                                                    const isYearEnd = row.month % 12 === 0;
                                                    return (
                                                        <tr key={row.month} className={`border-b border-slate-100 dark:border-border/30 ${isYearEnd ? 'bg-violet-50 dark:bg-violet-500/5' : ''}`}>
                                                            <td className={`py-1.5 text-muted-foreground ${isYearEnd ? 'font-bold text-violet-700 dark:text-violet-300' : ''}`}>
                                                                {row.month}
                                                                {isYearEnd && <span className="text-[8px] text-violet-500 dark:text-violet-400 ml-1">Y{row.month / 12}</span>}
                                                            </td>
                                                            <td className="py-1.5 text-right text-muted-foreground dark:text-muted-foreground">{formatINR(row.openingBalance)}</td>
                                                            <td className="py-1.5 text-right text-slate-800 dark:text-foreground font-medium">{formatINR(row.emi)}</td>
                                                            <td className="py-1.5 text-right text-blue-600 dark:text-blue-400">{formatINR(row.principal)}</td>
                                                            <td className="py-1.5 text-right text-amber-600 dark:text-amber-400">{formatINR(row.interest)}</td>
                                                            <td className="py-1.5 text-right text-slate-800 dark:text-foreground">{formatINR(row.closingBalance)}</td>
                                                            <td className="py-1.5 text-right text-muted-foreground dark:text-muted-foreground">{formatINR(row.cumulativePrincipal)}</td>
                                                            <td className="py-1.5 text-right text-muted-foreground dark:text-muted-foreground">{formatINR(row.cumulativeInterest)}</td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>

                                        <p className="text-[10px] text-muted-foreground mt-2" data-rounding-note>{t('emi.roundingNote')}</p>
                                        {totalPages > 1 && (
                                            <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-border mt-2">
                                                <button onClick={() => setAmortPage(Math.max(0, amortPage - 1))} aria-label={t('common.previous')}
                                                    disabled={amortPage === 0}
                                                    className="p-2 rounded-lg bg-slate-100 dark:bg-card border-border text-muted-foreground dark:text-muted-foreground disabled:opacity-50">
                                                    <ChevronLeft size={14} />
                                                </button>
                                                <span className="text-muted-foreground text-[10px] font-medium">
                                                    {t('emi.page')} {amortPage + 1} {t('emi.of')} {totalPages} ({result.schedule.length} {t('emi.months')})
                                                </span>
                                                <button onClick={() => setAmortPage(Math.min(totalPages - 1, amortPage + 1))} aria-label={t('common.next')}
                                                    disabled={amortPage === totalPages - 1}
                                                    className="p-2 rounded-lg bg-slate-100 dark:bg-card border-border text-muted-foreground dark:text-muted-foreground disabled:opacity-50">
                                                    <ChevronRight size={14} />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                )}

                {/* ── Pay More, Finish Early ──────────────────────── */}
                {method === 'reducing' && result.emi > 0 && months > 1 && (
                    <div className="mb-4">
                        <button onClick={() => setShowPayMore(!showPayMore)}
                            className="w-full py-3.5 rounded-2xl border border-slate-200 dark:border-border text-muted-foreground font-bold text-sm bg-white dark:bg-card flex items-center justify-center gap-2 mb-3 shadow-sm dark:shadow-none">
                            <TrendingDown size={16} />
                            {showPayMore ? t('emi.hide') : t('emi.payMoreTitle', 'Pay More, Finish Early')}
                            {showPayMore ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>

                        <AnimatePresence>
                            {showPayMore && (
                                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                                    <div className="bg-white dark:bg-card border border-slate-200 dark:border-border rounded-2xl p-4 space-y-3 shadow-sm dark:shadow-none">
                                        {/* Direction toggle */}
                                        <div className="grid grid-cols-2 gap-2">
                                            {([
                                                { key: 'higher' as const, label: t('emi.payMoreModeHigher', 'I\'ll pay ₹X / month') },
                                                { key: 'target' as const, label: t('emi.payMoreModeTarget', 'Finish in N months') },
                                            ]).map(opt => (
                                                <button key={opt.key} onClick={() => setPayMode(opt.key)}
                                                    className={`py-2.5 rounded-xl text-xs font-bold border transition-colors ${payMode === opt.key
                                                        ? 'bg-indigo-500/10 border-indigo-500/40 text-indigo-600 dark:text-indigo-400'
                                                        : 'border-slate-200 dark:border-border text-muted-foreground'}`}>
                                                    {opt.label}
                                                </button>
                                            ))}
                                        </div>

                                        {payMode === 'higher' ? (
                                            <NumberInput label={t('emi.payMoreNewEmi', 'Monthly payment (current EMI {{emi}})', { emi: formatINR(result.emi) })}
                                                value={higherEmi > 0 ? higherEmi : suggestedHigherEmi}
                                                onChange={setHigherEmi} min={0} max={principal} prefix="₹" />
                                        ) : (
                                            <NumberInput label={t('emi.payMoreTargetMonths', 'Debt-free in (current: {{m}} mo)', { m: months })}
                                                value={targetMonths > 0 ? targetMonths : suggestedTargetMonths}
                                                onChange={setTargetMonths} min={3} max={months - 1} suffix=" mo" />
                                        )}

                                        {payMoreResult && payMoreResult.invalid && (
                                            <p className="text-[11px] text-amber-600 dark:text-amber-400">
                                                {t('emi.payMoreTooLow', 'Enter an amount above your current EMI to speed up the loan.')}
                                            </p>
                                        )}

                                        {payMoreResult && !payMoreResult.invalid && (
                                            <>
                                                {/* Full structure: EMI, tenure, payoff date, savings */}
                                                <div className="p-4 rounded-xl bg-gradient-to-r from-indigo-50 to-violet-50 dark:from-indigo-500/10 dark:to-violet-500/10 border border-indigo-200 dark:border-indigo-500/30 text-center">
                                                    <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-1">
                                                        {payMoreResult.mode === 'higher'
                                                            ? t('emi.payMoreResultHigher', 'Paying {{emi}}/mo (+{{extra}})', { emi: formatINR(payMoreResult.newEmi), extra: formatINR(payMoreResult.extra) })
                                                            : t('emi.payMoreResultTarget', 'Required EMI (+{{extra}}/mo extra)', { extra: formatINR(payMoreResult.extra) })}
                                                    </p>
                                                    <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
                                                        {payMoreResult.mode === 'target'
                                                            ? formatINR(payMoreResult.newEmi)
                                                            : `${Math.floor(payMoreResult.monthsNew / 12)}y ${payMoreResult.monthsNew % 12}m`}
                                                    </p>
                                                    <p className="text-slate-700 dark:text-foreground text-xs mt-1 font-medium">
                                                        {t('emi.payMorePayoff', 'Debt-free by {{date}} — {{yrs}}y {{mos}}m earlier', {
                                                            date: payMoreResult.payoff,
                                                            yrs: Math.floor(payMoreResult.monthsSaved / 12),
                                                            mos: payMoreResult.monthsSaved % 12,
                                                        })}
                                                    </p>
                                                </div>
                                                {/* Three in a row while the amounts fit; a card moves to the next row at large text sizes. */}
                                                <div className="flex flex-wrap gap-2">
                                                    {[
                                                        { label: t('emi.payMoreNewTenure', 'New tenure'), value: `${Math.floor(payMoreResult.monthsNew / 12)}y ${payMoreResult.monthsNew % 12}m`, color: 'text-slate-800 dark:text-foreground' },
                                                        { label: t('emi.payMoreMonthsSaved', 'Months saved'), value: String(payMoreResult.monthsSaved), color: 'text-indigo-600 dark:text-indigo-400' },
                                                        { label: t('emi.prepayInterestSaved', 'Interest saved'), value: formatINR(payMoreResult.interestSaved), color: 'text-emerald-600 dark:text-emerald-400' },
                                                    ].map(item => (
                                                        <div key={item.label} className="flex-1 basis-[30%] p-3 rounded-xl bg-muted/40 text-center">
                                                            <p className="text-muted-foreground text-[9px] uppercase font-bold mb-1">{item.label}</p>
                                                            <p className={`font-bold text-xs whitespace-nowrap ${item.color}`}>{item.value}</p>
                                                        </div>
                                                    ))}
                                                </div>
                                                <p className="text-[10px] text-muted-foreground leading-relaxed">
                                                    {t('emi.payMoreNote', 'Ask your bank to increase the EMI standing instruction — RBI mandates zero charges for higher payments on floating-rate loans to individuals.')}
                                                </p>
                                            </>
                                        )}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                )}

                {/* ── Part-Payment What-If ────────────────────────── */}
                {method === 'reducing' && result.emi > 0 && months > 1 && (
                    <div className="mb-4">
                        <button onClick={() => setShowPrepay(!showPrepay)}
                            className="w-full py-3.5 rounded-2xl border border-slate-200 dark:border-border text-muted-foreground font-bold text-sm bg-white dark:bg-card flex items-center justify-center gap-2 mb-3 shadow-sm dark:shadow-none">
                            <TrendingDown size={16} />
                            {showPrepay ? t('emi.hide') : t('emi.prepayWhatIf', 'Part-Payment What-If')}
                            {showPrepay ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>

                        <AnimatePresence>
                            {showPrepay && (
                                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                                    <div className="bg-white dark:bg-card border border-slate-200 dark:border-border rounded-2xl p-4 space-y-3 shadow-sm dark:shadow-none">
                                        <h3 className="text-slate-800 dark:text-foreground font-bold text-sm flex items-center gap-2">
                                            <TrendingDown size={16} className="text-emerald-600 dark:text-emerald-400" />
                                            {t('emi.prepayTitle', 'What if I make a part-payment?')}
                                        </h3>

                                        <div className="grid grid-cols-2 gap-3">
                                            <NumberInput label={t('emi.prepayAmount', 'Part-payment amount')} value={prepayAmount}
                                                onChange={setPrepayAmount} min={1000} max={principal} prefix="₹" />
                                            <NumberInput label={t('emi.prepayMonth', 'Paid in month')} value={prepayMonth}
                                                onChange={(v) => setPrepayMonth(Math.min(Math.max(1, v), months - 1))}
                                                min={1} max={months - 1} suffix=" mo" />
                                        </div>
                                        <p className="text-[10px] text-muted-foreground -mt-1">
                                            {t('emi.prepayRbiNote', 'RBI: banks cannot charge foreclosure/part-payment fees on floating-rate loans to individuals.')}
                                        </p>

                                        {prepayResult && prepayResult.clearsLoan && (
                                            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20">
                                                <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                                                    {t('emi.prepayClearsLoan', 'By month {{month}} the outstanding is only {{outstanding}} — this part-payment would close the loan entirely. Use the Foreclosure Simulator below for the exact settlement.', { month: prepayResult.month, outstanding: formatINR(prepayResult.outstanding) })}
                                                </p>
                                            </div>
                                        )}

                                        {prepayResult && !prepayResult.clearsLoan && (
                                            <>
                                                {/* Strategy toggle */}
                                                <div className="grid grid-cols-2 gap-2">
                                                    {([
                                                        { key: 'tenure' as const, label: t('emi.prepayReduceTenure', 'Reduce Tenure') },
                                                        { key: 'emi' as const, label: t('emi.prepayReduceEmi', 'Reduce EMI') },
                                                    ]).map(opt => (
                                                        <button key={opt.key} onClick={() => setPrepayMode(opt.key)}
                                                            className={`py-2.5 rounded-xl text-xs font-bold border transition-colors ${prepayMode === opt.key
                                                                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                                                                : 'border-slate-200 dark:border-border text-muted-foreground'}`}>
                                                            {opt.label}
                                                        </button>
                                                    ))}
                                                </div>

                                                {prepayMode === 'tenure' ? (
                                                    <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-500/10 dark:to-teal-500/10 border border-emerald-200 dark:border-emerald-500/30 text-center">
                                                        <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-1">{t('emi.prepayKeepEmi', 'Same EMI, loan ends early')}</p>
                                                        <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                                                            {Math.floor(prepayResult.tenure.monthsSaved / 12) > 0 ? `${Math.floor(prepayResult.tenure.monthsSaved / 12)}y ` : ''}{prepayResult.tenure.monthsSaved % 12}m {t('emi.prepayEarlier', 'earlier')}
                                                        </p>
                                                        <p className="text-slate-700 dark:text-foreground text-xs mt-1 font-medium">
                                                            {t('emi.prepayInterestSaved', 'Interest saved')}: <span className="font-bold text-emerald-600 dark:text-emerald-400">{formatINR(prepayResult.tenure.interestSaved)}</span>
                                                        </p>
                                                    </div>
                                                ) : (
                                                    <div className="p-4 rounded-xl bg-gradient-to-r from-sky-50 to-indigo-50 dark:from-sky-500/10 dark:to-indigo-500/10 border border-sky-200 dark:border-sky-500/30 text-center">
                                                        <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-1">{t('emi.prepayKeepTenure', 'Same tenure, lighter EMI')}</p>
                                                        <p className="text-xl font-bold text-sky-600 dark:text-sky-400">
                                                            {formatINR(prepayResult.emiMode.newEmi)}<span className="text-xs font-medium text-muted-foreground">/mo (−{formatINR(prepayResult.emiMode.emiDrop)})</span>
                                                        </p>
                                                        <p className="text-slate-700 dark:text-foreground text-xs mt-1 font-medium">
                                                            {t('emi.prepayInterestSaved', 'Interest saved')}: <span className="font-bold text-sky-600 dark:text-sky-400">{formatINR(prepayResult.emiMode.interestSaved)}</span>
                                                        </p>
                                                    </div>
                                                )}

                                                <p className="text-[10px] text-muted-foreground leading-relaxed">
                                                    {t('emi.prepayVerdict', 'Reduce Tenure saves {{extra}} more interest than Reduce EMI — choose Reduce EMI only if you need the monthly relief.', { extra: formatINR(Math.max(0, prepayResult.tenure.interestSaved - prepayResult.emiMode.interestSaved)) })}
                                                </p>
                                            </>
                                        )}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                )}

                {/* ── Foreclosure Simulator ───────────────────────── */}
                {method === 'reducing' && result.schedule && result.schedule.length > 0 && (
                    <div className="mb-4">
                        <button onClick={() => setShowForeclosure(!showForeclosure)}
                            className="w-full py-3.5 rounded-2xl border border-slate-200 dark:border-border text-muted-foreground font-bold text-sm bg-white dark:bg-card flex items-center justify-center gap-2 mb-3 shadow-sm dark:shadow-none">
                            <TrendingDown size={16} />
                            {showForeclosure ? t('emi.hide') : t('emi.foreclosureCalculator')}
                            {showForeclosure ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>

                        <AnimatePresence>
                            {showForeclosure && (
                                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                                    <div className="bg-white dark:bg-card border border-slate-200 dark:border-border rounded-2xl p-4 space-y-3 shadow-sm dark:shadow-none">
                                        <h3 className="text-slate-800 dark:text-foreground font-bold text-sm flex items-center gap-2">
                                            <TrendingDown size={16} className="text-violet-600 dark:text-violet-400" />
                                            {t('emi.foreclosureSimulation')}
                                        </h3>

                                        <div className="grid grid-cols-2 gap-3">
                                            <NumberInput label={t('emi.monthsAlreadyPaid')} value={foreclosureMonths}
                                                onChange={(v) => setForeclosureMonths(Math.min(v, months - 1))}
                                                min={1} max={months - 1} suffix=" mo" />
                                            <NumberInput label={t('emi.foreclosureChargePercent')} value={foreclosureChargePercent}
                                                onChange={setForeclosureChargePercent}
                                                min={0} max={5} suffix="%" step={0.5} />
                                        </div>
                                        <p className="text-[10px] text-muted-foreground -mt-1">{t('emi.foreclosureChargeHelp')}</p>

                                        {foreclosureResult && (() => {
                                            // Use the (possibly clamped) monthsPaid from the result
                                            // so the totals always match the figures shown below.
                                            const emisPaidTotal = foreclosureResult.monthsPaid * result.emi;
                                            const totalCostForeclosure = emisPaidTotal + foreclosureResult.totalSettlement;
                                            const totalCostFullTerm = result.totalPayment;
                                            const totalSaving = totalCostFullTerm - totalCostForeclosure;
                                            return (
                                            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-2 mt-3">
                                                {/* EMIs Paid Summary */}
                                                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20">
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-muted-foreground text-[10px] font-bold">{t('emi.emisPaid')} ({foreclosureResult.monthsPaid} {t('emi.months')} × {formatINR(result.emi)})</span>
                                                        <span className="text-blue-600 dark:text-blue-400 font-bold text-xs">{formatINR(emisPaidTotal)}</span>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-2">
                                                    {[
                                                        { label: t('emi.outstandingPrincipal'), value: formatINR(foreclosureResult.outstandingPrincipal), color: 'text-slate-800 dark:text-foreground' },
                                                        { label: t('emi.interestAlreadyPaid'), value: formatINR(foreclosureResult.totalInterestPaid), color: 'text-amber-600 dark:text-amber-400' },
                                                        { label: t('emi.foreclosureCharge'), value: formatINR(foreclosureResult.foreclosureCharge), color: 'text-red-600 dark:text-red-400' },
                                                        { label: t('emi.interestYouSkip'), value: formatINR(foreclosureResult.interestSaved), color: 'text-emerald-600 dark:text-emerald-400' },
                                                    ].map(item => (
                                                        <div key={item.label} className="p-3 rounded-xl bg-muted/40 text-center">
                                                            <p className="text-muted-foreground text-[9px] uppercase font-bold mb-1">{item.label}</p>
                                                            <p className={`font-bold text-xs ${item.color}`}>{item.value}</p>
                                                        </div>
                                                    ))}
                                                </div>

                                                <div className="p-4 rounded-xl bg-gradient-to-r from-violet-50 to-indigo-50 dark:from-violet-500/10 dark:to-indigo-500/10 border border-violet-200 dark:border-violet-500/30 text-center">
                                                    <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-1">{t('emi.payBankTodayToClose')}</p>
                                                    <p className="text-xl font-bold text-slate-900 dark:text-foreground">{formatINR(foreclosureResult.totalSettlement)}</p>
                                                    <p className="text-muted-foreground text-[9px] mt-1">
                                                        {formatINR(foreclosureResult.outstandingPrincipal)} principal + {formatINR(foreclosureResult.foreclosureCharge)} charge
                                                    </p>
                                                </div>

                                                {/* Total Cost Comparison */}
                                                <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-border space-y-2">
                                                    <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-2">{t('emi.totalCostComparison')}</p>
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-muted-foreground text-xs">{t('emi.ifYouCloseToday')}</span>
                                                        <span className="text-foreground font-bold text-xs">{formatINR(totalCostForeclosure)}</span>
                                                    </div>
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-muted-foreground text-xs">{t('emi.ifYouContinueFullTerm')}</span>
                                                        <span className="text-foreground font-bold text-xs">{formatINR(totalCostFullTerm)}</span>
                                                    </div>
                                                    <div className="border-t border-border pt-2 flex justify-between items-center">
                                                        <span className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{t('emi.youSave')}</span>
                                                        <span className="text-emerald-600 dark:text-emerald-400 font-bold text-sm">{formatINR(totalSaving)}</span>
                                                    </div>
                                                </div>

                                                <div className={`p-3 rounded-xl border text-center ${foreclosureResult.netBenefit >= 0
                                                    ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30'
                                                    : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30'
                                                    }`}>
                                                    <p className={`text-xs font-bold ${foreclosureResult.netBenefit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                                                        {foreclosureResult.netBenefit >= 0 ? `✓ ${t('emi.foreclosingIsBeneficial')}` : `✗ ${t('emi.foreclosureChargeExceedsInterest')}`} — {t('emi.net')}: {foreclosureResult.netBenefit >= 0 ? '+' : ''}{formatINR(foreclosureResult.netBenefit)}
                                                    </p>
                                                </div>
                                            </motion.div>
                                            );
                                        })()}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                )}

                {/* EMI reminders come from a loan saved to My Loans (owner, 29 Nov 2026: the separate reminder
                    checkbox is gone; the tracker card above saves the loan with its EMI date). */}
                <p className="text-xs text-muted-foreground mb-5 px-1" data-emi-reminder-note>{t('emi.reminderViaTracker')}</p>

                {/* Action Buttons */}
                <div className="space-y-3 mb-5">
                    <div className="grid grid-cols-2 gap-3">
                        <motion.button whileTap={{ scale: 0.95 }} onClick={handleDownloadPDF}
                            className="flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border text-muted-foreground font-bold text-sm">
                            <FileText size={18} className="text-violet-500" /> {t('emi.exportPdf')}
                        </motion.button>
                        <motion.button whileTap={{ scale: 0.95 }} onClick={handleDownloadExcel}
                            className="flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border text-muted-foreground font-bold text-sm">
                            <Download size={18} className="text-emerald-500" /> {t('emi.exportExcel')}
                        </motion.button>
                    </div>

                    {isSaved ? (
                        <div className="flex gap-2">
                            <div className="flex-1 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                                <Check size={16} /> {t('common.saved')}
                            </div>
                            <button onClick={handleRemove} aria-label={t('saved.remove')}
                                className="px-4 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-red-500/10 text-red-500 border border-red-500/20 transition-all active:scale-95">
                                <Trash2 size={16} />
                            </button>
                        </div>
                    ) : (
                        <motion.button
                            whileTap={{ scale: 0.97 }}
                            onClick={handleSave}
                            className="w-full py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-all bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-lg shadow-violet-500/20"
                        >
                            {savedId ? (
                                <><Save size={18} /> {t('emi.updateCalculation')}</>
                            ) : (
                                <><Save size={18} /> {t('emi.saveCalculation')}</>
                            )}
                        </motion.button>
                    )}
                </div>

                {/* ── Shareable Card ──────────────────────────────── */}
                <ShareableCard
                    title={t('loanUi.shareTitle', 'My {{loanType}} EMI', { loanType: loanTypeLabel(loanType) })}
                    highlight={formatINR(shownEmi)}
                    subtitle={tenureInYears
                        ? t('loanUi.shareSubtitle', '{{loanType}} @ {{rate}}% for {{years}} years', { loanType: loanTypeLabel(loanType), rate, years: tenure })
                        : t('loanUi.shareSubtitleMonths', { loanType: loanTypeLabel(loanType), rate, months })}
                    details={[
                        { label: t('emi.loanAmount'), value: formatINR(principal) },
                        ...(studyInterest > 0 ? [{ label: t('emi.studyMonths'), value: `${studyM} ${t('common.months')}` }, { label: t('emi.studyInterest'), value: formatINR(studyInterest) }] : []),
                        { label: t('emi.totalInterest'), value: formatINR(totalInterestAll) },
                        { label: t('emi.totalPayment'), value: formatINR(result.totalPayment) },
                        { label: t('emi.interestRate'), value: `${rate}% p.a. (${method === 'reducing' ? t('emi.reducingBalance') : t('emi.flatRate')})` },
                    ]}
                    gradient="from-violet-600 via-purple-500 to-indigo-600"
                />

                {/* ── Live Loan Tracker ────────────────────────────── */}
                {/* The start date is entered once, in the card under Loan Tenure; this is the full view. */}
                <div className="mt-4">
                    <TrackerFullSection active={!!loanProfile} kind="loan">
                        {loanProfile && <LiveLoanStatus profile={loanProfile} loanCategory={loanCategory} />}
                    </TrackerFullSection>
                </div>

                {/* CIBIL Score Advisory */}
                <div className="mt-4">
                    <CibilAdvisoryCard score={cibilScore} loanType={loanType === 'Home Loan' ? 'home_loan' : loanType === 'Car Loan' ? 'car_loan' : loanType === 'Education Loan' ? 'education_loan' : 'personal_loan'} loanAmount={principal} tenureMonths={months} />
                </div>

                <CalculatorInfoModal isOpen={showInfo} onClose={() => setShowInfo(false)} calculatorTitle={t('emi.loanAnalyticsCalculator')} infoKey={toolId === 'loan-emi' ? 'calcInfo.emiDesc' : INFO_KEYS[loanType]} />
            </div>
        </div>
    );
}
