// Age calculator: three modes (Date of Birth, From Age, Year → Year), worked out here independently.
// The app's clock is fixed at 16 Nov 2026, 10:30 IST.
// Age in years, months and days: the most whole months M with birth + M months ≤ the date (a 31st or
// a 29 Feb falls back to the month's last day), then the days left over.
// Note on reading the screen: the tiles show their figure ABOVE their name, so a tile's figure is read
// after the line just before it (for example Total Days after "5 months & 1 days").
const ROUTE = '/calculator/age';
const TOOL = 'age';

const TODAY = { y: 2026, m: 11, d: 16 };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();            // days in month m (1-12)
const addMonths = (b, n) => {
    const t = b.m - 1 + n, y = b.y + Math.floor(t / 12), m = (t % 12) + 1;
    return { y, m, d: Math.min(b.d, dim(y, m)) };
};
const dayNo = (x) => Date.UTC(x.y, x.m - 1, x.d) / 86400000;
const le = (a, b) => dayNo(a) <= dayNo(b);
function gap(from, to) {
    let M = (to.y - from.y) * 12 + (to.m - from.m) + 1;
    while (M > 0 && !le(addMonths(from, M), to)) M--;
    const days = dayNo(to) - dayNo(addMonths(from, M));
    return { years: Math.floor(M / 12), months: M % 12, days, totalMonths: M, totalDays: dayNo(to) - dayNo(from) };
}
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekday = (x) => WEEKDAYS[new Date(Date.UTC(x.y, x.m - 1, x.d)).getUTCDay()];
const iso = (x) => `${x.y}-${String(x.m).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`;

/** Next birthday after today (a 29 Feb birthday falls on 1 Mar in a year without 29 Feb). */
function nextBirthday(b) {
    const on = (y) => (b.m === 2 && b.d === 29 && dim(y, 2) === 28 ? { y, m: 3, d: 1 } : { y, m: b.m, d: b.d });
    let nb = on(TODAY.y);
    if (dayNo(nb) <= dayNo(TODAY)) nb = on(TODAY.y + 1);
    return dayNo(nb) - dayNo(TODAY);
}

const dob = (name, y, m, d) => {
    const b = { y, m, d };
    const g = gap(b, TODAY);
    const hours = g.totalDays * 24 + 10;   // + the 10 hours of today before 10:30
    return {
        tool: TOOL, route: ROUTE, mode: 'Date of Birth', name,
        steps: [{ tap: 'Date of Birth' }, { date: ['Date of Birth', iso(b)] }],
        see: [`${g.months} months & ${g.days} days`, `You'll turn ${g.years + 1}!`],
        expect: [
            { label: 'Your Age', value: g.years },
            { label: `${g.months} months & ${g.days} days`, value: g.totalDays },   // Total Days tile
            { label: 'Total Days', value: Math.floor(g.totalDays / 7) },           // Total Weeks tile
            { label: 'Total Weeks', value: hours },                                // Total Hours tile
            { label: 'Next birthday in', value: nextBirthday(b) },
        ],
        expectText: [{ label: 'Total Hours', text: weekday(b), within: 1 }],      // Born On tile
    };
};

/** Year → Year: a and b as typed (either order); the gap runs from the earlier to the later date. */
const years = (name, a, b) => {
    const [lo, hi] = dayNo(a) <= dayNo(b) ? [a, b] : [b, a];
    const g = gap(lo, hi);
    const turns = hi.y - lo.y;            // someone born in lo.y turns this age during hi.y
    const head = `${g.years} years${g.months ? ` ${g.months} m` : ''}${g.days ? ` ${g.days} d` : ''}`;
    return {
        tool: TOOL, route: ROUTE, mode: 'Between two dates', name,
        steps: [
            { tap: 'Between two dates' },
            { set: ['From year', a.y] }, { pick: ['From month', MON[a.m - 1]] }, { pick: ['From day', String(a.d)] },
            { set: ['To year', b.y] }, { pick: ['To month', MON[b.m - 1]] }, { pick: ['To day', String(b.d)] },
        ],
        see: [`You turn ${turns} in ${hi.y}`],
        expect: [
            { label: 'Months', value: Math.floor(g.totalDays / 7) },               // Total Weeks tile
            { label: 'Total Weeks', value: g.totalDays },                          // Total Days tile
        ],
        expectText: [{ label: `${MON[hi.m - 1]} ${hi.d}, ${hi.y}`, text: head, within: 6 }],
    };
};

export default [
    dob('typical: born 15 Jun 1990', 1990, 6, 15),                 // 36 years 5 months 1 day; next birthday in 211 days
    dob('typical: born 31 Oct 1985 (day after the 30th)', 1985, 10, 31),
    dob('boundary: birthday today, 16 Nov 2000', 2000, 11, 16),     // 26 years 0 months 0 days; next in 365 days
    dob('boundary: leap-day birthday, 29 Feb 2000', 2000, 2, 29),   // 26 years 8 months 18 days
    dob('boundary: born yesterday', 2026, 11, 15),
    dob('boundary: born today', 2026, 11, 16),
    dob('very old: born 31 Mar 1925', 1925, 3, 31),
    {
        tool: TOOL, route: ROUTE, mode: 'Date of Birth', name: 'blank date: no result, no NaN',
        steps: [{ tap: 'Date of Birth' }],
        notSee: ['Your Age', 'Next birthday in'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'From Age', name: 'age 36 only: a one-year window of birth dates',
        steps: [{ tap: 'From Age' }, { set: ['Enter your age', 36] }],
        see: ['Born between Nov 17, 1989 and Nov 16, 1990', 'Millennial'],
        expectText: [{ label: 'Birth year', text: '1989 / 1990', within: 1 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'From Age', name: 'age 36 years 5 months: born around 16 June 1990',
        // the months field is found by the "Years" caption under the field before it
        steps: [{ tap: 'From Age' }, { set: ['Enter your age', 36] }, { set: ['years', 5] }],
        see: ['Born around June 16, 1990'],
        expectText: [{ label: 'Birth year', text: '1990', within: 1 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'From Age', name: 'boundary: age 0',
        steps: [{ tap: 'From Age' }, { set: ['Enter your age', 0] }],
        see: ['Born between Nov 17, 2025 and Nov 16, 2026', 'Gen Alpha'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'From Age', name: 'out of range: age 130 says why nothing is shown',
        steps: [{ tap: 'From Age' }, { set: ['Enter your age', 130] }],
        see: ['125'],
    },
    years('typical: 1 Jan 1990 → 1 Jan 2026 (the default)', { y: 1990, m: 1, d: 1 }, { y: 2026, m: 1, d: 1 }),
    years('typical: 10 May 2001 → 20 Aug 2026', { y: 2001, m: 5, d: 10 }, { y: 2026, m: 8, d: 20 }),
    years('reversed: 1 Jan 2026 → 1 Jan 1990 gives the same gap', { y: 2026, m: 1, d: 1 }, { y: 1990, m: 1, d: 1 }),
    { ...years('boundary: 31 Jan 2000 → 1 Mar 2001 is 1 year 1 month 1 day', { y: 2000, m: 1, d: 31 }, { y: 2001, m: 3, d: 1 }) },
    { ...years('the "Born in … you turn …" line: 15 Jun 1990 → 1 Jan 2026', { y: 1990, m: 6, d: 15 }, { y: 2026, m: 1, d: 1 }) },
    years('boundary: leap day 29 Feb 2000 → 29 Feb 2024', { y: 2000, m: 2, d: 29 }, { y: 2024, m: 2, d: 29 }),
    // 30 Jan 2000 → 1 Mar 2001: 13 months reach 28 Feb 2001 (30 Feb does not exist), then 1 day (the old count gave −1 day).
    years('boundary: 30 Jan 2000 → 1 Mar 2001 is 1 year 1 month 1 day', { y: 2000, m: 1, d: 30 }, { y: 2001, m: 3, d: 1 }),
    // 31 Mar 2025 → 30 Apr 2025: one whole month (31 Apr falls back to 30 Apr), 0 days.
    years('boundary: 31 Mar → 30 Apr is one month', { y: 2025, m: 3, d: 31 }, { y: 2025, m: 4, d: 30 }),
    {
        // "How long since 12 May 2010?": only the first date is entered; the second starts at today (16 Nov 2026).
        // 12 May 2010 + 16 years 6 months = 12 Nov 2026, + 4 days = 16 Nov 2026.
        tool: TOOL, route: ROUTE, mode: 'Between two dates', name: 'the "to" date starts at today: since 12 May 2010 is 16 years 6 months 4 days',
        steps: [{ tap: 'Between two dates' }, { set: ['From year', 2010] }, { pick: ['From month', 'May'] }, { pick: ['From day', '12'] }],
        fields: { 'To year': 2026, 'To month': 'Nov', 'To day': 16 },
        see: ['You turn 16 in 2026'],
        expectText: [{ label: 'Nov 16, 2026', text: `${gap({ y: 2010, m: 5, d: 12 }, TODAY).years} years ${gap({ y: 2010, m: 5, d: 12 }, TODAY).months} m ${gap({ y: 2010, m: 5, d: 12 }, TODAY).days} d`, within: 6 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Between two dates', name: 'every date control has its own name',
        steps: [{ tap: 'Between two dates' }],
        see: ['[field] From year', '[field] From month', '[field] From day', '[field] To year', '[field] To month', '[field] To day'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'From Age', name: 'months outside 0 to 11 are not ignored quietly',
        steps: [{ tap: 'From Age' }, { set: ['Enter your age', 36] }, { set: ['years', 15] }],
        see: ['Enter an age from 0 to 125 years and 0 to 11 months.'],
    },
];
