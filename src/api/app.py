from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Literal
import numpy as np
import pandas as pd
import requests
from src.simulation.inverter_physics import InductiveLoad, validate_inverter_transient
from src.connectors.weather import fetch_solar_forecast
from src.optimizer.milp_dispatch import optimize_bess_dispatch

app = FastAPI(title="Hybrid BESS EMS Optimizer API", version="2.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

class MotorItem(BaseModel):
    name: str
    rated_power_kw: float
    power_factor: float = 0.85
    starting_method: str = "direct"

class SimulationRequest(BaseModel):
    lat: float = -23.4205
    lon: float = -51.9333
    horizon: Literal["days", "weeks", "months", "years"] = "days"
    pv_kwp: float = 8.0
    bat_cap_kwh: float = 15.36
    inverter_kva: float = 12.0
    peak_tariff: float = 1.45
    offpeak_tariff: float = 0.55
    motors: List[MotorItem] = []

def fetch_weather_by_horizon(lat: float, lon: float, horizon: str) -> pd.DataFrame:
    if horizon in ("days", "weeks"):
        days = 3 if horizon == "days" else 14
        return fetch_solar_forecast(lat=lat, lon=lon, days=days)
    
    # Para 30 dias ou 365 dias, usa dados históricos reais de 1 ano completo (2025) da Open-Meteo Archive
    start_date = "2025-11-01" if horizon == "months" else "2025-01-01"
    end_date = "2025-11-30" if horizon == "months" else "2025-12-31"
    url = "https://archive-api.open-meteo.com/v1/archive"
    params = {
        "latitude": lat,
        "longitude": lon,
        "start_date": start_date,
        "end_date": end_date,
        "hourly": "shortwave_radiation,temperature_2m,precipitation",
        "timezone": "auto"
    }
    resp = requests.get(url, params=params, timeout=20)
    resp.raise_for_status()
    hourly = resp.json()["hourly"]
    precip = np.array(hourly["precipitation"], dtype=float)
    return pd.DataFrame({
        "timestamp": pd.to_datetime(hourly["time"]),
        "ghi_wm2": np.nan_to_num(hourly["shortwave_radiation"], nan=0.0),
        "temp_c": np.nan_to_num(hourly["temperature_2m"], nan=25.0),
        "precip_prob": np.where(precip > 3.0, 85.0, 10.0)
    })

@app.post("/api/simulate")
def run_simulation(req: SimulationRequest):
    loads = [InductiveLoad(**m.model_dump()) for m in req.motors]
    physics = validate_inverter_transient(loads, inverter_nominal_kva=req.inverter_kva)
    
    df = fetch_weather_by_horizon(req.lat, req.lon, req.horizon)
    T = len(df)
    pv_kw = (df["ghi_wm2"].values / 1000.0) * req.pv_kwp * 0.80
    hours = df["timestamp"].dt.hour.values
    load_kw = np.where((hours >= 18) & (hours <= 22), 3.8, 1.2)
    buy_price = np.where((hours >= 18) & (hours <= 21), req.peak_tariff, req.offpeak_tariff)
    sell_price = np.full(T, 0.35)
    storm_alert = df["precip_prob"].values >= 75

    # Otimiza em janelas de até 168h (7 dias) para manter resposta instantânea mesmo no modo Anual (8760h)
    chunk_size = 168
    chunks = []
    for start in range(0, T, chunk_size):
        end = min(start + chunk_size, T)
        c_res = optimize_bess_dispatch(
            pv_kw[start:end], load_kw[start:end], buy_price[start:end],
            sell_price[start:end], storm_alert[start:end], req.bat_cap_kwh, req.inverter_kva
        )
        chunks.append(c_res)
    res = pd.concat(chunks, ignore_index=True)

    res["timestamp"] = df["timestamp"]
    res["pv_kw"] = pv_kw
    res["load_kw"] = load_kw
    res["precip_prob"] = df["precip_prob"].values

    base_import = np.maximum(0.0, load_kw - pv_kw)
    base_export = np.maximum(0.0, pv_kw - load_kw)
    cost_no_bess = float(np.sum(base_import * buy_price - base_export * sell_price))
    cost_with_ems = float(np.sum(res["p_import_kw"] * buy_price - res["p_export_kw"] * sell_price))

    # Agregação inteligente conforme a escala escolhida
    if req.horizon in ("days", "weeks"):
        unit = "kW"
        chart_df = pd.DataFrame({
            "label": res["timestamp"].dt.strftime("%d/%m %Hh"),
            "pv": np.round(res["pv_kw"], 2),
            "load": np.round(res["load_kw"], 2),
            "discharge": np.round(res["p_discharge_kw"], 2),
            "grid_import": np.round(res["p_import_kw"], 2),
            "soc": np.round(res["soc_kwh"], 2),
        })
    elif req.horizon == "months":
        unit = "kWh/dia"
        res["day"] = res["timestamp"].dt.strftime("%d/%m")
        grp = res.groupby("day", sort=False).agg(
            pv=("pv_kw", "sum"),
            load=("load_kw", "sum"),
            discharge=("p_discharge_kw", "sum"),
            grid_import=("p_import_kw", "sum"),
            soc=("soc_kwh", "mean")
        ).reset_index()
        chart_df = grp.rename(columns={"day": "label"}).round(2)
    else:
        unit = "kWh/mês"
        res["month"] = res["timestamp"].dt.strftime("%Y-%m")
        grp = res.groupby("month", sort=False).agg(
            pv=("pv_kw", "sum"),
            load=("load_kw", "sum"),
            discharge=("p_discharge_kw", "sum"),
            grid_import=("p_import_kw", "sum"),
            soc=("soc_kwh", "mean")
        ).reset_index()
        chart_df = grp.rename(columns={"month": "label"}).round(1)

    horizon_labels = {"days": "3 Dias (72h)", "weeks": "2 Semanas (14d)", "months": "1 Mês (30d)", "years": "1 Ano (365d)"}
    return {
        "physics_check": physics,
        "meta": {"horizon_label": horizon_labels[req.horizon], "unit": unit, "points": len(chart_df)},
        "kpis": {
            "cost_without_bess": round(cost_no_bess, 2),
            "cost_with_ems": round(cost_with_ems, 2),
            "savings": round(cost_no_bess - cost_with_ems, 2),
            "savings_pct": round(((cost_no_bess - cost_with_ems) / max(cost_no_bess, 0.01)) * 100, 1)
        },
        "dispatch": chart_df.to_dict(orient="records")
    }
