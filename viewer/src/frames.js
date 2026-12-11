// Recording frames from the frame store (F4, analysis/scripts/frame_store.py; served at /frames/<video>?t= by
// vite.config.js). A stored frame is a JPEG of a crop of the 1920x1080 recording (X-Crop: x,y,w,h), so a caller draws
// the full-frame rectangle (x, y, w, h) from it at (x - dx, y - dy). null when the frame is not stored: the caller seeks
// the video, as before. &seek=1 turns the store off (the video-seek path, for comparing the two).
const USE = !new URLSearchParams(location.search).get('seek');

export const frameStats = { hits: 0, misses: 0, ms: 0 };

export async function storedFrame(video, t) {
  if (!USE || !video) return null;
  const t0 = performance.now();
  const r = await fetch(`/frames/${encodeURIComponent(video)}?t=${t}`);
  if (!r.ok) { frameStats.misses++; return null; }
  const [dx, dy] = (r.headers.get('X-Crop') || '0,0').split(',').map(Number);
  const img = await createImageBitmap(await r.blob());
  frameStats.hits++;
  frameStats.ms += performance.now() - t0;
  return { img, dx, dy };
}
