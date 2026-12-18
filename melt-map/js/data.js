// Loads the packed files made by tools/build_data.py and answers questions about them.
const get = async (u, kind) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return kind === 'json' ? r.json() : new Uint8Array(await r.arrayBuffer()); };
export const THR = [90, 95, 100];
export let core, land, N, C;
let prism, future, daymet, extra;
const days = new Map();
export async function load() {
  [core, land, prism, future, extra] = await Promise.all([get('data/core.json', 'json'), get('data/land.json', 'json'), get('data/prism.bin'), get('data/future.bin'), get('data/extra.bin')]);
  N = core.id.length; C = core.cells;
  core.find = core.name.map((v, i) => `${v} ${core.districts[core.d[i]]} ${core.counties[core.c[i]]}`.toLowerCase());
}
export const loadDaymet = async () => { daymet ||= await get('data/daymet.bin'); };
// q = { year, thr, src, scenario }; k 0 = hot days, 1 = longest streak
export function stat(i, q, k = 0) {
  const t = THR.indexOf(q.thr);
  if (q.year === 'future') return future[(((q.scenario === 'ssp370' ? 3 : 0) + t) * 5 + k) * N + i];
  const y = core.years.indexOf(q.year);
  if (q.src === 'daymet' && y < core.daymetYears.length) return daymet[((y * 3 + t) * 2 + k) * N + i];
  return prism[((y * 3 + t) * 2 + k) * C + core.cell[i]];
}
export const hot = (i, q) => stat(i, q, 0);
export const streak = (i, q) => stat(i, q, 1);
// PRISM only: hot spells (3+ hot days in a row), nights that stayed at 68F or warmer, warmest night
export const extras = (i, q) => { const y = core.years.indexOf(q.year), at = k => extra[(y * 5 + k) * C + core.cell[i]]; return { spells: at(THR.indexOf(q.thr)), nights: at(3), warmest: at(4) }; };
export const missingKids = c => core.c.reduce((n, v, i) => n + (v === c && core.kids[i] == null ? 1 : 0), 0);
export const futureRange = (i, q) => { const f = { ...q, year: 'future' }; return { lo: stat(i, f, 2), hi: stat(i, f, 3), base: stat(i, f, 4), mid: stat(i, f, 0) }; };
// Daily highs for one school year: t(day, cell) in whole degrees F, plus running hot-day counts.
export function daily(year) {
  if (!days.has(year)) days.set(year, get(`data/daily/${year}.bin`).then(raw => {
    const D = core.daily[year].days, w = new Uint16Array(C); core.cell.forEach(c => w[c]++);
    const mean = new Float32Array(D), cum = {};
    for (let d = 0; d < D; d++) { let s = 0; for (let c = 0; c < C; c++) s += (raw[d * C + c] - 60) * w[c]; mean[d] = s / N; }
    return { D, mean, w, t: (d, c) => raw[d * C + c] - 60,
      cum(thr) { if (cum[thr]) return cum[thr]; const o = new Uint8Array(D * C); for (let d = 0; d < D; d++) for (let c = 0; c < C; c++) o[d * C + c] = (d ? o[(d - 1) * C + c] : 0) + (raw[d * C + c] - 60 >= thr ? 1 : 0); return cum[thr] = o; } };
  }).catch(e => { days.delete(year); throw e; }));
  return days.get(year);
}
export const dateOf = (year, d) => new Date(Date.UTC(+year.slice(0, 4), 7, 1 + d));
export const fmtDate = (dt, o = { month: 'short', day: 'numeric', year: 'numeric' }) => dt.toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
export function search(text, n = 8) {
  const w = text.toLowerCase().trim().split(/\s+/).filter(Boolean); if (!w.length) return [];
  const out = [];
  for (let i = 0; i < N; i++) if (w.every(v => core.find[i].includes(v))) {
    const nm = core.name[i].toLowerCase(); out.push([nm.startsWith(w.join(' ')) ? 0 : w.every(v => nm.includes(v)) ? 1 : 2, i]);
  }
  return out.sort((a, b) => a[0] - b[0] || core.name[a[1]].localeCompare(core.name[b[1]])).slice(0, n).map(v => v[1]);
}
