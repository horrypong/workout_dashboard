const OVERLAYS = {
  ele: { label: "Altitude", axis: "Altitude (m)", color: "#fd7121", fill: true },
  speed: { label: "Speed", axis: "Speed (km/h)", color: "#0f7a6a" },
  pace: { label: "Pace", axis: "Pace (min/km)", color: "#8a5a00" },
  hr: { label: "Heart rate", axis: "Heart rate (bpm)", color: "#9b2335" },
  ascent: { label: "Ascent speed", axis: "Ascent (m/min)", color: "#5c4d8a" },
  descent: { label: "Descent speed", axis: "Descent (m/min)", color: "#6f675d" },
  temp: { label: "Temperature", axis: "Temperature (°C)", color: "#c9862a" },
};

const DEFAULT_ACTIVITY_COLOR = "#fd7121";
const BENCHMARK_COLOR = "#b64022";
const ACTIVITY_COLOR_PALETTE = [
  "#fd7121", "#3399ff", "#1d4e89", "#b64022", "#c9862a",
  "#9b2335", "#5c4d8a", "#0f7a6a", "#e11d48", "#1c1915",
];

function parseColorToRgb(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  let match = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (match) {
    let hex = match[1];
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }
  match = text.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+\s*)?\)$/i)
    || text.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
  if (match) {
    const r = Number(match[1]);
    const g = Number(match[2]);
    const b = Number(match[3]);
    if ([r, g, b].some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return null;
    return { r, g, b };
  }
  return null;
}

function normalizeColor(value) {
  const rgb = parseColorToRgb(value);
  if (!rgb) return null;
  const hex = (n) => n.toString(16).padStart(2, "0");
  return `#${hex(rgb.r)}${hex(rgb.g)}${hex(rgb.b)}`;
}

function activityColor() {
  return normalizeColor(state.settings && state.settings.activity_color) || DEFAULT_ACTIVITY_COLOR;
}

function activityColorRgba(alpha) {
  const rgb = parseColorToRgb(activityColor()) || parseColorToRgb(DEFAULT_ACTIVITY_COLOR);
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function activityColorDeep() {
  const rgb = parseColorToRgb(activityColor()) || parseColorToRgb(DEFAULT_ACTIVITY_COLOR);
  const shade = (n) => Math.max(0, Math.round(n * 0.78));
  const hex = (n) => n.toString(16).padStart(2, "0");
  return `#${hex(shade(rgb.r))}${hex(shade(rgb.g))}${hex(shade(rgb.b))}`;
}

function applyActivityColor(settings) {
  const source = settings || state.settings;
  const normalized = normalizeColor(source && source.activity_color) || DEFAULT_ACTIVITY_COLOR;
  if (source) source.activity_color = normalized;
  if (state.settings && state.settings !== source) state.settings.activity_color = normalized;
  document.documentElement.style.setProperty("--line", normalized);
  document.documentElement.style.setProperty("--line-deep", activityColorDeep());
  OVERLAYS.ele.color = normalized;
  syncActivityColorControls(normalized);
  if (state.density) state.density.redraw();
  if (state.segmentDensity) state.segmentDensity.redraw();
  if (state.routeId) drawRouteLines();
  if (state.segmentPins && state.segmentPins.length) drawSegmentPins();
  if (state.chart) drawChart();
}

const PACK_PROCESSING_TIPS = {
  grid: "Spatial index cell size from the last convert. Used for pin search candidates; change only by re-converting.",
  simplify: "Polyline simplification tolerance from the last convert (map line detail).",
  sample: "Along-track sample spacing from the last convert (pin-matching accuracy).",
  series: "Max series points stored per activity for charts and segments.",
  points: "Minimum GPS points required for an activity to be kept at convert time.",
  distance: "Minimum GPS path length required for an activity to be kept at convert time.",
  timezone: "Local IANA timezone used for activity dates and filename timestamps at convert time.",
};

const RANGE_SPECS = [
  { key: "dist", unit: "km", step: 0.1, digits: 1, read: (activity) => (activity.distance_m == null ? null : activity.distance_m / 1000) },
  { key: "dur", unit: "min", step: 1, digits: 0, read: (activity) => (activity.duration_s == null ? null : activity.duration_s / 60) },
  { key: "asc", unit: "m", step: 1, digits: 0, read: (activity) => activity.ascent_m },
  { key: "desc", unit: "m", step: 1, digits: 0, read: (activity) => activity.descent_m },
  { key: "temp", unit: "°C", step: 0.5, digits: 1, read: (activity) => activity.avg_temp_c },
  { key: "hr", unit: "bpm", step: 1, digits: 0, read: (activity) => activity.avg_hr },
];

const SEGDIST_SPEC = {
  key: "segdist",
  unit: "km",
  step: 0.1,
  digits: 1,
  read: (row) => (row.segment_distance_m == null ? null : row.segment_distance_m / 1000),
};

const state = {
  settings: null,
  user: null,
  activities: [],
  byId: new Map(),
  enabledTypes: new Set(),
  pins: [],
  pinIds: null,
  queryToken: 0,
  sortKey: "date",
  sortDir: "desc",
  resultsPage: 1,
  routeId: null,
  routeReturnView: null,
  series: null,
  similars: [],
  compareId: null,
  compareSeries: null,
  compareReversed: false,
  overlays: ["ele"],
  chart: null,
  map: null,
  density: null,
  routeLine: null,
  compareLine: null,
  cursor: null,
  compareCursor: null,
  indexing: false,
  polylinesLoaded: false,
  polylinesLoading: false,
  pollTimer: null,
  queryTimer: null,
  rangeTouched: {},
  pendingSegdist: null,
  filterTimer: null,
  view: "activity",
  segmentPins: [],
  segmentEfforts: null,
  segmentLoading: false,
  segmentTimer: null,
  segmentMap: null,
  segmentDensity: null,
  segmentLine: null,
  segmentMarkers: [],
  savedSegments: [],
  savedSegmentQuery: "",
  savedSegmentPage: 1,
  loadedSegmentId: null,
  segmentSortKey: "segment_duration_s",
  segmentSortDir: "asc",
  segmentComposerOpen: false,
  authenticated: false,
  publicRead: false,
  benchMetric: "pace",
};

const $ = (id) => document.getElementById(id);

const WD_BASE = (typeof window !== "undefined" && window.WD_BASE != null)
  ? String(window.WD_BASE).replace(/\/$/, "")
  : "";

function apiUrl(path) {
  if (!path) return WD_BASE || "/";
  if (path.charAt(0) !== "/") path = `/${path}`;
  return `${WD_BASE}${path}`;
}

const _fetch = window.fetch.bind(window);
window.fetch = (input, init = {}) => {
  const next = Object.assign({ credentials: "same-origin" }, init);
  if (typeof input === "string" && input.indexOf("/api/") === 0) {
    input = apiUrl(input);
  }
  return _fetch(input, next);
};

function todayISODate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function constrainDateInputs() {
  const max = todayISODate();
  const from = $("date-from");
  const to = $("date-to");
  if (!from || !to) return;
  from.max = max;
  to.max = max;
  if (from.value && from.value > max) from.value = max;
  if (to.value && to.value > max) to.value = max;
}

function formatDuration(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return "—";
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatPace(minPerKm) {
  if (minPerKm == null || !Number.isFinite(minPerKm)) return "—";
  let minutes = Math.floor(minPerKm);
  let seconds = Math.round((minPerKm - minutes) * 60);
  if (seconds === 60) {
    minutes += 1;
    seconds = 0;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function formatKm(meters) {
  if (meters == null) return "—";
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatSpeed(mps) {
  if (mps == null) return "—";
  return `${(mps * 3.6).toFixed(1)} km/h`;
}

function formatType(value) {
  return String(value || "activity").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function decodePolyline(encoded) {
  const factor = 1e5;
  let index = 0;
  let lat = 0;
  let lon = 0;
  const coords = [];
  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    result = 0;
    shift = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lon += result & 1 ? ~(result >> 1) : result >> 1;
    coords.push([lat / factor, lon / factor]);
  }
  return coords;
}

function latlngsFor(activity) {
  if (!activity || !activity.polyline) return activity && activity._latlngs ? activity._latlngs : [];
  if (!activity._latlngs) activity._latlngs = decodePolyline(activity.polyline || "");
  return activity._latlngs;
}

function applyPolyline(activity, polyline) {
  if (!activity || polyline == null || polyline === "") return;
  activity.polyline = polyline;
  delete activity._latlngs;
  delete activity._start;
}

function mergePolylineFromDetail(detail) {
  if (!detail || !detail.id || !detail.polyline) return;
  const activity = state.byId.get(detail.id);
  if (activity) applyPolyline(activity, detail.polyline);
}

function snapBound(value, step, direction) {
  const snapped = direction < 0
    ? Math.floor((value + 1e-9) / step) * step
    : Math.ceil((value - 1e-9) / step) * step;
  return Number(snapped.toFixed(4));
}

function formatBound(spec, value) {
  if (spec.key === "dur") return formatDuration(Math.round(value * 60));
  const shown = spec.digits === 0 ? String(Math.round(value)) : value.toFixed(spec.digits);
  return `${shown} ${spec.unit}`;
}

function formatBoundInput(spec, value) {
  if (spec.key === "dur") return formatDuration(Math.round(value * 60));
  return spec.digits === 0 ? String(Math.round(value)) : value.toFixed(spec.digits);
}

function parseDurationToMinutes(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  if (/^\d+(\.\d+)?$/.test(raw)) return Number(raw);
  const parts = raw.split(":").map((bit) => Number(bit));
  if (parts.some((bit) => !Number.isFinite(bit))) return null;
  if (parts.length === 3) return parts[0] * 60 + parts[1] + parts[2] / 60;
  if (parts.length === 2) return parts[0] + parts[1] / 60;
  return null;
}

function parseBoundInput(spec, text) {
  if (spec.key === "dur") return parseDurationToMinutes(text);
  const value = Number(String(text || "").trim());
  return Number.isFinite(value) ? value : null;
}

function sliderSpan(key) {
  const minEl = $(`${key}-min`);
  const maxEl = $(`${key}-max`);
  const lo = Number(minEl.value);
  const hi = Number(maxEl.value);
  const step = Number(minEl.step) || 1;
  const open = Math.abs(lo - Number(minEl.min)) <= step / 2
    && Math.abs(hi - Number(maxEl.max)) <= step / 2;
  return open ? { min: null, max: null } : { min: lo, max: hi };
}

function paintRange(spec) {
  const minEl = $(`${spec.key}-min`);
  const maxEl = $(`${spec.key}-max`);
  const lo = Number(minEl.value);
  const hi = Number(maxEl.value);
  const boundMin = Number(minEl.min);
  const boundMax = Number(maxEl.max);
  const span = boundMax - boundMin || 1;
  const dual = $(`${spec.key}-dual`);
  dual.style.setProperty("--lo", `${((lo - boundMin) / span) * 100}%`);
  dual.style.setProperty("--hi", `${((hi - boundMin) / span) * 100}%`);
  const loInput = $(`${spec.key}-lo-input`);
  const hiInput = $(`${spec.key}-hi-input`);
  if (loInput && document.activeElement !== loInput) loInput.value = formatBoundInput(spec, lo);
  if (hiInput && document.activeElement !== hiInput) hiInput.value = formatBoundInput(spec, hi);
}

function commitRangeInput(spec, which) {
  const minEl = $(`${spec.key}-min`);
  const maxEl = $(`${spec.key}-max`);
  const loInput = $(`${spec.key}-lo-input`);
  const hiInput = $(`${spec.key}-hi-input`);
  const boundMin = Number(minEl.min);
  const boundMax = Number(maxEl.max);
  let lo = parseBoundInput(spec, loInput.value);
  let hi = parseBoundInput(spec, hiInput.value);
  if (lo == null) lo = Number(minEl.value);
  if (hi == null) hi = Number(maxEl.value);
  lo = Math.min(Math.max(lo, boundMin), boundMax);
  hi = Math.min(Math.max(hi, boundMin), boundMax);
  if (which === "lo" && lo > hi) lo = hi;
  if (which === "hi" && hi < lo) hi = lo;
  if (lo > hi) {
    if (which === "lo") lo = hi;
    else hi = lo;
  }
  minEl.value = String(lo);
  maxEl.value = String(hi);
  const step = Number(minEl.step) || 1;
  const open = Math.abs(lo - boundMin) <= step / 2 && Math.abs(hi - boundMax) <= step / 2;
  state.rangeTouched[spec.key] = !open;
  paintRange(spec);
  clearTimeout(state.filterTimer);
  if (spec.key === "segdist") {
    state.filterTimer = setTimeout(() => {
      renderSegmentTable();
      if (state.view === "segment") updateStatus();
    }, 80);
    return;
  }
  state.filterTimer = setTimeout(() => {
    state.resultsPage = 1;
    refreshView();
  }, 80);
}

function syncRangeBounds() {
  for (const spec of RANGE_SPECS) {
    const values = state.activities.map(spec.read).filter((value) => value != null && Number.isFinite(value));
    let boundMin = values.length ? snapBound(Math.min(...values), spec.step, -1) : 0;
    let boundMax = values.length ? snapBound(Math.max(...values), spec.step, 1) : spec.step;
    if (boundMax <= boundMin) boundMax = Number((boundMin + spec.step).toFixed(4));
    const minEl = $(`${spec.key}-min`);
    const maxEl = $(`${spec.key}-max`);
    minEl.step = maxEl.step = String(spec.step);
    minEl.min = maxEl.min = String(boundMin);
    minEl.max = maxEl.max = String(boundMax);
    if (!state.rangeTouched[spec.key]) {
      minEl.value = String(boundMin);
      maxEl.value = String(boundMax);
    } else {
      const lo = Math.min(Math.max(Number(minEl.value), boundMin), boundMax);
      const hi = Math.min(Math.max(Number(maxEl.value), boundMin), boundMax);
      minEl.value = String(Math.min(lo, hi));
      maxEl.value = String(Math.max(lo, hi));
    }
    paintRange(spec);
  }
}

function onRangeInput(spec, event) {
  const minEl = $(`${spec.key}-min`);
  const maxEl = $(`${spec.key}-max`);
  if (Number(minEl.value) > Number(maxEl.value)) {
    if (event.target === minEl) minEl.value = maxEl.value;
    else maxEl.value = minEl.value;
  }
  event.target.style.zIndex = "4";
  (event.target === minEl ? maxEl : minEl).style.zIndex = "";
  const step = Number(minEl.step) || 1;
  const open = Math.abs(Number(minEl.value) - Number(minEl.min)) <= step / 2
    && Math.abs(Number(maxEl.value) - Number(maxEl.max)) <= step / 2;
  state.rangeTouched[spec.key] = !open;
  paintRange(spec);
  clearTimeout(state.filterTimer);
  if (spec.key === "segdist") {
    state.filterTimer = setTimeout(() => {
      renderSegmentTable();
      if (state.view === "segment") updateStatus();
    }, 80);
    return;
  }
  state.filterTimer = setTimeout(() => {
    state.resultsPage = 1;
    refreshView();
  }, 80);
}

function defaultActivityName(activity) {
  const date = activity && activity.date ? String(activity.date) : "";
  const type = formatType(activity && (activity.type || activity.activity_type));
  return [date, type].filter(Boolean).join(" ");
}

function activityDisplayName(activity) {
  if (!activity) return "";
  const custom = activity.name != null ? String(activity.name).trim() : "";
  return custom || defaultActivityName(activity);
}

function activityUserDescription(activity) {
  if (!activity) return "";
  if (activity.user_description != null) return String(activity.user_description);
  return "";
}

function typeFilterInputs() {
  return [...document.querySelectorAll("#type-list input.type-option")];
}

function syncTypeAllCheckbox() {
  const all = $("type-all");
  if (!all) return;
  const inputs = typeFilterInputs();
  if (!inputs.length) {
    all.checked = false;
    all.indeterminate = false;
    return;
  }
  const checked = inputs.filter((input) => input.checked).length;
  all.checked = checked === inputs.length;
  all.indeterminate = checked > 0 && checked < inputs.length;
}

function readFilters() {
  const types = new Set();
  typeFilterInputs().forEach((input) => {
    if (input.checked) types.add(input.value);
  });
  const dist = sliderSpan("dist");
  const dur = sliderSpan("dur");
  const asc = sliderSpan("asc");
  const desc = sliderSpan("desc");
  const temp = sliderSpan("temp");
  const hr = sliderSpan("hr");
  const searchEl = $("filter-search");
  return {
    dateFrom: $("date-from").value,
    dateTo: $("date-to").value,
    search: searchEl ? searchEl.value.trim().toLowerCase() : "",
    distMin: dist.min,
    distMax: dist.max,
    durMin: dur.min,
    durMax: dur.max,
    ascMin: asc.min,
    ascMax: asc.max,
    descMin: desc.min,
    descMax: desc.max,
    tempMin: temp.min,
    tempMax: temp.max,
    hrMin: hr.min,
    hrMax: hr.max,
    types,
  };
}

function passesAttributes(activity, filters) {
  if (filters.search) {
    const haystack = [
      activityDisplayName(activity),
      activityUserDescription(activity),
      activity.description,
    ].filter(Boolean).join(" ").toLowerCase();
    const tokens = filters.search.split(/\s+/).filter(Boolean);
    if (tokens.some((token) => !haystack.includes(token))) return false;
  }
  if (filters.dateFrom && (activity.date || "") < filters.dateFrom) return false;
  if (filters.dateTo && (activity.date || "") > filters.dateTo) return false;
  const km = (activity.distance_m || 0) / 1000;
  if (filters.distMin != null && km < filters.distMin) return false;
  if (filters.distMax != null && km > filters.distMax) return false;
  const minutes = (activity.duration_s || 0) / 60;
  if (filters.durMin != null && minutes < filters.durMin) return false;
  if (filters.durMax != null && minutes > filters.durMax) return false;
  if (typeFilterInputs().length && !filters.types.has(activity.type)) return false;
  if (filters.ascMin != null && (activity.ascent_m == null || activity.ascent_m < filters.ascMin)) return false;
  if (filters.ascMax != null && (activity.ascent_m == null || activity.ascent_m > filters.ascMax)) return false;
  if (filters.descMin != null && (activity.descent_m == null || activity.descent_m < filters.descMin)) return false;
  if (filters.descMax != null && (activity.descent_m == null || activity.descent_m > filters.descMax)) return false;
  if (filters.tempMin != null || filters.tempMax != null) {
    if (activity.avg_temp_c == null) return false;
    if (filters.tempMin != null && activity.avg_temp_c < filters.tempMin) return false;
    if (filters.tempMax != null && activity.avg_temp_c > filters.tempMax) return false;
  }
  if (filters.hrMin != null || filters.hrMax != null) {
    if (activity.avg_hr == null) return false;
    if (filters.hrMin != null && activity.avg_hr < filters.hrMin) return false;
    if (filters.hrMax != null && activity.avg_hr > filters.hrMax) return false;
  }
  return true;
}

function visibleActivities() {
  const filters = readFilters();
  return state.activities.filter((activity) => {
    if (!passesAttributes(activity, filters)) return false;
    if (state.pinIds && !state.pinIds.has(activity.id)) return false;
    return true;
  });
}

/** Below this zoom, show city pins instead of density tracks (country / wide map). */
const DENSITY_MIN_ZOOM = 9;
const CITY_CLUSTER_DEG = 0.25;

function activityStart(activity) {
  if (activity._start) return activity._start;
  if (activity.start_lat != null && activity.start_lon != null) {
    activity._start = [Number(activity.start_lat), Number(activity.start_lon)];
    return activity._start;
  }
  const coords = latlngsFor(activity);
  activity._start = coords.length ? coords[0] : null;
  return activity._start;
}

function clusterActivitiesByCity(activities) {
  const buckets = new Map();
  for (const activity of activities) {
    const start = activityStart(activity);
    if (!start) continue;
    const lat = start[0];
    const lng = start[1];
    const key = `${Math.round(lat / CITY_CLUSTER_DEG)}:${Math.round(lng / CITY_CLUSTER_DEG)}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { sumLat: 0, sumLng: 0, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.sumLat += lat;
    bucket.sumLng += lng;
    bucket.count += 1;
  }
  return [...buckets.values()].map((bucket) => ({
    lat: bucket.sumLat / bucket.count,
    lng: bucket.sumLng / bucket.count,
    count: bucket.count,
  }));
}

function syncMapLegend(mapContainer, cityMode) {
  const wrap = mapContainer && mapContainer.closest(".map-wrap");
  const legend = wrap && wrap.querySelector(".legend");
  if (!legend) return;
  legend.textContent = cityMode
    ? "Pins mark cities with activities. Click a pin to zoom in."
    : "Thicker lines are stretches you repeat.";
}

function createDensityLayer(map) {
  const Density = L.Layer.extend({
    onAdd(target) {
      this._map = target;
      this._canvas = L.DomUtil.create("canvas", "density-canvas");
      target.getPane("overlayPane").appendChild(this._canvas);
      this._cityLayer = L.layerGroup().addTo(target);
      this._redraw = () => this.redraw();
      target.on("moveend zoomend viewreset resize", this._redraw);
      this.redraw();
    },
    onRemove(target) {
      target.off("moveend zoomend viewreset resize", this._redraw);
      if (this._canvas) L.DomUtil.remove(this._canvas);
      if (this._cityLayer) {
        target.removeLayer(this._cityLayer);
        this._cityLayer = null;
      }
    },
    clearCityPins() {
      if (this._cityLayer) this._cityLayer.clearLayers();
    },
    syncCityPins(activities) {
      this.clearCityPins();
      if (!this._map || !this._cityLayer) return;
      for (const cluster of clusterActivitiesByCity(activities)) {
        const marker = L.circleMarker([cluster.lat, cluster.lng], {
          radius: 7,
          color: "#faf7f2",
          weight: 2,
          fillColor: activityColor(),
          fillOpacity: 1,
          opacity: 1,
          interactive: true,
        });
        marker.on("click", (event) => {
          L.DomEvent.stopPropagation(event);
          this._map.setView([cluster.lat, cluster.lng], DENSITY_MIN_ZOOM);
        });
        this._cityLayer.addLayer(marker);
      }
    },
    redraw() {
      if (!this._map || !this._canvas) return;
      const target = this._map;
      const size = target.getSize();
      const ratio = window.devicePixelRatio || 1;
      L.DomUtil.setPosition(this._canvas, target.containerPointToLayerPoint([0, 0]));
      this._canvas.width = Math.max(1, size.x * ratio);
      this._canvas.height = Math.max(1, size.y * ratio);
      this._canvas.style.width = `${size.x}px`;
      this._canvas.style.height = `${size.y}px`;
      const ctx = this._canvas.getContext("2d");
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);

      if (this._paused && this._paused()) {
        this._cityMode = false;
        this._citySource = null;
        this.clearCityPins();
        syncMapLegend(target.getContainer(), false);
        return;
      }

      const activities = this._activities || [];
      const cityMode = target.getZoom() < DENSITY_MIN_ZOOM;
      syncMapLegend(target.getContainer(), cityMode);
      if (cityMode) {
        this._cityMode = true;
        this.syncCityPins(activities);
        return;
      }

      this._cityMode = false;
      this.clearCityPins();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const cell = 8;
      const edges = new Map();
      const bounds = target.getBounds().pad(0.2);
      for (const activity of activities) {
        const coords = latlngsFor(activity);
        let previous = null;
        for (const coord of coords) {
          if (!bounds.contains(coord)) {
            previous = null;
            continue;
          }
          const point = target.latLngToContainerPoint(coord);
          const qx = Math.round(point.x / cell) * cell;
          const qy = Math.round(point.y / cell) * cell;
          if (previous && (previous.x !== qx || previous.y !== qy)) {
            const forward = previous.x < qx || (previous.x === qx && previous.y <= qy);
            const key = forward ? `${previous.x},${previous.y}|${qx},${qy}` : `${qx},${qy}|${previous.x},${previous.y}`;
            edges.set(key, (edges.get(key) || 0) + 1);
          }
          previous = { x: qx, y: qy };
        }
      }
      const drawn = [...edges.entries()].sort((a, b) => a[1] - b[1]);
      for (const [key, count] of drawn) {
        const [start, end] = key.split("|");
        const [x1, y1] = start.split(",").map(Number);
        const [x2, y2] = end.split(",").map(Number);
        ctx.beginPath();
        ctx.lineWidth = Math.min(14, 1.2 + Math.log2(count) * 1.9);
        if (count > 6) {
          const deep = parseColorToRgb(activityColorDeep());
          ctx.strokeStyle = `rgba(${deep.r}, ${deep.g}, ${deep.b}, 0.95)`;
        } else {
          ctx.strokeStyle = activityColorRgba(0.82);
        }
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    },
  });
  const layer = new Density();
  layer.addTo(map);
  return layer;
}

function setupMap() {
  const center = state.settings.center;
  if (L.Icon && L.Icon.Default) {
    L.Icon.Default.imagePath = apiUrl("/assets/vendor/leaflet/images/");
  }
  state.map = L.map("map", { zoomControl: true, doubleClickZoom: true }).setView(center, state.settings.zoom);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(state.map);

  state.density = createDensityLayer(state.map);
  state.density._paused = () => Boolean(state.routeId);

  let clickTimer = null;
  state.map.on("click", (event) => {
    if (state.routeId) return;
    if (clickTimer) clearTimeout(clickTimer);
    const latlng = event.latlng;
    clickTimer = setTimeout(() => {
      clickTimer = null;
      addPin(latlng);
    }, 280);
  });
  state.map.on("dblclick", () => {
    if (clickTimer) clearTimeout(clickTimer);
    clickTimer = null;
  });
}

function addPin(latlng) {
  const pin = {
    id: `${Date.now()}-${state.pins.length}`,
    lat: latlng.lat,
    lng: latlng.lng,
  };
  pin.circle = L.circle(latlng, {
    radius: state.settings.click_radius_m,
    color: "#b64022",
    weight: 1,
    fillColor: "#b64022",
    fillOpacity: 0.08,
  }).addTo(state.map);
  pin.marker = L.circleMarker(latlng, {
    radius: 7,
    color: "#b64022",
    weight: 2,
    fillColor: "#faf7f2",
    fillOpacity: 1,
  }).addTo(state.map);
  pin.marker.on("click", (event) => {
    L.DomEvent.stopPropagation(event);
    removePin(pin.id);
  });
  state.pins.push(pin);
  renderPins();
  scheduleQuery();
}

function removePin(id) {
  const index = state.pins.findIndex((pin) => pin.id === id);
  if (index < 0) return;
  const [pin] = state.pins.splice(index, 1);
  state.map.removeLayer(pin.marker);
  state.map.removeLayer(pin.circle);
  renderPins();
  if (!state.pins.length) {
    showAllActivities();
    return;
  }
  // Ask again immediately. A workout only has to pass the pins that are still down,
  // so the map can gain activities. The new request also retires any older reply.
  clearTimeout(state.queryTimer);
  state.queryTimer = null;
  runQuery(state.queryToken += 1);
}

function clearPins() {
  for (const pin of state.pins) {
    state.map.removeLayer(pin.marker);
    state.map.removeLayer(pin.circle);
  }
  state.pins = [];
  showAllActivities();
}

function showAllActivities() {
  clearTimeout(state.queryTimer);
  state.queryTimer = null;
  state.queryToken += 1;
  state.pinIds = null;
  state.resultsPage = 1;
  renderPins();
  refreshView();
}

function renderPins() {
  const list = $("pin-list");
  list.replaceChildren();
  state.pins.forEach((pin, index) => {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${index + 1}. ${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "text-button";
    button.textContent = "Remove";
    button.addEventListener("click", () => removePin(pin.id));
    item.append(label, button);
    list.append(item);
  });
}

function scheduleQuery() {
  clearTimeout(state.queryTimer);
  const token = (state.queryToken += 1);
  state.queryTimer = setTimeout(() => runQuery(token), 200);
}

async function runQuery(token) {
  if (token !== state.queryToken) return;
  if (!state.pins.length) {
    state.pinIds = null;
    state.resultsPage = 1;
    refreshView();
    return;
  }
  const response = await fetch("/api/query", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      points: state.pins.map((pin) => ({ lat: pin.lat, lon: pin.lng })),
      radius_m: state.settings.click_radius_m,
    }),
  });
  if (token !== state.queryToken || !state.pins.length) return;
  if (!response.ok) return;
  const payload = await response.json();
  if (token !== state.queryToken || !state.pins.length) return;
  state.pinIds = new Set(payload.ids || []);
  state.resultsPage = 1;
  refreshView();
}

function ensureSegmentMap() {
  if (state.segmentMap || !state.settings) return;
  const center = state.settings.center;
  state.segmentMap = L.map("segment-map", { zoomControl: true, doubleClickZoom: true }).setView(center, state.settings.zoom);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(state.segmentMap);
  state.segmentDensity = createDensityLayer(state.segmentMap);
  let clickTimer = null;
  state.segmentMap.on("click", (event) => {
    if (clickTimer) clearTimeout(clickTimer);
    const latlng = event.latlng;
    clickTimer = setTimeout(() => {
      clickTimer = null;
      addSegmentPin(latlng);
    }, 280);
  });
  state.segmentMap.on("dblclick", () => {
    if (clickTimer) clearTimeout(clickTimer);
    clickTimer = null;
  });
  refreshSegment();
}

function addSegmentPin(latlng) {
  state.loadedSegmentId = null;
  state.segmentPins.push({
    id: `${Date.now()}-${state.segmentPins.length}`,
    lat: latlng.lat,
    lng: latlng.lng,
  });
  drawSegmentPins();
  scheduleSegmentQuery();
  renderSavedSegments();
  syncSegmentComposer();
  updateSegmentResultsHeading();
}

function removeSegmentPin(id) {
  const index = state.segmentPins.findIndex((pin) => pin.id === id);
  if (index < 0) return;
  state.loadedSegmentId = null;
  state.segmentPins.splice(index, 1);
  drawSegmentPins();
  scheduleSegmentQuery();
  renderSavedSegments();
  syncSegmentComposer();
  updateSegmentResultsHeading();
}

function clearSegmentPins() {
  state.segmentPins = [];
  state.segmentEfforts = null;
  state.segmentLoading = false;
  state.loadedSegmentId = null;
  state.segmentComposerOpen = false;
  resetSegmentComposerFields();
  showSegmentNote("");
  drawSegmentPins();
  refreshSegment();
  syncSegmentComposer();
  updateSegmentResultsHeading();
}

function resetSegmentComposerFields() {
  if ($("segment-name")) $("segment-name").value = "";
  if ($("segment-description")) $("segment-description").value = "";
  if ($("segment-save-filters")) $("segment-save-filters").checked = false;
}

function syncSegmentComposer() {
  const addBtn = $("segment-add");
  const mirrorBtn = $("segment-mirror");
  const form = $("segment-save");
  if (!addBtn || !form) return;
  if (state.segmentPins.length < 2) state.segmentComposerOpen = false;
  const canCompose = canWrite() && state.segmentPins.length >= 2;
  addBtn.hidden = !canCompose;
  if (mirrorBtn) mirrorBtn.hidden = state.segmentPins.length < 2;
  if (!canCompose) {
    form.hidden = true;
    addBtn.textContent = "Add";
    addBtn.disabled = false;
    return;
  }
  if (state.segmentComposerOpen) {
    form.hidden = false;
    addBtn.textContent = "Save";
    addBtn.disabled = !$("segment-name").value.trim();
  } else {
    form.hidden = true;
    addBtn.textContent = "Add";
    addBtn.disabled = false;
  }
}

function mirrorSegmentPins() {
  if (state.segmentPins.length < 2) return;
  // A B C → A B C B A (append reverse of all but the finish pin).
  const outbound = state.segmentPins.slice(0, -1).reverse();
  state.loadedSegmentId = null;
  for (const pin of outbound) {
    state.segmentPins.push({
      id: `${Date.now()}-${state.segmentPins.length}-${Math.random().toString(16).slice(2, 6)}`,
      lat: pin.lat,
      lng: pin.lng,
    });
  }
  drawSegmentPins();
  scheduleSegmentQuery();
  renderSavedSegments();
  syncSegmentComposer();
  updateSegmentResultsHeading();
}

function onSegmentAddClick() {
  if (!canWrite() || state.segmentPins.length < 2) return;
  if (!state.segmentComposerOpen) {
    state.segmentComposerOpen = true;
    showSegmentNote("");
    syncSegmentComposer();
    $("segment-name")?.focus();
    return;
  }
  saveCurrentSegment();
}

function updateSegmentResultsHeading() {
  const el = $("segment-results-title");
  if (!el) return;
  const loaded = state.savedSegments.find((segment) => segment.id === state.loadedSegmentId);
  if (loaded) {
    const name = (loaded.name || "").trim() || "this segment";
    const description = (loaded.description || "").trim();
    el.textContent = description ? `Activities on ${name} ${description}` : `Activities on ${name}`;
    return;
  }
  el.textContent = "Activities on this segment";
}

function drawSegmentPins() {
  if (!state.segmentMap) return;
  for (const marker of state.segmentMarkers) state.segmentMap.removeLayer(marker);
  state.segmentMarkers = [];
  if (state.segmentLine) {
    state.segmentMap.removeLayer(state.segmentLine);
    state.segmentLine = null;
  }
  state.segmentPins.forEach((pin, index) => {
    const latlng = [pin.lat, pin.lng];
    const isEnd = index === 0 || index === state.segmentPins.length - 1;
    const circle = L.circle(latlng, {
      radius: state.settings.click_radius_m,
      color: isEnd ? "#b64022" : activityColor(),
      weight: 3,
      fillColor: isEnd ? "#b64022" : activityColor(),
      fillOpacity: 0.22,
      opacity: 0.95,
      interactive: false,
    }).addTo(state.segmentMap);
    const marker = L.marker(latlng, {
      zIndexOffset: 800,
      icon: L.divIcon({
        className: `leaflet-div-icon segment-pin${isEnd ? " segment-pin-end" : ""}`,
        html: String(index + 1),
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      }),
    }).addTo(state.segmentMap);
    marker.on("click", (event) => {
      L.DomEvent.stopPropagation(event);
      removeSegmentPin(pin.id);
    });
    state.segmentMarkers.push(circle, marker);
  });
  // Segment route line only when a saved (user-created) segment is loaded.
  if (state.loadedSegmentId != null && state.segmentPins.length >= 2) {
    const latlngs = state.segmentPins.map((pin) => [pin.lat, pin.lng]);
    const halo = L.polyline(latlngs, {
      color: "#faf7f2",
      weight: 10,
      opacity: 0.95,
      lineCap: "round",
      lineJoin: "round",
      interactive: false,
    }).addTo(state.segmentMap);
    state.segmentLine = L.polyline(latlngs, {
      color: "#b64022",
      weight: 5,
      opacity: 1,
      lineCap: "round",
      lineJoin: "round",
      interactive: false,
    }).addTo(state.segmentMap);
    state.segmentMarkers.push(halo);
  }
  const list = $("segment-pin-list");
  list.replaceChildren();
  state.segmentPins.forEach((pin, index) => {
    const item = document.createElement("li");
    const label = document.createElement("span");
    const role = index === 0 ? "Start" : index === state.segmentPins.length - 1 && state.segmentPins.length > 1 ? "Finish" : "";
    label.textContent = `${index + 1}. ${role ? `${role} ` : ""}${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "text-button";
    button.textContent = "Remove";
    button.addEventListener("click", () => removeSegmentPin(pin.id));
    item.append(label, button);
    list.append(item);
  });
  syncSegmentComposer();
}

function scheduleSegmentQuery() {
  clearTimeout(state.segmentTimer);
  state.segmentTimer = setTimeout(runSegmentQuery, 200);
}

async function runSegmentQuery() {
  const token = (state.segmentToken = (state.segmentToken || 0) + 1);
  if (state.segmentPins.length < 2) {
    state.segmentEfforts = null;
    state.segmentLoading = false;
    refreshSegment();
    return;
  }
  state.segmentLoading = true;
  state.segmentEfforts = null;
  refreshSegment();
  const response = await fetch("/api/segment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      points: state.segmentPins.map((pin) => ({ lat: pin.lat, lon: pin.lng })),
      radius_m: state.settings.click_radius_m,
    }),
  });
  if (token !== state.segmentToken) return;
  state.segmentLoading = false;
  if (!response.ok) {
    state.segmentEfforts = [];
    refreshSegment();
    return;
  }
  const payload = await response.json();
  if (token !== state.segmentToken) return;
  state.segmentEfforts = payload.efforts || [];
  refreshSegment();
}

function segmentRows() {
  if (!state.segmentEfforts) return [];
  const filters = readFilters();
  const seg = sliderSpan("segdist");
  const rows = [];
  for (const effort of state.segmentEfforts) {
    const activity = state.byId.get(effort.id);
    if (!activity || !passesAttributes(activity, filters)) continue;
    const km = SEGDIST_SPEC.read(effort);
    if (seg.min != null && (km == null || km < seg.min)) continue;
    if (seg.max != null && (km == null || km > seg.max)) continue;
    rows.push(Object.assign({}, activity, effort));
  }
  const key = state.segmentSortKey;
  const dir = state.segmentSortDir;
  rows.sort((left, right) => {
    const primary = compareRows(left, right, key, dir);
    if (primary) return primary;
    if (key !== "segment_duration_s") {
      const byDuration = compareRows(left, right, "segment_duration_s", "asc");
      if (byDuration) return byDuration;
    }
    return String(left.date || "").localeCompare(String(right.date || ""));
  });
  return rows;
}

function syncSegmentDistFilter() {
  const panel = $("segment-dist-filter");
  const enabled = state.segmentPins.length >= 2;
  if (!panel) return;
  panel.hidden = !enabled;
  const inputs = [
    $("segdist-min"), $("segdist-max"),
    $("segdist-lo-input"), $("segdist-hi-input"),
  ];
  inputs.forEach((el) => {
    if (el) el.disabled = !enabled;
  });
  if (!enabled) {
    state.rangeTouched.segdist = false;
    state.pendingSegdist = null;
    return;
  }
  // Placeholder bounds while efforts load would clamp a saved max down to the min.
  if (state.segmentEfforts == null) return;
  const values = state.segmentEfforts
    .map(SEGDIST_SPEC.read)
    .filter((value) => value != null && Number.isFinite(value));
  let boundMin = values.length ? snapBound(Math.min(...values), SEGDIST_SPEC.step, -1) : 0;
  let boundMax = values.length ? snapBound(Math.max(...values), SEGDIST_SPEC.step, 1) : SEGDIST_SPEC.step;
  if (boundMax <= boundMin) boundMax = Number((boundMin + SEGDIST_SPEC.step).toFixed(4));
  const minEl = $("segdist-min");
  const maxEl = $("segdist-max");
  minEl.step = maxEl.step = String(SEGDIST_SPEC.step);
  minEl.min = maxEl.min = String(boundMin);
  minEl.max = maxEl.max = String(boundMax);
  if (state.pendingSegdist) {
    const pair = state.pendingSegdist;
    state.pendingSegdist = null;
    const open = pair[0] == null && pair[1] == null;
    state.rangeTouched.segdist = !open;
    const lo = pair[0] == null ? boundMin : Math.min(Math.max(Number(pair[0]), boundMin), boundMax);
    const hi = pair[1] == null ? boundMax : Math.min(Math.max(Number(pair[1]), boundMin), boundMax);
    minEl.value = String(Math.min(lo, hi));
    maxEl.value = String(Math.max(lo, hi));
  } else if (!state.rangeTouched.segdist) {
    minEl.value = String(boundMin);
    maxEl.value = String(boundMax);
  } else {
    const lo = Math.min(Math.max(Number(minEl.value), boundMin), boundMax);
    const hi = Math.min(Math.max(Number(maxEl.value), boundMin), boundMax);
    minEl.value = String(Math.min(lo, hi));
    maxEl.value = String(Math.max(lo, hi));
  }
  paintRange(SEGDIST_SPEC);
}

function refreshSegment() {
  if (!state.segmentMap) return;
  syncSegmentDistFilter();
  const aimed = state.segmentPins.length >= 2 && state.segmentEfforts;
  state.segmentDensity._activities = aimed ? segmentRows() : attributeActivities();
  state.segmentDensity.redraw();
  renderSegmentTable();
  if (state.view === "segment") updateStatus();
}

function renderSegmentTable() {
  const section = $("segment-results");
  const show = state.segmentPins.length >= 2;
  const changed = section.hidden !== !show;
  section.hidden = !show;
  if (changed && state.segmentMap) setTimeout(() => state.segmentMap.invalidateSize(), 40);
  updateSegmentResultsHeading();
  const rows = segmentRows();
  $("segment-count").textContent = state.segmentLoading
    ? "Searching…"
    : `${rows.length.toLocaleString()} ${rows.length === 1 ? "activity" : "activities"}`;
  const key = state.segmentSortKey;
  const dir = state.segmentSortDir;
  document.querySelectorAll("#segment-table th button").forEach((button) => {
    const selected = button.dataset.sort === key;
    button.setAttribute("aria-sort", selected ? (dir === "asc" ? "ascending" : "descending") : "none");
  });
  const body = $("segment-table").querySelector("tbody");
  body.replaceChildren();
  if (state.segmentLoading) return;
  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const item = document.createElement("tr");
    item.dataset.id = row.id;
    item.append(
      cell(formatKm(row.segment_distance_m)),
      cell(row.date || "—"),
      cell(activityDisplayName(row)),
      cell(formatDuration(row.segment_duration_s)),
      cell(row.segment_pace_min_km == null ? "—" : `${formatPace(row.segment_pace_min_km)} /km`),
      cell(row.segment_ascent_m == null ? "—" : `${Math.round(row.segment_ascent_m)} m`),
      cell(row.segment_descent_m == null ? "—" : `${Math.round(row.segment_descent_m)} m`),
      cell(row.segment_avg_hr == null ? "—" : `${Math.round(row.segment_avg_hr)} bpm`),
      cell(row.segment_avg_temp_c == null ? "—" : `${row.segment_avg_temp_c.toFixed(1)} °C`),
      cell(formatKm(row.distance_m)),
      cell(formatDuration(row.duration_s)),
    );
    fragment.append(item);
  }
  body.append(fragment);
}

function segmentPointsPayload() {
  return state.segmentPins.map((pin) => ({ lat: pin.lat, lon: pin.lng }));
}

function showSegmentNote(message) {
  const note = $("segment-save-note");
  note.hidden = !message;
  note.textContent = message || "";
}

async function loadSavedSegments() {
  const response = await fetch("/api/segments");
  if (!response.ok) return;
  const payload = await response.json();
  state.savedSegments = payload.segments || [];
  renderSavedSegments();
}

function matchingSavedSegments() {
  const query = state.savedSegmentQuery.trim().toLowerCase();
  const rows = state.savedSegments.slice().sort((left, right) => {
    const byDate = String(right.updated_at || "").localeCompare(String(left.updated_at || ""));
    return byDate || right.id - left.id;
  });
  if (!query) return rows;
  return rows.filter((segment) => {
    const name = segment.name.toLowerCase();
    const description = (segment.description || "").toLowerCase();
    return name.includes(query) || description.includes(query);
  });
}

function renderSavedSegments() {
  const list = $("saved-segment-list");
  const matches = matchingSavedSegments();
  const pageSize = 20;
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  state.savedSegmentPage = Math.min(Math.max(state.savedSegmentPage, 1), pages);
  const pageRows = matches.slice((state.savedSegmentPage - 1) * pageSize, state.savedSegmentPage * pageSize);
  list.replaceChildren();
  const pager = $("saved-segment-pages");
  pager.hidden = matches.length <= pageSize;
  $("saved-segment-page").textContent = `${state.savedSegmentPage} / ${pages}`;
  $("saved-segment-prev").disabled = state.savedSegmentPage <= 1;
  $("saved-segment-next").disabled = state.savedSegmentPage >= pages;
  if (!pageRows.length) {
    const empty = document.createElement("li");
    empty.textContent = state.savedSegments.length ? "No matching segments" : "No saved segments";
    list.append(empty);
    return;
  }
  for (const segment of pageRows) {
    const item = document.createElement("li");
    if (segment.id === state.loadedSegmentId) item.setAttribute("aria-current", "true");
    const name = document.createElement("span");
    name.className = "saved-name";
    name.textContent = segment.name;
    name.title = segment.name;
    const actions = document.createElement("span");
    actions.className = "saved-actions";
    actions.append(
      savedAction("Load", () => loadSavedSegment(segment)),
    );
    if (canWrite()) {
      actions.append(
        savedAction("Edit", () => startEditSegment(segment, item)),
        savedAction("Delete", () => deleteSavedSegment(segment)),
      );
    }
    item.append(name);
    if (segment.description) {
      const description = document.createElement("span");
      description.className = "saved-description";
      description.textContent = segment.description;
      item.append(description);
    }
    item.append(actions);
    list.append(item);
  }
}

function savedAction(label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "text-button";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function captureSegmentFilters() {
  if (!$("segment-save-filters").checked) return null;
  const filters = readFilters();
  const types = typeFilterInputs();
  const checked = types.filter((input) => input.checked).map((input) => input.value);
  const span = (min, max) => [min, max];
  const segdist = sliderSpan("segdist");
  return {
    dateFrom: filters.dateFrom || "",
    dateTo: filters.dateTo || "",
    types: checked.length === types.length ? null : checked,
    dist: span(filters.distMin, filters.distMax),
    dur: span(filters.durMin, filters.durMax),
    asc: span(filters.ascMin, filters.ascMax),
    desc: span(filters.descMin, filters.descMax),
    temp: span(filters.tempMin, filters.tempMax),
    hr: span(filters.hrMin, filters.hrMax),
    segdist: span(segdist.min, segdist.max),
  };
}

function applySavedFilters(saved) {
  $("date-from").value = saved.dateFrom || "";
  $("date-to").value = saved.dateTo || "";
  const inputs = typeFilterInputs();
  if (saved.types == null) inputs.forEach((input) => { input.checked = true; });
  else {
    const chosen = new Set(saved.types);
    inputs.forEach((input) => { input.checked = chosen.has(input.value); });
  }
  updateTypeLabel();
  for (const spec of RANGE_SPECS) {
    const pair = saved[spec.key];
    const open = !pair || (pair[0] == null && pair[1] == null);
    state.rangeTouched[spec.key] = !open;
    const minEl = $(`${spec.key}-min`);
    const maxEl = $(`${spec.key}-max`);
    const boundMin = Number(minEl.min);
    const boundMax = Number(maxEl.max);
    if (open) {
      minEl.value = String(boundMin);
      maxEl.value = String(boundMax);
    } else {
      const lo = pair[0] == null ? boundMin : Math.min(Math.max(Number(pair[0]), boundMin), boundMax);
      const hi = pair[1] == null ? boundMax : Math.min(Math.max(Number(pair[1]), boundMin), boundMax);
      minEl.value = String(Math.min(lo, hi));
      maxEl.value = String(Math.max(lo, hi));
    }
    paintRange(spec);
  }
  const segPair = saved.segdist;
  const segOpen = !segPair || (segPair[0] == null && segPair[1] == null);
  if (segOpen) {
    state.rangeTouched.segdist = false;
    state.pendingSegdist = null;
  } else {
    // Apply after effort bounds are known so the saved max is not clamped away.
    state.pendingSegdist = [
      segPair[0] == null ? null : Number(segPair[0]),
      segPair[1] == null ? null : Number(segPair[1]),
    ];
    state.rangeTouched.segdist = true;
  }
  refreshView();
}

async function saveCurrentSegment() {
  const name = $("segment-name").value.trim();
  if (state.segmentPins.length < 2 || !name) return;
  const points = segmentPointsPayload();
  const description = $("segment-description").value.trim();
  const filters = captureSegmentFilters();
  const loaded = state.savedSegments.find((segment) => segment.id === state.loadedSegmentId);
  const button = $("segment-add");
  if (button) button.disabled = true;
  showSegmentNote("");
  let response;
  if (loaded && loaded.name === name) {
    response = await fetch(`/api/segments/${loaded.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ points, description, filters }),
    });
  } else {
    response = await fetch("/api/segments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, points, description, filters }),
    });
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    showSegmentNote(error.detail || "Could not save this segment");
    syncSegmentComposer();
    return;
  }
  const saved = await response.json();
  state.loadedSegmentId = saved.id;
  state.segmentComposerOpen = false;
  resetSegmentComposerFields();
  drawSegmentPins();
  state.savedSegmentPage = 1;
  await loadSavedSegments();
  showSegmentNote("");
  syncSegmentComposer();
  updateSegmentResultsHeading();
}

function loadSavedSegment(segment) {
  state.loadedSegmentId = segment.id;
  state.segmentComposerOpen = false;
  resetSegmentComposerFields();
  state.segmentPins = segment.points.map((point, index) => ({
    id: `${segment.id}-${index}`,
    lat: point.lat,
    lng: point.lon,
  }));
  showSegmentNote("");
  if (segment.filters) applySavedFilters(segment.filters);
  drawSegmentPins();
  if (state.segmentMap && state.segmentPins.length) {
    state.segmentMap.fitBounds(L.latLngBounds(state.segmentPins.map((pin) => [pin.lat, pin.lng])).pad(0.4));
  }
  renderSavedSegments();
  scheduleSegmentQuery();
  syncSegmentComposer();
  updateSegmentResultsHeading();
}

function startEditSegment(segment, item) {
  const editor = document.createElement("div");
  editor.className = "saved-edit";
  const nameInput = document.createElement("input");
  nameInput.className = "saved-rename";
  nameInput.type = "text";
  nameInput.maxLength = 80;
  nameInput.value = segment.name;
  nameInput.setAttribute("aria-label", "Segment name");
  const descriptionInput = document.createElement("textarea");
  descriptionInput.className = "saved-edit-description";
  descriptionInput.maxLength = 500;
  descriptionInput.rows = 2;
  descriptionInput.value = segment.description || "";
  descriptionInput.placeholder = "Description";
  descriptionInput.setAttribute("aria-label", "Segment description");
  const actions = document.createElement("span");
  actions.className = "saved-edit-actions";
  const save = document.createElement("button");
  save.type = "button";
  save.className = "text-button";
  save.textContent = "Save";
  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "text-button";
  cancelButton.textContent = "Cancel";
  actions.append(save, cancelButton);
  editor.append(nameInput, descriptionInput, actions);
  item.classList.add("is-editing");
  item.replaceChildren(editor);
  showSegmentNote("");
  nameInput.focus();
  nameInput.select();
  let closed = false;
  let saving = false;
  const cancel = () => {
    if (closed || saving) return;
    closed = true;
    showSegmentNote("");
    renderSavedSegments();
  };
  const commit = async () => {
    if (closed || saving) return;
    const nextName = nameInput.value.trim();
    const nextDescription = descriptionInput.value.trim();
    if (!nextName) {
      showSegmentNote("Enter a segment name");
      nameInput.focus();
      return;
    }
    const currentDescription = (segment.description || "").trim();
    if (nextName === segment.name && nextDescription === currentDescription) {
      cancel();
      return;
    }
    saving = true;
    save.disabled = true;
    const response = await fetch(`/api/segments/${segment.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: nextName, description: nextDescription }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      showSegmentNote(error.detail || "Could not update this segment");
      saving = false;
      save.disabled = false;
      return;
    }
    closed = true;
    showSegmentNote("");
    state.savedSegmentPage = 1;
    await loadSavedSegments();
    updateSegmentResultsHeading();
  };
  save.addEventListener("click", () => { commit(); });
  cancelButton.addEventListener("click", () => cancel());
  editor.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    } else if (event.key === "Enter" && event.target === nameInput) {
      event.preventDefault();
      descriptionInput.focus();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      commit();
    }
  });
}

async function deleteSavedSegment(segment) {
  if (!window.confirm(`Delete ${segment.name}?`)) return;
  const response = await fetch(`/api/segments/${segment.id}`, { method: "DELETE" });
  if (!response.ok) {
    showSegmentNote("Could not delete this segment");
    return;
  }
  if (state.loadedSegmentId === segment.id) {
    state.loadedSegmentId = null;
    updateSegmentResultsHeading();
  }
  showSegmentNote("");
  await loadSavedSegments();
}

function openSegmentActivity(id) {
  state.routeReturnView = "segment";
  showView("activity");
  if (state.map) state.map.invalidateSize();
  openRoute(id);
}

function updateTypeLabel() {
  const inputs = typeFilterInputs();
  const checked = inputs.filter((input) => input.checked);
  const button = $("type-toggle");
  if (!inputs.length || checked.length === inputs.length) button.textContent = "All types";
  else if (!checked.length) button.textContent = "No types";
  else if (checked.length <= 2) button.textContent = checked.map((input) => formatType(input.value)).join(", ");
  else button.textContent = `${formatType(checked[0].value)}, ${formatType(checked[1].value)} +${checked.length - 2}`;
  syncTypeAllCheckbox();
}

function placeTypeMenu() {
  const button = $("type-toggle");
  const menu = $("type-list");
  const rect = button.getBoundingClientRect();
  menu.style.position = "fixed";
  menu.style.top = `${rect.bottom + 4}px`;
  menu.style.left = `${rect.left}px`;
  menu.style.width = `${Math.max(rect.width, 220)}px`;
}

function renderTypeFilters() {
  const box = $("type-list");
  const counts = new Map();
  for (const activity of state.activities) counts.set(activity.type, (counts.get(activity.type) || 0) + 1);
  const known = new Set(typeFilterInputs().map((input) => input.value));
  const types = [...counts.keys()].sort();
  if (known.size === types.length && types.every((type) => known.has(type))) {
    updateTypeLabel();
    return;
  }
  const previous = new Set(typeFilterInputs().filter((input) => input.checked).map((input) => input.value));
  const first = known.size === 0;
  box.replaceChildren();

  const allLabel = document.createElement("label");
  allLabel.className = "type-all";
  const allInput = document.createElement("input");
  allInput.type = "checkbox";
  allInput.id = "type-all";
  allInput.checked = true;
  allInput.addEventListener("change", () => {
    const on = allInput.checked;
    typeFilterInputs().forEach((input) => { input.checked = on; });
    allInput.indeterminate = false;
    updateTypeLabel();
    state.resultsPage = 1;
    refreshView();
  });
  allLabel.append(allInput, document.createTextNode("All"));
  box.append(allLabel);

  for (const type of types) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "type-option";
    input.value = type;
    input.checked = first || previous.has(type) || !known.has(type);
    input.addEventListener("change", () => {
      updateTypeLabel();
      state.resultsPage = 1;
      refreshView();
    });
    label.append(input, document.createTextNode(`${formatType(type)} (${counts.get(type)})`));
    box.append(label);
  }
  updateTypeLabel();
}

function attributeActivities() {
  const filters = readFilters();
  return state.activities.filter((activity) => passesAttributes(activity, filters));
}

function refreshView() {
  const visible = visibleActivities();
  updateStatus(visible);
  if (!state.routeId && state.density) {
    state.density._activities = visible;
    state.density.redraw();
    renderTable(visible);
  } else if (state.routeId) {
    renderSimilar();
  }
  if (state.segmentMap) refreshSegment();
}

function updateStatus(visible) {
  if (state.view === "admin") {
    $("status-line").textContent = "";
    return;
  }
  if (state.view === "segment") {
    if (state.segmentPins.length < 2) {
      $("status-line").textContent = "Drop at least two locations, start then finish";
    } else if (state.segmentLoading) {
      $("status-line").textContent = "Finding activities on this segment…";
    } else {
      const count = segmentRows().length;
      $("status-line").textContent = `${count.toLocaleString()} ${count === 1 ? "activity" : "activities"} on this segment`;
    }
    return;
  }
  const rows = visible || visibleActivities();
  $("status-line").textContent = state.pins.length
    ? `${rows.length.toLocaleString()} activities through ${state.pins.length} location${state.pins.length === 1 ? "" : "s"}`
    : `${rows.length.toLocaleString()} of ${state.activities.length.toLocaleString()} activities`;
}

const RESULTS_PAGE_SIZE = 20;

function hasActiveSearch() {
  const searchEl = $("filter-search");
  return Boolean(searchEl && searchEl.value.trim());
}

function renderTable(rows) {
  const section = $("results");
  const pager = $("result-pages");
  const showList = state.pins.length > 0 || hasActiveSearch();
  const hide = !showList || Boolean(state.routeId);
  const changed = section.hidden !== hide;
  if (hide) {
    section.hidden = true;
    if (pager) pager.hidden = true;
    if (changed && state.map) setTimeout(() => state.map.invalidateSize(), 40);
    return;
  }
  section.hidden = false;
  if (changed && state.map) setTimeout(() => state.map.invalidateSize(), 40);
  const key = state.sortKey;
  const dir = state.sortDir;
  const sorted = rows.slice().sort((left, right) => compareRows(left, right, key, dir));
  const pages = Math.max(1, Math.ceil(sorted.length / RESULTS_PAGE_SIZE));
  state.resultsPage = Math.min(Math.max(state.resultsPage || 1, 1), pages);
  const start = (state.resultsPage - 1) * RESULTS_PAGE_SIZE;
  const pageRows = sorted.slice(start, start + RESULTS_PAGE_SIZE);
  if (sorted.length) {
    const from = start + 1;
    const to = start + pageRows.length;
    $("result-count").textContent = sorted.length <= RESULTS_PAGE_SIZE
      ? `${sorted.length.toLocaleString()} ${sorted.length === 1 ? "activity" : "activities"}`
      : `${from.toLocaleString()}–${to.toLocaleString()} of ${sorted.length.toLocaleString()} activities`;
  } else {
    $("result-count").textContent = "0 activities";
  }
  if (pager) {
    pager.hidden = sorted.length <= RESULTS_PAGE_SIZE;
    $("result-prev").disabled = state.resultsPage <= 1;
    $("result-next").disabled = state.resultsPage >= pages;
    const pageInput = $("result-page-input");
    if (pageInput) {
      pageInput.max = String(pages);
      pageInput.value = String(state.resultsPage);
      pageInput.disabled = pages <= 1;
    }
  }
  document.querySelectorAll("#result-table th button").forEach((button) => {
    const selected = button.dataset.sort === key;
    button.setAttribute("aria-sort", selected ? (dir === "asc" ? "ascending" : "descending") : "none");
  });
  const body = $("result-table").querySelector("tbody");
  body.replaceChildren();
  const fragment = document.createDocumentFragment();
  for (const activity of pageRows) {
    const row = document.createElement("tr");
    row.append(
      cell(activity.date || "—"),
      cell(activityDisplayName(activity)),
      cell(formatDuration(activity.duration_s)),
      cell(formatKm(activity.distance_m)),
      cell(activity.ascent_m == null ? "—" : `${Math.round(activity.ascent_m)} m`),
      cell(activity.avg_hr == null ? "—" : `${Math.round(activity.avg_hr)} bpm`),
      cell(formatSpeed(activity.avg_speed_mps)),
    );
    row.addEventListener("click", () => {
      state.routeReturnView = null;
      openRoute(activity.id);
    });
    fragment.append(row);
  }
  body.append(fragment);
}

function cell(text) {
  const item = document.createElement("td");
  item.textContent = text;
  return item;
}

function compareRows(left, right, key, dir) {
  let a = left[key];
  let b = right[key];
  if (key === "date") {
    a = `${left.date || ""}T${left.time || ""}`;
    b = `${right.date || ""}T${right.time || ""}`;
  } else if (key === "name") {
    a = activityDisplayName(left).toLowerCase();
    b = activityDisplayName(right).toLowerCase();
  }
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (a < b) return dir === "asc" ? -1 : 1;
  if (a > b) return dir === "asc" ? 1 : -1;
  return 0;
}

async function openRoute(id) {
  const response = await fetch(`/api/activities/${encodeURIComponent(id)}`);
  if (!response.ok) return;
  state.series = await response.json();
  mergePolylineFromDetail(state.series);
  state.routeId = id;
  state.compareId = null;
  state.compareSeries = null;
  state.similars = [];
  $("results").hidden = true;
  $("route-panel").hidden = false;
  $("clear-benchmark").hidden = true;
  $("benchmark-summary").hidden = true;
  document.querySelector(".overlay-bar")?.classList.remove("benchmarking");
  document.querySelector(".similar")?.classList.remove("benchmarking");
  if (state.map.hasLayer(state.density)) state.map.removeLayer(state.density);
  drawRouteLines();
  drawChart();
  renderRouteHeader();
  const similar = await fetch(`/api/activities/${encodeURIComponent(id)}/similar`);
  if (similar.ok) {
    const payload = await similar.json();
    state.similars = payload.matches || [];
    renderSimilar();
  }
  setTimeout(() => state.map.invalidateSize(), 50);
}

function closeRoute() {
  const returnView = state.routeReturnView;
  state.routeReturnView = null;
  state.routeId = null;
  state.series = null;
  state.compareId = null;
  state.compareSeries = null;
  state.similars = [];
  $("route-panel").hidden = true;
  $("benchmark-summary").hidden = true;
  document.querySelector(".overlay-bar")?.classList.remove("benchmarking");
  document.querySelector(".similar")?.classList.remove("benchmarking");
  clearRouteLayers();
  if (state.map && !state.map.hasLayer(state.density)) state.density.addTo(state.map);
  refreshView();
  if (returnView === "segment") {
    showView("segment");
    return;
  }
  setTimeout(() => state.map && state.map.invalidateSize(), 50);
}

function renderRouteHeader() {
  const activity = state.byId.get(state.routeId) || state.series;
  const nameEl = $("route-name");
  const descEl = $("route-description");
  const editable = canWrite();
  if (nameEl) {
    nameEl.value = activityDisplayName(activity);
    nameEl.readOnly = !editable;
    nameEl.disabled = false;
    nameEl.tabIndex = editable ? 0 : -1;
    nameEl.title = editable ? "Click to edit activity name" : "";
  }
  if (descEl) {
    descEl.value = activityUserDescription(activity);
    descEl.readOnly = !editable;
    descEl.disabled = false;
    descEl.tabIndex = editable ? 0 : -1;
    descEl.placeholder = editable ? "Description" : (activityUserDescription(activity) ? "" : "No description");
    descEl.title = editable ? "Click to edit description" : "";
  }
  const bits = [
    activity.date,
    activity.time,
    formatType(activity.type || (state.series && state.series.type)),
    formatKm(activity.distance_m),
    formatDuration(activity.duration_s),
    activity.ascent_m == null ? null : `${Math.round(activity.ascent_m)} m up`,
    activity.descent_m == null ? null : `${Math.round(activity.descent_m)} m down`,
    activity.avg_hr == null ? null : `${Math.round(activity.avg_hr)} bpm`,
    formatSpeed(activity.avg_speed_mps),
    activity.avg_temp_c == null ? null : `${activity.avg_temp_c.toFixed(1)} °C`,
  ].filter(Boolean);
  $("route-stats").textContent = bits.join(" · ");
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function gpxStamp(date, time, offsetSeconds) {
  if (!date) return "";
  const clock = /^\d{2}:\d{2}:\d{2}$/.test(time || "") ? time : "00:00:00";
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute, second] = clock.split(":").map(Number);
  if ([year, month, day, hour, minute, second].some((part) => !Number.isFinite(part))) return "";
  const stamp = new Date(Date.UTC(year, month - 1, day, hour, minute, second) + (Number(offsetSeconds) || 0) * 1000);
  const pad = (part) => String(part).padStart(2, "0");
  return `${stamp.getUTCFullYear()}-${pad(stamp.getUTCMonth() + 1)}-${pad(stamp.getUTCDate())}T${pad(stamp.getUTCHours())}:${pad(stamp.getUTCMinutes())}:${pad(stamp.getUTCSeconds())}`;
}

function routeTrackPoints(activity) {
  const detail = state.series && state.series.id === (activity && activity.id) ? state.series : null;
  const series = detail && detail.series;
  const points = [];
  if (series && Array.isArray(series.lat) && Array.isArray(series.lon)) {
    const count = Math.min(series.lat.length, series.lon.length);
    for (let index = 0; index < count; index += 1) {
      const latRaw = series.lat[index];
      const lonRaw = series.lon[index];
      if (latRaw == null || lonRaw == null) continue;
      const lat = Number(latRaw);
      const lon = Number(lonRaw);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const eleRaw = series.ele ? series.ele[index] : null;
      const offsetRaw = series.time_s ? series.time_s[index] : null;
      const ele = eleRaw == null ? null : Number(eleRaw);
      const offset = offsetRaw == null ? null : Number(offsetRaw);
      points.push({
        lat,
        lon,
        ele: Number.isFinite(ele) ? ele : null,
        offset: Number.isFinite(offset) ? offset : null,
      });
    }
  }
  if (!points.length) {
    const source = activity && activity.polyline ? activity : detail;
    for (const pair of latlngsFor(source)) {
      points.push({ lat: pair[0], lon: pair[1], ele: null, offset: null });
    }
  }
  return points;
}

function gpxFileName(activity, name) {
  const title = (name || "route").trim() || "route";
  const dated = activity && activity.date && !title.startsWith(activity.date)
    ? `${activity.date} ${title}`
    : title;
  const safe = dated.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim();
  return `${safe || "route"}.gpx`;
}

function buildRouteGpx(activity) {
  const points = routeTrackPoints(activity);
  if (!points.length) return null;
  const name = activityDisplayName(activity) || "Route";
  const description = activityUserDescription(activity).trim();
  const type = formatType(activity && (activity.type || activity.activity_type));
  const rows = points.map((point) => {
    const ele = point.ele == null ? "" : `<ele>${point.ele.toFixed(1)}</ele>`;
    const stamp = gpxStamp(activity && activity.date, activity && activity.time, point.offset);
    const time = stamp ? `<time>${stamp}</time>` : "";
    return `<trkpt lat="${point.lat.toFixed(6)}" lon="${point.lon.toFixed(6)}">${ele}${time}</trkpt>`;
  });
  const xml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<gpx version="1.1" creator="Training dashboard" xmlns="http://www.topografix.com/GPX/1/1">`,
    `<metadata><name>${xmlEscape(name)}</name>${description ? `<desc>${xmlEscape(description)}</desc>` : ""}</metadata>`,
    `<trk><name>${xmlEscape(name)}</name>${type ? `<type>${xmlEscape(type)}</type>` : ""}<trkseg>`,
    rows.join(""),
    `</trkseg></trk></gpx>`,
  ].join("");
  return { filename: gpxFileName(activity, name), xml };
}

function exportRouteGpx() {
  const activity = state.byId.get(state.routeId) || state.series;
  if (!activity) return;
  const file = buildRouteGpx(activity);
  if (!file) return;
  const blob = new Blob([file.xml], { type: "application/gpx+xml" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function saveRouteMeta() {
  if (!state.routeId || !canWrite()) return;
  const activity = state.byId.get(state.routeId);
  if (!activity) return;
  const nameEl = $("route-name");
  const descEl = $("route-description");
  const nextName = nameEl ? nameEl.value.trim() : "";
  const nextDesc = descEl ? descEl.value.trim() : "";
  const defaultName = defaultActivityName(activity);
  const body = {
    name: nextName === "" || nextName === defaultName ? "" : nextName,
    description: nextDesc,
  };
  const currentName = activity.name != null ? String(activity.name).trim() : "";
  const currentDesc = activityUserDescription(activity).trim();
  const savedName = currentName;
  const willName = body.name;
  if (willName === savedName && nextDesc === currentDesc) {
    if (nameEl && !nameEl.value.trim()) nameEl.value = defaultName;
    return;
  }
  const response = await fetch(`/api/activities/${encodeURIComponent(state.routeId)}/meta`, {
    method: "PATCH",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) return;
  const payload = await response.json();
  if (payload.name) activity.name = payload.name;
  else delete activity.name;
  activity.user_description = payload.user_description || "";
  if (state.series && state.series.id === activity.id) {
    if (payload.name) state.series.name = payload.name;
    else delete state.series.name;
    state.series.user_description = activity.user_description;
  }
  if (nameEl) nameEl.value = activityDisplayName(activity);
  if (descEl) descEl.value = activityUserDescription(activity);
  refreshView();
}

function clearRouteLayers() {
  for (const layer of [state.routeLine, state.compareLine, state.cursor, state.compareCursor]) {
    if (layer) state.map.removeLayer(layer);
  }
  state.routeLine = null;
  state.compareLine = null;
  state.cursor = null;
  state.compareCursor = null;
}

function drawRouteLines() {
  clearRouteLayers();
  const selected = state.byId.get(state.routeId);
  if (!selected) return;
  const bounds = [];
  state.routeLine = L.polyline(latlngsFor(selected), { color: activityColor(), weight: 5, opacity: 0.95 }).addTo(state.map);
  bounds.push(state.routeLine.getBounds());
  if (state.compareId && state.byId.has(state.compareId)) {
    state.compareLine = L.polyline(latlngsFor(state.byId.get(state.compareId)), {
      color: BENCHMARK_COLOR,
      weight: 4,
      opacity: 0.9,
      dashArray: "8 6",
    }).addTo(state.map);
    bounds.push(state.compareLine.getBounds());
  }
  const valid = bounds.filter((item) => item.isValid());
  if (valid.length === 1) state.map.fitBounds(valid[0], { padding: [28, 28] });
  if (valid.length > 1) state.map.fitBounds(valid[0].extend(valid[1]), { padding: [28, 28] });
}

function rolling(distance, values, windowM) {
  const count = distance.length;
  const output = new Array(count).fill(null);
  let start = 0;
  let end = 0;
  let sum = 0;
  let used = 0;
  const half = windowM / 2;
  for (let index = 0; index < count; index += 1) {
    const low = distance[index] - half;
    const high = distance[index] + half;
    while (end < count && distance[end] <= high) {
      if (values[end] != null && Number.isFinite(values[end])) {
        sum += values[end];
        used += 1;
      }
      end += 1;
    }
    while (start < end && distance[start] < low) {
      if (values[start] != null && Number.isFinite(values[start])) {
        sum -= values[start];
        used -= 1;
      }
      start += 1;
    }
    output[index] = used > 0 ? sum / used : null;
  }
  return output;
}

function verticalSpeed(distance, time, elevation) {
  const output = new Array(elevation.length).fill(null);
  for (let index = 1; index < elevation.length; index += 1) {
    if (elevation[index] == null || elevation[index - 1] == null || time[index] == null || time[index - 1] == null) continue;
    const dt = time[index] - time[index - 1];
    if (dt <= 0.5) continue;
    const rate = (elevation[index] - elevation[index - 1]) / (dt / 60);
    if (Math.abs(rate) <= 150) output[index] = rate;
  }
  return rolling(distance, output, Number($("window-range").value) || 200);
}

function orientSeries(series, reversed) {
  if (!reversed) return series;
  const next = {};
  for (const key of Object.keys(series)) next[key] = series[key].slice().reverse();
  const totalDistance = series.dist_m.length ? series.dist_m[series.dist_m.length - 1] : 0;
  const totalTime = series.time_s.length ? series.time_s[series.time_s.length - 1] : 0;
  next.dist_m = next.dist_m.map((value) => (value == null ? null : totalDistance - value));
  next.time_s = next.time_s.map((value) => (value == null ? null : totalTime - value));
  return next;
}

function prepare(series) {
  const windowM = Number($("window-range").value) || 200;
  const distance = series.dist_m;
  const elevation = rolling(distance, series.ele, windowM);
  const speed = rolling(distance, series.speed_mps, windowM);
  const heart = rolling(distance, series.hr, windowM);
  const temperature = rolling(distance, series.temp, windowM);
  const pace = speed.map((value) => {
    if (value == null || value * 3.6 < 2) return null;
    return 60 / (value * 3.6);
  });
  const grade = verticalSpeed(distance, series.time_s, elevation);
  return {
    dist: distance,
    ele: elevation,
    speed: speed.map((value) => (value == null ? null : value * 3.6)),
    pace,
    hr: heart,
    temp: temperature,
    ascent: grade.map((value) => (value != null && value > 0.5 ? value : null)),
    descent: grade.map((value) => (value != null && value < -0.5 ? -value : null)),
  };
}

function formatGap(value, kind) {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value > 0.0005 ? "+" : value < -0.0005 ? "−" : "";
  const abs = Math.abs(value);
  if (kind === "pace") return `${sign}${formatPace(abs)} /km`;
  if (kind === "duration") return `${sign}${formatDuration(abs)}`;
  if (kind === "hr") return `${sign}${Math.round(abs)} bpm`;
  if (kind === "dist") return `${sign}${abs.toFixed(2)} km`;
  if (kind === "temp") return `${sign}${abs.toFixed(1)} °C`;
  if (kind === "speed") return `${sign}${abs.toFixed(1)} km/h`;
  if (kind === "ascent" || kind === "descent") return `${sign}${abs.toFixed(0)} m`;
  if (kind === "grade") return `${sign}${abs.toFixed(1)} m/min`;
  return `${sign}${abs.toFixed(1)}`;
}

function indexAtTime(time, target) {
  let lo = 0;
  let hi = time.length - 1;
  if (hi < 0) return 0;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const value = time[mid];
    if (value == null || value < target) lo = mid + 1;
    else hi = mid;
  }
  const prev = lo > 0 ? lo - 1 : lo;
  const left = time[prev];
  const right = time[lo];
  if (left == null) return lo;
  if (right == null) return prev;
  return Math.abs(left - target) <= Math.abs(right - target) ? prev : lo;
}

function gapPoints(primary, primaryTime, other, otherTime, read) {
  const points = [];
  for (let index = 0; index < primaryTime.length; index += 1) {
    const elapsed = primaryTime[index];
    if (elapsed == null) continue;
    const mine = read(primary, index);
    if (mine == null) continue;
    const otherIndex = indexAtTime(otherTime, elapsed);
    const theirs = read(other, otherIndex);
    if (theirs == null) continue;
    points.push({ x: elapsed, y: mine - theirs });
  }
  return points;
}

/** Insert y=0 samples so ahead/behind colours meet cleanly at zero. */
function splitGapAtZero(points) {
  if (!points.length) return points;
  const out = [{ x: points[0].x, y: points[0].y }];
  for (let index = 1; index < points.length; index += 1) {
    const prev = points[index - 1];
    const curr = points[index];
    if (
      prev.y != null && curr.y != null
      && Number.isFinite(prev.y) && Number.isFinite(curr.y)
      && ((prev.y > 0 && curr.y < 0) || (prev.y < 0 && curr.y > 0))
    ) {
      const t = prev.y / (prev.y - curr.y);
      out.push({ x: prev.x + t * (curr.x - prev.x), y: 0 });
    }
    out.push({ x: curr.x, y: curr.y });
  }
  return out;
}

function gapSegmentColor(ctx) {
  const y0 = ctx.p0?.parsed?.y;
  const y1 = ctx.p1?.parsed?.y;
  if (y0 == null || y1 == null) return activityColor();
  return (y0 + y1) / 2 >= 0 ? activityColor() : BENCHMARK_COLOR;
}

function includeZero(scale) {
  if (scale.min > 0) scale.min = 0;
  if (scale.max < 0) scale.max = 0;
}

function pointsFor(prepared, key) {
  return prepared.dist.map((distance, index) => ({
    x: distance == null ? null : distance / 1000,
    y: prepared[key][index],
  })).filter((point) => point.x != null);
}

function dataXExtent(datasets) {
  let min = Infinity;
  let max = -Infinity;
  for (const dataset of datasets) {
    for (const point of dataset.data || []) {
      if (!point || point.x == null || !Number.isFinite(point.x)) continue;
      if (point.x < min) min = point.x;
      if (point.x > max) max = point.x;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1 };
  if (max <= min) max = min + 1e-6;
  return { min, max };
}

function formatReading(value, kind) {
  if (value == null || !Number.isFinite(value)) return "—";
  if (kind === "pace") return `${formatPace(value)} /km`;
  if (kind === "hr") return `${Math.round(value)} bpm`;
  return `${value.toFixed(1)} °C`;
}

function benchMetricKind() {
  return state.benchMetric === "hr" ? "hr" : "pace";
}

function benchMetricLabel(kind = benchMetricKind()) {
  return kind === "hr" ? "Heart rate" : "Pace";
}

function syncBenchMetricRadios() {
  document.querySelectorAll('input[name="bench-metric"]').forEach((input) => {
    input.checked = input.value === benchMetricKind();
  });
}

function benchmarkTooltipLines(elapsed, separationKm) {
  const track = state.hoverTrack;
  const kind = benchMetricKind();
  const lines = [formatSeparation(separationKm)];
  if (!track || track.mode !== "time") return lines;
  const mine = readingAt(track.primary, elapsed, kind);
  const theirs = readingAt(track.compare, elapsed, kind);
  const delta = mine == null || theirs == null ? null : mine - theirs;
  lines.push(`${benchMetricLabel(kind)}`);
  lines.push(`Target: ${formatReading(mine, kind)}`);
  lines.push(`Benchmark: ${formatReading(theirs, kind)}`);
  lines.push(`Δ: ${formatGap(delta, kind)}`);
  return lines;
}

function formatSeparation(km) {
  if (km == null || !Number.isFinite(km)) return "—";
  const abs = Math.abs(km).toFixed(2);
  if (Math.abs(km) < 0.005) return "Level";
  return km > 0 ? `Ahead ${abs} km` : `Behind ${abs} km`;
}

function seriesEndTime(raw) {
  const times = raw && raw.time_s ? raw.time_s : [];
  for (let index = times.length - 1; index >= 0; index -= 1) {
    if (times[index] != null && Number.isFinite(times[index])) return times[index];
  }
  return 0;
}

function drawSeparationChart(primary, primaryRaw, other, otherRaw) {
  state.hoverTrack = {
    mode: "time",
    primary: { lat: primaryRaw.lat, lon: primaryRaw.lon, time: primaryRaw.time_s, pace: primary.pace, hr: primary.hr, temp: primary.temp },
    compare: { lat: otherRaw.lat, lon: otherRaw.lon, time: otherRaw.time_s, pace: other.pace, hr: other.hr, temp: other.temp },
  };
  const readDist = (prepared, index) => (prepared.dist[index] == null ? null : prepared.dist[index] / 1000);
  const primaryEnd = seriesEndTime(primaryRaw);
  const otherEnd = seriesEndTime(otherRaw);
  const fasterEnd = Math.min(primaryEnd, otherEnd);
  const fasterIsTarget = primaryEnd <= otherEnd;
  const gapData = splitGapAtZero(
    gapPoints(primary, primaryRaw.time_s, other, otherRaw.time_s, readDist)
      .filter((point) => point.x != null && point.x <= fasterEnd + 1e-6),
  );
  let markerY = 0;
  if (gapData.length) {
    let best = gapData[0];
    let bestGap = Math.abs(best.x - fasterEnd);
    for (const point of gapData) {
      const gap = Math.abs(point.x - fasterEnd);
      if (gap <= bestGap) {
        best = point;
        bestGap = gap;
      }
    }
    markerY = best.y;
  }
  const markerColor = fasterIsTarget ? activityColor() : BENCHMARK_COLOR;
  const datasets = [
    {
      label: "Separation",
      data: gapData,
      borderColor: activityColor(),
      backgroundColor: "transparent",
      fill: {
        target: { value: 0 },
        above: activityColorRgba(0.22),
        below: "rgba(182, 64, 34, 0.22)",
      },
      segment: {
        borderColor: gapSegmentColor,
      },
      yAxisID: "yGap",
      pointRadius: 0,
      borderWidth: 2,
      spanGaps: false,
    },
    {
      label: fasterIsTarget ? "Target finish" : "Benchmark finish",
      data: [{ x: fasterEnd, y: markerY }],
      yAxisID: "yGap",
      showLine: false,
      fill: false,
      pointRadius: 7,
      pointHoverRadius: 8,
      pointBackgroundColor: markerColor,
      pointBorderColor: "#faf7f2",
      pointBorderWidth: 2,
    },
  ];
  const xMin = gapData.length ? Math.min(0, gapData[0].x) : 0;
  if (state.chart) state.chart.destroy();
  state.chart = new Chart($("chart"), {
    type: "line",
    data: { datasets },
    options: {
      animation: false,
      parsing: false,
      maintainAspectRatio: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      plugins: {
        legend: { display: false },
        filler: { propagate: false },
        tooltip: {
          displayColors: false,
          callbacks: {
            title(items) {
              const value = items[0]?.parsed?.x;
              return value == null ? "" : formatDuration(value);
            },
            label(item) {
              if (item.dataset.label && item.dataset.label.includes("finish")) {
                return `${item.dataset.label} (${formatDuration(item.parsed.x)})`;
              }
              return benchmarkTooltipLines(item.parsed.x, item.parsed.y);
            },
          },
        },
      },
      scales: {
        x: {
          type: "linear",
          min: xMin,
          max: fasterEnd > 0 ? fasterEnd : 1,
          bounds: "data",
          grace: 0,
          title: { display: true, text: "Elapsed time" },
          ticks: { maxTicksLimit: 6, callback: (value) => formatDuration(value) },
        },
        yGap: {
          type: "linear",
          position: "left",
          title: { display: true, text: "Ahead (+) / behind (−) km" },
          grid: {
            color: (ctx) => (ctx.tick?.value === 0 ? "rgba(28, 25, 21, 0.35)" : "rgba(28, 25, 21, 0.08)"),
            lineWidth: (ctx) => (ctx.tick?.value === 0 ? 1.5 : 1),
          },
          afterDataLimits: includeZero,
          ticks: { maxTicksLimit: 6, callback: (value) => formatGap(value, "dist") },
        },
      },
      onHover(event, _elements, chart) {
        const scale = chart.scales.x;
        if (!scale || event.x == null) return;
        showLocations(scale.getValueForPixel(event.x));
      },
    },
  });
  state.chart.$fullX = {
    min: state.chart.scales.x.min,
    max: state.chart.scales.x.max,
  };
  syncChartZoomButtons();
}

function drawChart() {
  if (!state.series) return;
  const primaryRaw = state.series.series;
  const primary = prepare(primaryRaw);
  const otherRaw = state.compareSeries ? orientSeries(state.compareSeries.series, state.compareReversed) : null;
  if (otherRaw) {
    drawSeparationChart(primary, primaryRaw, prepare(otherRaw), otherRaw);
    return;
  }
  state.hoverTrack = { mode: "distance", dist: primaryRaw.dist_m, lat: primaryRaw.lat, lon: primaryRaw.lon };
  const keys = state.overlays.filter((key) => OVERLAYS[key]);
  const datasets = [];
  const scales = {
    x: {
      type: "linear",
      title: { display: true, text: "Distance (km)" },
      ticks: { maxTicksLimit: 8 },
      bounds: "data",
      grace: 0,
    },
  };
  keys.forEach((key, index) => {
    const meta = OVERLAYS[key];
    const axis = index === 0 ? "yA" : "yB";
    const two = keys.length === 2;
    const position = two ? (index === 0 ? "left" : "right") : "left";
    scales[axis] = {
      type: "linear",
      position,
      reverse: key === "pace",
      title: { display: true, text: meta.axis, color: meta.color },
      border: { color: meta.color },
      grid: { drawOnChartArea: index === 0, color: "rgba(28, 25, 21, 0.08)" },
      ticks: {
        color: meta.color,
        maxTicksLimit: 6,
        ...(key === "pace" ? { callback: (value) => formatPace(value) } : {}),
      },
    };
    const points = pointsFor(primary, key);
    datasets.push({
      label: meta.axis,
      data: points,
      borderColor: meta.color,
      backgroundColor: meta.fill ? activityColorRgba(0.16) : undefined,
      fill: Boolean(meta.fill),
      yAxisID: axis,
      pointRadius: 0,
      borderWidth: key === "ele" ? 2 : 1.75,
      spanGaps: false,
    });
  });
  const xExtent = dataXExtent(datasets);
  scales.x.min = xExtent.min;
  scales.x.max = xExtent.max;
  if (state.chart) state.chart.destroy();
  state.chart = new Chart($("chart"), {
    type: "line",
    data: { datasets },
    options: {
      animation: false,
      parsing: false,
      maintainAspectRatio: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            title(items) {
              const value = items[0]?.parsed?.x;
              return value == null ? "" : `${value.toFixed(2)} km`;
            },
            label(item) {
              const name = item.dataset.label || "";
              if (name.toLowerCase().includes("pace")) return `${name}: ${formatPace(item.parsed.y)} /km`;
              const digits = name.toLowerCase().includes("heart") || name.toLowerCase().includes("altitude") ? 0 : 1;
              return `${name}: ${item.parsed.y == null ? "—" : item.parsed.y.toFixed(digits)}`;
            },
          },
        },
      },
      scales,
      onHover(event, _elements, chart) {
        const scale = chart.scales.x;
        if (!scale || event.x == null) return;
        showLocations(scale.getValueForPixel(event.x));
      },
    },
  });
  state.chart.$fullX = {
    min: state.chart.scales.x.min,
    max: state.chart.scales.x.max,
  };
  syncChartZoomButtons();
}

function chartAxisRatio(pixel, area) {
  const width = Math.max(1, area.right - area.left);
  return Math.min(1, Math.max(0, (pixel - area.left) / width));
}

function visibleYRange(chart, axisId, xMin, xMax) {
  let min = Infinity;
  let max = -Infinity;
  for (const dataset of chart.data.datasets) {
    if ((dataset.yAxisID || "y") !== axisId) continue;
    for (const point of dataset.data || []) {
      if (!point || point.x == null || point.y == null) continue;
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      if (point.x < xMin || point.x > xMax) continue;
      if (point.y < min) min = point.y;
      if (point.y > max) max = point.y;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  if (min === max) {
    const pad = Math.abs(min) * 0.08 || 1;
    return { min: min - pad, max: max + pad };
  }
  const pad = (max - min) * 0.08;
  return { min: min - pad, max: max + pad };
}

function setChartXRange(min, max) {
  const chart = state.chart;
  const full = chart && chart.$fullX;
  if (!chart || !full) return;
  const fullSpan = Math.max(full.max - full.min, 1e-9);
  let lo = Math.min(min, max);
  let hi = Math.max(min, max);
  let span = hi - lo;
  const minSpan = fullSpan / 100;
  if (span >= fullSpan * 0.995) {
    lo = full.min;
    hi = full.max;
  } else {
    if (span < minSpan) {
      const mid = (lo + hi) / 2;
      span = minSpan;
      lo = mid - span / 2;
      hi = mid + span / 2;
    }
    if (lo < full.min) {
      hi += full.min - lo;
      lo = full.min;
    }
    if (hi > full.max) {
      lo -= hi - full.max;
      hi = full.max;
    }
    lo = Math.max(full.min, lo);
    hi = Math.min(full.max, hi);
  }
  const zoomed = hi - lo < fullSpan * 0.995;
  chart.options.scales.x.min = zoomed ? lo : full.min;
  chart.options.scales.x.max = zoomed ? hi : full.max;
  for (const axisId of Object.keys(chart.options.scales)) {
    if (axisId === "x") continue;
    const scale = chart.options.scales[axisId];
    if (!zoomed) {
      delete scale.min;
      delete scale.max;
      continue;
    }
    const range = visibleYRange(chart, axisId, chart.options.scales.x.min, chart.options.scales.x.max);
    if (!range) continue;
    if (axisId === "yGap") {
      range.min = Math.min(range.min, 0);
      range.max = Math.max(range.max, 0);
    }
    scale.min = range.min;
    scale.max = range.max;
  }
  chart.update("none");
  syncChartZoomButtons();
}

function zoomChart(factor) {
  const chart = state.chart;
  const full = chart && chart.$fullX;
  if (!chart || !full || !Number.isFinite(factor) || factor <= 0) return;
  const scale = chart.scales.x;
  const span = scale.max - scale.min;
  const center = (scale.min + scale.max) / 2;
  const fullSpan = Math.max(full.max - full.min, 1e-9);
  let next = span / factor;
  if (next >= fullSpan) {
    setChartXRange(full.min, full.max);
    return;
  }
  let min = center - next / 2;
  let max = center + next / 2;
  if (min < full.min) {
    max += full.min - min;
    min = full.min;
  }
  if (max > full.max) {
    min -= max - full.max;
    max = full.max;
  }
  setChartXRange(min, max);
}

function applyChartPinch(start, midX, dist) {
  const chart = state.chart;
  if (!chart || !start) return;
  const area = chart.chartArea;
  const ratio = chartAxisRatio(midX, area);
  const factor = Math.max(0.05, dist / start.dist);
  const full = chart.$fullX;
  const fullSpan = Math.max(full.max - full.min, 1e-9);
  let span = start.span / factor;
  span = Math.min(fullSpan, Math.max(fullSpan / 100, span));
  let min = start.anchor - span * ratio;
  let max = min + span;
  if (min < full.min) {
    max += full.min - min;
    min = full.min;
  }
  if (max > full.max) {
    min -= max - full.max;
    max = full.max;
  }
  setChartXRange(Math.max(full.min, min), Math.min(full.max, max));
}

function chartIsZoomed() {
  const chart = state.chart;
  const full = chart && chart.$fullX;
  if (!chart || !full || !chart.scales || !chart.scales.x) return false;
  const span = chart.scales.x.max - chart.scales.x.min;
  const fullSpan = Math.max(full.max - full.min, 1e-9);
  return span < fullSpan * 0.995;
}

function panChartByPixels(deltaPx) {
  const chart = state.chart;
  if (!chart || !chartIsZoomed() || !deltaPx) return;
  const scale = chart.scales.x;
  const width = Math.max(1, chart.chartArea.right - chart.chartArea.left);
  const span = scale.max - scale.min;
  const shift = -deltaPx / width * span;
  setChartXRange(scale.min + shift, scale.max + shift);
}

function showChartLocationAt(pixelX) {
  const chart = state.chart;
  if (!chart || !chart.scales.x || pixelX == null) return;
  showLocations(chart.scales.x.getValueForPixel(pixelX));
}

function syncChartZoomButtons() {
  const zoomIn = $("chart-zoom-in");
  const zoomOut = $("chart-zoom-out");
  if (!zoomIn || !zoomOut) return;
  const chart = state.chart;
  const full = chart && chart.$fullX;
  if (!chart || !full || !chart.scales.x) {
    zoomIn.disabled = true;
    zoomOut.disabled = true;
    return;
  }
  const span = chart.scales.x.max - chart.scales.x.min;
  const fullSpan = Math.max(full.max - full.min, 1e-9);
  zoomIn.disabled = span <= fullSpan / 100 * 1.05;
  zoomOut.disabled = span >= fullSpan * 0.995;
  const canvas = $("chart");
  if (canvas) canvas.classList.toggle("chart-can-pan", !zoomOut.disabled);
}

function bindChartZoom() {
  const canvas = $("chart");
  const zoomIn = $("chart-zoom-in");
  const zoomOut = $("chart-zoom-out");
  if (!canvas || canvas.dataset.zoomBound) return;
  canvas.dataset.zoomBound = "1";
  if (zoomIn) zoomIn.addEventListener("click", () => zoomChart(1.6));
  if (zoomOut) zoomOut.addEventListener("click", () => zoomChart(1 / 1.6));
  const active = new Map();
  let pinch = null;
  let drag = null;
  const locate = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const snapshot = () => {
    const chart = state.chart;
    if (!chart || active.size < 2) return null;
    const pts = [...active.values()];
    const area = chart.chartArea;
    const mid = (pts[0].x + pts[1].x) / 2;
    const ratio = chartAxisRatio(mid, area);
    const scale = chart.scales.x;
    return {
      dist: Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
      anchor: scale.min + (scale.max - scale.min) * ratio,
      span: scale.max - scale.min,
    };
  };
  canvas.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const pos = locate(event);
    active.set(event.pointerId, pos);
    if (active.size >= 2) {
      drag = null;
      canvas.classList.remove("chart-panning");
      event.preventDefault();
      pinch = snapshot();
      return;
    }
    if (chartIsZoomed()) {
      drag = { pointerId: event.pointerId, lastX: pos.x, originX: pos.x, panning: false };
    }
  }, { passive: false });
  canvas.addEventListener("pointermove", (event) => {
    if (!active.has(event.pointerId)) return;
    const pos = locate(event);
    active.set(event.pointerId, pos);
    if (active.size >= 2 && pinch) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const pts = [...active.values()];
      const mid = (pts[0].x + pts[1].x) / 2;
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      applyChartPinch(pinch, mid, dist);
      return;
    }
    if (!drag || drag.pointerId !== event.pointerId || active.size !== 1 || !chartIsZoomed()) return;
    if (!drag.panning) {
      if (Math.abs(pos.x - drag.originX) < 4) return;
      drag.panning = true;
      canvas.classList.add("chart-panning");
      try {
        if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId);
      } catch (error) {
        /* A pointer that is already gone cannot be captured; sliding still works. */
      }
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    panChartByPixels(pos.x - drag.lastX);
    drag.lastX = pos.x;
    showChartLocationAt(pos.x);
  }, { passive: false });
  const release = (event) => {
    active.delete(event.pointerId);
    if (drag && drag.pointerId === event.pointerId) {
      drag = null;
      canvas.classList.remove("chart-panning");
    }
    try {
      if (canvas.hasPointerCapture && canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
    } catch (error) {
      /* Capture may already have been released with the pointer. */
    }
    if (active.size < 2) pinch = null;
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  syncChartZoomButtons();
}

function positionAtTime(track, elapsed) {
  if (!track?.time?.length) return null;
  const index = indexAtTime(track.time, elapsed);
  if (track.lat[index] == null || track.lon[index] == null) return null;
  return [track.lat[index], track.lon[index]];
}

function positionAtDistance(track, metres) {
  if (!track?.dist?.length) return null;
  let best = 0;
  let bestGap = Infinity;
  for (let index = 0; index < track.dist.length; index += 1) {
    const gap = Math.abs(track.dist[index] - metres);
    if (gap < bestGap) {
      bestGap = gap;
      best = index;
    }
  }
  if (track.lat[best] == null || track.lon[best] == null) return null;
  return [track.lat[best], track.lon[best]];
}

function placeMarker(key, latlng, style) {
  if (!latlng) {
    if (state[key]) {
      state.map.removeLayer(state[key]);
      state[key] = null;
    }
    return;
  }
  if (!state[key]) state[key] = L.circleMarker(latlng, style).addTo(state.map);
  else {
    state[key].setLatLng(latlng);
    state[key].setStyle(style);
  }
}

function readingAt(track, elapsed, key) {
  if (!track?.time?.length) return null;
  const value = track[key][indexAtTime(track.time, elapsed)];
  return value == null || !Number.isFinite(value) ? null : value;
}

function showLocations(xValue) {
  const track = state.hoverTrack;
  if (!track || !state.map) return;
  if (track.mode === "time") {
    placeMarker("cursor", positionAtTime(track.primary, xValue), {
      radius: 7, color: "#faf7f2", weight: 2, fillColor: activityColor(), fillOpacity: 1,
    });
    placeMarker("compareCursor", positionAtTime(track.compare, xValue), {
      radius: 7, color: "#faf7f2", weight: 2, fillColor: BENCHMARK_COLOR, fillOpacity: 1,
    });
    return;
  }
  placeMarker("compareCursor", null);
  placeMarker("cursor", positionAtDistance(track, xValue * 1000), {
    radius: 6, color: "#1c1915", weight: 2, fillColor: "#e2b657", fillOpacity: 1,
  });
}

function renderSimilar() {
  const filters = readFilters();
  const rows = state.similars
    .map((match) => ({ ...match, activity: state.byId.get(match.id) }))
    .filter((match) => match.activity && passesAttributes(match.activity, filters))
    .filter((match) => !state.pinIds || state.pinIds.has(match.id))
    .sort((left, right) => (left.activity.duration_s || 0) - (right.activity.duration_s || 0));
  const list = $("similar-list");
  list.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "No other workout shares 90% of this route under the current filters.";
    list.append(empty);
    return;
  }
  rows.forEach((match, index) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "similar-row";
    const activity = match.activity;
    const typeLabel = formatType(activity.type);
    row.innerHTML = `<strong>${index + 1}. ${activity.date} · ${typeLabel}</strong><br>${formatKm(activity.distance_m)} · ${formatDuration(activity.duration_s)} · ${Math.round(match.similarity * 100)}%`;
    if (state.compareId === match.id) row.setAttribute("aria-current", "true");
    row.addEventListener("click", () => startBenchmark(match));
    list.append(row);
  });
}

async function startBenchmark(match) {
  const response = await fetch(`/api/activities/${encodeURIComponent(match.id)}`);
  if (!response.ok) return;
  state.compareSeries = await response.json();
  mergePolylineFromDetail(state.compareSeries);
  state.compareId = match.id;
  state.compareReversed = Boolean(match.reversed);
  $("clear-benchmark").hidden = false;
  document.querySelector(".overlay-bar")?.classList.add("benchmarking");
  document.querySelector(".similar")?.classList.add("benchmarking");
  drawRouteLines();
  drawChart();
  renderBenchmark();
  renderSimilar();
}

function paceFromSpeed(mps) {
  if (mps == null || mps < 0.3) return null;
  return 60 / (mps * 3.6);
}

function renderBenchmark() {
  const target = state.byId.get(state.routeId);
  const benchmark = state.byId.get(state.compareId);
  const box = $("benchmark-summary");
  if (!target || !benchmark) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.replaceChildren();
  syncBenchMetricRadios();

  const tableWrap = document.createElement("div");
  tableWrap.className = "benchmark-compare table-wrap";
  const table = document.createElement("table");
  table.className = "benchmark-table";
  const metric = (label, left, right) => {
    const row = document.createElement("tr");
    row.append(cell(label), cell(left), cell(right));
    row.children[1].className = "col-target";
    row.children[2].className = "col-benchmark";
    return row;
  };
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  headRow.innerHTML = `<th>Metric</th><th class="col-target">Target</th><th class="col-benchmark">Benchmark</th>`;
  head.append(headRow);
  const body = document.createElement("tbody");
  body.append(
    metric("Date", target.date || "—", benchmark.date || "—"),
    metric("Time", target.time || "—", benchmark.time || "—"),
    metric("Type", formatType(target.type), formatType(benchmark.type)),
    metric("Distance", formatKm(target.distance_m), formatKm(benchmark.distance_m)),
    metric("Duration", formatDuration(target.duration_s), formatDuration(benchmark.duration_s)),
    metric("Pace", formatReading(paceFromSpeed(target.avg_speed_mps), "pace"), formatReading(paceFromSpeed(benchmark.avg_speed_mps), "pace")),
    metric("Avg speed", formatSpeed(target.avg_speed_mps), formatSpeed(benchmark.avg_speed_mps)),
    metric("Total ascent", target.ascent_m == null ? "—" : `${Math.round(target.ascent_m)} m`, benchmark.ascent_m == null ? "—" : `${Math.round(benchmark.ascent_m)} m`),
    metric("Total descent", target.descent_m == null ? "—" : `${Math.round(target.descent_m)} m`, benchmark.descent_m == null ? "—" : `${Math.round(benchmark.descent_m)} m`),
    metric("Avg heart rate", formatReading(target.avg_hr, "hr"), formatReading(benchmark.avg_hr, "hr")),
    metric("Avg temperature", formatReading(target.avg_temp_c, "temp"), formatReading(benchmark.avg_temp_c, "temp")),
  );
  table.append(head, body);
  tableWrap.append(table);
  box.append(tableWrap);
}

function clearBenchmark() {
  state.compareId = null;
  state.compareSeries = null;
  $("clear-benchmark").hidden = true;
  $("benchmark-summary").hidden = true;
  document.querySelector(".overlay-bar")?.classList.remove("benchmarking");
  document.querySelector(".similar")?.classList.remove("benchmarking");
  drawRouteLines();
  drawChart();
  renderSimilar();
}

function syncOverlayChecks() {
  document.querySelectorAll(".overlay-bar input[type=checkbox]").forEach((input) => {
    input.checked = state.overlays.includes(input.value);
  });
}

function canWrite() {
  return state.user && (state.user.role === "write" || state.user.role === "admin");
}

function applySiteBranding(settings) {
  if (!settings) return;
  const eyebrow = settings.site_eyebrow != null && String(settings.site_eyebrow).trim() !== ""
    ? String(settings.site_eyebrow).trim()
    : "Suunto";
  const title = settings.site_title != null && String(settings.site_title).trim() !== ""
    ? String(settings.site_title).trim()
    : "Training dashboard";
  const eyebrowEl = $("site-eyebrow");
  const titleEl = $("site-title");
  if (eyebrowEl) eyebrowEl.textContent = eyebrow;
  if (titleEl) titleEl.textContent = title;
  document.title = title;
  applyActivityColor(settings);
}

function syncActivityColorControls(hex) {
  const color = normalizeColor(hex) || DEFAULT_ACTIVITY_COLOR;
  const picker = $("activity-color-picker");
  const text = $("activity-color-text");
  if (picker) picker.value = color;
  if (text && document.activeElement !== text) {
    text.value = color;
    text.classList.remove("is-invalid");
  }
  document.querySelectorAll("#activity-color-swatches .color-swatch").forEach((btn) => {
    btn.setAttribute("aria-checked", btn.dataset.color === color ? "true" : "false");
  });
}

function setActivityColorDraft(value, { preview = true } = {}) {
  const normalized = normalizeColor(value);
  const text = $("activity-color-text");
  if (!normalized) {
    if (text) text.classList.add("is-invalid");
    return null;
  }
  if (text) text.classList.remove("is-invalid");
  syncActivityColorControls(normalized);
  if (preview) {
    if (!state.settings) state.settings = {};
    state.settings.activity_color = normalized;
    applyActivityColor(state.settings);
  }
  return normalized;
}

function wireActivityColorControls() {
  const swatches = $("activity-color-swatches");
  const picker = $("activity-color-picker");
  const text = $("activity-color-text");
  if (!swatches || swatches.dataset.ready) return;
  swatches.dataset.ready = "1";
  ACTIVITY_COLOR_PALETTE.forEach((color) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "color-swatch";
    btn.style.background = color;
    btn.dataset.color = color;
    btn.title = color;
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-label", `Use ${color}`);
    btn.addEventListener("click", () => setActivityColorDraft(color));
    swatches.append(btn);
  });
  if (picker) {
    picker.addEventListener("input", () => setActivityColorDraft(picker.value));
  }
  if (text) {
    text.addEventListener("input", () => {
      const normalized = normalizeColor(text.value);
      text.classList.toggle("is-invalid", Boolean(text.value.trim()) && !normalized);
      if (normalized) setActivityColorDraft(normalized);
    });
    text.addEventListener("change", () => {
      const normalized = setActivityColorDraft(text.value);
      if (!normalized && state.settings) syncActivityColorControls(activityColor());
    });
  }
}

function applyRoleUi() {
  const adminNav = $("nav-admin");
  if (adminNav) adminNav.hidden = !(state.user && state.user.role === "admin");
  syncSegmentComposer();
  syncNavHelpLink();
  document.querySelectorAll("[data-needs-write]").forEach((el) => {
    el.hidden = !canWrite();
  });
  const authBtn = $("btn-logout");
  if (authBtn) {
    if (state.authenticated) {
      authBtn.textContent = "Log out";
      authBtn.hidden = false;
    } else if (state.publicRead) {
      authBtn.textContent = "Sign in";
      authBtn.hidden = false;
    } else {
      authBtn.hidden = true;
    }
  }
}

function mergePolylinesMap(polylines) {
  if (!polylines || typeof polylines !== "object") return 0;
  let applied = 0;
  for (const activity of state.activities) {
    if (Object.prototype.hasOwnProperty.call(polylines, activity.id)) {
      applyPolyline(activity, polylines[activity.id]);
      applied += 1;
    }
  }
  return applied;
}

function afterPolylinesReady() {
  state.polylinesLoaded = true;
  if (!state.routeId) refreshView();
  else if (state.density) state.density.redraw();
  if (state.segmentDensity) state.segmentDensity.redraw();
}

async function fetchPolylinesPayload() {
  // Prefer query on /api/catalog — nested /api/catalog/polylines 404s on some hosts.
  const full = await fetch("/api/catalog?polylines=1", { credentials: "same-origin" });
  if (full.ok) {
    const payload = await full.json();
    const polylines = {};
    let sawPolyline = false;
    for (const activity of payload.activities || []) {
      if (activity && activity.id && activity.polyline) {
        sawPolyline = true;
        polylines[activity.id] = activity.polyline;
        if (activity.start_lat != null && activity.start_lon != null) {
          const row = state.byId.get(activity.id);
          if (row) {
            row.start_lat = activity.start_lat;
            row.start_lon = activity.start_lon;
            delete row._start;
          }
        }
      }
    }
    if (sawPolyline) return polylines;
  }
  const dedicated = await fetch("/api/polylines", { credentials: "same-origin" });
  if (!dedicated.ok) return null;
  const payload = await dedicated.json();
  return payload && payload.polylines ? payload.polylines : null;
}

async function loadPolylines() {
  if (state.polylinesLoading || state.polylinesLoaded) return;
  state.polylinesLoading = true;
  if (state.view === "activity" && !state.routeId) {
    $("status-line").textContent = "Loading map tracks…";
  }
  try {
    const polylines = await fetchPolylinesPayload();
    if (!polylines) return;
    mergePolylinesMap(polylines);
    afterPolylinesReady();
  } finally {
    state.polylinesLoading = false;
    if (!state.polylinesLoaded && state.view === "activity" && !state.routeId) {
      updateStatus(visibleActivities());
    }
  }
}

async function loadCatalog() {
  const response = await fetch("/api/catalog", { credentials: "same-origin" });
  if (response.status === 401) {
    window.location.href = "./";
    return;
  }
  if (!response.ok) throw new Error("Catalog request failed");
  const payload = await response.json();
  state.settings = payload.settings;
  state.activities = payload.activities;
  state.byId = new Map(payload.activities.map((activity) => [activity.id, activity]));
  state.polylinesLoaded = state.activities.length > 0
    && state.activities.every((activity) => activity.polyline != null && activity.polyline !== "");
  state.polylinesLoading = false;
  wireActivityColorControls();
  applySiteBranding(payload.settings);
  if (!state.map) {
    $("window-range").value = String(payload.settings.rolling_window_m);
    $("window-label").textContent = `${payload.settings.rolling_window_m} m`;
    setupMap();
  }
  if (state.view === "segment") ensureSegmentMap();
  syncRangeBounds();
  renderTypeFilters();
  refreshView();
  setTimeout(() => state.map && state.map.invalidateSize(), 80);
  if (!state.polylinesLoaded) loadPolylines();
}

function syncNavHelpLink() {
  const link = $("nav-help");
  if (!link) return;
  let section = state.view === "segment" || state.view === "admin" ? state.view : "activity";
  if (section === "admin" && !(state.user && state.user.role === "admin")) section = "activity";
  link.href = apiUrl(`/help.php?section=${section}`);
  const label = section === "segment" ? "Segment help" : section === "admin" ? "Admin help" : "Activity help";
  link.setAttribute("aria-label", label);
  link.title = label;
}

function showView(name) {
  if (name === "admin" && !(state.user && state.user.role === "admin")) {
    name = "activity";
  }
  state.view = name;
  const admin = name === "admin";
  $("workspace").hidden = admin;
  $("view-admin").hidden = !admin;
  $("view-map").hidden = name !== "activity";
  $("view-segment").hidden = name !== "segment";
  $("map-locations").hidden = name !== "activity";
  $("segment-locations").hidden = name !== "segment";
  $("nav-activity").classList.toggle("active", name === "activity");
  $("nav-segment").classList.toggle("active", name === "segment");
  $("nav-admin").classList.toggle("active", admin);
  document.body.classList.remove("nav-open");
  const menuToggle = $("menu-toggle");
  if (menuToggle) menuToggle.setAttribute("aria-expanded", "false");
  if (name === "activity" && state.map) {
    state.map.invalidateSize();
    setTimeout(() => state.map.invalidateSize(), 50);
  }
  if (name === "segment") {
    ensureSegmentMap();
    loadSavedSegments();
    if (state.segmentMap) {
      state.segmentMap.invalidateSize();
      setTimeout(() => {
        state.segmentMap.invalidateSize();
        if (state.segmentDensity) state.segmentDensity.redraw();
      }, 50);
    }
  }
  updateStatus();
  syncNavHelpLink();
  if (admin) loadAdminPanel();
}

async function loadAdminPanel() {
  const [statusRes, settingsRes, keysRes] = await Promise.all([
    fetch("/api/admin/status", { credentials: "same-origin" }),
    fetch("/api/admin/settings", { credentials: "same-origin" }),
    fetch("/api/admin/keys", { credentials: "same-origin" }),
  ]);
  if (statusRes.ok) {
    const status = await statusRes.json();
    const meta = status.meta || {};
    $("admin-data-status").innerHTML = [
      `<span>activities ${meta.activity_count ?? 0}</span>`,
      `<span>built ${meta.built_at || "—"}</span>`,
      `<span>format ${meta.format_version ?? "—"}</span>`,
    ].join("");
    $("admin-instructions").textContent = status.instructions || "";
  }
  if (settingsRes.ok) {
    const payload = await settingsRes.json();
    const settings = payload.settings || {};
    const form = $("settings-form");
    wireActivityColorControls();
    Array.from(form.elements).forEach((el) => {
      if (!el.name) return;
      if (settings[el.name] === undefined || settings[el.name] === null) return;
      if (el.name === "public_read") {
        el.value = settings.public_read ? "1" : "0";
        return;
      }
      if (el.name === "activity_color") {
        el.value = normalizeColor(settings.activity_color) || DEFAULT_ACTIVITY_COLOR;
        return;
      }
      el.value = settings[el.name];
    });
    syncActivityColorControls(settings.activity_color || DEFAULT_ACTIVITY_COLOR);
    const pack = $("pack-processing");
    if (pack) {
      const tip = (key, text) => {
        const tipId = `tip-pack-${key}`;
        const tipText = PACK_PROCESSING_TIPS[key] || "";
        return `<span class="pack-metric">${escapeHtml(text)}<span class="help-wrap"><button type="button" class="help-btn" aria-label="Help for ${escapeHtml(key)}" aria-describedby="${tipId}">?</button><span id="${tipId}" class="help-popover" role="tooltip">${escapeHtml(tipText)}</span></span></span>`;
      };
      pack.innerHTML = [
        tip("grid", `grid ${settings.grid_m ?? "—"} m`),
        tip("simplify", `simplify ${settings.simplify_m ?? "—"} m`),
        tip("sample", `sample ${settings.sample_m ?? "—"} m`),
        tip("series", `series max ${settings.series_max_points ?? "—"}`),
        tip("points", `min points ${settings.min_track_points ?? "—"}`),
        tip("distance", `min distance ${settings.min_distance_m ?? "—"} m`),
        tip("timezone", `timezone ${settings.local_tz || "—"}`),
      ].join("");
    }
  }
  if (keysRes.ok) {
    const payload = await keysRes.json();
    renderKeys(payload.keys || []);
  }
}

async function exportConfig() {
  const response = await fetch("/api/admin/export", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const note = $("import-note");
  if (!response.ok) {
    if (note) {
      note.hidden = false;
      note.textContent = "Export failed.";
    }
    return;
  }
  const blob = await response.blob();
  let filename = "dashboard_config.json";
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = /filename="([^"]+)"/.exec(disposition);
  if (match) filename = match[1];
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  if (note) {
    note.hidden = false;
    note.textContent = "Export downloaded.";
  }
}

function renderKeys(keys) {
  const list = $("key-list");
  list.replaceChildren();
  keys.forEach((key) => {
    const li = document.createElement("li");
    li.innerHTML = `<div><strong>${escapeHtml(key.label || "Key")}</strong><div class="hint">${escapeHtml(key.role)} · ${escapeHtml(key.id)}</div></div>`;
    const actions = document.createElement("div");
    actions.className = "key-actions";
    const rotate = document.createElement("button");
    rotate.type = "button";
    rotate.className = "text-button";
    rotate.textContent = "Rotate";
    rotate.addEventListener("click", () => rotateKey(key.id));
    const del = document.createElement("button");
    del.type = "button";
    del.className = "text-button";
    del.textContent = "Delete";
    del.addEventListener("click", () => deleteKey(key.id));
    actions.append(rotate, del);
    li.append(actions);
    list.append(li);
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function saveSettings(event) {
  event.preventDefault();
  const form = event.target;
  const body = {};
  Array.from(form.elements).forEach((el) => {
    if (!el.name) return;
    if (el.name === "public_read") {
      body.public_read = el.value === "1";
      return;
    }
    if (el.name === "site_eyebrow" || el.name === "site_title") {
      body[el.name] = el.value;
      return;
    }
    if (el.name === "activity_color") {
      body.activity_color = normalizeColor(el.value) || DEFAULT_ACTIVITY_COLOR;
      return;
    }
    body[el.name] = el.value === "" ? null : Number(el.value);
  });
  const response = await fetch("/api/admin/settings", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const note = $("settings-note");
  note.hidden = false;
  note.textContent = response.ok ? "Settings saved." : "Could not save settings.";
  if (response.ok) {
    const payload = await response.json();
    state.settings = payload.settings;
    state.publicRead = Boolean(payload.settings && payload.settings.public_read);
    applySiteBranding(payload.settings);
  }
}

async function createKey(event) {
  event.preventDefault();
  const form = event.target;
  const body = {
    label: form.label.value,
    role: form.role.value,
  };
  const response = await fetch("/api/admin/keys", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    window.alert(payload.detail || "Could not create key");
    return;
  }
  const note = $("key-plain-note");
  note.hidden = false;
  note.textContent = `New key (copy now): ${payload.plain}`;
  form.reset();
  loadAdminPanel();
}

async function rotateKey(id) {
  if (!window.confirm("Rotate this key? Existing devices using it will need the new key.")) return;
  const response = await fetch(`/api/admin/keys/${encodeURIComponent(id)}`, {
    method: "PATCH",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rotate: true }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    window.alert(payload.detail || "Rotate failed");
    return;
  }
  const note = $("key-plain-note");
  note.hidden = false;
  note.textContent = `Rotated key (copy now): ${payload.plain}`;
  loadAdminPanel();
}

async function deleteKey(id) {
  if (!window.confirm("Delete this access key?")) return;
  const response = await fetch(`/api/admin/keys/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "same-origin",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    window.alert(payload.detail || "Delete failed");
    return;
  }
  loadAdminPanel();
}

async function importConfig(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const text = await file.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch (error) {
    window.alert("Invalid JSON");
    return;
  }
  const response = await fetch("/api/admin/import", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const note = $("import-note");
  note.hidden = false;
  note.textContent = response.ok ? "Import complete." : "Import failed.";
  if (response.ok) loadAdminPanel();
  event.target.value = "";
}

function bindEvents() {
  $("nav-activity").addEventListener("click", () => showView("activity"));
  $("nav-segment").addEventListener("click", () => showView("segment"));
  $("nav-admin").addEventListener("click", () => showView("admin"));
  if ($("btn-logout")) {
    $("btn-logout").addEventListener("click", async () => {
      if (!state.authenticated) {
        window.location.href = "./?signin=1";
        return;
      }
      await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
      window.location.href = "./";
    });
  }
  if ($("menu-toggle")) {
    $("menu-toggle").addEventListener("click", () => {
      const open = !document.body.classList.contains("nav-open");
      document.body.classList.toggle("nav-open", open);
      $("menu-toggle").setAttribute("aria-expanded", open ? "true" : "false");
    });
  }
  if ($("filters-toggle")) {
    $("filters-toggle").addEventListener("click", () => {
      const body = $("filters-body");
      const collapsed = body.classList.toggle("collapsed");
      $("filters-toggle").textContent = collapsed ? "Show" : "Hide";
      $("filters-toggle").setAttribute("aria-expanded", collapsed ? "false" : "true");
      setTimeout(() => {
        if (state.map) state.map.invalidateSize();
        if (state.segmentMap) state.segmentMap.invalidateSize();
      }, 50);
    });
  }
  if ($("settings-form")) $("settings-form").addEventListener("submit", saveSettings);
  if ($("key-create-form")) $("key-create-form").addEventListener("submit", createKey);
  if ($("btn-export")) $("btn-export").addEventListener("click", exportConfig);
  if ($("import-file")) $("import-file").addEventListener("change", importConfig);
  $("clear-segment-pins").addEventListener("click", clearSegmentPins);
  if ($("segment-mirror")) $("segment-mirror").addEventListener("click", mirrorSegmentPins);
  if ($("segment-add")) $("segment-add").addEventListener("click", onSegmentAddClick);
  if ($("segment-name")) {
    $("segment-name").addEventListener("input", () => {
      showSegmentNote("");
      syncSegmentComposer();
    });
  }
  $("saved-segment-search").addEventListener("input", () => {
    state.savedSegmentQuery = $("saved-segment-search").value;
    state.savedSegmentPage = 1;
    renderSavedSegments();
  });
  $("saved-segment-prev").addEventListener("click", () => {
    state.savedSegmentPage -= 1;
    renderSavedSegments();
  });
  $("saved-segment-next").addEventListener("click", () => {
    state.savedSegmentPage += 1;
    renderSavedSegments();
  });
  $("segment-table").addEventListener("click", (event) => {
    const row = event.target.closest("tr[data-id]");
    if (!row) return;
    openSegmentActivity(row.dataset.id);
  });
  ["date-from", "date-to"].forEach((id) => {
    $(id).addEventListener("input", () => {
      constrainDateInputs();
      state.resultsPage = 1;
      refreshView();
    });
    $(id).addEventListener("change", constrainDateInputs);
  });
  function bindRangeSpec(spec, onChange) {
    [`${spec.key}-min`, `${spec.key}-max`].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener("input", (event) => {
        onRangeInput(spec, event);
        if (onChange) onChange();
      });
    });
    const loInput = $(`${spec.key}-lo-input`);
    const hiInput = $(`${spec.key}-hi-input`);
    if (loInput) {
      loInput.addEventListener("change", () => {
        commitRangeInput(spec, "lo");
        if (onChange) onChange();
      });
      loInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          loInput.blur();
        }
      });
    }
    if (hiInput) {
      hiInput.addEventListener("change", () => {
        commitRangeInput(spec, "hi");
        if (onChange) onChange();
      });
      hiInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          hiInput.blur();
        }
      });
    }
  }
  RANGE_SPECS.forEach((spec) => bindRangeSpec(spec));
  bindRangeSpec(SEGDIST_SPEC, () => {
    renderSegmentTable();
    if (state.view === "segment") updateStatus();
  });
  $("clear-filters").addEventListener("click", () => {
    $("date-from").value = "";
    $("date-to").value = "";
    if ($("filter-search")) $("filter-search").value = "";
    state.rangeTouched = {};
    state.resultsPage = 1;
    syncRangeBounds();
    syncSegmentDistFilter();
    typeFilterInputs().forEach((input) => { input.checked = true; });
    updateTypeLabel();
    refreshView();
  });
  if ($("filter-search")) {
    let searchTimer = null;
    $("filter-search").addEventListener("input", () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.resultsPage = 1;
        refreshView();
      }, 160);
    });
  }
  if ($("result-prev")) {
    $("result-prev").addEventListener("click", () => {
      if (state.resultsPage <= 1) return;
      state.resultsPage -= 1;
      refreshView();
    });
  }
  if ($("result-next")) {
    $("result-next").addEventListener("click", () => {
      state.resultsPage += 1;
      refreshView();
    });
  }
  if ($("result-page-input")) {
    const jumpToPage = () => {
      const input = $("result-page-input");
      const pages = Math.max(1, Math.ceil(visibleActivities().length / RESULTS_PAGE_SIZE));
      let page = Number.parseInt(input.value, 10);
      if (!Number.isFinite(page)) page = state.resultsPage;
      page = Math.min(Math.max(page, 1), pages);
      if (page === state.resultsPage) {
        input.value = String(page);
        return;
      }
      state.resultsPage = page;
      refreshView();
    };
    $("result-page-input").addEventListener("change", jumpToPage);
    $("result-page-input").addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        jumpToPage();
      }
    });
  }
  const blockReadonlyEdit = (event) => {
    if (canWrite()) return;
    event.preventDefault();
    event.target.blur();
  };
  if ($("route-name")) {
    $("route-name").addEventListener("mousedown", blockReadonlyEdit);
    $("route-name").addEventListener("focus", (event) => {
      if (!canWrite()) {
        event.target.blur();
        return;
      }
      $("route-name").select();
    });
    $("route-name").addEventListener("blur", () => { saveRouteMeta().catch(() => {}); });
    $("route-name").addEventListener("keydown", (event) => {
      if (!canWrite()) {
        event.preventDefault();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        $("route-name").blur();
      }
    });
  }
  if ($("route-description")) {
    $("route-description").addEventListener("mousedown", blockReadonlyEdit);
    $("route-description").addEventListener("focus", (event) => {
      if (!canWrite()) event.target.blur();
    });
    $("route-description").addEventListener("keydown", (event) => {
      if (!canWrite()) event.preventDefault();
    });
    $("route-description").addEventListener("blur", () => { saveRouteMeta().catch(() => {}); });
  }
  $("type-toggle").addEventListener("click", () => {
    const menu = $("type-list");
    const open = menu.hidden;
    menu.hidden = !open;
    $("type-toggle").setAttribute("aria-expanded", open ? "true" : "false");
    if (open) placeTypeMenu();
  });
  document.addEventListener("click", (event) => {
    const menu = $("type-list");
    if (menu.hidden) return;
    if ($("type-toggle").contains(event.target) || menu.contains(event.target)) return;
    menu.hidden = true;
    $("type-toggle").setAttribute("aria-expanded", "false");
  });
  window.addEventListener("resize", () => {
    if (!$("type-list").hidden) placeTypeMenu();
  });
  $("clear-pins").addEventListener("click", clearPins);
  $("result-table").querySelectorAll("th button").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.sort;
      if (state.sortKey === key) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
      else {
        state.sortKey = key;
        state.sortDir = key === "date" ? "desc" : "asc";
      }
      state.resultsPage = 1;
      refreshView();
    });
  });
  $("segment-table").querySelectorAll("th button").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.sort;
      if (state.segmentSortKey === key) {
        state.segmentSortDir = state.segmentSortDir === "asc" ? "desc" : "asc";
      } else {
        state.segmentSortKey = key;
        state.segmentSortDir = key === "date" ? "desc" : "asc";
      }
      renderSegmentTable();
    });
  });
  $("route-back").addEventListener("click", closeRoute);
  if ($("route-export-gpx")) $("route-export-gpx").addEventListener("click", exportRouteGpx);
  bindChartZoom();
  $("clear-benchmark").addEventListener("click", clearBenchmark);
  document.querySelectorAll('input[name="bench-metric"]').forEach((input) => {
    input.addEventListener("change", () => {
      if (!input.checked) return;
      state.benchMetric = input.value === "hr" ? "hr" : "pace";
      if (state.chart) state.chart.update("none");
    });
  });
  syncBenchMetricRadios();
  document.querySelectorAll(".overlay-bar input[type=checkbox]").forEach((input) => {
    input.addEventListener("change", () => {
      if (input.checked) {
        const next = state.overlays.filter((key) => key !== input.value);
        next.push(input.value);
        while (next.length > 2) next.shift();
        state.overlays = next;
      } else {
        state.overlays = state.overlays.filter((key) => key !== input.value);
      }
      syncOverlayChecks();
      drawChart();
    });
  });
  syncOverlayChecks();
  $("window-range").addEventListener("input", () => {
    $("window-label").textContent = `${$("window-range").value} m`;
    if (state.series) drawChart();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.routeId) closeRoute();
  });
}

async function boot() {
  const me = await fetch("/api/me", { credentials: "same-origin" });
  if (!me.ok) {
    window.location.href = "./";
    return;
  }
  const payload = await me.json();
  state.user = payload.user;
  state.authenticated = Boolean(payload.authenticated);
  state.publicRead = Boolean(payload.public_read);
  applyRoleUi();
  constrainDateInputs();
  bindEvents();
  await loadCatalog();
}

boot().catch((error) => {
  $("status-line").textContent = "Could not load the catalog.";
  console.error(error);
});
