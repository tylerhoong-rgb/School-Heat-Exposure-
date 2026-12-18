// A make-believe schoolyard. Shadows move with the sun, so shade that works at 9 am can miss everyone at 3 pm.
import { popSVG } from './pop.js';
import { earn } from './jar.js';
import { blip } from './sound.js';
const $ = s => document.querySelector(s), W = 10, H = 5, S = 100, BUDGET = 20;
const KIDS = [[2, 1], [3, 1], [2, 2], [3, 2], [6, 1], [8, 2], [5, 3], [6, 3], [1, 4], [8, 4]];
const TOOLS = { tree: ['Tree', 2, 'Its shadow moves all day'], sail: ['Shade sail', 5, 'Covers 4 squares'], tap: ['Water station', 3, 'Cools the squares around it'], grass: ['Grass', 1, 'Cooler ground, no shade'] };
const TIMES = { am: ['9 in the morning', -1], noon: ['Noon', 0], pm: ['3 in the afternoon', 1] };
const ART = {
  tree: '<ellipse cx="50" cy="88" rx="30" ry="8" fill="#0B1F5C" opacity=".2"/><path d="M44 58h12v30H44z" fill="#A66A2C"/><path d="M50 4c18 0 27 12 25 24 15 4 17 28-2 33-8 8-38 8-46 0C8 56 10 32 25 28 23 16 32 4 50 4Z" fill="#1E8A4C"/><path d="M45 9c13-2 21 8 19 18 11 4 11 19-1 23-10 4-27 3-33-2-12-5-10-20 1-23-1-9 5-15 14-16Z" fill="#37B468"/>',
  sail: '<path d="M14 92V30M186 92V30" stroke="#0B1F5C" stroke-width="7" stroke-linecap="round"/><path d="M8 22Q100 60 192 22L176 118Q100 92 24 118Z" fill="#FF3D8B"/><path d="M8 22Q100 60 100 60V105Q60 104 24 118Z" fill="#FF77AE"/>',
  tap: '<ellipse cx="50" cy="86" rx="28" ry="8" fill="#0B1F5C" opacity=".2"/><path d="M38 44h24l-4 42H42z" fill="#0B57C9"/><path d="M28 34h44v12H28z" fill="#fff"/><path d="M50 34C50 18 66 16 68 30" stroke="#35C3F2" stroke-width="6" fill="none" stroke-linecap="round"/>',
  grass: '<rect x="3" y="3" width="94" height="94" rx="14" fill="#6CC24A"/><path d="M24 40l5-14 5 14M62 34l5-14 5 14M42 74l5-14 5 14M74 78l4-12 4 12" stroke="#3E9A2C" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' };
let items = [], tool = 'tree', time = 'am', cam = false;
const has = (a, x, y) => a.some(p => p[0] === x && p[1] === y), spent = () => items.reduce((s, i) => s + TOOLS[i.t][1], 0);
function shade(t) { const s = TIMES[t][1], o = []; for (const { t: k, x, y } of items) if (k === 'tree') o.push(...(s ? [[x + s, y], [x + 2 * s, y]] : [[x, y], [x, y - 1]])); else if (k === 'sail') for (const a of [0, 1]) for (const b of [0, 1]) o.push([x + a + s, y + b]); return o.filter(p => p[0] >= 0 && p[0] < W && p[1] >= 0 && p[1] < H); }
function feel(x, y, sh) { if (has(sh, x, y)) return 0; if (items.some(i => i.t === 'tap' && Math.max(Math.abs(i.x - x), Math.abs(i.y - y)) === 1)) return 0; return items.some(i => i.t === 'grass' && i.x === x && i.y === y) ? 1 : 2; }
const taken = (x, y) => items.find(i => i.t === 'sail' ? x >= i.x && x <= i.x + 1 && y >= i.y && y <= i.y + 1 : i.x === x && i.y === y);
function place(x, y) {
  const old = taken(x, y); if (old) { items = items.filter(i => i !== old); blip('drip'); return draw(); }
  if (tool === 'sail') { x = Math.min(x, W - 2); y = Math.min(y, H - 2); if ([[0, 0], [1, 0], [0, 1], [1, 1]].some(([a, b]) => { const i = taken(x + a, y + b); return i && i.t !== 'grass'; })) return say('Something is already there. Tap it to take it away.'); }
  else if (tool !== 'grass' && has(KIDS, x, y)) return say('Someone is standing there! Try the square next to them.');
  if (spent() + TOOLS[tool][1] > BUDGET) return say('You are out of coins. Tap something in the yard to get its coins back.');
  items.push({ t: tool, x, y }); blip('pop'); draw(); if (KIDS.every(k => feel(...k, shade(time)) === 0)) earn('yard');
}
let msg = ''; const say = m => { msg = m; draw(); };
const tile = (x, y) => { const b = document.querySelector(`#yard [data-x="${x}"][data-y="${y}"]`); b?.focus({ preventScroll: true }); };
export function draw() {
  const at = document.activeElement?.dataset, sh = shade(time), left = BUDGET - spent(), f = KIDS.map(k => feel(...k, sh)), ok = f.filter(v => v === 0).length, all = Object.keys(TIMES).map(t => KIDS.filter(k => feel(...k, shade(t)) === 0).length);
  const sq = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) sq.push([x, y]);
  const sun = { am: 890, noon: 500, pm: 110 }[time], g = (i, s) => `<g transform="translate(${i.x * S} ${100 + i.y * S})" pointer-events="none">${s}</g>`, C = ['#A3CDFF', '#FFD257', '#E5303F'];
  $('#yard').innerHTML = `<div class="y-head"><h2>Cool the yard</h2><p>These 10 kids are melting! Spend ${BUDGET} coins to cool them down. Watch out: shadows move when the sun does.</p></div>
  <div class="y-wrap"><div><div class="lotwrap"><svg class="lot" viewBox="0 0 1000 600" role="group" aria-label="Schoolyard, 10 squares wide and 5 deep">
  <rect width="1000" height="100" fill="#8FDDF0"/><circle cx="${sun}" cy="46" r="32" fill="#FFCB3D" stroke="#fff" stroke-width="6"/><path d="M300 100V34H440V14H560V34H700V100Z" fill="#E5303F"/><path d="M300 34H700V46H300Z" fill="#AD1230"/><path d="M478 58H522V100H478Z" fill="#0B1F5C"/>${[330, 390, 575, 635].map(x => `<rect x="${x}" y="58" width="36" height="24" rx="4" fill="#CFEAFF"/>`).join('')}
  ${cam ? sq.map(([x, y]) => `<rect x="${x * S}" y="${100 + y * S}" width="100" height="100" fill="${C[feel(x, y, sh)]}"/>`).join('') : `<g stroke="#fff" stroke-opacity=".5" stroke-width="5" fill="none"><rect x="420" y="130" width="540" height="260" rx="8"/><path d="M690 130V390"/><circle cx="690" cy="260" r="52"/><circle cx="170" cy="440" r="90"/></g>`}
  ${items.filter(i => i.t === 'grass').map(i => g(i, cam ? '' : ART.grass)).join('')}${cam ? '' : sh.map(([x, y]) => `<rect x="${x * S + 2}" y="${102 + y * S}" width="96" height="96" rx="34" fill="#0B1F5C" opacity=".42"/>`).join('')}
  ${cam ? '' : items.filter(i => i.t === 'tap').map(i => `<circle cx="${i.x * S + 50}" cy="${150 + i.y * S}" r="148" fill="#8FDDF0" opacity=".3"/>`).join('')}
  ${[...items.filter(i => i.t === 'tree' || i.t === 'tap').map(i => [i.y, g(i, ART[i.t])]), ...KIDS.map((k, n) => [k[1], `<g transform="translate(${k[0] * S + 26} ${102 + k[1] * S}) scale(.47)" pointer-events="none">${popSVG(0, { m: [.02, .38, .8][f[n]], color: ['#8FDDF0', '#FFCB3D', '#FF8E2E'][f[n]], dark: ['#3FA5C4', '#E39A10', '#D7600B'][f[n]] }).replace('<svg ', '<svg width="108" height="204" ')}</g>`])].sort((a, b) => a[0] - b[0]).map(v => v[1]).join('')}
  ${items.filter(i => i.t === 'sail').map(i => g(i, `<g opacity="${cam ? .35 : .72}" transform="translate(0 20) scale(1 1.3)">${ART.sail}</g>`)).join('')}
  ${sq.map(([x, y]) => { const t = taken(x, y); return `<rect class="tile" tabindex="${x + y ? -1 : 0}" role="button" data-x="${x}" data-y="${y}" x="${x * S}" y="${100 + y * S}" width="100" height="100" aria-label="Row ${y + 1}, square ${x + 1}${t ? ', ' + TOOLS[t.t][0] : ''}${has(KIDS, x, y) ? ', a kid is here' : ''}"/>`; }).join('')}</svg></div>
  <div class="y-bar"><div class="seg" role="group" aria-label="Time of day">${Object.entries(TIMES).map(([k, v]) => `<button data-time="${k}" aria-pressed="${k === time}">${v[0]}</button>`).join('')}</div><div class="seg"><button data-cam aria-pressed="${cam}">Heat camera</button></div></div></div>
  <div class="tools"><div class="score">${ok} of 10 cool</div><p aria-live="polite">${msg || (ok === 10 ? (all.every(v => v === 10) ? 'All day long! You are a shade genius.' : 'Everyone is cool! Now try another time of day.') : `Cool kids: ${all[0]} at 9, ${all[1]} at noon, ${all[2]} at 3.`)}</p><b>${left} coins left</b>
  ${Object.entries(TOOLS).map(([k, v]) => `<button data-tool="${k}" aria-pressed="${k === tool}"><svg viewBox="${k === 'sail' ? '0 0 200 130' : '0 0 100 100'}" aria-hidden="true">${ART[k]}</svg><span>${v[0]}, ${v[1]} ${v[1] === 1 ? 'coin' : 'coins'}<small>${v[2]}</small></span></button>`).join('')}<button class="link" data-clear style="background:none;min-height:44px;padding:0">Start over</button></div></div>
  <p style="margin-top:22px;max-width:60ch">This yard is pretend, but the idea is real. On a hot day, play in the shade, drink water often, and tell a grown-up right away if you feel dizzy or sick.</p>`;
  msg = ''; if (at?.x) tile(at.x, at.y); else for (const k of ['tool', 'time', 'cam', 'clear']) if (at && k in at) document.querySelector(`#yard [data-${k}${at[k] ? `="${at[k]}"` : ''}]`)?.focus({ preventScroll: true });
}
$('#yard').addEventListener('click', e => { const b = e.target.closest('[data-x],[data-tool],[data-time],[data-cam],[data-clear]'); if (!b) return; const d = b.dataset; if (d.x) return place(+d.x, +d.y); if (d.tool) tool = d.tool; else if (d.time) time = d.time; else if ('cam' in d) cam = !cam; else items = []; draw(); if (KIDS.every(k => feel(...k, shade(time)) === 0)) earn('yard'); });
$('#yard').addEventListener('keydown', e => { const d = e.target.dataset; if (!d?.x) return; const m = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key]; if (m) { e.preventDefault(); tile(+d.x + m[0], +d.y + m[1]); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); place(+d.x, +d.y); } });
