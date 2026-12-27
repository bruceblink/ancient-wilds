#!/usr/bin/env python3
"""Create a numbered comparison of the three G2 style candidates."""

import argparse
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
LAY = ROOT / ".tools/forge/skills/generate2dmap/scripts/scene_words.py"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New PNG file to create")
    args = parser.parse_args()
    output = args.output.resolve()
    if output.suffix.lower() != ".png" or output.exists():
        parser.error("output must be a new PNG file")
    if not LAY.is_file():
        parser.error("local Forge is missing; run scripts/forge_setup.py")
    command = [sys.executable, str(LAY), "lay", "--wide", "540",
               "--columns", "3", "--output", str(output)]
    for number, name in enumerate(("D", "E", "F"), start=1):
        image = ROOT / "assets/source/g2" / f"{name}.png"
        if not image.is_file():
            parser.error(f"missing candidate {name}")
        command.extend(("--picture", f"{number} - {name}={image}"))
    subprocess.run(command, cwd=ROOT, check=True)


if __name__ == "__main__":
    main()
