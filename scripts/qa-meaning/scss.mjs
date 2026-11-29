// Senior Citizens Savings Scheme: interest = deposit × rate, paid every quarter (one quarter = rate ÷ 4);
// the deposit comes back at the end of 5 years (8 with the 3-year extension). Cap ₹30 lakh per person.
// TDS 10% when the year's interest is above ₹1,00,000 (Sec 194A, senior citizens). Rate from
// public/config.json → rates.smallSavings.rates.scss.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RATES = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'config.json'), 'utf8')).rates.smallSavings.rates;
const ROUTE = '/calculator/senior-citizen-savings';
const TOOL = 'scss';
const R = RATES.scss; // 8.2
const CAP = 3000000;

const income = (name, amount, { years = 5, rate } = {}) => {
    const kept = Math.min(amount, CAP);
    const r = rate ?? R;
    const annual = kept * r / 100;
    const steps = [{ set: ['Investment Amount', amount] }];
    if (rate !== undefined) steps.push({ set: ['Interest Rate (% p.a.)', rate] });
    if (years === 8) steps.push({ tap: '8 Years (5+3 Extension)' });
    return {
        tool: TOOL, route: ROUTE, name, steps,
        see: ['Quarterly Income', 'Max: ₹30 Lakh per individual', `Current rate: ${R}% p.a.`],
        expect: [
            { label: 'Quarterly Income', value: annual / 4, tol: 0.5 },
            { label: 'Annual Income', value: annual, tol: 0.5 },
            { label: `Total Interest (${years}Y)`, value: annual * years, tol: 0.5 },
            { label: 'Principal', value: kept },
        ],
    };
};

export default [
    income(`typical: ₹15 lakh at ${R}%, paid every quarter`, 1500000),
    income('boundary: the ₹30 lakh cap', CAP),
    income('very large: ₹40 lakh is kept to the ₹30 lakh cap', 4000000),
    income('very small: the ₹1,000 minimum', 1000),
    income('8 years with the 3-year extension', 1500000, { years: 8 }),
    income('own rate 7.4%', 1500000, { rate: 7.4 }),
    {
        ...income('TDS: year interest above ₹1,00,000, 10% deducted', 1500000),
        expect: [{ label: 'Net quarterly income after TDS', value: 1500000 * R / 100 * 0.9 / 4, tol: 0.5 }],
        see: ['TDS Applicable'],
    },
    {
        // G5-35 (owner): no "Best option" advice; the Form 15H line says where and when (the TDS is cut above
        // ₹1,00,000 a year for a senior citizen, Income-tax Act 2025 s.393(1) Table Sl. 5(ii); declaration s.393(6)).
        tool: TOOL, route: ROUTE, name: 'smart insight: no "Best option" advice, a plain Form 15H line',
        steps: [{ set: ['Investment Amount', 1500000] }],
        // (G4-N5: the form is now named as Form 121, which replaced 15G/15H from 1 Apr 2026, incometax.gov.in forms FAQ Q11/Q14)
        see: ['Give Form 121 (earlier Form 15H) at the post office if your total income is below the taxable limit.'],
        notSee: ['Best option', '15G/15H if applicable'],
    },
    { ...income('no TDS: year interest below ₹1,00,000', 1000000), notSee: ['TDS Applicable'] },
    {
        // ₹15 lakh invested: the room left under the ₹30 lakh cap is ₹15 lakh, not "up to ₹30L more".
        tool: TOOL, route: ROUTE, name: 'smart insight: room left under the cap is stated once and right',
        steps: [{ set: ['Investment Amount', 1500000] }],
        see: ['₹15,00,000'],
        notSee: ['up to ₹30L more'],
    },
    {
        // SCSS 2019 para 6(1)(i) (https://www.indiapost.gov.in/documents/offerings/schemesandservices/posb/SeniorCitizensSavingsScheme2019English.pdf):
        // "The account holder may withdraw the deposit and close the account at any time … In case, the account is
        // closed before one year after the date of opening of account, interest paid on the deposit … shall be recovered".
        tool: TOOL, route: ROUTE, name: 'early closure: first year is allowed, not "not permitted"',
        steps: [{ tap: 'Premature Withdrawal Penalty' }],
        see: ['Before 1 Year'],
        notSee: ['Closure not permitted'],
    },
    {
        // Interest is paid every quarter (para 5(2)), so at maturity the person receives the deposit back, ₹15 lakh;
        // ₹21,15,000 is everything received over 5 years (deposit + ₹6,15,000 interest), named so on the card.
        tool: TOOL, route: ROUTE, name: 'at maturity you get the deposit back (interest was paid every quarter)',
        steps: [{ set: ['Investment Amount', 1500000] }, { tap: 'Premature Withdrawal Penalty' }],
        expectText: [{ label: 'At Maturity (5Y)', text: 'You get: ₹15,00,000' }],
        expect: [{ label: 'Total received (deposit + interest)', value: 1500000 + 1500000 * R / 100 * 5, tol: 0.5 }],
        notSee: ['Maturity Amount'],
    },
    {
        tool: TOOL, route: ROUTE, name: 'tracker: started 16 May 2026',
        steps: [{ set: ['Investment Amount', 1500000] }, { date: ['SCSS Start Date', '2026-05-16'] }],
        expect: [{ label: 'Quarterly Income', value: 1500000 * R / 400 }],
        expectText: [{ label: 'Maturity date', text: '16 May 2031' }],
    },
    {
        tool: TOOL, route: ROUTE, name: 'blank amount: falls back to the minimum, no NaN',
        steps: [{ set: ['Investment Amount', ''] }],
        expect: [{ label: 'Principal', value: 1000 }],
    },

    {
        // Started 20 Oct 2026: the first quarter is not complete on 16 Nov 2026, nothing received yet.
        tool: TOOL, route: ROUTE, name: 'tracker: started 20 Oct 2026, no interest received yet',
        steps: [{ set: ['Investment Amount', 1500000] }, { date: ['SCSS Start Date', '2026-10-20'] }],
        expect: [{ label: 'Interest earned so far', value: 0 }],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-scss-1`, name: 'a saved item reopens with its inputs (8 years), also after a refresh',
        seed: { saved: [{ id: 'qa-scss-1', calculatorId: 'scss', calculatorType: 'SCSS Calculator', inputValues: { investment: 2000000, rate: 8.2, tenure: 8 }, resultValues: { primary: 41000 }, timestamp: 1 }] },
        fields: { 'Investment Amount': 2000000, 'Interest Rate (% p.a.)': 8.2 },
        expect: [{ label: 'Quarterly Income', value: 2000000 * 8.2 / 400 }, { label: 'Total Interest (8Y)', value: 2000000 * 8.2 / 100 * 8, tol: 0.5 }],
        reload: true,
    },
];