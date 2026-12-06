import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, fmtTime } from "./api";
import { Header } from "./Header";
import { TranscriptionForm } from "./TranscriptionForm";
import { Review } from "./Review";

const desktop = new URLSearchParams(location.search).has("desktop");
const steps = ["解析影片", "下載音訊", "上傳音訊", "語音辨識", "切分字幕", "翻譯字幕"];
const historyMeta = item => [fmtTime(item.duration * 1000), item.cues + " 句字幕", item.created].filter(Boolean).join("  ·  ");

function Featured({ item, busy, open }) {
  const [loaded, setLoaded] = useState(null);
  return <article className="featured" id="featureCard">
    <div className="feature-art"><div className="waveform" aria-hidden="true"/>
      <img id="featureThumb" alt="" src={item?.thumb || undefined} hidden={!item?.thumb || loaded !== item.thumb}
        onLoad={() => setLoaded(item?.thumb)} onError={() => setLoaded(null)}/>
    </div>
    <div className="feature-body">
      <p className="feature-label">上次完成</p>
      <h2 id="featureTitle">{item ? item.title || "未命名影片" : "尚無字幕紀錄"}</h2>
      <p id="featureMeta">{item ? historyMeta(item) : "完成第一段轉錄後，可在這裡接續校閱。"}</p>
      <button id="featureOpen" className="feature-open" hidden={!item} disabled={busy} onClick={() => open(item.id)}>繼續校閱 <span aria-hidden="true">→</span></button>
    </div>
  </article>;
}

function Library({ dialog, history, open }) {
  function outside(e) {
    if (e.target !== dialog.current) return;
    const rect = e.target.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY > rect.bottom || e.clientY < rect.top) dialog.current.close();
  }
  return <dialog ref={dialog} className="library" id="drawer" aria-labelledby="libraryTitle" onClick={outside}>
    <div className="drawer-head"><h2 id="libraryTitle">最近紀錄</h2>
      <button className="icon-btn" id="drawerClose" aria-label="關閉最近紀錄" onClick={() => dialog.current.close()}>×</button>
    </div>
    <div className="drawer-body" id="historyList">
      {!history.length && "目前沒有已完成的轉錄。"}
      {history.map(item => <button type="button" className="hist" key={item.id} onClick={() => open(item.id)}>
        <img alt="" loading="lazy" src={item.thumb || undefined}/><span><strong>{item.title || "未命名影片"}</strong><small>{historyMeta(item)}</small></span>
      </button>)}
    </div>
  </dialog>;
}

function Progress({ progress, error }) {
  const logBox = useRef(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    if (follow.current && logBox.current) logBox.current.scrollTop = logBox.current.scrollHeight;
  }, [progress]);
  if (!progress && !error) return null;
  const step = Math.min(progress?.step || 0, steps.length - 1);
  const percent = Math.round(progress?.progress || 0) + "%";
  return <section className="card progress-card" id="progressCard" aria-label="轉錄進度">
    <div className="progress-head">
      <div className="job-title" id="jobTitle">{progress?.title ? "《" + progress.title + "》" : progress?.message || "轉錄進度"}</div>
      <div className="progress-pct" id="progressPct">{percent}</div>
    </div>
    <div className="bar"><div className="bar-fill" id="barFill" style={{width:percent}}/></div>
    <ol className="stepper" id="steps">{steps.map((label, i) => <li key={label} className={"step " + (i < step ? "done" : i === step ? "active" : "")}>
      <i className="dot">{i < step ? "✓" : i + 1}</i><span>{label}</span></li>)}</ol>
    <div className="logs" id="logs" ref={logBox} onScroll={e => {const box = e.currentTarget; follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;}}>
      {progress?.logs?.map((line, i) => <div className={"log-line " + line.level} key={i}><span className="t">{line.t}</span><span className="m">{line.msg}</span></div>)}
    </div>
    <div className="error-box" id="errorBox" hidden={!error} role="alert">{error}</div>
  </section>;
}

function Studio() {
  const [health, setHealth] = useState({kind:"", text:"檢查環境…"});
  const [history, setHistory] = useState([]);
  const [result, setResult] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const [captions, setCaptions] = useState({mode:"both", size:1, offset:0});
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const dialog = useRef(null);
  const generation = useRef(0);

  async function refreshHistory() {
    try { setHistory(await api("/api/jobs")); } catch { setHistory([]); }
  }

  async function loadResult(id) {
    const version = ++generation.current;
    dialog.current?.close();
    try {
      const data = await api(`/api/jobs/${id}/result`);
      if (version !== generation.current) return;
      setResult({id, data});
      setReviewing(true);
      setProgress(null);
      setError("");
      refreshHistory();
    } catch (err) {
      if (version === generation.current) setError(err.message);
    }
  }

  useEffect(() => {
    if (!desktop) {
      api("/api/health").then(h => {
        const ready = h.ytdlp && h.ffmpeg;
        setHealth({kind:ready ? "ok" : "bad", text:ready ? "環境就緒" : h.ytdlp ? "缺少 ffmpeg" : "缺少 yt-dlp"});
      }).catch(() => setHealth({kind:"bad", text:"服務未連線"}));
      refreshHistory();
    }
    const id = location.hash.match(/job=([a-f0-9]{6,})/)?.[1];
    if (id) loadResult(id);
    return () => { generation.current++; };
  }, []);

  useLayoutEffect(() => {
    document.body.classList.toggle("desktop-player", desktop);
    document.body.classList.toggle("has-result", reviewing);
    return () => document.body.classList.remove("has-result", "desktop-player");
  }, [reviewing]);

  async function start(payload) {
    generation.current++;
    setBusy(true);
    setProgress({message:"準備中…", progress:0, step:0, logs:[]});
    setResult(null);
    setReviewing(false);
    setError("");
    try {
      const reply = await api("/api/jobs", {method:"POST", body:JSON.stringify(payload)});
      setJob(reply.job_id);
    } catch (err) { setBusy(false); setError(err.message); }
  }

  useEffect(() => {
    if (!job) return;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const status = await api(`/api/jobs/${job}`, {signal:controller.signal});
        if (controller.signal.aborted) return;
        setProgress(status);
        if (status.status === "error") throw new Error(status.error || "處理失敗");
        if (status.status === "done") {
          await loadResult(job);
          setJob(null);
          setBusy(false);
        } else timer = setTimeout(poll, 800);
      } catch (err) {
        if (controller.signal.aborted) return;
        setBusy(false); setJob(null); setError(err.message);
      }
    }
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [job]);

  return <>
    {!desktop && <Header health={health} busy={busy} reviewing={reviewing} canResume={!!result && !reviewing}
      onCompose={() => { setReviewing(false); requestAnimationFrame(() => document.getElementById("url")?.focus()); }}
      onResume={() => setReviewing(true)} onHistory={() => {dialog.current.showModal(); refreshHistory();}}/>}
    <main>
      {!desktop && <>
        <header className="studio-heading"><h1>雙語字幕工作室</h1><p>從 YouTube 影片建立雙語字幕，依時間軸播放與校閱。</p></header>
        <div className="compose-layout"><Featured item={history[0]} open={loadResult} busy={busy}/><TranscriptionForm onStart={start} busy={busy}/></div>
      </>}
      <Progress progress={progress} error={error}/>
      {result && <Review key={result.id} data={result.data} jobId={result.id} visible={reviewing}
        captions={captions} setCaptions={setCaptions}/>}
      {!desktop && <footer className="foot">TubeTranscript · 本機字幕工作室</footer>}
    </main>
    {!desktop && <Library dialog={dialog} history={history} open={loadResult}/>}
  </>;
}

createRoot(document.getElementById("root")).render(<Studio/>);
