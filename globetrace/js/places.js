// Tìm địa điểm: dữ liệu có sẵn trong máy, tìm thêm trên mạng chỉ khi người dùng bấm.
let list = [];
export const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐð]/g, 'd').toLowerCase().replace(/[^\p{L}\p{N}']+/gu, ' ').trim();
const region = new Intl.DisplayNames(['vi'], { type: 'region' });
export const country = cc => { try { return cc ? region.of(cc) : ''; } catch { return cc; } };

export async function loadPlaces() {
  const r = await fetch('data/cities.json'); if (!r.ok) throw new Error('Không tải được danh sách địa điểm.');
  list = (await r.json()).map(([name, lat, lon, cc, pop, alias]) => ({ name, lat, lon, cc, pop, key: plain(name), alias: alias ? alias.split('|').map(plain) : [] }));
}
const pick = ({ name, lat, lon, cc }) => ({ name, lat, lon, cc });

export function search(q, limit = 8) {
  const g = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (g && Math.abs(g[1]) <= 90 && Math.abs(g[2]) <= 180) return [{ name: 'Điểm đã ghim', lat: +g[1], lon: +g[2], cc: '' }];
  const k = plain(q); if (!k) return [];
  const hit = [];
  for (const p of list) {
    let s = p.key === k ? 100 : p.alias.includes(k) ? 98 : p.key.startsWith(k) ? 60 : p.alias.some(a => a.startsWith(k)) ? 55 : k.length > 2 && p.key.includes(' ' + k) ? 30 : 0;
    if (s) hit.push([s + Math.log10(1 + p.pop) * 5 + (p.cc === 'VN' ? 14 : 0), p]);
  }
  return hit.sort((a, b) => b[0] - a[0]).slice(0, limit).map(h => pick(h[1]));
}
export const exact = q => { const k = plain(q); const r = search(q, 1)[0]; if (!r) return null; if (!r.cc) return r; const p = list.find(x => x.name === r.name && x.lat === r.lat); return p.key === k || p.alias.includes(k) ? r : null; };

export async function searchOnline(q) {
  const r = await fetch('https://photon.komoot.io/api/?limit=6&q=' + encodeURIComponent(q), { signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error('Dịch vụ tìm kiếm đang bận.');
  return (await r.json()).features.filter(f => f.properties.name).map(f => ({ name: f.properties.name, lat: +f.geometry.coordinates[1].toFixed(5), lon: +f.geometry.coordinates[0].toFixed(5), cc: (f.properties.countrycode || '').toUpperCase(), note: [f.properties.city || f.properties.county, f.properties.state].filter(Boolean).join(', ') }));
}

// "Hà Nội → TP.HCM x3 → Huế (ô tô)"; x3 nghĩa là ba lượt khứ hồi.
export function parseRoute(text) {
  const found = [], missing = [];
  for (let raw of text.split(/→|->|=>|[\n;>]| - | – /)) {
    raw = raw.replace(/^\s*\d+[.)]\s*/, '').trim(); if (!raw) continue;
    let round = 0, mode = 'auto', month = 0;
    const setMonth = n => { if (n >= 1 && n <= 12) month = +n; };
    raw = raw.replace(/\((.+?)\)/, (_, m) => { const k = plain(m), t = k.match(/(?:^| )(?:thang|t) ?(\d{1,2})(?!\d)/); if (t) setMonth(t[1]); mode = /bay/.test(k) ? 'plane' : /o to|xe|oto/.test(k) ? 'car' : /tau hoa|tau lua/.test(k) ? 'train' : /thuy|thuyen|pha/.test(k) ? 'boat' : 'auto'; return ''; }).trim();
    const cutMonth = () => { raw = raw.replace(/\s+(?:tháng\s*|thang\s*|t)(\d{1,2})$/iu, (all, n) => { if (n < 1 || n > 12) return all; setMonth(n); return ''; }).trim(); };
    cutMonth();
    raw = raw.replace(/\s*[x×*]\s*(\d{1,2})$/i, (_, n) => { round = Math.min(50, +n); return ''; }).trim();
    cutMonth();
    const p = exact(raw); if (p) found.push({ ...p, mode, round, month }); else missing.push(raw);
  }
  return { found, missing };
}
