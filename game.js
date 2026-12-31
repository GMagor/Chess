// Game flow: board state, input, camera, battles, sound, menus.
'use strict';
{
  const $ = i => document.getElementById(i), KIND = [null, 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'], touch = matchMedia('(pointer:coarse)').matches, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const NAMES_L = [null, ['Page', 'Often blunders. Good for learning how the pieces move.'], ['Squire', 'Sees simple captures but misses plans.'], ['Knight', 'Thinks three moves deep and punishes loose pieces.'], ['Champion', 'A solid opponent that thinks for about a second.'], ['Grandmaster', 'Its best game: up to three seconds on every move.']];
  const KEY = 'living-chess-v1'; let store = {}; try { store = JSON.parse(localStorage.getItem(KEY)) || {} } catch (e) { }
  const S = { mode: 'ai', level: 2, side: 1, me: 1, battles: true, sound: true, flat: true, flip: 0, moves: [], net: null, gid: null, ...store };
  const NET = { role: null, code: null, peer: null, conn: null, on: false, pid: '', tries: 0, inbound: null, waiting: false, stop: false, seen: false, lostT: 0 }; // the link to the other phone
  const state = () => ({ mode: S.mode, level: S.level, side: S.side, me: S.me, battles: S.battles, sound: S.sound, flat: S.flat, flip: S.flip, cam: S.cam, moves: S.moves, net: S.net, gid: S.gid });
  const save = () => { if (NET.role === 'guest') return; try { localStorage.setItem(KEY, JSON.stringify(state())) } catch (e) { } }; window.claude?.hot?.snapshot?.(state);
  let R, FIG, G = new Chess(), men = [], sel = -1, legal = [], busy = true, playing = false, over = false, token = 0, last = null, cursor = -1, T = 0, slow = 1, slowT = 0, shake = 0, focus = null, skipping = false, parts = [], cheer = 0, attract = true;
  const hl = new Float32Array(64), X = s => (3.5 - (s & 7)) * TILE, Z = s => ((s >> 4) - 3.5) * TILE, home = c => c > 0 ? 0 : Math.PI, h64 = s => (s >> 4) * 8 + (s & 7);

  // ---- tweens driven by the frame clock
  const jobs = new Set();
  const run = (dur, f) => new Promise(r => { const j = { t: 0, dur, f, r, k: token }; jobs.add(j) });
  const wait = d => run(d, () => { });
  function stepJobs(dt) { for (const j of [...jobs]) { if (j.k !== token) { jobs.delete(j); continue } j.t = skipping ? j.dur : Math.min(j.dur, j.t + dt); j.f(j.t / j.dur, j.t); if (j.t >= j.dur) { jobs.delete(j); j.r() } } }

  // ---- pieces
  let serial = 0;
  function man(sq, v) { const kind = KIND[Math.abs(v)], c = Math.sign(v), F = FIG[kind]; return { sq, kind, c, x: X(sq), y: 0, z: Z(sq), ry: home(c), pose: null, ph: (serial++ * 2.399) % 6.28, bones: new Float32Array(360), fade: 1, dis: 0, pal: palette(kind, c, sq & 7), eye: F.eye, eyeS: F.eyeS, tint: [0, 0, 0], glow: 0, near: 0, sc: { pawn: 1.03, knight: 1.07, bishop: 1.12, rook: 1.14, queen: 1.14, king: 1.2 }[kind] } }
  function rebuild() { men = []; for (let i = 0; i < 128; i++) if (!(i & 0x88) && G.b[i]) men.push(man(i, G.b[i])) }
  const at = s => men.find(m => m.sq === s && !m.dead);

  // ---- particles
  function burst(p, n, o = {}) { for (let i = 0; i < n && parts.length < 650; i++) { const a = Math.random() * 6.28, u = Math.random() * 2 - 1, q = Math.sqrt(1 - u * u), v = (o.v || 3) * (.3 + Math.random()); const l = (o.life || .6) * (.5 + Math.random()); parts.push({ x: p[0] + (Math.random() - .5) * (o.spread || 0), y: p[1] + (Math.random() - .5) * (o.spread || 0), z: p[2] + (Math.random() - .5) * (o.spread || 0), vx: Math.cos(a) * q * v, vy: u * v * (o.vy ?? 1) + (o.up || 0), vz: Math.sin(a) * q * v, g: 0, grav: o.grav ?? 7, size: (o.size || .035) * (.6 + Math.random() * .8), life: l, max: l, grow: o.grow || 0, smoke: o.smoke || 0, drag: o.drag || 0, r: o.c?.[0] ?? 1.6, g: o.c?.[1] ?? .8, b: o.c?.[2] ?? .25 }) } }
  const sparks = p => { burst(p, 46, { v: 3.6, size: .03, c: [2, 1.2, .45] }); burst(p, 3, { v: .1, size: .42, life: .16, grav: 0, c: [1.4, 1.1, .7] }) };
  const dust = (p, n = 16) => burst(p, n, { v: 1.1, vy: .3, size: .22, life: .9, grav: -.15, grow: 1.6, smoke: .22, drag: 2, c: [.15, .13, .105], spread: .3 });
  const holy = (p, c, n = 40) => burst(p, n, { v: 2, size: .07, life: .8, grav: -1.2, c: c > 0 ? [.5, .9, 2] : [2, .35, .25], spread: .2 });
  function stepParts(dt) { parts = parts.filter(p => { p.life -= dt; if (p.life <= 0) return false; const k = Math.exp(-p.drag * dt); p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < .01) { p.y = .01; p.vy *= -.35; p.vx *= .6; p.vz *= .6 } return true }) }

  // ---- sound, synthesised
  let ac, master, noiseB;
  const audio = () => { if (!S.sound) return null; if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); const c = ac.createDynamicsCompressor(); master = ac.createGain(); master.gain.value = .55; master.connect(c); c.connect(ac.destination); noiseB = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 } catch (e) { return null } } if (ac.state === 'suspended') ac.resume().catch(() => { }); return ac };
  const tone = (f, d, v, type = 'sine', t = 0, f2) => { if (!audio()) return; const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime + t; o.type = type; o.frequency.setValueAtTime(f, s); if (f2) o.frequency.exponentialRampToValueAtTime(f2, s + d); g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(v, s + .006); g.gain.exponentialRampToValueAtTime(.0004, s + d); o.connect(g).connect(master); o.start(s); o.stop(s + d + .02) };
  const hiss = (d, v, f, q = 1, t = 0, f2, type = 'bandpass') => { if (!audio()) return; const n = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(), s = ac.currentTime + t; n.buffer = noiseB; n.loop = true; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, s); if (f2) b.frequency.exponentialRampToValueAtTime(f2, s + d); g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(v, s + Math.min(.03, d / 4)); g.gain.exponentialRampToValueAtTime(.0004, s + d); n.connect(b).connect(g).connect(master); n.start(s, Math.random()); n.stop(s + d + .02) };
  const FX = {
    clang() { const f = 900 + Math.random() * 500; [1, 1.483, 2.31, 3.17, 4.41].forEach((m, i) => tone(f * m, .7 - i * .1, .12 / (i + 1), 'triangle')); hiss(.08, .35, 5000, .7) }, thud() { tone(120, .3, .7, 'sine', 0, 42); hiss(.16, .4, 400, .8) }, boom() { tone(90, .7, .9, 'sine', 0, 28); hiss(.5, .5, 220, .6, 0, 80) },
    swish() { hiss(.26, .28, 900, 1.2, 0, 3200) }, step(k) { k === 'knight' ? (tone(210, .05, .16, 'square', 0, 90), tone(180, .05, .12, 'square', .09, 80)) : k === 'rook' ? (tone(80, .12, .32, 'sine', 0, 45), hiss(.06, .1, 2600, 1)) : hiss(.07, .1, 700, .9) },
    magic() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, .7, .09, 'sine', i * .05)); hiss(.8, .12, 3000, 3, 0, 7000) }, neigh() { tone(900, .5, .1, 'sawtooth', 0, 420); tone(1250, .45, .06, 'sawtooth', .04, 600) }, pick() { tone(420, .1, .13, 'triangle') }, bad() { tone(170, .14, .14, 'triangle') },
    horn(a = [196, 261, 392]) { a.forEach((f, i) => { tone(f, .55, .12, 'sawtooth', i * .16); tone(f * 1.003, .55, .1, 'sawtooth', i * .16) }) }, fade() { hiss(.9, .16, 1800, 1, 0, 5200) }
  };

  // ---- screen layout: the 3D scene fills the page, or shares it with the flat board
  let W = innerWidth, H = innerHeight, vx = 0, vy = 0;
  const bottom = () => S.mode === 'ai' || S.mode === 'net' ? S.me : S.flip ? G.side : 1; // which army sits at the near edge of the flat board
  const flatOn = () => S.flat && !attract;
  function layout() {
    const w = innerWidth, h = innerHeight, on = flatOn(), st = document.body.style, set = (k, v) => st.setProperty('--' + k, v + 'px'), sb = safe('--sb'), bar = 58; document.body.classList.toggle('flat', on); $('flat').hidden = !on; W = w; H = h; vx = vy = 0;
    if (on) { if (w > h * 1.05) { const s = Math.floor(Math.min(h - bar - sb - 10, w * .58)), px = w - s - 16, py = Math.max(8, Math.floor((h - s - bar - sb) / 2)); W = px - 16; set('fx', px); set('fy', py); set('fs', s); set('bx', px); set('bw', s); set('by', py + s + 4) } else { const s = Math.floor(Math.min(w, h - bar - sb - (w > 500 ? Math.max(200, h * .27) : Math.max(150, h * .22)))); H = h - s - bar - sb; set('fx', (w - s) / 2); set('fy', H); set('fs', s); set('bx', 0); set('bw', w); set('by', H + s + 2) } }
    set('vx', vx); set('vy', vy); set('vw', W); set('vh', H); const c = $('cv').style; c.left = vx + 'px'; c.top = vy + 'px'; c.width = W + 'px'; c.height = H + 'px'; fit()
  }
  const safe = v => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;visibility:hidden;height:var(' + v + ')'; document.body.append(d); const h = d.offsetHeight; d.remove(); return h };

  // ---- camera
  const cam = { yaw: Math.PI, pitch: 1, zoom: 1, dist: 14, cur: null, fit: 14 }, fovBase = () => W / H < .8 ? .86 : .62;
  const orbit = (yaw, pitch, d, c = [0, .35, 0]) => [c[0] + Math.sin(yaw) * Math.cos(pitch) * d, c[1] + Math.sin(pitch) * d, c[2] + Math.cos(yaw) * Math.cos(pitch) * d];
  function fit() { // smallest distance that keeps the whole board clear of the panels
    const asp = W / H, on = flatOn(), f = fovBase(), h = 4.55 * TILE, hx = (asp < .8 ? 4.16 : 4.55) * TILE, top = 1 - 2 * (on ? 34 : asp > 1.3 ? 26 : 84) / H, bot = -1 + 2 * (on ? 6 : asp > 1.3 ? 74 : 92) / H; cam.pitch0 = asp < .8 ? 1.1 : asp < 1.3 ? .9 : .78;
    for (let d = 8; d < 40; d += .25) { const e = orbit(0, cam.pitch0, d), V = M4.mul(M4.persp(f, asp, .1, 100), M4.look(e, [0, .35, 0], [0, 1, 0])); let ok = true; for (const x of [-hx, hx]) for (const [z, y] of [[-h, 1.7], [h, 0]]) { const w = V[3] * x + V[7] * y + V[11] * z + V[15], px = (V[0] * x + V[4] * y + V[8] * z + V[12]) / w, py = (V[1] * x + V[5] * y + V[9] * z + V[13]) / w; if (Math.abs(px) > .985 || py > top || py < bot) ok = false } if (ok) { cam.fit = d; break } } if (!cam.touched) cam.pitch = cam.pitch0
  }
  addEventListener('resize', layout);
  // the 3D view only turns when a player turns it; their position is remembered
  const viewFor = () => S.mode === 'ai' || S.mode === 'net' ? S.me : 1, keepView = () => { S.cam = { yaw: yawT, pitch: cam.pitch, zoom: cam.zoom, touched: !!cam.touched, side: viewFor() }; save() };
  let yawT = Math.PI; const faceView = (c, now) => { yawT = c > 0 ? Math.PI : 0; if (now) cam.yaw = yawT };
  function camera(dt) {
    let want; if (focus) { want = { ...focus } } else if (attract) { const p = innerWidth < 760, s = Math.sin(T * .16); want = { eye: [s * 1.1, 1.75, p ? -.15 : -.5], at: [p ? 0 : -1.15, p ? .62 : 1.25, Z(4)], fov: .72 } }
    else { let d = yawT - cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); if (!cam.drag) cam.yaw += (Math.abs(d) > 3.1 ? 3.1 : d) * (1 - Math.exp(-dt * 3.2)); want = { eye: orbit(cam.yaw, cam.pitch, cam.fit * cam.zoom), at: [0, .35, 0], fov: fovBase() } }
    if (!cam.cur) cam.cur = want; const k = cam.drag ? 1 : 1 - Math.exp(-dt * (focus ? 3.4 : 2.9)); cam.cur = { eye: V3.mix(cam.cur.eye, want.eye, k), at: V3.mix(cam.cur.at, want.at, k), fov: cam.cur.fov + (want.fov - cam.cur.fov) * k };
    const c = { ...cam.cur }; if (shake > .001 && !calm) { const s = shake * .12; c.eye = c.eye.map((v, i) => v + Math.sin(T * 71 + i * 2.1) * s); shake *= Math.exp(-dt * 7) } return c
  }

  // ---- frame
  let prev = 0, slowN = 0, acc = 0, frames = 0, odd = false;
  function frame(now) {
    requestAnimationFrame(frame); let dt = Math.min(.05, (now - prev) / 1000 || .016); const raw = now - prev;
    if (touch && !jobs.size && !focus && !cam.drag && !attract && raw < 24) return; prev = now;
    if (document.hidden) return; tick(dt);
    if (raw < 200) { acc += raw; frames++; if (frames >= 45) { const a = acc / frames; if (a > (touch && !jobs.size ? 42 : 30)) degrade(); acc = frames = 0 } }
  }
  let dq = 0; function degrade() { const steps = [() => R.scale = .82, () => R.quality(1), () => R.scale = .66, () => R.quality(0), () => R.scale = .5]; if (dq < steps.length) steps[dq++]() }
  function tick(real) {
    if (slowT > 0) { slowT -= real; if (slowT <= 0) slow = 1 } const dt = real * slow; T += dt; stepJobs(dt); stepParts(dt); const c = camera(real);
    for (const m of men) {
      let tgt = attract && m.kind === 'pawn' && m.c > 0 && Math.abs((m.sq & 7) - 3.5) < 3 ? 0 : 1; if (focus && !m.act) { const d = V3.sub(focus.at, c.eye), L = Math.hypot(...d), v = [m.x - c.eye[0], .9 - c.eye[1], m.z - c.eye[2]], t = V3.dot(v, d) / L; const q = V3.sub(v, V3.mul(d, t / L)), r = Math.hypot(q[0], q[1] * .55, q[2]); if (t < L + .5 && r < .75 + .55 * Math.max(0, t / L)) tgt = 0; if (Math.hypot(m.x - focus.at[0], m.z - focus.at[2]) < 1.05 || Math.hypot(m.x - c.eye[0], m.z - c.eye[2]) < 2.2) tgt = 0 }
      if (!m.appear) m.fade += (tgt - m.fade) * (1 - Math.exp(-real * 9)); if (m.fade > .985) m.fade = 1; let p = m.pose || idle(m.kind, T, m.ph);
      if (cheer && m.c === cheer && !m.pose) { const k = .5 + .5 * Math.sin(T * 5 + m.ph); p = plus(p, { uaR: [-118 - 26 * k, 0, -14], faR: [-10, 0, 0], haR: [20, 0, 0], head: [-10, 0, 0] }) }
      if (m.sq === sel && !m.pose) { p = plus(p, { uaR: [-22, 0, 0], chest: [-3, 0, 0], root: [0, 0, 0] }); m.tint = [.16, .11, .03] } else m.tint = [0, 0, 0];
      solve(FIG[m.kind].piv, p, [m.x, m.y, m.z], m.ry, m.sc, m.bones); m.near = m.act && focus ? 1 : 0
    }
    marks(); marks2(); R.draw({ figs: men, cam: c, hl, t: T, parts, focus: focus ? focus.at : null, low: touch && !focus })
  }
  function marks() {
    hl.fill(0); if (attract) return; if (last) { hl[h64(FROM(last))] = 4; hl[h64(TO(last))] = 4 } if (G.check() && !busy) hl[h64(G.kings[G.side])] = 5;
    if (sel >= 0) { hl[h64(sel)] = 1; for (const m of legal) if (FROM(m) === sel) hl[h64(TO(m))] = G.b[TO(m)] || FLAG(m) === 1 ? 3 : 2 } if (cursor >= 0 && !hl[h64(cursor)]) hl[h64(cursor)] = 6; else if (cursor >= 0 && hl[h64(cursor)] === 4) hl[h64(cursor)] = 6
  }

  // ---- motion
  const ang = (a, b, t) => { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * t };
  async function turn(m, ry, d = .36) { const a = m.ry; if (Math.abs(Math.sin((ry - a) / 2)) < .02) return; await run(d, t => { m.ry = ang(a, ry, EASE.io(t)) }) }
  async function stride(m, x, z, o = {}) { // walk (or leap) from here to x,z
    const x0 = m.x, z0 = m.z, D = Math.hypot(x - x0, z - z0); if (D < .02) return; const ry = Math.atan2(x - x0, z - z0); if (!o.back) await turn(m, ry, .3);
    const sp = m.kind === 'knight' ? 2.6 : m.kind === 'rook' ? 1.6 : 1.85, dur = Math.max(.65, Math.min(3, D / sp)), n = Math.max(1, Math.round(D / (m.kind === 'knight' ? 1.5 : 1.05))), st = (o.back ? -1 : 1) * n * Math.PI; let foot = 0;
    await run(dur, t => { const e = t < .15 ? t * t / .3 / .925 : t > .85 ? 1 - (1 - t) ** 2 / .3 / .925 : (t - .075) / .85 * (1 - .0) , k = Math.max(0, Math.min(1, e)); m.x = x0 + (x - x0) * k; m.z = z0 + (z - z0) * k; if (o.arc) { m.x += Math.sin(k * Math.PI) * o.arc[0]; m.z += Math.sin(k * Math.PI) * o.arc[1] } const w = Math.min(1, t * 7, (1 - t) * 7); m.pose = blend(idle(m.kind, T, m.ph), walk(m.kind, k * st), w); if (o.leap) { m.y = Math.sin(k * Math.PI) * o.leap; m.pose = plus(m.pose, { body: [Math.cos(k * Math.PI) * -22, 0, 0], fl: [-30, 0, 0], fr: [-24, 0, 0], bl: [30, 0, 0], br: [26, 0, 0] }, w) } const f = Math.floor(k * n * (m.kind === 'knight' ? 2 : 1)); if (f > foot && !o.leap) { foot = f; if (!skipping) FX.step(m.kind) } });
    m.x = x; m.z = z; m.y = 0; m.pose = null; if (o.leap && !skipping) { dust([x, .05, z]); FX.thud(); shake = .4 }
  }
  const vanish = async m => { FX.fade(); await run(1.15, t => { m.dis = t; if (Math.random() < .7) burst([m.x + (Math.random() - .5) * .6, .15 + Math.random() * .5, m.z + (Math.random() - .5) * .6], 2, { v: .5, up: .8, grav: -.6, life: .9, size: .04, c: [1.8, .7, .2] }) }); m.dead = true; men = men.filter(q => q !== m) };

  async function battle(a, v) {
    const A = ATTACK[a.kind], dir = V3.norm([v.x - a.x, 0, v.z - a.z]), sep = Math.hypot(v.x - a.x, v.z - a.z), dist = A.dist * (a.kind === 'knight' || v.kind === 'knight' ? 1.12 : 1), sh = Math.max(0, dist - sep) / 2, vx = v.x + dir[0] * sh, vz = v.z + dir[2] * sh, ax = vx - dir[0] * dist, az = vz - dir[2] * dist, fa = Math.atan2(dir[0], dir[2]);
    a.act = v.act = 1; const asp = W / H, mid = [(ax + vx) / 2, .92, (az + vz) / 2], por = asp < .8; let side = Math.sin(cam.yaw - fa) >= 0 ? 1 : -1; const yaw = fa + side * (por ? 2.02 : 1.72), D = por ? 7 : 5.3;
    const view = (dy, d, p = .2) => focus = { eye: orbit(yaw + dy * side, p, d, mid), at: [mid[0], mid[1] - (por ? .05 : 0), mid[2]], fov: por ? .72 : .6 }; view(0, D); $('hud').classList.add('quiet'); $('skip').hidden = false; await wait(.75); // let the camera arrive before anyone moves
    const leap = a.kind === 'knight' && sep > 2; const p1 = leap ? stride(a, ax, az, { leap: 1.9 }) : sep >= dist ? stride(a, ax, az) : (async () => { await turn(a, fa, .16); await stride(a, ax, az, { back: 1 }) })();
    const p2 = (async () => { await wait(.1); await turn(v, fa + Math.PI, .35); if (sh) await stride(v, vx, vz, { back: 1 }) })(); await Promise.all([p1, p2]); a.ry = fa; v.ry = fa + Math.PI; await wait(.12);
    const tr = A.track(REST[a.kind]), par = plus(REST[v.kind], PARRY[v.kind]), fall = FALL[fallFor(v.kind, a.kind)](par), [h1, h2] = A.hit, fEnd = fall[fall.length - 1][0], end = Math.max(A.dur, h2 + fEnd + .25); let done = 0; const hitAt = y => [mid[0] + dir[0] * dist * .24, y, mid[2] + dir[2] * dist * .24];
    if (a.kind === 'knight') FX.neigh(); let bolt = -1;
    const pace = 1.25; await run(end * pace, (_, tt) => {
      const t = tt / pace;
      a.pose = sample(tr, t); if (a.kind === 'bishop') { a.glow = Math.max(0, 1 - Math.abs(t - h1) * 2.2, 1 - Math.abs(t - h2) * 1.4); if (Math.random() < .5 && a.glow > .2) { const g = bonePoint(a.bones, 9, [-.305, 1.94, .245]); holy(g, a.c, 2) } if (!skipping) for (const h of [h1, h2]) if (t > h - .2 && t < h) { const g = bonePoint(a.bones, 9, [-.305, 1.94, .245]), k = (t - h + .2) / .2; burst([g[0] + (v.x - g[0]) * k, g[1] + (1.15 - g[1]) * k, g[2] + (v.z - g[2]) * k], 7, { v: .5, size: .13, life: .3, grav: 0, c: a.c > 0 ? [.6, 1, 2] : [2, .4, .3] }) } }
      const base = REST[v.kind]; if (t < h1 - .28) v.pose = plus(idle(v.kind, T, v.ph), {}); else if (t < h2) { const u = t < h1 ? EASE.out((t - h1 + .28) / .28) : 1; let p = blend(base, par, u * (t > h1 + .35 ? 1 - .45 * Math.min(1, (t - h1 - .35) / .3) : 1)); const j = Math.max(0, 1 - (t - h1) / .3) * (t >= h1); v.pose = plus(p, { root: [0, 0, -.09 * j], chest: [-9 * j, 0, 0], spine: [-4 * j, 0, 0] }) } else v.pose = sample(fall, t - h2);
      if (done === 0 && t > h1 - .22) { done = 1; if (!skipping && A.fx !== 'light') FX.swish() }
      if (done === 1 && t >= h1) { done = 2; if (!skipping) { A.fx === 'light' ? (holy(hitAt(1.2), a.c), FX.magic()) : (sparks(hitAt(v.kind === 'knight' ? 1.15 : 1.2)), FX.clang()); shake = .5; view(por ? .25 : .5, D * .86, .14) } }
      if (done === 2 && t > h2 - .24) { done = 3; if (!skipping && A.fx !== 'light') FX.swish() }
      if (done === 3 && t >= h2) { done = 4; if (!skipping) { A.fx === 'light' ? (holy([v.x, 1.1, v.z], a.c, 90), FX.magic(), FX.boom()) : A.fx === 'quake' ? (dust([v.x, .1, v.z], 26), sparks(hitAt(.9)), FX.boom()) : (sparks(hitAt(1.1)), FX.clang()); shake = A.fx === 'quake' ? 1.3 : .9; if (!calm) { slow = .28; slowT = .42 } view(.2, D * .95, .24) } }
      if (done === 4 && t >= h2 + fEnd * .72) { done = 5; if (!skipping) { FX.thud(); dust([v.x - dir[0] * -.5, .06, v.z - dir[2] * -.5], 20); shake = .5 } }
      if (t >= A.dur && a.kind !== 'x') a.pose = plus(REST[a.kind], {});
    });
    a.pose = null; a.glow = 0; a.ry = fa; await vanish(v)
  }

  async function play(m, instant) {
    const f = FROM(m), t = TO(m), fl = FLAG(m), a = at(f), c = G.side, capSq = fl === 1 ? t - 16 * c : t, v = at(capSq) && G.b[capSq] ? at(capSq) : null, san = G.san(m), tk = token; sel = -1; busy = true; last = m; S.moves.push(m); sans.push(san); G.make(m); save(); hud(); sync2(m); if (S.mode === 'two' && S.flip) setTimeout(() => { if (tk === token) face2(bottom()) }, 480);
    a.sq = t; if (v) { v.dead = true; v.sq = -1 }
    if (v && S.battles) { await battle(a, v); if (tk !== token) return; await stride(a, X(t), Z(t)); await turn(a, home(c), .45); if (tk !== token) return; focus = null; $('skip').hidden = true; await wait(1.5) } // glide back to the players' own view
    else if (v) { a.act = 1; const q = vanish(v); await stride(a, X(t), Z(t), a.kind === 'knight' ? { leap: 1.7 } : {}); FX.clang(); await q }
    else if (fl === 2) { const k = t > f, r = at(k ? t + 1 : t - 2), rt = k ? t - 1 : t + 1; r.sq = rt; const p = stride(a, X(t), Z(t)); await wait(.25); await Promise.all([p, stride(r, X(rt), Z(rt), { arc: [0, -c * .95] })]); turn(r, home(c)) }
    else await stride(a, X(t), Z(t), a.kind === 'knight' ? { leap: 1.7 } : {});
    if (tk !== token) return; a.act = 0; focus = null; $('skip').hidden = true; $('hud').classList.remove('quiet');
    if (PROMO(m)) { FX.magic(); const n = man(t, PROMO(m) * c); n.dis = 1; n.ry = a.ry; men.push(n); a.dead = true; holy([a.x, .8, a.z], c, 90); await run(.7, u => { a.dis = u; n.dis = 1 - u }); n.dis = 0; men = men.filter(q => q !== a); await turn(n, home(c)) } else await turn(a, home(c), .45);
    skipping = false; if (tk !== token) return; next()
  }
  function next() {
    skipping = false; $('skip').hidden = true; const st = G.status(); legal = G.legal(); hud(st); if (!['play', 'check'].includes(st)) return finish(st); if (st === 'check') FX.horn([330, 330]);
    if (S.mode === 'ai' && G.side !== S.me) ai(); else if (S.mode === 'net' && G.side !== S.me) { busy = true; NET.waiting = true; netCatch() } else { NET.waiting = false; busy = false; const q = queued; queued = -1; if (q >= 0 && G.b[q] * G.side > 0) choose(q, q) }
  }

  // ---- computer
  let wk, wid = 0; const pend = new Map();
  function worker() { if (wk !== undefined) return wk; try { wk = new Worker('engine.js'); wk.onmessage = e => { pend.get(e.data.id)?.(e.data.move); pend.delete(e.data.id) }; wk.onerror = e => { e.preventDefault?.(); wk = null; for (const [, r] of pend) r(-1); pend.clear() } } catch (e) { wk = null } return wk }
  async function ai() {
    busy = true; const tk = token, t0 = performance.now(), w = worker(); let m = -1; if (w) m = await new Promise(r => { const id = ++wid; pend.set(id, r); setTimeout(() => { if (pend.delete(id)) r(-1) }, 9000); w.postMessage({ id, moves: S.moves, level: S.level }) });
    if (tk !== token) return; if (m === -1) { await new Promise(r => setTimeout(r, 60)); if (tk !== token) return; m = think(S.moves, S.level) } const left = 450 - (performance.now() - t0); if (left > 0) await new Promise(r => setTimeout(r, left)); if (tk !== token) return; play(m)
  }

  // ---- end of game
  async function finish(st) {
    over = true; busy = true; hud(st); const tk = token, win = -G.side; let h, p;
    if (st === 'mate') {
      const k = at(G.kings[G.side]); FX.horn([196, 261, 330, 392]); cheer = win; if (k) { k.act = 1; const d = Math.sin(k.ry + .5), e = Math.cos(k.ry + .5); focus = { eye: [k.x + d * 3.6, 1.55, k.z + e * 3.6], at: [k.x, .75, k.z], fov: .68 }; const f = FALL.knees(REST.king).slice(0, 4); await run(.95, (_, t) => { k.pose = sample(f, t) }); k.pose = f[3][1] }
      const you = S.mode === 'ai' ? (win === S.me ? 'You win' : 'The computer wins') : S.mode === 'net' ? (win === S.me ? 'You win' : 'The other player wins') : (win > 0 ? 'White wins' : 'Black wins'); h = you; p = 'Checkmate in ' + Math.ceil(S.moves.length / 2) + ' moves. The ' + (win > 0 ? 'black' : 'white') + ' king has fallen to his knees.'
    } else { h = 'A draw'; p = { stalemate: 'Stalemate: ' + (G.side > 0 ? 'White' : 'Black') + ' has no legal move.', fifty: 'Fifty moves passed without a capture or pawn move.', repetition: 'The same position came up three times.', material: 'Neither army has enough left to give checkmate.' }[st] }
    await wait(st === 'mate' ? 1.8 : .5); if (tk !== token) return; focus = null; skipping = false; await wait(st === 'mate' ? 1.2 : 0); if (tk !== token) return; $('again').textContent = S.mode === 'net' ? 'Play again, armies swap' : 'Play again'; $('etitle').textContent = h; $('etext').textContent = p; $('end').hidden = false; $('again').focus({ preventScroll: true })
  }

  // ---- panels
  let sans = []; const GL = [, '♟', '♞', '♝', '♜', '♛'];
  function hud(st) {
    const w = G.side > 0 ? 'White' : 'Black'; $('turn').textContent = over ? 'Game over' : (S.mode === 'ai' ? (G.side === S.me ? 'Your move' : NAMES_L[S.level][0] + ' is thinking') : S.mode === 'net' ? (G.side === S.me ? 'Your move' : NET.on ? w + ' is thinking' : 'Waiting for the other phone') : w + ' to move') + (st === 'check' ? ', check!' : '');
    const n = { 1: [0, 0, 0, 0, 0, 0, 0], '-1': [0, 0, 0, 0, 0, 0, 0] }; for (let i = 0; i < 128; i++) if (G.b[i]) n[Math.sign(G.b[i])][Math.abs(G.b[i])]++; const full = [0, 8, 2, 2, 2, 1], lost = c => [5, 4, 3, 2, 1].map(t => { const k = Math.max(0, full[t] - n[c][t]); return k ? GL[t] + '\uFE0E' + (k > 1 ? k : '') : '' }).filter(Boolean).join(' ');
    const a = lost(-1), b = lost(1); $('cap').textContent = [S.mode === 'net' && 'You play ' + (S.me > 0 ? 'White' : 'Black'), a && 'White took ' + a, b && 'Black took ' + b].filter(Boolean).join('\n'); $('cap').style.whiteSpace = 'pre-line'; $('undo').disabled = !S.moves.length;
    $('list').replaceChildren(...(sans.length ? sans.flatMap((s, i) => { const e = document.createElement('span'); e.textContent = s; if (i % 2) return [e]; const q = document.createElement('i'); q.textContent = i / 2 + 1 + '.'; return [q, e] }) : [Object.assign(document.createElement('span'), { textContent: 'No moves yet', style: 'grid-column:1/-1' })])); $('log').scrollTop = 1e6
  }
  function load(moves) { token++; jobs.clear(); NET.waiting = false; G = new Chess(); sans = []; S.moves = []; for (const m of moves) { if (!G.legal().includes(m)) break; sans.push(G.san(m)); G.make(m); S.moves.push(m) } last = S.moves[S.moves.length - 1] || null; rebuild(); queued = -1; face2(bottom()); sync2(); sel = -1; cheer = 0; focus = null; over = false; skipping = false; slow = 1; slowT = 0; parts = []; $('end').hidden = $('pro').hidden = $('skip').hidden = true; $('hud').classList.remove('quiet') }
  function begin(moves) { load(moves); attract = false; playing = true; $('start').hidden = true; $('hud').hidden = false; flipUi(); { const v = S.cam; if (v && v.side === viewFor()) { cam.touched = v.touched; cam.zoom = v.zoom; cam.pitch = v.pitch; cam.yaw = yawT = v.yaw } else { S.cam = null; cam.touched = false; cam.zoom = 1; faceView(viewFor(), true) } } layout(); face2(bottom()); save(); next() }
  const seg = (id, key, num) => { const upd = () => { for (const b of $(id).children) b.setAttribute('aria-pressed', String(S[key]) === b.dataset.v); if (key === 'level') { $('lname').textContent = NAMES_L[S.level][0]; $('ldesc').textContent = NAMES_L[S.level][1] } if (key === 'mode') { document.querySelectorAll('.ai').forEach(e => e.hidden = S.mode !== 'ai'); $('two2').hidden = S.mode !== 'two'; netUi() } }; $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return; pickOpt[key] = S[key] = num ? +b.dataset.v : b.dataset.v; upd(); FX.pick() }; upd(); return upd }; const pickOpt = {}; let keep = null;
  const menuOpen = () => { keep = { mode: S.mode, level: S.level, side: S.side }; $('cont').hidden = !S.moves.length || over; $('start').hidden = false; $('log').hidden = true; $('moves').setAttribute('aria-pressed', false); $('end').hidden = true };
  const updM = seg('mode', 'mode'), updL = seg('lv', 'level', 1), updS = seg('side', 'side', 1), updF = seg('flipo', 'flip', 1);
  const flipUi = () => { $('undo').hidden = S.mode === 'net'; $('link').hidden = S.mode !== 'net'; $('flip').hidden = S.mode !== 'two' || !S.flat; $('flip').setAttribute('aria-pressed', !!S.flip); $('fll').textContent = S.flip ? 'Flip on' : 'Flip off'; updF() };
  $('flip').onclick = () => { S.flip = S.flip ? 0 : 1; flipUi(); face2(bottom()); save(); FX.pick() };
  $('go').onclick = () => {
    if (S.mode === 'net') { if (NET.role === 'guest') { if (NET.on) { tx({ t: 'again' }); $('start').hidden = true; FX.pick() } else FX.bad(); return } audio(); FX.horn(); netHost(); newNet(S.side || (Math.random() < .5 ? 1 : -1)); if (!NET.on) invOpen(); return }
    if (NET.role) netLeave(); S.me = S.side || (Math.random() < .5 ? 1 : -1); audio(); FX.horn(); begin([]) };
  $('cont').onclick = () => { if (keep) { S.mode = keep.mode; S.side = keep.side } updM(); updS(); $('lv').blur(); if (playing) { $('start').hidden = true; flipUi(); if (!busy || over) face2(bottom()); hud(G.check() ? 'check' : ''); save() } else begin(S.moves.slice()) };
  $('menu').onclick = menuOpen; $('again').onclick = () => { $('end').hidden = true; if (S.mode === 'net' && NET.role) { if (NET.role === 'host') newNet(-S.me); else if (NET.on) tx({ t: 'again' }); else menuOpen(); return } menuOpen() }; $('look').onclick = () => { $('end').hidden = true };
  $('undo').onclick = () => { if (!S.moves.length) return; const a = S.moves.slice(); if (S.mode === 'ai') { do a.pop(); while (a.length && (a.length % 2 ? -1 : 1) !== S.me); if (!a.length && S.me < 0) { /* computer opens again */ } } else a.pop(); FX.pick(); load(a); save(); next() };
  $('view').onclick = () => { cam.touched = false; cam.zoom = 1; cam.pitch = cam.pitch0; yawT += Math.PI; keepView() };
  const tog = (id, key, also) => { const u = () => { $(id).setAttribute('aria-pressed', S[key]); also?.() }; $(id).onclick = () => { S[key] = !S[key]; u(); save(); if (S[key]) FX.pick() }; u() }; tog('fight', 'battles', () => { $('fl').textContent = S.battles ? 'Battles on' : 'Battles off' }); tog('snd', 'sound'); { const b = $('two'), u = () => b.setAttribute('aria-pressed', S.flat); b.onclick = () => { S.flat = !S.flat; u(); flipUi(); layout(); save(); FX.pick() }; u() }
  $('moves').onclick = () => { const o = $('log').hidden; $('log').hidden = !o; $('moves').setAttribute('aria-pressed', o); $('log').scrollTop = 1e6 };
  const skip = () => { if (focus) { skipping = true; slow = 1; slowT = 0; parts = [] } }; $('skip').onclick = skip;


  // ---- two phones: the phone that starts hosts the game; the other joins by code over a direct link
  const PID = c => 'living-chess-' + c, AB = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', mkCode = () => Array.from({ length: 5 }, () => AB[Math.random() * AB.length | 0]).join(''), newGid = () => Math.random().toString(36).slice(2, 10);
  const okL = L => Array.isArray(L) && L.length <= 1200 && L.every(Number.isInteger), same = (a, b) => a.length === b.length && a.every((m, i) => b[i] === m);
  const myPid = () => { let p = ''; try { p = sessionStorage.getItem('living-chess-pid') || '' } catch (e) { } if (!p) { p = newGid(); try { sessionStorage.setItem('living-chess-pid', p) } catch (e) { } } return p };
  function tx(d) { if (NET.conn && NET.on) try { NET.conn.send(d) } catch (e) { } }
  const sendState = () => { if (NET.role === 'host') tx({ t: 'state', gid: S.gid, me: -S.me, moves: S.moves.slice() }) };
  function netDrop(keepRole) { clearTimeout(NET.lostT); NET.lostT = 0; const c = NET.conn, p = NET.peer; NET.conn = NET.peer = null; NET.on = false; NET.inbound = null; if (c) try { c.close() } catch (e) { } if (p) try { p.destroy() } catch (e) { } if (!keepRole) NET.role = null }
  function netLeave() { NET.stop = true; netDrop(); S.net = null; S.gid = null; if (/^#join=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); save(); flipUi(); netStat() }
  function newNet(me) { S.me = me; S.gid = newGid(); S.mode = 'net'; updM(); begin([]); sendState(); netStat() }
  function netHost() {
    if (NET.role === 'host' && NET.peer) return; netDrop(); NET.role = 'host'; NET.stop = false; if (!S.net || !S.net.code) S.net = { role: 'host', code: mkCode() }; NET.code = S.net.code; save();
    if (!window.Peer) return netStat('No internet connection, so the other phone cannot join.');
    const pe = NET.peer = new Peer(PID(NET.code)); netStat('Getting the link ready…');
    pe.on('open', () => { if (NET.peer === pe) { NET.tries = 0; netStat() } });
    pe.on('connection', c => { // a phone counts once it says hi; a third phone is turned away while the second is linked
      c.on('data', d => {
        if (NET.peer !== pe || !d || typeof d !== 'object') return;
        if (d.t === 'hi') {
          const pid = typeof d.pid === 'string' ? d.pid.slice(0, 20) : '';
          if (NET.on && NET.conn !== c && NET.pid && pid !== NET.pid) { try { c.send({ t: 'full' }) } catch (e) { } setTimeout(() => { try { c.close() } catch (e) { } }, 800); return }
          const old = NET.conn; NET.conn = c; NET.on = true; NET.pid = pid; if (old && old !== c) try { old.close() } catch (e) { } sendState(); netStat(); if (!$('inv').hidden) setTimeout(() => { if (NET.on) $('inv').hidden = true }, 1200); return
        }
        if (NET.conn === c) got(d)
      });
      const gone = () => { if (NET.conn === c) { NET.conn = null; NET.on = false; netStat() } }; c.on('close', gone); c.on('error', gone);
    });
    pe.on('disconnected', () => { if (NET.peer === pe && !pe.destroyed) setTimeout(() => { try { if (NET.peer === pe && !pe.destroyed) pe.reconnect() } catch (e) { } }, 2000) });
    pe.on('error', e => {
      if (NET.peer !== pe || e.type === 'peer-unavailable') return; netDrop(true);
      if (e.type === 'unavailable-id' && ++NET.tries > 12) { S.net = { role: 'host', code: mkCode() }; save(); NET.tries = 0 }
      netStat('Reconnecting…'); setTimeout(() => { if (NET.role === 'host' && !NET.peer && !NET.stop) netHost() }, e.type === 'unavailable-id' ? 4000 : 5000);
    });
  }
  function joinMsg(h, back) { if (NET.seen && playing) return netStat(h); $('start').hidden = false; $('opts').hidden = true; $('wait').hidden = false; $('load').hidden = true; $('wmsg').textContent = h; $('jback').hidden = !back }
  function netJoin(code) {
    code = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); if (!code) return; if (NET.role === 'guest' && NET.code === code && NET.peer) return;
    netDrop(); NET.role = 'guest'; NET.code = code; NET.tries = 0; NET.stop = false; NET.seen = false; $('end').hidden = $('inv').hidden = true; joinConnect();
  }
  function joinConnect() {
    if (NET.role !== 'guest') return; if (!window.Peer) return joinMsg('No internet connection. The phone needs the internet to join a game.', true);
    if (!NET.seen) joinMsg('Joining game ' + NET.code + '…'); const old = NET.peer; NET.conn = null; NET.on = false; if (old) try { old.destroy() } catch (e) { }
    const pe = NET.peer = new Peer();
    pe.on('open', () => {
      if (NET.peer !== pe) return; const c = NET.conn = pe.connect(PID(NET.code), { reliable: true });
      c.on('open', () => { if (NET.conn !== c) return; NET.on = true; NET.tries = 0; tx({ t: 'hi', pid: myPid() }); netStat() });
      c.on('data', d => { if (NET.conn === c) got(d) });
      const gone = () => { if (NET.conn === c) lost() }; c.on('close', gone); c.on('error', gone);
    });
    pe.on('error', e => { if (NET.peer !== pe) return; if (e.type === 'peer-unavailable' && !NET.seen) { NET.stop = true; return joinMsg('No game with the code ' + NET.code + '. Check the code, or the game may have closed.', true) } lost() });
  }
  function lost() {
    if (NET.role !== 'guest' || NET.stop || NET.lostT) return; NET.on = false; netStat();
    if (NET.tries < 30) { NET.tries++; NET.lostT = setTimeout(() => { NET.lostT = 0; joinConnect() }, 2500) } else { NET.stop = true; netStat('The link to the other phone was lost. Tap Phone to try again.') }
  }
  function got(d) {
    if (!d || typeof d !== 'object') return;
    if (NET.role === 'host') { if (d.t === 'hi') sendState(); else if (d.t === 'again') newNet(-S.me); else if (d.t === 'mv' && d.gid === S.gid && okL(d.moves)) { NET.inbound = d.moves; netCatch() } }
    else if (NET.role === 'guest') {
      if (d.t === 'full') { NET.stop = true; netDrop(true); return joinMsg('This game already has two players.', true) }
      if (d.t === 'state' && (d.me === 1 || d.me === -1) && typeof d.gid === 'string' && okL(d.moves)) {
        const fresh = !playing || S.mode !== 'net' || d.gid !== S.gid || d.me !== S.me || !NET.seen; NET.seen = true; S.mode = 'net'; S.me = d.me; S.gid = d.gid; updM();
        if (fresh) { $('wait').hidden = true; $('opts').hidden = false; $('end').hidden = $('inv').hidden = true; begin(d.moves.slice()); netStat() } else { NET.inbound = d.moves; netCatch() }
      } else if (d.t === 'mv' && d.gid === S.gid && okL(d.moves)) { NET.inbound = d.moves; netCatch() }
    }
  }
  function netCatch() { // bring this board level with the other phone's list of moves
    const L = NET.inbound; if (!L || !playing) return; const n = S.moves.length, pre = L.length >= n && S.moves.every((m, i) => L[i] === m);
    if (pre && L.length === n) { NET.inbound = null; return }
    if (pre && L.length === n + 1) { if (!NET.waiting) return; if (G.side !== S.me && legal.includes(L[n])) { NET.inbound = null; NET.waiting = false; play(L[n]); return } }
    NET.inbound = null; if (NET.role === 'host') return sendState();
    load(L.slice()); hud(); next() // the hosting phone keeps the true game
  }
  function netStat(t) {
    const host = NET.role === 'host', you = S.me > 0 ? 'White' : 'Black', them = S.me > 0 ? 'Black' : 'White';
    $('ist').textContent = t || (!NET.role ? '' : host ? (NET.on ? 'The other phone is linked and plays ' + them + '.' : NET.peer && NET.peer.open ? 'Waiting for the other phone…' : 'Getting the link ready…') : NET.on ? 'Linked to game ' + NET.code + '. You play ' + you + '.' : 'Reconnecting to game ' + NET.code + '…');
    $('lkl').textContent = NET.on ? 'Linked' : 'Phone'; $('lkl').classList.toggle('on', NET.on);
    if (playing && !over && S.mode === 'net') hud(G.check() ? 'check' : '');
  }
  function invOpen() {
    const host = NET.role === 'host'; if (!NET.role) { netHost() }
    if (NET.role === 'guest' && NET.stop && !NET.on) { NET.tries = 0; NET.stop = false; joinConnect() }
    $('ih').textContent = NET.role === 'host' ? 'Invite a player' : 'The other phone'; $('qr').hidden = $('ictext').hidden = NET.role !== 'host';
    $('itext').textContent = NET.role === 'host' ? 'On the other phone, scan this code with the camera. The game opens there with the other army.' : 'Moves on either phone show on both.';
    if (NET.role === 'host') { const u = location.href.split('#')[0] + '#join=' + NET.code; if ($('qr').dataset.u !== u && window.qrcode) { const q = qrcode(0, 'M'); q.addData(u); q.make(); $('qr').innerHTML = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }); $('qr').dataset.u = u } $('icode').textContent = NET.code }
    netStat(); $('inv').hidden = false; $('ido').focus({ preventScroll: true })
  }
  function netUi() {
    const g = S.mode === 'net' && NET.role === 'guest'; $('sidef').hidden = !(S.mode === 'ai' || S.mode === 'net' && !g); $('netf').hidden = S.mode !== 'net';
    $('ntxt').textContent = g ? 'You are in game ' + NET.code + ' and play ' + (S.me > 0 ? 'White' : 'Black') + '. A new game swaps the armies.' : 'After you start, the other phone scans a code and plays the other army. Each phone shows the board from its own side.';
    $('go').textContent = g ? 'New game, armies swap' : 'Start the game';
  }
  $('link').onclick = invOpen; $('ido').onclick = () => { $('inv').hidden = true };
  $('ileave').onclick = () => { netLeave(); $('inv').hidden = true; S.mode = 'two'; updM(); menuOpen() };
  $('jb').onclick = () => { const c = $('jc').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!c) return FX.bad(); history.replaceState(null, '', '#join=' + c); netJoin(c) };
  $('jc').onkeydown = e => { if (e.key === 'Enter') $('jb').click() };
  $('jback').onclick = () => { netLeave(); $('wait').hidden = true; $('jback').hidden = true; $('opts').hidden = false; updM(); menuOpen() };
  addEventListener('hashchange', () => { const m = /^#join=([A-Za-z0-9]+)/.exec(location.hash); if (m && FIG && NET.role !== 'host') netJoin(m[1]) });

  // ---- flat board: same game, turned towards whoever is to move
  const fb = $('flat'), BASE = '<path d="M10.500 36h24v4h-24z"/>', ART = [,
    '<path d="M18 20h9c.5 7 2.500 11 6 14H12c3.500-3 5.500-7 6-14z"/><path d="M15.500 18.500h14v3h-14z"/><circle cx="22.500" cy="12.500" r="6"/>',
    '<path d="M13 35c-.5-8 8.500-10 8-16-2.500 2.500-5 3.500-7 4-2.500 1.500-5.500.5-5.500-2C9 17 14 14 15.500 9.500L15 5l5 3.500C30 9.500 35 19 33 35z"/><path class="in" d="M18.500 13.500h.01M25 12.500c4 4 5.500 10 5 18"/>',
    '<path d="M14 35l3-5h11l3 5z"/><path d="M22.500 9.500c7 5 10 11.500 7.500 17-1 2-3 3.500-3 3.500h-9s-2-1.500-3-3.500c-2.500-5.500.5-12 7.500-17z"/><circle cx="22.500" cy="7" r="2.800"/><path class="in" d="M22.500 16v9M18.500 20h8"/>',
    '<path d="M12 35l3-4V19l-4-3V7.500h5v3.500h4V7.500h5V11h4V7.500h5V16l-4 3v12l3 4z"/><path class="in" d="M15 19h15M15 31h15"/>',
    '<path d="M12.500 35 8 15l7 9 1.500-13.500L22.500 23l6-12.500L30 24l7-9-4.500 20z"/><circle cx="7.500" cy="13" r="2.500"/><circle cx="16" cy="8.500" r="2.500"/><circle cx="29" cy="8.500" r="2.500"/><circle cx="37.500" cy="13" r="2.500"/><path class="in" d="M13.500 30.500h18"/>',
    '<path d="M13 35c-1-4-5-6-5-11 0-7 9-8 12.500-2.500C19 17 20 13 22.500 13s3.500 4 2 8.500C28 16 37 17 37 24c0 5-4 7-5 11z"/><path d="M21 3.500h3V7h3.500v3H24v4h-3v-4h-3.500V7H21z"/><path class="in" d="M22.500 22v8.500M14 30.500h17"/>'];
  let fo = 1, p2 = {}, sig = '', queued = -1; const sq2 = {}, mk2 = {};
  for (let i = 0; i < 128; i++) if (!(i & 0x88)) { const d = sq2[i] = document.createElement('div'), k = mk2[i] = document.createElement('div'); d.className = 'sq' + (((i >> 4) + (i & 7)) % 2 ? '' : ' d'); k.className = 'mk'; fb.append(d, k) }
  const put2 = (e, i) => { const f = i & 7, r = i >> 4; e.style.translate = (fo > 0 ? f : 7 - f) * 100 + '% ' + (fo > 0 ? 7 - r : r) * 100 + '%' };
  function face2(c) { fo = c; fb.classList.add('still'); endDrag(); for (const i in sq2) { const f = i & 7, r = i >> 4; put2(sq2[i], i); put2(mk2[i], i); sq2[i].dataset.f = r === (c > 0 ? 0 : 7) ? 'abcdefgh'[f] : ''; sq2[i].dataset.r = f === (c > 0 ? 0 : 7) ? r + 1 : '' } for (const i in p2) put2(p2[i].e, i); fb.offsetWidth; fb.classList.remove('still') }
  function sync2(m) { // slide the moved piece, then make sure every square matches the rules engine
    if (m) { const f = FROM(m), t = TO(m), go = (a, b) => { if (!p2[a]) return; p2[b]?.e.remove(); p2[b] = p2[a]; delete p2[a]; put2(p2[b].e, b) }; go(f, t); if (FLAG(m) === 2) t > f ? go(t + 1, t - 1) : go(t - 2, t + 1) }
    for (const k in sq2) { const i = +k, v = G.b[i]; if (p2[i] && p2[i].v !== v) { p2[i].e.remove(); delete p2[i] } if (v && !p2[i]) { const e = document.createElement('div'); e.className = 'pc ' + (v > 0 ? 'w' : 'b'); e.innerHTML = '<svg viewBox="3 2.5 39 39">' + ART[Math.abs(v)] + BASE + '</svg>'; put2(e, i); fb.append(e); p2[i] = { e, v } } }
  }
  function marks2() {
    if (!flatOn()) return; const mine = !busy && !over, s = [sel, last, G.side, mine, cursor, S.moves.length].join(); if (s === sig) return; sig = s; const can = new Set(mine ? legal.map(FROM) : []), chk = G.check() ? G.kings[G.side] : -1;
    for (const k in sq2) { const i = +k, c = sq2[i].classList; c.toggle('last', !!last && (FROM(last) === i || TO(last) === i)); c.toggle('sel', i === sel); c.toggle('can', can.has(i) && sel < 0); c.toggle('chk', i === chk); c.toggle('cur', i === cursor); const m = sel >= 0 && mine && legal.find(m => FROM(m) === sel && TO(m) === i); mk2[i].className = 'mk' + (m ? G.b[i] || FLAG(m) === 1 ? ' hit' : ' dot' : '') }
  }
  let dr = null; function endDrag() { if (dr && p2[dr.from]) { p2[dr.from].e.classList.remove('drag'); put2(p2[dr.from].e, dr.from) } dr = null }
  const where2 = e => { const b = fb.getBoundingClientRect(), x = Math.floor((e.clientX - b.left) / b.width * 8), y = Math.floor((e.clientY - b.top) / b.height * 8); return x < 0 || y < 0 || x > 7 || y > 7 ? -1 : fo > 0 ? (7 - y) * 16 + x : y * 16 + 7 - x };
  fb.addEventListener('pointerdown', e => { if (!e.isPrimary) return; audio(); cursor = -1; const s = where2(e); if (s < 0) return;
    if (busy) { if (jobs.size && !over && $('pro').hidden) { if (S.mode === 'two' || G.side === S.me) queued = s } return }
    const own = G.b[s] * G.side > 0; dr = { from: s, own, was: sel === s, x: e.clientX, y: e.clientY, on: false }; if (own && sel !== s) choose(s, s); fb.setPointerCapture?.(e.pointerId) });
  fb.addEventListener('pointermove', e => { if (!dr || !dr.own || sel !== dr.from) return; if (!dr.on && Math.hypot(e.clientX - dr.x, e.clientY - dr.y) > 7) dr.on = true; if (dr.on) { const b = fb.getBoundingClientRect(), u = b.width / 8, p = p2[dr.from].e; p.classList.add('drag'); p.style.translate = e.clientX - b.left - u / 2 + 'px ' + (e.clientY - b.top - u * (e.pointerType === 'touch' ? 1 : .5)) + 'px' } });
  fb.addEventListener('pointerup', e => { const d = dr; if (!d) return; endDrag(); const s = where2(e); if (d.on) { if (s >= 0 && s !== d.from && legal.some(m => FROM(m) === d.from && TO(m) === s)) choose(s, s); return } if (!d.own || d.was) choose(d.from, d.from) });
  fb.addEventListener('pointercancel', endDrag);

  // ---- picking and moving
  const askPro = () => new Promise(r => { $('pro').hidden = false; $('pro').onclick = e => { const b = e.target.closest('button'); if (b) { $('pro').hidden = true; r(+b.dataset.v) } } });
  async function choose(piece, ground) {
    if (busy || !playing || over || !$('start').hidden) return; if (S.mode === 'net' && NET.role === 'guest' && !NET.on) { FX.bad(); netStat(); return } const can = s => s >= 0 && sel >= 0 && legal.filter(m => FROM(m) === sel && TO(m) === s), hit = [piece, ground].find(s => can(s)?.length);
    if (hit !== undefined && hit >= 0) { let L = can(hit), m = L[0]; if (L.length > 1) { busy = true; const tk = token, p = await askPro(); if (tk !== token) return; m = L.find(q => PROMO(q) === p) } const r = play(m); if (S.mode === 'net') tx({ t: 'mv', gid: S.gid, moves: S.moves.slice() }); return r }
    const own = [piece, ground].find(s => s >= 0 && G.b[s] * G.side > 0); if (own === undefined || own === sel) { sel = -1; return } if (!legal.some(m => FROM(m) === own)) { sel = -1; FX.bad(); return } sel = own; FX.pick()
  }
  function ray(px, py) {
    const c = cam.cur, f = V3.norm(V3.sub(c.at, c.eye)), r = V3.norm(V3.cross(f, [0, 1, 0])), u = V3.cross(r, f), t = Math.tan(c.fov / 2), d = V3.norm(V3.add(f, V3.add(V3.mul(r, ((px - vx) / W * 2 - 1) * t * W / H), V3.mul(u, (1 - (py - vy) / H * 2) * t)))); let ground = -1, piece = -1;
    if (d[1] < 0) { const k = -c.eye[1] / d[1], x = c.eye[0] + d[0] * k, z = c.eye[2] + d[2] * k, fl = Math.floor(4 - x / TILE), rk = Math.floor(z / TILE + 4); if (fl >= 0 && fl < 8 && rk >= 0 && rk < 8) ground = rk * 16 + fl }
    let best = 1e9; for (const m of men) { const dx = m.x - c.eye[0], dz = m.z - c.eye[2], l = d[0] * d[0] + d[2] * d[2], k = (dx * d[0] + dz * d[2]) / l, ox = dx - d[0] * k, oz = dz - d[2] * k, o = Math.hypot(ox, oz), y = c.eye[1] + d[1] * k; if (k > 0 && o < .36 && y > 0 && y < 1.85 * m.sc && k < best) { best = k; piece = m.sq } } return [piece, ground]
  }
  const cv = $('cv'), pt = new Map(); let moved = 0, pinch = 0;
  cv.addEventListener('pointerdown', e => { audio(); cv.setPointerCapture?.(e.pointerId); pt.set(e.pointerId, [e.clientX, e.clientY]); if (pt.size === 1) moved = 0; pinch = 0 });
  cv.addEventListener('pointermove', e => { const p = pt.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; if (pt.size === 1) { moved += Math.hypot(dx, dy); if (moved > 9 && !focus && !attract) { cam.drag = true; cam.touched = true; cam.yaw -= dx * .006; yawT = cam.yaw; cam.pitch = Math.max(.16, Math.min(1.5, cam.pitch + dy * .005)) } } p[0] = e.clientX; p[1] = e.clientY; if (pt.size === 2) { const [a, b] = [...pt.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { cam.zoom = Math.max(.38, Math.min(1.35, cam.zoom * pinch / d)); cam.touched = true } pinch = d; moved = 99 } });
  const up = e => { if (!pt.delete(e.pointerId)) return; if (!pt.size) { const was = moved; cam.drag = false; if (was > 9 && !focus && !attract) keepView(); if (was <= 9 && e.type === 'pointerup') { if (!focus) { cursor = -1; choose(...ray(e.clientX, e.clientY)) } } } pinch = 0 }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); if (!focus) { cam.zoom = Math.max(.38, Math.min(1.35, cam.zoom * Math.exp(e.deltaY * .001))); cam.touched = true; keepView() } }, { passive: false });
  const keys = e => { const d = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key]; if (d) { e.preventDefault(); const s = e.currentTarget === fb ? fo : Math.cos(yawT) < 0 ? 1 : -1; if (cursor < 0) cursor = sel >= 0 ? sel : G.kings[G.side]; const f = (cursor & 7) + d[0] * s, r = (cursor >> 4) + d[1] * s; if (f >= 0 && f < 8 && r >= 0 && r < 8) cursor = r * 16 + f } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (focus) skip(); else if (cursor >= 0) choose(cursor, cursor) } else if (e.key === 'Escape') { sel = -1; skip() } }; cv.addEventListener('keydown', keys); fb.addEventListener('keydown', keys);

  // ---- start
  const fail = t => { $('wmsg').textContent = t; $('load').hidden = true };
  async function boot(saved) {
    if (saved) Object.assign(S, saved); updM(); updL(); updS(); updF(); try { R = new Renderer(cv) } catch (e) { console.error(e); return fail('This game needs 3D graphics (WebGL 2), which this browser has turned off or does not support.') }
    try { const r = await fetch('figures.json'); if (!r.ok) throw r.status; const rd = r.body.getReader(), ch = []; let n = 0; for (; ;) { const { done, value } = await rd.read(); if (done) break; ch.push(value); n += value.length; $('load').firstChild.style.width = Math.min(100, n / 3.6e4) + '%' } FIG = JSON.parse(await new Blob(ch).text()) } catch (e) { console.error(e); return fail('The characters did not load. Check your connection and reload the page.') }
    for (const k in FIG) { R.addMesh(k, FIG[k]); await new Promise(r => setTimeout(r)) } load(S.moves.slice()); layout(); $('wait').hidden = true; $('opts').hidden = false; $('cont').hidden = !S.moves.length || !['play', 'check'].includes(G.status());
    { const jm = /^#join=([A-Za-z0-9]+)/.exec(location.hash); if (jm) netJoin(jm[1]); else if (S.mode === 'net') { if (S.net && S.net.role === 'host' && S.gid) netHost(); else { S.mode = 'two'; S.net = null } } updM() } cv.addEventListener('webglcontextlost', e => { e.preventDefault(); location.reload() }); requestAnimationFrame(frame)
  }
  window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data);
  window.LivingChess = { NET, netJoin, get eye() { return cam.cur.eye.map(v => +v.toFixed(2)).join() }, get view() { return [cam.yaw, cam.pitch, cam.zoom].map(v => +v.toFixed(3)).join() }, get G() { return G }, get busy() { return busy }, tick, begin, S, state: () => ({ sel, focus: !!focus, men: men.length, over }), choose };
}
