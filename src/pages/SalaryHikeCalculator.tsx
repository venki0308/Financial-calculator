import { safeSetItem } from '../utils/safeStorage';
import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { ArrowLeft, Info, Share2, TrendingUp, Trash2 } from 'lucide-react';
import { motion } from 'framer-motion';
import NumberInput from '../components/NumberInput';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { formatINR } from '../utils/calculations';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { Save, Check } from 'lucide-react';
import { exportToPDF, exportToExcel, ExportConfig } from '../utils/exportReport';
import CalculatorInfoModal from '../components/CalculatorInfoModal';
import { nativeShare } from '../utils/nativeShare';
import { useLiveRates, useLiveDefault } from '../hooks/useLiveRates';
import { formatDateUI } from '../utils/uiLocale';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';
import { taxForRegime, NEW_REGIME_2026_27 } from '../utils/incomeTax';
import { fixedPayDeductions } from '../utils/salarySplit';
import RemoveSavedSheet from '../components/RemoveSavedSheet';

// Inflation is the user's own figure, starting at the all-India CPI inflation MoSPI last published
// (public/config.json → rates.inflation, via useLiveRates). No survey or industry hike figures: they
// go stale and come from private firms (owner's decision, 29 Nov 2026).

// Income tax on a taxable income in the new regime, FY 2026-27: the shared engine of the Income Tax
// Calculator (slabs, 87A rebate with marginal relief, surcharge above ₹50 lakh with marginal relief, 4% cess).
// The local copy used before had no surcharge, so every salary above ₹50 lakh was under-taxed.
function estimateTaxOnIncome(annual: number): number {
    if (annual <= 0) return 0;
    return taxForRegime(annual, 'new', NEW_REGIME_2026_27, '2026-27').totalTax;
}

// i18n label of each stored input and result, so the Saved and History screens name them as this screen does.
const SAVED_LABELS: Record<string, string> = {
    currentSalary: 'sh.currentAnnualSalary', hikePct: 'sh.expectedHikePct', newSalaryInput: 'sh.newSalary',
    period: 'sh.projectionPeriod', inflation: 'sh.inflation',
    ctcAmount: 'sh.currentTotalCTC', variablePct: 'sh.variablePayComponent', achievementPct: 'sh.achievementVsTarget',
    fixedHikePct: 'sh.hikePctOnFixed', variableHikePct: 'sh.hikePctOnVariable',
    offerA_salary: 'sh.offerAFixed', offerA_variable: 'sh.offerAVariable', offerA_joining: 'sh.offerAJoining', offerA_esop: 'sh.offerAEsop',
    offerB_salary: 'sh.offerBFixed', offerB_variable: 'sh.offerBVariable', offerB_joining: 'sh.offerBJoining', offerB_esop: 'sh.offerBEsop',
    newSalary: 'sh.salaryAfterHike', hikeAmount: 'sh.hikeAmountAnnual', newMonthly: 'sh.newMonthlySalary', hikePctComputed: 'sh.hikePercentage',
    netTakeHomeIncrease: 'sh.netTakeHomeIncrease',
    newCTC: 'sh.newTotalCTC', newFixed: 'sh.newFixedPayAnnual', estimatedTakeHomeMonthly: 'sh.estTakeHomeMonthly',
    offerATotalCTC: 'sh.offerATotalCTC', offerBTotalCTC: 'sh.offerBTotalCTC', offerAYear1: 'sh.offerAYear1', offerBYear1: 'sh.offerBYear1',
};

export default function SalaryHikeCalculator() {
    const { t } = useTranslation();
    useTrackCalculator();
    const navigate = useNavigate();

    // Mode: 'findHike' | 'findSalary' | 'ctcBreakdown' | 'compare'
    const [mode, setMode] = useState<'findHike' | 'findSalary' | 'ctcBreakdown' | 'compare'>('findSalary');

    const [currentSalary, setCurrentSalary] = useState(1300000);
    const [newSalaryInput, setNewSalaryInput] = useState(1800000);
    const [hikePct, setHikePct] = useState(10);
    const [period, setPeriod] = useState(1);
    const [periodUnit, setPeriodUnit] = useState<'months' | 'years'>('years');
    const [isSaved, setIsSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [askRemove, setAskRemove] = useState(false);
    const { addHistory, addSaved, removeSaved, savedCalculations } = useCalculatorStore();
    const [showInfo, setShowInfo] = useState(false);
    // Inflation (CPI): starts at the official figure in the live rates, then it is the user's own.
    const liveRates = useLiveRates();
    const [inflation, setInflation] = useLiveDefault(liveRates.inflation.cpi);
    const inflationMonth = useMemo(() => {
        const [y, m] = liveRates.inflation.month.split('-').map(Number);
        return formatDateUI(new Date(y, m - 1, 1), { month: 'short', year: 'numeric' });
    }, [liveRates.inflation.month]);

    // CTC Breakdown inputs
    const [ctcAmount, setCtcAmount] = useState(1500000);
    const [variablePct, setVariablePct] = useState(20);
    const [achievementPct, setAchievementPct] = useState(100);
    const [fixedHikePct, setFixedHikePct] = useState(10);
    const [variableHikePct, setVariableHikePct] = useState(10);
    const [useCustomVariableHike, setUseCustomVariableHike] = useState(false);

    // Offer Comparison inputs
    const [offerA_salary, setOfferA_salary] = useState(1500000);
    const [offerA_variable, setOfferA_variable] = useState(15);
    const [offerA_joining, setOfferA_joining] = useState(0);
    const [offerA_esop, setOfferA_esop] = useState(0);
    const [offerB_salary, setOfferB_salary] = useState(1600000);
    const [offerB_variable, setOfferB_variable] = useState(20);
    const [offerB_joining, setOfferB_joining] = useState(200000);
    const [offerB_esop, setOfferB_esop] = useState(0);

    const result = useMemo(() => {
        let computedHikePct: number;
        let computedNewSalary: number;
        let hikeAmount: number;

        if (mode === 'findHike') {
            hikeAmount = newSalaryInput - currentSalary;
            computedHikePct = currentSalary > 0 ? (hikeAmount / currentSalary) * 100 : 0;
            computedNewSalary = newSalaryInput;
        } else {
            computedHikePct = hikePct;
            hikeAmount = currentSalary * (hikePct / 100);
            computedNewSalary = currentSalary + hikeAmount;
        }

        const currentMonthly = currentSalary / 12;
        const newMonthly = computedNewSalary / 12;
        const hikeMonthly = hikeAmount / 12;

        // Real (inflation-adjusted) hike
        const realHikePct = ((1 + computedHikePct / 100) / (1 + inflation / 100) - 1) * 100;
        const beatsInflation = computedHikePct > inflation;

        // Tax impact
        const currentTax = estimateTaxOnIncome(currentSalary - 75000); // after std ded
        const newTax = estimateTaxOnIncome(computedNewSalary - 75000);
        const additionalTax = Math.max(0, newTax - currentTax);
        const netTakeHomeIncrease = hikeAmount - additionalTax;

        // Projection covers EXACTLY the selected period, starting from the
        // hiked (new) salary in month 1 and compounding the same hike once a
        // year thereafter ("constant hike rate" — see projectionDisclaimer).
        // Cumulative is a true running total across the whole period (it
        // previously reset to 0 every 12 months, which made the PDF's
        // Cumulative Earnings column collapse at months 13/25).
        const projection: { month: number; salary: number; cumulative: number; year: number; isNewYear: boolean }[] = [];
        let cumulative = 0;
        const totalMonths = periodUnit === 'years' ? period * 12 : period;

        for (let m = 1; m <= totalMonths; m++) {
            const yr = Math.floor((m - 1) / 12) + 1;
            const monthlySalary = (computedNewSalary * Math.pow(1 + computedHikePct / 100, yr - 1)) / 12;
            cumulative += monthlySalary;
            projection.push({
                month: m,
                salary: Math.round(monthlySalary),
                cumulative: Math.round(cumulative),
                year: yr,
                isNewYear: m % 12 === 1 && yr > 1,
            });
        }

        // The same projection a year at a time, for the screen: the yearly salary and what has been earned by the
        // end of that year (or of the period, for a last part-year).
        const yearRows: { year: number; annual: number; months: number; earned: number }[] = [];
        for (const p of projection) {
            const last = yearRows[yearRows.length - 1];
            if (!last || last.year !== p.year) yearRows.push({ year: p.year, annual: Math.round(computedNewSalary * Math.pow(1 + computedHikePct / 100, p.year - 1)), months: 1, earned: p.cumulative });
            else { last.months++; last.earned = p.cumulative; }
        }

        return {
            yearRows,
            hikeAmount,
            hikeMonthly,
            hikePctComputed: computedHikePct,
            newSalary: computedNewSalary,
            currentMonthly,
            newMonthly,
            currentAnnual: currentSalary,
            newAnnual: computedNewSalary,
            annualIncrease: hikeAmount,
            realHikePct,
            beatsInflation,
            currentTax,
            newTax,
            additionalTax,
            netTakeHomeIncrease,
            projection,
        };
    }, [currentSalary, newSalaryInput, hikePct, period, periodUnit, mode, inflation]);

    // CTC Breakdown computation
    const ctcResult = useMemo(() => {
        const varPct = Math.min(Math.max(variablePct, 0), 100) / 100;
        const achPct = Math.min(Math.max(achievementPct, 0), 150) / 100;
        const effVariableHike = useCustomVariableHike ? variableHikePct : fixedHikePct;

        const currentFixed = ctcAmount * (1 - varPct);
        const currentVariableTarget = ctcAmount * varPct;
        const currentVariableActual = currentVariableTarget * achPct;

        const newFixed = currentFixed * (1 + fixedHikePct / 100);
        const fixedHikeAmount = newFixed - currentFixed;

        // The variable target grows by its own hike when one is set ("Use a different hike % for variable
        // pay"), else by the fixed-pay hike; the new CTC is the two parts together (as the year table does).
        const newVariableTarget = currentVariableTarget * (1 + effVariableHike / 100);
        const newCTC = newFixed + newVariableTarget;
        const newVariableActual = newVariableTarget * achPct;

        const { basic, pf: pfAnnual, profTax: profTaxAnnual } = fixedPayDeductions(newFixed);
        // Monthly take-home is fixed pay only (variable is paid out separately), but the
        // in-hand % of CTC must tax fixed + expected variable together — variable pay is
        // taxed at the marginal slab, so taxing only the fixed part overstated in-hand %.
        const taxOnFixed = estimateTaxOnIncome(Math.max(0, newFixed - 75000));
        const estimatedTakeHomeAnnual = newFixed - pfAnnual - profTaxAnnual - taxOnFixed;
        const estimatedTakeHomeMonthly = estimatedTakeHomeAnnual / 12;
        // The in-hand share is worked on the same money as the take-home above it (fixed pay after PF,
        // professional tax and income tax), as a share of the new CTC.
        const inHandPct = newCTC > 0 ? (estimatedTakeHomeAnnual / newCTC) * 100 : 0;

        // Achievement scenarios for the NEW variable target (the card sits under the new CTC).
        const varAt80 = newVariableTarget * 0.8;
        const varAt100 = newVariableTarget;
        const varAt120 = newVariableTarget * 1.2;

        // Exactly the selected number of years (was period + 1, so "2 years"
        // rendered 3 rows). Year 1 = CTC after THIS hike; later years compound
        // the same hike rates annually, consistent with the salary projection.
        const ctcProjection: { year: number; fixed: number; variableTarget: number; variablePayout: number; totalCTC: number }[] = [];
        const yearsToProject = Math.max(1, periodUnit === 'years' ? period : Math.ceil(period / 12));
        for (let yr = 1; yr <= yearsToProject; yr++) {
            const yFixed = currentFixed * Math.pow(1 + fixedHikePct / 100, yr);
            const yVarTarget = currentVariableTarget * Math.pow(1 + effVariableHike / 100, yr);
            const yVarPayout = yVarTarget * achPct;
            const yTotalCTC = yFixed + yVarTarget;
            ctcProjection.push({ year: yr, fixed: Math.round(yFixed), variableTarget: Math.round(yVarTarget), variablePayout: Math.round(yVarPayout), totalCTC: Math.round(yTotalCTC) });
        }

        return {
            currentFixed, currentVariableTarget, currentVariableActual,
            newFixed, fixedHikeAmount, newVariableTarget, newVariableActual, newCTC,
            basic, pfAnnual, profTaxAnnual, taxOnFixed, estimatedTakeHomeAnnual, estimatedTakeHomeMonthly,
            inHandPct, varAt80, varAt100, varAt120, ctcProjection, effVariableHike,
        };
    }, [ctcAmount, variablePct, achievementPct, fixedHikePct, variableHikePct, useCustomVariableHike, period, periodUnit]);

    // Offer Comparison computation
    const compareResult = useMemo(() => {
        const calcOffer = (fixed: number, varPct: number, joining: number, esop: number) => {
            const varTarget = fixed * (varPct / 100);
            const totalCTC = fixed + varTarget;
            const { basic, pf, profTax } = fixedPayDeductions(fixed);
            // Income tax (new regime, ₹75k std deduction) — without it a higher-slab offer looked better than it is
            const taxOnFixed = estimateTaxOnIncome(Math.max(0, fixed - 75000));
            const taxOnAll = estimateTaxOnIncome(Math.max(0, fixed + varTarget + joining - 75000));
            const takeHomeAnnual = fixed - pf - profTax - taxOnFixed;
            const takeHomeMonthly = takeHomeAnnual / 12;
            const totalYear1 = fixed + varTarget + joining - pf - profTax - taxOnAll;
            const totalYear1CTC = totalCTC + joining;
            return { fixed, varTarget, totalCTC, basic, pf, takeHomeAnnual, takeHomeMonthly, totalYear1, totalYear1CTC, joining, esop };
        };
        const a = calcOffer(offerA_salary, offerA_variable, offerA_joining, offerA_esop);
        const b = calcOffer(offerB_salary, offerB_variable, offerB_joining, offerB_esop);
        const betterCTC = a.totalCTC >= b.totalCTC ? 'A' : 'B';
        const betterTakeHome = a.takeHomeAnnual >= b.takeHomeAnnual ? 'A' : 'B';
        const betterYear1 = a.totalYear1 >= b.totalYear1 ? 'A' : 'B';
        return { a, b, betterCTC, betterTakeHome, betterYear1 };
    }, [offerA_salary, offerA_variable, offerA_joining, offerA_esop, offerB_salary, offerB_variable, offerB_joining, offerB_esop]);

    const handleDownloadPDF = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;

        if (mode === 'ctcBreakdown') {
            const config: ExportConfig = {
                title: 'CTC Breakdown Report',
                inputs: [
                    { label: 'Current Total CTC', value: `₹${Math.round(ctcAmount).toLocaleString('en-IN')}` },
                    { label: 'Variable Pay %', value: `${variablePct}%` },
                    { label: 'Achievement %', value: `${achievementPct}%` },
                    { label: 'Fixed Pay Hike %', value: `${fixedHikePct}%` },
                    { label: 'Variable Hike %', value: `${ctcResult.effVariableHike}%` },
                ],
                results: [
                    { label: 'Current Fixed Pay (Annual)', value: `₹${Math.round(ctcResult.currentFixed).toLocaleString('en-IN')}` },
                    { label: 'New Fixed Pay (Annual)', value: `₹${Math.round(ctcResult.newFixed).toLocaleString('en-IN')}` },
                    { label: 'New CTC (Annual)', value: `₹${Math.round(ctcResult.newCTC).toLocaleString('en-IN')}` },
                    { label: 'Variable Payout at Achievement', value: `₹${Math.round(ctcResult.newVariableActual).toLocaleString('en-IN')}` },
                    { label: 'Est. Take-Home (Monthly)', value: `₹${Math.round(ctcResult.estimatedTakeHomeMonthly).toLocaleString('en-IN')}` },
                    { label: 'In-Hand % of New CTC', value: `${ctcResult.inHandPct.toFixed(1)}%` },
                ],
                projectionTitle: 'Year-wise CTC Projection',
                projectionColumns: ['Year', 'Fixed Pay', 'Variable Target', 'Variable Payout', 'Total CTC'],
                projectionRows: ctcResult.ctcProjection.map(r => [
                    `Year ${r.year}`,
                    `₹${r.fixed.toLocaleString('en-IN')}`,
                    `₹${r.variableTarget.toLocaleString('en-IN')}`,
                    `₹${r.variablePayout.toLocaleString('en-IN')}`,
                    `₹${r.totalCTC.toLocaleString('en-IN')}`,
                ]),
                filename: `FinCalix_CTC_Breakdown_${tag}`,
            };
            await exportToPDF(config);
            return;
        }

        if (mode === 'compare') {
            const { a, b } = compareResult;
            const config: ExportConfig = {
                title: 'Offer Comparison Report',
                inputs: [
                    { label: 'Offer A Fixed CTC', value: `₹${Math.round(a.fixed).toLocaleString('en-IN')}` },
                    { label: 'Offer A Variable %', value: `${offerA_variable}%` },
                    { label: 'Offer B Fixed CTC', value: `₹${Math.round(b.fixed).toLocaleString('en-IN')}` },
                    { label: 'Offer B Variable %', value: `${offerB_variable}%` },
                    { label: 'Offer A ESOP value (not cash, not in totals)', value: `₹${Math.round(a.esop).toLocaleString('en-IN')}` },
                    { label: 'Offer B ESOP value (not cash, not in totals)', value: `₹${Math.round(b.esop).toLocaleString('en-IN')}` },
                ],
                results: [
                    { label: 'Offer A Total CTC', value: `₹${Math.round(a.totalCTC).toLocaleString('en-IN')}` },
                    { label: 'Offer B Total CTC', value: `₹${Math.round(b.totalCTC).toLocaleString('en-IN')}` },
                    { label: 'Better CTC', value: `Offer ${compareResult.betterCTC}` },
                    { label: 'Better Take-Home', value: `Offer ${compareResult.betterTakeHome}` },
                    { label: 'Better Year 1 (incl. Joining)', value: `Offer ${compareResult.betterYear1}` },
                ],
                projectionTitle: '',
                projectionColumns: [],
                projectionRows: [],
                filename: `FinCalix_OfferComparison_${tag}`,
            };
            await exportToPDF(config);
            return;
        }

        const config: ExportConfig = {
            title: 'Salary Hike Report',
            inputs: [
                { label: 'Current Salary (Annual)', value: `₹${Math.round(result.currentAnnual).toLocaleString('en-IN')}` },
                { label: 'Hike Percentage', value: `${result.hikePctComputed.toFixed(1)}%` },
                { label: 'Period', value: `${period} ${periodUnit}` },
                { label: 'Inflation (CPI) used', value: `${inflation}%` },
            ],
            results: [
                { label: 'New Annual CTC', value: `₹${Math.round(result.newAnnual).toLocaleString('en-IN')}` },
                { label: 'Hike Amount (Annual)', value: `₹${Math.round(result.hikeAmount).toLocaleString('en-IN')}` },
                { label: 'New Monthly Salary', value: `₹${Math.round(result.newMonthly).toLocaleString('en-IN')}` },
                { label: 'Monthly Increase', value: `₹${Math.round(result.newMonthly - result.currentMonthly).toLocaleString('en-IN')}` },
                { label: 'Real Hike (After Inflation)', value: `${result.realHikePct.toFixed(2)}%` },
                { label: 'Additional Tax (Approx)', value: `₹${Math.round(result.additionalTax).toLocaleString('en-IN')}` },
            ],
            projectionTitle: 'Monthly Salary Projection',
            projectionColumns: ['Month', 'Monthly Salary', 'Cumulative Earnings'],
            projectionRows: result.projection.map((r: any) => [
                `Month ${r.month} (Yr ${r.year})`,
                `₹${Math.round(r.salary).toLocaleString('en-IN')}`,
                `₹${Math.round(r.cumulative).toLocaleString('en-IN')}`,
            ]),
            filename: `FinCalix_SalaryHike_Report_${tag}`,
        };
        await exportToPDF(config);
    };

    const handleDownloadExcel = async () => {
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;

        if (mode === 'ctcBreakdown') {
            const config: ExportConfig = {
                title: 'CTC Breakdown Report',
                inputs: [
                    { label: 'Current Total CTC', value: `₹${Math.round(ctcAmount).toLocaleString('en-IN')}` },
                    { label: 'Variable Pay %', value: `${variablePct}%` },
                    { label: 'Achievement %', value: `${achievementPct}%` },
                    { label: 'Fixed Pay Hike %', value: `${fixedHikePct}%` },
                ],
                results: [
                    { label: 'Current Fixed Pay', value: `₹${Math.round(ctcResult.currentFixed).toLocaleString('en-IN')}` },
                    { label: 'New Fixed Pay', value: `₹${Math.round(ctcResult.newFixed).toLocaleString('en-IN')}` },
                    { label: 'New CTC', value: `₹${Math.round(ctcResult.newCTC).toLocaleString('en-IN')}` },
                    { label: 'Est. Monthly Take-Home', value: `₹${Math.round(ctcResult.estimatedTakeHomeMonthly).toLocaleString('en-IN')}` },
                ],
                projectionTitle: 'Year-wise CTC Projection',
                projectionColumns: ['Year', 'Fixed Pay', 'Variable Target', 'Variable Payout', 'Total CTC'],
                projectionRows: ctcResult.ctcProjection.map(r => [
                    `Year ${r.year}`,
                    `₹${r.fixed.toLocaleString('en-IN')}`,
                    `₹${r.variableTarget.toLocaleString('en-IN')}`,
                    `₹${r.variablePayout.toLocaleString('en-IN')}`,
                    `₹${r.totalCTC.toLocaleString('en-IN')}`,
                ]),
                filename: `FinCalix_CTC_Breakdown_${tag}`,
            };
            await exportToExcel(config);
            return;
        }

        if (mode === 'compare') {
            const { a, b } = compareResult;
            const config: ExportConfig = {
                title: 'Offer Comparison Report',
                inputs: [
                    { label: 'Offer A Fixed CTC', value: `₹${Math.round(a.fixed).toLocaleString('en-IN')}` },
                    { label: 'Offer B Fixed CTC', value: `₹${Math.round(b.fixed).toLocaleString('en-IN')}` },
                ],
                results: [
                    { label: 'Offer A Total CTC', value: `₹${Math.round(a.totalCTC).toLocaleString('en-IN')}` },
                    { label: 'Offer B Total CTC', value: `₹${Math.round(b.totalCTC).toLocaleString('en-IN')}` },
                    { label: 'Better CTC', value: `Offer ${compareResult.betterCTC}` },
                ],
                projectionTitle: 'Offer Comparison Details',
                projectionColumns: ['Metric', 'Offer A', 'Offer B'],
                projectionRows: [
                    ['Fixed CTC', `₹${Math.round(a.fixed).toLocaleString('en-IN')}`, `₹${Math.round(b.fixed).toLocaleString('en-IN')}`],
                    ['Variable Target', `₹${Math.round(a.varTarget).toLocaleString('en-IN')}`, `₹${Math.round(b.varTarget).toLocaleString('en-IN')}`],
                    ['Total CTC', `₹${Math.round(a.totalCTC).toLocaleString('en-IN')}`, `₹${Math.round(b.totalCTC).toLocaleString('en-IN')}`],
                    ['Est. Take-Home (Monthly)', `₹${Math.round(a.takeHomeMonthly).toLocaleString('en-IN')}`, `₹${Math.round(b.takeHomeMonthly).toLocaleString('en-IN')}`],
                    ['Joining Bonus', `₹${Math.round(a.joining).toLocaleString('en-IN')}`, `₹${Math.round(b.joining).toLocaleString('en-IN')}`],
                    ['Year 1 in hand (after tax and PF)', `₹${Math.round(a.totalYear1).toLocaleString('en-IN')}`, `₹${Math.round(b.totalYear1).toLocaleString('en-IN')}`],
                    ['ESOP value (not cash, not in totals)', `₹${Math.round(a.esop).toLocaleString('en-IN')}`, `₹${Math.round(b.esop).toLocaleString('en-IN')}`],
                ],
                filename: `FinCalix_OfferComparison_${tag}`,
            };
            await exportToExcel(config);
            return;
        }

        const config: ExportConfig = {
            title: 'Salary Hike Report',
            inputs: [
                { label: 'Current Annual Salary', value: `₹${Math.round(result.currentAnnual).toLocaleString('en-IN')}` },
                { label: 'Hike Percentage', value: `${result.hikePctComputed.toFixed(1)}%` },
                { label: 'Inflation (CPI) used', value: `${inflation}%` },
            ],
            results: [
                { label: 'New Annual CTC', value: `₹${Math.round(result.newAnnual).toLocaleString('en-IN')}` },
                { label: 'New Monthly Salary', value: `₹${Math.round(result.newMonthly).toLocaleString('en-IN')}` },
                { label: 'Real Hike (After Inflation)', value: `${result.realHikePct.toFixed(2)}%` },
            ],
            projectionTitle: 'Monthly Salary Projection',
            projectionColumns: ['Month', 'Year', 'Monthly Salary', 'Cumulative Earnings'],
            projectionRows: result.projection.map((r: any) => [
                `Month ${r.month}`,
                `Year ${r.year}`,
                `₹${Math.round(r.salary).toLocaleString('en-IN')}`,
                `₹${Math.round(r.cumulative).toLocaleString('en-IN')}`,
            ]),
            filename: `FinCalix_SalaryHike_Report_${tag}`,
        };
        await exportToExcel(config);
    };

    // Every input of the current mode, with the mode itself: what history and Save store, and what
    // reopening a saved item (?saved=<id>) puts back. Keys stay stable; older saves are read below.
    const savedInputs = useMemo<Record<string, unknown>>(() => (
        mode === 'ctcBreakdown'
            ? { mode, ctcAmount, variablePct, achievementPct, fixedHikePct, variableHikePct, useCustomVariableHike, period, periodUnit }
            : mode === 'compare'
                ? { mode, offerA_salary, offerA_variable, offerA_joining, offerA_esop, offerB_salary, offerB_variable, offerB_joining, offerB_esop }
                : mode === 'findHike'
                    ? { mode, currentSalary, newSalaryInput, period, periodUnit, inflation }
                    : { mode, currentSalary, hikePct, period, periodUnit, inflation }
    ), [mode, ctcAmount, variablePct, achievementPct, fixedHikePct, variableHikePct, useCustomVariableHike, period, periodUnit, offerA_salary, offerA_variable, offerA_joining, offerA_esop, offerB_salary, offerB_variable, offerB_joining, offerB_esop, currentSalary, newSalaryInput, hikePct, inflation]);

    useSavedPrefill('salary-hike', (v) => {
        // Saves from before 29 Nov 2026 carry no mode: their keys tell which mode they came from.
        const m = (['findSalary', 'findHike', 'ctcBreakdown', 'compare'] as const).find((x) => x === v.mode)
            ?? (v.ctcAmount !== undefined ? 'ctcBreakdown' : v.offerA_salary !== undefined ? 'compare' : 'findSalary');
        setMode(m);
        setIsSaved(false);
        if (m === 'ctcBreakdown') {
            setCtcAmount(savedNumber(v.ctcAmount, ctcAmount)); setVariablePct(savedNumber(v.variablePct, variablePct));
            setAchievementPct(savedNumber(v.achievementPct, achievementPct)); setFixedHikePct(savedNumber(v.fixedHikePct, fixedHikePct));
            setVariableHikePct(savedNumber(v.variableHikePct, variableHikePct)); setUseCustomVariableHike(v.useCustomVariableHike === true);
        } else if (m === 'compare') {
            setOfferA_salary(savedNumber(v.offerA_salary, offerA_salary)); setOfferA_variable(savedNumber(v.offerA_variable, offerA_variable));
            setOfferA_joining(savedNumber(v.offerA_joining, offerA_joining)); setOfferA_esop(savedNumber(v.offerA_esop, offerA_esop));
            setOfferB_salary(savedNumber(v.offerB_salary, offerB_salary)); setOfferB_variable(savedNumber(v.offerB_variable, offerB_variable));
            setOfferB_joining(savedNumber(v.offerB_joining, offerB_joining)); setOfferB_esop(savedNumber(v.offerB_esop, offerB_esop));
        } else {
            const cur = savedNumber(v.currentSalary, currentSalary);
            setCurrentSalary(cur);
            if (m === 'findHike') setNewSalaryInput(savedNumber(v.newSalaryInput, cur * (1 + savedNumber(v.hikePct, 0) / 100)));
            else setHikePct(savedNumber(v.hikePct, hikePct));
            if (typeof v.inflation === 'number') setInflation(v.inflation);
        }
        if (typeof v.period === 'number') setPeriod(v.period);
        if (v.periodUnit === 'months' || v.periodUnit === 'years') setPeriodUnit(v.periodUnit);
    });

    // The results stored with an entry: a few named figures per mode, each with its label (SAVED_LABELS), so
    // the Saved card names every figure as this screen does (a comparison stores both offers).
    const savedResults = useMemo<Record<string, number | undefined>>(() => (
        mode === 'ctcBreakdown'
            ? { primary: ctcResult.newCTC, newCTC: ctcResult.newCTC, newFixed: ctcResult.newFixed, estimatedTakeHomeMonthly: ctcResult.estimatedTakeHomeMonthly }
            : mode === 'compare'
                ? { primary: compareResult.a.totalCTC, offerATotalCTC: compareResult.a.totalCTC, offerBTotalCTC: compareResult.b.totalCTC, offerAYear1: compareResult.a.totalYear1, offerBYear1: compareResult.b.totalYear1 }
                : mode === 'findHike'
                    ? { primary: result.hikePctComputed, hikeAmount: result.hikeAmount, newMonthly: result.newMonthly, netTakeHomeIncrease: result.netTakeHomeIncrease }
                    : { primary: result.newSalary, newSalary: result.newSalary, hikeAmount: result.hikeAmount, newMonthly: result.newMonthly, netTakeHomeIncrease: result.netTakeHomeIncrease }
    ), [mode, ctcResult, compareResult, result]);
    // Find Hike % gives a percentage: the Saved and History cards write the headline as one.
    const savedMeta = { calculatorId: 'salary-hike', labels: SAVED_LABELS, ...(mode === 'findHike' ? { primaryFormat: 'pct' as const } : {}) };

    useEffect(() => {
        const timer = setTimeout(() => {
            addHistory({
                id: `SalaryHike-${Date.now()}`,
                ...savedMeta,
                calculatorType: 'Salary Hike Calculator',
                inputValues: savedInputs,
                resultValues: savedResults,
                timestamp: Date.now(),
            });
        }, 1000);
        return () => clearTimeout(timer);
        // savedMeta follows the mode, which is in savedInputs
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedInputs, savedResults, addHistory]);

    useEffect(() => {
        try {
            const recent: string[] = JSON.parse(localStorage.getItem('fincalix_recently_used') || '[]');
            const path = window.location.pathname;
            const updated = [path, ...recent.filter((p) => p !== path)].slice(0, 6);
            safeSetItem('fincalix_recently_used', JSON.stringify(updated));
        } catch { }
    }, []);

    const handleSave = () => {
        const calcId = `SalaryHike-Save-${Date.now()}`;
        addSaved({
            id: calcId,
            ...savedMeta,
            calculatorType: 'Salary Hike Calculator',
            inputValues: savedInputs,
            resultValues: savedResults,
            timestamp: Date.now(),
        });
        setIsSaved(true);
        setLastSavedId(calcId);
    };

    const handleRemove = () => {
        // The save made just now, or an earlier save with exactly these inputs (the screen then also shows "Saved").
        const id = lastSavedId ?? savedCalculations.find((s) =>
            (s.calculatorId === 'salary-hike' || s.calculatorType === 'Salary Hike Calculator') && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs))?.id;
        if (id) {
            removeSaved(id);
            setLastSavedId(null);
            setIsSaved(false);
        }
    };

    const isAlreadySaved = useMemo(() => savedCalculations.some((s) =>
        (s.calculatorId === 'salary-hike' || s.calculatorType === 'Salary Hike Calculator') && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);

    const modeOptions: { key: 'findHike' | 'findSalary' | 'ctcBreakdown' | 'compare'; label: string }[] = [
        { key: 'findSalary', label: t('sh.findNewSalary') },
        { key: 'findHike', label: t('sh.findHikePct') },
        { key: 'ctcBreakdown', label: t('sh.ctcBreakdown') },
        { key: 'compare', label: t('sh.compareOffers') },
    ];

    return (
        <div className="min-h-dvh bg-white dark:bg-background animate-fade-in">
            {/* Header */}
            <div className="sticky top-0 z-10 bg-white dark:bg-background px-4 pt-14 pb-3 border-b border-slate-200 dark:border-border">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border">
                            <ArrowLeft size={18} className="text-muted-foreground dark:text-muted-foreground" />
                        </button>
                        <div>
                            <h1 className="text-lg font-bold text-slate-900 dark:text-foreground">{t('sh.title')}</h1>
                            <p className="text-muted-foreground text-xs">{t('sh.subtitle')}</p>
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <button onClick={() => setShowInfo(true)} aria-label={t('sh.aboutCalculator')} className="p-2 rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border">
                            <Info size={16} className="text-muted-foreground" />
                        </button>
                        <button
                            aria-label={t('common.share')}
                            className="p-2 rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border"
                            onClick={() => nativeShare(t('sh.title'), t('sh.shareText', { hikePct: result.hikePctComputed.toFixed(1), newSalary: formatINR(result.newSalary) }))}
                        >
                            <Share2 size={16} className="text-muted-foreground" />
                        </button>
                    </div>
                </div>
            </div>

            <div className="px-4 pb-32 pt-4">
                {/* Mode Selector — 4 modes */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-card border border-slate-200 dark:border-border mb-4 mt-2">
                    <p className="text-muted-foreground dark:text-muted-foreground text-xs font-semibold mb-3 uppercase tracking-wider">{t('sh.calculatorMode')}</p>
                    <div className="grid grid-cols-2 gap-2">
                        {modeOptions.map(opt => (
                            <label
                                key={opt.key}
                                className={`flex items-center gap-2 p-2.5 rounded-xl cursor-pointer transition-all border ${mode === opt.key ? 'bg-brand-green/10 border-brand-green/30 dark:bg-brand-green/5' : 'bg-white dark:bg-card border-slate-200 dark:border-border'}`}
                                onClick={() => { setMode(opt.key); setIsSaved(false); }}
                            >
                                <div className={`w-4 h-4 rounded-full border-2 flex-shrink-0 flex items-center justify-center ${mode === opt.key ? 'border-brand-green' : 'border-slate-300 dark:border-slate-600'}`}>
                                    {mode === opt.key && <div className="w-2 h-2 rounded-full bg-brand-green" />}
                                </div>
                                <span className={`text-[11px] font-medium leading-tight ${mode === opt.key ? 'text-slate-900 dark:text-foreground' : 'text-muted-foreground'}`}>{opt.label}</span>
                            </label>
                        ))}
                    </div>
                </div>

                {/* ── MODES 1 & 2 ── */}
                {(mode === 'findSalary' || mode === 'findHike') && (
                    <>
                        <div className="space-y-3 mb-5">
                            <NumberInput
                                label={t('sh.currentAnnualSalary')}
                                value={currentSalary}
                                onChange={setCurrentSalary}
                                min={1000}
                                max={100000000}
                                prefix="₹"
                                helperText={t('sh.salaryRange')}
                            />

                            {mode === 'findHike' ? (
                                <NumberInput
                                    label={t('sh.newSalary')}
                                    value={newSalaryInput}
                                    onChange={setNewSalaryInput}
                                    min={1000}
                                    max={100000000}
                                    prefix="₹"
                                    helperText={t('sh.salaryRange')}
                                />
                            ) : (
                                <NumberInput
                                    label={t('sh.expectedHikePct')}
                                    value={hikePct}
                                    onChange={setHikePct}
                                    min={0}
                                    max={200}
                                    suffix="%"
                                    step={0.5}
                                    helperText={t('sh.hikePctRange')}
                                />
                            )}

                            <div>
                                <div className="flex rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border p-1 mb-2">
                                    {(['months', 'years'] as const).map((u) => (
                                        <button
                                            key={u}
                                            onClick={() => {
                                                if (u === 'years' && periodUnit === 'months') setPeriod(Math.round(period / 12) || 1);
                                                if (u === 'months' && periodUnit === 'years') setPeriod(period * 12);
                                                setPeriodUnit(u);
                                            }}
                                            className={`flex-1 py-2 rounded-lg text-xs font-medium transition-all capitalize ${periodUnit === u ? 'bg-brand-green text-white' : 'text-muted-foreground'}`}
                                        >
                                            {u === 'months' ? t('sh.months') : t('sh.years')}
                                        </button>
                                    ))}
                                </div>
                                <NumberInput
                                    label={t('sh.projectionPeriod')}
                                    value={period}
                                    onChange={setPeriod}
                                    min={1}
                                    max={periodUnit === 'months' ? 120 : 10}
                                    suffix={periodUnit === 'months' ? ` ${t('sh.months')}` : ` ${t('sh.years')}`}
                                    helperText={periodUnit === 'months' ? t('sh.monthsRange') : t('sh.yearsRange')}
                                />
                            </div>
                        </div>

                        {/* Result Card */}
                        <motion.div layout className="p-5 rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border mb-4 shadow-sm">
                            <div className="text-center mb-4">
                                {mode === 'findHike' ? (
                                    <>
                                        <p className="text-muted-foreground text-sm mb-1">{t('sh.hikePercentage')}</p>
                                        <motion.p key={result.hikePctComputed} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-3xl font-bold text-brand-green">
                                            {result.hikePctComputed.toFixed(2)}%
                                        </motion.p>
                                        <p className="text-brand-blue text-sm font-medium mt-1">{t('sh.hike')}: {formatINR(result.hikeMonthly)}/{t('sh.mo')} · {formatINR(result.hikeAmount)}/{t('sh.yr')}</p>
                                    </>
                                ) : (
                                    <>
                                        <p className="text-muted-foreground text-sm mb-1">{t('sh.salaryAfterHike')}</p>
                                        <motion.p key={result.newSalary} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-3xl font-bold text-brand-green">
                                            {formatINR(result.newSalary)}
                                        </motion.p>
                                        <p className="text-brand-blue text-sm font-medium mt-1">{t('sh.annualIncrease')}: {formatINR(result.annualIncrease)}</p>
                                    </>
                                )}
                            </div>

                            <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-border">
                                <div className="flex items-center justify-between">
                                    <span className="text-muted-foreground text-xs">{t('sh.currentAnnualSalary')}</span>
                                    <span className="font-semibold text-sm text-slate-900 dark:text-foreground">{formatINR(result.currentAnnual)}</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-muted-foreground text-xs">{t('sh.currentMonthlySalary')}</span>
                                    <span className="font-semibold text-sm text-slate-600 dark:text-slate-300">{formatINR(result.currentMonthly)}</span>
                                </div>
                                {mode === 'findHike' && (
                                    <div className="flex items-center justify-between">
                                        <span className="text-muted-foreground text-xs">{t('sh.newAnnualSalary')}</span>
                                        <span className="font-semibold text-sm text-brand-blue">{formatINR(newSalaryInput)}</span>
                                    </div>
                                )}
                                <div className="flex items-center justify-between">
                                    <span className="text-muted-foreground text-xs">{t('sh.hikePercentage')}</span>
                                    <span className="font-semibold text-sm text-brand-green">{result.hikePctComputed.toFixed(2)}%</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-muted-foreground text-xs">{t('sh.hikeAmountAnnual')}</span>
                                    <span className="font-semibold text-sm text-brand-green">{formatINR(result.hikeAmount)}</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-muted-foreground text-xs">{t('sh.hikeAmountMonthly')}</span>
                                    <span className="font-semibold text-sm text-brand-green">{formatINR(result.hikeMonthly)}</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-muted-foreground text-xs">{t('sh.newAnnualSalary')}</span>
                                    <span className="font-semibold text-sm text-brand-blue">{formatINR(result.newAnnual)}</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-muted-foreground text-xs">{t('sh.newMonthlySalary')}</span>
                                    <span className="font-semibold text-sm text-brand-blue">{formatINR(result.newMonthly)}</span>
                                </div>
                            </div>
                        </motion.div>

                        {/* Projection over the period asked for above: the same hike once a year. */}
                        <div className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border mb-4 overflow-hidden">
                            <div className="px-4 py-3 border-b border-slate-100 dark:border-border">
                                <p className="text-sm font-bold text-slate-900 dark:text-foreground">{t('sh.salaryProjectionTitle')}</p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">{t('sh.salaryProjectionNote', { pct: result.hikePctComputed.toFixed(2) })}</p>
                            </div>
                            {result.yearRows.length > 0 && (
                                <div className="px-4 pt-3 flex items-center justify-between gap-3">
                                    <span className="text-muted-foreground text-xs">{t('sh.salaryInYear', { n: result.yearRows[result.yearRows.length - 1].year })}</span>
                                    <span className="font-bold text-sm text-brand-blue">{formatINR(result.yearRows[result.yearRows.length - 1].annual)}</span>
                                </div>
                            )}
                            {result.yearRows.length > 0 && (
                                <div className="px-4 pb-3 pt-2 flex items-center justify-between gap-3 border-b border-slate-100 dark:border-border">
                                    <span className="text-muted-foreground text-xs">{t('sh.totalEarnedPeriod')}</span>
                                    <span className="font-bold text-sm text-slate-900 dark:text-foreground">{formatINR(result.yearRows[result.yearRows.length - 1].earned)}</span>
                                </div>
                            )}
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                    <thead>
                                        <tr className="bg-slate-50 dark:bg-slate-800/50">
                                            {[t('sh.year'), t('sh.annualSalaryCol'), t('sh.earnedSoFar')].map((h, idx) => (
                                                <th key={h} className={`px-3 py-2 ${idx === 0 ? 'text-left' : 'text-right'} text-muted-foreground font-semibold`}>{h}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {result.yearRows.map((row) => (
                                            <tr key={row.year} className="border-t border-slate-50 dark:border-slate-800">
                                                <td className="px-3 py-2 font-semibold text-slate-700 dark:text-foreground">{t('sh.yr')} {row.year}{row.months < 12 ? ` (${row.months} ${t('sh.months')})` : ''}</td>
                                                <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-300">{formatINR(row.annual)}</td>
                                                <td className="px-3 py-2 text-right text-slate-700 dark:text-foreground font-medium">{formatINR(row.earned)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Real Hike vs Inflation */}
                        <div className={`rounded-2xl border mb-4 p-4 ${result.beatsInflation ? 'bg-brand-green/5 border-brand-green/20' : 'bg-amber-500/5 border-amber-500/20'}`}>
                            <div className="flex items-center gap-2 mb-2">
                                <TrendingUp size={15} className={result.beatsInflation ? 'text-brand-green' : 'text-amber-500'} />
                                <p className="text-xs font-bold text-slate-700 dark:text-foreground">{t('sh.realHikeVsInflation')}</p>
                            </div>
                            <div className="mb-3">
                                <NumberInput
                                    label={t('sh.inflationCpiAsOf', { date: inflationMonth })}
                                    value={inflation}
                                    onChange={setInflation}
                                    min={-5}
                                    max={30}
                                    suffix="%"
                                    step={0.1}
                                    helperText={t('sh.inflationSource')}
                                />
                            </div>
                            <div className="grid grid-cols-3 gap-2 mb-2">
                                <div className="text-center">
                                    <p className="text-[10px] text-muted-foreground">{t('sh.nominalHike')}</p>
                                    <p className="font-bold text-sm text-slate-800 dark:text-foreground">{result.hikePctComputed.toFixed(1)}%</p>
                                </div>
                                <div className="text-center">
                                    <p className="text-[10px] text-muted-foreground">{t('sh.inflation')}</p>
                                    <p className="font-bold text-sm text-amber-500">{inflation}%</p>
                                </div>
                                <div className="text-center">
                                    <p className="text-[10px] text-muted-foreground">{t('sh.realHike')}</p>
                                    <p className={`font-bold text-sm ${result.realHikePct > 0 ? 'text-brand-green' : 'text-red-400'}`}>{result.realHikePct.toFixed(2)}%</p>
                                </div>
                            </div>
                            <p className="text-[10px] text-muted-foreground">
                                {result.beatsInflation
                                    ? `✓ ${t('sh.hikeBeatsInflation', { diff: (result.hikePctComputed - inflation).toFixed(1) })}`
                                    : `⚠ ${t('sh.hikeBelowInflation', { inflation })}`}
                            </p>
                        </div>

                        {/* Tax Impact */}
                        {result.additionalTax > 0 && (
                            <div className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border mb-4 p-4">
                                <p className="text-xs font-bold text-slate-700 dark:text-foreground mb-3">{t('sh.taxImpactOfHike')}</p>
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-muted-foreground text-xs">{t('sh.grossHikeAmount')}</span>
                                        <span className="font-semibold text-sm text-brand-green">{formatINR(result.hikeAmount)}</span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-muted-foreground text-xs">{t('sh.additionalTaxOnHike')}</span>
                                        <span className="font-semibold text-sm text-red-400">-{formatINR(result.additionalTax)}</span>
                                    </div>
                                    <div className="flex items-center justify-between border-t border-slate-100 dark:border-border pt-2">
                                        <span className="text-slate-700 dark:text-foreground text-xs font-bold">{t('sh.netTakeHomeIncrease')}</span>
                                        <span className="font-bold text-sm text-brand-green">{formatINR(result.netTakeHomeIncrease)}</span>
                                    </div>
                                </div>
                                <p className="text-[10px] text-muted-foreground mt-2 italic">{t('sh.taxDisclaimer')}</p>
                            </div>
                        )}
                    </>
                )}

                {/* ── MODE 3: Full CTC Breakdown ── */}
                {mode === 'ctcBreakdown' && (
                    <>
                        <div className="space-y-3 mb-5">
                            <NumberInput
                                label={t('sh.currentTotalCTC')}
                                value={ctcAmount}
                                onChange={setCtcAmount}
                                min={100000}
                                max={100000000}
                                prefix="₹"
                                helperText={t('sh.ctcHelper')}
                            />
                            <NumberInput
                                label={t('sh.variablePayComponent')}
                                value={variablePct}
                                onChange={setVariablePct}
                                min={0}
                                max={50}
                                suffix="%"
                                step={1}
                                helperText={t('sh.variablePayHelper')}
                            />
                            <NumberInput
                                label={t('sh.achievementVsTarget')}
                                value={achievementPct}
                                onChange={setAchievementPct}
                                min={0}
                                max={150}
                                suffix="%"
                                step={5}
                                helperText={t('sh.achievementHelper')}
                            />
                            <NumberInput
                                label={t('sh.hikePctOnFixed')}
                                value={fixedHikePct}
                                onChange={setFixedHikePct}
                                min={0}
                                max={100}
                                suffix="%"
                                step={0.5}
                                helperText={t('sh.hikePctOnFixedHelper')}
                            />
                            <div className="flex items-center gap-3 px-1">
                                <input
                                    type="checkbox"
                                    id="customVarHike"
                                    checked={useCustomVariableHike}
                                    onChange={e => setUseCustomVariableHike(e.target.checked)}
                                    className="w-4 h-4 accent-brand-green"
                                />
                                <label htmlFor="customVarHike" className="text-xs text-muted-foreground cursor-pointer">
                                    {t('sh.customVariableHikeLabel')}
                                </label>
                            </div>
                            {useCustomVariableHike && (
                                <NumberInput
                                    label={t('sh.hikePctOnVariable')}
                                    value={variableHikePct}
                                    onChange={setVariableHikePct}
                                    min={0}
                                    max={100}
                                    suffix="%"
                                    step={0.5}
                                    helperText={t('sh.hikePctOnVariableHelper')}
                                />
                            )}
                            <div>
                                <div className="flex rounded-xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-border p-1 mb-2">
                                    {(['months', 'years'] as const).map((u) => (
                                        <button key={u}
                                            onClick={() => {
                                                if (u === 'years' && periodUnit === 'months') setPeriod(Math.round(period / 12) || 1);
                                                if (u === 'months' && periodUnit === 'years') setPeriod(period * 12);
                                                setPeriodUnit(u);
                                            }}
                                            className={`flex-1 py-2 rounded-lg text-xs font-medium transition-all capitalize ${periodUnit === u ? 'bg-brand-green text-white' : 'text-muted-foreground'}`}
                                        >{u === 'months' ? t('sh.months') : t('sh.years')}</button>
                                    ))}
                                </div>
                                <NumberInput
                                    label={t('sh.projectionPeriod')}
                                    value={period}
                                    onChange={setPeriod}
                                    min={1}
                                    max={periodUnit === 'months' ? 120 : 10}
                                    suffix={periodUnit === 'months' ? ` ${t('sh.months')}` : ` ${t('sh.years')}`}
                                    helperText={periodUnit === 'months' ? t('sh.monthsRange') : t('sh.yearsRange')}
                                />
                            </div>
                        </div>

                        <motion.div layout className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border mb-4 shadow-sm overflow-hidden">
                            <div className="p-5 text-center border-b border-slate-100 dark:border-border">
                                <p className="text-muted-foreground text-sm mb-1">{t('sh.newTotalCTC')}</p>
                                <motion.p key={ctcResult.newCTC} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-3xl font-bold text-brand-green">
                                    {formatINR(ctcResult.newCTC)}
                                </motion.p>
                                <p className="text-brand-blue text-sm font-medium mt-1">{t('sh.estTakeHome')}: {formatINR(ctcResult.estimatedTakeHomeMonthly)}/{t('sh.month')}</p>
                                <p className="text-muted-foreground text-xs mt-0.5">{t('sh.inHand')} ≈ {ctcResult.inHandPct.toFixed(1)}% {t('sh.ofNewCTC')}</p>
                            </div>

                            <div className="px-5 pt-4 pb-3 border-b border-slate-100 dark:border-border">
                                <p className="text-xs font-bold text-slate-500 dark:text-muted-foreground uppercase tracking-wider mb-2.5">{t('sh.fixedPay')}</p>
                                <div className="space-y-2">
                                    {[
                                        { label: t('sh.currentFixedPayAnnual'), val: ctcResult.currentFixed, color: 'text-slate-900 dark:text-foreground' },
                                        { label: t('sh.currentFixedPayMonthly'), val: ctcResult.currentFixed / 12, color: 'text-slate-600 dark:text-slate-300' },
                                        { label: t('sh.newFixedPayAnnual'), val: ctcResult.newFixed, color: 'text-brand-green' },
                                        { label: t('sh.newFixedPayMonthly'), val: ctcResult.newFixed / 12, color: 'text-brand-green' },
                                        { label: t('sh.fixedPayHikeAnnual'), val: ctcResult.fixedHikeAmount, color: 'text-brand-blue' },
                                    ].map(r => (
                                        <div key={r.label} className="flex items-center justify-between">
                                            <span className="text-muted-foreground text-xs">{r.label}</span>
                                            <span className={`font-semibold text-sm ${r.color}`}>{formatINR(r.val)}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="px-5 pt-4 pb-3 border-b border-slate-100 dark:border-border">
                                <p className="text-xs font-bold text-slate-500 dark:text-muted-foreground uppercase tracking-wider mb-2.5">{t('sh.variablePay')}</p>
                                <div className="space-y-2">
                                    {[
                                        { label: t('sh.currentVariableTarget'), val: ctcResult.currentVariableTarget, color: 'text-slate-900 dark:text-foreground' },
                                        { label: `${t('sh.actualPayout')} (${achievementPct}% ${t('sh.achievement')})`, val: ctcResult.currentVariableActual, color: 'text-brand-blue' },
                                        { label: t('sh.newVariableTarget'), val: ctcResult.newVariableTarget, color: 'text-brand-green' },
                                        { label: `${t('sh.newPayout')} (${achievementPct}% ${t('sh.achievement')})`, val: ctcResult.newVariableActual, color: 'text-brand-green' },
                                    ].map(r => (
                                        <div key={r.label} className="flex items-center justify-between">
                                            <span className="text-muted-foreground text-xs">{r.label}</span>
                                            <span className={`font-semibold text-sm ${r.color}`}>{formatINR(r.val)}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="px-5 pt-4 pb-3 border-b border-slate-100 dark:border-border">
                                <p className="text-xs font-bold text-slate-500 dark:text-muted-foreground uppercase tracking-wider mb-2.5">{t('sh.estimatedTakeHomeNewFixed')}</p>
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-muted-foreground text-xs">{t('sh.basic50PctNewFixed')}</span>
                                        <span className="font-semibold text-sm text-slate-900 dark:text-foreground">{formatINR(ctcResult.basic)}</span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-muted-foreground text-xs">{t('sh.pfDeduction')}</span>
                                        <span className="font-semibold text-sm text-red-400">-{formatINR(ctcResult.pfAnnual)}/{t('sh.yr')}</span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-muted-foreground text-xs">{t('sh.professionalTax')}</span>
                                        <span className="font-semibold text-sm text-red-400">-{formatINR(ctcResult.profTaxAnnual)}/{t('sh.yr')}</span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-muted-foreground text-xs">{t('sh.incomeTaxNewRegime')}</span>
                                        <span className="font-semibold text-sm text-red-400">-{formatINR(ctcResult.taxOnFixed)}/{t('sh.yr')}</span>
                                    </div>
                                    <div className="flex items-center justify-between border-t border-slate-100 dark:border-border pt-2 mt-1">
                                        <span className="text-slate-700 dark:text-foreground text-xs font-bold">{t('sh.estTakeHomeAnnual')}</span>
                                        <span className="font-bold text-sm text-brand-green">{formatINR(ctcResult.estimatedTakeHomeAnnual)}</span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-700 dark:text-foreground text-xs font-bold">{t('sh.estTakeHomeMonthly')}</span>
                                        <span className="font-bold text-sm text-brand-green">{formatINR(ctcResult.estimatedTakeHomeMonthly)}</span>
                                    </div>
                                </div>
                                <p className="text-[10px] text-muted-foreground mt-2" data-split-assumption>{t('sh.splitAssumption')}</p>
                                <p className="text-[10px] text-muted-foreground mt-1 italic">{t('sh.takeHomeDisclaimer')}</p>
                            </div>

                            <div className="px-5 pt-4 pb-4">
                                <p className="text-xs font-bold text-slate-500 dark:text-muted-foreground uppercase tracking-wider mb-2.5">{t('sh.variablePayAchievementScenarios')}</p>
                                <div className="p-3 rounded-xl bg-brand-blue/5 border border-brand-blue/15 text-xs text-muted-foreground leading-relaxed mb-3">
                                    {t('sh.newVarPayTargetIs')} <span className="font-semibold text-slate-800 dark:text-foreground">{formatINR(ctcResult.newVariableTarget)}/{t('sh.yearUnit')}</span>.{' '}
                                    {t('sh.at')} <span className="text-amber-500 font-semibold">80%</span> {t('sh.youReceive')} <span className="font-semibold text-slate-800 dark:text-foreground">{formatINR(ctcResult.varAt80)}</span>.{' '}
                                    {t('sh.at')} <span className="text-brand-green font-semibold">100%</span> {t('sh.youReceive')} <span className="font-semibold text-slate-800 dark:text-foreground">{formatINR(ctcResult.varAt100)}</span>.{' '}
                                    {t('sh.at')} <span className="text-brand-blue font-semibold">{t('sh.stretchPct', { pct: '120' })}</span> {t('sh.youReceive')} <span className="font-semibold text-slate-800 dark:text-foreground">{formatINR(ctcResult.varAt120)}</span>.
                                </div>
                                <div className="grid grid-cols-3 gap-2">
                                    {[
                                        { label: '80%', val: ctcResult.varAt80, color: 'text-amber-500', bg: 'bg-amber-500/8' },
                                        { label: '100%', val: ctcResult.varAt100, color: 'text-brand-green', bg: 'bg-brand-green/8' },
                                        { label: '120%', val: ctcResult.varAt120, color: 'text-brand-blue', bg: 'bg-brand-blue/8' },
                                    ].map(s => (
                                        <div key={s.label} className={`${s.bg} rounded-xl p-2.5 text-center`}>
                                            <p className={`text-[10px] font-semibold ${s.color}`}>{s.label} {t('sh.achievement')}</p>
                                            <p className="text-slate-800 dark:text-foreground font-bold text-xs mt-0.5">{formatINR(s.val)}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </motion.div>

                        <div className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border mb-4 overflow-hidden">
                            <div className="px-4 py-3 border-b border-slate-100 dark:border-border">
                                <p className="text-sm font-bold text-slate-900 dark:text-foreground">{t('sh.yearWiseCTCProjection')}</p>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                    <thead>
                                        <tr className="bg-slate-50 dark:bg-slate-800/50">
                                            {[t('sh.year'), t('sh.fixedPay'), t('sh.varTarget'), t('sh.varPayout'), t('sh.totalCTC')].map((h, idx) => (
                                                <th key={h} className={`px-3 py-2 ${idx === 0 ? 'text-left' : 'text-right'} text-muted-foreground font-semibold whitespace-nowrap`}>{h}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {ctcResult.ctcProjection.map((row, i) => (
                                            <tr key={row.year} className={`border-t border-slate-50 dark:border-slate-800 ${i === 0 ? 'bg-slate-50/50 dark:bg-slate-800/20' : ''}`}>
                                                <td className="px-3 py-2.5 font-semibold text-slate-700 dark:text-foreground">{t('sh.yr')} {row.year}</td>
                                                <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">{formatINR(row.fixed)}</td>
                                                <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">{formatINR(row.variableTarget)}</td>
                                                <td className="px-3 py-2.5 text-right text-brand-blue font-medium">{formatINR(row.variablePayout)}</td>
                                                <td className="px-3 py-2.5 text-right text-brand-green font-bold">{formatINR(row.totalCTC)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </>
                )}

                {/* ── MODE 4: Compare Offers ── */}
                {mode === 'compare' && (
                    <>
                        <div className="grid grid-cols-2 gap-3 mb-4">
                            {/* Offer A */}
                            <div className="rounded-2xl bg-white dark:bg-card border-2 border-brand-green/40 p-3 space-y-3">
                                <p className="text-xs font-bold text-brand-green uppercase tracking-wider text-center">{t('sh.offerA')}</p>
                                <NumberInput label={t('sh.fixedCTC')} value={offerA_salary} onChange={setOfferA_salary} min={100000} max={100000000} prefix="₹" />
                                <NumberInput label={t('sh.variablePct')} value={offerA_variable} onChange={setOfferA_variable} min={0} max={100} suffix="%" step={1} />
                                <NumberInput label={t('sh.joiningBonus')} value={offerA_joining} onChange={setOfferA_joining} min={0} max={10000000} prefix="₹" />
                                <NumberInput label={t('sh.esopValue')} value={offerA_esop} onChange={setOfferA_esop} min={0} max={100000000} prefix="₹" />
                            </div>
                            {/* Offer B */}
                            <div className="rounded-2xl bg-white dark:bg-card border-2 border-brand-blue/40 p-3 space-y-3">
                                <p className="text-xs font-bold text-brand-blue uppercase tracking-wider text-center">{t('sh.offerB')}</p>
                                <NumberInput label={t('sh.fixedCTC')} value={offerB_salary} onChange={setOfferB_salary} min={100000} max={100000000} prefix="₹" />
                                <NumberInput label={t('sh.variablePct')} value={offerB_variable} onChange={setOfferB_variable} min={0} max={100} suffix="%" step={1} />
                                <NumberInput label={t('sh.joiningBonus')} value={offerB_joining} onChange={setOfferB_joining} min={0} max={10000000} prefix="₹" />
                                <NumberInput label={t('sh.esopValue')} value={offerB_esop} onChange={setOfferB_esop} min={0} max={100000000} prefix="₹" />
                            </div>
                        </div>

                        {/* Comparison Results */}
                        <div className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border mb-4 overflow-hidden">
                            <div className="px-4 py-3 border-b border-slate-100 dark:border-border">
                                <p className="text-sm font-bold text-slate-900 dark:text-foreground">{t('sh.sideBySideComparison')}</p>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                    <thead>
                                        <tr className="bg-slate-50 dark:bg-slate-800/50">
                                            <th className="px-3 py-2 text-left text-muted-foreground font-semibold">{t('sh.metric')}</th>
                                            <th className="px-3 py-2 text-right text-brand-green font-semibold">{t('sh.offerA')}</th>
                                            <th className="px-3 py-2 text-right text-brand-blue font-semibold">{t('sh.offerB')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {[
                                            { label: t('sh.fixedCTCAnnual'), a: compareResult.a.fixed, b: compareResult.b.fixed },
                                            { label: t('sh.varTarget'), a: compareResult.a.varTarget, b: compareResult.b.varTarget },
                                            { label: t('sh.totalCTC'), a: compareResult.a.totalCTC, b: compareResult.b.totalCTC, bold: true },
                                            { label: t('sh.estTakeHomePerMo'), a: compareResult.a.takeHomeMonthly, b: compareResult.b.takeHomeMonthly },
                                            { label: t('sh.joiningBonus'), a: compareResult.a.joining, b: compareResult.b.joining },
                                            { label: t('sh.totalYear1Value'), a: compareResult.a.totalYear1, b: compareResult.b.totalYear1, bold: true },
                                            // ESOPs are shown for reference only: not cash, not in any total or verdict.
                                            { label: t('sh.esopRow'), a: compareResult.a.esop, b: compareResult.b.esop, noWinner: true },
                                        ].map((row: { label: string; a: number; b: number; bold?: boolean; noWinner?: boolean }) => {
                                            const aWins = row.noWinner ? false : row.a >= row.b;
                                            return (
                                                <tr key={row.label} className="border-t border-slate-50 dark:border-slate-800">
                                                    <td className={`px-3 py-2.5 text-muted-foreground ${row.bold ? 'font-bold text-slate-700 dark:text-foreground' : ''}`}>{row.label}</td>
                                                    <td className={`px-3 py-2.5 text-right font-${row.bold ? 'bold' : 'semibold'} ${aWins ? 'text-brand-green' : 'text-slate-500 dark:text-slate-400'}`}>
                                                        {formatINR(row.a)}{aWins && row.a !== row.b ? ' ✓' : ''}
                                                    </td>
                                                    <td className={`px-3 py-2.5 text-right font-${row.bold ? 'bold' : 'semibold'} ${!aWins && !row.noWinner ? 'text-brand-blue' : 'text-slate-500 dark:text-slate-400'}`}>
                                                        {formatINR(row.b)}{!aWins && !row.noWinner && row.a !== row.b ? ' ✓' : ''}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Verdict */}
                        <div className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border mb-4 p-4">
                            <p className="text-xs font-bold text-slate-700 dark:text-foreground mb-3 uppercase tracking-wider">{t('sh.verdict')}</p>
                            <div className="space-y-2">
                                {[
                                    { label: t('sh.higherCTC'), winner: compareResult.betterCTC, color: compareResult.betterCTC === 'A' ? 'text-brand-green' : 'text-brand-blue' },
                                    { label: t('sh.higherTakeHome'), winner: compareResult.betterTakeHome, color: compareResult.betterTakeHome === 'A' ? 'text-brand-green' : 'text-brand-blue' },
                                    { label: t('sh.betterYear1'), winner: compareResult.betterYear1, color: compareResult.betterYear1 === 'A' ? 'text-brand-green' : 'text-brand-blue' },
                                ].map(v => (
                                    <div key={v.label} className="flex items-center justify-between">
                                        <span className="text-muted-foreground text-xs">{v.label}</span>
                                        <span className={`font-bold text-sm ${v.color}`}>{t('sh.offer')} {v.winner} ✓</span>
                                    </div>
                                ))}
                            </div>
                            <p className="text-[10px] text-muted-foreground mt-3" data-split-assumption>{t('sh.splitAssumption')}</p>
                            <p className="text-[10px] text-muted-foreground mt-1 italic">{t('sh.compareDisclaimer')}</p>
                        </div>
                    </>
                )}

                {/* Action Buttons */}
                {isSaved || isAlreadySaved ? (
                    <div className="flex gap-2 mb-5">
                        <div className="flex-1 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                            <Check size={16} /> {t('sh.saved')}
                        </div>
                        <button onClick={() => setAskRemove(true)} aria-label={t('common.remove')}
                            className="px-4 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-red-500/10 text-red-500 border border-red-500/20 transition-all active:scale-95">
                            <Trash2 size={16} />
                        </button>
                    </div>
                ) : (
                    <motion.button
                        whileTap={{ scale: 0.97 }}
                        onClick={handleSave}
                        className="w-full py-3.5 rounded-2xl font-semibold text-sm mb-5 flex items-center justify-center gap-2 transition-all bg-brand-green text-white"
                    >
                        <Save size={18} /> {t('sh.saveCalculation')}
                    </motion.button>
                )}

                <div className="flex gap-3 mb-5">
                    <button onClick={handleDownloadPDF} className="flex-1 py-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-100 dark:border-indigo-500/20 text-indigo-600 dark:text-indigo-400 font-bold text-sm flex items-center justify-center gap-2 transition-colors active:bg-indigo-100 dark:active:bg-indigo-500/20">
                        📄 {t('sh.exportPDF')}
                    </button>
                    <button onClick={handleDownloadExcel} className="flex-1 py-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-100 dark:border-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold text-sm flex items-center justify-center gap-2 transition-colors active:bg-emerald-100 dark:active:bg-emerald-500/20">
                        📊 {t('sh.exportExcel')}
                    </button>
                </div>

                <div className="flex items-start gap-2 p-3 rounded-xl bg-blue-50 dark:bg-brand-blue/5 border border-blue-100 dark:border-brand-blue/15">
                    <p className="text-muted-foreground dark:text-muted-foreground text-[10px] leading-relaxed italic">
                        📐 {t('sh.projectionDisclaimer')}
                    </p>
                </div>

                <CalculatorInfoModal isOpen={showInfo} onClose={() => setShowInfo(false)} calculatorTitle={t('sh.title')} />
                {/* The bin removes a saved calculation: it asks first, Cancel keeps it. */}
                <RemoveSavedSheet open={askRemove} name={t('sh.title')} onConfirm={() => { setAskRemove(false); handleRemove(); }} onCancel={() => setAskRemove(false)} />

                <div className="mt-8">
                    <DisclaimerComponent module="general" />
                </div>
            </div>
        </div>
    );
}
