// In-page measurements for the UI audit. Every exported function is serialised by Playwright and
// runs inside the app's page: no imports, no closures, plain DOM only.
//
// auditPage(opts)        contrast (text, placeholders, icons, charts, inputs/cards/dividers), native
//                        controls, layout (sideways scroll, clipped text, overlap, text outside its card),
//                        touch targets. Colours are read from the rendered page (computed styles),
//                        composited down to an opaque colour, with every ancestor's opacity applied.
// markExisting()         remember what is on the page, so an overlay opened next can be audited alone.
// applyFontScale(scale)  Android text zoom: every font size (and fixed line height) times `scale`.

export function markExisting() {
    for (const el of document.querySelectorAll('body *')) el.__auditPre = true;
    return true;
}

/** Android WebView text zoom scales font sizes and fixed line heights, nothing else. */
export function applyFontScale(scale) {
    const all = [...document.querySelectorAll('body, body *')];
    const read = all.map((el) => { const cs = getComputedStyle(el); return [cs.fontSize, cs.lineHeight]; });
    all.forEach((el, i) => {
        if (el instanceof SVGElement && !(el instanceof SVGTextContentElement)) return;
        const fs = parseFloat(read[i][0]);
        if (!fs) return;
        el.style.setProperty('font-size', `${(fs * scale).toFixed(2)}px`, 'important');
        const lh = parseFloat(read[i][1]);
        if (lh) el.style.setProperty('line-height', `${(lh * scale).toFixed(2)}px`, 'important');
    });
    return all.length;
}

export function auditPage(opts) {
    const { theme = 'dark', contrast = true, layout = true, touch = true, controls = true, charts = true, scopeNew = false, scopeSelector = '', errorTexts = [] } = opts || {};
    const VW = window.innerWidth, VH = window.innerHeight;
    const out = { findings: [], stats: { texts: 0, icons: 0, inputs: 0, targets: 0, charts: 0, controls: 0 }, controls: [], charts: [], notes: [] };

    // ── colours ─────────────────────────────────────────────────────────────
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const colorCache = new Map();
    const parseColor = (str) => {
        if (!str) return null;
        if (colorCache.has(str)) return colorCache.get(str);
        let c = null;
        const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(str);
        if (m) c = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]))];
        else if (str === 'transparent') c = [0, 0, 0, 0];
        else {
            cx.fillStyle = '#010203'; cx.fillStyle = str;
            if (cx.fillStyle !== '#010203' || /^#010203$/i.test(str)) {
                cx.clearRect(0, 0, 1, 1); cx.fillRect(0, 0, 1, 1);
                const d = cx.getImageData(0, 0, 1, 1).data;
                c = [d[0], d[1], d[2], d[3] / 255];
            }
        }
        colorCache.set(str, c);
        return c;
    };
    const COLOR_RX = /rgba?\([^)]*\)|hsla?\([^)]*\)|color\([^)]*\)|oklch\([^)]*\)|oklab\([^)]*\)|lab\([^)]*\)|lch\([^)]*\)|#[0-9a-f]{3,8}\b/gi;
    const over = (top, below) => { const a = top[3]; return [top[0] * a + below[0] * (1 - a), top[1] * a + below[1] * (1 - a), top[2] * a + below[2] * (1 - a)]; };
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const ratioOf = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
    const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
    const screenOf = (s, c) => [s.k * c[0] + s.D[0], s.k * c[1] + s.D[1], s.k * c[2] + s.D[2]];

    // ── styles, cached ──────────────────────────────────────────────────────
    const styleCache = new Map();
    const css = (el) => { let s = styleCache.get(el); if (!s) { s = getComputedStyle(el); styleCache.set(el, s); } return s; };

    // Background behind an element's content. Each candidate keeps the colour inside the current
    // opacity group (`cur`) and the map to the screen (`k`, `D`): screen = k * colour + D.
    const bgCache = new Map();
    const ROOT_STATE = { cands: [{ cur: [255, 255, 255], k: 1, D: [0, 0, 0] }], unknown: false, provider: null, gradient: false };
    const trim = (cands) => {
        if (cands.length <= 6) return cands;
        const sorted = [...cands].sort((a, b) => lum(screenOf(a, a.cur)) - lum(screenOf(b, b.cur)));
        const mid = Math.floor(sorted.length / 2);
        return [sorted[0], sorted[1], sorted[mid - 1], sorted[mid], sorted[sorted.length - 2], sorted[sorted.length - 1]];
    };
    const gradientStops = (image) => (image.match(COLOR_RX) || []).map(parseColor).filter(Boolean);
    const applyLayer = (el, parent, { skipOwnBackground = false } = {}) => {
        const s = css(el);
        let { cands, unknown, provider, gradient } = parent;
        const o = parseFloat(s.opacity);
        if (o < 1) cands = cands.map((c) => ({ cur: c.cur, k: c.k * o, D: [c.D[0] + c.k * (1 - o) * c.cur[0], c.D[1] + c.k * (1 - o) * c.cur[1], c.D[2] + c.k * (1 - o) * c.cur[2]] }));
        if (!skipOwnBackground) {
            const bg = parseColor(s.backgroundColor);
            if (bg && bg[3] > 0) {
                cands = cands.map((c) => ({ ...c, cur: over(bg, c.cur) }));
                if (bg[3] >= 0.5) { provider = el; gradient = false; }
                if (bg[3] >= 0.95) unknown = false;
            }
            const image = s.backgroundImage;
            if (image && image !== 'none') {
                if (/gradient\(/.test(image)) {
                    const stops = gradientStops(image);
                    if (stops.length) {
                        const next = [];
                        for (const c of cands) for (const st of stops) next.push({ ...c, cur: over(st, c.cur) });
                        cands = trim(next);
                        if (stops.some((st) => st[3] >= 0.5)) { provider = el; gradient = true; }
                        if (stops.every((st) => st[3] >= 0.95)) unknown = false;
                    }
                }
                if (/url\(/.test(image)) { unknown = true; provider = el; }
            }
        }
        return { cands, unknown, provider, gradient };
    };
    const bgState = (el) => {
        if (!el || el.nodeType !== 1) return ROOT_STATE;
        let st = bgCache.get(el);
        if (!st) { st = applyLayer(el, bgState(el.parentElement)); bgCache.set(el, st); }
        return st;
    };
    const opacityCache = new Map();
    const opacityOf = (el) => {
        if (!el || el.nodeType !== 1) return 1;
        let o = opacityCache.get(el);
        if (o === undefined) { o = parseFloat(css(el).opacity) * opacityOf(el.parentElement); opacityCache.set(el, o); }
        return o;
    };
    /** Worst contrast of the given paint colours (with alpha) drawn inside `state`. */
    const worst = (colors, state) => {
        let best = null;
        for (const s of state.cands) for (const t of colors) {
            const fg = screenOf(s, over(t, s.cur)), bg = screenOf(s, s.cur);
            const r = ratioOf(fg, bg);
            if (!best || r < best.ratio) best = { ratio: r, fg: hex(fg), bg: hex(bg) };
        }
        return best;
    };
    const surface = (state) => state.cands.map((s) => screenOf(s, s.cur));

    // ── describing an element ───────────────────────────────────────────────
    const COLOR_CLASS = /^(?:[a-z-]+:)*(?:text|bg|border|from|via|to|placeholder|opacity|ring|divide|fill|stroke|accent|shadow)-/;
    const COLOR_WORD = /(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black|transparent|current|foreground|background|card|muted|primary|secondary|accent-|destructive|success|warning|brand|gradient|opacity-|#|rgb|\/\d)/;
    const classOf = (el) => (typeof el.className === 'string' ? el.className : (el.getAttribute && el.getAttribute('class')) || '').trim().replace(/\s+/g, ' ');
    const colorClasses = (el) => classOf(el).split(' ').filter((t) => COLOR_CLASS.test(t) && COLOR_WORD.test(t)).join(' ');
    const inlineColors = (el) => ((el.getAttribute && el.getAttribute('style')) || '').split(';').map((d) => d.trim()).filter((d) => /^(color|background|border|opacity|fill|stroke|box-shadow|-webkit-text-fill)/i.test(d)).join('; ').slice(0, 180);
    const hintOf = (el) => {
        const parts = [];
        for (let a = el, i = 0; a && a !== document.body && i < 12; a = a.parentElement, i++) {
            if (a.id) { parts.push('#' + a.id); break; }
            const d = [...a.attributes].find((x) => x.name.startsWith('data-') && !/^data-(state|gramm|enable-grammarly|projection)/.test(x.name));
            if (d) { parts.push(`[${d.name}${d.value && d.value.length < 24 ? '="' + d.value + '"' : ''}]`); break; }
        }
        for (let a = el.parentElement, i = 0; a && a !== document.body && i < 7; a = a.parentElement, i++) {
            const h = a.querySelector('h1, h2, h3, h4');
            if (h && h !== el && h.textContent.trim()) { parts.push('§ ' + h.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)); break; }
        }
        return parts.join(' ');
    };
    const where = (el, provider) => {
        const w = { tag: el.tagName.toLowerCase(), classes: classOf(el).slice(0, 220), inlineStyle: inlineColors(el), componentHint: hintOf(el), colorClasses: colorClasses(el) };
        if (provider && provider !== el) { w.bgTag = provider.tagName.toLowerCase(); w.bgClasses = colorClasses(provider).slice(0, 200); w.bgInline = inlineColors(provider); }
        return w;
    };
    const docRect = (r) => [Math.round(r.left + window.scrollX), Math.round(r.top + window.scrollY), Math.round(r.width), Math.round(r.height)];
    const short = (s, n = 80) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

    // Same problem many times on one screen = one finding with a count.
    const bucket = new Map();
    const add = (f, el, provider) => {
        f.where = f.where || (el ? where(el, provider) : { tag: '', classes: '', inlineStyle: '', componentHint: '' });
        if (el && !f.rect) f.rect = docRect(el.getBoundingClientRect());
        const w = f.where;
        const key = [f.kind, f.severity, f.fg || '', f.bg || '', f.required || '', w.tag, w.colorClasses || '', w.inlineStyle || '', w.bgClasses || '', w.bgInline || '', f.kind === 'native-control' ? short(f.text, 30) : '', ['touch-target', 'clipped', 'overlap', 'overflow'].includes(f.kind) ? (w.classes || '') + (f.size || '') + String(f.note || '').replace(/d+/g, 'N').slice(0, 40) : ''].join('|');
        const seen = bucket.get(key);
        if (seen) { seen.count++; if (f.ratio != null && seen.ratio != null && f.ratio < seen.ratio) seen.ratio = f.ratio; if (seen.samples.length < 3 && f.text && !seen.samples.includes(f.text)) seen.samples.push(f.text); return; }
        f.count = 1; f.samples = f.text ? [f.text] : [];
        bucket.set(key, f);
    };
    const severityFor = (ratio, required) => (ratio < 2 ? 'high' : ratio >= required * 0.95 ? 'low' : 'medium');
    const round2 = (n) => Math.round(n * 100) / 100;

    // ── which elements are part of this audit ───────────────────────────────
    const everything = [...document.querySelectorAll('body *')];
    let inScope = () => true;
    if (scopeSelector) {
        const roots = [...document.querySelectorAll(scopeSelector)];
        if (roots.length) inScope = (el) => roots.some((r) => r.contains(el));
        else out.notes.push('overlay: ' + scopeSelector + ' was not found, the whole page was audited');
    } else if (scopeNew) {
        if (everything.some((el) => !el.__auditPre)) inScope = (el) => !el.__auditPre;
        else out.notes.push('overlay: no new elements appeared, the whole page was audited');
    }
    const isDisabled = (el) => !!el.closest('[disabled], [aria-disabled="true"]');
    const INTENT_X = /(?:^|\s)overflow-(?:x-)?(?:auto|scroll)(?:\s|$)/;
    const intendedScrollX = (el) => INTENT_X.test(classOf(el)) || /auto|scroll/.test(el.style.overflowX || '') || /auto|scroll/.test(el.style.overflow || '');

    // Geometry of one piece of text: its rects, what clips it, which layer (fixed/sticky) it is in.
    const geometry = (el, rects) => {
        const g = { hidden: false, clipX: 0, clipY: 0, clipper: null, purpose: false, scrollX: false, layer: null, absolute: false, card: null };
        let checkX = true, checkY = true, pendingCard = null;
        for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
            const s = css(a);
            if (s.webkitLineClamp && s.webkitLineClamp !== 'none') g.purpose = true;
            if (a !== el && !g.card && !pendingCard) {
                const radius = parseFloat(s.borderTopLeftRadius) || 0;
                if (radius >= 8) {
                    const bg = parseColor(s.backgroundColor);
                    const hasBorder = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none';
                    if ((bg && bg[3] > 0.03) || hasBorder || (s.backgroundImage && s.backgroundImage !== 'none')) {
                        const r = a.getBoundingClientRect();
                        if (r.width >= 80) pendingCard = { el: a, r };
                    }
                }
            }
            const ox = s.overflowX, oy = s.overflowY;
            if (ox !== 'visible' || oy !== 'visible') {
                const r = a.getBoundingClientRect();
                const left = r.left + a.clientLeft, top = r.top + a.clientTop;
                const right = left + (a.clientWidth || r.width), bottom = top + (a.clientHeight || r.height);
                const clipsX = checkX && (ox === 'hidden' || ox === 'clip'), clipsY = checkY && (oy === 'hidden' || oy === 'clip');
                if (clipsX || clipsY) {
                    let visible = false, overX = 0, overY = 0;
                    for (const t of rects) {
                        const ix = clipsX ? Math.min(t.right, right) - Math.max(t.left, left) : t.width;
                        const iy = clipsY ? Math.min(t.bottom, bottom) - Math.max(t.top, top) : t.height;
                        if (ix > 1 && iy > 1) visible = true;
                        if (clipsX) overX = Math.max(overX, left - t.left, t.right - right);
                        if (clipsY) overY = Math.max(overY, top - t.top, t.bottom - bottom);
                    }
                    if (!visible) { g.hidden = true; return g; }
                    if (overX > 1 || overY > 2) {
                        if (s.textOverflow === 'ellipsis') g.purpose = true;
                        if (overX > g.clipX || overY > g.clipY) { g.clipX = Math.max(g.clipX, overX); g.clipY = Math.max(g.clipY, overY); g.clipper = a; }
                    }
                }
                if (ox === 'auto' || ox === 'scroll') { if (intendedScrollX(a)) { g.scrollX = true; checkX = false; } }
                if (oy === 'auto' || oy === 'scroll') checkY = false;
            }
            if (pendingCard && !g.card) g.card = { ...pendingCard, scrollsY: !checkY, scrollsX: !checkX };
            if (s.position === 'absolute') g.absolute = true;
            if (s.position === 'sticky' && !g.layer) g.layer = a;
            if (s.position === 'fixed') { g.layer = a; break; }
        }
        return g;
    };

    // Border / ring / outline of an element against the given backgrounds, and its fill against its parent.
    const edgeRatio = (el, base) => {
        const s = css(el);
        let best = 1;
        const tryColor = (str) => { const c = parseColor(str); if (!c || c[3] < 0.02) return; for (const b of base) best = Math.max(best, ratioOf(over(c, b), b)); };
        for (const side of ['Top', 'Right', 'Bottom', 'Left']) if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none') tryColor(s[`border${side}Color`]);
        if (s.boxShadow && s.boxShadow !== 'none') for (const m of s.boxShadow.match(COLOR_RX) || []) tryColor(m);
        if (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) tryColor(s.outlineColor);
        return best;
    };
    const fillRatio = (el) => {
        const inside = surface(bgState(el)), outside = surface(bgState(el.parentElement));
        let best = 1;
        for (const a of inside) for (const b of outside) best = Math.max(best, ratioOf(a, b));
        return { best, inside, outside };
    };

    // ── 1. text ─────────────────────────────────────────────────────────────
    const texts = [];   // { el, rects, g, text }
    const HAS_GLYPH = /[\p{L}\p{N}]/u;
    const range = document.createRange();
    for (const el of everything) {
        if (!inScope(el)) continue;
        const tag = el.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'OPTION' || tag === 'TITLE' || tag === 'DESC') continue;
        const isField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
        let own = '';
        let rects = [];
        if (isField) {
            const type = (el.getAttribute('type') || 'text').toLowerCase();
            if (tag === 'INPUT' && /^(checkbox|radio|range|color|file|hidden|image|submit|button|reset)$/.test(type)) continue;
            own = tag === 'SELECT' ? (el.selectedOptions[0] ? el.selectedOptions[0].textContent : '') : el.value;
            if (!own || !HAS_GLYPH.test(own)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 2 || r.height < 2) continue;
            rects = [r];
        } else {
            for (const n of el.childNodes) {
                if (n.nodeType !== 3 || !n.nodeValue.trim()) continue;
                if (!HAS_GLYPH.test(n.nodeValue)) continue;
                range.selectNodeContents(n);
                for (const r of range.getClientRects()) if (r.width > 0.5 && r.height > 0.5) rects.push(r);
                own += n.nodeValue;
            }
            if (!rects.length) continue;
        }
        const s = css(el);
        if (s.visibility !== 'visible' || s.display === 'none') continue;
        if (opacityOf(el) < 0.05) continue;
        const g = geometry(el, rects);
        if (g.hidden) continue;
        const offscreen = !g.scrollX && rects.every((r) => r.right <= 0 || r.left >= VW);
        if (offscreen && g.layer) continue;   // a drawer or sheet parked outside the screen
        texts.push({ el, rects, g, text: short(own), isField, offscreen });
    }
    out.stats.texts = texts.length;

    if (contrast) {
        for (const t of texts) {
            const { el } = t;
            const s = css(el);
            const size = parseFloat(s.fontSize) || 16;
            const weight = parseInt(s.fontWeight, 10) || 400;
            const required = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
            const isSvgText = el instanceof SVGElement;
            const clip = s.webkitBackgroundClip || s.backgroundClip || '';
            let paints, state;
            if (/text/.test(clip) && !isSvgText) {
                // Gradient text: the gradient (or background colour) is the paint, the parent is the background.
                const stops = s.backgroundImage && /gradient\(/.test(s.backgroundImage) ? gradientStops(s.backgroundImage) : [];
                const bg = parseColor(s.backgroundColor);
                paints = stops.length ? stops : (bg && bg[3] > 0 ? [bg] : []);
                const fill = parseColor(s.webkitTextFillColor);
                if (fill && fill[3] > 0.05) paints = [fill];
                state = applyLayer(el, bgState(el.parentElement), { skipOwnBackground: true });
            } else {
                const fill = isSvgText ? parseColor(s.fill) : (parseColor(s.webkitTextFillColor) || parseColor(s.color));
                paints = fill ? [fill] : [];
                state = bgState(el);
                if (isSvgText && el.ownerSVGElement) {
                    // SVG text often sits on a shape drawn before it (a number inside a coloured circle): that shape is its background.
                    const r = t.rects[0], px = r.left + r.width / 2, py = r.top + r.height / 2;
                    let under = null;
                    for (const sh of el.ownerSVGElement.querySelectorAll('circle, rect, path, ellipse, polygon')) {
                        if (!(sh.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
                        const ss = css(sh);
                        if (!ss.fill || ss.fill === 'none') continue;
                        const b = sh.getBoundingClientRect();
                        if (px < b.left || px > b.right || py < b.top || py > b.bottom) continue;
                        const c = parseColor(ss.fill);
                        if (c && c[3] * (parseFloat(ss.fillOpacity) || 1) * parseFloat(ss.opacity) >= 0.5) under = c;
                    }
                    if (under) state = { ...state, cands: state.cands.map((c) => ({ ...c, cur: over(under, c.cur) })) };
                }
            }
            if (!paints.length) continue;
            if (state.unknown) {
                add({ kind: 'contrast', severity: 'low', text: t.text, fg: hex(paints[0]), bg: 'unknown', ratio: null, required, note: 'background is an image: not measured' }, el, state.provider);
                continue;
            }
            const w = worst(paints, state);
            if (!w) continue;
            const disabled = isDisabled(el);
            if (disabled) {
                if (w.ratio < 1.5) add({ kind: 'invisible', severity: 'high', text: t.text, fg: w.fg, bg: w.bg, ratio: round2(w.ratio), required: 1.5, note: 'disabled control cannot be seen' }, el, state.provider);
                continue;
            }
            if (w.ratio < required) {
                add({ kind: 'contrast', severity: severityFor(w.ratio, required), text: t.text, fg: w.fg, bg: w.bg, ratio: round2(w.ratio), required, fontSize: round2(size), fontWeight: weight, ...(state.gradient ? { note: 'on a gradient: worst colour stop' } : {}), ...(/text/.test(clip) ? { note: 'gradient text: worst colour stop' } : {}) }, el, state.provider);
            }
        }

        // ── 2. placeholders ─────────────────────────────────────────────────
        for (const el of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
            if (!inScope(el) || !el.getAttribute('placeholder').trim()) continue;
            const r = el.getBoundingClientRect();
            const s = css(el);
            if (r.width < 2 || r.height < 2 || s.visibility !== 'visible' || opacityOf(el) < 0.05) continue;
            if (geometry(el, [r]).hidden) continue;
            out.stats.inputs++;
            const ps = getComputedStyle(el, '::placeholder');
            const c = parseColor(ps.color);
            if (!c) continue;
            const po = parseFloat(ps.opacity);
            const paint = [c[0], c[1], c[2], c[3] * (Number.isFinite(po) ? po : 1)];
            const state = bgState(el);
            if (state.unknown) continue;
            const w = worst([paint], state);
            const disabled = isDisabled(el);
            if (disabled ? w.ratio < 1.5 : w.ratio < 4.5) {
                add({ kind: disabled ? 'invisible' : 'placeholder', severity: disabled ? 'high' : severityFor(w.ratio, 4.5), text: short(el.getAttribute('placeholder')), fg: w.fg, bg: w.bg, ratio: round2(w.ratio), required: disabled ? 1.5 : 4.5 }, el, state.provider);
            }
        }

        // ── 3. icons (svg) ──────────────────────────────────────────────────
        for (const svg of document.querySelectorAll('svg')) {
            if (!inScope(svg) || (svg.parentElement && svg.parentElement.closest('svg'))) continue;
            const r = svg.getBoundingClientRect();
            if (r.width < 8 || r.height < 8) continue;
            const s = css(svg);
            if (s.visibility !== 'visible' || s.display === 'none' || opacityOf(svg) < 0.05) continue;
            const g = geometry(svg, [r]);
            if (g.hidden || (g.layer && (r.right <= 0 || r.left >= VW))) continue;
            const paints = [];
            const shapes = svg.querySelectorAll('path, circle, rect, line, polyline, polygon, ellipse');
            let n = 0;
            for (const sh of shapes) {
                if (++n > 40) break;
                const ss = css(sh);
                if (ss.display === 'none' || ss.visibility !== 'visible') continue;
                const so = parseFloat(ss.opacity);
                if (ss.stroke && ss.stroke !== 'none' && parseFloat(ss.strokeWidth) > 0) { const c = parseColor(ss.stroke); const a = c ? c[3] * so * (parseFloat(ss.strokeOpacity) || 1) : 0; if (a > 0.1) paints.push([c[0], c[1], c[2], a]); }
                if (ss.fill && ss.fill !== 'none') { const c = parseColor(ss.fill); const a = c ? c[3] * so * (parseFloat(ss.fillOpacity) || 1) : 0; if (a > 0.1) paints.push([c[0], c[1], c[2], a]); }
            }
            if (!paints.length) continue;
            out.stats.icons++;
            const state = bgState(svg);
            if (state.unknown) continue;
            const distinct = [...new Set(paints.map((p) => p.join(',')))].map((k) => k.split(',').map(Number));
            const name = (classOf(svg).match(/lucide-[a-z0-9-]+/) || [])[0] || svg.getAttribute('aria-label') || 'svg';
            const host = svg.closest('button, a, [role=button]');
            const label = short(`${name}${host ? ' in ' + (host.getAttribute('aria-label') || short(host.textContent, 30) || 'button') : ''}`);
            // One colour: that colour must reach 3:1. Several colours (an illustration or chart): the clearest one must.
            let w = null;
            if (distinct.length === 1) w = worst(distinct, state);
            else for (const p of distinct) { const x = worst([p], state); if (!w || x.ratio > w.ratio) w = x; }
            const disabled = isDisabled(svg);
            if (disabled ? w.ratio < 1.5 : w.ratio < 3) {
                add({ kind: disabled ? 'invisible' : 'icon', severity: disabled ? 'high' : severityFor(w.ratio, 3), text: label, fg: w.fg, bg: w.bg, ratio: round2(w.ratio), required: disabled ? 1.5 : 3, ...(distinct.length > 1 ? { note: `${distinct.length} colours: clearest one` } : {}) }, svg, state.provider);
            }
        }

        // ── 4. inputs, cards and dividers that cannot be told from their surroundings ──
        for (const el of document.querySelectorAll('input, textarea, select')) {
            if (!inScope(el)) continue;
            const type = (el.getAttribute('type') || 'text').toLowerCase();
            if (/^(checkbox|radio|range|color|file|hidden|image|submit|button|reset)$/.test(type)) continue;
            const r = el.getBoundingClientRect();
            const s = css(el);
            if (r.width < 24 || r.height < 12 || s.visibility !== 'visible' || opacityOf(el) < 0.05 || isDisabled(el)) continue;
            if (geometry(el, [r]).hidden) continue;
            // The visible field may be a wrapper around a transparent input.
            let fill = 1, edge = 1, box = el;
            for (let a = el, i = 0; a && i < 6; a = a.parentElement, i++) {
                const ar = a.getBoundingClientRect();
                if (i > 0 && (ar.height > 240 || ar.width > VW)) break;
                const f = fillRatio(a);
                const e = edgeRatio(a, f.outside);
                if (f.best > fill) { fill = f.best; box = a; }
                if (e > edge) { edge = e; box = a; }
                if (fill >= 1.1 || edge >= 1.3) break;
            }
            if (fill < 1.1 && edge < 1.3) {
                const st = bgState(el);
                add({ kind: 'invisible', severity: 'medium', text: short(`input field: ${el.getAttribute('placeholder') || el.getAttribute('aria-label') || el.value || type}`), fg: hex(surface(st)[0]), bg: hex(surface(bgState(box.parentElement))[0]), ratio: round2(Math.max(fill, edge)), required: 1.3, note: `fill ${round2(fill)}:1, border ${round2(edge)}:1` }, el, st.provider);
            }
        }
        for (const el of everything) {
            if (!inScope(el) || el instanceof SVGElement) continue;
            const s = css(el);
            if (s.display === 'none' || s.visibility !== 'visible') continue;
            const tag = el.tagName;
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 0.5 || opacityOf(el) < 0.05) continue;
            const radius = parseFloat(s.borderTopLeftRadius) || 0;
            const bg = parseColor(s.backgroundColor);
            const hasBg = (bg && bg[3] > 0.02) || (s.backgroundImage && s.backgroundImage !== 'none');
            const borders = ['Top', 'Right', 'Bottom', 'Left'].filter((side) => parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none');
            if (radius >= 8 && r.width >= 120 && r.height >= 36 && (hasBg || borders.length === 4) && !/^(BUTTON|A|INPUT|SELECT|TEXTAREA|LABEL)$/.test(tag) && el.getAttribute('role') !== 'button' && el.textContent.trim()) {
                if (bgState(el).unknown || (s.boxShadow && s.boxShadow !== 'none')) continue;
                const f = fillRatio(el);
                const e = edgeRatio(el, f.outside);
                if (f.best < 1.1 && e < 1.3 && !geometry(el, [r]).hidden) add({ kind: 'invisible', severity: 'low', text: 'card', fg: hex(f.inside[0]), bg: hex(f.outside[0]), ratio: round2(Math.max(f.best, e)), required: 1.3, note: `fill ${round2(f.best)}:1, border ${round2(e)}:1` }, el, el);
            } else if (tag === 'HR' || (!el.firstElementChild && !el.textContent.trim() && hasBg && ((r.height <= 2 && r.width >= 40) || (r.width <= 2 && r.height >= 16)))) {
                const base = surface(bgState(el.parentElement));
                const paint = tag === 'HR' && !hasBg ? parseColor(s.borderTopColor) : bg;
                if (!paint || paint[3] < 0.02) continue;
                let best = 1;
                for (const b of base) best = Math.max(best, ratioOf(over(paint, b), b));
                if (best < 1.1 && !geometry(el, [r]).hidden) add({ kind: 'invisible', severity: 'low', text: 'divider', fg: hex(over(paint, base[0])), bg: hex(base[0]), ratio: round2(best), required: 1.1 }, el, null);
            } else if (borders.length > 0 && borders.length <= 2 && !hasBg && r.width >= 80 && borders.every((b) => b === 'Top' || b === 'Bottom') && el.textContent.trim()) {
                const base = surface(bgState(el));
                const e = edgeRatio(el, base);
                if (e < 1.1 && !geometry(el, [r]).hidden) add({ kind: 'invisible', severity: 'low', text: 'divider (border line)', fg: hex(over(parseColor(s[`border${borders[0]}Color`]) || [0, 0, 0, 0], base[0])), bg: hex(base[0]), ratio: round2(e), required: 1.1 }, el, null);
            }
        }
    }

    // ── 5. charts drawn on <canvas> (chart.js): read the chart instance ─────
    if (charts) {
        const chartOf = (canvas) => {
            const key = Object.keys(canvas).find((k) => k.startsWith('__reactFiber$'));
            for (let f = key ? canvas[key] : null, i = 0; f && i < 8; f = f.return, i++) {
                for (let h = f.memoizedState, j = 0; h && typeof h === 'object' && j < 30; h = h.next, j++) {
                    const v = h.memoizedState;
                    const c = v && typeof v === 'object' && v.current;
                    if (c && c.config && c.ctx && c.options && c.data) return c;
                }
            }
            return null;
        };
        for (const canvas of document.querySelectorAll('canvas')) {
            if (!inScope(canvas)) continue;
            const r = canvas.getBoundingClientRect();
            if (r.width < 20 || r.height < 20 || opacityOf(canvas) < 0.05) continue;
            out.stats.charts++;
            const state = bgState(canvas);
            const info = { rect: docRect(r), method: 'none', bg: hex(surface(state)[0]), checked: [] };
            const chart = chartOf(canvas);
            if (!chart) {
                // Not a chart.js chart reachable through React: say so instead of guessing from pixels.
                info.method = 'unreadable';
                add({ kind: 'chart', severity: 'low', text: 'canvas content could not be read (no chart.js instance found)', fg: '', bg: info.bg, ratio: null, required: null, note: 'not measured' }, canvas, state.provider);
                out.charts.push(info);
                continue;
            }
            info.method = 'chart.js instance (resolved options)';
            info.type = chart.config.type;
            const check = (what, color, required, onBg) => {
                if (typeof color !== 'string') return;
                const c = parseColor(color);
                if (!c) return;
                let w;
                if (onBg) { const b = parseColor(onBg); if (!b) return; const base = over(b, surface(state)[0]); const fg = over(c, base); w = { ratio: ratioOf(fg, base), fg: hex(fg), bg: hex(base) }; }
                else w = worst([c], state);
                info.checked.push({ what, color: w.fg, bg: w.bg, ratio: round2(w.ratio), required });
                if (w.ratio < required) add({ kind: 'chart', severity: severityFor(w.ratio, required), text: short(`${info.type} chart: ${what}`), fg: w.fg, bg: w.bg, ratio: round2(w.ratio), required }, canvas, state.provider);
            };
            try {
                const o = chart.options || {};
                const pl = o.plugins || {};
                if (pl.legend && pl.legend.display !== false && chart.legend && chart.legend.legendItems && chart.legend.legendItems.length) check('legend labels', pl.legend.labels && pl.legend.labels.color, 4.5);
                if (pl.title && pl.title.display) check('title', pl.title.color, 4.5);
                for (const [id, sc] of Object.entries(chart.scales || {})) {
                    const so = sc.options || {};
                    if (so.display === false) continue;
                    if (so.ticks && so.ticks.display !== false) check(`axis ${id} tick labels`, so.ticks.color, 4.5);
                    if (so.title && so.title.display) check(`axis ${id} title`, so.title.color, 4.5);
                }
                if (pl.tooltip && pl.tooltip.enabled !== false) {
                    check('tooltip title on tooltip background', pl.tooltip.titleColor, 4.5, pl.tooltip.backgroundColor);
                    check('tooltip text on tooltip background', pl.tooltip.bodyColor, 4.5, pl.tooltip.backgroundColor);
                }
                (chart.data.datasets || []).forEach((ds, i) => {
                    const meta = chart.getDatasetMeta ? chart.getDatasetMeta(i) : null;
                    if (meta && meta.hidden) return;
                    const line = (meta && meta.type) === 'line' || ds.type === 'line' || info.type === 'line';
                    const colors = [].concat(line ? ds.borderColor || [] : ds.backgroundColor || []).filter((c) => typeof c === 'string');
                    [...new Set(colors)].slice(0, 12).forEach((c) => check(`data colour ${c} (${short(ds.label || 'dataset ' + (i + 1), 24)})`, c, 3));
                });
                if (pl.datalabels && pl.datalabels.display !== false && typeof pl.datalabels.color === 'string') info.checked.push({ what: 'data labels', color: pl.datalabels.color, note: 'drawn on the data colours: not compared' });
            } catch (err) {
                info.error = String((err && err.message) || err);
            }
            out.charts.push(info);
        }
    }

    // ── 6. native controls ──────────────────────────────────────────────────
    if (controls) {
        const dark = theme === 'dark';
        const isLight = (c) => lum(c) > 0.5;
        const darkScheme = (v) => /dark/.test(v) && !/light/.test(v);
        for (const el of document.querySelectorAll('input[type=date], input[type=time], input[type=datetime-local], input[type=month], input[type=week], input[type=color], input[type=range], input[type=checkbox], input[type=radio], select')) {
            if (!inScope(el)) continue;
            const s = css(el);
            const r = el.getBoundingClientRect();
            const type = el.tagName === 'SELECT' ? 'select' : el.getAttribute('type');
            const shown = r.width >= 6 && r.height >= 6 && s.visibility === 'visible' && s.display !== 'none' && opacityOf(el) >= 0.05 && !geometry(el, [r]).hidden;
            const rec = { type, shown, colorScheme: s.colorScheme, accentColor: s.accentColor, appearance: s.appearance || s.webkitAppearance, color: s.color, background: s.backgroundColor, classes: classOf(el).slice(0, 120), label: short(el.getAttribute('aria-label') || (el.closest('label') ? el.closest('label').textContent : '') || el.name || el.id || '', 40), rect: docRect(r) };
            out.controls.push(rec);
            out.stats.controls++;
            if (!shown) continue;   // visually hidden behind a custom control
            const native = rec.appearance !== 'none';
            const schemeDark = darkScheme(s.colorScheme);
            const label = `${type}${rec.label ? ': ' + rec.label : ''}`;
            if (/^(date|time|datetime-local|month|week)$/.test(type)) {
                add({ kind: 'native-control', severity: 'medium', text: short(`native ${type} input still used (${label})`), fg: '', bg: '', ratio: null, required: null, note: `color-scheme ${s.colorScheme}; the app has its own calendar (DateInput)` }, el, null);
                continue;
            }
            if (type === 'select') {
                const surf = surface(bgState(el))[0];
                if (dark && isLight(surf)) add({ kind: 'native-control', severity: 'medium', text: short(`select is light on the dark theme (${label})`), fg: hex(parseColor(s.color) || [0, 0, 0]), bg: hex(surf), ratio: null, required: null, note: `color-scheme ${s.colorScheme}` }, el, null);
                else if (dark && !schemeDark) add({ kind: 'native-control', severity: 'low', text: 'select option list follows a light color-scheme on the dark theme', fg: '', bg: '', ratio: null, required: null, note: `color-scheme ${s.colorScheme}; on Android the list is a system dialog (${label})` }, el, null);
                continue;
            }
            if (native) {
                if (dark && !schemeDark) add({ kind: 'native-control', severity: 'medium', text: `native ${type} drawn for a light page on the dark theme`, fg: '', bg: hex(surface(bgState(el))[0]), ratio: null, required: null, note: `color-scheme ${s.colorScheme}, accent-color ${s.accentColor} (${label})` }, el, null);
                if (s.accentColor === 'auto') add({ kind: 'native-control', severity: 'medium', text: `native ${type} uses the browser's default blue accent`, fg: '', bg: '', ratio: null, required: null, note: `accent-color auto (${label})` }, el, null);
            } else {
                const f = fillRatio(el);
                const e = edgeRatio(el, f.outside);
                if (f.best < 1.3 && e < 1.3) add({ kind: 'native-control', severity: 'medium', text: `custom ${type} cannot be told from its surroundings`, fg: hex(f.inside[0]), bg: hex(f.outside[0]), ratio: round2(Math.max(f.best, e)), required: 1.3, note: label }, el, null);
            }
        }
        // Scrollable areas: their scrollbars follow color-scheme unless hidden.
        const rootScheme = css(document.documentElement).colorScheme;
        const scrollers = [document.documentElement, ...everything].filter((el) => {
            if (el === document.documentElement) return document.documentElement.scrollHeight > VH + 1;
            if (!inScope(el)) return false;
            const s = css(el);
            const y = /auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1;
            const x = /auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1;
            return (x || y) && el.clientHeight > 0;
        });
        for (const el of scrollers.slice(0, 40)) {
            const s = css(el);
            const sb = getComputedStyle(el, '::-webkit-scrollbar');
            const hidden = s.scrollbarWidth === 'none' || sb.display === 'none' || sb.width === '0px';
            out.controls.push({ type: 'scroll-area', shown: true, colorScheme: s.colorScheme, scrollbar: hidden ? 'hidden' : `shown (scrollbar-width ${s.scrollbarWidth}, scrollbar-color ${s.scrollbarColor})`, classes: classOf(el).slice(0, 120), label: el === document.documentElement ? 'page' : el.tagName.toLowerCase(), rect: docRect(el.getBoundingClientRect()) });
            if (theme === 'dark' && !hidden && !darkScheme(s.colorScheme) && s.scrollbarColor === 'auto') {
                add({ kind: 'native-control', severity: 'low', text: el === document.documentElement ? 'page scrollbar drawn for a light page on the dark theme' : 'scrollbar of a scroll area drawn for a light page on the dark theme', fg: '', bg: '', ratio: null, required: null, note: `color-scheme ${s.colorScheme}${darkScheme(rootScheme) ? '' : '; :root has no dark color-scheme'}` }, el, null);
            }
        }
        out.rootColorScheme = rootScheme;
    }

    // ── 7. layout ───────────────────────────────────────────────────────────
    if (layout) {
        const doc = document.documentElement;
        const culprits = (limit, container) => {
            const list = [];
            const right = container ? container.getBoundingClientRect().left + container.clientLeft + container.clientWidth : VW;
            for (const el of (container ? container.querySelectorAll('*') : everything)) {
                const r = el.getBoundingClientRect();
                if (r.width < 1 || r.height < 1 || r.right <= right + 1) continue;
                if ([...el.children].some((c) => c.getBoundingClientRect().right > right + 1)) continue;   // report the innermost
                if (css(el).position === 'fixed') continue;
                list.push(`${el.tagName.toLowerCase()}${classOf(el) ? '.' + classOf(el).split(' ').slice(0, 4).join('.') : ''} "${short(el.textContent, 30)}" +${Math.round(r.right - right)}px`);
                if (list.length >= limit) break;
            }
            return list;
        };
        if (doc.scrollWidth > VW + 1) {
            add({ kind: 'overflow', severity: 'high', text: `page scrolls sideways: content is ${doc.scrollWidth}px wide on a ${VW}px screen`, fg: '', bg: '', ratio: null, required: null, note: culprits(4).join(' | '), rect: [0, 0, doc.scrollWidth, 0] }, doc, null);
        }
        for (const el of everything) {
            const s = css(el);
            if (!/auto|scroll/.test(s.overflowX) || intendedScrollX(el)) continue;
            if (el.scrollWidth <= el.clientWidth + 1 || el.clientWidth < VW * 0.5) continue;
            if (s.display === 'none' || s.visibility !== 'visible') continue;
            add({ kind: 'overflow', severity: 'high', text: `screen scrolls sideways inside <${el.tagName.toLowerCase()}>: content ${el.scrollWidth}px in ${el.clientWidth}px`, fg: '', bg: '', ratio: null, required: null, note: culprits(4, el).join(' | ') }, el, null);
        }

        const overlapItems = [];
        for (const t of texts) {
            const { el, g, rects } = t;
            if (g.clipper && !g.purpose && !t.isField) {
                add({ kind: 'clipped', severity: 'medium', text: t.text, fg: '', bg: '', ratio: null, required: null, note: `cut off by ${Math.round(Math.max(g.clipX, 0))}px across, ${Math.round(Math.max(g.clipY, 0))}px down in <${g.clipper.tagName.toLowerCase()}${classOf(g.clipper) ? ' class="' + classOf(g.clipper).slice(0, 80) + '"' : ''}>` }, el, null);
            } else if (!g.clipper && !g.scrollX && !t.isField) {
                const beyond = Math.max(...rects.map((r) => Math.max(r.right - VW, -r.left)));
                if (beyond > 1) {
                    add({ kind: 'overflow', severity: 'medium', text: t.text, fg: '', bg: '', ratio: null, required: null, note: `text runs ${Math.round(beyond)}px off the screen` }, el, null);
                } else if (g.card) {
                    const c = g.card.r;
                    const across = g.card.scrollsX ? 0 : Math.max(...rects.map((r) => Math.max(r.right - c.right, c.left - r.left)));
                    const down = g.absolute || g.card.scrollsY ? 0 : Math.max(...rects.map((r) => Math.max(r.bottom - c.bottom, c.top - r.top)));
                    if (across > 2 || down > 2) add({ kind: 'overflow', severity: 'medium', text: t.text, fg: '', bg: '', ratio: null, required: null, note: `text runs outside its card by ${Math.round(Math.max(across, 0))}px across, ${Math.round(Math.max(down, 0))}px down (card: ${classOf(g.card.el).slice(0, 80)})` }, el, null);
                }
            }
            if (!t.isField && !(el instanceof SVGElement) && opacityOf(el) >= 0.1) for (const r of rects) {
                // Only what is painted can overlap: lines hidden on purpose (line-clamp, ellipsis) and rows
                // scrolled out of view inside a scrolling list are clipped to the box that hides them.
                let top = r.top, bottom = r.bottom, left = r.left, right = r.right, clippedAway = false;
                for (let p = el.parentElement, self = el; self && self !== document.body; self = p, p = p && p.parentElement) {
                    const s = getComputedStyle(self);
                    const clipsY = /hidden|clip|auto|scroll/.test(s.overflowY), clipsX = /hidden|clip|auto|scroll/.test(s.overflowX);
                    if (!clipsX && !clipsY) continue;
                    if (self === el && !g.purpose) continue; // the text's own box clipping it is the "clipped" finding above
                    const c = self.getBoundingClientRect();
                    if (clipsY) { top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom); }
                    if (clipsX) { left = Math.max(left, c.left); right = Math.min(right, c.right); }
                    if (bottom - top < 1 || right - left < 1) { clippedAway = true; break; }
                }
                if (clippedAway) continue;
                overlapItems.push({ t, r: top === r.top && bottom === r.bottom && left === r.left && right === r.right ? r : { top, bottom, left, right, width: right - left, height: bottom - top, x: left, y: top } });
            }
        }
        // Text over text: boxes of two text elements (neither inside the other) crossing by more than 2px both ways.
        overlapItems.sort((a, b) => a.r.top - b.r.top);
        const index = new Map(texts.map((t, i) => [t, i]));
        const seenPairs = new Set();
        let overlaps = 0;
        outer: for (let i = 0; i < overlapItems.length; i++) {
            const a = overlapItems[i];
            for (let j = i + 1; j < overlapItems.length; j++) {
                const b = overlapItems[j];
                if (b.r.top >= a.r.bottom - 2) break;
                if (a.t === b.t || a.t.g.layer !== b.t.g.layer) continue;
                const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
                const iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
                if (ix <= 2 || iy <= 2) continue;
                // Line boxes of neighbouring lines touch by a few pixels when the line height is tight: that is not text on text.
                if (iy < 0.3 * Math.min(a.r.height, b.r.height) || ix < 0.2 * Math.min(a.r.width, b.r.width, 40)) continue;
                if (a.t.el.contains(b.t.el) || b.t.el.contains(a.t.el)) continue;
                const key = index.get(a.t) + ':' + index.get(b.t);
                if (seenPairs.has(key)) continue;
                seenPairs.add(key);
                // One may simply be covered by the other's opaque surface (a menu over the page): not an overlap.
                const pa = bgState(a.t.el).provider, pb = bgState(b.t.el).provider;
                if ((pa && pa !== pb && !pa.contains(b.t.el) && css(pa).position !== 'static') || (pb && pa !== pb && !pb.contains(a.t.el) && css(pb).position !== 'static')) continue;
                add({ kind: 'overlap', severity: 'medium', text: `"${short(a.t.text, 34)}" over "${short(b.t.text, 34)}"`, fg: '', bg: '', ratio: null, required: null, note: `boxes cross by ${Math.round(ix)}×${Math.round(iy)}px; other element: ${b.t.el.tagName.toLowerCase()}.${classOf(b.t.el).slice(0, 60)}`, rect: docRect(a.r) }, a.t.el, null);
                if (++overlaps >= 25) break outer;
            }
        }
    }

    // ── 8. touch targets ────────────────────────────────────────────────────
    if (touch) {
        const pseudoBox = (el, r, which) => {
            const p = getComputedStyle(el, which);
            if (!p.content || p.content === 'none' || p.content === 'normal' || p.position !== 'absolute' || p.display === 'none' || p.pointerEvents === 'none') return null;
            const w = parseFloat(p.width), h = parseFloat(p.height), l = parseFloat(p.left), t = parseFloat(p.top);
            if (![w, h, l, t].every(Number.isFinite)) return null;
            const x = r.left + el.clientLeft + l, y = r.top + el.clientTop + t;
            return { left: x, top: y, right: x + w, bottom: y + h };
        };
        const sel = 'button, a, [role=button], [role=tab], input[type=checkbox], input[type=radio], input[type=range], select';
        for (const el of document.querySelectorAll(sel)) {
            if (!inScope(el)) continue;
            const s = css(el);
            const own = el.getBoundingClientRect();
            let r = own;
            const isCheck = el.tagName === 'INPUT';
            const label = isCheck ? el.closest('label') || (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null) : null;
            if (label) r = label.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) continue;
            if (!label && (s.visibility !== 'visible' || s.display === 'none' || opacityOf(el) < 0.05)) continue;
            if (s.pointerEvents === 'none' || isDisabled(el)) continue;
            const g = geometry(el, [r]);
            if (g.hidden || ((r.right <= 0 || r.left >= VW) && !g.scrollX)) continue;
            if (el.tagName === 'A' && s.display === 'inline' && el.parentElement && el.parentElement.textContent.trim().length > el.textContent.trim().length + 8) continue;   // a link inside a sentence
            let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
            for (const which of ['::before', '::after']) {
                const p = pseudoBox(el, own, which);
                if (p) box = { left: Math.min(box.left, p.left), top: Math.min(box.top, p.top), right: Math.max(box.right, p.right), bottom: Math.max(box.bottom, p.bottom) };
            }
            const w = box.right - box.left, h = box.bottom - box.top;
            out.stats.targets++;
            if (w >= 47.5 && h >= 47.5) continue;
            const smallest = Math.min(w, h);
            const icon = el.querySelector('svg');
            const name = el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent.trim() || (label ? label.textContent.trim() : '') || (icon ? (classOf(icon).match(/lucide-[a-z0-9-]+/) || ['icon'])[0] : '') || el.tagName.toLowerCase();
            add({ kind: 'touch-target', severity: smallest < 40 ? 'medium' : 'low', text: short(name, 50), fg: '', bg: '', ratio: null, required: 48, size: `${Math.round(w)}×${Math.round(h)}`, note: `${Math.round(w)}×${Math.round(h)} px`, rect: docRect(r) }, el, null);
        }
    }

    // ── 9. the screen itself ────────────────────────────────────────────────
    const bodyText = document.body.innerText || '';
    out.textLength = bodyText.trim().length;
    out.title = short((document.querySelector('h1, h2') || {}).textContent || '', 60);
    out.path = location.pathname + location.search;
    out.scrollHeight = document.documentElement.scrollHeight;
    if (!scopeNew && !scopeSelector) {
        const bad = bodyText.match(/\bNaN\b|\bundefined\b|\bInfinity\b|\[object Object\]/);
        if (bad) out.findings.push({ kind: 'error', severity: 'medium', text: `the screen shows "${bad[0]}"`, fg: '', bg: '', ratio: null, required: null, where: { tag: '', classes: '', inlineStyle: '', componentHint: short(bodyText.slice(Math.max(0, bad.index - 40), bad.index + 30), 80) }, rect: [0, 0, 0, 0], count: 1, samples: [] });
        for (const e of errorTexts) if (e && bodyText.includes(e)) out.findings.push({ kind: 'error', severity: 'high', text: `error screen shown: "${short(e, 50)}"`, fg: '', bg: '', ratio: null, required: null, where: { tag: '', classes: '', inlineStyle: '', componentHint: '' }, rect: [0, 0, 0, 0], count: 1, samples: [] });
    }
    out.findings.push(...bucket.values());
    return out;
}
