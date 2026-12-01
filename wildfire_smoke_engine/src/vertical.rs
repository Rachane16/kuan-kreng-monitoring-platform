//! Explicit experimental quasi-3D scenarios; no resolved vertical advection.
use crate::{dispersion::reflected_vertical, ingest::Input, interpolation};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const SURFACE_THRESHOLDS: [f64; 6] = [1., 5., 15., 25., 37.5, 75.];
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Vertical {
    pub scenario_id: String,
    pub declaration: String,
    pub transport: String,
    pub injection_height_agl_m: f64,
    pub initial_sigma_z_m: f64,
    pub kz_m2_s: f64,
    pub receptor_height_agl_m: f64,
    pub boundary: String,
    pub dry_velocity_m_s: f64,
    pub wet_enabled: bool,
}
impl Vertical {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            !self.scenario_id.is_empty()
                && self.declaration == "experimental_sensitivity_not_calibrated",
            "vertical scenario must be explicitly declared experimental"
        );
        ensure!(
            ["surface_wind_transport", "multilevel_horizontal_transport"]
                .contains(&self.transport.as_str()),
            "unsupported transport"
        );
        ensure!(self.boundary == "ground_reflection", "dynamic mixing lid/well-mixed publication gated: no validated entrainment transition policy");
        ensure!(
            self.injection_height_agl_m.is_finite()
                && (0. ..=2000.).contains(&self.injection_height_agl_m),
            "invalid injection height"
        );
        ensure!(
            self.initial_sigma_z_m.is_finite() && (1. ..=500.).contains(&self.initial_sigma_z_m),
            "invalid initial sigma z"
        );
        ensure!(
            self.kz_m2_s.is_finite() && (0. ..=100.).contains(&self.kz_m2_s),
            "invalid vertical diffusivity"
        );
        ensure!(
            self.receptor_height_agl_m.is_finite()
                && (0. ..=100.).contains(&self.receptor_height_agl_m),
            "invalid receptor height"
        );
        ensure!(
            self.dry_velocity_m_s.is_finite() && (0. ..=0.1).contains(&self.dry_velocity_m_s),
            "invalid dry deposition velocity"
        );
        Ok(())
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MetFrame {
    pub time: i64,
    pub fields: BTreeMap<String, Vec<f64>>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Meteorology {
    pub run: String,
    pub latitudes: Vec<f64>,
    pub longitudes: Vec<f64>,
    pub frames: Vec<MetFrame>,
}
impl Meteorology {
    pub fn validate(&self, input: &Input) -> Result<()> {
        let wind = input
            .winds
            .iter()
            .find(|w| w.run == self.run)
            .context("vertical fields have no matching wind model run")?;
        ensure!(
            self.latitudes == wind.latitudes && self.longitudes == wind.longitudes,
            "vertical/wind grid mismatch"
        );
        ensure!(
            !self.frames.is_empty()
                && self
                    .frames
                    .windows(2)
                    .all(|p| p[1].time - p[0].time == 3600),
            "vertical fields must be consecutive hourly records"
        );
        let n = self.latitudes.len() * self.longitudes.len();
        for f in &self.frames {
            ensure!(f.fields.contains_key("hpbl"), "missing dynamic HPBL");
            for (name, values) in &f.fields {
                ensure!(
                    values.len() == n && values.iter().all(|x| x.is_finite()),
                    "invalid vertical field dimensions/value"
                );
                let valid = match name.as_str() {
                    "hpbl" => values.iter().all(|x| *x > 0. && *x <= 10000.),
                    "pres_surface" => values.iter().all(|x| *x > 10000. && *x <= 115000.),
                    "prate" => values.iter().all(|x| *x >= 0. && *x <= 0.2),
                    "u100" | "v100" | "u925" | "v925" | "u850" | "v850" => {
                        values.iter().all(|x| x.abs() <= 150.)
                    }
                    _ => true,
                };
                ensure!(valid, "invalid meteorological range for {name}");
            }
        }
        Ok(())
    }
}
pub fn sample(input: &Input, name: &str, lon: f64, lat: f64, time: f64) -> Option<f64> {
    // Select the same run used by U/V; do not combine endpoints across runs.
    for w in input.winds.iter().rev() {
        if time < w.frames.first()?.time as f64 || time > w.frames.last()?.time as f64 {
            continue;
        }
        if lon < w.longitudes[0]
            || lon > *w.longitudes.last()?
            || lat < w.latitudes[0]
            || lat > *w.latitudes.last()?
        {
            continue;
        }
        let m = input.meteorology.iter().find(|m| m.run == w.run)?;
        let spatial = |f: &MetFrame| {
            interpolation::scalar(&m.longitudes, &m.latitudes, f.fields.get(name)?, lon, lat)
        };
        if let Some(f) = m
            .frames
            .iter()
            .find(|f| (f.time as f64 - time).abs() < 1e-7)
        {
            return spatial(f);
        }
        if let Some(p) = m
            .frames
            .windows(2)
            .find(|p| (p[0].time as f64) < time && time < (p[1].time as f64))
        {
            let a = spatial(&p[0])?;
            let b = spatial(&p[1])?;
            if name == "prate" {
                return Some(a);
            } // instant rate: left-held over interval, never interpolate accumulated rain
            let t = (time - p[0].time as f64) / 3600.;
            return Some(a + (b - a) * t);
        }
        return None;
    }
    None
}
pub fn has_coverage(input: &Input, time: f64) -> bool {
    let Some(w) =
        input.winds.iter().rev().find(|w| {
            time >= w.frames[0].time as f64 && time <= w.frames.last().unwrap().time as f64
        })
    else {
        return false;
    };
    input
        .meteorology
        .iter()
        .find(|m| m.run == w.run)
        .is_some_and(|m| {
            time >= m.frames[0].time as f64 && time <= m.frames.last().unwrap().time as f64
        })
}
pub fn wind(input: &Input, lon: f64, lat: f64, time: f64, height: f64) -> Option<(f64, f64)> {
    let base = interpolation::sample(&input.winds, lon, lat, time)?;
    let config = input.dispersion.vertical.as_ref()?;
    if config.transport == "surface_wind_transport" {
        return Some(base);
    }
    let mut levels = vec![
        (10., base.0, base.1),
        (
            100.,
            sample(input, "u100", lon, lat, time)?,
            sample(input, "v100", lon, lat, time)?,
        ),
    ];
    let terrain = sample(input, "hgt_surface", lon, lat, time)?;
    let pressure = sample(input, "pres_surface", lon, lat, time)?;
    for (hpa, u, v, z) in [
        (925., "u925", "v925", "hgt925"),
        (850., "u850", "v850", "hgt850"),
    ] {
        if hpa * 100. > pressure {
            continue;
        } // pressure surface is below terrain
        let agl = sample(input, z, lon, lat, time)? - terrain;
        if agl <= levels.last()?.0 || !agl.is_finite() {
            continue;
        }
        levels.push((
            agl,
            sample(input, u, lon, lat, time)?,
            sample(input, v, lon, lat, time)?,
        ));
    }
    if height <= 10. {
        return Some(base);
    } // explicit bounded surface clamp, disclosed in metadata
    let pair = levels
        .windows(2)
        .find(|p| p[0].0 <= height && height <= p[1].0)?;
    let a = (height - pair[0].0) / (pair[1].0 - pair[0].0);
    Some((
        pair[0].1 + (pair[1].1 - pair[0].1) * a,
        pair[0].2 + (pair[1].2 - pair[0].2) * a,
    ))
}
pub fn step(
    input: &Input,
    lon: f64,
    lat: f64,
    time: f64,
    dt: f64,
    height: f64,
) -> Option<(f64, f64)> {
    if !input.dispersion.quasi() {
        return interpolation::step(&input.winds, lon, lat, time, dt);
    }
    let (u, v) = wind(input, lon, lat, time, height)?;
    let (dx, dy) = crate::geo::velocity(lon, lat, u, v);
    let (mx, my) = (lon + dx * dt / 2., lat + dy * dt / 2.);
    let (u, v) = wind(input, mx, my, time + dt / 2., height)?;
    let (dx, dy) = crate::geo::velocity(mx, my, u, v);
    Some((lon + dx * dt, lat + dy * dt))
}
pub fn variance_step(sigma: f64, kz: f64, dt: f64) -> f64 {
    (sigma * sigma + 2. * kz * dt).sqrt()
}
pub fn tail_above_blh(height: f64, sigma: f64, blh: f64) -> f64 {
    (1. - 0.5
        * (libm::erf((blh - height) / (sigma * std::f64::consts::SQRT_2))
            + libm::erf((blh + height) / (sigma * std::f64::consts::SQRT_2))))
    .clamp(0., 1.)
}
pub fn remove(mass: f64, kd: f64, kw: f64, dt: f64) -> (f64, f64, f64) {
    let rate = kd + kw;
    if rate == 0. {
        return (mass, 0., 0.);
    }
    let lost = mass * (-(-rate * dt).exp_m1());
    (mass - lost, lost * kd / rate, lost * kw / rate)
}
pub fn removal_rates(
    v: &Vertical,
    height: f64,
    sigma: f64,
    rain_kg_m2_s: Option<f64>,
) -> Result<(f64, f64)> {
    let kd = v.dry_velocity_m_s * reflected_vertical(0., height, sigma);
    let kw = if v.wet_enabled {
        let rain = rain_kg_m2_s
            .context("wet removal requires verified instantaneous PRATE; missing is not zero")?;
        ensure!(rain.is_finite() && rain >= 0., "invalid rain");
        8e-5 * (rain * 3600.).powf(0.79)
    } else {
        0.
    };
    Ok((kd, kw))
}
/// Verified constant-lid numerical building block only; dynamic lid publication remains gated.
pub fn constant_lid_density(z: f64, height: f64, sigma: f64, lid: f64) -> Result<f64> {
    ensure!(
        lid > 0. && sigma > 0. && height >= 0. && height <= lid && z >= 0. && z <= lid,
        "invalid constant-lid geometry"
    );
    let pi = std::f64::consts::PI;
    if sigma / lid > 0.2 {
        let mut sum = 1.;
        for n in 1..10000 {
            let a = n as f64 * pi / lid;
            let attenuation = (-0.5 * (a * sigma).powi(2)).exp();
            sum += 2. * (a * z).cos() * (a * height).cos() * attenuation;
            if attenuation < 1e-14 {
                return Ok((sum / lid).max(0.));
            }
        }
    } else {
        let radius = (8. * sigma / (2. * lid)).ceil() as i32 + 2;
        let sum = (-radius..=radius)
            .map(|n| reflected_vertical(z + 2. * n as f64 * lid, height, sigma))
            .sum::<f64>();
        return Ok(sum);
    }
    anyhow::bail!("constant lid series did not converge")
}
