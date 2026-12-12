import { useState } from "react";
import { fmtTime } from "./api";
import { Icon } from "./Icon";

function HistoryItem({item, open, busy}) {
  const [failed, setFailed] = useState(false);
  return <button type="button" className="hist" onClick={() => open(item.id)} disabled={busy}>
    <span className="thumbnail">
      {item.thumb && !failed ? <img alt="" loading="lazy" src={item.thumb} onError={() => setFailed(true)}/> : <Icon name="screen" size={24}/>}
      {item.duration > 0 && <span>{fmtTime(item.duration * 1000)}</span>}
    </span>
    <span className="hist-body">
      <strong>{item.title || "未命名影片"}</strong>
      <span className="hist-info">
        <span><Icon name="cc" size={16}/>{item.cues} 句字幕</span>
        {item.created && <span><Icon name="clock" size={14}/>{item.created}</span>}
      </span>
    </span>
    <span className="hist-open"><span>繼續校閱</span><Icon name="next" size={17}/></span>
  </button>;
}

export function History({ history, busy, open, showAll }) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const entries = showAll ? history.slice(0, 3) : history.filter(item =>
    !query || [item.title, item.title_trans].some(text => text?.toLowerCase().includes(query)));
  return <section className={showAll ? "recent" : "library"} aria-label="最近紀錄">
    <div className="panel-head">
      {showAll ? <><h2><Icon name="history" size={22}/>最近紀錄</h2>
        <button type="button" onClick={showAll} disabled={busy}>查看全部<Icon name="next" size={16}/></button></> :
        <><h1>最近紀錄</h1>
          <div className="search-wrap"><Icon name="search"/><input type="search" aria-label="搜尋影片" placeholder="搜尋影片名稱" value={search} onChange={e => setSearch(e.target.value)}/></div>
        </>}
    </div>
    <div className="card history-list" id="historyList">
      {entries.length ? entries.map(item => <HistoryItem key={item.id} item={item} open={open} busy={busy}/>) :
        <div role="status" className="empty">
          <Icon name={query ? "search" : "history"} size={22}/>
          {query ? "找不到符合的影片，請試試其他關鍵字。" : "尚無字幕紀錄，完成轉錄後會顯示在這裡。"}
        </div>}
    </div>
  </section>;
}
