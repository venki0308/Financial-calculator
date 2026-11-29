import { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { ArrowLeft, Save, Check, Download, Info, Receipt, ArrowUpRight, Percent, FileText, BarChart3, ChevronDown, ChevronUp, Share2, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { formatINR } from '../utils/calculations';
import { exportToPDF, exportToExcel, type ExportConfig } from '../utils/exportReport';
import NumberInput from '../components/NumberInput';
import DisclaimerComponent from '../components/DisclaimerComponent';

import CalculatorInfoModal from '../components/CalculatorInfoModal';
import {
    Chart as ChartJS,
    ArcElement,
    Tooltip,
    Legend,
    CategoryScale,
    LinearScale,
    BarElement,
    PointElement,
    LineElement,
    Title,
} from 'chart.js';
import { Pie, Bar } from 'react-chartjs-2';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';
import { triggerCalcNotification } from '../services/calcNotifications';
import { useAppColors } from '../theme/useAppColors';

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement, PointElement, LineElement, Title);

type GSTMode = 'standard' | 'reverse' | 'profit' | 'itc' | 'invoice';

const modes: { key: GSTMode; labelKey: string; icon: React.ElementType; descKey: string }[] = [
    { key: 'standard', labelKey: 'gst.mode_standard', icon: Receipt, descKey: 'gst.desc_standard' },
    { key: 'reverse', labelKey: 'gst.mode_reverse', icon: ArrowUpRight, descKey: 'gst.desc_reverse' },
    { key: 'profit', labelKey: 'gst.mode_profit', icon: Percent, descKey: 'gst.desc_profit' },
    { key: 'itc', labelKey: 'gst.mode_itc', icon: BarChart3, descKey: 'gst.desc_itc' },
    { key: 'invoice', labelKey: 'gst.mode_invoice', icon: FileText, descKey: 'gst.desc_invoice' },
];

// GST rates since 22 Sep 2025 (GST Council 56th meeting; PIB "GST Reforms 2025", 4 Sep 2025: "a two-slab
// system of 5% and 18%, removing the earlier 12% and 28% rates"; Notification 9/2025-Integrated Tax (Rate)):
// 0% (nil), 5%, 18%, 40% for a few goods, and 3% for gold, silver, platinum and jewellery. The 12% and 28%
// chips were removed (28% stays only for some tobacco products until the cess loans are repaid).
const gstRates = [0, 3, 5, 18, 40];

// How the Saved and History screens name each stored figure (the screen's own texts), per mode.
const savedLabels = (mode: GSTMode, direction: 'add' | 'remove', itcCredit: boolean): Record<string, string> => {
    switch (mode) {
        case 'standard': return direction === 'add'
            ? { primary: 'gst.finalAmount', stdAmount: 'gst.baseAmountExcl', stdRate: 'gst.gstRate', isIGST: 'gst.interstate', gst: 'gst.totalGST' }
            : { primary: 'gst.priceBeforeGst', stdAmount: 'gst.totalAmountIncl', stdRate: 'gst.gstRate', isIGST: 'gst.interstate', gst: 'gst.totalGST' };
        case 'reverse': return { primary: 'gst.priceBeforeGst', stdAmount: 'gst.totalAmountIncl', stdRate: 'gst.gstRate', isIGST: 'gst.interstate', gst: 'gst.totalGST' };
        case 'profit': return { primary: 'gst.totalAmountInclGST', costPrice: 'gst.costPrice', sellingPrice: 'gst.sellingPrice', profitGstRate: 'gst.gstRateOnSale', purchaseGstRate: 'gst.gstRateOnPurchase', profit: 'gst.profit', netGst: 'gst.netGSTPayable' };
        case 'itc': return { primary: itcCredit ? 'gst.creditCarriedForward' : 'gst.netGSTPayable', purchaseGst: 'gst.gstPaidOnPurchases', salesGst: 'gst.gstCollectedOnSales' };
        default: return { primary: 'gst.grandTotal', items: 'saved.label.items', invoiceIsIGST: 'gst.interstate', gst: 'gst.totalGST' };
    }
};
const LEGACY_MODE: Record<string, GSTMode> = {
    'GST Calculator (standard)': 'standard', 'GST Calculator (reverse)': 'reverse', 'GST Calculator (profit)': 'profit',
    'GST Calculator (itc)': 'itc', 'GST Calculator (invoice)': 'invoice',
};

interface InvoiceItem {
    id: number;
    name: string;
    qty: number;
    price: number;
    rate: number;
}

export default function GSTCalculator() {
    useTrackCalculator();
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { addSaved, removeSaved, savedCalculations, addHistory } = useCalculatorStore();

    const [mode, setMode] = useState<GSTMode>('standard');
    const [showInfo, setShowInfo] = useState(false);
    const [saved, setSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [showBreakdown, setShowBreakdown] = useState(false);

    // Standard / Reverse mode
    // One set of mode names (owner, G5-40): the "Add GST" tab always adds GST; "Remove GST" is its own tab
    // (the old Standard tab's Add / Remove switch is gone). A save made with that switch on Remove opens there.
    const stdDirection = 'add' as 'add' | 'remove';
    const [stdAmount, setStdAmount] = useState(10000);
    const [stdRate, setStdRate] = useState(18);
    const [isIGST, setIsIGST] = useState(false);
    // Cess was abolished under GST 2.0 (Feb 2026). Former cess items now
    // use the merged 40% slab. Keeping cessRate as a constant 0 so the
    // stdResult computation doesn't need restructuring.
    const cessRate = 0;

    // Profit Margin mode
    const [costPrice, setCostPrice] = useState(1000);
    const [sellingPrice, setSellingPrice] = useState(1500);
    const [profitGstRate, setProfitGstRate] = useState(18);
    // GST rate on the purchase: the same as on the sale until the person picks another (bought at 5%, sold at 18%).
    const [purchaseRateOwn, setPurchaseRateOwn] = useState<number | null>(null);
    const purchaseGstRate = purchaseRateOwn ?? profitGstRate;

    // ITC mode
    const [purchaseGst, setPurchaseGst] = useState(5000);
    const [salesGst, setSalesGst] = useState(8000);

    // Invoice mode
    const [invoiceItems, setInvoiceItems] = useState<InvoiceItem[]>([
        { id: 1, name: t('gst.defaultItemName', { number: 1 }), qty: 1, price: 1000, rate: 18 },
    ]);
    const [invoiceIsIGST, setInvoiceIsIGST] = useState(false);

    const chartRef = useRef<any>(null);
    const c = useAppColors();

    // ── Standard/Reverse calculation ──
    // Cess is additive on top of GST and is computed on the SAME base as GST.
    // For inclusive (reverse) mode the base is recovered by dividing by
    // (1 + (gst+cess)/100).
    const stdResult = useMemo(() => {
        // Allow the selectable 0% slab — only bail on a missing/invalid rate
        if (!stdAmount || stdRate == null || Number.isNaN(stdRate)) return null;
        if (stdDirection === 'add') {
            const gst = stdAmount * (stdRate / 100);
            const cess = stdAmount * (cessRate / 100);
            const total = stdAmount + gst + cess;
            return { base: stdAmount, gst, cess, cgst: isIGST ? 0 : gst / 2, sgst: isIGST ? 0 : gst / 2, igst: isIGST ? gst : 0, total };
        } else {
            const base = stdAmount / (1 + (stdRate + cessRate) / 100);
            const gst = base * (stdRate / 100);
            const cess = base * (cessRate / 100);
            return { base, gst, cess, cgst: isIGST ? 0 : gst / 2, sgst: isIGST ? 0 : gst / 2, igst: isIGST ? gst : 0, total: stdAmount };
        }
    }, [stdAmount, stdRate, stdDirection, isIGST, cessRate]);




    // ── Reverse calculation (explicit) ──
    const reverseResult = useMemo(() => {
        // Allow the selectable 0% slab — only bail on a missing/invalid rate
        if (!stdAmount || stdRate == null || Number.isNaN(stdRate)) return null;
        const base = stdAmount / (1 + stdRate / 100);
        const gst = stdAmount - base;
        return { base, gst, cgst: isIGST ? 0 : gst / 2, sgst: isIGST ? 0 : gst / 2, igst: isIGST ? gst : 0, total: stdAmount };
    }, [stdAmount, stdRate, isIGST]);

    // ── Profit Margin calculation ──
    const profitResult = useMemo(() => {
        if (!costPrice || !sellingPrice) return null;
        // Both prices are before GST. Markup is profit ÷ cost; margin is profit ÷ selling price.
        const profit = sellingPrice - costPrice;
        const profitPct = costPrice > 0 ? (profit / costPrice) * 100 : 0; // markup on cost
        const marginPct = sellingPrice > 0 ? (profit / sellingPrice) * 100 : 0; // margin on the selling price
        const gstOnSale = sellingPrice * (profitGstRate / 100);
        const gstOnCost = costPrice * (purchaseGstRate / 100);
        const netGst = gstOnSale - gstOnCost;
        const totalWithGst = sellingPrice + gstOnSale;
        return { profit, profitPct, marginPct, gstOnSale, gstOnCost, netGst, totalWithGst, sellingPrice };
    }, [costPrice, sellingPrice, profitGstRate, purchaseGstRate]);

    // ── ITC calculation ──
    const itcResult = useMemo(() => {
        if (purchaseGst === undefined || salesGst === undefined) return null;
        const itc = purchaseGst;
        const liability = salesGst;
        const netPayable = Math.max(0, liability - itc);
        // Extra input credit stays in the electronic credit ledger for the next return. A cash refund of
        // unused credit is only for zero-rated supplies or an inverted duty structure (CGST Act s.54(3)).
        const carryForward = Math.max(0, itc - liability);
        return { itc, liability, netPayable, carryForward };
    }, [purchaseGst, salesGst]);

    // ── Invoice calculation ──
    const invoiceResult = useMemo(() => {
        return invoiceItems.map(item => {
            const amount = item.qty * item.price;
            const gst = amount * (item.rate / 100);
            return {
                ...item,
                amount,
                gst,
                cgst: invoiceIsIGST ? 0 : gst / 2,
                sgst: invoiceIsIGST ? 0 : gst / 2,
                igst: invoiceIsIGST ? gst : 0,
                total: amount + gst,
            };
        });
    }, [invoiceItems, invoiceIsIGST]);

    const invoiceTotals = useMemo(() => {
        return invoiceResult.reduce((acc, item) => ({
            amount: acc.amount + item.amount,
            gst: acc.gst + item.gst,
            cgst: acc.cgst + item.cgst,
            sgst: acc.sgst + item.sgst,
            igst: acc.igst + item.igst,
            total: acc.total + item.total,
        }), { amount: 0, gst: 0, cgst: 0, sgst: 0, igst: 0, total: 0 });
    }, [invoiceResult]);

    const chartData = useMemo(() => {
        if (mode === 'standard' && stdResult) {
            return {
                labels: [t('gst.chartBaseAmount'), t('gst.chartGSTAmount')],
                datasets: [{ data: [stdResult.base, stdResult.gst], backgroundColor: [c.chart4, c.chartReturns], borderColor: [c.card, c.card], borderWidth: 2 }]
            };
        }
        if (mode === 'reverse' && reverseResult) {
            return {
                labels: [t('gst.chartBaseAmount'), t('gst.chartGSTAmount')],
                datasets: [{ data: [reverseResult.base, reverseResult.gst], backgroundColor: [c.chart4, c.chartReturns], borderColor: [c.card, c.card], borderWidth: 2 }]
            };
        }
        if (mode === 'invoice') {
            return {
                labels: [t('gst.chartTaxableAmount'), t('gst.chartTotalGST')],
                datasets: [{ data: [invoiceTotals.amount, invoiceTotals.gst], backgroundColor: [c.chart4, c.chartReturns], borderColor: [c.card, c.card], borderWidth: 2 }]
            };
        }
        if (mode === 'itc' && itcResult) {
            return {
                labels: [t('gst.chartInputTax'), t('gst.chartOutputTax'), t('gst.chartNetPayable')],
                datasets: [{
                    data: [itcResult.itc, itcResult.liability, itcResult.netPayable],
                    backgroundColor: [c.chartPrincipal, c.chart5, c.chartInterest],
                    borderColor: [c.card, c.card, c.card],
                    borderWidth: 2,
                }],
            };
        }
        return null;
    }, [mode, stdResult, reverseResult, invoiceTotals, itcResult, c.card, c.chart4, c.chartReturns, c.chartPrincipal, c.chart5, c.chartInterest, t]);

    // Every input of the current mode, with the mode: what history and Save store, and what reopening a
    // saved item (?saved=<id>) puts back. Older saves have no mode (it is in their calculatorType).
    const savedInputs = useMemo<Record<string, unknown>>(() => {
        switch (mode) {
            case 'standard': return { mode, stdAmount, stdRate, isIGST };
            case 'reverse': return { mode, stdAmount, stdRate, isIGST };
            case 'profit': return { mode, costPrice, sellingPrice, profitGstRate, purchaseGstRate };
            case 'itc': return { mode, purchaseGst, salesGst };
            default: return { mode, items: invoiceItems.map(i => ({ name: i.name, qty: i.qty, price: i.price, rate: i.rate })), invoiceIsIGST };
        }
    }, [mode, stdAmount, stdRate, stdDirection, isIGST, costPrice, sellingPrice, profitGstRate, purchaseGstRate, purchaseGst, salesGst, invoiceItems, invoiceIsIGST]);
    // The headline is what the mode answers: the price before GST when GST is removed, the credit carried
    // forward when the input credit is more than the GST on sales.
    const savedResults = useMemo<Record<string, unknown> | null>(() => {
        if (mode === 'standard' && stdResult) return { primary: stdDirection === 'remove' ? stdResult.base : stdResult.total, gst: stdResult.gst };
        if (mode === 'reverse' && reverseResult) return { primary: reverseResult.base, gst: reverseResult.gst };
        if (mode === 'profit' && profitResult) return { primary: profitResult.totalWithGst, profit: profitResult.profit, netGst: profitResult.netGst };
        if (mode === 'itc' && itcResult) return { primary: itcResult.carryForward > 0 ? itcResult.carryForward : itcResult.netPayable };
        if (mode === 'invoice') return { primary: invoiceTotals.total, gst: invoiceTotals.gst };
        return null;
    }, [mode, stdResult, stdDirection, reverseResult, profitResult, itcResult, invoiceTotals]);
    const labelsNow = savedLabels(mode, stdDirection, !!itcResult && itcResult.carryForward > 0);

    useSavedPrefill('gst', (v, entry) => {
        const found = (['standard', 'reverse', 'profit', 'itc', 'invoice'] as const).find((x) => x === v.mode)
            ?? LEGACY_MODE[entry.calculatorType] ?? (v.items ? 'invoice' : v.costPrice !== undefined ? 'profit' : v.purchaseGst !== undefined ? 'itc' : 'standard');
        // A save from the old Standard tab with its switch on Remove GST belongs to the Remove GST tab now.
        const m = found === 'standard' && v.stdDirection === 'remove' ? 'reverse' : found;
        setMode(m);
        setSaved(false);
        if (m === 'standard' || m === 'reverse') {
            setStdAmount(savedNumber(v.stdAmount, stdAmount));
            setStdRate(savedNumber(v.stdRate, stdRate));
            setIsIGST(v.isIGST === true);
        } else if (m === 'profit') {
            setCostPrice(savedNumber(v.costPrice, costPrice));
            setSellingPrice(savedNumber(v.sellingPrice, sellingPrice));
            const sale = savedNumber(v.profitGstRate, profitGstRate);
            setProfitGstRate(sale);
            setPurchaseRateOwn(typeof v.purchaseGstRate === 'number' && v.purchaseGstRate !== sale ? v.purchaseGstRate : null);
        } else if (m === 'itc') {
            setPurchaseGst(savedNumber(v.purchaseGst, purchaseGst));
            setSalesGst(savedNumber(v.salesGst, salesGst));
        } else {
            const items = Array.isArray(v.items) ? v.items : [];
            if (items.length) setInvoiceItems(items.map((it: any, i: number) => ({
                id: i + 1, name: typeof it?.name === 'string' ? it.name : t('gst.defaultItemName', { number: i + 1 }),
                qty: savedNumber(it?.qty, 1), price: savedNumber(it?.price, 0), rate: savedNumber(it?.rate, 18),
            })));
            setInvoiceIsIGST(v.invoiceIsIGST === true);
        }
    });

    useEffect(() => {
        if (!savedResults || !(Number(savedResults.primary) > 0)) return;
        const timer = setTimeout(() => addHistory({
            id: 'GST_Calculator_hist', calculatorId: 'gst', calculatorType: `GST Calculator (${mode})`,
            inputValues: savedInputs, resultValues: savedResults, labels: labelsNow, timestamp: Date.now(),
        }), 800);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedInputs, savedResults]);

    const isAlreadySaved = useMemo(() => savedCalculations.some((s) =>
        s.calculatorId === 'gst' && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);

    const handleSave = () => {
        if (!savedResults) return;
        const calcId = `GST-${mode}-${Date.now()}`;
        addSaved({ id: calcId, calculatorId: 'gst', calculatorType: `GST Calculator (${mode})`, inputValues: savedInputs, resultValues: savedResults, labels: labelsNow, timestamp: Date.now() });
        setSaved(true);
        setLastSavedId(calcId);

        triggerCalcNotification({
            type: 'general',
            metadata: {
                calcId,
                title: t('gst.notifTitle', { mode }),
                summary: t('gst.notifSummary', { mode }),
                route: '/calculator/gst',
                icon: '🧾'
            }
        });
    };

    const handleRemove = () => {
        if (lastSavedId) {
            removeSaved(lastSavedId);
            setLastSavedId(null);
            setSaved(false);
        }
    };

    const handleDownloadPDF = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        let inputs: Array<{ label: string; value: string }> = [];
        let results: Array<{ label: string; value: string }> = [];
        let projCols: string[] = [];
        let projRows: Array<Array<string | number>> = [];

        if (mode === 'standard' || mode === 'reverse') {
            const r = (mode === 'standard' ? stdResult : reverseResult)!;
            if (!r) return;
            // The Add / Remove switch decides what the amount is (Reverse mode always removes GST).
            const removing = mode === 'reverse' || stdDirection === 'remove';
            inputs = [
                { label: 'Mode', value: removing ? 'Remove GST' : 'Add GST' },
                { label: removing ? 'Price including GST' : 'Price before GST', value: `₹${stdAmount.toLocaleString('en-IN')}` },
                { label: 'GST Rate', value: `${stdRate}%` },
                { label: 'Transaction Type', value: isIGST ? 'IGST (Inter-State)' : 'CGST + SGST (Intra-State)' },
            ];
            results = isIGST ? [
                { label: removing ? 'Price before GST' : 'Base Amount', value: `₹${Math.round(r.base).toLocaleString('en-IN')}` },
                { label: 'IGST', value: `₹${Math.round(r.igst).toLocaleString('en-IN')}` },
                { label: 'Total Amount', value: `₹${Math.round(r.total).toLocaleString('en-IN')}` },
            ] : [
                { label: removing ? 'Price before GST' : 'Base Amount', value: `₹${Math.round(r.base).toLocaleString('en-IN')}` },
                { label: 'CGST', value: `₹${Math.round(r.cgst).toLocaleString('en-IN')}` },
                { label: 'SGST/UTGST', value: `₹${Math.round(r.sgst).toLocaleString('en-IN')}` },
                { label: 'Total GST', value: `₹${Math.round(r.gst).toLocaleString('en-IN')}` },
                { label: 'Total Amount', value: `₹${Math.round(r.total).toLocaleString('en-IN')}` },
            ];
            projCols = ['Component', 'Rate', 'Amount'];
            projRows = isIGST ? [
                ['Base Amount', '-', `₹${Math.round(r.base).toLocaleString('en-IN')}`],
                ['IGST', `${stdRate}%`, `₹${Math.round(r.igst).toLocaleString('en-IN')}`],
                ['Total', '-', `₹${Math.round(r.total).toLocaleString('en-IN')}`],
            ] : [
                ['Base Amount', '-', `₹${Math.round(r.base).toLocaleString('en-IN')}`],
                ['CGST', `${stdRate / 2}%`, `₹${Math.round(r.cgst).toLocaleString('en-IN')}`],
                ['SGST/UTGST', `${stdRate / 2}%`, `₹${Math.round(r.sgst).toLocaleString('en-IN')}`],
                ['Total GST', `${stdRate}%`, `₹${Math.round(r.gst).toLocaleString('en-IN')}`],
                ['Total Amount', '-', `₹${Math.round(r.total).toLocaleString('en-IN')}`],
            ];
        } else if (mode === 'profit') {
            if (!profitResult) return;
            inputs = [
                { label: 'Cost price (before GST)', value: `₹${costPrice.toLocaleString('en-IN')}` },
                { label: 'Selling price (before GST)', value: `₹${sellingPrice.toLocaleString('en-IN')}` },
                { label: 'GST rate on sale', value: `${profitGstRate}%` },
                { label: 'GST rate on purchase', value: `${purchaseGstRate}%` },
            ];
            results = [
                { label: 'Profit Before GST', value: `₹${Math.round(profitResult.profit).toLocaleString('en-IN')}` },
                { label: 'Markup on cost', value: `${profitResult.profitPct.toFixed(2)}%` },
                { label: 'Margin on selling price', value: `${profitResult.marginPct.toFixed(2)}%` },
                { label: 'GST on Sale', value: `₹${Math.round(profitResult.gstOnSale).toLocaleString('en-IN')}` },
                { label: 'Net GST Payable', value: `₹${Math.round(profitResult.netGst).toLocaleString('en-IN')}` },
                { label: 'Total with GST', value: `₹${Math.round(profitResult.totalWithGst).toLocaleString('en-IN')}` },
            ];
            projCols = ['Component', 'Amount'];
            projRows = [
                ['Cost Price', `₹${costPrice.toLocaleString('en-IN')}`],
                ['Selling Price', `₹${sellingPrice.toLocaleString('en-IN')}`],
                ['Profit', `₹${Math.round(profitResult.profit).toLocaleString('en-IN')}`],
                ['GST on Sale', `₹${Math.round(profitResult.gstOnSale).toLocaleString('en-IN')}`],
                ['GST on Cost', `₹${Math.round(profitResult.gstOnCost).toLocaleString('en-IN')}`],
                ['Net GST Payable', `₹${Math.round(profitResult.netGst).toLocaleString('en-IN')}`],
            ];
        } else if (mode === 'itc') {
            if (!itcResult) return;
            inputs = [
                { label: 'Input GST Paid', value: `₹${purchaseGst.toLocaleString('en-IN')}` },
                { label: 'Output GST Collected', value: `₹${salesGst.toLocaleString('en-IN')}` },
            ];
            results = [
                { label: 'ITC Available', value: `₹${Math.round(itcResult.itc).toLocaleString('en-IN')}` },
                { label: 'GST Liability', value: `₹${Math.round(itcResult.liability).toLocaleString('en-IN')}` },
                { label: 'Net GST Payable', value: `₹${Math.round(itcResult.netPayable).toLocaleString('en-IN')}` },
                { label: 'Credit carried forward', value: `₹${Math.round(itcResult.carryForward).toLocaleString('en-IN')}` },
            ];
            projCols = ['Component', 'Amount'];
            projRows = [
                ['Input GST (ITC)', `₹${Math.round(itcResult.itc).toLocaleString('en-IN')}`],
                ['Output GST (Liability)', `₹${Math.round(itcResult.liability).toLocaleString('en-IN')}`],
                ['Net Payable', `₹${Math.round(itcResult.netPayable).toLocaleString('en-IN')}`],
                ['Credit carried forward', `₹${Math.round(itcResult.carryForward).toLocaleString('en-IN')}`],
            ];
        } else if (mode === 'invoice') {
            inputs = [
                { label: 'Invoice Type', value: invoiceIsIGST ? 'IGST (Inter-State)' : 'CGST + SGST (Intra-State)' },
                { label: 'Total Line Items', value: String(invoiceItems.length) },
            ];
            results = [
                { label: 'Invoice Subtotal', value: `₹${Math.round(invoiceTotals.amount).toLocaleString('en-IN')}` },
                { label: 'Total GST', value: `₹${Math.round(invoiceTotals.gst).toLocaleString('en-IN')}` },
                { label: 'Invoice Total', value: `₹${Math.round(invoiceTotals.total).toLocaleString('en-IN')}` },
            ];
            projCols = invoiceIsIGST
                ? ['Item', 'Qty', 'Rate', 'GST %', 'Amount', 'IGST', 'Total']
                : ['Item', 'Qty', 'Rate', 'GST %', 'Amount', 'CGST', 'SGST', 'Total'];
            projRows = invoiceResult.map((item: any) => invoiceIsIGST ? [
                item.name || `Item ${item.id}`, item.qty, `₹${item.price}`, `${item.rate}%`,
                Math.round(item.amount), Math.round(item.igst), Math.round(item.total),
            ] : [
                item.name || `Item ${item.id}`, item.qty, `₹${item.price}`, `${item.rate}%`,
                Math.round(item.amount), Math.round(item.cgst), Math.round(item.sgst), Math.round(item.total),
            ]);
        }

        await exportToPDF({
            title: 'GST Calculator Report',
            subtitle: mode === 'standard' ? (stdDirection === 'remove' ? 'Remove GST' : 'Add GST') : `${mode.charAt(0).toUpperCase() + mode.slice(1)} Mode`,
            inputs,
            results,
            projectionTitle: mode === 'invoice' ? 'Invoice Line Items' : 'GST Breakdown',
            projectionColumns: projCols,
            projectionRows: projRows,
            filename: `FinCalix_GST_Report_${tag}`,
        });
    };

    const handleDownloadExcel = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        let inputs: Array<{ label: string; value: string }> = [];
        let results: Array<{ label: string; value: string }> = [];
        let projCols: string[] = [];
        let projRows: Array<Array<string | number>> = [];

        if (mode === 'standard' || mode === 'reverse') {
            const r = (mode === 'standard' ? stdResult : reverseResult)!;
            if (!r) return;
            const removing = mode === 'reverse' || stdDirection === 'remove';
            inputs = [{ label: 'Mode', value: removing ? 'Remove GST' : 'Add GST' }, { label: removing ? 'Price including GST' : 'Price before GST', value: String(stdAmount) }, { label: 'GST Rate', value: `${stdRate}%` }, { label: 'Type', value: isIGST ? 'IGST' : 'CGST + SGST' }];
            results = [{ label: removing ? 'Price before GST' : 'Base', value: String(Math.round(r.base)) }, { label: 'GST', value: String(Math.round(r.gst)) }, { label: removing ? 'Price including GST' : 'Total', value: String(Math.round(r.total)) }];
            projCols = ['Component', 'Amount'];
            projRows = isIGST
                ? [['Base', Math.round(r.base)], ['IGST', Math.round(r.igst)], ['Total', Math.round(r.total)]]
                : [['Base', Math.round(r.base)], ['CGST', Math.round(r.cgst)], ['SGST', Math.round(r.sgst)], ['Total', Math.round(r.total)]];
        } else if (mode === 'profit') {
            if (!profitResult) return;
            inputs = [{ label: 'Cost price (before GST)', value: String(costPrice) }, { label: 'Selling price (before GST)', value: String(sellingPrice) }, { label: 'GST rate on sale', value: `${profitGstRate}%` }, { label: 'GST rate on purchase', value: `${purchaseGstRate}%` }];
            results = [{ label: 'Profit', value: String(Math.round(profitResult.profit)) }, { label: 'Markup on cost', value: `${profitResult.profitPct.toFixed(2)}%` }, { label: 'Margin on selling price', value: `${profitResult.marginPct.toFixed(2)}%` }, { label: 'GST on Sale', value: String(Math.round(profitResult.gstOnSale)) }, { label: 'Net GST Payable', value: String(Math.round(profitResult.netGst)) }, { label: 'Total with GST', value: String(Math.round(profitResult.totalWithGst)) }];
            projCols = ['Component', 'Amount'];
            projRows = [['Cost Price', costPrice], ['Selling Price', sellingPrice], ['Profit', Math.round(profitResult.profit)], ['GST on Sale', Math.round(profitResult.gstOnSale)], ['GST on Cost (ITC)', Math.round(profitResult.gstOnCost)], ['Net GST Payable', Math.round(profitResult.netGst)]];
        } else if (mode === 'itc') {
            if (!itcResult) return;
            inputs = [{ label: 'Input GST Paid', value: String(purchaseGst) }, { label: 'Output GST Collected', value: String(salesGst) }];
            results = [{ label: 'ITC Available', value: String(Math.round(itcResult.itc)) }, { label: 'GST Liability', value: String(Math.round(itcResult.liability)) }, { label: 'Net GST Payable', value: String(Math.round(itcResult.netPayable)) }, { label: 'Credit carried forward', value: String(Math.round(itcResult.carryForward)) }];
            projCols = ['Component', 'Amount'];
            projRows = [['Input GST (ITC)', Math.round(itcResult.itc)], ['Output GST (Liability)', Math.round(itcResult.liability)], ['Net Payable', Math.round(itcResult.netPayable)], ['Credit carried forward', Math.round(itcResult.carryForward)]];
        } else if (mode === 'invoice') {
            inputs = [{ label: 'Type', value: invoiceIsIGST ? 'IGST' : 'CGST + SGST' }, { label: 'Items', value: String(invoiceItems.length) }];
            results = [{ label: 'Subtotal', value: String(Math.round(invoiceTotals.amount)) }, { label: 'Total GST', value: String(Math.round(invoiceTotals.gst)) }, { label: 'Invoice Total', value: String(Math.round(invoiceTotals.total)) }];
            projCols = ['Item', 'Qty', 'Price', 'GST %', 'Amount', 'GST', 'Total'];
            projRows = invoiceResult.map((item: any) => [item.name || `Item ${item.id}`, item.qty, item.price, item.rate, Math.round(item.amount), Math.round(item.gst), Math.round(item.total)]);
        }

        await exportToExcel({
            title: 'GST Calculator Report',
            inputs,
            results,
            projectionTitle: 'GST Breakdown',
            projectionColumns: projCols,
            projectionRows: projRows,
            filename: `FinCalix_GST_Report_${tag}`,
        });
    };

    const addInvoiceItem = () => {
        setInvoiceItems(prev => [...prev, { id: Date.now(), name: t('gst.defaultItemName', { number: prev.length + 1 }), qty: 1, price: 0, rate: 18 }]);
    };

    const removeInvoiceItem = (id: number) => {
        if (invoiceItems.length <= 1) return;
        setInvoiceItems(prev => prev.filter(i => i.id !== id));
    };

    const updateInvoiceItem = (id: number, field: keyof InvoiceItem, value: any) => {
        setInvoiceItems(prev => prev.map(i => i.id === id ? { ...i, [field]: value } : i));
    };

    // Smart Insight
    const insight = useMemo(() => {
        if (mode === 'standard' && stdResult) {
            const gstPct = ((stdResult.gst / stdResult.total) * 100).toFixed(1);
            const base = t('gst.insightStandard', { gstPct });
            const extra = stdRate >= 18 ? ` ${t('gst.insightHighSlab')}` : '';
            return base + extra;
        }
        if (mode === 'profit' && profitResult) {
            // The margin on the selling price (₹500 profit on a ₹1,500 sale is 33.3%), not the markup on cost.
            return profitResult.marginPct >= 30
                ? t('gst.insightHighProfit', { pct: profitResult.marginPct.toFixed(1), netGst: formatINR(profitResult.netGst) })
                : t('gst.insightLowProfit', { pct: profitResult.marginPct.toFixed(1) });
        }
        if (mode === 'itc' && itcResult) {
            return itcResult.carryForward > 0
                ? t('gst.insightITCSurplus', { amount: formatINR(itcResult.carryForward) })
                : t('gst.insightITCPayable', { amount: formatINR(itcResult.netPayable) });
        }
        return null;
    }, [mode, stdResult, profitResult, itcResult, stdRate, t]);

    return (
        <div className="min-h-dvh bg-background animate-fade-in">
            <div className="px-4 pt-14 pb-28">
                {/* Header */}
                <div className="flex items-center gap-3 mb-4">
                    <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                        <ArrowLeft size={18} className="text-muted-foreground" />
                    </button>
                    <div>
                        <h1 className="text-lg font-bold text-foreground">{t('gst.title')}</h1>
                        <p className="text-muted-foreground text-xs">{t('gst.subtitle')}</p>
                    </div>
                    <button onClick={() => setShowInfo(true)} aria-label={t('calcInfo.aboutTitle')} className="ml-auto p-2 rounded-xl bg-card border border-border">
                        <Info size={16} className="text-muted-foreground" />
                    </button>
                </div>

                {/* Mode Selector */}
                <div className="flex gap-1.5 overflow-x-auto pb-1 mb-5 scrollbar-hide">
                    {modes.map(m => {
                        const Icon = m.icon;
                        const active = mode === m.key;
                        return (
                            <button
                                key={m.key}
                                onClick={() => { setMode(m.key); setSaved(false); }}
                                className={`flex-shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all border ${active
                                    ? 'bg-brand-purple border-brand-purple text-white shadow-lg shadow-brand-purple/20'
                                    : 'bg-card border-border text-muted-foreground hover:text-slate-600 dark:hover:text-slate-300'
                                    }`}
                            >
                                <Icon size={14} />
                                {t(`gst.mode_${m.key}`)}
                            </button>
                        );
                    })}
                </div>

                {/* ─── STANDARD MODE ─── */}
                {mode === 'standard' && (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                        <div className="bg-card border border-border rounded-2xl p-4 space-y-4 mb-5">
                            <NumberInput label={stdDirection === 'add' ? t('gst.baseAmountExcl') : t('gst.totalAmountIncl')} value={stdAmount} onChange={setStdAmount} prefix="₹" min={0} max={999999999} />
                            <div>
                                <label className="text-xs text-muted-foreground mb-2 block">{t('gst.gstRate')}</label>
                                <div className="flex flex-wrap gap-2">
                                    {gstRates.map(r => (
                                        <button key={r} onClick={() => setStdRate(r)} className={`px-3 py-2.5 rounded-xl text-xs font-bold transition-all border ${stdRate === r ? 'bg-brand-purple border-brand-purple text-white' : 'bg-dark-bg border-border text-muted-foreground'}`}>{r}%</button>
                                    ))}
                                </div>
                            </div>
                            {/* Cess was abolished under GST 2.0 (Feb 2026).
                                Former 28%+cess items now use the 40% slab. */}
                            <ToggleIGST value={isIGST} onChange={setIsIGST} />
                        </div>

                        {stdResult && <ResultCard result={stdResult} rate={stdRate} isIGST={isIGST} removing={stdDirection === 'remove'} chartData={chartData} chartRef={chartRef} showBreakdown={showBreakdown} setShowBreakdown={setShowBreakdown} />}
                    </motion.div>
                )}

                {/* ─── REVERSE MODE ─── */}
                {mode === 'reverse' && (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                        <div className="bg-card border border-border rounded-2xl p-4 space-y-4 mb-5">
                            <NumberInput label={t('gst.totalAmountIncl')} value={stdAmount} onChange={setStdAmount} prefix="₹" min={0} max={999999999} />
                            <div>
                                <label className="text-xs text-muted-foreground mb-2 block">{t('gst.gstRate')}</label>
                                <div className="flex flex-wrap gap-2">
                                    {gstRates.map(r => (
                                        <button key={r} onClick={() => setStdRate(r)} className={`px-3 py-2.5 rounded-xl text-xs font-bold transition-all border ${stdRate === r ? 'bg-brand-purple border-brand-purple text-white' : 'bg-dark-bg border-border text-muted-foreground'}`}>{r}%</button>
                                    ))}
                                </div>
                            </div>
                            <ToggleIGST value={isIGST} onChange={setIsIGST} />
                        </div>

                        {reverseResult && (
                            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-card border border-border rounded-2xl p-5 mb-5 shadow-xl shadow-black/20">
                                <div className="text-center mb-4">
                                    <p className="text-muted-foreground text-xs mb-1">{t('gst.priceBeforeGst')}</p>
                                    <p className="text-3xl font-bold text-brand-green">{formatINR(reverseResult.base)}</p>
                                </div>
                                <div className="space-y-2">
                                    <Row label={t('gst.totalInclGST')} value={stdAmount} color="text-foreground" />
                                    <Row label={t('gst.basePrice')} value={reverseResult.base} color="text-brand-green" dot="bg-brand-green" />
                                    {isIGST ? (
                                        <Row label={`${t('gst.igst')} (${stdRate}%)`} value={reverseResult.igst} color="text-brand-purple" dot="bg-brand-purple" />
                                    ) : (
                                        <>
                                            <Row label={`${t('gst.cgst')} (${stdRate / 2}%)`} value={reverseResult.cgst} color="text-brand-blue" dot="bg-brand-blue" />
                                            <Row label={`${t('gst.sgst')} (${stdRate / 2}%)`} value={reverseResult.sgst} color="text-brand-gold" dot="bg-brand-gold" />
                                        </>
                                    )}
                                    <div className="pt-2 border-t border-border/40">
                                        <Row label={t('gst.totalGST')} value={reverseResult.gst} color="text-amber-400" dot="bg-amber-400" isBold />
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </motion.div>
                )}

                {/* ─── PROFIT MARGIN MODE ─── */}
                {mode === 'profit' && (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                        <div className="bg-card border border-border rounded-2xl p-4 space-y-4 mb-5">
                            <NumberInput label={t('gst.costPriceBeforeGst')} value={costPrice} onChange={setCostPrice} prefix="₹" min={0} max={999999999} />
                            <NumberInput label={t('gst.sellingPriceBeforeGst')} value={sellingPrice} onChange={setSellingPrice} prefix="₹" min={0} max={999999999} />
                            <div>
                                <label className="text-xs text-muted-foreground mb-2 block">{t('gst.gstRateOnSale')}</label>
                                <div className="flex flex-wrap gap-2">
                                    {gstRates.filter(r => r > 0).map(r => (
                                        <button key={r} onClick={() => setProfitGstRate(r)} aria-pressed={profitGstRate === r} className={`px-3 py-2.5 rounded-xl text-xs font-bold transition-all border ${profitGstRate === r ? 'bg-brand-purple border-brand-purple text-white' : 'bg-dark-bg border-border text-muted-foreground'}`}>{r}%</button>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <label className="text-xs text-muted-foreground mb-2 block">{t('gst.gstRateOnPurchase')}</label>
                                <div className="flex flex-wrap gap-2">
                                    {gstRates.map(r => (
                                        <button key={r} onClick={() => setPurchaseRateOwn(r)} aria-pressed={purchaseGstRate === r} className={`px-3 py-2.5 rounded-xl text-xs font-bold transition-all border ${purchaseGstRate === r ? 'bg-brand-purple border-brand-purple text-white' : 'bg-dark-bg border-border text-muted-foreground'}`}>{r}%</button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {profitResult && (
                            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-card border border-border rounded-2xl p-5 mb-5 shadow-xl shadow-black/20">
                                <div className="text-center mb-5">
                                    <p className="text-muted-foreground text-xs mb-1">{t('gst.totalAmountInclGST')}</p>
                                    <p className="text-3xl font-bold text-foreground">{formatINR(profitResult.totalWithGst)}</p>
                                </div>
                                <div className="grid grid-cols-2 gap-3 mb-4">
                                    <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/30 text-center">
                                        <p className="text-[10px] text-muted-foreground uppercase font-bold mb-1">{t('gst.profit')}</p>
                                        <p className="text-brand-green font-bold text-sm">{formatINR(profitResult.profit)}</p>
                                        <p className="text-[10px] text-muted-foreground">{t('gst.marginOnSelling', { pct: profitResult.marginPct.toFixed(1) })}</p>
                                        <p className="text-[10px] text-muted-foreground">{t('gst.markupOnCost', { pct: profitResult.profitPct.toFixed(1) })}</p>
                                    </div>
                                    <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/30 text-center">
                                        <p className="text-[10px] text-muted-foreground uppercase font-bold mb-1">{t('gst.netGST')}</p>
                                        <p className="text-amber-400 font-bold text-sm">{formatINR(profitResult.netGst)}</p>
                                        <p className="text-[10px] text-muted-foreground">{t('gst.payableToGovt')}</p>
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <Row label={t('gst.costPriceLabel')} value={costPrice} color="text-muted-foreground" />
                                    <Row label={t('gst.sellingPriceLabel')} value={sellingPrice} color="text-foreground" />
                                    <Row label={t('gst.gstOnSale')} value={profitResult.gstOnSale} color="text-red-400" dot="bg-red-400" />
                                    <Row label={t('gst.gstOnPurchaseITC')} value={profitResult.gstOnCost} color="text-brand-green" dot="bg-brand-green" />
                                    <div className="pt-2 border-t border-border/40">
                                        <Row label={t('gst.netGSTPayable')} value={profitResult.netGst} color="text-amber-400" isBold />
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </motion.div>
                )}

                {/* ─── ITC MODE ─── */}
                {mode === 'itc' && (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                        <div className="bg-card border border-border rounded-2xl p-4 space-y-4 mb-5">
                            <NumberInput label={t('gst.gstPaidOnPurchases')} value={purchaseGst} onChange={setPurchaseGst} prefix="₹" min={0} max={999999999} helperText={t('gst.totalGSTPaidHelper')} />
                            <NumberInput label={t('gst.gstCollectedOnSales')} value={salesGst} onChange={setSalesGst} prefix="₹" min={0} max={999999999} helperText={t('gst.totalGSTCollectedHelper')} />
                        </div>

                        {itcResult && (
                            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-card border border-border rounded-2xl p-5 mb-5 shadow-xl shadow-black/20">
                                <div className="text-center mb-5">
                                    <p className="text-muted-foreground text-xs mb-1">{itcResult.carryForward > 0 ? t('gst.creditCarriedForward') : t('gst.netGSTPayable')}</p>
                                    <p className={`text-3xl font-bold ${itcResult.carryForward > 0 ? 'text-brand-blue' : 'text-amber-400'}`}>
                                        {formatINR(itcResult.carryForward > 0 ? itcResult.carryForward : itcResult.netPayable)}
                                    </p>
                                </div>

                                {chartData && (
                                    <div className="h-44 mb-5 flex justify-center">
                                        <Pie ref={chartRef} data={chartData} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { backgroundColor: c.card, titleColor: c.text, bodyColor: c.text, borderColor: c.border, borderWidth: 1 } } }} />
                                    </div>
                                )}

                                {/* The dots are the pie's own colours, so the rows work as its legend. */}
                                <div className="space-y-2">
                                    <Row label={t('gst.inputTaxPurchases')} value={itcResult.itc} color="text-blue-400" dotColor={c.chartPrincipal} />
                                    <Row label={t('gst.outputTaxSales')} value={itcResult.liability} color="text-red-400" dotColor={c.chart5} />
                                    <div className="pt-2 border-t border-border/40">
                                        {itcResult.carryForward > 0 ? (
                                            <Row label={t('gst.creditCarriedForward')} value={itcResult.carryForward} color="text-brand-blue" dot="bg-brand-blue" isBold />
                                        ) : (
                                            <Row label={t('gst.netGSTPayable')} value={itcResult.netPayable} color="text-amber-400" dotColor={c.chartInterest} isBold />
                                        )}
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </motion.div>
                )}

                {/* ─── INVOICE MODE ─── */}
                {mode === 'invoice' && (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                        <ToggleIGST value={invoiceIsIGST} onChange={setInvoiceIsIGST} />

                        <div className="space-y-3 mt-4 mb-5">
                            {invoiceItems.map((item, idx) => (
                                <div key={item.id} className="bg-card border border-border rounded-2xl p-4">
                                    <div className="flex items-center justify-between mb-3">
                                        <span className="text-xs font-bold text-muted-foreground">{t('gst.itemNumber', { number: idx + 1 })}</span>
                                        {invoiceItems.length > 1 && (
                                            <button onClick={() => removeInvoiceItem(item.id)} className="text-red-400 text-xs font-bold">{t('gst.remove')}</button>
                                        )}
                                    </div>
                                    <div className="space-y-3">
                                        <input
                                            value={item.name}
                                            onChange={e => updateInvoiceItem(item.id, 'name', e.target.value)}
                                            className="w-full px-3.5 py-3 rounded-xl bg-dark-bg border border-border text-foreground text-sm"
                                            placeholder={t('gst.itemName')}
                                        />
                                        <div className="grid grid-cols-3 gap-2">
                                            <NumberInput label={t('gst.qty')} value={item.qty} onChange={v => updateInvoiceItem(item.id, 'qty', v)} min={1} max={99999} />
                                            <NumberInput label={t('gst.price')} value={item.price} onChange={v => updateInvoiceItem(item.id, 'price', v)} prefix="₹" min={0} max={999999999} />
                                            <div>
                                                <label className="text-[10px] text-muted-foreground mb-1 block">{t('gst.gstPercent')}</label>
                                                <select
                                                    value={item.rate}
                                                    onChange={e => updateInvoiceItem(item.id, 'rate', Number(e.target.value))}
                                                    className="w-full px-2 py-3 rounded-xl bg-dark-bg border border-border text-foreground text-xs"
                                                >
                                                    {gstRates.map(r => <option key={r} value={r}>{r}%</option>)}
                                                </select>
                                            </div>
                                        </div>
                                        <div className="flex justify-between text-xs pt-1">
                                            <span className="text-muted-foreground">{t('gst.amount')}: <span className="text-foreground font-bold">{formatINR(item.qty * item.price)}</span></span>
                                            <span className="text-muted-foreground">{t('gst.gstLabel')}: <span className="text-brand-green font-bold">{formatINR(item.qty * item.price * item.rate / 100)}</span></span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <button onClick={addInvoiceItem} className="w-full py-3 mb-5 rounded-xl border-2 border-dashed border-border text-muted-foreground text-xs font-bold hover:border-brand-purple hover:text-brand-purple transition-all">
                            + {t('gst.addItem')}
                        </button>

                        {/* Invoice Totals */}
                        <motion.div layout className="bg-card border border-border rounded-2xl p-5 mb-5 shadow-xl shadow-black/20">
                            <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-4">{t('gst.invoiceSummary')}</h3>

                            {/* Items table */}
                            <div className="overflow-x-auto mb-4">
                                <table className="w-full text-xs">
                                    <thead>
                                        <tr className="text-muted-foreground border-b border-border/40">
                                            <th className="text-left py-2 font-medium">{t('gst.item')}</th>
                                            <th className="text-right py-2 font-medium">{t('gst.amt')}</th>
                                            <th className="text-right py-2 font-medium">{t('gst.gstLabel')}</th>
                                            <th className="text-right py-2 font-medium">{t('gst.total')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {invoiceResult.map(item => (
                                            <tr key={item.id} className="border-b border-border/20">
                                                <td className="py-2 text-slate-600 dark:text-slate-300">{item.name}</td>
                                                <td className="py-2 text-right text-foreground">{formatINR(item.amount)}</td>
                                                <td className="py-2 text-right text-brand-green">{formatINR(item.gst)}</td>
                                                <td className="py-2 text-right text-foreground font-bold">{formatINR(item.total)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            <div className="space-y-2 pt-3 border-t border-border/40">
                                <Row label={t('gst.taxableAmount')} value={invoiceTotals.amount} color="text-foreground" />
                                {invoiceIsIGST ? (
                                    <Row label={t('gst.igst')} value={invoiceTotals.igst} color="text-brand-purple" dot="bg-brand-purple" />
                                ) : (
                                    <>
                                        <Row label={t('gst.cgst')} value={invoiceTotals.cgst} color="text-brand-blue" dot="bg-brand-blue" />
                                        <Row label={t('gst.sgst')} value={invoiceTotals.sgst} color="text-brand-gold" dot="bg-brand-gold" />
                                    </>
                                )}
                                <div className="pt-2 border-t border-border/40">
                                    <Row label={t('gst.grandTotal')} value={invoiceTotals.total} color="text-brand-green" isBold />
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}

                {/* Smart Insight */}
                {insight && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 mb-5">
                        <Info size={14} className="text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                        <p className="text-xs text-amber-900 dark:text-amber-200/80 leading-relaxed">{insight}</p>
                    </motion.div>
                )}

                {/* Action Buttons */}
                <div className="flex gap-3 mb-5">
                    {saved || isAlreadySaved ? (
                        <>
                            <div className="flex-1 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                                <Check size={16} /> {t('common.saved')}
                            </div>
                            {lastSavedId && (
                                <button onClick={handleRemove} aria-label={t('common.remove')}
                                    className="px-4 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-red-500/10 text-red-500 border border-red-500/20 transition-all active:scale-95">
                                    <Trash2 size={16} />
                                </button>
                            )}
                        </>
                    ) : (
                        <motion.button whileTap={{ scale: 0.97 }} onClick={handleSave}
                            className="flex-1 py-4 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-all bg-brand-purple text-white shadow-lg shadow-brand-purple/20">
                            <Save size={18} /> {t('gst.save')}
                        </motion.button>
                    )}
                </div>

                <div className="grid grid-cols-2 gap-3 mb-8">
                    <button onClick={handleDownloadPDF} className="flex items-center justify-center gap-2 py-4 rounded-2xl bg-brand-purple/10 border-2 border-brand-purple/40 text-brand-purple font-bold text-sm">
                        📄 {t('gst.pdf')}
                    </button>
                    <button onClick={handleDownloadExcel} className="flex items-center justify-center gap-2 py-4 rounded-2xl bg-brand-green/10 border-2 border-brand-green/40 text-brand-green font-bold text-sm">
                        📊 {t('gst.excel')}
                    </button>
                </div>

                
                <DisclaimerComponent module="gst" />

                <CalculatorInfoModal isOpen={showInfo} onClose={() => setShowInfo(false)} calculatorTitle={t('gst.title')} />
            </div>
        </div>
    );
}

// ── Reusable Components ──

function ToggleIGST({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
    const { t } = useTranslation();
    return (
        <div className="flex items-center justify-between p-3.5 rounded-xl bg-card border border-border">
            <div className="flex items-center gap-2">
                <Info size={14} className="text-muted-foreground" />
                <span className="text-foreground text-xs font-medium">{t('gst.interstate')}</span>
            </div>
            <button onClick={() => onChange(!value)} role="switch" aria-checked={value} aria-label={t('gst.interstate')} className={`w-11 h-6 rounded-full p-1 transition-colors ${value ? 'bg-brand-purple' : 'bg-slate-300 dark:bg-slate-700'}`}>
                <motion.div animate={{ x: value ? 20 : 0 }} className="w-4 h-4 rounded-full bg-white shadow-sm" />
            </button>
        </div>
    );
}

function ResultCard({ result, rate, isIGST, removing, chartData, chartRef, showBreakdown, setShowBreakdown }: {
    result: { base: number; gst: number; cgst: number; sgst: number; igst: number; total: number };
    rate: number; isIGST: boolean; removing: boolean; chartData: any; chartRef: any;
    showBreakdown: boolean; setShowBreakdown: (v: boolean) => void;
}) {
    const { t } = useTranslation();
    const c = useAppColors();
    return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-card border border-border rounded-2xl p-5 mb-5 shadow-xl shadow-black/20">
            {/* Remove GST answers "what was the price before GST?"; Add GST answers "what is the final price?". */}
            <div className="text-center mb-5">
                <p className="text-muted-foreground text-xs mb-1">{removing ? t('gst.priceBeforeGst') : t('gst.finalAmount')}</p>
                <p className="text-3xl font-bold text-foreground break-words">{formatINR(removing ? result.base : result.total)}</p>
            </div>

            {chartData && (
                <div className="h-44 mb-5 flex justify-center">
                    <Pie ref={chartRef} data={chartData} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { enabled: true, backgroundColor: c.card, titleColor: c.text, bodyColor: c.text, borderColor: c.border, borderWidth: 1 } } }} />
                </div>
            )}

            {/* The base and total-GST dots are the pie's own two colours, so the rows work as its legend. */}
            <div className="space-y-2 mb-4">
                <Row label={t('gst.baseAmount')} value={result.base} color="text-muted-foreground" dotColor={c.chart4} />
                {isIGST ? (
                    <Row label={`${t('gst.igst')} (${rate}%)`} value={result.igst} color="text-brand-purple" dot="bg-brand-purple" />
                ) : (
                    <>
                        <Row label={`${t('gst.cgst')} (${rate / 2}%)`} value={result.cgst} color="text-brand-blue" dot="bg-brand-blue" />
                        <Row label={`${t('gst.sgst')} (${rate / 2}%)`} value={result.sgst} color="text-brand-gold" dot="bg-brand-gold" />
                    </>
                )}
                <div className="pt-2 border-t border-border/40">
                    <Row label={t('gst.totalGST')} value={result.gst} color="text-brand-green" dotColor={c.chartReturns} isBold />
                </div>
            </div>

            <button onClick={() => setShowBreakdown(!showBreakdown)} className="flex items-center gap-1 text-xs text-brand-purple font-bold">
                {showBreakdown ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                {showBreakdown ? t('gst.hideRateComparison') : t('gst.showRateComparison')}
            </button>
            <AnimatePresence>
                {showBreakdown && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                        <div className="mt-3 space-y-2">
                            {gstRates.filter(r => r > 0).map(r => {
                                const g = result.base * (r / 100);
                                return (
                                    <div key={r} className={`flex justify-between items-center py-2 px-3 rounded-lg ${r === rate ? 'bg-brand-purple/10 border border-brand-purple/30' : 'bg-slate-100 dark:bg-slate-800/20'}`}>
                                        <span className="text-xs text-muted-foreground">{r}% {t('gst.gstLabel')}</span>
                                        <div className="text-right">
                                            <span className="text-xs text-foreground font-bold">{formatINR(result.base + g)}</span>
                                            <span className="text-[10px] text-muted-foreground ml-2">({t('gst.gstLabel')}: {formatINR(g)})</span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );
}

function Row({ label, value, color, dot, dotColor, isBold }: { label: string; value: number; color?: string; dot?: string; dotColor?: string; isBold?: boolean }) {
    return (
        <div className="flex justify-between items-center gap-3 py-1">
            <div className="flex items-center gap-2 min-w-0">
                {(dot || dotColor) && <div className={`w-2 h-2 rounded-full shrink-0 ${dot || ''}`} style={dotColor ? { backgroundColor: dotColor } : undefined} />}
                <span className="text-muted-foreground text-[11px] font-medium break-words min-w-0">{label}</span>
            </div>
            <span className={`text-sm shrink-0 ${isBold ? 'font-bold' : 'font-semibold'} ${color || 'text-foreground'}`}>{formatINR(value)}</span>
        </div>
    );
}
