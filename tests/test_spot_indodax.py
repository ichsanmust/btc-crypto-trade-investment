import asyncio

import httpx

from bti.spot.indodax import CANDLES_TTL, RETRY_AFTER, TICKER_TTL, Indodax


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def make(handler, clock=None):
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return Indodax(http=http, clock=clock or Clock())


SUMMARIES = {"tickers": {"btc_idr": {"last": "1500000000"}, "usdt_idr": {"last": "16000"}}}


def row(t, o=100, h=110, l=90, c=105, v=1):
    return {"Time": t, "Open": o, "High": h, "Low": l, "Close": c, "Volume": v}


async def test_ticker_parse():
    ix = make(lambda req: httpx.Response(200, json=SUMMARIES))
    assert await ix.ticker() == (1500000000.0, 16000.0)


async def test_ticker_cache_ttl():
    calls = []
    clock = Clock()

    def handler(req):
        calls.append(req.url.path)
        return httpx.Response(200, json=SUMMARIES)

    ix = make(handler, clock)
    await ix.ticker()
    clock.t += TICKER_TTL - 1
    await ix.ticker()
    assert len(calls) == 1
    clock.t += 2
    await ix.ticker()
    assert len(calls) == 2


async def test_ticker_failure_returns_cached_or_none():
    clock = Clock()
    state = {"ok": False}

    def handler(req):
        return httpx.Response(200, json=SUMMARIES) if state["ok"] else httpx.Response(500)

    ix = make(handler, clock)
    assert await ix.ticker() == (None, None) and ix.last_ok is None
    state["ok"] = True
    assert await ix.ticker() == (None, None)                # just failed: not asked again yet
    clock.t += RETRY_AFTER
    assert await ix.ticker() == (1500000000.0, 16000.0)
    state["ok"] = False
    clock.t += 100
    assert await ix.ticker() == (1500000000.0, 16000.0)
    assert await ix.ticker(max_age=100) == (1500000000.0, 16000.0)
    assert await ix.ticker(max_age=99) == (None, None)      # too old for an alert


async def test_candles_parse_sort_dedupe_drop_bad():
    data = [
        row(300), row(100), row(200, v=-5),
        {"time": 200, "open": 1, "high": 2, "low": 1, "close": 2, "volume": 3},  # dup, lowercase
        row(400, o=0), row(500, c="x"), row(0), "junk", row(600, v=None),
    ]
    ix = make(lambda req: httpx.Response(200, json=data))
    out = await ix.candles()
    assert [c["time"] for c in out] == [100, 200, 300, 600]
    assert out[1] == {"time": 200, "open": 1.0, "high": 2.0, "low": 1.0, "close": 2.0, "volume": 3.0}
    assert out[3]["volume"] == 0.0


async def test_candles_volume_clamped():
    ix = make(lambda req: httpx.Response(200, json=[row(100, v=-5)]))
    assert (await ix.candles())[0]["volume"] == 0.0


async def test_candles_params_and_tf_fallback():
    seen = []

    def handler(req):
        seen.append(dict(req.url.params))
        return httpx.Response(200, json=[row(100)])

    ix = make(handler)
    await ix.candles("15")
    await ix.candles("bogus")
    await ix.candles("1D", days=10)
    p15, pbad, p10 = seen
    assert p15["symbol"] == "BTCIDR" and p15["tf"] == "15"
    assert abs((int(p15["to"]) - int(p15["from"])) - 14 * 86400) <= 2
    assert pbad["tf"] == "1D" and abs((int(pbad["to"]) - int(pbad["from"])) - 730 * 86400) <= 2
    assert abs((int(p10["to"]) - int(p10["from"])) - 10 * 86400) <= 2


async def test_candles_cache():
    calls = []
    clock = Clock()

    def handler(req):
        calls.append(1)
        return httpx.Response(200, json=[row(100)])

    ix = make(handler, clock)
    await ix.candles()
    clock.t += CANDLES_TTL - 1
    await ix.candles()
    assert len(calls) == 1
    clock.t += 2
    await ix.candles()
    assert len(calls) == 2


async def test_usdt_direct():
    def handler(req):
        assert req.url.params["symbol"] == "BTCUSDT"
        return httpx.Response(200, json=[row(100, 60000, 61000, 59000, 60500)])

    out = await make(handler).candles(quote="USDT")
    assert out[0]["close"] == 60500.0


async def test_usdt_derived_from_idr():
    def handler(req):
        if req.url.path == "/api/summaries":
            return httpx.Response(200, json=SUMMARIES)
        if req.url.params["symbol"] == "BTCUSDT":
            return httpx.Response(200, json=[])
        return httpx.Response(200, json=[row(100, 1600000, 3200000, 800000, 1600000, 7)])

    out = await make(handler).candles(quote="USDT")
    assert out == [{"time": 100, "open": 100.0, "high": 200.0, "low": 50.0, "close": 100.0, "volume": 7.0}]


async def test_usdt_derived_without_rate_is_empty():
    def handler(req):
        if req.url.path == "/api/summaries":
            return httpx.Response(500)
        if req.url.params["symbol"] == "BTCUSDT":
            return httpx.Response(200, json=[])
        return httpx.Response(200, json=[row(100)])

    assert await make(handler).candles(quote="USDT") == []


async def test_candles_failure_returns_empty_then_stale_cache():
    clock = Clock()
    state = {"ok": True}

    def handler(req):
        return httpx.Response(200, json=[row(100)]) if state["ok"] else httpx.Response(500)

    ix = make(handler, clock)
    assert len(await ix.candles()) == 1
    state["ok"] = False
    clock.t += 100
    assert len(await ix.candles()) == 1
    assert await ix.candles("15") == []


async def test_parallel_calls_share_one_request_and_a_failure_rests():
    calls, clock, state = [], Clock(), {"ok": True}

    async def handler(req):
        calls.append(req.url.path)
        await asyncio.sleep(0.01)
        return httpx.Response(200, json=SUMMARIES) if state["ok"] else httpx.Response(500)

    ix = make(handler, clock)
    assert await asyncio.gather(*(ix.ticker() for _ in range(4))) == [(1500000000.0, 16000.0)] * 4
    assert len(calls) == 1
    state["ok"] = False
    clock.t += 60
    await asyncio.gather(*(ix.ticker() for _ in range(4)))
    assert len(calls) == 2


async def test_prices_keep_the_time_they_were_fetched():
    clock, state = Clock(), {"ok": True}
    ix = make(lambda req: httpx.Response(200, json=SUMMARIES) if state["ok"] else httpx.Response(500), clock)
    first = await ix.prices()
    state["ok"] = False
    clock.t += 5 * 3600
    assert first.at and (await ix.prices()) == first and ix.last_ok == first.at     # an old price keeps its old time


async def test_tail_is_short():
    seen = []

    def handler(req):
        seen.append(int(req.url.params["to"]) - int(req.url.params["from"]))
        return httpx.Response(200, json=[row(100 * k) for k in range(1, 9)])
    assert [c["time"] for c in await make(handler).tail("60", "IDR")] == [600, 700, 800]
    assert seen[0] <= 86400 + 2
