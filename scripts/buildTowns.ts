/**
 * Builds shared/townList.json, the towns our place search knows without asking anyone: `npm run towns`.
 * Put these GeoNames files (CC BY 4.0) in scripts/data/geonames first:
 *   https://download.geonames.org/export/dump/cities500.zip            (cities500.txt)
 *   https://download.geonames.org/export/dump/alternatenames/IN.zip    (IN.txt)
 *   https://download.geonames.org/export/dump/admin1CodesASCII.txt
 */
import { readFileSync, writeFileSync } from "node:fs";
import { HINDI_CITIES } from "../shared/cities";
import { isHindi, soundKey } from "../shared/sound";

const rows = (file: string) => readFileSync(`scripts/data/geonames/${file}`, "utf8").split("\n").map((line) => line.split("\t"));

/** Where we plan trips. Elsewhere in India only the big cities are listed. */
const NORTH = new Set([
  "Delhi", "Uttar Pradesh", "Haryana", "Punjab", "Rajasthan", "Bihar", "Uttarakhand", "Chandigarh", "Himachal Pradesh", "Madhya Pradesh",
  "Jharkhand", "West Bengal", "Sikkim", "Gujarat", "Chhattisgarh", "Jammu and Kashmir", "Ladakh",
]);
const isNorth = (f: string[]) => NORTH.has(states.get(f[10]!) ?? "");
const enough = (state: string, population: number) => population >= (NORTH.has(state) ? 10_000 : 100_000);

/** GeoNames' main name, where most people now say or spell something else. */
const RENAME: Record<string, string> = {
  Allahabad: "Prayagraj", Gurgaon: "Gurugram", Ganganagar: "Sri Ganganagar", "Khajuraho Group of Monuments": "Khajuraho", Kulu: "Kullu",
  Dharamsala: "Dharamshala", Sundarnagar: "Sundernagar", Shahjanpur: "Shahjahanpur", Lakhimpur: "Lakhimpur Kheri", Bahraigh: "Bahraich",
  Mothihari: "Motihari", "Madhurampur Dehri": "Dehri", Saugor: "Sagar", "Naini Tal": "Nainital", Chanda: "Chandrapur", Murwara: "Katni",
  "Kapurthala Town": "Kapurthala", Fyzabad: "Faizabad", Dinapore: "Danapur", Dhaulpur: "Dholpur", Nimach: "Neemuch", Jhunjhunun: "Jhunjhunu",
  Chanduasi: "Chandausi", "Gonda City": "Gonda", "Maler Kotla": "Malerkotla", Luckeesarai: "Lakhisarai", Jahanabad: "Jehanabad",
  "Yamuna Nagar": "Yamunanagar", Baramula: "Baramulla", Purnia: "Purnea", Daltenganj: "Daltonganj", "Kot Kapura": "Kotkapura",
};
/** Hindi names GeoNames doesn't have. */
const HINDI: Record<string, string> = {
  Mumbai: "मुंबई", Bengaluru: "बेंगलुरु", Indore: "इंदौर", Nashik: "नासिक", Chandrapur: "चंद्रपुर", Hindaun: "हिंडौन", Puducherry: "पुदुचेरी",
  Dharamshala: "धर्मशाला", Katni: "कटनी", Faizabad: "फ़ैज़ाबाद", Danapur: "दानापुर", Rohini: "रोहिणी", Narela: "नरेला", Bokaro: "बोकारो", Loni: "लोनी",
  "Karol Bagh": "करोल बाग", Modinagar: "मोदीनगर", Firozabad: "फ़िरोज़ाबाद", "Bihar Sharif": "बिहार शरीफ़", Rampur: "रामपुर", Sonipat: "सोनीपत",
  Ratlam: "रतलाम", Hapur: "हापुड़", Farrukhabad: "फ़र्रुख़ाबाद", Katihar: "कटिहार", Pali: "पाली", Mirzapur: "मिर्ज़ापुर", Yamunanagar: "यमुनानगर",
  Munger: "मुंगेर", Burhanpur: "बुरहानपुर", Bhiwani: "भिवानी", Sujangarh: "सुजानगढ़", Amroha: "अमरोहा", Chhindwara: "छिंदवाड़ा", Mohali: "मोहाली",
  Unnao: "उन्नाव", Batala: "बटाला", Hanumangarh: "हनुमानगढ़", Thanesar: "थानेसर", Beawar: "ब्यावर", Hajipur: "हाजीपुर", Malerkotla: "मलेरकोटला",
  Siwan: "सीवान", Gonda: "गोंडा", Dholpur: "धौलपुर", Pilibhit: "पीलीभीत", Neemuch: "नीमच", Hathras: "हाथरस", Pithampur: "पीथमपुर", Jagadhri: "जगाधरी",
  Gangapur: "गंगापुर", Jhunjhunu: "झुंझुनूँ", Baran: "बाराँ", Muktsar: "मुक्तसर", Barnala: "बरनाला", Khargone: "खरगोन", Chandausi: "चंदौसी",
  Bagaha: "बगहा", "Delhi Cantonment": "दिल्ली छावनी", Firozpur: "फ़िरोज़पुर", "Pandit Deen Dayal Upadhyaya Nagar": "पंडित दीनदयाल उपाध्याय नगर",
  Kishanganj: "किशनगंज", Jamalpur: "जमालपुर", Nagaur: "नागौर", "Ambala Sadar": "अंबाला सदर", Bundi: "बूँदी", Nagda: "नागदा", Betul: "बैतूल",
  Jehanabad: "जहानाबाद", Buxar: "बक्सर", Seoni: "सिवनी", Aurangabad: "औरंगाबाद", Banswara: "बाँसवाड़ा", Itarsi: "इटारसी", Phagwara: "फगवाड़ा",
  Lakhisarai: "लखीसराय", Shikohabad: "शिकोहाबाद", Nawada: "नवादा", Shamli: "शामली", Barmer: "बाड़मेर", Sardarshahr: "सरदारशहर",
  Sahibganj: "साहिबगंज", Zerakpur: "ज़ीरकपुर", Makrana: "मकराना", Dhar: "धार", Baraut: "बड़ौत", Rajpura: "राजपुरा", Kotkapura: "कोटकपूरा",
  Mahoba: "महोबा", Ramgarh: "रामगढ़", Tanda: "टांडा", "Jhumri Telaiya": "झुमरी तिलैया", Faridkot: "फ़रीदकोट", Jamui: "जमुई", Hansi: "हाँसी",
  Balaghat: "बालाघाट", Mansa: "मानसा", "Phulwari Sharif": "फुलवारी शरीफ़", Malout: "मलोट", Nawabganj: "नवाबगंज", Balrampur: "बलरामपुर",
  Baramulla: "बारामूला", Nagina: "नगीना", Fazilka: "फ़ाज़िल्का", Madhubani: "मधुबनी", Balotra: "बालोतरा", Harda: "हरदा", Pilkhua: "पिलखुवा",
  Bawana: "बवाना", Shahabad: "शाहाबाद", Chandpur: "चाँदपुर", Sikandarabad: "सिकंदराबाद", Faridpur: "फ़रीदपुर", Barauni: "बरौनी", Ratangarh: "रतनगढ़",
  Fatehabad: "फ़तेहाबाद", Dadri: "दादरी", Suratgarh: "सूरतगढ़", Nainital: "नैनीताल", Rishikesh: "ऋषिकेश", Vrindavan: "वृंदावन", Manesar: "मानेसर",
  Dharuhera: "धारूहेड़ा", Kundli: "कुंडली", Jewar: "जेवर", Tundla: "टूंडला", Joshimath: "जोशीमठ", Katra: "कटरा", Kasauli: "कसौली",
  Dalhousie: "डलहौज़ी", Rudraprayag: "रुद्रप्रयाग", Behror: "बहरोड़", Gajraula: "गजरौला", Garhmuktesar: "गढ़मुक्तेश्वर",
  Samalkha: "समालखा", Ganaur: "गन्नौर", Kosi: "कोसी कलाँ", Auraiya: "औरैया", Akbarpur: "अकबरपुर", Baghpat: "बागपत", Solan: "सोलन",
  Barabanki: "बाराबंकी", Ramnagar: "रामनगर", Kotdwara: "कोटद्वार", Rupnagar: "रूपनगर", Shahpura: "शाहपुरा", Dhampur: "धामपुर",
  "North Lakhimpur": "उत्तर लखीमपुर",
};
/** Small, but people drive there. */
const VISITED = new Set(["Manali", "Kangra", "Kasauli", "Dalhousie", "Katra", "Rudraprayag"]);
/** Names people still use that GeoNames files under another spelling, or not at all. */
const ALSO: Record<string, string[]> = {
  Prayagraj: ["Allahabad", "Ilahabad"], Varanasi: ["Banaras", "Benares", "Kashi"], Gurugram: ["Gurgaon"], Delhi: ["Dilli"], Lucknow: ["Lakhnau"],
  Kanpur: ["Cawnpore"], Mumbai: ["Bombay"], Kolkata: ["Calcutta"], Bengaluru: ["Bangalore"], Chennai: ["Madras"],
  Shimla: ["Simla"], Vadodara: ["Baroda"], Jalandhar: ["Jullundur"], Haridwar: ["Hardwar"],
  "Pandit Deen Dayal Upadhyaya Nagar": ["Mughalsarai", "Mughal Sarai"], Danapur: ["Dinapur"],
};
/** Places people ask for that aren't towns. */
const EXTRA = [["Delhi Airport", "दिल्ली एयरपोर्ट", ["IGI Airport", "Indira Gandhi International Airport"], "Delhi", 28.556, 77.1, 0]] as const;

const states = new Map(rows("admin1CodesASCII.txt").filter((f) => f[0]!.startsWith("IN.")).map((f) => [f[0]!.slice(3), f[1]!]));
const otherNames = new Map<string, { hindi: string[]; old: string[] }>();
for (const [, town, language, name, preferred] of rows("IN.txt")) {
  if (!town || !name) continue;
  const names = otherNames.get(town) ?? otherNames.set(town, { hindi: [], old: [] }).get(town)!;
  if (language === "hi" && isHindi(name)) preferred === "1" ? names.hindi.unshift(name) : names.hindi.push(name);
  if ((language === "en" || !language) && /^[A-Za-z][A-Za-z' -]{2,}$/.test(name)) names.old.push(name);
}

const towns = rows("cities500.txt")
  .filter((f) => f[8] === "IN" && (enough(states.get(f[10]!) ?? "", Number(f[14])) || VISITED.has(f[2]!)))
  // In the order to suggest them: where fog is, then by size.
  .sort((a, b) => Number(isNorth(b)) - Number(isNorth(a)) || Number(b[14]) - Number(a[14]))
  .map((f) => {
    const { hindi = [], old = [] } = otherNames.get(f[0]!) ?? {};
    const name = RENAME[f[2]!] ?? f[2]!;
    return {
      name,
      // Some end in "district", "city" or "block".
      hindi: HINDI_CITIES[name] ?? HINDI[name] ?? hindi[0]?.replace(/ (जिला|सिटी|प्रखण्ड|पश्चिम बंगाल)$/, "") ?? "",
      old: [f[2]!, ...(ALSO[name] ?? []), ...old.filter((other) => !other.includes(name))],
      state: states.get(f[10]!)!,
      lat: Number(f[4]),
      lon: Number(f[5]),
      population: Number(f[14]),
    };
  });

// A big city's old spellings are worth keeping. A small town's are mostly noise.
const bigNames = new Set(towns.filter((t) => t.population >= 50_000).map((t) => soundKey(t.name)));
const seen = new Set<string>();
const list = towns.flatMap(({ name, hindi, old, state, lat, lon, population }) => {
  if (seen.has(`${name}|${state}`)) return [];
  seen.add(`${name}|${state}`);
  const keys = new Set([soundKey(name)]);
  const also = old.filter((other, i) => {
    if (ALSO[name]?.includes(other)) return true;
    const key = soundKey(other);
    const wanted = population >= 100_000 || i === 0;
    if (!wanted || keys.has(key) || bigNames.has(key)) return false;
    return keys.add(key);
  });
  return [[name, hindi, also.slice(0, 4), state, +lat.toFixed(3), +lon.toFixed(3), population]];
});

writeFileSync("shared/townList.json", `[\n${[...EXTRA, ...list].map((row) => JSON.stringify(row)).join(",\n")}\n]\n`);
const names = new Set(list.map((row) => row[0]));
console.log(`${list.length} towns, ${list.filter((row) => row[1]).length} with a Hindi name`);
console.log("Named by us but not in the list:", Object.keys(HINDI_CITIES).filter((name) => !names.has(name)).join(", "));
