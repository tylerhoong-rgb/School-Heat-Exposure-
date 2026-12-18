// Tiny made-up sounds. Off until someone turns them on, because classrooms.
let ctx, on = false;
export function toggle() { on = !on; if (on) { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); blip('pop'); } return on; }
const tone = (f, f2, t, d, v = .12, type = 'sine') => { const o = ctx.createOscillator(), g = ctx.createGain(), n = ctx.currentTime + t; o.type = type; o.frequency.setValueAtTime(f, n); o.frequency.exponentialRampToValueAtTime(f2, n + d); g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(.0001, n + d); o.connect(g).connect(ctx.destination); o.start(n); o.stop(n + d); };
export function blip(k) { if (!on) return; if (k === 'pop') tone(260, 720, 0, .12); else if (k === 'drip') tone(1100, 380, 0, .1, .08); else if (k === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, f, i * .09, .18, .09, 'triangle')); else if (k === 'no') tone(240, 120, 0, .3, .1, 'triangle'); }
