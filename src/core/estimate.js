// The two numbers no dataset measures per point - litter and noise - built as
// open formulas from real inputs. Every weight is a named constant with its
// reason, and every input reports its own share of the result ("effect"), so
// the card can say exactly what drove the number. These are estimates, are
// labelled as such everywhere, and the weights are judgement, not a fit.
//
// Inputs (any may be null/undefined = could not be read):
//   pop               people/km² (GHSL 2020, 0.1° cell)
//   roadDensity       km of road per km² within the radius (OSM), all classes
//   majorRoadDensity  km of motorway/trunk/primary/secondary per km² (OSM)
//   railDensity       km of rail/tram/subway per km² (OSM)
//   airportKm         km to the nearest airport with an IATA code, Infinity if none within 8 km
//   coastKm           km to the nearest coastline, Infinity if none within 2 km
//   terrainCode       WorldCover class at the point

// --- Litter -----------------------------------------------------------------
// coverage % = LITTER_BASE * e^(LITTER_K * index), index = the sum of terms.
// Calibrated so: empty land ≈ 0.2 %, a village ≈ 0.7 %, a suburb ≈ 3.7 %,
// a dense built-up core ≈ 12 %; capped at 40 %.
const LITTER_BASE = 0.2; // % - dropped and wind-blown litter reaches everywhere people do
const LITTER_K = 0.89;
const LITTER_CAP = 40;
const W_POP = 0.9; // per decade of people/km²: litter follows people first
const W_ROADS = 0.6; // per decade of (1 + road km/km²): roadsides are the largest share in litter surveys
const COAST_KM = 2; // within 2 km of a coast...
const W_COAST = 0.4; // ...beaches collect marine and visitor litter
// Built-up and fields collect more; snow, mangrove and tundra are visited less.
const TERRAIN = { 50: 0.3, 40: 0.1, 70: -0.5, 95: -0.2, 100: -0.3 };

// --- Sound ------------------------------------------------------------------
// Lden = 10·log10(sum of sound energies). Energies add, so a road and a
// railway together are louder than either, but not twice the dB.
const QUIET_DB = 35; // rural day-and-night background
const E_MAJOR = 3.2e5; // per km/km² of major road: 5 km/km² ≈ 62 dB
const E_MINOR = 2.1e4; // per km/km² of other road: 15 km/km² ≈ 55 dB
const E_RAIL = 3.2e5; // per km/km² of rail: 1 km/km² ≈ 55 dB
const E_AIRPORT = 10 ** 6.5; // at the airport, falling off with distance:
const AIRPORT_FALLOFF_KM = 2; // ≈ 58 dB at 3 km, ≈ 49 dB at 7 km
const E_PEOPLE = 12.5; // per person/km²: 8000/km² ≈ 50 dB of voices, doors, deliveries
const DB_MIN = 30;
const DB_MAX = 80;

import { WORLDCOVER } from './terrain.js';

const NEAR = { coast: 'none within 2 km', airport: 'none within 8 km' };

// What the card prints for an input: words for "none nearby" (Infinity does
// not survive JSON) and for the land-cover class, a rounded number otherwise.
function display(key, value, unit) {
  if (value === Infinity) return NEAR[key] || 'none nearby';
  if (key === 'terrain') return WORLDCOVER[value] || String(value);
  const n = Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${n.toLocaleString('en-US')}${unit ? ' ' + unit : ''}`;
}

const has = (v) => v !== null && v !== undefined && !Number.isNaN(v);

function confidence(missing, total) {
  if (!missing.length) return 'high';
  return missing.length >= total / 2 ? 'low' : 'medium';
}

function round(v, dp) {
  const f = 10 ** dp;
  return Math.round(v * f) / f;
}

export function litterEstimate(inp) {
  const terms = [];
  const missing = [];
  const add = (key, label, value, unit, term, present) => {
    if (!present) missing.push(label);
    else terms.push({ key, label, value, unit, term });
  };
  add('pop', 'Population density', inp.pop, 'people/km²', W_POP * Math.log10(1 + (inp.pop || 0)), has(inp.pop));
  add('roads', 'Road density', inp.roadDensity, 'km/km²', W_ROADS * Math.log10(1 + (inp.roadDensity || 0)), has(inp.roadDensity));
  add('coast', 'Distance to coast', inp.coastKm, 'km', inp.coastKm <= COAST_KM ? W_COAST : 0, has(inp.coastKm));
  add('terrain', 'Land cover', inp.terrainCode, '', TERRAIN[inp.terrainCode] || 0, has(inp.terrainCode));
  const index = terms.reduce((s, t) => s + t.term, 0);
  const value = Math.min(LITTER_CAP, LITTER_BASE * Math.exp(LITTER_K * index));
  // The value above the baseline is shared by each term's part of the index;
  // a negative term (snow) gets a negative share.
  const above = value - LITTER_BASE;
  const inputs = [{ key: 'base', label: 'Everywhere baseline', value: LITTER_BASE, unit: '%', effect: LITTER_BASE, display: '0.2 %' }]
    .concat(terms.map((t) => ({
      key: t.key, label: t.label, value: Number.isFinite(t.value) ? t.value : null, unit: t.unit, display: display(t.key, t.value, t.unit),
      effect: round(index ? (t.term / index) * above : 0, 2),
    })));
  return { value: round(value, 2), unit: '%', inputs, missing, confidence: confidence(missing, 4) };
}

export function soundEstimate(inp) {
  const parts = [];
  const missing = [];
  const add = (key, label, value, unit, energy, present) => {
    if (!present) missing.push(label);
    else parts.push({ key, label, value, unit, energy });
  };
  add('major', 'Major roads', inp.majorRoadDensity, 'km/km²', E_MAJOR * (inp.majorRoadDensity || 0), has(inp.majorRoadDensity));
  const minor = has(inp.roadDensity) && has(inp.majorRoadDensity) ? Math.max(0, inp.roadDensity - inp.majorRoadDensity) : inp.roadDensity;
  add('minor', 'Other roads', minor, 'km/km²', E_MINOR * (minor || 0), has(minor));
  add('rail', 'Railways', inp.railDensity, 'km/km²', E_RAIL * (inp.railDensity || 0), has(inp.railDensity));
  const airportE = Number.isFinite(inp.airportKm) ? E_AIRPORT * Math.exp(-inp.airportKm / AIRPORT_FALLOFF_KM) : 0;
  add('airport', 'Nearest airport', inp.airportKm, 'km', airportE, has(inp.airportKm));
  add('pop', 'Population density', inp.pop, 'people/km²', E_PEOPLE * (inp.pop || 0), has(inp.pop));
  const quiet = 10 ** (QUIET_DB / 10);
  const extra = parts.reduce((s, p) => s + p.energy, 0);
  const value = Math.min(DB_MAX, Math.max(DB_MIN, 10 * Math.log10(quiet + extra)));
  // The dB above the quiet baseline is shared by each source's energy.
  const above = value - QUIET_DB;
  const inputs = [{ key: 'base', label: 'Quiet baseline', value: QUIET_DB, unit: 'dB', effect: QUIET_DB, display: '35 dB' }]
    .concat(parts.map((p) => ({
      key: p.key, label: p.label, value: Number.isFinite(p.value) ? p.value : null, unit: p.unit, display: display(p.key, p.value, p.unit),
      effect: round(extra > 0 ? (p.energy / extra) * above : 0, 2),
    })));
  return { value: round(value, 1), unit: 'dB(A)', inputs, missing, confidence: confidence(missing, 5) };
}
