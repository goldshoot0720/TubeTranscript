"""Conservative, local second pass over low-confidence AssemblyAI words."""
from __future__ import annotations

from bisect import bisect_left, bisect_right
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

from subtitles import NO_SPACE_LANGS

KANJI = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]")


def model_path() -> Path | None:
    configured = os.getenv("TUBETRANSCRIPT_WHISPER_MODEL")
    if configured:
        path = Path(configured).expanduser()
        return path if path.is_file() else None
    cache = Path.home() / ".cache" / "whisper-models"
    for size in ("large-v3-turbo", "large-v3", "medium", "small", "base", "tiny"):
        for suffix in ("", "-q8_0", "-q5_0", "-q5_1"):
            path = cache / f"ggml-{size}{suffix}.bin"
            if path.is_file():
                return path
    return None


def available() -> bool:
    return bool(shutil.which("whisper-cli") and model_path())


@dataclass(frozen=True)
class Unit:
    text: str
    start: int
    end: int
    probability: float


def _units(segments: list, lang: str) -> list[Unit]:
    # Whisper BPE tokens can split a word. Reassemble before comparing, ignoring
    # punctuation and timestamp tokens. For unspaced scripts align by character.
    units = []
    pattern = r"[^\W_]" if lang in NO_SPACE_LANGS else r"\S+"
    for segment in segments:
        text = ""
        positions = []
        for token in segment["tokens"]:
            part = token["text"]
            if not part or part.startswith("[_"):
                continue
            text += part
            positions.extend([token] * len(part))
        for match in re.finditer(pattern, text):
            word = match[0].strip(".,:;!?…，、。！？「」『』()\"“”")
            if not word:
                continue
            start = match.start() + match[0].index(word)
            tokens = positions[start:start + len(word)]
            begin = tokens[0]["offsets"]["from"]
            end = tokens[-1]["offsets"]["to"]
            probability = min(t["p"] for t in tokens)
            if 0 <= begin <= end and 0 <= probability <= 1:
                units.append(Unit(word, begin, end, probability))
    return sorted(units, key=lambda unit: unit.start)


def transcribe(audio: Path, model: Path, lang: str) -> list[Unit]:
    with tempfile.TemporaryDirectory(dir=audio.parent) as directory:
        output = Path(directory) / "whisper"
        subprocess.run(
            ["whisper-cli", "-m", str(model), "-l", lang, "-ojf", "-of", str(output),
             "-np", "-f", str(audio)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            check=True, timeout=3600, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        data = json.loads(output.with_suffix(".json").read_text("utf-8", errors="replace"))
        return _units(data["transcription"], lang)


def _uncertain(word: dict) -> bool:
    score = word.get("confidence")
    return isinstance(score, (int, float)) and 0 <= score < 0.8


def corrections(words: list[dict], units: list[Unit], lang: str) -> dict[int, str]:
    """Accept a unique, time-aligned replacement with matching surrounding speech."""
    starts = [unit.start for unit in units]
    normalized = [unit.text.casefold() for unit in units]
    parts = [re.fullmatch(r"(\W*)([^\W_]+)(\W*)", word["t"]) for word in words]
    source = [part[2].casefold() if part else "" for part in parts]
    unspaced = lang in NO_SPACE_LANGS
    changes = {}
    for i, (word, part) in enumerate(zip(words, parts)):
        if not _uncertain(word) or not part or not part[2].isalpha():
            continue
        left = source[i - 1] if i and word["s"] - words[i - 1]["e"] < 1200 else ""
        right = source[i + 1] if i + 1 < len(words) and words[i + 1]["s"] - word["e"] < 1200 else ""
        if unspaced:
            left, right = left[-1:], right[:1]
        if not left and not right:
            continue
        width = len(part[2]) if unspaced else 1
        candidates = []
        for j in range(bisect_left(starts, word["s"] - 600), bisect_right(starts, word["s"] + 600)):
            stop = j + width
            if stop > len(units) or abs(units[stop - 1].end - word["e"]) > 600:
                continue
            if left and (j == 0 or normalized[j - 1] != left):
                continue
            if right and (stop == len(units) or normalized[stop] != right):
                continue
            candidates.append(units[j:stop])
        if len(candidates) != 1:
            continue
        match = candidates[0]
        replacement = "".join(unit.text for unit in match)
        # A fluent kana-only alternative can change the meaning of a kanji word.
        # Keep the original when the two readings disagree on the script.
        if lang == "ja" and bool(KANJI.search(part[2])) != bool(KANJI.search(replacement)):
            continue
        if (min(unit.probability for unit in match) >= 0.85 and replacement.isalpha()
                and replacement.casefold() != source[i]):
            changes[i] = part[1] + replacement + part[3]
    return changes


def review(audio: Path, words: list[dict], lang: str) -> dict:
    if not any(map(_uncertain, words)):
        return {"status": "skipped", "message": "沒有需要 Whisper 複核的低信心詞。"}
    model = model_path()
    if not model or not shutil.which("whisper-cli"):
        return {"status": "unavailable", "message": "找不到 whisper-cli 或模型，已保留原轉錄。"}
    if ".en." in model.name and lang != "en":
        return {"status": "unavailable", "message": "Whisper 模型僅支援英文，已保留原轉錄。"}
    try:
        units = transcribe(audio, model, lang)
        if not units:
            raise ValueError("Empty Whisper transcript")
        changes = corrections(words, units, lang)
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError, AttributeError):
        return {"status": "failed", "message": "Whisper 無法完成校正，已保留原轉錄。"}
    for index, text in changes.items():
        word = words[index]
        word["before_whisper"] = word["t"]
        word["t"] = text
    return {"status": "done", "corrections": len(changes), "message": f"Whisper 已校正 {len(changes)} 處"}
