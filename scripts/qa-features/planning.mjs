/**
 * QA for the planning group: /expense-tracker, /business-tracker, /term-insurance-cover,
 * /health-insurance-claim-settlement-ratio, /property-appreciation, /break-even, /financial-planning.
 * (a) Each formula in src/landing/features/math-planning.ts is re-implemented here a different way and
 *     compared with the copy (and, for the Smart Planner's tax, with the app's compareSalaryTax).
 * (b) Each page's headline figure, computed here independently, must appear in the built HTML.
 */
export default async function ({ check, load, inr, page }) {
    const m = await load('src/landing/features/math-planning.ts');
    const biz = await load('src/utils/businessStorage.ts');
    const tax = await load('src/utils/incomeTax.ts');
    const near = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;
    const html = async (slug) => { try { return String(await page(slug)); } catch { return ''; } };

    // ── Break-even: smallest whole number of units at which sales cover all costs (search, not division).
    const beSearch = (fixed, price, variable) => {
        if (price <= variable) return 0;
        let u = 0;
        while (u * price < fixed + u * variable) u++;
        return u;
    };
    for (const [f, p, v] of [[50000, 200, 120], [30000, 15, 6], [25000, 600, 250], [60000, 450, 270], [1000, 7, 3], [20000, 100, 110], [0, 50, 10]]) {
        const got = m.breakEven(f, p, v);
        check(`break-even units ${f}/${p}/${v}`, got.breakEvenUnits === beSearch(f, p, v), `${got.breakEvenUnits} vs ${beSearch(f, p, v)}`);
        check(`break-even profit row ${f}/${p}/${v}`, got.projection.every((r) => near(r.profit, r.units * (p - v) - f)));
    }
    {
        const h = await html('break-even');
        const b = beSearch(50000, 200, 120);
        check('break-even page shows 625 units and the sales', h.includes(b.toLocaleString('en-IN')) && h.includes(inr(b * 200)));
    }

    // ── Property: repeated multiplication / division instead of Math.pow.
    const grow = (v, r, y) => { let x = v; for (let i = 0; i < y; i++) x *= 1 + r / 100; return x; };
    const deflate = (v, i, y) => { let x = v; for (let k = 0; k < y; k++) x /= 1 + i / 100; return x; };
    for (const [v, r, y] of [[6000000, 6, 10], [6000000, 3.6, 10], [2500000, 8, 20], [9000000, 5, 15], [5000000, 0, 7]]) {
        check(`appreciation ${v}@${r}% ${y}y`, near(m.appreciatedValue(v, r, y), grow(v, r, y), 0.01));
        check(`today's money ${v} 5% ${y}y`, near(m.todaysMoney(v, 5, y), deflate(v, 5, y), 0.01));
    }
    check('appreciation forecast years 5/10/15/20', m.appreciationForecast(1e6, 7).map((x) => x.years).join() === '5,10,15,20');
    // Stamp duty (W3-07): Maharashtra registration fee table, conveyance ₹100 + ₹10 per ₹1,000 above ₹10,000, at most
    // ₹30,000 (IGR Maharashtra). Independent: the registration from the fee table itself, the others by percentage.
    const mhReg = (v) => Math.min(100 + 10 * Math.ceil((v - 10000) / 1000), 30000);
    for (const v of [2000000, 3000000, 8000000, 25000000]) {
        const a = m.stampDutyCost(v, 5, 1, 1, 30000);
        check(`stamp duty ${v} in Maharashtra: registration within ₹30,000`, a.reg === Math.min(v / 100, 30000) && (v < 3000000 || a.reg === mhReg(v)) && near(a.total, v * 0.06 + a.reg, 0.01));
    }
    check('stamp duty: no limit when none is entered', m.stampDutyCost(8000000, 4, 0.5, 1.5, 0).reg === 40000);
    {
        const h = await html('property-appreciation');
        check('property page shows ₹60 lakh at 6% for 10 years', h.includes(inr(grow(6000000, 6, 10))));
        check('property page shows ₹80 lakh in Maharashtra: ₹30,000 registration, ₹5,10,000 in all', h.includes(inr(30000)) && h.includes(inr(8000000 * 0.05 + 30000 + 8000000 * 0.01)));
    }

    // ── Life cover (owner decision 29 Nov 2026: one need = the breakdown total): 16 years of income
    //    + loans + ₹25 lakh per child who still needs fees, summed here; rules of thumb 15× / 20×.
    for (const [inc, loans, kids] of [[1200000, 0, 2], [1500000, 4000000, 1], [600000, 0, 0], [900000, 0, 0], [1800000, 6000000, 3], [1000000, 0, 4], [2500000, 1500000, 2]]) {
        const c = m.lifeCover(inc, loans, kids);
        let need = loans; for (let y = 0; y < 16; y++) need += inc; for (let k = 0; k < kids; k++) need += 2500000;
        check(`life cover ${inc}/${loans}/${kids} kids`, c.total === need && c.incomeReplace + c.loanCover + c.childEducation + c.emergencyFund === need && c.rule15 === inc * 15 && c.rule20 === inc * 20, `${c.total} vs ${need}`);
    }
    {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync('src/pages/InsuranceCalculator.tsx', 'utf8').replace(/\s+/g, ' ');
        check('InsuranceCalculator.tsx still has the life cover need math-planning copied',
            src.includes('const CHILD_EDUCATION = 2500000;') && src.includes('return income * 15 + loans + kids * CHILD_EDUCATION + income;')
            && src.includes('minimum: annualIncome * 15,') && src.includes('recommended: annualIncome * 20,'));
        const h = await html('term-insurance-cover');
        // ₹12 lakh income, 2 children who still need fees, no loans: 16 × 12 lakh + 2 × 25 lakh = ₹2.42 crore.
        check('term page shows ₹2.42 crore for ₹12 lakh income and 2 children', h.includes('₹2.42 crore'));
        check('term page shows no premium figure and no per-dependent rule', !/premium of ₹|per dependent|Recommended \(20/.test(h));
    }

    // ── 50/30/20.
    for (const pay of [25000, 30000, 50000, 75000, 100000, 200000]) {
        const s = m.split503020(pay);
        check(`50/30/20 on ${pay}`, near(s.needs + s.wants + s.savings, pay, 0.001) && near(s.needs, pay / 2) && near(s.savings * 5, pay));
    }
    {
        const h = await html('expense-tracker');
        check('expense-tracker page shows the ₹50,000 split', h.includes(inr(25000)) && h.includes(inr(15000)) && h.includes(inr(10000)));
    }

    // ── Business Tracker: app's calcBizTotals vs a plain sum, and the margin.
    const day = [
        { type: 'income', amount: 14200 }, { type: 'income', amount: 1800 },
        { type: 'expense', amount: 10500 }, { type: 'expense', amount: 350 }, { type: 'expense', amount: 250 },
    ];
    const t = biz.calcBizTotals(day);
    const inc = day.filter((e) => e.type === 'income').reduce((a, e) => a + e.amount, 0);
    const exp = day.filter((e) => e.type === 'expense').reduce((a, e) => a + e.amount, 0);
    check('business day totals', t.income === inc && t.expenses === exp && t.net === inc - exp);
    check('business margin', near(m.bizMargin(inc, inc - exp), 100 * (1 - exp / inc), 1e-9) && m.bizMargin(0, -5) === null);
    {
        const monthNet = 26 * (15000 - 11000) - (20000 + 30000 + 6000);
        const h = await html('business-tracker');
        check('business page shows the month’s net profit', h.includes(inr(monthNet)));
    }

    // ── Smart Planner: tax vs the app's compareSalaryTax (no surcharge below ₹50 lakh), SIP by month-by-month simulation, score by rule table.
    for (const g of [300000, 600000, 1200000, 1275000, 1300000, 1500000, 1800000, 2400000, 3600000, 4800000]) {
        check(`planner tax ${g} = compareSalaryTax`, m.plannerAnnualTax(g) === tax.compareSalaryTax(g, 0).newTax.totalTax, `${m.plannerAnnualTax(g)} vs ${tax.compareSalaryTax(g, 0).newTax.totalTax}`);
    }
    const sipSim = (sip, years, rate = 12) => { let b = 0; for (let i = 0; i < years * 12; i++) b = (b + sip) * (1 + rate / 1200); return b; };
    for (const [corpus, yrs] of [[2500000, 18], [11250000, 32], [24750000, 20]]) {
        const sip = m.plannerSipForCorpus(corpus, yrs);
        check(`planner SIP reaches ${corpus} in ${yrs}y`, near(sipSim(sip, yrs), corpus, 1));
    }
    // G7-19 (1.3.3): the money left is take-home − expenses − EMIs and the savings rate is a share of take-home;
    // the investing part is never negative.
    const score = (salary, age, expenses, savings, emi) => {
        const post = Math.round((salary * 12 - tax.compareSalaryTax(salary * 12, 0).newTax.totalTax) / 12);
        const sr = ((post - expenses - emi) / post) * 100;
        const er = (emi / post) * 100;
        const em = savings / expenses;
        const pts = (sr >= 30 ? 30 : sr >= 20 ? 22 : sr >= 10 ? 12 : 5) + (er <= 20 ? 25 : er <= 30 ? 18 : er <= 40 ? 10 : 3) + (em >= 6 ? 25 : em >= 3 ? 15 : 5) + Math.max(0, Math.min(20, Math.round((sr / Math.min(100 - age, 80)) * 20)));
        return Math.min(100, pts);
    };
    // G7-20: retirement need = 1.5 × expenses grown yearly by inflation to age 60, 25 years of it (G7 worked
    // example: age 28, ₹25,000, 5% → ₹5,36,05,592). Independent: grow year by year instead of a power.
    const corpusInd = (expenses, age, inf) => { let need = expenses * 1.5; for (let y = age; y < Math.max(60, age + 1); y++) need *= 1 + inf / 100; return need * 12 * 25; };
    for (const [e, a, inf] of [[25000, 28, 5], [25000, 28, 6], [25000, 28, 0], [40000, 45, 5], [40000, 62, 5]]) {
        check(`planner retirement corpus ${e}/${a}/${inf}%`, near(m.smartPlan(100000, a, e, 0, 0, inf).retireCorpus, corpusInd(e, a, inf), 0.01));
    }
    check('planner retirement corpus at age 28, ₹25,000, 5% = ₹5,36,05,592 (G7 worked example)', Math.round(corpusInd(25000, 28, 5)) === 53605592);
    for (const a of [[50000, 28, 25000, 100000, 0], [35000, 25, 22000, 30000, 5000], [80000, 32, 40000, 300000, 15000], [150000, 35, 60000, 400000, 50000], [120000, 40, 55000, 700000, 35000]]) {
        check(`planner score ${a.join('/')}`, m.smartPlan(...a).score === score(...a), `${m.smartPlan(...a).score} vs ${score(...a)}`);
    }
    {
        const h = await html('financial-planning');
        check('financial-planning page shows the default score', h.includes(`${score(50000, 28, 25000, 100000, 0)}/100`));
        const post = Math.round((600000 - tax.compareSalaryTax(600000, 0).newTax.totalTax) / 12);
        check('financial-planning page shows the money left after tax, expenses and EMIs', h.includes(inr(post - 25000)));
    }

    // ── IRDAI claim figures: recompute the shares IRDAI prints in Annual Report 2024-25 Table I.29.
    const share = (x, total) => Math.round((x / total) * 10000) / 100;
    const nTot = 20.73 + 351.85, aTot = 7584.58 + 124903.22;
    check('IRDAI I.29 by number: 87.50 / 7.92 / 4.58', share(326.01, nTot) === 87.5 && share(29.51, nTot) === 7.92 && share(17.07, nTot) === 4.58);
    check('IRDAI I.29 by amount: 71.14 / 13.98 / 8.61 / 6.27', share(94247.60, aTot) === 71.14 && share(18521.02, aTot) === 13.98 && share(11412.42, aTot) === 8.61 && share(8306.76, aTot) === 6.27);
    {
        const h = await html('health-insurance-claim-settlement-ratio');
        check('claim page shows the industry 87.5% by number and 71.14% by amount', h.includes('87.5%') && h.includes('71.14%'));
        // Average paid per claim: IRDAI para I.6.5.5 states ₹28,910.
        const avg = (94247.60 * 1e7) / (326.01 * 1e5);
        check('IRDAI average paid per claim within ₹1 of ₹28,910', Math.abs(avg - 28910) <= 1, String(avg));
        check('claim page shows the computed average paid per claim', h.includes(inr(avg)));
        check('claim page has no insurer-wise (Handbook) figures', !/Star Health|Care Health|Niva Bupa|ManipalCigna|Aditya Birla|Table 53|Handbook/.test(h));
    }
}
