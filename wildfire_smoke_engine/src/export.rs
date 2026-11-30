use crate::{ingest::Input, state::State};
use anyhow::{ensure, Result};
use chrono::{DateTime, SecondsFormat};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs, path::Path};

pub fn stamp(t: i64) -> String {
    DateTime::from_timestamp(t, 0)
        .unwrap()
        .to_rfc3339_opts(SecondsFormat::Secs, true)
}
pub fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub fn write(path: &Path, value: &Value) -> Result<()> {
    if let Some(p) = path.parent() {
        fs::create_dir_all(p)?;
    }
    fs::write(path, serde_json::to_vec(value)?)?;
    Ok(())
}
pub fn save(path: &Path, state: &State) -> Result<()> {
    let bytes = bincode::serialize(state)?;
    fs::create_dir_all(path.parent().unwrap())?;
    fs::write(path.with_extension("pending"), &bytes)?;
    write(
        &path.with_extension("json"),
        &json!({"schema_version":2,"sha256":hash(&bytes),"config":crate::CONFIG,"time":state.time,"mock":state.mock}),
    )?;
    if path.exists() {
        fs::remove_file(path)?;
    }
    fs::rename(path.with_extension("pending"), path)?;
    Ok(())
}
pub fn restore(path: &Path) -> Result<State> {
    let bytes = fs::read(path)?;
    let meta: Value = serde_json::from_slice(&fs::read(path.with_extension("json"))?)?;
    ensure!(meta["sha256"] == hash(&bytes), "checkpoint checksum");
    let s: State = if meta["schema_version"] == 2 {
        bincode::deserialize(&bytes)?
    } else {
        #[derive(serde::Deserialize)]
        struct Legacy {
            schema_version: u32,
            config: String,
            mock: bool,
            origin: i64,
            time: i64,
            ledger: std::collections::BTreeMap<String, crate::state::Ledger>,
            puffs: Vec<crate::state::Puff>,
            exported_kg: f64,
        }
        let old: Legacy = bincode::deserialize(&bytes)?;
        ensure!(
            old.schema_version == 1
                && old.config.starts_with("surface-rk2-v1;")
                && old.origin <= old.time
                && old.ledger.is_empty()
                && old.puffs.is_empty()
                && old.exported_kg == 0.,
            "nonempty legacy checkpoint requires explicit migration/replay"
        );
        State::new(old.time, old.mock)
    };
    s.verify()?;
    Ok(s)
}
pub fn publish(
    out: &Path,
    run: &str,
    first: &State,
    input: &Input,
    replayed: bool,
) -> Result<usize> {
    let mut future = first.clone();
    let last = input
        .winds
        .iter()
        .map(|w| w.frames.last().unwrap().time)
        .max()
        .unwrap_or(first.time);
    let horizon = ((last - first.time) / 3600).clamp(0, 72) as usize;
    let root = out.join("runs").join(run);
    let mut frames = vec![];
    for i in 0..=horizon {
        if i > 0 && future.advance(first.time + i as i64 * 3600, input).is_err() {
            break;
        }
        let s = &future;
        let valid = stamp(s.time);
        let name = format!("f{i:03}.geojson");
        // Path vertices are real RK2 coordinates and times; no illustrative splines.
        let features:Vec<Value>=s.puffs.iter().filter(|p|p.path.len()>1).step_by(s.puffs.len().div_ceil(128).max(1)).map(|p|json!({"type":"Feature","geometry":{"type":"LineString","coordinates":p.path.iter().map(|v|vec![v[0],v[1]]).collect::<Vec<_>>()},"properties":{"dataset":"wildfire_smoke_trajectory","event_id":p.event_id,"mass_kg":p.mass_kg,"valid_time_utc":valid,"forecast_hour":i,"point_times_utc":p.path.iter().map(|v|stamp(v[2] as i64)).collect::<Vec<_>>(),"model_status":"experimental","height_approximation":"10m surface wind; no vertical motion"}})).collect();
        write(
            &root.join("trajectories").join(&name),
            &json!({"type":"FeatureCollection","features":features}),
        )?;
        let empty = json!({"type":"FeatureCollection","features":[],"concentration_available":false,"reason":"trajectory_only; vertical dispersion not validated"});
        write(&root.join("forecast").join(&name), &empty)?;
        frames.push(json!({"valid_time_utc":valid,"forecast_hour":i,"concentration_path":format!("runs/{run}/forecast/{name}"),"trajectory_path":format!("runs/{run}/trajectories/{name}"),"active_puffs":s.puffs.len(),"mass_balance":s.balance()}));
    }
    let status = if input.source_state != "ok" || first.entries().any(|l| l.unresolved_kg > 0.) {
        "partial"
    } else if first.entries().next().is_none() {
        "no_fire_detected"
    } else if first.puffs.is_empty() {
        "no_active_smoke"
    } else {
        "experimental"
    };
    let meta = json!({"schema_version":1,"active_run_id":run,"reference_time_utc":stamp(first.time),"published_at_utc":stamp(chrono::Utc::now().timestamp()),"scientific_mode":"trajectory_only","concentration_available":false,"status":status,"source_state":input.source_state,"source_count":first.entries().filter(|l|l.event.mass_kg>0.).count(),"active_puffs":first.puffs.len(),"target_hours":72,"available_hours":frames.len()-1,"trajectory_display":"up to 128 representative puff paths; all mass retained in state","frames":frames,"wind_path":format!("runs/{run}/wind.json"),"provider":"NOAA NOMADS","meteorological_model":"GFS 0.25° 10m U/V","engine":"Rust · RK2 surface-wind trajectories","emission_model":"Fuel-specific full_grid_1km_v1","scenario_id":"uniform24h_including_peat_v1","release_duration_seconds":86400,"release_interval_seconds":600,"integration_step_seconds":300,"receptor_height_agl_m":null,"output_grid_resolution_m":null,"mixing_height_source":null,"averaging_period":null,"units":{"mass":"kg","wind":"m/s","trajectory":"WGS84 lon/lat"},"automatic_update_target_minutes":30,"mock":input.mock,"replayed":replayed,"mass_balance":first.balance(),"provenance":input.provenance,"limitations":["Surface-wind trajectory approximation only; not a concentration or health forecast","No vertical meteorology, plume rise, mixing height, deposition or chemical transformation","24h uniform release is an assumed full-grid daily scenario, not measured burning duration","Sources before available wind coverage are unresolved; no current wind substituted for history","Forecast assumes no additional undetected fires; zero active puffs is not proof of clean air"]});
    write(&root.join("metadata.json"), &meta)?;
    write(
        &root.join("diagnostics/mass_balance.json"),
        &first.balance(),
    )?;
    write(
        &root.join("summary.json"),
        &json!({"status":status,"reference_time_utc":stamp(first.time),"source_count":first.entries().filter(|l|l.event.mass_kg>0.).count(),"active_puffs":first.puffs.len(),"concentration_available":false}),
    )?;
    write(&out.join("manifest.json"), &meta)?;
    Ok(frames.len())
}
