# Historical forest-fire smoke reconstruction

This records the original trajectory release. All five episodes have subsequently been replayed with Gaussian mass-loading footprints; see the [Phase 2B report](phase2b-gaussian-report.md) for current results and deployment evidence.

## Result

Added five real retrospective cases covering all 16 retained positive-fire dates from **13 August to 9 September 2026**. The latest actual fire day in the source snapshots is **9 September 2026**, with 8 satellite detections in 5 deduplicated grid-day sources. Recent dates still correctly show no modeled smoke when there are no sources; old fires are never moved to the present.

Open the smoke page and choose a historical event, choose an actual fire date, or use **ดูไฟย้อนหลัง 9 ก.ย. 2569** on the Overview or Smoke page. Case/time deep links survive reload. Historical wind and observed hotspots match the selected frame; future acquisitions are hidden until their original timestamps. The current scenario remains independently selectable.

## Real input and calculation

- Actual archived NOAA GFS 0.25° 10 m U/V, 25 × 21 native regional points, 109 hourly fields per case, one original forecast run per case. The 72-hour public sequence has 73 hourly frames, with a 36-hour initialization period.
- NOAA AWS public archive `.idx` inventories select only bounded adjacent U/V GRIB records. Responses must be HTTP 206 with exact byte ranges; full global-file downloads are refused. ecCodes checks original run, forecast lead, height, units, native resolution and vector/scan orientation. Each source subset has its URL, byte range and SHA-256 in `meteo.json.gz`.
- Existing `by_source.ALL` daily deduplicated fuel-specific mass including peat, original acquisition timestamps and EPSG:32647 centroids are retained. No EF, loading, combustion factor or peat depth changes.
- Existing Rust RK2 surface transport, 300 s integration, 600 s release interval and uniform 24 h release. Isolated temporary state for every case; no live ledger/checkpoint restoration or mutation.
- Five immutable case directories plus `catalog.json`; compressed assets load by selected hour. One manual GitHub Actions workflow can reproducibly rebuild all five cases from the retained regional fields.

NOAA sources: [public GFS archive](https://registry.opendata.aws/noaa-gfs-bdp-pds/), [GFS product inventory](https://www.nco.ncep.noaa.gov/pmb/products/gfs/). This uses archived **forecast** wind, not observed wind or reanalysis.

| Case | Original GFS run (UTC) | Detections in reconstruction | Grid-day sources | Preferred-frame paths / active puffs | Status |
|---|---|---:|---:|---:|---|
| 6–9 September | 5 September 00:00 | 44 | 16 | 106 / 211 | Experimental |
| 31 August–3 September | 30 August 00:00 | 10 | 8 | 90 / 90 | Experimental |
| 27–30 August | 26 August 00:00 | 11 | 7 | 65 / 65 | Experimental |
| 15–18 August | 14 August 00:00 | 35 | 16 | 69 / 69 | Partial initialization |
| 13–16 August | 12 August 00:00 | 52 | 23 | 119 / 710 | Partial initialization |

Cases deliberately overlap, so their detections/source counts must not be summed as unique fires. Rendered paths are representative puff paths (maximum 128); every puff's mass is accounted for independently in the engine state.

## Actual validation

- [All five real backfill jobs succeeded](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46467424117), calculation source `446fe30d9763dbfe72cc6a535d6986fcc982648c`, fire source `27866cbbba537f48b23e4dd12990f8837fbe1554`.
- [Linux/Windows verification](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46469824510): **103 tests** per platform: 33 Python, 53 Node, 17 Rust, plus Rust fmt/clippy/release build, real-snapshot restart and byte-identical checkpoint comparison.
- Validated all **365 hourly output frames** and **545 native archived wind fields**. All five preferred frames have nonempty real trajectories. Frame times and wind times match, paths never contain future positions, and mass residuals meet tolerance. Concentration assets are empty and disabled as designed. Detailed counts, residuals, byte sizes and hashes are in [smoke-history-evidence.json](smoke-history-evidence.json).
- Browser QA: 7 September date changes select +24 h; 9 September selects +72 h; historical wind follows both; independent trajectories/hotspots toggles; return to current run clears old sources; August partial label; Overview shortcut and existing CAMS controls; mobile 390 × 844 without horizontal overflow. No browser JavaScript errors observed.

## Scientific limits

**Experimental surface trajectories only.** No validated Gaussian concentration, smoke µg/m³, raster/isobands, vertical plume motion, deposition, AQI or health classification. These calculations include real sources acquired after each case's start, so they are hindsight reconstructions, not evidence of original forecast skill. Full-grid daily mass and uniform 24 h duration remain assumptions rather than observed burn area/duration.

13–16 August lacks source history before the first retained date. 15–18 August has 8,775.20 kg unresolved initial mass from acquisitions preceding its original GFS run. Both are labeled partial; no current wind fills these gaps. Mass leaving the limited native wind domain is accounted as exported, not silently deleted.

## Release and rollback

- PR: [#3](https://github.com/Rachane16/kuan-kreng-monitoring-platform/pull/3).
- Reviewed implementation: `9311bd262c503d26fba8d5ff55d94bb6fe6226e5`.
- Backup preserved locally and remotely: `codex/before-smoke-history` at `82a6779531df1d13c5f597b2ddf51e6d5c09fcb2`.
- Merged successfully: `57961447cbbdf3d1287e0b71148ac464b30bea35`.
- Published snapshot: `eaff1dacd837f0351c8f19fdc6fa3c83e17b6802`; [GitHub Pages deployment succeeded](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46470445649).
- [Open the published latest historical case](https://rachane16.github.io/kuan-kreng-monitoring-platform/?smoke_case=september-6-9#smoke).
- Public HTTP verification matched Git blob bytes for all five UI/catalog assets and all five historical manifests. Every case's preferred trajectory and archived wind loaded successfully from Pages. The live manifest remained independent at `2026-11-30T16:00:00Z`.
- Production browser verification repeated the 7/9 September selection and matching wind times, checked the dark mobile view at 390 × 844 (document width 375 px), fitted actual paths, and found no JavaScript errors. Temporary viewport/theme overrides were restored.
- Actual production screenshots: [desktop](previews/smoke-history-production-desktop.jpg), [controls](previews/smoke-history-production-controls.jpg), [mobile dark](previews/smoke-history-production-mobile.jpg).
