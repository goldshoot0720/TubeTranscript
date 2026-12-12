import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { Icon } from "./Icon";
import { api } from "./api";
import { readKey, storeKey, forgetKey } from "./keyCache";

export function KeyField({ ref }) {
  const input = useRef(null);
  const cached = useRef(null);
  const channel = useRef(null);
  const pending = useRef(Promise.resolve());
  const [visible, setVisible] = useState(false);
  const [hint, setHint] = useState("");
  const [remembered, setRemembered] = useState(false);
  const [status, setStatus] = useState(null);

  function queue(action) {
    pending.current = pending.current.then(action).catch(() => {
      setHint("無法存取瀏覽器的金鑰儲存空間，仍可手動輸入。");
    });
  }
  function apply(saved) {
    if (!input.current) return;
    const previous = cached.current;
    if (!input.current.value || input.current.value.trim() === previous) {
      input.current.value = saved || "";
      setStatus(null);
    }
    cached.current = saved;
    setRemembered(!!saved);
    if (saved) setHint("已儲存於此瀏覽器。");
    else if (previous) setHint("已清除儲存的金鑰。");
  }
  function currentKey() { return input.current.value.trim(); }
  useImperativeHandle(ref, () => ({value: currentKey, focus: () => input.current.focus()}));

  useEffect(() => {
    let active = true;
    // Move a previously remembered plaintext entry only after its encrypted replacement commits.
    queue(async () => {
      let legacy;
      try { legacy = localStorage.getItem("tt_key"); } catch { return; }
      if (!legacy) return;
      if (active && !input.current.value) input.current.value = legacy;
      await storeKey(legacy, {onlyIfAbsent:true});
      if (localStorage.getItem("tt_key") === legacy) localStorage.removeItem("tt_key");
      if (active && input.current.value === legacy) input.current.value = "";
    });
    const refresh = () => queue(async () => {
      const saved = await readKey();
      if (active) apply(saved);
    });
    const onShow = e => { if (e.persisted) refresh(); };
    const onVisibility = () => { if (!document.hidden) refresh(); };
    const notices = typeof BroadcastChannel === "function" ? new BroadcastChannel("tt-key-cache") : null;
    if (notices) notices.onmessage = refresh;
    channel.current = notices;
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisibility);
    refresh();
    return () => {
      active = false;
      notices?.close();
      channel.current = null;
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  function remember() {
    const key = currentKey();
    if (key.length < 20) { setHint("請先輸入完整的 AssemblyAI API Key。"); input.current.focus(); return; }
    queue(async () => { await storeKey(key); apply(key); channel.current?.postMessage("changed"); });
  }
  function clear() {
    queue(async () => { await forgetKey(); apply(null); channel.current?.postMessage("changed"); });
  }
  async function verify() {
    const key = currentKey();
    if (!key) { setStatus({message:"請先輸入 Key", kind:"bad"}); return; }
    setStatus({message:"驗證中…"});
    try {
      const result = await api("/api/validate-key", {method:"POST", body:JSON.stringify({api_key:key})});
      if (input.current?.value.trim() === key) setStatus({message:result.message, kind:result.ok ? "ok" : "bad"});
    } catch (err) {
      if (input.current?.value.trim() === key) setStatus({message:err.message, kind:"bad"});
    }
  }

  return <div className="field key-field">
    <div className="key-label">
      <label htmlFor="key">AssemblyAI API Key</label>
      <a href="https://www.assemblyai.com/dashboard/signup" target="_blank" rel="noopener">取得金鑰 <Icon name="external" size={14}/></a>
    </div>
    <div className="input-wrap">
      <Icon name="key" size={19}/>
      <input ref={input} id="key" type={visible ? "text" : "password"} required minLength={20} spellCheck={false} autoComplete="off"
        placeholder="輸入你的 API Key" aria-describedby="cacheHint keyStatus" onChange={() => { setStatus(null); setHint(""); }}/>
      <button type="button" className="icon-btn" id="toggleKey" aria-label={visible ? "隱藏 Key" : "顯示 Key"} onClick={() => setVisible(!visible)}>
        <Icon name={visible ? "eyeOff" : "eye"}/>
      </button>
      <button className="verify" id="verifyKey" type="button" onClick={verify}>驗證</button>
    </div>
    <div className="field-foot">
      <button id="rememberKey" type="button" onClick={remember} title="加密儲存在這個瀏覽器，下次自動帶入">
        <Icon name={remembered ? "check" : "lock"} size={14}/>{remembered ? "更新已儲存金鑰" : "永久記住"}
      </button>
      <button id="forgetKey" type="button" onClick={clear} hidden={!remembered}>清除已儲存金鑰</button>
      <span className={"key-status " + (status?.kind || "")} id="keyStatus" role="status">{status?.message}</span>
      <span id="cacheHint" role="status">{hint}</span>
    </div>
  </div>;
}
