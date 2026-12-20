import type { Lang } from "../shared/lang";
import type { Level, PointForecast, Reading, Route, TripRequest } from "../shared/types";

export interface SavedTrip {
  tripId: string;
  request: TripRequest;
  /** The language to send alerts in. */
  lang: Lang;
  route: Route;
  forecast: { fetchedAt: string; points: (PointForecast | null)[] } | null;
  chatId: number | null;
  lastLevel: Level | null;
  lastAlertAt: string | null;
  remindedAt: string | null;
  status: "waiting" | "watching" | "stopped";
  /** Unix seconds; DynamoDB deletes the trip after this. */
  expiresAt: number;
}

export interface Store {
  putReadings(readings: Reading[]): Promise<void>;
  recentReadings(sinceIso: string): Promise<Reading[]>;
  saveTrip(trip: SavedTrip): Promise<void>;
  /** Saves a recheck, unless the person stopped watching in the meantime. */
  updateWatched(trip: SavedTrip): Promise<void>;
  getTrip(tripId: string): Promise<SavedTrip | null>;
  watchedTrips(): Promise<SavedTrip[]>;
  /** Counts one trip description, or says no once the day's limit is used up. */
  countDescription(day: string, limit: number): Promise<boolean>;
}

/** For local development and tests. */
export function memoryStore(): Store {
  const readings = new Map<string, Reading>();
  const trips = new Map<string, SavedTrip>();
  const descriptions = new Map<string, number>();
  return {
    async putReadings(list) {
      for (const r of list) readings.set(`${r.stationId}|${r.observedAt}`, r);
    },
    async recentReadings(since) {
      return [...readings.values()].filter((r) => r.observedAt >= since);
    },
    async saveTrip(trip) {
      trips.set(trip.tripId, structuredClone(trip));
    },
    async updateWatched(trip) {
      if (trips.get(trip.tripId)?.status === "watching") trips.set(trip.tripId, structuredClone(trip));
    },
    async getTrip(id) {
      return structuredClone(trips.get(id) ?? null);
    },
    async watchedTrips() {
      return structuredClone([...trips.values()].filter((t) => t.status === "watching"));
    },
    async countDescription(day, limit) {
      const used = descriptions.get(day) ?? 0;
      if (used < limit) descriptions.set(day, used + 1);
      return used < limit;
    },
  };
}
