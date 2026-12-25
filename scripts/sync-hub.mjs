import admin from "firebase-admin";

const dbUrl = process.env.FIREBASE_DB_URL;
const hubUrl = process.env.WORKER_HUB_URL;
const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

if (!dbUrl || !hubUrl || !serviceAccountRaw) {
  throw new Error("Missing FIREBASE_DB_URL, WORKER_HUB_URL, or FIREBASE_SERVICE_ACCOUNT_JSON");
}

const serviceAccount = JSON.parse(serviceAccountRaw);

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL: dbUrl,
  });
}

const db = admin.database();
const res = await fetch(`${hubUrl.replace(/\/+$/, "")}/hub?lat=28.2096&lon=83.9856&refresh=1`);
if (!res.ok) {
  throw new Error(`Hub fetch failed: ${res.status}`);
}

const hub = await res.json();
const now = new Date().toISOString();

const citizenHubPayload = {
  updatedAt: now,
  source: "github-actions",
  version: hub.version || "v4.5",
  config: hub.config || {},
  weather: hub.weather || null,
  astronomy: hub.astronomy || null,
  gold_silver: hub.gold_silver || null,
  rivers: hub.rivers || null,
  disasters: hub.disasters || null,
  earthquakes: {
    all: hub.earthquakes || [],
    nepal: hub.nepal_earthquakes || [],
  },
  jobs: hub.jobs || [],
  market_prices: hub.agri || [],
  agri: hub.agri || [],
  sports: hub.sports || null,
  rashifal: hub.rashifal || null,
  sources: hub.sources || {},
};

const updates = {
  "citizen_hub": citizenHubPayload,
  "global_metadata/_meta": {
    updatedAt: now,
    source: "github-actions",
    version: hub.version || "v4.5",
    sources: hub.sources || {},
  },
  "global_metadata/weather": hub.weather || null,
  "global_metadata/astronomy": hub.astronomy || null,
  "global_metadata/gold_silver": hub.gold_silver || null,
  "global_metadata/rivers": hub.rivers || null,
  "global_metadata/disasters": hub.disasters || null,
  "global_metadata/earthquakes": {
    all: hub.earthquakes || [],
    nepal: hub.nepal_earthquakes || [],
  },
  "global_metadata/jobs": hub.jobs || [],
  "global_metadata/market_prices": hub.agri || [],
  "global_metadata/sports": hub.sports || null,
  "global_metadata/rashifal": hub.rashifal || null,
  "news_portal/_meta": { updatedAt: now, source: "github-actions" },
};

await db.ref().update(updates);
console.log("Synced Citizen Hub at", now);
try {
  await admin.app().delete();
} catch (_) {}
process.exit(0);
