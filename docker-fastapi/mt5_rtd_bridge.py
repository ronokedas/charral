"""
Cliente Bridge B3 para Windows (MetaTrader 5 -> Terminal Quantitativo WDO).
Instale no Windows: pip install MetaTrader5 requests
Configure SERVER_URL para seu VPS Linux (ex.: https://seu-dominio.com/api/b3-tick)
e defina BRIDGE_TOKEN igual ao do .env no VPS.
"""
import os
import time
import requests

SERVER_URL = os.getenv("WDO_SERVER_URL", "http://localhost:8000/api/b3-tick")
BRIDGE_TOKEN = os.getenv("BRIDGE_TOKEN", "")
SYMBOL_WDO = os.getenv("SYMBOL_WDO", "WDO$")
SYMBOL_DOL = os.getenv("SYMBOL_DOL", "DOL$")
SYMBOL_DI1 = os.getenv("SYMBOL_DI1", "DI1F27")
DOM_SYMBOL = os.getenv("DOM_SYMBOL", "DOL$")  # Use "DOL$" (Dólar Cheio) ou "WDO$" (Mini Dólar)

try:
    import MetaTrader5 as mt5
except ImportError:
    mt5 = None


def post_tick(payload: dict) -> requests.Response:
    headers = {"Content-Type": "application/json"}
    if BRIDGE_TOKEN:
        headers["X-Bridge-Token"] = BRIDGE_TOKEN
    return requests.post(SERVER_URL, json=payload, headers=headers, timeout=3)


def run_bridge() -> None:
    if mt5 is None or not mt5.initialize():
        print("MetaTrader 5 não encontrado. Rodando exemplo de envio manual único.")
        payload = {
            "wdo_last": 5592.5,
            "dol_last": 5593.0,
            "ajuste_anterior": 5588.0,
            "vwap": 5590.5,
            "frp0": 22.5,
            "di1_rate": 14.15,
            "book_symbol": DOM_SYMBOL,
            "source": "Python MT5 Bridge",
        }
        r = post_tick(payload)
        print("Resposta:", r.status_code, r.text)
        return

    mt5.market_book_add(DOM_SYMBOL)
    print(f"Bridge MT5 conectada (Ticks WDO + SuperDOM {DOM_SYMBOL}) -> {SERVER_URL}")
    while True:
        try:
            wdo_tick = mt5.symbol_info_tick(SYMBOL_WDO)
            dol_tick = mt5.symbol_info_tick(SYMBOL_DOL)
            di_tick = mt5.symbol_info_tick(SYMBOL_DI1)
            book = mt5.market_book_get(DOM_SYMBOL) or []
            dom_bids = [{"price": float(b.price), "qty": int(b.volume)} for b in book if b.type == mt5.BOOK_TYPE_BUY][:10]
            dom_asks = [{"price": float(a.price), "qty": int(a.volume)} for a in book if a.type == mt5.BOOK_TYPE_SELL][:10]

            if wdo_tick and wdo_tick.last > 0:
                payload = {
                    "wdo_last": float(wdo_tick.last),
                    "dol_last": float(dol_tick.last) if dol_tick and dol_tick.last > 0 else None,
                    "di1_rate": float(di_tick.last) if di_tick and di_tick.last > 0 else None,
                    "dom_bids": dom_bids,
                    "dom_asks": dom_asks,
                    "book_symbol": DOM_SYMBOL,
                    "source": "MetaTrader 5 B3",
                }
                post_tick(payload)
        except Exception as exc:
            print("Erro ao enviar tick:", exc)
        time.sleep(1.5)


if __name__ == "__main__":
    run_bridge()
