import { core, land, N, hot } from './data.js';
import { popSVG, meltOf, LEVELS, levelOf } from './pop.js';
import { earn } from './jar.js';
import { blip } from './sound.js';
const $ = s => document.querySelector(s), BEST = 'meltmap-best', Q = { year: '2025-26', thr: 95, src: 'prism' };
let streak = 0, best = 0, pair; try { best = +localStorage.getItem(BEST) || 0; } catch { /* fine */ }
const county = i => core.counties[core.c[i]], d = i => hot(i, Q), miles = v => v < 2 ? 'about a mile' : `${v} miles`;
function pick() {   // gaps shrink as the streak grows, so it gets harder
  const gap = Math.max(6, 34 - streak * 4); let a, b, t = 0;
  do { a = Math.random() * N | 0; b = Math.random() * N | 0; } while (++t < 9999 && (a === b || core.c[a] === core.c[b] || core.name[a] === core.name[b] || Math.abs(d(a) - d(b)) < gap || Math.abs(d(a) - d(b)) > gap + 45)); return [a, b];
}
function why(a, b) {
  const [h, c] = d(a) > d(b) ? [a, b] : [b, a], sh = core.sea[h], sc = core.sea[c];
  if (sh - sc >= 12) return `${core.name[c]} is ${miles(sc)} from the ocean or a bay. ${core.name[h]} is ${miles(sh)} away. Sea air works like a giant fan, so schools near water often stay cooler.`;
  const dy = (core.y[h] - core.y[c]) * .621;
  if (dy > 120) return `${core.name[h]} is about ${Math.round(dy / 10) * 10} miles farther south, and this time it was the hotter one.`;
  return 'Tricky one! Hills, valleys and wind can make two places feel very different, even when the ocean isn’t the reason.';
}
const face = (i, days) => popSVG(days, { m: meltOf(days) });
export function startGame() { if (!pair) next(); }
function next() {
  pair = pick(); const [a, b] = pair, o = land.outline.reduce((x, y) => y.length > x.length ? y : x); let p = ''; for (let i = 0; i < o.length; i += 2) p += (i ? 'L' : 'M') + o[i] + ' ' + o[i + 1];
  const pin = (i, t, dx) => `<circle cx="${core.x[i]}" cy="${core.y[i]}" r="76" fill="${t === 'A' ? '#FFCB3D' : '#8FDDF0'}" stroke="#0B1F5C" stroke-width="16"/><text x="${core.x[i] + dx}" y="${core.y[i] + 34}" text-anchor="middle" font-size="96" font-family="Bagel" fill="#0B1F5C">${t}</text>`;
  $('#game').innerHTML = `<div class="g-ask"><h2>Which school had more hot days?</h2></div><div class="duel">${pair.map((i, k) => `<button data-k="${k}"><span class="art">${face(i, 0)}</span><strong></strong><span>${county(i)} County</span><span class="n"></span></button>`).join('')}</div>
  <div class="g-map"><svg viewBox="-390 -470 940 1110" role="img" aria-label="Map showing where the two schools are"><path d="${p}Z" fill="#fff"/>${pin(a, 'A', 0)}${pin(b, 'B', 0)}</svg></div>
  <div class="g-foot"><div class="st">${streak}<small>in a row</small></div><div class="st">${best}<small>your best</small></div><p aria-live="polite">A hot day is 95° or more. These are from the 2025–26 school year. Look at the map for a clue, then tap a side.</p><button class="chip" hidden>Next two</button></div>`;
  document.querySelectorAll('#game .duel button').forEach((el, k) => { el.querySelector('strong').textContent = `${'AB'[k]}: ${core.name[pair[k]]}`; el.onclick = () => guess(k); });
}
function guess(k) {
  const v = pair.map(d), win = v[0] > v[1] ? 0 : 1, right = k === win, el = [...document.querySelectorAll('#game .duel button')]; el.forEach(e => e.disabled = true);
  streak = right ? streak + 1 : 0; if (streak > best) { best = streak; try { localStorage.setItem(BEST, best); } catch { /* fine */ } }
  const t0 = performance.now(), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  (function melt() { const t = calm ? 1 : Math.min(1, (performance.now() - t0) / 1300), e = 1 - (1 - t) ** 2; el.forEach((b, j) => { const x = v[j] * e; b.querySelector('.art').innerHTML = face(pair[j], x); b.querySelector('.n').textContent = Math.round(x) + (Math.round(x) === 1 ? ' hot day' : ' hot days'); }); if (t < 1) requestAnimationFrame(melt); else { el[1 - win].classList.add('lose'); blip(right ? 'win' : 'no'); } })();
  $('#game h2').textContent = right ? ['You got it!', 'Yes! Nice one.', 'Right again!'][streak > 1 ? 2 : streak % 2] : 'Not this time!';
  const st = document.querySelectorAll('#game .st'); st[0].firstChild.data = streak; st[1].firstChild.data = best; $('#game .g-foot p').textContent = why(...pair); const n = $('#game .chip'); n.hidden = false; n.onclick = next; n.focus({ preventScroll: true });
  if (streak === 5) earn('streak');
}
