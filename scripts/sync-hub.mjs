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

const now = new Date().toISOString();
const earthquakesAll = Array.isArray(hub.earthquakes) ? hub.earthquakes : [];
const earthquakesNepal = Array.isArray(hub.nepal_earthquakes)
  ? hub.nepal_earthquakes
  : [];
const jobsList = Array.isArray(hub.jobs) ? hub.jobs : [];
const agriList = Array.isArray(hub.agri) ? hub.agri : [];

const citizenHubPayload = {
  ...hub,
  ok: true,
  version: hub.version || "v4.5",
  synced_at: now,
  sync_source: "github-actions",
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
  },
  "global_metadata/config": hub.config || null,
  "global_metadata/weather": hub.weather || null,
  "global_metadata/astronomy": hub.astronomy || null,
  "global_metadata/gold_silver": hub.gold_silver || null,
  "global_metadata/rivers": hub.rivers || null,
  "global_metadata/disasters": hub.disasters || null,
  "global_metadata/earthquakes": {
    all: earthquakesAll,
    nepal: earthquakesNepal,
  },
  "global_metadata/jobs": jobsList,
  "global_metadata/market_prices": agriList,
  "global_metadata/agri": agriList,
  "global_metadata/sports": hub.sports || null,
  "global_metadata/rashifal": hub.rashifal || null,
  "news_portal/_meta": {
    updatedAt: now,
    source: "github-actions",
  },
};

try {
  await db.ref().update(updates);
  console.log("Synced Citizen Hub at", now);
} finally {
  try {
    await admin.app().delete();
  } catch (_) {}
}

process.exit(0);
