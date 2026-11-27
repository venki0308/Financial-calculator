/**
 * Government-notified rates for the website pages and the audits (the built-in copy of
 * public/config.json → "rates"; see src/data/liveRates.ts). App screens read the live copy through
 * src/hooks/useLiveRates.ts (remote when online, these built-in values offline).
 *
 * There are no bank, lender or RBI policy rates here or anywhere else in the app or the website
 * (owner's decision, 27 Nov 2026). Do not add any.
 *
 * To update the small-savings rates or the gold reference price: edit public/config.json → rates (and
 * its "ratesUpdated" date), run `node scripts/qa-remote-rates.mjs`, push to main. Installed apps pick it
 * up within minutes.
 */
import { BUILT_IN_RATES } from './liveRates';

export const RATE_ENVIRONMENT = {
    ratesUpdated: BUILT_IN_RATES.ratesUpdated,
};

/** Government small-savings (Post Office) rates for the current quarter, as built in. */
export const SMALL_SAVINGS = BUILT_IN_RATES.smallSavings;
