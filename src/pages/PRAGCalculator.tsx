import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft, Download, PieChart, TrendingUp, Shield, Target,
  BarChart3, Info, Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppColors } from '../theme/useAppColors';
import { lightColors } from '../theme/colors';
import NumberInput from '../components/NumberInput';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { exportToPDF, exportToExcel, type ExportConfig, dateTag } from '../utils/exportReport';
import { useHistoryTracker } from '../hooks/useHistoryTracker';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';
import { formatINR } from '../utils/calculations';
import { calculatePRAG, type PRAGInputs } from '../utils/pragCalculations';
import {
  ASSET_CLASSES,
  suggestAllocation,
  type AssetKey,
  type RiskAppetite,
  type InvestmentGoal,
} from '../constants/assetAllocation';

const fmtINR = (v: number) => formatINR(Math.round(v));

const RISK_OPTIONS: { value: RiskAppetite; labelKey: string; fallback: string; icon: React.ReactNode }[] = [
  { value: 'conservative', labelKey: 'prag.conservative', fallback: 'Conservative', icon: <Shield size={14} /> },
  { value: 'moderate', labelKey: 'prag.moderate', fallback: 'Moderate', icon: <Target size={14} /> },
  { value: 'aggressive', labelKey: 'prag.aggressive', fallback: 'Aggressive', icon: <TrendingUp size={14} /> },
];

const GOAL_OPTIONS: { value: InvestmentGoal; labelKey: string; fallback: string }[] = [
  { value: 'wealth', labelKey: 'prag.goalWealth', fallback: 'Wealth Creation' },
  { value: 'retirement', labelKey: 'prag.goalRetirement', fallback: 'Retirement' },
  { value: 'childEducation', labelKey: 'prag.goalChildEdu', fallback: 'Child Education' },
  { value: 'homePurchase', labelKey: 'prag.goalHome', fallback: 'Home Purchase' },
  { value: 'emergency', labelKey: 'prag.goalEmergency', fallback: 'Emergency Fund' },
];

const REBALANCE_MODES: { value: 'full' | 'newInvestment' | 'partial'; labelKey: string; fallback: string }[] = [
  { value: 'full', labelKey: 'prag.modeFull', fallback: 'Full Rebalance' },
  { value: 'newInvestment', labelKey: 'prag.modeNewInvestment', fallback: 'New Investment' },
  { value: 'partial', labelKey: 'prag.modePartial', fallback: 'Partial' },
];

const cardAnim = { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.3 } };

/** The six asset classes take the six chart tokens of a theme (the screen's theme, or the light one for the PDF). */
const assetColorsOf = (p: typeof lightColors): Record<AssetKey, string> => ({
  equity: p.chartReturns,
  debt: p.chartPrincipal,
  gold: p.chartInterest,
  realEstate: p.chart4,
  international: p.chart5,
  cash: p.chart6,
});

export default function PRAGCalculator() {
  const { t } = useTranslation();
  const c = useAppColors();
  const navigate = useNavigate();

  // ---- Profile ----
  const [age, setAge] = useState(35);
  const [risk, setRisk] = useState<RiskAppetite>('moderate');
  const [goal, setGoal] = useState<InvestmentGoal>('retirement');
  const [horizon, setHorizon] = useState(10);

  // ---- Holdings (6 asset classes) ----
  const [holdings, setHoldings] = useState<Record<AssetKey, number>>({
    equity: 0, debt: 0, gold: 0, realEstate: 0, international: 0, cash: 0,
  });

  // ---- Target allocation ----
  const [targetAllocation, setTargetAllocation] = useState<Record<AssetKey, number>>({
    equity: 40, debt: 25, gold: 10, realEstate: 0, international: 10, cash: 15,
  });

  // ---- Rebalancing ----
  const [rebalanceMode, setRebalanceMode] = useState<'full' | 'newInvestment' | 'partial'>('full');
  const [newMonthlyInvestment, setNewMonthlyInvestment] = useState(25000);
  // New Investment: money added every month, or one amount (a bonus) added once.
  const [newMoneyKind, setNewMoneyKind] = useState<'monthly' | 'oneTime'>('monthly');
  const [oneTimeAmount, setOneTimeAmount] = useState(100000);

  // ---- UI toggles ----

  // ---- Helpers ----
  const totalPortfolio = useMemo(
    () => Object.values(holdings).reduce((s, v) => s + v, 0),
    [holdings],
  );

  const targetSum = useMemo(
    () => Object.values(targetAllocation).reduce((s, v) => s + v, 0),
    [targetAllocation],
  );

  const setHolding = (key: AssetKey, val: number) => {
    setHoldings(prev => ({ ...prev, [key]: val }));
  };

  const setTarget = (key: AssetKey, val: number) => {
    setTargetAllocation(prev => ({ ...prev, [key]: val }));
  };

  // ---- Auto-suggest ----
  const handleAutoSuggest = () => {
    const suggested = suggestAllocation(age, risk, goal, horizon, totalPortfolio);
    setTargetAllocation(suggested);
  };

  // ---- Calculation ----
  const result = useMemo(() => calculatePRAG({
    holdings,
    targetAllocation,
    rebalanceMode,
    // a one-time amount runs the same no-sell plan (only its total "new money needed" and split are used)
    newMonthlyInvestment: rebalanceMode === 'newInvestment' ? (newMoneyKind === 'oneTime' ? Math.max(1, oneTimeAmount) : newMonthlyInvestment) : undefined,
    projectionYears: 10,
  }), [holdings, targetAllocation, rebalanceMode, newMonthlyInvestment, newMoneyKind, oneTimeAmount]);

  // ---- Every input, as history stores it and as reopening it (?saved=<id>) puts it back ----
  const savedInputs = useMemo<Record<string, unknown>>(() => ({
    mode: rebalanceMode, age, risk, goal, horizon, holdings, targetAllocation,
    ...(rebalanceMode === 'newInvestment' ? (newMoneyKind === 'oneTime' ? { newMoneyKind, oneTimeAmount } : { newMoneyKind, newMonthlyInvestment }) : {}),
  }), [rebalanceMode, age, risk, goal, horizon, holdings, targetAllocation, newMoneyKind, oneTimeAmount, newMonthlyInvestment]);
  useSavedPrefill('prag', (v) => {
    if (v.mode === 'full' || v.mode === 'newInvestment' || v.mode === 'partial') setRebalanceMode(v.mode);
    if (typeof v.age === 'number') setAge(v.age);
    if (v.risk === 'conservative' || v.risk === 'moderate' || v.risk === 'aggressive') setRisk(v.risk);
    if (GOAL_OPTIONS.some(g => g.value === v.goal)) setGoal(v.goal);
    if (typeof v.horizon === 'number') setHorizon(v.horizon);
    const keys = ASSET_CLASSES.map(a => a.key);
    const asRecord = (o: unknown) => (o && typeof o === 'object' ? Object.fromEntries(keys.map(k => [k, savedNumber((o as Record<string, unknown>)[k], 0)])) as Record<AssetKey, number> : null);
    const h = asRecord(v.holdings); if (h) setHoldings(h);
    const tg = asRecord(v.targetAllocation); if (tg) setTargetAllocation(tg);
    if (v.newMoneyKind === 'oneTime' || v.newMoneyKind === 'monthly') setNewMoneyKind(v.newMoneyKind);
    if (typeof v.oneTimeAmount === 'number') setOneTimeAmount(v.oneTimeAmount);
    if (typeof v.newMonthlyInvestment === 'number') setNewMonthlyInvestment(v.newMonthlyInvestment);
  });

  // ---- History tracking ----
  useHistoryTracker(
    'Asset Rebalancer',
    savedInputs,
    { healthScore: result.portfolioHealthScore },
    totalPortfolio,
    { calculatorId: 'prag', labels: { age: 'prag.age', horizon: 'prag.investmentHorizon', newMonthlyInvestment: 'prag.newMonthlyInvestment', oneTimeAmount: 'prag.oneTimeAmount' }, primaryFormat: 'inr' },
  );

  // Targets must add up to 100% before any buy or sell step means anything.
  const targetsOk = targetSum === 100;
  // Partial: the sells and buys of the classes it changes need not balance; say what is left over.
  const partialGap = rebalanceMode === 'partial'
    ? result.rebalancingActions.reduce((s, a) => s + (a.action === 'SELL' ? a.amount : a.action === 'BUY' ? -a.amount : 0), 0)
    : 0;
  // New Investment without selling: the plan from the engine (months), or a one-time amount split.
  const plan = result.newInvestmentPlan;
  const newBuy = useMemo<Record<AssetKey, number> | null>(() => {
    if (rebalanceMode !== 'newInvestment' || !plan || plan.newMoneyNeeded === null) return null;
    if (newMoneyKind === 'monthly') return plan.allocationWithoutSelling;
    // One-time: what each class must be bought, in proportion when the amount is short; any amount
    // above what is needed is split in the target shares.
    const need = plan.newMoneyNeeded;
    const out = {} as Record<AssetKey, number>;
    for (const a of ASSET_CLASSES) {
      const b = plan.buyWithoutSelling[a.key] || 0;
      out[a.key] = Math.round(need > 0 && oneTimeAmount < need ? oneTimeAmount * b / need : b + Math.max(0, oneTimeAmount - need) * (targetAllocation[a.key] || 0) / 100);
    }
    return out;
  }, [rebalanceMode, plan, newMoneyKind, oneTimeAmount, targetAllocation]);

  // ---- Health score color (semantic tokens: readable as text in both themes) ----
  const healthColor = result.portfolioHealthScore >= 80
    ? c.success
    : result.portfolioHealthScore >= 60
      ? c.info
      : result.portfolioHealthScore >= 40
        ? c.warning
        : c.danger;

  // ---- One chart colour per asset class, the same in every list on this screen ----
  const assetColor = assetColorsOf(c);

  // PDF/Excel use English labels — jsPDF Helvetica doesn't support Indian scripts
  const handleExportPDF = async () => {
    const gradeMap: Record<string, string> = { 'prag.gradeExcellent': 'Excellent', 'prag.gradeGood': 'Good', 'prag.gradeFair': 'Fair', 'prag.gradePoor': 'Poor' };
    const config: ExportConfig = {
      title: 'Portfolio Rebalancing & Allocation Guide',
      inputs: [
        { label: 'Total Portfolio', value: fmtINR(totalPortfolio) },
        { label: 'Risk Appetite', value: risk },
        { label: 'Investment Goal', value: goal },
        { label: 'Horizon', value: `${horizon} years` },
        { label: 'Rebalance Mode', value: rebalanceMode },
      ],
      results: [
        { label: 'Health Score', value: `${result.portfolioHealthScore}/100 (${gradeMap[result.healthGrade] || result.healthGrade})` },
        // the split now and wanted; no expected return or volatility (owner, 29 Nov 2026)
        ...ASSET_CLASSES.map(a => ({ label: `${a.fallbackLabel}: now / target`, value: `${result.currentAllocation[a.key] ?? 0}% / ${targetAllocation[a.key]}%` })),
      ],
      chart: {
        type: 'pie' as const,
        segments: ASSET_CLASSES.filter(a => targetAllocation[a.key] > 0).map(a => ({
          label: a.fallbackLabel,
          value: targetAllocation[a.key],
          color: assetColorsOf(lightColors)[a.key],
        })),
      },
      filename: `FinCalix_PRAG_Report_${dateTag()}`,
    };
    await exportToPDF(config);
  };

  // ---- Export Excel ----
  const handleExportExcel = async () => {
    const config: ExportConfig = {
      title: 'Portfolio Rebalancing & Allocation Guide',
      inputs: [
        { label: 'Total Portfolio', value: fmtINR(totalPortfolio) },
        { label: 'Risk Appetite', value: risk },
        { label: 'Investment Goal', value: goal },
        { label: 'Horizon', value: `${horizon} years` },
      ],
      results: [
        { label: 'Health Score', value: `${result.portfolioHealthScore}/100` },
        ...ASSET_CLASSES.map(a => ({ label: `${a.fallbackLabel}: now / target`, value: `${result.currentAllocation[a.key] ?? 0}% / ${targetAllocation[a.key]}%` })),
      ],
      filename: `FinCalix_PRAG_Report_${dateTag()}`,
    };
    await exportToExcel(config);
  };

  // ---- Render ----
  return (
    <div className="min-h-dvh pb-28 animate-fade-in" style={{ backgroundColor: c.bg, maxWidth: 428, margin: '0 auto' }}>

      {/* ===== HEADER ===== */}
      <div
        className="sticky top-0 z-20 backdrop-blur-xl px-4 pt-14 pb-3 border-b"
        style={{ backgroundColor: c.navBg, borderColor: c.border }}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            aria-label={t('common.back')}
            className="p-2 rounded-xl border"
            style={{ backgroundColor: c.card, borderColor: c.border }}
          >
            <ArrowLeft size={18} style={{ color: c.textMuted }} />
          </button>
          <div>
            <h1 className="text-lg font-bold leading-tight" style={{ color: c.text }}>
              {t('prag.title', 'Asset Rebalancer')}
            </h1>
            <p className="text-[10px] uppercase font-bold tracking-wider" style={{ color: c.textSecondary }}>
              {t('prag.subtitle', 'Portfolio Rebalancing & Allocation Guide')}
            </p>
          </div>
        </div>
      </div>

      <div className="px-4 pt-5 space-y-5">

        {/* ===== SECTION 1: YOUR PROFILE ===== */}
        <motion.div
          {...cardAnim}
          className="p-5 rounded-2xl border space-y-4"
          style={{ backgroundColor: c.card, borderColor: c.border }}
        >
          <div className="flex items-center gap-2 mb-1">
            <PieChart size={16} style={{ color: c.info }} />
            <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: c.text }}>
              {t('prag.yourProfile', 'Your Profile')}
            </h2>
          </div>

          {/* Age Slider */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium" style={{ color: c.textSecondary }}>
                {t('prag.age', 'Age')}
              </label>
              <span className="text-xs font-bold" style={{ color: c.text }}>{age} {t('prag.years', 'years')}</span>
            </div>
            {/* 48 px tall for the finger; the negative margin keeps the row where it was */}
            <input
              type="range" min={18} max={70} value={age}
              onChange={e => setAge(Number(e.target.value))}
              className="w-full h-12 -my-4"
            />
            <div className="flex justify-between text-[10px]" style={{ color: c.textMuted }}>
              <span>18</span><span>70</span>
            </div>
          </div>

          {/* Risk Appetite */}
          <div>
            <label className="text-xs font-medium block mb-2" style={{ color: c.textSecondary }}>
              {t('prag.riskAppetite', 'Risk Appetite')}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {RISK_OPTIONS.map(opt => {
                const active = risk === opt.value;
                return (
                  <button
                    key={opt.value}
                    onClick={() => setRisk(opt.value)}
                    className={`flex flex-col items-center gap-1 py-2.5 px-2 rounded-xl border text-[11px] font-semibold transition-all min-w-0 break-words ${active ? 'bg-brand-blue/10 border-brand-blue text-brand-blue' : 'bg-background border-border text-slate-400'}`}
                  >
                    {opt.icon}
                    {t(opt.labelKey, opt.fallback)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Goal Selector */}
          <div>
            <label className="text-xs font-medium block mb-2" style={{ color: c.textSecondary }}>
              {t('prag.investmentGoal', 'Investment Goal')}
            </label>
            <div className="flex flex-wrap gap-2">
              {GOAL_OPTIONS.map(opt => {
                const active = goal === opt.value;
                return (
                  <button
                    key={opt.value}
                    onClick={() => setGoal(opt.value)}
                    className={`px-3 py-1.5 rounded-full border text-[11px] font-semibold transition-all ${active ? 'bg-brand-green/10 border-brand-green text-brand-green' : 'bg-background border-border text-slate-400'}`}
                  >
                    {t(opt.labelKey, opt.fallback)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Horizon Slider */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium" style={{ color: c.textSecondary }}>
                {t('prag.investmentHorizon', 'Investment Horizon')}
              </label>
              <span className="text-xs font-bold" style={{ color: c.text }}>{horizon} {t('prag.years', 'years')}</span>
            </div>
            <input
              type="range" min={1} max={30} value={horizon}
              onChange={e => setHorizon(Number(e.target.value))}
              className="w-full h-12 -my-4"
            />
            <div className="flex justify-between text-[10px]" style={{ color: c.textMuted }}>
              <span>1 {t('prag.yr', 'yr')}</span><span>30 {t('prag.yrs', 'yrs')}</span>
            </div>
          </div>
        </motion.div>

        {/* ===== SECTION 2: CURRENT PORTFOLIO ===== */}
        <motion.div
          {...cardAnim}
          transition={{ delay: 0.05 }}
          className="p-5 rounded-2xl border space-y-3"
          style={{ backgroundColor: c.card, borderColor: c.border }}
        >
          <div className="flex items-center gap-2 mb-1">
            <BarChart3 size={16} style={{ color: c.accent }} />
            <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: c.text }}>
              {t('prag.currentPortfolio', 'Current Portfolio')}
            </h2>
          </div>

          {ASSET_CLASSES.map(asset => (
            <div key={asset.key} className="flex items-center gap-3">
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center text-sm flex-shrink-0"
                style={{ backgroundColor: assetColor[asset.key] + '20' }}
              >
                {asset.icon}
              </div>
              <div className="flex-1">
                <NumberInput
                  label={t(asset.labelKey, asset.fallbackLabel)}
                  value={holdings[asset.key]}
                  onChange={v => setHolding(asset.key, v)}
                  min={0}
                  max={100000000}
                  prefix="₹"
                />
              </div>
            </div>
          ))}

          {/* Total */}
          <div
            className="flex items-center justify-between p-3 rounded-xl mt-2"
            style={{ backgroundColor: c.bg, borderColor: c.border }}
          >
            <span className="text-xs font-bold uppercase" style={{ color: c.textSecondary }}>
              {t('prag.totalPortfolio', 'Total Portfolio')}
            </span>
            <span className="text-sm font-black" style={{ color: c.text }}>
              {fmtINR(totalPortfolio)}
            </span>
          </div>
        </motion.div>

        {/* ===== SECTION 3: TARGET ALLOCATION ===== */}
        <motion.div
          {...cardAnim}
          transition={{ delay: 0.1 }}
          className="p-5 rounded-2xl border space-y-4"
          style={{ backgroundColor: c.card, borderColor: c.border }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Target size={16} style={{ color: c.success }} />
              <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: c.text }}>
                {t('prag.targetAllocation', 'Target Allocation')}
              </h2>
            </div>
            <button
              onClick={handleAutoSuggest}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold transition-all shrink-0 bg-brand-green/10 text-brand-green border border-brand-green/30"
            >
              <Sparkles size={12} />
              {t('prag.autoSuggest', 'Auto-Suggest')}
            </button>
          </div>

          {ASSET_CLASSES.map(asset => (
            <div key={asset.key}>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold flex items-center gap-1.5" style={{ color: c.textSecondary }}>
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block"
                    style={{ backgroundColor: assetColor[asset.key] }}
                  />
                  {t(asset.labelKey, asset.fallbackLabel)}
                </span>
                {/* The dot carries the asset colour; the figure is plain text so it reads in both themes */}
                <span className="text-xs font-bold" style={{ color: c.text }}>
                  {targetAllocation[asset.key]}%
                </span>
              </div>
              {/* The slider is 48 px tall for the finger (the negative margin keeps the rows close together);
                  its thin track is painted as a 6 px band across the middle. */}
              <input
                type="range"
                min={0} max={100} value={targetAllocation[asset.key]}
                onChange={e => setTarget(asset.key, Number(e.target.value))}
                aria-label={t(asset.labelKey, asset.fallbackLabel)}
                className="w-full h-12 -my-4 appearance-none cursor-pointer bg-transparent bg-no-repeat bg-center"
                style={{
                  accentColor: assetColor[asset.key],
                  backgroundImage: `linear-gradient(to right, ${assetColor[asset.key]} ${targetAllocation[asset.key]}%, ${c.border} ${targetAllocation[asset.key]}%)`,
                  backgroundSize: '100% 6px',
                }}
              />
            </div>
          ))}

          {/* Sum indicator */}
          <div
            className={`flex items-center justify-between gap-2 p-3 rounded-xl border ${targetSum === 100 ? 'bg-brand-green/5 border-brand-green/30 text-brand-green' : 'bg-brand-red/5 border-brand-red/30 text-brand-red'}`}
          >
            <span className="text-xs font-bold">
              {t('prag.totalAllocation', 'Total Allocation')}
            </span>
            <span className="text-sm font-black">
              {targetSum}%
              {targetSum !== 100 && (
                <span className="text-[10px] font-medium ml-1">
                  ({targetSum > 100 ? '+' : ''}{targetSum - 100}%)
                </span>
              )}
            </span>
          </div>
        </motion.div>

        {/* ===== SECTION 4: REBALANCE MODE ===== */}
        <motion.div
          {...cardAnim}
          transition={{ delay: 0.15 }}
          className="p-5 rounded-2xl border space-y-4"
          style={{ backgroundColor: c.card, borderColor: c.border }}
        >
          <div className="flex items-center gap-2 mb-1">
            <BarChart3 size={16} style={{ color: c.info }} />
            <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: c.text }}>
              {t('prag.rebalanceMode', 'Rebalance Mode')}
            </h2>
          </div>

          <div
            className="grid grid-cols-3 gap-1 p-1 rounded-xl"
            style={{ backgroundColor: c.bg }}
          >
            {REBALANCE_MODES.map(m => {
              const active = rebalanceMode === m.value;
              return (
                <button
                  key={m.value}
                  onClick={() => setRebalanceMode(m.value)}
                  className={`py-2 px-2 rounded-lg text-[10px] font-bold transition-all min-w-0 break-words ${active ? 'bg-card text-brand-blue shadow-sm' : 'bg-transparent text-slate-400'}`}
                >
                  {t(m.labelKey, m.fallback)}
                </button>
              );
            })}
          </div>

          {/* What each mode does, in one line (Partial: the 5-point rule it uses). */}
          <p className="text-[11px] leading-snug break-words" style={{ color: c.textSecondary }}>
            {rebalanceMode === 'partial' ? t('prag.partialHelp') : rebalanceMode === 'newInvestment' ? t('prag.newInvestmentHelp') : t('prag.fullHelp')}
          </p>

          {rebalanceMode === 'newInvestment' && (
            <>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl" style={{ backgroundColor: c.bg }} role="group" aria-label={t('prag.newMoneyKind')}>
                {(['monthly', 'oneTime'] as const).map(k => (
                  <button key={k} onClick={() => setNewMoneyKind(k)} aria-pressed={newMoneyKind === k}
                    className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all min-w-0 break-words ${newMoneyKind === k ? 'bg-card text-brand-blue shadow-sm' : 'bg-transparent text-slate-500 dark:text-slate-400'}`}>
                    {k === 'monthly' ? t('prag.newMoneyMonthly') : t('prag.newMoneyOneTime')}
                  </button>
                ))}
              </div>
              {newMoneyKind === 'monthly' ? (
                <NumberInput
                  label={t('prag.newMonthlyInvestment', 'Monthly Investment for Rebalancing')}
                  value={newMonthlyInvestment}
                  onChange={setNewMonthlyInvestment}
                  min={1000}
                  max={10000000}
                  prefix="₹"
                />
              ) : (
                <NumberInput
                  label={t('prag.oneTimeAmount')}
                  value={oneTimeAmount}
                  onChange={setOneTimeAmount}
                  min={1000}
                  max={100000000}
                  prefix="₹"
                />
              )}
            </>
          )}
        </motion.div>

        {/* ===== SECTION 5: RESULTS ===== */}
        {totalPortfolio > 0 && (
          <>
            {/* --- Health Score --- */}
            <motion.div
              {...cardAnim}
              transition={{ delay: 0.2 }}
              className="p-5 rounded-2xl border"
              style={{ backgroundColor: c.card, borderColor: c.border }}
            >
              <div className="flex items-center gap-2 mb-4">
                <Shield size={16} style={{ color: healthColor }} />
                <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: c.text }}>
                  {t('prag.portfolioHealth', 'Portfolio Health')}
                </h2>
              </div>

              <div className="flex items-center gap-5">
                {/* Score circle */}
                <div className="relative w-24 h-24 flex-shrink-0">
                  <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                    <circle cx="50" cy="50" r="42" fill="none" stroke={c.border} strokeWidth="8" />
                    <circle
                      cx="50" cy="50" r="42" fill="none"
                      stroke={healthColor} strokeWidth="8"
                      strokeLinecap="round"
                      strokeDasharray={`${result.portfolioHealthScore * 2.64} 264`}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-black" style={{ color: healthColor }}>
                      {result.portfolioHealthScore}
                    </span>
                    <span className="text-[9px] font-bold uppercase" style={{ color: c.textMuted }}>
                      / 100
                    </span>
                  </div>
                </div>

                {/* Grade + description */}
                <div className="flex-1">
                  <div
                    className="inline-block px-2.5 py-1 rounded-full text-[11px] font-bold mb-2"
                    style={{ backgroundColor: healthColor + '20', color: healthColor }}
                  >
                    {t(result.healthGrade, result.healthGrade.replace('prag.grade', ''))}
                  </div>
                  <p className="text-[11px] leading-snug" style={{ color: c.textSecondary }}>
                    {result.portfolioHealthScore >= 80
                      ? t('prag.healthExcellent', 'Your portfolio is well-diversified and aligned with your goals.')
                      : result.portfolioHealthScore >= 60
                        ? t('prag.healthGood', 'Good portfolio balance. Minor adjustments could improve alignment.')
                        : result.portfolioHealthScore >= 40
                          ? t('prag.healthFair', 'Your portfolio needs attention. Consider rebalancing soon.')
                          : t('prag.healthPoor', 'Portfolio is significantly misaligned. Rebalancing is recommended.')}
                  </p>
                </div>
              </div>
            </motion.div>

            {/* --- Rebalancing Action Table --- */}
            <motion.div
              {...cardAnim}
              transition={{ delay: 0.25 }}
              className="p-5 rounded-2xl border"
              style={{ backgroundColor: c.card, borderColor: c.border }}
            >
              <div className="flex items-center gap-2 mb-4">
                <BarChart3 size={16} style={{ color: c.accent }} />
                <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: c.text }}>
                  {t('prag.rebalancingActions', 'Rebalancing Actions')}
                </h2>
              </div>

              {!targetsOk ? (
                <p className="text-xs font-bold p-3 rounded-xl border break-words" role="status" style={{ color: c.warning, borderColor: c.border, backgroundColor: c.bg }}>
                  {t('prag.targetsMust100', { total: targetSum })}
                </p>
              ) : (
              <div className="space-y-2">
                {/* Table header */}
                <div
                  className="grid grid-cols-5 gap-1 px-3 py-2 rounded-lg text-[9px] font-bold uppercase tracking-wider"
                  style={{ backgroundColor: c.bg, color: c.textMuted }}
                >
                  <span className="col-span-1">{t('prag.asset', 'Asset')}</span>
                  <span className="text-right">{t('prag.current', 'Current')}</span>
                  <span className="text-right">{t('prag.target', 'Target')}</span>
                  <span className="text-center">{t('prag.action', 'Action')}</span>
                  <span className="text-right">{t('prag.amount', 'Amount')}</span>
                </div>

                {result.rebalancingActions.map(engineAct => {
                  // New Investment sells nothing: the row shows what this class gets of the new money.
                  const buyNew = newBuy ? newBuy[engineAct.key as AssetKey] || 0 : 0;
                  const act = newBuy ? { ...engineAct, action: (buyNew > 0 ? 'BUY' : 'HOLD') as 'BUY' | 'HOLD', amount: buyNew } : engineAct;
                  const perMonth = !!newBuy && newMoneyKind === 'monthly' && buyNew > 0;
                  const actionColor = act.action === 'BUY' ? c.success : act.action === 'SELL' ? c.danger : c.textMuted;
                  return (
                    <div
                      key={act.key}
                      className="grid grid-cols-5 gap-1 px-3 py-2.5 rounded-lg border items-center"
                      style={{ borderColor: c.border, backgroundColor: c.bg }}
                    >
                      <span className="col-span-1 flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: c.text }}>
                        <span
                          className="w-2 h-2 rounded-full flex-shrink-0"
                          style={{ backgroundColor: assetColor[act.key as AssetKey] ?? act.color }}
                        />
                        <span className="truncate">{t(`prag.${act.key}`, act.asset)}</span>
                      </span>
                      <span className="text-right text-[11px] font-medium" style={{ color: c.textSecondary }}>
                        {act.currentPercent}%
                      </span>
                      <span className="text-right text-[11px] font-medium" style={{ color: c.textSecondary }}>
                        {act.targetPercent}%
                      </span>
                      <span className="text-center">
                        <span
                          className="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold"
                          style={{ backgroundColor: actionColor + '20', color: actionColor }}
                        >
                          {act.action === 'BUY' ? t('prag.actionBuy', 'BUY') : act.action === 'SELL' ? t('prag.actionSell', 'SELL') : t('prag.actionHold', 'HOLD')}
                        </span>
                      </span>
                      <span className="text-right text-[11px] font-bold" style={{ color: actionColor }}>
                        {act.amount > 0 ? <>{fmtINR(act.amount)}{perMonth && <span className="font-normal">/{t('prag.mo', 'mo')}</span>}</> : '-'}
                      </span>
                    </div>
                  );
                })}
              </div>
              )}

              {/* Partial: the sells and buys of the changed classes do not balance; say so. */}
              {targetsOk && rebalanceMode === 'partial' && Math.abs(partialGap) >= 1 && (
                <p className="mt-3 text-[11px] font-bold break-words" style={{ color: c.textSecondary }} data-partial-gap>
                  {partialGap > 0 ? t('prag.leftToPlace', { amount: fmtINR(partialGap) }) : t('prag.extraNeeded', { amount: fmtINR(-partialGap) })}
                </p>
              )}

              {/* New investment plan (when mode = newInvestment): no selling, so the total must grow */}
              {targetsOk && plan && (
                <div className="mt-4 p-4 rounded-xl border bg-brand-blue/5 border-brand-blue/30">
                  <div className="flex items-center gap-2 mb-2 text-brand-blue">
                    <Info size={14} />
                    <span className="text-xs font-bold">
                      {newMoneyKind === 'monthly' ? t('prag.newInvestmentPlan', 'Monthly Investment Plan') : t('prag.oneTimePlan')}
                    </span>
                  </div>
                  {plan.newMoneyNeeded === null ? (
                    <p className="text-[11px] break-words" style={{ color: c.textSecondary }}>{t('prag.notPossibleWithoutSelling')}</p>
                  ) : (
                    <>
                      <p className="text-[11px] mb-1 break-words" style={{ color: c.textSecondary }}>
                        {t('prag.newMoneyNeeded', { amount: fmtINR(plan.newMoneyNeeded) })}
                      </p>
                      <p className="text-[11px] mb-2 break-words" style={{ color: c.textSecondary }}>
                        {newMoneyKind === 'monthly'
                          ? t('prag.monthsToRebalance', { months: plan.monthsWithoutSelling })
                          : oneTimeAmount >= plan.newMoneyNeeded ? t('prag.oneTimeEnough') : t('prag.oneTimeShort', { amount: fmtINR(oneTimeAmount) })}
                      </p>
                      <div className="space-y-1">
                        {ASSET_CLASSES.filter(a => (newBuy?.[a.key] || 0) > 0).map(a => (
                          <div key={a.key} className="flex items-center justify-between text-[11px]">
                            <span className="flex items-center gap-1.5" style={{ color: c.textSecondary }}>
                              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: assetColor[a.key] }} />
                              {t(a.labelKey, a.fallbackLabel)}
                            </span>
                            <span className="font-bold" style={{ color: c.text }}>
                              {fmtINR(newBuy![a.key])}
                              {newMoneyKind === 'monthly' && <span className="font-normal" style={{ color: c.textMuted }}>/{t('prag.mo', 'mo')}</span>}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </motion.div>

            {/* No expected return, volatility or growth projection (owner, 29 Nov 2026): they came from fixed,
                hidden market return figures per asset class. The screen describes the split only. */}

            {/* --- Smart Insights --- */}
            {result.smartInsights.length > 0 && (
              <motion.div
                {...cardAnim}
                transition={{ delay: 0.4 }}
                className="space-y-2"
              >
                <div className="flex items-center gap-2 mb-1">
                  <Sparkles size={16} style={{ color: c.warning }} />
                  <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: c.text }}>
                    {t('prag.smartInsights', 'Smart Insights')}
                  </h2>
                </div>

                {result.smartInsights.map((insight, idx) => {
                  const toneColor = insight.tone === 'success'
                    ? c.success
                    : insight.tone === 'warning'
                      ? c.warning
                      : c.info;
                  const ToneIcon = insight.tone === 'success'
                    ? TrendingUp
                    : insight.tone === 'warning'
                      ? Info
                      : Info;
                  return (
                    <motion.div
                      key={insight.key}
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.05 * idx }}
                      className="p-4 rounded-xl border flex items-start gap-3"
                      style={{
                        backgroundColor: toneColor + '08',
                        borderColor: toneColor + '30',
                      }}
                    >
                      <ToneIcon size={16} className="flex-shrink-0 mt-0.5" style={{ color: toneColor }} />
                      <p className="text-[11px] leading-snug" style={{ color: c.textSecondary }}>
                        {t(insight.key, insight.text)}
                      </p>
                    </motion.div>
                  );
                })}
              </motion.div>
            )}

            {/* --- Export Buttons --- */}
            <motion.div
              {...cardAnim}
              transition={{ delay: 0.45 }}
              className="grid grid-cols-2 gap-3"
            >
              <button
                onClick={handleExportPDF}
                className="flex items-center justify-center gap-2 py-3 rounded-xl border text-[11px] font-bold transition-all bg-brand-red/5 border-brand-red/30 text-brand-red"
              >
                <Download size={14} />
                {t('prag.exportPDF', 'Export PDF')}
              </button>
              <button
                onClick={handleExportExcel}
                className="flex items-center justify-center gap-2 py-3 rounded-xl border text-[11px] font-bold transition-all bg-brand-green/5 border-brand-green/30 text-brand-green"
              >
                <Download size={14} />
                {t('prag.exportExcel', 'Export Excel')}
              </button>
            </motion.div>
          </>
        )}

        {/* ===== EMPTY STATE ===== */}
        {totalPortfolio === 0 && (
          <motion.div
            {...cardAnim}
            className="p-8 rounded-2xl border text-center"
            style={{ backgroundColor: c.card, borderColor: c.border }}
          >
            <PieChart size={40} className="mx-auto mb-3" style={{ color: c.textMuted }} />
            <p className="text-sm font-semibold mb-1" style={{ color: c.text }}>
              {t('prag.emptyTitle', 'Enter your portfolio holdings')}
            </p>
            <p className="text-xs" style={{ color: c.textSecondary }}>
              {t('prag.emptyDescription', 'Add your current asset values above to see rebalancing recommendations and portfolio health analysis.')}
            </p>
          </motion.div>
        )}

        {/* ===== DISCLAIMER ===== */}
        <DisclaimerComponent module="prag" />
      </div>
    </div>
  );
}
