"""Build or render the Root Observatory stage in background Blender."""

import argparse
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))


def configure_quality(scene, direct):
    """Select the preview or quality settings for the current render."""
    scene.cycles.max_bounces = 0 if direct else 1
    scene.cycles.use_denoising = not direct
    scene.cycles.use_adaptive_sampling = not direct
    scene.cycles.use_light_tree = not direct
    scene.render.image_settings.compression = 12 if direct else 50


def configure_device(scene, device):
    """Select Metal explicitly, or use the CPU when requested."""
    import bpy

    scene.cycles.device = "CPU"
    if device == "cpu":
        return
    preferences = bpy.context.preferences.addons["cycles"].preferences
    try:
        preferences.compute_device_type = "METAL"
        preferences.get_devices()
    except (TypeError, RuntimeError) as error:
        raise RuntimeError("Cycles Metal is unavailable. Use --device cpu.") from error
    devices = [item for item in preferences.devices if item.type == "METAL"]
    if not devices:
        raise RuntimeError("No Cycles Metal device found. Use --device cpu.")
    for item in preferences.devices:
        item.use = item.type == "METAL"
    scene.cycles.device = "GPU"


def pack_portable_images():
    """Pack image data and store project-relative paths in the blend file."""
    import bpy

    bpy.ops.file.pack_all()
    for image in bpy.data.images:
        if image.filepath and not image.filepath.startswith("//"):
            path = Path(image.filepath).resolve()
            try:
                relative = path.relative_to(ROOT)
            except ValueError:
                raise ValueError(f"Image is outside the project: {path}") from None
            image.filepath_raw = "//" + relative.as_posix()
        for packed in image.packed_files:
            packed.filepath = image.filepath


def build(args):
    import bpy
    from stage import build_stage

    output = args.output.resolve()
    if output.suffix.lower() != ".blend" or (output.exists() and not args.overwrite):
        raise ValueError("Choose a new .blend output, or pass --overwrite")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = "Root Observatory"
    build_stage(scene, ROOT)
    if not args.stage_only:
        from actors import build_actors
        from effects import build_effects

        build_actors(scene, ROOT)
        build_effects(scene, ROOT)
    configure_quality(scene, args.direct)
    configure_device(scene, args.device)
    scene.cycles.samples = args.samples
    scene.frame_set(1)
    output.parent.mkdir(parents=True, exist_ok=True)
    pack_portable_images()
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True, relative_remap=False)
    print(f"Saved {output}")


def render(args):
    import bpy

    blend, output = args.blend.resolve(), args.output.resolve()
    if not blend.is_file():
        raise FileNotFoundError(blend)
    if not 1 <= args.percent <= 100 or not 1 <= args.samples <= 4096:
        raise ValueError("Invalid resolution percentage or sample count")
    if not 1 <= args.frame <= 360:
        raise ValueError("Frame must be between 1 and 360")
    if args.animation:
        if output.exists() and any(output.glob("*.png")) and not args.overwrite:
            raise ValueError("Output directory contains PNG frames. Use --overwrite to replace them.")
        output.mkdir(parents=True, exist_ok=True)
    else:
        if output.suffix.lower() != ".png" or (output.exists() and not args.overwrite):
            raise ValueError("Choose a new .png output, or pass --overwrite")
        output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=str(blend))
    scene = bpy.context.scene
    configure_quality(scene, args.direct)
    configure_device(scene, args.device)
    scene.cycles.samples = args.samples
    scene.render.resolution_percentage = args.percent
    scene.render.image_settings.file_format = "PNG"
    if args.animation:
        scene.render.filepath = str(output / "frame_")
        bpy.ops.render.render(animation=True)
    else:
        scene.frame_set(args.frame)
        scene.render.filepath = str(output)
        bpy.ops.render.render(write_still=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("build", help="Build and pack the Blender scene")
    create.add_argument("--output", required=True, type=Path)
    create.add_argument("--stage-only", action="store_true", help="Exclude actors and effects")
    draw = commands.add_parser("render", help="Render a frame or an image sequence")
    draw.add_argument("--blend", required=True, type=Path)
    draw.add_argument("--output", required=True, type=Path, help="PNG file or animation directory")
    draw.add_argument("--frame", type=int, default=1)
    draw.add_argument("--animation", action="store_true")
    for command in (create, draw):
        command.add_argument("--device", choices=("metal", "cpu"), default="metal")
        command.add_argument("--samples", type=int, default=8)
        command.add_argument("--direct", action="store_true", help="Render only direct lighting for fast previews")
        command.add_argument("--overwrite", action="store_true")
    draw.add_argument("--percent", type=int, default=100)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    try:
        if not 1 <= args.samples <= 4096:
            raise ValueError("Samples must be between 1 and 4096")
        (build if args.command == "build" else render)(args)
    except (ValueError, OSError, RuntimeError) as error:
        parser.exit(1, f"error: {error}\n")


if __name__ == "__main__":
    main()
