# Compact wind and fire presentation

30 November 2026, follow-up to the OneData release.

- Automatic wind starts with the latest OneData field, even when opening a saved historical dust view. An explicit time/date change outside ±24 hours switches to the existing GFS series. Inside that window OneData stays independent of dust time. Explicit source choices remain available. Exact timestamps are shown; times outside available GFS coverage remain missing rather than using current wind as historical wind.
- Wind glyphs follow U/V, with 6–11 px bodies, small arrowheads, lower particle density and slower display acceleration. Units and sampled vector magnitudes are unchanged. Reduced-motion preference remains respected.
- Fire charts, fire playback dates and the fire latest-data button use strictly positive observation counts. Zero observations remain stored and available to summaries/calendars, but do not appear as fire events. A fire day with zero calculated emissions remains an event.
- Latest fire is 9 September 2026, 8 observations. Clicking the button extends the chart range to 92 calendar days so that event is visible. Chart windows continue to be anchored to today.
- Summary columns are equal and limited to 1000px. Metric cards have a compact horizontal value layout on desktop, returning to readable stacked values on mobile. Sidebar is 312px. Transport, AOD legend and translucent point tooltip are smaller.
- Local regression: 24 Python + 47 JavaScript tests passed. New tests cover the initial historical view, strict ±24h routing, arrow direction/size and positive-fire filtering without mutating source data.

No changes to the dust model or emission calculations. Existing backups are retained; previous release commit is `6587d43`.
