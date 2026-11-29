import { useState, useMemo, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, ChevronRight, Calculator, PieChart, Star, History as HistoryIcon, Bookmark, Wallet, TrendingUp, FileText, Landmark, Target, Sparkles, GitCompare, Calendar, Globe, Search, X, Store } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useBudgetTrackerStore } from '../store/useBudgetTrackerStore';
import { getBudgetForMonth, getEntriesForDateRange, getAllAccounts } from '../utils/expenseStorage';
import { calculateSummary, getMonthRange, getUnloggedSubsForRange, getTodayStr } from '../utils/expenseCalculations';
import { formatINR } from '../utils/calculations';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { allCalcs, appTools, calcByPath, accentInk } from '../data/calculatorList';
import FinancialQuote from '../components/FinancialQuote';
import { schemes } from '../data/schemes';
import { calcNameKey } from '../utils/appUiCalcName';
import { useAppColors } from '../theme/useAppColors';
import { useBackClose } from '../utils/backStack';

/** Shown on the Government Schemes card (was a fixed "50+"). */
const CENTRAL_SCHEME_COUNT = schemes.filter((s) => s.governmentLevel === 'central' && s.isActive !== false).length;
import { useNotificationStore } from '../store/useNotificationStore';

// Old "recently used" entries: routes that now open another calculator. The tile shows that
// calculator's icon and colour (src/data/calculatorList.ts is the one source) under the old name.
const legacyRecent: Record<string, { path: string; label: string }> = {
    '/calculator/advanced-sip': { path: '/calculator/sip', label: 'Advanced SIP' },
    '/calculator/step-up-sip': { path: '/calculator/sip', label: 'Step-Up SIP' },
    '/calculator/goal-sip': { path: '/calculator/sip', label: 'Goal SIP' },
    '/calculator/ppf-advanced': { path: '/calculator/ppf', label: 'calculators.ppf.name' },
};

// Default items if history is empty (their colours come from the calculator list)
const defaultItems = [
    { label: 'EMI', icon: Calculator, path: '/calculator/loan-emi' },
    { label: 'SIP', icon: PieChart, path: '/calculator/sip' },
    { label: 'FD', icon: Star, path: '/calculator/fixed-deposit' },
    { label: 'Tax', icon: FileText, path: '/calculator/income-tax' },
];

/**
 * Search order: 0 exact name, 1 the name starts with the query, 2 a word of the name starts with it,
 * 3 exact keyword ("outstanding", "my loan"), 4 the name contains it ("age calculator" inside
 * "Mortgage Calculator"), 5 a keyword or the description contains it; -1 no match.
 */
function searchRank(q: string, name: string, desc: string, keywords: string[] = []): number {
    const n = name.toLowerCase();
    if (n === q) return 0;
    if (n.startsWith(q)) return 1;
    if ((' ' + n.replace(/[-–—/&(),.:]+/g, ' ')).includes(' ' + q)) return 2;
    const kws = keywords.map((k) => k.toLowerCase());
    if (kws.includes(q)) return 3;
    if (n.includes(q)) return 4;
    if (kws.some((k) => k.includes(q)) || desc.toLowerCase().includes(q)) return 5;
    return -1;
}

type SearchItem = { title: string; subtitle: string; icon: React.ElementType; color?: string; path: string; rank: number };
type SearchGroup = { id: 'calc' | 'scheme' | 'tool'; best: number; items: SearchItem[] };

export default function Home() {
    const navigate = useNavigate();
    const { t } = useTranslation();
    const { monthlyIncome, subscriptions } = useBudgetTrackerStore();
    const { isDark } = useAppColors();

    const [recentPaths, setRecentPaths] = useState<string[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [isSearching, setIsSearching] = useState(false);


    const loadRecent = useCallback(() => {
        try {
            const stored = JSON.parse(localStorage.getItem('fincalix_recently_used') || '[]');
            if (stored.length > 0) setRecentPaths(stored);
        } catch { }
    }, []);

    // Read recently-used with a delayed retry for Android WebView timing
    useEffect(() => {
        loadRecent();
        const timer = setTimeout(loadRecent, 300);
        return () => clearTimeout(timer);
    }, [loadRecent]);

    // Re-read when app comes back from background (Android)
    useEffect(() => {
        if (!Capacitor.isNativePlatform()) return;
        const listener = CapApp.addListener('appStateChange', ({ isActive }) => {
            if (isActive) loadRecent();
        });
        return () => { listener.then(l => l.remove()); };
    }, [loadRecent]);

    const searchResults = useMemo(() => {
        const empty = { groups: [] as SearchGroup[], total: 0 };
        const q = searchQuery.trim().toLowerCase();
        if (!q) return empty;
        const byRank = <T extends { rank: number; i: number }>(list: T[]) => list.filter((x) => x.rank >= 0).sort((a, b) => a.rank - b.rank || a.i - b.i);

        // Calculators plus the app's own screens (My Loans, expenses…), so "my loan" or "outstanding" finds the tracker.
        // The tool typed by its name comes first; a tool whose keyword is exactly what was typed comes before
        // tools that only contain the text somewhere.
        const calcResults = byRank([...allCalcs, ...appTools.filter(a => !allCalcs.some(c => c.path === a.path))].map((c, i) => {
            const title = t(c.nameKey);
            const subtitle = t(c.descKey);
            return { title, subtitle, icon: c.icon, color: c.color, path: c.path, category: c.category, i, rank: searchRank(q, title, subtitle, c.keywords) };
        }));

        const schemeResults = byRank(schemes.map((s, i) => ({
            title: s.name,
            subtitle: s.description,
            icon: Bookmark as React.ElementType,
            path: `/scheme/${s.id}`,
            i,
            rank: searchRank(q, s.name, `${s.description} ${s.ministry}`),
        })));

        const calcOnly = calcResults.filter(r => r.category !== 'tools').slice(0, 6);
        const utilityResults = calcResults.filter(r => r.category === 'tools').slice(0, 4);
        const groups: SearchGroup[] = [
            { id: 'calc' as const, best: 0, items: calcOnly },
            { id: 'scheme' as const, best: 0, items: schemeResults.slice(0, 4) },
            { id: 'tool' as const, best: 0, items: utilityResults },
        ].filter((g) => g.items.length > 0).map((g) => ({ ...g, best: g.items[0].rank }));
        // The group that holds the best match is listed first (typing "Age Calculator" shows the tool, not a loan).
        groups.sort((a, b) => a.best - b.best);

        return { groups, total: calcResults.length + schemeResults.length };
    }, [searchQuery, t]);

    const unreadCount = useNotificationStore(s => s.getUnreadCount());

    // Compute effective current balance from the SAME data source as BudgetTab:
    // 1. If user has bank accounts, sum their balances
    // 2. Otherwise derive from budget income - fixed expenses - actual spending
    // { value, invested }: invested is set only when the value is worked out from the budget
    // (income less fixed costs, spending and investments). Then the tile is labelled
    // "Cash left after investments" and shows the month's investments under it (owner,
    // 28 Nov 2026); a total of the user's bank accounts keeps "Current Balance".
    const balance = useMemo((): { value: number; invested: number | null; income: number; empty: boolean } => {
        // Salary-cycle aware "this month" window. With the default month
        // start day (1) getMonthRange(0) yields exactly the calendar month:
        // key === 'YYYY-MM' of today and start/end are the calendar month
        // bounds, so the fetched entries and budget are identical to the
        // previous getEntriesForMonth/calendar-key behavior. With a custom
        // start day N, the window is the current salary cycle and the
        // budget is the one stored under the cycle's STARTING month.
        const cycle = getMonthRange(0);
        const key = cycle.monthStr;

        // Priority 1: the user's own accounts, as the Accounts screen totals them: every account's
        // balance less the amount used on credit cards (money owed is not money the user has).
        // The month's entries: the income tile is the income logged this month (owner, 29 Nov 2026:
        // "Income this month", not the income planned in the Budget tab).
        const entries = getEntriesForDateRange(cycle.start, cycle.end);
        const summary = calculateSummary(entries);
        const accounts = getAllAccounts();
        if (accounts.length > 0) {
            const net = accounts.reduce((s, a) => s + (a.accountType === 'credit_card' ? -a.manualBalance : a.manualBalance), 0);
            return { value: net, invested: null, income: summary.totalIncome, empty: false };
        }

        // Priority 2: this month's entries, the same figure as the Monthly tab and the reports:
        // income logged less expenses logged (plus subscription billings not logged) less
        // investments. A planned budget is a plan, not money that came in or went out.
        if (entries.length > 0) {
            const subsBilled = getUnloggedSubsForRange(entries, subscriptions, cycle.start, cycle.end, getTodayStr());
            return { value: summary.totalIncome - (summary.totalExpenses + subsBilled) - summary.totalInvestments, invested: summary.totalInvestments, income: summary.totalIncome, empty: false };
        }
        // Nothing entered yet: no "₹0" that reads like a balance; the tiles ask for the first entry.
        return { value: 0, invested: null, income: 0, empty: true };
    }, [subscriptions]);
    const effectiveBalance = balance.value;
    const cashLeft = balance.invested !== null;

    // Income logged this month (same cycle as the Monthly tab).
    const displayMonthlyIncome = balance.income;

    const defaultTiles = useMemo(() => defaultItems.map(item => {
        const listC = calcByPath(item.path);
        return { ...item, label: listC ? t(listC.nameKey as any) : item.label, color: listC ? listC.color : '' };
    }), [t]);

    const quickCalcItems = useMemo(() => {
        if (recentPaths.length === 0) return defaultTiles;

        return recentPaths
            .map(path => {
                const calcInList = allCalcs.find(c => c.path === path);
                if (calcInList) return { label: t(calcInList.nameKey as any), path, icon: calcInList.icon, color: calcInList.color };
                // An old route: the icon and colour of the calculator it opens now, under its old name
                const legacy = legacyRecent[path];
                const target = legacy ? allCalcs.find(c => c.path === legacy.path) : undefined;
                if (!legacy || !target) return null;
                const aliasKey = calcNameKey(legacy.label);
                const label = t(legacy.label as any) !== legacy.label ? t(legacy.label as any) : aliasKey ? t(aliasKey as any) : legacy.label;
                return { label, path, icon: target.icon, color: target.color };
            })
            .filter((x): x is { label: string; path: string; icon: React.ElementType; color: string } => !!x)
            .slice(0, 6);
    }, [recentPaths, t, defaultTiles]);

    // If no valid recent items after filtering, fall back to defaults
    const displayItems = quickCalcItems.length > 0 ? quickCalcItems : defaultTiles;

    const closeSearch = () => { setIsSearching(false); setSearchQuery(''); };
    useBackClose(isSearching, closeSearch);
    const groupLook: Record<SearchGroup['id'], { title: string; head: string; chip?: string; chipClass?: string }> = {
        calc: { title: t('nav.calculate'), head: 'text-indigo-500' },
        scheme: { title: t('home.govSchemes'), head: 'text-violet-500', chip: t('home.scheme'), chipClass: 'bg-violet-100 dark:bg-violet-500/10 text-violet-600' },
        tool: { title: t('home.toolsUtilities'), head: 'text-emerald-500', chip: t('home.tool'), chipClass: 'bg-emerald-100 dark:bg-emerald-500/10 text-emerald-600' },
    };

    return (
        <div className="px-5 pt-14 animate-fade-in pb-20 max-w-md mx-auto">
            <div className="flex items-start justify-between mb-6">
                <div className="flex items-center gap-3">
                    <img src="/icons/fincalix-logo.jpg" alt="FinCalix" className="w-10 h-10 rounded-xl" />
                    <div>
                        <h1 className="text-2xl font-bold text-foreground">{t('home.welcome')}</h1>
                        <p className="text-muted-foreground text-sm mt-0">{t('home.tagline')}</p>
                    </div>
                </div>
                <button onClick={() => navigate('/notifications')} className="relative p-2.5 rounded-xl bg-card border border-border text-muted-foreground shadow-lg">
                    <Bell size={20} />
                    {unreadCount > 0 && (
                        <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">{unreadCount > 9 ? '9+' : unreadCount}</span>
                    )}
                </button>
            </div>

            {/* Global Search Bar */}
            <div className="relative z-50 mb-8">
                <div className={`flex items-center gap-3 px-4 py-3.5 rounded-2xl border transition-all ${isSearching ? 'bg-card border-violet-500 shadow-lg shadow-violet-500/10' : 'bg-muted border-border text-muted-foreground'}`}>
                    <Search size={18} className={isSearching ? 'text-violet-500' : 'text-muted-foreground'} />
                    <input
                        type="text"
                        placeholder={t('home.searchTools', 'Search any calculator...')}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onFocus={() => setIsSearching(true)}
                        className="flex-1 min-w-0 bg-transparent border-none outline-none text-sm text-foreground"
                    />
                    {isSearching && (
                        <button onClick={closeSearch} className="p-1 rounded-full bg-muted text-muted-foreground">
                            <X size={14} />
                        </button>
                    )}
                </div>

                <AnimatePresence>
                    {isSearching && (
                        <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 10 }}
                            className="absolute top-full left-0 right-0 mt-2 bg-card border border-border rounded-2xl shadow-xl overflow-hidden z-50 max-h-[60vh] overflow-y-auto"
                        >
                            {!searchQuery.trim() ? (
                                <div className="p-6 text-center">
                                    <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mx-auto mb-3">
                                        <Search size={20} className="text-muted-foreground" />
                                    </div>
                                    <p className="text-sm font-semibold text-muted-foreground">{t('home.searchHint')}</p>
                                    <p className="text-xs text-muted-foreground mt-1">{t('home.searchExample')}</p>
                                </div>
                            ) : searchResults.total > 0 ? (
                                <div className="py-2">
                                    {/* Calculators, government schemes and tools: the group with the best match first */}
                                    {searchResults.groups.map((group) => {
                                        const look = groupLook[group.id];
                                        return (
                                            <div key={group.id}>
                                                <p className={`px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider ${look.head}`}>{look.title}</p>
                                                {group.items.map((result) => (
                                                    <button
                                                        key={result.path}
                                                        onClick={() => { closeSearch(); navigate(result.path); }}
                                                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted transition-colors text-left"
                                                    >
                                                        {result.color ? (
                                                            <div className="w-10 h-10 flex-shrink-0 rounded-xl flex items-center justify-center" style={{ backgroundColor: `${result.color}15` }}>
                                                                <result.icon size={18} style={{ color: accentInk(result.color, isDark) }} />
                                                            </div>
                                                        ) : (
                                                            <div className="w-10 h-10 flex-shrink-0 rounded-xl flex items-center justify-center bg-violet-50 dark:bg-violet-500/10">
                                                                <result.icon size={18} className="text-violet-500" />
                                                            </div>
                                                        )}
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-start gap-2">
                                                                <h3 className="text-sm font-semibold text-foreground min-w-0 break-words">{result.title}</h3>
                                                                {look.chip && <span className={`text-[9px] ${look.chipClass} px-1.5 py-0.5 rounded font-bold uppercase flex-shrink-0 mt-0.5`}>{look.chip}</span>}
                                                            </div>
                                                            <p className="text-xs text-muted-foreground truncate">{result.subtitle}</p>
                                                        </div>
                                                    </button>
                                                ))}
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="p-8 text-center flex flex-col items-center justify-center">
                                    <div className="relative mb-4">
                                        <div className="absolute inset-0 bg-brand-purple/20 blur-xl rounded-full" />
                                        <span className="text-5xl relative">🔍</span>
                                    </div>
                                    <p className="text-sm font-semibold text-muted-foreground">{t('home.noResults')}</p>
                                    <p className="text-xs text-muted-foreground mt-1">{t('home.searchExample')}</p>
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Darken background when searching */}
            <AnimatePresence>
                {isSearching && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 0.5 }}
                        exit={{ opacity: 0 }}
                        onClick={closeSearch}
                        className="fixed inset-0 bg-background z-40"
                    />
                )}
            </AnimatePresence>


            <section className="mb-8">
                <div className="flex items-center justify-between mb-3 px-1">
                    <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t('home.myBudget')}</h2>
                    <button onClick={() => navigate('/expenses')} className="text-brand-purple text-xs font-bold">{t('home.viewAll')}</button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <button type="button" className="p-4 rounded-2xl bg-card border border-border group active:scale-95 transition-transform cursor-pointer text-left min-w-0 flex flex-col" onClick={() => navigate(balance.empty ? '/expenses/accounts' : '/expenses')}>
                        <div className="flex items-center justify-between mb-2">
                            <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-brand-purple/10 flex items-center justify-center text-brand-purple">
                                <Wallet size={14} />
                            </div>
                            <ChevronRight size={14} className="text-muted-foreground" />
                        </div>
                        {/* Label, then the month's investments, then the amount at the bottom: both tiles keep
                            their amounts on one line whatever the label length (the reports' order too).
                            With nothing entered yet, the tile asks for the accounts instead of showing ₹0. */}
                        <p className={`text-[10px] text-muted-foreground uppercase font-bold tracking-tighter leading-tight break-words ${cashLeft ? '' : 'flex-1'}`}>{cashLeft ? t('expenses.cashLeft') : t('home.currentBalance')}</p>
                        {cashLeft && <p className="text-[10px] text-muted-foreground font-semibold break-words mt-1 flex-1">{t('expenses.investmentsLabel')}: {formatINR(balance.invested ?? 0)}</p>}
                        {balance.empty
                            ? <p className="text-sm font-bold text-foreground mt-0.5 break-words" data-home-prompt>{t('home.addAccounts')}</p>
                            : <p className="text-base min-[400px]:text-lg font-bold text-foreground mt-0.5 break-words tabular-nums">{formatINR(effectiveBalance)}</p>}
                    </button>
                    <button type="button" className="p-4 rounded-2xl bg-card border border-border group active:scale-95 transition-transform cursor-pointer text-left min-w-0 flex flex-col" onClick={() => navigate(balance.empty ? '/expenses?tab=daily' : '/expenses?tab=monthly')}>
                        <div className="flex items-center justify-between mb-2">
                            <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-brand-green/10 flex items-center justify-center text-brand-green">
                                <TrendingUp size={14} />
                            </div>
                            <ChevronRight size={14} className="text-muted-foreground" />
                        </div>
                        <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-tighter leading-tight break-words flex-1">{t('home.incomeThisMonth')}</p>
                        {balance.empty
                            ? <p className="text-sm font-bold text-foreground mt-0.5 break-words" data-home-prompt>{t('home.addFirstEntry')}</p>
                            : <p className="text-base min-[400px]:text-lg font-bold text-foreground mt-0.5 break-words tabular-nums">{formatINR(displayMonthlyIncome)}</p>}
                    </button>
                </div>
            </section>

            {/* Daily quote — same quote the daily notification carries */}
            <FinancialQuote className="mb-8" />

            {/* The coloured tiles below carry white text; the generated theme sheet darkens a gradient
                that holds .text-white until white passes 4.5:1 on every colour stop, in both themes. */}
            <section className="mb-8">
                <motion.button
                    whileTap={{ scale: 0.97 }}
                    onClick={() => navigate('/schemes')}
                    className="w-full p-6 rounded-3xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-purple-700 border border-indigo-400/40 shadow-xl overflow-hidden relative group"
                >
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center text-white flex-shrink-0 group-hover:scale-110 transition-transform">
                            <HistoryIcon size={24} />
                        </div>
                        <div className="text-left min-w-0">
                            <h3 className="text-white font-bold">{t('home.govSchemes')}</h3>
                            <p className="text-white text-xs mt-0.5">{t('home.explore')}</p>
                        </div>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                        <span className="px-3 py-1.5 rounded-lg bg-white/10 text-white text-[10px] font-bold uppercase tracking-wider">{t('home.new2026', { n: CENTRAL_SCHEME_COUNT })}</span>
                        <span className="px-3 py-1.5 rounded-lg bg-white/10 text-white text-[10px] font-bold uppercase tracking-wider">{t('home.centralGovt')}</span>
                    </div>
                </motion.button>
            </section>

            {/* Financial Advisor & Goal Planner */}
            <section className="mb-8 grid grid-cols-2 gap-3">
                <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => navigate('/financial-advisor')}
                    className="p-4 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 border border-amber-400/30 shadow-lg text-left min-w-0"
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.2 }}
                >
                    <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center mb-2">
                        <Sparkles size={18} className="text-white" />
                    </div>
                    <h3 className="text-white font-bold text-sm break-words">{t('calculators.financialAdvisor.name')}</h3>
                    <p className="text-white text-[10px] mt-0.5">{t('home.financialAdvisorDesc')}</p>
                </motion.button>
                <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => navigate('/goal-planner')}
                    className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 border border-emerald-400/30 shadow-lg text-left min-w-0"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.3 }}
                >
                    <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center mb-2">
                        <Target size={18} className="text-white" />
                    </div>
                    <h3 className="text-white font-bold text-sm break-words">{t('calculators.goalPlanner.name')}</h3>
                    <p className="text-white text-[10px] mt-0.5">{t('home.goalPlannerDesc')}</p>
                </motion.button>
            </section>

            {/* Compare Scenarios */}
            <section className="mb-8">
                <motion.button
                    whileTap={{ scale: 0.97 }}
                    onClick={() => navigate('/compare')}
                    className="w-full p-4 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 border border-violet-400/30 shadow-lg flex items-center gap-4"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.35 }}
                >
                    <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center flex-shrink-0">
                        <GitCompare size={18} className="text-white" />
                    </div>
                    <div className="text-left flex-1 min-w-0">
                        <h3 className="text-white font-bold text-sm">{t('home.compareScenarios')}</h3>
                        <p className="text-white text-[10px] mt-0.5">{t('home.compareScenariosDesc')}</p>
                    </div>
                    <ChevronRight size={16} className="text-white/80 flex-shrink-0" />
                </motion.button>
            </section>

            {/* My Loans Tracker */}
            <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={() => navigate('/my-loans')}
                className="w-full mb-4 p-4 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 border border-violet-400/30 shadow-lg text-left flex items-center gap-4"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.35 }}
            >
                <div className="w-11 h-11 rounded-xl bg-white/20 flex items-center justify-center flex-shrink-0">
                    <Landmark size={22} className="text-white" />
                </div>
                <div className="min-w-0">
                    <h3 className="text-white font-bold text-sm">{t('myLoans.title')}</h3>
                    <p className="text-white text-[10px] mt-0.5">{t('myLoans.homeDesc')}</p>
                </div>
                <ChevronRight size={18} className="text-white/80 ml-auto flex-shrink-0" />
            </motion.button>

            {/* Business Tracker */}
            <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={() => navigate('/business-tracker')}
                className="w-full mb-4 p-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 border border-emerald-400/30 shadow-lg text-left flex items-center gap-4"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.37 }}
            >
                <div className="w-11 h-11 rounded-xl bg-white/20 flex items-center justify-center flex-shrink-0">
                    <Store size={22} className="text-white" />
                </div>
                <div className="min-w-0">
                    <h3 className="text-white font-bold text-sm">{t('biz.title', 'Business Tracker')}</h3>
                    <p className="text-white text-[10px] mt-0.5">{t('biz.homeDesc', 'Daily income & expenses for your business')}</p>
                </div>
                <ChevronRight size={18} className="text-white/80 ml-auto flex-shrink-0" />
            </motion.button>

            {/* Utility Tools */}
            <section className="mb-8 grid grid-cols-2 gap-3">
                <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => navigate('/world-clock')}
                    className="p-4 rounded-2xl bg-gradient-to-br from-blue-500 to-cyan-600 border border-blue-400/30 shadow-lg text-left min-w-0"
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.4 }}
                >
                    <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center mb-2">
                        <Globe size={18} className="text-white" />
                    </div>
                    <h3 className="text-white font-bold text-sm break-words">{t('calculators.worldClock.name')}</h3>
                    <p className="text-white text-[10px] mt-0.5">{t('home.worldClockDesc')}</p>
                </motion.button>
                <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => navigate('/calculator/age')}
                    className="p-4 rounded-2xl bg-gradient-to-br from-orange-500 to-pink-600 border border-orange-400/30 shadow-lg text-left min-w-0"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.45 }}
                >
                    <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center mb-2">
                        <Calendar size={18} className="text-white" />
                    </div>
                    <h3 className="text-white font-bold text-sm break-words">{t('calculators.age.name')}</h3>
                    <p className="text-white text-[10px] mt-0.5">{t('home.ageCalculatorDesc')}</p>
                </motion.button>
            </section>

            <section className="pb-6">
                <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3 px-1">
                    {recentPaths.length > 0 ? t('home.recentlyUsed') : t('home.quickCalculate')}
                </h2>
                <div className="grid grid-cols-2 gap-3">
                    {displayItems.map((item, i) => (
                        <motion.button
                            key={item.path}
                            whileTap={{ scale: 0.95 }}
                            onClick={() => navigate(item.path)}
                            className="flex items-center gap-3 p-4 rounded-2xl bg-card border border-border hover:border-slate-300 dark:hover:border-slate-600 transition-all shadow-sm min-w-0"
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: i * 0.1 }}
                        >
                            <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: `${item.color}15` }}>
                                <item.icon size={22} style={{ color: accentInk(item.color, isDark) }} />
                            </div>
                            <span className="text-foreground font-semibold text-sm text-left leading-tight min-w-0 break-words">{item.label}</span>
                        </motion.button>
                    ))}
                </div>
            </section>
        </div>
    );
}
