"""Fetch a public YouTube video for the online studio without a media provider account."""
import json
import os
import re
import shutil
import tempfile
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

import imageio_ffmpeg
import yt_dlp


class handler(BaseHTTPRequestHandler):
    def error_message(self, code, message):
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(json.dumps({"detail": message}, ensure_ascii=False).encode())

    def do_GET(self):
        video_id = parse_qs(urlsplit(self.path).query).get("id", [""])[0]
        if not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
            return self.error_message(400, "請輸入有效的 YouTube 影片網址。")
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            bundled = Path(imageio_ffmpeg.get_ffmpeg_exe()).resolve()
            ffmpeg = shutil.which("ffmpeg")
            if not ffmpeg:
                ffmpeg = folder / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg")
                os.symlink(bundled, ffmpeg)
            byte_limit = 192 * 1024 * 1024
            def limit(info, *, incomplete=False):
                if info.get("is_live") or info.get("live_status") == "is_upcoming":
                    return "無法處理直播中的影片。"
                if not incomplete and (info.get("filesize") or info.get("filesize_approx") or 0) > byte_limit:
                    return "影片超過線上暫存空間。"
            options = {
                "quiet": True, "no_warnings": True, "noprogress": True, "noplaylist": True,
                "socket_timeout": 12, "retries": 1, "extractor_retries": 1, "cachedir": False,
                "format": "bv[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]",
                "check_formats": "selected", "merge_output_format": "mp4", "match_filter": limit,
                "max_filesize": byte_limit, "ffmpeg_location": str(ffmpeg),
                "paths": {"home": temp, "temp": temp},
                "outtmpl": str(folder / "media.%(ext)s"),
            }
            try:
                with yt_dlp.YoutubeDL(options) as downloader:
                    info = downloader.extract_info("https://www.youtube.com/watch?v=" + video_id, download=True)
                media = folder / "media.mp4"
                if not info or not media.is_file() or not 0 < media.stat().st_size <= byte_limit:
                    return self.error_message(422, "影片無法下載或超過線上暫存容量。")
            except yt_dlp.utils.DownloadError as exc:
                detail = str(exc).lower()
                if "confirm" in detail and ("sign in" in detail or "bot" in detail):
                    reason = "YouTube 要求登入驗證，拒絕線上伺服器取得這支影片。"
                elif "403" in detail:
                    reason = "YouTube 拒絕線上伺服器下載這支影片（HTTP 403）。"
                elif "requested format" in detail:
                    reason = "YouTube 未提供線上工作室可下載的 MP4 格式。"
                elif "private video" in detail or "unavailable" in detail:
                    reason = "這支 YouTube 影片未公開或已下架。"
                else:
                    reason = "線上工作室目前無法從 YouTube 取得這支影片。"
                return self.error_message(422, reason + "尚未送出 AssemblyAI 轉錄。")
            except OSError:
                return self.error_message(503, "線上取片暫存服務無法使用，請稍後再試。")
            self.send_response(200)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Content-Length", str(media.stat().st_size))
            self.send_header("Cache-Control", "private, no-store")
            self.send_header("X-Video-Title", quote(info.get("title") or video_id, safe=""))
            self.send_header("X-Video-Channel", quote(info.get("uploader") or "", safe=""))
            self.end_headers()
            with media.open("rb") as file:
                shutil.copyfileobj(file, self.wfile, length=128 * 1024)
