# Phase2C actual-data numerical experiments

Original GFS2026-09-05T00Z and actual September fire records. These are uncalibrated scenarios, not measured ambient concentrations or forecast skill. Times exclude NOAA download/build/queue/deploy. RSS is Rust process sampled every50ms, not total Python/system peak.

| Scenario | Actual grid m | Peak µg/m³ | Linux Rust s | Linux pipeline s | Windows pipeline s | Linux RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| phase2b_baseline | 1000 | 0.000 | 0.251 | 2.450 | 4.600 | 33.0 |
| quasi_reference | 1000 | 489.173 | 0.502 | 4.438 | 8.114 | 131.2 |
| H5 | 1000 | 793.253 | 0.503 | 4.191 | 7.759 | 131.8 |
| H100 | 1000 | 120.735 | 0.503 | 4.162 | 7.724 | 130.4 |
| H500 | 1000 | 12.429 | 0.503 | 3.709 | 6.919 | 130.3 |
| Kz0.1 | 1000 | 468.463 | 0.503 | 4.863 | 9.113 | 129.2 |
| Kz10 | 1000 | 254.735 | 0.503 | 3.948 | 7.357 | 130.4 |
| multilevel_H30 | 1000 | 564.119 | 1.758 | 5.580 | 9.974 | 138.4 |
| multilevel_H500 | — | blocked: insufficient profile | — | — | — | — |
| dry | 1000 | 482.744 | 0.502 | 3.990 | 7.458 | 143.4 |
| wet | 1000 | 488.929 | 0.553 | 3.658 | 6.750 | 130.6 |
| dry_and_wet | 1000 | 482.503 | 0.553 | 3.451 | 6.385 | 129.0 |
| Kxy10 | 1000 | 535.735 | 0.503 | 5.454 | 10.171 | 130.3 |
| Kxy100 | 1000 | 393.448 | 0.503 | 2.907 | 5.273 | 144.1 |
| grid500 | 2000 | 232.952 | 0.452 | 3.068 | 5.684 | 122.5 |
| grid2000 | 2000 | 232.952 | 0.452 | 3.027 | 5.654 | 122.4 |
| cutoff3 | 1000 | 489.054 | 0.502 | 4.160 | 7.764 | 129.1 |
| dt60 | 1000 | 488.995 | 1.455 | 5.138 | 9.218 | 132.1 |
| forecast24h | 1000 | 722.226 | 2.263 | 74.969 | 142.880 | 180.7 |
| forecast72h | 1000 | 189.657 | 1.005 | 19.151 | 36.763 | 161.1 |

Requested500m exceeds the configured soft cell budget in this actual wide-domain case, so the explicit2km fallback was exercised. This does not verify a500m production raster for that episode. 1km reference versus2km peaks differ because they are area means, not point peaks.

The60s integration peak differs from the300s reference by approximately0.037%; this is a limited convergence experiment, not an accuracy estimate. H/Kz/transport sensitivity shows parameter uncertainty; no parameter was selected by matching station observations.

The24h experiment starts at8Sep12UTC and excludes later-acquired sources; the72h experiment starts6Sep12UTC and excludes later-acquired sources. They have different source totals, so their runtimes/peaks are not directly comparable.

Machine-readable per-scenario mass balance, grid sizes, field counts, threshold areas, compressed output size, runtime and resource evidence are retained in both JSON benchmark files.
