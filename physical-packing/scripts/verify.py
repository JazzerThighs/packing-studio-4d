#!/usr/bin/env python3
"""Independently validate JSONL packings. Run on a paused/completed run directory.

Python 3.10+ standard library only. Streams results without retaining their set.
Use --limit N to inspect a prefix, or --unique for an in-memory duplicate check.
"""
import argparse
from collections import Counter
from itertools import permutations, product
import json
from pathlib import Path


def transforms():
    for perm in permutations(range(3)):
        parity = (-1) ** sum(perm[i] > perm[j] for i in range(3) for j in range(i+1, 3))
        for signs in product((-1, 1), repeat=3):
            yield perm, signs, parity * signs[0] * signs[1] * signs[2]


TRANSFORMS = list(transforms())


def normalize(points):
    low = [min(p[a] for p in points) for a in range(3)]
    return tuple(sorted(tuple(p[a] - low[a] for a in range(3)) for p in points))


def transform(points, t):
    perm, signs, _ = t
    return [tuple(p[perm[a]] * signs[a] for a in range(3)) for p in points]


def canonical(points):
    return min(normalize(transform(points, t)) for t in TRANSFORMS if t[2] == 1)


def automorphisms(cells, determinant):
    target = normalize(cells)
    lookup = {p: i for i, p in enumerate(target)}
    for t in TRANSFORMS:
        if t[2] != determinant:
            continue
        points = transform(cells, t)
        if normalize(points) == target:
            low = [min(p[a] for p in points) for a in range(3)]
            yield [lookup[tuple(p[a]-low[a] for a in range(3))] for p in points]


def remap(mask, mapping):
    return sum(1 << j for i, j in enumerate(mapping) if mask & (1 << i))


def key(masks):
    return ".".join(f"{m:020x}" for m in sorted(masks))


def load_manifest(directory):
    data = json.loads((directory / "manifest.json").read_text())
    assert data["format"] == "physical-packing-manifest-v1"
    boards = {b["id"]: b for b in data["raw_configurations"]}
    assert len(boards) == 16
    for b in boards.values():
        assert b["cells"] == sorted(b["cells"])
        assert len(b["cells"]) == len({tuple(p) for p in b["cells"]}) == 80
        assert len(set(b["slots"])) == 80
    for alias in data["rotation_aliases"]:
        a, b = boards[alias["configuration"]], boards[alias["representative"]]
        mapping = alias["to_representative"]
        assert sorted(mapping) == list(range(80))
        assert canonical(a["cells"]) == canonical(b["cells"])
        # Verify the actual alias permutation preserves both metric and handedness.
        assert any(
            all(tuple(transform(a["cells"], t)[i][d] - transform(a["cells"], t)[0][d]
                      for d in range(3)) ==
                tuple(b["cells"][mapping[i]][d] - b["cells"][mapping[0]][d]
                      for d in range(3)) for i in range(80))
            for t in TRANSFORMS if t[2] == 1)
    shapes = {s["id"]: canonical(s["cells"]) for s in data["shapes"]}
    assert len(set(shapes.values())) == len(shapes) == 8
    spec = dict(line.split("=", 1) for line in data["spec"].splitlines()[1:])
    return data, boards, shapes, spec


def validate_record(record, boards, shapes, spec, symmetry_cache):
    board = boards[record["configuration"]]
    cells = board["cells"]
    masks, inventory, used = [], Counter(), 0
    assert len(record["pieces"]) == 20, "need twenty pieces"
    for piece in record["pieces"]:
        mask = int(piece["mask"], 16)
        assert mask > 0 and mask >> 80 == 0 and mask.bit_count() == 4, "invalid mask"
        assert used & mask == 0, "overlap"
        used |= mask
        points = [p for i, p in enumerate(cells) if mask & (1 << i)]
        assert canonical(points) == shapes[piece["shape"]], "shape mismatch"
        assert piece["shape"] in spec["pieces"].split(","), "excluded shape"
        inventory[piece["shape"]] += 1
        masks.append(mask)
    assert used == (1 << 80) - 1, "incomplete coverage"
    assert key(masks) == record["key"], "key mismatch"
    if spec["inventory"] != "any":
        requested = Counter({n: int(c) for n, c in
                             (v.split("=") for v in spec["inventory"].split(","))})
        assert inventory == requested, "inventory mismatch"
    if record["configuration"] not in symmetry_cache:
        symmetry_cache[record["configuration"]] = (
            list(automorphisms(cells, 1)), list(automorphisms(cells, -1)))
    rotations, reflections = symmetry_cache[record["configuration"]]
    if spec["symmetry"] == "rotations":
        assert record["key"] == min(key(remap(m, r) for m in masks) for r in rotations)
    mirrors = [key(remap(m, r) for m in masks) for r in reflections]
    assert record["mirror_key"] == (min(mirrors) if mirrors else None)
    assert record["self_mirror"] == (record["key"] in mirrors)


def verify(directory, limit=0, unique=False):
    assert not (directory / "RUNNING.lock").exists(), "pause the worker before verification"
    data, boards, shapes, spec = load_manifest(directory)
    allowed_boards = {b["id"] for b in data["search_boards"]}
    cache, seen, count = {}, set(), 0
    with (directory / "packings.jsonl").open() as stream:
        for count, line in enumerate(stream, 1):
            record = json.loads(line)
            assert int(record["sequence"]) == count, "sequence gap/duplicate"
            assert record["configuration"] in allowed_boards
            validate_record(record, boards, shapes, spec, cache)
            if unique:
                ident = record["configuration"], record["key"]
                assert ident not in seen, "duplicate packing"
                seen.add(ident)
            if limit and count == limit:
                break
    if not limit or count < limit:
        summary = json.loads((directory / "summary.json").read_text())
        expected = 0 if spec["count_only"] == "true" else int(summary["accepted_packings"])
        assert count == expected, "summary/record count mismatch; resume a crashed run first"
        assert (directory / "packings.jsonl").stat().st_size == summary["committed_output_bytes"]
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--unique", action="store_true")
    args = parser.parse_args()
    parser.error("limit must be nonnegative") if args.limit < 0 else None
    count = verify(args.run, args.limit, args.unique)
    print(f"PASS: {count:,} records checked for shape, coverage, inventory, rotation and mirror metadata.")
    print("This validates saved witnesses, not completion of the entire search.")


if __name__ == "__main__":
    main()
