"""Render a finished transcript onto a local or YouTube video."""
from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

import subtitles


class VideoExportError(RuntimeError):
    pass


def _run(command: list[str], folder: Path, timeout: int, action: str) -> None:
    try:
        proc = subprocess.run(command, cwd=folder, stdin=subprocess.DEVNULL,
                              stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                              encoding="utf-8", errors="replace", timeout=timeout)
    except FileNotFoundError:
        raise VideoExportError(f"找不到 {command[0]}，請安裝後重試。") from None
    except subprocess.TimeoutExpired:
        raise VideoExportError(f"{action}逾時，請改用較短的影片再試。") from None
    if proc.returncode:
        detail = proc.stderr.strip()
        if "matches no streams" in detail:
            raise VideoExportError("來源沒有可匯出的影像軌，請選取相同版本的影片檔。")
        if "No such filter" in detail and "ass" in detail:
            raise VideoExportError("此 FFmpeg 缺少 ass 濾鏡，請安裝支援 libass 的版本。")
        raise VideoExportError(f"{action}失敗。{detail[-400:]}")


def render_video(data: dict, source: Path | None, folder: Path, output: Path,
                 mode: str, size: float, offset_ms: int) -> None:
    if not shutil.which("ffmpeg"):
        raise VideoExportError("找不到 ffmpeg，請安裝支援 libass 的 FFmpeg 後重試。")

    cues = []
    timeline = data["cues"]
    for i, cue in enumerate(timeline):
        if mode == "trans" and not cue.get("trans"):
            continue
        start = max(0, cue["start"] - offset_ms)
        end = cue["end"] + 220
        if i + 1 < len(timeline):
            end = min(end, timeline[i + 1]["start"])
        if end - offset_ms > start:
            cues.append({**cue, "start": start, "end": end - offset_ms})
    if not cues:
        raise VideoExportError("目前的語言與時間設定沒有可匯出的字幕。")
    (folder / "captions.ass").write_text(subtitles.to_ass(cues, mode, size=size), encoding="utf-8")

    if source is None:
        video_id = data["video"].get("id") or ""
        if not re.fullmatch(r"[\w-]{11}", video_id, flags=re.ASCII):
            raise VideoExportError("此紀錄缺少 YouTube 影片 ID，請先選取相同版本的本機影片。")
        _run(["yt-dlp", "--ignore-config", "--no-playlist", "--no-progress", "--no-warnings", "--check-formats",
              "-f", "bv*+ba/b/bv", "--merge-output-format", "mkv", "-o", "source.%(ext)s",
              "--", f"https://www.youtube.com/watch?v={video_id}"],
             folder, 3600, "下載來源影片（也可選取本機影片）")
        source = next(folder.glob("source.*"), None)
        if source is None:
            raise VideoExportError("找不到下載的影片，請先選取本機影片。")

    _run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin",
          "-protocol_whitelist", "file", "-format_whitelist",
          "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts,asf,flv,ogg",
          "-i", str(source), "-map", "0:V:0", "-map", "0:a:0?",
          "-vf", "ass=captions.ass,pad=ceil(iw/2)*2:ceil(ih/2)*2",
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
          "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(output)],
         folder, 4 * 3600, "合成字幕影片")
