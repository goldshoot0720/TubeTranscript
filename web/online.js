import { api } from "./api";

const assembly = "https://api.assemblyai.com/v2";

export function youtubeId(text) {
  let url;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const id = url.hostname === "youtu.be" ? url.pathname.slice(1)
    : /^(www\.|m\.|music\.)?youtube\.com$/.test(url.hostname)
      ? url.pathname === "/watch" ? url.searchParams.get("v")
        : url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/)?.[1] : null;
  return /^[a-zA-Z0-9_-]{11}$/.test(id || "") ? id : null;
}

async function jsonRequest(url, headers, body) {
  const response = await fetch(url, {headers, method: body === undefined ? "GET" : "POST", body});
  const json = await response.json();
  if (!response.ok) throw new Error(json.error?.message || json.error || "服務回應錯誤（" + response.status + "）");
  return json;
}

async function poll(read, terminal) {
  for (;;) {
    const value = await read();
    if (terminal(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
}

// Save provider job IDs so a page refresh or translation retry reuses the paid work.
function readJob(key) {
  try { return JSON.parse(sessionStorage.getItem(key)) || {}; } catch { return {}; }
}

export async function transcribeOnline({id, source, target, assemblyKey}, status) {
  const key = "tt.online." + id;
  const job = readJob(key);
  const save = () => sessionStorage.setItem(key, JSON.stringify(job));
  const speechHeaders = {authorization: assemblyKey};
  const jsonHeaders = {"content-type": "application/json"};

  status("正在確認轉錄服務金鑰…");
  await jsonRequest(assembly + "/transcript?limit=1", speechHeaders);
  status("正在取得 YouTube 影片…");
  const response = await fetch("/api/media?id=" + encodeURIComponent(id));
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail || "線上讀取影片失敗（" + response.status + "）。尚未送出轉錄。");
  }
  if (!response.headers.get("content-type")?.startsWith("video/")) throw new Error("線上服務未回傳影片。");
  const media = await response.blob();
  const title = decodeURIComponent(response.headers.get("X-Video-Title") || id);
  const uploader = decodeURIComponent(response.headers.get("X-Video-Channel") || "");
  const field = "transcript_" + source;
  if (!job[field]) {
    status("正在將影片送至 AssemblyAI…");
    const upload = await jsonRequest(assembly + "/upload", {...speechHeaders, "content-type":"application/octet-stream"}, media);
    const language = source === "auto" ? {language_detection:true} : {language_code:source};
    const transcript = await jsonRequest(assembly + "/transcript", {...speechHeaders, ...jsonHeaders},
      JSON.stringify({audio_url:upload.upload_url, speech_models:["universal-2"], punctuate:true, format_text:true, ...language}));
    job[field] = transcript.id;
    save();
  }
  status("正在辨識語音…");
  const transcript = await poll(() => jsonRequest(assembly + "/transcript/" + job[field], speechHeaders),
    t => t.status === "completed" || t.status === "error");
  if (transcript.status === "error") {
    delete job[field]; save();
    throw new Error(transcript.error || "AssemblyAI 語音辨識失敗。");
  }
  const words = (transcript.words || []).map(w => ({s:w.start,e:w.end,t:w.text}));
  if (!words.length) throw new Error("這支影片沒有可辨識的語音。");
  const language = (transcript.language_code || source).split(/[-_]/)[0];
  const cues = [];
  for (let i = 0; i < words.length;) {
    let end = Math.min(i + 240, words.length);
    if (end < words.length) {
      while (end > i + 120 && !/[.!?。！？]$/.test(words[end - 1].t)) end--;
    }
    status("正在翻譯字幕（" + Math.round(i / words.length * 100) + "%）…");
    const batch = await api("/api/online", {method:"POST",
      body:JSON.stringify({action:"translate",words:words.slice(i,end),language,target})});
    cues.push(...batch.cues);
    i = end;
  }
  const duration = transcript.audio_duration || words[words.length-1].e / 1000;
  return {media, data:{video:{id,title,duration,uploader},
    lang:{detected:language,target},cues,stats:{cues:cues.length,translated:cues.filter(c=>c.trans).length}}};
}
