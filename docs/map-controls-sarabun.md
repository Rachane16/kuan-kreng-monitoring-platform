# Sarabun and map controls — 30 November 2026

The UI uses the owner's four Sarabun TTF files, hosted in `web/fonts` under
the included SIL Open Font License. Regular (400) is used for text, Medium
(500) for labels and buttons, SemiBold (600) for section headings and key
values, and Bold (700) for the main heading. Map labels inside third-party
tiles retain the provider's fonts.

The grid-download action row is removed. The cube icon opens MAP CONTROLS
with study-boundary fit, expand/collapse, zoom, and six basemap cards:
ELEMNT Natural Terrain, One Data · Positron, OpenStreetMap, World Imagery,
World Topo Map, and OpenTopoMap. Positron is the initial choice, with OSM
underneath while vector rendering starts or if it fails. Switching basemaps
keeps the Leaflet camera and all existing monitoring layers. Panel scrolling
does not zoom the underlying map; Escape and the close button restore focus.

Natural Terrain uses the same derived style as RMWeather, sourced from
https://carto.elemnt.earth/2026-06-24_topographic/style.json with OSM/Protomaps,
Mapterhorn hillshade, and GEBCO imagery. Required credits remain on the map.
Positron uses https://tiles.openfreemap.org/styles/positron. These are 2D
basemaps synchronized with the existing Leaflet monitoring overlays.

Pinned vendor libraries: MapLibre GL JS 5.6.1, PMTiles 4.3.0, and the official
MapLibre GL Leaflet binding 0.1.4. Their licenses are included in `web/vendor`.

Verification: 19 Python tests and 33 Node tests passed. Browser QA covered
all six basemaps, expanded view, panel close/reopen, zoom and boundary fit,
1,052 grid targets and a grid popup, and a 390 × 844 mobile viewport.
No model parameters or monitoring snapshots are part of this UI change.
