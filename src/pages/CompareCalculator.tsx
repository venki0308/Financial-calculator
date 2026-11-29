import { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { ArrowLeft, GitCompare, TrendingUp, Calculator, PiggyBank, Download, Share2, FileText, Lightbulb } from 'lucide-react';
import { motion } from 'framer-motion';
import {
    Chart as ChartJS, ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement, Title,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import NumberInput from '../components/NumberInput';
import { formatINR, calculateSIP } from '../utils/calculations';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { useAppColors } from '../theme/useAppColors';
import { useHistoryTracker } from '../hooks/useHistoryTracker';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

import { exportComparisonPDF, exportSIPComparisonPDF, exportFDComparisonPDF } from '../utils/exportUtils';

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement, Title);

type CompareType = 'emi' | 'sip' | 'fd';

const typeKeys: { key: CompareType; icon: React.ElementType; gradient: string }[] = [
    { key: 'emi', icon: Calculator, gradient: 'from-emerald-500 to-teal-600' },
    { key: 'sip', icon: TrendingUp, gradient: 'from-blue-500 to-indigo-600' },
    { key: 'fd', icon: PiggyBank, gradient: 'from-amber-500 to-orange-600' },
];

export interface AmortEntry { month: number; emi: number; principal: number; interest: number; balance: number; }

export function calcEMIFull(principal: number, rate: number, tenure: number) {
    const r = rate / 12 / 100;
    const n = tenure * 12;
    if (r === 0) {
        const emi = Math.round(principal / n);
        return { emi, totalInterest: 0, totalPayment: principal, amortization: [] as AmortEntry[] };
    }
    const emi = principal * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
    const totalPayment = emi * n;
    const amortization: AmortEntry[] = [];
    let balance = principal;
    for (let m = 1; m <= n; m++) {
        const interest = balance * r;
        const princ = emi - interest;
        balance -= princ;
        amortization.push({ month: m, emi: Math.round(emi), principal: Math.round(princ), interest: Math.round(interest), balance: Math.max(0, Math.round(balance)) });
    }
    return { emi: Math.round(emi), totalInterest: Math.round(totalPayment - principal), totalPayment: Math.round(totalPayment), amortization };
}

function calcFD(principal: number, rate: number, tenure: number) {
    const maturity = principal * Math.pow(1 + rate / 400, tenure * 4);
    return { maturity: Math.round(maturity), interest: Math.round(maturity - principal) };
}

export default function CompareCalculator() {
    const { t } = useTranslation();
    useTrackCalculator();
    const navigate = useNavigate();
    const [selectedType, setSelectedType] = useState<CompareType>('emi');
    const chartRef = useRef<any>(null);
    const c = useAppColors();

    // EMI states
    const [emiA, setEmiA] = useState({ principal: 2000000, rate: 8.75, years: 20 });
    const [emiB, setEmiB] = useState({ principal: 2000000, rate: 9.5, years: 20 });

    // SIP states
    const [sipA, setSipA] = useState({ monthly: 5000, rate: 12, years: 10 });
    const [sipB, setSipB] = useState({ monthly: 7000, rate: 12, years: 10 });

    // FD states
    const [fdA, setFdA] = useState({ principal: 500000, rate: 7, years: 5 });
    const [fdB, setFdB] = useState({ principal: 500000, rate: 7.5, years: 7 });

    // Results
    const emiResultA = useMemo(() => calcEMIFull(emiA.principal, emiA.rate, emiA.years), [emiA]);
    const emiResultB = useMemo(() => calcEMIFull(emiB.principal, emiB.rate, emiB.years), [emiB]);
    const sipResultA = useMemo(() => calculateSIP(sipA.monthly, sipA.rate, sipA.years), [sipA]);
    const sipResultB = useMemo(() => calculateSIP(sipB.monthly, sipB.rate, sipB.years), [sipB]);
    const fdResultA = useMemo(() => calcFD(fdA.principal, fdA.rate, fdA.years), [fdA]);
    const fdResultB = useMemo(() => calcFD(fdB.principal, fdB.rate, fdB.years), [fdB]);

    // Delta insights
    const deltaInsights = useMemo(() => {
        const insights: { text: string; type: 'positive' | 'info' | 'tip' }[] = [];
        if (selectedType === 'emi') {
            const interestDiff = Math.abs(emiResultB.totalInterest - emiResultA.totalInterest);
            const emiDiff = Math.abs(emiResultB.emi - emiResultA.emi);
            const winner = emiResultA.totalInterest <= emiResultB.totalInterest ? 'A' : 'B';
            if (interestDiff > 0) insights.push({ text: t('compare.insightSavesInterest', { scenario: winner, amount: formatINR(interestDiff) }), type: 'positive' });
            if (emiDiff > 0) insights.push({ text: t('compare.insightEmiDifference', { amount: formatINR(emiDiff) }), type: 'info' });
            const rateDiff = Math.abs(emiA.rate - emiB.rate);
            if (rateDiff > 0 && emiA.principal === emiB.principal && emiA.years === emiB.years) {
                // up to 2 decimals without trailing zeros: 9.5 − 8.75 is 0.75, not 0.8
                insights.push({ text: t('compare.insightReducingInterest', { rate: String(Number(rateDiff.toFixed(2))), amount: formatINR(emiDiff) }), type: 'tip' });
            }
            const totalDiff = Math.abs(emiResultA.totalPayment - emiResultB.totalPayment);
            if (totalDiff > 0) insights.push({ text: t('compare.insightTotalPaymentDiff', { amount: formatINR(totalDiff) }), type: 'info' });
        } else if (selectedType === 'sip') {
            const diff = Math.abs(sipResultB.futureValue - sipResultA.futureValue);
            const winner = sipResultA.futureValue >= sipResultB.futureValue ? 'A' : 'B';
            if (diff > 0) insights.push({ text: t('compare.insightGrowsMoreWealth', { scenario: winner, amount: formatINR(diff) }), type: 'positive' });
            const returnsDiff = Math.abs(sipResultA.wealthGained - sipResultB.wealthGained);
            if (returnsDiff > 0) insights.push({ text: t('compare.insightReturnsDifference', { amount: formatINR(returnsDiff) }), type: 'info' });
        } else {
            const diff = Math.abs(fdResultB.maturity - fdResultA.maturity);
            const winner = fdResultA.maturity >= fdResultB.maturity ? 'A' : 'B';
            if (diff > 0) insights.push({ text: t('compare.insightEarnsMoreAtMaturity', { scenario: winner, amount: formatINR(diff) }), type: 'positive' });
        }
        return insights;
    }, [selectedType, emiResultA, emiResultB, sipResultA, sipResultB, fdResultA, fdResultB, emiA, emiB, t]);

    const winner = useMemo(() => {
        if (selectedType === 'emi') return emiResultA.totalInterest <= emiResultB.totalInterest ? 'A' : 'B';
        if (selectedType === 'sip') return sipResultA.futureValue >= sipResultB.futureValue ? 'A' : 'B';
        return fdResultA.maturity >= fdResultB.maturity ? 'A' : 'B';
    }, [selectedType, emiResultA, emiResultB, sipResultA, sipResultB, fdResultA, fdResultB]);

    // Says what the marked card is ahead in, not that it is "better": more money in or a longer term
    // also ends higher.
    const aheadLabel = selectedType === 'emi' ? t('compare.lowerInterest') : selectedType === 'sip' ? t('compare.higherEndValue') : t('compare.higherMaturity');

    // Every input of the comparison on screen, as history stores it and as reopening it (?saved=<id>) puts it back.
    const savedInputs = useMemo(() => ({
        mode: selectedType,
        a: selectedType === 'emi' ? emiA : selectedType === 'sip' ? sipA : fdA,
        b: selectedType === 'emi' ? emiB : selectedType === 'sip' ? sipB : fdB,
    }), [selectedType, emiA, emiB, sipA, sipB, fdA, fdB]);
    const headA = selectedType === 'emi' ? emiResultA.emi : selectedType === 'sip' ? sipResultA.futureValue : fdResultA.maturity;
    const headB = selectedType === 'emi' ? emiResultB.emi : selectedType === 'sip' ? sipResultB.futureValue : fdResultB.maturity;
    useHistoryTracker('Compare Scenarios', savedInputs, { aHeadline: headA, bHeadline: headB }, headA,
        { calculatorId: 'compare', labels: { aHeadline: 'compare.scenarioA', bHeadline: 'compare.scenarioB' } });
    useSavedPrefill('compare', (v) => {
        const m = v.mode === 'emi' || v.mode === 'sip' || v.mode === 'fd' ? v.mode : 'emi';
        setSelectedType(m);
        const num = (o: any, k: string, d: number) => savedNumber(o?.[k], d);
        if (m === 'emi') {
            setEmiA({ principal: num(v.a, 'principal', emiA.principal), rate: num(v.a, 'rate', emiA.rate), years: num(v.a, 'years', emiA.years) });
            setEmiB({ principal: num(v.b, 'principal', emiB.principal), rate: num(v.b, 'rate', emiB.rate), years: num(v.b, 'years', emiB.years) });
        } else if (m === 'sip') {
            setSipA({ monthly: num(v.a, 'monthly', sipA.monthly), rate: num(v.a, 'rate', sipA.rate), years: num(v.a, 'years', sipA.years) });
            setSipB({ monthly: num(v.b, 'monthly', sipB.monthly), rate: num(v.b, 'rate', sipB.rate), years: num(v.b, 'years', sipB.years) });
        } else {
            setFdA({ principal: num(v.a, 'principal', fdA.principal), rate: num(v.a, 'rate', fdA.rate), years: num(v.a, 'years', fdA.years) });
            setFdB({ principal: num(v.b, 'principal', fdB.principal), rate: num(v.b, 'rate', fdB.rate), years: num(v.b, 'years', fdB.years) });
        }
    });

    // Stacked bar chart data for EMI comparison
    const emiChartData = useMemo(() => ({
        labels: [t('compare.scenarioA'), t('compare.scenarioB')],
        datasets: [
            { label: t('compare.principal'), data: [emiA.principal, emiB.principal], backgroundColor: c.chartPrincipal },
            { label: t('compare.totalInterest'), data: [emiResultA.totalInterest, emiResultB.totalInterest], backgroundColor: c.chartInterest },
        ]
    }), [emiA.principal, emiB.principal, emiResultA.totalInterest, emiResultB.totalInterest, c.chartPrincipal, c.chartInterest, t]);

    const sipChartData = useMemo(() => ({
        labels: [t('compare.scenarioA'), t('compare.scenarioB')],
        datasets: [
            { label: t('compare.invested'), data: [sipResultA.invested, sipResultB.invested], backgroundColor: c.chartPrincipal },
            { label: t('compare.returns'), data: [sipResultA.wealthGained, sipResultB.wealthGained], backgroundColor: c.chartReturns },
        ]
    }), [sipResultA, sipResultB, c.chartPrincipal, c.chartReturns, t]);

    const fdChartData = useMemo(() => ({
        labels: [t('compare.scenarioA'), t('compare.scenarioB')],
        datasets: [
            { label: t('compare.principal'), data: [fdA.principal, fdB.principal], backgroundColor: c.chartPrincipal },
            { label: t('compare.interest'), data: [fdResultA.interest, fdResultB.interest], backgroundColor: c.chartInterest },
        ]
    }), [fdA.principal, fdB.principal, fdResultA.interest, fdResultB.interest, c.chartPrincipal, c.chartInterest, t]);

    const activeChartData = selectedType === 'emi' ? emiChartData : selectedType === 'sip' ? sipChartData : fdChartData;

    const handleDownloadPDF = async () => {
        if (selectedType === 'emi') {
            await exportComparisonPDF({
                type: 'emi',
                scenarioA: { label: t('compare.scenarioA'), principal: emiA.principal, rate: emiA.rate, years: emiA.years, emi: emiResultA.emi, totalInterest: emiResultA.totalInterest, totalPayment: emiResultA.totalPayment, amortization: emiResultA.amortization },
                scenarioB: { label: t('compare.scenarioB'), principal: emiB.principal, rate: emiB.rate, years: emiB.years, emi: emiResultB.emi, totalInterest: emiResultB.totalInterest, totalPayment: emiResultB.totalPayment, amortization: emiResultB.amortization },
                insights: deltaInsights.map(i => i.text),
                winner,
            });
        } else if (selectedType === 'sip') {
            await exportSIPComparisonPDF({
                scenarioA: { monthly: sipA.monthly, rate: sipA.rate, years: sipA.years, invested: sipResultA.invested, futureValue: sipResultA.futureValue, returns: sipResultA.wealthGained },
                scenarioB: { monthly: sipB.monthly, rate: sipB.rate, years: sipB.years, invested: sipResultB.invested, futureValue: sipResultB.futureValue, returns: sipResultB.wealthGained },
                insights: deltaInsights.map(i => i.text),
                winner,
            });
        } else {
            await exportFDComparisonPDF({
                scenarioA: { principal: fdA.principal, rate: fdA.rate, years: fdA.years, maturity: fdResultA.maturity, interest: fdResultA.interest },
                scenarioB: { principal: fdB.principal, rate: fdB.rate, years: fdB.years, maturity: fdResultB.maturity, interest: fdResultB.interest },
                insights: deltaInsights.map(i => i.text),
                winner,
            });
        }
    };

    return (
        <div className="min-h-dvh bg-background animate-fade-in">
            <div className="sticky top-0 z-10 bg-background  px-4 pt-14 pb-3 border-b border-border">
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                        <ArrowLeft size={18} className="text-muted-foreground" />
                    </button>
                    <div>
                        <h1 className="text-lg font-bold text-foreground">{t('compare.title')}</h1>
                        <p className="text-muted-foreground text-xs">{t('compare.subtitle')}</p>
                    </div>
                </div>
            </div>

            
            <DisclaimerComponent module="compare" />

            <div className="px-4 pb-28 pt-4">
                {/* Type Selector */}
                <div className="flex gap-2 mb-5">
                    {typeKeys.map(tp => {
                        const label = tp.key === 'emi' ? t('compare.emiLoan') : tp.key === 'sip' ? t('compare.sip') : t('compare.fixedDeposit');
                        return (
                            <motion.button
                                key={tp.key}
                                whileTap={{ scale: 0.95 }}
                                onClick={() => setSelectedType(tp.key)}
                                className={`flex-1 py-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                                    selectedType === tp.key
                                        ? `bg-gradient-to-br ${tp.gradient} text-white shadow-lg`
                                        : 'bg-card border border-border text-muted-foreground'
                                }`}
                            >
                                <tp.icon size={14} />
                                {label}
                            </motion.button>
                        );
                    })}
                </div>

                {/* Scenario Inputs */}
                <div className="grid grid-cols-2 gap-3 mb-5">
                    {/* Scenario A */}
                    <div className="space-y-3">
                        <div className="text-center py-2 rounded-xl bg-blue-500/10 border border-blue-500/20">
                            <span className="text-blue-700 dark:text-blue-400 text-xs font-bold">📘 {t('compare.scenarioA')}</span>
                        </div>
                        {selectedType === 'emi' && (
                            <>
                                <NumberInput label={t('compare.loanAmount')} value={emiA.principal} onChange={v => setEmiA({ ...emiA, principal: v })} min={10000} max={100000000} prefix="₹" />
                                <NumberInput label={t('compare.interestRate')} value={emiA.rate} onChange={v => setEmiA({ ...emiA, rate: v })} min={1} max={30} suffix="%" step={0.1} />
                                <NumberInput label={t('compare.tenureYears')} value={emiA.years} onChange={v => setEmiA({ ...emiA, years: v })} min={1} max={30} suffix={` ${t('fd.yr', 'yr')}`} />
                            </>
                        )}
                        {selectedType === 'sip' && (
                            <>
                                <NumberInput label={t('compare.monthlySip')} value={sipA.monthly} onChange={v => setSipA({ ...sipA, monthly: v })} min={500} max={1000000} prefix="₹" />
                                <NumberInput label={t('compare.returnRate')} value={sipA.rate} onChange={v => setSipA({ ...sipA, rate: v })} min={1} max={30} suffix="%" step={0.5} />
                                <NumberInput label={t('compare.years')} value={sipA.years} onChange={v => setSipA({ ...sipA, years: v })} min={1} max={40} suffix={` ${t('fd.yr', 'yr')}`} />
                            </>
                        )}
                        {selectedType === 'fd' && (
                            <>
                                <NumberInput label={t('compare.principal')} value={fdA.principal} onChange={v => setFdA({ ...fdA, principal: v })} min={1000} max={100000000} prefix="₹" />
                                <NumberInput label={t('compare.interestRate')} value={fdA.rate} onChange={v => setFdA({ ...fdA, rate: v })} min={1} max={15} suffix="%" step={0.1} />
                                <NumberInput label={t('compare.tenureYears')} value={fdA.years} onChange={v => setFdA({ ...fdA, years: v })} min={1} max={10} suffix={` ${t('fd.yr', 'yr')}`} />
                            </>
                        )}
                    </div>

                    {/* Scenario B */}
                    <div className="space-y-3">
                        <div className="text-center py-2 rounded-xl bg-amber-500/10 border border-amber-500/20">
                            <span className="text-amber-800 dark:text-amber-400 text-xs font-bold">📙 {t('compare.scenarioB')}</span>
                        </div>
                        {selectedType === 'emi' && (
                            <>
                                <NumberInput label={t('compare.loanAmount')} value={emiB.principal} onChange={v => setEmiB({ ...emiB, principal: v })} min={10000} max={100000000} prefix="₹" />
                                <NumberInput label={t('compare.interestRate')} value={emiB.rate} onChange={v => setEmiB({ ...emiB, rate: v })} min={1} max={30} suffix="%" step={0.1} />
                                <NumberInput label={t('compare.tenureYears')} value={emiB.years} onChange={v => setEmiB({ ...emiB, years: v })} min={1} max={30} suffix={` ${t('fd.yr', 'yr')}`} />
                            </>
                        )}
                        {selectedType === 'sip' && (
                            <>
                                <NumberInput label={t('compare.monthlySip')} value={sipB.monthly} onChange={v => setSipB({ ...sipB, monthly: v })} min={500} max={1000000} prefix="₹" />
                                <NumberInput label={t('compare.returnRate')} value={sipB.rate} onChange={v => setSipB({ ...sipB, rate: v })} min={1} max={30} suffix="%" step={0.5} />
                                <NumberInput label={t('compare.years')} value={sipB.years} onChange={v => setSipB({ ...sipB, years: v })} min={1} max={40} suffix={` ${t('fd.yr', 'yr')}`} />
                            </>
                        )}
                        {selectedType === 'fd' && (
                            <>
                                <NumberInput label={t('compare.principal')} value={fdB.principal} onChange={v => setFdB({ ...fdB, principal: v })} min={1000} max={100000000} prefix="₹" />
                                <NumberInput label={t('compare.interestRate')} value={fdB.rate} onChange={v => setFdB({ ...fdB, rate: v })} min={1} max={15} suffix="%" step={0.1} />
                                <NumberInput label={t('compare.tenureYears')} value={fdB.years} onChange={v => setFdB({ ...fdB, years: v })} min={1} max={10} suffix={` ${t('fd.yr', 'yr')}`} />
                            </>
                        )}
                    </div>
                </div>

                {/* Insights Banner */}
                <div className="space-y-2 mb-5">
                    {deltaInsights.map((insight, i) => (
                        <motion.div
                            key={i}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: i * 0.1 }}
                            className={`p-3.5 rounded-xl flex items-start gap-3 border ${
                                insight.type === 'positive' ? 'bg-brand-green/5 border-brand-green/20' :
                                insight.type === 'tip' ? 'bg-amber-500/5 border-amber-500/20' :
                                'bg-blue-500/5 border-blue-500/20'
                            }`}
                        >
                            <Lightbulb size={15} className={
                                insight.type === 'positive' ? 'text-brand-green' :
                                insight.type === 'tip' ? 'text-amber-400' : 'text-blue-400'
                            } />
                            <p className="text-xs font-medium text-muted-foreground leading-relaxed">{insight.text}</p>
                        </motion.div>
                    ))}
                </div>

                {/* Result Comparison Cards */}
                <div className="grid grid-cols-2 gap-3 mb-5">
                    <motion.div className={`p-4 rounded-2xl border ${winner === 'A' ? 'bg-brand-green/5 border-brand-green/30' : 'bg-card border-border'}`} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }}>
                        <p className="text-blue-400 text-[10px] font-bold uppercase mb-3">{t('compare.scenarioA')}</p>
                        {selectedType === 'emi' && (
                            <div className="space-y-2">
                                <ResultRow label={t('compare.monthlyEmi')} value={formatINR(emiResultA.emi)} highlight />
                                <ResultRow label={t('compare.totalInterest')} value={formatINR(emiResultA.totalInterest)} />
                                <ResultRow label={t('compare.totalPayment')} value={formatINR(emiResultA.totalPayment)} />
                            </div>
                        )}
                        {selectedType === 'sip' && (
                            <div className="space-y-2">
                                <ResultRow label={t('compare.futureValue')} value={formatINR(sipResultA.futureValue)} highlight />
                                <ResultRow label={t('compare.invested')} value={formatINR(sipResultA.invested)} />
                                <ResultRow label={t('compare.returns')} value={formatINR(sipResultA.wealthGained)} green />
                            </div>
                        )}
                        {selectedType === 'fd' && (
                            <div className="space-y-2">
                                <ResultRow label={t('compare.maturity')} value={formatINR(fdResultA.maturity)} highlight />
                                <ResultRow label={t('compare.interest')} value={formatINR(fdResultA.interest)} green />
                            </div>
                        )}
                        {winner === 'A' && <p className="text-brand-green text-[10px] font-bold mt-2 break-words">{aheadLabel}</p>}
                    </motion.div>

                    <motion.div className={`p-4 rounded-2xl border ${winner === 'B' ? 'bg-brand-green/5 border-brand-green/30' : 'bg-card border-border'}`} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }}>
                        <p className="text-amber-400 text-[10px] font-bold uppercase mb-3">{t('compare.scenarioB')}</p>
                        {selectedType === 'emi' && (
                            <div className="space-y-2">
                                <ResultRow label={t('compare.monthlyEmi')} value={formatINR(emiResultB.emi)} highlight />
                                <ResultRow label={t('compare.totalInterest')} value={formatINR(emiResultB.totalInterest)} />
                                <ResultRow label={t('compare.totalPayment')} value={formatINR(emiResultB.totalPayment)} />
                            </div>
                        )}
                        {selectedType === 'sip' && (
                            <div className="space-y-2">
                                <ResultRow label={t('compare.futureValue')} value={formatINR(sipResultB.futureValue)} highlight />
                                <ResultRow label={t('compare.invested')} value={formatINR(sipResultB.invested)} />
                                <ResultRow label={t('compare.returns')} value={formatINR(sipResultB.wealthGained)} green />
                            </div>
                        )}
                        {selectedType === 'fd' && (
                            <div className="space-y-2">
                                <ResultRow label={t('compare.maturity')} value={formatINR(fdResultB.maturity)} highlight />
                                <ResultRow label={t('compare.interest')} value={formatINR(fdResultB.interest)} green />
                            </div>
                        )}
                        {winner === 'B' && <p className="text-brand-green text-[10px] font-bold mt-2 break-words">{aheadLabel}</p>}
                    </motion.div>
                </div>

                {/* EMI Difference Summary (only for EMI mode) */}
                {selectedType === 'emi' && (
                    <div className="p-4 rounded-2xl bg-card border border-border mb-5">
                        <h3 className="text-foreground font-bold text-sm mb-3">📊 {t('compare.detailedComparison')}</h3>
                        <div className="space-y-2.5">
                            <CompareRow label={t('compare.monthlyEmiDiff')} value={formatINR(Math.abs(emiResultA.emi - emiResultB.emi))} />
                            <CompareRow label={t('compare.totalInterestSavings')} value={formatINR(Math.abs(emiResultA.totalInterest - emiResultB.totalInterest))} highlight />
                            <CompareRow label={t('compare.totalPaymentDiff')} value={formatINR(Math.abs(emiResultA.totalPayment - emiResultB.totalPayment))} />
                        </div>
                    </div>
                )}

                {/* Visual Bar Chart */}
                <div className="p-4 rounded-2xl bg-card border border-border mb-5">
                    <h3 className="text-foreground font-bold text-sm mb-4">{t('compare.visualComparison')}</h3>
                    <div className="h-52">
                        <Bar
                            ref={chartRef}
                            data={activeChartData}
                            options={{
                                responsive: true,
                                maintainAspectRatio: false,
                                scales: {
                                    y: { stacked: true, grid: { color: c.border }, ticks: { color: c.textMuted, font: { size: 9 }, callback: (v: any) => v >= 100000 ? `${(v / 100000).toFixed(0)}L` : `${(v / 1000).toFixed(0)}K` } },
                                    x: { stacked: true, grid: { display: false }, ticks: { color: c.textMuted, font: { size: 11 } } }
                                },
                                plugins: {
                                    legend: { labels: { color: c.textSecondary, font: { size: 10 } } },
                                    tooltip: { backgroundColor: c.card, titleColor: c.text, bodyColor: c.text, borderColor: c.border, borderWidth: 1 },
                                }
                            }}
                        />
                    </div>
                </div>

                {/* Animated Bar Comparison */}
                <div className="p-4 rounded-2xl bg-card border border-border mb-5">
                    <h3 className="text-foreground font-bold text-sm mb-4">{t('compare.headToHead')}</h3>
                    {selectedType === 'emi' && (
                        <div className="space-y-4">
                            <CompareBar labelA={t('compare.aEmi')} labelB={t('compare.bEmi')} valA={emiResultA.emi} valB={emiResultB.emi} />
                            <CompareBar labelA={t('compare.aInterest')} labelB={t('compare.bInterest')} valA={emiResultA.totalInterest} valB={emiResultB.totalInterest} />
                            <CompareBar labelA={t('compare.aTotal')} labelB={t('compare.bTotal')} valA={emiResultA.totalPayment} valB={emiResultB.totalPayment} />
                        </div>
                    )}
                    {selectedType === 'sip' && <CompareBar labelA={t('compare.aFutureValue')} labelB={t('compare.bFutureValue')} valA={sipResultA.futureValue} valB={sipResultB.futureValue} />}
                    {selectedType === 'fd' && <CompareBar labelA={t('compare.aMaturity')} labelB={t('compare.bMaturity')} valA={fdResultA.maturity} valB={fdResultB.maturity} />}
                </div>

                {/* Download PDF (all types) */}
                <button
                    onClick={handleDownloadPDF}
                    className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-bold text-sm shadow-lg shadow-violet-500/20 mb-4"
                >
                    <FileText size={18} />
                    {t('compare.download')} {selectedType === 'emi' ? t('compare.loan') : selectedType === 'sip' ? t('compare.sip') : t('compare.fd')} {t('compare.comparisonPdf')}
                </button>
            </div>
        </div>
    );
}

function ResultRow({ label, value, highlight, green }: { label: string; value: string; highlight?: boolean; green?: boolean }) {
    return (
        <div>
            <p className="text-muted-foreground text-[10px] uppercase font-bold">{label}</p>
            <p className={`font-bold ${highlight ? 'text-foreground text-sm' : green ? 'text-brand-green text-xs' : 'text-muted-foreground text-xs'}`}>{value}</p>
        </div>
    );
}

function CompareRow({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
    return (
        <div className="flex justify-between items-center">
            <span className="text-muted-foreground text-xs">{label}</span>
            <span className={`font-bold ${highlight ? 'text-brand-green text-sm' : 'text-foreground text-xs'}`}>{value}</span>
        </div>
    );
}

function CompareBar({ labelA, labelB, valA, valB }: { labelA: string; labelB: string; valA: number; valB: number }) {
    const max = Math.max(valA, valB, 1);
    const pctA = (valA / max) * 100;
    const pctB = (valB / max) * 100;

    return (
        <div className="space-y-2.5">
            <div>
                <div className="flex justify-between text-xs mb-1">
                    <span className="text-blue-400 font-medium">{labelA}</span>
                    <span className="text-foreground font-bold">{formatINR(valA)}</span>
                </div>
                <div className="h-3 bg-card border-border rounded-full overflow-hidden">
                    <motion.div initial={{ width: 0 }} animate={{ width: `${pctA}%` }} transition={{ duration: 0.8, ease: 'easeOut' }} className="h-full bg-gradient-to-r from-blue-500 to-indigo-500 rounded-full" />
                </div>
            </div>
            <div>
                <div className="flex justify-between text-xs mb-1">
                    <span className="text-amber-400 font-medium">{labelB}</span>
                    <span className="text-foreground font-bold">{formatINR(valB)}</span>
                </div>
                <div className="h-3 bg-card border-border rounded-full overflow-hidden">
                    <motion.div initial={{ width: 0 }} animate={{ width: `${pctB}%` }} transition={{ duration: 0.8, ease: 'easeOut', delay: 0.1 }} className="h-full bg-gradient-to-r from-amber-500 to-orange-500 rounded-full" />
                </div>
            </div>
        </div>
    );
}
