// Toán trên mặt cầu. Điểm là vector đơn vị [x,y,z], z hướng Bắc.
export const RAD = Math.PI / 180;
export const EARTH_KM = 6371;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
export const smoother = t => { t = clamp(t); return t * t * t * (t * (6 * t - 15) + 10); };
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const vec = (lat, lon) => { const c = Math.cos(lat * RAD); return [c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)]; };
export const latLon = p => [Math.asin(clamp(p[2], -1, 1)) / RAD, Math.atan2(p[1], p[0]) / RAD];
export const angle = (a, b) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));

export function slerp(a, b, t) {
  const w = angle(a, b), s = Math.sin(w);
  if (s < 1e-6) return norm([mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]);
  const p = Math.sin((1 - t) * w) / s, q = Math.sin(t * w) / s;
  return [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];
}

// Khung camera nhìn xuống điểm n, hướng Bắc ở phía trên.
export function frame(n) {
  let r = cross([0, 0, 1], n);
  r = Math.hypot(...r) < 1e-6 ? [0, 1, 0] : norm(r);
  return { r, u: cross(n, r), n };
}

export function toQuat({ r, u, n }) {
  const [a, b, c] = r, [d, e, f] = u, [g, h, i] = n, t = a + e + i;
  let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(f - h) / s, (g - c) / s, (b - d) / s, s / 4]; }
  else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; q = [s / 4, (d + b) / s, (g + c) / s, (f - h) / s]; }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; q = [(d + b) / s, s / 4, (h + f) / s, (g - c) / s]; }
  else { const s = Math.sqrt(1 + i - a - e) * 2; q = [(g + c) / s, (h + f) / s, s / 4, (b - d) / s]; }
  return q;
}
export function fromQuat([x, y, z, w]) {
  return {
    r: [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
    u: [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
    n: [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
  };
}
export function qslerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1;
  if (d < 0) { d = -d; s = -1; }
  let p = 1 - t, q = t;
  if (d < 0.9999) { const w = Math.acos(d), k = Math.sin(w); p = Math.sin((1 - t) * w) / k; q = Math.sin(t * w) / k; }
  const o = a.map((v, i) => v * p + b[i] * q * s), l = Math.hypot(...o);
  return o.map(v => v / l);
}

// Phép chiếu phối cảnh. h = độ cao camera (đơn vị bán kính Trái Đất).
export const FOCAL = 1.6, CENTER_Y = 0.53;
export function projector(pose, W, H) {
  const { r, u, n } = pose, d = 1 + pose.h, F = FOCAL * H, cx = W / 2, cy = H * CENTER_Y, lim = 1 / d;
  return p => {
    const z = dot(p, n), k = F / (d - z);
    return { x: cx + dot(p, r) * k, y: cy - dot(p, u) * k, vis: z > lim };
  };
}
