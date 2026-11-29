import { useState, useMemo, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, Plus, Trash2, CreditCard, ChevronDown, ChevronUp,
  FileText, Download, AlertTriangle, ChevronLeft, ChevronRight,
  TrendingUp, Flame, Shield, Zap, Target
} from 'lucide-react';
import { motion } from 'framer-motion';
import { formatINR } from '../utils/calculations';
import { exportToPDF, exportToExcel, emiMonthLabel, type ExportConfig, dateTag } from '../utils/exportReport';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { useHistoryTracker } from '../hooks/useHistoryTracker';
import { useCibil } from '../context/CibilContext';
import CibilAdvisoryCard from '../components/CibilAdvisoryCard';
import CibilBadge from '../components/CibilBadge';
import { getAllCreditCards } from '../utils/creditCardStorage';
import {
  calculateAvalanche, calculateSnowball, calculateHybrid, calculateEqual,
  calculateMinimumOnly, type PayoffCardInput, type PayoffResult, getMinimumDue
} from '../utils/creditCardCalculations';
import { formatDateUI } from '../utils/uiLocale';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

const fmt = (v: number) => formatINR(Math.round(v));

interface ManualCard {
  id: string; name: string; balance: number; apr: number; minDue: number;
}

const STRATEGIES = ['avalanche', 'snowball', 'hybrid', 'equal'] as const;
type Strategy = typeof STRATEGIES[number];

const STRATEGY_LABELS: Record<Strategy, string> = {
  avalanche: 'Avalanche', snowball: 'Snowball', hybrid: 'Hybrid', equal: 'Equal Distribution',
};
const STRATEGY_KEYS: Record<Strategy, string> = {
  avalanche: 'ccPayoff.avalanche', snowball: 'ccPayoff.snowball',
  hybrid: 'ccPayoff.hybrid', equal: 'ccPayoff.equal',
};

const ROWS_PER_PAGE = 12;

export default function CreditCardPayoffCalculator() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { profile: cibilProfile } = useCibil();
  const cibilScore = cibilProfile?.isNTC ? 0 : (cibilProfile?.score ?? 0);

  // ── Input sub-tabs ──
  const [inputTab, setInputTab] = useState<'saved' | 'manual'>('manual');

  // ── Saved cards ──
  const savedCards = getAllCreditCards().filter(c => c.isActive);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(savedCards.map(c => c.id)));

  // ── Manual cards ──
  const [manualCards, setManualCards] = useState<ManualCard[]>([
    { id: 'm1', name: t('loanUi.cardN', 'Card {{n}}', { n: 1 }), balance: 50000, apr: 42, minDue: 2500 },
  ]);

  const addCard = () => {
    if (manualCards.length >= 20) return;
    const n = manualCards.length + 1;
    setManualCards(prev => [...prev, { id: `m${Date.now()}`, name: t('loanUi.cardN', 'Card {{n}}', { n }), balance: 0, apr: 42, minDue: 0 }]);
  };
  const removeCard = (id: string) => setManualCards(prev => prev.filter(c => c.id !== id));
  const updateCard = (id: string, field: keyof ManualCard, val: string | number) => {
    setManualCards(prev => prev.map(c => c.id === id ? { ...c, [field]: val } : c));
  };

  // ── Resolve active inputs ──
  const activeInputs: PayoffCardInput[] = useMemo(() => {
    if (inputTab === 'saved') {
      return savedCards.filter(c => selectedIds.has(c.id)).map(c => ({
        id: c.id, name: `${c.bankName || c.cardName} ${c.cardNetwork}${c.last4Digits ? ` •• ${c.last4Digits}` : ''}`.trim(),
        balance: c.currentBalance, apr: c.annualInterestRate,
        minDue: c.minimumDue || getMinimumDue(c.currentBalance, c.annualInterestRate),
      }));
    }
    return manualCards.filter(c => c.balance > 0).map(c => ({
      ...c, minDue: c.minDue || getMinimumDue(c.balance, c.apr),
    }));
  }, [inputTab, savedCards, selectedIds, manualCards]);

  const totalMinimum = useMemo(() => activeInputs.reduce((s, c) => s + c.minDue, 0), [activeInputs]);
  // The budget can go up to clearing everything in one month (balance + one month's interest and GST),
  // and can also be typed; it never goes below the Min Due typed for the cards.
  const oneMonthCharge = useMemo(() => activeInputs.reduce((s, c) => s + c.balance * (c.apr / 1200) * 1.18, 0), [activeInputs]);
  const totalBalanceNow = activeInputs.reduce((s, c) => s + c.balance, 0);
  const maxBudget = Math.max(Math.ceil((totalBalanceNow + oneMonthCharge) / 500) * 500, totalMinimum + 1000);
  const [budget, setBudget] = useState(0);
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);
  const effectiveBudget = Math.max(budget, totalMinimum);
  // This month's minimum due by the rule the plan uses (on the balance after this month's interest + GST).
  const firstMonthMinimum = useMemo(() => activeInputs.reduce((s, c) => s + getMinimumDue(c.balance * (1 + (c.apr / 1200) * 1.18), c.apr), 0), [activeInputs]);

  // ── Strategy ──
  const [selectedStrategy, setSelectedStrategy] = useState<Strategy>('avalanche');

  // ── Compute all results ──
  const results = useMemo<Record<Strategy, PayoffResult>>(() => {
    if (activeInputs.length === 0) {
      const empty: PayoffResult = { strategy: '', totalMonths: 0, totalInterest: 0, totalPaid: 0, payoffOrder: [], schedule: [] };
      return { avalanche: empty, snowball: empty, hybrid: empty, equal: empty };
    }
    return {
      avalanche: calculateAvalanche(activeInputs, effectiveBudget),
      snowball: calculateSnowball(activeInputs, effectiveBudget),
      hybrid: calculateHybrid(activeInputs, effectiveBudget),
      equal: calculateEqual(activeInputs, effectiveBudget),
    };
  }, [activeInputs, effectiveBudget]);

  const minimumOnly = useMemo(() => {
    if (activeInputs.length === 0) return { strategy: 'minimum', totalMonths: 0, totalInterest: 0, totalPaid: 0, payoffOrder: [], schedule: [] } as PayoffResult;
    return calculateMinimumOnly(activeInputs);
  }, [activeInputs]);

  const current = results[selectedStrategy];
  const interestSaved = minimumOnly.totalInterest - current.totalInterest;
  const timeSaved = minimumOnly.totalMonths - current.totalMonths;
  const totalBalance = activeInputs.reduce((s, c) => s + c.balance, 0);
  const totalLimit = useMemo(() => {
    if (inputTab === 'saved') return savedCards.filter(c => selectedIds.has(c.id)).reduce((s, c) => s + c.creditLimit, 0);
    // Manual entry has no credit-limit data — return 0 so the utilization
    // gauge/advice stays hidden instead of fabricating a fixed 50% figure
    // (the old `totalBalance * 2` estimate always produced exactly 50%).
    return 0;
  }, [inputTab, savedCards, selectedIds]);
  const overallUtil = totalLimit > 0 ? Math.round((totalBalance / totalLimit) * 100) : 0;
  const weightedAPR = totalBalance > 0 ? activeInputs.reduce((s, c) => s + c.apr * c.balance, 0) / totalBalance : 0;
  const hasCards = activeInputs.length > 0 && current.totalMonths > 0;
  const planPaysOff = hasCards && !current.neverPaysOff;
  // One figure for a month's interest on today's balances, with the 18% GST every other interest figure
  // on this screen includes: balance × APR/12 × 1.18 (₹50,000 at 42% → ₹2,065); a day = that × 12 / 365.
  const monthlyCharge = oneMonthCharge;
  const dailyCharge = monthlyCharge * 12 / 365;

  // ── Actionable Recommendations ──
  const recommendations = useMemo(() => {
    if (!hasCards || totalBalance <= 0) return [];
    const recs: { icon: string; title: string; detail: string; tone: 'green' | 'amber' | 'red' | 'blue' }[] = [];
    // 1. Paying a little more: compared with the user's OWN plan (same strategy), not with minimum payments
    const recBudgets = [totalMinimum * 1.5, totalMinimum * 2, totalMinimum * 3].map(b => Math.round(b / 100) * 100).filter(b => b > effectiveBudget);
    if (recBudgets.length > 0 && !current.neverPaysOff) {
      const recBudget = recBudgets[0];
      const recResult = ({ avalanche: calculateAvalanche, snowball: calculateSnowball, hybrid: calculateHybrid, equal: calculateEqual })[selectedStrategy](activeInputs, recBudget);
      const recSaved = current.totalInterest - recResult.totalInterest;
      const recTimeSaved = current.totalMonths - recResult.totalMonths;
      if (recSaved > 0) recs.push({
        icon: '💡', title: t('ccPayoff.recPayTitle', { budget: fmt(recBudget) }),
        detail: t('ccPayoff.recPayDetailPlan', { extra: fmt(recBudget - effectiveBudget), saved: fmt(recSaved), months: recTimeSaved }),
        tone: 'green',
      });
    }
    // 2. Utilization insight
    if (overallUtil > 75) recs.push({ icon: '🔴', title: t('ccPayoff.recHighUtilTitle', 'High Utilization Risk'), detail: t('ccPayoff.recHighUtilDetail', { util: overallUtil, defaultValue: '{{util}}% utilization damages your CIBIL score. Reduce below 30% for best impact.' }), tone: 'red' });
    else if (overallUtil > 30) recs.push({ icon: '🟡', title: t('ccPayoff.recModUtilTitle', 'Moderate Utilization'), detail: t('ccPayoff.recModUtilDetail', { util: overallUtil, defaultValue: '{{util}}% utilization. Target below 30% for optimal CIBIL score improvement.' }), tone: 'amber' });
    else if (overallUtil > 0) recs.push({ icon: '🟢', title: t('ccPayoff.recHealthyUtilTitle', 'Healthy Utilization'), detail: t('ccPayoff.recHealthyUtilDetail', { util: overallUtil, defaultValue: '{{util}}% utilization — excellent for your credit score!' }), tone: 'green' });
    // 3. Cost of the debt: the same interest + GST a month (and a day) as the tiles
    if (totalBalance > 0) {
      recs.push({ icon: '🔥', title: t('ccPayoff.recDailyBurnTitle', { cost: Math.round(dailyCharge).toLocaleString('en-IN') }), detail: t('ccPayoff.recDailyBurnDetail', { monthly: Math.round(monthlyCharge).toLocaleString('en-IN') }), tone: 'red' });
    }
    return recs;
  }, [hasCards, totalBalance, effectiveBudget, totalMinimum, activeInputs, current, selectedStrategy, overallUtil, monthlyCharge, dailyCharge, t]);

  // ── History: every input (the cards typed, or the saved cards picked), the budget and the strategy;
  //    the headline is the plan's own interest + GST. Reopening (?saved=<id>) puts them back. ──
  const savedInputs = useMemo<Record<string, unknown>>(() => (
    inputTab === 'manual'
      ? { mode: 'manual', cards: manualCards.map(({ name, balance, apr, minDue }) => ({ name, balance, apr, minDue })), budget: effectiveBudget, strategy: selectedStrategy }
      : { mode: 'saved', cardIds: [...selectedIds], budget: effectiveBudget, strategy: selectedStrategy }
  ), [inputTab, manualCards, selectedIds, effectiveBudget, selectedStrategy]);
  useHistoryTracker('CC Payoff', savedInputs,
    { totalMonths: current.totalMonths, interestSaved: Math.max(0, interestSaved) }, planPaysOff ? current.totalInterest : 0,
    { calculatorId: 'cc-payoff', labels: { primary: 'ccPayoff.interestCost', cards: 'ccPayoff.cardsLbl', budget: 'ccPayoff.monthlyBudget', totalMonths: 'ccPayoff.monthsToClear', interestSaved: 'ccPayoff.intSaved' } });
  useSavedPrefill('cc-payoff', (v) => {
    // Older entries stored only the number of cards: their budget and strategy still come back.
    if (v.mode === 'saved') {
      setInputTab('saved');
      if (Array.isArray(v.cardIds)) setSelectedIds(new Set(v.cardIds.filter((x: unknown) => typeof x === 'string')));
    } else if (Array.isArray(v.cards)) {
      setInputTab('manual');
      const cards = v.cards.filter((c: any) => c && typeof c === 'object').slice(0, 20).map((c: any, i: number) => ({
        id: `m${i + 1}`, name: typeof c.name === 'string' ? c.name : t('loanUi.cardN', 'Card {{n}}', { n: i + 1 }),
        balance: savedNumber(c.balance, 0), apr: savedNumber(c.apr, 42), minDue: savedNumber(c.minDue, 0),
      }));
      if (cards.length) setManualCards(cards);
    }
    if (typeof v.budget === 'number') setBudget(v.budget);
    if ((STRATEGIES as readonly string[]).includes(v.strategy)) setSelectedStrategy(v.strategy as Strategy);
  });

  // ── Schedule pagination ──
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [selectedStrategy]);
  const totalPages = Math.ceil(current.schedule.length / ROWS_PER_PAGE);
  const pageRows = current.schedule.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE);
  // ── Payoff date helper ──
  const payoffDate = useCallback((months: number) => {
    if (months <= 0 || months === Infinity) return '-';
    const d = new Date(); d.setMonth(d.getMonth() + months);
    return formatDateUI(d, { month: 'short', year: 'numeric' });
  }, [t]);

  // ── Export ──
  const buildExportConfig = useCallback((): ExportConfig => {
    const tag = dateTag();
    return {
      title: 'Credit Card Payoff Report',
      subtitle: `Strategy: ${STRATEGY_LABELS[selectedStrategy]}`,
      inputs: [
        { label: 'Cards', value: String(activeInputs.length) },
        { label: 'Monthly Budget', value: `INR ${effectiveBudget.toLocaleString('en-IN')}` },
        { label: 'Strategy', value: STRATEGY_LABELS[selectedStrategy] },
      ],
      results: [
        { label: 'Total Months', value: String(current.totalMonths) },
        { label: 'Total Interest', value: `INR ${current.totalInterest.toLocaleString('en-IN')}` },
        { label: 'Interest Saved vs Min-Only', value: `INR ${interestSaved.toLocaleString('en-IN')}` },
        { label: 'Time Saved', value: `${timeSaved} months` },
      ],
      projectionTitle: 'Month-by-Month Schedule',
      projectionColumns: ['Month', 'Total Paid', 'Interest', 'Balance', 'Card Cleared'],
      projectionRows: current.schedule.map(r => [
        `${r.month} - ${emiMonthLabel(undefined, r.month)}`, `INR ${r.totalPaid.toLocaleString('en-IN')}`,
        `INR ${r.totalInterest.toLocaleString('en-IN')}`, `INR ${r.totalBalance.toLocaleString('en-IN')}`,
        r.cardCleared ? activeInputs.find(c => c.id === r.cardCleared)?.name || '' : '',
      ]),
      additionalTables: [{
        title: 'Card Payoff Order',
        columns: ['Card', 'Balance', 'APR', 'Payoff Month', 'Interest Paid'],
        rows: current.payoffOrder.map(p => {
          const card = activeInputs.find(c => c.id === p.id);
          return [p.name, `INR ${(card?.balance || 0).toLocaleString('en-IN')}`, `${card?.apr || 0}%`, emiMonthLabel(undefined, p.month), `INR ${p.interest.toLocaleString('en-IN')}`];
        }),
      }],
      filename: `FinCalix_CC_Payoff_${tag}`,
    };
  }, [selectedStrategy, activeInputs, effectiveBudget, current, interestSaved, timeSaved]);

  // ── RENDER ──
  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-white dark:from-gray-950 dark:to-gray-900" style={{ maxWidth: 428, margin: '0 auto' }}>
      {/* Header */}
      <div className="sticky top-0 z-30 bg-white/80 dark:bg-gray-900/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 px-4 pt-14 pb-3 flex items-center gap-3">
        <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800"><ArrowLeft size={20} /></button>
        <CreditCard size={20} className="text-blue-600" />
        <h1 className="text-base font-bold truncate">{t('ccPayoff.title', 'Credit Card Payoff Calculator')}</h1>
      </div>

      <div className="px-4 py-4 space-y-5">
        {/* ── Input Sub-Tabs ── */}
        <div className="flex rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700">
          {(['saved', 'manual'] as const).map(tab => (
            <button key={tab} onClick={() => setInputTab(tab)}
              className={`flex-1 py-2 text-xs font-semibold transition ${inputTab === tab ? 'bg-blue-600 text-white' : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300'}`}>
              {tab === 'saved' ? t('ccPayoff.loadCards', 'Load from My Cards') : t('ccPayoff.manualEntry', 'Manual Entry')}
            </button>
          ))}
        </div>

        {/* ── Saved Cards ── */}
        {inputTab === 'saved' && (
          <div className="space-y-2">
            {savedCards.length === 0 && (
              <div className="text-center py-6">
                <p className="text-sm text-gray-500">{t('ccPayoff.noSavedCards', 'No saved cards found.')}</p>
                <button onClick={() => navigate('/expenses/credit-cards/add')} className="mt-3 text-sm font-bold text-blue-600 dark:text-blue-400">
                  + {t('ccPayoff.addCardFirst', 'Add Your First Card')}
                </button>
              </div>
            )}
            {savedCards.map(c => (
              <label key={c.id} className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
                <input type="checkbox" checked={selectedIds.has(c.id)}
                  onChange={() => setSelectedIds(prev => { const s = new Set(prev); s.has(c.id) ? s.delete(c.id) : s.add(c.id); return s; })}
                  className="accent-blue-600 w-4 h-4" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{c.bankName || c.cardName} {c.cardNetwork}{c.last4Digits ? ` •• ${c.last4Digits}` : ''}</p>
                  <p className="text-xs text-gray-500">{fmt(c.currentBalance)} &middot; {c.annualInterestRate}% APR</p>
                </div>
              </label>
            ))}
          </div>
        )}

        {/* ── Manual Entry ── */}
        {inputTab === 'manual' && (
          <div className="space-y-3">
            {manualCards.map(c => (
              <div key={c.id} className="p-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 space-y-2">
                <div className="flex items-center justify-between">
                  <input value={c.name} onChange={e => updateCard(c.id, 'name', e.target.value)} aria-label={t('loanUi.cardName', 'Card name')}
                    className="text-sm font-semibold bg-transparent border-b border-gray-300 dark:border-gray-600 outline-none w-40" placeholder={t('loanUi.cardName', 'Card name')} />
                  {manualCards.length > 1 && (
                    <button onClick={() => removeCard(c.id)} aria-label={t('common.remove')} className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"><Trash2 size={14} /></button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: t('ccPayoff.balance', 'Balance'), val: c.balance, field: 'balance' as const },
                    { label: t('ccPayoff.aprYear'), val: c.apr, field: 'apr' as const },
                    { label: t('ccPayoff.minDue', 'Min Due'), val: c.minDue, field: 'minDue' as const },
                  ].map(f => (
                    <div key={f.field}>
                      <label className="text-[10px] text-gray-500 uppercase">{f.label}</label>
                      <input type="number" value={f.val || ''} onChange={e => updateCard(c.id, f.field, Number(e.target.value))} aria-label={f.label}
                        className="w-full text-sm p-1.5 rounded border border-gray-300 dark:border-gray-600 bg-transparent outline-none focus:border-blue-500" />
                    </div>
                  ))}
                </div>
                {c.apr > 0 && c.apr < 10 && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400" role="status">{t('ccPayoff.monthlyRateWarn', { rate: c.apr, yearly: +(c.apr * 12).toFixed(2) })}</p>
                )}
              </div>
            ))}
            <p className="text-[11px] text-gray-500">{t('rates.enterCardRate', "Enter the rate printed on your card statement or in the card's terms.")}</p>
            {manualCards.length < 20 && (
              <button onClick={addCard} className="w-full py-2 rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600 text-sm text-gray-500 hover:border-blue-400 hover:text-blue-500 flex items-center justify-center gap-1">
                <Plus size={14} /> {t('ccPayoff.addCard', 'Add Card')}
              </button>
            )}
          </div>
        )}

        {/* ── Smart Budget Slider ── */}
        {activeInputs.length > 0 && (
          <div className="p-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5"><TrendingUp size={14} className="text-blue-500" /> {t('ccPayoff.monthlyBudget', 'Monthly Budget')}</span>
              <span className="flex items-center gap-1 text-lg font-black text-blue-600">₹<input type="number" inputMode="numeric" aria-label={t('ccPayoff.monthlyBudget')}
                value={budgetDraft ?? String(effectiveBudget)} min={totalMinimum}
                onChange={e => { setBudgetDraft(e.target.value); setBudget(Number(e.target.value) || 0); }}
                onBlur={() => setBudgetDraft(null)}
                className="w-28 text-right bg-transparent border-b border-blue-300 dark:border-blue-700 outline-none" /></span>
            </div>
            <input type="range" min={totalMinimum} max={maxBudget} step={500} value={Math.min(effectiveBudget, maxBudget)} aria-label={t('ccPayoff.budgetSlider')}
              onChange={e => setBudget(Number(e.target.value))}
              className="w-full accent-blue-600 h-12 -my-5" />
            <div className="flex justify-between text-[9px] text-gray-400">
              <span>{t('loanUi.minAmount', 'Min: {{amount}}', { amount: fmt(totalMinimum) })}</span>
              <span>{t('loanUi.maxAmount', 'Max: {{amount}}', { amount: fmt(maxBudget) })}</span>
            </div>
            {hasCards && current.neverPaysOff && (
              <p className="text-xs font-semibold text-red-700 dark:text-red-400" role="status" data-never-paid>
                {effectiveBudget <= monthlyCharge
                  ? t('ccPayoff.neverPaid', { budget: fmt(effectiveBudget), interest: fmt(monthlyCharge) })
                  : t('ccPayoff.notIn50Years', { budget: fmt(effectiveBudget) })}
              </p>
            )}
            {hasCards && !current.neverPaysOff && effectiveBudget < firstMonthMinimum && (
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-400" role="status">{t('ccPayoff.belowMinDue', { min: fmt(firstMonthMinimum) })}</p>
            )}
            {/* Live preview of payoff impact */}
            {planPaysOff && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                <div className="text-center">
                  <p className="text-[9px] text-gray-400 uppercase">{t('ccPayoff.debtFree', 'Debt Free')}</p>
                  <p className="text-xs font-black text-blue-600">{payoffDate(current.totalMonths)}</p>
                </div>
                <div className="text-center">
                  <p className="text-[9px] text-gray-400 uppercase">{t('ccPayoff.interest', 'Interest')}</p>
                  <p className="text-xs font-black text-amber-600 dark:text-amber-400">{fmt(current.totalInterest)}</p>
                </div>
                <div className="text-center">
                  <p className="text-[9px] text-gray-400 uppercase">{t('ccPayoff.youSave', 'You Save')}</p>
                  <p className="text-xs font-black text-green-600">{interestSaved > 0 ? fmt(interestSaved) : '—'}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Strategy Tabs (multi-card only) ── */}
        {activeInputs.length > 1 && (
          <div className="flex gap-1 overflow-x-auto pb-1">
            {STRATEGIES.map(s => (
              <button key={s} onClick={() => setSelectedStrategy(s)}
                className={`relative flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition whitespace-nowrap ${
                  selectedStrategy === s ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'}`}>
                {t(STRATEGY_KEYS[s], STRATEGY_LABELS[s])}
                {s === 'avalanche' && <span className="ml-1 text-[9px] px-1 py-0.5 bg-green-500 text-white rounded-sm align-middle">{t('ccPayoff.recommended', 'RECOMMENDED')}</span>}
              </button>
            ))}
          </div>
        )}

        {/* ── Zero Balance Message ── */}
        {activeInputs.length > 0 && !hasCards && (
          <div className="p-5 rounded-xl bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-center">
            <p className="text-green-700 dark:text-green-400 font-bold text-sm">🎉 {t('ccPayoff.noDebt', 'No outstanding balance!')}</p>
            <p className="text-green-600 dark:text-green-500 text-xs mt-1">{t('ccPayoff.noDebtDesc', 'Your selected cards have ₹0 balance. No payoff plan needed — great job staying debt-free!')}</p>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════
            HERO RESULT CARD — Payoff Overview
            ══════════════════════════════════════════════════════════ */}
        {planPaysOff && (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
            className="rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-white shadow-lg">
            <p className="text-[10px] uppercase tracking-widest mb-1">{t('ccPayoff.debtFreedomDate', 'Debt Freedom Date')}</p>
            <p className="text-3xl font-black mb-1">{payoffDate(current.totalMonths)}</p>
            <p className="text-xs mb-4">{current.totalMonths} {t('common.months', 'months')} · {fmt(effectiveBudget)}{t('expenses.perMonth', '/mo')}</p>
            {/* Three in a row while the amounts fit; a tile moves to the next row at large text sizes.
                The tiles are darker than the card so white text stays readable on them. */}
            <div className="flex flex-wrap gap-2">
              <div className="flex-1 basis-[30%] bg-black/15 rounded-xl p-2.5 text-center">
                <p className="text-[9px] uppercase">{t('ccPayoff.totalDebt', 'Total Debt')}</p>
                <p className="font-black text-sm whitespace-nowrap">{fmt(totalBalance)}</p>
              </div>
              <div className="flex-1 basis-[30%] bg-black/15 rounded-xl p-2.5 text-center">
                <p className="text-[9px] uppercase">{t('ccPayoff.interestCost', 'Interest Cost')}</p>
                <p className="font-black text-sm whitespace-nowrap">{fmt(current.totalInterest)}</p>
              </div>
              <div className="flex-1 basis-[30%] bg-black/15 rounded-xl p-2.5 text-center">
                <p className="text-[9px] uppercase">{t('ccPayoff.totalPaid', 'Total Paid')}</p>
                <p className="font-black text-sm whitespace-nowrap">{fmt(current.totalPaid)}</p>
              </div>
            </div>
          </motion.div>
        )}

        {/* ══════════════════════════════════════════════════════════
            PSYCHOLOGICAL INSIGHTS — Daily/Monthly cost of debt
            ══════════════════════════════════════════════════════════ */}
        {hasCards && totalBalance > 0 && (
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-3 text-center">
              <Flame size={20} className="text-red-500 mx-auto mb-1" />
              <p className="text-[10px] text-red-500 uppercase font-bold">{t('ccPayoff.dailyBurn')}</p>
              <p className="text-xl font-black text-red-600">₹{Math.round(dailyCharge).toLocaleString('en-IN')}</p>
              <p className="text-[9px] text-gray-500 mt-0.5">{t('ccPayoff.perDayBank', 'per day going to bank')}</p>
            </div>
            <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-center">
              <Zap size={20} className="text-amber-500 mx-auto mb-1" />
              <p className="text-[10px] text-amber-500 uppercase font-bold">{t('ccPayoff.monthlyInt')}</p>
              <p className="text-xl font-black text-amber-600">₹{Math.round(monthlyCharge).toLocaleString('en-IN')}</p>
              <p className="text-[9px] text-gray-500 mt-0.5">{t('ccPayoff.wastedMonthly', 'wasted every month')}</p>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════
            UTILIZATION INSIGHT — Credit health gauge
            ══════════════════════════════════════════════════════════ */}
        {hasCards && totalLimit > 0 && (
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Shield size={16} className={overallUtil > 75 ? 'text-red-500' : overallUtil > 30 ? 'text-amber-500' : 'text-green-500'} />
              <h3 className="text-xs font-bold text-gray-700 dark:text-gray-200">{t('ccPayoff.creditUtil', 'Credit Utilization')}</h3>
              <span className={`ml-auto text-xs font-black ${overallUtil > 75 ? 'text-red-600' : overallUtil > 30 ? 'text-amber-600' : 'text-green-600'}`}>{overallUtil}%</span>
            </div>
            <div className="w-full h-3 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden mb-2">
              <div className={`h-full rounded-full transition-all ${overallUtil > 75 ? 'bg-red-500' : overallUtil > 30 ? 'bg-amber-500' : 'bg-green-500'}`}
                style={{ width: `${Math.min(overallUtil, 100)}%` }} />
            </div>
            <div className="flex justify-between text-[9px] text-gray-400 mb-2">
              <span>0%</span><span className="text-green-500 font-bold">{t('ccPayoff.safe30', '30% Safe')}</span><span className="text-amber-500 font-bold">75%</span><span>100%</span>
            </div>
            <p className="text-[11px] text-gray-600 dark:text-gray-400">
              {overallUtil > 75 ? t('ccPayoff.utilHigh', '⚠️ High utilization severely impacts CIBIL score. Prioritize paying down to below 30%.')
                : overallUtil > 30 ? t('ccPayoff.utilMod', '🟡 Moderate utilization. Paying down to <30% will significantly boost your credit score.')
                : t('ccPayoff.utilGood', '✅ Excellent! Low utilization helps maintain a strong credit score.')}
            </p>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════
            ACTIONABLE RECOMMENDATIONS
            ══════════════════════════════════════════════════════════ */}
        {recommendations.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5"><Target size={14} className="text-blue-500" /> {t('ccPayoff.smartRec', 'Smart Recommendations')}</h3>
            {recommendations.map((rec, i) => (
              <div key={i} className={`p-3 rounded-xl border text-xs ${
                rec.tone === 'green' ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800' :
                rec.tone === 'amber' ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800' :
                rec.tone === 'red' ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800' :
                'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800'
              }`}>
                <p className="font-bold mb-0.5">{rec.icon} {rec.title}</p>
                <p className="text-gray-600 dark:text-gray-400 leading-relaxed">{rec.detail}</p>
              </div>
            ))}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════
            MINIMUM PAYMENT TRAP — Strong Version
            ══════════════════════════════════════════════════════════ */}
        {hasCards && (
          <div className="rounded-2xl border-2 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle size={18} className="text-red-600" />
              <h3 className="text-sm font-bold text-red-700 dark:text-red-400">{t('ccPayoff.trap', 'Minimum Payment Trap')}</h3>
            </div>
            <p className="text-[11px] text-gray-600 dark:text-gray-400">{t('ccPayoff.trapAssumes')}</p>
            {/* Side by side while the amounts fit; one under the other at large text sizes. */}
            <div className="flex flex-wrap gap-3">
              <div className="flex-1 basis-[45%] text-center p-3 rounded-xl bg-white dark:bg-gray-900/60 border border-red-200 dark:border-red-800">
                <p className="text-[9px] text-red-500 uppercase font-bold mb-1">{t('ccPayoff.minOnly', '⚠️ Minimum Only')}</p>
                <p className="text-2xl font-black text-red-600 whitespace-nowrap">{fmt(minimumOnly.totalInterest)}</p>
                {minimumOnly.neverPaysOff ? (
                  <>
                    <p className="text-[11px] text-gray-500 font-semibold">{t('ccPayoff.interestIn50')}</p>
                    <p className="text-[9px] text-gray-400 mt-1">{t('ccPayoff.notPaid50')}</p>
                  </>
                ) : (
                  <>
                    <p className="text-[11px] text-gray-500 font-semibold">{minimumOnly.totalMonths} {t('common.months', 'months')}</p>
                    <p className="text-[9px] text-gray-400 mt-1">{t('loanUi.payoffOn', 'Payoff: {{date}}', { date: payoffDate(minimumOnly.totalMonths) })}</p>
                  </>
                )}
              </div>
              <div className="flex-1 basis-[45%] text-center p-3 rounded-xl bg-white dark:bg-gray-900/60 border border-green-200 dark:border-green-800">
                <p className="text-[9px] text-green-500 uppercase font-bold mb-1">{t('ccPayoff.yourPlan', '✅ Your Plan')}</p>
                <p className="text-2xl font-black text-green-600 whitespace-nowrap">{fmt(current.totalInterest)}</p>
                {current.neverPaysOff ? (
                  <>
                    <p className="text-[11px] text-gray-500 font-semibold">{t('ccPayoff.interestIn50')}</p>
                    <p className="text-[9px] text-gray-400 mt-1">{t('ccPayoff.notPaid50')}</p>
                  </>
                ) : (
                  <>
                    <p className="text-[11px] text-gray-500 font-semibold">{current.totalMonths} {t('common.months', 'months')}</p>
                    <p className="text-[9px] text-gray-400 mt-1">{t('loanUi.payoffOn', 'Payoff: {{date}}', { date: payoffDate(current.totalMonths) })}</p>
                  </>
                )}
              </div>
            </div>
            <div className="text-center pt-3 border-t border-red-200 dark:border-red-800">
              {current.neverPaysOff ? null : interestSaved > 0 ? (
                <>
                  <p className="text-xs text-gray-500">{t('ccPayoff.byPaying', { budget: fmt(effectiveBudget), defaultValue: 'By paying {{budget}}/mo you save' })}</p>
                  <p className="text-2xl font-black text-green-600">{fmt(interestSaved)}</p>
                  <p className="text-xs text-gray-500">{t('ccPayoff.debtFreeEarlier', { months: timeSaved, defaultValue: '& become debt-free {{months}} months earlier' })}</p>
                </>
              ) : timeSaved > 0 ? (
                <p className="text-xs text-gray-600 dark:text-gray-400">{t('ccPayoff.earlierNoInterest', { months: timeSaved })}</p>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs text-amber-600 font-bold">{t('ccPayoff.onlyMinimum', "You're paying only the minimum!")}</p>
                  <p className="text-[11px] text-gray-500">{t('ccPayoff.slideBudget', 'Slide the budget up to see how much you can save')}</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════
            STRATEGY COMPARISON (multi-card only)
            ══════════════════════════════════════════════════════════ */}
        {hasCards && activeInputs.length > 1 && (
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
            <div className="bg-gray-50 dark:bg-gray-800/60 px-3 py-2">
              <h3 className="text-xs font-bold text-gray-700 dark:text-gray-200">{t('ccPayoff.comparison', 'Strategy Comparison')}</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead><tr className="bg-gray-50 dark:bg-gray-800/40">
                  <th className="p-2 text-left font-semibold text-gray-500">{t('ccPayoff.metric', 'Metric')}</th>
                  {STRATEGIES.map(s => <th key={s} className={`p-2 text-right font-semibold ${s === selectedStrategy ? 'text-blue-600' : 'text-gray-500'}`}>{t(STRATEGY_KEYS[s], STRATEGY_LABELS[s])}</th>)}
                </tr></thead>
                <tbody>
                  {[
                    { label: t('ccPayoff.payoffDate', 'Payoff Date'), fn: (r: PayoffResult) => payoffDate(r.totalMonths) },
                    { label: t('ccPayoff.totalInterest', 'Total Interest'), fn: (r: PayoffResult) => fmt(r.totalInterest) },
                    { label: t('ccPayoff.intSaved', 'Interest Saved'), fn: (r: PayoffResult) => fmt(minimumOnly.totalInterest - r.totalInterest) },
                    { label: t('ccPayoff.timeSaved', 'Time Saved'), fn: (r: PayoffResult) => `${minimumOnly.totalMonths - r.totalMonths} ${t('mortgage.mo', 'mo')}` },
                  ].map((row, i) => (
                    <tr key={i} className="border-t border-gray-100 dark:border-gray-800">
                      <td className="p-2 font-medium text-gray-600 dark:text-gray-300">{row.label}</td>
                      {STRATEGIES.map(s => <td key={s} className={`p-2 text-right ${s === selectedStrategy ? 'font-bold text-blue-600' : 'text-gray-700 dark:text-gray-300'}`}>{row.fn(results[s])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── Single card note ── */}
        {hasCards && activeInputs.length === 1 && (
          <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 text-center">
            <p className="text-blue-600 dark:text-blue-400 text-xs font-semibold">💡 {t('loanUi.addMoreCards', 'Add more cards to compare the Avalanche and Snowball strategies')}</p>
          </div>
        )}

        {/* ── Card-by-Card Payoff Order ── */}
        {hasCards && current.payoffOrder.length > 0 && (
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
            <div className="bg-gray-50 dark:bg-gray-800/60 px-3 py-2">
              <h3 className="text-xs font-bold text-gray-700 dark:text-gray-200">{t('ccPayoff.payoffOrder', 'Payoff Order')}</h3>
            </div>
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {current.payoffOrder.map((p, i) => {
                const card = activeInputs.find(c => c.id === p.id);
                return (
                  <div key={p.id} className="px-3 py-3 flex items-center gap-3">
                    <span className="w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-xs font-bold flex items-center justify-center flex-shrink-0">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold truncate">{p.name}</p>
                      <p className="text-[10px] text-gray-500">{fmt(card?.balance || 0)} · {card?.apr}% APR</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-xs font-bold">{payoffDate(p.month)}</p>
                      <p className="text-[10px] text-amber-600 dark:text-amber-400">{t('loanUi.interestAmount', 'Interest: {{amount}}', { amount: fmt(p.interest) })}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Month-by-Month Schedule (collapsible) ── */}
        {hasCards && (
          <div className="rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
            <button onClick={() => { setScheduleOpen(!scheduleOpen); setPage(0); }}
              className="w-full flex items-center justify-between px-3 py-2 bg-gray-50 dark:bg-gray-800/60 hover:bg-gray-100 dark:hover:bg-gray-800">
              <h3 className="text-xs font-bold text-gray-700 dark:text-gray-200">{t('ccPayoff.schedule', 'Month-by-Month Schedule')}</h3>
              {scheduleOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {scheduleOpen && (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-[10px]">
                    <thead><tr className="bg-gray-50 dark:bg-gray-800/40">
                      <th className="p-1.5 text-left">{t('ccPayoff.month', 'Month')}</th>
                      <th className="p-1.5 text-right">{t('ccPayoff.paid', 'Paid')}</th>
                      <th className="p-1.5 text-right">{t('ccPayoff.interest', 'Interest')}</th>
                      <th className="p-1.5 text-right">{t('ccPayoff.balanceCol', 'Balance')}</th>
                      <th className="p-1.5 text-left">{t('ccPayoff.cleared', 'Cleared')}</th>
                    </tr></thead>
                    <tbody>
                      {pageRows.map(r => {
                        const isClearedRow = !!r.cardCleared;
                        return (
                          <tr key={r.month} className={`border-t border-gray-100 dark:border-gray-800 ${isClearedRow ? 'bg-green-50 dark:bg-green-900/20' : ''}`}>
                            <td className="p-1.5 font-medium">M{r.month}</td>
                            <td className="p-1.5 text-right">{fmt(r.totalPaid)}</td>
                            <td className="p-1.5 text-right text-amber-600 dark:text-amber-400">{fmt(r.totalInterest)}</td>
                            <td className="p-1.5 text-right">{fmt(r.totalBalance)}</td>
                            <td className="p-1.5 text-green-600 font-semibold truncate max-w-[80px]">
                              {r.cardCleared ? activeInputs.find(c => c.id === r.cardCleared)?.name || '' : ''}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {totalPages > 1 && (
                  <div className="flex items-center justify-between px-3 py-2 bg-gray-50 dark:bg-gray-800/40 text-xs text-gray-500">
                    <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0} aria-label={t('ccPayoff.prevPage')}
                      className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50"><ChevronLeft size={14} /></button>
                    <span>{page + 1} / {totalPages}</span>
                    <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1} aria-label={t('ccPayoff.nextPage')}
                      className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50"><ChevronRight size={14} /></button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ── Export Buttons ── */}
        {hasCards && (
          <div className="flex gap-3">
            <button onClick={() => exportToPDF(buildExportConfig())}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition">
              <FileText size={16} /> {t('ccPayoff.pdf', 'PDF Report')}
            </button>
            <button onClick={() => exportToExcel(buildExportConfig())}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg border border-blue-600 text-blue-600 text-sm font-semibold hover:bg-blue-50 dark:hover:bg-blue-900/20 transition">
              <Download size={16} /> {t('ccPayoff.excel', 'Excel')}
            </button>
          </div>
        )}

        {/* ── CIBIL Score Analysis ── */}
        <CibilBadge loanType="credit_card" />
        <CibilAdvisoryCard
          score={cibilScore}
          loanType="credit_card"
          loanAmount={activeInputs.reduce((s, c) => s + c.balance, 0)}
          tenureMonths={current.totalMonths || 12}
        />

        {/* ── Disclaimer ── */}
        <DisclaimerComponent module="creditCard" />
      </div>
    </div>
  );
}
