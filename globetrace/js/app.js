import { Globe } from './globe.js';
import { Scene, loadFlags, loadBorder, fmt } from './scene.js';
import { buildTimeline, MODES, modeOf } from './timeline.js';
import { loadPlaces, search, searchOnline, parseRoute, country } from './places.js';
import { canExport, decodeAudio, mixAudio, exportVideo } from './media.js';
import { isNative, isAndroid, saveToPhotos, shareFile, keepAwake } from './native.js';

const $ = id => document.getElementById(id), KEY = 'travelrecap.v1', FPS = 30;
const SAMPLE = 'Hà Nội → TP.HCM x2 T1 → Ninh Bình (ô tô) x1 T2 → Đà Nẵng T4 → Hội An (ô tô) → Hà Nội → Bangkok x1 T6 → Tokyo T9 → Seoul → Hà Nội → Paris T12 → London → Hà Nội';
// Đầu năm (tháng 1 đến tháng 3) thường làm recap cho năm vừa qua.
const recapYear = (d = new Date()) => String(d.getFullYear() - (d.getMonth() < 3 ? 1 : 0));
const fresh = () => ({ stops: [], title: 'Hành trình', subtitle: recapYear(), duration: 0, res: 720, introLen: 3, introText: recapYear() + '\nTravel Recap', introSound: true, showMonth: false });
let P = fresh(), T, globe, scene, time = 0, playing = false, exporting = null, result = null, dirty = true, clockBase = 0, actx = null, node = null, mixed = null, rev = 0;
const media = { intro: null, introAudio: null, introMax: 0, music: null, musicName: '' };
const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' });

const SVG = { play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>', up: '<svg viewBox="0 0 24 24"><path d="M6 14l6-6 6 6"/></svg>', down: '<svg viewBox="0 0 24 24"><path d="M6 10l6 6 6-6"/></svg>', del: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg>' };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const mmss = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
const note = t => { $('note').textContent = t || ''; $('note').hidden = !t; };
const opts = extra => ({ title: P.title, subtitle: P.subtitle, introText: P.introText, showMonth: P.showMonth, introFrame: media.intro && video.readyState >= 2 ? video : null, ...extra });
// Chữ còn nguyên mặc định thì không lưu, để năm tự đổi khi sang năm mới.
const store = () => { const s = { ...P }, d = fresh(); for (const k of ['subtitle', 'introText']) if (s[k] === d[k]) delete s[k]; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };

// ---------- Xem trước ----------
function rebuild(keep = true) {
  rev++; mixed = null; stop();
  T = buildTimeline(P, media.intro ? Math.min(P.introLen, media.introMax) : 0);
  time = keep ? Math.min(time, T.total) : 0; dirty = true; store(); clearResult();
  loadFlags(P.stops.map(s => s.cc)).then(() => dirty = true); loadBorder(P.stops[0]?.cc || 'VN').then(() => dirty = true);
  $('sum').textContent = P.stops.length > 1 ? `${fmt(T.info.km)} km, ${T.info.legs} chặng, video dài ${mmss(T.total)}${T.over ? `. Hành trình có nhiều chặng nên video cần dài hơn ${P.duration} giây đã chọn` : ''}` : 'Thêm ít nhất hai điểm để tạo video.';
  $('make').disabled = !T.legs.length || !canExport();
}
const tilesFor = (t, W, H) => globe.needed(T.poseAt(Math.max(t, T.mapStart)), W, H);
function loop() {
  requestAnimationFrame(loop); if (exporting || !T) return;
  if (playing) { time = actx.currentTime - clockBase; if (time >= T.total) { time = T.total; stop(); } dirty = true; }
  if (!dirty && !globe.fading) return; dirty = false;
  const c = $('view'); globe.request([...new Set([...tilesFor(time, c.width, c.height), ...(playing ? tilesFor(Math.min(T.total, time + .9), c.width, c.height) : [])])].slice(0, globe.max));
  scene.render(T, time, opts());
  $('seek').value = time / T.total * 1000; $('clock').textContent = `${mmss(time)} / ${mmss(T.total)}`;
}
async function mix() { return mixed ??= { a: await mixAudio({ total: T.total, introLen: T.intro, intro: media.introAudio, music: media.music, introSound: P.introSound }) }; }
async function play() {
  if (playing || exporting) return; actx ??= new AudioContext(); const r = rev; await actx.resume(); const { a } = await mix(); if (r !== rev || playing || exporting) return;
  if (time >= T.total - .05) time = 0; clockBase = actx.currentTime - time;
  if (a) { node = actx.createBufferSource(); node.buffer = a; node.connect(actx.destination); node.start(0, time); }
  if (media.intro && time < T.intro + .4) { video.currentTime = time; video.play().catch(() => {}); }
  playing = true; ui();
}
function stop() { if (node) { try { node.stop(); } catch {} node = null; } video.pause(); playing = false; ui(); }
function ui() { document.body.classList.toggle('playing', playing); $('play').innerHTML = playing ? SVG.pause : SVG.play; $('play').ariaLabel = playing ? 'Tạm dừng' : 'Phát'; }
video.addEventListener('seeked', () => dirty = true); video.addEventListener('loadeddata', () => dirty = true);
$('play').onclick = () => playing ? stop() : play(); $('big').onclick = play; $('view').onclick = () => playing && stop();
$('seek').oninput = e => { stop(); time = e.target.value / 1000 * T.total; if (media.intro && time < T.intro + .4) video.currentTime = Math.min(time, media.introMax); dirty = true; };

// ---------- Danh sách điểm ----------
function drawStops() {
  $('stops').replaceChildren(...P.stops.map((s, i) => {
    let from = P.stops[0]; for (const x of P.stops.slice(1, i)) if (!x.round) from = x;
    const act = (icon, label, dis, fn) => { const b = el('button', { innerHTML: SVG[icon], ariaLabel: `${label} ${s.name}`, disabled: dis }); b.onclick = fn; return b; };
    const move = d => () => { const a = P.stops;[a[i], a[i + d]] = [a[i + d], a[i]]; a[0].round = 0; changed(); };
    const li = el('li', {}, s.cc ? el('img', { src: `assets/flags/${s.cc}.png`, alt: '' }) : el('i', { className: 'pin' }),
      el('div', { className: 'name' }, el('b', { textContent: s.name }), el('span', { textContent: i ? country(s.cc) : 'Điểm xuất phát' })),
      el('div', { className: 'acts' }, act('up', 'Đưa lên', !i, move(-1)), act('down', 'Đưa xuống', i === P.stops.length - 1, move(1)), act('del', 'Xóa', false, () => { P.stops.splice(i, 1); if (P.stops[0]) P.stops[0].round = 0; changed(); })));
    if (i) {
      const m = el('select', { ariaLabel: `Phương tiện đến ${s.name}` }, el('option', { value: 'auto', textContent: `Tự động (${MODES[modeOf({ ...s, mode: 'auto' }, from)].name.toLowerCase()})` }), ...Object.entries(MODES).map(([v, x]) => el('option', { value: v, textContent: x.name })));
      m.value = s.mode || 'auto'; m.onchange = () => { s.mode = m.value; changed(); };
      const r = el('select', { ariaLabel: `Số lượt đến ${s.name}` }, el('option', { value: 0, textContent: 'Một chiều' }), ...Array.from({ length: Math.max(20, s.round || 0) }, (_, k) => el('option', { value: k + 1, textContent: k ? `Khứ hồi ${k + 1} lượt` : 'Khứ hồi' })));
      r.value = s.round || 0; r.onchange = () => { s.round = +r.value; changed(); }; 
      const d = el('select', { ariaLabel: `Tháng đi ${s.name}` }, el('option', { value: 0, textContent: 'Không ghi tháng' }), ...Array.from({ length: 12 }, (_, k) => el('option', { value: k + 1, textContent: `Tháng ${k + 1}` })));
      d.value = s.month || 0; d.onchange = () => { s.month = +d.value; changed(); }; d.hidden = !P.showMonth; li.append(el('div', { className: P.showMonth ? 'how three' : 'how' }, m, r, d));
    }
    return li;
  }));
  const home = P.stops[0], last = [...P.stops].reverse().find(s => !s.round) || home;
  $('back').hidden = !home || P.stops.length < 2 || last.name === home.name; if (home) $('back').textContent = `Quay về ${home.name}`; $('clear').hidden = !home;
}
const changed = () => { drawStops(); rebuild(); };
function add(p) { const last = P.stops.at(-1); if (last && last.name === p.name && !last.round) return note(`${p.name} đang là điểm cuối rồi.`); P.stops.push({ name: p.name, lat: p.lat, lon: p.lon, cc: p.cc, mode: 'auto', round: 0, month: 0 }); note(''); changed(); }
$('back').onclick = () => add(P.stops[0]);
$('clear').onclick = () => { if (confirm('Xóa toàn bộ điểm đi?')) { P.stops = []; changed(); $('q').scrollIntoView({ block: 'start' }); } };

let cursor = -1;
function hits(items, q, msg) {
  cursor = -1; const box = $('hits');
  const rows = items.map(p => { const b = el('button', { type: 'button' }, p.name, el('small', { textContent: [p.note, country(p.cc)].filter(Boolean).join(', ') })); b.onclick = () => { add(p); $('q').value = ''; box.hidden = true; $('q').focus(); }; return el('li', {}, b); });
  if (msg) rows.push(el('li', {}, el('p', { textContent: msg })));
  if (q) { const b = el('button', { type: 'button', className: 'web', textContent: `Tìm “${q}” trên OpenStreetMap` }); b.onclick = async () => { hits([], '', 'Đang tìm…'); try { const r = await searchOnline(q); if ($('q').value.trim() === q) hits(r, '', r.length ? '' : 'Không tìm thấy. Bạn có thể dán tọa độ, ví dụ 21.03, 105.85.'); } catch { hits([], q, 'Không kết nối được dịch vụ tìm kiếm.'); } }; rows.push(el('li', {}, b)); }
  box.replaceChildren(...rows); box.hidden = !rows.length;
}
$('q').oninput = e => { const q = e.target.value.trim(); q ? hits(search(q), q.length > 1 ? q : '') : $('hits').hidden = true; };
$('q').onkeydown = e => { const b = [...$('hits').querySelectorAll('button')]; if (e.key === 'Escape') $('hits').hidden = true; if (!b.length || $('hits').hidden) return; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cursor = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length; b.forEach((x, i) => x.classList.toggle('on', i === cursor)); b[cursor].scrollIntoView({ block: 'nearest' }); } if (e.key === 'Enter') { e.preventDefault(); b[Math.max(0, cursor)].click(); } };
document.addEventListener('pointerdown', e => { if (!e.target.closest('.add')) $('hits').hidden = true; });
$('openPaste').onclick = () => { $('paste').hidden = !$('paste').hidden; if (!$('paste').hidden) $('pasteText').focus(); };
$('doPaste').onclick = () => { const { found, missing } = parseRoute($('pasteText').value); if (!found.length) return note(missing.length ? `Chưa nhận ra: ${missing.join(', ')}.` : 'Hãy nhập ít nhất một địa điểm.'); found[0].round = 0; P.stops = found; if (found.some(f => f.month)) $('showMonth').checked = P.showMonth = true; $('paste').hidden = true; note(missing.length ? `Chưa nhận ra: ${missing.join(', ')}. Hãy tìm và thêm các điểm này bằng ô phía trên.` : ''); changed(); };

// ---------- Nội dung ----------
for (const id of ['title', 'subtitle', 'introText']) $(id).oninput = e => { P[id] = e.target.value; store(); clearResult(); dirty = true; };
$('duration').onchange = e => { P.duration = +e.target.value; rebuild(); };
$('introLen').onchange = e => { P.introLen = Math.min(15, Math.max(1, +e.target.value || 3)); e.target.value = P.introLen; rebuild(false); };
$('showMonth').onchange = e => { P.showMonth = e.target.checked; changed(); };
$('introSound').onchange = e => { P.introSound = e.target.checked; rebuild(); };
document.getElementsByName('res').forEach(r => r.onchange = () => { P.res = +r.value; store(); clearResult(); });
$('introFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('introName').textContent = 'Đang đọc…';
  if (video.src) URL.revokeObjectURL(video.src); video.src = URL.createObjectURL(f);
  const ok = await new Promise(r => { video.onloadedmetadata = () => r(true); video.onerror = () => r(false); });
  if (!ok || !video.videoWidth) { dropIntro(); $('introName').textContent = 'Trình duyệt không đọc được tệp này.'; return; }
  media.intro = f; media.introMax = video.duration; media.introAudio = await decodeAudio(f); $('introName').textContent = f.name; $('introOpts').hidden = $('introDel').hidden = false; video.currentTime = .01; rebuild(false);
};
function dropIntro() { media.intro = media.introAudio = null; if (video.src) URL.revokeObjectURL(video.src); video.removeAttribute('src'); $('introName').textContent = 'Không bắt buộc'; $('introOpts').hidden = $('introDel').hidden = true; rebuild(false); }
$('introDel').onclick = dropIntro;
$('musicFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('musicName').textContent = 'Đang đọc…'; const a = await decodeAudio(f); if (!a) { media.music = null; $('musicDel').hidden = true; $('musicName').textContent = 'Trình duyệt không đọc được tệp này.'; } else { media.music = a; $('musicName').textContent = f.name; $('musicDel').hidden = false; } rebuild(); };
$('musicDel').onclick = () => { media.music = null; $('musicName').textContent = 'Không bắt buộc'; $('musicDel').hidden = true; rebuild(); };

// ---------- Xuất ----------
function clearResult() { if (result) { URL.revokeObjectURL(result.url); result = null; } $('done').hidden = true; }
$('make').onclick = async () => {
  stop(); clearResult(); note(''); const ctl = exporting = new AbortController(), W = P.res, H = W * 16 / 9, view = $('view'); let lock = null;
  const panel = [...document.querySelectorAll('.panel button,.panel input,.panel select,.panel textarea,.transport *')].filter(x => x.id !== 'cancel' && !x.disabled); panel.forEach(x => x.disabled = true);
  $('make').hidden = true; $('busy').hidden = false; $('big').hidden = true; $('bar').value = 0; $('pct').textContent = 'Đang chuẩn bị…';
  keepAwake(true);
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  const t0 = performance.now();
  try {
    await Promise.all([loadFlags(P.stops.map(s => s.cc)), loadBorder(P.stops[0].cc || 'VN')]); const { a } = await mix();
    view.width = W; view.height = H;
    const { blob, silent } = await exportVideo({ T, W, H, fps: FPS, canvas: view, audio: a, introFile: media.intro, signal: ctl.signal,
      prepare: t => t < T.intro - .4 ? null : globe.request(tilesFor(t, W, H)), renderFrame: (t, f) => scene.render(T, t, opts({ introFrame: f, instant: true })),
      onProgress: p => { $('bar').value = p; const left = p > .05 ? (performance.now() - t0) / 1000 * (1 - p) / p : 0; $('pct').textContent = `${Math.round(p * 100)}%${left > 1 ? `, còn khoảng ${Math.ceil(left)} giây` : ''}`; } });
    const name = 'globetrace-' + new Date().toISOString().slice(0, 10) + '.mp4'; result = { file: new File([blob], name, { type: 'video/mp4' }), url: URL.createObjectURL(blob) };
    $('save').href = result.url; $('save').download = name; $('share').hidden = !isNative && !navigator.canShare?.({ files: [result.file] });
    $('doneText').textContent = `Video đã xong: ${mmss(T.total)}, ${(blob.size / 1e6).toFixed(1)} MB.${silent ? ' Trình duyệt này không ghi được âm thanh nên video không có tiếng.' : ''}`; $('done').hidden = false;
  } catch (e) { if (e.name !== 'AbortError') { console.error(e); note('Chưa xuất được video. ' + e.message); $('note').scrollIntoView({ block: 'center' }); } }
  finally { lock?.release?.(); keepAwake(false); exporting = null; panel.forEach(x => x.disabled = false); view.width = 720; view.height = 1280; $('make').hidden = false; $('busy').hidden = true; $('big').hidden = false; dirty = true; }
};
$('cancel').onclick = () => exporting?.abort();
if (isNative) { // trong ứng dụng: lưu thẳng vào Ảnh, chia sẻ bằng bảng của hệ thống
  $('studio').remove(); $('more').remove(); // phần giới thiệu chỉ dành cho trang web
  const save = $('save'), share = $('share'); save.textContent = isAndroid ? 'Lưu vào thư viện' : 'Lưu vào Ảnh'; save.className = 'cta native'; save.setAttribute('role', 'button'); share.textContent = 'Chia sẻ'; share.className = 'soft'; save.after(share);
  let busy = false;
  const run = async (fn, ok, fail) => { if (busy || !result) return; busy = true; save.style.opacity = share.style.opacity = .5; try { await fn(result.file); if (ok) $('doneText').textContent = ok; } catch (e) { if (!/cancel/i.test(e.message || '')) { console.error(e); $('doneText').textContent = e.code === 'accessDenied' ? 'Ứng dụng chưa được phép lưu vào Ảnh. Hãy bật quyền trong Cài đặt, hoặc dùng nút Chia sẻ.' : `${fail} ${e.message || ''}`; } } finally { busy = false; save.style.opacity = share.style.opacity = ''; } };
  save.onclick = e => { e.preventDefault(); run(saveToPhotos, isAndroid ? 'Đã lưu video vào thư viện, thư mục Globetrace.' : 'Đã lưu video vào Ảnh.', 'Chưa lưu được video.'); };
  share.onclick = () => run(shareFile, '', 'Chưa chia sẻ được video.');
} else $('share').onclick = () => navigator.share({ files: [result.file] }).catch(() => {});
addEventListener('beforeunload', e => { if (exporting) e.preventDefault(); });

// ---------- Khởi động ----------
(async () => {
  ui(); try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.stops)) P = { ...fresh(), ...s }; } catch {}
  for (const id of ['title', 'subtitle', 'introText', 'introLen']) $(id).value = P[id]; $('introSound').checked = P.introSound; $('showMonth').checked = P.showMonth; $('duration').value = P.duration; document.querySelector(`[name=res][value="${P.res}"]`).checked = true;
  try {
    globe = new Globe(); globe.onTile = () => dirty = true; scene = new Scene(globe, $('view'));
    await Promise.all([globe.init(), loadPlaces(), ...['700 40px "Space Grotesk"', '500 40px "Be Vietnam Pro"', '700 40px "Be Vietnam Pro"'].map(f => document.fonts.load(f, 'Hà Nội Đường 0123'))]);
    if (!localStorage.getItem(KEY)) P.stops = parseRoute(SAMPLE).found;
    drawStops(); rebuild(false); time = Math.min(2.2, T.total); dirty = true; $('loading').hidden = true; requestAnimationFrame(loop);
    if (!canExport()) note(window.isSecureContext ? 'Trình duyệt này chưa hỗ trợ xuất MP4. Hãy dùng Chrome, Edge hoặc Safari mới.' : 'Xuất video cần mở trang bằng https hoặc localhost.');
  } catch (e) { console.error(e); $('loading').textContent = e.message; }
  if (!isNative && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
window.__app = { get T() { return T; }, get globe() { return globe; }, seek: async t => { stop(); time = t; const c = $('view'); await globe.request(tilesFor(t, c.width, c.height)); scene.render(T, t, opts({ instant: true })); } };
