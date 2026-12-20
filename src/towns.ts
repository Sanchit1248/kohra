import type { Place } from "../shared/types";

/** Highway towns in north India that a trip could go through instead. From Open-Meteo's place search. */
const LIST: [name: string, lat: number, lon: number][] = [
  ["Agra", 27.18, 78.02], ["Aligarh", 27.88, 78.07], ["Mathura", 27.5, 77.67], ["Meerut", 28.98, 77.71], ["Moradabad", 28.84, 78.78],
  ["Bareilly", 28.37, 79.43], ["Shahjahanpur", 27.88, 79.91], ["Sitapur", 27.56, 80.68], ["Etawah", 26.78, 79.02], ["Kanpur", 26.47, 80.35],
  ["Jhansi", 25.46, 78.58], ["Prayagraj", 25.44, 81.84], ["Varanasi", 25.32, 83.01], ["Gorakhpur", 26.77, 83.37], ["Ayodhya", 26.8, 82.2],
  ["Sultanpur", 26.26, 82.07], ["Raebareli", 26.23, 81.23], ["Jaunpur", 25.75, 82.69], ["Azamgarh", 26.07, 83.18], ["Lucknow", 26.84, 80.92],
  ["Saharanpur", 29.97, 77.55], ["Muzaffarnagar", 29.47, 77.7], ["Budaun", 28.04, 79.13], ["Hardoi", 27.39, 80.13], ["Gwalior", 26.23, 78.17],
  ["Jaipur", 26.92, 75.79], ["Alwar", 27.56, 76.63], ["Dausa", 26.89, 76.34], ["Bharatpur", 27.22, 77.49], ["Kotputli", 27.7, 76.2],
  ["Sikar", 27.61, 75.14], ["Rewari", 28.2, 76.62], ["Rohtak", 28.89, 76.59], ["Hisar", 29.15, 75.72], ["Sirsa", 29.53, 75.03],
  ["Karnal", 29.69, 76.98], ["Panipat", 29.39, 76.97], ["Ambala", 30.36, 76.8], ["Kaithal", 29.8, 76.4], ["Jind", 29.32, 76.32],
  ["Patiala", 30.34, 76.39], ["Sangrur", 30.25, 75.84], ["Ludhiana", 30.91, 75.85], ["Jalandhar", 31.33, 75.58], ["Moga", 30.81, 75.17],
  ["Bathinda", 30.21, 74.94], ["Amritsar", 31.62, 74.88], ["Pathankot", 32.27, 75.65], ["Hoshiarpur", 31.54, 75.91],
  ["Chandigarh", 30.74, 76.79], ["Haridwar", 29.95, 78.16], ["Dehradun", 30.32, 78.03], ["Haldwani", 29.22, 79.53], ["Rudrapur", 28.98, 79.4],
  ["Patna", 25.59, 85.14], ["Gaya", 24.8, 85], ["Muzaffarpur", 26.12, 85.39], ["Arrah", 25.56, 84.66], ["Sasaram", 24.95, 84.02],
];

export const TOWNS: Place[] = LIST.map(([name, lat, lon]) => ({ name, lat, lon }));
