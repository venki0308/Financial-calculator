import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Info } from 'lucide-react';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { oldEntryMissesInputs } from '../utils/oldEntryInputs';

/**
 * One line on a calculator reopened from a saved or history item (?saved=<id>) that an older build wrote
 * without every input: the screen shows what was stored, and this line says some inputs were not stored.
 * Nothing on new calculations. Rendered once by Layout, above the bottom navigation.
 */
export default function OldEntryNote() {
    const { t } = useTranslation();
    const location = useLocation();
    const id = new URLSearchParams(location.search).get('saved');
    const entry = useCalculatorStore((s) => (id ? s.savedCalculations.find((c) => c.id === id) ?? s.history.find((c) => c.id === id) : undefined));
    if (!id || !oldEntryMissesInputs(entry)) return null;
    return (
        <div role="status" data-old-entry-note
            className="fixed left-0 right-0 mx-auto w-full max-w-[428px] px-4 z-[9998] pointer-events-none"
            style={{ bottom: 'calc(84px + max(env(safe-area-inset-bottom, 0px), var(--safe-area-inset-bottom, 0px)))' }}>
            <p className="flex items-start gap-2 rounded-xl bg-card border border-border shadow-lg px-3 py-2 text-xs text-foreground break-words">
                <Info size={14} className="flex-shrink-0 mt-0.5 text-muted-foreground" aria-hidden />
                <span>{t('saved.olderVersionNote')}</span>
            </p>
        </div>
    );
}
