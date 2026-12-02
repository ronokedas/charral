from __future__ import annotations

from datetime import datetime
import math
from typing import Any, Dict, List
import numpy as np
import pandas as pd
import pytz

BRT_TZ = pytz.timezone("America/Sao_Paulo")


def round_half_tick(value: float) -> float:
    return round(value * 2.0) / 2.0


def normalize_b3_points(val: float) -> float:
    if val <= 0:
        return 0.0
    return round(val * 1000.0, 1) if val < 100 else round(val, 1)


def compute_paridade(inputs: Dict[str, Any], quotes: List[Dict[str, Any]], bcb: Dict[str, Any]) -> Dict[str, Any]:
    dolar_pts = math.floor(normalize_b3_points(float(inputs["dolarComercial"])))
    du_ano = max(float(inputs.get("diasUteisAno", 252)), 1.0)
    du_venc = max(float(inputs.get("diasVencimentoDi", 15)), 0.0)
    taxa_di = float(inputs["taxaDi"])
    taxa_over = (1.0 + taxa_di / 100.0) ** (du_venc / du_ano) - 1.0

    paridade_carry = dolar_pts * (1.0 + taxa_over)
    preco_justo = (
        float(inputs["fechamentoAnteriorDol"])
        if inputs.get("diaRolagem")
        else round_half_tick(paridade_carry * (1.0 + float(inputs["variacaoDxy"]) / 100.0))
    )

    delta = float(inputs.get("delta", 24))
    delta_pts = delta if delta > 5 else preco_justo * (delta / 1000.0)
    maxima = round_half_tick(preco_justo + delta_pts)
    minima = round_half_tick(preco_justo - delta_pts)

    spot_q = next((q for q in quotes if q["symbol"] == "USDBRL=X"), None)
    spot_pts = normalize_b3_points(float(spot_q["price"])) if spot_q else dolar_pts
    preco_justo_frp0 = round_half_tick(spot_pts + float(inputs.get("frp0Casado", 0)))

    dxy_var = next((q["changePct"] for q in quotes if q["symbol"] == "DX-Y.NYB"), float(inputs["variacaoDxy"]))
    eur_var = -next((q["changePct"] for q in quotes if q["symbol"] == "EURUSD=X"), 0.0)
    jpy_var = next((q["changePct"] for q in quotes if q["symbol"] == "JPY=X"), 0.0)
    basket_pct = dxy_var * 0.55 + eur_var * 0.30 + jpy_var * 0.15
    ptax_d1_pts = normalize_b3_points(float(bcb.get("ptaxVendaD1", 5.5872)))
    preco_justo_externo = round_half_tick(ptax_d1_pts * (1.0 + basket_pct / 100.0))

    return {
        "diaRolagem": bool(inputs.get("diaRolagem", False)),
        "taxaOverPct": round(taxa_over * 100.0, 4),
        "dolarComercialPts": dolar_pts,
        "precoJustoParidade": preco_justo,
        "maximaParidade": maxima,
        "minimaParidade": minima,
        "precoJustoFrp0": preco_justo_frp0,
        "precoJustoExterno": preco_justo_externo,
    }


def compute_extremos(inputs: Dict[str, Any]) -> Dict[str, Any]:
    max_ant = round_half_tick(float(inputs["maxAnterior"]))
    min_ant = round_half_tick(float(inputs["minAnterior"]))
    amp = max(round(max_ant - min_ant, 1), 10.0)
    ext2_alta = round_half_tick(max_ant + round_half_tick(amp * 0.2368))
    ext2_baixa = round_half_tick(min_ant - round_half_tick(amp * 0.25))
    return {
        "amplitudeAnterior": amp,
        "extremo1Alta": max_ant,
        "extremo1Baixa": min_ant,
        "extremo2Alta": ext2_alta,
        "extremo2Baixa": ext2_baixa,
        "extremo3Alta": round_half_tick(ext2_alta + 3.5),
        "extremo3Baixa": round_half_tick(ext2_baixa - 3.5),
        "degrauSetePontos": 7.0,
    }


def compute_vtc(inputs: Dict[str, Any]) -> Dict[str, Any]:
    ptax_pts = normalize_b3_points(float(inputs["ptaxVista10h"]))
    trava_vtc = round_half_tick(ptax_pts + float(inputs["frp0FiveMin"]))
    di_factor = 1.0 + (float(inputs["diAnual"]) / 100.0) / 252.0
    trava_vtc_vol = round_half_tick(trava_vtc * di_factor)
    s_low = (float(inputs["deltaBaixaVol"]) / 100.0) / math.sqrt(252.0)
    s_high = (float(inputs["deltaAltaVol"]) / 100.0) / math.sqrt(252.0)
    return {
        "travaVtc": trava_vtc,
        "travaVtcVol": trava_vtc_vol,
        "trava0Baixa": round_half_tick(trava_vtc_vol * (1.0 + s_low * 0.95)),
        "trava0Alta": round_half_tick(trava_vtc_vol * (1.0 + s_high * 1.45)),
        "trava1Baixa": round_half_tick(trava_vtc_vol * (1.0 - s_low * 0.95)),
        "trava1Alta": round_half_tick(trava_vtc_vol * (1.0 - s_high * 1.45)),
    }


def compute_sigma_bands(equilibrio: float, sigma_daily_pct: float) -> Dict[str, Any]:
    s = max(sigma_daily_pct, 0.35) / 100.0
    return {
        "sigmaDailyPct": sigma_daily_pct,
        "equilibrio": round_half_tick(equilibrio),
        "maximaExtrema15": round_half_tick(equilibrio * (1.0 + s * 1.5)),
        "maximaProvavel10": round_half_tick(equilibrio * (1.0 + s * 1.0)),
        "minimaProvavel10": round_half_tick(equilibrio * (1.0 - s * 1.0)),
        "minimaExtrema15": round_half_tick(equilibrio * (1.0 - s * 1.5)),
    }


def compute_super_dom_snapshot(
    candles: List[Dict[str, Any]],
    current_price: float,
    sigma: Dict[str, Any],
    extremos: Dict[str, Any],
    vtc: Dict[str, Any],
    bridge: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    center = round_half_tick(current_price)
    recent_vols = [float(c["volume"]) for c in candles[-20:]] if candles else [1000.0]
    avg_vol = sum(recent_vols) / max(len(recent_vols), 1)
    last_vol = float(candles[-1]["volume"]) if candles else avg_vol
    vol_ratio = round(last_vol / max(avg_vol, 1.0), 2)

    markers = [
        (sigma["maximaExtrema15"], "+1.5σ Extrema", "resistance"),
        (extremos["extremo2Alta"], "Extremo 2 Alta", "resistance"),
        (sigma["maximaProvavel10"], "+1σ Provável", "resistance"),
        (vtc["trava0Alta"], "Trava0 VTC", "resistance"),
        (sigma["equilibrio"], "Justo / Equilíbrio", "fair"),
        (sigma["minimaProvavel10"], "-1σ Provável", "support"),
        (vtc["trava1Alta"], "Trava1 VTC", "support"),
        (extremos["extremo2Baixa"], "Extremo 2 Baixa", "support"),
        (sigma["minimaExtrema15"], "-1.5σ Extrema", "support"),
    ]

    live_bids = {round_half_tick(float(b["price"])): int(b["qty"]) for b in (bridge or {}).get("domBids", [])}
    live_asks = {round_half_tick(float(a["price"])): int(a["qty"]) for a in (bridge or {}).get("domAsks", [])}
    is_live = bool(live_bids or live_asks)

    vap_map: Dict[float, float] = {}
    delta_map: Dict[float, float] = {}
    for c in candles[-30:]:
        lo = round_half_tick(float(c["low"]))
        hi = round_half_tick(float(c["high"]))
        steps = max(1, int(round((hi - lo) / 0.5)) + 1)
        per_step = float(c["volume"]) / steps
        sign = 1.0 if float(c["close"]) >= float(c["open"]) else -1.0
        p = lo
        while p <= hi + 0.01:
            k = round_half_tick(p)
            vap_map[k] = vap_map.get(k, 0.0) + per_step
            delta_map[k] = delta_map.get(k, 0.0) + per_step * sign
            p += 0.5

    rows = []
    total_bid = 0
    total_ask = 0
    for i in range(10, -11, -1):
        p = round_half_tick(center + i * 0.5)
        dist = round((p - center) * 2.0)
        bid_qty = live_bids.get(p, 0) if is_live else (max(25, int(round((95 + (140 if i % 4 == 0 else 0)) * max(0.7, vol_ratio)))) if p <= center else 0)
        ask_qty = live_asks.get(p, 0) if is_live else (max(25, int(round((95 + (140 if abs(i) % 4 == 0 else 0)) * max(0.7, vol_ratio)))) if p >= center else 0)
        total_bid += bid_qty
        total_ask += ask_qty
        near = next(((lbl, tone) for mp, lbl, tone in markers if abs(mp - p) <= 0.25), (None, None))
        rows.append({
            "price": p,
            "bidQty": bid_qty,
            "askQty": ask_qty,
            "vapVolume": int(round(vap_map.get(p, max(20.0, avg_vol * 0.08 * math.exp(-abs(dist) * 0.14))))),
            "deltaVolume": int(round(delta_map.get(p, 0.0))),
            "markerLabel": near[0],
            "markerTone": near[1],
            "isLastPrice": abs(p - center) < 0.01,
        })

    if total_ask > total_bid * 1.25 and vol_ratio >= 1.15:
        sig = "ABSORCAO_VENDA"
        summary = f"Escora vendedora ({total_ask}x{total_bid}) + Volume {vol_ratio}x."
    elif total_bid > total_ask * 1.25 and vol_ratio >= 1.15:
        sig = "ABSORCAO_COMPRA"
        summary = f"Escora compradora ({total_bid}x{total_ask}) + Volume {vol_ratio}x."
    else:
        sig = "EQUILIBRADO"
        summary = f"Fluxo equilibrado ({total_bid} C x {total_ask} V) · Vol {vol_ratio}x."

    return {
        "mode": "LIVE_RTD" if is_live else "ESTIMATED_VAP",
        "currentPrice": center,
        "totalBidQty": total_bid,
        "totalAskQty": total_ask,
        "volumeRatio20": vol_ratio,
        "absorptionSignal": sig,
        "summary": summary,
        "rows": rows,
    }


def _brt_date_key(unix_sec: int) -> str:
    return datetime.fromtimestamp(unix_sec, tz=BRT_TZ).strftime("%Y-%m-%d")


def _build_fibo_levels(swing_low: float, swing_high: float, direction: str) -> Dict[str, float]:
    hi = round_half_tick(swing_high)
    lo = round_half_tick(swing_low)
    leg = round(max(hi - lo, 0.0), 1)
    if direction == "UP":
        return {
            "swingHigh": hi,
            "swingLow": lo,
            "legPoints": leg,
            "level0": hi,
            "level20": round_half_tick(hi - leg * 0.2),
            "level50": round_half_tick(hi - leg * 0.5),
            "level80": round_half_tick(hi - leg * 0.8),
            "level100": lo,
        }
    return {
        "swingHigh": hi,
        "swingLow": lo,
        "legPoints": leg,
        "level0": lo,
        "level20": round_half_tick(lo + leg * 0.2),
        "level50": round_half_tick(lo + leg * 0.5),
        "level80": round_half_tick(lo + leg * 0.8),
        "level100": hi,
    }


def compute_m1_structural_fibo(
    m1_candles: List[Dict[str, Any]],
    live_price: float | None = None,
) -> Dict[str, Any]:
    if not m1_candles:
        return {
            "active": False,
            "anchorTimeframe": "M1",
            "direction": "UP",
            "swingHigh": 0.0,
            "swingLow": 0.0,
            "swingHighTime": None,
            "swingLowTime": None,
            "legPoints": 0.0,
            "level0": 0.0,
            "level20": 0.0,
            "level50": 0.0,
            "level80": 0.0,
            "level100": 0.0,
            "structureBroken": False,
            "triggerZone": "NONE",
            "touchedZone": "NONE",
            "respectConfirmed": False,
            "targetReached": False,
            "status": "AGUARDANDO_PERNA",
            "structureEvent": "AGUARDANDO",
            "recalcCount": 0,
            "statusReason": "Aguardando candles M1 da sessão para traçar a estrutura do dia.",
        }

    sorted_bars = sorted(m1_candles, key=lambda x: int(x["time"]))
    latest_day = _brt_date_key(int(sorted_bars[-1]["time"]))
    same_day = [c for c in sorted_bars if _brt_date_key(int(c["time"])) == latest_day]
    session = same_day if len(same_day) >= 2 else sorted_bars

    day_low = float(session[0]["low"])
    day_low_time = int(session[0]["time"])
    day_low_idx = 0
    day_high = float(session[0]["high"])
    day_high_time = int(session[0]["time"])
    day_high_idx = 0

    locked = False
    direction = "UP"
    anchor_low = day_low
    anchor_low_time = day_low_time
    anchor_high = day_high
    anchor_high_time = day_high_time

    touched_zone = "NONE"
    respect_confirmed = False
    target_reached = False
    structure_event = "AGUARDANDO"
    recalc_count = 0
    structure_broken = False

    reaction_extreme_price: float | None = None
    reaction_extreme_time: int | None = None
    reaction_extreme_idx = -1
    counter_pivot_high: Dict[str, Any] | None = None
    counter_pivot_low: Dict[str, Any] | None = None
    last_swing_high: Dict[str, Any] | None = None
    last_swing_low: Dict[str, Any] | None = None
    pending_reanchor: Dict[str, Any] | None = None

    for i, c in enumerate(session):
        hi = float(c["high"])
        lo = float(c["low"])
        op = float(c["open"])
        cl = float(c["close"])
        t = int(c["time"])

        if lo < day_low:
            day_low, day_low_time, day_low_idx = lo, t, i
        if hi > day_high:
            day_high, day_high_time, day_high_idx = hi, t, i

        if i >= 4:
            p = i - 2
            mid = session[p]
            m_hi, m_lo, m_t = float(mid["high"]), float(mid["low"]), int(mid["time"])
            is_sw_hi = (
                m_hi >= float(session[p - 1]["high"])
                and m_hi >= float(session[p - 2]["high"])
                and m_hi > float(session[p + 1]["high"])
                and m_hi > float(session[p + 2]["high"])
            )
            is_sw_lo = (
                m_lo <= float(session[p - 1]["low"])
                and m_lo <= float(session[p - 2]["low"])
                and m_lo < float(session[p + 1]["low"])
                and m_lo < float(session[p + 2]["low"])
            )
            if is_sw_hi:
                last_swing_high = {"price": m_hi, "time": m_t, "idx": p}
                if locked and touched_zone != "NONE" and reaction_extreme_idx >= 0 and p >= reaction_extreme_idx:
                    if not counter_pivot_high or m_hi >= counter_pivot_high["price"]:
                        counter_pivot_high = {"price": m_hi, "time": m_t, "idx": p}
            if is_sw_lo:
                last_swing_low = {"price": m_lo, "time": m_t, "idx": p}
                if locked and touched_zone != "NONE" and reaction_extreme_idx >= 0 and p >= reaction_extreme_idx:
                    if not counter_pivot_low or m_lo <= counter_pivot_low["price"]:
                        counter_pivot_low = {"price": m_lo, "time": m_t, "idx": p}

        if not locked:
            if day_high - day_low >= 10.0:
                locked = True
                anchor_low, anchor_low_time = day_low, day_low_time
                anchor_high, anchor_high_time = day_high, day_high_time
                direction = "UP" if day_high_idx >= day_low_idx else "DOWN"
                structure_event = "INICIAL_DIA"
            continue

        if pending_reanchor is not None:
            if pending_reanchor["direction"] == "UP" and hi > pending_reanchor["extremePrice"]:
                pending_reanchor["extremePrice"] = hi
                pending_reanchor["extremeTime"] = t
            elif pending_reanchor["direction"] == "DOWN" and lo < pending_reanchor["extremePrice"]:
                pending_reanchor["extremePrice"] = lo
                pending_reanchor["extremeTime"] = t

            if abs(pending_reanchor["extremePrice"] - pending_reanchor["originPrice"]) >= 10.0:
                if pending_reanchor["direction"] == "UP":
                    anchor_low, anchor_low_time = pending_reanchor["originPrice"], pending_reanchor["originTime"]
                    anchor_high, anchor_high_time = pending_reanchor["extremePrice"], pending_reanchor["extremeTime"]
                else:
                    anchor_high, anchor_high_time = pending_reanchor["originPrice"], pending_reanchor["originTime"]
                    anchor_low, anchor_low_time = pending_reanchor["extremePrice"], pending_reanchor["extremeTime"]
                direction = pending_reanchor["direction"]
                structure_event = pending_reanchor["event"]
                recalc_count += 1
                touched_zone = "NONE"
                respect_confirmed = False
                target_reached = False
                structure_broken = False
                reaction_extreme_price = None
                reaction_extreme_time = None
                reaction_extreme_idx = -1
                counter_pivot_high = None
                counter_pivot_low = None
                pending_reanchor = None
            continue

        levels = _build_fibo_levels(anchor_low, anchor_high, direction)

        if touched_zone == "NONE":
            if direction == "UP" and hi > anchor_high:
                anchor_high, anchor_high_time = hi, t
            elif direction == "DOWN" and lo < anchor_low:
                anchor_low, anchor_low_time = lo, t
            updated = _build_fibo_levels(anchor_low, anchor_high, direction)
            tol = 0.8
            if direction == "UP":
                if lo <= updated["level80"] + tol:
                    touched_zone = "80%"
                    reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = lo, t, i
                elif lo <= updated["level20"] + tol:
                    touched_zone = "20%"
                    reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = lo, t, i
            else:
                if hi >= updated["level80"] - tol:
                    touched_zone = "80%"
                    reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = hi, t, i
                elif hi >= updated["level20"] - tol:
                    touched_zone = "20%"
                    reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = hi, t, i
            continue

        if direction == "UP":
            if not respect_confirmed and lo <= levels["level80"] + 0.8 and touched_zone == "20%":
                touched_zone = "80%"
            if reaction_extreme_price is None or lo < reaction_extreme_price:
                reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = lo, t, i
            zone_price = levels["level80"] if touched_zone == "80%" else levels["level20"]
            if not respect_confirmed and cl > op and cl >= zone_price:
                respect_confirmed = True

            origin_low = reaction_extreme_price if reaction_extreme_price is not None else anchor_low
            origin_low_t = reaction_extreme_time if reaction_extreme_time is not None else anchor_low_time

            if cl > anchor_high:
                target_reached = True
                structure_broken = True
                if hi - origin_low >= 10.0:
                    anchor_low, anchor_low_time = origin_low, origin_low_t
                    anchor_high, anchor_high_time = hi, t
                    direction = "UP"
                    structure_event = "BOS"
                    recalc_count += 1
                    touched_zone, respect_confirmed, target_reached, structure_broken = "NONE", False, False, False
                    reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = None, None, -1
                    counter_pivot_high, counter_pivot_low = None, None
                else:
                    pending_reanchor = {"direction": "UP", "originPrice": origin_low, "originTime": origin_low_t, "extremePrice": hi, "extremeTime": t, "event": "BOS"}
                continue

            choch_down = None
            if counter_pivot_low and cl < counter_pivot_low["price"] and ((counter_pivot_high["price"] if counter_pivot_high else anchor_high) - lo) >= 10.0:
                choch_down = counter_pivot_high or {"price": anchor_high, "time": anchor_high_time}
            elif cl < anchor_low:
                choch_down = last_swing_high if (last_swing_high and last_swing_high["price"] - lo >= 10.0) else {"price": anchor_high, "time": anchor_high_time}

            if choch_down:
                structure_broken = True
                if choch_down["price"] - lo >= 10.0:
                    anchor_high, anchor_high_time = choch_down["price"], choch_down["time"]
                    anchor_low, anchor_low_time = lo, t
                    direction = "DOWN"
                    structure_event = "CHOCH"
                    recalc_count += 1
                    touched_zone, respect_confirmed, target_reached, structure_broken = "NONE", False, False, False
                    reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = None, None, -1
                    counter_pivot_high, counter_pivot_low = None, None
                else:
                    pending_reanchor = {"direction": "DOWN", "originPrice": choch_down["price"], "originTime": choch_down["time"], "extremePrice": lo, "extremeTime": t, "event": "CHOCH"}
                continue

            if respect_confirmed and counter_pivot_high and counter_pivot_high["idx"] > reaction_extreme_idx and cl > counter_pivot_high["price"] and (hi - origin_low) >= 10.0:
                anchor_low, anchor_low_time = origin_low, origin_low_t
                anchor_high, anchor_high_time = hi, t
                direction = "UP"
                structure_event = "CHOCH"
                recalc_count += 1
                touched_zone, respect_confirmed, target_reached, structure_broken = "NONE", False, False, False
                reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = None, None, -1
                counter_pivot_high, counter_pivot_low = None, None
        else:
            if not respect_confirmed and hi >= levels["level80"] - 0.8 and touched_zone == "20%":
                touched_zone = "80%"
            if reaction_extreme_price is None or hi > reaction_extreme_price:
                reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = hi, t, i
            zone_price = levels["level80"] if touched_zone == "80%" else levels["level20"]
            if not respect_confirmed and cl < op and cl <= zone_price:
                respect_confirmed = True

            origin_high = reaction_extreme_price if reaction_extreme_price is not None else anchor_high
            origin_high_t = reaction_extreme_time if reaction_extreme_time is not None else anchor_high_time

            if cl < anchor_low:
                target_reached = True
                structure_broken = True
                if origin_high - lo >= 10.0:
                    anchor_high, anchor_high_time = origin_high, origin_high_t
                    anchor_low, anchor_low_time = lo, t
                    direction = "DOWN"
                    structure_event = "BOS"
                    recalc_count += 1
                    touched_zone, respect_confirmed, target_reached, structure_broken = "NONE", False, False, False
                    reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = None, None, -1
                    counter_pivot_high, counter_pivot_low = None, None
                else:
                    pending_reanchor = {"direction": "DOWN", "originPrice": origin_high, "originTime": origin_high_t, "extremePrice": lo, "extremeTime": t, "event": "BOS"}
                continue

            choch_up = None
            if counter_pivot_high and cl > counter_pivot_high["price"] and (hi - (counter_pivot_low["price"] if counter_pivot_low else anchor_low)) >= 10.0:
                choch_up = counter_pivot_low or {"price": anchor_low, "time": anchor_low_time}
            elif cl > anchor_high:
                choch_up = last_swing_low if (last_swing_low and hi - last_swing_low["price"] >= 10.0) else {"price": anchor_low, "time": anchor_low_time}

            if choch_up:
                structure_broken = True
                if hi - choch_up["price"] >= 10.0:
                    anchor_low, anchor_low_time = choch_up["price"], choch_up["time"]
                    anchor_high, anchor_high_time = hi, t
                    direction = "UP"
                    structure_event = "CHOCH"
                    recalc_count += 1
                    touched_zone, respect_confirmed, target_reached, structure_broken = "NONE", False, False, False
                    reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = None, None, -1
                    counter_pivot_high, counter_pivot_low = None, None
                else:
                    pending_reanchor = {"direction": "UP", "originPrice": choch_up["price"], "originTime": choch_up["time"], "extremePrice": hi, "extremeTime": t, "event": "CHOCH"}
                continue

            if respect_confirmed and counter_pivot_low and counter_pivot_low["idx"] > reaction_extreme_idx and cl < counter_pivot_low["price"] and (origin_high - lo) >= 10.0:
                anchor_high, anchor_high_time = origin_high, origin_high_t
                anchor_low, anchor_low_time = lo, t
                direction = "DOWN"
                structure_event = "CHOCH"
                recalc_count += 1
                touched_zone, respect_confirmed, target_reached, structure_broken = "NONE", False, False, False
                reaction_extreme_price, reaction_extreme_time, reaction_extreme_idx = None, None, -1
                counter_pivot_high, counter_pivot_low = None, None

    final_lv = _build_fibo_levels(anchor_low if locked else day_low, anchor_high if locked else day_high, direction)
    eval_price = float(live_price) if live_price is not None else float(session[-1]["close"])
    near20 = locked and abs(eval_price - final_lv["level20"]) <= 2.5
    near80 = locked and abs(eval_price - final_lv["level80"]) <= 2.5
    trigger_zone = "80%" if near80 else ("20%" if near20 else "NONE")

    status = "TRAVADA_ESTRUTURA"
    reason = f"Fibo M1 travada na estrutura do dia ({final_lv['legPoints']:.1f} pts). Aguardando toque em 20% ou 80%."
    if not locked:
        status = "AGUARDANDO_PERNA"
        reason = f"Aguardando perna inicial do dia no M1 atingir 10.0 pts (atual: {final_lv['legPoints']:.1f} pts)."
    elif trigger_zone == "80%":
        status = "EM_ZONA_80"
        reason = f"Preço na zona institucional de 80% ({final_lv['level80']:.1f} pts) no M1 — região válida para gatilho."
    elif trigger_zone == "20%":
        status = "EM_ZONA_20"
        reason = f"Preço na zona de continuidade de 20% ({final_lv['level20']:.1f} pts) no M1 — região válida para gatilho."
    elif respect_confirmed:
        status = "RESPEITOU_AGUARDANDO_ROMPIMENTO"
        reason = f"Região {touched_zone} respeitada no M1. Fibo permanece travada até atingir alvo (0%) ou novo CHoCH/BOS (≥10 pts)."
    elif recalc_count > 0:
        status = "RECALCULADA_CHOCH_BOS"
        reason = f"Recalculada automaticamente (#{recalc_count}) após {structure_event} no M1 com nova perna de {final_lv['legPoints']:.1f} pts."

    return {
        "active": locked,
        "anchorTimeframe": "M1",
        "direction": direction,
        "swingHigh": final_lv["swingHigh"],
        "swingLow": final_lv["swingLow"],
        "swingHighTime": anchor_high_time,
        "swingLowTime": anchor_low_time,
        "legPoints": final_lv["legPoints"],
        "level0": final_lv["level0"],
        "level20": final_lv["level20"],
        "level50": final_lv["level50"],
        "level80": final_lv["level80"],
        "level100": final_lv["level100"],
        "structureBroken": structure_broken,
        "triggerZone": trigger_zone,
        "touchedZone": touched_zone,
        "respectConfirmed": respect_confirmed,
        "targetReached": target_reached,
        "status": status,
        "structureEvent": structure_event,
        "recalcCount": recalc_count,
        "statusReason": reason,
    }


def compute_technicals(
    candles: List[Dict[str, Any]],
    sigma: Dict[str, Any],
    extremos: Dict[str, Any],
    vtc: Dict[str, Any],
    lockout_active: bool,
    bridge: Dict[str, Any] | None = None,
    m1_candles: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    fibo_source = m1_candles if m1_candles else candles
    df = pd.DataFrame(candles)
    if df.empty:
        empty_dom = compute_super_dom_snapshot([], sigma["equilibrio"], sigma, extremos, vtc, bridge)
        return {
            "reversal": {
                "active": False,
                "blockedByCalendar": lockout_active,
                "type": "AGUARDANDO",
                "volumeConfirmed": False,
                "volumeRatio": 1.0,
                "entryPlan": {"action": "AGUARDAR", "entryPrice": None, "stopRef": None, "targetRef": None, "summary": "Aguardando candles."},
            },
            "triggerCandles": [],
            "superDom": empty_dom,
            "fibo": compute_m1_structural_fibo(fibo_source, (bridge or {}).get("wdoLast")),
        }

    close = df["close"]
    bb_mid = close.rolling(20).mean()
    bb_std = close.rolling(20).std(ddof=0)
    bb_upper = bb_mid + 2.0 * bb_std
    bb_lower = bb_mid - 2.0 * bb_std

    ema12 = close.ewm(span=12, adjust=False).mean()
    ema26 = close.ewm(span=26, adjust=False).mean()
    macd = ema12 - ema26
    signal = macd.ewm(span=9, adjust=False).mean()
    hist = macd - signal

    low14 = df["low"].rolling(14, min_periods=1).min()
    high14 = df["high"].rolling(14, min_periods=1).max()
    raw_k = np.where(high14 == low14, 50.0, ((close - low14) / (high14 - low14)) * 100.0)
    stoch_k = pd.Series(raw_k).rolling(3, min_periods=1).mean()
    stoch_d = stoch_k.rolling(3, min_periods=1).mean()

    mm9 = close.rolling(9).mean()
    mm81 = close.rolling(min(81, max(20, int(len(df) * 0.6)))).mean()

    typical = (df["high"] + df["low"] + df["close"]) / 3.0
    vwap_daily = (typical * df["volume"]).cumsum() / df["volume"].cumsum()

    current_price = float((bridge or {}).get("wdoLast") or df.iloc[-1]["close"])
    fibo = compute_m1_structural_fibo(fibo_source, current_price)
    super_dom = compute_super_dom_snapshot(candles, current_price, sigma, extremos, vtc, bridge)
    vwap_last = float(vwap_daily.iloc[-1])

    trigger_candles: List[Dict[str, Any]] = []
    rev_type = "AGUARDANDO"
    rev_active = False
    rev_price: float | None = None
    rev_time: int | None = None
    vol_ratio_last = super_dom["volumeRatio20"]
    entry_plan: Dict[str, Any] = {
        "action": "AGUARDAR",
        "entryPrice": None,
        "stopRef": None,
        "targetRef": round_half_tick((vwap_last + sigma["equilibrio"]) / 2.0),
        "summary": "Preço no meio do caminho. Aguarde tocar uma marcação importante com volume.",
    }

    def _touches(bar_hi: float, bar_lo: float, lvl: float, tol: float = 2.0) -> bool:
        return lvl > 0.0 and bar_hi >= lvl - tol and bar_lo <= lvl + tol

    res_marks = [
        ("Máxima Extrema (+1.5σ)", float(sigma["maximaExtrema15"])),
        ("Máxima Provável (+1σ)", float(sigma["maximaProvavel10"])),
        ("Extremo 3 Alta", float(extremos["extremo3Alta"])),
        ("Extremo 2 Alta", float(extremos["extremo2Alta"])),
        ("Extremo 1 (Máx D-1)", float(extremos["extremo1Alta"])),
        ("Trava0 Alta (VTC)", float(vtc["trava0Alta"])),
        ("Trava0 Baixa (VTC)", float(vtc["trava0Baixa"])),
    ]
    sup_marks = [
        ("Mínima Extrema (-1.5σ)", float(sigma["minimaExtrema15"])),
        ("Mínima Provável (-1σ)", float(sigma["minimaProvavel10"])),
        ("Extremo 3 Baixa", float(extremos["extremo3Baixa"])),
        ("Extremo 2 Baixa", float(extremos["extremo2Baixa"])),
        ("Extremo 1 (Mín D-1)", float(extremos["extremo1Baixa"])),
        ("Trava1 Alta (VTC)", float(vtc["trava1Alta"])),
        ("Trava1 Baixa (VTC)", float(vtc["trava1Baixa"])),
    ]
    if fibo.get("active"):
        if fibo.get("direction") == "DOWN":
            res_marks.extend([("Fibo M1 20%", float(fibo["level20"])), ("Fibo M1 80%", float(fibo["level80"]))])
        else:
            sup_marks.extend([("Fibo M1 20%", float(fibo["level20"])), ("Fibo M1 80%", float(fibo["level80"]))])

    start_idx = max(20, len(df) - 36)
    for i in range(start_idx, len(df)):
        row = df.iloc[i]
        prev_h = float(hist.iloc[i - 1]) if i > 0 else 0.0
        curr_h = float(hist.iloc[i])
        sk = float(stoch_k.iloc[i])
        sk_prev = float(stoch_k.iloc[i - 1]) if i > 0 else sk
        bb_up = float(bb_upper.iloc[i]) if pd.notna(bb_upper.iloc[i]) else float(row["high"]) + 99
        bb_lo = float(bb_lower.iloc[i]) if pd.notna(bb_lower.iloc[i]) else float(row["low"]) - 99
        avg_v = float(df.iloc[max(0, i - 20):i]["volume"].mean()) if i > 0 else float(row["volume"])
        bar_vol_ratio = round(float(row["volume"]) / max(avg_v, 1.0), 2)
        vol_ok = bar_vol_ratio >= 1.15

        r_hi, r_lo = float(row["high"]), float(row["low"])
        matched_res = next(((lbl, p) for lbl, p in res_marks if _touches(r_hi, r_lo, p, 2.0)), None)
        matched_sup = next(((lbl, p) for lbl, p in sup_marks if _touches(r_hi, r_lo, p, 2.0)), None)
        hit_top = matched_res is not None
        hit_bot = matched_sup is not None
        body = max(abs(float(row["close"]) - float(row["open"])), 0.5)
        upper_wick = r_hi - max(float(row["open"]), float(row["close"]))
        lower_wick = min(float(row["open"]), float(row["close"])) - r_lo

        top_conf = hit_top and (r_hi >= bb_up or upper_wick >= body * 0.7) and ((curr_h > 0 and curr_h < prev_h) or (sk > 72 and sk < sk_prev) or (sk > 70 and float(row["close"]) < float(row["open"]) and upper_wick >= body * 0.8)) and (vol_ok or super_dom["absorptionSignal"] == "ABSORCAO_VENDA")
        bot_conf = hit_bot and (r_lo <= bb_lo or lower_wick >= body * 0.7) and ((curr_h < 0 and curr_h > prev_h) or (sk < 28 and sk > sk_prev) or (sk < 30 and float(row["close"]) > float(row["open"]) and lower_wick >= body * 0.8)) and (vol_ok or super_dom["absorptionSignal"] == "ABSORCAO_COMPRA")

        is_last = i == len(df) - 1
        if top_conf and matched_res and not lockout_active:
            trigger_candles.append({"time": int(row["time"]), "side": "VENDA"})
            if is_last:
                rev_type = "REVERSAO_TOPO"
                rev_active = True
                rev_price = float(row["close"])
                rev_time = int(row["time"])
                vol_ratio_last = bar_vol_ratio
                stop_ref = round_half_tick(max(r_hi, matched_res[1]) + 4.5)
                target_ref = round_half_tick((vwap_last + sigma["equilibrio"]) / 2.0)
                entry_plan = {
                    "action": "VENDA",
                    "entryPrice": rev_price,
                    "stopRef": stop_ref,
                    "targetRef": target_ref,
                    "summary": f"Venda em {matched_res[0]} ({rev_price:.1f}) · Alvo {target_ref:.1f} · Stop {stop_ref:.1f}.",
                }
        elif bot_conf and matched_sup and not lockout_active:
            trigger_candles.append({"time": int(row["time"]), "side": "COMPRA"})
            if is_last:
                rev_type = "REVERSAO_FUNDO"
                rev_active = True
                rev_price = float(row["close"])
                rev_time = int(row["time"])
                vol_ratio_last = bar_vol_ratio
                stop_ref = round_half_tick(min(r_lo, matched_sup[1]) - 4.5)
                target_ref = round_half_tick((vwap_last + sigma["equilibrio"]) / 2.0)
                entry_plan = {
                    "action": "COMPRA",
                    "entryPrice": rev_price,
                    "stopRef": stop_ref,
                    "targetRef": target_ref,
                    "summary": f"Compra em {matched_sup[0]} ({rev_price:.1f}) · Alvo {target_ref:.1f} · Stop {stop_ref:.1f}.",
                }
        elif is_last:
            vol_ratio_last = bar_vol_ratio

    return {
        "bollingerUpper": [{"time": int(df.iloc[i]["time"]), "value": round(float(bb_upper.iloc[i]), 2)} for i in range(len(df)) if pd.notna(bb_upper.iloc[i])],
        "bollingerLower": [{"time": int(df.iloc[i]["time"]), "value": round(float(bb_lower.iloc[i]), 2)} for i in range(len(df)) if pd.notna(bb_lower.iloc[i])],
        "mm9": [{"time": int(df.iloc[i]["time"]), "value": round(float(mm9.iloc[i]), 2)} for i in range(len(df)) if pd.notna(mm9.iloc[i])],
        "mm81": [{"time": int(df.iloc[i]["time"]), "value": round(float(mm81.iloc[i]), 2)} for i in range(len(df)) if pd.notna(mm81.iloc[i])],
        "vwapDaily": [{"time": int(df.iloc[i]["time"]), "value": round(float(vwap_daily.iloc[i]), 2)} for i in range(len(df))],
        "macd": [{"time": int(df.iloc[i]["time"]), "macd": round(float(macd.iloc[i]), 3), "signal": round(float(signal.iloc[i]), 3), "histogram": round(float(hist.iloc[i]), 3)} for i in range(len(df))],
        "stochastic": [{"time": int(df.iloc[i]["time"]), "k": round(float(stoch_k.iloc[i]), 2), "d": round(float(stoch_d.iloc[i]), 2)} for i in range(len(df))],
        "fibo": fibo,
        "triggerCandles": trigger_candles,
        "superDom": super_dom,
        "reversal": {
            "active": rev_active,
            "blockedByCalendar": lockout_active,
            "type": rev_type,
            "price": rev_price,
            "time": rev_time,
            "volumeConfirmed": vol_ratio_last >= 1.15,
            "volumeRatio": vol_ratio_last,
            "entryPlan": entry_plan,
        },
    }


def compute_macro_diagnostic(quotes: List[Dict[str, Any]], wdo_price: float, equilibrio: float) -> Dict[str, Any]:
    def pct(sym: str) -> float:
        return float(next((q["changePct"] for q in quotes if q["symbol"] == sym), 0.0))

    europa = round((pct("^STOXX50E") + pct("^GDAXI")) / 2.0, 2)
    mxn = round(pct("MXN=X"), 2)
    dxy = round(pct("DX-Y.NYB"), 2)
    us10y = round(pct("^TNX"), 2)
    vix = round(pct("^VIX"), 2)
    gold = round(pct("GC=F"), 2)
    brent = round(pct("BZ=F"), 2)
    soy = round(pct("ZS=F"), 2)
    comm = round((brent + soy) / 2.0, 2)

    # Score (-100 to +100) driven EXCLUSIVELY by Europa (inverse) + USD/MXN (direct)
    mxn_contrib = max(-50.0, min(50.0, mxn * 48.0))
    europa_contrib = max(-50.0, min(50.0, -europa * 35.0))
    final_score = int(round(max(-100.0, min(100.0, mxn_contrib + europa_contrib))))
    alertas = []

    if mxn > 0.2 and europa < -0.2:
        alertas.append({
            "id": "eu-mxn-bull",
            "severity": "ALTA",
            "titulo": "Confluência Europa + USD/MXN pró-Dólar",
            "descricao": f"USD/MXN sobe +{mxn}% enquanto Europa recua {europa}%. Fluxo externo pressiona WDO para cima.",
        })
    elif mxn < -0.2 and europa > 0.2:
        alertas.append({
            "id": "eu-mxn-bear",
            "severity": "INFO",
            "titulo": "Confluência Europa + USD/MXN pró-Real",
            "descricao": f"Europa avança +{europa}% e USD/MXN cai {mxn}%. Apetite a risco externo favorece queda no WDO.",
        })
    elif abs(mxn) > 0.15 and abs(europa) > 0.15 and ((mxn > 0 and europa > 0) or (mxn < 0 and europa < 0)):
        alertas.append({
            "id": "eu-mxn-div",
            "severity": "ATENCAO",
            "titulo": "Divergência entre Europa e USD/MXN",
            "descricao": f"Europa ({europa:+.2f}%) e Peso Mexicano ({mxn:+.2f}%) apontam direções opostas para o WDO.",
        })

    # Secondary alerts: strictly informative only (zero influence on score or bias)
    if us10y > 0.5 and gold > 0.25:
        alertas.append({
            "id": "ust-gold-div",
            "severity": "ALTA",
            "titulo": "Divergência Juros EUA x Ouro (Informativo)",
            "descricao": "Alta nominal de juros nos EUA (risco/inflação) com Ouro em alta simultânea; leitura informativa, sem influência no score.",
        })
    if dxy > 0.15 and brent > 0.5 and soy > 0.4 and vix < -1.0:
        alertas.append({
            "id": "comm-vs-dxy",
            "severity": "ATENCAO",
            "titulo": "Fluxo Comercial vs. Externo (Informativo)",
            "descricao": "DXY pressiona, mas commodities (Soja e Brent) e queda do VIX sustentam o Real; leitura informativa, sem influência no score.",
        })

    has_eu_mxn_div = any(a.get("id") == "eu-mxn-div" for a in alertas)
    vies = "LATERAL / CUIDADO COM DIVERGÊNCIA"
    if final_score >= 20 and not has_eu_mxn_div:
        vies = "VIÉS DE ALTA"
    elif final_score <= -20 and not has_eu_mxn_div:
        vies = "VIÉS DE BAIXA"
    elif abs(final_score) >= 42:
        vies = "VIÉS DE ALTA" if final_score > 0 else "VIÉS DE BAIXA"

    return {
        "score": final_score,
        "vies": vies,
        "europaDeltaPct": europa,
        "usdMxnDeltaPct": mxn,
        "dxyDeltaPct": dxy,
        "us10yDeltaPct": us10y,
        "vixDeltaPct": vix,
        "commoditiesDeltaPct": comm,
        "alertas": alertas,
    }
