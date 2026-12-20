import { memo, useId, type CSSProperties } from "react";
import { groundFog, groundY, HEIGHT, HORIZON, laneDashes, lightAt, pixelsPerMetre, screenX, seenThroughFog, WIDTH } from "./scene";

interface Props {
  /** How far the driver could see, or null when we have nothing to base a picture on. */
  visibilityM: number | null;
  at: string;
  /** Moves the lane markings. */
  travelled?: number;
  /** Number painted on the kilometre stone. */
  kmLeft?: number;
  label: string;
}

const TRUCK_M = 35;
const STONE_M = 17;

/** The road ahead, with each object fading at its real distance. */
export const Windscreen = memo(function Windscreen({ visibilityM, at, travelled = 0, kmLeft, label }: Props) {
  const id = useId();
  const light = lightAt(at);
  const known = visibilityM !== null;
  const visibility = Math.max(30, visibilityM ?? 1000);
  const fade = (distance: number): CSSProperties => ({ opacity: seenThroughFog(distance, visibility) });
  // Lamps carry further through fog than unlit things do.
  const lamp = light.dark * Math.exp((-1.2 * TRUCK_M) / visibility);
  const ink = light.dark > 0.7 ? "#0c1217" : "#39434a";

  return (
    <svg className="windscreen" data-known={known} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMidYMax slice" role="img" aria-label={label}>
      <defs>
        <linearGradient id={`${id}ground`} x1="0" y1="0" x2="0" y2="1">
          {groundFog(visibility).map((s) => (
            <stop key={s.offset} offset={s.offset} stopColor={light.fog} stopOpacity={s.opacity} />
          ))}
        </linearGradient>
        <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={light.fog} stopOpacity={Math.exp(-visibility / 1500)} />
          <stop offset="1" stopColor={light.fog} />
        </linearGradient>
      </defs>

      <g className="view">
        <rect width={WIDTH} height={HORIZON + 1} fill={light.sky} />
        <rect width={WIDTH} height={HORIZON + 1} fill={`url(#${id}sky)`} />
        <rect y={HORIZON} width={WIDTH} height={HEIGHT - HORIZON} fill={light.ground} />
        <Road fill={light.road} phase={(travelled * 2.5) % 9} />
        <rect y={HORIZON} width={WIDTH} height={HEIGHT - HORIZON} fill={`url(#${id}ground)`} />

        <g style={fade(1000)} fill={ink}>
          <Kiln side={-170} distance={1000} />
          <Kiln side={130} distance={1000} />
        </g>
        <g style={fade(300)} stroke={ink} fill="none">
          <Pylon side={45} distance={300} />
        </g>
        <g style={fade(150)} fill={ink}>
          <Tree side={-16} distance={150} />
          <Tree side={30} distance={150} />
        </g>
        <g style={fade(80)} fill={ink}>
          <Tree side={-17} distance={80} />
        </g>
        <g style={fade(TRUCK_M)}>
          <Truck dark={light.dark} />
        </g>
        <g style={{ opacity: lamp }}>
          <TailLamps />
        </g>
        <g style={fade(STONE_M)}>
          <Stone side={-2.95} text={kmLeft} />
        </g>
      </g>

      {/* Flat greys and a "?" on the stones: we have no reading to draw from. Crisp edges, so it can't pass for fog or a clear day. */}
      <g className="unknown">
        <rect width={WIDTH} height={HEIGHT} fill="#cbd3d7" />
        <rect y={HORIZON} width={WIDTH} height={HEIGHT - HORIZON} fill="#b1bbc0" />
        <polygon points={`${screenX(-2.4, 8)},${HEIGHT} ${screenX(2.4, 8)},${HEIGHT} 500,${HORIZON}`} fill="#929da4" />
        {/* One on each side, so both halves of a split windscreen have one. */}
        <Stone side={-2.95} text="?" />
        <Stone side={2.95} text="?" />
      </g>
    </svg>
  );
});

function Road({ fill, phase }: { fill: string; phase: number }) {
  const edge = (from: number, to: number) => `${screenX(from, 8)},${HEIGHT} ${screenX(to, 8)},${HEIGHT} 500,${HORIZON}`;
  return (
    <>
      <polygon points={edge(-2.4, 9)} fill={fill} />
      <polygon points={edge(-2.1, -1.95)} fill="#e9e9e0" />
      {laneDashes(phase).map((points, i) => (
        <polygon key={i} points={points} fill="#e9e9e0" />
      ))}
    </>
  );
}

interface Placed {
  side: number;
  distance: number;
}

/** Brick kiln chimneys line these roads. */
function Kiln({ side, distance }: Placed) {
  const m = pixelsPerMetre(distance);
  const x = screenX(side, distance);
  const y = groundY(distance);
  return <path d={`M${x - 2.2 * m} ${y}L${x - 1.2 * m} ${y - 38 * m}H${x + 1.2 * m}L${x + 2.2 * m} ${y}Z M${x - 24 * m} ${y}L${x - 20 * m} ${y - 6 * m}H${x + 20 * m}L${x + 24 * m} ${y}Z`} />;
}

function Pylon({ side, distance }: Placed) {
  const m = pixelsPerMetre(distance);
  const x = screenX(side, distance);
  const y = groundY(distance);
  const p = (dx: number, up: number) => `${x + dx * m} ${y - up * m}`;
  return (
    <path
      strokeWidth="2"
      d={`M${p(-4, 0)}L${p(-1, 28)}H${x + m}L${p(4, 0)} M${p(-3, 9)}L${p(2, 18)} M${p(3, 9)}L${p(-2, 18)} M${p(-8, 25)}H${x + 8 * m} M${p(-6, 20)}H${x + 6 * m} M${p(8, 25)}L${p(60, 31)} M${p(-8, 25)}L${p(-70, 19)}`}
    />
  );
}

/** Leaf clumps: metres across, metres up, radius. */
const CROWN = [[-2.3, 5.4, 1.2], [-1.2, 6.7, 1.5], [0.6, 7.4, 1.6], [2, 6.3, 1.5], [2.9, 5.2, 1], [0.2, 5.6, 1.7]] as const;

function Tree({ side, distance }: Placed) {
  const m = pixelsPerMetre(distance);
  const x = screenX(side, distance);
  const y = groundY(distance);
  return (
    <>
      <path d={`M${x - 0.3 * m} ${y}L${x - 0.2 * m} ${y - 3.4 * m}L${x - 1.6 * m} ${y - 5.2 * m}H${x + 1.6 * m}L${x + 0.2 * m} ${y - 3.4 * m}L${x + 0.35 * m} ${y}Z`} />
      {CROWN.map(([dx, up, r]) => (
        <circle key={`${dx}${up}`} cx={x + dx * m} cy={y - up * m} r={r * m} />
      ))}
    </>
  );
}

const truck = (() => {
  const m = pixelsPerMetre(TRUCK_M);
  return { m, x: screenX(0, TRUCK_M), y: groundY(TRUCK_M) };
})();

function Truck({ dark }: { dark: number }) {
  const { m, x, y } = truck;
  return (
    <g transform={`translate(${x} ${y}) scale(${m})`} style={{ filter: dark > 0.3 ? `brightness(${1 - dark * 0.55})` : undefined }}>
      <rect x="-1.15" y="-0.75" width="0.5" height="0.75" fill="#171b1e" />
      <rect x="0.65" y="-0.75" width="0.5" height="0.75" fill="#171b1e" />
      <rect x="-1.25" y="-3.3" width="2.5" height="2.65" fill="#b4512b" />
      <rect x="-1.12" y="-3.17" width="2.24" height="1.35" fill="#2c6f6a" />
      <path d="M0 -3.17V-1.82 M-1.12 -2.5H1.12" stroke="#f1d27a" strokeWidth="0.05" />
      <rect x="-1.25" y="-1.72" width="2.5" height="0.5" fill="#f7c325" />
      <text x="0" y="-1.38" textAnchor="middle" fontSize="0.29" fontWeight="800" fill="#20272c">
        HORN OK PLEASE
      </text>
      <rect x="-1.25" y="-0.95" width="2.5" height="0.3" fill="#20272c" />
      <rect x="-1.15" y="-0.92" width="0.32" height="0.2" fill="#b3202a" />
      <rect x="0.83" y="-0.92" width="0.32" height="0.2" fill="#b3202a" />
    </g>
  );
}

function TailLamps() {
  const { m, x, y } = truck;
  return (
    <>
      {[-0.99, 0.99].map((side) => (
        <g key={side} fill="#ff3b30">
          <circle cx={x + side * m} cy={y - 0.82 * m} r={0.5 * m} opacity="0.22" />
          <circle cx={x + side * m} cy={y - 0.82 * m} r={0.15 * m} />
        </g>
      ))}
    </>
  );
}

function Stone({ side, text }: { side: number; text?: number | string }) {
  const m = pixelsPerMetre(STONE_M);
  return (
    <g transform={`translate(${screenX(side, STONE_M)} ${groundY(STONE_M)}) scale(${m})`}>
      <path d="M-0.3 0V-0.62a0.3 0.3 0 0 1 0.6 0V0Z" fill="#fbfbf8" />
      <path d="M-0.3 -0.55V-0.62a0.3 0.3 0 0 1 0.6 0V-0.55Z" fill="#f7c325" />
      {text !== undefined && (
        <text y="-0.22" textAnchor="middle" fontSize="0.25" fontWeight="800" fill="#20272c">
          {text}
        </text>
      )}
    </g>
  );
}
