import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, CreditCard, ChevronDown, ChevronUp, TrendingUp, AlertTriangle, CheckCircle2, ShieldCheck, Sparkles, Plus, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppColors } from '../theme/useAppColors';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { useHistoryTracker } from '../hooks/useHistoryTracker';
import { formatINR } from '../utils/calculations';
import { type SpendProfile } from '../utils/creditCardCalculations';
import { useCibil } from '../context/CibilContext';
import CibilAdvisoryCard from '../components/CibilAdvisoryCard';
import CibilBadge from '../components/CibilBadge';
import DisclaimerComponent from '../components/DisclaimerComponent';
import NumberInput from '../components/NumberInput';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';

// Compares the user's OWN cards (owner's decision, 29 Nov 2026): the user types each card's yearly fee
// and its reward % on spending; the app holds no card types, fees, reward rates or perks of its own.
//   yearly rewards = (yearly spending except rent and bills) × reward % ;
//   net value      = rewards − fee − (when a balance is carried) a year of interest + 18% GST on it.

// ─── Accordion ────────────────────────────────────────────────────────────────
function Accordion({ title, children, defaultOpen, color }: { title: string; children: React.ReactNode; defaultOpen?: boolean; color: string }) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  const c = useAppColors();
  return (
    <div className="rounded-xl border overflow-hidden mb-2" style={{ borderColor: c.border }}>
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between px-4 py-3 text-left" style={{ background: c.card }}>
        <span className="text-xs font-bold" style={{ color }}>{title}</span>
        {open ? <ChevronUp size={14} style={{ color: c.textMuted }} /> : <ChevronDown size={14} style={{ color: c.textMuted }} />}
      </button>
      <AnimatePresence>{open && (
        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
          <div className="px-4 pb-3 text-xs leading-relaxed" style={{ color: c.textSecondary }}>{children}</div>
        </motion.div>
      )}</AnimatePresence>
    </div>
  );
}

// ─── SPEND CATEGORIES ─────────────────────────────────────────────────────────
const SPEND_CATS: { key: keyof SpendProfile; labelKey: string; emoji: string }[] = [
  { key: 'groceries', labelKey: 'ccCompare.groceries', emoji: '🛒' },
  { key: 'fuel', labelKey: 'ccCompare.fuel', emoji: '⛽' },
  { key: 'dining', labelKey: 'ccCompare.dining', emoji: '🍽️' },
  { key: 'onlineShopping', labelKey: 'ccCompare.onlineShopping', emoji: '📦' },
  { key: 'travel', labelKey: 'ccCompare.travel', emoji: '✈️' },
  { key: 'utilities', labelKey: 'ccCompare.utilities', emoji: '💡' },
  { key: 'rent', labelKey: 'ccCompare.rent', emoji: '🏠' },
  { key: 'entertainment', labelKey: 'ccCompare.entertainment', emoji: '🎬' },
  { key: 'medical', labelKey: 'ccCompare.medical', emoji: '🏥' },
  { key: 'other', labelKey: 'ccCompare.other', emoji: '📋' },
];
/** Spending most cards give no rewards on; left out of the rewards (the screen says so). */
const NO_REWARD_CATS: (keyof SpendProfile)[] = ['rent', 'utilities'];

interface OwnCard { id: string; name: string; fee: number; rewardPct: number }

// ─── COMPONENT ────────────────────────────────────────────────────────────────
export default function CreditCardCompare() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const c = useAppColors();
  // Text on a filled control: the fills are dark in the light theme and bright in the dark theme.
  const onFill = c.isDark ? c.bg : c.card;
  useTrackCalculator();
  const { profile: cibilProfile } = useCibil();
  // Only shown back to the user in the CIBIL card below; it plays no part in the card comparison.
  const cibilScore = cibilProfile?.isNTC ? 0 : (cibilProfile?.score ?? 0);

  // ── Step ──
  const [step, setStep] = useState<'profile' | 'results'>('profile');

  // ── Inputs: the user's own cards (plain starting numbers), spending, how the bill is paid ──
  const cardName = (n: number) => t('loanUi.cardN', 'Card {{n}}', { n });
  const [cards, setCards] = useState<OwnCard[]>(() => [
    { id: 'c1', name: cardName(1), fee: 0, rewardPct: 1 },
    { id: 'c2', name: cardName(2), fee: 1000, rewardPct: 2 },
  ]);
  const [spend, setSpend] = useState<SpendProfile>({
    groceries: 5000, fuel: 3000, dining: 3000, onlineShopping: 5000,
    travel: 2000, utilities: 3000, rent: 0, entertainment: 1000,
    medical: 1000, other: 2000,
  });
  const [paysFull, setPaysFull] = useState(true);
  const [outstandingBalance, setOutstandingBalance] = useState(0);
  const [apr, setApr] = useState(42);

  const updateSpend = (key: keyof SpendProfile, val: number) => setSpend(prev => ({ ...prev, [key]: val }));
  const updateCard = (id: string, patch: Partial<OwnCard>) => setCards(prev => prev.map(k => (k.id === id ? { ...k, ...patch } : k)));
  const addCard = () => setCards(prev => (prev.length >= 4 ? prev : [...prev, { id: `c${Date.now()}`, name: cardName(prev.length + 1), fee: 0, rewardPct: 1 }]));
  const removeCard = (id: string) => setCards(prev => (prev.length <= 1 ? prev : prev.filter(k => k.id !== id)));
  const totalMonthly = Object.values(spend).reduce((s, v) => s + v, 0);
  const excludedMonthly = NO_REWARD_CATS.reduce((s, k) => s + (spend[k] || 0), 0);
  const eligibleYearly = (totalMonthly - excludedMonthly) * 12;
  const interestCost = !paysFull && outstandingBalance > 0 ? Math.round(outstandingBalance * (apr / 100) * 1.18) : 0;

  // ── Results: each card's yearly rewards, fee and net value, best first ──
  const results = useMemo(() => cards.map(k => {
    const rewards = Math.round(eligibleYearly * Math.max(0, k.rewardPct) / 100);
    return { ...k, rewards, net: rewards - Math.max(0, k.fee) - interestCost };
  }).sort((a, b) => b.net - a.net), [cards, eligibleYearly, interestCost]);
  const best = results[0];

  // History: every input; reopening (?saved=<id>) puts them back on the inputs step.
  const savedInputs = useMemo(() => ({
    cards: cards.map(({ name, fee, rewardPct }) => ({ name, fee, rewardPct })), spend, paysFull, outstandingBalance, apr,
  }), [cards, spend, paysFull, outstandingBalance, apr]);
  useHistoryTracker('Credit Card Compare', savedInputs, {}, best && best.net > 0 ? best.net : 0,
    { calculatorId: 'cc-compare', labels: { primary: 'ccCompare.netValue', cards: 'ccCompare.yourCards', paysFull: 'ccCompare.payFull', outstandingBalance: 'ccCompare.outstanding', apr: 'ccCompare.aprRate' } });
  useSavedPrefill('cc-compare', (v) => {
    // Older entries (card types) stored income, a monthly total and flights: their spending comes back if stored.
    if (Array.isArray(v.cards)) {
      const list = v.cards.filter((k: any) => k && typeof k === 'object').slice(0, 4).map((k: any, i: number) => ({
        id: `c${i + 1}`, name: typeof k.name === 'string' ? k.name : cardName(i + 1), fee: savedNumber(k.fee, 0), rewardPct: savedNumber(k.rewardPct, 1),
      }));
      if (list.length) setCards(list);
    }
    if (v.spend && typeof v.spend === 'object') {
      setSpend(prev => Object.fromEntries(Object.keys(prev).map(k => [k, savedNumber((v.spend as Record<string, unknown>)[k], (prev as unknown as Record<string, number>)[k])])) as unknown as SpendProfile);
    }
    if (typeof v.paysFull === 'boolean') setPaysFull(v.paysFull);
    setOutstandingBalance(savedNumber(v.outstandingBalance, outstandingBalance));
    setApr(savedNumber(v.apr, apr));
    setStep('profile');
  });

  // ── Smart insights ──
  const insights = useMemo(() => {
    const out: { text: string; tone: 'warning' | 'success' | 'info' }[] = [];
    if (interestCost > 0) out.push({ text: t('ccCompare.insightCarry', { cost: formatINR(interestCost) }), tone: 'warning' });
    if (spend.rent > 0) out.push({ text: t('ccCompare.insightRent', { amount: formatINR(spend.rent), defaultValue: 'Rent ({{amount}}/mo) is excluded from rewards on most cards' }), tone: 'info' });
    return out;
  }, [interestCost, spend.rent, t]);

  // ── CHECKLIST ──
  const CHECKLIST = [
    { titleKey: 'ccCompare.checkFee', descKey: 'ccCompare.checkFeeDesc' },
    { titleKey: 'ccCompare.checkExclusions', descKey: 'ccCompare.checkExclusionsDesc' },
    { titleKey: 'ccCompare.checkRewardValue', descKey: 'ccCompare.checkRewardValueDesc' },
    { titleKey: 'ccCompare.checkFuelWaiver', descKey: 'ccCompare.checkFuelWaiverDesc' },
    { titleKey: 'ccCompare.checkLounge', descKey: 'ccCompare.checkLoungeDesc' },
    { titleKey: 'ccCompare.checkMITC', descKey: 'ccCompare.checkMITCDesc' },
    { titleKey: 'ccCompare.checkInterestFree', descKey: 'ccCompare.checkInterestFreeDesc' },
    { titleKey: 'ccCompare.checkMilestone', descKey: 'ccCompare.checkMilestoneDesc' },
    { titleKey: 'ccCompare.checkForex', descKey: 'ccCompare.checkForexDesc' },
  ];

  const RBI_RIGHTS = [
    { titleKey: 'ccCompare.rbiNoUnsolicited', descKey: 'ccCompare.rbiNoUnsolicitedDesc' },
    { titleKey: 'ccCompare.rbiKeyFact', descKey: 'ccCompare.rbiKeyFactDesc' },
    { titleKey: 'ccCompare.rbiBillingDate', descKey: 'ccCompare.rbiBillingDateDesc' },
    { titleKey: 'ccCompare.rbiClosure', descKey: 'ccCompare.rbiClosureDesc' },
    { titleKey: 'ccCompare.rbiGracePeriod', descKey: 'ccCompare.rbiGracePeriodDesc' },
    { titleKey: 'ccCompare.rbiOmbudsman', descKey: 'ccCompare.rbiOmbudsmanDesc' },
  ];

  const sectionStyle: React.CSSProperties = { background: c.card, borderRadius: 16, padding: 16, border: `1px solid ${c.border}`, marginBottom: 14 };

  // ── RENDER ──
  return (
    <div className="min-h-screen pb-safe-nav" style={{ background: c.bg, color: c.text }}>
      {/* Header */}
      <div className="sticky top-0 z-40 px-4 pt-14 pb-3 flex items-center gap-3 backdrop-blur-md shadow-sm border-b" style={{ background: `${c.card}E6`, borderColor: c.border }}>
        <button onClick={() => step === 'results' ? setStep('profile') : navigate(-1)} aria-label={t('common.back')} className="p-2 -ml-2 rounded-full" style={{ color: c.textSecondary }}>
          <ArrowLeft size={20} />
        </button>
        <div className="flex-1">
          <h1 className="text-lg font-bold">{t('ccCompare.title', 'Credit Card Compare')}</h1>
          <p className="text-xs" style={{ color: c.textSecondary }}>{t('ccCompare.subtitle')}</p>
        </div>
        <CreditCard size={22} style={{ color: c.accent }} />
      </div>

      <div className="max-w-md mx-auto px-4 pt-4 pb-24">
        <AnimatePresence mode="wait">
          {step === 'profile' ? (
            <motion.div key="profile" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>

              {/* Your cards: fee and reward % from each card's own terms */}
              <div style={sectionStyle}>
                <h3 className="text-xs font-bold uppercase tracking-wider mb-1" style={{ color: c.textSecondary }}>
                  {t('ccCompare.yourCards')}
                </h3>
                <p className="text-[11px] mb-3" style={{ color: c.textMuted }}>{t('ccCompare.yourCardsHint')}</p>
                <div className="space-y-3">
                  {cards.map((k, i) => (
                    <div key={k.id} className="p-3 rounded-xl border space-y-2" style={{ borderColor: c.border }}>
                      <div className="flex items-center gap-2">
                        <input value={k.name} onChange={e => updateCard(k.id, { name: e.target.value })} aria-label={t('loanUi.cardName', 'Card name')}
                          className="flex-1 min-w-0 text-sm font-semibold bg-transparent border-b outline-none" style={{ borderColor: c.border, color: c.text }} />
                        {cards.length > 1 && (
                          <button onClick={() => removeCard(k.id)} aria-label={`${t('common.remove')}: ${k.name || cardName(i + 1)}`} className="p-1.5 rounded-lg" style={{ color: c.danger }}>
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                      <NumberInput label={t('ccCompare.cardFee')} value={k.fee} onChange={v => updateCard(k.id, { fee: v })} min={0} max={1000000} prefix="₹" step={100} />
                      <NumberInput label={t('ccCompare.cardReward')} value={k.rewardPct} onChange={v => updateCard(k.id, { rewardPct: v })} min={0} max={20} suffix="%" step={0.1} />
                    </div>
                  ))}
                </div>
                {cards.length < 4 && (
                  <button onClick={addCard} className="mt-3 w-full py-2 rounded-xl border-2 border-dashed text-xs font-bold flex items-center justify-center gap-1" style={{ borderColor: c.border, color: c.textSecondary }}>
                    <Plus size={14} /> {t('ccPayoff.addCard', 'Add Card')}
                  </button>
                )}
              </div>

              {/* Spending */}
              <div style={sectionStyle}>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: c.textSecondary }}>
                    {t('ccCompare.spendPattern', 'Monthly Spending Pattern')}
                  </h3>
                  <span className="text-xs font-bold" style={{ color: c.info }}>{formatINR(totalMonthly)}/mo</span>
                </div>
                <div className="space-y-2">
                  {SPEND_CATS.map(cat => (
                    <NumberInput key={cat.key}
                      label={t(cat.labelKey, cat.key)}
                      value={spend[cat.key]} onChange={v => updateSpend(cat.key, v)}
                      min={0} max={1000000} prefix="₹" step={500} />
                  ))}
                </div>
              </div>

              {/* Payment behavior */}
              <div style={sectionStyle}>
                <h3 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: c.textSecondary }}>
                  {t('ccCompare.paymentBehavior', 'Payment Behavior')}
                </h3>
                <div className="flex gap-2 mb-3">
                  <button onClick={() => setPaysFull(true)} aria-pressed={paysFull} className="flex-1 py-2.5 rounded-xl text-xs font-bold border transition-all"
                    style={paysFull ? { background: c.success, color: onFill, borderColor: c.success } : { background: c.inputBg, color: c.textSecondary, borderColor: c.border }}>
                    {t('ccCompare.payFull', 'Always Pay Full')}
                  </button>
                  <button onClick={() => setPaysFull(false)} aria-pressed={!paysFull} className="flex-1 py-2.5 rounded-xl text-xs font-bold border transition-all"
                    style={!paysFull ? { background: c.danger, color: onFill, borderColor: c.danger } : { background: c.inputBg, color: c.textSecondary, borderColor: c.border }}>
                    {t('ccCompare.carryBalance', 'Carry Balance')}
                  </button>
                </div>
                {!paysFull && (
                  <div className="space-y-2">
                    <NumberInput label={t('ccCompare.outstanding', 'Avg Outstanding Balance')} value={outstandingBalance}
                      onChange={setOutstandingBalance} min={0} max={5000000} prefix="₹" step={5000} />
                    <NumberInput label={t('ccCompare.aprRate', 'APR %')} value={apr}
                      onChange={setApr} min={0} max={60} suffix="%" step={0.5}
                      helperText={t('rates.enterCardRate', "Enter the rate printed on your card statement or in the card's terms.")} />
                  </div>
                )}
              </div>

              {/* Analyze Button */}
              <motion.button whileTap={{ scale: 0.95 }} onClick={() => setStep('results')}
                className="w-full py-4 rounded-2xl font-bold text-white text-sm flex items-center justify-center gap-2 shadow-lg mb-4 bg-gradient-to-r from-violet-600 to-indigo-600">
                <Sparkles size={18} /> {t('ccCompare.analyze', 'Analyze My Spending')}
              </motion.button>

            </motion.div>
          ) : (
            <motion.div key="results" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>

              {/* Your cards, best first */}
              <div style={sectionStyle}>
                <h3 className="text-sm font-bold mb-3" style={{ color: c.text }}>
                  {t('ccCompare.costBenefit', 'Cost-Benefit Analysis')}
                </h3>
                {best && (
                  <div className={`p-3 rounded-xl text-xs leading-relaxed mb-3 border ${best.net > 0 ? 'bg-green-500/10 border-green-500/20' : 'bg-amber-500/10 border-amber-500/20'}`} style={{ color: best.net > 0 ? c.success : c.warning }}>
                    <CheckCircle2 size={14} className="inline mr-1" />
                    {best.net > 0
                      ? t('ccCompare.bestOwn', { name: best.name || cardName(1), net: formatINR(best.net) })
                      : t('ccCompare.noneGivesBack')}
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-[10px]">
                    <thead>
                      <tr style={{ color: c.textMuted, borderBottom: `1px solid ${c.border}` }}>
                        <th className="py-1.5 text-left font-bold">{t('ccCompare.cardCol')}</th>
                        <th className="py-1.5 text-right font-bold">{t('ccCompare.rewardVal', 'Rewards/yr')}</th>
                        <th className="py-1.5 text-right font-bold">{t('ccCompare.fee', 'Fee/yr')}</th>
                        <th className="py-1.5 text-right font-bold">{t('ccCompare.netValue', 'Net Value')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.map((r, i) => (
                        <tr key={r.id} className={i === 0 ? 'bg-emerald-500/10' : ''} style={{ borderBottom: `1px solid ${c.border}40` }}>
                          <td className="py-1.5 font-medium break-words">{r.name}</td>
                          <td className="py-1.5 text-right">{formatINR(r.rewards)}</td>
                          <td className="py-1.5 text-right">{r.fee > 0 ? formatINR(r.fee) : t('ccCompare.free', 'Free')}</td>
                          <td className="py-1.5 text-right font-bold" style={{ color: r.net >= 0 ? c.success : c.danger }}>
                            {r.net >= 0 ? '+' : ''}{formatINR(r.net)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-[10px]" style={{ color: c.textMuted }}>{t('ccCompare.netExplainOwn')}</p>
                {interestCost > 0 && (
                  <p className="mt-1 text-[10px] font-semibold" style={{ color: c.danger }}>{t('ccCompare.netCarryNote', { amount: formatINR(interestCost) })}</p>
                )}
                {!paysFull && outstandingBalance <= 0 && (
                  <p className="mt-1 text-[10px] font-semibold" style={{ color: c.warning }}>{t('ccCompare.carryNoBalance')}</p>
                )}
              </div>

              {/* Spending Breakdown */}
              <div style={sectionStyle}>
                <h3 className="text-sm font-bold mb-3" style={{ color: c.text }}>
                  {t('ccCompare.spendBreakdown', 'Your Spending Breakdown')}
                </h3>
                {SPEND_CATS.filter(cat => spend[cat.key] > 0).map(cat => {
                  const pct = totalMonthly > 0 ? (spend[cat.key] / totalMonthly) * 100 : 0;
                  const excluded = NO_REWARD_CATS.includes(cat.key);
                  return (
                    <div key={cat.key} className="mb-2">
                      <div className="flex justify-between text-[10px] mb-0.5">
                        <span style={{ color: excluded ? c.danger : c.text }}>{cat.emoji} {t(cat.labelKey)} {excluded ? `(${t('ccCompare.noRewards', 'no rewards')})` : ''}</span>
                        <span className="font-bold" style={{ color: c.text }}>{formatINR(spend[cat.key])} ({pct.toFixed(0)}%)</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: c.inputBg }}>
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: excluded ? c.danger : c.info }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* ── Loss Detection: spending with no rewards + interest ── */}
              <div style={sectionStyle}>
                <h3 className="text-sm font-bold mb-3 flex items-center gap-2" style={{ color: c.text }}>
                  <AlertTriangle size={16} color={c.danger} /> {t('ccCompare.lossDetection', 'Loss Detection')}
                </h3>
                <div className="space-y-2">
                  {excludedMonthly > 0 && (
                    <div className="p-3 rounded-xl text-xs bg-red-500/5 border border-red-500/10">
                      <p className="font-bold text-red-500 mb-0.5">💸 {t('ccCompare.lossExcluded', { amount: formatINR(excludedMonthly), defaultValue: '{{amount}}/mo excluded from rewards' })}</p>
                      <p style={{ color: c.textSecondary }}>{t('ccCompare.lossExcludedDesc', { amount: formatINR(excludedMonthly), monthly: formatINR(excludedMonthly), annual: formatINR(excludedMonthly * 12) })}</p>
                    </div>
                  )}
                  {interestCost > 0 && (
                    <div className="p-3 rounded-xl text-xs bg-red-500/5 border border-red-500/10">
                      <p className="font-bold text-red-500 mb-0.5">🔥 {t('ccCompare.lossInterest', { amount: formatINR(interestCost), defaultValue: 'Interest leakage: {{amount}}/year' })}</p>
                      <p style={{ color: c.textSecondary }}>{t('ccCompare.lossInterestDesc', { balance: formatINR(outstandingBalance), apr: apr })}</p>
                    </div>
                  )}
                  {interestCost === 0 && paysFull && (
                    <div className="p-3 rounded-xl text-xs bg-green-500/5 border border-green-500/10">
                      <p className="font-bold text-green-500">✅ {t('ccCompare.lossNone', 'No interest leakage — you pay in full!')}</p>
                      <p style={{ color: c.textSecondary }}>{t('ccCompare.lossNoneDesc', 'Great habit! Your rewards are pure profit.')}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Smart Insights */}
              {insights.length > 0 && (
                <div style={sectionStyle}>
                  <h3 className="text-sm font-bold mb-3 flex items-center gap-2" style={{ color: c.text }}>
                    <TrendingUp size={16} color={c.info} /> {t('ccCompare.insights', 'Smart Insights')}
                  </h3>
                  {insights.map((ins, i) => (
                    <div key={i} className="flex items-start gap-2 mb-2 p-2.5 rounded-lg text-xs" style={{
                      background: `${ins.tone === 'warning' ? c.danger : ins.tone === 'success' ? c.success : c.info}1a`,
                      color: ins.tone === 'warning' ? c.danger : ins.tone === 'success' ? c.success : c.info,
                    }}>
                      {ins.tone === 'warning' ? <AlertTriangle size={14} /> : ins.tone === 'success' ? <CheckCircle2 size={14} /> : <TrendingUp size={14} />}
                      <span className="leading-relaxed">{ins.text}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Checklist */}
              <div className="mb-4">
                <h3 className="text-sm font-bold mb-3 flex items-center gap-2 px-1" style={{ color: c.text }}>
                  <CheckCircle2 size={16} color={c.success} /> {t('ccCompare.checklist', 'Checklist Before Choosing')}
                </h3>
                {CHECKLIST.map((item, i) => (
                  <Accordion key={i} title={`${i + 1}. ${t(item.titleKey, item.titleKey)}`} color={c.success}>
                    {t(item.descKey, item.descKey)}
                  </Accordion>
                ))}
              </div>

              {/* RBI Rights */}
              <div className="mb-4">
                <h3 className="text-sm font-bold mb-3 flex items-center gap-2 px-1" style={{ color: c.text }}>
                  <ShieldCheck size={16} color={c.info} /> {t('ccCompare.rbiRights', 'Your RBI Rights')}
                </h3>
                {RBI_RIGHTS.map((item, i) => (
                  <Accordion key={i} title={t(item.titleKey, item.titleKey)} color={c.info}>
                    {t(item.descKey, item.descKey)}
                  </Accordion>
                ))}
              </div>

              {/* ── CIBIL Score Analysis ── */}
              <div className="mb-3">
                <CibilBadge loanType="credit_card" />
              </div>
              <CibilAdvisoryCard
                score={cibilScore}
                loanType="credit_card"
                loanAmount={outstandingBalance || totalMonthly}
                tenureMonths={12}
              />

              {/* Back to edit */}
              <button onClick={() => setStep('profile')}
                className="w-full py-3 rounded-xl text-xs font-bold border mb-4" style={{ borderColor: c.border, color: c.textSecondary, background: c.card }}>
                {t('ccCompare.editProfile', '← Edit Spending Profile')}
              </button>

              <DisclaimerComponent module="creditCard" />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
