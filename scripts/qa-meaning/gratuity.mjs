// Gratuity Calculator (/calculator/gratuity). Worked out here independently:
//   Code on Social Security 2020 s.53(2) (Payment of Gratuity Act 1972 s.4(2) before it): "For every completed year of
//   service or part thereof in excess of six months, the employer shall pay gratuity to an employee at the rate of
//   fifteen days' wages ... based on the rate of wages last drawn" (official text read on 29 Nov 2026:
//   https://www.labour.gov.in/static/uploads/2025/07/b0620548445580767b5c0d18c95c26f7.pdf, page 41-42).
//   So gratuity = last Basic + DA (monthly) × 15 × counted years / 26, where a final part year counts only when it is MORE
//   than six months: 5 years 6 months is 5 years, 5 years 6 months 1 day is 6 years.
//   Worked example (G1-35): joined 1 Mar 2020, left 31 Aug 2025 = 5 years 5 months 30 days → 5 years;
//   ₹50,000 × 15 × 5 / 26 = ₹1,44,231 (the screen paid 6 years, ₹1,73,077, before the fix).
//   Eligible after 5 years (4 years 240 days per court rulings, as the screen states); ceiling ₹20 lakh (s.53(3),
//   "currently 20 lakhs", Labour Ministry FAQ Q129, https://www.labour.gov.in/static/uploads/2026/11/da640b1558a315e81e22ce5ac12f463f.pdf),
//   and the tax exemption for non-government employees is ₹20 lakh as well; government employees: fully exempt.
//   Central Government employees: their own rule (see the Government cases below).
//   From 21 Nov 2025 (Code on Social Security), "wages" is at least 50% of total pay.
// Defaults: Private, Basic + DA ₹50,000, 10 years, "new Labour Code" on, no gross entered. App clock: 16 Nov 2026.
const ROUTE = '/calculator/gratuity';
const TOOL = 'gratuity';

const ELIGIBLE = 4 + 240 / 365;
// A typed number of years: the part after the whole years counts only when it is more than half a year.
const actYears = (y) => { const full = Math.floor(y); return y - full > 0.5 ? full + 1 : full; };
const actGratuity = (basicDA, years) => (years >= ELIGIBLE ? Math.min(2000000, basicDA * 15 * actYears(years) / 26) : 0);

// The years and salary fields are tied to their labels now (G1-41).
const YEARS = 'Years of Service';
const SALARY = 'Last Drawn Salary';

const typed = (name, basicDA, years, extra = {}) => {
    const g = actGratuity(basicDA, years);
    return {
        tool: TOOL, route: ROUTE, mode: 'Private Sector, years typed', name,
        steps: [{ set: [SALARY, basicDA] }, { set: [YEARS, years] }],
        ...(g > 0 ? { see: ['Estimated Gratuity'], expect: [{ label: 'Estimated Gratuity', value: g }, { label: 'Service counted', value: actYears(years) }] }
            : { see: ['Not Eligible'], notSee: ['Estimated Gratuity'] }),
        ...extra,
    };
};

export default [
    typed('typical: ₹50,000 for 10 years', 50000, 10),                         // ₹2,88,462
    typed('part year of 7 months counts: 7.6 years is 8', 50000, 7.6),          // ₹2,30,769
    typed('part year of 5 months is dropped: 7.4 years is 7', 50000, 7.4),      // ₹2,01,923
    typed('exactly 6 months is not "in excess of six months": 7.5 years is 7', 50000, 7.5),   // ₹2,01,923
    typed('W1-30: 10.62 years is counted as 11', 50000, 10.62),                 // ₹3,17,308
    typed('eligibility edge: 4 years 240 days (4.66 years) counts as 5', 50000, 4.66),
    typed('just below eligibility: 4.6 years is not eligible', 50000, 4.6),
    typed('ceiling: ₹5,00,000 for 10 years is capped at ₹20 lakh', 500000, 10),
    typed('very small: ₹1,000 for 5 years', 1000, 5),
    typed('very large: ₹10,00,000 for 40 years, still ₹20 lakh', 1000000, 40),
    {
        tool: TOOL, route: ROUTE, mode: 'Private Sector', name: 'zero salary: ₹0, nothing broken',
        steps: [{ set: [SALARY, 0] }],
        expect: [{ label: 'Estimated Gratuity', value: 0 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Private Sector, new Labour Code', name: 'wage floor: Basic+DA ₹50,000 of ₹1,50,000 gross becomes ₹75,000',
        steps: [{ set: ['Total monthly gross salary (optional)', 150000] }],
        see: ['New-Code wage floor applied'],
        expect: [{ label: 'Estimated Gratuity', value: 75000 * 15 * 10 / 26 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Private Sector, dates', name: 'dates: 10 Jan 2016 to 9 Jan 2026 is 9 years 11 months, counts as 10',
        steps: [{ date: ['Date of joining', '2016-01-10'] }, { date: ['Date of leaving', '2026-01-09'] }],
        see: ['Service: 9 years 11 months. Counted for gratuity: 10 years'],
        expect: [{ label: 'Estimated Gratuity', value: 50000 * 15 * 10 / 26 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Private Sector, dates', name: 'dates: 1 Mar 2020 to 31 Aug 2025 is 5 years 5 months, paid for 5 years',
        steps: [{ date: ['Date of joining', '2020-03-01'] }, { date: ['Date of leaving', '2025-08-31'] }],
        see: ['Service: 5 years 5 months. Counted for gratuity: 5 years'],
        expect: [{ label: 'Estimated Gratuity', value: 50000 * 15 * 5 / 26 }, { label: 'Service counted', value: 5 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Private Sector, dates', name: 'dates: 1 Mar 2020 to 1 Sep 2025 is exactly 5 years 6 months, still 5 years',
        steps: [{ date: ['Date of joining', '2020-03-01'] }, { date: ['Date of leaving', '2025-09-01'] }],
        see: ['Counted for gratuity: 5 years'],
        expect: [{ label: 'Estimated Gratuity', value: 50000 * 15 * 5 / 26 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Private Sector, dates', name: 'dates: 1 Mar 2020 to 2 Sep 2025 is 5 years 6 months 1 day, counts as 6',
        steps: [{ date: ['Date of joining', '2020-03-01'] }, { date: ['Date of leaving', '2025-09-02'] }],
        see: ['Counted for gratuity: 6 years'],
        expect: [{ label: 'Estimated Gratuity', value: 50000 * 15 * 6 / 26 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Government', name: 'Government: the exemption limit reads as a word, not "₹I,nf,in,ity"; the tile says fully tax-free',
        steps: [{ tap: 'Government' }, { tap: 'Decision Analytics' }],
        see: ['Government employees: Gratuity fully exempt', 'Fully tax-free', 'Fully exempt'],
        notSee: ['nf,in,ity', '∞', 'Up to ₹20 Lakh (Tax-free)'],
    },
    // ── Central Government (G1-39 / W1-28, owner: implement the rule). Official source:
    //    pensionersportal.gov.in (DoPPW), retirement gratuity: "calculated @ 1/4th of a month's Basic Pay plus Dearness
    //    Allowance ... for each completed six-monthly period of qualifying service", at most "16½ times Basic Pay plus DA",
    //    minimum 5 years' qualifying service (https://pensionersportal.gov.in/retire-benefit.aspx); ceiling ₹25 lakh from
    //    1 Jan 2024: DoPPW OM No. 28/03/2024-P&PW (B)/Gratuity/9559 dated 30.05.2024 under the CCS (Pension) Rules 2021
    //    (PIB https://www.pib.gov.in/PressReleasePage.aspx?PRID=2022470). Fully tax-free.
    //    Worked example (W1-28): ₹50,000, 10 years 7 months = 21 completed half-years: 0.25 × 50,000 × 21 = ₹2,62,500
    //    (the screen used the private formula before: ₹3,17,308).
    {
        tool: TOOL, route: ROUTE, mode: 'Government', name: 'Government: ₹2,00,000 for 33 years stays within the ₹25 lakh ceiling',
        steps: [{ tap: 'Government' }, { set: [SALARY, 200000] }, { set: [YEARS, 33] }],
        see: ['Central Government rule (CCS (Pension) Rules 2021)', 'pensionersportal.gov.in'],
        expect: [{ label: 'Estimated Gratuity', value: Math.min(2500000, 200000 * Math.min(16.5, Math.floor(33 * 2) / 4)) }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Government, dates', name: 'Government: ₹50,000 for 10 years 7 months is 21 half-years, ₹2,62,500',
        steps: [{ tap: 'Government' }, { date: ['Date of joining', '2015-01-01'] }, { date: ['Date of leaving', '2025-08-01'] }],
        expect: [{ label: 'Estimated Gratuity', value: 0.25 * 50000 * 21 }, { label: 'Service counted', value: 10.5 }],
        notSee: ['Leaving on/after 21 Nov 2025 (new Labour Code)'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Government', name: 'Government: typed 10.2 years is 20 half-years; the formula line names them',
        steps: [{ tap: 'Government' }, { set: [YEARS, 10.2] }, { tap: 'Decision Analytics' }],
        see: ['× ¼ × 20 completed six-month periods'],
        expect: [{ label: 'Estimated Gratuity', value: 0.25 * 50000 * 20 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Government', name: 'Government: under 5 years of service is not eligible',
        steps: [{ tap: 'Government' }, { set: [YEARS, 4.9] }],
        see: ['Not Eligible'], notSee: ['Estimated Gratuity'],
    },
    {
        // G1-42 (owner): no income or regime to enter; one line says the payout is within the ₹20 lakh exemption
        // (incometaxindia.gov.in FAQ: limit raised from ₹10 lakh to ₹20 lakh for s.10(10)(ii), notification of 29 Mar 2018).
        tool: TOOL, route: ROUTE, mode: 'Private Sector, Decision Analytics', name: 'no tax inputs; the tax line says the payout is tax-free',
        steps: [{ tap: 'Decision Analytics' }],
        see: ['Gratuity up to ₹20 lakh is tax-free; this payout is within it.'],
        notSee: ['Total Annual Income', 'Estimated Tax Liability', 'Final Net Gratuity'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Private Sector, Decision Analytics', name: 'year-by-year table names each year and keeps the ₹20 lakh ceiling',
        steps: [{ set: [SALARY, 500000] }, { set: [YEARS, 25] }, { tap: 'Decision Analytics' }],
        see: ['Page 1 of 3', '(₹20 lakh ceiling reached)'],
        expectText: [{ label: 'Year 10', text: '₹20,00,000' }, { label: 'Year 5', text: '₹14,42,308' }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Private Sector, Decision Analytics', name: 'future gratuity keeps the ₹20 lakh ceiling',
        steps: [{ set: [SALARY, 500000] }, { tap: 'Decision Analytics' }],
        expect: [{ label: 'Future Gratuity', value: 2000000 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Private Sector, Decision Analytics', name: 'future gratuity under the ceiling: ₹50,000 + 5% a year for 5 more years',
        steps: [{ tap: 'Decision Analytics' }],
        expect: [
            { label: 'Future Salary', value: 50000 * 1.05 ** 5 },
            { label: 'Future Gratuity', value: 50000 * 1.05 ** 5 * 15 * 15 / 26 },
            { label: 'Calculated Gratuity', value: 50000 * 15 * 10 / 26 },
        ],
    },
    {
        // G1-40: the formula shows the counted years the result is worked on (7.6 typed, 8 counted).
        tool: TOOL, route: ROUTE, mode: 'Private Sector, Decision Analytics', name: 'the formula names the years it counts',
        steps: [{ set: [YEARS, 7.6] }, { tap: 'Decision Analytics' }],
        see: ['You entered 7.6 years; 8 years are counted'],
        expect: [{ label: 'Estimated Gratuity', value: 50000 * 15 * 8 / 26 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Private Sector', name: 'help text does not say service is rounded down; the switches are named',
        steps: [],
        see: ['only when it is more than 6 months', '[button] Fixed-term contract employee'],
        notSee: ['Service rounded down to complete years', '(icon only)'],
    },
    // ── Reopening: a saved item comes back with every input, also after a refresh ──
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-gr-1`, mode: 'Private Sector (reopened)', name: 'a saved item reopens with its inputs, also after a refresh',
        seed: { saved: [{ id: 'qa-gr-1', calculatorId: 'gratuity', calculatorType: 'Gratuity Calculator', inputValues: { employerType: 'Private', salary: 60000, years: 12, joinDate: '', leaveDate: '', newCode: true, grossMonthly: 0, isFTE: false, salaryHike: 5, projectionYears: 5, name: 'My gratuity' }, resultValues: { primary: 60000 * 15 * 12 / 26 }, timestamp: 1 }] },
        fields: { [SALARY]: 60000, [YEARS]: 12 },
        expect: [{ label: 'Estimated Gratuity', value: 60000 * 15 * 12 / 26 }],
        reload: true,
    },
    // The bin removes a saved calculation (and its My Loans entry): it asks first, Cancel keeps it. The seeded save has
    // the screen's default inputs, so the screen opens as "Saved" with the bin; the sheet's Remove is the 2nd "Remove".
    ...(() => {
        const save = { id: 'qa-gr-bin', calculatorId: 'gratuity', calculatorType: 'Gratuity Calculator', inputValues: { employerType: 'Private', salary: 50000, years: 10, joinDate: '', leaveDate: '', newCode: true, grossMonthly: 0, isFTE: false, salaryHike: 5, projectionYears: 5, name: 'My gratuity' }, resultValues: { primary: 50000 * 15 * 10 / 26 }, timestamp: 1 };
        return [
            {
                tool: TOOL, route: ROUTE, mode: 'Private Sector, saved', name: 'the bin asks before removing a save; Cancel keeps it',
                seed: { saved: [save] },
                steps: [{ tap: 'Remove' }, { wait: 300 }],
                see: ['Remove this saved calculation?', 'My gratuity'],
            },
            {
                tool: TOOL, route: ROUTE, mode: 'Private Sector, saved', name: 'Cancel keeps the save',
                seed: { saved: [save] },
                steps: [{ tap: 'Remove' }, { tap: 'Cancel' }],
                see: ['[button] Remove'], notSee: ['Remove this saved calculation?'],
            },
            {
                tool: TOOL, route: ROUTE, mode: 'Private Sector, saved', name: 'Remove in the sheet removes the save',
                seed: { saved: [save] },
                steps: [{ tap: 'Remove' }, { tap: 'Remove', nth: 2 }],
                see: ['[button] Save'], notSee: ['Remove this saved calculation?', '[button] Remove'],
            },
        ];
    })(),
    {
        // A save from an older build stored only the salary and the years.
        tool: TOOL, route: `${ROUTE}?saved=qa-gr-old`, mode: 'Private Sector (reopened)', name: 'an older save (salary and years only) still opens with them',
        seed: { saved: [{ id: 'qa-gr-old', calculatorType: 'Gratuity Calculator', inputValues: { salary: 40000, years: 8, name: 'old' }, resultValues: { primary: 40000 * 15 * 8 / 26 }, timestamp: 1 }] },
        fields: { [SALARY]: 40000, [YEARS]: 8 },
        expect: [{ label: 'Estimated Gratuity', value: 40000 * 15 * 8 / 26 }],
    },
];
