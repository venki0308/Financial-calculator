import { useState, useMemo, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Home, GraduationCap, Car, Umbrella, Target, TrendingUp, FileText, Save, Check, Trash2 } from 'lucide-react';
import { motion } from 'framer-motion';
import NumberInput from '../components/NumberInput';
import TrackerStartCard, { TrackerFullSection } from '../components/TrackerStartCard';
import LiveStatusCard from '../components/LiveStatusCard';
import SaveNameDialog from '../components/SaveNameDialog';
import DisclaimerComponent from '../components/DisclaimerComponent';

import { formatINR } from '../utils/calculations';
import { calculateSipStatus, type SipStatusInput } from '../utils/investmentStatusEngine';
import { exportToPDF, exportToExcel, type ExportConfig, dateTag } from '../utils/exportReport';
import { lightColors } from '../theme/colors';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { useLiveStatusStore } from '../store/useLiveStatusStore';
import { todayStr } from '../utils/dateUtils';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

interface GoalPreset {
    id: string;
    labelKey: string;
    icon: React.ElementType;
    gradient: string;
    defaultTarget: number;
    defaultYears: number;
    descriptionKey: string;
}

const goalPresets: GoalPreset[] = [
    { id: 'house', labelKey: 'goalPlanner.presetHouse', icon: Home, gradient: 'from-emerald-500 to-teal-600', defaultTarget: 5000000, defaultYears: 10, descriptionKey: 'goalPlanner.presetHouseDesc' },
    { id: 'education', labelKey: 'goalPlanner.presetEducation', icon: GraduationCap, gradient: 'from-blue-500 to-indigo-600', defaultTarget: 2000000, defaultYears: 15, descriptionKey: 'goalPlanner.presetEducationDesc' },
    { id: 'retirement', labelKey: 'goalPlanner.presetRetirement', icon: Umbrella, gradient: 'from-purple-500 to-violet-600', defaultTarget: 10000000, defaultYears: 25, descriptionKey: 'goalPlanner.presetRetirementDesc' },
    { id: 'car', labelKey: 'goalPlanner.presetCar', icon: Car, gradient: 'from-amber-500 to-orange-600', defaultTarget: 1000000, defaultYears: 3, descriptionKey: 'goalPlanner.presetCarDesc' },
    { id: 'custom', labelKey: 'goalPlanner.presetCustom', icon: Target, gradient: 'from-pink-500 to-rose-600', defaultTarget: 2000000, defaultYears: 5, descriptionKey: 'goalPlanner.presetCustomDesc' },
];

export default function GoalPlanner() {
    const navigate = useNavigate();
    const { t } = useTranslation();
    const { addSaved, removeSaved, addHistory, savedCalculations } = useCalculatorStore();
    const addProfile = useLiveStatusStore(s => s.addProfile);
    const removeProfile = useLiveStatusStore(s => s.removeProfile);

    const [selectedGoal, setSelectedGoal] = useState<GoalPreset | null>(null);
    const [currentCost, setCurrentCost] = useState(5000000);
    const [inflationRate, setInflationRate] = useState(5); // RBI FY 2025-26 CPI ~4.8%
    const [targetYears, setTargetYears] = useState(10);
    const [expectedReturn, setExpectedReturn] = useState(12);
    const [currentSavings, setCurrentSavings] = useState(0);
    const [goalStartDate, setGoalStartDate] = useState('');
    const [saved, setSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [showNameDialog, setShowNameDialog] = useState(false);

    // The inputs as they were when the goal was opened: history records a calculation only once the
    // user has changed something (opening a goal with its defaults is not a calculation).
    const openedInputs = useRef<string>('');

    const handleSelectGoal = (goal: GoalPreset) => {
        setSelectedGoal(goal);
        setCurrentCost(goal.defaultTarget);
        setTargetYears(goal.defaultYears);
        setCurrentSavings(0);
        setSaved(false);
        openedInputs.current = JSON.stringify({ mode: goal.id, currentCost: goal.defaultTarget, currentSavings: 0, targetYears: goal.defaultYears, inflationRate, expectedReturn });
    };

    // No "Goal Reached" notification from here: the planner is a what-if while the user types, not a
    // saved goal, and today's cost is not the target the screen works out (meaning audit X-09).

    const result = useMemo(() => {
        const targetFV = currentCost * Math.pow(1 + (inflationRate / 100), targetYears);
        // Existing savings keep compounding at the expected return until the
        // goal date — subtract their FUTURE value from the goal, not their
        // face value (otherwise the recommended SIP is heavily overstated).
        // Monthly compounding — consistent with the SIP factor below and the year-wise projection
        const savingsFV = currentSavings * Math.pow(1 + expectedReturn / 100 / 12, targetYears * 12);
        const remaining = Math.max(0, targetFV - savingsFV);
        const r = expectedReturn / 12 / 100;
        const n = targetYears * 12;
        const realRate = ((1 + expectedReturn / 100) / (1 + inflationRate / 100)) - 1;

        if (r === 0 || n === 0) return { monthlySIP: remaining / Math.max(n, 1), totalInvested: remaining, wealthGained: 0, futureValue: remaining, targetFV, realRate, savingsFV };
        
        // Reverse SIP formula: monthlySIP = FV * r / ((1+r)^n - 1) / (1+r)
        const sipFactor = (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
        const monthlySIP = remaining / sipFactor;
        const totalInvested = monthlySIP * n;
        
        return {
            monthlySIP,
            totalInvested,
            wealthGained: remaining - totalInvested, // interest earned = FV - principal invested
            futureValue: remaining,
            targetFV,
            realRate,
            savingsFV,
        };
    }, [currentCost, targetYears, expectedReturn, currentSavings, inflationRate]);

    // Every input of the goal, with the goal kind as the mode: what history and Save store, and what
    // reopening a saved item (?saved=<id>) puts back.
    const savedInputs = useMemo<Record<string, unknown>>(() => ({
        mode: selectedGoal?.id ?? 'custom', currentCost, currentSavings, targetYears, inflationRate, expectedReturn,
    }), [selectedGoal, currentCost, currentSavings, targetYears, inflationRate, expectedReturn]);
    // How the Saved and History screens name each figure: the same labels as on this screen.
    const savedLabels = {
        primary: 'goalPlanner.monthlySIP', currentCost: 'goalPlanner.currentCost', currentSavings: 'goalPlanner.currentSaving',
        targetYears: 'goalPlanner.targetYears', inflationRate: 'goalPlanner.inflationRate', expectedReturn: 'goalPlanner.expectedReturn',
        targetFV: 'goalPlanner.targetCost', invested: 'goalPlanner.totalToInvest', returns: 'goalPlanner.returnsEarned',
    };
    const savedUnits = { targetYears: 'number', inflationRate: 'pct', expectedReturn: 'pct' } as const;
    const savedResults = { primary: result.monthlySIP, targetFV: result.targetFV, invested: result.totalInvested, returns: result.wealthGained };

    useSavedPrefill('goal-planner', (v) => {
        // Older saves stored the goal kind as goalType and had no mode.
        const kind = typeof v.mode === 'string' ? v.mode : typeof v.goalType === 'string' ? v.goalType : 'custom';
        const preset = goalPresets.find((g) => g.id === kind) ?? goalPresets[goalPresets.length - 1];
        const inputs = {
            mode: preset.id,
            currentCost: savedNumber(v.currentCost, preset.defaultTarget),
            currentSavings: savedNumber(v.currentSavings, 0),
            targetYears: savedNumber(v.targetYears, preset.defaultYears),
            inflationRate: savedNumber(v.inflationRate, inflationRate),
            expectedReturn: savedNumber(v.expectedReturn, expectedReturn),
        };
        setSelectedGoal(preset);
        setCurrentCost(inputs.currentCost); setCurrentSavings(inputs.currentSavings); setTargetYears(inputs.targetYears);
        setInflationRate(inputs.inflationRate); setExpectedReturn(inputs.expectedReturn);
        setSaved(false);
        openedInputs.current = JSON.stringify(inputs);
    });

    useEffect(() => {
        if (!selectedGoal || JSON.stringify(savedInputs) === openedInputs.current) return;
        const timer = setTimeout(() => {
            addHistory({
                id: 'Goal_Planner_hist',
                calculatorId: 'goal-planner',
                calculatorType: 'Goal Planner',
                inputValues: savedInputs,
                resultValues: savedResults,
                labels: savedLabels,
                units: savedUnits,
                timestamp: Date.now(),
            });
        }, 800);
        return () => clearTimeout(timer);
        // savedResults follow from savedInputs
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedInputs, selectedGoal]);

    const isAlreadySaved = useMemo(() => savedCalculations.some((s) =>
        (s.calculatorId === 'goal-planner' || s.calculatorType === 'Goal Planner') && JSON.stringify({ ...s.inputValues, name: undefined }) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);

    const suggestedName = `${selectedGoal ? t(selectedGoal.labelKey) : t('goalPlanner.presetCustom')} ${formatINR(result.targetFV)}`;

    const handleSave = (customName: string) => {
        const calcId = `goal-${Date.now()}`;
        addSaved({
            id: calcId,
            calculatorId: 'goal-planner',
            calculatorType: 'Goal Planner',
            inputValues: { ...savedInputs, name: customName },
            resultValues: savedResults,
            labels: savedLabels,
            units: savedUnits,
            timestamp: Date.now(),
        });
        addProfile({
            id: calcId,
            name: customName,
            calculatorType: 'Goal Planner',
            profileData: {
                monthlySip: result.monthlySIP,
                annualReturn: expectedReturn,
                targetAmount: result.targetFV,
                totalInvestment: result.totalInvested,
                startDate: goalStartDate || new Date().toLocaleDateString('en-CA'), // local date, not UTC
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

    // Year-wise projection data — existing savings compound at the same
    // monthly rate as the SIP (previously added flat, understating growth).
    const projection = useMemo(() => {
        const r = expectedReturn / 12 / 100;
        const data: { year: number; invested: number; value: number }[] = [];
        for (let yr = 1; yr <= targetYears; yr++) {
            const n = yr * 12;
            const invested = result.monthlySIP * n;
            const sipValue = r === 0
                ? invested
                : result.monthlySIP * (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
            const savingsValue = currentSavings * Math.pow(1 + r, n);
            data.push({ year: yr, invested, value: sipValue + savingsValue });
        }
        return data;
    }, [targetYears, expectedReturn, result.monthlySIP, currentSavings]);

    const goalStatus = useMemo(() => {
        if (!goalStartDate || !selectedGoal || result.monthlySIP <= 0) return null;
        return calculateSipStatus({
            monthlySip: result.monthlySIP,
            annualReturn: expectedReturn,
            startDate: goalStartDate,
            targetAmount: result.targetFV,
        });
    }, [goalStartDate, selectedGoal, result.monthlySIP, expectedReturn, result.targetFV]);

    const buildExportConfig = (): ExportConfig => {
        const goalLabel = selectedGoal ? selectedGoal.id.charAt(0).toUpperCase() + selectedGoal.id.slice(1) : 'Custom';
        return {
            title: 'Goal Planner Report',
            subtitle: goalLabel,
            inputs: [
                { label: 'Goal', value: goalLabel },
                { label: 'Current Cost', value: `₹${currentCost.toLocaleString('en-IN')}` },
                { label: 'Current Savings', value: `₹${currentSavings.toLocaleString('en-IN')}` },
                { label: 'Target Years', value: `${targetYears} years` },
                { label: 'Inflation Rate', value: `${inflationRate}% p.a.` },
                { label: 'Expected Return', value: `${expectedReturn}% p.a.` },
            ],
            results: [
                { label: 'Monthly SIP Required', value: `₹${Math.round(result.monthlySIP).toLocaleString('en-IN')}` },
                { label: 'Total Invested', value: `₹${Math.round(result.totalInvested).toLocaleString('en-IN')}` },
                { label: 'Wealth Gained', value: `₹${Math.round(result.wealthGained).toLocaleString('en-IN')}` },
                { label: 'Target Future Value', value: `₹${Math.round(result.targetFV).toLocaleString('en-IN')}` },
                { label: 'Real Rate of Return', value: `${(result.realRate * 100).toFixed(2)}%` },
            ],
            chart: {
                type: 'pie',
                segments: [
                    { label: 'Total Invested', value: result.totalInvested, color: lightColors.chartPrincipal },
                    { label: 'Wealth Gained', value: result.wealthGained, color: lightColors.chartReturns },
                ],
            },
            projectionTitle: 'Year-wise Growth Projection',
            projectionColumns: ['Year', 'Invested', 'Portfolio Value'],
            projectionRows: projection.map(p => [
                `Year ${p.year}`,
                `₹${Math.round(p.invested).toLocaleString('en-IN')}`,
                `₹${Math.round(p.value).toLocaleString('en-IN')}`,
            ]),
            additionalTables: [
                ...(goalStatus ? [{
                    title: `Live Status (as of ${new Date().toLocaleDateString('en-IN')})`,
                    columns: ['Metric', 'Value'],
                    rows: [
                        ['Months Invested', `${goalStatus.sipRunningYears}y ${goalStatus.sipRunningMonths}m`],
                        ['Total Invested', formatINR(goalStatus.totalInvested)],
                        ['Current Value', formatINR(goalStatus.currentValue)],
                        ['Progress to Goal', `${goalStatus.progressToGoal.toFixed(1)}%`],
                        ['Expected Goal Date', goalStatus.expectedGoalDate || 'N/A'],
                        ['Left to reach the target', formatINR(Math.max(0, result.targetFV - goalStatus.currentValue))],
                    ] as Array<Array<string | number>>,
                }] : []),
            ],
            filename: `FinCalix_Goal_Planner_${dateTag()}`,
        };
    };
    const handleDownloadPDF = async () => { await exportToPDF(buildExportConfig()); };
    const handleDownloadExcel = async () => { await exportToExcel(buildExportConfig()); };

    return (
        <div className="min-h-dvh bg-background animate-fade-in">
            {/* Header */}
            <div className="sticky top-0 z-10 bg-background  px-4 pt-14 pb-3 border-b border-border">
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                        <ArrowLeft size={18} className="text-muted-foreground" />
                    </button>
                    <div>
                        <h1 className="text-lg font-bold text-foreground">{t('goalPlanner.title')}</h1>
                        <p className="text-muted-foreground text-xs">{t('goalPlanner.subtitle')}</p>
                    </div>
                </div>
            </div>

            <div className="px-4 pb-28 pt-4">
                {!selectedGoal ? (
                    /* Goal Selection */
                    <div className="space-y-4">
                        <div className="flex items-center gap-2 mb-2">
                            <Target size={16} className="text-amber-500" />
                            <h2 className="text-sm font-bold text-foreground">{t('goalPlanner.addGoal')}</h2>
                        </div>
                        {goalPresets.map((goal, i) => {
                            const Icon = goal.icon;
                            return (
                                <motion.button
                                    key={goal.id}
                                    whileTap={{ scale: 0.97 }}
                                    onClick={() => handleSelectGoal(goal)}
                                    className={`w-full p-5 rounded-2xl bg-gradient-to-br ${goal.gradient} border border-white/10 shadow-lg text-left`}
                                    initial={{ opacity: 0, y: 15 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: i * 0.1 }}
                                >
                                    <div className="flex items-center gap-4">
                                        <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center">
                                            <Icon size={24} className="text-white" />
                                        </div>
                                        {/* White text on the gradient: the theme sheet darkens the gradient until white passes. */}
                                        <div className="min-w-0 break-words">
                                            <h3 className="text-white font-bold text-base">{t(goal.labelKey)}</h3>
                                            <p className="text-white text-xs mt-0.5">{t(goal.descriptionKey)}</p>
                                        </div>
                                    </div>
                                </motion.button>
                            );
                        })}
                    </div>
                ) : (
                    /* Goal Calculator */
                    <div>
                        {/* Selected Goal Header */}
                        <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className={`p-4 rounded-2xl bg-gradient-to-br ${selectedGoal.gradient} border border-white/10 mb-5 flex items-center gap-3`}
                        >
                            <div className="w-10 h-10 shrink-0 rounded-xl bg-white/20 flex items-center justify-center">
                                <selectedGoal.icon size={20} className="text-white" />
                            </div>
                            <div className="min-w-0 break-words">
                                <h3 className="text-white font-bold text-sm">{t(selectedGoal.labelKey)}</h3>
                                <p className="text-white text-xs">{t(selectedGoal.descriptionKey)}</p>
                            </div>
                            <button onClick={() => setSelectedGoal(null)} className="ml-auto shrink-0 px-3 py-1.5 rounded-lg bg-black/20 text-white text-xs font-bold border border-white/30">
                                {t('goalPlanner.change')}
                            </button>
                        </motion.div>

                        {/* Inputs */}
                        <div className="space-y-3 mb-5">
                            <NumberInput label={t('goalPlanner.currentCost')} value={currentCost} onChange={setCurrentCost} min={10000} max={1000000000} prefix="₹" helperText={t(selectedGoal.id === 'retirement' ? 'goalPlanner.retirementCostHelper' : 'goalPlanner.currentCostHelper')} />
                            <NumberInput label={t('goalPlanner.currentSaving')} value={currentSavings} onChange={setCurrentSavings} min={0} max={currentCost * 10} prefix="₹" helperText={t('goalPlanner.currentSavingHelper')} />
                            <div className="grid grid-cols-2 gap-3">
                                <NumberInput label={t('goalPlanner.targetYears')} value={targetYears} onChange={setTargetYears} min={1} max={40} suffix={` ${t('si.yrs', 'yrs')}`} />
                                <NumberInput label={t('goalPlanner.inflationRate')} value={inflationRate} onChange={setInflationRate} min={0} max={20} suffix="%" step={0.5} />
                            </div>
                            <NumberInput label={t('goalPlanner.expectedReturn')} value={expectedReturn} onChange={setExpectedReturn} min={1} max={30} suffix="%" step={0.5} />
                            {/* ── Already investing? (entry to the live tracker), at the end of the form as on the SIP goal tab ── */}
                            <TrackerStartCard
                                kind="investment"
                                calculatorId="goal-planner"
                                date={goalStartDate}
                                onDateChange={setGoalStartDate}
                                maxDate={todayStr()}
                                dateLabel={t('goal.sipStartDate')}
                                figures={goalStatus ? [
                                    { label: t('goal.invested'), value: formatINR(goalStatus.totalInvested) },
                                    { label: t('tracker.valueToday', "Today's value"), value: formatINR(goalStatus.currentValue), tone: 'good' },
                                    { label: t('tracker.gainSoFar', 'Gain so far'), value: formatINR(goalStatus.wealthGained), tone: 'good' },
                                    { label: t('goalPlanner.leftToReach'), value: formatINR(Math.max(0, result.targetFV - goalStatus.currentValue)) },
                                ] : undefined}
                                detailsId="tracker-full"
                            />
                        </div>

                        {/* Result */}
                        <motion.div layout className="p-5 rounded-2xl bg-card border border-border mb-5">
                            <div className="text-center mb-5">
                                <p className="text-muted-foreground text-sm mb-1">{t('goalPlanner.monthlySIP')}</p>
                                <motion.p
                                    key={result.monthlySIP}
                                    initial={{ scale: 0.9, opacity: 0 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    className="text-3xl font-bold text-brand-green"
                                >
                                    {formatINR(result.monthlySIP)}
                                </motion.p>
                                <p className="text-muted-foreground text-xs mt-1">{t('goalPlanner.perMonth')}</p>
                                {inflationRate > 0 && (
                                    <p className="text-muted-foreground text-[10px] mt-1.5 italic">
                                        {t('saveUi.goalInflationAdjusted', 'Inflation-adjusted: target value at {{rate}}% inflation = {{amount}}', { rate: inflationRate, amount: formatINR(result.targetFV) })}
                                    </p>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-3 mb-4">
                                <div className="p-3 rounded-xl bg-muted text-center">
                                    <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider mb-1">{t('goalPlanner.totalToInvest')}</p>
                                    <p className="text-foreground font-bold text-sm">{formatINR(result.totalInvested)}</p>
                                </div>
                                <div className="p-3 rounded-xl bg-muted text-center">
                                    <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider mb-1">{t('goalPlanner.returnsEarned')}</p>
                                    <p className="text-brand-green font-bold text-sm">{formatINR(result.wealthGained)}</p>
                                </div>
                            </div>
                            {/* Money already saved is the third part of the target: with it, the three figures add up to the Future Target Cost. */}
                            {currentSavings > 0 && (
                                <div className="p-3 rounded-xl bg-muted text-center mb-4" data-savings-grow>
                                    <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider mb-1 break-words">{t('goalPlanner.savingsGrowTo')}</p>
                                    <p className="text-foreground font-bold text-sm">{formatINR(result.savingsFV)}</p>
                                </div>
                            )}

                            {/* Side by side with a divider in the gap; when the amounts cannot fit (large text) the
                                second block moves below and its divider falls outside the row, where it is hidden. */}
                            <div className="pt-4 border-t border-border/40 flex flex-wrap justify-between gap-x-8 gap-y-3 overflow-hidden">
                                <div className="flex-1 text-center">
                                    <p className="text-muted-foreground text-xs mb-1">{t('goalPlanner.currentCost')}</p>
                                    <p className="text-lg font-bold text-foreground">{formatINR(currentCost)}</p>
                                    <p className="text-muted-foreground text-[10px] mt-1">{t('goalPlanner.realRate')} {(result.realRate * 100).toFixed(1)}%</p>
                                </div>
                                <div className="flex-1 text-center relative before:absolute before:-left-4 before:top-0 before:h-full before:w-px before:bg-border/40">
                                    <p className="text-muted-foreground text-xs mb-1">{t('goalPlanner.targetCost')} ({targetYears}Y)</p>
                                    <p className="text-xl font-bold text-rose-500">{formatINR(result.targetFV)}</p>
                                    <p className="text-muted-foreground text-[10px] mt-1">{inflationRate}% {t('goalPlanner.inflation')}</p>
                                </div>
                            </div>
                        </motion.div>

                        {/* Growth Projection */}
                        {projection.length > 0 && (
                            <div className="p-4 rounded-2xl bg-card border border-border mb-5">
                                <div className="flex items-center gap-2 mb-4">
                                    <TrendingUp size={14} className="text-blue-500" />
                                    <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{t('goalPlanner.growthProjection')}</h3>
                                </div>
                                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                                    {projection.filter((_, i) => i % Math.max(1, Math.floor(targetYears / 10)) === 0 || i === projection.length - 1).map((p) => {
                                        const progress = Math.min(100, (p.value / result.targetFV) * 100);
                                        return (
                                            <div key={p.year} className="flex items-center gap-3">
                                                <span className="text-xs text-muted-foreground min-w-[2.5rem] shrink-0 whitespace-nowrap text-right">{t('goalPlanner.yr')} {p.year}</span>
                                                <div className="flex-1 h-6 rounded-lg bg-muted overflow-hidden relative">
                                                    {/* Dark theme: a deeper green, so the light amount stays readable on the bar. */}
                                                    <motion.div
                                                        className="h-full rounded-lg bg-gradient-to-r from-brand-green/80 to-brand-green dark:from-emerald-700 dark:to-emerald-700"
                                                        initial={{ width: 0 }}
                                                        animate={{ width: `${progress}%` }}
                                                        transition={{ delay: 0.2, duration: 0.5 }}
                                                    />
                                                    <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-foreground drop-shadow-md">
                                                        {formatINR(p.value)}
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Export PDF + Excel */}
                        <div className="grid grid-cols-2 gap-2 mt-4">
                            <button
                                onClick={handleDownloadPDF}
                                className="flex flex-col items-center justify-center gap-1.5 py-4 rounded-2xl bg-brand-blue/5 border border-brand-blue/20 text-brand-blue font-bold text-xs transition-colors hover:bg-brand-blue/10 active:scale-95"
                            >
                                <FileText size={20} /> PDF
                            </button>
                            <button
                                onClick={handleDownloadExcel}
                                className="flex flex-col items-center justify-center gap-1.5 py-4 rounded-2xl bg-brand-green/5 border border-brand-green/20 text-brand-green font-bold text-xs transition-colors hover:bg-brand-green/10 active:scale-95"
                            >
                                <FileText size={20} /> Excel
                            </button>
                        </div>
                    </div>
                )}

                {/* Save / Remove */}
                {selectedGoal && result.monthlySIP > 0 && (
                    <div className="flex gap-3 mt-4">
                        {!saved && !isAlreadySaved ? (
                            <button onClick={() => setShowNameDialog(true)}
                                className="flex-1 flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-500 font-bold text-xs transition-all active:scale-95">
                                <Save size={16} /> {t('goalPlanner.saveGoal')}
                            </button>
                        ) : (
                            <>
                                <div className="flex-1 flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 font-bold text-xs text-center break-words px-2">
                                    <Check size={16} className="shrink-0" /> {t('goalPlanner.savedInSaved')}
                                </div>
                                {lastSavedId && (
                                    <button onClick={handleRemove} aria-label={t('common.remove')}
                                        className="px-4 py-3.5 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-500 font-bold text-xs transition-all active:scale-95">
                                        <Trash2 size={16} />
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                )}

                {/* The start date is entered once, in the card at the end of the form; this is the full view.
                    With a date but no SIP needed (savings already cover the goal) there is no status, so the
                    "enter your start date" pointer stays hidden. */}
                {selectedGoal && (
                    <div className="mt-5">
                        <TrackerFullSection active={!!goalStatus || !!goalStartDate} kind="investment">
                        {goalStatus && (
                        <LiveStatusCard
                            calculatorType="Goal Planner"
                            profileData={{ monthlySip: result.monthlySIP, annualReturn: expectedReturn, startDate: goalStartDate, targetAmount: result.targetFV }}
                            title={t('goal.liveGoalStatus')}
                            subtitle={t(selectedGoal.labelKey)}
                            startDate={goalStartDate}
                            metrics={[
                                { label: t('goal.invested'), value: formatINR(goalStatus.totalInvested) },
                                { label: t('goal.currentValue'), value: formatINR(goalStatus.currentValue), color: 'green' },
                                { label: t('goalPlanner.leftToReach'), value: formatINR(Math.max(0, result.targetFV - goalStatus.currentValue)), color: 'amber' },
                            ]}
                            progressPercent={goalStatus.progressToGoal}
                            progressLabel={t('goal.progressLabel', { percent: goalStatus.progressToGoal.toFixed(1), target: formatINR(result.targetFV) })}
                            insightText={goalStatus.progressToGoal >= 100 ? t('goal.insightGoalReached') : goalStatus.currentValue > goalStatus.totalInvested ? t('goal.insightOnTrack', { invested: formatINR(goalStatus.totalInvested), currentValue: formatINR(goalStatus.currentValue), goalDate: goalStatus.expectedGoalDate }) : undefined}
                            warningText={goalStatus.progressToGoal < 100 && goalStatus.currentValue <= goalStatus.totalInvested && goalStatus.totalInvested > 0 ? t('goal.warningNotCompounding', { sip: formatINR(result.monthlySIP) }) : undefined}
                        />
                        )}
                        </TrackerFullSection>
                    </div>
                )}


                <DisclaimerComponent module="goal" />
            </div>

            <SaveNameDialog
                open={showNameDialog}
                defaultName={suggestedName}
                onConfirm={(name: string) => { handleSave(name); setShowNameDialog(false); }}
                onClose={() => setShowNameDialog(false)}
            />
        </div>
    );
}
