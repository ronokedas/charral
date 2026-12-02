from __future__ import annotations

from contextlib import asynccontextmanager
import hmac
import os
from typing import Any, Dict, Optional
from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from data_fetcher import (
    BRT_TZ,
    fetch_bcb_data,
    fetch_candles_for_timeframe,
    fetch_global_quotes_and_chart,
    get_brt_now,
    get_daily_calendar,
)
from quant_engine import (
    compute_extremos,
    compute_macro_diagnostic,
    compute_paridade,
    compute_sigma_bands,
    compute_technicals,
    compute_vtc,
    normalize_b3_points,
    round_half_tick,
)

VALID_TIMEFRAMES = ("M1", "M5", "M15", "H1", "H4", "D1")

STATE: Dict[str, Any] = {
    "quotes": [],
    "bcb": {},
    "sigmaDailyPct": 0.78,
    "activeTimeframe": "M1",
    "candlesByTf": {},
    "b3Bridge": {
        "wdoLast": None,
        "dolLast": None,
        "ajusteAnterior": None,
        "vwapB3": None,
        "frp0": None,
        "di1Rate": None,
        "domBids": [],
        "domAsks": [],
        "source": "Aguardando MT5 / RTD",
    },
    "paridadeInputs": {
        "fechamentoAnteriorDol": 5548.3,
        "variacaoDxy": 0.25,
        "taxaDi": 14.15,
        "contratoDiAtivo": "DI1F27",
        "dolarComercial": 5.5922,
        "diasVencimentoDi": 15,
        "diasUteisAno": 252,
        "delta": 24,
        "frp0Casado": 22.5,
        "diaRolagem": False,
    },
    "extremosInputs": {"maxAnterior": 5619.5, "minAnterior": 5543.5},
    "vtcInputs": {
        "ptaxVista10h": 5546.0,
        "frp0FiveMin": 22.5,
        "diAnual": 10.0,
        "deltaBaixaVol": 8.41,
        "deltaAltaVol": 8.50,
    },
    "testLockoutOverride": False,
}


def refresh_all_data(reason: str = "manual", tf: str = "M1") -> None:
    bcb = fetch_bcb_data()
    quotes, sigma_pct, candles = fetch_global_quotes_and_chart(tf)
    STATE["bcb"] = bcb
    STATE["quotes"] = quotes
    STATE["sigmaDailyPct"] = sigma_pct
    if STATE["b3Bridge"]["wdoLast"] is None or tf not in STATE["candlesByTf"]:
        STATE["candlesByTf"][tf] = candles
    if tf != "M1" and (STATE["b3Bridge"]["wdoLast"] is None or "M1" not in STATE["candlesByTf"]):
        spot = next((q["price"] for q in quotes if q["symbol"] == "USDBRL=X"), 5.5922)
        anchor = normalize_b3_points(float(spot)) + float(STATE["paridadeInputs"]["frp0Casado"])
        STATE["candlesByTf"]["M1"] = fetch_candles_for_timeframe(anchor, "M1")
    if reason == "boot":
        dxy_q = next((q for q in quotes if q["symbol"] == "DX-Y.NYB"), None)
        if dxy_q:
            STATE["paridadeInputs"]["variacaoDxy"] = dxy_q["changePct"]


scheduler = BackgroundScheduler(timezone=BRT_TZ)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    refresh_all_data("boot", "M1")
    for hour, minute in [(7, 45), (9, 0), (10, 0), (10, 30)]:
        scheduler.add_job(
            refresh_all_data,
            "cron",
            hour=hour,
            minute=minute,
            args=[f"routine-{hour:02d}:{minute:02d}", "M1"],
        )
    scheduler.start()
    yield
    scheduler.shutdown(wait=False)


app = FastAPI(title="WDO Quant Terminal", version="1.1.0", lifespan=lifespan)
app.mount("/static", StaticFiles(directory="static"), name="static")


class DomLevelIn(BaseModel):
    price: float = Field(ge=1000, le=15000)
    qty: int = Field(ge=0, le=500000)


class B3TickPayload(BaseModel):
    wdo_last: Optional[float] = Field(default=None, ge=1000, le=15000)
    dol_last: Optional[float] = Field(default=None, ge=1000, le=15000)
    ajuste_anterior: Optional[float] = Field(default=None, ge=1000, le=15000)
    vwap: Optional[float] = Field(default=None, ge=1000, le=15000)
    frp0: Optional[float] = Field(default=None, ge=-150, le=250)
    di1_rate: Optional[float] = Field(default=None, ge=0, le=50)
    dom_bids: Optional[list[DomLevelIn]] = None
    dom_asks: Optional[list[DomLevelIn]] = None
    book_symbol: Optional[str] = Field(default=None, max_length=16)
    simulate_trigger: Optional[str] = None
    source: str = Field(default="MT5 / RTD Bridge", max_length=48)


@app.get("/")
def serve_index():
    return FileResponse("static/index.html")


@app.get("/api/health")
def health():
    return {"status": "ok", "brt": get_brt_now().isoformat()}


@app.get("/api/terminal-state")
def get_terminal_state(refresh: int = 0, tf: str = "M1"):
    norm_tf = tf.upper() if tf.upper() in VALID_TIMEFRAMES else STATE["activeTimeframe"]
    STATE["activeTimeframe"] = norm_tf
    if refresh == 1:
        refresh_all_data("user", norm_tf)
    else:
        spot = next((q["price"] for q in STATE["quotes"] if q["symbol"] == "USDBRL=X"), 5.5922)
        anchor = normalize_b3_points(float(spot)) + float(STATE["paridadeInputs"]["frp0Casado"])
        if norm_tf not in STATE["candlesByTf"]:
            STATE["candlesByTf"][norm_tf] = fetch_candles_for_timeframe(anchor, norm_tf)
        if "M1" not in STATE["candlesByTf"]:
            STATE["candlesByTf"]["M1"] = fetch_candles_for_timeframe(anchor, "M1")

    candles = STATE["candlesByTf"].get(norm_tf, [])
    m1_candles = STATE["candlesByTf"].get("M1", candles)
    now_brt = get_brt_now()
    minutes_of_day = now_brt.hour * 60 + now_brt.minute
    calendar = get_daily_calendar()
    lockout_active = bool(STATE["testLockoutOverride"])
    lockout_reason = "Simulação ±15m ativa" if lockout_active else None

    for ev in calendar:
        if ev["impact"] == "ALTO" or ev["isLockoutTrigger"]:
            hh, mm = [int(x) for x in ev["timeBrt"].split(":")]
            if abs((hh * 60 + mm) - minutes_of_day) <= 15:
                lockout_active = True
                lockout_reason = f"Janela crítica (±15m) · {ev['title']} ({ev['timeBrt']} BRT)"
                break

    paridade = compute_paridade(STATE["paridadeInputs"], STATE["quotes"], STATE["bcb"])
    extremos = compute_extremos(STATE["extremosInputs"])
    vtc = compute_vtc(STATE["vtcInputs"])

    equilibrio = STATE["b3Bridge"]["ajusteAnterior"] or paridade["precoJustoParidade"]
    sigma = compute_sigma_bands(equilibrio, STATE["sigmaDailyPct"])
    technicals = compute_technicals(candles, sigma, extremos, vtc, lockout_active, STATE["b3Bridge"], m1_candles)
    last_close = STATE["b3Bridge"]["wdoLast"] or (candles[-1]["close"] if candles else equilibrio)
    diagnostic = compute_macro_diagnostic(STATE["quotes"], last_close, equilibrio)

    return {
        "brtClock": now_brt.strftime("%d/%m/%Y · %H:%M:%S BRT"),
        "timeframe": norm_tf,
        "quotes": STATE["quotes"],
        "bcb": STATE["bcb"],
        "b3Bridge": STATE["b3Bridge"],
        "paridadeInputs": STATE["paridadeInputs"],
        "extremosInputs": STATE["extremosInputs"],
        "vtcInputs": STATE["vtcInputs"],
        "paridade": paridade,
        "extremos": extremos,
        "vtc": vtc,
        "sigma": sigma,
        "candles": candles,
        "technicals": technicals,
        "diagnostic": diagnostic,
        "calendar": calendar,
        "lockout": {"active": lockout_active, "reason": lockout_reason},
    }


@app.post("/api/b3-tick")
def ingest_b3_tick(
    tick: B3TickPayload,
    x_bridge_token: Optional[str] = Header(default=None, alias="X-Bridge-Token"),
):
    expected_token = os.getenv("BRIDGE_TOKEN", "").strip()
    if expected_token:
        provided = (x_bridge_token or "").strip()
        if not hmac.compare_digest(provided, expected_token):
            raise HTTPException(status_code=401, detail="Token do Bridge B3 inválido ou ausente.")

    if tick.dom_bids is not None:
        STATE["b3Bridge"]["domBids"] = [{"price": round_half_tick(b.price), "qty": b.qty} for b in tick.dom_bids[:20]]
    if tick.dom_asks is not None:
        STATE["b3Bridge"]["domAsks"] = [{"price": round_half_tick(a.price), "qty": a.qty} for a in tick.dom_asks[:20]]
    if tick.wdo_last is not None:
        STATE["b3Bridge"]["wdoLast"] = round_half_tick(tick.wdo_last)
    if tick.dol_last is not None:
        STATE["b3Bridge"]["dolLast"] = round_half_tick(tick.dol_last)
    if tick.ajuste_anterior is not None:
        STATE["b3Bridge"]["ajusteAnterior"] = round_half_tick(tick.ajuste_anterior)
    if tick.vwap is not None:
        STATE["b3Bridge"]["vwapB3"] = round_half_tick(tick.vwap)
    if tick.frp0 is not None:
        STATE["b3Bridge"]["frp0"] = round_half_tick(tick.frp0)
        STATE["paridadeInputs"]["frp0Casado"] = round_half_tick(tick.frp0)
    if tick.di1_rate is not None:
        STATE["b3Bridge"]["di1Rate"] = tick.di1_rate
        STATE["paridadeInputs"]["taxaDi"] = tick.di1_rate

    active_tf = STATE["activeTimeframe"]
    active_candles = STATE["candlesByTf"].get(active_tf, [])
    m1_list = STATE["candlesByTf"].get("M1", [])
    tf_steps = {"M1": 60, "M5": 300, "M15": 900, "H1": 3600, "H4": 14400, "D1": 86400}

    def _apply_tick(bars: list, step_sec: int, max_bars: int, price_val: float) -> None:
        if not bars:
            return
        last_bar = bars[-1]
        now_sec = int(get_brt_now().timestamp())
        bucket = now_sec - (now_sec % step_sec)
        if bucket > int(last_bar["time"]):
            bars.append({
                "time": bucket,
                "open": last_bar["close"],
                "high": max(last_bar["close"], price_val),
                "low": min(last_bar["close"], price_val),
                "close": price_val,
                "volume": 1650,
            })
            if len(bars) > max_bars:
                bars.pop(0)
        else:
            last_bar["close"] = price_val
            last_bar["high"] = max(float(last_bar["high"]), price_val)
            last_bar["low"] = min(float(last_bar["low"]), price_val)
            last_bar["volume"] = int(last_bar["volume"]) + 350

    if tick.wdo_last is not None:
        rounded_wdo = round_half_tick(tick.wdo_last)
        _apply_tick(active_candles, tf_steps.get(active_tf, 60), 480 if active_tf == "M1" else 140, rounded_wdo)
        if active_tf != "M1":
            _apply_tick(m1_list, 60, 480, rounded_wdo)
    if tick.simulate_trigger in ("COMPRA", "VENDA") and len(active_candles) >= 25:
        paridade = compute_paridade(STATE["paridadeInputs"], STATE["quotes"], STATE["bcb"])
        eq = STATE["b3Bridge"]["ajusteAnterior"] or paridade["precoJustoParidade"]
        sigma = compute_sigma_bands(eq, STATE["sigmaDailyPct"])
        last = active_candles[-1]
        avg_v = sum(c["volume"] for c in active_candles[-20:]) / 20.0
        if tick.simulate_trigger == "COMPRA":
            target_c = round_half_tick(sigma["minimaProvavel10"] + 1.5)
            last["low"] = round_half_tick(sigma["minimaProvavel10"] - 1.5)
            last["open"] = round_half_tick(target_c - 1.0)
            last["close"] = target_c
            last["high"] = round_half_tick(target_c + 1.0)
            last["volume"] = int(avg_v * 2.1)
            STATE["b3Bridge"]["wdoLast"] = target_c
            STATE["b3Bridge"]["domBids"] = [{"price": target_c - 0.5, "qty": 680}, {"price": target_c - 1.0, "qty": 840}]
            STATE["b3Bridge"]["domAsks"] = [{"price": target_c + 0.5, "qty": 140}]
        else:
            target_c = round_half_tick(sigma["maximaProvavel10"] - 1.5)
            last["high"] = round_half_tick(sigma["maximaProvavel10"] + 1.5)
            last["open"] = round_half_tick(target_c + 1.0)
            last["close"] = target_c
            last["low"] = round_half_tick(target_c - 1.0)
            last["volume"] = int(avg_v * 2.1)
            STATE["b3Bridge"]["wdoLast"] = target_c
            STATE["b3Bridge"]["domAsks"] = [{"price": target_c + 0.5, "qty": 720}, {"price": target_c + 1.0, "qty": 910}]
            STATE["b3Bridge"]["domBids"] = [{"price": target_c - 0.5, "qty": 150}]

    source_label = tick.source
    if tick.book_symbol:
        source_label = f"{tick.source} ({tick.book_symbol})"
    STATE["b3Bridge"]["source"] = source_label
    return {"ok": True, "bridge": STATE["b3Bridge"]}


@app.post("/api/params")
def update_params(payload: Dict[str, Any]):
    if "paridadeInputs" in payload and isinstance(payload["paridadeInputs"], dict):
        STATE["paridadeInputs"].update(payload["paridadeInputs"])
    if "extremosInputs" in payload and isinstance(payload["extremosInputs"], dict):
        STATE["extremosInputs"].update(payload["extremosInputs"])
    if "vtcInputs" in payload and isinstance(payload["vtcInputs"], dict):
        STATE["vtcInputs"].update(payload["vtcInputs"])
    if "testLockoutOverride" in payload:
        STATE["testLockoutOverride"] = bool(payload["testLockoutOverride"])
    return get_terminal_state()
