/**
 * cibilProfile.ts — CIBIL Profile storage engine
 * Stores the user's CIBIL score locally and gives its band and colour. It never suggests an interest rate.
 */
import { safeSetItem } from './safeStorage';
import { getTierId } from '../data/cibilData';

export type CibilTier = 'nh' | 'very_poor' | 'poor' | 'average' | 'good' | 'very_good' | 'excellent';

export interface CibilProfile {
    score: number | null;
    isNTC: boolean;
    lastUpdated: string;
    // employmentType and gender are no longer asked for or used; they stay in the type so profiles saved earlier still load.
    employmentType: 'salaried_govt' | 'salaried_private' | 'self_employed' | 'business_owner' | 'student' | 'retired' | null;
    gender: 'male' | 'female' | 'other' | null;
    history: Array<{ score: number; date: string; note?: string }>;
    isSimulated: boolean;
}

const STORAGE_KEY = 'fincalix_cibil_profile';
const ONBOARDING_KEY = 'cibil_onboarding_shown';

export const getCibilProfile = (): CibilProfile | null => {
    try { const d = localStorage.getItem(STORAGE_KEY); return d ? JSON.parse(d) : null; } catch { return null; }
};

export const saveCibilProfile = (p: CibilProfile): void => {
    safeSetItem(STORAGE_KEY, JSON.stringify(p));
};

export const clearCibilProfile = (): void => {
    localStorage.removeItem(STORAGE_KEY);
};

export const isOnboardingShown = (): boolean => localStorage.getItem(ONBOARDING_KEY) === '1';
export const markOnboardingShown = (): void => { safeSetItem(ONBOARDING_KEY, '1'); };

export const getProfileTier = (score: number | null, isNTC: boolean): CibilTier => {
    if (isNTC || score === null) return 'nh';
    return getTierId(score) as CibilTier;
};

const TIER_COLORS: Record<string, string> = {
    nh: '#94a3b8', very_poor: '#ef4444', poor: '#f97316', average: '#f59e0b',
    good: '#84cc16', very_good: '#22c55e', excellent: '#10b981',
};

export const getCibilColor = (score: number | null, isNTC: boolean): string => TIER_COLORS[getProfileTier(score, isNTC)] || '#94a3b8';