import * as D from './data.js';
import { MapView } from './map.js';
import { LEVELS, TEMPS, levelOf, tempOf, meltOf, popSVG } from './pop.js';
import { STICKS, earn, showJar } from './jar.js';
import { toggle, blip } from './sound.js';
import { startGame } from './game.js';
import { draw as drawYard } from './yard.js';
import { showGrown } from './grown.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, dash = y => y === 'future' ? '2035–55' : y.replace('-', '–'), small = matchMedia('(max-width:860px)');
export const S = { year: '2025-26', thr: 95, src: 'prism', scenario: 'ssp245', page: 'map', sel: -1, rival: -1, county: null, day: 0, playing: null, comparing: false };
export const q = (o = {}) => ({ year: S.year, thr: S.thr, src: S.src, scenario: S.scenario, ...o });
let map, mv, seen = new Set(), token = 0;
const county = i => D.core.counties[D.core.c[i]];

// ---------- map coloring
function cellsFrom(v) { const s = new Float32Array(D.C), n = new Uint16Array(D.C); D.core.cell.forEach((c, i) => { s[c] += v[i]; n[c]++; }); return s.map((x, c) => x / n[c]); }
function countyMeans(v) { const s = {}, n = {}; for (let i = 0; i < D.N; i++) { const c = county(i); s[c] = (s[c] || 0) + v[i]; n[c] = (n[c] || 0) + 1; } for (const c in s) s[c] /= n[c]; return s; }
export function recolor(ms = 600) {
  if (S.page === 'movie') return paintDay(0);
  const v = new Float32Array(D.N), k = q(); for (let i = 0; i < D.N; i++) v[i] = D.hot(i, k);
  $('#proj').hidden = S.year !== 'future'; $('#proj').textContent = `Planning projection for 2035–36 to 2054–55, ${scenarioName()}. Middle of three climate models.`;
  map.setScale('days'); map.countyVals = countyMeans(v); map.setDays(v); map.setCells(cellsFrom(v), ms);
}
function setYear(y, o = {}) { S.year = y; if (!o.keep) stop(); if (y === 'future') earn('future'); $$('#years button').forEach(b => { const on = b.dataset.y === y; b.setAttribute('aria-pressed', on); if (on) b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }); recolor(); card(); hash(); }
function stop() { clearInterval(S.playing); S.playing = null; $('#play').textContent = 'Play'; $('#play').setAttribute('aria-label', 'Play all the years'); }
function playYears() { if (S.playing) return stop(); const ys = [...D.core.years.filter(y => !D.core.partial[y]), 'future']; let i = S.year === 'future' ? -1 : ys.indexOf(S.year); if (i >= ys.length - 2) i = -1; const tick = () => { if (++i >= ys.length) return stop(); blip('drip'); setYear(ys[i], { keep: true }); }; $('#play').textContent = 'Stop'; $('#play').setAttribute('aria-label', 'Stop'); S.playing = setInterval(tick, 1500); tick(); }
export async function setOption(k, v) { if (k === 'src' && v === 'daymet') await D.loadDaymet(); S[k] = v; if (k === 'thr') $$('#thr input').forEach(r => r.checked = +r.value === v); recolor(); card(); }

// ---------- selecting things
export function choose(i, o = {}) {
  if (S.comparing && S.sel >= 0 && i !== S.sel) { S.rival = i; S.comparing = false; earn('compare'); }
  else { S.sel = i; S.rival = -1; S.comparing = false; }
  S.county = null; map.sel = S.sel; map.rival = S.rival; map.bob = performance.now() + 900; blip('pop'); note(i); openCard();
  if (S.rival >= 0) { const b = [S.sel, S.rival], x = b.map(j => D.core.x[j]), y = b.map(j => D.core.y[j]); map.toBox([Math.min(...x) - 8, Math.min(...y) - 12, Math.max(...x) + 8, Math.max(...y) + 8]); } else if (o.fly !== false) map.toSchool(i);
  map.paint(); hash();
}
function note(i) { const h = D.hot(i, q()); if (S.page === 'map' && h === 0) earn('frozen'); if (S.page === 'map' && h >= 90) earn('puddle'); seeCounty(county(i)); }
function seeCounty(c) { seen.add(c); if (seen.size >= 5) earn('counties'); }
function chooseCounty(c) { S.county = c; S.sel = S.rival = map.sel = map.rival = -1; S.comparing = false; blip('pop'); seeCounty(c); openCard(); map.toCounty(c); hash(); }
function openCard() { document.body.classList.add('carded'); $('#card').hidden = false; $('#card').scrollTop = 0; pads(); card(); }
function closeCard() { S.sel = S.rival = map.sel = map.rival = -1; S.county = null; S.comparing = false; $('#card').hidden = true; document.body.classList.remove('carded'); pads(); map.reset(); hash(); }
function pads() { const c = !$('#card').hidden, movie = S.page === 'movie'; map.pad = small.matches ? [c ? 60 : movie ? 84 : 262, 14, c ? innerHeight * .56 + 70 : movie ? 320 : 236, 14] : [124, c ? 436 : 90, movie ? 240 : 108, movie || (c && innerWidth <= 1240) ? 40 : 396];
  const on = $('#years [aria-pressed=true]'); if (on) $('#years').scrollLeft = on.offsetLeft - $('#years').clientWidth / 2; }

// ---------- the card
function card() {
  const el = $('#card'); if (el.hidden) return; const top = el.scrollTop;
  el.innerHTML = '<button class="x" aria-label="Close">X</button>' + (S.county ? countyCard() : S.rival >= 0 ? versus() : school(S.sel)); el.scrollTop = top;
  el.querySelector('.x').onclick = closeCard; el.querySelectorAll('[data-y]').forEach(b => b.onclick = () => S.page === 'movie' ? startMovie(b.dataset.y) : setYear(b.dataset.y)); el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => choose(+b.dataset.s));
  el.querySelector('#cmp')?.addEventListener('click', () => { S.comparing = true; card(); setTimeout(() => $('#find2')?.focus(), 0); }); if ($('#find2')) combo($('#find2'), $('#find2-list'), i => choose(i)); el.querySelector('#solo')?.addEventListener('click', () => choose(S.sel)); el.querySelector('#toCounty')?.addEventListener('click', () => chooseCounty(county(S.sel)));
  el.querySelector('#copy')?.addEventListener('click', async e => { try { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Link copied'; } catch { prompt('Copy this link:', location.href); } });
  if (!S.county && S.sel >= 0 && S.rival < 0 && S.year !== 'future') calendar();
}
const yearsDone = () => D.core.years;
function bars(list) {   // one bar per school year; with two schools, pink and navy side by side
  const ys = yearsDone(), v = list.map(i => ys.map(y => D.hot(i, q({ year: y })))), mx = Math.max(5, ...v.flat()), top = v.length === 1 ? v[0].indexOf(Math.max(...v[0])) : -1;
  return `<div class="bars">${ys.map((y, k) => `<button data-y="${y}" class="${k === top ? 'max' : ''}" aria-pressed="${y === S.year}" aria-label="${dash(y)}: ${v.map((a, j) => `${list.length > 1 ? esc(D.core.name[list[j]]) + ' ' : ''}${plural(a[k], 'hot day')}`).join(', ')}" title="${dash(y)}: ${v.map(a => a[k]).join(' and ')}">${v.length === 1 ? `<em>${v[0][k]}</em><i style="height:${v[0][k] / mx * 76}px;--c:${LEVELS[levelOf(v[0][k])].color}"></i>` : `<div class="pair">${v.map((a, j) => `<i style="height:${Math.max(3, a[k] / mx * 100)}%;--c:${j ? '#0B1F5C' : '#FF3D8B'}"></i>`).join('')}</div>`}<span>’${y.slice(5)}</span></button>`).join('')}</div><p class="note">Each bar is a school year, named by the year it ended. ${D.core.partial['2026-27'] ? '’27 is still going, so it only counts days up to December 16, 2026.' : ''}</p>`;
}
function rank(i) { const k = q(), h = D.hot(i, k); let less = 0; for (let j = 0; j < D.N; j++) if (D.hot(j, k) < h) less++; return Math.round(less / D.N * 100); }
function sayDays(h) { const t = S.thr; if (h === 0) return S.year === 'future' ? `The computer models expect about zero ${t}° days here.` : `Not one day reached ${t}°. Frozen solid!`; if (h < 7) return `Only ${h === 1 ? 'one day' : h + ' days'} reached ${t}°.`.replace('reached', S.year === 'future' ? 'a year might reach' : 'reached'); const w = Math.round(h / 7); return `Put those hot days in a row and they’d last about ${w === 1 ? 'a week' : w + ' weeks'}.`; }
const title = i => { const n = D.core.name[i]; return `<h2 class="${n.length > 24 ? 'long' : ''}">${esc(n)}</h2>`; };
function when() { return S.year === 'future' ? 'hot days a year, maybe, in 2035–2055' : `hot days in ${dash(S.year)}${D.core.partial[S.year] ? ' so far' : ''}`; }
function school(i) {
  const h = D.hot(i, q()), r = rank(i), k = D.core.kids[i], fut = S.year === 'future', sea = D.core.sea[i], f = D.futureRange(i, q());
  const mx = Math.max(10, f.hi, f.base) * 1.12, pc = v => Math.min(97, Math.max(3, v / mx * 100));
  return `<div class="c-top">${popSVG(h)}<div>${title(i)}<p class="meta">${esc(county(i))} County${k ? `<br>${k.toLocaleString()} kids` : ''}</p></div></div><strong class="big">${h}</strong><span>${h === 1 ? when().replace('days', 'day') : when()}</span><p class="say">${sayDays(h)} ${r >= 50 ? `It’s meltier than ${r} out of every 100 schools in the state.` : r > 0 ? `About ${100 - r} out of every 100 schools are just as melty or meltier.` : ''}</p>
  <dl class="facts"><div><dt>longest hot streak, in days</dt><dd>${D.streak(i, q())}</dd></div>${fut ? `<div><dt>a year lately</dt><dd>${f.base}</dd></div>` : `<div><dt id="peak-when">hottest day</dt><dd id="peak">…</dd></div>`}<div><dt>to the ocean or a bay</dt><dd>${sea < 1 ? 'Under 1' : sea} mi</dd></div>${fut ? '' : nights(i)}</dl>
  <h3>Every year since 2014</h3>${bars([i])}${fut ? '' : `<h3>The school year, one square a day</h3><canvas id="cal" role="img" aria-label="Calendar of daily high temperatures"></canvas><div class="mons"><span>Aug</span><span>Oct</span><span>Dec</span><span>Feb</span><span>Apr</span><span>Jun</span></div><p id="cal-say">Touch a square to see that day.</p>`}
  <h3>What about the future?</h3><div class="range" role="img" aria-label="Lately ${f.base} hot days a year. Computer models say ${f.lo} to ${f.hi} in 2035 to 2055."><div class="bar"></div><div class="sp" style="left:${pc(f.lo)}%;width:${Math.max(3, pc(f.hi) - pc(f.lo))}%"></div><i style="left:${pc(f.base)}%"></i><span style="left:${Math.min(86, Math.max(14, pc(f.base)))}%;top:0">lately: ${f.base}</span><span style="left:${Math.min(78, Math.max(24, (pc(f.lo) + pc(f.hi)) / 2))}%;top:50px">2035–55: ${f.lo === f.hi ? f.lo : `${f.lo} to ${f.hi}`}</span></div><p class="note"><b>Planning projection, 2035–36 to 2054–55, ${scenarioName()}.</b> The orange bar is the range across three climate models. “Lately” is the average for 2015–16 to 2024–25. It’s a careful guess, not a promise.</p>
  ${S.comparing ? `<h3>Compare with…</h3><div class="combo"><input id="find2" type="text" role="combobox" aria-expanded="false" aria-controls="find2-list" aria-autocomplete="list" autocomplete="off" placeholder="Type another school, or tap one" aria-label="Type another school"><ul id="find2-list" role="listbox" hidden></ul></div>` : ''}
  <div class="row">${S.comparing ? '' : '<button class="chip" id="cmp">Compare with another school</button>'}<button class="chip alt" id="toCounty">See all of ${esc(county(i))} County</button><button class="chip alt" id="copy">Copy link</button></div><p class="note">This counts outdoor air from August to June, weekends too. It can’t tell how hot it was inside a classroom.</p>`;
}
function nights(i) { const x = D.extras(i, q()), dm = S.src === 'daymet' && D.core.daymetYears.includes(S.year); return `${dm ? '' : `<div><dt>hot spells, 3 or more hot days in a row</dt><dd>${x.spells}</dd></div>`}<div><dt>warm nights that never got below 68°</dt><dd>${x.nights}</dd></div><div><dt>warmest night’s low</dt><dd>${x.warmest}°</dd></div>`; }
export const scenarioName = () => S.scenario === 'ssp370' ? 'high emissions (SSP3-7.0)' : 'medium emissions (SSP2-4.5)';
function versus() {
  const a = S.sel, b = S.rival, v = [a, b].map(i => D.hot(i, q())), d = Math.abs(v[0] - v[1]), w = v[0] > v[1] ? a : b;
  return `<div class="vs">${[a, b].map((i, k) => `<div>${popSVG(v[k])}${title(i)}<strong class="big">${v[k]}</strong><span>hot days</span><p class="meta">${esc(county(i))} County<br>${D.core.sea[i] < 1 ? 'Under 1 mile' : plural(D.core.sea[i], 'mile')} to salt water</p></div>`).join('')}</div><p class="say">${d ? `${esc(D.core.name[w])} ${S.year === 'future' ? 'may have' : 'had'} ${plural(d, 'more hot day')} in ${dash(S.year)}.` : 'It’s a tie!'}</p><h3>Every year since 2014</h3>${bars([a, b])}<div class="row"><button class="chip" id="solo">Back to one school</button><button class="chip alt" id="copy">Copy link</button></div>`;
}
function countyCard() {
  const c = S.county, L = D.core.id.map((_, i) => i).filter(i => county(i) === c), k = q(), h = i => D.hot(i, k), avg = L.reduce((s, i) => s + h(i), 0) / L.length; L.sort((a, b) => h(b) - h(a) || D.core.name[a].localeCompare(D.core.name[b]));
  const li = a => `<ul class="list">${a.map(i => `<li><button data-s="${i}">${popSVG(h(i), { face: false })}<span>${esc(D.core.name[i])}</span><b>${h(i)}</b></button></li>`).join('')}</ul>`, two = L.length > 8;
  return `<div class="c-top">${popSVG(Math.round(avg))}<div><h2>${esc(c)} County</h2><p class="meta">${plural(L.length, 'elementary school')}</p></div></div><strong class="big">${avg < 10 ? +avg.toFixed(1) : Math.round(avg)}</strong><span>${when()}, on average</span><h3>${two ? 'Meltiest schools' : 'Schools here'}</h3>${li(two ? L.slice(0, 5) : L)}${two ? `<h3>Coolest schools</h3>${li(L.slice(-5).reverse())}` : ''}<div class="row"><button class="chip alt" id="copy">Copy link</button></div>`;
}
async function calendar() {
  const i = S.sel, y = S.year, me = ++token; let d; try { d = await D.daily(y); } catch { if (me === token && $('#cal-say')) $('#cal-say').textContent = 'The daily temperatures didn’t load. Check your internet and open this school again.'; return; } if (me !== token || !$('#cal')) return;
  const c = D.core.cell[i], el = $('#cal'), g = el.getContext('2d'), off = D.dateOf(y, 0).getUTCDay(), wk = 48, W = el.clientWidth, H = el.clientHeight, r = devicePixelRatio || 1, sw = W / wk, sh = H / 7; el.width = W * r; el.height = H * r; g.scale(r, r);
  let hi = 0; for (let t = 1; t < d.D; t++) if (d.t(t, c) > d.t(hi, c)) hi = t; $('#peak').textContent = d.t(hi, c) + '°'; $('#peak-when').textContent = 'hottest day, ' + D.fmtDate(D.dateOf(y, hi), { month: 'short', day: 'numeric' });
  const paint = on => { g.clearRect(0, 0, W, H); for (let t = 0; t < d.D; t++) { const p = t + off; g.fillStyle = TEMPS[tempOf(d.t(t, c))].color; g.fillRect((p / 7 | 0) * sw, p % 7 * sh, sw - 1, sh - 1); if (t === on) { g.strokeStyle = '#0B1F5C'; g.lineWidth = 2.5; g.strokeRect((p / 7 | 0) * sw - 1, p % 7 * sh - 1, sw + 1, sh + 1); } } }; paint(-1);
  el.onpointermove = el.onpointerdown = e => { const b = el.getBoundingClientRect(), t = Math.floor((e.clientX - b.left) / sw) * 7 + Math.min(6, Math.floor((e.clientY - b.top) / sh)) - off; if (t < 0 || t >= d.D) return; paint(t); $('#cal-say').textContent = `${D.fmtDate(D.dateOf(y, t), { weekday: 'long', month: 'long', day: 'numeric' })}: ${d.t(t, c)}°`; };
}

// ---------- day by day
async function startMovie(y = S.year) {
  stopMovie(); if (y === 'future') y = '2025-26'; S.year = y; $('#mv-date').textContent = 'Loading the weather…'; $('#mv-say').textContent = '';
  let d; try { d = await D.daily(y); } catch { $('#mv-date').textContent = 'The weather didn’t load'; $('#mv-say').textContent = 'Check your internet, then pick a year to try again.'; return; } if (S.page !== 'movie' || S.year !== y) return;
  mv = d; mv.c = d.cum(S.thr); $('#mv-year').value = y; $('#scrub').max = d.D - 1; S.day = Math.min(S.day, d.D - 1); ribbon(); $$('#years button').forEach(b => b.setAttribute('aria-pressed', b.dataset.y === y)); paintDay(); card(); hash();
}
function ribbon() { const el = $('#ribbon'), g = el.getContext('2d'), r = devicePixelRatio || 1, W = el.width = el.clientWidth * r, H = el.height = el.clientHeight * r; if (!mv) return; const lo = Math.min(...mv.mean), hi = Math.max(...mv.mean); for (let t = 0; t < mv.D; t++) { g.fillStyle = TEMPS[tempOf(mv.mean[t])].color; const a = Math.floor(t / mv.D * W), h = H * (.28 + .72 * (mv.mean[t] - lo) / (hi - lo)); g.fillRect(a, H - h, Math.ceil(W / mv.D), h); } }
const dayCells = t => { const o = new Float32Array(D.C); for (let c = 0; c < D.C; c++) o[c] = mv.t(t, c); return o; };
function paintDay(ms = 0) {
  if (!mv) return; mv.c = mv.cum(S.thr); const t = S.day, cells = dayCells(t), v = new Float32Array(D.N); let n = 0; for (let i = 0; i < D.N; i++) { v[i] = mv.c[t * D.C + D.core.cell[i]]; if (cells[D.core.cell[i]] >= S.thr) n++; }
  if (map.scale !== 'temp') { map.setScale('temp'); map.cur.set(cells); } map.setDays(v); map.setCells(cells, ms);
  if (!map.gl) { const all = new Float32Array(D.N); for (let i = 0; i < D.N; i++) all[i] = cells[D.core.cell[i]]; map.countyVals = countyMeans(all); }
  $('#scrub').value = t; const dt = D.dateOf(S.year, t); $('#scrub').setAttribute('aria-valuetext', D.fmtDate(dt)); $('#mv-date').textContent = D.fmtDate(dt, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); $('#mv-say').textContent = n ? `${n.toLocaleString()} ${n === 1 ? 'school' : 'schools'} reached ${S.thr}° that day.` : `No school reached ${S.thr}° that day.`;
}
function stopMovie() { cancelAnimationFrame(S.film); S.film = 0; $('#mv-play').textContent = 'Play'; }
function playMovie() { if (S.film) return stopMovie(); if (!mv) return; if (S.day >= mv.D - 1) S.day = 0; $('#mv-play').textContent = 'Stop'; let last = 0; const f = t => { if (S.page !== 'movie') return stopMovie(); if (t - last > (map.q > 1 ? 160 : 105)) { last = t; if (S.day >= mv.D - 1) return stopMovie(); S.day++; paintDay(map.q > 1 ? 0 : 105); } S.film = requestAnimationFrame(f); }; S.film = requestAnimationFrame(f); }

// ---------- pages
function go(p) {
  stop(); stopMovie(); const was = S.page; S.page = p; document.body.dataset.page = p; $$('[data-go]').forEach(b => b.dataset.go === p ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')); $$('.page').forEach(e => e.hidden = e.id !== p); $('#stage').inert = !['map', 'movie'].includes(p); $('#tip').hidden = true; $('#toast').classList.remove('show');
  if (p === 'movie') { map.filter = -1; keys(); pads(); if (map.home) map.reset(); S.day = 0; startMovie(); } else if (p === 'map') { pads(); if (map.home) map.reset(0); if (was === 'movie') setYear(S.year); else recolor(0); }
  if (p === 'game') startGame(); if (p === 'yard') drawYard(); if (p === 'jar') showJar(); if (p === 'grown') showGrown(); hash();
}
function hash() { const a = []; if (S.page !== 'map') a.push('page=' + S.page); if (S.sel >= 0) a.push('school=' + D.core.id[S.sel]); if (S.rival >= 0) a.push('with=' + D.core.id[S.rival]); if (S.county) a.push('county=' + encodeURIComponent(S.county)); if (S.year !== '2025-26') a.push('year=' + S.year); if (S.thr !== 95) a.push('hot=' + S.thr); history.replaceState(null, '', a.length ? '#' + a.join('&') : location.pathname + location.search); }
function fromHash() { const p = new URLSearchParams(location.hash.slice(1)), y = p.get('year'), id = v => D.core.id.indexOf(p.get(v)), t = +p.get('hot'); if (D.THR.includes(t)) { S.thr = t; $$('#thr input').forEach(r => r.checked = +r.value === t); } if (y === 'future' || D.core.years.includes(y)) S.year = y; return { page: ['movie', 'game', 'yard', 'jar', 'grown'].includes(p.get('page')) ? p.get('page') : 'map', a: id('school'), b: id('with'), c: D.core.counties.includes(p.get('county')) ? p.get('county') : null }; }

// ---------- search box
function combo(inp, ul, pick) {
  let hits = [], at = -1; const show = () => { ul.hidden = !inp.value.trim(); inp.setAttribute('aria-expanded', !ul.hidden); ul.innerHTML = hits.length ? hits.map((i, k) => `<li role="option" id="${ul.id}-${k}" data-i="${i}" aria-selected="${k === at}">${esc(D.core.name[i])}<small>${esc(D.core.districts[D.core.d[i]])}, ${esc(county(i))} County</small></li>`).join('') : '<li aria-disabled="true">No elementary school by that name<small>Try just one word, like “Lincoln”. Only California public elementary schools are here.</small></li>'; at >= 0 ? inp.setAttribute('aria-activedescendant', `${ul.id}-${at}`) : inp.removeAttribute('aria-activedescendant'); ul.children[at]?.scrollIntoView({ block: 'nearest' }); };
  const done = i => { ul.hidden = true; inp.setAttribute('aria-expanded', false); inp.value = ''; inp.blur(); earn('find'); pick(i); };
  inp.oninput = () => { hits = D.search(inp.value, 20); at = hits.length ? 0 : -1; show(); };
  inp.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; show(); } } else if (e.key === 'Enter' && at >= 0 && hits[at] != null) done(hits[at]); else if (e.key === 'Escape') { ul.hidden = true; e.stopPropagation(); } };
  ul.onpointerdown = e => e.preventDefault(); ul.onclick = e => { const li = e.target.closest('[data-i]'); if (li) done(+li.dataset.i); }; inp.onblur = () => { ul.hidden = true; inp.setAttribute('aria-expanded', false); };
}
function keys() { const el = $('#key'); el.classList.toggle('on', map.filter >= 0); el.innerHTML = LEVELS.map((l, i) => `<button data-l="${i}" aria-pressed="${map.filter === i}" aria-label="Show only ${l.name} schools, ${l.range} hot days">${popSVG(l.min, { m: meltOf(l.min), face: true })}<b>${l.name}</b><span>${l.range}</span></button>`).join(''); }
function tip(h, p) {
  const t = $('#tip'); if (!h) return t.hidden = true; const i = h.school, movie = S.page === 'movie' && mv;
  if (i != null) { const d = map.days[i]; t.innerHTML = `<b>${esc(D.core.name[i])}</b>${movie ? `${mv.t(S.day, D.core.cell[i])}° that day, ${plural(d, 'hot day')} so far` : plural(d, 'hot day')}`; }
  else { const v = map.countyVals?.[h.county]; t.innerHTML = `<b>${esc(h.county)} County</b>${movie || v == null ? '' : `${v < 10 ? +v.toFixed(1) : Math.round(v)} hot days on average`}`; }
  t.hidden = false; t.style.left = Math.min(innerWidth - t.offsetWidth - 10, p[0] + 16) + 'px'; t.style.top = Math.max(8, p[1] - t.offsetHeight - 14) + 'px';
}

// ---------- start
async function start() {
  try { await Promise.all([D.load(), document.fonts.load('700 14px Andika').catch(() => {})]); } catch (e) { console.error(e); $('#loading').textContent = 'The schools didn’t load. Check your internet, then refresh this page.'; return; }
  const link = fromHash(); map = new MapView($('#map'), { pick: h => { if (!h) return; if (h.school != null) choose(h.school, { fly: map.v.k < 3 }); else if (!S.comparing) chooseCounty(h.county); }, hover: tip });
  map.calm = matchMedia('(prefers-reduced-motion:reduce)').matches; window.meltmap = { map, S, D };
  $('#years').innerHTML = D.core.years.map(y => `<button data-y="${y}" aria-pressed="${y === S.year}" aria-label="School year ${dash(y)}">${y.slice(2).replace('-', '–')}${D.core.partial[y] ? ' so far' : ''}</button>`).join('') + `<button class="fut" data-y="future" aria-pressed="${S.year === 'future'}">2035–55 guess</button>`;
  $('#years').onclick = e => { const b = e.target.closest('[data-y]'); if (b) { blip('drip'); setYear(b.dataset.y); } }; $('#play').onclick = playYears;
  $('#mv-year').innerHTML = D.core.years.map(y => `<option value="${y}">${dash(y)}</option>`).join(''); $('#mv-year').onchange = e => { S.day = 0; startMovie(e.target.value); };
  $('#mv-key').innerHTML = TEMPS.map(t => `<span><i style="background:${t.color}"></i>${t.label}</span>`).join('') + '<span>Pops melt as hot days add up.</span>';
  $('#mv-play').onclick = playMovie; $('#scrub').oninput = e => { stopMovie(); S.day = +e.target.value; paintDay(120); }; $('#mv-hot').onclick = () => { if (!mv) return; stopMovie(); S.day = mv.mean.indexOf(Math.max(...mv.mean)); paintDay(500); earn('hottest'); };
  $('#thr').onchange = e => { earn('rule'); setOption('thr', +e.target.value); hash(); }; $('#lucky').onclick = () => choose(Math.random() * D.N | 0);
  combo($('#find'), $('#find-list'), i => choose(i)); keys(); $('#key').onclick = e => { const b = e.target.closest('[data-l]'); if (!b) return; map.filter = map.filter === +b.dataset.l ? -1 : +b.dataset.l; blip('pop'); keys(); map.paint(); };
  $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go)); $('#sound').onclick = e => { const on = toggle(); e.target.textContent = on ? 'Sound on' : 'Sound off'; e.target.setAttribute('aria-pressed', on); };
  $('#zin').onclick = () => map.zoom(1.6); $('#zout').onclick = () => map.zoom(1 / 1.6); $('#zall').onclick = () => map.reset();
  addEventListener('keydown', e => { if (e.key === 'Escape') { if (!['map', 'movie'].includes(S.page)) go('map'); else if (!$('#card').hidden) closeCard(); } }); addEventListener('resize', () => { pads(); if (map.home) map.reset(0); if (S.page === 'movie') ribbon(); });
  pads(); map.reset(0); recolor(900); $('#loading').remove(); if (link.a >= 0) { choose(link.a); if (link.b >= 0) { S.comparing = true; choose(link.b); } } else if (link.c) chooseCounty(link.c); if (link.page !== 'map') go(link.page); else if (S.year !== '2025-26') setYear(S.year);
}
start();
