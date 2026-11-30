import { create } from 'zustand';
import { trackCalculated } from '../lib/analytics';
import { persist, createJSONStorage } from 'zustand/middleware';
import { safeLocalStorage } from '../utils/safeStorage';
import { useNotificationStore } from './useNotificationStore';
import { calcByPath } from '../data/calculatorList';
import { isReopenedUntouched } from '../utils/reopenQuiet';

export interface Calculation {
    id: string;
    /**
     * Fixed id of the tool that wrote this entry (`CalcItem.id` in src/data/calculatorList.ts: never
     * translated, never shown). Reopening a saved item and its name on the Saved and History screens
     * go by this id. Missing only on entries written before 29 Nov 2026 that the start-up migration
     * (src/utils/savedCalcMigration.ts) could not map; those are shown as a plain saved result.
     */
    calculatorId?: string;
    /** Label for old data only (an English name or short code; older builds also wrote translated names). */
    calculatorType: string;
    /**
     * i18n key of the label each stored input or result carries on its calculator (e.g.
     * { currentSalary: 'sh.currentAnnualSalary' }), so the Saved screen names it the way the screen does,
     * in the user's language. Inputs and results without a label are not listed on the saved card.
     */
    labels?: Record<string, string>;
    /** How the headline figure (resultValues.primary) is written: rupees (default), a percentage or a plain number. */
    primaryFormat?: 'inr' | 'pct' | 'number';
    /** How a listed input or result is written when it is not rupees (default: rupees above 100, else a plain number). */
    units?: Record<string, 'inr' | 'pct' | 'number'>;
    inputValues: Record<string, any>;
    resultValues: any;
    timestamp: number;
}

interface CalculatorState {
    savedCalculations: Calculation[];
    history: Calculation[];
    addSaved: (calc: Calculation) => void;
    updateSaved: (id: string, inputValues: Record<string, any>, resultValues: any) => void;
    removeSaved: (id: string) => void;
    addHistory: (calc: Calculation) => void;
    removeHistory: (id: string) => void;
    clearHistory: () => void;
    /** Replace both lists at once (the start-up migration). */
    setAll: (savedCalculations: Calculation[], history: Calculation[]) => void;
}

/** The entry with its fixed tool id: the caller's, else the tool of the screen it was written on. */
function withCalculatorId(calc: Calculation): Calculation {
    if (calc.calculatorId) return calc;
    const path = typeof window !== 'undefined' ? window.location.pathname : '';
    const tool = calcByPath(path);
    return tool ? { ...calc, calculatorId: tool.id } : calc;
}

export const useCalculatorStore = create<CalculatorState>()(
    persist(
        (set) => ({
            savedCalculations: [],
            history: [],
            addSaved: (calc) => {
                // Cap saved calculations at 200. Older entries fall off the
                // tail so localStorage quota (~5-10MB) is never silently hit,
                // which would cause subsequent persist writes to fail.
                set((s) => ({ savedCalculations: [withCalculatorId(calc), ...s.savedCalculations].slice(0, 200) }));
            },
            updateSaved: (id, inputValues, resultValues) => set((s) => ({
                savedCalculations: s.savedCalculations.map((c) =>
                    c.id === id ? { ...c, inputValues, resultValues, timestamp: Date.now() } : c
                )
            })),
            removeSaved: (id) => set((s) => ({ savedCalculations: s.savedCalculations.filter((c) => c.id !== id) })),
            addHistory: (calc) => {
                const entry = withCalculatorId(calc);
                // A saved or history item reopened on its calculator writes nothing until the user changes an
                // input (src/utils/reopenQuiet.ts): otherwise each reopen pushes the oldest of the 50 entries out.
                if (isReopenedUntouched(entry.calculatorId)) return;
                // Every calculator saves each new result here, so this is the
                // one place that records "a calculation was completed".
                trackCalculated();
                set((s) => ({
                    history: [entry, ...s.history.filter(h => h.id !== calc.id)].slice(0, 50)
                }));
            },
            setAll: (savedCalculations, history) => set({ savedCalculations, history }),
            removeHistory: (id) => set((s) => ({ history: s.history.filter((h) => h.id !== id) })),
            clearHistory: () => set({ history: [] }),
        }),
        { name: 'calculator-storage', storage: createJSONStorage(() => safeLocalStorage) }
    )
);
