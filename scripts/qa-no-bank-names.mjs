// QA audit: no bank or lender name, and no bank-rate wording, in anything a user or a website visitor
// can see (owner's decision, 27 Nov 2026: bank names and bank rates go stale and damage trust).
//   node scripts/qa-no-bank-names.mjs            (needs `npm run build:web` first: it reads dist/)
//   node scripts/qa-no-bank-names.mjs --source   (source text only: locales, config, legal, store listing)
//
// What is read:
//   1. Text shown as written: src/locales/*.json (all 6 languages), public/config.json, the legal texts,
//      the daily quotes, the Play Store listing and other marketing copy.
//   2. The built app and website (dist/): every HTML page (visible text, meta tags, JSON-LD), llms.txt,
//      the sitemaps and JSON files, and every string inside the app's and the website's own JavaScript
//      (library chunks named vendor-* are skipped: they are not our text).
// What fails: a commercial bank, NBFC, housing-finance company, fintech lender, card issuer, insurer,
// broker or fund house by name (Latin script or an Indian script), and the phrases that only exist to
// quote lender rates ("typical range", "repo rate", MCLR, EBLR), and salary-survey, HR-consulting or
// job-site firms (Aon, EY, Mercer, ...) and subscription / app brands (Netflix, Spotify, ...: owner, 29 Nov 2026)
// in Latin or an Indian script.
// What is allowed: the Government, regulators and scheme operators (RBI, India Post, EPFO, PFRDA, IRDAI,
// SEBI, NHB, NABARD, SIDBI, MUDRA, NPCI, IBJA, CIBIL as the credit bureau), and the card network names
// (Visa, Mastercard, RuPay, Amex, Diners) the user picks for their own card.
// Text the user types (loan names, card names) is theirs and is never in these files.
import fs from 'node:fs';
import path from 'node:path';

const sourceOnly = process.argv.includes('--source');
let passed = 0, failed = 0;
const check = (label, ok, detail = '') => { ok ? passed++ : failed++; console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? `  [${detail}]` : ''}`); };

// ── Names ────────────────────────────────────────────────────────────────────────────────────────────
const LATIN = [
    'SBI', 'State Bank', 'HDFC', 'ICICI', 'Axis', 'Kotak', 'PNB', 'Punjab National', 'Bank of Baroda', 'Canara', 'Union Bank',
    'IDFC', 'IndusInd', 'Yes Bank', 'Federal Bank', 'Indian Bank', 'Indian Overseas', 'UCO Bank', 'IDBI', 'RBL', 'Bandhan',
    'AU Small', 'Karur Vysya', 'South Indian Bank', 'Citibank', 'HSBC', 'Standard Chartered', 'American Express',
    'Bajaj', 'LIC', 'Muthoot', 'Manappuram', 'IIFL', 'Tata Capital', 'Shriram', 'Mahindra Finance', 'Hero FinCorp',
    'L&T Finance', 'TVS Credit', 'Cholamandalam', 'Aditya Birla', 'Poonawalla', 'Fullerton', 'SMFG', 'PNB Housing',
    'Rupeek', 'KreditBee', 'MoneyTap', 'Paytm', 'PhonePe', 'OneCard',
    'Groww', 'Zerodha', 'Upstox', 'BankBazaar', 'Paisabazaar', 'ClearTax', 'Star Health', 'Niva Bupa', 'Care Health',
    'Max Life', 'Tata AIA', 'Nippon', 'Mirae', 'Parag Parikh', 'Bluechip',
];
// "Bank of India" and "Central Bank of India" are banks; "Reserve Bank of India" is the regulator.
const LATIN_RE = new RegExp(`(?<![A-Za-z])(?:${LATIN.map((n) => n.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')).join('|')}|(?<!Reserve )Bank of India|Bank of Maharashtra)(?![A-Za-z])`, 'g');
const INDIC = [
    // Hindi
    'एसबीआई', 'एचडीएफसी', 'आईसीआईसीआई', 'एक्सिस', 'कोटक', 'पीएनबी', 'बजाज', 'एलआईसी', 'मुथूट',
    // Telugu
    'ఎస్బీఐ', 'ఎస్బిఐ', 'హెచ్డీఎఫ్సీ', 'హెచ్డిఎఫ్సి', 'ఐసీఐసీఐ', 'ఐసిఐసిఐ', 'యాక్సిస్', 'కోటక్', 'పీఎన్బీ', 'బజాజ్', 'ఎల్ఐసీ', 'ఎల్ఐసి', 'ముత్తూట్',
    // Tamil
    'எஸ்பிஐ', 'எச்டிஎஃப்சி', 'ஐசிஐசிஐ', 'ஆக்சிஸ்', 'கோடக்', 'பிஎன்பி', 'பஜாஜ்', 'எல்ஐசி', 'முத்தூட்',
    // Kannada
    'ಎಸ್ಬಿಐ', 'ಎಚ್ಡಿಎಫ್ಸಿ', 'ಐಸಿಐಸಿಐ', 'ಆಕ್ಸಿಸ್', 'ಕೋಟಕ್', 'ಪಿಎನ್ಬಿ', 'ಬಜಾಜ್', 'ಎಲ್ಐಸಿ', 'ಮುತ್ತೂಟ್',
    // Malayalam
    'എസ്ബിഐ', 'എച്ച്ഡിഎഫ്സി', 'ഐസിഐസിഐ', 'ആക്സിസ്', 'കൊട്ടക്', 'പിഎൻബി', 'ബജാജ്', 'എൽഐസി', 'മുത്തൂറ്റ്',
];
const INDIC_RE = new RegExp(INDIC.join('|'), 'g');
// Salary-survey, HR-consulting and job-site firms (owner's decision, 29 Nov 2026: their hike averages
// go stale and are not the app's own figures). Letters and digits must not touch the name, so "EY"
// never matches inside "KEY" or a code string.
const SURVEY = [
    'Aon', 'Aon Hewitt', 'EY', 'Ernst & Young', 'Mercer', 'Deloitte', 'PwC', 'KPMG', 'Korn Ferry', 'Willis Towers Watson', 'WTW',
    'Michael Page', 'Randstad', 'TeamLease', 'Xpheno', 'Naukri', 'Glassdoor', 'AmbitionBox', 'foundit', 'Quess', 'ManpowerGroup',
    'Hays', 'Salary Survey', 'Future of Pay',
];
const SURVEY_RE = new RegExp(`(?<![A-Za-z0-9])(?:${SURVEY.map((n) => n.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')).join('|')})(?![A-Za-z0-9])`, 'g');
const SURVEY_INDIC = [
    'एऑन', 'एओन', 'ईवाई', 'मर्सर', 'डेलॉइट', 'डेलॉयट', 'फ्यूचर ऑफ पे', 'सैलरी सर्वे',                 // Hindi
    'ఏఆన్', 'ఈవై', 'మెర్సర్', 'డెలాయిట్', 'ఫ్యూచర్ ఆఫ్ పే', 'సాలరీ సర్వే',                       // Telugu
    'ஏயான்', 'ஈஒய்', 'மெர்சர்', 'டெலாய்ட்', 'ஃப்யூச்சர் ஆஃப் பே', 'சாலரி சர்வே',                // Tamil
    'ಏಆನ್', 'ಇವೈ', 'ಮರ್ಸರ್', 'ಡೆಲಾಯ್ಟ್', 'ಫ್ಯೂಚರ್ ಆಫ್ ಪೇ', 'ಸ್ಯಾಲರಿ ಸರ್ವೆ',                       // Kannada
    'എയോൺ', 'ഇവൈ', 'മെർസർ', 'ഡെലോയിറ്റ്', 'ഫ്യൂച്ചർ ഓഫ് പേ', 'സാലറി സർവേ',                   // Malayalam
];
const SURVEY_INDIC_RE = new RegExp(SURVEY_INDIC.join('|'), 'g');
// Subscription and app brands (owner, 29 Nov 2026: the subscription chips are generic, no brand, no price).
const BRANDS = [
    'Netflix', 'Spotify', 'Amazon Prime', 'Prime Video', 'YouTube Premium', 'YouTube Music', 'Hotstar', 'JioHotstar', 'Disney+',
    'JioCinema', 'Swiggy', 'Zomato', 'ChatGPT', 'ZEE5', 'Zee5', 'SonyLIV', 'Apple Music', 'Gaana', 'Wynk', 'Google One', 'iCloud',
];
// "ChatGPT-User" is a crawler name in robots.txt (allowed AI-search crawler), not a displayed brand.
const BRANDS_RE = new RegExp(`(?<![A-Za-z0-9])(?:${BRANDS.map((n) => n.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')).join('|')})(?![A-Za-z0-9]|-User\\b)`, 'g');
const BRANDS_INDIC = [
    'नेटफ्लिक्स', 'नेटफ़्लिक्स', 'स्पॉटिफाई', 'स्पॉटिफ़ाई', 'हॉटस्टार', 'स्विगी', 'ज़ोमैटो', 'जोमैटो',   // Hindi
    'నెట్ఫ్లిక్స్', 'స్పాటిఫై', 'హాట్స్టార్', 'స్విగ్గీ', 'జొమాటో',                                 // Telugu (joiners removed)
    'நெட்ஃபிளிக்ஸ்', 'ஸ்பாட்டிஃபை', 'ஹாட்ஸ்டார்', 'ஸ்விக்கி', 'சொமாட்டோ',                          // Tamil
    'ನೆಟ್ಫ್ಲಿಕ್ಸ್', 'ಸ್ಪಾಟಿಫೈ', 'ಹಾಟ್ಸ್ಟಾರ್', 'ಸ್ವಿಗ್ಗಿ', 'ಜೊಮ್ಯಾಟೊ',                               // Kannada
    'നെറ്റ്ഫ്ലിക്സ്', 'സ്പോട്ടിഫൈ', 'ഹോട്ട്സ്റ്റാർ', 'സ്വിഗ്ഗി', 'സൊമാറ്റോ',                        // Malayalam
];
const BRANDS_INDIC_RE = new RegExp(BRANDS_INDIC.join('|'), 'g');
// Wording that only exists to quote lender or policy rates.
const PHRASE_RE = /\btypical (?:rate )?range\b|\brepo rate\b|\bMCLR\b|\bEBLR\b|\bmarket range\b/gi;

/** Every forbidden name or phrase in a piece of text. Joiners are removed so ఎస్‌బీఐ and ఎస్బీఐ both match. */
function hits(text) {
    const t = String(text).replace(/[​-‍﻿]/g, '');
    return [...(t.match(LATIN_RE) || []), ...(t.match(INDIC_RE) || []), ...(t.match(PHRASE_RE) || []), ...(t.match(SURVEY_RE) || []), ...(t.match(SURVEY_INDIC_RE) || []), ...(t.match(BRANDS_RE) || []), ...(t.match(BRANDS_INDIC_RE) || [])];
}
const around = (text, word) => { const i = text.indexOf(word); return text.slice(Math.max(0, i - 40), i + word.length + 40).replace(/\s+/g, ' '); };

function report(label, entries) {
    // entries: [where, text]
    const bad = [];
    for (const [where, text] of entries) for (const h of new Set(hits(text))) bad.push(`${where}: "${h}" in "${around(String(text).replace(/[​-‍﻿]/g, ''), h)}"`);
    check(label, bad.length === 0, bad.length ? `${bad.length}: ${bad.slice(0, 6).join(' | ')}` : `${entries.length} texts`);
    return bad;
}
const strings = (obj, pre = '') => Object.entries(obj).flatMap(([k, v]) => (typeof v === 'string' ? [[`${pre}${k}`, v]] : v && typeof v === 'object' ? strings(v, `${pre}${k}.`) : []));
const read = (p) => fs.readFileSync(p, 'utf8');
const walk = (d, re) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), re) : re.test(e.name) ? [path.join(d, e.name).replace(/\\/g, '/')] : [])) : []);

console.log('\n1. Text shown as written (source)');
for (const lang of ['en', 'hi', 'te', 'ta', 'kn', 'ml']) {
    report(`app strings, ${lang}: no bank, lender, survey-firm or brand name, no bank-rate wording`, strings(JSON.parse(read(`src/locales/${lang}.json`)), `${lang}:`));
}
report('public/config.json (remote rates, update message)', strings(JSON.parse(read('public/config.json')), 'config:'));
report('legal texts (privacy, terms, about) in all languages', walk('src/pages/legal', /\.(ts|tsx)$/).map((f) => [f, read(f)]));
report('daily quotes in all languages', walk('src/data/quotes', /\.json$/).map((f) => [f, read(f)]));
const marketing = ['PLAYSTORE_LISTING.md', ...walk('marketing', /\.(md|txt|json)$/), ...walk('tools/marketing', /\.(md|txt|json)$/)].filter((f) => fs.existsSync(f));
report(`store listing and marketing copy (${marketing.length} files)`, marketing.map((f) => [f, read(f)]));

if (!sourceOnly) {
    console.log('\n2. The built app and website (dist/)');
    if (!fs.existsSync('dist/index.html') || !fs.existsSync('dist/app.html')) {
        check('dist/ holds the website and the app (run `npm run build:web` first)', false, 'dist/index.html or dist/app.html missing');
    } else {
        const html = walk('dist', /\.html$/);
        // Scripts and styles are dropped, except JSON-LD; text and attribute values are kept (meta, alt).
        report(`website pages: visible text, meta tags and structured data (${html.length} HTML files)`, html.map((f) => [f, read(f).replace(/<script(?![^>]*ld\+json)[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ')]));
        const other = walk('dist', /\.(txt|xml|json|webmanifest)$/);
        report(`llms.txt, sitemaps, manifest and JSON files (${other.length} files)`, other.map((f) => [f, read(f)]));
        // Our own JavaScript: every string literal (identifiers of minified code are not text).
        const js = walk('dist', /\.js$/).filter((f) => !/\/vendor-[^/]*\.js$/.test(f) && !/\/(cordova|sw)[^/]*\.js$/.test(f));
        const literals = (code) => (code.match(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g) || []).join('\n');
        report(`strings inside the app's and the website's own JavaScript (${js.length} files, library chunks skipped)`, js.map((f) => [f, literals(read(f))]));
        check('the built config.json carries no bank-rate fields', !/"(repo|ranges|notes)"\s*:/.test(read('dist/config.json')));
    }
}

console.log('\n3. The check itself');
check('it catches a bank name, an Indic-script name and bank-rate wording', hits('SBI home loan').length === 1 && hits('ఎస్‌బీఐ లోన్').length === 1 && hits('Typical range 8–9%').length === 1 && hits('the repo rate is 5.50%').length === 1);
check('it allows the regulator, scheme operators and card networks', hits('Reserve Bank of India, RBI, India Post, EPFO, NABARD, SIDBI, IBJA, CIBIL, Visa, Mastercard, RuPay, Amex, Diners').length === 0);
check('it does not trip on ordinary words (public, axis of a chart, license, Indian banks)', hits('public licence, the x-axis of a chart, Indian banks, a federal structure, LICENSE, Navi Mumbai').length === 0);
check('it catches salary-survey firms in English and in Indian scripts', hits('Source: Aon Salary Survey 2026, EY Future of Pay').length >= 3 && hits('మూలం: Aon సాలరీ సర్వే 2026, EY ఫ్యూచర్ ఆఫ్ పే').length >= 3 && hits('Mercer, Deloitte and Korn Ferry data').length === 3);
check('it catches subscription brands in English and in Indian scripts', hits('e.g. Netflix, Gym, Spotify').length === 2 && hits('నెట్‌ఫ్లిక్స్ ₹499').length === 1 && hits('Amazon Prime ₹299, YouTube Premium ₹129').length === 2);
check('brand names do not trip on ordinary words (solar, gold, streaming, music, gym)', hits('solar panel, old gold, streaming, music, gym, cloud storage, news').length === 0);
check('survey names do not trip on ordinary words (key, eye, they, money, a tea survey, salary hike)', hits('KEY, eye, they, money, AONLY, a quick survey, your salary hike, haystack').length === 0);

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
