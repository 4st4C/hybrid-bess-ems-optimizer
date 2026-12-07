import os
import time
import requests
import pandas as pd
import numpy as np

CACHE_DIR = "data/cache"
FORECAST_TTL_SEC = 3 * 3600

def _generate_fallback_forecast(lat: float, days: int, tilt: float) -> pd.DataFrame:
    now = pd.Timestamp.now().floor("h")
    timestamps = pd.date_range(start=now, periods=days * 24, freq="h")
    doy = timestamps.dayofyear.values
    hour = timestamps.hour.values + timestamps.minute.values / 60.0

    # Declinacao solar e elevacao horaria aproximada
    decl = np.radians(23.44 * np.sin(np.radians((360.0 / 365.0) * (doy - 81))))
    lat_rad = np.radians(lat)
    omega = np.radians(15.0 * (hour - 12.0))
    sin_alt = np.sin(lat_rad) * np.sin(decl) + np.cos(lat_rad) * np.cos(decl) * np.cos(omega)
    sin_alt = np.maximum(0.0, sin_alt)

    # Ganho geometrico aproximado pelo tilt e attenuacao atmosferica
    tilt_factor = 1.0 + 0.18 * np.sin(np.radians(tilt)) * (1.0 - sin_alt)
    cloud_mod = 0.88 + 0.10 * np.sin(2 * np.pi * doy / 7.0)
    gti_wm2 = np.round(980.0 * (sin_alt ** 1.15) * tilt_factor * cloud_mod, 1)

    # Temperatura ambiente calibrada pela latitude e ciclo diario
    base_temp = 27.0 - 0.35 * max(0.0, abs(lat) - 15.0)
    temp_c = np.round(base_temp + 5.5 * np.sin(np.radians(15.0 * (hour - 9.0))), 1)
    precip_prob = np.zeros(len(timestamps))

    return pd.DataFrame({
        "timestamp": timestamps,
        "ghi_wm2": gti_wm2,
        "temp_c": temp_c,
        "precip_prob": precip_prob
    })

def fetch_solar_forecast(lat: float = -23.4205, lon: float = -51.9333, days: int = 3, tilt: float = 23.0) -> pd.DataFrame:
    os.makedirs(CACHE_DIR, exist_ok=True)
    cache_path = os.path.join(CACHE_DIR, f"forecast_{lat:.2f}_{lon:.2f}_d{days}_t{tilt:.0f}.pkl")

    if os.path.exists(cache_path):
        age = time.time() - os.path.getmtime(cache_path)
        if age < FORECAST_TTL_SEC:
            return pd.read_pickle(cache_path)

    azimuth = 180.0 if lat < 0 else 0.0
    url = "https://api.open-meteo.com/v1/forecast"
    params = {
        "latitude": lat,
        "longitude": lon,
        "hourly": "global_tilted_irradiance,temperature_2m,precipitation_probability",
        "tilt": round(float(tilt), 1),
        "azimuth": azimuth,
        "forecast_days": days,
        "timezone": "auto"
    }

    try:
        response = requests.get(url, params=params, timeout=12)
        response.raise_for_status()
        hourly = response.json()["hourly"]
        df = pd.DataFrame({
            "timestamp": pd.to_datetime(hourly["time"]),
            "ghi_wm2": np.nan_to_num(hourly["global_tilted_irradiance"], nan=0.0),
            "temp_c": np.nan_to_num(hourly["temperature_2m"], nan=25.0),
            "precip_prob": np.nan_to_num(hourly["precipitation_probability"], nan=0.0)
        })
        df.to_pickle(cache_path)
        return df
    except Exception:
        if os.path.exists(cache_path):
            return pd.read_pickle(cache_path)
        df_fb = _generate_fallback_forecast(lat=lat, days=days, tilt=tilt)
        df_fb.to_pickle(cache_path)
        return df_fb
