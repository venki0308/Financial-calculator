import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChevronDown, ChevronUp, Info, Save, Check, Target, TrendingUp, ShieldAlert, FileText, ChevronLeft, ChevronRight, Activity, BrainCircuit, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatINR } from '../utils/calculations';
import { exportToPDF, exportToExcel, type ExportConfig } from '../utils/exportReport';
import { lightColors } from '../theme/colors';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { useLiveStatusStore } from '../store/useLiveStatusStore';
import DateInput from '../components/DateInput';
import LiveInvestmentTracker from '../components/LiveInvestmentTracker';
import DisclaimerComponent from '../components/DisclaimerComponent';
import SaveNameDialog from '../components/SaveNameDialog';
import PostTaxBanner from '../components/PostTaxBanner';
import { useHistoryTracker } from '../hooks/useHistoryTracker';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

const fmtINR = (v: number) => formatINR(Math.round(v));

export default function LumpsumCalculator() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { addSaved, removeSaved } = useCalculatorStore();
    const addProfile = useLiveStatusStore(s => s.addProfile);
    const removeProfile = useLiveStatusStore(s => s.removeProfile);


    // Base Inputs
    const [principal, setPrincipal] = useState(100000);
    const [rate, setRate] = useState(12);
    const [years, setYears] = useState(10);
    const [inflation, setInflation] = useState(5); // RBI FY 2025-26 CPI ~4.8%

    // Goal Matching
    const [targetAmount, setTargetAmount] = useState(500000);

    // Simulators
    const [simPrincipal, setSimPrincipal] = useState(principal);
    const [simRate, setSimRate] = useState(rate);
    const [simYears, setSimYears] = useState(years);
    useEffect(() => { setSimPrincipal(principal); setSimRate(rate); setSimYears(years); }, [principal, rate, years]);

    // UI States
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [showWhatIf, setShowWhatIf] = useState(false);
    const [showGoal, setShowGoal] = useState(false);
    const [showTable, setShowTable] = useState(false);
    const [saved, setSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [investmentDate, setInvestmentDate] = useState('');
    const [showNameDialog, setShowNameDialog] = useState(false);
    const [page, setPage] = useState(1);

    // 1. CORE CALCULATION
    const result = useMemo(() => {
        const rDecimal = rate / 100;
        const iDecimal = inflation / 100;
        
        const fv = principal * Math.pow(1 + rDecimal, years);
        // No amount: no multiple (0 ÷ 0); shown as a dash.
        const wealthRatio = principal > 0 ? fv / principal : NaN;
        
        const cagr = rate; // Fixed lumpsum assumption
        const realRate = ((1 + rDecimal) / (1 + iDecimal)) - 1;
        const realValue = principal * Math.pow(1 + realRate, years);
        const wealthErosion = fv - realValue;

        // Year-by-year table
        const table: { year: number; value: number; gain: number; yearlyGain: number }[] = [];
        let prev = principal;
        for (let y = 1; y <= years; y++) {
            const v = principal * Math.pow(1 + rDecimal, y);
            table.push({ year: y, value: v, gain: v - principal, yearlyGain: v - prev });
            prev = v;
        }

        return { fv, cagr, realRate, realValue, wealthRatio, table, wealthErosion };
    }, [principal, rate, years, inflation]);

    // Every input, as history and Save store it and as reopening a saved item (?saved=<id>) puts it back.
    const savedInputs = useMemo(() => ({ principal, rate, years, inflation, targetAmount }), [principal, rate, years, inflation, targetAmount]);
    const savedLabels = { primary: 'lumpsum.maturityValue', principal: 'lumpsum.totalInvestment', rate: 'lumpsum.returnRate', years: 'lumpsum.timeYears', inflation: 'lumpsum.inflationRate', targetAmount: 'lumpsum.whatIsYourTargetAmount', invested: 'lumpsum.invested', returns: 'lumpsum.wealthGained' };
    useSavedPrefill('lumpsum', (v) => {
        setPrincipal(savedNumber(v.principal, principal)); setRate(savedNumber(v.rate, rate)); setYears(savedNumber(v.years, years));
        if (typeof v.inflation === 'number') setInflation(v.inflation);
        if (typeof v.targetAmount === 'number') setTargetAmount(v.targetAmount);
        setSaved(false);
    });
    useHistoryTracker('Lumpsum Calculator', savedInputs, { invested: principal, returns: result.fv - principal }, result.fv, { calculatorId: 'lumpsum', labels: savedLabels });

    // 2. GOAL MATCHING ENGINE
    const goalData = useMemo(() => {
        // The one-time amount that grows to the target in the years entered, at the rate entered.
        const investToday = targetAmount > 0 && rate > -100 ? targetAmount / Math.pow(1 + rate / 100, years) : 0;
        if (targetAmount <= principal) return { requiredYears: 0 as number | null, requiredRate: 0, gap: 0, achievable: true, investToday };
        if (!(principal > 0)) return { requiredYears: null, requiredRate: 0, gap: targetAmount - result.fv, achievable: false, investToday };

        const reqYears = rate > 0 ? Math.log(targetAmount / principal) / Math.log(1 + (rate / 100)) : Infinity;
        const reqRate = years > 0 ? (Math.pow(targetAmount / principal, 1 / years) - 1) * 100 : 0;
        const gap = targetAmount - result.fv;

        return {
            // At 0% (or a loss) the target is never reached: null, shown as "Not reached at this rate".
            requiredYears: Number.isFinite(reqYears) && reqYears > 0 ? reqYears : null,
            requiredRate: Number.isFinite(reqRate) && reqRate > 0 ? reqRate : 0,
            gap,
            achievable: gap <= 0,
            investToday,
        };
    }, [targetAmount, principal, rate, years, result.fv]);

    // 3. SIMULATOR
    const simResult = useMemo(() => {
        return simPrincipal * Math.pow(1 + simRate / 100, simYears);
    }, [simPrincipal, simRate, simYears]);

    // 4. SMART INSIGHTS
    const insight = useMemo(() => {
        if (!(principal > 0)) return { msg: t('lumpsum.enterAmount'), type: 'warn' };
        if (!goalData.achievable && showGoal && targetAmount > 0) {
            // Without a time that reaches the goal (0% or a loss), only the rate part is said.
            return goalData.requiredYears === null
                ? { msg: t('lumpsum.insightGoalShortfallRateOnly', { gap: fmtINR(goalData.gap), rate: goalData.requiredRate.toFixed(1) }), type: 'warn' }
                : { msg: t('lumpsum.insightGoalShortfall', { gap: fmtINR(goalData.gap), years: goalData.requiredYears.toFixed(1), rate: goalData.requiredRate.toFixed(1) }), type: 'warn' };
        }
        if (rate > 0 && result.realRate <= 0) {
            return { msg: t('lumpsum.insightInflationEroding', { inflation, minRate: inflation + 2 }), type: 'warn' };
        }
        if (years >= 15 && rate >= 10) {
            return { msg: t('lumpsum.insightLongTerm'), type: 'success' };
        }
        return { msg: t('lumpsum.insightInflationImpact', { erosion: fmtINR(result.wealthErosion), years }), type: 'info' };
    }, [principal, rate, result.realRate, inflation, years, result.wealthErosion, goalData, showGoal, targetAmount, t]);


    const suggestedName = `Lumpsum — ${formatINR(principal)} × ${years}Y`;

    const handleSave = (customName: string) => {
        const calcId = `lump-${Date.now()}`;
        addSaved({
            id: calcId,
            calculatorId: 'lumpsum',
            calculatorType: 'lumpsum',
            labels: savedLabels,
            inputValues: { ...savedInputs, name: customName },
            resultValues: { primary: result.fv, invested: principal, returns: result.fv - principal },
            timestamp: Date.now(),
        });
        // Also save to live tracker store so it appears in My Loans / Trackers
        addProfile({
            id: calcId,
            name: customName,
            calculatorType: 'Lumpsum',
            profileData: {
                principal,
                rate,
                years,
                inflation,
                maturity: Math.round(result.fv),
                gain: Math.round(result.fv - principal),
                startDate: investmentDate || new Date().toISOString().slice(0, 10),
            },
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
        setSaved(true);
        setLastSavedId(calcId);
    };

    const handleRemove = () => {
        if (lastSavedId) {
            removeSaved(lastSavedId);
            removeProfile(lastSavedId);
            setLastSavedId(null);
            setSaved(false);
        }
    };

    const handleDownloadPDF = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const config: ExportConfig = {
            title: 'Lumpsum Calculator Report',
            inputs: [
                { label: 'Investment Amount', value: `₹${principal.toLocaleString('en-IN')}` },
                { label: 'Expected Return Rate', value: `${rate}% p.a.` },
                { label: 'Investment Period', value: `${years} years` },
                { label: 'Inflation Rate', value: `${inflation}% p.a.` },
            ],
            results: [
                { label: 'Maturity Value', value: `₹${Math.round(result.fv).toLocaleString('en-IN')}` },
                { label: 'Wealth Gained', value: `₹${Math.round(result.fv - principal).toLocaleString('en-IN')}` },
                { label: 'Wealth Multiplier', value: Number.isFinite(result.wealthRatio) ? `${result.wealthRatio.toFixed(2)}x` : '-' },
                { label: 'Effective CAGR', value: `${result.cagr.toFixed(2)}%` },
                { label: 'Real Maturity Value', value: `₹${Math.round(result.realValue).toLocaleString('en-IN')}` },
            ],
            chart: {
                type: 'pie',
                segments: [
                    { label: 'Principal Invested', value: principal, color: lightColors.chartPrincipal },
                    { label: 'Wealth Gained', value: result.fv - principal, color: lightColors.chartReturns },
                ],
            },
            projectionTitle: 'Yearly Growth Schedule',
            projectionColumns: ['Year', 'Opening Value', 'Yearly Growth', 'Closing Value'],
            projectionRows: result.table.map((r: any) => [
                `Year ${r.year}`,
                `₹${Math.round(r.value - r.yearlyGain).toLocaleString('en-IN')}`,
                `₹${Math.round(r.yearlyGain).toLocaleString('en-IN')}`,
                `₹${Math.round(r.value).toLocaleString('en-IN')}`,
            ]),
            filename: `FinCalix_Lumpsum_Report_${tag}`,
        };
        await exportToPDF(config);
    };

    const handleDownloadExcel = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        const config: ExportConfig = {
            title: 'Lumpsum Calculator Report',
            inputs: [
                { label: 'Investment Amount', value: `₹${principal.toLocaleString('en-IN')}` },
                { label: 'Expected Return Rate', value: `${rate}% p.a.` },
                { label: 'Investment Period', value: `${years} years` },
            ],
            results: [
                { label: 'Maturity Value', value: `₹${Math.round(result.fv).toLocaleString('en-IN')}` },
                { label: 'Wealth Gained', value: `₹${Math.round(result.fv - principal).toLocaleString('en-IN')}` },
                { label: 'CAGR', value: `${result.cagr.toFixed(2)}%` },
            ],
            projectionTitle: 'Yearly Growth Schedule',
            projectionColumns: ['Year', 'Yearly Growth', 'Cumulative Gain', 'Closing Value'],
            projectionRows: result.table.map((r: any) => [r.year, Math.round(r.yearlyGain), Math.round(r.gain), Math.round(r.value)]),
            filename: `FinCalix_Lumpsum_Report_${tag}`,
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
                        <h1 className="text-lg font-bold text-foreground leading-tight">{t('lumpsum.title')}</h1>
                        <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">{t('lumpsum.subtitle')}</p>
                    </div>
                </div>
            </div>

            <div className="px-4 pt-5 space-y-5">
                {/* 1. CORE INPUTS */}
                <div className="space-y-4">
                    <div>
                        <label className="text-muted-foreground text-[10px] uppercase font-bold mb-1.5 block">{t('lumpsum.totalInvestment')}</label>
                        <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">₹</span>
                            <input type="number" min={0} value={principal} onChange={e => setPrincipal(Math.max(0, Number(e.target.value) || 0))} className={inputCls + " pl-7"} />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="text-muted-foreground text-[10px] uppercase font-bold mb-1.5 block">{t('lumpsum.returnRate')}</label>
                            <input type="number" step="0.1" value={rate} onChange={e => setRate(Number(e.target.value)||0)} className={inputCls} />
                        </div>
                        <div>
                            <label className="text-muted-foreground text-[10px] uppercase font-bold mb-1.5 block">{t('lumpsum.timeYears')}</label>
                            <input type="number" min={0} value={years} onChange={e => setYears(Math.max(0, Number(e.target.value) || 0))} className={inputCls} />
                        </div>
                    </div>
                </div>

                {/* 2. RESULTS HERO */}
                <motion.div layout className="p-6 rounded-3xl bg-card border border-border shadow-sm">
                    <div className="flex justify-between items-start mb-4">
                        <p className="text-muted-foreground text-[11px] uppercase tracking-wider font-bold">{t('lumpsum.maturityValue')}</p>
                        {/* No risk badge (owner, 29 Nov 2026, G3-13): it only restated the return the user typed. */}
                    </div>
                    
                    <p className="text-5xl font-black text-brand-blue tracking-tighter mb-5">
                        {fmtINR(result.fv)}
                    </p>
                    
                    <div className="grid grid-cols-2 gap-3">
                        <div className="p-3.5 rounded-2xl bg-background border border-border/50">
                            <p className="text-muted-foreground text-[10px] uppercase font-bold mb-0.5">{t('lumpsum.invested')}</p>
                            <p className="text-foreground font-black text-sm">{fmtINR(principal)}</p>
                        </div>
                        {/* A loss (a negative rate) is a loss, in the danger colour; a gain in the gain colour. */}
                        {result.fv < principal ? (
                            <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/20">
                                <p className="text-[10px] uppercase font-bold mb-0.5" style={{ color: 'var(--danger-text)' }}>{t('lumpsum.loss')}</p>
                                <p className="font-black text-sm" style={{ color: 'var(--danger-text)' }}>{fmtINR(result.fv - principal)}</p>
                            </div>
                        ) : (
                            <div className="p-3.5 rounded-2xl bg-brand-green/10 border border-brand-green/20">
                                <p className="text-brand-green text-[10px] uppercase font-bold mb-0.5">{t('lumpsum.wealthGained')}</p>
                                <p className="text-brand-green font-black text-sm">{fmtINR(result.fv - principal)}</p>
                            </div>
                        )}
                    </div>
                    {!(principal > 0) && <p className="text-xs font-bold mt-3" style={{ color: 'var(--warning-text)' }} role="status">{t('lumpsum.enterAmount')}</p>}
                </motion.div>

                {/* After-tax preview — collapsible. Shows equity LTCG @ 12.5%
                    above ₹1.25L by default, with a debt-fund slab toggle. */}
                <PostTaxBanner invested={principal} grossMaturity={result.fv} fmt={fmtINR} />

                {/* SMART INSIGHT (Dynamic) */}
                <div className={`p-4 rounded-2xl border flex items-start gap-3 ${insight.type === 'warn' ? 'bg-amber-500/10 border-amber-500/30' : insight.type === 'success' ? 'bg-brand-green/10 border-brand-green/30' : 'bg-brand-blue/10 border-brand-blue/30'}`}>
                    <BrainCircuit size={18} className={`shrink-0 mt-0.5 ${insight.type === 'warn' ? 'text-amber-500' : insight.type === 'success' ? 'text-brand-green' : 'text-brand-blue'}`} />
                    <div>
                        <p className={`text-[10px] font-black uppercase tracking-wider mb-1 ${insight.type === 'warn' ? 'text-amber-800 dark:text-amber-400' : insight.type === 'success' ? 'text-brand-green' : 'text-brand-blue'}`}>{t('lumpsum.smartInsight')}</p>
                        <p className={`text-xs font-medium leading-relaxed ${insight.type === 'warn' ? 'text-amber-800 dark:text-amber-400' : insight.type === 'success' ? 'text-emerald-700 dark:text-emerald-400' : 'text-blue-700 dark:text-blue-300'}`}>{insight.msg}</p>
                    </div>
                </div>

                {/* INVESTMENT START DATE — feeds the My Loans / Trackers card */}
                {!saved && (
                    <div className="p-4 rounded-2xl border border-border bg-card">
                        <label className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground mb-2 block">
                            {t('common.investmentDate', 'Investment Date (optional)')}
                        </label>
                        <DateInput
                            value={investmentDate}
                            onChange={setInvestmentDate}
                            max={new Date().toISOString().slice(0, 10)}
                            className="w-full px-4 py-3 rounded-xl bg-background border border-border text-sm text-foreground"
                        />
                        <p className="text-[10px] text-muted-foreground mt-1.5">
                            {t('saveUi.investDateHint')}
                        </p>
                    </div>
                )}

                {/* LIVE INVESTMENT TRACKER — appears the moment user picks a date */}
                {investmentDate && (
                    <LiveInvestmentTracker
                        mode="lumpsum"
                        startDate={investmentDate}
                        totalYears={years}
                        rate={rate}
                        principal={principal}
                        projectedMaturity={result.fv}
                        label={t('lumpsum.liveTracker', 'Live Lumpsum Tracker')}
                    />
                )}

                {/* SAVE BUTTON */}
                {saved ? (
                    <div className="flex gap-2">
                        <div className="flex-1 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                            <Check size={16} /> {t('common.saved')}
                        </div>
                        <button onClick={() => navigate('/my-loans')}
                            className="px-4 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-brand-blue/10 text-brand-blue border border-brand-blue/20 transition-all active:scale-95">
                            {t('common.viewInMyLoans', 'View')}
                        </button>
                        <button onClick={handleRemove} aria-label={t('saved.remove')}
                            className="px-4 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-red-500/10 text-red-500 border border-red-500/20 transition-all active:scale-95">
                            <Trash2 size={16} />
                        </button>
                    </div>
                ) : (
                    <button onClick={() => setShowNameDialog(true)} className="w-full py-3.5 rounded-2xl bg-brand-blue text-white font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-95 shadow-lg shadow-brand-blue/20">
                        <Save size={18} /> {t('lumpsum.saveCalculation')}
                    </button>
                )}

                <SaveNameDialog
                    open={showNameDialog}
                    onClose={() => setShowNameDialog(false)}
                    onConfirm={(name) => handleSave(name)}
                    defaultName={suggestedName}
                />



                {/* 3. ADVANCED DETAILS */}
                <div className="rounded-3xl border border-border bg-card overflow-hidden">
                    <button onClick={() => setShowAdvanced(p => !p)} className="w-full flex items-center justify-between p-5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-brand-blue/10 rounded-lg text-brand-blue"><Activity size={16} /></div>
                            <span className="text-foreground font-bold text-sm">{t('lumpsum.advancedDetails')}</span>
                        </div>
                        {showAdvanced ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>

                    <AnimatePresence>
                        {showAdvanced && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                <div className="px-5 pb-5 space-y-5">
                                    <div className="h-px bg-border w-full -mt-2" />

                                    {/* CAGR & Multiplier */}
                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="p-4 rounded-2xl bg-background border border-border text-center">
                                            <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-0.5">{t('lumpsum.cagr')}</p>
                                            <p className="text-brand-blue font-black text-xl mb-1">{result.cagr.toFixed(2)}%</p>
                                            <p className="text-muted-foreground text-[9px] leading-tight px-1">{t('lumpsum.effectiveAnnualGrowthRate')}</p>
                                        </div>
                                        <div className="p-4 rounded-2xl bg-background border border-border text-center">
                                            <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider mb-0.5">{t('lumpsum.wealthMultiplier')}</p>
                                            <p className="text-brand-green font-black text-xl mb-1">{Number.isFinite(result.wealthRatio) ? `${result.wealthRatio.toFixed(1)}x` : '–'}</p>
                                            <p className="text-muted-foreground text-[9px] leading-tight px-1">{Number.isFinite(result.wealthRatio) ? t('lumpsum.moneyGrewTimes', { times: result.wealthRatio.toFixed(1) }) : t('lumpsum.enterAmount')}</p>
                                        </div>
                                    </div>

                                    {/* Inflation Adjusted Return */}
                                    <div className="bg-gradient-to-br from-background to-muted p-4 rounded-2xl border border-border space-y-3">
                                        <div className="flex justify-between items-center">
                                            <p className="text-foreground text-xs font-bold flex items-center gap-1.5"><ShieldAlert size={14} className="text-amber-500"/> {t('lumpsum.inflationImpact')}</p>
                                            <div className="flex items-center gap-1.5 bg-card border border-border px-2 py-1 rounded-lg">
                                                <span className="text-[10px] text-muted-foreground font-bold uppercase">{t('lumpsum.rate')}</span>
                                                <input type="number" inputMode="decimal" min={0} max={20} step={0.1} aria-label={t('lumpsum.inflationRate')} className="w-10 bg-transparent text-xs font-bold text-foreground outline-none p-0 text-center" value={inflation} onChange={e => setInflation(Math.max(0, Math.min(20, Number(e.target.value) || 0)))} />
                                                <span className="text-[10px] text-muted-foreground font-bold">%</span>
                                            </div>
                                        </div>
                                        
                                        <div className="p-3 rounded-xl bg-card border border-border/50 grid grid-cols-2 gap-2 mt-2">
                                            <div>
                                                <p className="text-muted-foreground text-[9px] uppercase font-bold mb-0.5">{t('lumpsum.realReturnRate')}</p>
                                                <p className={`font-black text-sm ${result.realRate > 0 ? 'text-brand-green' : 'text-red-500'}`}>{(result.realRate * 100).toFixed(2)}%</p>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-muted-foreground text-[9px] uppercase font-bold mb-0.5">{t('lumpsum.realPurchasingPower')}</p>
                                                <p className="font-bold text-sm text-foreground">{fmtINR(result.realValue)}</p>
                                            </div>
                                        </div>
                                        
                                        {result.wealthErosion > 0 && (
                                            <p className="text-muted-foreground text-[10px] text-center italic mt-1 pb-1">
                                                {t('lumpsum.wealthErosionDueToInflation')}: <span className="text-amber-500 font-bold">-{fmtINR(result.wealthErosion)}</span>
                                            </p>
                                        )}
                                    </div>

                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>


                {/* 4. GOAL MATCHING (POWER FEATURE) */}
                <div className="rounded-3xl border border-border bg-card overflow-hidden">
                    <button onClick={() => setShowGoal(p => !p)} className="w-full flex items-center justify-between p-5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-emerald-500/10 rounded-lg text-emerald-500"><Target size={16} /></div>
                            <span className="text-foreground font-bold text-sm">{t('lumpsum.targetGoalMatcher')}</span>
                        </div>
                        {showGoal ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>

                    <AnimatePresence>
                        {showGoal && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                <div className="px-5 pb-5 space-y-4">
                                    <div className="h-px bg-border w-full -mt-2" />
                                    
                                    <div>
                                        <label className="text-muted-foreground text-[10px] uppercase font-bold mb-1.5 block">{t('lumpsum.whatIsYourTargetAmount')}</label>
                                        <div className="relative">
                                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">₹</span>
                                            <input type="number" value={targetAmount} onChange={e => setTargetAmount(Number(e.target.value)||0)} className={inputCls + " pl-7 border-emerald-500/30 focus:border-emerald-500 focus:ring-emerald-500/20"} />
                                        </div>
                                    </div>

                                    <div className={`p-4 rounded-2xl border ${goalData.achievable ? 'bg-brand-green/10 border-brand-green/30' : 'bg-background border-border'}`}>
                                        {goalData.achievable ? (
                                            <div className="text-center py-2">
                                                <p className="text-brand-green tracking-tight font-black text-lg mb-1">{t('lumpsum.goalReached')}</p>
                                                <p className="text-brand-green text-[11px] font-bold">{t('lumpsum.maturityExceedsTarget', { maturity: fmtINR(result.fv) })}</p>
                                            </div>
                                        ) : (
                                            <div className="space-y-3">
                                                <p className="text-amber-500 text-[10px] font-black uppercase tracking-wider text-center">{t('lumpsum.shortfall')}: {fmtINR(goalData.gap)}</p>
                                                <div className="grid grid-cols-2 gap-2">
                                                    <div className="bg-card border border-border/50 p-2.5 rounded-xl text-center">
                                                        <p className="text-muted-foreground text-[9px] uppercase font-bold mb-0.5">{t('lumpsum.requiredTime')}</p>
                                                        {goalData.requiredYears === null
                                                            ? <p className="text-foreground font-bold text-xs break-words">{t('lumpsum.notReachedAtRate')}</p>
                                                            : <p className="text-foreground font-black text-sm">{goalData.requiredYears.toFixed(1)} <span className="text-[10px] font-bold">{t('lumpsum.yrs')}</span></p>}
                                                    </div>
                                                    <div className="bg-card border border-border/50 p-2.5 rounded-xl text-center">
                                                        <p className="text-muted-foreground text-[9px] uppercase font-bold mb-0.5">{t('lumpsum.requiredRate')}</p>
                                                        <p className="text-foreground font-black text-sm">{goalData.requiredRate.toFixed(1)} <span className="text-[10px] font-bold">{t('lumpsum.percentPA')}</span></p>
                                                    </div>
                                                </div>
                                                {/* The one-time amount that reaches the target in the same years at the same rate. */}
                                                {goalData.investToday > 0 && rate > 0 && (
                                                    <div className="bg-card border border-border/50 p-2.5 rounded-xl text-center">
                                                        <p className="text-muted-foreground text-[9px] uppercase font-bold mb-0.5">{t('lumpsum.orInvestToday')}</p>
                                                        <p className="text-foreground font-black text-sm">{fmtINR(goalData.investToday)}</p>
                                                        <p className="text-muted-foreground text-[10px] mt-0.5 break-words">{t('lumpsum.orInvestTodayNote', { years, rate })}</p>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>


                {/* 5. WHAT-IF SIMULATOR */}
                <div className="rounded-3xl border border-border bg-card overflow-hidden">
                    <button onClick={() => setShowWhatIf(p => !p)} className="w-full flex items-center justify-between p-5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-rose-500/10 rounded-lg text-rose-500"><TrendingUp size={16} /></div>
                            <span className="text-foreground font-bold text-sm">{t('lumpsum.whatIfSimulator')}</span>
                        </div>
                        {showWhatIf ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>

                    <AnimatePresence>
                        {showWhatIf && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                <div className="px-5 pb-5 space-y-6">
                                    <div className="h-px bg-border w-full -mt-2" />
                                    
                                    <div>
                                        <div className="flex justify-between items-center mb-3">
                                            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{t('lumpsum.investedAmount')}</span>
                                            <span className="text-sm font-black text-blue-500">{fmtINR(simPrincipal)}</span>
                                        </div>
                                        <input type="range" min={1000} max={principal * 3} step={5000} value={simPrincipal} onChange={e => setSimPrincipal(Number(e.target.value))} className="w-full h-12 -my-4 appearance-none cursor-pointer bg-transparent bg-no-repeat bg-center bg-[length:100%_6px] bg-[linear-gradient(var(--border),var(--border))] accent-blue-500" />
                                    </div>

                                    <div>
                                        <div className="flex justify-between items-center mb-3">
                                            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{t('lumpsum.expectedReturn')}</span>
                                            <span className="text-sm font-black text-emerald-500">{simRate}%</span>
                                        </div>
                                        <input type="range" min={1} max={30} step={0.5} value={simRate} onChange={e => setSimRate(Number(e.target.value))} className="w-full h-12 -my-4 appearance-none cursor-pointer bg-transparent bg-no-repeat bg-center bg-[length:100%_6px] bg-[linear-gradient(var(--border),var(--border))] accent-emerald-500" />
                                    </div>

                                    <div>
                                        <div className="flex justify-between items-center mb-3">
                                            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{t('lumpsum.timePeriod')}</span>
                                            <span className="text-sm font-black text-rose-500">{simYears} {t('lumpsum.yrs')}</span>
                                        </div>
                                        <input type="range" min={1} max={40} step={1} value={simYears} onChange={e => setSimYears(Number(e.target.value))} className="w-full h-12 -my-4 appearance-none cursor-pointer bg-transparent bg-no-repeat bg-center bg-[length:100%_6px] bg-[linear-gradient(var(--border),var(--border))] accent-rose-500" />
                                    </div>

                                    <div className="p-4 rounded-2xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-600 text-center">
                                        <p className="text-slate-500 dark:text-slate-400 text-xs uppercase font-bold tracking-wider mb-1">{t('lumpsum.simulatedValue')}</p>
                                        <p className="font-black text-2xl text-foreground mb-1">{fmtINR(simResult)}</p>
                                        <p className="text-emerald-600 dark:text-brand-green text-xs font-bold">+ {fmtINR(simResult - simPrincipal)} {t('lumpsum.totalGain')}</p>
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>


                {/* 6. YEAR-BY-YEAR GROWTH TABLE */}
                <div className="rounded-3xl border border-border bg-card overflow-hidden mb-6">
                    <button onClick={() => setShowTable(p => !p)} className="w-full flex items-center justify-between p-5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-indigo-500/10 rounded-lg text-indigo-500"><FileText size={16} /></div>
                            <span className="text-foreground font-bold text-sm">{t('lumpsum.yearWiseTimeline')}</span>
                        </div>
                        {showTable ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>

                    <AnimatePresence>
                        {showTable && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                <div className="px-5 pb-5 pt-1">
                                    <div className="rounded-2xl overflow-hidden border border-border mt-2">
                                        <div className="grid grid-cols-3 bg-muted px-3 py-2.5">
                                            {[t('lumpsum.year'), t('lumpsum.totalValue'), t('lumpsum.gain')].map(h => (<p key={h} className="text-muted-foreground text-[10px] font-black uppercase tracking-wider">{h}</p>))}
                                        </div>
                                        <div className="divide-y divide-border/50">
                                            {result.table.slice((page - 1) * 10, page * 10).map((row) => (
                                                <div key={row.year} className="grid grid-cols-3 px-3 py-3 bg-background items-center">
                                                    <p className="text-foreground text-xs font-bold">{t('lumpsum.yr')} {row.year}</p>
                                                    <p className="text-foreground text-xs font-bold font-mono">{fmtINR(row.value)}</p>
                                                    <div className="flex flex-col">
                                                        <p className="text-brand-green text-xs font-bold font-mono">+{fmtINR(row.gain)}</p>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                        
                                        {/* Pagination */}
                                        {result.table.length > 10 && (
                                            <div className="bg-muted px-3 py-2.5 flex justify-between items-center border-t border-border">
                                                <button disabled={page === 1} onClick={() => setPage(p => p - 1)} aria-label={t('common.previousPage')} className="p-1.5 rounded bg-background border border-border disabled:opacity-50 text-foreground transition-opacity">
                                                    <ChevronLeft size={14} />
                                                </button>
                                                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{t('lumpsum.page')} {page} {t('lumpsum.of')} {Math.ceil(result.table.length / 10)}</p>
                                                <button disabled={page === Math.ceil(result.table.length / 10)} onClick={() => setPage(p => p + 1)} aria-label={t('common.nextPage')} className="p-1.5 rounded bg-background border border-border disabled:opacity-50 text-foreground transition-opacity">
                                                    <ChevronRight size={14} />
                                                </button>
                                            </div>
                                        )}
                                    </div>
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
                        <FileText size={20} /> {t('lumpsum.exportReport')}
                    </button>
                    <button
                        onClick={handleDownloadExcel}
                        className="flex flex-col items-center justify-center gap-1.5 py-4 rounded-2xl bg-brand-green/5 border border-brand-green/20 text-brand-green font-bold text-xs transition-colors hover:bg-brand-green/10 active:scale-95"
                    >
                        <FileText size={20} /> {t('lumpsum.excelData')}
                    </button>
                </div>
            </div>

            <DisclaimerComponent module="lumpsum" />
        </div>
    );
}
