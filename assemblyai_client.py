"""AssemblyAI pre-recorded transcription. One session per job or key check."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Callable

import requests

BASE_URL = "https://api.assemblyai.com/v2"
SPEECH_MODELS = ("assemblyai-stt-3-7", "universal-2")
RETRYABLE = {408, 429, 500, 502, 503, 504}
HTTP_ERRORS = {
    401: "AssemblyAI API Key 無效或已被撤銷，請重新確認。",
    402: "AssemblyAI 帳戶額度不足，請先儲值或更換 Key。",
    403: "AssemblyAI 拒絕存取（403），請確認方案權限。",
    413: "音訊檔案過大，AssemblyAI 無法接收。",
    429: "AssemblyAI 請求過於頻繁（429），請稍後再試。",
}


class AssemblyAIError(RuntimeError):
    pass


class AssemblyAI:
    def __init__(self, key: str):
        self._session = requests.Session()
        self._session.headers["authorization"] = key

    def __enter__(self) -> AssemblyAI:
        return self

    def __exit__(self, *exc) -> None:
        self._session.close()

    def _detail(self, data: dict) -> str:
        message = str(data.get("error") or data.get("message") or "未知原因")
        return message.replace(self._session.headers["authorization"], "***")[:300]

    def _request(self, method: str, path: str, action: str, timeout: int,
                 *, attempts: int = 1, **kwargs) -> dict:
        for attempt in range(attempts):
            try:
                response = self._session.request(
                    method, BASE_URL + path, timeout=timeout, allow_redirects=False, **kwargs
                )
                if response.status_code not in RETRYABLE or attempt == attempts - 1:
                    break
            except requests.RequestException as exc:
                if attempt == attempts - 1 or not isinstance(exc, (requests.Timeout, requests.ConnectionError)):
                    raise AssemblyAIError(f"{action}失敗，請確認網路連線。") from exc
            time.sleep(2 ** attempt)

        status = response.status_code
        if status in HTTP_ERRORS:
            raise AssemblyAIError(HTTP_ERRORS[status])
        try:
            data = response.json()
        except ValueError:
            data = None
        if not 200 <= status < 300:
            detail = self._detail(data) if isinstance(data, dict) else "請稍後再試"
            raise AssemblyAIError(f"{action}失敗（HTTP {status}）：{detail}")
        if not isinstance(data, dict):
            raise AssemblyAIError(f"{action}失敗，AssemblyAI 回應格式異常。")
        return data

    def validate_key(self) -> None:
        self._request("GET", "/transcript", "驗證 Key", 25, params={"limit": 1})

    def upload(self, audio: Path) -> str:
        with audio.open("rb") as stream:
            data = self._request("POST", "/upload", "上傳音訊", 1800,
                                 headers={"content-type": "application/octet-stream"}, data=stream)
        url = data.get("upload_url")
        if not isinstance(url, str) or not url:
            raise AssemblyAIError("AssemblyAI 未回傳上傳網址。")
        return url

    def submit(self, audio_url: str, language: str) -> str:
        # STT-3.7 defaults to verbatim output. Keep subtitles readable across models.
        payload = {
            "audio_url": audio_url,
            "speech_models": list(SPEECH_MODELS),
            "disfluencies": False,
            "punctuate": True,
            "format_text": True,
            "speaker_labels": False,
        }
        if language in ("en", "ja", "ko"):
            payload["language_code"] = language
        else:
            payload["language_detection"] = True
        data = self._request("POST", "/transcript", "建立轉錄任務", 60, json=payload)
        tid = data.get("id")
        if not isinstance(tid, str) or not tid:
            raise AssemblyAIError("AssemblyAI 未回傳任務 ID。")
        return tid

    def wait(self, tid: str, on_progress: Callable[[float], None] | None = None) -> dict:
        started = time.monotonic()
        delay = 3.0
        while True:
            # Retry only reads. Reposting a transcript can create a second billable job.
            data = self._request("GET", f"/transcript/{tid}", "查詢轉錄進度", 45, attempts=4)
            status = data.get("status")
            if status == "completed":
                return data
            if status == "error":
                raise AssemblyAIError(f"AssemblyAI 辨識失敗：{self._detail(data)}")
            if status not in ("queued", "processing"):
                raise AssemblyAIError("AssemblyAI 未回傳有效的轉錄狀態。")
            elapsed = time.monotonic() - started
            if elapsed >= 3600:
                raise AssemblyAIError("語音辨識逾時（超過 60 分鐘）。")
            if on_progress:
                on_progress(elapsed)
            time.sleep(delay)
            delay = min(6.0, delay + 0.5)
