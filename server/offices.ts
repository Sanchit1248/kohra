import type { Reading } from "../shared/types";
import { OFFICE_IDS } from "../shared/stations";
import { request } from "./providers";

/** Codes 90 to 99 each cover a range, so these are the middle of it: 91 means 50 to 200 m. */
const RANGES = [25, 100, 350, 700, 1500, 3000, 7000, 15_000, 35_000, 50_000];

/** The two visibility digits of a weather office report (WMO code table 4377), in metres. */
export function officeVisibility(code: string | undefined): number | null {
  if (!code || !/^\d\d$/.test(code)) return null;
  const n = Number(code);
  if (n === 0) return 50;
  if (n <= 50) return n * 100;
  if (n >= 90) return RANGES[n - 90]!;
  if (n >= 81) return 30_000 + (n - 80) * 5000;
  return n >= 56 ? (n - 50) * 1000 : null;
}

/** One report per line: station, year, month, day, hour, minute, then the coded message. */
export function parseOfficeReports(text: string): Reading[] {
  return text.split("\n").flatMap((line) => {
    const [stationId, year, month, day, hour, minute, message = ""] = line.split(",");
    if (!stationId || !OFFICE_IDS.has(stationId)) return [];
    const [type, , , visibilityGroup] = message.trim().split(/\s+/);
    const visibilityM = officeVisibility(visibilityGroup?.slice(3, 5));
    const at = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
    if (type !== "AAXX" || visibilityM === null || !Number.isFinite(at)) return [];
    return [{ stationId, observedAt: new Date(at).toISOString(), visibilityM }];
  });
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-T:]/g, "").slice(0, 12);

/** Indian weather offices through Ogimet, a free volunteer service: ask once per check and keep the answer. */
export async function fetchOfficeReadings(hours: number, timeoutMs = 6_000, waitsMs: number[] = []): Promise<Reading[]> {
  const now = Date.now();
  const params = new URLSearchParams({ block: "42", begin: stamp(now - hours * 3_600_000), end: stamp(now) });
  return parseOfficeReports(await request(`https://www.ogimet.com/cgi-bin/getsynop?${params}`, (r) => r.text(), timeoutMs, waitsMs));
}
