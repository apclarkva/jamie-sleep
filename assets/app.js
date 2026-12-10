// Jamie's sleep tracker: reads sleep_log.csv and draws everything as plain SVG.
(function () {
  "use strict";

  const BRIEF_MIN = 10; // a waking logged without an end time counts as 10 minutes
  const DAY = 1440;
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const NS = "http://www.w3.org/2000/svg";

  // ---------- parsing ----------

  function parseCSV(text) {
    const rows = [];
    let row = [], field = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') q = false;
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); field = "";
        if (row.some((f) => f.trim() !== "")) rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field);
    if (row.some((f) => f.trim() !== "")) rows.push(row);
    const head = rows.shift().map((h) => h.trim().toLowerCase());
    return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()])));
  }

  // Accepts "07:30", "19:05", "7:30am", "730am", "1245pm", "1ish", "~9:35".
  // kind adjusts times typed without am/pm: "nap" and "bed" lean afternoon/evening.
  function parseTime(raw, kind) {
    if (!raw) return null;
    let s = raw.toLowerCase().replace(/ish|~|approx\.?|about/g, "").replace(/\s+/g, "");
    const ap = /(a|p)\.?m?\.?$/.exec(s);
    if (ap) s = s.slice(0, ap.index);
    let h, m;
    if (s.includes(":")) { [h, m] = s.split(":").map(Number); }
    else if (/^\d{1,2}$/.test(s)) { h = +s; m = 0; }
    else if (/^\d{3,4}$/.test(s)) { h = +s.slice(0, -2); m = +s.slice(-2); }
    else return null;
    if (isNaN(h) || isNaN(m) || h > 24 || m > 59) return null;
    if (ap) {
      if (ap[1] === "p" && h < 12) h += 12;
      if (ap[1] === "a" && h === 12) h = 0;
    } else if (h <= 12) {
      if (kind === "nap" && h < 8) h += 12;
      if (kind === "bed" && h >= 6 && h < 12) h += 12;
      if (kind === "bed" && h === 12) h = 0;
    }
    return (h % 24) * 60 + m;
  }

  function parseRange(raw, kind) {
    if (!raw) return null;
    const [a, b] = raw.split(/\s*[-–]\s*/);
    const s = parseTime(a, kind), e = parseTime(b, kind);
    return s == null || e == null ? null : { s, e: e < s ? e + DAY : e };
  }

  function parseWakings(raw) {
    if (!raw || /^(none|no|0|-)$/i.test(raw)) return [];
    return raw.split(";").map((p) => p.trim()).filter(Boolean).map((p) => {
      const brief = /brief/i.test(p);
      const clean = p.replace(/brief|,/gi, "").trim();
      if (/[-–]/.test(clean)) {
        const [a, b] = clean.split(/\s*[-–]\s*/);
        const s = parseTime(a), e = parseTime(b);
        if (s != null && e != null) return { s, e: e < s ? e + DAY : e, ranged: true, raw: p };
      }
      const t = parseTime(clean);
      return t == null ? null : { s: t, e: t + BRIEF_MIN, ranged: false, brief, raw: p };
    }).filter(Boolean);
  }

  function parseDate(raw) {
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(raw);
    if (m) {
      let y = m[3] ? +m[3] : new Date().getFullYear();
      if (y < 100) y += 2000;
      return new Date(y, +m[1] - 1, +m[2]);
    }
    return null;
  }

  // ---------- model ----------
  // Every event is placed on one absolute minute scale: minute 0 = midnight of the first logged day.

  function buildDays(records) {
    const recs = records.map((r) => ({ r, date: parseDate(r.date) })).filter((x) => x.date);
    recs.sort((a, b) => a.date - b.date);
    if (!recs.length) return [];
    const t0 = recs[0].date;
    const days = recs.map(({ r, date }) => {
      const base = Math.round((date - t0) / 864e5) * DAY;
      const rest = /rest|no nap/i.test(r.nap_start || "");
      const wake = parseTime(r.wake);
      const ns = rest ? null : parseTime(r.nap_start, "nap");
      const ne = rest ? null : parseTime(r.nap_end, "nap");
      const naps = [];
      if (ns != null && ne != null) naps.push({ s: base + ns, e: base + (ne < ns ? ne + DAY : ne), main: true });
      (r.extra_nap || "").split(";").forEach((p) => {
        const x = parseRange(p.trim(), "nap-am");
        if (x) naps.push({ s: base + x.s, e: base + x.e, main: false });
      });
      const bedRaw = parseTime(r.bedtime, "bed");
      // A bedtime before noon belongs to the same evening, just after midnight.
      const bed = bedRaw == null ? null : base + bedRaw + (bedRaw < 720 ? DAY : 0);
      const wakings = parseWakings(r.night_wakings).map((w) => {
        const off = w.s < 720 ? DAY : 0;
        return { ...w, s: base + w.s + off, e: base + w.e + off };
      });
      return {
        date, base, r, rest,
        wake: wake == null ? null : base + wake,
        naps, bed, wakings,
        wakingsLogged: (r.night_wakings || "") !== "",
      };
    });
    days.forEach((d) => {
      const next = days.find((x) => x.base === d.base + DAY);
      d.nextWake = next && next.wake != null ? next.wake : null;
      d.napMin = d.naps.reduce((a, n) => a + (n.e - n.s), 0);
      if (d.bed != null && d.nextWake != null && d.nextWake > d.bed) {
        const awake = d.wakings.reduce((a, w) => a + Math.max(0, Math.min(w.e, d.nextWake) - Math.max(w.s, d.bed)), 0);
        d.awakeMin = awake;
        d.nightMin = d.nextWake - d.bed - awake;
      } else {
        d.nightMin = null;
        d.awakeMin = d.wakings.reduce((a, w) => a + (w.e - w.s), 0);
      }
      d.napLogged = d.rest || d.naps.some((n) => n.main);
      d.totalMin = d.nightMin == null ? null : d.nightMin + d.napMin;
    });
    return days;
  }

  // ---------- formatting ----------

  const clock = (min) => {
    let m = ((Math.round(min) % DAY) + DAY) % DAY;
    const h = Math.floor(m / 60), mm = m % 60;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(mm).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
  };
  const tickLabel = (min) => {
    const h = Math.floor((((min % DAY) + DAY) % DAY) / 60);
    if (h === 0) return "12am";
    if (h === 12) return "noon";
    return `${h % 12}${h < 12 ? "am" : "pm"}`;
  };
  const dur = (min) => {
    if (min == null) return "–";
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
  };
  const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
  const dayLabel = (d) => `${DOW[d.getDay()]} ${md(d)}`;
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---------- svg helpers ----------

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function text(parent, x, y, str, attrs) {
    const t = el("text", { x, y, ...attrs }, parent);
    t.textContent = str;
    return t;
  }
  function svgFor(container, h) {
    container.innerHTML = "";
    const w = Math.max(300, container.clientWidth);
    const svg = el("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h }, container);
    return { svg, w };
  }
  // Pill with rounded ends; very short spans stay visible at 4px.
  function pill(g, x1, x2, y, h, cls, fill) {
    const w = Math.max(4, x2 - x1);
    return el("rect", { x: x1, y, width: w, height: h, rx: Math.min(4, w / 2), class: cls, fill }, g);
  }

  // ---------- tooltip ----------

  const tip = document.getElementById("tip");
  function bindTip(node, html) {
    const show = (e) => {
      tip.innerHTML = html;
      tip.hidden = false;
      const pt = e.touches ? e.touches[0] : e;
      const r = tip.getBoundingClientRect();
      let x = pt.clientX + 14, y = pt.clientY + 14;
      if (x + r.width > innerWidth - 8) x = pt.clientX - r.width - 14;
      if (y + r.height > innerHeight - 8) y = pt.clientY - r.height - 14;
      tip.style.left = Math.max(8, x) + "px";
      tip.style.top = Math.max(8, y) + "px";
    };
    node.addEventListener("mousemove", show);
    node.addEventListener("touchstart", show, { passive: true });
    node.addEventListener("mouseleave", () => (tip.hidden = true));
  }
  document.addEventListener("touchstart", (e) => { if (!e.target.closest("svg")) tip.hidden = true; }, { passive: true });

  const key = (v) => `<span class="k" style="background:var(--${v})"></span>`;

  // ---------- charts ----------

  function drawTimeline(days) {
    const box = document.getElementById("timeline");
    const rows = days.filter((d) => d.napLogged || d.bed != null);
    const narrow = box.clientWidth < 520;
    const L = narrow ? 58 : 72, R = 8, T = 22, rowH = 30, barH = 16;
    const H = T + rows.length * rowH + 4;
    const { svg, w } = svgFor(box, H);
    const plotW = w - L - R;
    const x = (m) => L + (m / DAY) * plotW; // m = minutes since noon
    const step = narrow ? 360 : 180;
    for (let m = 0; m <= DAY; m += step) {
      el("line", { x1: x(m), x2: x(m), y1: T - 6, y2: H, class: "grid" }, svg);
      text(svg, x(m), 12, tickLabel(720 + m), { "text-anchor": m === 0 ? "start" : m === DAY ? "end" : "middle" });
    }
    rows.forEach((d, i) => {
      const y = T + i * rowH;
      const g = el("g", { class: "row" }, svg);
      const start = d.base + 720, end = start + DAY;
      const clip = (s, e) => [Math.max(s, start), Math.min(e, end)];
      text(g, 0, y + rowH / 2 + 4, dayLabel(d.date), { class: "row-label" });
      const by = y + (rowH - barH) / 2;
      const parts = [];
      d.naps.forEach((n) => {
        const [s, e] = clip(n.s, n.e);
        if (e > s) parts.push({ s, e, kind: "nap", tip: `<b>${n.main ? "Nap" : "Extra nap"}</b><br>${key("nap")}${clock(n.s)} – ${clock(n.e)} · ${dur(n.e - n.s)}` });
      });
      // morning naps logged on the next day appear on this row's morning side
      const next = days.find((x) => x.base === d.base + DAY);
      if (next) next.naps.forEach((n) => {
        const [s, e] = clip(n.s, n.e);
        if (e > s) parts.push({ s, e, kind: "nap", tip: `<b>${dayLabel(next.date)} morning nap</b><br>${key("nap")}${clock(n.s)} – ${clock(n.e)} · ${dur(n.e - n.s)}` });
      });
      if (d.bed != null) {
        const nightEnd = d.nextWake != null ? d.nextWake : null;
        const wk = d.wakings.slice().sort((a, b) => a.s - b.s);
        if (nightEnd != null) {
          let cur = d.bed;
          wk.forEach((wv) => {
            if (wv.s > cur) parts.push({ s: cur, e: wv.s, kind: "night" });
            cur = Math.max(cur, wv.e);
          });
          if (nightEnd > cur) parts.push({ s: cur, e: nightEnd, kind: "night" });
        }
        const nightTip = `<b>${dayLabel(d.date)} night</b><br>${key("night")}Asleep ${clock(d.bed)}` +
          (nightEnd != null ? `, up ${clock(nightEnd)}<br>Night sleep ${dur(d.nightMin)}` : "<br>Morning wake not logged yet") +
          (wk.length ? `<br>Awake at night: ${wk.map((v) => (v.ranged ? `${clock(v.s)}–${clock(v.e)}` : `${clock(v.s)} (brief)`)).join(", ")}` : "<br>No night wakings");
        parts.forEach((p) => { if (p.kind === "night") p.tip = nightTip; });
        wk.forEach((wv) => parts.push({
          s: wv.s, e: wv.e, kind: "awake",
          tip: `<b>Awake during the night</b><br>${key("awake")}${wv.ranged ? `${clock(wv.s)} – ${clock(wv.e)} · ${dur(wv.e - wv.s)}` : `${clock(wv.s)}, brief (counted as ${BRIEF_MIN}m)`}`,
        }));
        if (nightEnd == null) parts.push({ s: d.bed, e: d.bed + 4, kind: "night", tip: nightTip });
      }
      if (d.rest && !parts.some((p) => p.kind === "nap")) {
        const t = text(g, x(90), by + barH - 3, "rest day", { "font-size": 11 });
        t.setAttribute("font-style", "italic");
      }
      parts.forEach((p) => {
        const x1 = x(p.s - start), x2 = x(p.e - start);
        // 1px surface gap on each side of every segment, so touching parts read apart
        const r = pill(g, x1 + 1, x2 - 1, by, barH, "", `var(--${p.kind})`);
        if (p.tip) {
          const hit = el("rect", { x: Math.min(x1, x2 - 12), y, width: Math.max(12, x2 - x1), height: rowH, class: "hit" }, g);
          bindTip(hit, p.tip);
          hit.addEventListener("mouseenter", () => r.setAttribute("opacity", "0.8"));
          hit.addEventListener("mouseleave", () => r.removeAttribute("opacity"));
        }
      });
    });
  }

  // Single-series clock-time line chart. values: [{date, min, tip}]; later times plot higher.
  function drawClockLine(id, days, pick, color, refMin) {
    const box = document.getElementById(id);
    const pts = days.map((d) => ({ d, v: pick(d) })).filter((p) => p.v != null);
    const L = 52, R = 14, T = 12, B = 26, H = 210;
    const { svg, w } = svgFor(box, H);
    if (!pts.length) { text(svg, L, 40, "No data yet"); return; }
    let lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v));
    lo = Math.floor((lo - 15) / 60) * 60; hi = Math.ceil((hi + 15) / 60) * 60;
    if (hi - lo < 120) hi = lo + 120;
    const allDays = days.filter((d) => d.date);
    const n = allDays.length;
    const x = (i) => L + (n === 1 ? (w - L - R) / 2 : (i / (n - 1)) * (w - L - R));
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const tickStep = hi - lo > 300 ? 120 : 60;
    for (let v = lo; v <= hi; v += tickStep) {
      el("line", { x1: L, x2: w - R, y1: y(v), y2: y(v), class: "grid" }, svg);
      text(svg, L - 8, y(v) + 4, tickLabel(v), { "text-anchor": "end" });
    }
    if (refMin != null && refMin > lo && refMin < hi && (refMin - lo) % tickStep !== 0) {
      el("line", { x1: L, x2: w - R, y1: y(refMin), y2: y(refMin), class: "axis" }, svg);
    }
    const every = Math.ceil(n / Math.max(2, Math.floor((w - L - R) / 46)));
    allDays.forEach((d, i) => {
      if (showTick(i, n, every)) text(svg, x(i), H - 8, md(d.date), { "text-anchor": "middle" });
    });
    el("line", { x1: L, x2: w - R, y1: H - B, y2: H - B, class: "axis" }, svg);
    const idx = (d) => allDays.indexOf(d);
    let path = "";
    pts.forEach((p, i) => {
      const gap = i > 0 && idx(p.d) - idx(pts[i - 1].d) > 1;
      path += `${i === 0 || gap ? "M" : "L"}${x(idx(p.d))},${y(p.v)}`;
    });
    el("path", { d: path, fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    pts.forEach((p) => {
      const cx = x(idx(p.d)), cy = y(p.v);
      const dot = el("circle", { cx, cy, r: 4.5, fill: color, stroke: "var(--surface-1)", "stroke-width": 2 }, svg);
      const hit = el("circle", { cx, cy, r: 14, class: "hit" }, svg);
      bindTip(hit, `<b>${dayLabel(p.d.date)}</b><br>${clock(p.v)}`);
      hit.addEventListener("mouseenter", () => dot.setAttribute("r", 6));
      hit.addEventListener("mouseleave", () => dot.setAttribute("r", 4.5));
    });
  }

  function drawTotals(days) {
    const box = document.getElementById("totals");
    const rows = days.filter((d) => d.totalMin != null);
    const L = 34, R = 8, T = 10, B = 26, H = 220;
    const { svg, w } = svgFor(box, H);
    if (!rows.length) { text(svg, L, 40, "Needs a bedtime and the next morning's wake time"); return; }
    const maxH = Math.max(12, Math.ceil(Math.max(...rows.map((d) => d.totalMin)) / 60 / 2) * 2);
    const y = (min) => T + (1 - min / 60 / maxH) * (H - T - B);
    for (let h = 0; h <= maxH; h += 2) {
      el("line", { x1: L, x2: w - R, y1: y(h * 60), y2: y(h * 60), class: h === 0 ? "axis" : "grid" }, svg);
      text(svg, L - 8, y(h * 60) + 4, String(h), { "text-anchor": "end" });
    }
    const band = (w - L - R) / rows.length;
    const bw = Math.min(24, band * 0.6);
    const every = Math.ceil(rows.length / Math.max(2, Math.floor((w - L - R) / 46)));
    rows.forEach((d, i) => {
      const cx = L + band * (i + 0.5), x0 = cx - bw / 2;
      const yNight = y(d.nightMin);
      // night from the baseline (square), nap on top with a 2px surface gap and a rounded cap
      el("rect", { x: x0, y: yNight, width: bw, height: y(0) - yNight, fill: "var(--night)" }, svg);
      if (d.napMin > 0) {
        const top = y(d.totalMin), h = yNight - 2 - top;
        if (h > 0) el("path", { d: roundTop(x0, top, bw, h, 4), fill: "var(--nap)" }, svg);
      } else {
        el("path", { d: roundTop(x0, yNight, bw, Math.min(6, y(0) - yNight), 4), fill: "var(--night)" }, svg);
      }
      if (showTick(i, rows.length, every)) text(svg, cx, H - 8, md(d.date), { "text-anchor": "middle" });
      const hit = el("rect", { x: cx - band / 2, y: T, width: band, height: H - T - B, class: "hit" }, svg);
      bindTip(hit, `<b>${dayLabel(d.date)}</b><br>${key("night")}Night ${dur(d.nightMin)}` +
        (d.awakeMin ? ` <span class="muted">(${dur(d.awakeMin)} awake)</span>` : "") +
        `<br>${key("nap")}Nap ${d.napMin ? dur(d.napMin) : d.rest ? "rest day" : "–"}<br><b>Total ${dur(d.totalMin)}</b>`);
    });
  }
  // Every `every`-th label, plus the last one only when it won't crowd its neighbor.
  function showTick(i, n, every) {
    const last = n - 1, anchor = Math.floor(last / every) * every;
    const roomy = last - anchor === 0 || last - anchor > every / 2;
    if (i === last) return true;
    if (i === anchor && !roomy) return false; // too close to the last label: drop it
    return i % every === 0;
  }
  function roundTop(x, y, w, h, r) {
    r = Math.min(r, w / 2, h);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }

  // ---------- tiles & table ----------

  function tiles(days) {
    const recent = days.slice(-7);
    const stat = (set) => {
      const wakes = set.filter((d) => d.wake != null).map((d) => d.wake - d.base);
      const beds = set.filter((d) => d.bed != null).map((d) => d.bed - d.base);
      const nights = set.filter((d) => d.nightMin != null);
      const totals = set.filter((d) => d.totalMin != null).map((d) => d.totalMin);
      const napDays = set.filter((d) => d.napLogged);
      const wakeLogged = set.filter((d) => d.wakingsLogged && d.bed != null);
      return {
        wake: avg(wakes), bed: avg(beds),
        night: avg(nights.map((d) => d.nightMin)), total: avg(totals),
        naps: napDays.filter((d) => !d.rest && d.napMin > 0).length, napOf: napDays.length,
        napLen: avg(napDays.filter((d) => d.naps.some((n) => n.main)).map((d) => d.naps.find((n) => n.main)).map((n) => n.e - n.s)),
        woke: wakeLogged.filter((d) => d.wakings.length).length, wokeOf: wakeLogged.length,
      };
    };
    const a = stat(days), r = stat(recent);
    const same = days.length <= 7;
    const tag = same ? "" : " (last 7 days)";
    const items = [
      ["Average wake time", a.wake == null ? "–" : clock(a.wake), same ? `${days.filter((d) => d.wake != null).length} mornings` : `${r.wake == null ? "–" : clock(r.wake)}${tag}`],
      ["Average bedtime", a.bed == null ? "–" : clock(a.bed), same ? `${days.filter((d) => d.bed != null).length} evenings` : `${r.bed == null ? "–" : clock(r.bed)}${tag}`],
      ["Average total sleep", dur(a.total), `Night alone ${dur(a.night)}`],
      ["Naps", `${a.naps} of ${a.napOf} days`, a.napLen == null ? "" : `Average nap ${dur(a.napLen)}`],
      ["Nights with a waking", `${a.woke} of ${a.wokeOf}`, same ? "" : `${r.woke} of ${r.wokeOf}${tag}`],
    ];
    document.getElementById("tiles").innerHTML = items.map(([l, v, m]) =>
      `<div class="tile"><div class="label">${l}</div><div class="value">${v}</div><div class="more">${m}</div></div>`).join("");
  }

  function table(days) {
    const head = ["Date", "Wake", "Nap", "Bedtime", "Night wakings", "Night sleep", "Total", "Notes"];
    const body = days.slice().reverse().map((d) => {
      const nap = d.rest ? "rest" : d.naps.filter((n) => n.main).map((n) => `${clock(n.s)}–${clock(n.e)}`).join("") || "–";
      const extra = d.naps.filter((n) => !n.main).map((n) => `+ ${clock(n.s)}–${clock(n.e)}`).join(" ");
      const wk = !d.wakingsLogged ? "–" : d.wakings.length
        ? d.wakings.map((v) => (v.ranged ? `${clock(v.s)}–${clock(v.e)}` : `${clock(v.s)} brief`)).join(", ") : "none";
      return `<tr><td>${dayLabel(d.date)}</td><td>${d.wake == null ? "–" : clock(d.wake)}</td>` +
        `<td>${nap}${extra ? `<br><span class="muted">${extra}</span>` : ""}</td>` +
        `<td>${d.bed == null ? "–" : clock(d.bed)}</td><td>${wk}</td><td>${dur(d.nightMin)}</td><td>${dur(d.totalMin)}</td>` +
        `<td class="notes">${esc(d.r.notes || "")}</td></tr>`;
    });
    document.getElementById("log").innerHTML =
      `<thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${body.join("")}</tbody>`;
  }

  function editLink() {
    const m = /^([^.]+)\.github\.io$/.exec(location.hostname);
    if (!m) return;
    const repo = location.pathname.split("/").filter(Boolean)[0] || `${m[1]}.github.io`;
    document.getElementById("edit-hint").innerHTML =
      `The data comes from <a href="sleep_log.csv">sleep_log.csv</a>. ` +
      `<a href="https://github.com/${m[1]}/${repo}/edit/main/sleep_log.csv">Add a day on GitHub</a>.`;
  }

  // ---------- go ----------

  let DAYS = [];
  function render() {
    drawTimeline(DAYS);
    drawClockLine("bedtime", DAYS, (d) => (d.bed == null ? null : d.bed - d.base), "var(--night)", DAY);
    drawClockLine("waketime", DAYS, (d) => (d.wake == null ? null : d.wake - d.base), "var(--awake)");
    drawTotals(DAYS);
  }

  fetch("sleep_log.csv", { cache: "no-store" })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); })
    .then((txt) => {
      DAYS = buildDays(parseCSV(txt));
      if (!DAYS.length) throw new Error("no rows");
      const first = DAYS[0].date, last = DAYS[DAYS.length - 1].date;
      document.getElementById("range").textContent =
        `${dayLabel(first)} to ${dayLabel(last)}, ${last.getFullYear()} · ${DAYS.length} days logged`;
      tiles(DAYS);
      table(DAYS);
      editLink();
      render();
      let t;
      addEventListener("resize", () => { clearTimeout(t); t = setTimeout(render, 120); });
    })
    .catch((e) => {
      document.getElementById("range").innerHTML =
        `<span class="error">Couldn't load sleep_log.csv (${esc(e.message)}).</span> ` +
        (location.protocol === "file:" ? "Open this page through a web server, not as a file (see README)." : "");
    });
})();
