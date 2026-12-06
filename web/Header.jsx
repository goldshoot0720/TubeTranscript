export function Brand() {
  return (
      <div className="brand">
        <div className="logo">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M1 9h3v6H1z M6 5h3v14H6z M11 1h3v22h-3z M16 6h3v12h-3z M21 9h3v6h-3z"/></svg>
        </div>
        <div className="brand-text">
          <span className="brand-name">TubeTranscript</span>

        </div>
      </div>
  );
}

export function Header({ reviewing, canResume, onCompose, onResume, onHistory, health, busy }) {
  return (
    <header className="topbar">
      <Brand/>
      <nav className="top-actions" aria-label="工作室導覽">
        <button className="ghost-btn" id="composeBtn" hidden={!reviewing} onClick={onCompose}>新增轉錄</button>
        <button className="ghost-btn" id="resumeBtn" hidden={!canResume} onClick={onResume}>回到播放器</button>
        <span className={"pill " + health.kind} id="envPill"><i className="dot"></i>{health.text}</span>
        <button className="ghost-btn" id="historyBtn" disabled={busy} onClick={onHistory}>
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M3.2 12a8.8 8.8 0 1 0 2.9-6.6"/><path d="M3 4.4v4.8h4.8"/><path d="M12 8.2v4.1l3 1.8"/></svg>
          最近紀錄
        </button>
      </nav>
    </header>
  );
}
