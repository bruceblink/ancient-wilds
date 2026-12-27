#!/usr/bin/env python3
"""Generate an offline LTX image-to-video clip on Apple Metal."""

import argparse
from dataclasses import asdict, dataclass
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
MODEL = "Lightricks/LTX-Video-0.9.5"
REVISION = "e58e28c39631af4d1468ee57a853764e11c1d37e"


@dataclass(frozen=True)
class Settings:
    width: int = 320
    height: int = 192
    frames: int = 17
    steps: int = 8
    seed: int = 42
    fps: int = 8


def validate_settings(settings: Settings) -> None:
    """Check LTX spatial and temporal compression requirements."""
    if any(n < 128 or n > 768 or n % 32 for n in (settings.width, settings.height)):
        raise ValueError("Width and height must be multiples of 32 between 128 and 768")
    if not 9 <= settings.frames <= 65 or (settings.frames - 1) % 8:
        raise ValueError("Frames must be 8n+1 between 9 and 65")
    if not 1 <= settings.steps <= 50 or not 1 <= settings.fps <= 30:
        raise ValueError("Steps must be 1–50 and FPS must be 1–30")
    if not 0 <= settings.seed < 2**32:
        raise ValueError("Seed must be an unsigned 32-bit integer")


def file_hash(path: Path) -> str:
    """Hash a file without loading it entirely into memory."""
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def generate(image_path: Path, prompt: str, output: Path, settings: Settings) -> None:
    """Run the local model and publish the clip with its provenance."""
    validate_settings(settings)
    record = output.with_suffix(".json")
    if output.suffix.lower() != ".mp4" or output.exists() or record.exists():
        raise ValueError("Output must be a new .mp4 file with no existing provenance record")
    if not image_path.is_file() or not prompt.strip():
        raise ValueError("An existing input image and a nonempty prompt are required")
    model_path = ROOT / ".tools/ltx"
    if not (model_path / "model_index.json").is_file():
        raise ValueError("Local LTX model is missing")

    # Prevent network access and enable fallback for unsupported Metal operations.
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
    import torch
    from diffusers import LTXImageToVideoPipeline
    from PIL import Image, ImageOps

    if not torch.backends.mps.is_available():
        raise RuntimeError("Apple Metal (MPS) is unavailable")
    ffmpeg = ROOT / ".venv/bin/ffmpeg"
    if not ffmpeg.is_file():
        raise RuntimeError("Project FFmpeg is missing")
    with Image.open(image_path) as source:
        image = ImageOps.fit(source.convert("RGB"), (settings.width, settings.height))
    pipe = LTXImageToVideoPipeline.from_pretrained(
        str(model_path), torch_dtype=torch.bfloat16, local_files_only=True,
    ).to("mps")
    with torch.inference_mode():
        frames = pipe(
            image=image, prompt=prompt, width=settings.width, height=settings.height,
            num_frames=settings.frames, num_inference_steps=settings.steps,
            # LTX 0.9.5 uses torch.randn on the decode device directly.
            frame_rate=settings.fps, generator=torch.Generator("mps").manual_seed(settings.seed),
        ).frames[0]

    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temporary:
        clip = Path(temporary) / "clip.mp4"
        command = [
            str(ffmpeg), "-v", "error", "-f", "rawvideo", "-pixel_format", "rgb24",
            "-video_size", f"{settings.width}x{settings.height}", "-framerate", str(settings.fps),
            "-i", "pipe:0", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(clip),
        ]
        subprocess.run(command, input=b"".join(frame.convert("RGB").tobytes() for frame in frames),
                       check=True)
        metadata = {
            "model": MODEL, "revision": REVISION, "route": "local-diffusers-mps",
            "inputSha256": file_hash(image_path), "outputSha256": file_hash(clip),
            "prompt": prompt, "settings": asdict(settings), "torchVersion": torch.__version__,
            "dtype": "bfloat16", "inputFit": "center-crop",
        }
        clip.replace(output)
        record.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", type=Path, required=True)
    parser.add_argument("--prompt", required=True)
    parser.add_argument("--output", type=Path, required=True)
    for name, default in asdict(Settings()).items():
        parser.add_argument(f"--{name}", type=int, default=default)
    args = parser.parse_args()
    settings = Settings(**{name: getattr(args, name) for name in asdict(Settings())})
    try:
        generate(args.image, args.prompt, args.output, settings)
    except (ValueError, RuntimeError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"error: {error}\n")


if __name__ == "__main__":
    main()
