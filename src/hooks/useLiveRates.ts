/**
 * The rates the screens show: remote (public/config.json on fincalix.com) when the fetch at start-up
 * succeeded, otherwise the built-in copy from this build. See src/data/liveRates.ts for the rules.
 */
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { BUILT_IN_RATES, parseRates, type LiveRates, type RangeKey, type RatesResult } from '../data/liveRates';
import i18n from '../i18n';
import { formatDateUI } from '../utils/uiLocale';
import { RemoteConfigService } from '../services/remoteConfig.service';

const useRatesStore = create<RatesResult>(() => ({ rates: BUILT_IN_RATES, source: 'built-in', fallbacks: [] }));

let started = false;

async function load(): Promise<void> {
    try {
        const config = await RemoteConfigService.getConfig();
        useRatesStore.setState(parseRates((config as { rates?: unknown }).rates));
    } catch {
        useRatesStore.setState({ rates: BUILT_IN_RATES, source: 'built-in', fallbacks: [] });
    }
}

/** Called once at start-up (App.tsx). Retries once the device comes back online if it started offline. */
export function startLiveRates(): void {
    if (started) return;
    started = true;
    void load();
    if (typeof window !== 'undefined') {
        window.addEventListener('online', () => {
            if (useRatesStore.getState().source !== 'built-in') return;
            RemoteConfigService.refresh();
            void load();
        });
    }
}

/** The current rates (re-renders when the remote copy arrives). */
export const useLiveRates = (): LiveRates => useRatesStore((s) => s.rates);
/** 'remote' or 'built-in', for the "Rates as of" line. */
export const useRatesSource = (): RatesResult['source'] => useRatesStore((s) => s.source);
/** Outside React (notifications, labels). */
export const getLiveRates = (): LiveRates => useRatesStore.getState().rates;

/**
 * "Typical range 7.5–9.5% (as of 24 Nov 2026)" for the helper line under an interest-rate input, in the
 * user's language. The range and its date come from the live rates, never from a hard-coded month.
 */
export function useTypicalRange(key: RangeKey): string {
    const rates = useLiveRates();
    const date = formatDateUI(rates.ratesUpdated, { day: 'numeric', month: 'short', year: 'numeric' });
    return String(i18n.t('rates.typicalRange', { range: rates.ranges[key], date, defaultValue: 'Typical range {{range}} (as of {{date}})' }));
}

/**
 * A calculator input that starts at a live rate and follows it (when the remote rates arrive after the
 * screen opened) until the user changes it.
 */
export function useLiveDefault(live: number): [number, (v: number) => void] {
    const [value, setValue] = useState(live);
    const touched = useRef(false);
    useEffect(() => { if (!touched.current) setValue(live); }, [live]);
    return [value, (v: number) => { touched.current = true; setValue(v); }];
}
