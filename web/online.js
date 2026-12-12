import { api } from "./api.js";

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

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const transient = new Set([408, 429, 500, 502, 503, 504]);

async function jsonRequest(url, headers, body) {
  const method = body === undefined ? "GET" : "POST";
  const response = await fetch(url, {headers, method, body});
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data?.error?.message || data?.error || `AssemblyAI 回應錯誤（${response.status}）`;
    throw Object.assign(new Error(String(message).replaceAll(headers.authorization, "***")), {status:response.status});
  }
  if (!data || typeof data !== "object") throw new Error("AssemblyAI 回應格式異常。");
  return data;
}

// Only retry reading the existing transcript. POST can create a second billable job.
async function poll(id, headers) {
  const deadline = Date.now() + 3600000;
  let failures = 0;
  while (Date.now() < deadline) {
    let result;
    try {
      result = await jsonRequest(assembly + "/transcript/" + encodeURIComponent(id), headers);
    } catch (error) {
      if (!(error instanceof TypeError || transient.has(error.status)) || failures >= 3) throw error;
      await wait(1000 * 2 ** failures++);
      continue;
    }
    if (result.status === "completed" || result.status === "error") return result;
    if (result.status !== "queued" && result.status !== "processing") {
      throw new Error("AssemblyAI 未回傳有效的轉錄狀態。");
    }
    failures = 0;
    await wait(3000);
  }
  throw new Error("語音辨識逾時。請在此分頁重新查詢原任務。");
}

// Save provider job IDs so a page refresh or translation retry reuses the paid work.
const unsaved = new Map();

function readJob(key) {
  if (unsaved.has(key)) return unsaved.get(key);
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  } catch { return {}; }
}

function saveJob(key, job) {
  try {
    sessionStorage.setItem(key, JSON.stringify(job));
    unsaved.delete(key);
  } catch { unsaved.set(key, job); }
}

export async function transcribeOnline({id, source, target, assemblyKey}, status) {
  const key = "tt.online." + id;
  const job = readJob(key);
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
    if (!upload.upload_url || typeof upload.upload_url !== "string") throw new Error("AssemblyAI 未回傳上傳網址。");
    const language = source === "auto" ? {language_detection:true} : {language_code:source};
    const transcript = await jsonRequest(assembly + "/transcript", {...speechHeaders, ...jsonHeaders},
      JSON.stringify({audio_url:upload.upload_url, speech_models:["assemblyai-stt-3-7","universal-2"], disfluencies:false, punctuate:true, format_text:true, ...language}));
    if (!transcript.id || typeof transcript.id !== "string") throw new Error("AssemblyAI 未回傳任務 ID。");
    job[field] = transcript.id;
    saveJob(key, job);
  }
  status("正在辨識語音…");
  let transcript;
  try {
    transcript = await poll(job[field], speechHeaders);
  } catch (error) {
    if (error.status !== 404) throw error;
    delete job[field];
    saveJob(key, job);
    throw new Error("找不到原轉錄任務。請先確認使用相同的金鑰，再次送出會建立新任務並可能計費。");
  }
  if (transcript.status === "error") {
    delete job[field]; saveJob(key, job);
    throw new Error(String(transcript.error || "AssemblyAI 語音辨識失敗。").replaceAll(assemblyKey, "***"));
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
  return {media, data:{speech_model_used:transcript.speech_model_used || "", video:{id,title,duration,uploader},
    lang:{detected:language,target},cues,stats:{cues:cues.length,translated:cues.filter(c=>c.trans).length}}};
}
