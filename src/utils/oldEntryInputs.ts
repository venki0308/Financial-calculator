import type { Calculation } from '../store/useCalculatorStore';

/**
 * True for a saved or history entry written by an older build (build 24 and before) that did not store
 * every input its calculator needs, so reopening it cannot give back the figures on its card. The screen
 * then reopens with what was stored and says so (OldEntryNote: "Saved by an older version. Some inputs
 * were not stored, so check the figures."); the missing value is never guessed (owner, 30 Nov 2026).
 * Read from the stored shape only: entries written by this build always carry the keys checked here.
 */
export function oldEntryMissesInputs(entry: Calculation | undefined | null): boolean {
    if (!entry || !entry.calculatorId) return false;
    const iv = (entry.inputValues || {}) as Record<string, unknown>;
    const rv = (entry.resultValues && typeof entry.resultValues === 'object' ? entry.resultValues : {}) as Record<string, unknown>;
    switch (entry.calculatorId) {
        // The state subsidy (EV) and, in History, the down payment were never stored.
        case 'two-wheeler-loan': return iv.stateSubsidy === undefined && ((iv.mode ?? iv.vehicleType) === 'electric' || iv.downPaymentPct === undefined);
        // Only the regime and year were stored, no salary.
        case 'income-tax': return iv.mode === undefined;
        // Only the number of employers was stored, no salary.
        case 'form16-tax': return !Array.isArray(iv.employers);
        // Only the number of cards was stored, not the cards.
        case 'cc-payoff': return !Array.isArray(iv.cards) && iv.mode !== 'saved';
        // Income and card types were stored, not the user's cards.
        case 'cc-compare': return !Array.isArray(iv.cards);
        // The VPF share was never stored (History also had no salary hike).
        case 'epf': return iv.vpfPct === undefined;
        // A Monthly save stored the hidden yearly field: its invested total is not that amount × 15.
        case 'ssy': return iv.mode === undefined && typeof rv.invested === 'number' && typeof iv.annual === 'number' && Math.abs(rv.invested - iv.annual * 15) > 1;
        default: return false;
    }
}
