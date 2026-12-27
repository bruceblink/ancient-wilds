#!/usr/bin/env python3
"""Export a filtered, history-free public snapshot from the current Git HEAD."""

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / ".tools"
REFERENCE = "references/bossfight-reference.png"
REFERENCE_RECORD = "references/bossfight-reference.json"
EXCLUDED = {
    REFERENCE, "evidence/doctor.json", "evidence/doctor-final.json",
    "evidence/video-doctor.json",
}
MARKER = ".public-export.json"
PRIVATE_PATTERNS = [
    re.compile(rb"/Users/[A-Za-z0-9._-]+(?:/|$)"),
    re.compile(rb"/home/[A-Za-z0-9._-]+(?:/|$)"),
    re.compile(rb"[A-Za-z]:\\\\Users\\\\[^\\\\\s]+"),
    re.compile(rb"gh[pousr]_[A-Za-z0-9]{20,}"),
    re.compile(rb"sk-(?:proj-)?[A-Za-z0-9_-]{20,}"),
    re.compile(rb"AKIA[0-9A-Z]{16}"),
    re.compile(rb"-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----"),
    re.compile(rb"""(?i)(?:api[_-]?key|password|token)\s*["']?\s*[:=]\s*["'][^"'\n]{8,}"""),
]


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def extract_archive(destination):
    """Extract regular tracked files only, excluding private reference data."""
    process = subprocess.Popen(["git", "archive", "HEAD"], cwd=ROOT, stdout=subprocess.PIPE)
    try:
        with tarfile.open(fileobj=process.stdout, mode="r|") as archive:
            for member in archive:
                name = PurePosixPath(member.name)
                if name.is_absolute() or ".." in name.parts or "\\" in member.name:
                    raise ValueError("Unsafe archive path")
                if member.name in EXCLUDED:
                    continue
                target = destination.joinpath(*name.parts)
                if member.isdir():
                    target.mkdir(parents=True, exist_ok=True)
                elif member.isfile():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with archive.extractfile(member) as source, target.open("wb") as output:
                        shutil.copyfileobj(source, output)
                    target.chmod(member.mode & 0o777)
                else:
                    raise ValueError("Unsupported archive entry: " + member.name)
    finally:
        process.stdout.close()
        code = process.wait()
    if code:
        raise RuntimeError("git archive failed")


def redact_reference(directory):
    """Replace the private image with its source metadata in the public copy."""
    manifest_path = directory / "assets/provenance.json"
    manifest = read_json(manifest_path)
    reference = manifest["assets"][0]
    record_path = directory / REFERENCE_RECORD
    if reference["path"] == REFERENCE_RECORD:
        if not record_path.is_file() or reference["sha256"] != sha256(record_path):
            raise ValueError("Public reference metadata does not match the manifest")
        return
    if reference["path"] != REFERENCE or (directory / REFERENCE).exists():
        raise ValueError("Unexpected reference state")
    metadata = {
        "role": "analysis-reference", "source": reference["source"],
        "sourceUrl": reference["sourceUrl"], "originalSha256": reference["originalSha256"],
        "localPngSha256": reference["sha256"], "originalPath": REFERENCE,
        "imageIncluded": False, "license": reference["license"],
        "note": "原图仅保存在本地。此文件只记录来源，不能作为图像生成输入。",
    }
    record_path.parent.mkdir(parents=True, exist_ok=True)
    write_json(record_path, metadata)
    reference.update(path=REFERENCE_RECORD, sha256=sha256(record_path),
                     localPngSha256=metadata["localPngSha256"], metadataOnly=True)
    reference.pop("processing", None)
    for asset in manifest["assets"]:
        paths = asset.get("inputReferences", [])
        if REFERENCE in paths:
            asset["originalInputReferences"] = list(paths)
            asset["inputReferences"] = [REFERENCE_RECORD if p == REFERENCE else p for p in paths]
    write_json(manifest_path, manifest)
    requests_path = directory / "assets/source/g2/requests.json"
    requests = read_json(requests_path)
    for request in requests.values():
        paths = request["referenced_image_paths"]
        if REFERENCE in paths:
            request["originalReferencedImagePaths"] = list(paths)
            request["referenced_image_paths"] = [REFERENCE_RECORD if p == REFERENCE else p for p in paths]
            request["referenceAvailability"] = metadata["note"]
    write_json(requests_path, requests)
    direction = directory / "docs/art-direction.md"
    text = direction.read_text(encoding="utf-8")
    text = text.replace("参考图由用户提供，存于 `" + REFERENCE + "`。",
                        "参考图由用户提供，公开快照仅保留 `" + REFERENCE_RECORD + "` 的来源元数据。")
    direction.write_text(text.replace(REFERENCE, REFERENCE_RECORD), encoding="utf-8")


def validate_public(directory):
    """Reject excluded files, broken reference records, and common secret patterns."""
    if any((directory / path).exists() for path in EXCLUDED):
        raise ValueError("A private file remains in the snapshot")
    manifest = read_json(directory / "assets/provenance.json")
    reference = manifest["assets"][0]
    if reference["path"] != REFERENCE_RECORD or reference["sha256"] != sha256(directory / REFERENCE_RECORD):
        raise ValueError("Public reference metadata does not match the manifest")
    findings = []
    for path in directory.rglob("*"):
        if not path.is_file():
            continue
        data = path.read_bytes()
        if any(pattern.search(data) for pattern in PRIVATE_PATTERNS):
            findings.append(path.relative_to(directory).as_posix())
    if findings:
        raise ValueError("Potential private paths or credentials in: " + ", ".join(findings))


def export(destination):
    destination = destination.resolve()
    if destination == TOOLS.resolve() or not destination.is_relative_to(TOOLS.resolve()):
        raise ValueError("Output must be a directory under .tools/")
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    if destination.exists():
        marker = destination / MARKER
        if not marker.is_file() or read_json(marker).get("sourceCommit") != commit:
            raise ValueError("Existing output is not a snapshot of this HEAD. Choose a new directory.")
        validate_public(destination)
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as temporary:
        staging = Path(temporary) / "snapshot"
        staging.mkdir()
        extract_archive(staging)
        redact_reference(staging)
        write_json(staging / MARKER, {"sourceCommit": commit, "formatVersion": 1})
        validate_public(staging)
        staging.rename(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New snapshot directory under .tools/")
    args = parser.parse_args()
    try:
        export(args.output)
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"error: {error}\n")
    print("Public snapshot ready: " + str(args.output))


if __name__ == "__main__":
    main()
