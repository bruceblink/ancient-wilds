#!/usr/bin/env python3
"""Check local tool availability without invoking a media provider."""

import json
from pathlib import Path
import platform
import shutil
import subprocess
import sys

from setup_video import MODEL_SHA, selected_files

ROOT = Path(__file__).resolve().parents[1]


def version(command: str, flag: str = "--version") -> dict:
    """Return the first version line, or an explicit unavailable result."""
    path = shutil.which(command)
    if not path:
        return {"available": False}
    try:
        result = subprocess.run(
            [path, flag], capture_output=True, text=True, timeout=15, check=True
        )
    except (OSError, subprocess.SubprocessError):
        return {"available": False, "path": path}
    lines = (result.stdout or result.stderr).splitlines()
    return {"available": True, "path": path, "version": lines[0] if lines else ""}


def model_status(tools: Path) -> dict:
    """Check model file presence and sizes without reading all weights."""
    try:
        metadata = json.loads((tools / "ltx-meta.json").read_text(encoding="utf-8"))
        entries = selected_files(metadata)
        missing = [
            entry["rfilename"] for entry in entries
            if not (tools / "ltx" / entry["rfilename"]).is_file()
            or (tools / "ltx" / entry["rfilename"]).stat().st_size != entry["size"]
        ]
    except (OSError, ValueError, KeyError, TypeError):
        return {"present": False, "hashVerified": False, "revision": MODEL_SHA}
    return {"present": bool(entries) and not missing, "missingOrWrongSize": missing,
            "hashVerified": False, "revision": MODEL_SHA}


def local_video_runtime(tools: Path) -> dict:
    """Check the isolated Python imports and Metal availability without inference."""
    python = tools / "i2v/bin/python"
    if not python.is_file():
        return {"available": False, "reason": "Python environment missing"}
    probe = (
        "import json, torch, diffusers; "
        "from diffusers import LTXImageToVideoPipeline; "
        "print(json.dumps({'torch': torch.__version__, 'diffusers': diffusers.__version__, "
        "'mps': torch.backends.mps.is_available()}))"
    )
    try:
        result = subprocess.run([str(python), "-c", probe], capture_output=True,
                                text=True, timeout=90, check=True)
        details = json.loads(result.stdout.splitlines()[-1])
        return {"available": True, **details}
    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
        return {"available": False, "reason": "Runtime import check failed"}


def forge_video_route() -> dict:
    """Ask Forge which native video route it can resolve without generation."""
    route = ROOT / ".tools/forge/skills/generate2dmedia/scripts/route_media.py"
    if not route.is_file():
        return {"status": "missing-forge"}
    try:
        result = subprocess.run([sys.executable, str(route), "resolve", "--kind", "video"],
                                capture_output=True, text=True, timeout=30)
        return json.loads(result.stdout)
    except (OSError, subprocess.SubprocessError, ValueError):
        return {"status": "check-failed"}


def main() -> None:
    import os

    # Prefer the project tools for this check without changing the caller's PATH.
    os.environ["PATH"] = str(ROOT / ".venv/bin") + os.pathsep + os.environ["PATH"]
    checks = {
        "python": version(str(ROOT / ".venv/bin/python")),
        "node": version("node"),
        "ffmpeg": version("ffmpeg", "-version"),
        "ffprobe": version("ffprobe", "-version"),
        "blender": version("blender"),
    }
    forge = ROOT / ".tools/forge/skills/generate2dmedia/scripts/forge_doctor.py"
    tools = ROOT / ".tools"
    print(json.dumps({"platform": platform.platform(), "tools": checks,
                      "forgeDoctorPresent": forge.is_file(),
                      "forgeNativeVideo": forge_video_route(),
                      "localVideo": {"runtime": local_video_runtime(tools),
                                     "model": model_status(tools)}}, indent=2))


if __name__ == "__main__":
    main()
