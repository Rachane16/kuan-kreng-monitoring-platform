//! WGS84 east/north differential transport: degrees, m/s, seconds.
//! Re-evaluated at RK2 midpoint; avoids treating projected grid north as true north.
pub fn velocity(lon: f64, lat: f64, u: f64, v: f64) -> (f64, f64) {
    let phi = lat.to_radians();
    let e2 = 6.694_379_990_141_316_5e-3;
    let q = 1.0 - e2 * phi.sin().powi(2);
    let n = 6_378_137.0 / q.sqrt();
    let m = 6_378_137.0 * (1.0 - e2) / q.powf(1.5);
    let _ = lon;
    ((u / (n * phi.cos())).to_degrees(), (v / m).to_degrees())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn metric_wgs84() {
        let (dx, dy) = velocity(100., 8., 1., 1.);
        assert!((1. / dx - 110_243.).abs() < 20.);
        assert!((1. / dy - 110_596.).abs() < 20.);
    }
}
