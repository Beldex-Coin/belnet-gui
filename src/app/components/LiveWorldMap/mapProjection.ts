/**
 * Map maths for the live world map, ported from the Belnet mobile app
 * (lib/src/map/map_projection.dart).
 *
 * Miller cylindrical projection normalised to the unit square. The map data
 * (Natural Earth 110m) has no Antarctica, so the band is cropped to
 * MIN_LATITUDE..MAX_LATITUDE. x = 0 is longitude -180, x = 1 is +180;
 * y = 0 is MAX_LATITUDE (north), y = 1 is MIN_LATITUDE (south).
 */

export type Point = { x: number; y: number };
export type Rect = { left: number; top: number; right: number; bottom: number };

export const MIN_LATITUDE = -58;
export const MAX_LATITUDE = 84;

const millerY = (latDeg: number): number => {
  const phi = (latDeg * Math.PI) / 180;
  return 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * phi));
};

const Y_TOP = millerY(MAX_LATITUDE);
const Y_BOTTOM = millerY(MIN_LATITUDE);

/** Width / height of the projected band (about 1.99). */
export const MAP_ASPECT_RATIO = (2 * Math.PI) / (Y_TOP - Y_BOTTOM);

const clampNumber = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

/** Projects latitude / longitude to normalised map space (0..1). */
export const project = (latitude: number, longitude: number): Point => ({
  x: (clampNumber(longitude, -180, 180) + 180) / 360,
  y:
    (Y_TOP - millerY(clampNumber(latitude, MIN_LATITUDE, MAX_LATITUDE))) /
    (Y_TOP - Y_BOTTOM)
});

/** Uniform scale + translation: what the map camera applies to the map. */
export type Camera = { scale: number; tx: number; ty: number };

export type Size = { width: number; height: number };

export const toScreen = (camera: Camera, mapPoint: Point): Point => ({
  x: mapPoint.x * camera.scale + camera.tx,
  y: mapPoint.y * camera.scale + camera.ty
});

/**
 * Keeps the camera inside sensible bounds: a map larger than the viewport
 * always covers it (no empty edges); a smaller one stays fully visible.
 */
export const clampCamera = (
  camera: Camera,
  viewport: Size,
  mapSize: Size
): Camera => {
  const scaledW = mapSize.width * camera.scale;
  const scaledH = mapSize.height * camera.scale;
  const rangeX = viewport.width - scaledW;
  const rangeY = viewport.height - scaledH;
  return {
    scale: camera.scale,
    tx: clampNumber(camera.tx, Math.min(0, rangeX), Math.max(0, rangeX)),
    ty: clampNumber(camera.ty, Math.min(0, rangeY), Math.max(0, rangeY))
  };
};

/**
 * Camera that frames `points` (map coordinates) inside `frame` (screen
 * coordinates). One point is centred in the frame at `singlePointScale`;
 * several are fitted into the frame, the scale clamped to minScale..maxScale.
 */
export const focusCamera = ({
  points,
  frame,
  viewport,
  mapSize,
  minScale = 1,
  maxScale = 6,
  singlePointScale = 4.5
}: {
  points: Array<Point>;
  frame: Rect;
  viewport: Size;
  mapSize: Size;
  minScale?: number;
  maxScale?: number;
  singlePointScale?: number;
}): Camera => {
  const frameW = frame.right - frame.left;
  const frameH = frame.bottom - frame.top;
  const frameCentre = {
    x: frame.left + frameW / 2,
    y: frame.top + frameH / 2
  };
  let scale: number;
  let centre: Point;
  if (points.length === 1) {
    scale = singlePointScale;
    centre = points[0];
  } else {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    scale = Math.min(
      frameW / Math.max(right - left, 1),
      frameH / Math.max(bottom - top, 1)
    );
    centre = { x: (left + right) / 2, y: (top + bottom) / 2 };
  }
  scale = clampNumber(scale, minScale, maxScale);
  return clampCamera(
    {
      scale,
      tx: frameCentre.x - centre.x * scale,
      ty: frameCentre.y - centre.y * scale
    },
    viewport,
    mapSize
  );
};

const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/** Camera part-way from `from` to `to`; the scale moves geometrically. */
export const interpolateCamera = (
  from: Camera,
  to: Camera,
  progress: number
): Camera => {
  const k = easeInOutCubic(clampNumber(progress, 0, 1));
  return {
    scale: from.scale * Math.pow(to.scale / from.scale, k),
    tx: from.tx + (to.tx - from.tx) * k,
    ty: from.ty + (to.ty - from.ty) * k
  };
};

export const sameCamera = (a: Camera, b: Camera): boolean =>
  Math.abs(a.scale - b.scale) < 1e-3 &&
  Math.abs(a.tx - b.tx) < 0.05 &&
  Math.abs(a.ty - b.ty) < 0.05;
