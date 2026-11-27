import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark, Clock, Bell, Settings, ChevronRight, User, Globe, Pencil, Check, Heart, Landmark } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuthStore, DEFAULT_ACCOUNT_NAME } from '../store/useAuthStore';
import { formatDateUI } from '../utils/uiLocale';
import { APP_VERSION } from '../config/app';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { useSchemeStore } from '../store/useSchemeStore';
import { useTranslation } from 'react-i18next';
import { getAllLoans } from '../utils/loanStorage';
import { useLiveStatusStore } from '../store/useLiveStatusStore';
import { useCibil } from '../context/CibilContext';
import { useAppColors } from '../theme/useAppColors';
import { getCibilTier, cibilTextColor, cibilFillColor } from '../data/cibilData';
import { accentInk } from '../data/calculatorList';

const languages: Record<string, string> = {
    en: 'English', hi: 'हिंदी', te: 'తెలుగు', ta: 'தமிழ்', kn: 'ಕನ್ನಡ', ml: 'മലയാളം'
};

export default function Profile() {
    const navigate = useNavigate();
    const { t, i18n } = useTranslation();
    const { user, updateName } = useAuthStore();
    const savedCount = useCalculatorStore((s) => s.savedCalculations.length);
    const historyCount = useCalculatorStore((s) => s.history.length);
    const bookmarkCount = useSchemeStore((s) => s.bookmarkedSchemes.length);

    const [editingName, setEditingName] = useState(false);
    const [nameInput, setNameInput] = useState(user.name);

    const currentLangName = languages[i18n.language] || languages[i18n.language?.split('-')[0]] || 'English';

    const handleSaveName = () => {
        updateName(nameInput);
        setEditingName(false);
    };

    const liveProfiles = useLiveStatusStore((s) => s.savedProfiles);
    const myLoansCount = useMemo(() => {
        const liveIds = new Set(liveProfiles.map(p => p.id));
        const extraFromStorage = getAllLoans().filter(l => l.isActive && !liveIds.has(l.id)).length;
        return liveProfiles.length + extraFromStorage;
    }, [liveProfiles]);

    // Hoisted hooks (was previously called inside an IIFE in JSX —
    // technical Rules-of-Hooks violation, even though it worked).
    const cibil = useCibil();
    const cibilColors = useAppColors();
    const cibilTierData = cibil.profile ? getCibilTier(cibil.profile.score || 0) : null;

    const menuItems = [
        { icon: Landmark, label: t('myLoans.title'), color: '#8B5CF6', key: 'myloans', path: '/my-loans' },
        { icon: Bookmark, label: t('profile.saved'), color: '#10B981', key: 'saved', path: '/profile/saved' },
        { icon: Clock, label: t('profile.history'), color: '#3B82F6', key: 'history', path: '/profile/history' },
        { icon: Bookmark, label: t('profile.bookmarks'), color: '#F59E0B', key: 'bookmarks', path: '/profile/bookmarks' },
        { icon: Bell, label: t('settings.notifications'), color: '#8B5CF6', key: 'notif', path: '/notifications' },
        { icon: Settings, label: t('settings.title'), color: '#6B7280', key: 'settings', path: '/settings' },
    ];

    const getBadge = (key: string) => {
        if (key === 'myloans') return myLoansCount;
        if (key === 'saved') return savedCount;
        if (key === 'history') return historyCount;
        if (key === 'bookmarks') return bookmarkCount;
        return 0;
    };

    const initials = (user.name || 'U').slice(0, 2).toUpperCase();

    return (
        <div className="px-4 pt-14 animate-fade-in">
            <h1 className="text-2xl font-bold text-foreground mb-6">{t('profile.title')}</h1>

            {/* User Card */}
            <div className="flex items-center gap-4 p-5 rounded-2xl bg-gradient-to-br from-brand-green/10 to-brand-blue/10 border border-border mb-6">
                <div className="w-14 h-14 rounded-full bg-brand-green/20 flex items-center justify-center shrink-0">
                    <span className="text-brand-green font-bold text-xl">{initials}</span>
                </div>

                <div className="flex-1 min-w-0">
                    <AnimatePresence mode="wait">
                        {editingName ? (
                            <motion.div
                                key="edit"
                                initial={{ opacity: 0, y: -4 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0 }}
                                className="flex items-center gap-2"
                            >
                                <input
                                    autoFocus
                                    value={nameInput}
                                    onChange={(e) => setNameInput(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && handleSaveName()}
                                    className="flex-1 bg-card border border-brand-green/40 rounded-lg px-3 py-1.5 text-foreground text-sm outline-none"
                                    maxLength={30}
                                />
                                <button onClick={handleSaveName} className="p-1.5 rounded-lg bg-brand-green/15 text-brand-green">
                                    <Check size={16} />
                                </button>
                            </motion.div>
                        ) : (
                            <motion.div
                                key="show"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="flex items-center gap-2"
                            >
                                <h2 className="text-foreground font-semibold text-lg truncate">{user.name === DEFAULT_ACCOUNT_NAME ? t('appUi.myAccount', 'My Account') : user.name}</h2>
                                <button
                                    onClick={() => { setNameInput(user.name); setEditingName(true); }}
                                    className="p-1 rounded-lg text-muted-foreground hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                                >
                                    <Pencil size={14} />
                                </button>
                            </motion.div>
                        )}
                    </AnimatePresence>
                    <p className="text-muted-foreground text-xs mt-0.5 flex items-center gap-1">
                        <User size={11} />
                        <span>{t('profile.localData')}</span>
                    </p>
                </div>
            </div>

            {/* CIBIL Profile */}
            {cibil.hasProfile && cibil.profile && cibilTierData ? (
                <button onClick={() => navigate('/cibil-profile')} className="w-full p-4 rounded-2xl border flex items-center gap-3 mb-4" style={{ backgroundColor: `${cibil.color}08`, borderColor: `${cibil.color}30` }}>
                    {/* The tier colour stays the card's tint and border; the score tile and the label use shades of it that can be read */}
                    <div className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 text-base font-black text-white" style={{ backgroundColor: cibilFillColor(cibil.color) }}>{cibil.profile.isNTC ? 'NH' : cibil.profile.score}</div>
                    <div className="flex-1 min-w-0 text-left">
                        <p className="text-sm font-bold" style={{ color: cibilTextColor(cibil.color, cibilColors.isDark) }}>{cibilTierData.emoji} {cibilTierData.label}</p>
                        <p className="text-[9px]" style={{ color: cibilColors.textSecondary }}>{t('cp.lastUpdated')}: {formatDateUI(cibil.profile.lastUpdated, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                    </div>
                    <ChevronRight size={16} style={{ color: cibilColors.textSecondary }} />
                </button>
            ) : (
                <button onClick={() => navigate('/cibil-profile')} className="w-full p-4 rounded-2xl border flex items-center gap-3 mb-4 bg-violet-500/5 border-violet-500/20">
                    <span className="text-2xl">📊</span>
                    <div className="flex-1 text-left">
                        <p className="text-xs font-bold" style={{ color: cibilColors.text }}>{t('cp.addCibilTitle')}</p>
                        <p className="text-[9px]" style={{ color: cibilColors.textSecondary }}>{t('cp.addCibilDesc')}</p>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-violet-600 text-white">{t('cibil.add')}</span>
                </button>
            )}

            {/* Stats — tappable: each tile opens its list (previously dead
                taps, inconsistent with every other card on this screen) */}
            <div className="grid grid-cols-3 gap-3 mb-6">
                {[
                    { label: t('profile.saved'), value: savedCount, path: '/profile/saved' },
                    { label: t('profile.bookmarks'), value: bookmarkCount, path: '/profile/bookmarks' },
                    { label: t('profile.history'), value: historyCount, path: '/profile/history' },
                ].map((s) => (
                    <motion.button
                        key={s.label}
                        whileTap={{ scale: 0.97 }}
                        onClick={() => navigate(s.path)}
                        className="p-4 rounded-2xl bg-card border border-border text-center"
                    >
                        <p className="text-2xl font-bold text-foreground">{s.value}</p>
                        <p className="text-muted-foreground text-xs mt-1">{s.label}</p>
                    </motion.button>
                ))}
            </div>

            {/* Current Language */}
            <button onClick={() => navigate('/settings')} className="w-full flex items-center gap-4 p-4 rounded-2xl bg-card border border-border mb-2.5">
                <div className="w-10 h-10 rounded-xl bg-brand-blue/15 flex items-center justify-center">
                    <Globe size={20} className="text-brand-blue" />
                </div>
                <div className="flex-1 text-left">
                    <span className="text-foreground font-medium text-sm block">{t('settings.language')}</span>
                    <span className="text-muted-foreground text-xs">{currentLangName}</span>
                </div>
                <ChevronRight size={16} className="text-muted-foreground" />
            </button>

            {/* Menu */}
            <div className="space-y-2.5 mb-8">
                {menuItems.map(({ icon: Icon, label, color, key, path }) => {
                    const badge = getBadge(key);
                    return (
                        <motion.button
                            key={key}
                            whileTap={{ scale: 0.97 }}
                            onClick={() => navigate(path)}
                            className="w-full flex items-center gap-4 p-4 rounded-2xl bg-card border border-border"
                        >
                            <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: `${color}15` }}>
                                <Icon size={20} style={{ color: accentInk(color, cibilColors.isDark) }} />
                            </div>
                            <span className="text-foreground font-medium text-sm flex-1 min-w-0 text-left break-words">{label}</span>
                            {badge > 0 && <span className="px-2 py-0.5 rounded-full bg-brand-green/15 text-brand-green text-xs font-medium">{badge}</span>}
                            <ChevronRight size={16} className="text-muted-foreground" />
                        </motion.button>
                    );
                })}
            </div>

            <div className="text-center mt-12 mb-8 animate-fade-in delay-400">
                <p className="text-slate-500 dark:text-slate-400 font-medium">FinCalix</p>
                <p className="text-slate-600 text-xs text-brand-blue/80 dark:text-cyan-400 font-bold mt-1">{t('appUi.version', 'Version')} {APP_VERSION}</p>
                <div className="flex items-center justify-center gap-1 mt-2 text-xs text-muted-foreground">
                    {t('profile.madeWith')} <Heart size={10} className="text-red-500 fill-red-500" /> {t('profile.inIndia')}
                </div>
            </div>
        </div>
    );
}
