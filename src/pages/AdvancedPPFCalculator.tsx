import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Info, Share2, Save, Check, Download, FileText, Landmark, ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { nativeShare } from '../utils/nativeShare';
import NumberInput from '../components/NumberInput';
import TrackerStartCard, { TrackerFullSection } from '../components/TrackerStartCard';
import LiveStatusCard from '../components/LiveStatusCard';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { calculatePpfStatus, ppfFyProjection, type PpfStatusInput } from '../utils/investmentStatusEngine';
import { todayStr, parseLocalDate } from '../utils/dateUtils';

import { formatINR } from '../utils/calculations';
import { amountInWords, formatDateUI } from '../utils/uiLocale';
import { useLiveDefault, useLiveRates } from '../hooks/useLiveRates';
import RatesAsOf from '../components/RatesAsOf';
import { smallSavingsQuarterLabel } from '../utils/saveUiLabels';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { exportToPDF, exportToExcel, ExportConfig } from '../utils/exportReport';
import { lightColors } from '../theme/colors';
import ShareableCard from '../components/ShareableCard';
import CalculatorInfoModal from '../components/CalculatorInfoModal';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

type Frequency = 'monthly' | 'quarterly' | 'half-yearly' | 'yearly';
const FREQ_OPTIONS: { key: Frequency; labelKey: string; factor: number }[] = [
    { key: 'monthly', labelKey: 'ppf.monthly', factor: 12 },
    { key: 'quarterly', labelKey: 'ppf.quarterly', factor: 4 },
    { key: 'half-yearly', labelKey: 'ppf.halfYearly', factor: 2 },
    { key: 'yearly', labelKey: 'ppf.yearly', factor: 1 },
];

// PPF Scheme 2019 (G.S.R. 915(E)) para 4(1): ₹500 to ₹1,50,000 in a financial year, in multiples of ₹50;
// para 5(1): after the first ₹500, any sum in multiples of ₹50. So the least per instalment is the ₹500
// spread over the year's instalments, rounded up to ₹50 (₹50 a month, ₹150 a quarter, ₹250 a half-year).
const PPF_MIN_INVEST = 500;
const PPF_MAX_INVEST = 150000;
const minPerPeriod = (factor: number) => Math.ceil(PPF_MIN_INVEST / factor / 50) * 50;
const PPF_LOCK_IN_YEARS = 15;
const PPF_EXTENSION_YEARS = 5;
const PPF_LOAN_START_YEAR = 3;
const PPF_LOAN_END_YEAR = 6;
const PPF_WITHDRAWAL_YEAR = 7;

interface PPFRow { year: number; contribution: number; opening: number; interest: number; closing: number; fy?: number; }

function computePPF(perPeriodContribution: number, depositsPerYear: number, rate: number, years: number): PPFRow[] {
    // PPF: monthly interest on minimum balance between 5th and month-end,
    // compounded annually (credited March 31). Deposits land at the start of
    // their due month — monthly: every month; quarterly: months 1,4,7,10;
    // half-yearly: 1,7; yearly: month 1 (April).
    const monthlyRate = rate / 100 / 12;
    const gapMonths = 12 / depositsPerYear;
    const rows: PPFRow[] = [];
    let balance = 0;
    for (let y = 1; y <= years; y++) {
        const opening = balance;
        let yearContribution = 0;
        let yearInterest = 0;
        for (let m = 0; m < 12; m++) {
            if (m % gapMonths === 0) {
                balance += perPeriodContribution;
                yearContribution += perPeriodContribution;
            }
            yearInterest += balance * monthlyRate;
        }
        balance += yearInterest;
        rows.push({ year: y, contribution: yearContribution, opening, interest: Math.round(yearInterest), closing: Math.round(balance) });
    }
    return rows;
}

export default function AdvancedPPFCalculator() {
    const liveRates = useLiveRates();
    const { t } = useTranslation();
    useTrackCalculator();
    const navigate = useNavigate();

    const [frequency, setFrequency] = useState<Frequency>('yearly');
    const [amountPerPeriod, setAmountPerPeriod] = useState(150000);
    const [rate, setRate] = useLiveDefault(liveRates.smallSavings.rates.ppf);
    const [years, setYears] = useState(PPF_LOCK_IN_YEARS);
    const [showTable, setShowTable] = useState(false);
    const [showInfo, setShowInfo] = useState(false);
    const [isSaved, setIsSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [ppfOpenDate, setPpfOpenDate] = useState('');

    const { addHistory, addSaved, removeSaved, savedCalculations } = useCalculatorStore();

    // Reset save state when inputs change
    useEffect(() => {
        setIsSaved(false);
    }, [frequency, amountPerPeriod, rate, years]);

    const freqFactor = FREQ_OPTIONS.find(f => f.key === frequency)?.factor || 1;
    const minPer = minPerPeriod(freqFactor);
    const periodWord = frequency === 'yearly' ? t('ppf.year') : frequency === 'half-yearly' ? t('ppf.halfYear') : frequency === 'quarterly' ? t('ppf.quarter') : t('ppf.month');

    // Every input, with the deposit frequency as the mode: what history and Save store, and what reopening
    // a saved item (?saved=<id>) puts back. Saves before 29 Nov 2026 stored { annualContribution, rate, years, frequency }.
    const savedInputs = useMemo<Record<string, unknown>>(() => ({ mode: frequency, deposit: amountPerPeriod, rate, years, ...(ppfOpenDate ? { openingDate: ppfOpenDate } : {}) }), [frequency, amountPerPeriod, rate, years, ppfOpenDate]);
    const savedLabels = { deposit: 'ppf.amountPerPeriod', rate: 'ppf.interestRate', years: 'ppf.investmentPeriod', primary: 'ppf.maturityValue', totalInvested: 'ppf.totalInvested', totalInterest: 'ppf.interestEarned' };

    useSavedPrefill('ppf', (v) => {
        const f = FREQ_OPTIONS.find((o) => o.key === (v.mode ?? v.frequency)) ?? FREQ_OPTIONS[3];
        setFrequency(f.key);
        const per = typeof v.deposit === 'number' ? v.deposit
            : typeof v.annualContribution === 'number' ? v.annualContribution / f.factor
            : amountPerPeriod;
        setAmountPerPeriod(Math.min(Math.floor(PPF_MAX_INVEST / f.factor), Math.max(minPerPeriod(f.factor), Math.round(per))));
        setRate(savedNumber(v.rate, rate));
        setYears(savedNumber(v.years, years));
        // saves with an opening date reopen on the financial-year figures; older saves have none
        if (typeof v.openingDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.openingDate)) setPpfOpenDate(v.openingDate);
        setIsSaved(false);
    });
    const annualContribution = useMemo(() => {
        return Math.min(amountPerPeriod * freqFactor, PPF_MAX_INVEST);
    }, [amountPerPeriod, freqFactor]);

    const maxPerPeriod = Math.floor(PPF_MAX_INVEST / freqFactor);

    // Per-period deposit derived from the capped annual total (₹1.5L cap stays annual).
    // Owner, 30 Nov 2026 (G4-N1-calc): with an opening date the calculator counts financial years as the
    // tracker does (PPF Scheme 2019 paras 3(1)(f), 11(1): year 1 is the financial year of opening and the
    // account matures on 1 April after 15 more, so an Investment Period of 15 years is 16 financial years,
    // each 5-year extension 5 more), from the same projection as calculatePpfStatus. Without a date it stays
    // at one deposit year per year of the period, as before, with a line that says so.
    const fyCount = years + 1;
    const fyProjection = useMemo(() => (ppfOpenDate
        ? ppfFyProjection({ openingDate: ppfOpenDate, perDeposit: annualContribution / freqFactor, depositsPerYear: freqFactor, rate, fyCount })
        : null), [ppfOpenDate, annualContribution, freqFactor, rate, fyCount]);
    const schedule = useMemo<PPFRow[]>(() => (fyProjection
        ? fyProjection.rows.map((r) => ({ year: r.year, fy: r.fy, contribution: r.contribution, opening: r.opening, interest: Math.round(r.interest), closing: Math.round(r.closing) }))
        : computePPF(annualContribution / freqFactor, freqFactor, rate, years)), [fyProjection, annualContribution, freqFactor, rate, years]);
    const fyLabel = (r: PPFRow) => (r.fy !== undefined ? `FY ${r.fy}-${String((r.fy + 1) % 100).padStart(2, '0')}` : String(r.year));
    const periodYears = fyProjection ? fyCount : years;
    const maturityYearRow = fyProjection ? PPF_LOCK_IN_YEARS + 1 : PPF_LOCK_IN_YEARS;

    const totalInvested = fyProjection ? fyProjection.totalDeposited : annualContribution * years;
    const maturityValue = schedule.length > 0 ? schedule[schedule.length - 1].closing : 0;
    const totalInterest = maturityValue - totalInvested;

    const ppfStatus = useMemo(() => {
        if (!ppfOpenDate) return null;
        return calculatePpfStatus({ yearlyDeposit: annualContribution, rate, openingDate: ppfOpenDate, depositsPerYear: freqFactor });
    }, [annualContribution, rate, ppfOpenDate, freqFactor]);

    // History tracking
    useEffect(() => {
        const timer = setTimeout(() => {
            addHistory({
                id: `PPF-${Date.now()}`,
                calculatorId: 'ppf',
                calculatorType: 'PPF Calculator',
                labels: savedLabels,
                inputValues: savedInputs,
                resultValues: { primary: maturityValue, totalInvested, totalInterest },
                timestamp: Date.now()
            });
        }, 1000);
        return () => clearTimeout(timer);
        // savedLabels is a constant list of keys
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedInputs, maturityValue, addHistory]);

    const handleSave = () => {
        const calcId = `PPF-Save-${Date.now()}`;
        addSaved({
            id: calcId,
            calculatorId: 'ppf',
            calculatorType: 'PPF Calculator',
            labels: savedLabels,
            inputValues: savedInputs,
            resultValues: { primary: maturityValue, totalInvested, totalInterest },
            timestamp: Date.now()
        });
        setIsSaved(true);
        setLastSavedId(calcId);
    };

    const isAlreadySaved = useMemo(() => savedCalculations.some((s) =>
        s.calculatorId === 'ppf' && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);

    const handleRemove = () => {
        if (lastSavedId) {
            removeSaved(lastSavedId);
            setLastSavedId(null);
            setIsSaved(false);
        }
    };

    // PDF: English labels — jsPDF Helvetica doesn't support Indian scripts
    const handlePDF = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const freqLabel = frequency === 'monthly' ? 'Monthly' : frequency === 'quarterly' ? 'Quarterly' : frequency === 'half-yearly' ? 'Half-Yearly' : 'Yearly';
        await exportToPDF({
            title: 'PPF Investment Report',
            inputs: [
                { label: 'Contribution Frequency', value: freqLabel },
                { label: 'Amount per Period', value: `INR ${Math.round(amountPerPeriod).toLocaleString('en-IN')}` },
                { label: 'Interest Rate (%)', value: `${rate}% p.a.` },
                { label: 'Investment Period', value: fyProjection ? `${fyCount} financial years (opened ${parseLocalDate(ppfOpenDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })})` : `${years} Years` },
            ],
            results: [
                { label: 'Total Amount Invested', value: `INR ${Math.round(totalInvested).toLocaleString('en-IN')}` },
                { label: 'Total Interest Earned', value: `INR ${Math.round(totalInterest).toLocaleString('en-IN')}` },
                { label: 'Maturity Value', value: `INR ${Math.round(maturityValue).toLocaleString('en-IN')}` },
                { label: 'Wealth Multiplier', value: `${(maturityValue / totalInvested).toFixed(2)}x` },
            ],
            chart: {
                type: 'pie',
                segments: [
                    { label: 'Total Invested', value: totalInvested, color: lightColors.chartPrincipal },
                    { label: 'Interest Earned', value: totalInterest, color: lightColors.chartInterest },
                ],
            },
            projectionTitle: 'Yearly Growth',
            projectionColumns: ['Year', 'Opening Balance', 'Annual Deposit', 'Interest Earned', 'Closing Balance'],
            projectionRows: schedule.map((r) => [
                r.fy !== undefined ? fyLabel(r) : `Year ${r.year}`,
                `INR ${Math.round(r.opening || 0).toLocaleString('en-IN')}`,
                `INR ${Math.round(r.contribution).toLocaleString('en-IN')}`,
                `INR ${Math.round(r.interest).toLocaleString('en-IN')}`,
                `INR ${Math.round(r.closing).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(ppfStatus ? [{
                    title: `Live Status (as of ${new Date().toLocaleDateString('en-IN')})`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['Financial Years Completed', String(ppfStatus.yearsCompleted)],
                        [`Current Year (of ${ppfStatus.totalYears}, year 1 = year of opening)`, String(ppfStatus.currentYear)],
                        ['Balance Today', formatINR(ppfStatus.balanceToday)],
                        ['Total Deposited', formatINR(ppfStatus.totalDeposited)],
                        ['Interest Earned', formatINR(ppfStatus.interestEarned)],
                        ['Maturity Date', parseLocalDate(ppfStatus.maturityDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })],
                        ['Loan Eligible', ppfStatus.loanEligible ? 'Yes' : 'No'],
                        ['Withdrawal Eligible', ppfStatus.withdrawalEligible ? 'Yes' : 'No'],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_PPF_Report_${tag}`,
        });
    };

    // PDF: English labels — jsPDF Helvetica doesn't support Indian scripts
    const handleExcel = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        await exportToExcel({
            title: 'PPF Investment Report',
            inputs: [
                { label: 'Contribution Frequency', value: frequency === 'monthly' ? 'Monthly' : frequency === 'quarterly' ? 'Quarterly' : frequency === 'half-yearly' ? 'Half-Yearly' : 'Yearly' },
                { label: 'Amount per Period', value: `INR ${Math.round(amountPerPeriod).toLocaleString('en-IN')}` },
                { label: 'Interest Rate (%)', value: `${rate}%` },
                { label: 'Investment Period', value: fyProjection ? `${fyCount} financial years (opened ${parseLocalDate(ppfOpenDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })})` : `${years} Years` },
            ],
            results: [
                { label: 'Total Invested', value: `INR ${Math.round(totalInvested).toLocaleString('en-IN')}` },
                { label: 'Interest Earned', value: `INR ${Math.round(totalInterest).toLocaleString('en-IN')}` },
                { label: 'Maturity Value', value: `INR ${Math.round(maturityValue).toLocaleString('en-IN')}` },
            ],
            projectionTitle: 'Yearly Growth',
            projectionColumns: ['Year', 'Opening Balance', 'Annual Deposit', 'Interest Earned', 'Closing Balance'],
            projectionRows: schedule.map((r) => [fyLabel(r), Math.round(r.opening || 0), Math.round(r.contribution), Math.round(r.interest), Math.round(r.closing)]),
            additionalTables: [
                ...(ppfStatus ? [{
                    title: `Live Status (as of ${new Date().toLocaleDateString('en-IN')})`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['Financial Years Completed', String(ppfStatus.yearsCompleted)],
                        [`Current Year (of ${ppfStatus.totalYears}, year 1 = year of opening)`, String(ppfStatus.currentYear)],
                        ['Balance Today', formatINR(ppfStatus.balanceToday)],
                        ['Total Deposited', formatINR(ppfStatus.totalDeposited)],
                        ['Interest Earned', formatINR(ppfStatus.interestEarned)],
                        ['Maturity Date', parseLocalDate(ppfStatus.maturityDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })],
                        ['Loan Eligible', ppfStatus.loanEligible ? 'Yes' : 'No'],
                        ['Withdrawal Eligible', ppfStatus.withdrawalEligible ? 'Yes' : 'No'],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_PPF_Report_${tag}`,
        });
    };

    return (
        <div className="min-h-dvh bg-white dark:bg-background animate-fade-in">
            <div className="sticky top-0 z-10 bg-white dark:bg-background  px-4 pt-14 pb-3">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border">
                            <ArrowLeft size={18} className="text-slate-600 dark:text-muted-foreground" />
                        </button>
                        <div>
                            <h1 className="text-lg font-bold text-slate-900 dark:text-foreground">{t('ppf.title')}</h1>
                            <p className="text-muted-foreground text-xs">{t('ppf.subtitle')}</p>
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <button onClick={() => setShowInfo(true)} aria-label={t('calcInfo.aboutTitle')} className="p-2 rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border">
                            <Info size={16} className="text-slate-600 dark:text-muted-foreground" />
                        </button>
                        <button aria-label={t('common.share')} className="p-2 rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border"
                            onClick={() => nativeShare(t('ppf.title'), t('ppf.shareText'), window.location.href)}>
                            <Share2 size={16} className="text-slate-600 dark:text-muted-foreground" />
                        </button>
                    </div>
                </div>
            </div>

            
            

            <div className="px-4 pb-28">
                {/* Frequency Toggle */}
                <div className="flex gap-2 overflow-x-auto hide-scrollbar py-3">
                    {FREQ_OPTIONS.map(f => (
                        <button key={f.key} onClick={() => {
                            setFrequency(f.key);
                            setAmountPerPeriod(Math.max(minPerPeriod(f.factor), Math.min(amountPerPeriod, Math.floor(PPF_MAX_INVEST / f.factor))));
                        }}
                            className={`px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${frequency === f.key
                                ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-500/20'
                                : 'bg-slate-100 dark:bg-card border border-slate-200 dark:border-border text-slate-600 dark:text-muted-foreground'
                            }`}>
                            {t(f.labelKey)}
                        </button>
                    ))}
                </div>

                {/* Inputs */}
                <div className="space-y-3 mb-5">
                    <NumberInput label={t('ppf.investmentPer', { period: periodWord })}
                        value={amountPerPeriod} onChange={setAmountPerPeriod}
                        min={minPer} max={maxPerPeriod} prefix="₹"
                        helperText={t('ppf.amountRangeHelper', { min: formatINR(minPer), max: formatINR(maxPerPeriod) })} />
                    <NumberInput label={t('ppf.interestRate')} value={rate} onChange={setRate}
                        min={1} max={15} suffix="%" step={0.1} helperText={t('ppf.currentGovtRate', { rate: liveRates.smallSavings.rates.ppf, quarter: smallSavingsQuarterLabel() })} />
                        <RatesAsOf className="text-muted-foreground text-[10px] mt-1 mb-2" />
                    <NumberInput label={t('ppf.investmentPeriod')} value={years} onChange={setYears}
                        min={PPF_LOCK_IN_YEARS} max={50} suffix={` ${t('ppf.years')}`}
                        helperText={t('ppf.minYearsHelper', { min: PPF_LOCK_IN_YEARS, ext: PPF_EXTENSION_YEARS })} />
                    {/* ── Already investing? (entry to the live tracker) ── */}
                    <TrackerStartCard
                        kind="investment"
                        calculatorId="ppf"
                        date={ppfOpenDate}
                        onDateChange={setPpfOpenDate}
                        maxDate={todayStr()}
                        dateLabel={t('ppf.accountOpeningDate')}
                        figures={ppfStatus ? [
                            { label: t('ppf.deposited'), value: formatINR(ppfStatus.totalDeposited) },
                            { label: t('tracker.valueToday', "Today's value"), value: formatINR(ppfStatus.balanceToday), tone: 'good' },
                            { label: t('ppf.interestLabel'), value: formatINR(ppfStatus.interestEarned), tone: 'good' },
                            { label: t('liveStatus.maturityDate'), value: formatDateUI(parseLocalDate(ppfStatus.maturityDate), { day: 'numeric', month: 'short', year: 'numeric' }) },
                        ] : undefined}
                        detailsId="tracker-full"
                    />
                </div>

                {/* Annual Contribution Banner */}
                <div className="mb-4 p-3 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30">
                    <p className="text-xs text-blue-700 dark:text-blue-300">
                        <span className="font-bold">{t('ppf.annualContribution')}:</span> {formatINR(annualContribution)}/{t('ppf.year')}
                        {frequency !== 'yearly' && ` (${formatINR(amountPerPeriod)} × ${freqFactor} = ${formatINR(amountPerPeriod * freqFactor)})`}
                        {amountPerPeriod * freqFactor > PPF_MAX_INVEST && (
                            <span className="text-amber-600 dark:text-amber-400"> — {t('ppf.cappedAtMax')}</span>
                        )}
                    </p>
                </div>

                {/* Result Card */}
                <motion.div layout className="p-5 rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border shadow-lg dark:shadow-none mb-4">
                    <div className="text-center mb-4">
                        <p className="text-muted-foreground text-sm mb-1">{t('ppf.maturityValue')}</p>
                        <motion.p key={maturityValue} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                            className="text-3xl font-bold bg-gradient-to-r from-emerald-700 to-teal-700 dark:from-emerald-400 dark:to-teal-300 bg-clip-text text-transparent">
                            {formatINR(maturityValue)}
                        </motion.p>
                        {maturityValue >= 100000 && <p className="text-muted-foreground text-[10px] mt-1">({amountInWords(maturityValue)})</p>}
                        <p className="text-muted-foreground text-[11px] mt-2 leading-snug">
                            {fyProjection
                                ? t('ppf.fyWithDateLine', { years: fyCount, date: formatDateUI(fyProjection.maturityDate, { day: 'numeric', month: 'short', year: 'numeric' }) })
                                : t('ppf.fyNoDateLine')}
                        </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div className="text-center p-3 rounded-xl bg-muted/30">
                            <p className="text-muted-foreground text-[10px] uppercase font-bold mb-1">{t('ppf.totalInvested')}</p>
                            <p className="text-slate-900 dark:text-foreground font-bold text-sm">{formatINR(totalInvested)}</p>
                        </div>
                        <div className="text-center p-3 rounded-xl bg-muted/30">
                            <p className="text-muted-foreground text-[10px] uppercase font-bold mb-1">{t('ppf.interestEarned')}</p>
                            <p className="text-emerald-600 dark:text-emerald-400 font-bold text-sm">{formatINR(totalInterest)}</p>
                        </div>
                    </div>
                </motion.div>

                {/* PPF Rules & Benefits */}
                <div className="space-y-2 mb-4">
                    <div className="flex items-center gap-1.5 px-1 mb-1">
                        <Landmark size={13} className="text-emerald-500" />
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{t('ppf.rulesAndBenefits')}</span>
                    </div>
                    {[
                        { icon: '🔒', text: t('ppf.ruleLockIn', { years: PPF_LOCK_IN_YEARS, ext: PPF_EXTENSION_YEARS }), type: 'info' },
                        { icon: '💰', text: t('ppf.ruleWithdrawal', { year: PPF_WITHDRAWAL_YEAR }), type: 'tip' },
                        { icon: '🏦', text: t('ppf.ruleLoan', { start: PPF_LOAN_START_YEAR, end: PPF_LOAN_END_YEAR }), type: 'tip' },
                        { icon: '📋', text: t('ppf.ruleTaxBenefit'), type: 'positive' },
                        { icon: '⚡', text: t('ppf.ruleSovereign'), type: 'positive' },
                    ].map((item, i) => (
                        <div key={i} className={`flex items-start gap-3 p-3 rounded-xl border ${
                            item.type === 'positive' ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30' :
                            item.type === 'tip' ? 'bg-blue-50 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/30' :
                            'bg-slate-50 dark:bg-slate-500/10 border-slate-200 dark:border-slate-500/30'
                        }`}>
                            <span className="text-sm flex-shrink-0">{item.icon}</span>
                            <p className={`text-xs font-medium leading-relaxed ${
                                item.type === 'positive' ? 'text-emerald-700 dark:text-emerald-400' :
                                item.type === 'tip' ? 'text-blue-700 dark:text-blue-400' :
                                'text-slate-600 dark:text-muted-foreground'
                            }`}>{item.text}</p>
                        </div>
                    ))}
                </div>

                {/* Year-by-Year Table */}
                <button onClick={() => setShowTable(!showTable)}
                    className="w-full py-3.5 rounded-2xl border border-slate-200 dark:border-border text-muted-foreground font-bold text-sm bg-white dark:bg-card flex items-center justify-center gap-2 mb-3 shadow-sm dark:shadow-none">
                    {showTable ? t('ppf.hide') : t('ppf.view')} {t('ppf.yearByYearBreakdown')}
                    {showTable ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>

                <AnimatePresence>
                    {showTable && (
                        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }} className="overflow-hidden mb-4">
                            <div className="bg-white dark:bg-card border border-slate-200 dark:border-border rounded-2xl p-3 overflow-x-auto shadow-sm dark:shadow-none">
                                <table className="w-full text-[10px] min-w-[450px]">
                                    <thead>
                                        <tr className="text-muted-foreground border-b border-slate-200 dark:border-border">
                                            <th className="py-2 text-left font-semibold">{t('ppf.year')}</th>
                                            <th className="py-2 text-right font-semibold">{t('ppf.deposit')}</th>
                                            <th className="py-2 text-right font-semibold">{t('ppf.opening')}</th>
                                            <th className="py-2 text-right font-semibold">{t('ppf.interest')}</th>
                                            <th className="py-2 text-right font-semibold">{t('ppf.closing')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {schedule.map(row => (
                                            <tr key={row.year} className={`border-b border-slate-100 dark:border-border/30 ${
                                                row.year === maturityYearRow ? 'bg-emerald-50 dark:bg-emerald-500/5' : ''
                                            }`}>
                                                <td className="py-1.5 text-muted-foreground font-medium">
                                                    {fyLabel(row)}
                                                    {row.year === maturityYearRow && <span className="text-[8px] text-emerald-500 ml-1">{t('ppf.maturity')}</span>}
                                                </td>
                                                <td className="py-1.5 text-right text-slate-600 dark:text-muted-foreground">{formatINR(row.contribution)}</td>
                                                <td className="py-1.5 text-right text-muted-foreground dark:text-muted-foreground">{formatINR(row.opening)}</td>
                                                <td className="py-1.5 text-right text-emerald-600 dark:text-emerald-400">{formatINR(row.interest)}</td>
                                                <td className="py-1.5 text-right text-slate-800 dark:text-foreground font-medium">{formatINR(row.closing)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Action Buttons */}
                <div className="space-y-3 mb-5">
                    <div className="flex gap-3">
                        <motion.button whileTap={{ scale: 0.97 }} onClick={handlePDF}
                            className="flex-1 py-4 rounded-2xl bg-violet-50 dark:bg-violet-500/10 border border-violet-200 dark:border-violet-500/30 text-violet-600 dark:text-violet-400 font-bold text-sm flex items-center justify-center gap-2">
                            <FileText size={16} /> {t('ppf.pdf')}
                        </motion.button>
                        <motion.button whileTap={{ scale: 0.97 }} onClick={handleExcel}
                            className="flex-1 py-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-bold text-sm flex items-center justify-center gap-2">
                            <Download size={16} /> {t('ppf.excel')}
                        </motion.button>
                    </div>
                    {isSaved || isAlreadySaved ? (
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
                        <motion.button whileTap={{ scale: 0.97 }} onClick={handleSave}
                            className="w-full py-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-all bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-500/20">
                            <Save size={18} /> {t('ppf.saveCalculation')}
                        </motion.button>
                    )}
                </div>

                <ShareableCard
                    title={t('ppf.myPPFMaturity')}
                    highlight={formatINR(maturityValue)}
                    subtitle={t('ppf.shareSubtitle', { rate, years: periodYears })}
                    details={[
                        { label: t('ppf.totalInvested'), value: formatINR(totalInvested) },
                        { label: t('ppf.interestEarned'), value: formatINR(totalInterest) },
                        { label: t('ppf.taxBenefitLabel'), value: t('ppf.taxBenefitValue') },
                    ]}
                    gradient="from-emerald-600 via-teal-500 to-cyan-600"
                />

                {/* The opening date is entered once, in the card under the investment period; this is the full view. */}
                <div className={ppfStatus ? undefined : 'mb-5'}>
                <TrackerFullSection active={!!ppfStatus} kind="investment">
                {ppfStatus && (
                    <div className="mb-5">
                        <LiveStatusCard
                            calculatorType="PPF"
                            profileData={{ yearlyDeposit: annualContribution, rate, openingDate: ppfOpenDate }}
                            title={t('ppf.ppfLiveStatus')}
                            subtitle={t('ppf.yearXOfTotal', { year: ppfStatus.currentYear, total: ppfStatus.totalYears })}
                            startDate={ppfOpenDate}
                            metrics={[
                                { label: t('ppf.deposited'), value: formatINR(ppfStatus.totalDeposited) },
                                { label: t('ppf.interestLabel'), value: formatINR(ppfStatus.interestEarned), color: 'amber' },
                                { label: t('ppf.balanceLabel'), value: formatINR(ppfStatus.balanceToday), color: 'green' },
                            ]}
                            progressPercent={(ppfStatus.yearsCompleted / ppfStatus.totalYears) * 100}
                            progressLabel={`${t('ppf.maturesOnFy', { date: formatDateUI(parseLocalDate(ppfStatus.maturityDate), { day: 'numeric', month: 'short', year: 'numeric' }) })}${ppfStatus.daysToMaturity > 0 ? ` ${t('ppf.daysToMaturity', { days: ppfStatus.daysToMaturity })}` : ''}`}
                            warningText={ppfStatus.currentYear < PPF_LOAN_START_YEAR ? t('ppf.noWithdrawalOrLoanYet') : undefined}
                            insightText={
                                ppfStatus.matured
                                    ? t('ppf.ppfMaturedInsight', { maturityValue: formatINR(ppfStatus.maturityValue) })
                                    : ppfStatus.withdrawalEligible
                                        ? t('ppf.partialWithdrawalInsight', { amount: formatINR(ppfStatus.withdrawalAmount), year: ppfStatus.withdrawalFromYear })
                                        : ppfStatus.loanEligible
                                            ? t('ppf.loanFacilityInsight', { amount: formatINR(ppfStatus.loanAmount), year: ppfStatus.loanFromYear })
                                            : undefined
                            }
                        />
                    </div>
                )}
                </TrackerFullSection>
                </div>

                <DisclaimerComponent module="ppf" />
                <CalculatorInfoModal isOpen={showInfo} onClose={() => setShowInfo(false)} calculatorTitle="PPF Calculator" />
            </div>
        </div>
    );
}
