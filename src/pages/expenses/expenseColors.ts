// Colour helpers shared by the expense, credit-card and business screens.
//
// Category, card and business colours are identity colours that come from data
// (src/types/expense.ts, custom categories, the user's own picks). They stay as fills,
// dots and bars; these helpers give the text or icon colour that passes WCAG AA with
// them, measured, in either theme. No colour literals here: the inks are the theme's own.

import { expenseTheme } from '../../theme/expenseTheme';

const WHITE = expenseTheme.light.onAccent;
const INK = expenseTheme.dark.onAccent;

type RGB = [number, number, number];

function parse(color: string): RGB | null {
  const m = /^#([0-9a-f]{3,8})$/i.exec(color.trim());
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map((ch) => ch + ch).join('');
    if (h.length < 6) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const r = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(color.trim());
  return r ? [Number(r[1]), Number(r[2]), Number(r[3])] : null;
}

function toHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function luminance([r, g, b]: RGB): number {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function ratio(a: RGB, b: RGB): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** WCAG contrast ratio of two colours (1 when either cannot be read). */
export function contrastRatio(a: string, b: string): number {
  const pa = parse(a), pb = parse(b);
  return pa && pb ? ratio(pa, pb) : 1;
}

const cache = new Map<string, string>();

/**
 * `color` as text or an icon on `surface`: returned unchanged when it already has `min`
 * contrast, otherwise moved towards the surface's opposite (darker on a light surface,
 * lighter on a dark one) just far enough to pass. `tint` is the opacity of a chip tint of
 * the same colour lying between the text and the surface (`${color}15` is 0.08).
 */
export function readableOn(color: string, surface: string, min = 4.5, tint = 0): string {
  const key = `${color}|${surface}|${min}|${tint}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = parse(color), s = parse(surface);
  if (!c || !s) return color;
  const bg = tint > 0 ? mix(s, c, tint) : s;
  const target: RGB = luminance(bg) > 0.4 ? [0, 0, 0] : [255, 255, 255];
  let out = c;
  for (let i = 0; i <= 20 && ratio(out, bg) < min; i++) out = mix(c, target, i / 20);
  const hex = ratio(c, bg) >= min ? color : toHex(out);
  cache.set(key, hex);
  return hex;
}

/**
 * A solid fill with text on it: keeps `color` when white or the dark ink passes 4.5:1 on
 * it, otherwise darkens the fill a little until white does. Returns both colours.
 */
export function fillPair(color: string): { bg: string; fg: string } {
  const key = `pair|${color}`;
  const hit = cache.get(key);
  if (hit) { const [bg, fg] = hit.split('|'); return { bg, fg }; }
  const c = parse(color);
  if (!c) return { bg: color, fg: WHITE };
  const white = parse(WHITE) as RGB, ink = parse(INK) as RGB;
  let bg = color, fg = WHITE;
  if (ratio(c, white) >= 4.5) fg = WHITE;
  else if (ratio(c, ink) >= 4.5) fg = INK;
  else {
    let d = c;
    for (let i = 1; i <= 20 && ratio(d, white) < 4.5; i++) d = mix(c, [0, 0, 0], i / 20);
    bg = toHex(d);
  }
  cache.set(key, `${bg}|${fg}`);
  return { bg, fg };
}

/**
 * `color` as a button or chip fill that carries the theme's on-accent text (`ink`: white in
 * the light theme, the dark ink in the dark theme): unchanged when the ink already passes
 * 4.5:1, otherwise darkened (white ink) or lightened (dark ink) just far enough.
 */
export function accentFill(color: string, ink: string): string {
  const key = `fill|${color}|${ink}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = parse(color), k = parse(ink);
  if (!c || !k) return color;
  const target: RGB = luminance(k) > 0.4 ? [0, 0, 0] : [255, 255, 255];
  let out = c;
  for (let i = 0; i <= 20 && ratio(out, k) < 4.5; i++) out = mix(c, target, i / 20);
  const hex = ratio(c, k) >= 4.5 ? color : toHex(out);
  cache.set(key, hex);
  return hex;
}

/** Text or icon colour for content sitting on `color` when the fill itself cannot change. */
export function onFill(color: string): string {
  return contrastRatio(color, WHITE) >= contrastRatio(color, INK) ? WHITE : INK;
}
