/**
 * The mode a saved or history entry was made in, as the name its button carries on the calculator
 * (the same i18n key), so the Saved and History screens say "Salary Hike · Find New Salary".
 *
 * A calculator with modes stores the mode in `inputValues.mode`; list its values here with the key of
 * the button that opens that mode. Older GST and property entries carry the mode in their
 * calculatorType instead ('GST Calculator (reverse)', 'Land Value').
 */
export const MODE_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    'salary-hike': { findSalary: 'sh.findNewSalary', findHike: 'sh.findHikePct', ctcBreakdown: 'sh.ctcBreakdown', compare: 'sh.compareOffers' },
    'cc-payoff': { manual: 'ccPayoff.manualEntry', saved: 'ccPayoff.loadCards' },
    'income-tax': { monthly: 'tax.monthlySalary', annual: 'tax.annualSalary', ctc: 'tax.ctcMode', payslip: 'tax.payslipMode' },
    'capital-gains': { equity: 'cgt.assetEquity', debtMF: 'cgt.assetDebt', property: 'cgt.assetProperty', gold: 'cgt.assetGold', listed: 'cgt.assetListed' },
    'lrs-tcs': { eduLoan: 'lrs.pEduLoan', eduMedical: 'lrs.pEduMedical', tour: 'lrs.pTour', other: 'lrs.pOther' },
    sip: { basic: 'sip.basicSip', stepup: 'sip.stepUpSip', goal: 'sip.goalSip' },
    stp: { fixed: 'stp.fixed', capital: 'stp.capitalAppreciation', flex: 'stp.flex' },
    prag: { full: 'prag.modeFull', newInvestment: 'prag.modeNewInvestment', partial: 'prag.modePartial' },
    compare: { emi: 'compare.emiLoan', sip: 'compare.sip', fd: 'compare.fixedDeposit' },
    gst: { standard: 'gst.mode_standard', reverse: 'gst.mode_reverse', profit: 'gst.mode_profit', itc: 'gst.mode_itc', invoice: 'gst.mode_invoice' },
    property: { land: 'property.land', flat: 'property.flat', villa: 'property.villa' },
    'two-wheeler-loan': { petrol: 'tw.vt_petrol', electric: 'tw.vt_electric' },
    'home-loan': { reducing: 'emi.reducingBalance', flat: 'emi.flatRate' }, 'personal-loan': { reducing: 'emi.reducingBalance', flat: 'emi.flatRate' }, 'education-loan': { reducing: 'emi.reducingBalance', flat: 'emi.flatRate' }, 'loan-emi': { reducing: 'emi.reducingBalance', flat: 'emi.flatRate' }, 'car-loan': { reducing: 'emi.reducingBalance', flat: 'emi.flatRate' },
    'gold-loan': { byWeight: 'goldLoan.byWeight', byAmount: 'goldLoan.byAmount' },
    fd: { quarterly: 'fd.quarterly', monthly: 'fd.monthly', yearly: 'fd.yearly' },
    'simple-interest': { flat: 'si.flatInterest', simple: 'si.simpleInterest', compound: 'si.compoundInterest' },
    overdraft: { standard: 'od.typeStandard', flexi: 'od.typeFlexi' },
    ppf: { monthly: 'ppf.monthly', quarterly: 'ppf.quarterly', 'half-yearly': 'ppf.halfYearly', yearly: 'ppf.yearly' },
    ssy: { yearly: 'ssy.yearly', monthly: 'ssy.monthlyToggle' },
    'goal-planner': { house: 'goalPlanner.presetHouse', education: 'goalPlanner.presetEducation', retirement: 'goalPlanner.presetRetirement', car: 'goalPlanner.presetCar', custom: 'goalPlanner.presetCustom' },
};

const LEGACY_TYPE_LABELS: Readonly<Record<string, string>> = {
    'GST Calculator (standard)': 'saved.calc.gstStandard',
    'GST Calculator (reverse)': 'saved.calc.gstReverse',
    'GST Calculator (profit)': 'saved.calc.gstProfitMargin',
    'GST Calculator (itc)': 'saved.calc.gstItc',
    'GST Calculator (invoice)': 'saved.calc.gstInvoice',
    'Villa Construction': 'saved.calc.villaConstruction',
    'Land Value': 'saved.calc.landValueCalculator',
    'Flat Price': 'saved.calc.flatPriceCalculator',
    'Live Loan Status': 'saved.calc.loanTracker',
};

/** i18n key of the mode an entry was made in, or undefined when the calculator has one mode. */
export function modeLabelKey(entry: { calculatorId?: string; calculatorType?: string; inputValues?: Record<string, unknown> }): string | undefined {
    const mode = entry.inputValues?.mode;
    const byId = entry.calculatorId ? MODE_LABELS[entry.calculatorId] : undefined;
    if (byId && typeof mode === 'string' && byId[mode]) return byId[mode];
    return entry.calculatorType ? LEGACY_TYPE_LABELS[entry.calculatorType] : undefined;
}
