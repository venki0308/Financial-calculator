# FinCalix release notes

## Website (fincalix.com) — branch website/redesign, awaiting approval

- fincalix.com becomes a marketing site whose only call to action is the Google Play badge. The web app is no longer public: app routes 308 to their static page or to "/". The owner opens it with `?dev=true` (cookie `fincalix_dev`; `?dev=false` clears it).
- **To revisit: middleware runtime.** `middleware.ts` runs on Vercel's edge runtime. Vercel's build log calls edge "deprecated"; the Node.js runtime was tried on 17 Nov 2026 and returned HTTP 500 on every route (module load error), so edge stays. If Vercel announces removal of the edge runtime, move the gate to the Node.js runtime and re-run `node scripts/qa-landing.mjs` and `node scripts/landing/dev-mode-proof.mjs <preview URL>` before deploying.

## 1.3.3 (build 25), rebuilt with the new daily quotes

Play still showed 1.3.2 (24), so the owner chose (30 Nov 2026) to fold the new daily quotes into 1.3.3 (25) rather than number them 1.3.4 (26). The first 1.3.3 (25) files (app code aa23ba4) are marked -superseded in `builds/`. Everything listed under 1.3.3 below is included. `latestVersion` stays 1.2.9. Not uploaded to Play.

- **New daily quotes (owner's brief and style decisions, 30 Nov 2026).** All 366 lines rewritten in all six languages, each written natively by a writer working only in that language and checked by a separate native reviewer:
  - **Swami Vivekananda once a week** (52 days, including 12 January, his birthday and National Youth Day): his own English lectures and writings, first published between 1896 and 1919, translated freshly into each language. His name is shown on its own line under the quote, on the Home card and in the notification. Work, piece, source link and first publication year for each are in `COPYRIGHT_NOTES.md`, for legal review.
  - **Motivation lines** (about 60% of the other days), built on each language's own images and sayings, and **money wisdom** (about 40%), in the style of the approved samples.
  - Card and notification title: "Thought for the day" / నేటి స్ఫూర్తి / आज की प्रेरणा / இன்றைய ஊக்கம் / ಇಂದಿನ ಸ್ಫೂರ್ತಿ / ഇന്നത്തെ ചിന്ത.
- **Checks.** `scripts/qa-quotes.mjs` rewritten for the new rules (kinds, lengths, his own words traced to the source text, first publication by 1955, the name only on his lines, ideas spaced, calendar days, card = notification = bell). `scripts/quotes-review.mjs` writes the owner's sheet with a plain-English meaning beside every line.

## 1.3.3 (build 25), prepared 30 Nov 2026

1.3.2 (24) is in Play Console, so this is 1.3.3 (25). `latestVersion` in `public/config.json` stays 1.2.9. Full detail: `MEANING_AUDIT_REPORT.md`.

- **Meaning audit of every screen.** Does every label, input and result mean what it says? 521 findings (101 high, 261 medium, 159 low) from three fresh-eyes walkthroughs on the emulator, seven code reviews with independent recalculation, and a leftovers sweep. Every high and medium finding is fixed or was decided by the owner; the last two decisions (30 Nov 2026) are in: the Education Loan has an optional course + grace period with that interest added to the loan and the old-regime section 129 (earlier 80E) line, and with an opening date the PPF calculator counts the same 16 financial years as its tracker. Every calculation fix has a before → after and an independently computed case.
- **Rules checked on the official source first.** Income tax, Form 121 (earlier 15G/15H), gratuity rounding ("in excess of six months"), the EPF wage ceiling of ₹25,000, PPF financial years, SSY ₹50 multiples, SCSS, MIS, KVP, the gold loan bullet limit on the amount due at maturity, credit card rules, GST rates, the Maharashtra registration fee limit, MoSPI CPI.
- **Owner decisions applied.** No premium estimates, no predicted CIBIL score (a "What usually moves a score" list instead: usually helps, usually hurts, little effect), users' own card fee and reward rate, no market figures or advice badges, "Insurance Compare" renamed Health Cover Check (old address kept), the Budget Tracker folded into the expense tracker's Budget tab, fees that start at 0. Removed features are listed in the report.
- **Salary Hike.** The swapped mode names are fixed; the industry benchmark and every survey firm are gone; inflation is an editable field, "Inflation (CPI), as of Oct 2026", from MoSPI through `public/config.json` → `rates.inflation`. The name audit now also fails on survey firms and subscription brands.
- **Saved calculations reopen with their inputs.** A fixed tool id on every entry, `?saved=<id>` on every calculator, the mode shown on the Saved and History screens, and a start-up migration for names saved in all six languages by older builds. Remove and Clear all ask first.
- **Tax Year 2026-27.** "Tax Year 2026-27 (earlier called FY 2026-27 / AY 2027-28)" in the app, on the website and in the store listing (incometax.gov.in FAQ on the new Act).
- **Texts.** Language triage of every text in five languages (fixed only where the meaning was wrong, swapped, missing, misleading or left in English); the first-launch consent, global disclaimer, data safety and every calculator disclaimer now carry exactly the English clauses; "If there is any difference, the English version applies" in the consent. The acceptance moved to v5, so everyone sees the corrected consent once.
- **Reminders.** The monthly SIP reminder is back: once a month for each saved SIP, opening that SIP.
- **EMI to the nearest rupee (owner, 30 Nov 2026).** Every loan calculator, the tracker, My Loans, reminders, PDF, Excel and share text show the EMI rounded to the nearest rupee (₹5 lakh at 12% for 5 years: ₹11,122, was ₹11,123), with the last instalment clearing the balance to ₹0 and the note "Your lender may round the EMI slightly differently." Guard: when rounding down would leave the EMI no higher than the first month's interest (tiny loans over very long tenures), it is rounded up, so the balance always falls. Loans saved earlier keep their saved EMI. Every changed figure: `release-evidence/meaning/emi-rounding-figures.txt`.
- **Upgrade from build 24 (owner found the first one).** Data written by build 24 is now read correctly: 17 fixes (old CAGR history "200000.00%", unnamed or wrong headlines on old Saved/History cards, saves reopening in the wrong mode including GST saves made in Telugu, two-wheeler subsidy and duplicate loans, EPF/NPS years in My Loans, the Insurance Compare "recently used" tile, old estimated premiums). Opening a saved or history item no longer writes history (it was pushing old entries out). New gate: `scripts/qa-upgrade.mjs` with data recorded from the real build-24 app.
- **Headers stay at the top.** On every screen the header scrolled away and content ran under the status bar (since April 2026); fixed in the shared layout.
- **Test runs cannot hang the queue.** A screen case fails after 3 minutes, three in a row stop the run, a browser run holding the lock over 150 minutes fails and frees it; the lock has a heartbeat; `npm run qa` no longer stops other runs' Chrome.
- **Website.** 33 pages rewritten to match the app, the Tax Year wording on the tax pages, two dated /updates entries. No URL removed, redirected or noindexed.
- **New checks in `npm run qa`:** `qa-meaning` (mode names and independent results on every calculator), `qa-locales`, `qa-saved`, `qa-rule-reviews` (fails from 1 Feb 2027 until the Budget 2027 review is marked done).
- All new text in English, Hindi, Telugu, Tamil, Kannada and Malayalam.

## 1.3.2 (build 24) — prepared 27 Nov 2026

Makes the live loan tracker easy to find. The number is 1.3.2 (24) because it could not be confirmed from here whether build 23 was uploaded to Play Console; if it was not, 24 is still fine to upload (a skipped number does no harm). `latestVersion` in `public/config.json` stays 1.2.9.

- **"Already paying this loan?" card, right under Loan Tenure** on every loan calculator (Home, Car, Personal, Education, Loan EMI, Mortgage, Two-wheeler, Gold). Small until a start date is entered (title, one line, date field); then it shows today's position: EMIs paid, outstanding balance, principal paid, interest paid, EMIs left, expected closing month, the EMI date, and two buttons, "Save to My Loans" and "See full details". One shared component (`TrackerStartCard`, loans through `LoanTrackerCard`).
- **One place for the date.** The old date field at the bottom is gone. The bottom section shows the full tracker when a date exists, otherwise one line pointing up to the card.
- **Clear messages, not wrong numbers.** A future date, or a date so old that the loan would already be closed, shows a message and no figures. Gold loans in bullet or interest-only mode say that today's position needs a monthly EMI.
- **Tracker = schedule.** The live engine now reads the same schedule as the amortisation table (`positionAfterEmis`), including flat-rate loans; `qa-loan-engine` checks start today, 1 month ago, mid-loan, final month and after closure.
- **Investments: "Already investing?"** in the same position on SIP, RD, FD, PPF, SSY, Post Office TD, MIS, NSC, KVP, SCSS and the Goal Planner, with today's value and "See full details". Not on EPF, NPS, Lumpsum, Compound interest, SWP (their today's figures live inside the tracker component and EPF/NPS count the period from today, so the card would show unreliable numbers; see APP_IDEAS.md) and not on Simple interest (a borrowing screen).
- **Routing.** "Save to My Loans" opens My Loans with the loan selected, and Back returns to the calculator with the same loan (`?loan=<id>`). Tapping a loan in My Loans opens its calculator with the values and start date filled in ("View details" still opens the detail screen). EMI reminders open My Loans with that loan selected. Search finds My Loans for "loan tracker", "my loan", "outstanding", "balance". Back arrows on the loan detail screen go back instead of opening a second copy of My Loans.
- **Date field.** The app's own calendar everywhere (the white browser date box is gone), themed for dark and light, with a placeholder and a calendar icon.
- **No bank names, no bank rates (27 Nov 2026, owner's decision: they go stale and damage trust).** Removed from the app and the website: the bank and RBI rate notes (and their card on the loan, gold and FD screens), every bank, lender, insurer and fund name, "typical range" hints, lender fee percentages, every CIBIL-score-to-rate table and "you could save" figure, and the repo rate. `public/config.json` → `rates` now holds only the gold reference price and the government small-savings rates. Under each interest-rate field there is one neutral line: "Enter the rate your bank or lender has offered you. You'll find it in your loan offer or sanction letter." Default rates are plain starting numbers. Kept: government-notified rates with source and "Rates as of", RBI regulations (gold loan LTV limits) with the source link, the gold price as an editable reference with its date and source. New audit `node scripts/qa-no-bank-names.mjs` fails on a bank or lender name or bank-rate wording in any displayed text (6 languages, config, store listing, every built page and our own JS strings). **An RBI rate decision (next: 4 Dec 2026) needs no app or website edit.**
- **Usage statistics.** One new event, `tracker_card_used`, with `calculator_id` only (no date, no amount, at most once per calculator per session). Added to the privacy policy and Data & Privacy in all 6 languages (dated 27 Nov 2026) and to `PLAY_DATA_SAFETY.md`; the Data safety form answers do not change.
- **Full visual and navigation audit (28 Nov 2026).** Every screen (92, plus 36 overlays) in dark and light, empty and with results, measured from the rendered colours: 445 high and 7,409 medium findings before, 0 outside two documented exceptions after (`UI_AUDIT_REPORT.md` has the table; `release-evidence/ui-audit/index.html` is the contact sheet with before/after pairs).
  - Contrast: theme tokens corrected, palette text classes remapped per theme and fills or gradients under white text darkened by a generated sheet (`src/theme/readable.generated.css`), token classes now take opacity, placeholders, borders and disabled controls visible, native controls themed, the app calendar instead of native date inputs, in-app dialogs instead of `confirm`/`alert`.
  - One palette: semantic text tokens (success, warning, danger, info, accent); principal blue and interest amber on every chart, legend, tile, schedule and export legend, market returns green; one source for calculator accent colours.
  - Layout: bottom navigation in five equal columns, text wraps instead of overlapping at 1.3x font and in Telugu, 48 px touch areas on every button, link and tab.
  - Navigation: back arrows go back (business detail loop fixed), expense tabs and the calculator category live in the address, search ranks the tool name first and covers the app's own screens, outside links open in the in-app browser, unknown ids show a way back, Android Back closes an open sheet, dialog or calendar first.
  - New build gates: `node scripts/qa-ui-audit.mjs --ci` and `node scripts/qa-routes.mjs --ci`, both part of the new `npm run qa` (`scripts/qa-all.mjs`: builds, then runs every audit, the Chrome ones one at a time). Hard-coded colours: 2,129 → 933 in total, 1,690 → 496 in screens and components; budget `node scripts/ui-audit/hex-report.mjs --no-write --max 933 --max-ui 496` (may only go down).
- **Follow-up to the audit (28 Nov 2026, same build).**
  - The decorative rupee watermark on the mortgage result card is gone, with its allow-list entry.
  - "Delete Tracker" on a saved loan or goal now asks first (the same sheet as on My Loans); Android Back closes the question.
  - PDF reports of every calculator: white headings on a darker green, the footer note in dark grey at 7 pt, legend figures in whole rupees.
  - Expense report PDF: green, red, purple and amber figures and the small grey labels in darker shades that pass 4.5:1 on white and on the soft boxes; bars that carry a white percentage are darker; the spending calendar uses dark figures at 6.5 pt on every day.
  - Expense Excel: the payment method in words (UPI, Net Banking) instead of the stored code; investments are negative like expenses, so the amount column adds up to the PDF's "Cash left after investments".
  - Expense reports (owner, 28 Nov 2026): "Net Savings" / "Net Saved" / "Net" is now "Cash left after investments" in every PDF, always right after an Investments line or box, so investing does not read as losing savings; figures and signs unchanged. The Excel gains a Summary sheet with the same four lines. Texts in all 6 languages.
  - Expense tracker screens match the reports (owner, 28 Nov 2026): Daily, Weekly, Monthly, Yearly, Reports and Budget say "Cash left after investments" with Investments right next to it; Daily and the Reports cards are now two by two, Monthly and Budget always show the Investments line. The Reports "Last 6 Months" figure now takes investments off too, so it matches the Monthly tab and the PDF. The Home budget tile says "Cash left after investments" with the month's investments when it works the figure out from the budget, and keeps "Current Balance" when it shows the total of the bank accounts. Business tracker keeps "Net". Also: Home amounts one size smaller below 400 px so "₹1,20,000" no longer breaks at 1.3x; the Yearly "Total" label no longer runs into the amount in Telugu.
  - New audits: `node scripts/qa-exports.mjs` (part of `npm run qa`) opens one PDF and one Excel each from EMI, SIP and the expense report and checks figures, legends, colours and readability; `scripts/qa-routes.mjs` has a new section `actions` that clicks every delete, export and share control the crawl used to leave out.
- All new text in English, Hindi, Telugu, Tamil, Kannada and Malayalam.

## 1.3.1 (build 23) — prepared 23 Nov 2026

Build 22 (1.3.0) is already in Play Console. Build 23 changes the daily quotes, refreshes rates and scheme facts (24 Nov 2026) and moves the rates that change often into `public/config.json`. `latestVersion` in `public/config.json` stays 1.2.9 until a newer version is live on Play.

### Rates and scheme facts (24 Nov 2026)
- **Rates refresh without an app update.** Gold default price (IBJA 999 with its date), repo rate, small-savings rates and the bank/RBI rate notes (6 languages) now live in `public/config.json` → `rates` with a `ratesUpdated` date. The app uses the copy on fincalix.com when online and the built-in copy offline; a missing, malformed or older remote value falls back to the built-in one, group by group (`node scripts/qa-remote-rates.mjs`, 49 checks). "Rates as of <date>" shows on the rate notes, the gold calculator, the Post Office calculators and the loan tracker insight. The rate notes left the locale files (`rateCtx.*`).
- **Gold loan calculator:** default ₹12,495/g (IBJA 999, 23 Nov 2026; was ₹13,600), date shown under the input. The website's gold-loan page uses the same value.
- **Loan notes:** two-wheeler rates from the banks' own pages (SBI 11.85–15.85%, ICICI from 12%, HDFC from 14.50%; was "10–14%"); ICICI personal loan "9.99–10.25%" (its pages disagree). Notes titles no longer carry a month.
- **Schemes (official sources, with links and dates on the scheme screen):** PM-DAKSH merged into PMKVY (notice + "Merged" tag; no longer counted); PM-KUSUM, PMEGP and PMFME: approved period ended, continuation not yet announced; PM-KUSUM central subsidy 30% (50% NE/hill/island); Startup India ₹200 crore turnover, deep-tech, co-operatives, Section 140; PM Matru Vandana second girl child ₹6,000, JSY not JSSK; KCC concession up to ₹3 lakh, RBI KCC Directions from 1 Jan 2027, no built-in accident cover; NPS age 18–85, 20% annuity, names and PoP charges from 1 Dec 2026; PM Surya Ghar ends 31 Mar 2027 unless extended; Mudra guarantee fund to 2031; PM Vishwakarma registration through CSCs; PMEGP portal pmegp.msme.gov.in. "Last verified" updated (11 changed schemes 24 Nov, 38 checked 23 Nov).

### Daily quotes: simple, positive, no author (owner's brief, 23 Nov 2026)
- **No author is shown.** The Home card and the 7 AM notification show the quote alone, “quote”, in all six languages: no author line, no "(Kural 620)", no "Bengali proverb". Bell entries saved by older builds are shown without their author too. Author, source and URL stay in the data files as records only.
- **Classical verses are shown as their meaning in plain speech.** The 68 lines that used to appear as the poet's own verse to readers of that language (Telugu: Vemana, Baddena; Tamil: Thiruvalluvar, Bharati; Hindi: Kabir, Rahim; Kannada: Sarvajna, Basavanna; Malayalam: Poonthanam) are now one or two sentences of everyday language. The verse itself is kept in the data file as a `verse` reference field.
- **Everyday words in every language.** All 366 lines in Hindi, Telugu, Tamil, Kannada and Malayalam were re-read and rewritten at a Class 8 reading level, at most two short sentences, in the polite everyday "you". Bookish and Sanskrit-heavy words are replaced by the words people speak (for example Telugu ప్లాన్, లోన్, సంపాదన; Hindi पैसा, सब्र, कमाई).
- **Happy tone, including English.** 253 of the 366 English lines changed so that nothing scolds, blames, frightens or needs explaining, and old-style English is gone. 8 of them were replaced with new original lines about family, small steps, goals and peace of mind (days 71, 74, 76, 139, 216, 280, 324, 357). One quote per day, 366 in all, no duplicates.
- **Audit (`node scripts/qa-quotes.mjs`)** now fails if a displayed text contains an author or source name, a bracketed or dashed attribution, a verse or chapter number, or a marker of classical verse language (`scripts/qa-quotes-archaic.json`, a list per language that must also recognise the stored verses); if any line has more than two sentences; if the English uses a scolding or frightening word; or if the Home card and the notification stop sharing one formatter. The 180-character limit is unchanged.
- **Review sheet:** `node scripts/quotes-review.mjs` writes `quotes-review.xlsx` (git-ignored): every quote before and after, Telugu first, with a "Changed" column.

## 1.3.0 (build 22) — prepared 16 Nov 2026

Build 21 was 1.2.9. Build 22 was prepared as 1.2.9 too and renamed 1.3.0 on 18 Nov 2026 (owner's decision, before upload); it adds the fixes below. `public/config.json` `latestVersion` stays 1.2.9 until 1.3.0 is live on Play, then raise it to 1.3.0 so build 21 users see the update prompt.

### Fixed
- **Update prompts never appeared.** The app fetched `https://fincalix.com/config.json`, which redirects to `www` without a CORS header, so the request was blocked on every device and the app ran on built-in defaults (no update banner, no update notification, no force-update, no remote flags). The app now asks `https://www.fincalix.com/config.json` first and falls back to the apex.
- **Daily quotes** have real translations in Hindi, Telugu, Tamil, Kannada and Malayalam (they used to be English with a language tag), and the quote card is back on the Home screen.
- **Alerts:** the savings tip rotates weekly instead of repeating daily; tax alerts fire once per deadline with the AY 2026-27 dates; SIP reminders go only to users with a saved SIP; two EMI reminders on one day no longer overwrite each other; the "New schemes" toggle now works.
- **Post Office Time Deposit (17 Nov 2026).** Interest is now paid yearly with no interest on interest, as the scheme rules say; the app used to compound across years and overstated multi-year deposits (₹1 lakh for 5 years at 7.5%: ₹1,38,568, was ₹1,44,995). Same for a tracked TD in My Loans. The app and fincalix.com/post-office-td use one function.
- **Credit card GST note (17 Nov 2026)** in all six languages: "18% GST applies to credit card finance charges and fees" — the old text wrongly said RBI mandates it.
- **Gold loan limits near ₹2.5 lakh and ₹5 lakh (17 Nov 2026)** follow the RBI rule exactly: the limit depends on the loan's own size, so gold worth ₹3,05,000 gets ₹2,50,000 (was ₹2,44,000). The app and fincalix.com/gold-loan-calculator use one function.
- **Storage full is handled.** When device storage for the app fills up (about 19,000 expense entries), a save used to fail silently. Now a dialog in the user's language explains it and offers "Export backup"; the form stays open with the typed values. A warning appears from 80% usage.

### Security
- **CSV / Excel exports:** text cells that a spreadsheet would run as a formula (starting with `=`, `+`, `-`, `@`, tab or carriage return) get a leading apostrophe. Numeric cells, including negative amounts, are untouched. App-built signed figures such as `-3.2%` or `+₹1,200` are left as they are.

### Privacy
- **Usage analytics (Google Analytics) for every user, no switch (owner's decision, 18 Nov 2026).** As in earlier builds, analytics run for every user and there is no popup. An earlier test version of build 22 had a "Usage analytics" switch in Settings → Privacy; it is removed, with its code (ID deletion and queue deletion on switch-off) and translations. A test device that had switched it off stays off silently. The disclaimer, privacy policy, Data & Privacy, website and store listing now say plainly that FinCalix collects anonymous usage statistics, such as which features are used most, and that financial amounts are never sent (provider not named, owner 18 Nov 2026); no text offers an off switch. The disclaimer and privacy policy no longer claim the app "does not track usage". Checked by `node scripts/qa-consent-network.mjs`.
- **Cleaner usage data.** One `page_view` per screen with a single name (the duplicate `screen_view` events and the "SIP_Calculator"-style names are gone). New events on every calculator: `calculator_calculated` (once per completed calculation) and `report_exported` (PDF, Excel, CSV), with only `calculator_id`, `export_format` and `language`. Events raised offline are queued (max 200, 7 days) and sent later. Automated checks flag their events as test traffic (see `PLAY_DATA_SAFETY.md` for the report filter).
- **Only six events can be sent**, with an allow-list of parameters and no amounts or typed text (`src/services/providers/types.ts`). Google signals and ad personalisation are off.
- **Crashlytics and Firebase Messaging are removed.** They were linked into the app but had been unable to start since 1.2.2 (no Firebase config in the build).
- **Privacy texts corrected in all six languages:** disclaimer (now v4, so every user sees it again), privacy policy, Data & Privacy screen, landing page, static pages and the store listing draft. "Zero data collected", "no tracking" and "100% offline" are gone.
- App and website texts do not name the provider (owner, 18 Nov 2026): they say FinCalix collects anonymous usage statistics, such as which features are used most, processed by an analytics service on our behalf.
- Play Console answers for the Data safety form: `PLAY_DATA_SAFETY.md`.
- **One source for the legal pages (17 Nov 2026).** The app's Privacy Policy, Data & Privacy, Terms and About now show the website's text (`src/pages/legal/*`) in the app's own frame; the app gains a Data & Privacy (`/data-privacy`) screen. Body text is English with headings in hi/te/ta/kn, as on the website (Malayalam users see English). Absolute claims that were not literally true were corrected on both: "100% safe", "we collect no personal data at all", "we never had it", "absolutely zero access", "stores nothing on any server", "never leaves your device", "Optional" analytics. qa-landing 5c checks the app and website text match in every language.

### Daily quotes and reminders in the user's language (18 Nov 2026)
- **Native quote texts revised** (all 366, in hi/te/ta/kn/ml): natural modern wording instead of English sentence shapes, standard spellings of author names, everyday money words. Changed: Hindi 188, Telugu 235, Tamil 245, Kannada 243, Malayalam 339. Originals by Indian-language authors (Tirukkural, Bharati, Vemana, Baddena, Sarvajna, Basavanna, Kabir, Rahim, Poonthanam, proverbs) were checked word for word against online editions (Wikisource, Project Madurai, Kavita Kosh, Wikiquote) and kept verbatim; Sarvajna's Devanagari dandas replaced with Kannada punctuation. Every change and its back-translation is in `quotes-review.xlsx`.
- **Home card:** native-language quotes are no longer slanted (Indic scripts have no italic) or letter-spaced, and are a little larger with taller lines. Card heading reworded ("నేటి ఆర్థిక సూక్తి", "आज का वित्तीय विचार", …).
- **Morning quote notification at 07:00 IST** (was 08:00 phone time), title and quote in the user's language. **Evening "log today's expenses" reminder at 20:00 IST** (was 20:30, English only), now in the user's language. Both are on IST whatever the phone's time zone (`src/utils/istTime.ts`) and are rescheduled as soon as the language is changed in Settings. Checked by `node scripts/qa-notification-times.mjs`.

### Play review: government information and sources (18 Nov 2026)
Play rejected the listing under the Misleading Claims policy (government information without source links).
- **Settings → About → Sources & Disclaimer** (all 6 languages): "FinCalix is not a government app and does not represent any government entity", the 10 official sources (incometax.gov.in, indiabudget.gov.in, rbi.org.in, indiapost.gov.in, nsiindia.gov.in, epfindia.gov.in, pfrda.org.in, gst.gov.in, myscheme.gov.in, india.gov.in) and a disclaimer.
- **Schemes list and every scheme screen:** the same notice at the top with the official portal link (myscheme.gov.in on the list; the scheme's own portal in the scheme screen's fixed header).
- **"Official source"** on the 19 calculators that use government rules or rates (income tax, Form 16/TDS, salary hike, HRA, capital gains, LRS/TCS, GST, PPF, SSY, NSC, KVP, SCSS, Post Office MIS/TD/RD, EPF, NPS, gratuity, gold loan LTV). One list: `src/data/officialSources.ts`.
- Official links open in the in-app browser (Chrome Custom Tabs, `@capacitor/browser` 8.0.5).
- Broken scheme links replaced: PM-JAY → nha.gov.in/PM-JAY, PM-DAKSH → dosje.gov.in, NAPS → www.apprenticeshipindia.gov.in, PMEGP → www.kvic.gov.in, DAY-NRLM → www.rural.gov.in, MCGS-MSME source → www.ncgtc.in.
- Website: the notice and official links under the heading of every scheme page, /schemes and the tax and government-rate guides. Store listing draft: notice and source URLs in the full description.
- `node scripts/qa-links.mjs` checks all of it and that every official URL answers 200.

### Follow-up
- Follow-up: translate legal body text into hi/te/ta/kn/ml from the shared source; native-speaker review.

### Data refreshed (verified 16 Nov 2026)
- SBI home loans from 7.50%, SBI car loans 8.55–9.50%, SBI gold loan 9.30% bullet / 10.25% EMI.
- HDFC FD peak 6.60% (senior 7.20%); ICICI FD peak 6.50% (senior 7.10%).
- Gold default ₹13,600 per gram (24K).
- PM-KISAN 24th instalment (30 Oct 2026).
- NSAP renamed PM Samajik Sahayata Yojana; revised disability-pension rules apply once guidelines are issued (expected by mid-January 2027).

## Release checklist

1. Upload the build-22 bundle to Play Console and complete the rollout.
2. **Only after the Play rollout is live**, raise `latestVersion` in `public/config.json`. `latestVersion` and `minRequiredVersion` are deliberately unchanged in this branch: from this build on, the app really reads them, so raising `latestVersion` early would show "Update available" to users who cannot get the update yet. `minRequiredVersion` forces an update and `features.maintenanceMode` is live too — change them with care.
3. `config.json` is served with an explicit CORS header and a 5-minute cache on both hosts (live since 16 Nov 2026), so flag changes reach users within minutes.
4. Done 16 Nov 2026: `release/1.2.9-prep` was merged into `main` (`b21b693`) and production is built from `main` by Vercel.
5. Before uploading build 22: merge `privacy/consent-1.2.9` into `main` (this also publishes the corrected public privacy policy), then update the Data safety form in Play Console from `PLAY_DATA_SAFETY.md`. Rebuild the bundle only from the merged code.

## Applied 16 Nov 2026: `fincalix.com` is the primary domain

Needed so installs up to build 21 (which only know the apex URL) can read `config.json`. From this date every installed build reads the remote flags, so `latestVersion`, `minRequiredVersion` and `features.maintenanceMode` take effect for all users.

**Before**
- Vercel domain settings: `fincalix.com` redirected to `www.fincalix.com` (status code unset, so Vercel's default `307`); `www.fincalix.com` had no redirect and was the primary.
- `https://fincalix.com/config.json` answered `307` with no CORS header; `www` answered `200` with `max-age=3600`.
- Production deployment: `dpl_3U3gAQZPepesUT93tLvQzhMUJm3h` (`main` at `12e56d6`).

**Now**
- Vercel domain settings: neither domain has a domain-level redirect. `fincalix.com` serves the site.
- `www` redirects to the apex with a permanent `308` for every path except `/config.json`, through the first rule in `vercel.json` `redirects`. The redirect is in `vercel.json` and not in the domain settings because a domain-level redirect cannot exclude a path.
- `config.json` answers `200`, no redirect, `Access-Control-Allow-Origin: *`, `Cache-Control: public, max-age=300, must-revalidate` on both hosts.
- Production deployment: `dpl_H7skVxRFyadoxBmEwzNGEQvB947d`, built by Vercel from `main` at `b21b693` (it replaced `dpl_2k9sgtmWpscbokTbQDRSGfwqsTet`, the same code deployed from the release branch).
- Canonical tags, `og:url`, `sitemap.xml` and `robots.txt` already named the apex, so they now match the serving host.

**Rollback (in this order)**
1. Put the old build back: `vercel promote dpl_3U3gAQZPepesUT93tLvQzhMUJm3h --yes`. This removes the `www` redirect rule.
2. Restore the domain setting: `PATCH /v9/projects/prj_wbzg7pUSM255p2MCqLO8lU7C7Xts/domains/fincalix.com?teamId=team_zANG46vgiAOdQlSKiTEWbpQZ` with body `{"redirect": "www.fincalix.com"}` (through `vercel api`).

Doing step 2 while the `vercel.json` rule is still live would make the two redirects loop.

**Cloudflare**
- The apex is proxied through Cloudflare; `www` goes straight to Vercel.
- Cloudflare does not cache `config.json` (`cf-cache-status: DYNAMIC`) and passes its CORS and cache headers through unchanged.
- For file types Cloudflare caches by default (`.js`, `.css`, `.txt`, images) it rewrites the browser cache time to 4 hours on the apex. `sw.js` is sent by Vercel as `no-cache` but reaches browsers as `max-age=14400`. To stop that: Cloudflare dashboard, Caching, Configuration, Browser Cache TTL, choose "Respect Existing Headers".
