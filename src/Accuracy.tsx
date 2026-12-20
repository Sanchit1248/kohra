import accuracy from "./accuracy.json";
import offices from "./accuracyOffices.json";
import type { Words } from "../shared/lang";
import { city, say, t } from "./lang";

const MOMENTS: [string, Words][] = [
  ["evening", { en: "The evening before", hi: "एक शाम पहले" }],
  ["5 hours before", { en: "5 hours before you get there", hi: "पहुँचने से 5 घंटे पहले" }],
  ["2 hours before", { en: "2 hours before you get there", hi: "पहुँचने से 2 घंटे पहले" }],
];

export function Accuracy() {
  const row = (moment: string, kind: string) => accuracy.rows.find((r) => r.rule === `${moment}: ${kind}`)!;
  const evening = row("evening", "likely or possible");
  const late = row("2 hours before", "likely or possible");
  const wrong = MOMENTS.map(([key]) => 100 - row(key, "likely or possible").rightWhenWarnedPct);
  // The only period the rules hadn't seen when we chose them.
  const latest = accuracy.forecastOnly[accuracy.forecastOnly.length - 1]!;
  const hours = accuracy.scoredHours.toLocaleString("en-IN");
  const [firstTown, lastTown] = [city(offices.towns[0]!), city(offices.towns[offices.towns.length - 1]!)];
  const warnedAbout = t("Dense fog we warned about", "घना कोहरा जिसकी चेतावनी दी");
  const [least, most] = [Math.min(...wrong), Math.max(...wrong)];
  return (
    <div className="page-intro accuracy">
      <h1>{t("How often the warnings were right", "चेतावनियाँ कितनी बार सही निकलीं")}</h1>
      <p>
        {t(
          `We ran the same rules on ${hours} hours from last winter at six airports: Delhi, Lucknow, Patna, Varanasi, Jaipur and Amritsar. In ${evening.denseTotal} of those hours, visibility was about 200 m or less.`,
          `हमने यही नियम पिछली सर्दी के ${hours} घंटों पर छह एयरपोर्ट के लिए चलाए: दिल्ली, लखनऊ, पटना, वाराणसी, जयपुर और अमृतसर। इनमें से ${evening.denseTotal} घंटों में दृश्यता करीब 200 मीटर या कम थी।`,
        )}
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("When we check", "जाँच कब की")}</th>
              <th scope="col">{warnedAbout}</th>
              <th scope="col">{t("Dense fog we called “likely”", "घना कोहरा जिसके “पूरे आसार” बताए")}</th>
              <th scope="col">{t("“Likely” warnings that were right", "“पूरे आसार” वाली चेतावनियाँ जो सही निकलीं")}</th>
            </tr>
          </thead>
          <tbody>
            {MOMENTS.map(([key, label]) => (
              <tr key={key}>
                <th scope="row">{say(label)}</th>
                <td>{row(key, "likely or possible").denseCaughtPct}%</td>
                <td>{row(key, "fog likely").denseCaughtPct}%</td>
                <td>{row(key, "fog likely").rightWhenWarnedPct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {t(
          "A “right” warning means visibility really was about 1 km or less.",
          "“सही” चेतावनी का मतलब है कि दृश्यता सच में करीब 1 किमी या कम थी।",
        )}
      </p>
      <h2>{t("Away from the big airports", "बड़े एयरपोर्ट से दूर")}</h2>
      <p>
        {t(
          `Most roads aren't near an airport, so we also use government weather offices. We tested the evening check at ${offices.towns.length} of them, from ${firstTown} to ${lastTown}, against ${offices.dense} reports of dense fog.`,
          `ज़्यादातर सड़कें एयरपोर्ट के पास नहीं हैं, इसलिए हम सरकारी मौसम केंद्रों की रिपोर्ट भी लेते हैं। शाम की जाँच को हमने ऐसे ${offices.towns.length} केंद्रों पर परखा, ${firstTown} से ${lastTown} तक, घने कोहरे की ${offices.dense} रिपोर्टों के साथ।`,
        )}
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("What we use", "किस जानकारी से")}</th>
              <th scope="col">{warnedAbout}</th>
              <th scope="col">{t("All warnings that were right", "सभी चेतावनियाँ जो सही निकलीं")}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{t("Forecast only", "सिर्फ़ पूर्वानुमान")}</th>
              <td>{offices.without.denseWarnedPct}%</td>
              <td>{offices.without.warningsRightPct}%</td>
            </tr>
            <tr>
              <th scope="row">{t("With the weather office", "मौसम केंद्र के साथ")}</th>
              <td>{offices.with.denseWarnedPct}%</td>
              <td>{offices.with.warningsRightPct}%</td>
            </tr>
          </tbody>
        </table>
      </div>
      <h2>{t("Where it goes wrong", "चूक कहाँ होती है")}</h2>
      <ul>
        <li>
          {t(
            `The evening check gave no warning for ${evening.denseTotal - evening.denseCaught} of ${evening.denseTotal} dense-fog hours. Checking again two hours before cuts that to ${late.denseTotal - late.denseCaught}.`,
            `घने कोहरे के ${evening.denseTotal} घंटों में से ${evening.denseTotal - evening.denseCaught} के लिए शाम की जाँच ने कोई चेतावनी नहीं दी। दो घंटे पहले दोबारा जाँचने पर ऐसे सिर्फ़ ${late.denseTotal - late.denseCaught} घंटे बचे।`,
          )}
        </li>
        <li>
          {t(
            `At airports, ${least}% to ${most}% of all warnings, counting “possible”, turned out to have visibility above 1 km.`,
            `एयरपोर्ट पर, “हो सकता है” को भी गिनें तो ${least}% से ${most}% चेतावनियों में दृश्यता 1 किमी से ऊपर निकली।`,
          )}
        </li>
        <li>
          {t(
            `Many weather offices are silent overnight. With only the forecast to go on, the evening check does worse: from 1 to 18 December 2026 it missed ${latest.dense - latest.denseCaught} of ${latest.dense} dense-fog mornings.`,
            `कई मौसम केंद्र रात में रिपोर्ट नहीं देते। सिर्फ़ पूर्वानुमान हो तो शाम की जाँच कमज़ोर पड़ती है: 1 से 18 दिसंबर 2026 के बीच घने कोहरे वाली ${latest.dense} में से ${latest.dense - latest.denseCaught} सुबहें इससे छूट गईं।`,
          )}
        </li>
        <li>
          {t(
            "We measured this at airports and weather offices. Nobody measures visibility on the highway itself, where it can be foggier.",
            "यह हमने एयरपोर्ट और मौसम केंद्रों पर परखा है। हाईवे पर दृश्यता कोई नहीं नापता, और वहाँ कोहरा ज़्यादा घना हो सकता है।",
          )}
        </li>
        <li>
          {t(
            "We chose the rules using last winter's data, so this winter's results may be worse.",
            "नियम हमने पिछली सर्दी के आँकड़ों से चुने हैं, इसलिए इस सर्दी के नतीजे कमज़ोर हो सकते हैं।",
          )}
        </li>
      </ul>
    </div>
  );
}
