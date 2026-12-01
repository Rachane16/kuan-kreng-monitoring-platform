# Validation — Phase 2C

## Status definitions

Implemented-and-verified means tests or actual data checks below passed; it does **not** mean observational validation. Implemented-not-independently-validated covers optional empirical removal and injection assumptions. Pending covers dynamic stability/Kz calibration, changing reflecting lid/entrainment, independent station/imagery/HYSPLIT evaluation and uncertainty calibration. Blocked-not-published covers a real sensitivity configuration with inadequate profile coverage, not a fabricated successful field.

## Reproducible gates

Run Rust `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked` and release build, Python `python -m unittest discover -s tests -p 'test_*.py'`, Node `node --test tests/*.test.cjs`. The smoke verification workflow sets the cross-language contour fixture to exercise all16 marching-square cases rather than skip that integration test. At Phase2C release there are46 Rust,44 Python and57 Node tests on **both Windows and Linux**; exact CI links and artifact benchmarks are in `phase2c-evidence.json`.

New checks cover half-space normalization, zero ground flux, stationary/very shallow lid numerical kernels, calm diffusion and actual partial puff age, independent unit conversion and all-puff superposition, exact baseline horizontal behavior, no-removal/combined-removal analytic mass accounting, missing HPBL/rain, same-run time/axis checks, AGL below-ground/coverage handling, conservative high-height refusal, nonempty restart byte identity, forecast clone, empty-puff coverage, sealed-event deposition revisions and safe v3 migration. Negative decoder tests reject average/accumulation ambiguity, malformed/unbounded GRIB, HTTP200 full responses, bad units/time provenance and wrong surface gate/quantity/AQI classification.

`python scripts/smoke_quasi_acceptance.py --engine <release executable> --full` uses real September fire sources and the **original 2026-09-05T00Z GFS run**. It reproduces the primary 2026-09-08T12Z (19:00 Thai) baseline:1346 active puffs, released16854.8460596kg, airborne16558.2319698kg, exported296.6140898kg, raster integral16556.1343572kg and peak33.8843172517kg/km². The experimental H30/Kz1 surface peak is489.1726176µg/m³; this uncalibrated model peak is not a measured ambient concentration.

The20-case suite includes the Phase2B baseline, quasi reference, H5/100/500, Kz0.1/10, multilevel H30/H500, dry/wet/combined loss, Kxy10/100, requested500m/2km grids,3-sigma cutoff,60s time step,24h and72h actual-weather forecasts.19 passed numerically in the initial Windows run; multilevel H500 correctly refused a missing profile. Every other scenario is a hard acceptance gate. A nonempty reference restart is byte-identical. The 24h/72h forecasts exclude future-acquired fire sources, whereas published historical episodes are labelled retrospective reconstruction. A scenario within data coverage is not observationally validated merely because it runs.

`python scripts/smoke_quasi_audit.py` independently validates all365 current historical frames, both raster quantities and GEOS bands; checks the original source-file hashes and wind bytes against the pre-Phase2C commit and checks old Phase2B manifests/runs remain available. `phase2c-data-audit.json` records exact results. Source partial coverage remains partial.

## Observations: prepared, not scored as skill

`phase2c-station-pairing.csv` contains actual archived six-station AirThai hourly observations where available, exact UTC interval starts/ends, coordinates, and model **cell-mean instantaneous** values at the station's cell. Missing observations/NoData remain empty. No interpolation to a fictitious sensor reading is applied. This explicitly exposes the temporal/spatial support difference and the fact that AirThai measures ambient aerosol, while the model represents selected fires only.

Before computing defensible MAE/RMSE/bias/correlation/threshold scores: integrate the model over each complete observed hour with adequate subhour output, separate or estimate background without tuning to the evaluated event, review sensor quality/exclusions, distinguish smoke contribution from total ambient PM, document original source availability and evaluate held-out fire episodes. The supplied CSV is validation-ready exploratory pairing, **not** a valid hourly skill table. No synthetic RMSE, assumed background or station zero is published.

HYSPLIT is a reference model, not ground truth. An independent same-emission/same-weather/height/resolution comparison and observed smoke imagery overlay remain pending; no claim of HYSPLIT equivalence or image agreement is made. Dynamic stability, fuel-specific injection, inversion/lid changes and entrainment also remain pending independently verified model development.

## Performance measurement boundaries

Benchmarks retain per-scenario Rust elapsed time, RSS sampled every50ms, Python normalization/GEOS time, end-to-end local compute including input/output serialization, requested/actual raster size, puff count, weather points/fields, gzip sizes, balance residual and concentration threshold areas. Sampled process RSS excludes Python and can miss brief peaks. Compute timing excludes GFS acquisition, build/setup and Actions queue/upload/deploy. Archived meteorology separately records actual download bytes/network/decode time from its initial acquisition; replay from retained packs must not present those old timings as a new download. Neither a quick zero-puff run nor a successful cron establishes a latency SLA.
