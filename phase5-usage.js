/* PHASE 5 — LLM usage dashboard. Reads data/usage.json (written by the update-usage
   workflow): { status, generated_ist, daily: [{ date, calls:{app:n}, tokens, latency_ms_sum, errors, models:{model:n} }] }.
   All text goes in via textContent; names come from a data file. */
(function () {
  var root = document.getElementById("usage");
  if (!root) return;

  var RAW = "https://raw.githubusercontent.com/Joyghoshin/JoyProfile/main/";
  var APPS = ["yatra-ai-next", "digital-twin", "skybot", "dalal-street-ai", "yatra-ai", "rootcause-ai", "pcmace-ai", "doubtmail-ai", "forgeflow-claude"];
  var NAMES = { "yatra-ai-next": "Yatra AI Next", "digital-twin": "Digital Twin", "skybot": "SkyBot", "dalal-street-ai": "Dalal Street AI",
    "yatra-ai": "Yatra AI", "rootcause-ai": "RootCause AI", "pcmace-ai": "PCMACE AI", "doubtmail-ai": "DoubtMail AI", "forgeflow-claude": "ForgeFlow Claude" };
  var OTHER = "other";
  function colorOf(app) { var i = APPS.indexOf(app); return i < 0 ? "var(--u-other)" : "var(--u" + (i + 1) + ")"; }
  function nameOf(app) { return NAMES[app] || (app === OTHER ? "Other" : app); }

  var state = { days: 30, data: null, hot: null };

  function getJSON(file) {
    var srcs = [RAW, ""], i = 0;
    function next() {
      if (i >= srcs.length) return Promise.reject(new Error("no data"));
      return fetch(srcs[i++] + file + "?t=" + Math.floor(Date.now() / 300000), { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(next);
    }
    return next();
  }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function svgEl(tag, attrs) { var e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }
  function full(n) { return Math.round(n).toLocaleString("en-IN"); }
  function compact(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
    return String(Math.round(n));
  }
  function sum(o) { var t = 0; for (var k in o) t += o[k]; return t; }
  function dayLabel(iso) { var d = new Date(iso + "T00:00:00"); return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); }
  function niceMax(v) {
    if (v <= 4) return 4;
    var p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 4 ? 4 : m <= 5 ? 5 : 10) * p;
  }

  function slice() {
    var all = (state.data && state.data.daily) || [];
    return all.slice(-state.days);
  }
  function callsOn(day) { return sum(day.calls || {}); }

  // ---------- KPI tiles ----------
  function renderTiles(rows) {
    var box = document.getElementById("usage-tiles"); box.textContent = "";
    var calls = 0, tokens = 0, lat = 0, errs = 0;
    rows.forEach(function (d) { calls += callsOn(d); tokens += d.tokens || 0; lat += d.latency_ms_sum || 0; errs += d.errors || 0; });
    var all = state.data.daily, last7 = all.slice(-7), prev7 = all.slice(-14, -7);
    var c7 = last7.reduce(function (a, d) { return a + callsOn(d); }, 0), p7 = prev7.reduce(function (a, d) { return a + callsOn(d); }, 0);
    var perDay = last7.length ? c7 / last7.length : 0;
    var delta = null;
    if (prev7.length === 7 && p7 > 0) delta = (c7 / p7 - 1) * 100;
    function tile(label, value, sub, up) {
      var t = el("div", "utile");
      t.appendChild(el("div", "utile__label", label)); t.appendChild(el("div", "utile__value", value));
      t.appendChild(el("div", "utile__delta" + (up ? " is-up" : ""), sub)); box.appendChild(t);
    }
    tile("LLM calls", full(calls), "last " + rows.length + " days");
    tile("Calls per day", full(perDay), delta == null ? "last 7 days" : (delta >= 0 ? "▲ +" : "▼ ") + delta.toFixed(0) + "% vs previous 7 days", delta != null && delta >= 0);
    tile("Tokens processed", compact(tokens), "prompt + completion");
    tile("Avg response time", calls ? (lat / calls >= 1000 ? (lat / calls / 1000).toFixed(1) + " s" : Math.round(lat / calls) + " ms") : "–", "per call");
    tile("Success rate", calls ? (100 - errs / calls * 100).toFixed(1) + "%" : "–", full(errs) + " failed calls");
  }

  // ---------- stacked column chart ----------
  var tip = null;
  function renderChart(rows) {
    var host = document.getElementById("usage-chart"); host.textContent = "";
    var W = Math.max(280, host.clientWidth || 640), H = 250, m = { l: 40, r: 6, t: 8, b: 26 };
    var iw = W - m.l - m.r, ih = H - m.t - m.b, n = rows.length;
    var present = APPS.filter(function (a) { return rows.some(function (d) { return (d.calls || {})[a] > 0; }); });
    var extra = {}; rows.forEach(function (d) { for (var a in (d.calls || {})) if (APPS.indexOf(a) < 0) extra[a] = 1; });
    var hasOther = Object.keys(extra).length > 0;
    var order = present.concat(hasOther ? [OTHER] : []);
    function val(d, a) { if (a !== OTHER) return (d.calls || {})[a] || 0; var t = 0; for (var k in extra) t += (d.calls || {})[k] || 0; return t; }

    var max = niceMax(Math.max.apply(null, rows.map(callsOn).concat([1])));
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "group", "aria-label": "Stacked columns: LLM calls per day by app" });
    for (var t = 0; t <= 4; t++) {
      var y = m.t + ih - ih * t / 4;
      svg.appendChild(svgEl("line", { x1: m.l, x2: W - m.r, y1: y, y2: y, class: t === 0 ? "axis" : "grid" }));
      var lab = svgEl("text", { x: m.l - 6, y: y + 4, "text-anchor": "end" }); lab.textContent = compact(max * t / 4); svg.appendChild(lab);
    }
    var band = iw / n, bw = Math.min(24, Math.max(3, band * 0.72));
    var step = Math.max(1, Math.ceil(n / Math.floor(iw / 52)));
    rows.forEach(function (d, i) {
      var cx = m.l + band * i + band / 2, x = cx - bw / 2;
      var g = svgEl("g", { class: "ucol", tabindex: "0", role: "img", "aria-label": dayLabel(d.date) + ": " + full(callsOn(d)) + " calls" });
      g.appendChild(svgEl("rect", { class: "hit", x: m.l + band * i, y: m.t, width: band, height: ih }));
      var yb = m.t + ih, topIdx = -1;
      order.forEach(function (a, k) { if (val(d, a) > 0) topIdx = k; });
      order.forEach(function (a, k) {
        var v = val(d, a); if (!v) return;
        var h = v / max * ih, top = yb - h, drawH = Math.max(1, h - (k === firstIdx(d) ? 0 : 2)), y0 = top;
        var color = colorOf(a);
        var r = Math.min(4, bw / 2, drawH);
        var path = k === topIdx
          ? "M" + x + "," + (y0 + drawH) + "L" + x + "," + (y0 + r) + "Q" + x + "," + y0 + " " + (x + r) + "," + y0 + "L" + (x + bw - r) + "," + y0 + "Q" + (x + bw) + "," + y0 + " " + (x + bw) + "," + (y0 + r) + "L" + (x + bw) + "," + (y0 + drawH) + "Z"
          : "M" + x + "," + y0 + "H" + (x + bw) + "V" + (y0 + drawH) + "H" + x + "Z";
        var seg = svgEl("path", { class: "seg", d: path, fill: color }); g.appendChild(seg);
        yb = top;
      });
      function firstIdx(dd) { for (var q = 0; q < order.length; q++) if (val(dd, order[q]) > 0) return q; return 0; }
      g.addEventListener("pointerenter", function () { showTip(host, d, order, val, cx, W); });
      g.addEventListener("pointermove", function () { showTip(host, d, order, val, cx, W); });
      g.addEventListener("pointerleave", hideTip);
      g.addEventListener("focus", function () { showTip(host, d, order, val, cx, W); });
      g.addEventListener("blur", hideTip);
      svg.appendChild(g);
      if (i % step === 0) {
        var xl = svgEl("text", { x: cx, y: H - 7, "text-anchor": "middle" }); xl.textContent = dayLabel(d.date); svg.appendChild(xl);
      }
    });
    host.appendChild(svg);
    tip = el("div", "utip"); tip.setAttribute("aria-hidden", "true"); host.appendChild(tip);

    // legend (always present): name + total calls in range, colour key mirrors the mark
    var lg = document.getElementById("usage-legend"); lg.textContent = "";
    order.forEach(function (a) {
      var tot = rows.reduce(function (s, d) { return s + val(d, a); }, 0);
      var li = el("li"); var sw = el("i"); sw.style.setProperty("--k", colorOf(a)); li.appendChild(sw);
      li.appendChild(el("span", null, nameOf(a) + " ")); li.appendChild(el("b", null, full(tot))); lg.appendChild(li);
    });
    renderTable(rows, order, val);
  }

  function showTip(host, d, order, val, cx, W) {
    if (!tip) return;
    tip.textContent = "";
    tip.appendChild(el("div", "utip__date", dayLabel(d.date)));
    tip.appendChild(el("div", "utip__total", full(callsOn(d)) + " calls"));
    order.forEach(function (a) {
      var v = val(d, a); if (!v) return;
      var row = el("div", "utip__row"); var k = el("i"); k.style.setProperty("--k", colorOf(a));
      row.appendChild(k); row.appendChild(el("span", null, nameOf(a))); row.appendChild(el("b", null, full(v))); tip.appendChild(row);
    });
    tip.classList.add("is-on");
    var tw = tip.offsetWidth, left = Math.min(Math.max(cx - tw / 2, 0), W - tw);
    tip.style.left = left + "px";
  }
  function hideTip() { if (tip) tip.classList.remove("is-on"); }

  function renderTable(rows, order, val) {
    var host = document.getElementById("usage-table"); host.textContent = "";
    var wrap = el("div", "utable-scroll"), tb = el("table", "utable");
    var cap = el("caption"); cap.className = "sr-only"; cap.style.cssText = "position:absolute;left:-9999px"; cap.textContent = "LLM calls per day by app"; tb.appendChild(cap);
    var hr = el("tr"); hr.appendChild(el("th", null, "Date"));
    order.forEach(function (a) { hr.appendChild(el("th", null, nameOf(a))); }); hr.appendChild(el("th", null, "Total")); tb.appendChild(hr);
    rows.slice().reverse().forEach(function (d) {
      var tr = el("tr"); tr.appendChild(el("td", null, dayLabel(d.date)));
      order.forEach(function (a) { tr.appendChild(el("td", null, full(val(d, a)))); });
      tr.appendChild(el("td", "tot", full(callsOn(d)))); tb.appendChild(tr);
    });
    wrap.appendChild(tb); host.appendChild(wrap);
  }

  // ---------- models ----------
  function renderModels(rows) {
    var host = document.getElementById("usage-models"); host.textContent = "";
    var agg = {};
    rows.forEach(function (d) { for (var m in (d.models || {})) agg[m] = (agg[m] || 0) + d.models[m]; });
    var list = Object.keys(agg).map(function (m) { return { m: m, n: agg[m] }; }).sort(function (a, b) { return b.n - a.n; });
    if (!list.length) { host.appendChild(el("div", "uempty", "No model data yet.")); return; }
    var top = list.slice(0, 6), rest = list.slice(6).reduce(function (s, x) { return s + x.n; }, 0);
    if (rest > 0) top.push({ m: "Other models", n: rest });
    var max = top[0].n, ul = el("ul", "umodels");
    top.forEach(function (x) {
      var li = el("li"), row = el("div", "umodel__top");
      var nm = el("span", null, x.m); nm.title = x.m; row.appendChild(nm); row.appendChild(el("b", null, full(x.n))); li.appendChild(row);
      var bar = el("div", "umodel__bar"); bar.style.width = Math.max(2, x.n / max * 100) + "%"; li.appendChild(bar); ul.appendChild(li);
    });
    host.appendChild(ul);
  }

  function render() {
    var d = state.data;
    var foot = document.getElementById("usage-foot");
    if (!d || d.status !== "live" || !(d.daily || []).length) {
      document.getElementById("usage-tiles").textContent = "";
      ["usage-chart", "usage-models"].forEach(function (id) { var h = document.getElementById(id); h.textContent = ""; h.appendChild(el("div", "uempty", "Waiting for the first usage update.")); });
      document.getElementById("usage-legend").textContent = ""; document.getElementById("usage-table").textContent = "";
      return;
    }
    var rows = slice();
    renderTiles(rows); renderChart(rows); renderModels(rows);
    foot.textContent = "Counts every LLM call logged by my apps, including my own testing, so read it as activity, not as audience. Updated " + (d.generated_ist || "") + " IST.";
  }

  var btns = root.querySelectorAll(".usage__range button");
  Array.prototype.forEach.call(btns, function (b) {
    b.addEventListener("click", function () {
      state.days = parseInt(b.getAttribute("data-days"), 10);
      Array.prototype.forEach.call(btns, function (x) { x.classList.toggle("is-on", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
      render();
    });
  });
  var rz; window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () { if (state.data) render(); }, 150); });

  root.classList.add("is-loading");
  getJSON("data/usage.json").then(function (d) { state.data = d; }).catch(function () { state.data = null; })
    .then(function () { root.classList.remove("is-loading"); render(); });
})();
