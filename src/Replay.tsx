import { useEffect, useState } from "react";
import type { ReplayNight } from "../shared/types";
import { city, clock, currentLang, say, t, visibility } from "./lang";
import { Result } from "./Result";

const PLACES = [
  { name: "Delhi", lat: 28.614, lon: 77.209 },
  { name: "Agra", lat: 27.18, lon: 77.96 },
  { name: "Lucknow", lat: 26.847, lon: 80.946 },
];

const DAY = { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" } as const;
const longDay = { en: new Intl.DateTimeFormat("en-IN", DAY), hi: new Intl.DateTimeFormat("hi-IN-u-nu-latn", DAY) };
const dayOf = (night: ReplayNight) => longDay[currentLang()].format(new Date(night.departAt));

const fogBand = (metres: number | null) =>
  metres === null ? undefined : metres <= 210 ? "dense" : metres <= 1010 ? "fog" : undefined;

export function Replay() {
  const [nights, setNights] = useState<ReplayNight[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [night, setNight] = useState(0);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    fetch("/replay.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setNights, () => setFailed(true));
  }, []);

  if (failed) return <p className="status error">{t("The replay didn't load. Refresh the page to try again.", "रीप्ले नहीं खुला। पेज दोबारा खोलकर देखें।")}</p>;
  if (!nights) return <p className="status">{t("Loading the replay…", "रीप्ले खुल रहा है…")}</p>;
  const current = nights[night]!;
  const shown = current.frames[frame] ?? current.frames[0]!;

  return (
    <>
      <div className="page-intro">
        <h1>{t("Delhi to Lucknow, on two real foggy nights", "दिल्ली से लखनऊ, कोहरे वाली दो असली रातें")}</h1>
        <p>
          {t(
            "A replay from last winter, not live. Each check uses only what was known at that moment: airport readings so far, and the forecast from a day before.",
            "यह पिछली सर्दी का रीप्ले है, अभी का हाल नहीं। हर जाँच में वही जानकारी है जो उस समय तक मिल चुकी थी: तब तक की एयरपोर्ट रिपोर्ट और एक दिन पहले का पूर्वानुमान।",
          )}
        </p>
        <div className="choices" role="group" aria-label={t("Choose a night", "रात चुनें")}>
          {nights.map((n, i) => (
            <button
              key={n.day}
              aria-pressed={i === night}
              onClick={() => {
                setNight(i);
                setFrame(0);
              }}
            >
              <strong>{dayOf(n)}</strong>
              {say(n.title)}
            </button>
          ))}
        </div>
        <p>{say(current.note)}</p>
        <div className="choices compact" role="group" aria-label={t("When we checked", "हमने कब जाँचा")}>
          {current.frames.map((f, i) => (
            <button key={f.asOf} aria-pressed={i === frame} onClick={() => setFrame(i)}>
              {say(f.label)}
            </button>
          ))}
        </div>
      </div>

      <Result key={shown.asOf} plan={shown.plan} places={PLACES}>
        <p className="replay-tag">{t(`Replay of ${dayOf(current)}`, `${dayOf(current)} का रीप्ले`)}</p>
      </Result>

      <section className="observed">
        <h2>{t("What the airports saw that morning", "उस सुबह एयरपोर्ट पर कितना दिख रहा था")}</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">{t("Airport", "एयरपोर्ट")}</th>
                {current.observed[0]!.readings.map((r) => (
                  <th scope="col" key={r.at}>
                    {clock(r.at)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {current.observed.map((o) => (
                <tr key={o.city}>
                  <th scope="row">{city(o.city)}</th>
                  {o.readings.map((r) => (
                    <td key={r.at} data-fog={fogBand(r.visibilityM)}>
                      {r.visibilityM === null ? t("No reading", "रिपोर्ट नहीं") : visibility(r.visibilityM)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="fine">
          {t(
            "How far people could see. Dark cells are dense fog, about 200 m or less. Lighter cells are fog, about 1 km or less. Agra has no saved readings from last winter, so that part of the road relies on the forecast alone.",
            "लोगों को कितनी दूर तक दिख रहा था। गहरे खाने घना कोहरा हैं, करीब 200 मीटर या कम। हल्के खाने कोहरा हैं, करीब 1 किमी या कम। आगरा की पिछली सर्दी की रिपोर्ट नहीं मिली, इसलिए सड़क का वह हिस्सा सिर्फ़ पूर्वानुमान पर टिका है।",
          )}
        </p>
      </section>
    </>
  );
}
