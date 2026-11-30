# App ideas and app issues (backlog)

Things found while building the website that belong in the Android app. Nothing here has been
changed in the app; each needs its own app release. Sources: `seo/research/verified-facts-2026-11-17.md`.

## Done in 1.3.3 (build 25), 30 Nov 2026: saved calculations (logged 28 Nov 2026 by the owner)

Done: every tool has a fixed id (`CalcItem.id`), every saved and history entry carries `calculatorId`, every
calculator reopens from `?saved=<id>` with its inputs (`useSavedPrefill`), the Saved and History screens show
the mode it was made in, and the start-up migration (`src/utils/savedCalcMigration.ts`) maps names stored in
all six languages by builds 22 to 24. Audits: `scripts/qa-saved.mjs` (ids, migration in 6 languages, no
translated stored names) and the reopen cases in `scripts/qa-meaning/*.mjs` (also after a refresh). The task
as it was logged:

**Saved calculations must reopen with their inputs filled, and must be linked to their calculator
by a fixed id, not by a translated name, with a migration for existing saves.**

What is there today (read on 28 Nov 2026, nothing changed):

- A saved calculation is `Calculation { id, calculatorType, inputValues, resultValues, timestamp }`
  in `useCalculatorStore` (`calculator-storage`, `savedCalculations`, at most 200; `history` has the
  same shape, 50 entries).
- `calculatorType` is free text written by each screen, in three styles: an English name
  (`'SIP Calculator'`, `'Loan EMI Calculator'`, `'FD Calculator'`), a short code (`'swp'`, `'rd'`,
  `'ci'`, `'cagr'`, `'epf'`, `'ssy'`, `'lumpsum'`), or the name **in the user's language**
  (`t('nps.calculatorType')`, `t('mortgage.calculatorType')`, `t('gst.calculatorType', { mode })`,
  `t('goldLoan.title')`, `t('tw.title')`, `t('property.flatPrice')` and others). 58 call sites.
- The Saved screen finds the calculator through `calcForSavedType()` (`src/data/calculatorList.ts`)
  and `calcNameKey()` (`src/utils/appUiCalcName.ts`), which only know English names and the short
  codes. A calculation saved while the app was in Hindi, Telugu, Tamil, Kannada or Malayalam by one
  of the translated call sites has no known calculator, so it cannot be opened.
- Opening a saved item only navigates to the calculator (`navigate(tool.path)`): the screen shows
  its default inputs, not the saved ones. Saved loans already work the right way
  (`?loan=<id>` + `useLoanPrefill`, `src/utils/trackerSave.ts`).

What the task must deliver:

1. A fixed `calculatorId` on every saved and history entry: the registry id from
   `src/data/calculatorList.ts` (one per calculator, never translated, never shown).
   `calculatorType` stays only as a label for old data.
2. Every calculator saves with its id and reopens from `?saved=<id>` with every input filled (one
   shared hook in the style of `useLoanPrefill`; `inputValues` keys named per calculator and kept
   stable). Back and a refresh return to the same saved item.
3. A migration for existing saves, run once at start-up next to `src/utils/dataIntegrity.ts`: map
   every known English name, short code and each translated name in all six languages to its id;
   keep entries that cannot be mapped (shown as "saved result", never deleted). Idempotent.
4. Audits: `scripts/qa-routes.mjs` section `saved` reopens one saved calculation per calculator and
   compares every input; a migration test with saves written in each of the six languages; no
   language-dependent text in any stored key (`grep` for `calculatorType: t(`).
5. Not in scope: changing what the calculators compute, or the Saved screen's design.

## Dated tasks

- **Due 1 Feb 2027: Union Budget 2027.** Review and update for Tax Year 2027-28 (earlier called FY 2027-28 /
  AY 2028-29): income tax slabs, rebate, standard deduction and surcharge; the Cost Inflation Index for
  2027-28 (CBDT, usually June to July: check again then); the Form 16, ITR and belated / revised return dates
  for Tax Year 2026-27. Files: `src/utils/incomeTax.ts`, the CII table in `src/utils/calculations.ts`,
  `src/utils/jobSwitchTax.ts`, the Income Tax and Form 16 screens, the website tax pages. Each rule against
  incometax.gov.in and the Finance Act 2027, with the tests. `npm run qa` fails from 1 Feb 2027 until
  `scripts/rule-reviews.json` → `budget-2027.reviewedOn` is set (`scripts/qa-rule-reviews.mjs`).

## Later tasks (owner, 29 Nov 2026, from the meaning audit)

- **Merge Subscriptions and Recurring transactions into one "Repeating payments" list** (finding G7-31).
  Today two features record the same kind of payment, and one payment can be counted twice. Until the merge,
  each card explains itself in one line and the app warns when the same amount and a similar name appear in
  both. The merge needs a migration of both stores and one place that adds the monthly amounts.
- **Apply surcharge in the capital gains calculation** (finding G1-45). The result card now says when the
  gain is above ₹50 lakh that surcharge is not included (up to 15% of the tax on capital gains). Applying it
  needs the user's total income, the surcharge tiers with the 15% cap for gains under sections 111A/112/112A
  (now sections 196/197/198 of the Income-tax Act 2025) and marginal relief, checked against incometax.gov.in.

## Decided by the owner on 30 Nov 2026 and done in 1.3.3 (build 25), kept for the record

- **Education Loan: study and grace period, 80E** (finding W1-45). Today the EMI starts at once. Recommendation:
  an optional "Course + grace period (months)" field, default 0, the interest of those months added to the loan
  (at the user's own rate; whether it is simple or compounded while studying is in the loan letter, so ask), and one plain line that
  education loan interest is deductible under section 129 of the Income-tax Act 2025 (earlier 80E) in the old
  regime for up to 8 years.
- **PPF calculator vs tracker** (from G4-N1). The tracker now follows the PPF Scheme 2019: an account opened
  during a year runs 16 financial years and matures on 1 April (opened 1 Jun 2024 → 1 Apr 2040, ₹45,12,736 with
  ₹1.5 lakh a year at 7.1%). The calculator above it still projects 15 yearly deposits (₹40,68,209), so the two
  figures differ for the same account. Recommendation: when a start date is entered, the calculator uses the same
  financial years as the tracker; without a date it stays at 15 yearly deposits with one line: "An account
  opened during the year runs 16 financial years. Enter the opening date to see your exact figures."

## Ideas

- **Next build (found after the 1.3.3 freeze, 30 Nov 2026): the browser-only install banner's "Get App"
  button** (src/components/Layout.tsx, `bg-white text-emerald-800`) reads 2.5:1 in dark theme because the
  generated readable sheet remaps its text to emerald-500 on the white button. Only in the owner's ?dev=true
  browser view, never in the Android app or on the website. Fix: give the button a fixed dark text colour
  that the remap leaves alone, then remove its two entries from scripts/ui-audit/allow.json.
- **Scheme "How to apply" steps name portals that did not answer on 18 Nov 2026** (plain text,
  not links; the link fields were replaced): PM-JAY "Check eligibility at pmjay.gov.in" (timed out;
  link now nha.gov.in/PM-JAY), PM-DAKSH "Register at pmdaksh.dosje.gov.in" (timed out), NAPS
  "apprenticeshipindia.gov.in" (only the www host works), PMEGP "Visit:
  https://www.kviconline.gov.in/pmegpeportal/" (DNS did not resolve; also in hi/te/ta/kn/ml
  scheme translations). Re-check and rewrite the steps from the official pages.

- **Moratorium support in the education loan calculator.** Interest during the course and grace
  period (simple or added to the principal), then EMIs. The website explains it with a worked
  example but does not claim the app models it (SEO plan §9, decision 1).
- **Move the formulas that live inside screens into `src/utils`** (step-up SIP, goal SIP, SSY,
  gold loan), so the website can import them instead of copying them into
  `src/landing/features/math.ts`. `scripts/qa-feature-pages.mjs` fails if a screen's formula changes.

## App issues — open

1. **"AY 2027-28"** in the tax disclaimer and labels (deferred by the owner, 17 Nov 2026): under the
   Income-tax Act, 2025 the year is "tax year 2026-27"; there is no assessment year.
2. **Gold loan default rate ₹13,600/g** (deferred by the owner, 17 Nov 2026) vs IBJA 999 ₹13,420/g
   on 17 Nov 2026. Refresh with the rate cycle.
3. **`getMinimumDue` comment** calls 5% of the balance the "RBI standard"; RBI only requires that
   the minimum due causes no negative amortisation.
4. **Mortgage disclaimer** cites "RBI Circular 2014" and "2–4%" charges on fixed-rate loans; the
   current source is the RBI (Responsible Business Conduct) Directions, 2025, paras 352–353, and
   the 2–4% figure has no source.
5. **Post Office TD "premature value"** in the live status (screen, My Loans, Loan Detail) uses the
   generic FD estimate (rate minus 1 point). The 2023 amendment's rules differ: no closure before
   6 months; savings rate before 1 year; shorter-term rate minus 2 points for 2/3-year TDs; a
   5-year TD only after 4 years, at the savings rate.

6. **Investment "today" figures** (found 27 Nov 2026 while adding the "Already investing?" card;
   the card shows what the full tracker below already showed, nothing was changed in the maths):
   - PPF and SSY with monthly, quarterly or half-yearly deposits: the status counts the whole
     year's deposit from day one of each account year, so a new monthly depositor sees a full
     year deposited. PPF also stops at 15 years whatever the chosen period, and its maturity date
     is opening date + 15 years (the real one is 1 April after 15 full financial years).
   - RD: the status credits interest at quarter ends while the schedule accrues monthly
     (₹5,000 × 12 months at 6.7%: tracker maturity ₹62,555, main result ₹62,210).
   - FD: the status uses a 365-day basis, so its maturity value differs by a few rupees from the
     main result. Post Office TD "value today" includes yearly interest already paid out.
   - EPF and NPS (`LiveInvestmentTracker`): the period is retirement age minus current age counted
     from the past start date, so time left and the projected value are off. Simple interest: the
     tracker ignores the interest-free switch. These screens did not get the card for this reason.
   - Goal Planner: today's value assumes today's recommended SIP was paid since the start date.
   - POMIS: the tracker saves the uncapped amount while the status uses the capped one.
7. **Screen title "My Loans"** is "मेरे ऋण" (hi) and "నా రుణాలు" (te), the bookish word; the new
   card's buttons follow the title. If the owner prefers "लोन" / "లోన్లు", change the title and the
   two buttons (`tracker.save`, `tracker.openSaved`) together.

## App issues found during the SEO programme (17 Nov 2026) — open, not shown on any website page

6. **RD live status overstates maturity** — `investmentStatusEngine.calculateRdStatus` compounds whole
   quarters: ₹100/month, 60 months, 6.7% → app ₹7,176.14, scheme ₹7,136.58 (₹1,500 → ₹1,07,642 vs
   India Post ₹1,07,049). NSRD Scheme 2019 para 9 table. The RD screen's own formula is correct.
7. **KVP live status one month long** — `calculateKvpStatus` uses Math.ceil: 7.5% → 116 months; NSI says 115.
8. **KVP premature-encashment rows too high** — `KVPCalculator.tsx` compounds at the full rate; the scheme
   pays fixed table values (NSI Table-2 at 6.9%: ₹1,154 per ₹1,000 at 2½ years; app ≈ ₹1,181).
9. **KVP doubling months at past rates** — Math.round formula gives 125/114/111 months at 6.9/7.6/7.8%;
   NSI says 124/113/110 (only if a user types those rates).
10. **PPF live-status withdrawal base** — `calculatePpfStatus` uses 50% of the year-4 balance; the rule is
    50% of the lower of the balance at the end of the 4th preceding year or the preceding year (PPF Scheme 2019 para 10).
11. **c-scss record** (`src/data/schemes.ts`) — eligibility omits the 3-month window and the cap at retirement
    benefits; "NRIs not eligible" is not in the scheme text; documents omit PAN, photo and the employer certificate.
12. **RD screen "+0.5% senior" toggle** on the Post Office RD default — the scheme has no senior rate.
13. **Asset allocation rounding** — `src/constants/assetAllocation.ts` `suggestAllocation` returns 101% for some
    young aggressive profiles (e.g. age 25, aggressive, wealth goal → 76/0/10/0/10/5).
14. **`calculateTaxBenefits` field names** still say 80C/24 (Income-tax Act 2025: s.123 / s.22); the EMI
    screen's "most banks recommend 40%" text has no source.
15. **Gratuity screen** (`GratuityCalculator.tsx`): counts a leftover of exactly six months as a full year
    (`fraction >= 0.5`; Code on Social Security s.53(2) counts only a part "in excess of six months"): 7 years
    6 months at ₹30,000 → app ₹1,38,462, correct ₹1,21,154. Treats 4 years 240 days as eligible (s.53(1): five
    years). Tax part assumes a ₹20 lakh exempt limit under "s.10(10)" (1961 Act; not verified under the 2025 Act).
16. **c-nps record** — eligibility says age 18–70 (now 18–85); benefits say minimum 40% annuity (now 20% for
    non-Government subscribers, PFRDA amendment 16 Dec 2025). /schemes/c-nps now redirects to /nps.
17. **EPF screen assumption** — always sends 8.33% (capped) to EPS; someone who joined above the wage ceiling
    is not an EPS member. The website states the EPS-member assumption.
19. **Overdraft over-limit penal interest** — `OverdraftCalculator.tsx` charges `excess × (rate + excessPenaltyRate)`.
    RBI Responsible Business Conduct Directions para 351 bans penal interest (all loans from 30 Jun 2024); only a
    separate, non-capitalised penal charge is allowed. ₹10 lakh limit, ₹11 lakh drawn, 10.5%, 30 days: app adds
    ₹1,027 penalty interest. (The website caps drawings at the limit.)
20. **Fixed-rate foreclosure charge** — a hard-coded, unsourced 3% (`loanStatusEngine.ts` default, `LoanDetail.tsx`,
    `LiveLoanStatus.tsx`), labels still cite "RBI 2014".
21. **Card "Interest-free period"** (`CreditCardAdd.tsx`) shows statement-to-due days only; RBI counts it from the
    transaction date (card Directions para 5(16)).
22. **`cibil.*` texts** — unsourced claims (35% weighting, "1 in 5 reports has errors") and an outdated Jan 2025 citation.
23. **Smart Planner tax** — `AIFinancialAssistant.tsx:estimateAnnualTax` omits surcharge: gross ₹60L → app ₹14,11,800,
    correct ₹15,52,980 (compareSalaryTax). Same up to ₹50L. (The website caps salary below the surcharge band.)
24. **Insurance texts** — en.json `ins.life.recSubtitle` "Human Life Value method — IRDAI advisor standard" and an
    "IRDAI advisor consensus" label (IRDAI sets no 15×/20× rule); `ins.advisor.csr*` bands say "Source: IRDAI Annual
    Report" but that report has no per-insurer ratio; the life tab's 80C label should be s.123; a Smart Planner code
    comment calls the 40% EMI limit an "RBI guideline".
25. **Dead code** — `HealthScoreService` and `InsightEngine` are used only by `expenses/DashboardTab.tsx`, which nothing imports.
26. **Capital gains: cost of improvement not indexed** — `calculations.ts:computeCapitalGains` indexes the
    purchase cost but not the improvement cost (Income-tax Act 2025 s.197(3)). Land bought Jun 2010 for ₹20 lakh,
    ₹10 lakh improvement in FY 2015-16, sold 17 Nov 2026 for ₹1 crore: app ₹9,10,000, correct ₹8,08,992. (The
    website's calculator fixes improvement at ₹0, so no wrong figure is published.)
27. **Salary hike surcharge** — `SalaryHikeCalculator.tsx:estimateTaxOnIncome` applies no surcharge above ₹50 lakh:
    ₹48 lakh + 10% → app extra tax ₹1,49,760, correct ₹2,68,476. (The website uses compareSalaryTax.)
28. **GST screen** still offers 12% and 28% as standard slabs (rates in force since 22 Sep 2025: 5/18/40%, plus
    special rates); en.json `hra.newRegimeDisabledBody` cites "Section 115BAC" (now s.202).
29. **(Fixed in 1.3.1 build 23, 24 Nov 2026: PM-DAKSH merged notice + `isActive: false`, PMEGP portal, Startup
    India ₹200 crore, and the PMMVY, KCC, NPS, Mudra, PM Vishwakarma, PM Surya Ghar app records. Still open below:
    MGNREGA, Vidyalaxmi and DAY-NRLM portal links, NMMS 55%, e-Shram age.)** PM-DAKSH shown as active — merged into PMKVY from 2024-25 (PIB, 22 Oct 2026). Set `isActive: false` on
    `c-pmdaksh` in `src/data/schemes.ts` (the website already leaves it out via `src/landing/schemes/ended.ts`;
    the edit to the shared data file was not made in the SEO run). Also update the app's official links:
    c-mgnrega → vbgramg.dord.gov.in, c-vidyalakshmi → pmvidyalaxmi.co.in, c-pmegp → pmegp.msme.gov.in,
    c-daynrlm → lokos.dord.gov.in; Startup India turnover limit ₹200 crore (s.140 of the 2025 Act, not 80-IAC);
    NMMS 55% in Class VII; e-Shram has no upper age limit.
18. **Scheme records** — differences found on official portals are listed in each website scheme file's
    `appIssues` (src/landing/schemes/content/*.ts), e.g. PMKVY age 15–59 (app 15–45), DDU-GKY placement 70%
    (app 75%), PM-SYM income-tax-payer exclusion missing, Tele MANAS second number 1-800-891-4416 missing.
    The website shows the verified versions; the app's records need the same corrections.

## App issues — fixed in the shared code during the SEO programme (17 Nov 2026; needs an Android rebuild)

- **EMI schedules kept charging after an early payoff.** `generateAmortization` (used by
  `calculateReducingEMI`, 46 call sites) recorded full EMIs on a zero balance once the rounded-up EMI had
  cleared a small loan before its last month, overstating total interest (₹10,000 at 24% for 30 years: ₹62,159
  shown, ₹43,830 correct). Now the clearing month pays only what is left and later rows carry ₹0 (one row
  per month is kept). Typical loans are unchanged to the rupee (₹30 lakh at 8.5% for 20 years: ₹32,48,210).
  qa-calculators 2Y. Live calculators on the website could show the wrong figure, so it was fixed now.

## App issues — fixed for 1.3.0 (build 22), 17 Nov 2026

- **Post Office TD overstated multi-year deposits** (compounded across years). Now the scheme
  rule — compounded quarterly, paid yearly, no interest on interest — in one function,
  `calculatePOTD` (src/utils/calculations.ts), used by the app screen, the tracked-TD status
  (`calculateFdStatus` with `payout: 'yearly'`) and fincalix.com/post-office-td. ₹1 lakh for 5
  years at 7.5%: ₹1,38,568 (was ₹1,44,995).
- **"RBI mandates 18% GST"** (`ccInterest.gstNote` in all six languages, the card screen's PDF
  note): now "18% GST applies to credit card finance charges and fees", no RBI attribution.
  Hindi/Telugu/Tamil/Kannada/Malayalam wording needs the native-speaker review already planned.
- **Gold loan limits near ₹2.5 lakh and ₹5 lakh.** The cap now follows the loan's own size
  (`goldLoanMaxLoan`, `goldValueForLoan`, shared with the website): gold worth ₹3,05,000 gets
  ₹2,50,000 (was ₹2,44,000). Whole rupees are rounded down so a figure never exceeds the limit.
- **Next build: SIP Step-Up and Goal trackers saved by build 24** stored the Basic tab's monthly amount and rate, so their My Loans figures are not the plan the user saw; they cannot be repaired (the real values were never stored): consider the "older version" line on their My Loans detail.
- **Next build: overdraft type of build-24 saves** (business, personal, salary, FD) now shows as plain "Overdraft"; same figures, only the name is lost (stored as odType, still in the data).
