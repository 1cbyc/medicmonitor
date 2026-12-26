/** Emails the on-call address about a new fault. Does nothing until email is set up. */
export async function alertByEmail(env, r) {
  if (!env.EMAIL || !env.ALERT_FROM || !env.ALERT_TO) return false;
  const site = env.SITE_URL || "https://medicmonitor.nsisong.com";
  try {
    await env.EMAIL.send({
      from: env.ALERT_FROM,
      to: env.ALERT_TO,
      subject: `Fault on ${r.device_id}`,
      text: [
        `${r.device_id} reported a fault at ${r.timestamp} UTC.`,
        "",
        `Heart rate: ${r.heart_rate} bpm`,
        `Infusion rate: ${r.infusion_rate == null ? "none" : `${r.infusion_rate} mL/hr`}`,
        "",
        `${site}/device/${encodeURIComponent(r.device_id)}`,
      ].join("\n"),
    });
    return true;
  } catch (e) {
    console.error("Fault email failed", r.device_id, e.code || "", e.message);
    return false;
  }
}
