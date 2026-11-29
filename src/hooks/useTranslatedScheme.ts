import { useTranslation } from 'react-i18next';
import type { Scheme } from '../data/schemes';
import { useLiveRates } from './useLiveRates';
import type { SmallSavingsKey } from '../data/liveRates';

/** Schemes whose rate the Government notifies every quarter: shown from the live rates, like the calculators. */
const LIVE_RATE: Readonly<Record<string, SmallSavingsKey>> = { 'c-ssy': 'ssy', 'c-scss': 'scss' };

/** The scheme's interest rate as shown: the live small-savings rate for LIVE_RATE schemes, else its own text. */
function useRateText(): (scheme: Scheme, own: string | undefined) => string | undefined {
    const { t } = useTranslation();
    const rates = useLiveRates().smallSavings.rates;
    return (scheme, own) => {
        const key = LIVE_RATE[scheme.id];
        return key && scheme.interestRate ? t('schemes.ratePerYear', { rate: rates[key] }) : own;
    };
}

/**
 * Translates scheme content using i18n keys with fallback to original English.
 * Keys follow pattern: sd.<schemeId>.<field>
 */
export function useTranslatedScheme(scheme: Scheme): Scheme {
    const { t, i18n } = useTranslation();
    const rateText = useRateText();
    if (i18n.language === 'en') return { ...scheme, interestRate: rateText(scheme, scheme.interestRate) };

    const id = scheme.id;
    return {
        ...scheme,
        name: t(`sd.${id}.n`, { defaultValue: scheme.name }),
        description: t(`sd.${id}.d`, { defaultValue: scheme.description }),
        ministry: t(`sd.${id}.m`, { defaultValue: scheme.ministry }),
        schemeCategory: t(`sd.${id}.sc`, { defaultValue: scheme.schemeCategory }),
        benefitAmount: scheme.benefitAmount ? t(`sd.${id}.ba`, { defaultValue: scheme.benefitAmount }) : undefined,
        interestRate: rateText(scheme, scheme.interestRate ? t(`sd.${id}.ir`, { defaultValue: scheme.interestRate }) : undefined),
        maxAmount: scheme.maxAmount ? t(`sd.${id}.mx`, { defaultValue: scheme.maxAmount }) : undefined,
        taxBenefit: scheme.taxBenefit ? t(`sd.${id}.tb`, { defaultValue: scheme.taxBenefit }) : undefined,
        notes: scheme.notes ? t(`sd.${id}.nt`, { defaultValue: scheme.notes }) : undefined,
        eligibility: scheme.eligibility.map((e, i) => t(`sd.${id}.e.${i}`, { defaultValue: e })),
        benefits: scheme.benefits.map((b, i) => t(`sd.${id}.b.${i}`, { defaultValue: b })),
        documents: scheme.documents.map((d, i) => t(`sd.${id}.dc.${i}`, { defaultValue: d })),
        howToApply: scheme.howToApply.map((h, i) => t(`sd.${id}.h.${i}`, { defaultValue: h })),
    };
}

/**
 * Translate scheme for list view (only name + description for performance)
 */
export function useTranslatedSchemeList(schemeList: Scheme[]): Scheme[] {
    const { t, i18n } = useTranslation();
    const rateText = useRateText();
    if (i18n.language === 'en') return schemeList.map(scheme => (LIVE_RATE[scheme.id] ? { ...scheme, interestRate: rateText(scheme, scheme.interestRate) } : scheme));

    return schemeList.map(scheme => ({
        ...scheme,
        name: t(`sd.${scheme.id}.n`, { defaultValue: scheme.name }),
        description: t(`sd.${scheme.id}.d`, { defaultValue: scheme.description }),
        benefitAmount: scheme.benefitAmount ? t(`sd.${scheme.id}.ba`, { defaultValue: scheme.benefitAmount }) : undefined,
        interestRate: rateText(scheme, scheme.interestRate ? t(`sd.${scheme.id}.ir`, { defaultValue: scheme.interestRate }) : undefined),
    }));
}
