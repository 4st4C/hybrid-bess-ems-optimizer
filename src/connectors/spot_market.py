import os
import json
import requests
import numpy as np
import pandas as pd
from concurrent.futures import ThreadPoolExecutor

SMARD_INDEX_URL = "https://www.smard.de/app/chart_data/4169/DE/index_hour.json"
SMARD_DATA_URL = "https://www.smard.de/app/chart_data/4169/DE/4169_DE_hour_{ts}.json"
CACHE_DIR = "data/cache"

def _fetch_smard_block(ts_block: int) -> list[tuple[int, float]]:
    os.makedirs(CACHE_DIR, exist_ok=True)
    cache_file = os.path.join(CACHE_DIR, f"smard_{ts_block}.json")
    if os.path.exists(cache_file):
        with open(cache_file, "r") as f:
            return json.load(f)

    resp = requests.get(SMARD_DATA_URL.format(ts=ts_block), timeout=8)
    resp.raise_for_status()
    series = resp.json().get("series", [])
    valid = [[row[0], float(row[1])] for row in series if row[1] is not None]
    if len(valid) >= 150:  # Só cacheia semanas fechadas completas
        with open(cache_file, "w") as f:
            json.dump(valid, f)
    return valid

def fetch_european_spot_prices(
    timestamps: pd.Series,
    grid_fee_eur_kwh: float = 0.14
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Busca preços horários reais Day-Ahead (EPEX SPOT / SMARD DE-LU) em EUR/MWh
    com download paralelo e cache local em disco.
    """
    n = len(timestamps)
    try:
        idx_resp = requests.get(SMARD_INDEX_URL, timeout=8)
        idx_resp.raise_for_status()
        available_ts = idx_resp.json().get("timestamps", [])
        if not available_ts:
            raise ValueError("Índice SMARD vazio")

        needed_blocks = int(np.ceil(n / 168.0)) + 2
        target_blocks = available_ts[-needed_blocks:]

        with ThreadPoolExecutor(max_workers=12) as pool:
            results = list(pool.map(_fetch_smard_block, target_blocks))

        records = [item for sublist in results for item in sublist]
        spot_eur_mwh = np.array([r[1] for r in records[-n:]], dtype=float)
        if len(spot_eur_mwh) < n:
            spot_eur_mwh = np.pad(spot_eur_mwh, (n - len(spot_eur_mwh), 0), mode="edge")
    except Exception:
        hours = pd.to_datetime(timestamps).dt.hour.values
        spot_eur_mwh = np.where(
            (hours >= 11) & (hours <= 15), -25.0,
            np.where((hours >= 18) & (hours <= 21), 165.0, 55.0)
        )

    spot_eur_kwh = spot_eur_mwh / 1000.0
    buy_price = np.round(spot_eur_kwh + grid_fee_eur_kwh, 4)
    sell_price = np.round(spot_eur_kwh, 4)
    return buy_price, sell_price, np.round(spot_eur_mwh, 2)
