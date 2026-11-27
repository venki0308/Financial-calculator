# FinCalix palette analysis

Generated on {{date}} by `node scripts/ui-audit/palette-analysis.mjs --write` from `scripts/ui-audit/palette-analysis.src.md`.
The prose is written by hand; every table of ratios, colour differences and class counts is computed by the script
(WCAG 2.1 contrast, Machado 2009 colour-blind matrices, CIEDE2000). Nothing in `src/` was changed. This is a proposal.

Companion file: `hex-report.md` (every hard-coded colour: {{total}} in total, {{uiTotal}} in screens, components and index.css).

Reading the tables: **pass** = 4.5 or more (normal text). **large only** = 3.0 to 4.49 (allowed only for text of 24 px, or 18.66 px bold, and for icons). **FAIL** = below 3.0.

---

## 1. Summary

1. **There are four colour systems, and they disagree.** (a) CSS variables in `index.css` used through Tailwind classes (`bg-card`, `text-muted-foreground`): 4,064 class uses. (b) `src/theme/colors.ts` through `useAppColors()`: 45 files. (c) `expenseTheme.ts`: 12 files. (d) fixed colours: 4,245 Tailwind palette classes, 1,205 `brand-*` / `dark-*` classes and {{total}} literals. In the light theme (a) and (b) are swapped: `--background` is white and `--card` is #F8FAFC, while `c.bg` is #F8FAFC and `c.card` is white, and the page itself (`html.light body`) is #F8FAFC. A `bg-card` card on the light page has no fill of its own; 149 elements work around it with `bg-white dark:bg-card`.
2. **219 token classes do nothing.** `tailwind.config.js` maps tokens to a bare `var(--x)`. Tailwind 3 cannot add opacity to that, so `border-border/50` (44 uses), `bg-muted/30` (25), `text-foreground/60` (14), `bg-background/80` (10), `bg-primary/10` (7) and 41 more class names produce no CSS. Proof: the built `dist/assets/index-*.css` has `.border-border` and `.bg-muted` but no `.border-border\/50` and no `.bg-muted\/30`. An element with `border border-border/50` therefore gets Tailwind's default border, #E5E7EB, in both themes: a bright line on a dark card.
3. **Positive amounts fail contrast in the light theme.** `text-brand-green` (285 uses) and `text-emerald-500` (202) are #10B981: 2.54 on white. `text-amber-500` (157): 2.15. `text-red-500` (156): 3.76. `text-brand-blue` + `text-blue-500` (191): 3.68. All pass on the dark card. The colours were chosen for dark mode and reused unchanged in light mode.
4. **Muted text fails in both systems.** `c.textMuted` is 2.56 on the light card and 3.07 on the dark card (111 uses). An `index.css` patch turns `text-slate-500` and `text-slate-600` into #94A3B8 in the light theme (2.56; 104 uses). `--muted-foreground` passes on white (4.76) and fails on `--muted` (4.34). Expense tracker `textMuted`: 2.52 light, 2.90 dark (158 uses).
5. **White labels on green and amber fail in both themes**: 2.54 on #10B981, 2.15 on #F59E0B. 11 of the 31 gradients that carry white text have a stop below 3.0 (emerald-500 > teal-500 is used 8 times: 2.49). In the dark expense tracker a fixed `#fff` label sits on #4ADE80 (1.74), #F87171 (2.77) and #A78BFA (2.72).
6. **Principal and interest use five different pairs.** Principal is green on 3 pies and blue everywhere else; interest is amber, red, violet or green. The EMI screen shows interest in amber on screen and in red in its own PDF. The green + amber pair of the EMI, Mortgage and Gold-loan pies is weak for protanopia (dE 14.8, lightness contrast 1.18). The SCSS pair (blue + violet) is the same colour for deuteranopia (dE 1.8).
7. **The bottom navigation** shows the active tab in #4F46E5 on #0F172A in dark mode (2.84) and the inactive tabs in #94A3B8 on white in light mode (2.56).
8. **Shape is close to consistent already.** Cards: `rounded-2xl p-4` (308, the main style in 44 files) against `rounded-xl p-3` (144, 19 files). The standard back button (`p-2` + 18 px arrow, 60 uses) is 34 px, below 48. Wide buttons use six heights from 32 px to 52 px.

---

## 2. Semantics: which colour means what today

Counts are class uses (plain / with a `dark:` prefix) or literal counts from `hex-report.md`.

| Meaning | What is used today | Inconsistency |
|---|---|---|
| **(a) Primary action** (main button, active tab, link, active nav) | `bg-brand-purple` #8B5CF6: 42 solid elements, 31 with a white label. `bg-violet-600`: 20. Hero gradient `violet-600 > indigo-600`: 16. Token `bg-primary` #6366F1 / #818CF8: only 8, `text-primary` 15. Bottom nav: indigo-600 #4F46E5. Active tab fills seen: `brand-green` (SIP, SSY, STP, Insurance, Property, SalaryHike), `brand-purple` (IncomeTax, Form16), `violet-600` (AddLoanSheet, Age, TwoWheeler), `violet-600 > indigo-600` gradient (EMI), `amber-500` (GoldLoan), `blue-600` (CreditCardPayoff), `brand-blue` (TaxInputGroup), inline #10B981 / #F59E0B / #3B82F6 (AdvancedMortgage). Save buttons: violet gradient, `brand-purple`, `emerald-500`, tinted green, plain card. | Four "primary" colours (violet #8B5CF6, violet-600 #7C3AED, indigo #6366F1 token, indigo-600 #4F46E5) and at least seven active-tab colours. The declared token `--primary` is the least used of them. Green is used both for "selected" and for "positive". |
| **(b) Success / positive amount / paid** | `text-brand-green` 285 / 6, `text-emerald-500` 202 / 2 (same colour #10B981), `text-emerald-600` 52, `text-emerald-400` 29 / 54, `text-emerald-700` 18, `text-green-500/600/400` 37 / 7. Literals: #10B981 289, #22C55E 107, #16A34A 17, #059669 11. Token `--success` #22C55E / #4ADE80: used by no class. | Three greens for the same meaning: emerald-500 #10B981 (calculators), green-500 #22C55E (credit cards, budget, the unused token), green-600 #16A34A (expense tracker income). Two class names for one colour (`brand-green`, `emerald-500`). Six shades of emerald as text. |
| **(c) Warning** | `text-amber-500` 157, `text-amber-400` 49 / 68, `text-amber-600` 68, `text-amber-700` 29, `text-brand-gold` 19, orange 22 / 9, yellow-400 7 / 2. Literals: #F59E0B 202, #D97706 26, #EAB308 25, #F97316 28. Token `--warning`: 1 class use. Icons: AlertTriangle amber 11 times and red 5 times. | Amber means warning, but also "interest", "gain" and "pension" tiles (LoanDetail), "selected" (GoldLoan tabs) and a calculator accent. Amber, orange and yellow are all used for "watch out". |
| **(d) Error / destructive / negative amount** | `text-red-500` 156, `text-red-400` 52 / 20, `text-red-600` 26, `text-rose-500` 20. Literals: #EF4444 173, #DC2626 13. Token: `text-destructive` 3, `bg-destructive` 1. | Red and rose for the same meaning. Red is also "interest" (Compare, EMI PDF), "total cost" (BreakEven) and a calculator accent (SSY, Form 16, Capital gains, Overdraft). |
| **(e) Info** | `text-brand-blue` 115, `text-blue-500` 76, `text-blue-400` 32 / 17, `text-blue-600` 26. Literal #3B82F6 209. The Info icon is blue 5 times, amber 8 times, orange 4, red 2, slate 2. Tips (Lightbulb) are amber 7, emerald 4, violet 2, blue 1. The neutral "insight" callout is `brand-purple/10` in CAGR and `brand-blue/10` in Lumpsum. | Blue means info, but also "principal", "invested" and "debt". Info icons, tip icons and info callouts have no fixed colour. No token exists. |
| **(f) Principal vs interest** | See the chart list below. | Five pairs. Details in 2.1. |
| **(g) Invested vs returns** | Invested: #4F46E5 on the SIP, FD and GST pies and in the PDF legends of 16 screens; #3B82F6 on every bar chart, on NPS, SSY and Compare. Returns: #10B981 everywhere. Text: `text-brand-green`. | Returns are consistent (green). "Invested" is indigo-600 on the pie and blue-500 on the bar chart of the same screen (SIP, FD). |
| **(h) Expense tracker categories** | `src/types/expense.ts`: 15 expense colours, 8 income colours (eight shades of green), 10 investment colours. Dashboard pie: its own 9-colour array, by slice position, not by category. Entry types: income green-600 / #4ADE80, expense red-600 / #F87171, investment violet-600 / #A78BFA, transfer sky-600 / #38BDF8. Budget bar: fixed #DC2626, variable #F59E0B, invest #7C3AED, free #22C55E, over #EF4444. | The same category has one colour in the Reports pie and another in the Dashboard pie. "Shopping" #A855F7 and "Subscription" #8B5CF6 are one colour (dE 0.4). "Fixed" and "over budget" are two near-identical reds in one bar (dE 6.5 to 7.8). |
| **Per-calculator accent** (icon tile on Home, Calculators, Saved) | Three separate lists: `data/calculatorList.ts` (54), `pages/Home.tsx` (57 literals), `pages/SavedCalculations.tsx` (71). | They disagree. EMI: green, green, violet. PPF: green, green, cyan. SSY: red, red, pink. Overdraft: red, blue, orange. World clock: cyan, blue. |

### 2.1 Every chart, legend and principal / interest tile

| Screen | Chart | What each colour stands for |
|---|---|---|
| EMICalculator | Pie | principal #10B981, interest #F59E0B. PDF legend of the same screen: principal #10B981, **interest #EF4444**. Schedule table: principal emerald-600 / 400, interest amber-600 / 400. |
| AdvancedMortgageCalculator | Pie | principal #10B981, interest #F59E0B (PDF legend the same). |
| GoldLoanCalculator | Pie | principal #10B981, interest #F59E0B. Tiles on the same screen: principal `text-blue-500`, interest `text-amber-500`. |
| CompareCalculator | Bar x 3 | EMI: principal #3B82F6, **interest #EF4444**. SIP: invested #3B82F6, returns #10B981. FD: principal #3B82F6, **interest #10B981**. |
| SCSSCalculator | Pie | principal #3B82F6, **interest #8B5CF6**. |
| FDCalculator | Pie, Bar | Pie: invested **#4F46E5**, interest #10B981. Bar: principal **#3B82F6**, interest #10B981. |
| SIPCalculator | Pie, Bar | Pie: invested **#4F46E5**, returns #10B981. Bar: invested **#3B82F6**, returns #10B981. Legend dot `bg-[#3B82F6]`. |
| NPSCalculator | Pie, Line | invested #3B82F6, gain #10B981. Line: corpus #10B981, invested #3B82F6. |
| SSYCalculator | Pie, Bar | deposit #3B82F6, interest #10B981. |
| GSTCalculator | Pie x 4 | base #4F46E5, GST #10B981 (3 modes). Input credit: input tax #3B82F6, output tax #EF4444, net payable #F59E0B. |
| BreakEvenCalculator | Line, Bar | revenue #10B981, total cost #EF4444. Profit bars: green at or above zero, red below. |
| expenses/DashboardTab | Pie | 9 fixed colours by slice position; border #7C3AED. |
| expenses/ReportsTab | 2 SVG pies, gauge | slices use the category colour; gauge grades A+ #16A34A to F #DC2626 (7 steps from green through yellow to red). |
| GenericCalculator (component) | Pie | row colours, default #4F46E5. No route renders this component today. |
| LiveLoanStatus, LoanDetail, TwoWheelerLoan, Overdraft | tiles, tables | principal blue (#3B82F6 / `text-blue-500`), interest amber (#F59E0B / `text-amber-500`), value today or saved #10B981. |
| PDF legends in 16 screens | - | invested or deposits #4F46E5, interest or returns #10B981. |

Summary of (f): principal is **green** on 3 pies (EMI, Mortgage, Gold loan) and **blue** everywhere else (tiles on the same Gold-loan screen included). Interest is **amber** on loans (pies, tiles, tables), **red** on the Compare chart and in the EMI PDF, **violet** on SCSS and **green** on FD, SSY and Compare-FD, where it is interest earned.

---

## 3. Contrast by calculation

### 3.1 Token text on token backgrounds, both themes

{{gen:tokens}}

Failures to fix (text below 4.5): light `--muted-foreground` on `--muted`; light `--primary` (4.47 both as text and under a white label); light `--destructive`, `--success`, `--warning` (as text and under their white `-foreground`); `c.textMuted` in both themes; expense `textMuted` in both themes; expense `textSecondary` on the light page; expense `accentIncome` and `accentGold` as text in the light theme; a white label on the dark-theme expense accents.

### 3.2 The most used hard-coded text colours on the real backgrounds

{{gen:hardcoded-text}}

What this shows:
- The 500 shades (emerald, amber, red, blue, violet) all fail 4.5 on white. They pass on the dark card except red-500, blue-500 and violet-500 (3.5 to 4.0).
- No single shade passes in both themes. A colour that passes on white (emerald-700, amber-700, blue-600, red-600) fails on the dark card. So every semantic text colour needs two values, one per theme. That is the case for a token.
- `text-slate-500` and `text-slate-600` become #94A3B8 in the light theme through `index.css` and then fail (2.56). `text-slate-400` and `text-slate-300` become #475569 and pass.

### 3.3 White (and dark) labels on solid fills

{{gen:solid}}

### 3.4 White text on gradients (worst stop)

{{gen:gradients}}

Only 5 of the 31 pairs pass 4.5 at both ends: `violet-600 > indigo-600` (the most used, 16), `blue-600 > indigo-700`, `violet-600 > purple-700`, `indigo-600 > violet-700`, `#4F46E5 > #4338CA`. The green, amber and red families fail. The gradients are the same in both themes, so each result holds in both.

### 3.5 Tinted chips (`bg-<colour>/10` with `text-<colour>`)

{{gen:chips}}

Same-colour text on its own tint fails in the light theme for every family (1.85 to 3.95). In the dark theme green and amber pass; red, blue, violet and indigo do not (2.64 to 3.56). The light-theme patches in `index.css` make some tints paler (for example `bg-brand-green/10` becomes 5%), which only moves the ratio a little towards the plain-white value (2.54 for green).

### 3.6 Light-only classes with no dark partner (static check)

{{gen:unpaired}}

These are candidates, not confirmed bugs: an element inside a card that is white in both themes is readable. The runtime screenshots decide. The list is short, which means the `dark:` pairing is otherwise complete.

---

## 4. Colour-blind check

Method: each colour is converted with the protanopia and deuteranopia matrices of Machado et al. (2009, severity 1.0), then pairs are compared with CIEDE2000 (dE). Below 12 the two fills look the same (**HARD**). Below 20 they need a second cue (*weak*). "Lightness contrast between the two" is the WCAG ratio of one fill against the other; near 1.0 means a grey-scale print or a fully colour-blind reader cannot separate them.

### 4.1 Two-series pairs in use today

{{gen:cvd-pairs}}

Findings:
- **Green + amber (the EMI, Mortgage and Gold-loan pies)** drops from dE 45.9 to 14.8 for protanopia and the two have almost the same lightness (1.18). Weak.
- **Blue + amber (the tiles and tables of the same loans)** is the strongest pair in the app for every kind of vision (58 to 66) and has a lightness step (1.71).
- **Blue + violet (SCSS)** is one colour for deuteranopia (1.8) and protanopia (5.6).
- **Green + red (BreakEven, EMI PDF, income vs expense)** is weak for deuteranopia (14.2) and the light expense-tracker pair #16A34A / #DC2626 is hard (7.9).
- **Blue + green (invested vs returns)** holds for everyone (42 to 47).
- Against the white card, #10B981 (2.54) and #F59E0B (2.15) are below the 3.0 that a chart fill needs.

### 4.2 Multi-series palettes in use today

For palettes of more than 6 colours only the pairs that look the same are listed.

{{gen:cvd-palettes}}

Findings: no multi-series palette in the app is safe by colour alone. The expense categories cannot be made safe with 15 hues; they already carry an emoji icon and a name next to every slice and legend row, and that must stay the rule. The fixable problems are specific: two identical violets (shopping, subscription), two near-identical reds in the budget bar, eight greens for income, blue + violet in the rebalancer (debt, real estate) and green + yellow (equity, gold).

---

## 5. Consistency of shape

{{gen:shape}}

Reading:
- **Radius.** Two conventions carry the app: `rounded-2xl` for cards and `rounded-xl` for inner tiles, inputs and buttons. `rounded-3xl` (56) is limited to a few hero cards (ScientificCalculator, BookmarkedSchemes, SubscriptionsTab, StorageGuard). `rounded-lg` (274) is used for small chips, tabs and 35 of the wide buttons. `rounded` and `rounded-md` (89) are leftovers.
- **Cards.** `rounded-2xl p-4` with `border` is the dominant card (308; main style in 44 files). The 19 files whose main card is `rounded-xl p-3` are the post-office and deposit calculators plus EMI, FD and SIP; in those files the count is dominated by inner stat tiles, so they are denser rather than a different card. True deviations: `rounded-2xl p-5` as the main card (AdvancedMortgage, GoalPlanner, PRAG, RecurringTransactions, DataSafety), `rounded-3xl` (BookmarkedSchemes, SubscriptionsTab, ScientificCalculator, StorageGuard), `rounded-2xl p-6` (Settings).
- **Borders.** 1 px everywhere (2,046 against 49 `border-2`). The colour comes from three sources for the same grey: `border-border` (535), `style={{ borderColor: c.border }}` (294) and `border-slate-200` with a `dark:` partner (204).
- **Wide buttons.** Six vertical paddings. `py-3.5` (48 px) and `py-4` (52 px) meet 48; `py-3` (44 px), `py-2.5` (40 px), `py-2` (36 px) and `py-1.5` (32 px) do not. Many `py-2` and `py-2.5` rows are segmented tabs, which also need 48 px of height or spacing. The PDF and Share buttons range from `px-3 py-1.5 rounded-lg` (Gratuity, KVP, NSC, POMIS, POTD) to `py-4 rounded-2xl` (CAGR, Compound, EPF, GoalPlanner, GST, SimpleInterest).
- **Back button.** One clear standard: `p-2 rounded-xl` with an 18 px ArrowLeft, 60 times. Its box is 34 px. Deviations: `p-2 -ml-2 rounded-full` with a 20 px icon (AdvancedMortgage, CreditCardCompare, Overdraft, ScientificCalculator), `p-2 rounded-lg` (EMI), `p-1.5 rounded-lg` (CreditCardPayoff), no padding at all (CreditCardAdd, CreditCardDetail). The `p-1` and `p-1.5` ChevronLeft rows (CAGR, Compound, EPF, Lumpsum, RD, STP, SWP, Gratuity, KVP, NSC, POMIS) are the previous-page buttons of schedule tables, 22 to 26 px. The sizes are computed from the classes; the device measurement of the runtime audit is the final word.
- **Icons.** 16 px (401), 18 px (263) and 14 px (252) carry the app. 15, 13 and 11 px (68 together) are off-grid one-offs.

Proposed convention (what most of the app already does): card `rounded-2xl p-4 border`; inner tile `rounded-xl p-3`; main button `w-full py-3.5 rounded-2xl` (48 px); secondary row button `py-3 rounded-xl` inside a 48 px touch area; back button the same look inside a 48 px box (`w-12 h-12 -ml-2 flex items-center justify-center rounded-xl`, icon 18); icons 14 / 16 / 18 / 20.

---

## 6. Minimal plan

Aim: the same colour means the same thing, every text passes AA in both themes, and one place defines each value. No new look: every proposed value is a neighbouring shade of a colour the app already uses.

### 6.1 Roles (the rule behind the tokens)

Each semantic colour gets at most three roles, because section 3.2 shows that one value cannot serve all three:

| Role | Used for | Rule |
|---|---|---|
| **fill** (`--success`, `--warning`, `--destructive`, `--primary`, new `--info`) | button or badge background that carries a label | The label is always the matching `-foreground` token, never a fixed `text-white`. |
| **text** (new `--success-text`, `--warning-text`, `--danger-text`, `--info-text`; `--primary` doubles as text) | amounts, labels, icons, links on the page, on a card or on a tint | 4.5 on the page, the card, the muted surface and a `/10` tint. |
| **tint** (`bg-success/10`, no new token) | chip and callout backgrounds | Always `/10`. Needs step 2 below, or the class produces nothing. |

Meaning, fixed once: **green** = positive amount, gain, paid, saved, returns. **Amber** = warning, and money you pay as a cost (loan interest, tax, GST). **Red** = error, loss, overdue, delete. **Blue** = info, and money you put in (principal, invested, deposited). **Violet** = the app's own actions (main button, active tab, link, active nav). Selected tabs are violet, never green or amber.

### 6.2 Tokens to add

| Token | Light | Dark | Role |
|---|---|---|---|
| `--success-text` | #047857 | #34D399 | positive amounts as text |
| `--warning-text` | #B45309 | #FBBF24 | warning text, loan interest as text |
| `--danger-text` | #B91C1C | #F87171 | error text, negative amounts |
| `--info-text` | #1D4ED8 | #60A5FA | info text, principal / invested as text |
| `--info` / `--info-foreground` | #2563EB / #FFFFFF | #60A5FA / #0F172A | info fill and its label |
| `--chart-principal` (= `--chart-1`) | #2563EB | #60A5FA | principal, invested, deposited, base amount |
| `--chart-interest` (= `--chart-2`) | #D97706 | #FBBF24 | interest paid, tax, GST |
| `--chart-returns` (= `--chart-3`) | #059669 | #34D399 | returns, interest earned, gain |
| `--chart-4` | #581C87 | #DDD6FE | fourth series |
| `--chart-5` | #E11D48 | #E11D48 | fifth series |
| `--chart-6` | #64748B | #0D9488 | sixth series, "other" |

Where: `index.css` (`:root` and `.dark`), mapped in `tailwind.config.js` (`success.text`, `warning.text`, `danger.text`, `info.DEFAULT / foreground / text`, `chart.principal / interest / returns / 4 / 5 / 6`), and the same values as `success`, `successText`, `warning`, `warningText`, `danger`, `dangerText`, `info`, `infoText`, `chartPrincipal`, `chartInterest`, `chartReturns`, `chart4..6` in `darkColors` / `lightColors` of `src/theme/colors.ts`, because chart.js and the 45 `useAppColors()` screens need JavaScript values. The five `--chart-1..5` in `index.css` are used nowhere and are replaced. In `expenseTheme.ts`: one new key `onAccent` (light #FFFFFF, dark #0F1923).

All values below are checked by the script.

{{gen:proposal}}

Notes on the tables:
- **Principal vs interest: blue + amber**, light #2563EB + #D97706, dark #60A5FA + #FBBF24. dE 56 normal, 61 to 68 colour-blind in both themes, with a lightness step of 1.5 to 1.6. Both fills have 3.0 or more against their card. This is the pair the loan tiles and tables already use, so the three green pies move to it, not the other way round.
- **Invested vs returns: blue + green**, dE 38 to 47 for everyone.
- **Amber and green must not be the only two series of one chart** (dE 14 to 17 for protanopia). With the meanings above this never happens: a chart shows either a cost (amber) or a gain (green) next to the blue.
- **Owner decision.** The instruction says "principal vs interest uses the same pair on every chart". Recommended reading: every loan chart is blue + amber, every deposit and investment chart is blue + green, because on a deposit the interest is a gain and the same screen prints it in green text. The strict reading (blue + amber also on FD, SSY, SCSS and Compare-FD) is equally safe for colour-blind users; it only changes which token those four screens use.
- **Six chart colours.** With blue, amber and green fixed, no three further hues near the brand reach dE 20 for every kind of vision (the search is `node scripts/ui-audit/palette-analysis.mjs --search app`; its best result is a set of near-black shades). The proposed set has no pair that looks the same and its weak pairs are listed. So a chart with more than three series always needs labels or a legend with names next to the colours. Text on a chart never uses a chart colour; it uses the `*-text` tokens.
- **Tints.** The `*-text` tokens pass on `/10` tints in both themes. On `/20` three combinations drop to 4.3 to 4.4, so chips use `/10`.
- **Primary.** Violet is what the screens use (42 fills, 20 `violet-600` fills, the hero gradient 16 times, 96 text uses); indigo is what the token says (8 fills, 15 text uses, the bottom nav). Option 1 makes the token match the app. Option 2 keeps the token and moves the app. Either passes. Option 1 touches fewer screens.
- **Warning fill.** #F59E0B stays; only its label changes from white (2.15) to #0F172A (8.31). Amber-700 with a white label also passes (5.02) but reads as brown.

### 6.3 Ranked steps (impact per edit)

**Safe, mechanical** (a fixed rule, no judgement per place):

| # | Step | Files | Places fixed |
|---|---|---|---|
| 1 | Change the failing token values of the "must change" table (`--muted-foreground`, `textMuted` light and dark, the two `html.light .text-slate-*` patches, expense `textMuted` / `textSecondary` / `accentIncome` / `accentGold`). Greys get slightly darker in light mode and slightly lighter in dark mode; nothing else moves. | 3 (`index.css`, `colors.ts`, `expenseTheme.ts`) | about 1,900 uses: `text-muted-foreground` 1,518, `c.textMuted` 111, expense `textMuted` 158, `text-slate-500/600` 104 |
| 2 | Add the tokens of 6.2 (no visible change by itself). | 4 (`index.css`, `tailwind.config.js`, `colors.ts`, `expenseTheme.ts`) | 0 |
| 3 | Bottom nav: `dark:text-[#4F46E5]` to the primary token (2 places), and it then follows `--primary` in both themes. Inactive light tabs are fixed by step 1. | 1 (`Layout.tsx`) | every screen |
| 4 | Charts: replace the dataset literals by `c.chartPrincipal`, `c.chartInterest`, `c.chartReturns`, `c.chart4..6` using the table in 2.1 (principal, invested, deposit, base: principal; loan interest, GST, tax: interest; returns, gain, interest earned, revenue: returns; cost or loss: `c.danger`). Same mapping for the legend dots, the PDF legend rows (`color: '#4F46E5'` in 16 screens, `'#10B981'`, `'#EF4444'` in EMI) and the tiles `color: '#3B82F6' / '#F59E0B' / '#10B981'` in LoanDetail (72). | 13 chart files + LoanDetail, LiveLoanStatus, TwoWheeler, Overdraft, 16 PDF legends | 51 chart literals, about 130 legend and tile literals |
| 5 | Expense tracker: `color: '#fff'` or `text-white` next to an accent background becomes `onAccent`. | about 8 files (RecurringTransactions, Daily / Weekly / Monthly / YearlyTab, BudgetTab, BusinessDetail, BusinessTracker) | about 14 |
| 6 | One list of calculator accents: Home.tsx and SavedCalculations.tsx read the colour from `calculatorList.ts` (by path or by name) and drop their own copies. | 2 | about 120 literals removed, the disagreements of section 2 disappear |
| 7 | Inline semantic literals in `style={{ }}`: `'#10B981'` to `c.success`, `'#EF4444'` to `c.danger`, `'#F59E0B'` to `c.warning`, `'#3B82F6'` to `c.info`, `'#22C55E'` and `'#16A34A'` to `c.success`; as text colour to the `*Text` key; `'#10B98115'` style tints to a `c.successBg` style helper (`tint(c.success)`), one helper in `src/theme/`. | about 70 files | about 610 more literals (with step 4: green 251, amber 138, red 122, blue 96, violet 40, indigo 17) |
| 8 | Budget bar: "over" keeps red, "fixed" moves to `chart6` (slate); "shopping" or "subscription" gets a different colour; the Dashboard pie uses the category colours like the Reports pie instead of its own array. | 3 (`BudgetTab.tsx`, `types/expense.ts`, `DashboardTab.tsx`) | 3 confusions removed |

**Needs a human eye** (correct by the numbers, but it changes what a screen looks like, so check light and dark screenshots after each):

| # | Step | Files | Why a person must look |
|---|---|---|---|
| 9 | Make the token colours accept opacity: store the variables as channels (`--border: 226 232 240`) and map them as `rgb(var(--border) / <alpha-value>)`. Nothing else reads `var(--background)` and friends (checked: no use in `src/**/*.ts(x)`; `index.css` uses only the separate `--color-*` family). | 2 (`index.css`, `tailwind.config.js`) | 219 classes that draw nothing today start to draw: 84 borders and dividers lose the default #E5E7EB and get the token colour, 88 fills appear (69 of them `bg-muted/*` and `bg-background/*`), 45 `text-foreground/*` and `text-muted-foreground/*` texts become lighter, 2 shadows appear. The screens were written expecting this, but nobody has seen it. |
| 10 | `text-brand-green`, `text-brand-blue`, `text-brand-gold`, `text-brand-red` follow the `*-text` tokens through `theme.extend.textColor` in `tailwind.config.js`. One edit fixes the light theme for 419 text uses (285 + 115 + 19). 16 of them carry an opacity (`text-brand-green/80`), so the new tokens are defined in channel form from the start (see step 9). | 1 | A green amount on a dark hero card would get the dark green of the light theme. Search for `text-brand-*` inside gradient cards (`from-violet-600`, `from-indigo-`, `bg-slate-900`) and give those `text-emerald-200`-style light shades or white. |
| 11 | The palette classes with the same meaning move to the tokens: `text-emerald-500` (202), `text-amber-500` (157), `text-red-500` (156), `text-blue-500` (76), then the paired forms `text-emerald-600 dark:text-emerald-400` (about 54 pairs), `text-amber-600 dark:text-amber-400` (about 68), `text-red-600 dark:text-red-400` (about 20), which become one class each. | about 70 | Amber and blue are not always "warning" and "info": on loan screens they are interest and principal (same token values, but check), and LoanDetail uses amber for "gain" and "pension" tiles, which should be green. |
| 12 | Filled buttons and badges: `bg-brand-green ... text-white` to `bg-success text-success-foreground`, `bg-brand-purple ... text-white` to `bg-primary text-primary-foreground`, the same for blue (info), red (destructive) and amber (warning, dark label). Rule: only where the fill and the label are in the same class string. Counts in table 3.3: 22 green, 31 violet, 20 `violet-600`, 7 blue, 9 amber, 1 red, plus about 12 inline styles. Needs the light `--primary`, `--success`, `--destructive`, `--warning-foreground` values of the "must change" table. | about 100 elements | Buttons change shade: light theme darker green (#047857) with white, dark theme the existing light green (#4ADE80) with a dark label. Decorative green (progress bars, dots, icons) stays `brand-green`. |
| 13 | One selected-tab style: the seven tab colours of section 2 (a) become `bg-primary text-primary-foreground`. | about 16 screens | Green and amber tabs become violet; on GoldLoan the amber tabs are part of the gold look. |
| 14 | Gradients with white text move to the "nearest stops" of the gradient table (16 pairs, 40 uses). The main hero gradient `violet-600 > indigo-600` already passes and does not change. | 40 places | Green, amber and red hero cards get two shades darker. Alternative with no colour change: keep the gradient and put the text in #0F172A, which passes on emerald-500 > teal-500 (7.04 / 7.17) and amber-500 > orange-500 (8.31 / 6.37). |
| 15 | Light theme: make the two systems agree. Swap `--background` to #F8FAFC and `--card` to #FFFFFF so that `bg-card` equals `c.card`. Then `bg-white dark:bg-card` (149) can become `bg-card`, and `text-slate-900 dark:text-foreground` (about 122) can become `text-foreground`. | 1, then about 60 for the clean-up | 163 `bg-background` surfaces turn from white to #F8FAFC and 336 `bg-card` surfaces from #F8FAFC to white. Every ratio in 3.1 still passes (the worst case, `--muted-foreground`, is already computed on all three surfaces). |
| 16 | Shape: back button to a 48 px box (60 standard + 12 deviating places), wide buttons `py-2.5` / `py-3` to 48 px where they are a main action, the 10 small export buttons (`px-3 py-1.5 rounded-lg`) to the row style, `rounded-3xl` cards to `rounded-2xl`. | about 70 | Touch size is measured on the device by the runtime audit; this list only says where to look. |
| 17 | Rebalancer asset colours: debt and real estate (blue + violet) and equity and gold (green + yellow) to four of the six chart tokens. Income categories: eight greens to four clearly different lightness steps. | 2 | Users see these colours as the identity of an asset class or category. |

Order to do them in: 1, 2, 3 (one small commit, no risk), then 4, 5, 6 (one meaning per commit), then 9 on its own with screenshots, then 10 to 14, then 15, 16, 17.

### 6.4 What stays hard-coded afterwards, and why

Estimate from the counts in `hex-report.md` ({{total}} today; {{uiTotal}} in screens, components and index.css):

| Stays | About | Why |
|---|---|---|
| PDF and Excel builders (`exportUtils.ts`, `expenseReportPDF.ts`, `exportReport.ts`) | 244 | Paper is always white; jsPDF needs RGB numbers. They can share one constant block per file but not the theme. |
| Identity colours defined once in data files (`calculatorList.ts` 54, `types/expense.ts` 33, `creditCardStorage.ts` 18, `schemes.ts` 17, CIBIL tiers 15, budget store 10, loan types 8, assets 6, others) | 195 | A colour per calculator, category, card or score band is data, not theme. Each list exists once after step 6. |
| The same kind of lists inside screens (bank and card presets, subscription tags, grade and status maps) | about 150 | Same reason; candidates to move to `src/data` later. |
| Opacity glued to a variable (`${cat.color}15`) | about 90 of 157 | The base colour is data. The 66 that sit on theme values (`${c.border}40`, `${theme.accentGold}30`) go away with a `tint()` helper. |
| Legal pages (`pages/legal/*`, gold #C9A84C) | 118 | One source for the app and the website; the website has its own design. Owner's call. |
| Shadows and scrims (`rgba(0,0,0,x)`) | about 55 | Black at low opacity is the same in both themes; `c.overlay` could take the 28 scrims. |
| ErrorBoundary, WorldClock artwork, drawn gradients | about 60 | The error screen must not depend on the theme code; the clock face and the hero gradients are drawings. |
| `index.css` patch rules | about 30 of 56 | They disappear with the classes they patch (13 `bg-[#0F172A]` uses, the slate patches, the brand tint patches). |

Total after the mechanical steps (1 to 8): about 1,200 of {{total}}. After every step: about 940, of which about 500 in screens, components and index.css, each in one of the rows above. These are estimates from the counts, not a promise. The budget (`node scripts/ui-audit/hex-report.mjs --max <n> --max-ui <n>`) can then be lowered step by step. Tailwind palette classes are not in that number; step 11 is the one that reduces them.

---

## 7. How to re-run

```bash
node scripts/ui-audit/hex-report.mjs                 # totals + release-evidence/ui-audit/hex-report.md
node scripts/ui-audit/hex-report.mjs --json          # machine-readable
node scripts/ui-audit/hex-report.mjs --max {{total}} --max-ui {{uiTotal}}   # exits 1 if either number has grown
node scripts/ui-audit/palette-analysis.mjs           # every table of this file on the console
node scripts/ui-audit/palette-analysis.mjs --write   # rebuild this file
node scripts/ui-audit/palette-analysis.mjs --eval "#2563EB,#D97706,#059669"   # check any palette
node scripts/ui-audit/palette-analysis.mjs --search app                        # chart palette search
```

Limits of this analysis: it is static. It reads class names and literals, not rendered pixels, so a colour on a nested background (a chip inside a gradient card) is not measured, and touch sizes are computed from classes. `dark:`-prefixed counts depend on the class sitting in the same string. The "seems to mean" column of `hex-report.md` counts words on the same line and is a hint only.
