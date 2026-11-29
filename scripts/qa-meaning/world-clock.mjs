// World Clock: the app's clock is fixed at Mon 16 Nov 2026, 10:30 IST (UTC+5:30), so every time below is
// known: 05:00 UTC. In November London is on GMT (UTC+0), New York on EST (UTC-5), Dubai on UTC+4.
// Compare view: 09:00 in Kolkata on 16 Nov = 03:30 UTC = 03:30 London (same day) = 22:30 New York on
// Sun 15 Nov (one day earlier). New York's next change: clocks go forward on Sun 14 Mar 2027;
// London's: Sun 28 Mar 2027.
const ROUTE = '/world-clock';
const TOOL = 'world-clock';

export default [
    {
        tool: TOOL, route: ROUTE, mode: 'Clocks', name: 'default cities: the gap to IST',
        steps: [],
        see: ['5h 30m behind IST', '10h 30m behind IST', '1h 30m behind IST', 'Same time', 'UTC+5:30', 'UTC+0', 'UTC-5', 'UTC+4'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Compare', name: '09:00 in Kolkata: 10:30 pm the day before in New York, 03:30 am in London',
        steps: [{ tap: 'Compare' }],
        see: ['Time zone converter', '09:00 am', '10:30 pm', '-1 Day', '03:30 am', 'Same Day'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Compare', name: '23:00 in Kolkata: 12:30 pm in New York and 05:30 pm in London, same day',
        steps: [{ tap: 'Compare' }, { set: ['Hour', 23] }],
        see: ['11:00 pm', '12:30 pm', '05:30 pm'],
        notSee: ['-1 Day'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Compare', name: 'boundary: 00:00 in Kolkata is 01:30 pm the day before in New York',
        steps: [{ tap: 'Compare' }, { set: ['Hour', 0] }],
        see: ['12:00 am', '01:30 pm', '-1 Day', '06:30 pm'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Compare', name: 'DST: the next change for New York and London is clocks going forward in March',
        steps: [{ tap: 'Compare' }],
        see: ['Clocks go forward'],
    },
    {
        // The Calculators list describes the World Clock; the tool shows a currency's name and symbol only.
        tool: TOOL, route: '/calculators', mode: 'Calculators list', name: 'the description does not promise a currency converter the tool does not have',
        steps: [],
        see: ['World Clock'],
        notSee: ['currency converter'],
        see: ['500+ cities, time zones and time differences'],
    },
    {
        // The app knows a city's time zone, not where the city is, so it shows no sunrise or sunset (before:
        // London in November "Sunrise 6:00 AM, Sunset 7:00 PM", about three hours off).
        tool: TOOL, route: ROUTE, mode: 'City details', name: 'city details show no made-up sunrise or sunset',
        steps: [{ tap: 'London' }],
        see: ['Europe/London'],
        notSee: ['Sunrise', 'Sunset'],
    },
];
