import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createApp } from "../src/app.js";
import { parseReading, runs } from "../src/data.js";
import { scale } from "../src/pages.js";

const app = createApp({ css: "body{}", chartJs: "//" });
let env, sent, waiting;

function d1(sqlite) {
  const bound = (sql, args = []) => ({
    bind: (...a) => bound(sql, a),
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    run: async () => sqlite.prepare(sql).run(...args),
  });
  return { prepare: (sql) => bound(sql) };
}

beforeEach(() => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  sent = [];
  waiting = [];
  env = {
    DB: d1(sqlite), INGEST_TOKEN: "secret", SIMULATED: "true",
    ALERT_FROM: "a@example.com", ALERT_TO: "b@example.com",
    EMAIL: { send: async (m) => sent.push(m) },
  };
});

const get = (path) => app.fetch(new Request("https://x.test" + path, { redirect: "manual" }), env, {});
async function post(body, token = "secret") {
  const res = await app.fetch(
    new Request("https://x.test/api/readings", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }),
    env,
    { waitUntil: (p) => waiting.push(p) }
  );
  await Promise.all(waiting);
  return res;
}
const reading = (n, status = "OK", device_id = "device_1") => ({ device_id, status, heart_rate: 70 + n, infusion_rate: 1.5, timestamp: `2026-12-26 10:00:${String(n).padStart(2, "0")}` });

test("every page renders with no readings", async () => {
  assert.match(await (await get("/")).text(), /No readings yet/);
  assert.match(await (await get("/faults")).text(), /No faults/);
  assert.equal((await get("/device/device_1")).status, 404);
});

test("devices in fault come first and are counted in the heading", async () => {
  await post(reading(1, "OK", "device_1"));
  await post(reading(2, "FAULT", "device_10"));
  await post(reading(3, "FAULT", "device_2"));
  const html = await (await get("/")).text();
  assert.match(html, /<h1>2 of 3 devices in fault<\/h1>/);
  assert.deepEqual([...html.matchAll(/rowheader"><a href="\/device\/(\w+)/g)].map((m) => m[1]), ["device_10", "device_2", "device_1"]);
  assert.match(html, /simulated readings, not a live feed/);
});

test("device page shades faults and escapes names", async () => {
  for (const [n, s] of [[1, "OK"], [2, "FAULT"], [3, "OK"]]) await post(reading(n, s));
  const html = await (await get("/device/device_1")).text();
  assert.match(html, /OK since 10:00:03\. 1 of its last 3 readings was a fault/);
  assert.match(html, /class="shade" d="M250 0H750V190H250z"/);
  await env.DB.prepare("INSERT INTO device_data (timestamp, heart_rate, device_id, status) VALUES ('2026-12-26 10:00:09', 1, '<b>x', 'OK')").run();
  assert.doesNotMatch(await (await get("/")).text(), /<b>x/);
});

test("fault log groups back-to-back faults, filters and pages", async () => {
  for (const [n, s] of [[1, "FAULT"], [2, "FAULT"], [3, "OK"], [4, "FAULT"]]) await post(reading(n, s));
  const html = await (await get("/faults")).text();
  assert.match(html, /<h1>2 faults, 1 still open<\/h1>/);
  assert.match(html, /71 to 72/);
  assert.match(await (await get("/faults?device=nope")).text(), /nope has no recorded faults/);
  assert.equal((await get("/faults?page=999")).status, 200);
});

test("old addresses redirect", async () => {
  const res = await get("/alerts");
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("Location"), "https://x.test/faults");
});

test("writing needs the token, and is off without one configured", async () => {
  assert.equal((await post(reading(1), "wrong")).status, 401);
  assert.equal((await post(reading(1), "")).status, 401);
  delete env.INGEST_TOKEN;
  assert.equal((await post(reading(1), "undefined")).status, 503);
  assert.equal((await (await get("/api/readings")).json()).count, 0);
});

test("bad readings are refused", async () => {
  for (const change of [{ device_id: "" }, { device_id: "<script>" }, { heart_rate: "70" }, { heart_rate: -1 }, { infusion_rate: "x" }, { status: "BROKEN" }, { timestamp: "yesterday" }, { timestamp: "2026-13-45 10:00:00" }])
    assert.equal((await post({ ...reading(1), ...change })).status, 400, JSON.stringify(change));
  assert.equal(parseReading({ ...reading(1), timestamp: "2026-12-26T12:00:00+02:00" }).reading.timestamp, "2026-12-26 10:00:00");
});

test("one email per new fault, not per reading", async () => {
  for (const [n, s] of [[1, "FAULT"], [2, "FAULT"], [3, "OK"], [5, "FAULT"], [4, "FAULT"]]) await post(reading(n, s));
  assert.deepEqual(sent.map((m) => m.subject), ["Fault on device_1", "Fault on device_1"]);
  assert.match(sent[1].text, /2026-12-26 10:00:05 UTC/);
});

test("a failed email does not lose the reading", async () => {
  env.EMAIL.send = async () => { throw new Error("down"); };
  assert.equal((await post(reading(1, "FAULT"))).status, 201);
  assert.equal((await (await get("/api/readings")).json()).count, 1);
});

test("runs and scale", () => {
  assert.deepEqual(runs([{ status: "OK" }, { status: "FAULT" }, { status: "FAULT" }]), [{ fault: false, from: 0, to: 0 }, { fault: true, from: 1, to: 2 }]);
  assert.deepEqual(scale([42, 137]).ticks, [60, 80, 100, 120]);
  assert.ok(scale([5, 5]).ticks.length >= 1);
});
