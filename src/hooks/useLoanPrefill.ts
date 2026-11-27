import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { getLoanPrefill, type LoanPrefill } from '../utils/trackerSave';

/**
 * The saved loan named in the address (`?loan=<id>`), read once when a loan calculator opens.
 * My Loans opens a calculator this way (values and start date filled in, tracker card open), and the
 * tracker card marks the calculator's address the same way before going to My Loans, so Back and a
 * refresh both bring the same loan back. null when there is no such loan.
 */
export function useLoanPrefill(): LoanPrefill | null {
    const location = useLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(() => getLoanPrefill(new URLSearchParams(location.search).get('loan')), []);
}
