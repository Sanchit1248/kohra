/** Hindi letters in plain English ones. */
const CONSONANTS: Record<string, string> = {
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n", ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n",
  त: "t", थ: "th", द: "d", ध: "dh", न: "n", प: "p", फ: "ph", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", ळ: "l", व: "v",
  श: "sh", ष: "sh", स: "s", ह: "h",
  // Our stand-ins for ड़ and ढ़, which sound like an r.
  R: "r", H: "rh",
};
const VOWELS: Record<string, string> = {
  अ: "a", आ: "a", इ: "i", ई: "i", उ: "u", ऊ: "u", ऋ: "ri", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o",
  "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o",
};
const HALANT = "्";

export const isHindi = (text: string) => /[ऀ-ॿ]/.test(text);

/** Writes Hindi in English letters, the way towns are usually spelled: मुरथल becomes murthal. Other text is left alone. */
export function inEnglishLetters(text: string): string {
  if (!isHindi(text)) return text;
  const plain = text.normalize("NFD").replace(/ड़/g, "R").replace(/ढ़/g, "H").replace(/़/g, "").replace(/ज्ञ/g, "ग्य");
  return plain
    .split(/\s+/)
    .map((word) => {
      // "ə" is the a that a bare consonant carries. It's silent after most last letters, and between a vowel and the next syllable.
      let out = "";
      for (let i = 0; i < word.length; i++) {
        const letter = word[i]!;
        const next = word[i + 1] ?? "";
        const consonant = CONSONANTS[letter];
        if (consonant) out += consonant + (next === HALANT || (VOWELS[next] && !/[अ-औ]/.test(next)) ? "" : "ə");
        else if (letter === "ं" || letter === "ँ") out += /[पफबभम]/.test(next) ? "m" : "n";
        else out += VOWELS[letter] ?? (/[a-z0-9-]/i.test(letter) ? letter : "");
      }
      return out
        .replace(/(?<=[^aeiouə][ry])ə$/, "a")
        .replace(/ə$/, "")
        .replace(/([aeiouə][^aeiouə]h{0,2})ə(?=[^aeiouə]h{0,2}[aeiouə])/g, "$1")
        .replace(/ə/g, "a");
    })
    .join(" ");
}

/**
 * A rough sound for a name, so that different spellings meet: लखनऊ, Lakhnau and Lakhnow, or गुड़गाँव and Gurgaon.
 * It drops what people spell differently: a's, h's, doubled letters, o or u, e or i.
 */
export function soundKey(text: string): string {
  return inEnglishLetters(text)
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z ]/g, "")
    .split(/\s+/)
    .map((word) =>
      word
        .replace(/ck|q/g, "k")
        .replace(/c(?!h)/g, "k")
        .replace(/x/g, "ks")
        .replace(/ph|f/g, "p")
        .replace(/w/g, "v")
        .replace(/z/g, "j")
        .replace(/au|ou|oo/g, "u")
        .replace(/ae/g, "a")
        .replace(/ee|ai|ay(?![aeiou])/g, "i")
        .replace(/(ao|a?v)n?$|anv$/, "v")
        .replace(/(?!^)[ahy]/g, "")
        .replace(/u/g, "o")
        .replace(/e/g, "i")
        .replace(/n(?=[pb])/g, "m")
        .replace(/(.)\1+/g, "$1"),
    )
    .join("");
}
