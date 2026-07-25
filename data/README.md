# Parcel IQ — parcel viewer + report generator (prototype)

A working front-end prototype for: basemap → parcel layer → click to select a
parcel → jump to a report page → fill in the same fields as your Word template
→ produce the two location-map snapshots at 672×518.

## Files

```
index.html          Main map page (basemap, parcels, click-select, side panel)
report.html         Report page (fields + two map snapshots)
css/styles.css       Shared styling for both pages
js/map-app.js        Map logic: basemap layer control, parcel layer, selection, search
js/report.js         Reads the selected parcel, fills fields, draws snapshots
data/parcels.sample.geojson   Sample data — replace with your real file
```

## Run it

No build step. Any static server works (must be a server, not `file://`,
or `fetch()` of the GeoJSON will be blocked):

```bash
cd parcel-app
python3 -m http.server 8080
# open http://localhost:8080/index.html
```

Or open the folder in VS Code and use the "Live Server" extension.

## Wiring in your real data

Open `js/map-app.js` and change:

```js
const PARCELS_URL = "data/parcels.sample.geojson";
```

to point at your real GeoJSON. **The property (field) names in your
GeoJSON must match the placeholders in the Word template** — that's what
lets the same file drive both the map and the report:

`APN, SitusFormatted1, SitusFormatted2, UseCodeDescription, LandSizeAcres,
Lat, Long, BuildingIsPrimary, BuildingIsSecondary, BuildingPrimaryBaths,
BuildingPrimaryBedRooms, BuildingPrimaryCount, BuildingPrimaryHalfBaths,
BuildingPrimarySize, BuildingPrimaryYearBuilt, BuildingSecondaryCount,
BuildingSecondaryGrgeAttached, BuildingSecondaryGrgeDetached,
CurrentDocDate, CurrentDocNum, Value601TotalLI`

If your real field names differ, it's a one-line fix in each spot — either
rename the keys in the GeoJSON, or edit the `FIELD_ROWS` array in
`js/report.js` and the `fillPanel()` function in `js/map-app.js`.

## How the map snapshot works (the `${$shape | mapSettings...}` part)

Your template needs a **static, fixed-size image** of the parcel at a given
style (`""` = street, `"satellite"`) and size (`672:518`).

The first version of this prototype rendered a live, hidden Leaflet map and
rasterized it after the fact with a screenshot library — that's what caused
the parcel outline to appear inconsistently and vanish on scroll: it was a
live map being captured mid-render, not a fixed image.

This version draws the snapshot directly, once, with no live map involved:

1. `report.js` works out which map tiles cover the parcel at a zoom level
   that fits it into 672×518 (standard Web Mercator tile math).
2. It draws those tiles onto a plain `<canvas>` at the right offsets.
3. It draws the parcel's polygon on top, in image space, using the same
   projection.
4. The finished `<canvas>` is inserted into the page. Nothing further
   touches it — it can't drift, disappear, or re-render differently the
   second time, because there's no second time; it's a single static
   drawing.

That's functionally the same output your `mapSettings:"":0 | size:672:518`
filter produces today — this just does it client-side.

**Tile source note.** This uses CARTO tiles for street and Esri's World
Imagery for satellite. Both work fine here — since we only ever draw tiles
onto the canvas for display/print (never read pixels back out via
`toDataURL`/`getImageData`), CORS headers aren't actually required for this
to work. If you later want to *export* the snapshot as a PNG (e.g. to hand
to a docx pipeline — see below), that read-back step does need a
CORS-enabled tile source, which is why these two are used here.

**Assumption to confirm with whoever owns the current template engine:**
the `:0` in `mapSettings:"":0` and `size:672:518` — I've treated `672:518`
as literal pixel dimensions (that's what's used here) and `:0` as a
rotation/version flag that doesn't otherwise change output. If it means
something else (e.g. a fixed zoom level rather than "fit to parcel bounds"),
that's a one-line change to `pickZoom()` in `js/report.js`.

## Producing the actual Word document

This prototype builds an on-screen / printable HTML report (`report.html`,
with a working Print → Save as PDF button) so you can see the full flow
end-to-end without a backend. To actually populate the `.docx` template you
attached:

- Keep this map/selection UI as the front end.
- When "Generate Report" is clicked, instead of (or in addition to)
  `sessionStorage` + navigating to `report.html`, POST the selected
  feature's `properties` plus the two canvas snapshots (`canvas.toDataURL()`)
  to whatever service currently runs your docx template — e.g.
  `docxtemplater` (Node) if you want to move that step in-house, since it
  accepts `${field}` placeholders and can drop in images for the
  `$shape | mapSettings...` slots directly.
- The field names above are exactly what that request body should contain.

## Notes / things you'll likely want to change

- **Search** (top bar, magnifier button or Enter key) is a naive
  client-side string match over the loaded parcels — fine for hundreds of
  parcels, not for a real parcel database. Swap for a real search/geocode
  endpoint once you're past prototyping.
- **Basemap switching** is now a standard Leaflet layer control in the
  top-right corner of the map itself (Street / Satellite radio buttons),
  not a header button. The report always generates *both* snapshots
  regardless of what the main map is currently showing, since the template
  has a slot for each.
- Styling is intentionally plain/utilitarian (this is an internal ops
  tool, not a marketing page) — easy to reskin via `css/styles.css`
  once you know what it needs to look like next to your other RTA/GIS
  tools.
