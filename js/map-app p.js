/* ============================================================
   Parcel IQ — main map
   Parcels are loaded LIVE from an ArcGIS Online / ArcGIS Enterprise
   feature service via Esri Leaflet (L.esri.featureLayer) — no local
   GeoJSON file, no manual export/sync step. It only requests the
   parcels inside the current map view, so this scales fine even for
   a huge county-wide parcel layer.

   To point this at a different service later:
     https://services.arcgis.com/<org-id>/arcgis/rest/services/<name>/FeatureServer/<layerIndex>

   Whatever attribute names your service uses must match the
   placeholders in the Word report template (${APN}, ${BuildingPrimaryBaths}, …).
   ============================================================ */

// Sonoma County's public, county-wide parcel layer.
// Confirmed public (no login/token needed) and its field names —
// APN, SitusFormatted1/2, BuildingPrimaryBaths, Value601TotalLI, etc. —
// match the Word report template exactly, so no remapping is needed.
const PARCELS_SERVICE_URL =
  "https://socogis.sonomacounty.ca.gov/map/rest/services/CRAPublic/ParcelsPublic/FeatureServer/0";

// Optional: add more of your org's layers here and they'll show up as
// toggleable overlays on the map (see the layer control setup below).
//   { name: "Zoning", url: "https://services.arcgis.com/.../FeatureServer/1" }
const ADDITIONAL_LAYERS = [];

// Default starting view — central Santa Rosa, CA, zoomed to a block-level
// scale so parcels are visible immediately. Change to wherever you want
// the map to open by default.
const DEFAULT_VIEW = { center: [38.4405, -122.7144], zoom: 18 };

// The service itself won't render below a 1:100,000 scale (its own
// published "Min Scale") — this keeps the client from even trying before
// that, which matters a lot for a county-wide parcel layer this size.
const PARCEL_MIN_ZOOM = 15;

const map = L.map("map", { zoomControl: true }).setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);

// CARTO tiles (not the raw tile.openstreetmap.org endpoint) send CORS
// headers, which keeps this in step with how the report snapshot loads tiles.
const streetLayer = L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
  maxZoom: 20,
  attribution: "&copy; OpenStreetMap contributors &copy; CARTO"
}).addTo(map);

const satelliteLayer = L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  { maxZoom: 20, attribution: "Tiles &copy; Esri" }
);

let selectedLayer = null;
let selectedFeature = null;

const parcelLayer = L.esri.featureLayer({
  url: PARCELS_SERVICE_URL,
  minZoom: PARCEL_MIN_ZOOM,
  simplifyFactor: 0.35, // trims vertex count in transit — helps a lot on dense parcel geometry
  precision: 6,
  style: () => ({ className: "parcel-default" })
}).addTo(map);

parcelLayer.on("click", (e) => selectParcel(e.layer.feature, e.layer));

parcelLayer.on("mouseover", (e) => {
  if (e.layer !== selectedLayer) e.layer.getElement()?.classList.add("parcel-hover");
});
parcelLayer.on("mouseout", (e) => {
  if (e.layer !== selectedLayer) e.layer.getElement()?.classList.remove("parcel-hover");
});

parcelLayer.on("requesterror", (e) => {
  console.error("ArcGIS feature layer request failed:", e);
});

// ---- Extra layers, if any were configured above ----
const overlays = { "Parcels": parcelLayer };
ADDITIONAL_LAYERS.forEach(({ name, url }) => {
  overlays[name] = L.esri.featureLayer({ url, minZoom: PARCEL_MIN_ZOOM });
});

L.control.layers(
  { "Street": streetLayer, "Satellite": satelliteLayer },
  overlays,
  { position: "topright", collapsed: false }
).addTo(map);

function selectParcel(feature, layer) {
  if (selectedLayer) {
    selectedLayer.getElement()?.classList.remove("parcel-selected");
  }
  selectedLayer = layer;
  selectedFeature = feature;
  layer.getElement()?.classList.remove("parcel-hover");
  layer.getElement()?.classList.add("parcel-selected");

  fillPanel(feature.properties);
  document.getElementById("parcelPanel").classList.remove("hidden");
}

function fillPanel(p) {
  document.getElementById("p-apn").textContent = "APN " + (p.APN ?? "—");
  document.getElementById("p-address").textContent =
    [p.SitusFormatted1, p.SitusFormatted2].filter(Boolean).join(", ") || "—";
  document.getElementById("p-use").textContent = p.UseCodeDescription ?? "—";
  document.getElementById("p-land").textContent = p.LandSizeAcres ? p.LandSizeAcres + " ac" : "—";
  document.getElementById("p-bedbath").textContent =
    (p.BuildingPrimaryBedRooms ?? "—") + " bd / " + (p.BuildingPrimaryBaths ?? "—") + " ba";
  document.getElementById("p-bldsize").textContent = p.BuildingPrimarySize ? p.BuildingPrimarySize + " sq ft" : "—";
  document.getElementById("p-year").textContent = p.BuildingPrimaryYearBuilt || "—";
  document.getElementById("p-value").textContent =
    p.Value601TotalLI != null ? "$" + Number(p.Value601TotalLI).toLocaleString() : "—";
}

document.getElementById("closePanel").addEventListener("click", () => {
  document.getElementById("parcelPanel").classList.add("hidden");
  if (selectedLayer) selectedLayer.getElement()?.classList.remove("parcel-selected");
  selectedLayer = null;
  selectedFeature = null;
});

document.getElementById("generateReportBtn").addEventListener("click", () => {
  if (!selectedFeature) return;
  // Hand the selected parcel off to the report page.
  // In production, swap this for a fetch() to your report/render backend,
  // passing the APN/OBJECTID and letting the server build the docx from
  // the same template.
  sessionStorage.setItem("selectedParcel", JSON.stringify(selectedFeature));
  window.location.href = "report.html";
});

/* ---- Search: runs a real server-side query against the feature service,
   instead of only matching whatever happens to be loaded client-side.
   Field names (APN, SitusFormatted1) match this service's real schema. */
function runSearch() {
  const raw = document.getElementById("searchBox").value.trim();
  if (!raw) return;
  const q = raw.replace(/'/g, "''"); // basic quote-escaping for the SQL-style WHERE clause

  parcelLayer
    .query()
    .where(`UPPER(APN) LIKE UPPER('%${q}%') OR UPPER(SitusFormatted1) LIKE UPPER('%${q}%')`)
    .run((error, featureCollection) => {
      if (error) {
        console.error("Search query failed:", error);
        alert("Search failed — see console for details.");
        return;
      }
      if (!featureCollection.features.length) {
        alert('No parcel matched "' + raw + '"');
        return;
      }
      const feature = featureCollection.features[0];
      const bounds = L.geoJSON(feature).getBounds();
      map.fitBounds(bounds, { maxZoom: 19, padding: [60, 60] });

      // Wait for the feature layer to (re)load the newly-panned-to area,
      // then grab the actual rendered layer for that feature so selection
      // highlighting/the report handoff work exactly like a normal click.
      parcelLayer.once("load", () => {
        const layer = parcelLayer.getFeature(feature.id);
        if (layer) selectParcel(feature, layer);
      });
    });
}

document.getElementById("searchBtn").addEventListener("click", runSearch);
document.getElementById("searchBox").addEventListener("keydown", (e) => {
  if (e.key === "Enter") runSearch();
});
