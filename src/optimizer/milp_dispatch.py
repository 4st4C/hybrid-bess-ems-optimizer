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
    T = len(pv_kw)
    n_vars = 7  # [0:imp, 1:exp, 2:chg, 3:dis, 4:soc, 5:curtail, 6:excess]
    N_ramp = max(0, T - 1)
    base_vars = n_vars * T
    total_vars = base_vars + 3 * N_ramp  # + [d_imp, d_chg, d_dis]

    chg_lim = max_charge_kw_arr if max_charge_kw_arr is not None else np.full(T, max_power_kw)
    dis_lim = max_discharge_kw_arr if max_discharge_kw_arr is not None else np.full(T, max_power_kw)
    demand_cap = float(contracted_demand_kw) if contracted_demand_kw is not None else 50.0

    c = np.zeros(total_vars)
    for t in range(T):
        c[n_vars*t + 0] = buy_price[t]
        c[n_vars*t + 1] = -sell_price[t]
        c[n_vars*t + 2] = 0.02
        c[n_vars*t + 3] = 0.02
        c[n_vars*t + 5] = 0.0001
        c[n_vars*t + 6] = demand_penalty_per_kw

    # Regularizacao L1 de rampa para eliminar degenerescencia "dente de serra"
    # Sem alterar o custo real da tarifa, distribui carga/compra em patamares suaves
    if N_ramp > 0:
        c[base_vars : base_vars + N_ramp] = 0.0015              # d_imp
        c[base_vars + N_ramp : base_vars + 2*N_ramp] = 0.0010   # d_chg
        c[base_vars + 2*N_ramp : base_vars + 3*N_ramp] = 0.0010 # d_dis

    lb = np.zeros(total_vars)
    ub = np.full(total_vars, np.inf)
    for t in range(T):
        min_soc = 0.85 * bat_cap_kwh if storm_alert[t] else 0.10 * bat_cap_kwh
        pv_max = max(0.0, float(pv_kw[t]))
        lb[n_vars*t : n_vars*t+7] = [0.0, 0.0, 0.0, 0.0, min_soc, 0.0, 0.0]
        ub[n_vars*t : n_vars*t+7] = [
            50.0, 50.0, float(chg_lim[t]), float(dis_lim[t]), 0.95 * bat_cap_kwh, pv_max, 50.0
        ]

    n_rows = 3 * T + 6 * N_ramp
    A = lil_matrix((n_rows, total_vars))
    b_l = np.zeros(n_rows)
    b_u = np.zeros(n_rows)

    for t in range(T):
        # 1) Balanco de potencia: imp - exp - chg + dis - curtail = load - pv
        r_bal = 3 * t + 0
        A[r_bal, n_vars*t + 0] = 1.0
        A[r_bal, n_vars*t + 1] = -1.0
        A[r_bal, n_vars*t + 2] = -1.0
        A[r_bal, n_vars*t + 3] = 1.0
        A[r_bal, n_vars*t + 5] = -1.0
        b_l[r_bal] = load_kw[t] - pv_kw[t]
        b_u[r_bal] = load_kw[t] - pv_kw[t]

        # 2) Dinamica do SOC: soc[t] - soc[t-1] - eff*chg + (1/eff)*dis = 0
        r_soc = 3 * t + 1
        A[r_soc, n_vars*t + 4] = 1.0
        A[r_soc, n_vars*t + 2] = -eff
        A[r_soc, n_vars*t + 3] = 1.0 / eff
        if t == 0:
            init_soc = 0.50 * bat_cap_kwh
            b_l[r_soc] = init_soc
            b_u[r_soc] = init_soc
        else:
            A[r_soc, n_vars*(t - 1) + 4] = -1.0
            b_l[r_soc] = 0.0
            b_u[r_soc] = 0.0

        # 3) Demanda contratada com folga penalizada: imp - excess <= demand_cap
        r_dem = 3 * t + 2
        A[r_dem, n_vars*t + 0] = 1.0
        A[r_dem, n_vars*t + 6] = -1.0
        b_l[r_dem] = -np.inf
        b_u[r_dem] = demand_cap

    # 4) Restricoes lineares de suavizacao de rampa: |x[t] - x[t-1]| <= d[t-1]
    row_offset = 3 * T
    ramp_specs = [
        (0, base_vars),               # p_import
        (2, base_vars + N_ramp),      # p_charge
        (3, base_vars + 2 * N_ramp),  # p_discharge
    ]
    for var_sub, d_start in ramp_specs:
        for k in range(N_ramp):
            t = k + 1
            d_col = d_start + k
            # x[t] - x[t-1] - d <= 0
            A[row_offset, n_vars*t + var_sub] = 1.0
            A[row_offset, n_vars*(t - 1) + var_sub] = -1.0
            A[row_offset, d_col] = -1.0
            b_l[row_offset] = -np.inf
            b_u[row_offset] = 0.0
            row_offset += 1

            # -x[t] + x[t-1] - d <= 0
            A[row_offset, n_vars*t + var_sub] = -1.0
            A[row_offset, n_vars*(t - 1) + var_sub] = 1.0
            A[row_offset, d_col] = -1.0
            b_l[row_offset] = -np.inf
            b_u[row_offset] = 0.0
            row_offset += 1

    res = milp(c=c, bounds=Bounds(lb=lb, ub=ub), constraints=LinearConstraint(A.tocsc(), b_l, b_u))

    if not res.success or res.x is None:
        p_imp = np.maximum(0.0, load_kw - pv_kw)
        p_exp = np.maximum(0.0, pv_kw - load_kw)
        return pd.DataFrame({
            "p_import_kw": p_imp,
            "p_export_kw": p_exp,
            "p_charge_kw": np.zeros(T),
            "p_discharge_kw": np.zeros(T),
            "p_curtail_kw": np.zeros(T),
            "soc_kwh": np.full(T, 0.50 * bat_cap_kwh)
        })

    sol = res.x[:base_vars].reshape((T, n_vars))
    return pd.DataFrame({
        "p_import_kw": np.maximum(0.0, sol[:, 0]),
        "p_export_kw": np.maximum(0.0, sol[:, 1]),
        "p_charge_kw": np.maximum(0.0, sol[:, 2]),
        "p_discharge_kw": np.maximum(0.0, sol[:, 3]),
        "soc_kwh": np.maximum(0.0, sol[:, 4]),
        "p_curtail_kw": np.maximum(0.0, sol[:, 5]),
    })
