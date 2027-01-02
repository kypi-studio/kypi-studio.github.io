// Âm thanh và xuất MP4. Mọi xử lý chạy trên thiết bị, không tải tệp lên đâu.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, Input, BlobSource, ALL_FORMATS, CanvasSink, canEncodeVideo, getFirstEncodableAudioCodec } from '../vendor/mediabunny.min.js';

const RATE = 48000;
export const canExport = () => typeof VideoEncoder !== 'undefined' && window.isSecureContext;

export async function decodeAudio(file) {
  const ctx = new OfflineAudioContext(2, 1, RATE);
  try { return await ctx.decodeAudioData(await file.arrayBuffer()); } catch { return null; }
}

// Trộn tiếng của video mở đầu và nhạc nền thành một dải dài bằng video.
export async function mixAudio({ total, introLen, intro, music, introSound }) {
  const voice = intro && introSound && introLen > 0; if (!voice && !music) return null;
  const ctx = new OfflineAudioContext(2, Math.ceil(total * RATE), RATE);
  if (voice) {
    const n = ctx.createBufferSource(), g = ctx.createGain(); n.buffer = intro; n.connect(g).connect(ctx.destination);
    g.gain.setValueAtTime(1, Math.max(0, introLen - .4)); g.gain.linearRampToValueAtTime(0, introLen + .2); n.start(0, 0, introLen + .2);
  }
  if (music) {
    const n = ctx.createBufferSource(), g = ctx.createGain(); n.buffer = music; n.loop = true; n.connect(g).connect(ctx.destination);
    g.gain.setValueAtTime(voice ? .25 : .9, 0); if (voice) { g.gain.setValueAtTime(.25, Math.max(0, introLen - .4)); g.gain.linearRampToValueAtTime(.9, introLen + .4); }
    g.gain.setValueAtTime(.9, Math.max(introLen + .5, total - 2)); g.gain.linearRampToValueAtTime(0, total); n.start(0);
  }
  return ctx.startRendering();
}

async function introFrames(file, times, W, H) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS }), track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) throw new Error('Trình duyệt không đọc được video mở đầu. Hãy thử tệp MP4 (H.264).');
  return new CanvasSink(track, { width: W, height: H, fit: 'cover', poolSize: 2 }).canvasesAtTimestamps(times);
}

// High nén đẹp nhất; nhiều máy Android chỉ có bộ mã hóa Main hoặc Baseline.
async function pickH264(W, H, bitrate) {
  const level = H >= 1920 ? '28' : '1f';
  for (const fullCodecString of [undefined, 'avc1.4d00' + level, 'avc1.4200' + level]) {
    const more = fullCodecString ? { fullCodecString } : {};
    if (await canEncodeVideo('avc', { width: W, height: H, bitrate, ...more })) return more;
  }
  return null;
}

export async function exportVideo({ T, W, H, fps, renderFrame, prepare, introFile, audio, canvas, onProgress, signal }) {
  const bitrate = H >= 1920 ? 14e6 : 8e6;
  const h264 = await pickH264(W, H, bitrate); if (!h264) throw new Error('Trình duyệt không xuất được MP4 ở độ phân giải này. Hãy thử 720p, hoặc dùng Chrome, Edge hay Safari mới.');
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate, keyFrameInterval: 2, ...h264 }); output.addVideoTrack(video, { frameRate: fps });
  let sound = null, silent = false;
  if (audio) { const codec = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 }); if (codec) { sound = new AudioBufferSource({ codec, bitrate: 192000 }); output.addAudioTrack(sound); } else silent = true; }
  const total = Math.ceil(T.total * fps), nIntro = introFile ? Math.min(total, Math.ceil((T.intro + .4) * fps)) : 0;
  const frames = nIntro ? await introFrames(introFile, Array.from({ length: nIntro }, (_, i) => Math.min(i / fps, T.intro)), W, H) : null;
  let lastIntro = null;
  try {
    await output.start(); if (sound) { await sound.add(audio); sound.close(); }
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new DOMException('Đã hủy', 'AbortError');
      const t = i / fps; if (i < nIntro) { const f = (await frames.next()).value; if (f) lastIntro = f.canvas; }
      await prepare(t); renderFrame(t, i < nIntro ? lastIntro : null); await video.add(t, 1 / fps);
      if (i % 6 === 0) { onProgress(i / total); await new Promise(r => setTimeout(r)); }
    }
    await output.finalize(); onProgress(1);
  } catch (e) { if (output.state !== 'finalized') await output.cancel().catch(() => {}); throw e; } finally { await frames?.return?.(); }
  return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), silent };
}
