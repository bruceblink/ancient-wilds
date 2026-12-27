#!/usr/bin/env python3
"""Install and verify the pinned, local LTX image-to-video environment."""

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import quote
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / ".tools"
MODEL = "Lightricks/LTX-Video-0.9.5"
MODEL_SHA = "e58e28c39631af4d1468ee57a853764e11c1d37e"
PACKAGES = (
    "torch==2.16.0", "diffusers==0.36.0", "transformers==4.57.6",
    "huggingface-hub==0.36.2", "accelerate==1.16.0", "sentencepiece==0.2.3",
    "protobuf==7.37.1", "pillow==13.0.0",
)


def selected_files(meta: dict) -> list[dict]:
    """Select model files at the pinned revision, rejecting unsafe paths."""
    if meta.get("id") != MODEL or meta.get("sha") != MODEL_SHA:
        raise ValueError("Model metadata does not match the pinned revision")
    result = []
    for entry in meta["siblings"]:
        name = entry["rfilename"]
        path = PurePosixPath(name)
        if not path.parts or path.is_absolute() or ".." in path.parts or "\\" in name:
            raise ValueError(f"Unsafe model path: {name}")
        if name.startswith((".", "media/")):
            continue
        result.append(entry)
    return result


def verify_file(path: Path, entry: dict) -> bool:
    """Check size and the Hub's LFS SHA-256 or Git blob identifier."""
    if not path.is_file() or path.stat().st_size != entry["size"]:
        return False
    if "lfs" in entry:
        digest = hashlib.sha256()
        expected = entry["lfs"]["sha256"]
    else:
        digest = hashlib.sha1(f'blob {entry["size"]}'.encode() + bytes(1))
        expected = entry["blobId"]
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest() == expected


def fetch_metadata(path: Path) -> dict:
    """Read cached metadata or obtain metadata for the immutable revision."""
    if not path.exists():
        url = f"https://huggingface.co/api/models/{MODEL}/revision/{MODEL_SHA}?blobs=true"
        with urlopen(url, timeout=60) as response:
            meta = json.load(response)
        selected_files(meta)
        path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    meta = json.loads(path.read_text(encoding="utf-8"))
    selected_files(meta)
    return meta


def download_file(directory: Path, entry: dict) -> None:
    """Reuse verified files and publish downloads only after integrity checks."""
    name = entry["rfilename"]
    destination = directory / name
    if verify_file(destination, entry):
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    url = f"https://huggingface.co/{MODEL}/resolve/{MODEL_SHA}/{quote(name)}?download=true"
    with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as temp:
        temporary = Path(temp.name)
        try:
            with urlopen(url, timeout=120) as response:
                shutil.copyfileobj(response, temp, 1024 * 1024)
            temp.flush()
            if not verify_file(temporary, entry):
                raise ValueError(f"Downloaded file failed verification: {name}")
        except BaseException:
            temporary.unlink(missing_ok=True)
            raise
    temporary.replace(destination)


def install_environment() -> None:
    """Create the isolated environment and install pinned binary wheels."""
    environment = TOOLS / "i2v"
    if not (environment / "bin/python").exists():
        subprocess.run(["uv", "venv", "--python", sys.executable, str(environment)], check=True)
    subprocess.run([
        "uv", "pip", "install", "--python", str(environment / "bin/python"),
        "--only-binary", ":all:", *PACKAGES,
    ], check=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-only", action="store_true", help="Check local files without downloads or installation")
    args = parser.parse_args()
    metadata = TOOLS / "ltx-meta.json"
    if args.verify_only and not metadata.is_file():
        print("Model metadata is missing", file=sys.stderr)
        return 1
    TOOLS.mkdir(parents=True, exist_ok=True)
    entries = selected_files(fetch_metadata(metadata))
    if not args.verify_only:
        install_environment()
        for entry in entries:
            download_file(TOOLS / "ltx", entry)
    failed = [e["rfilename"] for e in entries if not verify_file(TOOLS / "ltx" / e["rfilename"], e)]
    print(json.dumps({"model": MODEL, "revision": MODEL_SHA, "files": len(entries),
                      "invalid": failed}, indent=2))
    return int(bool(failed))


if __name__ == "__main__":
    raise SystemExit(main())
