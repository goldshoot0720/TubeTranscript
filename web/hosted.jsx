import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Brand, Header, StudioHeading } from "./Header";
import { Icon } from "./Icon";
import { Preview } from "./Preview";
import { TranscriptionForm, VideoFields } from "./TranscriptionForm";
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

function SourcePreview({ id }) {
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
  return <section className="card preview source-preview" aria-label="來源影片預覽">
    <div className="panel-head">
      <h2><Icon name="screen" size={23}/>來源影片預覽</h2>
      <a className="ghost-btn" href={"https://youtu.be/" + id} target="_blank" rel="noopener">YouTube <Icon name="external" size={15}/></a>
    </div>
    <div className="source-art">
      <Icon name="screen" size={42}/>
      <img src={"https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"} alt="YouTube 影片縮圖" onError={e => { e.currentTarget.hidden = true; }}/>
    </div>
    <strong>{title || "YouTube 來源影片"}</strong>
  </section>;
}

function HostedStudio() {
  const [local, setLocal] = useState(false);
  const [speechKey, setSpeechKey] = useState("");
  const [visible, setVisible] = useState(false);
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
      setSpeechKey(speech || ""); setRemember(!!speech);
    }).catch(() => {}).finally(() => setLoaded(true));
  }, []);

  async function start(e) {
    e.preventDefault();
    if (busy || !loaded) return;
    const id = youtubeId(url.trim());
    if (!id) { setError("請輸入單支 YouTube 影片的完整網址。"); return; }
    if (!speechKey.trim()) {
      setError("請輸入 AssemblyAI API 金鑰。"); return;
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
  const videoId = youtubeId(url.trim());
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
    <header className="topbar">
      <div className="top-inner">
        <Brand/>
        <div className="top-actions online-actions">
          {result
            ? <button type="button" onClick={() => { setResult(null); setStatus(""); setVisible(false); }}><Icon name="plus"/>新增轉錄</button>
            : <button type="button" disabled={busy} onClick={() => setLocal(true)}><Icon name="monitor"/>本機轉錄</button>}
          <a className="ghost-btn" href="https://github.com/goldshoot0720/TubeTranscript/releases/latest" target="_blank" rel="noopener">
            <Icon name="download" size={16}/>下載桌面版
          </a>
        </div>
      </div>
    </header>
    <main className={result ? "online-review" : "online-workspace"}>
      {!result && <>
        <header className="studio-heading">
          <h1>線上雙語字幕工作室</h1>
          <p>將 YouTube 影片轉成雙語字幕，逐句校閱並匯出字幕檔或 MP4。</p>
        </header>
        <div className="compose-layout">
          <form className="card input-card online-form" onSubmit={start}>
            <div className="panel-head"><h2><Icon name="file" size={22}/>新增轉錄</h2></div>
            <VideoFields url={url} setUrl={setUrl} source={source} setSource={setSource}
              target={target} setTarget={setTarget} busy={busy}/>
            <div className="field key-field">
              <div className="key-label">
                <label htmlFor="key-AssemblyAI">AssemblyAI API Key</label>
                <a href="https://www.assemblyai.com/dashboard/api-keys" target="_blank" rel="noopener">取得金鑰 <Icon name="external" size={14}/></a>
              </div>
              <div className="input-wrap">
                <Icon name="key" size={19}/>
                <input id="key-AssemblyAI" type={visible ? "text" : "password"} autoComplete="off" value={speechKey} disabled={!loaded || busy}
                  required spellCheck={false} placeholder="輸入你的 API Key" onChange={e => setSpeechKey(e.target.value)}/>
                <button className="icon-btn" type="button" onClick={() => setVisible(!visible)} aria-label={visible ? "隱藏 Key" : "顯示 Key"}>
                  <Icon name={visible ? "eyeOff" : "eye"}/>
                </button>
              </div>
              <div className="field-foot">
                <label><input type="checkbox" checked={remember} disabled={busy || !loaded} onChange={async e=>{
                  setRemember(e.target.checked);
                  if (!e.target.checked) try { await forgetKey(); }
                  catch (err) { setError(err.message); }
                }}/>在此瀏覽器記住金鑰</label>
                {remember && <button type="button" disabled={busy} onClick={clearKeys}>清除已存金鑰</button>}
              </div>
            </div>
            {error && <div className="error-box" role="alert">{error}</div>}
            {status && <p role="status">{status}</p>}
            <div className="online-submit">
              <button type="submit" id="runBtn" className="primary-btn" disabled={!loaded || busy}>
                {busy ? <span className="spinner"/> : <Icon name="wave" size={19}/>}
                {busy ? "處理中…" : "產生雙語字幕"}
              </button>
              <span className="hint">語音辨識依你的 AssemblyAI 方案計費。</span>
            </div>
          </form>
          {videoId ? <SourcePreview key={videoId} id={videoId}/> :
            <Preview source={source} target={target} mode={captions.mode} onModeChange={mode => setCaptions({...captions, mode})}/>}
        </div>
      </>}
      {result && status && <p role="status">{status}</p>}
      {result && <Review data={result.data} visible={true} captions={captions} setCaptions={setCaptions} online={online}/>}
    </main>
  </>;
}
createRoot(document.getElementById("root")).render(<HostedStudio/>);
