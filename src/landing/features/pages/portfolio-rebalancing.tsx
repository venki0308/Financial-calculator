/**
 * /portfolio-rebalancing — primary query "portfolio rebalancing calculator" (SEO_PLAN.md §5b).
 * Buy/sell amounts, modes, new money without selling and the health score: the app's calculatePRAG
 * (src/utils/pragCalculations.ts, the "Asset Rebalancer" screen PRAGCalculator.tsx). No expected return,
 * volatility or growth projection: the app removed them in 1.3.3 (owner, 29 Nov 2026). Age-based
 * mixes: suggestAllocation (src/constants/assetAllocation.ts). Tax: Income-tax Act, 2025 ss.72,
 * 76, 196, 198; 4% cess (Finance Act 2026) — seo/research/verified-facts-invest.md.
 */
import { calculatePRAG } from '../../../utils/pragCalculations';
import type { PRAGInputs } from '../../../utils/pragCalculations';
import { suggestAllocation } from '../../../constants/assetAllocation';
import type { AssetKey } from '../../../constants/assetAllocation';
import { amt, inr, taxText } from '../fmt';
import { DataTable, Rules, Scenarios, Section } from '../ui';
import type { FeatureDef } from '../types';

const ACT = { label: 'Income-tax Act, 2025 (ss. 72, 76, 196, 198)', url: 'https://egazette.gov.in/WriteReadData/2025/265620.pdf' };
const FA = { label: 'Finance Act, 2026 (cess)', url: 'https://egazette.gov.in/WriteReadData/2026/271439.pdf' };
const SEBI = { label: 'SEBI investor site', url: 'https://investor.sebi.gov.in/' };

const zero: Record<AssetKey, number> = { equity: 0, debt: 0, gold: 0, realEstate: 0, international: 0, cash: 0 };
const HOLD = { ...zero, equity: 1400000, debt: 400000, gold: 100000, cash: 100000 };
const TARGET = { ...zero, equity: 60, debt: 30, gold: 10 };
const run = (mode: PRAGInputs['rebalanceMode'], monthly?: number) =>
    calculatePRAG({ holdings: HOLD, targetAllocation: TARGET, rebalanceMode: mode, newMonthlyInvestment: monthly });
const full = run('full');
const band = run('partial');
const NEW_MONEY = 25000;
/** With a 0% cash target the app says "Not possible without selling" (cash can only reach 0% by selling). */
const noSell = run('newInvestment', NEW_MONEY).newInvestmentPlan!;
/** The same holdings with 5% kept for gold and for cash: the no-sell route works. */
const TARGET_KEEP = { ...zero, equity: 60, debt: 30, gold: 5, cash: 5 };
const fresh = calculatePRAG({ holdings: HOLD, targetAllocation: TARGET_KEEP, rebalanceMode: 'newInvestment', newMonthlyInvestment: NEW_MONEY });
const plan = fresh.newInvestmentPlan!;
const NEED = plan.newMoneyNeeded ?? 0;
const MONTHS_NO_SELL = plan.monthsWithoutSelling ?? 0;
const act =(r: typeof full, k: AssetKey) => r.rebalancingActions.find((a) => a.key === k)!;
const moved = full.rebalancingActions.filter((a) => a.action === 'SELL').reduce((s, a) => s + a.amount, 0);
const NAME: Record<string, string> = { equity: 'Equity', debt: 'Debt', gold: 'Gold', cash: 'Cash' };
const SHOWN: AssetKey[] = ['equity', 'debt', 'gold', 'cash'];
const word = (a: { action: string; amount: number }) => (a.action === 'HOLD' ? 'Hold' : `${a.action === 'BUY' ? 'Buy' : 'Sell'} ${inr(a.amount)}`);

/** Tax on selling ₹2 lakh of equity-fund units that carry a ₹60,000 gain (rates from ss.196, 198 plus 4% cess). */
const GAIN = 60000;
const LTCG_FREE = 125000;
const stcgTax = GAIN * 0.20 * 1.04;
const ltcgTax = Math.max(0, GAIN - LTCG_FREE) * 0.125 * 1.04;

function Body() {
    const ages = [25, 35, 45, 55, 65];
    const mix = (age: number, risk: 'conservative' | 'moderate') => {
        const m = suggestAllocation(age, risk, 'wealth', 15, 1000000);
        return `${m.equity} / ${m.debt} / ${m.gold} / ${m.international} / ${m.cash}`;
    };
    return (
        <>
            <Section title={`Rebalancing a ${amt(full.totalPortfolioValue)} portfolio`}>
                <p>
                    A year of strong stock markets has pushed equity to {act(full, 'equity').currentPercent}% of this portfolio against a
                    plan of {TARGET.equity}%. The app’s rebalancer compares each holding with its target share of the total and lists the
                    trades:
                </p>
                <DataTable
                    caption="Holdings now, target mix and the trades to get there"
                    head={['Asset', 'Holding now', 'Share now', 'Target share', 'Target value', 'Trade']}
                    rows={SHOWN.map((k) => { const a = act(full, k); return [NAME[k], inr(a.currentValue), `${a.currentPercent}%`, `${a.targetPercent}%`, inr(a.targetValue), word(a)]; })}
                    note="FinCalix asset rebalancer, “full” mode: every holding goes straight back to its target share."
                />
            </Section>

            <Section title="Three ways to rebalance, compared">
                <DataTable
                    caption="Same portfolio, the app’s three modes"
                    head={['Mode', 'What it does', 'Trades in this example']}
                    rows={[
                        ['Full', 'Sell what is over target, buy what is under', SHOWN.filter((k) => act(full, k).action !== 'HOLD').map((k) => `${NAME[k]}: ${word(act(full, k))}`).join('; ')],
                        ['Partial (tolerance band)', 'Trade only assets more than 5 percentage points off target', SHOWN.filter((k) => act(band, k).action !== 'HOLD').map((k) => `${NAME[k]}: ${word(act(band, k))}`).join('; ')],
                        ['New money only', `Sell nothing; direct ${inr(NEW_MONEY)} a month to what is under target`, noSell.newMoneyNeeded === null ? 'Not possible without selling: cash has a 0% target, and only a sale can take it to 0%' : `${noSell.monthsWithoutSelling} months`],
                    ]}
                />
                <p>
                    Partial mode leaves small gaps alone. Here gold at {act(band, 'gold').currentPercent}% against {TARGET.gold}% is
                    not touched, and neither is cash at {act(band, 'cash').currentPercent}% against {TARGET.cash}%.
                </p>
            </Section>

            <Section title="Rebalancing with new money only">
                <p>
                    Without selling, nothing you hold gets smaller. The total has to grow until the most over-weight asset is back at its
                    target share. So the new-money route works only when every asset you hold keeps a target above 0%. Keep {TARGET_KEEP.gold}%
                    for gold and {TARGET_KEEP.cash}% for cash, with {TARGET_KEEP.equity}% equity and {TARGET_KEEP.debt}% debt:
                </p>
                <ol className="steps">
                    <li>Equity is the most over-weight: {inr(HOLD.equity)} must be {TARGET_KEEP.equity}% of the new total, so the total must reach {inr(full.totalPortfolioValue + NEED)}.</li>
                    <li>New money needed: {inr(full.totalPortfolioValue + NEED)} − {inr(full.totalPortfolioValue)} = {inr(NEED)}.</li>
                    <li>At {inr(NEW_MONEY)} a month that takes {MONTHS_NO_SELL} months, with {SHOWN.filter((k) => plan.allocationWithoutSelling[k] > 0).map((k) => `${inr(plan.allocationWithoutSelling[k])} to ${NAME[k].toLowerCase()}`).join(', ')} each month.</li>
                </ol>
                <p>
                    No sale means no capital gains tax, but the portfolio stays off target for those {MONTHS_NO_SELL} months. The app
                    also lets you add one amount instead of a monthly one; it splits that amount by what each asset still needs.
                </p>
            </Section>

            <Section title="How the trades are worked out">
                <ol className="steps">
                    <li>Total the portfolio: {SHOWN.map((k) => inr(HOLD[k])).join(' + ')} = {inr(full.totalPortfolioValue)}.</li>
                    <li>Target value of each asset = total × target share. Equity: {inr(full.totalPortfolioValue)} × {TARGET.equity}% = {inr(act(full, 'equity').targetValue)}.</li>
                    <li>Trade = target value − holding. Equity: {inr(act(full, 'equity').targetValue)} − {inr(HOLD.equity)} = −{inr(act(full, 'equity').amount)}, so sell {inr(act(full, 'equity').amount)}.</li>
                    <li>Sales and purchases balance: {inr(moved)} sold, {inr(moved)} bought, total unchanged.</li>
                </ol>
                <p>
                    The app also gives the portfolio a health score out of 100. It looks only at the split: how many assets hold more
                    than 5%, how close each share is to its target, and whether cash and debt together are at least 20%. This drifted
                    portfolio scores {full.portfolioHealthScore}. The app shows no expected return for a mix, because no one knows what
                    each asset will earn.
                </p>
            </Section>

            <Section title="Starting mixes by age (the app’s suggestion)">
                <DataTable
                    caption="Suggested equity / debt / gold / international / cash, % — wealth goal, 15-year horizon, ₹10 lakh portfolio"
                    head={['Age', 'Conservative', 'Moderate']}
                    rows={ages.map((a) => [String(a), mix(a, 'conservative'), mix(a, 'moderate')])}
                    note="The rebalancer’s auto-suggest starts equity at 100 minus your age, adjusts for risk appetite and goal, keeps 10% in gold and at least 5% in cash. It is a starting point, not advice."
                />
            </Section>

            <Section title="Tax when you sell to rebalance">
                <Scenarios items={[
                    { title: `Selling ${inr(200000)} of equity-fund units held over 12 months`, body: <>If those units carry a gain of {inr(GAIN)} and you have no other long-term gains this year, the gain is under the {inr(LTCG_FREE)} yearly exemption: tax {taxText(ltcgTax)}.</> },
                    { title: 'The same sale within 12 months of buying', body: <>The {inr(GAIN)} gain is short-term and taxed at 20%: {inr(GAIN * 0.2)}, plus 4% cess = {inr(stcgTax)}.</> },
                    { title: 'Selling a debt fund to buy equity', body: <>For debt-fund units bought on or after 1 April 2023, the gain is short-term however long you held them, and is taxed at your slab rate along with your other income.</> },
                ]} />
            </Section>

            <Rules checked="2026-11-17" items={[
                { text: 'A sale is taxed on the gain: sale value minus cost of the units sold.', source: ACT },
                { text: 'Equity-fund units: 20% on short-term gains (held 12 months or less); 12.5% on long-term gains above ₹1.25 lakh in a tax year.', source: ACT },
                { text: 'Units of a fund with more than 65% in debt, bought on or after 1 April 2023: gains are always short-term (section 76).', source: ACT },
                { text: 'Health and education cess of 4% applies on top of the tax.', source: FA },
                { text: 'Market investments can gain or lose value. The rebalancer works only with the amounts and targets you enter and does not forecast returns.', source: SEBI },
            ]} />
        </>
    );
}

export const portfolioRebalancingPage: FeatureDef = {
    slug: 'portfolio-rebalancing',
    title: 'Portfolio Rebalancing Calculator: Buy and Sell Amounts',
    description: 'Bring an equity, debt, gold and cash mix back to target: buy/sell amounts, rebalancing with new money only, age-based mixes and the tax on selling.',
    h1: 'Portfolio rebalancing calculator: what to buy and sell',
    crumb: 'Portfolio rebalancing',
    category: 'investments',
    updated: '2026-11-30',
    analyticsTitle: 'Website - Portfolio Rebalancing',
    eyebrow: 'Asset allocation · rebalancing',
    answer: (
        <>
            <p>A {amt(full.totalPortfolioValue)} portfolio that has drifted to {act(full, 'equity').currentPercent}% equity needs {inr(act(full, 'equity').amount)} of equity and {inr(act(full, 'cash').amount)} of cash sold, and {inr(act(full, 'debt').amount)} of debt and {inr(act(full, 'gold').amount)} of gold bought, to get back to {TARGET.equity}/{TARGET.debt}/{TARGET.gold}.</p>
            <p>Without selling, every asset you hold needs a target above 0%. With {TARGET_KEEP.gold}% kept for gold and for cash, {inr(NEED)} of new money is needed: {MONTHS_NO_SELL} months at {inr(NEW_MONEY)} a month. Selling fund units can trigger capital gains tax under the Income-tax Act, 2025.</p>
        </>
    ),
    sources: [ACT, SEBI],
    calc: { key: 'portfolio-rebalancing', props: { equity: HOLD.equity, debt: HOLD.debt, gold: HOLD.gold, cash: HOLD.cash, targetEquity: TARGET.equity, targetDebt: TARGET.debt, targetGold: TARGET.gold, monthly: NEW_MONEY } },
    Body,
    faqs: [
        { q: 'How do I rebalance my portfolio?', a: `Work out each asset’s target value (total × target %), then sell what is above it and buy what is below. In the example, ${amt(full.totalPortfolioValue)} at ${TARGET.equity}% equity means holding ${inr(act(full, 'equity').targetValue)} in equity, so ${inr(act(full, 'equity').amount)} is sold.` },
        { q: 'Can I rebalance without selling?', a: `Yes, if every asset you hold keeps a target above 0%. New money then goes only to the assets below target until the total has grown enough. With a ${TARGET_KEEP.equity}/${TARGET_KEEP.debt}/${TARGET_KEEP.gold}/${TARGET_KEEP.cash} target the example needs ${inr(NEED)} of new money, ${MONTHS_NO_SELL} months at ${inr(NEW_MONEY)} a month, with no sale and no capital gains tax.` },
        { q: 'How often should I rebalance?', a: 'There is no official rule; it is your own choice. You can rebalance on a fixed date or only when an asset drifts too far: the app’s Partial mode acts at 5 percentage points.' },
        { q: 'What is asset allocation?', a: 'How your money is split between asset types such as equity, debt, gold and cash. Equity usually moves more than debt or cash, so the split shapes how much the whole portfolio can rise or fall.' },
        { q: 'What asset allocation suits my age?', a: `The app’s auto-suggest starts with equity at 100 minus your age, then adjusts for risk appetite and goal. At 35 with a moderate profile it suggests ${suggestAllocation(35, 'moderate', 'wealth', 15, 1000000).equity}% equity.` },
        { q: 'Is there tax on rebalancing?', a: `Only when you sell at a gain. A ${inr(GAIN)} short-term gain on equity-fund units costs ${inr(stcgTax)} including cess; the same gain held over 12 months is within the ${inr(LTCG_FREE)} yearly long-term exemption if you have no other such gains.` },
    ],
    related: [
        { href: '/stp', label: 'STP calculator', note: 'Shift money between funds in steps' },
        { href: '/capital-gains', label: 'Capital gains calculator', note: 'Tax on the units you sell' },
        { href: '/sip', label: 'SIP calculator', note: 'Monthly investing into the target mix' },
        { href: '/cagr', label: 'CAGR calculator', note: 'Yearly growth of each holding' },
        { href: '/goal-planner', label: 'Goal planner', note: 'Match the mix to a goal date' },
    ],
    disclaimer: 'invest',
};
