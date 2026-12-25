import admin from "firebase-admin";

const dbUrl = process.env.FIREBASE_DB_URL;
const hubUrl = process.env.WORKER_HUB_URL;
const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

if (!dbUrl || !hubUrl || !serviceAccountRaw) {
  throw new Error(
    "Missing FIREBASE_DB_URL, WORKER_HUB_URL, or FIREBASE_SERVICE_ACCOUNT_JSON"
  );
}

const serviceAccount = JSON.parse(serviceAccountRaw);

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

function trimWeather(weather, hoursLimit = 48) {
  if (!weather || typeof weather !== "object") return null;
  const hourly = weather.hourly && typeof weather.hourly === "object" ? weather.hourly : null;
  const trimmedHourly = hourly
    ? Object.fromEntries(
        Object.entries(hourly).map(([k, v]) => [
          k,
          Array.isArray(v) ? v.slice(0, hoursLimit) : v,
        ])
      )
    : null;

  return {
    latitude: weather.latitude,
    longitude: weather.longitude,
    timezone: weather.timezone,
    timezone_abbreviation: weather.timezone_abbreviation,
    elevation: weather.elevation,
    location_name: weather.location_name || "Pokhara / Nepal",
    current_weather_units: weather.current_weather_units || null,
    current_weather: weather.current_weather || null,
    hourly_units: weather.hourly_units || null,
    hourly: trimmedHourly,
    daily_units: weather.daily_units || null,
    daily: weather.daily || null,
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

function trimRashifal(rashifal, preferLang = "ne") {
  if (!rashifal || typeof rashifal !== "object") return null;
  const daily = Array.isArray(rashifal.daily)
    ? rashifal.daily.map((item) => {
        if (!item || typeof item !== "object") return item;
        const name =
          typeof item.name === "object"
            ? item.name?.[preferLang] || item.name?.ne || item.name?.en || ""
            : item.name;
        const nakshatra =
          item.nakshatra && typeof item.nakshatra === "object"
            ? item.nakshatra?.[preferLang] || item.nakshatra?.ne || item.nakshatra?.en || ""
            : item.nakshatra;
        const moon =
          item.moon && typeof item.moon === "object"
            ? {
                sign: item.moon.sign,
                house: item.moon.house,
                favourable: item.moon.favourable,
                heading:
                  typeof item.moon.heading === "object"
                    ? item.moon.heading?.[preferLang] || item.moon.heading?.ne || item.moon.heading?.en || ""
                    : item.moon.heading,
                text:
                  typeof item.moon.text === "object"
                    ? item.moon.text?.[preferLang] || item.moon.text?.ne || item.moon.text?.en || ""
                    : item.moon.text,
              }
            : item.moon;
        return {
          slug: item.slug,
          western: item.western,
          rating: item.rating,
          url: item.url,
          name,
          nakshatra,
          moon,
        };
      })
    : [];

  return {
    daily,
    weekly: Array.isArray(rashifal.weekly) ? rashifal.weekly : [],
    monthly: Array.isArray(rashifal.monthly) ? rashifal.monthly : [],
  };
}

const now = new Date().toISOString();
const trimmedWeather = trimWeather(hub.weather, 48);
const earthquakesAll = (Array.isArray(hub.earthquakes) ? hub.earthquakes : []).slice(0, 25);
const earthquakesNepal = (Array.isArray(hub.nepal_earthquakes) ? hub.nepal_earthquakes : []).slice(0, 20);
const jobsList = (Array.isArray(hub.jobs) ? hub.jobs : []).slice(0, 25);
const agriList = (Array.isArray(hub.agri) ? hub.agri : []).slice(0, 30);
const disastersList = trimDisasters(hub.disasters, 12);
const rashifalTrimmed =
  process.env.TRIM_RASHIFAL_LANG === "0"
    ? hub.rashifal || null
    : trimRashifal(hub.rashifal, "ne");

const citizenHubPayload = {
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
};

const updates = {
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
};

try {
  await db.ref().update(updates);
  console.log("Synced trimmed Citizen Hub at", now);
} finally {
  try {
    await admin.app().delete();
  } catch (_) {}
}

process.exit(0);
