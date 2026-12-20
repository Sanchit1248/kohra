import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { describeTrip, type AskModel } from "../server/describeTrip";
import { handleApi, type ApiDeps } from "../server/http";
import { memoryStore } from "../server/store";
import type { FoundPlace } from "../shared/types";

const now = "2026-12-19T15:30:00.000Z"; // Saturday, 9 pm IST
const TOWNS: Record<string, FoundPlace> = {
  Delhi: { name: "Delhi", lat: 28.65, lon: 77.23, region: "Delhi", population: 11_000_000 },
  Agra: { name: "Agra", lat: 27.18, lon: 78.02, region: "Uttar Pradesh", population: 1_430_000 },
  Kanpur: { name: "Kanpur", lat: 26.46, lon: 80.35, region: "Uttar Pradesh", population: 2_800_000 },
  Lucknow: { name: "Lucknow", lat: 26.84, lon: 80.92, region: "Uttar Pradesh", population: 2_470_000 },
};
const findPlaces = vi.fn(async (name: string) => (TOWNS[name] ? [TOWNS[name]] : []));

type Reply = Awaited<ReturnType<AskModel>>;
let calls = 0;
const uses = (...tools: [string, unknown][]): Reply => ({
  stop_reason: "tool_use",
  content: tools.map(([name, input]) => ({ type: "tool_use", id: `call${++calls}`, name, input }) as Anthropic.ToolUseBlock),
});
const look = (...names: string[]) => uses(...names.map((name): [string, unknown] => ["find_place", { name }]));
const fill = (form: object) => uses(["fill_form", { from: "p1", to: "p2", through: [], day: "", time: "", ...form }]);
const stops = (stop_reason: Reply["stop_reason"]): Reply => ({ stop_reason, content: [{ type: "text", text: "The road is safe, go now.", citations: null }] });

/** Plays back answers in order, then keeps repeating the last one. Copies each request, since the conversation grows in place. */
const model = (...replies: Reply[]) => {
  const requests: Parameters<AskModel>[0][] = [];
  const ask: AskModel = async (request) => {
    requests.push(structuredClone(request));
    return replies[Math.min(requests.length, replies.length) - 1]!;
  };
  return { ask, requests };
};
const read = (...replies: Reply[]) => describeTrip("kal subah 5 baje Dilli se Lucknow", now, { ask: model(...replies).ask, findPlaces });

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("reading a trip from a sentence", () => {
  it("looks places up, then fills in the form in UTC", async () => {
    const { ask, requests } = model(look("Delhi", "Lucknow"), fill({ day: "tomorrow", time: "05:00" }));
    const draft = await describeTrip("kal subah 5 baje Dilli se Lucknow", now, { ask, findPlaces });
    expect(draft).toEqual({ origin: TOWNS.Delhi, destination: TOWNS.Lucknow, via: null, departAt: "2026-12-19T23:30:00.000Z", timeProblem: null, leftOut: [] });
    expect(requests[0]!.system).toContain("Saturday 2026-12-19 21:00");
    // Both searches are answered in one message, and the model's own turn goes back unchanged.
    expect(requests[1]!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(requests[1]!.messages[2]!.content).toHaveLength(2);
  });

  it("hands the model's thinking back untouched", async () => {
    const thinking: Anthropic.ThinkingBlock = { type: "thinking", thinking: "", signature: "abc" };
    const first = look("Delhi", "Lucknow");
    first.content.unshift(thinking);
    const { ask, requests } = model(first, fill({}));
    await describeTrip("x", now, { ask, findPlaces });
    expect(requests[1]!.messages[1]).toEqual({ role: "assistant", content: first.content });
  });

  it("only accepts places our own search found", async () => {
    const { ask, requests } = model(look("Delhi", "Lucknow"), fill({ to: "Lahore" }), fill({}));
    expect((await describeTrip("x", now, { ask, findPlaces })).destination).toEqual(TOWNS.Lucknow);
    expect(requests[2]!.messages.at(-1)!.content).toMatchObject([{ type: "tool_result", is_error: true }]);
  });

  it("leaves out what wasn't said, and says which stops it dropped", async () => {
    expect(await read(look("Delhi"), fill({ to: "" }))).toMatchObject({ origin: TOWNS.Delhi, destination: null, departAt: null, timeProblem: null });
    const stopsOnTheWay = await read(look("Delhi", "Lucknow", "Agra", "Kanpur"), fill({ through: ["p3", "p4"] }));
    expect(stopsOnTheWay).toMatchObject({ via: TOWNS.Agra, leftOut: ["Kanpur"] });
  });

  it("keeps the places when the time is one we can't check", async () => {
    for (const when of [{ day: "tomorrow", time: "18:00" }, { day: "later", time: "05:00" }]) {
      const draft = await read(look("Delhi", "Lucknow"), fill(when));
      expect(draft).toMatchObject({ origin: TOWNS.Delhi, departAt: null, timeProblem: { en: expect.stringContaining("16 hours ahead") } });
    }
  });

  it.each([
    ["tomorrow", "05:10", "2026-12-20T00:00:00.000Z"], // up to 5:30 am
    ["today", "23:00", "2026-12-19T17:30:00.000Z"],
    ["", "23:00", "2026-12-19T17:30:00.000Z"],
    ["", "5:30", "2026-12-20T00:00:00.000Z"],
    ["today", "00:00", "2026-12-19T18:30:00.000Z"], // "tonight at 12"
  ])("works out the date itself (%s %s)", async (day, time, departAt) => {
    expect((await read(look("Delhi", "Lucknow"), fill({ day, time }))).departAt).toBe(departAt);
  });

  it("asks again when the time makes no sense", async () => {
    const { ask, requests } = model(look("Delhi", "Lucknow"), fill({ time: "25:00" }), fill({ time: "05:00" }));
    expect((await describeTrip("x", now, { ask, findPlaces })).departAt).toBe("2026-12-19T23:30:00.000Z");
    expect(requests[2]!.messages.at(-1)!.content).toMatchObject([{ is_error: true }]);
  });

  it("suggests the current name when only villages match", async () => {
    findPlaces.mockResolvedValueOnce([{ ...TOWNS.Delhi!, name: "Dilli", population: null }]);
    const { ask, requests } = model(look("Dilli", "Lucknow"), fill({}));
    await describeTrip("x", now, { ask, findPlaces });
    const [villages, city] = requests[1]!.messages[2]!.content as Anthropic.ToolResultBlockParam[];
    expect(villages!.content).toContain("current official name");
    expect(city!.content).not.toContain("current official name");
  });

  it("tells the model when the search is down or finds nothing", async () => {
    findPlaces.mockRejectedValueOnce(new Error("down"));
    const { ask, requests } = model(look("Delhi", "Lukhnow"), look("Delhi", "Lucknow"), fill({}));
    expect((await describeTrip("x", now, { ask, findPlaces })).origin).toEqual(TOWNS.Delhi);
    expect(requests[1]!.messages[2]!.content).toMatchObject([{ is_error: true }, { is_error: false, content: expect.stringContaining("No match") }]);
  });

  it.each(["refusal", "max_tokens", "end_turn"] as const)("never passes on the model's own words (%s)", async (reason) => {
    await expect(read(stops(reason))).rejects.toThrow("We couldn't work out a trip from that. Fill in the boxes instead.");
  });

  it("gives up after four turns, or when time runs out", async () => {
    const stuck = model(look("Nowhere"));
    await expect(describeTrip("x", now, { ask: stuck.ask, findPlaces })).rejects.toThrow("couldn't work out");
    expect(stuck.requests).toHaveLength(4);
    let time = 0;
    const slow = model(look("Nowhere"));
    await expect(describeTrip("x", now, { ask: (r, t) => ((time += 12_000), slow.ask(r, t)), findPlaces }, () => time)).rejects.toThrow("couldn't work out");
    expect(slow.requests).toHaveLength(2);
  });
});

describe("/trips/describe", () => {
  const post = (body: unknown, describer: ApiDeps["describer"], store = memoryStore()) =>
    handleApi({ method: "POST", path: "/trips/describe", headers: {}, body: JSON.stringify(body) }, { providers: {}, telegram: null, describer, store, now: () => now } as unknown as ApiDeps);
  const working = () => ({ ask: model(look("Delhi", "Lucknow"), fill({})).ask, findPlaces });

  it("is off until a model is set", async () => {
    expect((await post({ text: "Delhi to Agra" }, null)).status).toBe(503);
  });
  it("checks the sentence before spending anything", async () => {
    const ask = vi.fn();
    for (const text of [undefined, 5, "  ", "a".repeat(301)]) expect((await post({ text }, { ask, findPlaces })).status).toBe(400);
    expect(ask).not.toHaveBeenCalled();
    expect((await post({ text: "Delhi to Lucknow" }, working())).status).toBe(200);
  });
  it("blames the right thing when the model is down", async () => {
    const result = await post({ text: "Delhi to Agra" }, { ask: async () => Promise.reject(new Error("AccessDenied")), findPlaces });
    expect(result).toEqual({ status: 503, body: { error: "We couldn't read that just now. Fill in the boxes instead." } });
  });
  it("stops at the daily limit", async () => {
    const store = memoryStore();
    for (let i = 0; i < 200; i++) await store.countDescription("2026-12-19", 200);
    const ask = vi.fn();
    expect((await post({ text: "Delhi to Agra" }, { ask, findPlaces }, store)).status).toBe(429);
    expect(ask).not.toHaveBeenCalled();
    expect(await store.countDescription("2026-12-20", 200)).toBe(true);
  });
});
