import { boardOrder, faultLog } from "./data.js";

const PAGE_SIZE = 50;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const link = (id) => `/device/${encodeURIComponent(id)}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const rate = (v) => (v == null ? "none" : Number(v).toFixed(2));
const span = (r, f) => (!r ? "none" : r[0] === r[1] ? f(r[0]) : `${f(r[0])} to ${f(r[1])}`);

const day = (t) => `${+t.slice(8, 10)} ${MONTHS[t.slice(5, 7) - 1]}`;
/** Time of day, with the date added when it differs from the newest reading's date. */
const clock = (t, newest) => esc((t.slice(0, 10) === newest.slice(0, 10) ? "" : day(t) + " ") + t.slice(11, 19));

export function layout({ title, active, body, newest, simulated, script }) {
  const tab = (href, label, key) => `<a href="${href}"${active === key ? ' aria-current="page"' : ""}>${label}</a>`;
  const when = newest ? `Latest reading ${day(newest)} ${esc(newest.slice(0, 4))}, ${esc(newest.slice(11, 19))} UTC.` : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | MedicMonitor</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700&amp;display=swap">
<link rel="stylesheet" href="/static/css/styles.css?v=2">
</head>
<body>
<header class="top"><a class="brand" href="/">MedicMonitor</a><nav aria-label="Main">${tab("/", "Devices", "devices")}${tab("/faults", "Fault log", "faults")}</nav></header>
${body}
<footer>${simulated ? "These are simulated readings, not a live feed. " : ""}${when}</footer>
${script ? '<script src="/static/js/chart.js" defer></script>' : ""}
</body>
</html>`;
}

const band = (alarm, title, lead) =>
  `<section class="band${alarm ? " alarm" : ""}"><h1>${title}</h1><p class="lead">${lead}</p></section>`;

function tape(d) {
  let bad = "", good = "";
  for (const r of d.runs) {
    const w = 3 * (r.to - r.from + 1) - 1;
    if (r.fault) bad += `M${3 * r.from} 0h${w}v26h-${w}z`;
    else good += `M${3 * r.from} 22h${w}v4h-${w}z`;
  }
  const n = d.readings.length;
  return `<svg role="img" aria-label="${d.faults} of the last ${plural(n, "reading")} were faults" viewBox="0 0 ${3 * n - 1} 26" preserveAspectRatio="none"><path class="bad" d="${bad}"/><path class="good" d="${good}"/></svg>`;
}

export function devicesPage(devices) {
  if (!devices.length)
    return { title: "Devices", active: "devices", body: band(false, "No readings yet", "Devices appear here once they send their first reading.") };
  const list = boardOrder(devices);
  const newest = devices.map((d) => d.latest.timestamp).sort().pop();
  const bad = list.filter((d) => d.inFault);
  const top = bad[0];
  const lead = top
    ? `<a href="${link(top.id)}">${esc(top.id)}</a> has been in fault longest, since ${top.sinceIsCut ? "before " : ""}${clock(top.since, newest)}.`
    : "No device is in fault right now.";
  const title = bad.length ? `${bad.length} of ${plural(list.length, "device")} in fault` : list.length === 1 ? "1 device, OK" : `All ${list.length} devices OK`;
  const rows = list
    .map(
      (d) => `<tr role="row"><th scope="row" role="rowheader"><a href="${link(d.id)}">${esc(d.id)}</a></th>
<td role="cell" class="state">${d.inFault ? `<span class="tag">Fault</span><span class="since">since ${d.sinceIsCut ? "before " : ""}${clock(d.since, newest)}</span>` : "OK"}</td>
<td role="cell" class="num"><span class="big">${d.latest.heart_rate}</span> <span class="unit">bpm</span></td>
<td role="cell" class="num"><span class="big">${rate(d.latest.infusion_rate)}</span> <span class="unit">mL/hr</span></td>
<td role="cell" class="tape">${tape(d)}</td>
<td role="cell" class="num count">${d.faults}<span class="unit"> of ${plural(d.readings.length, "reading")} were faults</span></td></tr>`
    )
    .join("\n");
  const body = `${band(bad.length > 0, title, lead)}
<main><table class="board" role="table" aria-label="Devices"><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Device</th><th scope="col" role="columnheader">State</th><th scope="col" role="columnheader" class="num">Heart rate, bpm</th><th scope="col" role="columnheader" class="num">Infusion, mL/hr</th><th scope="col" role="columnheader" class="tape">Last 100 readings, oldest to newest</th><th scope="col" role="columnheader" class="num">Faults in 100</th></tr></thead>
<tbody role="rowgroup">
${rows}
</tbody></table>
<p class="note">Tall red bars are fault readings. Low grey bars are OK.</p></main>`;
  return { title: "Devices", active: "devices", body, newest };
}

const seconds = (t) => Date.parse(t.slice(0, 19).replace(" ", "T") + "Z") / 1000;
const fix = (n) => Math.floor(n * 10 + 0.5) / 10;

/** Round axis limits with at most six labelled ticks. */
export function scale(values) {
  let lo = Math.min(...values), hi = Math.max(...values);
  if (lo === hi) { lo -= 1; hi += 1; }
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => (hi - lo) / s <= 5) ?? 10000;
  const first = Math.ceil(lo / step - 1e-9), last = Math.floor(hi / step + 1e-9);
  const pad = (hi - lo) * 0.08;
  const ticks = [];
  for (let k = first; k <= last; k++) ticks.push(+(k * step).toFixed(1));
  return { lo: lo - pad, hi: hi + pad, ticks };
}

function chart(d, xs, edges, { key, title, unit, format }) {
  const H = 190;
  const known = d.readings.map((r) => r[key]).filter((v) => v != null);
  if (!known.length) return `<section class="chart"><h2>${title}</h2><p>This device has not sent any ${title.toLowerCase()} readings.</p></section>`;
  const s = scale(known);
  const y = (v) => fix(((s.hi - v) / (s.hi - s.lo)) * H);
  let path = "", pen = false;
  d.readings.forEach((r, i) => {
    if (r[key] == null) return void (pen = false);
    path += `${pen ? "L" : "M"}${xs[i]} ${y(r[key])}`;
    pen = true;
  });
  const shade = d.runs.filter((r) => r.fault).map((r) => `M${edges[r.from]} 0H${edges[r.to + 1]}V${H}H${edges[r.from]}z`).join("");
  return `<section class="chart"><div class="chart-head"><h2>${title}</h2><span data-readout>Latest <b>${d.latest[key] == null ? "none" : format(d.latest[key])}</b> ${unit}</span></div>
<div class="plot" tabindex="0" role="group" aria-label="${title} chart. Use the left and right arrow keys to read values." data-key="${key}" data-unit="${unit}"><svg aria-hidden="true" viewBox="0 0 1000 ${H}" preserveAspectRatio="none"><path class="shade" d="${shade}"/><path class="grid" d="${s.ticks.map((t) => `M0 ${y(t)}H1000`).join("")}"/><path class="trace" d="${path}"/></svg>${s.ticks.map((t) => `<span class="tick" aria-hidden="true" style="top:${y(t)}px">${t}</span>`).join("")}</div></section>`;
}

export function devicePage(d, ids) {
  const newest = d.latest.timestamp, n = d.readings.length;
  const times = d.readings.map((r) => seconds(r.timestamp));
  const t0 = times[0], total = times[n - 1] - t0;
  const xs = times.map((t, i) => fix(total ? ((t - t0) / total) * 1000 : n > 1 ? (i / (n - 1)) * 1000 : 500));
  const edges = [0, ...xs.slice(1).map((x, i) => fix((x + xs[i]) / 2)), 1000];
  const at = (f) => {
    const t = new Date((t0 + total * f) * 1000).toISOString().replace("T", " ");
    return `<span>${clock(t, newest)}</span>`;
  };
  const lead = `${d.inFault ? `In fault since ${d.sinceIsCut ? "before " : ""}${clock(d.since, newest)}.` : `OK since ${clock(d.since, newest)}.`} ${d.faults} of its last ${plural(n, "reading")} ${d.faults === 1 ? "was a fault" : "were faults"}. <a href="/faults?device=${encodeURIComponent(d.id)}">See its faults</a>`;
  const points = d.readings.map((r, i) => ({ x: xs[i], t: clock(r.timestamp, newest), heart_rate: r.heart_rate, infusion_rate: r.infusion_rate == null ? null : rate(r.infusion_rate), f: r.status === "FAULT" ? 1 : 0 }));
  const rows = [...d.readings].reverse().map((r) => `<tr role="row"><th scope="row" role="rowheader">${clock(r.timestamp, newest)}</th><td role="cell">${r.status === "FAULT" ? '<span class="tag">Fault</span>' : "OK"}</td><td role="cell" class="num">${r.heart_rate} <span class="unit">bpm</span></td><td role="cell" class="num">${rate(r.infusion_rate)} <span class="unit">mL/hr</span></td></tr>`).join("\n");
  const body = `<nav class="picker" aria-label="Choose a device">${ids.map((id) => `<a href="${link(id)}"${id === d.id ? ' aria-current="page"' : ""}>${esc(id)}</a>`).join("")}</nav>
${band(d.inFault, esc(d.id), lead)}
<main>${chart(d, xs, edges, { key: "heart_rate", title: "Heart rate", unit: "bpm", format: String })}
${chart(d, xs, edges, { key: "infusion_rate", title: "Infusion rate", unit: "mL/hr", format: rate })}
<div class="axis">${[0, 1 / 3, 2 / 3, 1].map(at).join("")}</div>
<p class="note">Shaded periods are fault readings.</p>
<details><summary>Show these readings as a table</summary><table class="readings" role="table" aria-label="Readings"><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Time</th><th scope="col" role="columnheader">State</th><th scope="col" role="columnheader" class="num">Heart rate, bpm</th><th scope="col" role="columnheader" class="num">Infusion, mL/hr</th></tr></thead><tbody role="rowgroup">
${rows}
</tbody></table></details>
<script type="application/json" id="readings-data">${JSON.stringify(points).replace(/</g, "\\u003c")}</script></main>`;
  return { title: d.id, active: "devices", body, newest, script: true };
}

export function faultsPage(devices, { device = "", page = 1 } = {}) {
  const ids = devices.map((d) => d.id).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const newest = devices.map((d) => d.latest.timestamp).sort().pop();
  const log = faultLog(device ? devices.filter((d) => d.id === device) : devices);
  const open = log.filter((f) => f.open).length;
  const last = Math.max(1, Math.ceil(log.length / PAGE_SIZE));
  page = Math.min(Math.max(1, page), last);
  const shown = log.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const rows = shown
    .map(
      (f) => `<tr role="row"><th scope="row" role="rowheader"><a href="${link(f.id)}">${esc(f.id)}</a></th>
<td role="cell">${f.open ? '<span class="tag">Still in fault</span>' : `<span class="unit">Last fault reading </span>${clock(f.end, newest)}`}</td>
<td role="cell"><span class="unit">Started </span>${clock(f.start, newest)}</td>
<td role="cell" class="num">${f.count}<span class="unit"> ${f.count === 1 ? "reading" : "readings"}</span></td>
<td role="cell" class="num">${span(f.heart, String)} <span class="unit">bpm</span></td>
<td role="cell" class="num">${span(f.infusion, rate)} <span class="unit">mL/hr</span></td></tr>`
    )
    .join("\n");
  const url = (p) => `/faults?${device ? `device=${encodeURIComponent(device)}&amp;` : ""}page=${p}`;
  const nav = last > 1 ? `<nav class="pages" aria-label="Pages">${page > 1 ? `<a href="${url(page - 1)}">Newer faults</a>` : ""}${page < last ? `<a href="${url(page + 1)}">Older faults</a>` : ""}</nav>` : "";
  const table = log.length
    ? `<table class="log" role="table" aria-label="Faults"><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Device</th><th scope="col" role="columnheader">Last fault reading</th><th scope="col" role="columnheader">Started</th><th scope="col" role="columnheader" class="num">Readings</th><th scope="col" role="columnheader" class="num">Heart rate, bpm</th><th scope="col" role="columnheader" class="num">Infusion, mL/hr</th></tr></thead><tbody role="rowgroup">
${rows}
</tbody></table>
<p class="note">Showing ${(page - 1) * PAGE_SIZE + 1} to ${(page - 1) * PAGE_SIZE + shown.length} of ${log.length}, from each device's last 1,000 readings.</p>${nav}`
    : `<p class="lead">${device ? `${esc(device)} has no recorded faults.` : "No faults have been recorded."}</p>`;
  const body = `<main><h1>${log.length ? `${plural(log.length, "fault")}, ${open} still open` : "No faults"}</h1>
<p class="lead">Back-to-back fault readings from one device count as one fault. Open faults come first, then the most recent.</p>
<form class="filter" action="/faults"><label for="device">Device</label><select id="device" name="device"><option value="">All devices</option>${ids.map((id) => `<option${id === device ? " selected" : ""}>${esc(id)}</option>`).join("")}</select><button>Show</button></form>
${table}</main>`;
  return { title: "Fault log", active: "faults", body, newest };
}

export function notFoundPage() {
  return { title: "Page not found", active: "", body: `<main><h1>Page not found</h1><p class="lead"><a href="/">See all devices</a></p></main>` };
}
