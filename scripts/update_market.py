#!/usr/bin/env python3
"""Writes data/market.json (indices, top gainers/losers) and data/news.json (headlines).
Run by .github/workflows/update-market.yml. Needs: pip install yfinance. No API keys.
If a fetch fails, the previous good file is left untouched."""
import json
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, time as dtime
from email.utils import parsedate_to_datetime
from pathlib import Path
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
DATA = Path(__file__).resolve().parent.parent / "data"

INDICES = [("^NSEI", "Nifty 50"), ("^BSESN", "Sensex")]
# Large-cap basket for the movers lists. Edit freely; symbols that fail are skipped.
BASKET = [
    "RELIANCE", "TCS", "HDFCBANK", "ICICIBANK", "INFY", "BHARTIARTL", "SBIN", "ITC", "LT",
    "HINDUNILVR", "KOTAKBANK", "AXISBANK", "BAJFINANCE", "MARUTI", "SUNPHARMA", "TITAN",
    "ASIANPAINT", "ULTRACEMCO", "NTPC", "POWERGRID", "ONGC", "COALINDIA", "TATASTEEL",
    "JSWSTEEL", "M&M", "WIPRO", "HCLTECH", "TECHM", "ADANIENT", "ADANIPORTS", "NESTLEIND",
    "BAJAJFINSV", "HINDALCO", "GRASIM", "CIPLA", "DRREDDY", "EICHERMOT", "BPCL", "TMPV",
    "APOLLOHOSP", "BRITANNIA", "SBILIFE", "HDFCLIFE", "TATACONSUM", "HEROMOTOCO", "BEL", "TRENT",
]
NEWS_QUERIES = ["Sensex Nifty stock market", "India economy politics", "artificial intelligence India"]
NEWS_MAX = 14


def ist_now():
    return datetime.now(IST)


def market_open(now):
    return now.weekday() < 5 and dtime(9, 15) <= now.time() <= dtime(15, 30)


def pct_change(last, prev):
    return (last / prev - 1.0) * 100.0 if prev else 0.0


def pick_movers(rows, n=5):
    """rows: [{symbol, price, change_pct}] -> (top n gainers, top n losers)."""
    ranked = sorted(rows, key=lambda r: r["change_pct"], reverse=True)
    gainers = [r for r in ranked if r["change_pct"] > 0][:n]
    losers = [r for r in reversed(ranked) if r["change_pct"] < 0][:n]
    return gainers, losers


def fetch_indices():
    import yfinance as yf
    out = []
    for sym, name in INDICES:
        daily = yf.Ticker(sym).history(period="10d", interval="1d")["Close"].dropna()
        if len(daily) < 2:
            continue
        last, prev = float(daily.iloc[-1]), float(daily.iloc[-2])
        spark = []
        try:
            intra = yf.Ticker(sym).history(period="5d", interval="15m")["Close"].dropna()
            if len(intra):
                day = intra.index[-1].date()
                spark = [round(float(v), 2) for v in intra[[d.date() == day for d in intra.index]]]
        except Exception as exc:  # sparkline is optional
            print("sparkline skipped for", sym, exc, file=sys.stderr)
        out.append({"name": name, "symbol": sym, "value": round(last, 2),
                    "change": round(last - prev, 2), "change_pct": round(pct_change(last, prev), 2),
                    "spark": spark[-60:]})
    return out


def fetch_movers():
    import yfinance as yf
    tickers = [s + ".NS" for s in BASKET]
    df = yf.download(tickers, period="10d", interval="1d", group_by="ticker",
                     auto_adjust=False, progress=False, threads=True)
    rows = []
    for s, t in zip(BASKET, tickers):
        try:
            close = df[t]["Close"].dropna()
        except Exception:
            continue
        if len(close) < 2:
            continue
        last, prev = float(close.iloc[-1]), float(close.iloc[-2])
        rows.append({"symbol": s, "price": round(last, 2), "change_pct": round(pct_change(last, prev), 2)})
    return rows


def parse_rss(xml_text, limit=8):
    items = []
    root = ET.fromstring(xml_text)
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        src_el = it.find("source")
        source = (src_el.text or "").strip() if src_el is not None else ""
        if source and title.endswith(" - " + source):
            title = title[: -len(source) - 3].strip()
        try:
            when = parsedate_to_datetime(it.findtext("pubDate") or "")
        except Exception:
            when = None
        if title and link.startswith("https://"):
            items.append({"title": title, "source": source, "url": link,
                          "published": when.isoformat() if when else ""})
        if len(items) >= limit:
            break
    return items


def fetch_news():
    seen, merged = set(), []
    for q in NEWS_QUERIES:
        url = "https://news.google.com/rss/search?" + urllib.parse.urlencode(
            {"q": q + " when:1d", "hl": "en-IN", "gl": "IN", "ceid": "IN:en"})
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (JoyProfile market-pulse)"})
            with urllib.request.urlopen(req, timeout=25) as r:
                items = parse_rss(r.read().decode("utf-8", "replace"))
        except Exception as exc:
            print("news query failed:", q, exc, file=sys.stderr)
            continue
        for i in items:
            key = i["title"].casefold()
            if key not in seen:
                seen.add(key)
                merged.append(i)
    merged.sort(key=lambda i: i["published"], reverse=True)
    return merged[:NEWS_MAX]


def write_json(name, obj):
    DATA.mkdir(exist_ok=True)
    tmp = DATA / (name + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(DATA / name)


def main():
    now = ist_now()
    stamp = now.strftime("%d %b %Y, %H:%M")
    ok = True
    try:
        indices, rows = fetch_indices(), fetch_movers()
        if not indices or len(rows) < 10:
            raise RuntimeError(f"incomplete market data: {len(indices)} indices, {len(rows)} stocks")
        gainers, losers = pick_movers(rows)
        write_json("market.json", {"status": "live", "as_of_ist": stamp, "market_open": market_open(now),
                                   "indices": indices, "gainers": gainers, "losers": losers})
        print("market.json written")
    except Exception as exc:
        ok = False
        print("market update failed, keeping previous file:", exc, file=sys.stderr)
    news = fetch_news()
    if news:
        write_json("news.json", {"updated_ist": stamp, "items": news})
        print("news.json written:", len(news), "items")
    else:
        ok = False
        print("no news fetched, keeping previous file", file=sys.stderr)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
