//! Settled physical geometry derived from 3to4++ at the revision in upstream/REVISION.txt.
//! Coordinates describe physical unit-cube slots, not persistent scrambled cubie identities.
//! Adapted from 3to4++, Copyright 2024 Ray Chen, Apache-2.0. See NOTICE.
use std::collections::{BTreeMap, BTreeSet, VecDeque};
pub type Point = [i32; 3];
pub type Mask = u128;
pub const NAMES: [&str; 8] = ["I", "O", "T", "L", "S", "B", "C1", "C2"];
pub const REVISION: &str = "1c8d365f7a238fc21b20ffcba59027f3d9d3144c";
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Rotation {
    pub perm: [usize; 3],
    pub sign: [i32; 3],
}
impl Rotation {
    pub fn apply(self, p: Point) -> Point {
        std::array::from_fn(|i| p[self.perm[i]] * self.sign[i])
    }
}
pub fn rotations() -> Vec<Rotation> {
    let mut out = Vec::new();
    for a in 0..3 {
        for b in 0..3 {
            for c in 0..3 {
                if a == b || a == c || b == c {
                    continue;
                }
                let p = [a, b, c];
                let inv = (0..3)
                    .flat_map(|i| (i + 1..3).map(move |j| (i, j)))
                    .filter(|&(i, j)| p[i] > p[j])
                    .count();
                for x in [-1, 1] {
                    for y in [-1, 1] {
                        for z in [-1, 1] {
                            if x * y * z * if inv % 2 == 0 { 1 } else { -1 } == 1 {
                                out.push(Rotation {
                                    perm: p,
                                    sign: [x, y, z],
                                });
                            }
                        }
                    }
                }
            }
        }
    }
    out
}
pub fn normalize(ps: &[Point]) -> Vec<Point> {
    let lo: Point = std::array::from_fn(|a| ps.iter().map(|p| p[a]).min().unwrap_or(0));
    let mut out: Vec<_> = ps
        .iter()
        .map(|p| std::array::from_fn(|a| p[a] - lo[a]))
        .collect();
    out.sort();
    out
}
pub fn canonical(ps: &[Point]) -> Vec<Point> {
    rotations()
        .iter()
        .map(|&r| normalize(&ps.iter().map(|&p| r.apply(p)).collect::<Vec<_>>()))
        .min()
        .unwrap()
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct State {
    pub outer: i32,
    pub middle: i32,
    pub up: bool,
}
impl State {
    pub fn name(self) -> String {
        format!(
            "o{}_m{}_{}",
            if self.outer == 1 { "p" } else { "n" },
            self.middle,
            if self.up { "up" } else { "front" }
        )
    }
    pub fn step(self, mv: &str) -> Option<Self> {
        let mut s = self;
        match mv {
            "middle+" | "middle-" => {
                s.middle += if mv == "middle+" { 1 } else { -1 };
                let (lo, hi) = if s.outer == 1 { (-1, 2) } else { (-2, 1) };
                if !(lo..=hi).contains(&s.middle) {
                    return None;
                }
            }
            "middle-flip" => s.up = !s.up,
            "outer-gyro" => {
                if s.middle == 2 * s.outer {
                    s.middle = -s.middle;
                }
                s.outer = -s.outer;
            }
            _ => return None,
        }
        Some(s)
    }
}
#[derive(Clone, Debug)]
pub struct Scaffold {
    pub state: State,
    pub witness: Vec<String>,
    pub cells: Vec<Point>,
    pub slots: Vec<String>,
}
pub fn scaffold(state: State, witness: Vec<String>) -> Scaffold {
    // Add 3.5 to renderer X: all settled centers then have integer coordinates.
    let offset = (7 - state.outer) / 2;
    let mut ps: Vec<(Point, String)> = Vec::new();
    for (label, xc) in [("left", offset - 2), ("right", offset + 2)] {
        for x in -1..=1 {
            for y in -1..=1 {
                for z in -1..=1 {
                    ps.push((
                        [xc + x, y, z],
                        format!("{label}[{}][{}][{}]", x + 1, y + 1, z + 1),
                    ));
                }
            }
        }
    }
    for (label, xc) in [
        ("inner", offset),
        ("outer", if state.outer == 1 { 7 } else { 0 }),
    ] {
        for y in -1..=1 {
            for z in -1..=1 {
                ps.push(([xc, y, z], format!("{label}[{}][{}]", y + 1, z + 1)));
            }
        }
    }
    let x = offset + 2 * state.middle;
    ps.extend([
        ([x, 2, 0], "top".into()),
        ([x, -2, 0], "bottom".into()),
        ([x, 0, 2], "front[1]".into()),
        ([x, 0, -2], "back[1]".into()),
    ]);
    let extras = if !state.up {
        [
            ([x, 1, 2], "front[2]"),
            ([x, -1, 2], "front[0]"),
            ([x, 1, -2], "back[2]"),
            ([x, -1, -2], "back[0]"),
        ]
    } else {
        [
            ([x, 2, 1], "front[2]"),
            ([x, -2, 1], "front[0]"),
            ([x, 2, -1], "back[2]"),
            ([x, -2, -1], "back[0]"),
        ]
    };
    for (p, s) in extras {
        ps.push((p, s.into()));
    }
    ps.sort_by_key(|(p, _)| *p);
    Scaffold {
        state,
        witness,
        cells: ps.iter().map(|(p, _)| *p).collect(),
        slots: ps.into_iter().map(|(_, s)| s).collect(),
    }
}
pub fn scaffolds() -> Vec<Scaffold> {
    let start = State {
        outer: 1,
        middle: 0,
        up: false,
    };
    let mut seen = BTreeSet::from([start]);
    let mut q = VecDeque::from([(start, Vec::new())]);
    let mut out = Vec::new();
    while let Some((s, path)) = q.pop_front() {
        out.push(scaffold(s, path.clone()));
        for mv in ["middle+", "middle-", "middle-flip", "outer-gyro"] {
            if let Some(t) = s.step(mv) {
                if seen.insert(t) {
                    let mut p = path.clone();
                    p.push(mv.into());
                    q.push_back((t, p));
                }
            }
        }
    }
    out.sort_by_key(|b| b.state);
    out
}
pub fn unique_boards(all: &[Scaffold]) -> Vec<Scaffold> {
    let mut seen = BTreeSet::new();
    all.iter()
        .filter(|s| seen.insert(canonical(&s.cells)))
        .cloned()
        .collect()
}
pub fn index_map(from: &[Point], to: &[Point]) -> Option<Vec<usize>> {
    let target = normalize(to);
    let index: BTreeMap<_, _> = target.iter().enumerate().map(|(i, &p)| (p, i)).collect();
    for r in rotations() {
        let points: Vec<_> = from.iter().map(|&p| r.apply(p)).collect();
        if normalize(&points) != target {
            continue;
        }
        let lo: Point = std::array::from_fn(|a| points.iter().map(|p| p[a]).min().unwrap());
        return Some(
            points
                .iter()
                .map(|p| index[&std::array::from_fn(|a| p[a] - lo[a])])
                .collect(),
        );
    }
    None
}
#[derive(Clone, Debug)]
pub struct Shape {
    pub name: &'static str,
    pub cells: Vec<Point>,
    pub orientations: Vec<Vec<Point>>,
    pub mirror: usize,
}
pub fn shapes() -> Vec<Shape> {
    let bases = [
        vec![[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]],
        vec![[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]],
        vec![[0, 0, 0], [1, 0, 0], [2, 0, 0], [1, 1, 0]],
        vec![[0, 0, 0], [1, 0, 0], [2, 0, 0], [2, 1, 0]],
        vec![[0, 0, 0], [1, 0, 0], [1, 1, 0], [2, 1, 0]],
        vec![[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
        vec![[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
        vec![[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, -1]],
    ];
    let canonical_bases: Vec<_> = bases.iter().map(|p| canonical(p)).collect();
    bases
        .iter()
        .enumerate()
        .map(|(i, b)| {
            let os: BTreeSet<_> = rotations()
                .iter()
                .map(|r| normalize(&b.iter().map(|&p| r.apply(p)).collect::<Vec<_>>()))
                .collect();
            let mirror = canonical(&b.iter().map(|p| [-p[0], p[1], p[2]]).collect::<Vec<_>>());
            Shape {
                name: NAMES[i],
                cells: normalize(b),
                orientations: os.into_iter().collect(),
                mirror: canonical_bases.iter().position(|p| *p == mirror).unwrap(),
            }
        })
        .collect()
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Placement {
    pub kind: usize,
    pub mask: Mask,
}
pub struct Board {
    pub scaffold: Scaffold,
    pub placements: Vec<Placement>,
    pub at: Vec<Vec<usize>>,
    pub adj: Vec<Mask>,
    pub full: Mask,
    pub sym: Vec<Vec<usize>>,
    pub reflected: Vec<Vec<usize>>,
}
fn symmetry_maps(cells: &[Point], mirror: bool) -> Vec<Vec<usize>> {
    let normalized = normalize(cells);
    let index: BTreeMap<_, _> = normalized
        .iter()
        .enumerate()
        .map(|(i, &p)| (p, i))
        .collect();
    let mut out = Vec::new();
    for r in rotations() {
        let ps: Vec<_> = cells
            .iter()
            .map(|&p| r.apply(if mirror { [-p[0], p[1], p[2]] } else { p }))
            .collect();
        if normalize(&ps) != normalized {
            continue;
        }
        let lo: Point = std::array::from_fn(|a| ps.iter().map(|p| p[a]).min().unwrap());
        out.push(
            ps.iter()
                .map(|p| index[&std::array::from_fn(|a| p[a] - lo[a])])
                .collect(),
        );
    }
    out
}
pub fn mapped(mask: Mask, map: &[usize]) -> Mask {
    let mut m = mask;
    let mut out = 0;
    while m != 0 {
        let i = m.trailing_zeros() as usize;
        m &= m - 1;
        out |= 1u128 << map[i];
    }
    out
}
impl Board {
    pub fn new(scaffold: Scaffold, allowed: &[bool; 8], catalog: &[Shape]) -> Self {
        let cells = &scaffold.cells;
        let n = cells.len();
        assert!(n <= 128);
        let index: BTreeMap<_, _> = cells.iter().enumerate().map(|(i, &p)| (p, i)).collect();
        let lo: Point = std::array::from_fn(|a| cells.iter().map(|p| p[a]).min().unwrap());
        let hi: Point = std::array::from_fn(|a| cells.iter().map(|p| p[a]).max().unwrap());
        let mut placements = BTreeSet::new();
        for (kind, shape) in catalog.iter().enumerate() {
            if !allowed[kind] {
                continue;
            }
            for ori in &shape.orientations {
                let size: Point = std::array::from_fn(|a| ori.iter().map(|p| p[a]).max().unwrap());
                for x in lo[0]..=hi[0] - size[0] {
                    for y in lo[1]..=hi[1] - size[1] {
                        for z in lo[2]..=hi[2] - size[2] {
                            let mut mask = 0;
                            for p in ori {
                                if let Some(&i) = index.get(&[p[0] + x, p[1] + y, p[2] + z]) {
                                    mask |= 1u128 << i;
                                }
                            }
                            if mask.count_ones() == 4 {
                                placements.insert(Placement { kind, mask });
                            }
                        }
                    }
                }
            }
        }
        let placements: Vec<_> = placements.into_iter().collect();
        let mut at = vec![Vec::new(); n];
        for (pid, p) in placements.iter().enumerate() {
            for (i, a) in at.iter_mut().enumerate() {
                if p.mask & (1u128 << i) != 0 {
                    a.push(pid);
                }
            }
        }
        let mut adj = vec![0; n];
        for (i, p) in cells.iter().enumerate() {
            for a in 0..3 {
                for d in [-1, 1] {
                    let mut q = *p;
                    q[a] += d;
                    if let Some(&j) = index.get(&q) {
                        adj[i] |= 1u128 << j;
                    }
                }
            }
        }
        let sym = symmetry_maps(cells, false);
        let reflected = symmetry_maps(cells, true);
        Self {
            scaffold,
            placements,
            at,
            adj,
            full: if n == 128 {
                u128::MAX
            } else {
                (1u128 << n) - 1
            },
            sym,
            reflected,
        }
    }
    pub fn connected_components_ok(&self, mut left: Mask) -> bool {
        while left != 0 {
            let mut todo = 1u128 << left.trailing_zeros();
            left ^= todo;
            let mut size = 0;
            while todo != 0 {
                let i = todo.trailing_zeros() as usize;
                todo &= todo - 1;
                size += 1;
                let add = self.adj[i] & left;
                left ^= add;
                todo |= add;
            }
            if size % 4 != 0 {
                return false;
            }
        }
        true
    }
    pub fn choices(&self, left: Mask, used: &[u8; 8], inventory: &Option<[u8; 8]>) -> Vec<usize> {
        if !self.connected_components_ok(left) {
            return Vec::new();
        }
        let mut best = Vec::new();
        let mut min = usize::MAX;
        let mut m = left;
        while m != 0 {
            let i = m.trailing_zeros() as usize;
            m &= m - 1;
            let mut ids = Vec::new();
            for &pid in &self.at[i] {
                let p = self.placements[pid];
                if p.mask & left == p.mask
                    && inventory.as_ref().is_none_or(|v| used[p.kind] < v[p.kind])
                {
                    ids.push(pid);
                }
            }
            if ids.len() < min {
                min = ids.len();
                best = ids;
                if min <= 1 {
                    break;
                }
            }
        }
        best
    }
    pub fn packing_key(&self, path: &[usize]) -> Vec<Mask> {
        let mut k: Vec<_> = path.iter().map(|&i| self.placements[i].mask).collect();
        k.sort();
        k
    }
    pub fn canonical_packing(&self, path: &[usize]) -> bool {
        let k = self.packing_key(path);
        self.sym.iter().all(|r| {
            let mut q: Vec<_> = k.iter().map(|&m| mapped(m, r)).collect();
            q.sort();
            q >= k
        })
    }
    pub fn self_mirror(&self, path: &[usize]) -> bool {
        let k = self.packing_key(path);
        self.reflected.iter().any(|r| {
            let mut q: Vec<_> = k.iter().map(|&m| mapped(m, r)).collect();
            q.sort();
            q == k
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn geometry_states() {
        let all = scaffolds();
        assert_eq!(all.len(), 16);
        for b in &all {
            assert_eq!(b.cells.len(), 80);
            assert_eq!(b.cells.iter().collect::<BTreeSet<_>>().len(), 80);
            let mut s = State {
                outer: 1,
                middle: 0,
                up: false,
            };
            for mv in &b.witness {
                s = s.step(mv).unwrap();
            }
            assert_eq!(s, b.state);
            for mv in ["middle+", "middle-", "middle-flip", "outer-gyro"] {
                if let Some(t) = s.step(mv) {
                    assert!(all.iter().any(|a| a.state == t));
                }
            }
        }
        assert_eq!(unique_boards(&all).len(), 4);
    }
    #[test]
    fn all_tetracubes() {
        let mut polys = BTreeSet::from([vec![[0, 0, 0]]]);
        for _ in 1..4 {
            let mut next = BTreeSet::new();
            for p in polys {
                for q in &p {
                    for a in 0..3 {
                        for d in [-1, 1] {
                            let mut v = *q;
                            v[a] += d;
                            if !p.contains(&v) {
                                let mut s = p.clone();
                                s.push(v);
                                next.insert(canonical(&s));
                            }
                        }
                    }
                }
            }
            polys = next;
        }
        let catalog = shapes();
        assert_eq!(polys.len(), 8);
        assert_eq!(polys, catalog.iter().map(|s| canonical(&s.cells)).collect());
        assert_eq!(rotations().len(), 24);
        assert_eq!(catalog[6].mirror, 7);
        assert_eq!(catalog[7].mirror, 6);
        for s in &catalog {
            assert_eq!(
                catalog[s.mirror].mirror,
                catalog.iter().position(|t| t.name == s.name).unwrap()
            );
        }
    }
    #[test]
    fn maps_and_placements() {
        let all = scaffolds();
        let reps = unique_boards(&all);
        let cat = shapes();
        for raw in &all {
            let rep = reps
                .iter()
                .find(|r| canonical(&r.cells) == canonical(&raw.cells))
                .unwrap();
            let map = index_map(&raw.cells, &rep.cells).unwrap();
            assert_eq!(map.iter().collect::<BTreeSet<_>>().len(), 80);
        }
        for r in reps {
            let b = Board::new(r, &[true; 8], &cat);
            assert!(!b.sym.is_empty());
            assert!(!b.reflected.is_empty());
            for p in &b.placements {
                assert_eq!(p.mask.count_ones(), 4);
                assert_eq!(p.mask & b.full, p.mask);
                let cells: Vec<_> = b
                    .scaffold
                    .cells
                    .iter()
                    .enumerate()
                    .filter(|(i, _)| p.mask & (1u128 << i) != 0)
                    .map(|(_, p)| *p)
                    .collect();
                assert_eq!(canonical(&cells), canonical(&cat[p.kind].cells));
            }
        }
    }
}
