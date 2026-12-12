import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Brand, Header, StudioHeading } from "./Header";
import { TranscriptionForm } from "./TranscriptionForm";
import { Review } from "./Review";
import { api } from "./api";
import { readKey, storeKey, forgetKey } from "./keyCache";
import { transcribeOnline, youtubeId } from "./online";
import "./hosted.css";

function continueLocal({ video, src_lang, target_lang }) {
  const target = new URL("http://127.0.0.1:8765/");
  target.hash = new URLSearchParams({video, src_lang, target_lang}).toString();
  location.assign(target.href);
}

function Preview({ id, mode, changeMode }) {
  const [title, setTitle] = useState("");
  useEffect(() => {
    setTitle("");
    if (!id) return;
    const controller = new AbortController();
    fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://youtu.be/"+id),
      {signal:controller.signal}).then(r=>r.ok ? r.json() : null).then(d=>{
        if (!controller.signal.aborted) setTitle(d?.title || "");
      }).catch(()=>{});
    return () => controller.abort();
  }, [id]);
  return <section className="online-preview" aria-label={id ? "來源影片預覽" : "字幕樣式預覽"}>
    <div className="preview-label"><span className="screen-icon" aria-hidden="true"/> {id ? "來源影片預覽" : "字幕樣式預覽"}</div>
    <div className={"preview-image" + (id ? " has-source" : "")}>
      <img src={id ? "https://i.ytimg.com/vi/"+id+"/hqdefault.jpg" : "/static/earthrise.webp"}
        alt={id ? "YouTube 影片縮圖" : "從月面看見升起的地球，NASA 阿波羅 8 號攝"}/>
      {!id && <div className="preview-lines">{mode !== "trans" && <span>Earth rises above the lunar horizon.</span>}
        {mode !== "orig" && <strong>地球從月球地平線升起。</strong>}</div>}
    </div>
    <div className="preview-caption">
      <strong>{id ? title || "YouTube 來源影片" : "地球升起"}</strong>
      {id ? <a target="_blank" rel="noopener" href={"https://youtu.be/"+id}>在 YouTube 查看 ↗</a>
        : <a href="https://images.nasa.gov/details/as08-14-2383" target="_blank" rel="noopener">NASA · Apollo 8 ↗</a>}
    </div>
    {!id && <div className="preview-modes" aria-label="預覽字幕語言">{[["both","雙語"],["orig","原文"],["trans","譯文"]].map(([value,label])=>
      <button type="button" key={value} aria-pressed={mode===value} onClick={()=>changeMode(value)}>{label}</button>)}</div>}
  </section>;
}

function HostedStudio() {
  const [local, setLocal] = useState(false);
  const [speechKey, setSpeechKey] = useState("");
  const [settings, setSettings] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [remember, setRemember] = useState(false);
  const [url, setUrl] = useState("");
  const [source, setSource] = useState("auto");
  const [target, setTarget] = useState("zh-TW");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [captions, setCaptions] = useState({mode:"both",size:1,offset:0});
  useEffect(() => {
    readKey().then(speech => {
      setSpeechKey(speech || ""); setRemember(!!speech); setSettings(!speech);
    }).catch(() => {}).finally(() => setLoaded(true));
  }, []);

  async function start(e) {
    e.preventDefault();
    if (busy) return;
    const id = youtubeId(url.trim());
    if (!id) { setError("請輸入單支 YouTube 影片的完整網址。"); return; }
    if (!speechKey.trim()) {
      setSettings(true); setError("請輸入 AssemblyAI API 金鑰。"); return;
    }
    setBusy(true); setError(""); setResult(null);
    try {
      if (remember) await storeKey(speechKey.trim());
      const output = await transcribeOnline({id,source,target,assemblyKey:speechKey.trim()},setStatus);
      setResult(output);
      const count = output.data.stats.cues - output.data.stats.translated;
      setStatus(count ? "已完成，另有 " + count + " 句未取得譯文。" : "");
    } catch (err) {
      setStatus(""); setError(err.message);
    } finally { setBusy(false); }
  }
  async function clearKeys() {
    try {
      await forgetKey();
      setSpeechKey(""); setRemember(false); setStatus("已清除這個瀏覽器的金鑰。");
    } catch (err) { setError(err.message); }
  }
  if (local) return <>
    <Header hosted onReturnOnline={() => setLocal(false)}/>
    <main>
      <StudioHeading/>
      <TranscriptionForm initialDraft={{video:url.trim(), src_lang:source, target_lang:target}} onContinueLocal={continueLocal}/>
    </main>
  </>;

  const name = (fmt, mode) => (result.data.video.title || "影片").replace(/[\\/:*?"<>|]/g,"_").slice(0,70) +
    "_" + ({both:"雙語",orig:"原文",trans:"譯文"}[mode]) + "." + fmt;
  const online = result && {
    media:result.media,
    async renderVideo(options, progress) {
      const {burnCaptions} = await import("./onlineVideo");
      const blob = await burnCaptions(result.media,result.data.cues,options,progress);
      return {url:URL.createObjectURL(blob),filename:name("mp4",options.mode)};
    },
    async saveSubtitle(format,mode) {
      const {text} = await api("/api/online", {method:"POST",body:JSON.stringify({action:"export",format,mode,cues:result.data.cues})});
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text],{type:"text/plain;charset=utf-8"}));
      a.download = name(format,mode); a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    }
  };
  return <>
    <header className="online-nav"><div><Brand/><nav>{result
      ? <button className="ghost-btn" onClick={()=>{setResult(null);setStatus("");}}>新增轉錄</button>
      : <button className="ghost-btn" disabled={busy} onClick={()=>setLocal(true)}>本機轉錄</button>}
      <a href="https://github.com/goldshoot0720/TubeTranscript/releases/latest" target="_blank" rel="noopener">下載桌面版 ↗</a></nav></div></header>
    <main className={result ? "online-review" : "online-workspace"}>
      {!result && <>
        <header className="online-heading"><h1>線上雙語字幕工作室</h1><p>從 YouTube 影片建立雙語字幕，校閱後即可匯出 MP4。</p></header>
        <div className="online-grid">
        <Preview id={youtubeId(url.trim())} mode={captions.mode} changeMode={mode=>setCaptions({...captions,mode})}/>
        <form className="online-form" onSubmit={start}>
          <h2>新增轉錄</h2>
          <label htmlFor="url">YouTube 影片網址</label>
          <input id="url" type="url" required value={url} onChange={e=>setUrl(e.target.value)} placeholder="貼上 YouTube 影片網址" disabled={busy}/>
          <div className="options">
            <div className="field"><label htmlFor="srcLang">來源語言</label>
              <select id="srcLang" value={source} disabled={busy} onChange={e=>setSource(e.target.value)}>
                <option value="auto">自動偵測</option><option value="en">英文</option><option value="ja">日文</option><option value="ko">韓文</option>
              </select></div>
            <div className="field"><label htmlFor="targetLang">中文字幕</label>
              <select id="targetLang" value={target} disabled={busy} onChange={e=>setTarget(e.target.value)}>
                <option value="zh-TW">繁體中文</option><option value="zh-CN">簡體中文</option>
              </select></div>
          </div>
          <details open={settings} onToggle={e=>setSettings(e.currentTarget.open)}>
            <summary>AssemblyAI 語音辨識<span>{speechKey ? "已填寫" : "設定金鑰"}</span></summary>
            <div className="online-key"><label htmlFor="key-AssemblyAI">API 金鑰
              <a href="https://www.assemblyai.com/dashboard/api-keys" target="_blank" rel="noopener">取得金鑰 ↗</a></label>
              <input id="key-AssemblyAI" type="password" autoComplete="off" value={speechKey} disabled={!loaded || busy}
                placeholder="輸入 AssemblyAI API Key" onChange={e=>setSpeechKey(e.target.value)}/>
            <label><input type="checkbox" checked={remember} disabled={busy} onChange={async e=>{
              setRemember(e.target.checked);
              if (!e.target.checked) try { await forgetKey(); }
              catch (err) { setError(err.message); }
            }}/> 在此瀏覽器記住金鑰</label>
            {remember && <button type="button" className="link-btn" disabled={busy} onClick={clearKeys}>清除已存金鑰</button>}</div>
          </details>
          <div className="online-submit"><button id="runBtn" className="primary-btn" disabled={!loaded || busy}>{busy ? "處理中…" : "產生雙語字幕"} <span aria-hidden="true">→</span></button>
            <span className="hint">語音辨識依你的 AssemblyAI 方案計費。</span></div>
          {error && <div className="error-box" role="alert">{error}</div>}
          {status && <p role="status">{status}</p>}
        </form></div></>}
      {result && status && <p role="status">{status}</p>}
      {result && <Review data={result.data} visible={true} captions={captions} setCaptions={setCaptions} online={online}/>}
    </main>
  </>;
}
createRoot(document.getElementById("root")).render(<HostedStudio/>);
