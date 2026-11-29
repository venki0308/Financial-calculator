// How a person reads a FinCalix screen, as JavaScript that runs inside the page. Shared by the
// emulator driver (scripts/emulator/emu-drive.mjs) and the meaning audit (scripts/qa-meaning.mjs), so a
// reviewer on the emulator and the automatic check see the same lines, find fields by the same labels
// and tap controls by the same names.
//
//   READ_SCREEN            → { url, lines: ['  text', '[field] Label = value', '[button] Name', ...], overlay }
//   TAP(text, nth)         → click the control whose visible text is `text` (exact, else "contains")
//   SET(label, value, isPick, nth) → type a value into (or pick an option of) the field with that label

// The label a person would read for a field.
const LABEL_OF = `(inp) => {
    if (inp.getAttribute('aria-label')) return inp.getAttribute('aria-label');
    if (inp.id) { const l = document.querySelector('label[for="' + CSS.escape(inp.id) + '"]'); if (l) return l.innerText.trim(); }
    const wrap = inp.closest('label'); if (wrap && wrap.innerText.trim()) return wrap.innerText.trim();
    let n = inp;
    for (let up = 0; up < 4 && n; up++) {
      n = n.parentElement; if (!n) break;
      const l = n.querySelector('label'); if (l && l.innerText.trim() && !l.contains(inp)) return l.innerText.trim();
      const p = n.previousElementSibling; if (p && p.innerText && p.innerText.trim() && p.innerText.trim().length < 80) return p.innerText.trim();
    }
    return inp.placeholder || inp.name || '(no label)';
  }`;
const VIS = `(el) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false; const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; }`;

export const READ_SCREEN = `(() => {
  const vis = ${VIS};
  const labelOf = ${LABEL_OF};
  const out = [];
  const seen = new Set();
  const root = document.querySelector('main') || document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (seen.has(node)) continue;
    if (node.nodeType === 1) {
      const el = node;
      if (!vis(el)) continue;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (el.type === 'hidden') continue;
        const v = tag === 'SELECT' ? (el.options[el.selectedIndex]?.text || '') : (el.type === 'checkbox' || el.type === 'radio') ? (el.checked ? 'checked' : 'not checked') : el.value;
        const opts = tag === 'SELECT' ? '  options: ' + [...el.options].map(o => o.text).join(' | ') : '';
        out.push('[field] ' + labelOf(el).replace(/\\s+/g, ' ') + ' = ' + (v === '' ? '(empty)' : v) + opts + (el.disabled ? ' (disabled)' : ''));
      } else if (tag === 'BUTTON' || el.getAttribute('role') === 'tab' || el.getAttribute('role') === 'button' || (tag === 'A' && el.getAttribute('href'))) {
        const txt = (el.innerText || el.getAttribute('aria-label') || el.title || '').replace(/\\s+/g, ' ').trim();
        const on = el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-pressed') === 'true' ? ' (selected)' : '';
        out.push((el.getAttribute('role') === 'tab' ? '[tab] ' : tag === 'A' ? '[link] ' : '[button] ') + (txt || '(icon only)') + on + (el.disabled ? ' (disabled)' : ''));
        const sub = document.createTreeWalker(el, NodeFilter.SHOW_ALL); let x; while ((x = sub.nextNode())) seen.add(x);
      }
    } else if (node.nodeType === 3) {
      const t = node.textContent.replace(/\\s+/g, ' ').trim();
      if (!t) continue;
      const p = node.parentElement; if (!p || !vis(p)) continue;
      out.push('  ' + t);
    }
  }
  const sheets = [...document.querySelectorAll('[role=dialog]')].filter(vis).map(d => d.innerText.trim()).filter(Boolean);
  return { url: location.pathname + location.search, lines: out, overlay: sheets.slice(0, 2) };
})()`;

export const TAP = (text, n = 1) => `(async () => {
  const want = ${JSON.stringify(String(text))}.toLowerCase().replace(/\\s+/g, ' ').trim();
  const vis = ${VIS};
  const all = [...document.querySelectorAll('button, a[href], label, [role=tab], [role=button], [role=option], [role=menuitem], [role=radio], [role=switch], input[type=checkbox], input[type=radio], summary')].filter(vis);
  const name = (el) => (el.innerText || el.getAttribute('aria-label') || el.title || '').toLowerCase().replace(/\\s+/g, ' ').trim();
  let hits = all.filter(el => name(el) === want);
  if (!hits.length) hits = all.filter(el => name(el).includes(want));
  hits = hits.filter(el => !hits.some(o => o !== el && el.contains(o)));
  const el = hits[${Number(n) || 1} - 1];
  if (!el) return { ok: false, candidates: all.map(name).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).slice(0, 80) };
  el.scrollIntoView({ block: 'center' });
  await new Promise(r => setTimeout(r, 150));
  el.click();
  await new Promise(r => setTimeout(r, 900));
  return { ok: true, tapped: name(el).slice(0, 80), matches: hits.length, url: location.pathname + location.search };
})()`;

export const SET = (label, value, isPick = false, n = 1) => `(async () => {
  const want = ${JSON.stringify(String(label))}.toLowerCase().replace(/\\s+/g, ' ').trim();
  const vis = ${VIS};
  const labelOf = ${LABEL_OF};
  const fields = [...document.querySelectorAll('input, textarea, select')].filter(el => el.type !== 'hidden' && vis(el));
  const lab = (el) => labelOf(el).toLowerCase().replace(/\\s+/g, ' ').trim();
  let hits = fields.filter(el => lab(el) === want);
  if (!hits.length) hits = fields.filter(el => lab(el).includes(want));
  const el = hits[${Number(n) || 1} - 1];
  if (!el) return { ok: false, fields: fields.map(lab) };
  el.scrollIntoView({ block: 'center' });
  el.focus(); el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  const value = ${JSON.stringify(String(value))};
  if (el.tagName === 'SELECT' || ${isPick ? 'true' : 'false'}) {
    if (el.tagName !== 'SELECT') return { ok: false, error: 'that field is not a drop-down' };
    const o = [...el.options].find(o => o.text.toLowerCase().trim() === value.toLowerCase().trim()) || [...el.options].find(o => o.text.toLowerCase().includes(value.toLowerCase()));
    if (!o) return { ok: false, options: [...el.options].map(o => o.text) };
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, o.value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } else {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true }));
    setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  el.blur(); el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  await new Promise(r => setTimeout(r, 700));
  return { ok: true, field: labelOf(el), shownNow: el.tagName === 'SELECT' ? el.options[el.selectedIndex].text : el.value, matches: hits.length };
})()`;

/** Pick a date (YYYY-MM-DD) in the app's own calendar, opened from the date field with that label. */
export const DATE = (label, iso, n = 1) => `(async () => {
  const want = ${JSON.stringify(String(label))}.toLowerCase().replace(/\\s+/g, ' ').trim();
  const iso = ${JSON.stringify(String(iso))};
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const vis = ${VIS};
  const labelOf = ${LABEL_OF};
  const fields = [...document.querySelectorAll('button[data-date-input]')].filter(vis);
  const lab = (el) => labelOf(el).toLowerCase().replace(/\\s+/g, ' ').trim();
  let hits = fields.filter(el => lab(el) === want);
  if (!hits.length) hits = fields.filter(el => lab(el).includes(want));
  const el = hits[${Number(n) || 1} - 1];
  if (!el) return { ok: false, fields: fields.map(lab) };
  el.scrollIntoView({ block: 'center' }); el.click(); await wait(500);
  const y = iso.slice(0, 4);
  const yo = document.querySelector('[data-cal-year-open]');
  if (yo) { yo.click(); await wait(300); const yb = document.querySelector('[data-cal-year="' + y + '"]'); if (!yb) return { ok: false, error: 'year ' + y + ' not offered' }; yb.scrollIntoView(); yb.click(); await wait(300); }
  for (let i = 0; i < 30; i++) {
    const day = document.querySelector('[data-cal-day="' + iso + '"]');
    if (day) { if (day.disabled) return { ok: false, error: iso + ' cannot be picked (outside the allowed dates)' }; day.click(); await wait(700); return { ok: true, field: labelOf(el), shownNow: el.innerText.trim() }; }
    const any = document.querySelector('[data-cal-day]');
    if (!any) return { ok: false, error: 'calendar did not open' };
    const shown = any.getAttribute('data-cal-day').slice(0, 7);
    document.querySelector(shown < iso.slice(0, 7) ? '[data-cal-next]' : '[data-cal-prev]').click();
    await wait(200);
  }
  return { ok: false, error: 'could not reach ' + iso };
})()`;

/**
 * A figure read off the screen text: "₹14,30,000" → 1430000, "38.46 %" → 38.46, "-₹2,500" → -2500,
 * "₹1.2Cr" → 12000000, "₹4.5L" → 450000, "₹12K" → 12000. Returns { value, step } where step is the
 * precision the text was shown with (₹4.5L → 10000), or null when the text holds no figure.
 */
export function parseFigure(text) {
    const t = String(text).replace(/[  ]/g, ' ');
    const m = t.match(/(-|−)?\s*₹?\s*(-|−)?\s*(\d[\d,]*(?:\.\d+)?)\s*(Cr|L|K|lakh|crore)?(?![A-Za-z])/i);
    if (!m) return null;
    const neg = !!(m[1] || m[2]);
    const digits = m[3].replace(/,/g, '');
    const decimals = (digits.split('.')[1] || '').length;
    let mult = 1;
    const u = (m[4] || '').toLowerCase();
    if (u === 'cr' || u === 'crore') mult = 1e7; else if (u === 'l' || u === 'lakh') mult = 1e5; else if (u === 'k') mult = 1e3;
    const value = Number(digits) * mult * (neg ? -1 : 1);
    return { value, step: Math.pow(10, -decimals) * mult };
}
