#!/usr/bin/env python3
"""Lean JP->VI scenario and data.json[strings] extractor for ReCollectioN.

Only processes the 724 playable scenarios (matching content/i18n/en/scenario/),
skipping unused Japanese files in viewer/public/data/scenario/.

Usage:
    python -X utf8 tools/extract_vi.py ch001_s1001.json
    python -X utf8 tools/extract_vi.py ch001_s1001.json --prompt
    python -X utf8 tools/extract_vi.py ch001_s1001.json --with-en --out out.json
    python -X utf8 tools/extract_vi.py --chapter 1 --summary
    python -X utf8 tools/extract_vi.py --list-playable
    python -X utf8 tools/extract_vi.py --list-string-groups
    python -X utf8 tools/extract_vi.py --strings-group chapters --limit 100

Uses only the Python 3.10+ standard library.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from vi_common import (
    ANTI_SLOP,
    EN_DIR,
    ROOT,
    SPECIAL_SPEAKERS,
    VI_DIR,
    analyze_phrase_tics,
    is_junk_string_key as _is_junk_string_key,
    load_scenario_bundle,
    resolve_base_dir,
    resolve_ja_scenario_dir,
)

EN_SCENARIO_DIR = EN_DIR / "scenario"
EN_DATA = EN_DIR / "data.json"
VI_DATA = VI_DIR / "data.json"
CHARACTERS_JS = ROOT / "viewer" / "src" / "shell" / "characters.js"


def playable_files() -> list[str]:
    return sorted(p.name for p in EN_SCENARIO_DIR.glob("*.json"))


def load_vi_data() -> dict:
    if not VI_DATA.is_file():
        return {"speakers": {}, "strings": {}}
    data = json.loads(VI_DATA.read_text(encoding="utf-8"))
    return data if isinstance(data, dict) else {"speakers": {}, "strings": {}}


def load_vi_speakers() -> dict[str, str]:
    sp = load_vi_data().get("speakers", {})
    return sp if isinstance(sp, dict) else {}


def extract_pass1_block() -> str:
    if not ANTI_SLOP.is_file():
        return ""
    text = ANTI_SLOP.read_text(encoding="utf-8")
    marker = "## 1. Pass 1"
    if marker not in text:
        return ""
    sec = text.split(marker, 1)[1]
    if "```text" in sec:
        return sec.split("```text", 1)[1].split("```", 1)[0].strip()
    return ""


def extract_qa_sections() -> str:
    """Extract Pass 2/3 review guidance (§2 and §5) from ANTI_SLOP.md."""
    if not ANTI_SLOP.is_file():
        return ""
    text = ANTI_SLOP.read_text(encoding="utf-8")
    parts: list[str] = []
    if "## 2. Pass 2" in text:
        sec2 = text.split("## 2. Pass 2", 1)[1]
        if "\n---\n" in sec2:
            sec2 = sec2.split("\n---\n", 1)[0]
        parts.append("## 2. Pass 2" + sec2.rstrip())
    if "## 5. Pass 3" in text:
        sec5 = text.split("## 5. Pass 3", 1)[1]
        parts.append("## 5. Pass 3" + sec5.rstrip())
    return "\n\n".join(parts)


def build_qa_prompt(bundle: dict, vi_scenario_dir: Path | None = None) -> str:
    """Build a standalone Pass 2/3 QA prompt pairing JP source, current VI draft, and phrase-tic stats."""
    vi_dir = vi_scenario_dir or (VI_DIR / "scenario")
    vi_path = vi_dir / bundle["file"]
    if not vi_path.is_file():
        raise FileNotFoundError(f"Chưa có bản dịch VI để QA: {vi_path}")
    vi_data = json.loads(vi_path.read_text(encoding="utf-8"))

    vi_texts: list[str] = []
    paired_lines: dict[str, dict] = {}
    for sid, jp_row in bundle["lines"].items():
        vi_row = vi_data.get(sid)
        entry = dict(jp_row)
        if isinstance(vi_row, dict):
            if "c" in vi_row:
                entry["vi_c"] = vi_row["c"]
            if "t" in vi_row:
                entry["vi_t"] = vi_row["t"]
                if isinstance(vi_row["t"], str):
                    vi_texts.append(vi_row["t"])
            if "b" in vi_row:
                entry["vi_b"] = vi_row["b"]
                for pair in vi_row["b"] or []:
                    if isinstance(pair, list) and len(pair) == 2 and isinstance(pair[1], str):
                        vi_texts.append(pair[1])
        paired_lines[sid] = entry

    total_unique, tic_stats = analyze_phrase_tics(vi_texts)
    parts = [
        "=== PASS 2 / PASS 3 QA CHECKLIST (ANTI_SLOP.md §2 & §5) ===",
        extract_qa_sections(),
        "",
        f"=== FILE: {bundle['file']} ({bundle['line_count']} dòng, {total_unique} dòng VI duy nhất) ===",
        f"Mốc cốt truyện: {bundle['chapter_note']}",
    ]
    if tic_stats:
        parts.append("Mật độ cụm cửa miệng cần lưu ý (tính trên dòng duy nhất):")
        for item in tic_stats:
            flag = " [LẶP NHIỀU]" if item["flagged"] else ""
            parts.append(
                f"  - '{item['phrase']}': {item['count']}/{total_unique} ({item['ratio'] * 100:.1f}%){flag}"
            )
    if bundle["glossary_characters"]:
        parts.append("")
        parts.append("Hồ sơ & xưng hô trích từ GLOSSARY.md:")
        parts.extend(bundle["glossary_characters"])
    if bundle.get("pronoun_constraints"):
        parts.append("")
        parts.append("Ràng buộc xưng hô tự động (pronoun_rules.json):")
        parts.extend(bundle["pronoun_constraints"])
    parts.extend([
        "",
        "Dữ liệu đối chiếu (JP gốc + VI hiện tại):",
        json.dumps(paired_lines, ensure_ascii=False, indent=2),
    ])
    return "\n".join(parts) + "\n"


def extract_scenario(name: str, ja_scenario_dir: Path, with_en: bool = False) -> dict:
    return load_scenario_bundle(name, ja_scenario_dir, load_vi_speakers(), with_en=with_en, require_ja=True)


def _extract_js_string_literals(source: str) -> list[str]:
    """Extract single- and double-quoted JS string literals while skipping // and /* */ comments."""
    out: list[str] = []
    n = len(source)
    i = 0
    while i < n:
        ch = source[i]
        if ch == "/" and i + 1 < n:
            nxt = source[i + 1]
            if nxt == "/":
                nl = source.find("\n", i + 2)
                i = n if nl == -1 else nl + 1
                continue
            if nxt == "*":
                end = source.find("*/", i + 2)
                i = n if end == -1 else end + 2
                continue
        if ch in ("'", '"'):
            quote = ch
            i += 1
            buf: list[str] = []
            while i < n:
                c = source[i]
                if c == "\\" and i + 1 < n:
                    esc = source[i + 1]
                    if esc == "n":
                        buf.append("\n")
                    elif esc == "r":
                        buf.append("\r")
                    elif esc == "t":
                        buf.append("\t")
                    else:
                        buf.append(esc)
                    i += 2
                    continue
                if c == quote:
                    i += 1
                    break
                buf.append(c)
                i += 1
            out.append("".join(buf))
            continue
        i += 1
    return out


def _collect_matching_strings(obj, target_keys: set[str], out: set[str]) -> None:
    if isinstance(obj, str):
        cleaned = obj.replace("[♪]", "").strip()
        for cand in (obj, cleaned, cleaned.replace("\n", ""), " ".join(cleaned.split())):
            if cand in target_keys:
                out.add(cand)
    elif isinstance(obj, list):
        for item in obj:
            _collect_matching_strings(item, target_keys, out)
    elif isinstance(obj, dict):
        for val in obj.values():
            _collect_matching_strings(val, target_keys, out)


def classify_data_strings(base_dir: Path, characters_js: Path = CHARACTERS_JS) -> dict[str, list[str]]:
    """Group en/data.json['strings'] into prioritized buckets using base game data files & characters.js."""
    en_strings: dict[str, str] = json.loads(EN_DATA.read_text(encoding="utf-8")).get("strings", {})
    all_keys = {k for k in en_strings.keys() if not _is_junk_string_key(k)}
    pub_data = base_dir / "data"

    groups: dict[str, list[str]] = {
        "chapters": [],
        "story_index": [],
        "progression": [],
        "gallery": [],
        "home_voices": [],
        "card_voices": [],
        "other": [],
    }
    claimed: set[str] = set()

    # 1. chapters: chapter names & routes from index.json (highest visibility in Chapter Select)
    index_path = pub_data / "index.json"
    if index_path.is_file():
        idx_obj = json.loads(index_path.read_text(encoding="utf-8"))
        ch_hits: set[str] = set()
        chapters_list = idx_obj if isinstance(idx_obj, list) else (idx_obj.get("chapters", []) if isinstance(idx_obj, dict) else [])
        for ch in chapters_list:
            if not isinstance(ch, dict):
                continue
            for field in ("name", "title"):
                if isinstance(ch.get(field), str):
                    _collect_matching_strings(ch[field], all_keys, ch_hits)
            for sec in ch.get("sections", []) or []:
                if isinstance(sec, dict) and isinstance(sec.get("route"), str):
                    _collect_matching_strings(sec["route"], all_keys, ch_hits)
        for k in all_keys:
            if re.match(r"^(第\d+章|新章\d+|プロローグ|本編|IFルート)", k) and "クリア" not in k and "鍵" not in k:
                ch_hits.add(k)
        groups["chapters"] = sorted(ch_hits)
        claimed |= ch_hits

        idx_hits: set[str] = set()
        _collect_matching_strings(idx_obj, all_keys - claimed, idx_hits)
        groups["story_index"] = sorted(idx_hits)
        claimed |= idx_hits

    # 2. progression: unlock conditions & keys
    prog_hits: set[str] = set()
    prog_path = pub_data / "progression.json"
    if prog_path.is_file():
        _collect_matching_strings(json.loads(prog_path.read_text(encoding="utf-8")), all_keys - claimed, prog_hits)
    for k in all_keys - claimed:
        if "クリアする" in k or "の鍵" in k or k.endswith("鍵"):
            prog_hits.add(k)
    groups["progression"] = sorted(prog_hits)
    claimed |= prog_hits

    # 3. gallery, home_voices (+ viewer/src/shell/characters.js), card_voices (+ movies)
    for gname, fnames in (
        ("gallery", ("gallery.json",)),
        ("home_voices", ("home_voices.json",)),
        ("card_voices", ("card_voices.json", "movies.json")),
    ):
        hits: set[str] = set()
        for fn in fnames:
            p = pub_data / fn
            if p.is_file():
                _collect_matching_strings(json.loads(p.read_text(encoding="utf-8")), all_keys - claimed, hits)
        if gname == "home_voices" and characters_js.is_file():
            js_literals = _extract_js_string_literals(characters_js.read_text(encoding="utf-8"))
            _collect_matching_strings(js_literals, all_keys - claimed, hits)
        groups[gname] = sorted(hits)
        claimed |= hits

    groups["other"] = sorted(all_keys - claimed)
    return groups


def main() -> int:
    parser = argparse.ArgumentParser(description="Trích xuất nguồn Nhật gốc gọn cho kịch bản & data.json[strings] ReCollectioN.")
    parser.add_argument("scenario", nargs="?", help="Tên file scenario (vd: ch001_s1001 hoặc ch001_s1001.json).")
    parser.add_argument("--with-en", action="store_true", help="Kèm trường EN (chỉ để đối chiếu phụ, KHÔNG dịch qua EN relay).")
    parser.add_argument("--prompt", action="store_true", help="Xuất sẵn gói prompt Lượt 1 hoàn chỉnh (ANTI_SLOP §1 + mốc truyện + nhân vật/thuật ngữ GLOSSARY + JSON gọn).")
    parser.add_argument("--qa-prompt", action="store_true", help="Xuất sẵn gói QA Lượt 2/3 (ANTI_SLOP §2 & §5 + thống kê lặp cụm + cặp JP/VI hiện tại).")
    parser.add_argument("--out", metavar="PATH", help="Ghi kết quả ra file.")
    parser.add_argument("--chapter", metavar="ID", help="Liệt kê thống kê các file playable trong 1 chương (vd: 1, 2, 910).")
    parser.add_argument("--summary", action="store_true", help="Chỉ in tóm tắt số dòng (dùng kèm --chapter).")
    parser.add_argument("--list-playable", action="store_true", help="Liệt kê toàn bộ 724 file playable.")
    parser.add_argument("--list-string-groups", action="store_true", help="Liệt kê các nhóm chuỗi trong data.json['strings'] và tiến độ dịch.")
    parser.add_argument("--strings-group", metavar="GROUP", help="Trích lô chuỗi từ data.json['strings'] (chapters, story_index, progression, gallery, home_voices, card_voices, other, all).")
    parser.add_argument("--offset", type=int, default=0, help="Vị trí bắt đầu khi trích --strings-group (mặc định: 0).")
    parser.add_argument("--limit", type=int, default=100, help="Số mục tối đa khi trích --strings-group (mặc định: 100; 0 = tất cả).")
    parser.add_argument("--all", dest="include_done", action="store_true", help="Kèm cả chuỗi đã dịch khi dùng --strings-group.")
    parser.add_argument("--base", metavar="DIR", help="Đường dẫn thư mục dữ liệu gốc (mặc định: RECOLLECTION_BASE / .recollection-base.txt / viewer/public).")
    args = parser.parse_args()

    if args.offset < 0:
        parser.error("--offset phải là số nguyên >= 0.")
    if args.limit < 0:
        parser.error("--limit phải là số nguyên >= 0 (0 = tất cả).")

    base_dir = resolve_base_dir(args.base)
    ja_scenario_dir = resolve_ja_scenario_dir(args.base)

    if args.list_playable:
        files = playable_files()
        for f in files:
            print(f)
        print(f"# Tổng cộng: {len(files)} file playable", file=sys.stderr)
        return 0

    if args.list_string_groups or args.strings_group:
        groups = classify_data_strings(base_dir)
        vi_strings = load_vi_data().get("strings", {}) or {}
        if args.list_string_groups:
            total_all = 0
            total_done = 0
            for gname, keys in groups.items():
                done = sum(1 for k in keys if k in vi_strings)
                total_all += len(keys)
                total_done += done
                print(f"{gname:14s}: {done:4d}/{len(keys):4d}")
            print(f"{'TOTAL':14s}: {total_done:4d}/{total_all:4d}")
            return 0

        en_strings = json.loads(EN_DATA.read_text(encoding="utf-8")).get("strings", {})
        if args.strings_group == "all":
            keys = [k for ks in groups.values() for k in ks]
        elif args.strings_group in groups:
            keys = groups[args.strings_group]
        else:
            print(f"Nhóm '{args.strings_group}' không hợp lệ. Chọn: {', '.join(groups)} hoặc all.", file=sys.stderr)
            return 1

        if not args.include_done:
            keys = [k for k in keys if k not in vi_strings]
        total_avail = len(keys)
        sliced = keys[args.offset :] if args.limit == 0 else keys[args.offset : args.offset + args.limit]
        payload = {
            "group": args.strings_group,
            "offset": args.offset,
            "count": len(sliced),
            "remaining_in_group": total_avail,
            "items": {
                k: ({"ja": k, "en": en_strings[k]} if args.with_en else "")
                for k in sliced
            },
        }
        out_text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
        if args.out:
            out_path = Path(args.out)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            with out_path.open("w", encoding="utf-8", newline="\n") as f:
                f.write(out_text)
            print(f"Đã ghi {out_path} ({len(sliced)}/{total_avail} chuỗi nhóm '{args.strings_group}').")
        else:
            sys.stdout.write(out_text)
        return 0

    if args.chapter:
        cid = args.chapter.strip()
        prefix = f"ch{int(cid):03d}_" if cid.isdigit() else f"{cid}_"
        files = [f for f in playable_files() if f.startswith(prefix)]
        if not files:
            print(f"Không tìm thấy file playable nào cho chương '{cid}' (prefix '{prefix}').", file=sys.stderr)
            return 1
        total_lines = 0
        for f in files:
            en_len = len(json.loads((EN_SCENARIO_DIR / f).read_text(encoding="utf-8")))
            ja_exists = (ja_scenario_dir / f).is_file()
            vi_done = (VI_DIR / "scenario" / f).is_file()
            total_lines += en_len
            if args.summary:
                mark = "[VI]" if vi_done else "[  ]"
                ja_mark = "JA" if ja_exists else "NO-JA"
                print(f"{mark} {f}: {en_len:4d} dòng ({ja_mark})")
            else:
                print(f)
        print(f"# Chương {cid}: {len(files)} file, {total_lines} dòng", file=sys.stderr)
        return 0

    if not args.scenario:
        parser.error("Cần truyền tên scenario, --chapter, --list-playable, hoặc --strings-group.")

    bundle = extract_scenario(args.scenario, ja_scenario_dir, with_en=args.with_en)

    if args.qa_prompt:
        try:
            out_text = build_qa_prompt(bundle)
        except FileNotFoundError as exc:
            print(str(exc), file=sys.stderr)
            return 1
    elif args.prompt:
        parts = [
            "=== PASS 1 SYSTEM / PROMPT (ANTI_SLOP.md §1) ===",
            extract_pass1_block(),
            "",
            f"=== FILE: {bundle['file']} ({bundle['line_count']} dòng) ===",
            f"Mốc cốt truyện: {bundle['chapter_note']}",
            "Nhân vật gốc (JA):",
        ]
        vi_sp = load_vi_speakers()
        for name, cnt in bundle["speakers"].items():
            mapped = vi_sp.get(name) or SPECIAL_SPEAKERS.get(name)
            hint = f" → {mapped}" if mapped else ""
            parts.append(f"  - {name}{hint}: {cnt} dòng")
        if bundle["glossary_terms"]:
            parts.append("")
            parts.append("Thuật ngữ xuất hiện trong cảnh (GLOSSARY.md §2):")
            for ln in bundle["glossary_terms"]:
                parts.append(f"  - {ln}")
        if bundle["glossary_characters"]:
            parts.append("")
            parts.append("Hồ sơ & xưng hô trích từ GLOSSARY.md:")
            parts.extend(bundle["glossary_characters"])
        if bundle.get("pronoun_constraints"):
            parts.append("")
            parts.append("Ràng buộc xưng hô tự động (pronoun_rules.json):")
            parts.extend(bundle["pronoun_constraints"])
        parts.extend([
            "",
            "Quy tắc định dạng: Nguồn dịch chính là tiếng Nhật (ja_c, ja_t, ja_b). Mọi ID PHẢI là object {\"t\": \"...\"} (kể cả trần thuật không có \"c\", không ghi chuỗi trần \"1\": \"...\"). Bỏ các dấu xuống dòng '\\n' ngắt dòng kỹ thuật của JP (gộp câu liền để viewer tự xuống dòng theo khoảng trắng). Dùng '…' (U+2026) và '—' (U+2014). Giữ đúng vi_c_hint cho trường 'c'.",
            json.dumps(bundle["lines"], ensure_ascii=False, indent=2),
        ])
        out_text = "\n".join(parts) + "\n"
    else:
        out_text = json.dumps(bundle, ensure_ascii=False, indent=2) + "\n"

    if args.out:
        out_path = Path(args.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with out_path.open("w", encoding="utf-8", newline="\n") as f:
            f.write(out_text)
        print(f"Đã ghi {out_path} ({bundle['line_count']} dòng).")
    else:
        sys.stdout.write(out_text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
