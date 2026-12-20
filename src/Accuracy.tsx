import accuracy from "./accuracy.json";
import offices from "./accuracyOffices.json";

const MOMENTS: [string, string][] = [
  ["evening", "The evening before"],
  ["5 hours before", "5 hours before you get there"],
  ["2 hours before", "2 hours before you get there"],
];

export function Accuracy() {
  const row = (moment: string, kind: string) => accuracy.rows.find((r) => r.rule === `${moment}: ${kind}`)!;
  const evening = row("evening", "likely or possible");
  const late = row("2 hours before", "likely or possible");
  return (
    <div className="page-intro accuracy">
      <h1>How often the warnings were right</h1>
      <p>
        We ran the same rules on {accuracy.scoredHours.toLocaleString("en-IN")} hours from last winter at six airports: Delhi, Lucknow, Patna,
        Varanasi, Jaipur and Amritsar. In {evening.denseTotal} of those hours, visibility was about 200 m or less.
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">When we check</th>
              <th scope="col">Dense fog we warned about</th>
              <th scope="col">Dense fog we called “likely”</th>
              <th scope="col">“Likely” warnings that were right</th>
            </tr>
          </thead>
          <tbody>
            {MOMENTS.map(([key, label]) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                <td>{row(key, "likely or possible").denseCaughtPct}%</td>
                <td>{row(key, "fog likely").denseCaughtPct}%</td>
                <td>{row(key, "fog likely").rightWhenWarnedPct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>A “right” warning means visibility really was about 1 km or less.</p>
      <h2>Away from the big airports</h2>
      <p>
        Most roads aren't near an airport, so we also use government weather offices. We tested the evening check at {offices.towns.length}{" "}
        of them, from {offices.towns[0]} to {offices.towns[offices.towns.length - 1]}, against {offices.dense} reports of dense fog.
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">What we use</th>
              <th scope="col">Dense fog we warned about</th>
              <th scope="col">All warnings that were right</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Forecast only</th>
              <td>{offices.without.denseWarnedPct}%</td>
              <td>{offices.without.warningsRightPct}%</td>
            </tr>
            <tr>
              <th scope="row">With the weather office</th>
              <td>{offices.with.denseWarnedPct}%</td>
              <td>{offices.with.warningsRightPct}%</td>
            </tr>
          </tbody>
        </table>
      </div>
      <h2>Where it goes wrong</h2>
      <ul>
        <li>
          The evening check gave no warning for {evening.denseTotal - evening.denseCaught} of {evening.denseTotal} dense-fog hours. Checking again
          two hours before cuts that to {late.denseTotal - late.denseCaught}.
        </li>
        <li>About a third or more of all warnings, counting “possible”, turned out to have visibility above 1 km.</li>
        <li>We measured this at airports and weather offices. Highways between them can be foggier, and we haven't been able to test those.</li>
        <li>Many weather offices are silent overnight, so some roads still say “not sure”.</li>
        <li>It covers one winter, and we chose the rules using that same winter. This winter's results may be worse.</li>
      </ul>
    </div>
  );
}
