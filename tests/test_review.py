"""Offline coverage for audio checks, ChatGPT review and saved subtitles."""
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import app
import openai_review as ai
import subtitles
import whisper_review as whisper


class WhisperTests(unittest.TestCase):
    def setUp(self):
        self.words = [
            {"text": "The", "start": 0, "end": 200, "confidence": .99},
            {"text": "whether,", "start": 200, "end": 500, "confidence": .5},
            {"text": "today.", "start": 500, "end": 900, "confidence": .97},
        ]
        tokens = [
            {"text": text, "p": .95, "offsets": {"from": start, "to": end}}
            for text, start, end in [("[_BEG_]", 0, 0), (" The", 0, 200),
                                     (" we", 200, 300), ("ather", 300, 500), (" today.", 500, 900)]
        ]
        self.units = whisper._units([{"tokens": tokens}], "en")

    def timeline(self, result):
        job = {"logs": []}
        with patch.object(whisper, "model_path", return_value=Path("ggml-small.bin")), \
                patch("shutil.which", return_value="/bin/whisper-cli"), \
                patch.object(whisper, "transcribe", side_effect=[result]):
            cues = app._caption_timeline(job, {"words": self.words}, "en", 40, Path("voice.mp3"))
        return job["whisper"], cues

    def test_reassembles_tokens_keeps_punctuation_and_can_recover_missing_text(self):
        report, cues = self.timeline(self.units)
        self.assertEqual(report["corrections"], 1)
        self.assertEqual(cues[0]["words"][1], {
            "t": "weather,", "s": 200, "e": 500, "before_whisper": "whether,",
        })
        restored = subtitles.recover_gaps(cues, "The whether, today. More news.", 40000, "en")
        self.assertEqual([c["orig"] for c in restored], ["The weather, today.", "More news."])
        self.assertTrue(restored[1]["estimated"])

    def test_rejects_weak_mismatched_or_ambiguous_audio(self):
        for units in (
            [self.units[0], whisper.Unit("weather", 200, 500, .6), self.units[2]],
            [whisper.Unit("Your", 0, 200, .99), *self.units[1:]],
            [whisper.Unit(u.text, u.start + 2000, u.end + 2000, u.probability) for u in self.units],
            sorted(self.units * 2, key=lambda u: u.start),
        ):
            with self.subTest(units=units):
                self.assertEqual(self.timeline(units)[1][0]["orig"], "The whether, today.")
        self.words[1]["confidence"] = .95
        self.assertEqual(self.timeline(self.units)[0]["status"], "skipped")
        self.words[1].pop("confidence")
        self.assertEqual(self.timeline(self.units)[0]["status"], "skipped")

    def test_falls_back_when_whisper_unavailable_or_fails(self):
        with patch.object(whisper, "model_path", return_value=None):
            self.assertEqual(whisper.review(Path("voice.mp3"), self.words, "en")["status"], "unavailable")
        report, cues = self.timeline(subprocess.TimeoutExpired("whisper-cli", 10))
        self.assertEqual(report["status"], "failed")
        self.assertEqual(cues[0]["orig"], "The whether, today.")

    def test_japanese_alignment_does_not_require_spaces(self):
        units = whisper._units([{"tokens": [
            {"text": "今日は晴れです。", "p": .99, "offsets": {"from": 0, "to": 500}}
        ]}], "ja")
        words = [{"t": word, "s": i * 150, "e": i * 150 + 150, "confidence": .4}
                 for i, word in enumerate(["今日は", "腫れ", "です。"])]
        self.assertEqual(whisper.corrections(words, units, "ja"), {1: "晴れ"})
        words[1]["t"] = "あれ"
        self.assertEqual(whisper.corrections(words, units, "ja"), {})


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.data = {
            "video": {"title": "private video title"},
            "lang": {"detected": "en", "target": "zh-TW"},
            "cues": [
                {"i": 1, "start": 0, "end": 800, "orig": "Hello.", "trans": "你好。"},
                {"i": 2, "start": 1000, "end": 1900, "orig": "Goodbye!", "trans": ""},
            ],
            "stats": {"cues": 2, "translated": 1},
        }

    @patch.object(ai, "_cli", return_value="/bin/codex")
    def test_login_requires_chatgpt_and_rechecks_after_browser(self, _cli):
        api_key = subprocess.CompletedProcess([], 0, b"", b"Logged in using an API key")
        signed_in = subprocess.CompletedProcess([], 0, b"", b"Logged in using ChatGPT")
        with patch.object(ai, "_run", side_effect=[api_key, signed_in, signed_in]) as run:
            self.assertTrue(ai.login()["signed_in"])
            self.assertEqual([c.args[0] for c in run.call_args_list],
                             [["login", "status"], ["login"], ["login", "status"]])
        with patch.object(ai, "_run", return_value=api_key) as run:
            with self.assertRaises(ai.ReviewError):
                ai.suggest(self.data, 0)
            run.assert_called_once()

    def suggest(self, edits, start=0):
        def reply(args, timeout, *, prompt, cwd):
            self.assertNotIn("private video title", prompt)
            rows = json.loads(prompt.split("\n", 1)[1])
            self.assertTrue(all(set(row) == {"index", "orig", "trans"} for row in rows))
            self.assertLessEqual(len(rows), 44)
            self.assertEqual(args[-1], "-")
            self.assertIn("--ephemeral", args)
            output = Path(args[args.index("--output-last-message") + 1])
            output.write_text(json.dumps({"edits": edits}), encoding="utf-8")
            return subprocess.CompletedProcess(args, 0, b"", b"")
        with patch.object(ai, "status", return_value={"signed_in": True}), \
                patch.object(ai, "_run", side_effect=reply):
            return ai.suggest(self.data, start)

    def test_batches_only_suggest_changes_to_the_requested_lines(self):
        self.data["cues"] *= 21
        batch = self.suggest([{"index": 0, "trans": "你好。"}, {"index": 1, "trans": "再見！"}])
        self.assertEqual(batch, {"edits": [{"index": 1, "trans": "再見！"}], "next": 40})
        self.assertEqual(self.data["cues"][1]["trans"], "")
        self.assertIsNone(self.suggest([], 40)["next"])
        with self.assertRaises(ai.ReviewError):
            self.suggest([{"index": 39, "trans": "改到上個批次"}], 40)

    def test_rejects_invalid_edits_and_metadata(self):
        edit = {"index": 1, "trans": "再見！"}
        for edits in ([edit, edit], [{**edit, "trans": "  "}], [{**edit, "start": 600}],
                      [{**edit, "index": -1}], [{**edit, "trans": "字\n幕"}]):
            with self.subTest(edits=edits), self.assertRaises(ai.ReviewError):
                self.suggest(edits)

    def test_persist_export_restore_and_refuse_stale_results(self):
        job = "123456789abc"
        with tempfile.TemporaryDirectory() as root, patch.object(app, "JOBS_DIR", Path(root)):
            path = Path(root, job, "result.json")
            path.parent.mkdir()
            app._save_result(path, self.data)
            mtime = path.stat().st_mtime_ns
            edit = ai.SaveReview(revision=0, edits=[ai.Edit(index=1, trans="再見！")])
            with patch.object(app, "_retrying_translations", {job}), self.assertRaises(app.HTTPException):
                app.save_polish(job, edit)
            result = app.save_polish(job, edit)
            self.assertEqual(result["stats"]["translated"], 2)
            self.assertEqual(result["cues"][0], self.data["cues"][0])
            self.assertEqual(result, json.loads(app.job_result(job).body))
            self.assertIn("再見！", Path(app.export(job).path).read_text("utf-8"))
            with self.assertRaises(app.HTTPException) as exc:
                app.save_polish(job, edit)
            self.assertEqual(exc.exception.status_code, 409)
            app.save_polish(job, ai.SaveReview(revision=1, edits=[ai.Edit(index=1, trans="再會！")]))
            restored = app.save_polish(job, ai.SaveReview(revision=2, restore=True))
            self.assertEqual(restored, {**self.data, "revision": 3})
            self.assertEqual(path.stat().st_mtime_ns, mtime)

    def test_requires_local_client_host_and_studio_header(self):
        def request(host=b"127.0.0.1:8080", origin=b"http://127.0.0.1:8080", marker=b"review", ip="127.0.0.1"):
            return app.Request({"type": "http", "scheme": "http", "path": "/api/openai/login",
                                "headers": [(b"host", host), (b"origin", origin), (b"x-tubetranscript", marker)],
                                "client": (ip, 12345)})
        app._local_review(request())
        for req in [request(host=b"external.test"), request(origin=b"https://external.test"),
                    request(marker=b""), request(ip="192.0.2.1")]:
            with self.assertRaises(app.HTTPException) as exc:
                app._local_review(req)
            self.assertEqual(exc.exception.status_code, 403)
