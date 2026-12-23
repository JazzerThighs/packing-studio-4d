# Validation performed

Validated on Linux with Rust 1.100.1, Python 3.12 and g++.

| Check | Outcome |
| --- | --- |
| Rust unit tests | 7 passed |
| Exhaustive connected tetracube generation | Exactly the 8 catalog classes under proper rotations |
| Original C++ geometry audit | All 16 states and 1,280 positions matched |
| Independent Python placement enumeration | Matched all 4 representative boards: 2,379 / 2,463 / 2,463 / 2,455 placements |
| Continuous vs. repeated resume | 200 output records byte-identical |
| Uncommitted output tail | Discarded and recovered without changed output |
| Corrupt newest checkpoint | Older checkpoint replay produced identical output |
| Actual killed worker | Stale-lock recovery produced identical output |
| Inventory/count-only/empty search | Passed CLI checks |
| Lock/STOP/new-run/changed-spec protection | Passed CLI checks |
| Export to equivalent arrangement | Shapes preserved; all 20 OBJ objects have signed volume 4 |
| Included sample | All 20 records independently verified, including duplicate check |

One-second exploratory runs on each representative found a witness on three
boards. `on_m0_front` reached the time limit before a first witness; a separate
15-second attempt also reached its cutoff. These bounded attempts do not
establish infeasibility or a total count for that board.

The unrestricted search was **not exhausted**. The included sample run is
paused with `complete: false`. Windows and macOS builds were not run here.

Reproduction commands and model limits are in README.md.
