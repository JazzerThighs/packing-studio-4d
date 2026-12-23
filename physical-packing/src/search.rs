use crate::geometry::{Board, Mask};
#[derive(Clone, Debug)]
pub struct Task {
    pub board: usize,
    pub prefix: Vec<usize>,
    pub global_id: usize,
}
pub fn tasks(
    boards: &[Board],
    inventory: &Option<[u8; 8]>,
    depth: usize,
    shard: (usize, usize),
) -> Result<Vec<Task>, String> {
    fn split(
        b: &Board,
        bi: usize,
        inv: &Option<[u8; 8]>,
        left: Mask,
        used: &mut [u8; 8],
        path: &mut Vec<usize>,
        depth: usize,
        ordinal: &mut usize,
        out: &mut Vec<Task>,
        shard: (usize, usize),
    ) -> Result<(), String> {
        if depth == 0 || left == 0 {
            if *ordinal % shard.1 == shard.0 {
                out.push(Task {
                    board: bi,
                    prefix: path.clone(),
                    global_id: *ordinal,
                });
            }
            *ordinal += 1;
            if *ordinal > 5_000_000 {
                return Err("Task frontier exceeds five million; reduce --split-depth.".into());
            }
            return Ok(());
        }
        for pid in b.choices(left, used, inv) {
            let p = b.placements[pid];
            used[p.kind] += 1;
            path.push(pid);
            split(
                b,
                bi,
                inv,
                left ^ p.mask,
                used,
                path,
                depth - 1,
                ordinal,
                out,
                shard,
            )?;
            path.pop();
            used[p.kind] -= 1;
        }
        Ok(())
    }
    let mut out = Vec::new();
    let mut ordinal = 0;
    for (bi, b) in boards.iter().enumerate() {
        split(
            b,
            bi,
            inventory,
            b.full,
            &mut [0; 8],
            &mut Vec::new(),
            depth,
            &mut ordinal,
            &mut out,
            shard,
        )?;
    }
    Ok(out)
}
#[derive(Clone, Debug)]
pub struct Frame {
    pub choices: Vec<usize>,
    pub next: usize,
    pub via: Option<usize>,
}
#[derive(Clone, Debug)]
pub struct Dfs {
    pub left: Mask,
    pub used: [u8; 8],
    pub path: Vec<usize>,
    pub frames: Vec<Frame>,
    pub pending_leaf: bool,
}
pub enum Step {
    Advanced,
    Leaf(Vec<usize>),
    Done,
}
impl Dfs {
    pub fn new(b: &Board, t: &Task, inv: &Option<[u8; 8]>) -> Result<Self, String> {
        let mut s = Self {
            left: b.full,
            used: [0; 8],
            path: Vec::new(),
            frames: Vec::new(),
            pending_leaf: false,
        };
        for &pid in &t.prefix {
            s.apply(b, pid, inv)?;
        }
        if s.left == 0 {
            s.pending_leaf = true;
        } else {
            s.frames.push(Frame {
                choices: b.choices(s.left, &s.used, inv),
                next: 0,
                via: None,
            });
        }
        Ok(s)
    }
    fn apply(&mut self, b: &Board, pid: usize, inv: &Option<[u8; 8]>) -> Result<(), String> {
        let p = *b
            .placements
            .get(pid)
            .ok_or("Invalid placement id in checkpoint")?;
        if p.mask & self.left != p.mask
            || inv.as_ref().is_some_and(|v| self.used[p.kind] >= v[p.kind])
        {
            return Err("Overlapping placement or invalid inventory in checkpoint".into());
        }
        self.left ^= p.mask;
        self.used[p.kind] += 1;
        self.path.push(pid);
        Ok(())
    }
    fn unapply(&mut self, b: &Board) {
        let p = b.placements[self.path.pop().unwrap()];
        self.left |= p.mask;
        self.used[p.kind] -= 1;
    }
    pub fn step(&mut self, b: &Board, inv: &Option<[u8; 8]>, nodes: &mut u128) -> Step {
        if self.pending_leaf {
            self.pending_leaf = false;
            return Step::Leaf(self.path.clone());
        }
        let Some(f) = self.frames.last_mut() else {
            return Step::Done;
        };
        if f.next == f.choices.len() {
            let f = self.frames.pop().unwrap();
            if f.via.is_some() {
                self.unapply(b);
            }
            return Step::Advanced;
        }
        let pid = f.choices[f.next];
        f.next += 1;
        self.apply(b, pid, inv)
            .expect("Internal DFS candidate invariant");
        *nodes += 1;
        if self.left == 0 {
            let path = self.path.clone();
            self.unapply(b);
            return Step::Leaf(path);
        }
        let choices = b.choices(self.left, &self.used, inv);
        if choices.is_empty() {
            self.unapply(b);
        } else {
            self.frames.push(Frame {
                choices,
                next: 0,
                via: Some(pid),
            });
        }
        Step::Advanced
    }
    pub fn restore(
        b: &Board,
        t: &Task,
        inv: &Option<[u8; 8]>,
        frames: &[(Option<usize>, usize)],
        pending_leaf: bool,
    ) -> Result<Self, String> {
        let mut s = Self::new(b, t, inv)?;
        if s.left == 0 {
            if !frames.is_empty() {
                return Err("Frames on completed prefix".into());
            }
            s.pending_leaf = pending_leaf;
            return Ok(s);
        }
        if pending_leaf {
            return Err("Invalid pending leaf".into());
        }
        s.frames.clear();
        for (level, &(via, next)) in frames.iter().enumerate() {
            if level == 0 {
                if via.is_some() {
                    return Err("Root checkpoint frame has a parent".into());
                }
            } else {
                let parent = s.frames.last().unwrap();
                if parent.next == 0 || parent.choices.get(parent.next - 1).copied() != via {
                    return Err("Checkpoint parent choice mismatch".into());
                }
                s.apply(b, via.ok_or("Child without parent placement")?, inv)?;
            }
            let choices = b.choices(s.left, &s.used, inv);
            if next > choices.len() {
                return Err("Checkpoint cursor out of bounds".into());
            }
            s.frames.push(Frame { choices, next, via });
        }
        Ok(s)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::*;
    use std::collections::BTreeSet;
    fn tiny() -> Board {
        let cells = (0..2)
            .flat_map(|x| (0..2).flat_map(move |y| (0..2).map(move |z| [x, y, z])))
            .collect();
        let s = Scaffold {
            state: State {
                outer: 1,
                middle: 0,
                up: false,
            },
            witness: vec![],
            cells,
            slots: vec![],
        };
        Board::new(s, &[true; 8], &shapes())
    }
    fn collect(b: &Board, mut d: Dfs) -> Vec<Vec<Mask>> {
        let mut n = 0;
        let mut out = Vec::new();
        loop {
            match d.step(b, &None, &mut n) {
                Step::Done => break,
                Step::Leaf(p) => out.push(b.packing_key(&p)),
                _ => {}
            }
        }
        out
    }
    #[test]
    fn independent_small_cover() {
        let b = tiny();
        let result = collect(
            &b,
            Dfs::new(
                &b,
                &Task {
                    board: 0,
                    prefix: vec![],
                    global_id: 0,
                },
                &None,
            )
            .unwrap(),
        );
        let mut brute = BTreeSet::new();
        for p in &b.placements {
            for q in &b.placements {
                if p.mask & q.mask == 0 && p.mask | q.mask == b.full {
                    let mut k = vec![p.mask, q.mask];
                    k.sort();
                    brute.insert(k);
                }
            }
        }
        assert!(!brute.is_empty());
        assert_eq!(result.len(), brute.len());
        assert_eq!(result.into_iter().collect::<BTreeSet<_>>(), brute);
    }
    #[test]
    fn every_resume_boundary() {
        let b = tiny();
        let t = Task {
            board: 0,
            prefix: vec![],
            global_id: 0,
        };
        let mut d = Dfs::new(&b, &t, &None).unwrap();
        let whole = collect(&b, d.clone());
        let mut seen = Vec::new();
        let mut n = 0;
        loop {
            let frames: Vec<_> = d.frames.iter().map(|f| (f.via, f.next)).collect();
            let resumed = Dfs::restore(&b, &t, &None, &frames, d.pending_leaf).unwrap();
            let mut combined = seen.clone();
            combined.extend(collect(&b, resumed));
            assert_eq!(combined, whole);
            match d.step(&b, &None, &mut n) {
                Step::Done => break,
                Step::Leaf(p) => seen.push(b.packing_key(&p)),
                _ => {}
            }
        }
    }
    #[test]
    fn tasks_partition_search() {
        let b = tiny();
        let all = collect(
            &b,
            Dfs::new(
                &b,
                &Task {
                    board: 0,
                    prefix: vec![],
                    global_id: 0,
                },
                &None,
            )
            .unwrap(),
        );
        let mut union = Vec::new();
        for shard in 0..3 {
            for t in tasks(std::slice::from_ref(&b), &None, 1, (shard, 3)).unwrap() {
                union.extend(collect(&b, Dfs::new(&b, &t, &None).unwrap()));
            }
        }
        assert_eq!(all.len(), union.len());
        assert_eq!(
            all.into_iter().collect::<BTreeSet<_>>(),
            union.into_iter().collect()
        );
    }
}
