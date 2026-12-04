/* PHASE 4 — Market Pulse. Reads data/market.json and data/news.json
   (written by .github/workflows/update-market.yml). All text is inserted
   with textContent, never innerHTML, because headlines come from the web. */
(function () {
  var root = document.getElementById("pulse");
  if (!root) return;

  var RAW = "https://raw.githubusercontent.com/Joyghoshin/JoyProfile/main/";
  var SOURCES = [RAW, ""]; // freshest copy first, the site's own copy as fallback

  function getJSON(file) {
    var i = 0;
    function next() {
      if (i >= SOURCES.length) return Promise.reject(new Error("no data"));
      var url = SOURCES[i++] + file + "?t=" + Math.floor(Date.now() / 300000);
      return fetch(url, { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .catch(next);
    }
    return next();
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function num(n, d) {
    return Number(n).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function signed(n, d) { return (n > 0 ? "+" : "") + num(n, d); }
  function cls(n) { return n >= 0 ? "is-up" : "is-down"; }
  function safeUrl(u) { return /^https:\/\//i.test(u || "") ? u : null; }

  function spark(points, up) {
    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 38");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    if (!points || points.length < 2) return svg;
    var min = Math.min.apply(null, points), max = Math.max.apply(null, points);
    var span = max - min || 1;
    var pts = points.map(function (p, i) {
      return (i / (points.length - 1) * 100).toFixed(1) + "," + (34 - (p - min) / span * 30).toFixed(1);
    }).join(" ");
    var line = document.createElementNS(NS, "polyline");
    line.setAttribute("points", pts);
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", up ? "#10b981" : "#ef4444");
    line.setAttribute("stroke-width", "1.8");
    line.setAttribute("vector-effect", "non-scaling-stroke");
    svg.appendChild(line);
    return svg;
  }

  function renderIndices(list) {
    var box = document.getElementById("pulse-indices");
    box.textContent = "";
    (list || []).slice(0, 2).forEach(function (ix) {
      var c = el("div", "pulse-card pulse-card--index pulse-index");
      c.appendChild(el("div", "pulse-index__name", ix.name));
      c.appendChild(el("div", "pulse-index__value", num(ix.value, 2)));
      c.appendChild(el("div", "pulse-index__chg " + cls(ix.change_pct),
        signed(ix.change, 2) + "  (" + signed(ix.change_pct, 2) + "%)"));
      c.appendChild(spark(ix.spark, ix.change_pct >= 0));
      box.appendChild(c);
    });
  }

  function renderList(id, rows) {
    var ul = document.getElementById(id);
    ul.textContent = "";
    if (!rows || !rows.length) { ul.appendChild(el("li", "pulse-empty", "No data yet.")); return; }
    rows.slice(0, 5).forEach(function (r) {
      var li = el("li");
      li.appendChild(el("span", "sym", r.symbol));
      li.appendChild(el("span", "px", "₹" + num(r.price, 2)));
      li.appendChild(el("span", "chg " + cls(r.change_pct), signed(r.change_pct, 2) + "%"));
      ul.appendChild(li);
    });
  }

  function renderStatus(m) {
    var dot = document.getElementById("pulse-dot");
    var txt = document.getElementById("pulse-status");
    dot.classList.toggle("is-open", !!m.market_open);
    txt.textContent = (m.market_open ? "Market open" : "Market closed") +
      (m.as_of_ist ? " · as of " + m.as_of_ist + " IST" : "");
  }

  function renderNews(n) {
    var track = document.getElementById("ticker-track");
    var items = (n && n.items || []).filter(function (i) { return i.title && safeUrl(i.url); }).slice(0, 14);
    track.textContent = "";
    track.classList.toggle("is-static", !items.length);
    if (!items.length) { track.appendChild(el("span", "ticker__item", "Headlines will appear after the next scheduled update.")); return; }
    function addAll(hidden) {
      items.forEach(function (i) {
        var a = el("a", "ticker__item");
        a.href = safeUrl(i.url); a.target = "_blank"; a.rel = "noopener noreferrer";
        if (hidden) { a.setAttribute("aria-hidden", "true"); a.tabIndex = -1; }
        a.appendChild(el("span", "t", i.title));
        if (i.source) a.appendChild(el("span", "src", i.source));
        track.appendChild(a);
      });
    }
    addAll(false); addAll(true); // second copy makes the loop seamless
    track.style.setProperty("--pj-ticker-dur", Math.max(40, items.length * 7) + "s");
    var upd = document.getElementById("pulse-news-updated");
    if (upd && n.updated_ist) upd.textContent = "Headlines updated " + n.updated_ist + " IST";
  }

  getJSON("data/market.json").then(function (m) {
    if (m.status !== "live") throw new Error("pending");
    renderStatus(m); renderIndices(m.indices);
    renderList("pulse-gainers", m.gainers); renderList("pulse-losers", m.losers);
  }).catch(function () {
    document.getElementById("pulse-status").textContent = "Waiting for the first scheduled update";
    document.getElementById("pulse-indices").textContent = "";
    ["pulse-gainers", "pulse-losers"].forEach(function (id) {
      var ul = document.getElementById(id); ul.textContent = "";
      ul.appendChild(el("li", "pulse-empty", "Updates automatically on market days."));
    });
  });

  getJSON("data/news.json").then(renderNews).catch(function () { renderNews(null); });
})();
