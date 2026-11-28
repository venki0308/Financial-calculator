# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

FinCalix — an India-focused personal finance calculator suite. Single React codebase shipped as both a web app and a Capacitor-wrapped Android app (`appId: com.fincalix.app`). ~60+ calculator pages covering loans, taxes, deposits, retirement schemes, credit cards, and goal planning. All user data is stored locally (Zustand + `localStorage`); there is no auth or server-side persistence of user inputs.

## Commands

```bash
# Web dev server (Vite, port set by vite; listens on 0.0.0.0)
npm run dev

# Production build — type-checks first, fails the build on TS errors
npm run build                 # runs `tsc && vite build` (the app; this is what Android uses)
npm run build:web             # app + pre-rendered website at "/" (what Vercel runs; see Website below)
node scripts/landing/serve-dist.mjs   # serve dist/ like Vercel (vercel.json + middleware.ts) on http://localhost:4320

# Preview a production build locally
npm run preview

# Sync web build into the Android project (run after `npm run build`)
npx cap sync android
npx cap open android          # open in Android Studio

# Android release build (Windows-only helper; locates JDK + SDK, then gradle)
./build-release.bat           # produces app-release.apk and app-release.aab

# Every audit below in one command, for every build: builds app + website, then runs them all,
# the Chrome ones one at a time (stops leftover headless Chrome after each); exit 1 on any failure
npm run qa                    # = node scripts/qa-all.mjs  (--no-build, --offline, --only ui,routes)

# Standalone formula/QA audits — pure Node scripts, no test runner
node scripts/qa-calculators.mjs
node scripts/qa-expense-tracker.mjs
node scripts/qa-loan-engine.mjs
node scripts/qa-export-safety.mjs     # CSV/Excel formula-injection guard
node scripts/qa-remote-rates.mjs      # public/config.json "rates" (gold reference price, government small-savings rates only): valid, no bank or lender rates, safe fallback when missing/malformed/offline
node scripts/qa-no-bank-names.mjs     # no bank or lender name and no bank-rate wording in any displayed text: 6 languages, config, legal, store listing, every built page, llms.txt and our own JS strings (needs build:web; --source for source text only)
node scripts/qa-quotes.mjs            # 366 daily quotes: ids/days, 6 languages, ≤180 chars, script, only the quote displayed (no author/verse number), plain language (archaic markers, ≤2 sentences, no harsh words), sources on record, mix, day rule
node scripts/quotes-review.mjs        # quotes-review.xlsx (git-ignored): every quote before/after vs a git ref, Telugu first, "Changed" column
node scripts/qa-consent-network.mjs   # analytics events, no switch in Settings, offline queue (needs build:web + Chrome)
node scripts/qa-notification-times.mjs   # morning quote 07:00 IST + evening expense reminder 20:00 IST in any phone time zone, in the user's language
node scripts/qa-ui-audit.mjs --ci      # every screen x dark and light: text, icon, placeholder and chart contrast (WCAG AA, measured from rendered colours), native controls, sideways scroll, clipped or overlapping text (also Telugu at 1.3x font), 48 px touch areas; fails on any high or medium finding not in scripts/ui-audit/allow.json (needs build:web + Chrome). Without --ci: full run with screenshots into release-evidence/ui-audit/after, then node scripts/ui-audit/contact-sheet.mjs writes release-evidence/ui-audit/index.html. Options: --only a,=slug (several screens), --layout-themes dark,light (the 1.3x English and Telugu passes in both themes, with screenshots), --out <dir>
node scripts/qa-routes.mjs --ci        # navigation crawl: every route loads and survives a refresh, old addresses redirect, every registered tool is a route and is the first search result for its name, the back arrow of every screen returns to where the user came from, bottom navigation (needs build:web + Chrome). Without --ci: also clicks every navigation element, saved items, settings, external links, and (section `actions`) every delete, export and share control, each in a fresh profile: an export must save a real file (kept in release-evidence/ui-audit/exports/), a delete of saved data must ask first and Cancel must keep it
node scripts/qa-exports.mjs           # exported documents: one PDF and one Excel each from EMI, SIP and the expense report; every figure against an independent calculation, chart legends against their slices (principal blue, interest amber, returns green), every word of every PDF page at 4.5:1 or more and 6.5 pt or more, workbooks opened in Excel when installed; evidence in release-evidence/ui-audit/documents/index.html (needs build:web + Chrome + poppler). `--sweep <folder>` measures the readability of every other PDF saved by the actions section
node scripts/ui-audit/hex-report.mjs --max-ui <n>   # hard-coded colours in screens and components; the number may only go down (current budget: `HEX_BUDGET` in scripts/qa-all.mjs)
node scripts/ui-audit/gen-readable-css.mjs          # regenerate src/theme/readable.generated.css after changing surfaces or tokens
node scripts/emulator/emu-ui-native.mjs             # Android only: system bars per theme, hardware Back and the exit toast, in-app browser, a real notification tap, the delete question on a saved loan, 1.3x font (and F2: Home and every expense view in English and Telugu, dark and light, at 1.3x) (needs adb, a running emulator, the debug APK)
node scripts/qa-links.mjs             # Play Misleading Claims: "not a government app" notice + official sources (app, 6 languages, website) and every official URL answers 200 (Chrome fallback; --offline skips the network)
node scripts/qa-landing.mjs           # website: no-JS content, links, route targets, generated pages, sitemap, export banner, iPhone/QR (needs build:web + Chrome)
node scripts/qa-feature-pages.mjs     # website feature + scheme pages: independent maths (+ scripts/qa-features/*.mjs per group), figures on pages, JSON-LD, links/orphans, shared wording < 10% (needs build:web)
node scripts/landing/build-page-og.mjs   # per-page social cards → public/og/p (after build:web when pages are added or retitled; then build again)
node scripts/landing/indexnow.mjs --since <YYYY-MM-DD>   # AFTER a production deploy: tell IndexNow engines which URLs changed
node scripts/landing/round-trip-android.mjs   # old web app data → export (apex + www) → import on an Android emulator (needs adb, a running emulator, a debug APK)
```

There is no test framework, ESLint, or Prettier configured. Type-checking via `tsc` (run as part of `npm run build`) gates the build itself; `npm run qa` is the gate before every release (all audits, including the contrast check and the route crawl). Correctness for calculator math lives in the hand-written `scripts/qa-*.mjs` audits, which re-implement each formula independently and diff against the production util.

## High-level architecture

### Dual-target app shell (`src/App.tsx`)
The same React tree renders the app on Android and in the browser:
1. **Native (Capacitor)** — full app, all routes, Home at "/", wraps `AppContent` in `ErrorBoundary` + `CibilProvider` + `BrowserRouter`.
2. **Browser (owner testing only)** — fincalix.com is a marketing site; the app shell is never served publicly. Opening any URL with `?dev=true` sets the `fincalix_dev` cookie (`middleware.ts`, Vercel edge) and then "/" and every app route serve `/app.html` (noindex, no service worker, analytics flagged as test traffic). `?dev=false` clears it. Without the cookie, every app route 308s to a website page: its static guide (`/calculator/sip` → `/sip`), its category page (`/calculators/<slug>`), `/schemes/<id>`, or `/in-the-app` (noindex) for profile/settings screens; unknown paths get a real 404 (`dist/404.html`). The legal pages are pre-rendered static HTML (`src/landing/legal-pages.tsx`).

Every page is lazy-loaded through a `lazyRetry` helper that retries chunk-load failures up to 3× (with cache-bust) and falls back to a one-time full page reload. When editing routes or adding pages, keep them behind `lr(() => import(...))` — the retry wrapper is important for users on stale caches after deploys.

### Website (`/`, `landing.html`, `src/landing/`)
The public home page (and the 5 legal pages) is a separate Vite build (`vite.landing.config.ts`) pre-rendered to static HTML by `scripts/landing/prerender.mjs`; only the islands hydrate (theme switch, hero figure, mini-calculator, tool grid). Its only call to action is the official Google Play badge (header, hero, after the calculator, final band) with an install referrer per placement. It never ships with the Android app (`npm run build` does not build it). Rules:
- Legal text has one source for the website and the app: `src/pages/legal/{PrivacyPolicy,DataPrivacy,TermsOfService,About}.tsx` (each exports a `LegalDoc`: titles/dates in en/hi/te/ta/kn + `Body`; the app shows it in `AppLegalScreen`, the website in `LegalLayout`) and `src/pages/DataSafety.tsx` (i18n `dataSafety.*`). Edit wording only there; qa-landing 5c compares `[data-legal-content]` app vs website in every language.
- Figures and names come from the app: tools from `calculatorList.ts` (`allCalcs` + `appTools`, names from `en.json` at build time), schemes from `schemes.ts`, tax from `src/utils/incomeTax.ts`, EMI/SIP from `calculations.ts`. Never hand-type a count or figure in `src/landing/content.ts`.
- Routing (static pages, legal pages, app-route table, dev cookie) lives in `src/landing/seoRoutes.ts`, used by `middleware.ts`; after changing it run `node scripts/landing/sync-vercel-headers.mjs`. `node scripts/landing/dev-mode-proof.mjs` shows the dev-mode flow with screenshots.
- Route targets for app routes are generated: `scripts/landing/route-targets.mjs` reads every `<Route path>` in `App.tsx` plus the registry and writes `src/landing/routeTargets.generated.ts` (run by `sync-vercel-headers.mjs`; `--check` fails if stale). It throws on any route without a target, so a new route needs a registry category, a `ROUTE_OVERRIDES` entry or an `IN_APP_SCREENS` entry in `seoRoutes.ts`.
- Generated pages (`site.html`, `src/landing/SitePages.tsx`, `site-data.ts`, rendered by `renderSite()` in `entry-server.tsx`): `/calculators`, 7 category pages, `/schemes`, `/schemes/<id>`, `/in-the-app`, `/export-my-data`, 404. A scheme page is indexed only if verified since `SCHEME_VERIFIED_SINCE` and has ≥ `SCHEME_MIN_WORDS` of its own text; prerender logs the noindex ones. `dist/sitemap.xml` = `public/sitemap.xml` + every indexable generated page (scheme pages dated by `lastVerified`).
- Data export for old web-app users: `/export-my-data` (also served on www, excluded from the www→apex redirect) and a one-time banner (`exportBanner.ts`, key `fincalix_export_notice`: shown when `userData.ts` finds real records, back once 30 days after dismissal, never a third time). Both call the app's `exportBackup('download')`. The banner script is injected into the 24 static pages by prerender.
- Adding a page = adding a file: `scripts/landing/gen-feature-index.mjs` (run by `build:landing`) writes `features/generated*.ts` and `schemes/generated.ts` from `features/pages/*.tsx`, `features/calcs/c/<slug>.tsx` (one lazy chunk per calculator) and `schemes/content/<id>.ts`. A page ships only when its slug is in `seoRoutes.FEATURE_PAGES`; scheme files only when complete and parseable. App routes with the same address as a page are in `SHARED_PAGES` (public: page; dev cookie: app). Merged/ended schemes: `MERGED_PAGES` + `schemes/ended.ts`.
- Scheme pages: website-only verified content in `schemes/content/<id>.ts` (`SchemeContent`); a scheme page is indexed only with such content verified since `SCHEME_VERIFIED_SINCE`. On those pages the app's numeric facts are hidden (the verified table carries amounts). App data differences go in each file's `appIssues` and `APP_IDEAS.md`.
- Sitemaps: `sitemap.xml` is an index of `sitemap-pages.xml`, `sitemap-calculators.xml`, `sitemap-schemes.xml` with real lastmod. Also generated: `llms.txt`, `og-pages.json` (for the social cards). `robots.txt` allows search and AI-search crawlers; training-only crawlers are an owner decision. Trust pages: `/how-we-calculate`, `/updates` (`trust-content.ts`; add a dated entry for every reader-visible change). Facts behind every page: `seo/research/verified-*.md`; page-writer rules: `seo/AGENT_BRIEF.md`.
- Feature pages (`src/landing/features/`, slugs in `seoRoutes.FEATURE_PAGES`, one `FeatureDef` per file in `pages/`, collected by `registry.ts`): one search query per page, with the answer first, a live calculator island (`calcs/all.tsx`, hydrated lazily by `site-client.tsx`), tables, worked examples, "Rules we checked" with official links, FAQs (FAQPage JSON-LD), related links and a disclaimer. Rendered by `renderSite()`; the sitemap uses each page's `updated` date. Every figure is computed at build time by the app's functions or by `features/math.ts` (formulas copied from app screens; `qa-feature-pages.mjs` re-checks them and fails on a drift). Facts and their sources: `seo/research/verified-facts-*.md`; app problems found on the way go to `APP_IDEAS.md`, not into the app. An app route can point at a feature page through `APP_CANONICAL`; a merged scheme page 308s through `MERGED_PAGES`. A feature page replaces any `public/<slug>/` guide (delete it).
- Screenshots: `tools/marketing/capture.mjs` → `node scripts/landing/build-images.mjs` (committed WebP). OG image and header icon: `node scripts/landing/build-og.mjs`. Fonts: `node scripts/landing/fetch-fonts.mjs`.
- Analytics: same service and rules as the app; the website sends only `page_view` ("Website") and `play_badge_click` with `placement`.
- iPhone: the head script adds `ua-ios`; CTAs then show "Android only for now — there's no iPhone app yet." under the Play badge. The QR code (static SVG, `qrcode` at build time, referrer `qr`) shows only at ≥1024 px with a mouse.
- Theme: every website page (landing, generated, guide, legal, data-safety) is light on a first visit, whatever the device's dark-mode setting; never pick it with `prefers-color-scheme`. The header toggle saves `fincalix_web_theme` (separate from the app's `settings-storage`), applied before first paint by the inline `<head>` script in `landing.html`/`site.html`/`legal.html`/`datasafety.html` (also the theme-color). The legal pages reuse the app's screens through `setWebsiteTheme()` in `useAppColors.ts`, which the app never calls; the guide pages have only a light design.
- Phones: no website page may scroll sideways at 360 px (qa-landing checks every sitemap page). A table on a guide page (`public/<guide>/index.html`) goes inside `<div class="table-scroll" role="region" tabindex="0" aria-label="…">` so only the table scrolls.
- `public/sw.js` runs only inside the Android app; on any web host it is a kill switch (deletes caches, unregisters).
- Initial JS budget 120 KB gzipped (prerender.mjs fails the build above it).

### Government rates and the gold price (`public/config.json` → `rates`); no bank rates anywhere
**No bank or lender names and no bank, lender or market interest rates in the app or on the website** (owner's decision, 27 Nov 2026: they go stale and damage trust). That covers named banks, NBFCs, card issuers, insurers and fund houses, "typical range" hints, lender fee percentages, CIBIL-score-to-rate claims, and the level or direction of the repo rate, MCLR or EBLR. Calculators ask for the user's own rate with one neutral line under the rate field (`rates.enterLoanRate`, `enterDepositRate`, `enterCardRate`, `enterOdRate`); default rates are plain starting numbers with no label. What stays: government-notified rates (PPF, SSY, SCSS, NSC, KVP, Post Office, EPF) with source link and "Rates as of", law and regulation (tax, GST, RBI rules such as gold loan LTV limits) with the source link, worked examples that are plainly examples, and general education that names no bank and quotes no rate. Allowed names: Government, regulators and scheme operators (RBI, India Post, EPFO, PFRDA, IRDAI, SEBI, NHB, NABARD, SIDBI, MUDRA, NPCI, IBJA, CIBIL as the bureau) and the card network a user picks for their own card. `node scripts/qa-no-bank-names.mjs` fails the build on a name or on bank-rate wording. An RBI rate decision needs no edit anywhere.

`public/config.json` → `rates` holds only `ratesUpdated`, `gold` (the IBJA 999 reference price with its date; the editable default of the gold loan calculator) and `smallSavings` (the rates the Government notifies each quarter). The app fetches the file at start-up (`RemoteConfigService`, www then apex, 5 s timeout; the host's CORS header and 5-minute cache in `vercel.json` are unchanged) and uses the remote copy when online, the built-in copy (the same file at build time, imported by `src/data/liveRates.ts`) offline. `parseRates()` takes each group from the remote file only when valid, ignores anything else in it, and ignores a remote file older than the build. Screens read `useLiveRates()` / `useLiveDefault()` (`src/hooks/useLiveRates.ts`); never import a rate constant into an app screen. `src/data/rateEnvironment.ts` re-exports the built-in small-savings values for the website pages. **To update: edit `public/config.json` → `rates` and `ratesUpdated`, run `node scripts/qa-remote-rates.mjs`, push to `main`** (no app build needed; also rebuilds the website). Never change `latestVersion` in the same edit unless asked.

### Tracker card ("Already paying this loan?" / "Already investing?")
One shared card, `src/components/TrackerStartCard.tsx`, is the only place a start date is entered on a calculator. It sits directly under the tenure / duration input: small before a date (title, one line, date field), today's figures after it, plus "See full details" (scrolls to `TrackerFullSection`, which wraps the full tracker further down and shows a one-line pointer when there is no date). Loan calculators use it through `LoanTrackerCard` (figures from `calculateLiveLoanStatus`, EMI date, "Save to My Loans"); investment calculators pass their own `figures`. Rules:
- The live loan engine (`src/utils/loanStatusEngine.ts`, `positionAfterEmis`) must give the same figures as the amortisation schedule for the same inputs; `node scripts/qa-loan-engine.mjs` checks dated cases (start today, 1 month ago, mid-loan, final month, after closure).
- A future date, or one older than the tenure, shows a message in the card, never figures.
- Saved loans: `src/utils/trackerSave.ts` (`saveLoanTracker` writes both stores and remembers `calcRoute` and, for calculators that derive the loan amount, `calcInputs`). `?loan=<id>` on a loan calculator (`useLoanPrefill`) fills the saved loan in; `/my-loans?loan=<id>` selects it. The card puts `?loan=<id>` on the calculator's own address before opening My Loans, so Back and a refresh return to the same loan. EMI reminders use `/my-loans?loan=<id>`. A new loan calculator needs a `DEFAULT_ROUTE` entry there.
- Analytics: `trackTrackerCardUsed(calculatorId)` (event `tracker_card_used`, `calculator_id` only). Page addresses sent to analytics never include the query string.
- Under an interest-rate input there is only the neutral helper line (`rates.enterLoanRate` and its siblings); never a rate range, a month or a bank name.
- Emulator check: `node scripts/emulator/emu-tracker.mjs` (card before/after in Telugu and English, dark and light, save → My Loans → Back, My Loans tap, search, reminder route, every calculator with the card).

### Theme, colours and visibility
Both themes must pass WCAG AA on every screen: `node scripts/qa-ui-audit.mjs --ci` measures it from the rendered colours and fails the build otherwise. Rules:
- **Tokens, not hex.** CSS variables in `src/index.css` (each colour defined once as R G B channels, so Tailwind token classes take opacity: `bg-card`, `text-muted-foreground`, `border-border/50`) and the same values in `src/theme/colors.ts` through `useAppColors()` for inline styles and chart.js. The expense tracker has its own palette in `src/theme/expenseTheme.ts` (`onAccent` is the text colour on an accent fill).
- **One meaning per colour:** `c.success` / `--success-text` (positive amounts, paid, gain), `c.warning`, `c.danger` (errors, negative amounts, overdue), `c.info` (information, official-source links), `c.accent`. Charts: **principal / invested / deposited = `c.chartPrincipal` (blue), interest paid or earned = `c.chartInterest` (amber), market returns = `c.chartReturns` (green)** on every chart, legend, tile, schedule and export legend; further series `c.chart4`…`c.chart6`. The pair is safe for colour-blind users in both themes. A calculator's identity colour comes from `src/data/calculatorList.ts` only.
- **Palette classes are remapped per theme** by `src/theme/readable.generated.css` (generated: `node scripts/ui-audit/gen-readable-css.mjs`): coloured text classes become a shade that passes on that theme, and fills or gradients under white text are darkened until white passes. Inline hex colours are not covered: use the tokens.
- Native controls follow the theme (`color-scheme`, `accent-color`); dates use the app's `DateInput`, never `<input type="date">`; confirmations use the app's dialogs, never `window.confirm` / `alert`.
- Every `button`, link and tab gets an invisible 48 px touch area from the generated sheet; a clickable `div` must be a real `<button>`.
- Layout must hold at 360 px, at 1.3x system font and in Telugu: the bottom navigation is five equal columns; let text wrap instead of fixing heights.
- Navigation: back arrows go back (`navigate(-1)`, with a `replace` fallback when the screen was opened directly, as in `LoanDetail.tsx`); never push the parent list as a new screen. Outside links go through `openExternal()`. `node scripts/qa-routes.mjs --ci` checks every route, alias, search result and back arrow.
- A control that deletes saved data (a loan, a goal, a card, a business, a budget, everything) asks first with the app's own sheet or dialog, and Cancel keeps the data; the `actions` section of `scripts/qa-routes.mjs` clicks every such control.
- Exported PDFs follow the same rules as the screens: text at 4.5:1 or more and 6.5 pt or more (ink shades such as `INCOME_INK` in `expenseReportPDF.ts`; the lighter shades only for bars, dots and slices with nothing written on them), principal blue, interest amber, returns green, figures in whole rupees. `node scripts/qa-exports.mjs` measures it.
- In the expense tracker screens, the Home budget tile and the expense reports (PDF and Excel), income less expenses less investments is "Cash left after investments" (screens: `expenses.cashLeft`; reports: `pdfReport.netSavings` and `CASH_LEFT` in `expenseReportPDF.ts`), never "Net Savings", "Net Saved" or "Net", and an Investments line, tile or box always comes right before or next to it (owner, 28 Nov 2026). The business tracker keeps "Net" (a business's profit). The Home tile keeps "Current Balance" when it shows the total of the user's bank accounts.
- Evidence: `release-evidence/ui-audit/index.html` (git-ignored) is the contact sheet of every screen in both themes, with before/after pairs.

### State layer: Zustand stores (`src/store/`)
All persistent user state lives in Zustand stores with the `persist` middleware, each writing to a distinct `localStorage` key:
- `useCalculatorStore` — saved calculations + 50-entry rolling history
- `useExpenseStore`, `useBudgetTrackerStore`, `useLiveStatusStore` — money-tracking data
- `useSettingsStore` — theme/language/preferences (drives the `dark`/`light` class on `<html>`)
- `useSchemeStore` — bookmarked government schemes
- `useFeatureFlagStore` — mirrors remote-config values from Firebase
- `useNotificationStore`, `usePdfStore`, `useAuthStore`

`src/utils/dataIntegrity.ts` runs once on app start (in `App.tsx`) to repair any corrupt persisted entries **before** any store reads them. Treat this as a load-bearing side effect: if you add a store with user-content invariants, consider extending the integrity check.

### Capacitor-aware code paths
Anything that touches native APIs must gate on `Capacitor.isNativePlatform()`. Examples already in the tree: `StatusBar` theming, `Keyboard` resize handling, `App.backButton` for Android back-press (two-tap-to-exit on the home route), and the WebView clipboard/selection workarounds in `App.tsx`'s main `useEffect`. The clipboard toolbar suppression has a native kill-switch in `android/app/src/main/java/.../MainActivity.java` (`onActionModeStarted`); the JS listeners are a secondary defense — don't remove one while leaving the other.

### Calculator pages
Each calculator is a self-contained page under `src/pages/`. Shared helpers:
- Formulas → `src/utils/calculations.ts`, `taxEngine.ts`, `pragCalculations.ts`, `stpCalculations.ts`, `creditCardCalculations.ts`, `loanStatusEngine.ts`, `investmentStatusEngine.ts`.
- Shared UI → `GenericCalculator`, `NumberInput`, `DateInput`, `BottomSheet`, `ShareableCard`, `DisclaimerComponent`, `PdfActionSheet`.
- A few routes are aliases that redirect to a canonical page (e.g. `step-up-sip`, `goal-sip`, `advanced-sip`, `ppf-advanced` all `Navigate` to another route); `car-loan`/`personal-loan`/`education-loan` reuse `EMICalculator` directly. Preserve these when refactoring route tables.
- `useTrackCalculator` runs globally on every navigation and records "recently used" calculators by matching against the canonical list in `src/data/calculatorList.ts`. New calculator routes must be added there or they won't be tracked.

### Bundle splitting (`vite.config.ts`)
`manualChunks` is hand-tuned — each locale JSON is its own chunk, and heavy libs (Firebase, jspdf, xlsx, chart.js, framer-motion, i18next, react-dom/router, Capacitor) have dedicated vendor chunks. When adding a heavy dependency that's only used on one screen, add it to `manualChunks` so it doesn't land in `vendor-misc` and bloat the initial payload.

### i18n (`src/i18n.ts`, `src/locales/`)
Six locales: `en`, `hi`, `te`, `ta`, `kn`, `ml`. Only `en.json` is bundled; the others are fetched on demand when the user switches language. Use `switchLanguage(lang)` (not `i18n.changeLanguage` directly) — it loads the bundle before switching. `update-locales.js` / `update-loc.py` at the repo root are helpers for cross-locale key sync.

Daily quotes are NOT in the locale files: `src/data/quotes.ts` (types, day rule, loaders) + `src/data/quotes/catalog.json` (366 entries with English, source and attribution type) + `quotes/<lang>.json` (text and attribution per id), all loaded on demand. The day is the date's number on a leap-year calendar (29 Feb = 60, 31 Dec = 366), so the Home card (`FinancialQuote`) and the morning notification (`NotificationScheduler`, 07:00 IST via `src/utils/istTime.ts`; the evening expense reminder is 20:00 IST; both in the user's selected language and rescheduled when it changes) show the same quote on the same date for everyone. Indic quote text is never italic or letter-spaced on the card. Owner's rules since 23 Nov 2026 (1.3.1): **only the quote is displayed** (`formatQuote()` = “text”; no author, source or verse number on the card, in the notification or in the bell), and every line in every language is simple, positive, everyday spoken language (Class 8 reading level, at most 2 short sentences, nothing that scolds, frightens or needs explaining, no dash as punctuation). The 68 classical verses (Vemana, Baddena, Thiruvalluvar, Bharati, Kabir, Rahim, Sarvajna, Basavanna, Poonthanam) are shown as their plain meaning; the verse itself is kept only as the `verse` field in that language's file. `author`, `sourceRef`, `sourceUrl`, `by`, `sourceText` (the sourced line as first published) and `replacedSource` are records, never displayed. Sourced lines come only from public-domain authors (died before 1955, `scripts/qa-quotes-authors.json`) or labelled proverbs. `scripts/qa-quotes-names.json` (author/source names per language) and `scripts/qa-quotes-archaic.json` (markers of verse language per language) must never match a displayed text; run `node scripts/qa-quotes.mjs` after any change and `node scripts/quotes-review.mjs` for the owner's before/after sheet.

### Services (`src/services/`)
- `analyticsService.ts` + `src/lib/analytics.ts` wrap Google Analytics (Firebase JS SDK), which runs for every user from app launch; there is no consent popup and no switch in the app (owner's decision, 18 Nov 2026 — user texts say "anonymous usage statistics, such as which features are used most", never name the provider and must never offer an off switch; a test device with the old stored `"denied"` value stays off silently, see `src/utils/analyticsConsent.ts`), and only the events and parameters listed in `src/services/providers/types.ts` can be sent. There is no crash reporting. Events go through one helper, `src/lib/analytics.ts`: one `page_view` per screen (names in `src/hooks/usePageViewTracker.ts`), `trackCalculated()` (already called by the history store's `addHistory`, so a new calculator that saves history is covered), and `trackExported(filename)` (called by the shared save functions in the export utils). Allowed parameters per event live in `src/services/providers/types.ts`. Analytics are always called through the service, never direct Firebase SDK calls from components.
- `featureFlags.service.ts` + `remoteConfig.service.ts` — Firebase Remote Config, fetched once during `initAnalytics` in `App.tsx`.
- `DecisionEngine.ts`, `HealthScoreService.ts`, `InsightEngine.ts` — business-logic layer sitting above the stores (goal recommendations, financial-health scoring).
- `NotificationScheduler.ts` + `calcNotifications.ts` — wraps `@capacitor/local-notifications`.
- `providers/` contains a provider-abstraction seam (`types.ts` → `firebaseProvider.ts` / `futureProvider.ts`) anticipating a non-Firebase backend later.

### Android specifics
- Release signing config lives in `android/keystore.properties` (gitignored — see `.gitignore` in `android/`). Keystore is `fincalix-upload.jks` per the most recent commit.
- App version/build must stay synced in three places: `package.json` `version`, `src/config/app.ts` `APP_BUILD`, and `android/app/build.gradle` (`versionCode`/`versionName`). `build-release.bat` does not update these — bump by hand.
- `capacitor.config.ts` sets `backgroundColor: '#00000000'` so the native Activity's theme-aware background shows through. Don't change this to an opaque color; it will break dark-mode edges.

## Things to know before editing

- **New calculator** — create the page under `src/pages/`, add a lazy-loaded `Route` in `App.tsx`, register it in `src/data/calculatorList.ts` (otherwise "recently used" tracking silently drops it), and add any shared formula to `src/utils/calculations.ts` with a matching case in `scripts/qa-calculators.mjs`.
- **New persistent store** — use Zustand + `persist`, pick a unique storage key, and consider whether `src/utils/dataIntegrity.ts` should validate it on boot.
- **Routing changes** — several legacy URLs exist only as `<Navigate ... replace />` redirects to keep external bookmarks working. Remove at your own risk.
- The many `*.txt` and `*.log` files at the repo root (`tsc_output*.txt`, `build_error*.txt`, `errors.txt`, etc.) are scratch dumps from previous debugging sessions, not real artifacts. Ignore them unless asked.
