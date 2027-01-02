// Phần chỉ dùng khi trang chạy trong ứng dụng điện thoại (Capacitor). Trên trình duyệt thường isNative = false.
const cap = window.Capacitor;
export const isNative = !!cap?.isNativePlatform?.();
export const isAndroid = cap?.getPlatform?.() === 'android';
const call = (plugin, method, options) => cap.nativePromise(plugin, method, options);

const CHUNK = 3 * 1024 * 1024; // chia hết cho 3 để các đoạn base64 nối liền được
const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob); });

// Ghi từng đoạn ra tệp tạm, tránh đưa cả video qua cầu nối một lần.
async function withFile(file, use, keep) {
  const at = { path: file.name, directory: 'CACHE' };
  try {
    await call('Filesystem', 'writeFile', { ...at, data: await base64(file.slice(0, CHUNK)) });
    for (let i = CHUNK; i < file.size; i += CHUNK) await call('Filesystem', 'appendFile', { ...at, data: await base64(file.slice(i, i + CHUNK)) });
    const { uri } = await call('Filesystem', 'getUri', at);
    return await use(uri);
  } finally { if (!keep) await call('Filesystem', 'deleteFile', at).catch(() => {}); }
}
export const saveToPhotos = file => withFile(file, path => call(isAndroid ? 'Globetrace' : 'Media', 'saveVideo', { path }));
export const shareFile = file => withFile(file, uri => call('Share', 'share', { files: [uri] }), isAndroid); // Android: ứng dụng nhận có thể còn đang đọc tệp
export const keepAwake = on => isAndroid ? call('Globetrace', 'keepAwake', { on }).catch(() => {}) : undefined;
