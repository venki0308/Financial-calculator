/**
 * Today's position for a retirement account (EPF, NPS) in the shared "Already investing?" card.
 *
 * Only what the inputs really tell: how long the person has been saving (from the start date they
 * entered) and when they retire (today + the years between their age and the retirement age). The
 * balance today is not shown: it depends on every past salary and contribution, which the calculator
 * does not ask for (the EPF calculator takes the passbook balance as an input instead).
 */
import type { TFunction } from 'i18next';
import { parseLocalDate, todayStr } from './dateUtils';
import { formatDateUI } from './uiLocale';
import { yearsMonthsShort } from './saveUiLabels';
import type { TrackerFigure } from '../components/TrackerStartCard';

/** Whole months from `start` (YYYY-MM-DD) to today, counting a month once its day has come. */
export function monthsSince(start: string, today: string = todayStr()): number {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start > today) return 0;
    const [sy, sm, sd] = start.split('-').map(Number);
    const [ty, tm, td] = today.split('-').map(Number);
    return Math.max(0, (ty - sy) * 12 + (tm - sm) - (td < sd ? 1 : 0));
}

/** The retirement month: today moved forward by the years left (retirement age minus age). */
export function retirementDate(yearsLeft: number, today: string = todayStr()): Date {
    const d = parseLocalDate(today);
    d.setFullYear(d.getFullYear() + Math.max(0, Math.round(yearsLeft)));
    return d;
}

export function retirementTrackerFigures(t: TFunction, startDate: string, yearsLeft: number): TrackerFigure[] {
    const m = monthsSince(startDate);
    return [
        { label: t('tracker.savingFor', 'Saving for'), value: yearsMonthsShort(Math.floor(m / 12), m % 12) },
        { label: t('tracker.yearsToRetire', 'Years to retirement'), value: t('tracker.yearsValue', '{{n}} years', { n: Math.max(0, Math.round(yearsLeft)) }) },
        { label: t('tracker.retirementAbout', 'Retirement, about'), value: formatDateUI(retirementDate(yearsLeft), { month: 'short', year: 'numeric' }) },
    ];
}
