import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, captionGaps, fmtTime } from "./api";
import { CaptionMode } from "./Preview";
import { Icon } from "./Icon";
import { attachPlayer } from "./player";
import { Proofread } from "./Proofread";

const desktop = new URLSearchParams(location.search).get("desktop") === "1";

function VideoExport({ jobId, file, mode, size, offset, renderOnline }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(null);
  const [saving, setSaving] = useState(false);
  const [savedName, setSavedName] = useState("");
  const [percent, setPercent] = useState(0);
  const query = new URLSearchParams({source: file ? "local" : "youtube", mode, size,
    offset_ms: Math.round(offset * 1000)}).toString();
  const download = ready?.query === query && ready.file === file ? ready.result : null;
  useEffect(() => () => {
    if (ready?.result.url.startsWith("blob:")) URL.revokeObjectURL(ready.result.url);
  }, [ready]);

  async function prepare() {
    setBusy(true);
    setReady(null);
    setError("");
    setSavedName("");
    setPercent(0);
    try {
      const result = renderOnline ? await renderOnline({mode,size,offset}, setPercent) : await api(`/api/jobs/${jobId}/video-export?${query}`, {
        method: "POST", headers: {"content-type": "application/octet-stream"}, body: file
      });
      setReady({result, query, file});
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveInBrowser() {
    setSaving(true);
    setSavedName("");
    setError("");
    try {
      const file = await window.showSaveFilePicker({
        suggestedName: download.filename, id: "subtitled-video", types: [
          {description: "MP4 影片", accept: {"video/mp4": [".mp4"]}}
        ]
      });
      const response = await fetch(download.url);
      if (!response.ok) throw new Error("無法讀取影片，請重新匯出。");
      await response.body.pipeTo(await file.createWritable());
      setSavedName(file.name);
    } catch (err) {
      if (err.name !== "AbortError") setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return <div className="export video-export">
    <button className="export-btn primary" type="button" disabled={busy || saving} onClick={prepare}>
      {busy ? renderOnline ? `正在匯出 MP4（${percent}%）` : "正在匯出 MP4…" : "匯出含字幕影片"}
    </button>
    <span className="video-source">{file ? `來源：${file.name}` : "來源：YouTube"}</span>
    <span role="status">{busy ? "正在準備影片並燒錄字幕，請保持視窗開啟。" : download && savedName && `已儲存 ${savedName}`}</span>
    {download && (desktop && !renderOnline
      ? <a href={`/save-video/${download.url.split("/").pop()}`}>選擇資料夾並儲存 MP4</a>
      : <>
          {window.showSaveFilePicker && <button className="export-btn" type="button" disabled={saving} onClick={saveInBrowser}>
            {saving ? "儲存中…" : "選擇資料夾並儲存 MP4"}
          </button>}
          <a href={download.url} download={download.filename}>下載 MP4</a>
        </>)}
    {error && <div className="error-box" role="alert">{error}</div>}
  </div>;
}

export function Review({ data, jobId, visible, captions, setCaptions, online }) {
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
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState("");
  const [updated, setUpdated] = useState(null);
  const cues = updated?.cues ?? data.cues;
  const missing = cues.filter(cue => !cue.trans?.trim()).length;
  const video = data.video;
  const gaps = captionGaps(cues, video.duration);
  const estimated = cues.filter(cue => cue.estimated).length;
  const lang = data.lang.detected?.split(/[-_]/)[0] || "";
  const names = {en:"英文", ja:"日文", zh:"中文", ko:"韓文", es:"西班牙文", fr:"法文", de:"德文"};
  const modelNames = {"assemblyai-stt-3-7":"AssemblyAI-STT-3.7", "universal-2":"Universal-2"};
  const model = modelNames[data.speech_model_used] || data.speech_model_used;
  const meta = [fmtTime((video.duration || 0) * 1000), data.stats.cues + " 句",
    (names[lang] || lang.toUpperCase()) + " → " + (data.lang.target === "zh-TW" ? "繁中" : "簡中"),
    model, data.whisper?.message, video.uploader].filter(Boolean);
  const query = search.trim().toLowerCase();
  const matches = cues.map(cue => !query || [cue.orig, cue.trans].some(text => text?.toLowerCase().includes(query)));
  const count = matches.filter(Boolean).length;

  useLayoutEffect(() => {
    player.current = attachPlayer(root.current, data, online?.media);
    return () => { clearTimeout(copyTimer.current); player.current.dispose(); };
  }, [data, online?.media]);
  useLayoutEffect(() => {
    if (updated) player.current.updateTranslations(updated);
  }, [updated]);
  useEffect(() => { player.current.setCaptions(mode, offset); }, [data, mode, offset]);
  useEffect(() => {
    if (visible) window.scrollTo(0, 0);
    else player.current.pause();
  }, [visible]);

  const chooseFile = () => fileInput.current.click();
  async function retryTranslations() {
    setRetrying(true);
    setRetryError("");
    try {
      setUpdated(await api(`/api/jobs/${jobId}/retry-translations`, {method:"POST"}));
    } catch (err) {
      setRetryError(err.message);
    } finally {
      setRetrying(false);
    }
  }

  function openFile(e) {
    const file = e.target.files[0];
    if (file) {
      setLocalFile(file);
      player.current.openLocalMedia(file);
    }
    e.target.value = "";
  }
  async function download(e) {
    const btn = e.target.closest("button[data-fmt]");
    if (!btn) return;
    if (online) {
      try { await online.saveSubtitle(btn.dataset.fmt, btn.dataset.mode); }
      catch (err) { alert(err.message); }
    } else location.href = `/api/jobs/${jobId}/export?fmt=${btn.dataset.fmt}&mode=${btn.dataset.mode}`;
  }
  async function copyAll() {
    const text = cues.map(c => `[${fmtTime(c.start)}] ${c.orig}${c.trans ? " / " + c.trans : ""}`).join("\n");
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

          <div className="review-title">
            <div className="titles">
              <h1 id="rTitle">{video.title || "未命名影片"}</h1>
              <p id="rTitleTrans" hidden={!video.title_trans}>{video.title_trans}</p>
            </div>
            {!online && <Proofread jobId={jobId} data={updated || data} disabled={retrying}
              onSaved={setUpdated} onPause={() => player.current?.pause()}/>}
          </div>
          <div className="meta" id="rMeta">{meta.map((text, i) => <span key={i}>{text}</span>)}</div>
          {missing > 0 && <div className="caption-notice" role="status">
            <span>{missing === cues.length ? "尚未取得譯文，目前僅有原文。" : `有 ${missing} 句缺少譯文，播放和匯出時會保留原文。`}</span>
            {!online && <button className="ghost-btn" type="button" onClick={retryTranslations} disabled={retrying}>
              {retrying ? "補譯中…" : `補譯 ${missing} 句`}
            </button>}
            {retryError && <span role="alert">{retryError}</span>}
          </div>}
          {estimated > 0 && <div className="caption-notice">
            已從辨識全文補回 {estimated} 句。標有「約」的時間為估算值，請回放確認。
          </div>}
          {gaps.length > 0 && <div className="caption-notice">
            <span>以下時段沒有原文，可能是間奏或漏辨。點選時間可回放確認。</span>
            {gaps.map(([start,end]) => <button type="button" key={start} onClick={() => player.current.seekTo(start)}>
              {fmtTime(start)}–{fmtTime(end)}
            </button>)}
          </div>}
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
                  {!online && <button id="chooseFallback" onClick={chooseFile} type="button">選取本機影音</button>}
                  <a id="watchOriginal" target="_blank" rel="noopener" hidden>在 YouTube 開啟</a>
                </div>
              </div>
            </div>

            <div className="controls">
              <CaptionMode mode={mode} onChange={setMode}/>
              <div className="ctrl-group">
                <span className="ctrl-label">字級</span>
                <div className="seg small" id="sizeSeg" role="group" aria-label="字幕大小">
                  {[0.82, 1, 1.24].map((value, i) =>
                    <button key={value} data-size={value} aria-label={["小","中","大"][i]} aria-pressed={size === value} onClick={() => setSize(value)}>A</button>)}
                </div>
              </div>

              <div className="ctrl-group">
                <label className="ctrl-label" htmlFor="offset">延遲</label>
                <input type="range" id="offset" aria-label="字幕延遲秒數" min="-1.5" max="1.5" step="0.1" value={offset} onChange={e => setOffset(Number(e.target.value))} />
                <span className="ctrl-val" id="offsetVal">{offset > 0 ? "+" : ""}{offset.toFixed(1)}s</span>
              </div>

              <input ref={fileInput} id="localFile" onChange={openFile} type="file" accept="video/*,audio/*" hidden />
              {!online && <button className="ghost-btn" id="chooseLocal" onClick={chooseFile} type="button">選取本機影音</button>}
              <button className="icon-btn" id="fsBtn" onClick={() => player.current?.toggleFullscreen()} title="全螢幕（F）">
                <Icon name="expand"/>
              </button>
            </div>

            <div className="export">
              <div className="export-label"><Icon name="download"/>下載字幕檔</div>
              <div className="export-btns" id="exportBtns" onClick={download}>
                <button data-fmt="srt" data-mode="both" className="export-btn primary">SRT 雙語</button>
                <button data-fmt="srt" data-mode="orig" className="export-btn">SRT 原文</button>
                <button data-fmt="srt" data-mode="trans" className="export-btn">SRT 譯文</button>
                <button data-fmt="ass" data-mode="both" className="export-btn">ASS</button>
                <button data-fmt="vtt" data-mode="both" className="export-btn">VTT</button>
                <button data-fmt="txt" data-mode="both" className="export-btn">TXT</button>
              </div>
              <button className="ghost-btn copy-btn" id="copyAll" onClick={copyAll}><Icon name={copied ? "check" : "copy"} size={15}/>{copied ? "已複製" : "複製全文"}</button>
            </div>
            <VideoExport key={(updated || data).revision || 0} jobId={jobId} file={localFile} mode={mode} size={size} offset={offset} renderOnline={online?.renderVideo}/>
          </div>

          <aside className="side">
            <div className="side-head">
              <h2><Icon name="cc" size={21}/>字幕時間軸</h2>
              <span className="count" id="cueCount" role="status">{query ? count + " / " : ""}{data.stats.cues} 句</span>
            </div>
            <div className="search-wrap">
              <Icon name="search"/>
              <input id="search" type="search" value={search} onChange={e => setSearch(e.target.value)} aria-label="搜尋字幕" placeholder="搜尋原文或譯文" spellCheck="false" />
            </div>
            <div className="cue-list" id="cueList">
                {!count && <p className="empty">{query ? "找不到符合的字幕" : "這部影片沒有字幕"}</p>}
                {cues.map((cue, i) => <button type="button" className="cue" key={i} data-i={i}
                  hidden={!matches[i]}
                  onClick={() => player.current?.seekTo(cue.start)}>
                  <span className="time">{cue.estimated && "約"}{fmtTime(cue.start)}</span>
                  <span><span className="o">{cue.orig}</span><span className="t">{cue.trans}</span>
                    {cue.words?.filter(w => w.before_whisper).map((word, index) =>
                      <small className="whisper-edit" key={index}>Whisper · {word.before_whisper} → {word.t}</small>)}
                  </span>
                </button>)}
              </div>
          </aside>
        </div>
      </section>
  );
}
