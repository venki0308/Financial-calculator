/**
 * Government-notified rates and the gold reference price live in public/config.json → "rates", so they
 * can be updated without a new app build. Only these groups are kept there:
 *
 *  - gold: the IBJA reference price (with its date), the editable default of the gold loan calculator;
 *  - inflation: the all-India CPI inflation MoSPI publishes each month (with its month and release
 *    date), the editable default of the salary hike calculator's inflation field;
 *  - epf: the EPF interest rate EPFO sets for a financial year, the editable default of the EPF calculator;
 *  - smallSavings: the rates the Government notifies each quarter (PPF, SSY, SCSS, NSC, KVP, Post Office).
 *
 * Bank and lender rates, "typical" rate ranges and the repo rate are deliberately NOT here or anywhere
 * else in the app or the website (owner's decision, 27 Nov 2026: they go stale and damage trust).
 * Calculators ask the user for the rate in their own loan offer; an RBI rate change needs no edit.
 *
 *  - Built-in values: the same file as it was at build time (imported below), so the app, the website
 *    and the audits always start from one source.
 *  - Remote values: config.json fetched from fincalix.com at start-up (RemoteConfigService, 5 s timeout,
 *    the host's existing CORS header and 5-minute cache). Used when the fetch succeeds.
 *  - Offline, or a fetch that fails or times out: the built-in values.
 *
 * parseRates() never throws and never lets a bad value through: each group is taken from the remote file
 * only when every field in it is valid, otherwise from the built-in copy. A remote file older than the
 * build is ignored. `node scripts/qa-remote-rates.mjs` checks these rules.
 */
import config from '../../public/config.json';

export const SMALL_SAVINGS_KEYS = ['ppf', 'nsc', 'ssy', 'scss', 'kvp', 'pomis', 'td1y', 'td2y', 'td3y', 'td5y', 'rd5y', 'savings'] as const;
export type SmallSavingsKey = typeof SMALL_SAVINGS_KEYS[number];

export interface GoldRate { rate24k: number; rate916?: number; date: string; source: string }
export interface SmallSavings {
    quarter: string;
    months: string;
    /** e.g. "Q3 2026-27 (Oct–Dec 2026)" */
    label: string;
    notifiedOn: string;
    validTill: string;
    rates: Record<SmallSavingsKey, number> & { kvpMaturityMonths: number };
}

/**
 * All-India CPI (Combined) inflation, year on year, as published by MoSPI each month (base 2024=100
 * since 2026). The editable default of the salary hike calculator's "Real Hike vs Inflation" card,
 * shown as "Inflation (CPI), as of <month>".
 */
export interface Inflation {
    /** Year-on-year %, e.g. 6.09 for October 2026. */
    cpi: number;
    /** The month the figure is for, YYYY-MM. */
    month: string;
    /** The date MoSPI released it, YYYY-MM-DD. */
    releasedOn: string;
    /** The next scheduled release, YYYY-MM-DD (a reminder for whoever updates this file). */
    nextRelease?: string;
    source: string;
}

/**
 * The EPF interest rate EPFO sets for a financial year (credited on the monthly running balance), the
 * editable default of the EPF calculator's rate field and the figure in its "latest rate" note.
 */
export interface EpfRate {
    /** % a year, e.g. 8.25. */
    rate: number;
    /** The financial year it is for, e.g. "2025-26". */
    fy: string;
    source: string;
}

export interface LiveRates {
    /** Date the values were last checked (YYYY-MM-DD); shown as "Rates as of …". */
    ratesUpdated: string;
    gold: GoldRate;
    inflation: Inflation;
    epf: EpfRate;
    smallSavings: SmallSavings;
}
export interface RatesResult {
    rates: LiveRates;
    source: 'remote' | 'built-in';
    /** Parts of the remote file that were rejected and replaced by the built-in copy (empty when all good). */
    fallbacks: string[];
}

/** The values bundled with this build (public/config.json at build time). */
export const BUILT_IN_RATES = (config as unknown as { rates: LiveRates }).rates;

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown, min: number, max: number) => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
const str = (x: unknown, max = 80) => typeof x === 'string' && x.trim().length > 0 && x.length <= max;

/** A real calendar date written YYYY-MM-DD. */
export function isIsoDate(x: unknown): x is string {
    if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
    const [y, m, d] = x.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y >= 2024 && y <= 2100;
}

export function validGold(g: unknown): g is GoldRate {
    return isObj(g) && num(g.rate24k, 2000, 50000) && isIsoDate(g.date) && str(g.source, 40)
        && (g.rate916 === undefined || (num(g.rate916, 1000, 50000) && (g.rate916 as number) < (g.rate24k as number)));
}
export function validInflation(x: unknown): x is Inflation {
    if (!isObj(x) || typeof x.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(x.month)) return false;
    return num(x.cpi, -5, 30) && isIsoDate(x.releasedOn) && x.releasedOn >= `${x.month}-01` && str(x.source, 40)
        && (x.nextRelease === undefined || (isIsoDate(x.nextRelease) && x.nextRelease > (x.releasedOn as string)));
}
export function validEpf(x: unknown): x is EpfRate {
    if (!isObj(x) || typeof x.fy !== 'string' || !/^\d{4}-\d{2}$/.test(x.fy)) return false;
    // "2025-26": the second year is the next one.
    const [a, b] = x.fy.split('-').map(Number);
    return (a + 1) % 100 === b && a >= 2020 && num(x.rate, 1, 15) && str(x.source, 40);
}
export function validSmallSavings(s: unknown): s is SmallSavings {
    if (!isObj(s) || !isObj(s.rates)) return false;
    const r = s.rates;
    return str(s.quarter, 30) && str(s.months, 40) && str(s.label, 60) && isIsoDate(s.notifiedOn) && isIsoDate(s.validTill)
        && SMALL_SAVINGS_KEYS.every((k) => num(r[k], 0.1, 15))
        && Number.isInteger(r.kvpMaturityMonths) && num(r.kvpMaturityMonths, 60, 240);
}

/**
 * Merge a remote "rates" object over the built-in one, group by group (see the file comment). Anything
 * else in the remote object (for example the bank-rate notes an older file carried) is ignored.
 */
export function parseRates(remote: unknown, builtIn: LiveRates = BUILT_IN_RATES): RatesResult {
    if (!isObj(remote)) return { rates: builtIn, source: 'built-in', fallbacks: remote === undefined ? [] : ['rates'] };
    if (!isIsoDate(remote.ratesUpdated)) return { rates: builtIn, source: 'built-in', fallbacks: ['ratesUpdated'] };
    if (remote.ratesUpdated < builtIn.ratesUpdated) return { rates: builtIn, source: 'built-in', fallbacks: ['older than this build'] };
    const fallbacks: string[] = [];
    const pick = <T,>(name: string, value: unknown, ok: (v: unknown) => v is T, fallback: T): T => {
        if (ok(value)) return value;
        fallbacks.push(name);
        return fallback;
    };
    return {
        rates: {
            ratesUpdated: remote.ratesUpdated,
            gold: pick('gold', remote.gold, validGold, builtIn.gold),
            inflation: pick('inflation', remote.inflation, validInflation, builtIn.inflation),
            epf: pick('epf', remote.epf, validEpf, builtIn.epf),
            smallSavings: pick('smallSavings', remote.smallSavings, validSmallSavings, builtIn.smallSavings),
        },
        source: 'remote',
        fallbacks,
    };
}
