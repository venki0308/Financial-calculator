/**
 * Rates that change often (gold price, repo rate, small-savings rates, bank-rate notes) live in
 * public/config.json → "rates", so they can be updated without a new app build.
 *
 *  - Built-in values: the same file as it was at build time (imported below), so the app, the website
 *    and the audits always start from one source.
 *  - Remote values: config.json fetched from fincalix.com at start-up (RemoteConfigService, 5 s timeout,
 *    the host's existing CORS header and 5-minute cache). Used when the fetch succeeds.
 *  - Offline, or a fetch that fails or times out: the built-in values.
 *
 * parseRates() never throws and never lets a bad value through: each group (gold, repo, small savings)
 * is taken from the remote file only when every field in it is valid, otherwise from the built-in copy;
 * each note is taken per language and key the same way. A remote file older than the build is ignored.
 * `node scripts/qa-remote-rates.mjs` checks these rules.
 */
import config from '../../public/config.json';

export const RATE_LANGS = ['en', 'hi', 'te', 'ta', 'kn', 'ml'] as const;
export type RateLang = typeof RATE_LANGS[number];

export const NOTE_KEYS = [
    'homeLoanTitle', 'homeLoanBody', 'personalLoanTitle', 'personalLoanBody', 'fdTitle', 'fdBody',
    'carLoanTitle', 'carLoanBody', 'twoWheelerTitle', 'twoWheelerBody', 'goldLoanTitle', 'goldLoanBody',
    'mclrWarning', 'repoStable', 'rateHoldGeneral',
] as const;
export type NoteKey = typeof NOTE_KEYS[number];

export const SMALL_SAVINGS_KEYS = ['ppf', 'nsc', 'ssy', 'scss', 'kvp', 'pomis', 'td1y', 'td2y', 'td3y', 'td5y', 'rd5y', 'savings'] as const;
export type SmallSavingsKey = typeof SMALL_SAVINGS_KEYS[number];

export interface GoldRate { rate24k: number; rate916?: number; date: string; source: string }
export interface RepoRate { rate: number; date: string; nextMeeting: string }
export interface SmallSavings {
    quarter: string;
    months: string;
    /** e.g. "Q3 2026-27 (Oct–Dec 2026)" */
    label: string;
    notifiedOn: string;
    validTill: string;
    rates: Record<SmallSavingsKey, number> & { kvpMaturityMonths: number };
}
/** Calculators that show a "Typical range" under their interest-rate input. */
export const RANGE_KEYS = ['homeLoan', 'carLoan', 'personalLoan', 'educationLoan', 'twoWheelerLoan', 'goldLoan', 'fd', 'rd'] as const;
export type RangeKey = typeof RANGE_KEYS[number];
/** e.g. "7.5–9.5%": the typical interest-rate range, shown with the ratesUpdated date. */
export type TypicalRanges = Record<RangeKey, string>;

export interface LiveRates {
    /** Date the values were last checked (YYYY-MM-DD); shown as "Rates as of …". */
    ratesUpdated: string;
    gold: GoldRate;
    repo: RepoRate;
    smallSavings: SmallSavings;
    ranges: TypicalRanges;
    /** Note text per language; a missing language or key falls back to the built-in text, then English. */
    notes: Partial<Record<RateLang, Partial<Record<NoteKey, string>>>>;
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
export function validRepo(r: unknown): r is RepoRate {
    return isObj(r) && num(r.rate, 1, 15) && isIsoDate(r.date) && isIsoDate(r.nextMeeting);
}
export function validSmallSavings(s: unknown): s is SmallSavings {
    if (!isObj(s) || !isObj(s.rates)) return false;
    const r = s.rates;
    return str(s.quarter, 30) && str(s.months, 40) && str(s.label, 60) && isIsoDate(s.notifiedOn) && isIsoDate(s.validTill)
        && SMALL_SAVINGS_KEYS.every((k) => num(r[k], 0.1, 15))
        && Number.isInteger(r.kvpMaturityMonths) && num(r.kvpMaturityMonths, 60, 240);
}
/** Every calculator's range present, each written like "7.5–9.5%" (low below high). */
export function validRanges(x: unknown): x is TypicalRanges {
    if (!isObj(x)) return false;
    return RANGE_KEYS.every((k) => {
        const m = typeof x[k] === 'string' ? /^(\d{1,2}(?:\.\d{1,2})?)[–-](\d{1,2}(?:\.\d{1,2})?)%$/.exec(x[k] as string) : null;
        return !!m && Number(m[1]) > 0 && Number(m[1]) < Number(m[2]) && Number(m[2]) <= 40;
    });
}
/** Plain text only: no markup, a sensible length; {{rate}} is the only placeholder (mclrWarning). */
export function validNote(x: unknown): x is string {
    return typeof x === 'string' && x.trim().length > 0 && x.length <= 1500 && !/[<>]/.test(x)
        && [...x.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].every((m) => m[1] === 'rate');
}

/** Merge a remote "rates" object over the built-in one, group by group (see the file comment). */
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
    const notes: LiveRates['notes'] = {};
    const remoteNotes = isObj(remote.notes) ? remote.notes : {};
    if (!isObj(remote.notes)) fallbacks.push('notes');
    for (const lang of RATE_LANGS) {
        const theirs = isObj(remoteNotes[lang]) ? (remoteNotes[lang] as Record<string, unknown>) : {};
        const ours = builtIn.notes[lang] ?? {};
        const merged: Partial<Record<NoteKey, string>> = {};
        for (const key of NOTE_KEYS) {
            const v = theirs[key];
            if (validNote(v)) merged[key] = v;
            else {
                if (v !== undefined || remoteNotes[lang] !== undefined) fallbacks.push(`notes.${lang}.${key}`);
                if (ours[key] !== undefined) merged[key] = ours[key];
            }
        }
        notes[lang] = merged;
    }
    return {
        rates: {
            ratesUpdated: remote.ratesUpdated,
            gold: pick('gold', remote.gold, validGold, builtIn.gold),
            repo: pick('repo', remote.repo, validRepo, builtIn.repo),
            smallSavings: pick('smallSavings', remote.smallSavings, validSmallSavings, builtIn.smallSavings),
            ranges: pick('ranges', remote.ranges, validRanges, builtIn.ranges),
            notes,
        },
        source: 'remote',
        fallbacks,
    };
}

/** A note in the user's language: that language, else English; `{{rate}}` filled in when given. */
export function noteText(rates: LiveRates, lang: string, key: NoteKey, vars?: { rate?: number | string }): string {
    const l = (RATE_LANGS as readonly string[]).includes(lang) ? (lang as RateLang) : 'en';
    const text = rates.notes[l]?.[key] ?? rates.notes.en?.[key] ?? BUILT_IN_RATES.notes.en?.[key] ?? '';
    return vars?.rate !== undefined ? text.replace(/\{\{\s*rate\s*\}\}/g, String(vars.rate)) : text;
}
