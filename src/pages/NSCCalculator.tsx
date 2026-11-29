import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChevronDown, ChevronUp, Save, Check, FileText, Download, ChevronLeft, ChevronRight, Activity, BrainCircuit, Target, BarChart2, Info, TrendingUp, ShieldCheck, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatINR } from '../utils/calculations';
import { useLiveDefault, useLiveRates } from '../hooks/useLiveRates';
import RatesAsOf from '../components/RatesAsOf';
import { smallSavingsQuarterLabel, recommendationText } from '../utils/saveUiLabels';
import { exportToPDF, exportToExcel, ExportConfig, getEnglishT } from '../utils/exportReport';
import { lightColors } from '../theme/colors';
import { useCalculatorStore } from '../store/useCalculatorStore';
import TaxInputGroup from '../components/TaxInputGroup';
import RiskCategoryTags from '../components/RiskCategoryTags';
import { TaxRegime, calculateAssetTax } from '../utils/taxEngine';
import { DecisionEngine } from '../services/DecisionEngine';
import TrackerStartCard, { TrackerFullSection } from '../components/TrackerStartCard';
import { todayStr, parseLocalDate } from '../utils/dateUtils';
import { formatDateUI } from '../utils/uiLocale';
import LiveStatusCard from '../components/LiveStatusCard';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { calculateNscStatus } from '../utils/investmentStatusEngine';
import NumberInput from '../components/NumberInput';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

const fmtINR = (v: number) => formatINR(Math.round(v));
const ITEMS_PER_PAGE = 5;
const LOCK_IN = 5;
// NSC Scheme 2019 para 3: at least ₹1,000 (multiples of ₹100), no upper limit.
const MIN_DEPOSIT = 1000;
// How the Saved and History screens name each stored figure: the same text as on this screen.
const SAVED_LABELS: Record<string, string> = {
    primary: 'nsc.maturityAmount5Years', investment: 'nsc.totalInvestment', rate: 'nsc.interestRatePA',
    annualIncome: 'taxInput.totalAnnualIncome', inflation: 'nsc.expectedInflationRate',
    maturity: 'nsc.maturityAmount5Years', totalInterest: 'nsc.interestEarned',
};

export default function NSCCalculator() {
    const liveRates = useLiveRates();
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { addSaved, removeSaved, addHistory, savedCalculations } = useCalculatorStore();


    const [investment, setInvestment] = useState(50000);
    const [rate, setRate] = useLiveDefault(liveRates.smallSavings.rates.nsc);
    const [annualIncome, setAnnualIncome] = useState(1200000);
    const [taxRegime, setTaxRegime] = useState<TaxRegime>('new');
    const [inflation, setInflation] = useState(5.0); // RBI FY 2025-26 CPI ~4.8%

    const [showAdvanced, setShowAdvanced] = useState(false);
    const [saved, setSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [currentPage, setCurrentPage] = useState(0);
    const [nscPurchaseDate, setNscPurchaseDate] = useState('');

    const result = useMemo(() => {
        // NSC: annually compounded, 5-year lock-in
        const maturity = investment * Math.pow(1 + rate / 100, LOCK_IN);
        const totalInterest = maturity - investment;

        // Year-by-year growth
        const rawTable: { year: number; openBal: number; interest: number; cumInterest: number; closeBal: number }[] = [];
        let bal = investment;
        for (let y = 1; y <= LOCK_IN; y++) {
            const interest = bal * (rate / 100);
            const newBal = bal + interest;
            rawTable.push({ year: y, openBal: bal, interest, cumInterest: newBal - investment, closeBal: newBal });
            bal = newBal;
        }

        // Sec 80C / Sec 123 deduction (Income-tax Act 2025, Schedule XV): the deposit, up to ₹1.5 lakh,
        // in the year it is made, and only in the old regime (s.202). None in the new regime.
        const sec80cDeduction = taxRegime === 'old' ? Math.min(investment, 150000) : 0;

        // Tax on the interest: the person's marginal rate, worked out WITHOUT the deduction. Taking the
        // deduction into the same sum made the "tax on interest" negative, shown as ₹0, in the old regime.
        // NSC interest is taxable as IFOS in each year it accrues (deemed reinvestment rule).
        const avgAnnualInterest = totalInterest / LOCK_IN;
        const taxImpact = calculateAssetTax({
            annualIncome,
            regime: taxRegime,
            assetInterest: avgAnnualInterest,
            deduction80c: 0
        });
        const effectiveRate = Math.max(0, taxImpact.effectiveTaxRate / 100); // marginal rate on scheme interest
        // The deduction lowers the tax of the year the deposit is made; it is not paid with the maturity.
        const taxSaving = sec80cDeduction > 0
            ? Math.max(0, calculateAssetTax({ annualIncome, regime: taxRegime, assetInterest: avgAnnualInterest, deduction80c: sec80cDeduction }).taxSaved80C)
            : 0;

        // Apply marginal rate to each year's accrued interest
        const table = rawTable.map(row => ({
            ...row,
            taxOnInterest: Math.max(0, Math.round(row.interest * effectiveRate))
        }));

        const totalTaxOnInterest = table.reduce((s, r) => s + r.taxOnInterest, 0);
        // What the Post Office pays at maturity, less the tax on the interest (the 80C saving is its own line).
        const postTaxMaturity = maturity - totalTaxOnInterest;
        const postTaxCAGR = investment > 0 ? (Math.pow(postTaxMaturity / investment, 1 / LOCK_IN) - 1) * 100 : 0;
        const realValue = postTaxMaturity / Math.pow(1 + inflation / 100, LOCK_IN);
        const realReturn = postTaxCAGR - inflation;

        return {
            maturity, totalInterest, table, sec80cDeduction, taxSaving,
            taxOnInterest: totalTaxOnInterest, postTaxMaturity, postTaxCAGR, realValue, realReturn, taxImpact
        };
    }, [investment, rate, annualIncome, taxRegime, inflation]);

    // Every input on the screen: what history and Save store, and what reopening a saved item
    // (?saved=<id>) puts back. Saves from before 29 Nov 2026 kept investment, rate, annualIncome, taxRegime.
    const savedInputs = useMemo<Record<string, unknown>>(() => ({
        investment, rate, annualIncome, taxRegime, inflation, ...(nscPurchaseDate ? { purchaseDate: nscPurchaseDate } : {}),
    }), [investment, rate, annualIncome, taxRegime, inflation, nscPurchaseDate]);
    const savedResults = { primary: result.maturity, maturity: result.maturity, totalInterest: result.totalInterest };

    useSavedPrefill('nsc', (v) => {
        setInvestment(Math.max(MIN_DEPOSIT, savedNumber(v.investment, investment)));
        if (typeof v.rate === 'number') setRate(v.rate);
        setAnnualIncome(savedNumber(v.annualIncome, annualIncome));
        if (v.taxRegime === 'old' || v.taxRegime === 'new') setTaxRegime(v.taxRegime);
        setInflation(savedNumber(v.inflation, inflation));
        setNscPurchaseDate(typeof v.purchaseDate === 'string' ? v.purchaseDate : '');
        setSaved(false);
    });

    useEffect(() => {
        if (!(result.maturity > 0)) return;
        const timer = setTimeout(() => addHistory({
            id: 'NSC_Calculator_hist', calculatorId: 'nsc', calculatorType: 'NSC Calculator',
            inputValues: savedInputs, resultValues: savedResults, labels: SAVED_LABELS, units: { inflation: 'pct' }, timestamp: Date.now(),
        }), 800);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedInputs, result.maturity]);

    const nscStatus = useMemo(() => {
        if (!nscPurchaseDate) return null;
        return calculateNscStatus({ principal: investment, rate, purchaseDate: nscPurchaseDate });
    }, [investment, rate, nscPurchaseDate]);

    const riskConfig = DecisionEngine.getRiskConfig('NSC');
    const recommendation = useMemo(() => DecisionEngine.getRecommendation({
        calculatorId: 'NSC',
        realReturn: result.realReturn,
        is80CEligible: taxRegime === 'old' && result.taxSaving > 0,
        postTaxCAGR: result.postTaxCAGR,
        liquidityScore: 2,
        riskLevel: riskConfig.risk
    }), [result, taxRegime, riskConfig.risk]);

    const handleSave = () => {
        const calcId = crypto.randomUUID();
        addSaved({
            id: calcId,
            calculatorId: 'nsc', calculatorType: 'NSC Calculator',
            inputValues: savedInputs,
            resultValues: savedResults, labels: SAVED_LABELS, units: { inflation: 'pct' },
            timestamp: Date.now()
        });
        setSaved(true);
        setLastSavedId(calcId);
    };

    const isAlreadySaved = useMemo(() => savedCalculations.some((s) =>
        s.calculatorId === 'nsc' && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);

    const handleRemove = () => {
        if (lastSavedId) {
            removeSaved(lastSavedId);
            setLastSavedId(null);
            setSaved(false);
        }
    };

    const handlePDFExport = async () => {
        const te = getEnglishT();
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        await exportToPDF({
            title: te('nsc.reportTitle', 'NSC Calculator Report'),
            inputs: [
                { label: te('nsc.investmentAmountLabel', 'Investment Amount'), value: `₹${Math.round(investment).toLocaleString('en-IN')}` },
                { label: te('nsc.interestRateLabel', 'Interest Rate'), value: `${rate}% ${te('nsc.perAnnum', 'p.a.')}` },
                { label: te('nsc.tenureLabel', 'Tenure'), value: te('nsc.fiveYearsFixed', '5 Years (Fixed)') },
                { label: te('nsc.taxRegimeLabel', 'Tax Regime'), value: taxRegime === 'old' ? te('nsc.oldRegime', 'Old Regime') : te('nsc.newRegime', 'New Regime') },
            ],
            results: [
                { label: te('nsc.maturityAmountLabel', 'Maturity Amount'), value: `₹${Math.round(result.maturity).toLocaleString('en-IN')}` },
                { label: te('nsc.totalInterestEarnedLabel', 'Total Interest Earned'), value: `₹${Math.round(result.totalInterest).toLocaleString('en-IN')}` },
                { label: te('nsc.sec80CDeductionLabel', 'Sec 80C Deduction'), value: taxRegime === 'old' ? `₹${Math.round(result.sec80cDeduction).toLocaleString('en-IN')}` : te('nsc.notInNewRegime', 'Not available in the new regime') },
                ...(taxRegime === 'old' ? [{ label: te('nsc.initialTaxSaving', 'Tax saved in the first year (old regime)'), value: `₹${Math.round(result.taxSaving).toLocaleString('en-IN')}` }] : []),
                { label: te('nsc.totalTaxOnInterest5Yrs', 'Total Tax on Interest (5 Yrs)'), value: `₹${Math.round(result.taxOnInterest).toLocaleString('en-IN')}` },
                { label: te('nsc.postTaxMaturityLabel', 'Post-Tax Maturity'), value: `₹${Math.round(result.postTaxMaturity).toLocaleString('en-IN')}` },
                { label: te('nsc.inflationAdjustedValueLabel', 'Inflation-Adjusted Value'), value: `₹${Math.round(result.realValue).toLocaleString('en-IN')}` },
            ],
            chart: {
                type: 'pie',
                segments: [
                    { label: te('nsc.principalInvested', 'Principal Invested'), value: investment, color: lightColors.chartPrincipal },
                    { label: te('nsc.interestEarnedChart', 'Interest Earned'), value: result.totalInterest, color: lightColors.chartInterest },
                ],
            },
            projectionTitle: te('nsc.yearWiseGrowth', 'Year-Wise Growth'),
            projectionColumns: [te('nsc.yearCol', 'Year'), te('nsc.openingBalanceCol', 'Opening Balance'), te('nsc.interestEarnedCol', 'Interest Earned'), te('nsc.closingBalanceCol', 'Closing Balance')],
            projectionRows: result.table.map((y: any) => [
                `${te('nsc.yearPrefix', 'Year')} ${y.year}`,
                `₹${Math.round(y.openBal).toLocaleString('en-IN')}`,
                `₹${Math.round(y.interest).toLocaleString('en-IN')}`,
                `₹${Math.round(y.closeBal).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(nscStatus ? [{
                    title: `${te('nsc.liveStatusAsOf', 'Live Status (as of')} ${new Date().toLocaleDateString('en-IN')})`,
                    columns: [te('nsc.metricCol', 'Metric'), te('nsc.valueCol', 'Value')],
                    rows: [
                        [te('nsc.nscAge', 'NSC Age'), `${nscStatus.yearsCompleted}y ${nscStatus.monthsInCurrentYear}m`],
                        [te('nsc.currentValue', 'Current Value'), fmtINR(nscStatus.valueToday)],
                        [te('nsc.interestEarnedMetric', 'Interest Earned'), fmtINR(nscStatus.interestEarned)],
                        [te('nsc.maturityDate', 'Maturity Date'), nscStatus.maturityDate],
                        [te('nsc.daysToMaturity', 'Days to Maturity'), String(nscStatus.daysToMaturity)],
                        [te('nsc.maturityValue', 'Maturity Value'), fmtINR(nscStatus.maturityValue)],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_NSC_Report_${tag}`,
        });
    };

    const handleExcelExport = async () => {
        const te = getEnglishT();
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        await exportToExcel({
            title: te('nsc.reportTitle', 'NSC Calculator Report'),
            inputs: [
                { label: te('nsc.investmentAmountLabel', 'Investment Amount'), value: `₹${Math.round(investment).toLocaleString('en-IN')}` },
                { label: te('nsc.interestRateLabel', 'Interest Rate'), value: `${rate}% ${te('nsc.perAnnum', 'p.a.')}` },
                { label: te('nsc.tenureLabel', 'Tenure'), value: te('nsc.fiveYearsFixed', '5 Years (Fixed)') },
                { label: te('nsc.taxRegimeLabel', 'Tax Regime'), value: taxRegime === 'old' ? te('nsc.oldRegime', 'Old Regime') : te('nsc.newRegime', 'New Regime') },
            ],
            results: [
                { label: te('nsc.maturityAmountLabel', 'Maturity Amount'), value: `₹${Math.round(result.maturity).toLocaleString('en-IN')}` },
                { label: te('nsc.totalInterestEarnedLabel', 'Total Interest Earned'), value: `₹${Math.round(result.totalInterest).toLocaleString('en-IN')}` },
                { label: te('nsc.sec80CDeductionLabel', 'Sec 80C Deduction'), value: taxRegime === 'old' ? `₹${Math.round(result.sec80cDeduction).toLocaleString('en-IN')}` : te('nsc.notInNewRegime', 'Not available in the new regime') },
                ...(taxRegime === 'old' ? [{ label: te('nsc.initialTaxSaving', 'Tax saved in the first year (old regime)'), value: `₹${Math.round(result.taxSaving).toLocaleString('en-IN')}` }] : []),
                { label: te('nsc.totalTaxOnInterest5Yrs', 'Total Tax on Interest (5 Yrs)'), value: `₹${Math.round(result.taxOnInterest).toLocaleString('en-IN')}` },
                { label: te('nsc.postTaxMaturityLabel', 'Post-Tax Maturity'), value: `₹${Math.round(result.postTaxMaturity).toLocaleString('en-IN')}` },
                { label: te('nsc.inflationAdjustedValueLabel', 'Inflation-Adjusted Value'), value: `₹${Math.round(result.realValue).toLocaleString('en-IN')}` },
            ],
            projectionTitle: te('nsc.yearWiseGrowth', 'Year-Wise Growth'),
            projectionColumns: [te('nsc.yearCol', 'Year'), te('nsc.openingBalanceCol', 'Opening Balance'), te('nsc.interestEarnedCol', 'Interest Earned'), te('nsc.closingBalanceCol', 'Closing Balance')],
            projectionRows: result.table.map((y: any) => [
                `${te('nsc.yearPrefix', 'Year')} ${y.year}`,
                `₹${Math.round(y.openBal).toLocaleString('en-IN')}`,
                `₹${Math.round(y.interest).toLocaleString('en-IN')}`,
                `₹${Math.round(y.closeBal).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(nscStatus ? [{
                    title: `${te('nsc.liveStatusAsOf', 'Live Status (as of')} ${new Date().toLocaleDateString('en-IN')})`,
                    columns: [te('nsc.metricCol', 'Metric'), te('nsc.valueCol', 'Value')],
                    rows: [
                        [te('nsc.nscAge', 'NSC Age'), `${nscStatus.yearsCompleted}y ${nscStatus.monthsInCurrentYear}m`],
                        [te('nsc.currentValue', 'Current Value'), fmtINR(nscStatus.valueToday)],
                        [te('nsc.interestEarnedMetric', 'Interest Earned'), fmtINR(nscStatus.interestEarned)],
                        [te('nsc.maturityDate', 'Maturity Date'), nscStatus.maturityDate],
                        [te('nsc.daysToMaturity', 'Days to Maturity'), String(nscStatus.daysToMaturity)],
                        [te('nsc.maturityValue', 'Maturity Value'), fmtINR(nscStatus.maturityValue)],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_NSC_Report_${tag}`,
        });
    };

    const totalPages = Math.ceil(result.table.length / ITEMS_PER_PAGE);
    const paginatedYears = result.table.slice(
        currentPage * ITEMS_PER_PAGE,
        (currentPage + 1) * ITEMS_PER_PAGE
    );

    const inputCls = "w-full bg-card border border-border rounded-xl px-4 py-3 text-foreground text-sm font-semibold focus:outline-none focus:border-brand-gold";

    return (
        <div className="min-h-dvh bg-background" style={{ maxWidth: 428, margin: '0 auto' }}>
            <div className="sticky top-0 z-10 bg-background px-4 pt-14 pb-3 border-b border-border">
                <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-3">
                        <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                            <ArrowLeft size={18} className="text-muted-foreground" />
                        </button>
                        <div>
                            <h1 className="text-lg font-bold text-foreground">{t('nsc.title')}</h1>
                            <p className="text-muted-foreground text-xs">{t('nsc.subtitle')}</p>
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
                    ) : (
                        <button onClick={handleSave} aria-label={t('common.saveCalculation')} className="p-2 rounded-xl bg-card border border-border text-brand-gold">
                            <Save size={18} />
                        </button>
                    )}
                </div>
                <RiskCategoryTags risk={riskConfig.risk} categories={riskConfig.categories} />
            </div>

            <div className="px-4 pt-5 pb-28 space-y-4">
                <div className="space-y-3">
                    {/* The app's NumberInput: a blank, negative or too small amount goes back to the ₹1,000 minimum. */}
                    <NumberInput label={t('nsc.totalInvestment')} value={investment} onChange={setInvestment} min={MIN_DEPOSIT} max={1000000000} prefix="₹" helperText={t('nsc.minDeposit')} />
                    <div>
                        <NumberInput label={t('nsc.interestRatePA')} value={rate} onChange={setRate} min={0} max={15} step={0.1} suffix="%" helperText={t('nsc.currentRate', { rate: liveRates.smallSavings.rates.nsc, quarter: smallSavingsQuarterLabel() })} />
                        <RatesAsOf className="text-muted-foreground text-[10px] mt-1" />
                    </div>
                    {/* ── Already investing? (entry to the live tracker). NSC has a fixed 5-year term,
                        so the card closes the form, after the last input. ── */}
                    <TrackerStartCard
                        kind="investment"
                        calculatorId="nsc"
                        date={nscPurchaseDate}
                        onDateChange={setNscPurchaseDate}
                        maxDate={todayStr()}
                        dateLabel={t('nsc.purchaseDateLabel')}
                        figures={nscStatus ? [
                            { label: t('nsc.invested'), value: fmtINR(investment) },
                            { label: t('tracker.valueToday', "Today's value"), value: fmtINR(nscStatus.valueToday), tone: 'good' },
                            { label: t('tracker.interestSoFar', 'Interest earned so far'), value: fmtINR(nscStatus.interestEarned), tone: 'good' },
                            { label: t('tracker.maturityDate', 'Maturity date'), value: formatDateUI(parseLocalDate(nscStatus.maturityDate), { day: 'numeric', month: 'short', year: 'numeric' }) },
                        ] : undefined}
                        detailsId="tracker-full"
                    />
                </div>

                <div className="rounded-2xl bg-gradient-to-br from-brand-gold/20 to-amber-500/10 border border-brand-gold/30 p-5">
                    {/* On the tinted card: secondary text for labels and a darker green, so both pass in the light theme. */}
                    <p className="text-slate-400 text-xs font-medium mb-1">{t('nsc.maturityAmount5Years')}</p>
                    <p className="text-foreground font-bold text-3xl">{fmtINR(result.maturity)}</p>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                        <div>
                            <p className="text-slate-400 text-[11px]">{t('nsc.totalInvested')}</p>
                            <p className="text-foreground font-bold text-base">{fmtINR(investment)}</p>
                        </div>
                        <div>
                            <p className="text-slate-400 text-[11px]">{t('nsc.interestEarned')}</p>
                            <p className="text-emerald-800 dark:text-emerald-400 font-bold text-base">{fmtINR(result.totalInterest)}</p>
                        </div>
                    </div>
                </div>

                <div className="rounded-2xl border border-border bg-card overflow-hidden">
                    <button onClick={() => setShowAdvanced(p => !p)} className="w-full flex items-center justify-between p-4 bg-muted/30">
                        <div className="flex items-center gap-2">
                            <BrainCircuit size={18} className="text-brand-gold" />
                            <span className="text-foreground font-semibold text-sm">{t('nsc.decisionAnalytics')}</span>
                        </div>
                        {showAdvanced ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>

                    <AnimatePresence initial={false}>
                        {showAdvanced && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
                                <div className="px-4 pb-4 space-y-6 pt-2">

                                    <div className="flex items-center justify-end gap-2 border-b border-border pb-4">
                                        <button onClick={handlePDFExport} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-gold/10 text-brand-gold text-xs font-medium hover:bg-brand-gold/20 transition-colors">
                                            <FileText size={14} /> {t('nsc.exportPDF')}
                                        </button>
                                        <button onClick={handleExcelExport} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-green/10 text-brand-green text-xs font-medium hover:bg-brand-green/20 transition-colors">
                                            <Download size={14} /> {t('nsc.exportExcel')}
                                        </button>
                                    </div>

                                    {/* 1. Final Recommendation */}
                                    <div className={`p-4 rounded-xl border ${recommendation.status === 'success' ? 'bg-brand-green/10 border-brand-green/30' : recommendation.status === 'warning' ? 'bg-orange-500/10 border-orange-500/30' : 'bg-brand-blue/10 border-brand-blue/30'}`}>
                                        <div className="flex items-center gap-2 mb-1.5">
                                            <ShieldCheck size={16} className={recommendation.status === 'success' ? 'text-brand-green' : recommendation.status === 'warning' ? 'text-orange-500' : 'text-brand-blue'} />
                                            <h3 className={`text-sm font-bold ${recommendation.status === 'success' ? 'text-brand-green' : recommendation.status === 'warning' ? 'text-orange-600 dark:text-orange-400' : 'text-brand-blue'}`}>
                                                {t('nsc.finalRecommendation')}
                                            </h3>
                                        </div>
                                        <p className="text-foreground font-semibold text-sm mb-1">{recommendationText(recommendation).title}</p>
                                        <p className="text-muted-foreground text-xs leading-relaxed">{recommendationText(recommendation).description}</p>
                                    </div>

                                    {/* 2. Tax Analysis */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <BarChart2 size={14} /> {t('nsc.taxAnalysis')}
                                        </h3>
                                        
                                        <TaxInputGroup 
                                            income={annualIncome} setIncome={setAnnualIncome} 
                                            regime={taxRegime} setRegime={setTaxRegime} 
                                        />

                                        <div className="space-y-2 bg-background p-3 rounded-xl border border-border">
                                            <div className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-border border-dashed">
                                                <span className="text-muted-foreground text-xs font-semibold">{t('nsc.sec80CDeduction')}</span>
                                                {taxRegime === 'old'
                                                    ? <span className="text-brand-green font-bold text-xs">{fmtINR(result.sec80cDeduction)}</span>
                                                    : <span className="text-muted-foreground font-semibold text-xs text-right">{t('nsc.notInNewRegime')}</span>}
                                            </div>
                                            {taxRegime === 'old' && (
                                                <div className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-border border-dashed">
                                                    <span className="text-muted-foreground text-xs">{t('nsc.initialTaxSaving')}</span>
                                                    <span className="text-brand-green font-bold text-xs">{fmtINR(result.taxSaving)}</span>
                                                </div>
                                            )}
                                            <div className="flex justify-between items-center py-1">
                                                <span className="text-muted-foreground text-[11px]">{t('nsc.grossMaturity')}</span>
                                                <span className="text-foreground font-medium text-[11px]">{fmtINR(result.maturity)}</span>
                                            </div>
                                            <div className="flex justify-between items-center py-1">
                                                <span className="text-muted-foreground text-[11px]">{t('nsc.totalTaxOnInterest5Yrs')}</span>
                                                <span className="text-red-500 font-bold text-[11px] font-mono">-{fmtINR(result.taxOnInterest)}</span>
                                            </div>
                                            <div className="flex justify-between items-center py-1 pt-2 border-t border-border">
                                                <span className="text-foreground font-semibold text-[11px]">{t('nsc.postTaxMaturity')}</span>
                                                <span className="text-brand-green font-bold text-[11px] font-mono">{fmtINR(result.postTaxMaturity)}</span>
                                            </div>
                                            <div className="flex justify-between items-center py-1 mt-1 bg-muted/50 px-2 rounded-lg">
                                                <span className="text-foreground font-semibold text-[11px]">{t('nsc.effectivePostTaxCAGR')}</span>
                                                <span className="text-brand-gold font-bold text-[13px]">{result.postTaxCAGR.toFixed(2)}%</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* 3. Inflation Adjustments */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <TrendingUp size={14} /> {t('nsc.realValuePurchasingPower')}
                                        </h3>
                                        <div className="bg-muted border border-border rounded-xl p-3">
                                            <label className="text-muted-foreground text-[10px] font-medium block mb-1">{t('nsc.expectedInflationRate')}</label>
                                            <div className="relative mb-3">
                                                <input type="number" value={inflation} onChange={e => setInflation(Number(e.target.value) || 0)} className="w-full bg-background border border-border rounded-md px-3 py-2 text-foreground text-xs font-semibold focus:outline-none focus:border-brand-gold" />
                                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-[10px]">%</span>
                                            </div>
                                            <div className="flex items-end justify-between">
                                                <div>
                                                    <p className="text-muted-foreground text-[10px] mb-1">{t('nsc.realValueAtMaturity')}</p>
                                                    <p className="text-foreground font-bold text-sm">{fmtINR(result.realValue)}</p>
                                                </div>
                                                <div className="text-right">
                                                    <p className="text-muted-foreground text-[10px] mb-1">{t('nsc.realAnnualReturn')}</p>
                                                    <p className={`font-bold text-sm ${result.realReturn >= 0 ? 'text-brand-green' : 'text-red-500'}`}>{result.realReturn.toFixed(2)}%</p>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* 4. Year-by-year table */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{t('nsc.growthBreakdown')}</h3>
                                        <div className="rounded-xl overflow-hidden border border-border">
                                            <div className="grid grid-cols-5 bg-muted px-2 py-2">
                                                <p className="text-muted-foreground text-[9px] font-bold uppercase">{t('nsc.year')}</p>
                                                <p className="text-muted-foreground text-[9px] font-bold uppercase">{t('nsc.interest')}</p>
                                                <p className="text-muted-foreground text-[9px] font-bold uppercase">{t('nsc.tax')}</p>
                                                <p className="text-muted-foreground text-[9px] font-bold uppercase">{t('nsc.cumInt')}</p>
                                                <p className="text-muted-foreground text-[9px] font-bold uppercase text-right">{t('nsc.balance')}</p>
                                            </div>
                                            {paginatedYears.map((row, i) => (
                                                <div key={row.year} className={`grid grid-cols-5 px-2 py-2 text-[10px] ${i % 2 === 0 ? 'bg-background' : 'bg-muted/30'}`}>
                                                    <p className="text-foreground font-medium">{t('nsc.yr')} {row.year}</p>
                                                    <p className="text-brand-green">+{fmtINR(row.interest)}</p>
                                                    <p className="text-red-400">-{fmtINR(row.taxOnInterest)}</p>
                                                    <p className="text-foreground">{fmtINR(row.cumInterest)}</p>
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
                                                    {t('nsc.page')} {currentPage + 1} {t('nsc.of')} {totalPages}
                                                </span>
                                                <button onClick={() => setCurrentPage(p => Math.min(totalPages - 1, p + 1))} disabled={currentPage === totalPages - 1} aria-label={t('common.nextPage')} className="p-1 rounded-lg hover:bg-muted disabled:opacity-50">
                                                    <ChevronRight size={16} />
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </div>

            {/* The purchase date is entered once, in the card at the end of the form; this is the full view. */}
            <div className="px-4 mb-5">
            <TrackerFullSection active={!!nscStatus} kind="investment">
            {nscStatus && (
                <div>
                    <LiveStatusCard
                        calculatorType="NSC"
                        profileData={{ principal: investment, rate, purchaseDate: nscPurchaseDate }}
                        title={t('nsc.liveStatusTitle')}
                        subtitle={`${t('nsc.yearPrefix')} ${nscStatus.yearsCompleted} ${t('nsc.ofTotal')} 5${nscStatus.yearsCompleted >= 5 ? ` — ${t('nsc.matured')}` : ''}`}
                        startDate={nscPurchaseDate}
                        metrics={[
                            { label: t('nsc.invested'), value: fmtINR(investment) },
                            { label: t('nsc.currentValue'), value: fmtINR(nscStatus.valueToday), color: 'green' },
                            { label: t('nsc.interestLabel'), value: fmtINR(nscStatus.interestEarned), color: 'amber' },
                        ]}
                        progressPercent={(nscStatus.yearsCompleted / 5) * 100}
                        progressLabel={`${t('nsc.yearPrefix')} ${nscStatus.yearsCompleted} ${t('nsc.ofTotal')} 5 ${t('nsc.completed')}${nscStatus.daysToMaturity > 0 ? ` — ${nscStatus.daysToMaturity} ${t('nsc.daysToMaturitySuffix')}` : ''}`}
                        insightText={
                            nscStatus.yearsCompleted >= 5
                                ? `${t('nsc.maturedInsight', { maturityValue: fmtINR(nscStatus.maturityValue) })}`
                                : `${t('nsc.yearWiseValues')}: ${nscStatus.yearValues.slice(1, nscStatus.yearsCompleted + 2).map((v, i) => `${t('nsc.yr')}${i + 1}: ${fmtINR(v)}`).join(' | ')}`
                        }
                    />
                </div>
            )}
            </TrackerFullSection>
            </div>

            <DisclaimerComponent module="nsc" />
        </div>
    );
}
