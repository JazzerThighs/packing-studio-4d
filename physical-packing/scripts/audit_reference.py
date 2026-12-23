#!/usr/bin/env python3
"""Compare the Rust catalog to the pinned, original C++ puzzle and renderer.

Requires Python 3.9+ and a C++17 compiler (g++, or set CXX). No OpenGL needed:
the original settled renderer functions are extracted unchanged; draw calls
are replaced by coordinate collectors. All public legal move categories are
explored, quotienting by the three scaffold variables, not by sticker state.
"""
import argparse
import json
import os
from pathlib import Path
import shlex
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def extract(source, signature):
    start = source.index(signature)
    opening = source.index("{", start)
    level = 1
    end = opening + 1
    while level:
        level += (source[end] == "{") - (source[end] == "}")
        end += 1
    return source[start:end]


PREAMBLE = r'''
#include "puzzle.h"
#include <algorithm>
#include <cmath>
#include <iostream>
#include <queue>
#include <stdexcept>
#include <tuple>
struct Shader {};
void mat4x4_identity(float (&)[4][4]) {}
using State = std::array<int,3>;
class PuzzleController {
public:
  static State state(const Puzzle &p) {
    return {p.outerSlicePos, p.middleSlicePos, p.middleSliceDir == UP};
  }
};
class PuzzleRenderer {
public:
  Puzzle *puzzle;
  float model[4][4];
  std::vector<std::array<int,3>> points;
  void record(std::array<float,3> p) {
    p[0] += 3.5f;
    std::array<int,3> q;
    for(int a=0;a<3;++a) {
      q[a] = std::lround(p[a]);
      if(std::abs(q[a]-p[a])>1e-5) throw std::runtime_error("off-grid position");
    }
    points.push_back(q);
  }
  void render1c(Shader*, std::array<float,3> p, Color) {record(p);}
  void render2c(Shader*, std::array<float,3> p, std::array<Color,2>, CellLocation) {record(p);}
  void render3c(Shader*, std::array<float,3> p, std::array<Color,3>) {record(p);}
  void render4c(Shader*, std::array<float,3> p, std::array<Color,4>, int) {record(p);}
  void renderCell(Shader*, const CellData&, float, std::array<int,3> = {-1,-1,-1});
  void renderSlice(Shader*, const SliceData&, float, std::array<int,2> = {-1,-1});
  void renderMiddleSlice(Shader*, bool, float, CellLocation = (CellLocation)-1);
  void renderNoAnimation(Shader*);
};
'''
DRIVER = r'''
int main() {
  std::queue<Puzzle> queue;
  std::set<State> seen;
  auto add = [&](const Puzzle &p) {
    if(seen.insert(PuzzleController::state(p)).second) queue.push(p);
  };
  add(Puzzle());
  while(!queue.empty()) {
    Puzzle p=queue.front();queue.pop();
    auto s=PuzzleController::state(p);
    PuzzleRenderer r; r.puzzle=&p; r.renderNoAnimation(nullptr);
    std::sort(r.points.begin(),r.points.end());
    std::cout<<s[0]<<" "<<s[1]<<" "<<s[2];
    for(auto q:r.points) std::cout<<" "<<q[0]<<" "<<q[1]<<" "<<q[2];
    std::cout<<"\n";
    for(int d=-1;d<=1;++d) if(p.canGyroMiddle(d)) {
      auto q=p;q.gyroMiddleSlice(d);add(q);
    }
    {auto q=p;q.gyroOuterSlice();add(q);}
    for(int c=0;c<8;++c) {
      {auto q=p;q.gyroCell((CellLocation)c);add(q);}
      for(int d=0;d<6;++d) if(p.canRotateCell((CellLocation)c,(RotateDirection)d)) {
        auto q=p;q.rotateCell((CellLocation)c,(RotateDirection)d);add(q);
      }
    }
    for(int d=0;d<6;++d) if(p.canRotatePuzzle((RotateDirection)d)) {
      auto q=p;q.rotatePuzzle((RotateDirection)d);add(q);
    }
    if(seen.size()>1000) throw std::runtime_error("unexpected state space");
  }
}
'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", nargs="?", type=Path,
                        default=ROOT / "examples/catalog/manifest.json")
    args = parser.parse_args()
    source = (ROOT / "upstream/render.cpp").read_text()
    functions = [
        "bool checkFilter(std::array<int, 2>",
        "bool checkFilter(std::array<int, 3>",
        "void PuzzleRenderer::renderCell(",
        "void PuzzleRenderer::renderSlice(",
        "void PuzzleRenderer::renderMiddleSlice(",
        "void PuzzleRenderer::renderNoAnimation(",
    ]
    cpp = PREAMBLE + "\n".join(extract(source, s) for s in functions) + DRIVER
    with tempfile.TemporaryDirectory(prefix="physical-packing-audit-") as temp:
        temp = Path(temp)
        (temp / "audit.cpp").write_text(cpp)
        exe = temp / ("audit.exe" if os.name == "nt" else "audit")
        subprocess.run(shlex.split(os.environ.get("CXX", "g++")) + [
            "-std=c++17", "-O2", "-I", str(ROOT / "upstream"),
            str(temp / "audit.cpp"), str(ROOT / "upstream/puzzle.cpp"),
            "-o", str(exe)], check=True)
        output = subprocess.check_output([str(exe)], text=True)
    observed = {}
    for line in output.splitlines():
        values = list(map(int, line.split()))
        state = tuple(values[:3])
        assert state not in observed
        observed[state] = [values[i:i+3] for i in range(3, len(values), 3)]
    data = json.loads(args.manifest.read_text())
    assert data["upstream_commit"] == (ROOT / "upstream/REVISION.txt").read_text().strip()
    expected = {(c["outer"], c["middle"], int(c["direction"] == "UP")): c["cells"]
                for c in data["raw_configurations"]}
    assert observed == expected, "C++ renderer differs from the manifest"
    assert len(observed) == 16
    assert all(len(c) == len({tuple(p) for p in c}) == 80 for c in observed.values())
    print("PASS: all 16 settled states and all 1,280 cube centers match original C++.")
    print("Move coverage: cell turns, cell gyros, outer gyro, middle gyros, whole rotations.")


if __name__ == "__main__":
    main()
