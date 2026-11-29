import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { ArrowLeft, Info, Save, Check, Download, Share2, ChevronDown, ChevronUp, TrendingUp, Trash2 } from 'lucide-react';
import { nativeShare } from '../utils/nativeShare';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Chart as ChartJS, ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement, PointElement, LineElement, Title,
} from 'chart.js';
import { Pie, Bar } from 'react-chartjs-2';
import NumberInput from '../components/NumberInput';
import TrackerStartCard, { TrackerFullSection } from '../components/TrackerStartCard';
import LiveStatusCard from '../components/LiveStatusCard';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { todayStr, parseLocalDate } from '../utils/dateUtils';
import { formatDateUI } from '../utils/uiLocale';

import SmartInsight from '../components/SmartInsight';
import ShareableCard from '../components/ShareableCard';
import WhatIfSimulator from '../components/WhatIfSimulator';
import { calculateFD, formatINR } from '../utils/calculations';
import { calculateFdStatus, type FdStatusInput } from '../utils/investmentStatusEngine';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { exportToPDF, exportToExcel, ExportConfig } from '../utils/exportReport';
import { useAppColors } from '../theme/useAppColors';
import { lightColors } from '../theme/colors';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement, PointElement, LineElement, Title);

export default function FDCalculator() {
    const { t } = useTranslation();
    useTrackCalculator();
    const navigate = useNavigate();
    const { addSaved, removeSaved, savedCalculations, addHistory } = useCalculatorStore();
    const [principal, setPrincipal] = useState(100000);
    const [rate, setRate] = useState(6.5);
    // Tenure in years or in months (an FD is often for 6, 15 or 18 months): 1 month to 20 years.
    const [tenureUnit, setTenureUnit] = useState<'years' | 'months'>('years');
    const [tenureValue, setTenureValue] = useState(5);
    const tenureMonths = tenureUnit === 'years' ? tenureValue * 12 : tenureValue;
    const years = tenureMonths / 12;
    const periodText = tenureUnit === 'years'
        ? `${tenureValue} ${t('common.years', 'years')}`
        : `${tenureValue} ${t('common.months', 'months')}`;
    const changeTenureUnit = (u: 'years' | 'months') => {
        if (u === tenureUnit) return;
        setTenureValue(u === 'months' ? Math.min(240, Math.round(tenureMonths)) : Math.min(20, Math.max(1, Math.round(tenureMonths / 12))));
        setTenureUnit(u);
    };
    const [compounding, setCompounding] = useState<number>(4);
    const [inflation, setInflation] = useState(5); // RBI FY 2025-26 CPI ~4.8%
    const [isSeniorCitizen, setIsSeniorCitizen] = useState(false);
    const [saved, setSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [showCompare, setShowCompare] = useState(false);
    const [showGrowth, setShowGrowth] = useState(false);
    const [fdStartDate, setFdStartDate] = useState('');
    const chartRef = useRef<any>(null);
    const c = useAppColors();

    // Senior citizens get +0.50% extra on FD (most banks)
    // The rate is the user's own; the senior citizen switch only changes the TDS limit and the form (15H).
    const effectiveRate = rate;

    const fdStatus = useMemo(() => {
        if (!fdStartDate) return null;
        return calculateFdStatus({
            principal,
            annualRate: effectiveRate,
            tenureMonths,
            startDate: fdStartDate,
            compoundingFreq: compounding,
        });
    }, [fdStartDate, principal, effectiveRate, tenureMonths, compounding]);

    const result = useMemo(() => calculateFD(principal, effectiveRate, years, compounding), [principal, effectiveRate, years, compounding]);

    // TDS (Income-tax Act 2025, s.393(1) Table Sl. No. 5(ii), from 1 Apr 2026; was s.194A): a bank deducts
    // TDS on the ENTIRE interest once the interest it credits in the tax year is above ₹50,000 (₹1,00,000
    // for a senior citizen), at the rate in force (10%). A deposit shorter than a year counts all its
    // interest in one year. The limit counts all deposits with the same bank; here only this one is known.
    const tdsInfo = useMemo(() => {
        const annualInterest = result.interest / Math.max(1, years);
        const threshold = isSeniorCitizen ? 100000 : 50000;
        const isTdsApplicable = annualInterest > threshold;
        const annualTds = isTdsApplicable ? Math.round(annualInterest * 0.1) : 0;
        const totalTds = Math.round(annualTds * Math.max(1, years));
        const netInterest = result.interest - totalTds;
        return { annualInterest: Math.round(annualInterest), threshold, isTdsApplicable, annualTds, totalTds, netInterest };
    }, [result, years, isSeniorCitizen]);

    // Removed automatic notification trigger

    // Compounding comparison
    const compoundingComparison = useMemo(() => {
        const freqs = [
            { label: t('fd.yearly'), freq: 1 },
            { label: t('fd.quarterly'), freq: 4 },
            { label: t('fd.monthly'), freq: 12 },
            { label: t('fd.daily'), freq: 365 },
        ];
        return freqs.map(f => {
            const mat = principal * Math.pow(1 + effectiveRate / (100 * f.freq), years * f.freq);
            return { ...f, maturity: Math.round(mat), interest: Math.round(mat - principal) };
        });
    }, [principal, rate, years, isSeniorCitizen]);

    // Year-wise growth
    // One row per year; a tenure that is not whole years ends with a row at maturity (e.g. "18 months").
    const yearWise = useMemo(() => {
        const data: { year: number; months: number; value: number; interest: number }[] = [];
        for (let y = 1; y <= Math.ceil(tenureMonths / 12); y++) {
            const m = Math.min(12 * y, tenureMonths);
            const mat = principal * Math.pow(1 + effectiveRate / (100 * compounding), (m / 12) * compounding);
            data.push({ year: y, months: m, value: Math.round(mat), interest: Math.round(mat - principal) });
        }
        return data;
    }, [principal, effectiveRate, tenureMonths, compounding]);
    const rowLabel = (r: { year: number; months: number }) => (r.months % 12 === 0 ? `Year ${r.year}` : `${r.months} months`);

    // Inflation-adjusted return. Both "total" figures are for the whole tenure; the yearly real return is
    // (1 + the yield a year after compounding) / (1 + inflation) − 1.
    const inflationAdj = useMemo(() => {
        const realValue = result.amount / Math.pow(1 + inflation / 100, years);
        const nominalReturn = ((result.amount / principal) - 1) * 100;
        const realReturn = ((realValue / principal) - 1) * 100; // deflated maturity vs principal, whole tenure
        const yieldPa = Math.pow(1 + effectiveRate / (100 * compounding), compounding) - 1;
        const realPa = ((1 + yieldPa) / (1 + inflation / 100) - 1) * 100;
        return { inflation, nominalReturn: nominalReturn.toFixed(1), realReturn: realReturn.toFixed(1), realValue: Math.round(realValue), realPa: realPa.toFixed(1) };
    }, [result, principal, years, inflation, effectiveRate, compounding]);

    const chartData = {
        labels: [t('fd.invested'), t('fd.interestEarned')],
        datasets: [{ data: [principal, result.interest], backgroundColor: [c.chartPrincipal, c.chartInterest], borderColor: [c.card, c.card], borderWidth: 2 }]
    };
    const chartTooltip = { backgroundColor: c.card, titleColor: c.text, bodyColor: c.text, borderColor: c.border, borderWidth: 1 };

    const growthBarData = useMemo(() => ({
        labels: yearWise.map(y => `${t('fd.yr')} ${y.year}`),
        datasets: [
            { label: t('fd.principal'), data: yearWise.map(() => principal), backgroundColor: c.chartPrincipal },
            { label: t('fd.interest'), data: yearWise.map(y => y.interest), backgroundColor: c.chartInterest },
        ]
    }), [yearWise, principal, c.chartPrincipal, c.chartInterest]);

    // Every input, with the compounding as the mode: what history and Save store, and what reopening a saved
    // item (?saved=<id>) puts back. Saves before 29 Nov 2026 stored { principal, rate, years, compounding }.
    const MODE_BY_FREQ: Record<number, string> = { 4: 'quarterly', 12: 'monthly', 1: 'yearly' };
    const savedInputs = useMemo<Record<string, unknown>>(() => ({
        mode: MODE_BY_FREQ[compounding] ?? 'quarterly', principal, rate, tenure: tenureValue, tenureUnit, inflation, senior: isSeniorCitizen,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [compounding, principal, rate, tenureValue, tenureUnit, inflation, isSeniorCitizen]);
    const savedLabels = useMemo(() => ({
        principal: 'fd.depositAmount', rate: 'fd.interestRate', tenure: tenureUnit === 'months' ? 'fd.tenureMonths' : 'fd.tenure',
        inflation: 'fd.assumedInflation', senior: 'fd.seniorCitizen', primary: 'fd.maturityAmount', interest: 'fd.interest',
    }), [tenureUnit]);
    const savedResults = useMemo(() => ({ primary: result.amount, interest: result.interest }), [result]);

    useSavedPrefill('fd', (v) => {
        const freq = v.mode === 'monthly' ? 12 : v.mode === 'yearly' ? 1 : v.mode === 'quarterly' ? 4 : savedNumber(v.compounding, 4);
        setCompounding([1, 4, 12].includes(freq) ? freq : 4);
        setPrincipal(savedNumber(v.principal, principal));
        setRate(savedNumber(v.rate, rate));
        if (v.tenureUnit === 'months' || v.tenureUnit === 'years') { setTenureUnit(v.tenureUnit); setTenureValue(savedNumber(v.tenure, tenureValue)); }
        else if (typeof v.years === 'number') {
            // older saves: whole years, or a fraction of a year written as years
            if (Number.isInteger(v.years)) { setTenureUnit('years'); setTenureValue(v.years); }
            else { setTenureUnit('months'); setTenureValue(Math.max(1, Math.round(v.years * 12))); }
        }
        if (typeof v.inflation === 'number') setInflation(v.inflation);
        if (typeof v.senior === 'boolean') setIsSeniorCitizen(v.senior);
        setSaved(false);
    });

    useEffect(() => {
        if (!(result.amount > 0)) return;
        const timer = setTimeout(() => {
            addHistory({ id: 'FD_Calculator_hist', calculatorId: 'fd', calculatorType: 'FD Calculator', inputValues: savedInputs, labels: savedLabels, resultValues: savedResults, timestamp: Date.now() });
        }, 800);
        return () => clearTimeout(timer);
    }, [savedInputs, savedLabels, savedResults, addHistory]);

    // Saving a calculation is not an FD the user holds, so no maturity reminder is scheduled here (the old
    // "FD Matures in 7 Days" bell gave a date 5 years away, in English, the moment Save was tapped).
    const handleSave = () => {
        const calcId = `FD-${Date.now()}`;
        addSaved({ id: calcId, calculatorId: 'fd', calculatorType: 'FD Calculator', inputValues: savedInputs, labels: savedLabels, resultValues: savedResults, timestamp: Date.now() });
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

    const isAlreadySaved = useMemo(() => {
        return savedCalculations.some(s => (s.calculatorId === 'fd' || s.calculatorType === 'FD Calculator') && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs));
    }, [savedCalculations, savedInputs]);

    // PDF: English labels — jsPDF Helvetica doesn't support Indian scripts
    const handleDownloadPDF = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const compLabel = compounding === 12 ? 'Monthly' : compounding === 4 ? 'Quarterly' : compounding === 365 ? 'Daily' : 'Yearly';
        const config: ExportConfig = {
            title: 'Fixed Deposit (FD) Report',
            inputs: [
                { label: 'Deposit Amount', value: `INR ${principal.toLocaleString('en-IN')}` },
                { label: 'Interest Rate', value: `${effectiveRate}% p.a.` },
                { label: 'Tenure', value: tenureUnit === 'years' ? `${tenureValue} Years` : `${tenureValue} Months` },
                { label: 'Compounding Frequency', value: compLabel },
                { label: 'Senior Citizen (60+)', value: isSeniorCitizen ? 'Yes' : 'No' },
                { label: 'Assumed Inflation', value: `${inflation}% p.a.` },
            ],
            results: [
                { label: 'Principal Invested', value: `INR ${principal.toLocaleString('en-IN')}` },
                { label: 'Interest Earned (Gross)', value: `INR ${Math.round(result.interest).toLocaleString('en-IN')}` },
                { label: 'Maturity Amount', value: `INR ${Math.round(result.amount).toLocaleString('en-IN')}` },
                ...(tdsInfo.isTdsApplicable ? [
                    { label: 'TDS Deducted', value: `INR ${tdsInfo.totalTds.toLocaleString('en-IN')}` },
                    { label: 'Net Interest After TDS', value: `INR ${tdsInfo.netInterest.toLocaleString('en-IN')}` },
                ] : []),
                { label: 'Inflation-Adjusted Value', value: `INR ${Math.round(inflationAdj.realValue).toLocaleString('en-IN')}` },
                { label: `Total Real Return (${tenureUnit === 'years' ? `${tenureValue} years` : `${tenureValue} months`})`, value: `${inflationAdj.realReturn}%` },
                { label: 'Real Return a Year', value: `${inflationAdj.realPa}%` },
            ],
            chart: {
                type: 'pie',
                segments: [
                    { label: 'Principal Invested', value: principal, color: lightColors.chartPrincipal },
                    { label: 'Interest Earned', value: result.interest, color: lightColors.chartInterest },
                ],
            },
            projectionTitle: 'Year-Wise FD Growth',
            projectionColumns: ['Year', 'Opening Balance', 'Interest Earned', 'Closing Balance'],
            projectionRows: yearWise.map((r) => [
                rowLabel(r),
                `INR ${Math.round(r.value - r.interest).toLocaleString('en-IN')}`,
                `INR ${Math.round(r.interest).toLocaleString('en-IN')}`,
                `INR ${Math.round(r.value).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(fdStatus ? [{
                    title: `Live Status (${new Date().toLocaleDateString('en-IN')})`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['FD Running For (days)', String(fdStatus.daysInvested)],
                        ['Interest Earned So Far', formatINR(fdStatus.interestEarnedToday)],
                        ['Current Value', formatINR(fdStatus.valueToday)],
                        ['Days to Maturity', String(fdStatus.daysRemaining)],
                        ['Maturity Value', formatINR(fdStatus.maturityValue)],
                        ['Daily Earning', formatINR(fdStatus.dailyEarning)],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_FD_Report_${tag}`,
        };
        await exportToPDF(config);
    };

    // Excel export — keep input labels in sync with the PDF flow.
    const handleDownloadExcel = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const compLabel = compounding === 12 ? 'Monthly' : compounding === 4 ? 'Quarterly' : compounding === 365 ? 'Daily' : 'Yearly';
        const config: ExportConfig = {
            title: 'Fixed Deposit (FD) Report',
            inputs: [
                { label: 'Deposit Amount', value: `INR ${principal.toLocaleString('en-IN')}` },
                { label: 'Interest Rate', value: `${effectiveRate}% p.a.` },
                { label: 'Tenure', value: tenureUnit === 'years' ? `${tenureValue} Years` : `${tenureValue} Months` },
                { label: 'Compounding Frequency', value: compLabel },
            ],
            results: [
                { label: 'Interest Earned', value: `INR ${Math.round(result.interest).toLocaleString('en-IN')}` },
                { label: 'Maturity Amount', value: `INR ${Math.round(result.amount).toLocaleString('en-IN')}` },
            ],
            projectionTitle: 'Year-Wise FD Growth',
            projectionColumns: ['Year', 'Opening Balance', 'Interest Earned', 'Closing Balance'],
            projectionRows: yearWise.map((r) => [rowLabel(r), Math.round(r.value - r.interest), Math.round(r.interest), Math.round(r.value)]),
            additionalTables: [
                ...(fdStatus ? [{
                    title: `Live Status (${new Date().toLocaleDateString('en-IN')})`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['FD Running For (days)', String(fdStatus.daysInvested)],
                        ['Interest Earned So Far', formatINR(fdStatus.interestEarnedToday)],
                        ['Current Value', formatINR(fdStatus.valueToday)],
                        ['Days to Maturity', String(fdStatus.daysRemaining)],
                        ['Maturity Value', formatINR(fdStatus.maturityValue)],
                        ['Daily Earning', formatINR(fdStatus.dailyEarning)],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_FD_Report_${tag}`,
        };
        await exportToExcel(config);
    };

    const handleShare = async () => {
        const text = `🏦 ${t('fd.myFdInvestment')}\n\n💰 ${t('fd.deposit')}: ${formatINR(principal)}\n📈 ${t('fd.rate')}: ${rate}%\n📅 ${t('fd.tenureShort')}: ${periodText}\n\n✅ ${t('fd.maturity')}: ${formatINR(result.amount)}\n💵 ${t('fd.interest')}: ${formatINR(result.interest)}\n📉 ${t('fd.afterInflation')}: ${formatINR(inflationAdj.realValue)}\n\nCalculated with FinCalix 🧮`;
        await nativeShare('FD Calculation – FinCalix', text);
    };

    return (
        <div className="min-h-dvh bg-background animate-fade-in">
            <div className="sticky top-0 z-10 bg-background  px-4 pt-14 pb-3 border-b border-border">
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border"><ArrowLeft size={18} className="text-muted-foreground" /></button>
                    <div><h1 className="text-lg font-bold text-foreground">{t('fd.fdCalculator')}</h1><p className="text-muted-foreground text-xs">{t('fd.fixedDepositReturns')}</p></div>
                </div>
            </div>

            <DisclaimerComponent module="fd" />

            <div className="px-4 pb-28 pt-4 space-y-5">
                {/* Compounding Tabs: how often interest is added to the deposit (not a payout) */}
                <p className="text-xs font-medium text-muted-foreground -mb-3">{t('fd.compoundingHeading')}</p>
                <div className="flex rounded-2xl bg-card border border-border p-1">
                    {([{ label: t('fd.quarterly'), val: 4 }, { label: t('fd.monthly'), val: 12 }, { label: t('fd.yearly'), val: 1 }] as any[]).map((opt: any) => (
                        <button key={opt.val} onClick={() => setCompounding(opt.val)}
                            className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all ${compounding === opt.val ? 'bg-brand-purple text-white shadow-lg shadow-brand-purple/20' : 'text-muted-foreground'}`}>
                            {opt.label}
                        </button>
                    ))}
                </div>

                <div className="space-y-3">
                    <NumberInput label={t('fd.depositAmount')} value={principal} onChange={setPrincipal} min={1000} max={10000000} prefix="₹" />
                    <NumberInput label={t('fd.interestRate')} value={rate} onChange={setRate} min={1} max={15} suffix="%" step={0.1} helperText={t('rates.enterDepositRate', "Enter the rate your bank has offered for this deposit. You'll find it on your deposit receipt or the bank's rate sheet.")} />
                    <div className="flex items-center justify-between p-3 rounded-xl bg-card border border-border">
                        <div>
                            <span className="text-xs font-medium text-foreground">{t('fd.seniorCitizen')}</span>
                            <p className="text-[10px] text-muted-foreground">{t('fd.seniorCitizenExtraRate')}</p>
                        </div>
                        <button onClick={() => setIsSeniorCitizen(!isSeniorCitizen)} role="switch" aria-checked={isSeniorCitizen} aria-label={t('fd.seniorCitizen')}
                            className={`w-12 h-6 rounded-full transition-all relative ${isSeniorCitizen ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}>
                            <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${isSeniorCitizen ? 'left-[26px]' : 'left-0.5'}`} />
                        </button>
                    </div>
                    <div className="space-y-2">
                        <div className="flex rounded-xl bg-card border border-border p-1" role="group" aria-label={t('fd.tenureShort')}>
                            {(['years', 'months'] as const).map((u) => (
                                <button key={u} onClick={() => changeTenureUnit(u)} aria-pressed={tenureUnit === u}
                                    className={`flex-1 py-2 rounded-lg text-xs font-bold ${tenureUnit === u ? 'bg-brand-purple text-white' : 'text-muted-foreground'}`}>
                                    {u === 'years' ? t('fd.years') : t('fd.monthsUnit')}
                                </button>
                            ))}
                        </div>
                        {tenureUnit === 'years'
                            ? <NumberInput key="years" label={t('fd.tenure')} value={tenureValue} onChange={setTenureValue} min={1} max={20} suffix={` ${t('common.years', 'years')}`} />
                            : <NumberInput key="months" label={t('fd.tenureMonths')} value={tenureValue} onChange={setTenureValue} min={1} max={240} suffix={` ${t('common.months', 'months')}`} />}
                    </div>
                    {/* ── Already investing? (entry to the live tracker) ── */}
                    <TrackerStartCard
                        kind="investment"
                        calculatorId="fd"
                        date={fdStartDate}
                        onDateChange={setFdStartDate}
                        maxDate={todayStr()}
                        dateLabel={t('fd.startDate')}
                        figures={fdStatus ? [
                            { label: t('fd.invested'), value: formatINR(principal) },
                            { label: t('liveStatus.valueToday'), value: formatINR(fdStatus.valueToday), tone: 'good' },
                            { label: t('liveStatus.interestEarned'), value: formatINR(fdStatus.interestEarnedToday), tone: 'good' },
                            { label: t('liveStatus.maturityDate'), value: formatDateUI(parseLocalDate(fdStatus.maturityDate), { day: 'numeric', month: 'short', year: 'numeric' }) },
                        ] : undefined}
                        detailsId="tracker-full"
                    />
                    <NumberInput label={t('fd.assumedInflation')} value={inflation} onChange={setInflation} min={1} max={15} suffix="%" step={0.5} helperText={t('fd.usedForInflationAdjusted')} />
                </div>

                {/* Result Card */}
                <motion.div layout className="p-5 rounded-2xl bg-gradient-to-br from-purple-600/20 to-indigo-600/20 border border-purple-500/20">
                    <p className="text-purple-700 dark:text-purple-300 text-[10px] font-bold uppercase tracking-wider mb-1">{t('fd.maturityAmount')}</p>
                    <motion.p key={result.amount} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-3xl font-black text-foreground mb-4">
                        {formatINR(result.amount)}
                    </motion.p>

                    <div className="grid grid-cols-2 gap-3 mb-4">
                        <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/50 text-center">
                            <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-1"><span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: c.chartPrincipal }} />{t('fd.invested')}</p>
                            <p className="text-foreground font-bold text-sm">{formatINR(principal)}</p>
                        </div>
                        <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/50 text-center">
                            <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-1"><span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: c.chartInterest }} />{t('fd.interest')}</p>
                            <p className="text-brand-green font-bold text-sm">{formatINR(result.interest)}</p>
                        </div>
                    </div>

                    {/* TDS Info: the -800 shades stay readable on the tinted card in the light theme; the dark theme keeps the -400 shades. */}
                    <div className={`p-3 rounded-xl mb-4 ${tdsInfo.isTdsApplicable ? 'bg-amber-500/10 border border-amber-500/20' : 'bg-emerald-500/10 border border-emerald-500/20'}`}>
                        <p className={`text-[10px] font-bold uppercase tracking-wider mb-1 ${tdsInfo.isTdsApplicable ? 'text-amber-800 dark:text-amber-400' : 'text-emerald-800 dark:text-emerald-400'}`}>
                            {t('fd.tdsOnFdInterest')}
                        </p>
                        {tdsInfo.isTdsApplicable ? (
                            <div className="space-y-1">
                                <p className="text-xs text-foreground">{t('fd.annualInterestExceeds', { amount: formatINR(tdsInfo.annualInterest), threshold: formatINR(tdsInfo.threshold) })}</p>
                                <p className="text-xs text-amber-800 dark:text-amber-400 font-bold">{t('fd.tdsAtTenPercent')}: {formatINR(tdsInfo.annualTds)}/{t('fd.yr')} · {t('fd.total')}: {formatINR(tdsInfo.totalTds)}</p>
                                <p className="text-xs text-foreground font-medium">{t('fd.netInterestAfterTds')}: {formatINR(tdsInfo.netInterest)}</p>
                                <p className="text-[10px] text-muted-foreground mt-1">{t('fd.submitFormToAvoidTds')}</p>
                            </div>
                        ) : (
                            <p className="text-xs text-emerald-800 dark:text-emerald-400">{t('fd.noTds', { annualInterest: formatINR(tdsInfo.annualInterest), threshold: formatINR(tdsInfo.threshold) })}</p>
                        )}
                    </div>

                    {/* Chart */}
                    {/* Chart: on the card colour, so both slices stay clear of the tinted result card */}
                    <div className="h-48 mb-4 p-2 rounded-xl bg-card flex justify-center">
                        <Pie ref={chartRef} data={chartData} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: chartTooltip } }} />
                    </div>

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
                        <motion.button whileTap={{ scale: 0.97 }} onClick={handleSave}
                            className="w-full py-3.5 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-all bg-brand-purple text-white shadow-lg shadow-brand-purple/20">
                            <Save size={18} /> {t('fd.saveCalculation')}
                        </motion.button>
                    )}
                </motion.div>

                {/* Inflation-adjusted Insight */}
                <div className="p-4 rounded-2xl bg-amber-500/5 border border-amber-500/20">
                    <div className="flex items-start gap-3">
                        <TrendingUp size={18} className="text-amber-400 flex-shrink-0 mt-0.5" />
                        <div>
                            <h3 className="text-foreground font-bold text-xs">{t('fd.inflationAdjustedReturn')}</h3>
                            <p className="text-muted-foreground text-[11px] mt-1">{t('fd.afterAccountingForInflation', { inflation })}</p>
                            <div className="grid grid-cols-2 gap-2 mt-2">
                                <div><p className="text-muted-foreground text-[9px] uppercase font-bold">{t('fd.totalGrowthIn', { period: periodText })}</p><p className="text-foreground font-bold text-xs">{inflationAdj.nominalReturn}%</p></div>
                                <div><p className="text-muted-foreground text-[9px] uppercase font-bold">{t('fd.totalGrowthAfterInflation')}</p><p className={`font-bold text-xs ${Number(inflationAdj.realReturn) > 0 ? 'text-brand-green' : 'text-red-400'}`}>{inflationAdj.realReturn}%</p></div>
                                <div className="col-span-2"><p className="text-muted-foreground text-[9px] uppercase font-bold">{t('fd.realReturnPerYear')}</p><p className={`font-bold text-xs ${Number(inflationAdj.realPa) > 0 ? 'text-brand-green' : 'text-red-400'}`}>{inflationAdj.realPa}%</p></div>
                                <div className="col-span-2"><p className="text-muted-foreground text-[9px] uppercase font-bold">{t('fd.realValueToday')}</p><p className="text-amber-400 font-bold text-sm">{formatINR(inflationAdj.realValue)}</p></div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Compounding Comparison */}
                <button onClick={() => setShowCompare(!showCompare)} className="w-full flex items-center justify-between py-3.5 px-4 rounded-2xl bg-card border border-border text-foreground font-bold text-sm">
                    <span className="flex items-center gap-2"><Info size={16} className="text-muted-foreground" /> {t('fd.compoundingComparison')}</span>
                    {showCompare ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                </button>
                <AnimatePresence>
                    {showCompare && (
                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                            <div className="rounded-2xl bg-card border border-border overflow-hidden">
                                <div className="grid grid-cols-3 text-[9px] font-bold text-muted-foreground uppercase p-2 bg-slate-100 dark:bg-slate-800/50"><span>{t('fd.frequency')}</span><span>{t('fd.interest')}</span><span>{t('fd.maturity')}</span></div>
                                {compoundingComparison.map((c, i) => (
                                    <div key={i} className={`grid grid-cols-3 text-[11px] p-2.5 ${c.freq === compounding ? 'bg-brand-purple/10 border-l-2 border-brand-purple' : i % 2 === 0 ? 'bg-card' : 'bg-slate-50 dark:bg-slate-800/20'}`}>
                                        <span className={`${c.freq === compounding ? 'text-brand-purple font-bold' : 'text-slate-600 dark:text-slate-300'}`}>{c.label}</span>
                                        <span className="text-brand-green">{formatINR(c.interest)}</span>
                                        <span className="text-foreground font-bold">{formatINR(c.maturity)}</span>
                                    </div>
                                ))}
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Growth Chart */}
                <button onClick={() => setShowGrowth(!showGrowth)} className="w-full flex items-center justify-between py-3.5 px-4 rounded-2xl bg-card border border-border text-foreground font-bold text-sm">
                    <span className="flex items-center gap-2"><TrendingUp size={16} className="text-muted-foreground" /> {t('fd.maturityGrowthChart')}</span>
                    {showGrowth ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                </button>
                <AnimatePresence>
                    {showGrowth && (
                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                            <div className="p-4 rounded-2xl bg-card border border-border">
                                <div className="h-56">
                                    <Bar data={growthBarData} options={{
                                        responsive: true, maintainAspectRatio: false,
                                        scales: {
                                            y: { stacked: true, grid: { color: c.border }, ticks: { color: c.textMuted, font: { size: 8 }, callback: (v: any) => v >= 100000 ? `${(v / 100000).toFixed(0)}L` : `${(v / 1000).toFixed(0)}K` } },
                                            x: { stacked: true, grid: { display: false }, ticks: { color: c.textMuted, font: { size: 10 } } },
                                        },
                                        plugins: { legend: { labels: { color: c.textSecondary, font: { size: 10 } } }, tooltip: chartTooltip }
                                    }} />
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* What-If Simulator */}
                <WhatIfSimulator
                    sliders={[
                        { key: 'principal', label: t('fd.depositAmount'), min: 10000, max: 5000000, step: 10000, prefix: '₹' },
                        { key: 'rate', label: t('fd.interestRateShort'), min: 3, max: 12, step: 0.25, suffix: '%' },
                        tenureUnit === 'years'
                            ? { key: 'tenure', label: t('fd.tenureShort'), min: 1, max: 20, step: 1, suffix: ` ${t('si.yrs', 'yrs')}` }
                            : { key: 'tenure', label: t('fd.tenureShort'), min: 1, max: 240, step: 1, suffix: ` ${t('rd.moAbbr', 'mo')}` },
                    ]}
                    currentInputs={{ principal, rate, tenure: tenureValue }}
                    calculateResult={(inputs) => Math.round(inputs.principal * Math.pow(1 + inputs.rate / (100 * compounding), (tenureUnit === 'years' ? inputs.tenure : inputs.tenure / 12) * compounding))}
                    resultLabel={t('fd.maturityAmount')}
                />

                <SmartInsight calculatorType="fd" inputs={{ principal, rate, years, compounding, inflation }} results={{ amount: result.amount, interest: result.interest }} />

                {/* Export & Share */}
                <div className="grid grid-cols-3 gap-3">
                    <button onClick={handleDownloadPDF} className="flex flex-col items-center gap-1.5 py-3 rounded-2xl bg-card border border-border text-muted-foreground text-[10px] font-medium"><Download size={16} /> {t('fd.pdf')}</button>
                    <button onClick={handleDownloadExcel} className="flex flex-col items-center gap-1.5 py-3 rounded-2xl bg-card border border-border text-muted-foreground text-[10px] font-medium"><Download size={16} /> {t('fd.excel')}</button>
                    <button onClick={handleShare} className="flex flex-col items-center gap-1.5 py-3 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white text-[10px] font-bold"><Share2 size={16} /> {t('fd.share')}</button>
                </div>

                {/* Shareable Card */}
                <ShareableCard
                    title={t('fd.myFdInvestment')}
                    highlight={formatINR(result.amount)}
                    subtitle={`${periodText} · ${rate}% · ${compounding === 4 ? t('fd.quarterly') : compounding === 12 ? t('fd.monthly') : t('fd.yearly')} ${t('fd.compounding')}`}
                    details={[
                        { label: t('fd.deposit'), value: formatINR(principal) },
                        { label: t('fd.interest'), value: formatINR(result.interest) },
                        { label: t('fd.realValue'), value: formatINR(inflationAdj.realValue) },
                        { label: t('fd.realReturnPerYear'), value: `${inflationAdj.realPa}%` },
                    ]}
                    gradient="from-indigo-600 via-purple-500 to-pink-500"
                />

                {/* Live FD Status: the start date is entered once, in the card under the tenure; this is the full view. */}
                <TrackerFullSection active={!!fdStatus} kind="investment">
                {fdStatus && (
                    <LiveStatusCard
                        calculatorType="FD Calculator"
                        profileData={{ principal, annualRate: effectiveRate, tenureMonths, startDate: fdStartDate, compoundingFreq: compounding }}
                        title={t('liveStatus.liveFdStatus')}
                        subtitle={`${periodText} · ${effectiveRate}%`}
                        startDate={fdStartDate}
                        metrics={[
                            { label: t('fd.invested'), value: formatINR(principal) },
                            { label: t('liveStatus.interestEarned'), value: formatINR(fdStatus.interestEarnedToday), color: 'amber' },
                            { label: t('liveStatus.valueToday'), value: formatINR(fdStatus.valueToday), color: 'green' },
                        ]}
                        progressPercent={fdStatus.percentComplete}
                        progressLabel={t('liveStatus.tenureProgress', { percent: fdStatus.percentComplete.toFixed(1), done: fdStatus.daysInvested, total: fdStatus.daysInvested + fdStatus.daysRemaining })}
                        insightText={fdStatus.daysRemaining > 0 ? t('liveStatus.fdPrematureInsight', { date: formatDateUI(parseLocalDate(fdStatus.maturityDate), { day: 'numeric', month: 'short', year: 'numeric' }) }) : t('liveStatus.fdMaturedInsight', { value: formatINR(fdStatus.maturityValue) })}
                    />
                )}
                </TrackerFullSection>
            </div>
        </div>
    );
}
