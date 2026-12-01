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
        &json!({"schema_version":4,"sha256":hash(&bytes),"config":crate::CONFIG,"time":state.time,"mock":state.mock,"dispersion":state.dispersion,"active_puffs":state.puffs.len(),"replay_required_from_utc":state.origin}),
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
    let s: State = if meta["schema_version"] == 4 {
        bincode::deserialize(&bytes)?
    } else if meta["schema_version"] == 3 {
        #[derive(serde::Deserialize)]
        #[allow(dead_code)]
        struct Puff3 {
            event_id: String,
            mass_kg: f64,
            lon: f64,
            lat: f64,
            released: i64,
            path: Vec<[f64; 3]>,
            sigma_x_m: f64,
            sigma_y_m: f64,
            sigma_z_m: Option<f64>,
            initial_sigma_m: f64,
            age_sec: f64,
            travel_distance_m: f64,
        }
        #[derive(serde::Deserialize)]
        struct Dispersion3 {
            mode: String,
            kx_m2_s: f64,
            ky_m2_s: f64,
            source_width_m: f64,
            grid_m: f64,
            cutoff_sigma: f64,
        }
        #[derive(serde::Deserialize)]
        struct V3 {
            schema_version: u32,
            config: String,
            mock: bool,
            origin: i64,
            time: i64,
            ledger: std::collections::BTreeMap<String, crate::state::Ledger>,
            puffs: Vec<Puff3>,
            exported_kg: f64,
            sealed: std::collections::BTreeMap<String, crate::state::Ledger>,
            base_exported_kg: f64,
            dispersion: Dispersion3,
        }
        let old: V3 = bincode::deserialize(&bytes)?;
        ensure!(old.schema_version==3 && old.config.starts_with("surface-rk2-v3;") && old.puffs.is_empty(),"nonempty v3 checkpoint requires explicit replay from original emissions/meteorology; original checkpoint retained");
        let mut s = State::new(old.time, old.mock);
        s.origin = old.origin;
        s.ledger = old.ledger;
        s.sealed = old.sealed;
        s.exported_kg = old.exported_kg;
        s.base_exported_kg = old.base_exported_kg;
        s.dispersion = crate::dispersion::Dispersion {
            mode: old.dispersion.mode,
            kx_m2_s: old.dispersion.kx_m2_s,
            ky_m2_s: old.dispersion.ky_m2_s,
            source_width_m: old.dispersion.source_width_m,
            grid_m: old.dispersion.grid_m,
            cutoff_sigma: old.dispersion.cutoff_sigma,
            integration_dt_seconds: 300,
            vertical: None,
        };
        s.removals = s
            .entries()
            .map(|l| (l.event.id.clone(), [0., 0., l.released_kg]))
            .collect();
        s
    } else {
        #[allow(dead_code)]
        #[derive(serde::Deserialize)]
        struct OldPuff {
            event_id: String,
            mass_kg: f64,
            lon: f64,
            lat: f64,
            released: i64,
            path: Vec<[f64; 3]>,
        }
        #[derive(serde::Deserialize)]
        struct Legacy {
            schema_version: u32,
            config: String,
            mock: bool,
            origin: i64,
            time: i64,
            ledger: std::collections::BTreeMap<String, crate::state::Ledger>,
            puffs: Vec<OldPuff>,
            exported_kg: f64,
        }
        #[derive(serde::Deserialize)]
        struct V2 {
            schema_version: u32,
            config: String,
            mock: bool,
            origin: i64,
            time: i64,
            ledger: std::collections::BTreeMap<String, crate::state::Ledger>,
            puffs: Vec<OldPuff>,
            exported_kg: f64,
            sealed: std::collections::BTreeMap<String, crate::state::Ledger>,
            base_exported_kg: f64,
        }
        if meta["schema_version"] == 2 {
            let old: V2 = bincode::deserialize(&bytes)?;
            // No guess about past diffusion or distance: nonempty state must replay.
            ensure!(
                old.schema_version == 2
                    && old.config.starts_with("surface-rk2-v2;")
                    && old.puffs.is_empty(),
                "nonempty v2 checkpoint needs historical replay; original state retained"
            );
            let mut s = State::new(old.time, old.mock);
            s.origin = old.origin;
            s.ledger = old.ledger;
            s.sealed = old.sealed;
            s.exported_kg = old.exported_kg;
            s.base_exported_kg = old.base_exported_kg;
            s.verify()?;
            return Ok(s);
        }
        ensure!(meta["schema_version"] == 1, "unknown checkpoint schema");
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
    ensure!(
        s.config == crate::CONFIG && s.schema_version == 4,
        "checkpoint configuration mismatch"
    );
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
        let mut frame = json!({"valid_time_utc":valid,"forecast_hour":i,"concentration_path":format!("runs/{run}/forecast/{name}"),"trajectory_path":format!("runs/{run}/trajectories/{name}"),"active_puffs":s.puffs.len(),"mass_balance":s.balance()});
        if s.dispersion.enabled() {
            let raster = crate::dispersion::Raster::build(s, input)?;
            let polygons = raster.polygons(&valid, i)?;
            write(&root.join("mass_loading").join(&name), &polygons)?;
            write(
                &root.join("raster").join(format!("f{i:03}.json")),
                &raster.json(),
            )?;
            frame["mass_loading_path"] = json!(format!("runs/{run}/mass_loading/{name}"));
            frame["raster_path"] = json!(format!("runs/{run}/raster/f{i:03}.json"));
            frame["mass_loading_stats"] = raster.diagnostics;
            frame["display_state"] = polygons["display_state"].clone();
        }
        if s.dispersion.quasi() {
            let raster = crate::dispersion::Raster::build_surface(s, input)?;
            let mut polygons = raster.surface_polygons(&valid, i)?;
            for feature in polygons["features"].as_array_mut().unwrap() {
                feature["properties"]["model_run_utc"] =
                    input.provenance["wind_model_run_time"].clone();
                feature["properties"]["output_resolution_m"] = json!(raster.spacing);
                feature["properties"]["vertical_configuration"] = json!(s.dispersion.vertical);
            }
            write(&root.join("forecast").join(&name), &polygons)?;
            write(
                &root.join("surface_raster").join(format!("f{i:03}.json")),
                &raster.surface_json(),
            )?;
            frame["surface_raster_path"] = json!(format!("runs/{run}/surface_raster/f{i:03}.json"));
            frame["concentration_stats"] = raster.diagnostics;
            frame["concentration_display_state"] = polygons["display_state"].clone();
        }
        frames.push(frame);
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
    let mut meta = meta;
    let d = &first.dispersion;
    meta["scientific_mode"] = json!(d.mode);
    meta["integration_step_seconds"] = json!(d.integration_dt_seconds);
    meta["requested_horizon_hours"] = json!(72);
    meta["available_horizon_hours"] = meta["available_hours"].clone();
    meta["truncation_reason"] = if meta["available_hours"].as_u64().unwrap_or(0) < 72 {
        json!("verified meteorological coverage/integration ended before requested 72h")
    } else {
        Value::Null
    };
    meta["trajectory_available"] = json!(true);
    meta["mass_loading_available"] = json!(d.enabled());
    meta["scientific_validation_status"] =
        json!("numerically_verified_experimental_not_observationally_validated");
    meta["dispersion_parameterization"] = json!({"configuration":d,"initial_sigma_m":d.initial_sigma(),"initial_sigma_basis":"variance of uniform 1km square, approximated as Gaussian","coefficient_basis":"experimental constant scenario; not calibrated or NOAA-validated","axes":"fixed output-plane x/y, not wind-aligned","growth":"sigma^2 = sigma0^2 + 2 K age","deposition":"none; mass-conserving baseline"});
    meta["threshold_configuration"] = json!({"quantity":"vertically_integrated_pm25_mass_loading","unit":"kg/km2","lower_bounds":crate::dispersion::THRESHOLDS,"basis":"experimental logarithmic display levels, sensitivity-tested; not health categories"});
    meta["meteorological_coverage"] = json!({"height_m":10,"vertical_transport":false,"bounds":[input.winds[0].longitudes[0],input.winds[0].latitudes[0],input.winds[0].longitudes.last(),input.winds[0].latitudes.last()],"domain_exit_accounting":"whole-puff center-exit export; Gaussian tail crop recorded separately"});
    meta["domains"] = json!({"source_aoi":"original Kuan Kreng peat forest grid-day sources only","meteorological_domain":meta["meteorological_coverage"]["bounds"],"transport_domain":"verified wind rectangle, independent of source AOI","concentration_output_domain":"adaptive all-puff cutoff extent clipped to wind domain","display_domain":"user-selected map viewport"});
    meta["concentration_gate"] = json!({"available":false,"reason":"upstream GFS vertical fields exist but ingestion, BLH/stability/Kz/injection-height and vertical transport have not been validated","required":["same-event dynamic BLH","atmospheric stability and Kz","injection height","vertical transport","2m receptor normalization"]});
    if d.enabled() {
        meta["scientific_validation_status"] = json!("pending_geometry_validation");
        meta["units"]["mass_loading"] = json!("kg/km2");
        meta["output_grid_resolution_m"] = json!(d.grid_m);
        meta["engine"] = json!("Rust · RK2 + horizontal Gaussian cell-area means");
        meta["limitations"]=json!(["Experimental vertically integrated PM2.5 mass loading; not surface concentration, AQI or health forecast","Constant Kx/Ky scenario, fixed planar axes; not calibrated with turbulence observations","No vertical transport, plume rise, BLH, deposition or chemical transformation","Uniform 24h full-grid daily release is an assumption, not observed burned area/duration","All active puff mass used; Gaussian cutoff, NoData crop and center-exit domain export are separate diagnostics","Forecast assumes no additional undetected fires; no active puffs is not proof of clean air"]);
    }
    if d.quasi() {
        meta["concentration_available"] = json!(true);
        meta["physics_configuration_complete"] = json!(true);
        meta["vertical_profile_available"] =
            json!(input.meteorology.iter().all(|m| m.frames.iter().all(|f| [
                "u100",
                "v100",
                "hgt_surface",
                "pres_surface",
                "u925",
                "v925",
                "hgt925",
                "u850",
                "v850",
                "hgt850"
            ]
            .iter()
            .all(|k| f.fields.contains_key(*k)))));
        meta["receptor_height_agl_m"] = json!(d.vertical.as_ref().unwrap().receptor_height_agl_m);
        meta["averaging_period"] = json!("instantaneous");
        meta["mixing_height_source"]=json!("NOAA GFS HPBL; dynamic bilinear/linear at puff centers; diagnostic only under ground reflection");
        meta["vertical_parameterization"] = json!(d.vertical);
        meta["injection_parameterization"] = json!({"method":"unallocated_grid_total_sensitivity","height_agl_m":d.vertical.as_ref().unwrap().injection_height_agl_m,"fuel_type":null,"validation_status":"experimental_not_locally_calibrated","basis":"declared mixed-fuel grid-total sensitivity reference, not observed plume rise or a fuel-specific allocation"});
        meta["wind_height_policy"]=json!("interpolate U/V separately; pressure HGT converted consistently to geometric AGL; below-ground/nonmonotonic levels discarded; <=10m uses 10m wind; above highest profile unavailable; no vertical velocity");
        meta["units"]["concentration"] = json!("ug/m3");
        meta["concentration_threshold_configuration"] = json!({"lower_bounds":crate::vertical::SURFACE_THRESHOLDS,"unit":"ug/m3","basis":"source-specific instantaneous smoke visualization; not AQI or 24h health thresholds"});
        meta["deposition_enabled"] = json!({"dry":d.vertical.as_ref().unwrap().dry_velocity_m_s>0.,"wet":d.vertical.as_ref().unwrap().wet_enabled});
        meta["concentration_gate"] =
            json!({"available":true,"status":"pending_independent_raster_and_geometry_validation"});
        meta["engine"] =
            json!("Rust RK2 + ground-reflected quasi-3D Gaussian; no resolved vertical advection");
        meta["limitations"]=json!(["Experimental source-specific instantaneous surface smoke at 2m; not total ambient PM2.5, AQI or health advice; never added automatically to CAMS/MAIAC/stations","Unallocated grid-total injection-height and constant-Kz scenario, not observed or calibrated plume properties","Fixed AGL center follows terrain approximately; no resolved vertical velocity, entrainment or chemical transformation","Dynamic HPBL diagnostic only: baseline Gaussian is not confined to the boundary layer; dynamic reflecting lid remains gated","Optional simplified dry/wet removal is an experimental scenario; Gaussian cutoff and raster crop are not deposition","All source timestamps, fuel-specific total emission mass, uniform24h release and partial-history flags preserved"]);
    }
    write(&root.join("metadata.json"), &meta)?;
    write(
        &root.join("diagnostics/mass_balance.json"),
        &first.balance(),
    )?;
    write(
        &root.join("summary.json"),
        &json!({"status":status,"reference_time_utc":stamp(first.time),"source_count":first.entries().filter(|l|l.event.mass_kg>0.).count(),"active_puffs":first.puffs.len(),"concentration_available":first.dispersion.quasi()}),
    )?;
    write(&out.join("manifest.json"), &meta)?;
    Ok(frames.len())
}
