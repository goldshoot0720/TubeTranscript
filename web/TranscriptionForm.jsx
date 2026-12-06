import { useRef, useState } from "react";
import { KeyField } from "./KeyField";

export function TranscriptionForm({ busy, onStart, onContinueLocal }) {
  const [advanced, setAdvanced] = useState(false);
  const [draft] = useState(() => new URLSearchParams(onContinueLocal ? "" : location.hash.slice(1)));
  const [url, setUrl] = useState(() => draft.get("video") || "");
  const urlField = useRef(null);
  const keyField = useRef(null);

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setUrl(text.trim());
    } catch { /* The input remains available for manual paste. */ }
    urlField.current.focus();
  }

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!url.trim()) { urlField.current.focus(); return; }
    const form = new FormData(event.currentTarget);
    if (onContinueLocal) {
      onContinueLocal({video: url.trim(), src_lang: form.get("src_lang"), target_lang: form.get("target_lang")});
      return;
    }
    const apiKey = keyField.current.value();
    if (!apiKey) { keyField.current.focus(); return; }
    onStart({ ...Object.fromEntries(form), url: url.trim(), api_key: apiKey });
  }

  return (
    <form className="card input-card" id="inputCard" onSubmit={submit}>
        <div className="card-head">
          <div className="head-icon">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M10.6 13.4a4.6 4.6 0 0 0 6.5.4l2.4-2.4a4.6 4.6 0 0 0-6.5-6.5l-1.4 1.4"/><path d="M13.4 10.6a4.6 4.6 0 0 0-6.5-.4l-2.4 2.4a4.6 4.6 0 0 0 6.5 6.5l1.4-1.4"/></svg>
          </div>
          <div className="head-text">
            <h2>新增轉錄</h2>
            <p>支援影片、Shorts 與直播存檔</p>
          </div>
        </div>

        <label className="url-label" htmlFor="url">YouTube 影片網址</label>
        <div className="url-row">
          <div className="url-input">
            <span className="yt-mark">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15.2V8.8l5.2 3.2z"/></svg>
            </span>
            <input ref={urlField} id="url" name="url" value={url} onChange={e => setUrl(e.target.value)} type="url" spellCheck="false" autoComplete="off" placeholder="https://www.youtube.com/watch?v=…" />
            <button className="clear-btn" id="clearUrl" type="button" hidden={!url} onClick={() => { setUrl(""); urlField.current.focus(); }} aria-label="清除">×</button>
            <button className="paste-btn" id="pasteBtn" onClick={paste} type="button">貼上</button>
          </div>

        </div>

        <div className="options">
          {!onContinueLocal && <KeyField ref={keyField} />}

          <div className="field">
            <label htmlFor="srcLang">來源語言</label>
            <select id="srcLang" name="src_lang" defaultValue={draft.get("src_lang") || "auto"}>
              <option value="auto">自動偵測</option>
              <option value="en">英文 English</option>
              <option value="ja">日文 日本語</option>
              <option value="ko">韓文 한국어</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="targetLang">中文字幕</label>
            <select id="targetLang" name="target_lang" defaultValue={draft.get("target_lang") || "zh-TW"}>
              <option value="zh-TW">繁體中文</option>
              <option value="zh-CN">簡體中文</option>
            </select>
          </div>
        </div>

        {!onContinueLocal && <div className="adv">
          <button className={advanced ? "adv-toggle open" : "adv-toggle"} id="advToggle" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)} type="button">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 9l6 6 6-6"/></svg>
            進階選項
          </button>
          <div className="adv-body" id="advBody" hidden={!advanced}>
            <div className="field">
              <label htmlFor="cookies">瀏覽器 cookies（遇到「需要登入驗證」時使用）</label>
              <select id="cookies" name="cookies">
                <option value="">不使用</option>
                <option value="chrome">Chrome</option>
                <option value="safari">Safari</option>
                <option value="edge">Edge</option>
                <option value="firefox">Firefox</option>
                <option value="brave">Brave</option>
              </select>
            </div>
            <p className="hint">音訊會轉成 16kHz 單聲道 mp3 上傳，處理完立即刪除。API Key 只用於本次請求，不會寫入伺服器檔案。</p>
          </div>
        </div>}
        <div className="submit-bar">
          {onContinueLocal ? <span className="hint">在本機確認金鑰後即可開始轉錄。</span> :
            <a href="https://www.assemblyai.com/dashboard/signup" target="_blank" rel="noopener">取得 AssemblyAI 金鑰 ↗</a>}
          <button className="primary-btn" id="runBtn" type="submit" disabled={busy}>
            <span className="btn-label">{onContinueLocal ? "帶入本機工作室" : busy ? "處理中" : "產生字幕"}</span>
            <svg className="btn-arrow" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg>
            <span className="spinner" hidden={!busy}></span>
          </button>
        </div>
      </form>
  );
}
