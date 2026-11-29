import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChevronDown, ChevronUp, Save, Check, ShieldAlert, FileText, ChevronLeft, ChevronRight, Activity, BrainCircuit, Target, BarChart2, Info, Lightbulb, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatINR } from '../utils/calculations';
import { exportToPDF, exportToExcel, getEnglishT } from '../utils/exportReport';
import { useCalculatorStore } from '../store/useCalculatorStore';
import { useLiveStatusStore } from '../store/useLiveStatusStore';
import SaveNameDialog from '../components/SaveNameDialog';
import { DecisionEngine } from '../services/DecisionEngine';
import RiskCategoryTags from '../components/RiskCategoryTags';
import { recommendationText } from '../utils/saveUiLabels';
import DisclaimerComponent from '../components/DisclaimerComponent';
import { useHistoryTracker } from '../hooks/useHistoryTracker';
import DateInput from '../components/DateInput';
import { useSavedPrefill, savedNumber } from '../hooks/useSavedPrefill';
import RemoveSavedSheet from '../components/RemoveSavedSheet';

const fmtINR = (v: number) => formatINR(Math.round(v));

// i18n label of each stored input and result (the Saved and History cards name them as this screen does).
const SAVED_LABELS: Record<string, string> = {
    salary: 'gratuity.lastDrawnSalary', years: 'gratuity.yearsOfService', grossMonthly: 'gratuity.grossMonthly',
    salaryHike: 'gratuity.expectedSalaryHike', projectionYears: 'gratuity.futureProjectionIn',
    gratuity: 'gratuity.estimatedGratuity', payoutYears: 'gratuity.serviceCounted',
};

const ITEMS_PER_PAGE = 10;

// Eligible at 4 years 240 days per Payment of Gratuity Act 1972 (court rulings).
const ELIGIBILITY_YEARS = 4 + 240 / 365;

export default function GratuityCalculator() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { addSaved, removeSaved, savedCalculations } = useCalculatorStore();
    const addProfile = useLiveStatusStore(s => s.addProfile);
    const removeProfile = useLiveStatusStore(s => s.removeProfile);


    const [salary, setSalary] = useState(50000);
    const [years, setYears] = useState(10);
    const [yearsInput, setYearsInput] = useState('10');
    // Joining/leaving dates (user feedback + market research): people know
    // "I joined 20 Mar 2017", not "8.5 years". Dates auto-compute tenure
    // with the Act's rounding rule and auto-detect which law applies
    // (old Act vs Labour Code by the 21 Nov 2025 leaving date).
    const todayIso = new Date().toISOString().slice(0, 10);
    const [joinDate, setJoinDate] = useState('');
    const [leaveDate, setLeaveDate] = useState('');
    const [employerType, setEmployerType] = useState<'Private' | 'Govt'>('Private');
    // Labour Codes (in force 21 Nov 2025): exits on/after that date compute
    // gratuity under the Code on Social Security 2020 — the Sec 2(88)
    // "wages" definition floors the base at 50% of total remuneration when
    // excluded allowances exceed half of gross. Default ON (today > cutover).
    const [newCode, setNewCode] = useState(true);
    const [grossMonthly, setGrossMonthly] = useState(0);
    // Fixed-term employees: gratuity after just 1 year, pro-rata (CoSS).
    const [isFTE, setIsFTE] = useState(false);
    const [salaryHike, setSalaryHike] = useState(5);
    const [projectionYears, setProjectionYears] = useState(5);

    const [showAdvanced, setShowAdvanced] = useState(false);
    const [saved, setSaved] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [askRemove, setAskRemove] = useState(false);
    const [showNameDialog, setShowNameDialog] = useState(false);
    const [currentPage, setCurrentPage] = useState(0);

    // Auto-derive tenure + applicable law whenever dates are set. The years
    // field stays usable for people who prefer typing a number directly.
    useEffect(() => {
        if (!joinDate) return;
        const end = leaveDate || todayIso;
        const j = new Date(joinDate + 'T00:00:00');
        const l = new Date(end + 'T00:00:00');
        if (!(l > j)) return;
        const yrs = Math.round(((l.getTime() - j.getTime()) / 86400000 / 365.25) * 100) / 100;
        setYears(yrs);
        setYearsInput(String(yrs));
        // Exits on/after 21 Nov 2025 fall under the Code on Social Security.
        setNewCode(end >= '2025-11-21');
        setCurrentPage(0);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [joinDate, leaveDate]);

    // Human-readable service breakdown for the transparency note.
    const serviceLabel = useMemo(() => {
        if (!joinDate) return null;
        const end = leaveDate || todayIso;
        const j = new Date(joinDate + 'T00:00:00');
        const l = new Date(end + 'T00:00:00');
        if (!(l > j)) return null;
        let months = (l.getFullYear() - j.getFullYear()) * 12 + (l.getMonth() - j.getMonth());
        if (l.getDate() < j.getDate()) months -= 1;
        const y = Math.floor(months / 12);
        const m = months % 12;
        // Days past the last whole month (joined 1 Mar, left 31 Aug: 5 months and 30 days).
        const lastWholeMonth = new Date(j.getFullYear(), j.getMonth() + months, j.getDate());
        const d = Math.round((l.getTime() - lastWholeMonth.getTime()) / 86400000);
        // Code on Social Security 2020 s.53(2) (and Payment of Gratuity Act 1972 s.4(2)): gratuity is paid
        // "for every completed year of service or part thereof in excess of six months". A part year counts
        // only when it is MORE than six months: 5 years 6 months is 5, 5 years 6 months 1 day is 6.
        const counted = m > 6 || (m === 6 && d > 0) ? y + 1 : y;
        return { y, m, d, counted };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [joinDate, leaveDate]);

    const result = useMemo(() => {
        // Formula: (wage base × 15 × Years of Service) / 26
        // Rounding rule: any fractional period of 6 months or more is a full
        // year; less than 6 months is dropped (unchanged under the Code).
        //
        // Wage base: Basic+DA under the 1972 Act; for exits on/after
        // 21 Nov 2025 the CoSS Sec 2(88) definition floors it at 50% of
        // total remuneration when allowances exceed half of gross.
        const isGovt = employerType === 'Govt';
        // Private (Code on Social Security / 1972 Act): the new-Code 50% wage floor applies. Central Government
        // gratuity is worked on Basic + DA as drawn (CCS (Pension) Rules 2021), so the floor does not apply.
        const wageBase = !isGovt && newCode && grossMonthly > 0
            ? Math.max(salary, grossMonthly * 0.5)
            : salary;
        const floorApplied = wageBase > salary;
        // Eligibility: regular employees 5 years (4y 240d per court rulings); fixed-term employees 1 year
        // pro-rata under the Code. Central Government: at least 5 years' qualifying service.
        const isEligible = isGovt ? years >= 5 : isFTE ? years >= 1 : years >= ELIGIBILITY_YEARS;
        // For payout, apply the half-year rounding rule. For someone at 4y 240d
        // (eligibility crossed but service < 5y), round up to 5 because the
        // Act treats their final year as a full one once 240 days are crossed.
        // s.53(2) of the Code (s.4(2) of the 1972 Act): a part year counts only when it is MORE than six
        // months. With dates, the months and days decide (serviceLabel); typed years: a fraction above 0.5.
        const fullYears = Math.floor(years);
        const fraction = years - fullYears;
        const privateYears = serviceLabel ? serviceLabel.counted : fraction > 0.5 ? fullYears + 1 : fullYears;
        // Central Government (pensionersportal.gov.in, retirement gratuity; CCS (Pension) Rules 2021): ¼ of a
        // month's Basic + DA for each COMPLETED six-monthly period, at most 16½ times Basic + DA, and at most
        // ₹25 lakh from 1 Jan 2024 (DoPPW OM No. 28/03/2024-P&PW (B)/Gratuity/9559 of 30 May 2024, PIB).
        const halfYears = serviceLabel ? Math.floor((serviceLabel.y * 12 + serviceLabel.m) / 6) : Math.floor(years * 2 + 1e-9);
        const govtFormula = (base: number, halves: number) => Math.min(base * 0.25 * halves, base * 16.5);
        const payoutYears = isGovt ? halfYears / 2 : privateYears;
        // Ceilings: ₹20 lakh for employees under the Code (s.53(3), "currently 20 lakhs" per the Labour
        // Ministry FAQ; anything beyond is voluntary ex-gratia); ₹25 lakh for Central Government employees.
        const ceiling = isGovt ? 2500000 : 2000000;
        const formulaGratuity = isEligible ? (isGovt ? govtFormula(wageBase, halfYears) : (wageBase * 15 * privateYears) / 26) : 0;
        const gratuity = Math.min(formulaGratuity, ceiling);
        const capped = formulaGratuity > ceiling;
        // Tax: Government gratuity is fully exempt; for others the exempt limit is ₹20 lakh (s.10(10)(ii)/(iii),
        // incometaxindia.gov.in FAQ: raised from ₹10 lakh to ₹20 lakh by the notification of 29 Mar 2018), which a
        // payout under the ₹20 lakh ceiling never exceeds, so no tax is worked out here.
        const govtExempt = isGovt;
        const exemptionLimit = govtExempt ? Infinity : 2000000;

        // Service Milestones / Year-wise impact
        const yearWiseData = Array.from({ length: Math.ceil(years) }, (_, i) => {
            const yr = i + 1;
            const eligible = isGovt ? yr >= 5 : isFTE ? yr >= 1 : yr >= ELIGIBILITY_YEARS;
            const raw = eligible ? (isGovt ? govtFormula(wageBase, yr * 2) : (wageBase * 15 * yr) / 26) : 0;
            // The same ceiling as the headline: a row never shows more than the law allows.
            return { year: yr, gratuity: Math.min(raw, ceiling), eligible, capped: raw > ceiling };
        });

        // Future Projection — apply the same Act-aligned half-year rounding
        // rule as the headline calculation, so the projection card stays
        // consistent with what the user sees up top.
        const projectedSalary = wageBase * Math.pow(1 + salaryHike / 100, projectionYears);
        const projectedTotalYears = years + projectionYears;
        const projectedFullYears = Math.floor(projectedTotalYears);
        const projectedFraction = projectedTotalYears - projectedFullYears;
        const projectedPayoutYears = projectedFraction > 0.5 ? projectedFullYears + 1 : projectedFullYears;
        const projectedEligible = projectedTotalYears >= (isGovt ? 5 : isFTE ? 1 : ELIGIBILITY_YEARS);
        const projectedGratuity = projectedEligible
            ? Math.min(isGovt ? govtFormula(projectedSalary, Math.floor(projectedTotalYears * 2 + 1e-9)) : (projectedSalary * 15 * projectedPayoutYears) / 26, ceiling)
            : 0;

        // Use standard DecisionEngine
        const recommendation = DecisionEngine.getRecommendation({
            calculatorId: 'Gratuity',
            realReturn: 0, // purely a corpus building, no direct inflation adjusted return calculation
            is80CEligible: false,
            postTaxCAGR: 0, 
            liquidityScore: 10,
            riskLevel: 'Low (Govt backed)'
        });
        
        const riskConfig = DecisionEngine.getRiskConfig('Gratuity');

        return {
            gratuity, exemptionLimit, govtExempt, isGovt, halfYears,
            isEligible, yearWiseData, projectedSalary, projectedTotalYears, projectedGratuity,
            recommendation, riskConfig, wageBase, floorApplied, payoutYears, formulaGratuity, capped
        };
        // employerType was missing from the deps — switching Private/Govt
        // didn't recompute the cap until another input changed.
    }, [salary, years, salaryHike, projectionYears, employerType, newCode, grossMonthly, isFTE, serviceLabel]);

    const suggestedName = `Gratuity — ${formatINR(salary)} × ${years}Y`;

    // Every input, stored with history and Save entries and put back when one is reopened (?saved=<id>).
    const savedInputs = useMemo<Record<string, unknown>>(() => ({
        employerType, salary, years, joinDate, leaveDate, newCode, grossMonthly, isFTE, salaryHike, projectionYears,
    }), [employerType, salary, years, joinDate, leaveDate, newCode, grossMonthly, isFTE, salaryHike, projectionYears]);
    const savedResults = {
        primary: result.gratuity, gratuity: result.gratuity, payoutYears: result.payoutYears,
    };
    const savedMeta = { calculatorId: 'gratuity', labels: SAVED_LABELS };

    useSavedPrefill('gratuity', (v) => {
        if (v.employerType === 'Private' || v.employerType === 'Govt') setEmployerType(v.employerType);
        setSalary(savedNumber(v.salary, salary));
        const iso = (x: unknown) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : '');
        setJoinDate(iso(v.joinDate)); setLeaveDate(iso(v.leaveDate));
        const y = savedNumber(v.years, years);
        setYears(y); setYearsInput(String(y));
        if (typeof v.newCode === 'boolean') setNewCode(v.newCode);
        setGrossMonthly(savedNumber(v.grossMonthly, 0));
        setIsFTE(v.isFTE === true);
        setSalaryHike(savedNumber(v.salaryHike, salaryHike)); setProjectionYears(savedNumber(v.projectionYears, projectionYears));
        setSaved(false);
    });

    useHistoryTracker('Gratuity Calculator', savedInputs, savedResults, result.gratuity, savedMeta);

    // A save with the same inputs already exists (its name aside): show it as saved, and the bin removes it.
    const sameSave = savedCalculations.find((s) => s.calculatorId === 'gratuity' && (() => {
        const { name: _n, ...rest } = (s.inputValues || {}) as Record<string, unknown>;
        return JSON.stringify(rest) === JSON.stringify(savedInputs);
    })());

    const handleSave = (customName: string) => {
        const calcId = crypto.randomUUID();
        addSaved({
            id: calcId,
            ...savedMeta, calculatorType: 'Gratuity Calculator',
            inputValues: { ...savedInputs, name: customName },
            resultValues: savedResults,
            timestamp: Date.now()
        });
        // Mirror into live tracker store so it appears in My Loans
        addProfile({
            id: calcId,
            name: customName,
            calculatorType: 'Gratuity',
            profileData: {
                lastSalary: salary,
                yearsOfService: years,
                gratuity: Math.round(result.gratuity),
                netGratuity: Math.round(result.gratuity),   // tax-free (see result)
                employerType,
                startDate: joinDate || new Date().toISOString().slice(0, 10),
            },
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
        setSaved(true);
        setLastSavedId(calcId);
    };

    const handleRemove = () => {
        const id = lastSavedId ?? sameSave?.id;
        if (id) {
            removeSaved(id);
            removeProfile(id);
            setLastSavedId(null);
            setSaved(false);
        }
    };
    const isSaved = saved || !!sameSave;

    const handlePDFExport = async () => {
        const te = getEnglishT();
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        await exportToPDF({
            title: te('gratuity.reportTitle', 'Gratuity Report'),
            inputs: [
                { label: te('gratuity.lastDrawnSalaryLabel', 'Last Drawn Salary'), value: `₹${Math.round(salary).toLocaleString('en-IN')}` },
                { label: te('gratuity.yearsOfServiceLabel', 'Years of Service'), value: `${years} ${te('gratuity.yearsUnit', 'years')}` },
                { label: te('gratuity.serviceCounted', 'Service counted'), value: `${result.payoutYears} ${te('gratuity.yearsUnit', 'years')}` },
                { label: te('gratuity.employerTypeLabel', 'Employer Type'), value: employerType === 'Govt' ? te('gratuity.govtSector', 'Government Sector') : te('gratuity.privateSector', 'Private Sector') },
            ],
            results: [
                { label: te('gratuity.estimatedGratuityLabel', 'Estimated Gratuity'), value: `₹${Math.round(result.gratuity).toLocaleString('en-IN')}` },
                { label: te('gratuity.taxExemptionLimitLabel', 'Tax Exemption Limit'), value: result.govtExempt ? te('gratuity.fullyExempt', 'Fully exempt') : `₹${Math.round(result.exemptionLimit).toLocaleString('en-IN')}` },
                { label: te('gratuity.taxLabel', 'Tax'), value: result.govtExempt ? te('gratuity.govtFullyExempt', 'Fully exempt') : te('gratuity.taxFreeWithin', 'Gratuity up to Rs 20 lakh is tax-free; this payout is within it.') },
                { label: te('gratuity.eligibilityLabel', 'Eligibility'), value: result.isEligible ? te('gratuity.eligible', 'Eligible') : te('gratuity.notEligibleShort', 'Not Eligible') },
            ],
            projectionTitle: te('gratuity.yearWiseServiceImpact', 'Year-wise Service Impact'),
            projectionColumns: [te('gratuity.yearOfServiceCol', 'Year of Service'), te('gratuity.gratuityAmountCol', 'Gratuity Amount'), te('gratuity.eligibilityCol', 'Eligibility')],
            projectionRows: result.yearWiseData.map((r: any) => [
                te('gratuity.yearN', `Year ${r.year}`, { n: r.year }),
                `₹${Math.round(r.gratuity).toLocaleString('en-IN')}${r.capped ? ` ${te('gratuity.ceilingReached', '(ceiling reached)')}` : ''}`,
                r.eligible ? te('gratuity.eligible', 'Eligible') : te('gratuity.notEligibleLabel', 'Not Eligible'),
            ]),
            filename: `FinCalix_Gratuity_Report_${tag}`,
        });
    };

    const handleExcelExport = async () => {
        const te = getEnglishT();
        const dt = new Date();
        const tag = `${String(dt.getDate()).padStart(2,'0')}${String(dt.getMonth()+1).padStart(2,'0')}${dt.getFullYear()}`;
        await exportToExcel({
            title: te('gratuity.reportTitle', 'Gratuity Report'),
            inputs: [
                { label: te('gratuity.lastDrawnSalaryLabel', 'Last Drawn Salary'), value: `₹${Math.round(salary).toLocaleString('en-IN')}` },
                { label: te('gratuity.yearsOfServiceLabel', 'Years of Service'), value: `${years} ${te('gratuity.yearsUnit', 'years')}` },
                { label: te('gratuity.employerTypeLabel', 'Employer Type'), value: employerType === 'Govt' ? te('gratuity.govtSector', 'Government Sector') : te('gratuity.privateSector', 'Private Sector') },
            ],
            results: [
                { label: te('gratuity.estimatedGratuityLabel', 'Estimated Gratuity'), value: String(Math.round(result.gratuity)) },
                { label: te('gratuity.taxLabel', 'Tax'), value: result.govtExempt ? te('gratuity.govtFullyExempt', 'Fully exempt') : te('gratuity.taxFreeWithin', 'Gratuity up to Rs 20 lakh is tax-free; this payout is within it.') },
                { label: te('gratuity.eligibilityLabel', 'Eligibility'), value: result.isEligible ? te('gratuity.eligible', 'Eligible') : te('gratuity.notEligibleShort', 'Not Eligible') },
            ],
            projectionTitle: te('gratuity.yearWiseServiceImpact', 'Year-wise Service Impact'),
            projectionColumns: [te('gratuity.yearOfServiceCol', 'Year of Service'), te('gratuity.gratuityAmountCol', 'Gratuity Amount'), te('gratuity.eligibilityCol', 'Eligibility')],
            projectionRows: result.yearWiseData.map((r: any) => [
                te('gratuity.yearN', `Year ${r.year}`, { n: r.year }),
                Math.round(r.gratuity),
                r.eligible ? te('gratuity.eligible', 'Eligible') : te('gratuity.notEligibleLabel', 'Not Eligible'),
            ]),
            filename: `FinCalix_Gratuity_Report_${tag}`,
        });
    };

    const totalPages = Math.ceil(result.yearWiseData.length / ITEMS_PER_PAGE);
    const paginatedYears = result.yearWiseData.slice(
        currentPage * ITEMS_PER_PAGE,
        (currentPage + 1) * ITEMS_PER_PAGE
    );

    const inputCls = "w-full bg-card border border-border rounded-xl px-4 py-3 text-foreground text-base font-semibold focus:outline-none focus:border-brand-blue";

    return (
        <div className="min-h-dvh bg-background" style={{ maxWidth: 428, margin: '0 auto' }}>
            <div className="sticky top-0 z-10 bg-background px-4 pt-14 pb-3 border-b border-border">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                            <ArrowLeft size={18} className="text-muted-foreground" />
                        </button>
                        <div>
                            <h1 className="text-lg font-bold text-foreground">{t('gratuity.title')}</h1>
                            <p className="text-muted-foreground text-xs">{t('gratuity.subtitle')}</p>
                            <div className="mt-1">
                                <RiskCategoryTags risk={result.riskConfig.risk} categories={result.riskConfig.categories} />
                            </div>
                        </div>
                    </div>
                    {isSaved ? (
                        <div className="flex gap-1">
                            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500" role="img" aria-label={t('common.saved')}>
                                <Check size={18} />
                            </div>
                            <button onClick={() => setAskRemove(true)} aria-label={t('common.remove')} className="p-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 transition-all active:scale-95">
                                <Trash2 size={18} />
                            </button>
                        </div>
                    ) : (
                        <button onClick={() => setShowNameDialog(true)} aria-label={t('common.save')} className="p-2 rounded-xl bg-card border border-border text-brand-blue">
                            <Save size={18} />
                        </button>
                    )}
                </div>
            </div>

            {/* The bin removes the saved calculation (and its My Loans entry): it asks first, Cancel keeps it. */}
            <RemoveSavedSheet open={askRemove} name={(sameSave?.inputValues?.name as string) || t('gratuity.title')}
                onConfirm={() => { setAskRemove(false); handleRemove(); }} onCancel={() => setAskRemove(false)} />

            <SaveNameDialog
                open={showNameDialog}
                onClose={() => setShowNameDialog(false)}
                onConfirm={(name) => handleSave(name)}
                defaultName={suggestedName}
            />


            <div className="px-4 pt-5 pb-28 space-y-4">
                {/* Inputs */}
                <div className="space-y-3">
                    <div>
                        <label className="text-muted-foreground text-xs font-medium mb-2 block">{t('gratuity.employerType')}</label>
                        <div className="flex bg-muted/30 p-1 rounded-xl border border-border">
                            {(['Private', 'Govt'] as const).map(type => (
                                <button
                                    key={type}
                                    onClick={() => setEmployerType(type)}
                                    className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${
                                        employerType === type 
                                            ? 'bg-background text-brand-blue shadow-sm border border-border' 
                                            : 'text-muted-foreground hover:text-foreground'
                                    }`}
                                >
                                    {t(`gratuity.${type.toLowerCase()}Sector`)}
                                </button>
                            ))}
                        </div>
                        {employerType === 'Govt' && (
                            <>
                                <p className="text-brand-green text-[10px] mt-1.5 font-semibold">{t('gratuity.govtExemptNote')}</p>
                                {/* The rule this option uses, and where it comes from (also the "Official source" rows below). */}
                                <p className="text-muted-foreground text-[10px] mt-1 leading-snug" data-govt-rule>{t('gratuity.govtRuleNote')}</p>
                            </>
                        )}
                    </div>
                    <div>
                        <label htmlFor="gratuity-salary" className="text-muted-foreground text-xs font-medium mb-1 block">{t('gratuity.lastDrawnSalary')}</label>
                        <p className="text-muted-foreground text-[10px] mb-1">{t('gratuity.monthlyBasicDA')}</p>
                        <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">₹</span>
                            <input id="gratuity-salary" type="number" value={salary} onChange={e => setSalary(Number(e.target.value) || 0)} className={inputCls + " pl-8"} />
                        </div>
                    </div>

                    {/* New Labour Code (in force 21 Nov 2025) — 50% wage floor. Not for Central Government
                        employees, whose gratuity follows the CCS (Pension) Rules. */}
                    {employerType !== 'Govt' && <div className="rounded-xl border border-slate-200 dark:border-white/10 p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                            <div className="flex-1">
                                <p className="text-foreground text-xs font-semibold">{t('gratuity.newCodeToggle', 'Leaving on/after 21 Nov 2025 (new Labour Code)')}</p>
                                <p className="text-muted-foreground text-[10px] mt-0.5">{t('gratuity.newCodeDesc', 'Exits after this date use the Code on Social Security: the gratuity base is at least 50% of your total monthly salary when Basic+DA is below half of gross.')}</p>
                            </div>
                            <button role="switch" aria-checked={newCode} aria-label={t('gratuity.newCodeToggle', 'Leaving on/after 21 Nov 2025 (new Labour Code)')} onClick={() => setNewCode(v => !v)} className={`w-11 h-6 rounded-full p-0.5 transition-colors flex-shrink-0 ${newCode ? 'bg-brand-green' : 'bg-slate-400 dark:bg-slate-600'}`}>
                                <div className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${newCode ? 'translate-x-5' : ''}`} />
                            </button>
                        </div>
                        {newCode && (
                            <div>
                                <label className="text-muted-foreground text-xs font-medium mb-1 block">{t('gratuity.grossMonthly', 'Total monthly gross salary (optional)')}</label>
                                <div className="relative">
                                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">₹</span>
                                    <input type="number" value={grossMonthly || ''} placeholder="0" onChange={e => setGrossMonthly(Number(e.target.value) || 0)} className={inputCls + " pl-8"} />
                                </div>
                                {result.floorApplied && (
                                    <p className="text-emerald-600 dark:text-emerald-400 text-[10px] mt-1 font-medium">
                                        {t('gratuity.floorNote', 'New-Code wage floor applied: base raised to {{base}} (50% of gross) since Basic+DA is below half of your total salary.', { base: fmtINR(result.wageBase) })}
                                    </p>
                                )}
                            </div>
                        )}
                        <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-white/10">
                            <div className="flex-1">
                                <p className="text-foreground text-xs font-semibold">{t('gratuity.fteToggle', 'Fixed-term contract employee')}</p>
                                <p className="text-muted-foreground text-[10px] mt-0.5">{t('gratuity.fteDesc', 'Under the new Code, fixed-term employees get gratuity after just 1 year of service (no 5-year wait).')}</p>
                            </div>
                            <button role="switch" aria-checked={isFTE} aria-label={t('gratuity.fteToggle', 'Fixed-term contract employee')} onClick={() => setIsFTE(v => !v)} className={`w-11 h-6 rounded-full p-0.5 transition-colors flex-shrink-0 ${isFTE ? 'bg-brand-green' : 'bg-slate-400 dark:bg-slate-600'}`}>
                                <div className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${isFTE ? 'translate-x-5' : ''}`} />
                            </button>
                        </div>
                    </div>}
                    {/* Service period by DATES — people know "I joined
                        20 Mar 2017", not "8.5 years". Dates auto-compute
                        tenure with the 6-month rounding rule and auto-pick
                        old Act vs Labour Code from the leaving date. */}
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="text-muted-foreground text-xs font-medium mb-1 block">{t('gratuity.joinDate', 'Date of joining')}</label>
                            <DateInput value={joinDate} onChange={setJoinDate} max={todayIso} className={inputCls + " text-left"} />
                        </div>
                        <div>
                            <label className="text-muted-foreground text-xs font-medium mb-1 block">{t('gratuity.leaveDate', 'Date of leaving')}</label>
                            <DateInput value={leaveDate} onChange={setLeaveDate} className={inputCls + " text-left"} />
                            <p className="text-[10px] text-muted-foreground mt-1">{t('gratuity.leaveDateHint', 'Leave empty for "as of today"')}</p>
                        </div>
                    </div>
                    {serviceLabel && (
                        <p className="text-[11px] font-medium text-brand-blue -mt-1">
                            {t('gratuity.serviceComputed', serviceLabel)}
                        </p>
                    )}
                    <div>
                        <label htmlFor="gratuity-years" className="text-muted-foreground text-xs font-medium mb-1 block">{t('gratuity.yearsOfService')}</label>
                        <p className="text-muted-foreground text-[10px] mb-1">{joinDate ? t('gratuity.yearsAuto', 'Auto-calculated from your dates — clear the joining date to type manually') : t('gratuity.yearsNote')}</p>
                        <div className="relative">
                            <input id="gratuity-years" type="text" inputMode="decimal" value={yearsInput} disabled={!!joinDate} onChange={e => {
                                const v = e.target.value;
                                if (/^\d*\.?\d*$/.test(v)) {
                                    setYearsInput(v);
                                    const num = parseFloat(v);
                                    if (!isNaN(num) && num >= 0.5) { setYears(num); setCurrentPage(0); }
                                }
                            }} onBlur={() => {
                                if (joinDate) return;
                                const num = Math.max(0.5, parseFloat(yearsInput) || 1);
                                setYears(num);
                                setYearsInput(String(num));
                            }} className={inputCls + " pr-16" + (joinDate ? " opacity-60" : "")} />
                            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">{t('gratuity.years')}</span>
                        </div>
                    </div>
                </div>

                {/* Saved confirmation + view in My Loans */}
                {isSaved && (
                    <div className="flex gap-2">
                        <div className="flex-1 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                            <Check size={16} /> {t('common.saved')}
                        </div>
                        <button onClick={() => navigate('/my-loans')}
                            className="px-4 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 bg-brand-blue/10 text-brand-blue border border-brand-blue/20 transition-all active:scale-95">
                            {t('common.viewInMyLoans', 'View')}
                        </button>
                    </div>
                )}

                {/* Primary Result Widget */}
                <div className={`rounded-2xl border p-5 transition-colors ${!result.isEligible ? 'bg-red-500/10 border-red-500/30' : 'bg-gradient-to-br from-brand-blue/20 to-blue-500/10 border-brand-blue/30'}`}>
                    {!result.isEligible ? (
                        <div className="flex items-start gap-3 mb-2">
                            <ShieldAlert size={20} className="text-red-500 mt-1 shrink-0" />
                            <div>
                                <p className="text-red-500 font-bold">{t('gratuity.notEligible')}</p>
                                <p className="text-red-500 text-xs">{t('gratuity.notEligibleDesc')}</p>
                            </div>
                        </div>
                    ) : (
                        <>
                            {/* On the tinted card: secondary text for labels and a darker green, so both pass in the light theme. */}
                            <p className="text-slate-400 text-xs font-medium mb-1">{t('gratuity.estimatedGratuity')}</p>
                            <p className="text-foreground font-bold text-3xl">{fmtINR(result.gratuity)}</p>
                            <div className="mt-3 grid grid-cols-2 gap-3">
                                <div>
                                    {/* The years the payout is worked on (a part year counts only above 6 months). */}
                                    <p className="text-slate-400 text-[11px]">{t('gratuity.serviceCounted')}</p>
                                    <p className="text-foreground font-bold text-base">{result.payoutYears} {t('gratuity.years')}</p>
                                </div>
                                <div>
                                    <p className="text-slate-400 text-[11px]">{t('gratuity.taxExemption')}</p>
                                    <p className="text-emerald-800 dark:text-emerald-400 font-bold text-base">{result.govtExempt ? t('gratuity.fullyTaxFree') : t('gratuity.upTo25Lakh')}</p>
                                </div>
                            </div>
                        </>
                    )}
                </div>

                {/* Advanced Details Collapsible */}
                <div className="rounded-2xl border border-border bg-card overflow-hidden">
                    <button onClick={() => setShowAdvanced(p => !p)} className="w-full flex items-center justify-between p-4 bg-muted/30">
                        <div className="flex items-center gap-2">
                            <BrainCircuit size={18} className="text-brand-blue" />
                            <span className="text-foreground font-semibold text-sm">{t('gratuity.decisionAnalytics')}</span>
                        </div>
                        {showAdvanced ? <ChevronUp size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                    </button>
                    
                    <AnimatePresence initial={false}>
                        {showAdvanced && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
                                <div className="px-4 pb-4 space-y-6 pt-2">
                                    
                                    {/* Action Buttons */}
                                    <div className="flex items-center justify-end gap-2 border-b border-border pb-4">
                                        <button onClick={handlePDFExport} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-blue/10 text-brand-blue text-xs font-medium hover:bg-brand-blue/20 transition-colors">
                                            <FileText size={14} /> {t('gratuity.exportPDF')}
                                        </button>
                                        <button onClick={handleExcelExport} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-blue/10 text-brand-blue text-xs font-medium hover:bg-brand-blue/20 transition-colors">
                                            <FileText size={14} /> {t('gratuity.exportExcel')}
                                        </button>
                                    </div>

                                    {/* Smart Insights */}
                                    <div className="space-y-3">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <Lightbulb size={14} className="text-brand-blue" /> {t('gratuity.finalRecommendation')}
                                        </h3>
                                        <div className={`p-4 rounded-xl border ${
                                            result.recommendation.status === 'success' ? 'bg-brand-green/10 border-brand-green/20' :
                                            result.recommendation.status === 'warning' ? 'bg-orange-500/10 border-orange-500/20' :
                                            'bg-brand-blue/10 border-brand-blue/20'
                                        }`}>
                                            <h4 className={`text-sm font-bold mb-1 ${
                                                result.recommendation.status === 'success' ? 'text-brand-green' :
                                                result.recommendation.status === 'warning' ? 'text-orange-600 dark:text-orange-400' :
                                                'text-brand-blue'
                                            }`}>
                                                {recommendationText(result.recommendation).title}
                                            </h4>
                                            <p className="text-xs text-foreground/80 leading-relaxed">
                                                {recommendationText(result.recommendation).description}
                                            </p>
                                        </div>
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2 mt-4">
                                            <Activity size={14} /> {t('gratuity.smartInsights')}
                                        </h3>
                                        <div className="grid gap-2">
                                            {!result.isEligible && (
                                                <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/20 flex gap-3">
                                                    <Info size={16} className="text-orange-500 shrink-0" />
                                                    <p className="text-xs font-medium text-orange-600 dark:text-orange-400">{t('gratuity.completeMoreYears', { years: Math.max(0, ELIGIBILITY_YEARS - years).toFixed(1) })}</p>
                                                </div>
                                            )}
                                            {result.isEligible && (
                                                <div className="p-3 rounded-xl bg-brand-green/10 border border-brand-green/20 flex gap-3">
                                                    <Check size={16} className="text-brand-green shrink-0 mt-0.5" />
                                                    <p className="text-xs font-medium text-brand-green">
                                                        {t('gratuity.entireGratuityTaxFree')} {employerType === 'Govt' ? t('gratuity.govtFullyExempt') : t('gratuity.under25LakhLimit')}.
                                                    </p>
                                                </div>
                                            )}
                                            <div className="p-3 rounded-xl bg-brand-blue/10 border border-brand-blue/20 flex gap-3">
                                                <Target size={16} className="text-brand-blue shrink-0 mt-0.5" />
                                                <p className="text-xs font-medium text-brand-blue">{t('gratuity.salaryOnlyBasicDA')}</p>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Formula detailed breakdown */}
                                    {result.isEligible && (
                                        <div className="p-4 rounded-xl bg-muted/50 border border-border">
                                            <p className="text-muted-foreground text-xs font-semibold mb-3">{t('gratuity.formulaBreakdown')}</p>
                                            {result.isGovt ? (
                                                // Central Government: ¼ of Basic + DA per completed six months, at most 16½ times.
                                                <p className="text-muted-foreground text-[11px]" data-govt-formula>
                                                    {t('gratuity.govtFormulaLine', { base: fmtINR(result.wageBase), halves: result.halfYears })}
                                                </p>
                                            ) : (
                                                <>
                                                    <p className="text-foreground text-xs font-mono mb-2">
                                                        = ({t('gratuity.salary')} × 15 × {t('gratuity.yearsLabel')}) / 26
                                                    </p>
                                                    {/* The figures the result is worked on: the wage base after the new-Code floor and the counted years. */}
                                                    <p className="text-muted-foreground text-[11px]">
                                                        = ({fmtINR(result.wageBase)} × 15 {t('gratuity.days')} × {result.payoutYears} {t('gratuity.years')}) / 26 {t('gratuity.workingDays')}
                                                    </p>
                                                </>
                                            )}
                                            {!result.isGovt && result.payoutYears !== years && (
                                                <p className="text-muted-foreground text-[10px] mt-1">{t('gratuity.yearsCountedNote', { years, counted: result.payoutYears })}</p>
                                            )}
                                            <div className="mt-3 pt-3 border-t border-border/50">
                                                <p className="text-foreground font-semibold text-sm">= {fmtINR(result.formulaGratuity)}</p>
                                                {result.capped && (
                                                    <p className="text-muted-foreground text-[10px] mt-1">{result.isGovt ? t('gratuity.cappedNoteGovt', { amount: fmtINR(result.gratuity) }) : t('gratuity.cappedNote', { amount: fmtINR(result.gratuity) })}</p>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Tax Engine */}
                                    {result.isEligible && (
                                        <div className="space-y-3 pt-2">
                                            <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                                <BarChart2 size={14} /> {t('gratuity.taxCalculation')}
                                            </h3>
                                            {/* No income or regime to enter: a payout within the ₹20 lakh ceiling is fully within the
                                                ₹20 lakh exemption (s.10(10)), and Government gratuity is fully exempt, so the tax is always nil. */}
                                            <div className="space-y-2 bg-background p-3 rounded-xl border border-border">
                                                {[
                                                    { label: t('gratuity.calculatedGratuity'), val: result.gratuity },
                                                    { label: t('gratuity.exemptionLimit'), val: result.exemptionLimit, green: true, text: result.govtExempt ? t('gratuity.fullyExempt') : undefined },
                                                ].map(({ label, val, green, text }: { label: string; val: number; green?: boolean; text?: string }, idx) => (
                                                    <div key={idx} className="flex justify-between items-center py-1">
                                                        <span className="text-[11px] text-muted-foreground">{label}</span>
                                                        <span className={`text-[11px] font-mono ${green ? 'text-brand-green font-bold' : 'text-foreground font-medium'}`}>{text ?? fmtINR(val)}</span>
                                                    </div>
                                                ))}
                                                <p className="text-[11px] text-foreground pt-1 border-t border-border/50" data-tax-line>
                                                    {result.govtExempt ? t('gratuity.govtFullyExempt') : t('gratuity.taxFreeWithin')}
                                                </p>
                                            </div>
                                        </div>
                                    )}

                                    {/* Future Projection Simulator */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                                            <Activity size={14} /> {t('gratuity.futureSimulator')}
                                        </h3>
                                        <div className="p-4 rounded-xl bg-muted/50 border border-border space-y-4">
                                            <div className="grid grid-cols-2 gap-3">
                                                <div>
                                                    <label className="text-muted-foreground text-[10px] font-medium block mb-1">{t('gratuity.expectedSalaryHike')}</label>
                                                    <div className="relative">
                                                        <input type="number" value={salaryHike} onChange={e => setSalaryHike(Number(e.target.value) || 0)} className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-foreground text-xs font-semibold focus:outline-none focus:border-brand-blue pr-6" />
                                                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground text-[10px]">%</span>
                                                    </div>
                                                </div>
                                                <div>
                                                    <label className="text-muted-foreground text-[10px] font-medium block mb-1">{t('gratuity.futureProjectionIn')}</label>
                                                    <div className="relative">
                                                        <input type="number" value={projectionYears} onChange={e => setProjectionYears(Number(e.target.value) || 0)} className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-foreground text-xs font-semibold focus:outline-none focus:border-brand-blue pr-8" />
                                                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground text-[10px]">{t('gratuity.years')}</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="bg-background rounded-lg p-3 border border-border">
                                                <div className="flex justify-between items-center mb-1">
                                                    <span className="text-muted-foreground text-[11px]">{t('gratuity.futureSalary')}</span>
                                                    <span className="text-foreground text-xs font-bold">{fmtINR(result.projectedSalary)}</span>
                                                </div>
                                                <div className="flex justify-between items-center mb-2">
                                                    <span className="text-muted-foreground text-[11px]">{t('gratuity.totalServiceThen')}</span>
                                                    <span className="text-foreground text-xs font-bold">{result.projectedTotalYears} {t('gratuity.years')}</span>
                                                </div>
                                                <div className="flex justify-between items-center pt-2 border-t border-border">
                                                    <span className="text-foreground text-xs font-semibold">{t('gratuity.futureGratuity')}</span>
                                                    <span className="text-brand-blue text-sm font-black">{fmtINR(result.projectedGratuity)}</span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Year-Wise Service Track */}
                                    <div className="space-y-3 pt-2">
                                        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{t('gratuity.yearByYearImpact')}</h3>
                                        <div className="rounded-xl overflow-hidden border border-border">
                                            <div className="grid grid-cols-3 bg-muted px-3 py-2">
                                                <p className="text-muted-foreground text-[10px] font-bold">{t('gratuity.yearHeader')}</p>
                                                <p className="text-muted-foreground text-[10px] font-bold">{t('gratuity.eligibleHeader')}</p>
                                                <p className="text-muted-foreground text-[10px] font-bold text-right">{t('gratuity.gratuityHeader')}</p>
                                            </div>
                                            {paginatedYears.map((row, i) => (
                                                <div key={row.year} className={`grid grid-cols-3 px-3 py-2 text-[11px] ${i % 2 === 0 ? 'bg-background' : 'bg-muted/30'}`}>
                                                    <p className="text-foreground font-medium">{t('gratuity.yearN', { n: row.year })}</p>
                                                    <p className={row.eligible ? "text-brand-green font-medium" : "text-red-400"}>{row.eligible ? t('gratuity.yes') : t('gratuity.no')}</p>
                                                    <p className="text-foreground font-mono font-medium text-right">{fmtINR(row.gratuity)}{row.capped ? <span className="block text-[9px] font-sans text-muted-foreground">{t('gratuity.ceilingReached')}</span> : null}</p>
                                                </div>
                                            ))}
                                        </div>
                                        {/* Pagination */}
                                        {totalPages > 1 && (
                                            <div className="flex items-center justify-between pt-2">
                                                <button
                                                    aria-label={t('gratuity.prevPage')}
                                                    onClick={() => setCurrentPage(p => Math.max(0, p - 1))}
                                                    disabled={currentPage === 0}
                                                    className="p-1 rounded-lg hover:bg-muted disabled:opacity-50"
                                                >
                                                    <ChevronLeft size={16} />
                                                </button>
                                                <span className="text-[10px] text-muted-foreground font-medium">
                                                    {t('gratuity.pageOf', { current: currentPage + 1, total: totalPages })}
                                                </span>
                                                <button
                                                    aria-label={t('gratuity.nextPage')}
                                                    onClick={() => setCurrentPage(p => Math.min(totalPages - 1, p + 1))}
                                                    disabled={currentPage === totalPages - 1}
                                                    className="p-1 rounded-lg hover:bg-muted disabled:opacity-50"
                                                >
                                                    <ChevronRight size={16} />
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </div>

            <DisclaimerComponent module="gratuity" />
        </div>
    );
}
