// Writes quotes-review.xlsx (git-ignored): the owner's review sheet of the 366 daily quotes, one sheet per
// language, Telugu first. Each line as shown (and, for Swami Vivekananda's quotations, his name and the
// source), its kind, its plain-English meaning (scripts/quotes-meanings.json) and the line shown at the
// base ref, with a "Changed" column to filter on.
//   node scripts/quotes-review.mjs [--base <git ref>]   (default 9ee1df1: version 1.3.3, build 25)
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as XLSX from 'xlsx';

XLSX.set_fs(fs); // the ES-module build of SheetJS does not load node:fs by itself

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const BASE = arg('--base') || '9ee1df1';
const DIR = 'src/data/quotes/';
const LANGS = [['te', 'Telugu'], ['hi', 'Hindi'], ['ta', 'Tamil'], ['kn', 'Kannada'], ['ml', 'Malayalam'], ['en', 'English']];
const KIND = { A: 'A: Swami Vivekananda', B: 'B: motivation', C: 'C: money wisdom' };
const old = (f) => JSON.parse(execFileSync('git', ['show', `${BASE}:${DIR}${f}`], { maxBuffer: 1 << 28, encoding: 'utf8' }));
const now = (f) => JSON.parse(fs.readFileSync(DIR + f, 'utf8'));
const meanings = fs.existsSync('scripts/quotes-meanings.json') ? JSON.parse(fs.readFileSync('scripts/quotes-meanings.json', 'utf8')) : {};
const catA = old('catalog.json'), catB = now('catalog.json');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Day 1-366 on a leap-year calendar (2024), as the app numbers it.
const dateOf = (day) => { const d = new Date(2024, 0, day); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };

const wb = XLSX.utils.book_new();
const summary = [['Language', 'Lines', 'A (Vivekananda)', 'B (motivation)', 'C (money)', 'Average length B', 'Average length C', 'Changed from base']];
for (const [code, name] of LANGS) {
    const a = code === 'en' ? null : old(`${code}.json`), b = code === 'en' ? null : now(`${code}.json`);
    const rows = catB.map((q, i) => {
        const after = code === 'en' ? q.en : b[q.id];
        const before = code === 'en' ? catA[i]?.en : a[catA[i]?.id];
        return {
            day: q.day, date: dateOf(q.day), kind: q.kind, text: after.text, by: after.by || '',
            meaning: meanings[code]?.[q.id] || '', en: q.en.text,
            source: q.kind === 'A' ? `${q.sourceRef}, first published ${q.firstPublished}` : '', link: q.kind === 'A' ? q.sourceUrl : '',
            before: before?.text || '', changed: (before?.text || '') !== after.text,
        };
    });
    const head = ['Day', 'Date', 'Kind', `Line (${name}, as shown)`, 'Name shown under it', 'Plain-English meaning', ...(code === 'en' ? [] : ['English line of the day']), 'Source (kind A)', 'Source link', `Before (${BASE})`, 'Changed'];
    const data = rows.map((r) => [r.day, r.date, KIND[r.kind], `“${r.text}”`, r.by, r.meaning, ...(code === 'en' ? [] : [r.en]), r.source, r.link, r.before, r.changed ? 'Yes' : 'No']);
    const ws = XLSX.utils.aoa_to_sheet([head, ...data]);
    ws['!cols'] = [{ wch: 5 }, { wch: 8 }, { wch: 20 }, { wch: 70 }, { wch: 22 }, { wch: 60 }, ...(code === 'en' ? [] : [{ wch: 60 }]), { wch: 50 }, { wch: 40 }, { wch: 60 }, { wch: 8 }];
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: data.length, c: head.length - 1 } }) };
    XLSX.utils.book_append_sheet(wb, ws, name);
    const avg = (k) => Math.round(rows.filter((r) => r.kind === k).reduce((s, r) => s + r.text.length, 0) / rows.filter((r) => r.kind === k).length);
    summary.push([name, rows.length, ...['A', 'B', 'C'].map((k) => rows.filter((r) => r.kind === k).length), avg('B'), avg('C'), rows.filter((r) => r.changed).length]);
}
const ws = XLSX.utils.aoa_to_sheet([
    [`FinCalix daily quotes: the 366 lines per language (kinds A, B, C) against ${BASE}`],
    ['Telugu is the first sheet. Filter the "Kind" column to review one kind at a time.'],
    [],
    ...summary,
]);
ws['!cols'] = [{ wch: 14 }, { wch: 7 }, { wch: 16 }, { wch: 15 }, { wch: 11 }, { wch: 17 }, { wch: 17 }, { wch: 18 }];
XLSX.utils.book_append_sheet(wb, ws, 'Summary');
XLSX.writeFile(wb, 'quotes-review.xlsx');
console.log('quotes-review.xlsx written');
for (const r of summary.slice(1)) console.log(`  ${r[0]}: A ${r[2]}, B ${r[3]}, C ${r[4]}, avg B ${r[5]}, avg C ${r[6]}, changed ${r[7]}`);
