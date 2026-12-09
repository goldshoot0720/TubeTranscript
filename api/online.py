"""Stateless caption formatting and translation for the hosted studio."""
import json
from http.server import BaseHTTPRequestHandler

import subtitles


class handler(BaseHTTPRequestHandler):
    def respond(self, status, value):
        payload = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 4_000_000:
                return self.respond(413, {"detail": "字幕資料過大。"})
            body = json.loads(self.rfile.read(length))
            if body["action"] == "export":
                fn, _, _ = subtitles.EXPORTERS[body["format"]]
                if body["mode"] not in ("both", "orig", "trans"):
                    raise ValueError()
                return self.respond(200, {"text": fn(body["cues"], body["mode"])})
            words = body["words"]
            if (body["action"] != "translate" or not isinstance(words, list) or not 0 < len(words) <= 300
                    or body["target"] not in ("zh-TW", "zh-CN")
                    or any(not isinstance(w["t"], str) or len(w["t"]) > 1024 for w in words)):
                raise ValueError()
            cues = subtitles.segment(words, body["language"])
            texts = list(dict.fromkeys(c.get("sent_text") or c["orig"] for c in cues))
            translated, warnings = subtitles.translate_texts(texts, body["language"], body["target"])
            subtitles.apply_translations(cues, texts, translated)
            for cue in cues:
                cue.pop("sent", None)
                cue.pop("sent_text", None)
            return self.respond(200, {"cues": cues, "warnings": warnings})
        except (KeyError, IndexError, AttributeError, ValueError, TypeError):
            return self.respond(400, {"detail": "字幕資料格式不正確。"})
        except Exception:
            return self.respond(502, {"detail": "字幕處理服務暫時無法使用，請重試。"})
