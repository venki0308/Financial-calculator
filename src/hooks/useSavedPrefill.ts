import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useCalculatorStore, type Calculation } from '../store/useCalculatorStore';
import { markReopened } from '../utils/reopenQuiet';

/**
 * Reopen a saved calculation (or a history entry) with its inputs: the Saved and History screens open
 * a calculator at `<route>?saved=<entry id>`, and the calculator calls this hook with its fixed tool id
 * (or ids, for one screen that serves several tools) and a function that puts every stored input back.
 *
 * `apply` runs once per entry, after the first render, only for an entry written by this tool. The
 * address keeps `?saved=`, so Back to the calculator and a refresh bring the same entry back.
 * Input keys are named per calculator and must stay stable (old saves keep their keys).
 */
export function useSavedPrefill(
    calculatorId: string | readonly string[],
    apply: (inputs: Record<string, any>, entry: Calculation) => void,
): void {
    const location = useLocation();
    const entryId = new URLSearchParams(location.search).get('saved');
    const done = useRef<string | null>(null);
    const ids = typeof calculatorId === 'string' ? [calculatorId] : calculatorId;
    // Read from the store so an entry that only gets its id from the start-up migration a moment after
    // the screen opened is still applied.
    const entry = useCalculatorStore((s) => (entryId ? s.savedCalculations.find((c) => c.id === entryId) ?? s.history.find((c) => c.id === entryId) : undefined));
    useEffect(() => {
        if (!entryId || !entry || done.current === entryId) return;
        if (!entry.calculatorId || !ids.includes(entry.calculatorId)) return;
        done.current = entryId;
        // Putting the inputs back is not a new calculation: no history entry until the user changes something.
        markReopened(ids);
        apply(entry.inputValues || {}, entry);
        // apply is the screen's own setter list; it only needs to run when the entry (or its id) changes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [entryId, entry?.calculatorId, ids.join(',')]);
}

/** A stored number, or the fallback when the stored value is missing or not a finite number. */
export const savedNumber = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
