export type Level = "HIGH" | "POSSIBLE" | "NOT_SURE" | "NO_SIGNS";

export interface Place {
  name: string;
  lat: number;
  lon: number;
}

/** The actual number behind a rating, used to draw the view. Null when nothing gives a distance. */
export interface Evidence {
  visibilityM: number;
  from: "now" | "lastNight" | "forecast";
}

/** Longitude first, like GeoJSON. */
export type LonLat = [number, number];

export interface TripRequest {
  origin: Place;
  destination: Place;
  via?: Place[];
  /** ISO 8601, UTC. */
  departAt: string;
}

export interface Reading {
  stationId: string;
  observedAt: string;
  visibilityM: number;
}

export interface Station {
  id: string;
  kind: "airport" | "office";
  city: string;
  lat: number;
  lon: number;
}

export interface Route {
  distanceKm: number;
  durationMin: number;
  geometry: LonLat[];
  provider: "amazon-location" | "osrm";
}

/** Hourly forecast for one point. Arrays line up with `times` (ISO 8601, UTC). */
export interface PointForecast {
  times: string[];
  visibilityM: (number | null)[];
  humidityPct: (number | null)[];
}

export interface Stretch {
  index: number;
  fromKm: number;
  toKm: number;
  mid: { lat: number; lon: number };
  arriveAt: string;
  level: Level;
  reasons: string[];
  evidence: Evidence | null;
  nearestStation: { id: string; city: string; distanceKm: number } | null;
}

export interface RiskSummary {
  highKm: number;
  possibleKm: number;
  notSureKm: number;
  noSignsKm: number;
}

/** A fuel pump on your side of the road. */
export interface RoadStop {
  /** The brand, or "" when the map doesn't say. */
  name: string;
  km: number;
  lat: number;
  lon: number;
  /** Listed as open all day and night. */
  allDay: boolean;
}

/** A town on the "Fog now" map. */
export interface FogPlace extends Station {
  /** For each mark: metres, and how many minutes old that reading was. Null when nobody had reported. */
  seen: ([number, number] | null)[];
}

export interface FogNowResponse {
  /** The last 24 hours, one mark an hour, ending now. */
  marks: string[];
  places: FogPlace[];
}

/** The same road, driven at one particular departure time. */
export interface DepartureOption {
  departAt: string;
  summary: RiskSummary;
  stretches: Stretch[];
}

export interface TripPlan {
  distanceKm: number;
  durationMin: number;
  geometry: LonLat[];
  routeProvider: Route["provider"];
  /** Requested departure. */
  stretches: Stretch[];
  summary: RiskSummary;
  /** Requested departure first, then each later hour we compared. */
  options: DepartureOption[];
  /** Null when no other time has fewer fog warnings. */
  suggestion: { departAt: string; highKm: number; possibleKm: number } | null;
  /** Fuel pumps on the way, in order. Empty for replays and rechecks. */
  stops: RoadStop[];
  /** Road whose forecast didn't load, so fog there may be missed. Normally 0. */
  forecastMissingKm: number;
  /** Newest airport reading used, or null if there were none. */
  dataUpdatedAt: string | null;
  plannedAt: string;
}

/** What the API returns: the plan, plus whether Telegram alerts are switched on. */
export type PlanResponse = TripPlan & { alertsAvailable: boolean };

export interface ReplayNight {
  day: string;
  title: string;
  note: string;
  departAt: string;
  frames: { label: string; asOf: string; plan: TripPlan }[];
  observed: { city: string; readings: { at: string; visibilityM: number | null }[] }[];
}
