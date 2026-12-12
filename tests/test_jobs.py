"""Run the job pipeline without the network, real media or a saved API key."""

from contextlib import ExitStack
from io import BytesIO
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import app
import subtitles
from tests import response


class JobTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.jobs = root / "jobs"
        self.jobs.mkdir()
        # Run a tiny cross-platform replacement for yt-dlp through real pipes.
        executable = root / "fake_download.py"
        executable.write_text("""from pathlib import Path
import sys

if "-J" in sys.argv:
    print('{"title":"Hello","duration":0}')
else:
    template = sys.argv[sys.argv.index("-o") + 1]
    Path(template.replace("%(ext)s", "mp3")).write_bytes(b"audio")
""")
        popen = subprocess.Popen

        def fake_download(command, **kwargs):
            return popen([sys.executable, str(executable), *command[1:]], **kwargs)

        stack.enter_context(patch("subprocess.Popen", side_effect=fake_download))
        stack.enter_context(patch.object(app, "JOBS_DIR", self.jobs))
        stack.enter_context(patch.multiple(subtitles, CACHE_PATH=root / "cache.json", _cache=None))
        stack.enter_context(patch("urllib.request.urlopen", side_effect=lambda *a, **kw:
                                  BytesIO(json.dumps([[["你好"]]]).encode())))
        self.send = stack.enter_context(patch("requests.Session.send"))

    def process(self):
        workdir = self.jobs / "aa0011223344"
        job = {"workdir": workdir, "logs": []}
        app.run_pipeline(job, {"url": "https://youtu.be/example0123", "api_key": "private-key"})
        return job

    def test_saves_actual_model_and_duration_without_credentials(self):
        self.send.side_effect = [
            response({"upload_url": "https://example.org/audio"}),
            response({"id": "abc"}),
            response({"status": "completed", "speech_model_used": "universal-2",
                      "language_code": "pl", "audio_duration": 8, "text": "Hello."}),
        ]
        job = self.process()
        self.assertEqual(job["status"], "done", job.get("error"))
        result = app.job_result(job["workdir"].name).body
        self.assertNotIn(b"private-key", result)
        data = json.loads(result)
        self.assertEqual(data["speech_model_used"], "universal-2")
        self.assertEqual(data["stats"]["duration"], 8)
        self.assertEqual(data["video"]["duration"], 8)
        self.assertEqual(data["cues"][0]["trans"], "你好")

    def test_failed_upload_removes_audio_and_preserves_completed_history(self):
        prior = self.jobs / "a10011223344"
        prior.mkdir()
        (prior / "result.json").write_text(json.dumps({
            "video": {"title": "Previous"}, "stats": {"cues": 1}, "lang": {"detected": "en"}
        }))
        self.send.return_value = response({}, 401)
        with patch.object(app, "MAX_JOBS", 1):
            job = self.process()
            self.assertIn("API Key 無效", job["error"])
            self.assertFalse(list(self.jobs.rglob("audio.*")))
            self.assertEqual([entry["title"] for entry in app.list_jobs()], ["Previous"])

    def test_preserves_punctuation_and_word_times_in_new_results(self):
        self.send.side_effect = [
            response({"upload_url": "https://example.org/audio"}),
            response({"id": "abc"}),
            response({"status": "completed", "speech_model_used": "assemblyai-stt-3-7",
                      "language_code": "ja", "audio_duration": 4,
                      "words": [{"text": "どうも", "start": 200, "end": 900},
                                {"punctuated_word": "ありがとう。", "start": 920, "end": 2200}]}),
        ]
        job = self.process()
        self.assertEqual(job["status"], "done", job.get("error"))
        data = json.loads(app.job_result(job["workdir"].name).body)
        self.assertEqual(data["speech_model_used"], "assemblyai-stt-3-7")
        self.assertEqual(data["stats"]["words"], 2)
        self.assertEqual(data["cues"][0]["orig"], "どうもありがとう。")
        self.assertEqual(data["cues"][0]["words"][1], {"t": "ありがとう。", "s": 920, "e": 2200})

    def test_incomplete_word_timings_use_full_text_instead_of_jumping_to_zero(self):
        self.send.side_effect = [
            response({"upload_url": "https://example.org/audio"}),
            response({"id": "abc"}),
            response({"status": "completed", "language_code": "en_us", "audio_duration": 3.5,
                      "text": "Good morning.",
                      "words": [{"text": "Good", "start": 1100, "end": 1400},
                                {"text": "morning.", "start": None, "end": None}]}),
        ]
        job = self.process()
        self.assertEqual(job["status"], "done", job.get("error"))
        data = json.loads(app.job_result(job["workdir"].name).body)
        self.assertFalse(data.get("speech_model_used"))
        self.assertEqual(data["cues"][0]["orig"], "Good morning.")
        self.assertEqual(data["cues"][0]["words"], [])
        self.assertEqual(data["cues"][0]["end"], 3500)
