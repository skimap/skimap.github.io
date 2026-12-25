//! Ski track tile renderer.
//!
//! Reads GPX tracks, classifies every point by measured steepness (European piste
//! colours with intermediate shades) or as lift/uphill, and renders two XYZ raster
//! tile sets:
//!   <output>/piste/{z}/{x}/{y}.png  main layer: steepness, white casing, dashed lifts
//!   <output>/heat/{z}/{x}/{y}.png   secondary layer: how often each line is skied
//!
//! Tiles are 512 px (shown in 256 px slots, i.e. retina density), written as 8-bit
//! palette PNGs, and only rewritten when their bytes change, so a re-render leaves
//! unchanged tiles alone and an upload sync only sends what changed.
//!
//! Run `ski_renderer --help` for options. Default paths are found from the repo root
//! whether it is started from the repo root or from `ski_renderer/`.

use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::fs;
use std::io::{BufReader, Cursor, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

use chrono::{DateTime, Utc};
use glob::glob;
use gpx::{read, Gpx};
use indicatif::{ProgressBar, ProgressStyle};
use rayon::prelude::*;
use serde_json::Value;
use tiny_skia::{Color, ColorU8, LineCap, LineJoin, Paint, Path as SkPath, PathBuilder, Pixmap, Stroke, StrokeDash, Transform};

const TILE: u32 = 512;
/// Bump when drawing changes, so cached tiles are re-rendered.
const STYLE_VERSION: u32 = 2;
const EARTH_RADIUS: f64 = 6371000.0;

// --- CLASSIFICATION -----------------------------------------------------------------

/// Half-width of the distance window used for gradient (metres each side).
const GRADIENT_HALF_WINDOW_M: f64 = 30.0;
/// Colour runs shorter than this are merged into their neighbour.
const MIN_RUN_M: f64 = 40.0;
/// Rising faster than this (and not a lift) counts as uphill: skinning, walking, drag lifts.
const UPHILL_GRADIENT: f64 = 0.03;
/// Gradients steeper than this (45 degrees) are elevation glitches (barometer calibration,
/// signal loss), not terrain: such points keep the previous class instead of painting black.
const MAX_PLAUSIBLE_GRADIENT: f64 = 1.0;
/// A rise between two downhill stretches stays in the descent within these limits; the same rule
/// and numbers as day/clean.py, which has no lift lines.
const RISE_MAX_LEN_M: f64 = 600.0;
const RISE_MAX_CLIMB_M: f64 = 25.0;
const RISE_MAX_S: f64 = 360.0;
const RISE_FREE_CLIMB_M: f64 = 5.0; // a higher climb needs as much descent on both sides
/// A falling stretch shorter than this is skiing under a lift, not a ride down: a ride goes from
/// station to station.
const RIDE_DOWN_MIN_M: f64 = 200.0;
/// Lift detection flickers on a ride: falling UP pieces under one line with gaps under this are one ride.
const RIDE_GAP_MAX_M: f64 = 60.0;
const MAX_STEP_M: f64 = 250.0; // a longer step between two points is a hole in the recording; day/clean.py has the same
const RIDE_LINE_M: f64 = 10.0; // a piece is under a line when most of its points are this close
/// A counter-slope this high and long is a rise, also when it is shorter than MIN_RUN_M.
const RISE_MIN_CLIMB_M: f64 = 2.5;
const RISE_MIN_LEN_M: f64 = 25.0;
const RISE_MAX_GRADE: f64 = 0.12; // steeper on so short a stretch is height noise
const RISE_DIP_M: f64 = 0.5; // a climb goes on over a dip no deeper than this
/// One recording cannot tell a counter-slope of a few metres from height noise, so the other passes
/// within RISE_SEEN_NEAR_M of both its ends must climb RISE_SEEN_M there too (their median).
const RISE_SEEN_M: f64 = 1.5;
const RISE_SEEN_NEAR_M: f64 = 10.0;
const CARPET_MIN_NET_M: f64 = 12.0; // magic carpet: a slow, long climb
const CARPET_MIN_S: f64 = 120.0;
const CARPET_MAX_SPEED: f64 = 2.5; // m/s
const TOW_MIN_NET_M: f64 = 8.0; // short drag lift or chair: straight and steady
const TOW_MIN_S: f64 = 40.0;
const TOW_MIN_SPEED: f64 = 1.5; // m/s
const TOW_MAX_SPEED: f64 = 6.0; // m/s
const TOW_MAX_DETOUR: f64 = 1.05; // track length over straight distance
const TOW_MAX_SPEED_SPREAD: f64 = 0.35; // standard deviation over mean of the step speeds

/// Upper bounds (as positive steepness) of the eight piste classes.
/// European norm (e.g. ÖNORM S 4611 / DIN 32912): blue up to 25%, red up to 40%, black above.
const PISTE_LIMITS: [f64; 7] = [0.10, 0.18, 0.25, 0.30, 0.35, 0.40, 0.50];

/// Eight shades: three blues, three reds, two blacks. Keep in sync with frontend/src/legend.ts.
const PISTE_COLORS: [u32; 8] = [
    0x74b9f0, // < 10 %   light blue
    0x2f86e0, // 10-18 %  blue
    0x0d4fb0, // 18-25 %  deep blue
    0xef6f6c, // 25-30 %  light red
    0xd7262b, // 30-35 %  red
    0x8e0f14, // 35-40 %  deep red
    0x4b4b4b, // 40-50 %  charcoal
    0x000000, // > 50 %   black
];
const LIFT_COLOR: u32 = 0x6b7280;
const UP: u8 = 255;
/// A short climb inside a descent: skied through, not a lift.
const RISE: u8 = 254;
/// Keep in sync with RISE_COLOR in frontend/src/legend.ts.
const RISE_COLOR: u32 = 0x9aa8bd;

// Heat ramp (magma-like): few passes -> many passes.
const HEAT_STOPS: [(f32, u32); 5] = [(0.0, 0x3b0f70), (0.3, 0x8c2981), (0.55, 0xde4968), (0.8, 0xfe9f6d), (1.0, 0xfcfdbf)];

// --- CONFIG -------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Layer { Piste, Heat }

impl Layer {
    fn name(self) -> &'static str { match self { Layer::Piste => "piste", Layer::Heat => "heat" } }
}

struct Config {
    input: PathBuf,
    output: PathBuf,
    lifts: PathBuf,
    min_zoom: u8,
    max_zoom_piste: u8,
    max_zoom_heat: u8,
    layers: Vec<Layer>,
    prune: bool,
    force: bool,
    debug_dir: Option<PathBuf>,
    export: Option<PathBuf>,
}

const HELP: &str = "ski_renderer: render ski track tiles

Options (defaults in brackets):
  --input DIR          GPX folder                      [<repo>/tracks/raw/all]
  --output DIR         tile root                       [<repo>/tiles]
  --lifts FILE         lift GeoJSON (LineStrings)      [<repo>/json/lifts/lifts.geojson]
  --min-zoom N                                         [6]
  --max-zoom N         piste layer                     [18]
  --heat-max-zoom N    heat layer                      [16]
  --layers LIST        piste,heat                      [piste,heat]
  --prune              delete tiles no longer produced
  --force              re-render every tile, ignoring the cache manifest
  --debug-dir DIR      write a per-track classification CSV
  --export-geojson F   also write classified pieces as line-delimited GeoJSON to F,
                       descents to F.descents.geojson, stats + profiles to F.descents.json
                       and every descent point (d,lon,lat,ele,t) to F.points.csv
                       (input for vector tiles; tiles are still rendered unless --layers none)
";

fn repo_root() -> PathBuf {
    for c in [".", ".."] {
        if Path::new(c).join("ski_renderer").join("Cargo.toml").exists() { return PathBuf::from(c); }
    }
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn parse_args() -> Config {
    let root = repo_root();
    let mut c = Config {
        input: root.join("tracks/raw/all"),
        output: root.join("tiles"),
        lifts: root.join("json/lifts/lifts.geojson"),
        min_zoom: 6, max_zoom_piste: 18, max_zoom_heat: 16,
        layers: vec![Layer::Piste, Layer::Heat],
        prune: false, force: false, debug_dir: None, export: None,
    };
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut i = 0;
    let val = |i: usize| args.get(i + 1).cloned().unwrap_or_else(|| { eprintln!("missing value for {}", args[i]); std::process::exit(2) });
    let num = |s: String| s.parse::<u8>().unwrap_or_else(|_| { eprintln!("not a zoom level: {}", s); std::process::exit(2) });
    while i < args.len() {
        match args[i].as_str() {
            "--input" => { c.input = val(i).into(); i += 1; }
            "--output" => { c.output = val(i).into(); i += 1; }
            "--lifts" => { c.lifts = val(i).into(); i += 1; }
            "--min-zoom" => { c.min_zoom = num(val(i)); i += 1; }
            "--max-zoom" => { c.max_zoom_piste = num(val(i)); i += 1; }
            "--heat-max-zoom" => { c.max_zoom_heat = num(val(i)); i += 1; }
            "--layers" => {
                c.layers = val(i).split(',').filter(|s| s.trim() != "none").map(|s| match s.trim() {
                    "piste" => Layer::Piste, "heat" => Layer::Heat,
                    o => { eprintln!("unknown layer {}", o); std::process::exit(2) }
                }).collect();
                i += 1;
            }
            "--prune" => c.prune = true,
            "--force" => c.force = true,
            "--debug-dir" => { c.debug_dir = Some(val(i).into()); i += 1; }
            "--export-geojson" => { c.export = Some(val(i).into()); i += 1; }
            "-h" | "--help" => { print!("{}", HELP); std::process::exit(0) }
            o => { eprintln!("unknown option {}\n\n{}", o, HELP); std::process::exit(2) }
        }
        i += 1;
    }
    c
}

// --- GEOMETRY -----------------------------------------------------------------------

#[derive(Clone)]
struct Point { lat: f64, lon: f64, ele: f64, time: Option<DateTime<Utc>>, mx: f64, my: f64 }

/// A run of consecutive points with one class. Coordinates are Web Mercator in [0, 1].
struct Run { pts: Vec<(f64, f64)>, class: u8 }

fn to_rad(d: f64) -> f64 { d.to_radians() }

fn haversine(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let (dlat, dlon) = (to_rad(lat2 - lat1), to_rad(lon2 - lon1));
    let a = (dlat / 2.0).sin().powi(2) + to_rad(lat1).cos() * to_rad(lat2).cos() * (dlon / 2.0).sin().powi(2);
    2.0 * EARTH_RADIUS * a.sqrt().asin()
}
fn dist(a: &Point, b: &Point) -> f64 { haversine(a.lat, a.lon, b.lat, b.lon) }

fn mercator(lat: f64, lon: f64) -> (f64, f64) {
    ((lon + 180.0) / 360.0, (1.0 - to_rad(lat).tan().asinh() / std::f64::consts::PI) / 2.0)
}

fn dist_to_segment(lat: f64, lon: f64, lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let mlat = 111111.0;
    let mlon = 111111.0 * to_rad(lat).cos();
    let (x, y, x1, y1, x2, y2) = (lon * mlon, lat * mlat, lon1 * mlon, lat1 * mlat, lon2 * mlon, lat2 * mlat);
    let (dx, dy) = (x2 - x1, y2 - y1);
    if dx == 0.0 && dy == 0.0 { return ((x - x1).powi(2) + (y - y1).powi(2)).sqrt(); }
    let t = (((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)).clamp(0.0, 1.0);
    ((x - (x1 + t * dx)).powi(2) + (y - (y1 + t * dy)).powi(2)).sqrt()
}

// --- LIFT DATABASE ------------------------------------------------------------------

/// Grid index of lift segments (not whole lifts), so a lookup only scans nearby segments.
struct LiftDatabase { segs: Vec<((f64, f64), (f64, f64))>, lines: Vec<u32>, grid: HashMap<(i32, i32), Vec<u32>>, cell: f64 }

impl LiftDatabase {
    fn new() -> Self { LiftDatabase { segs: vec![], lines: vec![], grid: HashMap::new(), cell: 0.002 } }
    fn is_empty(&self) -> bool { self.segs.is_empty() }

    fn add_line(&mut self, pts: &[(f64, f64)]) {
        let line = self.lines.last().map_or(0, |&l| l + 1);
        for w in pts.windows(2) {
            let id = self.segs.len() as u32;
            self.segs.push((w[0], w[1]));
            self.lines.push(line);
            let (la0, la1) = (w[0].0.min(w[1].0), w[0].0.max(w[1].0));
            let (lo0, lo1) = (w[0].1.min(w[1].1), w[0].1.max(w[1].1));
            for gx in ((la0 / self.cell).floor() as i32 - 1)..=((la1 / self.cell).floor() as i32 + 1) {
                for gy in ((lo0 / self.cell).floor() as i32 - 1)..=((lo1 / self.cell).floor() as i32 + 1) {
                    self.grid.entry((gx, gy)).or_default().push(id);
                }
            }
        }
    }

    /// The line that most of these points are within RIDE_LINE_M of, if more than half are.
    fn line_under(&self, pts: &[Point]) -> Option<u32> {
        let mut votes: HashMap<u32, usize> = HashMap::new();
        for q in pts {
            let key = ((q.lat / self.cell).floor() as i32, (q.lon / self.cell).floor() as i32);
            let best = self.grid.get(&key).into_iter().flatten().map(|&id| {
                let (p1, p2) = self.segs[id as usize];
                (dist_to_segment(q.lat, q.lon, p1.0, p1.1, p2.0, p2.1), self.lines[id as usize])
            }).min_by(|a, b| a.0.total_cmp(&b.0));
            if let Some((d, line)) = best { if d <= RIDE_LINE_M { *votes.entry(line).or_default() += 1; } }
        }
        votes.into_iter().find(|&(_, n)| 2 * n > pts.len()).map(|(line, _)| line)
    }

    /// (distance in metres, direction of the nearest lift segment in local metres)
    fn nearest(&self, lat: f64, lon: f64) -> (f64, Option<(f64, f64)>) {
        let key = ((lat / self.cell).floor() as i32, (lon / self.cell).floor() as i32);
        let mut best = (f64::MAX, None);
        if let Some(ids) = self.grid.get(&key) {
            for &id in ids {
                let (p1, p2) = self.segs[id as usize];
                let d = dist_to_segment(lat, lon, p1.0, p1.1, p2.0, p2.1);
                if d < best.0 {
                    let mlon = 111111.0 * to_rad(p1.0).cos();
                    best = (d, Some(((p2.1 - p1.1) * mlon, (p2.0 - p1.0) * 111111.0)));
                }
            }
        }
        best
    }
}

fn load_lifts(path: &Path) -> LiftDatabase {
    let mut db = LiftDatabase::new();
    let Ok(file) = fs::File::open(path) else {
        println!("Note: no lift file at {} - lifts are inferred from climbing sections only.", path.display());
        return db;
    };
    let json: Value = match serde_json::from_reader(BufReader::new(file)) {
        Ok(j) => j,
        Err(e) => { println!("WARNING: could not parse {}: {}", path.display(), e); return db; }
    };
    let features = json["features"].as_array().cloned().unwrap_or_default();
    for f in &features {
        let g = &f["geometry"];
        let lines: Vec<Value> = match g["type"].as_str() {
            Some("LineString") => vec![g["coordinates"].clone()],
            Some("MultiLineString") => g["coordinates"].as_array().cloned().unwrap_or_default(),
            _ => vec![],
        };
        for line in lines {
            let pts: Vec<(f64, f64)> = line.as_array().map(|a| a.iter().filter_map(|p| {
                let p = p.as_array()?;
                Some((p.get(1)?.as_f64()?, p.first()?.as_f64()?))
            }).collect()).unwrap_or_default();
            if pts.len() >= 2 { db.add_line(&pts); }
        }
    }
    println!("Loaded {} lift segments from {}.", db.segs.len(), path.display());
    db
}

// --- GPX LOADING --------------------------------------------------------------------

fn parse_time(t: &gpx::Time) -> Option<DateTime<Utc>> {
    let s = format!("{:?}", t).replace("Time(", "").replace(')', "").replace('"', "");
    if let Ok(dt) = DateTime::parse_from_rfc3339(&s) { return Some(dt.with_timezone(&Utc)); }
    let parts: Vec<&str> = s.split_whitespace().collect();
    if parts.len() >= 2 {
        let mut time = parts[1].to_string();
        if time.find(':') == Some(1) { time = format!("0{}", time); }
        if let Ok(dt) = DateTime::parse_from_rfc3339(&format!("{}T{}Z", parts[0], time)) { return Some(dt.with_timezone(&Utc)); }
    }
    None
}

/// Cut a recording where it has a hole: nobody knows what was skied between two points that far apart (the phone
/// slept on a gondola, or in a car), so no line is drawn there.
fn split_holes(pts: Vec<Point>) -> Vec<Vec<Point>> {
    let (mut out, mut cur) = (vec![], vec![]);
    for p in pts {
        if cur.last().is_some_and(|q| dist(q, &p) > MAX_STEP_M) { out.push(std::mem::take(&mut cur)); }
        cur.push(p);
    }
    out.push(cur);
    out.retain(|piece| piece.len() >= 2);
    out
}

/// Recordings that could not be read; told at the end of the loading, where GitHub shows it on the run's page.
static UNREADABLE: AtomicUsize = AtomicUsize::new(0);

/// The document without its <extensions> elements; as it is when they do not pair up.
fn strip_extensions(text: &str) -> String {
    const CLOSE: &str = "</extensions>";
    let (mut out, mut rest) = (String::with_capacity(text.len()), text);
    while let Some(start) = rest.find("<extensions") {
        let tag_end = match rest[start..].find('>') { Some(i) => start + i + 1, None => return text.to_string() };
        out.push_str(&rest[..start]);
        if rest[..tag_end].ends_with("/>") { rest = &rest[tag_end..]; continue; }
        match rest[tag_end..].find(CLOSE) {
            Some(i) => rest = &rest[tag_end + i + CLOSE.len()..],
            None => return text.to_string(),
        }
    }
    out.push_str(rest);
    out
}

fn load_gpx(path: &Path) -> Vec<Vec<Point>> {
    let mut content = match fs::read_to_string(path) {
        Ok(c) => c,
        Err(e) => {
            UNREADABLE.fetch_add(1, Ordering::Relaxed);
            println!("Error reading {}: {}", path.display(), e);
            return vec![];
        }
    };
    // Repair quirks seen in exports from some watches/apps.
    if content.contains("<metadate>") { content = content.replace("<metadate>", "<metadata>").replace("</metadate>", "</metadata>"); }
    while let Some(start) = content.find("<exerciseinfo") {
        match content[start..].find("</exerciseinfo>") {
            Some(end) => content.replace_range(start..start + end + "</exerciseinfo>".len(), ""),
            None => break,
        }
    }
    // Nothing here reads extensions (heart rate and the like), and the reader refuses them inside a segment.
    let gpx: Gpx = match read(Cursor::new(strip_extensions(&content).as_bytes())) {
        Ok(g) => g,
        Err(e) => {
            UNREADABLE.fetch_add(1, Ordering::Relaxed);
            println!("GPX parse error in {}: {}", path.display(), e);
            return vec![];
        }
    };
    let mut out = vec![];
    for track in gpx.tracks {
        for seg in track.segments {
            let pts: Vec<Point> = seg.points.iter().map(|p| {
                let (lat, lon) = (p.point().y(), p.point().x());
                let (mx, my) = mercator(lat, lon);
                Point { lat, lon, ele: p.elevation.unwrap_or(0.0), time: p.time.as_ref().and_then(parse_time), mx, my }
            }).collect();
            out.extend(split_holes(pts));
        }
    }
    out
}

// --- CLASSIFICATION -----------------------------------------------------------------

fn piste_class(steepness: f64) -> u8 {
    PISTE_LIMITS.iter().position(|&l| steepness < l).unwrap_or(PISTE_LIMITS.len()) as u8
}

/// Per-point class for one track segment: 0..=7 piste shade, or UP for lifts and climbing.
/// Also returns the windowed gradient per point (rise / distance, negative downhill) and whether
/// the lift score took the point for a lift.
fn classify(p: &[Point], lifts: &LiftDatabase, debug: &mut Option<Vec<u8>>) -> (Vec<u8>, Vec<f64>, Vec<bool>) {
    let n = p.len();
    let mut cum = vec![0.0; n];
    for i in 1..n { cum[i] = cum[i - 1] + dist(&p[i - 1], &p[i]); }

    let (mut j, mut k) = (0usize, 0usize);
    let mut classes = Vec::with_capacity(n);
    let mut grads = Vec::with_capacity(n);
    let mut lifted = Vec::with_capacity(n);
    for i in 0..n {
        // Gradient over a distance window: robust to GPS elevation noise and sampling rate.
        while cum[i] - cum[j] > GRADIENT_HALF_WINDOW_M { j += 1; }
        if k < i { k = i; }
        while k + 1 < n && cum[k] - cum[i] < GRADIENT_HALF_WINDOW_M { k += 1; }
        let span = cum[k] - cum[j];
        let raw = if span > 1.0 { (p[k].ele - p[j].ele) / span } else { 0.0 };
        let plausible = raw.abs() <= MAX_PLAUSIBLE_GRADIENT;
        let grad = if plausible { raw } else { 0.0 };

        let (is_lift, score, lift_d) = if lifts.is_empty() || i + 1 >= n { (false, 0.0, f64::MAX) } else { lift_score(p, i, grad, lifts) };
        let class = if !plausible { classes.last().copied().unwrap_or(0) }
            else if is_lift || grad > UPHILL_GRADIENT { UP } else { piste_class(-grad) };
        if let Some(f) = debug {
            let t = p[i].time.map(|t| t.to_rfc3339()).unwrap_or_default();
            let _ = writeln!(f, "{},{:.6},{:.6},{:.1},{:.4},{:.1},{:.1},{}", t, p[i].lat, p[i].lon, p[i].ele, grad, lift_d.min(9999.0), score, class);
        }
        classes.push(class);
        grads.push(grad);
        lifted.push(is_lift);
    }
    (classes, grads, lifted)
}

/// Weighted lift score: proximity and alignment to a known lift, steady speed, straightness.
fn lift_score(p: &[Point], i: usize, grad: f64, lifts: &LiftDatabase) -> (bool, f64, f64) {
    let w = 4;
    let (start, end) = (i.saturating_sub(w), (i + w + 1).min(p.len()));
    let mut path = 0.0;
    let mut speeds = vec![];
    for k in start..end - 1 {
        let d = dist(&p[k], &p[k + 1]);
        path += d;
        if let (Some(t1), Some(t2)) = (p[k].time, p[k + 1].time) {
            let ms = (t2 - t1).num_milliseconds();
            if ms > 100 { speeds.push(d / (ms as f64 / 1000.0)); }
        }
    }
    let direct = dist(&p[start], &p[end - 1]);
    let sinuosity = if direct > 0.0 { path / direct } else { 1.0 };
    let mut cv = 1.0;
    if !speeds.is_empty() {
        let avg = speeds.iter().sum::<f64>() / speeds.len() as f64;
        if avg > 0.1 {
            let var = speeds.iter().map(|s| (s - avg).powi(2)).sum::<f64>() / speeds.len() as f64;
            cv = var.sqrt() / avg;
        }
    }
    let (d, lift_vec) = lifts.nearest(p[i].lat, p[i].lon);
    let mut parallel = 0.0;
    if let Some((lx, ly)) = lift_vec {
        let uy = (p[i + 1].lat - p[i].lat) * 111111.0;
        let ux = (p[i + 1].lon - p[i].lon) * 111111.0 * to_rad(p[i].lat).cos();
        let (mu, ml) = ((ux * ux + uy * uy).sqrt(), (lx * lx + ly * ly).sqrt());
        if mu > 0.1 && ml > 0.1 { parallel = ((ux * lx + uy * ly) / (mu * ml)).abs(); }
    }
    let mut s = 0.0;
    if d < 2.5 { s += 55.0 } else if d < 10.0 { s += 55.0 * (1.0 - (d - 2.5) / 7.5) }
    if parallel > 0.95 { s += 30.0 } else if parallel > 0.85 { s += 15.0 } else if parallel < 0.5 { s -= 20.0 }
    if cv < 0.30 { s += 15.0 } else if cv < 0.50 { s += 5.0 }
    if sinuosity < 1.10 { s += 10.0 } else if sinuosity < 1.25 { s += 5.0 }
    // Descending normally rules a lift out, except riding one down: on the cable line,
    // aligned with it, at a steady speed in a straight line (skiers turn and change speed).
    let riding_down = d < 5.0 && parallel > 0.95 && cv < 0.30 && sinuosity < 1.08;
    s += if grad >= 0.0 { (grad * 100.0).min(20.0) } else if riding_down { 0.0 } else { grad * 200.0 };
    (s >= 55.0, s, d)
}

/// Merge runs shorter than MIN_RUN_M into the previous run (or the next one at the start),
/// then cut the track into runs: inclusive point index ranges (start, end, class).
/// Adjacent runs share their boundary point.
fn run_ranges(p: &[Point], mut cls: Vec<u8>) -> Vec<(usize, usize, u8)> {
    for _ in 0..3 {
        let mut i = 0;
        while i < cls.len() {
            let mut e = i;
            let mut len = 0.0;
            while e + 1 < cls.len() && cls[e + 1] == cls[i] { len += dist(&p[e], &p[e + 1]); e += 1; }
            if len < MIN_RUN_M {
                let repl = if i > 0 { Some(cls[i - 1]) } else if e + 1 < cls.len() { Some(cls[e + 1]) } else { None };
                if let Some(r) = repl { cls[i..=e].iter_mut().for_each(|c| *c = r); }
            }
            i = e + 1;
        }
    }
    let mut runs = vec![];
    let mut s = 0;
    for i in 1..=p.len() {
        if i == p.len() || cls[i] != cls[s] {
            let e = i.min(p.len() - 1);
            if e > s { runs.push((s, e, cls[s])); }
            s = i;
        }
    }
    runs
}

fn seconds(a: &Point, b: &Point) -> Option<f64> {
    Some((b.time? - a.time?).num_milliseconds() as f64 / 1000.0)
}

/// Was the climb between points b and c ridden up on a lift? A port of day.clean.lift_like: it looks
/// at the climb alone (lowest point to the later point with the largest gain). Both tests need the
/// time the climb took, so a recording without times is never lift-like here.
fn lift_like(p: &[Point], cum: &[f64], b: usize, c: usize) -> bool {
    let (mut low, mut gain, mut from, mut to) = (b, 0.0, b, c);
    for x in b..=c {
        if p[x].ele <= p[low].ele { low = x; }
        else if p[x].ele - p[low].ele > gain { gain = p[x].ele - p[low].ele; from = low; to = x; }
    }
    if gain <= 0.0 { return false; }
    let Some(secs) = seconds(&p[from], &p[to]) else { return false };
    if secs <= 0.0 { return false; }
    let (length, net) = (cum[to] - cum[from], p[to].ele - p[from].ele);
    let v = length / secs;
    if net >= CARPET_MIN_NET_M && secs >= CARPET_MIN_S && v < CARPET_MAX_SPEED { return true; }
    if !(net >= TOW_MIN_NET_M && secs >= TOW_MIN_S && (TOW_MIN_SPEED..=TOW_MAX_SPEED).contains(&v)
        && length <= TOW_MAX_DETOUR * dist(&p[from], &p[to])) { return false; }
    let mut steps: Vec<f64> = (from..to).filter_map(|x| {
        let dt = seconds(&p[x], &p[x + 1])?;
        (dt > 0.0).then(|| (cum[x + 1] - cum[x]) / dt)
    }).collect();
    // the first and last step may still be partly skied
    if steps.len() > 2 { steps.pop(); steps.remove(0); }
    if steps.is_empty() { return false; }
    let mean = steps.iter().sum::<f64>() / steps.len() as f64;
    let var = steps.iter().map(|q| (q - mean) * (q - mean)).sum::<f64>() / steps.len() as f64;
    var.sqrt() <= TOW_MAX_SPEED_SPREAD * mean
}

/// Turn an UP range between two downhill stretches into RISE when it is short, low, quick and not a
/// lift. Taken in order, so the stretch before one rise includes the rises already joined.
/// A range that falls on the whole gets its shade instead: run_ranges can fold a long downhill
/// stretch into a short UP run before it, and that is no rise.
fn mark_rises(p: &[Point], runs: &mut [(usize, usize, u8)], lift: &[bool], lifts: &LiftDatabase) {
    let mut cum = vec![0.0; p.len()];
    for i in 1..p.len() { cum[i] = cum[i - 1] + dist(&p[i - 1], &p[i]); }
    let ups: Vec<(usize, usize)> = runs.iter().filter(|r| r.2 == UP).map(|r| (r.0, r.1)).collect();
    for k in 1..runs.len().saturating_sub(1) {
        let (b, c, class) = runs[k];
        if class != UP || runs[k - 1].2 == UP || runs[k + 1].2 == UP { continue; }
        let fall = (p[b].ele - p[c].ele) / (cum[c] - cum[b]);
        if fall > UPHILL_GRADIENT && cum[c] - cum[b] < RIDE_DOWN_MIN_M {
            if ride_length(p, &cum, &ups, b, lifts) < RIDE_DOWN_MIN_M { runs[k].2 = piste_class(fall); }
            continue;
        }
        if cum[c] - cum[b] > RISE_MAX_LEN_M { continue; }
        if seconds(&p[b], &p[c]).is_some_and(|s| s > RISE_MAX_S) { continue; }
        let (mut low, mut climb) = (p[b].ele, 0.0f64);
        for q in &p[b..=c] {
            low = low.min(q.ele);
            climb = climb.max(q.ele - low);
        }
        if climb > RISE_MAX_CLIMB_M { continue; }
        let first = runs[..k].iter().rposition(|r| r.2 == UP).map_or(0, |i| i + 1);
        let last = runs[k + 1..].iter().position(|r| r.2 == UP).map_or(runs.len(), |i| k + 1 + i) - 1;
        let (before, after) = (p[runs[first].0].ele - p[b].ele, p[c].ele - p[runs[last].1].ele);
        if climb > RISE_FREE_CLIMB_M && climb > before.min(after) { continue; }
        if 2 * lift[b..=c].iter().filter(|&&l| l).count() >= c - b + 1 { continue; }
        if lift_like(p, &cum, b, c) { continue; }
        runs[k].2 = if fall > UPHILL_GRADIENT { piste_class(fall) } else { RISE };
    }
}

/// Length of the ride the UP range starting at `b` is part of: it and the UP ranges beside it that
/// do not climb, lie under the same lift line and are less than RIDE_GAP_MAX_M apart.
fn ride_length(p: &[Point], cum: &[f64], ups: &[(usize, usize)], b: usize, lifts: &LiftDatabase) -> f64 {
    let k = ups.iter().position(|u| u.0 == b).unwrap();
    let (mut first, mut last) = (k, k);
    if let Some(line) = lifts.line_under(&p[ups[k].0..=ups[k].1]) {
        let same = |i: usize| p[ups[i].1].ele <= p[ups[i].0].ele && lifts.line_under(&p[ups[i].0..=ups[i].1]) == Some(line);
        while first > 0 && cum[ups[first].0] - cum[ups[first - 1].1] < RIDE_GAP_MAX_M && same(first - 1) { first -= 1; }
        while last + 1 < ups.len() && cum[ups[last + 1].0] - cum[ups[last].1] < RIDE_GAP_MAX_M && same(last + 1) { last += 1; }
    }
    cum[ups[last].1] - cum[ups[first].0]
}

/// Every climb of the track, as (lowest point, highest point after it).
fn climbs(p: &[Point]) -> Vec<(usize, usize)> {
    let (mut low, mut high, mut out) = (0, 0, vec![]);
    for i in 1..p.len() {
        if p[i].ele > p[high].ele {
            high = i;
        } else if high == low && p[i].ele <= p[low].ele {
            (low, high) = (i, i);
        } else if p[i].ele < p[high].ele - RISE_DIP_M || p[i].ele <= p[low].ele {
            if high > low { out.push((low, high)); }
            (low, high) = (i, i);
        }
    }
    if high > low { out.push((low, high)); }
    out
}

/// The short counter-slopes that run_ranges folded into a shade, as (low, high) point ranges: downhill
/// (no lift, climb or rise) around them, within the limits of mark_rises.
fn bumps(p: &[Point], runs: &[(usize, usize, u8)], lift: &[bool]) -> Vec<(usize, usize)> {
    let mut cum = vec![0.0; p.len()];
    for i in 1..p.len() { cum[i] = cum[i - 1] + dist(&p[i - 1], &p[i]); }
    climbs(p).into_iter().filter(|&(b, c)| {
        let (climb, length) = (p[c].ele - p[b].ele, cum[c] - cum[b]);
        // the descent on both sides, up to the next lift or climb (as in mark_rises)
        let first = runs.iter().filter(|r| r.2 == UP && r.1 <= b).map(|r| r.1).max().unwrap_or(0);
        let last = runs.iter().filter(|r| r.2 == UP && r.0 >= c).map(|r| r.0).min().unwrap_or(p.len() - 1);
        b > 0 && c + 1 < p.len() && c - b >= 2
            && (climb <= RISE_FREE_CLIMB_M || climb <= (p[first].ele - p[b].ele).min(p[c].ele - p[last].ele))
            && (RISE_MIN_CLIMB_M..=RISE_MAX_CLIMB_M).contains(&climb)
            && (RISE_MIN_LEN_M..=RISE_MAX_LEN_M).contains(&length) && climb <= RISE_MAX_GRADE * length
            && !seconds(&p[b], &p[c]).is_some_and(|s| s > RISE_MAX_S)
            && !runs.iter().any(|&(s, e, class)| s <= c && e >= b && (class == UP || class == RISE))
            && 2 * lift[b..=c].iter().filter(|&&l| l).count() < c - b + 1
            && !lift_like(p, &cum, b, c)
    }).collect()
}

/// Cut the points b..c out of the piste ranges as a RISE, and keep them in the descent.
fn add_rise(runs: &mut Vec<(usize, usize, u8)>, down: &mut [u8], b: usize, c: usize) {
    let mut next = vec![];
    for &(s, e, class) in runs.iter() {
        if e <= b || s >= c { next.push((s, e, class)); continue; }
        if s < b { next.push((s, b, class)); }
        if s <= b { next.push((b, c, RISE)); }
        if e > c { next.push((c, e, class)); }
    }
    *runs = next;
    down[b..c].fill(0);
}

/// Every point of every track, by cell at least 22 m on a side, to find the other passes over a place.
struct PassIndex<'a> { tracks: Vec<&'a [Point]>, grid: HashMap<(i32, i32), Vec<(u32, u32)>> }

const CELL_DEG: f64 = 0.0002;

fn cell_row(lat: f64) -> i32 { (lat / CELL_DEG).floor() as i32 }

/// The columns of a row are as wide in metres as the row is high.
fn cell_col(row: i32, lon: f64) -> i32 { (lon * to_rad(row as f64 * CELL_DEG).cos() / CELL_DEG).floor() as i32 }

fn position(q: &Point) -> (u64, u64) { (q.lat.to_bits(), q.lon.to_bits()) }

impl<'a> PassIndex<'a> {
    /// A second copy of a recording is left out: it would confirm its own noise.
    fn new(tracks: Vec<&'a [Point]>) -> Self {
        let mut grid: HashMap<(i32, i32), Vec<(u32, u32)>> = HashMap::new();
        let mut known = HashSet::new();
        for (t, p) in tracks.iter().enumerate() {
            if !known.insert(p.iter().map(position).collect::<Vec<_>>()) { continue; }
            for (i, q) in p.iter().enumerate() {
                let row = cell_row(q.lat);
                grid.entry((row, cell_col(row, q.lon))).or_default().push((t as u32, i as u32));
            }
        }
        PassIndex { tracks, grid }
    }

    /// Do the other passes from the low to the high point of this bump climb too?
    fn seen(&self, track: usize, b: usize, c: usize) -> bool {
        let p = self.tracks[track];
        let (low, high) = (&p[b], &p[c]);
        let reach = 2.0 * (b..c).map(|i| dist(&p[i], &p[i + 1])).sum::<f64>() + RISE_SEEN_NEAR_M;
        // this very visit, with the track just before and after it, is no other pass
        let (mut from, mut to, mut before, mut after) = (b, c, 0.0, 0.0);
        while from > 0 && before <= reach { before += dist(&p[from - 1], &p[from]); from -= 1; }
        while to + 1 < p.len() && after <= reach { after += dist(&p[to], &p[to + 1]); to += 1; }
        let own: HashSet<(u64, u64)> = p[from..=to].iter().map(position).collect();
        let la = cell_row(low.lat);
        let mut near: Vec<(u32, u32)> = (la - 1..=la + 1)
            .flat_map(|row| (-1..=1).map(move |j| (row, cell_col(row, low.lon) + j)))
            .filter_map(|k| self.grid.get(&k)).flatten().copied()
            .filter(|&(t, i)| t as usize != track || (i as usize) < from || i as usize > to)
            .filter(|&(t, i)| dist(&self.tracks[t as usize][i as usize], low) <= RISE_SEEN_NEAR_M)
            .collect();
        near.sort_unstable();
        let mut climbed = vec![];
        let mut at = 0;
        while at < near.len() {
            // one visit, one vote: it ends when the track goes further than `reach` before it is back
            let q = self.tracks[near[at].0 as usize];
            let mut end = at + 1;
            while end < near.len() && near[end].0 == near[at].0
                && (near[end - 1].1..near[end].1).scan(0.0, |gone, i| { *gone += dist(&q[i as usize], &q[i as usize + 1]); Some(*gone) })
                    .all(|gone| gone <= reach) { end += 1; }
            let from = near[at..end].iter().map(|&(_, i)| i as usize)
                .min_by(|&x, &y| dist(&q[x], low).total_cmp(&dist(&q[y], low))).unwrap();
            at = end;
            let (mut gone, mut best) = (0.0, (RISE_SEEN_NEAR_M, None));
            for i in from + 1..q.len() {
                gone += dist(&q[i - 1], &q[i]);
                if gone > reach { break; }
                let d = dist(&q[i], high);
                if d <= best.0 { best = (d, Some(i)); }
            }
            let Some(to) = best.1 else { continue };
            // the same positions as here: another copy of this visit
            if q[from..=to].iter().all(|x| own.contains(&position(x))) { continue; }
            climbed.push(q[to].ele - q[from].ele);
        }
        climbed.sort_unstable_by(f64::total_cmp);
        !climbed.is_empty() && (climbed[(climbed.len() - 1) / 2] + climbed[climbed.len() / 2]) / 2.0 >= RISE_SEEN_M
    }
}

/// One track segment cut twice: into piste ranges (shades, climbs and rises) and into descent ranges
/// (0 or UP; a rise is part of its descent).
struct Cut { piste: Vec<(usize, usize, u8)>, down: Vec<(usize, usize, u8)>, grads: Vec<f64> }

/// Cut all track segments together: a short counter-slope needs the others to confirm it.
fn cut_tracks(tracks: &[&[Point]], lifts: &LiftDatabase, debug: &mut [Option<Vec<u8>>]) -> Vec<Cut> {
    let first: Vec<_> = tracks.par_iter().zip(debug.par_iter_mut()).map(|(p, debug)| {
        let (cls, grads, lift) = classify(p, lifts, debug);
        let mut down: Vec<u8> = cls.iter().map(|&c| if c == UP { UP } else { 0 }).collect();
        let mut piste = run_ranges(p, cls);
        let ups: Vec<usize> = (0..piste.len()).filter(|&k| piste[k].2 == UP).collect();
        mark_rises(p, &mut piste, &lift, lifts);
        for (s, e, c) in ups.into_iter().map(|k| piste[k]) {
            if c != UP { down[s..e].fill(0); }
        }
        let bumps = bumps(p, &piste, &lift);
        (piste, down, grads, bumps)
    }).collect();
    let index = PassIndex::new(tracks.to_vec());
    first.into_par_iter().enumerate().map(|(t, (mut piste, mut down, grads, bumps))| {
        for (b, c) in bumps {
            if index.seen(t, b, c) { add_rise(&mut piste, &mut down, b, c); }
        }
        Cut { piste, down: run_ranges(tracks[t], down), grads }
    }).collect()
}

fn to_runs(p: &[Point], ranges: &[(usize, usize, u8)]) -> Vec<Run> {
    ranges.iter().map(|&(s, e, c)| Run { pts: p[s..=e].iter().map(|q| (q.mx, q.my)).collect(), class: c }).collect()
}

// --- VECTOR EXPORT ------------------------------------------------------------------

/// Pieces, descents and descent stats of one track segment, as JSON text, with descent ids
/// local to the file (offset later). Pieces carry their descent id, or -1 for lifts/climbs.
/// Piece class: 0..=7 shades, 8 lift or climb, 9 rise inside a descent.
#[derive(Default)]
struct Export { pieces: Vec<(String, i64)>, descents: Vec<(String, String)>, points: Vec<(String, i64)> }

fn season_of(t: Option<DateTime<Utc>>, file: &str) -> (String, i32) {
    use chrono::Datelike;
    // Tracks without timestamps: take the date from a file name such as 2020_01_02_10_22_16.gpx.
    let t = t.or_else(|| {
        let digits: String = file.chars().filter(|c| c.is_ascii_digit()).take(8).collect();
        let d = chrono::NaiveDate::parse_from_str(&digits, "%Y%m%d").ok()?;
        Some(d.and_hms_opt(12, 0, 0)?.and_utc())
    });
    match t {
        // A winter season is named after the year it ends in: Dec 2023 and Jan 2024 are both 2024.
        Some(t) => (t.format("%Y-%m-%d").to_string(), if t.month() >= 8 { t.year() + 1 } else { t.year() }),
        None => (String::new(), 0),
    }
}

fn coords(p: &[Point]) -> String {
    let v: Vec<String> = p.iter().map(|q| format!("[{:.6},{:.6}]", q.lon, q.lat)).collect();
    format!("[{}]", v.join(","))
}

fn export_segment(out: &mut Export, file: &str, p: &[Point], grads: &[f64], piste: &[(usize, usize, u8)], down: &[(usize, usize, u8)]) {
    let mut cum = vec![0.0; p.len()];
    for i in 1..p.len() { cum[i] = cum[i - 1] + dist(&p[i - 1], &p[i]); }
    let base = out.descents.len() as i64;
    let descents: Vec<(usize, usize)> = down.iter().filter(|r| r.2 != UP).map(|r| (r.0, r.1)).collect();
    for (k, &(s, e)) in descents.iter().enumerate() {
        let id = base + k as i64;
        let (date, season) = season_of(p[s].time, file);
        let len = cum[e] - cum[s];
        let (hi, lo) = p[s..=e].iter().fold((f64::MIN, f64::MAX), |(a, b), q| (a.max(q.ele), b.min(q.ele)));
        let drop = (p[s].ele - p[e].ele).max(0.0);
        let max_pct = grads[s..=e].iter().map(|g| -g).fold(0.0, f64::max) * 100.0;
        let dur = match (p[s].time, p[e].time) { (Some(a), Some(b)) => (b - a).num_seconds().max(0), _ => 0 };
        // Elevation profile every ~20 m: [distance m, elevation m, class].
        let mut prof = vec![];
        let mut next = 0.0;
        for i in s..=e {
            let d = cum[i] - cum[s];
            if d >= next || i == e {
                let c = piste.iter().find(|r| r.0 <= i && i <= r.1).map(|r| r.2).unwrap_or(0);
                let c = match c { UP => -1, RISE => 9, c => c as i32 };
                prof.push(format!("[{:.0},{:.1},{}]", d, p[i].ele, c));
                next = d + 20.0;
            }
        }
        let stats = format!(
            "{{\"id\":{},\"file\":{:?},\"date\":{:?},\"season\":{},\"len\":{:.0},\"drop\":{:.0},\"top\":{:.0},\"bottom\":{:.0},\"avg\":{:.1},\"max\":{:.1},\"dur\":{},\"prof\":[{}]}}",
            id, file, date, season, len, drop, hi, lo, if len > 0.0 { drop / len * 100.0 } else { 0.0 }, max_pct, dur, prof.join(","));
        let line = format!("{{\"type\":\"Feature\",\"properties\":{{\"d\":{},\"s\":{}}},\"geometry\":{{\"type\":\"LineString\",\"coordinates\":{}}}}}", id, season, coords(&p[s..=e]));
        out.descents.push((line, stats));
        for q in &p[s..=e] {
            out.points.push((format!("{{D}},{:.6},{:.6},{:.1},{}", q.lon, q.lat, q.ele, q.time.map(|t| t.timestamp().to_string()).unwrap_or_default()), id));
        }
    }
    for &(s, e, c) in piste {
        let mid = (s + e) / 2;
        let d = if c == UP { -1 } else {
            descents.iter().position(|&(a, b)| a <= mid && mid <= b).map(|k| base + k as i64).unwrap_or(-1)
        };
        let (_, season) = season_of(p[s].time, file);
        let class = match c { UP => 8, RISE => 9, c => c as i32 };
        out.pieces.push((format!("{{\"type\":\"Feature\",\"properties\":{{\"c\":{},\"d\":{},\"s\":{}}},\"geometry\":{{\"type\":\"LineString\",\"coordinates\":{}}}}}", class, "{D}", season, coords(&p[s..=e])), d));
    }
}

fn write_export(path: &Path, parts: Vec<Export>) {
    let stem = path.to_string_lossy().to_string();
    let (mut fp, mut fd, mut fs_, mut fc) = (
        fs::File::create(path).expect("create export"),
        fs::File::create(format!("{}.descents.geojson", stem)).expect("create export"),
        fs::File::create(format!("{}.descents.json", stem)).expect("create export"),
        fs::File::create(format!("{}.points.csv", stem)).expect("create export"),
    );
    let _ = writeln!(fc, "d,lon,lat,ele,t");
    let mut offset = 0i64;
    let mut first = true;
    let _ = write!(fs_, "[");
    let (mut np, mut nd) = (0, 0);
    for part in parts {
        // Ids in the strings are local to the part; shift them by the running offset.
        for (line, d) in &part.pieces {
            let gid = if *d < 0 { -1 } else { d + offset };
            let _ = writeln!(fp, "{}", line.replace("{D}", &gid.to_string()));
            np += 1;
        }
        for (line, stats) in &part.descents {
            let shift = |t: &str, key: &str| -> String {
                let i = t.find(key).unwrap() + key.len();
                let j = i + t[i..].find(|ch: char| ch == ',' || ch == '}').unwrap();
                let id: i64 = t[i..j].parse().unwrap();
                format!("{}{}{}", &t[..i], id + offset, &t[j..])
            };
            let _ = writeln!(fd, "{}", shift(line, "\"d\":"));
            let _ = write!(fs_, "{}{}", if first { "" } else { ",\n" }, shift(stats, "\"id\":"));
            first = false;
            nd += 1;
        }
        for (line, d) in &part.points {
            let _ = writeln!(fc, "{}", line.replace("{D}", &(d + offset).to_string()));
        }
        offset += part.descents.len() as i64;
    }
    let _ = writeln!(fs_, "]");
    println!("Exported {} pieces and {} descents to {}(.descents.geojson/.json, .points.csv).", np, nd, path.display());
}

// --- RENDERING ----------------------------------------------------------------------

fn line_width(z: u8) -> f32 { (2.6 + (z as f32 - 12.0) * 0.95).clamp(2.4, 9.0) }

fn rgb(c: u32, a: u8) -> Color { Color::from_rgba8((c >> 16) as u8, (c >> 8) as u8, c as u8, a) }

/// Tiles each run touches at zoom z, from its segments (not its bounding box).
fn bucket(runs: &[Run], z: u8) -> HashMap<(u32, u32), Vec<u32>> {
    let n = 2f64.powi(z as i32);
    let pad = (line_width(z) as f64 + 4.0) / TILE as f64;
    let mut map: HashMap<(u32, u32), Vec<u32>> = HashMap::new();
    for (idx, r) in runs.iter().enumerate() {
        let idx = idx as u32;
        for w in r.pts.windows(2) {
            let (x0, x1) = ((w[0].0 * n).min(w[1].0 * n), (w[0].0 * n).max(w[1].0 * n));
            let (y0, y1) = ((w[0].1 * n).min(w[1].1 * n), (w[0].1 * n).max(w[1].1 * n));
            for tx in ((x0 - pad).floor().max(0.0) as u32)..=((x1 + pad).floor() as u32) {
                for ty in ((y0 - pad).floor().max(0.0) as u32)..=((y1 + pad).floor() as u32) {
                    let v = map.entry((tx, ty)).or_default();
                    if v.last() != Some(&idx) { v.push(idx); }
                }
            }
        }
    }
    map
}

/// Run as a path in tile pixels, corners softened with quadratic curves through midpoints.
fn run_path(run: &Run, z: u8, tx: u32, ty: u32) -> Option<SkPath> {
    let n = 2f64.powi(z as i32);
    let px: Vec<(f32, f32)> = run.pts.iter()
        .map(|&(x, y)| (((x * n - tx as f64) * TILE as f64) as f32, ((y * n - ty as f64) * TILE as f64) as f32))
        .collect();
    let mut pb = PathBuilder::new();
    pb.move_to(px[0].0, px[0].1);
    if px.len() == 2 { pb.line_to(px[1].0, px[1].1); }
    for i in 1..px.len().saturating_sub(1) {
        if i == px.len() - 2 {
            pb.quad_to(px[i].0, px[i].1, px[i + 1].0, px[i + 1].1);
        } else {
            pb.quad_to(px[i].0, px[i].1, (px[i].0 + px[i + 1].0) / 2.0, (px[i].1 + px[i + 1].1) / 2.0);
        }
    }
    pb.finish()
}

fn round_stroke(w: f32) -> Stroke { Stroke { width: w, line_cap: LineCap::Round, line_join: LineJoin::Round, ..Stroke::default() } }

fn render_piste(z: u8, tx: u32, ty: u32, runs: &[&Run]) -> Pixmap {
    let mut pm = Pixmap::new(TILE, TILE).unwrap();
    let w = line_width(z);
    let mut paint = Paint::default();
    paint.anti_alias = true;
    let mut sorted: Vec<&&Run> = runs.iter().collect();
    sorted.sort_by_key(|r| match r.class { UP => -2, RISE => -1, c => c as i32 }); // lifts, rises, shades
    let paths: Vec<Option<SkPath>> = sorted.iter().map(|r| run_path(r, z, tx, ty)).collect();
    let id = Transform::identity();

    // 1. White casing under all runs so they separate from the basemap and each other.
    paint.set_color(rgb(0xffffff, 235));
    for (r, p) in sorted.iter().zip(&paths) {
        if let (true, Some(p)) = (r.class != UP, p) { pm.stroke_path(p, &paint, &round_stroke(w + 3.0), id, None); }
    }
    // 2. Lifts and climbs: thin dashed grey. Each run is drawn whole from its first point,
    //    so the dash pattern lines up across tile edges.
    let lw = (w * 0.45).max(1.6);
    let dashed = Stroke { width: lw, line_cap: LineCap::Butt, line_join: LineJoin::Round, dash: StrokeDash::new(vec![lw * 2.5, lw * 2.0], 0.0), ..Stroke::default() };
    paint.set_color(rgb(LIFT_COLOR, 150));
    for (r, p) in sorted.iter().zip(&paths) {
        if let (true, Some(p)) = (r.class == UP, p) { pm.stroke_path(p, &paint, &dashed, id, None); }
    }
    // 3. Runs, easiest first so steep sections stay on top.
    for (r, p) in sorted.iter().zip(&paths) {
        if let (true, Some(p)) = (r.class != UP, p) {
            paint.set_color(rgb(if r.class == RISE { RISE_COLOR } else { PISTE_COLORS[r.class as usize] }, 255));
            pm.stroke_path(p, &paint, &round_stroke(w), id, None);
        }
    }
    pm
}

fn render_heat(z: u8, tx: u32, ty: u32, runs: &[&Run]) -> Pixmap {
    let mut pm = Pixmap::new(TILE, TILE).unwrap();
    let mut paint = Paint::default();
    paint.anti_alias = true;
    paint.set_color(rgb(0, 40)); // each pass adds density: alpha = 1 - (1 - 40/255)^passes
    let stroke = round_stroke(line_width(z) * 0.9);
    for r in runs {
        if let Some(p) = run_path(r, z, tx, ty) { pm.stroke_path(&p, &paint, &stroke, Transform::identity(), None); }
    }
    for px in pm.pixels_mut() {
        let a = px.alpha() as f32 / 255.0;
        if a <= 0.0 { continue; }
        let t = a.powf(0.8);
        let k = HEAT_STOPS.windows(2).position(|s| t <= s[1].0).unwrap_or(HEAT_STOPS.len() - 2);
        let ((t0, c0), (t1, c1)) = (HEAT_STOPS[k], HEAT_STOPS[k + 1]);
        let f = ((t - t0) / (t1 - t0)).clamp(0.0, 1.0);
        let ch = |sh: u32| ((c0 >> sh & 255) as f32 * (1.0 - f) + (c1 >> sh & 255) as f32 * f) as u8;
        *px = ColorU8::from_rgba(ch(16), ch(8), ch(0), ((a * 3.0).min(1.0) * 255.0) as u8).premultiply();
    }
    pm
}

// --- ENCODING -----------------------------------------------------------------------

/// 8-bit palette PNG (about 5x smaller than RGBA for these tiles); RGBA if quantizing fails.
fn encode_png(pm: &Pixmap) -> Vec<u8> {
    let rgba: Vec<imagequant::RGBA> = pm.pixels().iter().map(|p| {
        let c = p.demultiply();
        imagequant::RGBA::new(c.red(), c.green(), c.blue(), c.alpha())
    }).collect();
    let quantized = (|| -> Result<(Vec<imagequant::RGBA>, Vec<u8>), imagequant::Error> {
        let mut attr = imagequant::new();
        attr.set_speed(10)?;
        attr.set_quality(0, 92)?;
        let mut img = attr.new_image(rgba, TILE as usize, TILE as usize, 0.0)?;
        let mut res = attr.quantize(&mut img)?;
        res.set_dithering_level(0.0)?;
        res.remapped(&mut img)
    })();
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, TILE, TILE);
        enc.set_depth(png::BitDepth::Eight);
        enc.set_compression(png::Compression::High);
        match quantized {
            Ok((palette, indices)) => {
                enc.set_color(png::ColorType::Indexed);
                enc.set_palette(palette.iter().flat_map(|c| [c.r, c.g, c.b]).collect::<Vec<u8>>());
                enc.set_trns(palette.iter().map(|c| c.a).collect::<Vec<u8>>());
                let mut wr = enc.write_header().expect("png header");
                wr.write_image_data(&indices).expect("png data");
            }
            Err(_) => {
                enc.set_color(png::ColorType::Rgba);
                let data: Vec<u8> = pm.pixels().iter().flat_map(|p| { let c = p.demultiply(); [c.red(), c.green(), c.blue(), c.alpha()] }).collect();
                let mut wr = enc.write_header().expect("png header");
                wr.write_image_data(&data).expect("png data");
            }
        }
    }
    out
}

// --- MAIN ---------------------------------------------------------------------------

struct Stats { written: AtomicUsize, unchanged: AtomicUsize, empty: AtomicUsize, bytes: AtomicUsize }

fn run_hash(r: &Run) -> u64 {
    let mut h = DefaultHasher::new();
    r.class.hash(&mut h);
    for &(x, y) in &r.pts { x.to_bits().hash(&mut h); y.to_bits().hash(&mut h); }
    h.finish()
}

/// Cache manifest: one line per tile, "z/x/y hash" plus " E" for tiles that came out empty.
/// A tile whose input hash is unchanged (and whose file still exists) is not rendered again.
fn load_manifest(path: &Path) -> HashMap<String, (u64, bool)> {
    fs::read_to_string(path).unwrap_or_default().lines().filter_map(|l| {
        let mut it = l.split_whitespace();
        let (k, h) = (it.next()?, u64::from_str_radix(it.next()?, 16).ok()?);
        Some((k.to_string(), (h, it.next() == Some("E"))))
    }).collect()
}

fn render_layer(cfg: &Config, layer: Layer, runs: &[Run], produced: &mut HashSet<PathBuf>) {
    let max_zoom = if layer == Layer::Piste { cfg.max_zoom_piste } else { cfg.max_zoom_heat };
    let root = cfg.output.join(layer.name());
    println!("\nLayer '{}': {} runs, zoom {}-{} -> {}", layer.name(), runs.len(), cfg.min_zoom, max_zoom, root.display());
    let manifest_path = root.join(".manifest");
    let old = if cfg.force { HashMap::new() } else { load_manifest(&manifest_path) };
    let hashes: Vec<u64> = runs.par_iter().map(run_hash).collect();
    let stats = Stats { written: AtomicUsize::new(0), unchanged: AtomicUsize::new(0), empty: AtomicUsize::new(0), bytes: AtomicUsize::new(0) };
    let mut manifest: Vec<String> = vec![];
    for z in cfg.min_zoom..=max_zoom {
        let t0 = Instant::now();
        let mut tiles: Vec<((u32, u32), Vec<u32>)> = bucket(runs, z).into_iter().collect();
        tiles.sort_unstable_by_key(|t| t.0);
        let pb = ProgressBar::new(tiles.len() as u64);
        pb.set_style(ProgressStyle::default_bar().template("  z{msg:>2} [{elapsed_precise}] {bar:40.cyan/blue} {pos}/{len}").unwrap());
        pb.set_message(z.to_string());
        let rendered = AtomicUsize::new(0);
        let done: Vec<(String, u64, Option<PathBuf>)> = tiles.par_iter().map(|((tx, ty), ids)| {
            pb.inc(1);
            let key = format!("{}/{}/{}", z, tx, ty);
            let dir = root.join(z.to_string()).join(tx.to_string());
            let file = dir.join(format!("{}.png", ty));
            let mut h = DefaultHasher::new();
            (STYLE_VERSION, layer.name(), z, *tx, *ty).hash(&mut h);
            for &i in ids { hashes[i as usize].hash(&mut h); }
            let hash = h.finish();
            if let Some(&(old_hash, was_empty)) = old.get(&key) {
                if old_hash == hash && (was_empty || file.exists()) {
                    stats.unchanged.fetch_add(1, Ordering::Relaxed);
                    return (key, hash, if was_empty { None } else { Some(file) });
                }
            }
            rendered.fetch_add(1, Ordering::Relaxed);
            let refs: Vec<&Run> = ids.iter().map(|&i| &runs[i as usize]).collect();
            let pm = match layer { Layer::Piste => render_piste(z, *tx, *ty, &refs), Layer::Heat => render_heat(z, *tx, *ty, &refs) };
            if !pm.pixels().iter().any(|p| p.alpha() > 10) {
                stats.empty.fetch_add(1, Ordering::Relaxed);
                let _ = fs::remove_file(&file);
                return (key, hash, None);
            }
            let bytes = encode_png(&pm);
            stats.bytes.fetch_add(bytes.len(), Ordering::Relaxed);
            if fs::read(&file).map(|old| old == bytes).unwrap_or(false) {
                stats.unchanged.fetch_add(1, Ordering::Relaxed);
            } else {
                fs::create_dir_all(&dir).expect("create tile dir");
                fs::write(&file, &bytes).expect("write tile");
                stats.written.fetch_add(1, Ordering::Relaxed);
            }
            (key, hash, Some(file))
        }).collect();
        pb.finish_and_clear();
        let kept = done.iter().filter(|d| d.2.is_some()).count();
        for (key, hash, file) in done {
            manifest.push(format!("{} {:016x}{}", key, hash, if file.is_none() { " E" } else { "" }));
            if let Some(f) = file { produced.insert(f); }
        }
        println!("  z{:<2} {:>6} tiles, {:>6} rendered, {:>7.2?}", z, kept, rendered.load(Ordering::Relaxed), t0.elapsed());
    }
    fs::create_dir_all(&root).expect("create layer dir");
    fs::write(&manifest_path, manifest.join("\n") + "\n").expect("write manifest");
    println!("  written {}, unchanged {}, empty {}, {:.1} MB encoded this run",
        stats.written.load(Ordering::Relaxed), stats.unchanged.load(Ordering::Relaxed),
        stats.empty.load(Ordering::Relaxed), stats.bytes.load(Ordering::Relaxed) as f64 / 1e6);
}

fn prune(dir: &Path, keep: &HashSet<PathBuf>) -> usize {
    let mut removed = 0;
    if let Ok(entries) = fs::read_dir(dir) {
        for e in entries.flatten() {
            let p = e.path();
            if p.is_dir() {
                removed += prune(&p, keep);
                let _ = fs::remove_dir(&p); // only succeeds when empty
            } else if p.extension().map(|x| x == "png").unwrap_or(false) && !keep.contains(&p) {
                if fs::remove_file(&p).is_ok() { removed += 1; }
            }
        }
    }
    removed
}

/// One CSV per file: the rows of its segments, in order.
fn write_debug(dir: &Path, paths: &[PathBuf], tracks: &[(usize, &[Point])], rows: Vec<Option<Vec<u8>>>) {
    let mut files: Vec<Vec<u8>> = paths.iter().map(|_| vec![]).collect();
    for (&(f, _), r) in tracks.iter().zip(rows) { files[f].extend(r.unwrap_or_default()); }
    for (path, rows) in paths.iter().zip(files) {
        let Some(stem) = path.file_stem() else { continue };
        if rows.is_empty() { continue; }
        let header = b"time,lat,lon,ele,gradient,nearest_lift_m,lift_score,class\n";
        let csv = dir.join(format!("{}.csv", stem.to_string_lossy()));
        if let Err(e) = fs::write(&csv, [header.as_slice(), rows.as_slice()].concat()) {
            println!("Error writing {}: {}", csv.display(), e);
        }
    }
}

fn main() {
    let cfg = parse_args();
    let start = Instant::now();
    println!("Ski renderer v{}", env!("CARGO_PKG_VERSION"));

    let lifts = load_lifts(&cfg.lifts);
    let pattern = cfg.input.join("*.gpx");
    let mut paths: Vec<PathBuf> = glob(&pattern.to_string_lossy()).expect("bad input path").filter_map(Result::ok).collect();
    paths.sort();
    println!("Found {} GPX files in {}.", paths.len(), cfg.input.display());
    if paths.is_empty() {
        eprintln!("No GPX files found: check --input.");
        std::process::exit(1);
    }
    if let Some(d) = &cfg.debug_dir { fs::create_dir_all(d).expect("create debug dir"); }

    // Per track: piste runs (8 shades + uphill) and heat runs (descents only, split only at climbs).
    let names: Vec<String> = paths.iter().map(|p| p.file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_default()).collect();
    let loaded: Vec<Vec<Vec<Point>>> = paths.par_iter().map(|path| load_gpx(path)).collect();
    match UNREADABLE.load(Ordering::Relaxed) {
        0 => {}
        n => println!("::warning::{} of {} recordings could not be read and are not on the map.", n, paths.len()),
    }
    let tracks: Vec<(usize, &[Point])> = loaded.iter().enumerate()
        .flat_map(|(f, segments)| segments.iter().map(move |p| (f, p.as_slice()))).collect();
    let mut debug: Vec<Option<Vec<u8>>> = tracks.iter().map(|_| cfg.debug_dir.as_ref().map(|_| vec![])).collect();
    let points: Vec<&[Point]> = tracks.iter().map(|&(_, p)| p).collect();
    let cuts = cut_tracks(&points, &lifts, &mut debug);
    if let Some(d) = &cfg.debug_dir { write_debug(d, &paths, &tracks, debug); }
    let mut exports: Vec<Export> = paths.iter().map(|_| Export::default()).collect();
    let (mut piste, mut heat) = (vec![], vec![]);
    for (&(f, pts), cut) in tracks.iter().zip(&cuts) {
        if cfg.export.is_some() { export_segment(&mut exports[f], &names[f], pts, &cut.grads, &cut.piste, &cut.down); }
        piste.extend(to_runs(pts, &cut.piste));
        heat.extend(to_runs(pts, &cut.down).into_iter().filter(|r| r.class != UP));
    }
    if let Some(path) = &cfg.export { write_export(path, exports); }
    println!("Classified into {} piste runs and {} heat runs in {:.2?}.", piste.len(), heat.len(), start.elapsed());

    let mut produced = HashSet::new();
    for &layer in &cfg.layers {
        let runs = if layer == Layer::Piste { &piste } else { &heat };
        render_layer(&cfg, layer, runs, &mut produced);
        if cfg.prune {
            let n = prune(&cfg.output.join(layer.name()), &produced);
            println!("  pruned {} stale tiles", n);
        }
    }
    println!("\nDone in {:.2?}.", start.elapsed());
}

#[cfg(test)]
mod tests {
    use super::*;

    const LAT: f64 = 47.0;
    const LON: f64 = 12.0;

    /// A straight track due north from (length m, gradient, speed m/s) legs, a point every 8 m.
    fn track(legs: &[(f64, f64, f64)], timed: bool) -> Vec<Point> {
        let start = DateTime::parse_from_rfc3339("2024-02-01T10:00:00Z").unwrap().with_timezone(&Utc);
        let (mut north, mut ele, mut secs) = (0.0, 2000.0, 0.0);
        let point = |north: f64, ele: f64, secs: f64| {
            let lat = LAT + north / 111195.0;
            let (mx, my) = mercator(lat, LON);
            let time = timed.then(|| start + chrono::Duration::milliseconds((secs * 1000.0) as i64));
            Point { lat, lon: LON, ele, time, mx, my }
        };
        let mut out = vec![point(north, ele, secs)];
        for &(length, gradient, speed) in legs {
            for _ in 0..(length / 8.0).round() as usize {
                north += 8.0;
                ele += 8.0 * gradient;
                secs += 8.0 / speed;
                out.push(point(north, ele, secs));
            }
        }
        out
    }

    /// Downhill 320 m, a climb, downhill 320 m.
    fn hill(length: f64, gradient: f64, speed: f64, timed: bool) -> Vec<Point> {
        track(&[(320.0, -0.10, 8.0), (length, gradient, speed), (320.0, -0.10, 8.0)], timed)
    }

    /// Cut the tracks together and export the first: its piste classes and the export.
    fn cut_first(tracks: &[&[Point]], lifts: &LiftDatabase) -> (Vec<u8>, Export) {
        let mut debug: Vec<Option<Vec<u8>>> = tracks.iter().map(|_| None).collect();
        let cut = cut_tracks(tracks, lifts, &mut debug).remove(0);
        let mut out = Export::default();
        export_segment(&mut out, "a.gpx", tracks[0], &cut.grads, &cut.piste, &cut.down);
        (cut.piste.iter().map(|r| r.2).collect(), out)
    }

    fn descents(p: &[Point], lifts: &LiftDatabase) -> (Vec<u8>, Export) { cut_first(&[p], lifts) }

    #[test]
    fn a_short_rise_stays_in_the_descent() {
        let p = hill(96.0, 0.08, 4.0, true);
        let (classes, out) = descents(&p, &LiftDatabase::new());
        assert!(classes.contains(&RISE) && !classes.contains(&UP), "{:?}", classes);
        assert_eq!(out.descents.len(), 1);
        assert_eq!(out.points.len(), p.len());
        assert!(out.pieces.iter().any(|(line, d)| line.contains("\"c\":9") && *d == 0));
        assert!(out.descents[0].1.contains(",9]"), "no rise in the profile");
    }

    #[test]
    fn a_hole_in_the_recording_is_not_a_descent() {
        let mut p = hill(600.0, 0.2, 10.0, true);
        let below = hill(600.0, 0.2, 10.0, true).into_iter().map(|q| Point { lat: q.lat - 0.02, ..q });
        p.extend(below);
        let pieces = split_holes(p);
        assert_eq!(pieces.len(), 2);
        assert!(pieces.iter().all(|s| s.windows(2).all(|w| dist(&w[0], &w[1]) <= MAX_STEP_M)));
    }

    #[test]
    fn extensions_inside_a_segment_do_not_lose_the_recording() {
        assert_eq!(strip_extensions("<a><extensions><b/></extensions><c/><extensions/></a>"), "<a><c/></a>");
        assert_eq!(strip_extensions("<a><extensions><b/></a>"), "<a><extensions><b/></a>");
        let path = std::env::temp_dir().join(format!("skimap-ext-{}.gpx", std::process::id()));
        let point = |lat: f64| format!("<trkpt lat=\"{}\" lon=\"12\"><ele>2000</ele><extensions><hr>99</hr></extensions></trkpt>", lat);
        fs::write(&path, format!("<?xml version=\"1.0\"?><gpx version=\"1.1\" creator=\"x\" xmlns=\"http://www.topografix.com/GPX/1/1\"><trk><trkseg>{}{}<extensions><x/></extensions></trkseg></trk></gpx>", point(47.0), point(47.001))).unwrap();
        let pieces = load_gpx(&path);
        fs::remove_file(&path).unwrap();
        assert_eq!(pieces.iter().map(|p| p.len()).collect::<Vec<_>>(), vec![2]);
    }

    #[test]
    fn a_high_climb_splits_the_descent() {
        // 40 m of climb, with enough descent on both sides that only the limit speaks
        let p = track(&[(500.0, -0.10, 8.0), (400.0, 0.10, 4.0), (500.0, -0.10, 8.0)], true);
        let (classes, out) = descents(&p, &LiftDatabase::new());
        assert!(classes.contains(&UP) && !classes.contains(&RISE), "{:?}", classes);
        assert_eq!(out.descents.len(), 2);
        assert!(out.points.len() < p.len());
    }

    #[test]
    fn a_climb_higher_than_the_descent_after_it_splits() {
        let p = track(&[(320.0, -0.10, 8.0), (200.0, 0.08, 4.0), (80.0, -0.10, 8.0)], true);
        let (classes, _) = descents(&p, &LiftDatabase::new());
        assert!(!classes.contains(&RISE), "{:?}", classes);
    }

    #[test]
    fn a_lift_line_under_the_rise_splits_the_descent() {
        let p = hill(96.0, 0.08, 4.0, true);
        let mut lifts = LiftDatabase::new();
        lifts.add_line(&[(LAT + 320.0 / 111195.0, LON), (LAT + 416.0 / 111195.0, LON)]);
        let (classes, out) = descents(&p, &lifts);
        assert!(classes.contains(&UP) && !classes.contains(&RISE), "{:?}", classes);
        assert_eq!(out.descents.len(), 2);
    }

    #[test]
    fn a_carpet_without_a_lift_line_splits_the_descent() {
        // 16 m up in 200 s at 1 m/s
        let (classes, out) = descents(&hill(200.0, 0.08, 1.0, true), &LiftDatabase::new());
        assert!(classes.contains(&UP) && !classes.contains(&RISE), "{:?}", classes);
        assert_eq!(out.descents.len(), 2);
    }

    #[test]
    fn a_short_drag_lift_without_a_lift_line_splits_the_descent() {
        // 12 m up in 50 s, straight and steady at 3 m/s
        let (classes, _) = descents(&hill(152.0, 0.08, 3.0, true), &LiftDatabase::new());
        assert!(classes.contains(&UP) && !classes.contains(&RISE), "{:?}", classes);
    }

    #[test]
    fn a_rise_longer_than_six_minutes_splits_the_descent() {
        let (classes, _) = descents(&hill(96.0, 0.08, 0.2, true), &LiftDatabase::new());
        assert!(!classes.contains(&RISE), "{:?}", classes);
    }

    #[test]
    fn a_falling_stretch_taken_for_a_climb_gets_its_shade() {
        let p = track(&[(960.0, -0.12, 8.0)], true);
        let mut runs = vec![(0, 40, 1), (40, 80, UP), (80, p.len() - 1, 1)];
        mark_rises(&p, &mut runs, &vec![false; p.len()], &LiftDatabase::new());
        assert_eq!(runs[1].2, piste_class(0.12));
    }

    /// A straight lift line under the stretch of the track from `from` to `to` metres.
    fn lift_under(from: f64, to: f64) -> LiftDatabase {
        let mut lifts = LiftDatabase::new();
        lifts.add_line(&[(LAT + from / 111195.0, LON), (LAT + to / 111195.0, LON)]);
        lifts
    }

    #[test]
    fn a_short_stretch_down_under_a_lift_is_skiing() {
        let p = track(&[(320.0, -0.10, 8.0), (80.0, -0.07, 8.0), (320.0, -0.10, 8.0)], true);
        let (classes, out) = descents(&p, &lift_under(320.0, 400.0));
        assert!(!classes.contains(&UP) && !classes.contains(&RISE), "{:?}", classes);
        assert_eq!(out.descents.len(), 1);
        assert_eq!(out.points.len(), p.len());
    }

    #[test]
    fn a_long_stretch_down_under_a_lift_is_a_ride() {
        let p = track(&[(320.0, -0.10, 8.0), (400.0, -0.07, 8.0), (320.0, -0.10, 8.0)], true);
        let (classes, out) = descents(&p, &lift_under(320.0, 720.0));
        assert!(classes.contains(&UP), "{:?}", classes);
        assert_eq!(out.descents.len(), 2);
    }

    /// Gentle downhill, a counter-slope, gentle downhill.
    fn counter_slope(length: f64, gradient: f64, timed: bool) -> Vec<Point> {
        track(&[(320.0, -0.06, 8.0), (length, gradient, 8.0), (320.0, -0.06, 8.0)], timed)
    }

    /// The same recording 2 m to the east: another pass over the same ground.
    fn beside(p: &[Point]) -> Vec<Point> {
        let east = 2.0 / (111195.0 * to_rad(LAT).cos());
        p.iter().map(|q| {
            let (mx, my) = mercator(q.lat, q.lon + east);
            Point { lon: q.lon + east, mx, my, ..q.clone() }
        }).collect()
    }

    /// Length and climb of the rise in the first track, cut together with the second.
    fn rise_of(p: &[Point], other: &[Point]) -> Option<(f64, f64)> {
        let lifts = LiftDatabase::new();
        let mut debug = [None, None];
        let cut = cut_tracks(&[p, other], &lifts, &mut debug).remove(0);
        cut.piste.iter().find(|r| r.2 == RISE).map(|&(s, e, _)| (dist(&p[s], &p[e]), p[e].ele - p[s].ele))
    }

    #[test]
    fn a_counter_slope_of_50_m_is_a_rise() {
        let p = counter_slope(48.0, 0.0625, true);
        let (length, climb) = rise_of(&p, &beside(&p)).expect("no rise");
        assert!((length - 48.0).abs() < 1.0 && (climb - 3.0).abs() < 0.01, "{} {}", length, climb);
        let (classes, out) = cut_first(&[&p, &beside(&p)], &LiftDatabase::new());
        assert!(!classes.contains(&UP), "{:?}", classes);
        assert_eq!(out.descents.len(), 1);
        assert_eq!(out.points.len(), p.len());
    }

    #[test]
    fn a_copy_of_the_recording_confirms_nothing() {
        let p = counter_slope(48.0, 0.0625, true);
        assert_eq!(rise_of(&p, &p), None);
        assert_eq!(rise_of(&p, &p[20..70]), None); // a trimmed copy
    }

    #[test]
    fn a_second_lap_in_the_same_recording_confirms() {
        let p = counter_slope(48.0, 0.0625, true);
        let laps = [p.clone(), beside(&p)].concat();
        assert!(descents(&laps, &LiftDatabase::new()).0.contains(&RISE));
    }

    #[test]
    fn the_current_visit_alone_confirms_nothing() {
        let p = counter_slope(48.0, 0.0625, true);
        assert!(!descents(&p, &LiftDatabase::new()).0.contains(&RISE));
    }

    #[test]
    fn another_pass_that_climbs_too_little_confirms_nothing() {
        let p = counter_slope(48.0, 0.0625, true);
        assert_eq!(rise_of(&p, &beside(&counter_slope(48.0, 1.0 / 48.0, true))), None); // 1 m
        assert_eq!(rise_of(&p, &beside(&track(&[(688.0, -0.06, 8.0)], true))), None); // goes down
    }

    #[test]
    fn a_bump_of_a_metre_and_a_half_is_not_a_rise() {
        let p = counter_slope(48.0, 0.03125, true);
        assert_eq!(rise_of(&p, &beside(&p)), None);
    }

    #[test]
    fn a_steep_spike_on_a_short_stretch_is_height_noise() {
        let p = counter_slope(32.0, 0.15, true); // 4.8 m in 32 m
        assert_eq!(rise_of(&p, &beside(&p)), None);
    }

    #[test]
    fn a_bump_higher_than_the_descent_after_it_is_not_a_rise() {
        // 5.5 m up, then 3.8 m down
        let p = track(&[(320.0, -0.06, 8.0), (48.0, 0.115, 8.0), (64.0, -0.06, 8.0)], true);
        assert_eq!(rise_of(&p, &beside(&p)), None);
    }

    #[test]
    fn a_counter_slope_without_times_is_a_rise() {
        let p = counter_slope(48.0, 0.0625, false);
        assert!(rise_of(&p, &beside(&p)).is_some());
    }

    #[test]
    fn a_ride_down_that_flickers_stays_a_ride() {
        // two pieces of 120 m under one line, 40 m apart
        let p = track(&[(960.0, -0.12, 8.0)], true);
        let pieces = vec![(0, 40, 1), (40, 55, UP), (55, 60, 1), (60, 75, UP), (75, p.len() - 1, 1)];
        let mut runs = pieces.clone();
        mark_rises(&p, &mut runs, &vec![false; p.len()], &lift_under(320.0, 600.0));
        assert_eq!(runs, pieces);
        // without the line each piece is skiing
        mark_rises(&p, &mut runs, &vec![false; p.len()], &LiftDatabase::new());
        assert!(runs.iter().all(|r| r.2 != UP), "{:?}", runs);
    }

    #[test]
    fn a_rise_is_painted_under_a_steeper_run() {
        // two lines crossing in the middle of tile 0/0/0
        let across = Run { pts: vec![(0.2, 0.5), (0.8, 0.5)], class: RISE };
        let down = Run { pts: vec![(0.5, 0.2), (0.5, 0.8)], class: 0 };
        for runs in [[&across, &down], [&down, &across]] {
            let c = render_piste(0, 0, 0, &runs).pixel(TILE / 2, TILE / 2).unwrap().demultiply();
            assert_eq!(rgb(PISTE_COLORS[0], 255).to_color_u8(), c);
        }
    }

    #[test]
    fn a_recording_without_times_still_joins_a_rise() {
        let p = hill(200.0, 0.08, 1.0, false);
        let (classes, out) = descents(&p, &LiftDatabase::new());
        assert!(classes.contains(&RISE), "{:?}", classes);
        assert_eq!(out.descents.len(), 1);
        assert_eq!(out.points.len(), p.len());
    }
}
