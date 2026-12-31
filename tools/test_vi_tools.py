#!/usr/bin/env python3
"""Unit tests for ReCollectioN Vietnamese localization tools (vi_common, check_vi, extract_vi, build_fonts).

Run with:
    python -X utf8 -m unittest tools/test_vi_tools.py -v
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import build_fonts  # noqa: E402
import check_vi  # noqa: E402
import extract_vi  # noqa: E402
import vi_common  # noqa: E402


class TestBuildFonts(unittest.TestCase):
    def test_codepoints_include_ui_symbols_and_vietnamese(self) -> None:
        cps = set(build_fonts.collect_codepoints())
        for cp in (0x203A, 0x2661, 0x266A, 0x266B, ord("Ă"), ord("Đ"), ord("Ơ"), ord("Ư"), ord("ệ")):
            self.assertIn(cp, cps)
        self.assertEqual(cps, check_vi.load_font_codepoints())


class TestCheckViScanText(unittest.TestCase):
    def setUp(self) -> None:
        self.cps = check_vi.load_font_codepoints()

    def test_allow_exception_does_not_mask_same_line_drift(self) -> None:
        warnings: list[str] = []
        hints: list[str] = []
        missing: dict[str, set[str]] = {}
        check_vi.scan_text(
            "Đại Tội Giám Mục Phàm Ăn đang phàm ăn phàm uống.",
            "t.json",
            "1.t",
            self.cps,
            warnings,
            hints,
            missing,
        )
        self.assertTrue(any("[TERM]" in w and "Háu Ăn" in w for w in warnings), warnings)

        warnings.clear()
        check_vi.scan_text(
            "Đại Tội Giám Mục Háu Ăn đang phàm ăn phàm uống.",
            "t.json",
            "2.t",
            self.cps,
            warnings,
            hints,
            missing,
        )
        self.assertEqual(warnings, [])

    def test_sentence_initial_case_term_rules(self) -> None:
        warnings: list[str] = []
        hints: list[str] = []
        missing: dict[str, set[str]] = {}
        check_vi.scan_text("Á nhân này và Thú nhân kia.", "t.json", "1.t", self.cps, warnings, hints, missing)
        self.assertEqual(len(warnings), 2, warnings)

        warnings.clear()
        check_vi.scan_text("Á Nhân này và Thú Nhân kia.", "t.json", "2.t", self.cps, warnings, hints, missing)
        self.assertEqual(warnings, [])

    def test_slop_hints_and_noun_exception(self) -> None:
        warnings: list[str] = []
        hints: list[str] = []
        missing: dict[str, set[str]] = {}
        check_vi.scan_text("Có một cách khác để thoát khỏi đây.", "t.json", "1.t", self.cps, warnings, hints, missing)
        self.assertEqual(warnings, [])
        self.assertEqual(hints, [])

        check_vi.scan_text("Cậu ta chạy một cách nhanh chóng.", "t.json", "2.t", self.cps, warnings, hints, missing)
        self.assertEqual(warnings, [])
        self.assertEqual(len(hints), 1)

    def test_clipped_opening_slop_hint(self) -> None:
        warnings, hints, missing = [], [], {}
        check_vi.scan_text("Cũng thú vị, nhưng sự thật đơn giản hơn.", "t.json", "1.t", self.cps, warnings, hints, missing)
        self.assertEqual(warnings, [])
        self.assertEqual(len(hints), 1)
        self.assertIn("mở đầu câu cụt chủ ngữ", hints[0])

        warnings, hints, missing = [], [], {}
        check_vi.scan_text("Nghe cũng hay, nhưng sự thật đơn giản hơn.", "t.json", "2.t", self.cps, warnings, hints, missing)
        self.assertEqual(warnings, [])
        self.assertEqual(hints, [])

    def test_awkward_collocation_and_non_subaru_slop_hints(self) -> None:
        for sample in (
            "Phải tìm cách phá mẹo vòng cổ điện.",
            "Đời nào tôi bị lừa bởi lời nói xạo đó.",
            "Chuyện này mang lại cảm giác bất an.",
            "Nó làm cho tôi cảm thấy rất mệt mỏi.",
        ):
            w, h, m = [], [], {}
            check_vi.scan_text(sample, "t.json", "1.t", self.cps, w, h, m, speaker="スバル")
            self.assertEqual(w, [], f"unexpected hard warning for {sample!r}: {w}")
            self.assertEqual(len(h), 1, f"expected 1 slop hint for {sample!r}: {h}")

        # Non-Subaru technical wording emits advisory [SLOP], Subaru is allowed
        for sample in (
            "Hay còn cơ chế gì khác?",
            "Đây là chìa khóa phá giải.",
            "Hắn muốn thiết lập luật mới.",
            "Trận pháp bị vô hiệu hóa rồi.",
        ):
            w, h, m = [], [], {}
            check_vi.scan_text(sample, "t.json", "2.t", self.cps, w, h, m, speaker="フェルト")
            self.assertEqual(w, [])
            self.assertEqual(len(h), 1, f"expected 1 non-Subaru slop hint for {sample!r}: {h}")

            w, h, m = [], [], {}
            check_vi.scan_text(sample, "t.json", "3.t", self.cps, w, h, m, speaker="スバル")
            self.assertEqual(w, [])
            self.assertEqual(h, [], f"unexpected Subaru slop hint for {sample!r}: {h}")

        # Formal Beatrice contract idiom stays silent
        w, h, m = [], [], {}
        check_vi.scan_text(
            "Nhân danh Beatrice, Khế Ước được thiết lập tại đây.",
            "t.json",
            "4.t",
            self.cps,
            w,
            h,
            m,
            speaker="ベアトリス",
        )
        self.assertEqual(w, [])
        self.assertEqual(h, [])

        # Unknown-speaker strings (ui.json / data.json / movie_subtitles) skip non-Subaru-only hints
        w, h, m = [], [], {}
        check_vi.scan_text(
            "Hay thiết lập đó sang dị giới này sai rồi?",
            "vi/data.json:strings",
            "k",
            self.cps,
            w,
            h,
            m,
            check_non_subaru_slop=False,
        )
        self.assertEqual(w, [])
        self.assertEqual(h, [])

    def test_ambiguous_term_hints_vs_hard_case_warnings(self) -> None:
        # Common compound must stay silent
        warnings, hints, missing = [], [], {}
        check_vi.scan_text("Cần có thiết bị bảo hộ lao động.", "t.json", "1.t", self.cps, warnings, hints, missing)
        self.assertEqual(warnings, [])
        self.assertEqual(hints, [])

        # Polysemous lowercase words emit advisory hints, not hard strict warnings
        for sample in (
            "Đó là phước lành trời ban cho khu làng.",
            "Tên đó ăn uống phàm ăn quá mức.",
            "Cô ấy muốn bảo hộ người dân trong làng.",
        ):
            w, h, m = [], [], {}
            check_vi.scan_text(sample, "t.json", "2.t", self.cps, w, h, m)
            self.assertEqual(w, [], f"unexpected hard warning for {sample!r}: {w}")
            self.assertEqual(len(h), 1, f"expected 1 hint for {sample!r}: {h}")

        # Title-case canonical term drift must still be a hard warning without duplicate hints
        for sample in (
            "Bảo Hộ tránh gió của Kiếm Thánh.",
            "Phước Lành của gió.",
            "Đại Tội Giám Mục Phàm Ăn.",
        ):
            w, h, m = [], [], {}
            check_vi.scan_text(sample, "t.json", "3.t", self.cps, w, h, m)
            self.assertEqual(len(w), 1, f"expected 1 hard warning for {sample!r}: {w}")
            self.assertEqual(h, [], f"unexpected duplicate hint for {sample!r}: {h}")

    def test_pronoun_continuity_and_duplicate_branch_checks(self) -> None:
        # [PRONOUN] hard warnings
        w, h = [], []
        check_vi.check_speaker_pronouns(
            "ch002_s2011.json", "98", "パック", "おはよう、リア。昨日は危うく君を失うところだった",
            "Chào buổi sáng, Lia. Hôm qua suýt nữa là tôi mất em rồi.", w, h,
        )
        self.assertTrue(any("[PRONOUN]" in x and "Puck" in x for x in w), w)

        w, h = [], []
        check_vi.check_speaker_pronouns(
            "ch001_s1001.json", "123", "桃色髪の少女", "どういうつもりかしら",
            "Cứ bám theo tôi như thế, ngươi có ý đồ gì?", w, h,
        )
        self.assertTrue(any("[PRONOUN]" in x and "Ram" in x for x in w), w)

        w, h = [], []
        check_vi.check_speaker_pronouns(
            "ch002_s2012.json", "5", "エミリア", "ロズワール",
            "Roswaal-sama, việc này là sao?", w, h,
        )
        self.assertTrue(any("[PRONOUN]" in x and "Emilia" in x for x in w), w)

        w, h = [], []
        check_vi.check_speaker_pronouns(
            "ch001_s1001.json", "24", "シオン", "スバルさんの記憶です",
            "Là ký ức của mình với anh đấy.", w, h,
        )
        self.assertEqual(sum(1 for x in w if "[PRONOUN]" in x), 2, w)

        # [PRONOUN] soft hints
        w, h = [], []
        check_vi.check_speaker_pronouns(
            "ch002_s2011.json", "4", "スバル", "エミリアの回復魔法",
            "Ma pháp hồi phục của cô bé kia… Emilia rồi nhỉ?", w, h,
        )
        self.assertEqual(w, [])
        self.assertTrue(any("cô bé" in x for x in h), h)

        # [CONTINUITY] kinship callback & repeated echo
        h = []
        check_vi.check_adjacent_callbacks(
            "ch002_s2011.json",
            [
                ("77", "仲良くしようぜ、兄弟！", "Hòa thuận đi nào, chiến hữu!"),
                ("78", "こんな変な弟はいらない", "Mình chẳng cần cậu em trai kỳ quặc này đâu."),
            ],
            h,
        )
        self.assertTrue(any("[CONTINUITY]" in x and "#77→#78" in x for x in h), h)

        h = []
        check_vi.check_adjacent_callbacks(
            "ch002_s2011.json",
            [
                ("77", "仲良くしようぜ、兄弟！", "Hòa thuận đi nào, anh em!"),
                ("78", "こんな変な弟はいらない", "Mình chẳng cần cậu em trai kỳ quặc này đâu."),
            ],
            h,
        )
        self.assertEqual(h, [])

        # [CONTINUITY] repeated katakana/onomatopoeia echo
        h = []
        check_vi.check_adjacent_callbacks(
            "ch000_s1.json",
            [
                ("75", "今もギュンギュンと失い続けている", "Chúng đang bay vèo vèo đấy ạ!"),
                ("76", "今もギュンギュンと！？", "Đang biến mất chóng mặt ngay lúc này á!?"),
            ],
            h,
        )
        self.assertTrue(any("ギュンギュン" in x for x in h), h)

        # [CONSISTENCY] duplicated branch quote divergence (even with JP typo in subject)
        jp_map = {
            "29": {"msg_text": "何か言いたいことでも？", "branch_list": [{"msg_quote_subject": "謝罪する", "msg_quote": "痛くしないでね？"}]},
            "32": {"msg_text": "何か言いたいことでも？", "branch_list": [{"msg_quote_subject": "誹罪する", "msg_quote": "痛くしないでね？"}]},
        }
        vi_map = {
            "29": {"b": [["Van xin", "Nhẹ tay được không?"]]},
            "32": {"b": [["Van xin", "…N-nhẹ tay được không?"]]},
        }
        w = []
        check_vi.check_duplicate_branches("ch002_s2011.json", jp_map, vi_map, w)
        self.assertTrue(any("[CONSISTENCY]" in x and "#29" in x and "#32" in x for x in w), w)

    def test_data_driven_pronoun_rules_window_and_masks(self) -> None:
        # Subaru -> Felt 1-on-1 window catches 'cô' as soft hint
        w, h = [], []
        check_vi.check_speaker_pronouns(
            "ch001_s1021.json", "7", "スバル", "お前を待ってたんだ！",
            "Tôi đang chờ cô đấy!", w, h,
            prev_speakers=["フェルト"], next_speakers=["フェルト"],
        )
        self.assertEqual(w, [])
        self.assertTrue(any("Felt" in x for x in h), h)

        # Third-person 'cô ấy' must NOT false-positive
        w, h = [], []
        check_vi.check_speaker_pronouns(
            "ch001_s1021.json", "8", "スバル", "あの子を助けるんだ",
            "Tôi muốn trả lại cho cô ấy.", w, h,
            prev_speakers=["フェルト"], next_speakers=["フェルト"],
        )
        self.assertEqual(w, [])
        self.assertEqual(h, [])

        # Julius using 'ta' warns, but 'chúng ta' does NOT
        w, h = [], []
        check_vi.check_speaker_pronouns(
            "ch001_s1025.json", "15", "ユリウス", "見逃すわけにはいかないな",
            "Ta không thể làm ngơ được.", w, h,
        )
        self.assertTrue(any("Julius" in x for x in w), w)

        w, h = [], []
        check_vi.check_speaker_pronouns(
            "ch001_s1025.json", "16", "ユリウス", "私たちが見逃すわけにはいかない",
            "Chúng ta không thể làm ngơ được.", w, h,
        )
        self.assertEqual(w, [])


class TestCheckViFallbacksAndScenarios(unittest.TestCase):
    def test_extract_js_object_block_and_missing_fallback_keys(self) -> None:
        sample_js = """
        const BUILTIN_FALLBACKS = {
          en: {
            k_one: 'One',
            k_two: "Two {braces}",
          },
          vi: {
            k_one: "Một",
          },
        };
        """
        with tempfile.TemporaryDirectory() as tmp:
            js_path = Path(tmp) / "i18n.js"
            js_path.write_text(sample_js, encoding="utf-8")
            errors: list[str] = []
            check_vi.check_builtin_fallbacks({"k_one": "Một"}, errors, i18n_js_path=js_path)
            self.assertTrue(any("thiếu 1 khóa" in e and "k_two" in e for e in errors), errors)

    def test_check_scenarios_catches_bad_types_missing_jp_complete_and_newlines(self) -> None:
        cps = check_vi.load_font_codepoints()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            en_dir = root / "en"
            vi_dir = root / "vi"
            jp_dir = root / "jp"
            en_dir.mkdir()
            vi_dir.mkdir()
            jp_dir.mkdir()

            en_data = {
                "1": {"t": ""},
                "2": {"c": "Complete", "t": "Done"},
                "3": {"t": "Line one\nline two", "b": [["Opt", "Quote"]]},
                "4": {"t": "Para one.\nPara two."},
            }
            jp_data = [
                {"scenario_id": 1, "msg_text": "", "msg_character": "", "branch_list": []},
                {"scenario_id": 2, "msg_text": "完了", "msg_character": "Complete", "branch_list": []},
                {
                    "scenario_id": 3,
                    "msg_text": "テスト\nテスト",
                    "msg_character": "",
                    "branch_list": [{"msg_quote_subject": "選択", "msg_quote": "セリフ"}],
                },
                {"scenario_id": 4, "msg_text": "一段。\n二段。", "msg_character": "", "branch_list": []},
            ]
            vi_data = {
                "1": {"t": 123, "c": None},
                "2": {"c": "Complete", "t": "Xong..."},
                "3": {"t": "Dòng một\ndòng hai", "b": [[42, "Thoại {0}"]]},
                "4": {"t": "Đoạn một {0}.\nĐoạn hai."},
            }
            (en_dir / "ch001_s9999.json").write_text(json.dumps(en_data), encoding="utf-8")
            (jp_dir / "ch001_s9999.json").write_text(json.dumps(jp_data, ensure_ascii=False), encoding="utf-8")
            (vi_dir / "ch001_s9999.json").write_text(json.dumps(vi_data, ensure_ascii=False), encoding="utf-8")

            errors: list[str] = []
            warnings: list[str] = []
            hints: list[str] = []
            missing: dict[str, set[str]] = {}
            check_vi.check_scenarios(
                jp_dir,
                cps,
                errors,
                warnings,
                hints,
                missing,
                max_choice_len=36,
                vi_dir=vi_dir,
                en_dir=en_dir,
                vi_speakers={},
            )
            self.assertTrue(any("trường 't' phải là chuỗi" in e for e in errors), errors)
            self.assertTrue(any("trường 'c' phải là chuỗi" in e for e in errors), errors)
            self.assertTrue(any("phần tử phải là chuỗi" in e for e in errors), errors)
            self.assertTrue(any("4.t lệch placeholder" in e for e in errors), errors)
            self.assertTrue(any("[SPEAKER]" in w and "Hoàn thành" in w for w in warnings), warnings)
            self.assertTrue(any("[FMT]" in w and "giữa câu" in w for w in warnings), warnings)
            self.assertEqual(sum(1 for w in warnings if "[PUNCT]" in w), 1, warnings)
            self.assertTrue(any("[FMT]" in h for h in hints), hints)

            # Missing JP directory must emit an explicit warning instead of silently skipping
            errors2: list[str] = []
            warnings2: list[str] = []
            check_vi.check_scenarios(
                root / "nonexistent_jp",
                cps,
                errors2,
                warnings2,
                [],
                {},
                max_choice_len=36,
                vi_dir=vi_dir,
                en_dir=en_dir,
                vi_speakers={},
            )
            self.assertTrue(any("Không tìm thấy thư mục kịch bản Nhật gốc" in w for w in warnings2), warnings2)


@unittest.skipUnless(vi_common.GLOSSARY.exists(), "Requires optional content/i18n/vi/GLOSSARY.md")
class TestViCommonGlossaryAndTerms(unittest.TestCase):
    def test_longest_first_term_masking(self) -> None:
        hits_half_elf = vi_common.scan_scene_terms(["ハーフエルフの少女だ"])
        self.assertEqual(len(hits_half_elf), 1, hits_half_elf)
        self.assertIn("bán yêu", hits_half_elf[0])

        hits_mabeasts = vi_common.scan_scene_terms(["三大魔獣を倒す"])
        self.assertEqual(len(hits_mabeasts), 1, hits_mabeasts)
        self.assertIn("Tam Đại Ma Thú", hits_mabeasts[0])

        hits_combo = vi_common.scan_scene_terms(["陽魔法と精霊術と大精霊と契約者"])
        joined = "\n".join(hits_combo)
        self.assertIn("Dương Ma Pháp", joined)
        self.assertIn("Thuật Tinh Linh", joined)
        self.assertIn("Đại Tinh Linh", joined)
        self.assertIn("Khế Ước Giả", joined)
        self.assertNotIn("`魔法`", joined)
        self.assertNotIn("`精霊`", joined)
        self.assertNotIn("`契約`", joined)

    def test_newline_wrapped_terms_full_notes_and_priority_dedup(self) -> None:
        # Intra-line JP wrap must still match, while separate lines must NOT glue together.
        hits_wrapped = vi_common.scan_scene_terms(["死に\n戻り", "ハーフ\nエルフ"])
        joined = "\n".join(hits_wrapped)
        self.assertIn("Cải Tử Hoàn Sinh", joined)
        self.assertIn("bán yêu", joined)
        self.assertEqual(vi_common.scan_scene_terms(["死に", "戻り"]), [])

        # Long notes (> 72 chars) must not be silently dropped, and §2.1 wins over §2.2 on duplicate JP keys.
        triggers = dict(vi_common.parse_glossary_term_triggers(vi_common.GLOSSARY.read_text(encoding="utf-8")))
        self.assertIn("mana/ma lực", triggers["マナ"])
        self.assertIn("táo → đáo", triggers["リンガ"])
        all_triggers = vi_common.parse_glossary_term_triggers(vi_common.GLOSSARY.read_text(encoding="utf-8"))
        unseen = [note for jp, note in all_triggers if jp == "見えざる手"]
        self.assertEqual(len(unseen), 1, unseen)
        self.assertIn("Invisible Providence", unseen[0])

    def test_speaker_variants_new_chapters_and_no_truncation(self) -> None:
        for jp, expected in (
            ("若かりしヴィルヘルム", "Wilhelm"),
            ("エミリアの声", "Emilia"),
            ("スバル&レム", "Rem"),
            ("ラムレム", "Ram"),
            ("メリオ", "Melio"),
            ("クラーラ", "Clara"),
            ("タルコ", "Tarco"),
            ("チュロ", "Churro"),
            ("ゴドロフ", "Godorov"),
            ("ビター", "Bitter"),
            ("ゼルガ", "Zelga"),
            ("エドワウ", "Edouard"),
            ("マダラ", "Madara"),
        ):
            lines, _ = vi_common.filter_glossary_sections({jp: 1}, {}, {})
            self.assertTrue(any(expected in ln for ln in lines), f"{jp} failed to match {expected}: {lines}")

        # Large cast must not silently drop characters near the end of GLOSSARY.md
        cast = {
            "スバル": 10, "エミリア": 10, "ベアトリス": 10, "パック": 10, "ロズワール": 10,
            "ラム": 10, "レム": 10, "オットー": 10, "ガーフィール": 10, "フレデリカ": 10,
            "クルシュ": 10, "フェリス": 10, "ヴィルヘルム": 10, "アナスタシア": 10, "ユリウス": 10,
            "プリシラ": 10, "アル": 10, "フェルト": 10, "ラインハルト": 10, "ペテルギウス": 10,
            "シオン": 10, "アルコル": 10, "メリオ": 10,
        }
        lines, _ = vi_common.filter_glossary_sections(cast, {}, {})
        joined = "\n".join(lines)
        for name in ("Al", "Felt", "Reinhard", "Petelgeuse", "Shion", "Alcor", "Melio"):
            self.assertIn(name, joined)


class TestExtractViStringsAndCli(unittest.TestCase):
    def test_js_string_extractor_skips_apostrophe_in_comments(self) -> None:
        js = """
        // The game's characters aren't broken by comments
        /* Another 'comment' block */
        export const X = [{ quote: '待たせてごめんね', note: "it's ok" }];
        """
        lits = extract_vi._extract_js_string_literals(js)
        self.assertEqual(lits, ["待たせてごめんね", "it's ok"])

    def test_junk_key_filter_and_negative_offset_rejection(self) -> None:
        self.assertTrue(extract_vi._is_junk_string_key("foo\n// comment\nimport * as PIXI from"))
        self.assertFalse(extract_vi._is_junk_string_key("待たせてごめんね、私はエミリア"))

        proc = subprocess.run(
            [sys.executable, "-X", "utf8", str(TOOLS_DIR / "extract_vi.py"), "--strings-group", "chapters", "--offset", "-1"],
            capture_output=True,
            text=True,
            encoding="utf-8",
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("--offset", proc.stderr)

    def test_check_length_ratio_hint(self) -> None:
        hints: list[str] = []
        # Normal translation (ratio ~2.9x) must not trigger a hint
        check_vi.check_length_ratio(
            "vi/scenario/test.json",
            "1.t",
            "今日は本当にいい天気だね。",
            "Hôm nay thời tiết đẹp thật đấy nhỉ.",
            hints,
        )
        self.assertEqual(hints, [])

        # Suspiciously padded/added explanation (>4.7x with jp>=8, vi>=55) must trigger soft [LEN] hint
        check_vi.check_length_ratio(
            "vi/scenario/test.json",
            "2.t",
            "今日はいい天気だ。",
            "Hôm nay thời tiết thật sự đẹp tuyệt vời làm tôi cảm thấy vô cùng sảng khoái và yêu đời hết sức luôn.",
            hints,
        )
        self.assertEqual(len(hints), 1, hints)
        self.assertIn("[LEN]", hints[0])
        self.assertIn("2.t", hints[0])

    def test_jp_punct_slang_narration_and_tic_checks(self) -> None:
        cps = check_vi.load_font_codepoints()

        # [PUNCT] JP '—,' and '…—'
        w, h, m = [], [], {}
        check_vi.scan_text("Thật ra là—,", "t.json", "1.t", cps, w, h, m)
        self.assertTrue(any("[PUNCT]" in x and "—," in x for x in w), w)

        w, h, m = [], [], {}
        check_vi.scan_text("Ở chỗ này…—", "t.json", "2.t", cps, w, h, m)
        self.assertTrue(any("[PUNCT]" in x and "…—" in x for x in w), w)

        # [SLANG] Modern VN internet slang: allowed for Subaru, warned for everyone else
        w, h, m = [], [], {}
        check_vi.scan_text("Khả năng thích nghi vẫn đỉnh chóp luôn!", "t.json", "3.t", cps, w, h, m, speaker="スバル")
        self.assertEqual(w, [])

        w, h, m = [], [], {}
        check_vi.scan_text("Khả năng thích nghi vẫn đỉnh chóp luôn ạ!", "t.json", "4.t", cps, w, h, m, speaker="シオン")
        self.assertTrue(any("[SLANG]" in x and "đỉnh chóp" in x for x in w), w)

        # [SLOP] JP->VI possessive / emotional calque / redundant 'đúng là'
        for sample in (
            "Được khen tên hay làm tôi vui lắm.",
            "Chưa hiểu tình cảnh của mình à?",
            "Quả thật đúng là ở góc sâu nhất.",
            "Đúng là nổi bật quá thật.",
        ):
            w, h, m = [], [], {}
            check_vi.scan_text(sample, "t.json", "5.t", cps, w, h, m)
            self.assertEqual(len(h), 1, f"expected 1 hint for {sample!r}: {h}")

        # [NAR] Narrator referring to Subaru as 'anh ta'/'hắn'
        w, h = [], []
        check_vi.check_speaker_pronouns("ch001_s1002.json", "10", "", "スバルは走った。", "Subaru vội vã quay đầu, anh ta lao đi.", w, h)
        self.assertTrue(any("[NAR]" in x for x in w), w)

        w, h = [], []
        check_vi.check_speaker_pronouns("ch001_s1002.json", "11", "", "スバルは走った。", "Subaru vội vã quay đầu, cậu lao đi.", w, h)
        self.assertEqual(w, [])

        # [TIC] Repeated filler phrase across unique lines
        lines = [f"Câu thoại thường số {i}." for i in range(40)] + [f"Đúng là chuyện số {i}." for i in range(8)]
        h = []
        check_vi.check_phrase_tics("ch001_s9999.json", lines, h)
        self.assertTrue(any("[TIC]" in x and "đúng là" in x for x in h), h)

        # Branch copies must not inflate [TIC] counts
        dup_lines = [f"Câu thoại thường số {i}." for i in range(40)] + ["Đúng là chuyện lặp."] * 10
        h = []
        check_vi.check_phrase_tics("ch001_s9999.json", dup_lines, h)
        self.assertEqual(h, [])

        # [TIC] 'đấy' scales with file length (min 12 occurrences and >= 22% of unique lines)
        short_over = [f"Câu thoại thường số {i}." for i in range(45)] + [f"Chuyện số {i} rồi đấy." for i in range(15)]
        h = []
        check_vi.check_phrase_tics("ch001_s9999.json", short_over, h)
        self.assertTrue(any("[TIC]" in x and "'đấy'" in x for x in h), h)

        long_ok = [f"Câu thoại thường số {i}." for i in range(185)] + [f"Chuyện số {i} rồi đấy." for i in range(15)]
        h = []
        check_vi.check_phrase_tics("ch001_s9999.json", long_ok, h)
        self.assertEqual(h, [])

    def test_extract_vi_qa_prompt(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            vi_dir = Path(tmp)
            (vi_dir / "ch001_s9999.json").write_text(
                json.dumps({"1": {"c": "Subaru", "t": "Xin chào."}}, ensure_ascii=False),
                encoding="utf-8",
            )
            bundle = {
                "file": "ch001_s9999.json",
                "line_count": 1,
                "chapter_note": "Test note",
                "glossary_characters": ["- **Subaru**"],
                "lines": {"1": {"ja_c": "スバル", "ja_t": "こんにちは。"}},
            }
            prompt = extract_vi.build_qa_prompt(bundle, vi_scenario_dir=vi_dir)
            self.assertIn("PASS 2 / PASS 3 QA CHECKLIST", prompt)
            self.assertIn("ANTI_SLOP.md", prompt)
            self.assertIn("vi_t", prompt)
            self.assertIn("ja_t", prompt)


if __name__ == "__main__":
    unittest.main()
