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
from zipfile import ZipFile, ZIP_DEFLATED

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


def add_tree(archive, source, destination, pattern="*"):
    for file in sorted(source.rglob(pattern)):
        if file.is_file():
            relative = file.relative_to(source).as_posix()
            archive.write(file, f"{destination}/{relative}")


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


def build(version, seven_zip):
    if re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version) is None:
        raise ValueError("Use a numeric version such as 0.2.0")
    executable = OUT / "publish/ReCollectioN.exe"
    dist = ROOT / "viewer/dist"
    content = ROOT / "content/i18n"
    for path in (executable, dist / "index.html", content / "manifest.json"):
        if not path.is_file():
            raise FileNotFoundError(path)
    fetch_dependencies()

    with TemporaryDirectory(prefix="pack-", dir=OUT) as tmp:
        work = Path(tmp)
        fonts = work / "fonts"
        build_fonts(DOWNLOADS, fonts)
        extractor = work / "seven-zip"
        subprocess.run([
            str(seven_zip), "e", "-y", "-bso0", "-bsp0", f"-o{extractor}",
            str(DOWNLOADS / "7z2606-extra.7z"), "x64/7za.exe", "License.txt",
        ], check=True)

        add_on = work / f"ReCollectioN-AddOn-{version}.zip"
        with ZipFile(add_on, "w", ZIP_DEFLATED, compresslevel=6) as archive:
            add_tree(archive, dist, "viewer/dist")
            add_tree(archive, content, "Update/i18n", "*.json")
            add_tree(archive, fonts, "Update/fonts")
        feed = {
            "base": json.loads((ROOT / "release/base.json").read_bytes()),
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
            archive.writestr("feed.json", json.dumps(feed, indent=2) + "\n")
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
    parser.add_argument("--version", default="0.2.0")
    parser.add_argument("--seven-zip", type=Path, required=True)
    args = parser.parse_args()
    build(args.version, args.seven_zip)
