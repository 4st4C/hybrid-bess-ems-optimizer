import numpy as np
import pandas as pd

def generate_load_profile(
    timestamps: pd.Series | pd.DatetimeIndex,
    profile_type: str = "residential",
    seed: int = 42
) -> np.ndarray:
    """
    Gera curva horária realista de demanda elétrica (kW) com sazonalidade diária,
    efeito de fim de semana e variabilidade estocástica controlada.
    """
    dt_index = pd.DatetimeIndex(timestamps)
    hours = dt_index.hour.values
    dow = dt_index.day_of_week.values  # 0=Seg ... 6=Dom
    n = len(dt_index)
    rng = np.random.default_rng(seed)

    if profile_type == "commercial":
        hourly_curve = np.array([
            1.1, 1.0, 1.0, 1.0, 1.1, 1.4,
            2.2, 4.5, 6.2, 6.8, 7.0, 6.5,
            5.8, 6.7, 6.9, 6.4, 5.5, 3.8,
            2.4, 1.8, 1.4, 1.2, 1.1, 1.1
        ])
        base = hourly_curve[hours]
        weekend_factor = np.where(dow >= 5, 0.35, 1.0)
        noise = rng.normal(1.0, 0.06, size=n)
    elif profile_type == "industrial":
        hourly_curve = np.array([
            2.5, 2.4, 2.4, 2.5, 2.8, 4.2,
            7.8, 8.6, 8.9, 9.0, 8.8, 7.6,
            8.2, 8.7, 8.8, 8.5, 8.0, 7.2,
            6.5, 5.8, 4.5, 3.4, 2.8, 2.6
        ])
        base = hourly_curve[hours]
        weekend_factor = np.where(dow == 6, 0.40, np.where(dow == 5, 0.75, 1.0))
        noise = rng.normal(1.0, 0.05, size=n)
    else:  # residential
        hourly_curve = np.array([
            0.9, 0.8, 0.8, 0.8, 0.9, 1.2,
            2.1, 2.6, 1.9, 1.4, 1.3, 1.5,
            1.8, 1.5, 1.3, 1.4, 1.7, 2.5,
            3.7, 4.1, 3.9, 3.2, 2.1, 1.3
        ])
        base = hourly_curve[hours]
        weekend_factor = np.where(dow >= 5, 1.12, 1.0)
        noise = rng.normal(1.0, 0.08, size=n)

    load_kw = np.maximum(0.3, base * weekend_factor * noise)
    return np.round(load_kw, 3)
