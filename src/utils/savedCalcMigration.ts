/**
 * Start-up migration (29 Nov 2026): every saved and history entry gets its fixed tool id
 * (`calculatorId`), so it opens its calculator with its inputs, whatever language it was saved in.
 *
 * Older builds stored only `calculatorType`: an English name ('SIP Calculator'), a short code ('swp',
 * 'ci'), or the name in the user's language (t('nps.calculatorType'), t('goldLoan.title'), ...). Each is
 * mapped here; an entry that cannot be mapped is kept as it is (shown as a plain saved result, never
 * deleted). Runs after the integrity check in App.tsx on every start; entries that already have an id
 * are left alone, so running it again changes nothing.
 */
import { useCalculatorStore, type Calculation } from '../store/useCalculatorStore';
import { useLiveStatusStore } from '../store/useLiveStatusStore';
import { calcById, calcForSavedType } from '../data/calculatorList';
import { SAVED_TYPE_NAMES } from '../data/savedTypeNames.generated';

const PATTERNS = SAVED_TYPE_NAMES.map(([p, id]) => [new RegExp(p, 'u'), id] as const);
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The fixed tool id of an old stored calculator name in any of the six languages, or undefined. */
export function calculatorIdForType(calculatorType: string | undefined | null): string | undefined {
    if (!calculatorType) return undefined;
    const tool = calcForSavedType(calculatorType);
    if (tool) return tool.id;
    const n = norm(calculatorType);
    for (const [re, id] of PATTERNS) if (re.test(n)) return id;
    // "<name> (<mode>)" as the GST screen wrote it: the name alone
    const bare = n.replace(/\s*\([^)]*\)\s*$/, '');
    if (bare !== n) for (const [re, id] of PATTERNS) if (re.test(bare)) return id;
    return undefined;
}

/** The list with every mappable entry given its id; `changed` counts the entries that got one. */
export function withCalculatorIds(list: Calculation[]): { list: Calculation[]; changed: number; unmapped: number } {
    let changed = 0, unmapped = 0;
    const out = list.map((c) => {
        if (!c || typeof c !== 'object') return c;
        if (c.calculatorId && calcById(c.calculatorId)) return c;
        const id = calculatorIdForType(c.calculatorType);
        if (!id) { unmapped++; return c; }
        changed++;
        // Old CAGR entries stored the CAGR percentage as the headline: write it as a percentage, not ₹.
        return { ...c, calculatorId: id, ...(id === 'cagr' && !c.primaryFormat ? { primaryFormat: 'pct' as const } : {}) };
    });
    return { list: out, changed, unmapped };
}

/**
 * My Loans profiles that older builds wrote next to a saved calculation, for tools that now save only to
 * Saved (owner, 29 Nov 2026, G5-23: property saves only in Saved). Older builds gave both the same id, so a
 * profile whose id is also a saved calculation is a duplicate and is removed; a profile without that twin
 * is kept (nothing the user saved is lost).
 */
const SAVED_ONLY_PROFILE_TYPES = new Set(['Property']);

export function retireDuplicateProfiles(): number {
    const savedIds = new Set((useCalculatorStore.getState().savedCalculations || []).map((c) => c && c.id));
    const { savedProfiles } = useLiveStatusStore.getState();
    const keep = (savedProfiles || []).filter((p) => !(p && SAVED_ONLY_PROFILE_TYPES.has(p.calculatorType) && savedIds.has(p.id)));
    const removed = (savedProfiles || []).length - keep.length;
    if (removed) useLiveStatusStore.setState({ savedProfiles: keep });
    return removed;
}

/** Give every saved and history entry its tool id. Safe to call on every start. */
export function migrateSavedCalculations(): { changed: number; unmapped: number; retiredProfiles: number } {
    const { savedCalculations, history, setAll } = useCalculatorStore.getState();
    const s = withCalculatorIds(savedCalculations || []);
    const h = withCalculatorIds(history || []);
    if (s.changed || h.changed) setAll(s.list, h.list);
    const retiredProfiles = retireDuplicateProfiles();
    return { changed: s.changed + h.changed, unmapped: s.unmapped + h.unmapped, retiredProfiles };
}
