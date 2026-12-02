from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Dict, List, Tuple
import math
import pytz
import requests
import yfinance as yf
import numpy as np

BRT_TZ = pytz.timezone("America/Sao_Paulo")

SYMBOL_SPECS: List[Dict[str, Any]] = [
    {"symbol": "MXN=X", "label": "USD/MXN", "category": "EMERGENTE", "priority": True, "fallback": 20.184, "prev": 20.095, "rule": "DIRECT"},
    {"symbol": "^STOXX50E", "label": "Euro Stoxx 50", "category": "EUROPA", "priority": True, "fallback": 4842.5, "prev": 4868.0, "rule": "INVERSE"},
    {"symbol": "^GDAXI", "label": "DAX Alemanha", "category": "EUROPA", "priority": True, "fallback": 19412.0, "prev": 19495.0, "rule": "INVERSE"},
    {"symbol": "USDBRL=X", "label": "USD/BRL Spot", "category": "CAMBIO", "priority": False, "fallback": 5.5922, "prev": 5.5760, "rule": "DIRECT"},
    {"symbol": "DX-Y.NYB", "label": "DXY (Índice Dólar)", "category": "CAMBIO", "priority": False, "fallback": 106.42, "prev": 106.15, "rule": "DIRECT"},
    {"symbol": "EURUSD=X", "label": "EUR/USD", "category": "CAMBIO", "priority": False, "fallback": 1.0538, "prev": 1.0569, "rule": "INVERSE"},
    {"symbol": "JPY=X", "label": "USD/JPY", "category": "CAMBIO", "priority": False, "fallback": 151.84, "prev": 151.22, "rule": "DIRECT"},
    {"symbol": "^TNX", "label": "Treasury 10Y", "category": "JUROS", "priority": False, "fallback": 4.385, "prev": 4.332, "rule": "DIRECT"},
    {"symbol": "^FVX", "label": "Treasury 5Y", "category": "JUROS", "priority": False, "fallback": 4.210, "prev": 4.175, "rule": "DIRECT"},
    {"symbol": "^VIX", "label": "VIX (Medo)", "category": "INDICES", "priority": False, "fallback": 15.84, "prev": 15.22, "rule": "DIRECT"},
    {"symbol": "ES=F", "label": "S&P 500 Fut", "category": "INDICES", "priority": False, "fallback": 6012.25, "prev": 6024.5, "rule": "INVERSE"},
    {"symbol": "NQ=F", "label": "Nasdaq Fut", "category": "INDICES", "priority": False, "fallback": 20945.5, "prev": 21008.0, "rule": "INVERSE"},
    {"symbol": "EWZ", "label": "ETF Brasil (EWZ)", "category": "INDICES", "priority": False, "fallback": 27.64, "prev": 27.88, "rule": "INVERSE"},
    {"symbol": "GC=F", "label": "Ouro (Comex)", "category": "COMMODITIES", "priority": False, "fallback": 2648.4, "prev": 2639.1, "rule": "NEUTRAL"},
    {"symbol": "BZ=F", "label": "Petróleo Brent", "category": "COMMODITIES", "priority": False, "fallback": 73.12, "prev": 72.85, "rule": "INVERSE"},
    {"symbol": "ZS=F", "label": "Soja (CBOT)", "category": "COMMODITIES", "priority": False, "fallback": 998.5, "prev": 992.25, "rule": "INVERSE"},
]


def get_brt_now() -> datetime:
    return datetime.now(BRT_TZ)


def round_half_tick(val: float) -> float:
    return round(val * 2.0) / 2.0


def fetch_bcb_data() -> Dict[str, Any]:
    now = get_brt_now()
    start = now - timedelta(days=10)
    ptax_url = (
        "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/"
        f"CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)"
        f"?@dataInicial='{start.strftime('%m-%d-%Y')}'&@dataFinalCotacao='{now.strftime('%m-%d-%Y')}'"
        "&$format=json&$orderby=dataHoraCotacao%20desc"
    )

    ptax_venda_d1 = 5.5872
    ptax_compra_d1 = 5.5866
    ptax_data = now.strftime("%d/%m/%Y")
    source = "FALLBACK"
    previews: Dict[str, float] = {}
    today_prefix = now.strftime("%Y-%m-%d")

    try:
        resp = requests.get(ptax_url, timeout=4.5)
        if resp.ok:
            rows = resp.json().get("value", [])
            if rows:
                source = "BCB_OLINDA"
                d1_row = next((r for r in rows if not r["dataHoraCotacao"].startswith(today_prefix)), rows[0])
                ptax_venda_d1 = round(float(d1_row["cotacaoVenda"]), 4)
                ptax_compra_d1 = round(float(d1_row["cotacaoCompra"]), 4)
                ptax_data = d1_row["dataHoraCotacao"][:10]
                for r in rows:
                    if r["dataHoraCotacao"].startswith(today_prefix):
                        hh = r["dataHoraCotacao"][11:13]
                        if hh in ("10", "11", "12", "13"):
                            previews[f"{hh}:00"] = float(r["cotacaoVenda"])
                        if hh == "13":
                            previews["OFICIAL"] = float(r["cotacaoVenda"])
    except Exception:
        pass

    def sgs_last(series_id: int, default: float) -> float:
        try:
            r = requests.get(
                f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{series_id}/dados/ultimos/1?formato=json",
                timeout=3.5,
            )
            if r.ok and r.json():
                return float(r.json()[0]["valor"])
        except Exception:
            pass
        return default

    selic = sgs_last(432, 14.25)
    cdi = sgs_last(4389, 14.15)
    ipca = sgs_last(433, 0.44)

    ptax_previas = []
    for hora in ("10:00", "11:00", "12:00", "13:00", "OFICIAL"):
        val = previews.get(hora)
        ptax_previas.append({
            "hora": hora,
            "valor": val,
            "status": "DIVULGADA" if val is not None else "AGUARDANDO",
        })

    return {
        "ptaxVendaD1": ptax_venda_d1,
        "ptaxCompraD1": ptax_compra_d1,
        "ptaxData": ptax_data,
        "selicMeta": selic,
        "cdiDiario": cdi,
        "ipcaMensal": ipca,
        "focusCambio": round(ptax_venda_d1 * 1.012, 2),
        "ptaxPrevias": ptax_previas,
        "source": source,
    }


TF_CONFIG: Dict[str, Dict[str, Any]] = {
    "M1": {"interval": "1m", "period": "1d", "step_sec": 60, "count": 480},
    "M5": {"interval": "5m", "period": "2d", "step_sec": 300, "count": 110},
    "M15": {"interval": "15m", "period": "5d", "step_sec": 900, "count": 100},
    "H1": {"interval": "1h", "period": "1mo", "step_sec": 3600, "count": 96},
    "H4": {"interval": "1h", "period": "3mo", "step_sec": 14400, "count": 90},
    "D1": {"interval": "1d", "period": "6mo", "step_sec": 86400, "count": 96},
}


def build_synthetic_candles(anchor_pts: float, tf: str = "M1") -> List[Dict[str, Any]]:
    cfg = TF_CONFIG.get(tf, TF_CONFIG["M1"])
    step_sec = int(cfg["step_sec"])
    count = 180 if tf == "M1" else int(cfg["count"])
    now_sec = int(datetime.now().timestamp())
    aligned = now_sec - (now_sec % step_sec)
    scale = 1.05 if tf == "M1" else math.sqrt(step_sec / 300.0)
    candles = []
    price = anchor_pts - 14.0 * min(scale, 2.5)
    for i in range(count):
        t = aligned - (count - 1 - i) * step_sec
        if tf == "M1":
            wave = math.sin(i * 0.085) * 9.5 + math.cos(i * 0.04) * 6.5
        else:
            wave = (math.sin(i * 0.22) * 3.8 + math.cos(i * 0.09) * 5.2) * min(scale, 2.2)
        target = anchor_pts - 12.0 + (i / float(count)) * 14.5 + wave
        o = round_half_tick(price)
        c = round_half_tick(o + (target - o) * 0.48)
        h = round_half_tick(max(o, c) + (1.0 + (i % 4) * 0.5) * min(scale, 2.0))
        l = round_half_tick(min(o, c) - (1.0 + ((i + 2) % 4) * 0.5) * min(scale, 2.0))
        v = int((1450 + abs(c - o) * 420 + (i % 7) * 210) * max(1.0, scale * 0.7))
        candles.append({"time": t, "open": o, "high": h, "low": l, "close": c, "volume": v})
        price = c
    return candles


def fetch_candles_for_timeframe(anchor_pts: float, tf: str = "M1") -> List[Dict[str, Any]]:
    norm_tf = tf.upper() if tf.upper() in TF_CONFIG else "M1"
    cfg = TF_CONFIG[norm_tf]
    raw_candles: List[Dict[str, Any]] = []
    try:
        df = yf.Ticker("USDBRL=X").history(period=cfg["period"], interval=cfg["interval"])
        if not df.empty:
            for idx, row in df.iterrows():
                o_raw = float(row["Open"])
                h_raw = float(row["High"])
                l_raw = float(row["Low"])
                c_raw = float(row["Close"])
                if any(math.isnan(x) for x in (o_raw, h_raw, l_raw, c_raw)):
                    continue
                o = round_half_tick(o_raw * 1000.0 + 22.5)
                h = round_half_tick(h_raw * 1000.0 + 22.5)
                l = round_half_tick(l_raw * 1000.0 + 22.5)
                c = round_half_tick(c_raw * 1000.0 + 22.5)
                vol = int(row["Volume"]) if float(row.get("Volume", 0)) > 0 else int(max(h - l, 0.5) * 950 + 600)
                raw_candles.append({
                    "time": int(idx.timestamp()),
                    "open": o,
                    "high": h,
                    "low": l,
                    "close": c,
                    "volume": vol,
                })
    except Exception:
        pass

    if norm_tf == "H4" and raw_candles:
        grouped: List[Dict[str, Any]] = []
        bucket_size = 14400
        curr: Dict[str, Any] | None = None
        curr_bucket = -1
        for bar in raw_candles:
            b = bar["time"] - (bar["time"] % bucket_size)
            if b != curr_bucket or curr is None:
                if curr is not None:
                    grouped.append(curr)
                curr_bucket = b
                curr = {
                    "time": b,
                    "open": bar["open"],
                    "high": bar["high"],
                    "low": bar["low"],
                    "close": bar["close"],
                    "volume": bar["volume"],
                }
            else:
                curr["high"] = max(curr["high"], bar["high"])
                curr["low"] = min(curr["low"], bar["low"])
                curr["close"] = bar["close"]
                curr["volume"] += bar["volume"]
        if curr is not None:
            grouped.append(curr)
        raw_candles = grouped

    if len(raw_candles) >= 25:
        return raw_candles[-int(cfg["count"]):]
    return build_synthetic_candles(anchor_pts, norm_tf)


def fetch_global_quotes_and_chart(tf: str = "M1") -> Tuple[List[Dict[str, Any]], float, List[Dict[str, Any]]]:
    quotes: List[Dict[str, Any]] = []
    sigma_daily_pct = 0.78
    now_iso = datetime.utcnow().isoformat() + "Z"

    for spec in SYMBOL_SPECS:
        sym = spec["symbol"]
        price = float(spec["fallback"])
        prev_close = float(spec["prev"])
        source = "FALLBACK"

        try:
            ticker = yf.Ticker(sym)
            period = "1mo" if sym == "USDBRL=X" else "5d"
            hist = ticker.history(period=period, interval="1d")
            if not hist.empty and len(hist["Close"].dropna()) >= 2:
                closes = hist["Close"].dropna().to_numpy(dtype=float)
                price = float(closes[-1])
                prev_close = float(closes[-2])
                source = "LIVE"
                if sym == "USDBRL=X" and len(closes) >= 10:
                    log_ret = np.diff(np.log(closes[-21:]))
                    if len(log_ret) >= 2:
                        sigma_daily_pct = round(float(np.std(log_ret, ddof=1) * 100.0), 3)
        except Exception:
            pass

        change_abs = round(price - prev_close, 4)
        change_pct = round(((price - prev_close) / prev_close) * 100.0, 2) if prev_close > 0 else 0.0
        impact = "NEUTRO"
        if spec["rule"] == "DIRECT" and abs(change_pct) >= 0.05:
            impact = "ALTA" if change_pct > 0 else "BAIXA"
        elif spec["rule"] == "INVERSE" and abs(change_pct) >= 0.05:
            impact = "BAIXA" if change_pct > 0 else "ALTA"

        quotes.append({
            "symbol": sym,
            "label": spec["label"],
            "category": spec["category"],
            "prioritySpot": spec["priority"],
            "price": round(price, 4 if price < 30 else 2),
            "changePct": change_pct,
            "changeAbs": change_abs,
            "prevClose": round(prev_close, 4),
            "source": source,
            "updatedAt": now_iso,
            "wdoImpact": impact,
        })

    spot_price = next((q["price"] for q in quotes if q["symbol"] == "USDBRL=X"), 5.5922)
    anchor_pts = (spot_price * 1000.0 if spot_price < 100 else spot_price) + 22.5
    candles = fetch_candles_for_timeframe(anchor_pts, tf)

    return quotes, sigma_daily_pct, candles


def get_daily_calendar() -> List[Dict[str, Any]]:
    return [
        {"id": "br-focus", "timeBrt": "08:25", "country": "BR", "title": "Boletim Focus — Câmbio, Selic e IPCA", "impact": "MEDIO", "forecast": "R$ 5,65", "previous": "R$ 5,60", "actual": "Divulgado", "isLockoutTrigger": False},
        {"id": "br-ptax-1", "timeBrt": "10:00", "country": "BR", "title": "1ª Prévia PTAX + Formação VTC (até 10:15)", "impact": "MEDIO", "forecast": "—", "previous": "5.5872", "actual": "Acompanhar", "isLockoutTrigger": False},
        {"id": "us-payroll", "timeBrt": "10:30", "country": "US", "title": "US Non-Farm Payroll / CPI / Jobless Claims", "impact": "ALTO", "forecast": "185K", "previous": "172K", "actual": "Aguardando", "isLockoutTrigger": True},
        {"id": "br-ptax-2", "timeBrt": "11:00", "country": "BR", "title": "2ª Prévia PTAX BCB", "impact": "BAIXO", "forecast": "—", "previous": "—", "actual": "Aguardando", "isLockoutTrigger": False},
        {"id": "us-ism", "timeBrt": "12:00", "country": "US", "title": "ISM Services PMI", "impact": "ALTO", "forecast": "52.8", "previous": "52.1", "actual": "Aguardando", "isLockoutTrigger": True},
        {"id": "br-ptax-4", "timeBrt": "13:00", "country": "BR", "title": "PTAX Oficial BCB", "impact": "MEDIO", "forecast": "—", "previous": "5.5872", "actual": "Aguardando", "isLockoutTrigger": False},
        {"id": "us-fomc", "timeBrt": "16:00", "country": "US", "title": "Decisão FOMC / Ajuste B3", "impact": "ALTO", "forecast": "4.50%", "previous": "4.50%", "actual": "Aguardando", "isLockoutTrigger": True},
        {"id": "br-copom", "timeBrt": "18:30", "country": "BR", "title": "Comunicado Copom — Selic", "impact": "ALTO", "forecast": "14.25%", "previous": "14.25%", "actual": "Aguardando", "isLockoutTrigger": True},
    ]
