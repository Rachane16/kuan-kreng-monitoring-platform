use wildfire_smoke_engine::{
    dispersion::{reflected_vertical, Dispersion, Raster},
    ingest::{Event, Frame, Input, Wind},
    state::State,
    vertical::{self, MetFrame, Meteorology, Vertical},
};
fn input() -> Input {
    let frames = (0..=74)
        .map(|i| Frame {
            time: i * 3600,
            u: vec![0.; 4],
            v: vec![0.; 4],
        })
        .collect();
    let v = Vertical {
        scenario_id: "test-explicit-scenario".into(),
        declaration: "experimental_sensitivity_not_calibrated".into(),
        transport: "surface_wind_transport".into(),
        injection_height_agl_m: 30.,
        initial_sigma_z_m: 10.,
        kz_m2_s: 1.,
        receptor_height_agl_m: 2.,
        boundary: "ground_reflection".into(),
        dry_velocity_m_s: 0.,
        wet_enabled: false,
    };
    Input {
        schema_version: 1,
        reference: 3600,
        mock: true,
        source_state: "ok".into(),
        events: vec![Event {
            id: "source".into(),
            grid_id: "1".into(),
            start: 0,
            mass_kg: 864.,
            lon: 100.,
            lat: 8.,
        }],
        winds: vec![Wind {
            run: "test".into(),
            latitudes: vec![5., 11.],
            longitudes: vec![98., 103.],
            frames,
        }],
        provenance: serde_json::json!({}),
        dispersion: Dispersion {
            mode: "quasi_3d_gaussian_puff".into(),
            vertical: Some(v),
            ..Default::default()
        },
        meteorology: vec![Meteorology {
            run: "test".into(),
            latitudes: vec![5., 11.],
            longitudes: vec![98., 103.],
            frames: (0..=74)
                .map(|i| MetFrame {
                    time: i * 3600,
                    fields: [
                        ("hpbl", 400. + i as f64),
                        ("prate", 0.),
                        ("hgt_surface", 200.),
                        ("pres_surface", 100000.),
                        ("u100", 10.),
                        ("v100", 0.),
                        ("hgt925", 800.),
                        ("hgt850", 1500.),
                        ("u925", 20.),
                        ("v925", 0.),
                        ("u850", 30.),
                        ("v850", 0.),
                    ]
                    .iter()
                    .map(|(k, v)| (k.to_string(), vec![*v; 4]))
                    .collect(),
                })
                .collect(),
        }],
    }
}
fn state(i: &Input, t: i64) -> State {
    let mut s = State::new(0, true);
    s.reconcile(i).unwrap();
    s.advance(t, i).unwrap();
    s
}
#[test]
fn ground_reflection_integral_and_zero_flux() {
    for h in [0., 5., 30., 500.] {
        for sigma in [1., 10., 100., 1000.] {
            let end = h + 10. * sigma;
            let n = 100000;
            let dz = end / n as f64;
            let integral = (0..n)
                .map(|i| reflected_vertical((i as f64 + 0.5) * dz, h, sigma))
                .sum::<f64>()
                * dz;
            assert!((integral - 1.).abs() < 1e-9);
            assert!(
                (reflected_vertical(0.001, h, sigma) - reflected_vertical(-0.001, h, sigma)).abs()
                    < 1e-12
            );
        }
    }
}
#[test]
fn constant_lid_normalizes_shallow_and_large_sigma() {
    for lid in [10., 1000.] {
        for sigma in [1., 10., 10000.] {
            for h in [0., lid / 2., lid] {
                let n = 40000;
                let dz = lid / n as f64;
                let integral = (0..n)
                    .map(|i| {
                        vertical::constant_lid_density((i as f64 + 0.5) * dz, h, sigma, lid)
                            .unwrap()
                    })
                    .sum::<f64>()
                    * dz;
                assert!((integral - 1.).abs() < 1e-7);
            }
        }
    }
    assert!(vertical::constant_lid_density(2., 101., 10., 100.).is_err());
}
#[test]
fn dynamic_lid_publication_guard_and_above_blh_tail() {
    let mut i = input();
    i.dispersion.vertical.as_mut().unwrap().boundary = "ground_and_lid_reflection".into();
    assert!(i.validate().is_err());
    assert!(vertical::tail_above_blh(500., 10., 100.) > 0.999);
    assert!(vertical::tail_above_blh(5., 10., 100.) < 1e-10);
}
#[test]
fn variance_accumulates_time_dependent_kz_in_calm_air() {
    let z = vertical::variance_step(vertical::variance_step(10., 1., 100.), 10., 50.);
    assert!((z * z - 1300.).abs() < 1e-10);
    let i = input();
    let s = state(&i, 3600);
    for p in s.puffs {
        assert!((p.sigma_z_m.unwrap().powi(2) - (100. + 2. * p.age_sec)).abs() < 1e-8);
        assert_eq!(p.travel_distance_m, 0.);
    }
}
#[test]
fn surface_cell_mean_units_and_superposition() {
    let mut i = input();
    i.dispersion.vertical.as_mut().unwrap().kz_m2_s = 0.;
    let s = state(&i, 3600);
    let loading = Raster::build(&s, &i).unwrap();
    let surface = Raster::build_surface(&s, &i).unwrap();
    let factor = 1000. * reflected_vertical(2., 30., 10.);
    for (l, c) in loading.values.iter().zip(surface.values.iter()) {
        if l.is_finite() {
            assert!((c - l * factor).abs() < 1e-9);
        }
    }
    assert_eq!(surface.surface_json()["unit"], "ug/m3");
    assert_eq!(
        surface.surface_polygons("1970-01-01T01:00:00Z", 0).unwrap()["concentration_available"],
        true
    );
}
#[test]
fn horizontal_baseline_reproduces_with_no_deposition() {
    let mut i = input();
    let q = state(&i, 86400);
    i.dispersion.mode = "horizontal_gaussian_puff".into();
    i.dispersion.vertical = None;
    i.meteorology.clear();
    let h = state(&i, 86400);
    assert_eq!(q.balance(), h.balance());
    for (a, b) in q.puffs.iter().zip(h.puffs.iter()) {
        assert_eq!(
            (a.mass_kg, a.lon, a.lat, a.sigma_x_m),
            (b.mass_kg, b.lon, b.lat, b.sigma_x_m)
        );
    }
}
#[test]
fn dynamic_hpbl_interpolation_and_run_consistency() {
    let mut i = input();
    assert!((vertical::sample(&i, "hpbl", 100., 8., 1800.).unwrap() - 400.5).abs() < 1e-10);
    assert!(vertical::sample(&i, "hpbl", 100., 8., -1.).is_none());
    let mut newer = i.winds[0].clone();
    newer.run = "newer".into();
    i.winds.push(newer);
    assert!(vertical::sample(&i, "hpbl", 100., 8., 1800.).is_none());
}
#[test]
fn multilevel_uv_agl_below_ground_and_no_unbounded_extrapolation() {
    let mut i = input();
    i.dispersion.vertical.as_mut().unwrap().transport = "multilevel_horizontal_transport".into();
    assert!((vertical::wind(&i, 100., 8., 1800., 55.).unwrap().0 - 5.).abs() < 1e-12);
    assert!((vertical::wind(&i, 100., 8., 1800., 350.).unwrap().0 - 15.).abs() < 1e-12);
    for f in &mut i.meteorology[0].frames {
        f.fields.insert("pres_surface".into(), vec![90000.; 4]);
    }
    assert!((vertical::wind(&i, 100., 8., 1800., 700.).unwrap().0 - 20.).abs() < 1e-12); // 925 discarded: between 100 and 1300m
    assert!(vertical::wind(&i, 100., 8., 1800., 2000.).is_none());
    assert_eq!(vertical::wind(&i, 100., 8., 1800., 5.).unwrap().0, 0.);
}
#[test]
fn missing_hpbl_and_rain_never_become_zero() {
    let mut i = input();
    i.meteorology[0].frames[0].fields.remove("hpbl");
    assert!(i.validate().is_err());
    let mut i = input();
    i.dispersion.vertical.as_mut().unwrap().wet_enabled = true;
    for f in &mut i.meteorology[0].frames {
        f.fields.remove("prate");
    }
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    assert!(s.advance(3600, &i).is_err());
}
#[test]
fn dry_wet_combined_analytical_and_order_independent() {
    let (m, d, w) = vertical::remove(100., 0.001, 0.002, 300.);
    assert!((m - 100. * (-0.9f64).exp()).abs() < 1e-12);
    assert!((m + d + w - 100.).abs() < 1e-12);
    assert!((w / d - 2.).abs() < 1e-12);
    assert_eq!(vertical::remove(100., 0., 0., 3600.), (100., 0., 0.));
    let i = input();
    let mut v = i.dispersion.vertical.unwrap();
    v.wet_enabled = true;
    assert_eq!(
        vertical::removal_rates(&v, 30., 10., Some(0.)).unwrap(),
        (0., 0.)
    );
    assert!(
        (vertical::removal_rates(&v, 30., 10., Some(1. / 3600.))
            .unwrap()
            .1
            - 8e-5)
            .abs()
            < 1e-15
    );
}
#[test]
fn deposition_restart_mass_accounting_and_forecast_clone() {
    let mut i = input();
    let v = i.dispersion.vertical.as_mut().unwrap();
    v.dry_velocity_m_s = 0.01;
    v.wet_enabled = true;
    for f in &mut i.meteorology[0].frames {
        f.fields.insert("prate".into(), vec![1. / 3600.; 4]);
    }
    let s = state(&i, 3600);
    let b = s.balance();
    assert!(
        b["dry_deposited_kg"].as_f64().unwrap() > 0. && b["wet_removed_kg"].as_f64().unwrap() > 0.
    );
    assert!(b["residual_kg"].as_f64().unwrap().abs() < 1e-10);
    let bytes = bincode::serialize(&s).unwrap();
    let mut restored: State = bincode::deserialize(&bytes).unwrap();
    restored.reconcile(&i).unwrap();
    restored.advance(3600, &i).unwrap();
    assert_eq!(bytes, bincode::serialize(&restored).unwrap());
    let mut forecast = s.clone();
    forecast.advance(7200, &i).unwrap();
    assert_eq!(bytes, bincode::serialize(&s).unwrap());
}
#[test]
fn receptor_height_and_injection_sensitivity() {
    assert!(reflected_vertical(2., 5., 10.) > reflected_vertical(2., 100., 10.));
    assert!(reflected_vertical(2., 30., 10.) < reflected_vertical(30., 30., 10.));
}
#[test]
fn no_active_puffs_still_need_vertical_coverage_and_forecast_stops_honestly() {
    let mut i = input();
    i.events.clear();
    i.meteorology[0].frames.truncate(3);
    i.validate().unwrap();
    let s = state(&i, 3600);
    let future = wildfire_smoke_engine::forecast::frames(&s, &i).unwrap();
    assert_eq!(future.len(), 2);
    i.reference = 3 * 3600;
    assert!(i.validate().is_err());
}
#[test]
fn configurable_integration_step_preserves_calm_mass_and_variance() {
    let mut i = input();
    let baseline = state(&i, 3600);
    for dt in [60, 150, 300] {
        i.dispersion.integration_dt_seconds = dt;
        let s = state(&i, 3600);
        assert_eq!(s.balance(), baseline.balance());
        assert_eq!(s.puffs.len(), baseline.puffs.len());
        for (a, b) in s.puffs.iter().zip(&baseline.puffs) {
            assert!((a.sigma_z_m.unwrap() - b.sigma_z_m.unwrap()).abs() < 1e-10);
        }
    }
}
#[test]
fn sealed_source_revision_with_deposition_uses_actual_export_baseline() {
    let mut i = input();
    for f in &mut i.winds[0].frames {
        f.u = vec![50.; 4];
    }
    let v = i.dispersion.vertical.as_mut().unwrap();
    v.dry_velocity_m_s = 0.01;
    v.wet_enabled = true;
    for f in &mut i.meteorology[0].frames {
        f.fields.insert("prate".into(), vec![1. / 3600.; 4]);
    }
    i.reference = 108000;
    let mut s = state(&i, 108000);
    assert!(s.puffs.is_empty());
    s.seal_idle();
    assert!(!s.sealed.is_empty());
    i.events[0].mass_kg = 432.;
    assert!(s.reconcile(&i).unwrap());
    s.advance(108000, &i).unwrap();
    let b = s.balance();
    assert!((b["released_kg"].as_f64().unwrap() - 432.).abs() < 1e-8);
    assert!(b["residual_kg"].as_f64().unwrap().abs() < 1e-8);
}
#[test]
fn empty_v3_migration_preserves_sealed_ledger_and_rejects_active_vertical_guess() {
    use std::collections::BTreeMap;
    type OldPuff = (
        String,
        f64,
        f64,
        f64,
        i64,
        Vec<[f64; 3]>,
        f64,
        f64,
        Option<f64>,
        f64,
        f64,
        f64,
    );
    #[derive(serde::Serialize)]
    struct V3 {
        schema_version: u32,
        config: String,
        mock: bool,
        origin: i64,
        time: i64,
        ledger: BTreeMap<String, wildfire_smoke_engine::state::Ledger>,
        puffs: Vec<OldPuff>,
        exported_kg: f64,
        sealed: BTreeMap<String, wildfire_smoke_engine::state::Ledger>,
        base_exported_kg: f64,
        dispersion: (String, f64, f64, f64, f64, f64),
    }
    let mut event = input().events.remove(0);
    event.mass_kg = 10.;
    let mut sealed = BTreeMap::new();
    sealed.insert(
        event.id.clone(),
        wildfire_smoke_engine::state::Ledger {
            event,
            accounted_until: 86400,
            released_kg: 10.,
            unresolved_kg: 0.,
        },
    );
    let mut old = V3 {
        schema_version: 3,
        config: "surface-rk2-v3;sealed-idle-ledger".into(),
        mock: false,
        origin: 86400,
        time: 86400,
        ledger: BTreeMap::new(),
        puffs: vec![],
        exported_kg: 10.,
        sealed,
        base_exported_kg: 10.,
        dispersion: (
            "horizontal_gaussian_puff".into(),
            25.,
            25.,
            1000.,
            1000.,
            4.,
        ),
    };
    let dir = std::env::temp_dir().join(format!("quasi-v3-migration-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("state.bin");
    for active in [false, true] {
        if active {
            old.puffs.push((
                "source".into(),
                1.,
                100.,
                8.,
                0,
                vec![],
                300.,
                300.,
                None,
                288.675,
                1.,
                0.,
            ));
        }
        let bytes = bincode::serialize(&old).unwrap();
        std::fs::write(&path, &bytes).unwrap();
        wildfire_smoke_engine::export::write(&path.with_extension("json"),&serde_json::json!({"schema_version":3,"sha256":wildfire_smoke_engine::export::hash(&bytes)})).unwrap();
        let restored = wildfire_smoke_engine::export::restore(&path);
        if active {
            assert!(restored.is_err());
            assert_eq!(bytes, std::fs::read(&path).unwrap());
        } else {
            let s = restored.unwrap();
            assert_eq!(s.schema_version, 4);
            assert_eq!(s.sealed.len(), 1);
            assert_eq!(s.balance()["exported_kg"], 10.);
            s.verify().unwrap();
        }
    }
    std::fs::remove_dir_all(dir).unwrap();
}
