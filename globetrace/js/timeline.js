// Biến danh sách điểm đi thành các chặng, tư thế camera và mốc thời gian.
import { RAD, EARTH_KM, clamp, mix, smoother, vec, latLon, dot, cross, norm, angle, slerp, frame, toQuat, fromQuat, qslerp, projector } from './geo.js';

export const MODES = {
  plane: { name: 'Máy bay', factor: 1 }, car: { name: 'Ô tô', factor: 1.3 },
  train: { name: 'Tàu hỏa', factor: 1.2 }, boat: { name: 'Tàu thủy', factor: 1.1 },
};
const keyOf = p => p.lat.toFixed(2) + ',' + p.lon.toFixed(2);
export const directKm = (a, b) => angle(vec(a.lat, a.lon), vec(b.lat, b.lon)) * EARTH_KM;
export const modeOf = (stop, from) => stop.mode && stop.mode !== 'auto' ? stop.mode : directKm(from, stop) < 260 ? 'car' : 'plane';

export function buildLegs(stops) {
  const legs = []; let cur = stops[0];
  let month = 0; // điểm không ghi tháng thì theo tháng của điểm trước
  const add = (from, to, mode) => {
    if (keyOf(from) === keyOf(to)) return;
    const a = vec(from.lat, from.lon), b = vec(to.lat, to.lon), ang = angle(a, b);
    legs.push({ from, to, a, b, ang, mode, month, km: ang * EARTH_KM * MODES[mode].factor });
  };
  for (const s of stops.slice(1)) {
    const mode = modeOf(s, cur); month = s.month || month;
    if (s.round > 0) for (let i = 0; i < s.round; i++) { add(cur, s, mode); add(s, cur, mode); }
    else { add(cur, s, mode); cur = s; }
  }
  // Các lượt đi trùng tuyến được tách sang hai bên thành hình nan quạt.
  const pairs = new Map();
  for (const l of legs) {
    const ka = keyOf(l.from), kb = keyOf(l.to), flip = ka > kb, k = flip ? kb + '|' + ka : ka + '|' + kb;
    if (!pairs.has(k)) pairs.set(k, []);
    l.flip = flip; l.nth = pairs.get(k).length; pairs.get(k).push(l);
  }
  for (const g of pairs.values()) {
    const rings = Math.ceil(g.length / 2), step = Math.min(.045, .2 / rings);
    for (const l of g) {
      const i = Math.floor(l.nth / 2) + 1, side = l.nth % 2 ? -1 : 1;
      l.off = (l.mode === 'plane' ? step : step * .5) * i * side * (l.flip ? -1 : 1);
    }
  }
  for (const l of legs) {
    const side = norm(cross(l.a, l.b));
    l.at = t => { const p = slerp(l.a, l.b, t), k = l.off * l.ang * Math.sin(Math.PI * t); return norm([p[0] + side[0] * k, p[1] + side[1] * k, p[2] + side[2] * k]); };
    const n = Math.round(clamp(l.ang * 60, 24, 90));
    l.path = Array.from({ length: n + 1 }, (_, i) => l.at(i / n));
  }
  return legs;
}

export function stats(stops, legs) {
  const places = new Map(); stops.forEach(s => places.set(keyOf(s), s));
  let trips = 0, away = false; const home = stops.length ? keyOf(stops[0]) : '';
  for (const l of legs) { if (!away) { trips++; away = true; } if (keyOf(l.to) === home) away = false; }
  return { km: legs.reduce((s, l) => s + l.km, 0), trips, places: [...places.values()], legs: legs.length, countries: new Set(stops.map(s => s.cc).filter(Boolean)).size };
}

// Tìm độ cao camera nhỏ nhất để mọi điểm nằm gọn trong vùng an toàn của khung 9:16.
function fit(points, n, box = [.15, .85, .24, .80], min = .17, max = 5.4) {
  const f = frame(norm(n)), W = 720, H = 1280;
  const ok = h => { const P = projector({ ...f, h }, W, H); return points.every(p => { const s = P(p); return s.vis && s.x > W * box[0] && s.x < W * box[1] && s.y > H * box[2] && s.y < H * box[3]; }); };
  let lo = Math.log(min), hi = Math.log(max);
  if (ok(min)) return { ...f, h: min };
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (ok(Math.exp(m))) hi = m; else lo = m; }
  return { ...f, h: Math.exp(hi) };
}
const centroid = ps => { const c = [0, 0, 0]; ps.forEach(p => { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }); return Math.hypot(...c) < 1e-3 ? ps[0] : norm(c); };

function between(A, B, t) {
  const e = smoother(t), f = fromQuat(qslerp(A.q, B.q, e));
  const gap = angle(A.n, B.n), top = Math.max(A.h, B.h), lift = Math.max(0, Math.log(Math.min(3.2, gap * 1.1) / top));
  return { ...f, h: Math.exp(mix(Math.log(A.h), Math.log(B.h), e) + lift * Math.sin(Math.PI * e)) };
}

// Chia đúng `room` giây cho các chặng theo trọng số, mỗi chặng ít nhất MIN_LEG giây.
// Không đủ chỗ thì mọi chặng nhận MIN_LEG và video dài hơn mức chọn (T.over).
const MIN_LEG = .3;
function share(weights, room) {
  const out = weights.map(() => MIN_LEG); let free = weights.map((_, i) => i), left = room;
  if (room <= MIN_LEG * weights.length) return out;
  for (;;) {
    const k = left / free.reduce((s, i) => s + weights[i], 0), low = free.filter(i => weights[i] * k < MIN_LEG);
    if (!low.length) { free.forEach(i => out[i] = weights[i] * k); return out; }
    left -= MIN_LEG * low.length; free = free.filter(i => !low.includes(i));
  }
}

export function buildTimeline(project, introLen = 0) {
  const { stops } = project, legs = buildLegs(stops), info = stats(stops, legs);
  const T = { stops, legs, info, intro: introLen, open: 2.8, outro: 4.8 };
  const weight = l => (.62 + .34 * Math.log2(1 + l.km / 350)) * (l.nth > 1 ? .62 : 1);
  const raw = legs.reduce((s, l) => s + weight(l), 0), room = project.duration ? project.duration - introLen - T.open - T.outro : 0;
  const k = clamp(62 / (raw || 1), .45, 1.15), durs = project.duration ? share(legs.map(weight), room) : legs.map(l => clamp(weight(l) * k, .3, 5));
  T.mapStart = introLen; let t = introLen + T.open, km = 0;
  for (const [i, l] of legs.entries()) {
    l.start = t; l.dur = durs[i]; t += l.dur; l.km0 = km; km += l.km;
    l.pose = fit(l.path, centroid([l.a, l.b, l.at(.5)]));
  }
  T.legsEnd = t; T.total = t + T.outro; T.over = project.duration > 0 && T.total > project.duration + .01;

  const home = stops[0] ? vec(stops[0].lat, stops[0].lon) : vec(16, 107.5);
  const vn = !stops[0] || stops[0].cc === 'VN';
  T.homePose = vn ? fit([vec(23.3, 104.5), vec(8.5, 105), vec(16, 112), vec(10, 115)], vec(15.6, 109.2), [.08, .92, .2, .8]) : { ...frame(home), h: .8 };
  const [la, lo] = latLon(T.homePose.n);
  T.spacePose = { ...frame(vec(clamp(la - 6, -60, 60), lo - 42)), h: 5.2 };
  const pts = info.places.map(p => vec(p.lat, p.lon));
  const end = fit(pts.length ? pts : [home], centroid(pts.length ? pts : [home]), [.16, .84, .27, .74], .6, 5.2);
  const wide = info.places.length && Math.max(...pts.map(p => angle(p, end.n))) > .5;
  T.endPose = wide ? { ...end, h: 5.2 } : end;
  for (const p of [T.homePose, T.spacePose, T.endPose, ...legs.map(l => l.pose)]) p.q = toQuat(p);

  // Khung nhìn theo từng mốc; chuyển cảnh lấn một chút sang chặng trước.
  const keys = [{ pose: T.spacePose, from: T.mapStart, to: T.mapStart }, { pose: T.homePose, from: T.mapStart, to: T.mapStart + 1.7 }];
  legs.forEach((l, i) => keys.push({ pose: l.pose, from: l.start - (i ? legs[i - 1].dur * .14 : .5), to: l.start + l.dur * .46 }));
  const last = legs.length ? legs[legs.length - 1].dur * .1 : 0;
  keys.push({ pose: T.endPose, from: T.legsEnd - last, to: T.legsEnd + 1.6 });
  T.poseAt = time => {
    let i = 1; while (i < keys.length - 1 && time >= keys[i + 1].from) i++;
    const K = keys[i], p = between(keys[i - 1].pose, K.pose, (time - K.from) / Math.max(.01, K.to - K.from));
    if (time > T.legsEnd) { // quả cầu xoay nhẹ ở cảnh cuối
      const a = (wide ? 5 : 1) * RAD * smoother((time - T.legsEnd) / T.outro) * (T.outro / 5), c = Math.cos(a), s = Math.sin(a);
      return { h: p.h, u: p.u, n: p.n.map((v, j) => v * c - p.r[j] * s), r: p.r.map((v, j) => v * c + p.n[j] * s) };
    }
    return p;
  };
  T.legAt = time => { for (let i = 0; i < legs.length; i++) if (time < legs[i].start + legs[i].dur) return time >= legs[i].start ? i : -1; return legs.length; };
  T.kmAt = time => { const i = T.legAt(time); return i < 0 ? 0 : i >= legs.length ? km : legs[i].km0 + legs[i].km * progress(legs[i], time); };
  return T;
}
export const progress = (l, time) => { const x = clamp((time - l.start) / l.dur / .94 - .04); return mix(x, x * x * (3 - 2 * x), .65); };
