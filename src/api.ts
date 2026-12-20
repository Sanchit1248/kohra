import type { FogNowResponse, Place, PlanResponse, TripRequest } from "../shared/types";

// Amplify writes this file when it deploys the backend. Without it we use the local API.
const outputs = import.meta.glob<{ custom?: { apiUrl?: string } }>("../amplify_outputs.json", { eager: true, import: "default" });
const apiUrl = (Object.values(outputs)[0]?.custom?.apiUrl ?? "/api").replace(/\/$/, "");

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("We couldn't reach the server. Check your connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error ?? "The server had a problem. Try again in a minute.");
  return data as T;
}

export const planTrip = (request: TripRequest, signal?: AbortSignal) => post<PlanResponse>("/trips/plan", request, signal);
export const watchTrip = (request: TripRequest) => post<{ telegramLink: string }>("/trips", request);

export const fogNow = (signal?: AbortSignal) => post<FogNowResponse>("/fog/now", {}, signal);

/** Town search, limited to India. */
export async function searchPlaces(text: string, signal: AbortSignal): Promise<(Place & { region: string })[]> {
  const params = new URLSearchParams({ name: text, count: "6", countryCode: "IN", language: "en" });
  const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal });
  if (!response.ok) throw new Error("Place search isn't answering.");
  const { results = [] } = (await response.json()) as {
    results?: { name: string; latitude: number; longitude: number; admin1?: string; admin2?: string }[];
  };
  return results.map((r) => ({
    name: r.name,
    lat: r.latitude,
    lon: r.longitude,
    region: [r.admin2 !== r.name ? r.admin2 : null, r.admin1].filter(Boolean).join(", "),
  }));
}
