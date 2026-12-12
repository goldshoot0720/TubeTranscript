import unittest

import subtitles as subs


class SubtitleTests(unittest.TestCase):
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
