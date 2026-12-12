use wildfire_smoke_engine::{
    dispersion::{self, Dispersion, Raster},
    export, geo,
    ingest::{Event, Frame, Input, Wind},
    state::State,
};
fn input() -> Input {
    Input {
        schema_version: 1,
        reference: 3600,
        mock: true,
        source_state: "ok".into(),
        events: vec![Event {
            id: "real-test-source".into(),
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
            frames: (0..=73)
                .map(|i| Frame {
                    time: i * 3600,
                    u: vec![0.; 4],
                    v: vec![0.; 4],
                })
                .collect(),
        }],
        provenance: serde_json::json!({}),
        meteorology: vec![],
        dispersion: Dispersion {
            mode: "horizontal_gaussian_puff".into(),
            ..Default::default()
        },
    }
}
#[test]
fn gaussian_kernel_units_and_superposition() {
    let k = dispersion::kernel(1., 0., 0., 1000., 1000.);
    assert!((k * 1e6 - 1. / (2. * std::f64::consts::PI)).abs() < 1e-12);
    assert!(
        (dispersion::kernel(2., 23., 12., 300., 400.)
            - 2. * dispersion::kernel(1., 23., 12., 300., 400.))
        .abs()
            < 1e-15
    );
}
#[test]
fn analytical_normalization_and_rectangular_cutoff() {
    assert!((dispersion::probability(-1e6, 1e6, 17., 1000.) - 1.).abs() < 1e-14);
    assert!((dispersion::retained(3.) - 0.9946076967722628).abs() < 1e-13);
    assert!((dispersion::retained(4.) - 0.9998733190449377).abs() < 1e-13);
}
#[test]
fn sigma_growth_calm_wind_and_partial_release_age() {
    let i = input();
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(3600, &i).unwrap();
    for p in &s.puffs {
        assert_eq!(p.lon, 100.);
        assert_eq!(p.lat, 8.);
        assert!((p.age_sec - (3600 - p.released) as f64).abs() < 1e-9);
        assert!(p.sigma_x_m > p.initial_sigma_m);
        assert_eq!(p.travel_distance_m, 0.);
    }
    assert!((dispersion::sigma(1000. / 12_f64.sqrt(), 25., 86400.) - 2098.4120979).abs() < 1e-5);
}
#[test]
fn exact_cell_mass_conservation_all_resolutions_and_subcell_offset() {
    let mut i = input();
    i.events[0].lon += 0.0031;
    i.events[0].lat += 0.0013;
    for grid in [500., 1000., 2000., 5000.] {
        for cutoff in [3., 4.] {
            i.dispersion.grid_m = grid;
            i.dispersion.cutoff_sigma = cutoff;
            let mut s = State::new(0, true);
            s.reconcile(&i).unwrap();
            s.advance(3600, &i).unwrap();
            let r = Raster::build(&s, &i).unwrap();
            let got = r.diagnostics["integrated_mass_kg"].as_f64().unwrap();
            let mass = s.balance()["airborne_kg"].as_f64().unwrap();
            assert!((got - mass * dispersion::retained(cutoff)).abs() < 1e-9);
        }
    }
}
#[test]
fn every_puff_contributes_beyond_display_limit() {
    let i = input();
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(3600, &i).unwrap();
    let p = s.puffs[0].clone();
    s.puffs = vec![p; 257];
    let r = Raster::build(&s, &i).unwrap();
    assert_eq!(r.diagnostics["puffs_used"], 257);
    assert!(
        (r.diagnostics["integrated_mass_kg"].as_f64().unwrap()
            - s.puffs.iter().map(|p| p.mass_kg).sum::<f64>() * dispersion::retained(4.))
        .abs()
            < 1e-9
    );
}
#[test]
fn reflected_vertical_normalizes_and_is_symmetric_at_ground() {
    for height in [0., 50., 500.] {
        let dz = 0.1;
        let integral = (0..100000)
            .map(|j| dispersion::reflected_vertical((j as f64 + 0.5) * dz, height, 100.) * dz)
            .sum::<f64>();
        assert!((integral - 1.).abs() < 1e-10);
    }
    assert!(dispersion::reflected_vertical(0., 50., 100.) > 0.);
}
#[test]
fn missing_vertical_inputs_never_enable_surface_concentration() {
    let mut d = Dispersion {
        mode: "quasi_3d_gaussian_puff".into(),
        ..Default::default()
    };
    assert!(d.validate().is_err());
    d.mode = "horizontal_gaussian_puff".into();
    d.kx_m2_s = f64::NAN;
    assert!(d.validate().is_err());
}
#[test]
fn regional_equal_area_projection_roundtrip() {
    for (lon, lat) in [(100., 8.), (98., 5.), (108., 14.), (95., 3.)] {
        let (x, y) = geo::project(lon, lat);
        let (a, b) = geo::unproject(x, y);
        assert!((a - lon).abs() < 1e-10 && (b - lat).abs() < 1e-10);
    }
}
#[test]
fn marching_squares_all_16_cases_saddles_and_linear_edges() {
    let mut fixture = vec![];
    for mask in 0..16 {
        let v: Vec<f64> = (0..4)
            .map(|i| if mask & (1 << i) != 0 { 2. } else { 0. })
            .collect();
        let bands = contour::ContourBuilder::new(2, 2, true)
            .contours(&v, &[0.5, 1.5, 3.])
            .unwrap();
        fixture.push(serde_json::json!({"case":mask,"features":bands.iter().map(|b|b.to_geojson()).collect::<Vec<_>>()}));
        for b in bands {
            for p in &b.geometry().0 {
                for ring in std::iter::once(p.exterior()).chain(p.interiors()) {
                    assert!(ring.0.len() >= 4);
                    assert_eq!(ring.0.first(), ring.0.last());
                    assert!(ring.0.iter().all(|c| c.x.is_finite() && c.y.is_finite()));
                }
            }
        }
    }
    if let Ok(path) = std::env::var("KK_CONTOUR_TEST_FIXTURE") {
        let p = std::path::Path::new(&path);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, serde_json::to_vec(&fixture).unwrap()).unwrap();
    }
    let c = contour::ContourBuilder::new(2, 2, true)
        .contours(&[0., 2., 0., 2.], &[1.])
        .unwrap();
    assert!(!c[0].geometry().0.is_empty());
}
#[test]
fn marching_holes_and_disconnected_regions() {
    let mut v = vec![0.; 81];
    for y in 1..8 {
        for x in 1..8 {
            v[y * 9 + x] = 2.;
        }
    }
    v[4 * 9 + 4] = 0.;
    let b = contour::ContourBuilder::new(9, 9, true)
        .contours(&v, &[1.])
        .unwrap();
    assert!(b[0].geometry().0.iter().any(|p| !p.interiors().is_empty()));
    let b = contour::ContourBuilder::new(5, 3, true)
        .contours(
            &[0., 0., 0., 0., 0., 0., 2., 0., 2., 0., 0., 0., 0., 0., 0.],
            &[1.],
        )
        .unwrap();
    assert_eq!(b[0].geometry().0.len(), 2);
}
#[test]
fn nodata_domain_crop_separate_from_cutoff_and_physical_mass() {
    let mut i = input();
    i.events[0].lon = 98.00001;
    i.dispersion.kx_m2_s = 100.;
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(3600, &i).unwrap();
    let r = Raster::build(&s, &i).unwrap();
    assert!(r.values.iter().any(|v| v.is_nan()));
    assert!(r.diagnostics["output_domain_cropped_kg"].as_f64().unwrap() > 0.);
    assert_eq!(s.exported_kg, 0.);
    assert_eq!(s.balance()["deposited_kg"], 0.);
    s.verify().unwrap();
}
#[test]
fn gaussian_checkpoint_restart_idempotent_and_parameter_revision_guard() {
    let mut i = input();
    let mut s = State::new(0, true);
    s.reconcile(&i).unwrap();
    s.advance(3600, &i).unwrap();
    let bytes = bincode::serialize(&s).unwrap();
    let mut restored: State = bincode::deserialize(&bytes).unwrap();
    restored.reconcile(&i).unwrap();
    restored.advance(3600, &i).unwrap();
    assert_eq!(bytes, bincode::serialize(&restored).unwrap());
    i.dispersion.kx_m2_s = 100.;
    assert!(restored.reconcile(&i).is_err());
}
#[test]
fn empty_v2_checkpoint_migration_and_nonempty_refusal() {
    type OldPuff = (String, f64, f64, f64, i64, Vec<[f64; 3]>);
    #[derive(serde::Serialize)]
    struct V2 {
        schema_version: u32,
        config: String,
        mock: bool,
        origin: i64,
        time: i64,
        ledger: std::collections::BTreeMap<String, wildfire_smoke_engine::state::Ledger>,
        puffs: Vec<OldPuff>,
        exported_kg: f64,
        sealed: std::collections::BTreeMap<String, wildfire_smoke_engine::state::Ledger>,
        base_exported_kg: f64,
    }
    let dir = std::env::temp_dir().join(format!("gaussian-migration-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("state.bin");
    let mut old = V2 {
        schema_version: 2,
        config: "surface-rk2-v2;legacy".into(),
        mock: false,
        origin: 0,
        time: 3600,
        ledger: Default::default(),
        puffs: vec![],
        exported_kg: 0.,
        sealed: Default::default(),
        base_exported_kg: 0.,
    };
    for nonempty in [false, true] {
        if nonempty {
            old.puffs
                .push(("source".into(), 1., 100., 8., 0, vec![[100., 8., 0.]]));
        }
        let bytes = bincode::serialize(&old).unwrap();
        std::fs::write(&path, &bytes).unwrap();
        export::write(
            &path.with_extension("json"),
            &serde_json::json!({"schema_version":2,"sha256":export::hash(&bytes)}),
        )
        .unwrap();
        let result = export::restore(&path);
        if nonempty {
            assert!(result.is_err());
            assert_eq!(bytes, std::fs::read(&path).unwrap());
        } else {
            assert_eq!(result.unwrap().schema_version, 4);
        }
    }
    std::fs::remove_dir_all(dir).unwrap();
}
