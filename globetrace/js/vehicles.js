// Phương tiện nhìn từ trên xuống, mũi hướng lên trên, kích thước khoảng 100 đơn vị.
const P = s => new Path2D(s);
const grad = (c, x0, x1, stops) => { const g = c.createLinearGradient(x0, 0, x1, 0); stops.forEach(([o, v]) => g.addColorStop(o, v)); return g; };

const plane = {
  wing: P('M0-10L48 20Q51 22 51 26L50 29 6 17-6 17-50 29-51 26Q-51 22-48 20Z'),
  tail: P('M0 33L19 46Q20 48 19 50L0 46-19 50Q-20 48-19 46Z'),
  body: P('M0-52C4-52 6.5-43 6.5-33L6 25C5 38 2.5 50 0 52-2.5 50-5 38-6 25L-6.5-33C-6.5-43-4-52 0-52Z'),
};
const DRAW = {
  plane(c) {
    c.fillStyle = '#aebccd'; for (const x of [-21, 21]) { c.beginPath(); c.roundRect(x - 3.6, -4, 7.2, 16, 3.4); c.fill(); }
    c.fillStyle = grad(c, -51, 51, [[0, '#c3cfde'], [.45, '#f7fafd'], [.55, '#e4ebf3'], [1, '#aebccd']]); c.fill(plane.wing);
    c.strokeStyle = 'rgba(70,95,125,.4)'; c.lineWidth = .9; c.beginPath(); c.moveTo(-46, 24); c.lineTo(-7, 11); c.moveTo(46, 24); c.lineTo(7, 11); c.stroke();
    c.fillStyle = '#d7e0ea'; c.fill(plane.tail);
    c.fillStyle = grad(c, -7, 7, [[0, '#aab8c9'], [.4, '#fff'], [.65, '#f3f7fb'], [1, '#9fb0c3']]); c.fill(plane.body);
    c.fillStyle = '#21364f'; c.beginPath(); c.moveTo(-3.8, -41); c.quadraticCurveTo(0, -46, 3.8, -41); c.lineTo(3, -38); c.quadraticCurveTo(0, -40, -3, -38); c.fill();
    c.fillStyle = '#8fa2b8'; c.beginPath(); c.roundRect(-1, 30, 2, 19, 1); c.fill();
  },
  car(c) {
    c.fillStyle = '#15181f'; for (const [x, y] of [[-21, -28], [16, -28], [-21, 17], [16, 17]]) { c.beginPath(); c.roundRect(x, y, 5, 14, 2); c.fill(); }
    c.fillStyle = grad(c, -20, 20, [[0, '#d98a00'], [.3, '#ffc929'], [.7, '#ffbd12'], [1, '#c97c00']]); c.beginPath(); c.roundRect(-19, -42, 38, 84, [15, 15, 11, 11]); c.fill();
    c.fillStyle = '#1d2c40'; c.beginPath(); c.moveTo(-15, -14); c.quadraticCurveTo(0, -25, 15, -14); c.lineTo(12, -5); c.lineTo(-12, -5); c.fill();
    c.beginPath(); c.moveTo(-12, 22); c.lineTo(12, 22); c.lineTo(14, 30); c.quadraticCurveTo(0, 34, -14, 30); c.fill();
    c.fillStyle = '#ffd95c'; c.beginPath(); c.roundRect(-12, -4, 24, 25, 4); c.fill();
    c.fillStyle = '#fffbe0'; for (const x of [-15, 8]) { c.beginPath(); c.roundRect(x, -41, 7, 4, 2); c.fill(); }
    c.fillStyle = '#d92d20'; for (const x of [-16, 9]) { c.beginPath(); c.roundRect(x, 38, 7, 3, 1); c.fill(); }
  },
  train(c) {
    const car = (y, h, r) => { c.fillStyle = grad(c, -13, 13, [[0, '#a3b4c8'], [.4, '#fff'], [1, '#8fa3ba']]); c.beginPath(); c.roundRect(-13, y, 26, h, r); c.fill(); c.fillStyle = '#e5484d'; c.fillRect(-13, y + h * .45, 3, h * .5); c.fillRect(10, y + h * .45, 3, h * .5); c.fillStyle = '#c4d0de'; c.beginPath(); c.roundRect(-5, y + h * .4, 10, h * .4, 2); c.fill(); };
    car(20, 32, 3); car(-15, 33, 3); car(-52, 35, [13, 13, 3, 3]);
    c.fillStyle = '#1d2c40'; c.beginPath(); c.roundRect(-8, -45, 16, 8, [6, 6, 2, 2]); c.fill();
  },
  boat(c) {
    c.fillStyle = grad(c, -18, 18, [[0, '#b8c4d3'], [.5, '#fff'], [1, '#a6b5c7']]); c.fill(P('M0-52C12-36 18-18 18 4L15 46Q0 52-15 46L-18 4C-18-18-12-36 0-52Z'));
    c.fillStyle = '#c98b52'; c.fill(P('M0-40C8-28 12-16 12-4L-12-4C-12-16-8-28 0-40Z'));
    c.fillStyle = '#dbe4ee'; c.beginPath(); c.roundRect(-11, 0, 22, 36, 4); c.fill();
    c.fillStyle = '#1d2c40'; c.beginPath(); c.roundRect(-9, 3, 18, 7, 3); c.fill();
    c.fillStyle = '#e5484d'; c.beginPath(); c.arc(0, 23, 5, 0, 7); c.fill();
  },
};
const cache = new Map();
export function sprite(mode, size) {
  const px = Math.ceil(size), k = mode + px;
  if (!cache.has(k)) {
    const c = document.createElement('canvas'); c.width = c.height = px;
    const g = c.getContext('2d'); g.translate(px / 2, px / 2); g.scale(px / 112, px / 112); DRAW[mode](g); cache.set(k, c);
  }
  return cache.get(k);
}
const SIZE = { plane: 1, car: .74, train: .9, boat: .78 };
export function drawVehicle(c, mode, x, y, ang, size) {
  const s = size * SIZE[mode], img = sprite(mode, size * 1.5);
  c.save(); c.translate(x, y);
  c.save(); c.translate(size * .07, size * .1); c.rotate(ang); c.globalAlpha *= .38; c.filter = 'none'; c.shadowColor = '#000'; c.shadowBlur = size * .1; c.globalCompositeOperation = 'source-over';
  c.drawImage(shade(mode, size * 1.5), -s / 2, -s / 2, s, s); c.restore();
  c.rotate(ang); c.drawImage(img, -s / 2, -s / 2, s, s); c.restore();
}
const dark = new Map();
function shade(mode, size) {
  const k = mode + Math.ceil(size);
  if (!dark.has(k)) { const i = sprite(mode, size), c = document.createElement('canvas'); c.width = c.height = i.width; const g = c.getContext('2d'); g.drawImage(i, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#01060f'; g.fillRect(0, 0, i.width, i.width); dark.set(k, c); }
  return dark.get(k);
}
