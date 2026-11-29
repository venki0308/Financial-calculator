import StorageGuard from './components/StorageGuard';
import { safeSetItem } from './utils/safeStorage';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { App as CapApp } from '@capacitor/app';
import { useSettingsStore } from './store/useSettingsStore';
import { usePageViewTracker } from './hooks/usePageViewTracker';
import { useScrollToTop } from './hooks/useScrollToTop';
import { useTrackCalculator } from './hooks/useTrackCalculator';
import { AnalyticsService } from './services/analyticsService';
import { setupErrorHandling } from './utils/errorHandler';
import { runBackHandler } from './utils/backStack';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CibilProvider } from './context/CibilContext';
import { FeatureFlagService } from './services/featureFlags.service';
import { UpdateChecker } from './components/UpdateChecker';
import { APP_VERSION } from './config/app';
import { Capacitor } from '@capacitor/core';
import { NotificationScheduler } from './services/NotificationScheduler';
import { startLiveRates } from './hooks/useLiveRates';
import { StatusBar, Style } from '@capacitor/status-bar';


// ─── Retry wrapper for lazy imports ────────────────────────────────────────
// When a chunk fails to load (stale cache after deploy, network hiccup, etc.)
// this retries up to 3 times with cache-busting, then forces a full reload.
function lazyRetry<T extends { default: any }>(
    factory: () => Promise<T>,
    retries = 3,
): Promise<T> {
    return factory().catch((err: Error) => {
        if (retries <= 0) {
            // All retries exhausted — if it's a chunk error, reload the page once
            const isChunkError = err.message?.includes('dynamically imported module')
                || err.message?.includes('Failed to fetch')
                || err.message?.includes('ChunkLoadError')
                || err.message?.includes('Loading chunk');
            if (isChunkError) {
                const reloadKey = 'fncx_chunk_reload';
                if (!sessionStorage.getItem(reloadKey)) {
                    sessionStorage.setItem(reloadKey, '1');
                    window.location.reload();
                }
            }
            throw err;
        }
        // Wait briefly then retry with cache bust
        return new Promise<T>((resolve) => setTimeout(resolve, 1000))
            .then(() => lazyRetry(factory, retries - 1));
    });
}

const lr = <T extends { default: any }>(factory: () => Promise<T>) =>
    lazy(() => lazyRetry(factory));

// App layout + main pages — lazy loaded with retry
const Layout                     = lr(() => import('./components/Layout'));
const Home                       = lr(() => import('./pages/Home'));
const Calculators                = lr(() => import('./pages/Calculators'));
const Schemes                    = lr(() => import('./pages/Schemes'));
const SchemeDetail               = lr(() => import('./pages/SchemeDetail'));
const ExpenseTracker             = lr(() => import('./pages/ExpenseTracker'));
const BankAccounts               = lr(() => import('./pages/BankAccounts'));
const RecurringTransactions      = lr(() => import('./pages/expenses/RecurringTransactions'));
const Profile                    = lr(() => import('./pages/Profile'));
const Settings                   = lr(() => import('./pages/Settings'));

// Calculator pages — lazy loaded with retry
const EMICalculator              = lr(() => import('./pages/EMICalculator'));
const SIPCalculator              = lr(() => import('./pages/SIPCalculator'));
const FDCalculator               = lr(() => import('./pages/FDCalculator'));
const CompoundInterestCalculator = lr(() => import('./pages/CompoundInterestCalculator'));
const IncomeTaxCalculator        = lr(() => import('./pages/IncomeTaxCalculator'));
const Form16TaxCalculator        = lr(() => import('./pages/Form16TaxCalculator'));
const SalaryHikeCalculator       = lr(() => import('./pages/SalaryHikeCalculator'));
const HRACalculator              = lr(() => import('./pages/HRACalculator'));
const RDCalculator               = lr(() => import('./pages/RDCalculator'));
const SimpleInterestCalculator   = lr(() => import('./pages/SimpleInterestCalculator'));
const LumpsumCalculator          = lr(() => import('./pages/LumpsumCalculator'));
const SWPCalculator              = lr(() => import('./pages/SWPCalculator'));
const STPCalculator              = lr(() => import('./pages/STPCalculator'));
const PRAGCalculator             = lr(() => import('./pages/PRAGCalculator'));
const CAGRCalculator             = lr(() => import('./pages/CAGRCalculator'));
const CapitalGainsCalculator     = lr(() => import('./pages/CapitalGainsCalculator'));
const LRSTCSCalculator           = lr(() => import('./pages/LRSTCSCalculator'));

// PPF / Retirement / Post-Office Calculators — lazy loaded with retry
const AdvancedPPFCalculator      = lr(() => import('./pages/AdvancedPPFCalculator'));
const NPSCalculator              = lr(() => import('./pages/NPSCalculator'));
const EPFCalculator              = lr(() => import('./pages/EPFCalculator'));
const GratuityCalculator         = lr(() => import('./pages/GratuityCalculator'));
const SSYCalculator              = lr(() => import('./pages/SSYCalculator'));
const NSCCalculator              = lr(() => import('./pages/NSCCalculator'));
const KVPCalculator              = lr(() => import('./pages/KVPCalculator'));
const POMISCalculator            = lr(() => import('./pages/POMISCalculator'));
const SCSSCalculator             = lr(() => import('./pages/SCSSCalculator'));
const POTDCalculator             = lr(() => import('./pages/POTDCalculator'));
const BreakEvenCalculator        = lr(() => import('./pages/BreakEvenCalculator'));
const OverdraftCalculator        = lr(() => import('./pages/OverdraftCalculator'));

// New Calculators — lazy loaded with retry
const PropertyCalculator         = lr(() => import('./pages/PropertyCalculator'));
const AdvancedMortgageCalculator = lr(() => import('./pages/AdvancedMortgageCalculator'));
const GSTCalculator              = lr(() => import('./pages/GSTCalculator'));
const ScientificCalculator       = lr(() => import('./pages/ScientificCalculator'));
const GoalPlanner                = lr(() => import('./pages/GoalPlanner'));
const AIFinancialAssistant       = lr(() => import('./pages/AIFinancialAssistant'));
const CompareCalculator          = lr(() => import('./pages/CompareCalculator'));
const AgeCalculator              = lr(() => import('./pages/AgeCalculator'));
const WorldClock                 = lr(() => import('./pages/WorldClock'));
const InsuranceCalculator        = lr(() => import('./pages/InsuranceCalculator'));
const InsuranceCompare           = lr(() => import('./pages/InsuranceCompare'));
const TwoWheelerLoanCalculator   = lr(() => import('./pages/TwoWheelerLoanCalculator'));
const GoldLoanCalculator         = lr(() => import('./pages/GoldLoanCalculator'));
const CibilScoreCalculator       = lr(() => import('./pages/CibilScoreCalculator'));
const CibilProfileSetup          = lr(() => import('./pages/CibilProfileSetup'));

// My Loans — lazy loaded with retry
const MyLoans                    = lr(() => import('./pages/MyLoans'));
const LoanDetail                 = lr(() => import('./pages/LoanDetail'));

// Business Tracker — lazy loaded with retry
const BusinessTracker            = lr(() => import('./pages/business/BusinessTracker'));
const BusinessDetail             = lr(() => import('./pages/business/BusinessDetail'));

// Support Pages — lazy loaded with retry
const PrivacyPolicy              = lr(() => import('./pages/PrivacyPolicy'));
const TermsOfService             = lr(() => import('./pages/TermsOfService'));
const About                      = lr(() => import('./pages/About'));
const SourcesDisclaimer          = lr(() => import('./pages/SourcesDisclaimer'));
const DataPrivacy                = lr(() => import('./pages/DataPrivacy'));
const DataSafety                 = lr(() => import('./pages/DataSafety'));
const SavedCalculations          = lr(() => import('./pages/SavedCalculations'));
const CalculationHistory         = lr(() => import('./pages/CalculationHistory'));
const BookmarkedSchemes          = lr(() => import('./pages/BookmarkedSchemes'));
const Notifications              = lr(() => import('./pages/Notifications'));
const ValidatorPage              = lr(() => import('./pages/ValidatorPage'));
const CreditCardAdd              = lr(() => import('./pages/expenses/CreditCardAdd'));
const CreditCardDetail           = lr(() => import('./pages/expenses/CreditCardDetail'));
const CreditCardPayoffCalculator = lr(() => import('./pages/CreditCardPayoffCalculator'));
const CreditCardInterestCalculator = lr(() => import('./pages/CreditCardInterestCalculator'));
const CreditCardCompare = lr(() => import('./pages/CreditCardCompare'));

// App-level modals — lazy loaded with retry (native app only)
const GlobalDisclaimerModal      = lr(() => import('./components/GlobalDisclaimerModal'));
// PdfActionSheet uses a named export (not default) so it needs the manual
// .then(m => ({ default: m.PdfActionSheet })) wrapper. Still goes through
// lazyRetry for chunk-load resilience.
const PdfActionSheet             = lazy(() => lazyRetry(() => import('./components/PdfActionSheet').then(m => ({ default: m.PdfActionSheet }))));

const NotFound                   = lr(() => import('./pages/NotFound'));

const LazyFallback = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', fontSize: '14px', color: '#666' }}>
        Loading...
    </div>
);

// ─── "Press back again to exit" (Home only) ───────────────────────────────
// Second back press within BACK_EXIT_MS exits the app; the toast always
// disappears BACK_EXIT_MS after it was shown.
const BACK_EXIT_MS = 2000;
// Used only when no bottom nav is found: the nav is 80px + 1px border + the
// system navigation-bar inset (env() or Capacitor's --safe-area-inset-bottom).
const BACK_TOAST_FALLBACK_BOTTOM = 'calc(93px + max(env(safe-area-inset-bottom, 0px), var(--safe-area-inset-bottom, 0px)))';

/**
 * Sits 12px above the app's bottom nav. The nav already includes the system
 * navigation-bar inset (3-button or gesture), so measuring its top edge keeps
 * the toast fully visible in both modes. Wraps to two lines when the text is
 * long (Telugu, Tamil, Malayalam) instead of running off the screen.
 */
function BackToast({ shownAt }: { shownAt: number | null }) {
    const { t } = useTranslation();
    const [bottom, setBottom] = useState(BACK_TOAST_FALLBACK_BOTTOM);
    useLayoutEffect(() => {
        if (shownAt === null) return;
        const navTop = document.querySelector<HTMLElement>('[data-bottom-nav]')?.getBoundingClientRect().top;
        setBottom(navTop && navTop > 0 && navTop < window.innerHeight
            ? `${Math.round(window.innerHeight - navTop + 12)}px`
            : BACK_TOAST_FALLBACK_BOTTOM);
    }, [shownAt]);
    if (shownAt === null) return null;
    return (
        <div
            key={shownAt}
            role="status"
            aria-live="polite"
            data-back-toast
            className="fixed left-1/2 -translate-x-1/2 z-[10000] animate-fade-in pointer-events-none"
            style={{ bottom, width: 'max-content', maxWidth: 'min(calc(100vw - 32px), 396px)' }}
        >
            <div className="px-5 py-2.5 rounded-2xl bg-card border border-border shadow-xl">
                <p className="text-foreground text-xs font-medium text-center leading-snug" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                    {t('app.backToExit', 'Press back again to exit FinCalix')}
                </p>
            </div>
        </div>
    );
}

function AppContent() {
    const darkMode = useSettingsStore((s) => s.darkMode);
    const navigate = useNavigate();
    const location = useLocation();
    const lastBackPress = useRef<number>(0);
    const [backToastAt, setBackToastAt] = useState<number | null>(null);
    const pathRef = useRef(location.pathname);
    pathRef.current = location.pathname;
    const navigateRef = useRef(navigate);
    navigateRef.current = navigate;
    const hideBackToast = useCallback(() => {
        setBackToastAt(null);
        lastBackPress.current = 0;
    }, []);

    // Every screen opens at its top, the ones outside Layout too (legal pages, Data & Privacy).
    useScrollToTop();
    usePageViewTracker();
    // Global "recently used" tracker — runs on EVERY navigation. The hook
    // filters to only paths that exist in the canonical `allCalcs` list, so
    // it covers all 37 calculators automatically (including ones whose paths
    // don't start with /calculator/, like /two-wheeler-loan and /gold-loan).
    useTrackCalculator();

    // Navigate to the route carried by a tapped native notification.
    // NotificationScheduler's tap listener writes the route to localStorage
    // ('fincalix_pending_nav') and fires 'fincalix:notification-nav'. The
    // mount-time consume covers cold starts; the event covers warm taps.
    useEffect(() => {
        const consumePendingNav = () => {
            const route = localStorage.getItem('fincalix_pending_nav');
            if (route) {
                localStorage.removeItem('fincalix_pending_nav');
                navigate(route);
            }
        };
        consumePendingNav();
        window.addEventListener('fincalix:notification-nav', consumePendingNav);
        return () => window.removeEventListener('fincalix:notification-nav', consumePendingNav);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // NOTE: the automatic daily backup boot task was removed on user
    // feedback — silent background file writes read as "cloud data
    // collection". Backup is now strictly user-initiated (Export/Import in
    // Settings) plus the disclosed pre-delete/pre-import safety snapshot.

    useEffect(() => {
        document.documentElement.classList.toggle('dark', darkMode);
        document.documentElement.classList.toggle('light', !darkMode);

        // Sync the native Android status bar with the current theme.
        if (Capacitor.isNativePlatform()) {
            try {
                StatusBar.setStyle({ style: darkMode ? Style.Dark : Style.Light }).catch(() => {});
            } catch (_) {
                // Ignore error if StatusBar plugin is not available
            }
        }
    }, [darkMode]);

    useEffect(() => {
        // Run data integrity check FIRST so any corrupt entries are repaired
        // before the rest of the app reads them.
        import('./utils/dataIntegrity').then(({ runDataIntegrityCheck }) => {
            const report = runDataIntegrityCheck();
            if (report.issues.length > 0) {
            }
            // Saved and history entries get their fixed tool id (older builds stored only a name,
            // sometimes in the user's language), so each one reopens its calculator with its inputs.
            import('./utils/savedCalcMigration').then(({ migrateSavedCalculations }) => { migrateSavedCalculations(); }).catch(() => {});
            // Materialize due recurring transactions (rent/EMI/salary rules)
            // AFTER integrity repair so we never write against corrupt stores.
            // Runs once per app open, native + web (pure localStorage). If it
            // creates entries while a tracker tab is visible, the tab picks
            // them up on its next mount (existing refreshKey/re-mount pattern).
            import('./utils/recurringStorage').then(({ materializeDueRecurring }) => {
                materializeDueRecurring();
            });
        });

        const initAnalytics = async () => {
            setupErrorHandling();
            await FeatureFlagService.load();
            await AnalyticsService.initialize();
        };
        initAnalytics();
        startLiveRates(); // rates from fincalix.com/config.json; built-in values when offline
        NotificationScheduler.initialize();

        // ── Android WebView Input Bug Fix ──────────────────────────────
        // Layer 2 (JS) defense — the native onActionModeStarted in
        // MainActivity.java is the primary kill-switch for the Android
        // clipboard toolbar. These JS handlers are a secondary safety net
        // and are deliberately skipped in the browser so web/dev-mode
        // testers keep the native right-click menu and text selection.
        if (!Capacitor.isNativePlatform()) return;

        // Prevent Android clipboard toolbar by clearing rogue selections
        const onSelectionChange = () => {
            const selection = window.getSelection();
            if (selection && selection.toString().length > 0) {
                const activeEl = document.activeElement;
                if (!activeEl || (activeEl.tagName !== 'INPUT' && activeEl.tagName !== 'TEXTAREA')) {
                    selection.removeAllRanges();
                }
            }
        };
        document.addEventListener('selectionchange', onSelectionChange);

        // Block context menu on ALL elements — the native ActionMode
        // override handles clipboard, so we don't need web context menus.
        const onContextMenu = (e: Event) => {
            e.preventDefault();
        };
        document.addEventListener('contextmenu', onContextMenu);

        // Prevent selectstart on non-input elements to stop Android
        // from ever starting text selection outside input fields.
        const onSelectStart = (e: Event) => {
            const target = e.target as HTMLElement;
            if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
                e.preventDefault();
            }
        };
        document.addEventListener('selectstart', onSelectStart);

        // On scroll/touchmove, blur the active input to dismiss any
        // lingering cursor teardrops that persist above followingfields.
        const onTouchMove = () => {
            const active = document.activeElement as HTMLElement;
            if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
                // Small delay so the scroll initiates before blur
                requestAnimationFrame(() => {
                    // Only blur if user is actually scrolling, not just adjusting
                    // the cursor position within the field.
                    const selection = window.getSelection();
                    if (selection) selection.removeAllRanges();
                });
            }
        };
        document.addEventListener('touchmove', onTouchMove, { passive: true });

        return () => {
            document.removeEventListener('selectionchange', onSelectionChange);
            document.removeEventListener('contextmenu', onContextMenu);
            document.removeEventListener('selectstart', onSelectStart);
            document.removeEventListener('touchmove', onTouchMove);
        };
    }, []);

    // ── Keyboard avoidance (Android/iOS) ──────────────────────────
    // Sets the WebView resize mode so the OS pushes content above the
    // soft keyboard, and scrolls focused inputs into view. Prevents
    // the keyboard from covering form fields on small phones.
    useEffect(() => {
        if (!Capacitor.isNativePlatform()) return;
        let kbShowSub: { remove: () => void } | undefined;
        let kbHideSub: { remove: () => void } | undefined;

        (async () => {
            try {
                const { Keyboard, KeyboardResize } = await import('@capacitor/keyboard');
                // 'native' mode: Android handles resize, content is pushed up
                await Keyboard.setResizeMode({ mode: KeyboardResize.Native });
                await Keyboard.setScroll({ isDisabled: false });

                // When keyboard shows, scroll the focused input into view
                kbShowSub = await Keyboard.addListener('keyboardWillShow', () => {
                    const el = document.activeElement as HTMLElement | null;
                    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
                        // Defer to next frame so layout has settled
                        requestAnimationFrame(() => {
                            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        });
                    }
                    document.body.classList.add('keyboard-visible');
                });
                kbHideSub = await Keyboard.addListener('keyboardWillHide', () => {
                    document.body.classList.remove('keyboard-visible');
                });
            } catch (err) {
                console.warn('[FinCalix] Keyboard plugin init failed', err);
            }
        })();

        return () => {
            kbShowSub?.remove();
            kbHideSub?.remove();
        };
    }, []);

    // The back-to-exit toast hides itself BACK_EXIT_MS after it was shown. The
    // timer belongs to the toast, so re-registering the back listener (or any
    // other effect) can never cancel it and leave the toast on screen.
    useEffect(() => {
        if (backToastAt === null) return;
        const id = setTimeout(() => setBackToastAt(null), Math.max(0, BACK_EXIT_MS - (Date.now() - backToastAt)));
        return () => clearTimeout(id);
    }, [backToastAt]);

    // Another screen opened: no toast, and the next back press on Home starts over.
    useEffect(() => { hideBackToast(); }, [location.pathname, hideBackToast]);

    // App sent to the background or brought back: no toast left over.
    useEffect(() => {
        const onVisibility = () => hideBackToast();
        document.addEventListener('visibilitychange', onVisibility);
        const subs = Capacitor.isNativePlatform()
            ? [CapApp.addListener('appStateChange', hideBackToast), CapApp.addListener('pause', hideBackToast), CapApp.addListener('resume', hideBackToast)]
            : [];
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            subs.forEach((s) => s.then((h) => h.remove()));
        };
    }, [hideBackToast]);

    // Android back: Home → toast, then exit on a second press within BACK_EXIT_MS;
    // any other screen → previous screen, no toast. Registered once.
    useEffect(() => {
        if (!Capacitor.isNativePlatform()) return;

        const backHandler = CapApp.addListener('backButton', () => {
            // An open sheet, dialog or calendar closes first; Back leaves the screen only when none is open.
            if (runBackHandler()) return;
            if (pathRef.current === '/') {
                const now = Date.now();
                if (lastBackPress.current && now - lastBackPress.current < BACK_EXIT_MS) {
                    hideBackToast();
                    CapApp.exitApp();
                } else {
                    lastBackPress.current = now;
                    setBackToastAt(now);
                }
            } else {
                navigateRef.current(-1);
            }
        });

        return () => {
            backHandler.then((h: { remove: () => void }) => h.remove());
        };
    }, [hideBackToast]);

    return (
        <>
            <BackToast shownAt={backToastAt} />
            <UpdateChecker />
            <StorageGuard />
            <Suspense fallback={LazyFallback}>
                <GlobalDisclaimerModal />
                <PdfActionSheet />
                <Routes>
                    {/* Support pages (no nav bar) */}
                    {/* Legal pages: the website's text (src/pages/legal/*) in the app's frame */}
                    <Route path="/privacy-policy" element={<PrivacyPolicy />} />
                    <Route path="/data-privacy" element={<DataPrivacy />} />
                    <Route path="/terms-of-service" element={<TermsOfService />} />
                    <Route path="/data-safety" element={<DataSafety />} />

                    {/* Main app — all routes public, no auth required */}
                    <Route element={<Layout />}>
                        <Route path="/" element={<Home />} />
                        {/* Alias kept for links from the redesign preview. On the web the app only
                            runs in dev mode (?dev=true cookie, middleware.ts). */}
                        <Route path="/app" element={<Home />} />
                        <Route path="/calculators" element={<Calculators />} />
                        <Route path="/schemes" element={<Schemes />} />
                        <Route path="/scheme/:id" element={<SchemeDetail />} />
                        <Route path="/expenses" element={<ExpenseTracker />} />
                        <Route path="/expenses/accounts" element={<BankAccounts />} />
                        <Route path="/expenses/recurring" element={<RecurringTransactions />} />
                        <Route path="/profile" element={<Profile />} />
                        <Route path="/profile/saved" element={<SavedCalculations />} />
                        <Route path="/profile/history" element={<CalculationHistory />} />
                        <Route path="/profile/bookmarks" element={<BookmarkedSchemes />} />
                        <Route path="/settings" element={<Settings />} />
                        <Route path="/notifications" element={<Notifications />} />
                        <Route path="/about" element={<About />} />
                        <Route path="/sources" element={<SourcesDisclaimer />} />

                        {/* Calculators */}
                        <Route path="/calculator/loan-emi" element={<EMICalculator />} />
                        <Route path="/calculator/sip" element={<SIPCalculator />} />
                        <Route path="/calculator/fixed-deposit" element={<FDCalculator />} />
                        <Route path="/calculator/compound-interest" element={<CompoundInterestCalculator />} />
                        <Route path="/calculator/income-tax" element={<IncomeTaxCalculator />} />
                        <Route path="/calculator/form16-tax" element={<Form16TaxCalculator />} />
                        <Route path="/calculator/salary-hike" element={<SalaryHikeCalculator />} />
                        <Route path="/calculator/hra" element={<HRACalculator />} />
                        <Route path="/calculator/recurring-deposit" element={<RDCalculator />} />
                        <Route path="/calculator/simple-interest" element={<SimpleInterestCalculator />} />
                        <Route path="/calculator/lumpsum" element={<LumpsumCalculator />} />
                        <Route path="/calculator/swp" element={<SWPCalculator />} />
                        <Route path="/calculator/stp" element={<STPCalculator />} />
                        <Route path="/calculator/prag" element={<PRAGCalculator />} />
                        <Route path="/calculator/cagr" element={<CAGRCalculator />} />
                        <Route path="/calculator/capital-gains" element={<CapitalGainsCalculator />} />
                        <Route path="/calculator/lrs-tcs" element={<LRSTCSCalculator />} />
                        <Route path="/calculator/step-up-sip" element={<Navigate to="/calculator/sip" replace />} />
                        <Route path="/calculator/goal-sip" element={<Navigate to="/calculator/sip" replace />} />
                        <Route path="/calculator/ppf" element={<AdvancedPPFCalculator />} />
                        <Route path="/calculator/nps" element={<NPSCalculator />} />
                        <Route path="/calculator/epf" element={<EPFCalculator />} />
                        <Route path="/calculator/gratuity" element={<GratuityCalculator />} />
                        <Route path="/calculator/sukanya-samriddhi" element={<SSYCalculator />} />
                        <Route path="/calculator/nsc" element={<NSCCalculator />} />
                        <Route path="/calculator/kvp" element={<KVPCalculator />} />
                        <Route path="/calculator/post-office-mis" element={<POMISCalculator />} />
                        <Route path="/calculator/senior-citizen-savings" element={<SCSSCalculator />} />
                        <Route path="/calculator/post-office-td" element={<POTDCalculator />} />

                        <Route path="/calculator/break-even" element={<BreakEvenCalculator />} />
                        <Route path="/calculator/overdraft" element={<OverdraftCalculator />} />

                        {/* New Calculators */}
                        <Route path="/calculator/property" element={<PropertyCalculator />} />
                        <Route path="/calculator/mortgage-calculator" element={<AdvancedMortgageCalculator />} />
                        <Route path="/calculator/advanced-sip" element={<Navigate to="/calculator/sip" replace />} />
                        <Route path="/calculator/gst" element={<GSTCalculator />} />
                        {/* /calculator/home-loan → EMICalculator defaults to the
                            Home Loan type for any path that isn't car/personal/education */}
                        <Route path="/calculator/home-loan" element={<EMICalculator />} />
                        <Route path="/calculator/car-loan" element={<EMICalculator />} />
                        <Route path="/calculator/personal-loan" element={<EMICalculator />} />
                        <Route path="/calculator/education-loan" element={<EMICalculator />} />
                        {/* The Budget Tracker was a cut-down copy of the expense tracker on the same data (owner, 29 Nov 2026): the address opens the Budget tab. */}
                        <Route path="/budget-tracker" element={<Navigate to="/expenses?tab=budget" replace />} />
                        <Route path="/goal-planner" element={<GoalPlanner />} />
                        <Route path="/financial-advisor" element={<AIFinancialAssistant />} />
                        <Route path="/ai-advisor" element={<Navigate to="/financial-advisor" replace />} />
                        <Route path="/compare" element={<CompareCalculator />} />
                        <Route path="/calculator/scientific" element={<ScientificCalculator />} />
                        <Route path="/calculator/age" element={<AgeCalculator />} />
                        <Route path="/world-clock" element={<WorldClock />} />
                        <Route path="/calculator/insurance" element={<InsuranceCalculator />} />
                        <Route path="/health-cover-check" element={<InsuranceCompare />} />
                        {/* Old address of the Health Cover Check (was "Health Insurance Comparison"): kept for bookmarks */}
                        <Route path="/insurance-compare" element={<Navigate to="/health-cover-check" replace />} />
                        <Route path="/my-loans" element={<MyLoans />} />
                        <Route path="/my-loans/:loanId" element={<LoanDetail />} />
                        <Route path="/business-tracker" element={<BusinessTracker />} />
                        <Route path="/business-tracker/:bizId" element={<BusinessDetail />} />
                        {/* /calculator/ppf-advanced kept as redirect to canonical /calculator/ppf
                            so any existing bookmarks / shared links don't 404. */}
                        <Route path="/calculator/ppf-advanced" element={<Navigate to="/calculator/ppf" replace />} />
                        <Route path="/two-wheeler-loan" element={<TwoWheelerLoanCalculator />} />
                        <Route path="/gold-loan" element={<GoldLoanCalculator />} />
                        <Route path="/cibil-score" element={<CibilScoreCalculator />} />
                        <Route path="/cibil-profile" element={<CibilProfileSetup />} />
                        <Route path="/expenses/credit-cards/add" element={<CreditCardAdd />} />
                        <Route path="/expenses/credit-cards/:id" element={<CreditCardDetail />} />
                        <Route path="/calculator/credit-card-payoff" element={<CreditCardPayoffCalculator />} />
                        <Route path="/calculator/credit-card-interest" element={<CreditCardInterestCalculator />} />
                        <Route path="/calculator/credit-card-compare" element={<CreditCardCompare />} />
                        <Route path="/dev/validator" element={<ValidatorPage />} />

                        {/* Sitemap short URL aliases — ensures Googlebot and direct links resolve cleanly */}
                        <Route path="/emi" element={<Navigate to="/calculator/loan-emi" replace />} />
                        <Route path="/home-loan" element={<Navigate to="/calculator/loan-emi" replace />} />
                        <Route path="/car-loan" element={<Navigate to="/calculator/car-loan" replace />} />
                        <Route path="/personal-loan" element={<Navigate to="/calculator/personal-loan" replace />} />
                        <Route path="/sip" element={<Navigate to="/calculator/sip" replace />} />
                        <Route path="/lumpsum" element={<Navigate to="/calculator/lumpsum" replace />} />
                        <Route path="/swp" element={<Navigate to="/calculator/swp" replace />} />
                        <Route path="/cagr" element={<Navigate to="/calculator/cagr" replace />} />
                        <Route path="/capital-gains" element={<Navigate to="/calculator/capital-gains" replace />} />
                        <Route path="/lrs-tcs" element={<Navigate to="/calculator/lrs-tcs" replace />} />
                        <Route path="/fd" element={<Navigate to="/calculator/fixed-deposit" replace />} />
                        <Route path="/rd" element={<Navigate to="/calculator/recurring-deposit" replace />} />
                        <Route path="/ppf" element={<Navigate to="/calculator/ppf" replace />} />
                        <Route path="/epf" element={<Navigate to="/calculator/epf" replace />} />
                        <Route path="/nps" element={<Navigate to="/calculator/nps" replace />} />
                        <Route path="/gratuity" element={<Navigate to="/calculator/gratuity" replace />} />
                        <Route path="/sukanya-samriddhi" element={<Navigate to="/calculator/sukanya-samriddhi" replace />} />
                        <Route path="/nsc" element={<Navigate to="/calculator/nsc" replace />} />
                        <Route path="/kvp" element={<Navigate to="/calculator/kvp" replace />} />
                        <Route path="/post-office-mis" element={<Navigate to="/calculator/post-office-mis" replace />} />
                        <Route path="/post-office-td" element={<Navigate to="/calculator/post-office-td" replace />} />
                        <Route path="/scss" element={<Navigate to="/calculator/senior-citizen-savings" replace />} />
                        <Route path="/income-tax" element={<Navigate to="/calculator/income-tax" replace />} />
                        <Route path="/hra" element={<Navigate to="/calculator/hra" replace />} />
                        <Route path="/gst" element={<Navigate to="/calculator/gst" replace />} />
                        <Route path="/expense-tracker" element={<Navigate to="/expenses" replace />} />
                        <Route path="/atal-pension" element={<Navigate to="/schemes" replace />} />
                    </Route>

                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </Suspense>
        </>
    );
}

export default function App() {
    // Legacy ?dev=true flag (older test scripts set it). The web app is now open
    // at /app for everyone and "/" is the pre-rendered website, so the flag no
    // longer changes what is shown; it is only kept so old links do no harm.
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('dev') === 'true') {
        safeSetItem('fincalix_dev_access', 'true');
    } else if (urlParams.get('dev') === 'false') {
        localStorage.removeItem('fincalix_dev_access');
    }
    return (
        <ErrorBoundary>
            <CibilProvider>
                <BrowserRouter>
                    <Suspense fallback={LazyFallback}>
                        <Routes>
                            {/* Every route, the legal pages included, is the app's (native, and dev mode in a
                                browser). fincalix.com serves its own static legal pages (src/landing/legal-pages.tsx)
                                with the same text. */}
                            <Route path="*" element={<AppContent />} />
                        </Routes>
                    </Suspense>
                </BrowserRouter>
            </CibilProvider>
        </ErrorBoundary>
    );
}
