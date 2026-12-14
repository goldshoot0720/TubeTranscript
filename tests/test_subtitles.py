import unittest

import subtitles as subs


class SubtitleTests(unittest.TestCase):
    def test_uncertain_or_missing_text_does_not_fill_silence(self):
        cues = subs.segment([{"t": "早安。", "s": 0, "e": 1500},
                             {"t": "再見。", "s": 64000, "e": 65500}], "zh")
        for text in ("", "早安。再見。", "早安。早安。再見。", "你好。中午好。再見。"):
            with self.subTest(text=text):
                self.assertEqual(subs.recover_gaps(cues, text, 130000, "zh"), cues)
        self.assertEqual(cues[0]["end"], 1500)
        self.assertEqual(cues[1]["end"], 65500)

    def test_recovery_requires_whole_words_and_keeps_existing_word_times(self):
        cues = subs.segment([{"t": "Hi.", "s": 31000, "e": 32000}], "en")
        self.assertEqual(subs.recover_gaps(cues, "SayHi.", 34000, "en"), cues)
        result = subs.recover_gaps(cues, "Welcome back. Hi.", 34000, "en")
        self.assertEqual(result[0]["orig"], "Welcome back.")
        self.assertEqual(result[0]["end"], 31000)
        self.assertEqual(result[1], cues[0])

    def test_slow_speech_splits_by_duration_without_losing_the_sentence(self):
        words = [
            {"t": token, "s": i * 1000, "e": i * 1000 + 900}
            for i, token in enumerate("We can hear you now.".split())
        ]
        cues = subs.segment(words, "en", max_dur=2000)
        self.assertEqual([c["orig"] for c in cues], ["We can", "hear you", "now."])
        self.assertTrue(all(c["sent_text"] == "We can hear you now." for c in cues))
        self.assertTrue(all(c["end"] - c["start"] <= 2000 for c in cues))

    def test_short_sentence_does_not_steal_part_of_a_long_sentence(self):
        words = [
            {"t": token, "s": i * 900, "e": i * 900 + 800}
            for i, token in enumerate("Yes. Begin, then finish.".split())
        ]
        cues = subs.segment(words, "en", max_dur=2000)
        self.assertEqual([c["orig"] for c in cues], ["Yes.", "Begin,", "then finish."])
        subs.apply_translations(cues, ["Yes.", "Begin, then finish."], ["對。", "開始，然後結束。"])
        self.assertEqual([c["trans"] for c in cues], ["對。", "開始", "然後結束。"])

    def test_character_limit_counts_only_separators_between_words(self):
        tokens = ["a" * 41, "b" * 42, "c."]
        words = [{"t": token, "s": i * 200, "e": (i+1) * 200} for i, token in enumerate(tokens)]
        cues = subs.segment(words, "en")
        self.assertEqual([c["orig"] for c in cues], ["a" * 41 + " " + "b" * 42, "c."])

    def test_rapid_speech_cannot_overlap_the_next_cue(self):
        words = [
            {"t": "あ" * 42, "s": 20, "e": 250},
            {"t": "次。", "s": 215, "e": 600},
        ]
        first, second = subs.segment(words, "ja")
        self.assertLessEqual(first["end"], second["start"])
        self.assertGreater(first["end"], first["start"])

    def test_coincident_words_never_create_zero_length_cues(self):
        words = [{"t": "あ" * 42, "s": 0, "e": 200}, {"t": "次。", "s": 0, "e": 300}]
        cues = subs.segment(words, "ja")
        self.assertTrue(all(c["start"] < c["end"] for c in cues))
        self.assertEqual("".join(c["orig"] for c in cues), "あ" * 42 + "次。")

    def test_fallback_ends_at_audio_duration_even_for_short_clips(self):
        cues = subs.cues_from_text("はい。そう。", 701, "ja")
        self.assertEqual([(c["start"], c["end"]) for c in cues], [(0, 350), (350, 701)])

    def test_export_preserves_literal_caption_text_and_translation_fallback(self):
        cues = [{"start": 1250, "end": 2500, "orig": "<yes> & no", "trans": ""}]
        self.assertEqual(subs.to_srt(cues, "trans"), "1\n00:00:01,250 --> 00:00:02,500\n<yes> & no\n")
        self.assertEqual(subs.to_txt(cues, "trans"), "[00:00:01.250] <yes> & no\n")
        self.assertIn("0:00:01.25,0:00:02.50,Dual,,0,0,0,,{\\rOrig}<yes> & no", subs.to_ass(cues, "trans"))
        self.assertEqual(subs.to_vtt(cues, "trans"),
                         "WEBVTT\n\n00:00:01.250 --> 00:00:02.500\n&lt;yes&gt; &amp; no\n")

    def test_short_translations_are_distributed_without_repeating_text(self):
        halves = [(0, 0.5), (0.5, 1)]
        self.assertEqual(subs.slice_translations("你好", halves), ["你", "好"])
        self.assertEqual(subs.slice_translations("早安你好", halves), ["早安", "你好"])
        self.assertEqual(subs.slice_translations("好", halves), ["好", ""])

    def test_translation_never_leaves_a_standalone_punctuation_cue(self):
        halves = [(0, 0.5), (0.5, 1)]
        self.assertEqual(subs.slice_translations("好。", halves), ["好。", ""])
        self.assertEqual(subs.slice_translations("早安你好。", halves), ["早安", "你好。"])


class TranslationTests(unittest.TestCase):
    def test_rate_limit_stops_further_batches_and_does_not_cache_empty_translations(self):
        from unittest.mock import patch
        from urllib.error import HTTPError

        inputs = [f"Line {i}" for i in range(10)]
        progress = []
        with patch.object(subs, "_cache", {}), patch.object(subs, "_flush_cache"), \
                patch("urllib.request.urlopen", side_effect=HTTPError("", 429, "", {}, None)) as request, \
                patch("time.sleep"):
            result, warnings = subs.translate_texts(inputs, "en", "zh-TW", lambda n, _: progress.append(n), workers=1)
            self.assertFalse(subs._cache)
        self.assertEqual(request.call_count, 1)
        self.assertEqual(progress[-1], len(inputs))
        self.assertEqual(result, [""] * len(inputs))
        self.assertIn("429", " ".join(warnings))

    def test_translator_has_trusted_roots_even_without_build_machine_certificates(self):
        import ssl
        from io import BytesIO
        from unittest.mock import patch

        subs._translation_context.cache_clear()
        self.addCleanup(subs._translation_context.cache_clear)
        empty = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        with patch("ssl.create_default_context", return_value=empty), \
                patch("urllib.request.urlopen", return_value=BytesIO(b'[[["ok"]]]')) as request:
            self.assertEqual(subs._google_once("hello", "en", "zh-TW"), "ok")
        context = request.call_args.kwargs.get("context", empty)
        self.assertTrue(context.check_hostname)
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertGreater(context.cert_store_stats()["x509_ca"], 0)

    def test_failed_single_sentence_stops_after_four_attempts(self):
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        from urllib.error import URLError

        with tempfile.TemporaryDirectory() as tmp, \
                patch.multiple(subs, CACHE_PATH=Path(tmp) / "cache.json", _cache=None), \
                patch("urllib.request.urlopen", side_effect=URLError("offline")) as request, \
                patch("time.sleep") as sleep:
            translations, warnings = subs.translate_texts(["Hello!"], "en", "zh-TW")
        self.assertEqual(translations, [""])
        self.assertEqual(warnings, ["1 句翻譯失敗，已保留原文"])
        self.assertEqual(request.call_count, 4)
        self.assertEqual(sleep.call_count, 3)
