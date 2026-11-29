/**
 * /cibil-score calculator: the band the app gives a score you enter (getCibilTier, src/data/cibilData.ts)
 * and the app's "What usually moves a score" list for the card usage you type (math-credit.scoreMoves,
 * copied from src/pages/CibilScoreCalculator.tsx). Direction only: no predicted score, no points.
 * It does not fetch or estimate a bureau score.
 */
import { useState } from 'react';
import { Field } from '../../../Field';
import { Shell } from '../Shell';
import { getCibilTier } from '../../../../data/cibilData';
import { SCORE_DIR_TEXT, scoreMoves } from '../../math-credit';

export default function CibilScoreCalc(p: Record<string, unknown>) {
    const [score, setScore] = useState(Number(p.score ?? 720));
    const [usage, setUsage] = useState(Number(p.usage ?? 45));
    const tier = getCibilTier(score);
    const moves = scoreMoves(usage);
    return (
        <Shell campaign={String(p.campaign)} eyebrow="What usually moves a score"
            inputs={<>
                <Field label="Score on your credit report" value={score} min={300} max={900} step={1} onChange={(v) => setScore(Math.min(900, Math.max(300, Math.round(v))))}
                    hint="Type the score from your free credit report. FinCalix does not fetch or verify scores." />
                <Field label="How much of your card limit you use now" suffix="%" value={usage} min={0} max={100} step={1} onChange={(v) => setUsage(Math.min(100, Math.max(0, Math.round(v))))}
                    hint="Type it to see how your card usage moves your score." />
            </>}
            label="Band in the FinCalix app"
            figure={tier.label}
            words={`${tier.range} on the 300 to 900 scale`}
            rows={moves.map((m) => ({ label: m.action, value: SCORE_DIR_TEXT[m.dir], tone: m.dir === 'hurts' ? 'warn' as const : undefined }))}
            note="Only CIBIL can tell you your actual score. This list shows the direction an action usually moves a score, with no points and no forecast. Lenders decide using your full report and their own policy." />
    );
}
