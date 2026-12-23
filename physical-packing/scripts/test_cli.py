#!/usr/bin/env python3
"""End-to-end checkpoint and output tests; build the release executable first."""
import argparse
from collections import Counter
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

from verify import verify
from verify import canonical, load_manifest
from export_solution import export

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", type=Path,
                        default=ROOT / "target/release" /
                        ("physical-packing.exe" if os.name == "nt" else "physical-packing"))
    args = parser.parse_args()
    binary = args.binary.resolve()

    def call(command, directory, *options, failure=False):
        result = subprocess.run([str(binary), command, "--run", str(directory), *map(str, options)],
                                text=True, capture_output=True, timeout=30)
        assert (result.returncode != 0) == failure, result.stdout + result.stderr
        return result

    def records(d):
        return (d / "packings.jsonl").read_bytes()

    def summary(d):
        return json.loads((d / "summary.json").read_text())

    with tempfile.TemporaryDirectory(prefix="physical-packing-tests-") as temp:
        root = Path(temp)
        full, split, fallback = [root / n for n in ("full", "split", "fallback")]
        call("search", full, "--max-solutions", 200)
        assert verify(full, unique=True) == 200
        call("search", split, "--max-solutions", 40)
        call("resume", split, "--max-solutions", 60)
        # A crash may leave output ahead of the last committed DFS position.
        with (split / "packings.jsonl").open("ab") as f:
            f.write(b'{"uncommitted_tail":')
        call("resume", split, "--max-solutions", 100)
        assert records(full) == records(split), "resume changed result sequence"
        assert summary(full)["nodes"] == summary(split)["nodes"]
        assert verify(split, unique=True) == 200
        print("PASS: repeated resume and incomplete output tail match a continuous run.")

        shutil.copytree(split, fallback)
        slots = [fallback / n for n in ("checkpoint.a", "checkpoint.b")]
        latest = max(slots, key=lambda p: int(p.read_text().splitlines()[2].split()[0]))
        latest.write_text("corrupt checkpoint\n")
        call("resume", fallback, "--max-solutions", 100)
        assert records(fallback) == records(full), "fallback replay changed results"
        assert verify(fallback, unique=True) == 200
        print("PASS: corrupt newest checkpoint falls back and replays without duplication.")

        # Failures must not overwrite a run or accept a changed search definition.
        call("search", full, failure=True)
        call("resume", full, "--pieces", "I", failure=True)
        (full / "RUNNING.lock").write_text("test stale lock\n")
        call("resume", full, "--max-solutions", 1, failure=True)
        (full / "RUNNING.lock").unlink()
        (full / "STOP").touch()
        call("resume", full)
        assert summary(full)["reason"] == "stop_file"
        assert records(full) == records(split)
        (full / "STOP").unlink()
        print("PASS: locks, saved definitions, new-run protection and STOP files.")

        count = root / "count"
        call("search", count, "--count-only", "--max-solutions", 200)
        assert summary(count)["accepted_packings"] == "200"
        assert summary(count)["nodes"] == summary(full)["nodes"]
        assert verify(count) == 0
        first = json.loads(records(full).splitlines()[0])
        counts = Counter(p["shape"] for p in first["pieces"])
        inventory = ",".join(f"{n}={c}" for n, c in counts.items())
        fixed = root / "fixed"
        call("search", fixed, "--inventory", inventory, "--max-solutions", 5)
        assert verify(fixed, unique=True) == 5
        empty = root / "impossible"
        call("search", empty, "--pieces", "I")
        assert summary(empty)["complete"] and summary(empty)["accepted_packings"] == "0"
        call("resume", empty)
        assert verify(empty) == 0
        print("PASS: count-only, exact inventory, and an exhausted zero-solution search.")

        # Actual abrupt process termination, followed by explicit stale-lock recovery.
        crash = root / "crash"
        call("search", crash, "--max-solutions", 40)
        before = (crash / "packings.jsonl").stat().st_size
        process = subprocess.Popen([str(binary), "resume", "--run", str(crash)],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            deadline = time.monotonic() + 10
            while (crash / "packings.jsonl").stat().st_size == before:
                assert process.poll() is None, "worker exited unexpectedly"
                assert time.monotonic() < deadline, "worker produced no output"
                time.sleep(0.01)
        finally:
            process.kill()
            process.wait(timeout=10)
        assert (crash / "RUNNING.lock").exists()
        call("resume", crash, "--recover-lock", "--max-solutions", 160)
        assert records(crash) == records(full), "crash recovery changed results"
        assert verify(crash, unique=True) == 200
        print("PASS: killed worker recovers to byte-identical results.")

        manifest, _, shapes, _ = load_manifest(full)
        alias = next(a["configuration"] for a in manifest["rotation_aliases"]
                     if a["representative"] == first["configuration"]
                     and a["configuration"] != first["configuration"])
        obj, _, coords = export(full, 1, root / "example", alias)
        expanded = json.loads(coords.read_text())
        assert len({tuple(p) for piece in expanded["pieces"] for p in piece["cells"]}) == 80
        assert all(canonical(p["cells"]) == shapes[p["shape"]] for p in expanded["pieces"])
        # Closed, outward-facing OBJ surfaces must each enclose four unit volumes.
        vertices, volumes, current = [], {}, None
        for line in obj.read_text().splitlines():
            tokens = line.split()
            if not tokens:
                continue
            if tokens[0] == "v":
                vertices.append(tuple(map(float, tokens[1:])))
            elif tokens[0] == "o":
                current = tokens[1]
                volumes[current] = 0.0
            elif tokens[0] == "f":
                corners = [vertices[int(v)-1] for v in tokens[1:]]
                a = corners[0]
                for j in range(1, len(corners)-1):
                    b, c = corners[j:j+2]
                    cross = (b[1]*c[2]-b[2]*c[1], b[2]*c[0]-b[0]*c[2], b[0]*c[1]-b[1]*c[0])
                    volumes[current] += sum(a[k]*cross[k] for k in range(3))/6
        assert len(volumes) == 20 and all(abs(v-4) < 1e-8 for v in volumes.values())
        print("PASS: rotated export preserves shapes and each OBJ piece encloses four units.")
    print("All CLI integration checks passed.")


if __name__ == "__main__":
    main()
