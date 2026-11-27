/**
 * backStack — Android Back closes the open sheet, dialog or calendar before it leaves the screen.
 *
 * An overlay registers a close handler while it is open (`useBackClose(open, onClose)`); the Back
 * listener in App.tsx calls `runBackHandler()` first and navigates only when it returns false.
 * The newest handler runs first, so a calendar opened from a sheet closes before the sheet.
 *
 * A handler is taken off the stack when it runs: if an overlay does not close, the next Back press
 * goes on to the previous screen, so Back can never be trapped. Overlays that must not be dismissed
 * (the first-launch disclaimer, the required-update screen) simply do not register.
 */
import { useEffect, useRef } from 'react';

type BackHandler = () => void;

const stack: BackHandler[] = [];

/** Registers a close handler for an open overlay. Returns the function that unregisters it. */
export function pushBackHandler(fn: BackHandler): () => void {
    stack.push(fn);
    return () => {
        const i = stack.lastIndexOf(fn);
        if (i >= 0) stack.splice(i, 1);
    };
}

/** Runs the newest handler. True when an overlay handled Back (the caller then does nothing else). */
export function runBackHandler(): boolean {
    const fn = stack.pop();
    if (!fn) return false;
    try {
        fn();
    } catch (e) {
        console.error('[FinCalix] back handler failed:', e);
    }
    return true;
}

/** While `open` is true, Android Back calls `onClose` instead of leaving the screen. */
export function useBackClose(open: boolean, onClose: () => void): void {
    const latest = useRef(onClose);
    latest.current = onClose;
    useEffect(() => {
        if (!open) return;
        return pushBackHandler(() => latest.current());
    }, [open]);
}
