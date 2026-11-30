/**
 * A saved or history item reopened on its calculator (?saved=<id>, useSavedPrefill) is not a new
 * calculation: putting its inputs back must not write a history entry. History keeps 50 entries, so every
 * reopen used to push the oldest real entry out (a SIP added one each time it was opened).
 *
 * useSavedPrefill marks the tool as reopened; the history store skips that tool's entries until the user
 * changes something on the screen (a typed value, a picked option, a tap on a control). Any screen,
 * with useHistoryTracker or its own addHistory, is covered because both end in the store's addHistory.
 */
let quietIds: readonly string[] | null = null;
let listening = false;

function wake(e: Event) {
    if (!e.isTrusted) return;
    const el = e.target as Element | null;
    // A tap counts when it is on a control (a mode tab, a chip, a switch); a scroll or a tap on text does not.
    if (e.type === 'click' && !(el && el.closest && el.closest('button, a, input, select, textarea, label, [role=tab], [role=button], [role=switch], [role=radio], [role=option]'))) return;
    quietIds = null;
}

/** The tool(s) whose screen has just been filled from a saved or history item. */
export function markReopened(ids: readonly string[]): void {
    quietIds = ids;
    if (listening || typeof document === 'undefined') return;
    listening = true;
    for (const type of ['input', 'change', 'click', 'keydown']) document.addEventListener(type, wake, true);
}

/** True while a history entry of this tool would only repeat the reopened item (the user has changed nothing). */
export function isReopenedUntouched(calculatorId: string | undefined): boolean {
    return !!quietIds && !!calculatorId && quietIds.includes(calculatorId);
}
