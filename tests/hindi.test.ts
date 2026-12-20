import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cityName, HINDI_CITIES, regionName } from "../shared/cities";
import type { PlaceReading } from "../shared/fogRules";
import { searchPlaces } from "../shared/places";
import { reasonSentences } from "../shared/reasons";
import { inEnglishLetters, isHindi, soundKey } from "../shared/sound";
import { STATIONS } from "../shared/stations";
import { istClock, istDay } from "../shared/time";
import type { Reason } from "../shared/types";
import { TOWNS } from "../src/towns";

describe("names in Hindi", () => {
  it("has one for every reporting station and highway town", () => {
    const missing = [...STATIONS, ...TOWNS.map((t) => ({ city: t.name }))].filter(({ city }) => !isHindi(cityName(city, "hi")));
    expect(missing).toEqual([]);
  });

  it("turns them back into English", () => {
    for (const [en, hi] of Object.entries(HINDI_CITIES)) expect(cityName(hi, "en")).toBe(en);
    expect(cityName("Kohand", "hi")).toBe("Kohand");
    expect(regionName("Etawah, Uttar Pradesh", "hi")).toBe("इटावा, उत्तर प्रदेश");
  });
});

describe("times in Hindi", () => {
  it("names the part of the day", () => {
    const at = (utc: string) => istClock(`2026-12-20T${utc}:00.000Z`, "hi");
    expect(["23:30", "01:00", "07:00", "12:30", "18:30", "20:30"].map(at)).toEqual(["सुबह 5 बजे", "सुबह 6:30 बजे", "दोपहर 12:30 बजे", "शाम 6 बजे", "रात 12 बजे", "तड़के 2 बजे"]);
    expect(isHindi(istDay("2026-12-20T10:00:00.000Z", "hi"))).toBe(true);
  });
});

describe("spelling", () => {
  it("writes Hindi in English letters", () => {
    expect(["मुरथल", "दिल्ली", "इटावा", "कुरुक्षेत्र", "आगरा"].map(inEnglishLetters)).toEqual(["murthal", "dilli", "itava", "kurukshetra", "agra"]);
    expect(inEnglishLetters("Agra")).toBe("Agra");
  });

  it("gives different spellings of a town the same sound", () => {
    for (const [a, b] of [["लखनऊ", "Lakhnau"], ["गुड़गाँव", "Gurgaon"], ["Sonepat", "सोनीपत"], ["Muzaffarnagar", "मुज़फ़्फ़रनगर"], ["Firozabad", "Phirozabad"], ["संभल", "Sambhal"]]) {
      expect(soundKey(a!), `${a} and ${b}`).toBe(soundKey(b!));
    }
    expect(soundKey("Kota")).not.toBe(soundKey("Gaya"));
  });
});

describe("place search", () => {
  const signal = new AbortController().signal;
  const online = (results: object[] = []) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ results })));
  const first = async (text: string) => (await searchPlaces(text, signal))[0]?.name;
  afterEach(() => vi.unstubAllGlobals());

  it("finds towns by their Hindi, old and misspelled names", async () => {
    online();
    const typed = {
      दिल्ली: "Delhi", लखनऊ: "Lucknow", गुड़गाँव: "Gurugram", गुरुग्राम: "Gurugram", इलाहाबाद: "Prayagraj", बनारस: "Varanasi", सोनीपत: "Sonipat",
      मुरादाबाद: "Moradabad", झाँसी: "Jhansi", झांसी: "Jhansi", करनाल: "Karnal", आगर: "Agra", Dilli: "Delhi", Allahabad: "Prayagraj",
      Banaras: "Varanasi", Gurgaon: "Gurugram", Lukhnow: "Lucknow", "IGI Airport": "Delhi Airport", luck: "Lucknow", agra: "Agra",
      Faizabad: "Faizabad", Mughalsarai: "Pandit Deen Dayal Upadhyaya Nagar",
    };
    const found = Object.fromEntries(await Promise.all(Object.keys(typed).map(async (text) => [text, await first(text)])));
    expect(found).toEqual(typed);
  });

  it("shows same-named cities with the one in the north first, each with its state", async () => {
    online();
    const both = (await searchPlaces("Aurangabad", signal)).map((p) => p.region);
    expect(both.slice(0, 2)).toEqual(["Bihar", "Maharashtra"]);
    expect((await searchPlaces("मनाली", signal))[0]?.region).toBe("Himachal Pradesh");
  });

  it("asks for small places elsewhere, in English letters, without listing a town twice", async () => {
    online([
      { name: "Murthal", latitude: 29.03, longitude: 77.07, admin1: "Haryana", admin2: "Sonipat", population: 9000 },
      { name: "Murthal", latitude: 20, longitude: 75, admin1: "Maharashtra" },
    ]);
    expect((await searchPlaces("मुरथल", signal)).map((p) => p.region)).toEqual(["Sonipat, Haryana", "Maharashtra"]);
    expect(String(vi.mocked(fetch).mock.calls[0]![0])).toContain("name=murthal");

    online([{ name: "Lucknow", latitude: 26.84, longitude: 80.92, admin1: "Uttar Pradesh" }]);
    expect((await searchPlaces("Lucknow", signal)).filter((p) => p.name === "Lucknow")).toHaveLength(1);

    online([{ name: "Kohand", latitude: 29.5, longitude: 76.97, admin1: "Haryana" }]);
    expect(await first("Kohand")).toBe("Kohand");
  });

  it("still answers from our list when the other search is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("down"))));
    expect(await first("लखनऊ")).toBe("Lucknow");
    await expect(searchPlaces("Xyzzy", signal)).rejects.toThrow("down");
  });
});

describe("warnings in Hindi", () => {
  const reading = (kind: "airport" | "office", visibilityM: number): PlaceReading => ({
    place: { city: "Agra", kind },
    visibilityM,
    observedAt: "2026-12-20T23:30:00.000Z",
  }) as PlaceReading;
  const reasons: Reason[] = [
    { kind: "forecastVisibility", visibilityM: 40 },
    { kind: "forecastHumidity", pct: 97 },
    { kind: "reported", reading: reading("airport", 50) },
    { kind: "alreadyFoggy", reading: reading("office", 200) },
    { kind: "dayEarlier", reading: reading("airport", 300), sameHour: true },
    { kind: "noFogDayEarlier", reading: reading("airport", 3000), sameHour: false },
    { kind: "someMissing" },
    { kind: "forecastMissing" },
    { kind: "nobodyReporting" },
    { kind: "farReading", km: 80 },
  ];

  it("gives every reason without leftover English", () => {
    for (const reason of reasons) {
      const text = reasonSentences([reason], "hi");
      expect(text).toMatch(/।$/);
      expect(text).not.toMatch(/[A-Za-z]/);
    }
  });
});

it("never calls a road safe, in either language", () => {
  const files = ["src", "server", "shared"].flatMap((dir) => readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`));
  expect(files.length).toBeGreaterThan(40);
  for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(/सुरक्षित|is safe|all clear|clear to go/i);
});
