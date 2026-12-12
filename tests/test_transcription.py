"""Offline tests at the AssemblyAI HTTP interface."""
from contextlib import ExitStack
import json
import unittest
from unittest.mock import patch

import requests

from assemblyai_client import AssemblyAI, AssemblyAIError


def response(data, status=200):
    result = requests.Response()
    result.status_code = status
    result._content = json.dumps(data).encode()
    return result


class TranscriptionTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.client = stack.enter_context(AssemblyAI("secret-key"))

    def test_submits_latest_model_with_language_fallback(self):
        for language in ("auto", "en", "ja", "ko"):
            with self.subTest(language=language), patch(
                "requests.Session.send", return_value=response({"id": "abc"})
            ) as send:
                self.client.submit("https://example.org/audio", language)
                request = send.call_args.args[0]
                self.assertEqual(request.url, "https://api.assemblyai.com/v2/transcript")
                payload = json.loads(request.body)
                self.assertEqual(payload["speech_models"], ["assemblyai-stt-3-7", "universal-2"])
                self.assertIs(payload["disfluencies"], False)
                self.assertIs(payload["format_text"], True)
                if language == "auto":
                    self.assertIs(payload["language_detection"], True)
                    self.assertNotIn("language_code", payload)
                else:
                    self.assertEqual(payload["language_code"], language)
                    self.assertNotIn("language_detection", payload)

    def test_polling_recovers_from_temporary_outage_without_resubmission(self):
        completed = {"status": "completed", "speech_model_used": "universal-2"}
        replies = [response({}, 503), requests.Timeout(), response(completed)]
        with patch("requests.Session.send", side_effect=replies) as send, patch("time.sleep"):
            result = self.client.wait("abc")
        self.assertEqual(result, completed)
        for call in send.call_args_list:
            self.assertEqual(call.args[0].method, "GET")
            self.assertEqual(call.args[0].url, "https://api.assemblyai.com/v2/transcript/abc")

    def test_submit_does_not_retry_or_expose_credentials_on_connection_error(self):
        with patch("requests.Session.send", side_effect=requests.Timeout("secret-key")) as send:
            with self.assertRaises(AssemblyAIError) as error:
                self.client.submit("https://example.org/audio", "en")
        self.assertEqual(send.call_count, 1)
        self.assertNotIn("secret-key", str(error.exception))

    def test_rejects_invalid_transcript_response(self):
        with patch("requests.Session.send", return_value=response(["malformed"])):
            with self.assertRaisesRegex(AssemblyAIError, "回應格式"):
                self.client.submit("https://example.org/audio", "ko")
