#!/usr/bin/env python3
"""Shared path resolution, scenario loading, timeline notes, and Glossary filtering helpers for ReCollectioN Vietnamese (vi) tools.

Uses only the Python 3.10+ standard library.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
I18N_DIR = ROOT / "content" / "i18n"
EN_DIR = I18N_DIR / "en"
VI_DIR = I18N_DIR / "vi"
GLOSSARY = VI_DIR / "GLOSSARY.md"
ANTI_SLOP = VI_DIR / "ANTI_SLOP.md"
BASE_FILE = ROOT / "tools" / ".recollection-base.txt"

CJK_RE = re.compile(r"[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]")
JUNK_STRING_RE = re.compile(r"(?:^|\n)\s*//\s|import\s+\*\s+as\s|export\s+const\s")
SPEAKER_SPLIT_RE = re.compile(r"\s*(?:[&＆・、,/+]|\band\b)\s*", re.IGNORECASE)
SPEAKER_PAREN_RE = re.compile(r"[（(][？?][)）]")
BACKTICK_RE = re.compile(r"`([^`]+)`")

# Japanese speaker prefixes / suffixes to strip when resolving canonical Glossary profiles
JP_SPEAKER_PREFIXES = (
    "若かりし",
    "鏡に映った",
    "記憶の中の",
    "幼い",
    "幼き",
    "幻の",
    "偽",
)
JP_SPEAKER_SUFFIXES = (
    "たちの声",
    "の再現者",
    "の声",
    "たち",
    "の影",
    "の幻",
)
EN_SPEAKER_PREFIX_RE = re.compile(r"^(?:Young|Little|Fake)\s+", re.IGNORECASE)
EN_SPEAKER_SUFFIX_RE = re.compile(
    r"(?:'s\s+Voices?|'\s+Voices?|\s+and\s+Others|\s+Re-?enactor|\s+Reflected\s+in\s+the\s+Mirror)$",
    re.IGNORECASE,
)

# Special non-character speaker tags observed in base JP scenarios (including original typo 'Complte')
SPECIAL_SPEAKERS: dict[str, str] = {
    "Complete": "Hoàn thành",
    "Complte": "Hoàn thành",
}

TIMELINE_NOTES: dict[str, str] = {
    "ch000": "Prologue (Mở đầu Cõi Truy Ức): giữ xưng hô gốc giữa Subaru và Shion (`tôi` — `Subaru-san`).",
    "ch001": "Chương 1 (Arc 1 — Một ngày ở Hoàng đô): Subaru mới xuyên không; chưa thân Emilia/Felt/Ram/Rom/Reinhard. Lưu ý `ch001_s1001` là Shion dẫn dắt (`tôi` — `Subaru-san`); `ch001_s1003` tag `Satella` là Emilia tự nhận giả.",
    "ch002": "Chương 2 (Arc 2 — Một tuần ở Dinh thự Roswaal): Beatrice xưng `Betty`/`ta`, gọi `ngươi` (TRƯỚC 'Choose Me'); Rem/Ram ban đầu giữ khoảng cách.",
    "ch003": "Tân chương 1 (Tù nhân số 459 — Natsuki Subaru): tuyến gốc game — bám `GLOSSARY.md` §2.3 & §5.7; mốc trước Arc 3 (Beatrice vẫn TRƯỚC 'Choose Me').",
    "ch004": "Chương 3 Tiền biên (Arc 3 phần 1 — Hoàng đô suy sụp & lạc lối): Tuyển chọn Vương vị; Beatrice TRƯỚC 'Choose Me'; Crusch/Rem/Julius TRƯỚC Háu Ăn.",
    "ch005": "Chương 3 Hậu biên (Arc 3 phần 2 — Thảo nguyên ác chiến & tái ngộ): Bạch Kình & Petelgeuse; Crusch/Rem/Julius vẫn TRƯỚC Háu Ăn; Beatrice vẫn TRƯỚC 'Choose Me'.",
    "ch006": "Tân chương 2 (Chuộc tội ở một thế giới khác từ con số không — Tuyến Chuộc Tội / Aganau IF): tuyến IF gốc game, Subaru già dặn/trầm uất hơn sau 20 năm (lưu ý giọng thoại & quan hệ khác tuyến chính).",
    "ch007": "OVA 1 (Memory Snow): ngoại truyện đời thường vui tươi ở Dinh thự Roswaal sau Arc 2 (Beatrice vẫn TRƯỚC 'Choose Me'; Rem còn tỉnh táo).",
    "ch008": "Tân chương 3 (Khuyển Quỷ Vãn Ca): tuyến Wilhelm/Theresia/Chiến tranh Á Nhân & gốc game — bám `GLOSSARY.md` §5.2 & §5.7.",
    "ch009": "Tân chương 4 (Thám tử lừng danh Subaru): tuyến gốc game — giữ khẩu khí hài/trinh thám & vai diễn trong cảnh.",
    "ch910": "Sự kiện — Re:Zero Summer Party! (Tiệc Hè): ngoại truyện mùa hè, đối chiếu xưng hô từng nhân vật theo ngữ cảnh.",
    "ch911": "Truyện ngắn — Short Stories (224 cảnh): kiểm tra bối cảnh & mốc thời gian RIÊNG từng phân cảnh trước khi chốt xưng hô.",
    "ch912": "Nhiệm vụ Cõi Truy Ức (Quest Mode): tuyến Shion/Lyra/Alcor/Tissera — bám sát `GLOSSARY.md` §2.3 & §5.7.",
    "ch913": "Sự kiện — Hẹn hò công viên giải trí!! (Event): ngoại truyện sự kiện, giữ đúng khẩu khí đời thường/vui nhộn.",
    "ch914": "Sự kiện — DokiDoki☆Hollow Panic! (Event): ngoại truyện sự kiện (xuất hiện Hollow).",
    "ch915": "Sự kiện — Re:Zero Chocolat Paradise! (Event): ngoại truyện Valentine/Sô-cô-la.",
    "ch916": "Sự kiện — Dũng sĩ Emilia: Vùng đất Bầu trời, Giấc mơ và Hy vọng (Event): bối cảnh fantasy RPG giả tưởng.",
    "ch917": "Sự kiện — Dũng sĩ Emilia: Tụ hội đồng đội (Event): tiếp nối sự kiện Dũng sĩ Emilia.",
    "ch918": "Sự kiện — Quyết chiến Kiếm Thánh!? Đại hội bóng chày Re:Zero! (Event): sự kiện thể thao/hài.",
    "ch919": "Hướng dẫn (Tutorial): lời chỉ dẫn hệ thống + Shion — đồng bộ thuật ngữ UI trong `content/i18n/vi/ui.json`.",
    "ch920": "Siêu Việt Tái Hiện (Transcendent Replay): kiểm tra mốc cốt truyện & nhân vật cụ thể từng cảnh.",
}

# Cross-script aliases so speaker tags match Glossary rows reliably
SPEAKER_ALIASES: dict[str, list[str]] = {
    "フェリス": ["Felix", "Ferris"],
    "フェリックス": ["Felix", "Ferris"],
    "Ferris": ["Felix"],
    "Felix": ["Ferris"],
    "果物屋の店主": ["Kadomon"],
    "カドモン": ["Kadomon"],
    "Chủ sạp đáo": ["Kadomon"],
    "アル": ["Al", "Aldebaran"],
    "Al": ["Aldebaran"],
    "エリドナ": ["Scarfdona", "Eridna"],
    "ペテルギウス": ["Petelgeuse"],
    "ベアトリス": ["Beatrice"],
    "ロズワール": ["Roswaal"],
    "エミリア": ["Emilia"],
    "スバル": ["Subaru", "Natsuki Subaru"],
    "パック": ["Puck"],
    "レム": ["Rem"],
    "ラム": ["Ram"],
    "ラムレム": ["Ram", "Rem"],
    "オットー": ["Otto"],
    "ガーフィール": ["Garfiel"],
    "フレデリカ": ["Frederica"],
    "ペトラ": ["Petra"],
    "メィリィ": ["Meili"],
    "クルシュ": ["Crusch"],
    "ヴィルヘルム": ["Wilhelm"],
    "アナスタシア": ["Anastasia"],
    "ユリウス": ["Julius"],
    "リカード": ["Ricardo"],
    "ミミ": ["Mimi"],
    "ヘータロー": ["Hetaro"],
    "ティビー": ["Tivey"],
    "プリシラ": ["Priscilla"],
    "フェルト": ["Felt"],
    "ラインハルト": ["Reinhard"],
    "ロム爺": ["Rom"],
    "エルザ": ["Elsa"],
    "レグルス": ["Regulus"],
    "シリウス": ["Sirius"],
    "カペラ": ["Capella"],
    "ライ": ["Lye"],
    "ロイ": ["Roy"],
    "ルイ": ["Louis"],
    "エキドナ": ["Echidna"],
    "シャウラ": ["Shaula"],
    "レイド": ["Reid"],
    "リリアナ": ["Liliana"],
    "シオン": ["Shion"],
    "ライラ": ["Lyra"],
    "アルコル": ["Alcor"],
    "ティセラ": ["Tissera"],
    "サテラ": ["Satella"],
    "ダフネ": ["Daphne"],
    "ミネルヴァ": ["Minerva"],
    "テュフォン": ["Typhon"],
    "カーミラ": ["Carmilla"],
    "セクメト": ["Sekhmet"],
    "パンドラ": ["Pandora"],
    "テレシア": ["Theresia"],
    "リューズ": ["Ryuzu"],
    "シュルト": ["Schult"],
    "パトラッシュ": ["Patrasche"],
    "ラッセル": ["Russell"],
    "マルコス": ["Marcos"],
    "ミクロトフ": ["Miklotov"],
    "ボルドー": ["Bordeaux"],
    # New Chapters & high-volume event characters (§5.7)
    "メリオ": ["Melio", "Meleo"],
    "Meleo": ["Melio"],
    "クラーラ": ["Clara"],
    "タルコ": ["Tarco"],
    "チュロ": ["Churro"],
    "Churo": ["Churro"],
    "ゴドロフ": ["Godorov"],
    "ビター": ["Bitter"],
    "ゼルガ": ["Zelga"],
    "エドワウ": ["Edouard"],
    "マダラ": ["Madara"],
    # Supporting & event characters (§5.7 extra table)
    "トン": ["Ton", "Gaston"],
    "ガストン": ["Gaston", "Ton"],
    "大柄なチンピラ": ["Ton", "Gaston"],
    "チン": ["Chin", "Rachins"],
    "ラチンス": ["Rachins", "Chin"],
    "痩せぎすなチンピラ": ["Chin", "Rachins"],
    "カン": ["Kan", "Camberly"],
    "カンバリー": ["Camberly", "Kan"],
    "小柄なチンピラ": ["Kan", "Camberly"],
    "リュカ": ["Lucas"],
    "ミルド": ["Mild"],
    "ケティ": ["Ketty"],
    "牢名主": ["Đại ca buồng giam"],
    "ボッシュ": ["Bosch"],
    "ポーア": ["Poer"],
    "ナモン": ["Namon"],
    "バルバロス": ["Barbaros"],
    "シラー": ["Syrah"],
    "サワーズ": ["Sours"],
    "ブロン伯爵": ["Bá tước Bron", "Bron"],
    "ルダール": ["Rudal"],
    "瀑布賊のお頭": ["Thủ lĩnh cướp Thác Nước"],
    "ラヴンキル": ["Ravenkill", "Ravi"],
    # Disguised/anonymous tags for main cast
    "銀髪の少女": ["Emilia"],
    "赤髪の騎士": ["Reinhard"],
    "紫髪の騎士": ["Julius"],
    "桃色髪の少女": ["Ram"],
    "青い髪の少女": ["Rem"],
    "巨大な体躯の老人": ["Rom"],
    "仮面の男": ["Alcor"],
    "赤いドレスの少女": ["Priscilla"],
    "黒衣の女性": ["Elsa"],
}

# Generic UI-only §2.3 words that appear frequently in ordinary Japanese dialogue
_SKIP_GENERIC_TERM_KEYS = {"本編", "知識", "勇気", "ノリ", "魅力"}

_TERM_TRIGGERS_CACHE: tuple[Path, int, list[tuple[str, str]]] | None = None


def _normalize_base_candidate(raw: str | Path) -> Path | None:
    p = Path(str(raw).strip().strip('"').strip("'")).expanduser()
    for cand in (p, p / "viewer" / "public", p / "public"):
        if (cand / "data" / "index.json").is_file() or (cand / "data" / "scenario").is_dir():
            return cand
    return None


def resolve_base_dir(override: str | Path | None = None) -> Path:
    """Resolve base game public directory (override > RECOLLECTION_BASE > .recollection-base.txt > viewer/public)."""
    candidates: list[str | Path] = []
    if override:
        candidates.append(override)
    env_base = os.environ.get("RECOLLECTION_BASE")
    if env_base:
        candidates.append(env_base)
    if BASE_FILE.is_file():
        saved = BASE_FILE.read_text(encoding="utf-8", errors="ignore").strip()
        if saved:
            candidates.append(saved)
    candidates.append(ROOT / "viewer" / "public")

    for cand in candidates:
        hit = _normalize_base_candidate(cand)
        if hit is not None:
            return hit
    return ROOT / "viewer" / "public"


def resolve_ja_scenario_dir(override: str | Path | None = None) -> Path:
    return resolve_base_dir(override) / "data" / "scenario"


def chapter_timeline_note(scenario_name: str) -> str:
    prefix = scenario_name.split("_", 1)[0]
    if prefix in TIMELINE_NOTES:
        return TIMELINE_NOTES[prefix]
    if prefix.startswith("ch9"):
        return f"Chương phụ / Tân chương ({prefix}): đối chiếu mốc thời gian từng nhân vật trong `GLOSSARY.md` §3.2."
    return f"Chương {prefix}: đối chiếu `GLOSSARY.md` §3.2 về biến đổi xưng hô theo mốc cốt truyện."


def _clean_speaker_token(name: str) -> str:
    return SPEAKER_PAREN_RE.sub("", name).strip()


def _strip_speaker_affixes(token: str) -> str:
    s = token.strip()
    if not s:
        return s
    if CJK_RE.search(s):
        changed = True
        while changed:
            changed = False
            for pre in JP_SPEAKER_PREFIXES:
                if s.startswith(pre) and len(s) > len(pre) + 1:
                    s = s[len(pre) :].strip()
                    changed = True
            for suf in JP_SPEAKER_SUFFIXES:
                if s.endswith(suf) and len(s) > len(suf) + 1:
                    s = s[: -len(suf)].strip()
                    changed = True
    else:
        s = EN_SPEAKER_PREFIX_RE.sub("", s).strip()
        s = EN_SPEAKER_SUFFIX_RE.sub("", s).strip()
    return s


def _expand_speaker_name(raw_name: str) -> list[str]:
    """Expand composite and affixed speaker labels into normalized lookup tokens."""
    cleaned = _clean_speaker_token(raw_name)
    if not cleaned or cleaned in ("???", "？？？"):
        return []
    parts = [cleaned]
    for piece in SPEAKER_SPLIT_RE.split(cleaned):
        piece = piece.strip()
        if piece and piece != cleaned:
            parts.append(piece)

    expanded: list[str] = []
    seen: set[str] = set()
    for p in parts:
        stripped = _strip_speaker_affixes(p)
        for cand in (p, stripped):
            if not cand or cand in ("???", "？？？") or len(cand) < 2:
                continue
            if cand not in seen:
                seen.add(cand)
                expanded.append(cand)
    return expanded


def _build_speaker_tokens(
    ja_speakers: dict[str, int] | set[str],
    en_speakers: dict[str, int] | set[str],
    vi_speakers: dict[str, str],
) -> set[str]:
    tokens: set[str] = set()
    raw_names: list[str] = list(ja_speakers) + list(en_speakers)
    for n in list(ja_speakers):
        if n in vi_speakers:
            raw_names.append(vi_speakers[n])
        cleaned = _clean_speaker_token(n)
        if cleaned != n:
            raw_names.append(cleaned)
            if cleaned in vi_speakers:
                raw_names.append(vi_speakers[cleaned])

    for n in raw_names:
        for cand in _expand_speaker_name(n):
            tokens.add(cand)
            if cand in vi_speakers:
                for vi_cand in _expand_speaker_name(vi_speakers[cand]):
                    tokens.add(vi_cand)
                    for alias in SPEAKER_ALIASES.get(vi_cand, ()):
                        tokens.add(alias)
            for alias in SPEAKER_ALIASES.get(cand, ()):
                tokens.add(alias)
    return tokens


def _token_matches(text: str, tokens: set[str]) -> bool:
    for tok in tokens:
        if CJK_RE.search(tok):
            if tok in text:
                return True
        else:
            if re.search(rf"\b{re.escape(tok)}\b", text, re.IGNORECASE):
                return True
    return False


def is_junk_string_key(key: str) -> bool:
    """Detect upstream source-code/comment extraction artifacts that must not be translated."""
    return bool(JUNK_STRING_RE.search(key))


def parse_glossary_term_triggers(gloss_text: str) -> list[tuple[str, str]]:
    """Extract (jp_key, canonical_note) term triggers directly from GLOSSARY.md §2.1–§2.3."""
    triggers: list[tuple[str, str]] = []
    seen_jp: set[str] = set()
    section = ""
    subsection = ""
    subsubsection = ""

    def _add(jp_key: str, note: str) -> None:
        jp_key = jp_key.strip()
        if not jp_key or "～" in jp_key or jp_key in _SKIP_GENERIC_TERM_KEYS:
            return
        if not CJK_RE.search(jp_key):
            return
        # Keep the first occurrence so §2.1 (highest priority) wins over §2.2 on duplicate JP keys.
        if jp_key not in seen_jp:
            seen_jp.add(jp_key)
            triggers.append((jp_key, note))

    for line in gloss_text.splitlines():
        if line.startswith("## "):
            section = line
            subsection = ""
            subsubsection = ""
            continue
        if line.startswith("### "):
            subsection = line
            subsubsection = ""
            continue
        if line.startswith("#### "):
            subsubsection = line
            continue

        if not section.startswith("## 2.") or not line.lstrip().startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if not cells or cells[0].startswith(":---"):
            continue

        # §2.1: | # | Thuật ngữ gốc | Bản dịch chuẩn | Ghi chú |
        if subsection.startswith("### 2.1.") and len(cells) >= 3 and cells[0] != "#":
            src_col, vi_col = cells[1], cells[2]
            note_col = cells[3] if len(cells) >= 4 else ""
            jp_keys = [m for m in BACKTICK_RE.findall(src_col) if CJK_RE.search(m)]
            if not jp_keys:
                continue
            en_label = re.sub(r"\s*\([^)]*\)\s*", "", src_col).strip()
            suffix = f" ({note_col})" if note_col else ""
            for jp in jp_keys:
                _add(jp, f"{en_label} (`{jp}`) = {vi_col}{suffix}")
            continue

        # §2.2: | Thuật ngữ gốc | Bản dịch chuẩn | Ghi chú |
        if subsection.startswith("### 2.2.") and len(cells) >= 2 and cells[0] != "Thuật ngữ gốc":
            src_col, vi_col = cells[0], cells[1]
            note_col = cells[2] if len(cells) >= 3 else ""
            jp_keys = [m for m in BACKTICK_RE.findall(src_col) if CJK_RE.search(m)]
            if not jp_keys:
                continue
            en_label = re.sub(r"\s*\([^)]*\)\s*", "", src_col).strip()
            suffix = f" ({note_col})" if note_col else ""
            for jp in jp_keys:
                _add(jp, f"{en_label} (`{jp}`) = {vi_col}{suffix}")
            continue

        # §2.3 UI / System terms table only: | Tiếng Nhật | Tiếng Anh | Bản dịch chuẩn |
        if (
            subsection.startswith("### 2.3.")
            and subsubsection.startswith("#### Địa danh")
            and len(cells) >= 3
            and cells[0] != "Tiếng Nhật"
        ):
            jp_col, en_col, vi_col = cells[0], cells[1], cells[2]
            for jp in jp_col.split("/"):
                jp = jp.strip()
                if jp:
                    _add(jp, f"{en_col} (`{jp}`) = {vi_col}")

    return triggers


def load_glossary_term_triggers(glossary_path: Path = GLOSSARY) -> list[tuple[str, str]]:
    """Load and mtime-cache Japanese term triggers parsed from GLOSSARY.md."""
    global _TERM_TRIGGERS_CACHE
    if not glossary_path.is_file():
        return []
    mtime_ns = glossary_path.stat().st_mtime_ns
    if _TERM_TRIGGERS_CACHE is not None and _TERM_TRIGGERS_CACHE[0] == glossary_path and _TERM_TRIGGERS_CACHE[1] == mtime_ns:
        return _TERM_TRIGGERS_CACHE[2]
    triggers = parse_glossary_term_triggers(glossary_path.read_text(encoding="utf-8"))
    _TERM_TRIGGERS_CACHE = (glossary_path, mtime_ns, triggers)
    return triggers


def scan_scene_terms(
    ja_texts: list[str],
    max_terms: int = 40,
    triggers: list[tuple[str, str]] | None = None,
) -> list[str]:
    """Scan Japanese dialogue/branch lines longest-first, masking matched spans to avoid substring noise."""
    # Collapse intra-line JP hard wraps (\r/\n) while keeping separate dialogue lines separated by \n.
    joined = "\n".join(t.replace("\r\n", "\n").replace("\r", "\n").replace("\n", "") for t in ja_texts if t)
    if not joined:
        return []
    term_list = load_glossary_term_triggers() if triggers is None else triggers
    # Longest JP key first so e.g. ハーフエルフ masks エルフ, 三大魔獣 masks 魔獣, 陽魔法 masks 魔法
    ordered = sorted(term_list, key=lambda kv: (-len(kv[0]), kv[0]))
    remaining = joined
    hits: list[str] = []
    seen: set[str] = set()
    for jp_key, note in ordered:
        if jp_key in remaining:
            remaining = remaining.replace(jp_key, "\x00")
            if note not in seen:
                seen.add(note)
                hits.append(note)
                if max_terms > 0 and len(hits) >= max_terms:
                    break
    return hits


def filter_glossary_sections(
    ja_speakers: dict[str, int] | set[str],
    en_speakers: dict[str, int] | set[str],
    vi_speakers: dict[str, str],
    ja_texts: list[str] | None = None,
    max_profile_lines: int | None = None,
    glossary_path: Path = GLOSSARY,
) -> tuple[list[str], list[str]]:
    """Return (character_lines, term_lines) extracted cleanly from GLOSSARY.md for the given scene."""
    tokens = _build_speaker_tokens(ja_speakers, en_speakers, vi_speakers)
    non_subaru_tokens = {t for t in tokens if t.lower() not in ("subaru", "natsuki subaru", "スバル")}
    char_lines: list[str] = []

    if glossary_path.is_file() and tokens:
        gloss_lines = glossary_path.read_text(encoding="utf-8").splitlines()
        section = ""
        subsection = ""
        in_profile = False
        matrix_header_added = False
        matrix_header_line = ""

        for line in gloss_lines:
            if line.startswith("## "):
                section = line
                subsection = ""
                in_profile = False
                continue
            if line.startswith("### ") or line.startswith("#### "):
                subsection = line
                in_profile = False
                continue

            # §2.3 Original Game Characters table only
            if section.startswith("## 2.") and subsection.startswith("#### Nhân vật gốc"):
                if line.lstrip().startswith("|"):
                    cells = [c.strip() for c in line.strip().strip("|").split("|")]
                    if cells and not cells[0].startswith(":---") and cells[0] != "Tiếng Nhật":
                        target = " | ".join(cells[:3])
                        if _token_matches(target, non_subaru_tokens):
                            char_lines.append(line)
                continue

            # §3.1 Honorifics: only include lines mentioning non-Subaru characters present in this scene
            if subsection.startswith("### 3.1."):
                if line.startswith("- ") and non_subaru_tokens and _token_matches(line, non_subaru_tokens):
                    char_lines.append(line)
                continue

            # §3.2 Timeline shifts: match only against column 1 using non-Subaru characters
            if subsection.startswith("### 3.2."):
                if line.lstrip().startswith("|"):
                    cells = [c.strip() for c in line.strip().strip("|").split("|")]
                    if cells and not cells[0].startswith(":---") and cells[0] != "Nhân vật / Cặp":
                        if non_subaru_tokens and _token_matches(cells[0], non_subaru_tokens):
                            char_lines.append(line)
                continue

            # §4 Quick Speech Matrix: match ONLY column 1 (Speaker), never column 2 (Subaru listener)
            if section.startswith("## 4."):
                if line.lstrip().startswith("|"):
                    cells = [c.strip() for c in line.strip().strip("|").split("|")]
                    if not cells or cells[0].startswith(":---"):
                        continue
                    if cells[0].startswith("Người nói"):
                        matrix_header_line = line
                        continue
                    if _token_matches(cells[0], tokens):
                        if matrix_header_line and not matrix_header_added:
                            char_lines.append(matrix_header_line)
                            matrix_header_added = True
                        char_lines.append(line)
                continue

            # §5 Character Profiles: bullet profiles (- **Name** ...) and table profiles (| **Name** | ...)
            if section.startswith("## 5."):
                if line.startswith("- **"):
                    m = re.match(r"^- \*\*([^*]+)\*\*", line)
                    header_name = m.group(1).rstrip(":").strip() if m else ""
                    in_profile = bool(header_name and _token_matches(header_name, tokens))
                    if in_profile:
                        char_lines.append(line)
                    continue
                if in_profile and line.startswith("  "):
                    char_lines.append(line)
                    continue
                in_profile = False
                if line.lstrip().startswith("|"):
                    cells = [c.strip() for c in line.strip().strip("|").split("|")]
                    if cells and not cells[0].startswith(":---") and cells[0] != "Nhân vật":
                        if _token_matches(cells[0], tokens):
                            char_lines.append(line)
                continue

    term_lines = scan_scene_terms(ja_texts or [], triggers=load_glossary_term_triggers(glossary_path))
    if max_profile_lines is not None and max_profile_lines > 0:
        char_lines = char_lines[:max_profile_lines]
    return char_lines, term_lines


# Reusable phrase-tic rules for Pass 2/3 repetition diagnostics: (phrase, min_count, min_ratio)
PHRASE_TIC_RULES: tuple[tuple[str, int, float], ...] = (
    ("đúng là", 8, 0.025),
    ("thật tình", 6, 0.025),
    ("rốt cuộc", 8, 0.025),
    ("chẳng lẽ", 6, 0.025),
    ("quả nhiên", 6, 0.020),
    ("mới được", 6, 0.025),
    ("đấy", 12, 0.22),
)
_PHRASE_TIC_RES: tuple[tuple[str, re.Pattern[str], int, float], ...] = tuple(
    (phrase, re.compile(rf"\b{re.escape(phrase)}\b", re.IGNORECASE), min_c, min_r)
    for phrase, min_c, min_r in PHRASE_TIC_RULES
)


def analyze_phrase_tics(vi_texts: list[str]) -> tuple[int, list[dict]]:
    """Count repeated filler phrase tics over deduplicated Vietnamese lines in a scenario."""
    unique_lines = list(dict.fromkeys(" ".join(t.split()) for t in vi_texts if t and t.strip()))
    total = len(unique_lines)
    if total == 0:
        return 0, []
    joined = "\n".join(unique_lines)
    stats: list[dict] = []
    for phrase, pat_re, min_c, min_r in _PHRASE_TIC_RES:
        cnt = len(pat_re.findall(joined))
        if cnt:
            ratio = cnt / total
            stats.append(
                {
                    "phrase": phrase,
                    "count": cnt,
                    "ratio": ratio,
                    "flagged": total >= 30 and cnt >= min_c and ratio >= min_r,
                }
            )
    stats.sort(key=lambda item: (-item["count"], item["phrase"]))
    return total, stats


def load_scenario_bundle(
    name: str,
    ja_scenario_dir: Path,
    vi_speakers: dict[str, str],
    with_en: bool = False,
    require_ja: bool = True,
) -> dict:
    """Load one playable scenario with unified JP/EN speaker counting, branch extraction, and Glossary context."""
    fname = name if name.endswith(".json") else f"{name}.json"
    en_path = EN_DIR / "scenario" / fname
    if not en_path.is_file():
        raise FileNotFoundError(f"'{fname}' không nằm trong danh sách 724 file playable (en/scenario/).")
    ja_path = ja_scenario_dir / fname
    if require_ja and not ja_path.is_file():
        raise FileNotFoundError(f"Không tìm thấy kịch bản Nhật gốc: {ja_path}")

    en_data = json.loads(en_path.read_text(encoding="utf-8"))
    en_ids = set(en_data.keys())
    entries: dict[str, dict] = {}
    speaker_counts: dict[str, int] = {}
    en_speaker_counts: dict[str, int] = {}
    ja_texts: list[str] = []

    for ov in en_data.values():
        c = (ov.get("c") or "").strip()
        if c:
            en_speaker_counts[c] = en_speaker_counts.get(c, 0) + 1

    if ja_path.is_file():
        ja_raw = json.loads(ja_path.read_text(encoding="utf-8"))
        for item in ja_raw:
            if not isinstance(item, dict):
                continue
            sid = str(item.get("scenario_id", ""))
            ja_t = item.get("msg_text") or ""
            ja_c = (item.get("msg_character") or "").strip()
            branches = item.get("branch_list") or []
            has_branch_text = any((b.get("msg_quote_subject") or b.get("msg_quote")) for b in branches)
            if sid not in en_ids and not (ja_t or has_branch_text):
                continue

            row: dict = {}
            if ja_c:
                row["ja_c"] = ja_c
                mapped = vi_speakers.get(ja_c) or SPECIAL_SPEAKERS.get(ja_c)
                if mapped:
                    row["vi_c_hint"] = mapped
                speaker_counts[ja_c] = speaker_counts.get(ja_c, 0) + 1
            row["ja_t"] = ja_t
            if ja_t:
                ja_texts.append(ja_t)
            if has_branch_text:
                row["ja_b"] = [
                    [b.get("msg_quote_subject") or "", b.get("msg_quote") or ""]
                    for b in branches
                ]
                for b in branches:
                    if b.get("msg_quote_subject"):
                        ja_texts.append(b["msg_quote_subject"])
                    if b.get("msg_quote"):
                        ja_texts.append(b["msg_quote"])
            if with_en and sid in en_data:
                ov = en_data[sid]
                if "c" in ov:
                    row["en_c"] = ov["c"]
                if "t" in ov:
                    row["en_t"] = ov["t"]
                if "b" in ov:
                    row["en_b"] = ov["b"]
            entries[sid] = row

    char_lines, term_lines = filter_glossary_sections(
        speaker_counts,
        en_speaker_counts,
        vi_speakers,
        ja_texts=ja_texts,
    )

    return {
        "file": fname,
        "chapter_note": chapter_timeline_note(fname),
        "speakers": dict(sorted(speaker_counts.items(), key=lambda x: (-x[1], x[0]))),
        "glossary_terms": term_lines,
        "glossary_characters": char_lines,
        "pronoun_constraints": format_scene_pronoun_constraints(fname, list(speaker_counts.keys())),
        "line_count": len(entries) if entries else len(en_data),
        "lines": entries,
    }


# ---------------------------------------------------------------------------
# Shared data-driven pronoun rules (single source of truth for extract_vi & check_vi)
# ---------------------------------------------------------------------------
PRONOUN_RULES_PATH = Path(__file__).resolve().parent / "pronoun_rules.json"


def _load_pronoun_rules() -> dict:
    if not PRONOUN_RULES_PATH.is_file():
        return {"aliases": {}, "characters": {}, "pairs": [], "global_masks": {}, "if_routes": {}}
    raw = json.loads(PRONOUN_RULES_PATH.read_text(encoding="utf-8"))
    raw["_mask_self_re"] = [re.compile(p, re.IGNORECASE) for p in raw.get("global_masks", {}).get("vi_self", [])]
    raw["_mask_addr_re"] = [re.compile(p, re.IGNORECASE) for p in raw.get("global_masks", {}).get("vi_addr", [])]
    for ch in raw.get("characters", {}).values():
        for rule in ch.get("avoid_self", []):
            rule["_re"] = re.compile(rule["pattern"], re.IGNORECASE)
    for pair in raw.get("pairs", []):
        if "direct_jp_or_vi" in pair:
            pair["_direct_both_re"] = re.compile(pair["direct_jp_or_vi"])
        if "avoid_addr" in pair:
            pair["_avoid_addr_re"] = re.compile(pair["avoid_addr"], re.IGNORECASE)
        if "avoid_vi_literal" in pair:
            pair["_avoid_lit_re"] = re.compile(pair["avoid_vi_literal"], re.IGNORECASE)
        if "require_self_and_addr" in pair:
            pair["_req_pair_re"] = [re.compile(p, re.IGNORECASE) for p in pair["require_self_and_addr"]]
        if "missing_vi_literal" in pair:
            pair["_miss_lit_re"] = re.compile(pair["missing_vi_literal"], re.IGNORECASE)
    return raw


PRONOUN_RULES = _load_pronoun_rules()


def get_active_if_overrides(fname: str) -> list[dict]:
    prefix = fname.split("_", 1)[0]
    out: list[dict] = []
    for ov in PRONOUN_RULES.get("if_routes", {}).get("overrides", []):
        if fname in ov.get("files", []) or prefix in ov.get("prefixes", []):
            out.append(ov)
    return out


def resolve_pronoun_speaker(jp_c: str, fname: str) -> str:
    if not jp_c:
        return ""
    for ov in get_active_if_overrides(fname):
        alias_ov = ov.get("speaker_alias_override", {})
        if jp_c in alias_ov:
            return alias_ov[jp_c]
    return PRONOUN_RULES.get("aliases", {}).get(jp_c, "")


def format_scene_pronoun_constraints(fname: str, ja_speakers: list[str]) -> list[str]:
    """Build compact, scene-scoped pronoun & IF-route constraints from tools/pronoun_rules.json."""
    prefix = fname.split("_", 1)[0]
    overrides = get_active_if_overrides(fname)
    disabled: set[str] = set()
    lines: list[str] = []

    for ov in overrides:
        disabled.update(ov.get("disable_rules", []))
        note = ov.get("note")
        if note:
            lines.append(f"[IF/Override: {ov.get('id', '?')}] {note}")

    present: list[str] = []
    seen_ids: set[str] = set()
    for jp_c in ja_speakers:
        cid = resolve_pronoun_speaker(jp_c, fname)
        if cid and cid not in seen_ids:
            seen_ids.add(cid)
            present.append(cid)

    chars = PRONOUN_RULES.get("characters", {})
    for cid in present:
        info = chars.get(cid)
        if not info:
            continue
        self_desc = info.get("self", "")
        if self_desc:
            lines.append(f"- Tự xưng {info.get('label', cid)}: {self_desc}")
        for rule in info.get("avoid_self", []):
            if rule.get("id") and rule["id"] in disabled:
                continue
            r_prefixes = rule.get("prefixes")
            if r_prefixes and prefix not in r_prefixes:
                continue
            lines.append(f"  ! Tránh: {rule['msg']}")

    for pair in PRONOUN_RULES.get("pairs", []):
        if pair.get("id") and pair["id"] in disabled:
            continue
        spk = pair.get("speaker", "")
        addr = pair.get("addressee", "*")
        if spk in seen_ids and (addr == "*" or addr in seen_ids):
            lines.append(f"  ! Cặp {spk} → {addr}: {pair['msg']}")

    return lines
