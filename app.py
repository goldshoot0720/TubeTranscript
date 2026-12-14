#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""TubeTranscript — 輸入 YouTube 網址，用 AssemblyAI 產生中英／中日／中韓雙語動態字幕。

流程：yt-dlp 抽音訊 → AssemblyAI 上傳＋轉錄（詞級時間戳）→ 切句 → 翻譯 → 播放器＋字幕檔。
API Key 只存在本次請求的記憶體中，不寫入磁碟。
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Literal
from urllib.parse import parse_qs, quote, urlsplit

import uvicorn
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

import openai_review
import subtitles as subs
import whisper_review
from assemblyai_client import AssemblyAI, AssemblyAIError
from video_export import VideoExportError, render_video

BASE = Path(__file__).resolve().parent
JOBS_DIR = Path(os.environ.get("TUBETRANSCRIPT_DATA_DIR", BASE)) / "jobs"
STATIC_DIR = BASE / "static"
JOBS_DIR.mkdir(parents=True, exist_ok=True)

YTDLP = shutil.which("yt-dlp") or "yt-dlp"
PORT = int(os.environ.get("PORT", "8765"))

STEP_NAMES = ["解析影片", "下載音訊", "上傳音訊", "語音辨識", "切分字幕", "翻譯字幕"]
MAX_JOBS = 20
MAX_RUNNING = 2
_video_slot = threading.BoundedSemaphore(1)
_ready_videos: dict[str, tuple[tempfile.TemporaryDirectory, str]] = {}

app = FastAPI(title="TubeTranscript")


# ---------------------------------------------------------------- 錯誤


class PipelineError(RuntimeError):
    pass


# ---------------------------------------------------------------- 任務狀態

_jobs: dict[str, dict[str, Any]] = {}
_jobs_lock = threading.Lock()
_retrying_translations: set[str] = set()


def _job_path(job_id: str) -> Path:
    return JOBS_DIR / job_id


def _log(job: dict, message: str, level: str = "info") -> None:
    with _jobs_lock:
        job["logs"].append({"t": time.strftime("%H:%M:%S"), "level": level, "msg": message})
        job["logs"] = job["logs"][-120:]
        job["message"] = message


def _set(job: dict, **kw: Any) -> None:
    with _jobs_lock:
        job.update(kw)
        if kw.get("status") in ("done", "error"):
            job.pop("fingerprint", None)


def _snapshot(job: dict) -> dict:
    with _jobs_lock:
        return {
            "id": job["id"],
            "status": job["status"],
            "step": job["step"],
            "steps": STEP_NAMES,
            "progress": round(job["progress"], 1),
            "message": job["message"],
            "logs": list(job["logs"][-40:]),
            "error": job["error"],
            "title": job.get("title") or "",
            "has_result": (job["workdir"] / "result.json").exists(),
        }


def _completed_results() -> list[Path]:
    # Reading or exporting a result must not move it ahead of newer transcriptions.
    results = []
    for path in JOBS_DIR.glob("*/result.json"):
        if not re.fullmatch(r"[a-f0-9]{12}", path.parent.name):
            continue
        try:
            results.append((path.stat().st_mtime_ns, path))
        except FileNotFoundError:
            continue
    return [path for _, path in sorted(results, reverse=True)]


def _cleanup_old_jobs() -> None:
    for result in _completed_results()[MAX_JOBS:]:
        shutil.rmtree(result.parent, ignore_errors=True)


# ---------------------------------------------------------------- yt-dlp


def _run(cmd: list[str], timeout: int = 120) -> subprocess.CompletedProcess:
    # Desktop stdin belongs to the parent-process watcher, never to yt-dlp.
    return subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True,
                          encoding="utf-8", errors="replace", timeout=timeout)


def fetch_meta(url: str, cookies: str = "") -> dict:
    cmd = [YTDLP, "--encoding", "utf-8", "--no-playlist", "--no-warnings", "-J"]
    if cookies:
        cmd += ["--cookies-from-browser", cookies]
    cmd.append(url)
    try:
        proc = _run(cmd, timeout=150)
    except subprocess.TimeoutExpired:
        raise PipelineError("解析影片逾時，請確認網路連線或改用其他影片。")
    if proc.returncode != 0:
        err = (proc.stderr or "").strip().splitlines()
        msg = err[-1] if err else "未知錯誤"
        if "Private video" in msg:
            raise PipelineError("這是私人影片，無法下載。")
        if "age" in msg.lower() and "confirm" in msg.lower():
            raise PipelineError("影片有年齡限制，請在進階選項選擇瀏覽器 cookies 後重試。")
        if "Sign in to confirm" in msg:
            raise PipelineError(
                "YouTube 要求登入驗證（機器人檢查）。請在「進階選項」選擇你的瀏覽器（cookies）後重試，"
                "或先執行 `yt-dlp -U` 更新版本。"
            )
        raise PipelineError(f"無法解析影片：{msg[:220]}")
    try:
        data = json.loads(proc.stdout)
    except Exception:
        raise PipelineError("影片資訊格式異常，請稍後再試。")
    if data.get("_type") == "playlist":
        entries = data.get("entries") or []
        if not entries:
            raise PipelineError("無法讀取播放清單中的影片。")
        data = entries[0]
    if data.get("is_live") or data.get("live_status") in ("is_live", "is_upcoming"):
        raise PipelineError("直播中或即將開始的影片無法處理，請等直播結束後再試。")
    return {
        "id": data.get("id") or "",
        "title": data.get("title") or "未命名影片",
        "duration": int(data.get("duration") or 0),
        "uploader": data.get("uploader") or data.get("channel") or "",
        "thumbnail": data.get("thumbnail") or "",
        "webpage_url": data.get("webpage_url") or url,
        "extractor": data.get("extractor_key") or "",
    }


def download_audio(job: dict, url: str, workdir: Path, cookies: str = "") -> Path:
    out_tpl = str(workdir / "audio.%(ext)s")
    cmd = [
        YTDLP,
        "--encoding",
        "utf-8",
        "--no-playlist",
        "--newline",
        "--no-warnings",
        "--no-part",
        "-f",
        "bestaudio/best",
        "-x",
        "--audio-format",
        "mp3",
        "--audio-quality",
        "4",
        "--postprocessor-args",
        "-ar 16000 -ac 1",
        "-o",
        out_tpl,
    ]
    if cookies:
        cmd += ["--cookies-from-browser", cookies]
    cmd.append(url)

    with subprocess.Popen(
        cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        encoding="utf-8", errors="replace", bufsize=1
    ) as proc:
        started = time.time()
        tail: list[str] = []
        assert proc.stdout is not None
        for raw in proc.stdout:
            line = raw.strip()
            if not line:
                continue
            tail.append(line)
            tail = tail[-20:]
            m = re.search(r"\[download\]\s+([\d.]+)%", line)
            if m:
                pct = float(m.group(1))
                _set(job, progress=8 + pct * 0.30)
            if time.time() - started > 2400:
                proc.kill()
                raise PipelineError("音訊下載逾時（超過 40 分鐘）。")
    if proc.returncode != 0:
        msg = next((l for l in reversed(tail) if l.startswith("ERROR")), tail[-1] if tail else "")
        if "Sign in to confirm" in msg or "bot" in msg.lower():
            raise PipelineError(
                "YouTube 要求登入驗證。請在「進階選項」選擇瀏覽器 cookies，或執行 `yt-dlp -U` 更新。"
            )
        raise PipelineError(f"音訊下載失敗：{msg[:220]}")

    files = sorted(workdir.glob("audio.*"), key=lambda p: p.stat().st_size, reverse=True)
    if not files:
        raise PipelineError("找不到下載的音訊檔。")
    audio = files[0]
    size_mb = audio.stat().st_size / 1048576
    _log(job, f"音訊就緒：{audio.name}（{size_mb:.1f} MB）")
    return audio


# ---------------------------------------------------------------- 主流程


def _caption_timeline(job: dict, data: dict, lang: str, duration: float, audio: Path | None = None) -> list[dict]:
    words = []
    has_timing = True
    for word in data.get("words") or []:
        text = (word.get("punctuated_word") or word.get("text") or "").strip()
        if not text:
            continue
        start, end = word.get("start"), word.get("end")
        if (not isinstance(start, int) or not isinstance(end, int) or start < 0 or end < start
                or (words and has_timing and start < words[-1]["s"])):
            has_timing = False
        words.append({"t": text, "s": start, "e": end, "confidence": word.get("confidence")})
    if words and has_timing:
        if audio:
            _set(job, progress=88)
            _log(job, "使用本機 OpenAI Whisper 複核低信心詞…")
            report = whisper_review.review(audio, words, lang)
            job["whisper"] = report
            _log(job, report["message"], "warn" if report["status"] in ("failed", "unavailable") else "info")
        for word in words:
            word.pop("confidence")
        _set(job, step=4, progress=90)
        _log(job, "切分字幕時間軸…")
        return subs.segment(words, lang)

    if audio:
        job["whisper"] = {"status": "skipped", "message": "缺少詞級時間戳，已略過 Whisper 校正。"}
    _set(job, step=4, progress=90)
    _log(job, "缺少完整的詞級時間戳，依句子長度估算時間。", "warn")
    text = data.get("text") or subs.join_words(words, lang)
    return subs.cues_from_text(text, int((duration or 60) * 1000), lang)


def _translate_captions(job: dict, cues: list[dict], lang_code: str, target: str) -> bool:
    # 6 翻譯（以整句為單位，再依時間分配給子字幕）
    _set(job, step=5, progress=92)
    _log(job, f"翻譯為 {'繁體' if target == 'zh-TW' else '簡體'}中文…")
    texts = list(dict.fromkeys(c.get("sent_text") or c["orig"] for c in cues))
    _log(job, f"共 {len(texts)} 個句子待翻譯")

    def on_progress(done: int, total: int) -> None:
        _set(job, progress=92 + 6.5 * (done / max(1, total)))

    trans, warnings = subs.translate_texts(texts, lang_code, target, on_progress)
    for warning in warnings:
        _log(job, warning, "warn")
    subs.apply_translations(cues, texts, trans)
    return not warnings


def _result_message(stats: dict) -> str:
    count = stats["cues"]
    missing = count - stats["translated"]
    if missing:
        return f"已辨識 {count} 句，{missing} 句未翻譯，可在校閱頁補譯。"
    return f"已翻譯 {count} 句字幕"


def _save_result(path: Path, data: dict, *, previous: os.stat_result | None = None) -> None:
    temp = path.with_suffix(".tmp")
    try:
        temp.write_text(json.dumps(data, ensure_ascii=False), "utf-8")
        if previous:
            # History is sorted by transcription time, including after a retry.
            os.utime(temp, ns=(previous.st_atime_ns, previous.st_mtime_ns))
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def run_pipeline(job: dict, req: dict) -> None:
    workdir = job["workdir"]
    url = req["url"]
    key = req["api_key"].strip()
    src = req.get("src_lang") or "auto"
    target = req.get("target_lang") or "zh-TW"
    cookies = (req.get("cookies") or "").strip()

    try:
        # 1 影片資訊
        _set(job, step=0, progress=2)
        _log(job, "解析影片資訊…")
        meta = fetch_meta(url, cookies)
        _set(job, title=meta["title"])
        _log(job, f"《{meta['title']}》 {meta['duration'] // 60}:{meta['duration'] % 60:02d} · {meta['uploader']}")
        if meta["duration"] and meta["duration"] > 10800:
            _log(job, "影片超過 3 小時，處理時間會較長", "warn")

        with tempfile.TemporaryDirectory(dir=JOBS_DIR) as tmp, AssemblyAI(key) as client:
            _set(job, step=1, progress=8)
            _log(job, "下載並轉換音訊（16kHz 單聲道 mp3）…")
            audio = download_audio(job, url, Path(tmp), cookies)
            _set(job, step=2, progress=41)
            _log(job, "上傳音訊到 AssemblyAI…")
            upload_url = client.upload(audio)
            if not req.get("whisper"):
                audio.unlink(missing_ok=True)

            _set(job, step=3, progress=52)
            _log(job, "送出語音辨識…")
            tid = client.submit(upload_url, src)
            _log(job, f"轉錄任務已建立（{tid[:8]}…），等待辨識結果…")
            estimate = max(45.0, (meta["duration"] or 600) * 0.28)

            def recognition_progress(elapsed: float) -> None:
                _set(job, progress=52 + min(0.98, elapsed / estimate) * 36)

            data = client.wait(tid, recognition_progress)
            used_model = data.get("speech_model_used") or ""
            _log(job, f"語音辨識完成（{used_model}）" if used_model else "語音辨識完成")
            duration = meta["duration"] or data.get("audio_duration") or 0
            detected = data.get("language_code") or (src if src != "auto" else "en")
            lang_code = re.split(r"[-_]", detected, maxsplit=1)[0].lower()
            if src in ("en", "ja", "ko") and detected and lang_code != src:
                _log(job, f"注意：偵測到的語言是 {detected}，與指定語言不同", "warn")
            cues = _caption_timeline(job, data, lang_code, duration, audio if req.get("whisper") else None)
        if not cues:
            raise PipelineError("沒有辨識到任何語音內容（可能是純音樂或無人聲）。")
        cues = subs.recover_gaps(cues, data.get("text") or "", int(duration * 1000), lang_code)
        _log(job, f"切成 {len(cues)} 句字幕")

        translations_ok = _translate_captions(job, cues, lang_code, target)
        title_trans = ""
        if translations_ok:
            try:
                tt, _ = subs.translate_texts([meta["title"]], lang_code, target)
                title_trans = tt[0] if tt else ""
            except Exception:
                pass

        # 完成
        for i, c in enumerate(cues, 1):
            c["i"] = i
            c.pop("sent_text", None)
            c.pop("sent", None)
        result = {
            "video": {
                **meta,
                "title_trans": title_trans,
                "duration": duration,
            },
            "speech_model_used": used_model,
            "whisper": job.get("whisper"),
            "lang": {"detected": detected, "target": target},
            "cues": cues,
            "stats": {
                "cues": len(cues),
                "words": sum(len(c["words"]) for c in cues),
                "translated": sum(1 for c in cues if c.get("trans")),
                "duration": duration,
            },
            "created": time.strftime("%Y-%m-%d %H:%M"),
        }
        workdir.mkdir(exist_ok=True)
        _save_result(workdir / "result.json", result)
        message = _result_message(result["stats"])
        _log(job, message, "warn" if result["stats"]["translated"] < len(cues) else "info")
        _set(job, step=6, progress=100, status="done")

    except (PipelineError, AssemblyAIError) as exc:
        _set(job, status="error", error=str(exc), message=str(exc))
        _log(job, str(exc), "error")
    except Exception as exc:  # noqa: BLE001
        _set(job, status="error", error=f"未預期錯誤：{exc}", message="處理失敗")
        _log(job, f"未預期錯誤：{exc}", "error")
    else:
        _cleanup_old_jobs()


# ---------------------------------------------------------------- API


class JobReq(BaseModel):
    url: str
    api_key: str
    src_lang: str = "auto"
    target_lang: str = "zh-TW"
    cookies: str = ""
    whisper: bool = False


class KeyReq(BaseModel):
    api_key: str


@app.post("/api/validate-key")
def validate_key(req: KeyReq):
    key = (req.api_key or "").strip()
    if len(key) < 20:
        return {"ok": False, "message": "Key 長度不正確"}
    try:
        with AssemblyAI(key) as client:
            client.validate_key()
    except AssemblyAIError as exc:
        return {"ok": False, "message": str(exc)}
    return {"ok": True, "message": "API Key 有效"}


def _video_identity(url: str) -> str:
    """Unify standard YouTube links without changing the URL passed to yt-dlp."""
    try:
        parsed = urlsplit(url)
    except ValueError:
        raise HTTPException(400, "請輸入完整的影片網址。") from None
    if parsed.hostname == "youtu.be":
        candidate = parsed.path.strip("/")
    elif parsed.hostname in ("youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"):
        if parsed.path == "/watch":
            candidate = parse_qs(parsed.query).get("v", [""])[0]
        elif re.fullmatch(r"/(shorts|live|embed)/[^/]+/?", parsed.path):
            candidate = parsed.path.rstrip("/").split("/")[-1]
        else:
            return url
    else:
        return url
    return candidate if re.fullmatch(r"[a-zA-Z0-9_-]{11}", candidate) else url


@app.post("/api/jobs")
def create_job(req: JobReq):
    url = (req.url or "").strip()
    key = (req.api_key or "").strip()
    if not re.match(r"^https?://", url):
        raise HTTPException(400, "請輸入完整的影片網址（https://…）")
    if len(key) < 20:
        raise HTTPException(400, "請輸入 AssemblyAI API Key")
    # Retain only an opaque digest for matching concurrent requests, never the key.
    identity = [_video_identity(url), req.src_lang, req.target_lang, req.cookies.strip(), key, req.whisper]
    fingerprint = hashlib.sha256(json.dumps(identity).encode()).digest()
    job_id = uuid.uuid4().hex[:12]
    workdir = _job_path(job_id)
    job = {
        "id": job_id,
        "status": "running",
        "step": 0,
        "progress": 0.0,
        "message": "準備中…",
        "logs": [],
        "error": None,
        "title": "",
        "workdir": workdir,
        "fingerprint": fingerprint,
    }
    payload = {**req.model_dump(), "url": url}
    # Check and reserve a slot atomically, including when both slots are busy.
    with _jobs_lock:
        running = [j for j in _jobs.values() if j["status"] == "running"]
        for active in running:
            if active["fingerprint"] == fingerprint:
                return {"job_id": active["id"]}
        if len(running) >= MAX_RUNNING:
            raise HTTPException(429, "目前有太多任務在處理中，請稍後再試")
        finished = [i for i, j in _jobs.items() if j["status"] != "running"]
        for old_id in finished[:-MAX_JOBS]:
            del _jobs[old_id]
        _jobs[job_id] = job
        try:
            threading.Thread(target=run_pipeline, args=(job, payload), daemon=True).start()
        except Exception:
            del _jobs[job_id]
            raise
    return {"job_id": job_id}


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str):
    job = _jobs.get(job_id)
    if job:
        return _snapshot(job)
    meta = _job_path(job_id) / "result.json"
    if meta.exists():
        data = json.loads(meta.read_text("utf-8"))
        return {
            "id": job_id,
            "status": "done",
            "step": 6,
            "steps": STEP_NAMES,
            "progress": 100,
            "message": _result_message(data["stats"]),
            "logs": [],
            "error": None,
            "title": data["video"].get("title", ""),
            "has_result": True,
        }
    raise HTTPException(404, "找不到此任務")


@app.get("/api/jobs/{job_id}/result")
def job_result(job_id: str):
    path = _job_path(job_id) / "result.json"
    if not path.exists():
        raise HTTPException(404, "結果尚未完成")
    return JSONResponse(json.loads(path.read_text("utf-8")))


def _local_review(request: Request) -> None:
    # Only the local studio may launch the user's CLI or change a saved transcript.
    origin = request.headers.get("origin")
    if (request.url.hostname not in {"127.0.0.1", "localhost", "::1"}
            or not request.client or request.client.host not in {"127.0.0.1", "::1"}
            or request.headers.get("x-tubetranscript") != "review"
            or (origin and origin != str(request.base_url).rstrip("/"))):
        raise HTTPException(403, "請從本機字幕工作室開啟校對。")


review_api = APIRouter(prefix="/api", dependencies=[Depends(_local_review)])


@app.exception_handler(openai_review.ReviewError)
async def review_error(request: Request, error: openai_review.ReviewError):
    return JSONResponse({"detail": str(error)}, status_code=422)


@review_api.get("/openai/status")
def openai_status():
    return openai_review.status()


@review_api.post("/openai/login")
def openai_login():
    return openai_review.login()


def _review_data(job_id: str, revision: int) -> dict:
    path = _job_path(job_id) / "result.json"
    if not re.fullmatch(r"[a-f0-9]{12}", job_id) or not path.is_file():
        raise HTTPException(404, "找不到已完成的字幕。")
    data = json.loads(path.read_text("utf-8"))
    if data.get("revision", 0) != revision:
        raise HTTPException(409, "字幕已在其他視窗更新，請重新開啟這筆紀錄。")
    return data


@review_api.post("/jobs/{job_id}/proofread")
def proofread(job_id: str, revision: int, start: int = 0):
    return openai_review.suggest(_review_data(job_id, revision), start)


@review_api.post("/jobs/{job_id}/polish")
def save_polish(job_id: str, review: openai_review.SaveReview):
    with _jobs_lock:
        if job_id in _retrying_translations:
            raise HTTPException(409, "正在補譯，請稍後重新開啟這筆紀錄。")
        data = _review_data(job_id, review.revision)
        openai_review.apply_review(data, review)
        path = _job_path(job_id) / "result.json"
        _save_result(path, data, previous=path.stat())
    if job := _jobs.get(job_id):
        _log(job, _result_message(data["stats"]))
    return data


app.include_router(review_api)


@app.post("/api/jobs/{job_id}/retry-translations")
def retry_translations(job_id: str):
    path = _job_path(job_id) / "result.json"
    if not re.fullmatch(r"[a-f0-9]{12}", job_id) or not path.is_file():
        raise HTTPException(404, "找不到已完成的字幕。")
    with _jobs_lock:
        if job_id in _retrying_translations:
            raise HTTPException(409, "這筆字幕正在補譯，請稍後再試。")
        _retrying_translations.add(job_id)
    try:
        previous = path.stat()
        data = json.loads(path.read_text("utf-8"))
        cues = data["cues"]
        missing = [c for c in cues if not (c.get("trans") or "").strip() and c["orig"].strip()]
        if not missing:
            return data
        # Saved results no longer have the original sentence grouping.
        texts = list(dict.fromkeys(c["orig"] for c in missing))
        lang = re.split(r"[-_]", data["lang"]["detected"], maxsplit=1)[0].lower()
        translated, warnings = subs.translate_texts(texts, lang, data["lang"]["target"])
        if not any(translated):
            if warnings and "429" in warnings[0]:
                raise HTTPException(429, warnings[0])
            raise HTTPException(502, "未取得譯文，已保留原字幕。請確認連線後再試。")
        subs.apply_translations(missing, texts, translated)
        data["revision"] = data.get("revision", 0) + 1
        data["stats"]["translated"] = sum(bool((c.get("trans") or "").strip()) for c in cues)
        _save_result(path, data, previous=previous)
        if job := _jobs.get(job_id):
            _log(job, _result_message(data["stats"]))
        return data
    finally:
        with _jobs_lock:
            _retrying_translations.discard(job_id)


@app.get("/api/jobs")
def list_jobs():
    out = []
    for f in _completed_results()[:MAX_JOBS]:
        try:
            data = json.loads(f.read_text("utf-8"))
        except Exception:
            continue
        out.append(
            {
                "id": f.parent.name,
                "title": data["video"].get("title", ""),
                "title_trans": data["video"].get("title_trans", ""),
                "duration": data["video"].get("duration", 0),
                "cues": data["stats"].get("cues", 0),
                "created": data.get("created", ""),
                "thumb": data["video"].get("thumbnail", ""),
                "lang": data["lang"].get("detected", ""),
            }
        )
    return out


@app.get("/api/jobs/{job_id}/export")
def export(job_id: str, fmt: str = "srt", mode: str = "both"):
    path = _job_path(job_id) / "result.json"
    if not path.exists():
        raise HTTPException(404, "結果尚未完成")
    if fmt not in subs.EXPORTERS:
        raise HTTPException(400, "不支援的格式")
    if mode not in ("both", "orig", "trans"):
        raise HTTPException(400, "不支援的模式")
    data = json.loads(path.read_text("utf-8"))
    fn, ext, media = subs.EXPORTERS[fmt]
    content = fn(data["cues"], mode)
    filename = _export_filename(data, mode, ext)
    tmp = _job_path(job_id) / f"export_{fmt}_{mode}.{ext}"
    tmp.write_text(content, "utf-8")
    return FileResponse(
        tmp,
        media_type=media,
        filename=filename,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


def _export_filename(data: dict, mode: str, ext: str) -> str:
    safe = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", data["video"].get("title") or "").strip()[:70]
    suffix = {"both": "雙語", "orig": "原文", "trans": "譯文"}[mode]
    return f"{safe or 'subtitle'}_{suffix}.{ext}"


@app.post("/api/jobs/{job_id}/video-export")
async def prepare_video(job_id: str, request: Request, source: Literal["local", "youtube"],
                        mode: Literal["both", "orig", "trans"] = "both",
                        size: float = Query(1, ge=0.82, le=1.24),
                        offset_ms: int = Query(0, ge=-1500, le=1500)):
    if request.headers.get("content-type") != "application/octet-stream":
        raise HTTPException(415, "請從字幕校閱畫面匯出影片。")
    path = _job_path(job_id) / "result.json"
    if not re.fullmatch(r"[a-f0-9]{12}", job_id) or not path.is_file():
        raise HTTPException(404, "找不到已完成的字幕。")
    data = json.loads(path.read_text("utf-8"))
    filename = _export_filename(data, mode, "mp4")
    if not _video_slot.acquire(blocking=False):
        raise HTTPException(429, "另一部影片正在匯出，請稍後再試。")
    try:
        directory = tempfile.TemporaryDirectory(prefix="TubeTranscript-")
        try:
            output = Path(directory.name) / "video.mp4"
            with tempfile.TemporaryDirectory(dir=directory.name) as work:
                folder = Path(work)
                local = None
                if source == "local":
                    local = folder / "input.media"
                    with local.open("wb") as media:
                        async for chunk in request.stream():
                            await run_in_threadpool(media.write, chunk)
                    if not local.stat().st_size:
                        raise HTTPException(400, "選取的影片檔是空的。")
                await run_in_threadpool(render_video, data, local, folder, output, mode, size, offset_ms)
            token = uuid.uuid4().hex
            _ready_videos[token] = (directory, filename)
            asyncio.get_running_loop().call_later(1800, _ready_videos.pop, token, None)
            return {"url": f"/api/video-exports/{token}", "filename": filename}
        except BaseException:
            directory.cleanup()
            raise
    except VideoExportError as exc:
        raise HTTPException(422, str(exc)) from exc
    except OSError as exc:
        raise HTTPException(500, "無法寫入暫存影片，請確認可用磁碟空間。") from exc
    finally:
        _video_slot.release()


class VideoDownload(FileResponse):
    def __init__(self, directory: tempfile.TemporaryDirectory, filename: str):
        # Keep the file alive if the download link expires during a transfer.
        self.directory = directory
        super().__init__(Path(directory.name) / "video.mp4", filename=filename, media_type="video/mp4")


@app.get("/api/video-exports/{token}")
async def download_video(token: str):
    video = _ready_videos.get(token)
    if video is None:
        raise HTTPException(404, "下載連結已失效，請重新匯出影片。")
    return VideoDownload(*video)


@app.get("/api/health")
def health():
    return {"ok": True, "ytdlp": bool(shutil.which("yt-dlp")), "ffmpeg": bool(shutil.which("ffmpeg")),
            "whisper": whisper_review.available()}


@app.get("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")


app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


if __name__ == "__main__":
    print(f"\n  TubeTranscript  →  http://127.0.0.1:{PORT}\n")
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
