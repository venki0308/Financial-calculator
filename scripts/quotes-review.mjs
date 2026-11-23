// Writes quotes-review.xlsx (git-ignored): every daily quote before and after a revision, one sheet
// per language, Telugu first, with a "Changed" column to filter on.
//   node scripts/quotes-review.mjs [--base <git ref>] [--samples <lang> <n>]
// "Before" is what the app displayed at the base ref (default e561238, version 1.3.0 build 22: the
// quote and, on a second line, its author). "After" is the working tree: the quote alone.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as XLSX from 'xlsx';

XLSX.set_fs(fs); // the ES-module build of SheetJS does not load node:fs by itself

const args = process.argv.slice(2);
const arg = (name, n = 1) => { const i = args.indexOf(name); return i < 0 ? null : args.slice(i + 1, i + 1 + n); };
const BASE = arg('--base')?.[0] || 'e561238';
const DIR = 'src/data/quotes/';
const LANGS = [['te', 'Telugu'], ['hi', 'Hindi'], ['ta', 'Tamil'], ['kn', 'Kannada'], ['ml', 'Malayalam'], ['en', 'English']];
const old = (f) => JSON.parse(execFileSync('git', ['show', `${BASE}:${DIR}${f}`], { maxBuffer: 1 << 28, encoding: 'utf8' }));
const now = (f) => JSON.parse(fs.readFileSync(DIR + f, 'utf8'));
const catA = old('catalog.json'), catB = now('catalog.json');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Day 1-366 on a leap-year calendar (2024), as the app numbers it.
const dateOf = (day) => { const d = new Date(2024, 0, day); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };

const rowsFor = (code) => {
    const a = code === 'en' ? null : old(`${code}.json`), b = code === 'en' ? null : now(`${code}.json`);
    return catB.map((q, i) => {
        const before = code === 'en' ? catA[i].en : a[q.id];
        const after = code === 'en' ? q.en : b[q.id];
        const verse = code !== 'en' && typeof after.verse === 'string';
        const changed = before.text !== after.text;
        return {
            day: q.day, date: dateOf(q.day), id: q.id, changed,
            kind: !changed ? 'Same text' : q.replacedSource ? 'Replaced with a new line' : verse ? 'Classical verse → plain meaning' : 'Reworded',
            before: before.text, beforeBy: before.by || '', after: after.text,
            en: q.en.text, enBefore: catA[i].en.text,
        };
    });
};

const wb = XLSX.utils.book_new();
const summary = [['Language', 'Quotes', 'Changed', 'Same text', 'Classical verses now shown as plain meaning', 'Author shown before', 'Author shown now']];
const all = {};
for (const [code, name] of LANGS) {
    const rows = all[code] = rowsFor(code);
    const head = ['Day', 'Date', 'Changed', 'What changed', `Before (${name}, as shown in 1.3.0)`, 'Author shown before', `After (${name}, shown from 1.3.1, no author)`,
        ...(code === 'en' ? [] : ['English (after)', 'English (before)']), 'ID'];
    const data = rows.map((r) => [r.day, r.date, r.changed ? 'Yes' : 'No', r.kind, r.before, r.beforeBy, r.after, ...(code === 'en' ? [] : [r.en, r.enBefore]), r.id]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...data]);
    ws['!cols'] = [{ wch: 5 }, { wch: 8 }, { wch: 9 }, { wch: 30 }, { wch: 70 }, { wch: 26 }, { wch: 70 }, ...(code === 'en' ? [] : [{ wch: 60 }, { wch: 60 }]), { wch: 6 }];
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: data.length, c: head.length - 1 } }) };
    XLSX.utils.book_append_sheet(wb, ws, name);
    summary.push([name, rows.length, rows.filter((r) => r.changed).length, rows.filter((r) => !r.changed).length,
        rows.filter((r) => r.kind.startsWith('Classical')).length, rows.filter((r) => r.beforeBy).length, 0]);
}
const ws = XLSX.utils.aoa_to_sheet([
    ['FinCalix daily quotes: before (1.3.0, build 22) and after (1.3.1, build 23)'],
    ['To review only what changed: open a language sheet and filter the "Changed" column to "Yes". Telugu is the first sheet.'],
    [],
    ...summary,
]);
ws['!cols'] = [{ wch: 14 }, { wch: 8 }, { wch: 9 }, { wch: 10 }, { wch: 42 }, { wch: 20 }, { wch: 16 }];
XLSX.utils.book_append_sheet(wb, ws, 'Summary');
XLSX.writeFile(wb, 'quotes-review.xlsx');
console.log('quotes-review.xlsx written');
for (const r of summary.slice(1)) console.log(`  ${r[0]}: ${r[2]} changed, ${r[3]} same, ${r[4]} verses → plain meaning`);

const s = arg('--samples', 2);
if (s) {
    const [code, n] = [s[0], Number(s[1]) || 15];
    const rows = all[code].filter((r) => r.changed);
    const verses = rows.filter((r) => r.kind.startsWith('Classical')), rest = rows.filter((r) => !r.kind.startsWith('Classical'));
    const step = Math.max(1, Math.floor(rest.length / Math.max(1, n - Math.min(verses.length, Math.ceil(n / 2)))));
    const pick = [...verses.slice(0, Math.ceil(n / 2)), ...rest.filter((_, i) => i % step === 0)].slice(0, n).sort((x, y) => x.day - y.day);
    console.log(`\n${n} ${code} samples (before → after):`);
    for (const r of pick) console.log(`${r.date} (${r.id})\n  before: ${r.before}${r.beforeBy ? `  [${r.beforeBy}]` : ''}\n  after:  ${r.after}`);
}
