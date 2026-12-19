import { addHours } from "../../../shared/time";
import { awsDeps } from "../../../server/awsDeps";
import { collect } from "../../../server/readings";
import { watchTrips } from "../../../server/watch";

const deps = awsDeps();

/** Every 30 minutes: save new airport readings, then recheck the trips people are watching. */
export const handler = async () => {
  const now = deps.now();
  // If the airport feed is down, still recheck trips with what we have.
  const saved = await collect(deps.store, now).catch((error) => {
    console.error("Could not collect readings", error);
    return 0;
  });
  const readings = await deps.store.recentReadings(addHours(now, -30));
  const watched = deps.telegram ? await watchTrips(deps.store, readings, deps.providers, deps.telegram.send, now) : null;
  console.log(JSON.stringify({ now, saved, watched }));
};
