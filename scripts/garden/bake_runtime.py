"""Bake the approved garden's static layers for the browser renderer.

Run with Blender in background mode. The foreground remains a separate image.
"""

import argparse
import sys
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "garden"))
from stage import build_stage
from render import configure_device, configure_quality


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    scene = bpy.context.scene
    build_stage(scene, ROOT)
    bpy.data.objects["Near foliage"].hide_render = True
    scene.frame_set(180)
    configure_quality(scene, direct=True)
    configure_device(scene, "metal")
    scene.cycles.samples = 16
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(args.output.resolve())
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
