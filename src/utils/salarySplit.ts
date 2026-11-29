/**
 * The salary split the Salary Hike calculator assumes, one place for its CTC Breakdown and Compare Offers
 * modes (meaning audit G1-27): basic = 50% of the fixed pay, employee PF = 12% of that whole basic (no
 * ₹15,000 wage cap), professional tax ₹2,400 a year. The screen says so in one line under each take-home
 * (i18n sh.splitAssumption), so a user can see why the Income Tax Calculator's CTC mode, which starts from a
 * CTC that also holds the employer's PF and gratuity, can give a different take-home.
 */
export const SALARY_SPLIT = { basicShareOfFixed: 0.5, pfRateOfBasic: 0.12, profTaxAnnual: 2400 } as const;

/**
 * EPFO statutory wage ceiling, per month: ₹25,000 from 17 Sep 2026 (was ₹15,000 since Sep 2014), Gazette
 * S.O. 5109(E) dated 17.09.2026. Source: EPFO, "Revision of EPFO Statutory Wage Ceiling" FAQs
 * (https://pmvbry-cdn.epfindia.gov.in/wp-content/uploads/2026/09/EPFO_Wage_Ceiling_FAQs.pdf, Q1 to Q5: applies to EPF,
 * EPS and EDLI). A law value, kept in code (public/config.json → rates.epf carries only the interest rate).
 * Used by the EPF Calculator (EPS share) and the Income Tax Calculator's CTC mode (PF on both shares).
 */
export const EPF_WAGE_CEILING_MONTHLY = 25000;
/** 12% of the wage ceiling, a year: the PF the Income Tax CTC mode assumes at most, per share (₹3,000 a month). */
export const PF_CAP_ANNUAL = 0.12 * EPF_WAGE_CEILING_MONTHLY * 12;

/** Yearly basic, employee PF and professional tax for a yearly fixed pay. */
export function fixedPayDeductions(fixedAnnual: number): { basic: number; pf: number; profTax: number } {
    const basic = Math.max(0, fixedAnnual) * SALARY_SPLIT.basicShareOfFixed;
    return { basic, pf: basic * SALARY_SPLIT.pfRateOfBasic, profTax: SALARY_SPLIT.profTaxAnnual };
}

/**
 * What goes into the EPF account each month for a monthly basic + DA (EPFO wage-ceiling FAQ, S.O. 5109(E)):
 * the employee's share, plus the employer's 12% less the pension (EPS) part, 8.33% of the wage up to
 * ₹25,000 (₹2,083 a month). The EPS part goes to the pension fund, not to the EPF balance.
 */
export function epfMonthlyIntoAccount(basicMonthly: number, employeePct = 12): number {
    const b = Math.max(0, basicMonthly);
    return b * employeePct / 100 + Math.max(0, b * 0.12 - Math.min(b, EPF_WAGE_CEILING_MONTHLY) * 0.0833);
}

/**
 * A rough balance after `months` of the same monthly amount, interest added monthly at `annualRate`: used by
 * My Loans for a saved EPF or NPS plan, labelled there as "at today's pay" / "the same amount each month",
 * because the app does not know the past salaries or contributions.
 */
export function balanceAtSameMonthly(monthly: number, annualRate: number, months: number): { paidIn: number; balance: number } {
    const r = annualRate / 1200;
    let balance = 0;
    for (let i = 0; i < months; i++) balance = balance * (1 + r) + monthly;
    return { paidIn: monthly * months, balance };
}
