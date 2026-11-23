/**
 * Market rate context for calculators and the website.
 *
 * The values live in public/config.json → "rates" (see src/data/liveRates.ts), so they can change without
 * a new app build: app screens read the live copy through src/hooks/useLiveRates.ts (remote when online,
 * these built-in values offline). The constants below are the built-in values, for the website pages and
 * audits, which are rebuilt on every deploy.
 *
 * To update rates: edit public/config.json → rates (and its "ratesUpdated" date), run
 * `node scripts/qa-remote-rates.mjs`, push to main. Installed apps pick it up within minutes.
 */
import { BUILT_IN_RATES, type NoteKey } from './liveRates';

export const RATE_ENVIRONMENT = {
    repoRate: BUILT_IN_RATES.repo.rate,
    lastActionDate: BUILT_IN_RATES.repo.date,
    nextMeeting: BUILT_IN_RATES.repo.nextMeeting,
    ratesUpdated: BUILT_IN_RATES.ratesUpdated,
};

export type RateDirection = 'cut' | 'hike' | 'hold';

/** Government small-savings (Post Office) rates for the current quarter, as built in. */
export const SMALL_SAVINGS = BUILT_IN_RATES.smallSavings;

/** Which notes (public/config.json → rates.notes) each loan or deposit card shows. */
export const RATE_CONTEXT = {
    homeLoan: { title: 'homeLoanTitle', body: 'homeLoanBody' },
    personalLoan: { title: 'personalLoanTitle', body: 'personalLoanBody' },
    fd: { title: 'fdTitle', body: 'fdBody' },
    carLoan: { title: 'carLoanTitle', body: 'carLoanBody' },
    twoWheeler: { title: 'twoWheelerTitle', body: 'twoWheelerBody' },
    goldLoan: { title: 'goldLoanTitle', body: 'goldLoanBody' },
} as const satisfies Record<string, { title: NoteKey; body: NoteKey }>;

/** Which note the loan tracker shows for a floating-rate loan (text: rates.notes, {{rate}} = the loan's rate). */
export function getLoanRateInsight(rate: number, loanType: string): { key: NoteKey; tone: 'warning' | 'info' } {
    const type = loanType.toLowerCase();
    if (type.includes('home') || type.includes('mortgage')) {
        return { key: rate > 9.5 ? 'mclrWarning' : 'repoStable', tone: 'warning' };
    }
    return { key: 'rateHoldGeneral', tone: 'info' };
}
