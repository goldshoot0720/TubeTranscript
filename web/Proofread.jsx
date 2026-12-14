import { useEffect, useRef, useState } from "react";
import { api, fmtTime } from "./api";
import { Icon } from "./Icon";

function reviewApi(path, method = "GET", body, signal) {
  return api("/api/" + path, {
    method, signal, body: JSON.stringify(body),
    headers: { "content-type":"application/json", "X-TubeTranscript":"review" }
  });
}

export function OpenAILogin({active, disabled, onStatus}) {
  const [account, setAccount] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setError("");
    setAccount(null);
    reviewApi("openai/status", "GET", undefined, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setAccount(result);
        onStatus?.(result.signed_in);
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [active, onStatus]);

  async function login() {
    setError("");
    setPending(true);
    try {
      const result = await reviewApi("openai/login", "POST");
      setAccount(result);
      onStatus?.(result.signed_in);
    } catch (err) { setError(err.message); }
    finally { setPending(false); }
  }

  return <div className="chatgpt-login hint" role="status">
    {account?.signed_in ? <span className="signed-in"><Icon name="check" size={15}/>已登入 ChatGPT</span>
      : account?.installed === false ? <span>請先安裝 Codex CLI，再重新開啟工作室。</span>
      : pending ? "請在瀏覽器完成 ChatGPT 登入…"
      : account || error ? <button type="button" onClick={login} disabled={disabled}>使用 ChatGPT 登入</button>
      : "檢查 ChatGPT 登入狀態…"}
    {!onStatus && !pending && account?.installed && <span>可在校閱頁潤色中文譯文</span>}
    {error && <span role="alert">{error}</span>}
  </div>;
}

export function Proofread({data, jobId, disabled, onSaved, onPause}) {
  const dialog = useRef(null);
  const controller = useRef(null);
  const [opened, setOpened] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [loginCheck, setLoginCheck] = useState(0);
  const [progress, setProgress] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [edits, setEdits] = useState(null);
  const [restore, setRestore] = useState(false);
  const selected = edits?.filter(edit => edit.selected) || [];
  const previous = data.cues.filter(cue => cue.before_polish !== undefined).length;
  const path = "jobs/" + jobId;
  const revision = data.revision || 0;
  useEffect(() => () => controller.current?.abort(), []);

  function open() {
    onPause();
    setOpened(true);
    setSignedIn(false);
    setError("");
    setRestore(false);
    setEdits(null);
    dialog.current.showModal();
  }

  function close() {
    if (saving) return;
    controller.current?.abort();
    setProgress("");
    setOpened(false);
    dialog.current.close();
  }

  async function proofread() {
    const request = new AbortController();
    controller.current = request;
    setError("");
    setEdits(null);
    const suggestions = [];
    let start = 0;
    try {
      while (start !== null && !request.signal.aborted) {
        setProgress("正在校對第 " + (start + 1) + " 句起的字幕，共 " + data.cues.length + " 句…");
        const batch = await reviewApi(path + "/proofread?revision=" + revision + "&start=" + start,
          "POST", undefined, request.signal);
        suggestions.push(...batch.edits.map(edit => ({...edit, selected:true})));
        start = batch.next;
      }
      if (!request.signal.aborted) setEdits(suggestions.sort((a,b) => a.index - b.index));
    } catch (err) {
      if (!request.signal.aborted) {
        setError(err.message);
        if (suggestions.length) setEdits(suggestions);
        if (err.message.includes("登入")) {
          setSignedIn(false);
          setLoginCheck(n => n + 1);
        }
      }
    } finally {
      if (!request.signal.aborted) setProgress("");
    }
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const changes = selected.map(({index, trans}) => ({index, trans}));
      const result = await reviewApi(path + "/polish", "POST", {revision, restore, edits:changes});
      onSaved(result);
      setOpened(false);
      dialog.current.close();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  return <>
    <button className="ghost-btn proofread-btn" type="button" disabled={disabled} onClick={open}>
      OpenAI 潤色校對{previous > 0 && " · 已套用 " + previous + " 句"}
    </button>
    <dialog ref={dialog} className="proofread" aria-labelledby="proofread-title"
      onCancel={event => { event.preventDefault(); close(); }}>
      <div className="panel-head">
        <h2 id="proofread-title">{restore ? "還原潤色前的譯文" : "OpenAI 潤色校對"}</h2>
        <button className="icon-btn" type="button" disabled={saving} onClick={close} aria-label="關閉校對">
          <Icon name="close"/>
        </button>
      </div>
      {restore ? <p>將還原這筆紀錄中已潤色的 {previous} 句中文譯文。</p> : <>
        <OpenAILogin key={loginCheck} active={opened} onStatus={setSignedIn} disabled={saving || !!progress}/>
        {!edits && !progress && <p>開始後會透過本機 Codex 將原文與譯文送至 OpenAI，使用目前帳號的 Codex 額度。你可以逐句確認後再套用。</p>}
        {progress && <p role="status">{progress}</p>}
        {edits?.length === 0 && <p role="status">校對完成，沒有建議修改的譯文。</p>}
        {edits?.length > 0 && <>
          <label className="pick-all"><input type="checkbox" disabled={saving}
            checked={selected.length === edits.length}
            onChange={e => setEdits(edits.map(edit => ({...edit, selected:e.target.checked})))}/>
            全選（已選 {selected.length} / {edits.length} 句）</label>
          <div className="suggestions">{edits.map(({index, trans, selected}) => {
            const cue = data.cues[index];
            return <label key={index}>
              <input type="checkbox" checked={selected} disabled={saving}
                onChange={() => setEdits(edits.map(edit => edit.index === index ? {...edit, selected:!selected} : edit))}/>
              <span><small>{fmtTime(cue.start)}　{cue.orig}</small>
                <del>{cue.trans || "尚無譯文"}</del><ins>{trans}</ins></span>
            </label>;
          })}</div>
        </>}
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="proofread-actions">
        {previous > 0 && !restore && !edits && !progress &&
          <button type="button" onClick={() => { setRestore(true); setError(""); }}>還原譯文</button>}
        <button type="button" className="ghost-btn" disabled={saving} onClick={close}>{progress ? "停止後續校對" : "關閉"}</button>
        {(restore || edits?.length > 0) ?
          <button type="button" className="export-btn primary" disabled={saving || (!restore && !selected.length)} onClick={save}>
            {saving ? "儲存中…" : restore ? "確認還原" : "套用選取的譯文"}
          </button> : !progress && !edits &&
          <button type="button" className="export-btn primary" disabled={!signedIn} onClick={proofread}>開始校對</button>}
      </div>
    </dialog>
  </>;
}
