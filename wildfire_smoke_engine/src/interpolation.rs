use crate::{geo::velocity, ingest::Wind};

fn bracket(axis: &[f64], p: f64) -> Option<(usize, f64)> {
    if p < axis[0] || p > *axis.last()? {
        return None;
    }
    let f = (p - axis[0]) / (axis[1] - axis[0]);
    let i = (f.floor() as usize).min(axis.len() - 2);
    Some((i, f - i as f64))
}
pub fn scalar(lons: &[f64], lats: &[f64], values: &[f64], lon: f64, lat: f64) -> Option<f64> {
    let (x, a) = bracket(lons, lon)?;
    let (y, b) = bracket(lats, lat)?;
    let n = lons.len();
    Some(
        (1. - b) * ((1. - a) * values[y * n + x] + a * values[y * n + x + 1])
            + b * ((1. - a) * values[(y + 1) * n + x] + a * values[(y + 1) * n + x + 1]),
    )
}
pub fn sample(winds: &[Wind], lon: f64, lat: f64, time: f64) -> Option<(f64, f64)> {
    // Each interpolation uses two frames from ONE run, never mixed runs.
    for w in winds.iter().rev() {
        let Some((x, a)) = bracket(&w.longitudes, lon) else {
            continue;
        };
        let Some((y, b)) = bracket(&w.latitudes, lat) else {
            continue;
        };
        let n = w.longitudes.len();
        let spatial = |v: &[f64]| {
            (1. - b) * ((1. - a) * v[y * n + x] + a * v[y * n + x + 1])
                + b * ((1. - a) * v[(y + 1) * n + x] + a * v[(y + 1) * n + x + 1])
        };
        if let Some(f) = w
            .frames
            .iter()
            .find(|f| (f.time as f64 - time).abs() < 1e-7)
        {
            return Some((spatial(&f.u), spatial(&f.v)));
        }
        if let Some(p) = w
            .frames
            .windows(2)
            .find(|p| (p[0].time as f64) < time && time < p[1].time as f64)
        {
            let t = (time - p[0].time as f64) / 3600.;
            return Some((
                (1. - t) * spatial(&p[0].u) + t * spatial(&p[1].u),
                (1. - t) * spatial(&p[0].v) + t * spatial(&p[1].v),
            ));
        }
    }
    None
}
pub fn step(winds: &[Wind], lon: f64, lat: f64, time: f64, dt: f64) -> Option<(f64, f64)> {
    let (u, v) = sample(winds, lon, lat, time)?;
    let (dx, dy) = velocity(lon, lat, u, v);
    let (mx, my) = (lon + dx * dt / 2., lat + dy * dt / 2.);
    let (u, v) = sample(winds, mx, my, time + dt / 2.)?;
    let (dx, dy) = velocity(mx, my, u, v);
    Some((lon + dx * dt, lat + dy * dt))
}
pub fn in_domain(winds: &[Wind], lon: f64, lat: f64) -> bool {
    winds.iter().any(|w| {
        lon >= w.longitudes[0]
            && lon <= *w.longitudes.last().unwrap()
            && lat >= w.latitudes[0]
            && lat <= *w.latitudes.last().unwrap()
    })
}

/// A midpoint outside the native domain is a spatial exit, not a temporal gap.
pub fn exits(winds: &[Wind], lon: f64, lat: f64, time: f64, dt: f64) -> bool {
    sample(winds, lon, lat, time).is_some_and(|(u, v)| {
        let (dx, dy) = velocity(lon, lat, u, v);
        !in_domain(winds, lon + dx * dt / 2., lat + dy * dt / 2.)
    })
}

/// Continuous coverage may span archived model runs; interpolation never mixes their endpoints.
pub fn covers(winds: &[Wind], start: i64, end: i64) -> bool {
    let mut intervals: Vec<(i64, i64)> = winds
        .iter()
        .map(|w| (w.frames[0].time, w.frames.last().unwrap().time))
        .collect();
    intervals.sort_unstable();
    let mut cursor = start;
    for (a, b) in intervals {
        if a > cursor {
            break;
        }
        cursor = cursor.max(b);
        if cursor >= end {
            return true;
        }
    }
    false
}
