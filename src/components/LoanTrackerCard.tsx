/**
 * LoanTrackerCard — the tracker card for loan calculators (Home, Car, Personal, Education, Mortgage,
 * Two-wheeler, Gold). Sits right under the Loan Tenure field.
 *
 * With a start date it shows today's position from the live loan engine (the same figures as the
 * amortisation schedule): EMIs paid, principal paid, interest paid, outstanding balance, EMIs left
 * and the expected closing month, then "Save to My Loans" and "See full details".
 *
 *  - Save: saves the loan (or finds it if already saved), marks this screen's address with
 *    ?loan=<id> so Back returns here with the same loan filled in, and opens My Loans with the loan
 *    selected.
 *  - A future start date, or one so old that the loan would already be closed, shows a message
 *    instead of figures.
 */
import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import TrackerStartCard, { type TrackerFigure } from './TrackerStartCard';
import { calculateLiveLoanStatus, type LoanProfile } from '../utils/loanStatusEngine';
import { formatINR } from '../utils/calculations';
import { parseLocalDate } from '../utils/dateUtils';
import { formatDateUI } from '../utils/uiLocale';
import { loanTypeLabel } from '../utils/loanUi';
import { useLiveStatusStore } from '../store/useLiveStatusStore';
import { savedLoanProfile, saveLoanTracker, myLoansRoute, LOAN_CATEGORY_TO_TRACKER_LABEL } from '../utils/trackerSave';
import type { LoanType } from '../utils/loanStorage';

interface Props {
    /** Analytics id, e.g. 'home-loan'. */
    calculatorId: string;
    loanCategory: LoanType;
    /** calculatorType in My Loans; default from the loan category. */
    trackerLabel?: string;
    date: string;
    onDateChange: (v: string) => void;
    emiDueDay: number;
    /** Omit to hide the EMI date choice (repayment modes without a monthly EMI). */
    onEmiDueDayChange?: (d: number) => void;
    /** null until the calculator has a valid EMI and a start date. */
    profile: LoanProfile | null;
    /** Shown when a date is entered but this repayment mode has no monthly position to show. */
    unavailableNote?: string;
    detailsId?: string;
    /** The calculator's own inputs, saved with the loan so My Loans can reopen it exactly. */
    calcInputs?: Record<string, unknown>;
    /** Runs before "See full details" scrolls (e.g. to show the results section first). */
    onDetails?: () => void;
    /** Floating or fixed rate, asked with the start date when the calculator has no rate-type field of its own
     *  (closing a floating-rate loan early has no charge; a fixed-rate one may). Omit both to hide the choice. */
    rateType?: 'floating' | 'fixed';
    onRateTypeChange?: (v: 'floating' | 'fixed') => void;
}

const DUE_DAYS = [1, 5, 7, 10, 15];

export default function LoanTrackerCard({ calculatorId, loanCategory, trackerLabel, date, onDateChange, emiDueDay, onEmiDueDayChange, profile, unavailableNote, detailsId = 'tracker-full', calcInputs, onDetails, rateType, onRateTypeChange }: Props) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const savedProfiles = useLiveStatusStore((s) => s.savedProfiles);

    // A loan already in My Loans keeps its saved EMI (owner): the figures here are worked out with it, so they
    // equal My Loans'. Only a new loan uses the EMI of the typed inputs.
    const saved = useMemo(() => (profile ? savedLoanProfile(profile, savedProfiles) : null), [profile, savedProfiles]);
    const savedId = saved?.id ?? null;
    const status = useMemo(() => (saved ? calculateLiveLoanStatus(saved.profile) : null), [saved]);
    const monthYear = (iso: string) => (iso ? formatDateUI(parseLocalDate(iso), { month: 'short', year: 'numeric' }) : '');

    let message: string | null = null;
    let figures: TrackerFigure[] | undefined;
    if (date && !profile) {
        message = unavailableNote || null;
    } else if (status && profile) {
        if (status.loanFullyPaid) {
            message = t('tracker.loanEnded', 'With this start date and tenure, the last EMI was in {{month}}, so this loan would already be closed. Check the date or the tenure.', { month: monthYear(status.closingDate) });
        } else if (!status.loanNotStarted) {
            figures = [
                { label: t('tracker.emisPaid', 'EMIs paid'), value: t('tracker.emisPaidValue', '{{paid}} of {{total}}', { paid: status.emisPaid, total: profile.tenureMonths }) },
                { label: t('tracker.outstanding', 'Outstanding balance'), value: formatINR(status.principalOutstanding) },
                { label: t('tracker.principalPaid', 'Principal paid'), value: formatINR(status.principalPaidSoFar), tone: 'good' },
                { label: t('tracker.interestPaid', 'Interest paid'), value: formatINR(status.interestPaidSoFar), tone: 'warn' },
                { label: t('tracker.emisLeft', 'EMIs left'), value: String(status.emisRemaining) },
                { label: t('tracker.closingMonth', 'Expected closing month'), value: monthYear(status.closingDate) },
            ];
        }
    }

    const save = () => {
        if (!profile) return;
        const typeName = loanTypeLabel(trackerLabel || LOAN_CATEGORY_TO_TRACKER_LABEL[loanCategory]);
        const id = savedId || saveLoanTracker({
            profile, loanCategory, trackerLabel,
            name: `${typeName} ${formatINR(profile.loanAmount)}`,
            calcRoute: location.pathname,
            calcInputs,
        });
        // Mark this screen with the loan, so Back from My Loans reopens it with the same values.
        navigate(`${location.pathname}?loan=${encodeURIComponent(id)}`, { replace: true });
        navigate(myLoansRoute(id));
    };

    return (
        <TrackerStartCard
            kind="loan"
            calculatorId={calculatorId}
            date={date}
            onDateChange={onDateChange}
            figures={figures}
            message={message}
            detailsId={figures ? detailsId : undefined}
            onDetails={onDetails}
            onSave={figures ? save : undefined}
            saveLabel={savedId ? t('tracker.openSaved', 'Open in My Loans') : t('tracker.save', 'Save to My Loans')}
            extra={figures && (onEmiDueDayChange || (rateType && onRateTypeChange)) ? (
                <div className="space-y-3">
                    {onEmiDueDayChange && (
                        <div data-tracker-due-day>
                            <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-muted-foreground mb-1.5">{t('tracker.emiDay', 'EMI date every month')}</p>
                            <div className="flex gap-2 flex-wrap">
                                {DUE_DAYS.map((d) => (
                                    <button key={d} type="button" onClick={() => onEmiDueDayChange(d)} aria-pressed={emiDueDay === d}
                                        className={`min-w-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold border ${emiDueDay === d
                                            ? 'bg-indigo-600 border-indigo-600 text-white'
                                            : 'bg-white dark:bg-card border-slate-200 dark:border-border text-slate-600 dark:text-muted-foreground'}`}>
                                        {d}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                    {rateType && onRateTypeChange && (
                        <div data-tracker-rate-type>
                            <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-muted-foreground mb-1.5">{t('tracker.rateType')}</p>
                            <div className="flex gap-2 flex-wrap">
                                {(['floating', 'fixed'] as const).map((rt) => (
                                    <button key={rt} type="button" onClick={() => onRateTypeChange(rt)} aria-pressed={rateType === rt}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${rateType === rt
                                            ? 'bg-indigo-600 border-indigo-600 text-white'
                                            : 'bg-white dark:bg-card border-slate-200 dark:border-border text-slate-600 dark:text-muted-foreground'}`}>
                                        {rt === 'floating' ? t('tracker.rateFloating') : t('tracker.rateFixed')}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            ) : undefined}
        />
    );
}
