import { useState, useMemo, useCallback, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useBackClose } from '../../utils/backStack';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, CreditCard, Trash2, Edit3, AlertTriangle,
  CheckCircle2, Clock, Shield, Gift, TrendingUp,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppColors } from '../../theme/useAppColors';
import { readableOn, fillPair } from './expenseColors';
import { formatINR } from '../../utils/calculations';
import { getCreditCardById, deleteCreditCard } from '../../utils/creditCardStorage';
import {
  getUtilization, getUtilizationBarColor, getUtilizationLabel,
  getDailyInterest, getPeriodInterest, getGSTOnInterest,
  getTrueCost, getMinimumDue, getPayoffMonths, getTotalInterest,
  getAnnualFeeROI, getDaysUntilDue, getDueUrgency,
  type CCCard,
} from '../../utils/creditCardCalculations';

// ── Helpers ──────────────────────────────────────────────────────────────────

function SectionTitle({ icon, title, color }: { icon: React.ReactNode; title: string; color: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
      {icon}
      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color }}>{title}</h3>
    </div>
  );
}

// `muted` is the label colour: the caption and the sub-line stay readable on every tint,
// only the value carries the meaning colour.
function StatBox({ label, value, sub, color, bg, muted }: { label: string; value: string; sub?: string; color: string; bg: string; muted: string }) {
  return (
    <div style={{ flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: 10, background: bg }}>
      <div style={{ fontSize: 11, color: muted, marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700, color, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{value}</div>
      {sub && <div style={{ fontSize: 10, color: muted, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

// ── Component ────────────────────────────────────────────────────────────────

export default function CreditCardDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const c = useAppColors();

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  useBackClose(showDeleteConfirm, () => setShowDeleteConfirm(false)); // Android Back closes the confirmation first
  const [daysSincePayment, setDaysSincePayment] = useState(30);
  // null = "not yet initialised"; derived `effectivePayment` below falls back
  // to calc.minDue so the slider never renders an out-of-range value.
  const [customPayment, setCustomPayment] = useState<number | null>(null);

  const card: CCCard | null = useMemo(() => (id ? getCreditCardById(id) : null), [id]);

  // Derived calculations
  const calc = useMemo(() => {
    if (!card) return null;
    const util = getUtilization(card.currentBalance, card.creditLimit);
    const utilLabel = getUtilizationLabel(util);
    const utilBarColor = getUtilizationBarColor(util);
    const available = Math.max(0, card.creditLimit - card.currentBalance);
    const dailyInt = getDailyInterest(card.currentBalance, card.annualInterestRate);
    const minDue = card.minimumDue > 0 ? card.minimumDue : getMinimumDue(card.currentBalance, card.annualInterestRate);
    const stmtBal = card.statementBalance > 0 ? card.statementBalance : card.currentBalance;

    // Payment option 1 — Minimum only
    const minPayoffMonths = getPayoffMonths(card.currentBalance, card.annualInterestRate, minDue);
    const minTotalInterest = getTotalInterest(card.currentBalance, card.annualInterestRate, minDue);

    // Interest calculator
    const interestCalc = getTrueCost(card.currentBalance, card.annualInterestRate, daysSincePayment);

    // Interest-free status
    const dueDay = card.dueDate;
    const stmtDay = card.statementDate;
    const daysUntilDue = getDaysUntilDue(dueDay);
    const dueUrgency = getDueUrgency(daysUntilDue);
    const interestFreeDays = Math.max(0, daysUntilDue);

    // Annual fee ROI
    const feeROI = getAnnualFeeROI(card);

    // Reward points
    const rewardValue = card.pendingRewardPoints * card.rewardValuePerPoint;
    const rewardExpiry = card.rewardExpiryDate
      ? Math.ceil((new Date(card.rewardExpiryDate).getTime() - Date.now()) / 86400000)
      : null;

    return {
      util, utilLabel, utilBarColor, available, dailyInt, minDue, stmtBal,
      minPayoffMonths, minTotalInterest, interestCalc, daysUntilDue, dueUrgency,
      interestFreeDays, stmtDay, feeROI, rewardValue, rewardExpiry,
    };
  }, [card, daysSincePayment]);

  // Slider value — falls back to minDue until the user interacts, so the
  // initial render never shows ₹0 or a value below the slider's `min`.
  const effectivePayment = customPayment ?? calc?.minDue ?? 0;

  // Custom payment derived
  const customCalc = useMemo(() => {
    if (!card || !calc) return null;
    const months = getPayoffMonths(card.currentBalance, card.annualInterestRate, effectivePayment);
    const interest = getTotalInterest(card.currentBalance, card.annualInterestRate, effectivePayment);
    const savingsVsMin = calc.minTotalInterest === Infinity ? Infinity : calc.minTotalInterest - interest;
    return { months, interest, savingsVsMin };
  }, [card, calc, effectivePayment]);

  // If the user already picked a custom payment and then edits the card so
  // minDue/stmtBal move, clamp their stale value back into the new range.
  useEffect(() => {
    if (!calc || customPayment === null) return;
    if (customPayment < calc.minDue || customPayment > calc.stmtBal) {
      setCustomPayment(calc.minDue);
    }
  }, [calc?.minDue, calc?.stmtBal, customPayment]);

  const handleDelete = useCallback(() => {
    if (!id) return;
    deleteCreditCard(id);
    navigate('/expenses?tab=creditCards', { replace: true });
  }, [id, navigate]);

  // ── Not found ──────────────────────────────────────────────────────────────
  if (!card || !calc) {
    return (
      <div style={{ minHeight: '100vh', background: c.bg, padding: 20, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <CreditCard size={48} color={c.textMuted} />
        <p style={{ color: c.textSecondary, marginTop: 12 }}>{t('cc.notFound', 'Card not found')}</p>
        <button onClick={() => navigate('/expenses?tab=creditCards', { replace: true })} style={{ marginTop: 16, padding: '8px 20px', borderRadius: 8, background: c.info, color: c.bg, border: 'none', cursor: 'pointer' }}>
          {t('cc.goBack', 'Go Back')}
        </button>
      </div>
    );
  }

  const sectionBg = c.card;
  // The card face keeps the user's colour; its text is white or dark, whichever passes.
  const face = fillPair(card.cardColor);
  const sectionStyle: React.CSSProperties = { background: sectionBg, borderRadius: 14, padding: 16, marginBottom: 14, border: `1px solid ${c.border}` };

  return (
    <div style={{ minHeight: '100vh', background: c.bg, paddingBottom: 40 }}>
      {/* Header */}
      <div style={{ position: 'sticky', top: 0, zIndex: 20, background: c.navBg, backdropFilter: 'blur(12px)', padding: '56px 16px 12px', display: 'flex', alignItems: 'center', gap: 12, borderBottom: `1px solid ${c.border}` }}>
        <button onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: c.text, padding: 4 }}>
          <ArrowLeft size={22} />
        </button>
        <h2 style={{ flex: 1, margin: 0, fontSize: 17, fontWeight: 700, color: c.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {card.cardName || t('cc.cardDetail', 'Card Detail')}
        </h2>
      </div>

      <div style={{ padding: '16px 16px 0' }}>
        {/* ── Section A: Card Health Overview ──────────────────────────────────── */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
          {/* Card graphic */}
          <div style={{
            background: face.bg,
            borderRadius: 16, padding: '20px 20px 16px', color: face.fg, marginBottom: 14,
            boxShadow: `0 4px 20px ${card.cardColor}44`, position: 'relative', overflow: 'hidden',
          }}>
            <div style={{ position: 'absolute', top: -30, right: -30, width: 120, height: 120, borderRadius: '50%', background: 'rgba(255,255,255,0.08)' }} />
            <div style={{ fontSize: 12, marginBottom: 4 }}>{card.bankName}</div>
            <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: 4, marginBottom: 16 }}>
              **** **** **** {card.last4Digits || '0000'}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
              <div>
                <div style={{ fontSize: 10 }}>{card.cardNetwork}</div>
                <div style={{ fontSize: 11 }}>{t('cc.due', 'Due')}: {calc.daysUntilDue}d</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 10 }}>{t('cc.balance', 'Balance')}</div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>{formatINR(card.currentBalance)}</div>
              </div>
            </div>
          </div>

          {/* Live stats */}
          <div style={sectionStyle}>
            <SectionTitle icon={<Shield size={16} color={c.info} />} title={t('cc.cardHealth', 'Card Health')} color={c.text} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              <StatBox label={t('cc.limit', 'Limit')} value={formatINR(card.creditLimit)} color={c.text} bg={c.inputBg} muted={c.textSecondary} />
              <StatBox label={t('cc.available', 'Available')} value={formatINR(calc.available)} color={c.text} bg={c.inputBg} muted={c.textSecondary} />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              <StatBox label={t('cc.apr', 'APR')} value={`${card.annualInterestRate}%`} color={c.text} bg={c.inputBg} muted={c.textSecondary} />
              <StatBox label={t('cc.dailyInterest', 'Daily Interest')} value={formatINR(calc.dailyInt)} sub={t('cc.running', 'running')} color={c.text} bg={c.inputBg} muted={c.textSecondary} />
            </div>
            {/* Utilization bar */}
            <div style={{ marginTop: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontSize: 12, color: c.textSecondary }}>{t('cc.utilization', 'Utilization')}</span>
                <span style={{ fontSize: 12, fontWeight: 700, color: readableOn(calc.utilLabel.color, c.card) }}>{calc.util}% — {t(calc.utilLabel.labelKey, calc.utilLabel.label)}</span>
              </div>
              <div style={{ height: 8, borderRadius: 4, background: c.inputBg, overflow: 'hidden' }}>
                <motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(calc.util, 100)}%` }} transition={{ duration: 0.6 }} style={{ height: '100%', borderRadius: 4, background: calc.utilBarColor }} />
              </div>
            </div>
          </div>
        </motion.div>

        {/* ── Section B: Payment Planning ─────────────────────────────────────── */}
        <motion.div style={sectionStyle} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
          <SectionTitle icon={<TrendingUp size={16} color={c.success} />} title={t('cc.paymentPlanning', 'Payment Planning')} color={c.text} />

          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
            {/* Option 1 — Minimum */}
            <div style={{ flex: 1, padding: 10, borderRadius: 10, background: c.inputBg, border: `1px solid ${c.danger}44` }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: c.danger, marginBottom: 4 }}>{t('cc.minOnly', 'MINIMUM DUE')}</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: c.text }}>{formatINR(calc.minDue)}</div>
              <div style={{ fontSize: 10, color: c.textSecondary, marginTop: 4 }}>
                {calc.minPayoffMonths === Infinity
                  ? t('cc.neverPayoff', 'Never pays off')
                  : `${calc.minPayoffMonths} ${t('cc.months', 'months')}`}
              </div>
              <div style={{ fontSize: 10, color: c.textSecondary }}>
                {calc.minTotalInterest === Infinity
                  ? t('cc.infiniteInterest', 'Infinite interest')
                  : `${t('cc.interest', 'Interest')}: ${formatINR(calc.minTotalInterest)}`}
              </div>
              <div style={{ fontSize: 9, fontWeight: 700, color: c.danger, marginTop: 4, display: 'flex', alignItems: 'center', gap: 3 }}>
                <AlertTriangle size={10} /> {t('cc.minWarning', { apr: card.annualInterestRate, interest: formatINR(calc.minTotalInterest), months: calc.minPayoffMonths, defaultValue: 'Paying only minimum at {{apr}}% APR will cost {{interest}} in interest over {{months}} months' })}
              </div>
            </div>

            {/* Option 2 — Full statement */}
            <div style={{ flex: 1, padding: 10, borderRadius: 10, background: c.inputBg, border: `1px solid ${c.success}88` }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: c.success, marginBottom: 4 }}>{t('cc.fullStmt', 'FULL STATEMENT')}</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: c.text }}>{formatINR(calc.stmtBal)}</div>
              <div style={{ fontSize: 10, color: c.success, marginTop: 4 }}>{t('cc.noInterest', 'No interest charged')}</div>
              <div style={{ marginTop: 6, background: c.success, color: c.bg, fontSize: 9, fontWeight: 700, padding: '2px 8px', borderRadius: 4, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <CheckCircle2 size={10} /> {t('cc.bestOption', 'BEST OPTION')}
              </div>
            </div>
          </div>

          {/* Option 3 — Custom */}
          <div style={{ padding: 12, borderRadius: 10, background: c.inputBg, border: `1px solid ${c.border}` }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: c.info, marginBottom: 6 }}>{t('cc.customPayment', 'CUSTOM PAYMENT')}</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: c.text, marginBottom: 6 }}>{formatINR(effectivePayment)}</div>
            <input
              type="range"
              min={calc.minDue}
              max={Math.max(calc.stmtBal, calc.minDue + 1)}
              value={effectivePayment}
              onChange={e => setCustomPayment(Number(e.target.value))}
              style={{ width: '100%', height: 48, accentColor: c.info }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: c.textMuted, marginTop: 2 }}>
              <span>{formatINR(calc.minDue)}</span>
              <span>{formatINR(calc.stmtBal)}</span>
            </div>
            {customCalc && (
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 10, color: c.textSecondary }}>
                    {t('cc.payoffIn', { months: customCalc.months === Infinity ? '---' : customCalc.months, defaultValue: 'Payoff in {{months}} months' })}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: c.text }}>
                    {customCalc.months === Infinity ? '---' : `${customCalc.months} ${t('cc.months', 'months')}`}
                  </div>
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 10, color: c.textSecondary }}>
                    {t('cc.totalInterest', { amount: customCalc.interest === Infinity ? '---' : formatINR(customCalc.interest), defaultValue: 'Total interest: {{amount}}' })}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: c.text }}>
                    {customCalc.interest === Infinity ? '---' : formatINR(customCalc.interest)}
                  </div>
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 10, color: c.textSecondary }}>
                    {t('cc.savings', { amount: (customCalc.savingsVsMin === Infinity || customCalc.interest === Infinity) ? '---' : formatINR(Math.max(0, customCalc.savingsVsMin)), defaultValue: 'Saves {{amount}} vs minimum' })}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: c.success }}>
                    {customCalc.savingsVsMin === Infinity || customCalc.interest === Infinity ? '---' : formatINR(Math.max(0, customCalc.savingsVsMin))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </motion.div>

        {/* ── Section C: Interest Calculator ──────────────────────────────────── */}
        <motion.div style={sectionStyle} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
          <SectionTitle icon={<Clock size={16} color={c.warning} />} title={t('cc.interestCalc', 'Interest Calculator (Live)')} color={c.text} />

          <div style={{ marginBottom: 10 }}>
            <label style={{ fontSize: 11, color: c.textSecondary, display: 'block', marginBottom: 4 }}>
              {t('cc.daysSincePayment', 'Days since last payment')}
            </label>
            <input
              type="number"
              min={0}
              max={365}
              value={daysSincePayment}
              onChange={e => setDaysSincePayment(Math.max(0, Number(e.target.value)))}
              style={{ width: 80, padding: '6px 10px', borderRadius: 8, border: `1px solid ${c.border}`, background: c.inputBg, color: c.text, fontSize: 14, fontWeight: 600 }}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <StatBox label={t('cc.interestAccrued', 'Interest Accrued')} value={formatINR(calc.interestCalc.interest)} color={c.text} bg={c.inputBg} muted={c.textSecondary} />
            <StatBox label={t('cc.gst18', 'GST @18%')} value={formatINR(calc.interestCalc.gst)} color={c.text} bg={c.inputBg} muted={c.textSecondary} />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <StatBox label={t('cc.totalCharge', 'Total Charge')} value={formatINR(calc.interestCalc.total)} color={readableOn(c.danger, c.card, 4.5, 0.12)} bg={`${c.danger}1a`} muted={c.textSecondary} />
            <StatBox label={t('cc.trueAPR', 'True APR (incl GST)')} value={`${calc.interestCalc.trueAPR}%`} color={c.text} bg={c.inputBg} muted={c.textSecondary} />
          </div>

          {/* Interest-free period */}
          <div style={{ marginTop: 12, padding: 10, borderRadius: 8, background: `${calc.interestFreeDays > 0 ? c.success : c.danger}1a`, display: 'flex', alignItems: 'center', gap: 8 }}>
            {calc.interestFreeDays > 0 ? <CheckCircle2 size={16} color={c.success} /> : <AlertTriangle size={16} color={c.danger} />}
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: readableOn(calc.interestFreeDays > 0 ? c.success : c.danger, c.card, 4.5, 0.12) }}>
                {calc.interestFreeDays > 0
                  ? t('cc.interestFreeActive', { days: calc.interestFreeDays, defaultValue: 'Active — {{days}} days remaining' })
                  : t('cc.interestFreeExpired', 'Interest-free period expired')}
              </div>
              <div style={{ fontSize: 10, color: c.textSecondary }}>
                {calc.interestFreeDays > 0
                  ? t('cc.daysRemaining', { days: calc.interestFreeDays, defaultValue: '{{days}} days left' })
                  : t('cc.interestRunning', 'Interest is being charged on outstanding balance')}
              </div>
            </div>
          </div>
        </motion.div>

        {/* ── Section D: Annual Fee ROI ──────────────────────────────────────── */}
        <motion.div style={sectionStyle} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
          <SectionTitle icon={<TrendingUp size={16} color={c.accent} />} title={t('cc.annualFeeROI', 'Annual Fee ROI')} color={c.text} />

          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <StatBox label={t('cc.feeWithGST', 'Fee + GST')} value={formatINR(calc.feeROI.feeWithGst)} color={c.text} bg={c.inputBg} muted={c.textSecondary} />
            <StatBox
              label={t('cc.waiverThreshold', 'Waiver Threshold')}
              value={card.feeWaiverSpend > 0 ? formatINR(card.feeWaiverSpend) : t('cc.na', 'N/A')}
              color={c.text}
              bg={c.inputBg}
              muted={c.textSecondary}
            />
          </div>

          {/* Waiver progress */}
          {card.feeWaiverSpend > 0 && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: c.textSecondary }}>{t('cc.waiverProgress', 'Waiver Progress')}</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: calc.feeROI.feeWaived ? c.success : c.warning }}>
                  {calc.feeROI.feeWaiverProgress}%
                </span>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: c.inputBg, overflow: 'hidden' }}>
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${calc.feeROI.feeWaiverProgress}%` }}
                  transition={{ duration: 0.6 }}
                  style={{ height: '100%', borderRadius: 3, background: calc.feeROI.feeWaived ? c.success : c.warning }}
                />
              </div>
              <div style={{ fontSize: 10, color: c.textMuted, marginTop: 2 }}>
                {formatINR(card.annualSpend)} / {formatINR(card.feeWaiverSpend)}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <StatBox label={t('cc.estRewards', 'Est. Rewards')} value={formatINR(calc.feeROI.estimatedRewards)} color={c.text} bg={c.inputBg} muted={c.textSecondary} />
            <StatBox
              label={t('cc.netValue', 'Net Value')}
              value={formatINR(calc.feeROI.netValue)}
              color={readableOn(calc.feeROI.netValue >= 0 ? c.success : c.danger, c.card, 4.5, 0.12)}
              bg={`${calc.feeROI.netValue >= 0 ? c.success : c.danger}1a`}
              muted={c.textSecondary}
            />
          </div>

          {/* Verdict badge */}
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 14px', borderRadius: 8,
            background: calc.feeROI.verdict === 'KEEP' ? c.success : c.danger, color: c.bg, fontWeight: 700, fontSize: 12,
          }}>
            {calc.feeROI.verdict === 'KEEP' ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
            {t('cc.verdict', 'Verdict')}: {calc.feeROI.verdict === 'KEEP' ? t('cc.keep', 'KEEP') : t('cc.review', 'REVIEW')}
          </div>
        </motion.div>

        {/* ── Section E: Reward Points Tracker ───────────────────────────────── */}
        {card.rewardType !== 'none' && (
          <motion.div style={sectionStyle} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }}>
            <SectionTitle icon={<Gift size={16} color={c.warning} />} title={t('cc.rewardTracker', 'Reward Points Tracker')} color={c.text} />

            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <StatBox
                label={t('cc.pendingPoints', 'Pending Points')}
                value={card.pendingRewardPoints.toLocaleString('en-IN')}
                sub={`${t('cc.worth', 'Worth')} ${formatINR(calc.rewardValue)}`}
                color={c.text}
                bg={c.inputBg}
                muted={c.textSecondary}
              />
              <StatBox
                label={t('cc.rewardType', 'Type')}
                value={card.rewardType.charAt(0).toUpperCase() + card.rewardType.slice(1)}
                sub={`${card.baseRewardRate}${card.rewardType === 'cashback' ? '%' : 'x'} ${t('cc.base', 'base')}`}
                color={c.text}
                bg={c.inputBg}
                muted={c.textSecondary}
              />
            </div>

            {/* Expiry warning */}
            {calc.rewardExpiry !== null && calc.rewardExpiry > 0 && calc.rewardExpiry < 60 && card.pendingRewardPoints > 0 && (
              <div style={{
                padding: 10, borderRadius: 8, display: 'flex', alignItems: 'center', gap: 8,
                background: `${c.danger}1a`,
              }}>
                <AlertTriangle size={16} color={c.danger} />
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: readableOn(c.danger, c.card, 4.5, 0.12) }}>
                    {t('cc.rewardsExpiring', 'Points expiring soon!')}
                  </div>
                  <div style={{ fontSize: 10, color: c.textSecondary }}>
                    {formatINR(calc.rewardValue)} {t('cc.expiresIn', 'expires in')} {calc.rewardExpiry} {t('cc.days', 'days')}
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        )}

        {/* ── Section F: Actions ─────────────────────────────────────────────── */}
        <motion.div style={sectionStyle} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              onClick={() => navigate(`/expenses/credit-cards/add?edit=${card.id}`)}
              style={{
                flex: 1, padding: '12px 0', borderRadius: 10, border: `1px solid ${c.border}`,
                background: c.inputBg, color: c.text, fontWeight: 600, fontSize: 14,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              }}
            >
              <Edit3 size={16} /> {t('cc.editCard', 'Edit Card')}
            </button>
            <button
              onClick={() => setShowDeleteConfirm(true)}
              style={{
                flex: 1, padding: '12px 0', borderRadius: 10, border: `1px solid ${c.danger}44`,
                background: `${c.danger}1a`, color: readableOn(c.danger, c.card, 4.5, 0.12), fontWeight: 600, fontSize: 14,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              }}
            >
              <Trash2 size={16} /> {t('cc.deleteCard', 'Delete Card')}
            </button>
          </div>
        </motion.div>
      </div>

      {/* ── Delete Confirmation Modal ──────────────────────────────────────────── */}
      <AnimatePresence>
        {showDeleteConfirm && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ position: 'fixed', inset: 0, zIndex: 100, background: c.overlay, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
            onClick={() => setShowDeleteConfirm(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }}
              onClick={e => e.stopPropagation()}
              style={{ background: c.card, borderRadius: 16, padding: 24, maxWidth: 340, width: '100%', textAlign: 'center', border: `1px solid ${c.border}` }}
            >
              <Trash2 size={36} color={c.danger} style={{ marginBottom: 12 }} />
              <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 700, color: c.text }}>
                {t('cc.confirmDelete', 'Delete this card?')}
              </h3>
              <p style={{ margin: '0 0 20px', fontSize: 13, color: c.textSecondary }}>
                {t('cc.deleteWarning', 'This will permanently remove all data for')} <strong>{card.cardName}</strong>.
              </p>
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: `1px solid ${c.border}`, background: c.inputBg, color: c.text, fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
                >
                  {t('cc.cancel', 'Cancel')}
                </button>
                <button
                  onClick={handleDelete}
                  style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: 'none', background: c.danger, color: c.bg, fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
                >
                  {t('cc.confirmDeleteBtn', 'Yes, Delete')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
