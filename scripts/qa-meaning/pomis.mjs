// Post Office MIS: a monthly payout of (deposit × rate ÷ 12) for 5 years, deposit back at the end.
// Caps: ₹9 lakh single, ₹15 lakh joint (MIS Scheme 2019 para 4(2)/(3) as amended by G.S.R. 239(E),
// 31.03.2023: https://www.indiapost.gov.in/documents/posb/SB7_23ECE_7732_SB.pdf "from ₹ four lakh fifty
// thousand to ₹ nine lakh in single account and from ₹ nine lakh to ₹ fifteen lakh in Joint Account").
// Interest is paid on completion of each month (para 5). Rates from public/config.json → rates.smallSavings.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RATES = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'config.json'), 'utf8')).rates.smallSavings.rates;
const ROUTE = '/calculator/post-office-mis';
const TOOL = 'pomis';
const R = RATES.pomis; // 7.4
const SINGLE = 900000, JOINT = 1500000;
// The joint-account switch is named by its label.
const JOINT_SWITCH = { tap: 'Joint Account' };
const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

const payout = (name, amount, { joint = false } = {}) => {
    const kept = Math.min(amount, joint ? JOINT : SINGLE);
    const monthly = kept * R / 100 / 12;
    return {
        tool: TOOL, route: ROUTE, name,
        steps: [...(joint ? [JOINT_SWITCH] : []), { set: ['Total Investment', amount] }],
        see: ['Gross Monthly Income', joint ? 'Max: ₹15L' : 'Max: ₹9L'],
        expect: [
            { label: 'Gross Monthly Income', value: monthly },
            { label: 'Invested Amount', value: kept },
            { label: 'Total Earnings (5Y)', value: monthly * 60 },
        ],
    };
};

export default [
    payout(`typical: ₹4,50,000 at ${R}%, paid every month`, 450000),
    payout('boundary: the ₹9 lakh single-account cap', SINGLE),
    payout('very small: ₹1,000', 1000),
    payout('boundary: the ₹15 lakh joint-account cap', JOINT, { joint: true }),
    payout('very large: ₹20 lakh in a joint account is kept to ₹15 lakh', 2000000, { joint: true }),
    {
        // Above the cap the figures use ₹9 lakh; the person is told so under the field they typed in,
        // not only inside the closed "Decision Analytics" section.
        ...payout('very large: ₹12 lakh in a single account is kept to ₹9 lakh, with a message', 1200000),
        see: ['Gross Monthly Income', 'Max: ₹9L', `The figures use ${inr(SINGLE)}.`],
    },
    {
        tool: TOOL, route: ROUTE, name: 'tracker: started 16 May 2026, six payouts received',
        steps: [{ set: ['Total Investment', 450000] }, { date: ['Investment Start Date', '2026-05-16'] }],
        expect: [
            { label: 'Monthly Income', value: 450000 * R / 1200 },
            { label: 'Interest earned so far', value: 6 * Math.round(450000 * R / 1200), tol: 1 },
            { label: 'Months Left', value: 54 },
        ],
        expectText: [{ label: 'Maturity date', text: '16 May 2031' }],
    },
    {
        // Started 20 Oct 2026: the first payout is due on 20 Nov 2026, after today (16 Nov 2026).
        // Before the fix: "Interest earned so far ₹2,775", "Months Left 59".
        tool: TOOL, route: ROUTE, name: 'tracker: started 20 Oct 2026, no payout received yet',
        steps: [{ set: ['Total Investment', 450000] }, { date: ['Investment Start Date', '2026-10-20'] }],
        expect: [{ label: 'Interest earned so far', value: 0 }, { label: 'Months Left', value: 60 }],
    },
    {
        // The reinvestment box says "Postal RD Rate": its starting value is the notified 5-year RD rate
        // (6.7% in Q3 2026-27), not the PPF rate (7.1%).
        tool: TOOL, route: ROUTE, name: 'reinvest in RD: starts at the notified RD rate',
        steps: [{ tap: 'Decision Analytics' }],
        expect: [{ label: 'Postal RD Rate', value: RATES.rd5y }],
    },
    {
        // Next to the person's own "Total Annual Income" field, the MIS interest is not called "Gross Annual Income".
        tool: TOOL, route: ROUTE, name: 'tax box: the MIS interest is not called "Gross Annual Income"',
        steps: [{ tap: 'Decision Analytics' }],
        see: ['Total Annual Income', 'MIS interest per year'],
        notSee: ['Gross Annual Income'],
        expect: [{ label: 'MIS interest per year', value: 450000 * R / 100 }],
    },
    {
        // W2-52: like with like. With no income besides this (no tax), ₹4.5 lakh in MIS pays ₹2,775 a month,
        // ₹1,66,500 in 5 years; an FD at 7% that also pays every month pays 4,50,000 × 7% × 5 = ₹1,57,500.
        // Before the fix the FD was compounded quarterly (₹1,87,..): a lower rate looked better.
        tool: TOOL, route: ROUTE, name: 'FD comparison: both pay interest out every month',
        steps: [{ set: ['Total Investment', 450000] }, { tap: 'Decision Analytics' }, { set: ['Total Annual Income', 0] }, { set: ['Your FD rate to compare', 7] }],
        see: ['pays its interest every month'],
        expect: [
            { label: 'MIS Post-Tax Interest', value: 450000 * R / 100 * 5 },
            { label: 'FD Post-Tax Interest', value: 450000 * 0.07 * 5 },
        ],
    },
    {
        // A blank amount goes back to the ₹1,000 minimum: no NaN in Decision Analytics.
        tool: TOOL, route: ROUTE, name: 'zero/blank investment: no NaN in Decision Analytics',
        steps: [{ set: ['Total Investment', ''] }, { tap: 'Decision Analytics' }],
        see: ['Post-Tax Effective Yield'],
        fields: { 'Total Investment': 1000 },
        expect: [{ label: 'Gross Monthly Income', value: 1000 * R / 1200 }],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-pomis-1`, name: 'a saved item reopens with its inputs (joint account), also after a refresh',
        seed: { saved: [{ id: 'qa-pomis-1', calculatorId: 'pomis', calculatorType: 'Post Office MIS', inputValues: { investment: 1200000, rate: 7.4, isJoint: true, userIncome: 800000, taxRegime: 'new', inflation: 5, reinvestRate: 6.7, fdRate: 7 }, resultValues: { primary: 7400 }, timestamp: 1 }] },
        steps: [{ tap: 'Decision Analytics' }],
        see: ['Max: ₹15L'],
        fields: { 'Total Investment': 1200000, 'Interest Rate (% p.a.)': 7.4 },
        expect: [{ label: 'Gross Monthly Income', value: 1200000 * 7.4 / 1200 }],
        reload: true,
    },
];
