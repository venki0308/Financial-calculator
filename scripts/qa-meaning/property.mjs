// Property calculator, every tab and section. Figures worked out here:
//   land value = area × price per unit (+ optional premium %); conversions through square feet
//   (1 acre = 43,560 sq.ft, 1 gunta = 1,089, 1 hectare = 1,07,639, 1 sq.yd = 9);
//   flat = built-up × rate + parking + amenities + maintenance deposit, GST on all but the deposit;
//   villa = built-up × construction rate + wall, plus overhead % of that; stamp duty = value × state %;
//   EMI = P·r·(1+r)^n / ((1+r)^n − 1); rental yield = yearly rent ÷ value; appreciation = V·(1+g)^y.
const ROUTE = '/calculator/property';
const TOOL = 'property';
const SQFT = { sqft: 1, sqyd: 9, gunta: 1089, acre: 43560, hectare: 107639 };

const emi = (p, ratePA, years) => {
    const r = ratePA / 1200, n = years * 12, f = Math.pow(1 + r, n);
    return p * r * f / (f - 1);
};

const land = (name, area, unitButton, price, { premium } = {}) => {
    const base = area * price;
    const steps = [{ tap: 'Land' }, { set: ['Area', area] }, { tap: unitButton }, { set: ['Price per', price] }];
    let total = base;
    if (premium) {
        steps.push({ tap: 'Plot Premium Options' }, { set: ['Corner Premium (%)', premium.corner] }, { set: ['Road Premium (%)', premium.road] });
        // The approved-layout premium is the person's own % (owner, G5-30), no longer a fixed +2.5% check box.
        if (premium.approval) steps.push({ set: ['Approved layout premium (%)', premium.approval] });
        total = base * (1 + (premium.corner + premium.road + (premium.approval || 0)) / 100);
    }
    steps.push({ tap: 'Calculate Land Value' });
    return {
        tool: TOOL, route: ROUTE, mode: 'Land', name, steps,
        see: ['Land Value Calculator', 'Estimated Land Value', 'Area Conversions'],
        notSee: ['Total Construction Cost'],
        expect: [{ label: 'Estimated Land Value', value: total }],
    };
};

export default [
    land('typical: 2,000 sq.ft at ₹3,000 per sq.ft', 2000, 'Sq.ft', 3000),
    land('very large: 25 acres at ₹50 lakh per acre', 25, 'Acre', 5000000),
    land('very small: 1 sq.ft at ₹1', 1, 'Sq.ft', 1),
    land('gunta: 10 gunta at ₹1,00,000 per gunta', 10, 'Gunta', 100000),
    land('premium: corner 5% + road 3% + approved layout 2.5%', 2000, 'Sq.ft', 3000, { premium: { corner: 5, road: 3, approval: 2.5 } }),
    {
        tool: TOOL, route: ROUTE, mode: 'Land', name: 'conversions: 1 acre is 43,560 sq.ft',
        steps: [{ tap: 'Land' }, { set: ['Area', 1] }, { tap: 'Acre' }, { set: ['Price per', 100] }, { tap: 'Calculate Land Value' }],
        expectText: [{ label: 'Area Conversions', text: '1 Acre = 43,560 Square Feet', within: 4 }],
    },
    {
        // The price field must say which unit the price is for (here: per acre).
        tool: TOOL, route: ROUTE, mode: 'Land', name: 'price field names the unit it is per',
        steps: [{ tap: 'Land' }, { tap: 'Acre' }],
        see: ['Price per Acre'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Flat', name: 'flat: 1,200 sq.ft at ₹7,000 + parking, amenities, deposit, GST 5%',
        steps: [{ tap: 'Flat' }, { set: ['Built-up Area (sq.ft)', 1200] }, { set: ['Price per sq.ft', 7000] },
            { set: ['Parking', 300000] }, { set: ['Amenities', 200000] }, { set: ['Maintenance deposit (one time)', 100000] },
            { set: ['Carpet Area (sq.ft, optional)', 900] }, { tap: '5% (under construction)' }, { tap: 'Calculate Property Cost' }],
        see: ['Flat / Apartment Price', 'Total Property Cost'],
        notSee: ['Estimated Land Value'],
        expect: [
            { label: 'Subtotal', value: 8400000 + 300000 + 200000 + 100000 },
            { label: 'GST (5%)', value: (8400000 + 300000 + 200000) * 0.05 },
            { label: 'Total Property Cost', value: 9000000 + 445000 },
            { label: 'Effective Rate per Carpet sq.ft', value: 9445000 / 900 },
        ],
    },
    {
        // GST on a flat: 1% (affordable) or 5% (other) while under construction (GST Council real-estate FAQ, Q1,
        // https://www.gstcouncil.gov.in/sites/default/files/2024-02/faq-real-estate-sector.pdf: "Construction of affordable
        // residential apartments 1% … other than affordable residential apartments 5% without ITC"); none when the whole price
        // is received after the completion certificate (CGST Act Schedule II para 5(b), https://cbic-gst.gov.in/pdf/CGST-Act-Updated-30092020.pdf).
        // 12%, 18% and 28% are not rates for a home.
        tool: TOOL, route: ROUTE, mode: 'Flat', name: 'flat GST choices are the rates for a home',
        steps: [{ tap: 'Flat' }],
        see: ['[button] 0% (ready to move)', '[button] 1% (affordable)', '[button] 5% (under construction)', 'resale flat'],
        notSee: ['[button] 12%', '[button] 28%'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Villa', name: 'villa: 1,200 + 800 sq.ft at ₹2,500 with 31% overheads',
        steps: [{ tap: 'Villa' }, { set: ['Ground Floor (sq.ft)', 1200] }, { set: ['1st Floor (sq.ft)', 800] }, { tap: 'Standard' },
            { tap: 'Calculate Construction Cost' }],
        see: ['Construction cost', 'Total Construction Cost'],
        // G5-28 (owner): no plot fields, the tab is a construction cost.
        notSee: ['Plot Area', 'Plot Unit', 'Estimated Land Value'],
        expect: [
            { label: 'Construction', value: 2000 * 2500 },
            { label: 'Electrical (8%)', value: 5000000 * 0.08 },
            { label: 'Plumbing (6%)', value: 5000000 * 0.06 },
            { label: 'Interior (12%)', value: 5000000 * 0.12 },
            { label: 'Miscellaneous (5%)', value: 5000000 * 0.05 },
            { label: 'Total Construction Cost', value: 5000000 * 1.31 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Villa', name: 'villa: premium grade with a 200 ft compound wall',
        steps: [{ tap: 'Villa' }, { set: ['Ground Floor (sq.ft)', 1000] }, { set: ['1st Floor (sq.ft)', ''] }, { tap: 'Premium' },
            { set: ['Perimeter (feet)', 200] }, { set: ['Rate / ft', 350] }, { tap: 'Calculate Construction Cost' }],
        expect: [{ label: 'Total Construction Cost', value: (1000 * 3500 + 200 * 350) * 1.31 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Convert', name: 'convert: 1 hectare in acres',
        steps: [{ tap: 'Convert' }, { set: ['Value', 1] }, { pick: ['From', 'Hectare'] }, { pick: ['To', 'Acre'] }],
        see: ['Unit Converter', 'Quick Reference'],
        notSee: ['Rental Yield Estimation'],
        expect: [{ label: '=', value: SQFT.hectare / SQFT.acre, tol: 0.0006 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Convert', name: 'convert: 1,089 sq.ft is 1 gunta',
        steps: [{ tap: 'Convert' }, { set: ['Value', 1089] }, { pick: ['From', 'Square Feet'] }, { pick: ['To', 'Gunta'] }],
        expect: [{ label: '=', value: 1 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Stamp duty', name: 'stamp duty: ₹50 lakh in Telangana (4% + 0.5% + 1.5%)',
        steps: [{ tap: 'Land' }, { set: ['Property Value (₹)', 5000000] }, { pick: ['State (pre-fills rates)', 'Telangana'] }, { tap: 'Calculate Registration Cost' }],
        expect: [
            { label: 'Stamp Duty (4%)', value: 200000 },
            { label: 'Registration Charges (0.5%)', value: 25000 },
            { label: 'Transfer Duty (1.5%)', value: 75000 },
            { label: 'Total Registration Cost', value: 300000 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Home loan EMI', name: 'EMI: ₹50 lakh at 8% for 20 years',
        steps: [{ tap: 'Land' }, { set: ['Loan Amount', 5000000] }, { set: ['Interest Rate (% p.a.)', 8] }, { set: ['Tenure', 20] }, { tap: 'Calculate EMI' }],
        expect: [
            { label: 'Monthly EMI', value: emi(5000000, 8, 20) },
            { label: 'Total Interest', value: emi(5000000, 8, 20) * 240 - 5000000, tol: 1 },
            { label: 'Total Payment', value: emi(5000000, 8, 20) * 240, tol: 1 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Rental yield', name: 'rent ₹20,000 on ₹50 lakh, ₹2,000 upkeep, 1 month empty',
        steps: [{ tap: 'Land' }, { set: ['Property Value', 5000000] }, { set: ['Monthly Rent', 20000] }, { set: ['Monthly Maintenance', 2000] },
            { set: ['Vacant Months / Year', 1] }, { tap: 'Calculate Yield' }],
        expect: [
            { label: 'Annual Rent Income', value: 20000 * 11 },
            { label: 'Gross Yield', value: 20000 * 12 / 5000000 * 100, tol: 0.005 },
            { label: 'Net Yield', value: (20000 * 11 - 2000 * 12) / 5000000 * 100, tol: 0.005 },
            { label: 'Payback Period', value: 5000000 / (20000 * 11 - 2000 * 12), tol: 0.05 },
        ],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Appreciation', name: '₹50 lakh growing 8% a year',
        steps: [{ tap: 'Land' }, { set: ['Current Property Value', 5000000] }, { set: ['Annual Appreciation (%)', 8] }, { tap: 'Forecast Value' }],
        expect: [
            { label: 'Gain', at: 1, value: 5000000 * (Math.pow(1.08, 5) - 1) },
            { label: 'Gain', at: 4, value: 5000000 * (Math.pow(1.08, 20) - 1) },
        ],
    },
    {
        // G5-23 (owner): a saved land value lives only in Saved calculations, not on My Loans (it is not a loan).
        tool: TOOL, route: ROUTE, mode: 'Land', name: 'a saved land value is not put on My Loans',
        steps: [{ tap: 'Land' }, { set: ['Area', 2000] }, { tap: 'Sq.ft' }, { set: ['Price per', 3000] }, { tap: 'Calculate Land Value' },
            { tap: 'Save' }, { tap: 'profile' }, { tap: 'My Loans' }],
        notSee: ['Land Value', 'Earned'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Land', name: 'a saved land value is in Saved calculations',
        steps: [{ tap: 'Land' }, { set: ['Area', 2000] }, { tap: 'Sq.ft' }, { set: ['Price per', 3000] }, { tap: 'Calculate Land Value' },
            { tap: 'Save' }, { tap: 'profile' }, { tap: 'Saved' }],
        see: ['Property', '₹60,00,000'],
    },

    {
        // A ready flat: 0% GST. 1,000 sq.ft at ₹6,000 = ₹60,00,000 and no GST.
        tool: TOOL, route: ROUTE, mode: 'Flat', name: 'flat: ready to move, no GST',
        steps: [{ tap: 'Flat' }, { set: ['Built-up Area (sq.ft)', 1000] }, { set: ['Price per sq.ft', 6000] }, { tap: '0% (ready to move)' }, { tap: 'Calculate Property Cost' }],
        expect: [{ label: 'GST (0%)', value: 0 }, { label: 'Total Property Cost', value: 6000000 }],
    },
    {
        // W3-09: after Luxury is picked the Standard total must not stay on screen.
        tool: TOOL, route: ROUTE, mode: 'Villa', name: 'villa: a changed grade clears the old total',
        steps: [{ tap: 'Villa' }, { set: ['Ground Floor (sq.ft)', 1200] }, { set: ['1st Floor (sq.ft)', 800] }, { tap: 'Standard' },
            { tap: 'Calculate Construction Cost' }, { tap: 'Luxury' }],
        notSee: ['Total Construction Cost'],
    },
    {
        // W3-08 / G5-28 (owner): the plot area was asked but used in no figure; the fields are gone and the card is "Construction cost".
        tool: TOOL, route: ROUTE, mode: 'Villa', name: 'villa: no plot fields that take part in nothing',
        steps: [{ tap: 'Villa' }],
        see: ['Construction cost', '[field] Ground Floor (sq.ft)'],
        notSee: ['[field] Plot Area', 'Plot Unit', 'Villa / Independent House'],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-prop-land`, mode: 'Land', name: 'a saved land value reopens with its inputs and result, also after a refresh',
        seed: { saved: [{ id: 'qa-prop-land', calculatorId: 'property', calculatorType: 'Land Value', inputValues: { mode: 'land', landArea: 10, landUnit: 'gunta', landPrice: 100000 }, resultValues: { primary: 1000000 }, timestamp: 1 }] },
        see: ['Price per Gunta'],
        fields: { 'Area': 10, 'Price per Gunta': 100000 },
        expect: [{ label: 'Estimated Land Value', value: 10 * 100000 }],
        reload: true,
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-prop-old`, mode: 'Flat', name: 'a flat saved by an older build (text inputs, no mode, 12% GST) still opens',
        seed: { saved: [{ id: 'qa-prop-old', calculatorType: 'Flat Price', inputValues: { builtUp: '1200', carpet: '', ppsf: '7000', parking: '', amenities: '', maint: '', gstPct: '12' }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Built-up Area (sq.ft)': 1200, 'Price per sq.ft': 7000 },
        expect: [{ label: 'Total Property Cost', value: 1200 * 7000 * 1.05 }],
    },
    {
        tool: TOOL, route: `${ROUTE}?saved=qa-prop-villa`, mode: 'Villa', name: 'a saved villa reopens with its floors and grade',
        seed: { saved: [{ id: 'qa-prop-villa', calculatorId: 'property', calculatorType: 'Villa Construction', inputValues: { mode: 'villa', groundFloor: 1000, firstFloor: 500, constGrade: 'premium', constRate: 3500, wallPerimeter: 200, wallRate: 350, ohElectrical: 8, ohPlumbing: 6, ohInterior: 12, ohMisc: 5 }, resultValues: { primary: 1 }, timestamp: 1 }] },
        fields: { 'Ground Floor (sq.ft)': 1000, '1st Floor (sq.ft)': 500, 'Rate per sq.ft': 3500, 'Perimeter (feet)': 200 },
        expect: [{ label: 'Total Construction Cost', value: (1500 * 3500 + 200 * 350) * 1.31 }],
        reload: true,
    },
    {
        tool: TOOL, route: '/profile/saved', mode: 'Saved screen', name: 'the Saved screen names the property tab',
        seed: { saved: [{ id: 'qa-prop-2', calculatorId: 'property', calculatorType: 'Flat Price', inputValues: { mode: 'flat', builtUp: 1200, ppsf: 7000, gstPct: 5 }, resultValues: { primary: 8820000 }, timestamp: 1 }] },
        see: ['Flat'],
        notSee: ['flat)'],
    },

    {
        // W3-07 (owner): Maharashtra registration fee = 1% of the value, at most ₹30,000 (IGR Maharashtra fee table,
        // Article 1 (3-A)/(4): "Rs. 100.00 plus Rs. 10.00 for every Rs.1,000/- ... in excess of Rs 10,000 subject to
        // the maximum of Rs.30,000/-", https://igrmaharashtra.gov.in/pdf/eodb/3.1Registration%20fee%20table.pdf).
        // ₹80 lakh: stamp 5% ₹4,00,000 + registration min(₹80,000, ₹30,000) + transfer 1% ₹80,000 = ₹5,10,000.
        tool: TOOL, route: ROUTE, mode: 'Stamp duty', name: 'stamp duty: Maharashtra registration fee starts at the ₹30,000 limit',
        steps: [{ tap: 'Land' }, { set: ['Property Value (₹)', 8000000] }, { pick: ['State (pre-fills rates)', 'Maharashtra'] }, { tap: 'Calculate Registration Cost' }],
        see: ["State fees change. Check the current fee on your state's registration department website", 'igrmaharashtra.gov.in'],
        fields: { 'Registration fee limit (₹)': 30000 },
        expect: [
            { label: 'Stamp Duty (5%)', value: 8000000 * 0.05 },
            { label: 'Registration Charges (1%)', value: Math.min(8000000 * 0.01, 30000) },
            { label: 'Total Registration Cost', value: 8000000 * 0.05 + 30000 + 8000000 * 0.01 },
        ],
    },
    {
        // The limit is the person's to change: ₹50,000 → registration ₹50,000, total ₹5,30,000.
        tool: TOOL, route: ROUTE, mode: 'Stamp duty', name: 'stamp duty: a changed registration limit changes the total',
        steps: [{ tap: 'Land' }, { set: ['Property Value (₹)', 8000000] }, { pick: ['State (pre-fills rates)', 'Maharashtra'] },
            { set: ['Registration fee limit (₹)', 50000] }, { tap: 'Calculate Registration Cost' }],
        expect: [
            { label: 'Registration Charges (1%)', value: Math.min(8000000 * 0.01, 50000) },
            { label: 'Total Registration Cost', value: 8000000 * 0.05 + 50000 + 8000000 * 0.01 },
        ],
    },
    {
        // A state without a limit starts empty, and its own official site is shown.
        tool: TOOL, route: ROUTE, mode: 'Stamp duty', name: 'stamp duty: Telangana has no registration limit and its own official link',
        steps: [{ tap: 'Land' }, { pick: ['State (pre-fills rates)', 'Telangana'] }],
        see: ['registration.telangana.gov.in'],
        fields: { 'Registration fee limit (₹)': '(empty)' },
    },
];