// QA for the website's feature pages (src/landing/features). Pure Node; run after `npm run build:web`.
//
//   node scripts/qa-feature-pages.mjs
//
// 1. Every formula in features/math.ts (copied from an app screen) is re-implemented here a
//    different way and diffed over a grid of inputs.
// 2. The app screens still contain the formulas math.ts copied (so a change in the app is noticed).
// 3. derive.ts searches are checked by their defining property; the prepayment scenario is re-run
//    with an independent month-by-month schedule.
// 4. Headline figures, computed independently, appear in the built HTML of their page.
// 5. No two pages (feature pages and scheme pages with content) share more than 10% of their own text (8-word shingles), so no page is
//    a near-duplicate of another (SEO_PLAN.md: quality over volume).
import fs from 'node:fs';
// The gold rate on /gold-loan-calculator is the app's rate in public/config.json → rates.gold.
const GOLD24 = JSON.parse(fs.readFileSync('public/config.json', 'utf8')).rates.gold.rate24k;
import { buildSync } from 'esbuild';

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? `  [${detail}]` : ''}`); } };
const load = async (entry) => {
    const out = buildSync({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error', jsx: 'automatic' });
    return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};
const math = await load('src/landing/features/math.ts');
const derive = await load('src/landing/features/derive.ts');
const seo = await load('src/landing/seoRoutes.ts');
const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

// ── 1. Independent re-implementations ──────────────────────────────────────────────────────
console.log('\n1. math.ts against independent formulas');
{
    // Step-up SIP: closed form per year — 12 start-of-month instalments compounded monthly, then grown to the end.
    const stepUp = (m0, step, rate, years) => {
        const r = rate / 1200, s = ((1 + r) ** 12 - 1) / r * (1 + r);
        let fv = 0, inv = 0;
        for (let y = 1; y <= years; y++) { const m = m0 * (1 + step / 100) ** (y - 1); fv += m * s * (1 + r) ** (12 * (years - y)); inv += 12 * m; }
        return { fv, inv };
    };
    let worst = 0, n = 0;
    for (const m0 of [500, 3000, 10000, 25000]) for (const st of [0, 5, 10, 15]) for (const rate of [8, 12, 14]) for (const y of [1, 5, 15, 25]) {
        const a = math.stepUpSip(m0, st, rate, y), b = stepUp(m0, st, rate, y); n++;
        worst = Math.max(worst, Math.abs(a.futureValue - b.fv), Math.abs(a.invested - b.inv));
    }
    check(`stepUpSip: ${n} cases within ₹2`, worst <= 2, `worst ₹${worst.toFixed(2)}`);

    // Goal SIP: monthly = target × r ÷ ((1+r)^n − 1) ÷ (1+r).
    worst = 0; n = 0;
    for (const t of [1e6, 1e7, 5e7]) for (const y of [3, 10, 15, 20, 30]) for (const rate of [6, 10, 12, 14]) {
        const r = rate / 1200, k = y * 12, m = (t * r) / ((1 + r) ** k - 1) / (1 + r); n++;
        worst = Math.max(worst, Math.abs(math.goalSip(t, y, rate).monthlyNeeded - m));
    }
    check(`goalSip: ${n} cases within ₹1`, worst <= 1, `worst ₹${worst.toFixed(2)}`);

    // SSY: deposit on 1 April, simple monthly interest on that balance all year, credited 31 March → balance × (1 + rate).
    worst = 0; n = 0;
    for (const d of [250, 12000, 50000, 150000]) for (const rate of [7.6, 8, 8.2]) for (const age of [0, 5, 9]) {
        let b = 0; for (let i = 1; i <= 21; i++) b = (b + (i <= 15 ? d : 0)) * (1 + rate / 100);
        const p = math.ssyProjection(d, rate, age); n++;
        worst = Math.max(worst, Math.abs(p.maturity - b), Math.abs(p.invested - d * 15));
        if (p.maturityAge !== age + 21) worst = Infinity;
    }
    check(`ssyProjection: ${n} cases within ₹2, maturity 21 years after opening`, worst <= 2, `worst ₹${worst}`);

    // PO TD (scheme rule): the same yearly payout every year = A × ((1 + R/400)^4 − 1).
    worst = 0; n = 0;
    for (const a of [1000, 100000, 750000]) for (const rate of [6.9, 7, 7.1, 7.5]) for (const y of [1, 2, 3, 5]) {
        const yearly = a * ((1 + rate / 400) ** 4 - 1), p = math.poTd(a, rate, y); n++;
        worst = Math.max(worst, Math.abs(p.yearlyInterest - yearly), Math.abs(p.interest - yearly * y), Math.abs(p.total - a - yearly * y));
        if (p.table.length !== y || p.table.some((row) => row.interest !== p.yearlyInterest)) worst = Infinity;
    }
    check(`poTd: ${n} cases within ₹1, equal payout every year (no interest on interest)`, worst <= 1, `worst ₹${worst}`);

    // Gold: the largest loan L with L ≤ value × cap(L) (cap 85% to ₹2.5L, 80% to ₹5L, 75% above), whole rupees down.
    const purity = { '24K': 1, '22K': 0.916, '20K': 0.833, '18K': 0.75 };
    const indepMax = (v) => Math.floor((v * 0.75 > 500000 ? v * 0.75 : v * 0.8 > 250000 ? Math.min(v * 0.8, 500000) : Math.min(v * 0.85, 250000)) + 1e-6);
    const bad = [];
    for (const g of [1, 5, 10, 21, 22, 23, 24, 25, 40, 45, 46, 50, 54, 100, 500]) for (const p of Object.keys(purity)) {
        const v = Math.round(g * GOLD24 * purity[p]);
        const e = math.goldLoanEligibility(g, GOLD24, p);
        const ltv = e.maxLoan <= 250000 ? 85 : e.maxLoan <= 500000 ? 80 : 75;
        if (e.value !== v || e.maxLoan !== indepMax(v) || e.ltv !== ltv) bad.push(`${g} g ${p}: ${e.maxLoan} vs ${indepMax(v)}`);
    }
    check('goldLoanEligibility: RBI limit by loan size, 60 cases incl. near ₹2.5L and ₹5L', bad.length === 0, bad.slice(0, 3).join(', '));
    check('GOLD_PURITY matches 24K 1, 22K 0.916, 20K 0.833, 18K 0.75', JSON.stringify(math.GOLD_PURITY) === JSON.stringify(purity));

    // Bullet gold loan (G2-N1): the largest principal whose amount due at maturity (interest added monthly,
    // each month rounded to the rupee) is within the limit. Independent: bisection over the principal with
    // its own maturity loop, instead of the app's start-from-the-closed-form-and-step search.
    const due = (p, rate, m) => { let b = p; for (let k = 0; k < m; k++) b += Math.round(b * rate / 1200); return b; };
    const bulletMax = (cap, rate, m) => { let lo = 0, hi = cap + 1; while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (due(mid, rate, m) <= cap) lo = mid; else hi = mid; } return lo; };
    const badB = [];
    for (const cap of [100000, 250000, 329760, 412200, 500000, 1000000]) for (const rate of [0, 9, 10, 11, 18]) for (const m of [3, 6, 12]) {
        const a = math.goldBulletMaxPrincipal(cap, rate, m), b = bulletMax(cap, rate, m);
        if (a !== b || math.goldBulletDue(a, rate, m) !== due(a, rate, m)) badB.push(`${cap}/${rate}%/${m}m: ${a} vs ${b}`);
    }
    check('goldBulletMaxPrincipal: amount due at maturity within the limit, 90 cases', badB.length === 0, badB.slice(0, 3).join(', '));
}

// ── 2. The app screens still hold the copied formulas ─────────────────────────────────────
console.log('\n2. App screens still contain the formulas math.ts copies');
{
    const has = (file, ...frags) => { const s = fs.readFileSync(file, 'utf8').replace(/\s+/g, ' '); return frags.every((f) => s.includes(f)); };
    check('SIPCalculator.tsx: step-up loop and goal-SIP denominator', has('src/pages/SIPCalculator.tsx', 'balance = (balance + monthlyAmt) * (1 + r)', 'monthlyAmt *= (1 + suStepUp / 100)', '((Math.pow(1 + r, n) - 1) / r) * (1 + r)'));
    check('SSYCalculator.tsx: 15 deposit years, 21 to maturity', has('src/pages/SSYCalculator.tsx', '15', '21'));
    check('GoldLoanCalculator.tsx: purity factors; limit and gold-needed from the shared goldLoanMaxLoan / goldValueForLoan', has('src/pages/GoldLoanCalculator.tsx', '0.916', '0.833', '0.75', 'const computeTieredLTV = goldLoanMaxLoan', 'goldValueForLoan(isBullet ? dueAtMaturity(loanAmountNeeded) : loanAmountNeeded)'));
    // (G2-N1, 30 Nov 2026: for a bullet loan the RBI limit applies to the amount due at maturity, Lending Against Gold
    // and Silver Collateral Directions 2025 para 19 footnote 3; the gold needed is worked out from that amount.)
    check('GoldLoanCalculator.tsx: bullet interest added monthly and the largest principal within the maturity limit (math.goldBulletMaxPrincipal copies it)', has('src/pages/GoldLoanCalculator.tsx', 'const interest = Math.round(balance * r);', 'let p = Math.floor(maturityCap / Math.pow(1 + interestRate / 1200, bulletMonths));', 'while (dueAtMaturity(p + 1) <= maturityCap) p++;'));
    check('POTDCalculator.tsx: shared calculatePOTD for the result and the tenure comparison; tracked TD paid yearly', has('src/pages/POTDCalculator.tsx', 'calculatePOTD(investment, rate, yr)', 'calculatePOTD(investment, rt, Number(y))', "payout: 'yearly'"));
    check('My Loans and Loan Detail: a tracked Post Office TD uses the yearly payout', has('src/pages/MyLoans.tsx', "matchType(type, 'potd', 'post office td') ? 'yearly'") && has('src/pages/LoanDetail.tsx', "mt('potd', 'post office td') ? 'yearly'", 'const yearlyPayout = mt('));
}

// ── 3. derive.ts ─────────────────────────────────────────────────────────────────────────
console.log('\n3. derive.ts');
{
    const tax = await load('src/utils/incomeTax.ts');
    let bad = [];
    for (const s of [800000, 1200000, 1500000, 1800000, 2000000, 2500000, 3000000, 5000000]) {
        const d = derive.breakEvenDeductions(s);
        if (d === null || d === 0) continue;
        const nw = tax.compareSalaryTax(s, 0).newTax.totalTax;
        if (!(tax.compareSalaryTax(s, d).oldTax.totalTax <= nw && tax.compareSalaryTax(s, d - 1000).oldTax.totalTax > nw)) bad.push(String(s));
    }
    check('breakEvenDeductions: old ≤ new at the answer, old > new ₹1,000 below it', bad.length === 0, bad.join(', '));
    check('breakEvenDeductions(15 lakh) = ₹5,44,000 (the figure on /old-vs-new-tax-regime)', derive.breakEvenDeductions(1500000) === 544000, String(derive.breakEvenDeductions(1500000)));

    bad = [];
    for (const [t, y, r, st] of [[1e7, 15, 12, 10], [1e7, 20, 12, 10], [5e6, 10, 10, 5]]) {
        const s = derive.stepUpStartFor(t, y, r, st);
        if (!(s % 100 === 0 && math.stepUpSip(s, st, r, y).futureValue >= t && math.stepUpSip(s - 100, st, r, y).futureValue < t)) bad.push(`${t}/${y}`);
    }
    check('stepUpStartFor: smallest ₹100 step that reaches the target', bad.length === 0, bad.join(', '));

    // Prepayment: independent month-by-month schedule (EMI rounded to the nearest rupee, the last month of the
    // tenure clears the balance, lump sum after that month's EMI).
    const sim = (P, rate, years, lump, at, mode) => {
        const r = rate / 1200, n = years * 12;
        let emi = Math.round((P * r * (1 + r) ** n) / ((1 + r) ** n - 1)), bal = P, interest = 0, m = 0;
        while (bal > 0.5 && m < n) {
            m++;
            const i = bal * r; interest += i;
            bal -= (m === n ? bal + i : Math.min(emi, bal + i)) - i;
            if (m === at && lump) {
                bal -= lump;
                if (mode === 'reduce_emi' && bal > 0) { const k = n - m; emi = Math.round((bal * r * (1 + r) ** k) / ((1 + r) ** k - 1)); }
            }
        }
        return { interest, months: m, emi };
    };
    bad = [];
    for (const [P, rate, y, lump, at] of [[3e6, 8.5, 20, 3e5, 36], [5e6, 9, 25, 5e5, 60], [2e6, 8, 15, 2e5, 12]]) {
        for (const mode of ['reduce_tenure', 'reduce_emi']) {
            const a = derive.prepaymentScenario(P, rate, y, lump, at, mode);
            const base = sim(P, rate, y, 0, 0, mode), b = sim(P, rate, y, lump, at, mode);
            const saved = base.interest - b.interest;
            if (Math.abs(a.saved - saved) > Math.max(500, saved * 0.001) || (mode === 'reduce_tenure' && a.monthsSaved !== y * 12 - b.months) || (mode === 'reduce_emi' && Math.abs(a.newEmi - b.emi) > 2)) {
                bad.push(`${P}/${rate}/${y} ${mode}: app saved ${a.saved} months ${a.monthsSaved} emi ${a.newEmi} | indep ${Math.round(saved)} ${y * 12 - b.months} ${b.emi}`);
            }
        }
    }
    check('prepaymentScenario: interest saved, months saved and new EMI match an independent schedule (6 cases)', bad.length === 0, bad.slice(0, 2).join(' | '));
}

// ── 4. Headline figures in the built pages ────────────────────────────────────────────────
console.log('\n4. Headline figures, computed independently, are on their pages (dist/)');
{
    const page = (slug) => fs.readFileSync(`dist/${slug}/index.html`, 'utf8');
    const r = 0.01, k = 180;
    const sip15 = Math.round(1e7 * r / ((1 + r) ** k - 1) / (1 + r));
    const ccInt = 50000 * 0.42 / 365 * 30;
    const gold50 = Math.floor(Math.round(50 * GOLD24 * 0.916) * 0.8);
    // Bullet example on the gold page: 50 g 22K, 10% for 12 months, interest added monthly (bisection, as in section 1).
    const due12 = (p) => { let b = p; for (let k = 0; k < 12; k++) b += Math.round(b * 10 / 1200); return b; };
    let bLo = 0, bHi = gold50 + 1; while (bHi - bLo > 1) { const mid = Math.floor((bLo + bHi) / 2); if (due12(mid) <= gold50) bLo = mid; else bHi = mid; }
    const td =Math.round(100000 * ((1 + 7.5 / 400) ** 4 - 1));
    const want = [
        ['old-vs-new-tax-regime', inr(544000)],
        ['sip-for-1-crore', inr(sip15)],
        ['credit-card-interest', inr(ccInt * 1.18)],
        ['gold-loan-calculator', inr(gold50)],
        ['gold-loan-calculator', inr(bLo)],
        ['gold-loan-calculator', 'BS_ViewMasDirections.aspx?id=12859'],
        ['post-office-td', inr(td)],
        ['home-loan-prepayment', inr(derive.prepaymentScenario(3e6, 8.5, 20, 3e5, 36, 'reduce_tenure').saved)],
        ['income-tax-due-dates', '31 July 2027'],
        ['income-tax', '₹97,500'],
    ];
    for (const [slug, fig] of want) check(`/${slug} shows ${fig}`, page(slug).includes(fig));

    // App = page: Post Office TD for 1, 2, 3 and 5 years (₹1 lakh at the current rates), from the app's calculatePOTD.
    const calc = await load('src/utils/calculations.ts');
    const rates = (await load('src/data/rateEnvironment.ts')).SMALL_SAVINGS.rates;
    const tdRow = (y, r) => `<tr><th scope="row">${y} year${y === 1 ? "" : "s"}</th><td>${r}%</td>`;
    const tdHtml = page('post-office-td');
    for (const [y, r] of [[1, rates.td1y], [2, rates.td2y], [3, rates.td3y], [5, rates.td5y]]) {
        const t = calc.calculatePOTD(100000, r, y);
        const row = tdHtml.slice(tdHtml.indexOf(tdRow(y, r)), tdHtml.indexOf('</tr>', tdHtml.indexOf(tdRow(y, r))));
        check(`/post-office-td ${y}-year row = app (${inr(t.yearlyInterest)} a year, ${inr(t.totalInterest)} interest, ${inr(t.maturity)})`,
            tdHtml.includes(tdRow(y, r)) && [t.yearlyInterest, t.totalInterest, t.maturity].every((v) => row.includes(inr(v))));
    }
    // App = page: gold needed for loans either side of ₹2.5 lakh and ₹5 lakh, from the app's goldValueForLoan.
    const gl = page('gold-loan-calculator');
    for (const L of [249000, 250000, 251000, 499000, 500000, 501000]) {
        const row = `<tr><th scope="row">${inr(L)}</th><td>${calc.goldLtvForLoan(L)}%</td><td>${inr(calc.goldValueForLoan(L))}</td></tr>`;
        check(`/gold-loan-calculator: ${inr(L)} loan needs ${inr(calc.goldValueForLoan(L))} of gold (${calc.goldLtvForLoan(L)}%) = app`, gl.includes(row));
    }
    for (const slug of seo.FEATURE_PAGES) {
        const h = page(slug);
        const ld = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
        const faq = ld.find((o) => o['@type'] === 'FAQPage');
        const visible = (h.match(/<details/g) || []).length;
        check(`/${slug}: FAQPage JSON-LD has the ${visible} visible questions`, !!faq && faq.mainEntity.length === visible && visible >= 5);
    }
}

// ── 5. Near-duplicate text ────────────────────────────────────────────────────────────────
console.log('\n5. Shared text between feature pages (8-word shingles of the page’s own text)');
{
    /** Remove the element that starts at `marker` (balanced on its tag name). */
    const cut = (html, marker) => {
        const at = html.indexOf(marker);
        if (at < 0) return html;
        const start = html.lastIndexOf('<', at), tag = html.slice(start + 1).match(/^\w+/)[0];
        const re = new RegExp(`<${tag}[\\s>]|</${tag}>`, 'g');
        re.lastIndex = start;
        let depth = 0, m;
        while ((m = re.exec(html))) { depth += m[0].startsWith('</') ? -1 : 1; if (depth === 0) return html.slice(0, start) + html.slice(re.lastIndex); }
        return html;
    };
    // Shared furniture (breadcrumbs, calculator shell, related links, disclaimer) is left out; FAQs and rules stay in.
    const own = (slug) => {
        let h = fs.readFileSync(`dist/${slug}/index.html`, 'utf8');
        h = h.slice(h.indexOf('<main'), h.indexOf('</main>'));
        // Fixed template furniture (same on every page of its kind) is left out: breadcrumbs, the
        // calculator shell, related links, disclaimers, the "Last updated · Sources" line, and on scheme
        // pages the facts box and the status note. The page's own text is what is compared.
        for (const m of ['class="crumbs"', 'class="fcalc-wrap"', 'class="related', 'class="disclaimer"', 'class="updated"', 'class="facts"', 'class="disc"', 'class="snote"', 'class="govt-notice"']) { let prev; do { prev = h; h = cut(h, m); } while (h !== prev); }
        return h.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ').toLowerCase().replace(/[^a-z0-9₹%.\s]/g, ' ').split(/\s+/).filter(Boolean);
    };
    const shingles = (w) => { const s = new Set(); for (let i = 0; i + 8 <= w.length; i++) s.add(w.slice(i, i + 8).join(' ')); return s; };
    // Feature pages plus every scheme page that has website content (schemes/content/<id>.ts).
    const schemeSlugs = fs.existsSync('src/landing/schemes/content')
        ? fs.readdirSync('src/landing/schemes/content').filter((f) => /^[^_].*\.ts$/.test(f)).map((f) => `schemes/${f.slice(0, -3)}`)
            .filter((s) => fs.existsSync(`dist/${s}/index.html`) && fs.readFileSync(`dist/${s}/index.html`, 'utf8').includes('page-head fhead'))
        : [];
    const slugs = [...seo.FEATURE_PAGES, ...schemeSlugs];
    const sets = Object.fromEntries(slugs.map((s) => [s, shingles(own(s))]));
    const LIMIT = 0.10;
    let worst = 0, pair = '';
    const over = [];
    for (let i = 0; i < slugs.length; i++) for (let j = i + 1; j < slugs.length; j++) {
        const a = sets[slugs[i]], b = sets[slugs[j]];
        let common = 0; for (const x of a) if (b.has(x)) common++;
        const share = common / Math.min(a.size, b.size);
        if (share > LIMIT) over.push(`${slugs[i]} ~ ${slugs[j]} ${(share * 100).toFixed(1)}%`);
        if (share > worst) { worst = share; pair = `${slugs[i]} ~ ${slugs[j]}`; }
    }
    check(`no two of ${slugs.length} pages share more than 10% of their own text (highest ${(worst * 100).toFixed(1)}%: ${pair})`, worst <= LIMIT, over.slice(0, 8).join(' | '));
}

// ── 7. Structured data and internal links over every built page in the sitemaps ──
console.log('\n7. Structured data and internal links (every page in the sitemaps)');
{
    const xml = ['pages', 'calculators', 'schemes'].map((n) => (fs.existsSync(`dist/sitemap-${n}.xml`) ? fs.readFileSync(`dist/sitemap-${n}.xml`, 'utf8') : '')).join('');
    const paths = [...xml.matchAll(/<loc>https:\/\/fincalix\.com(\/[^<]*)<\/loc>/g)].map((m) => m[1]);
    const fileOf = (p) => (p === '/' ? 'dist/index.html' : `dist${p.replace(/\/$/, '')}/index.html`);
    const exists = (p) => { const clean = p.split(/[?#]/)[0]; return clean === '' || clean === '/' || fs.existsSync(fileOf(clean)) || fs.existsSync(`dist${clean}`); };
    const ldBad = [], linkBad = [], inbound = Object.fromEntries(paths.map((p) => [p, new Set()]));
    for (const p of paths) {
        if (!fs.existsSync(fileOf(p))) { ldBad.push(`${p}: no file`); continue; }
        const h = fs.readFileSync(fileOf(p), 'utf8');
        for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
            let o; try { o = JSON.parse(m[1]); } catch { ldBad.push(`${p}: JSON-LD does not parse`); continue; }
            const items = o['@graph'] || [o];
            for (const it of items) {
                const t = it['@type'];
                if (!t) ldBad.push(`${p}: JSON-LD without @type`);
                if (t === 'FAQPage' && !(Array.isArray(it.mainEntity) && it.mainEntity.length && it.mainEntity.every((q) => q.name && q.acceptedAnswer?.text))) ldBad.push(`${p}: FAQPage incomplete`);
                if (t === 'BreadcrumbList' && !(it.itemListElement || []).every((e, i) => e.position === i + 1 && /^https:\/\/fincalix\.com\//.test(e.item))) ldBad.push(`${p}: BreadcrumbList positions/urls`);
                if (t === 'WebApplication' && !(it.name && it.url && it.offers)) ldBad.push(`${p}: WebApplication incomplete`);
                if (t === 'GovernmentService' && !(it.name && it.provider?.name && it.url)) ldBad.push(`${p}: GovernmentService incomplete`);
            }
        }
        // FAQPage questions = the visible <details> questions.
        const faqLd = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => { try { return JSON.parse(m[1]); } catch { return null; } }).find((o) => o && o['@type'] === 'FAQPage');
        if (faqLd && faqLd.mainEntity.length !== (h.match(/<details/g) || []).length) ldBad.push(`${p}: FAQPage ${faqLd.mainEntity.length} vs ${(h.match(/<details/g) || []).length} visible`);
        // Links inside <main> (header/footer excluded).
        const main = h.slice(Math.max(0, h.indexOf('<main')), h.indexOf('</main>') > 0 ? h.indexOf('</main>') : h.length);
        for (const m of main.matchAll(/href="(\/[^"#?]*)/g)) {
            const to = m[1].replace(/\/$/, '') || '/';
            if (!exists(to)) linkBad.push(`${p} → ${to}`);
            if (to !== p && inbound[to]) inbound[to].add(p);
        }
    }
    // Calculator and scheme pages need 2 content links in; legal and hub pages may be linked from the
    // site header/footer (that is where people look for them), so their whole-page links count.
    const isContentPage = (p) => seo.FEATURE_PAGES.includes(p.slice(1)) || p.startsWith('/schemes/');
    for (const p of paths.filter((x) => !isContentPage(x))) {
        for (const q of paths) {
            if (q === p || !fs.existsSync(fileOf(q))) continue;
            if (new RegExp(`href="${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?"`).test(fs.readFileSync(fileOf(q), 'utf8'))) inbound[p].add(q);
            if (inbound[p].size >= 2) break;
        }
    }
    const orphans = paths.filter((p) => p !== '/' && inbound[p].size < 2).map((p) => `${p} (${inbound[p].size})`);
    check(`JSON-LD on ${paths.length} pages parses and has the required fields; FAQPage matches the visible questions`, ldBad.length === 0, ldBad.slice(0, 6).join(' | '));
    check('no broken internal link in page content', linkBad.length === 0, [...new Set(linkBad)].slice(0, 8).join(' | '));
    check('every indexable page has at least 2 internal links in from other pages (content links, not header/footer)', orphans.length === 0, orphans.slice(0, 12).join(', '));
}

// ── 6. Page-group checks (scripts/qa-features/*.mjs): independent maths for each group's pages ──
if (fs.existsSync('scripts/qa-features')) {
    for (const f of fs.readdirSync('scripts/qa-features').filter((x) => x.endsWith('.mjs')).sort()) {
        console.log(`\n6. ${f}`);
        // A page that is not built yet reads as empty (its checks fail, the run goes on).
        const page = (slug) => (fs.existsSync(`dist/${slug}/index.html`) ? fs.readFileSync(`dist/${slug}/index.html`, 'utf8') : '');
        try {
            const mod = await import(new URL(`./qa-features/${f}`, import.meta.url));
            await mod.default({ check, load, inr, page });
        } catch (e) { check(`${f} ran without an error`, false, String(e.message || e).slice(0, 200)); }
    }
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
