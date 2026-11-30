import { useEffect } from 'react';
import { Outlet, NavLink, useLocation } from 'react-router-dom';
import { Home, Calculator, FileText, Wallet, User } from 'lucide-react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';

import { Capacitor } from '@capacitor/core';
import { Download } from 'lucide-react';
import OldEntryNote from './OldEntryNote';

export default function Layout() {
    const location = useLocation();
    const { t } = useTranslation();
    // Scroll to the top on navigation: AppContent (src/App.tsx), for every route.

    // Fix ghost caret cursor bug in Android WebView when navigating
    useEffect(() => {
        if (
            document.activeElement &&
            (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')
        ) {
            (document.activeElement as HTMLElement).blur();
        }
    }, [location.pathname]);

    const isWeb = !Capacitor.isNativePlatform();
    const homePath = '/';

    const tabs = [
        { to: homePath, icon: Home, label: t('nav.home') },
        { to: '/calculators', icon: Calculator, label: t('nav.calculate') },
        { to: '/schemes', icon: FileText, label: t('nav.schemes') },
        { to: '/expenses', icon: Wallet, label: t('nav.expenses') },
        { to: '/profile', icon: User, label: t('nav.profile') },
    ];

    return (
        <div className="flex flex-col min-h-dvh app-container">
            {/* Sticky Web-to-App Install Banner for Search Engine Visitors */}
            {isWeb && (
                <div className="relative z-[10000] bg-gradient-to-r from-emerald-600 to-teal-700 text-white px-4 py-2 text-xs font-medium flex items-center justify-between shadow-md">
                    <div className="flex items-center gap-2 overflow-hidden">
                        <span className="text-base flex-shrink-0">📲</span>
                        <span className="truncate"><strong>FinCalix</strong>: {t('appUi.webBanner', '45+ Tools, 0 Ads & Works Offline')}</span>
                    </div>
                    <a
                        href="https://play.google.com/store/apps/details?id=com.fincalix.app"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="bg-white text-emerald-800 px-3 py-1.5 rounded-full font-bold text-xs hover:bg-emerald-50 transition-colors shadow-sm flex items-center gap-1.5 flex-shrink-0 ml-2"
                    >
                        <Download size={13} />
                        {t('appUi.getApp', 'Get App')}
                    </a>
                </div>
            )}

            {/* The page scrolls, not <main>: an overflow box here would stop every screen's sticky header. */}
            <main className="flex-1 pb-safe-nav">
                <Outlet />
                {/* A calculator reopened from an older build's entry that did not store every input says so. */}
                <OldEntryNote />
            </main>

            <nav data-bottom-nav className="fixed bottom-0 left-0 right-0 mx-auto w-full max-w-[428px] bg-white dark:bg-[#0F172A] border-t border-slate-200 dark:border-[#1E293B] z-[9999] safe-area-bottom">
                {/* Five equal columns, so a long label or a large system font can never push a tab off the screen. */}
                <div className="grid grid-cols-5 items-center h-20 px-1 pb-1">
                    {tabs.map(({ to, icon: Icon, label }) => {
                        const homeSubPages = ['/', '/app', '/financial-advisor', '/goal-planner', '/compare', '/world-clock', '/notifications', '/insurance-compare', '/health-cover-check', '/budget-tracker'];
                        const calcSubPages = ['/two-wheeler-loan', '/gold-loan', '/cibil-score', '/cibil-profile'];
                        const isActive = location.pathname === to ||
                (to !== homePath && location.pathname.startsWith(to)) ||
                (to === homePath && (homeSubPages.includes(location.pathname) || location.pathname.startsWith('/my-loans') || location.pathname.startsWith('/business-tracker'))) ||
                (to === '/calculators' && (location.pathname.startsWith('/calculator/') || location.pathname.startsWith('/insurance') || calcSubPages.includes(location.pathname))) ||
                (to === '/schemes' && location.pathname.startsWith('/scheme/')) ||
                (to === '/profile' && (location.pathname === '/settings' || location.pathname === '/about'));
                        return (
                            <NavLink key={to} to={to} className="flex flex-col items-center justify-center gap-1 py-1 px-0.5 min-w-0 min-h-[48px]">
                                <motion.div
                                    whileTap={{ scale: 0.85 }}
                                    className={`p-2 rounded-xl transition-colors duration-200 ${isActive ? 'bg-indigo-50 dark:bg-indigo-500/10' : ''}`}
                                >
                                    <Icon size={24} className={isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-[#94A3B8]'} strokeWidth={isActive ? 2.5 : 2} />
                                </motion.div>
                                <span className={`max-w-full truncate text-[10px] font-semibold ${isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-[#94A3B8]'}`}>{label}</span>
                            </NavLink>
                        );
                    })}
                </div>
            </nav>
        </div>
    );
}
