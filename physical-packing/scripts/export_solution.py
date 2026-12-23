#!/usr/bin/env python3
"""Export one saved packing to colored OBJ/MTL and explicit coordinate JSON.

Example: python scripts/export_solution.py runs/all --record 1 --out exports/first
Use --configuration RAW_STATE to map a representative result into an equivalent
magnetic arrangement from the manifest. No reflections are used for this map.
"""
import argparse
import colorsys
import json
from pathlib import Path

from verify import load_manifest, remap, validate_record


def export(directory, number, output, configuration=None):
    data, boards, shapes, spec = load_manifest(directory)
    with (directory / "packings.jsonl").open() as stream:
        for i, line in enumerate(stream, 1):
            if i == number:
                record = json.loads(line)
                break
        else:
            raise ValueError(f"Record {number} does not exist")
    validate_record(record, boards, shapes, spec, {})
    source = record["configuration"]
    target = configuration or source
    if target not in boards:
        raise ValueError("Unknown configuration; see manifest raw_configurations")
    aliases = {a["configuration"]: a for a in data["rotation_aliases"]}
    if aliases[source]["representative"] != aliases[target]["representative"]:
        raise ValueError("Target is a different geometry, not a proper rotation of this witness")
    inverse = {j: i for i, j in enumerate(aliases[target]["to_representative"])}
    mapping = [inverse[j] for j in aliases[source]["to_representative"]]
    b = boards[target]
    pieces = []
    for item in record["pieces"]:
        mask = remap(int(item["mask"], 16), mapping)
        indices = [i for i in range(80) if mask & (1 << i)]
        pieces.append({"shape": item["shape"], "mask": f"{mask:020x}",
                       "cells": [b["cells"][i] for i in indices],
                       "slots": [b["slots"][i] for i in indices]})
    metadata = {"source_sequence": record["sequence"], "source_configuration": source,
                "configuration": target, "witness": b["witness"],
                "coordinate_units": "cube centers; edge length 1; right-handed XYZ",
                "pieces": pieces}
    paths = [output.with_suffix(s) for s in (".obj", ".mtl", ".json")]
    if any(p.exists() for p in paths):
        raise FileExistsError("Export files exist; choose a different --out name")
    output.parent.mkdir(parents=True, exist_ok=True)
    vertices, groups = [], []
    directions = [(a, sign) for a in range(3) for sign in (-1, 1)]
    for index, piece in enumerate(pieces, 1):
        voxels = {tuple(p) for p in piece["cells"]}
        faces = []
        for cell in sorted(voxels):
            for axis, sign in directions:
                neighbor = list(cell)
                neighbor[axis] += sign
                if tuple(neighbor) in voxels:
                    continue
                u, v = (axis+1) % 3, (axis+2) % 3
                corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
                if sign < 0:
                    corners.reverse()
                face = []
                for du, dv in corners:
                    p = [2*c for c in cell]
                    p[axis] += sign
                    p[u] += du
                    p[v] += dv
                    vertices.append(p)
                    face.append(len(vertices))
                faces.append(face)
        groups.append((f"piece_{index:02d}_{piece['shape']}", faces))
    with paths[0].open("w") as f:
        f.write(f"# Twenty rigid tetracubes, unit grid. Configuration {target}\n")
        f.write(f"mtllib {paths[1].name}\n")
        for p in vertices:
            f.write("v " + " ".join(str(c/2) for c in p) + "\n")
        for name, faces in groups:
            f.write(f"o {name}\nusemtl {name}\ns off\n")
            for face in faces:
                f.write("f " + " ".join(map(str, face)) + "\n")
    with paths[1].open("w") as f:
        for index, (name, _) in enumerate(groups):
            rgb = colorsys.hsv_to_rgb((index * 0.61803398875) % 1, 0.65, 0.9)
            f.write(f"newmtl {name}\nKd {' '.join(f'{c:.6f}' for c in rgb)}\nKa 0.1 0.1 0.1\nd 1\n\n")
    paths[2].write_text(json.dumps(metadata, indent=2) + "\n")
    return paths


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("--record", type=int, default=1, help="1-based JSONL line number")
    parser.add_argument("--out", type=Path, required=True, help="output path stem")
    parser.add_argument("--configuration")
    args = parser.parse_args()
    if args.record < 1:
        parser.error("record must be at least 1")
    for p in export(args.run, args.record, args.out, args.configuration):
        print(p)


if __name__ == "__main__":
    main()
