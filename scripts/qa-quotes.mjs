// QA audit: the 366 daily quotes (src/data/quotes/*.json) and the day rule (src/data/quotes.ts).
//   node scripts/qa-quotes.mjs
// Owner's rules of 30 Nov 2026: three kinds, written natively in each of the 6 languages:
//   A  Swami Vivekananda only, once a week (days 5, 12 … 362; 12 Jan is his birthday): his own English
//      words, first published by 1955, with work, piece and a source link (COPYRIGHT_NOTES.md), his name
//      shown on its own line under the quote; under 140 characters (name not counted);
//   B  motivation (about 60% of the other days) and C money wisdom (about 40%): no name, under 90 characters.
// Checks: 366 unique ids and days; text in all 6 languages; lengths; the right script; no dashes or digits;
// the name only on kind A and in that language's script; no other person's name; plain language (at most
// two sentences, no archaic markers, no scolding words in B and C); no duplicates; every kind A line traced
// to his own words, first published by 1955 and listed in COPYRIGHT_NOTES.md; no banned names or quote
// sites; the mix; ideas spaced (never twice in a month, at most twice a year); the calendar days; the card,
// the notification and the bell show the same text; and the leap-year day rule.
import fs from 'node:fs';
import { quoteDay, normalizeQuoteLang, formatQuote, quoteLine, stripAttribution } from '../src/data/quotes.ts';

const DIR = new URL('../src/data/quotes/', import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, DIR), 'utf8'));
const catalog = read('catalog.json');
const LANGS = ['hi', 'te', 'ta', 'kn', 'ml'];
const ALL = ['en', ...LANGS];
const texts = Object.fromEntries(LANGS.map((l) => [l, read(`${l}.json`)]));
const tx = (q, l) => (l === 'en' ? q.en : texts[l][q.id]);

let passed = 0, failed = 0;
const check = (label, ok, detail = '') => {
    ok ? passed++ : failed++;
    console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  [${detail}]` : ''}`);
};
const list = (arr, n = 8) => arr.slice(0, n).join('; ') + (arr.length > n ? ` … +${arr.length - n}` : '');

// The one author, his name as shown in each language, and the rules for his lines.
const AUTHOR = 'Swami Vivekananda';
const BY = { en: 'Swami Vivekananda', hi: 'स्वामी विवेकानंद', te: 'స్వామి వివేకానంద', ta: 'சுவாமி விவேகானந்தர்', kn: 'ಸ್ವಾಮಿ ವಿವೇಕಾನಂದ', ml: 'സ്വാമി വിവേകാനന്ദൻ' };
const MAX = { A: 140, B: 90, C: 90 };
// Other people's names per language (the old catalogue's authors and sources): never in a displayed text.
const NAMES = JSON.parse(fs.readFileSync(new URL('./qa-quotes-names.json', import.meta.url), 'utf8'));
// Markers of classical verse language per language: a displayed line is plain modern language.
const ARCHAIC = JSON.parse(fs.readFileSync(new URL('./qa-quotes-archaic.json', import.meta.url), 'utf8'));
const BANNED = /kiyosaki|housel|buffett|charlie munger|ramsey|orman|rohn|ziglar|napoleon hill|carnegie|einstein|benjamin graham|bogle|peter lynch|tony robbins|peale|colin powell|kalam|ratan tata|nehru|ambedkar|kuvempu|gundappa|ambani|jhunjhunwala|steve jobs|bill gates|elon musk|oprah/i;

console.log('\n1. 366 entries, unique ids, one per day 1–366');
check('366 entries', catalog.length === 366, String(catalog.length));
check('ids unique', new Set(catalog.map((q) => q.id)).size === catalog.length);
check('entry n is day n (1–366, no gaps or repeats)', catalog.every((q, i) => q.day === i + 1));
const FIELDS = ['id', 'day', 'kind', 'idea', 'author', 'sourceRef', 'sourceUrl', 'en'];
check('every entry has id, day, kind, idea, author, sourceRef, sourceUrl, en', catalog.every((q) => FIELDS.every((f) => f in q)));
check('kind is A, B or C', catalog.every((q) => ['A', 'B', 'C'].includes(q.kind)));

console.log('\n2. Text in all 6 languages, lengths (A < 140, B and C < 90; the name is not counted)');
const missing = [], long = [];
for (const q of catalog) for (const l of ALL) {
    const t = tx(q, l);
    if (!t || typeof t.text !== 'string' || !t.text.trim()) { missing.push(`${q.id} ${l}`); continue; }
    if (t.text.length >= MAX[q.kind]) long.push(`${q.id} ${l} ${q.kind} ${t.text.length}`);
}
check('text present in en, hi, te, ta, kn, ml for every id', missing.length === 0, list(missing));
check('every text within its kind\'s limit in every language', long.length === 0, list(long));
const extra = LANGS.flatMap((l) => Object.keys(texts[l]).filter((id) => !catalog.some((q) => q.id === id)).map((id) => `${l} ${id}`));
check('no language file has ids that are not in the catalog', extra.length === 0, list(extra));

console.log('\n3. Script per language, no dashes, no digits');
const SCRIPT = { hi: /\p{Script=Devanagari}/u, te: /\p{Script=Telugu}/u, ta: /\p{Script=Tamil}/u, kn: /\p{Script=Kannada}/u, ml: /\p{Script=Malayalam}/u };
const INDIC = /[\p{Script=Devanagari}\p{Script=Telugu}\p{Script=Tamil}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Bengali}\p{Script=Gujarati}\p{Script=Gurmukhi}\p{Script=Oriya}]/gu;
for (const l of LANGS) {
    const bad = [];
    for (const q of catalog) {
        const t = texts[l][q.id];
        if (!t) continue;
        if (/[A-Za-z]/.test(t.text + (t.by || ''))) bad.push(`${q.id} Latin letters`);
        if (!SCRIPT[l].test(t.text)) bad.push(`${q.id} no ${l} script`);
        const foreign = (t.text + (t.by || '')).match(INDIC)?.filter((c) => !SCRIPT[l].test(c)) || [];
        if (foreign.length) bad.push(`${q.id} other script ${foreign.slice(0, 3).join('')}`);
    }
    check(`${l}: text and name in its own script, no Latin letters`, bad.length === 0, list(bad));
}
check('en: Latin text, no Indic letters', catalog.every((q) => /[A-Za-z]/.test(q.en.text) && !(q.en.text.match(INDIC) || []).length));
{
    // Owner (18 Nov 2026): no dash as punctuation (reads as machine-written); hyphens inside words stay.
    const DASH = /[—–―]|\s-\s|\s-|-\s/;
    const dashed = [], digits = [];
    for (const q of catalog) for (const l of ALL) {
        const t = tx(q, l);
        if (!t) continue;
        if (DASH.test(t.text) || DASH.test(t.by || '')) dashed.push(`${q.id} ${l}`);
        if (/[\p{Nd}]/u.test(t.text)) digits.push(`${q.id} ${l}`);
    }
    check('no dash used as punctuation, in any text or name, in any language', dashed.length === 0, list(dashed));
    check('no digits in any text (no figures or rates)', digits.length === 0, list(digits));
}

console.log('\n3a. What is displayed: the quote, and for kind A the name on its own line');
{
    const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
    check('a line without a name is displayed as “quote”', formatQuote({ text: 'Save first.', by: null }) === '“Save first.”');
    check('a kind A line is displayed as “quote”, then the name on its own line (no dash)', formatQuote({ text: 'Be strong.', by: AUTHOR }) === `“Be strong.”\n${AUTHOR}` && quoteLine({ text: 'Be strong.', by: AUTHOR }) === '“Be strong.”');
    const card = src('components/FinancialQuote.tsx'), sched = src('services/NotificationScheduler.ts'), bell = src('pages/Notifications.tsx');
    check('Home card: the quote, then the name on its own line from the same day\'s quote',
        /\{quoteLine\(quote\.text\)\}/.test(card) && /\{quote\.text\.by\}/.test(card));
    check('notification and bell: the same text (formatQuote on the day\'s quote), the name line kept',
        /formatQuote\(\(await getDailyQuote\(lang, date\)\)\.text\)/.test(sched) && /largeBody: body/.test(sched) && /setText\(formatQuote\(r\.text\)\)/.test(bell) && /whitespace-pre-line/.test(bell));
    const readers = [];
    const walk = (dir) => {
        for (const e of fs.readdirSync(new URL(`../src/${dir}`, import.meta.url), { withFileTypes: true })) {
            const p = `${dir}/${e.name}`;
            if (e.isDirectory()) walk(p);
            else if (/\.(ts|tsx)$/.test(e.name) && p !== 'data/quotes.ts' && /\bsourceText\b|\bsourceRef\b|\bsourceUrl\b|\bfirstPublished\b/.test(src(p)) && /quotes/.test(src(p))) readers.push(p);
        }
    };
    for (const d of ['components', 'pages', 'services', 'utils', 'hooks', 'store']) walk(d);
    check('no screen or service shows a quote\'s source record', readers.length === 0, list(readers));
    check('bell entries saved by older builds lose their old author: “quote” — author and “quote” (author) → “quote”',
        stripAttribution('“Save first.” — Vemana') === '“Save first.”' && stripAttribution('“Save first.” (Kural 620)') === '“Save first.”' && stripAttribution('Plain text') === 'Plain text');
    const byWrong = [], named = [];
    for (const q of catalog) for (const l of ALL) {
        const t = tx(q, l);
        if (!t) continue;
        if (q.kind === 'A' ? t.by !== BY[l] : t.by !== null) byWrong.push(`${q.id} ${l} ${q.kind} by=${t.by}`);
        // English names match as capitalised whole words ("Fuller" the author, not "a fuller life").
        const has = (n) => (l === 'en' ? new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t.text) : t.text.includes(n));
        for (const n of [...(NAMES[l] || []), BY[l]]) if (has(n)) named.push(`${q.id} ${l} ${n}`);
    }
    check(`kind A shows the name (${BY.en} in each language's script); B and C show none`, byWrong.length === 0, list(byWrong));
    check('no person\'s name inside any quote text, in any language', named.length === 0, list(named));
    const tails = [];
    for (const q of catalog) for (const l of ALL) {
        const t = tx(q, l)?.text || '';
        if (/[“”"«»]/.test(t) || t !== t.trim() || /\s{2,}/.test(t) || /\n/.test(t)) tails.push(`${q.id} ${l}`);
    }
    check('no quotation marks, line breaks or stray spaces inside a text', tails.length === 0, list(tails));
}

console.log('\n3b. Plain language');
{
    for (const l of LANGS) {
        const markers = ARCHAIC[l] || [];
        const hits = catalog.flatMap((q) => markers.filter((m) => (texts[l][q.id]?.text || '').includes(m)).map((m) => `${q.id} ${m}`));
        check(`${l}: no displayed text contains a classical-verse marker (${markers.length} markers)`, markers.length >= 12 && hits.length === 0, list(hits));
    }
    const many = [];
    for (const q of catalog) for (const l of ALL) if (((tx(q, l)?.text || '').match(/[.?!।]+(?=\s|$)/g) || []).length > 2) many.push(`${q.id} ${l}`);
    check('at most two sentences in every language', many.length === 0, list(many));
    // Words that scold, blame, shame or frighten, in the lines we write (B and C); A is his own words.
    const HARSH = /\b(?:fools?|foolish|stupid|idiots?|lazy|idleness|shame|ashamed|ruin|ruined|perish|disaster|curse|cursed|poison|worms|beware|despair|terrible|wretched|doomed|punish\w*|sin|sinful|greedy|miser|stingy|blame)\b/i;
    // A kind negation is fine: "never be ashamed", "don't blame", "without blame".
    const kind = (s) => s.replace(/\b(?:never|not|no|don't|do not|without)\s+(?:be\s+|feel\s+)?(?:ashamed|blame|shame)\b/gi, '');
    const harsh = catalog.filter((q) => q.kind !== 'A' && HARSH.test(kind(q.en.text))).map((q) => `${q.id} ${kind(q.en.text).match(HARSH)[0]}`);
    check('English B and C: no scolding, shaming or frightening words', harsh.length === 0, list(harsh));
    const old = catalog.filter((q) => /\b(?:thou|thee|thy|thine|ere|hast|shalt|wilt|doth)\b|…/i.test(q.en.text)).map((q) => q.id);
    check('English: no archaic words or elisions', old.length === 0, list(old));
}

console.log('\n4. No duplicates');
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const dupes = (arr) => arr.filter((x, i) => arr.indexOf(x) !== i);
for (const l of ALL) {
    const d = dupes(catalog.map((q) => norm(tx(q, l)?.text || q.id)));
    check(`no duplicate ${l} text`, d.length === 0, list(d));
}

console.log('\n5. Kind A: Swami Vivekananda\'s own words, first published by 1955, with sources');
const A = catalog.filter((q) => q.kind === 'A');
check('52 kind A days, every 7 days from 12 Jan (5, 12 … 362)', A.length === 52 && A.every((q) => q.day % 7 === 5), `${A.length}: ${list(A.filter((q) => q.day % 7 !== 5).map((q) => q.day))}`);
check('12 Jan (day 12), his birthday, is a kind A day marked vivekananda-birthday', catalog[11]?.kind === 'A' && catalog[11]?.calendar === 'vivekananda-birthday');
check(`every kind A entry: author ${AUTHOR}`, A.every((q) => q.author === AUTHOR), list(A.filter((q) => q.author !== AUTHOR).map((q) => q.id)));
const noSrc = A.filter((q) => !q.sourceRef || !/^https:\/\/\S+$/.test(q.sourceUrl || '') || !q.sourceText).map((q) => q.id);
check('every kind A entry has sourceRef (work and piece), an https sourceUrl and sourceText', noSrc.length === 0, list(noSrc));
const late = A.filter((q) => !(Number.isInteger(q.firstPublished) && q.firstPublished >= 1893 && q.firstPublished <= 1955)).map((q) => `${q.id} ${q.firstPublished}`);
check('every kind A work first published 1893–1955 (his lifetime, or by 1955)', late.length === 0, list(late));
check('every kind A sourceText is unique (52 different quotations)', new Set(A.map((q) => norm(q.sourceText || ''))).size === A.length);
{
    // en.text = his words: every sentence of it is in sourceText (trims, punctuation and old spellings aside).
    const loose = (s) => norm(s.replace(/[—–]/g, ' ').replace(/to-(day|morrow)/gi, 'to$1').replace(/\bto (day|morrow)\b/gi, 'to$1'));
    const notHis = A.filter((q) => {
        const src = loose(q.sourceText || '');
        return q.en.text.split(/(?<=[.?!])\s+/).some((s) => !src.includes(loose(s)));
    }).map((q) => q.id);
    check('English kind A text is his own words, trimmed to whole sentences (found in sourceText)', notHis.length === 0, list(notHis));
}
check('B and C: no author and no source', catalog.filter((q) => q.kind !== 'A').every((q) => q.author === null && q.sourceRef === null && q.sourceUrl === null && !q.sourceText));
const notes = fs.existsSync(new URL('../COPYRIGHT_NOTES.md', import.meta.url)) ? fs.readFileSync(new URL('../COPYRIGHT_NOTES.md', import.meta.url), 'utf8') : '';
const unlisted = A.filter((q) => !notes.includes(q.id) || !notes.includes(String(q.firstPublished))).map((q) => q.id);
check('COPYRIGHT_NOTES.md lists every kind A quotation with its first publication year', notes.length > 0 && unlisted.length === 0, list(unlisted));
const banned = catalog.filter((q) => ALL.some((l) => BANNED.test(`${tx(q, l)?.text || ''} ${tx(q, l)?.by || ''}`)) || BANNED.test(`${q.author || ''} ${q.sourceRef || ''}`)).map((q) => q.id);
check('no banned name (living or post-1955 figures: Kalam, Ratan Tata, Buffett, …)', banned.length === 0, list(banned));
const quoteSites = catalog.filter((q) => /brainyquote|goodreads|azquotes|quotefancy|pinterest|quotes\.net|wikiquote/i.test(q.sourceUrl || '')).map((q) => q.id);
check('no quote websites as sources', quoteSites.length === 0, list(quoteSites));

console.log('\n6. Mix, spacing of ideas, calendar days');
const MONTH_START = [1, 32, 61, 92, 122, 153, 183, 214, 245, 275, 306, 336, 367];
const monthOf = (d) => MONTH_START.findIndex((s, i) => d >= s && d < MONTH_START[i + 1]);
const nB = catalog.filter((q) => q.kind === 'B').length, nC = catalog.filter((q) => q.kind === 'C').length;
check('B about 60% and C about 40% of the days without a Vivekananda line (55–65% B)', nB / (nB + nC) >= 0.55 && nB / (nB + nC) <= 0.65, `B ${nB}, C ${nC}`);
const thin = [];
for (let m = 0; m < 12; m++) {
    const k = (kind) => catalog.filter((q) => monthOf(q.day) === m && q.kind === kind).length;
    if (k('A') < 4 || k('B') < 12 || k('C') < 8) thin.push(`month ${m + 1}: ${k('A')}/${k('B')}/${k('C')}`);
}
check('every month has its share: at least 4 A, 12 B and 8 C', thin.length === 0, list(thin));
const sameMonth = [], tooOften = [];
const ideas = {};
for (const q of catalog) {
    if (!q.idea) continue;
    (ideas[q.idea] ||= []).push(q.day);
}
for (const [idea, days] of Object.entries(ideas)) {
    const months = days.map(monthOf);
    if (new Set(months).size !== months.length) sameMonth.push(`${idea} ${days.join('/')}`);
    if (days.length > 2) tooOften.push(`${idea} ×${days.length}`);
}
check('every entry has an idea tag', catalog.every((q) => typeof q.idea === 'string' && q.idea.trim()));
check('the same idea never twice in one month', sameMonth.length === 0, list(sameMonth));
check('the same idea at most twice a year', tooOften.length === 0, list(tooOften));
const cal = { 1: 'jan1', 12: 'vivekananda-birthday', 92: 'apr1', 213: 'jul31', 366: 'dec31' };
check('1 Jan fresh start, 12 Jan his birthday, 1 Apr new financial year, 31 Jul tax papers, 31 Dec year end', Object.entries(cal).every(([d, c]) => catalog[d - 1]?.calendar === c), Object.entries(cal).map(([d]) => `${d}:${catalog[d - 1]?.calendar}`).join(' '));
const fest = catalog.filter((q) => q.calendar === 'festival');
check('festival days: Sankranti/Pongal season and at least 4 in the October–November season, all kind C', fest.some((q) => q.day >= 13 && q.day <= 16) && fest.filter((q) => q.day >= 260 && q.day <= 320).length >= 4 && fest.every((q) => q.kind === 'C'), fest.map((q) => `${q.day}${q.kind}`).join(' '));

console.log('\n7. Day rule (leap-year calendar, local time) shared by the Home card and the notification');
check('1 Jan → 1', quoteDay(new Date(2027, 0, 1)) === 1);
check('12 Jan → 12 (his birthday)', quoteDay(new Date(2027, 0, 12)) === 12);
check('28 Feb → 59 (any year)', quoteDay(new Date(2027, 1, 28)) === 59 && quoteDay(new Date(2028, 1, 28)) === 59);
check('29 Feb 2028 → 60', quoteDay(new Date(2028, 1, 29)) === 60);
check('1 Mar → 61 in leap and common years', quoteDay(new Date(2027, 2, 1)) === 61 && quoteDay(new Date(2028, 2, 1)) === 61);
check('1 Apr → 92 (new financial year)', quoteDay(new Date(2027, 3, 1)) === 92 && quoteDay(new Date(2028, 3, 1)) === 92);
check('31 Jul → 213', quoteDay(new Date(2027, 6, 31)) === 213);
check('31 Dec → 366 in leap and common years', quoteDay(new Date(2027, 11, 31)) === 366 && quoteDay(new Date(2028, 11, 31)) === 366);
for (const y of [2027, 2028]) {
    const seen = new Set();
    for (let d = new Date(y, 0, 1); d.getFullYear() === y; d.setDate(d.getDate() + 1)) seen.add(quoteDay(d));
    const want = y % 4 === 0 ? 366 : 365;
    check(`${y}: every date gets its own day number in 1–366${want === 365 ? ' (60 is skipped)' : ''}`, seen.size === want && [...seen].every((n) => n >= 1 && n <= 366) && (want === 366 || !seen.has(60)));
}
check('the time of day does not change the quote (00:00 and 23:59)', quoteDay(new Date(2027, 5, 15, 0, 0)) === quoteDay(new Date(2027, 5, 15, 23, 59)));
check('language codes: te-IN → te, Telugu → te, xx → en', normalizeQuoteLang('te-IN') === 'te' && normalizeQuoteLang('Telugu') === 'te' && normalizeQuoteLang('xx') === 'en' && normalizeQuoteLang(undefined) === 'en');

console.log('\n8. Counts');
for (const l of ALL) {
    const avg = (k) => Math.round(catalog.filter((q) => q.kind === k).reduce((s, q) => s + (tx(q, l)?.text.length || 0), 0) / catalog.filter((q) => q.kind === k).length);
    console.log(`  ${l}: A ${A.length} (avg ${avg('A')}), B ${nB} (avg ${avg('B')}), C ${nC} (avg ${avg('C')})`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
