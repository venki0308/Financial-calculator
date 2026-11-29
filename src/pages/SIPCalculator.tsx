import { useState, useMemo, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useTrackCalculator } from '../hooks/useTrackCalculator'
import { ArrowLeft, Info, Save, Check, Download, TrendingUp, Target, ArrowUpRight, Share2, Trash2 } from 'lucide-react'
import { motion } from 'framer-motion'
import {
    Chart as ChartJS,
    ArcElement,
    Tooltip,
    Legend,
    CategoryScale,
    LinearScale,
    BarElement,
    PointElement,
    LineElement,
    Title,
} from 'chart.js';
import { Pie, Bar } from 'react-chartjs-2';
import NumberInput from '../components/NumberInput';
import TrackerStartCard, { TrackerFullSection } from '../components/TrackerStartCard';
import LiveStatusCard from '../components/LiveStatusCard';
import DisclaimerComponent from '../components/DisclaimerComponent';
import PostTaxBanner from '../components/PostTaxBanner';

import { calculateSIP, formatINR } from '../utils/calculations';
import { calculateSipStatus, type SipStatusInput } from '../utils/investmentStatusEngine';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { exportToPDF, exportToExcel, dateTag, type ExportConfig } from '../utils/exportReport';
import CalculatorInfoModal from '../components/CalculatorInfoModal';
import SmartInsight from '../components/SmartInsight';
import { useAppColors } from '../theme/useAppColors';
import { lightColors } from '../theme/colors';
import ShareableCard from '../components/ShareableCard';
import WhatIfSimulator from '../components/WhatIfSimulator';
import { nativeShare } from '../utils/nativeShare';
import { todayStr } from '../utils/dateUtils';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

ChartJS.register(
    ArcElement,
    Tooltip,
    Legend,
    CategoryScale,
    LinearScale,
    BarElement,
    PointElement,
    LineElement,
    Title
);

type SIPTab = 'basic' | 'stepup' | 'goal';

const tabConfig: { key: SIPTab; labelKey: string; icon: React.ElementType }[] = [
    { key: 'basic', labelKey: 'sip.basicSip', icon: TrendingUp },
    { key: 'stepup', labelKey: 'sip.stepUpSip', icon: ArrowUpRight },
    { key: 'goal', labelKey: 'sip.goalSip', icon: Target },
];

export default function SIPCalculator() {
    const { t } = useTranslation();
    useTrackCalculator();
    const navigate = useNavigate();
    const { addHistory, addSaved, removeSaved, savedCalculations } = useCalculatorStore();
    const [activeTab, setActiveTab] = useState<SIPTab>('basic');
    const [isSaved, setIsSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [showInfo, setShowInfo] = useState(false);
    const chartRef = useRef<any>(null);
    const c = useAppColors();

    // Basic SIP state
    const [monthly, setMonthly] = useState(5000);
    const [rate, setRate] = useState(12);
    const [years, setYears] = useState(10);

    // Step-Up SIP state
    const [suInitial, setSuInitial] = useState(5000);
    const [suStepUp, setSuStepUp] = useState(10);
    const [suRate, setSuRate] = useState(12);
    const [suYears, setSuYears] = useState(10);

    // Goal SIP state
    const [goalTarget, setGoalTarget] = useState(1000000);
    const [goalYears, setGoalYears] = useState(5);
    const [goalRate, setGoalRate] = useState(12);

    // Inflation for the "in today's money" card (Basic and Step-Up), the user's own figure; the same
    // starting value as Lumpsum and Compound Interest.
    const [inflation, setInflation] = useState(5);

    // Live Status
    const [sipStartDate, setSipStartDate] = useState('');

    // Goal SIP: the monthly SIP the goal needs (worked out below); it is the SIP the tracker counts.
    const goalMonthlyNeeded = useMemo(() => {
        const r = goalRate / 12 / 100;
        const n = goalYears * 12;
        return Math.round(goalTarget / (((Math.pow(1 + r, n) - 1) / r) * (1 + r)));
    }, [goalTarget, goalYears, goalRate]);

    // The SIP on screen, for the tracker card, the full tracker and the tracker saved to My Loans.
    const trackerSip = activeTab === 'basic' ? { monthlySip: monthly, annualReturn: rate, stepUpPct: 0 }
        : activeTab === 'stepup' ? { monthlySip: suInitial, annualReturn: suRate, stepUpPct: suStepUp }
        : { monthlySip: goalMonthlyNeeded, annualReturn: goalRate, stepUpPct: 0 };

    const sipStatus = useMemo(() => {
        if (!sipStartDate) return null;
        return calculateSipStatus({
            monthlySip: trackerSip.monthlySip,
            annualReturn: trackerSip.annualReturn,
            stepUpPct: trackerSip.stepUpPct || undefined,
            startDate: sipStartDate,
            targetAmount: activeTab === 'goal' ? goalTarget : undefined,
        });
    }, [sipStartDate, activeTab, trackerSip.monthlySip, trackerSip.annualReturn, trackerSip.stepUpPct, goalTarget]);

    // Reset saved state when switching tabs or changing inputs
    useEffect(() => { setIsSaved(false); }, [activeTab, monthly, rate, years, suInitial, suStepUp, suRate, suYears, goalTarget, goalYears, goalRate, inflation]);

    // ---- Basic SIP calculation ----
    const basicResult = useMemo(() => calculateSIP(monthly, rate, years), [monthly, rate, years]);

    // ---- Cost of delay ----
    // Same monthly SIP and the SAME end date, just started 1/3/5 years late —
    // the corpus permanently given up by waiting. AMC-class feature
    // (Motilal Oswal / DSP have it; no broker app does).
    const costOfDelay = useMemo(() =>
        [1, 3, 5]
            .filter(d => d < years)
            .map(d => ({
                delayYears: d,
                lost: Math.max(0, Math.round(basicResult.futureValue - calculateSIP(monthly, rate, years - d).futureValue)),
            })),
        [monthly, rate, years, basicResult]);

    // Removed automatic notification trigger


    // ---- Step-Up SIP calculation ----
    const stepUpResult = useMemo(() => {
        const r = suRate / 12 / 100;
        let balance = 0;
        let totalInvested = 0;
        let monthlyAmt = suInitial;
        const yearlyData: { year: number; invested: number; value: number; returns: number }[] = [];

        for (let y = 1; y <= suYears; y++) {
            for (let m = 1; m <= 12; m++) {
                balance = (balance + monthlyAmt) * (1 + r);
                totalInvested += monthlyAmt;
            }
            yearlyData.push({ year: y, invested: Math.round(totalInvested), value: Math.round(balance), returns: Math.round(balance - totalInvested) });
            monthlyAmt *= (1 + suStepUp / 100);
        }
        return { futureValue: Math.round(balance), invested: Math.round(totalInvested), wealthGained: Math.round(balance - totalInvested), yearlyData };
    }, [suInitial, suStepUp, suRate, suYears]);

    // ---- Goal SIP calculation ----
    const goalResult = useMemo(() => {
        const r = goalRate / 12 / 100;
        const n = goalYears * 12;
        const denominator = ((Math.pow(1 + r, n) - 1) / r) * (1 + r);
        const monthlyNeeded = goalTarget / denominator;
        const totalInvested = monthlyNeeded * n;
        return { monthlyNeeded: Math.round(monthlyNeeded), totalInvested: Math.round(totalInvested), returns: Math.round(goalTarget - totalInvested), target: goalTarget };
    }, [goalTarget, goalYears, goalRate]);

    // Active result for display
    const displayValues = useMemo(() => {
        if (activeTab === 'basic') return { primary: basicResult.futureValue, invested: basicResult.invested, returns: basicResult.wealthGained, label: t('sip.expectedFutureValue') };
        if (activeTab === 'stepup') return { primary: stepUpResult.futureValue, invested: stepUpResult.invested, returns: stepUpResult.wealthGained, label: t('sip.expectedFutureValue') };
        return { primary: goalResult.monthlyNeeded, invested: goalResult.totalInvested, returns: goalResult.returns, label: t('sip.monthlySipRequired') };
    }, [activeTab, basicResult, stepUpResult, goalResult, t]);

    // Chart data
    const chartData = {
        labels: activeTab === 'goal' ? [t('sip.totalInvestment'), t('sip.estReturns')] : [t('sip.investedAmount'), t('sip.estReturns')],
        datasets: [{
            data: [displayValues.invested, displayValues.returns],
            backgroundColor: [c.chartPrincipal, c.chartReturns],
            borderColor: [c.card, c.card],
            borderWidth: 2,
        }]
    };
    const chartTooltip = { backgroundColor: c.card, titleColor: c.text, bodyColor: c.text, borderColor: c.border, borderWidth: 1 };

    // Year-wise growth bar chart (for basic & step-up)
    const growthData = useMemo(() => {
        if (activeTab === 'goal') return null;
        const yrs = activeTab === 'basic' ? years : suYears;
        const entries: { year: number; invested: number; returns: number }[] = [];
        if (activeTab === 'basic') {
            const r = rate / 12 / 100;
            const P = monthly;
            for (let y = 1; y <= yrs; y++) {
                const n = y * 12;
                const fv = P * ((Math.pow(1 + r, n) - 1) / r) * (1 + r);
                const inv = P * n;
                entries.push({ year: y, invested: Math.round(inv), returns: Math.round(fv - inv) });
            }
        } else {
            entries.push(...stepUpResult.yearlyData.map(d => ({ year: d.year, invested: d.invested, returns: d.returns })));
        }
        return entries;
    }, [activeTab, monthly, rate, years, stepUpResult]);

    const barChartData = growthData ? {
        labels: growthData.map(d => `${t('sip.yr')} ${d.year}`),
        datasets: [
            { label: t('sip.invested'), data: growthData.map(d => d.invested), backgroundColor: c.chartPrincipal },
            { label: t('sip.returns'), data: growthData.map(d => d.returns), backgroundColor: c.chartReturns },
        ]
    } : null;

    // Every input of the current mode, with the mode itself: what history and Save store, and what
    // reopening a saved item (?saved=<id>) puts back. Keys stay as older saves wrote them.
    const savedInputs = useMemo<Record<string, unknown>>(() => (
        activeTab === 'basic' ? { mode: 'basic', monthly, rate, years, inflation }
            : activeTab === 'stepup' ? { mode: 'stepup', initial: suInitial, stepUp: suStepUp, rate: suRate, years: suYears, inflation }
            : { mode: 'goal', target: goalTarget, years: goalYears, rate: goalRate }
    ), [activeTab, monthly, rate, years, inflation, suInitial, suStepUp, suRate, suYears, goalTarget, goalYears, goalRate]);

    // How the Saved and History screens name each stored figure: the label it has on this screen.
    const savedLabels = useMemo((): Record<string, string> => (
        activeTab === 'basic' ? { primary: 'sip.expectedFutureValue', monthly: 'sip.monthlyInvestment', rate: 'sip.expectedReturn', years: 'sip.timePeriod', inflation: 'sip.inflationRate', invested: 'sip.invested', returns: 'sip.returns' }
            : activeTab === 'stepup' ? { primary: 'sip.expectedFutureValue', initial: 'sip.initialMonthlySip', stepUp: 'sip.annualStepUp', rate: 'sip.expectedReturn', years: 'sip.timePeriod', inflation: 'sip.inflationRate', invested: 'sip.invested', returns: 'sip.returns' }
            : { primary: 'sip.monthlySipRequired', target: 'sip.targetAmount', years: 'sip.inHowManyYears', rate: 'sip.expectedReturn', invested: 'sip.totalInvestment', returns: 'sip.returns' }
    ), [activeTab]);

    useSavedPrefill('sip', (v) => {
        // Saves from before 29 Nov 2026 carry no mode: their keys tell which mode they came from.
        const m: SIPTab = v.mode === 'basic' || v.mode === 'stepup' || v.mode === 'goal' ? v.mode
            : v.target !== undefined ? 'goal' : v.initial !== undefined || v.stepUp !== undefined ? 'stepup' : 'basic';
        setActiveTab(m);
        setIsSaved(false);
        if (m === 'basic') {
            setMonthly(savedNumber(v.monthly, monthly)); setRate(savedNumber(v.rate, rate)); setYears(savedNumber(v.years, years));
        } else if (m === 'stepup') {
            setSuInitial(savedNumber(v.initial ?? v.monthly, suInitial)); setSuStepUp(savedNumber(v.stepUp, suStepUp));
            setSuRate(savedNumber(v.rate, suRate)); setSuYears(savedNumber(v.years, suYears));
        } else {
            setGoalTarget(savedNumber(v.target, goalTarget)); setGoalYears(savedNumber(v.years, goalYears)); setGoalRate(savedNumber(v.rate, goalRate));
        }
        if (typeof v.inflation === 'number') setInflation(v.inflation);
    });

    const savedResults = { primary: displayValues.primary, invested: displayValues.invested, returns: displayValues.returns };

    // History Tracking
    useEffect(() => {
        const timer = setTimeout(() => {
            addHistory({
                id: `SIP-${Date.now()}`,
                calculatorId: 'sip',
                calculatorType: 'SIP Calculator',
                labels: savedLabels,
                inputValues: savedInputs,
                resultValues: savedResults,
                timestamp: Date.now()
            });
        }, 1000);
        return () => clearTimeout(timer);
    }, [savedInputs, displayValues.primary]);

    // Saving a plan only stores it: nothing is due on the day it is saved, so no reminder is set here.
    const handleSave = () => {
        const calcId = `SIP-Save-${Date.now()}`;
        addSaved({
            id: calcId,
            calculatorId: 'sip',
            calculatorType: 'SIP Calculator',
            labels: savedLabels,
            inputValues: savedInputs,
            resultValues: savedResults,
            timestamp: Date.now()
        });
        setIsSaved(true);
        setLastSavedId(calcId);
    };

    const handleRemove = () => {
        if (lastSavedId) {
            removeSaved(lastSavedId);
            setLastSavedId(null);
            setIsSaved(false);
        }
    };

    const isAlreadySaved = useMemo(() => savedCalculations.some(s =>
        (s.calculatorId === 'sip' || s.calculatorType === 'SIP Calculator') && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);

    // The inputs of the mode on screen, as the PDF and Excel list them (English: jsPDF has no Indian scripts).
    const exportInputs = activeTab === 'goal' ? [
        { label: 'Target Amount', value: `INR ${goalTarget.toLocaleString('en-IN')}` },
        { label: 'Investment Period', value: `${goalYears} Years` },
        { label: 'Expected Return (p.a.)', value: `${goalRate}% p.a.` },
    ] : activeTab === 'stepup' ? [
        { label: 'Initial Monthly SIP', value: `INR ${suInitial.toLocaleString('en-IN')}` },
        { label: 'Annual Step-up', value: `${suStepUp}% a year` },
        { label: 'Expected Return Rate', value: `${suRate}% p.a.` },
        { label: 'Investment Period', value: `${suYears} Years` },
    ] : [
        { label: 'Monthly SIP Amount', value: `INR ${monthly.toLocaleString('en-IN')}` },
        { label: 'Expected Return Rate', value: `${rate}% p.a.` },
        { label: 'Investment Period', value: `${years} Years` },
    ];
    const exportTabLabel = activeTab === 'basic' ? 'Basic SIP' : activeTab === 'stepup' ? 'Step-Up SIP' : 'Goal SIP';

    // PDF: English labels — jsPDF Helvetica doesn't support Indian scripts
    const handleDownloadPDF = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const config: ExportConfig = {
            title: 'SIP Calculator Report',
            subtitle: exportTabLabel,
            inputs: exportInputs,
            results: activeTab === 'goal' ? [
                { label: 'Monthly SIP Required', value: `INR ${Math.round(goalResult.monthlyNeeded).toLocaleString('en-IN')}` },
                { label: 'Total to be Invested', value: `INR ${Math.round(goalResult.totalInvested).toLocaleString('en-IN')}` },
                { label: 'Estimated Returns', value: `INR ${Math.round(goalResult.returns).toLocaleString('en-IN')}` },
                { label: 'Target Amount', value: `INR ${goalTarget.toLocaleString('en-IN')}` },
            ] : [
                { label: 'Total Invested', value: `INR ${Math.round(displayValues.invested).toLocaleString('en-IN')}` },
                { label: 'Estimated Returns', value: `INR ${Math.round(displayValues.returns).toLocaleString('en-IN')}` },
                { label: 'Total Value', value: `INR ${Math.round(displayValues.primary).toLocaleString('en-IN')}` },
            ],
            chart: activeTab !== 'goal' ? {
                type: 'pie',
                segments: [
                    { label: 'Amount Invested', value: displayValues.invested, color: lightColors.chartPrincipal },
                    { label: 'Est. Returns', value: displayValues.returns, color: lightColors.chartReturns },
                ],
            } : undefined,
            projectionTitle: 'Yearly Growth Schedule',
            projectionColumns: ['Year', 'Amount Invested', 'Est. Returns', 'Total Value'],
            projectionRows: (growthData || []).map((r: any) => [
                `Year ${r.year}`,
                `INR ${Math.round(r.invested).toLocaleString('en-IN')}`,
                `INR ${Math.round(r.returns).toLocaleString('en-IN')}`,
                `INR ${Math.round(r.invested + r.returns).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(sipStatus ? [{
                    title: `Live Status (as of ${new Date().toLocaleDateString('en-IN')}, estimated at ${trackerSip.annualReturn}% a year)`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['SIP Running For', `${sipStatus.sipRunningYears}y ${sipStatus.sipRunningMonths}m`],
                        ['Total Invested', formatINR(sipStatus.totalInvested)],
                        ['Current Estimated Value', formatINR(sipStatus.currentValue)],
                        ['Wealth Gained', formatINR(sipStatus.wealthGained)],
                        ['Return %', `${sipStatus.returnPercent.toFixed(1)}%`],
                        ...(activeTab === 'goal' && sipStatus.progressToGoal > 0 ? [['Progress to Goal', `${sipStatus.progressToGoal.toFixed(1)}%`]] : []),
                        ...(sipStatus.expectedGoalDate ? [['Expected Goal Date', sipStatus.expectedGoalDate]] : []),
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_SIP_Report_${tag}`,
        };
        await exportToPDF(config);
    };

    // PDF: English labels — jsPDF Helvetica doesn't support Indian scripts
    const handleDownloadExcel = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const config: ExportConfig = {
            title: 'SIP Calculator Report',
            // The Excel summary has no subtitle line: the SIP type is its first row.
            inputs: [{ label: 'SIP Type', value: exportTabLabel }, ...exportInputs],
            results: activeTab === 'goal' ? [
                { label: 'Monthly SIP Required', value: `INR ${Math.round(goalResult.monthlyNeeded).toLocaleString('en-IN')}` },
                { label: 'Total to be Invested', value: `INR ${Math.round(goalResult.totalInvested).toLocaleString('en-IN')}` },
                { label: 'Estimated Returns', value: `INR ${Math.round(goalResult.returns).toLocaleString('en-IN')}` },
            ] : [
                { label: 'Total Invested', value: `INR ${Math.round(displayValues.invested).toLocaleString('en-IN')}` },
                { label: 'Estimated Returns', value: `INR ${Math.round(displayValues.returns).toLocaleString('en-IN')}` },
                { label: 'Total Value', value: `INR ${Math.round(displayValues.primary).toLocaleString('en-IN')}` },
            ],
            projectionTitle: 'Yearly Growth Schedule',
            projectionColumns: ['Year', 'Amount Invested', 'Est. Returns', 'Total Value'],
            projectionRows: (growthData || []).map((r: any) => [
                r.year,
                Math.round(r.invested),
                Math.round(r.returns),
                Math.round(r.invested + r.returns),
            ]),
            additionalTables: [
                ...(sipStatus ? [{
                    title: `Live Status (as of ${new Date().toLocaleDateString('en-IN')}, estimated at ${trackerSip.annualReturn}% a year)`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['SIP Running For', `${sipStatus.sipRunningYears}y ${sipStatus.sipRunningMonths}m`],
                        ['Total Invested', formatINR(sipStatus.totalInvested)],
                        ['Current Estimated Value', formatINR(sipStatus.currentValue)],
                        ['Wealth Gained', formatINR(sipStatus.wealthGained)],
                        ['Return %', `${sipStatus.returnPercent.toFixed(1)}%`],
                        ...(activeTab === 'goal' && sipStatus.progressToGoal > 0 ? [['Progress to Goal', `${sipStatus.progressToGoal.toFixed(1)}%`]] : []),
                        ...(sipStatus.expectedGoalDate ? [['Expected Goal Date', sipStatus.expectedGoalDate]] : []),
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_SIP_Report_${tag}`,
        };
        await exportToExcel(config);
    };

    return (
        <div className="min-h-dvh bg-background animate-fade-in">
            <div className="sticky top-0 z-10 bg-background  px-4 pt-14 pb-3 border-b border-border">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                            <ArrowLeft size={18} className="text-muted-foreground" />
                        </button>
                        <div>
                            <h1 className="text-lg font-bold text-foreground">{t('sip.sipCalculator')}</h1>
                            <p className="text-muted-foreground text-xs">{t('sip.mutualFundWealthPlanner')}</p>
                        </div>
                    </div>
                    <button onClick={() => setShowInfo(true)} aria-label={t('calcInfo.aboutTitle')} className="p-2 rounded-xl bg-card border border-border">
                        <Info size={16} className="text-muted-foreground" />
                    </button>
                </div>
            </div>


            <div className="px-4 pb-28 pt-4">
                {/* SIP Type Tabs */}
                <div className="flex gap-1 bg-card border border-border rounded-xl p-1 mb-5">
                    {tabConfig.map(tab => (
                        <button
                            key={tab.key}
                            onClick={() => setActiveTab(tab.key)}
                            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-semibold rounded-lg transition-all ${activeTab === tab.key
                                    ? 'bg-brand-green text-black shadow-lg shadow-brand-green/20'
                                    : 'text-muted-foreground hover:text-slate-600 dark:hover:text-slate-300'
                                }`}
                        >
                            <tab.icon size={13} />
                            {t(tab.labelKey)}
                        </button>
                    ))}
                </div>

                {/* Input Fields — varies by tab */}
                <div className="space-y-4 mb-6">
                    {activeTab === 'basic' && (
                        <>
                            <NumberInput label={t('sip.monthlyInvestment')} value={monthly} onChange={setMonthly} min={500} max={1000000} prefix="₹" />
                            <NumberInput label={t('sip.expectedReturn')} value={rate} onChange={setRate} min={1} max={30} suffix="%" step={0.5} />
                            <NumberInput label={t('sip.timePeriod')} value={years} onChange={setYears} min={1} max={40} suffix={` ${t('sip.yearsSuffix')}`} />
                        </>
                    )}
                    {activeTab === 'stepup' && (
                        <>
                            <NumberInput label={t('sip.initialMonthlySip')} value={suInitial} onChange={setSuInitial} min={500} max={1000000} prefix="₹" />
                            <NumberInput label={t('sip.annualStepUp')} value={suStepUp} onChange={setSuStepUp} min={1} max={100} suffix="%" step={1} />
                            <NumberInput label={t('sip.expectedReturn')} value={suRate} onChange={setSuRate} min={1} max={30} suffix="%" step={0.5} />
                            <NumberInput label={t('sip.timePeriod')} value={suYears} onChange={setSuYears} min={1} max={40} suffix={` ${t('sip.yearsSuffix')}`} />
                        </>
                    )}
                    {activeTab === 'goal' && (
                        <>
                            <NumberInput label={t('sip.targetAmount')} value={goalTarget} onChange={setGoalTarget} min={10000} max={1000000000} prefix="₹" />
                            <NumberInput label={t('sip.inHowManyYears')} value={goalYears} onChange={setGoalYears} min={1} max={40} suffix={` ${t('sip.yearsSuffix')}`} />
                            <NumberInput label={t('sip.expectedReturn')} value={goalRate} onChange={setGoalRate} min={1} max={30} suffix="%" step={0.5} />
                        </>
                    )}
                    {/* ── Already investing? (entry to the live tracker) ── */}
                    <TrackerStartCard
                        kind="investment"
                        calculatorId="sip"
                        date={sipStartDate}
                        onDateChange={setSipStartDate}
                        maxDate={todayStr()}
                        dateLabel={t('sip.sipStartDate')}
                        figures={sipStatus ? [
                            { label: t('sip.totalInvested'), value: formatINR(sipStatus.totalInvested) },
                            { label: t('sip.valueTodayAt', { rate: trackerSip.annualReturn }), value: formatINR(sipStatus.currentValue) },
                            { label: t('sip.returns'), value: formatINR(sipStatus.wealthGained), tone: sipStatus.wealthGained >= 0 ? 'good' : 'default' },
                        ] : undefined}
                        // The value is what the instalments would be worth at the return typed above, not the fund's real value.
                        extra={sipStatus ? <p className="text-[11px] text-muted-foreground leading-snug break-words">{t('sip.valueTodayNote')}</p> : undefined}
                        detailsId="tracker-full"
                    />
                </div>

                {/* Result Card */}
                <motion.div layout className="p-5 rounded-2xl bg-card border border-border mb-6">
                    <div className="text-center mb-6">
                        <p className="text-muted-foreground text-sm mb-1">{displayValues.label}</p>
                        <motion.p key={displayValues.primary} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-3xl font-bold text-foreground">
                            {formatINR(displayValues.primary)}
                        </motion.p>
                    </div>

                    {/* Pie Chart */}
                    <div className="h-44 mb-8 flex justify-center">
                        <Pie
                            ref={chartRef}
                            data={chartData}
                            options={{
                                responsive: true,
                                maintainAspectRatio: false,
                                plugins: { legend: { display: false }, tooltip: { enabled: true, ...chartTooltip } }
                            }}
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-3 mb-6">
                        <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/30 text-center">
                            <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-1"><span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: c.chartPrincipal }} />{t('sip.invested')}</p>
                            <p className="text-foreground font-bold text-sm">{formatINR(displayValues.invested)}</p>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/30 text-center">
                            <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-1"><span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: c.chartReturns }} />{t('sip.returns')}</p>
                            <p className="text-brand-green font-bold text-sm">{formatINR(displayValues.returns)}</p>
                        </div>
                    </div>

                    {/* After-tax preview — collapsible. Hidden in goal-SIP mode
                        because there the "primary" is the monthly contribution
                        needed, not a corpus value. */}
                    {activeTab !== 'goal' && (
                        <div className="mb-4">
                            <PostTaxBanner invested={displayValues.invested} grossMaturity={displayValues.primary} />
                        </div>
                    )}

                    {/* Goal SIP: extra row */}
                    {activeTab === 'goal' && (
                        <div className="p-3 rounded-xl bg-brand-green/5 border border-brand-green/20 text-center mb-4">
                            <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-1">{t('sip.targetAmount')}</p>
                            <p className="text-brand-green font-bold text-sm">{formatINR(goalTarget)}</p>
                        </div>
                    )}

                    {isSaved || isAlreadySaved ? (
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
                            className="w-full py-4 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-all bg-brand-purple text-white shadow-lg shadow-brand-purple/20"
                        >
                            <Save size={18} /> {t('sip.saveInvestment')}
                        </motion.button>
                    )}
                </motion.div>

                {/* Growth Chart (Basic & Step-Up only) */}
                {barChartData && (
                    <div className="bg-card border border-border rounded-2xl p-4 mb-6">
                        <h3 className="text-foreground font-bold text-sm mb-4">{t('sip.yearWiseGrowth')}</h3>
                        <div className="h-56">
                            <Bar
                                data={barChartData}
                                options={{
                                    responsive: true,
                                    maintainAspectRatio: false,
                                    scales: {
                                        y: { stacked: true, grid: { color: c.border }, ticks: { color: c.textMuted, font: { size: 10 }, callback: (v: any) => v >= 100000 ? `${(v / 100000).toFixed(0)}L` : `${(v / 1000).toFixed(0)}K` } },
                                        x: { stacked: true, grid: { display: false }, ticks: { color: c.textMuted, font: { size: 9 } } }
                                    },
                                    plugins: { legend: { display: false }, tooltip: chartTooltip }
                                }}
                            />
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 justify-center">
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.chartPrincipal }} /> {t('sip.invested')}</span>
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.chartReturns }} /> {t('sip.returns')}</span>
                        </div>
                    </div>
                )}

                {/* Smart Insights */}
                <SmartInsight
                    calculatorType="sip"
                    inputs={activeTab === 'basic' ? { monthly, rate, years } : activeTab === 'stepup' ? { monthly: suInitial, rate: suRate, years: suYears } : { monthly: goalResult.monthlyNeeded, rate: goalRate, years: goalYears }}
                    results={{ futureValue: displayValues.primary, invested: displayValues.invested, wealthGained: displayValues.returns }}
                />

                {/* What-If Simulator */}
                {activeTab === 'basic' && (
                    <WhatIfSimulator
                        sliders={[
                            { key: 'monthly', label: t('sip.monthlySip'), min: 500, max: 100000, step: 500, prefix: '₹' },
                            { key: 'rate', label: t('sip.expectedReturn'), min: 4, max: 20, step: 0.5, suffix: '%' },
                        ]}
                        currentInputs={{ monthly, rate, years }}
                        calculateResult={(inputs) => {
                            const r = inputs.rate / 12 / 100;
                            const n = inputs.years * 12;
                            return r === 0 ? inputs.monthly * n : Math.round(inputs.monthly * (((Math.pow(1 + r, n) - 1) / r) * (1 + r)));
                        }}
                        resultLabel={t('sip.futureValue')}
                    />
                )}

                {/* ── Cost of Delay ── */}
                {activeTab === 'basic' && costOfDelay.length > 0 && basicResult.futureValue > 0 && (
                    <div className="rounded-3xl border border-amber-500/25 bg-amber-500/5 p-5 mt-4">
                        <div className="flex items-center gap-2 mb-1.5">
                            <div className="p-1.5 bg-amber-500/10 rounded-lg"><TrendingUp size={16} className="text-amber-500" /></div>
                            <span className="text-foreground font-bold text-sm">{t('sip.costOfDelayTitle', 'The Cost of Waiting')}</span>
                        </div>
                        <p className="text-[10px] text-muted-foreground mb-3 leading-relaxed">
                            {t('sip.costOfDelayDesc', 'Same {{monthly}}/month SIP, same end date — started late. The corpus you give up never comes back:', { monthly: formatINR(monthly) })}
                        </p>
                        {/* Up to three across; a card that cannot hold its amount (large text) moves to the next row. */}
                        <div className="flex flex-wrap gap-2">
                            {costOfDelay.map(d => (
                                <div key={d.delayYears} className="flex-1 basis-[30%] p-3 rounded-xl bg-card border border-border/60 text-center">
                                    <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider mb-1">
                                        {t('sip.costOfDelayStart', 'Start {{n}}y late', { n: d.delayYears })}
                                    </p>
                                    <p className="text-sm font-black text-amber-600 dark:text-amber-400">-{formatINR(d.lost)}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                <div className="grid grid-cols-3 gap-3 mb-5 mt-4">
                    <button onClick={handleDownloadPDF} className="flex flex-col items-center gap-1.5 py-3 rounded-2xl bg-card border border-border text-muted-foreground text-[10px] font-medium">
                        <Download size={16} /> {t('sip.pdf')}
                    </button>
                    <button onClick={handleDownloadExcel} className="flex flex-col items-center gap-1.5 py-3 rounded-2xl bg-card border border-border text-muted-foreground text-[10px] font-medium">
                        <Download size={16} /> {t('sip.excel')}
                    </button>
                    <button onClick={async () => {
                        // Goal SIP: the target is the end value and the monthly SIP is what it needs; the other
                        // modes end with the future value. Step-Up names its first monthly amount.
                        const text = activeTab === 'goal'
                            ? `📈 ${t('sip.mySipGoalPlan')}\n\n🎯 ${t('sip.targetAmount')}: ${formatINR(goalTarget)}\n💰 ${t('sip.monthlySipRequired')}: ${formatINR(goalResult.monthlyNeeded)}\n📅 ${t('sip.duration')}: ${goalYears} ${t('sip.years')}\n\n💵 ${t('sip.invested')}: ${formatINR(displayValues.invested)}\n📊 ${t('sip.returns')}: ${formatINR(displayValues.returns)}\n\n${t('sip.calculatedWithFinCalix')}`
                            : `📈 ${t('sip.mySipInvestmentPlan')}\n\n💰 ${activeTab === 'stepup' ? t('sip.initialMonthlySip') : t('sip.monthly')}: ${formatINR(activeTab === 'stepup' ? suInitial : monthly)}\n📅 ${t('sip.duration')}: ${activeTab === 'basic' ? years : suYears} ${t('sip.years')}\n\n✅ ${t('sip.futureValue')}: ${formatINR(displayValues.primary)}\n💵 ${t('sip.invested')}: ${formatINR(displayValues.invested)}\n📊 ${t('sip.returns')}: ${formatINR(displayValues.returns)}\n\n${t('sip.calculatedWithFinCalix')}`;
                        await nativeShare(t('sip.sipPlanFinCalix'), text);
                    }} className="flex flex-col items-center gap-1.5 py-3 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white text-[10px] font-bold">
                        <Share2 size={16} /> {t('sip.share')}
                    </button>
                </div>

                {/* Inflation-adjusted Insight */}
                {activeTab !== 'goal' && (
                    <div className="p-4 rounded-2xl bg-amber-500/5 border border-amber-500/20 mb-5">
                        <div className="flex items-start gap-3">
                            <TrendingUp size={18} className="text-amber-400 flex-shrink-0 mt-0.5" />
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="text-foreground font-bold text-xs">{t('sip.inflationAdjustedValue')}</h3>
                                    <label className="flex items-center gap-1.5 bg-card border border-border px-2 py-1 rounded-lg">
                                        <span className="text-[10px] text-muted-foreground font-bold">{t('sip.inflationRate')}</span>
                                        <input type="number" inputMode="decimal" min={0} max={20} step={0.1} aria-label={t('sip.inflationRate')}
                                            className="w-10 bg-transparent text-xs font-bold text-foreground outline-none p-0 text-center"
                                            value={inflation} onChange={e => setInflation(Math.max(0, Math.min(20, Number(e.target.value) || 0)))} />
                                    </label>
                                </div>
                                <p className="text-muted-foreground text-[11px] mt-1 break-words">{t('sip.assumingInflation', { inflation, amount: formatINR(displayValues.primary), years: activeTab === 'basic' ? years : suYears })}</p>
                                <p className="text-amber-700 dark:text-amber-400 font-bold text-sm mt-1">{formatINR(Math.round(displayValues.primary / Math.pow(1 + inflation / 100, activeTab === 'basic' ? years : suYears)))} {t('sip.inTodaysMoney')}</p>
                            </div>
                        </div>
                    </div>
                )}

                {/* Shareable Card */}
                <ShareableCard
                    title={activeTab === 'goal' ? t('sip.mySipGoalPlan') : t('sip.mySipInvestment')}
                    // Goal SIP: the card leads with the target; the monthly SIP it needs is the subtitle.
                    highlight={formatINR(activeTab === 'goal' ? goalTarget : displayValues.primary)}
                    subtitle={activeTab === 'goal'
                        ? t('sip.goalShareSubtitle', { amount: formatINR(goalResult.monthlyNeeded), years: goalYears })
                        : `${activeTab === 'basic' ? years : suYears} ${t('sip.yearSipPlan')}`}
                    details={[
                        { label: t('sip.totalInvested'), value: formatINR(displayValues.invested) },
                        { label: t('sip.returns'), value: formatINR(displayValues.returns) },
                        { label: t('sip.type'), value: activeTab === 'basic' ? t('sip.basicSip') : activeTab === 'stepup' ? t('sip.stepUpSip') : t('sip.goalSip') },
                        // How many times the money put in the end value is (the target in Goal SIP).
                        { label: t('sip.multiplier'), value: displayValues.invested > 0 ? `${((activeTab === 'goal' ? goalTarget : displayValues.primary) / displayValues.invested).toFixed(2)}x` : '–' },
                    ]}
                    gradient="from-blue-600 via-indigo-500 to-purple-600"
                />

                <CalculatorInfoModal
                    isOpen={showInfo}
                    onClose={() => setShowInfo(false)}
                    calculatorTitle={t('sip.sipCalculator')}
                    infoKey="calcInfo.sipDesc"
                />
                {/* The start date is entered once, in the card under the duration; this is the full view. */}
                <TrackerFullSection active={!!sipStatus} kind="investment">
                {sipStatus && (
                    <div className="mb-5">
                        <LiveStatusCard
                            calculatorType="SIP"
                            // The SIP on screen (the goal's monthly SIP in Goal SIP; the step-up in Step-Up SIP).
                            profileData={{ monthlySip: trackerSip.monthlySip, annualReturn: trackerSip.annualReturn, ...(trackerSip.stepUpPct ? { stepUpPct: trackerSip.stepUpPct } : {}), startDate: sipStartDate, targetAmount: activeTab === 'goal' ? goalTarget : undefined }}
                            title={t('sip.liveInvestmentStatus')}
                            subtitle={`${activeTab === 'basic' ? t('sip.basicSip') : activeTab === 'stepup' ? t('sip.stepUpSip') : t('sip.goalSip')}`}
                            startDate={sipStartDate}
                            // Invested blue, returns green (the chart pair); today's value in the text colour.
                            metrics={[
                                { label: t('sip.totalInvested'), value: formatINR(sipStatus.totalInvested), color: 'blue' },
                                { label: t('sip.valueTodayAt', { rate: trackerSip.annualReturn }), value: formatINR(sipStatus.currentValue) },
                                { label: t('sip.returns'), value: formatINR(sipStatus.wealthGained), subValue: `${sipStatus.returnPercent.toFixed(1)}% ${t('sip.return')}`, color: sipStatus.wealthGained >= 0 ? 'green' : 'red' },
                            ]}
                            progressPercent={sipStatus.progressToGoal}
                            progressLabel={activeTab === 'goal' && sipStatus.progressToGoal > 0 ? `${sipStatus.progressToGoal.toFixed(1)}% ${t('sip.towardsGoalOf')} ${formatINR(goalTarget)}` : undefined}
                            insightText={sipStatus.totalInvested > 0 ? t('sip.compoundingInsight', { invested: formatINR(sipStatus.totalInvested), currentValue: formatINR(sipStatus.currentValue), wealthGained: formatINR(sipStatus.wealthGained) }) : undefined}
                        />
                    </div>
                )}
                </TrackerFullSection>
            </div>


            <DisclaimerComponent module="sip" />
        </div>
    );
}
