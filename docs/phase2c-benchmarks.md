# Phase2C actual-data numerical experiments

Original GFS2026-09-05T00Z and actual September fire records. These are uncalibrated scenarios, not measured ambient concentrations or forecast skill. Times exclude NOAA download/build/queue/deploy. RSS is Rust process sampled every50ms, not total Python/system peak.

| Scenario | Actual grid m | Peak µg/m³ | Linux Rust s | Linux pipeline s | Windows pipeline s | Linux RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| phase2b_baseline | 1000 | 0.000 | 0.253 | 3.144 | 3.460 | 21.2 |
| quasi_reference | 1000 | 489.173 | 0.553 | 5.734 | 6.379 | 129.6 |
| H5 | 1000 | 793.253 | 0.554 | 5.444 | 6.531 | 129.2 |
| H100 | 1000 | 120.735 | 0.553 | 5.344 | 6.067 | 129.0 |
| H500 | 1000 | 12.429 | 0.555 | 4.827 | 5.398 | 129.6 |
| Kz0.1 | 1000 | 468.463 | 0.554 | 6.289 | 7.049 | 129.6 |
| Kz10 | 1000 | 254.735 | 0.553 | 5.158 | 5.651 | 129.5 |
| multilevel_H30 | 1000 | 564.119 | 2.111 | 7.241 | 7.478 | 140.1 |
| multilevel_H500 | — | blocked: insufficient profile | — | — | — | — |
| dry | 1000 | 482.744 | 0.604 | 5.290 | 5.795 | 143.4 |
| wet | 1000 | 488.929 | 0.654 | 4.845 | 5.273 | 128.5 |
| dry_and_wet | 1000 | 482.503 | 0.704 | 4.591 | 4.940 | 139.5 |
| Kxy10 | 1000 | 535.735 | 0.553 | 7.128 | 7.730 | 129.2 |
| Kxy100 | 1000 | 393.448 | 0.603 | 3.810 | 4.298 | 143.9 |
| grid500 | 2000 | 232.952 | 0.504 | 3.978 | 4.680 | 125.6 |
| grid2000 | 2000 | 232.952 | 0.503 | 3.935 | 4.496 | 125.7 |
| cutoff3 | 1000 | 489.054 | 0.554 | 5.501 | 6.037 | 129.6 |
| dt60 | 1000 | 488.995 | 1.709 | 6.678 | 7.018 | 129.6 |
| forecast24h | 1000 | 722.226 | 2.915 | 98.318 | 110.476 | 183.7 |
| forecast72h | 1000 | 189.657 | 1.307 | 25.512 | 29.512 | 161.0 |

Requested500m exceeds the configured soft cell budget in this actual wide-domain case, so the explicit2km fallback was exercised. This does not verify a500m production raster for that episode. 1km reference versus2km peaks differ because they are area means, not point peaks.

The60s integration peak differs from the300s reference by approximately0.037%; this is a limited convergence experiment, not an accuracy estimate. H/Kz/transport sensitivity shows parameter uncertainty; no parameter was selected by matching station observations.

The24h experiment starts at8Sep12UTC and excludes later-acquired sources; the72h experiment starts6Sep12UTC and excludes later-acquired sources. They have different source totals, so their runtimes/peaks are not directly comparable.

Machine-readable per-scenario mass balance, grid sizes, field counts, threshold areas, compressed output size, runtime and resource evidence are retained in both JSON benchmark files.
