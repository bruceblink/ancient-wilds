#!/usr/bin/env python3
"""Record the inputs, processing and file hashes for the G3 motion studies."""

import hashlib
import json
from pathlib import Path
import shutil

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
REQUESTS = "assets/source/motion/requests.json"
REQUESTS_V2 = "assets/source/motion-v2/requests.json"
OUTPUT = ROOT / "assets/motion-provenance.json"
# The user approved the motion files in this commit. The fingerprint covers
# runtime files, source sheets, their inputs, and both generation request files.
APPROVED_COMMIT = "1905e96ef097b6058e7363c1e5aee008c7f6ca8f"
APPROVED_FINGERPRINT = "37ecee6e169ccf256c27953d93d9dc8bffe8f6bb5f28fd38ee9de295d1bb6000"


def describe(path):
    """Describe a project file using a portable path and content hash."""
    file = ROOT / path
    digest = hashlib.sha256()
    with file.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    result = {"path": file.relative_to(ROOT).as_posix(), "sha256": digest.hexdigest(),
              "bytes": file.stat().st_size}
    if file.suffix.lower() in (".png", ".webp"):
        with Image.open(file) as image:
            result["size"] = list(image.size)
    return result


def describe_sheets(request_file, source_directory):
    """Record each generated image and its actual referenced inputs."""
    requests = json.loads((ROOT / request_file).read_text(encoding="utf-8"))
    sheets = []
    for key, request in requests.items():
        sheets.append({
            **describe(f"{source_directory}/{key}.png"),
            "art_source": "host_image", "model": None, "estimateUsd": None,
            "promptFile": request_file, "promptKey": key,
            "inputs": [describe(path) for path in request["referenced_image_paths"]],
            "review": "动作评审中", "license": "生成服务条款和参考图使用许可待核实",
        })
    return sheets


def motion_fingerprint(manifest, request_records):
    """Hash file identities independently of review labels and record ordering."""
    records = list(request_records)
    for field in ("approvedStills", "runtimeFiles", "poseSheets", "poseSheetsV2"):
        for record in manifest[field]:
            records.append(record)
            records.extend(record.get("inputs", []))
    identities = sorted({(record["path"], record["sha256"]) for record in records})
    data = json.dumps(identities, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def approval_for(fingerprint):
    """Approval applies only to the exact files the user reviewed."""
    return {
        "commit": APPROVED_COMMIT,
        "fingerprint": APPROVED_FINGERPRINT,
        "matchesCurrent": fingerprint == APPROVED_FINGERPRINT,
    }


def main():
    sheets = describe_sheets(REQUESTS, "assets/source/motion")
    sheets_v2 = describe_sheets(REQUESTS_V2, "assets/source/motion-v2")
    approved = [
        describe(path.relative_to(ROOT))
        for path in sorted((ROOT / "assets/intermediate/approved").rglob("*"))
        if path.is_file()
    ]
    studies = []
    for actor in ("cen", "mingfan"):
        base = f"assets/source/motion/studies/{actor}"
        metadata = json.loads((ROOT / f"{base}.json").read_text(encoding="utf-8"))
        report_dir = ROOT / f".tools/{actor}-review"
        report_path = ROOT / f"experiments/motion/ltx-triage-{actor}.json"
        if not report_path.is_file() and (report_dir / "raw-triage.json").is_file():
            shutil.copyfile(report_dir / "raw-triage.json", report_path)
        studies.append({
            "video": describe(f"{base}.mp4"), "record": describe(f"{base}.json"),
            "input": describe(f"assets/intermediate/approved/{actor}/master.png"),
            "triage": describe(report_path.relative_to(ROOT)),
            "route": metadata["route"], "model": metadata["model"],
            "revision": metadata["revision"], "review": "试片未采用",
        })
    clips = [
        describe(path.relative_to(ROOT))
        for path in sorted((ROOT / "assets/runtime/motion").rglob("*"))
        if path.is_file()
    ]
    manifest = {
        "schemaVersion": 1,
        "approvedStills": approved, "studies": studies, "poseSheets": sheets, "poseSheetsV2": sheets_v2,
        "runtimeFiles": clips,
        "processing": "scripts/pack_motion.py 读取 scripts/motion.json，清理透明杂点，统一缩放并导出 WebP 和 clip.json",
    }
    fingerprint = motion_fingerprint(manifest, [describe(REQUESTS), describe(REQUESTS_V2)])
    manifest["approval"] = approval_for(fingerprint)
    matches = manifest["approval"]["matchesCurrent"]
    manifest["status"] = "第二版动作已定稿" if matches else "动作评审中"
    for sheet in sheets:
        sheet["review"] = "第一版留档"
    if matches:
        for sheet in sheets_v2:
            sheet["review"] = "用户已确认第二版动作"
    OUTPUT.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Recorded {len(sheets) + len(sheets_v2)} pose sheets and {len(clips)} runtime files in {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
