import { Calculator, FileText, Clock, Percent, PiggyBank, Landmark, Wallet, TrendingUp, LayoutGrid, RefreshCcw, ArrowUpRight, DollarSign, Target, GraduationCap, Heart, BarChart3, Minus, Building2, Car, Bike, Receipt, Sparkles, History, Briefcase, Mail, CreditCard, GitCompare, Calendar, Globe, Shield, Gem, Home } from 'lucide-react';
import { calcNameKey } from '../utils/appUiCalcName';
import { darkColors, lightColors } from '../theme/colors';

export interface CalcItem { 
    /** Fixed id of the tool (never translated, never shown): saved and history entries store it as calculatorId. */
    id: string;
    nameKey: string; 
    descKey: string; 
    icon: React.ElementType; 
    color: string; 
    path: string; 
    category: string; 
    keywords?: string[]; // Added for fuzzy search
}

export const allCalcs: CalcItem[] = [
    // Tax & Salary
    { id: 'income-tax', nameKey: 'calculators.incomeTax.name', descKey: 'calculators.incomeTax.desc', icon: FileText, color: '#F59E0B', path: '/calculator/income-tax', category: 'taxSalary', keywords: ['tax', 'income', 'salary'] },
    { id: 'form16-tax', nameKey: 'calculators.form16Tax.name', descKey: 'calculators.form16Tax.desc', icon: FileText, color: '#EF4444', path: '/calculator/form16-tax', category: 'taxSalary', keywords: ['form 16', 'form16', 'itr', 'refund', 'tds', 'payable', 'job', 'switch', 'multiple', 'employer', 'filing', 'tax'] },
    { id: 'salary-hike', nameKey: 'calculators.salaryHike.name', descKey: 'calculators.salaryHike.desc', icon: ArrowUpRight, color: '#10B981', path: '/calculator/salary-hike', category: 'taxSalary', keywords: ['hike', 'appraisal', 'increment', 'salary'] },
    { id: 'hra', nameKey: 'calculators.hra.name', descKey: 'calculators.hra.desc', icon: GraduationCap, color: '#F59E0B', path: '/calculator/hra', category: 'taxSalary', keywords: ['hra', 'house', 'rent', 'allowance'] },
    { id: 'gratuity', nameKey: 'calculators.gratuity.name', descKey: 'calculators.gratuity.desc', icon: DollarSign, color: '#8B5CF6', path: '/calculator/gratuity', category: 'taxSalary', keywords: ['gratuity', 'salary', 'employee', 'resignation', 'retirement', 'labour code', 'tax free'] },
    { id: 'capital-gains', nameKey: 'calculators.capitalGains.name', descKey: 'calculators.capitalGains.desc', icon: TrendingUp, color: '#EF4444', path: '/calculator/capital-gains', category: 'taxSalary', keywords: ['capital', 'gains', 'ltcg', 'stcg', 'cii', 'indexation', 'property', 'shares', 'equity', 'mutual fund', 'gold', 'sale', 'tax'] },
    { id: 'lrs-tcs', nameKey: 'calculators.lrsTcs.name', descKey: 'calculators.lrsTcs.desc', icon: Globe, color: '#06B6D4', path: '/calculator/lrs-tcs', category: 'taxSalary', keywords: ['lrs', 'tcs', 'foreign', 'remittance', 'abroad', 'education', 'tour', 'forex', 'overseas', '206c'] },

    // Loans
    { id: 'home-loan', nameKey: 'calculators.homeLoan.name', descKey: 'calculators.homeLoan.desc', icon: Home, color: '#10B981', path: '/calculator/home-loan', category: 'loans', keywords: ['home', 'loan', 'house', 'emi', 'housing', 'gruha', 'flat', 'property'] },
    { id: 'mortgage', nameKey: 'calculators.advancedMortgage.name', descKey: 'calculators.advancedMortgage.desc', icon: Landmark, color: '#3B82F6', path: '/calculator/mortgage-calculator', category: 'loans', keywords: ['mortgage', 'home', 'loan', 'prepayment', 'tax', '80c', '24'] },
    { id: 'personal-loan', nameKey: 'calculators.personalLoan.name', descKey: 'calculators.personalLoan.desc', icon: Calculator, color: '#8B5CF6', path: '/calculator/personal-loan', category: 'loans', keywords: ['personal', 'loan', 'finance', 'cash'] },
    { id: 'education-loan', nameKey: 'calculators.educationLoan.name', descKey: 'calculators.educationLoan.desc', icon: GraduationCap, color: '#F59E0B', path: '/calculator/education-loan', category: 'loans', keywords: ['education', 'loan', 'student', 'study', 'college'] },
    { id: 'loan-emi', nameKey: 'calculators.emi.name', descKey: 'calculators.emi.desc', icon: Calculator, color: '#10B981', path: '/calculator/loan-emi', category: 'loans', keywords: ['emi', 'home', 'loan', 'mortgage'] },
    { id: 'car-loan', nameKey: 'calculators.carLoan.name', descKey: 'calculators.carLoan.desc', icon: Car, color: '#3B82F6', path: '/calculator/car-loan', category: 'loans', keywords: ['car', 'loan', 'auto', 'vehicle'] },
    { id: 'two-wheeler-loan', nameKey: 'calculators.twoWheeler.name', descKey: 'calculators.twoWheeler.desc', icon: Bike, color: '#EC4899', path: '/two-wheeler-loan', category: 'loans', keywords: ['two', 'wheeler', 'bike', 'scooter', 'ev', 'electric', 'loan', 'emi'] },
    { id: 'gold-loan', nameKey: 'calculators.goldLoan.name', descKey: 'calculators.goldLoan.desc', icon: Gem, color: '#EAB308', path: '/gold-loan', category: 'loans', keywords: ['gold', 'loan', 'jewellery', 'jewelry', 'ornament', 'pledge', 'pawn', 'bullet', 'rbi'] },
    { id: 'compound-interest', nameKey: 'calculators.compound.name', descKey: 'calculators.compound.desc', icon: Percent, color: '#8B5CF6', path: '/calculator/compound-interest', category: 'loans', keywords: ['compound', 'interest', 'ci'] },

    // Investments
    { id: 'sip', nameKey: 'calculators.sip.name', descKey: 'calculators.sip.desc', icon: TrendingUp, color: '#3B82F6', path: '/calculator/sip', category: 'investments', keywords: ['sip', 'mutual', 'fund', 'investment'] },
    { id: 'lumpsum', nameKey: 'calculators.lumpsum.name', descKey: 'calculators.lumpsum.desc', icon: Wallet, color: '#10B981', path: '/calculator/lumpsum', category: 'investments', keywords: ['lumpsum', 'mutual', 'fund', 'one time'] },
    { id: 'swp', nameKey: 'calculators.swp.name', descKey: 'calculators.swp.desc', icon: TrendingUp, color: '#F59E0B', path: '/calculator/swp', category: 'investments', keywords: ['swp', 'withdrawal', 'pension', 'regular'] },
    { id: 'stp', nameKey: 'calculators.stp.name', descKey: 'calculators.stp.desc', icon: RefreshCcw, color: '#06B6D4', path: '/calculator/stp', category: 'investments', keywords: ['stp', 'systematic', 'transfer', 'plan', 'debt', 'equity', 'lumpsum'] },
    { id: 'prag', nameKey: 'calculators.prag.name', descKey: 'calculators.prag.desc', icon: PiggyBank, color: '#8B5CF6', path: '/calculator/prag', category: 'investments', keywords: ['prag', 'portfolio', 'rebalance', 'allocation', 'asset', 'diversification'] },
    { id: 'cagr', nameKey: 'calculators.cagr.name', descKey: 'calculators.cagr.desc', icon: BarChart3, color: '#8B5CF6', path: '/calculator/cagr', category: 'investments', keywords: ['cagr', 'growth', 'annual', 'rate'] },

    // Banking
    { id: 'fd', nameKey: 'calculators.fd.name', descKey: 'calculators.fd.desc', icon: PiggyBank, color: '#F59E0B', path: '/calculator/fixed-deposit', category: 'banking', keywords: ['fd', 'fixed', 'deposit', 'bank'] },
    { id: 'rd', nameKey: 'calculators.rd.name', descKey: 'calculators.rd.desc', icon: Clock, color: '#3B82F6', path: '/calculator/recurring-deposit', category: 'banking', keywords: ['rd', 'recurring', 'deposit', 'bank'] },
    { id: 'simple-interest', nameKey: 'calculators.simple.name', descKey: 'calculators.simple.desc', icon: Minus, color: '#6B7280', path: '/calculator/simple-interest', category: 'banking', keywords: ['simple', 'interest', 'si'] },
    { id: 'overdraft', nameKey: 'calculators.overdraft.name', descKey: 'calculators.overdraft.desc', icon: Wallet, color: '#EF4444', path: '/calculator/overdraft', category: 'banking', keywords: ['overdraft', 'loan', 'bank', 'interest', 'od'] },

    // Retirement
    { id: 'epf', nameKey: 'calculators.epf.name', descKey: 'calculators.epf.desc', icon: Wallet, color: '#F59E0B', path: '/calculator/epf', category: 'retirement', keywords: ['epf', 'pf', 'provident', 'fund', 'employee'] },
    { id: 'nps', nameKey: 'calculators.nps.name', descKey: 'calculators.nps.desc', icon: LayoutGrid, color: '#3B82F6', path: '/calculator/nps', category: 'retirement', keywords: ['nps', 'national', 'pension', 'system'] },
    { id: 'ppf', nameKey: 'calculators.ppf.name', descKey: 'calculators.ppf.desc', icon: Landmark, color: '#10B981', path: '/calculator/ppf', category: 'retirement', keywords: ['ppf', 'public', 'provident', 'fund', 'tax', 'saving', 'monthly', 'quarterly', 'yearly'] },

    // Post Office
    { id: 'ssy', nameKey: 'calculators.ssy.name', descKey: 'calculators.ssy.desc', icon: Heart, color: '#EF4444', path: '/calculator/sukanya-samriddhi', category: 'postOffice', keywords: ['ssy', 'sukanya', 'samriddhi', 'yojana', 'girl'] },
    { id: 'nsc', nameKey: 'calculators.nsc.name', descKey: 'calculators.nsc.desc', icon: RefreshCcw, color: '#3B82F6', path: '/calculator/nsc', category: 'postOffice', keywords: ['nsc', 'national', 'savings', 'certificate'] },
    { id: 'kvp', nameKey: 'calculators.kvp.name', descKey: 'calculators.kvp.desc', icon: Clock, color: '#F59E0B', path: '/calculator/kvp', category: 'postOffice', keywords: ['kvp', 'kisan', 'vikas', 'patra'] },
    { id: 'pomis', nameKey: 'calculators.pomis.name', descKey: 'calculators.pomis.desc', icon: DollarSign, color: '#10B981', path: '/calculator/post-office-mis', category: 'postOffice', keywords: ['mis', 'pomis', 'monthly', 'income', 'scheme'] },
    { id: 'potd', nameKey: 'calculators.potd.name', descKey: 'calculators.potd.desc', icon: PiggyBank, color: '#3B82F6', path: '/calculator/post-office-td', category: 'postOffice', keywords: ['td', 'time', 'deposit', 'post', 'office'] },
    { id: 'scss', nameKey: 'calculators.scss.name', descKey: 'calculators.scss.desc', icon: Landmark, color: '#8B5CF6', path: '/calculator/senior-citizen-savings', category: 'postOffice', keywords: ['scss', 'senior', 'citizen', 'savings', 'scheme', 'elderly'] },

    // Business
    { id: 'gst', nameKey: 'calculators.gst.name', descKey: 'calculators.gst.desc', icon: Receipt, color: '#06B6D4', path: '/calculator/gst', category: 'business', keywords: ['gst', 'goods', 'services', 'tax', 'business'] },
    { id: 'break-even', nameKey: 'calculators.breakEven.name', descKey: 'calculators.breakEven.desc', icon: BarChart3, color: '#10B981', path: '/calculator/break-even', category: 'business', keywords: ['break', 'even', 'profit', 'loss', 'point'] },

    // Property
    { id: 'property', nameKey: 'calculators.property.name', descKey: 'calculators.property.desc', icon: Building2, color: '#F97316', path: '/calculator/property', category: 'property', keywords: ['property', 'real', 'estate', 'house', 'appreciation'] },

    // Tools
    { id: 'age', nameKey: 'calculators.age.name', descKey: 'calculators.age.desc', icon: Calendar, color: '#F97316', path: '/calculator/age', category: 'tools', keywords: ['age', 'date', 'birth', 'generation'] },
    { id: 'scientific', nameKey: 'calculators.scientific.name', descKey: 'calculators.scientific.desc', icon: Calculator, color: '#3B82F6', path: '/calculator/scientific', category: 'tools', keywords: ['scientific', 'calculator', 'math', 'log', 'sin'] },
    { id: 'cibil-score', nameKey: 'calculators.cibilScore.name', descKey: 'calculators.cibilScore.desc', icon: BarChart3, color: '#8B5CF6', path: '/cibil-score', category: 'tools', keywords: ['cibil', 'score', 'credit', 'report', 'band', 'tips'] },
    { id: 'world-clock', nameKey: 'calculators.worldClock.name', descKey: 'calculators.worldClock.desc', icon: Globe, color: '#06B6D4', path: '/world-clock', category: 'tools', keywords: ['world', 'clock', 'time', 'timezone', 'utc', 'time difference'] },
    // Insurance
    { id: 'insurance', nameKey: 'calculators.insurance.name', descKey: 'calculators.insurance.desc', icon: Shield, color: '#10B981', path: '/calculator/insurance', category: 'insurance', keywords: ['insurance', 'health', 'life', 'term', 'cover', 'policy', 'cover need'] },
    { id: 'insurance-compare', nameKey: 'calculators.insuranceCompare.name', descKey: 'calculators.insuranceCompare.desc', icon: GitCompare, color: '#06B6D4', path: '/health-cover-check', category: 'insurance', keywords: ['insurance', 'health', 'cover', 'check', 'family', 'sum insured', 'csr'] },
    // Credit Cards
    { id: 'cc-payoff', nameKey: 'calculators.ccPayoff.name', descKey: 'calculators.ccPayoff.desc', icon: CreditCard, color: '#06B6D4', path: '/calculator/credit-card-payoff', category: 'loans', keywords: ['credit', 'card', 'payoff', 'debt', 'avalanche', 'snowball'] },
    { id: 'cc-interest', nameKey: 'calculators.ccInterest.name', descKey: 'calculators.ccInterest.desc', icon: CreditCard, color: '#EF4444', path: '/calculator/credit-card-interest', category: 'loans', keywords: ['credit', 'card', 'interest', 'gst', 'finance', 'charge'] },
    { id: 'cc-compare', nameKey: 'calculators.ccCompare.name', descKey: 'calculators.ccCompare.desc', icon: GitCompare, color: '#8B5CF6', path: '/calculator/credit-card-compare', category: 'loans', keywords: ['credit', 'card', 'compare', 'rewards', 'fee', 'cashback', 'my cards'] },
];

/**
 * App tools that are not calculators (trackers and planners). Listed here so the
 * website's tool grid is generated from this registry too. Not part of allCalcs:
 * the app's Calculators screen and "recently used" tracking do not read it.
 */
export const appTools: CalcItem[] = [
    { id: 'expenses', nameKey: 'expenses.title', descKey: 'expenses.dailySubtitle', icon: Wallet, color: '#10B981', path: '/expenses', category: 'planning', keywords: ['expense', 'spending', 'budget', 'tracker', 'monthly', 'yearly', 'report'] },
    // 'budget-tracker' is gone (owner, 29 Nov 2026): /budget-tracker opens the expense tracker's Budget tab; old
    // saved and history entries with that id resolve through RETIRED_IDS below.
    { id: 'goal-planner', nameKey: 'goalPlanner.title', descKey: 'home.goalPlannerDesc', icon: Target, color: '#EC4899', path: '/goal-planner', category: 'planning', keywords: ['goal', 'planner', 'saving', 'target', 'house', 'education', 'retirement'] },
    { id: 'smart-planner', nameKey: 'advisor.title', descKey: 'home.financialAdvisorDesc', icon: Sparkles, color: '#8B5CF6', path: '/financial-advisor', category: 'planning', keywords: ['planner', 'insights', 'asset allocation', 'plan'] },
    { id: 'compare', nameKey: 'compare.title', descKey: 'home.compareScenariosDesc', icon: GitCompare, color: '#06B6D4', path: '/compare', category: 'planning', keywords: ['compare', 'scenario', 'investment'] },
    { id: 'business-tracker', nameKey: 'biz.title', descKey: 'biz.subtitle', icon: Briefcase, color: '#F97316', path: '/business-tracker', category: 'planning', keywords: ['business', 'shop', 'income', 'expense', 'daily'] },
    { id: 'my-loans', nameKey: 'myLoans.title', descKey: 'myLoans.subtitle', icon: Landmark, color: '#3B82F6', path: '/my-loans', category: 'loans', keywords: ['loan tracker', 'my loan', 'my loans', 'outstanding', 'balance', 'loan balance', 'emis paid', 'loan', 'tracker', 'emi', 'foreclosure', 'part payment', 'prepayment'] },
];

// ── One source for a tool's accent colour, icon and route ───────────────────
// Home, the Calculators list, Saved and History all read the entries above; none keeps its own copy.

/** The registry entry of a route (calculators first, then the app's own tools). */
export function calcByPath(path: string): CalcItem | undefined {
    return allCalcs.find((c) => c.path === path) ?? appTools.find((c) => c.path === path);
}

/** The registry entry of a fixed tool id (saved and history entries store it as calculatorId). */
export function calcById(id: string | undefined | null): CalcItem | undefined {
    if (!id) return undefined;
    const live = RETIRED_IDS[id] ?? id;
    return allCalcs.find((c) => c.id === live) ?? appTools.find((c) => c.id === live);
}

/** Tool ids that no longer have their own screen, and the tool that now holds them. */
const RETIRED_IDS: Readonly<Record<string, string>> = { 'budget-tracker': 'expenses' };

/** Saved names whose calculator is now part of another screen, by translated-name key. */
const SAVED_KEY_ROUTES: Record<string, string> = {
    'calculators.advancedSip.name': '/calculator/sip',
    'calculators.stepUpSip.name': '/calculator/sip',
    'calculators.goalSip.name': '/calculator/sip',
    'calculators.goalPlanner.name': '/goal-planner',
};
/** Saved names that are a mode of a screen, not a calculator name. */
const SAVED_TYPE_ROUTES: Record<string, string> = {
    'villa construction': '/calculator/property',
    'land value': '/calculator/property',
    'flat price': '/calculator/property',
    'live loan status': '/my-loans',
};

/**
 * The tool that saved a calculation (`Calculation.calculatorType`, e.g. 'FD Calculator', 'swp',
 * 'GST Calculator (reverse)'), or undefined when the saved name is not a known English name.
 */
export function calcForSavedType(calculatorType: string | undefined | null): CalcItem | undefined {
    if (!calculatorType) return undefined;
    const plain = calculatorType.replace(/\s*\([^)]*\)\s*$/, '');
    const key = calcNameKey(plain);
    const route = (key && SAVED_KEY_ROUTES[key]) || SAVED_TYPE_ROUTES[plain.toLowerCase().trim()];
    if (route) return calcByPath(route);
    if (!key) return undefined;
    return allCalcs.find((c) => c.nameKey === key) ?? appTools.find((c) => c.nameKey === key);
}

const channels = (hex: string): [number, number, number] | null => {
    const h = hex.trim().replace('#', '');
    const full = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
    if (!/^[0-9a-f]{6}$/i.test(full)) return null;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
};
const luminance = (rgb: number[]): number => {
    const [r, g, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};
const mix = (a: number[], b: number[], k: number): number[] => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const inkCache = new Map<string, string>();

/**
 * The shade of an accent colour to draw icons and text in: the same hue, darkened (light theme) or
 * lightened (dark theme) until it has `min` contrast on that theme's surface and on the accent's own
 * tint (`${color}15`, `${color}20`). The accent itself stays the colour of the tile.
 * `tint` is the strongest tint (0 to 1) the ink sits on.
 */
export function accentInk(color: string, isDark: boolean, min = 4.5, tint = 0.125): string {
    const id = `${color}|${isDark}|${min}|${tint}`;
    const hit = inkCache.get(id);
    if (hit) return hit;
    const rgb = channels(color);
    const base = channels(isDark ? darkColors.card : lightColors.bg);
    if (!rgb || !base) return color;
    const surface = mix(base, rgb, tint);
    const end = isDark ? [255, 255, 255] : [0, 0, 0];
    let ink: number[] = rgb;
    for (let k = 0; k <= 1 && contrast(ink, surface) < min; k += 0.04) ink = mix(rgb, end, k);
    const out = '#' + ink.map((v) => v.toString(16).padStart(2, '0')).join('');
    inkCache.set(id, out);
    return out;
}
