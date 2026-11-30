// Two-wheeler loan calculator (/two-wheeler-loan → src/pages/TwoWheelerLoanCalculator.tsx).
// The loan is worked out from the price: on-road = ex-showroom + RTO + first-year insurance + handling
// + accessories; less the EV subsidy that applies; down payment = the % of that price; loan = the rest.
// Defaults on screen: RTO 10% of ex-showroom (2% for an EV), insurance 3%, handling ₹2,500.
// PM E-DRIVE (central): ₹2,500 per kWh, at most ₹5,000, only up to ₹1.5 lakh price, till 31 Mar 2028.
// Dealers usually quote an EV price with that subsidy already taken off: the screen asks, default Yes,
// and takes it off only on No. A state subsidy is only the amount the user types (default 0).
// True cost of ownership = down payment + all EMIs + processing fee + fuel + service + insurance over
// the tenure; fuel = km a year / mileage x petrol price (EV: / 35 km per unit x electricity price).

const TOOL = 'two-wheeler';
const ROUTE = '/two-wheeler-loan';

const exactEmi = (P, a, n) => { const r = a / 1200; const f = (1 + r) ** n; return P * r * f / (f - 1); };
function loan(P, a, n) {
    const r = a / 1200, E = Math.round(exactEmi(P, a, n));
    let bal = P, tot = 0;
    for (let m = 1; m <= n; m++) {
        if (bal <= 0) break;
        const int = bal * r;
        const clears = m === n || E - int >= bal;
        const prin = clears ? bal : E - int;
        tot += Math.round(prin + int);
        bal = clears ? 0 : bal - prin;
    }
    return { emi: E, totalPayment: tot, totalInterest: tot - P };
}
function price(ex, { ev = false, dpPct = 10, central = 0, state = 0 } = {}) {
    const rto = Math.round(ex * (ev ? 0.02 : 0.10));
    const ins = Math.round(ex * 0.03);
    const onRoad = ex + rto + ins + 2500;
    const eff = onRoad - central - state;
    const dp = Math.round(eff * dpPct / 100);
    return { rto, ins, onRoad, eff, dp, loan: eff - dp };
}
const TENURE_BTN = { 12: '1yr', 24: '2yr', 36: '3yr', 48: '4yr', 60: '5yr' };
const CALC = { tap: 'Calculate EMI & Total Cost' };

function petrolCase(name, ex, a, n, dpPct = 10, more = {}) {
    const p = price(ex, { dpPct });
    const l = loan(p.loan, a, n);
    return {
        tool: TOOL, route: ROUTE, mode: 'Petrol', name,
        steps: [
            { set: ['Ex-showroom Price', ex] },
            { set: ['Down Payment', dpPct] },
            { set: ['Interest Rate', a] },
            { tap: TENURE_BTN[n] },
            CALC,
        ],
        expect: [
            { label: 'On-Road Price', at: 2, value: p.onRoad },
            { label: 'Monthly EMI', value: l.emi },
            { label: 'Loan Amount', value: p.loan },
            { label: 'Total Interest', value: l.totalInterest, tol: 2 },
            { label: 'Total Payment', value: l.totalPayment, tol: 2 },
            ...(more.expect || []),
        ],
        ...(more.see ? { see: more.see } : {}),
    };
}

// EV with a 3 kWh battery at ₹1,20,000: central subsidy min(3 x 2,500, 5,000) = ₹5,000
const EV = price(120000, { ev: true, central: 5000 });          // subsidy NOT in the showroom price
const EVL = loan(EV.loan, 11.5, 36);
const EV0 = price(120000, { ev: true });                         // subsidy already in the price (default)
const EV0L = loan(EV0.loan, 11.5, 36);

// ₹1,00,000 petrol bike (mid commuter: 52 km a litre, service ₹4,500 and insurance ₹4,000 a year), 3 years
// The processing fee is a lender fee: 0 unless the user types it (owner, G2-37).
function ownership(ex, petrol = 107, { mileage = 52, service = 4500, insurance = 4000, km = 8000, years = 3, fee = 0 } = {}) {
    const p = price(ex);
    const l = loan(p.loan, 11.5, years * 12);
    const fuel = Math.round(km / mileage * petrol * years);
    // Insurance: the first year is in the on-road price already (paid via down payment + loan), so only
    // the years after the first are added (N3; before, all years were added again).
    return { fuel, insuranceLater: insurance * (years - 1), total: Math.round(p.dp + l.totalPayment + fee + km / mileage * petrol * years + service * years + insurance * (years - 1)) };
}
const OWN = ownership(100000);
const OWN100 = ownership(100000, 100);
const OWN40 = ownership(100000, 107, { mileage: 40 });
const OWNFEE = ownership(100000, 107, { fee: 1500 });

// Running cost over the tenure, petrol vs electric (₹90,000 petrol bike, mid commuter, 3 years, 8,000 km):
// petrol = fuel (8,000 / 52 x ₹107 a year) + service ₹4,500 + insurance ₹4,000 a year;
// electric = 8,000 / 35 km a unit x ₹8 + service ₹1,500 + insurance ₹2,500 a year (budget EV figures).
function runningGap(km = 8000, years = 3, { mileage = 52, petrol = 107, kmUnit = 35, power = 8 } = {}) {
    const p = Math.round(km / mileage * petrol * years) + 4500 * years + 4000 * years;
    const e = Math.round(km / kmUnit * power * years) + 1500 * years + 2500 * years;
    return p - e;
}
// "A 36 month tenure saves": interest over 60 months less interest over 36 months, same loan
const L60 = loan(price(90000).loan, 11.5, 60), L36 = loan(price(90000).loan, 11.5, 36);

// Reopening saved items
const R1 = price(150000, { dpPct: 20 });
const R1L = loan(R1.loan, 12, 24);
const R2 = price(140000, { ev: true, central: 5000, state: 2000 });

// "Increase down payment to 20%": what moving from 10% to 20% really saves
const base10 = price(90000, { dpPct: 10 }), base20 = price(90000, { dpPct: 20 });
const save10to20 = loan(base10.loan, 11.5, 36).totalInterest - loan(base20.loan, 11.5, 36).totalInterest;

// Extra ₹1,000 a month on the 10% loan
function extra(P, a, n, E) {
    const r = a / 1200; let bal = P, k = 0, int = 0;
    while (bal > 0 && k < n) { const i = bal * r; const pr = E - i; if (pr <= 0) break; bal = Math.max(0, bal - pr); int += i; k++; }
    return { months: k, interest: int };
}
const L10 = loan(base10.loan, 11.5, 36);
const X = extra(base10.loan, 11.5, 36, L10.emi + 1000);

export default [
    petrolCase('typical: ₹90,000 ex-showroom, 10% down, 11.5% for 3 years', 90000, 11.5, 36),
    petrolCase('very small: lowest price ₹20,000, 50% down, 1 year', 20000, 12, 12, 50),
    petrolCase('very large: ₹5,00,000, highest rate 36%, 5 years', 500000, 36, 60),
    petrolCase('boundary: no down payment, the loan is the whole price', 150000, 11.5, 48, 0, { see: ['The loan covers almost the full price.'] }),
    {
        tool: TOOL, route: ROUTE, mode: 'Petrol', name: 'blank price falls back to ₹20,000, no NaN',
        steps: [{ set: ['Ex-showroom Price', ''] }, CALC],
        expect: [{ label: 'Loan Amount', value: price(20000).loan }],
    },

    // ════ EV: subsidies ════
    {
        tool: TOOL, route: ROUTE, mode: 'Electric (EV)', name: 'subsidy already in the showroom price (the default): nothing more is taken off',
        steps: [{ tap: 'Electric (EV)' }, { set: ['Ex-showroom Price', 120000] }, { set: ['Battery Capacity (kWh)', 3] }, CALC],
        see: ['Is this subsidy already taken off the showroom price?', 'nothing more is taken off here'],
        notSee: ['- Central Subsidy'],
        expect: [
            { label: 'PM E-DRIVE subsidy', value: 5000 },
            { label: 'Loan Amount', value: EV0.loan },
            { label: 'Monthly EMI', value: EV0L.emi },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Electric (EV)', name: '₹1,20,000 EV, 3 kWh, subsidy not in the price: ₹5,000 off',
        steps: [{ tap: 'Electric (EV)' }, { set: ['Ex-showroom Price', 120000] }, { set: ['Battery Capacity (kWh)', 3] }, { tap: 'No' }, CALC],
        expect: [
            { label: 'PM E-DRIVE subsidy', value: -5000 },
            { label: 'Effective Price', value: EV.eff },
            { label: 'Loan Amount', value: EV.loan },
            { label: 'Monthly EMI', value: EVL.emi },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Electric (EV)', name: 'no state subsidy unless the user types one: no rupees off by itself',
        steps: [{ tap: 'Electric (EV)' }, { set: ['Ex-showroom Price', 120000] }, { set: ['Battery Capacity (kWh)', 3] }, CALC],
        see: ["[field] State subsidy you will get (if any) = 0", "Check your state's EV policy page."],
        notSee: ['- State Subsidy', 'Your State (for state EV benefits)', 'Focus on charging infrastructure'],
        expect: [{ label: 'Loan Amount', value: EV0.loan }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Electric (EV)', name: 'a state subsidy of ₹3,000 typed in comes off the price',
        steps: [{ tap: 'Electric (EV)' }, { set: ['Ex-showroom Price', 120000] }, { set: ['Battery Capacity (kWh)', 3] },
            { set: ['State subsidy you will get (if any)', 3000] }, CALC],
        expect: [
            { label: '- State Subsidy', value: -3000 },
            { label: 'Effective Price', value: price(120000, { ev: true, state: 3000 }).eff },
            { label: 'Loan Amount', value: price(120000, { ev: true, state: 3000 }).loan },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Electric (EV)', name: 'EV above ₹1.5 lakh: no central subsidy, and it says so',
        steps: [{ tap: 'Electric (EV)' }, { set: ['Ex-showroom Price', 160000] }, CALC],
        see: ['Your bike exceeds this cap, so no central subsidy applies.'],
        expect: [{ label: 'PM E-DRIVE subsidy', value: 0 }, { label: 'Loan Amount', value: price(160000, { ev: true }).loan }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Electric (EV)', name: 'one name, one figure: "Effective Price" is the on-road price after subsidy, the EV box says ex-showroom',
        steps: [{ tap: 'Electric (EV)' }, { set: ['Ex-showroom Price', 120000] }, { set: ['Battery Capacity (kWh)', 3] }, { tap: 'No' }],
        notSee: ['Effective Price After Subsidies'],
        expect: [{ label: 'Ex-showroom after subsidy', value: 120000 - 5000 }, { label: 'Effective Price', value: EV.eff }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Electric (EV)', name: 'RTO helper for an EV says what to type, and the 2% is still what is added',
        steps: [{ tap: 'Electric (EV)' }, { set: ['Ex-showroom Price', 120000] }],
        see: ['Some states waive this for EVs. Enter 0 if yours does.', `[field] RTO / Registration = ${Math.round(120000 * 0.02).toLocaleString('en-IN')}`],
    },

    // ════ True cost of ownership: down payment included, running costs editable ════
    {
        tool: TOOL, route: ROUTE, mode: 'Petrol, True Cost of Ownership', name: '₹1 lakh bike over 3 years: the down payment is part of what the owner pays',
        steps: [{ set: ['Ex-showroom Price', 100000] }, CALC],
        see: ['[field] Petrol price (₹ per litre) = 107', '[field] Service cost per year = 4,500', '[field] Insurance per year = 4,000'],
        expect: [{ label: 'Fuel cost', value: OWN.fuel }, { label: 'Total Ownership Cost', value: OWN.total, tol: 2 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Petrol, True Cost of Ownership', name: 'first-year insurance is not counted twice: only years 2 and 3 are added',
        // N3: ₹1 lakh bike, 3 years, ₹4,000 a year. Before: "Insurance (3yr) ₹12,000" on top of the ₹3,000
        // first-year insurance in the on-road price, total ₹2,09,837. After: ₹8,000 for years 2 and 3, total ₹2,05,837.
        steps: [{ set: ['Ex-showroom Price', 100000] }, CALC],
        expect: [{ label: 'Insurance after the first year', value: OWN.insuranceLater }, { label: 'Total Ownership Cost', value: OWN.total, tol: 2 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Petrol, True Cost of Ownership', name: 'petrol at ₹100 a litre typed in: fuel and total follow it',
        steps: [{ set: ['Ex-showroom Price', 100000] }, CALC, { set: ['Petrol price (₹ per litre)', 100] }],
        expect: [{ label: 'Fuel cost', value: OWN100.fuel }, { label: 'Total Ownership Cost', value: OWN100.total, tol: 2 }],
    },

    {
        tool: TOOL, route: ROUTE, mode: 'Petrol, True Cost of Ownership', name: 'mileage is a field: 40 km a litre typed in, fuel follows it',
        // G2-29: before, mileage was a hidden 52 km a litre for this segment; fuel ₹49,385 whatever the bike.
        steps: [{ set: ['Ex-showroom Price', 100000] }, CALC, { set: ['Petrol mileage (km per litre)', 40] }],
        see: ['[field] Electric range (km per unit) = 35'],
        notSee: ['break-even'],
        expect: [{ label: 'Fuel cost', value: OWN40.fuel }, { label: 'Total Ownership Cost', value: OWN40.total, tol: 2 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Processing fee', name: 'the processing fee starts at 0 and is what the user types',
        // G2-37: before, ₹1,500 was filled in and added to the ownership total.
        steps: [{ set: ['Ex-showroom Price', 100000] }, { set: ['Processing Fee', 1500] }, CALC],
        see: ['Enter the fee in your loan offer'],
        expect: [{ label: 'Total Ownership Cost', value: OWNFEE.total, tol: 2 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Processing fee', name: 'a fresh screen has no processing fee filled in',
        see: ['[field] Processing Fee = 0'],
    },

    // ════ What changes your cost: plain facts, no advice (owner, G2-39) ════
    {
        tool: TOOL, route: ROUTE, mode: 'Facts', name: '"A 20% down payment saves" the real difference in interest; no recommendation words',
        // G2-26: before, "Saves ₹2,632" = 15% of the interest; after, interest at 10% down less interest at 20% down.
        steps: [{ set: ['Ex-showroom Price', 90000] }, CALC],
        expect: [
            { label: 'A 20% down payment saves', value: save10to20, tol: 2 },
            { label: 'Electric saves', value: runningGap(), tol: 2 },
        ],
        notSee: ['improves approval odds', 'Purchase Recommendation', 'Go Electric', 'Petrol is better value', 'Both are comparable', 'Consider shorter tenure'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Facts', name: '5-year loan: "A 36 month tenure saves" the interest difference',
        steps: [{ set: ['Ex-showroom Price', 90000] }, { tap: '5yr' }, CALC],
        expect: [{ label: 'A 36 month tenure saves', value: L60.totalInterest - L36.totalInterest, tol: 2 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Extra EMI', name: '₹1,000 more each month: months and interest saved',
        steps: [{ set: ['Ex-showroom Price', 90000] }, CALC, { set: ['Extra EMI per month', 1000] }],
        expect: [
            { label: 'Interest Saved', value: L10.totalInterest - X.interest, tol: 2 },
            { label: 'Closes Early By', value: 36 - X.months },
        ],
    },

    // ════ Save to My Loans: only with the date the loan started ════
    {
        tool: TOOL, route: ROUTE, mode: 'Save to My Loans', name: 'without a start date the screen asks for one instead of saving with today',
        steps: [{ set: ['Ex-showroom Price', 90000] }, CALC],
        see: ['To follow this loan in My Loans, enter the date it started', 'Enter the loan start date'],
        notSee: ['Save to My Loan Trackers'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Save to My Loans', name: 'with a start date the loan is saved and opens in My Loans',
        steps: [{ set: ['Ex-showroom Price', 90000] }, { date: ['Loan start date', '2025-11-16'] }, CALC,
            { tap: 'Save to My Loan Trackers' }, { tap: 'Save' }, { tap: 'View in My Loans →' }],
        expectUrl: '/my-loans?loan=',
    },

    // ════ Save Calculation: "Saved" only for the same inputs ════
    {
        tool: TOOL, route: ROUTE, mode: 'Save Calculation', name: 'after saving, the button says Saved',
        steps: [{ set: ['Ex-showroom Price', 90000] }, CALC, { tap: 'Save Calculation' }],
        see: ['Saved'],
        notSee: ['[button] Save Calculation'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Save Calculation', name: 'saved, then the tenure changed to 5 years: Save is offered again',
        steps: [{ set: ['Ex-showroom Price', 90000] }, CALC, { tap: 'Save Calculation' }, { tap: '5yr' }],
        see: ['[button] Save Calculation'],
    },

    // ════ Reopening a saved calculation (?saved=<id>) with every input, also after a refresh ════
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-tw-1`, mode: 'Petrol', name: 'a saved petrol loan reopens with its inputs',
        seed: { saved: [{ id: 'qa-tw-1', calculatorId: 'two-wheeler-loan', calculatorType: 'Two Wheeler Loan', inputValues: {
            mode: 'petrol', segmentIdx: 2, exShowroom: 150000, rtoCharges: null, insuranceAmt: null, handlingCharges: 2500, accessories: 0,
            downPaymentPct: 20, rate: 12, tenureMonths: 24, processingFee: 1500, yearlyKm: 10000, petrolPrice: 105, electricityRate: 8,
            servicePerYear: null, insurancePerYear: null }, resultValues: { primary: R1L.emi }, timestamp: 1 }] },
        fields: { 'Ex-showroom Price': 150000, 'Interest Rate': 12, 'Yearly Km Driven': 10000, 'Petrol price (₹ per litre)': 105 },
        expect: [{ label: 'Loan Amount', value: R1.loan }, { label: 'Monthly EMI', value: R1L.emi }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-tw-2`, mode: 'Electric (EV)', name: 'a saved EV loan reopens with battery, subsidy answer and state subsidy',
        seed: { saved: [{ id: 'qa-tw-2', calculatorId: 'two-wheeler-loan', calculatorType: 'Two Wheeler Loan', inputValues: {
            mode: 'electric', segmentIdx: 5, exShowroom: 140000, batteryKwh: 2, subsidyInPrice: false, stateSubsidy: 2000, rtoCharges: null,
            insuranceAmt: null, handlingCharges: 2500, accessories: 0, downPaymentPct: 10, rate: 11.5, tenureMonths: 36, processingFee: 1500,
            yearlyKm: 8000, petrolPrice: 107, electricityRate: 8, servicePerYear: null, insurancePerYear: null }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Ex-showroom Price': 140000, 'Battery Capacity (kWh)': 2, 'State subsidy you will get (if any)': 2000 },
        expect: [{ label: 'Effective Price', value: R2.eff }, { label: 'Loan Amount', value: R2.loan }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-tw-old`, mode: 'Electric (EV)', name: 'a save from an older build (vehicleType, segment name, no mode) still opens',
        seed: { saved: [{ id: 'qa-tw-old', calculatorId: 'two-wheeler-loan', calculatorType: 'Two Wheeler Loan', inputValues: {
            vehicleType: 'electric', segment: 'Premium Electric', exShowroom: 130000, rate: 11, tenureMonths: 24, loanAmount: 120000, downPayment: 13000 },
            resultValues: { emi: 1, totalInterest: 1, totalPayment: 1 }, timestamp: 1 }] },
        fields: { 'Ex-showroom Price': 130000, 'Interest Rate': 11 },
        see: ['Battery Capacity (kWh)'],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-tw-h1`, mode: 'Petrol', name: 'a history entry reopens with its inputs',
        seed: { history: [{ id: 'qa-tw-h1', calculatorId: 'two-wheeler-loan', calculatorType: 'Two Wheeler Loan', inputValues: {
            mode: 'petrol', segmentIdx: 0, exShowroom: 70000, rtoCharges: 5000, insuranceAmt: null, handlingCharges: 0, accessories: 0,
            downPaymentPct: 10, rate: 13, tenureMonths: 12, processingFee: 0, yearlyKm: 8000, petrolPrice: 107, electricityRate: 8,
            servicePerYear: 3000, insurancePerYear: null }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Ex-showroom Price': 70000, 'RTO / Registration': 5000, 'Interest Rate': 13, 'Service cost per year': 3000 },
        notSee: ['Saved by an older version'],
    },
    {
        // Owner, 30 Nov 2026: build 24's EV history kept only the price, rate, tenure and the resulting loan, never the
        // state subsidy or the down payment. It reopens with what was stored and says so; nothing is guessed.
        tool: TOOL, route: `${ROUTE}?saved=qa-tw-b24-ev`, mode: 'Electric (EV)', name: 'an old EV history entry (no subsidy stored) says some inputs were not stored',
        seed: { history: [{ id: 'qa-tw-b24-ev', calculatorType: 'Two Wheeler Loan', inputValues: {
            vehicleType: 'electric', exShowroom: 80000, rate: 11.5, tenureMonths: 36, loanAmount: 68850 },
            resultValues: { emi: 2271, totalInterest: 12880, totalPayment: 81730 }, timestamp: 1 }] },
        fields: { 'Ex-showroom Price': 80000, 'Interest Rate': 11.5, 'State subsidy you will get (if any)': 0 },
        see: ['Saved by an older version. Some inputs were not stored, so check the figures.'],
    },
];
