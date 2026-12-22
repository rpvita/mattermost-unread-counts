#!/usr/bin/env python3
"""Build the webapp-only Mattermost plugin bundle (deterministic, no network).

Outputs dist/plugin/ (unpacked bundle), dist/mattermost-unread-counts-<version>.tar.gz
and dist/SHA256SUMS. Uses only the Python standard library.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import json
import shutil
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
DIST = ROOT / "dist"
PLUGIN_ID = "io.github.rpvita.unreadcounts"
VERSION = "0.1.0"
REPO_URL = "https://github.com/rpvita/mattermost-unread-counts"
ICON_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">'
    '<rect x="2" y="4" width="20" height="16" rx="4" fill="#1e325c"/>'
    '<circle cx="17" cy="8" r="4" fill="#ff5a5f"/>'
    '<text x="17" y="10.4" font-family="sans-serif" font-size="5" font-weight="700" '
    'text-anchor="middle" fill="#fff">1</text></svg>\n'
)


def build() -> Path:
    DIST.mkdir(parents=True, exist_ok=True)
    bundle_dir = DIST / "plugin"
    if bundle_dir.exists():
        shutil.rmtree(bundle_dir)
    (bundle_dir / "webapp" / "dist").mkdir(parents=True)
    (bundle_dir / "assets").mkdir(parents=True)

    model = (SRC / "model.js").read_text(encoding="utf-8")
    plugin = (SRC / "plugin.js").read_text(encoding="utf-8")
    header = "/*! Mattermost unread counts v%s | Mattermost 12.2.0 | built by scripts/build.py */\n" % VERSION
    main_js = header + model + "\n" + plugin
    (bundle_dir / "webapp" / "dist" / "main.js").write_text(main_js, encoding="utf-8")

    manifest = {
        "id": PLUGIN_ID,
        "name": "Mattermost Unread Counts",
        "description": "Per-channel and DM numeric unread message counts (including followed collapsed-thread replies) plus an aggregate Threads unread reply count, using the current user's own scoped unread data only.",
        "homepage_url": REPO_URL,
        "support_url": REPO_URL + "/issues",
        "icon_path": "assets/icon.svg",
        "version": VERSION,
        "min_server_version": "12.2.0",
        "webapp": {"bundle_path": "webapp/dist/main.js"},
        "props": {
            "version_pin": "Mattermost Team Edition 12.2.0 / CollapsedThreads=always_on",
            "user_toggle": "localStorage unreadCounts.enabled (Main Menu > Toggle unread message counts)",
        },
    }
    (bundle_dir / "plugin.json").write_text(json.dumps(manifest, indent=4) + "\n", encoding="utf-8")
    (bundle_dir / "assets" / "icon.svg").write_text(ICON_SVG, encoding="utf-8")

    tar_path = DIST / f"mattermost-unread-counts-{VERSION}.tar.gz"
    raw_tar = io.BytesIO()
    with tarfile.open(fileobj=raw_tar, mode="w", format=tarfile.GNU_FORMAT) as tf:
        for path in sorted(bundle_dir.rglob("*")):
            if path.is_file():
                arcname = path.relative_to(bundle_dir).as_posix()
                info = tf.gettarinfo(str(path), arcname=arcname)
                info.uid = 0
                info.gid = 0
                info.uname = ""
                info.gname = ""
                info.mtime = 0
                info.mode = 0o644
                with path.open("rb") as fh:
                    tf.addfile(info, fh)
    with tar_path.open("wb") as fh:
        with gzip.GzipFile(filename="", mode="wb", fileobj=fh, mtime=0, compresslevel=9) as gz:
            gz.write(raw_tar.getvalue())

    digest = hashlib.sha256(tar_path.read_bytes()).hexdigest()
    (DIST / "SHA256SUMS").write_text(f"{digest}  {tar_path.name}\n", encoding="utf-8")
    return tar_path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--print-tar", action="store_true")
    args = parser.parse_args()
    result = build()
    if args.print_tar:
        print(result)
    else:
        print(f"built {result} ({result.stat().st_size} bytes)")
        print((DIST / "SHA256SUMS").read_text(encoding="utf-8"), end="")
