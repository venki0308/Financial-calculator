import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChevronDown, ChevronUp, Save, Check, FileText, Download, ShieldAlert, ChevronLeft, ChevronRight, Activity, BrainCircuit, Target, BarChart2, Info, TrendingUp, RotateCw, ShieldCheck, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatINR } from '../utils/calculations';
import { formatDateUI } from '../utils/uiLocale';
import { useLiveDefault, useLiveRates } from '../hooks/useLiveRates';
import RatesAsOf from '../components/RatesAsOf';
import { smallSavingsQuarterLabel, recommendationText } from '../utils/saveUiLabels';
import { exportToPDF, exportToExcel, ExportConfig } from '../utils/exportReport';
import { lightColors } from '../theme/colors';
import { useCalculatorStore } from '../store/useCalculatorStore';
import TaxInputGroup from '../components/TaxInputGroup';
import RiskCategoryTags from '../components/RiskCategoryTags';
import { TaxRegime, calculateAssetTax } from '../utils/taxEngine';
import { DecisionEngine } from '../services/DecisionEngine';
import TrackerStartCard, { TrackerFullSection } from '../components/TrackerStartCard';
import { todayStr, parseLocalDate } from '../utils/dateUtils';
import LiveStatusCard from '../components/LiveStatusCard';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { calculateKvpStatus } from '../utils/investmentStatusEngine';
import NumberInput from '../components/NumberInput';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

const fmtINR = (v: number) => formatINR(Math.round(v));
const ITEMS_PER_PAGE = 5;
// KVP Scheme 2019 para 4: at least ₹1,000 (multiples of ₹100), no upper limit.
const MIN_DEPOSIT = 1000;
const SAVED_LABELS: Record<string, string> = {
    primary: 'kvp.maturityAmountDoubled', investment: 'kvp.investmentAmount', rate: 'kvp.interestRatePA',
    annualIncome: 'taxInput.totalAnnualIncome', inflation: 'kvp.inflationRate',
    maturity: 'kvp.maturityAmountDoubled', doublesIn: 'kvp.doublesIn',
};

// Current KVP rate: 7.5% p.a. -> doubles in 115 months
// Premature encashment is allowed after 2.5 years (30 months)
const PREMATURE_LOCK = 30;

export default function KVPCalculator() {
    const liveRates = useLiveRates();
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { addSaved, removeSaved, addHistory, savedCalculations } = useCalculatorStore();


    const [investment, setInvestment] = useState(50000);
    const [rate, setRate] = useLiveDefault(liveRates.smallSavings.rates.kvp);
    const [annualIncome, setAnnualIncome] = useState(1200000);
    const [taxRegime, setTaxRegime] = useState<TaxRegime>('new');
    const [inflation, setInflation] = useState(5.0); // RBI FY 2025-26 CPI ~4.8%
    
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [saved, setSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [currentPage, setCurrentPage] = useState(0);
    const [kvpPurchaseDate, setKvpPurchaseDate] = useState('');

    // The Government fixes the months to double with each rate (KVP Scheme 2019 para 5(2)); at the notified
    // rate the screen and the tracker use those months (115 at 7.5%), at the user's own rate the formula's.
    const notifiedMonths = rate === liveRates.smallSavings.rates.kvp ? liveRates.smallSavings.rates.kvpMaturityMonths : undefined;

    const result = useMemo(() => {
        // Exact doubling time using annual compounding: t = ln(2) / ln(1 + r/100)
        if (rate <= 0) return { doublingMonths: 0, doublingYearsTotal: 0, maturity: investment, yearTable: [], premature: [], cagr: 0, taxLiable: 0, postTaxMaturity: investment, postTaxCAGR: 0, realMaturity: investment, realReturn: 0, totalInterest: 0 };
        const doublingYearsExact = Math.log(2) / Math.log(1 + rate / 100);
        const doublingMonths = notifiedMonths ?? Math.round(doublingYearsExact * 12);
        const maturity = investment * 2;
        const doublingYearsTotal = doublingMonths / 12;

        // Value at every year for pagination table
        const yearTable = [];
        let curVal = investment;
        for (let y = 1; y <= Math.ceil(doublingYearsTotal); y++) {
            // KVP compounds annually
            const newVal = investment * Math.pow(1 + rate / 100, y);
            const displayVal = y === Math.ceil(doublingYearsTotal) ? maturity : newVal;
            
            yearTable.push({
                year: y,
                openBal: curVal,
                interest: displayVal - curVal,
                closeBal: displayVal
            });
            curVal = displayVal;
        }

        // Premature encashment values (after lock-in) every 6 months
        // KVP compounds annually; convert months to fractional years for value
        const premature: { months: number; value: number; penalty: string }[] = [];
        // Below 30 months is the statutory lock-in: encashment is not possible at all
        // (except death/court order) — no penalty haircut applies once past it.
        for (let m = PREMATURE_LOCK; m < doublingMonths; m += 6) {
            const fv = investment * Math.pow(1 + rate / 100, m / 12);
            premature.push({ months: m, value: fv, penalty: m < PREMATURE_LOCK ? 'locked' : 'none' });
        }

        // Effective annual return (CAGR)
        const cagr = (Math.pow(maturity / investment, 1 / doublingYearsTotal) - 1) * 100;
        const totalInterest = maturity - investment;

        // Tax Impact (Taxed under IFOS)
        // KVP interest is taxed annually on accrual, not as a lump sum at maturity
        const avgAnnualInterest = totalInterest / doublingYearsTotal;
        const taxImpact = calculateAssetTax({
            annualIncome,
            regime: taxRegime,
            assetInterest: avgAnnualInterest,
            deduction80c: 0 // No 80C for KVP
        });

        const taxLiable = Math.max(0, taxImpact.taxPayableOnAsset) * doublingYearsTotal;
        const postTaxMaturity = maturity - taxLiable;
        const postTaxCAGR = (Math.pow(postTaxMaturity / investment, 1 / doublingYearsTotal) - 1) * 100;

        // Inflation Impact
        const inflationFactor = Math.pow(1 + inflation / 100, doublingYearsTotal);
        const realMaturity = postTaxMaturity / inflationFactor;
        const realReturn = postTaxCAGR - inflation;

        return { 
            maturity, doublingMonths, doublingYearsTotal, yearTable, premature, 
            cagr, taxLiable, postTaxMaturity, postTaxCAGR, realMaturity, realReturn, totalInterest
        };
    }, [investment, rate, annualIncome, taxRegime, inflation, notifiedMonths]);

    const kvpStatus = useMemo(() => {
        if (!kvpPurchaseDate || rate <= 0) return null;
        // Same doubling months as the result card above, so the maturity date matches "Doubles In".
        return calculateKvpStatus({ principal: investment, rate, purchaseDate: kvpPurchaseDate, doublingMonths: result.doublingMonths });
    }, [investment, rate, kvpPurchaseDate, result.doublingMonths]);

    const doublingYears = Math.floor(result.doublingMonths / 12);
    const doublingMonthsRem = result.doublingMonths % 12;

    // Every input on the screen: what history and Save store, and what reopening a saved item puts back.
    // Saves from before 29 Nov 2026 kept investment, rate, annualIncome, taxRegime.
    const savedInputs = useMemo<Record<string, unknown>>(() => ({
        investment, rate, annualIncome, taxRegime, inflation, ...(kvpPurchaseDate ? { purchaseDate: kvpPurchaseDate } : {}),
    }), [investment, rate, annualIncome, taxRegime, inflation, kvpPurchaseDate]);
    // Only named figures: the doubling time is written in years and months, never as rupees.
    const savedResults = { primary: result.maturity, maturity: result.maturity, doublesIn: `${doublingYears}y ${doublingMonthsRem}m` };

    useSavedPrefill('kvp', (v) => {
        setInvestment(Math.max(MIN_DEPOSIT, savedNumber(v.investment, investment)));
        if (typeof v.rate === 'number') setRate(v.rate);
        setAnnualIncome(savedNumber(v.annualIncome, annualIncome));
        if (v.taxRegime === 'old' || v.taxRegime === 'new') setTaxRegime(v.taxRegime);
        setInflation(savedNumber(v.inflation, inflation));
        setKvpPurchaseDate(typeof v.purchaseDate === 'string' ? v.purchaseDate : '');
        setSaved(false);
    });

    useEffect(() => {
        if (rate <= 0 || !(result.maturity > 0)) return;
        const timer = setTimeout(() => addHistory({
            id: 'KVP_Calculator_hist', calculatorId: 'kvp', calculatorType: 'KVP Calculator',
            inputValues: savedInputs, resultValues: savedResults, labels: SAVED_LABELS, units: { inflation: 'pct' }, timestamp: Date.now(),
        }), 800);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedInputs, result.maturity, result.doublingMonths]);

    const isAlreadySaved = useMemo(() => savedCalculations.some((s) =>
        s.calculatorId === 'kvp' && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);

    const riskConfig = DecisionEngine.getRiskConfig('KVP');
    const recommendation = useMemo(() => DecisionEngine.getRecommendation({
        calculatorId: 'KVP',
        realReturn: result.realReturn,
        is80CEligible: false,
        postTaxCAGR: result.postTaxCAGR,
        liquidityScore: 3, // Lock in 2.5y is decent compared to NSC
        riskLevel: riskConfig.risk
    }), [result, riskConfig.risk]);

    const handleSave = () => {
        const calcId = crypto.randomUUID();
        addSaved({
            id: calcId,
            calculatorId: 'kvp', calculatorType: 'KVP Calculator',
            inputValues: savedInputs,
            resultValues: savedResults, labels: SAVED_LABELS, units: { inflation: 'pct' },
            timestamp: Date.now()
        });
        setSaved(true);
        setLastSavedId(calcId);
    };

    const handleRemove = () => {
        if (lastSavedId) {
            removeSaved(lastSavedId);
            setLastSavedId(null);
            setSaved(false);
        }
    };

    const handlePDFExport = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        await exportToPDF({
            title: 'KVP Calculator Report',
            inputs: [
                { label: 'Investment Amount', value: `₹${Math.round(investment).toLocaleString('en-IN')}` },
                { label: 'Interest Rate', value: `${rate}% p.a. (compounded annually)` },
                { label: 'Tax Regime', value: taxRegime === 'old' ? 'Old Regime' : 'New Regime' },
                { label: 'Inflation Rate', value: `${inflation}% p.a.` },
            ],
            results: [
                { label: 'Maturity Amount (Doubled)', value: `₹${Math.round(result.maturity).toLocaleString('en-IN')}` },
                { label: 'Total Interest Earned', value: `₹${Math.round(result.totalInterest).toLocaleString('en-IN')}` },
                { label: 'Doubling Period', value: `${doublingYears}y ${doublingMonthsRem}m (${result.doublingMonths} months)` },
                { label: 'CAGR', value: `${result.cagr.toFixed(2)}%` },
                { label: 'Post-Tax Maturity', value: `₹${Math.round(result.postTaxMaturity).toLocaleString('en-IN')}` },
                { label: 'Inflation-Adjusted Value', value: `₹${Math.round(result.realMaturity).toLocaleString('en-IN')}` },
            ],
            chart: {
                type: 'pie',
                segments: [
                    { label: 'Principal Invested', value: investment, color: lightColors.chartPrincipal },
                    { label: 'Interest Earned', value: result.totalInterest, color: lightColors.chartInterest },
                ],
            },
            projectionTitle: 'Yearly Growth',
            projectionColumns: ['Year', 'Opening Balance', 'Interest Earned', 'Closing Balance'],
            projectionRows: result.yearTable.map((y: any) => [
                `Year ${y.year}`,
                `₹${Math.round(y.openBal).toLocaleString('en-IN')}`,
                `₹${Math.round(y.interest).toLocaleString('en-IN')}`,
                `₹${Math.round(y.closeBal).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(kvpStatus ? [{
                    title: `Live Status (as of ${new Date().toLocaleDateString('en-IN')})`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['Months Elapsed', String(kvpStatus.monthsElapsed)],
                        ['Current Value', fmtINR(kvpStatus.valueToday)],
                        ['Gain So Far', fmtINR(kvpStatus.gainSoFar)],
                        ['Progress to Doubling', `${kvpStatus.progressToDoubling.toFixed(1)}%`],
                        ['Doubling Date', kvpStatus.doublingDate],
                        ['Premature Encashment Eligible', kvpStatus.prematureEligible ? 'Yes' : 'No'],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_KVP_Report_${tag}`,
        });
    };

    const handleExcelExport = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        await exportToExcel({
            title: 'KVP Calculator Report',
            inputs: [
                { label: 'Investment Amount', value: `₹${Math.round(investment).toLocaleString('en-IN')}` },
                { label: 'Interest Rate', value: `${rate}% p.a. (compounded annually)` },
                { label: 'Tax Regime', value: taxRegime === 'old' ? 'Old Regime' : 'New Regime' },
                { label: 'Inflation Rate', value: `${inflation}% p.a.` },
            ],
            results: [
                { label: 'Maturity Amount (Doubled)', value: `₹${Math.round(result.maturity).toLocaleString('en-IN')}` },
                { label: 'Total Interest Earned', value: `₹${Math.round(result.totalInterest).toLocaleString('en-IN')}` },
                { label: 'CAGR', value: `${result.cagr.toFixed(2)}%` },
                { label: 'Post-Tax Maturity', value: `₹${Math.round(result.postTaxMaturity).toLocaleString('en-IN')}` },
                { label: 'Inflation-Adjusted Value', value: `₹${Math.round(result.realMaturity).toLocaleString('en-IN')}` },
            ],
            projectionTitle: 'Yearly Growth',
            projectionColumns: ['Year', 'Opening Balance', 'Interest Earned', 'Closing Balance'],
            projectionRows: result.yearTable.map((y: any) => [
                `Year ${y.year}`,
                `₹${Math.round(y.openBal).toLocaleString('en-IN')}`,
                `₹${Math.round(y.interest).toLocaleString('en-IN')}`,
                `₹${Math.round(y.closeBal).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(kvpStatus ? [{
                    title: `Live Status (as of ${new Date().toLocaleDateString('en-IN')})`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['Months Elapsed', String(kvpStatus.monthsElapsed)],
                        ['Current Value', fmtINR(kvpStatus.valueToday)],
                        ['Gain So Far', fmtINR(kvpStatus.gainSoFar)],
                        ['Progress to Doubling', `${kvpStatus.progressToDoubling.toFixed(1)}%`],
                        ['Doubling Date', kvpStatus.doublingDate],
                        ['Premature Encashment Eligible', kvpStatus.prematureEligible ? 'Yes' : 'No'],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_KVP_Report_${tag}`,
        });
    };

    const totalPages = Math.ceil(result.yearTable.length / ITEMS_PER_PAGE);
    const paginatedYears = result.yearTable.slice(
        currentPage * ITEMS_PER_PAGE,
        (currentPage + 1) * ITEMS_PER_PAGE
    );

    const inputCls = "w-full bg-card border border-border rounded-xl px-4 py-3 text-foreground text-sm font-semibold focus:outline-none focus:border-brand-green";

    return (
        <div className="min-h-dvh bg-background" style={{ maxWidth: 428, margin: '0 auto' }}>
            <div className="sticky top-0 z-10 bg-background px-4 pt-14 pb-3 border-b border-border">
                <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-3">
                        <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                            <ArrowLeft size={18} className="text-muted-foreground" />
                        </button>
                        <div>
                            <h1 className="text-lg font-bold text-foreground">{t('kvp.title')}</h1>
                            <p className="text-muted-foreground text-xs">{t('kvp.subtitle')}</p>
                        </div>
                    </div>
                    {saved || isAlreadySaved ? (
                        <div className="flex gap-1">
                            <div role="status" aria-label={t('common.saved')} className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500">
                                <Check size={18} />
                            </div>
                            {lastSavedId && (
                                <button onClick={handleRemove} aria-label={t('common.remove')} className="p-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 transition-all active:scale-95">
                                    <Trash2 size={18} />
                                </button>
                            )}
                        </div>
                    ) : rate > 0 ? (
                        <button onClick={handleSave} aria-label={t('common.saveCalculation')} className="p-2 rounded-xl bg-card border border-border text-brand-green">
                            <Save size={18} />
                        </button>
                    ) : null}
                </div>
                <RiskCategoryTags risk={riskConfig.risk} categories={riskConfig.categories} />
            </div>

            <div className="px-4 pt-5 pb-28 space-y-4">
                <div className="space-y-3">
                    {/* The app's NumberInput: a blank, negative or too small amount goes back to the ₹1,000 minimum. */}
                    <NumberInput label={t('kvp.investmentAmount')} value={investment} onChange={setInvestment} min={MIN_DEPOSIT} max={1000000000} prefix="₹" helperText={t('nsc.minDeposit')} />
                    <div>
                        <NumberInput label={t('kvp.interestRatePA')} value={rate} onChange={setRate} min={0} max={15} step={0.1} suffix="%" helperText={t('kvp.currentRate', { rate: liveRates.smallSavings.rates.kvp, quarter: smallSavingsQuarterLabel() })} />
                        <RatesAsOf className="text-muted-foreground text-[10px] mt-1" />
                    </div>
                    {/* ── Already investing? (entry to the live tracker). KVP has no tenure input (it runs
                        until the money doubles), so the card closes the form, after the last input. ── */}
                    <TrackerStartCard
                        kind="investment"
                        calculatorId="kvp"
                        date={kvpPurchaseDate}
                        onDateChange={setKvpPurchaseDate}
                        maxDate={todayStr()}
                        dateLabel={t('kvp.purchaseDateLabel')}
                        figures={kvpStatus ? [
                            { label: t('kvp.invested'), value: fmtINR(investment) },
                            { label: t('tracker.valueToday', "Today's value"), value: fmtINR(kvpStatus.valueToday), tone: 'good' },
                            { label: t('tracker.gainSoFar', 'Gain so far'), value: fmtINR(kvpStatus.gainSoFar), tone: 'good' },
                            { label: t('tracker.maturityDate', 'Maturity date'), value: formatDateUI(parseLocalDate(kvpStatus.doublingDate), { day: 'numeric', month: 'short', year: 'numeric' }) },
                        ] : undefined}
                        detailsId="tracker-full"
                    />
                </div>

                {rate <= 0 ? (
                    // At 0% the money never doubles: no "doubled" amount and no "0y 0m".
                    <div className="rounded-2xl bg-card border border-border p-5">
                        <p className="text-foreground font-semibold text-sm">{t('kvp.enterRateAboveZero')}</p>
                    </div>
                ) : (
                <div className="rounded-2xl bg-gradient-to-br from-brand-green/20 to-emerald-500/10 border border-brand-green/30 p-5">
                    {/* On the tinted card: secondary text for labels, so they pass in the light theme. */}
                    <p className="text-slate-400 text-xs font-medium mb-1">{t('kvp.maturityAmountDoubled')}</p>
                    <p className="text-foreground font-bold text-3xl">{fmtINR(result.maturity)}</p>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                        <div>
                            <p className="text-slate-400 text-[11px]">{t('kvp.investment')}</p>
                            <p className="text-foreground font-bold text-base">{fmtINR(investment)}</p>
                        </div>
                        <div>
                            <p className="text-slate-400 text-[11px]">{t('kvp.doublesIn')}</p>
                            <p className="text-brand-blue font-bold text-base">{doublingYears}y {doublingMonthsRem}m</p>
                        </div>
                    </div>
                </div>
                )}

                {rate > 0 && (
                <div className="rounded-2xl border border-border bg-card overflow-hidden">
                    <button onClick={() => setShowAdvanced(p => !p)} className="w-full flex items-center justify-between p-4 bg-muted/30">
                        <div className="flex items-center gap-2">
                            <BrainCircuit size={18} className="text-brand-green" />
                            <span className="text-foreground font-semibold text-sm">{t('kvp.decisionAnalytics')}</span>
                        </div>
                        {showAdvanced ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>

                    <AnimatePresence initial={false}>
                        {showAdvanced && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
                                <div className="px-4 pb-4 space-y-6 pt-2">

                                    <div className="flex items-center justify-end gap-2 border-b border-border pb-4">
                                        <button onClick={handlePDFExport} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-green/10 text-brand-green text-xs font-medium hover:bg-brand-green/20 transition-colors">
                                            <FileText size={14} /> {t('kvp.exportPDF')}
                                        </button>
                                        <button onClick={handleExcelExport} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-gold/10 text-brand-gold text-xs font-medium hover:bg-brand-gold/20 transition-colors">
                                            <Download size={14} /> {t('kvp.exportExcel')}
                                        </button>
                                    </div>

                                    {/* 1. Final Recommendation */}
                                    <div className={`p-4 rounded-xl border ${recommendation.status === 'success' ? 'bg-brand-green/10 border-brand-green/30' : recommendation.status === 'warning' ? 'bg-orange-500/10 border-orange-500/30' : 'bg-brand-blue/10 border-brand-blue/30'}`}>
                                        <div className="flex items-center gap-2 mb-1.5">
                                            <ShieldCheck size={16} className={recommendation.status === 'success' ? 'text-brand-green' : recommendation.status === 'warning' ? 'text-orange-500' : 'text-brand-blue'} />
                                            <h3 className={`text-sm font-bold ${recommendation.status === 'success' ? 'text-brand-green' : recommendation.status === 'warning' ? 'text-orange-600 dark:text-orange-400' : 'text-brand-blue'}`}>
                                                {t('kvp.finalRecommendation')}
                                            </h3>
                                        </div>
                                        <p className="text-foreground font-semibold text-sm mb-1">{recommendationText(recommendation).title}</p>
                                        <p className="text-muted-foreground text-xs leading-relaxed">{recommendationText(recommendation).description}</p>
                                    </div>

                                    {/* 2. Smart Insights */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <Activity size={14} /> {t('kvp.smartInsights')}
                                        </h3>
                                        <div className="grid gap-2">
                                            <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/20 flex gap-3">
                                                <Info size={16} className="text-orange-500 shrink-0 mt-0.5" />
                                                <p className="text-[11px] font-medium text-foreground">{t('kvp.no80CDeductionNote')}</p>
                                            </div>
                                            {result.postTaxCAGR > inflation ? (
                                                <div className="p-3 rounded-xl bg-brand-blue/10 border border-brand-blue/20 flex gap-3">
                                                    <TrendingUp size={16} className="text-brand-blue shrink-0 mt-0.5" />
                                                    <p className="text-[11px] font-medium text-foreground">{t('kvp.realReturnBeatsInflation', { percent: (result.postTaxCAGR - inflation).toFixed(2) })}</p>
                                                </div>
                                            ) : (
                                                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 flex gap-3">
                                                    <ShieldAlert size={16} className="text-red-500 shrink-0 mt-0.5" />
                                                    <p className="text-[11px] font-medium text-red-500">{t('kvp.inflationOutpacesReturn', { inflation, postTaxCAGR: result.postTaxCAGR.toFixed(2) })}</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* 3. Tax Analysis */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <BarChart2 size={14} /> {t('kvp.taxEngine')}
                                        </h3>
                                        
                                        <TaxInputGroup 
                                            income={annualIncome} setIncome={setAnnualIncome} 
                                            regime={taxRegime} setRegime={setTaxRegime} 
                                        />

                                        <div className="grid grid-cols-2 gap-3 mt-3">
                                            <div className="bg-muted border border-border rounded-xl p-3">
                                                <p className="text-muted-foreground text-[10px] mb-1">{t('kvp.preTaxCAGR')}</p>
                                                <p className="text-foreground font-bold text-sm">{result.cagr.toFixed(2)}%</p>
                                            </div>
                                            <div className="bg-brand-green/10 border border-brand-green/20 rounded-xl p-3">
                                                <p className="text-brand-green text-[10px] mb-1 font-semibold">{t('kvp.postTaxCAGR')}</p>
                                                <p className="text-brand-green font-bold text-sm">{result.postTaxCAGR.toFixed(2)}%</p>
                                            </div>
                                        </div>

                                        <div className="space-y-2 bg-background p-3 rounded-xl border border-border mt-3">
                                            <div className="flex justify-between items-center py-1">
                                                <span className="text-muted-foreground text-[11px]">{t('kvp.grossMaturity')}</span>
                                                <span className="text-foreground font-medium text-[11px]">{fmtINR(result.maturity)}</span>
                                            </div>
                                            <div className="flex justify-between items-center py-1">
                                                <span className="text-muted-foreground text-[11px]">{t('kvp.taxLiabilityIFOS')}</span>
                                                <span className="text-red-500 font-bold text-[11px] font-mono">-{fmtINR(result.taxLiable)}</span>
                                            </div>
                                            <div className="flex justify-between items-center py-1 pt-2 border-t border-border">
                                                <span className="text-foreground font-semibold text-[11px]">{t('kvp.postTaxMaturity')}</span>
                                                <span className="text-brand-green font-bold text-[11px] font-mono">{fmtINR(result.postTaxMaturity)}</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* 4. Inflation impact */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <TrendingUp size={14} /> {t('kvp.realValue')}
                                        </h3>
                                        <div className="bg-muted border border-border rounded-xl p-3 flex justify-between items-center">
                                            <div>
                                                <label className="text-muted-foreground text-[10px] font-medium block mb-1">{t('kvp.inflationRate')}</label>
                                                <input type="number" value={inflation} onChange={e => setInflation(Number(e.target.value) || 0)} className="w-20 bg-background border border-border rounded-md px-2 py-1 text-foreground text-xs font-semibold focus:outline-none focus:border-brand-green" />
                                            </div>
                                            <div className="text-right">
                                                <p className="text-muted-foreground text-[10px] mb-1">{t('kvp.purchasingPower')}</p>
                                                <p className="text-foreground font-bold text-sm">{fmtINR(result.realMaturity)}</p>
                                            </div>
                                        </div>
                                    </div>

                                    {/* 5. Year-by-year table */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{t('kvp.growthBreakdown')}</h3>
                                        <div className="rounded-xl overflow-hidden border border-border">
                                            <div className="grid grid-cols-4 bg-muted px-2 py-2">
                                                <p className="text-muted-foreground text-[9px] font-bold uppercase">{t('kvp.year')}</p>
                                                <p className="text-muted-foreground text-[9px] font-bold uppercase">{t('kvp.opening')}</p>
                                                <p className="text-muted-foreground text-[9px] font-bold uppercase">{t('kvp.intEarned')}</p>
                                                <p className="text-muted-foreground text-[9px] font-bold uppercase text-right">{t('kvp.closing')}</p>
                                            </div>
                                            {paginatedYears.map((row, i) => (
                                                <div key={row.year} className={`grid grid-cols-4 px-2 py-2 text-[10px] ${i % 2 === 0 ? 'bg-background' : 'bg-muted/30'}`}>
                                                    <p className="text-foreground font-medium">{t('kvp.year')} {row.year}</p>
                                                    <p className="text-foreground">{fmtINR(row.openBal)}</p>
                                                    <p className="text-brand-green">+{fmtINR(row.interest)}</p>
                                                    <p className="text-foreground font-semibold text-right">{fmtINR(row.closeBal)}</p>
                                                </div>
                                            ))}
                                        </div>
                                        {/* Pagination */}
                                        {totalPages > 1 && (
                                            <div className="flex items-center justify-between pt-2">
                                                <button onClick={() => setCurrentPage(p => Math.max(0, p - 1))} disabled={currentPage === 0} aria-label={t('common.previousPage')} className="p-1 rounded-lg hover:bg-muted disabled:opacity-50">
                                                    <ChevronLeft size={16} />
                                                </button>
                                                <span className="text-[10px] text-muted-foreground font-medium">
                                                    {t('kvp.page')} {currentPage + 1} {t('kvp.of')} {totalPages}
                                                </span>
                                                <button onClick={() => setCurrentPage(p => Math.min(totalPages - 1, p + 1))} disabled={currentPage === totalPages - 1} aria-label={t('common.nextPage')} className="p-1 rounded-lg hover:bg-muted disabled:opacity-50">
                                                    <ChevronRight size={16} />
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    {/* 6. Premature encashment */}
                                    {result.premature.length > 0 && (
                                        <div className="space-y-3 pt-2">
                                            <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{t('kvp.prematureEncashment')}</h3>
                                            <div className="rounded-xl overflow-hidden border border-border">
                                                <div className="grid grid-cols-3 bg-muted px-3 py-2">
                                                    {[t('kvp.months'), t('kvp.approxValue'), t('kvp.penaltyInfo')].map(h => (
                                                        <p key={h} className="text-muted-foreground text-[9px] font-bold uppercase">{h}</p>
                                                    ))}
                                                </div>
                                                <div className="max-h-40 overflow-y-auto">
                                                    {result.premature.map((row, i) => (
                                                        <div key={row.months} className={`grid grid-cols-3 px-3 py-2 ${i % 2 === 0 ? 'bg-background' : 'bg-card'}`}>
                                                            <p className="text-foreground text-[10px]">{Math.floor(row.months / 12)}y {row.months % 12 ? (row.months % 12) + 'm' : ''}</p>
                                                            <p className="text-foreground text-[10px] font-semibold">{fmtINR(row.value)}</p>
                                                            <p className={`text-[10px] ${row.penalty === 'none' ? 'text-brand-green' : 'text-amber-500'}`}>{row.penalty === 'none' ? t('kvp.noPenalty') : row.penalty === 'locked' ? t('kvp.locked', 'Locked (min 2.5 yrs)') : t('kvp.penaltyApprox')}</p>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
                )}
            </div>

            {/* The purchase date is entered once, in the card at the end of the form; this is the full view. */}
            <div className="px-4 mb-5">
            <TrackerFullSection active={!!kvpStatus} kind="investment">
            {kvpStatus && (
                <div>
                    <LiveStatusCard
                        calculatorType="KVP"
                        profileData={{ principal: investment, rate, purchaseDate: kvpPurchaseDate }}
                        title={t('kvp.liveStatusTitle')}
                        subtitle={t('kvp.liveStatusSubtitle', { elapsedY: Math.floor(kvpStatus.monthsElapsed / 12), elapsedM: kvpStatus.monthsElapsed % 12, totalY: Math.floor(kvpStatus.doublingMonths / 12), totalM: kvpStatus.doublingMonths % 12 })}
                        startDate={kvpPurchaseDate}
                        metrics={[
                            { label: t('kvp.invested'), value: fmtINR(investment) },
                            { label: t('kvp.valueToday'), value: fmtINR(kvpStatus.valueToday), color: 'green' },
                            { label: t('kvp.gain'), value: fmtINR(kvpStatus.gainSoFar), color: 'green' },
                        ]}
                        progressPercent={kvpStatus.progressToDoubling}
                        progressLabel={`${kvpStatus.progressToDoubling.toFixed(1)}% ${t('kvp.toDoubling')}${kvpStatus.daysToDoubling > 0 ? ` — ${kvpStatus.daysToDoubling} ${t('kvp.daysRemaining')}` : ''}`}
                        warningText={
                            !kvpStatus.prematureEligible
                                ? t('kvp.prematureNotAvailable', { date: formatDateUI(new Date(kvpStatus.prematureEligibleDate), { day: 'numeric', month: 'short', year: 'numeric' }) })
                                : undefined
                        }
                        insightText={
                            kvpStatus.prematureEligible
                                ? t('kvp.prematureAvailable', { currentValue: fmtINR(kvpStatus.valueToday), maturityValue: fmtINR(investment * 2) })
                                : undefined
                        }
                    />
                </div>
            )}
            </TrackerFullSection>
            </div>

            <DisclaimerComponent module="kvp" />
        </div>
    );
}
