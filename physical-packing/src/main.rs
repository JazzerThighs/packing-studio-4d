mod checkpoint;
mod geometry;
mod search;
use checkpoint::{RunLock, Snapshot};
use geometry::*;
use search::*;
use std::{
    collections::BTreeSet,
    env,
    fs::{self, File, OpenOptions},
    io::{BufWriter, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
static STOP: AtomicBool = AtomicBool::new(false);
#[cfg(unix)]
extern "C" fn stop_signal(_: i32) {
    STOP.store(true, Ordering::Relaxed);
}
#[cfg(unix)]
fn install_stop() {
    unsafe {
        unsafe extern "C" {
            fn signal(sig: i32, handler: usize) -> usize;
        }
        signal(2, stop_signal as *const () as usize);
        signal(15, stop_signal as *const () as usize);
    }
}
#[cfg(windows)]
unsafe extern "system" fn stop_console(event: u32) -> i32 {
    if event == 0 || event == 1 {
        STOP.store(true, Ordering::Relaxed);
        1
    } else {
        0
    }
}
#[cfg(windows)]
fn install_stop() {
    unsafe {
        #[link(name = "Kernel32")]
        unsafe extern "system" {
            fn SetConsoleCtrlHandler(
                handler: Option<unsafe extern "system" fn(u32) -> i32>,
                add: i32,
            ) -> i32;
        }
        SetConsoleCtrlHandler(Some(stop_console), 1);
    }
}
#[cfg(not(any(unix, windows)))]
fn install_stop() {}
const HELP: &str = r#"physical-packing 0.1.0 — exact-cover search on Grant's physical 3^4 scaffold

cargo run --release -- catalog --out catalog
cargo run --release -- search --run runs/all --seconds 60
cargo run --release -- resume --run runs/all

Commands:
  catalog    Save all 16 physical states, their rotation maps, shapes and search boards.
  search     Start a NEW run (never overwrites an existing run).
  resume     Resume with the saved search definition; runtime limits may change.

Search options:
  --run DIR                 Output/checkpoint directory (default runs/all).
  --pieces all|planar|LIST   all = I,O,T,L,S,B,C1,C2; planar = I,O,T,L,S.
  --inventory I=2,O=3,...    Exact counts, omitted types are zero; total must be 20.
  --boards unique|all       Four proper-rotation classes or all 16 settled states.
  --config NAME             Restrict to one raw state shown by catalog.
  --symmetry rotations|none Deduplicate proper board rotations (default rotations).
  --split-depth N           Deterministic task frontier, 0..6 (default 2).
  --shard I/N               Zero-based disjoint worker partition (default 0/1).
  --count-only              Count without writing packing records.

Runtime options (also accepted by resume):
  --seconds N               Pause after N seconds (0 = unlimited).
  --max-solutions N         Pause after N NEW accepted packings (0 = unlimited).
  --max-nodes N             Pause after N NEW candidate expansions (0 = unlimited).
  --checkpoint-seconds N    Checkpoint/progress interval (default 30, at least 1).
  --recover-lock            Remove stale lock; ONLY after confirming no worker runs.

Ctrl+C requests a safe checkpoint. Creating DIR/STOP also pauses; remove it to resume.
JSONL records contain exact 80-bit piece masks and mirror keys; manifest has geometry witnesses.
Run scripts/verify.py with Python 3 to independently validate saved results.
"#;
#[derive(Clone)]
struct Spec {
    allowed: [bool; 8],
    inventory: Option<[u8; 8]>,
    all_boards: bool,
    config: Option<String>,
    symmetry: bool,
    split: usize,
    shard: (usize, usize),
    count_only: bool,
}
impl Default for Spec {
    fn default() -> Self {
        Self {
            allowed: [true; 8],
            inventory: None,
            all_boards: false,
            config: None,
            symmetry: true,
            split: 2,
            shard: (0, 1),
            count_only: false,
        }
    }
}
impl Spec {
    fn encode(&self) -> String {
        format!("physical-packing-spec-v1\npieces={}\ninventory={}\nboards={}\nconfig={}\nsymmetry={}\nsplit={}\nshard={}/{}\ncount_only={}\n",self.allowed.iter().enumerate().filter(|(_,x)|**x).map(|(i,_)|NAMES[i]).collect::<Vec<_>>().join(","),self.inventory.map(|inv|inv.iter().enumerate().filter(|(_,n)|**n>0).map(|(i,n)|format!("{}={n}",NAMES[i])).collect::<Vec<_>>().join(",")).unwrap_or("any".into()),if self.all_boards{"all"}else{"unique"},self.config.as_deref().unwrap_or("any"),if self.symmetry{"rotations"}else{"none"},self.split,self.shard.0,self.shard.1,self.count_only)
    }
    fn decode(text: &str) -> Result<Self, String> {
        if !text.starts_with("physical-packing-spec-v1\n") {
            return Err("Unrecognized search specification".into());
        }
        let mut s = Self::default();
        let mut seen = BTreeSet::new();
        for line in text.lines().skip(1) {
            let (k, v) = line.split_once('=').ok_or("Malformed specification")?;
            if !seen.insert(k) {
                return Err("Duplicate specification setting".into());
            }
            match k {
                "pieces" => s.allowed = pieces_arg(v)?,
                "inventory" => {
                    s.inventory = if v == "any" {
                        None
                    } else {
                        Some(inventory_arg(v)?)
                    }
                }
                "boards" => {
                    s.all_boards = match v {
                        "all" => true,
                        "unique" => false,
                        _ => return Err("Invalid boards".into()),
                    }
                }
                "config" => s.config = if v == "any" { None } else { Some(v.into()) },
                "symmetry" => {
                    s.symmetry = match v {
                        "rotations" => true,
                        "none" => false,
                        _ => return Err("Invalid symmetry".into()),
                    }
                }
                "split" => s.split = v.parse().map_err(|_| "Invalid split")?,
                "shard" => s.shard = shard_arg(v)?,
                "count_only" => s.count_only = v.parse().map_err(|_| "Invalid count flag")?,
                _ => return Err("Unknown specification setting".into()),
            }
        }
        if seen.len() != 8 {
            return Err("Incomplete specification".into());
        }
        s.validate()?;
        Ok(s)
    }
    fn validate(&self) -> Result<(), String> {
        if !self.allowed.iter().any(|&v| v) {
            return Err("No allowed pieces".into());
        }
        if self.split > 6 {
            return Err("--split-depth must be 0..6".into());
        }
        if let Some(inv) = self.inventory {
            if inv.iter().map(|&n| n as usize).sum::<usize>() != 20 {
                return Err("Full 80-cell packings require exactly 20 four-cube pieces".into());
            }
            for i in 0..8 {
                if inv[i] > 0 && !self.allowed[i] {
                    return Err(format!("Inventory includes excluded {}", NAMES[i]));
                }
            }
        }
        Ok(())
    }
}
fn pieces_arg(v: &str) -> Result<[bool; 8], String> {
    if v == "all" {
        return Ok([true; 8]);
    }
    let v = if v == "planar" { "I,O,T,L,S" } else { v };
    let mut allowed = [false; 8];
    for n in v.split(',') {
        let i = NAMES
            .iter()
            .position(|&x| x == n)
            .ok_or(format!("Unknown shape {n}; use {}", NAMES.join(",")))?;
        if allowed[i] {
            return Err("Repeated piece type".into());
        }
        allowed[i] = true;
    }
    Ok(allowed)
}
fn inventory_arg(v: &str) -> Result<[u8; 8], String> {
    let mut inv = [0; 8];
    let mut seen = BTreeSet::new();
    for part in v.split(',') {
        let (n, c) = part.split_once('=').ok_or("Use --inventory I=2,O=3,...")?;
        let i = NAMES
            .iter()
            .position(|&x| x == n)
            .ok_or(format!("Unknown shape {n}"))?;
        if !seen.insert(i) {
            return Err("Repeated inventory type".into());
        }
        inv[i] = c.parse().map_err(|_| "Invalid inventory count")?;
    }
    Ok(inv)
}
fn shard_arg(v: &str) -> Result<(usize, usize), String> {
    let (a, b) = v.split_once('/').ok_or("Use --shard I/N")?;
    let i = a.parse().map_err(|_| "Invalid shard index")?;
    let n = b.parse().map_err(|_| "Invalid shard count")?;
    if n == 0 || i >= n {
        return Err("Need 0 <= I < N".into());
    }
    Ok((i, n))
}
struct Args {
    command: String,
    dir: PathBuf,
    spec: Spec,
    seconds: f64,
    max_solutions: u128,
    max_nodes: u128,
    checkpoint: f64,
    recover: bool,
}
fn args() -> Result<Args, String> {
    let mut it = env::args().skip(1);
    let cmd = it.next().unwrap_or("help".into());
    if ["help", "--help", "-h"].contains(&cmd.as_str()) {
        println!("{HELP}");
        std::process::exit(0);
    }
    if !["catalog", "search", "resume"].contains(&cmd.as_str()) {
        return Err("Unknown command; use --help".into());
    }
    let mut a = Args {
        command: cmd,
        dir: PathBuf::from("runs/all"),
        spec: Spec::default(),
        seconds: 0.,
        max_solutions: 0,
        max_nodes: 0,
        checkpoint: 30.,
        recover: false,
    };
    let mut explicit_pieces = false;
    let mut explicit_inv = false;
    while let Some(flag) = it.next() {
        if a.command == "resume"
            && [
                "--pieces",
                "--inventory",
                "--boards",
                "--config",
                "--symmetry",
                "--split-depth",
                "--shard",
                "--count-only",
            ]
            .contains(&flag.as_str())
        {
            return Err(
                "Resume uses the saved search definition; start a new run to change it".into(),
            );
        }
        if flag == "--count-only" {
            a.spec.count_only = true;
            continue;
        }
        if flag == "--recover-lock" {
            a.recover = true;
            continue;
        }
        let value = it.next().ok_or(format!("Missing value for {flag}"))?;
        match flag.as_str() {
            "--run" | "--out" => a.dir = PathBuf::from(value),
            "--pieces" => {
                a.spec.allowed = pieces_arg(&value)?;
                explicit_pieces = true;
            }
            "--inventory" => {
                a.spec.inventory = Some(inventory_arg(&value)?);
                explicit_inv = true;
            }
            "--boards" => {
                a.spec.all_boards = match value.as_str() {
                    "all" => true,
                    "unique" => false,
                    _ => return Err("--boards must be unique or all".into()),
                }
            }
            "--config" => a.spec.config = Some(value),
            "--symmetry" => {
                a.spec.symmetry = match value.as_str() {
                    "rotations" => true,
                    "none" => false,
                    _ => return Err("--symmetry must be rotations or none".into()),
                }
            }
            "--split-depth" => a.spec.split = value.parse().map_err(|_| "Invalid split depth")?,
            "--shard" => a.spec.shard = shard_arg(&value)?,
            "--seconds" => a.seconds = value.parse().map_err(|_| "Invalid seconds")?,
            "--max-solutions" => {
                a.max_solutions = value.parse().map_err(|_| "Invalid max solutions")?
            }
            "--max-nodes" => a.max_nodes = value.parse().map_err(|_| "Invalid max nodes")?,
            "--checkpoint-seconds" => {
                a.checkpoint = value.parse().map_err(|_| "Invalid checkpoint interval")?
            }
            _ => return Err(format!("Unknown option {flag}")),
        }
    }
    if explicit_inv && !explicit_pieces {
        a.spec.allowed = a.spec.inventory.unwrap().map(|n| n > 0);
    }
    if !a.seconds.is_finite() || a.seconds < 0. || !a.checkpoint.is_finite() || a.checkpoint < 1. {
        return Err(
            "Seconds must be nonnegative; checkpoint interval must be at least 1 second".into(),
        );
    }
    a.spec.validate()?;
    Ok(a)
}
fn quote(s: &str) -> String {
    let mut q = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => q.push_str("\\\""),
            '\\' => q.push_str("\\\\"),
            '\n' => q.push_str("\\n"),
            '\r' => q.push_str("\\r"),
            '\t' => q.push_str("\\t"),
            c if c < ' ' => q.push_str(&format!("\\u{:04x}", c as u32)),
            _ => q.push(c),
        }
    }
    q.push('"');
    q
}
fn strings(v: &[String]) -> String {
    format!(
        "[{}]",
        v.iter().map(|s| quote(s)).collect::<Vec<_>>().join(",")
    )
}
fn points(v: &[Point]) -> String {
    format!(
        "[{}]",
        v.iter()
            .map(|p| format!("[{},{},{}]", p[0], p[1], p[2]))
            .collect::<Vec<_>>()
            .join(",")
    )
}
fn nums(v: &[usize]) -> String {
    format!(
        "[{}]",
        v.iter()
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join(",")
    )
}
fn board_json(s: &Scaffold) -> String {
    format!("{{\"id\":{},\"outer\":{},\"middle\":{},\"direction\":{},\"witness\":{},\"cells\":{},\"slots\":{}}}",quote(&s.state.name()),s.state.outer,s.state.middle,quote(if s.state.up{"UP"}else{"FRONT"}),strings(&s.witness),points(&s.cells),strings(&s.slots))
}
fn manifest(spec: &Spec, boards: &[Board], all: &[Scaffold], cat: &[Shape]) -> String {
    let rep = unique_boards(all);
    let aliases: Vec<_> = all
        .iter()
        .map(|s| {
            let r = rep
                .iter()
                .find(|b| canonical(&b.cells) == canonical(&s.cells))
                .unwrap();
            format!(
                "{{\"configuration\":{},\"representative\":{},\"to_representative\":{}}}",
                quote(&s.state.name()),
                quote(&r.state.name()),
                nums(&index_map(&s.cells, &r.cells).unwrap())
            )
        })
        .collect();
    let shape_json: Vec<_> = cat
        .iter()
        .map(|s| {
            format!(
                "{{\"id\":{},\"cells\":{},\"orientation_count\":{},\"mirror\":{}}}",
                quote(s.name),
                points(&s.cells),
                s.orientations.len(),
                quote(cat[s.mirror].name)
            )
        })
        .collect();
    let board_info:Vec<_>=boards.iter().map(|b|format!("{{\"id\":{},\"placement_count\":{},\"proper_symmetries\":{},\"improper_symmetries\":{}}}",quote(&b.scaffold.state.name()),b.placements.len(),b.sym.len(),b.reflected.len())).collect();
    format!("{{\"format\":\"physical-packing-manifest-v1\",\"upstream_commit\":{},\"model\":\"settled-unit-cube-scaffold; existential fit; no sticker permutations or insertion-path constraint\",\"spec\":{},\"raw_configurations\":[{}],\"rotation_aliases\":[{}],\"shapes\":[{}],\"search_boards\":[{}]}}\n",quote(REVISION),quote(&spec.encode()),all.iter().map(board_json).collect::<Vec<_>>().join(","),aliases.join(","),shape_json.join(","),board_info.join(","))
}
fn mask_key(masks: &[Mask]) -> String {
    masks
        .iter()
        .map(|m| format!("{m:020x}"))
        .collect::<Vec<_>>()
        .join(".")
}
fn result_json(b: &Board, t: &Task, path: &[usize], sequence: u128) -> String {
    let mut ps: Vec<_> = path.iter().map(|&i| b.placements[i]).collect();
    ps.sort_by_key(|p| p.mask);
    let key = mask_key(&ps.iter().map(|p| p.mask).collect::<Vec<_>>());
    let mirror = b
        .reflected
        .iter()
        .map(|r| {
            let mut k: Vec<_> = ps.iter().map(|p| mapped(p.mask, r)).collect();
            k.sort();
            k
        })
        .min()
        .map(|k| mask_key(&k));
    format!("{{\"sequence\":\"{sequence}\",\"configuration\":{},\"task\":{},\"key\":{},\"mirror_key\":{},\"self_mirror\":{},\"pieces\":[{}]}}\n",quote(&b.scaffold.state.name()),t.global_id,quote(&key),mirror.map(|k|quote(&k)).unwrap_or("null".into()),b.self_mirror(path),ps.iter().map(|p|format!("{{\"shape\":{},\"mask\":\"{:020x}\"}}",quote(NAMES[p.kind]),p.mask)).collect::<Vec<_>>().join(","))
}
fn write_new(path: &Path, data: &str) -> Result<(), String> {
    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| format!("{}: {e}", path.display()))?;
    f.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
    f.sync_all().map_err(|e| e.to_string())
}
fn summary(
    dir: &Path,
    s: &Snapshot,
    total: usize,
    complete: bool,
    reason: &str,
) -> Result<(), String> {
    let text=format!("{{\"complete\":{complete},\"reason\":{},\"tasks_completed\":{},\"tasks_total\":{total},\"nodes\":\"{}\",\"exact_covers\":\"{}\",\"accepted_packings\":\"{}\",\"committed_output_bytes\":{},\"checkpoint_generation\":{}}}\n",quote(reason),s.task,s.nodes,s.leaves,s.accepted,s.output_bytes,s.generation);
    fs::write(dir.join("summary.json"), text).map_err(|e| e.to_string())
}
fn run() -> Result<(), String> {
    let mut a = args()?;
    if a.command == "resume" {
        a.spec = Spec::decode(&checkpoint::read_text(&a.dir.join("search.txt"))?)?;
    }
    let all = scaffolds();
    let catalog = shapes();
    let selected = if let Some(ref name) = a.spec.config {
        vec![all
            .iter()
            .find(|b| b.state.name() == *name)
            .ok_or(format!("Unknown config {name}; run catalog"))?
            .clone()]
    } else if a.spec.all_boards {
        all.clone()
    } else {
        unique_boards(&all)
    };
    let boards: Vec<_> = selected
        .into_iter()
        .map(|b| Board::new(b, &a.spec.allowed, &catalog))
        .collect();
    let metadata = manifest(&a.spec, &boards, &all, &catalog);
    let signature = checkpoint::checksum(metadata.as_bytes());
    if a.command == "catalog" {
        fs::create_dir_all(&a.dir).map_err(|e| e.to_string())?;
        write_new(&a.dir.join("manifest.json"), &metadata)?;
        println!(
            "16 raw arrangements; 4 geometries up to proper rotations. Saved {}",
            a.dir.join("manifest.json").display()
        );
        for b in boards {
            println!(
                "{}: {} placements, {} rotation symmetries",
                b.scaffold.state.name(),
                b.placements.len(),
                b.sym.len()
            );
        }
        return Ok(());
    }
    if a.command == "search" {
        fs::create_dir_all(&a.dir).map_err(|e| e.to_string())?;
        if fs::read_dir(&a.dir)
            .map_err(|e| e.to_string())?
            .next()
            .is_some()
        {
            return Err(
                "New-run directory is not empty. Use resume, or a different --run directory."
                    .into(),
            );
        }
    }
    let _lock = RunLock::acquire(&a.dir, a.recover)?;
    install_stop();
    let task_list = tasks(&boards, &a.spec.inventory, a.spec.split, a.spec.shard)?;
    println!(
        "{} boards, {} tasks in shard {}/{}. Shape set: {}",
        boards.len(),
        task_list.len(),
        a.spec.shard.0,
        a.spec.shard.1,
        NAMES
            .iter()
            .enumerate()
            .filter(|(i, _)| a.spec.allowed[*i])
            .map(|(_, n)| *n)
            .collect::<Vec<_>>()
            .join(",")
    );
    let mut s;
    let file: File;
    let mut dfs;
    if a.command == "search" {
        write_new(&a.dir.join("search.txt"), &a.spec.encode())?;
        write_new(&a.dir.join("manifest.json"), &metadata)?;
        file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .read(true)
            .open(a.dir.join("packings.jsonl"))
            .map_err(|e| e.to_string())?;
        s = Snapshot {
            signature,
            ..Default::default()
        };
        dfs = None;
        checkpoint::save(&a.dir, &mut s)?;
    } else {
        if checkpoint::read_text(&a.dir.join("manifest.json"))? != metadata {
            return Err("Manifest differs from the current engine/model. Resume with the original program and inputs.".into());
        }
        file = OpenOptions::new()
            .read(true)
            .write(true)
            .open(a.dir.join("packings.jsonl"))
            .map_err(|e| e.to_string())?;
        s = checkpoint::load(
            &a.dir,
            signature,
            file.metadata().map_err(|e| e.to_string())?.len(),
        )?;
        if s.task > task_list.len() || s.active && s.task == task_list.len() {
            return Err("Checkpoint task outside frontier".into());
        }
        file.set_len(s.output_bytes).map_err(|e| e.to_string())?;
        use std::io::{Seek, SeekFrom};
        let mut f = &file;
        f.seek(SeekFrom::Start(s.output_bytes))
            .map_err(|e| e.to_string())?;
        dfs = if s.active {
            let t = &task_list[s.task];
            Some(Dfs::restore(
                &boards[t.board],
                t,
                &a.spec.inventory,
                &s.frames,
                s.pending_leaf,
            )?)
        } else {
            None
        };
        println!(
            "Resumed generation {}; accepted {} packings.",
            s.generation, s.accepted
        );
    }
    let mut writer = BufWriter::with_capacity(1 << 20, file);
    let start = Instant::now();
    let mut last = start;
    let start_nodes = s.nodes;
    let start_accepted = s.accepted;
    let mut steps = 0u64;
    let mut output_bytes = s.output_bytes;
    let reason;
    loop {
        if s.task == task_list.len() {
            reason = "exhausted";
            break;
        }
        if a.max_solutions > 0 && s.accepted - start_accepted >= a.max_solutions {
            reason = "solution_limit";
            break;
        }
        if a.max_nodes > 0 && s.nodes - start_nodes >= a.max_nodes {
            reason = "node_limit";
            break;
        }
        if steps % 1024 == 0 {
            if STOP.load(Ordering::Relaxed) {
                reason = "signal";
                break;
            }
            if a.dir.join("STOP").exists() {
                reason = "stop_file";
                break;
            }
            if a.seconds > 0. && start.elapsed().as_secs_f64() >= a.seconds {
                reason = "time_limit";
                break;
            }
        }
        let t = &task_list[s.task];
        let b = &boards[t.board];
        if dfs.is_none() {
            dfs = Some(Dfs::new(b, t, &a.spec.inventory)?);
        }
        match dfs
            .as_mut()
            .unwrap()
            .step(b, &a.spec.inventory, &mut s.nodes)
        {
            Step::Done => {
                s.task += 1;
                dfs = None;
            }
            Step::Leaf(path) => {
                s.leaves += 1;
                if !a.spec.symmetry || b.canonical_packing(&path) {
                    s.accepted += 1;
                    if !a.spec.count_only {
                        let record = result_json(b, t, &path, s.accepted);
                        writer
                            .write_all(record.as_bytes())
                            .map_err(|e| e.to_string())?;
                        output_bytes += record.len() as u64;
                    }
                }
            }
            Step::Advanced => {}
        }
        steps += 1;
        if steps % 1024 == 0 && last.elapsed() >= Duration::from_secs_f64(a.checkpoint) {
            writer.flush().map_err(|e| e.to_string())?;
            writer.get_ref().sync_all().map_err(|e| e.to_string())?;
            s.output_bytes = output_bytes;
            s.capture(&dfs);
            checkpoint::save(&a.dir, &mut s)?;
            summary(&a.dir, &s, task_list.len(), false, "running")?;
            eprintln!("elapsed {:.1}s | tasks {}/{} | nodes {} ({:.0}/s) | exact covers {} | accepted {} | checkpoint {}",start.elapsed().as_secs_f64(),s.task,task_list.len(),s.nodes,(s.nodes-start_nodes) as f64/start.elapsed().as_secs_f64().max(0.001),s.leaves,s.accepted,s.generation);
            last = Instant::now();
        }
    }
    writer.flush().map_err(|e| e.to_string())?;
    writer.get_ref().sync_all().map_err(|e| e.to_string())?;
    s.output_bytes = output_bytes;
    s.capture(&dfs);
    checkpoint::save(&a.dir, &mut s)?;
    summary(
        &a.dir,
        &s,
        task_list.len(),
        s.task == task_list.len(),
        reason,
    )?;
    println!(
        "{}: {} accepted packings, {} exact covers, {} nodes; task {}/{}. Checkpoint saved in {}.",
        if s.task == task_list.len() {
            "COMPLETE"
        } else {
            "PAUSED"
        },
        s.accepted,
        s.leaves,
        s.nodes,
        s.task,
        task_list.len(),
        a.dir.display()
    );
    Ok(())
}
fn main() {
    if let Err(e) = run() {
        eprintln!("Error: {e}");
        std::process::exit(1);
    }
}
