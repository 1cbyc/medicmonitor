// Crosshair for the device charts. Both charts share one reading at a time.
(() => {
  const data = document.getElementById("readings-data");
  if (!data) return;
  const points = JSON.parse(data.textContent);
  const plots = [...document.querySelectorAll(".plot")];
  const cursors = plots.map((plot) => {
    const line = document.createElement("div");
    line.className = "cursor";
    line.hidden = true;
    plot.append(line);
    return line;
  });
  const outputs = plots.map((plot) => plot.closest(".chart").querySelector("[data-readout]"));
  const resting = outputs.map((o) => o.innerHTML);
  let at = points.length - 1;

  function show(i) {
    at = Math.max(0, Math.min(points.length - 1, i));
    const p = points[at];
    plots.forEach((plot, n) => {
      cursors[n].hidden = false;
      cursors[n].style.left = p.x / 10 + "%";
      const value = document.createElement("b");
      value.textContent = p[plot.dataset.key] ?? "none";
      outputs[n].replaceChildren(`${p.t} `, value, ` ${plot.dataset.unit}${p.f ? ", fault" : ""}`);
    });
  }
  function rest() {
    cursors.forEach((c) => (c.hidden = true));
    outputs.forEach((o, n) => (o.innerHTML = resting[n]));
  }
  plots.forEach((plot) => {
    plot.addEventListener("pointermove", (e) => {
      const box = plot.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width) * 1000;
      let best = 0;
      points.forEach((p, i) => { if (Math.abs(p.x - x) < Math.abs(points[best].x - x)) best = i; });
      show(best);
    });
    plot.addEventListener("pointerleave", rest);
    plot.addEventListener("focus", () => show(at));
    plot.addEventListener("blur", rest);
    plot.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (step) { e.preventDefault(); show(at + step); }
    });
  });
})();
