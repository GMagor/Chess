// Chess rules and computer opponent. Runs on the page (rules) and in a worker (thinking).
'use strict';
const EMPTY = 0, PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6; // black pieces are negative; squares are 0x88: rank*16+file
const DIR = { 2: [33, 31, 18, 14, -33, -31, -18, -14], 3: [17, 15, -17, -15], 4: [16, -16, 1, -1], 5: [17, 15, -17, -15, 16, -16, 1, -1], 6: [17, 15, -17, -15, 16, -16, 1, -1] };
const VAL = [0, 100, 320, 335, 500, 975, 0];
const PST = { // written from white's side, rank 8 first
  1: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 22, 22, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -22, -22, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  2: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  3: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  4: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  5: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  6: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  7: [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50]
};
let seed = 20260101; const rnd32 = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0 };
const ZL = Array.from({ length: 13 }, () => Int32Array.from({ length: 128 }, rnd32)), ZH = Array.from({ length: 13 }, () => Int32Array.from({ length: 128 }, rnd32)), ZC = Int32Array.from({ length: 32 }, rnd32), ZE = Int32Array.from({ length: 256 }, rnd32), ZS = [rnd32(), rnd32()];
// move = from | to<<7 | promo<<14 | flag<<17 ; flags: 1 en passant, 2 castling, 3 double step
const FROM = m => m & 127, TO = m => m >> 7 & 127, PROMO = m => m >> 14 & 7, FLAG = m => m >> 17;
const CR = new Uint8Array(128).fill(15); CR[4] = 12; CR[7] = 14; CR[0] = 13; CR[116] = 3; CR[119] = 11; CR[112] = 7;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

class Chess {
  constructor(fen = START) {
    this.b = new Int8Array(128); this.h = []; this.kings = { 1: 4, '-1': 116 }; const [p, s, c, e, hm] = fen.split(' '); let r = 7, f = 0;
    for (const ch of p) { if (ch === '/') { r--; f = 0 } else if (ch > '0' && ch < '9') f += +ch; else { const t = 'pnbrqk'.indexOf(ch.toLowerCase()) + 1, w = ch !== ch.toLowerCase() ? 1 : -1; this.b[r * 16 + f] = t * w; if (t === KING) this.kings[w] = r * 16 + f; f++ } }
    this.side = s === 'b' ? -1 : 1; this.cr = [...c].reduce((a, x) => a | ({ K: 1, Q: 2, k: 4, q: 8 }[x] || 0), 0); this.ep = e && e !== '-' ? (e.charCodeAt(1) - 49) * 16 + e.charCodeAt(0) - 97 : -1; this.half = +hm || 0; this.lo = this.hi = 0; for (let i = 0; i < 128; i++) if (this.b[i]) { this.lo ^= ZL[this.b[i] + 6][i]; this.hi ^= ZH[this.b[i] + 6][i] } if (this.side < 0) { this.lo ^= ZS[0]; this.hi ^= ZS[1] }
  }
  key() { return (this.lo ^ ZC[this.cr] ^ (this.ep < 0 ? 0 : ZE[this.ep])) | 0 }
  attacked(s, by) {
    const b = this.b; let t = s - 16 * by; if (!((t - 1) & 0x88) && b[t - 1] === by) return true; if (!((t + 1) & 0x88) && b[t + 1] === by) return true;
    for (const d of DIR[2]) if (!((s + d) & 0x88) && b[s + d] === 2 * by) return true;
    for (let i = 0; i < 8; i++) { const d = DIR[5][i], q = i < 4 ? 3 : 4; t = s + d; if (!(t & 0x88) && b[t] === 6 * by) return true; while (!(t & 0x88)) { const p = b[t]; if (p) { if (p === q * by || p === 5 * by) return true; break } t += d } } return false
  }
  check(side = this.side) { return this.attacked(this.kings[side], -side) }
  gen(caps) {
    const b = this.b, s = this.side, L = [];
    for (let r = 0; r < 128; r += 16) for (let i = r; i < r + 8; i++) {
      const p = b[i] * s; if (p <= 0) continue;
      if (p === PAWN) {
        const last = s > 0 ? 112 : 0, home = s > 0 ? 16 : 96; let t = i + 16 * s;
        const put = (t, fl) => { if ((t & 112) === last) { L.push(i | t << 7 | 5 << 14); if (!caps) L.push(i | t << 7 | 4 << 14, i | t << 7 | 3 << 14); L.push(i | t << 7 | 2 << 14) } else L.push(i | t << 7 | fl << 17) };
        if (!(t & 0x88) && !b[t]) { if (!caps || (t & 112) === last) put(t, 0); if (!caps && (i & 112) === home && !b[t + 16 * s]) L.push(i | (t + 16 * s) << 7 | 3 << 17) }
        for (const d of [-1, 1]) { const q = t + d; if (q & 0x88) continue; if (b[q] * s < 0) put(q, 0); else if (q === this.ep) L.push(i | q << 7 | 1 << 17) }
      } else {
        const slide = p !== KNIGHT && p !== KING; for (const d of DIR[p]) { let t = i + d; while (!(t & 0x88)) { const q = b[t] * s; if (q > 0) break; if (q < 0 || !caps) L.push(i | t << 7); if (q || !slide) break; t += d } }
        if (p === KING && !caps) { const k = s > 0 ? this.cr & 3 : this.cr >> 2, a = s > 0 ? 4 : 116; if (i === a && k && !this.attacked(a, -s)) { if (k & 1 && !b[a + 1] && !b[a + 2] && !this.attacked(a + 1, -s)) L.push(a | (a + 2) << 7 | 2 << 17); if (k & 2 && !b[a - 1] && !b[a - 2] && !b[a - 3] && !this.attacked(a - 1, -s)) L.push(a | (a - 2) << 7 | 2 << 17) } }
      }
    } return L
  }
  put(i, p) { const o = this.b[i]; if (o) { this.lo ^= ZL[o + 6][i]; this.hi ^= ZH[o + 6][i] } this.b[i] = p; if (p) { this.lo ^= ZL[p + 6][i]; this.hi ^= ZH[p + 6][i] } }
  make(m) { // false if it leaves the king in check
    const f = m & 127, t = m >> 7 & 127, fl = m >> 17, pr = m >> 14 & 7, s = this.side, p = this.b[f], c = this.b[t]; this.h.push([m, c, this.cr, this.ep, this.half, this.lo, this.hi]);
    this.put(f, 0); this.put(t, pr ? pr * s : p); if (fl === 1) this.put(t - 16 * s, 0); if (fl === 2) { const k = t > f; const a = k ? t + 1 : t - 2, z = k ? t - 1 : t + 1; this.put(z, this.b[a]); this.put(a, 0) }
    if (p === KING * s) this.kings[s] = t; this.cr &= CR[f] & CR[t]; this.ep = fl === 3 ? f + 16 * s : -1; this.half = p === s || c ? 0 : this.half + 1; this.side = -s; this.lo ^= ZS[0]; this.hi ^= ZS[1];
    if (this.attacked(this.kings[s], -s)) { this.undo(); return false } return true
  }
  undo() { const [m, c, cr, ep, half, lo, hi] = this.h.pop(), f = m & 127, t = m >> 7 & 127, fl = m >> 17, s = -this.side, b = this.b; b[f] = m >> 14 & 7 ? s : b[t]; b[t] = c; if (fl === 1) b[t - 16 * s] = -s; if (fl === 2) { const k = t > f, a = k ? t + 1 : t - 2, z = k ? t - 1 : t + 1; b[a] = b[z]; b[z] = 0 } if (b[f] === KING * s) this.kings[s] = f; this.side = s; this.cr = cr; this.ep = ep; this.half = half; this.lo = lo; this.hi = hi; return m }
  legal() { return this.gen().filter(m => { if (this.make(m)) { this.undo(); return true } return false }) }
  reps() { let n = 1; for (let i = this.h.length - 2; i >= 0 && i >= this.h.length - this.half; i -= 2) if (this.h[i][5] === this.lo && this.h[i][6] === this.hi) n++; return n }
  bare() { let n = 0, bi = []; for (let i = 0; i < 128; i++) if (!(i & 0x88) && this.b[i]) { const p = Math.abs(this.b[i]); if (p === KING) continue; if (p === PAWN || p >= ROOK) return false; n++; if (p === BISHOP) bi.push((i >> 4) + (i & 7) & 1) } return n < 2 || bi.length === n && bi.every(x => x === bi[0]) }
  status() { const c = this.check(); if (!this.legal().length) return c ? 'mate' : 'stalemate'; if (this.half >= 100) return 'fifty'; if (this.reps() >= 3) return 'repetition'; if (this.bare()) return 'material'; return c ? 'check' : 'play' }
  san(m) { const n = i => 'abcdefgh'[i & 7] + ((i >> 4) + 1), f = FROM(m), t = TO(m), p = Math.abs(this.b[f]); let s; if (FLAG(m) === 2) s = t > f ? 'O-O' : 'O-O-O'; else { const cap = this.b[t] || FLAG(m) === 1; if (p === PAWN) s = (cap ? 'abcdefgh'[f & 7] + 'x' : '') + n(t) + (PROMO(m) ? '=' + ' NBRQ'[PROMO(m) - 1] : ''); else { const o = this.legal().filter(q => TO(q) === t && FROM(q) !== f && this.b[FROM(q)] === this.b[f]); let d = ''; if (o.length) d = o.every(q => (FROM(q) & 7) !== (f & 7)) ? 'abcdefgh'[f & 7] : o.every(q => FROM(q) >> 4 !== f >> 4) ? String((f >> 4) + 1) : n(f); s = ' NBRQK'[p - 1] + d + (cap ? 'x' : '') + n(t) } } this.make(m); const st = this.status(); this.undo(); return s + (st === 'mate' ? '#' : this.make(m) && (this._c = this.check(), this.undo(), this._c) ? '+' : '') }
}

function evaluate(g) { // centipawns for the side to move
  const b = g.b; let mg = 0, eg = 0, ph = 0; const wp = [0, 0, 0, 0, 0, 0, 0, 0], bp = [0, 0, 0, 0, 0, 0, 0, 0], wl = [9, 9, 9, 9, 9, 9, 9, 9], bl = [-1, -1, -1, -1, -1, -1, -1, -1], list = []; let wb = 0, bb = 0;
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) { const p = b[r * 16 + f]; if (!p) continue; list.push(r * 16 + f); if (p === 1) { wp[f]++; if (r < wl[f]) wl[f] = r } else if (p === -1) { bp[f]++; if (r > bl[f]) bl[f] = r } else if (p === 3) wb++; else if (p === -3) bb++ }
  for (const i of list) {
    const p = b[i], s = p > 0 ? 1 : -1, t = p * s, r = i >> 4, f = i & 7, q = s > 0 ? (7 - r) * 8 + f : r * 8 + f; let m = VAL[t] + PST[t][q], e = t === KING ? PST[7][q] : m;
    if (t === PAWN) { const own = s > 0 ? wp : bp, adv = s > 0 ? r : 7 - r; if (own[f] > 1) { m -= 8; e -= 14 } if (!(own[f - 1] || own[f + 1])) { m -= 10; e -= 12 } let pass = true; for (let k = f - 1; k <= f + 1; k++) if (k >= 0 && k < 8 && (s > 0 ? bl[k] > r : wl[k] < r)) pass = false; if (pass) { m += adv * adv * 1.5; e += adv * adv * 3.4 } e += adv * 3 }
    else if (t !== KING) { ph += t === QUEEN ? 4 : t === ROOK ? 2 : 1; let mob = 0; if (t !== QUEEN) for (const d of DIR[t]) { let k = i + d; while (!(k & 0x88)) { if (b[k] * s > 0) break; mob++; if (b[k] || t === KNIGHT) break; k += d } } mob = t === QUEEN ? 0 : t === ROOK ? mob * 2 : mob * 4 - 12; m += mob; e += mob; if (t === ROOK && !(s > 0 ? wp : bp)[f]) { m += (s > 0 ? bp : wp)[f] ? 10 : 20; e += 8 } }
    else { let sh = 0; const own = s > 0 ? wp : bp; for (let k = Math.max(0, f - 1); k <= Math.min(7, f + 1); k++) if (!own[k]) sh -= 14; if (r === (s > 0 ? 0 : 7)) for (let k = -1; k <= 1; k++) if (b[i + 16 * s + k] === s) sh += 9; m += sh }
    mg += s * m; eg += s * e
  }
  if (wb > 1) { mg += 25; eg += 40 } if (bb > 1) { mg -= 25; eg -= 40 } ph = Math.min(24, ph); return Math.round((mg * ph + eg * (24 - ph)) / 24) * g.side + 8;
}

const TB = 18, TK = new Int32Array(1 << TB), TH = new Int32Array(1 << TB), TM = new Int32Array(1 << TB), TS = new Int16Array(1 << TB), TD = new Int8Array(1 << TB), TF = new Uint8Array(1 << TB);
class Search {
  constructor(g) { this.g = g; this.n = 0; this.kill = Array.from({ length: 64 }, () => [0, 0]); this.hist = new Int32Array(128 * 128) }
  order(L, tt, ply) { const b = this.g.b, k = this.kill[ply] || [0, 0], S = L.map(m => { if (m === tt) return 1e9; const v = Math.abs(b[TO(m)]); if (v || PROMO(m) || FLAG(m) === 1) return 1e7 + (v || 1) * 100 - Math.abs(b[FROM(m)]) + PROMO(m) * 90; return m === k[0] ? 9e6 : m === k[1] ? 8e6 : this.hist[FROM(m) << 7 | TO(m)] }); return L.map((m, i) => i).sort((x, y) => S[y] - S[x]).map(i => L[i]) }
  quiet(a, z, ply) { if ((++this.n & 1023) === 0 && Date.now() > this.end) throw 0; const g = this.g, e = evaluate(g); if (e >= z) return e; if (e > a) a = e; if (ply > 40) return e; for (const m of this.order(g.gen(true), 0, 63)) { if (e + VAL[Math.abs(g.b[TO(m)])] + 200 + (PROMO(m) ? 800 : 0) < a) continue; if (!g.make(m)) continue; const v = -this.quiet(-z, -a, ply + 1); g.undo(); if (v >= z) return v; if (v > a) a = v } return a }
  ab(d, a, z, ply, nul) {
    const g = this.g, ck = g.check(); if (ck) d++; if (d <= 0 || ply > 40) return this.quiet(a, z, ply); if ((++this.n & 1023) === 0 && Date.now() > this.end) throw 0;
    if (g.half >= 100) return 0; for (let i = g.h.length - 2, c = 0; i >= 0 && c < g.half; i -= 2, c += 2) if (g.h[i][5] === g.lo && g.h[i][6] === g.hi) return 0;
    const k = g.key(), i = k & (1 << TB) - 1; let tt = 0; if (TK[i] === k && TH[i] === g.hi) { tt = TM[i]; if (TD[i] >= d) { let s = TS[i]; if (s > 29000) s -= ply; else if (s < -29000) s += ply; if (TF[i] === 0 || TF[i] === 1 && s >= z || TF[i] === 2 && s <= a) return s } }
    if (nul && !ck && d >= 3 && z < 29000) { let big = 0; for (let r = 0; r < 128 && !big; r += 16) for (let j = r; j < r + 8; j++) { const p = g.b[j] * g.side; if (p > 1 && p < 6) { big = 1; break } } if (big && evaluate(g) >= z) { const ep = g.ep, h = g.half; g.ep = -1; g.half = 0; g.side = -g.side; g.lo ^= ZS[0]; g.hi ^= ZS[1]; let v; try { v = -this.ab(d - 3, -z, -z + 1, ply + 1, false) } finally { g.side = -g.side; g.lo ^= ZS[0]; g.hi ^= ZS[1]; g.ep = ep; g.half = h } if (v >= z) return z } }
    let best = -32000, bm = 0, a0 = a, c = 0;
    for (const m of this.order(g.gen(), tt, ply)) { const q = !g.b[TO(m)] && !PROMO(m); if (!g.make(m)) continue; c++; let v; if (c === 1) v = -this.ab(d - 1, -z, -a, ply + 1, true); else { const red = d >= 3 && c > 4 && q && !ck ? (c > 12 ? 2 : 1) : 0; v = -this.ab(d - 1 - red, -a - 1, -a, ply + 1, true); if (v > a && (red || v < z)) v = -this.ab(d - 1, -z, -a, ply + 1, true) } g.undo(); if (v > best) { best = v; bm = m } if (v > a) a = v; if (a >= z) { if (q) { const K = this.kill[ply]; if (K && K[0] !== m) { K[1] = K[0]; K[0] = m } this.hist[FROM(m) << 7 | TO(m)] += d * d } break } }
    if (!c) return ck ? -30000 + ply : 0; TK[i] = k; TH[i] = g.hi; TM[i] = bm; TD[i] = d; TF[i] = best >= z ? 1 : best <= a0 ? 2 : 0; TS[i] = best > 29000 ? best + ply : best < -29000 ? best - ply : best; return best
  }
  root(L, d, full) { let a = -32000, best = 0; const out = []; for (const m of L) { this.g.make(m); let v; if (full || !best) v = -this.ab(d - 1, -32000, full ? 32000 : -a, 1, true); else { v = -this.ab(d - 1, -a - 1, -a, 1, true); if (v > a) v = -this.ab(d - 1, -32000, -a, 1, true) } this.g.undo(); out.push([m, v]); if (v > a) { a = v; best = m } } return { best, score: a, out } }
}
const LEVELS = [null, { depth: 1, noise: 170, wild: .3 }, { depth: 2, noise: 70, wild: .06 }, { depth: 3, noise: 18 }, { ms: 900, max: 7 }, { ms: 3000, max: 40 }];
function think(moves, level, fen) {
  const g = new Chess(fen); for (const m of moves) g.make(m); const len = g.h.length, L = g.legal(), o = LEVELS[level], s = new Search(g); if (L.length < 2) return L[0]; s.end = Infinity;
  for (let i = L.length; i > 1;) { const j = Math.random() * i-- | 0;[L[i], L[j]] = [L[j], L[i]] }
  if (o.depth) { if (Math.random() < o.wild) return L[0]; const r = s.root(L, o.depth, true); let best = -1e9, bm = 0; for (const [m, v] of r.out) { const e = v + (v > 29000 ? 1e5 : Math.random() * o.noise); if (e > best) { best = e; bm = m } } return bm }
  const t0 = Date.now(); s.end = t0 + o.ms; let order = s.order(L, 0, 0), bm = order[0]; if (len < 2) { const book = g.side > 0 ? [[20, 52], [19, 51], [6, 37], [18, 50]] : null; if (book) { const [f, t] = book[Math.random() * book.length | 0], m = L.find(x => FROM(x) === f && TO(x) === t); if (m) return m } }
  for (let d = 1; d <= o.max; d++) { try { const r = s.root(order, d); bm = r.best; order = [bm, ...order.filter(m => m !== bm)]; this_depth = d; if (Math.abs(r.score) > 29000) break } catch (e) { if (e !== 0) throw e; break } if (Date.now() - t0 > o.ms * .55) break }
  return bm
}
let this_depth = 0;
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = e => { const { id, moves, level, fen } = e.data; self.postMessage({ id, move: think(moves, level, fen) }) };
