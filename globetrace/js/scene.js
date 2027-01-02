// Ghép một khung hình hoàn chỉnh: bản đồ, tuyến đường, phương tiện, nhãn, số km, tổng kết.
import { clamp, mix, smooth, smoother, vec, projector } from './geo.js';
import { progress } from './timeline.js';
import { drawVehicle } from './vehicles.js';

const BODY = '"Be Vietnam Pro", system-ui, sans-serif', NUM = '"Space Grotesk", "Be Vietnam Pro", sans-serif';
const LINE = '#4fc0ff';
export const fmt = n => Math.round(n).toLocaleString('vi-VN');

// Các đảo chính, tọa độ gần đúng, chỉ để vẽ chấm minh họa.
const HOANG_SA = [[16.83, 112.34], [16.53, 111.61], [15.79, 111.2], [16.67, 112.73], [16.45, 111.5], [16.47, 111.74], [16.98, 112.27], [16.05, 112.5]].map(p => vec(...p));
const TRUONG_SA = [[8.64, 111.92], [11.43, 114.33], [10.18, 114.37], [9.89, 114.33], [10.38, 114.48], [11.05, 114.28], [8.97, 113.69], [7.89, 112.92], [8.86, 112.25], [11.08, 115.02], [10.73, 115.8], [9.55, 112.89], [8.81, 113.98]].map(p => vec(...p));
const L_HS = vec(15.25, 112), L_TS = vec(7.1, 113.6), L_BD = vec(13.2, 112.3);

const flags = new Map();
export function flag(cc) {
  if (!cc) return null;
  if (!flags.has(cc)) { const i = new Image(); i.src = `assets/flags/${cc}.png`; flags.set(cc, i); i.ready = i.decode().catch(() => {}); }
  const i = flags.get(cc); return i.complete && i.naturalWidth ? i : null;
}
export const loadFlags = ccs => Promise.all([...new Set(ccs)].filter(Boolean).map(c => { flag(c); return flags.get(c).ready; }));
const borders = new Map();
export async function loadBorder(cc) {
  if (!cc || borders.has(cc)) return;
  try { const r = await fetch(`data/borders/${cc}.json`); borders.set(cc, r.ok ? (await r.json()).map(ring => ring.map(([lo, la]) => vec(la, lo))) : []); } catch { borders.set(cc, []); }
}

export class Scene {
  constructor(globe, canvas) { this.globe = globe; this.canvas = canvas; this.ctx = canvas.getContext('2d'); }

  // opts: title, subtitle, introText, introFrame (ảnh/video cho đoạn mở đầu), instant
  render(T, time, opts) {
    const { ctx: c, canvas } = this, W = canvas.width, H = canvas.height, s = W / 720;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
    const mapIn = T.intro ? smooth((time - T.intro + .35) / .7) : 1;
    if (mapIn > 0) this.map(T, Math.max(time, T.mapStart), opts, W, H, s);
    if (mapIn < 1) { c.globalAlpha = 1 - mapIn; this.intro(T, time, opts, W, H, s); c.globalAlpha = 1; }
    if (!T.intro && time < .35) { c.fillStyle = `rgba(3,8,20,${1 - smooth(time / .35)})`; c.fillRect(0, 0, W, H); }
  }

  intro(T, time, o, W, H, s) {
    const c = this.ctx, a = c.globalAlpha, v = o.introFrame;
    c.fillStyle = '#050b18'; c.fillRect(0, 0, W, H);
    if (v) { const vw = v.videoWidth || v.width, vh = v.videoHeight || v.height; if (vw) { const k = Math.max(W / vw, H / vh); c.drawImage(v, (W - vw * k) / 2, (H - vh * k) / 2, vw * k, vh * k); } }
    const lines = (o.introText || '').split('\n').filter(x => x.trim()).slice(0, 3);
    lines.forEach((t, i) => {
      const e = clamp((time - .15 - i * .12) / .35), pop = e < 1 ? 1 - Math.pow(1 - e, 3) * (1 - 2.2 * e) : 1;
      if (e <= 0) return;
      c.save(); c.globalAlpha = a * clamp(e * 3); c.translate(W / 2, H * .155 + i * 82 * s); c.scale(mix(.6, 1, pop), mix(.6, 1, pop));
      c.font = `700 ${this.shrink(t.toUpperCase(), 78 * s, 700, NUM, W * .86)}px ${NUM}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
      c.strokeStyle = '#0a1c3c'; c.lineWidth = 15 * s; c.strokeText(t.toUpperCase(), 0, 0);
      c.fillStyle = i === 0 ? '#fff' : '#ffd447'; c.fillText(t.toUpperCase(), 0, 0); c.restore();
    });
  }

  shrink(t, size, weight, font, max) { const c = this.ctx; c.font = `${weight} ${size}px ${font}`; const w = c.measureText(t).width; return w > max ? size * max / w : size; }

  map(T, time, o, W, H, s) {
    const c = this.ctx, pose = T.poseAt(time), P = projector(pose, W, H);
    c.drawImage(this.globe.draw(pose, W, H, o.instant), 0, 0);
    const end = time >= T.legsEnd, out = smooth((time - T.legsEnd) / 1.2), t0 = time - T.mapStart;

    if (t0 < T.open + .8) this.border(T, P, t0, s);
    if (!T.stops[0] || T.info.places.some(p => p.cc === 'VN')) this.islands(P, pose, s, (1 - out) * smooth((t0 - .9) / .6));
    this.routes(T, time, P, s, out);
    if (!end) this.active(T, time, P, pose, W, H, s); else this.endLabels(T, time, P, W, H, s);

    let g = c.createLinearGradient(0, 0, 0, H * .27); g.addColorStop(0, 'rgba(3,9,24,.88)'); g.addColorStop(.5, 'rgba(3,9,24,.5)'); g.addColorStop(1, 'rgba(3,9,24,0)'); c.fillStyle = g; c.fillRect(0, 0, W, H * .27);
    g = c.createLinearGradient(0, H * .74, 0, H); g.addColorStop(0, 'rgba(3,9,24,0)'); g.addColorStop(1, 'rgba(3,9,24,.86)'); c.fillStyle = g; c.fillRect(0, H * .74, W, H * .26);
    this.header(T, time, o, W, H, s);
    if (end) this.summary(T, time, W, H, s);
    c.globalAlpha = .5; c.fillStyle = '#dcebff'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.font = `500 ${12 * s}px ${BODY}`;
    c.fillText('Ảnh vệ tinh: NASA Earth Observatory · Blue Marble', W / 2, H * .972); c.globalAlpha = 1;
  }

  border(T, P, t, s) {
    const rings = borders.get(T.stops[0]?.cc || 'VN'); if (!rings) return;
    const c = this.ctx, a = smooth((t - .8) / .7) * (1 - smooth((t - T.open + .1) / .8)); if (a <= 0) return;
    c.save(); c.globalAlpha = a; c.beginPath();
    for (const r of rings) { let on = false; for (const p of r) { const q = P(p); if (!q.vis) { on = false; continue; } on ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); on = true; } }
    c.fillStyle = 'rgba(95,205,255,.20)'; c.fill(); c.lineJoin = 'round';
    c.strokeStyle = 'rgba(70,190,255,.28)'; c.lineWidth = 9 * s; c.stroke(); c.strokeStyle = '#a5e6ff'; c.lineWidth = 2.2 * s; c.stroke(); c.restore();
  }

  islands(P, pose, s, a) {
    a *= 1 - smooth((pose.h - 1.3) / .7); if (a <= 0) return;
    const c = this.ctx; c.save(); c.globalAlpha = a; c.fillStyle = '#fff';
    for (const p of [...HOANG_SA, ...TRUONG_SA]) { const q = P(p); if (!q.vis) continue; c.beginPath(); c.arc(q.x, q.y, 2.1 * s, 0, 7); c.fill(); }
    c.textAlign = 'center'; c.shadowColor = 'rgba(0,10,30,.9)'; c.shadowBlur = 6 * s;
    for (const [p, t] of [[L_HS, 'QĐ. Hoàng Sa'], [L_TS, 'QĐ. Trường Sa']]) { const q = P(p); if (!q.vis) continue; c.font = `700 ${17 * s}px ${BODY}`; c.fillText(t, q.x, q.y); c.font = `500 ${13.5 * s}px ${BODY}`; c.fillText('(Việt Nam)', q.x, q.y + 18 * s); }
    const q = P(L_BD); if (q.vis) { c.globalAlpha = a * .75; c.font = `500 ${15 * s}px ${BODY}`; c.letterSpacing = `${3 * s}px`; c.fillText('BIỂN ĐÔNG', q.x, q.y); c.letterSpacing = '0px'; }
    c.restore();
  }

  trace(path, P, upto = 1, at) {
    const c = this.ctx, n = path.length - 1, m = upto * n; let on = false;
    const add = p => { const q = P(p); if (!q.vis) { on = false; return; } on ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); on = true; };
    for (let i = 0; i <= Math.floor(m); i++) add(path[i]);
    if (at && upto < 1) add(at(upto));
  }

  routes(T, time, P, s, out) {
    const c = this.ctx, cur = T.legAt(time); if (cur < 0) return;
    c.save(); c.lineCap = c.lineJoin = 'round';
    c.beginPath(); for (let i = 0; i < Math.min(cur, T.legs.length); i++) this.trace(T.legs[i].path, P);
    c.strokeStyle = 'rgba(60,175,255,.16)'; c.lineWidth = 5 * s; c.stroke(); c.strokeStyle = LINE; c.globalAlpha = .82; c.lineWidth = 1.7 * s; c.stroke();
    // Nét sáng của chặng vừa xong mờ dần thay vì biến mất đột ngột.
    for (const i of [cur - 1, cur]) {
      const l = T.legs[i]; if (!l) continue;
      const a = i === cur ? 1 : 1 - smooth((time - l.start - l.dur) / .35); if (a <= 0) continue;
      const p = i === cur ? progress(l, time) : 1; if (p <= 0) continue;
      c.beginPath(); this.trace(l.path, P, p, l.at);
      for (const [w, col, k] of [[17, '#2fa8ff', .17], [9, '#48bcff', .34], [4.2, '#a9e6ff', 1]]) { c.globalAlpha = a * k; c.strokeStyle = col; c.lineWidth = w * s; c.stroke(); }
    }
    c.restore();
  }

  point(q, s, a, ring) {
    const c = this.ctx; c.save(); c.globalAlpha = a;
    if (ring >= 0 && ring < 1) { c.strokeStyle = `rgba(255,255,255,${.8 * (1 - ring)})`; c.lineWidth = 2 * s; c.beginPath(); c.arc(q.x, q.y, (8 + 24 * ring) * s, 0, 7); c.stroke(); }
    c.fillStyle = 'rgba(8,30,66,.85)'; c.beginPath(); c.arc(q.x, q.y, 7.5 * s, 0, 7); c.fill();
    c.strokeStyle = '#fff'; c.lineWidth = 2 * s; c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(q.x, q.y, 3.2 * s, 0, 7); c.fill(); c.restore();
  }

  pill(place, s, k = 1) {
    const c = this.ctx, f = flag(place.cc), size = 21 * s * k; c.font = `700 ${size}px ${BODY}`;
    let t = place.name; while (c.measureText(t).width > 300 * s && t.length > 4) t = t.slice(0, -2).trimEnd() + '…';
    const fw = f ? 27 * s * k : 0, gap = f ? 8 * s * k : 0, pad = 11 * s * k;
    return { t, f, fw, gap, pad, size, w: c.measureText(t).width + fw + gap + pad * 2, h: 38 * s * k };
  }
  drawPill(b, x, y, q, a, s) {
    const c = this.ctx; c.save(); c.globalAlpha = a;
    const ex = clamp(q.x, x, x + b.w), ey = clamp(q.y, y, y + b.h);
    c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 1.5 * s; c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(ex, ey); c.stroke();
    c.fillStyle = 'rgba(7,17,40,.92)'; c.beginPath(); c.roundRect(x, y, b.w, b.h, 8 * s); c.fill();
    if (b.f) c.drawImage(b.f, x + b.pad, y + (b.h - b.fw * .75) / 2, b.fw, b.fw * .75);
    c.fillStyle = '#fff'; c.font = `700 ${b.size}px ${BODY}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(b.t, x + b.pad + b.fw + b.gap, y + b.h / 2 + 1 * s); c.restore();
  }

  // Chọn phía đặt nhãn một lần cho mỗi chặng để nhãn không nhảy qua lại.
  sides(l, W, H, s) {
    const id = W + 'x' + H; if (l.sides?.id === id) return l.sides;
    const P = projector(l.pose, W, H), A = P(l.a), B = P(l.b), pa = this.pill(l.from, s), pb = this.pill(l.to, s), gap = 30 * s;
    const pick = (q, other, b, pref) => {
      const fits = d => d < 0 ? q.x - gap - b.w > 14 * s : q.x + gap + b.w < W - 14 * s;
      const want = Math.abs(q.x - other.x) > 60 * s ? Math.sign(q.x - other.x) : pref;
      return fits(want) ? want : fits(-want) ? -want : 0;
    };
    const home = l.flip ? 1 : -1;
    return l.sides = { id, a: pick(A, B, pa, home), b: pick(B, A, pb, -home), da: A.y <= B.y ? -1 : 1, db: A.y <= B.y ? 1 : -1 };
  }
  place(q, b, side, dir, W, s) {
    const gap = 30 * s;
    if (side) return [side < 0 ? q.x - gap - b.w : q.x + gap, q.y - b.h / 2 + dir * 6 * s];
    return [clamp(q.x - b.w / 2, 14 * s, Math.max(14 * s, W - 14 * s - b.w)), dir < 0 ? q.y - gap - b.h : q.y + gap];
  }

  active(T, time, P, pose, W, H, s) {
    const i = T.legAt(time), c = this.ctx, home = T.stops[0];
    if (i < 0 || !T.legs.length) {
      if (!home) return;
      const q = P(vec(home.lat, home.lon)), a = smooth((time - T.mapStart - 1.1) / .4); if (!q.vis || a <= 0) return;
      this.point(q, s, a, ((time - T.mapStart) * .9) % 1); const b = this.pill(home, s), l = T.legs[0], side = l ? this.sides(l, W, H, s) : { a: -1, da: -1 };
      const [x, y] = this.place(q, b, side.a || -1, side.da, W, s); this.drawPill(b, x, y, q, a, s); return;
    }
    const l = T.legs[i], prev = T.legs[i - 1], next = T.legs[i + 1], A = P(l.a), B = P(l.b), S = this.sides(l, W, H, s), e = (time - l.start) / l.dur, p = progress(l, time);
    const stay = (o, pt, sd) => o && ((o.a === pt || samePoint(o.a, pt)) ? this.sides(o, W, H, s).a === sd : samePoint(o.b, pt) ? this.sides(o, W, H, s).b === sd : false);
    const fin = smooth(e / .22), fout = 1 - smooth((e - .86) / .14);
    const alpha = (pt, sd) => (stay(prev, pt, sd) ? 1 : fin) * (stay(next, pt, sd) ? 1 : next ? fout : 1);
    const draw = (q, place, sd, dir, a, ring) => { if (!q.vis || a <= 0) return; this.point(q, s, a, ring); const b = this.pill(place, s); const [x, y] = this.place(q, b, sd, dir, W, s); this.drawPill(b, x, y, q, a, s); };
    draw(A, l.from, S.a, S.da, alpha(l.a, S.a), -1); draw(B, l.to, S.b, S.db, alpha(l.b, S.b), p > .9 ? (p - .9) * 10 : -1);

    if (p >= 1 && next) return;
    const q0 = P(l.at(clamp(p - .012))), q1 = P(l.at(clamp(p + .012))), q = P(l.at(p)); if (!q.vis) return;
    const sz = 112 * s * mix(.5, 1, Math.pow(Math.sin(Math.PI * clamp(p, .0, 1)), .6));
    c.globalAlpha = smooth(e / .1) * (next ? 1 - smooth((e - .93) / .07) : 1);
    drawVehicle(c, l.mode, q.x, q.y, Math.atan2(q1.x - q0.x, -(q1.y - q0.y)), sz); c.globalAlpha = 1;
  }

  endLabels(T, time, P, W, H, s) {
    const a = smooth((time - T.legsEnd - .9) / .7), home = T.stops[0];
    const isHome = p => home && p.name === home.name && p.lat === home.lat; const dist = p => home ? 1 - vec(p.lat, p.lon).reduce((m, v, i) => m + v * vec(home.lat, home.lon)[i], 0) : 0;
    if (!T.endOrder) T.endOrder = [...T.info.places].sort((x, y) => isHome(y) - isHome(x) || dist(y) - dist(x));
    for (const p of T.endOrder) this.dot(P(vec(p.lat, p.lon)), s, a);
    // Vị trí nhãn tính theo khung nhìn cuối để không đổi phía khi quả cầu xoay.
    const E = projector(T.endPose, W, H);
    for (const r of this.endLayout(T, E, W, H, s)) { const now = P(r.v); if (now.vis) this.drawPill(r.b, clamp(r.x + now.x - r.q.x, 12 * s, W - 12 * s - r.b.w), r.y + now.y - r.q.y, now, a, s); }
  }

  // Xếp nhãn cảnh cuối: điểm gần nhau gom thành cụm, nhãn của cụm đứng hai cột hai bên theo thứ tự trên xuống.
  endLayout(T, E, W, H, s) {
    const id = W + 'x' + H; if (T.endLabels?.id === id) return T.endLabels.rows;
    const all = T.endOrder.slice(0, 24).map(p => { const v = vec(p.lat, p.lon); return { v, q: E(v), b: this.pill(p, s, .84) }; }).filter(r => r.q.vis);
    const groups = []; // gom cụm theo khoảng cách
    for (const r of all) { const near = groups.filter(g => g.some(o => Math.hypot(o.q.x - r.q.x, o.q.y - r.q.y) < 62 * s)); const g = [r, ...near.flat()]; near.forEach(x => groups.splice(groups.indexOf(x), 1)); groups.push(g); }
    const top = H * .2, bottom = H * .8, edge = 20 * s, gap = 7 * s, rows = [];
    const hit = (x, y, b) => rows.some(r => x < r.x + r.b.w + 5 * s && x + b.w + 5 * s > r.x && y < r.y + r.b.h + 4 * s && y + b.h + 4 * s > r.y);
    for (const g of groups.sort((a, b) => b.length - a.length)) {
      const x0 = Math.min(...g.map(r => r.q.x)) - 26 * s, x1 = Math.max(...g.map(r => r.q.x)) + 26 * s, wide = Math.max(...g.map(r => r.b.w));
      const okL = x0 - wide >= edge, okR = x1 + wide <= W - edge, byX = [...g].sort((a, b) => a.q.x - b.q.x);
      const cut = okL && okR ? (g.length === 1 ? (g[0].q.x < W / 2 ? 1 : 0) : Math.ceil(g.length / 2)) : okL ? g.length : okR ? 0 : Math.ceil(g.length / 2);
      for (const [side, col] of [[-1, byX.slice(0, cut)], [1, byX.slice(cut)]]) {
        if (!col.length) continue; col.sort((a, b) => a.q.y - b.q.y);
        const h = col[0].b.h + gap, mid = col.reduce((m, r) => m + r.q.y, 0) / col.length; let y = clamp(mid - h * col.length / 2, top, Math.max(top, bottom - h * col.length));
        for (const r of col) { const x = clamp(side < 0 ? x0 - r.b.w : x1, edge, W - edge - r.b.w); if (!hit(x, y, r.b) && y + r.b.h <= bottom) rows.push({ ...r, x, y }); y += h; }
      }
    }
    T.endLabels = { id, rows }; return rows;
  }
  dot(q, s, a) { if (!q.vis) return; const c = this.ctx; c.save(); c.globalAlpha = a; c.fillStyle = '#fff'; c.beginPath(); c.arc(q.x, q.y, 3.6 * s, 0, 7); c.fill(); c.restore(); }

  header(T, time, o, W, H, s) {
    const c = this.ctx, t = time - T.mapStart, k = smooth((t - T.open + .25) / .35), lead = 1 - smooth((t - T.open + .7) / .4), end = smoother((time - T.legsEnd) / 1);
    c.save(); c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillStyle = '#fff'; c.shadowColor = 'rgba(0,8,26,.7)'; c.shadowBlur = 14 * s;
    const title = (o.title || '').trim(), big = (o.subtitle || '').trim(), line = [title, big].filter(Boolean).join(' ').toUpperCase();
    const spaced = (txt, y, size, a) => { c.globalAlpha = a; c.font = `700 ${this.shrink(txt, size, 700, BODY, W * .68)}px ${BODY}`; c.letterSpacing = `${3.4 * s}px`; c.fillText(txt, W / 2 + 1.7 * s, y); c.letterSpacing = '0px'; };
    if (lead > 0) { const a = lead * smooth((t - .25) / .5); spaced(title.toUpperCase(), H * .092, 22 * s, a); c.globalAlpha = a; c.font = `700 ${this.shrink(big, 92 * s, 700, NUM, W * .84)}px ${NUM}`; c.fillText(big, W / 2, H * .162); }
    if (k > 0) {
      spaced(line, H * .082, 19 * s, k); c.globalAlpha = k;
      const n = fmt(T.kmAt(time)), size = mix(68, 82, end) * s; c.font = `700 ${size}px ${NUM}`; c.fontVariantNumeric = 'tabular-nums';
      const nw = c.measureText(n).width; c.font = `500 ${size * .44}px ${NUM}`; const kw = c.measureText('km').width, x = W / 2 - (nw + kw + 10 * s) / 2, y = H * mix(.138, .146, end);
      c.textAlign = 'left'; c.fillStyle = '#9fdcff'; c.fillText('km', x + nw + 10 * s, y); c.fillStyle = '#fff'; c.font = `700 ${size}px ${NUM}`; c.fillText(n, x, y);
      if (o.showMonth) this.month(T, time, W, H, s, k * (1 - smooth((time - T.legsEnd) / .35)));
      if (end > 0) { c.globalAlpha = smooth((time - T.legsEnd - .35) / .5); c.textAlign = 'center'; c.fillStyle = '#c5dcf5'; c.font = `500 ${18 * s}px ${BODY}`; c.fillText('Tổng quãng đường ước tính', W / 2, H * .172); }
    }
    c.restore();
  }

  // Tháng của chặng đang đi, kèm thanh 12 vạch cho cả năm.
  month(T, time, W, H, s, a) {
    const L = T.legs, i = clamp(T.legAt(time), 0, L.length - 1), l = L[i]; if (a <= 0 || !l?.month) return;
    const c = this.ctx, prev = L[i - 1]?.month || 0, e = l.month === prev ? 1 : smooth((time - l.start) / .3), y = H * .170;
    const word = (m, k, dy) => { if (!m || k <= 0) return; c.globalAlpha = a * k; c.fillStyle = '#ffd447'; c.font = `700 ${25 * s}px ${BODY}`; c.textAlign = 'center'; c.fillText('Tháng ' + m, W / 2, y + dy * s); };
    word(prev, e < 1 ? 1 - e : 0, -12 * e); word(l.month, e, 12 * (1 - e));
    const w = 15 * s, g = 5 * s, x0 = W / 2 - (w * 12 + g * 11) / 2;
    for (let m = 1; m <= 12; m++) { const on = m === l.month; c.globalAlpha = a * (on ? mix(.3, 1, e) : m === prev ? mix(1, .3, e) : .3); c.fillStyle = on || m === prev ? '#ffd447' : '#dcebff'; c.beginPath(); c.roundRect(x0 + (m - 1) * (w + g), y + 13 * s, w, 4 * s, 2 * s); c.fill(); }
  }

  summary(T, time, W, H, s) {
    const c = this.ctx, I = T.info, items = [[I.trips, 'CHUYẾN ĐI'], [I.places.length, 'ĐỊA DANH'], [I.legs, 'CHẶNG']]; if (I.countries > 1) items.push([I.countries, 'QUỐC GIA']);
    const w = Math.min(190 * s, W * .9 / items.length), x0 = W / 2 - w * (items.length - 1) / 2;
    items.forEach(([n, t], i) => {
      const e = smooth((time - T.legsEnd - .8 - i * .15) / .6), y = H * .872 + (1 - e) * 22 * s; c.save(); c.globalAlpha = e; c.textAlign = 'center'; c.fillStyle = '#fff';
      c.font = `700 ${56 * s}px ${NUM}`; c.fillText(Math.round(n * smooth((time - T.legsEnd - .8 - i * .15) / 1)), x0 + w * i, y);
      c.font = `700 ${14 * s}px ${BODY}`; c.letterSpacing = `${1.6 * s}px`; c.fillStyle = '#a9c6e6'; c.fillText(t, x0 + w * i, y + 29 * s);
      if (i) { c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(x0 + w * (i - .5), y - 38 * s, 1.2 * s, 60 * s); } c.restore();
    });
  }
}
const samePoint = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-4;
