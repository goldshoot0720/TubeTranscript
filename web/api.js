export const fmtTime = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m % 60).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
};

// Long gaps can be instrumental breaks. Keep the actual cue boundaries intact.
export function captionGaps(cues, durationSeconds) {
  const gaps = [];
  let end = 0;
  for (const cue of cues) {
    if (cue.start - end >= 30000) gaps.push([end, cue.start]);
    end = Math.max(end, cue.end);
  }
  const duration = Math.round(durationSeconds * 1000);
  if (duration - end >= 30000) gaps.push([end, duration]);
  return gaps;
}

export async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...opts,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = (data && (data.detail || data.message)) || `請求失敗（${res.status}）`;
    throw Object.assign(new Error(msg), {status: res.status});
  }
  if (data == null) throw new Error('本機服務回應格式異常。');
  return data;
}
