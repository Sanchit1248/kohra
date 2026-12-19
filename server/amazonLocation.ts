import { CalculateRoutesCommand, GeoRoutesClient, type CalculateRoutesCommandOutput } from "@aws-sdk/client-geo-routes";
import type { LonLat, Place, Route } from "../shared/types";
import { routeWithOsrm } from "./providers";

const position = (p: Place) => [p.lon, p.lat];

export function toRoute(output: CalculateRoutesCommandOutput): Route | null {
  const route = output.Routes?.[0];
  const geometry = (route?.Legs ?? []).flatMap((leg) => (leg.Geometry?.LineString ?? []) as LonLat[]);
  if (!route?.Summary || geometry.length < 2) return null;
  return {
    distanceKm: (route.Summary.Distance ?? 0) / 1000,
    durationMin: (route.Summary.Duration ?? 0) / 60,
    geometry,
    provider: "amazon-location",
  };
}

/** Amazon Location first, OSRM if it has no answer. */
export function amazonLocationRoute(client = new GeoRoutesClient({}), fallback = routeWithOsrm) {
  return async (points: Place[]): Promise<Route> => {
    try {
      const output = await client.send(
        new CalculateRoutesCommand({
          Origin: position(points[0]!),
          Destination: position(points[points.length - 1]!),
          Waypoints: points.slice(1, -1).map((p) => ({ Position: position(p) })),
          TravelMode: "Car",
          LegGeometryFormat: "Simple",
        }),
      );
      const route = toRoute(output);
      if (route) return route;
      console.warn("Amazon Location returned no route, using OSRM");
    } catch (error) {
      console.warn("Amazon Location failed, using OSRM:", (error as Error).message);
    }
    return fallback(points);
  };
}
