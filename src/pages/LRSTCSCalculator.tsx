import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, BrainCircuit, Globe, Info } from 'lucide-react';
import { formatINR, computeLrsTcs, LRS_TCS_THRESHOLD, type LrsPurpose } from '../utils/calculations';
import NumberInput from '../components/NumberInput';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { useHistoryTracker } from '../hooks/useHistoryTracker';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

const fmtINR = (v: number) => formatINR(Math.round(v));

const PURPOSES: { id: LrsPurpose; key: string }[] = [
    { id: 'eduLoan', key: 'lrs.pEduLoan' },
    { id: 'eduMedical', key: 'lrs.pEduMedical' },
    { id: 'tour', key: 'lrs.pTour' },
    { id: 'other', key: 'lrs.pOther' },
];

export default function LRSTCSCalculator() {
    const { t } = useTranslation();
    const navigate = useNavigate();

    const [purpose, setPurpose] = useState<LrsPurpose>('eduMedical');
    const [amount, setAmount] = useState(1500000);
    const [already, setAlready] = useState(0);

    const r = useMemo(() => computeLrsTcs(purpose, amount, already), [purpose, amount, already]);
    // Every input of the purpose picked (the purpose is the mode): stored with the history entry and put back
    // when it is reopened (?saved=<id>). Tour packages and loan-funded education have no earlier-remittance field.
    const usesThreshold = purpose !== 'tour' && purpose !== 'eduLoan';
    const savedInputs = useMemo<Record<string, unknown>>(() => ({ mode: purpose, amount, ...(usesThreshold ? { already } : {}) }), [purpose, amount, already, usesThreshold]);
    useSavedPrefill('lrs-tcs', (v) => {
        // Entries from before 29 Nov 2026 stored the purpose as "purpose".
        const p = PURPOSES.find((x) => x.id === (v.mode ?? v.purpose))?.id;
        if (p) setPurpose(p);
        setAmount(savedNumber(v.amount, amount));
        setAlready(savedNumber(v.already, 0));
    });
    useHistoryTracker('LRS TCS', savedInputs, { totalOutflow: r.totalOutflow }, r.tcs, {
        calculatorId: 'lrs-tcs',
        labels: { amount: 'lrs.amount', already: 'lrs.already', totalOutflow: 'lrs.totalOutflow' },
    });

    // Why there is no TCS: for education paid from a loan it is the loan (s.394(4)(b) of the Income-tax Act
    // 2025), not the ₹10 lakh threshold, which that remittance does not use at all.
    const insight = r.tcs === 0
        ? (purpose === 'eduLoan' ? t('lrs.insightNoTcsLoan') : t('lrs.insightNoTcs'))
        : (r.taxableAmount < amount ? t('lrs.insightSplit', { amount: fmtINR(r.taxableAmount) }) : t('lrs.creditNote'));

    return (
        <div className="px-5 pt-14 pb-28 animate-fade-in max-w-md mx-auto">
            <div className="flex items-center gap-3 mb-6">
                <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border text-foreground"><ArrowLeft size={18} /></button>
                <div>
                    <h1 className="text-lg font-bold text-foreground leading-tight">{t('lrs.title')}</h1>
                    <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">{t('lrs.subtitle')}</p>
                </div>
            </div>

            <div className="space-y-5">
                <div>
                    <label className="text-muted-foreground text-[10px] uppercase font-bold mb-1.5 block">{t('lrs.purpose')}</label>
                    <div className="grid grid-cols-2 gap-2">
                        {PURPOSES.map(p => (
                            <button key={p.id} onClick={() => setPurpose(p.id)}
                                className={`py-2.5 px-2 rounded-xl text-xs font-bold border transition-all leading-tight ${purpose === p.id ? 'bg-primary text-primary-foreground border-primary shadow-sm' : 'bg-card border-border text-foreground'}`}>
                                {t(p.key)}
                            </button>
                        ))}
                    </div>
                </div>

                <NumberInput label={t('lrs.amount')} value={amount} onChange={setAmount} min={0} max={250000000} prefix="₹" step={10000} />
                {usesThreshold && (
                    <NumberInput label={t('lrs.already')} value={already} onChange={setAlready} min={0} max={250000000} prefix="₹" step={10000} helperText={t('lrs.thresholdLeft') + ': ' + fmtINR(r.thresholdLeft)} />
                )}

                {/* Results */}
                <div className={`rounded-[24px] overflow-hidden border p-6 ${r.tcs > 0 ? 'bg-gradient-to-br from-amber-500/20 to-orange-500/10 border-amber-500/30' : 'bg-gradient-to-br from-brand-green/20 to-emerald-500/10 border-brand-green/30'}`}>
                    {/* On the tinted card the muted grey falls under 4.5:1 in the light theme: foreground at 70% instead. */}
                    <p className="text-foreground/70 text-[11px] font-bold uppercase tracking-wider mb-1">{t('lrs.tcs')}</p>
                    <p className={`font-black text-4xl tracking-tight mb-1 break-words ${r.tcs > 0 ? 'text-amber-600' : 'text-brand-green'}`}>{fmtINR(r.tcs)}</p>
                    <p className="text-[10px] text-foreground/70 mb-4">{t('lrs.rateApplied')}: {r.rate}%</p>
                    {/* Two tiles side by side while both amounts fit; one under the other at a large font size. */}
                    <div className="flex flex-wrap gap-3">
                        <div className="flex-1 basis-[calc(50%-0.375rem)] bg-background/50 p-3 rounded-xl border border-border/50">
                            {/* A tour package has no threshold: TCS applies to the whole amount. */}
                            <p className="text-foreground/70 text-[10px] uppercase font-bold break-words">{usesThreshold ? t('lrs.taxablePortion') : t('lrs.amountTcsAppliesTo')}</p>
                            <p className="text-foreground font-bold text-lg">{fmtINR(r.taxableAmount)}</p>
                        </div>
                        <div className="flex-1 basis-[calc(50%-0.375rem)] bg-background/50 p-3 rounded-xl border border-border/50">
                            <p className="text-foreground/70 text-[10px] uppercase font-bold break-words">{t('lrs.totalOutflow')}</p>
                            <p className="text-foreground font-bold text-lg">{fmtINR(r.totalOutflow)}</p>
                        </div>
                    </div>
                </div>

                <div className="p-4 rounded-xl border bg-primary/10 border-primary/30 flex items-start gap-3">
                    <BrainCircuit size={18} className="shrink-0 mt-0.5 text-primary" />
                    <p className="text-[11px] text-foreground/80 leading-relaxed font-medium">{insight}</p>
                </div>

                {/* Rules card */}
                <div className="rounded-2xl border border-border bg-card p-4 space-y-2">
                    <div className="flex items-center gap-2 mb-1">
                        <div className="p-1 bg-blue-500/10 rounded text-blue-500"><Globe size={14} /></div>
                        <span className="text-foreground font-bold text-sm">{t('lrs.rulesTitle')}</span>
                    </div>
                    {[t('lrs.ruleEduLoan'), t('lrs.ruleEduMedical'), t('lrs.ruleTour'), t('lrs.ruleOther')].map((line, i) => (
                        <div key={i} className="flex gap-2 text-xs leading-snug">
                            <span className="shrink-0 w-4 h-4 rounded-full bg-brand-green/20 text-brand-green flex items-center justify-center font-bold text-[10px] mt-0.5">✓</span>
                            <span className="text-foreground/90">{line}</span>
                        </div>
                    ))}
                    <div className="flex gap-2 text-[10px] text-muted-foreground leading-snug pt-2 border-t border-border/50">
                        <Info size={12} className="shrink-0 mt-0.5" />
                        <span>{t('lrs.limitNote', { threshold: fmtINR(LRS_TCS_THRESHOLD) })}</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground leading-snug">{t('lrs.creditNote')}</p>
                </div>
            </div>

            <DisclaimerComponent module="tax" />
        </div>
    );
}
