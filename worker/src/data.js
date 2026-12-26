export const WINDOW = 100;

const RECENT = `SELECT timestamp, device_id, heart_rate, infusion_rate, status FROM (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY device_id ORDER BY timestamp DESC, id DESC) AS n FROM device_data
) WHERE n <= ? ORDER BY timestamp, n DESC`;

const byName = (a, b) => a.localeCompare(b, "en", { numeric: true });

export async function loadRecent(db, limit = WINDOW) {
  return (await db.prepare(RECENT).bind(limit).all()).results;
}

export async function loadDevice(db, id, limit = WINDOW) {
  const { results } = await db
    .prepare("SELECT timestamp, device_id, heart_rate, infusion_rate, status FROM device_data WHERE device_id = ? ORDER BY timestamp DESC, id DESC LIMIT ?")
    .bind(id, limit)
    .all();
  return results.reverse();
}

export async function listDevices(db) {
  const { results } = await db.prepare("SELECT DISTINCT device_id FROM device_data").all();
  return results.map((r) => r.device_id).sort(byName);
}

/** Runs of consecutive readings in the same state: { fault, from, to } with inclusive indexes. */
export function runs(readings) {
  const out = [];
  readings.forEach((r, i) => {
    const fault = r.status === "FAULT";
    const last = out[out.length - 1];
    if (last && last.fault === fault) last.to = i;
    else out.push({ fault, from: i, to: i });
  });
  return out;
}

export function summarise(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (!groups.has(r.device_id)) groups.set(r.device_id, []);
    groups.get(r.device_id).push(r);
  }
  return [...groups].map(([id, readings]) => {
    const states = runs(readings);
    const now = states[states.length - 1];
    return {
      id,
      readings,
      runs: states,
      latest: readings[readings.length - 1],
      inFault: now.fault,
      since: readings[now.from].timestamp,
      // The fault began before the oldest reading we loaded.
      sinceIsCut: now.fault && now.from === 0,
      faults: readings.filter((r) => r.status === "FAULT").length,
    };
  });
}

/** Devices in fault first, longest-running fault at the top. */
export function boardOrder(devices) {
  return [...devices].sort(
    (a, b) =>
      b.inFault - a.inFault ||
      (a.inFault ? a.since.localeCompare(b.since) : 0) ||
      byName(a.id, b.id)
  );
}

/** Open faults first, then most recent. */
export function faultLog(devices) {
  return devices
    .flatMap((d) =>
      d.runs
        .filter((r) => r.fault)
        .map((r) => {
          const part = d.readings.slice(r.from, r.to + 1);
          return {
            id: d.id,
            start: part[0].timestamp,
            end: part[part.length - 1].timestamp,
            open: r.to === d.readings.length - 1,
            count: part.length,
            heart: range(part.map((p) => p.heart_rate)),
            infusion: range(part.map((p) => p.infusion_rate)),
          };
        })
    )
    .sort((a, b) => b.open - a.open || b.start.localeCompare(a.start) || byName(a.id, b.id));
}

function range(values) {
  const known = values.filter((v) => v != null);
  return known.length ? [Math.min(...known), Math.max(...known)] : null;
}

const STAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/;

/** Checks one posted reading. Returns { reading } or { error }. Times without a zone are UTC. */
export function parseReading(body, now = new Date()) {
  if (!body || typeof body !== "object") return { error: "Send a JSON object." };
  const id = typeof body.device_id === "string" ? body.device_id.trim() : "";
  if (!/^[\w.-]{1,50}$/.test(id)) return { error: "device_id must be 1 to 50 letters, digits, dots, dashes or underscores." };
  const heart = body.heart_rate;
  if (typeof heart !== "number" || !(heart >= 0 && heart <= 400)) return { error: "heart_rate must be a number from 0 to 400." };
  const infusion = body.infusion_rate ?? null;
  if (infusion !== null && (typeof infusion !== "number" || !(infusion >= 0 && infusion <= 10000))) return { error: "infusion_rate must be a number from 0 to 10000." };
  const status = body.status ?? "OK";
  if (status !== "OK" && status !== "FAULT") return { error: "status must be OK or FAULT." };
  let time = now;
  if (body.timestamp != null) {
    const text = String(body.timestamp);
    const zoned = /(Z|[+-]\d{2}:\d{2})$/.test(text) ? text : text + "Z";
    time = new Date(zoned.replace(" ", "T"));
    if (!STAMP.test(text) || isNaN(time)) return { error: "timestamp must look like 2026-12-26 13:51:05." };
  }
  return {
    reading: {
      timestamp: time.toISOString().slice(0, 19).replace("T", " "),
      device_id: id,
      heart_rate: Math.round(heart),
      infusion_rate: infusion,
      status,
    },
  };
}

/** Stores a reading. `newFault` is true only when the device was not already in fault. */
export async function saveReading(db, r) {
  const before = await db
    .prepare("SELECT timestamp, status FROM device_data WHERE device_id = ? ORDER BY timestamp DESC, id DESC LIMIT 1")
    .bind(r.device_id)
    .first();
  await db
    .prepare("INSERT INTO device_data (timestamp, heart_rate, infusion_rate, device_id, status) VALUES (?, ?, ?, ?, ?)")
    .bind(r.timestamp, r.heart_rate, r.infusion_rate, r.device_id, r.status)
    .run();
  const late = before && before.timestamp > r.timestamp;
  return { newFault: r.status === "FAULT" && !late && before?.status !== "FAULT" };
}
