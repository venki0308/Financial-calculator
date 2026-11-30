import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Download, ChevronDown, ChevronUp, Lightbulb, Shield, Zap, Info, Save, Check, Trash2, Share2, AlertTriangle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppColors } from '../theme/useAppColors';
import NumberInput from '../components/NumberInput';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { calculateReducingEMI, formatINR } from '../utils/calculations';
import { exportToPDF, exportToExcel, emiMonthLabel, emiYearRange, type ExportConfig } from '../utils/exportReport';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { nativeShare } from '../utils/nativeShare';
import { saveLoanTracker, myLoansRoute } from '../utils/trackerSave';
import { todayStr } from '../utils/dateUtils';
import { VEHICLE_TYPES, VEHICLE_SEGMENTS, EV_SUBSIDY, RUNNING_COSTS, ONROAD_DEFAULTS, type VehicleType } from '../data/twoWheelerData';
import { formatDateUI } from '../utils/uiLocale';
import CibilAdvisoryCard from '../components/CibilAdvisoryCard';
import CibilBadge from '../components/CibilBadge';
import { useCibil } from '../context/CibilContext';
import LoanTrackerCard from '../components/LoanTrackerCard';
import { TrackerFullSection, scrollToId } from '../components/TrackerStartCard';
import { useLoanPrefill } from '../hooks/useLoanPrefill';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';
import LiveLoanStatus from '../components/LiveLoanStatus';
import { calculateLiveLoanStatus, type LoanProfile } from '../utils/loanStatusEngine';
import SaveNameDialog from '../components/SaveNameDialog';

export default function TwoWheelerLoanCalculator() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const c = useAppColors();
    // Affordability status (green / yellow / red) as a colour that is readable in this theme.
    const statusTone = (status: string) => status === 'red' ? c.danger : status === 'yellow' ? c.warning : c.success;
    useTrackCalculator();
    const { addHistory, addSaved, removeSaved, savedCalculations } = useCalculatorStore();
    const { profile: cibilProfile } = useCibil();


    // ── State ──
    // A saved loan opened from My Loans (or Back from it): ?loan=<id> fills the same values in.
    // The loan amount here is worked out from the vehicle price and the down payment, so the card saves
    // those inputs with the loan (calcInputs). An older save without them opens with the loan amount as
    // the price and nothing else added, which gives the same loan.
    const prefill = useLoanPrefill();
    const pin = prefill?.inputs ?? null;
    const pnum = (k: string, d: number) => (pin && typeof pin[k] === 'number' && Number.isFinite(pin[k] as number) ? (pin[k] as number) : d);
    const pnull = (k: string) => (pin ? (typeof pin[k] === 'number' ? (pin[k] as number) : null) : 0);
    const [vehicleType, setVehicleType] = useState<VehicleType>(pin?.vehicleType === 'electric' ? 'electric' : 'petrol');
    const [segmentIdx, setSegmentIdx] = useState(() => Math.min(VEHICLE_SEGMENTS.length - 1, Math.max(0, Math.round(pnum('segmentIdx', 1)))));
    /** The middle of a segment's price range: the starting price when the user picks that segment. */
    const segmentPrice = (idx: number) => { const s = VEHICLE_SEGMENTS[idx]; return Math.round((s.priceRange[0] + s.priceRange[1]) / 2); };
    // A saved loan or calculation brings its own price; a fresh screen starts at its segment's middle price.
    const [exShowroom, setExShowroom] = useState(() => (prefill ? pnum('exShowroom', prefill.loanAmount) : segmentPrice(segmentIdx)));
    const [batteryKwh, setBatteryKwh] = useState(pnum('batteryKwh', 3));
    // Dealers usually quote an EV's price with the PM E-DRIVE subsidy already taken off; only when the
    // user says it is not is it taken off here. A state subsidy is an amount the user types (default 0):
    // no state gives one fixed figure.
    const [subsidyInPrice, setSubsidyInPrice] = useState(pin ? pin.subsidyInPrice !== false : true);
    const [stateSubsidyAmt, setStateSubsidyAmt] = useState(pnum('stateSubsidy', 0));
    // null = "use the auto estimate"; a number (including 0) is a user override.
    const [rtoCharges, setRtoCharges] = useState<number | null>(prefill ? pnull('rtoCharges') : null);
    const [insuranceAmt, setInsuranceAmt] = useState<number | null>(prefill ? pnull('insuranceAmt') : null);
    const [handlingCharges, setHandlingCharges] = useState(prefill ? pnum('handlingCharges', 0) : ONROAD_DEFAULTS.handlingCharges);
    const [accessories, setAccessories] = useState(pnum('accessories', 0));
    const [downPaymentPct, setDownPaymentPct] = useState(prefill ? pnum('downPaymentPct', 0) : 10);
    // The rate is typed by the user (a saved loan opens with its own rate); nothing fills it in from a score.
    const [rate, setRate] = useState(prefill?.annualRate ?? 11.5);
    const [tenureMonths, setTenureMonths] = useState(prefill?.tenureMonths ?? 36);
    // A lender fee: no starting figure, the user types the fee in their loan offer.
    const [processingFee, setProcessingFee] = useState(0);
    const [monthlyIncome, setMonthlyIncome] = useState(0);
    const [extraEmi, setExtraEmi] = useState(0);
    const [yearlyKm, setYearlyKm] = useState(8000);
    // Running costs: plain starting numbers the user can change to the prices where they live.
    // null = the starting figure for the chosen segment.
    const [petrolPrice, setPetrolPrice] = useState<number>(RUNNING_COSTS.petrolPerLitre);
    const [electricityRate, setElectricityRate] = useState<number>(RUNNING_COSTS.electricityPerUnit);
    const [serviceOverride, setServiceOverride] = useState<number | null>(null);
    const [insuranceOverride, setInsuranceOverride] = useState<number | null>(null);
    const [mileageOverride, setMileageOverride] = useState<number | null>(null);
    const [evKmPerUnit, setEvKmPerUnit] = useState<number>(RUNNING_COSTS.evKmPerUnit);
    const [showAmort, setShowAmort] = useState(false);
    const [showAmortMonthly, setShowAmortMonthly] = useState(false);
    const [showEvGuide, setShowEvGuide] = useState(false);
    const [showPetrolGuide, setShowPetrolGuide] = useState(false);
    const [showRights, setShowRights] = useState(false);
    const [calculated, setCalculated] = useState(!!prefill);
    const [savedLoanId, setSavedLoanId] = useState<string | null>(null);
    const [showNameDialog, setShowNameDialog] = useState(false);

    // Live loan tracker state — empty by default so the widget stays hidden
    // until the user picks an actual disbursement date.
    const [loanStartDate, setLoanStartDate] = useState(prefill?.disbursementDate ?? '');
    const [emiDueDay, setEmiDueDay] = useState(prefill?.emiDueDay ?? 5);

    const segment = VEHICLE_SEGMENTS[segmentIdx];
    const isEV = vehicleType === 'electric';

    // Picking a segment (or a vehicle type) sets that segment's starting price. Done in the tap itself,
    // not in an effect, so reopening a saved item never has its price overwritten.
    const pickSegment = (idx: number) => { setSegmentIdx(idx); setExShowroom(segmentPrice(idx)); };

    // On-road calculations
    const autoRto = Math.round(exShowroom * (isEV ? ONROAD_DEFAULTS.rtoPercentEV : ONROAD_DEFAULTS.rtoPercentPetrol));
    const autoInsurance = Math.round(exShowroom * ONROAD_DEFAULTS.insurancePercent);
    const effectiveRto = rtoCharges ?? autoRto;
    const effectiveInsurance = insuranceAmt ?? autoInsurance;

    // PM E-DRIVE central subsidy — only applies to EVs whose ex-factory price
    // is at or below ₹1.5 lakh (the scheme's eligibility cap; e-2W window
    // extended to 31 Mar 2028 by the Aug 2026 amendment). Premium EVs above the cap get NO central subsidy.
    // Without this guard the calculator was silently granting subsidy on
    // bikes that don't actually qualify, overstating the savings.
    // Also gate on the scheme's expiry date: once past validUntilDate the
    // subsidy is zeroed so the EMI/on-road price agree with the "expired"
    // banner shown below (which previously kept deducting the subsidy).
    const isEvSubsidyEligible = isEV && exShowroom > 0 && exShowroom <= EV_SUBSIDY.priceCapExFactory
        && todayStr() <= EV_SUBSIDY.validUntilDate;
    /** The scheme's amount for this battery; taken off below only when it is not already in the price. */
    const schemeSubsidy = isEvSubsidyEligible
        ? Math.min(batteryKwh * EV_SUBSIDY.ratePerKwh, EV_SUBSIDY.maxPerVehicle)
        : 0;
    const centralSubsidy = subsidyInPrice ? 0 : schemeSubsidy;
    const stateSubsidy = isEV ? Math.max(0, stateSubsidyAmt || 0) : 0;
    const totalSubsidy = centralSubsidy + stateSubsidy;

    const onRoadPrice = exShowroom + effectiveRto + effectiveInsurance + handlingCharges + accessories;
    const effectivePrice = onRoadPrice - totalSubsidy;

    const downPayment = Math.round(effectivePrice * downPaymentPct / 100);
    const loanAmount = Math.max(0, effectivePrice - downPayment);

    // EMI calculation
    const result = useMemo(() => {
        if (loanAmount <= 0 || rate <= 0 || tenureMonths <= 0) return null;
        return calculateReducingEMI(loanAmount, rate, tenureMonths);
    }, [loanAmount, rate, tenureMonths]);

    const emi = result?.emi || 0;
    const totalInterest = result?.totalInterest || 0;
    const totalPayment = result?.totalPayment || 0;
    const ltv = effectivePrice > 0 ? ((loanAmount / effectivePrice) * 100) : 0;

    /**
     * LiveLoanStatus profile — built only when the user has supplied a real
     * disbursement date. Hides the widget by default so first-time users
     * see the calculator results immediately, and reveals the live tracker
     * the moment they pick a date.
     */
    const loanProfile = useMemo<LoanProfile | null>(() => {
        if (!loanStartDate || loanAmount <= 0 || emi <= 0) return null;
        return {
            loanAmount,
            annualRate: rate,
            tenureMonths,
            emiAmount: emi,
            disbursementDate: loanStartDate,
            emiDueDay,
            loanType: 'fixed',
        };
    }, [loanStartDate, emiDueDay, loanAmount, rate, tenureMonths, emi]);
    /** What My Loans needs to open this calculator again with the same loan (the rate and tenure travel with the loan itself). */
    const calcInputs = { vehicleType, segmentIdx, exShowroom, batteryKwh, subsidyInPrice, stateSubsidy: stateSubsidyAmt, rtoCharges, insuranceAmt, handlingCharges, accessories, downPaymentPct };

    // Starting service and insurance figures for the chosen segment (the user can change them).
    const defaultService = isEV ? (RUNNING_COSTS.servicePerYear.electric[segment.id] || 2000) : (RUNNING_COSTS.servicePerYear.petrol[segment.id] || 4500);
    const defaultInsurance = isEV ? (RUNNING_COSTS.insurancePerYear.electric[segment.id] || 3000) : (RUNNING_COSTS.insurancePerYear.petrol[segment.id] || 4000);
    const servicePerYear = serviceOverride ?? defaultService;
    const insurancePerYear = insuranceOverride ?? defaultInsurance;
    // Petrol mileage: the segment's starting figure (50 km a litre for an electric segment's petrol row).
    const petrolMileage = mileageOverride ?? (RUNNING_COSTS.avgMileage[segment.id] || 50);
    const kmPerUnit = evKmPerUnit > 0 ? evKmPerUnit : RUNNING_COSTS.evKmPerUnit;
    const kmPerLitre = petrolMileage > 0 ? petrolMileage : 50;

    // True cost of ownership: everything the owner pays over the loan tenure, the down payment included.
    const tenureYears = tenureMonths / 12;
    const ownershipCost = useMemo(() => {
        let fuelCost = 0;
        if (isEV) {
            fuelCost = (yearlyKm / kmPerUnit) * electricityRate * tenureYears;
            // >= so an exact 6-year tenure also triggers one battery replacement
            // (battery typically degrades to <80% capacity by year 6).
            if (tenureYears >= RUNNING_COSTS.batteryLifeYears) fuelCost += RUNNING_COSTS.batteryReplaceCost;
        } else {
            fuelCost = (yearlyKm / kmPerLitre) * petrolPrice * tenureYears;
        }
        const serviceCost = servicePerYear * tenureYears;
        // The first year's insurance is already in the on-road price (paid through the down payment and
        // the loan), so only the years after the first are added here.
        const insuranceCost = insurancePerYear * Math.max(0, tenureYears - 1);
        return { fuelCost: Math.round(fuelCost), serviceCost: Math.round(serviceCost), insuranceCost: Math.round(insuranceCost), total: Math.round(downPayment + totalPayment + processingFee + fuelCost + serviceCost + insuranceCost) };
    }, [isEV, yearlyKm, tenureYears, totalPayment, processingFee, downPayment, petrolPrice, electricityRate, servicePerYear, insurancePerYear, kmPerUnit, kmPerLitre]);

    // Petrol vs EV comparison — uses the user's actual loan tenure (was hardcoded
    // to 5 years before, which made the comparison meaningless on 2/3/4/5-year
    // loans). EV service & insurance are now segment-aware (using a budget-EV
    // baseline) so a premium electric doesn't get artificially flat costs.
    const comparison = useMemo(() => {
        const yrs = Math.max(1, tenureYears);
        // For petrol-segment users, fall back to mid-commuter for the EV comparison row
        const evSegmentForCompare = (segment.id.startsWith('electric_') ? segment.id : 'electric_budget');
        const petrolFuel = Math.round((yearlyKm / kmPerLitre) * petrolPrice * yrs);
        const evFuel = Math.round((yearlyKm / kmPerUnit) * electricityRate * yrs);
        // The user's own service and insurance figures apply to the vehicle type they chose.
        const petrolService = Math.round((!isEV ? servicePerYear : (RUNNING_COSTS.servicePerYear.petrol[segment.id] || 4500)) * yrs);
        const evService = Math.round((isEV ? servicePerYear : (RUNNING_COSTS.servicePerYear.electric[evSegmentForCompare] || 2000)) * yrs);
        const petrolIns = Math.round((!isEV ? insurancePerYear : (RUNNING_COSTS.insurancePerYear.petrol[segment.id] || 4000)) * yrs);
        const evIns = Math.round((isEV ? insurancePerYear : (RUNNING_COSTS.insurancePerYear.electric[evSegmentForCompare] || 3000)) * yrs);
        const petrolTotal = petrolFuel + petrolService + petrolIns;
        const evTotal = evFuel + evService + evIns;
        return { years: yrs, petrolFuel, evFuel, petrolService, evService, petrolIns, evIns, petrolTotal, evTotal, saving: petrolTotal - evTotal };
    }, [segment, yearlyKm, tenureYears, isEV, petrolPrice, electricityRate, servicePerYear, insurancePerYear, kmPerLitre, kmPerUnit]);

    // Prepayment
    const prepayResult = useMemo(() => {
        if (extraEmi <= 0 || !result) return null;
        const r = rate / 12 / 100;
        let bal = loanAmount, months = 0, totalInt = 0;
        while (bal > 0 && months < tenureMonths) {
            const intPart = bal * r;
            const prinPart = (emi + extraEmi) - intPart;
            if (prinPart <= 0) break;
            bal = Math.max(0, bal - prinPart);
            totalInt += intPart;
            months++;
        }
        // Math.max(0, ...) guards against negative savings if floating-point math
        // ever produces totalInt > totalInterest (shouldn't, but defensive).
        return {
            interestSaved: Math.max(0, Math.round(totalInterest - totalInt)),
            monthsSaved: Math.max(0, tenureMonths - months),
        };
    }, [extraEmi, loanAmount, rate, tenureMonths, emi, totalInterest, result]);

    // Rate sensitivity
    const rateSensitivity = useMemo(() => {
        return [-2, -1, 0, 1, 2].map(delta => {
            const r = Math.max(1, rate + delta);
            const calc = calculateReducingEMI(loanAmount, r, tenureMonths);
            return { rate: r, emi: calc.emi, interest: calc.totalInterest, isCurrent: delta === 0 };
        });
    }, [loanAmount, rate, tenureMonths]);

    // Year-wise amort
    const yearWise = useMemo(() => {
        if (!result?.schedule) return [];
        const byYear: { year: number; principal: number; interest: number; balance: number }[] = [];
        let curYear = 0;
        result.schedule.forEach((row, i) => {
            const yr = Math.floor(i / 12);
            if (!byYear[yr]) byYear[yr] = { year: yr + 1, principal: 0, interest: 0, balance: 0 };
            byYear[yr].principal += row.principal;
            byYear[yr].interest += row.interest;
            byYear[yr].balance = row.closingBalance;
        });
        return byYear;
    }, [result]);

    // EMI affordability
    const affordability = useMemo(() => {
        if (!monthlyIncome || monthlyIncome <= 0) return null;
        const ratio = (emi / monthlyIncome) * 100;
        const maxEmi = monthlyIncome * 0.4;
        let status: 'green' | 'yellow' | 'red' = 'green';
        let msg = t('tw.veryAffordable');
        if (ratio > 40) { status = 'red'; msg = t('tw.highBurden'); }
        else if (ratio > 30) { status = 'yellow'; msg = t('tw.manageable'); }
        else if (ratio > 20) { status = 'green'; msg = t('tw.comfortable'); }
        return { ratio, maxEmi, status, msg };
    }, [emi, monthlyIncome]);

    // Every input of the screen, with the vehicle type as the mode: what history and Save store, and what
    // reopening a saved item (?saved=<id>) puts back. Keys stay stable; older saves are read below.
    // null for RTO, first-year insurance, service and insurance per year means "the starting figure".
    const savedInputs = useMemo<Record<string, unknown>>(() => ({
        mode: vehicleType, segmentIdx, exShowroom,
        ...(vehicleType === 'electric' ? { batteryKwh, subsidyInPrice, stateSubsidy: stateSubsidyAmt } : {}),
        rtoCharges, insuranceAmt, handlingCharges, accessories, downPaymentPct, rate, tenureMonths, processingFee,
        yearlyKm, petrolPrice, electricityRate, servicePerYear: serviceOverride, insurancePerYear: insuranceOverride,
        petrolMileage: mileageOverride, evKmPerUnit,
    }), [vehicleType, segmentIdx, exShowroom, batteryKwh, subsidyInPrice, stateSubsidyAmt, rtoCharges, insuranceAmt, handlingCharges, accessories, downPaymentPct, rate, tenureMonths, processingFee, yearlyKm, petrolPrice, electricityRate, serviceOverride, insuranceOverride, mileageOverride, evKmPerUnit]);
    /** The Saved card names every figure as the screen does. */
    const savedLabels: Record<string, string> = {
        primary: 'tw.monthlyEmi', exShowroom: 'tw.exShowroom', batteryKwh: 'tw.batteryKwh', subsidyInPrice: 'tw.subsidyInPrice',
        stateSubsidy: 'tw.stateSubsidyInput', rtoCharges: 'tw.rtoReg', insuranceAmt: 'tw.insurance1yr', handlingCharges: 'tw.handling',
        accessories: 'tw.accessories', downPaymentPct: 'tw.downPayment', rate: 'tw.rate', tenureMonths: 'saved.label.months',
        processingFee: 'tw.processingFee', yearlyKm: 'tw.yearlyKm', petrolPrice: 'tw.petrolPrice', electricityRate: 'tw.electricityRate',
        servicePerYear: 'tw.servicePerYear', insurancePerYear: 'tw.insurancePerYear', petrolMileage: 'tw.petrolMileage', evKmPerUnit: 'tw.evKmPerUnit',
        loanAmount: 'tw.loanAmt', downPayment: 'saved.label.downPayment', emi: 'tw.monthlyEmi', totalInterest: 'tw.totalInt', totalPayment: 'tw.totalPayment',
    };
    const savedUnits: Record<string, 'inr' | 'pct' | 'number'> = {
        batteryKwh: 'number', downPaymentPct: 'pct', rate: 'pct', tenureMonths: 'number', yearlyKm: 'number', petrolMileage: 'number', evKmPerUnit: 'number',
        stateSubsidy: 'inr', rtoCharges: 'inr', insuranceAmt: 'inr', handlingCharges: 'inr', accessories: 'inr', processingFee: 'inr',
        petrolPrice: 'inr', electricityRate: 'inr', servicePerYear: 'inr', insurancePerYear: 'inr',
    };
    const savedResults = { primary: emi, emi, loanAmount, downPayment, totalInterest, totalPayment };

    useSavedPrefill('two-wheeler-loan', (v) => {
        // Saves from before 29 Nov 2026 carry vehicleType (no mode), the segment's name and no down payment %.
        const vt: VehicleType = (v.mode ?? v.vehicleType) === 'electric' ? 'electric' : 'petrol';
        const byName = typeof v.segment === 'string' ? VEHICLE_SEGMENTS.findIndex((s) => s.label === v.segment) : -1;
        const seg = Math.min(VEHICLE_SEGMENTS.length - 1, Math.max(0, Math.round(savedNumber(v.segmentIdx, byName >= 0 ? byName : (vt === 'electric' ? 4 : 1)))));
        setVehicleType(vt); setSegmentIdx(seg);
        setExShowroom(savedNumber(v.exShowroom, exShowroom));
        setBatteryKwh(savedNumber(v.batteryKwh, batteryKwh));
        setSubsidyInPrice(v.subsidyInPrice !== false);
        setStateSubsidyAmt(savedNumber(v.stateSubsidy, 0));
        const nn = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
        setRtoCharges(nn(v.rtoCharges)); setInsuranceAmt(nn(v.insuranceAmt));
        setHandlingCharges(savedNumber(v.handlingCharges, handlingCharges)); setAccessories(savedNumber(v.accessories, 0));
        setDownPaymentPct(savedNumber(v.downPaymentPct, downPaymentPct));
        setRate(savedNumber(v.rate, rate)); setTenureMonths(savedNumber(v.tenureMonths, tenureMonths));
        setProcessingFee(savedNumber(v.processingFee, processingFee)); setYearlyKm(savedNumber(v.yearlyKm, yearlyKm));
        setPetrolPrice(savedNumber(v.petrolPrice, RUNNING_COSTS.petrolPerLitre)); setElectricityRate(savedNumber(v.electricityRate, RUNNING_COSTS.electricityPerUnit));
        setServiceOverride(nn(v.servicePerYear)); setInsuranceOverride(nn(v.insurancePerYear));
        setMileageOverride(nn(v.petrolMileage)); setEvKmPerUnit(savedNumber(v.evKmPerUnit, RUNNING_COSTS.evKmPerUnit));
        setCalculated(true);
    });

    // "Saved" means a saved item with exactly these inputs; any change offers Save again.
    const matchingSaved = useMemo(() => savedCalculations.find((s) =>
        (s.calculatorId === 'two-wheeler-loan' || s.calculatorType === 'Two Wheeler Loan') && JSON.stringify(s.inputValues) === JSON.stringify(savedInputs),
    ), [savedCalculations, savedInputs]);
    const isAlreadySaved = !!matchingSaved;

    const handleCalculate = () => {
        setCalculated(true);
        addHistory({ id: `TwoWheeler-${Date.now()}`, calculatorId: 'two-wheeler-loan', calculatorType: 'Two Wheeler Loan', timestamp: Date.now(), inputValues: savedInputs, resultValues: savedResults, labels: savedLabels, units: savedUnits });
    };

    const handleSave = () => {
        addSaved({ id: `TwoWheeler-Save-${Date.now()}`, calculatorId: 'two-wheeler-loan', calculatorType: 'Two Wheeler Loan', timestamp: Date.now(), inputValues: savedInputs, resultValues: savedResults, labels: savedLabels, units: savedUnits });
    };

    const handleRemove = () => {
        if (matchingSaved) removeSaved(matchingSaved.id);
    };

    const handleShare = async () => {
        const text = `🛵 ${t('tw.title')}\n\n${isEV ? '⚡' : '⛽'} ${t(`tw.seg_${segment.id}`, segment.label)}\n💰 ${t('tw.exShowroom')}: ${formatINR(exShowroom)}\n📊 ${t('tw.loanAmt')}: ${formatINR(loanAmount)}\n📈 ${t('tw.rate')}: ${rate}%\n📅 ${t('tw.tenure')}: ${tenureMonths} ${t('tw.months')}\n\n✅ EMI: ${formatINR(emi)}\n💵 ${t('tw.totalInt')}: ${formatINR(totalInterest)}\n\nCalculated with FinCalix 🧮`;
        await nativeShare(`${t('tw.title')} — FinCalix`, text);
    };

    /**
     * Save to My Loans only with the date the loan started (the tracker card's date): without one, a plan
     * that is only being explored would become a running loan with EMIs counted from today.
     */
    const handleSaveToMyLoans = (customName: string) => {
        if (!loanProfile) return;
        const id = saveLoanTracker({ profile: loanProfile, loanCategory: 'two_wheeler_loan', name: customName, calcRoute: '/two-wheeler-loan', calcInputs });
        setSavedLoanId(id);
    };

    const buildExportConfig = (): ExportConfig => {
        const tag = todayStr();
        return {
            title: 'Two Wheeler Loan Report',
            subtitle: `${isEV ? 'Electric' : 'Petrol'} — ${segment.label}`,
            inputs: [
                { label: 'Vehicle Type', value: isEV ? 'Electric (EV)' : 'Petrol' },
                { label: 'Segment', value: segment.label },
                { label: 'Ex-Showroom Price', value: formatINR(exShowroom) },
                { label: 'On-Road Price', value: formatINR(onRoadPrice) },
                ...(isEV ? [{ label: 'EV Subsidy', value: `-${formatINR(totalSubsidy)}` }] : []),
                { label: 'Down Payment', value: `${formatINR(downPayment)} (${downPaymentPct}%)` },
                { label: 'Loan Amount', value: formatINR(loanAmount) },
                { label: 'Interest Rate', value: `${rate}% p.a.` },
                { label: 'Tenure', value: `${tenureMonths} months` },
            ],
            results: [
                { label: 'Monthly EMI', value: formatINR(emi) },
                { label: 'Total Interest', value: formatINR(totalInterest) },
                { label: 'Total Payment', value: formatINR(totalPayment) },
                { label: `Ownership Cost (${tenureYears}yr)`, value: formatINR(ownershipCost.total) },
                { label: 'Fuel / Charging Cost', value: formatINR(ownershipCost.fuelCost) },
            ],
            projectionTitle: 'Year-wise Amortization',
            scheduleNote: 'Your lender may round the EMI slightly differently.',
            projectionColumns: ['Year', 'Principal', 'Interest', 'Balance'],
            projectionRows: yearWise.map(r => [`${r.year} (${emiYearRange(loanStartDate, r.year)})`, formatINR(r.principal), formatINR(r.interest), formatINR(r.balance)]),
            additionalTables: [
                // "How much have I paid till last month?" — only when the user
                // picked a disbursement date. Same engine as the live tracker.
                ...((): NonNullable<ExportConfig['additionalTables']> => {
                    if (!loanProfile) return [];
                    const ls = calculateLiveLoanStatus(loanProfile);
                    if (ls.loanNotStarted || ls.emisPaid === 0) return [];
                    return [{
                        title: `Loan Progress Till Date (as of ${new Date().toLocaleDateString('en-IN')})`,
                        columns: ['Metric', 'Value'],
                        rows: [
                            ['EMIs Paid So Far', `${ls.emisPaid} of ${tenureMonths}`],
                            ['Total Paid So Far', formatINR(ls.totalPaidSoFar)],
                            ['Principal Repaid', formatINR(ls.principalPaidSoFar)],
                            ['Interest Paid So Far', formatINR(ls.interestPaidSoFar)],
                            ['Outstanding Balance', formatINR(ls.principalOutstanding)],
                            ['Loan Completed', `${ls.percentComplete.toFixed(1)}%`],
                            ['Next EMI Date', ls.nextEmiDate],
                        ],
                    }];
                })(),
                ...(result?.schedule ? [{
                    title: 'Month-wise Amortization',
                    columns: ['Month', 'EMI', 'Principal', 'Interest', 'Balance'],
                    rows: result.schedule.map(r => [`${r.month} - ${emiMonthLabel(loanStartDate, r.month)}`, formatINR(r.emi), formatINR(r.principal), formatINR(r.interest), formatINR(r.closingBalance)]),
                }] : []),
            ],
            filename: `FinCalix_TwoWheeler_${tag}`,
        };
    };
    const handlePDF = async () => { await exportToPDF(buildExportConfig()); };
    const handleExcel = async () => { await exportToExcel(buildExportConfig()); };

    return (
        <div className="min-h-dvh" style={{ backgroundColor: c.bg }}>
            {/* Header */}
            <div className="sticky top-0 z-10 px-4 pt-14 pb-3 border-b" style={{ backgroundColor: c.bg, borderColor: c.border }}>
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl border" style={{ backgroundColor: c.card, borderColor: c.border }}><ArrowLeft size={18} style={{ color: c.textSecondary }} /></button>
                    <div><h1 className="text-lg font-bold" style={{ color: c.text }}>🛵 {t('tw.title')}</h1><p className="text-[10px]" style={{ color: c.textSecondary }}>{t('tw.subtitle')}</p></div>
                    <div className="flex gap-2 ml-auto">
                        {calculated && <button onClick={handleShare} aria-label={t('common.share')} className="p-2 rounded-xl border" style={{ backgroundColor: c.card, borderColor: c.border }}><Share2 size={16} style={{ color: c.textSecondary }} /></button>}
                    </div>
                </div>
            </div>

            <div className="px-4 pb-28 pt-4 space-y-4">
                {/* CIBIL Badge */}
                <CibilBadge loanType="two_wheeler_loan" />

                {/* Vehicle Type */}
                <div className="flex rounded-2xl border p-1" style={{ borderColor: c.border, backgroundColor: c.card }}>
                    {VEHICLE_TYPES.map(vt => (
                        <button key={vt.id} onClick={() => { setVehicleType(vt.id); pickSegment(vt.id === 'electric' ? 4 : 1); }}
                            className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${vehicleType === vt.id ? 'bg-violet-600 text-white shadow-lg' : ''}`}
                            style={vehicleType !== vt.id ? { color: c.textSecondary } : {}}
                        >
                            {vt.icon} {t(`tw.vt_${vt.id}`, vt.label)}
                        </button>
                    ))}
                </div>

                {/* Segment Selector */}
                <div>
                    <label className="text-xs font-bold mb-2 block" style={{ color: c.textSecondary }}>{t('tw.vehicleSeg')}</label>
                    <div className="flex flex-wrap gap-2">
                        {VEHICLE_SEGMENTS.filter(s => isEV ? s.evRange !== 'N/A' : s.mileage !== 'N/A').map((s, i) => {
                            const actualIdx = VEHICLE_SEGMENTS.indexOf(s);
                            return (
                                <button key={s.id} onClick={() => pickSegment(actualIdx)}
                                    className={`px-3 py-1.5 rounded-xl text-[10px] font-semibold transition-all ${segmentIdx === actualIdx ? 'bg-violet-600 text-white' : 'border'}`}
                                    style={segmentIdx !== actualIdx ? { borderColor: c.border, color: c.textSecondary } : {}}
                                >
                                    {t(`tw.seg_${s.id}`, s.label)}
                                </button>
                            );
                        })}
                    </div>
                    <p className="text-[9px] mt-1" style={{ color: c.textSecondary }}>{t(`tw.segDesc_${segment.id}`, segment.desc)} · {t(`tw.segFor_${segment.id}`, t(`loanUi.segFor_${segment.id}`, segment.for))} · {t('tw.typical')}: {formatINR(segment.priceRange[0])} — {formatINR(segment.priceRange[1])}</p>
                </div>

                {/* Ex-showroom */}
                <NumberInput label={t('tw.exShowroom')} value={exShowroom} onChange={setExShowroom} min={20000} max={2500000} prefix="₹" />

                {/* EV Subsidy */}
                {isEV && (
                    <div className="p-4 rounded-2xl border shadow-sm space-y-3 bg-emerald-500/5 border-emerald-500/20">
                        <div className="flex items-center gap-2"><Zap className="w-4 h-4 text-emerald-500" /><h3 className="text-sm font-bold text-emerald-600 dark:text-emerald-400">{t('tw.evSubsidies')}</h3></div>
                        <NumberInput label={t('tw.batteryKwh')} value={batteryKwh} onChange={setBatteryKwh} min={1} max={10} step={0.5} suffix=" kWh" />
                        <div className="flex justify-between text-xs"><span style={{ color: c.textSecondary }}>{t('tw.pmEdrive')}</span><span className="font-bold text-emerald-500">{subsidyInPrice || schemeSubsidy === 0 ? '' : '-'}{formatINR(schemeSubsidy)}</span></div>
                        <p className="text-[9px]" style={{ color: c.textSecondary }}>{t('loanUi.evSubsidyLine', '₹{{rate}}/kWh, max ₹{{max}} · Valid till {{date}}', { rate: EV_SUBSIDY.ratePerKwh, max: EV_SUBSIDY.maxPerVehicle, date: formatDateUI(EV_SUBSIDY.validUntilDate + 'T00:00:00', { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>
                        {/* Expiry banner — PM E-DRIVE runs only till 31 Jul 2026.
                            Show an early-warning amber banner once we are within
                            120 days of expiry, and a red "expired" banner once
                            past it. The math uses the data file's validUntilDate
                            so it auto-cleans-up after a future scheme refresh. */}
                        {(() => {
                            const today = new Date();
                            const expiry = new Date(EV_SUBSIDY.validUntilDate);
                            const daysLeft = Math.ceil((expiry.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
                            if (daysLeft < 0) {
                                return (
                                    <div className="flex items-start gap-2 p-2 rounded-lg bg-red-500/10 border border-red-500/20">
                                        <Info className="w-3 h-3 mt-0.5 text-red-500 flex-shrink-0" />
                                        <p className="text-[10px] text-red-600 dark:text-red-400 leading-snug">
                                            {t('tw.subsidyExpired', 'PM E-DRIVE subsidy ended on {{date}}. The amount above is shown for reference only — confirm latest scheme details with your dealer.', { date: formatDateUI(EV_SUBSIDY.validUntilDate + 'T00:00:00', { day: 'numeric', month: 'long', year: 'numeric' }) })}
                                        </p>
                                    </div>
                                );
                            }
                            if (daysLeft <= 120) {
                                return (
                                    <div className="flex items-start gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
                                        <Info className="w-3 h-3 mt-0.5 text-amber-500 flex-shrink-0" />
                                        <p className="text-[10px] text-amber-700 dark:text-amber-400 leading-snug">
                                            {t('tw.subsidyExpiringSoon', 'Heads up: PM E-DRIVE expires in {{days}} days ({{date}}). If you plan to buy after that, the subsidy may no longer apply.', { days: daysLeft, date: formatDateUI(EV_SUBSIDY.validUntilDate + 'T00:00:00', { day: 'numeric', month: 'long', year: 'numeric' }) })}
                                        </p>
                                    </div>
                                );
                            }
                            return null;
                        })()}
                        {/* Eligibility warning when bike exceeds the PM E-DRIVE ex-factory cap */}
                        {isEV && exShowroom > EV_SUBSIDY.priceCapExFactory && (
                            <div className="flex items-start gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
                                <Info className="w-3 h-3 mt-0.5 text-amber-500 flex-shrink-0" />
                                <p className="text-[10px] text-amber-700 dark:text-amber-400 leading-snug">
                                    {t('tw.subsidyCapExceeded', 'PM E-DRIVE subsidy is only available on EVs priced at or below ₹{{cap}}L ex-factory. Your bike exceeds this cap, so no central subsidy applies.', { cap: (EV_SUBSIDY.priceCapExFactory / 100000).toFixed(1) })}
                                </p>
                            </div>
                        )}
                        {schemeSubsidy > 0 && (
                            <div>
                                <p className="text-[10px] font-bold mb-1.5" style={{ color: c.text }}>{t('tw.subsidyInPrice')}</p>
                                <div className="flex gap-2">
                                    {([true, false] as const).map((v) => (
                                        <button key={String(v)} type="button" onClick={() => setSubsidyInPrice(v)} aria-pressed={subsidyInPrice === v}
                                            className={`flex-1 py-2 rounded-xl text-xs font-bold ${subsidyInPrice === v ? 'bg-violet-600 text-white' : 'border'}`}
                                            style={subsidyInPrice !== v ? { borderColor: c.border, color: c.textSecondary } : {}}>
                                            {v ? t('common.yes') : t('common.no')}
                                        </button>
                                    ))}
                                </div>
                                <p className="text-[10px] mt-1.5 leading-snug" style={{ color: c.textSecondary }}>{subsidyInPrice ? t('tw.subsidyInPriceYes') : t('tw.subsidyInPriceNo')}</p>
                            </div>
                        )}
                        <NumberInput label={t('tw.stateSubsidyInput')} value={stateSubsidyAmt} onChange={setStateSubsidyAmt} min={0} max={100000} prefix="₹" helperText={t('tw.stateSubsidyHelp')} />
                        {totalSubsidy > 0 && (
                            <div className="p-3 rounded-xl text-center bg-emerald-500/10">
                                <p className="text-[9px] uppercase font-bold" style={{ color: c.text }}>{t('tw.effectivePrice')}</p>
                                <p className="text-lg font-black" style={{ color: c.text }}>{formatINR(Math.max(0, exShowroom - totalSubsidy))}</p>
                            </div>
                        )}
                    </div>
                )}

                {/* {t('tw.onRoadPrice')} */}
                <div className="p-4 rounded-2xl border shadow-sm space-y-3" style={{ backgroundColor: c.card, borderColor: c.border }}>
                    <div className="flex items-center gap-2"><Info className="w-4 h-4 text-blue-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('tw.onRoadPrice')}</h3></div>
                    <NumberInput label={t('tw.rtoReg')} value={effectiveRto} onChange={setRtoCharges} min={0} max={500000} prefix="₹" helperText={isEV ? t('tw.rtoWaivedEv') : t('loanUi.pctOfExShowroom', '~{{pct}}% of ex-showroom', { pct: (ONROAD_DEFAULTS.rtoPercentPetrol * 100).toFixed(0) })} />
                    <NumberInput label={t('tw.insurance1yr')} value={effectiveInsurance} onChange={setInsuranceAmt} min={0} max={200000} prefix="₹" />
                    <NumberInput label={t('tw.handling')} value={handlingCharges} onChange={setHandlingCharges} min={0} max={10000} prefix="₹" />
                    <NumberInput label={t('tw.accessories')} value={accessories} onChange={setAccessories} min={0} max={50000} prefix="₹" />
                    <div className="border-t pt-3 space-y-1.5" style={{ borderColor: c.border }}>
                        {[[t('tw.pdfExShowroom'), exShowroom], [`+ ${t('tw.pdfRto')}`, effectiveRto], [`+ ${t('tw.pdfInsurance')}`, effectiveInsurance], [`+ ${t('tw.pdfHandling')}`, handlingCharges], ...(accessories > 0 ? [[`+ ${t('tw.pdfAccessories')}`, accessories]] : [])].map(([label, val]) => (
                            <div key={String(label)} className="flex justify-between text-xs"><span style={{ color: c.textSecondary }}>{label}</span><span className="font-medium" style={{ color: c.text }}>{formatINR(Number(val))}</span></div>
                        ))}
                        <div className="flex justify-between text-sm font-bold border-t pt-2" style={{ borderColor: c.border, color: c.text }}><span>{t('tw.onRoadPrice')}</span><span>{formatINR(onRoadPrice)}</span></div>
                        {isEV && totalSubsidy > 0 && (
                            <>
                                {centralSubsidy > 0 && <div className="flex justify-between text-xs text-emerald-500"><span>{t('tw.centralSub')}</span><span>-{formatINR(centralSubsidy)}</span></div>}
                                {stateSubsidy > 0 && <div className="flex justify-between text-xs text-emerald-500"><span>{t('tw.stateSub')}</span><span>-{formatINR(stateSubsidy)}</span></div>}
                                <div className="flex justify-between text-sm font-black border-t pt-2" style={{ borderColor: c.border, color: c.text }}><span>{t('tw.effectivePriceLabel')}</span><span>{formatINR(effectivePrice)}</span></div>
                            </>
                        )}
                    </div>
                </div>

                {/* {t('tw.loanDetails')} */}
                <div className="p-4 rounded-2xl border shadow-sm space-y-3" style={{ backgroundColor: c.card, borderColor: c.border }}>
                    <h3 className="text-sm font-bold" style={{ color: c.text }}>{t('tw.loanDetails')}</h3>
                    <div>
                        <label className="text-xs font-bold mb-1.5 block" style={{ color: c.textSecondary }}>{t('tw.downPayment')} ({downPaymentPct}%)</label>
                        <input type="range" min={0} max={50} value={downPaymentPct} onChange={e => setDownPaymentPct(Number(e.target.value))} className="w-full h-12 -my-4 accent-violet-600" />
                        <p className="text-[10px] font-medium" style={{ color: c.text }}>{formatINR(downPayment)} ({t('loanUi.pctOfAmount', '{{pct}}% of {{amount}}', { pct: downPaymentPct, amount: formatINR(effectivePrice) })})</p>
                    </div>
                    <NumberInput label={t('tw.rate')} value={rate} onChange={setRate} min={1} max={36} suffix="%" step={0.25} helperText={t('rates.enterLoanRate', "Enter the rate your bank or lender has offered you. You'll find it in your loan offer or sanction letter.")} />
                    <div>
                        <label className="text-xs font-bold mb-1.5 block" style={{ color: c.textSecondary }}>{t('tw.tenure')}</label>
                        <div className="flex gap-2">
                            {[12, 24, 36, 48, 60].map(m => (
                                <button key={m} onClick={() => setTenureMonths(m)}
                                    className={`flex-1 py-2 rounded-xl text-xs font-bold ${tenureMonths === m ? 'bg-violet-600 text-white' : 'border'}`}
                                    style={tenureMonths !== m ? { borderColor: c.border, color: c.textSecondary } : {}}
                                >{m / 12}{t('tw.yr')}</button>
                            ))}
                        </div>
                    </div>

                    {/* ── Already paying this loan? (entry to the live tracker) ── */}
                    <LoanTrackerCard
                        calculatorId="two-wheeler-loan"
                        loanCategory="two_wheeler_loan"
                        date={loanStartDate}
                        onDateChange={setLoanStartDate}
                        emiDueDay={emiDueDay}
                        onEmiDueDayChange={setEmiDueDay}
                        profile={loanProfile}
                        calcInputs={calcInputs}
                        onDetails={calculated ? undefined : handleCalculate}
                    />
                    <NumberInput label={t('tw.processingFee')} value={processingFee} onChange={setProcessingFee} min={0} max={50000} prefix="₹" helperText={t('loanUi.enterFeeFromOffer')} />
                </div>

                {/* Calculate Button */}
                <motion.button whileTap={{ scale: 0.97 }} onClick={handleCalculate}
                    className="w-full py-4 rounded-2xl font-bold text-sm text-white bg-gradient-to-r from-violet-600 to-indigo-600 shadow-lg shadow-violet-500/20">
                    {t('tw.calcBtn')}
                </motion.button>

                {/* ═══ RESULTS ═══ */}
                {calculated && result && (
                    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                        {/* EMI Result */}
                        {/* The EMI and the total are amounts the borrower pays: the normal text colour, never green. */}
                        <div className="p-5 rounded-2xl border-2 shadow-sm text-center" style={{ backgroundColor: c.card, borderColor: c.accent }}>
                            <p className="text-[10px] uppercase font-bold tracking-wider mb-1" style={{ color: c.textSecondary }}>{t('tw.monthlyEmi')}</p>
                            <p className="text-3xl font-black" style={{ color: c.text }}>{formatINR(emi)}</p>
                            {/* Three in a row while the amounts fit; a tile moves to the next row at large text sizes. */}
                            <div className="flex flex-wrap gap-2 mt-4">
                                <div className="flex-1 basis-[30%] p-2 rounded-xl bg-blue-500/10"><p className="text-[8px] uppercase font-bold text-blue-500">{t('tw.loanAmt')}</p><p className="text-[11px] font-black text-blue-500 whitespace-nowrap">{formatINR(loanAmount)}</p></div>
                                <div className="flex-1 basis-[30%] p-2 rounded-xl bg-amber-500/10"><p className="text-[8px] uppercase font-bold text-amber-500">{t('tw.totalInt')}</p><p className="text-[11px] font-black text-amber-500 whitespace-nowrap">{formatINR(totalInterest)}</p></div>
                                <div className="flex-1 basis-[30%] p-2 rounded-xl bg-muted/40"><p className="text-[8px] uppercase font-bold" style={{ color: c.textSecondary }}>{t('tw.totalPayment')}</p><p className="text-[11px] font-black whitespace-nowrap" style={{ color: c.text }}>{formatINR(totalPayment)}</p></div>
                            </div>
                            {ltv > 90 && <p className="text-[10px] text-amber-500 font-medium mt-2">LTV {ltv.toFixed(0)}% — {t('tw.ltvWarn', 'The loan covers almost the full price. Check how much your lender will finance.')}</p>}
                        </div>

                        {/* {t('tw.trueCost')} */}
                        <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                            <h3 className="text-sm font-bold mb-3" style={{ color: c.text }}>{t('tw.trueCost')} ({tenureYears.toFixed(0)}{t('tw.yr')})</h3>
                            <NumberInput label={t('tw.yearlyKm')} value={yearlyKm} onChange={setYearlyKm} min={1000} max={30000} suffix={` ${t('loanUi.km', 'km')}`} />
                            {/* Running costs the user can change: both fuels (the comparison below uses both), service and insurance. */}
                            <p className="text-[10px] mt-3 mb-2" style={{ color: c.textSecondary }}>{t('tw.runningCostsHelp')}</p>
                            <div className="grid grid-cols-2 gap-2">
                                <NumberInput label={t('tw.petrolPrice')} value={petrolPrice} onChange={setPetrolPrice} min={1} max={500} step={0.5} prefix="₹" />
                                <NumberInput label={t('tw.electricityRate')} value={electricityRate} onChange={setElectricityRate} min={0} max={100} step={0.5} prefix="₹" />
                                <NumberInput label={t('tw.petrolMileage')} value={petrolMileage} onChange={setMileageOverride} min={5} max={150} />
                                <NumberInput label={t('tw.evKmPerUnit')} value={evKmPerUnit} onChange={setEvKmPerUnit} min={5} max={150} />
                                <NumberInput label={t('tw.servicePerYear')} value={servicePerYear} onChange={setServiceOverride} min={0} max={100000} prefix="₹" />
                                <NumberInput label={t('tw.insurancePerYear')} value={insurancePerYear} onChange={setInsuranceOverride} min={0} max={200000} prefix="₹" />
                            </div>
                            <div className="space-y-1.5 mt-3 text-xs">
                                {[[t('tw.downPayment'), downPayment], [t('tw.loanEmiTotal'), totalPayment], [t('tw.processingFeeLabel'), processingFee], [`${isEV ? t('tw.chargingCost') : t('tw.fuelCost')} (${tenureYears.toFixed(0)}${t('tw.yr')})`, ownershipCost.fuelCost], [`${t('tw.serviceCost')} (${tenureYears.toFixed(0)}${t('tw.yr')})`, ownershipCost.serviceCost], [`${t('tw.insuranceLaterYears')} (${Math.max(0, tenureYears - 1).toFixed(0)}${t('tw.yr')})`, ownershipCost.insuranceCost]].map(([l, v]) => (
                                    <div key={String(l)} className="flex justify-between"><span style={{ color: c.textSecondary }}>{l}</span><span className="font-medium" style={{ color: c.text }}>{formatINR(Number(v))}</span></div>
                                ))}
                                <div className="flex justify-between font-bold text-sm border-t pt-2" style={{ borderColor: c.border, color: c.text }}><span>{t('tw.totalOwnership')}</span><span>{formatINR(ownershipCost.total)}</span></div>
                            </div>
                        </div>

                        {/* Petrol vs EV Comparison — uses the user's actual loan tenure */}
                        <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                            <h3 className="text-sm font-bold mb-3" style={{ color: c.text }}>
                                ⛽ {t('tw.petrol')} vs ⚡ {t('tw.electric')} — {comparison.years.toFixed(comparison.years % 1 ? 1 : 0)} {t('tw.years', 'year')}{comparison.years === 1 ? '' : 's'}
                            </h3>
                            <div className="overflow-x-auto">
                                <table className="w-full text-[10px]">
                                    <thead><tr style={{ color: c.textSecondary, borderBottom: `1px solid ${c.border}` }}><th className="py-1.5 text-left font-bold">{t('tw.cost')}</th><th className="py-1.5 text-right font-bold">{t('tw.petrol')}</th><th className="py-1.5 text-right font-bold">{t('tw.electric')}</th><th className="py-1.5 text-right font-bold text-emerald-500">{t('tw.save')}</th></tr></thead>
                                    <tbody>
                                        {[[t('tw.fuelCharging'), comparison.petrolFuel, comparison.evFuel], [t('tw.service'), comparison.petrolService, comparison.evService], [t('tw.insuranceCost'), comparison.petrolIns, comparison.evIns]].map(([l, p, e]) => (
                                            <tr key={String(l)} style={{ borderBottom: `1px solid ${c.border}40`, color: c.text }}>
                                                <td className="py-1.5">{l}</td><td className="py-1.5 text-right">{formatINR(Number(p))}</td><td className="py-1.5 text-right">{formatINR(Number(e))}</td><td className="py-1.5 text-right text-emerald-500 font-bold">{formatINR(Number(p) - Number(e))}</td>
                                            </tr>
                                        ))}
                                        <tr style={{ borderTop: `2px solid ${c.border}`, color: c.text }} className="font-bold">
                                            <td className="py-1.5">{`${t('tw.total', 'Total')} (${comparison.years.toFixed(comparison.years % 1 ? 1 : 0)} ${comparison.years === 1 ? 'yr' : 'yrs'})`}</td>
                                            <td className="py-1.5 text-right">{formatINR(comparison.petrolTotal)}</td><td className="py-1.5 text-right">{formatINR(comparison.evTotal)}</td><td className="py-1.5 text-right text-emerald-500">{formatINR(comparison.saving)}</td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Affordability */}
                        <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                            <h3 className="text-sm font-bold mb-3" style={{ color: c.text }}>{t('tw.canAfford')}</h3>
                            <NumberInput label={t('tw.monthlyIncome')} value={monthlyIncome} onChange={setMonthlyIncome} min={0} max={500000} prefix="₹" />
                            {affordability && (
                                <div className="mt-3 p-3 rounded-xl" style={{ backgroundColor: `${statusTone(affordability.status)}10` }}>
                                    <p className={`text-xs font-bold ${affordability.status === 'red' ? 'text-red-500' : affordability.status === 'yellow' ? 'text-amber-500' : 'text-emerald-500'}`}>
                                        EMI-to-Income: {affordability.ratio.toFixed(1)}% — {affordability.msg}
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* Prepayment */}
                        <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                            <h3 className="text-sm font-bold mb-3" style={{ color: c.text }}>{t('tw.extraEmiTitle')}</h3>
                            <NumberInput label={t('tw.extraEmi')} value={extraEmi} onChange={setExtraEmi} min={0} max={emi * 2} prefix="₹" />
                            {prepayResult && prepayResult.monthsSaved > 0 && (
                                <div className="grid grid-cols-2 gap-2 mt-3">
                                    <div className="p-2 rounded-lg text-center bg-emerald-500/10"><p className="text-[8px] uppercase font-bold text-emerald-500">{t('tw.intSaved')}</p><p className="text-sm font-black text-emerald-500">{formatINR(prepayResult.interestSaved)}</p></div>
                                    <div className="p-2 rounded-lg text-center bg-blue-500/10"><p className="text-[8px] uppercase font-bold text-blue-500">{t('tw.closesEarly')}</p><p className="text-sm font-black text-blue-500">{prepayResult.monthsSaved} {t('tw.months')}</p></div>
                                </div>
                            )}
                        </div>

                        {/* Rate Sensitivity */}
                        <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                            <h3 className="text-sm font-bold mb-3" style={{ color: c.text }}>{t('tw.rateEffect')}</h3>
                            <table className="w-full text-[10px]">
                                <thead><tr style={{ color: c.textSecondary, borderBottom: `1px solid ${c.border}` }}><th className="py-1.5 text-left font-bold">{t('tw.rate')}</th><th className="py-1.5 text-right font-bold">{t('tw.pdfEmi')}</th><th className="py-1.5 text-right font-bold">{t('tw.totalInt')}</th></tr></thead>
                                <tbody>
                                    {rateSensitivity.map(r => (
                                        <tr key={r.rate} className={r.isCurrent ? 'bg-violet-500/10' : ''} style={{ borderBottom: `1px solid ${c.border}40`, color: c.text }}>
                                            <td className={`py-1.5 ${r.isCurrent ? 'font-bold text-violet-600 dark:text-violet-300' : ''}`}>{r.rate}%{r.isCurrent ? ' ←' : ''}</td>
                                            <td className="py-1.5 text-right font-medium">{formatINR(r.emi)}</td>
                                            <td className="py-1.5 text-right">{formatINR(r.interest)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {/* Amortization */}
                        <div className="rounded-2xl border shadow-sm overflow-hidden" style={{ backgroundColor: c.card, borderColor: c.border }}>
                            <button onClick={() => setShowAmort(!showAmort)} className="w-full p-4 flex items-center justify-between">
                                <h3 className="text-sm font-bold" style={{ color: c.text }}>{t('tw.yearWiseAmort')}</h3>
                                {showAmort ? <ChevronUp size={16} style={{ color: c.textSecondary }} /> : <ChevronDown size={16} style={{ color: c.textSecondary }} />}
                            </button>
                            <AnimatePresence>
                                {showAmort && (
                                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                        <div className="px-4 pb-4 border-t" style={{ borderColor: c.border }}>
                                            <table className="w-full text-[10px] mt-2">
                                                <thead><tr style={{ color: c.textSecondary, borderBottom: `1px solid ${c.border}` }}><th className="py-1.5 text-left font-bold">{t('tw.pdfYear')}</th><th className="py-1.5 text-right font-bold">{t('tw.pdfPrincipal')}</th><th className="py-1.5 text-right font-bold">{t('tw.pdfInterest')}</th><th className="py-1.5 text-right font-bold">{t('tw.pdfBalance')}</th></tr></thead>
                                                <tbody>
                                                    {yearWise.map(r => (
                                                        <tr key={r.year} style={{ borderBottom: `1px solid ${c.border}40`, color: c.text }}>
                                                            <td className="py-1.5 font-medium">{r.year}</td>
                                                            <td className="py-1.5 text-right text-blue-500">{formatINR(r.principal)}</td>
                                                            <td className="py-1.5 text-right text-amber-500">{formatINR(r.interest)}</td>
                                                            <td className="py-1.5 text-right font-medium">{formatINR(r.balance)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                            <p className="text-[10px] text-muted-foreground mt-2" data-rounding-note>{t('emi.roundingNote')}</p>
                                            <button onClick={() => setShowAmortMonthly(!showAmortMonthly)} className="w-full mt-2 text-[10px] font-bold text-violet-500">{showAmortMonthly ? t('tw.hideMonthly') : t('tw.showMonthly')}</button>
                                            {showAmortMonthly && result.schedule && (
                                                <div className="overflow-x-auto mt-2">
                                                    <table className="w-full text-[9px] min-w-[400px]">
                                                        <thead><tr style={{ color: c.textSecondary, borderBottom: `1px solid ${c.border}` }}><th className="py-1 text-left">{t('tw.moShort')}</th><th className="py-1 text-right">{t('tw.pdfEmi')}</th><th className="py-1 text-right">{t('tw.prinShort')}</th><th className="py-1 text-right">{t('tw.intShort')}</th><th className="py-1 text-right">{t('tw.balShort')}</th></tr></thead>
                                                        <tbody>
                                                            {result.schedule.map(r => (
                                                                <tr key={r.month} style={{ borderBottom: `1px solid ${c.border}20`, color: c.text }}>
                                                                    <td className="py-0.5">{r.month}</td>
                                                                    <td className="py-0.5 text-right">{formatINR(r.emi)}</td>
                                                                    <td className="py-0.5 text-right text-blue-500">{formatINR(r.principal)}</td>
                                                                    <td className="py-0.5 text-right text-amber-500">{formatINR(r.interest)}</td>
                                                                    <td className="py-0.5 text-right">{formatINR(r.closingBalance)}</td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            )}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>

                        {/* The start date is entered once, in the card under Loan Tenure; this is the full view. */}
                        <TrackerFullSection active={!!loanProfile} kind="loan">
                            {loanProfile && <LiveLoanStatus profile={loanProfile} loanCategory="two_wheeler_loan" calcInputs={calcInputs} />}
                        </TrackerFullSection>

                        {/* CIBIL card: the user's saved score and band (when they saved one), tips and RBI notes. No rates. */}
                        <CibilAdvisoryCard
                            score={cibilProfile?.score && !cibilProfile.isNTC ? cibilProfile.score : 0}
                            loanType="two_wheeler_loan"
                            loanAmount={loanAmount}
                            tenureMonths={tenureMonths}
                        />

                        {/* ══════════════════════════════════════════════
                            DECISION ASSISTANT — Affordability + Risk + Down Payment + EV Intelligence + Final Recommendation
                            ══════════════════════════════════════════════ */}

                        {/* ── Enhanced Affordability Engine ── */}
                        {monthlyIncome > 0 && affordability && (
                            <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <div className="flex items-center gap-2 mb-3"><Shield className="w-4 h-4" style={{ color: statusTone(affordability.status) }} /><h3 className="text-sm font-bold" style={{ color: c.text }}>Affordability Analysis</h3></div>
                                {/* Visual gauge */}
                                <div className="w-full h-3 rounded-full overflow-hidden mb-2" style={{ background: c.inputBg }}>
                                    <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(affordability.ratio, 100)}%`, background: statusTone(affordability.status) }} />
                                </div>
                                <div className="flex justify-between text-[9px] mb-3" style={{ color: c.textMuted }}>
                                    <span>0%</span><span className="text-emerald-500 font-bold">{t('loanUi.pctSafe', '{{pct}}% safe', { pct: 25 })}</span><span className="text-amber-500 font-bold">40%</span><span>100%</span>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="p-2 rounded-lg text-center" style={{ background: `${statusTone(affordability.status)}10` }}>
                                        <p className="text-[9px] uppercase font-bold" style={{ color: c.textSecondary }}>{t('loanUi.emiToIncome', 'EMI-to-income')}</p>
                                        <p className="text-lg font-black" style={{ color: statusTone(affordability.status) }}>{affordability.ratio.toFixed(1)}%</p>
                                    </div>
                                    <div className="p-2 rounded-lg text-center bg-blue-500/5">
                                        <p className="text-[9px] uppercase font-bold" style={{ color: c.textSecondary }}>{t('tw.minIncomeNeeded', 'Min Income Needed')}</p>
                                        <p className="text-lg font-black text-blue-500">{formatINR(Math.round(emi / 0.25))}</p>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ── Risk Analysis ── */}
                        {(rate > 20 || (monthlyIncome > 0 && affordability && affordability.ratio > 40) || ltv > 90) && (
                            <div className="p-4 rounded-2xl border-2 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 space-y-2">
                                <div className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-red-500" /><h3 className="text-sm font-bold text-red-600">{t('tw.riskAlerts', 'Risk Alerts')}</h3></div>
                                {rate > 20 && <p className="text-[11px] text-red-600 dark:text-red-400">🔴 <strong>{t('tw.riskHighRate', { rate, defaultValue: 'High interest rate ({{rate}}%)' })}</strong> — {t('tw.riskHighRateDesc', 'Consider improving CIBIL score or increasing down payment to negotiate a lower rate.')}</p>}
                                {monthlyIncome > 0 && affordability && affordability.ratio > 40 && <p className="text-[11px] text-red-600 dark:text-red-400">🔴 <strong>{t('tw.riskHighEmi', 'EMI exceeds 40% of income')}</strong> — {t('tw.riskHighEmiDesc', 'Financial stress risk. Consider a longer tenure or cheaper vehicle.')}</p>}
                                {ltv > 90 && <p className="text-[11px] text-amber-600 dark:text-amber-400">🟡 <strong>{t('tw.riskHighLtv', { ltv: ltv.toFixed(0), defaultValue: 'LTV ratio {{ltv}}%' })}</strong> — {t('tw.riskHighLtvDesc', 'Very low down payment. A bigger down payment means a smaller loan and less interest.')}</p>}
                            </div>
                        )}

                        {/* ── Down Payment Optimizer ── */}
                        {(() => {
                            const dpLevels = [10, 15, 20, 25, 30].filter(p => p !== downPaymentPct);
                            const dpResults = dpLevels.map(pct => {
                                const dp = Math.round(effectivePrice * pct / 100);
                                const la = Math.max(0, effectivePrice - dp);
                                if (la <= 0 || rate <= 0) return null;
                                const calc = calculateReducingEMI(la, rate, tenureMonths);
                                return { pct, dp, loanAmount: la, emi: calc.emi, totalInterest: calc.totalInterest, interestSaved: totalInterest - calc.totalInterest };
                            }).filter(Boolean) as { pct: number; dp: number; loanAmount: number; emi: number; totalInterest: number; interestSaved: number }[];
                            if (dpResults.length === 0) return null;
                            return (
                                <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                    <div className="flex items-center gap-2 mb-3"><Lightbulb className="w-4 h-4 text-amber-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('tw.dpOptimizer', 'Down Payment Optimizer')}</h3></div>
                                    <div className="space-y-1.5">
                                        {dpResults.map(d => (
                                            <div key={d.pct} className={`flex items-center justify-between p-2 rounded-lg ${d.interestSaved > 0 ? 'bg-emerald-500/5' : ''}`} style={{ border: `1px solid ${c.border}40` }}>
                                                <div>
                                                    <p className="text-xs font-bold" style={{ color: c.text }}>{d.pct}% — {formatINR(d.dp)}</p>
                                                    <p className="text-[9px]" style={{ color: c.textSecondary }}>EMI: {formatINR(d.emi)}</p>
                                                </div>
                                                <div className="text-right">
                                                    {d.interestSaved > 0 ? (
                                                        <p className="text-xs font-bold text-emerald-500">{t('tw.save', 'Save')} {formatINR(d.interestSaved)}</p>
                                                    ) : (
                                                        <p className="text-xs font-bold text-red-400">+{formatINR(Math.abs(d.interestSaved))}</p>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            );
                        })()}

                        {/* ── EV vs Petrol Intelligence — Break-even + Cost per KM ── */}
                        {comparison.saving !== 0 && (
                            <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <div className="flex items-center gap-2 mb-3"><Zap className="w-4 h-4 text-emerald-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('tw.evVsPetrol', 'EV vs Petrol Intelligence')}</h3></div>
                                <div className="grid grid-cols-3 gap-2 mb-3">
                                    <div className="p-2 rounded-lg text-center min-w-0 break-words bg-emerald-500/5">
                                        <p className="text-[9px] uppercase font-bold text-emerald-500">{t('tw.costKmEv', 'Cost/KM (EV)')}</p>
                                        <p className="text-sm font-black text-emerald-600">₹{(comparison.evTotal / (yearlyKm * comparison.years) || 0).toFixed(1)}</p>
                                    </div>
                                    <div className="p-2 rounded-lg text-center min-w-0 break-words bg-red-500/5">
                                        <p className="text-[9px] uppercase font-bold text-red-500">{t('tw.costKmPetrol', 'Cost/KM (Petrol)')}</p>
                                        <p className="text-sm font-black text-red-600">₹{(comparison.petrolTotal / (yearlyKm * comparison.years) || 0).toFixed(1)}</p>
                                    </div>
                                    <div className={`p-2 rounded-lg text-center min-w-0 break-words ${comparison.saving > 0 ? 'bg-emerald-500/5' : 'bg-amber-500/5'}`}>
                                        <p className="text-[9px] uppercase font-bold" style={{ color: comparison.saving > 0 ? c.success : c.warning }}>{t('tw.yrSaving', { yrs: comparison.years.toFixed(0), defaultValue: '{{yrs}}yr Saving' })}</p>
                                        <p className="text-sm font-black" style={{ color: comparison.saving > 0 ? c.success : c.warning }}>{formatINR(Math.abs(comparison.saving))}</p>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ── What changes your cost: plain facts from the user's own figures, no advice (owner, G2-39) ── */}
                        <div className="p-4 rounded-2xl bg-gradient-to-br from-violet-500/10 to-indigo-500/10 border border-violet-500/20">
                            <div className="flex items-center gap-2 mb-3"><Lightbulb className="w-4 h-4 text-violet-500" /><h3 className="text-sm font-bold text-violet-600 dark:text-violet-400">{t('tw.costFactsTitle')}</h3></div>
                            <div className="space-y-2 text-[11px] leading-relaxed" style={{ color: c.textSecondary }}>
                                {/* Running cost, petrol vs electric, over the tenure at the user's km (the table above) */}
                                <p>{comparison.saving > 0
                                    ? t('tw.factEvSaves', { saving: formatINR(comparison.saving), years: comparison.years.toFixed(0), km: yearlyKm.toLocaleString('en-IN') })
                                    : comparison.saving < 0
                                        ? t('tw.factPetrolSaves', { saving: formatINR(-comparison.saving), years: comparison.years.toFixed(0), km: yearlyKm.toLocaleString('en-IN') })
                                        : t('tw.factSameCost', { km: yearlyKm.toLocaleString('en-IN') })}</p>
                                {/* Interest on this loan less the interest with 20% down (the Down Payment Optimizer's 20% row) */}
                                {downPaymentPct < 20 && (() => {
                                    const la20 = Math.max(0, effectivePrice - Math.round(effectivePrice * 0.2));
                                    const int20 = la20 > 0 && rate > 0 ? calculateReducingEMI(la20, rate, tenureMonths).totalInterest : 0;
                                    return <p>{t('tw.factDp20', { saved: formatINR(Math.max(0, Math.round(totalInterest - int20))) })}</p>;
                                })()}
                                {/* Interest on this loan less the interest on the same loan over 36 months */}
                                {tenureMonths > 36 && loanAmount > 0 && rate > 0 && (
                                    <p>{t('tw.factTenure36', { saved: formatINR(Math.max(0, Math.round(totalInterest - calculateReducingEMI(loanAmount, rate, 36).totalInterest))) })}</p>
                                )}
                            </div>
                        </div>

                        {/* Advisor Tips */}
                        <div className="p-4 rounded-2xl bg-emerald-500/5 border border-emerald-500/20">
                            <div className="flex items-center gap-2 mb-3"><Lightbulb className="w-4 h-4 text-emerald-500" /><h3 className="text-sm font-bold text-emerald-600 dark:text-emerald-400">{t('tw.advisorTips')}</h3></div>
                            <div className="space-y-2 text-[11px] leading-relaxed" style={{ color: c.textSecondary }}>
                                {downPaymentPct < 10 && <p><strong>💰 {t('tw.downPayment')}:</strong> {t('tw.tipDownPaymentDesc')}</p>}
                                {tenureMonths >= 60 && <p><strong>⏰ {t('tw.tipTenureWarn')}:</strong> {t('tw.tipTenureWarnDesc')}</p>}
                                <p><strong>📋 {t('tw.tipDocs')}:</strong> {t('tw.tipDocsDesc')}</p>
                                <p><strong>🔍 {t('tw.tipHidden')}:</strong> {t('tw.tipHiddenDesc')}</p>
                            </div>
                        </div>

                        {/* EV Guide */}
                        {isEV && (
                            <div className="rounded-2xl border shadow-sm overflow-hidden" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <button onClick={() => setShowEvGuide(!showEvGuide)} className="w-full p-4 flex items-center justify-between">
                                    <div className="flex items-center gap-2"><Zap className="w-4 h-4 text-emerald-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('tw.evGuide')}</h3></div>
                                    {showEvGuide ? <ChevronUp size={16} style={{ color: c.textSecondary }} /> : <ChevronDown size={16} style={{ color: c.textSecondary }} />}
                                </button>
                                <AnimatePresence>
                                    {showEvGuide && (
                                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                            <div className="px-4 pb-4 border-t space-y-3 text-[11px] leading-relaxed" style={{ borderColor: c.border, color: c.textSecondary }}>
                                                <p><strong>{t('tw.evRunningCost')}:</strong> {t('tw.evRunningCostDesc')}</p>
                                                <p><strong>{t('tw.evBattery')}:</strong> {t('tw.evBatteryDesc')}</p>
                                                <p><strong>{t('tw.evCharging')}:</strong> {t('tw.evChargingDesc')}</p>
                                                <p><strong>{t('tw.evResale')}:</strong> {t('tw.evResaleDesc')}</p>
                                            </div>
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                            </div>
                        )}

                        {/* Petrol Guide */}
                        {!isEV && (
                            <div className="rounded-2xl border shadow-sm overflow-hidden" style={{ backgroundColor: c.card, borderColor: c.border }}>
                                <button onClick={() => setShowPetrolGuide(!showPetrolGuide)} className="w-full p-4 flex items-center justify-between">
                                    <div className="flex items-center gap-2"><Info className="w-4 h-4 text-blue-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('tw.petrolGuide')}</h3></div>
                                    {showPetrolGuide ? <ChevronUp size={16} style={{ color: c.textSecondary }} /> : <ChevronDown size={16} style={{ color: c.textSecondary }} />}
                                </button>
                                <AnimatePresence>
                                    {showPetrolGuide && (
                                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                            <div className="px-4 pb-4 border-t space-y-3 text-[11px] leading-relaxed" style={{ borderColor: c.border, color: c.textSecondary }}>
                                                <p><strong>{t('tw.petrolFixedRate')}:</strong> {t('tw.petrolFixedRateDesc')}</p>
                                                <p><strong>{t('tw.petrolForeclosure')}:</strong> {t('tw.petrolForeclosureDesc')}</p>
                                                <p><strong>{t('tw.petrolInsBundle')}:</strong> {t('tw.petrolInsBundleDesc')}</p>
                                                <p><strong>{t('tw.petrolAccessories')}:</strong> {t('tw.petrolAccessoriesDesc')}</p>
                                            </div>
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                            </div>
                        )}

                        {/* Borrower Rights */}
                        <div className="rounded-2xl border shadow-sm overflow-hidden" style={{ backgroundColor: c.card, borderColor: c.border }}>
                            <button onClick={() => setShowRights(!showRights)} className="w-full p-4 flex items-center justify-between">
                                <div className="flex items-center gap-2"><Shield className="w-4 h-4 text-blue-500" /><h3 className="text-sm font-bold" style={{ color: c.text }}>{t('tw.yourRights')}</h3></div>
                                {showRights ? <ChevronUp size={16} style={{ color: c.textSecondary }} /> : <ChevronDown size={16} style={{ color: c.textSecondary }} />}
                            </button>
                            <AnimatePresence>
                                {showRights && (
                                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                        <div className="px-4 pb-4 border-t space-y-2 text-[11px]" style={{ borderColor: c.border, color: c.textSecondary }}>
                                            {[
                                                [t('tw.rightApr'), t('tw.rightAprDesc')],
                                                [t('tw.rightInsurance'), t('tw.rightInsuranceDesc')],
                                                [t('tw.rightForeclosure'), t('tw.rightForeclosureDesc')],
                                                [t('tw.rightPrepay'), t('tw.rightPrepayDesc')],
                                                [t('tw.rightFairCode'), t('tw.rightFairCodeDesc')],
                                                [t('tw.rightCredit'), t('tw.rightCreditDesc')],
                                            ].map(([title, desc]) => (
                                                <div key={title} className="flex gap-2"><span className="text-emerald-500 flex-shrink-0">✅</span><p><strong>{title}:</strong> {desc}</p></div>
                                            ))}
                                            <p className="text-[9px] italic mt-2">{t('tw.rbiSource')}</p>
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>

                        {/* Save Calculation */}
                        {isAlreadySaved ? (
                            <div className="flex gap-2">
                                <div className="flex-1 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"><Check size={16} /> {t('common.saved')}</div>
                                <button onClick={handleRemove} aria-label={t('saved.remove')} className="px-4 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-red-500/10 text-red-500 border border-red-500/20"><Trash2 size={16} /></button>
                            </div>
                        ) : (
                            <motion.button whileTap={{ scale: 0.97 }} onClick={handleSave} className="w-full py-3.5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-lg shadow-violet-500/20"><Save size={18} /> {t('tw.saveCalc')}</motion.button>
                        )}

                        {/* Export */}
                        <div className="grid grid-cols-3 gap-2">
                            <button onClick={handlePDF} className="flex items-center justify-center gap-1.5 py-3 rounded-2xl border text-xs font-bold" style={{ borderColor: c.border, color: c.text }}><Download size={14} /> PDF</button>
                            <button onClick={handleExcel} className="flex items-center justify-center gap-1.5 py-3 rounded-2xl border text-xs font-bold" style={{ borderColor: c.border, color: c.text }}><Download size={14} /> XLSX</button>
                            <button onClick={handleShare} className="flex items-center justify-center gap-1.5 py-3 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white text-xs font-bold"><Share2 size={14} /> {t('tw.share')}</button>
                        </div>

                        {/* Save to My Loans */}
                        <div className="p-4 rounded-2xl border shadow-sm" style={{ backgroundColor: c.card, borderColor: c.border }}>
                            {savedLoanId ? (
                                <div className="flex items-center gap-2">
                                    <Check className="w-4 h-4 text-emerald-500" />
                                    <span className="text-sm font-bold text-emerald-500">{t('tw.savedToMyLoans')}</span>
                                    <button onClick={() => navigate(myLoansRoute(savedLoanId))} className="ml-auto text-xs font-bold text-violet-500">{t('tw.viewInMyLoans')}</button>
                                </div>
                            ) : loanProfile ? (
                                <button onClick={() => setShowNameDialog(true)} className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-500/10 text-emerald-500 font-bold text-sm border border-emerald-500/20"><Save size={16} /> {t('tw.saveToMyLoans')}</button>
                            ) : (
                                // No start date: My Loans would have to invent one, so the button asks for it instead.
                                <div className="space-y-2">
                                    <p className="text-[11px] leading-snug" style={{ color: c.textSecondary }}>{t('tracker.saveNeedsDate')}</p>
                                    <button type="button" onClick={() => scrollToId('tracker-card', 'center')} className="w-full min-h-[48px] py-2.5 rounded-xl font-bold text-sm border" style={{ borderColor: c.border, color: c.text }}>{t('tracker.enterStartDate')}</button>
                                </div>
                            )}
                        </div>

                        <SaveNameDialog
                            open={showNameDialog}
                            onClose={() => setShowNameDialog(false)}
                            onConfirm={(name) => handleSaveToMyLoans(name)}
                            defaultName={`${isEV ? t('tw.ev') + ' ' : ''}${t(`tw.seg_${segment.id}`, segment.label)} ${formatINR(loanAmount)}`}
                        />
                    </motion.div>
                )}

                <DisclaimerComponent module="emi" />
            </div>
        </div>
    );
}
