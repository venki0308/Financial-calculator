import { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

interface NumberInputProps {
    label: string;
    value: number;
    onChange: (v: number) => void;
    min: number;
    max: number;
    prefix?: string;
    suffix?: string;
    helperText?: string;
    step?: number;
}

export default function NumberInput({ label, value, onChange, min, max, prefix, suffix, helperText, step = 1 }: NumberInputProps) {
    const { t } = useTranslation();
    const [focused, setFocused] = useState(false);
    const [rawValue, setRawValue] = useState(value.toString());
    const [note, setNote] = useState<string | null>(null);
    // Decimal keyboard when the field takes fractions (12.5%, 8.75%); whole numbers keep the digit pad.
    const decimal = step < 1 || !Number.isInteger(min) || !Number.isInteger(max);
    const inputRef = useRef<HTMLInputElement>(null);

    // Sync rawValue when value prop changes externally (e.g., slider or reset)
    useEffect(() => {
        if (!focused) {
            setRawValue(value.toString());
        }
    }, [value, focused]);

    const handleFocus = () => {
        setFocused(true);
        setRawValue(value.toString());
    };

    const handleBlur = () => {
        setFocused(false);
        // NaN check (not `|| min`): a typed "0" is falsy but is a valid number
        // and must go through the normal min/max clamp, not be treated as empty.
        const p = parseFloat(rawValue);
        let v = Number.isNaN(p) ? min : p;
        v = Math.max(min, Math.min(max, v));
        // A value outside the limits (or a blank) is replaced: say so under the field, so the figures
        // are never silently worked out from a number the user did not type.
        const shown = `${prefix ?? ''}${formatDisplay(v)}${suffix ?? ''}`.trim();
        setNote(Number.isNaN(p) ? t('numberInput.blankUsed', { value: shown })
            : p < min ? t('numberInput.belowMin', { value: shown })
            : p > max ? t('numberInput.aboveMax', { value: shown })
            : null);
        setRawValue(v.toString());
        onChange(v);
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const newRaw = e.target.value;
        setRawValue(newRaw);

        // Real-time update: parse and send to parent on every keystroke
        const parsed = parseFloat(newRaw);
        if (!isNaN(parsed) && parsed >= min && parsed <= max) {
            onChange(parsed);
        }
    };

    const displayValue = focused ? rawValue : formatDisplay(value);

    return (
        <div
            className={`p-4 rounded-2xl border transition-all duration-200 cursor-text ${focused
                ? 'bg-brand-green/5 border-brand-green/40'
                : 'bg-white dark:bg-card border-slate-200 dark:border-border shadow-sm dark:shadow-none'
                }`}
            onClick={() => inputRef.current?.focus()}
            onContextMenu={(e) => e.preventDefault()}
            style={{ userSelect: 'none' }}
        >
            <label className="block text-xs font-medium text-slate-500 dark:text-muted-foreground mb-2">{label}</label>
            <div className="flex items-center gap-1">
                {prefix && !focused && <span className="text-slate-700 dark:text-slate-300 text-lg font-semibold">{prefix}</span>}
                <input
                    ref={inputRef}
                    type="text"
                    inputMode={decimal ? 'decimal' : 'numeric'}
                    pattern={decimal ? undefined : '[0-9]*'}
                    value={displayValue}
                    onChange={handleChange}
                    onFocus={handleFocus}
                    onBlur={handleBlur}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-gramm="false"
                    data-gramm_editor="false"
                    data-enable-grammarly="false"
                    onContextMenu={(e) => e.preventDefault()}
                    onSelect={(e) => e.preventDefault()}
                    className="flex-1 bg-transparent text-slate-900 dark:text-foreground text-lg font-bold outline-none w-full"
                    readOnly={!focused}
                />
                {suffix && !focused && <span className="text-slate-600 dark:text-slate-400 text-lg font-semibold">{suffix}</span>}
            </div>
            {helperText && <p className="text-[11px] text-slate-400 dark:text-muted-foreground mt-1.5">{helperText}</p>}
            {note && <p className="text-[11px] mt-1.5 break-words" style={{ color: 'var(--warning-text)' }} role="status" data-number-note>{note}</p>}
        </div>
    );
}

function formatDisplay(value: number): string {
    return value.toLocaleString('en-IN');
}
