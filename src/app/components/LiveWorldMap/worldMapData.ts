/**
 * Country outlines for the live world map, ported from the Belnet mobile app
 * (lib/src/map/world_map_data.dart). The data is Natural Earth 110m (public
 * domain), bundled with the app: no map tiles are fetched, so drawing the map
 * never reveals the user's location to a third party.
 */
import worldMapGeoJson from '../../../../images/world_map.json';
import { Point, project, Rect } from './mapProjection';

type Ring = Array<[number, number]>; // [longitude, latitude]

type Feature = {
  properties: { name: string; admin: string; continent: string };
  geometry:
    | { type: 'Polygon'; coordinates: Array<Ring> }
    | { type: 'MultiPolygon'; coordinates: Array<Array<Ring>> };
};

export type CountryShape = {
  /** Short display name ("United States", "Czech Rep."). */
  name: string;
  /** Long administrative name ("United States of America"). */
  admin: string;
  /** Rings in normalised map space (0..1). */
  rings: Array<Array<Point>>;
  /** SVG path in normalised map space (0..1). */
  path: string;
  bounds: Rect;
  /**
   * Bounds of the largest polygon only (mainland France without French
   * Guiana, the contiguous US without Alaska): what the camera frames.
   */
  mainBounds: Rect;
};

const ringBounds = (ring: Array<Point>): Rect => {
  const xs = ring.map((p) => p.x);
  const ys = ring.map((p) => p.y);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys)
  };
};

const unionRect = (a: Rect, b: Rect): Rect => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom)
});

/** Shoelace area of a ring, used to find a country's largest polygon. */
const ringArea = (ring: Array<Point>): number => {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j].x + ring[i].x) * (ring[j].y - ring[i].y);
  }
  return Math.abs(sum / 2);
};

const ringToPath = (ring: Array<Point>): string =>
  ring
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'}${p.x.toFixed(5)} ${p.y.toFixed(5)}`
    )
    .join('') + 'Z';

const parseCountries = (): Array<CountryShape> => {
  const features = (worldMapGeoJson as unknown as { features: Array<Feature> })
    .features;
  const countries: Array<CountryShape> = [];
  for (const feature of features) {
    const polygons =
      feature.geometry.type === 'Polygon'
        ? [feature.geometry.coordinates]
        : feature.geometry.coordinates;
    const rings: Array<Array<Point>> = [];
    let mainBounds: Rect | undefined;
    let mainArea = -1;
    for (const polygon of polygons) {
      polygon.forEach((ring, index) => {
        const projected = ring.map(([lon, lat]) => project(lat, lon));
        rings.push(projected);
        // outer ring of each polygon decides the "main" part
        if (index === 0) {
          const area = ringArea(projected);
          if (area > mainArea) {
            mainArea = area;
            mainBounds = ringBounds(projected);
          }
        }
      });
    }
    if (!rings.length || !mainBounds) {
      continue;
    }
    countries.push({
      name: feature.properties.name,
      admin: feature.properties.admin,
      rings,
      path: rings.map(ringToPath).join(''),
      bounds: rings.map(ringBounds).reduce(unionRect),
      mainBounds
    });
  }
  return countries;
};

let cachedCountries: Array<CountryShape> | undefined;

/** Parsed once, on first use. */
export const getCountries = (): Array<CountryShape> => {
  if (!cachedCountries) {
    cachedCountries = parseCountries();
  }
  return cachedCountries;
};

const insideRing = (point: Point, ring: Array<Point>): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
};

const insideRect = (point: Point, r: Rect): boolean =>
  point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom;

/** The country containing a normalised map point (even-odd over all rings). */
export const countryAt = (point: Point): CountryShape | undefined =>
  getCountries().find((country) => {
    if (!insideRect(point, country.bounds)) {
      return false;
    }
    let inside = false;
    for (const ring of country.rings) {
      if (insideRing(point, ring)) {
        inside = !inside;
      }
    }
    return inside;
  });

// --- country-name matching (exit node list / IP lookup names) ---

/** Lower-case, accent- and punctuation-insensitive key. */
export const normalizeCountryKey = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Common spellings -> key of a name in the map data (from the mobile app). */
const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'united states',
  us: 'united states',
  'u s a': 'united states',
  america: 'united states',
  uk: 'united kingdom',
  'u k': 'united kingdom',
  'great britain': 'united kingdom',
  britain: 'united kingdom',
  england: 'united kingdom',
  scotland: 'united kingdom',
  wales: 'united kingdom',
  'south korea': 'korea',
  'republic of korea': 'korea',
  'korea republic of': 'korea',
  'korea south': 'korea',
  'north korea': 'dem rep korea',
  'korea democratic people s republic of': 'dem rep korea',
  czechia: 'czech rep',
  'czech republic': 'czech rep',
  'the netherlands': 'netherlands',
  holland: 'netherlands',
  'russian federation': 'russia',
  'russia federation': 'russia',
  bosnia: 'bosnia and herz',
  'north macedonia': 'macedonia',
  eswatini: 'swaziland',
  turkiye: 'turkey',
  'ivory coast': 'cote d ivoire',
  laos: 'lao pdr',
  'lao people s democratic republic': 'lao pdr',
  'viet nam': 'vietnam',
  'dr congo': 'dem rep congo',
  drc: 'dem rep congo',
  'congo democratic republic of the': 'dem rep congo',
  'republic of the congo': 'congo',
  uae: 'united arab emirates',
  'iran islamic republic of': 'iran',
  'syrian arab republic': 'syria',
  'moldova republic of': 'moldova',
  'tanzania united republic of': 'tanzania',
  'bolivia plurinational state of': 'bolivia',
  'venezuela bolivarian republic of': 'venezuela',
  'myanmar burma': 'myanmar',
  burma: 'myanmar',
  'republic of lithuania': 'lithuania',
  'republic of serbia': 'serbia',
  'east timor': 'timor leste'
};

let countriesByKey: Map<string, CountryShape> | undefined;

/** The country with this name (or a common alias), if the map has it. */
export const countryByName = (name?: string): CountryShape | undefined => {
  if (!name) {
    return undefined;
  }
  if (!countriesByKey) {
    countriesByKey = new Map();
    for (const country of getCountries()) {
      const nameKey = normalizeCountryKey(country.name);
      const adminKey = normalizeCountryKey(country.admin);
      if (!countriesByKey.has(nameKey)) {
        countriesByKey.set(nameKey, country);
      }
      if (!countriesByKey.has(adminKey)) {
        countriesByKey.set(adminKey, country);
      }
    }
  }
  const key = normalizeCountryKey(name);
  return countriesByKey.get(COUNTRY_ALIASES[key] ?? key);
};

/**
 * Country to highlight for a marker. A known country name wins (exit node
 * list, IP lookup); without one, the country containing the point.
 * A named country the 110m outlines do not have (Singapore, Hong Kong, ...)
 * gets no highlight, only the marker: the point would otherwise fall in, or
 * next to, a neighbouring country and highlight the wrong one.
 */
export const resolveCountry = (
  point?: Point,
  name?: string
): CountryShape | undefined => {
  if (name) {
    return countryByName(name);
  }
  return point ? countryAt(point) : undefined;
};
