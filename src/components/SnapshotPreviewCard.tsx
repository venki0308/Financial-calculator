/**
 * SnapshotPreviewCard — non-time-based equivalent of LiveLoanStatus.
 *
 * Used by snapshot calculators where the value doesn't accrete over time
 * but the user still wants a rich preview card before saving:
 *  - CAGR              (return-rate calculation)
 *  - Gratuity          (one-time payout at retirement)
 *  - Insurance         (premium quote)
 *  - Insurance Compare (premium A vs B)
 *  - Overdraft         (interest on a credit line, fixed period)
 *
 * Renders a 3-section UI styled like LiveInvestmentTracker so the
 * experience feels consistent across all 13 calculators:
 *  1. Headline       — primary outcome (e.g. "Gratuity ₹X")
 *  2. Key Metrics    — 3 colored cards
 *  3. Snapshot Date  — when this preview was computed
 *
 * Component is purely presentational. Parent owns the date state.
 */

import { useTranslation } from 'react-i18next';
import { CheckCircle2, Calendar } from 'lucide-react';
import { useAppColors } from '../theme/useAppColors';
import { formatDateUI } from '../utils/uiLocale';

function fmtDate(dateStr: string): string {
    if (!dateStr) return '—';
    return formatDateUI(new Date(dateStr), { day: 'numeric', month: 'short', year: 'numeric' });
}

export interface SnapshotMetric {
    label: string;
    value: string;
    /** One of: 'income' | 'expense' | 'investment' | 'neutral' */
    tone?: 'income' | 'expense' | 'investment' | 'neutral';
}

interface Props {
    /** YYYY-MM-DD anchor date. Empty string = show "pick a date" placeholder. */
    anchorDate: string;
    /** Headline value (e.g. "₹15,00,000"). */
    headline: string;
    /** Headline label (e.g. "Estimated Gratuity"). */
    headlineLabel: string;
    /** Up to 3 colored metric cards. */
    metrics: SnapshotMetric[];
    /** Optional subtitle below the headline. */
    subtitle?: string;
    /** Title shown in the empty-state placeholder. */
    label?: string;
    /** Note rows shown below the metrics (key/value rows). */
    notes?: { label: string; value: string }[];
}

// A tint of the colour as the tile, the colour itself as the text. Palette classes: the theme sheet
// gives each a shade that passes 4.5:1 on that theme, on the tint as well.
const TONE_COLORS = {
    income: { tile: 'bg-emerald-500/10 border-emerald-500/20', text: 'text-emerald-500' },
    expense: { tile: 'bg-red-500/10 border-red-500/20', text: 'text-red-500' },
    investment: { tile: 'bg-blue-500/10 border-blue-500/20', text: 'text-blue-500' },
    neutral: { tile: 'bg-amber-500/10 border-amber-500/20', text: 'text-amber-500' },
};

export default function SnapshotPreviewCard(props: Props) {
    const { t } = useTranslation();
    const c = useAppColors();
    const { anchorDate, headline, headlineLabel, metrics, subtitle, label, notes } = props;

    // Empty state
    if (!anchorDate) {
        return (
            <div className="p-5 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                <div className="flex items-center gap-2 mb-2">
                    <Calendar className="w-5 h-5 text-violet-500" />
                    <h3 className="font-bold text-sm" style={{ color: c.text }}>
                        {label || t('snapshot.title', 'Saved Preview')}
                    </h3>
                </div>
                <p className="text-sm" style={{ color: c.textSecondary }}>
                    {t('snapshot.pickDateHint', 'Pick a date above to lock this calculation as a snapshot.')}
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* HEADER — snapshot badge */}
            <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-violet-500" />
                    <p className="text-xs font-bold uppercase tracking-wider" style={{ color: c.textSecondary }}>
                        {t('snapshot.snapshotAsOf', 'Snapshot as of {{date}}', { date: fmtDate(anchorDate) })}
                    </p>
                </div>
            </div>

            {/* 1. HEADLINE CARD */}
            <div className="p-5 rounded-2xl border-2 border-violet-500 shadow-sm" style={{ backgroundColor: c.card }}>
                <p className="text-[10px] uppercase font-bold tracking-wider mb-1" style={{ color: c.textSecondary }}>
                    {headlineLabel}
                </p>
                <p className="text-3xl font-black text-violet-500 mb-1 break-words">{headline}</p>
                {subtitle && (
                    <p className="text-[10px]" style={{ color: c.textSecondary }}>{subtitle}</p>
                )}
            </div>

            {/* 2. METRIC CARDS (up to 3) */}
            {metrics.length > 0 && (
                <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                    {/* Side by side when the figures fit, wrapping to another row when they do not (large text, long amounts). */}
                    <div className="flex flex-wrap gap-2">
                        {metrics.map((m, i) => {
                            const tone = TONE_COLORS[m.tone || 'investment'];
                            return (
                                <div
                                    key={i}
                                    className={`grow ${metrics.length === 3 ? 'basis-[30%]' : metrics.length === 2 ? 'basis-[45%]' : 'basis-full'} px-2 py-3 rounded-xl text-center border ${tone.tile}`}
                                >
                                    <p className={`text-[9px] uppercase font-bold mb-1 ${tone.text}`}>
                                        {m.label}
                                    </p>
                                    <p className={`text-sm font-black ${tone.text}`}>{m.value}</p>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* 3. NOTES — additional key/value rows */}
            {notes && notes.length > 0 && (
                <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                    <div className="space-y-2">
                        {notes.map((n, i) => (
                            <div key={i} className="flex justify-between items-center gap-3 py-1">
                                <span className="text-sm" style={{ color: c.textSecondary }}>{n.label}</span>
                                <span className="text-sm font-bold text-right" style={{ color: c.text }}>{n.value}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
