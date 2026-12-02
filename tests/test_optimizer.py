import numpy as np
from src.optimizer.milp_dispatch import optimize_bess_dispatch
from src.simulation.inverter_physics import InductiveLoad, validate_inverter_transient

def test_milp_power_balance_and_soc_limits():
    T = 24
    pv_kw = np.array([0]*6 + [1, 2, 4, 5, 6, 6, 5, 4, 2, 1] + [0]*8, dtype=float)
    load_kw = np.full(T, 1.5)
    buy_price = np.where((np.arange(T) >= 18) & (np.arange(T) <= 21), 1.50, 0.50)
    sell_price = np.full(T, 0.30)
    storm_alert = np.zeros(T, dtype=bool)
    storm_alert[10:14] = True  # Alerta de tempestade entre 10h e 13h

    cap_kwh = 15.36
    max_kw = 6.0

    df = optimize_bess_dispatch(
        pv_kw=pv_kw,
        load_kw=load_kw,
        buy_price=buy_price,
        sell_price=sell_price,
        storm_alert=storm_alert,
        bat_cap_kwh=cap_kwh,
        max_power_kw=max_kw
    )

    # 1. Verifica balanço de potência em cada hora (erro < 1e-5)
    lhs = df["p_import_kw"] - df["p_export_kw"] - df["p_charge_kw"] + df["p_discharge_kw"]
    rhs = load_kw - pv_kw
    assert np.allclose(lhs, rhs, atol=1e-5)

    # 2. Verifica limites físicos de potência do inversor
    assert (df["p_charge_kw"] <= max_kw + 1e-5).all()
    assert (df["p_discharge_kw"] <= max_kw + 1e-5).all()

    # 3. Verifica reserva mínima EPS (85%) durante janela de tempestade
    assert (df.loc[10:13, "soc_kwh"] >= 0.85 * cap_kwh - 1e-5).all()

def test_inverter_inrush_validation():
    loads = [
        InductiveLoad("Bomba Hidráulica", rated_power_kw=2.2, power_factor=0.82, starting_method="direct"),
        InductiveLoad("Iluminação e Cargas Base", rated_power_kw=1.0, power_factor=0.95, starting_method="frequency_inverter")
    ]
    # Partida direta de 2.2 kW (fp 0.82 -> 2.68 kVA * 7 = 18.78 kVA) deve reprovar inversor de 6 kVA (limite surto 12 kVA)
    res_dol = validate_inverter_transient(loads, inverter_nominal_kva=6.0)
    assert res_dol["is_feasible"] is False

    # Trocando para Soft-Starter (2.5x), o pico cai para ~7.76 kVA e passa na validação
    loads[0].starting_method = "soft_starter"
    res_soft = validate_inverter_transient(loads, inverter_nominal_kva=6.0)
    assert res_soft["is_feasible"] is True