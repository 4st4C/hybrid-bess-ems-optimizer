import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Literal
import numpy as np
import pandas as pd
import requests
from src.simulation.inverter_physics import InductiveLoad, validate_inverter_transient
from src.simulation.bms_thermal import compute_bms_power_limits
from src.simulation.load_profiles import generate_load_profile
from src.connectors.weather import fetch_solar_forecast, _generate_fallback_forecast
from src.connectors.spot_market import fetch_european_spot_prices
from src.optimizer.milp_dispatch import optimize_bess_dispatch

app = FastAPI(title="Hybrid BESS EMS Optimizer API", version="4.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://hybrid-bess-ems-optimizer.vercel.app",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:8080",
        "*"
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

MONTH_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
CACHE_DIR = "data/cache"

class MotorItem(BaseModel):
    name: str
    rated_power_kw: float
    power_factor: float = 0.85
    starting_method: str = "direct"

class SimulationRequest(BaseModel):
    lat: float = -23.4205
    lon: float = -51.9333
    city_name: str = "Maringa, PR (BR)"
    tilt_deg: float = 23.0
    horizon: Literal["days", "weeks", "months", "years"] = "days"
    monthly_kwh: float | None = None
    eps_load_pct: float = 40.0
    tariff_mode: Literal["tou_br", "spot_eu", "tou_us_ca", "tou_cn", "tou_jp", "tou_au"] = "tou_br"
    currency_symbol: str = "R$"
    load_profile: Literal["residential", "commercial", "industrial"] = "residential"
    pv_kwp: float = 8.0
    bat_cap_kwh: float = 15.36
    inverter_kva: float = 12.0
    contracted_demand_kw: float = 4.5
    peak_tariff: float = 1.45
    offpeak_tariff: float = 0.55
    sell_tariff: float = 0.35
    motors: List[MotorItem] = []

def fetch_weather_by_horizon(lat: float, lon: float, horizon: str, tilt: float) -> pd.DataFrame:
    if horizon in ("days", "weeks"):
        days = 3 if horizon == "days" else 14
        return fetch_solar_forecast(lat=lat, lon=lon, days=days, tilt=tilt)
    os.makedirs(CACHE_DIR, exist_ok=True)
    cache_path = os.path.join(CACHE_DIR, f"weather_{lat:.2f}_{lon:.2f}_t{tilt:.0f}_{horizon}.pkl")
    if os.path.exists(cache_path):
        return pd.read_pickle(cache_path)
    azimuth = 180.0 if lat < 0 else 0.0
    start_date = "2025-11-01" if horizon == "months" else "2025-01-01"
    end_date = "2025-11-30" if horizon == "months" else "2025-12-31"
    url = "https://archive-api.open-meteo.com/v1/archive"
    params = {
        "latitude": lat, "longitude": lon,
        "start_date": start_date, "end_date": end_date,
        "hourly": "global_tilted_irradiance,temperature_2m,precipitation",
        "tilt": round(float(tilt), 1), "azimuth": azimuth,
        "timezone": "auto"
    }
    try:
        resp = requests.get(url, params=params, timeout=20)
        resp.raise_for_status()
        hourly = resp.json()["hourly"]
        precip = np.array(hourly["precipitation"], dtype=float)
        df = pd.DataFrame({
            "timestamp": pd.to_datetime(hourly["time"]),
            "ghi_wm2": np.nan_to_num(hourly["global_tilted_irradiance"], nan=0.0),
            "temp_c": np.nan_to_num(hourly["temperature_2m"], nan=25.0),
            "precip_prob": np.where(precip > 3.0, 85.0, 10.0)
        })
    except Exception:
        days_fb = 30 if horizon == "months" else 365
        df = _generate_fallback_forecast(lat=lat, days=days_fb, tilt=tilt)
        df["timestamp"] = pd.date_range(start=start_date, periods=len(df), freq="h")
    df.to_pickle(cache_path)
    return df

@app.get("/health")
def health_check():
    return {"status": "ok", "version": "4.2.0"}

@app.post("/api/simulate")
def run_simulation(req: SimulationRequest):
    loads = [InductiveLoad(**m.model_dump()) for m in req.motors]
    physics = validate_inverter_transient(loads, inverter_nominal_kva=req.inverter_kva)
    df = fetch_weather_by_horizon(req.lat, req.lon, req.horizon, req.tilt_deg)
    T = len(df)
    pv_kw = (df["ghi_wm2"].values / 1000.0) * req.pv_kwp * 0.80
    hours = df["timestamp"].dt.hour.values
    load_kw = generate_load_profile(df["timestamp"], profile_type=req.load_profile, temp_c=df["temp_c"].values, monthly_kwh=req.monthly_kwh)
    storm_alert = df["precip_prob"].values >= 75

    max_chg_arr, max_dis_arr, cell_temp = compute_bms_power_limits(
        df["temp_c"].values, bat_cap_kwh=req.bat_cap_kwh, inverter_kw=req.inverter_kva
    )
    if req.tariff_mode == "spot_eu":
        buy_price, sell_price, spot_eur = fetch_european_spot_prices(df["timestamp"])
    elif req.tariff_mode == "tou_us_ca":
        buy_price = np.where((hours >= 16) & (hours <= 21), req.peak_tariff, req.offpeak_tariff)
        sell_price = np.where((hours >= 10) & (hours <= 15), req.sell_tariff * 0.35, req.sell_tariff)
        spot_eur = np.round(buy_price * 1000.0, 1)
    elif req.tariff_mode == "tou_cn":
        mid_price = (req.peak_tariff + req.offpeak_tariff) * 0.5
        buy_price = np.where(((hours >= 8) & (hours <= 11)) | ((hours >= 18) & (hours <= 22)), req.peak_tariff,
                    np.where((hours >= 7) & (hours < 23), mid_price, req.offpeak_tariff))
        sell_price = np.full(T, req.sell_tariff)
        spot_eur = np.round(buy_price * 1000.0, 1)
    elif req.tariff_mode == "tou_jp":
        buy_price = np.where((hours >= 7) & (hours < 23), req.peak_tariff, req.offpeak_tariff)
        sell_price = np.full(T, req.sell_tariff)
        spot_eur = np.round(buy_price * 1000.0, 1)
    elif req.tariff_mode == "tou_au":
        buy_price = np.where((hours >= 17) & (hours <= 21), req.peak_tariff,
                    np.where((hours >= 10) & (hours <= 15), req.offpeak_tariff * 0.45, req.offpeak_tariff))
        sell_price = np.full(T, req.sell_tariff)
        spot_eur = np.round(buy_price * 1000.0, 1)
    else:
        buy_price = np.where((hours >= 18) & (hours <= 21), req.peak_tariff, req.offpeak_tariff)
        sell_price = np.full(T, req.sell_tariff)
        spot_eur = np.round((buy_price / 6.10) * 1000.0, 1)

    res = optimize_bess_dispatch(
        pv_kw, load_kw, buy_price, sell_price, storm_alert,
        req.bat_cap_kwh, req.inverter_kva,
        max_charge_kw_arr=max_chg_arr,
        max_discharge_kw_arr=max_dis_arr,
        contracted_demand_kw=req.contracted_demand_kw
    )
    res["timestamp"], res["pv_kw"], res["load_kw"] = df["timestamp"].values, pv_kw, load_kw
    res["spot_eur"], res["cell_temp"] = spot_eur, cell_temp

    base_import = np.maximum(0.0, load_kw - pv_kw)
    base_export = np.maximum(0.0, pv_kw - load_kw)
    cost_pure_grid = float(np.sum(load_kw * buy_price))
    cost_no_bess = float(np.sum(base_import * buy_price - base_export * sell_price))
    cost_with_ems = float(np.sum(res["p_import_kw"] * buy_price - res["p_export_kw"] * sell_price))

    imported_kwh = float(np.sum(res["p_import_kw"]))
    exported_kwh = float(np.sum(res["p_export_kw"]))
    net_credits_kwh = max(0.0, exported_kwh - imported_kwh)
    credit_balance_value = net_credits_kwh * float(np.mean(sell_price))

    eps_frac = np.clip(req.eps_load_pct / 100.0, 0.05, 1.0)
    avg_eps_load_kw = float(np.mean(load_kw)) * eps_frac
    usable_bess_kwh = req.bat_cap_kwh * 0.85 * 0.90
    eps_autonomy_hours = round(usable_bess_kwh / max(avg_eps_load_kw, 0.1), 1)
    effective_monthly_kwh = round(float(np.mean(load_kw)) * 730.0, 0)

    curtailed_kwh = float(np.sum(res["p_curtail_kw"]))
    neg_hours = int(np.sum(sell_price < 0))
    peak_grid_kw = float(np.max(res["p_import_kw"]))
    avg_bms_chg_kw = float(np.mean(max_chg_arr))
    nom_bms_chg_kw = round(min(req.inverter_kva, req.bat_cap_kwh * 0.5), 2)

    if req.horizon in ("days", "weeks"):
        unit = "kW"
        source_mode = "Open-Meteo Forecast (72h)" if req.horizon == "days" else "Open-Meteo Forecast (14d)"
        axis_labels = [
            f"{ts.day:02d}/{ts.month:02d}\n{ts.hour:02d}h" if req.horizon == "days"
            else f"{ts.day:02d} {MONTH_EN[ts.month-1]}\n{ts.hour:02d}h"
            for ts in res["timestamp"]
        ]
        tip_labels = [
            f"{ts.day:02d} {MONTH_EN[ts.month-1]} • {ts.hour:02d}:00 | T_cel: {tc:.1f}°C | Price: {bp:.3f} {req.currency_symbol}/kWh"
            for ts, tc, bp in zip(res["timestamp"], res["cell_temp"], buy_price)
        ]
        chart_df = pd.DataFrame({
            "label": axis_labels, "tooltip_label": tip_labels,
            "pv": np.round(res["pv_kw"], 2), "load": np.round(res["load_kw"], 2),
            "charge": np.round(res["p_charge_kw"], 2), "discharge": np.round(res["p_discharge_kw"], 2),
            "grid_import": np.round(res["p_import_kw"], 2), "curtail": np.round(res["p_curtail_kw"], 2),
            "soc": np.round(res["soc_kwh"], 2),
        })
    elif req.horizon == "months":
        unit = "kWh/d"
        source_mode = "Historical Backtest • Nov/2025"
        res["day_key"] = [f"{ts.day:02d}\n{MONTH_EN[ts.month-1]}" for ts in res["timestamp"]]
        grp = res.groupby("day_key", sort=False).agg(
            pv=("pv_kw", "sum"), load=("load_kw", "sum"), charge=("p_charge_kw", "sum"),
            discharge=("p_discharge_kw", "sum"), grid_import=("p_import_kw", "sum"),
            curtail=("p_curtail_kw", "sum"), soc=("soc_kwh", "mean")
        ).reset_index()
        chart_df = grp.rename(columns={"day_key": "label"}).round(2)
        chart_df["tooltip_label"] = [lbl.replace("\n", " ") + " 2025" for lbl in chart_df["label"]]
    else:
        unit = "kWh/m"
        source_mode = "Historical Backtest • Full Year 2025 (8,760h)"
        res["month_num"] = res["timestamp"].dt.month
        grp = res.groupby("month_num", sort=True).agg(
            pv=("pv_kw", "sum"), load=("load_kw", "sum"), charge=("p_charge_kw", "sum"),
            discharge=("p_discharge_kw", "sum"), grid_import=("p_import_kw", "sum"),
            curtail=("p_curtail_kw", "sum"), soc=("soc_kwh", "mean")
        ).reset_index()
        grp["label"] = [f"{MONTH_EN[m - 1]}\n2025" for m in grp["month_num"]]
        grp["tooltip_label"] = [f"{MONTH_EN[m - 1]} / 2025" for m in grp["month_num"]]
        chart_df = grp[["label", "tooltip_label", "pv", "load", "charge", "discharge", "grid_import", "curtail", "soc"]].round(1)

    return {
        "physics_check": physics,
        "meta": {
            "city_name": req.city_name,
            "tilt_deg": req.tilt_deg,
            "azimuth_dir": "N" if req.lat < 0 else "S",
            "source_mode": f"{req.city_name} • {source_mode}",
            "currency": req.currency_symbol,
            "unit": unit,
            "curtailed_kwh": round(curtailed_kwh, 2),
            "negative_price_hours": neg_hours,
            "peak_grid_kw": round(peak_grid_kw, 2),
            "avg_bms_chg_kw": round(avg_bms_chg_kw, 2),
            "nom_bms_chg_kw": nom_bms_chg_kw,
            "effective_monthly_kwh": effective_monthly_kwh,
            "eps_load_pct": req.eps_load_pct,
            "eps_autonomy_hours": eps_autonomy_hours
        },
        "kpis": {
            "cost_pure_grid": round(cost_pure_grid, 2),
            "cost_without_bess": round(cost_no_bess, 2),
            "cost_with_ems": round(cost_with_ems, 2),
            "savings": round(cost_no_bess - cost_with_ems, 2),
            "total_savings_vs_grid": round(cost_pure_grid - cost_with_ems, 2),
            "savings_pct": round(((cost_no_bess - cost_with_ems) / max(abs(cost_no_bess), 0.01)) * 100, 1),
            "imported_kwh": round(imported_kwh, 1),
            "exported_kwh": round(exported_kwh, 1),
            "net_credits_kwh": round(net_credits_kwh, 1),
            "credit_balance_value": round(credit_balance_value, 2)
        },
        "dispatch": chart_df.to_dict(orient="records")
    }
