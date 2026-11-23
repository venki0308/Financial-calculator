import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, Landmark } from 'lucide-react';
import { RATE_CONTEXT } from '../data/rateEnvironment';
import { noteText } from '../data/liveRates';
import { useLiveRates } from '../hooks/useLiveRates';
import RatesAsOf from './RatesAsOf';

/**
 * Collapsible "market context" card: the bank and RBI rate notes from public/config.json → rates.notes,
 * in the user's language (remote copy when online, built-in offline), with the date they were checked.
 */
export default function RateContextNote({ type }: { type: keyof typeof RATE_CONTEXT }) {
    const { i18n } = useTranslation();
    const rates = useLiveRates();
    const [open, setOpen] = useState(false);
    const ctx = RATE_CONTEXT[type];
    if (!ctx) return null;
    const lang = i18n.language;
    return (
        <div className="rounded-2xl border border-border bg-card overflow-hidden mb-4" data-rate-note={type}>
            <button onClick={() => setOpen(p => !p)} className="w-full flex items-center justify-between p-4" aria-expanded={open}>
                <div className="flex items-center gap-2 min-w-0">
                    <div className="p-1 bg-blue-500/10 rounded text-blue-500 shrink-0"><Landmark size={14} /></div>
                    <div className="min-w-0 text-left">
                        <span className="block text-foreground font-bold text-sm truncate">{noteText(rates, lang, ctx.title)}</span>
                        <RatesAsOf />
                    </div>
                </div>
                {open ? <ChevronUp size={16} className="text-muted-foreground shrink-0" /> : <ChevronDown size={16} className="text-muted-foreground shrink-0" />}
            </button>
            {open && (
                <p className="px-4 pb-4 text-[11px] text-foreground/80 leading-relaxed whitespace-pre-line">
                    {noteText(rates, lang, ctx.body)}
                </p>
            )}
        </div>
    );
}
