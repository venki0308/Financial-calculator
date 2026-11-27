/**
 * TrackerStartCard — "Already paying this loan?" / "Already investing?"
 *
 * The one entry point to the live tracker, placed directly under the tenure / duration input of a
 * calculator. Small until a start date is entered (title, one line, date field); with a date it shows
 * today's position right there, plus the calculator's own actions.
 *
 * Loans use it through LoanTrackerCard; investment calculators pass their own figures.
 * A start date in the future shows a message and no figures. Using the card sends one analytics event
 * with the calculator's id only (never the date or an amount).
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, AlertCircle } from 'lucide-react';
import DateInput from './DateInput';
import { trackTrackerCardUsed } from '../lib/analytics';
import { todayStr, parseLocalDate } from '../utils/dateUtils';
import { formatDateUI } from '../utils/uiLocale';

export interface TrackerFigure {
    label: string;
    value: string;
    /** 'good' = green (paid / gained), 'warn' = amber (interest), default = text colour. */
    tone?: 'default' | 'good' | 'warn';
}

interface Props {
    kind: 'loan' | 'investment';
    /** Short id for analytics, e.g. 'home-loan', 'sip'. */
    calculatorId: string;
    date: string;
    onDateChange: (v: string) => void;
    /** Today's position; shown once the date is valid. */
    figures?: TrackerFigure[];
    /** Shown instead of the figures (e.g. the loan would already be closed). */
    message?: string | null;
    /** Extra controls under the figures (e.g. the EMI date). */
    extra?: ReactNode;
    onSave?: () => void;
    saveLabel?: string;
    /** Id of the full tracker section further down; shows the "See full details" button. */
    detailsId?: string;
    /** Runs before "See full details" scrolls (e.g. to show the results section first). */
    onDetails?: () => void;
    title?: string;
    line?: string;
    dateLabel?: string;
    /** Latest date the calendar offers (YYYY-MM-DD), e.g. today for an investment that has started. */
    maxDate?: string;
    id?: string;
}

const TONE: Record<NonNullable<TrackerFigure['tone']>, string> = {
    default: 'text-slate-900 dark:text-foreground',
    good: 'text-emerald-600 dark:text-emerald-400',
    warn: 'text-amber-600 dark:text-amber-400',
};

/** Smooth scroll to an element, clear of the sticky header. */
export function scrollToId(id: string, block: ScrollLogicalPosition = 'start'): void {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block });
}

export default function TrackerStartCard({
    kind, calculatorId, date, onDateChange, figures, message, extra, onSave, saveLabel, detailsId, onDetails, title, line, dateLabel, maxDate, id = 'tracker-card',
}: Props) {
    const { t } = useTranslation();
    const loan = kind === 'loan';
    const isFuture = !!date && date > todayStr();
    const text = isFuture
        ? (loan
            ? t('tracker.futureDateLoan', 'This date is in the future. Choose the date your loan actually started.')
            : t('tracker.futureDateInvest', 'This date is in the future. Choose the date you actually started.'))
        : message || null;
    const live = !!date && !text && !!figures && figures.length > 0;
    const state = !date ? 'empty' : isFuture ? 'future' : text ? 'message' : live ? 'live' : 'waiting';

    const details = () => {
        if (!detailsId) return;
        if (!onDetails) { scrollToId(detailsId); return; }
        onDetails();
        // Give the section a moment to appear before scrolling to it.
        window.setTimeout(() => scrollToId(detailsId), 250);
    };

    const change = (v: string) => {
        if (v) trackTrackerCardUsed(calculatorId);
        onDateChange(v);
    };

    return (
        <div id={id} data-tracker-card={kind} data-tracker-state={state}
            className="scroll-mt-28 p-4 rounded-2xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/60 dark:bg-indigo-500/5">
            <div className="flex items-start gap-2.5 mb-3">
                <div className="mt-0.5 p-1.5 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 shrink-0"><MapPin size={14} /></div>
                <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-foreground">
                        {title ?? (loan ? t('tracker.loanTitle', 'Already paying this loan?') : t('tracker.investTitle', 'Already investing?'))}
                    </h3>
                    <p className="text-[11px] leading-snug text-slate-600 dark:text-muted-foreground mt-0.5">
                        {line ?? (loan
                            ? t('tracker.loanLine', "Enter the date your loan started to see how much you've paid and how much is left today.")
                            : t('tracker.investLine', "Enter your start date to see today's value."))}
                    </p>
                </div>
            </div>

            <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-muted-foreground min-w-0">
                    {dateLabel ?? (loan ? t('tracker.loanDateLabel', 'Loan start date') : t('tracker.investDateLabel', 'Start date'))}
                </span>
                {date && (
                    <button type="button" onClick={() => onDateChange('')} data-tracker-clear
                        className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 underline underline-offset-2 shrink-0">
                        {t('tracker.clearDate', 'Clear date')}
                    </button>
                )}
            </div>
            <DateInput value={date} onChange={change} max={maxDate} />

            {text && (
                <div role="status" data-tracker-message className="mt-3 p-3 rounded-xl flex items-start gap-2 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
                    <AlertCircle size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <p className="text-[11px] leading-snug text-[color:var(--warning-text)]">{text}</p>
                </div>
            )}

            {live && (
                <div className="mt-3" data-tracker-live>
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-muted-foreground mb-2">
                        {t('tracker.asOfToday', 'As of today, {{date}}', { date: formatDateUI(parseLocalDate(todayStr()), { day: 'numeric', month: 'short', year: 'numeric' }) })}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        {figures!.map((f) => (
                            <div key={f.label} className="p-2.5 rounded-xl bg-white dark:bg-card border border-slate-200 dark:border-border min-w-0">
                                <p className="text-[10px] leading-tight font-semibold text-slate-500 dark:text-muted-foreground">{f.label}</p>
                                <p className={`text-sm font-bold mt-0.5 break-words ${TONE[f.tone || 'default']}`}>{f.value}</p>
                            </div>
                        ))}
                    </div>
                    {extra && <div className="mt-3">{extra}</div>}
                    {(onSave || detailsId) && (
                        <div className={`mt-3 grid gap-2 ${onSave && detailsId ? 'grid-cols-2' : 'grid-cols-1'}`}>
                            {onSave && (
                                <button type="button" onClick={onSave} data-tracker-save
                                    className="min-h-[48px] px-3 py-2 rounded-xl text-xs font-bold leading-tight text-white bg-gradient-to-r from-violet-600 to-indigo-600">
                                    {saveLabel ?? t('tracker.save', 'Save to My Loans')}
                                </button>
                            )}
                            {detailsId && (
                                <button type="button" onClick={details} data-tracker-details
                                    className="min-h-[48px] px-3 py-2 rounded-xl text-xs font-bold leading-tight border border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-200 bg-white dark:bg-card">
                                    {t('tracker.details', 'See full details')}
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

/**
 * The full tracker further down the screen. With a start date it shows the tracker (and is the target
 * of "See full details"); without one, a single line pointing back up to the card.
 */
export function TrackerFullSection({ active, kind, children, id = 'tracker-full', cardId = 'tracker-card' }: {
    active: boolean; kind: 'loan' | 'investment'; children: ReactNode; id?: string; cardId?: string;
}) {
    const { t } = useTranslation();
    if (active) return <div id={id} data-tracker-full className="scroll-mt-28">{children}</div>;
    return (
        <button type="button" id={id} data-tracker-pointer onClick={() => scrollToId(cardId, 'center')}
            className="w-full text-left p-3 rounded-2xl border border-dashed border-slate-300 dark:border-border text-[11px] leading-snug text-slate-600 dark:text-muted-foreground flex items-start gap-2">
            <MapPin size={14} className="shrink-0 mt-0.5 text-indigo-500" />
            <span>
                {kind === 'loan'
                    ? t('tracker.pointerLoan', 'Live loan tracker: enter your loan start date in the "Already paying this loan?" card above to see it here.')
                    : t('tracker.pointerInvest', 'Live tracker: enter your start date in the "Already investing?" card above to see it here.')}
            </span>
        </button>
    );
}
