use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Event {
    pub id: String,
    pub grid_id: String,
    pub start: i64,
    pub mass_kg: f64,
    pub lon: f64,
    pub lat: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Frame {
    pub time: i64,
    pub u: Vec<f64>,
    pub v: Vec<f64>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Wind {
    pub run: String,
    pub latitudes: Vec<f64>,
    pub longitudes: Vec<f64>,
    pub frames: Vec<Frame>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Input {
    pub schema_version: u32,
    pub reference: i64,
    pub mock: bool,
    pub source_state: String,
    pub events: Vec<Event>,
    pub winds: Vec<Wind>,
    pub provenance: serde_json::Value,
    #[serde(default)]
    pub dispersion: crate::dispersion::Dispersion,
    #[serde(default)]
    pub meteorology: Vec<crate::vertical::Meteorology>,
}
impl Input {
    /// Explicit software capacity for wider domains; physics and default KK
    /// capacity stay unchanged. Reject arbitrary/unbounded resource requests.
    pub fn max_active_puffs(&self) -> Result<usize> {
        match self.provenance.pointer("/compute_budget/max_active_puffs") {
            None => Ok(100_000),
            Some(value) => {
                let n = value
                    .as_u64()
                    .ok_or_else(|| anyhow::anyhow!("invalid puff capacity"))?;
                ensure!(
                    (100_000..=150_000).contains(&n),
                    "puff capacity outside bounded range"
                );
                Ok(n as usize)
            }
        }
    }
    pub fn validate(&self) -> Result<()> {
        self.max_active_puffs()?;
        ensure!(self.schema_version == 1, "input schema");
        self.dispersion.validate()?;
        ensure!(!self.winds.is_empty(), "missing meteorology");
        ensure!(
            self.winds.iter().any(|w| !w.frames.is_empty()
                && w.frames[0].time <= self.reference
                && w.frames.last().unwrap().time >= self.reference),
            "NOW outside meteorological coverage"
        );
        let mut ids = std::collections::BTreeSet::new();
        for e in &self.events {
            ensure!(ids.insert(&e.id), "duplicate grid/day/scenario event");
            ensure!(e.mass_kg.is_finite() && e.mass_kg >= 0., "invalid mass");
            ensure!(
                e.lon.is_finite() && e.lat.is_finite() && e.lat.abs() < 85. && e.lon.abs() <= 180.,
                "invalid coordinates"
            );
        }
        for w in &self.winds {
            for a in [&w.latitudes, &w.longitudes] {
                ensure!(
                    a.len() >= 2 && a.iter().all(|x| x.is_finite()),
                    "invalid axes"
                );
                let d = a[1] - a[0];
                ensure!(
                    d > 0. && a.windows(2).all(|p| (p[1] - p[0] - d).abs() < 1e-8),
                    "nonregular axes"
                );
            }
            ensure!(
                w.latitudes[0] > -85. && *w.latitudes.last().unwrap() < 85.,
                "polar domain"
            );
            ensure!(
                !w.frames.is_empty() && w.frames.windows(2).all(|p| p[1].time - p[0].time == 3600),
                "nonhourly frames"
            );
            let n = w.latitudes.len() * w.longitudes.len();
            for f in &w.frames {
                ensure!(f.u.len() == n && f.v.len() == n, "wind dimensions");
                ensure!(
                    f.u.iter()
                        .chain(&f.v)
                        .all(|x| x.is_finite() && x.abs() <= 150.),
                    "invalid wind"
                );
            }
        }
        for m in &self.meteorology {
            m.validate(self)?;
        }
        if self.dispersion.quasi() {
            ensure!(
                !self.meteorology.is_empty(),
                "quasi-3D requires verified dynamic HPBL"
            );
            ensure!(
                crate::vertical::has_coverage(self, self.reference as f64),
                "NOW outside same-run vertical meteorology coverage"
            );
        }
        Ok(())
    }
}
