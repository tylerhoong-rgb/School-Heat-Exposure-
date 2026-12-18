// The map: a WebGL layer pours the heat colors, a 2D canvas cuts them to California's shape and stands the pops on top.
import { core, land, N, C } from './data.js';
import { LEVELS, TEMPS, levelOf, sprite } from './pop.js';
const M = 90;   // spare pixels drawn around the screen so a drag has something to slide in
const STEP = 4, K = 6, REACH = 32;   // km per grid square, neighbors blended, how far a color may spread from a school
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

const FRAG = `#version 300 es
precision highp float; uniform sampler2D g; uniform vec2 org,size,res; uniform float px,dpr; uniform float E[8]; uniform vec3 P[8]; uniform int n; uniform vec3 none; out vec4 o;
vec2 at(vec2 km){ vec2 t=(km-org)/(size*${STEP}.); vec2 s=size, q=t*s-.5, f=fract(q); q-=f; vec2 f2=f*f,f3=f2*f;
 vec2 w0=1.-f*.5*3.+f2*1.5-f3*.5; w0=(1.-f)*(1.-f)*(1.-f)/6.; vec2 w1=(4.-6.*f2+3.*f3)/6., w3=f3/6., w2=1.-w0-w1-w3;
 vec2 a=w0+w1,b=w2+w3, p0=(q-1.+w1/a+.5)/s, p1=(q+1.+w3/b+.5)/s;
 return (texture(g,vec2(p0.x,p0.y)).rg*a.x+texture(g,vec2(p1.x,p0.y)).rg*b.x)*a.y+(texture(g,vec2(p0.x,p1.y)).rg*a.x+texture(g,vec2(p1.x,p1.y)).rg*b.x)*b.y; }
float lv(float v,float w){ float l=0.; for(int i=1;i<n;i++) l+=smoothstep(-.6,.6,(v-E[i])/w); return l; }
uniform vec2 off;
void main(){ vec2 p=vec2(gl_FragCoord.x/dpr,res.y-gl_FragCoord.y/dpr); vec2 km=(p-off)/px; vec2 s=at(km); float v=s.x; float w=max(fwidth(v),1e-4);
 vec3 c=P[0]; for(int i=1;i<n;i++) c=mix(c,P[i],smoothstep(-.6,.6,(v-E[i])/w));
 float l=lv(v,w); c*=1.-.15*clamp(lv(at(km-vec2(2.5,4.)/px).x,w)-l,0.,1.); c=mix(c,vec3(1),.35*clamp(l-lv(at(km+vec2(1.2,2.)/px).x,w),0.,1.));
 float far=smoothstep(-.7,.7,(s.y-${REACH}.)/max(fwidth(s.y),1e-4)); float h=step(.5,fract((p.x+p.y)/9.));
 c=mix(c,mix(none,none*.955,h),far); o=vec4(c,1); }`;

export class MapView {
  constructor(canvas, on) {
    Object.assign(this, { canvas, on, g: canvas.getContext('2d'), v: { k: 1, x: 0, y: 0 }, layer: 'swirl', days: new Float32Array(N), filter: -1, sel: -1, rival: -1, hover: -1, pad: [0, 0, 0, 0], scale: 'days' });
    const path = f => { const p = new Path2D(); this.cp = this.cp || {}; for (const [k, rs] of Object.entries(land.counties)) { const c = new Path2D(); for (const r of rs) f(r, c); p.addPath(c); (this.cp[k] ||= []).push(c); } return p; };
    this.hi = path((r, p) => { p.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]); p.closePath(); });
    this.lo = path((r, p) => { let a, b, m = 0; for (let i = 0; i < r.length; i += 2) { const x = Math.round(r[i] / 1.2) * 1.2, y = Math.round(r[i + 1] / 1.2) * 1.2; if (x === a && y === b) continue; m++ ? p.lineTo(x, y) : p.moveTo(x, y); a = x; b = y; } p.closePath(); });
    // islands are too small to look like a slab, so only the mainland gets the wafer
    const area = r => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a / 2); };
    this.slab = new Path2D(); for (const rs of Object.values(land.counties)) for (const r of rs) if (area(r) > 300) { this.slab.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) this.slab.lineTo(r[i], r[i + 1]); this.slab.closePath(); }
    this.slabLo = new Path2D(); for (const rs of Object.values(land.counties)) for (const r of rs) if (area(r) > 300) { let a, b, m = 0; for (let i = 0; i < r.length; i += 2) { const x = Math.round(r[i] / 1.2) * 1.2, y = Math.round(r[i + 1] / 1.2) * 1.2; if (x === a && y === b) continue; m++ ? this.slabLo.lineTo(x, y) : this.slabLo.moveTo(x, y); a = x; b = y; } this.slabLo.closePath(); }
    this.edge = new Path2D(); for (const r of land.outline) { this.edge.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) this.edge.lineTo(r[i], r[i + 1]); this.edge.closePath(); }
    this.box = [1e9, 1e9, -1e9, -1e9]; for (const r of land.outline) for (let i = 0; i < r.length; i += 2) { this.box[0] = Math.min(this.box[0], r[i]); this.box[2] = Math.max(this.box[2], r[i]); this.box[1] = Math.min(this.box[1], r[i + 1]); this.box[3] = Math.max(this.box[3], r[i + 1]); }
    this.order = core.id.map((_, i) => i).sort((a, b) => (core.kids[b] || 0) - (core.kids[a] || 0) || a - b);
    this.sets = new Map(); this.cur = new Float32Array(C); this.from = new Float32Array(C); this.to = new Float32Array(C);
    this.bb = {}; for (const [n, rs] of Object.entries(land.counties)) { const b = this.bb[n] = [1e9, 1e9, -1e9, -1e9]; for (const r of rs) for (let i = 0; i < r.length; i += 2) { b[0] = Math.min(b[0], r[i]); b[1] = Math.min(b[1], r[i + 1]); b[2] = Math.max(b[2], r[i]); b[3] = Math.max(b[3], r[i + 1]); } }
    // 0 = full quality, 1 and 2 = lighter drawing. Starts lighter on small machines and steps down by itself if frames run slow.
    const ua = navigator; this.q = (ua.hardwareConcurrency || 8) <= 4 || (ua.deviceMemory || 8) <= 4 ? 1 : 0; this.slow = 0; this.born = performance.now(); this.txt = new Map();
    this.under = document.createElement('canvas'); this.heat = document.createElement('canvas'); this.mask = document.createElement('canvas'); this.lines = document.createElement('canvas');
    this.grid(); this.webgl(); this.input();
    new ResizeObserver(() => this.resize()).observe(canvas); this.resize();
  }
  grid() {   // nearest schools for every grid square, worked out once
    const cx = new Float32Array(C), cy = new Float32Array(C); core.cell.forEach((c, i) => { cx[c] = core.x[i]; cy[c] = core.y[i]; });
    const [x0, y0, x1, y1] = this.box, W = this.W = Math.ceil((x1 - x0) / STEP) + 8, H = this.H = Math.ceil((y1 - y0) / STEP) + 8; this.ox = x0 - 4 * STEP; this.oy = y0 - 4 * STEP;
    const B = 30, bk = new Map(); for (let c = 0; c < C; c++) { const k = Math.floor(cx[c] / B) + ',' + Math.floor(cy[c] / B); bk.has(k) ? bk.get(k).push(c) : bk.set(k, [c]); }
    this.ni = new Uint16Array(W * H * K); this.nw = new Float32Array(W * H * K); this.tex = new Float32Array(W * H * 2);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = this.ox + (i + .5) * STEP, y = this.oy + (j + .5) * STEP, o = j * W + i, near = [], bx = Math.floor(x / B), by = Math.floor(y / B);
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const c of bk.get((bx + a) + ',' + (by + b)) || []) near.push([(cx[c] - x) ** 2 + (cy[c] - y) ** 2, c]);
      near.sort((p, q) => p[0] - q[0]); near.length = Math.min(K, near.length);
      let s = 0; for (const n of near) s += n[2] = 1 / (n[0] + 22) ** 1.5;
      near.forEach((n, k) => { this.ni[o * K + k] = n[1]; this.nw[o * K + k] = n[2] / s; });
      this.tex[o * 2 + 1] = near.length ? Math.sqrt(near[0][0]) : 99;
    }
  }
  webgl() {
    const c = this.gc = document.createElement('canvas'), gl = this.gl = c.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' }); if (!gl) return;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    try {
      const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}')); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); gl.useProgram(p);
      this.u = s => gl.getUniformLocation(p, s); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
      gl.uniform2f(this.u('org'), this.ox, this.oy); gl.uniform2f(this.u('size'), this.W, this.H); gl.uniform3fv(this.u('none'), rgb('#C4D6F4')); this.setScale('days');
      c.addEventListener('webglcontextlost', e => { e.preventDefault(); this.gl = null; this.sv = null; this.paint(); });
    } catch (e) { console.warn('Heat layer needs WebGL2, using counties instead.', e); this.gl = null; }
  }
  setScale(s) { this.scale = s; if (!this.gl) return; const S = s === 'temp' ? TEMPS : LEVELS, E = new Float32Array(8), P = new Float32Array(24); S.forEach((l, i) => { E[i] = s === 'temp' ? l.min : Math.max(0, l.min - .5); P.set(rgb(l.color), i * 3); }); this.gl.uniform1fv(this.u('E[0]'), E); this.gl.uniform3fv(this.u('P[0]'), P); this.gl.uniform1i(this.u('n'), S.length); }
  // cells: one value per grid cell; ms: how long to morph
  setCells(cells, ms = 600) { this.from.set(this.cur); this.to.set(cells); this.t0 = performance.now(); this.ms = this.calm || this.q > 1 ? 0 : ms; this.morph = true; this.paint(); }
  pour() {
    if (!this.morph) return; const t = this.ms ? Math.min(1, (performance.now() - this.t0) / this.ms) : 1, e = 1 - (1 - t) ** 3;
    for (let c = 0; c < C; c++) this.cur[c] = this.from[c] + (this.to[c] - this.from[c]) * e; if (t >= 1) this.morph = false; this.fresh = true; if (!this.gl) return;
    const { tex, ni, nw, cur, W, H } = this; for (let o = 0, q = 0; o < W * H; o++) { let s = 0; for (let k = 0; k < K; k++, q++) s += cur[ni[q]] * nw[q]; tex[o * 2] = s; }
    const gl = this.gl; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, W, H, 0, gl.RG, gl.FLOAT, tex);
  }
  resize() { const r = this.canvas.getBoundingClientRect(); if (!r.width) return; const first = !this.w, cx = first ? 0 : (this.w / 2 - this.v.x) / this.v.k, cy = first ? 0 : (this.h / 2 - this.v.y) / this.v.k; this.w = r.width; this.h = r.height; this.dpr = Math.min([2, 1.25, 1][this.q], devicePixelRatio || 1); this.hs = [this.dpr > 1.5 ? .7 : 1, .6, .4][this.q];
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr); this.W2 = this.w + 2 * M; this.H2 = this.h + 2 * M;
    for (const c of [this.under, this.heat, this.mask, this.lines]) { c.width = Math.round(this.W2 * this.dpr); c.height = Math.round(this.H2 * this.dpr); }
    this.gc.width = Math.round(this.W2 * this.dpr * this.hs); this.gc.height = Math.round(this.H2 * this.dpr * this.hs); this.gl?.viewport(0, 0, this.gc.width, this.gc.height); this.sv = null;
    if (first || this.home) this.reset(0); else { this.v.x = this.w / 2 - cx * this.v.k; this.v.y = this.h / 2 - cy * this.v.k; } this.paint(); }
  fit(b, pad = this.pad) { const [t, r, bo, l] = pad, w = Math.max(80, this.w - l - r), h = Math.max(80, this.h - t - bo), k = Math.min(w / (b[2] - b[0]), h / (b[3] - b[1])); return { k, x: l + w / 2 - k * (b[0] + b[2]) / 2, y: t + h / 2 - k * (b[1] + b[3]) / 2 }; }
  go(v, ms = 750) { if (!ms || this.calm) { this.v = v; this.fly = null; } else this.fly = { a: { ...this.v }, b: v, t: performance.now(), ms }; this.paint(); }
  reset(ms = 700) { this.home = true; const v = this.fit(this.box); this.min = v.k * .8; this.go(v, ms); }
  toSchool(i, k = Math.max(9, this.v.k)) { this.home = false; const [t, r, b, l] = this.pad; this.go({ k, x: l + (this.w - l - r) / 2 - core.x[i] * k, y: t + (this.h - t - b) * .55 - core.y[i] * k }); }
  toBox(b) { this.home = false; const v = this.fit(b, this.pad.map(p => p + 64)); v.k = Math.min(v.k, 14); this.go(this.fitK(b, v.k)); }
  fitK(b, k) { const [t, r, bo, l] = this.pad; return { k, x: l + (this.w - l - r) / 2 - k * (b[0] + b[2]) / 2, y: t + (this.h - t - bo) / 2 - k * (b[1] + b[3]) / 2 }; }
  toCounty(name) { const b = [1e9, 1e9, -1e9, -1e9]; for (const r of land.counties[name]) for (let i = 0; i < r.length; i += 2) { b[0] = Math.min(b[0], r[i]); b[1] = Math.min(b[1], r[i + 1]); b[2] = Math.max(b[2], r[i]); b[3] = Math.max(b[3], r[i + 1]); } this.toBox(b); }
  zoom(f, x = this.w / 2, y = this.h / 2) { const k = Math.min(60, Math.max(this.min, this.v.k * f)), q = k / this.v.k; this.home = false; this.fly = null; this.v = { k, x: x - (x - this.v.x) * q, y: y - (y - this.v.y) * q }; this.busy = performance.now() + 140; this.paint(); }
  paint() { if (this.raf) return; this.raf = requestAnimationFrame(t => { this.raf = 0; this.draw(); const again = this.morph || this.fly || this.bob > performance.now() || this.stale; this.pace(t, again); if (again) this.paint(); }); }
  pace(t, again) {   // watch real frame times; if they stay long, draw less
    const d = t - (this.lastT || 0); this.lastT = again ? t : 0; if (d > 300 || d <= 0 || t - this.born < 1500 || document.hidden) return;
    this.slow = this.slow * .93 + (d > 24 ? d : 0) * .07; if (this.slow > 19 && this.q < 2) { this.q++; this.slow = 0; this.born = t; this.resize(); }
  }
  // which schools get a pop at this zoom: biggest first, never closer than `gap` pixels
  picks(k) {
    const q = Math.round(Math.log2(k) * 3), key = q + '|' + this.filter + '|' + (this.filter >= 0 ? this.stamp : ''); if (this.sets.has(key)) return this.sets.get(key); if (this.sets.size > 60) this.sets.clear();
    const gap = 35 / 2 ** (q / 3), g = new Map(), out = [];
    for (const i of this.order) { if (this.filter >= 0 && levelOf(this.days[i]) !== this.filter) continue; const x = core.x[i], y = core.y[i] / 1.35, a = Math.floor(x / gap), b = Math.floor(y / gap); let ok = true;
      for (let p = a - 1; ok && p <= a + 1; p++) for (let r = b - 1; ok && r <= b + 1; r++) { const m = g.get(p * 1e5 + r); if (m && m.some(j => (core.x[j] - x) ** 2 + (core.y[j] / 1.35 - y) ** 2 < gap * gap)) ok = false; }
      if (ok) { const c = a * 1e5 + b; g.has(c) ? g.get(c).push(i) : g.set(c, [i]); out.push(i); } }
    out.sort((a, b) => core.y[a] - core.y[b]); this.sets.set(key, out); return out;
  }
  setDays(d) { this.days = d; this.stamp = (this.stamp || 0) + 1; this.paint(); }
  draw() {
    if (!this.w) return; const now = performance.now();
    if (this.fly) { const f = this.fly, t = Math.min(1, (now - f.t) / f.ms), e = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2, k = f.a.k * (f.b.k / f.a.k) ** e, q = Math.abs(f.b.k - f.a.k) < 1e-6 ? e : (k - f.a.k) / (f.b.k - f.a.k);
      const X = (f.a.x - this.w / 2) / f.a.k, X2 = (f.b.x - this.w / 2) / f.b.k, Y = (f.a.y - this.h / 2) / f.a.k, Y2 = (f.b.y - this.h / 2) / f.b.k, p = Math.abs(f.b.k - f.a.k) < 1e-6 ? e : q * f.b.k / k; this.v = { k, x: this.w / 2 + (X + (X2 - X) * p) * k, y: this.h / 2 + (Y + (Y2 - Y) * p) * k }; if (t >= 1) { this.v = f.b; this.fly = null; } }
    this.pour();
    const { g, v, w, h, dpr } = this, { k, x, y } = v, sv = this.sv, key = this.filter + '|' + (this.filter >= 0 ? this.stamp : '') + this.layer;
    const moved = !sv || sv.k !== k || sv.x !== x || sv.y !== y, moving = this.fly || this.busy > now;
    this.stale = false;
    // the scenery is only redrawn now and then while moving; in between, the last drawing slides along
    if (!sv || key !== this.key || (moved && (!moving || now - this.drawn > 120 + 4 * (this.cost || 0)))) { this.scenery(); this.key = key; this.fresh = true; } else if (moved) this.stale = true;
    if (this.fresh) { this.paintHeat(); this.fresh = false; }
    const z = this.sv, f = k / z.k; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.canvas.width, this.canvas.height); g.setTransform(dpr * f, 0, 0, dpr * f, dpr * (x - z.x * f), dpr * (y - z.y * f));
    for (const c of [this.under, this.heat, this.lines]) g.drawImage(c, -M, -M, this.W2, this.H2);
    if (this.hc) { g.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y); g.strokeStyle = '#fff'; g.lineWidth = 3 / k; g.lineJoin = 'round'; g.stroke(this.cp[this.hc][k > 3.2 ? 0 : 1]); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); const sx = i => x + core.x[i] * k, sy = i => y + core.y[i] * k;
    const H = Math.round(Math.min(62, 40 + k * 1.6)); this.hits = []; const show = this.picks(k), pop = (i, hh, lift = 0) => { const a = sx(i), b = sy(i), z = hh > 72 ? 88 : 62, s = sprite(this.days[i], z, dpr), q = hh / z / dpr, W = s.width * q, Hh = s.height * q; g.drawImage(s, a - W / 2, b - Hh + 6 - lift, W, Hh); this.hits.push([i, a - W / 2, b - Hh, W, Hh + 4]); };
    for (const i of show) { const a = sx(i), b = sy(i); if (i === this.sel || i === this.rival || a < -30 || b < -8 || a > w + 30 || b > h + 70) continue; pop(i, i === this.hover ? H + 10 : H); }
    this.labels(k);
    if (k > 16) { for (const i of show) if (i !== this.sel && i !== this.rival) { const a = sx(i), b = sy(i); if (a > 0 && a < w && b > 0 && b < h) this.text(core.name[i].replace(/ Elementary$/, ''), a, b + 14, 110); } }
    for (const i of [this.rival, this.sel]) if (i >= 0) { const a = sx(i), b = sy(i), t = this.calm ? 0 : Math.max(0, (this.bob || 0) - now) / 900, pink = i === this.sel ? '#FF3D8B' : '#0B1F5C'; g.beginPath(); g.ellipse(a, b + 1, 24, 10, 0, 0, 7); g.fillStyle = pink; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); pop(i, 88, Math.abs(Math.sin(t * 9)) * 22 * t); this.text(core.name[i], a, b + 26, 220, 15); }
  }
  scenery() {   // everything that only changes when the view does: sea rings, wafer, county lines, school dots
    const t0 = performance.now(), v = this.sv = { ...this.v }, { dpr } = this, { k } = v, x = v.x + M, y = v.y + M, w = this.W2, h = this.H2, fine = k > 3.2 ? 0 : 1;
    const names = Object.keys(this.cp).filter(n => { const b = this.bb[n]; return b[2] * k + x > -20 && b[0] * k + x < w + 20 && b[3] * k + y > -30 && b[1] * k + y < h + 20; });
    let big = fine ? this.lo : this.hi; if (names.length < 58) { big = new Path2D(); for (const n of names) big.addPath(this.cp[n][fine]); }
    const on = (c, dy = 0, g = c.getContext('2d')) => { g.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * (y + dy)); g.lineJoin = 'round'; return g; }, wipe = c => { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); return g; };
    wipe(this.under); let g = on(this.under, 6); g.strokeStyle = 'rgba(255,255,255,.07)'; for (const r of [92, 58, 28]) { g.lineWidth = r / k; g.stroke(this.edge); }
    const slab = fine ? this.slabLo : this.slab; g = on(this.under, 17); g.fillStyle = 'rgba(4,30,100,.45)'; g.fill(slab); for (let i = 10; i > 0; i -= 3) { g = on(this.under, i); g.fillStyle = i > 5 ? '#D69F58' : '#F5D7A3'; g.fill(slab); }
    wipe(this.mask); g = on(this.mask); g.fill(big);
    wipe(this.lines); g = on(this.lines); const swirl = this.layer === 'swirl' && this.gl; g.strokeStyle = swirl ? `rgba(11,31,92,${k > 2 ? .22 : .12})` : '#fff'; g.lineWidth = (swirl ? 1 : 1.6) / k; g.stroke(big);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = 'rgba(11,31,92,.5)'; const R = Math.min(3.4, .9 + k * .22);
    for (let i = 0; i < N; i++) { const a = x + core.x[i] * k, b = y + core.y[i] * k; if (a < 0 || b < 0 || a > w || b > h || (this.filter >= 0 && levelOf(this.days[i]) !== this.filter)) continue; g.fillRect(a - R / 2, b - R / 2, R, R); }
    this.drawn = performance.now(); this.cost = this.drawn - t0;
  }
  paintHeat() {
    const c = this.heat, g = c.getContext('2d'), v = this.sv, { dpr } = this, { k } = v; g.globalCompositeOperation = 'source-over';
    if (this.layer === 'swirl' && this.gl) {
      const gl = this.gl; gl.uniform2f(this.u('res'), this.W2, this.H2); gl.uniform1f(this.u('dpr'), dpr * this.hs); gl.uniform1f(this.u('px'), k); gl.uniform2f(this.u('off'), v.x + M, v.y + M); gl.drawArrays(gl.TRIANGLES, 0, 3);
      g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.gc, 0, 0, c.width, c.height); g.globalCompositeOperation = 'destination-in'; g.drawImage(this.mask, 0, 0);
    } else {
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.setTransform(dpr * k, 0, 0, dpr * k, dpr * (v.x + M), dpr * (v.y + M)); const S = this.scale === 'temp' ? TEMPS : LEVELS, vals = this.countyVals || {};
      for (const [n, p] of Object.entries(this.cp)) { const a = vals[n]; let f = '#C4D6F4'; if (a != null) for (const l of S) if (a >= (this.scale === 'temp' ? l.min : l.min - .5)) f = l.color; g.fillStyle = f; g.fill(p[k > 3.2 ? 0 : 1]); }
    }
  }
  text(t, x, y, max, size = 13) {   // outlined text is slow to draw, so each label is drawn once and reused
    const key = t + '|' + size + '|' + max + '|' + this.dpr; let c = this.txt.get(key);
    if (!c) { if (this.txt.size > 600) this.txt.clear(); c = document.createElement('canvas'); const g = c.getContext('2d'), f = `700 ${size}px Andika, sans-serif`; g.font = f; if (g.measureText(t).width > max) { while (g.measureText(t + '…').width > max) t = t.slice(0, -1); t += '…'; }
      const w = Math.ceil(g.measureText(t).width) + 10, h = size * 2; c.width = Math.ceil(w * this.dpr); c.height = Math.ceil(h * this.dpr); c.w = w; c.h = h; g.scale(this.dpr, this.dpr); g.font = f; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,.95)'; g.strokeText(t, w / 2, h / 2); g.fillStyle = '#0B1F5C'; g.fillText(t, w / 2, h / 2); this.txt.set(key, c); }
    this.g.drawImage(c, x - c.w / 2, y - c.h / 2, c.w, c.h);
  }
  labels(k) { for (const [n, cx, cy, r] of core.cities) if (r === 1 || k > 2) this.text(n, this.v.x + cx * k, this.v.y + cy * k + 13, 200, 14); }
  hit(x, y) {
    for (let j = (this.hits || []).length - 1; j >= 0; j--) { const [i, a, b, w, h] = this.hits[j]; if (x > a && x < a + w && y > b && y < b + h) return { school: i }; }
    let best = 13 * 13, i = -1; if (this.v.k > 2) for (let s = 0; s < N; s++) { if (this.filter >= 0 && levelOf(this.days[s]) !== this.filter) continue; const d = (this.v.x + core.x[s] * this.v.k - x) ** 2 + (this.v.y + core.y[s] * this.v.k - y) ** 2; if (d < best) { best = d; i = s; } } if (i >= 0) return { school: i };
    const g = this.g; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); const kx = (x - this.v.x) / this.v.k, ky = (y - this.v.y) / this.v.k; let c = null; for (const [n, p] of Object.entries(this.cp)) if (kx >= this.bb[n][0] && kx <= this.bb[n][2] && ky >= this.bb[n][1] && ky <= this.bb[n][3] && g.isPointInPath(p[0], kx, ky)) { c = n; break; } g.restore(); return c ? { county: c } : null;
  }
  input() {
    const el = this.canvas, P = new Map(); let moved = 0, pinch = 0; const at = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    el.addEventListener('pointerdown', e => { if (e.button) return; el.setPointerCapture(e.pointerId); P.set(e.pointerId, at(e)); if (P.size === 1) moved = 0; pinch = 0; this.fly = null; });
    el.addEventListener('pointermove', e => { const p = at(e); if (!P.has(e.pointerId)) { if (e.pointerType === 'mouse') this.over(this.hit(...p), p); return; }
      const o = P.get(e.pointerId); P.set(e.pointerId, p); moved += Math.hypot(p[0] - o[0], p[1] - o[1]); if (moved < 5) return;
      if (P.size === 1) { this.home = false; this.v.x += p[0] - o[0]; this.v.y += p[1] - o[1]; this.busy = performance.now() + 140; el.classList.add('drag'); this.over(null); this.paint(); }
      else { const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this.zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; } });
    const up = e => { if (!P.delete(e.pointerId)) return; pinch = 0; el.classList.remove('drag'); if (!P.size && moved < 6 && e.type === 'pointerup') this.on.pick(this.hit(...at(e))); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', () => this.over(null));
    el.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0018)), ...at(e)); }, { passive: false });
    el.addEventListener('keydown', e => { const m = { ArrowUp: [0, 70], ArrowDown: [0, -70], ArrowLeft: [70, 0], ArrowRight: [-70, 0] }[e.key]; if (m) { e.preventDefault(); this.home = false; this.v.x += m[0]; this.v.y += m[1]; this.paint(); } else if ('+=-'.includes(e.key)) this.zoom(e.key === '-' ? 1 / 1.4 : 1.4); });
  }
  over(h, p) { const s = h?.school ?? -1, c = h?.county || null; if (s !== this.hover || c !== this.hc) { this.hover = s; this.hc = this.q > 1 ? null : c; this.canvas.style.cursor = h ? 'pointer' : ''; this.paint(); } this.on.hover(h, p); }
}
