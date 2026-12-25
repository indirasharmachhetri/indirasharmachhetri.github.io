import admin from "firebase-admin";

const dbUrl = process.env.FIREBASE_DB_URL;
const hubUrl = process.env.WORKER_HUB_URL;
const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

if (!dbUrl || !hubUrl || !serviceAccountRaw) {
  throw new Error(
    "Missing FIREBASE_DB_URL, WORKER_HUB_URL, or FIREBASE_SERVICE_ACCOUNT_JSON"
  );
}

let serviceAccount;
try {
  serviceAccount = JSON.parse(serviceAccountRaw);
} catch (err) {
  throw new Error(`Invalid FIREBASE_SERVICE_ACCOUNT_JSON: ${err.message}`);
}

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL: dbUrl,
  });
}

const db = admin.database();
const endpoint = `${hubUrl.replace(/\/+$/, "")}/hub?lat=28.2096&lon=83.9856&refresh=1`;

const res = await fetch(endpoint, {
  signal: AbortSignal.timeout(30000),
});
if (!res.ok) {
  throw new Error(`Hub fetch failed: ${res.status}`);
}

const hub = await res.json();
if (!hub || hub.ok === false) {
  throw new Error("Hub response indicates failure or empty payload");
}

const SLUG_TO_EN = {
  aries: "Aries",
  taurus: "Taurus",
  gemini: "Gemini",
  cancer: "Cancer",
  leo: "Leo",
  virgo: "Virgo",
  libra: "Libra",
  scorpio: "Scorpio",
  sagittarius: "Sagittarius",
  capricorn: "Capricorn",
  aquarius: "Aquarius",
  pisces: "Pisces",
  mesh: "Mesh",
  brish: "Brish",
  mithun: "Mithun",
  karkat: "Karkat",
  singha: "Singha",
  kanya: "Kanya",
  tula: "Tula",
  brischik: "Brischik",
  dhanu: "Dhanu",
  makar: "Makar",
  kumbha: "Kumbha",
  meen: "Meen",
};

const NE_TO_EN = {
  "मेष": "Aries",
  "वृष": "Taurus",
  "मिथुन": "Gemini",
  "कर्कट": "Cancer",
  "सिंह": "Leo",
  "कन्या": "Virgo",
  "तुला": "Libra",
  "वृश्चिक": "Scorpio",
  "धनु": "Sagittarius",
  "मकर": "Capricorn",
  "कुम्भ": "Aquarius",
  "मीन": "Pisces",
};

function toBilingualObj(val, item) {
  const slug = String(item?.slug || "").toLowerCase();
  const fallbackEn = SLUG_TO_EN[slug] || "";

  if (val && typeof val === "object") {
    const ne = String(val.ne || val.en || "").trim();
    const en = String(val.en || fallbackEn || val.ne || "").trim();
    return { ne, en };
  }

  const raw = String(val || "").trim();
  const enFromMap = NE_TO_EN[raw] || fallbackEn || raw;
  return { ne: raw, en: enFromMap };
}

function toBilingualField(val) {
  if (val === undefined) return null;
  if (val === null || typeof val !== "object") return val;
  const ne = String(val.ne || val.en || "").trim();
  const en = String(val.en || val.ne || "").trim();
  return { ne, en };
}

function stripUndefined(value) {
  if (value === undefined) return null;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => stripUndefined(item));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = v === undefined ? null : stripUndefined(v);
  }
  return out;
}

function trimWeather(weather, hoursLimit = 48) {
  if (!weather || typeof weather !== "object") return null;
  const hourly =
    weather.hourly && typeof weather.hourly === "object" ? weather.hourly : null;
  const trimmedHourly = hourly
    ? Object.fromEntries(
        Object.entries(hourly).map(([k, v]) => [
          k,
          Array.isArray(v) ? v.slice(0, hoursLimit) : v ?? null,
        ])
      )
    : null;

  return {
    latitude: weather.latitude ?? null,
    longitude: weather.longitude ?? null,
    timezone: weather.timezone ?? null,
    timezone_abbreviation: weather.timezone_abbreviation ?? null,
    elevation: weather.elevation ?? null,
    location_name: weather.location_name || "Pokhara / Nepal",
    current_weather_units: weather.current_weather_units ?? null,
    current_weather: weather.current_weather ?? null,
    hourly_units: weather.hourly_units ?? null,
    hourly: trimmedHourly,
    daily_units: weather.daily_units ?? null,
    daily: weather.daily ?? null,
  };
}

function trimDisasters(list, limit = 12) {
  const arr = Array.isArray(list) ? list : [];
  const ranked = [...arr].sort((a, b) => {
    const score = (x) =>
      (/nepal/i.test(String(x?.country || "")) ? 100 : 0) +
      (String(x?.severity || "").toLowerCase() === "red"
        ? 20
        : String(x?.severity || "").toLowerCase() === "orange"
        ? 10
        : 0);
    return score(b) - score(a);
  });
  return ranked.slice(0, limit);
}

function trimRashifal(rashifal) {
  if (!rashifal || typeof rashifal !== "object") return null;

  const mapItems = (arr) =>
    (Array.isArray(arr) ? arr : []).map((item) => {
      if (!item || typeof item !== "object") return null;
      const nameObj = toBilingualObj(item.name, item);
      const nakshatraObj = toBilingualField(item.nakshatra);

      const moonObj =
        item.moon && typeof item.moon === "object"
          ? {
              sign: item.moon.sign ?? null,
              house: item.moon.house ?? null,
              favourable: item.moon.favourable ?? null,
              heading: toBilingualField(item.moon.heading),
              text: toBilingualField(item.moon.text),
            }
          : item.moon ?? null;

      return {
        slug: item.slug ?? null,
        western: item.western ?? null,
        rating: item.rating ?? null,
        url: item.url ?? null,
        period: item.period ?? null,
        text: item.text ?? null,
        name: nameObj,
        nakshatra: nakshatraObj,
        moon: moonObj,
      };
    }).filter(Boolean);

  return {
    daily: mapItems(rashifal.daily),
    weekly: mapItems(rashifal.weekly),
    monthly: mapItems(rashifal.monthly),
  };
}

const now = new Date().toISOString();
const trimmedWeather = trimWeather(hub.weather, 48);
const earthquakesAll = (Array.isArray(hub.earthquakes) ? hub.earthquakes : []).slice(0, 25);
const earthquakesNepal = (Array.isArray(hub.nepal_earthquakes) ? hub.nepal_earthquakes : []).slice(0, 20);
const jobsList = (Array.isArray(hub.jobs) ? hub.jobs : []).slice(0, 25);
const agriList = (Array.isArray(hub.agri) ? hub.agri : []).slice(0, 30);
const disastersList = trimDisasters(hub.disasters, 12);
const rashifalTrimmed = trimRashifal(hub.rashifal);

const citizenHubPayload = stripUndefined({
  ok: true,
  version: hub.version || "v4.5",
  request_id: hub.request_id || null,
  timestamp: hub.timestamp || now,
  synced_at: now,
  sync_source: "github-actions",
  trimmed: true,
  config: hub.config || null,
  weather: trimmedWeather,
  jobs: jobsList,
  agri: agriList,
  sports: hub.sports || null,
  disasters: disastersList,
  earthquakes: earthquakesAll,
  nepal_earthquakes: earthquakesNepal,
  astronomy: hub.astronomy || null,
  rivers: hub.rivers || null,
  gold_silver: hub.gold_silver || null,
  rashifal: rashifalTrimmed,
  sources: hub.sources || {},
});

const updates = stripUndefined({
  citizen_hub: citizenHubPayload,
  "global_metadata/_meta": {
    updatedAt: now,
    hubTimestamp: hub.timestamp || null,
    requestId: hub.request_id || null,
    source: "github-actions",
    version: hub.version || "v4.5",
    sources: hub.sources || {},
    trimmed: true,
  },
  "global_metadata/config": hub.config || null,
  "global_metadata/weather": trimmedWeather,
  "global_metadata/astronomy": hub.astronomy || null,
  "global_metadata/gold_silver": hub.gold_silver || null,
  "global_metadata/rivers": hub.rivers || null,
  "global_metadata/disasters": disastersList,
  "global_metadata/earthquakes": {
    all: earthquakesAll,
    nepal: earthquakesNepal,
  },
  "global_metadata/jobs": jobsList,
  "global_metadata/market_prices": agriList,
  "global_metadata/agri": agriList,
  "global_metadata/sports": hub.sports || null,
  "global_metadata/rashifal": rashifalTrimmed,
  "news_portal/_meta": {
    updatedAt: now,
    source: "github-actions",
  },
});

try {
  await db.ref().update(updates);
  console.log("Synced trimmed Citizen Hub at", now);
} catch (err) {
  console.error("RTDB update failed:", err);
  throw err;
} finally {
  try {
    await admin.app().delete();
  } catch (_) {}
}

process.exit(0);
