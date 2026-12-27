#!/usr/bin/env python3
"""Install the pinned Forge checkout and local tools inside this project."""

import io
import os
from pathlib import Path, PurePosixPath
import platform
import shutil
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / ".tools"
SHA = "dfdb45086a2a660443215f5780d73c1b0bae401a"
REPOSITORY = "0x0funky/agent-sprite-forge"


def archive_path(name: str) -> Path | None:
    """Strip the archive's single root directory and reject traversal."""
    parts = PurePosixPath(name).parts
    if not parts or name.startswith("/") or ".." in parts or "\\" in name:
        raise ValueError("Invalid archive path")
    return Path(*parts[1:]) if len(parts) > 1 else None


def extract_checkout(data: bytes, destination: Path) -> None:
    """Extract regular files and directories only into a new directory."""
    destination.mkdir()
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        for member in archive:
            relative = archive_path(member.name)
            if relative is None:
                continue
            target = destination / relative
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            elif member.isfile():
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(member) as source, target.open("wb") as output:
                    shutil.copyfileobj(source, output)
                target.chmod(member.mode & 0o777)
            else:
                raise ValueError("Archive contains an unsupported entry")


def run(*args: str) -> None:
    subprocess.run(args, cwd=ROOT, check=True)


def main() -> None:
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        raise SystemExit("This setup pins a macOS ARM64 ffprobe binary.")
    for command in ("gh", "uv", "npm"):
        if not shutil.which(command):
            raise SystemExit(f"Missing required command: {command}")
    if TOOLS.exists() or (ROOT / ".venv").exists():
        raise SystemExit("Local tools already exist. Inspect them before setting up a new installation.")
    TOOLS.mkdir()
    archive = subprocess.run(
        ["gh", "api", f"repos/{REPOSITORY}/tarball/{SHA}"],
        cwd=ROOT, check=True, stdout=subprocess.PIPE,
    ).stdout
    extract_checkout(archive, TOOLS / "forge")
    run("uv", "venv", "--python", "python3", ".venv")
    run("uv", "pip", "install", "--python", ".venv/bin/python",
        "-r", ".tools/forge/requirements.txt", "imageio-ffmpeg==0.8.2",
        "numpy==2.5.5", "Pillow==13.0.0", "scipy==1.18.1")
    run("npm", "install", "--prefix", ".tools/media", "--no-audit", "--no-fund",
        "--ignore-scripts", "@ffprobe-installer/darwin-arm64@5.0.1")
    ffmpeg = subprocess.check_output([
        ".venv/bin/python", "-c",
        "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())",
    ], cwd=ROOT, text=True).strip()
    probe = TOOLS / "media/node_modules/@ffprobe-installer/darwin-arm64/ffprobe"
    probe.chmod(probe.stat().st_mode | 0o100)
    (ROOT / ".venv/bin/ffmpeg").symlink_to(ffmpeg)
    (ROOT / ".venv/bin/ffprobe").symlink_to(probe)


if __name__ == "__main__":
    main()
