"""Run the job pipeline without the network, real media or a saved API key."""

from contextlib import ExitStack
from io import BytesIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import app
import subtitles
from test_transcription import response


class JobTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.jobs = root / "jobs"
        self.jobs.mkdir()
        # Stand-in for the external yt-dlp executable, including its output file.
        ytdlp = root / "yt-dlp"
        ytdlp.write_text("""#!/bin/sh
if [ "$4" = "-J" ] || [ "$3" = "-J" ]; then
    echo '{"title":"Hello","duration":0}'
    exit 0
fi
while [ "$#" -gt 0 ]; do
    if [ "$1" = "-o" ]; then
        printf audio > "${2%/*}/audio.mp3"
        exit 0
    fi
    shift
done
exit 1
""")
        ytdlp.chmod(0o700)
        stack.enter_context(patch.multiple(app, JOBS_DIR=self.jobs, YTDLP=str(ytdlp)))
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
