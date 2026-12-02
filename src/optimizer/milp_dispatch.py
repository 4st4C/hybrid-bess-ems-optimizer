import numpy as np
import pandas as pd
from scipy.optimize import milp, LinearConstraint, Bounds
from scipy.sparse import lil_matrix

def optimize_bess_dispatch(
    pv_kw: np.ndarray,
    load_kw: np.ndarray,
    buy_price: np.ndarray,
    sell_price: np.ndarray,
    storm_alert: np.ndarray,
    bat_cap_kwh: float = 15.36,
    max_power_kw: float = 6.0,
    eff: float = 0.95,
    max_charge_kw_arr: np.ndarray | None = None,
    max_discharge_kw_arr: np.ndarray | None = None,
    contracted_demand_kw: float | None = None,
    demand_penalty_per_kw: float = 15.0
) -> pd.DataFrame:
    """
    Minimiza o custo líquido de energia + penalidade por ultrapassagem de demanda (Peak Shaving)
    respeitando limites dinâmicos de potência do BMS (derating térmico) e curtailment ativo.
    Variáveis por passo t (7 variáveis):
      0: P_import, 1: P_export, 2: P_charge, 3: P_discharge, 4: SOC, 5: P_curtail, 6: P_peak_excess
    """
    T = len(pv_kw)
    n_vars = 7
    chg_lim = max_charge_kw_arr if max_charge_kw_arr is not None else np.full(T, max_power_kw)
    dis_lim = max_discharge_kw_arr if max_discharge_kw_arr is not None else np.full(T, max_power_kw)
    demand_cap = float(contracted_demand_kw) if contracted_demand_kw is not None else 50.0

    c = np.zeros(n_vars * T)
    for t in range(T):
        c[n_vars*t + 0] = buy_price[t]
        c[n_vars*t + 1] = -sell_price[t]
        c[n_vars*t + 2] = 0.02
        c[n_vars*t + 3] = 0.02
        c[n_vars*t + 5] = 0.0001
        c[n_vars*t + 6] = demand_penalty_per_kw  # Penalidade por kWh excedente acima da demanda contratada

    lb = np.zeros(n_vars * T)
    ub = np.zeros(n_vars * T)
    for t in range(T):
        min_soc = 0.85 * bat_cap_kwh if storm_alert[t] else 0.10 * bat_cap_kwh
        pv_max = max(0.0, float(pv_kw[t]))
        lb[n_vars*t : n_vars*t+7] = [0.0, 0.0, 0.0, 0.0, min_soc, 0.0, 0.0]
        ub[n_vars*t : n_vars*t+7] = [
            50.0, 50.0, float(chg_lim[t]), float(dis_lim[t]), 0.95 * bat_cap_kwh, pv_max, 50.0
        ]

    # Restrições: 2*T igualdades (balanço + SOC) e T desigualdades (P_import - P_peak_excess <= demand_cap)
    n_rows = 3 * T
    A = lil_matrix((n_rows, n_vars * T), dtype=float)
    b_l = np.zeros(n_rows)
    b_u = np.zeros(n_rows)
    soc_init = 0.50 * bat_cap_kwh

    for t in range(T):
        # 1. Balanço nodal: P_import - P_export - P_charge + P_discharge - P_curtail = Load - PV
        r_bal = 2 * t
        A[r_bal, n_vars*t + 0] = 1.0
        A[r_bal, n_vars*t + 1] = -1.0
        A[r_bal, n_vars*t + 2] = -1.0
        A[r_bal, n_vars*t + 3] = 1.0
        A[r_bal, n_vars*t + 5] = -1.0
        b_l[r_bal] = b_u[r_bal] = load_kw[t] - pv_kw[t]

        # 2. Dinâmica do SOC
        r_soc = 2 * t + 1
        A[r_soc, n_vars*t + 4] = 1.0
        A[r_soc, n_vars*t + 2] = -eff
        A[r_soc, n_vars*t + 3] = 1.0 / eff
        if t > 0:
            A[r_soc, n_vars*(t-1) + 4] = -1.0
            rhs = 0.0
        else:
            rhs = soc_init
        b_l[r_soc] = b_u[r_soc] = rhs

        # 3. Peak Shaving: P_import - P_peak_excess <= demand_cap
        r_pk = 2 * T + t
        A[r_pk, n_vars*t + 0] = 1.0
        A[r_pk, n_vars*t + 6] = -1.0
        b_l[r_pk] = -np.inf
        b_u[r_pk] = demand_cap

    constraints = LinearConstraint(A.tocsc(), b_l, b_u)
    res = milp(c=c, bounds=Bounds(lb, ub), constraints=constraints)

    if not res.success:
        raise RuntimeError(f"Falha na otimização: {res.message}")

    sol = res.x.reshape((T, n_vars))
    return pd.DataFrame(
        sol,
        columns=[
            "p_import_kw", "p_export_kw", "p_charge_kw",
            "p_discharge_kw", "soc_kwh", "p_curtail_kw", "p_peak_excess_kw"
        ]
    )
