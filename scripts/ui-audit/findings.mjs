// Lists the findings of a UI audit run, filtered, one line each.
//   node scripts/ui-audit/findings.mjs --report release-evidence/ui-audit/after --route /calculator/sip [--theme dark|light] [--kind contrast] [--severity high,medium] [--summary]
import fs from 'node:fs';
import path from 'node:path';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const dir = arg('--report', 'release-evidence/ui-audit/after');
const j = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
const routes = (arg('--route', '') || '').split(',').filter(Boolean);
const sev = (arg('--severity', 'high,medium')).split(',');
const theme = arg('--theme', ''), kind = arg('--kind', '');
let f = j.findings.filter((x) => sev.includes(x.severity) && (!theme || x.theme === theme) && (!kind || x.kind === kind) && (!routes.length || routes.some((r) => (x.route || '').includes(r) || (x.screen || '').includes(r))));
if (process.argv.includes('--summary')) {
    const by = {};
    for (const x of f) { const k = x.route || x.screen; by[k] = by[k] || { high: 0, medium: 0 }; by[k][x.severity] += 1; }
    for (const [k, v] of Object.entries(by).sort((a, b) => (b[1].high * 100 + b[1].medium) - (a[1].high * 100 + a[1].medium))) console.log(String(v.high).padStart(4), String(v.medium).padStart(5), ' ', k);
    console.log(f.length, 'findings on', Object.keys(by).length, 'screens');
} else {
    const short = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' '); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
    for (const x of f) {
        const w = x.where || {};
        console.log([x.severity.toUpperCase().padEnd(6), (x.kind || '').padEnd(13), `${x.theme}/${x.state}${x.lang && x.lang !== 'en' ? '/' + x.lang : ''}${x.scale && x.scale !== 1 ? '/x' + x.scale : ''}`.padEnd(22), short(x.route || x.screen, 34).padEnd(34),
            x.ratio ? `${Number(x.ratio).toFixed(2)}<${x.required}` : '', x.fg ? `fg ${x.fg}` : '', x.bg ? `on ${x.bg}` : '', `"${short(x.text, 44)}"`, w.tag ? `<${w.tag}>` : '', short(w.classes, 90), short(w.inlineStyle, 60), w.componentHint ? `[${short(w.componentHint, 60)}]` : '', x.count > 1 ? `×${x.count}` : '', x.note ? `(${short(x.note, 80)})` : ''].filter(Boolean).join('  '));
    }
    console.log(f.length, 'findings');
}
