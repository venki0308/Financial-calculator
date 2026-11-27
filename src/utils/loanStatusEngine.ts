/**
 * loanStatusEngine.ts — Live Loan Status Engine
 * Calculates exact daily-level position of any loan.
 * Works for ALL loan types: Home Loan, Personal Loan, Car Loan,
 * Education Loan, Gold Loan, Two-Wheeler Loan, Business Loan,
 * and any custom loan type.
 *
 * The paid / outstanding figures follow the same month-by-month rule as the
 * amortisation schedule (calculations.ts → generateAmortization), so the
 * tracker and the schedule always agree for the same inputs
 * (scripts/qa-loan-engine.mjs checks this).
 */

import { toLocalDateStr, parseLocalDate } from './dateUtils';

export interface LoanProfile {
    loanAmount: number;
    annualRate: number;
    tenureMonths: number;
    emiAmount: number;
    disbursementDate: string;       // YYYY-MM-DD
    emiDueDay: number;              // 1–31
    loanType: 'floating' | 'fixed';
    /** Optional foreclosure charge % for fixed-rate loans (defaults to 3%).
     *  Floating-rate loans always have 0% per RBI 2014 circular. */
    foreclosureChargePercent?: number;
    /** 'flat' = flat-rate loan: every EMI repays the same principal and the same
     *  interest. Default 'reducing' (interest on the outstanding balance). */
    method?: 'reducing' | 'flat';
}

export interface LiveLoanStatus {
    today: string;
    emisPaid: number;
    emisRemaining: number;
    nextEmiDate: string;
    daysToNextEmi: number;
    lastEmiDate: string;
    /** Date of the last EMI of the loan (YYYY-MM-DD); '' when the profile is unusable. */
    closingDate: string;
    principalOutstanding: number;
    daysSinceLastEmi: number;
    interestAccruedToday: number;
    exactPayoffToday: number;
    foreclosureCharge: number;
    totalSettlementToday: number;
    percentComplete: number;
    principalPaidSoFar: number;
    interestPaidSoFar: number;
    totalPaidSoFar: number;
    interestSavedIfCloseToday: number;
    nextEmiInterest: number;
    nextEmiPrincipal: number;
    dailyInterest: number;
    hourlyInterest: number;
    loanNotStarted: boolean;
    loanFullyPaid: boolean;
}

/** Position after `k` EMIs, by the amortisation schedule's own rule. */
export function positionAfterEmis(profile: LoanProfile, k: number): { principalPaid: number; interestPaid: number; totalPaid: number; outstanding: number } {
    const n = profile.tenureMonths;
    const paid = Math.max(0, Math.min(k, n));
    if (profile.method === 'flat') {
        const totalInterest = Math.max(0, profile.emiAmount * n - profile.loanAmount);
        const principalPaid = profile.loanAmount * paid / n;
        const interestPaid = totalInterest * paid / n;
        return { principalPaid, interestPaid, totalPaid: principalPaid + interestPaid, outstanding: Math.max(0, profile.loanAmount - principalPaid) };
    }
    const r = profile.annualRate / 12 / 100;
    let balance = profile.loanAmount, principalPaid = 0, interestPaid = 0, totalPaid = 0;
    for (let m = 1; m <= paid; m++) {
        if (balance <= 0) break;
        const interestPart = balance * r;
        // The month that clears the balance pays only what is left (the last month, or earlier
        // when the rounded-up EMI has paid the loan off ahead of time).
        const clears = m === n || profile.emiAmount - interestPart >= balance;
        const principalPart = clears ? balance : profile.emiAmount - interestPart;
        totalPaid += clears ? principalPart + interestPart : profile.emiAmount;
        principalPaid += principalPart;
        interestPaid += interestPart;
        balance = clears ? 0 : balance - principalPart;
    }
    return { principalPaid, interestPaid, totalPaid, outstanding: Math.max(0, balance) };
}

/**
 * @param now  the date to report for (default: today). Tests pass a fixed date.
 */
export function calculateLiveLoanStatus(profile: LoanProfile, now: Date = new Date()): LiveLoanStatus {
    const today = new Date(now.getTime());
    today.setHours(0, 0, 0, 0);

    // Parse as LOCAL midnight. `new Date('YYYY-MM-DD')` is UTC-midnight,
    // which for users in UTC-negative timezones lands on the previous
    // local date and shifts every generated EMI by a day.
    const disbDate = parseLocalDate(profile.disbursementDate);
    disbDate.setHours(0, 0, 0, 0);

    // Corrupt/zero profiles (tampered import, legacy bug): no EMI dates can
    // exist, and the fully-paid branch below would crash on emiDates[-1].
    // Return the safe "not started" shape instead.
    if (profile.tenureMonths <= 0 || profile.loanAmount <= 0 || isNaN(disbDate.getTime())) {
        return {
            today: fmtISO(today), emisPaid: 0, emisRemaining: 0,
            nextEmiDate: '', daysToNextEmi: 0, lastEmiDate: '', closingDate: '',
            principalOutstanding: Math.max(0, profile.loanAmount), daysSinceLastEmi: 0,
            interestAccruedToday: 0, exactPayoffToday: Math.max(0, profile.loanAmount),
            foreclosureCharge: 0, totalSettlementToday: Math.max(0, profile.loanAmount),
            percentComplete: 0, principalPaidSoFar: 0, interestPaidSoFar: 0,
            totalPaidSoFar: 0, interestSavedIfCloseToday: 0,
            nextEmiInterest: 0, nextEmiPrincipal: 0,
            dailyInterest: 0, hourlyInterest: 0,
            loanNotStarted: true, loanFullyPaid: false,
        };
    }

    const dailyRate = profile.annualRate / 365 / 100;

    // Generate EMI due dates
    const emiDates: Date[] = [];
    for (let i = 0; i < profile.tenureMonths; i++) {
        const d = new Date(disbDate.getFullYear(), disbDate.getMonth() + 1 + i, 1);
        const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
        d.setDate(Math.min(profile.emiDueDay, maxDay));
        emiDates.push(d);
    }
    const closingDate = fmtISO(emiDates[emiDates.length - 1]);

    // Loan hasn't started yet
    if (today < disbDate) {
        return {
            today: fmtISO(today), emisPaid: 0, emisRemaining: profile.tenureMonths,
            nextEmiDate: '', daysToNextEmi: 0, lastEmiDate: '', closingDate,
            principalOutstanding: profile.loanAmount, daysSinceLastEmi: 0,
            interestAccruedToday: 0, exactPayoffToday: profile.loanAmount,
            foreclosureCharge: 0, totalSettlementToday: profile.loanAmount,
            percentComplete: 0, principalPaidSoFar: 0, interestPaidSoFar: 0,
            totalPaidSoFar: 0, interestSavedIfCloseToday: 0,
            nextEmiInterest: 0, nextEmiPrincipal: 0,
            dailyInterest: 0, hourlyInterest: 0,
            loanNotStarted: true, loanFullyPaid: false,
        };
    }

    // Find EMIs paid
    let emisPaid = 0;
    let lastEmiDate = disbDate;
    for (let i = 0; i < emiDates.length; i++) {
        if (emiDates[i] <= today) {
            emisPaid = i + 1;
            lastEmiDate = emiDates[i];
        }
    }

    const emisRemaining = profile.tenureMonths - emisPaid;
    const pos = positionAfterEmis(profile, emisPaid);

    // Loan fully paid
    if (emisPaid >= profile.tenureMonths) {
        return {
            today: fmtISO(today), emisPaid: profile.tenureMonths, emisRemaining: 0,
            nextEmiDate: '', daysToNextEmi: 0,
            lastEmiDate: closingDate, closingDate,
            principalOutstanding: 0, daysSinceLastEmi: 0,
            interestAccruedToday: 0, exactPayoffToday: 0,
            foreclosureCharge: 0, totalSettlementToday: 0,
            percentComplete: 100,
            principalPaidSoFar: profile.loanAmount,
            interestPaidSoFar: pos.interestPaid,
            totalPaidSoFar: pos.totalPaid,
            interestSavedIfCloseToday: 0,
            nextEmiInterest: 0, nextEmiPrincipal: 0,
            dailyInterest: 0, hourlyInterest: 0,
            loanNotStarted: false, loanFullyPaid: true,
        };
    }

    const nextEmiDate = emiDates[emisPaid];
    const principalOutstanding = pos.outstanding;

    // Days since last EMI
    const daysSinceLastEmi = Math.max(0, Math.floor(
        (today.getTime() - lastEmiDate.getTime()) / (1000 * 60 * 60 * 24)
    ));

    // Interest accrued since last EMI
    const interestAccruedToday = principalOutstanding * dailyRate * daysSinceLastEmi;

    // Exact payoff today
    const exactPayoffToday = principalOutstanding + interestAccruedToday;
    // Foreclosure charge: none on floating-rate loans (RBI rule). On a fixed-rate loan it is whatever the
    // loan agreement says: only a percentage the user has entered is applied, never an assumed one.
    const foreclosureRatePercent = profile.foreclosureChargePercent ?? 0;
    const foreclosureCharge = profile.loanType === 'fixed'
        ? principalOutstanding * (foreclosureRatePercent / 100)
        : 0;
    const totalSettlementToday = exactPayoffToday + foreclosureCharge;

    // Interest saved if close today: what the remaining EMIs would still charge
    const full = positionAfterEmis(profile, profile.tenureMonths);
    const remainingInterestIfFull = Math.max(0, full.interestPaid - pos.interestPaid);
    const interestSavedIfCloseToday = Math.max(0, remainingInterestIfFull - interestAccruedToday);

    // Next EMI breakdown
    const next = positionAfterEmis(profile, emisPaid + 1);
    const nextEmiInterest = next.interestPaid - pos.interestPaid;
    const nextEmiPrincipal = Math.max(0, next.principalPaid - pos.principalPaid);

    // Days to next EMI
    const daysToNextEmi = Math.max(0, Math.ceil(
        (nextEmiDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
    ));

    const dailyInterest = profile.method === 'flat' ? nextEmiInterest * 12 / 365 : principalOutstanding * dailyRate;

    return {
        today: fmtISO(today),
        emisPaid,
        emisRemaining,
        nextEmiDate: fmtISO(nextEmiDate),
        daysToNextEmi,
        lastEmiDate: fmtISO(lastEmiDate),
        closingDate,
        principalOutstanding,
        daysSinceLastEmi,
        interestAccruedToday,
        exactPayoffToday,
        foreclosureCharge,
        totalSettlementToday,
        percentComplete: (emisPaid / profile.tenureMonths) * 100,
        principalPaidSoFar: pos.principalPaid,
        interestPaidSoFar: pos.interestPaid,
        totalPaidSoFar: pos.totalPaid,
        interestSavedIfCloseToday,
        nextEmiInterest,
        nextEmiPrincipal,
        dailyInterest,
        hourlyInterest: dailyInterest / 24,
        loanNotStarted: false,
        loanFullyPaid: false,
    };
}

function fmtISO(d: Date): string {
    return toLocalDateStr(d);
}
