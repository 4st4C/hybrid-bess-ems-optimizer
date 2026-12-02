import numpy as np
import pandas as pd
from scipy.optimize import milp, LinearConstraint, Bounds

def optimize_bess_dispatch(
    pv_kw: np.ndarray,
    load_kw: np.ndarray,
    buy_price: np.ndarray,
    sell_price: np.ndarray,
    storm_alert: np.ndarray,
    bat_cap_kwh: float = 15.36,   # Ex: 3 módulos de 5.12 kWh LiFePO4
    max_power_kw: float = 6.0,    # Ex: Inversor híbrido 6 kW
    eff: float = 0.95             # Eficiência por estágio (~0.90 ida e volta)
) -> pd.DataFrame:
    """
    Minimiza o custo líquido de energia ao longo de T horas com curtailment ativo.
    Variáveis por passo t: [P_import, P_export, P_charge, P_discharge, SOC, P_curtail]
    """
    T = len(pv_kw)
    n_vars = 6
    c = np.zeros(n_vars * T)
    for t in range(T):
        c[n_vars*t + 0] = buy_price[t]          # Custo (ou receita se < 0) ao importar da rede
        c[n_vars*t + 1] = -sell_price[t]        # Receita (ou multa se sell_price < 0) ao exportar
        c[n_vars*t + 2] = 0.02                  # Penalidade marginal por ciclagem
        c[n_vars*t + 3] = 0.02
        c[n_vars*t + 5] = 0.0001                # Desempate infinitesimal para evitar curtailment desnecessário

    lb = np.zeros(n_vars * T)
    ub = np.zeros(n_vars * T)
    for t in range(T):
        min_soc = 0.85 * bat_cap_kwh if storm_alert[t] else 0.10 * bat_cap_kwh
        pv_max = max(0.0, float(pv_kw[t]))
        lb[n_vars*t : n_vars*t+6] = [0.0, 0.0, 0.0, 0.0, min_soc, 0.0]
        ub[n_vars*t : n_vars*t+6] = [50.0, 50.0, max_power_kw, max_power_kw, 0.95 * bat_cap_kwh, pv_max]

    A_eq = []
    b_eq = []
    soc_init = 0.50 * bat_cap_kwh

    for t in range(T):
        # 1. Balanço de potência: P_import - P_export - P_charge + P_discharge - P_curtail = Load - PV
        row_bal = np.zeros(n_vars * T)
        row_bal[n_vars*t + 0] = 1.0
        row_bal[n_vars*t + 1] = -1.0
        row_bal[n_vars*t + 2] = -1.0
        row_bal[n_vars*t + 3] = 1.0
        row_bal[n_vars*t + 5] = -1.0
        A_eq.append(row_bal)
        b_eq.append(load_kw[t] - pv_kw[t])

        # 2. Dinâmica do Estado de Carga (SOC)
        row_soc = np.zeros(n_vars * T)
        row_soc[n_vars*t + 4] = 1.0
        row_soc[n_vars*t + 2] = -eff
        row_soc[n_vars*t + 3] = 1.0 / eff
        if t > 0:
            row_soc[n_vars*(t-1) + 4] = -1.0
            rhs = 0.0
        else:
            rhs = soc_init
        A_eq.append(row_soc)
        b_eq.append(rhs)

    constraints = LinearConstraint(np.array(A_eq), b_eq, b_eq)
    res = milp(c=c, bounds=Bounds(lb, ub), constraints=constraints)

    if not res.success:
        raise RuntimeError(f"Falha na otimização: {res.message}")

    sol = res.x.reshape((T, n_vars))
    return pd.DataFrame(
        sol,
        columns=["p_import_kw", "p_export_kw", "p_charge_kw", "p_discharge_kw", "soc_kwh", "p_curtail_kw"]
    )
