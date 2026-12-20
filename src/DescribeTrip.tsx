import { useState, type FormEvent } from "react";
import { istStamp } from "../shared/time";
import type { FoundPlace, TripDraft } from "../shared/types";
import { describeTrip } from "./api";
import { city, clock, day, listed, say, t } from "./lang";
import { shownName, shownRegion } from "./PlaceInput";

/** Fills in the form from a sentence. The person still checks it and asks for the plan themselves. */
export function DescribeTrip({ onDraft }: { onDraft(draft: TripDraft): void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<TripDraft | null>(null);
  const [error, setError] = useState("");

  const read = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setDraft(null);
    setError("");
    try {
      const read = await describeTrip(text);
      onDraft(read);
      setDraft(read);
    } catch (problem) {
      setError((problem as Error).message);
    }
    setBusy(false);
  };

  return (
    <form className="describe" onSubmit={read}>
      <div className="field">
        <label htmlFor="describe">{t("Say it in your own words", "अपने शब्दों में लिखें")}</label>
        <input
          id="describe"
          value={text}
          maxLength={300}
          required
          autoComplete="off"
          placeholder={exampleNow()}
          aria-describedby="describe-note"
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <button className="secondary" disabled={busy}>
        {busy ? t("Reading…", "पढ़ रहे हैं…") : t("Fill in the form", "खाने भरें")}
      </button>
      <p id="describe-note" className="note">
        {t(
          "English, Hindi or a mix. Claude, an AI model on AWS, reads this sentence to fill in the boxes below. It has no say in the fog warnings.",
          "हिंदी, अंग्रेज़ी या दोनों मिलाकर। AWS पर चलने वाला AI मॉडल Claude यह वाक्य पढ़कर नीचे के खाने भरता है। कोहरे की चेतावनी में इसका कोई हाथ नहीं है।",
        )}
      </p>
      <div role="status">
        {draft && whatToCheck(draft).map((note) => <p key={note}>{note}</p>)}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** We look 16 hours ahead, so the example has to be a time that works if someone copies it. */
function exampleNow(): string {
  const hour = Number(istStamp(new Date().toISOString()).slice(-5, -3));
  const tonight = hour >= 5 && hour < 13;
  return t(`${tonight ? "aaj raat 9 baje" : "subah 5 baje"} Dilli se Lucknow`, `${tonight ? "आज रात 9 बजे" : "सुबह 5 बजे"} दिल्ली से लखनऊ`);
}

function whatToCheck({ origin, via, destination, departAt, timeProblem, leftOut }: TripDraft): string[] {
  const named = (p: FoundPlace) => `${shownName(p)} (${shownRegion(p)})`;
  const read = [
    origin && t(`from ${named(origin)}`, `${named(origin)} से`),
    via && t(`through ${named(via)}`, `${named(via)} होकर`),
    destination && t(`to ${named(destination)}`, `${named(destination)} तक`),
    departAt && t(`leaving ${day(departAt)} at ${clock(departAt)}`, `${day(departAt)}, ${clock(departAt)} निकलना`),
  ].filter(Boolean);
  const others = listed(leftOut.map(city));
  return [
    t(`We read: ${read.join(", ")}. Check the boxes, then tap Check for fog.`, `हमने यह समझा: ${read.join(", ")}। खाने देख लें, फिर “कोहरा जाँचें” दबाएँ।`),
    !origin && t("We didn't catch where you start.", "शुरुआत की जगह समझ नहीं आई।"),
    !destination && t("We didn't catch where you're going.", "मंज़िल समझ नहीं आई।"),
    leftOut.length > 0 &&
      t(`We can only go through one place, so we left out ${others}.`, `हम रास्ते की एक ही जगह जोड़ सकते हैं, इसलिए ${others} को छोड़ दिया।`),
    !departAt &&
      `${timeProblem ? say(timeProblem) : t("We didn't catch a time.", "समय समझ नहीं आया।")} ${t("The time below hasn't changed.", "नीचे का समय वही है।")}`,
  ].filter((note): note is string => Boolean(note));
}
