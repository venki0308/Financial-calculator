import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Delete, Clock, Copy, Check, Hash, ArrowLeft } from 'lucide-react';
import { trackCalculated } from '../lib/analytics';
import { useNavigate } from 'react-router-dom';
import { useTrackCalculator } from '../hooks/useTrackCalculator';
import { AnimatePresence, motion } from 'framer-motion';
import DisclaimerComponent from '../components/DisclaimerComponent';

type CalcMode = 'normal' | 'scientific' | 'programming';
type WordSize = 8 | 16 | 32 | 64;
type Base = 2 | 8 | 10 | 16;

interface HistoryItem {
    expression: string;
    result: string;
    ts: number;
}

function clampToWordSize(n: number | bigint, bits: WordSize): number {
    const big = typeof n === 'bigint' ? n : BigInt(Math.trunc(n));
    const mask = (BigInt(1) << BigInt(bits)) - BigInt(1);
    return Number(big & mask);
}

function toBase(value: number, base: Base, bits: WordSize, group = true): string {
    const clamped = clampToWordSize(value, bits);
    if (base === 16) return clamped.toString(16).toUpperCase();
    if (base === 8) return clamped.toString(8);
    if (base === 2) {
        const s = clamped.toString(2);
        // group nibbles
        return group ? s.padStart(Math.ceil(s.length / 4) * 4, '0').replace(/(.{4})/g, '$1 ').trim() : s;
    }
    return clamped.toString(10);
}

// ─── Expression engine (Scientific and Normal) ──────────────────────────────
// What the keys type is what is worked out: "sin⁻¹(" is the inverse sine, "2π" is 2 × π, "1E3" is
// 1 × 10³, "10mod3" is the remainder. Ordinary maths rules: brackets, then x! and powers (from the right:
// 2^3^2 = 2^9), then a leading minus (−2² = −4), then × ÷ mod (and a number written next to a bracket,
// π, e or a function: 2π, 3(4)), then + −. Anything the parser cannot read gives Error, never a part answer.

/** Function keys, longest first so "sinh⁻¹(" is read before "sin(". */
const FUNCS = ['sinh⁻¹(', 'cosh⁻¹(', 'tanh⁻¹(', 'sin⁻¹(', 'cos⁻¹(', 'tan⁻¹(', 'sinh(', 'cosh(', 'tanh(', 'sin(', 'cos(', 'tan(',
    'log2(', 'log(', 'ln(', 'sqrt(', 'cbrt(', 'abs(', 'nthRoot(', 'nCr(', 'nPr(', 'EXP('];
/** Whole tokens Backspace removes at once. */
const WORDS = [...FUNCS, 'mod', 'Ans'];

type Tok = { k: 'num'; v: number } | { k: 'const'; v: number } | { k: 'ans' } | { k: 'fn'; name: string } | { k: 'op'; v: string };

function tokenize(src: string): Tok[] | null {
    const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s+/g, '');
    const out: Tok[] = [];
    let i = 0;
    while (i < s.length) {
        const fn = FUNCS.find((f) => s.startsWith(f, i));
        if (fn) { out.push({ k: 'fn', name: fn.slice(0, -1) }); i += fn.length; continue; }
        if (s.startsWith('mod', i)) { out.push({ k: 'op', v: 'mod' }); i += 3; continue; }
        if (s.startsWith('Ans', i)) { out.push({ k: 'ans' }); i += 3; continue; }
        if (s.startsWith('pi', i)) { out.push({ k: 'const', v: Math.PI }); i += 2; continue; }
        const c = s[i];
        if (c === 'π') { out.push({ k: 'const', v: Math.PI }); i++; continue; }
        if (c === 'e') { out.push({ k: 'const', v: Math.E }); i++; continue; }
        if (/[\d.]/.test(c)) {
            // a number, with an optional "E" power of ten (1E3, 2.5E−4)
            const m = s.slice(i).match(/^(\d*\.?\d*)(E[+-]?\d+)?/);
            if (!m || !m[1] || m[1] === '.' || (m[1].match(/\./g) || []).length > 1) return null;
            if (s[i + m[0].length] === '.') return null;     // 1.2.3
            if (!m[2] && s[i + m[0].length] === 'E' && !s.startsWith('EXP(', i + m[0].length)) return null;   // 1E with no power yet
            out.push({ k: 'num', v: Number(m[0].replace('E', 'e')) });
            i += m[0].length;
            continue;
        }
        if ('+-*/^!(),%'.includes(c)) { out.push({ k: 'op', v: c === '%' ? 'mod' : c }); i++; continue; }
        return null;
    }
    return out;
}

const factorialOf = (n: number): number => {
    if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
    let r = 1;
    for (let i = 2; i <= n; i++) r *= i;
    return r;
};

/** The value of a typed expression, or NaN when it cannot be read or has no answer (1 ÷ 0, tan 90°). */
export function evaluate(src: string, isDeg: boolean, ans: number): number {
    const toks = tokenize(src);
    if (!toks || !toks.length) return NaN;
    let p = 0;
    const peek = () => toks[p];
    const isOp = (t: Tok | undefined, v: string) => !!t && t.k === 'op' && t.v === v;
    const fail = () => { throw new Error('syntax'); };
    const startsPrimary = (t: Tok | undefined) => !!t && (t.k === 'num' || t.k === 'const' || t.k === 'ans' || t.k === 'fn' || isOp(t, '('));
    // A missing closing bracket at the very end is allowed (sin(30 reads as sin(30)).
    const close = () => { if (isOp(peek(), ')')) p++; else if (p < toks.length) fail(); };

    const D = Math.PI / 180;
    const snap = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v);
    const fns: Record<string, (a: number[]) => number> = {
        'sin': ([x]) => snap(Math.sin(isDeg ? x * D : x)),
        'cos': ([x]) => snap(Math.cos(isDeg ? x * D : x)),
        'tan': ([x]) => {
            if (isDeg) { const r = ((x % 180) + 180) % 180; if (Math.abs(r - 90) < 1e-9) return NaN; return snap(Math.tan(x * D)); }
            return Math.abs(Math.cos(x)) < 1e-12 ? NaN : snap(Math.tan(x));
        },
        'sin⁻¹': ([x]) => Math.asin(x) / (isDeg ? D : 1),
        'cos⁻¹': ([x]) => Math.acos(x) / (isDeg ? D : 1),
        'tan⁻¹': ([x]) => Math.atan(x) / (isDeg ? D : 1),
        'sinh': ([x]) => Math.sinh(x), 'cosh': ([x]) => Math.cosh(x), 'tanh': ([x]) => Math.tanh(x),
        'sinh⁻¹': ([x]) => Math.asinh(x), 'cosh⁻¹': ([x]) => Math.acosh(x), 'tanh⁻¹': ([x]) => Math.atanh(x),
        'log': ([x]) => Math.log10(x), 'log2': ([x]) => Math.log2(x), 'ln': ([x]) => Math.log(x),
        'sqrt': ([x]) => Math.sqrt(x), 'cbrt': ([x]) => Math.cbrt(x), 'abs': ([x]) => Math.abs(x),
        'EXP': ([x]) => Math.exp(x),
        'nthRoot': ([x, n]) => (n === undefined || n === 0 || (x < 0 && n % 2 === 0) ? NaN : Math.sign(x) * Math.pow(Math.abs(x), 1 / n)),
        'nCr': ([n, r]) => (r === undefined || !Number.isInteger(n) || !Number.isInteger(r) || r < 0 || r > n ? NaN : Math.round(factorialOf(n) / (factorialOf(r) * factorialOf(n - r)))),
        'nPr': ([n, r]) => (r === undefined || !Number.isInteger(n) || !Number.isInteger(r) || r < 0 || r > n ? NaN : Math.round(factorialOf(n) / factorialOf(n - r))),
    };
    const ARITY: Record<string, number> = { nthRoot: 2, nCr: 2, nPr: 2 };

    const primary = (): number => {
        const t = peek();
        if (!t) return fail() as never;
        p++;
        if (t.k === 'num' || t.k === 'const') return t.v;
        if (t.k === 'ans') return ans;
        if (t.k === 'fn') {
            const args = [expr()];
            while (isOp(peek(), ',')) { p++; args.push(expr()); }
            close();
            if (args.length !== (ARITY[t.name] ?? 1)) return NaN;
            return fns[t.name](args);
        }
        if (isOp(t, '(')) { const v = expr(); close(); return v; }
        return fail() as never;
    };
    const postfix = (): number => {
        let v = primary();
        while (isOp(peek(), '!')) { p++; v = factorialOf(v); }
        return v;
    };
    const power = (): number => {
        const base = postfix();
        if (isOp(peek(), '^')) { p++; return Math.pow(base, unary()); }   // right to left: 2^3^2 = 2^(3^2)
        return base;
    };
    const unary = (): number => {
        if (isOp(peek(), '-')) { p++; return -unary(); }   // −2² = −(2²)
        if (isOp(peek(), '+')) { p++; return unary(); }
        return power();
    };
    const term = (): number => {
        let v = unary();
        for (;;) {
            const t = peek();
            if (isOp(t, '*')) { p++; v *= unary(); }
            else if (isOp(t, '/')) { p++; v /= unary(); }
            else if (isOp(t, 'mod')) { p++; v %= unary(); }
            else if (startsPrimary(t)) v *= unary();       // 2π, 3(4), sin(30)cos(60)
            else return v;
        }
    };
    function expr(): number {
        let v = term();
        for (;;) {
            if (isOp(peek(), '+')) { p++; v += term(); }
            else if (isOp(peek(), '-')) { p++; v -= term(); }
            else return v;
        }
    }
    try {
        const v = expr();
        return p === toks.length ? v : NaN;   // something left over that could not be read: Error
    } catch {
        return NaN;
    }
}

/** The answer as shown: 12 significant digits, very large or very small answers as 1e+300 / 1e-11. */
export function formatAnswer(x: number): string {
    if (!Number.isFinite(x)) return 'Error';
    if (x === 0) return '0';
    const r = Number(x.toPrecision(12));
    if (!Number.isFinite(r)) return 'Error';
    const a = Math.abs(r);
    if (a >= 1e15 || a < 1e-9) return r.toExponential();
    return String(r);
}

export default function ScientificCalculator() {
    useTrackCalculator();
    const { t } = useTranslation();
    const navigate = useNavigate();

    const [calcMode, setCalcMode] = useState<CalcMode>('scientific');
    const [expression, setExpression] = useState('');
    const [result, setResult] = useState('');
    const [isDeg, setIsDeg] = useState(true);
    // Casio-style: last answer reusable in the next expression via the Ans key
    const [lastAns, setLastAns] = useState('0');
    // S⇔D: show the decimal result as its best-match fraction (Classwiz style)
    const [asFraction, setAsFraction] = useState(false);
    const [isInverse, setIsInverse] = useState(false);
    const [isHyp, setIsHyp] = useState(false);
    const [memory, setMemory] = useState(0);
    const [history, setHistory] = useState<HistoryItem[]>([]);
    const [showHistory, setShowHistory] = useState(false);
    const [copied, setCopied] = useState('');

    // Programming mode state
    const [progBase, setProgBase] = useState<Base>(10);
    const [wordSize, setWordSize] = useState<WordSize>(32);
    const [progInput, setProgInput] = useState('0');
    // A pending two-number operation (12 AND …): the first number and the operation, worked out on "=".
    const [progPending, setProgPending] = useState<{ value: number; op: string } | null>(null);
    const [progError, setProgError] = useState(false);

    const displayRef = useRef<HTMLDivElement>(null);


    useEffect(() => {
        if (displayRef.current) {
            displayRef.current.scrollLeft = displayRef.current.scrollWidth;
        }
    }, [expression, result]);

    const copyText = (text: string, key: string) => {
        navigator.clipboard.writeText(text).catch(() => {});
        setCopied(key);
        setTimeout(() => setCopied(''), 1500);
    };

    const evaluateExpression = (expr: string): string => formatAnswer(evaluate(expr, isDeg, Number(lastAns) || 0));

    const CONTINUES = ['+', '-', '*', '/', '^', 'mod', '!', ','];
    const handleInput = (val: string) => {
        if (result) {
            // After "=": an operation carries on from the answer (as Ans when it is written as 1e+300);
            // anything else starts a new sum.
            const carries = result !== 'Error' && (CONTINUES.includes(val) || val.startsWith('^'));
            setExpression(carries ? (/e/.test(result) ? 'Ans' : result) + val : val);
            setResult('');
        } else {
            setExpression(prev => prev + val);
        }
    };

    const handleCalculate = () => {
        if (!expression) return;
        const res = evaluateExpression(expression);
        setResult(res);
        if (res !== 'Error') {
            setLastAns(res);
            setAsFraction(false);
            setHistory(h => [{ expression, result: res, ts: Date.now() }, ...h].slice(0, 10));
            trackCalculated();
        }
    };

    // Best rational approximation via continued fractions — powers the Casio
    // Classwiz-style S⇔D toggle. Returns null when the value has no "nice"
    // fraction (keeps the decimal instead of showing 1234567/99991).
    const toFraction = (x: number): string | null => {
        if (!isFinite(x) || Number.isInteger(x)) return null;
        const sign = x < 0 ? '-' : '';
        const target = Math.abs(x);
        let h1 = 1, h0 = 0, k1 = 0, k0 = 1, b = target;
        for (let i = 0; i < 40; i++) {
            const a = Math.floor(b);
            [h1, h0] = [a * h1 + h0, h1];
            [k1, k0] = [a * k1 + k0, k1];
            if (k1 > 9999) return null;
            if (Math.abs(target - h1 / k1) < 1e-11 * Math.max(1, target)) break;
            const frac = b - a;
            if (frac < 1e-12) break;
            b = 1 / frac;
        }
        if (k1 <= 1 || Math.abs(target - h1 / k1) > 1e-9 * Math.max(1, target)) return null;
        return `${sign}${h1}/${k1}`;
    };

    // Live auto-calculation: evaluate as the user types; '=' just commits the
    // answer to history/Ans. Incomplete expressions ('8*') evaluate to Error
    // and simply show no preview.
    const livePreview = (() => {
        if (result || !expression) return '';
        const r = evaluateExpression(expression);
        return r === 'Error' ? '' : r;
    })();

    const handleClear = () => { setExpression(''); setResult(''); };
    // Backspace takes off the last key: a whole "sin⁻¹(" or "mod", else one character.
    const handleBackspace = () => {
        if (result) { setExpression(result === 'Error' ? '' : result); setResult(''); return; }
        setExpression(prev => {
            const w = WORDS.find((x) => prev.endsWith(x));
            return w ? prev.slice(0, -w.length) : prev.slice(0, -1);
        });
    };
    // CE clears the last entry (the number being typed, or the last key), C clears everything.
    const handleClearEntry = () => {
        if (result) { setExpression(''); setResult(''); return; }
        setExpression(prev => {
            const num = prev.match(/(\d*\.?\d+(E[+-]?\d*)?|\d+\.)$/);
            if (num) return prev.slice(0, -num[0].length);
            const w = WORDS.find((x) => prev.endsWith(x));
            return w ? prev.slice(0, -w.length) : prev.slice(0, -1);
        });
    };
    const handleSignToggle = () => {
        if (result) { const v = parseFloat(result); if (!isNaN(v)) { setResult((-v).toString()); setExpression((-v).toString()); } }
        else if (expression) {
            if (expression.startsWith('-(') && expression.endsWith(')')) setExpression(expression.slice(2, -1));
            else setExpression(`-(${expression})`);
        }
    };
    const handleMemory = (action: string) => {
        const cv = result ? parseFloat(result) : Number(evaluateExpression(expression));
        const val = isNaN(cv) ? 0 : cv;
        if (action === 'M+') setMemory(p => p + val);
        else if (action === 'M-') setMemory(p => p - val);
        else if (action === 'MR') handleInput(memory.toString());
        else if (action === 'MC') setMemory(0);
    };

    // INV and HYP change what the trig keys type, so the expression says which function it is.
    const trigKey = (f: 'sin' | 'cos' | 'tan') => `${f}${isHyp ? 'h' : ''}${isInverse ? '⁻¹' : ''}`;

    // ─── Programming mode ───────────────────────────────────────────────────
    const progValue = (() => {
        const v = parseInt(progInput.replace(/\s/g, ''), progBase);
        return Number.isFinite(v) ? v : 0;
    })();
    const writeProg = (v: number | bigint, base: Base = progBase) => setProgInput(toBase(clampToWordSize(v, wordSize), base, wordSize, false));

    // Tapping a base row shows the SAME number in that base and types in it from now on.
    const changeBase = (b: Base) => {
        if (b === progBase) return;
        writeProg(progValue, b);
        setProgBase(b);
    };
    const handleProgInput = (digit: string) => {
        setProgError(false);
        setProgInput(prev => (prev === '0' ? digit : prev + digit));
    };
    const applyProg = (a: number, op: string, b: number): number | bigint | null => {
        const A = BigInt(Math.trunc(a)), B = BigInt(Math.trunc(b));
        switch (op) {
            case 'AND': return A & B;
            case 'OR': return A | B;
            case 'XOR': return A ^ B;
            case 'MOD': return b === 0 ? null : A % B;
            case '+': return A + B;
            case '−': return A - B;
            case '×': return A * B;
            case '÷': return b === 0 ? null : A / B;   // whole-number division
            default: return null;
        }
    };
    const finishProg = (): number | null => {
        if (!progPending) return progValue;
        const r = applyProg(progPending.value, progPending.op, progValue);
        setProgPending(null);
        if (r === null) { setProgError(true); setProgInput('0'); return null; }
        const v = clampToWordSize(r, wordSize);
        writeProg(v);
        return v;
    };
    const handleProgOp = (op: string) => {
        setProgError(false);
        if (op === 'NOT') { writeProg(~BigInt(progValue)); return; }
        if (op === 'SHL') { writeProg(BigInt(progValue) << BigInt(1)); return; }
        if (op === 'SHR') { writeProg(BigInt(progValue) >> BigInt(1)); return; }
        if (op === '=') { finishProg(); return; }
        // A two-number operation: keep the first number, then type the second one.
        const first = progPending ? finishProg() : progValue;
        if (first === null) return;
        setProgPending({ value: first, op });
        setProgInput('0');
    };
    const clearProg = () => { setProgInput('0'); setProgPending(null); setProgError(false); };

    // ─── UI Classes ─────────────────────────────────────────────────────────
    const btnBase = "h-14 rounded-2xl flex items-center justify-center font-medium transition-all active:scale-95 touch-manipulation select-none";
    const numCls = `${btnBase} bg-card text-foreground border border-border text-2xl font-semibold shadow-sm`;
    const opCls = `${btnBase} bg-brand-purple/10 text-brand-purple border border-brand-purple/20 text-xl font-bold`;
    const fnCls = `${btnBase} bg-muted/50 text-muted-foreground border border-border text-xs`;
    const togCls = (on: boolean) => `${btnBase} border text-xs transition-colors ${on ? 'bg-brand-purple/20 border-brand-purple/40 text-brand-purple shadow-sm' : 'bg-muted/50 border-border text-muted-foreground'}`;
    const progBtnCls = (enabled: boolean) => `${btnBase} text-xl font-semibold border ${enabled ? 'bg-card text-foreground border-border shadow-sm' : 'bg-card/30 text-muted-foreground/30 border-transparent cursor-not-allowed'}`;

    const PROG_BINARY = ['AND', 'OR', 'XOR', 'MOD', '+', '−', '×', '÷'];
    // Digits in the usual 7 8 9 / 4 5 6 / 1 2 3 / 0 order, with the hex letters above them.
    const progPad: string[] = ['D', 'E', 'F', '÷', 'A', 'B', 'C', '×', '7', '8', '9', '−', '4', '5', '6', '+', '1', '2', '3', '=', '0'];
    const baseDigits: Record<Base, string> = { 16: '0123456789ABCDEF', 10: '0123456789', 8: '01234567', 2: '01' };

    return (
        <div className="max-w-md mx-auto px-4 pt-14 pb-4 animate-fade-in bg-background h-[100dvh] flex flex-col">
            {/* Header / Mode Tab Bar */}
            <div className="flex items-center gap-2 mb-4 shrink-0">
                <button onClick={() => navigate(-1)} aria-label={t('common.back')} className="p-2 rounded-xl bg-card border border-border">
                    <ArrowLeft size={18} className="text-muted-foreground" />
                </button>
                <div className="flex flex-1 gap-1 bg-muted border border-border rounded-xl p-1 shadow-inner">
                    {(['normal', 'scientific', 'programming'] as CalcMode[]).map(m => (
                        <button
                            key={m}
                            onClick={() => setCalcMode(m)}
                            className={`flex-1 py-2.5 rounded-lg text-[11px] font-bold capitalize transition-all ${
                                calcMode === m
                                    ? 'bg-card text-foreground shadow-sm border border-border/50'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            {t(`loanUi.mode_${m}`, m)}
                        </button>
                    ))}
                </div>
            </div>

            {/* ═══════════════════ PROGRAMMING MODE ═══════════════════════════ */}
            {calcMode === 'programming' && (
                <div className="flex flex-col flex-1 min-h-0">
                    {/* Display: the number in all four bases (tap a row to type in that base) */}
                    <div className="shrink-0 bg-gradient-to-br from-card to-card/50 border border-border shadow-sm rounded-3xl p-4 space-y-2 relative overflow-hidden mb-3">
                        {/* Decorative background element */}
                        <div className="absolute -top-4 -right-4 p-4 opacity-5 pointer-events-none">
                            <Hash size={120} />
                        </div>
                        <p className="text-right text-xs font-mono text-muted-foreground min-h-[16px]" data-prog-pending>
                            {progError ? t('loanUi.calcError', 'Error') : progPending ? `${toBase(progPending.value, progBase, wordSize)} ${progPending.op}` : ''}
                        </p>
                        {([{ base: 16, label: 'HEX' }, { base: 10, label: 'DEC' }, { base: 8, label: 'OCT' }, { base: 2, label: 'BIN' }] as { base: Base; label: string }[]).map(({ base, label }) => (
                            <button
                                key={base}
                                onClick={() => changeBase(base)}
                                aria-pressed={progBase === base}
                                className={`w-full flex items-center gap-3 p-2 rounded-xl transition-all ${progBase === base ? 'bg-brand-purple/10 ring-1 ring-brand-purple/30' : 'hover:bg-muted/50'}`}
                            >
                                <span className={`text-[10px] font-bold w-8 text-right ${progBase === base ? 'text-brand-purple' : 'text-muted-foreground'}`}>{label}</span>
                                <span className={`text-right flex-1 font-mono tracking-wide break-all ${progBase === base ? 'text-foreground text-lg' : 'text-muted-foreground text-sm'}`}>
                                    {toBase(progValue, base, wordSize)}
                                </span>
                            </button>
                        ))}
                    </div>

                    <div className="space-y-3 flex-1 overflow-y-auto hide-scrollbar pb-6">
                        {/* Word Size */}
                        <div className="flex gap-2">
                            {([8, 16, 32, 64] as WordSize[]).map(ws => (
                                <button key={ws} onClick={() => setWordSize(ws)}
                                    className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all border ${wordSize === ws ? 'bg-brand-purple text-white border-brand-purple shadow-md' : 'bg-card border-border text-muted-foreground hover:bg-muted'}`}>
                                    {ws}-bit
                                </button>
                            ))}
                        </div>

                        {/* Bitwise ops */}
                        <div className="grid grid-cols-4 gap-2">
                            {['AND', 'OR', 'XOR', 'NOT', 'SHL', 'SHR', 'MOD'].map(op => (
                                <button key={op} onClick={() => handleProgOp(op)}
                                    aria-pressed={progPending?.op === op ? true : undefined}
                                    className={`${fnCls} font-bold hover:bg-muted/80`}>
                                    {op}
                                </button>
                            ))}
                            <button onClick={clearProg} className={`${btnBase} bg-red-500/10 border border-red-500/20 text-red-500 font-bold hover:bg-red-500/20`}>C</button>
                        </div>

                        {/* Digit pad */}
                        <div className="grid grid-cols-4 gap-2">
                            {progPad.map(d => {
                                if (d === '=') return (
                                    <button key={d} onClick={() => handleProgOp('=')} className={`${btnBase} row-span-2 h-auto text-2xl font-bold bg-brand-purple text-white`}>=</button>
                                );
                                if (PROG_BINARY.includes(d)) return (
                                    <button key={d} onClick={() => handleProgOp(d)} aria-pressed={progPending?.op === d ? true : undefined} className={opCls}>{d}</button>
                                );
                                const isEnabled = baseDigits[progBase].includes(d);
                                return (
                                    <button key={d}
                                        disabled={!isEnabled}
                                        onClick={() => isEnabled ? handleProgInput(d) : undefined}
                                        className={`${progBtnCls(isEnabled)} ${d === '0' ? 'col-span-3' : ''}`}>
                                        {d}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <button onClick={() => setProgInput(p => p.slice(0, -1) || '0')} aria-label={t('scientific.backspace')} className={`${btnBase} bg-muted text-foreground border border-border hover:bg-muted/80`}>
                                <Delete size={18} />
                            </button>
                            <button onClick={() => copyText(progInput, 'prog')} aria-label={t('scientific.copy')} className={`${btnBase} bg-brand-purple/10 border border-brand-purple/20 text-brand-purple hover:bg-brand-purple/20`}>
                                {copied === 'prog' ? <Check size={16} /> : <Copy size={16} />}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══════════════════ NORMAL & SCIENTIFIC MODES ═══════════════════ */}
            {calcMode !== 'programming' && (
                <div className="flex flex-col flex-1 min-h-0">
                    {/* Display */}
                    <div className="p-5 rounded-3xl bg-gradient-to-br from-purple-600/10 to-indigo-600/10 border border-purple-500/20 mb-4 min-h-[140px] shrink-0 flex flex-col items-end justify-end relative overflow-hidden shadow-sm">
                        {memory !== 0 && (
                            <div className="absolute top-4 left-5 px-2 py-0.5 bg-brand-purple/20 text-brand-purple rounded text-xs font-bold border border-brand-purple/30">M = {memory}</div>
                        )}
                        <div className="flex gap-3 absolute top-4 right-5 items-center">
                            {calcMode === 'scientific' && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 bg-background/50 rounded text-foreground/70 border border-border shadow-sm">{isDeg ? 'DEG' : 'RAD'}</span>
                            )}
                            <button onClick={() => setShowHistory(p => !p)} aria-label={t('profile.history', 'History')} className="text-muted-foreground hover:text-brand-purple transition-colors p-1.5 bg-background/50 rounded-full border border-border shadow-sm">
                                <Clock size={14} />
                            </button>
                        </div>
                        <div ref={displayRef} className="w-full text-right text-foreground/70 text-sm min-h-[24px] overflow-x-auto whitespace-nowrap scrollbar-hide mb-2 mt-6 font-medium tracking-wide">
                            {expression || '0'}
                        </div>
                        {/* The padding with the same negative margin keeps the tall digits inside this scroll box (they were cut off at the bottom). */}
                        <div className="w-full flex items-center justify-end gap-2">
                            <div className="flex-1 min-w-0 text-right text-foreground text-5xl font-black overflow-x-auto whitespace-nowrap scrollbar-hide tracking-tight py-2.5 -my-2.5">
                                {result
                                    ? (result === 'Error' ? t('loanUi.calcError', 'Error') : ((asFraction && toFraction(parseFloat(result))) || result))
                                    : livePreview
                                        ? <span className="text-muted-foreground">{livePreview}</span>
                                        : ''}
                            </div>
                            {result && result !== 'Error' && (
                                <button onClick={() => copyText(result, 'result')} aria-label={t('scientific.copy')} className="shrink-0 text-brand-purple/80 p-1">
                                    {copied === 'result' ? <Check size={18} className="opacity-80" /> : <Copy size={18} className="opacity-60 hover:opacity-100 transition-opacity" />}
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto hide-scrollbar pb-6 space-y-2">
                        {/* History panel */}
                        <AnimatePresence>
                            {showHistory && history.length > 0 && (
                                <motion.div
                                    initial={{ height: 0, opacity: 0, scale: 0.95 }}
                                    animate={{ height: 'auto', opacity: 1, scale: 1 }}
                                    exit={{ height: 0, opacity: 0, scale: 0.95 }}
                                    transition={{ duration: 0.2 }}
                                    className="overflow-hidden mb-4 rounded-2xl bg-card border border-border shadow-lg"
                                >
                                    <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/50">
                                        <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{t('profile.history', 'History')}</span>
                                        <button onClick={() => setHistory([])} className="text-[11px] text-red-500 font-bold hover:bg-red-500/10 px-2 py-1 rounded transition-colors">{t('expenses.clearAll', 'Clear All')}</button>
                                    </div>
                                    <div className="divide-y divide-border max-h-48 overflow-y-auto">
                                        {history.map((h, i) => (
                                            <button key={i} onClick={() => { setExpression(h.expression); setResult(h.result); setShowHistory(false); }}
                                                className="w-full text-right px-4 py-3 hover:bg-muted/50 transition-colors focus:bg-muted outline-none">
                                                <p className="text-muted-foreground text-[11px] font-medium mb-1">{h.expression}</p>
                                                <p className="text-foreground font-bold text-base text-brand-purple">= {h.result}</p>
                                            </button>
                                        ))}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* Scientific: mem + toggle row */}
                    {calcMode === 'scientific' && (
                        <div className="grid grid-cols-5 gap-2 mb-2">
                            <button className={togCls(!isDeg)} onClick={() => setIsDeg(!isDeg)}>{isDeg ? 'DEG' : 'RAD'}</button>
                            <button className={fnCls} onClick={() => handleMemory('MC')}>MC</button>
                            <button className={fnCls} onClick={() => handleMemory('MR')}>MR</button>
                            <button className={fnCls} onClick={() => handleMemory('M+')}>M+</button>
                            <button className={fnCls} onClick={() => handleMemory('M-')}>M-</button>
                        </div>
                    )}

                    {/* Scientific: function rows */}
                    {calcMode === 'scientific' && (
                        <div className="grid grid-cols-5 gap-2 mb-2">
                            <button className={fnCls} onClick={() => handleInput('cbrt(')}>∛x</button>
                            <button className={fnCls} onClick={() => handleInput('^3')}>x³</button>
                            <button className={fnCls} onClick={() => handleInput('nthRoot(')}>y√x</button>
                            <button className={fnCls} onClick={() => handleInput('log2(')}>log₂</button>
                            <button className={fnCls} onClick={() => handleInput('mod')}>mod</button>

                            <button className={togCls(isInverse)} onClick={() => setIsInverse(!isInverse)} aria-pressed={isInverse}>INV</button>
                            <button className={togCls(isHyp)} onClick={() => setIsHyp(!isHyp)} aria-pressed={isHyp}>HYP</button>
                            <button className={fnCls} onClick={() => handleInput(`${trigKey('sin')}(`)}>{trigKey('sin')}</button>
                            <button className={fnCls} onClick={() => handleInput(`${trigKey('cos')}(`)}>{trigKey('cos')}</button>
                            <button className={fnCls} onClick={() => handleInput(`${trigKey('tan')}(`)}>{trigKey('tan')}</button>

                            <button className={fnCls} onClick={() => handleInput('e')}>e</button>
                            <button className={fnCls} onClick={() => handleInput('ln(')}>ln</button>
                            <button className={fnCls} onClick={() => handleInput('log(')}>log</button>
                            <button className={fnCls} onClick={() => handleInput('(')}>{'('}</button>
                            <button className={fnCls} onClick={() => handleInput(')')}>{')'}</button>

                            <button className={fnCls} onClick={() => handleInput('π')}>π</button>
                            <button className={fnCls} onClick={() => handleInput('^')}>x^y</button>
                            <button className={fnCls} onClick={() => handleInput('^2')}>x²</button>
                            <button className={fnCls} onClick={() => handleInput('sqrt(')}>√</button>
                            <button className={fnCls} onClick={() => handleInput('abs(')}>|x|</button>

                            <button className={fnCls} onClick={() => handleInput('nCr(')}>nCr</button>
                            <button className={fnCls} onClick={() => handleInput('nPr(')}>nPr</button>
                            <button className={fnCls} onClick={() => handleInput('Ans')}>Ans</button>
                            <button className={togCls(asFraction)} onClick={() => setAsFraction(f => !f)} aria-pressed={asFraction}>F⇄D</button>
                            {/* nCr(5,2), nPr(5,2) and y√x (nthRoot(8,3)) take two numbers, separated by this comma. */}
                            <button className={`${fnCls} text-lg font-bold`} onClick={() => handleInput(',')}>,</button>
                        </div>
                    )}

                    {/* Control row */}
                    <div className={`grid gap-2 mb-2 ${calcMode === 'scientific' ? 'grid-cols-5' : 'grid-cols-4'}`}>
                        {calcMode === 'scientific' && <button className={fnCls} onClick={() => handleInput('EXP(')} aria-label="e^x">eˣ</button>}
                        <button className={`${btnBase} bg-red-500/10 border border-red-500/20 text-red-500 text-lg font-bold hover:bg-red-500/20`} onClick={handleClearEntry}>CE</button>
                        <button className={`${btnBase} bg-red-500/10 border border-red-500/20 text-red-500 text-lg font-bold hover:bg-red-500/20`} onClick={handleClear}>C</button>
                        <button className={`${btnBase} bg-brand-purple/10 border border-brand-purple/20 text-brand-purple col-span-2 hover:bg-brand-purple/20`} onClick={handleBackspace} aria-label={t('scientific.backspace')}>
                            <Delete className="w-6 h-6 mx-auto" />
                        </button>
                    </div>

                    {/* Number + operator grid (both modes) */}
                    <div className={`grid gap-2 mb-2 ${calcMode === 'scientific' ? 'grid-cols-5' : 'grid-cols-4'}`}>
                        {calcMode === 'scientific' && <button className={fnCls} onClick={() => handleInput('!')}>x!</button>}
                        <button className={numCls} onClick={() => handleInput('7')}>7</button>
                        <button className={numCls} onClick={() => handleInput('8')}>8</button>
                        <button className={numCls} onClick={() => handleInput('9')}>9</button>
                        <button className={opCls} onClick={() => handleInput('/')}>÷</button>

                        {calcMode === 'scientific' && <button className={fnCls} onClick={() => handleInput('1/(')}>1/x</button>}
                        <button className={numCls} onClick={() => handleInput('4')}>4</button>
                        <button className={numCls} onClick={() => handleInput('5')}>5</button>
                        <button className={numCls} onClick={() => handleInput('6')}>6</button>
                        <button className={opCls} onClick={() => handleInput('*')}>×</button>

                        {calcMode === 'scientific' && <button className={fnCls} onClick={() => handleInput('10^')}>10^x</button>}
                        <button className={numCls} onClick={() => handleInput('1')}>1</button>
                        <button className={numCls} onClick={() => handleInput('2')}>2</button>
                        <button className={numCls} onClick={() => handleInput('3')}>3</button>
                        <button className={opCls} onClick={() => handleInput('-')}>−</button>

                        {/* EXP: "× 10 to the power" (1 EXP 3 = 1E3 = 1000), as on other scientific calculators. */}
                        {calcMode === 'scientific' && <button className={fnCls} onClick={() => handleInput('E')}>EXP</button>}
                        <button className={numCls} onClick={handleSignToggle}>+/−</button>
                        <button className={numCls} onClick={() => handleInput('0')}>0</button>
                        <button className={numCls} onClick={() => handleInput('.')}>.</button>
                        <button className={opCls} onClick={() => handleInput('+')}>+</button>

                        {/* = spans full width */}
                        <button
                            className={`${btnBase} text-2xl font-bold transition-all shadow-md active:shadow-sm ${calcMode === 'scientific' ? 'col-span-5' : 'col-span-4'} bg-brand-purple text-white hover:bg-brand-purple/90`}
                            onClick={handleCalculate}
                        >=</button>
                    </div>

                    <DisclaimerComponent module="scientific" />
                </div>
                </div>
            )}
        </div>
    );
}
