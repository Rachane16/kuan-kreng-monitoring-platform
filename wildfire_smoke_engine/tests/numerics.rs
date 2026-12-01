use wildfire_smoke_engine::{
    export, forecast, geo,
    ingest::{Event, Frame, Input, Wind},
    interpolation::{sample, step},
    state::State,
};

fn input(u: f64, v: f64) -> Input {
    Input {
        schema_version: 1,
        reference: 3600,
        mock: true,
        source_state: "ok".into(),
        events: vec![Event {
            id: "day:grid:scenario".into(),
            grid_id: "grid".into(),
            start: 0,
            mass_kg: 864.,
            lon: 100.,
            lat: 8.,
        }],
        winds: vec![Wind {
            run: "1970-01-01T00:00:00Z".into(),
            longitudes: vec![98., 103.],
            latitudes: vec![5., 11.],
            frames: (0..=74)
                .map(|i| Frame {
                    time: i * 3600,
                    u: vec![u; 4],
                    v: vec![v; 4],
                })
                .collect(),
        }],
        provenance: serde_json::json!({}),
        meteorology: vec![],
        dispersion: Default::default(),
    }
}
#[test]
fn constant_and_calm_wind() {
    let i = input(1., 0.);
    i.validate().unwrap();
    let p = step(&i.winds, 100., 8., 0., 600.).unwrap();
    let dx = geo::velocity(100., 8., 1., 0.).0;
    assert!((p.0 - 100. - 600. * dx).abs() < 1e-12);
    let i = input(0., 0.);
    assert_eq!(step(&i.winds, 100., 8., 0., 600.), Some((100., 8.)));
}
#[test]
fn bilinear_and_temporal_and_no_extrapolation() {
    let mut i = input(0., 0.);
    i.winds[0].frames[0].u = vec![0., 2., 4., 6.];
    i.winds[0].frames[1].u = vec![2., 4., 6., 8.];
    assert!((sample(&i.winds, 100.5, 8., 1800.).unwrap().0 - 4.).abs() < 1e-12);
    assert!(sample(&i.winds, 100., 8., -1.).is_none());
    assert!(sample(&i.winds, 97., 8., 0.).is_none());
}
#[test]
fn rotating_wind_rk2_convergence() {
    let mut i = input(0., 0.);
    // Solid-body rotation around 100E,8N in local geographic coordinates.
    let lons = i.winds[0].longitudes.clone();
    let lats = i.winds[0].latitudes.clone();
    for f in &mut i.winds[0].frames {
        for y in 0..2 {
            for x in 0..2 {
                let lon = lons[x];
                let lat = lats[y];
                let (a, b) = geo::velocity(lon, lat, 1., 1.);
                f.u[y * 2 + x] = -(lat - 8.) * 0.0001 / a;
                f.v[y * 2 + x] = (lon - 100.) * 0.0001 / b;
            }
        }
    }
    fn integrate(i: &Input, dt: f64) -> (f64, f64) {
        let (mut x, mut y) = (100.01, 8.);
        let mut t = 0.;
        while t < 3600. {
            let d = dt.min(3600. - t);
            (x, y) = step(&i.winds, x, y, t, d).unwrap();
            t += d;
        }
        (x, y)
    }
    let fine = integrate(&i, 2.);
    let a = integrate(&i, 300.);
    let b = integrate(&i, 150.);
    let err = |p: (f64, f64)| (p.0 - fine.0).hypot(p.1 - fine.1);
    assert!(err(b) < err(a) * 0.35);
}
#[test]
fn mass_release_restart_idempotency_and_future_isolation() {
    let i = input(0., 0.);
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(3600, &i).unwrap();
    assert!((s.balance()["released_kg"].as_f64().unwrap() - 36.).abs() < 1e-9);
    let bytes = bincode::serialize(&s).unwrap();
    let mut restored: State = bincode::deserialize(&bytes).unwrap();
    restored.reconcile(&i).unwrap();
    restored.advance(3600, &i).unwrap();
    assert_eq!(bytes, bincode::serialize(&restored).unwrap());
    let frames = forecast::frames(&s, &i).unwrap();
    assert_eq!(frames.len(), 73);
    assert_eq!(bytes, bincode::serialize(&s).unwrap());
    let future = frames.last().unwrap();
    assert!((future.balance()["released_kg"].as_f64().unwrap() - 864.).abs() < 1e-8);
    future.verify().unwrap();
}
#[test]
fn late_arrival_is_unresolved_not_released_twice() {
    let mut i = input(0., 0.);
    i.winds[0].frames.remove(0);
    let mut s = State::new(3600, true);
    s.reconcile(&i).unwrap();
    s.advance(7200, &i).unwrap();
    assert!((s.balance()["unresolved_kg"].as_f64().unwrap() - 36.).abs() < 1e-8);
    assert!((s.balance()["released_kg"].as_f64().unwrap() - 36.).abs() < 1e-8);
}
#[test]
fn revised_mass_replays_and_missing_archive_refuses() {
    let mut i = input(0., 0.);
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(3600, &i).unwrap();
    i.events[0].mass_kg = 1728.;
    assert!(s.reconcile(&i).unwrap());
    s.advance(3600, &i).unwrap();
    assert!((s.balance()["released_kg"].as_f64().unwrap() - 72.).abs() < 1e-9);
    i.events[0].mass_kg = 2000.;
    i.winds[0].frames.remove(0);
    assert!(s.reconcile(&i).is_err());
}
#[test]
fn exit_accounts_mass_not_silent_age_deletion() {
    let i = input(100., 0.);
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(86400, &i).unwrap();
    s.verify().unwrap();
    assert!(s.exported_kg > 0.);
}
#[test]
fn missing_meteorology_freezes_checkpoint() {
    let mut i = input(0., 0.);
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(3600, &i).unwrap();
    i.winds[0].frames.truncate(2);
    assert!(s.advance(7200, &i).is_err());
}
#[test]
fn invalid_grid_and_duplicate_sources_rejected() {
    let mut i = input(0., 0.);
    i.events.push(i.events[0].clone());
    assert!(i.validate().is_err());
    i.events.pop();
    i.winds[0].frames[0].u.pop();
    assert!(i.validate().is_err());
}
#[test]
fn checkpoint_corruption_rejected() {
    let dir = std::env::temp_dir().join(format!("smoke-checksum-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("state.bin");
    let s = State::new(0, true);
    export::save(&path, &s).unwrap();
    assert_eq!(export::restore(&path).unwrap().time, 0);
    std::fs::write(&path, b"corrupt").unwrap();
    assert!(export::restore(&path).is_err());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn late_arrival_replays_when_covered() {
    let i = input(0., 0.);
    let mut s = State::new(3600, true);
    assert!(s.reconcile(&i).unwrap());
    s.advance(3600, &i).unwrap();
    assert!((s.balance()["released_kg"].as_f64().unwrap() - 36.).abs() < 1e-8);
    assert_eq!(s.balance()["unresolved_kg"].as_f64().unwrap(), 0.);
}

#[test]
fn cli_failure_preserves_checkpoint_and_rejects_mock_in_production() {
    let dir = std::env::temp_dir().join(format!("smoke-mock-cli-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("input.json");
    let state = dir.join("state.bin");
    let out = dir.join("output");
    let mut i = input(0., 0.);
    let binary = env!("CARGO_BIN_EXE_wildfire_smoke_engine");
    let launch = |mock: bool| {
        let mut cmd = std::process::Command::new(binary);
        cmd.arg("--input")
            .arg(&path)
            .arg("--state")
            .arg(&state)
            .arg("--output")
            .arg(&out);
        if mock {
            cmd.arg("--mock");
        }
        cmd.output().unwrap()
    };
    std::fs::write(&path, serde_json::to_vec(&i).unwrap()).unwrap();
    assert!(!launch(false).status.success());
    assert!(launch(true).status.success());
    let before = std::fs::read(&state).unwrap();
    i.events[0].mass_kg *= 2.;
    i.winds[0].frames.remove(0);
    std::fs::write(&path, serde_json::to_vec(&i).unwrap()).unwrap();
    assert!(!launch(true).status.success());
    assert_eq!(before, std::fs::read(&state).unwrap());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn replay_coverage_can_span_archived_runs_without_mixed_interpolation() {
    let mut i = input(0., 0.);
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(7200, &i).unwrap();
    i.reference = 7200;
    let mut later = i.winds[0].clone();
    later.run = "later".into();
    later.frames.drain(..1);
    i.winds[0].frames.truncate(2);
    i.winds.push(later);
    i.events[0].mass_kg *= 2.;
    assert!(s.reconcile(&i).unwrap());
    s.advance(7200, &i).unwrap();
    s.verify().unwrap();
    assert!((s.balance()["released_kg"].as_f64().unwrap() - 144.).abs() < 1e-8);
}

#[test]
fn sealed_idle_history_does_not_block_new_sources_or_duplicate_mass() {
    let mut i = input(100., 0.);
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(30 * 3600, &i).unwrap();
    s.seal_idle();
    assert!(s.puffs.is_empty());
    assert!(s.ledger.is_empty());
    assert_eq!(s.sealed.len(), 1);
    assert!((s.exported_kg - 864.).abs() < 1e-7);
    i.reference = 32 * 3600;
    i.winds[0].frames.retain(|f| f.time >= 30 * 3600);
    let mut fresh = i.events[0].clone();
    fresh.id = "new-day:grid:scenario".into();
    fresh.start = 31 * 3600;
    i.events.push(fresh);
    s.reconcile(&i).unwrap();
    s.advance(i.reference, &i).unwrap();
    s.verify().unwrap();
    assert!((s.balance()["released_kg"].as_f64().unwrap() - 900.).abs() < 1e-7);
    assert_eq!(s.sealed.len(), 1);
    assert_eq!(s.ledger.len(), 1);
}
#[test]
fn sealed_revision_replays_only_affected_source_with_mass_baseline() {
    let mut i = input(100., 0.);
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(30 * 3600, &i).unwrap();
    s.seal_idle();
    i.reference = 30 * 3600;
    i.events[0].mass_kg *= 2.;
    assert!(s.reconcile(&i).unwrap());
    s.advance(i.reference, &i).unwrap();
    s.seal_idle();
    s.verify().unwrap();
    assert!((s.exported_kg - 1728.).abs() < 1e-7);
    assert_eq!(s.sealed.len(), 1);
}
#[test]
fn empty_now_checkpoint_is_canonical_across_restarts() {
    let mut i = input(0., 0.);
    i.events.clear();
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(3600, &i).unwrap();
    s.seal_idle();
    let first = bincode::serialize(&s).unwrap();
    s.reconcile(&i).unwrap();
    s.advance(3600, &i).unwrap();
    s.seal_idle();
    assert_eq!(first, bincode::serialize(&s).unwrap());
}
