// Scientific calculator: keys tapped as a person would, answers worked out here (ordinary maths rules:
// powers before × and ÷, × and ÷ before + and −, −2² = −4, a^b^c = a^(b^c), DEG/RAD for trig, 2π = 2 × π).
// The expression line shows what was typed (× as *, ÷ as /, − as -), the answer is on the next line.
const ROUTE = '/calculator/scientific';
const TOOL = 'scientific';

const keys = (seq) => seq.map((k) => ({ tap: k }));
const calc = (name, seq, expr, value, extra = {}) => ({
    tool: TOOL, route: ROUTE, mode: extra.mode || 'Scientific', name,
    steps: [...(extra.pre || []), ...keys([...seq, '='])],
    expect: [{ label: expr, value, tol: extra.tol ?? 1e-9 }],
    ...(extra.knownBug ? { knownBug: extra.knownBug } : {}),
});
const error = (name, seq, expr, extra = {}) => ({
    tool: TOOL, route: ROUTE, mode: 'Scientific', name,
    steps: [...(extra.pre || []), ...keys([...seq, '='])],
    expectText: [{ label: expr, text: 'Error', within: 1 }],
    ...(extra.knownBug ? { knownBug: extra.knownBug } : {}),
});
const r10 = (v) => Math.round(v * 1e10) / 1e10;   // the display shows 10 decimal places at most

export default [
    calc('precedence: 2 + 3 × 4 = 14', ['2', '+', '3', '×', '4'], '2+3*4', 14),
    calc('brackets: (2 + 3) × 4 = 20', ['(', '2', '+', '3', ')', '×', '4'], '(2+3)*4', 20),
    calc('typical: 12345 × 6789', ['1', '2', '3', '4', '5', '×', '6', '7', '8', '9'], '12345*6789', 12345 * 6789),
    calc('very small: 1 ÷ 3', ['1', '÷', '3'], '1/3', r10(1 / 3)),
    calc('decimals: 0.1 + 0.2 = 0.3', ['0', '.', '1', '+', '0', '.', '2'], '0.1+0.2', 0.3),
    calc('power: 2 to the 10', ['2', 'x^y', '1', '0'], '2^10', 1024),
    calc('minus before a power: −2² = −4', ['−', '2', 'x²'], '-2^2', -4),
    calc('powers stack from the right: 2^3^2 = 512', ['2', 'x^y', '3', 'x^y', '2'], '2^3^2', 512),
    calc('DEG: sin 30 = 0.5', ['sin', '3', '0', ')'], 'sin(30)', 0.5),
    calc('DEG: sin(30 + 60) = sin 90 = 1', ['sin', '3', '0', '+', '6', '0', ')'], 'sin(30+60)', 1),
    calc('DEG: cos 60 = 0.5', ['cos', '6', '0', ')'], 'cos(60)', 0.5),
    calc('DEG + INV: sin⁻¹ 0.5 = 30', ['sin', '0', '.', '5', ')'], 'sin⁻¹(0.5)', 30, { pre: [{ tap: 'INV' }] }),
    calc('RAD: sin(π/2) = 1', ['sin', 'π', '÷', '2', ')'], 'sin(π/2)', 1, { pre: [{ tap: 'DEG' }] }),
    calc('RAD + INV: sin⁻¹ 1 = π/2', ['sin', '1', ')'], 'sin⁻¹(1)', r10(Math.PI / 2), { pre: [{ tap: 'DEG' }, { tap: 'INV' }] }),
    error('DEG: tan 90 is undefined', ['tan', '9', '0', ')'], 'tan(90)'),
    error('divide by zero: 1 ÷ 0', ['1', '÷', '0'], '1/0'),
    error('zero by zero: 0 ÷ 0', ['0', '÷', '0'], '0/0'),
    error('square root of a negative number', ['√', '−', '4', ')'], 'sqrt(-4)'),
    calc('square root: √16 = 4', ['√', '1', '6', ')'], 'sqrt(16)', 4),
    calc('log 1000 = 3', ['log', '1', '0', '0', '0', ')'], 'log(1000)', 3),
    calc('ln e = 1', ['ln', 'e', ')'], 'ln(e)', 1),
    calc('5! = 120', ['5', 'x!'], '5!', 120),
    calc('factorial of a bracket: (3 + 2)! = 120', ['(', '3', '+', '2', ')', 'x!'], '(3+2)!', 120),
    calc('implied multiplication: 2π = 6.2831853072', ['2', 'π'], '2π', r10(2 * Math.PI)),
    calc('mod: 10 mod 3 = 1', ['1', '0', 'mod', '3'], '10mod3', 1),
    {
        tool: TOOL, route: ROUTE, mode: 'Scientific', name: 'the mod key reads "mod" in the expression, not "%" (a percent sign)',
        steps: keys(['1', '0', 'mod', '3', '=']),
        notSee: ['10%3'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Scientific', name: 'very large: 10^300 is shown as a number, not "Infinity"',
        steps: keys(['1', '0', 'x^y', '3', '0', '0', '=']),
        expectText: [{ label: '10^300', text: 'e+300', within: 1 }],
    },
    calc('EXP key: 1 EXP 3 = 1 × 10³ = 1000', ['1', 'EXP', '3'], '1E3', 1000),
    calc('EXP key with decimals: 2.5 EXP 3 = 2500', ['2', '.', '5', 'EXP', '3'], '2.5E3', 2500),
    calc('the eˣ key is e to the power: e¹ = 2.71828182846', ['eˣ', '1', ')'], 'EXP(1)', Math.E, { tol: 1e-10 }),
    calc('nCr with the comma key: 5 C 2 = 10', ['nCr', '5', ',', '2', ')'], 'nCr(5,2)', 10),
    calc('nPr with the comma key: 5 P 2 = 20', ['nPr', '5', ',', '2', ')'], 'nPr(5,2)', 20),
    calc('y√x with the comma key: cube root of 8 = 2', ['y√x', '8', ',', '3', ')'], 'nthRoot(8,3)', 2),
    calc('negative power: 2^−2 = 0.25', ['2', 'x^y', '−', '2'], '2^-2', 0.25),
    calc('implied multiplication: 2(3 + 4) = 14', ['2', '(', '3', '+', '4', ')'], '2(3+4)', 14),
    calc('two functions side by side multiply: sin 30 × cos 60 = 0.25', ['sin', '3', '0', ')', 'cos', '6', '0', ')'], 'sin(30)cos(60)', 0.25),
    calc('DEG: sin 180 = 0 (not a tiny leftover)', ['sin', '1', '8', '0', ')'], 'sin(180)', 0),
    error('RAD: tan(π/2) is undefined', ['tan', 'π', '÷', '2', ')'], 'tan(π/2)', { pre: [{ tap: 'DEG' }] }),
    error('factorial of a non-whole number has no answer: 5.5!', ['5', '.', '5', 'x!'], '5.5!'),
    {
        tool: TOOL, route: ROUTE, mode: 'Scientific', name: 'very small: 10^−11 is not rounded to 0',
        steps: keys(['1', '0', 'x^y', '−', '1', '1', '=']),
        expectText: [{ label: '10^-11', text: '1e-11', within: 1 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Scientific', name: 'INV shows the inverse function on the key and in the expression',
        steps: [{ tap: 'INV' }, { tap: 'sin' }],
        see: ['[button] sin⁻¹', 'sin⁻¹('],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Scientific', name: 'CE clears the last number only: 12 + 34, CE, 5 = 17',
        steps: keys(['1', '2', '+', '3', '4', 'CE', '5', '=']),
        expect: [{ label: '12+5', value: 17 }],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Scientific', name: 'nCr, nPr and y√x need two numbers: a comma key is there',
        steps: [],
        see: ['[button] ,'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Scientific', name: 'blank: = on an empty display shows no NaN',
        steps: keys(['=']),
        see: ['DEG'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Normal', name: 'Normal opens the plain keypad',
        steps: [{ tap: 'Normal' }],
        see: ['[button] ÷', '[button] ='],
        notSee: ['[button] sin', '[button] DEG'],
    },
    calc('Normal: 7 × 8 − 6 = 50', ['7', '×', '8', '−', '6'], '7*8-6', 50, { mode: 'Normal', pre: [{ tap: 'Normal' }] }),
    {
        tool: TOOL, route: ROUTE, mode: 'Programming', name: 'Programming shows one number in four bases',
        steps: [{ tap: 'Programming' }, { tap: '1' }, { tap: '5' }],
        see: ['DEC 15', 'HEX F', 'OCT 17', 'BIN 1111'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Programming', name: 'tapping the HEX row keeps the same number',
        steps: [{ tap: 'Programming' }, { tap: '1' }, { tap: '5' }, { tap: 'HEX' }],
        see: ['DEC 15', 'HEX F'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Programming', name: 'SHL in HEX: A shifted left is 14',
        steps: [{ tap: 'Programming' }, { tap: 'HEX' }, { tap: 'A' }, { tap: 'SHL' }],
        see: ['HEX 14', 'DEC 20'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Programming', name: 'AND is an operation: 12 AND 10 does not become the number 1210',
        steps: [{ tap: 'Programming' }, { tap: '1' }, { tap: '2' }, { tap: 'AND' }, { tap: '1' }, { tap: '0' }],
        notSee: ['DEC 1210'],
        see: ['DEC 10', '12 AND'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Programming', name: 'AND with =: 12 AND 10 = 8 (1100 AND 1010 = 1000)',
        steps: [{ tap: 'Programming' }, { tap: '1' }, { tap: '2' }, { tap: 'AND' }, { tap: '1' }, { tap: '0' }, { tap: '=' }],
        see: ['DEC 8', 'BIN 1000'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Programming', name: '255 + 1 = 256, which is 100 in hex',
        steps: [{ tap: 'Programming' }, { tap: '2' }, { tap: '5' }, { tap: '5' }, { tap: '+' }, { tap: '1' }, { tap: '=' }],
        see: ['DEC 256', 'HEX 100'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Programming', name: 'XOR in hex: F XOR 3 = C (15 XOR 3 = 12)',
        steps: [{ tap: 'Programming' }, { tap: 'HEX' }, { tap: 'F' }, { tap: 'XOR' }, { tap: '3' }, { tap: '=' }],
        see: ['HEX C', 'DEC 12'],
    },
    {
        tool: TOOL, route: ROUTE, mode: 'Programming', name: 'BIN accepts only 0 and 1; the display and = are there, no decimal point',
        steps: [{ tap: 'Programming' }, { tap: 'BIN' }],
        see: ['[button] 7 (disabled)', '[button] =', 'DEC 0'],
        notSee: ['[button] .', '[button] 00'],
    },
];
