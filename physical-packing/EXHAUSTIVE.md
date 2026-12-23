# Physical 4D Tetris Cube packing search

An offline, exhaustive-search program for the **settled physical scaffold** in
[3to4++](https://github.com/rayzchen/3to4pp), the simulator of
[Grant's physical 3×3×3×3 puzzle](https://hypercubing.xyz/puzzles/physical/3x3x3x3/).

A packing is accepted when twenty rigid four-cube pieces exactly occupy the
scaffold in **at least one** modeled magnetic arrangement. Pieces may cross the
boundaries between the two 27-unit cells, slices and protrusions. They do not
have to stay joined, or keep fitting, during a 4D move. This implements the
proposed physical-fit rule as a separate research tool; it does not replace the
earlier editor or modify the stack-it-up-app repository.

The default inventory is **any mix of all eight tetracubes**, with unrestricted
proper 3D rotations and both spatial screw handednesses kept separate.

## Start a search

Unzip this folder and open a terminal in it. Install a stable Rust toolchain
from [rustup.rs](https://rustup.rs/) if `cargo` is not already available.
Rust 1.85 or newer is required. There are **no third-party Rust dependencies**.
Python 3.10+ is only needed for the optional verification/export scripts.

Try a bounded run first:

```sh
cargo run --release -- search --run runs/all --seconds 60
```

Continue that same search, now without a time limit:

```sh
cargo run --release -- resume --run runs/all
```

Or start an unlimited new search immediately:

```sh
cargo run --release -- search --run runs/full
```

Press **Ctrl+C** once to checkpoint and stop. Resume uses the exact saved
inventory, geometry selection, symmetry rules and worker partition. Runtime
limits apply to each invocation; `--max-solutions 100` on resume requests up to
100 **additional** results. A new search refuses to overwrite an existing run.

For a GUI-friendly stop, create an empty file called `STOP` inside the run
directory. Remove it before resuming. Do not run two workers in the same run
directory. If a crash leaves `RUNNING.lock`, confirm that the old process has
exited, then resume with `--recover-lock`.

**“PAUSED” is not an exhaustive result.** Only `COMPLETE` and
`summary.json` with `"complete": true` mean that the selected shard has been
exhausted. The unrestricted search can produce a very large number of packings;
this package does not assert a total count or estimate a completion time.
There is no implicit solution cap. Output is streamed to disk.

## What “all configurations” means here

The model is pinned to 3to4++ commit
`1c8d365f7a238fc21b20ffcba59027f3d9d3144c`.
Its settled renderer has three geometry variables:

| Variable | Values |
| --- | --- |
| Outer slice side | −1 or +1 |
| Protrusion slice position when outer is +1 | −1, 0, 1, 2 |
| Protrusion slice position when outer is −1 | −2, −1, 0, 1 |
| Protrusion arrangement | FRONT or UP |

This gives **16 reachable settled scaffold states**. Each is an 8×3×3 core
plus eight protruding unit positions: **80 positions**, filled by **20 pieces**.
The core contains two 27-unit cells and two 9-unit slices. Its cube centers are
integer XYZ coordinates; the translation from upstream renderer coordinates
is `(x + 3.5, y, z)`, preserving handedness.

The 16 states reduce to **four geometric boards** under translation and proper
whole-object rotations. The default searches those four once. The manifest
includes every raw state, a legal move sequence from reset, and a bijection
from its 80 indices to its representative. The supplied audit compiles the
original puzzle logic and settled renderer with draw-call stubs, explores
every public move category, and checks all 1,280 positions against the catalog.

This is exhaustive over that finite **geometry model**, not every possible
sticker permutation or every imaginable magnetic construction. Cell turns and
gyros can change the physical cubies occupying slots without adding new settled
occupied volumes. Repeating the same geometric search for every sticker
permutation would produce the same fit tests.

The current validity rule is an exact lattice tiling. It does not test an
insertion path, magnet strength, manufacturing tolerances, rotated off-grid
blocks, intermediate animation poses, or 4D adjacency independently of the
physical-fit rule. If a real stable magnetic attachment is absent from the
simulator, it must be added to the geometry model before it is covered.

**Slot names are spatial scaffold addresses, not persistent scrambled cubie
identities.** Results are geometry witnesses. Identifying one abstract 4D
grouping across different move sequences would require a separate identity
transport layer; this tool does not silently claim that equivalence.

## Piece catalog

All pieces are face-connected unions of four unit cubes. The program generates
their proper rotations rather than permitting reflection during placement.

| ID | Shape | Distinct lattice orientations | Mirror partner |
| --- | --- | ---: | --- |
| I | Straight four-cube bar | 3 | I |
| O | 2×2 square | 3 | O |
| T | Planar T | 12 | T |
| L | Planar L/J | 24 | L |
| S | Planar S/Z | 12 | S |
| B | Three mutually perpendicular arms around one cube | 8 | B |
| C1 | Spatial screw, first handedness | 12 | C2 |
| C2 | Spatial screw, opposite handedness | 12 | C1 |

L/J and S/Z can be exchanged by proper rotations **in 3D**. C1/C2 cannot.
Their exact prototype coordinates in `manifest.json` define the labels;
they are not assigned an external left/right naming convention. A unit test
also grows all connected four-cube sets from scratch and checks that this
catalog contains every class under proper rotations.

Examples of new searches:

```sh
# Any mixture of the five planar tetracubes, with all 3D orientations allowed.
cargo run --release -- search --run runs/planar --pieces planar

# One exact wooden-piece inventory, known to have a witness in the sample.
cargo run --release -- search --run runs/inventory --inventory I=10,O=4,T=5,B=1

# Count without saving individual packing records.
cargo run --release -- search --run runs/count --count-only

# Keep all 16 named arrangements and every distinct placement in each frame.
cargo run --release -- search --run runs/raw --boards all --symmetry none

# Write just the geometry and piece catalog, without searching.
cargo run --release -- catalog --out catalog
```

Omitted inventory types have count zero. Exact inventories must total twenty.
`--pieces I,O,T` is a whitelist with unlimited quantities of those types.
`--config on_m-2_front` restricts the search to one manifest state. Use a fresh
run directory when changing any search option.

## Search method and equivalence

Each permitted rigid placement is an 80-bit mask stored in a Rust `u128`.
The search enumerates exact covers using a depth-first stack and chooses the
uncovered position with the fewest compatible placements. Connected empty
components whose volumes are not multiples of four are pruned. Inventory caps
are checked during placement; full coverage enforces the requested totals.

There is no random sampling or “best few” filter. Each partition appears once
before symmetry filtering. By default, only the smallest sorted-mask key under
the board's proper rotation symmetries is retained. Piece order and color are
not part of a packing's identity. Reflections are retained as separate results,
with `mirror_key` and `self_mirror` metadata. With an asymmetric inventory, a
mirror key may describe a packing whose mirror inventory was not requested.

Deduplication applies within each geometric board. For global record identity,
use **`(configuration, key)`**. `--boards all` intentionally repeats equivalent
geometries under different named arrangements. With `--symmetry none`, rotated
versions of a packing are also retained.

The design follows the stack-it-up-app conventions requested for this project:
exact bit-mask ownership, stable shape descriptors, deterministic enumeration,
proper-rotation equivalence, explicit mirror metadata, and resumable long runs.
It does not import or change that app's code.

## Run on multiple CPU cores

A worker uses one CPU core. Independent shards are disjoint parts of the same
deterministic search frontier. Build once with `cargo build --release`, then
start workers in separate terminals:

```sh
# Terminal 1
cargo run --release -- search --run runs/w0 --shard 0/2

# Terminal 2
cargo run --release -- search --run runs/w1 --shard 1/2
```

Use all indices `0` through `N−1`, with the same total `N`, inventory, geometry,
symmetry and `--split-depth`. Each worker needs its own output directory. Resume
each directory independently; do not change the number of shards mid-run.

`--split-depth 2` is the default (1,264 frontier tasks for the unrestricted
four-board search). A deeper frontier can spread work more evenly, at the cost
of startup time and memory. The program refuses frontiers exceeding five million
tasks. Shards have different costs; completed task fractions are **not** reliable
time-to-completion estimates. A full multi-worker enumeration is complete only
when every shard is complete. Sum their accepted counts; record sequences restart
at 1 in each shard, so do not concatenate files and treat them as one resumable run.

## Outputs, verification and 3D inspection

| File in a run directory | Purpose |
| --- | --- |
| `search.txt` | Immutable search definition |
| `manifest.json` | Pinned source revision, 16 geometries, slot labels, shape definitions, rotation maps |
| `packings.jsonl` | One JSON object per accepted packing; empty in count-only mode |
| `checkpoint.a`, `checkpoint.b` | Alternating durable DFS checkpoints |
| `summary.json` | Counts, completion status and last pause reason |

A record has `sequence`, `configuration`, `task`, `key`, `mirror_key`,
`self_mirror`, and twenty `{shape, mask}` entries. Masks are fixed-width
20-digit hexadecimal strings. Bit `i` selects `cells[i]` and `slots[i]` in
that configuration's manifest entry. Coordinates and slot names are stored
once in the manifest instead of repeated in every record. Large counters are
decimal strings to avoid JavaScript integer rounding.

Pause the worker, then independently check its saved records:

```sh
python scripts/verify.py runs/all
python scripts/verify.py runs/all --limit 100 --unique
```

The checker streams results and verifies shapes, inventory, coverage, overlap,
sequence, canonical rotation keys and mirror metadata. `--unique` additionally
retains result keys in memory to detect duplicates. Checking a prefix or a
paused output is not proof that the entire search is complete. Resume a crashed
run first to discard any output tail beyond its last committed checkpoint.

Export a specific record for a 3D editor or your future puzzle UI:

```sh
python scripts/export_solution.py runs/all --record 1 --out exports/first
```

This writes `first.obj`, `first.mtl` and `first.json`. The OBJ contains twenty
separate colored piece objects; keep the MTL beside it when importing. The JSON
contains explicit cube-center coordinates and scaffold slot names for each
piece. `--configuration NAME` maps the packing into another raw arrangement
in the same rotation class, without reflecting its pieces.

`examples/sample-run` contains twenty checked witnesses and a resumable paused
search. It is a small demonstration, **not** an exhaustive result set.
`examples/first.obj` and its companion files show its first packing.

## Checkpoint behavior

Output is flushed and synchronized before a checkpoint records its byte offset.
Checkpoint files alternate and carry a corruption checksum. On resume, the
newest usable checkpoint is loaded, output beyond its committed offset is
truncated, and the exact DFS stack is reconstructed. A torn or corrupt newest
checkpoint can fall back to the older one. Work since that checkpoint may be
repeated, but output from that uncommitted work is discarded first.

Keep the whole run directory and the same program version. Back it up only
while paused. The manifest is compared on resume to detect incompatible search
definitions/models. Checksums detect accidental checkpoint corruption; they do
not authenticate files or detect arbitrary edits to already committed packing
records. The independent verifier checks those records separately.

Progress is printed every 30 seconds by default. `--checkpoint-seconds 5`
changes that interval; checks occur at DFS boundaries. `--max-nodes N` bounds
new candidate expansions below the task frontier, not preprocessing work.
Ctrl+C and time limits are polled every 1,024 DFS steps. `summary.json` can be
stale after an abrupt kill; the durable checkpoints control recovery.

## Reproduce the checks

```sh
cargo test --release
cargo build --release
python scripts/test_cli.py
python scripts/audit_reference.py
```

The last command also needs a C++17 compiler: `g++`, or set `CXX` to another
compatible compiler command. It uses the bundled pinned upstream sources and
does not need graphics libraries or network access.

The unit tests compare a complete tiny-board enumeration against an independent
cover counter, restore every DFS boundary, check that shards partition the
search, enumerate the tetracube catalog, and check geometry maps. CLI tests
compare continuous and resumed output byte for byte, including uncommitted
tails, a corrupted checkpoint, actual process termination, stale locks, count
mode, inventory constraints, stop files and an exhausted zero-solution case.

Validation was performed on Linux. Rust contains Unix and Windows stop handlers;
Windows and macOS builds were not executed here. No full unrestricted search
has been completed as part of this delivery.

## Source and license

See `NOTICE`, `LICENSE` and `upstream/`. The geometry formulas and state
transitions were adapted from Ray Chen's Apache-2.0-licensed 3to4++ source.
Original source files are preserved for the reference audit. The solver,
checkpoint format, verifier and export tools are new for this project.
