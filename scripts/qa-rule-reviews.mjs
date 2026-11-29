#!/usr/bin/env node
// QA audit: dated reviews of rules that change on a known date (scripts/rule-reviews.json).
//   node scripts/qa-rule-reviews.mjs
// A review fails from its due date until it is marked reviewed (reviewedOn set), the same way the
// small-savings quarter fails qa-remote-rates once it expires. First entry: Budget 2027, due 1 Feb 2027
// (Tax Year 2027-28 slabs, the Cost Inflation Index, the Form 16 and ITR dates). FINCALIX_TODAY=YYYY-MM-DD
// overrides today's date (self-test).
import fs from 'node:fs';

let passed = 0, failed = 0;
const check = (label, ok, detail = '') => { ok ? passed++ : failed++; console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  [${detail}]` : ''}`); };
const iso = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d));
const today = process.env.FINCALIX_TODAY || new Date().toISOString().slice(0, 10);
const reviews = JSON.parse(fs.readFileSync('scripts/rule-reviews.json', 'utf8'));

/** The failures for a given date: reviews that are due and not marked reviewed. */
const dueOn = (date) => reviews.filter((r) => r.due <= date && !r.reviewedOn);

console.log(`\nDated rule reviews (today ${today})`);
check('every review has an id, a real due date, what to check and the files', reviews.every((r) => r.id && iso(r.due) && r.what && Array.isArray(r.files) && r.files.length && (r.reviewedOn === null || iso(r.reviewedOn))));
for (const r of reviews) {
    const due = r.due <= today && !r.reviewedOn;
    check(due ? `${r.id}: DUE since ${r.due}: ${r.what}` : `${r.id}: ${r.reviewedOn ? `reviewed on ${r.reviewedOn}` : `due ${r.due}, not yet`}`, !due,
        due ? `files: ${r.files.join('; ')}. ${r.how}` : '');
}
// Self-test: the check turns red on the due date and stays green the day before.
const budget = reviews.find((r) => r.id === 'budget-2027');
if (budget && !budget.reviewedOn) {
    check('self-test: Budget 2027 is not due on 31 Jan 2027', !dueOn('2027-01-31').includes(budget));
    check('self-test: Budget 2027 fails from 1 Feb 2027 until reviewed', dueOn('2027-02-01').includes(budget));
}
console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
