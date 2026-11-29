/**
 * PRAG Calculator — Portfolio Rebalancing & Allocation Guide
 * Calculation engine for asset rebalancing.
 */

import { ASSET_CLASSES, type AssetKey } from '../constants/assetAllocation';

export interface PortfolioAsset {
    key: AssetKey;
    name: string;
    currentValue: number;
    targetPercent: number;
    color: string;
}

export interface RebalancingAction {
    asset: string;
    key: AssetKey;
    currentValue: number;
    currentPercent: number;
    targetPercent: number;
    targetValue: number;
    action: 'BUY' | 'SELL' | 'HOLD';
    amount: number;
    estimatedTax?: number;
    color: string;
}

export interface PRAGResults {
    totalPortfolioValue: number;
    currentAllocation: Record<AssetKey, number>;
    targetAllocation: Record<AssetKey, number>;
    rebalancingActions: RebalancingAction[];
    portfolioHealthScore: number;
    healthGrade: string;
    // No expected return, volatility or growth projection (owner, 29 Nov 2026): they came from fixed,
    // made-up asset returns. Neither the app screen nor the website shows them any more.
    smartInsights: Array<{ text: string; tone: 'info' | 'warning' | 'success'; key: string }>;
    newInvestmentPlan?: {
        monthlyAmount: number;
        /** New money needed to reach the target split without selling: the total must grow until the most
         *  over-weight class is at its target share. null when a class you hold has a target of 0%
         *  (it can only reach 0% by selling). */
        newMoneyNeeded: number | null;
        /** ceil(newMoneyNeeded ÷ monthly amount), or null when not possible without selling. */
        monthsWithoutSelling: number | null;
        /** Each month's amount per class, in proportion to what each class must still be bought. */
        allocationWithoutSelling: Record<AssetKey, number>;
        /** What each class must be bought in all (₹), to reach the target at the grown total. */
        buyWithoutSelling: Record<AssetKey, number>;
    };
}

export interface PRAGInputs {
    holdings: Record<AssetKey, number>;
    targetAllocation: Record<AssetKey, number>;
    rebalanceMode: 'full' | 'newInvestment' | 'partial';
    newMonthlyInvestment?: number;
    deviationThreshold?: number; // for partial mode
    /** Ignored: the growth projection was removed (owner, 29 Nov 2026). Kept so older callers still type-check. */
    projectionYears?: number;
}

function getAssetConfig(key: AssetKey) {
    return ASSET_CLASSES.find(a => a.key === key)!;
}

export function calculatePRAG(inputs: PRAGInputs): PRAGResults {
    const { holdings, targetAllocation, rebalanceMode, newMonthlyInvestment, deviationThreshold = 5 } = inputs;

    const totalValue = Object.values(holdings).reduce((s, v) => s + v, 0);
    if (totalValue === 0) {
        return emptyResults();
    }

    // Current allocation percentages
    const currentAllocation: Record<AssetKey, number> = {} as Record<AssetKey, number>;
    for (const key of Object.keys(holdings) as AssetKey[]) {
        currentAllocation[key] = Math.round((holdings[key] / totalValue) * 1000) / 10;
    }

    // Rebalancing actions
    const actions: RebalancingAction[] = ASSET_CLASSES.map(asset => {
        const currentVal = holdings[asset.key] || 0;
        const currentPct = totalValue > 0 ? (currentVal / totalValue) * 100 : 0;
        const targetPct = targetAllocation[asset.key] || 0;
        const targetVal = totalValue * targetPct / 100;
        const diff = targetVal - currentVal;

        let action: 'BUY' | 'SELL' | 'HOLD' = 'HOLD';
        let amount = 0;

        if (rebalanceMode === 'partial') {
            if (Math.abs(currentPct - targetPct) > deviationThreshold) {
                action = diff > 0 ? 'BUY' : 'SELL';
                amount = Math.abs(diff);
            }
        } else if (rebalanceMode === 'full') {
            if (Math.abs(diff) > 100) {
                action = diff > 0 ? 'BUY' : 'SELL';
                amount = Math.abs(diff);
            }
        }

        return {
            asset: asset.fallbackLabel,
            key: asset.key,
            currentValue: currentVal,
            currentPercent: Math.round(currentPct * 10) / 10,
            targetPercent: targetPct,
            targetValue: Math.round(targetVal),
            action,
            amount: Math.round(amount),
            color: asset.color,
        };
    });

    // Portfolio health score
    const healthScore = calculateHealthScore(currentAllocation, targetAllocation, holdings);
    const healthGradeKey = healthScore >= 80 ? 'prag.gradeExcellent' : healthScore >= 60 ? 'prag.gradeGood' : healthScore >= 40 ? 'prag.gradeFair' : 'prag.gradePoor';
    const healthGrade = healthGradeKey; // consumers should use t(healthGrade, fallback)

    // New investment plan (no-sell rebalancing)
    let newInvestmentPlan: PRAGResults['newInvestmentPlan'];
    if (rebalanceMode === 'newInvestment' && newMonthlyInvestment && newMonthlyInvestment > 0) {
        // Without selling, every holding stays; the total N must grow until each class is at most its
        // target share: N = max over classes with a target of holding ÷ target share. A class held with a
        // 0% target can never get there. Then each class is bought up to N × its share.
        const held0 = ASSET_CLASSES.some(a => (holdings[a.key] || 0) > 0 && !((targetAllocation[a.key] || 0) > 0));
        const grownTotal = ASSET_CLASSES.reduce((m, a) => {
            const share = (targetAllocation[a.key] || 0) / 100;
            return share > 0 ? Math.max(m, (holdings[a.key] || 0) / share) : m;
        }, totalValue);
        const buyWithoutSelling = {} as Record<AssetKey, number>;
        const allocationWithoutSelling = {} as Record<AssetKey, number>;
        const newMoneyNeeded = held0 ? null : Math.max(0, grownTotal - totalValue);
        for (const asset of ASSET_CLASSES) {
            const buy = held0 ? 0 : Math.max(0, grownTotal * (targetAllocation[asset.key] || 0) / 100 - (holdings[asset.key] || 0));
            buyWithoutSelling[asset.key] = Math.round(buy);
            allocationWithoutSelling[asset.key] = newMoneyNeeded && newMoneyNeeded > 0 ? Math.round(newMonthlyInvestment * buy / newMoneyNeeded) : 0;
        }
        const monthsWithoutSelling = newMoneyNeeded === null ? null : Math.ceil(Math.round(newMoneyNeeded) / newMonthlyInvestment);

        newInvestmentPlan = { monthlyAmount: newMonthlyInvestment, newMoneyNeeded: newMoneyNeeded === null ? null : Math.round(newMoneyNeeded), monthsWithoutSelling, allocationWithoutSelling, buyWithoutSelling };
    }

    // Smart insights
    const smartInsights = generateInsights(currentAllocation, targetAllocation, holdings, totalValue);

    return {
        totalPortfolioValue: totalValue,
        currentAllocation,
        targetAllocation,
        rebalancingActions: actions,
        portfolioHealthScore: healthScore,
        healthGrade,
        smartInsights,
        newInvestmentPlan,
    };
}

function calculateHealthScore(
    current: Record<AssetKey, number>,
    target: Record<AssetKey, number>,
    holdings: Record<AssetKey, number>,
): number {
    let score = 0;
    const totalValue = Object.values(holdings).reduce((s, v) => s + v, 0);

    // Diversification: +20 for having 3+ asset classes > 5%
    const diversified = Object.values(current).filter(v => v > 5).length;
    score += Math.min(20, diversified * 5);

    // Alignment: +40 max, deduct 2 per % point deviation
    let totalDeviation = 0;
    for (const key of Object.keys(current) as AssetKey[]) {
        totalDeviation += Math.abs((current[key] || 0) - (target[key] || 0));
    }
    score += Math.max(0, 40 - totalDeviation * 2);

    // (No fixed "freshness" credit: it gave every portfolio 15 points for nothing. Owner, 29 Nov 2026.)

    // Liquidity ratio: cash + debt >= 20% → +20
    const liquidityRatio = ((current.cash || 0) + (current.debt || 0));
    score += liquidityRatio >= 20 ? 20 : Math.round(liquidityRatio);

    // The three parts above give at most 80 points: shown out of 100.
    return Math.min(100, Math.max(0, Math.round(score * 100 / 80)));
}

function generateInsights(
    current: Record<AssetKey, number>,
    target: Record<AssetKey, number>,
    holdings: Record<AssetKey, number>,
    totalValue: number,
): Array<{ text: string; tone: 'info' | 'warning' | 'success'; key: string }> {
    const insights: Array<{ text: string; tone: 'info' | 'warning' | 'success'; key: string }> = [];

    // The insights describe the split only, never what to buy (owner, 29 Nov 2026).
    const equityDiff = (current.equity || 0) - (target.equity || 0);
    if (equityDiff > 10) {
        insights.push({ key: 'prag.insightEquityHigh', text: 'Your equity share is more than 10 points above your target.', tone: 'warning' });
    }
    if ((current.international || 0) < 1 && (target.international || 0) > 0) {
        insights.push({ key: 'prag.insightNoIntl', text: 'Your target has international assets, but you hold none yet.', tone: 'info' });
    }
    if ((current.cash || 0) > 15 && (current.cash || 0) > (target.cash || 0)) {
        insights.push({ key: 'prag.insightHighCash', text: 'Cash is more than 15% of your portfolio and above your target.', tone: 'warning' });
    }
    if ((current.debt || 0) < 5 && totalValue > 100000 && (target.debt || 0) > 0) {
        insights.push({ key: 'prag.insightNoDebt', text: 'Debt is less than 5% of your portfolio.', tone: 'warning' });
    }

    const totalDeviation = Object.keys(current).reduce((s, k) => s + Math.abs((current[k as AssetKey] || 0) - (target[k as AssetKey] || 0)), 0);
    if (totalDeviation < 10) {
        insights.push({ key: 'prag.insightWellBalanced', text: 'Your portfolio is well-aligned with your target allocation. Keep monitoring quarterly.', tone: 'success' });
    }

    return insights;
}

function emptyResults(): PRAGResults {
    const empty: Record<AssetKey, number> = { equity: 0, debt: 0, gold: 0, realEstate: 0, international: 0, cash: 0 };
    return {
        totalPortfolioValue: 0,
        currentAllocation: { ...empty },
        targetAllocation: { ...empty },
        rebalancingActions: [],
        portfolioHealthScore: 0,
        healthGrade: 'prag.gradePoor',
        smartInsights: [],
    };
}
