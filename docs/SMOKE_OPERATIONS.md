# Smoke operations and rollback — Phase 2C

## Automation and failure behavior

Reuse `.github/workflows/smoke.yml` (30-minute target) and the existing shared Pages publication lock; no new cloud service or paid runner is created. Source/engine/geometry/state checks precede immutable-run publication. Live execution first updates the original horizontal model, then isolated quasi-3D state. If vertical weather/physics/geometry fails, verified horizontal output remains available and the concentration gate explicitly states why surface concentration is unavailable. A green workflow alone is therefore insufficient: inspect `scientific_mode`, `concentration_available`, `available_hours`, source state and actual deployed assets.

Weather hours are native verified GFS, capped at available coverage; no 24–72h claim is made beyond that coverage. Current NOMADS downloads cache immutable hourly packs with0.6s request pacing and bounded retries. [NOAA's notice](https://www.weather.gov/media/notification/pdf_2025/scn25-35_discontinue_https_access_for_FTPPRD.pdf) documents the NOMADS120hits/minute policy; this is not asserted as an AWS archive limit. Archived processing uses bounded individual GRIB byte ranges. Avoid rerunning a cold archive job if retained validated packs exist.

Live runtime has separate horizontal and `quasi3d` state/met/wind. Earlier model runs remain as long as active-state replay requires them (otherwise96h minimum history); obsolete verified cache packs are removed only after their resolved path is checked inside the cache root. There is no arbitrary active-puff age deletion. A200MiB quasi runtime ceiling fails explicitly and preserves the checkpoint, requiring reviewed archive/replay rather than silently losing history. Public live output retains three immutable runs. Each historical case retains the original Phase2B run plus the active quasi-3D run; superseded development runs remain recoverable in Git history rather than growing Pages indefinitely. Compressed scientific output budgets:72MiB/quasi run,40MiB/horizontal run; hard raster1.5million cells. Actions science artifact retention is1day, while release evidence summaries are committed.

The current provider may have no detected fires: zero source-specific modelled smoke with `partial` source state is not a clean-air claim. Refreshes may be delayed by upstream availability, GitHub schedules, concurrent jobs or Pages propagation. Inspect model valid time separately from retrieval/calculation/publication time. No change to emission timestamps or artificial historical-to-current shifting is permitted.

## Safe state changes

State schema4 includes vertical history and removal accounting. Verify state checksum before reading. Empty-active-puff legacy v3 may migrate while retaining emitted ledger; a nonempty v3 state is rejected without mutation and requires isolated replay with original events/weather. Never solve a schema error by deleting the ledger or seeding it with a historical case. Changed H/Kz/removal/grid/time-step scenarios require new isolated state or explicit replay. Forecast uses a clone; publication cannot advance the NOW ledger into the future.

`.github/workflows/smoke-hindcast.yml` rebuilds all five episodes using their own original archived GFS runs, verifies all products and merges only those isolated historical products. It reads retained meteo packs to avoid redownload. Do not push a competing commit to the same development branch while its publication step is preparing a commit; re-run only a failed publish step after reviewing a non-fast-forward conflict. Never force-push over monitoring updates.

## Recovery and backups

- `codex/before-phase2c` preserves `a0eb71a667ea5342c38a14a27c275448b70f048b` (code/public data).
- `codex/smoke-state-before-phase2c` preserves `8e2f147418d0d51abb98e2a0f1cd2e26bba0295c` (runtime state).
- Prior Phase2B backups and each historical `phase2b-manifest.json`/immutable run remain available.

For rollback, first pause publication workflows and record current main/state SHA. Revert the Phase2C merge on main, restore the matching horizontal runtime from the preserved state branch into a reviewed forward recovery commit, and run the existing deployment workflow. Re-enable schedules only after manifest/asset/state checks. Do not combine schema4 data with a v3 binary or overwrite later monitoring source corrections with an old snapshot. The retained horizontal runtime offers a current fallback; the historical backup is disaster recovery, not a source of newly acquired observations.

## Release verification and costs

Require Windows/Linux CI success, actual nonempty September acceptance, all365 historical frame validation,24/72h coverage tests, real current regional acquisition/restart, controlled surface-fetch failure fallback, desktop/mobile UI and deployed HTTP manifests/assets. Save production screenshots and exact code/data/deploy SHA in `phase2c-evidence.json`; a workflow dispatch or upload alone does not prove deployment.

The repository is public and uses standard GitHub-hosted runners/Pages; no paid cloud was provisioned. [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) and [Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) still apply: public standard-runner policy is not unlimited paid storage, bandwidth or larger-runner capacity. Evidence records actual web bytes; retain compressed outputs,1day temporary artifacts and bounded runtime rather than claiming unlimited quota.
