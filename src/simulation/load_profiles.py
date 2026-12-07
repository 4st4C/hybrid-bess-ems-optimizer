import numpy as np
import pandas as pd

def generate_load_profile(
    timestamps: pd.Series,
    profile_type: str = "residential",
    temp_c: np.ndarray = None,
    monthly_kwh: float | None = None
) -> np.ndarray:
    ts = pd.to_datetime(timestamps)
    hours = ts.dt.hour.values
    dow = ts.dt.dayofweek.values  # 0=Seg .. 6=Dom
    is_weekend = (dow >= 5).astype(float)
    T = len(ts)

    seed = int(ts.iloc[0].value % (2**31)) if T > 0 else 42
    rng = np.random.default_rng(seed)

    res_base = np.array([
        0.85, 0.72, 0.65, 0.62, 0.65, 0.85,
        1.35, 1.85, 1.55, 1.20, 1.10, 1.30,
        1.65, 1.40, 1.25, 1.30, 1.60, 2.25,
        3.40, 3.85, 3.60, 2.95, 2.10, 1.30
    ])
    com_base = np.array([
        1.10, 1.05, 1.00, 1.00, 1.05, 1.30,
        2.10, 3.80, 5.40, 6.20, 6.50, 6.30,
        5.80, 6.40, 6.60, 6.30, 5.50, 4.20,
        2.80, 2.10, 1.70, 1.45, 1.25, 1.15
    ])
    ind_base = np.array([
        3.20, 3.10, 3.10, 3.15, 3.40, 4.50,
        6.80, 8.90, 9.50, 9.80, 9.60, 8.40,
        8.20, 9.60, 9.90, 9.70, 8.80, 6.50,
        5.20, 4.60, 4.20, 3.80, 3.50, 3.30
    ])

    if profile_type == "commercial":
        base = com_base[hours] * np.where(is_weekend > 0, 0.42, 1.0)
    elif profile_type == "industrial":
        base = ind_base[hours] * np.where(dow == 6, 0.35, np.where(dow == 5, 0.68, 1.0))
    else:
        wknd_boost = np.where((is_weekend > 0) & (hours >= 9) & (hours <= 17), 1.22, 1.0)
        base = res_base[hours] * wknd_boost

    if temp_c is not None and len(temp_c) == T:
        cooling_gain = np.maximum(0.0, temp_c - 25.0) * 0.032
        heating_gain = np.maximum(0.0, 10.0 - temp_c) * 0.020
        base = base * (1.0 + cooling_gain + heating_gain)

    white = rng.normal(0.0, 0.05, size=T)
    smooth_noise = np.zeros(T)
    for t in range(1, T):
        smooth_noise[t] = 0.65 * smooth_noise[t - 1] + white[t]

    load = np.maximum(0.10, base * (1.0 + smooth_noise))

    # Escala pela fatura media mensal real informada (kWh/mes)
    if monthly_kwh is not None and monthly_kwh > 0 and T > 0:
        target_avg_kw = float(monthly_kwh) / 730.0  # 365 dias * 24h / 12 meses = 730h/mes
        current_avg_kw = float(np.mean(load))
        if current_avg_kw > 0:
            load = load * (target_avg_kw / current_avg_kw)

    return np.round(load, 3)
