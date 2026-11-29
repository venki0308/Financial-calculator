import { useState, useMemo, useEffect, type CSSProperties } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Download, ChevronLeft, ChevronRight, TrendingUp, BarChart3, FileText, Calendar,
  Shield, PieChart, Landmark, AlertTriangle, Heart,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { rangeLabelUI, monthYearUI } from '../../utils/appUiDates';
import { labelUI, catNameUI } from '../../utils/appUiLabels';
import { formatDateUI } from '../../utils/uiLocale';
import { useExpenseTheme, getSavingsRating, formatChange } from '../../theme/expenseTheme';
import { useAppColors } from '../../theme/useAppColors';
import DateInput from '../../components/DateInput';
import { readableOn, fillPair, accentFill } from './expenseColors';

// Identity colour of the Category Report card (text and fills are derived from it per theme).
const CATEGORY_REPORT_COLOR = '#0891b2';
import {
  getEntriesForMonth,
  getEntriesForYear,
  getEntriesForDateRange,
  getBudgetForMonth,
  getAllAccounts,
  getAllEntries,
  getAllCategories,
} from '../../utils/expenseStorage';
import { getAllLoans } from '../../utils/loanStorage';
import { toLocalDateStr } from '../../utils/dateUtils';
import {
  calculateSummary,
  getMonthRange,
  getYearRange,
  getWeekRange,
  fmtINR,
  fmtINRShort,
  fmtPct,
  MONTH_NAMES,
  getTodayStr,
  calculateFinancialHealth,
  calculateNetWorth,
  generateInsights,
} from '../../utils/expenseCalculations';
import {
  generateDailyPDF,
  generateWeeklyPDF,
  generateMonthlyPDF,
  generateAnnualPDF,
  generateCustomPDF,
  generateHealthReportPDF,
  generateExpenseCSV,
  generateCategoryPDF,
  generateAllCategoriesPDF,
  generateAppSectionPDF,
} from '../../utils/expenseReportPDF';
import { getEnglishT } from '../../utils/exportReport';
import { PAYMENT_METHOD_LABELS } from '../../types/expense';
import { exportToExcel } from '../../utils/exportUtils';
import type { PDFSubscription } from '../../utils/expenseReportPDF';
// Subscriptions live in a separate Zustand store from the main expense
// entries. They must be forwarded to every PDF generator so recurring
// commitments are visible in reports. Without this the PDF silently
// understated monthly outflow by however much the user had in active subs.
import { useBudgetTrackerStore } from '../../store/useBudgetTrackerStore';
import { getAllCreditCards } from '../../utils/creditCardStorage';
import { getAllRules } from '../../utils/recurringStorage';
import { getAllBusinesses, getAllBizEntries, getBizCategoryById, BUSINESS_TYPE_META } from '../../utils/businessStorage';
import { getCategoryById } from '../../utils/expenseStorage';
import SVGPieChart from '../../components/charts/SVGPieChart';
import HealthScoreGauge from '../../components/charts/HealthScoreGauge';

// ═══════════════════════════════════════════════════════════════
// REPORTS TAB — Premium Financial Dashboard
// ═══════════════════════════════════════════════════════════════

interface MonthSnapshot {
  month: string;
  label: string;
  shortLabel: string;
  income: number;
  expenses: number;
  investments: number;
  /** Income less expenses less investments ("Cash left after investments", as in the PDF). */
  savings: number;
  savingsRate: number;
  hasData: boolean;
}

type ReportSection = 'overview' | 'download';

export default function ReportsTab() {
  const { t } = useTranslation();
  const theme = useExpenseTheme();
  const isDark = theme.isDark;
  const c = useAppColors();
  const catReportText = readableOn(CATEGORY_REPORT_COLOR, theme.bgCard);
  const catReportFill = accentFill(CATEGORY_REPORT_COLOR, theme.onAccent);

  const [generating, setGenerating] = useState<string | null>(null);
  const [reportMonthOffset, setReportMonthOffset] = useState(0);
  const [reportYearOffset, setReportYearOffset] = useState(0);
  const [reportWeekOffset, setReportWeekOffset] = useState(0);
  const [reportDate, setReportDate] = useState(getTodayStr());
  // Category report (user feedback): pick ONE category → PDF with only that
  // category's transactions for the selected month.
  const [catReportMonthOffset, setCatReportMonthOffset] = useState(0);
  const [reportCategoryId, setReportCategoryId] = useState('');
  // Period for the category/app-section reports (daily/weekly/monthly/annual)
  const [catPeriod, setCatPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'annual'>('monthly');
  const [catReportDate, setCatReportDate] = useState(getTodayStr());
  const [catWeekOffset, setCatWeekOffset] = useState(0);
  const [catYearOffset, setCatYearOffset] = useState(0);
  const [activeSection, setActiveSection] = useState<ReportSection>('overview');

  // Custom date range
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [customEnd, setCustomEnd] = useState(getTodayStr());

  // Current month data
  const currentMonth = getMonthRange(0);
  const prevMonth = getMonthRange(-1);

  // refreshKey forces re-fetch when the user returns to this tab or when an
  // entry is added in another tab (the parent ExpenseTracker bumps it).
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    // Bump on mount so we always get fresh data when the tab becomes visible
    setRefreshKey((k) => k + 1);
  }, []);

  // Range-based fetch (NOT calendar getEntriesForMonth): getMonthRange is
  // salary-cycle aware, so for month-start-day > 1 users the overview must
  // use the same 5th-to-4th window the Monthly/Budget tabs use — otherwise
  // health score, insights and MoM comparisons disagree with those tabs.
  const currentEntries = useMemo(() => getEntriesForDateRange(currentMonth.start, currentMonth.end), [currentMonth.start, currentMonth.end, refreshKey]);
  const prevEntries = useMemo(() => getEntriesForDateRange(prevMonth.start, prevMonth.end), [prevMonth.start, prevMonth.end, refreshKey]);
  const allEntries = useMemo(() => getAllEntries(), [refreshKey]);
  const accounts = useMemo(() => getAllAccounts(), [refreshKey]);
  const loans = useMemo(() => getAllLoans(), [refreshKey]);

  // Subscriptions pulled from the Zustand store — forwarded to every PDF
  // generator so recurring commitments are counted in the cash-flow view.
  // We shape them into the PDFSubscription contract expected by the
  // generators (name, amount, billingCycle, isActive, nextDueDate).
  const storeSubscriptions = useBudgetTrackerStore(s => s.subscriptions);
  const pdfSubscriptions = useMemo<PDFSubscription[]>(
    () => storeSubscriptions.map(sub => ({
      name: sub.name,
      amount: sub.amount,
      billingCycle: sub.billingCycle,
      isActive: sub.isActive,
      nextDueDate: sub.nextDueDate,
      category: sub.category,
      createdAt: sub.createdAt,
    })),
    [storeSubscriptions],
  );

  const budget = useMemo(() => getBudgetForMonth(currentMonth.monthStr), [currentMonth.monthStr]);
  const currentSummary = useMemo(() => calculateSummary(currentEntries, budget), [currentEntries, budget]);
  const prevSummary = useMemo(() => calculateSummary(prevEntries), [prevEntries]);

  // Financial Health Score
  const healthScore = useMemo(() =>
    calculateFinancialHealth(currentSummary, budget, accounts, loans),
    [currentSummary, budget, accounts, loans],
  );

  // Net Worth
  const allInvestmentEntries = useMemo(() => allEntries.filter(e => e.type === 'investment'), [allEntries]);
  const netWorth = useMemo(() =>
    calculateNetWorth(accounts, loans, allInvestmentEntries),
    [accounts, loans, allInvestmentEntries],
  );

  // Spending Insights
  const insights = useMemo(() =>
    generateInsights(currentSummary, prevEntries.length > 0 ? prevSummary : null, budget, healthScore),
    [currentSummary, prevSummary, prevEntries.length, budget, healthScore],
  );

  // Last 6 months data
  const last6Months: MonthSnapshot[] = useMemo(() => {
    const snapshots: MonthSnapshot[] = [];
    for (let i = 0; i < 6; i++) {
      const range = getMonthRange(-i);
      // Range-based for salary-cycle correctness (see note above).
      const entries = getEntriesForDateRange(range.start, range.end);
      const summary = calculateSummary(entries);
      snapshots.push({
        month: range.monthStr,
        label: `${MONTH_NAMES[range.month - 1]} ${range.year}`,
        shortLabel: MONTH_NAMES[range.month - 1],
        income: summary.totalIncome,
        expenses: summary.totalExpenses,
        investments: summary.totalInvestments,
        savings: summary.cashBalance,
        savingsRate: summary.savingsRate,
        hasData: entries.length > 0,
      });
    }
    return snapshots;
  }, []);

  const monthsWithData = last6Months.filter(m => m.hasData);

  // Selected period ranges
  const selectedMonth = getMonthRange(reportMonthOffset);
  const selectedWeek = getWeekRange(reportWeekOffset);
  const selectedYear = getYearRange(reportYearOffset);
  const selectedCatMonth = getMonthRange(catReportMonthOffset);

  // Selected range for the category/app-section reports, per period type.
  const catRange = useMemo(() => {
    if (catPeriod === 'daily') {
      const label = new Date(catReportDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      return { periodType: 'daily' as const, startDate: catReportDate, endDate: catReportDate, label, monthStr: '' };
    }
    if (catPeriod === 'weekly') {
      const w = getWeekRange(catWeekOffset);
      return { periodType: 'weekly' as const, startDate: w.start, endDate: w.end, label: w.label, monthStr: '' };
    }
    if (catPeriod === 'annual') {
      const yr = getYearRange(catYearOffset);
      return { periodType: 'annual' as const, startDate: yr.start, endDate: yr.end, label: String(yr.year), monthStr: '' };
    }
    return {
      periodType: 'monthly' as const,
      startDate: selectedCatMonth.start,
      endDate: selectedCatMonth.end,
      label: selectedCatMonth.label,
      monthStr: selectedCatMonth.monthStr,
    };
  }, [catPeriod, catReportDate, catWeekOffset, catYearOffset, selectedCatMonth.start, selectedCatMonth.end, selectedCatMonth.label, selectedCatMonth.monthStr]);

  const catNavPrev = () => {
    if (catPeriod === 'daily') { const d = new Date(catReportDate + 'T00:00:00'); d.setDate(d.getDate() - 1); setCatReportDate(toLocalDateStr(d)); }
    else if (catPeriod === 'weekly') setCatWeekOffset(o => o - 1);
    else if (catPeriod === 'annual') setCatYearOffset(o => o - 1);
    else setCatReportMonthOffset(o => o - 1);
  };
  const catNavNextDisabled = catPeriod === 'daily' ? catReportDate >= getTodayStr()
    : catPeriod === 'weekly' ? catWeekOffset >= 0
    : catPeriod === 'annual' ? catYearOffset >= 0
    : catReportMonthOffset >= 0;
  const catNavNext = () => {
    if (catNavNextDisabled) return;
    if (catPeriod === 'daily') { const d = new Date(catReportDate + 'T00:00:00'); d.setDate(d.getDate() + 1); setCatReportDate(toLocalDateStr(d)); }
    else if (catPeriod === 'weekly') setCatWeekOffset(o => o + 1);
    else if (catPeriod === 'annual') setCatYearOffset(o => o + 1);
    else setCatReportMonthOffset(o => o + 1);
  };

  // Active categories for the category-report picker, expenses first.
  const reportCategories = useMemo(() => {
    const all = getAllCategories().filter(c => c.isActive);
    const order: Record<string, number> = { expense: 0, income: 1, investment: 2, transfer: 3 };
    return all.sort((a, b) => (order[a.type] ?? 9) - (order[b.type] ?? 9) || a.name.localeCompare(b.name));
  }, [refreshKey]);
  const selectedReportCategory = reportCategories.find(c => c.id === reportCategoryId);

  // Custom range data + summary
  const customRangeEntries = useMemo(
    () => getEntriesForDateRange(customStart, customEnd),
    [customStart, customEnd],
  );
  const customRangeSummary = useMemo(
    () => calculateSummary(customRangeEntries),
    [customRangeEntries],
  );
  const customRangeDays = useMemo(() => {
    const s = new Date(customStart + 'T00:00:00');
    const e = new Date(customEnd + 'T00:00:00');
    return Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000) + 1);
  }, [customStart, customEnd]);

  const formatRangeLabel = (start: string, end: string) => {
    const s = new Date(start + 'T00:00:00');
    const e = new Date(end + 'T00:00:00');
    const fmt = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${fmt(s)} → ${fmt(e)}`;
  };

  // Report generators — each calls the dedicated builder in expenseReportPDF.ts
  // and passes the FULL data set (entries + budget + accounts where needed) so
  // every report renders all sections from the spec.
  const handleGenerate = async (type: 'daily' | 'weekly' | 'monthly' | 'annual' | 'custom') => {
    setGenerating(type);
    try {
      switch (type) {
        case 'daily': {
          const entries = getEntriesForDateRange(reportDate, reportDate);
          // Pass that day's monthly budget so the Budget Check section can render
          const monthStr = reportDate.slice(0, 7); // YYYY-MM
          const dailyBudget = getBudgetForMonth(monthStr);
          await generateDailyPDF({
            date: reportDate,
            entries,
            budget: dailyBudget,
            subscriptions: pdfSubscriptions,
            creditCards: getAllCreditCards().filter(c => c.isActive),
          });
          break;
        }
        case 'weekly': {
          const entries = getEntriesForDateRange(selectedWeek.start, selectedWeek.end);
          // Previous week for the "vs Last Week" comparison
          const prevWeek = getWeekRange(reportWeekOffset - 1);
          const prevWeekEntries = getEntriesForDateRange(prevWeek.start, prevWeek.end);
          await generateWeeklyPDF({
            startDate: selectedWeek.start,
            endDate: selectedWeek.end,
            rangeLabel: selectedWeek.label,
            entries,
            prevWeekEntries,
            subscriptions: pdfSubscriptions,
            creditCards: getAllCreditCards().filter(c => c.isActive),
          });
          break;
        }
        case 'monthly': {
          const entries = getEntriesForMonth(selectedMonth.year, selectedMonth.month);
          const monthBudget = getBudgetForMonth(selectedMonth.monthStr);
          const accs = getAllAccounts();
          // Previous month data for MoM comparison
          const prevMonthDate = new Date(selectedMonth.year, selectedMonth.month - 2, 1);
          const prevY = prevMonthDate.getFullYear();
          const prevM = prevMonthDate.getMonth() + 1;
          const prevMonthEntries = getEntriesForMonth(prevY, prevM);
          // Smart insights (force English for PDF via getEnglishT)
          const monthSummary = calculateSummary(entries, monthBudget);
          const monthHealth = calculateFinancialHealth(monthSummary, monthBudget, accs, getAllLoans());
          const prevMonthSummary = prevMonthEntries.length > 0 ? calculateSummary(prevMonthEntries) : null;
          const monthInsights = generateInsights(monthSummary, prevMonthSummary, monthBudget, monthHealth);
          const te = getEnglishT();
          const translatedInsights = monthInsights.map(i => ({
            title: te(i.titleKey),
            description: te(i.descKey),
            value: i.value,
            tone: i.type,
          }));
          // PDF labels — forced English (jsPDF Helvetica cannot render Indian scripts)
          const labels = {
            monthlyFinancialReport: te('pdfReport.monthlyFinancialReport', 'Monthly Financial Report'),
            brandName: te('pdfReport.brandName', 'FinCalix - Expense Tracker'),
            localDataNote: te('pdfReport.localDataNote', 'All data is stored locally on your device.'),
            footerBrand: te('pdfReport.footerBrand', 'FinCalix - Your Financial Companion'),
            footerDisclaimer: te('pdfReport.footerDisclaimer', 'For informational purposes only. Not financial advice.'),
            pageOf: te('pdfReport.pageOf', 'Page {{current}} of {{total}}'),
            disclaimerTitle: te('pdfReport.disclaimerTitle', 'Disclaimer'),
            disclaimerBody: te('pdfReport.disclaimerBody', ''),
            financialSummary: te('pdfReport.financialSummary', '{{month}} Financial Summary'),
            totalIncome: te('pdfReport.totalIncome', 'Total Income'),
            totalExpenses: te('pdfReport.totalExpenses', 'Total Expenses'),
            totalInvested: te('pdfReport.totalInvested', 'Total Invested'),
            netSavings: te('pdfReport.netSavings', 'Cash left after investments'),
            savingsRateLabel: te('pdfReport.savingsRateLabel', 'Savings Rate:'),
            cashFlowActual: te('pdfReport.cashFlowActual', '{{month}} Cash Flow (Actual)'),
            loggedExpenses: te('pdfReport.loggedExpenses', 'Logged Expenses'),
            recurringSubscriptions: te('pdfReport.recurringSubscriptions', 'Recurring Subscriptions'),
            totalOutflow: te('pdfReport.totalOutflow', 'Total Outflow'),
            loggedPlusRecurring: te('pdfReport.loggedPlusRecurring', 'Logged + recurring'),
            investments: te('pdfReport.investments', 'Investments'),
            positive: te('pdfReport.positive', 'Positive'),
            negative: te('pdfReport.negative', 'Negative'),
            savingsRate: te('pdfReport.savingsRate', 'Savings Rate'),
            target20: te('pdfReport.target20', 'Target: 20%'),
            metric: te('pdfReport.metric', 'Metric'),
            amount: te('pdfReport.amount', 'Amount'),
            notes: te('pdfReport.notes', 'Notes'),
            budgetPlanVsActual: te('pdfReport.budgetPlanVsActual', '{{month}} Budget Plan vs Actual'),
            noIncomeLogged: te('pdfReport.noIncomeLogged', 'No income logged'),
            noSpendingLogged: te('pdfReport.noSpendingLogged', 'No spending logged'),
            onPlan: te('pdfReport.onPlan', 'On plan'),
            ok: te('pdfReport.ok', 'OK'),
            over: te('pdfReport.over', 'Over'),
            planned: te('pdfReport.planned', 'Planned'),
            actual: te('pdfReport.actual', 'Actual'),
            variance: te('pdfReport.variance', 'Variance'),
            income: te('pdfReport.income', 'Income'),
            fixedCategoryBudgets: te('pdfReport.fixedCategoryBudgets', 'Fixed + Category Budgets'),
            estNetSavings: te('pdfReport.estNetSavings', 'Cash left after investments'),
            budgetPlanNote: te('pdfReport.budgetPlanNote', ''),
            budgetSetup: te('pdfReport.budgetSetup', 'Your Budget Setup - {{month}}'),
            fixedMonthlyExpenses: te('pdfReport.fixedMonthlyExpenses', 'Fixed Monthly Expenses'),
            totalFixed: te('pdfReport.totalFixed', 'TOTAL Fixed'),
            categorySpendingLimit: te('pdfReport.categorySpendingLimit', 'Category Spending Limit'),
            monthlyLimit: te('pdfReport.monthlyLimit', 'Monthly Limit'),
            total: te('pdfReport.total', 'TOTAL'),
            recurringSubscription: te('pdfReport.recurringSubscription', 'Recurring Subscription'),
            cycle: te('pdfReport.cycle', 'Cycle'),
            monthlyCost: te('pdfReport.monthlyCost', 'Monthly Cost'),
            investmentTarget: te('pdfReport.investmentTarget', 'Investment Target'),
            monthlyTarget: te('pdfReport.monthlyTarget', 'Monthly Target'),
            totalInvestments: te('pdfReport.totalInvestments', 'TOTAL Investments'),
            plannedMonthlySavings: te('pdfReport.plannedMonthlySavings', 'Planned Monthly Savings (after fixed + limits + subs + investments): {{amount}}'),
            weekByWeekSummary: te('pdfReport.weekByWeekSummary', 'Week-by-Week Summary'),
            week: te('pdfReport.week', 'Week'),
            period: te('pdfReport.period', 'Period'),
            expenses: te('pdfReport.expenses', 'Expenses'),
            net: te('pdfReport.net', 'Cash left after investments'),
            spendingByCategory: te('pdfReport.spendingByCategory', 'Spending by Category'),
            rank: te('pdfReport.rank', 'Rank'),
            category: te('pdfReport.category', 'Category'),
            pctOfTotal: te('pdfReport.pctOfTotal', '% of Total'),
            dailyAvg: te('pdfReport.dailyAvg', 'Daily Avg'),
            topExpenses: te('pdfReport.topExpenses', 'Top Expenses This Month'),
            date: te('pdfReport.date', 'Date'),
            description: te('pdfReport.description', 'Description'),
            incomeSources: te('pdfReport.incomeSources', 'Income Sources'),
            source: te('pdfReport.source', 'Source'),
            investmentsThisMonth: te('pdfReport.investmentsThisMonth', 'Investments This Month'),
            note: te('pdfReport.note', 'Note'),
            subscriptionCommitments: te('pdfReport.subscriptionCommitments', 'Subscription Commitments'),
            quarterly: te('pdfReport.quarterly', 'Quarterly'),
            yearly: te('pdfReport.yearly', 'Yearly'),
            monthly: te('pdfReport.monthly', 'Monthly'),
            subscription: te('pdfReport.subscription', 'Subscription'),
            billed: te('pdfReport.billed', 'Billed'),
            monthlyEquivalent: te('pdfReport.monthlyEquivalent', 'Monthly Equivalent'),
            nextAnnual: te('pdfReport.nextAnnual', 'Next / Annual'),
            perYear: te('pdfReport.perYear', '/ yr'),
            creditCardSummary: te('pdfReport.creditCardSummary', 'Credit Card Summary'),
            cardName: te('pdfReport.cardName', 'Card'),
            network: te('pdfReport.network', 'Network'),
            creditLimit: te('pdfReport.creditLimit', 'Limit'),
            outstanding: te('pdfReport.outstanding', 'Outstanding'),
            utilization: te('pdfReport.utilization', 'Util %'),
            minDue: te('pdfReport.minDue', 'Min Due'),
            dueDays: te('pdfReport.dueDays', 'Due In'),
            totalCreditLimit: te('pdfReport.totalCreditLimit', 'Total Credit Limit'),
            totalOutstanding: te('pdfReport.totalOutstanding', 'Total Outstanding'),
            overallUtilization: te('pdfReport.overallUtilization', 'Overall Utilization'),
            ccHealthy: te('pdfReport.ccHealthy', 'Low'),
            ccWarning: te('pdfReport.ccWarning', 'Medium'),
            ccDanger: te('pdfReport.ccDanger', 'High'),
            budgetVsActual: te('pdfReport.budgetVsActual', 'Budget vs Actual'),
            onTrack: te('pdfReport.onTrack', 'On Track'),
            overBudget: te('pdfReport.overBudget', 'Over Budget'),
            underBudget: te('pdfReport.underBudget', 'Under Budget'),
            noLimitSet: te('pdfReport.noLimitSet', 'No Limit Set'),
            budget: te('pdfReport.budget', 'Budget'),
            status: te('pdfReport.status', 'Status'),
            completeTransactionLog: te('pdfReport.completeTransactionLog', 'Complete Transaction Log - {{month}}'),
            type: te('pdfReport.type', 'Type'),
            noTransactions: te('pdfReport.noTransactions', 'No transactions recorded'),
            truncationNote: te('pdfReport.truncationNote', ''),
            accountBalances: te('pdfReport.accountBalances', 'Account Balances Snapshot'),
            account: te('pdfReport.account', 'Account'),
            bank: te('pdfReport.bank', 'Bank'),
            balance: te('pdfReport.balance', 'Balance'),
            billingThisMonth: te('pdfReport.billingThisMonth', '{{count}} billing this month'),
            billingsThisMonth: te('pdfReport.billingsThisMonth', '{{count}} billings this month'),
            ofIncome: te('pdfReport.ofIncome', '{{pct}}% of income'),
            entries_zero: te('pdfReport.entries_zero', '0 entries'),
            entries_one: te('pdfReport.entries_one', '1 entry'),
            entries_other: te('pdfReport.entries_other', '{{count}} entries'),
            monthOverMonth: te('pdfReport.monthOverMonth', 'Month-over-Month Comparison'),
            thisMonth: te('pdfReport.thisMonth', 'This Month'),
            lastMonth: te('pdfReport.lastMonth', 'Last Month'),
            change: te('pdfReport.change', 'Change'),
            noData: te('pdfReport.noData', 'No data'),
            rule503020: te('pdfReport.rule503020', '50/30/20 Rule Analysis'),
            needs50: te('pdfReport.needs50', 'Needs (50%)'),
            wants30: te('pdfReport.wants30', 'Wants (30%)'),
            savingsInvest20: te('pdfReport.savingsInvest20', 'Savings & Invest (20%)'),
            recommended: te('pdfReport.recommended', 'Recommended'),
            rule503020Note: te('pdfReport.rule503020Note', ''),
            smartInsights: te('pdfReport.smartInsights', 'Smart Insights'),
            impact: te('pdfReport.impact', 'Impact'),
            insight: te('pdfReport.insight', 'Insight'),
            detail: te('pdfReport.detail', 'Detail'),
            value: te('pdfReport.value', 'Value'),
            actionNeeded: te('pdfReport.actionNeeded', 'Action Needed'),
            onTrackInsight: te('pdfReport.onTrackInsight', 'On Track'),
            noteInsight: te('pdfReport.noteInsight', 'Note'),
            monthHighlights: te('pdfReport.monthHighlights', 'Month Highlights'),
            highestSpendDay: te('pdfReport.highestSpendDay', 'Highest Spending Day'),
            activeDays: te('pdfReport.activeDays', 'Active Logging Days'),
            daysOfMonth: te('pdfReport.daysOfMonth', '{{active}} of {{total}} days'),
            expenseVelocity: te('pdfReport.expenseVelocity', 'Projected Month-End Expenses'),
            basedOnDailyAvg: te('pdfReport.basedOnDailyAvg', 'Based on daily average spending pace'),
          };
          await generateMonthlyPDF({
            year: selectedMonth.year,
            month: selectedMonth.month,
            monthLabel: selectedMonth.label,
            entries,
            budget: monthBudget,
            accounts: accs,
            subscriptions: pdfSubscriptions,
            creditCards: getAllCreditCards().filter(c => c.isActive),
            labels,
            prevMonthEntries,
            prevMonthSubscriptions: pdfSubscriptions,
            prevYear: prevY,
            prevMonth: prevM,
            insights: translatedInsights,
          });
          break;
        }
        case 'annual': {
          const entries = getEntriesForYear(selectedYear.year);
          await generateAnnualPDF({
            year: selectedYear.year,
            entries,
            subscriptions: pdfSubscriptions,
            creditCards: getAllCreditCards().filter(c => c.isActive),
          });
          break;
        }
        case 'custom': {
          if (customStart > customEnd) {
            console.warn('Invalid range: start > end');
            return;
          }
          const entries = getEntriesForDateRange(customStart, customEnd);
          const label = formatRangeLabel(customStart, customEnd);
          await generateCustomPDF({
            startDate: customStart,
            endDate: customEnd,
            rangeLabel: label,
            entries,
            accounts: getAllAccounts(),
            subscriptions: pdfSubscriptions,
            creditCards: getAllCreditCards().filter(c => c.isActive),
          });
          break;
        }
      }
    } catch (err) {
      console.error('Report generation failed:', err);
      // Toast lives in expenseReportPDF.ts (it shows the user-facing message);
      // here we only need to clear the spinner state.
    } finally {
      setGenerating(null);
    }
  };

  // CSV export — accountant-friendly raw data dump for the custom date range.
  // Always uses the currently-selected custom range, since CSV is most useful
  // for "give me everything between these dates" workflows.
  const handleGenerateCSV = async () => {
    setGenerating('csv');
    try {
      if (customStart > customEnd) {
        console.warn('Invalid range: start > end');
        return;
      }
      const entries = getEntriesForDateRange(customStart, customEnd);
      const label = formatRangeLabel(customStart, customEnd);
      await generateExpenseCSV({
        startDate: customStart,
        endDate: customEnd,
        rangeLabel: label,
        entries,
      });
    } catch (err) {
      console.error('CSV generation failed:', err);
    } finally {
      setGenerating(null);
    }
  };

  // Excel export — same raw dump as CSV but as .xlsx via the shared
  // exportToExcel helper (already used by calculators + Business Tracker;
  // personal reports previously had no Excel option at all). Expense amounts
  // are negative so a plain column sum in Excel gives the net figure.
  // The Excel's Summary sheet: the same lines as the PDF, Investments on its own line right above
  // "Cash left after investments", with the signs of the Results sheet (money going out is negative),
  // so the four lines add up. English, like the PDF and the Results sheet.
  const summarySheet = (entries: { type: string; amount: number }[]) => {
    const te = getEnglishT();
    const sumOf = (type: string) => entries.filter(e => e.type === type).reduce((a, e) => a + e.amount, 0);
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const income = r2(sumOf('income'));
    const spent = r2(-sumOf('expense'));
    const invested = r2(-sumOf('investment'));
    return {
      name: 'Summary',
      widths: [32, 28],
      rows: [
        [te('pdfReport.period', 'Period'), `${customStart} → ${customEnd}`],
        [],
        [te('pdfReport.metric', 'Metric'), `${te('pdfReport.amount', 'Amount')} (Rs)`],
        [te('pdfReport.income', 'Income'), income],
        [te('pdfReport.expenses', 'Expenses'), spent],
        [te('pdfReport.investments', 'Investments'), invested],
        [te('pdfReport.netSavings', 'Cash left after investments'), r2(income + spent + invested)],
      ] as (string | number)[][],
    };
  };

  const handleGenerateExcel = async () => {
    setGenerating('excel');
    try {
      if (customStart > customEnd) {
        console.warn('Invalid range: start > end');
        return;
      }
      const entries = getEntriesForDateRange(customStart, customEnd)
        .slice()
        .sort((a, b) => a.date.localeCompare(b.date));
      const typeLabel = (ty: string) => ty.charAt(0).toUpperCase() + ty.slice(1);
      await exportToExcel(
        ['Date', 'Type', 'Category', 'Description', 'Payment Method', 'Amount (Rs)'],
        entries.map(e => [
          e.date,
          typeLabel(e.type),
          getCategoryById(e.category)?.name ?? e.category,
          e.description ?? '',
          // Words, not the stored code (UPI, Net Banking, not upi, net_banking).
          PAYMENT_METHOD_LABELS[e.paymentMethod]?.label ?? e.paymentMethod ?? '',
          // Money going out (expenses and investments) is negative, so the column
          // adds up to "Cash left after investments" of the PDF report.
          e.type === 'income' ? e.amount : -e.amount,
        ]),
        `FinCalix_Expenses_${customStart}_to_${customEnd}`,
        [summarySheet(entries)],
      );
    } catch (err) {
      console.error('Excel generation failed:', err);
    } finally {
      setGenerating(null);
    }
  };

  // Category report — only the selected category's transactions for the
  // selected month (user feedback: statistics alone weren't enough; picking
  // a category must export just that category's expenses).
  // Shared builders for the app-section report data (subscriptions /
  // recurring / cards / business) over the currently selected range.
  const buildRecurringForReport = () => getAllRules()
    .filter(r => r.isActive)
    .map(r => ({
      label: r.note?.trim() || getCategoryById(r.category)?.name || r.category,
      type: (r.type === 'income' ? 'income' : 'expense') as 'income' | 'expense',
      frequency: r.frequency,
      amount: r.amount,
      nextDueDate: r.nextDueDate,
    }));

  const buildBusinessEntriesForReport = () => {
    const inRange = getAllBizEntries().filter(e => e.date >= catRange.startDate && e.date <= catRange.endDate);
    return getAllBusinesses().map(b => ({
      name: b.name,
      typeLabel: BUSINESS_TYPE_META[b.type]?.label ?? b.type,
      entries: inRange.filter(e => e.businessId === b.id).map(e => ({
        date: e.date,
        type: e.type,
        categoryLabel: getBizCategoryById(e.category)?.label ?? e.category,
        note: e.note,
        amount: e.amount,
      })),
    }));
  };

  const handleGenerateCategory = async () => {
    if (!reportCategoryId) return;
    setGenerating('category');
    try {
      // App-section reports (Subscriptions / Recurring / Cards / Business)
      if (reportCategoryId.startsWith('special:')) {
        const kind = reportCategoryId.slice('special:'.length) as 'subscriptions' | 'recurring' | 'cards' | 'business';
        await generateAppSectionPDF({
          kind,
          periodType: catRange.periodType,
          periodLabel: catRange.label,
          startDate: catRange.startDate,
          endDate: catRange.endDate,
          subscriptions: pdfSubscriptions,
          recurring: buildRecurringForReport(),
          recurringEntries: getEntriesForDateRange(catRange.startDate, catRange.endDate).filter(e => !!e.recurringId),
          creditCards: getAllCreditCards().filter(c => c.isActive),
          businesses: buildBusinessEntriesForReport(),
        });
        return;
      }
      if (!selectedReportCategory) return;
      const entries = getEntriesForDateRange(catRange.startDate, catRange.endDate);
      await generateCategoryPDF({
        periodType: catRange.periodType,
        periodLabel: catRange.label,
        startDate: catRange.startDate,
        endDate: catRange.endDate,
        category: {
          id: selectedReportCategory.id,
          name: selectedReportCategory.name,
          type: selectedReportCategory.type,
        },
        entries,
        budget: catRange.periodType === 'monthly' ? getBudgetForMonth(catRange.monthStr) : undefined,
      });
    } catch (err) {
      console.error('Category report generation failed:', err);
    } finally {
      setGenerating(null);
    }
  };

  // All-categories report — one PDF, overview page + one page per category
  // that has activity in the selected month.
  const handleGenerateAllCategories = async () => {
    setGenerating('allcats');
    try {
      const entries = getEntriesForDateRange(catRange.startDate, catRange.endDate);

      // Business totals for the selected range.
      const businesses = buildBusinessEntriesForReport()
        .map(b => ({
          name: b.name,
          typeLabel: b.typeLabel,
          income: b.entries.filter(e => e.type === 'income').reduce((s, e) => s + e.amount, 0),
          expenses: b.entries.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0),
        }))
        .filter(b => b.income > 0 || b.expenses > 0);

      await generateAllCategoriesPDF({
        periodType: catRange.periodType,
        periodLabel: catRange.label,
        startDate: catRange.startDate,
        endDate: catRange.endDate,
        entries,
        budget: catRange.periodType === 'monthly' ? getBudgetForMonth(catRange.monthStr) : undefined,
        categories: reportCategories.map(c => ({ id: c.id, name: c.name, type: c.type, color: c.color })),
        subscriptions: pdfSubscriptions,
        creditCards: getAllCreditCards().filter(c => c.isActive),
        accounts: getAllAccounts(),
        recurring: buildRecurringForReport(),
        businesses,
      });
    } catch (err) {
      console.error('All-categories report generation failed:', err);
    } finally {
      setGenerating(null);
    }
  };

  // Health report generator — forces English labels for PDF via getEnglishT
  // (jsPDF Helvetica cannot render Indian scripts).
  const handleGenerateHealth = async () => {
    setGenerating('health');
    try {
      const te = getEnglishT();
      const translatedInsights = insights.map((i) => ({
        title: te(i.titleKey),
        description: te(i.descKey),
        value: i.value,
        tone: i.type,
      }));
      await generateHealthReportPDF({
        monthLabel: currentMonth.label,
        summary: currentSummary,
        health: healthScore,
        netWorth,
        creditCards: getAllCreditCards().filter(c => c.isActive),
        insights: translatedInsights,
      });
    } catch (err) {
      console.error('Health report generation failed:', err);
    } finally {
      setGenerating(null);
    }
  };

  // Helpers
  const getSavingsColor = (rate: number) => {
    if (rate >= 20) return { color: theme.accentIncome, bg: theme.bgIncome };
    if (rate >= 10) return { color: theme.accentGold, bg: `${theme.accentGold}${isDark ? '1F' : '14'}` };
    return { color: theme.accentExpense, bg: theme.bgExpense };
  };

  const GRADE_COLORS: Record<string, string> = {
    'A+': '#16A34A', 'A': '#22c55e', 'B+': '#84cc16',
    'B': '#eab308', 'C': '#f59e0b', 'D': '#ef4444', 'F': '#dc2626',
  };

  const gradeColor = GRADE_COLORS[healthScore.grade] || theme.textMuted;
  // The grade colour as text or an icon on the card (and on its own faint tint).
  const gradeText = readableOn(gradeColor, theme.bgCard, 4.5, 0.1);

  // Pie chart data
  const expensePieData = currentSummary.expenseByCategory.slice(0, 8).map(c => ({
    label: labelUI(c.categoryName, t),
    value: c.amount,
    color: c.categoryColor,
    icon: c.categoryIcon,
  }));

  const incomePieData = currentSummary.incomeByCategory.map(c => ({
    label: labelUI(c.categoryName, t),
    value: c.amount,
    color: c.categoryColor,
    icon: c.categoryIcon,
  }));

  // Download cards: one semantic colour each, as a faint card tint, a border and the accent.
  const tintOf = (accent: string) => ({ bg: `${accent}${isDark ? '1A' : '12'}`, border: `${accent}${isDark ? '33' : '40'}`, accent });
  const downloadCards = [
    {
      type: 'daily' as const,
      title: t('expenses.dailyReport'),
      subtitle: formatDateUI(new Date(reportDate + 'T00:00:00'), { day: 'numeric', month: 'short', year: 'numeric' }),
      icon: Calendar,
      tint: tintOf(c.info),
      onPrev: () => { const d = new Date(reportDate + 'T00:00:00'); d.setDate(d.getDate() - 1); setReportDate(toLocalDateStr(d)); },
      onNext: () => { const d = new Date(reportDate + 'T00:00:00'); d.setDate(d.getDate() + 1); if (d <= new Date()) setReportDate(toLocalDateStr(d)); },
    },
    {
      type: 'weekly' as const,
      title: t('expenses.weeklyReport'),
      subtitle: rangeLabelUI(selectedWeek),
      icon: BarChart3,
      tint: tintOf(c.success),
      onPrev: () => setReportWeekOffset(o => o - 1),
      onNext: () => { if (reportWeekOffset < 0) setReportWeekOffset(o => o + 1); },
    },
    {
      type: 'monthly' as const,
      title: t('expenses.monthlyReport'),
      subtitle: rangeLabelUI(selectedMonth),
      icon: FileText,
      tint: tintOf(c.accent),
      onPrev: () => setReportMonthOffset(o => o - 1),
      onNext: () => { if (reportMonthOffset < 0) setReportMonthOffset(o => o + 1); },
    },
    {
      type: 'annual' as const,
      title: t('expenses.annualReport'),
      subtitle: String(selectedYear.year),
      icon: TrendingUp,
      tint: tintOf(c.warning),
      onPrev: () => setReportYearOffset(o => o - 1),
      onNext: () => { if (reportYearOffset < 0) setReportYearOffset(o => o + 1); },
    },
  ];

  return (
    <div className="space-y-5 pb-6">
      {/* ── Section Toggle ── */}
      <div className="flex rounded-xl p-1 gap-1" style={{ backgroundColor: theme.bgPrimary }}>
        {[
          { id: 'overview' as const, label: t('expenses.insightsOverview'), icon: '📊' },
          { id: 'download' as const, label: t('expenses.downloadReports'), icon: '📥' },
        ].map(sec => (
          <button
            key={sec.id}
            onClick={() => setActiveSection(sec.id)}
            className="flex-1 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
            style={{
              backgroundColor: activeSection === sec.id ? theme.bgCard : 'transparent',
              color: activeSection === sec.id ? theme.textPrimary : theme.textMuted,
              boxShadow: activeSection === sec.id ? theme.shadowSoft : 'none',
            }}
          >
            <span>{sec.icon}</span> {sec.label}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        {activeSection === 'overview' ? (
          <motion.div
            key="overview"
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 10 }}
            className="space-y-5"
          >
            {/* ═══ 1. FINANCIAL HEALTH SCORE ═══ */}
            <div
              className="rounded-2xl p-5 relative overflow-hidden"
              style={{
                backgroundColor: theme.bgCard,
                boxShadow: theme.shadowCard,
                border: `1px solid ${theme.borderSubtle}`,
              }}
            >
              {/* Subtle gradient overlay */}
              <div
                className="absolute inset-0 opacity-[0.03] pointer-events-none"
                style={{
                  background: `radial-gradient(circle at 50% 0%, ${gradeColor}, transparent 70%)`,
                }}
              />

              <div className="flex items-center gap-2 mb-3">
                <Heart size={16} style={{ color: gradeText }} />
                <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  {t('expenses.financialHealth')}
                </h3>
                <span className="text-[9px] px-2 py-0.5 rounded-full font-bold ml-auto"
                  style={{ backgroundColor: `${gradeColor}15`, color: gradeText }}>
                  {rangeLabelUI(currentMonth)}
                </span>
                {/* Download Health Report button */}
                <button
                  onClick={handleGenerateHealth}
                  disabled={generating !== null}
                  title={t('expenses.downloadHealthReport')}
                  aria-label={t('expenses.downloadHealthReport')}
                  className="w-7 h-7 rounded-lg flex items-center justify-center transition-all active:scale-95 disabled:opacity-50"
                  style={{ backgroundColor: `${gradeColor}15`, color: gradeText }}
                >
                  {generating === 'health' ? (
                    <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
                      <Download size={12} />
                    </motion.div>
                  ) : (
                    <Download size={12} />
                  )}
                </button>
              </div>

              {/* No score before the month has income (owner, 29 Nov 2026): nothing to grade yet. */}
              {currentSummary.totalIncome <= 0 ? (
                <p className="text-sm font-semibold text-center py-6 break-words" style={{ color: theme.textSecondary }} data-health-empty>
                  {t('expenses.healthNeedsIncome')}
                </p>
              ) : (<>
              {/* Gauge */}
              <div className="flex justify-center">
                <HealthScoreGauge
                  score={healthScore}
                  size={180}
                  textColor={theme.textPrimary}
                  mutedColor={theme.textMuted}
                  bgColor={theme.borderSubtle}
                />
              </div>

              {/* Score Breakdown - 4 pillars */}
              <div className="grid grid-cols-4 gap-2 mt-4">
                {[
                  { key: 'savings', score: healthScore.breakdown.savingsScore, max: 25, icon: '💰', label: t('expenses.healthSavings'), color: c.success },
                  { key: 'debt', score: healthScore.breakdown.debtScore, max: 25, icon: '🏦', label: t('expenses.healthDebt'), color: c.info },
                  { key: 'invest', score: healthScore.breakdown.investmentScore, max: 25, icon: '📈', label: t('expenses.healthInvest'), color: c.accent },
                  { key: 'budget', score: healthScore.breakdown.budgetScore, max: 25, icon: '🎯', label: t('expenses.healthBudget'), color: c.warning, notSet: !healthScore.metrics.budgetSet },
                ].map((pillar: { key: string; score: number; max: number; icon: string; label: string; color: string; notSet?: boolean }) => (
                  <div key={pillar.key} className="flex flex-col items-center gap-1">
                    <span className="text-base">{pillar.icon}</span>
                    <div className="w-full h-2 rounded-full overflow-hidden" style={{ backgroundColor: theme.borderSubtle }}>
                      <motion.div
                        className="h-full rounded-full"
                        style={{ backgroundColor: pillar.color }}
                        initial={{ width: 0 }}
                        animate={{ width: `${(pillar.score / pillar.max) * 100}%` }}
                        transition={{ duration: 0.8, delay: 0.2 }}
                      />
                    </div>
                    <span className="text-[8px] font-bold" style={{ color: pillar.notSet ? theme.textMuted : pillar.color }}>
                      {pillar.notSet ? t('expenses.notSet') : `${pillar.score}/${pillar.max}`}
                    </span>
                    <span className="text-[8px] font-medium text-center leading-tight" style={{ color: theme.textMuted }}>
                      {pillar.label}
                    </span>
                  </div>
                ))}
              </div>

              {/* Key Metrics Row */}
              <div className="grid grid-cols-3 gap-2 mt-4 pt-3" style={{ borderTop: `1px solid ${theme.borderSubtle}` }}>
                <div className="text-center">
                  <span className="text-[9px] block" style={{ color: theme.textMuted }}>{t('expenses.savingsRateLabel')}</span>
                  <span className="text-xs font-bold" style={{ color: healthScore.metrics.savingsRate >= 20 ? theme.accentIncome : theme.accentExpense }}>
                    {fmtPct(healthScore.metrics.savingsRate)}
                  </span>
                </div>
                <div className="text-center">
                  <span className="text-[9px] block" style={{ color: theme.textMuted }}>{t('expenses.debtToIncome')}</span>
                  <span className="text-xs font-bold" style={{ color: healthScore.metrics.debtToIncomeRatio <= 30 ? theme.accentIncome : theme.accentExpense }}>
                    {fmtPct(healthScore.metrics.debtToIncomeRatio)}
                  </span>
                </div>
                <div className="text-center">
                  <span className="text-[9px] block" style={{ color: theme.textMuted }}>{t('expenses.emergencyFund')}</span>
                  {/* Without accounts there is no money to count: "Not set", not "0.0 months". */}
                  {accounts.length === 0 ? (
                    <span className="text-xs font-bold" style={{ color: theme.textMuted }}>{t('expenses.notSet')}</span>
                  ) : (
                  <span className="text-xs font-bold" style={{ color: healthScore.metrics.emergencyFundMonths >= 3 ? theme.accentIncome : theme.accentExpense }}>
                    {healthScore.metrics.emergencyFundMonths.toFixed(1)} {t('expenses.months')}
                  </span>
                  )}
                </div>
              </div>
              </>)}
            </div>

            {/* ═══ 2. NET WORTH & ASSETS vs LIABILITIES ═══ */}
            <div
              className="rounded-2xl p-5"
              style={{
                backgroundColor: theme.bgCard,
                boxShadow: theme.shadowCard,
                border: `1px solid ${theme.borderSubtle}`,
              }}
            >
              <div className="flex items-center gap-2 mb-4">
                <Landmark size={16} style={{ color: theme.accentGold }} />
                <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  {t('expenses.assetsVsLiab')}
                </h3>
              </div>

              {/* Net Worth Hero */}
              <div className="rounded-xl p-4 mb-4 text-center"
                style={{
                  background: isDark
                    ? `linear-gradient(135deg, ${c.success}1F, ${c.info}1F)`
                    : `linear-gradient(135deg, ${c.success}14, ${c.info}14)`,
                  border: `1px solid ${c.success}33`,
                }}>
                <span className="text-[10px] font-bold block mb-1" style={{ color: readableOn(theme.textMuted, theme.bgCard, 4.6, 0.2) }}>
                  {t('expenses.totalNetWorth')}
                </span>
                <motion.span
                  className="text-2xl font-black block"
                  style={{ color: netWorth.netWorth >= 0 ? theme.accentIncome : theme.accentExpense }}
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                >
                  {fmtINR(netWorth.netWorth)}
                </motion.span>
                <span className="text-[9px] mt-1 block" style={{ color: readableOn(theme.textMuted, theme.bgCard, 4.6, 0.2) }}>
                  {t('expenses.debtToAssetRatio')}: {fmtPct(netWorth.debtToAssetRatio)}
                </span>
              </div>

              {/* Assets vs Liabilities Bars */}
              <div className="space-y-3">
                {/* Assets */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold flex items-center gap-1" style={{ color: theme.accentIncome }}>
                      <TrendingUp size={12} /> {t('expenses.assets')}
                    </span>
                    <span className="text-xs font-bold" style={{ color: theme.accentIncome }}>
                      {fmtINRShort(netWorth.totalAssets)}
                    </span>
                  </div>
                  {/* Asset breakdown bar */}
                  <div className="h-6 rounded-lg overflow-hidden flex" style={{ backgroundColor: theme.borderSubtle }}>
                    {netWorth.assetBreakdown.map((a, i) => (
                      <motion.div
                        key={i}
                        className="h-full flex items-center justify-center"
                        style={{
                          backgroundColor: fillPair(a.color).bg,
                          width: netWorth.totalAssets > 0 ? `${(a.value / netWorth.totalAssets) * 100}%` : '0%',
                        }}
                        initial={{ width: 0 }}
                        animate={{ width: netWorth.totalAssets > 0 ? `${(a.value / netWorth.totalAssets) * 100}%` : '0%' }}
                        transition={{ duration: 0.6, delay: i * 0.1 }}
                      >
                        {(a.value / netWorth.totalAssets) * 100 > 15 && (
                          <span className="text-[8px] font-bold" style={{ color: fillPair(a.color).fg }}>{((a.value / netWorth.totalAssets) * 100).toFixed(0)}%</span>
                        )}
                      </motion.div>
                    ))}
                  </div>
                  {/* Asset items */}
                  <div className="mt-2 space-y-1">
                    {netWorth.assetBreakdown.map((a, i) => (
                      <div key={i} className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <div className="w-2 h-2 rounded-full" style={{ backgroundColor: fillPair(a.color).bg }} />
                          <span className="text-[10px]" style={{ color: theme.textSecondary }}>{a.icon} {t(a.label)}</span>
                        </div>
                        <span className="text-[10px] font-bold" style={{ color: theme.textPrimary }}>{fmtINRShort(a.value)}</span>
                      </div>
                    ))}
                    {netWorth.assetBreakdown.length === 0 && (
                      <span className="text-[10px]" style={{ color: theme.textMuted }}>{t('expenses.noAssetsAdded')}</span>
                    )}
                  </div>
                </div>

                {/* Divider */}
                <div style={{ borderBottom: `1px dashed ${theme.borderSubtle}` }} />

                {/* Liabilities */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold flex items-center gap-1" style={{ color: theme.accentExpense }}>
                      <AlertTriangle size={12} /> {t('expenses.liabilities')}
                    </span>
                    <span className="text-xs font-bold" style={{ color: theme.accentExpense }}>
                      {fmtINRShort(netWorth.totalLiabilities)}
                    </span>
                  </div>
                  {/* Liability breakdown bar */}
                  {netWorth.totalLiabilities > 0 && (
                    <div className="h-6 rounded-lg overflow-hidden flex" style={{ backgroundColor: theme.borderSubtle }}>
                      {netWorth.liabilityBreakdown.map((l, i) => (
                        <motion.div
                          key={i}
                          className="h-full flex items-center justify-center"
                          style={{
                            backgroundColor: fillPair(l.color).bg,
                            width: `${(l.value / netWorth.totalLiabilities) * 100}%`,
                          }}
                          initial={{ width: 0 }}
                          animate={{ width: `${(l.value / netWorth.totalLiabilities) * 100}%` }}
                          transition={{ duration: 0.6, delay: i * 0.1 }}
                        >
                          {(l.value / netWorth.totalLiabilities) * 100 > 15 && (
                            <span className="text-[8px] font-bold" style={{ color: fillPair(l.color).fg }}>{((l.value / netWorth.totalLiabilities) * 100).toFixed(0)}%</span>
                          )}
                        </motion.div>
                      ))}
                    </div>
                  )}
                  {/* Liability items */}
                  <div className="mt-2 space-y-1">
                    {netWorth.liabilityBreakdown.map((l, i) => (
                      <div key={i} className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <div className="w-2 h-2 rounded-full" style={{ backgroundColor: fillPair(l.color).bg }} />
                          <span className="text-[10px]" style={{ color: theme.textSecondary }}>{l.icon} {l.label}</span>
                        </div>
                        <span className="text-[10px] font-bold" style={{ color: theme.textPrimary }}>{fmtINRShort(l.value)}</span>
                      </div>
                    ))}
                    {netWorth.liabilityBreakdown.length === 0 && (
                      <span className="text-[10px]" style={{ color: theme.textMuted }}>{t('expenses.noLiabilities')}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Monthly EMI */}
              {healthScore.metrics.monthlyEmiTotal > 0 && (
                <div className="mt-3 p-3 rounded-xl flex items-center justify-between"
                  style={{
                    backgroundColor: `${theme.accentExpense}14`,
                    border: `1px solid ${theme.accentExpense}26`,
                  }}>
                  <span className="text-[10px] font-bold" style={{ color: theme.textSecondary }}>
                    💳 {t('expenses.monthlyEmiTotal')}
                  </span>
                  <span className="text-xs font-bold" style={{ color: readableOn(theme.accentExpense, theme.bgCard, 4.5, 0.09) }}>
                    {fmtINR(healthScore.metrics.monthlyEmiTotal)}{t('expenses.perMonth')}
                  </span>
                </div>
              )}
            </div>

            {/* ═══ 3. SPENDING BREAKDOWN PIE CHARTS ═══ */}
            {(currentSummary.expenseByCategory.length > 0 || currentSummary.incomeByCategory.length > 0) && (
              <div
                className="rounded-2xl p-5"
                style={{
                  backgroundColor: theme.bgCard,
                  boxShadow: theme.shadowSoft,
                  border: `1px solid ${theme.borderSubtle}`,
                }}
              >
                <div className="flex items-center gap-2 mb-4">
                  <PieChart size={16} style={{ color: theme.accentInvestment }} />
                  <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    {t('expenses.spendingBreakdown')}
                  </h3>
                </div>

                {/* Expense Pie */}
                {expensePieData.length > 0 && (
                  <div className="mb-5">
                    <span className="text-[10px] font-bold block mb-3 text-center" style={{ color: theme.accentExpense }}>
                      {t('expenses.expensesByCategory')}
                    </span>
                    <SVGPieChart
                      data={expensePieData}
                      size={180}
                      innerRadius={50}
                      showLabels
                      showLegend
                      centerValue={fmtINRShort(currentSummary.totalExpenses)}
                      centerLabel={t('expenses.totalLabel')}
                      textColor={theme.textPrimary}
                      mutedColor={theme.textSecondary}
                    />
                  </div>
                )}

                {/* Income Pie */}
                {incomePieData.length > 0 && (
                  <div className="pt-4" style={{ borderTop: `1px solid ${theme.borderSubtle}` }}>
                    <span className="text-[10px] font-bold block mb-3 text-center" style={{ color: theme.accentIncome }}>
                      {t('expenses.incomeBySource')}
                    </span>
                    <SVGPieChart
                      data={incomePieData}
                      size={180}
                      innerRadius={50}
                      showLabels
                      showLegend
                      centerValue={fmtINRShort(currentSummary.totalIncome)}
                      centerLabel={t('expenses.totalLabel')}
                      textColor={theme.textPrimary}
                      mutedColor={theme.textSecondary}
                    />
                  </div>
                )}
              </div>
            )}

            {/* ═══ 4. SPENDING INSIGHTS ═══ */}
            {insights.length > 0 && (
              <div
                className="rounded-2xl p-5"
                style={{
                  backgroundColor: theme.bgCard,
                  boxShadow: theme.shadowSoft,
                  border: `1px solid ${theme.borderSubtle}`,
                }}
              >
                <div className="flex items-center gap-2 mb-4">
                  <Shield size={16} style={{ color: theme.accentGold }} />
                  <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    {t('expenses.smartInsights')}
                  </h3>
                </div>

                <div className="space-y-2.5">
                  {insights.map((insight, idx) => {
                    const colors = {
                      warning: { bg: `${c.danger}14`, border: `${c.danger}33`, text: c.danger },
                      positive: { bg: `${c.success}14`, border: `${c.success}33`, text: c.success },
                      info: { bg: `${c.info}14`, border: `${c.info}33`, text: c.info },
                    }[insight.type];

                    return (
                      <motion.div
                        key={idx}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.08 }}
                        className="rounded-xl p-3 flex items-start gap-2.5"
                        style={{
                          backgroundColor: colors.bg,
                          border: `1px solid ${colors.border}`,
                        }}
                      >
                        <span className="text-lg flex-shrink-0">{insight.icon}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold" style={{ color: theme.textPrimary }}>
                              {t(insight.titleKey)}
                            </span>
                            {insight.value && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full flex-shrink-0"
                                style={{ backgroundColor: `${colors.text}15`, color: readableOn(colors.text, theme.bgCard, 4.5, 0.2) }}>
                                {insight.value}
                              </span>
                            )}
                          </div>
                          <p className="text-[9px] mt-0.5" style={{ color: theme.textSecondary }}>
                            {t(insight.descKey)}
                          </p>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ═══ 5. 6-MONTH TREND ═══ */}
            {monthsWithData.length > 0 && (
              <div
                className="rounded-2xl p-4"
                style={{
                  backgroundColor: theme.bgCard,
                  boxShadow: theme.shadowSoft,
                  border: `1px solid ${theme.borderSubtle}`,
                }}
              >
                <h3 className="text-sm font-bold mb-4 flex items-center gap-2" style={{ color: theme.textPrimary }}>
                  <TrendingUp size={16} style={{ color: theme.accentGold }} />
                  {t('expenses.savingsRateTrend')}
                </h3>

                <div className="space-y-2.5">
                  {last6Months.filter(m => m.hasData).map((m, idx) => {
                    const colors = getSavingsColor(m.savingsRate);
                    const rating = getSavingsRating(m.savingsRate);
                    return (
                      <motion.div
                        key={m.month}
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.3, delay: idx * 0.06 }}
                        className="flex items-center gap-3"
                      >
                        <span className="text-[11px] font-bold w-10 flex-shrink-0" style={{ color: theme.textPrimary }}>
                          {m.shortLabel}
                        </span>
                        <div className="flex-1 h-7 rounded-lg overflow-hidden relative" style={{ backgroundColor: theme.borderSubtle }}>
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.max(0, Math.min(100, m.savingsRate))}%` }}
                            transition={{ duration: 0.6, ease: 'easeOut', delay: idx * 0.08 }}
                            className="h-full rounded-lg"
                            style={{ backgroundColor: colors.bg }}
                          />
                          <span className="absolute inset-y-0 right-2 flex items-center text-[10px] font-bold" style={{ color: colors.color }}>
                            {fmtPct(m.savingsRate)}
                          </span>
                        </div>
                        <span className="text-[9px] font-bold px-2 py-1 rounded-full flex-shrink-0"
                          style={{ backgroundColor: `${rating.color}15`, color: rating.color }}>
                          {rating.emoji}
                        </span>
                      </motion.div>
                    );
                  })}
                </div>

                {/* Legend */}
                <div className="flex items-center justify-center gap-4 mt-4 pt-3"
                  style={{ borderTop: `1px solid ${theme.borderSubtle}` }}>
                  {[
                    { label: t('expenses.good'), color: theme.accentIncome },
                    { label: t('expenses.moderate'), color: theme.accentGold },
                    { label: t('expenses.low'), color: theme.accentExpense },
                  ].map(item => (
                    <div key={item.label} className="flex items-center gap-1.5">
                      <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                      <span className="text-[9px] font-medium" style={{ color: theme.textSecondary }}>{item.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ═══ 6. LAST 6 MONTHS TABLE ═══ */}
            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: theme.bgCard,
                boxShadow: theme.shadowSoft,
                border: `1px solid ${theme.borderSubtle}`,
              }}
            >
              <h3 className="text-sm font-bold mb-4 flex items-center gap-2" style={{ color: theme.textPrimary }}>
                <BarChart3 size={16} style={{ color: theme.accentInvestment }} />
                {t('expenses.last6Months')}
              </h3>

              {monthsWithData.length === 0 ? (
                <div className="flex flex-col items-center py-8">
                  <span className="text-3xl mb-2">📭</span>
                  <p className="text-xs text-center" style={{ color: theme.textMuted }}>
                    {t('expenses.noDataLast6')}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {last6Months.map((m, idx) => {
                    const savingsColors = getSavingsColor(m.savingsRate);
                    const prevM = last6Months[idx + 1];
                    const change = prevM
                      ? formatChange(m.expenses, prevM.expenses)
                      : { display: '', color: theme.textMuted, isNew: false };
                    const showNewBadge = prevM && prevM.expenses === 0 && m.expenses > 0;

                    return (
                      <motion.div
                        key={m.month}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3, delay: idx * 0.05 }}
                        className="rounded-xl p-3"
                        style={{
                          backgroundColor: m.hasData ? theme.bgCardElevated : isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.01)',
                          border: `1px solid ${theme.borderSubtle}`,
                          opacity: m.hasData ? 1 : 0.5,
                        }}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold" style={{ color: theme.textPrimary }}>{monthYearUI(Number(m.month.slice(5, 7)), Number(m.month.slice(0, 4)))}</span>
                          {m.hasData && (showNewBadge || change.isNew) ? (
                            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full"
                              style={{ backgroundColor: `${c.info}${isDark ? '26' : '14'}`, color: readableOn(c.info, theme.bgCardElevated, 4.5, 0.16) }}>
                              {t('expenses.new')}
                            </span>
                          ) : m.hasData && change.display ? (
                            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full"
                              style={{ backgroundColor: `${change.color}15`, color: readableOn(change.color, theme.bgCardElevated, 4.5, 0.09) }}>
                              {change.display}
                            </span>
                          ) : null}
                        </div>

                        {m.hasData ? (
                          <>
                            {/* Income, Expenses; then Investments right before "Cash left after investments" (owner, 28 Nov 2026). */}
                            <div className="grid grid-cols-2 gap-x-3 gap-y-2 mb-2">
                              <div>
                                <span className="text-[9px] font-medium block" style={{ color: theme.textMuted }}>{t('expenses.incomeLabel')}</span>
                                <span className="text-[11px] font-bold" style={{ color: theme.accentIncome }}>{fmtINRShort(m.income)}</span>
                              </div>
                              <div>
                                <span className="text-[9px] font-medium block" style={{ color: theme.textMuted }}>{t('expenses.expensesLabel')}</span>
                                <span className="text-[11px] font-bold" style={{ color: theme.accentExpense }}>{fmtINRShort(m.expenses)}</span>
                              </div>
                              <div>
                                <span className="text-[9px] font-medium block" style={{ color: theme.textMuted }}>{t('expenses.investmentsLabel', 'Investments')}</span>
                                <span className="text-[11px] font-bold" style={{ color: theme.accentInvestment }}>{fmtINRShort(m.investments)}</span>
                              </div>
                              <div>
                                <span className="text-[9px] font-medium block leading-tight" style={{ color: theme.textMuted }}>{t('expenses.cashLeft', 'Cash left after investments')}</span>
                                <span className="text-[11px] font-bold" style={{ color: m.savings >= 0 ? theme.accentIncome : theme.accentExpense }}>
                                  {fmtINRShort(m.savings)}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: savingsColors.color }} />
                              <div className="flex-1 h-[6px] rounded-full overflow-hidden" style={{ backgroundColor: theme.borderSubtle }}>
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: `${Math.max(0, Math.min(100, m.savingsRate))}%` }}
                                  transition={{ duration: 0.6, delay: idx * 0.08 }}
                                  className="h-full rounded-full"
                                  style={{ backgroundColor: savingsColors.color }}
                                />
                              </div>
                              <span className="text-[9px] font-bold flex-shrink-0 min-w-[36px] text-right" style={{ color: savingsColors.color }}>
                                {fmtPct(m.savingsRate)}
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="flex items-center justify-center py-2">
                            <span className="text-[10px] tracking-widest" style={{ color: theme.textMuted }}>- - -</span>
                          </div>
                        )}
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="download"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            className="space-y-5"
          >
            {/* ═══ DOWNLOAD REPORTS ═══ */}
            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: theme.bgCard,
                boxShadow: theme.shadowSoft,
                border: `1px solid ${theme.borderSubtle}`,
              }}
            >
              <h3 className="text-sm font-bold mb-1 flex items-center gap-2" style={{ color: theme.textPrimary }}>
                <Download size={16} style={{ color: theme.accentGold }} />
                {t('expenses.quickDownload')}
              </h3>
              <p className="text-[11px] mb-4" style={{ color: theme.textSecondary }}>
                {t('expenses.quickDownloadDesc')}
              </p>

              <div className="grid grid-cols-2 gap-3">
                {downloadCards.map((card, idx) => {
                  const Icon = card.icon;
                  const isLoading = generating === card.type;
                  return (
                    <motion.div
                      key={card.type}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3, delay: idx * 0.08 }}
                      className="rounded-xl p-3.5 flex flex-col gap-2"
                      style={{ backgroundColor: card.tint.bg, border: `1px solid ${card.tint.border}` }}
                    >
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${card.tint.accent}20` }}>
                          <Icon size={14} style={{ color: card.tint.accent }} />
                        </div>
                        <span className="text-xs font-bold" style={{ color: theme.textPrimary }}>{card.title}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <button onClick={(e) => { e.stopPropagation(); card.onPrev(); }} className="w-6 h-6 rounded-full flex items-center justify-center" style={{ backgroundColor: `${card.tint.accent}15` }}>
                          <ChevronLeft size={12} style={{ color: card.tint.accent }} />
                        </button>
                        <span className="text-[10px] font-bold" style={{ color: theme.textSecondary }}>{card.subtitle}</span>
                        <button onClick={(e) => { e.stopPropagation(); card.onNext(); }} className="w-6 h-6 rounded-full flex items-center justify-center" style={{ backgroundColor: `${card.tint.accent}15` }}>
                          <ChevronRight size={12} style={{ color: card.tint.accent }} />
                        </button>
                      </div>
                      <button
                        onClick={() => handleGenerate(card.type)}
                        disabled={generating !== null}
                        className="w-full py-2 rounded-lg text-[10px] font-bold disabled:opacity-50 transition-all active:scale-95 flex items-center justify-center gap-1"
                        style={{ backgroundColor: accentFill(card.tint.accent, theme.onAccent), color: theme.onAccent }}
                      >
                        {isLoading ? (
                          <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
                            <Download size={12} />
                          </motion.div>
                        ) : (
                          <><Download size={12} />{t('common.download')}</>
                        )}
                      </button>
                    </motion.div>
                  );
                })}
              </div>
            </div>

            {/* ═══ CATEGORY REPORT CARD ═══ */}
            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: theme.bgCard,
                boxShadow: theme.shadowSoft,
                border: `1px solid ${theme.borderSubtle}`,
              }}
            >
              <h3 className="text-sm font-bold mb-1 flex items-center gap-2" style={{ color: theme.textPrimary }}>
                <PieChart size={16} style={{ color: catReportText }} />
                {t('expenses.categoryReport', 'Category Report')}
              </h3>
              <p className="text-[11px] mb-4" style={{ color: theme.textSecondary }}>
                {t('expenses.categoryReportDesc', 'Pick one category and download a monthly report with only that category\'s transactions')}
              </p>

              {/* Period pills — daily / weekly / monthly / annual */}
              <div className="flex rounded-xl p-1 gap-1 mb-3" style={{ backgroundColor: theme.bgPrimary }}>
                {([
                  { id: 'daily' as const, label: t('biz.period.daily', 'Daily') },
                  { id: 'weekly' as const, label: t('biz.period.weekly', 'Weekly') },
                  { id: 'monthly' as const, label: t('biz.period.monthly', 'Monthly') },
                  { id: 'annual' as const, label: t('biz.period.yearly', 'Yearly') },
                ]).map(p => (
                  <button
                    key={p.id}
                    onClick={() => setCatPeriod(p.id)}
                    className="flex-1 py-1.5 rounded-lg text-[10px] font-bold transition-all"
                    style={{
                      backgroundColor: catPeriod === p.id ? catReportFill : 'transparent',
                      color: catPeriod === p.id ? theme.onAccent : theme.textMuted,
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Period selector (prev / label / next) */}
              <div className="flex items-center justify-between mb-3 rounded-xl px-3 py-2"
                style={{ backgroundColor: theme.bgPrimary, border: `1px solid ${theme.borderSubtle}` }}>
                <button onClick={catNavPrev}
                  className="w-7 h-7 rounded-full flex items-center justify-center"
                  style={{ backgroundColor: `${CATEGORY_REPORT_COLOR}15` }}>
                  <ChevronLeft size={14} style={{ color: catReportText }} />
                </button>
                <span className="text-xs font-bold" style={{ color: theme.textPrimary }}>{rangeLabelUI({ start: catRange.startDate, end: catRange.endDate, label: catRange.label })}</span>
                <button onClick={catNavNext}
                  className="w-7 h-7 rounded-full flex items-center justify-center disabled:opacity-50"
                  disabled={catNavNextDisabled}
                  style={{ backgroundColor: `${CATEGORY_REPORT_COLOR}15` }}>
                  <ChevronRight size={14} style={{ color: catReportText }} />
                </button>
              </div>

              {/* Category picker */}
              <select
                value={reportCategoryId}
                onChange={e => setReportCategoryId(e.target.value)}
                className="w-full px-3 py-2.5 min-h-[48px] rounded-xl text-xs font-semibold mb-3 focus:outline-none border-[1.5px] border-border"
                style={{
                  backgroundColor: theme.bgPrimary,
                  color: reportCategoryId ? theme.textPrimary : theme.textMuted,
                }}
              >
                <option value="">{t('expenses.chooseCategory', 'Choose a category...')}</option>
                <optgroup label={t('expenses.appSections', 'App Sections')}>
                  <option value="special:subscriptions">{'\u{1F501}'} {t('expenses.subscriptions', 'Subscriptions')}</option>
                  <option value="special:recurring">{'\u{1F504}'} {t('recurring.title', 'Recurring Transactions')}</option>
                  <option value="special:cards">{'\u{1F4B3}'} {t('expenses.creditCards', 'Credit Cards')}</option>
                  <option value="special:business">{'\u{1F3EA}'} {t('biz.title', 'Business Tracker')}</option>
                </optgroup>
                <optgroup label={t('expenses.expensesLabel', 'Expenses')}>
                  {reportCategories.filter(c => c.type === 'expense').map(c => (
                    <option key={c.id} value={c.id}>{c.icon} {catNameUI(c, t)}</option>
                  ))}
                </optgroup>
                <optgroup label={t('expenses.incomeLabel', 'Income')}>
                  {reportCategories.filter(c => c.type === 'income').map(c => (
                    <option key={c.id} value={c.id}>{c.icon} {catNameUI(c, t)}</option>
                  ))}
                </optgroup>
                {reportCategories.some(c => c.type === 'investment') && (
                  <optgroup label={t('expenses.investmentsLabel', 'Investments')}>
                    {reportCategories.filter(c => c.type === 'investment').map(c => (
                      <option key={c.id} value={c.id}>{c.icon} {catNameUI(c, t)}</option>
                    ))}
                  </optgroup>
                )}
              </select>

              <button
                onClick={handleGenerateCategory}
                disabled={generating !== null || !reportCategoryId}
                className="w-full py-2.5 rounded-xl text-xs font-bold disabled:opacity-50 transition-all active:scale-95 flex items-center justify-center gap-1.5"
                style={{ backgroundColor: catReportFill, color: theme.onAccent }}
              >
                {generating === 'category' ? (
                  <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
                    <Download size={14} />
                  </motion.div>
                ) : (
                  <>
                    <Download size={14} />
                    {t('expenses.downloadCategoryReport', 'Download Category Report')}
                  </>
                )}
              </button>

              {/* All categories in one PDF — overview + one page per category */}
              <button
                onClick={handleGenerateAllCategories}
                disabled={generating !== null}
                className="w-full mt-2 py-2.5 rounded-xl text-xs font-bold disabled:opacity-50 transition-all active:scale-95 flex items-center justify-center gap-1.5"
                style={{
                  backgroundColor: theme.bgCard,
                  color: catReportText,
                  border: `1.5px solid ${CATEGORY_REPORT_COLOR}50`,
                }}
              >
                {generating === 'allcats' ? (
                  <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
                    <Download size={14} />
                  </motion.div>
                ) : (
                  <>
                    <Download size={14} />
                    {t('expenses.downloadAllCategories', 'All Categories - One Report')}
                  </>
                )}
              </button>
            </div>

            {/* ═══ CUSTOM DATE RANGE CARD ═══ */}
            <div
              className="rounded-2xl p-4"
              style={{
                backgroundColor: theme.bgCard,
                boxShadow: theme.shadowSoft,
                border: `1px solid ${theme.borderSubtle}`,
              }}
            >
              <h3 className="text-sm font-bold mb-1 flex items-center gap-2" style={{ color: theme.textPrimary }}>
                <Calendar size={16} style={{ color: theme.accentInvestment }} />
                {t('expenses.customRange')}
              </h3>
              <p className="text-[11px] mb-4" style={{ color: theme.textSecondary }}>
                {t('expenses.customRangeDesc')}
              </p>

              {/* Date inputs */}
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="text-[10px] font-bold block mb-1.5" style={{ color: theme.textMuted }}>
                    {t('expenses.fromDate')}
                  </label>
                  <div style={{ '--et-field': theme.bgPrimary, '--et-ink': theme.textPrimary } as CSSProperties}>
                    <DateInput
                      value={customStart}
                      max={customEnd}
                      onChange={v => { if (v) setCustomStart(v); }}
                      className="w-full px-3 py-2 rounded-lg text-xs font-semibold focus:outline-none border-[1.5px] border-border bg-[var(--et-field)] text-[color:var(--et-ink)]"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold block mb-1.5" style={{ color: theme.textMuted }}>
                    {t('expenses.toDate')}
                  </label>
                  <div style={{ '--et-field': theme.bgPrimary, '--et-ink': theme.textPrimary } as CSSProperties}>
                    <DateInput
                      value={customEnd}
                      min={customStart}
                      max={getTodayStr()}
                      onChange={v => { if (v) setCustomEnd(v); }}
                      className="w-full px-3 py-2 rounded-lg text-xs font-semibold focus:outline-none border-[1.5px] border-border bg-[var(--et-field)] text-[color:var(--et-ink)]"
                    />
                  </div>
                </div>
              </div>

              {/* Quick presets */}
              <div className="flex gap-2 mb-4 flex-wrap">
                {[
                  { key: '7d', label: t('expenses.last7Days'), days: 7 },
                  { key: '15d', label: t('expenses.last15Days'), days: 15 },
                  { key: '30d', label: t('expenses.last30Days'), days: 30 },
                  { key: '90d', label: t('expenses.last90Days'), days: 90 },
                ].map(preset => (
                  <button
                    key={preset.key}
                    onClick={() => {
                      const end = new Date();
                      const start = new Date();
                      start.setDate(start.getDate() - (preset.days - 1));
                      const fmt = (d: Date) =>
                        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                      setCustomStart(fmt(start));
                      setCustomEnd(fmt(end));
                    }}
                    className="px-3 py-1.5 rounded-full text-[10px] font-bold transition-colors"
                    style={{
                      backgroundColor: theme.accentInvestment + '15',
                      color: theme.accentInvestment,
                      border: `1px solid ${theme.accentInvestment}30`,
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Range summary */}
              <div
                className="rounded-xl p-3 mb-3"
                style={{
                  backgroundColor: theme.bgPrimary,
                  border: `1px solid ${theme.borderSubtle}`,
                }}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold" style={{ color: theme.textSecondary }}>
                    {rangeLabelUI({ start: customStart, end: customEnd, label: formatRangeLabel(customStart, customEnd) })}
                  </span>
                  <span
                    className="text-[9px] font-bold px-2 py-0.5 rounded-full"
                    style={{
                      backgroundColor: theme.accentInvestment + '15',
                      color: theme.accentInvestment,
                    }}
                  >
                    {customRangeDays} {t('expenses.days')}
                  </span>
                </div>
                {/* Income, Expenses; then Investments right before "Cash left after investments" (owner, 28 Nov 2026). */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                  <div>
                    <span className="text-[9px] block" style={{ color: theme.textMuted }}>
                      {t('expenses.incomeLabel')}
                    </span>
                    <span className="text-xs font-bold" style={{ color: theme.accentIncome }}>
                      {fmtINRShort(customRangeSummary.totalIncome)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[9px] block" style={{ color: theme.textMuted }}>
                      {t('expenses.expensesLabel')}
                    </span>
                    <span className="text-xs font-bold" style={{ color: theme.accentExpense }}>
                      {fmtINRShort(customRangeSummary.totalExpenses)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[9px] block" style={{ color: theme.textMuted }}>
                      {t('expenses.investmentsLabel', 'Investments')}
                    </span>
                    <span className="text-xs font-bold" style={{ color: theme.accentInvestment }}>
                      {fmtINRShort(customRangeSummary.totalInvestments)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[9px] block leading-tight" style={{ color: theme.textMuted }}>
                      {t('expenses.cashLeft', 'Cash left after investments')}
                    </span>
                    <span
                      className="text-xs font-bold"
                      style={{
                        color:
                          customRangeSummary.cashBalance >= 0
                            ? theme.accentIncome
                            : theme.accentExpense,
                      }}
                    >
                      {fmtINRShort(customRangeSummary.cashBalance)}
                    </span>
                  </div>
                </div>
                <div className="mt-2 pt-2 flex items-center justify-between" style={{ borderTop: `1px dashed ${theme.borderSubtle}` }}>
                  <span className="text-[9px]" style={{ color: theme.textMuted }}>
                    {customRangeEntries.length} {t('expenses.entriesLabel')}
                  </span>
                  <span className="text-[9px]" style={{ color: theme.textMuted }}>
                    {t('expenses.savingsRateLabel')}: {fmtPct(customRangeSummary.savingsRate)}
                  </span>
                </div>
              </div>

              {/* Download buttons — PDF (rich report) + CSV (raw data for accountants) */}
              <div className="flex gap-2">
                <button
                  onClick={() => handleGenerate('custom')}
                  disabled={generating !== null || customStart > customEnd}
                  className="flex-[1.6] py-2.5 rounded-xl text-xs font-bold disabled:opacity-50 transition-all active:scale-95 flex items-center justify-center gap-1.5"
                  style={{ backgroundColor: theme.accentInvestment, color: theme.onAccent }}
                >
                  {generating === 'custom' ? (
                    <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
                      <Download size={14} />
                    </motion.div>
                  ) : (
                    <>
                      <Download size={14} />
                      {t('expenses.downloadCustomReport')}
                    </>
                  )}
                </button>
                <button
                  onClick={handleGenerateCSV}
                  disabled={generating !== null || customStart > customEnd}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold disabled:opacity-50 transition-all active:scale-95 flex items-center justify-center gap-1.5"
                  style={{
                    backgroundColor: theme.bgCard,
                    color: theme.accentInvestment,
                    border: `1.5px solid ${theme.accentInvestment}50`,
                  }}
                  title={t('expenses.downloadCSV', 'Download CSV')}
                >
                  {generating === 'csv' ? (
                    <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
                      <Download size={14} />
                    </motion.div>
                  ) : (
                    <>
                      <Download size={14} />
                      CSV
                    </>
                  )}
                </button>
                <button
                  onClick={handleGenerateExcel}
                  disabled={generating !== null || customStart > customEnd}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold disabled:opacity-50 transition-all active:scale-95 flex items-center justify-center gap-1.5"
                  style={{
                    backgroundColor: theme.bgCard,
                    color: theme.accentIncome,
                    border: `1.5px solid ${theme.accentIncome}50`,
                  }}
                  title={t('expenses.downloadExcel', 'Download Excel')}
                >
                  {generating === 'excel' ? (
                    <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
                      <Download size={14} />
                    </motion.div>
                  ) : (
                    <>
                      <Download size={14} />
                      Excel
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
