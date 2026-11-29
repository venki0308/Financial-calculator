/**
 * /term-insurance-cover — primary query "how much term insurance do i need" (SEO_PLAN.md §5e).
 * Figures: the app's life cover need (math-planning.lifeCover, copied from src/pages/InsuranceCalculator.tsx,
 * Life tab, owner decision 29 Nov 2026): ONE figure, 15 × income + loans + ₹25 lakh for each child who still
 * needs school or college fees + one year of income; income × 15 and × 20 appear only as "quick rules of thumb".
 * No premiums anywhere (the app shows none). Rules: IRDAI Master Circular on Protection of Policyholders'
 * Interests 2024; GST exemption: Department of Financial Services (seo/research/verified-facts-planning.md).
 */
import { CHILD_EDUCATION, lifeCover } from '../math-planning';
import { amt, inr } from '../fmt';
import { DataTable, Rules, Scenarios, Section } from '../ui';
import type { FeatureDef } from '../types';

const IRDAI_PP = { label: 'IRDAI Master Circular on Protection of Policyholders’ Interests, 2024', url: 'https://irdai.gov.in/documents/37343/365525/%E0%A4%AA%E0%A4%BE%E0%A4%B2%E0%A4%BF%E0%A4%B8%E0%A5%80%E0%A4%A7%E0%A4%BE%E0%A4%B0%E0%A4%95%E0%A5%8B%E0%A4%82+%E0%A4%95%E0%A5%87+%E0%A4%B9%E0%A4%BF%E0%A4%A4%E0%A5%8B%E0%A4%82+%E0%A4%95%E0%A5%87+%E0%A4%B8%E0%A4%82%E0%A4%B0%E0%A4%95%E0%A5%8D%E0%A4%B7%E0%A4%A3+%E0%A4%B8%E0%A4%82%E0%A4%AC%E0%A4%82%E0%A4%A7%E0%A5%80+%E0%A4%AE%E0%A4%BE%E0%A4%B8%E0%A5%8D%E0%A4%9F%E0%A4%B0+%E0%A4%AA%E0%A4%B0%E0%A4%BF%E0%A4%AA%E0%A4%A4%E0%A5%8D%E0%A4%B0,+2024+_+Master+Circular+on+Protection+of+Policyholders\'+interests+2024.pdf/2bc6a186-5c96-461b-2946-89945b9d488c?version=5.1&t=1737118636654&download=true' };
const DFS_GST = { label: 'Dept. of Financial Services: GST exemption on individual life and health policies', url: 'https://financialservices.gov.in/exemption-gst-all-individual-life-insurance-and-health-insurance-policies' };

const INCOME = 1200000, KIDS = 2;
const c = lifeCover(INCOME, 0, KIDS);
const ONE_CRORE = 10000000;
/** The need grows by the same amount for every rupee of income (15 years + 1 year), so ₹1 crore matches it at this income. */
const perRupee = lifeCover(1, 0, 0).total;
const incomeFor1Cr = (kids: number) => (ONE_CRORE - lifeCover(0, 0, kids).total) / perRupee;
/** The cover someone already has, for the "less than the need" example (the app's chosen-cover check). */
const HAVE = ONE_CRORE;

function Body() {
    const incomes = [500000, 800000, 1000000, 1500000, 2000000, 3000000];
    const loanCase = lifeCover(1500000, 4000000, 1);
    const single = lifeCover(900000, 0, 0);
    const family = lifeCover(1800000, 6000000, 3);
    return (
        <>
            <Section title="How the app adds up the cover you need">
                <p>The FinCalix insurance calculator gives one figure, the life cover you need. It is the total of four parts, so you can see what each rupee of cover is for. Here is a {amt(INCOME)} yearly income with {KIDS} children who still need school or college fees and no loans:</p>
                <ol className="steps">
                    <li>Fifteen years of income for the family: {inr(INCOME)} × 15 = {inr(c.incomeReplace)}.</li>
                    <li>Every loan you still owe, in full, so the family does not have to keep paying the EMIs: none here, so {inr(c.loanCover)}.</li>
                    <li>School and college fees: {amt(CHILD_EDUCATION)} for each child who still needs them, {KIDS} × {amt(CHILD_EDUCATION)} = {inr(c.childEducation)}.</li>
                    <li>One more year of income as an emergency fund: {inr(c.emergencyFund)}.</li>
                    <li>Life cover you need: {inr(c.incomeReplace)} + {inr(c.loanCover)} + {inr(c.childEducation)} + {inr(c.emergencyFund)} = {inr(c.total)}, about {amt(c.total)}.</li>
                </ol>
                <p>Under that figure the app also shows two quick rules of thumb: yearly income × 15 ({amt(c.rule15)} here) and × 20 ({amt(c.rule20)}). They are a fast first look. They leave out your loans and your children’s fees, so the total above is the number to plan with.</p>
                <p>Financial planners sometimes talk of “human life value”: the earnings your family would lose, less what you spend on yourself, brought back to today’s money. Counting fifteen years of income is a simple stand-in for that idea.</p>
            </Section>

            <Section title="Cover you need, income by income">
                <DataTable
                    caption={`${KIDS} children who still need school or college fees, no loans`}
                    head={['Yearly income', 'Life cover you need', 'Quick rule: income × 15', 'Quick rule: income × 20']}
                    rows={incomes.map((i) => { const x = lifeCover(i, 0, KIDS); return [inr(i), amt(x.total), amt(x.rule15), amt(x.rule20)]; })}
                    note={`Life cover you need = 15 × income + loans + ${amt(CHILD_EDUCATION)} per child who still needs fees + one year of income. The two rules of thumb are shown only as a quick check.`}
                />
            </Section>

            <Section title="What children and a loan add">
                <DataTable
                    caption={`Income ${amt(1500000)} with a ${amt(4000000)} home loan`}
                    head={['Children who still need fees', '15 years of income', 'Loans', 'School and college fees', 'One year of income', 'Life cover you need']}
                    rows={[0, 1, 2, 3, 4].map((k) => { const x = lifeCover(1500000, 4000000, k); return [k === 0 ? 'None' : String(k), amt(x.incomeReplace), amt(x.loanCover), amt(x.childEducation), amt(x.emergencyFund), amt(x.total)]; })}
                    note="The app lets you pick up to 4 children. A child who has finished studying is not counted."
                />
            </Section>

            <Section title="Examples with real numbers">
                <Scenarios items={[
                    { title: `${amt(1500000)} income, a ${amt(4000000)} home loan and one child in school`, body: <>The parts are {amt(loanCase.incomeReplace)} of income, the {amt(loanCase.loanCover)} loan, {amt(loanCase.childEducation)} for the child and {amt(loanCase.emergencyFund)} for emergencies: {amt(loanCase.total)} in all. The quick rule of 15 × income, {amt(loanCase.rule15)}, would leave the loan unpaid.</> },
                    { title: `Single, ${amt(900000)} income, no children, no loans`, body: <>Only income and the emergency year count: {amt(single.incomeReplace)} + {amt(single.emergencyFund)} = {amt(single.total)}.</> },
                    { title: `Three children still studying, ${amt(1800000)} income, ${amt(6000000)} of loans`, body: <>Fees alone add {amt(family.childEducation)}, and the loans add {amt(family.loanCover)}. The need comes to {amt(family.total)}, well above the {amt(family.rule20)} of the 20 × income rule.</> },
                    { title: `You already have ${amt(HAVE)} of cover`, body: <>Pick it in the app as the cover you have and it compares it with the need. For the {amt(INCOME)} income and {KIDS} children above, the cover you chose is {amt(c.total - HAVE)} less than the need of {amt(c.total)}.</> },
                ]} />
            </Section>

            <Section title="Is ₹1 crore of term insurance enough?">
                <p>
                    With no loans and no child still studying, ₹1 crore equals the need at a yearly income of {inr(incomeFor1Cr(0))}. With one child who
                    still needs fees, that income drops to {inr(incomeFor1Cr(1))}, and with two it is {inr(incomeFor1Cr(2))}. Earn more than that, or owe
                    money on a loan, and ₹1 crore is less than the need the app works out.
                </p>
            </Section>

            <Rules checked="2026-11-17" items={[
                { text: 'Since 22 September 2025 individual life insurance policies, including term plans, carry no GST (earlier 18%). Group policies bought by an employer still carry 18%.', source: DFS_GST },
                { text: 'Free-look period: 30 days from receiving a life policy with a term of a year or more. You can return it for any reason and get the premium back, less proportionate risk premium, medical-test and stamp-duty costs, within 7 days.', source: IRDAI_PP },
                { text: 'Grace period for premiums: 15 days for monthly payment, 30 days for quarterly, half-yearly or yearly; the cover continues during it.', source: IRDAI_PP },
                { text: 'Death claims must be settled within 15 days of intimation, or 45 days if the claim needs investigation; a late settlement earns interest at bank rate plus 2%.', source: IRDAI_PP },
                { text: 'After three years from the policy (or revival or rider) date, a life policy cannot be contested on any ground.', source: IRDAI_PP },
            ]} />
        </>
    );
}

export const termInsuranceCover: FeatureDef = {
    slug: 'term-insurance-cover',
    title: 'How Much Term Insurance Do I Need? Cover Calculator',
    description: 'The life cover your family needs: 15 years of income, your loans, a fixed amount per child still in school or college, and one year of income.',
    h1: 'How much term insurance do I need?',
    crumb: 'Term insurance cover',
    category: 'goals',
    updated: '2026-11-30',
    analyticsTitle: 'Website - Term Insurance Cover',
    eyebrow: 'Life insurance · policy rules checked 17 Nov 2026',
    answer: (
        <>
            <p>For a {amt(INCOME)} yearly income, {KIDS} children who still need school or college fees and no loans, the FinCalix calculator puts the life cover you need at {amt(c.total)}: fifteen years of income, {amt(CHILD_EDUCATION)} for each child and one more year of income.</p>
            <p>Add every loan you still owe on top. Individual term policies have carried no GST since 22 September 2025, and you get 30 days to return a new policy for any reason.</p>
        </>
    ),
    sources: [IRDAI_PP, DFS_GST],
    calc: { key: 'term-insurance-cover', props: { income: INCOME, kids: KIDS, loans: 0 } },
    Body,
    faqs: [
        { q: 'How much term insurance do I need?', a: `Add fifteen years of your income, every loan you owe, ${amt(CHILD_EDUCATION)} for each child who still needs school or college fees, and one more year of income. For ${amt(INCOME)} of income, ${KIDS} such children and no loans, that is ${amt(c.total)}.` },
        { q: 'Is 1 crore term insurance enough?', a: `Only for a modest income. With no loans and no child still studying it matches the need at ${inr(incomeFor1Cr(0))} a year; one child who still needs fees brings that down to ${inr(incomeFor1Cr(1))}.` },
        { q: 'What are the quick rules of thumb for life cover?', a: `Yearly income × 15 and × 20, for example ${amt(c.rule15)} and ${amt(c.rule20)} on ${amt(INCOME)}. The app shows them under the cover you need as a quick check, because they leave out loans and children’s fees.` },
        { q: 'Should loans be added to term cover?', a: 'Yes, in full, unless a loan has its own insurance that pays it off. Otherwise the family has to keep paying the EMIs out of the claim money.' },
        { q: 'Is there GST on term insurance premiums?', a: 'No, not on individual policies since 22 September 2025, when the rate went from 18% to zero. Group policies taken by an employer still carry 18%.' },
        { q: 'How long does a term insurance claim take?', a: 'A death claim must be settled within 15 days of intimation, or 45 days if it needs investigation. A late settlement earns interest at bank rate plus 2%.' },
        { q: 'Can I cancel a term policy after buying it?', a: 'Yes, within the 30-day free-look period, for any reason. The premium comes back within 7 days, less proportionate risk premium and medical and stamp-duty costs.' },
    ],
    related: [
        { href: '/health-insurance-claim-settlement-ratio', label: 'Health insurance claim settlement ratio', note: 'What the official health claim figures show' },
        { href: '/financial-planning', label: 'Financial planning calculator', note: 'Emergency fund, EMI limit and goals' },
        { href: '/home-loan', label: 'Home loan EMI calculator', note: 'The loan your cover should repay' },
        { href: '/goal-planner', label: 'Child education planner', note: 'Plan the fees themselves' },
    ],
    disclaimer: { text: 'The cover figure follows the breakdown in the FinCalix app. It is a guide, not advice, a quote or an offer of insurance, and FinCalix shows no premiums. Whether a policy is offered, and at what price, is up to each life insurer. FinCalix is not an insurer, broker or IRDAI-registered intermediary; read the policy wording before you buy.' },
};
