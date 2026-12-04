import React from 'react';
import styled, { css, keyframes } from 'styled-components';
import {
  Camera,
  clampCamera,
  focusCamera,
  interpolateCamera,
  MAP_ASPECT_RATIO,
  Point,
  project,
  sameCamera,
  toScreen
} from './mapProjection';
import { CountryShape, getCountries, resolveCountry } from './worldMapData';

/**
 * Live world map on the main screen (replaces the static dotted map).
 *
 *  - disconnected: a marker on the device's location, its country highlighted
 *  - connecting / switching: no marker (the ON/OFF button shows progress)
 *  - connected: a marker on the exit node's location, its country highlighted
 *
 * The camera glides to the marker's country, framing it in the strip between
 * the logo and the ON/OFF button. The panel keeps the shape and colours of
 * the previous map artwork (curved cradle around the button).
 */

export type MapPhase = 'disconnected' | 'connecting' | 'connected';

export type MapMarker = {
  latitude: number;
  longitude: number;
  /** First part of the label: "You", or the exit node name. */
  title: string;
  /** Place shown after the title; defaults to the country on the map. */
  place?: string;
  /** Country name, used when the point falls outside the map's outlines. */
  country?: string;
};

export type LiveWorldMapProps = {
  phase: MapPhase;
  origin?: MapMarker;
  exit?: MapMarker;
  dark: boolean;
};

// --- geometry of the panel (same as images/Desktop_map_*.svg) ---
const VIEW_W = 421;
const VIEW_H = 330.5;
const OUTER_PANEL =
  'M0,0h420.6v329.5c0,0-57,1.1-105.4-17.1s-61.3-59.3-104.9-59.3s-56.5,35.1-105.2,59.3S0,329.5,0,329.5V0z';
const INNER_PANEL =
  'M0,0h420.6v315.8c0,0-57,1-105.4-16.4s-61.3-56.9-104.9-56.9s-56.5,33.6-105.2,56.9S0,315.8,0,315.8V0z';

const VIEWPORT = { width: VIEW_W, height: 315.8 };
// the whole world fits the width at scale 1
const MAP_SIZE = { width: VIEW_W, height: VIEW_W / MAP_ASPECT_RATIO };
// world view: the map sits where the old dotted map was
const WORLD_CAMERA: Camera = clampCamera(
  { scale: 1, tx: 0, ty: 38 },
  VIEWPORT,
  MAP_SIZE
);
// visible strip between the logo / status text and the ON/OFF button
const FOCUS_FRAME = { left: 120, top: 118, right: 300, bottom: 210 };

const CAMERA_ANIMATION_MS = 950;

type Palette = {
  outer: string;
  inner: string;
  land: string;
  border: string;
  origin: string;
  exit: string;
  ring: string;
  pillBackground: string;
  pillText: string;
};

const DARK: Palette = {
  outer: '#272737',
  inner: '#181821',
  land: 'rgba(120, 144, 156, 0.26)',
  border: '#181821',
  origin: '#4D8DFF',
  exit: '#00DC00',
  ring: '#FFFFFF',
  pillBackground: 'rgba(37, 37, 50, 0.94)',
  pillText: '#EBEBEB'
};

const LIGHT: Palette = {
  outer: '#F8F8F8',
  inner: '#EBEBEB',
  land: 'rgba(79, 106, 120, 0.24)',
  border: '#EBEBEB',
  origin: '#2F6FE0',
  exit: '#00C000',
  ring: '#FFFFFF',
  pillBackground: 'rgba(255, 255, 255, 0.96)',
  pillText: '#222222'
};

const pulse = keyframes`
  from { transform: scale(1); opacity: 0.6; }
  to { transform: scale(4.2); opacity: 0; }
`;

const fadeIn = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`;

const reducedMotion = css`
  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

const PulseRing = styled.circle<{ delay?: number }>`
  transform-box: fill-box;
  transform-origin: center;
  animation: ${pulse} 2.6s ease-out infinite;
  animation-delay: ${(p) => p.delay ?? 0}s;
  opacity: 0;
  ${reducedMotion}
`;

const FadeIn = styled.g`
  animation: ${fadeIn} 0.6s ease-out;
  ${reducedMotion}
`;

const prefersReducedMotion = (): boolean => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {
    return false;
  }
};

let measureContext: CanvasRenderingContext2D | null | undefined;
const PILL_FONT = '600 10.5px Poppins, sans-serif';

const textWidth = (text: string): number => {
  if (measureContext === undefined) {
    measureContext = document.createElement('canvas').getContext('2d');
  }
  if (!measureContext) {
    return text.length * 6;
  }
  measureContext.font = PILL_FONT;
  return measureContext.measureText(text).width;
};

const inflate = (r: CountryShape['mainBounds'], by: number) => ({
  left: r.left - by,
  top: r.top - by,
  right: r.right + by,
  bottom: r.bottom + by
});

const toMapSpace = (n: Point): Point => ({
  x: n.x * MAP_SIZE.width,
  y: n.y * MAP_SIZE.height
});

type ActiveMarker = {
  kind: 'origin' | 'exit';
  normalized: Point;
  country?: CountryShape;
  label: string;
};

const useActiveMarker = (
  phase: MapPhase,
  origin?: MapMarker,
  exit?: MapMarker
): ActiveMarker | undefined => {
  const marker =
    phase === 'disconnected' ? origin : phase === 'connected' ? exit : undefined;
  const kind = phase === 'connected' ? 'exit' : 'origin';
  const { latitude, longitude, title, place, country } = marker ?? {};
  return React.useMemo(() => {
    if (latitude === undefined || longitude === undefined || !title) {
      return undefined;
    }
    const normalized = project(latitude, longitude);
    const shape = resolveCountry(normalized, country);
    const where = place || shape?.name || country;
    return {
      kind,
      normalized,
      country: shape,
      label: where ? `${title} · ${where}` : title
    };
  }, [kind, latitude, longitude, title, place, country]);
};

const targetCameraFor = (marker: ActiveMarker): Camera => {
  const points = [toMapSpace(marker.normalized)];
  const country = marker.country;
  // frame the country only when the marker is in / near its main part (the
  // marker must always stay in the frame)
  if (country) {
    const main = inflate(country.mainBounds, 0.03);
    const n = marker.normalized;
    if (n.x >= main.left && n.x <= main.right && n.y >= main.top && n.y <= main.bottom) {
      points.push(
        toMapSpace({ x: country.mainBounds.left, y: country.mainBounds.top }),
        toMapSpace({ x: country.mainBounds.right, y: country.mainBounds.bottom })
      );
    }
  }
  return focusCamera({
    points,
    frame: FOCUS_FRAME,
    viewport: VIEWPORT,
    mapSize: MAP_SIZE
  });
};

/** Animates the camera towards `target`; `undefined` keeps it where it is. */
const useCamera = (target: Camera | undefined): Camera => {
  const [camera, setCamera] = React.useState<Camera>(target ?? WORLD_CAMERA);
  const current = React.useRef(camera);
  current.current = camera;

  const targetKey = target
    ? `${target.scale.toFixed(4)}:${target.tx.toFixed(2)}:${target.ty.toFixed(2)}`
    : 'hold';

  React.useEffect(() => {
    if (!target || sameCamera(current.current, target)) {
      return undefined;
    }
    if (prefersReducedMotion()) {
      setCamera(target);
      return undefined;
    }
    const from = current.current;
    const started = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = (now - started) / CAMERA_ANIMATION_MS;
      setCamera(progress >= 1 ? target : interpolateCamera(from, target, progress));
      if (progress < 1) {
        frame = requestAnimationFrame(step);
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey]);

  return camera;
};

const Pill = ({
  at,
  text,
  accent,
  palette
}: {
  at: Point;
  text: string;
  accent: string;
  palette: Palette;
}) => {
  const height = 19;
  const width = Math.ceil(textWidth(text)) + 26;
  // above the marker, below it when there is no room
  let y = at.y - 16 - height;
  if (y < 6) {
    y = at.y + 14;
  }
  const x = Math.min(Math.max(at.x - width / 2, 6), VIEW_W - 6 - width);
  return (
    <FadeIn>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={height / 2}
        fill={palette.pillBackground}
        stroke={accent}
        strokeOpacity={0.55}
        strokeWidth={1}
      />
      <circle cx={x + 10} cy={y + height / 2} r={3} fill={accent} />
      <text
        x={x + 18}
        y={y + height / 2}
        dominantBaseline="central"
        style={{ font: PILL_FONT }}
        fill={palette.pillText}
      >
        {text}
      </text>
    </FadeIn>
  );
};

export const LiveWorldMap = ({
  phase,
  origin,
  exit,
  dark
}: LiveWorldMapProps): JSX.Element => {
  const palette = dark ? DARK : LIGHT;
  const marker = useActiveMarker(phase, origin, exit);

  // connecting: hold the camera where it is until the new location is known
  const target =
    phase === 'connecting'
      ? undefined
      : marker
      ? targetCameraFor(marker)
      : WORLD_CAMERA;
  const camera = useCamera(target);

  const land = React.useMemo(
    () =>
      getCountries().map((country) => (
        <path
          key={`${country.admin}-${country.name}`}
          d={country.path}
          fill={palette.land}
          stroke={palette.border}
          strokeWidth={0.7}
          vectorEffect="non-scaling-stroke"
        />
      )),
    [palette]
  );

  const accent = marker?.kind === 'exit' ? palette.exit : palette.origin;
  const markerAt = marker
    ? toScreen(camera, toMapSpace(marker.normalized))
    : undefined;
  const description = marker
    ? marker.kind === 'exit'
      ? `World map: connected through ${marker.label}`
      : `World map: your location, ${marker.label}`
    : phase === 'connecting'
    ? 'World map: connecting'
    : 'World map';

  return (
    <svg
      width={VIEW_W}
      height={VIEW_H}
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      role="img"
      aria-label={description}
    >
      <defs>
        <clipPath id="live-world-map-clip">
          <path d={INNER_PANEL} />
        </clipPath>
        <filter
          id="live-world-map-shadow"
          filterUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="456.631"
          height="352.734"
        >
          <feOffset dy="5" in="SourceAlpha" />
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feFlood floodOpacity="0.2" />
          <feComposite in2="blur" operator="in" />
          <feComposite in="SourceGraphic" operator="over" />
        </filter>
      </defs>

      <path d={OUTER_PANEL} fill={palette.outer} />
      <path
        d={INNER_PANEL}
        fill={palette.inner}
        filter={dark ? 'url(#live-world-map-shadow)' : undefined}
      />

      <g clipPath="url(#live-world-map-clip)">
        <g
          transform={`translate(${camera.tx} ${camera.ty}) scale(${camera.scale})`}
        >
          <g transform={`scale(${MAP_SIZE.width} ${MAP_SIZE.height})`}>
            {land}
            {marker?.country && (
              <FadeIn key={`${marker.kind}-${marker.country.name}`}>
                <path
                  d={marker.country.path}
                  fill={accent}
                  fillOpacity={0.22}
                  stroke={accent}
                  strokeOpacity={0.8}
                  strokeWidth={1.2}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </FadeIn>
            )}
          </g>
        </g>

        {marker && markerAt && (
          <g key={`${marker.kind}-marker`}>
            <PulseRing cx={markerAt.x} cy={markerAt.y} r={6} fill="none" stroke={accent} strokeWidth={1.5} />
            {marker.kind === 'exit' && (
              <>
                <PulseRing
                  cx={markerAt.x}
                  cy={markerAt.y}
                  r={6}
                  fill="none"
                  stroke={accent}
                  strokeWidth={1.5}
                  delay={1.3}
                />
                <circle cx={markerAt.x} cy={markerAt.y} r={11} fill={accent} fillOpacity={0.18} />
              </>
            )}
            <circle
              cx={markerAt.x}
              cy={markerAt.y}
              r={5.5}
              fill={accent}
              stroke={palette.ring}
              strokeWidth={2}
            />
            <Pill at={markerAt} text={marker.label} accent={accent} palette={palette} />
          </g>
        )}
      </g>
    </svg>
  );
};
