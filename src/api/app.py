from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List
import numpy as np
from src.simulation.inverter_physics import InductiveLoad, validate_inverter_transient
from src.connectors.weather import fetch_solar_forecast
from src.optimizer.milp_dispatch import optimize_bess_dispatch

app = FastAPI(title="Hybrid BESS EMS Optimizer API", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]);

class MotorItem(BaseModel):
    name: str
    rated_power_kw: float
    power_factor: float = 0.85
    starting_method: str = "direct"

class SimulationRequest(BaseModel):
    lat: float = -23.4205
    lon: float = -51.9333
    days: int = 3
    pv_kwp: float = 8.0
    bat_cap_kwh: float = 15.36
    inverter_kva: float = 6.0
    motors: List[MotorItem] = []

@app.post("/api/simulate")
def run_simulation(req: SimulationRequest):
    loads = [InductiveLoad(**m.model_dump()) for m in req.motors]
    physics = validate_inverter_transient(loads, inverter_nominal_kva=req.inverter_kva)
    df = fetch_solar_forecast(lat=req.lat, lon=req.lon, days=req.days)
    T = len(df)
    pv_kw = (df["ghi_wm2"].values / 1000.0) * req.pv_kwp * 0.80
    hours = df["timestamp"].dt.hour.values
    load_kw = np.where((hours >= 18) & (hours <= 22), 3.8, 1.2)
    buy_price = np.where((hours >= 18) & (hours <= 21), 1.45, 0.55)
    sell_price = np.full(T, 0.35)
    storm_alert = df["precip_prob"].values >= 75
    res = optimize_bess_dispatch(pv_kw, load_kw, buy_price, sell_price, storm_alert, req.bat_cap_kwh, req.inverter_kva)
    res["timestamp"] = df["timestamp"].astype(str)
    res["pv_kw"] = np.round(pv_kw, 3)
    res["load_kw"] = load_kw
    res["precip_prob"] = df["precip_prob"].values
    base_import = np.maximum(0.0, load_kw - pv_kw)
    base_export = np.maximum(0.0, pv_kw - load_kw)
    cost_no_bess = float(np.sum(base_import * buy_price - base_export * sell_price))
    cost_with_ems = float(np.sum(res["p_import_kw"] * buy_price - res["p_export_kw"] * sell_price))
    return {
        "physics_check": physics,
        "kpis": {
            "cost_without_bess": round(cost_no_bess, 2),
            "cost_with_ems": round(cost_with_ems, 2),
            "savings": round(cost_no_bess - cost_with_ems, 2)
        },
        "dispatch": res.to_dict(orient="records")
    }
