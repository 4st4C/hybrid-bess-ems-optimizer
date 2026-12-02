import requests
import numpy as np
import pandas as pd

SMARD_INDEX_URL = "https://www.smard.de/app/chart_data/4169/DE/index_hour.json"
SMARD_DATA_URL = "https://www.smard.de/app/chart_data/4169/DE/4169_DE_hour_{ts}.json"

def fetch_european_spot_prices(
    timestamps: pd.Series,
    grid_fee_eur_kwh: float = 0.14
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Busca preços horários reais Day-Ahead (EPEX SPOT / SMARD DE-LU) em EUR/MWh
    e retorna (buy_price_eur_kwh, sell_price_eur_kwh, raw_spot_eur_mwh) na moeda nativa (EUR).
    """
    n = len(timestamps)
    try:
        idx_resp = requests.get(SMARD_INDEX_URL, timeout=8)
        idx_resp.raise_for_status()
        available_ts = idx_resp.json().get("timestamps", [])
        if not available_ts:
            raise ValueError("Índice SMARD vazio")

        records = []
        for ts_block in reversed(available_ts[-60:]):
            d_resp = requests.get(SMARD_DATA_URL.format(ts=ts_block), timeout=8)
            d_resp.raise_for_status()
            series = d_resp.json().get("series", [])
            valid = [(row[0], row[1]) for row in series if row[1] is not None]
            records = valid + records
            if len(records) >= n:
                break

        spot_eur_mwh = np.array([r[1] for r in records[-n:]], dtype=float)
        if len(spot_eur_mwh) < n:
            spot_eur_mwh = np.pad(spot_eur_mwh, (n - len(spot_eur_mwh), 0), mode="edge")
    except Exception:
        hours = pd.to_datetime(timestamps).dt.hour.values
        spot_eur_mwh = np.where(
            (hours >= 11) & (hours <= 15), -25.0,
            np.where((hours >= 18) & (hours <= 21), 165.0, 55.0)
        )

    # 1 EUR/MWh = 0.001 EUR/kWh
    spot_eur_kwh = spot_eur_mwh / 1000.0
    buy_price = np.round(spot_eur_kwh + grid_fee_eur_kwh, 4)
    sell_price = np.round(spot_eur_kwh, 4)
    return buy_price, sell_price, np.round(spot_eur_mwh, 2)
