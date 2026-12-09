import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, fmtTime } from "./api";
import { attachPlayer } from "./player";

function VideoExport({ jobId, file, mode, size, offset }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(null);
  const query = new URLSearchParams({source: file ? "local" : "youtube", mode, size,
    offset_ms: Math.round(offset * 1000)}).toString();
  const download = ready?.query === query && ready.file === file ? ready.result : null;

  async function prepare() {
    setBusy(true);
    setReady(null);
    setError("");
    try {
      const result = await api(`/api/jobs/${jobId}/video-export?${query}`, {
        method: "POST", headers: {"content-type": "application/octet-stream"}, body: file
      });
      setReady({result, query, file});
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="export video-export">
    <button className="export-btn primary" type="button" disabled={busy} onClick={prepare}>
      {busy ? "正在匯出 MP4…" : "匯出含字幕影片"}
    </button>
    <span className="video-source">{file ? `來源：${file.name}` : "來源：YouTube"}</span>
    <span role="status">{busy ? "正在準備影片並燒錄字幕，請保持視窗開啟。" : download &&
      <a href={download.url}>儲存 MP4（30 分鐘內有效）</a>}</span>
    {error && <div className="error-box" role="alert">{error}</div>}
  </div>;
}

export function Review({ data, jobId, visible, captions, setCaptions }) {
  const root = useRef(null);
  const fileInput = useRef(null);
  const player = useRef(null);
  const copyTimer = useRef();
  const {mode, size, offset} = captions;
  const setMode = mode => setCaptions(previous => ({...previous, mode}));
  const setSize = size => setCaptions(previous => ({...previous, size}));
  const setOffset = offset => setCaptions(previous => ({...previous, offset}));
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState(false);
  const [localFile, setLocalFile] = useState(null);
  const video = data.video;
  const lang = data.lang.detected?.split("_")[0] || "";
  const names = {en:"英文", ja:"日文", zh:"中文", ko:"韓文", es:"西班牙文", fr:"法文", de:"德文"};
  const meta = [fmtTime((video.duration || 0) * 1000), data.stats.cues + " 句",
    (names[lang] || lang.toUpperCase()) + " → " + (data.lang.target === "zh-TW" ? "繁中" : "簡中"), video.uploader].filter(Boolean);
  const query = search.trim().toLowerCase();

  useLayoutEffect(() => {
    player.current = attachPlayer(root.current, data);
    return () => { clearTimeout(copyTimer.current); player.current.dispose(); };
  }, [data]);
  useEffect(() => { player.current.setCaptions(mode, offset); }, [data, mode, offset]);
  useEffect(() => {
    if (visible) root.current.scrollIntoView({behavior:"smooth", block:"start"});
    else player.current.pause();
  }, [visible]);

  const chooseFile = () => fileInput.current.click();
  function openFile(e) {
    const file = e.target.files[0];
    if (file) {
      setLocalFile(file);
      player.current.openLocalMedia(file);
    }
    e.target.value = "";
  }
  function download(e) {
    const btn = e.target.closest("button[data-fmt]");
    if (btn) location.href = `/api/jobs/${jobId}/export?fmt=${btn.dataset.fmt}&mode=${btn.dataset.mode}`;
  }
  async function copyAll() {
    const text = data.cues.map(c => `[${fmtTime(c.start)}] ${c.orig}${c.trans ? " / " + c.trans : ""}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1400);
    } catch { alert("複製失敗，請改用下載 TXT。"); }
  }

  return (
    <section className="result" id="result" ref={root} hidden={!visible}>
        <div className="result-head">
          <img className="r-thumb" id="rThumb" alt="" src={video.thumbnail || undefined} hidden={!video.thumbnail} />
          <div className="titles">
            <h2 id="rTitle">{video.title || "未命名影片"}</h2>
            <p id="rTitleTrans" hidden={!video.title_trans}>{video.title_trans}</p>
          </div>
          <div className="meta" id="rMeta">{meta.map((text, i) => <span key={i}>{text}</span>)}</div>
        </div>

        <div className="workspace">
          <div className="player-col">
            <div className="stage" id="stage">
              <div id="ytHost"></div>
              <video id="localVideo" aria-label="本機影片" controls playsInline hidden>
                <track id="localCaptions" kind="captions" label="TubeTranscript 字幕" default />
              </video>
              <div className={`subs ${mode === "trans" ? "hide-orig" : mode === "orig" ? "hide-trans" : ""}`} id="subs" style={{"--scale":size}}>
                <div className="sub-orig" id="subOrig"></div>
                <div className="sub-trans" id="subTrans"></div>
              </div>
              <div className="stage-msg" id="stageMsg" hidden>
                <div className="recovery"><p id="playerMessage" role="status" aria-live="polite"></p>
                  <button id="chooseFallback" onClick={chooseFile} type="button">選取本機影音</button>
                  <a id="watchOriginal" target="_blank" rel="noopener" hidden>在 YouTube 開啟</a>
                </div>
              </div>
            </div>

            <div className="controls">
              <div className="seg" id="modeSeg">
                <button data-mode="both" className={mode === "both" ? "on" : ""} onClick={() => setMode("both")}>雙語</button>
                <button data-mode="orig" className={mode === "orig" ? "on" : ""} onClick={() => setMode("orig")}>原文</button>
                <button data-mode="trans" className={mode === "trans" ? "on" : ""} onClick={() => setMode("trans")}>譯文</button>
              </div>

              <div className="ctrl-group">
                <span className="ctrl-label">字級</span>
                <div className="seg small" id="sizeSeg">
                  <button data-size="0.82" className={size === 0.82 ? "on" : ""} onClick={() => setSize(0.82)}>A</button>
                  <button data-size="1" className={size === 1 ? "on" : ""} onClick={() => setSize(1)}>A</button>
                  <button data-size="1.24" className={size === 1.24 ? "on" : ""} onClick={() => setSize(1.24)}>A</button>
                </div>
              </div>

              <div className="ctrl-group">
                <span className="ctrl-label">延遲</span>
                <input type="range" id="offset" aria-label="字幕延遲秒數" min="-1.5" max="1.5" step="0.1" value={offset} onChange={e => setOffset(Number(e.target.value))} />
                <span className="ctrl-val" id="offsetVal">{offset > 0 ? "+" : ""}{offset.toFixed(1)}s</span>
              </div>

              <div className="ctrl-spacer"></div>

              <input ref={fileInput} id="localFile" onChange={openFile} type="file" accept="video/*,audio/*" hidden />
              <button className="ghost-btn" id="chooseLocal" onClick={chooseFile} type="button">選取本機影音</button>
              <button className="icon-btn" id="fsBtn" onClick={() => player.current?.toggleFullscreen()} title="全螢幕（F）">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>
              </button>
            </div>

            <div className="export">
              <div className="export-label">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M12 3v12M7 11l5 5 5-5M4 20h16"/></svg>
                下載字幕檔
              </div>
              <div className="export-btns" id="exportBtns" onClick={download}>
                <button data-fmt="srt" data-mode="both" className="export-btn primary">SRT 雙語</button>
                <button data-fmt="srt" data-mode="orig" className="export-btn">SRT 原文</button>
                <button data-fmt="srt" data-mode="trans" className="export-btn">SRT 譯文</button>
                <button data-fmt="ass" data-mode="both" className="export-btn">ASS</button>
                <button data-fmt="vtt" data-mode="both" className="export-btn">VTT</button>
                <button data-fmt="txt" data-mode="both" className="export-btn">TXT</button>
              </div>
              <button className="ghost-btn copy-btn" id="copyAll" onClick={copyAll}>{copied ? "已複製" : "複製全文"}</button>
            </div>
            <VideoExport jobId={jobId} file={localFile} mode={mode} size={size} offset={offset}/>
          </div>

          <aside className="side">
            <div className="side-head">
                <span>字幕時間軸</span>
              <span className="count" id="cueCount">{data.stats.cues} 句</span>
            </div>
            <div className="search-wrap">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
              <input id="search" value={search} onChange={e => setSearch(e.target.value)} aria-label="搜尋字幕" placeholder="搜尋字幕…" spellCheck="false" />
            </div>
            <div className="cue-list" id="cueList">
                {data.cues.map((cue, i) => <button type="button" className="cue" key={i} data-i={i}
                  hidden={!!query && ![cue.orig, cue.trans].some(text => text?.toLowerCase().includes(query))}
                  onClick={() => player.current?.seekTo(cue.start)}>
                  <span className="time">{fmtTime(cue.start)}</span>
                  <span><span className="o">{cue.orig}</span><span className="t">{cue.trans}</span></span>
                </button>)}
              </div>
          </aside>
        </div>
      </section>
  );
}
