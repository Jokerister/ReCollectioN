#!/usr/bin/env python3
"""QA, font-coverage, glossary-filter, and manifest tool for ReCollectioN Vietnamese (vi) localization.

Usage:
    python -X utf8 tools/check_vi.py                  # Run all checks on content/i18n/vi/
    python -X utf8 tools/check_vi.py --strict         # Treat warnings as errors (exit 1)
    python -X utf8 tools/check_vi.py --strict --strict-hints
    python -X utf8 tools/check_vi.py --filter ch001_s1001.json
    python -X utf8 tools/check_vi.py --update-manifest

Uses only the Python 3.10+ standard library.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from build_fonts import collect_codepoints
from vi_common import (
    CJK_RE,
    EN_DIR,
    I18N_DIR,
    PRONOUN_RULES,
    ROOT,
    SPECIAL_SPEAKERS,
    VI_DIR,
    analyze_phrase_tics,
    get_active_if_overrides,
    is_junk_string_key,
    load_scenario_bundle,
    resolve_ja_scenario_dir,
    resolve_pronoun_speaker,
)

I18N_JS = ROOT / "viewer" / "src" / "i18n.js"
MANIFEST = I18N_DIR / "manifest.json"

PLACEHOLDER_RE = re.compile(r"\{\d+\}")
MID_SENTENCE_NL_RE = re.compile(r"[^\s.!?…:\"”»\]]\n")
JS_STRING_ENTRY_RE = re.compile(
    r"""^\s*(?:['"]([a-z0-9_]+)['"]|([a-z0-9_]+))\s*:\s*(?:'((?:\\'|[^'])*)'|"((?:\\"|[^"])*)")\s*,?""",
    re.MULTILINE,
)

# Canonical term-drift rules (case-insensitive pattern, suggestion, optional allow-pattern)
_RAW_TERM_DRIFT_RULES: list[tuple[str, str, str | None]] = [
    (r"\bbạch kinh\b", "Bạch Kình", None),
    (r"\bđại tội giáo trưởng\b", "Đại Tội Giám Mục", None),
    (r"\btổng giám mục tội lỗi\b", "Đại Tội Giám Mục", None),
    (r"\btrở về từ cõi chết\b", "Cải Tử Hoàn Sinh", None),
    (r"\bphù thủy đố k[ỵị]\b", "Phù Thủy Ghen Tị", None),
    (r"\bbetelgeuse\b", "Petelgeuse", None),
    (r"\bđại ma thú\b", "Tam Đại Ma Thú / Ma Thú", r"tam đại ma thú"),
    (r"\bappa\b", "đáo / quả đáo", None),
]

# Case-sensitive capitalization/title rules for canonical Re:Zero races & terms
_RAW_CASE_TERM_RULES: list[tuple[str, str]] = [
    (r"\b[áÁ] nhân\b", "Á Nhân (viết hoa)"),
    (r"\b[tT]hú nhân\b", "Thú Nhân (viết hoa)"),
    (r"\bPhàm Ăn\b", "Háu Ăn"),
    (r"\bBảo Hộ\b", "Gia Hộ"),
    (r"\bPhước Lành\b", "Gia Hộ"),
]

# Polysemous lowercase Vietnamese terms checked as advisory Pass 2 hints (not hard --strict blockers)
_RAW_AMBIGUOUS_TERM_HINTS: list[tuple[str, str, str | None]] = [
    (
        r"\b[bB]ảo hộ\b",
        "kiểm tra nếu chỉ Divine Protection thì đổi sang 'Gia Hộ'",
        r"[bB]ảo hộ\s+(?:lao động|trẻ em|công dân|pháp lý|quyền|tài sản|bản quyền|môi trường)",
    ),
    (
        r"\b[pP]hước lành\b",
        "kiểm tra nếu chỉ Divine Protection thì đổi sang 'Gia Hộ'",
        None,
    ),
    (
        r"\b[pP]hàm ăn\b",
        "kiểm tra nếu chỉ Gluttony thì đổi sang 'Háu Ăn'",
        r"[pP]hàm ăn phàm uống",
    ),
]

# Common typos and out-of-setting slang spotted in PTTE QA reports
_RAW_TYPO_RULES: list[tuple[str, str]] = [
    (r"\btình uống\b", "tình huống"),
    (r"\bminh mãn\b", "minh mẫn"),
    (r"\bđòng ý\b", "đồng ý"),
    (r"\bchuẩn đoán\b", "chẩn đoán"),
    (r"\bđo dự\b", "do dự"),
    (r"\blân đầu\b", "lần đầu"),
    (r"\bhiểm nghi\b", "hiểm nguy"),
    (r"\bxuôn xẻ\b", "suôn sẻ"),
    (r"\bcá xấu\b", "cá sấu"),
    (r"\bkề kề\b", "kè kè"),
    (r"\bcảm súc\b", "cảm xúc"),
    (r"\bkiêm tốn\b", "khiêm tốn"),
    (r"\bvết xưng\b", "vết sưng"),
    (r"\bvàngười\b", "và người"),
    (r"\bnhũng thứ\b", "những thứ"),
    (r"\bcuấn\b", "cuốn"),
    (r"\bđôi mắc\b", "đôi mắt"),
]

# Modern Vietnamese internet slang: allowed ONLY in Subaru's dialogue (ANTI_SLOP §2.5)
_RAW_MODERN_SLANG_RULES: list[tuple[str, str]] = [
    (r"\bđỉnh chóp\b", "slang mạng (chỉ dùng cho Subaru; nhân vật khác dùng 'tuyệt'/'nhanh'/'khá lắm')"),
    (r"\bmãi đỉnh\b", "slang mạng (chỉ dùng cho Subaru)"),
    (r"\bkeo lì\b", "slang mạng (chỉ dùng cho Subaru)"),
    (r"\bxịn [xs]ò\b", "slang mạng (chỉ dùng cho Subaru)"),
    (r"\bét o ét\b", "slang mạng (chỉ dùng cho Subaru)"),
    (r"\bout trình\b", "slang mạng (chỉ dùng cho Subaru)"),
    (r"\bkhét lẹt\b", "slang mạng (chỉ dùng cho Subaru)"),
    (r"\bflex\b", "slang mạng (chỉ dùng cho Subaru)"),
    (r"\bslay\b", "slang mạng (chỉ dùng cho Subaru)"),
    (r"\bcringe\b", "slang mạng (chỉ dùng cho Subaru)"),
    (r"\bsimp\b", "slang mạng (chỉ dùng cho Subaru)"),
    (r"\bslander\b", "slang mạng (chỉ dùng cho Subaru; vd: bôi nhọ)"),
    (r"\bnông phèn\b", "slang mạng (chỉ dùng cho Subaru; vd: thứ dân/hèn mọn)"),
    (r"\bgoat\b", "slang mạng (chỉ dùng cho Subaru; vd: thần tượng)"),
]
_SUBARU_SPEAKER_NAMES = {"スバル", "ナツキ・スバル", "subaru", "natsuki subaru"}

# Soft AI-slop / translationese heuristics (reported as advisory hints, not hard strict blockers unless --strict-hints)
_RAW_SLOP_RULES: list[tuple[str, str]] = [
    (r"không phải .{1,40},\s*mà là\b", "mẫu AI 'Không phải X, mà là Y'"),
    (r"không chỉ (?!ngu si mông muội\b).{1,40}\s*mà còn\b", "mẫu AI 'Không chỉ X mà còn Y'"),
    (
        r"\bmột cách\s+(?!khác\b|nào\b|để\b|riêng\b|mới\b|duy\b|tốt\b|hay\b|giải\b|cứu\b|thoát\b|làm\b|xử\b|sống\b|nói\b|nhìn\b|nghĩ\b|đi\b|chơi\b)\w+",
        "trạng từ cứng 'một cách ...'",
    ),
    (r"\bcủa (anh ấy|cô ấy)\b", "sở hữu thừa 'của anh ấy/cô ấy'"),
    (
        r"\b(bàn tay|đôi mắt|ánh mắt|khuôn mặt|trái tim|cảm xúc|tâm trạng|tình cảnh|lời nói|ý định)\s+của\s+(tôi|cậu|cô|mình|anh ấy|cô ấy)\b",
        "sở hữu thừa JP→VI/EN→VI (ANTI_SLOP §2.2)",
    ),
    (
        r"\bđược\s+[^.!?\n]{2,30}\s+làm\s+tôi\s+(vui|buồn|hạnh phúc|giận)\b",
        "calque cảm xúc 'được … làm tôi …' (ANTI_SLOP §2.2)",
    ),
    (r"\bquả thật\s+đúng là\b", "lặp nghĩa thừa 'quả thật đúng là' (ANTI_SLOP §2.3)"),
    (r"\bđúng là\s+[^.!?,…—\n]{2,30}\s+quá\s+thật\b", "lặp nghĩa 'đúng là … quá thật' (ANTI_SLOP §2.3)"),
    (r"\btiến hành thực hiện\b", "văn hành chính 'tiến hành thực hiện' → 'làm'"),
    (r"\bđóng vai trò (quan trọng|then chốt)\b", "sáo ngữ AI 'đóng vai trò...'"),
    (
        r"^(?:…|\s)*cũng (?:thú vị|hay|đúng|ổn|lạ|tuyệt|vui|đáng|buồn cười),\s",
        "mở đầu câu cụt chủ ngữ 'Cũng ...,' → thêm từ dẫn gọn (vd: 'Nghe cũng...', 'Ý đó cũng...') (ANTI_SLOP §2.1)",
    ),
    (
        r"\b(phá|giải)\s+mẹo\b",
        "cụm ghép gượng 'phá/giải mẹo' → 'bóc trần mánh' / 'vô hiệu hóa' / 'đối phó'",
    ),
    (
        r"\bbị\s+(?:lừa|dụ|hạ|đánh|giết|bắt|chém|áp đảo|chiếm trọn)\s+bởi\b",
        "bị động dịch thô 'bị … bởi' → chuyển sang chủ động (ANTI_SLOP §2.2)",
    ),
    (
        r"\b(?:đóng góp vào|sở hữu một|có xu hướng|theo một nghĩa nào đó|nói một cách (?:dễ hiểu|ngắn gọn)|mang lại cảm giác|đưa ra (?:một )?(?:lời giải thích|sự lựa chọn)|thực hiện việc)\b",
        "cụm dịch thô/văn hành chính → rút gọn sang nhịp nói tự nhiên (ANTI_SLOP §2.2)",
    ),
    (
        r"\b(?:nếu như mà|cho dù là có|bởi vì lý do|cảm thấy được sự|tỏ ra một sự|chịu đựng sự|mang đến sự|tạo ra một sự)\b",
        "cụm rườm rà/ngượng → viết gọn theo nhịp nói tự nhiên (ANTI_SLOP §2.2)",
    ),
    (
        r"\blàm cho (?:tôi|cậu|anh|cô|em|mình) cảm thấy\b",
        "dài dòng 'làm cho … cảm thấy' → gọn thành 'khiến … thấy' (ANTI_SLOP §2.2)",
    ),
]

# Soft speaker-aware hints: technical/game-ish phrasing allowed for Subaru (otaku voice) or specific formal idioms
_RAW_NON_SUBARU_SLOP_RULES: list[tuple[str, str, str | None]] = [
    (
        r"\bcơ chế\b",
        "từ kỹ thuật 'cơ chế' ngoài lời thoại Subaru → cân nhắc 'cách hoạt động' / 'quy luật' / 'mánh' / 'trò'",
        None,
    ),
    (
        r"\bphá giải\b",
        "từ hơi cứng 'phá giải' ngoài lời thoại Subaru → cân nhắc 'hóa giải' / 'thoát khỏi' / 'gỡ'",
        None,
    ),
    (
        r"\bthiết lập\b",
        "từ kỹ thuật 'thiết lập' ngoài lời thoại Subaru → cân nhắc 'lập nên' / 'đặt ra'",
        r"khế ước được thiết lập",
    ),
    (
        r"\bvô hiệu hóa\b",
        "từ kỹ thuật 'vô hiệu hóa' ngoài lời thoại Subaru → cân nhắc 'dập tắt' / 'làm mất tác dụng' / 'khóa'",
        None,
    ),
]

# Precompiled rule tables for fast scanning across all 724 scenarios (~71k lines)
TERM_DRIFT_RULES: list[tuple[re.Pattern[str], str, str, re.Pattern[str] | None]] = [
    (re.compile(pat), pat, fix, re.compile(allow) if allow else None)
    for pat, fix, allow in _RAW_TERM_DRIFT_RULES
]
CASE_TERM_RULES: list[tuple[re.Pattern[str], str, str]] = [
    (re.compile(pat), pat, fix)
    for pat, fix in _RAW_CASE_TERM_RULES
]
AMBIGUOUS_TERM_HINTS: list[tuple[re.Pattern[str], str, str, re.Pattern[str] | None]] = [
    (re.compile(pat), pat, fix, re.compile(allow) if allow else None)
    for pat, fix, allow in _RAW_AMBIGUOUS_TERM_HINTS
]
TYPO_RULES: list[tuple[re.Pattern[str], str, str]] = [
    (re.compile(pat), pat, fix)
    for pat, fix in _RAW_TYPO_RULES
]
MODERN_SLANG_RULES: list[tuple[re.Pattern[str], str, str]] = [
    (re.compile(pat), pat, fix)
    for pat, fix in _RAW_MODERN_SLANG_RULES
]
SLOP_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(pat), label)
    for pat, label in _RAW_SLOP_RULES
]
NON_SUBARU_SLOP_RULES: list[tuple[re.Pattern[str], str, re.Pattern[str] | None]] = [
    (re.compile(pat), label, re.compile(allow) if allow else None)
    for pat, label, allow in _RAW_NON_SUBARU_SLOP_RULES
]

# Characters that are expected in JP text or UI HTML chrome, not necessarily in BMFont
IGNORE_GLYPH_CPS = {0x0009, 0x000A, 0x000D, 0x0020, 0x00A0, 0x200B, 0xFEFF}

# Pre-Choose-Me chapter prefixes where Beatrice still keeps Betty/ta — ngươi register
PRE_CHOOSE_ME_PREFIXES = ("ch001", "ch002", "ch003", "ch004", "ch005", "ch007")

def _mask_patterns(text: str, patterns: list[re.Pattern[str]]) -> str:
    out = text
    for pat in patterns:
        out = pat.sub(" ", out)
    return out


# Speaker / addressee pronoun & register rules (checked per scenario line)
_RE_CO_BE_BE_GAI = re.compile(r"\b(?:cô bé|bé gái)\b", re.IGNORECASE)
_RE_NAR_SUBARU_BAD = re.compile(r"\b(?:anh ta|anh ấy|hắn ta|hắn)\b", re.IGNORECASE)
_RE_NON_CHILD_JP = re.compile(r"エミリア|シオン|レム|ラム")
_RE_CHILD_JP = re.compile(r"ベアトリス|メィリィ|ペトラ|ミミ|プラム|幼い|子供|子ども|女の子")

# Adjacent callback / echo families (JP regex, VI regex, label)
CALLBACK_FAMILIES: list[tuple[re.Pattern[str], re.Pattern[str], str]] = [
    (
        re.compile(r"(?:兄弟|兄貴|兄|弟|姉|妹)"),
        re.compile(
            r"\b(?:anh em|chị em|huynh đệ|em trai|em gái|anh trai|chị gái|anh hai|chị hai|cậu em|cô em|anh chị|bà chị|ông anh|nee-sama|nii-cha|onee-chan)\b",
            re.IGNORECASE,
        ),
        "quan hệ anh/chị/em",
    ),
]
_RE_JP_REPEAT_ECHO = re.compile(r"([ァ-ヴー]{2})\1|([ぁ-ゖ]{2})\2")
_RE_JP_KATAKANA_WORD = re.compile(r"[ァ-ヴー]{3,}")
_IGNORE_KATAKANA_ECHO = {
    "スバル", "エミリア", "ベアトリス", "パック", "ロズワール", "レム", "ラム", "オットー",
    "ガーフィール", "フレデリカ", "ペトラ", "メィリィ", "クルシュ", "フェリス", "フェリックス",
    "ヴィルヘルム", "アナスタシア", "ユリウス", "リカード", "ミミ", "ヘータロー", "ティビー",
    "プリシラ", "フェルト", "ラインハルト", "ペテルギウス", "レグルス", "シリウス", "カペラ",
    "エキドナ", "シャウラ", "レイド", "リリアナ", "シオン", "ライラ", "アルコル", "ティセラ",
    "サテラ", "ダフネ", "ミネルヴァ", "テュフォン", "カーミラ", "セクメト", "パンドラ", "テレシア",
    "リューズ", "シュルト", "パトラッシュ", "メリオ", "クラーラ", "タルコ", "チュロ", "ゴドロフ",
    "ビター", "ゼルガ", "エドワウ", "マダラ", "ルグニカ", "カララギ", "ヴォラキア", "グステコ",
    "アーラム", "クエスト", "ストーリー", "ホント", "マジデ", "ーッ", "ーーー",
    "ワタシ", "アタシ", "アンタ", "ワシ", "オレ", "ボク", "キミ", "オマエ",
}
_VI_WORD_RE = re.compile(r"[a-zàáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]{3,}", re.IGNORECASE)
_VI_STOPWORDS = {
    "của", "không", "cũng", "thì", "nhưng", "được", "mình", "tôi", "cậu", "anh", "chị", "đây",
    "này", "rồi", "một", "những", "với", "cho", "đang", "như", "làm", "thế", "vậy", "sao", "nào",
    "khi", "nếu", "hay", "chỉ", "còn", "phải", "nhất", "quá", "lắm", "thật", "đến", "lại", "hết",
    "chưa", "vừa", "mới", "luôn", "đều", "đâu", "lên", "xuống", "trong", "ngoài", "trước", "sau",
    "nhau", "hơn", "kém", "rất", "hơi", "lúc", "nói", "xem", "nghĩ", "biết", "thấy", "điểm", "cái",
    "bạn", "người", "việc", "chuyện", "điều", "tình", "thôi", "đấy", "nhé", "nhỉ", "chứ", "nữa",
    "vào", "tới", "bằng", "tại", "bởi", "mọi", "cả", "hai", "bọn", "các", "nhà", "đúng", "lần",
}


def load_font_codepoints() -> set[int]:
    return set(collect_codepoints())


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def scan_text(
    text: str,
    rel: str,
    key: str,
    font_cps: set[int],
    warnings: list[str],
    hints: list[str],
    missing_glyphs: dict[str, set[str]],
    warn_cjk: bool = False,
    forbid_ascii_dots: bool = False,
    check_edge_ws: bool = False,
    speaker: str = "",
    check_non_subaru_slop: bool = True,
) -> None:
    low = text.lower()
    is_subaru = speaker.strip().lower() in _SUBARU_SPEAKER_NAMES
    for pat_re, pat_raw, fix, allow_re in TERM_DRIFT_RULES:
        target = allow_re.sub(" ", low) if allow_re else low
        if pat_re.search(target):
            warnings.append(f"[TERM] {rel}:{key} -> gặp '{pat_raw}' (chuẩn: {fix})")
    for pat_re, pat_raw, fix in CASE_TERM_RULES:
        if pat_re.search(text):
            warnings.append(f"[TERM] {rel}:{key} -> gặp '{pat_raw}' (chuẩn: {fix})")
    for pat_re, pat_raw, fix, allow_re in AMBIGUOUS_TERM_HINTS:
        target = allow_re.sub(" ", text) if allow_re else text
        if pat_re.search(target):
            hints.append(f"[TERM] {rel}:{key} -> gặp '{pat_raw}' ({fix})")
    for pat_re, pat_raw, fix in TYPO_RULES:
        if pat_re.search(low):
            warnings.append(f"[TYPO] {rel}:{key} -> '{pat_raw}' (gợi ý: {fix})")
    if not is_subaru:
        for pat_re, pat_raw, fix in MODERN_SLANG_RULES:
            if pat_re.search(low):
                warnings.append(f"[SLANG] {rel}:{key} -> '{pat_raw}' ({fix})")
    for pat_re, label in SLOP_RULES:
        if pat_re.search(low):
            hints.append(f"[SLOP] {rel}:{key} -> {label}")
    if check_non_subaru_slop and not is_subaru:
        for pat_re, label, allow_re in NON_SUBARU_SLOP_RULES:
            target = allow_re.sub(" ", low) if allow_re else low
            if pat_re.search(target):
                hints.append(f"[SLOP] {rel}:{key} -> {label}")
    if "\u2015" in text:
        warnings.append(f"[PUNCT] {rel}:{key} -> dùng U+2015 ('―'), hãy đổi sang U+2014 ('—')")
    if "—," in text:
        warnings.append(f"[PUNCT] {rel}:{key} -> dùng '—,' (calque '――、' Nhật), hãy đổi thành '—' hoặc dấu phẩy (ANTI_SLOP §2.2)")
    if "…—" in text:
        warnings.append(f"[PUNCT] {rel}:{key} -> dùng '…—' (ghép hai dấu ngắt kiểu Nhật), hãy chọn '…' hoặc '—' (ANTI_SLOP §2.2)")
    if forbid_ascii_dots and "..." in text:
        warnings.append(f"[PUNCT] {rel}:{key} -> dùng '...' (ASCII), hãy đổi sang '…' (U+2026) theo ANTI_SLOP §2.6")
    if check_edge_ws and text != text.strip():
        warnings.append(f"[SPACE] {rel}:{key} -> thừa khoảng trắng đầu/cuối chuỗi")
    if warn_cjk and CJK_RE.search(text):
        sample = "".join(dict.fromkeys(CJK_RE.findall(text)))[:8]
        warnings.append(f"[CJK] {rel}:{key} -> còn sót ký tự Nhật/CJK: '{sample}'")
    for ch in text:
        cp = ord(ch)
        if cp in IGNORE_GLYPH_CPS or CJK_RE.match(ch):
            continue
        if cp not in font_cps:
            missing_glyphs.setdefault(ch, set()).add(rel)


def _extract_js_object_block(source: str, anchor_re: str) -> str | None:
    m = re.search(anchor_re, source, re.DOTALL)
    if not m:
        return None
    start = m.end() - 1  # points to opening '{'
    depth = 0
    in_str: str | None = None
    escaped = False
    for idx in range(start, len(source)):
        ch = source[idx]
        if in_str:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == in_str:
                in_str = None
            continue
        if ch in ("'", '"', "`"):
            in_str = ch
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return source[start + 1 : idx]
    return None


def _parse_js_string_map(block: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for m in JS_STRING_ENTRY_RE.finditer(block):
        key = m.group(1) or m.group(2)
        if m.group(3) is not None:
            val = m.group(3).replace("\\'", "'").replace("\\\\", "\\")
        else:
            val = m.group(4).replace('\\"', '"').replace("\\\\", "\\")
        out[key] = val
    return out


def check_ui(
    font_cps: set[int],
    errors: list[str],
    warnings: list[str],
    hints: list[str],
    missing_glyphs: dict[str, set[str]],
) -> None:
    vi_path = VI_DIR / "ui.json"
    en_path = EN_DIR / "ui.json"
    if not vi_path.is_file():
        errors.append("[MISSING] content/i18n/vi/ui.json không tồn tại")
        return
    vi = load_json(vi_path)
    en = load_json(en_path)
    missing_keys = set(en) - set(vi)
    extra_keys = set(vi) - set(en)
    if missing_keys:
        errors.append(f"[UI] Thiếu {len(missing_keys)} khóa: {sorted(missing_keys)[:10]}")
    if extra_keys:
        errors.append(f"[UI] Thừa {len(extra_keys)} khóa: {sorted(extra_keys)[:10]}")
    for k, v in vi.items():
        if k in en:
            p_en = sorted(PLACEHOLDER_RE.findall(str(en[k])))
            p_vi = sorted(PLACEHOLDER_RE.findall(str(v)))
            if p_en != p_vi:
                errors.append(f"[UI] Lệch placeholder tại '{k}': en={p_en} vi={p_vi}")
        scan_text(
            str(v),
            "vi/ui.json",
            k,
            font_cps,
            warnings,
            hints,
            missing_glyphs,
            warn_cjk=True,
            forbid_ascii_dots=True,
            check_non_subaru_slop=False,
        )
    check_builtin_fallbacks(vi, errors)
    print(f"ui.json: {len(vi)}/{len(en)} khóa")


def check_builtin_fallbacks(vi_ui: dict, errors: list[str], i18n_js_path: Path = I18N_JS) -> None:
    if not i18n_js_path.is_file():
        return
    js = i18n_js_path.read_text(encoding="utf-8")
    fb_block = _extract_js_object_block(js, r"BUILTIN_FALLBACKS\s*=\s*\{")
    if fb_block is None:
        errors.append("[FALLBACK] Không tìm thấy khối BUILTIN_FALLBACKS trong viewer/src/i18n.js")
        return
    vi_block = _extract_js_object_block(fb_block, r"\bvi\s*:\s*\{")
    if vi_block is None:
        errors.append("[FALLBACK] Không tìm thấy khối BUILTIN_FALLBACKS.vi trong viewer/src/i18n.js")
        return
    vi_map = _parse_js_string_map(vi_block)
    if not vi_map:
        errors.append("[FALLBACK] Không parse được khóa nào trong BUILTIN_FALLBACKS.vi")
        return

    en_block = _extract_js_object_block(fb_block, r"\ben\s*:\s*\{")
    if en_block is not None:
        en_map = _parse_js_string_map(en_block)
        missing_fb = sorted(set(en_map) - set(vi_map))
        extra_fb = sorted(set(vi_map) - set(en_map))
        if missing_fb:
            errors.append(f"[FALLBACK] BUILTIN_FALLBACKS.vi thiếu {len(missing_fb)} khóa so với .en: {missing_fb[:10]}")
        if extra_fb:
            errors.append(f"[FALLBACK] BUILTIN_FALLBACKS.vi thừa {len(extra_fb)} khóa so với .en: {extra_fb[:10]}")

    for key, fb_val in vi_map.items():
        if key not in vi_ui:
            errors.append(f"[FALLBACK] Khóa '{key}' có trong BUILTIN_FALLBACKS.vi nhưng thiếu ở vi/ui.json")
        elif str(vi_ui[key]) != fb_val:
            errors.append(f"[FALLBACK] Lệch '{key}': ui.json={vi_ui[key]!r} vs i18n.js={fb_val!r}")


def check_data(
    font_cps: set[int],
    errors: list[str],
    warnings: list[str],
    hints: list[str],
    missing_glyphs: dict[str, set[str]],
) -> None:
    vi_path = VI_DIR / "data.json"
    if not vi_path.is_file():
        print("data.json: chưa có (bỏ qua)")
        return
    vi = load_json(vi_path)
    en = load_json(EN_DIR / "data.json")
    for sec in ("speakers", "strings"):
        vi_sec = vi.get(sec, {})
        en_sec = en.get(sec, {})
        if not isinstance(vi_sec, dict):
            errors.append(f"[DATA] '{sec}' không phải object")
            continue
        en_sec_clean = (
            {k: v for k, v in en_sec.items() if not is_junk_string_key(k)}
            if sec == "strings"
            else en_sec
        )
        extra = set(vi_sec) - set(en_sec_clean)
        if extra:
            warnings.append(f"[DATA] '{sec}' có {len(extra)} khóa thừa ngoài en/data.json (hoặc khóa rác)")
        if sec == "speakers":
            missing = set(en_sec_clean) - set(vi_sec)
            if missing:
                warnings.append(f"[DATA] 'speakers' thiếu {len(missing)} khóa (vd: {sorted(missing)[:5]})")
        for k, v in vi_sec.items():
            if not isinstance(v, str) or not v.strip():
                errors.append(f"[DATA] {sec}['{k[:24]}'] rỗng hoặc không phải chuỗi")
                continue
            if k in en_sec_clean:
                p_en = sorted(PLACEHOLDER_RE.findall(str(en_sec_clean[k])))
                p_vi = sorted(PLACEHOLDER_RE.findall(v))
                if p_en != p_vi:
                    errors.append(f"[DATA] Lệch placeholder tại {sec}['{k}']: en={p_en} vi={p_vi}")
            scan_text(
                v,
                f"vi/data.json:{sec}",
                k[:24],
                font_cps,
                warnings,
                hints,
                missing_glyphs,
                warn_cjk=True,
                forbid_ascii_dots=True,
                check_edge_ws=(sec == "speakers"),
                check_non_subaru_slop=False,
            )
        pct = (100.0 * len(set(vi_sec) & set(en_sec_clean)) / len(en_sec_clean)) if en_sec_clean else 100.0
        print(f"data.json[{sec}]: {len(vi_sec)}/{len(en_sec_clean)} ({pct:.1f}%)")


def check_speaker_pronouns(
    fname: str,
    sid: str,
    jp_c: str,
    jp_t: str,
    vi_t: str,
    warnings: list[str],
    hints: list[str],
    prev_speakers: list[str] | None = None,
    next_speakers: list[str] | None = None,
) -> None:
    rel = f"vi/scenario/{fname}"
    prefix = fname.split("_", 1)[0]
    spk = resolve_pronoun_speaker(jp_c, fname)
    disabled: set[str] = set()
    for ov in get_active_if_overrides(fname):
        disabled.update(ov.get("disable_rules", []))

    masked_self = _mask_patterns(vi_t, PRONOUN_RULES.get("_mask_self_re", []))
    masked_addr = _mask_patterns(vi_t, PRONOUN_RULES.get("_mask_addr_re", []))

    # 1. Data-driven self-pronoun rules
    if spk and spk in PRONOUN_RULES.get("characters", {}):
        char_info = PRONOUN_RULES["characters"][spk]
        for rule in char_info.get("avoid_self", []):
            if rule.get("id") and rule["id"] in disabled:
                continue
            prefixes = rule.get("prefixes")
            if prefixes and prefix not in prefixes:
                continue
            if rule["_re"].search(masked_self):
                bucket = warnings if rule.get("severity") == "warning" else hints
                bucket.append(f"[PRONOUN] {rel}:{sid}.t -> {rule['msg']}")

    # 2. Infer likely 1-on-1 addressee from neighboring speakers (excluding self & empty)
    inferred_addrs: set[str] = set()
    neighbors: list[str] = []
    if prev_speakers:
        neighbors.extend(prev_speakers)
    if next_speakers:
        neighbors.extend(next_speakers)
    resolved_neighbors = {
        resolve_pronoun_speaker(s, fname)
        for s in neighbors
        if s and resolve_pronoun_speaker(s, fname) and resolve_pronoun_speaker(s, fname) != spk
    }
    if len(resolved_neighbors) == 1:
        inferred_addrs = resolved_neighbors

    # 3. Data-driven speaker -> addressee pair rules
    for pair in PRONOUN_RULES.get("pairs", []):
        if pair.get("speaker") != spk:
            continue
        if pair.get("id") and pair["id"] in disabled:
            continue
        addr = pair.get("addressee", "*")
        mode = pair.get("mode", "always")

        direct_hit = False
        if "direct_jp_or_vi" in pair and pair["_direct_both_re"].search(jp_t + "\n" + vi_t):
            direct_hit = True
        elif "direct_jp" in pair and pair["direct_jp"] in jp_t:
            direct_hit = True
        elif addr != "*" and addr in PRONOUN_RULES.get("characters", {}):
            addr_label = PRONOUN_RULES["characters"][addr].get("label", "")
            if addr_label and re.search(rf"\b{re.escape(addr_label)}\b", vi_t, re.IGNORECASE):
                direct_hit = True

        if mode == "direct" and not direct_hit:
            continue
        if mode == "window_or_direct" and not (direct_hit or addr in inferred_addrs):
            continue

        if "require_vi_literal" in pair and pair["require_vi_literal"] not in vi_t:
            continue

        triggered = False
        if "_req_pair_re" in pair:
            if all(r.search(vi_t) for r in pair["_req_pair_re"]):
                triggered = True
        elif "_avoid_lit_re" in pair:
            if pair["_avoid_lit_re"].search(vi_t):
                triggered = True
        elif "_miss_lit_re" in pair and "_avoid_addr_re" in pair:
            if not pair["_miss_lit_re"].search(vi_t) and pair["_avoid_addr_re"].search(masked_addr):
                triggered = True
        elif "_miss_lit_re" in pair:
            if not pair["_miss_lit_re"].search(vi_t):
                triggered = True
        elif "_avoid_addr_re" in pair:
            if pair["_avoid_addr_re"].search(masked_addr):
                triggered = True

        if triggered:
            bucket = warnings if (pair.get("severity") == "warning" and (direct_hit or mode == "always")) else hints
            bucket.append(f"[PRONOUN] {rel}:{sid}.t -> {pair['msg']}")

    # 4. Child vs teen/adult female convention ('cô bé' vs 'cô gái')
    if _RE_CO_BE_BE_GAI.search(vi_t) and _RE_NON_CHILD_JP.search(jp_t) and not _RE_CHILD_JP.search(jp_t):
        hints.append(
            f"[PRONOUN] {rel}:{sid}.t -> gặp 'cô bé'/'bé gái' cạnh nhân vật lớn (quy ước: dùng 'cô gái' trừ Beatrice/Meili/trẻ nhỏ)"
        )

    # 5. Narration rule: always call Subaru 'cậu' in third-person narrator lines
    if not jp_c and "Subaru" in vi_t and _RE_NAR_SUBARU_BAD.search(vi_t):
        warnings.append(
            f"[NAR] {rel}:{sid}.t -> ngôi kể gọi Subaru nên dùng 'cậu' (tránh 'anh ta'/'anh ấy'/'hắn')"
        )


def check_phrase_tics(fname: str, vi_texts: list[str], hints: list[str]) -> None:
    """Flag overused filler phrase tics across unique lines of a single scenario file."""
    total, stats = analyze_phrase_tics(vi_texts)
    rel = f"vi/scenario/{fname}"
    for item in stats:
        if item["flagged"]:
            hints.append(
                f"[TIC] {rel} -> lặp '{item['phrase']}' {item['count']} lần/{total} dòng duy nhất "
                f"({item['ratio'] * 100:.1f}% — xem bảng xoay vòng ANTI_SLOP §2.3)"
            )


def _jp_echo_tokens(jp_t: str) -> set[str]:
    clean = jp_t.replace("\n", "")
    tokens: set[str] = set()
    for m in _RE_JP_REPEAT_ECHO.finditer(clean):
        tok = m.group(0)
        if tok not in _IGNORE_KATAKANA_ECHO and len(set(tok)) > 1:
            tokens.add(tok)
    for m in _RE_JP_KATAKANA_WORD.finditer(clean):
        tok = m.group(0)
        if tok not in _IGNORE_KATAKANA_ECHO and len(set(tok)) > 1:
            tokens.add(tok)
    return tokens


def _vi_content_words(vi_t: str) -> set[str]:
    return {w.lower() for w in _VI_WORD_RE.findall(vi_t) if w.lower() not in _VI_STOPWORDS}


def check_adjacent_callbacks(
    fname: str,
    ordered_rows: list[tuple[str, str, str]],
    hints: list[str],
) -> None:
    """Flag potential broken wordplay/callbacks across adjacent (line k, line k+1) pairs."""
    rel = f"vi/scenario/{fname}"
    for idx in range(len(ordered_rows) - 1):
        sid1, jp1, vi1 = ordered_rows[idx]
        sid2, jp2, vi2 = ordered_rows[idx + 1]
        if not jp1 or not jp2 or not vi1 or not vi2:
            continue

        # 1. Kinship / callback family alignment (e.g. #77 兄弟 -> chiến hữu vs #78 弟 -> em trai)
        for jp_re, vi_re, label in CALLBACK_FAMILIES:
            m1, m2 = jp_re.search(jp1), jp_re.search(jp2)
            if m1 and m2:
                has1, has2 = bool(vi_re.search(vi1)), bool(vi_re.search(vi2))
                if has1 != has2:
                    hints.append(
                        f"[CONTINUITY] {rel}:#{sid1}→#{sid2} -> cặp {label} JP ('{m1.group(0)}'→'{m2.group(0)}') nhưng VI lệch/đứt mạch"
                    )

        # 2. Repeated distinctive JP echo token (e.g. バキバキ / ギュンギュン / リンガ)
        shared_jp = _jp_echo_tokens(jp1) & _jp_echo_tokens(jp2)
        if shared_jp:
            shared_vi = _vi_content_words(vi1) & _vi_content_words(vi2)
            if not shared_vi:
                tok_sample = ", ".join(sorted(shared_jp)[:2])
                hints.append(
                    f"[CONTINUITY] {rel}:#{sid1}→#{sid2} -> JP lặp từ ({tok_sample}) nhưng VI không chia sẻ từ nối"
                )


JP_CORE_RE = re.compile(r"[\u3040-\u30ff\u3400-\u9fffA-Za-z0-9]")
OVER_TRANS_MIN_JP = 8
OVER_TRANS_MIN_VI = 55
OVER_TRANS_MAX_RATIO = 4.7


def check_length_ratio(
    rel: str,
    key: str,
    jp_text: str,
    vi_text: str,
    hints: list[str],
) -> None:
    """Soft advisory check for suspiciously bloated/over-translated lines vs Japanese source."""
    jp_len = len(JP_CORE_RE.findall(jp_text))
    vi_len = len(vi_text.strip())
    if jp_len >= OVER_TRANS_MIN_JP and vi_len >= OVER_TRANS_MIN_VI:
        ratio = vi_len / jp_len
        if ratio > OVER_TRANS_MAX_RATIO:
            hints.append(
                f"[LEN] {rel}:{key} -> dài bất thường so với JP ({vi_len} ký tự VI / {jp_len} ký tự JP, {ratio:.1f}x — kiểm tra xem có dịch thừa/thêm ý không)"
            )


def check_duplicate_branches(
    fname: str,
    jp_map: dict[str, dict],
    vi: dict,
    warnings: list[str],
) -> None:
    """Flag duplicated branch quote texts inside the same scenario that diverge in Vietnamese."""
    rel = f"vi/scenario/{fname}"
    seen: dict[tuple[str, int, str], tuple[str, str]] = {}
    for sid, ov in vi.items():
        if not isinstance(ov, dict) or "b" not in ov or not isinstance(ov["b"], list):
            continue
        jp_item = jp_map.get(sid)
        if not jp_item:
            continue
        jp_t = (jp_item.get("msg_text") or "").replace("\n", "").strip()
        jp_bl = jp_item.get("branch_list") or []
        for i, pair in enumerate(ov["b"]):
            if not isinstance(pair, list) or len(pair) != 2 or not isinstance(pair[1], str):
                continue
            if i >= len(jp_bl):
                continue
            jp_q = (jp_bl[i].get("msg_quote") or "").replace("\n", "").strip()
            if not jp_q:
                continue
            key = (jp_t, i, jp_q)
            vi_q = pair[1].strip()
            if key in seen:
                prev_sid, prev_vi = seen[key]
                if prev_vi != vi_q:
                    warnings.append(
                        f"[CONSISTENCY] {rel}:#{prev_sid}.b[{i}][1] != #{sid}.b[{i}][1] (cùng nguồn JP): {prev_vi!r} vs {vi_q!r}"
                    )
            else:
                seen[key] = (sid, vi_q)


def check_scenarios(
    ja_scenario_dir: Path,
    font_cps: set[int],
    errors: list[str],
    warnings: list[str],
    hints: list[str],
    missing_glyphs: dict[str, set[str]],
    max_choice_len: int,
    vi_dir: Path | None = None,
    en_dir: Path | None = None,
    vi_speakers: dict[str, str] | None = None,
) -> None:
    vi_dir = vi_dir or (VI_DIR / "scenario")
    en_dir = en_dir or (EN_DIR / "scenario")
    if not vi_dir.is_dir():
        print("scenario/: chưa có (bỏ qua)")
        return
    en_files = {p.name for p in en_dir.glob("*.json")}
    vi_files = sorted(vi_dir.glob("*.json"))
    if vi_speakers is None:
        vi_speakers = {}
        if (VI_DIR / "data.json").is_file():
            vi_speakers = load_json(VI_DIR / "data.json").get("speakers", {}) or {}

    has_ja_dir = ja_scenario_dir.is_dir()
    if vi_files and not has_ja_dir:
        warnings.append(
            f"[SCENARIO] Không tìm thấy thư mục kịch bản Nhật gốc ({ja_scenario_dir}) — bỏ qua đối chiếu bản Nhật"
        )

    total_lines = 0
    for p in vi_files:
        if p.name not in en_files:
            warnings.append(f"[SCENARIO] File ngoài danh sách playable (en/): {p.name}")
            continue
        vi = load_json(p)
        en = load_json(en_dir / p.name)
        jp_map: dict[str, dict] = {}
        jp_path = ja_scenario_dir / p.name
        if jp_path.is_file():
            for item in load_json(jp_path):
                if isinstance(item, dict) and "scenario_id" in item:
                    jp_map[str(item["scenario_id"])] = item
        elif has_ja_dir:
            warnings.append(f"[SCENARIO] Không tìm thấy bản Nhật gốc cho {p.name} trong {ja_scenario_dir}")

        rel = f"vi/scenario/{p.name}"
        missing_ids = set(en) - set(vi)
        extra_ids = set(vi) - set(en)
        if missing_ids:
            warnings.append(f"[SCENARIO] {p.name}: thiếu {len(missing_ids)} dòng (vd: {sorted(missing_ids)[:5]})")
        if extra_ids:
            errors.append(f"[SCENARIO] {p.name}: thừa {len(extra_ids)} ID lạ (vd: {sorted(extra_ids)[:5]})")

        ordered_rows: list[tuple[str, str, str]] = []
        tic_texts: list[str] = []
        vi_sids = list(vi.keys())
        sid_speakers = {
            s: ((jp_map[s].get("msg_character") or "").strip() if s in jp_map else "")
            for s in vi_sids
        }
        for idx_sid, (sid, ov) in enumerate(vi.items()):
            total_lines += 1
            if not isinstance(ov, dict):
                errors.append(f"[SCENARIO] {p.name}:{sid} không phải object")
                continue
            if jp_map and sid not in jp_map:
                errors.append(f"[SCENARIO] {p.name}:{sid} không tồn tại trong kịch bản Nhật gốc")
            if jp_map and sid in jp_map:
                jp_item = jp_map[sid]
                jp_t = jp_item.get("msg_text") or ""
                jp_c = (jp_item.get("msg_character") or "").strip()
                jp_bl = jp_item.get("branch_list") or []
                jp_has_b = any((b.get("msg_quote_subject") or b.get("msg_quote")) for b in jp_bl)
                if jp_t.strip():
                    if "t" not in ov or not isinstance(ov["t"], str) or not ov["t"].strip():
                        errors.append(f"[SCENARIO] {p.name}:{sid} thiếu hoặc rỗng trường 't' (bản Nhật có thoại)")
                if jp_c and "c" not in ov:
                    warnings.append(f"[SCENARIO] {p.name}:{sid} thiếu trường 'c' (JP: '{jp_c}')")
                if jp_has_b and "b" not in ov:
                    errors.append(f"[SCENARIO] {p.name}:{sid} thiếu trường 'b' (bản Nhật có {len(jp_bl)} nhánh lựa chọn)")
                if jp_c and "c" in ov and isinstance(ov["c"], str):
                    if not ov["c"].strip():
                        errors.append(f"[SCENARIO] {p.name}:{sid} trường 'c' bị rỗng")
                    elif jp_c in vi_speakers and ov["c"] != vi_speakers[jp_c]:
                        warnings.append(f"[SPEAKER] {rel}:{sid}.c='{ov['c']}' khác data.json['{jp_c}']='{vi_speakers[jp_c]}'")
                    elif jp_c in SPECIAL_SPEAKERS and ov["c"] != SPECIAL_SPEAKERS[jp_c]:
                        warnings.append(
                            f"[SPEAKER] {rel}:{sid}.c='{ov['c']}' khác quy ước '{SPECIAL_SPEAKERS[jp_c]}' cho '{jp_c}'"
                        )
            elif sid in en:
                if "t" in en[sid] and ("t" not in ov or not isinstance(ov.get("t"), str) or not ov["t"].strip()):
                    errors.append(f"[SCENARIO] {p.name}:{sid} thiếu hoặc rỗng trường 't'")
                if "c" in en[sid] and "c" not in ov:
                    warnings.append(f"[SCENARIO] {p.name}:{sid} thiếu trường 'c'")
                if "b" in en[sid] and "b" not in ov:
                    errors.append(f"[SCENARIO] {p.name}:{sid} thiếu trường 'b'")

            if "t" in ov:
                if not isinstance(ov["t"], str):
                    errors.append(f"[SCENARIO] {p.name}:{sid} trường 't' phải là chuỗi (gặp {type(ov['t']).__name__})")
                else:
                    txt = ov["t"]
                    if jp_map and sid in jp_map:
                        p_src = sorted(PLACEHOLDER_RE.findall(jp_map[sid].get("msg_text") or ""))
                        p_vi = sorted(PLACEHOLDER_RE.findall(txt))
                        if p_src != p_vi:
                            errors.append(f"[SCENARIO] {p.name}:{sid}.t lệch placeholder: jp={p_src} vi={p_vi}")
                    elif sid in en and isinstance(en[sid].get("t"), str):
                        p_src = sorted(PLACEHOLDER_RE.findall(en[sid]["t"]))
                        p_vi = sorted(PLACEHOLDER_RE.findall(txt))
                        if p_src != p_vi:
                            errors.append(f"[SCENARIO] {p.name}:{sid}.t lệch placeholder: en={p_src} vi={p_vi}")
                    if MID_SENTENCE_NL_RE.search(txt):
                        warnings.append(
                            f"[FMT] {rel}:{sid}.t -> còn '\\n' ngắt dòng giữa câu kiểu Nhật (xem ANTI_SLOP §2.6)"
                        )
                    elif "\n" in txt:
                        hints.append(
                            f"[FMT] {rel}:{sid}.t -> chứa '\\n' (kiểm tra có phải tách đoạn chủ đích không)"
                        )
                    jp_item_cur = jp_map.get(sid) if jp_map else None
                    jp_c_cur = (jp_item_cur.get("msg_character") or "").strip() if jp_item_cur else ""
                    vi_c_cur = ov.get("c", "") if isinstance(ov.get("c"), str) else ""
                    scan_text(
                        txt,
                        rel,
                        f"{sid}.t",
                        font_cps,
                        warnings,
                        hints,
                        missing_glyphs,
                        warn_cjk=True,
                        forbid_ascii_dots=True,
                        check_edge_ws=True,
                        speaker=jp_c_cur or vi_c_cur,
                    )
                    tic_texts.append(txt)
                    if jp_item_cur is not None:
                        jp_t_cur = jp_item_cur.get("msg_text") or ""
                        prev_spks = [sid_speakers[s] for s in vi_sids[max(0, idx_sid - 2):idx_sid] if sid_speakers.get(s)]
                        next_spks = [sid_speakers[s] for s in vi_sids[idx_sid + 1:idx_sid + 3] if sid_speakers.get(s)]
                        check_speaker_pronouns(
                            p.name, sid, jp_c_cur, jp_t_cur, txt, warnings, hints,
                            prev_speakers=prev_spks, next_speakers=next_spks,
                        )
                        check_length_ratio(rel, f"{sid}.t", jp_t_cur, txt, hints)
                        ordered_rows.append((sid, jp_t_cur.replace("\n", ""), txt))
            if "c" in ov:
                if not isinstance(ov["c"], str):
                    errors.append(f"[SCENARIO] {p.name}:{sid} trường 'c' phải là chuỗi (gặp {type(ov['c']).__name__})")
                else:
                    scan_text(
                        ov["c"],
                        rel,
                        f"{sid}.c",
                        font_cps,
                        warnings,
                        hints,
                        missing_glyphs,
                        warn_cjk=True,
                        check_edge_ws=True,
                    )
            if "b" in ov:
                if not isinstance(ov["b"], list):
                    errors.append(f"[SCENARIO] {p.name}:{sid} trường 'b' phải là mảng")
                else:
                    jp_bl = (jp_map[sid].get("branch_list") or []) if (jp_map and sid in jp_map) else []
                    if jp_bl:
                        if len(ov["b"]) != len(jp_bl):
                            errors.append(
                                f"[SCENARIO] {p.name}:{sid} lệch số nhánh b so với bản Nhật ({len(ov['b'])} vs {len(jp_bl)})"
                            )
                    elif sid in en and "b" in en[sid] and len(ov["b"]) != len(en[sid]["b"]):
                        errors.append(f"[SCENARIO] {p.name}:{sid} lệch số nhánh b ({len(ov['b'])} vs {len(en[sid]['b'])})")
                    for i, pair in enumerate(ov["b"]):
                        if not isinstance(pair, list) or len(pair) != 2:
                            errors.append(f"[SCENARIO] {p.name}:{sid}.b[{i}] phải là cặp [nhãn, lời thoại]")
                            continue
                        if not isinstance(pair[0], str) or not isinstance(pair[1], str):
                            errors.append(f"[SCENARIO] {p.name}:{sid}.b[{i}] phần tử phải là chuỗi")
                            continue
                        if jp_bl and i < len(jp_bl):
                            if (jp_bl[i].get("msg_quote_subject") or "").strip() and not pair[0].strip():
                                errors.append(f"[SCENARIO] {p.name}:{sid}.b[{i}][0] nhãn lựa chọn bị rỗng")
                            if (jp_bl[i].get("msg_quote") or "").strip() and not pair[1].strip():
                                errors.append(f"[SCENARIO] {p.name}:{sid}.b[{i}][1] thoại lựa chọn bị rỗng")
                        subj = pair[0]
                        if len(subj) > max_choice_len:
                            warnings.append(
                                f"[LEN] {rel}:{sid}.b[{i}][0] dài {len(subj)} ký tự (> {max_choice_len}): '{subj}'"
                            )
                        for j, txt in enumerate(pair):
                            if jp_bl and i < len(jp_bl):
                                src_field = "msg_quote_subject" if j == 0 else "msg_quote"
                                p_src = sorted(PLACEHOLDER_RE.findall(jp_bl[i].get(src_field) or ""))
                                p_vi = sorted(PLACEHOLDER_RE.findall(txt))
                                if p_src != p_vi:
                                    errors.append(
                                        f"[SCENARIO] {p.name}:{sid}.b[{i}][{j}] lệch placeholder: jp={p_src} vi={p_vi}"
                                    )
                            elif sid in en and "b" in en[sid] and i < len(en[sid]["b"]) and j < len(en[sid]["b"][i]):
                                p_src = sorted(PLACEHOLDER_RE.findall(str(en[sid]["b"][i][j])))
                                p_vi = sorted(PLACEHOLDER_RE.findall(txt))
                                if p_src != p_vi:
                                    errors.append(
                                        f"[SCENARIO] {p.name}:{sid}.b[{i}][{j}] lệch placeholder: en={p_src} vi={p_vi}"
                                    )
                            scan_text(
                                txt,
                                rel,
                                f"{sid}.b[{i}][{j}]",
                                font_cps,
                                warnings,
                                hints,
                                missing_glyphs,
                                warn_cjk=True,
                                forbid_ascii_dots=True,
                                check_edge_ws=True,
                                speaker="Subaru",
                            )
                            if j == 1:
                                tic_texts.append(txt)
                            if j == 1 and jp_bl and i < len(jp_bl):
                                check_length_ratio(
                                    rel,
                                    f"{sid}.b[{i}][1]",
                                    jp_bl[i].get("msg_quote") or "",
                                    txt,
                                    hints,
                                )

        check_phrase_tics(p.name, tic_texts, hints)
        if jp_map:
            check_adjacent_callbacks(p.name, ordered_rows, hints)
            check_duplicate_branches(p.name, jp_map, vi, warnings)

    print(f"scenario/: {len(vi_files)}/{len(en_files)} file ({total_lines} dòng)")


def expected_vi_manifest(en_chapters: dict) -> dict[str, list[int]]:
    en_files = sorted(p.name for p in (EN_DIR / "scenario").glob("*.json"))
    vi_dir = VI_DIR / "scenario"
    vi_files = {p.name for p in vi_dir.glob("*.json")} if vi_dir.is_dir() else set()
    result: dict[str, list[int]] = {}
    for cid in en_chapters:
        prefix = f"ch{int(cid):03d}_"
        ch_en = [f for f in en_files if f.startswith(prefix)]
        ch_vi = [f for f in ch_en if f in vi_files]
        result[cid] = [len(ch_vi), len(ch_en)]
    return result


def check_manifest_sync(warnings: list[str]) -> None:
    if not MANIFEST.is_file():
        return
    manifest = load_json(MANIFEST)
    en_chapters = manifest.get("en", {})
    vi_manifest = manifest.get("vi")
    if not isinstance(vi_manifest, dict):
        warnings.append("[MANIFEST] Thiếu mục 'vi' trong content/i18n/manifest.json (chạy --update-manifest)")
        return
    expected = expected_vi_manifest(en_chapters)
    if vi_manifest != expected:
        mismatches = [f"ch{cid}: {vi_manifest.get(cid)} != {val}" for cid, val in expected.items() if vi_manifest.get(cid) != val]
        extras = sorted(set(vi_manifest) - set(expected))
        if extras:
            mismatches.append(f"khóa thừa: {extras[:5]}")
        warnings.append(
            f"[MANIFEST] content/i18n/manifest.json['vi'] lệch tiến độ thực tế ({', '.join(mismatches[:5])}) — chạy --update-manifest"
        )


def check_movie_subtitles(
    font_cps: set[int],
    warnings: list[str],
    hints: list[str],
    missing_glyphs: dict[str, set[str]],
) -> None:
    sub_path = I18N_DIR / "movie_subtitles.json"
    if not sub_path.is_file():
        return
    data = load_json(sub_path)
    total = 0
    done = 0
    for movie, cues in data.items():
        for i, cue in enumerate(cues):
            total += 1
            if "vi" in cue and cue["vi"]:
                done += 1
                scan_text(
                    str(cue["vi"]),
                    "movie_subtitles.json",
                    f"{movie}[{i}]",
                    font_cps,
                    warnings,
                    hints,
                    missing_glyphs,
                    warn_cjk=True,
                    forbid_ascii_dots=True,
                    check_non_subaru_slop=False,
                )
            else:
                warnings.append(f"[SUB] movie_subtitles.json:{movie}[{i}] thiếu trường 'vi'")
    print(f"movie_subtitles.json: {done}/{total} dòng có 'vi'")


def update_manifest() -> int:
    if not MANIFEST.is_file():
        print(f"Không tìm thấy {MANIFEST}", file=sys.stderr)
        return 1
    manifest = load_json(MANIFEST)
    vi_manifest = expected_vi_manifest(manifest.get("en", {}))
    total_done = sum(v[0] for v in vi_manifest.values())
    total_all = sum(v[1] for v in vi_manifest.values())

    manifest["vi"] = vi_manifest
    with MANIFEST.open("w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    print(f"Đã cập nhật manifest.json['vi']: {total_done}/{total_all} file across {len(vi_manifest)} chương.")
    return 0


def filter_context(scenario_name: str, ja_scenario_dir: Path) -> int:
    vi_speakers: dict[str, str] = {}
    if (VI_DIR / "data.json").is_file():
        vi_speakers = load_json(VI_DIR / "data.json").get("speakers", {}) or {}
    try:
        bundle = load_scenario_bundle(scenario_name, ja_scenario_dir, vi_speakers, with_en=False, require_ja=False)
    except FileNotFoundError as exc:
        print(str(exc), file=sys.stderr)
        return 1

    print(f"=== Context cho {bundle['file']} ({bundle['line_count']} dòng playable) ===")
    print(f"Mốc cốt truyện: {bundle['chapter_note']}")
    print("Nhân vật xuất hiện (JA gốc):")
    for name, count in bundle["speakers"].items():
        mapped = vi_speakers.get(name) or SPECIAL_SPEAKERS.get(name)
        hint = f" → {mapped}" if mapped else ""
        print(f"  - {name}{hint}: {count} dòng")

    term_lines = bundle["glossary_terms"]
    if term_lines:
        print(f"\nThuật ngữ xuất hiện trong cảnh ({len(term_lines)} mục):")
        for ln in term_lines:
            print(f"  - {ln}")

    char_lines = bundle["glossary_characters"]
    print(f"\nHồ sơ & xưng hô trích từ GLOSSARY.md ({len(char_lines)} dòng):")
    for ln in char_lines:
        print(ln)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Kiểm tra chất lượng bản dịch tiếng Việt ReCollectioN.")
    parser.add_argument("--strict", action="store_true", help="Coi cảnh báo cứng là lỗi (exit 1).")
    parser.add_argument("--strict-hints", action="store_true", help="Dùng kèm --strict: coi cả gợi ý mềm [SLOP]/[FMT] là lỗi.")
    parser.add_argument("--filter", metavar="SCENARIO", help="Trích nhân vật (JA gốc), thuật ngữ trong cảnh, mốc truyện và mục GLOSSARY.md.")
    parser.add_argument("--max-choice-len", type=int, default=36, help="Độ dài tối đa nhãn lựa chọn b[i][0] trước khi cảnh báo (mặc định: 36).")
    parser.add_argument("--update-manifest", action="store_true", help="Cập nhật tiến độ 'vi' trong content/i18n/manifest.json.")
    parser.add_argument("--base", metavar="DIR", help="Đường dẫn thư mục dữ liệu gốc (mặc định: RECOLLECTION_BASE / .recollection-base.txt / viewer/public).")
    args = parser.parse_args()

    ja_scenario_dir = resolve_ja_scenario_dir(args.base)

    if args.update_manifest:
        return update_manifest()
    if args.filter:
        return filter_context(args.filter, ja_scenario_dir)

    font_cps = load_font_codepoints()
    errors: list[str] = []
    warnings: list[str] = []
    hints: list[str] = []
    missing_glyphs: dict[str, set[str]] = {}

    check_ui(font_cps, errors, warnings, hints, missing_glyphs)
    check_data(font_cps, errors, warnings, hints, missing_glyphs)
    check_scenarios(ja_scenario_dir, font_cps, errors, warnings, hints, missing_glyphs, args.max_choice_len)
    check_movie_subtitles(font_cps, warnings, hints, missing_glyphs)
    check_manifest_sync(warnings)

    if missing_glyphs:
        print("\nKý tự NGOÀI atlas font (build_fonts.py):")
        for ch, files in sorted(missing_glyphs.items(), key=lambda x: ord(x[0])):
            print(f"  - '{ch}' (U+{ord(ch):04X}) trong {sorted(files)[:3]}")
            warnings.append(f"[GLYPH] Thiếu U+{ord(ch):04X} ('{ch}')")

    if warnings:
        print(f"\nCảnh báo ({len(warnings)}):")
        for w in warnings[:40]:
            print(" ", w)
        if len(warnings) > 40:
            print(f"  ... và {len(warnings) - 40} cảnh báo khác.")

    if hints:
        print(f"\nGợi ý biên tập / Pass 2 ({len(hints)}):")
        for h in hints[:30]:
            print(" ", h)
        if len(hints) > 30:
            print(f"  ... và {len(hints) - 30} gợi ý khác.")

    if errors:
        print(f"\nLỖI ({len(errors)}):")
        for e in errors[:40]:
            print(" ", e)
        return 1

    print(f"\nHoàn tất: 0 lỗi, {len(warnings)} cảnh báo, {len(hints)} gợi ý.")
    if args.strict and (warnings or (args.strict_hints and hints)):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
