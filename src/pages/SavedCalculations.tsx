import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bookmark, ChevronDown, ChevronUp, Trash2, Calculator } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useCalculatorStore, Calculation } from '../store/useCalculatorStore';
import { formatINR } from '../utils/calculations';
import { calcNameKey } from '../utils/appUiCalcName';
import { formatDateUI } from '../utils/uiLocale';
import { calcById, calcForSavedType, accentInk } from '../data/calculatorList';
import { modeLabelKey } from '../data/calculatorModes';
import { useAppColors } from '../theme/useAppColors';
import RemoveSavedSheet from '../components/RemoveSavedSheet';

// The icon, colour, name and route of a saved calculation come from the calculator list, by the fixed
// tool id the entry carries (calcById; older entries without one: calcForSavedType), the same source as
// Home and the Calculators screen. The mode it was made in comes from src/data/calculatorModes.ts.
const defaultLabel = 'saved.calc.default';

// Format input/result labels nicely
const labelMap: Record<string, string> = {
    principal: 'saved.label.principal', rate: 'saved.label.rate', years: 'saved.label.years', months: 'saved.label.months',
    tenure: 'saved.label.tenure', monthly: 'saved.label.monthly', annual: 'saved.label.annual', amount: 'saved.label.amount',
    emi: 'saved.label.emi', totalInterest: 'saved.label.totalInterest', totalPayment: 'saved.label.totalPayment',
    futureValue: 'saved.label.futureValue', invested: 'saved.label.invested', wealthGained: 'saved.label.wealthGained',
    maturity: 'saved.label.maturity', interest: 'saved.label.interest', corpus: 'saved.label.corpus',
    monthlyPension: 'saved.label.monthlyPension', lumpsum: 'saved.label.lumpsum', annuity: 'saved.label.annuity',
    primary: 'saved.label.primary', compounding: 'saved.label.compounding', retireAge: 'saved.label.retireAge',
    age: 'saved.label.age', annuityPct: 'saved.label.annuityPct', childAge: 'saved.label.childAge',
    price: 'saved.label.price', variable: 'saved.label.variable', fixed: 'saved.label.fixed',
    stepUp: 'saved.label.stepUp', goalTarget: 'saved.label.goalTarget', loanType: 'saved.label.loanType',
    method: 'saved.label.method', tenureUnit: 'saved.label.tenureUnit',
    items: 'saved.label.items', invoiceIsIGST: 'saved.label.invoiceIsIGST', stdAmount: 'saved.label.stdAmount', stdRate: 'saved.label.stdRate',
    stdDirection: 'saved.label.stdDirection', isIGST: 'saved.label.isIGST', costPrice: 'saved.label.costPrice',
    sellingPrice: 'saved.label.sellingPrice', profitGstRate: 'saved.label.profitGstRate', purchaseGst: 'saved.label.purchaseGst',
    salesGst: 'saved.label.salesGst', carPrice: 'saved.label.carPrice', discount: 'saved.label.discount', downPayment: 'saved.label.downPayment',
    interestRate: 'saved.label.interestRate',
    basic: 'epf.basicSalary', hike: 'epf.annualSalaryHike', days: 'od.days', effectiveCost: 'od.effectiveCost',
};
const UNIT_BY_KEY: Record<string, 'pct' | 'number'> = { hike: 'pct', effectiveCost: 'pct', days: 'number' };

// Stored names that are never rupees: a count of months, years or units is a plain number, a rate is a percentage.
const PLAIN_KEY = /(months?|years?|days?|age|units|count|tenure|period|quantity)$/i;
const PCT_KEY = /(pct|percent|rate|cagr|yield)$/i;
const METHOD_VALUE: Record<string, string> = { reducing: 'emi.reducingBalance', flat: 'emi.flatRate' };

function formatValue(key: string, val: any, t: (key: string) => string, unit?: 'inr' | 'pct' | 'number'): string {
    if (val === undefined || val === null) return '—';
    if (typeof val === 'boolean') return val ? t('saved.yes') : t('saved.no');
    if (typeof val === 'number' && unit === 'pct') return `${val.toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;
    if (typeof val === 'number' && unit === 'number') return val.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    if (typeof val === 'number' && unit === 'inr') return formatINR(val);
    if (key === 'method' && typeof val === 'string' && METHOD_VALUE[val]) return t(METHOD_VALUE[val]);
    if (typeof val === 'string') return val;
    if (Array.isArray(val)) {
        // Handle arrays of objects (e.g., invoice items)
        if (val.length > 0 && typeof val[0] === 'object') {
            return val.map((item: any) => item.name || item.label || JSON.stringify(item)).join(', ');
        }
        return val.join(', ');
    }
    if (typeof val === 'object') {
        // Handle plain objects - show key fields
        const name = val.name || val.label || val.title;
        if (name) return String(name);
        return JSON.stringify(val);
    }
    if (key === 'rate' || key === 'annuityPct' || key === 'stepUp' || key === 'profitGstRate' || key === 'stdRate') return `${val}%`;
    // Percentages stored under a *Pct name (hikePct, variablePct, inHandPct …), an inflation rate, an offer's variable share.
    if (typeof val === 'number' && (/Pct$/.test(key) || key === 'inflation' || key === 'slabRate' || /^offer[AB]_variable$/.test(key))) return `${+val.toFixed(2)}%`;
    if (key === 'compounding') return val === 4 ? t('saved.quarterly') : val === 12 ? t('saved.monthly') : val === 1 ? t('saved.yearly') : `${val}x/yr`;
    if (key === 'years' || key === 'age' || key === 'retireAge' || key === 'childAge' || key === 'months' || key === 'tenure') return `${val}`;
    if (typeof val === 'number' && PCT_KEY.test(key)) return `${val.toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;
    if (typeof val === 'number' && PLAIN_KEY.test(key)) return val.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    if (typeof val === 'number' && val > 100) return formatINR(val);
    if (typeof val === 'number') return val.toLocaleString('en-IN');
    return String(val);
}

function SavedCard({ calc, onRemove }: { calc: Calculation; onRemove: () => void }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const c = useAppColors();
    const [expanded, setExpanded] = useState(false);
    // The calculator that saved this entry: its icon, colour, name and route.
    const tool = calcById(calc.calculatorId) ?? calcForSavedType(calc.calculatorType);
    const nameKey = tool?.nameKey ?? calcNameKey(calc.calculatorType);
    const title = nameKey ? t(nameKey as any) : t(defaultLabel);
    const modeKey = modeLabelKey(calc);
    const Icon = tool ? tool.icon : Calculator;
    const color = tool ? tool.color : c.textSecondary;
    // The card is a light tint of the calculator's colour; the icon and the amount use a shade of it that can be read on that tint.
    const ink = accentInk(color, c.isDark, 4.5, 0.2);
    const primaryValue = (() => {
        if (typeof calc.resultValues === 'number') return calc.resultValues;
        if (!calc.resultValues || typeof calc.resultValues !== 'object') return 0;
        const rv = calc.resultValues as Record<string, any>;
        // The stored headline is the headline, also when it is ₹0 (an SWP that ends at ₹0) or below 0 (a loss).
        if (typeof rv.primary === 'number' && Number.isFinite(rv.primary)) return rv.primary;
        // Try common result keys in priority order
        for (const key of ['primary', 'emi', 'maturity', 'totalPayment', 'totalAmount', 'futureValue', 'corpus', 'totalValue', 'total', 'netPay', 'totalSalary', 'taxPayable']) {
            if (typeof rv[key] === 'number' && rv[key] > 0) return rv[key];
        }
        // Fallback: first numeric value > 0
        const firstNum = Object.values(rv).find(v => typeof v === 'number' && v > 0);
        return firstNum || 0;
    })();

    // Inputs and results are listed only under a real label: the one the calculator stored for that
    // field (calc.labels, the same i18n key as on its screen) or a known shared one (labelMap). A stored
    // key without a label (an internal name such as "enableReminder") is not shown. The mode is shown
    // under the title in words, not as a stored code among the inputs.
    const labelFor = (k: string): string | undefined => calc.labels?.[k] ?? labelMap[k];
    const unitFor = (k: string) => calc.units?.[k] ?? UNIT_BY_KEY[k];
    const inputEntries = Object.entries(calc.inputValues || {}).filter(([k, v]) => v !== undefined && v !== null && k !== 'type' && k !== 'mode' && k !== 'name' && !!labelFor(k));
    const resultEntries = Object.entries(calc.resultValues || {}).filter(([k, v]) => k !== 'primary' && k !== 'amortization' && k !== 'schedule' && v !== undefined && v !== null && typeof v !== 'object' && !!labelFor(k));
    // The name the user gave the save, and what the headline figure is (labels.primary, e.g. "Monthly Income").
    const savedName = typeof calc.inputValues?.name === 'string' && calc.inputValues.name.trim() ? calc.inputValues.name.trim() : '';
    const primaryLabel = calc.labels?.primary;
    const headline = calc.primaryFormat === 'pct' ? `${Number(primaryValue).toFixed(2)}%`
        : calc.primaryFormat === 'number' ? Number(primaryValue).toLocaleString('en-IN')
        : formatINR(primaryValue);

    return (
        <motion.div layout data-saved-id={calc.id} className="rounded-2xl bg-card border border-border overflow-hidden" style={{ backgroundImage: `linear-gradient(135deg, ${color}14, ${color}08)` }}>
            <button onClick={() => setExpanded(!expanded)} className="w-full p-4 text-left">
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: `${color}20` }}>
                        <Icon size={20} style={{ color: ink }} />
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                            <h3 className="text-foreground font-bold text-sm min-w-0 break-words" data-saved-title>{title}</h3>
                            <div className="flex items-center gap-2 flex-shrink-0">
                                {expanded ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
                            </div>
                        </div>
                        {modeKey && <p className="text-xs text-muted-foreground mt-0.5 break-words" data-saved-mode>{t(modeKey as any)}</p>}
                        {savedName && <p className="text-xs text-foreground mt-0.5 break-words" data-saved-name>{savedName}</p>}
                        {primaryLabel && <p className="text-[11px] text-muted-foreground mt-1 break-words" data-saved-primary-label>{t(primaryLabel as any)}</p>}
                        <p className={`text-2xl font-black break-words ${primaryLabel ? '' : 'mt-1'}`} style={{ color: ink }} data-saved-headline>{headline}</p>
                        <p className="text-[10px] text-muted-foreground mt-1">{formatDateUI(calc.timestamp, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                </div>
            </button>

            <AnimatePresence>
                {expanded && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                        <div className="px-4 pb-4">
                            {/* Inputs Section */}
                            {inputEntries.length > 0 && (
                                <div className="mb-3">
                                    <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider mb-2">📥 {t('saved.inputs')}</p>
                                    <div className="grid grid-cols-2 gap-2">
                                        {inputEntries.map(([key, val]) => (
                                            <div key={key} className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800/50">
                                                <p className="text-[9px] text-muted-foreground uppercase font-bold">{t((labelFor(key) || key) as any)}</p>
                                                <p className="text-foreground font-bold text-xs mt-0.5">{formatValue(key, val, t, unitFor(key))}</p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Results Section */}
                            {resultEntries.length > 0 && (
                                <div className="mb-3">
                                    <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider mb-2">📊 {t('saved.results')}</p>
                                    <div className="grid grid-cols-2 gap-2">
                                        {resultEntries.map(([key, val]) => (
                                            <div key={key} className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800/50">
                                                <p className="text-[9px] text-muted-foreground uppercase font-bold">{t((labelFor(key) || key) as any)}</p>
                                                <p className="text-foreground font-bold text-xs mt-0.5">{formatValue(key, val, t, unitFor(key))}</p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Open the calculator that saved this entry, with the saved inputs filled in (?saved=<id>, useSavedPrefill) */}
                            {tool && (
                                <button onClick={(e) => { e.stopPropagation(); navigate(`${tool.path}?saved=${encodeURIComponent(calc.id)}`); }} data-open-calculator={tool.path}
                                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs mt-1 mb-2">
                                    <span className="min-w-0 break-words">{t(tool.nameKey as any)}</span> <ArrowRight size={14} className="flex-shrink-0" />
                                </button>
                            )}

                            {/* Delete button */}
                            <button onClick={(e) => { e.stopPropagation(); onRemove(); }}
                                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-red-500/10 text-red-400 dark:text-red-300 font-bold text-xs border border-red-500/20 mt-1">
                                <Trash2 size={14} /> {t('saved.remove')}
                            </button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );
}

export default function SavedCalculations() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { savedCalculations, removeSaved } = useCalculatorStore();
    // Remove asks first (CLAUDE.md: a control that deletes saved data asks; Cancel keeps it).
    const [askRemove, setAskRemove] = useState<Calculation | null>(null);

    return (
        <div className="min-h-dvh bg-background pb-10 animate-fade-in" style={{ maxWidth: 428, margin: '0 auto' }}>
            <div className="sticky top-0 z-10 bg-background  px-4 pt-14 pb-4 border-b border-border">
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                        <ArrowLeft size={18} className="text-muted-foreground" />
                    </button>
                    <div className="flex-1">
                        <h1 className="text-lg font-bold text-foreground">{t('saved.title')}</h1>
                        <p className="text-muted-foreground text-xs">{t('saved.savedPlanCount', { count: savedCalculations.length })}</p>
                    </div>
                </div>
            </div>

            <div className="px-4 mt-6">
                {savedCalculations.length === 0 ? (
                    <div className="text-center py-20">
                        <Bookmark size={48} className="text-muted-foreground mx-auto mb-4" />
                        <p className="text-muted-foreground text-sm">{t('saved.noSavedYet')}</p>
                        <p className="text-muted-foreground text-xs mt-2">{t('saved.saveHint')}</p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {savedCalculations.map((item) => (
                            <SavedCard key={item.id} calc={item} onRemove={() => setAskRemove(item)} />
                        ))}
                    </div>
                )}
            </div>
            <RemoveSavedSheet open={!!askRemove}
                name={askRemove ? t((calcById(askRemove.calculatorId) ?? calcForSavedType(askRemove.calculatorType))?.nameKey ?? calcNameKey(askRemove.calculatorType) ?? defaultLabel) : ''}
                onConfirm={() => { if (askRemove) removeSaved(askRemove.id); setAskRemove(null); }} onCancel={() => setAskRemove(null)} />
        </div>
    );
}
