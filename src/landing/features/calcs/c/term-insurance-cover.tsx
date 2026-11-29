/** /term-insurance-cover calculator: the app's "Life cover you need" (src/pages/InsuranceCalculator.tsx, Life tab, via math-planning.lifeCover). */
import { useState } from 'react';
import { Field } from '../../../Field';
import { Shell, inr } from '../Shell';
import { CHILD_EDUCATION, lifeCover } from '../../math-planning';

export default function TermInsuranceCoverCalc(p: Record<string, unknown>) {
    const [income, setIncome] = useState(Number(p.income ?? 1200000));
    const [kids, setKids] = useState(Number(p.kids ?? 2));
    const [loans, setLoans] = useState(Number(p.loans ?? 0));
    const c = lifeCover(income, loans, kids);
    return (
        <Shell campaign={String(p.campaign)} eyebrow="Life cover from income, loans and children's fees"
            inputs={<>
                <Field label="Yearly income" money prefix="₹" value={income} min={100000} max={10000000} step={50000} onChange={setIncome} />
                <Field label="Children who still need school or college fees" value={kids} min={0} max={4} step={1} onChange={(v) => setKids(Math.min(4, Math.max(0, Math.round(v))))} />
                <Field label="Loans you still owe" money prefix="₹" value={loans} min={0} max={20000000} step={50000} hint="Home, car, personal and other loans together." onChange={setLoans} />
            </>}
            label="Life cover you need"
            figure={inr(c.total)}
            words="15 years of income + loans + children's fees + 1 year of income"
            rows={[
                { label: '15 years of income', value: inr(c.incomeReplace) },
                { label: 'Loans', value: inr(c.loanCover) },
                { label: `School and college fees (${kids} × ${inr(CHILD_EDUCATION)})`, value: inr(c.childEducation) },
                { label: 'One year of income', value: inr(c.emergencyFund) },
                { label: 'Quick rules of thumb: income × 15 / × 20', value: `${inr(c.rule15)} / ${inr(c.rule20)}` },
            ]}
            note="Same breakdown as the app's insurance calculator. FinCalix shows no premiums: each insurer sets its own price." />
    );
}
