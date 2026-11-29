import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChevronDown, ChevronUp, FileText, BrainCircuit, AlertTriangle, TrendingUp, CreditCard, Banknote } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatINR } from '../utils/calculations';
import { exportToPDF, exportToExcel, type ExportConfig, dateTag } from '../utils/exportReport';
import NumberInput from '../components/NumberInput';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { useHistoryTracker } from '../hooks/useHistoryTracker';
import { useAppColors } from '../theme/useAppColors';
import { getDailyInterest, getPeriodInterest, getGSTOnInterest, getTrueCost, getCashAdvanceCost, getMinimumDue } from '../utils/creditCardCalculations';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';
import { getAllCreditCards } from '../utils/creditCardStorage';
import { useCibil } from '../context/CibilContext';
import CibilAdvisoryCard from '../components/CibilAdvisoryCard';
import CibilBadge from '../components/CibilBadge';

const fmtINR = (v: number) => formatINR(Math.round(v));

interface Insight { text: string; tone: 'warning' | 'success' | 'info' }

function generateCCInsights(balance: number, rate: number, days: number, includeGST: boolean, t: (k: string, fb: string, opts?: Record<string, unknown>) => string): Insight[] {
    const out: Insight[] = [];
    if (balance <= 0) return out;
    const daily = getDailyInterest(balance, rate);
    const periodInt = getPeriodInterest(balance, rate, days);
    const gst = includeGST ? getGSTOnInterest(periodInt) : 0;
    const total = periodInt + gst;
    const trueAPR = includeGST ? Math.round(rate * 1.18 * 100) / 100 : rate;

    if (daily > 10) out.push({ text: t('ccInterest.insightDaily', 'You are paying INR {{daily}}/day in interest on your outstanding balance.', { daily: Math.round(daily) }), tone: 'warning' });
    if (trueAPR > 40)
        out.push({ text: t('ccInterest.insightHighAPR', 'An interest + GST rate of {{apr}}% a year is very high.', { apr: trueAPR }), tone: 'warning' });
    if (balance >= 50000)
        out.push({ text: t('ccInterest.insightPayFull', 'Paying the full balance saves you {{amount}} in finance charges this period.', { amount: fmtINR(total) }), tone: 'success' });
    if (days > 45)
        out.push({ text: t('ccInterest.insightLongOutstanding', '{{days}} days outstanding significantly increases your interest burden.', { days }), tone: 'info' });
    if (includeGST && gst > 100)
        out.push({ text: t('ccInterest.insightGST', 'GST alone adds {{amount}} to your finance charges.', { amount: fmtINR(gst) }), tone: 'info' });
    return out;
}

export default function CreditCardInterestCalculator() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const c = useAppColors();
    const { profile: cibilProfile } = useCibil();
    const cibilScore = cibilProfile?.isNTC ? 0 : (cibilProfile?.score ?? 0);

    // ── Saved cards for quick-load ──
    const savedCards = getAllCreditCards().filter(cc => cc.isActive);

    // ── Core Inputs ──
    const [balance, setBalance] = useState(50000);
    // A plain starting number; the user types the rate from their own card statement.
    const [rate, setRate] = useState(42);
    const [days, setDays] = useState(30);
    const [includeGST, setIncludeGST] = useState(true);

    // ── Cash Advance ──
    const [showCashAdvance, setShowCashAdvance] = useState(false);
    const [caAmount, setCaAmount] = useState(10000);
    const [caFeePercent, setCaFeePercent] = useState(2.5);
    const [caDays, setCaDays] = useState(30);

    // ── Calculations ──
    const result = useMemo(() => {
        const dailyInt = getDailyInterest(balance, rate);
        const periodInt = getPeriodInterest(balance, rate, days);
        const gst = includeGST ? getGSTOnInterest(periodInt) : 0;
        const totalCharge = periodInt + gst;
        const costPerMonth = days > 0 ? (totalCharge / days) * 30 : 0;
        const trueAPR = includeGST ? Math.round(rate * 1.18 * 100) / 100 : rate;
        return { dailyInt, periodInt, gst, totalCharge, costPerMonth, trueAPR };
    }, [balance, rate, days, includeGST]);

    // Indian CC rule: if you don't pay FULL statement, interest is on the ENTIRE
    // original balance (grace period is lost). Only 100% payment = zero interest.
    const scenarios = useMemo(() => {
        const pcts = [1, 0.8, 0.5, 0.05];
        const labels = [t('ccInterest.payFull', 'Full (100%)'), '80%', '50%', t('ccInterest.payMin', 'Min (5%)')];
        // Interest on the full balance for the period (the interest-free period is lost on any part payment)
        const fullBalanceInt = getPeriodInterest(balance, rate, days);
        const fullBalanceGst = includeGST ? getGSTOnInterest(fullBalanceInt) : 0;
        return pcts.map((pct, i) => {
            const paid = Math.round(balance * pct);
            const remaining = balance - paid;
            // Full payment = no interest (grace period preserved)
            // Any partial payment = interest on FULL balance (grace period lost)
            const interestCharged = pct >= 1 ? 0 : fullBalanceInt;
            const gstCharged = pct >= 1 ? 0 : fullBalanceGst;
            const totalOwed = remaining + interestCharged + gstCharged;
            return { label: labels[i], pct, remaining: Math.round(remaining), charged: Math.round(interestCharged + gstCharged), total: Math.round(totalOwed) };
        });
    }, [balance, rate, days, includeGST, t]);

    const caResult = useMemo(() => getCashAdvanceCost(caAmount, caFeePercent, rate, caDays), [caAmount, caFeePercent, rate, caDays]);

    const insights = useMemo(() => generateCCInsights(balance, rate, days, includeGST, t), [balance, rate, days, includeGST, t]);

    // ── Debt-Free Timeline ──
    const debtTimeline = useMemo(() => {
        if (balance <= 0) return [];
        const r = rate / 100 / 12;
        const paymentLevels = [
            { label: t('loanUi.payFixed5', 'Fixed 5% of today\'s balance'), pct: 0.05 },
            { label: t('loanUi.payPctBalance', '{{pct}}% of balance', { pct: 10 }), pct: 0.10 },
            { label: t('loanUi.payPctBalance', '{{pct}}% of balance', { pct: 25 }), pct: 0.25 },
            { label: t('loanUi.payFullStatement', 'Full statement'), pct: 1.0 },
        ];
        return paymentLevels.map(({ label, pct }) => {
            const payment = Math.max(Math.round(balance * pct), 200);
            if (pct >= 1) return { label, payment, months: 1, totalInterest: 0, totalPaid: balance };
            if (r <= 0) { const m0 = Math.ceil(balance / payment); return { label, payment, months: m0, totalInterest: 0, totalPaid: balance }; }
            const rEff = includeGST ? r * 1.18 : r;
            if (payment <= balance * rEff) return { label, payment, months: Infinity, totalInterest: Infinity, totalPaid: Infinity };
            let bal = balance, totalInt = 0, m = 0;
            while (bal > 0.5 && m < 600) {
                const interest = bal * r;
                const gst = includeGST ? interest * 0.18 : 0;
                totalInt += interest + gst;
                bal = bal + interest + gst - payment;
                m++;
            }
            return { label, payment, months: m, totalInterest: Math.round(totalInt), totalPaid: Math.round(balance + totalInt) };
        });
    }, [balance, rate, includeGST, t]);

    // ── Debt-free-by-target (reverse solve) ──
    // "I want this cleared in N months → what do I pay?" Closed-form annuity
    // payment on the effective monthly rate (interest + GST when enabled).
    const [targetPayoffMonths, setTargetPayoffMonths] = useState(12);
    const targetPayoff = useMemo(() => {
        if (balance <= 0 || rate <= 0) return null;
        const m = Math.max(1, Math.min(120, targetPayoffMonths));
        const reff = (rate / 100 / 12) * (includeGST ? 1.18 : 1);
        const pow = Math.pow(1 + reff, m);
        const payment = balance * reff * pow / (pow - 1);
        return { m, payment: Math.ceil(payment), totalInterest: Math.round(payment * m - balance) };
    }, [balance, rate, includeGST, targetPayoffMonths]);

    // ── The Minimum-Due Trap ──
    // Banks bill the minimum as a % of CURRENT outstanding (≈5%, ₹200 floor),
    // so the payment shrinks with the balance and barely dents principal —
    // unlike the fixed-payment rows in debtTimeline above. This simulates the
    // real billing behaviour to show the true cost of "just paying min due".
    const minDueTrap = useMemo(() => {
        if (balance <= 0 || rate <= 0) return null;
        // The minimum due is the same rule as the Credit Card Payoff calculator (getMinimumDue: the larger of
        // 5% of what is owed and the month's interest + 1%, at least ₹200), worked out on the balance after
        // this month's interest + GST, so both screens give the same months and interest for one card.
        const r = rate / 100 / 12;
        let bal = balance, totalInt = 0, m = 0;
        // Up to 100 years (the util's PAYOFF_MONTHS_CAP): 60% + GST takes 647 months, so a 600-month stop
        // wrongly said "never clears" for a balance the minimum does clear.
        while (bal > 1 && m < 1200) {
            const interest = bal * r;
            const gst = includeGST ? interest * 0.18 : 0;
            totalInt += interest + gst;
            bal += interest + gst;
            const payment = Math.min(getMinimumDue(bal, rate), bal);
            if (payment <= interest + gst) return { months: Infinity, totalInterest: Infinity, neverEnds: true };
            bal -= payment;
            m++;
        }
        return { months: m, totalInterest: Math.round(totalInt), neverEnds: bal > 1 };
    }, [balance, rate, includeGST]);

    // ── History Tracking ──
    const savedInputs = useMemo(() => ({ balance, rate, days, includeGST, caAmount, caFeePercent, caDays }), [balance, rate, days, includeGST, caAmount, caFeePercent, caDays]);
    useHistoryTracker(
        'CC Interest Calculator',
        savedInputs,
        { totalCharge: result.totalCharge, trueAPR: result.trueAPR },
        result.totalCharge,
        { calculatorId: 'cc-interest', labels: { primary: 'ccInterest.totalCharge', balance: 'ccInterest.balance', rate: 'ccInterest.rate', days: 'ccInterest.days', includeGST: 'ccInterest.gstToggle', caAmount: 'ccInterest.caAmount', caFeePercent: 'ccInterest.caFee', caDays: 'ccInterest.caDays', trueAPR: 'ccInterest.effectiveRate' } },
    );
    useSavedPrefill('cc-interest', (v) => {
        // Older entries have only balance, rate, days and the GST switch; the cash advance keeps its defaults.
        setBalance(savedNumber(v.balance, balance)); setRate(savedNumber(v.rate, rate)); setDays(savedNumber(v.days, days));
        if (typeof v.includeGST === 'boolean') setIncludeGST(v.includeGST);
        setCaAmount(savedNumber(v.caAmount, caAmount)); setCaFeePercent(savedNumber(v.caFeePercent, caFeePercent)); setCaDays(savedNumber(v.caDays, caDays));
    });

    // ── Export ──
    const handleDownloadPDF = async () => {
        const tag = dateTag();
        const config: ExportConfig = {
            title: 'Credit Card Interest Calculator Report',
            inputs: [
                { label: 'Outstanding Balance', value: `INR ${balance.toLocaleString('en-IN')}` },
                { label: 'Annual Interest Rate', value: `${rate}% p.a.` },
                { label: 'Days Since Payment', value: `${days} days` },
                { label: 'GST Included', value: includeGST ? 'Yes (18%)' : 'No' },
            ],
            results: [
                { label: 'Daily Interest', value: `INR ${Math.round(result.dailyInt).toLocaleString('en-IN')}` },
                { label: 'Interest for Period', value: `INR ${Math.round(result.periodInt).toLocaleString('en-IN')}` },
                { label: 'GST (18%)', value: `INR ${Math.round(result.gst).toLocaleString('en-IN')}` },
                { label: 'Total Finance Charge', value: `INR ${Math.round(result.totalCharge).toLocaleString('en-IN')}` },
                { label: includeGST ? 'Interest + GST rate' : 'Interest rate', value: `${result.trueAPR}% p.a.` },
            ],
            projectionTitle: 'Payment Scenarios',
            projectionColumns: ['If you pay', 'Interest + GST charged', 'You will owe next'],
            projectionRows: scenarios.map(s => [s.label, `INR ${s.charged.toLocaleString('en-IN')}`, `INR ${s.total.toLocaleString('en-IN')}`]),
            notes: 'Interest calculated using Indian daily balance method. GST at 18% applies to finance charges and fees.',
            filename: `FinCalix_CC_Interest_${tag}`,
        };
        await exportToPDF(config);
    };

    const handleDownloadExcel = async () => {
        const tag = dateTag();
        const config: ExportConfig = {
            title: 'Credit Card Interest Calculator Report',
            inputs: [
                { label: 'Outstanding Balance', value: `INR ${balance.toLocaleString('en-IN')}` },
                { label: 'Annual Interest Rate', value: `${rate}% p.a.` },
                { label: 'Days Since Payment', value: `${days} days` },
                { label: 'GST Included', value: includeGST ? 'Yes (18%)' : 'No' },
            ],
            results: [
                { label: 'Daily Interest', value: `INR ${Math.round(result.dailyInt).toLocaleString('en-IN')}` },
                { label: 'Interest for Period', value: `INR ${Math.round(result.periodInt).toLocaleString('en-IN')}` },
                { label: 'GST (18%)', value: `INR ${Math.round(result.gst).toLocaleString('en-IN')}` },
                { label: 'Total Finance Charge', value: `INR ${Math.round(result.totalCharge).toLocaleString('en-IN')}` },
                { label: includeGST ? 'Interest + GST rate' : 'Interest rate', value: `${result.trueAPR}% p.a.` },
            ],
            projectionTitle: 'Payment Scenarios',
            projectionColumns: ['If you pay', 'Interest + GST charged', 'You will owe next'],
            projectionRows: scenarios.map(s => [s.label, `INR ${s.charged.toLocaleString('en-IN')}`, `INR ${s.total.toLocaleString('en-IN')}`]),
            filename: `FinCalix_CC_Interest_${tag}`,
        };
        await exportToExcel(config);
    };

    // ── Render ──
    return (
        <div className="min-h-dvh bg-background pb-28 animate-fade-in" style={{ maxWidth: 428, margin: '0 auto' }}>
            {/* Header */}
            <div className="sticky top-0 z-20 bg-background/80 backdrop-blur-xl px-4 pt-14 pb-3 border-b border-border">
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border hover:bg-muted transition-all">
                        <ArrowLeft size={18} className="text-muted-foreground" />
                    </button>
                    <div>
                        <h1 className="text-lg font-bold text-foreground leading-tight">{t('ccInterest.title', 'CC Interest Calculator')}</h1>
                        <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">{t('ccInterest.subtitle', 'Credit Card Finance Charges')}</p>
                    </div>
                </div>
            </div>

            <div className="px-4 pt-5 space-y-5">
                {/* Load from My Cards */}
                {savedCards.length > 0 && (
                    <div className="rounded-2xl border overflow-hidden" style={{ borderColor: c.border, background: c.card }}>
                        <p className="px-4 pt-3 text-[10px] font-bold uppercase tracking-wider" style={{ color: c.textMuted }}>
                            {t('ccInterest.loadFromCards', 'Load from My Cards')}
                        </p>
                        <div className="flex gap-2 px-4 pb-3 pt-2 overflow-x-auto">
                            {savedCards.map(card => (
                                <button key={card.id} onClick={() => {
                                    setBalance(card.currentBalance);
                                    setRate(card.annualInterestRate);
                                }}
                                    className="flex-shrink-0 px-3 py-2 rounded-xl border text-xs font-semibold transition-all active:scale-95"
                                    style={{ borderColor: c.border, background: c.inputBg, color: c.text }}>
                                    {card.bankName || card.cardName} {card.cardNetwork}{card.last4Digits ? ` •• ${card.last4Digits}` : ''}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Outstanding Balance */}
                <NumberInput
                    label={t('ccInterest.balance', 'Outstanding Balance')}
                    value={balance} onChange={setBalance}
                    min={0} max={100000000} prefix="₹"
                    helperText={t('ccInterest.balanceHelper', 'Total unpaid amount on your card')}
                />

                {/* Annual Interest Rate: typed by the user; no preset rates */}
                <NumberInput
                    label={t('ccInterest.rate', 'Annual Interest Rate')}
                    value={rate} onChange={setRate}
                    min={0} max={60} suffix="%"
                    helperText={t('rates.enterCardRate', "Enter the rate printed on your card statement or in the card's terms.")}
                />

                {/* Days Since Payment */}
                <NumberInput
                    label={t('ccInterest.days', 'Days Since Payment')}
                    value={days} onChange={setDays}
                    min={1} max={365}
                    helperText={t('ccInterest.daysHelper', 'Number of days balance is outstanding')}
                />

                {/* GST Toggle */}
                <div className="flex items-center justify-between p-4 rounded-2xl bg-card border border-border">
                    <div>
                        <p className="text-sm font-bold text-foreground">{t('ccInterest.gstToggle', 'Include 18% GST on Interest')}</p>
                        <p className="text-[10px] text-muted-foreground mt-0.5">{t('ccInterest.gstNote', '18% GST applies to credit card finance charges and fees')}</p>
                    </div>
                    <button onClick={() => setIncludeGST(!includeGST)} role="switch" aria-checked={includeGST} aria-label={t('ccInterest.gstToggle', 'Include 18% GST on Interest')}
                        className={`w-12 h-7 rounded-full transition-all relative ${includeGST ? 'bg-brand-blue' : 'bg-muted-foreground/30'}`}>
                        <div className={`w-5 h-5 rounded-full bg-white shadow absolute top-1 transition-all ${includeGST ? 'left-6' : 'left-1'}`} />
                    </button>
                </div>

                {/* ── Hero Results Card ── */}
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                    className="rounded-3xl border border-border bg-card overflow-hidden">
                    <div className="p-5 space-y-4">
                        <div className="flex items-center gap-2 mb-1">
                            <div className="p-1.5 bg-red-500/10 rounded-lg"><CreditCard size={16} className="text-red-500" /></div>
                            <span className="text-foreground font-bold text-sm">{t('ccInterest.results', 'Finance Charge Breakdown')}</span>
                        </div>

                        <div className="space-y-3">
                            {[
                                { label: t('ccInterest.principal', 'Principal Balance'), value: fmtINR(balance), color: c.text },
                                { label: t('ccInterest.dailyInt', 'Daily Interest'), value: fmtINR(result.dailyInt), color: c.warning },
                                { label: t('ccInterest.periodInt', `Interest for ${days} days`), value: fmtINR(result.periodInt), color: c.warning },
                                { label: t('ccInterest.gstAmount', 'GST (18%)'), value: includeGST ? fmtINR(result.gst) : '---', color: c.accent },
                            ].map((row, i) => (
                                <div key={i} className="flex justify-between items-center">
                                    <span className="text-xs text-muted-foreground">{row.label}</span>
                                    <span className="text-sm font-bold" style={{ color: row.color }}>{row.value}</span>
                                </div>
                            ))}
                            <div className="border-t border-border pt-3 space-y-2">
                                <div className="flex justify-between items-center">
                                    <span className="text-xs font-bold text-foreground">{t('ccInterest.totalCharge', 'Total Finance Charge')}</span>
                                    <span className="text-lg font-black text-red-500">{fmtINR(result.totalCharge)}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-xs text-muted-foreground">{t('ccInterest.costPerMonth', 'Effective cost per month')}</span>
                                    <span className="text-sm font-bold text-amber-500">{fmtINR(result.costPerMonth)}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-xs text-muted-foreground">{includeGST ? t('ccInterest.effectiveRate') : t('ccInterest.rate')}</span>
                                    <span className="text-sm font-bold text-red-500">{result.trueAPR}% {t('ccInterest.pa', 'p.a.')}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </motion.div>

                {/* ── Monthly Scenarios Table ── */}
                <div className="rounded-3xl border border-border bg-card overflow-hidden">
                    <div className="p-5">
                        <div className="flex items-center gap-2 mb-4">
                            <div className="p-1.5 bg-blue-500/10 rounded-lg"><TrendingUp size={16} className="text-blue-500" /></div>
                            <span className="text-foreground font-bold text-sm">{t('ccInterest.scenarios', 'Payment Scenarios')}</span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead>
                                    <tr className="border-b border-border">
                                        <th className="text-left py-2 text-muted-foreground font-bold">{t('ccInterest.ifYouPay', 'If you pay...')}</th>
                                        <th className="text-right py-2 text-muted-foreground font-bold">{t('ccInterest.chargedCol')}</th>
                                        <th className="text-right py-2 text-muted-foreground font-bold">{t('ccInterest.oweNextCol')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {scenarios.map((s, i) => (
                                        <tr key={i} className={`border-b border-border/50 ${i === 0 ? 'bg-green-500/5' : ''}`}>
                                            <td className="py-2.5 font-bold text-foreground">{s.label}</td>
                                            <td className={`py-2.5 text-right font-bold ${s.charged > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-green-600 dark:text-green-400'}`}>{fmtINR(s.charged)}</td>
                                            <td className="py-2.5 text-right font-bold text-foreground">{fmtINR(s.total)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <p className="text-[10px] text-muted-foreground mt-3 leading-relaxed">{t('ccInterest.partNote')}</p>
                    </div>
                </div>

                {/* ── Cash Advance Section (Collapsible) ── */}
                <div className="rounded-3xl border border-border bg-card overflow-hidden">
                    <button onClick={() => setShowCashAdvance(p => !p)} className="w-full flex items-center justify-between p-5">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-purple-500/10 rounded-lg text-purple-500"><Banknote size={16} /></div>
                            <span className="text-foreground font-bold text-sm">{t('ccInterest.cashAdvance', 'Cash Advance Calculator')}</span>
                        </div>
                        {showCashAdvance ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>
                    <AnimatePresence>
                        {showCashAdvance && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                                className="overflow-hidden">
                                <div className="px-5 pb-5 space-y-4">
                                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                                        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                            {t('ccInterest.caWarning', 'Cash advances have NO interest-free period. Interest is charged from day 1.')}
                                        </p>
                                    </div>
                                    <NumberInput label={t('ccInterest.caAmount', 'Cash Advance Amount')} value={caAmount} onChange={setCaAmount} min={0} max={100000000} prefix="₹" />
                                    <NumberInput label={t('ccInterest.caFee', 'Cash Advance Fee')} value={caFeePercent} onChange={setCaFeePercent} min={0} max={10} suffix="%" step={0.5} />
                                    <NumberInput label={t('ccInterest.caDays', 'Days Outstanding')} value={caDays} onChange={setCaDays} min={1} max={365} />

                                    <div className="space-y-2 pt-2">
                                        {[
                                            { label: t('ccInterest.caFeeGst'), value: fmtINR(caResult.fee + caResult.feeGst) },
                                            { label: t('ccInterest.caIntGst', 'Interest + GST'), value: fmtINR(caResult.interest + caResult.interestGst) },
                                            { label: t('ccInterest.caTotalCost', 'Total Cost'), value: fmtINR(caResult.total), bold: true },
                                            { label: t('ccInterest.caEffAPR'), value: `${caResult.effectiveAPR}%`, bold: true },
                                        ].map((row, i) => (
                                            <div key={i} className="flex justify-between items-center">
                                                <span className="text-xs text-muted-foreground">{row.label}</span>
                                                <span className={`text-sm font-bold ${row.bold ? 'text-red-500' : 'text-foreground'}`}>{row.value}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                {/* ── Smart Insights ── */}
                {insights.length > 0 && (
                    <div className="space-y-3">
                        <p className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider flex items-center gap-1.5">
                            <BrainCircuit size={14} className="text-brand-blue" />
                            {t('ccInterest.smartInsights', 'Smart Insights')}
                        </p>
                        {insights.map((ins, idx) => (
                            <div key={idx}
                                className={`p-3.5 rounded-2xl border flex items-start gap-2.5 ${
                                    ins.tone === 'warning' ? 'bg-amber-500/10 border-amber-500/30'
                                    : ins.tone === 'success' ? 'bg-brand-green/10 border-brand-green/30'
                                    : 'bg-brand-blue/10 border-brand-blue/30'
                                }`}>
                                {ins.tone === 'warning' && <AlertTriangle size={14} className="text-amber-500 flex-shrink-0 mt-0.5" />}
                                {ins.tone === 'success' && <TrendingUp size={14} className="text-brand-green flex-shrink-0 mt-0.5" />}
                                {ins.tone === 'info' && <BrainCircuit size={14} className="text-brand-blue flex-shrink-0 mt-0.5" />}
                                <p className={`text-xs font-medium leading-relaxed ${
                                    ins.tone === 'warning' ? 'text-amber-700 dark:text-amber-400'
                                    : ins.tone === 'success' ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-blue-700 dark:text-blue-300'
                                }`}>
                                    {ins.text}
                                </p>
                            </div>
                        ))}
                    </div>
                )}

                {/* ── The Minimum-Due Trap ── */}
                {balance > 0 && minDueTrap && (
                    <div className="rounded-3xl border border-red-500/25 bg-red-500/5 p-5">
                        <div className="flex items-center gap-2 mb-3">
                            <div className="p-1.5 bg-red-500/10 rounded-lg"><TrendingUp size={16} className="text-red-500 rotate-180" /></div>
                            <span className="text-foreground font-bold text-sm">{t('ccInterest.minDueTrapTitle', 'The Minimum-Due Trap')}</span>
                        </div>
                        {minDueTrap.neverEnds || minDueTrap.months === Infinity ? (
                            <p className="text-xs text-red-600 dark:text-red-400 leading-relaxed font-medium">
                                {t('ccInterest.minDueTrapNever', 'At this rate, paying only the minimum due never clears this balance — the minimum shrinks with the balance while interest keeps compounding. Pay a fixed amount instead.')}
                            </p>
                        ) : (
                            <>
                                <div className="flex items-baseline gap-2 mb-2">
                                    <span className="text-2xl font-black text-red-500">
                                        {minDueTrap.months >= 12
                                            ? `${Math.floor(minDueTrap.months / 12)}y ${minDueTrap.months % 12}m`
                                            : `${minDueTrap.months} mo`}
                                    </span>
                                    <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">{t('ccInterest.minDueTrapToClear', 'to become debt-free')}</span>
                                </div>
                                <p className="text-xs text-foreground leading-relaxed mb-2">
                                    {t('ccInterest.minDueTrapBody', 'Paying only the minimum due (5% of outstanding, min ₹200) on your {{balance}} balance costs {{interest}} in interest — the minimum shrinks every month, so it barely touches the principal.', { balance: fmtINR(balance), interest: fmtINR(minDueTrap.totalInterest) })}
                                </p>
                                {debtTimeline.length > 0 && debtTimeline[0].months < minDueTrap.months && (
                                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium leading-relaxed">
                                        {t('ccInterest.minDueTrapFix', 'Keep paying today\'s {{payment}} every month instead (don\'t let it shrink): debt-free in {{months}} months and {{saved}} of interest saved.', {
                                            payment: fmtINR(debtTimeline[0].payment),
                                            months: debtTimeline[0].months,
                                            saved: fmtINR(Math.max(0, minDueTrap.totalInterest - debtTimeline[0].totalInterest)),
                                        })}
                                    </p>
                                )}
                            </>
                        )}
                    </div>
                )}

                {/* ── Debt-Free Timeline ── */}
                {balance > 0 && debtTimeline.length > 0 && (
                    <div className="rounded-3xl border border-border bg-card overflow-hidden">
                        <div className="p-5">
                            <div className="flex items-center gap-2 mb-4">
                                <div className="p-1.5 bg-green-500/10 rounded-lg"><TrendingUp size={16} className="text-green-500" /></div>
                                <span className="text-foreground font-bold text-sm">{t('ccInterest.debtTimeline', 'Debt-Free Timeline')}</span>
                            </div>
                            <div className="space-y-2">
                                {debtTimeline.map((d, i) => (
                                    <div key={i} className={`flex items-center justify-between p-3 rounded-xl border ${i === debtTimeline.length - 1 ? 'bg-green-500/5 border-green-500/20' : 'border-border/50'}`}>
                                        <div>
                                            <p className="text-xs font-bold text-foreground">{d.label}</p>
                                            <p className="text-[10px] text-muted-foreground">{fmtINR(d.payment)}{t('expenses.perMonth', '/mo')}</p>
                                        </div>
                                        <div className="text-right">
                                            <p className={`text-sm font-black ${d.months === 1 && d.totalInterest === 0 ? 'text-green-500' : d.months > 60 ? 'text-red-500' : 'text-foreground'}`}>
                                                {d.months === Infinity ? '∞' : d.months === 1 && d.totalInterest === 0 ? t('ccInterest.zeroInterest', '0 interest!') : `${d.months} ${t('ccInterest.monthsShort', 'mo')}`}
                                            </p>
                                            {d.totalInterest > 0 && d.totalInterest < Infinity && (
                                                <p className="text-[10px] text-red-400">{t('ccInterest.interestLabel', 'Interest')}: {fmtINR(d.totalInterest)}</p>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* Reverse: pick a deadline → required fixed payment */}
                            {targetPayoff && (
                                <div className="mt-3 p-3 rounded-xl bg-indigo-500/5 border border-indigo-500/20">
                                    <div className="flex items-center justify-between gap-3 mb-1.5">
                                        <p className="text-xs font-bold text-foreground">{t('ccInterest.targetTitle', 'Debt-free in')}</p>
                                        <div className="flex items-center gap-1.5 bg-card border border-border px-2 py-1 rounded-lg">
                                            <input type="number" inputMode="numeric" min={1} max={120}
                                                value={targetPayoffMonths}
                                                onChange={e => setTargetPayoffMonths(Number(e.target.value) || 1)}
                                                className="w-10 bg-transparent text-sm font-bold text-indigo-500 outline-none p-0 text-center" />
                                            <span className="text-[10px] text-muted-foreground font-bold">{t('ccInterest.monthsShort', 'mo')}</span>
                                        </div>
                                    </div>
                                    <p className="text-xs text-foreground leading-relaxed">
                                        {t('ccInterest.targetBody', 'Pay a fixed {{payment}}/month and this balance clears in {{m}} months, costing {{interest}} in interest{{gst}}.', {
                                            payment: fmtINR(targetPayoff.payment),
                                            m: targetPayoff.m,
                                            interest: fmtINR(targetPayoff.totalInterest),
                                            gst: includeGST ? ' + GST' : '',
                                        })}
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* ── GST Context ── */}
                {balance > 0 && includeGST && result.gst > 0 && (
                    <div className="p-4 rounded-2xl bg-purple-500/5 border border-purple-500/20">
                        <p className="text-xs font-bold text-purple-600 dark:text-purple-400 mb-1">💡 {t('ccInterest.gstImpact', 'GST Impact on Your Debt')}</p>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                            {t('ccInterest.gstDesc1', 'GST at 18% on interest adds')} <span className="font-bold text-purple-500">{fmtINR(result.gst)}</span> {t('ccInterest.gstDesc2', 'to your charges. Over 12 months, that\'s ~')}<span className="font-bold text-purple-500">{fmtINR(Math.round(balance * rate / 100 * 0.18))}</span> {t('ccInterest.gstDesc3', 'in hidden tax.')}
                            <span className="font-semibold text-foreground"> {t('ccInterest.gstDesc4', 'Pay in full each month = zero interest = zero GST.')}</span>
                        </p>
                    </div>
                )}

                {/* ── Behavior Insight: Pay Full vs Carry Balance ── */}
                {balance > 0 && (
                    <div className="rounded-3xl border border-border bg-card overflow-hidden">
                        <div className="p-5">
                            <div className="flex items-center gap-2 mb-3">
                                <div className="p-1.5 bg-amber-500/10 rounded-lg"><AlertTriangle size={16} className="text-amber-500" /></div>
                                <span className="text-foreground font-bold text-sm">{t('ccInterest.behavior', 'Pay Full vs Carry Balance')}</span>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="text-center p-3 rounded-xl bg-green-500/5 border border-green-500/20">
                                    <p className="text-[9px] text-green-500 uppercase font-bold mb-1">{t('ccInterest.payFullLabel', '✅ Pay Full')}</p>
                                    <p className="text-lg font-black text-green-600">₹0</p>
                                    <p className="text-[10px] text-muted-foreground">{t('ccInterest.intPerYear', 'interest/year')}</p>
                                    <p className="text-[9px] text-green-500 mt-1">{t('ccInterest.graceActive', 'Grace period active')}</p>
                                </div>
                                <div className="text-center p-3 rounded-xl bg-red-500/5 border border-red-500/20">
                                    <p className="text-[9px] text-red-500 uppercase font-bold mb-1">{t('ccInterest.carryBalance', '⚠️ Carry Balance')}</p>
                                    <p className="text-lg font-black text-red-600">{fmtINR(Math.round(balance * rate / 100 * (includeGST ? 1.18 : 1)))}</p>
                                    <p className="text-[10px] text-muted-foreground">{t('ccInterest.intPerYear', 'interest/year')}</p>
                                    <p className="text-[9px] text-red-500 mt-1">{t('ccInterest.graceLost', 'Grace period LOST')}</p>
                                </div>
                            </div>
                            <p className="text-[10px] text-muted-foreground mt-3 text-center leading-relaxed">
                                {t('ccInterest.partialWarning', 'Even ₹1 less than full payment = interest on entire balance from transaction date')}
                            </p>
                        </div>
                    </div>
                )}

                {/* ── Actionable Recommendation ── */}
                {balance > 0 && debtTimeline.length >= 3 && debtTimeline[2].months < Infinity && (
                    <div className="p-4 rounded-2xl bg-gradient-to-r from-green-500/10 to-blue-500/10 border border-green-500/20">
                        <p className="text-xs font-black text-green-700 dark:text-green-400 mb-1">🎯 {t('ccInterest.recAction', 'Recommended Action')}</p>
                        <p className="text-[11px] text-foreground leading-relaxed">
                            {t('ccInterest.recPay', 'Pay')} <span className="font-black text-green-600">{fmtINR(debtTimeline[2].payment)}/{t('ccInterest.recMo', 'mo')}</span> {t('ccInterest.recPct', '(25% of balance)')} →
                            {t('ccInterest.recDebtFree', 'debt-free in')} <span className="font-black text-blue-600">{debtTimeline[2].months} {t('ccInterest.recMonths', 'months')}</span>,
                            {minDueTrap && !minDueTrap.neverEnds && minDueTrap.months < Infinity ? (
                                <>{t('ccInterest.recSaving', 'saving')} <span className="font-black text-green-600">{fmtINR(Math.max(0, minDueTrap.totalInterest - debtTimeline[2].totalInterest))}</span> {t('ccInterest.recVsMin')}</>
                            ) : (
                                <>{t('ccInterest.recMinNever')}</>
                            )}
                        </p>
                    </div>
                )}

                {/* ── Export Buttons ── */}
                <div className="grid grid-cols-2 gap-3 mb-6">
                    <button onClick={handleDownloadPDF}
                        className="flex flex-col items-center justify-center gap-1.5 py-4 rounded-2xl bg-brand-blue/5 border border-brand-blue/20 text-brand-blue font-bold text-xs transition-colors hover:bg-brand-blue/10 active:scale-95">
                        <FileText size={20} /> {t('ccInterest.exportPDF', 'Download PDF')}
                    </button>
                    <button onClick={handleDownloadExcel}
                        className="flex flex-col items-center justify-center gap-1.5 py-4 rounded-2xl bg-brand-green/5 border border-brand-green/20 text-brand-green font-bold text-xs transition-colors hover:bg-brand-green/10 active:scale-95">
                        <FileText size={20} /> {t('ccInterest.exportExcel', 'Download Excel')}
                    </button>
                </div>
            </div>

            {/* ── CIBIL Score Analysis ── */}
            <div className="mx-4 my-4">
                <CibilBadge loanType="credit_card" />
            </div>
            <CibilAdvisoryCard
                score={cibilScore}
                loanType="credit_card"
                loanAmount={balance}
                tenureMonths={12}
            />

            <DisclaimerComponent module="creditCard" />
        </div>
    );
}
