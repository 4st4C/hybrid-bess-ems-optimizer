import requests
import pandas as pd

def fetch_solar_forecast(lat: float = -23.4205, lon: float = -51.9333, days: int = 3) -> pd.DataFrame:
    """
    Puxa previsão horária de irradiância (W/m²) e temperatura (°C) via Open-Meteo.
    Coordenadas padrão: Maringá/PR (pode alterar para Zurique: 47.3769, 8.5417).
    """
    url = "https://api.open-meteo.com/v1/forecast"
    params = {
        "latitude": lat,
        "longitude": lon,
        "hourly": "shortwave_radiation,temperature_2m,precipitation_probability",
        "forecast_days": days,
        "timezone": "auto"
    }
    response = requests.get(url, params=params, timeout=10)
    response.raise_for_status()
    data = response.json()["hourly"]

    df = pd.DataFrame({
        "timestamp": pd.to_datetime(data["time"]),
        "ghi_wm2": data["shortwave_radiation"],
        "temp_c": data["temperature_2m"],
        "precip_prob": data["precipitation_probability"]
    })
    return df

if __name__ == "__main__":
    df = fetch_solar_forecast()
    print(df.head(15))