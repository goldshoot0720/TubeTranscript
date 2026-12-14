import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { api } from "./api";
import { History } from "./History";
import { Header, StudioHeading } from "./Header";
import { TranscriptionForm } from "./TranscriptionForm";
import { Review } from "./Review";

const desktop = new URLSearchParams(location.search).has("desktop");
const steps = ["解析影片", "下載音訊", "上傳音訊", "語音辨識", "切分字幕", "翻譯字幕"];

function linkedJob() {
  const id = new URLSearchParams(location.hash.slice(1)).get("job");
  return /^[a-f0-9]{12}$/.test(id) ? id : null;
}

function linkJob(id) {
  if (desktop || (!id && !linkedJob())) return;
  const url = new URL(location.href);
  url.hash = id ? "job=" + id : "";
  window.history.replaceState(null, "", url);
}

function Progress({ progress, error, retry }) {
  const logBox = useRef(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    if (follow.current && logBox.current) logBox.current.scrollTop = logBox.current.scrollHeight;
  }, [progress]);
  const section = useRef(null);
  const active = !!progress;
  useEffect(() => {
    if (active || error) section.current?.scrollIntoView({block:"nearest"});
  }, [active, error]);
  if (!progress && !error) return null;
  if (!progress) return <div ref={section} role="alert" className="error-box">{error}</div>;
  const step = Math.min(progress?.step || 0, steps.length - 1);
  const percent = Math.round(progress?.progress || 0) + "%";
  return <section ref={section} className="card progress-card" id="progressCard" aria-label="轉錄進度">
    <div className="progress-head" role="status">
      <div className="job-title" id="jobTitle">{progress?.title ? "《" + progress.title + "》" : progress?.message || "轉錄進度"}</div>
      <div className="progress-pct" id="progressPct">{percent}</div>
    </div>
    <div className="bar" role="progressbar" aria-label="轉錄進度" aria-valuenow={Math.round(progress.progress || 0)}><div className="bar-fill" id="barFill" style={{width:percent}}/></div>
    <ol className="stepper" id="steps">{steps.map((label, i) => <li key={label} className={"step " + (i < step ? "done" : i === step ? "active" : "")}>
      <i className="dot">{i < step ? "✓" : i + 1}</i><span>{label}</span></li>)}</ol>
    <div className="logs" id="logs" ref={logBox} onScroll={e => {const box = e.currentTarget; follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;}}>
      {progress?.logs?.map((line, i) => <div className={"log-line " + line.level} key={i}><span className="t">{line.t}</span><span className="m">{line.msg}</span></div>)}
    </div>
    <div className="error-box" id="errorBox" hidden={!error} role="alert">
      {error} {retry && <button type="button" className="ghost-btn" onClick={retry}>重新查詢進度</button>}
    </div>
  </section>;
}

function Studio() {
  const [health, setHealth] = useState({kind:"", text:"檢查環境…"});
  const [history, setHistory] = useState([]);
  const [result, setResult] = useState(null);
  const [page, setPage] = useState("compose");
  const reviewing = page === "review";
  const [captions, setCaptions] = useState({mode:"both", size:1, offset:0});
  const [starting, setStarting] = useState(false);
  const [job, setJob] = useState(() => desktop ? null : linkedJob());
  const [interrupted, setInterrupted] = useState(null);
  const busy = starting || !!job;
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");

  const generation = useRef(0);

  async function refreshHistory() {
    try { setHistory(await api("/api/jobs")); } catch { setHistory([]); }
  }

  function showResult(id, data) {
    linkJob(id);
    setResult({id, data});
    setPage("review");
    setProgress(null);
    setInterrupted(null);
    setError("");
    if (!desktop) refreshHistory();
  }

  async function loadResult(id) {
    const version = ++generation.current;

    try {
      const data = await api(`/api/jobs/${id}/result`);
      if (version !== generation.current) return;
      showResult(id, data);
    } catch (err) {
      if (version === generation.current) setError(err.message);
    }
  }

  useEffect(() => {
    if (!desktop) {
      api("/api/health").then(h => {
        const ready = h.ytdlp && h.ffmpeg;
        setHealth({kind:ready ? "ok" : "bad", text:ready ? "環境就緒" : h.ytdlp ? "缺少 ffmpeg" : "缺少 yt-dlp", whisper:h.whisper});
      }).catch(() => setHealth({kind:"bad", text:"服務未連線"}));
      refreshHistory();
    }
    if (desktop && linkedJob()) loadResult(linkedJob());
    return () => { generation.current++; };
  }, []);

  useLayoutEffect(() => {
    document.body.classList.toggle("desktop-player", desktop);
    document.body.classList.toggle("has-result", reviewing);
    return () => document.body.classList.remove("has-result", "desktop-player");
  }, [reviewing]);

  async function start(payload) {
    generation.current++;
    setStarting(true);
    setInterrupted(null);
    linkJob(null);
    setProgress({message:"準備中…", progress:0, step:0, logs:[]});
    setResult(null);
    setPage("compose");
    setError("");
    try {
      const reply = await api("/api/jobs", {method:"POST", body:JSON.stringify(payload)});
      if (!/^[a-f0-9]{12}$/.test(reply.job_id)) throw new Error("本機服務未回傳有效的任務編號。");
      linkJob(reply.job_id);
      setJob(reply.job_id);
    } catch (err) {
      setProgress(null);
      setError(err.message);
    } finally {
      setStarting(false);
    }
  }

  useEffect(() => {
    if (!job) return;
    const controller = new AbortController();
    const {signal} = controller;
    let failures = 0;
    let timer;
    async function poll() {
      try {
        const status = await api(`/api/jobs/${job}`, {signal});
        if (signal.aborted) return;
        setProgress(status);
        if (status.status === "done") {
          const data = await api(`/api/jobs/${job}/result`, {signal});
          if (signal.aborted) return;
          showResult(job, data);
        } else if (status.status === "running") {
          failures = 0;
          setError("");
          timer = setTimeout(poll, 800);
          return;
        } else {
          linkJob(null);
          setError(status.error || "處理失敗");
        }
      } catch (err) {
        if (signal.aborted) return;
        if (err.status === 404) {
          linkJob(null);
          setProgress(null);
          setError(err.message);
        } else if (failures < 3) {
          setError("暫時無法讀取進度，正在重新連線…");
          timer = setTimeout(poll, 800 * 2 ** failures++);
          return;
        } else {
          setProgress(previous => previous || {message:"等待重新連線", step:0, progress:0});
          setInterrupted(job);
          setError("無法連線至本機工作室。請重新查詢原任務，避免重複轉錄。");
        }
      }
      setJob(null);
    }
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [job]);

  function retry() {
    setError("");
    setJob(interrupted);
    setInterrupted(null);
  }

  function navigate(next) {
    if (next === "history") refreshHistory();
    if (!busy && !interrupted) linkJob(next === "review" ? result?.id : null);
    setPage(next);
    window.scrollTo(0, 0);
  }

  return <>
    {!desktop && <Header health={health} busy={busy} page={page} canResume={!!result} onNavigate={navigate}/>}
    <main>
      {!desktop && <>
        {page === "compose" && <StudioHeading/>}
        <TranscriptionForm active={page === "compose"} onStart={start} busy={busy} whisperAvailable={health.whisper}/>
      </>}
      {page === "compose" && <Progress progress={progress} error={error} retry={interrupted ? retry : null}/>}
      {!desktop && !reviewing && <>
        {page === "history" && error && <div role="alert" className="error-box">{error}</div>}
        <History key={page} history={history} open={loadResult} busy={busy}
          showAll={page === "compose" ? () => navigate("history") : undefined}/>
      </>}
      {result && <Review key={result.id + ":" + (result.data.revision || 0)} data={result.data} jobId={result.id} visible={reviewing}
        captions={captions} setCaptions={setCaptions}/>}
    </main>
  </>;
}

createRoot(document.getElementById("root")).render(<Studio/>);
