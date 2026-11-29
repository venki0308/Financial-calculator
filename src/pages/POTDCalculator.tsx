import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChevronDown, ChevronUp, Save, Check, FileText, Download, ShieldAlert, Activity, BrainCircuit, Target, BarChart2, Info, TrendingUp, RotateCw, ShieldCheck, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { calculatePOTD, formatINR } from '../utils/calculations';
import { useLiveDefault, useLiveRates } from '../hooks/useLiveRates';
import RatesAsOf from '../components/RatesAsOf';
import { exportToPDF, exportToExcel, getEnglishT, ExportConfig } from '../utils/exportReport';
import { lightColors } from '../theme/colors';
import { useCalculatorStore } from '../store/useCalculatorStore';
import TaxInputGroup from '../components/TaxInputGroup';
import RiskCategoryTags from '../components/RiskCategoryTags';
import { recommendationText } from '../utils/saveUiLabels';
import { TaxRegime, calculateAssetTax } from '../utils/taxEngine';
import { DecisionEngine } from '../services/DecisionEngine';
import TrackerStartCard, { TrackerFullSection } from '../components/TrackerStartCard';
import LiveStatusCard from '../components/LiveStatusCard';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { calculateFdStatus, type FdStatusInput } from '../utils/investmentStatusEngine';
import { todayStr, parseLocalDate } from '../utils/dateUtils';
import { formatDateUI } from '../utils/uiLocale';
import NumberInput from '../components/NumberInput';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

const fmtINR = (v: number) => formatINR(Math.round(v));
// NSTD Scheme 2019 para 4: at least ₹1,000 (multiples of ₹100), no upper limit.
const MIN_DEPOSIT = 1000;
const SAVED_LABELS: Record<string, string> = {
    primary: 'potd.totalReceived', investment: 'potd.totalInvestment', years: 'potd.tenure',
    userIncome: 'taxInput.totalAnnualIncome', inflation: 'potd.inflationRate',
    maturity: 'potd.totalReceived', totalInterest: 'potd.totalInterest',
};

// Current Post Office TD Rates (Q1 FY 2026-27, April-June 2026)

export default function POTDCalculator() {
    const liveRates = useLiveRates();
    const ss = liveRates.smallSavings.rates;
    const TD_RATES: Record<string, number> = { '1': ss.td1y, '2': ss.td2y, '3': ss.td3y, '5': ss.td5y }; // 5-year TD is eligible for 80C / Sec 123
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { addSaved, removeSaved, addHistory, savedCalculations } = useCalculatorStore();


    const [investment, setInvestment] = useState(100000);
    const [years, setYears] = useState<'1' | '2' | '3' | '5'>('5');
    
    // Tax & Decision Engine states
    const [userIncome, setUserIncome] = useState(1200000);
    const [taxRegime, setTaxRegime] = useState<TaxRegime>('new');
    const [inflation, setInflation] = useState(5.0); // RBI FY 2025-26 CPI ~4.8%
    const [fdRate, setFdRate] = useState(7.0);

    const [potdStartDate, setPotdStartDate] = useState('');
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [saved, setSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);

    const rate = TD_RATES[years];

    const potdStatus = useMemo(() => {
        if (!potdStartDate) return null;
        return calculateFdStatus({
            principal: investment,
            annualRate: rate,
            tenureMonths: Number(years) * 12,
            startDate: potdStartDate,
            compoundingFreq: 4,
            payout: 'yearly',
        });
    }, [potdStartDate, investment, rate, years]);

    const result = useMemo(() => {
        const yr = Number(years);
        // Scheme rule (NSTD Scheme 2019, paras 7(2), 7(7)): compounded quarterly within the year,
        // paid out every year, no interest on interest — same function as fincalix.com/post-office-td.
        const td = calculatePOTD(investment, rate, yr);
        const maturity = td.maturity;
        const totalInterest = td.totalInterest;
        const effectiveYield = td.effectiveYield;
        const cagr = (Math.pow(maturity / investment, 1 / yr) - 1) * 100;

        // Year-by-year table: the deposit stays the same; each year's interest is paid out.
        const table: { year: number; openBal: number; interest: number; closeBal: number }[] =
            td.table.map((row) => ({ year: row.year, openBal: investment, interest: row.interest, closeBal: investment }));

        // Comparison: All tenures for same amount
        const comparison = Object.entries(TD_RATES).map(([y, rt]) => {
            const c = calculatePOTD(investment, rt, Number(y));
            return { tenure: y, rate: rt, maturity: c.maturity, interest: c.totalInterest };
        });

        const is5Year = years === '5';
        const eligible80C = is5Year ? Math.min(investment, 150000) : 0;

        // Tax Engine. The interest is taxed every year in both regimes, at the person's marginal rate,
        // worked out WITHOUT the 80C deduction: taking the deduction into the same sum made the tax on the
        // interest negative, shown as ₹0, in the old regime.
        const taxImpact = calculateAssetTax({
            annualIncome: userIncome,
            regime: taxRegime,
            assetInterest: totalInterest / yr, // Approximating annual interest added to income
            deduction80c: 0
        });

        const taxOnInterest = Math.max(0, taxImpact.taxPayableOnAsset) * yr;
        // 5-year TD (Income-tax Act 2025 Schedule XV, old regime only): the deposit lowers the tax of the
        // year it is made. It is its own line, never added to what the Post Office pays.
        const taxBenefit80C = taxRegime === 'old' && eligible80C > 0
            ? Math.max(0, calculateAssetTax({ annualIncome: userIncome, regime: taxRegime, assetInterest: totalInterest / yr, deduction80c: eligible80C }).taxSaved80C)
            : 0;

        const postTaxMaturity = maturity - taxOnInterest;
        // The interest is paid out every year (not reinvested), so the return after tax is a plain yearly
        // figure: (interest − tax) ÷ deposit ÷ years. A compound "post-tax CAGR" looked lower than the
        // yield even with no tax at all.
        const postTaxCAGR = investment > 0 ? ((totalInterest - taxOnInterest) / investment / yr) * 100 : 0;

        // Inflation-adjusted real maturity
        const realPrincipalValue = investment / Math.pow(1 + inflation / 100, yr);
        const realMaturity = postTaxMaturity / Math.pow(1 + inflation / 100, yr);
        const realReturn = postTaxCAGR - inflation;

        // Bank FD comparison (same tenure, quarterly compounding)
        const fdMaturity = investment * Math.pow(1 + fdRate / 400, 4 * yr);
        const fdInterest = fdMaturity - investment;

        const fdTaxImpact = calculateAssetTax({
            annualIncome: userIncome,
            regime: taxRegime,
            assetInterest: fdInterest / yr,
            deduction80c: 0 // the same 80C saving applies to a 5-year tax-saving FD: left out of both
        });

        const fdTaxOnInterest = Math.max(0, fdTaxImpact.taxPayableOnAsset) * yr;
        const fdPostTaxMaturity = fdMaturity - fdTaxOnInterest;

        return {
            maturity, totalInterest, effectiveYield, table, comparison,
            is5Year, eligible80C, taxOnInterest, taxBenefit80C, postTaxMaturity, postTaxCAGR,
            realMaturity, realPrincipalValue, realReturn,
            fdMaturity, fdInterest, fdTaxOnInterest, fdPostTaxMaturity,
            cagr
        };
    }, [investment, years, rate, userIncome, taxRegime, inflation, fdRate, liveRates]);
    // Every input on the screen: what history and Save store, and what reopening a saved item puts back.
    // Saves from before 29 Nov 2026 kept investment, years, rate, userIncome, taxRegime (the rate follows the tenure).
    const savedInputs = useMemo<Record<string, unknown>>(() => ({
        investment, years: Number(years), userIncome, taxRegime, inflation, fdRate, ...(potdStartDate ? { startDate: potdStartDate } : {}),
    }), [investment, years, userIncome, taxRegime, inflation, fdRate, potdStartDate]);
    const savedResults = { primary: result.maturity, maturity: result.maturity, totalInterest: result.totalInterest };

    useSavedPrefill('potd', (v) => {
        setInvestment(Math.max(MIN_DEPOSIT, savedNumber(v.investment, investment)));
        const y = String(v.years);
        if (y === '1' || y === '2' || y === '3' || y === '5') setYears(y);
        setUserIncome(savedNumber(v.userIncome, userIncome));
        if (v.taxRegime === 'old' || v.taxRegime === 'new') setTaxRegime(v.taxRegime);
        setInflation(savedNumber(v.inflation, inflation));
        setFdRate(savedNumber(v.fdRate, fdRate));
        setPotdStartDate(typeof v.startDate === 'string' ? v.startDate : '');
        setSaved(false);
    });

    useEffect(() => {
        if (!(result.maturity > 0)) return;
        const timer = setTimeout(() => addHistory({
            id: 'Post_Office_TD_hist', calculatorId: 'potd', calculatorType: 'Post Office TD',
            inputValues: savedInputs, resultValues: savedResults, labels: SAVED_LABELS, units: { inflation: 'pct', years: 'number' }, timestamp: Date.now(),
        }), 800);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedInputs, result.maturity]);

    const isAlreadySaved = useMemo(() => savedCalculations.some((s) =>
        s.calculatorId === 'potd' && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);


    const riskConfig = DecisionEngine.getRiskConfig('POTD');
    const recommendation = useMemo(() => DecisionEngine.getRecommendation({
        calculatorId: 'POTD',
        realReturn: result.realReturn,
        is80CEligible: result.is5Year,
        postTaxCAGR: result.postTaxCAGR,
        liquidityScore: 3, // Lock-in applies, premature withdrawal possible with penalty
        riskLevel: riskConfig.risk
    }), [result.realReturn, result.postTaxCAGR, result.is5Year, riskConfig.risk]);

    const handleSave = () => {
        const calcId = crypto.randomUUID();
        addSaved({
            id: calcId,
            calculatorId: 'potd', calculatorType: 'Post Office TD',
            inputValues: savedInputs,
            resultValues: savedResults, labels: SAVED_LABELS, units: { inflation: 'pct', years: 'number' },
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
        const te = getEnglishT();
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        await exportToPDF({
            title: te('potd.exportReportTitle', `Post Office Time Deposit Report (${years}Y)`, { years }),
            inputs: [
                { label: te('potd.investmentAmountLabel', 'Investment Amount'), value: `₹${Math.round(investment).toLocaleString('en-IN')}` },
                { label: te('potd.tenureLabel', 'Tenure'), value: `${years} ${years === '1' ? 'Year' : 'Years'}` },
                { label: te('potd.interestRateLabel', 'Interest Rate'), value: `${rate}% ${te('potd.paQuarterlyCompounding', 'p.a. (Quarterly Compounding)')}` },
                { label: te('potd.sec80C123EligibleLabel', 'Sec 80C Eligible'), value: result.is5Year ? te('potd.yes5YearDeposit', 'Yes (5-Year Deposit)') : te('potd.no', 'No') },
            ],
            results: [
                { label: te('potd.totalReceived', 'Total received (deposit + all interest)'), value: `₹${Math.round(result.maturity).toLocaleString('en-IN')}` },
                { label: te('potd.totalInterestEarnedLabel', 'Total Interest Earned'), value: `₹${Math.round(result.totalInterest).toLocaleString('en-IN')}` },
                { label: te('potd.effectiveAnnualYieldLabel', 'Effective Annual Yield'), value: `${result.effectiveYield.toFixed(2)}%` },
                { label: te('potd.cagrLabel', 'CAGR'), value: `${result.cagr.toFixed(2)}%` },
                { label: te('potd.estTaxOnInterest', 'Est. Tax on Interest'), value: `₹${Math.round(result.taxOnInterest).toLocaleString('en-IN')}` },
                ...(result.taxBenefit80C > 0 ? [{ label: te('potd.upfrontSec80CTaxSaving', 'Tax saved in the first year (old regime)'), value: `₹${Math.round(result.taxBenefit80C).toLocaleString('en-IN')}` }] : []),
                { label: te('potd.netPostTaxMaturity', 'Total received after tax'), value: `₹${Math.round(result.postTaxMaturity).toLocaleString('en-IN')}` },
            ],
            chart: {
                type: 'pie',
                segments: [
                    { label: te('potd.principalInvested', 'Principal Invested'), value: investment, color: lightColors.chartPrincipal },
                    { label: te('potd.interestEarned', 'Interest Earned'), value: result.totalInterest, color: lightColors.chartInterest },
                ],
            },
            projectionTitle: te('potd.yearWiseTDGrowth', 'Year-wise TD Growth'),
            projectionColumns: [te('potd.yearCol', 'Year'), te('potd.openingBalanceCol', 'Opening Balance'), te('potd.interestEarnedCol', 'Interest Earned'), te('potd.closingBalanceCol', 'Closing Balance')],
            projectionRows: result.table.map((y: any) => [
                `${te('potd.yearCol', 'Year')} ${y.year}`,
                `₹${Math.round(y.openBal).toLocaleString('en-IN')}`,
                `₹${Math.round(y.interest).toLocaleString('en-IN')}`,
                `₹${Math.round(y.closeBal).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(potdStatus ? [{
                    title: te('potd.liveStatusAsOf', `Live Status (as of ${new Date().toLocaleDateString('en-IN')})`, { date: new Date().toLocaleDateString('en-IN') }),
                    columns: [te('potd.metricCol', 'Metric'), te('potd.valueCol', 'Value')],
                    rows: [
                        [te('potd.daysInvested', 'Days Invested'), String(potdStatus.daysInvested)],
                        [te('potd.interestEarned', 'Interest Earned'), fmtINR(potdStatus.interestEarnedToday)],
                        [te('potd.currentValue', 'Current Value'), fmtINR(potdStatus.valueToday)],
                        [te('potd.daysRemaining', 'Days Remaining'), String(potdStatus.daysRemaining)],
                        [te('potd.maturityDateLabel', 'Maturity Date'), potdStatus.maturityDate],
                        [te('potd.dailyEarning', 'Daily Earning'), fmtINR(potdStatus.dailyEarning)],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_POTD_Report_${tag}`,
        });
    };

    const handleExcelExport = async () => {
        const te = getEnglishT();
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        await exportToExcel({
            title: te('potd.exportReportTitle', `Post Office Time Deposit Report (${years}Y)`, { years }),
            inputs: [
                { label: te('potd.investmentAmountLabel', 'Investment Amount'), value: `₹${Math.round(investment).toLocaleString('en-IN')}` },
                { label: te('potd.tenureLabel', 'Tenure'), value: `${years} ${years === '1' ? 'Year' : 'Years'}` },
                { label: te('potd.interestRateLabel', 'Interest Rate'), value: `${rate}% ${te('potd.paQuarterlyCompounding', 'p.a. (Quarterly Compounding)')}` },
                { label: te('potd.sec80C123EligibleLabel', 'Sec 80C Eligible'), value: result.is5Year ? te('potd.yes5YearDeposit', 'Yes (5-Year Deposit)') : te('potd.no', 'No') },
            ],
            results: [
                { label: te('potd.totalReceived', 'Total received (deposit + all interest)'), value: `₹${Math.round(result.maturity).toLocaleString('en-IN')}` },
                { label: te('potd.totalInterestEarnedLabel', 'Total Interest Earned'), value: `₹${Math.round(result.totalInterest).toLocaleString('en-IN')}` },
                { label: te('potd.effectiveAnnualYieldLabel', 'Effective Annual Yield'), value: `${result.effectiveYield.toFixed(2)}%` },
                { label: te('potd.cagrLabel', 'CAGR'), value: `${result.cagr.toFixed(2)}%` },
                { label: te('potd.estTaxOnInterest', 'Est. Tax on Interest'), value: `₹${Math.round(result.taxOnInterest).toLocaleString('en-IN')}` },
                ...(result.taxBenefit80C > 0 ? [{ label: te('potd.upfrontSec80CTaxSaving', 'Tax saved in the first year (old regime)'), value: `₹${Math.round(result.taxBenefit80C).toLocaleString('en-IN')}` }] : []),
                { label: te('potd.netPostTaxMaturity', 'Total received after tax'), value: `₹${Math.round(result.postTaxMaturity).toLocaleString('en-IN')}` },
            ],
            projectionTitle: te('potd.yearWiseTDGrowth', 'Year-wise TD Growth'),
            projectionColumns: [te('potd.yearCol', 'Year'), te('potd.openingBalanceCol', 'Opening Balance'), te('potd.interestEarnedCol', 'Interest Earned'), te('potd.closingBalanceCol', 'Closing Balance')],
            projectionRows: result.table.map((y: any) => [
                `${te('potd.yearCol', 'Year')} ${y.year}`,
                `₹${Math.round(y.openBal).toLocaleString('en-IN')}`,
                `₹${Math.round(y.interest).toLocaleString('en-IN')}`,
                `₹${Math.round(y.closeBal).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(potdStatus ? [{
                    title: te('potd.liveStatusAsOf', `Live Status (as of ${new Date().toLocaleDateString('en-IN')})`, { date: new Date().toLocaleDateString('en-IN') }),
                    columns: [te('potd.metricCol', 'Metric'), te('potd.valueCol', 'Value')],
                    rows: [
                        [te('potd.daysInvested', 'Days Invested'), String(potdStatus.daysInvested)],
                        [te('potd.interestEarned', 'Interest Earned'), fmtINR(potdStatus.interestEarnedToday)],
                        [te('potd.currentValue', 'Current Value'), fmtINR(potdStatus.valueToday)],
                        [te('potd.daysRemaining', 'Days Remaining'), String(potdStatus.daysRemaining)],
                        [te('potd.maturityDateLabel', 'Maturity Date'), potdStatus.maturityDate],
                        [te('potd.dailyEarning', 'Daily Earning'), fmtINR(potdStatus.dailyEarning)],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_POTD_Report_${tag}`,
        });
    };

    const inputCls = "w-full bg-card border border-border rounded-xl px-4 py-3 text-foreground text-sm font-semibold focus:outline-none focus:border-brand-blue";

    return (
        <div className="min-h-dvh bg-background" style={{ maxWidth: 428, margin: '0 auto' }}>
            <div className="sticky top-0 z-10 bg-background px-4 pt-14 pb-3 border-b border-border">
                <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-3">
                        <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                            <ArrowLeft size={18} className="text-muted-foreground" />
                        </button>
                        <div>
                            <h1 className="text-lg font-bold text-foreground">{t('potd.title')}</h1>
                            <p className="text-muted-foreground text-xs">{t('potd.subtitle')}</p>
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
                        <button onClick={handleSave} aria-label={t('common.saveCalculation')} className="p-2 rounded-xl bg-card border border-border text-brand-blue">
                            <Save size={18} />
                        </button>
                    )}
                </div>
                <RiskCategoryTags risk={riskConfig.risk} categories={riskConfig.categories} />
            </div>

            <div className="px-4 pt-5 pb-28 space-y-4">
                <div className="space-y-3">
                    <div>
                        <label className="text-muted-foreground text-xs font-medium mb-2 block">{t('potd.tenure')}</label>
                        <div className="grid grid-cols-4 gap-2">
                            {(['1', '2', '3', '5'] as const).map(y => (
                                <button
                                    key={y}
                                    onClick={() => setYears(y)}
                                    className={`py-2 rounded-xl font-semibold text-sm transition-colors border flex flex-col items-center gap-0.5 ${years === y ? 'bg-brand-blue text-white border-brand-blue' : 'bg-card text-foreground border-border hover:border-brand-blue/50'}`}
                                >
                                    <span>{y} {t('potd.year')}</span>
                                    <span className={`text-[10px] font-medium ${years === y ? 'text-white' : 'text-muted-foreground'}`}>{TD_RATES[y]}%</span>
                                </button>
                            ))}
                        </div>
                        <RatesAsOf className="text-muted-foreground text-[10px] mt-2" />
                        {years === '5' && (
                            <p className="text-brand-green text-[10px] mt-1.5 font-semibold">{t('potd.sec80CEligible')}</p>
                        )}
                    </div>

                    {/* ── Already investing? (entry to the live tracker) ── */}
                    <TrackerStartCard
                        kind="investment"
                        calculatorId="potd"
                        date={potdStartDate}
                        onDateChange={setPotdStartDate}
                        maxDate={todayStr()}
                        dateLabel={t('potd.potdStartDate')}
                        figures={potdStatus ? [
                            { label: t('potd.invested'), value: fmtINR(investment) },
                            { label: t('potd.valueToday'), value: fmtINR(potdStatus.valueToday), tone: 'good' },
                            { label: t('potd.interestEarned'), value: fmtINR(potdStatus.interestEarnedToday), tone: 'good' },
                            { label: t('potd.maturityDateLabel'), value: formatDateUI(parseLocalDate(potdStatus.maturityDate), { day: 'numeric', month: 'short', year: 'numeric' }) },
                        ] : undefined}
                        detailsId="tracker-full"
                    />

                    {/* The app's NumberInput: a blank, negative or too small amount goes back to the ₹1,000 minimum. */}
                    <NumberInput label={t('potd.totalInvestment')} value={investment} onChange={setInvestment} min={MIN_DEPOSIT} max={1000000000} prefix="₹" helperText={t('nsc.minDeposit')} />
                </div>

                <div className="rounded-2xl bg-gradient-to-br from-brand-blue/20 to-blue-500/10 border border-brand-blue/30 p-5">
                    {/* On the tinted card: secondary text for labels and a darker green, so both pass in the light theme. */}
                    {/* The interest is paid out every year: this is everything received over the term, not one payment at the end. */}
                    <p className="text-slate-400 text-xs font-medium mb-1">{t('potd.totalReceived')}</p>
                    <p className="text-foreground font-bold text-3xl">{fmtINR(result.maturity)}</p>
                    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-2">
                        <div className="flex-1 basis-[28%]">
                            <p className="text-slate-400 text-[10px]">{t('potd.invested')}</p>
                            <p className="text-foreground font-bold text-sm">{fmtINR(investment)}</p>
                        </div>
                        <div className="flex-1 basis-[28%]">
                            <p className="text-slate-400 text-[10px]">{t('potd.totalInterest')}</p>
                            <p className="text-emerald-800 dark:text-emerald-400 font-bold text-sm">+{fmtINR(result.totalInterest)}</p>
                        </div>
                        <div className="flex-1 basis-[28%]">
                            <p className="text-slate-400 text-[10px]">{t('potd.effectiveYield')}</p>
                            <p className="text-brand-blue font-bold text-sm">{result.effectiveYield.toFixed(2)}%</p>
                        </div>
                    </div>
                    <p className="text-brand-blue text-[10px] font-medium mt-3">{t('potd.compoundedQuarterly')}</p>
                </div>

                <div className="rounded-2xl border border-border bg-card overflow-hidden">
                    <button onClick={() => setShowAdvanced(p => !p)} className="w-full flex items-center justify-between p-4 bg-muted/30">
                        <div className="flex items-center gap-2">
                            <BrainCircuit size={18} className="text-brand-blue" />
                            <span className="text-foreground font-semibold text-sm">{t('potd.decisionAnalytics')}</span>
                        </div>
                        {showAdvanced ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>

                    <AnimatePresence initial={false}>
                        {showAdvanced && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
                                <div className="px-4 pb-4 space-y-6 pt-2">

                                    <div className="flex items-center justify-end gap-2 border-b border-border pb-4">
                                        <button onClick={handlePDFExport} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-blue/10 text-brand-blue text-xs font-medium hover:bg-brand-blue/20 transition-colors">
                                            <FileText size={14} /> {t('potd.exportPDF')}
                                        </button>
                                        <button onClick={handleExcelExport} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-green/10 text-brand-green text-xs font-medium hover:bg-brand-green/20 transition-colors">
                                            <Download size={14} /> {t('potd.exportExcel')}
                                        </button>
                                    </div>

                                    {/* 1. Final Recommendation */}
                                    <div className={`p-4 rounded-xl border ${recommendation.status === 'success' ? 'bg-brand-green/10 border-brand-green/30' : recommendation.status === 'warning' ? 'bg-orange-500/10 border-orange-500/30' : 'bg-brand-blue/10 border-brand-blue/30'}`}>
                                        <div className="flex items-center gap-2 mb-1.5">
                                            <ShieldCheck size={16} className={recommendation.status === 'success' ? 'text-brand-green' : recommendation.status === 'warning' ? 'text-orange-500' : 'text-brand-blue'} />
                                            <h3 className={`text-sm font-bold ${recommendation.status === 'success' ? 'text-brand-green' : recommendation.status === 'warning' ? 'text-orange-600 dark:text-orange-400' : 'text-brand-blue'}`}>
                                                {t('potd.finalRecommendation')}
                                            </h3>
                                        </div>
                                        <p className="text-foreground font-semibold text-sm mb-1">{recommendationText(recommendation).title}</p>
                                        <p className="text-muted-foreground text-xs leading-relaxed">{recommendationText(recommendation).description}</p>
                                    </div>

                                    {/* 2. Smart Insights */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <Activity size={14} /> {t('potd.smartInsights')}
                                        </h3>
                                        <div className="grid gap-2">
                                            {result.is5Year ? (
                                                <div className="p-3 rounded-xl bg-brand-green/10 border border-brand-green/20 flex gap-3">
                                                    <Info size={16} className="text-brand-green shrink-0 mt-0.5" />
                                                    <p className="text-[11px] font-medium text-brand-green">{t('potd.fiveYearTenureBenefit')}</p>
                                                </div>
                                            ) : (
                                                <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/20 flex gap-3">
                                                    <Info size={16} className="text-orange-500 shrink-0 mt-0.5" />
                                                    <p className="text-[11px] font-medium text-foreground">{t('potd.noTaxBenefitTenure', { years })}</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* 3. Tax Analysis */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <BarChart2 size={14} /> {t('potd.taxationNetReturns')}
                                        </h3>
                                        
                                        <TaxInputGroup 
                                            income={userIncome} setIncome={setUserIncome} 
                                            regime={taxRegime} setRegime={setTaxRegime} 
                                        />

                                        <div className="space-y-2 bg-background p-3 rounded-xl border border-border mt-3">
                                            <div className="flex justify-between items-center py-1">
                                                <span className="text-muted-foreground text-[11px]">{t('potd.grossMaturity')}</span>
                                                <span className="text-foreground font-medium text-[11px]">{fmtINR(result.maturity)}</span>
                                            </div>
                                            <div className="flex justify-between items-center py-1">
                                                <span className="text-muted-foreground text-[11px]">{t('potd.estTaxOnInterest')}</span>
                                                <span className="text-red-500 font-bold text-[11px] font-mono">-{fmtINR(result.taxOnInterest)}</span>
                                            </div>
                                            {result.taxBenefit80C > 0 && (
                                                <div className="flex justify-between items-center py-1">
                                                    <span className="text-muted-foreground text-[11px]">{t('potd.upfrontSec80CTaxSaving')}</span>
                                                    <span className="text-brand-green font-bold text-[11px] font-mono">+{fmtINR(result.taxBenefit80C)}</span>
                                                </div>
                                            )}
                                            <div className="flex justify-between items-center py-1 pt-2 border-t border-border">
                                                <span className="text-foreground font-semibold text-[11px]">{t('potd.netPostTaxMaturity')}</span>
                                                <span className="text-brand-green font-bold text-[12px]">{fmtINR(result.postTaxMaturity)}</span>
                                            </div>
                                            <div className="flex justify-between items-center py-1 bg-muted/50 px-2 rounded-lg mt-1">
                                                <span className="text-foreground font-semibold text-[11px]">{t('potd.postTaxCAGR')}</span>
                                                <span className="text-brand-blue font-bold text-[12px]">{result.postTaxCAGR.toFixed(2)}%</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* 4. Alternative: Bank FD */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <RotateCw size={14} /> {t('potd.bankFDComparison')}
                                        </h3>
                                        <div className="bg-muted border border-border rounded-xl p-3">
                                            <div className="flex items-center justify-between mb-3">
                                                <span className="text-muted-foreground text-[10px] font-medium">{t('potd.bankFDRate', { years })}</span>
                                                <div className="relative">
                                                    <input type="number" value={fdRate} step={0.1} onChange={e => setFdRate(Number(e.target.value) || 0)} className="w-16 bg-background border border-border rounded-md px-2 py-1 text-foreground text-xs font-semibold focus:outline-none focus:border-brand-blue pr-5" />
                                                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground text-[10px]">%</span>
                                                </div>
                                            </div>
                                            <div className="grid grid-cols-2 gap-3">
                                                <div>
                                                    <p className="text-muted-foreground text-[10px] mb-1">{t('potd.potdPostTax')}</p>
                                                    <p className="text-foreground font-bold text-sm">{fmtINR(result.postTaxMaturity)}</p>
                                                </div>
                                                <div>
                                                    <p className="text-muted-foreground text-[10px] mb-1">{t('potd.bankFDPostTax')}</p>
                                                    <p className={`font-bold text-sm ${result.fdPostTaxMaturity > result.postTaxMaturity ? 'text-brand-green' : 'text-foreground'}`}>{fmtINR(result.fdPostTaxMaturity)}</p>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* 5. Tenures Comparison */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <Target size={14} /> {t('potd.tenuresAtGlance')}
                                        </h3>
                                        <div className="rounded-xl overflow-hidden border border-border">
                                            <div className="grid grid-cols-4 bg-muted px-2 py-2">
                                                {[t('potd.tenureCol'), t('potd.rateCol'), t('potd.interestCol'), t('potd.maturityCol')].map(h => (
                                                    <p key={h} className="text-muted-foreground text-[9px] font-bold uppercase text-center">{h}</p>
                                                ))}
                                            </div>
                                            {result.comparison.map((row, i) => {
                                                const isSelected = row.tenure === years;
                                                return (
                                                    <div key={row.tenure} onClick={() => setYears(row.tenure as '1'|'2'|'3'|'5')} className={`grid grid-cols-4 px-2 py-2 cursor-pointer transition-colors ${isSelected ? 'bg-brand-blue/10 border-brand-blue/20' : i % 2 === 0 ? 'bg-background hover:bg-muted' : 'bg-card hover:bg-muted'}`}>
                                                        <p className={`text-[10px] font-medium text-center ${isSelected ? 'text-brand-blue' : 'text-foreground'}`}>{row.tenure}Y</p>
                                                        <p className="text-foreground text-[10px] text-center">{row.rate}%</p>
                                                        <p className="text-brand-green text-[10px] text-center">{fmtINR(row.interest)}</p>
                                                        <p className={`text-[10px] font-semibold text-center ${isSelected ? 'text-brand-blue' : 'text-foreground'}`}>{fmtINR(row.maturity)}</p>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* 6. Inflation impact */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <TrendingUp size={14} /> {t('potd.inflationImpact')}
                                        </h3>
                                        <div className="bg-muted border border-border rounded-xl p-3 flex justify-between items-center">
                                            <div>
                                                <label className="text-muted-foreground text-[10px] font-medium block mb-1">{t('potd.inflationRate')}</label>
                                                <input type="number" value={inflation} onChange={e => setInflation(Number(e.target.value) || 0)} className="w-20 bg-background border border-border rounded-md px-2 py-1 text-foreground text-xs font-semibold focus:outline-none focus:border-brand-blue" />
                                            </div>
                                            <div className="text-right">
                                                <p className="text-muted-foreground text-[10px] mb-1">{t('potd.purchasingPower')}</p>
                                                <p className="text-foreground font-bold text-sm">{fmtINR(result.realMaturity)}</p>
                                            </div>
                                        </div>
                                    </div>

                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </div>

            {/* The start date is entered once, in the card under the tenure; this is the full view. */}
            <div className={potdStatus ? undefined : 'px-4 mb-5'}>
            <TrackerFullSection active={!!potdStatus} kind="investment">
            {potdStatus && (
                <div className="px-4 mb-5">
                    <LiveStatusCard
                        calculatorType="POTD"
                        profileData={{ principal: investment, annualRate: rate, tenureMonths: Number(years) * 12, startDate: potdStartDate, compoundingFreq: 4 }}
                        title={t('potd.livePotdStatus')}
                        subtitle={t('potd.liveStatusSubtitle', { years, rate })}
                        startDate={potdStartDate}
                        metrics={[
                            { label: t('potd.principal'), value: fmtINR(investment) },
                            { label: t('potd.interestEarned'), value: fmtINR(potdStatus.interestEarnedToday), color: 'amber' },
                            { label: t('potd.valueToday'), value: fmtINR(potdStatus.valueToday), color: 'green' },
                        ]}
                        progressPercent={potdStatus.percentComplete}
                        progressLabel={t('potd.progressLabel', { percent: potdStatus.percentComplete.toFixed(1), daysInvested: potdStatus.daysInvested, totalDays: potdStatus.daysInvested + potdStatus.daysRemaining })}
                        insightText={potdStatus.daysRemaining > 0 ? t('potd.insightPrematureWithdrawal', { maturityDate: potdStatus.maturityDate }) : t('potd.insightMatured', { totalValue: fmtINR(potdStatus.maturityValue) })}
                    />
                </div>
            )}
            </TrackerFullSection>
            </div>

            <DisclaimerComponent module="potd" />
        </div>
    );
}
