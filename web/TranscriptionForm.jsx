import { useRef, useState } from "react";
import { Icon } from "./Icon";
import { KeyField } from "./KeyField";
import { Preview } from "./Preview";
import { startupGuide } from "./Header";
import { OpenAILogin } from "./Proofread";

const sources = {auto:"自動偵測", en:"英文 English", ja:"日文 日本語", ko:"韓文 한국어"};
const targets = {"zh-TW":"繁體中文", "zh-CN":"簡體中文"};

function Language({ id, name, label, icon, choices, value, onChange, disabled }) {
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="select-wrap">
      <Icon name={icon}/>
      <select disabled={disabled} id={id} name={name} value={value} onChange={e => onChange(e.target.value)}>
        {Object.entries(choices).map(([value, text]) => <option value={value} key={value}>{text}</option>)}
      </select>
      <Icon name="down" size={16}/>
    </div>
  </div>;
}

export function VideoFields({ url, setUrl, source, setSource, target, setTarget, busy }) {
  const [pasteHint, setPasteHint] = useState("");
  const urlField = useRef(null);

  function changeUrl(value) {
    setUrl(value);
    setPasteHint("");
    urlField.current.setCustomValidity("");
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) changeUrl(text.trim());
      else setPasteHint("剪貼簿沒有文字，請貼上影片網址。");
    } catch { setPasteHint("無法讀取剪貼簿，請在網址欄直接貼上。"); }
    urlField.current?.focus();
  }

  return <>
      <div className="field">
        <label htmlFor="url">YouTube 影片網址</label>
        <div className="input-wrap url-input">
          <Icon name="youtube" size={22}/>
          <input ref={urlField} id="url" name="url" value={url} onChange={e => changeUrl(e.target.value)} type="url" disabled={busy} required
            spellCheck="false" autoComplete="off" placeholder="貼上 YouTube 影片連結" />
          <button className="icon-btn" id="clearUrl" type="button" hidden={!url} disabled={busy} onClick={() => { changeUrl(""); urlField.current.focus(); }} aria-label="清除網址"><Icon name="close" size={16}/></button>
          <button className="paste-btn" id="pasteBtn" disabled={busy} onClick={paste} type="button"><Icon name="paste" size={15}/>貼上</button>
        </div>
        {pasteHint && <p role="status" className="hint">{pasteHint}</p>}
      </div>

      <div className="languages">
        <Language disabled={busy} id="srcLang" name="src_lang" label="來源語言" icon="globe" choices={sources} value={source} onChange={setSource}/>
        <Icon name="arrow"/>
        <Language disabled={busy} id="targetLang" name="target_lang" label="中文字幕" icon="translate" choices={targets} value={target} onChange={setTarget}/>
      </div>
  </>;
}

export function TranscriptionForm({ busy, onStart, onContinueLocal, initialDraft, active = true, whisperAvailable }) {
  const [whisper, setWhisper] = useState(true);
  const [advanced, setAdvanced] = useState(false);
  const [draft] = useState(() => new URLSearchParams(initialDraft ?? location.hash.slice(1)));
  const [url, setUrl] = useState(() => draft.get("video") || "");
  const [source, setSource] = useState(() => Object.hasOwn(sources, draft.get("src_lang")) ? draft.get("src_lang") : "auto");
  const [target, setTarget] = useState(() => Object.hasOwn(targets, draft.get("target_lang")) ? draft.get("target_lang") : "zh-TW");
  const keyField = useRef(null);

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    const video = url.trim();
    let parsed;
    try { parsed = new URL(video); } catch { /* Show the same hint for invalid URLs and unsupported hosts. */ }
    if (!parsed || !/^https?:$/.test(parsed.protocol) || !/(^|\.)(youtube\.com|youtu\.be)$/.test(parsed.hostname)) {
      const field = event.currentTarget.elements.url;
      field.setCustomValidity("請輸入完整的 YouTube 影片網址。");
      field.reportValidity();
      return;
    }
    const languages = {src_lang:source, target_lang:target};
    if (onContinueLocal) {
      onContinueLocal({video, ...languages});
      return;
    }
    const apiKey = keyField.current.value();
    if (!apiKey) { keyField.current.focus(); return; }
    onStart({ ...languages, url:video, api_key:apiKey, cookies:event.currentTarget.elements.cookies.value,
      whisper:!!whisperAvailable && whisper });
  }

  return <div className="compose-layout" hidden={!active}>
    <form className="card input-card" id="inputCard" onSubmit={submit}>
      <div className="panel-head">
        <h2><Icon name="file" size={22}/>新增轉錄</h2>
        {!onContinueLocal && <button className="adv-toggle" id="advToggle" aria-expanded={advanced} aria-controls="advBody" onClick={() => setAdvanced(!advanced)} type="button">
          <Icon name="sliders" size={16}/>進階選項
        </button>}
      </div>

      <VideoFields url={url} setUrl={setUrl} source={source} setSource={setSource}
        target={target} setTarget={setTarget} busy={busy}/>

      {onContinueLocal ? <div className="local-help">
        <Icon name="monitor" size={20}/>
        <div><strong>在本機完成轉錄</strong>
          <p>先在專案資料夾執行 <code>./run.sh</code>，再帶入設定並輸入 AssemblyAI 金鑰。 <a href={startupGuide} target="_blank" rel="noopener">啟動說明 <Icon name="external" size={14}/></a></p>
        </div>
      </div> : <>
        <KeyField ref={keyField}/>
        <div className="field review-options">
          <label><input type="checkbox" checked={!!whisperAvailable && whisper} disabled={busy || !whisperAvailable}
            onChange={e => setWhisper(e.target.checked)}/>OpenAI Whisper 本機輔助校正</label>
          <p className="hint">{whisperAvailable ? "依音訊複核辨識信心較低的詞，保留逐字時間。" :
            whisperAvailable === false ? "安裝 whisper-cli 與多語模型後即可使用。" : "檢查本機模型中…"}</p>
          <OpenAILogin active={active} disabled={busy}/>
        </div>
        <div className="adv-body field" id="advBody" hidden={!advanced}>
          <label htmlFor="cookies">遇到 YouTube 登入驗證時，讀取瀏覽器 Cookies</label>
          <select id="cookies" name="cookies">
            <option value="">不使用</option>
            <option value="chrome">Chrome</option>
            <option value="safari">Safari</option>
            <option value="edge">Edge</option>
            <option value="firefox">Firefox</option>
            <option value="brave">Brave</option>
          </select>
          <p className="hint">音訊轉為 MP3 後會上傳至 AssemblyAI。伺服器不會將金鑰寫入檔案。</p>
        </div>
      </>}

      <button className="primary-btn" id="runBtn" type="submit" disabled={busy}>
        {busy ? <span className="spinner"/> : !onContinueLocal && <Icon name="wave" size={19}/>}
        {onContinueLocal ? "帶入本機工作室" : busy ? "處理中…" : "產生雙語字幕"}
        {onContinueLocal && <Icon name="arrow"/>}
      </button>
    </form>
    {active && <Preview source={source} target={target}/>}
  </div>;
}
