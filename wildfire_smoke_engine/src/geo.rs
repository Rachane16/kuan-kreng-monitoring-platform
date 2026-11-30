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

/// Spherical Lambert azimuthal equal-area regional output plane. Transport stays WGS84.
pub fn project(lon: f64, lat: f64) -> (f64, f64) {
    let (p, l) = (lat.to_radians(), (lon - 100.).to_radians());
    let p0 = 8_f64.to_radians();
    let k = (2. / (1. + p0.sin() * p.sin() + p0.cos() * p.cos() * l.cos())).sqrt() * 6_371_008.8;
    (
        k * p.cos() * l.sin(),
        k * (p0.cos() * p.sin() - p0.sin() * p.cos() * l.cos()),
    )
}
pub fn unproject(x: f64, y: f64) -> (f64, f64) {
    let rho = x.hypot(y);
    if rho < 1e-9 {
        return (100., 8.);
    }
    let c = 2. * (rho / (2. * 6_371_008.8)).asin();
    let p0 = 8_f64.to_radians();
    let p = (c.cos() * p0.sin() + y * c.sin() * p0.cos() / rho).asin();
    let l = (x * c.sin()).atan2(rho * p0.cos() * c.cos() - y * p0.sin() * c.sin());
    (100. + l.to_degrees(), p.to_degrees())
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
