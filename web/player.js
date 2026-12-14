function loadYT() {
  return new Promise((resolve, reject) => {
    if (window.YT && window.YT.Player) return resolve(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prev) prev();
      resolve(window.YT);
    };
    if (!document.querySelector('script[src*="iframe_api"]')) {
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.onerror = () => reject(new Error("無法載入 YouTube 播放器"));
      document.head.appendChild(s);
    }
    setTimeout(() => {
      if (window.YT && window.YT.Player) resolve(window.YT);
      else reject(new Error("YouTube 播放器載入逾時"));
    }, 9000);
  });
}

export function attachPlayer(root, data, initialMedia) {
  const $ = selector => root.querySelector(selector);
  const items = Array.from(root.querySelectorAll(".cue"));
  const state = { data, player: null, playerReady: false, playerGeneration: 0, cueIdx: -1,
    wordIdx: -1, wordSpans: [], mode: "both", offset: 0 };
  let frame = 0;

  function seekTo(ms) {
    if (state.player && state.playerReady) {
      state.player.seekTo(Math.max(0, ms / 1000 - state.offset + 0.01), true);
      if (state.player.getPlayerState() !== 1) state.player.playVideo();
    } else {
      syncTo(ms);
    }
  }

  function playerMessage(text, videoId) {
    $("#stageMsg").hidden = false;
    $("#playerMessage").textContent = text;
    const link = $("#watchOriginal");
    link.hidden = !videoId;
    if (videoId) link.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId);
    $("#subs").hidden = true;
  }

  // Native video fullscreen only renders the video and its own text tracks.
  function vttTimestamp(ms) {
    const seconds = Math.floor(ms / 1000);
    const pad = value => String(value).padStart(2, "0");
    return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}.${String(ms % 1000).padStart(3, "0")}`;
  }

  function translation(cue) {
    return cue.trans || (state.mode === "trans" ? cue.orig : "");
  }

  function updateLocalCaptions() {
    const element = $("#localCaptions");
    const previous = element.getAttribute("src");
    const cues = state.data.cues;
    const offset = Math.round(state.offset * 1000);
    const blocks = ["WEBVTT\n"];
    const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    for (const [i, cue] of cues.entries()) {
      const lines = [];
      if (state.mode !== "trans" && cue.orig) lines.push(escape(cue.orig));
      const translated = translation(cue);
      if (state.mode !== "orig" && translated) lines.push(`<c.yellow>${escape(translated)}</c>`);
      const start = Math.max(0, cue.start - offset);
      // Match the overlay's short hold at the end of a line without overlapping the next.
      const end = Math.min(cue.end + 220, cues[i + 1]?.start ?? Infinity) - offset;
      if (lines.length && end > start) blocks.push(`${vttTimestamp(start)} --> ${vttTimestamp(end)}\n${lines.join("\n")}\n`);
    }
    element.src = URL.createObjectURL(new Blob([blocks.join("\n")], { type: "text/vtt" }));
    updateFullscreen();
    if (previous) URL.revokeObjectURL(previous);
  }

  function setNativeCaptions(show) {
    if (!$("#localVideo").hidden) $("#localCaptions").track.mode = show ? "showing" : "hidden";
  }

  function updateFullscreen() {
    const fullscreen = document.fullscreenElement || document.webkitFullscreenElement;
    const video = $("#localVideo");
    const native = fullscreen === video || video.webkitPresentationMode === "fullscreen" || video.webkitDisplayingFullscreen;
    setNativeCaptions(native);
    const on = native || fullscreen === $("#stage");
    $("#fsBtn").classList.toggle("on", !!on);
    $("#fsBtn").title = on ? "離開全螢幕（F）" : "全螢幕（F）";
  }

  function openLocalMedia(file) {
    destroyPlayer();
    const video = $("#localVideo");
    const fileUrl = URL.createObjectURL(file);
    const generation = state.playerGeneration;
    video.hidden = false;
    $("#stageMsg").hidden = true;
    $("#subs").hidden = false;
    video.onloadedmetadata = () => {
      if (generation !== state.playerGeneration) return;
      updateFullscreen();
      state.playerReady = true;
      startTick();
    };
    video.onerror = () => {
      if (generation !== state.playerGeneration) return;
      state.playerReady = false;
      playerMessage(initialMedia ? "此瀏覽器無法播放來源影片，可在下方匯出字幕檔。"
        : "無法播放這個檔案，請選擇相同版本的 MP4 或其他支援格式。");
    };
    state.player = {
      getCurrentTime: () => video.currentTime,
      getPlayerState: () => video.paused ? 2 : 1,
      seekTo: (seconds) => { video.currentTime = Math.max(0, seconds); },
      playVideo: () => video.play().catch(() => {}),
      pauseVideo: () => video.pause(),
      destroy: () => {
        video.onloadedmetadata = video.onerror = null;
        setNativeCaptions(false);
        const captions = $("#localCaptions");
        URL.revokeObjectURL(captions.src);
        captions.removeAttribute("src");
        video.pause();
        video.removeAttribute("src");
        video.load();
        video.hidden = true;
        URL.revokeObjectURL(fileUrl);
      },
    };
    video.src = fileUrl;
    updateLocalCaptions();
    video.play().catch(() => {});
  }

  async function initPlayer(video) {
    const generation = state.playerGeneration;
    const msg = $("#stageMsg");
    msg.hidden = true;
    $("#subs").hidden = false;

    if (!video.id) {
      playerMessage("請選取與字幕相符的本機影音播放。");
      return;
    }

    try {
      const YT = await loadYT();
      if (generation !== state.playerGeneration) return;
      const mount = document.createElement("div");
      mount.id = "ytplayer";
      $("#ytHost").replaceChildren(mount);
      state.player = new YT.Player(mount, {
        videoId: video.id,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          fs: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            if (generation !== state.playerGeneration) return;
            state.playerReady = true;
            startTick();
          },
          onError: (e) => {
            if (generation !== state.playerGeneration) return;
            state.playerReady = false;
            const reason = [101, 150].includes(e.data) ? "影片擁有者已停用嵌入播放" : "YouTube 播放器無法播放此影片";
            playerMessage(reason + "（" + e.data + "）。可選取相同版本的本機影音同步字幕。", video.id);
          },
        },
      });
    } catch (err) {
      if (generation === state.playerGeneration) playerMessage(err.message + "。可選取本機影音同步字幕。", video.id);
    }
  }

  function destroyPlayer() {
    state.playerGeneration++;
    if (state.player && state.player.destroy) {
      try { state.player.destroy(); } catch { /* noop */ }
    }
    state.player = null;
    state.playerReady = false;
    cancelAnimationFrame(frame);
    frame = 0;
    $("#ytHost").replaceChildren();
  }

  function startTick() {
    if (frame) return;
    const loop = () => {
      if (state.playerReady && state.player && state.player.getCurrentTime) {
        const t = state.player.getCurrentTime() * 1000 + state.offset * 1000;
        syncTo(t);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
  }

  /* ------------------------------------------------------------ 同步字幕 */

  function findCue(ms) {
    const cues = state.data.cues;
    let lo = 0, hi = cues.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= ms) { ans = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return ans;
  }

  function syncTo(ms) {
    if (!state.data) return;
    const i = findCue(ms);
    const cue = i >= 0 ? state.data.cues[i] : null;
    const visible = cue && ms <= cue.end + 220;

    if (!visible) {
      if (state.cueIdx !== -1) {
        markActive(-1);
        $("#subOrig").textContent = "";
        $("#subTrans").textContent = "";
        state.wordSpans = [];
      }
      return;
    }

    if (i !== state.cueIdx) {
      state.wordIdx = -1;
      paintCue(cue);
      markActive(i);
    }
    paintWords(ms);
  }

  function paintCue(cue) {
    const orig = $("#subOrig");
    const trans = $("#subTrans");
    // Preserve the exact punctuation and spaces used in the exported subtitle.
    const text = cue.orig || "";
    orig.textContent = "";
    state.wordSpans = [];
    let position = 0;
    for (const word of cue.words || []) {
      const start = text.indexOf(word.t, position);
      if (start < 0) {
        state.wordSpans = [];
        break;
      }
      const span = document.createElement("span");
      span.className = "w";
      span.textContent = word.t;
      orig.append(text.slice(position, start), span);
      state.wordSpans.push(span);
      position = start + word.t.length;
    }
    if (state.wordSpans.length) orig.append(text.slice(position));
    else orig.textContent = text;

    trans.textContent = translation(cue);
    orig.classList.remove("pop");
    trans.classList.remove("pop");
    void orig.offsetWidth;
    orig.classList.add("pop");
    if (trans.textContent) trans.classList.add("pop");
  }

  function paintWords(ms) {
    if (!state.wordSpans.length) return;
    const words = state.data.cues[state.cueIdx].words;
    let idx = -1;
    for (let k = 0; k < words.length; k++) {
      if (words[k].s <= ms) idx = k;
      else break;
    }
    if (idx === state.wordIdx) return;
    state.wordIdx = idx;
    state.wordSpans.forEach((sp, k) => sp.classList.toggle("on", k <= idx));
  }

  function markActive(i) {
    items[state.cueIdx]?.classList.remove("active");
    state.cueIdx = i;
    const el = items[i];
    if (!el) return;
    el.classList.add("active");
    if (el.hidden) return;
    const list = $("#cueList");
    const top = el.offsetTop - list.offsetTop;
    const view = list.scrollTop;
    if (top < view + 10 || top > view + list.clientHeight - 50) {
      list.scrollTo({ top: top - list.clientHeight / 2 + 24, behavior: "smooth" });
    }
  }

  function toggleFullscreen() {
    const stage = $("#stage");
    if (document.fullscreenElement) {
      document.exitFullscreen();
      return;
    }
    if (stage.requestFullscreen) stage.requestFullscreen().catch(() => {});
    else if (stage.webkitRequestFullscreen) stage.webkitRequestFullscreen();
  }

  /* ------------------------------------------------------------ 快捷鍵 */

  function onKey(e) {
    const tag = (e.target.tagName || "").toLowerCase();
    if (["input", "textarea", "select", "button", "video", "a"].includes(tag)) return;
    if (!state.data.cues.length || root.hidden || document.querySelector("dialog[open]")) return;

    if (e.code === "Space") {
      e.preventDefault();
      if (!state.playerReady) return;
      const st = state.player.getPlayerState();
      if (st === 1) state.player.pauseVideo();
      else state.player.playVideo();
    } else if (e.key === "ArrowRight") {
      if (state.playerReady) state.player.seekTo(state.player.getCurrentTime() + 5, true);
    } else if (e.key === "ArrowLeft") {
      if (state.playerReady) state.player.seekTo(Math.max(0, state.player.getCurrentTime() - 5), true);
    } else if (e.key === "ArrowDown") {
      const i = Math.min(state.data.cues.length - 1, Math.max(0, state.cueIdx) + 1);
      seekTo(state.data.cues[i].start);
    } else if (e.key === "ArrowUp") {
      const i = Math.max(0, (state.cueIdx < 0 ? 1 : state.cueIdx) - 1);
      seekTo(state.data.cues[i].start);
    } else if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      toggleFullscreen();
    }
  }

  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const video = $("#localVideo");
  document.addEventListener("keydown", onKey, options);
  document.addEventListener("fullscreenchange", updateFullscreen, options);
  document.addEventListener("webkitfullscreenchange", updateFullscreen, options);
  video.addEventListener("webkitbeginfullscreen", () => setNativeCaptions(true), options);
  video.addEventListener("webkitendfullscreen", () => setNativeCaptions(false), options);
  video.addEventListener("webkitpresentationmodechanged", updateFullscreen, options);
  if (initialMedia) openLocalMedia(initialMedia);
  else initPlayer(data.video);
  return {
    openLocalMedia, seekTo, toggleFullscreen,
    pause() { if (state.playerReady) state.player.pauseVideo(); },
    updateTranslations(result) {
      state.data = result;
      if (state.cueIdx >= 0) $("#subTrans").textContent = translation(result.cues[state.cueIdx]);
      if (!video.hidden) updateLocalCaptions();
    },
    setCaptions(mode, offset) {
      if (mode === state.mode && offset === state.offset) return;
      state.mode = mode;
      state.offset = offset;
      if (state.cueIdx >= 0) $("#subTrans").textContent = translation(state.data.cues[state.cueIdx]);
      if (!video.hidden) updateLocalCaptions();
    },
    dispose() { listeners.abort(); destroyPlayer(); }
  };
}
