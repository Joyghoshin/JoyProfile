import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
import update_market as u
from datetime import datetime

RSS = """<rss><channel>
<item><title>Sensex jumps 400 pts - Mint</title><link>https://news.google.com/a</link><source url="x">Mint</source><pubDate>Fri, 04 Dec 2026 05:00:00 GMT</pubDate></item>
<item><title>Bad link item - X</title><link>http://insecure.example/a</link><source>X</source></item>
<item><title>RBI holds rates - Reuters</title><link>https://news.google.com/b</link><source>Reuters</source><pubDate>Fri, 04 Dec 2026 06:00:00 GMT</pubDate></item>
</channel></rss>"""

def test_rss_strips_source_and_rejects_http():
    items = u.parse_rss(RSS)
    assert [i["title"] for i in items] == ["Sensex jumps 400 pts", "RBI holds rates"]
    assert items[0]["source"] == "Mint"

def test_movers():
    rows = [{"symbol": s, "price": 1, "change_pct": p} for s, p in
            [("A", 3.0), ("B", -2.5), ("C", 0.0), ("D", 1.2), ("E", -0.4), ("F", 5.1), ("G", -6.0)]]
    g, l = u.pick_movers(rows, 2)
    assert [r["symbol"] for r in g] == ["F", "A"] and [r["symbol"] for r in l] == ["G", "B"]

def test_market_hours():
    IST = u.IST
    assert u.market_open(datetime(2026, 12, 4, 11, 0, tzinfo=IST))       # Friday
    assert not u.market_open(datetime(2026, 12, 4, 16, 0, tzinfo=IST))
    assert not u.market_open(datetime(2026, 12, 5, 11, 0, tzinfo=IST))   # Saturday

def test_pct():
    assert round(u.pct_change(105, 100), 2) == 5.0 and u.pct_change(1, 0) == 0.0
