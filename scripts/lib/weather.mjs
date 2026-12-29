import { atomicJson, daysBetween, isDate, readJson, today } from "./library.mjs";

const FORECAST_DAYS = 16;
const STATES = Object.fromEntries("AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming".split("|").map((entry) => [entry.slice(0, 2).toLowerCase(), entry.slice(3).toLowerCase()]));

const conditions = (code) => {
  if (code === 0) return "clear";
  if (code <= 2) return "partly cloudy";
  if (code === 3) return "cloudy";
  if (code <= 48) return "fog";
  if ([56, 57, 66, 67].includes(code)) return "freezing rain";
  if (code <= 57) return "drizzle";
  if (code <= 65) return "rain";
  if (code <= 77) return "snow";
  if (code <= 82) return "rain showers";
  if (code <= 86) return "snow showers";
  return "thunderstorms";
};

async function get(base, params) {
  const response = await fetch(`${base}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(15000) });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Weather service: ${value.reason || `request failed (${response.status})`}`);
  return value;
}

/** Find a place by name. "Portland, ME" and "Paris, France" narrow by region or country. */
export async function findPlace(query) {
  const [name, ...rest] = query.split(",").map((part) => part.trim()).filter(Boolean);
  if (!name) throw new Error("Give a place name");
  const { results = [] } = await get("https://geocoding-api.open-meteo.com/v1/search", { name, count: "10", language: "en", format: "json" });
  if (!results.length) throw new Error(`No place called ${query} was found`);
  const matches = results.filter((place) => rest.every((part) => {
    const wanted = part.toLowerCase();
    return [place.admin1, place.country, place.country_code].some((value) => value?.toLowerCase() === wanted || (place.country_code === "US" && value?.toLowerCase() === STATES[wanted]));
  }));
  if (!matches.length) throw new Error(`No match for ${query}. Found: ${results.slice(0, 5).map((place) => [place.name, place.admin1, place.country].filter(Boolean).join(", ")).join("; ")}`);
  const [place] = matches;
  return { name: [place.name, place.admin1, place.country].filter(Boolean).join(", "), latitude: place.latitude, longitude: place.longitude, unit: place.country_code === "US" ? "F" : "C" };
}

export async function savedPlace(config) {
  return readJson(config.placeFile, null);
}

/** Daily forecast. Days outside the forecast window are listed, never invented. */
export async function forecast(place, { start = today(), end = start } = {}) {
  if (!isDate(start) || !isDate(end) || daysBetween(start, end) < 0) throw new Error("Dates must look like 2026-01-31, with the end on or after the start");
  if (daysBetween(start, end) > 60) throw new Error("Ask for 60 days or fewer");
  const fahrenheit = place.unit === "F";
  const value = await get("https://api.open-meteo.com/v1/forecast", {
    latitude: place.latitude,
    longitude: place.longitude,
    daily: "weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,snowfall_sum,wind_speed_10m_max",
    temperature_unit: fahrenheit ? "fahrenheit" : "celsius",
    wind_speed_unit: fahrenheit ? "mph" : "kmh",
    precipitation_unit: fahrenheit ? "inch" : "mm",
    timezone: "auto",
    forecast_days: String(FORECAST_DAYS),
  });
  const daily = value.daily;
  if (!Array.isArray(daily?.time)) throw new Error("Weather service returned no forecast");
  const round = (number) => (Number.isFinite(number) ? Math.round(number) : null);
  const days = [];
  const unavailable = [];
  for (let offset = 0; offset <= daysBetween(start, end); offset += 1) {
    const date = new Date(Date.parse(`${start}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
    const at = daily.time.indexOf(date);
    if (at === -1 || !Number.isFinite(daily.temperature_2m_max[at])) { unavailable.push(date); continue; }
    days.push({
      date,
      conditions: conditions(daily.weather_code[at]),
      high: round(daily.temperature_2m_max[at]),
      low: round(daily.temperature_2m_min[at]),
      feelsLikeHigh: round(daily.apparent_temperature_max[at]),
      feelsLikeLow: round(daily.apparent_temperature_min[at]),
      chanceOfPrecipitation: round(daily.precipitation_probability_max?.[at]),
      snow: Number(daily.snowfall_sum?.[at]) > 0,
      wind: round(daily.wind_speed_10m_max?.[at]),
    });
  }
  return { place: place.name, units: fahrenheit ? { temperature: "°F", wind: "mph" } : { temperature: "°C", wind: "km/h" }, days, unavailable, source: "Open-Meteo.com" };
}

export async function savePlace(config, place) {
  await atomicJson(config.placeFile, place);
}
