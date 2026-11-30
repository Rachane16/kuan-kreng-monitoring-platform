# OneData wind and interface review

Requested update after the V2 publication, 30 November 2026.

- Wind defaults to the public [OneData PSU API](https://onedata-surv.dida.psu.ac.th/api/v1/data/wind), referenced by [OneData](https://onedata-surv.dida.psu.ac.th/). The endpoint provides one latest NOAA GFS 10 m field, with explicit run and valid time. It does not expose a 73-hour series in this response.
- Validate native 0.25° U/V, units, matching components, root forecast hour, dimensions and north-to-south input rows. Preserve the original vectors while reversing rows for the existing renderer. Do not replicate a single field into future hours. Native domain: 97–106°E, 5–21°N.
- OneData's actual wind time appears separately on the map and in wind controls. The existing NOAA hourly series remains an explicit alternative for matching the dust forecast's selected time.
- Mirror once per platform sync (nominally every 30 minutes), independent of visitor count. Failure keeps the previous snapshot and its original timestamps. Separate storage under `data/onedata/` prevents air-source synchronization from deleting the last good OneData snapshot.
- Compact source/time/previous/play/next transport works for CAMS hours and available MAIAC/fire days. Latest-data navigation respects the selected dataset, including observed zero fire days.
- Status icon opens a modal. Dust map popups contain dust values only; fire-layer details retain their relevant emission statistics.
- Hide daily concentration criteria for hourly dust. Keep daily criteria. AOD uses the supplied dimensionless lavender-to-red scale with a dismissible bottom-center legend that disappears when leaving AOD.
- Numeric chart values appear on pointer/focus inspection instead of permanent labels. Fire dates are categorical and include only available observations; real zeros and partial observations remain distinct from missing data.
- Selection controls and summary metrics occupy two vertical columns above the map. Fire controls join the left column in fire mode. Narrow screens stack controls above a two-column summary grid.

Validation: 24 Python and 44 JavaScript regression tests, including OneData row orientation, units, root time/lead consistency, invalid vector rejection, exact-time sampling with no extrapolation, and the AOD palette. Browser review also covers source-specific latest dates, playback, dialogs, daily/hourly criteria, AOD removal, dust-only popup, responsive layout and light/dark themes.

Original backups remain documented in [platform-v2-rollback.md](platform-v2-rollback.md). The previous published UI also remains at commit `6e29c44`.

## Publication evidence

Published to [the existing website](https://rachane16.github.io/kuan-kreng-monitoring-platform/) on 30 November 2026.

- [Final development CI](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46439012798): passed, 24 Python + 44 JavaScript tests.
- [Production ingestion, checks and Pages deployment](https://github.com/Rachane16/kuan-kreng-monitoring-platform/actions/runs/46439180091): passed, including the real OneData sync.
- Live browser: OneData field valid at 21:00 Thai, mirrored at 21:28 Thai; no console errors. Daily/hourly criteria, dismissible AOD legend, source-specific latest dates, dust popup, playback, status modal, three modes and 390px mobile checked.
- Source data remains dimensionless for AOD; no dust/emission model was retrained or changed.
- [Summary layout](previews/onedata-summary.jpg), [AOD legend and OneData wind](previews/onedata-aod.jpg), [mobile transport](previews/onedata-mobile.jpg).
- Extra pre-update backup: [codex/before-onedata-ui](https://github.com/Rachane16/kuan-kreng-monitoring-platform/tree/codex/before-onedata-ui). Existing V2/original backups remain untouched.
