//! Experimental constant-diffusivity Gaussian scenario, not calibrated meteorology.
//! Raster values are exact Gaussian cell-area averages, never representative paths.
use crate::{geo, ingest::Input, state::State};
use anyhow::{ensure, Result};
use ndarray::{parallel::prelude::*, Array2, Axis};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::f64::consts::{PI, SQRT_2};

pub const THRESHOLDS: [f64; 6] = [0.01, 0.1, 1., 10., 100., 1000.];
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(default, deny_unknown_fields)]
pub struct Dispersion {
    pub mode: String,
    pub kx_m2_s: f64,
    pub ky_m2_s: f64,
    pub source_width_m: f64,
    pub grid_m: f64,
    pub cutoff_sigma: f64,
    pub integration_dt_seconds: u32,
    pub vertical: Option<crate::vertical::Vertical>,
}
impl Default for Dispersion {
    fn default() -> Self {
        Self {
            mode: "trajectory_only".into(),
            kx_m2_s: 25.,
            ky_m2_s: 25.,
            source_width_m: 1000.,
            grid_m: 1000.,
            cutoff_sigma: 4.,
            integration_dt_seconds: 300,
            vertical: None,
        }
    }
}
impl Dispersion {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            [
                "trajectory_only",
                "horizontal_gaussian_puff",
                "quasi_3d_gaussian_puff"
            ]
            .contains(&self.mode.as_str()),
            "unknown scientific mode"
        );
        if self.quasi() {
            self.vertical
                .as_ref()
                .ok_or_else(|| {
                    anyhow::anyhow!("quasi-3D requires explicit vertical configuration")
                })?
                .validate()?;
        } else {
            ensure!(
                self.vertical.is_none(),
                "vertical configuration cannot be mixed into a horizontal scenario"
            );
        }
        ensure!(
            [self.kx_m2_s, self.ky_m2_s]
                .iter()
                .all(|k| k.is_finite() && *k >= 0. && *k <= 10000.),
            "invalid diffusivity m2/s"
        );
        ensure!(
            self.source_width_m.is_finite() && (100. ..=10000.).contains(&self.source_width_m),
            "invalid source width"
        );
        ensure!(
            [500., 1000., 2000., 5000.].contains(&self.grid_m)
                && [3., 4.].contains(&self.cutoff_sigma),
            "invalid grid or cutoff"
        );
        ensure!(
            [60, 150, 300].contains(&self.integration_dt_seconds),
            "unsupported integration step; must divide release/output intervals"
        );
        Ok(())
    }
    pub fn initial_sigma(&self) -> f64 {
        self.source_width_m / 12_f64.sqrt()
    }
    pub fn enabled(&self) -> bool {
        self.mode == "horizontal_gaussian_puff" || self.quasi()
    }
    pub fn quasi(&self) -> bool {
        self.mode == "quasi_3d_gaussian_puff"
    }
}
pub fn sigma(initial: f64, k: f64, age: f64) -> f64 {
    (initial * initial + 2. * k * age).sqrt()
}
pub fn kernel(mass: f64, dx: f64, dy: f64, sx: f64, sy: f64) -> f64 {
    mass / (2. * PI * sx * sy) * (-0.5 * ((dx / sx).powi(2) + (dy / sy).powi(2))).exp()
}
pub fn probability(a: f64, b: f64, center: f64, sigma: f64) -> f64 {
    0.5 * (libm::erf((b - center) / (sigma * SQRT_2)) - libm::erf((a - center) / (sigma * SQRT_2)))
}
pub fn retained(cutoff: f64) -> f64 {
    libm::erf(cutoff / SQRT_2).powi(2)
}
// Tested building block only. Production quasi-3D remains closed, no assumed BLH.
pub fn reflected_vertical(z: f64, height: f64, sz: f64) -> f64 {
    ((-0.5 * ((z - height) / sz).powi(2)).exp() + (-0.5 * ((z + height) / sz).powi(2)).exp())
        / (SQRT_2 * PI.sqrt() * sz)
}

#[derive(Clone, Debug)]
pub struct Raster {
    pub values: Array2<f64>, // kg/km2; row-major, south to north, cell centers
    pub x0: f64,
    pub y0: f64,
    pub spacing: f64,
    pub diagnostics: Value,
}
struct Prepared {
    x0: usize,
    y0: usize,
    wx: Vec<f64>,
    wy: Vec<f64>,
    mass: f64,
}
impl Raster {
    pub fn build_surface(s: &State, input: &Input) -> Result<Self> {
        let v = s
            .dispersion
            .vertical
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("missing vertical scenario"))?;
        let mut weighted = s.clone();
        let mut blhs = vec![];
        let mut above_mass = 0.;
        for (p, original) in weighted.puffs.iter_mut().zip(&s.puffs) {
            let sz = p
                .sigma_z_m
                .ok_or_else(|| anyhow::anyhow!("missing sigma z"))?;
            let blh = crate::vertical::sample(input, "hpbl", p.lon, p.lat, s.time as f64)
                .ok_or_else(|| anyhow::anyhow!("missing same-run HPBL at puff"))?;
            blhs.push(blh);
            above_mass += original.mass_kg * crate::vertical::tail_above_blh(p.z_agl_m, sz, blh);
            p.mass_kg *= 1000. * reflected_vertical(v.receptor_height_agl_m, p.z_agl_m, sz);
        }
        let mut r = Self::build(&weighted, input)?;
        let d = &r.diagnostics;
        r.diagnostics = json!({"puffs_used":s.puffs.len(),"shape":d["shape"],"grid_resolution_m":r.spacing,"requested_grid_resolution_m":s.dispersion.grid_m,"meteorological_bounds":d["meteorological_bounds"],"maximum_ugm3":d["maximum_kg_km2"],"surface_integral_ug_m3_km2":d["integrated_mass_kg"],"cutoff_surface_integral_ug_m3_km2":d["gaussian_truncation_kg"],"crop_surface_integral_ug_m3_km2":d["output_domain_cropped_kg"],"receptor_height_agl_m":v.receptor_height_agl_m,"cell_value":"horizontal exact Gaussian cell-area mean times per-puff vertical density at 2m; vertical density spatially uniform within each puff","hpbl_min_m":blhs.iter().copied().reduce(f64::min),"hpbl_max_m":blhs.iter().copied().reduce(f64::max),"mass_above_hpbl_kg":above_mass,"blh_treatment":"dynamic HPBL sampled at puff centers; ground-only Gaussian not confined to BLH; no entrainment/detrainment","averaging_period":"instantaneous"});
        r.diagnostics["threshold_area_km2"] = json!(crate::vertical::SURFACE_THRESHOLDS
            .iter()
            .map(|t| r
                .values
                .iter()
                .filter(|x| x.is_finite() && **x >= *t)
                .count() as f64
                * r.spacing
                * r.spacing
                / 1e6)
            .collect::<Vec<_>>());
        Ok(r)
    }
    pub fn build(s: &State, input: &Input) -> Result<Self> {
        let d = &s.dispersion;
        d.validate()?;
        let wind = input
            .winds
            .iter()
            .find(|w| w.frames[0].time <= s.time && w.frames.last().unwrap().time >= s.time)
            .ok_or_else(|| anyhow::anyhow!("missing raster wind domain"))?;
        let bounds = [
            wind.longitudes[0],
            wind.latitudes[0],
            *wind.longitudes.last().unwrap(),
            *wind.latitudes.last().unwrap(),
        ];
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        let mut projected = Vec::with_capacity(s.puffs.len());
        for p in &s.puffs {
            let (x, y) = geo::project(p.lon, p.lat);
            for (i, c, v) in [(0, x, p.sigma_x_m), (1, y, p.sigma_y_m)] {
                lo[i] = lo[i].min(c - d.cutoff_sigma * v);
                hi[i] = hi[i].max(c + d.cutoff_sigma * v);
            }
            projected.push((x, y, p));
        }
        // Empty frames still carry an honest zero raster, not invented smoke.
        if projected.is_empty() {
            lo = [0., 0.];
            hi = [d.grid_m, d.grid_m];
        }
        let mut spacing = d.grid_m;
        if (hi[0] - lo[0]) * (hi[1] - lo[1]) / (spacing * spacing) > 1_000_000. && spacing < 2000. {
            spacing = 2000.;
        }
        let x0 = (lo[0] / spacing).floor() * spacing - spacing;
        let y0 = (lo[1] / spacing).floor() * spacing - spacing;
        let nx = ((hi[0] - x0) / spacing).ceil() as usize + 2;
        let ny = ((hi[1] - y0) / spacing).ceil() as usize + 2;
        ensure!(
            nx * ny <= 1_500_000,
            "raster grid budget exceeded; keep last verified snapshot"
        );
        let mut prepared = Vec::with_capacity(projected.len());
        for (x, y, p) in projected {
            let a = ((x - d.cutoff_sigma * p.sigma_x_m - x0) / spacing)
                .floor()
                .max(0.) as usize;
            let b = ((x + d.cutoff_sigma * p.sigma_x_m - x0) / spacing)
                .ceil()
                .min(nx as f64) as usize;
            let c = ((y - d.cutoff_sigma * p.sigma_y_m - y0) / spacing)
                .floor()
                .max(0.) as usize;
            let e = ((y + d.cutoff_sigma * p.sigma_y_m - y0) / spacing)
                .ceil()
                .min(ny as f64) as usize;
            let weights = |first: usize, last: usize, origin: f64, center: f64, sd: f64| {
                (first..last)
                    .map(|i| {
                        probability(
                            (origin + i as f64 * spacing).max(center - d.cutoff_sigma * sd),
                            (origin + (i + 1) as f64 * spacing).min(center + d.cutoff_sigma * sd),
                            center,
                            sd,
                        )
                        .max(0.)
                    })
                    .collect()
            };
            prepared.push(Prepared {
                x0: a,
                y0: c,
                wx: weights(a, b, x0, x, p.sigma_x_m),
                wy: weights(c, e, y0, y, p.sigma_y_m),
                mass: p.mass_kg,
            });
        }
        let mut values = Array2::<f64>::zeros((ny, nx));
        values
            .axis_iter_mut(Axis(0))
            .into_par_iter()
            .enumerate()
            .for_each(|(iy, mut row)| {
                for p in &prepared {
                    if iy < p.y0 || iy >= p.y0 + p.wy.len() {
                        continue;
                    }
                    let scale = p.mass * p.wy[iy - p.y0] * 1e6 / (spacing * spacing);
                    for (j, w) in p.wx.iter().enumerate() {
                        row[p.x0 + j] += scale * w;
                    }
                }
                // NoData outside the meteorological domain is never extrapolated.
                for (ix, v) in row.iter_mut().enumerate() {
                    let (lon, lat) = geo::unproject(
                        x0 + (ix as f64 + 0.5) * spacing,
                        y0 + (iy as f64 + 0.5) * spacing,
                    );
                    if lon < bounds[0] || lon > bounds[2] || lat < bounds[1] || lat > bounds[3] {
                        *v = f64::NAN;
                    }
                }
            });
        let airborne: f64 = s.puffs.iter().map(|p| p.mass_kg).sum();
        let integrated =
            values.iter().filter(|v| v.is_finite()).sum::<f64>() * spacing * spacing / 1e6;
        let kept = airborne * retained(d.cutoff_sigma);
        ensure!(
            integrated.is_finite() && integrated <= kept + 1e-7 * airborne.max(1.),
            "Gaussian raster mass exceeds accounted puff mass"
        );
        let maximum = values
            .iter()
            .filter(|v| v.is_finite())
            .fold(0_f64, |a, v| a.max(*v));
        let released = s.balance()["released_kg"].as_f64().unwrap();
        let diagnostics = json!({"puffs_used":s.puffs.len(),"grid_resolution_m":spacing,"requested_grid_resolution_m":d.grid_m,"shape":[ny,nx],"integrated_mass_kg":integrated,"airborne_mass_kg":airborne,"gaussian_truncation_kg":airborne-kept,"gaussian_retained_fraction":retained(d.cutoff_sigma),"output_domain_cropped_kg":(kept-integrated).max(0.),"raster_accounting_residual_kg":airborne-integrated-(airborne-kept)-(kept-integrated),"maximum_kg_km2":maximum,"exported_fraction":if released>0.{s.exported_kg/released}else{0.},"meteorological_bounds":bounds,"output_domain_truncated":kept-integrated>1e-5 || s.exported_kg>0.,"cutoff_sigma":d.cutoff_sigma,"cell_value":"exact Gaussian cell-area mean; not point concentration","projection":"spherical LAEA centered 100E 8N; R=6371008.8m; regional planar diffusion approximation","nodata":"null outside wind domain; excluded from mass integral"});
        let mut diagnostics = diagnostics;
        diagnostics["below_display_threshold_mass_kg"] = json!(
            values
                .iter()
                .filter(|v| v.is_finite() && **v < THRESHOLDS[0])
                .sum::<f64>()
                * spacing
                * spacing
                / 1e6
        );
        diagnostics["threshold_area_km2"] = json!(THRESHOLDS
            .iter()
            .map(|threshold| values
                .iter()
                .filter(|v| v.is_finite() && **v >= *threshold)
                .count() as f64
                * spacing
                * spacing
                / 1e6)
            .collect::<Vec<_>>());
        Ok(Self {
            values,
            x0,
            y0,
            spacing,
            diagnostics,
        })
    }
    pub fn json(&self) -> Value {
        json!({"schema_version":1,"quantity":"vertically_integrated_pm25_mass_loading","unit":"kg/km2","shape":self.values.shape(),"origin_cell_corner_m":[self.x0,self.y0],"grid_resolution_m":self.spacing,"values":self.values.iter().map(|v|if v.is_finite(){Some(*v)}else{None}).collect::<Vec<_>>(),"diagnostics":self.diagnostics})
    }
    pub fn surface_json(&self) -> Value {
        let mut j = self.json();
        j["quantity"] = json!("source_specific_surface_smoke_pm25");
        j["unit"] = json!("ug/m3");
        j
    }
    pub fn polygons(&self, valid: &str, hour: usize) -> Result<Value> {
        self.polygons_for(valid, hour, false)
    }
    pub fn surface_polygons(&self, valid: &str, hour: usize) -> Result<Value> {
        self.polygons_for(valid, hour, true)
    }
    fn polygons_for(&self, valid: &str, hour: usize, surface: bool) -> Result<Value> {
        let thresholds = if surface {
            &crate::vertical::SURFACE_THRESHOLDS
        } else {
            &THRESHOLDS
        };
        let ny = self.values.shape()[0];
        let nx = self.values.shape()[1];
        let vals: Vec<f64> = self
            .values
            .iter()
            .map(|v| if v.is_finite() { *v } else { 0. })
            .collect();
        let max = self.diagnostics[if surface {
            "maximum_ugm3"
        } else {
            "maximum_kg_km2"
        }]
        .as_f64()
        .unwrap();
        // contour-rs marching squares: all 16 configurations, deterministic saddle
        // connectivity, linear edge interpolation, nested holes and disconnected rings.
        let bands = contour::ContourBuilder::new(nx, ny, true)
            .x_origin(self.x0 + 0.5 * self.spacing)
            .y_origin(self.y0 + 0.5 * self.spacing)
            .x_step(self.spacing)
            .y_step(self.spacing)
            .contours(&vals, thresholds)?;
        let mut features = vec![];
        for (i, band) in bands.into_iter().enumerate() {
            let mut feature = serde_json::to_value(band.to_geojson())?;
            if feature["geometry"]["coordinates"]
                .as_array()
                .is_none_or(|a| a.is_empty())
            {
                continue;
            }
            fn convert(v: &mut Value) {
                if let Some(a) = v.as_array_mut() {
                    if a.len() == 2 && a[0].is_number() {
                        let (lon, lat) =
                            geo::unproject(a[0].as_f64().unwrap(), a[1].as_f64().unwrap());
                        *v = json!([lon, lat]);
                    } else {
                        for c in a {
                            convert(c);
                        }
                    }
                }
            }
            convert(&mut feature["geometry"]["coordinates"]);
            feature["properties"] = json!({"valid_time_utc":valid,"forecast_hour":hour,"mass_loading_band":i+1,"mass_loading_lower_kg_km2":THRESHOLDS[i],"mass_loading_upper_kg_km2":THRESHOLDS.get(i+1),"unit":"kg/km2","quantity":"vertically_integrated_pm25_mass_loading","model_status":"experimental"});
            if surface {
                feature["properties"] = json!({"valid_time_utc":valid,"forecast_hour":hour,"concentration_band":i+1,"concentration_lower_ugm3":thresholds[i],"concentration_upper_ugm3":thresholds.get(i+1),"unit":"ug/m3","quantity":"source_specific_surface_smoke_pm25","model_status":"experimental","receptor_height_agl_m":self.diagnostics["receptor_height_agl_m"],"averaging_period":"instantaneous"});
            }
            features.push(feature);
        }
        Ok(
            json!({"type":"FeatureCollection","features":features,"geometry_representation":"cumulative_superlevel_candidates","bands_exclusive":false,"mass_loading_available":!surface,"concentration_available":surface,"display_state":if max<thresholds[0]{if self.diagnostics["puffs_used"]==0{"no_active_smoke"}else{"below_display_threshold"}}else{"available"},"diagnostics":self.diagnostics}),
        )
    }
}
