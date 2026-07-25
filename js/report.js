/* ============================================================
   Parcel IQ — Report page
   Fills the template fields and produces the two 672x518 map
   snapshots (street + satellite), matching:
     ${$shape | mapSettings:"":0 | size:672:518}
     ${$shape | mapSettings:"satellite":0 | size:672:518}

   Snapshots are drawn onto a plain <canvas> using the standard
   Web Mercator tile formula — no Leaflet, no third-party
   screenshot library. That's what makes this reliable: it's a
   single deterministic render, not a live interactive map being
   rasterized after the fact (which is what caused the parcel
   outline to appear/disappear inconsistently before).
   ============================================================ */

document.getElementById("printBtn").addEventListener("click", () => window.print());

const TILE_SIZE = 256;
const SUBDOMAINS = ["a", "b", "c", "d"];

const raw = sessionStorage.getItem("selectedParcel");

if (!raw) {
  document.getElementById("reportSheet").innerHTML =
    "<p>No parcel selected. <a href='index.html'>Go back and click a parcel on the map.</a></p>";
} else {
  const feature = JSON.parse(raw);
  const p = feature.properties;

  // ---- Header block ----
  document.getElementById("r-apn").textContent = "APN " + (p.APN ?? "—");
  document.getElementById("r-addr").textContent =
    [p.SitusFormatted1, p.SitusFormatted2].filter(Boolean).join(", ") || "—";

  // ---- Summary table: label -> field key, same order/labels as the docx template ----
  const FIELD_ROWS = [
    ["Building Is Primary", "BuildingIsPrimary"],
    ["Building Is Secondary", "BuildingIsSecondary"],
    ["Primary Baths", "BuildingPrimaryBaths"],
    ["Primary Bedrooms", "BuildingPrimaryBedRooms"],
    ["Primary Building Count", "BuildingPrimaryCount"],
    ["Primary Half Baths", "BuildingPrimaryHalfBaths"],
    ["Primary Building Size (sq ft)", "BuildingPrimarySize"],
    ["Primary Year Built", "BuildingPrimaryYearBuilt"],
    ["Secondary Building Count", "BuildingSecondaryCount"],
    ["Secondary Garage Attached", "BuildingSecondaryGrgeAttached"],
    ["Secondary Garage Detached", "BuildingSecondaryGrgeDetached"],
    ["Current Document Date", "CurrentDocDate"],
    ["Current Document Number", "CurrentDocNum"],
    ["Land Size (Acres)", "LandSizeAcres"],
    ["Latitude", "Lat"],
    ["Longitude", "Long"],
    ["Situs Address", "SitusFormatted1"],
    ["Situs City / State", "SitusFormatted2"],
    ["Use Code Description", "UseCodeDescription"],
    ["Total Land + Improvement Value", "Value601TotalLI"]
  ];

  const tbody = document.getElementById("summaryTable");
  FIELD_ROWS.forEach(([label, key]) => {
    let val = p[key];
    if (key === "Value601TotalLI" && val != null && val !== "") val = "$" + Number(val).toLocaleString();
    if (val === undefined || val === null || val === "") val = "—";
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${label}</td><td>${val}</td>`;
    tbody.appendChild(tr);
  });

  // ---- Map snapshots ----
  drawStaticSnapshot({
    frameId: "mapFrameStreet",
    feature,
    tileTemplate: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png"
  });

  drawStaticSnapshot({
    frameId: "mapFrameSat",
    feature,
    tileTemplate: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
  });
}

/* ---------------- Web Mercator tile-stitching snapshot ---------------- */

function lonLatToWorldPixel(lon, lat, zoom) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * scale;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function geometryBounds(geometry) {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  const consume = (ring) => ring.forEach(([lon, lat]) => {
    west = Math.min(west, lon); east = Math.max(east, lon);
    south = Math.min(south, lat); north = Math.max(north, lat);
  });
  if (geometry.type === "Polygon") geometry.coordinates.forEach(consume);
  else if (geometry.type === "MultiPolygon") geometry.coordinates.forEach((poly) => poly.forEach(consume));
  return { west, south, east, north };
}

function toPolygonRings(geometry) {
  if (geometry.type === "Polygon") return geometry.coordinates;
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat();
  return [];
}

function pickZoom(bounds, canvasW, canvasH, padding) {
  const targetW = canvasW - padding * 2;
  const targetH = canvasH - padding * 2;
  for (let z = 21; z >= 0; z--) {
    const nw = lonLatToWorldPixel(bounds.west, bounds.north, z);
    const se = lonLatToWorldPixel(bounds.east, bounds.south, z);
    if (Math.abs(se.x - nw.x) <= targetW && Math.abs(se.y - nw.y) <= targetH) return z;
  }
  return 0;
}

function tileUrlFor(template, z, x, y, subdomainIndex) {
  return template
    .replace("{s}", SUBDOMAINS[subdomainIndex % SUBDOMAINS.length])
    .replace("{z}", z)
    .replace("{x}", x)
    .replace("{y}", y);
}

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null); // missing tile — leave that cell blank rather than failing the whole snapshot
    img.src = url;
  });
}

async function drawStaticSnapshot({ frameId, feature, tileTemplate, width = 672, height = 518, padding = 50 }) {
  const frame = document.getElementById(frameId);

  const bounds = geometryBounds(feature.geometry);
  if (!isFinite(bounds.west)) {
    frame.innerHTML = '<span class="placeholder">No geometry on this parcel</span>';
    return;
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#eeeeee";
  ctx.fillRect(0, 0, width, height);

  const zoom = pickZoom(bounds, width, height, padding);
  const centerPx = lonLatToWorldPixel((bounds.west + bounds.east) / 2, (bounds.north + bounds.south) / 2, zoom);
  const originX = centerPx.x - width / 2;
  const originY = centerPx.y - height / 2;

  const maxTileIndex = Math.pow(2, zoom) - 1;
  const tileXMin = Math.floor(originX / TILE_SIZE);
  const tileXMax = Math.floor((originX + width) / TILE_SIZE);
  const tileYMin = Math.floor(originY / TILE_SIZE);
  const tileYMax = Math.floor((originY + height) / TILE_SIZE);

  const loads = [];
  let counter = 0;
  for (let tx = tileXMin; tx <= tileXMax; tx++) {
    for (let ty = tileYMin; ty <= tileYMax; ty++) {
      if (tx < 0 || ty < 0 || tx > maxTileIndex || ty > maxTileIndex) continue;
      const url = tileUrlFor(tileTemplate, zoom, tx, ty, counter++);
      const dx = tx * TILE_SIZE - originX;
      const dy = ty * TILE_SIZE - originY;
      loads.push(loadImage(url).then((img) => {
        if (img) ctx.drawImage(img, dx, dy, TILE_SIZE, TILE_SIZE);
      }));
    }
  }
  await Promise.all(loads);

  // Parcel outline, drawn last so it always sits on top of the tiles.
  ctx.strokeStyle = "#b5542a";
  ctx.fillStyle = "rgba(181,84,42,0.18)";
  ctx.lineWidth = 3;
  toPolygonRings(feature.geometry).forEach((ring) => {
    ctx.beginPath();
    ring.forEach(([lon, lat], i) => {
      const wp = lonLatToWorldPixel(lon, lat, zoom);
      const x = wp.x - originX;
      const y = wp.y - originY;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  frame.innerHTML = "";
  frame.appendChild(canvas);
}
