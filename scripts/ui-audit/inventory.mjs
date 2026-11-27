// Every screen of the app, derived from the code:
//   - each <Route path> in src/App.tsx (real screen, or <Navigate> alias with its target)
//   - each entry of allCalcs and appTools in src/data/calculatorList.ts (names from en.json)
//   - concrete instances for the parameter routes (scheme ids from src/data/schemes.ts, seeded ids)
//   - the expense tracker's tabs and the hand-listed overlays (scripts/ui-audit/overlays.mjs)
//
//   node scripts/ui-audit/inventory.mjs      writes release-evidence/ui-audit/inventory.json + inventory.md
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { IDS } from './seed.mjs';
import { TABS, OVERLAYS } from './overlays.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const slugOf = (route) => (route === '/' ? 'home' : route.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase());

// How a person gets to a screen that is not in the calculator registry.
const HOW = {
    '/': 'App launch (Home tab)',
    '/calculators': 'Bottom bar → Calculate', '/schemes': 'Bottom bar → Schemes', '/expenses': 'Bottom bar → Expenses (Budget tab)', '/profile': 'Bottom bar → Profile',
    '/scheme/:id': 'Schemes → a scheme', '/expenses/accounts': 'Expenses → Budget tab → Manage bank accounts', '/expenses/recurring': 'Expenses → Budget tab → Recurring Transactions',
    '/profile/saved': 'Profile → Saved', '/profile/history': 'Profile → History', '/profile/bookmarks': 'Profile → Bookmarks', '/settings': 'Profile → Settings',
    '/notifications': 'Home → bell', '/about': 'Settings → About', '/sources': 'Settings → Sources & Disclaimer',
    '/privacy-policy': 'Settings → Privacy Policy', '/data-privacy': 'Settings → Data & Privacy', '/terms-of-service': 'Settings → Terms of Service', '/data-safety': 'Privacy Policy → View Data & Privacy',
    '/my-loans/:loanId': 'My Loans → View Details', '/business-tracker/:bizId': 'Business Tracker → a business', '/cibil-profile': 'CIBIL Score → set or update my score',
    '/expenses/credit-cards/add': 'Expenses → Cards → Add card', '/expenses/credit-cards/:id': 'Expenses → Cards → a card', '/insurance-compare': 'Calculate → Insurance → Compare',
    '/dev/validator': 'Developer screen (formula validator), not linked from the app',
};
const GROUP_BY_CATEGORY = { taxSalary: 'Calculators: Tax & Salary', loans: 'Calculators: Loans', investments: 'Calculators: Investments', banking: 'Calculators: Banking', retirement: 'Calculators: Retirement', postOffice: 'Calculators: Post Office', business: 'Calculators: Business', property: 'Calculators: Property', tools: 'Calculators: Tools', insurance: 'Calculators: Insurance', planning: 'Planning tools' };
const groupOfRoute = (route) => {
    if (/^\/(scheme|schemes)/.test(route)) return 'Schemes';
    if (/^\/expenses\/credit-cards|credit-card/.test(route)) return 'Credit cards';
    if (/^\/expenses/.test(route)) return 'Expense tracker';
    if (/^\/my-loans/.test(route)) return 'My Loans & goals';
    if (/^\/business-tracker/.test(route)) return 'Business tracker';
    if (/^\/(privacy-policy|data-privacy|terms-of-service|data-safety|about|sources)/.test(route)) return 'About & legal';
    if (/^\/(profile|settings|notifications)/.test(route)) return 'Profile & settings';
    if (/^\/cibil/.test(route)) return 'Calculators: Tools';
    if (/^\/dev\//.test(route)) return 'Developer';
    return 'Home & navigation';
};

function parseRoutes() {
    const src = read('src/App.tsx');
    const routes = [];
    const rx = /<Route\s+path="([^"]+)"\s+element=\{<(\w+)([^>]*?)\/?>\}\s*\/>/g;
    for (let m; (m = rx.exec(src));) {
        const [, route, component, rest] = m;
        if (component === 'AppContent') continue;                       // the outer "*" wrapper around the whole app
        const to = /to="([^"]+)"/.exec(rest);
        routes.push({ route, component, target: component === 'Navigate' && to ? to[1] : null });
    }
    return routes;
}

function parseRegistry() {
    const src = read('src/data/calculatorList.ts');
    const en = JSON.parse(read('src/locales/en.json'));
    const t = (key) => key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), en);
    const cut = src.indexOf('export const appTools');
    const entries = (text, list) => [...text.matchAll(/\{\s*nameKey:\s*'([^']+)',\s*descKey:\s*'([^']+)'[^}]*?path:\s*'([^']+)',\s*category:\s*'([^']+)'/g)].map((m) => ({ list, nameKey: m[1], name: t(m[1]) || m[1], path: m[3], category: m[4], categoryName: t(`calculators.categories.${m[4]}`) || m[4] }));
    return [...entries(src.slice(0, cut), 'allCalcs'), ...entries(src.slice(cut), 'appTools')];
}

function schemeIds() {
    const all = [...read('src/data/schemes.ts').matchAll(/id:\s*'([^']+)',\s*name:\s*'([^']+)'/g)].map((m) => ({ id: m[1], name: m[2] }));
    return { total: all.length, picks: [all[0], all[Math.floor(all.length / 2)], all[all.length - 1]].filter(Boolean) };
}

export function buildInventory() {
    const routes = parseRoutes();
    const registry = parseRegistry();
    const byPath = new Map(registry.map((r) => [r.path, r]));
    const schemes = schemeIds();
    const screens = [];
    const aliases = [];
    const problems = [];

    for (const r of routes) {
        if (r.route === '*') { aliases.push({ route: '(any unknown path)', target: r.target || '/', note: 'catch-all' }); continue; }
        if (r.target) { aliases.push({ route: r.route, target: r.target }); continue; }
        if (r.route === '/app') { aliases.push({ route: '/app', target: '/', note: 'same Home screen (kept for old links)' }); continue; }
        const reg = byPath.get(r.route);
        if (r.route.includes(':')) {
            const base = { component: r.component, pattern: r.route, kind: 'instance', group: groupOfRoute(r.route), how: HOW[r.route] || 'parameter route', states: ['results'] };
            if (r.route === '/scheme/:id') for (const s of schemes.picks) screens.push({ ...base, slug: `scheme-${s.id}`, name: `Scheme: ${s.name}`, route: `/scheme/${s.id}`, states: ['empty', 'results'] });
            else if (r.route === '/my-loans/:loanId') {
                screens.push({ ...base, slug: 'my-loans-detail-loan', name: 'Loan details (saved home loan, tracker on)', route: `/my-loans/${IDS.loanTracked}` });
                screens.push({ ...base, slug: 'my-loans-detail-loan-storage', name: 'Loan details (loan saved by the older path)', route: `/my-loans/${IDS.loanStorageOnly}` });
                screens.push({ ...base, slug: 'my-loans-detail-goal', name: 'Goal details (saved goal)', route: `/my-loans/${IDS.goal}` });
                screens.push({ ...base, slug: 'my-loans-detail-not-found', name: 'Loan details: loan not found', route: '/my-loans/loan_missing', states: ['empty'], mayRedirect: true });
            } else if (r.route === '/business-tracker/:bizId') screens.push({ ...base, slug: 'business-detail', name: 'Business details', route: `/business-tracker/${IDS.business}` });
            else if (r.route === '/expenses/credit-cards/:id') {
                screens.push({ ...base, slug: 'credit-card-detail', name: 'Credit card details', route: `/expenses/credit-cards/${IDS.card1}` });
                screens.push({ ...base, slug: 'credit-card-detail-2', name: 'Credit card details (cashback card)', route: `/expenses/credit-cards/${IDS.card2}` });
            } else problems.push(`parameter route without an instance: ${r.route}`);
            continue;
        }
        screens.push({
            slug: slugOf(r.route), route: r.route, component: r.component,
            name: reg ? reg.name : ({ '/': 'Home' }[r.route] || r.component.replace(/([a-z])([A-Z])/g, '$1 $2')),
            kind: reg ? (reg.list === 'allCalcs' ? 'calculator' : 'tool') : (/^\/dev\//.test(r.route) ? 'dev' : 'screen'),
            group: reg ? (reg.list === 'appTools' && groupOfRoute(r.route) !== 'Home & navigation' ? groupOfRoute(r.route) : GROUP_BY_CATEGORY[reg.category] || groupOfRoute(r.route)) : groupOfRoute(r.route),
            how: reg ? (reg.list === 'allCalcs' ? `Calculate tab → ${reg.categoryName} → ${reg.name}` : `Home card or search → ${reg.name}`) : (HOW[r.route] || 'direct route'),
            states: ['empty', 'results'],
        });
    }
    // Registry entries must all have a route, and the other way round for /calculator/* routes.
    const routeSet = new Set(routes.filter((r) => !r.target).map((r) => r.route));
    for (const reg of registry) if (!routeSet.has(reg.path)) problems.push(`registry entry without a route: ${reg.path} (${reg.name})`);
    for (const s of screens) if (s.kind === 'screen' && /^\/calculator\//.test(s.route)) problems.push(`calculator route not in the registry: ${s.route}`);

    // Views inside the expense tracker (no route of their own).
    const expensesAt = screens.findIndex((s) => s.route === '/expenses');
    if (expensesAt >= 0) { screens[expensesAt].slug = 'expenses-budget'; screens[expensesAt].name = 'Expense tracker: Budget tab'; }
    screens.splice(expensesAt + 1, 0, ...TABS.map((t) => ({ slug: t.slug, name: t.name, route: t.route, component: 'ExpenseTracker', kind: 'tab', group: t.slug === 'expenses-credit-cards' ? 'Credit cards' : 'Expense tracker', how: t.how, states: ['empty', 'results'], tab: t.slug })));

    const order = ['Home & navigation', ...Object.values(GROUP_BY_CATEGORY), 'Schemes', 'Expense tracker', 'Credit cards', 'My Loans & goals', 'Business tracker', 'Profile & settings', 'About & legal', 'Developer'];
    const uniqueOrder = [...new Set(order)];
    screens.sort((a, b) => uniqueOrder.indexOf(a.group) - uniqueOrder.indexOf(b.group));
    const slugs = new Set();
    for (const s of screens) { if (slugs.has(s.slug)) problems.push(`duplicate slug ${s.slug}`); slugs.add(s.slug); }

    const overlays = OVERLAYS.map((o) => ({ slug: `overlay-${o.slug}`, name: o.name, route: o.route, kind: 'overlay', group: 'Overlays', how: o.how, state: o.state, key: o.slug }));
    const counts = {
        screens: screens.length,
        byKind: screens.reduce((acc, s) => { acc[s.kind] = (acc[s.kind] || 0) + 1; return acc; }, {}),
        aliases: aliases.length, overlays: overlays.length,
        routesInAppTsx: routes.length, registryEntries: registry.length, schemesInApp: schemes.total,
    };
    return { generated: new Date().toISOString(), counts, screens, aliases, overlays, problems, groups: [...uniqueOrder, 'Overlays'] };
}

export function writeInventory(dir = path.join(ROOT, 'release-evidence', 'ui-audit')) {
    const inv = buildInventory();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'inventory.json'), JSON.stringify(inv, null, 2) + '\n');
    const esc = (s) => String(s).replace(/\|/g, '\\|');
    const md = [
        '# FinCalix app: screen inventory', '',
        `Generated ${inv.generated.slice(0, 10)} by \`scripts/ui-audit/inventory.mjs\` from \`src/App.tsx\` (${inv.counts.routesInAppTsx} routes), \`src/data/calculatorList.ts\` (${inv.counts.registryEntries} entries), \`src/data/schemes.ts\` (${inv.counts.schemesInApp} schemes) and the hand-listed overlays.`, '',
        `**${inv.counts.screens} screens** (${Object.entries(inv.counts.byKind).map(([k, n]) => `${n} ${k}`).join(', ')}), **${inv.counts.aliases} aliases** (redirects), **${inv.counts.overlays} overlays**.`, '',
        ...(inv.problems.length ? ['## Problems', '', ...inv.problems.map((p) => `- ${p}`), ''] : []),
        '## Screens', '', '| Screen | Route | Kind | States captured | How it is reached |', '|---|---|---|---|---|',
        ...inv.screens.map((s) => `| ${esc(s.name)} | \`${s.route}\` | ${s.kind} | ${s.states.join(', ')} | ${esc(s.how)} |`), '',
        '## Overlays (modals, sheets, pickers, toasts, special states)', '', '| Overlay | On route | Profile | Steps to open |', '|---|---|---|---|',
        ...inv.overlays.map((o) => `| ${esc(o.name)} | \`${o.route}\` | ${o.state === 'results' ? 'sample data' : 'new user'} | ${esc(o.how)} |`), '',
        '## Aliases (redirects, not captured as screens)', '', '| Route | Goes to |', '|---|---|',
        ...inv.aliases.map((a) => `| \`${a.route}\` | \`${a.target}\`${a.note ? ` (${a.note})` : ''} |`), '',
    ].join('\n');
    fs.writeFileSync(path.join(dir, 'inventory.md'), md);
    return inv;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const inv = writeInventory();
    console.log(`${inv.counts.screens} screens, ${inv.counts.aliases} aliases, ${inv.counts.overlays} overlays → release-evidence/ui-audit/inventory.json, inventory.md`);
    for (const p of inv.problems) console.log(`  problem: ${p}`);
}
