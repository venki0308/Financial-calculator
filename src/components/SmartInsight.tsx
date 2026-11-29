import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Lightbulb, TrendingUp, AlertTriangle, ThumbsUp, Star, Zap } from 'lucide-react';
import { formatINR } from '../utils/calculations';

interface SmartInsightProps {
    calculatorType: string;
    inputs: Record<string, number>;
    results: Record<string, number>;
}

interface Insight {
    type: 'tip' | 'warning' | 'positive' | 'info' | 'best';
    text: string;
}

const iconMap = {
    tip: Lightbulb,
    warning: AlertTriangle,
    positive: ThumbsUp,
    info: TrendingUp,
    best: Star,
};

// A tint of the colour as the card, the colour itself as the icon. Palette classes: the theme sheet
// gives each icon a shade that can be seen on that theme, on the tint as well.
const colorMap = {
    tip: { card: 'bg-amber-500/10 border-amber-500/20', icon: 'text-amber-500' },
    warning: { card: 'bg-red-500/10 border-red-500/20', icon: 'text-red-500' },
    positive: { card: 'bg-emerald-500/10 border-emerald-500/20', icon: 'text-emerald-500' },
    info: { card: 'bg-blue-500/10 border-blue-500/20', icon: 'text-blue-500' },
    best: { card: 'bg-violet-500/10 border-violet-500/20', icon: 'text-violet-500' },
};

function getInsights(type: string, inputs: Record<string, number>, results: Record<string, number>, t: (key: string, opts?: Record<string, unknown>) => string): Insight[] {
    const insights: Insight[] = [];

    switch (type) {
        case 'emi': {
            const emi = results.emi || 0;
            const income = inputs.monthlyIncome || 50000;
            const emiRatio = (emi / income) * 100;
            if (emiRatio > 30) {
                insights.push({ type: 'warning', text: t('insight.emiHighRatio', { ratio: emiRatio.toFixed(0) }) });
            } else {
                insights.push({ type: 'positive', text: t('insight.emiSafeRatio', { ratio: emiRatio.toFixed(0) }) });
            }
            const totalInterest = results.totalInterest || 0;
            const principal = inputs.principal || 0;
            if (principal > 0) {
                const interestRatio = (totalInterest / principal * 100).toFixed(0);
                insights.push({ type: 'info', text: t('insight.emiInterestRatio', { ratio: interestRatio }) });
            }

            // What-if: reducing rate by 1%
            const rate = inputs.rate || 8.5;
            const months = inputs.months || 240;
            if (principal > 0 && rate > 1) {
                const r1 = rate / 12 / 100;
                const emi1 = principal * r1 * Math.pow(1 + r1, months) / (Math.pow(1 + r1, months) - 1);
                const r2 = (rate - 1) / 12 / 100;
                const emi2 = principal * r2 * Math.pow(1 + r2, months) / (Math.pow(1 + r2, months) - 1);
                const totalSaved = (emi1 - emi2) * months;
                if (totalSaved > 10000) {
                    insights.push({ type: 'tip', text: t('insight.emiRateReduction', { amount: formatINR(Math.round(totalSaved)) }) });
                }
            }

            // What-if: extra EMI per year
            if (principal > 5000000) {
                insights.push({ type: 'tip', text: t('insight.emiExtraPayment') });
            }
            break;
        }
        case 'sip': {
            const monthly = inputs.monthly || 0;
            const years = inputs.years || 0;
            const futureValue = results.futureValue || 0;
            const invested = results.invested || 0;
            if (monthly > 0 && years > 0) {
                const r = (inputs.rate || 12) / 12 / 100;
                const n = years * 12;
                const extra = 2000 * (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
                if (extra > 100000) {
                    insights.push({ type: 'tip', text: t('insight.sipIncrease', { amount: formatINR(Math.round(extra)), years }) });
                }

                // What-if: start 3 years earlier
                if (years >= 5) {
                    const nEarly = (years + 3) * 12;
                    const fvEarly = monthly * (((Math.pow(1 + r, nEarly) - 1) / r) * (1 + r));
                    const diff = fvEarly - futureValue;
                    if (diff > 50000) {
                        insights.push({ type: 'info', text: t('insight.sipEarlierStart', { amount: formatINR(Math.round(diff)) }) });
                    }
                }
            }
            if (futureValue > 0 && invested > 0) {
                const multiplier = (futureValue / invested).toFixed(1);
                insights.push({ type: 'positive', text: t('insight.sipMultiplier', { multiplier }) });
            }
            if (years >= 15) {
                insights.push({ type: 'info', text: t('insight.sipLongTerm') });
            }

            // Best option: step-up SIP
            if (monthly > 0 && years > 5) {
                const r = (inputs.rate || 12) / 12 / 100;
                let stepUpFv = 0;
                for (let y = 0; y < years; y++) {
                    const sipM = monthly * Math.pow(1.1, y); // 10% annual step-up
                    for (let m = 0; m < 12; m++) {
                        const remaining = (years - y) * 12 - m;
                        stepUpFv += sipM * Math.pow(1 + r, remaining);
                    }
                }
                const extraWealth = stepUpFv - futureValue;
                if (extraWealth > 100000) {
                    insights.push({ type: 'best', text: t('insight.sipBestStepUp', { amount: formatINR(Math.round(extraWealth)) }) });
                }
            }
            break;
        }
        case 'fd': {
            const rate = inputs.rate || 0;
            const years = inputs.years || 0;
            const principal = inputs.principal || 0;
            // The screen's own inflation and compounding (the old fixed 6% and "rate − inflation" gave a
            // second, different real return next to the screen's figure). Real return a year =
            // (1 + the yield a year after compounding) / (1 + inflation) − 1.
            const n = inputs.compounding || 4;
            const inflation = typeof inputs.inflation === 'number' ? inputs.inflation : 5;
            const yieldPa = Math.pow(1 + rate / (100 * n), n) - 1;
            const realReturn = ((1 + yieldPa) / (1 + inflation / 100) - 1) * 100;
            insights.push({ type: realReturn < 0 ? 'warning' : 'info', text: t('insight.fdRealReturn', { realReturn: realReturn.toFixed(1), inflation }) });

            // What-if: increase tenure by 2 years
            if (principal > 0 && years > 0 && years <= 18) {
                const currentMat = principal * Math.pow(1 + rate / (100 * n), years * n);
                const extraMat = principal * Math.pow(1 + rate / (100 * n), (years + 2) * n);
                const extraInterest = (extraMat - principal) - (currentMat - principal);
                if (extraInterest > 1000) {
                    insights.push({ type: 'tip', text: t('insight.fdTenureIncrease', { amount: formatINR(Math.round(extraInterest)) }) });
                }
            }
            // (No "split your FD across banks" or "choose monthly compounding" lines: TDS depends on the
            // year's interest, not the FD size, and the depositor does not pick the compounding.)
            break;
        }
        case 'tax': {
            const taxable = results.taxableIncome || 0;
            if (taxable > 0 && taxable <= 1200000) {
                insights.push({ type: 'positive', text: t('insight.taxNoTax') });
            }
            if (taxable > 1500000) {
                insights.push({ type: 'tip', text: t('insight.taxMaxDeductions') });
            }
            if (taxable > 2400000) {
                insights.push({ type: 'info', text: t('insight.taxCompareRegimes') });
            }
            break;
        }
        case 'loan': {
            const rate = inputs.rate || 0;
            const years = inputs.years || 0;
            const principal = inputs.principal || 0;
            if (years > 15 && principal > 2000000) {
                insights.push({ type: 'tip', text: t('insight.loanExtraEmi') });
            }
            // What-if: prepaying 10% of principal
            if (principal > 500000) {
                const prepayAmt = principal * 0.1;
                const newPrincipal = principal - prepayAmt;
                const r = rate / 12 / 100;
                const n = years * 12;
                const emi1 = principal * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
                const emi2 = newPrincipal * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
                const saved = (emi1 - emi2) * n;
                if (saved > 10000) {
                    insights.push({ type: 'info', text: t('insight.loanPrepay', { prepayAmt: formatINR(Math.round(prepayAmt)), saved: formatINR(Math.round(saved)) }) });
                }
            }
            break;
        }
        case 'ppf': {
            const invested = inputs.annual || 0;
            if (invested < 150000) {
                insights.push({ type: 'tip', text: t('insight.ppfRoom', { invested: formatINR(invested), remaining: formatINR(150000 - invested) }) });
            }
            insights.push({ type: 'info', text: t('insight.ppfLockIn') });
            insights.push({ type: 'best', text: t('insight.ppfBest') });
            break;
        }
        case 'nps': {
            const monthly = inputs.monthly || 0;
            const years = inputs.years || 0;
            // PFRDA exit rules (amended 16 Dec 2025): the split is the one chosen on the screen; up to 60%
            // of the closure payment is tax-free (Income-tax Act 2025, Schedule II Sl. 6).
            const annuityPct = Math.min(100, Math.max(0, inputs.annuityPct ?? 40));
            insights.push({ type: 'tip', text: t('insight.npsTaxDeduction') });
            insights.push({ type: 'info', text: t('insight.npsCorpusSplit', { annuityPct, lumpPct: 100 - annuityPct }) });

            // What-if: increase monthly by 2000
            if (monthly > 0 && years > 0) {
                const r = (inputs.rate || 10) / 12 / 100;
                const n = years * 12;
                const extra = 2000 * (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
                if (extra > 50000) {
                    insights.push({ type: 'tip', text: t('insight.npsIncrease', { amount: formatINR(Math.round(extra)) }) });
                }
            }
            break;
        }
        case 'lumpsum': {
            const amount = inputs.amount || 0;
            const years = inputs.years || 0;
            const rate = inputs.rate || 12;
            if (amount > 0 && years > 0) {
                const r = rate / 12 / 100;
                const n = years * 12;
                const monthlySIP = amount / (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
                insights.push({ type: 'info', text: t('insight.lumpsumAltSip', { amount: formatINR(Math.round(monthlySIP)), years }) });
            }
            insights.push({ type: 'best', text: t('insight.lumpsumBestStp') });
            break;
        }
        case 'stepup': {
            const initial = inputs.monthly || 0;
            const stepUp = inputs.stepUp || 10;
            const years = inputs.years || 0;
            const rate = inputs.rate || 12;
            if (initial > 0 && years > 0) {
                const r = rate / 12 / 100;
                const n = years * 12;
                const flatFV = initial * (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
                const wealthGained = results.wealthGained || 0;
                const diff = (wealthGained + (initial * n)) - flatFV;
                if (diff > 0) {
                    insights.push({ type: 'positive', text: t('insight.stepupExtra', { extra: formatINR(Math.round(diff)), monthly: formatINR(initial) }) });
                }
            }
            insights.push({ type: 'tip', text: t('insight.stepupFollow', { percent: inputs.stepUp || 10 }) });
            insights.push({ type: 'best', text: t('insight.stepupBest') });
            break;
        }
        case 'breakeven': {
            const price = inputs.price || 0;
            const variable = inputs.variable || 0;
            const fixed = inputs.fixed || 0;
            const margin = price - variable;
            if (margin > 0 && price > 0) {
                const marginPct = (margin / price * 100).toFixed(0);
                if (Number(marginPct) < 30) {
                    insights.push({ type: 'warning', text: t('insight.breakevenLowMargin', { margin: marginPct }) });
                } else if (Number(marginPct) > 50) {
                    insights.push({ type: 'positive', text: t('insight.breakevenHighMargin', { margin: marginPct }) });
                }
                const beUnits = Math.ceil(fixed / margin);
                const doubleProfit = beUnits * 2 * margin - fixed;
                insights.push({ type: 'info', text: t('insight.breakevenDouble', { units: beUnits * 2, profit: formatINR(Math.round(doubleProfit)) }) });
            }
            if (fixed > 0 && margin > 0) {
                const reduced = Math.ceil((fixed * 0.9) / margin);
                const original = Math.ceil(fixed / margin);
                insights.push({ type: 'tip', text: t('insight.breakevenCutCosts', { original, reduced }) });
            }
            break;
        }
        case 'gratuity': {
            insights.push({ type: 'info', text: t('insight.gratuityInfo') });
            insights.push({ type: 'tip', text: t('insight.gratuityTaxFree') });
            break;
        }
        case 'hra': {
            insights.push({ type: 'tip', text: t('insight.hraExemption') });
            insights.push({ type: 'info', text: t('insight.hraNoHra') });
            break;
        }
        case 'scss': {
            const investment = inputs.investment || 0;
            const rate = inputs.rate || 8.2;
            const annualInterest = results.annualInterest || 0;
            if (investment < 3000000) {
                const remaining = 3000000 - investment;
                insights.push({ type: 'tip', text: t('insight.scssRoom', { remaining: formatINR(remaining) }) });
            }
            if (annualInterest > 100000) {
                insights.push({ type: 'warning', text: t('insight.scssTds') });
            } else {
                insights.push({ type: 'positive', text: t('insight.scssNoTds') });
            }
            insights.push({ type: 'info', text: t('insight.scss80c') });
            if (rate >= 8.0) {
                insights.push({ type: 'positive', text: t('insight.scssHighRate', { rate }) });
            }
            // No "Best option" advice line (owner's decision, G5-35): the app shows figures, not what to buy.
            break;
        }
        default:
            break;
    }

    return insights;
}

export default function SmartInsight({ calculatorType, inputs, results }: SmartInsightProps) {
    const { t } = useTranslation();
    const insights = useMemo(() => getInsights(calculatorType, inputs, results, t), [calculatorType, inputs, results, t]);

    if (insights.length === 0) return null;

    // Separate best option from regular insights
    const regular = insights.filter(i => i.type !== 'best');
    const bestOption = insights.find(i => i.type === 'best');

    return (
        <div className="space-y-2.5 mt-4">
            <div className="flex items-center gap-1.5 px-1">
                <Lightbulb size={13} className="text-amber-400" />
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{t('insight.smartInsights')}</span>
            </div>
            {regular.map((insight, i) => {
                const Icon = iconMap[insight.type];
                const colors = colorMap[insight.type];
                return (
                    <motion.div
                        key={i}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.1 }}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border ${colors.card}`}
                    >
                        <Icon size={16} className={`mt-0.5 flex-shrink-0 ${colors.icon}`} />
                        <p className="text-xs font-medium text-foreground/80 leading-relaxed min-w-0 break-words">{insight.text}</p>
                    </motion.div>
                );
            })}

            {/* Best Option Card */}
            {bestOption && (
                <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.5 }}
                    className="p-4 rounded-xl bg-gradient-to-r from-violet-500/10 to-indigo-500/10 border border-violet-500/30"
                >
                    <div className="flex items-center gap-2 mb-2">
                        <div className="w-6 h-6 rounded-full bg-violet-500/20 flex items-center justify-center">
                            <Zap size={12} className="text-violet-400" />
                        </div>
                        <span className="text-[10px] font-bold text-violet-400 uppercase tracking-wider">{t('insight.bestOption')}</span>
                    </div>
                    <p className="text-xs font-medium text-slate-300 leading-relaxed">{bestOption.text}</p>
                </motion.div>
            )}
        </div>
    );
}
