#!/usr/bin/env python3
"""Validate and export the 360-frame Garden preview and provenance."""

import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile
import zlib

ROOT = Path(__file__).resolve().parents[2]
FRAME_COUNT = 360
FRAME_SIZE = (1920, 1080)
FPS = 30
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def png_size(path):
    """Read PNG dimensions from its signature and IHDR."""
    with path.open("rb") as source:
        header = source.read(24)
    if len(header) != 24 or header[:8] != PNG_SIGNATURE or header[12:16] != b"IHDR":
        raise ValueError(f"Invalid PNG header: {path.name}")
    return struct.unpack(">II", header[16:24])


def strip_file_text_chunks(data):
    """Remove only File text chunks while preserving all other PNG bytes."""
    if not data.startswith(PNG_SIGNATURE):
        raise ValueError("Invalid PNG signature")
    result = bytearray(PNG_SIGNATURE)
    position = len(PNG_SIGNATURE)
    while position < len(data):
        if position + 12 > len(data):
            raise ValueError("Truncated PNG chunk")
        length = struct.unpack_from(">I", data, position)[0]
        end = position + 12 + length
        if end > len(data):
            raise ValueError("Truncated PNG chunk")
        kind = data[position + 4:position + 8]
        payload = data[position + 8:end - 4]
        checksum = struct.unpack_from(">I", data, end - 4)[0]
        if zlib.crc32(kind + payload) != checksum:
            raise ValueError("Invalid PNG chunk checksum")
        private = kind in (b"tEXt", b"iTXt", b"zTXt") and payload.startswith(b"File\x00")
        if not private:
            result.extend(data[position:end])
        position = end
        if kind == b"IEND":
            if position != len(data):
                raise ValueError("Unexpected data after PNG end")
            return bytes(result)
    raise ValueError("Missing PNG end chunk")


def validate_sequence(folder, count=FRAME_COUNT, size=FRAME_SIZE):
    """Require one correctly sized PNG for each Blender frame number."""
    expected = [folder / f"frame_{i:04}.png" for i in range(1, count + 1)]
    found = set(folder.glob("*.png"))
    if found != set(expected):
        missing = sorted(p.name for p in set(expected) - found)
        extra = sorted(p.name for p in found - set(expected))
        raise ValueError(f"Frame sequence mismatch. Missing {missing}, extra {extra}")
    for frame in expected:
        if png_size(frame) != size:
            raise ValueError(f"Unexpected dimensions: {frame.name}")
    return expected


def validate_probe(probe):
    """Require a silent H.264 High video with the requested frame geometry."""
    streams = probe.get("streams", [])
    if len(streams) != 1:
        raise ValueError("Video must contain exactly one stream and no audio")
    stream = streams[0]
    expected = {"codec_type": "video", "codec_name": "h264", "profile": "High",
                "width": FRAME_SIZE[0], "height": FRAME_SIZE[1], "pix_fmt": "yuv420p",
                "r_frame_rate": "30/1", "avg_frame_rate": "30/1", "nb_frames": "360"}
    for field, value in expected.items():
        if stream.get(field) != value:
            raise ValueError(f"Unexpected video {field}: {stream.get(field)}")
    if "duration" in stream and abs(float(stream["duration"]) - 12) > 1 / FPS:
        raise ValueError(f"Unexpected video duration: {stream['duration']}")
    return {key: stream[key] for key in expected} | {"durationSeconds": 12}


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def describe(path, name=None):
    """Record project-relative paths only."""
    path = Path(path).resolve()
    relative = Path(name).as_posix() if name else path.relative_to(ROOT).as_posix()
    if Path(relative).is_absolute() or ".." in Path(relative).parts:
        raise ValueError("Provenance paths must be project relative")
    return {"path": relative, "sha256": sha256(path), "bytes": path.stat().st_size}


def sequence_digest(frames):
    """Hash the ordered binary SHA-256 digests of the rendered PNG files."""
    digest = hashlib.sha256()
    for frame in frames:
        digest.update(bytes.fromhex(sha256(frame)))
    return digest.hexdigest()


def encode(frames, output):
    ffmpeg = ROOT / ".venv/bin/ffmpeg"
    subprocess.run([
        str(ffmpeg), "-v", "error", "-xerror", "-framerate", str(FPS),
        "-start_number", "1", "-i", str(frames[0].parent / "frame_%04d.png"),
        "-frames:v", str(FRAME_COUNT), "-an", "-c:v", "libx264", "-profile:v", "high",
        "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", str(output),
    ], check=True)


def probe_video(path):
    result = subprocess.run([
        str(ROOT / ".venv/bin/ffprobe"), "-v", "error", "-show_streams", "-of", "json", str(path),
    ], capture_output=True, text=True, check=True)
    return validate_probe(json.loads(result.stdout))


def source_records():
    requests_path = ROOT / "assets/source/garden/requests.json"
    requests = json.loads(requests_path.read_text(encoding="utf-8"))
    layers = []
    for name, request in requests.items():
        inputs = []
        for path in request["referenced_image_paths"]:
            inputs.append(describe(ROOT / path))
        layers.append({
            "name": name, "art_source": "host_image", "model": None, "estimateUsd": None,
            "image": describe(ROOT / f"assets/source/garden/{name}.png"),
            "prompt": request["prompt"], "transparentBackground": request["transparent_background"],
            "inputs": inputs, "license": "生成服务条款和参考图使用许可待核实",
        })
    return {"approvedPainting": describe(ROOT / "assets/source/g3/garden.png"),
            "requests": describe(requests_path), "layers": layers,
            "motionIndex": describe(ROOT / "assets/motion-provenance.json")}


def export(frames, preview_frame, overwrite=False):
    if not 1 <= preview_frame <= FRAME_COUNT:
        raise ValueError("Preview frame must be between 1 and 360")
    outputs = [ROOT / "evidence/g3-garden.mp4", ROOT / "evidence/g3-garden.png",
               ROOT / "assets/garden-provenance.json"]
    if not overwrite and any(path.exists() for path in outputs):
        raise ValueError("Output exists. Use --overwrite to replace the preview and manifest.")
    source = source_records()
    sequence = validate_sequence(frames)
    sequence_hash = sequence_digest(sequence)
    outputs[0].parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=outputs[0].parent) as temporary:
        temp = Path(temporary)
        video, preview, manifest = temp / "video.mp4", temp / "preview.png", temp / "manifest.json"
        encode(sequence, video)
        probe = probe_video(video)
        preview.write_bytes(strip_file_text_chunks(sequence[preview_frame - 1].read_bytes()))
        record = {
            "schemaVersion": 1, "status": "G3 场景预演，等待用户评审",
            "sources": source,
            "buildScripts": [describe(ROOT / f"scripts/garden/{name}.py")
                             for name in ("stage", "actors", "effects", "render", "finish")],
            "sequence": {"frames": FRAME_COUNT, "width": FRAME_SIZE[0], "height": FRAME_SIZE[1],
                         "fps": FPS, "sha256": sequence_hash,
                         "hashMethod": "SHA-256 of concatenated binary PNG SHA-256 digests in frame order"},
            "video": {**describe(video, outputs[0].relative_to(ROOT)), "probe": probe,
                      "encoding": "H.264 High, CRF 16, yuv420p, faststart, no audio"},
            "preview": {**describe(preview, outputs[1].relative_to(ROOT)), "frame": preview_frame,
                        "removedTextKeyword": "File"},
        }
        manifest.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        for path in outputs:
            path.parent.mkdir(parents=True, exist_ok=True)
        for source_file, destination in zip((video, preview, manifest), outputs):
            source_file.replace(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frames", type=Path, default=ROOT / ".tools/garden/frames")
    parser.add_argument("--preview-frame", type=int, default=69)
    parser.add_argument("--overwrite", action="store_true")
    args = parser.parse_args()
    try:
        export(args.frames.resolve(), args.preview_frame, args.overwrite)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        parser.exit(1, f"error: {error}\n")
    print("Exported evidence/g3-garden.mp4, evidence/g3-garden.png and assets/garden-provenance.json")


if __name__ == "__main__":
    main()
