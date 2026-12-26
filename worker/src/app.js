import { listDevices, loadDevice, loadRecent, parseReading, saveReading, summarise } from "./data.js";
import { devicePage, devicesPage, faultsPage, layout, notFoundPage } from "./pages.js";
import { alertByEmail } from "./alerts.js";

const LOG_WINDOW = 1000;
const MAX_BODY = 4096;
const HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

// Old addresses from before the redesign.
const MOVED = { "/alerts": "/faults", "/status": "/", "/historical": "/", "/dashboard": "/" };

const send = (body, type, status = 200, extra = {}) =>
  new Response(body, { status, headers: { "Content-Type": `${type}; charset=utf-8`, ...HEADERS, ...extra } });
const json = (data, status = 200, extra) => send(JSON.stringify(data), "application/json", status, extra);

async function sameSecret(given, expected) {
  const digest = async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0;
}

async function receive(request, env, ctx) {
  if (!env.INGEST_TOKEN) return json({ error: "Sending readings is switched off." }, 503);
  const given = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (!(await sameSecret(given, env.INGEST_TOKEN))) return json({ error: "Wrong or missing token." }, 401, { "WWW-Authenticate": "Bearer" });
  let body;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ error: "Reading is too large." }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ error: "Send a JSON object." }, 400);
  }
  const { reading, error } = parseReading(body);
  if (error) return json({ error }, 400);
  const { newFault } = await saveReading(env.DB, reading);
  if (newFault) ctx.waitUntil(alertByEmail(env, reading));
  return json({ ok: true, reading }, 201);
}

export function createApp({ css, chartJs }) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      const path = url.pathname;

      if (path === "/api/readings" && request.method === "POST") return receive(request, env, ctx);
      if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Method not allowed." }, 405, { Allow: "GET, HEAD" });

      const page = (p, status) => send(layout({ simulated: env.SIMULATED === "true", ...p }), "text/html", status);

      if (path === "/static/css/styles.css") return send(css, "text/css", 200, { "Cache-Control": "public, max-age=300" });
      if (path === "/static/js/chart.js") return send(chartJs, "text/javascript", 200, { "Cache-Control": "public, max-age=300" });
      if (path === "/health") return json({ status: "ok" });
      if (MOVED[path]) return Response.redirect(new URL(MOVED[path], url), 301);

      if (path === "/") return page(devicesPage(summarise(await loadRecent(env.DB))));

      if (path === "/faults") {
        const devices = summarise(await loadRecent(env.DB, LOG_WINDOW));
        return page(faultsPage(devices, { device: url.searchParams.get("device") || "", page: parseInt(url.searchParams.get("page"), 10) || 1 }));
      }

      if (path.startsWith("/device/")) {
        let id;
        try { id = decodeURIComponent(path.slice(8)); } catch { return page(notFoundPage(), 404); }
        const [rows, ids] = await Promise.all([loadDevice(env.DB, id), listDevices(env.DB)]);
        return rows.length ? page(devicePage(summarise(rows)[0], ids)) : page(notFoundPage(), 404);
      }

      if (path === "/api/readings") {
        const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit"), 10) || 200, 1), 1000);
        const id = url.searchParams.get("device_id");
        const fields = "SELECT id, timestamp, device_id, heart_rate, infusion_rate, status FROM device_data";
        const order = "ORDER BY timestamp DESC, id DESC LIMIT ?";
        const query = id ? env.DB.prepare(`${fields} WHERE device_id = ? ${order}`).bind(id, limit) : env.DB.prepare(`${fields} ${order}`).bind(limit);
        const { results } = await query.all();
        return json({ count: results.length, readings: results });
      }

      return page(notFoundPage(), 404);
    },
  };
}
