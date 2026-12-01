# Smoke data contract — Phase 2C

## Input and state

Rust input schema remains 1 with explicit `dispersion.mode`, optional validated `dispersion.vertical`, and `meteorology` packs separate from original `winds`. `mock:false` is mandatory. Wind and vertical fields must have identical run, coordinates, orientation and available time coverage. Hourly native 0.25-degree points cover 95–108 E / 3–14 N, 45x53=2385 points, row-major south-to-north/west-to-east. Bilinear spatial and bounded temporal interpolation never extrapolate beyond valid weather frames. A new run missing HPBL cannot borrow it from a different older run. Coverage is checked even when no puff is present.

Archived episodes contain original `meteo.json.gz` U10/V10 plus separate `meteo-quasi3d.json.gz` (17 fields/hour: HPBL, surface HGT/PRES, T2, U/V100, U/V/HGT/T925 and850, instantaneous PRATE, friction velocity and total cloud). Live baseline downloads only verified regional U10/V10/HPBL from NOMADS; it does not claim optional profiles are present. Each record preserves provider/model, run/lead/valid time, units and original GRIB unit label, encoded parameter triple/level, stepType/startStep/endStep, native geometry, URL, byte range where applicable, retrieval time, source SHA256 and quality status. HPBL may decode as `unknown` with ecCodes; only verified NCEP centre/parameter196 is resolved to metres. Heights use a common geopotential-to-geometric transform before AGL subtraction. PRATE retains 12-decimal precision; other fields 8 decimals.

Archive downloads require an exact bounded HTTP206 Content-Range, byte-count and GRIB2 boundaries, with a 16 MiB per-message /3 GiB per-case ceiling; a full global GRIB response is rejected. NOMADS regional downloads require the complete 45x53 native grid and <=4 MiB. DSWRF/APCP/SHTFL inventory is retained when present, but these average/accumulation fields are **not used** for stability or interpreted as missing=zero. Source SHA identifies the downloaded GRIB payload; decoded pack SHA separately identifies the engine input. This is retrospective forecast data, not reanalysis or original real-time data availability.

State schema4 preserves ledger, sealed events, puff identities, actual initial mass, age, sigma-z, height, removal/export accounts and complete dispersion configuration. State checksum and manifest must agree. Empty-active-puff v3 state can migrate with the original ledger; nonempty v3 state requires explicit replay from historical sources/weather. Changed scenario parameters require separate state/replay. NOW advances a durable state; forecast advances a clone. Quasi-3D uses `runtime/quasi3d`, preserving the horizontal state. Historical cases always use isolated disposable state and cannot seed the live ledger.

## Public products

`manifest.json` atomically points to one immutable `runs/<reference>-<digest>/`. Each frame has UTC valid time, integer hour, mass balance, active puff count, exact resolution and:

| Product | Meaning | Units |
| --- | --- | --- |
| `raster/fNNN.json.gz` | Exact horizontal cell means of column mass | kg/km² |
| `mass_loading/fNNN.geojson.gz` | Exclusive filled column-loading bands | kg/km² |
| `surface_raster/fNNN.json.gz` | All-puff horizontal cell mean × each puff's vertical density at 2 m | µg/m³ |
| `forecast/fNNN.geojson.gz` | Exclusive filled source-specific surface concentration bands | µg/m³ |
| `trajectories/fNNN.geojson.gz` | Representative centre paths, at most128 displayed | no concentration units |

Raster `shape=[ny,nx]`, `origin_cell_corner_m=[x0,y0]`, ascending x/y, flattened row-major; null means NoData outside weather support, not zero. Surface `quantity=source_specific_surface_smoke_pm25`, `unit=ug/m3`, `receptor_height_agl_m=2`, `averaging_period=instantaneous`. GeoJSON WGS84 carries valid time/hour, band lower/upper (null upper for last), GFS run, vertical parameters and resolution. Polygons denote **ranges**, not a point observation at the click.

Mass-loading thresholds .01/.1/1/10/100/1000 kg/km² stay unchanged. Surface thresholds 1/5/15/25/37.5/75 µg/m³ are concentration display ranges only, **not health categories or AQI**. Below-display-threshold, no emission, unavailable inputs and source-partial remain distinct. Zero modelled current emission is not evidence of clean ambient air.

`concentration_available` requires explicit verified physics configuration plus numerical/raster/geometry gates; changing a flag alone cannot activate the UI. The status is `numerically_verified_experimental_not_observationally_validated`. The browser checks mode, paths, units, 2m receptor, valid time, all-puff counts, band geometry and declaration. It lazy-loads only a selected vector frame and caches six assets; full scientific rasters stay out of the map renderer. Surface and column-loading layers are mutually exclusive. Surface fetch failure falls back to verified column mass with a visible explanation, then trajectories if column loading fails.

Historical `phase2b-manifest.json` and old immutable runs retain the original products. `catalog.json` lists five actual fire episodes. Acquisition timestamps, source daily file hashes and original GFS model runs are retained. Historical reconstruction may include sources acquired later within the episode; it is labelled retrospective, not evaluated forecast skill. Separate acceptance forecasts explicitly exclude sources acquired after the forecast reference.
