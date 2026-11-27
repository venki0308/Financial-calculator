/**
 * DateInput — date picker with the app's own calendar.
 *
 * A themed field (calendar icon, placeholder until a date is chosen) that opens an in-app calendar
 * modal: theme-aware (light + dark), years from 1500 to the year of `max` (the current year + 2 when no `max` is given). The same on Android and
 * in the browser, so a date field never falls back to the browser's white native control.
 * Callers may pass `className` for the field; without it the default themed style is used.
 */

import { useState, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDateUI } from '../utils/uiLocale';
import { CalendarDays } from 'lucide-react';
import { useAppColors } from '../theme/useAppColors';
import { parseLocalDate } from '../utils/dateUtils';
import { useBackClose } from '../utils/backStack';

/* ────────────────────────── constants ────────────────────────── */

const START_YEAR = 1500;
/** With no `max`, the year list runs two years past today (a due date next year can be picked directly). */
const YEARS_AHEAD = 2;

/** Years offered by the year list, newest first: up to the year of `max`, or the current year + 2. */
function yearList(max?: string): number[] {
    const maxYear = max && /^\d{4}/.test(max) ? Number(max.slice(0, 4)) : NaN;
    const end = Number.isFinite(maxYear) && maxYear >= START_YEAR ? maxYear : new Date().getFullYear() + YEARS_AHEAD;
    return Array.from({ length: end - START_YEAR + 1 }, (_, i) => end - i);
}

const MONTH_KEYS = [
    'january','february','march','april','may','june',
    'july','august','september','october','november','december',
];
const DAY_HEADER_KEYS = ['sun','mon','tue','wed','thu','fri','sat'];

/* ────────────────────────── helpers ──────────────────────────── */

function pad(n: number) { return n < 10 ? `0${n}` : `${n}`; }

function formatDisplay(s: string, t: (key: string) => string): string {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return t('dateInput.selectDate');
    const [y, m, d] = s.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return formatDateUI(date, { day: 'numeric', month: 'short', year: 'numeric' });
}

function daysInMonth(year: number, month: number) {
    return new Date(year, month + 1, 0).getDate();
}

function firstDayOfMonth(year: number, month: number) {
    return new Date(year, month, 1).getDay(); // 0 = Sun
}

/* ────────────────────────── props ────────────────────────────── */

interface Props {
    label?: string;
    value: string;          // YYYY-MM-DD (empty = no selection)
    onChange: (v: string) => void;
    className?: string;
    max?: string;           // YYYY-MM-DD
    min?: string;           // YYYY-MM-DD
    placeholder?: string;
}

/* ────────────────────────── component ────────────────────────── */

/** Field style from theme tokens (light and dark), used when the caller passes no className. */
const DEFAULT_FIELD = 'w-full rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-background px-3.5 py-3 text-sm font-semibold text-slate-900 dark:text-foreground focus:outline-none focus:border-brand-blue';

export default function DateInput({ label, value, onChange, className = '', max, min, placeholder }: Props) {
    // The app's own calendar on Android and in the browser alike (no white native date control).
    return (
        <NativeCalendarInput
            label={label}
            value={value}
            onChange={onChange}
            className={className || DEFAULT_FIELD}
            max={max}
            min={min}
            placeholder={placeholder}
        />
    );
}

/* ==================================================================
   NativeCalendarInput — renders the trigger button + the full-screen
   calendar modal.  Extracted as its own component so hooks are
   always called unconditionally.
   ================================================================== */

function NativeCalendarInput({ label, value, onChange, className, max, min, placeholder }: Props) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);

    // Determine initial month/year when modal opens
    const initial = useMemo(() => {
        if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
            const [y, m] = value.split('-').map(Number);
            return { year: y, month: m - 1 };
        }
        const now = new Date();
        return { year: now.getFullYear(), month: now.getMonth() };
    }, [value]);

    return (
        <div className="space-y-2">
            {label && <label className="block text-xs font-medium text-slate-500 dark:text-muted-foreground">{label}</label>}
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={className}
                data-date-input={value || 'empty'}
                style={{ textAlign: 'left', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
            >
                {value
                    ? <span className="truncate">{formatDisplay(value, t)}</span>
                    : <span className="truncate font-medium text-slate-400 dark:text-muted-foreground">{placeholder ?? t('dateInput.selectDate')}</span>}
                <CalendarDays size={16} className="shrink-0 text-slate-400 dark:text-muted-foreground" aria-hidden="true" />
            </button>

            {open && (
                <CalendarModal
                    selected={value}
                    initialYear={initial.year}
                    initialMonth={initial.month}
                    max={max}
                    min={min}
                    onSelect={(v) => { onChange(v); setOpen(false); }}
                    onClose={() => setOpen(false)}
                />
            )}
        </div>
    );
}

/* ==================================================================
   CalendarModal — the full-screen calendar picker
   ================================================================== */

interface ModalProps {
    selected: string;
    initialYear: number;
    initialMonth: number;
    max?: string;
    min?: string;
    onSelect: (v: string) => void;
    onClose: () => void;
}

function CalendarModal({ selected, initialYear, initialMonth, max, min, onSelect, onClose }: ModalProps) {
    const { t } = useTranslation();
    const [year, setYear]   = useState(initialYear);
    const [month, setMonth] = useState(initialMonth);
    const [showYearPicker, setShowYearPicker] = useState(false);
    const c = useAppColors();
    const years = useMemo(() => yearList(max), [max]);

    // Android Back: the year list goes back to the month, the calendar closes; the screen stays.
    useBackClose(true, onClose);
    useBackClose(showYearPicker, () => setShowYearPicker(false));

    /* ── theme colors ──────────────────────────────────────────── */
    const bg          = c.card;
    const surface     = c.bg;
    const textPrimary = c.text;
    const textMuted   = c.textMuted;
    const border      = c.border;
    // The accents are palette classes, which the theme sheet keeps readable in both themes:
    // the selected day and "Today" are a teal fill under white text, the year and today's date teal / indigo text.
    const SELECTED_FILL = 'bg-teal-600 text-white';
    const ACCENT_TEXT   = 'text-teal-600';
    const TODAY_RING    = 'border-2 border-indigo-500 text-indigo-500';

    /* ── derive max / min Date objects ──────────────────────────── */
    // YYYY-MM-DD must parse as LOCAL midnight — `new Date('YYYY-MM-DD')` is
    // UTC-midnight and disables the boundary day itself in UTC-negative zones.
    const toBoundary = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? parseLocalDate(s) : new Date(s));
    const maxDate = max ? toBoundary(max) : null;
    const minDate = min ? toBoundary(min) : null;

    const isDisabled = useCallback((d: number) => {
        const check = new Date(year, month, d);
        if (maxDate && check > maxDate) return true;
        if (minDate && check < minDate) return true;
        return false;
    }, [year, month, max, min]);

    /* ── grid data ─────────────────────────────────────────────── */
    const totalDays = daysInMonth(year, month);
    const startDay  = firstDayOfMonth(year, month);

    const cells: (number | null)[] = [];
    for (let i = 0; i < startDay; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) cells.push(d);

    const todayStr = (() => {
        const n = new Date();
        return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
    })();

    /* ── navigation ────────────────────────────────────────────── */
    const prevMonth = () => {
        if (month === 0) { setMonth(11); setYear(y => y - 1); }
        else setMonth(m => m - 1);
    };
    const nextMonth = () => {
        if (month === 11) { setMonth(0); setYear(y => y + 1); }
        else setMonth(m => m + 1);
    };

    /* ── year picker ──────────────────────────────────────────── */
    if (showYearPicker) {
        return (
            <div style={{
                position: 'fixed', inset: 0, zIndex: 10001,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: c.overlay,
            }} onClick={onClose}>
                <div onClick={e => e.stopPropagation()} className="shadow-2xl" style={{
                    width: '88%', maxWidth: 360, maxHeight: '70vh',
                    borderRadius: 20, background: bg, border: `1px solid ${border}`,
                    display: 'flex', flexDirection: 'column', overflow: 'hidden',
                }}>
                    {/* header */}
                    <div style={{
                        padding: '16px 20px', borderBottom: `1px solid ${border}`,
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    }}>
                        <span style={{ fontWeight: 700, fontSize: 16, color: textPrimary }}>{t('dateInput.selectYear')}</span>
                        <button onClick={() => setShowYearPicker(false)} aria-label={t('dateInput.cancel')}
                            style={{ color: textMuted, fontSize: 22, background: 'none', border: 'none', lineHeight: 1 }}>✕</button>
                    </div>
                    {/* scrollable list */}
                    <div style={{ overflowY: 'auto', flex: 1, padding: '8px 12px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                            {years.map(y => {
                                const isCurrent = y === year;
                                return (
                                    <button key={y} data-cal-year={y} onClick={() => { setYear(y); setShowYearPicker(false); }}
                                        className={isCurrent ? `border-2 border-teal-600 bg-teal-500/10 ${ACCENT_TEXT}` : ''}
                                        style={{
                                            padding: '10px 0', borderRadius: 12, fontSize: 14, fontWeight: isCurrent ? 700 : 500,
                                            cursor: 'pointer',
                                            ...(isCurrent ? {} : { border: `1px solid ${border}`, background: 'transparent', color: textPrimary }),
                                        }}>
                                        {y}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    /* ── main calendar ────────────────────────────────────────── */
    return (
        <div style={{
            position: 'fixed', inset: 0, zIndex: 10001,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: c.overlay,
        }} onClick={onClose}>
            <div onClick={e => e.stopPropagation()} className="shadow-2xl" style={{
                width: '90%', maxWidth: 370, borderRadius: 20,
                background: bg, border: `1px solid ${border}`,
                overflow: 'hidden',
            }}>
                {/* ── header: month / year + nav ───────────────── */}
                <div style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '16px 16px 10px',
                }}>
                    <button onClick={prevMonth} data-cal-prev aria-label={t('dateInput.prevMonth', 'Previous month')} style={{
                        width: 36, height: 36, borderRadius: 10,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: surface, border: `1px solid ${border}`,
                        color: textPrimary, fontSize: 18, cursor: 'pointer',
                    }}>‹</button>

                    <button onClick={() => setShowYearPicker(true)} data-cal-year-open style={{
                        background: 'none', border: 'none', cursor: 'pointer',
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0,
                    }}>
                        <span style={{ fontWeight: 700, fontSize: 17, color: textPrimary }}>
                            {t(`dateInput.months.${MONTH_KEYS[month]}`)}
                        </span>
                        <span className={ACCENT_TEXT} style={{ fontSize: 13, fontWeight: 600 }}>
                            {year} ▾
                        </span>
                    </button>

                    <button onClick={nextMonth} data-cal-next aria-label={t('dateInput.nextMonth', 'Next month')} style={{
                        width: 36, height: 36, borderRadius: 10,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: surface, border: `1px solid ${border}`,
                        color: textPrimary, fontSize: 18, cursor: 'pointer',
                    }}>›</button>
                </div>

                {/* ── day headers ──────────────────────────────── */}
                <div style={{
                    display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)',
                    padding: '0 12px', marginBottom: 4,
                }}>
                    {DAY_HEADER_KEYS.map((key: string, i: number) => (
                        <div key={i} style={{
                            textAlign: 'center', fontSize: 12, fontWeight: 700,
                            color: textMuted, padding: '6px 0',
                            textTransform: 'uppercase', letterSpacing: 0.5,
                        }}>{t(`dateInput.days.${key}`)}</div>
                    ))}
                </div>

                {/* ── day grid ─────────────────────────────────── */}
                <div style={{
                    display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)',
                    padding: '0 12px 12px', gap: 2,
                }}>
                    {cells.map((day, idx) => {
                        if (day === null) return <div key={`e-${idx}`} />;

                        const dateStr  = `${year}-${pad(month + 1)}-${pad(day)}`;
                        const isSel    = dateStr === selected;
                        const isToday  = dateStr === todayStr;
                        const disabled = isDisabled(day);

                        // Selected: teal fill, white number. Today: indigo ring and number. A day outside
                        // min / max: the muted text colour at half strength (still visible, clearly off).
                        const accentClass = disabled ? '' : isSel ? SELECTED_FILL : isToday ? TODAY_RING : '';
                        const plain = !accentClass;

                        return (
                            <button key={dateStr} disabled={disabled} data-cal-day={dateStr}
                                aria-pressed={isSel}
                                onClick={() => onSelect(dateStr)}
                                className={accentClass}
                                style={{
                                    width: '100%', aspectRatio: '1', borderRadius: '50%',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    fontSize: 14, fontWeight: isSel || isToday ? 700 : 500,
                                    cursor: disabled ? 'default' : 'pointer',
                                    transition: 'background 0.15s, color 0.15s',
                                    ...(plain ? { background: 'transparent', border: 'none', color: disabled ? textMuted : textPrimary } : {}),
                                    ...(disabled ? { opacity: 0.5 } : {}),
                                }}>
                                {day}
                            </button>
                        );
                    })}
                </div>

                {/* ── footer actions ───────────────────────────── */}
                <div style={{
                    display: 'flex', justifyContent: 'flex-end', gap: 8,
                    padding: '8px 16px 16px', borderTop: `1px solid ${border}`,
                }}>
                    <button onClick={onClose} style={{
                        padding: '8px 20px', borderRadius: 10, fontSize: 14, fontWeight: 600,
                        background: surface, color: textPrimary, border: `1px solid ${border}`,
                        cursor: 'pointer',
                    }}>{t('dateInput.cancel')}</button>
                    <button onClick={() => {
                        const now = new Date();
                        onSelect(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
                    }} className={SELECTED_FILL} style={{
                        padding: '8px 20px', borderRadius: 10, fontSize: 14, fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                    }}>{t('dateInput.today')}</button>
                </div>
            </div>
        </div>
    );
}
