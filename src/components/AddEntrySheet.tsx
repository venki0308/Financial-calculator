// ═══════════════════════════════════════════════════════════════
// FINCALIX — ADD ENTRY BOTTOM SHEET (shared across all tabs)
// ═══════════════════════════════════════════════════════════════

import { safeSetItem } from '../utils/safeStorage';
import { useState, useMemo, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
import { X, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { catNameUI, pmLabelUI, transferOptionUI } from '../utils/appUiLabels';
import { useExpenseTheme } from '../theme/expenseTheme';
import { useAppColors } from '../theme/useAppColors';
import { fillPair } from '../pages/expenses/expenseColors';
import DateInput from './DateInput';
import type { Category, Entry, EntryType, PaymentMethod } from '../types/expense';
import { PAYMENT_METHOD_LABELS } from '../types/expense';
import { saveEntry, createEntry, deleteEntry, getAllCategories, getAllAccounts, saveCustomCategory } from '../utils/expenseStorage';
import { checkBudgetAlerts } from '../utils/budgetAlerts';
import { getAllCreditCards } from '../utils/creditCardStorage';
import { getTodayStr } from '../utils/expenseCalculations';
import { useBackClose } from '../utils/backStack';

const ENTRY_TYPES: { id: EntryType; emoji: string }[] = [
  { id: 'expense', emoji: '💸' },
  { id: 'income', emoji: '💰' },
  { id: 'investment', emoji: '📈' },
  { id: 'transfer', emoji: '🔄' },
];

const PM_LIST: PaymentMethod[] = ['cash', 'upi', 'debit_card', 'credit_card', 'net_banking', 'auto_debit'];

// Transfers use the theme's neutral blue (the "information" colour), which
// passes with the on-accent text in both themes.
function typeColor(type: EntryType, et: ReturnType<typeof useExpenseTheme>, transferColor: string): string {
  if (type === 'income') return et.accentIncome;
  if (type === 'investment') return et.accentInvestment;
  if (type === 'transfer') return transferColor;
  return et.accentExpense;
}

// ─── STICKY SMART DEFAULTS (Feature: entry speed) ─────────────
// Last-used {category, paymentMethod} per entry type, so a repeat user
// only has to type the amount and hit Save. Purely additive — corrupt
// or missing prefs silently fall back to the existing defaults.
const ENTRY_PREFS_KEY = 'fincalix_entry_prefs';

interface EntryPref {
  category?: string;
  paymentMethod?: PaymentMethod;
  from?: string;
  to?: string;
}
type EntryPrefs = Partial<Record<EntryType, EntryPref>>;

function readEntryPrefs(): EntryPrefs {
  try {
    const raw = localStorage.getItem(ENTRY_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed as EntryPrefs : {};
  } catch { return {}; }
}

function writeEntryPref(type: EntryType, pref: EntryPref): void {
  try {
    const prefs = readEntryPrefs();
    prefs[type] = { ...prefs[type], ...pref };
    safeSetItem(ENTRY_PREFS_KEY, JSON.stringify(prefs));
  } catch { /* storage full / unavailable — non-fatal */ }
}

// ─── TRANSFER From→To ENCODING ────────────────────────────────
// Transfers reuse the existing Entry schema: category = 'transfer',
// description = "From → To" prefix, optionally followed by " · userNote".
// This parser is the inverse, used to pre-fill edit mode.
function parseTransferDescription(desc: string): { from: string; to: string; note: string } | null {
  const sepIdx = desc.indexOf(' → ');
  if (sepIdx <= 0) return null;
  const from = desc.slice(0, sepIdx);
  const rest = desc.slice(sepIdx + 3);
  const noteIdx = rest.indexOf(' · ');
  if (noteIdx === -1) return { from, to: rest, note: '' };
  return { from, to: rest.slice(0, noteIdx), note: rest.slice(noteIdx + 3) };
}

interface Props {
  defaultDate?: string;
  /** When set, the sheet opens in EDIT mode and pre-fills all fields from this entry.
   *  Save calls saveEntry() with the SAME id, which storage treats as an update. */
  editEntry?: Entry | null;
  /** A new expense opens with this category chosen (the quick-add chip the user tapped). */
  defaultCategory?: string;
  onSave: () => void;
  onClose: () => void;
}

/** Save button, payment heading and description hint name the entry type being added. */
const SAVE_KEY: Record<EntryType, string> = { expense: 'expenses.saveExpense', income: 'expenses.saveIncome', investment: 'expenses.saveInvestment', transfer: 'expenses.saveTransfer' };
const DESC_HINT_KEY: Record<EntryType, string> = { expense: 'expenses.descriptionPlaceholder', income: 'expenses.descriptionPlaceholderIncome', investment: 'expenses.descriptionPlaceholderInvestment', transfer: 'expenses.descriptionPlaceholderTransfer' };

export default function AddEntrySheet({ defaultDate, editEntry, defaultCategory, onSave, onClose }: Props) {
  const { t } = useTranslation();
  const et = useExpenseTheme();
  const transferColor = useAppColors().info;
  useBackClose(true, onClose);
  // State (not memo) so creating a custom category refreshes the pills in place.
  const [categories, setCategories] = useState<Category[]>(() => getAllCategories());
  const isEditMode = !!editEntry;

  // Sticky smart defaults — read once per sheet open (mount).
  const prefs = useMemo(() => readEntryPrefs(), []);

  // From/To selector options for transfers: Cash, every bank account,
  // every credit card, Other. Plain-English 'Cash'/'Other' literals match
  // the (also English) PAYMENT_METHOD_LABELS and keep the stored
  // "From → To" description stable across UI languages.
  const transferOptions = useMemo(() => {
    const names = [
      'Cash',
      ...getAllAccounts().map(a => a.name),
      ...getAllCreditCards().map(c => c.cardName),
      'Other',
    ].filter(n => typeof n === 'string' && n.trim().length > 0);
    return Array.from(new Set(names));
  }, []);

  // Pre-parsed From/To when editing an existing transfer entry.
  const editedTransfer = useMemo(
    () => (editEntry?.type === 'transfer' ? parseTransferDescription(editEntry.description) : null),
    [editEntry],
  );

  // Returns the sticky category for a type IF it still exists and is active;
  // otherwise the neutral per-type default (previous behavior, unchanged).
  const stickyCategoryFor = (type: EntryType): string => {
    const neutralDefaults: Record<EntryType, string> = {
      expense: 'other_expense', income: 'other_income',
      investment: 'inv_other', transfer: 'transfer',
    };
    const saved = prefs[type]?.category;
    if (saved && categories.some(c => c.id === saved && c.type === type && c.isActive)) return saved;
    return neutralDefaults[type];
  };

  const stickyPaymentFor = (type: EntryType, fallback: PaymentMethod): PaymentMethod => {
    const saved = prefs[type]?.paymentMethod;
    return saved && PM_LIST.includes(saved) ? saved : fallback;
  };

  // State is initialized ONCE from editEntry — passing a new editEntry while
  // the sheet is already open will not re-prefill (consistent with how the
  // sheet is mounted-on-open via AnimatePresence in the parent).
  const [entryType, setEntryType] = useState<EntryType>(editEntry?.type ?? 'expense');
  const [amount, setAmount] = useState(editEntry ? String(editEntry.amount) : '');
  const [date, setDate] = useState(editEntry?.date ?? defaultDate ?? getTodayStr());
  // Default to 'other_expense' (neutral) instead of 'food_dining'. The old
  // default biased every untouched entry into a single category, skewing
  // category reports. The migration code in expenseStorage.ts already uses
  // 'other_expense' as the unknown-category fallback — this aligns the UI
  // default with the storage default. Sticky smart defaults (last-used
  // category per type) take precedence when creating a new entry.
  const [categoryId, setCategoryId] = useState(
    () => editEntry?.category
      ?? (defaultCategory && categories.some(c => c.id === defaultCategory && c.type === 'expense' && c.isActive) ? defaultCategory : stickyCategoryFor('expense')),
  );
  // For transfers, `description` holds only the USER note — the
  // "From → To" prefix is composed at save time / stripped on edit.
  const [description, setDescription] = useState(
    () => (editedTransfer ? editedTransfer.note : editEntry?.description ?? ''),
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    () => editEntry?.paymentMethod ?? stickyPaymentFor('expense', 'upi'),
  );

  // Transfer From/To selections. Defaults: Cash → first bank account
  // (or 'Other' when no accounts exist), overridden by sticky prefs / edit.
  const [transferFrom, setTransferFrom] = useState<string>(() => {
    if (editedTransfer && transferOptions.includes(editedTransfer.from)) return editedTransfer.from;
    const saved = prefs.transfer?.from;
    if (saved && transferOptions.includes(saved)) return saved;
    return 'Cash';
  });
  const [transferTo, setTransferTo] = useState<string>(() => {
    if (editedTransfer && transferOptions.includes(editedTransfer.to)) return editedTransfer.to;
    const saved = prefs.transfer?.to;
    if (saved && transferOptions.includes(saved)) return saved;
    return transferOptions.find(o => o !== 'Cash') ?? 'Other';
  });

  // Inline confirmation state for the in-sheet delete button
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Inline "new category" mini-form (persists via saveCustomCategory, which
  // previously had no UI caller at all).
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('🏷️');
  const NEW_CAT_ICONS = ['🏷️', '🛒', '🍽️', '🚌', '🎮', '🐾', '👶', '🏥', '🎁', '📚', '💼', '🧾'];

  const handleCreateCategory = () => {
    const name = newCatName.trim();
    if (!name || name.length > 24 || entryType === 'transfer') return;
    if (categories.some(c => c.type === entryType && c.isActive && c.name.toLowerCase() === name.toLowerCase())) return;
    const palette = ['#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#EF4444', '#F97316'];
    const color = palette[Math.abs([...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7)) % palette.length];
    const cat: Category = {
      id: `custom_${Date.now()}`,
      name,
      icon: newCatIcon,
      type: entryType,
      color,
      isCustom: true,
      isActive: true,
    };
    saveCustomCategory(cat);
    setCategories(getAllCategories());
    setCategoryId(cat.id);
    setShowNewCat(false);
    setNewCatName('');
  };

  const typeCats = useMemo(
    () => categories.filter(cat => cat.type === entryType && cat.isActive),
    [categories, entryType],
  );

  const handleTypeChange = (newType: EntryType) => {
    setEntryType(newType);
    if (newType === 'transfer') return; // transfer uses From/To, not category/PM
    // Sticky smart default first (last-used category for this type); when
    // absent, keep the pre-existing fallback chain unchanged: first active
    // category of the type, then the neutral "other" bucket.
    const saved = prefs[newType]?.category;
    if (saved && categories.some(c => c.id === saved && c.type === newType && c.isActive)) {
      setCategoryId(saved);
    } else {
      const firstCat = categories.find(cat => cat.type === newType && cat.isActive);
      const defaults: Record<EntryType, string> = {
        expense: 'other_expense', income: 'other_income',
        investment: 'inv_other', transfer: 'transfer',
      };
      setCategoryId(firstCat?.id ?? defaults[newType]);
    }
    setPaymentMethod(prev => stickyPaymentFor(newType, prev));
  };

  // Map the From selection to the closest existing PaymentMethod.
  const transferPaymentMethod = (from: string): PaymentMethod => {
    if (from === 'Cash') return 'cash';
    if (getAllCreditCards().some(c => c.cardName === from)) return 'credit_card';
    return 'net_banking';
  };

  const currentTypeColor = typeColor(entryType, et, transferColor);
  // Round to 2 decimals on save and reject anything ≤ 0 OR > ₹100 Cr.
  // Previously sub-rupee values like 0.00001 would slip through and corrupt
  // category totals. Cap at 100 Cr so a typo doesn't blow up reports either.
  const parsedAmount = Math.round((parseFloat(amount) || 0) * 100) / 100;
  const MAX_ENTRY = 1000000000; // ₹100 Cr per entry
  const isTransfer = entryType === 'transfer';
  const isValid = parsedAmount > 0 && parsedAmount <= MAX_ENTRY
    && (!isTransfer || transferFrom !== transferTo);

  const handleSave = () => {
    if (!isValid) return;

    // Transfers reuse the existing schema — no new fields:
    //   category      = 'transfer' literal (never surfaces in income/expense/
    //                   investment category reports; calculateSummary already
    //                   excludes transfers from every total)
    //   description   = "From → To" prefix + optional " · userNote"
    //   paymentMethod = From selection mapped to the closest existing method
    const cat = categories.find(c => c.id === categoryId);
    const finalCategory = isTransfer ? 'transfer' : categoryId;
    const finalDescription = isTransfer
      ? `${transferFrom} → ${transferTo}${description ? ` · ${description}` : ''}`
      : (description || cat?.name || '');
    const finalPaymentMethod = isTransfer ? transferPaymentMethod(transferFrom) : paymentMethod;

    if (isEditMode && editEntry) {
      // EDIT: rebuild the entry preserving id + createdAt, bump updatedAt.
      // saveEntry() detects the existing id and overwrites in place.
      const updated: Entry = {
        ...editEntry,
        type: entryType,
        amount: parsedAmount,
        date,
        category: finalCategory,
        description: finalDescription,
        paymentMethod: finalPaymentMethod,
        updatedAt: new Date().toISOString(),
      };
      saveEntry(updated);
    } else {
      // CREATE: fresh entry with new id
      const entry = createEntry({
        type: entryType,
        amount: parsedAmount,
        date,
        category: finalCategory,
        description: finalDescription,
        paymentMethod: finalPaymentMethod,
        accountId: undefined,
        recurrence: 'none',
      });
      saveEntry(entry);
      // Live overspend check (80%/100% overall, 100% category limit) — the
      // old alert path in useBudgetTrackerStore.addEntry had no callers.
      checkBudgetAlerts(entry);
    }

    // Persist sticky smart defaults for this type (Feature B).
    writeEntryPref(entryType, isTransfer
      ? { category: 'transfer', paymentMethod: finalPaymentMethod, from: transferFrom, to: transferTo }
      : { category: finalCategory, paymentMethod: finalPaymentMethod });

    onSave();
  };

  const handleDelete = () => {
    if (!editEntry) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      // Auto-reset after 3s if user doesn't confirm
      setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    deleteEntry(editEntry.id);
    onSave(); // closes sheet + triggers parent refresh
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[10000] flex items-end justify-center"
      style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}
      onClick={onClose}
    >
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
        className="w-full max-w-md flex flex-col"
        style={{
          maxHeight: '90dvh',
          backgroundColor: et.bgPrimary,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          boxShadow: '0 -8px 40px rgba(0,0,0,0.15)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex-shrink-0 px-6 pt-3 pb-2">
          <div className="w-10 h-1 rounded-full mx-auto mb-4" style={{ backgroundColor: et.borderSubtle }} />
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-extrabold text-lg" style={{ color: et.textPrimary }}>
              {isEditMode
                ? t('expenses.editEntry', 'Edit Entry')
                : t('expenses.addNewEntry', 'Add Entry')}
            </h3>
            <motion.button
              whileTap={{ scale: 0.85 }}
              onClick={onClose}
              className="p-1.5 rounded-full"
              style={{ backgroundColor: et.borderSubtle, color: et.textPrimary }}
            >
              <X size={18} />
            </motion.button>
          </div>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto px-6 pb-3">
          <div className="space-y-5">
            {/* Entry type pills */}
            <div className="grid grid-cols-4 gap-2">
              {ENTRY_TYPES.map(tp => {
                const active = entryType === tp.id;
                const color = typeColor(tp.id, et, transferColor);
                const labelMap: Record<string, string> = {
                  expense: t('expenses.expense', 'Expense'),
                  income: t('expenses.income', 'Income'),
                  investment: t('expenses.investment', 'Investment'),
                  transfer: t('expenses.transfer', 'Transfer'),
                };
                return (
                  <motion.button
                    key={tp.id}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => handleTypeChange(tp.id)}
                    className="py-2.5 rounded-xl text-center text-xs font-bold transition-all"
                    style={active
                      ? { backgroundColor: color, color: et.onAccent }
                      : { backgroundColor: et.bgCard, border: `1.5px solid ${et.borderSubtle}`, color: et.textMuted }
                    }
                  >
                    <span className="text-base block mb-0.5">{tp.emoji}</span>
                    {labelMap[tp.id] ?? tp.id}
                  </motion.button>
                );
              })}
            </div>

            {/* Amount input */}
            <div className="rounded-2xl p-4 border border-border" style={{ backgroundColor: et.bgCard, boxShadow: et.shadowSoft }}>
              <label className="text-[11px] font-semibold block mb-2 text-center" style={{ color: et.textMuted }}>
                {t('expenses.amountLabel', 'Amount')}
              </label>
              <div className="flex items-center justify-center gap-1">
                <span className="font-extrabold" style={{ color: et.textSecondary, fontSize: 28 }}>₹</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={MAX_ENTRY}
                  step="0.01"
                  value={amount}
                  onChange={e => {
                    const v = e.target.value;
                    // Strip leading minus and reject negatives outright. Keeps the
                    // input feeling responsive even when the user mis-types '-'.
                    if (v.startsWith('-')) return;
                    setAmount(v);
                  }}
                  placeholder="0"
                  autoFocus
                  className="bg-transparent text-center font-extrabold focus:outline-none"
                  style={{ color: et.textPrimary, fontSize: 32, width: '60%', caretColor: currentTypeColor }}
                />
              </div>
            </div>

            {/* Transfer: From / To selectors (replace category picker) */}
            {isTransfer && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold mb-1.5 block" style={{ color: et.textMuted }}>
                      {t('expenses.transferFrom', 'From')}
                    </label>
                    <select
                      value={transferFrom}
                      onChange={e => setTransferFrom(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold focus:outline-none appearance-none border-[1.5px] border-border"
                      style={{ backgroundColor: et.bgCard, color: et.textPrimary }}
                    >
                      {transferOptions.map(opt => (
                        <option key={opt} value={opt}>{transferOptionUI(opt, t)}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold mb-1.5 block" style={{ color: et.textMuted }}>
                      {t('expenses.transferTo', 'To')}
                    </label>
                    <select
                      value={transferTo}
                      onChange={e => setTransferTo(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl text-sm font-semibold focus:outline-none appearance-none border-[1.5px] border-border"
                      style={{ backgroundColor: et.bgCard, color: et.textPrimary }}
                    >
                      {transferOptions.map(opt => (
                        <option key={opt} value={opt}>{transferOptionUI(opt, t)}</option>
                      ))}
                    </select>
                  </div>
                </div>
                {transferFrom === transferTo && (
                  <p className="text-[11px] font-semibold" style={{ color: et.accentExpense }}>
                    {t('expenses.transferSameAccount', 'From and To cannot be the same.')}
                  </p>
                )}
                <p className="text-[11px] leading-relaxed" style={{ color: et.textMuted }}>
                  {t('expenses.transferHint', 'Transfers (like paying a credit card bill or moving money to another account) are not counted as income or expense.')}
                </p>
              </div>
            )}

            {/* Category grid (not shown for transfers) */}
            {!isTransfer && (
            <div>
              <label className="text-[11px] font-semibold mb-2 block" style={{ color: et.textMuted }}>
                {t('expenses.category', 'Category')}
              </label>
              {/* All categories are shown; the sheet body scrolls (no list-inside-a-list that cuts a row). */}
              <div className="grid grid-cols-3 gap-2">
                {typeCats.map(cat => {
                  const active = categoryId === cat.id;
                  return (
                    <motion.button
                      key={cat.id}
                      whileTap={{ scale: 0.93 }}
                      onClick={() => setCategoryId(cat.id)}
                      className="flex items-center gap-1.5 px-2.5 py-2 transition-all"
                      style={{
                        borderRadius: 999,
                        ...(active
                          ? { backgroundColor: fillPair(cat.color).bg, color: fillPair(cat.color).fg }
                          : { backgroundColor: cat.color + '12', color: et.textSecondary, border: `1px solid ${cat.color}30` }),
                      }}
                    >
                      <span style={{ fontSize: 16 }}>{cat.icon}</span>
                      <span className="text-[11px] font-semibold truncate">
                        {(n => n.length > 10 ? n.split(' ')[0] : n)(catNameUI(cat, t))}
                      </span>
                    </motion.button>
                  );
                })}
                {/* "+ New" custom-category pill */}
                <motion.button
                  whileTap={{ scale: 0.93 }}
                  onClick={() => setShowNewCat(p => !p)}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-2 transition-all"
                  style={{
                    borderRadius: 999,
                    backgroundColor: showNewCat ? et.textPrimary : 'transparent',
                    color: showNewCat ? et.bgCard : et.textMuted,
                    border: `1.5px dashed ${et.borderSubtle}`,
                  }}
                >
                  <span style={{ fontSize: 14 }}>＋</span>
                  <span className="text-[11px] font-semibold">{t('expenses.newCategory', 'New')}</span>
                </motion.button>
              </div>

              {/* Inline new-category form */}
              {showNewCat && (
                <div className="mt-2 p-3 rounded-xl space-y-2" style={{ backgroundColor: et.bgCard, border: `1.5px solid ${et.borderSubtle}` }}>
                  <div className="flex gap-1.5 flex-wrap">
                    {NEW_CAT_ICONS.map(ic => (
                      <button key={ic} onClick={() => setNewCatIcon(ic)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-base"
                        style={{ backgroundColor: newCatIcon === ic ? et.textPrimary + '22' : 'transparent', border: `1px solid ${newCatIcon === ic ? et.textPrimary : et.borderSubtle}` }}>
                        {ic}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newCatName}
                      onChange={e => setNewCatName(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') handleCreateCategory(); }}
                      maxLength={24}
                      placeholder={t('expenses.newCategoryName', 'Category name')}
                      className="flex-1 px-3 py-2 rounded-lg text-sm focus:outline-none border-[1.5px] border-border"
                      style={{ backgroundColor: et.bgCardElevated, color: et.textPrimary }}
                    />
                    <button
                      onClick={handleCreateCategory}
                      disabled={!newCatName.trim()}
                      className="px-4 py-2 rounded-lg text-xs font-bold disabled:opacity-50"
                      style={{ backgroundColor: et.textPrimary, color: et.bgCard }}
                    >
                      {t('common.add', 'Add')}
                    </button>
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Description */}
            <div>
              <label className="text-[11px] font-semibold mb-1.5 block" style={{ color: et.textMuted }}>
                {t('expenses.descriptionLabel', 'Description')}
              </label>
              <input
                type="text"
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder={t(DESC_HINT_KEY[entryType] as any)}
                className="w-full px-4 py-2.5 rounded-xl text-sm focus:outline-none border-[1.5px] border-border"
                style={{ backgroundColor: et.bgCard, color: et.textPrimary }}
              />
            </div>

            {/* Date */}
            <div>
              <label className="text-[11px] font-semibold mb-1.5 block" style={{ color: et.textMuted }}>
                {t('expenses.date', 'Date')}
              </label>
              {/* The app's own calendar. min 2020-01-01: earliest plausible date
                  for an entry on this app (launched 2024); without a min, years
                  like 1900 would pollute historical aggregations. */}
              <div style={{ '--et-field': et.bgCard, '--et-ink': et.textPrimary } as CSSProperties}>
                <DateInput
                  value={date}
                  min="2020-01-01"
                  max={getTodayStr()}
                  onChange={v => {
                    // Defensive double-check: reject anything outside the
                    // allowed window before it lands in state.
                    if (v && (v < '2020-01-01' || v > getTodayStr())) return;
                    setDate(v);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl text-sm font-semibold focus:outline-none border-[1.5px] border-border bg-[var(--et-field)] text-[color:var(--et-ink)]"
                />
              </div>
            </div>

            {/* Payment method (derived from the From selection for transfers) */}
            {!isTransfer && (
            <div>
              <label className="text-[11px] font-semibold mb-1.5 block" style={{ color: et.textMuted }}>
                {entryType === 'income' ? t('expenses.receivedIn') : t('expenses.paymentMethodLabel', 'Payment Method')}
              </label>
              <div className="flex gap-2 flex-wrap">
                {PM_LIST.map(pm => {
                  const info = PAYMENT_METHOD_LABELS[pm];
                  const active = paymentMethod === pm;
                  return (
                    <motion.button
                      key={pm}
                      whileTap={{ scale: 0.93 }}
                      onClick={() => setPaymentMethod(pm)}
                      className="flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold transition-all"
                      style={{
                        borderRadius: 999,
                        ...(active
                          ? { backgroundColor: currentTypeColor, color: et.onAccent }
                          : { backgroundColor: et.bgCard, border: `1.5px solid ${et.borderSubtle}`, color: et.textMuted }),
                      }}
                    >
                      <span>{info.icon}</span>
                      {pmLabelUI(pm, info.label, t)}
                    </motion.button>
                  );
                })}
              </div>
            </div>
            )}
          </div>
        </div>

        {/* Save / Update + (edit-only) Delete buttons */}
        <div
          className="flex-shrink-0 px-6 pt-3"
          style={{
            paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 12px))',
            borderTop: `1px solid ${et.borderSubtle}`,
            backgroundColor: et.bgPrimary,
          }}
        >
          <div className="flex gap-2">
            {isEditMode && (
              <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={handleDelete}
                className="px-4 py-3.5 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                style={{
                  backgroundColor: confirmDelete ? et.accentExpense : et.accentExpense + '15',
                  color: confirmDelete ? et.onAccent : et.accentExpense,
                  border: `1.5px solid ${et.accentExpense}${confirmDelete ? '' : '40'}`,
                }}
                aria-label={t('expenses.deleteEntry', 'Delete')}
              >
                <Trash2 size={14} />
                {confirmDelete ? t('expenses.confirmDelete', 'Confirm?') : t('expenses.deleteEntry', 'Delete')}
              </motion.button>
            )}
            <motion.button
              whileTap={isValid ? { scale: 0.97 } : {}}
              onClick={handleSave}
              disabled={!isValid}
              className="flex-1 py-3.5 rounded-2xl text-sm font-extrabold disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              style={{ backgroundColor: currentTypeColor, color: et.onAccent }}
            >
              {isEditMode
                ? t('expenses.updateEntry', 'Update Entry')
                : t(SAVE_KEY[entryType] as any)}
            </motion.button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
