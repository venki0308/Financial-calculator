import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChevronDown, ChevronUp, Save, Check, ShieldAlert, FileText, ChevronLeft, ChevronRight, Activity, BrainCircuit, TrendingUp, Target, BarChart2, RotateCw, Info, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatINR } from '../utils/calculations';
import { exportToPDF, exportToExcel, ExportConfig } from '../utils/exportReport';
import { lightColors } from '../theme/colors';
import { useCalculatorStore } from '../store/useCalculatorStore';
import TrackerStartCard, { TrackerFullSection } from '../components/TrackerStartCard';
import LiveStatusCard from '../components/LiveStatusCard';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { calculateRdStatus, type RdStatusInput } from '../utils/investmentStatusEngine';
import { todayStr, parseLocalDate } from '../utils/dateUtils';
import { formatDateUI } from '../utils/uiLocale';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';
import NumberInput from '../components/NumberInput';
import { useAppColors } from '../theme/useAppColors';

const fmtINR = (v: number) => formatINR(Math.round(v));

export default function RDCalculator() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { addSaved, removeSaved, addHistory, savedCalculations } = useCalculatorStore();
    const c = useAppColors();


    // Base Inputs
    const [monthly, setMonthly] = useState(5000);
    // A plain starting number, like the FD screen (owner, 29 Nov 2026, G4-35): this screen is for any RD,
    // so it does not start from a published rate; the user types the rate of their own deposit.
    const [rate, setRate] = useState(6.5);
    const [months, setMonths] = useState(12);
    const effectiveRate = rate; // the user's own rate, as entered

    // Live Status
    const [rdStartDate, setRdStartDate] = useState('');
    // Goal mode: target maturity → required monthly deposit (0 = default ₹5L)
    const [goalAmount, setGoalAmount] = useState(0);

    const rdStatus = useMemo(() => {
        if (!rdStartDate) return null;
        return calculateRdStatus({
            monthlyDeposit: monthly,
            annualRate: effectiveRate,
            tenureMonths: months,
            startDate: rdStartDate,
        });
    }, [rdStartDate, monthly, effectiveRate, months]);

    // Advanced Inputs
    const [inflationRate, setInflationRate] = useState(5.0); // RBI FY 2025-26 CPI ~4.8%
    const [whatIfExtra, setWhatIfExtra] = useState(1000);

    // UI States
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [showWhatIf, setShowWhatIf] = useState(false);
    const [showTable, setShowTable] = useState(false);
    const [saved, setSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [page, setPage] = useState(1);

    // 1. CORE CALCULATION — RBI standard: quarterly compounding at whole-quarter boundaries.
    // Each monthly deposit earns interest for the number of complete quarters from the
    // start of its deposit quarter to the end of the tenure.
    const result = useMemo(() => {
        const r = (effectiveRate || 0) / 400; // quarterly rate (annual / 4 / 100)
        // The fields keep their limits (NumberInput says under the field when a value was changed), so the
        // figures are always for the deposit and months shown; the guards only stop a 0 from dividing.
        const validMonths = Math.max(1, Math.round(months || 0));
        const validMonthly = Math.max(0, monthly || 0);
        // Maturity per India Post convention: the deposit made in month i compounds
        // quarterly for the (validMonths - i + 1) months it actually stays invested
        // — i.e. (1+r)^(remainingMonths/3). The old whole-quarter version credited
        // months 2-3 deposits with interest from before the money existed.
        let maturity = 0;
        for (let i = 1; i <= validMonths; i++) {
            maturity += validMonthly * Math.pow(1 + r, (validMonths - i + 1) / 3);
        }

        // Schedule: balance after each month with the same month-accurate accrual, in one pass:
        // balance(i) = (balance(i−1) + deposit) × (1+r)^(1/3), the same sum as Σ deposit × (1+r)^((i−j+1)/3).
        const schedule: { month: number; deposit: number; interestEarned: number; cumInterest: number; balance: number }[] = [];
        let prevCumInterest = 0;
        const monthGrowth = Math.pow(1 + r, 1 / 3);
        let balance = 0;

        for (let i = 1; i <= validMonths; i++) {
            balance = (balance + validMonthly) * monthGrowth;

            const cumInterest = Math.max(0, balance - validMonthly * i);
            schedule.push({
                month: i,
                deposit: validMonthly,
                interestEarned: Math.max(0, cumInterest - prevCumInterest),
                cumInterest,
                balance
            });
            prevCumInterest = cumInterest;
        }

        const invested = validMonthly * validMonths;
        const totalInterest = Math.max(0, maturity - invested);
        const effectiveYield = (Math.pow(1 + r, 4) - 1) * 100;

        // Inflation Impact
        const realRate = ((1 + (effectiveYield / 100)) / (1 + (inflationRate / 100)) - 1) * 100;
        const purchasingPower = maturity / Math.pow(1 + inflationRate / 100, validMonths / 12);

        // Composition
        const interestPct = maturity > 0 ? (totalInterest / maturity) * 100 : 0;
        const principalPct = maturity > 0 ? (invested / maturity) * 100 : 0;

        // Maturity is linear in the monthly deposit, so the reverse solve
        // ("target amount → required deposit") is an exact division.
        let maturityPerRupee = 0;
        for (let i = 1; i <= validMonths; i++) maturityPerRupee += Math.pow(1 + r, (validMonths - i + 1) / 3);

        return { maturity, invested, totalInterest, effectiveYield, realRate, purchasingPower, interestPct, principalPct, schedule, validMonths, validMonthly, maturityPerRupee };
    }, [monthly, effectiveRate, months, inflationRate]);

    // Every input: what history and Save store, and what reopening a saved item (?saved=<id>) puts back.
    // Saves before 29 Nov 2026 stored { monthly, rate, months } (calculatorType 'rd').
    const savedInputs = useMemo<Record<string, unknown>>(() => ({ monthly, rate, months, inflation: inflationRate }), [monthly, rate, months, inflationRate]);
    const savedLabels = useMemo(() => ({
        monthly: 'rd.monthlyDeposit', rate: 'rd.interestRate', months: 'rd.timePeriodMonths', inflation: 'rd.inflPercent',
        primary: 'rd.maturityAmount', invested: 'rd.totalInvested', interest: 'rd.interestEarned',
    }), []);
    const savedResults = useMemo(() => ({ primary: result.maturity, invested: result.invested, interest: result.totalInterest }), [result]);
    useSavedPrefill('rd', (v) => {
        setMonthly(savedNumber(v.monthly, monthly));
        setRate(savedNumber(v.rate, rate));
        setMonths(savedNumber(v.months, months));
        if (typeof v.inflation === 'number') setInflationRate(v.inflation);
        setSaved(false);
    });
    useEffect(() => {
        if (!(result.maturity > 0)) return;
        const timer = setTimeout(() => {
            addHistory({ id: 'RD_Calculator_hist', calculatorId: 'rd', calculatorType: 'RD Calculator', inputValues: savedInputs, labels: savedLabels, resultValues: savedResults, timestamp: Date.now() });
        }, 800);
        return () => clearTimeout(timer);
    }, [savedInputs, savedLabels, savedResults, addHistory]);

    // 2. WHAT-IF SIMULATOR
    const whatIf = useMemo(() => {
        const extraM = Math.max(100, whatIfExtra || 0);
        const newMonthly = result.validMonthly + extraM;
        const r = (effectiveRate || 0) / 400;

        let newMaturity = 0;
        for (let i = 1; i <= result.validMonths; i++) {
            newMaturity += newMonthly * Math.pow(1 + r, (result.validMonths - i + 1) / 3);
        }

        const addedWealth = newMaturity - result.maturity;
        const extraInvested = extraM * result.validMonths;
        const extraInterest = addedWealth - extraInvested;

        return { newMonthly, newMaturity, addedWealth, extraInvested, extraInterest };
    }, [whatIfExtra, result, effectiveRate]);

    // 3. SMART INSIGHTS
    const insight = useMemo(() => {
        if (result.effectiveYield > inflationRate + 1.5) {
            return { msg: t('rd.insightGoodChoice', { effectiveYield: result.effectiveYield.toFixed(2), inflationRate }), type: 'success' };
        }
        if (result.interestPct > 35) {
             return { msg: t('rd.insightLongTenure', { interestPct: result.interestPct.toFixed(1) }), type: 'success' };
        }
        if (result.effectiveYield <= inflationRate) {
             return { msg: t('rd.insightInflationWarning', { realRate: result.realRate.toFixed(2), purchasingPower: fmtINR(result.purchasingPower) }), type: 'warn' };
        }
        return { msg: t('rd.insightCompounding', { rate, effectiveYield: result.effectiveYield.toFixed(2) }), type: 'info' };
    }, [result, rate, inflationRate, t]);

    const handleSave = () => {
        const calcId = `rd-${Date.now()}`;
        addSaved({
            id: calcId,
            calculatorId: 'rd',
            calculatorType: 'rd',
            inputValues: savedInputs,
            labels: savedLabels,
            resultValues: savedResults,
            timestamp: Date.now(),
        });
        setSaved(true);
        setLastSavedId(calcId);
    };
    const isAlreadySaved = useMemo(() => savedCalculations.some((s) =>
        (s.calculatorId === 'rd' || s.calculatorType === 'rd') && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);

    const handleRemove = () => {
        if (lastSavedId) {
            removeSaved(lastSavedId);
            setLastSavedId(null);
            setSaved(false);
        }
    };

    const handleDownloadPDF = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const config: ExportConfig = {
            title: 'Recurring Deposit Report',
            inputs: [
                { label: 'Monthly Deposit', value: `₹${monthly.toLocaleString('en-IN')}` },
                { label: 'Interest Rate', value: `${effectiveRate}% p.a.` },
                { label: 'Tenure', value: `${months} months` },
                { label: 'Assumed Inflation', value: `${inflationRate}% p.a.` },
            ],
            results: [
                { label: 'Total Deposited', value: `₹${Math.round(result.invested).toLocaleString('en-IN')}` },
                { label: 'Interest Earned', value: `₹${Math.round(result.totalInterest).toLocaleString('en-IN')}` },
                { label: 'Maturity Amount', value: `₹${Math.round(result.maturity).toLocaleString('en-IN')}` },
                { label: 'Effective Annual Yield', value: `${result.effectiveYield.toFixed(2)}%` },
                { label: 'Purchasing Power (Inflation Adjusted)', value: `₹${Math.round(result.purchasingPower).toLocaleString('en-IN')}` },
            ],
            chart: {
                type: 'pie',
                segments: [
                    { label: 'Total Deposited', value: result.invested, color: lightColors.chartPrincipal },
                    { label: 'Interest Earned', value: result.totalInterest, color: lightColors.chartInterest },
                ],
            },
            projectionTitle: 'Monthly RD Schedule',
            projectionColumns: ['Month', 'Monthly Deposit', 'Interest Accrued', 'Cumulative Interest', 'Balance'],
            projectionRows: result.schedule.map((r: any) => [
                `Month ${r.month}`,
                `₹${Math.round(r.deposit).toLocaleString('en-IN')}`,
                `₹${Math.round(r.interestEarned).toLocaleString('en-IN')}`,
                `₹${Math.round(r.cumInterest).toLocaleString('en-IN')}`,
                `₹${Math.round(r.balance).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(rdStatus ? [{
                    title: `Live Status as of ${new Date().toLocaleDateString('en-IN')}`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['Months Completed', String(rdStatus.monthsInvested)],
                        ['Total Deposited', formatINR(rdStatus.totalDeposited)],
                        ['Interest Earned', formatINR(rdStatus.interestEarned)],
                        ['Current Value', formatINR(rdStatus.currentValue)],
                        ['Months Remaining', String(rdStatus.monthsRemaining)],
                        ['Maturity Date', parseLocalDate(rdStatus.maturityDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_RD_Report_${tag}`,
        };
        await exportToPDF(config);
    };

    const handleDownloadExcel = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const config: ExportConfig = {
            title: 'Recurring Deposit Report',
            inputs: [
                { label: 'Monthly Deposit', value: `₹${monthly.toLocaleString('en-IN')}` },
                { label: 'Interest Rate', value: `${effectiveRate}% p.a.` },
                { label: 'Tenure', value: `${months} months` },
            ],
            results: [
                { label: 'Total Deposited', value: `₹${Math.round(result.invested).toLocaleString('en-IN')}` },
                { label: 'Interest Earned', value: `₹${Math.round(result.totalInterest).toLocaleString('en-IN')}` },
                { label: 'Maturity Amount', value: `₹${Math.round(result.maturity).toLocaleString('en-IN')}` },
            ],
            projectionTitle: 'Monthly RD Schedule',
            projectionColumns: ['Month', 'Monthly Deposit', 'Interest Accrued', 'Cumulative Interest', 'Balance'],
            projectionRows: result.schedule.map((r: any) => [r.month, Math.round(r.deposit), Math.round(r.interestEarned), Math.round(r.cumInterest), Math.round(r.balance)]),
            additionalTables: [
                ...(rdStatus ? [{
                    title: `Live Status as of ${new Date().toLocaleDateString('en-IN')}`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['Months Completed', String(rdStatus.monthsInvested)],
                        ['Total Deposited', formatINR(rdStatus.totalDeposited)],
                        ['Interest Earned', formatINR(rdStatus.interestEarned)],
                        ['Current Value', formatINR(rdStatus.currentValue)],
                        ['Months Remaining', String(rdStatus.monthsRemaining)],
                        ['Maturity Date', rdStatus.maturityDate],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_RD_Report_${tag}`,
        };
        await exportToExcel(config);
    };

    const inputCls = "w-full bg-card border border-border rounded-xl px-4 py-3 text-foreground text-sm font-semibold focus:outline-none focus:border-brand-blue focus:ring-1 focus:ring-brand-blue/50";

    return (
        <div className="min-h-dvh bg-background pb-28 animate-fade-in" style={{ maxWidth: 428, margin: '0 auto' }}>
            {/* Header */}
            <div className="sticky top-0 z-20 bg-background/80 backdrop-blur-xl px-4 pt-14 pb-3 border-b border-border">
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border hover:bg-muted transition-all">
                        <ArrowLeft size={18} className="text-muted-foreground" />
                    </button>
                    <div>
                        <h1 className="text-lg font-bold text-foreground leading-tight">{t('rd.rdCalculator')}</h1>
                        <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">{t('rd.recurringDeposit')}</p>
                    </div>
                </div>
            </div>

            <div className="px-4 pt-5 space-y-5">
                {/* 1. CORE INPUTS */}
                <div className="space-y-4">
                    {/* Limits: ₹100 to ₹10,00,000 a month, 0% to 15%, 6 to 120 months; a value outside (or a
                        blank) is changed to the nearest limit and the field says so (the old raw fields turned a
                        blank or 0 into a made-up ₹1 a month and 1 month, with no message). */}
                    <NumberInput label={t('rd.monthlyDeposit')} value={monthly} onChange={setMonthly} min={100} max={1000000} prefix="₹" />
                    <NumberInput label={t('rd.interestRate')} value={rate} onChange={setRate} min={0} max={15} step={0.1} suffix="%" helperText={t('rates.enterDepositRate', "Enter the rate your bank has offered for this deposit. You'll find it on your deposit receipt or the bank's rate sheet.")} />
                    <NumberInput label={t('rd.timePeriod')} value={months} onChange={setMonths} min={6} max={120} suffix={` ${t('rd.moAbbr')}`} />
                    {/* ── Already investing? (entry to the live tracker) ── */}
                    <TrackerStartCard
                        kind="investment"
                        calculatorId="rd"
                        date={rdStartDate}
                        onDateChange={setRdStartDate}
                        maxDate={todayStr()}
                        dateLabel={t('rd.rdStartDate')}
                        figures={rdStatus ? [
                            { label: t('rd.deposited'), value: fmtINR(rdStatus.totalDeposited) },
                            { label: t('tracker.valueToday', "Today's value"), value: fmtINR(rdStatus.currentValue), tone: 'good' },
                            { label: t('rd.interestEarned'), value: fmtINR(rdStatus.interestEarned), tone: 'good' },
                            { label: t('rd.maturityDate'), value: formatDateUI(parseLocalDate(rdStatus.maturityDate), { day: 'numeric', month: 'short', year: 'numeric' }) },
                        ] : undefined}
                        detailsId="tracker-full"
                    />
                </div>

                {/* 2. RESULTS HERO */}
                <motion.div layout className="p-6 rounded-3xl bg-card border border-border shadow-sm">
                    <div className="flex justify-between items-start mb-4">
                        <p className="text-muted-foreground text-[11px] uppercase tracking-wider font-bold">{t('rd.maturityAmount')}</p>
                        <div className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border bg-brand-blue/10 border-brand-blue/20 text-brand-blue">
                            {t('rd.yield')}: {result.effectiveYield.toFixed(2)}%
                        </div>
                    </div>
                    
                    <p className="text-4xl font-black text-foreground tracking-tight mb-5 drop-shadow-sm">
                        {fmtINR(result.maturity)}
                    </p>
                    
                    <div className="grid grid-cols-2 gap-3 mb-4">
                        <div className="p-3.5 rounded-2xl bg-background border border-border/50">
                            <p className="text-muted-foreground text-[10px] uppercase font-bold mb-0.5"><span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: c.chartPrincipal }} />{t('rd.totalInvested')}</p>
                            <p className="text-foreground font-black text-sm">{fmtINR(result.invested)}</p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-background border border-border/50">
                            <p className="text-muted-foreground text-[10px] uppercase font-bold mb-0.5"><span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: c.chartInterest }} />{t('rd.interestEarned')}</p>
                            <p className="text-foreground font-black text-sm">+{fmtINR(result.totalInterest)}</p>
                        </div>
                    </div>
                </motion.div>

                {/* Goal mode — reverse solve: target maturity → required deposit */}
                <div className="p-4 rounded-2xl bg-card border border-border shadow-sm">
                    <p className="text-muted-foreground text-[11px] uppercase tracking-wider font-bold mb-2">
                        {t('rd.goalModeTitle', 'Goal mode — how much should I deposit?')}
                    </p>
                    <label className="text-[10px] font-bold text-muted-foreground uppercase block mb-1.5">{t('rd.goalTarget', 'Target maturity amount (₹)')}</label>
                    <input
                        type="number" inputMode="numeric" min={1000} max={100000000}
                        value={goalAmount > 0 ? goalAmount : 500000}
                        onChange={e => setGoalAmount(Math.max(0, Number(e.target.value) || 0))}
                        className={inputCls}
                    />
                    {result.maturityPerRupee > 0 && (
                        <div className="mt-3 p-3.5 rounded-xl bg-brand-blue/5 border border-brand-blue/20">
                            <p className="text-xs text-foreground leading-relaxed">
                                {t('rd.goalResult', 'To reach {{target}} in {{months}} months at {{rate}}%, deposit {{deposit}}/month.', {
                                    target: fmtINR(goalAmount > 0 ? goalAmount : 500000),
                                    months: result.validMonths,
                                    rate: effectiveRate,
                                    deposit: fmtINR(Math.ceil(((goalAmount > 0 ? goalAmount : 500000) / result.maturityPerRupee) / 100) * 100),
                                })}
                            </p>
                        </div>
                    )}
                </div>

                {/* SMART INSIGHT (Dynamic) */}
                <div className={`p-4 rounded-2xl border flex items-start gap-3 ${insight.type === 'warn' ? 'bg-amber-500/10 border-amber-500/30' : insight.type === 'success' ? 'bg-brand-green/10 border-brand-green/30' : 'bg-brand-blue/10 border-brand-blue/30'}`}>
                    <BrainCircuit size={18} className={`shrink-0 mt-0.5 ${insight.type === 'warn' ? 'text-amber-500' : insight.type === 'success' ? 'text-brand-green' : 'text-brand-blue'}`} />
                    <div>
                        <p className={`text-[10px] font-black uppercase tracking-wider mb-1 ${insight.type === 'warn' ? 'text-amber-800 dark:text-amber-400' : insight.type === 'success' ? 'text-brand-green' : 'text-brand-blue'}`}>{t('rd.smartInsight')}</p>
                        <p className={`text-xs font-medium leading-relaxed ${insight.type === 'warn' ? 'text-amber-800 dark:text-amber-400' : insight.type === 'success' ? 'text-emerald-700 dark:text-emerald-400' : 'text-blue-700 dark:text-blue-300'}`}>{insight.msg}</p>
                    </div>
                </div>

                {/* SAVE BUTTON */}
                {saved || isAlreadySaved ? (
                    <div className="flex gap-2">
                        <div className="flex-1 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                            <Check size={16} /> {t('common.saved')}
                        </div>
                        <button onClick={handleRemove} aria-label={t('common.remove')}
                            className="px-4 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-red-500/10 text-red-500 border border-red-500/20 transition-all active:scale-95">
                            <Trash2 size={16} />
                        </button>
                    </div>
                ) : (
                    <button onClick={handleSave} className="w-full py-3.5 rounded-2xl bg-foreground text-background font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-95 shadow-lg shadow-foreground/10">
                        <Save size={18} /> {t('rd.saveCalculation')}
                    </button>
                )}


                {/* 3. ADVANCED DETAILS */}
                <div className="rounded-3xl border border-border bg-card overflow-hidden">
                    <button onClick={() => setShowAdvanced(p => !p)} className="w-full flex items-center justify-between p-5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-brand-blue/10 rounded-lg text-brand-blue"><Activity size={16} /></div>
                            <span className="text-foreground font-bold text-sm">{t('rd.advancedDetails')}</span>
                        </div>
                        {showAdvanced ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>

                    <AnimatePresence>
                        {showAdvanced && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                <div className="px-5 pb-5 space-y-5">
                                    <div className="h-px bg-border w-full -mt-2" />

                                    {/* Real Return & Purchasing Power */}
                                    <div className="p-4 rounded-2xl border border-border bg-gradient-to-br from-background to-muted">
                                        <div className="flex justify-between items-center mb-3">
                                             <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">{t('rd.inflationAdjuster')}</p>
                                             <div className="flex items-center gap-1.5">
                                                 <span className="text-[10px] font-bold text-muted-foreground">{t('rd.inflPercent')}</span>
                                                 <input type="number" step="0.1" value={inflationRate} onChange={e => setInflationRate(Number(e.target.value)||0)} className="w-14 bg-card border border-border rounded px-2 py-0.5 text-xs focus:outline-none" />
                                             </div>
                                        </div>
                                        
                                        <div className="grid grid-cols-2 gap-3 mb-3">
                                            <div className="bg-card p-3 rounded-xl border border-border/50 text-center">
                                                 <p className="text-muted-foreground text-[9px] uppercase font-bold mb-0.5">{t('rd.realYield')}</p>
                                                 <p className={`font-black text-sm ${result.realRate > 0 ? 'text-brand-green' : 'text-rose-500'}`}>{result.realRate.toFixed(2)}%</p>
                                            </div>
                                            <div className="bg-card p-3 rounded-xl border border-border/50 text-center">
                                                 <p className="text-muted-foreground text-[9px] uppercase font-bold mb-0.5">{t('rd.purchasingPower')}</p>
                                                 <p className="text-foreground font-black text-sm">{fmtINR(result.purchasingPower)}</p>
                                            </div>
                                        </div>
                                        <p className="text-[9px] text-muted-foreground leading-tight px-1 text-center">
                                            {t('rd.dueToInflation', { maturity: fmtINR(result.maturity), purchasingPower: fmtINR(result.purchasingPower), lost: fmtINR(result.maturity - result.purchasingPower) })}
                                        </p>
                                    </div>

                                    {/* Composition Bar */}
                                    <div>
                                        <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-2">{t('rd.finalValueComposition')}</p>
                                        <div className="h-4 w-full rounded-full flex overflow-hidden bg-muted">
                                            <div className="h-full transition-all duration-1000" style={{ width: `${result.principalPct}%`, backgroundColor: c.chartPrincipal }} />
                                            <div className="h-full transition-all duration-1000" style={{ width: `${result.interestPct}%`, backgroundColor: c.chartInterest }} />
                                        </div>
                                        <div className="flex justify-between flex-wrap gap-x-3 mt-2">
                                            <p className="text-[10px] font-bold text-muted-foreground"><span className="inline-block w-2 h-2 rounded-full mr-1" style={{ backgroundColor: c.chartPrincipal }} /> {t('rd.totalInvested')}: {result.principalPct.toFixed(1)}%</p>
                                            <p className="text-[10px] font-bold text-muted-foreground"><span className="inline-block w-2 h-2 rounded-full mr-1" style={{ backgroundColor: c.chartInterest }} /> {t('rd.interestEarned')}: {result.interestPct.toFixed(1)}%</p>
                                        </div>
                                    </div>

                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>


                {/* 4. WHAT-IF SIMULATOR */}
                <div className="rounded-3xl border border-border bg-card overflow-hidden">
                    <button onClick={() => setShowWhatIf(p => !p)} className="w-full flex items-center justify-between p-5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-amber-500/10 rounded-lg text-amber-500"><RotateCw size={16} /></div>
                            <span className="text-foreground font-bold text-sm">{t('saveUi.whatIfTitle', 'What-If Simulator')}</span>
                        </div>
                        {showWhatIf ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>

                    <AnimatePresence>
                        {showWhatIf && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                <div className="px-5 pb-5 space-y-4">
                                    <div className="h-px bg-border w-full -mt-2" />
                                    
                                    <div>
                                        <label className="text-muted-foreground text-[10px] uppercase font-bold mb-1.5 block">{t('rd.whatIfExtraDeposit')}</label>
                                        <div className="relative">
                                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">+₹</span>
                                            <input type="number" value={whatIfExtra} onChange={e => setWhatIfExtra(Number(e.target.value)||0)} className={inputCls + " pl-8 border-amber-500/30"} />
                                        </div>
                                    </div>

                                    <div className="p-4 rounded-2xl border bg-amber-500/5 border-amber-500/20 text-center">
                                        <p className="text-muted-foreground text-[10px] font-black uppercase tracking-wider mb-3">{t('rd.revisedOutcome')}</p>
                                        <div className="grid grid-cols-2 gap-3 mb-3">
                                            <div>
                                                 <p className="text-amber-600 dark:text-amber-400 text-[10px] font-bold mb-0.5">{t('rd.newMaturity')}</p>
                                                 <p className="text-foreground font-black text-base">{fmtINR(whatIf.newMaturity)}</p>
                                            </div>
                                            <div>
                                                 <p className="text-amber-600 dark:text-amber-400 text-[10px] font-bold mb-0.5">{t('rd.extraWealth')}</p>
                                                 <p className="text-brand-green font-black text-base">+{fmtINR(whatIf.addedWealth)}</p>
                                            </div>
                                        </div>
                                        <div className="bg-card p-2 rounded-xl border border-border/50 text-[10px] text-muted-foreground flex gap-2 text-left">
                                             <Info size={14} className="text-amber-500 shrink-0"/>
                                             <p>{t('rd.justExtraYields', { extra: fmtINR(whatIf.newMonthly - result.validMonthly), bonus: fmtINR(whatIf.extraInterest) })}</p>
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                {/* 5. MONTH-WISE SCHEDULE TABLE */}
                <div className="rounded-3xl border border-border bg-card overflow-hidden mb-6">
                    <button onClick={() => setShowTable(p => !p)} className="w-full flex items-center justify-between p-5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-foreground rounded-lg text-background"><BarChart2 size={16} /></div>
                            <span className="text-foreground font-bold text-sm">{t('rd.monthlySchedule')}</span>
                        </div>
                        {showTable ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>

                    <AnimatePresence>
                        {showTable && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                <div className="px-5 pb-5 pt-1">
                                    <div className="rounded-2xl overflow-hidden border border-border mt-2">
                                        <div className="grid grid-cols-3 bg-muted px-3 py-2.5">
                                            {[t('rd.month'), t('rd.totalDeposit'), t('rd.balance')].map(h => (<p key={h} className="text-muted-foreground text-[10px] font-black uppercase tracking-wider">{h}</p>))}
                                        </div>
                                        <div className="divide-y divide-border/50">
                                            {result.schedule.slice((page - 1) * 12, page * 12).map((row) => (
                                                <div key={row.month} className="grid grid-cols-3 px-3 py-3 bg-background items-center">
                                                    <p className="text-foreground text-xs font-bold">{t('rd.mo')} {row.month}</p>
                                                    <p className="text-muted-foreground text-xs font-mono">{fmtINR(row.deposit * row.month)}</p>
                                                    <div>
                                                        <p className="text-foreground text-xs font-bold font-mono">{fmtINR(row.balance)}</p>
                                                        <p className="text-brand-green text-[9px] font-mono mt-0.5">+{fmtINR(row.cumInterest)} {t('rd.int')}</p>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                        
                                        {/* Pagination */}
                                        {result.schedule.length > 12 && (
                                            <div className="bg-muted px-3 py-2.5 flex justify-between items-center border-t border-border">
                                                <button disabled={page === 1} onClick={() => setPage(p => p - 1)} aria-label={t('common.previous', 'Previous')} className="p-1.5 rounded bg-background border border-border disabled:opacity-50 text-foreground transition-opacity">
                                                    <ChevronLeft size={14} />
                                                </button>
                                                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{t('rd.page')} {page} {t('rd.of')} {Math.ceil(result.schedule.length / 12)}</p>
                                                <button disabled={page === Math.ceil(result.schedule.length / 12)} onClick={() => setPage(p => p + 1)} aria-label={t('common.next', 'Next')} className="p-1.5 rounded bg-background border border-border disabled:opacity-50 text-foreground transition-opacity">
                                                    <ChevronRight size={14} />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                    <p className="text-center text-[9px] text-muted-foreground mt-3 uppercase tracking-widest font-bold">{t('rd.quarterlyCompoundedRbi')}</p>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                {/* EXPORT OPTIONS */}
                <div className="grid grid-cols-2 gap-3 mb-6">
                    <button
                        onClick={handleDownloadPDF}
                        className="flex flex-col items-center justify-center gap-1.5 py-4 rounded-2xl bg-brand-blue/5 border border-brand-blue/20 text-brand-blue font-bold text-xs transition-colors hover:bg-brand-blue/10 active:scale-95"
                    >
                        <FileText size={20} /> {t('rd.exportReport')}
                    </button>
                    <button
                        onClick={handleDownloadExcel}
                        className="flex flex-col items-center justify-center gap-1.5 py-4 rounded-2xl bg-brand-green/5 border border-brand-green/20 text-brand-green font-bold text-xs transition-colors hover:bg-brand-green/10 active:scale-95"
                    >
                        <FileText size={20} /> {t('rd.excelData')}
                    </button>
                </div>
            </div>

            {/* The start date is entered once, in the card under the time period; this is the full view. */}
            <div className={rdStatus ? undefined : 'px-4 mb-5'}>
            <TrackerFullSection active={!!rdStatus} kind="investment">
            {rdStatus && (
                <div className="px-4 mb-5">
                    <LiveStatusCard
                        calculatorType="RD"
                        profileData={{ monthlyDeposit: monthly, annualRate: effectiveRate, tenureMonths: months, startDate: rdStartDate }}
                        title={t('rd.liveRdStatus')}
                        subtitle={t('rd.liveRdSubtitle', { months, effectiveRate })}
                        startDate={rdStartDate}
                        metrics={[
                            { label: t('rd.deposited'), value: fmtINR(rdStatus.totalDeposited) },
                            { label: t('rd.interestEarned'), value: fmtINR(rdStatus.interestEarned), color: 'amber' },
                            { label: t('rd.currentValue'), value: fmtINR(rdStatus.currentValue), color: 'green' },
                        ]}
                        progressPercent={rdStatus.percentComplete}
                        progressLabel={t('rd.progressLabel', { monthsInvested: rdStatus.monthsInvested, months, percentComplete: rdStatus.percentComplete.toFixed(1) })}
                        insightText={rdStatus.monthsRemaining > 0 ? t('rd.insightMaturityPending', { maturityDate: formatDateUI(parseLocalDate(rdStatus.maturityDate), { day: 'numeric', month: 'short', year: 'numeric' }), maturityValue: fmtINR(rdStatus.maturityValue) }) : t('rd.insightMatured', { maturityValue: fmtINR(rdStatus.maturityValue) })}
                    />
                </div>
            )}
            </TrackerFullSection>
            </div>

            <DisclaimerComponent module="rd" />
        </div>
    );
}
