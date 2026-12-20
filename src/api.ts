import { currentLang, t } from "./lang";
import type { FogNowResponse, PlanResponse, TripDraft, TripRequest } from "../shared/types";

// Amplify writes this file when it deploys the backend. Without it we use the local API.
const outputs = import.meta.glob<{ custom?: { apiUrl?: string } }>("../amplify_outputs.json", { eager: true, import: "default" });
const apiUrl = (Object.values(outputs)[0]?.custom?.apiUrl ?? "/api").replace(/\/$/, "");

/** The server writes its messages and alerts in the language sent along. */
async function post<T>(path: string, body: object, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, lang: currentLang() }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(t("We couldn't reach the server. Check your connection and try again.", "हम सर्वर तक नहीं पहुँच पाए। अपना इंटरनेट जाँचें और फिर कोशिश करें।"));
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.error ?? t("The server had a problem. Try again in a minute.", "सर्वर में दिक्कत आई। एक मिनट बाद फिर कोशिश करें।"));
  }
  return data as T;
}

export const planTrip = (request: TripRequest, signal?: AbortSignal) => post<PlanResponse>("/trips/plan", request, signal);
export const watchTrip = (request: TripRequest) => post<{ telegramLink: string }>("/trips", request);
export const describeTrip = (text: string) => post<TripDraft>("/trips/describe", { text });
export const fogNow = (signal?: AbortSignal) => post<FogNowResponse>("/fog/now", {}, signal);
