import { useRef } from "react";
import { Icon } from "./Icon";

const localStudio = "http://127.0.0.1:8765/";
export const startupGuide = "https://github.com/goldshoot0720/TubeTranscript#網頁版快速開始";

function Guide() {
  const dialog = useRef(null);
  return <>
    <button type="button" className="help-button" onClick={() => dialog.current.showModal()} aria-label="使用說明">
      <Icon name="help" size={19}/><span>使用說明</span>
    </button>
    <dialog ref={dialog} aria-labelledby="guide-title" onClick={e => {
      if (e.target === dialog.current) dialog.current.close();
    }}>
      <div className="guide">
        <div className="panel-head">
          <h2 id="guide-title">使用說明</h2>
          <button type="button" className="icon-btn" aria-label="關閉說明" onClick={() => dialog.current.close()}><Icon name="close"/></button>
        </div>
        <ol>
          <li><strong>啟動本機工作室</strong><p>在專案資料夾執行 <code>./run.sh</code>，並確認已安裝 yt-dlp 和 ffmpeg。
            <a href={startupGuide} target="_blank" rel="noopener">查看安裝步驟</a></p></li>
          <li><strong>選擇影片和語言</strong><p>貼上 YouTube 影片、Shorts 或直播存檔的網址。選擇來源語言及繁體或簡體中文。可先播放範例，查看字幕效果。</p></li>
          <li><strong>產生字幕</strong><p>在本機工作室輸入 <a href="https://www.assemblyai.com/dashboard/signup" target="_blank" rel="noopener">AssemblyAI API Key</a>。開始轉錄後，音訊會上傳至 AssemblyAI，可能會使用帳戶額度。</p></li>
          <li><strong>校閱與匯出</strong><p>點選時間碼跳到對應片段，或搜尋原文和譯文。校閱後可下載 SRT、ASS、VTT 或 TXT 檔。已完成的字幕可從「最近紀錄」重新開啟。</p></li>
        </ol>
      </div>
    </dialog>
  </>;
}

export function Brand() {
  return <div className="brand"><span className="logo"><Icon name="wave" size={23}/></span>TubeTranscript</div>;
}

export function Header({ page, onNavigate, canResume, health, busy, hosted, onReturnOnline }) {
  return <header className="topbar">
    <div className="top-inner">
      <Brand/>
      {!hosted && <nav aria-label="工作室導覽">
        <button type="button" id="composeBtn" aria-current={page === "compose" ? "page" : undefined} onClick={() => onNavigate("compose")}>
          <Icon name="studio"/><span>字幕工作室</span>
        </button>
        <button type="button" id="historyBtn" disabled={busy} aria-current={page === "history" ? "page" : undefined} onClick={() => onNavigate("history")}>
          <Icon name="history"/><span>最近紀錄</span>
        </button>
        {canResume && <button type="button" id="resumeBtn" aria-current={page === "review" ? "page" : undefined} onClick={() => onNavigate("review")}>
          <Icon name="screen"/><span>播放器</span>
        </button>}
      </nav>}
      <div className="top-actions">
        {health && <span className={"health " + health.kind} role="status" id="envPill">{health.text}</span>}
        <Guide/>
        {onReturnOnline && <button type="button" className="ghost-btn return-online" onClick={onReturnOnline}>返回線上版</button>}
        {hosted && <a href={localStudio} className="ghost-btn">開啟本機版 <Icon name="external" size={16}/></a>}
      </div>
    </div>
  </header>;
}

export function StudioHeading() {
  return <header className="studio-heading">
    <h1>雙語字幕工作室</h1>
    <p>將 YouTube 影片轉成雙語字幕，逐句校閱並匯出字幕檔。</p>
  </header>;
}
