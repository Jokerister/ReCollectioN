"""Create the add-on and friend installer archives from a clean build."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED, ZIP_STORED

from build_fonts import build_fonts


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "out"
DOWNLOADS = OUT / "downloads"
RUNTIME_VERSION = "8.0.34"
WEBVIEW2_VERSION = "1.0.3856.49"
SEVEN_ZIP_VERSION = "26.06"


def sha256(path):
    with path.open("rb") as data:
        return hashlib.file_digest(data, "sha256").hexdigest()


def fetch_dependencies():
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    dependencies = json.loads((ROOT / "release/dependencies.json").read_bytes())
    for item in dependencies:
        path = DOWNLOADS / item["name"]
        if path.is_file() and sha256(path) == item["sha256"]:
            continue
        urls = [item["url"]]
        if path.name.startswith("7z"):
            urls.append("https://www.7-zip.org/a/" + path.name)
        for url in urls:
            try:
                request = Request(url, headers={"User-Agent": "ReCollectioN release builder"})
                with urlopen(request, timeout=45) as response, path.open("wb") as output:
                    shutil.copyfileobj(response, output)
                if sha256(path) != item["sha256"]:
                    raise ValueError(f"Checksum mismatch for {path.name}")
                break
            except OSError:
                if url == urls[-1]:
                    raise


def add_tree(archive, source, destination, pattern="*", compress_type=ZIP_DEFLATED):
    for file in sorted(source.rglob(pattern)):
        if file.is_file():
            relative = file.relative_to(source).as_posix()
            archive.write(file, f"{destination}/{relative}", compress_type=compress_type)


def add_dependency_notices(archive):
    modules = ROOT / "viewer/node_modules"
    for path in sorted(modules.rglob("package.json")):
        folder = path.parent
        if folder.parent.name != "node_modules" and not (
            folder.parent.name.startswith("@") and folder.parent.parent.name == "node_modules"
        ):
            continue
        for pattern in ("LICENSE*", "LICENCE*", "NOTICE*"):
            for license_file in folder.glob(pattern):
                if license_file.is_file():
                    relative = license_file.relative_to(modules).as_posix()
                    archive.write(license_file, f"Notices/npm/{relative}")

    packages = Path(os.environ.get("NUGET_PACKAGES", Path.home() / ".nuget/packages"))
    for name, version in (
        ("microsoft.netcore.app.runtime.win-x64", RUNTIME_VERSION),
        ("microsoft.windowsdesktop.app.runtime.win-x64", RUNTIME_VERSION),
        ("microsoft.aspnetcore.app.runtime.win-x64", RUNTIME_VERSION),
        ("microsoft.web.webview2", WEBVIEW2_VERSION),
    ):
        folder = packages / name / version
        for file in sorted(folder.iterdir()) if folder.is_dir() else []:
            if file.is_file() and re.search(r"license|notice", file.name, re.I):
                archive.write(file, f"Notices/nuget/{name}/{file.name}")


def build_browser_bundle(add_on, version):
    bundle = OUT / f"ReCollectioN-{version}-macOS-Linux-Browser.zip"
    with TemporaryDirectory(prefix="browser-", dir=OUT) as directory:
        temp = Path(directory) / bundle.name
        with ZipFile(add_on) as source, ZipFile(temp, "w", ZIP_DEFLATED, compresslevel=6) as archive:
            for entry in source.infolist():
                archive.writestr(entry, source.read(entry))
            archive.write(ROOT / "release" / "base.json", "base.json")
            for name in ("Play-in-browser.bat", "browser-launch.cjs"):
                archive.write(ROOT / "tools" / name, name)
            for script in ("Play-on-macOS.command", "Play-on-Linux-SteamDeck.sh"):
                raw = (ROOT / "tools" / script).read_bytes().replace(b"\r\n", b"\n")
                info = ZipInfo(script)
                info.create_system = 3
                info.external_attr = (0o100755 << 16)
                info.compress_type = ZIP_DEFLATED
                archive.writestr(info, raw)
            for name in ("README.md", "THIRD-PARTY.md"):
                archive.write(ROOT / name, name)
            for license_file in sorted(DOWNLOADS.glob("OFL-*.txt")):
                archive.write(license_file, f"Notices/fonts/{license_file.name}")
            add_dependency_notices(archive)
        os.replace(temp, bundle)
    bundle.with_suffix(".zip.sha256").write_text(f"{sha256(bundle)}  {bundle.name}\n", encoding="ascii")
    return bundle


def build(
    version,
    seven_zip=None,
    update_url=None,
    release_base_url=None,
    addon_only=False,
    keep_launcher_json=None,
    migrate_url=None,
    android_apk=None,
    notice_json=None,
):
    if re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version) is None:
        raise ValueError("Use a numeric version such as 0.3.0")
    if not addon_only and seven_zip is None:
        raise ValueError("--seven-zip is required unless --addon-only is set")

    executable = OUT / "publish/ReCollectioN.exe"
    dist = ROOT / "viewer/dist"
    content = ROOT / "content/i18n"
    required = [dist / "index.html", content / "manifest.json"]
    if not addon_only:
        required.append(executable)
    for path in required:
        if not path.is_file():
            raise FileNotFoundError(path)
    fetch_dependencies()

    base_data = json.loads((ROOT / "release/base.json").read_bytes())

    with TemporaryDirectory(prefix="pack-", dir=OUT) as tmp:
        work = Path(tmp)
        fonts = work / "fonts"
        build_fonts(DOWNLOADS, fonts)

        add_on = work / f"ReCollectioN-AddOn-{version}.zip"
        with ZipFile(add_on, "w", ZIP_DEFLATED, compresslevel=6) as archive:
            add_tree(archive, dist, "viewer/dist")
            add_tree(archive, content, "Update/i18n", "*.json")
            add_tree(archive, fonts, "Update/fonts")
        add_on_out = OUT / add_on.name
        shutil.copy2(add_on, add_on_out)
        if not addon_only:
            print(build_browser_bundle(add_on_out, version))

        launcher_out = None
        if not addon_only:
            launcher_zip = work / f"ReCollectioN-Launcher-{version}.zip"
            with ZipFile(launcher_zip, "w", ZIP_DEFLATED, compresslevel=6) as archive:
                archive.write(executable, executable.name)
            launcher_out = OUT / launcher_zip.name
            shutil.copy2(launcher_zip, launcher_out)

        if release_base_url:
            base_url = release_base_url.rstrip("/")
            remote_feed = {
                "base": base_data,
                "addOn": {
                    "version": version,
                    "archive": {
                        "name": add_on_out.name,
                        "url": f"{base_url}/{add_on_out.name}",
                        "size": add_on_out.stat().st_size,
                        "sha256": sha256(add_on_out),
                    },
                },
            }
            if launcher_out is not None:
                remote_feed["launcher"] = {
                    "version": version,
                    "archive": {
                        "name": launcher_out.name,
                        "url": f"{base_url}/{launcher_out.name}",
                        "size": launcher_out.stat().st_size,
                        "sha256": sha256(launcher_out),
                    },
                }
            elif keep_launcher_json and keep_launcher_json.is_file():
                kept = json.loads(keep_launcher_json.read_text(encoding="utf-8-sig"))
                if kept:
                    remote_feed["launcher"] = kept
            if migrate_url:
                remote_feed["updateUrl"] = migrate_url.strip()
            if android_apk is not None:
                apk_path = Path(android_apk)
                if not apk_path.is_file():
                    raise FileNotFoundError(apk_path)
                ns = "{http://schemas.android.com/apk/res/android}"
                manifest = ET.parse(ROOT / "android/AndroidManifest.xml").getroot()
                android_version = manifest.attrib[f"{ns}versionName"]
                android_version_code = int(manifest.attrib[f"{ns}versionCode"])
                expected_apk_name = f"ReCollectioN-Android-{android_version}.apk"
                if apk_path.name != expected_apk_name:
                    raise ValueError(f"Expected APK filename {expected_apk_name}, got {apk_path.name}")
                remote_feed["android"] = {
                    "version": android_version,
                    "versionCode": android_version_code,
                    "archive": {
                        "name": apk_path.name,
                        "url": f"{base_url}/{apk_path.name}",
                        "size": apk_path.stat().st_size,
                        "sha256": sha256(apk_path),
                    },
                }
            if notice_json is not None:
                notice_path = Path(notice_json)
                if not notice_path.is_file():
                    raise FileNotFoundError(notice_path)
                remote_feed["notice"] = json.loads(notice_path.read_text(encoding="utf-8-sig"))
            remote_path = work / "feed-remote.json"
            remote_path.write_text(json.dumps(remote_feed, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            os.replace(remote_path, OUT / remote_path.name)

        if addon_only:
            print(add_on_out)
            return

        extractor = work / "seven-zip"
        subprocess.run([
            str(seven_zip), "e", "-y", "-bso0", "-bsp0", f"-o{extractor}",
            str(DOWNLOADS / "7z2606-extra.7z"), "x64/7za.exe", "License.txt",
        ], check=True)

        feed = {
            "base": base_data,
            "addOn": {"version": version, "archive": {
                "name": add_on.name, "url": f"Packages/{add_on.name}",
                "size": add_on.stat().st_size, "sha256": sha256(add_on),
            }},
        }

        bundle = f"ReCollectioN-{version}-win-x64.zip"
        with ZipFile(work / bundle, "w", ZIP_DEFLATED, compresslevel=6) as archive:
            archive.write(executable, executable.name)
            archive.write(add_on, f"Packages/{add_on.name}", compress_type=0)
            archive.write(ROOT / "README.md", "README.md")
            archive.write(ROOT / "THIRD-PARTY.md", "THIRD-PARTY.md")
            archive.writestr("feed.json", json.dumps(feed, indent=2, ensure_ascii=False) + "\n")
            if update_url:
                archive.writestr("update-url.txt", update_url.strip() + "\n")
            archive.write(extractor / "7za.exe", "Tools/7-Zip/7za.exe")
            archive.write(extractor / "License.txt", "Tools/7-Zip/License.txt")
            vendor_source = DOWNLOADS / "7z2606-src.tar.xz"
            archive.write(vendor_source, f"Tools/7-Zip/{vendor_source.name}", compress_type=0)
            for file in sorted(DOWNLOADS.glob("OFL-*.txt")):
                archive.write(file, f"Notices/fonts/{file.name}")
            add_dependency_notices(archive)
        os.replace(work / bundle, OUT / bundle)

    final = OUT / bundle
    final.with_suffix(".zip.sha256").write_text(f"{sha256(final)}  {final.name}\n", encoding="ascii")
    print(final)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", default="0.3.0")
    parser.add_argument("--seven-zip", type=Path)
    parser.add_argument("--update-url")
    parser.add_argument("--release-base-url")
    parser.add_argument("--addon-only", action="store_true")
    parser.add_argument("--keep-launcher-json", type=Path)
    parser.add_argument("--migrate-url")
    parser.add_argument("--android-apk", type=Path)
    parser.add_argument("--notice-json", type=Path)
    args = parser.parse_args()
    build(
        args.version,
        seven_zip=args.seven_zip,
        update_url=args.update_url,
        release_base_url=args.release_base_url,
        addon_only=args.addon_only,
        keep_launcher_json=args.keep_launcher_json,
        migrate_url=args.migrate_url,
        android_apk=args.android_apk,
        notice_json=args.notice_json,
    )
