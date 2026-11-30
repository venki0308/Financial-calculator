/**
 * Saving a loan tracker to My Loans, and finding the way back from a saved loan to its calculator.
 * One place for the tracker card (LoanTrackerCard), the full tracker (LiveLoanStatus) and My Loans.
 *
 * A saved loan lives in two stores, as before: useLiveStatusStore (the My Loans list) and loanStorage
 * (EMI reminders). `profileData.calcRoute` remembers which calculator saved it, so My Loans can open
 * the same calculator again with `?loan=<id>`.
 */
import { useLiveStatusStore, type SavedLiveProfile } from '../store/useLiveStatusStore';
import { saveLoan as saveLoanToStorage, getAllLoans, generateLoanId, type SavedLoan, type LoanType } from './loanStorage';
import type { LoanProfile } from './loanStatusEngine';

export const LOAN_CATEGORY_TO_TRACKER_LABEL: Record<LoanType, string> = {
    home_loan: 'Home Loan',
    car_loan: 'Car Loan',
    personal_loan: 'Personal Loan',
    education_loan: 'Education Loan',
    gold_loan: 'Gold Loan',
    business_loan: 'Business Loan',
    two_wheeler_loan: 'Two Wheeler Loan',
    other: 'Loan EMI',
};

const LOAN_CALC_TYPES = new Set([
    'loan emi', 'mortgage', 'home loan', 'car loan', 'personal loan',
    'education loan', 'gold loan', 'business loan', 'two wheeler loan',
]);
/** True for the calculatorType strings that are loans (as opposed to investment trackers). */
export function isLoanCalcType(type: string): boolean {
    return LOAN_CALC_TYPES.has(String(type || '').toLowerCase().replace(/\s+calculator$/i, '').trim());
}

/** The calculator a loan type opens in when the saved record does not say (older saves). */
const DEFAULT_ROUTE: Record<string, string> = {
    'Home Loan': '/calculator/home-loan',
    'Loan EMI': '/calculator/loan-emi',
    'Business Loan': '/calculator/loan-emi',
    'Mortgage': '/calculator/mortgage-calculator',
    'Car Loan': '/calculator/car-loan',
    'Personal Loan': '/calculator/personal-loan',
    'Education Loan': '/calculator/education-loan',
    'Two Wheeler Loan': '/two-wheeler-loan',
    'Gold Loan': '/gold-loan',
};
const KNOWN_ROUTES = new Set(Object.values(DEFAULT_ROUTE));

/**
 * Id of the saved loan with the same start date, amount, rate, tenure and EMI, or null. A loan whose rate
 * or tenure was changed on screen is a different loan: it is offered "Save to My Loans" again instead of
 * opening the old one with other figures.
 */
export function findSavedLoanId(profile: Pick<LoanProfile, 'disbursementDate' | 'loanAmount' | 'annualRate' | 'tenureMonths' | 'emiAmount'>, savedProfiles: SavedLiveProfile[] = useLiveStatusStore.getState().savedProfiles): string | null {
    // The same EMI within ₹1: build 24 stored the EMI rounded up, this build rounds it to the nearest rupee, so a
    // loan saved by build 24 is still recognised (not offered "Save to My Loans" again, which made a duplicate).
    const sameEmi = (a: unknown) => typeof a === 'number' && Math.abs(a - profile.emiAmount) <= 1;
    const live = savedProfiles.find((p) =>
        p.profileData?.disbursementDate === profile.disbursementDate &&
        p.profileData?.loanAmount === profile.loanAmount &&
        p.profileData?.annualRate === profile.annualRate &&
        p.profileData?.tenureMonths === profile.tenureMonths &&
        sameEmi(p.profileData?.emiAmount) &&
        isLoanCalcType(p.calculatorType));
    if (live) return live.id;
    const stored = getAllLoans().find((l) => l.disbursementDate === profile.disbursementDate && l.loanAmount === profile.loanAmount
        && l.interestRate === profile.annualRate && l.tenureMonths === profile.tenureMonths && sameEmi(l.emiAmount) && l.isActive);
    return stored ? stored.id : null;
}

/**
 * The loan the tracker figures are worked out for: when these inputs are a loan already in My Loans, that
 * loan with ITS saved EMI (owner: "Loans saved earlier keep their saved EMI"; build 24 saved the EMI rounded
 * up, this build rounds to the nearest rupee), so the calculator's tracker card and full tracker show the
 * same outstanding balance as My Loans, Loan Detail and the reminders. Otherwise the profile as it is.
 */
export function savedLoanProfile(profile: LoanProfile, savedProfiles: SavedLiveProfile[] = useLiveStatusStore.getState().savedProfiles): { id: string | null; profile: LoanProfile } {
    const id = findSavedLoanId(profile, savedProfiles);
    if (!id) return { id: null, profile };
    const live = savedProfiles.find((p) => p.id === id)?.profileData?.emiAmount;
    const emi = typeof live === 'number' && live > 0 ? live : getAllLoans().find((l) => l.id === id)?.emiAmount;
    return { id, profile: typeof emi === 'number' && emi > 0 && emi !== profile.emiAmount ? { ...profile, emiAmount: emi } : profile };
}

export interface SaveLoanInput {
    profile: LoanProfile;
    loanCategory: LoanType;
    /** calculatorType in the My Loans list; default from the loan category. */
    trackerLabel?: string;
    name: string;
    lenderName?: string;
    /** Route of the calculator that is saving, e.g. '/gold-loan'. */
    calcRoute?: string;
    /** The calculator's own inputs when the loan amount is worked out from them (e.g. vehicle price and down payment). */
    calcInputs?: Record<string, unknown>;
}

/** Saves the loan to My Loans (both stores) and returns its id. */
export function saveLoanTracker({ profile, loanCategory, trackerLabel, name, lenderName = '', calcRoute, calcInputs }: SaveLoanInput): string {
    const id = generateLoanId();
    const now = Date.now();
    const route = calcRoute && KNOWN_ROUTES.has(calcRoute) ? calcRoute : undefined;
    useLiveStatusStore.getState().addProfile({
        id,
        name: name.trim(),
        calculatorType: trackerLabel || LOAN_CATEGORY_TO_TRACKER_LABEL[loanCategory] || 'Loan EMI',
        profileData: { ...profile, ...(route ? { calcRoute: route } : {}), ...(route && calcInputs ? { calcInputs } : {}) },
        createdAt: now,
        updatedAt: now,
    });
    const loan: SavedLoan = {
        id,
        nickName: name.trim(),
        loanType: loanCategory,
        lenderName: lenderName.trim(),
        loanAmount: profile.loanAmount,
        interestRate: profile.annualRate,
        tenureMonths: profile.tenureMonths,
        emiAmount: profile.emiAmount,
        rateType: profile.loanType === 'floating' ? 'floating' : 'fixed',
        disbursementDate: profile.disbursementDate,
        emiDueDay: profile.emiDueDay,
        createdAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(),
        isActive: true,
    };
    saveLoanToStorage(loan);
    return id;
}

/** What a loan calculator needs to show a saved loan again. */
export interface LoanPrefill {
    id: string;
    calculatorType: string;
    loanAmount: number;
    annualRate: number;
    tenureMonths: number;
    disbursementDate: string;
    emiDueDay: number;
    loanType: 'floating' | 'fixed';
    method: 'reducing' | 'flat';
    /** The saving calculator's own inputs, when it stored them. */
    inputs: Record<string, unknown> | null;
}

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : NaN);

/** The saved loan with this id, from either store; null if it is not a usable loan. */
export function getLoanPrefill(id: string | null | undefined): LoanPrefill | null {
    if (!id) return null;
    const live = useLiveStatusStore.getState().savedProfiles.find((p) => p.id === id);
    if (live && isLoanCalcType(live.calculatorType)) {
        const d = live.profileData || {};
        const out: LoanPrefill = {
            id, calculatorType: live.calculatorType,
            loanAmount: num(d.loanAmount), annualRate: num(d.annualRate), tenureMonths: num(d.tenureMonths),
            disbursementDate: typeof d.disbursementDate === 'string' ? d.disbursementDate : '',
            emiDueDay: Number.isFinite(num(d.emiDueDay)) ? d.emiDueDay : 5,
            loanType: d.loanType === 'fixed' ? 'fixed' : 'floating',
            method: d.method === 'flat' ? 'flat' : 'reducing',
            inputs: d.calcInputs && typeof d.calcInputs === 'object' && !Array.isArray(d.calcInputs) ? d.calcInputs : null,
        };
        return usable(out) ? out : null;
    }
    const stored = getAllLoans().find((l) => l.id === id);
    if (!stored) return null;
    const out: LoanPrefill = {
        id, calculatorType: LOAN_CATEGORY_TO_TRACKER_LABEL[stored.loanType] || 'Loan EMI',
        loanAmount: num(stored.loanAmount), annualRate: num(stored.interestRate), tenureMonths: num(stored.tenureMonths),
        disbursementDate: stored.disbursementDate || '', emiDueDay: stored.emiDueDay || 5,
        loanType: stored.rateType === 'fixed' ? 'fixed' : 'floating', method: 'reducing', inputs: null,
    };
    return usable(out) ? out : null;
}

function usable(p: LoanPrefill): boolean {
    return p.loanAmount > 0 && p.annualRate >= 0 && p.tenureMonths > 0 && /^\d{4}-\d{2}-\d{2}$/.test(p.disbursementDate);
}

/**
 * Where tapping a saved loan in My Loans goes: its calculator with `?loan=<id>` (values and start date
 * filled in, tracker card open). null for anything that is not a loan with a start date.
 */
export function calculatorRouteForSaved(p: SavedLiveProfile): string | null {
    if (!isLoanCalcType(p.calculatorType) || !getLoanPrefill(p.id)) return null;
    const saved = typeof p.profileData?.calcRoute === 'string' && KNOWN_ROUTES.has(p.profileData.calcRoute) ? p.profileData.calcRoute : null;
    const route = saved || DEFAULT_ROUTE[p.calculatorType] || '/calculator/loan-emi';
    return `${route}?loan=${encodeURIComponent(p.id)}`;
}

/** My Loans with one loan selected (scrolled to and highlighted). */
export const myLoansRoute = (id?: string | null) => (id ? `/my-loans?loan=${encodeURIComponent(id)}` : '/my-loans');
