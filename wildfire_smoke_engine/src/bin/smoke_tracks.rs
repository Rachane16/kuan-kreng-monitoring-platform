//! Massless FIRMS trajectories. This binary never constructs an emission mass.
use anyhow::{ensure, Result};
use clap::Parser;
use serde::Deserialize;
use serde_json::json;
use std::{collections::BTreeSet, fs, path::PathBuf};
use wildfire_smoke_engine::{export, ingest::Input, interpolation};
#[derive(Parser)]
struct Args {
    #[arg(long)]
    input: PathBuf,
    #[arg(long)]
    output: PathBuf,
}
#[derive(Deserialize)]
struct Source {
    id: String,
    lon: f64,
    lat: f64,
    acquired: i64,
}
#[derive(Deserialize)]
struct Tracks {
    weather: Input,
    sources: Vec<Source>,
    #[serde(default)]
    display_source_ids: Option<BTreeSet<String>>,
}
struct Track {
    source: Source,
    points: Vec<[f64; 2]>,
    times: Vec<i64>,
    time: i64,
    status: &'static str,
}
fn advance(t: &mut Track, end: i64, input: &Input) {
    while t.time < end && t.status == "active" {
        let [lon, lat] = *t.points.last().unwrap();
        let dt = (end - t.time).min(300);
        if let Some((x, y)) = interpolation::step(&input.winds, lon, lat, t.time as f64, dt as f64)
        {
            if !interpolation::in_domain(&input.winds, x, y) {
                t.status = "exited_domain";
                break;
            }
            t.time += dt;
            if t.time % 3600 == 0 || t.time == end {
                t.points.push([x, y]);
                t.times.push(t.time);
            } else {
                // Keep the integration position independent of display sampling.
                t.points.push([x, y]);
                t.times.push(t.time);
            }
        } else {
            t.status = if interpolation::exits(&input.winds, lon, lat, t.time as f64, dt as f64) {
                "exited_domain"
            } else {
                "missing_weather"
            };
        }
    }
}
fn main() -> Result<()> {
    let args = Args::parse();
    let raw = fs::read(args.input)?;
    let payload: Tracks = serde_json::from_slice(&raw)?;
    payload.weather.validate()?;
    ensure!(!payload.weather.mock, "real input required");
    ensure!(
        payload.weather.events.is_empty(),
        "massless mode accepts no emissions"
    );
    ensure!(payload.sources.len() <= 15000, "source budget");
    let mut ids = BTreeSet::new();
    let mut tracks = Vec::new();
    for source in payload.sources {
        ensure!(ids.insert(source.id.clone()), "duplicate detection");
        ensure!(
            source.lon.is_finite()
                && source.lat.is_finite()
                && source.lon.abs() <= 180.
                && source.lat.abs() < 85.,
            "coordinates"
        );
        ensure!(
            source.acquired <= payload.weather.reference,
            "future detection"
        );
        let start = source.acquired;
        let mut track = Track {
            points: vec![[source.lon, source.lat]],
            times: vec![start],
            time: start,
            source,
            status: "active",
        };
        if !interpolation::covers(&payload.weather.winds, start, payload.weather.reference) {
            track.status = "missing_history";
        } else {
            advance(&mut track, payload.weather.reference, &payload.weather);
        }
        tracks.push(track);
    }
    let mut frames = Vec::new();
    for hour in 0..=72 {
        let time = payload.weather.reference + hour * 3600;
        let mut features = Vec::new();
        for track in &mut tracks {
            advance(track, time, &payload.weather);
            if payload.display_source_ids.as_ref().is_some_and(|ids| !ids.contains(&track.source.id)) || track.points.len() < 2 {
                continue;
            }
            // Hourly vertices plus actual source/terminal time, not all 5-minute RK2 steps.
            let indexes: Vec<_> = track
                .times
                .iter()
                .enumerate()
                .filter(|(i, t)| *i == 0 || *i == track.times.len() - 1 || **t % 3600 == 0)
                .map(|(i, _)| i)
                .collect();
            features.push(json!({"type":"Feature","geometry":{"type":"LineString","coordinates":indexes.iter().map(|&i|track.points[i]).collect::<Vec<_>>()},"properties":{"source_id":track.source.id,"acquired_utc":export::stamp(track.source.acquired),"valid_time_utc":export::stamp(time),"terminal_time_utc":export::stamp(track.time),"status":track.status,"quantity":"massless_trajectory","point_times_utc":indexes.iter().map(|&i|export::stamp(track.times[i])).collect::<Vec<_>>()}}));
        }
        let path = format!("trajectories/f{hour:03}.geojson");
        export::write(
            &args.output.join(&path),
            &json!({"type":"FeatureCollection","features":features}),
        )?;
        frames.push(json!({"forecast_hour":hour,"valid_time_utc":export::stamp(time),"trajectory_path":path}));
    }
    export::write(
        &args.output.join("manifest.json"),
        &json!({"schema_version":1,"mock":false,"reference_time_utc":export::stamp(payload.weather.reference),"scientific_mode":"massless_firms_trajectories","source_count":tracks.len(),"unresolved_sources":tracks.iter().filter(|t|t.status=="missing_history"||t.status=="missing_weather").count(),"frames":frames,"wind_runs":payload.weather.winds.iter().map(|w|&w.run).collect::<Vec<_>>(),"note":"Massless FIRMS trajectories using shared WGS84 RK2 / native GFS; no emission or concentration inferred from detections."}),
    )?;
    println!("{}", json!({"massless_sources":tracks.len(),"frames":73}));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn weather() -> Input {
        serde_json::from_value(json!({"schema_version":1,"reference":3600,"mock":false,"source_state":"test","events":[],"winds":[{"run":"unit-test","latitudes":[0.,1.],"longitudes":[100.,101.],"frames":[{"time":0,"u":[2.,2.,2.,2.],"v":[0.,0.,0.,0.]},{"time":3600,"u":[2.,2.,2.,2.],"v":[0.,0.,0.,0.]}]}],"provenance":{}})).unwrap()
    }
    #[test]
    fn massless_transport_uses_shared_rk2_without_mass() {
        let input = weather();
        input.validate().unwrap();
        let source = Source {
            id: "real-contract-test".into(),
            lon: 100.2,
            lat: 0.5,
            acquired: 0,
        };
        let mut track = Track {
            points: vec![[source.lon, source.lat]],
            times: vec![0],
            time: 0,
            source,
            status: "active",
        };
        advance(&mut track, 3600, &input);
        assert_eq!(track.time, 3600);
        let last = track.points.last().unwrap();
        assert!(last[0] > 100.26 && last[0] < 100.27);
        assert!((last[1] - 0.5).abs() < 1e-8);
        assert!(input.events.is_empty());
    }
    #[test]
    fn missing_weather_does_not_relabel_or_extrapolate() {
        let input = weather();
        let source = Source {
            id: "missing".into(),
            lon: 100.2,
            lat: 0.5,
            acquired: 3600,
        };
        let mut track = Track {
            points: vec![[source.lon, source.lat]],
            times: vec![3600],
            time: 3600,
            source,
            status: "active",
        };
        advance(&mut track, 7200, &input);
        assert_eq!(track.status, "missing_weather");
        assert_eq!(track.time, 3600);
    }
    #[test]
    fn national_capacity_is_bounded_and_kk_default_unchanged() {
        let mut input = weather();
        assert_eq!(input.max_active_puffs().unwrap(), 100000);
        input.provenance = json!({"compute_budget":{"max_active_puffs":150000}});
        assert_eq!(input.max_active_puffs().unwrap(), 150000);
        input.provenance = json!({"compute_budget":{"max_active_puffs":300001}});
        assert!(input.validate().is_err());
    }
}
