import requests
import pandas as pd
import numpy as np

def fetch_solar_forecast(lat: float = -23.4205, lon: float = -51.9333, days: int = 3, tilt: float = 23.0) -> pd.DataFrame:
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
    response = requests.get(url, params=params, timeout=15)
    response.raise_for_status()
    hourly = response.json()["hourly"]
    df = pd.DataFrame({
        "timestamp": pd.to_datetime(hourly["time"]),
        "ghi_wm2": np.nan_to_num(hourly["global_tilted_irradiance"], nan=0.0),
        "temp_c": np.nan_to_num(hourly["temperature_2m"], nan=25.0),
        "precip_prob": np.nan_to_num(hourly["precipitation_probability"], nan=0.0)
    })
    return df
