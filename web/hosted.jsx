import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Brand } from "./Header";
import { Review } from "./Review";
import { api } from "./api";
import { readKey, storeKey, forgetKey } from "./keyCache";
import { transcribeOnline, youtubeId } from "./online";

function HostedStudio() {
  const [keys, setKeys] = useState({Apify:"",AssemblyAI:""});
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
    Promise.all([readKey("Apify"), readKey("AssemblyAI")]).then(([ap,speech]) => {
      setKeys({Apify:ap || "", AssemblyAI:speech || ""}); setRemember(!!(ap && speech));
    }).catch(() => {}).finally(() => setLoaded(true));
  }, []);

  async function start(e) {
    e.preventDefault();
    if (busy) return;
    const id = youtubeId(url.trim());
    if (!id) { setError("請輸入單支 YouTube 影片的完整網址。"); return; }
    if (!keys.Apify.trim() || !keys.AssemblyAI.trim()) {
      setSettings(true); setError("首次使用請設定 Apify 與 AssemblyAI 金鑰。"); return;
    }
    setBusy(true); setError(""); setResult(null);
    try {
      if (remember) await Promise.all(Object.entries(keys).map(([service,key]) => storeKey(key.trim(),{service})));
      const output = await transcribeOnline({id,source,target,apifyKey:keys.Apify.trim(),assemblyKey:keys.AssemblyAI.trim()},setStatus);
      setResult(output);
      const count = output.data.stats.cues - output.data.stats.translated;
      setStatus(count ? "已完成，另有 " + count + " 句未取得譯文。" : "");
    } catch (err) {
      setStatus(""); setError(err.message);
    } finally { setBusy(false); }
  }
  async function clearKeys() {
    try {
      await Promise.all(["Apify","AssemblyAI"].map(service=>forgetKey(service)));
      setKeys({Apify:"",AssemblyAI:""}); setRemember(false); setStatus("已清除這個瀏覽器的金鑰。");
    } catch (err) { setError(err.message); }
  }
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
    <header className="topbar"><Brand/>{result && <button className="ghost-btn" onClick={()=>{setResult(null);setStatus("");}}>新增轉錄</button>}</header>
    <main className={result ? "" : "hosted-studio"}>
      {!result && <>
        <header className="studio-heading"><h1>線上雙語字幕工作室</h1><p>貼上 YouTube 網址，產生字幕並匯出含字幕影片。</p></header>
        <form className="card input-card" onSubmit={start}>
          <label htmlFor="url">YouTube 影片網址</label>
          <input id="url" type="url" required value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" disabled={busy}/>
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
            <summary>線上服務金鑰</summary>
            <p className="hint">Apify 取得來源影片，AssemblyAI 辨識語音。兩項服務依你的帳戶方案計費。</p>
            {Object.keys(keys).map(service=><div className="field" key={service}>
              <label htmlFor={"key-"+service}>{service} API 金鑰</label>
              <input id={"key-"+service} type="password" autoComplete="off" value={keys[service]} disabled={!loaded || busy}
                onChange={e=>setKeys({...keys,[service]:e.target.value})}/>
              <a href={service === "Apify" ? "https://console.apify.com/settings/integrations" : "https://www.assemblyai.com/dashboard/api-keys"}
                target="_blank" rel="noopener">取得 {service} 金鑰</a>
            </div>)}
            <label><input type="checkbox" checked={remember} disabled={busy} onChange={async e=>{
              setRemember(e.target.checked);
              if (!e.target.checked) try { await Promise.all(Object.keys(keys).map(service=>forgetKey(service))); }
              catch (err) { setError(err.message); }
            }}/> 在此瀏覽器記住金鑰</label>
            <button type="button" className="link-btn" disabled={busy} onClick={clearKeys}>清除已存金鑰</button>
          </details>
          <div className="submit-bar"><span className="hint">處理期間請保持分頁開啟。</span>
            <button id="runBtn" className="primary-btn" disabled={!loaded || busy}>{busy ? "處理中…" : "產生字幕"}</button></div>
        </form></>}
      {error && <div className="error-box" role="alert">{error}</div>}
      {status && <p role="status">{status}</p>}
      {result && <Review data={result.data} visible={true} captions={captions} setCaptions={setCaptions} online={online}/>}
    </main>
  </>;
}
createRoot(document.getElementById("root")).render(<HostedStudio/>);
