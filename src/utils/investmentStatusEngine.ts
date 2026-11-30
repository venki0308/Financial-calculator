/**
 * investmentStatusEngine.ts — Live status engines for SIP, FD, RD, PPF, SSY, NSC, KVP, POMIS, POTD, SCSS
 */

import { toLocalDateStr, parseLocalDate } from './dateUtils';

// ─── Helpers ───────────────────────────────────────────
function daysBetween(a: Date, b: Date): number {
    return Math.max(0, Math.floor((b.getTime() - a.getTime()) / (86400000)));
}
// YYYY-MM-DD must be parsed as LOCAL midnight — `new Date('YYYY-MM-DD')` is UTC-midnight,
// which lands on the previous local day for UTC-negative timezones (same fix as loanStatusEngine).
function parseDateInput(s: string): Date {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? parseLocalDate(s) : new Date(s);
    d.setHours(0, 0, 0, 0);
    return d;
}
function monthsBetween(a: Date, b: Date): number {
    return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
}
/** Whole months from a to b: a month counts only once its day (a's day, clamped to a short month) has
 *  come, so a payout due on the 20th is not counted on the 16th (start 20 Oct, today 16 Nov → 0). */
function fullMonthsBetween(a: Date, b: Date): number {
    const lastDay = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
    return monthsBetween(a, b) - (b.getDate() < Math.min(a.getDate(), lastDay) ? 1 : 0);
}
function addMonths(d: Date, n: number): Date {
    const r = new Date(d);
    r.setMonth(r.getMonth() + n);
    return r;
}
function fmtISO(d: Date): string { return toLocalDateStr(d); }
function today(): Date { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }

// ─── SIP STATUS ────────────────────────────────────────
export interface SipStatusInput {
    monthlySip: number;
    annualReturn: number;
    startDate: string;
    targetAmount?: number;
    /** Step-up SIP: the instalment rises by this % after every 12 instalments (as in the Step-Up projection). */
    stepUpPct?: number;
}

export interface SipStatus {
    monthsInvested: number;
    totalInvested: number;
    currentValue: number;
    wealthGained: number;
    returnPercent: number;
    progressToGoal: number;
    monthsToGoal: number;
    expectedGoalDate: string;
    sipRunningYears: number;
    sipRunningMonths: number;
    startDate: string;
    today: string;
}

export function calculateSipStatus(input: SipStatusInput): SipStatus {
    const t = today();
    const start = parseDateInput(input.startDate);
    // First SIP installment is in the starting month itself. The current
    // month's installment only counts once its debit day has actually
    // arrived (start Jul 25, today Jul 18 → 0 installments, not 1).
    // Debit day clamps to short months (start on the 31st debits Feb 28).
    const raw = monthsBetween(start, t);
    const lastDayThisMonth = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    const debitDay = Math.min(start.getDate(), lastDayThisMonth);
    const monthsInvested = Math.max(0, raw >= 0 ? raw + (t.getDate() >= debitDay ? 1 : 0) : 0);
    const r = input.annualReturn / 12 / 100;
    // Value today, on the day of the latest instalment: instalment k (0 = the first) has earned
    // (monthsInvested − 1 − k) months of return; the one paid today has earned nothing yet. Without a
    // step-up this is SIP × ((1+r)^n − 1) / r. With a step-up the instalment rises after every 12
    // instalments, the same rule as the Step-Up projection.
    const step = (input.stepUpPct || 0) / 100;
    let totalInvested = 0;
    let currentValue = 0;
    for (let k = 0; k < monthsInvested; k++) {
        const amt = input.monthlySip * Math.pow(1 + step, Math.floor(k / 12));
        totalInvested += amt;
        currentValue += amt * Math.pow(1 + r, monthsInvested - 1 - k);
    }
    const wealthGained = currentValue - totalInvested;
    const returnPercent = totalInvested > 0 ? (wealthGained / totalInvested) * 100 : 0;
    const target = input.targetAmount || 0;
    const progressToGoal = target > 0 ? Math.min(100, (currentValue / target) * 100) : 0;
    let monthsToGoal = 0;
    if (target > currentValue && r > 0 && input.monthlySip > 0) {
        // Solve currentValue·(1+r)^n + SIP·[((1+r)^n − 1)/r]·(1+r) = target for n,
        // so the already-invested corpus keeps compounding toward the goal too
        // (annuity-due: the value at the end of the n-th month from today).
        const p = input.monthlySip * (1 + r) / r;
        monthsToGoal = Math.ceil(Math.log((target + p) / (currentValue + p)) / Math.log(1 + r));
    }
    const expectedGoalDate = target > 0 ? fmtISO(addMonths(t, monthsToGoal)) : '';
    return {
        monthsInvested, totalInvested, currentValue, wealthGained, returnPercent,
        progressToGoal, monthsToGoal, expectedGoalDate,
        sipRunningYears: Math.floor(monthsInvested / 12),
        sipRunningMonths: monthsInvested % 12,
        startDate: input.startDate, today: fmtISO(t),
    };
}

// ─── FD STATUS ─────────────────────────────────────────
export interface FdStatusInput {
    principal: number;
    annualRate: number;
    tenureMonths: number;
    startDate: string;
    compoundingFreq: number; // 4=quarterly, 12=monthly, 1=yearly
    /** 'yearly': interest compounds within each year and is paid out at its end, with no interest
     *  on interest (Post Office Time Deposit). Default 'cumulative' (a bank FD that reinvests). */
    payout?: 'cumulative' | 'yearly';
}

export interface FdStatus {
    daysInvested: number;
    daysRemaining: number;
    maturityDate: string;
    interestEarnedToday: number;
    valueToday: number;
    maturityValue: number;
    stillToEarn: number;
    dailyEarning: number;
    percentComplete: number;
    today: string;
}

export function calculateFdStatus(input: FdStatusInput): FdStatus {
    const t = today();
    const start = parseDateInput(input.startDate);
    const matDate = addMonths(start, input.tenureMonths);
    const totalDays = daysBetween(start, matDate);
    // Cap at maturity: a matured FD stops compounding — without the cap a
    // 12-month FD viewed 2 years later showed valueToday > maturityValue
    // and percentComplete > 100%.
    const daysInvested = Math.min(Math.max(0, daysBetween(start, t)), totalDays);
    const daysRemaining = Math.max(0, daysBetween(t, matDate));
    const freq = input.compoundingFreq || 4;
    // Compounding periods are counted in months, as calculateFD does (years × freq): a 5-year quarterly
    // FD has exactly 20 quarters. Counting days / (365 / freq) gave 1,827 / 91.25 = 20.02 quarters, so a
    // matured FD showed ₹49 more than the Maturity Amount on the same screen. The month in progress
    // counts by its share of days.
    const fullM = Math.min(input.tenureMonths, Math.max(0, fullMonthsBetween(start, t)));
    let monthsElapsed = fullM;
    if (fullM < input.tenureMonths) {
        const from = addMonths(start, fullM);
        const span = daysBetween(from, addMonths(start, fullM + 1));
        monthsElapsed += span > 0 ? Math.min(1, daysBetween(from, t) / span) : 0;
    }
    const periodsElapsed = monthsElapsed * freq / 12;
    const totalPeriods = input.tenureMonths * freq / 12;
    const ratePerPeriod = input.annualRate / (100 * freq);
    // Value of the deposit plus interest earned (paid out or not) after `days`, at `annualRate`.
    const valueAfter = (days: number, annualRate: number, periods: number) => {
        const rpp = annualRate / (100 * freq);
        if (input.payout !== 'yearly') return input.principal * Math.pow(1 + rpp, periods);
        // Yearly payout: each full year pays the same interest; the current year accrues within itself.
        const years = input.tenureMonths / 12;
        const fullYears = Math.min(Math.floor(days / 365), years);
        const partialPeriods = Math.max(0, (days - fullYears * 365) / (365 / freq));
        const yearly = input.principal * (Math.pow(1 + rpp, freq) - 1);
        const v = input.principal + yearly * fullYears + input.principal * (Math.pow(1 + rpp, partialPeriods) - 1);
        return Math.min(v, input.principal + yearly * years);
    };
    const valueToday = valueAfter(daysInvested, input.annualRate, periodsElapsed);
    const maturityValue = input.payout === 'yearly'
        ? input.principal * (1 + (Math.pow(1 + ratePerPeriod, freq) - 1) * (input.tenureMonths / 12))
        : input.principal * Math.pow(1 + ratePerPeriod, totalPeriods);
    const interestEarnedToday = valueToday - input.principal;
    const stillToEarn = maturityValue - valueToday;
    const dailyEarning = daysInvested > 0 ? interestEarnedToday / daysInvested : 0;
    return {
        daysInvested, daysRemaining, maturityDate: fmtISO(matDate),
        interestEarnedToday, valueToday, maturityValue, stillToEarn, dailyEarning,
        percentComplete: totalDays > 0 ? (daysInvested / totalDays) * 100 : 0,
        today: fmtISO(t),
    };
}

// ─── RD STATUS ─────────────────────────────────────────
export interface RdStatusInput {
    monthlyDeposit: number;
    annualRate: number;
    tenureMonths: number;
    startDate: string;
}

export interface RdStatus {
    monthsInvested: number;
    monthsRemaining: number;
    totalDeposited: number;
    interestEarned: number;
    currentValue: number;
    maturityValue: number;
    maturityDate: string;
    percentComplete: number;
    today: string;
}

export function calculateRdStatus(input: RdStatusInput): RdStatus {
    const t = today();
    const start = parseDateInput(input.startDate);
    // monthsBetween gives the gap (Dec→Apr = 4); the first deposit happens
    // in the starting month itself, but the current month's deposit only
    // counts once its day has arrived (start on the 25th, today the 18th →
    // this month not yet deposited). Deposit day clamps to short months.
    const rawMonths = monthsBetween(start, t);
    const lastDayThisMonth = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    const depositDay = Math.min(start.getDate(), lastDayThisMonth);
    const monthsInvested = Math.min(input.tenureMonths, Math.max(0, rawMonths >= 0 ? rawMonths + (t.getDate() >= depositDay ? 1 : 0) : 0));
    const totalDeposited = monthsInvested * input.monthlyDeposit;
    const r = input.annualRate / 400; // quarterly rate
    // The calculator's own rule (RDCalculator.tsx): the deposit of month i grows by (1 + r)^(months it has
    // stayed / 3). Today the deposit of month i has stayed (whole months since the start − (i − 1)) months;
    // the one paid this month has earned nothing yet. At maturity every deposit has stayed n − i + 1
    // months, so a matured RD shows exactly the Maturity Amount. (The old whole-quarter method credited
    // the 2nd and 3rd month's deposits with a full quarter: ₹62,555 against ₹62,210 on a 1-year RD.)
    const fullM = Math.min(input.tenureMonths, Math.max(0, fullMonthsBetween(start, t)));
    let currentValue = 0;
    for (let i = 1; i <= monthsInvested; i++) {
        currentValue += input.monthlyDeposit * Math.pow(1 + r, Math.max(0, fullM - (i - 1)) / 3);
    }
    let maturityValue = 0;
    for (let i = 1; i <= input.tenureMonths; i++) {
        maturityValue += input.monthlyDeposit * Math.pow(1 + r, (input.tenureMonths - i + 1) / 3);
    }
    const interestEarned = currentValue - totalDeposited;
    const maturityDate = fmtISO(addMonths(start, input.tenureMonths));
    return {
        monthsInvested, monthsRemaining: input.tenureMonths - monthsInvested,
        totalDeposited, interestEarned, currentValue, maturityValue, maturityDate,
        percentComplete: (monthsInvested / input.tenureMonths) * 100, today: fmtISO(t),
    };
}

// ─── PPF STATUS ────────────────────────────────────────
export interface PpfStatusInput {
    yearlyDeposit: number;
    rate: number;
    openingDate: string;
    /** 1 (default), 2, 4 or 12 deposits a financial year, each yearlyDeposit / depositsPerYear. */
    depositsPerYear?: number;
}

export interface PpfStatus {
    yearsCompleted: number;
    currentYear: number;
    maturityDate: string;
    daysToMaturity: number;
    totalDeposited: number;
    interestEarned: number;
    balanceToday: number;
    maturityValue: number;
    loanEligible: boolean;
    loanAmount: number;
    /** The account year whose closing balance the loan limit is 25% of. */
    loanFromYear: number;
    withdrawalEligible: boolean;
    withdrawalAmount: number;
    /** The account year whose closing balance the withdrawal limit is 50% of. */
    withdrawalFromYear: number;
    today: string;
    /** On or after the maturity date (1 April, 15 full financial years after the year of opening). */
    matured: boolean;
    /** Financial years from the year of opening to maturity (16: the year of opening + 15). */
    totalYears: number;
}

/** The financial year a date falls in, by its starting calendar year (1 Jun 2024 → 2024 for FY 2024-25). */
export function ppfFyOf(d: Date): number {
    return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
}

export interface PpfFyRow { year: number; fy: number; contribution: number; opening: number; interest: number; closing: number; }

/**
 * A PPF account from its opening date, year by year in financial years (PPF Scheme 2019 para 3(1)(f)):
 * year 1 is the financial year of opening, deposits fall on the opening date and then every 12 /
 * depositsPerYear months of the financial year (April, …), each month earns rate/12 on the balance (the
 * month of opening only when opened by the 5th), and the year's interest is credited on 31 March. The
 * calculator (with an opening date) and the live tracker both use this, so they give the same figures.
 * `until`: also returns the balance and deposits on that day (interest of a month counts once it has ended).
 */
export function ppfFyProjection(p: { openingDate: string; perDeposit: number; depositsPerYear: number; rate: number; fyCount: number; until?: Date }) {
    const open = parseDateInput(p.openingDate);
    const fyOpen = ppfFyOf(open);
    const openM = (open.getMonth() + 9) % 12;           // month of the financial year, 0 = April
    const gap = 12 / Math.max(1, p.depositsPerYear);
    const r = p.rate / 1200;
    const rows: PpfFyRow[] = [];
    let bal = 0, deposited = 0;
    let balanceUntil: number | null = null, depositedUntil = 0;
    for (let y = 1; y <= p.fyCount; y++) {
        const opening = bal;
        let contribution = 0, interest = 0;
        for (let m = 0; m < 12; m++) {
            if (y === 1 && m < openM) continue;
            const monthStart = new Date(fyOpen + y - 1 + (m >= 9 ? 1 : 0), (m + 3) % 12, 1);
            const depositDay = y === 1 && m === openM ? open : monthStart;
            if (p.until && balanceUntil === null && depositDay > p.until) { balanceUntil = bal + interest; depositedUntil = deposited; }
            if ((y === 1 ? m - openM : m) % gap === 0) { bal += p.perDeposit; contribution += p.perDeposit; deposited += p.perDeposit; }
            const monthInterest = y === 1 && m === openM && open.getDate() > 5 ? 0 : bal * r;
            interest += monthInterest;
            if (p.until && balanceUntil === null && new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1) > p.until) {
                balanceUntil = bal + interest - monthInterest; depositedUntil = deposited;
            }
        }
        bal += interest;
        rows.push({ year: y, fy: fyOpen + y - 1, contribution, opening, interest, closing: bal });
    }
    if (balanceUntil === null) { balanceUntil = bal; depositedUntil = deposited; }
    return { rows, maturityValue: bal, totalDeposited: deposited, balanceUntil, depositedUntil, maturityDate: new Date(fyOpen + p.fyCount, 3, 1) };
}

export function calculatePpfStatus(input: PpfStatusInput): PpfStatus {
    const t = today();
    const open = parseDateInput(input.openingDate);
    // PPF Scheme 2019 (G.S.R. 915(E)) counts financial years (para 3(1)(f) "year" means the financial year):
    // year 1 is the financial year the account was opened in, and it matures "on the expiry of fifteen
    // years from the end of the year in which the account was opened" (paras 11(1), 12(1)), i.e. on 1 April
    // after 15 more full financial years: opened 1 Jun 2024 (FY 2024-25) → matures 1 Apr 2040, after
    // TOTAL_FY = 16 financial years with a deposit allowed in each (the old count from the opening date said
    // 1 Jun 2039). Year 1 earns interest only for its months from the opening month (from the next month
    // when opened after the 5th) to March.
    const TOTAL_FY = 16;
    const fyOpen = ppfFyOf(open);
    const matDate = new Date(fyOpen + TOTAL_FY, 3, 1);
    const matured = t >= matDate;
    const fyIndex = Math.max(1, ppfFyOf(t) - fyOpen + 1);          // the account year today (1 = year of opening)
    const currentYear = Math.min(TOTAL_FY, fyIndex);
    const yearsCompleted = matured ? TOTAL_FY : Math.min(TOTAL_FY, fyIndex - 1);   // financial years ended
    const daysToMaturity = Math.max(0, daysBetween(t, matDate));
    const dpy = input.depositsPerYear || 1;
    const proj = ppfFyProjection({ openingDate: input.openingDate, perDeposit: input.yearlyDeposit / dpy, depositsPerYear: dpy, rate: input.rate, fyCount: TOTAL_FY, until: t });
    const yearEndBalances: number[] = [0, ...proj.rows.map((row) => row.closing)].slice(0, yearsCompleted + 1);
    // Today: the deposits made so far and the interest earned so far this year (credited on 31 March).
    const balance = proj.balanceUntil;
    const totalDeposited = proj.depositedUntil;
    const interestEarned = balance - totalDeposited;
    // Maturity: every financial year's deposits until 1 April of the maturity year.
    const mat = proj.maturityValue;
    // para 8(1) loan "after the expiry of one year from the end of the year in which the initial subscription
    // was made but before the expiry of five years from the end of the year" (years 3 to 6), up to 25% of the
    // balance at the end of the second year before the current one; para 10(1) withdrawal "after the expiry
    // of five years from the end of the year in which the account was opened" (year 7 on), up to 50% of the
    // lower of the balance at the end of the fourth year before it and at the end of the year before it.
    const yearEnd = (y: number) => yearEndBalances[Math.max(0, Math.min(y, yearEndBalances.length - 1))] ?? 0;
    const loanEligible = !matured && currentYear >= 3 && currentYear <= 6;
    const loanFromYear = Math.max(0, currentYear - 2);
    const loanAmount = loanEligible ? Math.round(yearEnd(loanFromYear) * 0.25) : 0;
    const withdrawalEligible = !matured && currentYear >= 7;
    const withdrawalFromYear = yearEnd(currentYear - 4) <= yearEnd(currentYear - 1) ? currentYear - 4 : currentYear - 1;
    const withdrawalAmount = withdrawalEligible ? Math.round(yearEnd(withdrawalFromYear) * 0.5) : 0;
    return {
        yearsCompleted, currentYear, maturityDate: fmtISO(matDate), daysToMaturity,
        totalDeposited, interestEarned, balanceToday: balance, maturityValue: mat,
        loanEligible, loanAmount, loanFromYear, withdrawalEligible, withdrawalAmount, withdrawalFromYear, today: fmtISO(t),
        matured, totalYears: TOTAL_FY,
    };
}

// ─── SSY STATUS ────────────────────────────────────────
export interface SsyStatusInput {
    yearlyDeposit: number;
    rate: number;
    openingDate: string;
    girlDob: string;
}

export interface SsyStatus {
    girlAge: number;
    accountAge: number;
    depositPhaseActive: boolean;
    depositYearsRemaining: number;
    maturityDate: string;
    daysToMaturity: number;
    totalDeposited: number;
    interestEarned: number;
    balanceToday: number;
    maturityValue: number;
    withdrawalEligible: boolean;
    withdrawalAmount: number;
    today: string;
}

export function calculateSsyStatus(input: SsyStatusInput): SsyStatus {
    const t = today();
    const open = parseDateInput(input.openingDate);
    const dob = parseDateInput(input.girlDob);
    const girlAge = Math.floor(monthsBetween(dob, t) / 12);
    const accountAge = Math.floor(monthsBetween(open, t) / 12);
    const depositPhaseActive = accountAge < 15;
    const depositYearsRemaining = Math.max(0, 15 - accountAge);
    const matDate = new Date(open); matDate.setFullYear(matDate.getFullYear() + 21);
    const daysToMaturity = Math.max(0, daysBetween(t, matDate));
    const monthlyRate = input.rate / 100 / 12;
    let balance = 0;
    const investYears = 15;
    const maturityYears = 21;
    const yearsToCalc = Math.min(accountAge, maturityYears);
    // SSY: monthly interest calculation, compounded annually
    for (let y = 1; y <= yearsToCalc; y++) {
        if (y <= investYears) balance += input.yearlyDeposit;
        let yearInt = 0;
        for (let m = 0; m < 12; m++) { yearInt += balance * monthlyRate; }
        balance += yearInt;
    }
    // In-progress year: count the current year's deposit (deposit phase only)
    // with interest for the months elapsed, so a freshly opened account
    // doesn't show ₹0 deposited/balance for its entire first year.
    const monthsIntoYear = Math.max(0, monthsBetween(open, t) - accountAge * 12);
    let depositYears = Math.min(accountAge, investYears);
    if (accountAge < maturityYears) {
        if (accountAge < investYears) {
            balance += input.yearlyDeposit;
            depositYears += 1;
        }
        for (let m = 0; m < monthsIntoYear; m++) { balance += balance * monthlyRate; }
    }
    const totalDeposited = depositYears * input.yearlyDeposit;
    const interestEarned = balance - totalDeposited;
    let mat = 0;
    for (let y = 1; y <= maturityYears; y++) {
        if (y <= investYears) mat += input.yearlyDeposit;
        let yInt = 0;
        for (let m = 0; m < 12; m++) { yInt += mat * monthlyRate; }
        mat += yInt;
    }
    const withdrawalEligible = girlAge >= 18;
    const withdrawalAmount = withdrawalEligible ? Math.round(balance * 0.5) : 0;
    return {
        girlAge, accountAge, depositPhaseActive, depositYearsRemaining,
        maturityDate: fmtISO(matDate), daysToMaturity,
        totalDeposited, interestEarned, balanceToday: balance, maturityValue: mat,
        withdrawalEligible, withdrawalAmount, today: fmtISO(t),
    };
}

// ─── NSC STATUS ────────────────────────────────────────
export interface NscStatusInput {
    principal: number;
    rate: number;
    purchaseDate: string;
}

export interface NscStatus {
    yearsCompleted: number;
    monthsInCurrentYear: number;
    maturityDate: string;
    daysToMaturity: number;
    valueToday: number;
    interestEarned: number;
    maturityValue: number;
    yearValues: number[];
    today: string;
}

export function calculateNscStatus(input: NscStatusInput): NscStatus {
    const t = today();
    const purch = parseDateInput(input.purchaseDate);
    // Cap at the 5-year term: a matured NSC stops compounding (without the
    // cap, a 2019 certificate viewed in 2026 kept growing past maturity).
    const totalMonths = Math.min(60, Math.max(0, fullMonthsBetween(purch, t)));
    const yearsCompleted = Math.min(5, Math.floor(totalMonths / 12));
    const monthsInCurrentYear = totalMonths - yearsCompleted * 12;
    const matDate = new Date(purch); matDate.setFullYear(matDate.getFullYear() + 5);
    const daysToMaturity = Math.max(0, daysBetween(t, matDate));
    const r = input.rate / 100;
    const yearValues = [input.principal];
    for (let y = 1; y <= 5; y++) {
        yearValues.push(input.principal * Math.pow(1 + r, y));
    }
    const partialYear = monthsInCurrentYear / 12;
    const valueToday = input.principal * Math.pow(1 + r, yearsCompleted + partialYear);
    return {
        yearsCompleted, monthsInCurrentYear, maturityDate: fmtISO(matDate),
        daysToMaturity, valueToday, interestEarned: valueToday - input.principal,
        maturityValue: yearValues[5], yearValues, today: fmtISO(t),
    };
}

// ─── KVP STATUS ────────────────────────────────────────
export interface KvpStatusInput {
    principal: number;
    rate: number;
    purchaseDate: string;
    /** The months to double that the Government notified with the rate (rates.smallSavings.rates.kvpMaturityMonths);
     *  without it, ln 2 ÷ ln(1 + rate) years to the nearest month, as the KVP screen shows. */
    doublingMonths?: number;
}

export interface KvpStatus {
    monthsElapsed: number;
    doublingMonths: number;
    doublingDate: string;
    daysToDoubling: number;
    valueToday: number;
    gainSoFar: number;
    progressToDoubling: number;
    prematureEligible: boolean;
    prematureEligibleDate: string;
    today: string;
}

export function calculateKvpStatus(input: KvpStatusInput): KvpStatus {
    const t = today();
    const purch = parseDateInput(input.purchaseDate);
    const monthsElapsed = Math.max(0, fullMonthsBetween(purch, t));
    const r = input.rate / 100;
    // Same months as the calculator (115 at 7.5%, the notified period); Math.ceil gave 116.
    const doublingMonths = input.doublingMonths && input.doublingMonths > 0 ? input.doublingMonths : Math.round(Math.log(2) / Math.log(1 + r) * 12);
    const doublingDate = fmtISO(addMonths(purch, doublingMonths));
    const daysToDoubling = Math.max(0, daysBetween(t, addMonths(purch, doublingMonths)));
    // Cap at doubling: the certificate matures once the money doubles —
    // value must not keep compounding past 2x.
    const yearsElapsed = Math.min(monthsElapsed, doublingMonths) / 12;
    const valueToday = Math.min(input.principal * 2, input.principal * Math.pow(1 + r, yearsElapsed));
    const prematureEligibleDate = fmtISO(addMonths(purch, 30)); // 2.5 years
    return {
        monthsElapsed, doublingMonths, doublingDate, daysToDoubling,
        valueToday, gainSoFar: valueToday - input.principal,
        progressToDoubling: Math.min(100, (monthsElapsed / doublingMonths) * 100),
        prematureEligible: monthsElapsed >= 30,
        prematureEligibleDate, today: fmtISO(t),
    };
}

// ─── POMIS STATUS ──────────────────────────────────────
export interface PomisStatusInput {
    principal: number;
    rate: number;
    startDate: string;
}

export interface PomisStatus {
    monthsCompleted: number;
    monthsRemaining: number;
    maturityDate: string;
    monthlyIncome: number;
    totalIncomeReceived: number;
    totalIncomeOnMaturity: number;
    today: string;
}

export function calculatePomisStatus(input: PomisStatusInput): PomisStatus {
    const t = today();
    const start = parseDateInput(input.startDate);
    const monthsCompleted = Math.min(60, Math.max(0, fullMonthsBetween(start, t)));
    const monthlyIncome = Math.round(input.principal * input.rate / 100 / 12);
    return {
        monthsCompleted, monthsRemaining: 60 - monthsCompleted,
        maturityDate: fmtISO(addMonths(start, 60)),
        monthlyIncome, totalIncomeReceived: monthlyIncome * monthsCompleted,
        totalIncomeOnMaturity: monthlyIncome * 60, today: fmtISO(t),
    };
}

// ─── SCSS STATUS ───────────────────────────────────────
export interface ScssStatusInput {
    principal: number;
    rate: number;
    startDate: string;
    tenure: number; // 5 or 8
}

export interface ScssStatus {
    quartersCompleted: number;
    quartersRemaining: number;
    maturityDate: string;
    quarterlyIncome: number;
    totalIncomeReceived: number;
    totalIncomeOnMaturity: number;
    today: string;
}

export function calculateScssStatus(input: ScssStatusInput): ScssStatus {
    const t = today();
    const start = parseDateInput(input.startDate);
    const totalMonths = input.tenure * 12;
    const monthsCompleted = Math.min(totalMonths, Math.max(0, fullMonthsBetween(start, t)));
    const quartersCompleted = Math.floor(monthsCompleted / 3);
    const totalQuarters = input.tenure * 4;
    const quarterlyIncome = Math.round(input.principal * input.rate / 100 / 4);
    return {
        quartersCompleted, quartersRemaining: totalQuarters - quartersCompleted,
        maturityDate: fmtISO(addMonths(start, totalMonths)),
        quarterlyIncome, totalIncomeReceived: quarterlyIncome * quartersCompleted,
        totalIncomeOnMaturity: quarterlyIncome * totalQuarters, today: fmtISO(t),
    };
}
