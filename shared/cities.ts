import type { Lang } from "./lang";

/** Hindi names of every town we name ourselves. A test checks that no reporting station or highway town is missing. */
export const HINDI_CITIES: Record<string, string> = {
  Delhi: "दिल्ली", "Delhi Safdarjung": "दिल्ली सफदरजंग", "New Delhi": "नई दिल्ली", Noida: "नोएडा", Gurugram: "गुरुग्राम",
  Ghaziabad: "गाज़ियाबाद", Faridabad: "फ़रीदाबाद", Agra: "आगरा", Lucknow: "लखनऊ", Jaipur: "जयपुर", Amritsar: "अमृतसर",
  Chandigarh: "चंडीगढ़", Gwalior: "ग्वालियर", Patna: "पटना", Varanasi: "वाराणसी", Dehradun: "देहरादून", Jammu: "जम्मू",
  Pantnagar: "पंतनगर", Ayodhya: "अयोध्या", Gorakhpur: "गोरखपुर", Kushinagar: "कुशीनगर", Gaya: "गया", Khajuraho: "खजुराहो",
  Kishangarh: "किशनगढ़", Kota: "कोटा", Kangra: "कांगड़ा", Kullu: "कुल्लू", Deoghar: "देवघर", Siliguri: "सिलीगुड़ी",
  Dharmsala: "धर्मशाला", Manali: "मनाली", Una: "ऊना", Mandi: "मंडी", Sundernagar: "सुंदरनगर", Shimla: "शिमला",
  Ludhiana: "लुधियाना", Patiala: "पटियाला", Ambala: "अंबाला", Tehri: "टिहरी", "Sri Ganganagar": "श्री गंगानगर", Hisar: "हिसार",
  Meerut: "मेरठ", Najibabad: "नजीबाबाद", Mukteshwar: "मुक्तेश्वर", Bikaner: "बीकानेर", Churu: "चूरू", Pilani: "पिलानी",
  Rohtak: "रोहतक", Moradabad: "मुरादाबाद", Bareilly: "बरेली", Sikar: "सीकर", Alwar: "अलवर", Aligarh: "अलीगढ़",
  Shahjahanpur: "शाहजहाँपुर", "Lakhimpur Kheri": "लखीमपुर खीरी", Hardoi: "हरदोई", Bahraich: "बहराइच", Basti: "बस्ती",
  Kalimpong: "कालिम्पोंग", Jodhpur: "जोधपुर", Ajmer: "अजमेर", Etawah: "इटावा", Kanpur: "कानपुर", Azamgarh: "आज़मगढ़",
  Motihari: "मोतिहारी", Muzaffarpur: "मुज़फ़्फ़रपुर", Supaul: "सुपौल", Forbesganj: "फारबिसगंज", "Jawai Dam": "जवाई बाँध",
  Bhilwara: "भीलवाड़ा", Sheopur: "श्योपुर", Shivpuri: "शिवपुरी", Datia: "दतिया", Jhansi: "झाँसी", Nowgong: "नौगाँव", Orai: "उरई",
  Hamirpur: "हमीरपुर", Fatehpur: "फतेहपुर", Banda: "बाँदा", Ghazipur: "ग़ाज़ीपुर", Chapra: "छपरा", Bhagalpur: "भागलपुर",
  Purnea: "पूर्णिया", Malda: "मालदा", Chittorgarh: "चित्तौड़गढ़", Rajgarh: "राजगढ़", Guna: "गुना", Tikamgarh: "टीकमगढ़",
  Satna: "सतना", Rewa: "रीवा", Sidhi: "सीधी", Daltonganj: "डाल्टनगंज", Dehri: "डेहरी", Sagar: "सागर", Damoh: "दमोह",
  Umaria: "उमरिया", Santiniketan: "शांतिनिकेतन", Mathura: "मथुरा", Sitapur: "सीतापुर", Prayagraj: "प्रयागराज",
  Sultanpur: "सुल्तानपुर", Raebareli: "रायबरेली", Jaunpur: "जौनपुर", Saharanpur: "सहारनपुर", Muzaffarnagar: "मुज़फ़्फ़रनगर",
  Budaun: "बदायूँ", Dausa: "दौसा", Bharatpur: "भरतपुर", Kotputli: "कोटपूतली", Rewari: "रेवाड़ी", Sirsa: "सिरसा", Karnal: "करनाल",
  Panipat: "पानीपत", Kaithal: "कैथल", Jind: "जींद", Sangrur: "संगरूर", Jalandhar: "जालंधर", Moga: "मोगा", Bathinda: "बठिंडा",
  Pathankot: "पठानकोट", Hoshiarpur: "होशियारपुर", Haridwar: "हरिद्वार", Haldwani: "हल्द्वानी", Rudrapur: "रुद्रपुर", Arrah: "आरा",
  Sasaram: "सासाराम", "My location": "मेरी जगह",
};

const ENGLISH = new Map(Object.entries(HINDI_CITIES).map(([en, hi]) => [hi, en]));

/** A town's name in the language being read, or as it was typed when we don't know another. */
export const cityName = (name: string, lang: Lang) => (lang === "hi" ? HINDI_CITIES[name] : ENGLISH.get(name)) ?? name;

const HINDI_STATES: Record<string, string> = {
  Delhi: "दिल्ली", "Uttar Pradesh": "उत्तर प्रदेश", Haryana: "हरियाणा", Punjab: "पंजाब", Rajasthan: "राजस्थान", Bihar: "बिहार",
  Uttarakhand: "उत्तराखंड", Chandigarh: "चंडीगढ़", "Himachal Pradesh": "हिमाचल प्रदेश", "Madhya Pradesh": "मध्य प्रदेश", Jharkhand: "झारखंड",
  "West Bengal": "पश्चिम बंगाल", Sikkim: "सिक्किम", Gujarat: "गुजरात", Chhattisgarh: "छत्तीसगढ़", "Jammu and Kashmir": "जम्मू और कश्मीर",
  Ladakh: "लद्दाख", Maharashtra: "महाराष्ट्र", Karnataka: "कर्नाटक", Telangana: "तेलंगाना", "Andhra Pradesh": "आंध्र प्रदेश",
  "Tamil Nadu": "तमिलनाडु", Kerala: "केरल", Odisha: "ओडिशा", Assam: "असम", Goa: "गोवा", Meghalaya: "मेघालय", Manipur: "मणिपुर",
  Mizoram: "मिज़ोरम", Nagaland: "नागालैंड", Tripura: "त्रिपुरा", "Arunachal Pradesh": "अरुणाचल प्रदेश", Puducherry: "पुदुचेरी",
};

/** "Etawah, Uttar Pradesh" */
export const regionName = (region: string, lang: Lang) =>
  lang === "hi" ? region.split(", ").map((part) => HINDI_STATES[part] ?? cityName(part, lang)).join(", ") : region;
