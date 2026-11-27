import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronUp, Shield, TrendingUp, Lightbulb, ExternalLink } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppColors } from '../theme/useAppColors';
import { useCibil } from '../context/CibilContext';
import { getCibilTier, getTierId, cibilFillColor, cibilTextColor, CIBIL_TIPS, RBI_NOTES } from '../data/cibilData';
import { cibilTierLabel, cibilTipText } from '../utils/loanUi';

interface Props {
    score: number;
    /** Still accepted so every calculator can keep passing them; the card no longer works anything out from the loan. */
    loanType?: string;
    loanAmount?: number;
    tenureMonths?: number;
}

/**
 * The user's saved CIBIL score with its band, general tips for improving a score and the RBI notes.
 * It shows no interest rate, EMI, saving or approval verdict: those depend on the lender, not on this app.
 * The score block appears only when the user has saved a score (or "no history") in their CIBIL profile.
 */
export default function CibilAdvisoryCard({ score }: Props) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const c = useAppColors();
    const { hasProfile } = useCibil();
    const [showTips, setShowTips] = useState(false);
    const [showRbi, setShowRbi] = useState(false);

    const tier = getCibilTier(score);
    const tierId = getTierId(score);
    // The tier's own colour, as text on this theme's card and as a fill under white text.
    const tierText = cibilTextColor(tier.color, c.isDark);
    const tierFill = cibilFillColor(tier.color);

    // Tips selection based on the saved band (general tips when no score is saved)
    const tipsToShow = useMemo(() => {
        if (!hasProfile) return CIBIL_TIPS.filter(tip => ['payment', 'utilisation', 'errors'].includes(tip.id));
        if (tierId === 'nh') return CIBIL_TIPS.filter(tip => ['secured_card', 'payment', 'credit_mix'].includes(tip.id));
        if (tierId === 'very_poor' || tierId === 'poor' || tierId === 'average') return CIBIL_TIPS.filter(tip => ['payment', 'utilisation', 'errors'].includes(tip.id));
        return CIBIL_TIPS.filter(tip => ['utilisation', 'applications', 'credit_mix'].includes(tip.id));
    }, [tierId, hasProfile]);

    return (
        <div className="space-y-3">
            {/* Score and band */}
            <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                <div className="flex items-center gap-2 mb-3">
                    <TrendingUp className="w-4 h-4" style={{ color: hasProfile ? tierText : c.accent }} />
                    <h3 className="text-sm font-bold" style={{ color: c.text }}>{t('cibil.scoreAnalysis')}</h3>
                </div>

                {hasProfile && (
                    <div className="flex items-center gap-4 mb-3">
                        <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-2xl font-black text-white shrink-0" style={{ backgroundColor: tierFill }}>
                            {score > 0 ? score : 'NH'}
                        </div>
                        <div className="min-w-0">
                            <p className="text-sm font-bold" style={{ color: tierText }}>{tier.emoji} {cibilTierLabel(tier)}{score > 0 ? ` (${tier.range})` : ''}</p>
                            <p className="text-[10px]" style={{ color: c.textSecondary }}>{t(tier.description)}</p>
                        </div>
                    </div>
                )}

                <p className="text-[11px] leading-snug" style={{ color: c.textSecondary }}>
                    {t('cibil.approvalGreen', 'A higher score usually makes approval easier and loans cheaper. Your lender decides the final terms.')}
                </p>
            </div>

            {/* Improvement Tips */}
            <div className="rounded-2xl border shadow-sm overflow-hidden" style={{ backgroundColor: c.card, borderColor: c.border }}>
                <button onClick={() => setShowTips(!showTips)} className="w-full p-4 flex items-center justify-between">
                    <div className="flex items-center gap-2"><Lightbulb className="w-4 h-4 text-amber-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('cibil.improveTips')}</h3></div>
                    {showTips ? <ChevronUp size={16} style={{ color: c.textSecondary }} /> : <ChevronDown size={16} style={{ color: c.textSecondary }} />}
                </button>
                <AnimatePresence>
                    {showTips && (
                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                            <div className="px-4 pb-4 border-t space-y-2" style={{ borderColor: c.border }}>
                                {tipsToShow.map(tip => (
                                    <div key={tip.id} className="p-3 rounded-xl border" style={{ borderColor: c.border }}>
                                        <div className="flex items-center justify-between mb-1">
                                            <p className="text-xs font-bold" style={{ color: c.text }}>{t(tip.titleKey)}</p>
                                            <span className={`text-[8px] px-1.5 py-0.5 rounded-full font-bold ${tip.impact === 'High' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}`}>{cibilTipText(tip.impact)} · {cibilTipText(tip.points)} {t('cibil.pts')}</span>
                                        </div>
                                        <p className="text-[10px]" style={{ color: c.textSecondary }}>{t(tip.descKey)}</p>
                                        <p className="text-[9px] mt-1 font-medium" style={{ color: c.textSecondary }}>⏱ {cibilTipText(tip.time)}</p>
                                    </div>
                                ))}
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* RBI Rights */}
            <div className="rounded-2xl border shadow-sm overflow-hidden" style={{ backgroundColor: c.card, borderColor: c.border }}>
                <button onClick={() => setShowRbi(!showRbi)} className="w-full p-4 flex items-center justify-between">
                    <div className="flex items-center gap-2"><Shield className="w-4 h-4 text-blue-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('cibil.rbiRights')}</h3></div>
                    {showRbi ? <ChevronUp size={16} style={{ color: c.textSecondary }} /> : <ChevronDown size={16} style={{ color: c.textSecondary }} />}
                </button>
                <AnimatePresence>
                    {showRbi && (
                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                            <div className="px-4 pb-4 border-t space-y-1.5" style={{ borderColor: c.border }}>
                                {RBI_NOTES.map((noteKey, i) => (
                                    <div key={i} className="flex gap-2 text-[10px]" style={{ color: c.textSecondary }}>
                                        <span className="text-blue-500 flex-shrink-0">✅</span>
                                        <p>{t(noteKey)}</p>
                                    </div>
                                ))}
                                <p className="text-[8px] italic mt-2" style={{ color: c.textSecondary }}>{t('cibil.rbiSource')}</p>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Open the full CIBIL Score guide from any loan calculator. */}
            <button
                onClick={() => navigate('/cibil-score')}
                className="w-full py-3 rounded-2xl text-xs font-bold text-white bg-violet-600 flex items-center justify-center gap-2 transition-all active:scale-95"
                style={hasProfile ? { backgroundColor: tierFill } : undefined}
            >
                <ExternalLink size={14} />
                {t('cibil.openFullGuide', 'Open Full CIBIL Guide')}
            </button>
        </div>
    );
}
