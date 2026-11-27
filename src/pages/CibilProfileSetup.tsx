import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Check, Trash2, ExternalLink } from 'lucide-react';
import { motion } from 'framer-motion';
import { useAppColors } from '../theme/useAppColors';
import NumberInput from '../components/NumberInput';
import { useCibil } from '../context/CibilContext';
import { getCibilTier, CIBIL_RANGES, cibilTextColor, cibilFillColor } from '../data/cibilData';
import { getCibilColor, type CibilProfile, clearCibilProfile } from '../utils/cibilProfile';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { todayStr } from '../utils/dateUtils';
import { cibilTierLabel } from '../utils/loanUi';
import { openExternal } from '../utils/openExternal';
import { useBackClose } from '../utils/backStack';

export default function CibilProfileSetup() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const c = useAppColors();
    const { profile, save, refresh } = useCibil();
    useTrackCalculator();

    const [score, setScore] = useState(profile?.score || 720);
    const [isNTC, setIsNTC] = useState(profile?.isNTC ?? false);
    const [history, setHistory] = useState<CibilProfile['history']>(profile?.history || []);
    const [saved, setSaved] = useState(false);
    const [showExitModal, setShowExitModal] = useState(false);
    useBackClose(showExitModal, () => setShowExitModal(false));

    // Post-save navigation timer — cleared on unmount so we never navigate
    // from a component that's already gone (stale navigation).
    const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => {
        if (navTimerRef.current) clearTimeout(navTimerRef.current);
    }, []);

    const openCibilWebsite = () => {
        // In the app this opens the in-app browser, like the official-source links.
        void openExternal('https://www.cibil.com');
        setShowExitModal(false);
    };

    const effectiveScore = isNTC ? null : score;
    const tier = getCibilTier(effectiveScore || 0);
    const tierColor = getCibilColor(effectiveScore, isNTC);
    // The tier colour as readable text in this theme, and as a fill that carries white text.
    const tierText = cibilTextColor(tierColor, c.isDark);
    const tierFill = cibilFillColor(tierColor);

    const handleSave = () => {
        // Append today's score to history — but if the last entry is already
        // from today, replace it instead of appending (repeated saves on the
        // same day shouldn't spam duplicates). Cap at the most recent 50.
        const today = todayStr();
        let updatedHistory = [...history];
        if (!isNTC && score) {
            const last = updatedHistory[updatedHistory.length - 1];
            if (last && last.date === today) {
                updatedHistory[updatedHistory.length - 1] = { score, date: today };
            } else {
                updatedHistory.push({ score, date: today });
            }
        }
        updatedHistory = updatedHistory.slice(-50);

        const p: CibilProfile = {
            score: isNTC ? null : score,
            isNTC,
            lastUpdated: new Date().toISOString(),
            // No longer asked for; whatever an earlier version saved is kept as it was.
            employmentType: profile?.employmentType ?? null,
            gender: profile?.gender ?? null,
            history: isNTC ? [] : updatedHistory,
            isSimulated: true,
        };
        save(p);
        setSaved(true);
        navTimerRef.current = setTimeout(() => navigate(-1), 1200);
    };

    const handleClear = () => {
        clearCibilProfile();
        refresh();
        setScore(720);
        setIsNTC(false);
        setHistory([]);
        setSaved(false);
    };

    return (
        <div className="min-h-dvh" style={{ backgroundColor: c.bg }}>
            <div className="sticky top-0 z-10 px-4 pt-14 pb-3 border-b" style={{ backgroundColor: c.bg, borderColor: c.border }}>
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} className="p-2 rounded-xl border" style={{ backgroundColor: c.card, borderColor: c.border }}><ArrowLeft size={18} style={{ color: c.textSecondary }} /></button>
                    <div><h1 className="text-lg font-bold" style={{ color: c.text }}>📊 {t('cp.title')}</h1><p className="text-[10px]" style={{ color: c.textSecondary }}>{t('cp.subtitle')}</p></div>
                </div>
            </div>

            <div className="px-4 pb-28 pt-4 space-y-4">
                {/* Why */}
                <div className="p-4 rounded-2xl bg-violet-500/5 border border-violet-500/20">
                    <p className="text-xs font-bold mb-2" style={{ color: c.text }}>{t('cp.whyTitle')}</p>
                    <div className="space-y-1.5 text-[11px]" style={{ color: c.textSecondary }}>
                        <p>🎯 {t('cp.why1', 'See your score and its band on every loan screen')}</p>
                        <p>⚡ {t('cp.why2')}</p>
                        <p>💡 {t('cp.why3', 'Get tips for improving your score that fit your band')}</p>
                    </div>
                    <p className="text-[9px] mt-2 italic" style={{ color: c.textSecondary }}>{t('cp.privacy')}</p>
                </div>

                {/* Score Entry */}
                <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                    <h3 className="text-sm font-bold mb-3" style={{ color: c.text }}>{t('cp.enterScore')}</h3>
                    <div className="flex gap-2 mb-3">
                        <button onClick={() => setIsNTC(false)} className={`flex-1 py-2 rounded-xl text-xs font-bold ${!isNTC ? 'bg-violet-600 text-white' : 'border'}`} style={isNTC ? { borderColor: c.border, color: c.textSecondary } : {}}>{t('cibil.knowScore')}</button>
                        <button onClick={() => setIsNTC(true)} className={`flex-1 py-2 rounded-xl text-xs font-bold ${isNTC ? 'bg-violet-600 text-white' : 'border'}`} style={!isNTC ? { borderColor: c.border, color: c.textSecondary } : {}}>🆕 {t('cibil.noHistory')}</button>
                    </div>

                    {!isNTC ? (
                        <>
                            <NumberInput label={t('cibil.enterScore')} value={score} onChange={setScore} min={300} max={900} />
                            <input type="range" min={300} max={900} value={score} onChange={e => setScore(Number(e.target.value))} className="w-full h-12 -mt-2 -mb-4 accent-violet-600" />

                            {/* User-entered disclaimer (legal compliance) */}
                            <p className="mt-2 text-[10px] leading-snug italic" style={{ color: c.textSecondary }}>
                                ⓘ {t('cibil.userEnteredDisclaimer')}
                            </p>
                            <button
                                type="button"
                                onClick={() => setShowExitModal(true)}
                                className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-violet-600 dark:text-violet-400 underline underline-offset-2"
                            >
                                {t('cibil.checkOnCibilWebsite')} <ExternalLink size={10} />
                            </button>

                            {/* Live score feedback */}
                            <div className="mt-3 p-3 rounded-xl" style={{ backgroundColor: `${tierColor}15`, border: `1px solid ${tierColor}30` }}>
                                <div className="flex items-center gap-3 mb-2">
                                    <div className="w-12 h-12 rounded-xl flex items-center justify-center text-lg font-black text-white flex-shrink-0" style={{ backgroundColor: tierFill }}>{score}</div>
                                    <div>
                                        <p className="text-sm font-bold" style={{ color: tierText }}>{tier.emoji} {cibilTierLabel(tier)}</p>
                                        <p className="text-[10px]" style={{ color: c.textSecondary }}>{t(tier.description)}</p>
                                    </div>
                                </div>
                                <p className="mt-2 text-[10px] leading-snug" style={{ color: c.textSecondary }}>
                                    {t('cibil.approvalGreen', 'A higher score usually makes approval easier and loans cheaper. Your lender decides the final terms.')}
                                </p>
                            </div>

                            {/* Score bar */}
                            <div className="mt-3">
                                <div className="flex h-2.5 rounded-full overflow-hidden">
                                    {CIBIL_RANGES.slice(1).map(r => <div key={r.id} className="flex-1 h-full" style={{ backgroundColor: r.color }} />)}
                                </div>
                                <div className="relative h-4">
                                    <div className="absolute w-0 h-0 border-l-[5px] border-r-[5px] border-b-[6px] border-l-transparent border-r-transparent" style={{ left: `${Math.max(0, Math.min(100, ((score - 300) / 600) * 100))}%`, borderBottomColor: tierColor, transform: 'translateX(-5px)' }} />
                                </div>
                            </div>
                        </>
                    ) : (
                        <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20">
                            <p className="text-xs text-blue-600 dark:text-blue-400">{t('cibil.nhExplain')}</p>
                        </div>
                    )}
                </div>

                {/* Score History */}
                {history.length > 0 && (
                    <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                        <h3 className="text-xs font-bold mb-2" style={{ color: c.text }}>{t('cp.scoreHistory')}</h3>
                        {history.map((h, i) => (
                            <div key={i} className="flex justify-between py-1.5 border-b text-xs" style={{ borderColor: `${c.border}50` }}>
                                <span style={{ color: c.textSecondary }}>{h.date}</span>
                                <span className="font-bold" style={{ color: c.text }}>{h.score}</span>
                            </div>
                        ))}
                    </div>
                )}

                {/* Save */}
                {saved ? (
                    <div className="p-4 rounded-2xl text-center bg-emerald-500/10 border border-emerald-500/20">
                        <Check className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                        <p className="text-sm font-bold text-emerald-500">{t('cp.saved')}</p>
                    </div>
                ) : (
                    <motion.button whileTap={{ scale: 0.97 }} onClick={handleSave}
                        className="w-full py-4 rounded-2xl font-bold text-sm text-white bg-emerald-500 shadow-lg shadow-emerald-500/20"
                    >{t('cp.saveBtn')}</motion.button>
                )}

                {profile && (
                    <button onClick={handleClear} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold bg-red-500/10 text-red-500 border border-red-500/20">
                        <Trash2 size={16} /> {t('cp.clearProfile')}
                    </button>
                )}

                {/* Cross-link to CIBIL Score Guide (educational) */}
                <button
                    onClick={() => navigate('/cibil-score')}
                    className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-bold border"
                    style={{ borderColor: c.border, color: c.textSecondary }}
                >
                    📖 {t('cp.viewScoreGuide')}
                </button>

                <p className="text-[9px] text-center" style={{ color: c.textSecondary }}>{t('cp.updateNote')}</p>
            </div>

            {/* Exit confirmation modal — leaving FinCalix for cibil.com */}
            {showExitModal && (
                <div
                    className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50"
                    onClick={() => setShowExitModal(false)}
                >
                    <motion.div
                        initial={{ opacity: 0, y: 30 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="w-full sm:max-w-md p-5 rounded-t-3xl sm:rounded-3xl border shadow-xl"
                        style={{ backgroundColor: c.card, borderColor: c.border }}
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="flex items-center gap-2 mb-3">
                            <ExternalLink size={18} className="text-violet-500" />
                            <h3 className="text-base font-bold" style={{ color: c.text }}>{t('cibil.exitModalTitle')}</h3>
                        </div>
                        <p className="text-[12px] leading-relaxed mb-5" style={{ color: c.textSecondary }}>
                            {t('cibil.exitModalBody')}
                        </p>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setShowExitModal(false)}
                                className="flex-1 py-2.5 rounded-xl text-xs font-bold border"
                                style={{ borderColor: c.border, color: c.textSecondary }}
                            >
                                {t('cibil.exitModalCancel')}
                            </button>
                            <button
                                type="button"
                                onClick={openCibilWebsite}
                                className="flex-1 py-2.5 rounded-xl text-xs font-bold text-white bg-violet-600"
                            >
                                {t('cibil.exitModalContinue')}
                            </button>
                        </div>
                    </motion.div>
                </div>
            )}
        </div>
    );
}