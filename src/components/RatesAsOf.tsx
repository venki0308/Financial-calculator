import { useTranslation } from 'react-i18next';
import { useLiveRates, useRatesSource } from '../hooks/useLiveRates';
import { formatDateUI } from '../utils/uiLocale';

/**
 * "Rates as of 24 Nov 2026" in the user's language: the date the live rates were checked
 * (public/config.json → rates.ratesUpdated). data-rates-source says whether the remote copy or the
 * built-in one is shown (used by the audits and the emulator check).
 */
export default function RatesAsOf({ className = 'text-[10px] text-muted-foreground' }: { className?: string }) {
    const { t } = useTranslation();
    const rates = useLiveRates();
    const source = useRatesSource();
    const date = formatDateUI(rates.ratesUpdated, { day: 'numeric', month: 'short', year: 'numeric' });
    return (
        <p className={className} data-rates-source={source} data-rates-date={rates.ratesUpdated}>
            {t('rates.asOf', { date, defaultValue: `Rates as of ${date}` })}
        </p>
    );
}
