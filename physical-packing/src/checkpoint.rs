use crate::search::Dfs;
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
};
// Non-cryptographic corruption detection; this is not a security or authenticity checksum.
pub fn checksum(data: &[u8]) -> u64 {
    data.iter().fold(0xcbf29ce484222325u64, |h, b| {
        (h ^ *b as u64).wrapping_mul(0x100000001b3)
    })
}
#[derive(Clone, Debug, Default)]
pub struct Snapshot {
    pub generation: u64,
    pub signature: u64,
    pub task: usize,
    pub nodes: u128,
    pub leaves: u128,
    pub accepted: u128,
    pub output_bytes: u64,
    pub active: bool,
    pub pending_leaf: bool,
    pub frames: Vec<(Option<usize>, usize)>,
}
impl Snapshot {
    pub fn capture(&mut self, dfs: &Option<Dfs>) {
        self.active = dfs.is_some();
        self.pending_leaf = dfs.as_ref().is_some_and(|d| d.pending_leaf);
        self.frames = dfs
            .as_ref()
            .map(|d| d.frames.iter().map(|f| (f.via, f.next)).collect())
            .unwrap_or_default();
    }
    pub fn encode(&self) -> String {
        let mut s = format!(
            "PHYSPACK_CHECKPOINT_V1\n{} {} {} {} {} {} {} {} {}\n",
            self.generation,
            self.signature,
            self.task,
            self.nodes,
            self.leaves,
            self.accepted,
            self.output_bytes,
            self.active as u8,
            self.pending_leaf as u8
        );
        for (via, next) in &self.frames {
            s += &format!(
                "{} {}\n",
                via.map(|v| v.to_string()).unwrap_or("-".into()),
                next
            );
        }
        format!("{:016x}\n{}", checksum(s.as_bytes()), s)
    }
    pub fn decode(text: &str) -> Result<Self, String> {
        let (hash, body) = text.split_once('\n').ok_or("Truncated checkpoint")?;
        if u64::from_str_radix(hash, 16).map_err(|_| "Invalid checksum")?
            != checksum(body.as_bytes())
        {
            return Err("Checkpoint checksum mismatch".into());
        }
        let mut lines = body.lines();
        if lines.next() != Some("PHYSPACK_CHECKPOINT_V1") {
            return Err("Unknown checkpoint version".into());
        }
        let fields: Vec<_> = lines
            .next()
            .ok_or("Missing fields")?
            .split_whitespace()
            .collect();
        if fields.len() != 9 {
            return Err("Wrong checkpoint fields".into());
        }
        macro_rules! p {
            ($i:expr) => {
                fields[$i]
                    .parse()
                    .map_err(|_| "Invalid checkpoint number")?
            };
        }
        if !["0", "1"].contains(&fields[7]) || !["0", "1"].contains(&fields[8]) {
            return Err("Invalid checkpoint flags".into());
        }
        let mut s = Self {
            generation: p!(0),
            signature: p!(1),
            task: p!(2),
            nodes: p!(3),
            leaves: p!(4),
            accepted: p!(5),
            output_bytes: p!(6),
            active: fields[7] == "1",
            pending_leaf: fields[8] == "1",
            frames: vec![],
        };
        for l in lines {
            let v: Vec<_> = l.split_whitespace().collect();
            if v.len() != 2 {
                return Err("Invalid frame".into());
            }
            s.frames.push((
                if v[0] == "-" {
                    None
                } else {
                    Some(v[0].parse().map_err(|_| "Invalid placement")?)
                },
                v[1].parse().map_err(|_| "Invalid cursor")?,
            ));
        }
        if !s.active && (!s.frames.is_empty() || s.pending_leaf) {
            return Err("Inactive checkpoint has DFS state".into());
        }
        Ok(s)
    }
}
pub fn save(dir: &Path, s: &mut Snapshot) -> Result<(), String> {
    s.generation += 1;
    let slot = dir.join(if s.generation % 2 == 0 {
        "checkpoint.a"
    } else {
        "checkpoint.b"
    });
    let temp = dir.join("checkpoint.tmp");
    {
        let mut f = File::create(&temp).map_err(|e| e.to_string())?;
        f.write_all(s.encode().as_bytes())
            .map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
    }
    if slot.exists() {
        fs::remove_file(&slot).map_err(|e| e.to_string())?;
    }
    fs::rename(temp, slot).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    File::open(dir)
        .and_then(|f| f.sync_all())
        .map_err(|e| e.to_string())?;
    Ok(())
}
pub fn load(dir: &Path, signature: u64, output_len: u64) -> Result<Snapshot, String> {
    let mut valid = Vec::new();
    let mut errors = Vec::new();
    for name in ["checkpoint.a", "checkpoint.b"] {
        let path = dir.join(name);
        if !path.exists() {
            continue;
        }
        let r = fs::read_to_string(path)
            .map_err(|e| e.to_string())
            .and_then(|t| Snapshot::decode(&t));
        match r {
            Ok(s) if s.signature == signature && s.output_bytes <= output_len => valid.push(s),
            Ok(_) => errors.push(format!(
                "{name}: incompatible configuration or truncated output"
            )),
            Err(e) => errors.push(format!("{name}: {e}")),
        }
    }
    valid
        .into_iter()
        .max_by_key(|s| s.generation)
        .ok_or(format!("No usable checkpoint. {}", errors.join("; ")))
}
pub struct RunLock(PathBuf);
impl RunLock {
    pub fn acquire(dir: &Path, recover: bool) -> Result<Self, String> {
        let p = dir.join("RUNNING.lock");
        if recover && p.exists() {
            fs::remove_file(&p).map_err(|e| e.to_string())?;
        }
        let mut f=OpenOptions::new().write(true).create_new(true).open(&p).map_err(|e|format!("Cannot lock this run: {e}. If a crashed worker left RUNNING.lock, confirm no worker is running, then use --recover-lock."))?;
        writeln!(f, "pid={}", std::process::id()).map_err(|e| e.to_string())?;
        Ok(Self(p))
    }
}
impl Drop for RunLock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
pub fn read_text(path: &Path) -> Result<String, String> {
    let mut s = String::new();
    File::open(path)
        .and_then(|mut f| f.read_to_string(&mut s))
        .map_err(|e| e.to_string())?;
    Ok(s)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn roundtrip_corruption() {
        let s = Snapshot {
            signature: 1,
            active: true,
            frames: vec![(None, 4), (Some(6), 3)],
            ..Default::default()
        };
        let text = s.encode();
        assert_eq!(Snapshot::decode(&text).unwrap().frames, s.frames);
        assert!(Snapshot::decode(&text.replace("PHYSPACK", "XHYSPACK")).is_err());
    }
}
