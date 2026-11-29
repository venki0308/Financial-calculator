/**
 * Usage analytics storage keys.
 *
 * Analytics (Google Analytics) run for every user. There is no popup and no
 * switch in the app. Test builds 22 before 18 Nov 2026 had a Settings switch;
 * a tester who turned it off has "denied" stored under ANALYTICS_CONSENT_KEY,
 * and that choice is still honoured silently (nothing is loaded or sent).
 * No public build ever wrote that value.
 */

export const ANALYTICS_CONSENT_KEY = 'fincalix_analytics_consent';
/** Events waiting to be sent while offline (see services/analyticsService). */
export const ANALYTICS_QUEUE_KEY = 'fincalix_analytics_queue';
/** Set to "1" by automated checks: their events are flagged as test traffic. */
export const ANALYTICS_TEST_TRAFFIC_KEY = 'fincalix_analytics_test_traffic';

/**
 * Current disclaimer acceptance key (see GlobalDisclaimerModal). v5 = 29 Nov 2026: the Hindi, Telugu and
 * Kannada consent texts gained the clauses they had left out (not liable for any loss), and every
 * language now says the English version applies. Shown once more to everyone: older acceptances did
 * not record the language they were given in, so "only hi, te and kn users" could not be told apart.
 */
export const DISCLAIMER_KEY = 'fincalix_disclaimer_accepted_v5';
/** The app language the current acceptance was given in (from v5 on), so a later text fix can be shown to just those users. */
export const DISCLAIMER_LANG_KEY = 'fincalix_disclaimer_accepted_lang';

/** False only for a test device that switched analytics off in an earlier test build. */
export function hasAnalyticsConsent(): boolean {
    try {
        return localStorage.getItem(ANALYTICS_CONSENT_KEY) !== 'denied';
    } catch {
        return true; // storage unavailable: nothing stored, so the default (on) applies
    }
}
