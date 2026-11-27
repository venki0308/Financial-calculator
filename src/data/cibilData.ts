/**
 * cibilData.ts — CIBIL score bands, general tips for improving a score, myths and RBI notes.
 * No lender names, no interest rates and no lender cut-off scores: those differ by lender and go stale.
 */
import { darkColors, lightColors } from '../theme/colors';

export interface CibilRange {
    id: string; label: string; range: string; min: number; max: number;
    color: string; emoji: string; description: string;
}

export const CIBIL_RANGES: CibilRange[] = [
    { id: 'nh', label: 'No History', range: 'NH', min: 0, max: 0, color: '#94a3b8', emoji: '🆕', description: 'cibil.nhDesc' },
    { id: 'very_poor', label: 'Very Poor', range: '300–549', min: 300, max: 549, color: '#ef4444', emoji: '🔴', description: 'cibil.vpDesc' },
    { id: 'poor', label: 'Poor', range: '550–649', min: 550, max: 649, color: '#f97316', emoji: '🟠', description: 'cibil.poorDesc' },
    { id: 'average', label: 'Average', range: '650–699', min: 650, max: 699, color: '#f59e0b', emoji: '🟡', description: 'cibil.avgDesc' },
    { id: 'good', label: 'Good', range: '700–749', min: 700, max: 749, color: '#84cc16', emoji: '🟢', description: 'cibil.goodDesc' },
    { id: 'very_good', label: 'Very Good', range: '750–779', min: 750, max: 779, color: '#22c55e', emoji: '✅', description: 'cibil.vgDesc' },
    { id: 'excellent', label: 'Excellent', range: '780–900', min: 780, max: 900, color: '#10b981', emoji: '⭐', description: 'cibil.exDesc' },
];

// ─── A tier's colour as text and as a fill ───
// `color` above is the tier's identity (tints, borders, the gauge). Several of them (lime, amber, green)
// cannot be read as text on a light card, and none carries white text. These two helpers keep the same
// hue and move only its lightness until the WCAG ratio is met, so every tier stays recognisable.

const channels = (hex: string): [number, number, number] => {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map((ch) => ch + ch).join('') : h.slice(0, 6);
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
};
const luminance = ([r, g, b]: [number, number, number]): number => {
    const lin = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a: [number, number, number], b: [number, number, number]): number => {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
/** Mixes `from` towards `to` in small steps until it has `target` contrast against `against`. */
function shade(from: string, to: [number, number, number], against: [number, number, number], target: number): string {
    const base = channels(from);
    let out = base;
    for (let step = 0; step <= 25 && ratio(out, against) < target; step++) {
        const k = step / 25;
        out = base.map((v, i) => Math.round(v + (to[i] - v) * k)) as [number, number, number];
    }
    return `rgb(${out[0]}, ${out[1]}, ${out[2]})`;
}

const BLACK: [number, number, number] = [0, 0, 0];
const WHITE: [number, number, number] = [255, 255, 255];
const shadeCache = new Map<string, string>();
const cached = (key: string, make: () => string): string => {
    let v = shadeCache.get(key);
    if (!v) { v = make(); shadeCache.set(key, v); }
    return v;
};

/**
 * A tier colour for text and icons: at least 4.5:1 on that theme's cards, also on a card tinted with
 * the tier colour (the target is a little above 4.5 to leave room for the tint).
 */
export function cibilTextColor(color: string, isDark: boolean): string {
    return cached(`${color}|${isDark ? 'd' : 'l'}`, () => (isDark
        ? shade(color, WHITE, channels(darkColors.card), 5.6)
        : shade(color, BLACK, channels(lightColors.bg), 5.2)));
}

/** A tier colour as a fill under white text (4.5:1 or better); the same in both themes. */
export function cibilFillColor(color: string): string {
    return cached(`${color}|fill`, () => shade(color, BLACK, WHITE, 4.6));
}

export function getCibilTier(score: number): CibilRange {
    if (score <= 0) return CIBIL_RANGES[0]; // NH
    return CIBIL_RANGES.find(r => score >= r.min && score <= r.max) || CIBIL_RANGES[0];
}

export function getTierId(score: number): string {
    if (score <= 0) return 'nh';
    if (score < 550) return 'very_poor';
    if (score < 650) return 'poor';
    if (score < 700) return 'average';
    if (score < 750) return 'good';
    if (score < 780) return 'very_good';
    return 'excellent';
}

export const CIBIL_TIPS = [
    { id: 'payment', titleKey: 'cibil.tipPayTitle', descKey: 'cibil.tipPayDesc', impact: 'High', points: '50-100', time: '3-6 months' },
    { id: 'utilisation', titleKey: 'cibil.tipUtilTitle', descKey: 'cibil.tipUtilDesc', impact: 'High', points: '20-50', time: '1-2 months' },
    { id: 'old_accounts', titleKey: 'cibil.tipOldTitle', descKey: 'cibil.tipOldDesc', impact: 'Medium', points: '10-30', time: 'Gradual' },
    { id: 'applications', titleKey: 'cibil.tipAppTitle', descKey: 'cibil.tipAppDesc', impact: 'Medium', points: '-5 to -10 each', time: 'Immediate' },
    { id: 'credit_mix', titleKey: 'cibil.tipMixTitle', descKey: 'cibil.tipMixDesc', impact: 'Medium', points: '10-20', time: 'Gradual' },
    { id: 'errors', titleKey: 'cibil.tipErrTitle', descKey: 'cibil.tipErrDesc', impact: 'High', points: '100+', time: '30-45 days' },
    { id: 'secured_card', titleKey: 'cibil.tipSecTitle', descKey: 'cibil.tipSecDesc', impact: 'High', points: '0→700+', time: '6-12 months' },
];

export const CIBIL_MYTHS = [
    { mythKey: 'cibil.myth1', factKey: 'cibil.fact1' },
    { mythKey: 'cibil.myth2', factKey: 'cibil.fact2' },
    { mythKey: 'cibil.myth3', factKey: 'cibil.fact3' },
    { mythKey: 'cibil.myth4', factKey: 'cibil.fact4' },
    { mythKey: 'cibil.myth5', factKey: 'cibil.fact5' },
    { mythKey: 'cibil.myth6', factKey: 'cibil.fact6' },
];

export const RBI_NOTES = [
    'cibil.rbi1', 'cibil.rbi2', 'cibil.rbi3', 'cibil.rbi4', 'cibil.rbi5', 'cibil.rbi6',
];

// ─── Display-only translation keys (the English values above stay as stored/used by the website) ───
export const CIBIL_TIER_LABEL_KEYS: Record<string, string> = {
    nh: 'cibil.noHistory', very_poor: 'loanUi.tierVeryPoor', poor: 'loanUi.tierPoor', average: 'loanUi.tierAverage',
    good: 'cibil.good', very_good: 'cibil.veryGood', excellent: 'cibil.excellent',
};
export const CIBIL_TIP_TEXT_KEYS: Record<string, string> = {
    High: 'cibil.probHigh', Medium: 'cibil.probMedium',
    '3-6 months': 'loanUi.time3to6m', '1-2 months': 'loanUi.time1to2m', Gradual: 'loanUi.timeGradual',
    Immediate: 'loanUi.timeImmediate', '30-45 days': 'loanUi.time30to45d', '6-12 months': 'loanUi.time6to12m',
    '-5 to -10 each': 'loanUi.pointsEach',
};
