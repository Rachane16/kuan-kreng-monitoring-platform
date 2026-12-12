use crate::{
    ingest::{Event, Input},
    interpolation::{covers, exits, in_domain},
    CONFIG,
};
use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Ledger {
    pub event: Event,
    pub accounted_until: i64,
    pub released_kg: f64,
    pub unresolved_kg: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Puff {
    pub event_id: String,
    pub mass_kg: f64,
    pub lon: f64,
    pub lat: f64,
    pub released: i64,
    pub path: Vec<[f64; 3]>,
    pub sigma_x_m: f64,
    pub sigma_y_m: f64,
    pub sigma_z_m: Option<f64>,
    pub z_agl_m: f64,
    pub initial_mass_kg: f64,
    pub last_update_time: i64,
    pub initial_sigma_m: f64,
    pub age_sec: f64,
    pub travel_distance_m: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct State {
    pub schema_version: u32,
    pub config: String,
    pub mock: bool,
    pub origin: i64,
    pub time: i64,
    pub ledger: BTreeMap<String, Ledger>,
    pub puffs: Vec<Puff>,
    pub exported_kg: f64,
    pub sealed: BTreeMap<String, Ledger>,
    pub base_exported_kg: f64,
    pub dispersion: crate::dispersion::Dispersion,
    pub removals: BTreeMap<String, [f64; 3]>, // dry, wet, exported by source; retained through sealing
}
impl State {
    pub fn new(time: i64, mock: bool) -> Self {
        Self {
            schema_version: 4,
            config: CONFIG.into(),
            mock,
            origin: time,
            time,
            ledger: BTreeMap::new(),
            puffs: vec![],
            exported_kg: 0.,
            sealed: BTreeMap::new(),
            base_exported_kg: 0.,
            dispersion: Default::default(),
            removals: BTreeMap::new(),
        }
    }
    pub fn entries(&self) -> impl Iterator<Item = &Ledger> {
        self.ledger.values().chain(self.sealed.values())
    }
    pub fn seal_idle(&mut self) {
        // Only seal fully accounted releases after every puff has exited the domain.
        // Stable IDs remain in the ledger; no mass is discarded or emitted again.
        if self.puffs.is_empty()
            && self.ledger.values().all(|l| {
                l.event.start + 86400 <= self.time
                    && (l.released_kg + l.unresolved_kg - l.event.mass_kg).abs()
                        < 1e-7 * l.event.mass_kg.max(1.)
            })
        {
            self.sealed.append(&mut self.ledger);
            self.base_exported_kg = self.exported_kg;
            self.origin = self.time;
        }
    }
    pub fn reconcile(&mut self, input: &Input) -> Result<bool> {
        ensure!(
            self.schema_version == 4 && self.config == CONFIG && self.mock == input.mock,
            "checkpoint incompatible"
        );
        ensure!(input.reference >= self.time, "reference before checkpoint");
        if self.dispersion != input.dispersion {
            ensure!(
                self.puffs.is_empty(),
                "dispersion parameter revision requires explicit historical replay"
            );
            self.dispersion = input.dispersion.clone();
        }
        let revised = input.events.iter().any(|e| {
            self.ledger
                .get(&e.id)
                .or_else(|| self.sealed.get(&e.id))
                .is_some_and(|l| l.event != *e)
        });
        if !revised {
            self.seal_idle();
        }
        // Revised sealed sources can be replayed independently: transport is linear,
        // and all of their old puffs had already left the domain before sealing.
        let changed_sealed: Vec<String> = input
            .events
            .iter()
            .filter(|e| self.sealed.get(&e.id).is_some_and(|l| l.event != **e))
            .map(|e| e.id.clone())
            .collect();
        let candidates: Vec<&Event> = input
            .events
            .iter()
            .filter(|e| !self.sealed.contains_key(&e.id) || changed_sealed.contains(&e.id))
            .collect();
        let start = self
            .ledger
            .values()
            .map(|l| l.event.start)
            .chain(candidates.iter().map(|e| e.start))
            .min()
            .unwrap_or(self.origin)
            .min(self.origin);
        let covered = covers(&input.winds, start, self.time);
        let late = input.events.iter().any(|e| {
            !self.ledger.contains_key(&e.id)
                && !self.sealed.contains_key(&e.id)
                && e.start < self.time
        });
        ensure!(
            !revised || covered,
            "revision requires historical wind replay; keeping last good checkpoint"
        );
        let replayed = revised || late && covered;
        if replayed {
            let mut all: BTreeMap<String, Event> = self
                .ledger
                .iter()
                .map(|(id, l)| (id.clone(), l.event.clone()))
                .collect();
            let mut sealed = self.sealed.clone();
            let mut base = self.base_exported_kg;
            let mut removals = self.removals.clone();
            for id in changed_sealed {
                if let Some(l) = sealed.remove(&id) {
                    base -= removals.remove(&id).map_or(l.released_kg, |r| r[2]);
                }
            }
            ensure!(base >= -1e-7, "invalid sealed mass baseline");
            for e in &input.events {
                if !sealed.contains_key(&e.id) {
                    all.insert(e.id.clone(), e.clone());
                }
            }
            *self = Self::new(start, self.mock);
            self.dispersion = input.dispersion.clone();
            removals.retain(|id, _| sealed.contains_key(id));
            self.removals = removals;
            self.sealed = sealed;
            self.base_exported_kg = base.max(0.);
            self.exported_kg = base.max(0.);
            for e in all.values() {
                self.add(e);
            }
        }
        for e in &input.events {
            if !self.ledger.contains_key(&e.id) && !self.sealed.contains_key(&e.id) {
                self.add(e);
            }
        }
        Ok(replayed)
    }
    fn add(&mut self, e: &Event) {
        let missed = (self.time - e.start).clamp(0, 86400) as f64 / 86400. * e.mass_kg;
        self.ledger.insert(
            e.id.clone(),
            Ledger {
                event: e.clone(),
                accounted_until: self.time.max(e.start),
                released_kg: 0.,
                unresolved_kg: missed,
            },
        );
    }
    pub fn advance(&mut self, target: i64, input: &Input) -> Result<()> {
        ensure!(target >= self.time, "backward integration");
        while self.time < target {
            let end = (self.time + i64::from(self.dispersion.integration_dt_seconds))
                .min(target)
                .min((self.time / 600 + 1) * 600);
            let dt = (end - self.time) as f64;
            if self.dispersion.quasi() {
                ensure!(
                    crate::vertical::has_coverage(input, self.time as f64)
                        && crate::vertical::has_coverage(input, end as f64),
                    "missing same-run vertical meteorological coverage; checkpoint retained"
                );
            }
            let mut keep = Vec::with_capacity(self.puffs.len());
            for mut p in self.puffs.drain(..) {
                if let Some((x, y)) =
                    crate::vertical::step(input, p.lon, p.lat, self.time as f64, dt, p.z_agl_m)
                {
                    let (a, b) = crate::geo::project(p.lon, p.lat);
                    let (c, d) = crate::geo::project(x, y);
                    p.travel_distance_m += (c - a).hypot(d - b);
                    if let Some(v) = &self.dispersion.vertical {
                        let old_sigma = p
                            .sigma_z_m
                            .ok_or_else(|| anyhow::anyhow!("missing vertical puff state"))?;
                        let mid_sigma =
                            crate::vertical::variance_step(old_sigma, v.kz_m2_s, dt / 2.);
                        let blh = crate::vertical::sample(
                            input,
                            "hpbl",
                            p.lon,
                            p.lat,
                            self.time as f64 + dt / 2.,
                        )
                        .ok_or_else(|| {
                            anyhow::anyhow!("missing same-run HPBL during integration")
                        })?;
                        ensure!(blh > 0., "invalid dynamic HPBL");
                        let rain = if v.wet_enabled {
                            crate::vertical::sample(
                                input,
                                "prate",
                                p.lon,
                                p.lat,
                                self.time as f64 + dt / 2.,
                            )
                        } else {
                            None
                        };
                        let (kd, kw) =
                            crate::vertical::removal_rates(v, p.z_agl_m, mid_sigma, rain)?;
                        let (mass, dry, wet) = crate::vertical::remove(p.mass_kg, kd, kw, dt);
                        p.mass_kg = mass;
                        p.sigma_z_m =
                            Some(crate::vertical::variance_step(old_sigma, v.kz_m2_s, dt));
                        let r = self.removals.entry(p.event_id.clone()).or_default();
                        r[0] += dry;
                        r[1] += wet;
                    }
                    p.last_update_time = end;
                    p.age_sec += dt;
                    p.sigma_x_m = crate::dispersion::sigma(
                        p.initial_sigma_m,
                        self.dispersion.kx_m2_s,
                        p.age_sec,
                    );
                    p.sigma_y_m = crate::dispersion::sigma(
                        p.initial_sigma_m,
                        self.dispersion.ky_m2_s,
                        p.age_sec,
                    );
                    p.lon = x;
                    p.lat = y;
                    if in_domain(&input.winds, x, y) {
                        if end % 3600 == 0 {
                            p.path.push([x, y, end as f64]);
                            if p.path.len() > 100 {
                                p.path.remove(1);
                            }
                        }
                        keep.push(p);
                    } else {
                        self.exported_kg += p.mass_kg;
                        self.removals.entry(p.event_id.clone()).or_default()[2] += p.mass_kg;
                    }
                } else if !in_domain(&input.winds, p.lon, p.lat)
                    || exits(&input.winds, p.lon, p.lat, self.time as f64, dt)
                {
                    self.exported_kg += p.mass_kg;
                    self.removals.entry(p.event_id.clone()).or_default()[2] += p.mass_kg;
                } else {
                    anyhow::bail!(
                        "missing meteorology at integration time {}; checkpoint not committed",
                        self.time
                    );
                }
            }
            self.puffs = keep;
            if end % 600 == 0 || end == target {
                for (id, l) in &mut self.ledger {
                    let a = l.accounted_until.max(l.event.start);
                    let b = end.min(l.event.start + 86400);
                    if b > a {
                        let mass = (b - a) as f64 / 86400. * l.event.mass_kg;
                        // Mid-interval release, advected to interval end with RK2.
                        let t = (a + b) as f64 / 2.;
                        if let Some((lon, lat)) = crate::vertical::step(
                            input,
                            l.event.lon,
                            l.event.lat,
                            t,
                            end as f64 - t,
                            self.dispersion
                                .vertical
                                .as_ref()
                                .map_or(0., |v| v.injection_height_agl_m),
                        ) {
                            l.released_kg += mass;
                            if in_domain(&input.winds, lon, lat) {
                                let height = self
                                    .dispersion
                                    .vertical
                                    .as_ref()
                                    .map_or(0., |v| v.injection_height_agl_m);
                                let mut live_mass = mass;
                                let mut sigma_z = None;
                                if let Some(v) = &self.dispersion.vertical {
                                    let duration = end as f64 - t;
                                    let blh = crate::vertical::sample(
                                        input,
                                        "hpbl",
                                        l.event.lon,
                                        l.event.lat,
                                        t,
                                    )
                                    .ok_or_else(|| anyhow::anyhow!("missing HPBL at release"))?;
                                    ensure!(blh > 0., "invalid release HPBL");
                                    let rain = if v.wet_enabled {
                                        crate::vertical::sample(
                                            input,
                                            "prate",
                                            l.event.lon,
                                            l.event.lat,
                                            t,
                                        )
                                    } else {
                                        None
                                    };
                                    let mid_sigma = crate::vertical::variance_step(
                                        v.initial_sigma_z_m,
                                        v.kz_m2_s,
                                        duration / 2.,
                                    );
                                    let (kd, kw) =
                                        crate::vertical::removal_rates(v, height, mid_sigma, rain)?;
                                    let (remaining, dry, wet) =
                                        crate::vertical::remove(mass, kd, kw, duration);
                                    live_mass = remaining;
                                    let r = self.removals.entry(id.clone()).or_default();
                                    r[0] += dry;
                                    r[1] += wet;
                                    sigma_z = Some(crate::vertical::variance_step(
                                        v.initial_sigma_z_m,
                                        v.kz_m2_s,
                                        duration,
                                    ));
                                }
                                self.puffs.push(Puff {
                                    event_id: id.clone(),
                                    mass_kg: live_mass,
                                    initial_mass_kg: mass,
                                    z_agl_m: height,
                                    last_update_time: end,
                                    lon,
                                    lat,
                                    released: t as i64,
                                    path: vec![
                                        [l.event.lon, l.event.lat, t],
                                        [lon, lat, end as f64],
                                    ],
                                    sigma_x_m: crate::dispersion::sigma(
                                        self.dispersion.initial_sigma(),
                                        self.dispersion.kx_m2_s,
                                        end as f64 - t,
                                    ),
                                    sigma_y_m: crate::dispersion::sigma(
                                        self.dispersion.initial_sigma(),
                                        self.dispersion.ky_m2_s,
                                        end as f64 - t,
                                    ),
                                    sigma_z_m: sigma_z,
                                    initial_sigma_m: self.dispersion.initial_sigma(),
                                    age_sec: end as f64 - t,
                                    travel_distance_m: {
                                        let (a, b) = crate::geo::project(l.event.lon, l.event.lat);
                                        let (c, d) = crate::geo::project(lon, lat);
                                        (c - a).hypot(d - b)
                                    },
                                });
                            } else {
                                self.exported_kg += mass;
                                self.removals.entry(id.clone()).or_default()[2] += mass;
                            }
                        } else if exits(&input.winds, l.event.lon, l.event.lat, t, end as f64 - t) {
                            l.released_kg += mass;
                            self.exported_kg += mass;
                            self.removals.entry(id.clone()).or_default()[2] += mass;
                        } else {
                            l.unresolved_kg += mass;
                        }
                        l.accounted_until = b;
                    }
                }
            }
            ensure!(
                self.puffs.len() <= input.max_active_puffs()?,
                "puff compute budget exceeded; retaining last good run"
            );
            self.time = end;
        }
        self.verify()
    }
    pub fn balance(&self) -> serde_json::Value {
        let released: f64 = self.entries().map(|l| l.released_kg).sum();
        let airborne: f64 = self.puffs.iter().map(|p| p.mass_kg).sum();
        let unresolved: f64 = self.entries().map(|l| l.unresolved_kg).sum();
        let total: f64 = self.entries().map(|l| l.event.mass_kg).sum();
        let dry: f64 = self.removals.values().map(|r| r[0]).sum();
        let wet: f64 = self.removals.values().map(|r| r[1]).sum();
        serde_json::json!({"scenario_mass_kg":total,"released_kg":released,"airborne_kg":airborne,"exported_kg":self.exported_kg,"deposited_kg":dry+wet,"dry_deposited_kg":dry,"wet_removed_kg":wet,"pruned_kg":0.,"unresolved_kg":unresolved,"pending_kg":(total-released-unresolved).max(0.),"residual_kg":released-airborne-self.exported_kg-dry-wet})
    }
    pub fn verify(&self) -> Result<()> {
        let b = self.balance();
        let r = b["residual_kg"].as_f64().unwrap();
        let released = b["released_kg"].as_f64().unwrap();
        ensure!(
            r.is_finite() && r.abs() < 1e-7 * released.max(1.),
            "mass imbalance"
        );
        ensure!(
            self.puffs.iter().all(|p| p.mass_kg.is_finite()
                && p.mass_kg > 0.
                && p.lon.is_finite()
                && p.lat.is_finite()),
            "invalid puff"
        );
        self.dispersion.validate()?;
        ensure!(
            self.puffs.iter().all(|p| p.sigma_x_m.is_finite()
                && p.sigma_x_m > 0.
                && p.sigma_y_m.is_finite()
                && p.sigma_y_m > 0.
                && if let Some(v) = &self.dispersion.vertical {
                    p.sigma_z_m.is_some_and(|z| {
                        z.is_finite()
                            && z > 0.
                            && (z - crate::dispersion::sigma(
                                v.initial_sigma_z_m,
                                v.kz_m2_s,
                                p.age_sec,
                            ))
                            .abs()
                                < 1e-6
                    }) && p.z_agl_m == v.injection_height_agl_m
                        && p.initial_mass_kg >= p.mass_kg
                        && p.last_update_time == self.time
                } else {
                    p.sigma_z_m.is_none()
                }
                && p.initial_sigma_m > 0.
                && p.age_sec >= 0.
                && p.travel_distance_m.is_finite()
                && p.travel_distance_m >= 0.
                && (p.sigma_x_m
                    - crate::dispersion::sigma(
                        p.initial_sigma_m,
                        self.dispersion.kx_m2_s,
                        p.age_sec
                    ))
                .abs()
                    < 1e-7
                && (p.sigma_y_m
                    - crate::dispersion::sigma(
                        p.initial_sigma_m,
                        self.dispersion.ky_m2_s,
                        p.age_sec
                    ))
                .abs()
                    < 1e-7),
            "invalid Gaussian puff state"
        );
        Ok(())
    }
}
