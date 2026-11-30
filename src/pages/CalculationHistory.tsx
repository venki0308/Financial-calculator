import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import RemoveSavedSheet from '../components/RemoveSavedSheet';
import { ArrowLeft, ChevronRight, Clock, Trash2 } from 'lucide-react';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { calcById, calcForSavedType } from '../data/calculatorList';
import { modeLabelKey } from '../data/calculatorModes';
import { formatINR } from '../utils/calculations';
import { useTranslation } from 'react-i18next';
import { calcNameKey } from '../utils/appUiCalcName';
import { formatDateUI, uiLocale } from '../utils/uiLocale';

function getPrimaryValue(resultValues: any): number {
    if (typeof resultValues === 'number') return resultValues;
    if (!resultValues || typeof resultValues !== 'object') return 0;
    const rv = resultValues as Record<string, any>;
    // The stored headline is the headline, also when it is ₹0 (an SWP that ends at ₹0) or below 0 (a loss).
    if (typeof rv.primary === 'number' && Number.isFinite(rv.primary)) return rv.primary;
    for (const key of ['primary', 'emi', 'maturity', 'totalPayment', 'totalAmount', 'futureValue', 'corpus', 'totalValue', 'total', 'netPay', 'totalSalary', 'taxPayable']) {
        if (typeof rv[key] === 'number' && rv[key] > 0) return rv[key];
    }
    const firstNum = Object.values(rv).find((v) => typeof v === 'number' && v > 0);
    return (firstNum as number) || 0;
}

export default function CalculationHistory() {
    const navigate = useNavigate();
    const { history, removeHistory, clearHistory } = useCalculatorStore();
    const { t } = useTranslation();
    // Clearing all history asks first (CLAUDE.md: a control that deletes saved data asks; Cancel keeps it).
    const [askClear, setAskClear] = useState(false);

    return (
        <div className="min-h-dvh bg-background pb-10 animate-fade-in" style={{ maxWidth: 428, margin: '0 auto' }}>
            <div className="sticky top-0 z-10 bg-background  px-4 pt-14 pb-4 border-b border-border">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                            <ArrowLeft size={18} className="text-muted-foreground" />
                        </button>
                        <h1 className="text-lg font-bold text-foreground">{t('profile.history', 'History')}</h1>
                    </div>
                    {history.length > 0 && (
                        <button onClick={() => setAskClear(true)} aria-label={t('appUi.clearHistory')} className="p-2 text-red-400">
                            <Trash2 size={18} />
                        </button>
                    )}
                </div>
            </div>

            <div className="px-4 mt-6">
                {history.length === 0 ? (
                    <div className="text-center py-20">
                        <Clock size={48} className="text-muted-foreground mx-auto mb-4" />
                        <p className="text-muted-foreground text-sm">{t('appUi.noRecentHistory', 'No recent history')}</p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {history.map((item) => {
                            const primaryValue = getPrimaryValue(item.resultValues);
                            // The calculator that produced this entry (by its fixed id; older entries by name):
                            // tapping the row opens it with this entry's inputs (?saved=<id>, useSavedPrefill).
                            const tool = calcById(item.calculatorId) ?? calcForSavedType(item.calculatorType);
                            const nameKey = tool?.nameKey ?? calcNameKey(item.calculatorType);
                            const modeKey = modeLabelKey(item);
                            const body = (
                                <>
                                    <h3 className="text-foreground font-bold text-sm break-words mb-1" data-saved-title>
                                        {nameKey ? t(nameKey as any, item.calculatorType) : item.calculatorType}
                                        {tool && <ChevronRight size={14} className="inline-block align-[-2px] ml-1 text-muted-foreground" />}
                                    </h3>
                                    {modeKey && <p className="text-xs text-muted-foreground mb-1 break-words" data-saved-mode>{t(modeKey as any)}</p>}
                                    {item.labels?.primary && <p className="text-[11px] text-muted-foreground break-words" data-saved-primary-label>{t(item.labels.primary as any)}</p>}
                                    <p className="text-lg font-bold text-brand-blue break-words" data-saved-headline>{item.primaryFormat === 'pct' ? `${Number(primaryValue).toFixed(2)}%` : item.primaryFormat === 'number' ? Number(primaryValue).toLocaleString('en-IN') : formatINR(primaryValue)}</p>
                                    <p className="text-[10px] text-muted-foreground mt-1">{formatDateUI(item.timestamp, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                                </>
                            );
                            return (
                                <div key={item.id} data-saved-id={item.id} className="p-4 rounded-2xl bg-card border border-border flex justify-between items-start gap-2">
                                    {tool ? (
                                        <button type="button" onClick={() => navigate(`${tool.path}?saved=${encodeURIComponent(item.id)}`)} data-open-calculator={tool.path} className="flex-1 min-w-0 text-left">{body}</button>
                                    ) : (
                                        <div className="flex-1 min-w-0">{body}</div>
                                    )}
                                    <div className="flex items-center gap-2 shrink-0">
                                        <span className="text-[10px] text-muted-foreground">{new Date(item.timestamp).toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit' })}</span>
                                        <button onClick={() => removeHistory(item.id)} aria-label={t('common.delete')} className="p-1 text-red-400 hover:text-red-500">
                                            <Trash2 size={13} />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
            <RemoveSavedSheet open={askClear} question={t('saved.clearHistoryQuestion')}
                name={t('saved.historyCount', { count: history.length })}
                onConfirm={() => { clearHistory(); setAskClear(false); }} onCancel={() => setAskClear(false)} />
        </div>
    );
}
