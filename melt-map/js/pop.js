// The ice pop. One shape function drives every pop on the site: map sprites, cards, the game, the yard.
// m = how melted it is, 0 (frozen solid) to 1 (puddle).
export const LEVELS = [
  { name: 'Frozen', min: 0, range: '0', color: '#E6F6FF', dark: '#A9D3EE' },
  { name: 'Frosty', min: 1, range: '1–9', color: '#A6E6E4', dark: '#5FBDBF' },
  { name: 'Drippy', min: 10, range: '10–24', color: '#FFCB3D', dark: '#E39A10' },
  { name: 'Melty', min: 25, range: '25–49', color: '#FF8E2E', dark: '#D7600B' },
  { name: 'Gooey', min: 50, range: '50–89', color: '#E5303F', dark: '#AD1230' },
  { name: 'Puddle', min: 90, range: '90+', color: '#7B1C66', dark: '#4C0B42' },
];
export const TEMPS = [
  { min: -60, label: 'under 50°', color: '#6FA6FF' }, { min: 50, label: '50s', color: '#A3CDFF' },
  { min: 60, label: '60s', color: '#CFEAFF' }, { min: 70, label: '70s', color: '#F4F3CF' },
  { min: 80, label: '80s', color: '#FFD257' }, { min: 90, label: '90s', color: '#FF8E2E' },
  { min: 100, label: '100s', color: '#E5303F' }, { min: 110, label: '110+', color: '#7B1C66' },
];
export const levelOf = d => { let k = 0; LEVELS.forEach((l, i) => { if (d >= l.min) k = i; }); return k; };
export const tempOf = f => { let k = 0; TEMPS.forEach((l, i) => { if (f >= l.min) k = i; }); return k; };
const STOPS = [[0, 0], [1, .13], [10, .3], [25, .47], [50, .66], [90, .86], [150, 1]];
export function meltOf(d) {
  for (let i = 1; i < STOPS.length; i++) if (d <= STOPS[i][0]) {
    const [a, b] = STOPS[i - 1], [c, e] = STOPS[i]; return b + (e - b) * (d - a) / (c - a);
  }
  return 1;
}
const n = v => Math.round(v * 10) / 10;

// Drawn in a 100 x 200 box, stick bottom at y = 190.
export function shape(m) {
  const w = 40 - 13 * m, top = 6 + 84 * m, bot = 134 + 10 * m, r = Math.min(w, (bot - top) * .62), sag = 7 * m;
  const L = 50 - w, R = 50 + w, seg = 2 * w / 4, len = [22, 8, 34, 14].map(v => v * Math.min(1, m * 1.5));
  let d = `M${n(L)} ${n(bot)}V${n(top + r)}C${n(L)} ${n(top + r * .42)} ${n(L + w * .42)} ${n(top)} ${n(50 + sag)} ${n(top)}S${n(R)} ${n(top + r * .5)} ${n(R)} ${n(top + r + sag)}V${n(bot)}`;
  for (let i = 0, x = R; i < 4; i++, x -= seg) {
    const y = bot + len[i];
    d += `Q${n(x - seg * .2)} ${n(bot + 1)} ${n(x - seg * .2)} ${n(bot + len[i] * .5 + 1)}V${n(y)}A${n(seg * .3)} ${n(seg * .3)} 0 0 1 ${n(x - seg * .8)} ${n(y)}V${n(bot + len[i] * .5 + 1)}Q${n(x - seg * .8)} ${n(bot + 1)} ${n(x - seg)} ${n(bot)}`;
  }
  d += 'Z';
  const pw = 8 + 42 * m, ph = 2 + 8 * m;
  const puddle = m < .08 ? '' : `M${n(50 - pw)} 190C${n(50 - pw)} ${n(190 - ph)} ${n(50 - pw * .5)} ${n(190 - ph * 1.1)} 50 ${n(190 - ph)}S${n(50 + pw)} ${n(190 - ph * .8)} ${n(50 + pw)} 190S${n(50 + pw * .6)} ${n(190 + ph)} 50 ${n(190 + ph * .8)}S${n(50 - pw)} ${n(190 + ph)} ${n(50 - pw)} 190Z`;
  const ey = top + (bot - top) * .56, gap = 13 - 3 * m;
  let mouth;
  if (m < .25) mouth = `M${n(50 - 9)} ${n(ey + 9)}Q50 ${n(ey + 22)} ${n(50 + 9)} ${n(ey + 9)}Z`;
  else if (m < .55) mouth = `M${n(50 - 6)} ${n(ey + 12)}Q50 ${n(ey + 16)} ${n(50 + 6)} ${n(ey + 12)}`;
  else mouth = `M${n(50 - 7)} ${n(ey + 14)}Q${n(50 - 3)} ${n(ey + 8)} 50 ${n(ey + 12)}T${n(50 + 7)} ${n(ey + 11)}`;
  return { body: d, puddle, w, top, bot, r, L, ey, gap, mouth, open: m < .25, stick: 'M42 120H58V182A8 8 0 0 1 42 182Z',
    shine: `M${n(L + 8)} ${n(top + r + 4)}V${n(Math.max(top + r + 6, bot - 18))}` };
}
const INK = '#0B1F5C', WOOD = '#EFC68C', WOOD2 = '#CF9C58';

export function popSVG(days, { m = meltOf(days), face = true, color, dark, cls = '' } = {}) {
  const s = shape(m), l = LEVELS[levelOf(days)]; color ||= l.color; dark ||= l.dark;
  const light = levelOf(days) >= 4 && color === l.color ? '#fff' : INK;
  return `<svg class="pop ${cls}" viewBox="-4 0 108 204" aria-hidden="true"><path d="${s.puddle}" fill="${dark}"/><path d="${s.stick}" fill="${WOOD2}"/><path d="M42 120H53V187A8 8 0 0 1 42 182Z" fill="${WOOD}"/>
<path d="${s.body}" fill="${dark}"/><path d="${s.body}" fill="${color}" transform="translate(${n(s.L)} 0) scale(.87 1) translate(${n(-s.L)} 0)"/><path d="${s.shine}" stroke="#fff" stroke-opacity=".75" stroke-width="6" stroke-linecap="round" fill="none"/>${face ? `<g transform="translate(-4 0)"><circle cx="${50 - s.gap}" cy="${n(s.ey)}" r="4.4" fill="${light}"/><circle cx="${50 + s.gap}" cy="${n(s.ey)}" r="4.4" fill="${light}"/><path d="${s.mouth}" fill="${s.open ? light : 'none'}" stroke="${light}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></g>` : ''}</svg>`;
}

// Canvas sprite with a white die-cut edge, cached by day count.
const cache = new Map();
export function sprite(days, h, dpr) {
  days = Math.round(Math.min(days, 150));
  const key = days + '|' + h + '|' + dpr; let c = cache.get(key); if (c) return c;
  if (cache.size > 700) cache.clear();
  const s = shape(meltOf(days)), l = LEVELS[levelOf(days)], k = h * dpr / 204;
  c = document.createElement('canvas'); c.width = Math.ceil(120 * k); c.height = Math.ceil(212 * k);
  const g = c.getContext('2d'); g.scale(k, k); g.translate(10, 4);
  const P = d => new Path2D(d), body = P(s.body), stick = P(s.stick), pud = P(s.puddle);
  g.lineJoin = 'round'; g.lineWidth = 14; g.strokeStyle = '#fff';
  for (const p of [pud, stick, body]) g.stroke(p);
  g.fillStyle = l.dark; g.fill(pud); g.fillStyle = WOOD; g.fill(stick);
  g.fillStyle = l.dark; g.fill(body);
  g.save(); g.translate(s.L, 0); g.scale(.85, 1); g.translate(-s.L, 0); g.fillStyle = l.color; g.fill(body); g.restore();
  g.fillStyle = g.strokeStyle = levelOf(days) >= 4 ? '#fff' : INK;
  if (h >= 40) {
    g.beginPath(); g.arc(46 - s.gap, s.ey, 5.5, 0, 7); g.arc(46 + s.gap, s.ey, 5.5, 0, 7); g.fill();
    g.translate(-4, 0); g.lineWidth = 4.5; g.lineCap = 'round'; const q = P(s.mouth); s.open ? g.fill(q) : g.stroke(q);
  }
  cache.set(key, c); return c;
}
