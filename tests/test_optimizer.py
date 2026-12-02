import numpy as np
import pandas as pd
from src.optimizer.milp_dispatch import optimize_bess_dispatch
from src.simulation.inverter_physics import InductiveLoad, validate_inverter_transient
from src.simulation.bms_thermal import compute_bms_power_limits
from src.simulation.load_profiles import generate_load_profile

def test_milp_power_balance_and_soc_limits():
    T = 24
    pv = np.array([0]*6 + [1, 3, 5, 6, 7, 7, 6, 5, 3, 1] + [0]*8, dtype=float)
    load = np.full(T, 2.0)
    buy = np.where((np.arange(T) >= 18) & (np.arange(T) <= 21), 1.45, 0.55)
    sell = np.full(T, 0.35)
    storm = np.zeros(T, dtype=bool)

    df = optimize_bess_dispatch(pv, load, buy, sell, storm, bat_cap_kwh=15.36, max_power_kw=6.0)
    assert len(df) == T
    assert df["soc_kwh"].min() >= 0.10 * 15.36 - 1e-4
    assert df["soc_kwh"].max() <= 0.95 * 15.36 + 1e-4

def test_inverter_inrush_validation():
    motor_dol = [InductiveLoad("Bomba", rated_power_kw=2.2, power_factor=0.8, starting_method="direct")]
    res_fail = validate_inverter_transient(motor_dol, inverter_nominal_kva=6.0)
    assert res_fail["is_feasible"] is False

    motor_ss = [InductiveLoad("Bomba", rated_power_kw=2.2, power_factor=0.8, starting_method="soft_starter")]
    res_ok = validate_inverter_transient(motor_ss, inverter_nominal_kva=6.0)
    assert res_ok["is_feasible"] is True

def test_negative_spot_price_triggers_curtailment():
    T = 6
    pv = np.full(T, 8.0)
    load = np.full(T, 1.0)
    buy = np.full(T, 0.05)
    sell = np.full(T, -0.08)  # Preço negativo: exportar gera multa
    storm = np.zeros(T, dtype=bool)

    df = optimize_bess_dispatch(pv, load, buy, sell, storm, bat_cap_kwh=10.24, max_power_kw=5.0)
    assert df["p_export_kw"].sum() < 1e-3
    assert df["p_curtail_kw"].sum() > 15.0

def test_bms_thermal_derating_and_peak_shaving():
    temps = np.array([-2.0, 25.0])
    max_chg, _, _ = compute_bms_power_limits(temps, bat_cap_kwh=15.36, inverter_kw=12.0)
    assert max_chg[0] < max_chg[1] * 0.5  # Frio severo reduz drasticamente a carga

    T = 12
    pv = np.zeros(T)
    load = np.full(T, 1.5)
    buy = np.array([0.10]*6 + [1.50]*6)
    sell = np.full(T, 0.05)
    storm = np.zeros(T, dtype=bool)
    df = optimize_bess_dispatch(pv, load, buy, sell, storm, bat_cap_kwh=15.36, max_power_kw=6.0, contracted_demand_kw=3.5)
    assert df["p_import_kw"].max() <= 3.5 + 1e-3

def test_load_profiles_generation():
    ts = pd.date_range("2025-05-05", periods=48, freq="h")
    for ptype in ("residential", "commercial", "industrial"):
        arr = generate_load_profile(ts, profile_type=ptype)
        assert len(arr) == 48
        assert arr.min() > 0
